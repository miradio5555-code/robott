#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 91 (контакты WeChat) на временной базе.
#
#   bash tests/wechat_contacts_test.sh        (входит в bash tests/run_db_tests.sh)
#
# Поднимает пустой Postgres в Docker, применяет файлы 0–90, заводит поставщика и заказы, запускает файл 91 и проверяет:
# старые записи получили тип «поставщик»; WeChat из старых заказов перенесён без повторов (регистр не важен);
# новый заказ с новым WeChat сам добавляет контакт, с уже известным — нет; тип проверяется;
# повторный запуск файла не плодит повторы; функцию триггера нельзя вызвать напрямую.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-wechat-contacts-$$"
IMAGE="${PG_IMAGE:-postgres:16-alpine}"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=test "$IMAGE" >/dev/null
for _ in $(seq 1 30); do docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
sleep 1
q() { docker exec -i "$NAME" psql -U postgres -q -v ON_ERROR_STOP=1 "$@"; }

q < tests/supabase_stub.sql >/dev/null
q < supabase_schema.sql >/dev/null 2>&1
echo "insert into public.admins (user_id) values ('00000000-0000-0000-0000-00000000000a') on conflict do nothing;" | q >/dev/null
for f in $(ls migration_*.sql | sort -V | awk -F_ '{ if ($2+0 <= 90) print }'); do q < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; exit 1; }; done

# данные до файла 91: ручной поставщик и заказы с WeChat
q >/dev/null <<'SQL'
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000c1', 'c@test') on conflict do nothing;
insert into public.profiles (user_id, role, full_name) values ('00000000-0000-0000-0000-0000000000c1', 'buyer', 'C')
on conflict (user_id) do update set role = excluded.role, is_active = true;
insert into public.workspaces (id, name, owner_id) values
  ('00000000-0000-0000-0000-00000000c001', 'Контакты', '00000000-0000-0000-0000-0000000000c1'),
  ('00000000-0000-0000-0000-00000000c002', 'Другой', '00000000-0000-0000-0000-0000000000c1');
insert into public.suppliers (workspace_id, name, wechat) values
  ('00000000-0000-0000-0000-00000000c001', 'Фабрика Лю', 'liu_factory');
insert into public.orders (workspace_id, client_name, product_ru, supplier, supplier_wechat, supplier_link, created_at) values
  ('00000000-0000-0000-0000-00000000c001', 'А', 'Куртки', 'Фабрика Лю', ' LIU_Factory ', null, now() - interval '5 days'),
  ('00000000-0000-0000-0000-00000000c001', 'Б', 'Сумки', 'Старое имя', 'bag_wang', null, now() - interval '4 days'),
  ('00000000-0000-0000-0000-00000000c001', 'В', 'Сумки', 'Сумки Ван', 'Bag_Wang', 'https://detail.1688.com/offer/1.html', now() - interval '3 days'),
  ('00000000-0000-0000-0000-00000000c001', 'Г', 'Обувь', null, 'shoes88', null, now() - interval '2 days'),
  ('00000000-0000-0000-0000-00000000c001', 'Д', 'Без WeChat', 'Кто-то', '  ', null, now() - interval '1 days'),
  ('00000000-0000-0000-0000-00000000c002', 'Е', 'Куртки', 'Лю у другого', 'liu_factory', null, now());
SQL

q < migration_91_wechat_contacts.sql >/dev/null 2>&1 || { echo "❌ Ошибка в migration_91_wechat_contacts.sql"; exit 1; }
q < migration_91_wechat_contacts.sql >/dev/null 2>&1 || { echo "❌ Файл 91 нельзя запустить повторно"; exit 1; }

q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
do $$ declare ws uuid := '00000000-0000-0000-0000-00000000c001'; ws2 uuid := '00000000-0000-0000-0000-00000000c002'; r record; n int; begin
  select * into r from public.suppliers where workspace_id = ws and name = 'Фабрика Лю';
  assert r.kind = 'supplier' and r.source = 'manual' and r.is_friend = false and r.role is null, 'старая запись: тип поставщик, добавлена вручную';
  raise notice '   ✓ старые записи: тип «поставщик», добавлены вручную';

  select count(*) into n from public.suppliers where workspace_id = ws;
  assert n = 3, 'в кабинете 3 контакта (Лю + bag_wang + shoes88), а не ' || n;
  select count(*) into n from public.suppliers where workspace_id = ws and lower(wechat) = 'liu_factory';
  assert n = 1, 'Лю не задвоен из-за регистра и пробелов';
  select * into r from public.suppliers where workspace_id = ws and lower(wechat) = 'bag_wang';
  assert r.name = 'Сумки Ван' and r.source = 'order' and r.supplier_link = 'https://detail.1688.com/offer/1.html', 'имя и ссылка из самого свежего заказа: ' || row_to_json(r)::text;
  select * into r from public.suppliers where workspace_id = ws and wechat = 'shoes88';
  assert r.name = 'shoes88', 'без названия поставщика имя = WeChat';
  select count(*) into n from public.suppliers where workspace_id = ws2;
  assert n = 1, 'у другого кабинета свой контакт Лю';
  raise notice '   ✓ WeChat из старых заказов перенесён: без повторов, имя и ссылка из свежего заказа, кабинеты раздельно';

  insert into public.orders (workspace_id, client_name, product_ru, supplier, supplier_wechat) values (ws, 'Ж', 'Ткань', 'Ткани Чэнь', 'chen_textile');
  insert into public.orders (workspace_id, client_name, product_ru, supplier, supplier_wechat) values (ws, 'З', 'Ткань', 'Чэнь 2', 'CHEN_textile');
  select count(*) into n from public.suppliers where workspace_id = ws and lower(wechat) = 'chen_textile';
  assert n = 1, 'новый заказ добавил контакт один раз';
  update public.orders set supplier_wechat = 'new_cargo' where workspace_id = ws and client_name = 'Д';
  assert exists (select 1 from public.suppliers where workspace_id = ws and wechat = 'new_cargo' and name = 'Кто-то' and source = 'order'), 'WeChat, вписанный в заказ позже, тоже сохраняется';
  update public.orders set product_ru = 'Сумки 2' where workspace_id = ws and client_name = 'Б';
  select count(*) into n from public.suppliers where workspace_id = ws;
  assert n = 5, 'правка заказа без смены WeChat ничего не добавляет: ' || n;
  raise notice '   ✓ новый WeChat из заказа сам попадает в справочник, известный — не повторяется';

  begin
    insert into public.suppliers (workspace_id, name, kind) values (ws, 'X', 'robot');
    raise exception 'тип robot не должен сохраниться';
  exception when check_violation then null; end;
  insert into public.suppliers (workspace_id, name, wechat, kind, role, met_at, is_friend) values (ws, 'Айгуль', 'aigul_gz', 'person', 'Переводчик', 'Кантон', true);
  assert exists (select 1 from public.suppliers where wechat = 'aigul_gz' and kind = 'person' and role = 'Переводчик' and is_friend), 'человек с «чем занимается»';
  raise notice '   ✓ типы проверяются; человек сохраняется с «чем занимается», «где познакомились», «в друзьях»';

  assert not has_function_privilege('authenticated', 'public.suppliers_from_order()', 'execute'), 'функцию триггера нельзя вызвать напрямую';
  assert not has_function_privilege('anon', 'public.suppliers_from_order()', 'execute'), 'гостю тоже';
  assert (select count(*) from public.schema_migrations where version = 91) = 1, 'отметка файла 91';
  raise notice '   ✓ функцию триггера нельзя вызвать напрямую; отметка 91 есть';
end $$;
SQL
echo "✅ Файл 91: контакты WeChat — проверки пройдены"
