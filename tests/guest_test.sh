#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 94 (гостевой кабинет «Попробовать без регистрации») на временной базе.
#
#   bash tests/guest_test.sh        (входит в bash tests/run_db_tests.sh)
#
# Поднимает пустой Postgres в Docker, применяет файлы 0–94 и проверяет: анонимный пользователь сразу получает кабинет;
# не больше 5 заказов; у заказов гостя нет ссылки для клиента; нельзя ссылку на заказ, кабинет клиента, ссылку для заявок,
# приглашение в команду, обмен и проверку личности; guest_status; после сохранения кабинета (is_anonymous = false)
# всё можно и данные на месте; обычного байера ограничения не касаются; guest_cleanup удаляет только брошенных гостей
# (с заказами и клиентами), зарегистрированных и свежих не трогает; права; повторный запуск файла.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-guest-$$"
IMAGE="${PG_IMAGE:-postgres:16-alpine}"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=test "$IMAGE" >/dev/null
for _ in $(seq 1 30); do docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
sleep 1
q() { docker exec -i "$NAME" psql -U postgres -q -v ON_ERROR_STOP=1 "$@"; }

q < tests/supabase_stub.sql >/dev/null
q < supabase_schema.sql >/dev/null 2>&1
for f in $(ls migration_*.sql | sort -V | awk -F_ '{ if ($2+0 <= 94) print }'); do q < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; q < "$f" 2>&1 | grep -m3 ERROR; exit 1; }; done
q < migration_94_guest.sql >/dev/null 2>&1 || { echo "❌ Файл 94 нельзя запустить повторно"; exit 1; }

# G — гость (анонимный), R — обычный байер, OLD — гость, не заходивший 40 дней, NEW — гость, зашёл сегодня.
q >/dev/null <<'SQL'
insert into auth.users (id, email, is_anonymous, raw_user_meta_data, created_at) values
  ('00000000-0000-0000-0000-0000000000b1', null, true,  '{"workspace_name":"Гостевой кабинет"}', now()),
  ('00000000-0000-0000-0000-0000000000b2', 'r@t', false, '{"full_name":"Рустам","workspace_name":"Рустам"}', now()),
  ('00000000-0000-0000-0000-0000000000b3', null, true,  '{}', now() - interval '40 days'),
  ('00000000-0000-0000-0000-0000000000b4', null, true,  '{}', now() - interval '40 days');
SQL

q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.uid', u, false); $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare
  G uuid := '00000000-0000-0000-0000-0000000000b1'; R uuid := '00000000-0000-0000-0000-0000000000b2';
  OLD uuid := '00000000-0000-0000-0000-0000000000b3'; NEW uuid := '00000000-0000-0000-0000-0000000000b4';
  wg uuid; wr uuid; wo uuid; o1 uuid; j jsonb; i int;
begin
  select id into wg from public.workspaces where owner_id = G;
  select id into wr from public.workspaces where owner_id = R;
  select id into wo from public.workspaces where owner_id = OLD;
  assert wg is not null and wr is not null and wo is not null, 'гость, как и обычный байер, сразу получает кабинет';
  assert (select name from public.workspaces where id = wg) = 'Гостевой кабинет', 'название из формы';
  raise notice '   ✓ гость без регистрации сразу получает свой кабинет';

  -- 5 заказов можно, шестой — нет; ссылки для клиента у заказов гостя нет
  for i in 1..5 loop
    insert into public.orders (workspace_id, client_name, product_ru) values (wg, 'Клиент ' || i, 'Товар ' || i) returning id into o1;
  end loop;
  assert (select count(*) from public.orders where workspace_id = wg and public_token is null) = 5, 'у заказов гостя нет ссылки';
  assert pg_temp.err(format('insert into public.orders (workspace_id, client_name, product_ru) values (%L, %L, %L)', wg, 'Шестой', 'Товар')) = 'guest_limit', 'шестой заказ гостю нельзя';
  for i in 1..6 loop
    insert into public.orders (workspace_id, client_name, product_ru) values (wr, 'К' || i, 'Т' || i);
  end loop;
  assert (select count(*) from public.orders where workspace_id = wr and public_token is not null) = 6, 'обычному байеру — без ограничений и со ссылками';
  raise notice '   ✓ гостю — не больше 5 заказов и без ссылок для клиента; обычного байера это не касается';

  -- ссылки клиентам, команда, обмен
  perform pg_temp.as_user(G::text);
  assert pg_temp.err(format('select public.rotate_client_link(%L)', o1)) = 'guest_register', 'ссылку на заказ гостю нельзя';
  assert pg_temp.err(format('select public.request_link_rotate(%L)', wg)) = 'guest_register', 'ссылку для заявок (витрина, обмен) нельзя';
  assert pg_temp.err(format('update public.workspaces set request_token = repeat(%L, 32) where id = %L', 'f', wg)) = 'guest_register', 'и напрямую';
  assert pg_temp.err(format('update public.workspaces set fx_on = true where id = %L', wg)) = 'guest_register', 'включить обмен нельзя';
  assert pg_temp.err(format('insert into public.team_invites (workspace_id, created_by) values (%L, %L)', wg, G)) = 'guest_register', 'приглашение в команду нельзя';
  assert pg_temp.err(format('insert into public.client_cabinets (workspace_id, ckey, token) values (%L, %L, repeat(%L, 32))', wg, 'k1', 'e')) = 'guest_register', 'кабинет клиента нельзя';
  assert pg_temp.err(format('insert into public.fx_kyc (user_id, workspace_id, full_name, doc_number, front_path, back_path, selfie_path) values (%L, %L, %L, %L, %L, %L, %L)', G, wg, 'Г', '1', 'a', 'b', 'c')) = 'guest_register', 'проверку личности нельзя';
  update public.workspaces set name = 'Мой кабинет' where id = wg;   -- остальное в кабинете менять можно
  raise notice '   ✓ гостю нельзя: ссылки клиентам, ссылку для заявок, обмен, приглашения, проверку личности; остальное можно';

  -- статус для сайта
  j := public.guest_status();
  assert (j->>'guest')::boolean and (j->>'orders')::int = 5 and (j->>'limit')::int = 5 and j ? 'delete_at', 'статус гостя: ' || j::text;
  perform public.guest_touch();
  assert (select guest_seen_at from public.profiles where user_id = G) > now() - interval '1 minute', 'заход отмечен';
  perform pg_temp.as_user(R::text);
  assert (public.guest_status()->>'guest')::boolean = false, 'обычный байер — не гость';
  perform public.guest_touch();
  assert (select guest_seen_at from public.profiles where user_id = R) is null, 'у обычного байера заход не пишется';
  raise notice '   ✓ guest_status и guest_touch';

  -- гость сохранил кабинет (почта и пароль): ограничения снимаются, данные на месте
  update auth.users set is_anonymous = false, email = 'g@t' where id = G;
  perform pg_temp.as_user(G::text);
  insert into public.orders (workspace_id, client_name, product_ru) values (wg, 'Шестой', 'Товар');
  assert (select count(*) from public.orders where workspace_id = wg) = 6, 'после сохранения — 6 заказов';
  assert length(public.rotate_client_link(o1)) = 32, 'и ссылка на заказ';
  assert length(public.request_link_rotate(wg)) = 32, 'и ссылка для заявок';
  assert (public.guest_status()->>'guest')::boolean = false, 'больше не гость';
  raise notice '   ✓ после сохранения кабинета ограничений нет, все 6 заказов на месте';

  -- брошенный гость с заказами и клиентами удаляется, остальные — нет
  insert into public.clients (workspace_id, name, phone) values (wo, 'Старый клиент', '+996700000001');
  insert into public.orders (workspace_id, client_name, product_ru) values (wo, 'Старый клиент', 'Старый товар');
  perform set_config('request.uid', '', false);
  assert pg_temp.err('select public.guest_cleanup(3)') = 'guest_cleanup_days', 'меньше 7 дней — нельзя';
  update public.profiles set guest_seen_at = now() where user_id = NEW;   -- зашёл сегодня
  assert public.guest_cleanup() = 1, 'удалён один брошенный гость';
  assert not exists (select 1 from auth.users where id = OLD), 'брошенный гость удалён';
  assert not exists (select 1 from public.workspaces where id = wo), 'и его кабинет';
  assert not exists (select 1 from public.orders where workspace_id = wo) and not exists (select 1 from public.clients where workspace_id = wo), 'и заказы с клиентами';
  assert exists (select 1 from auth.users where id = NEW), 'свежий гость остался';
  assert exists (select 1 from auth.users where id = G) and (select count(*) from public.orders where workspace_id = wg) = 6, 'сохранивший кабинет — остался со всеми заказами';
  assert exists (select 1 from auth.users where id = R) and (select count(*) from public.orders where workspace_id = wr) = 6, 'обычный байер не тронут';
  assert public.guest_cleanup() = 0, 'второй запуск ничего не удаляет';
  raise notice '   ✓ guest_cleanup: удаляет только брошенных гостей (30 дней без захода) вместе с данными';
end $$;

do $$ begin
  assert not has_function_privilege('anon', 'public.guest_status()', 'execute'), 'без входа статус гостя закрыт';
  assert has_function_privilege('authenticated', 'public.guest_status()', 'execute'), 'вошедшему — открыт';
  assert not has_function_privilege('authenticated', 'public.guest_cleanup(int)', 'execute'), 'удаление гостей — только из базы';
  assert not has_function_privilege('authenticated', 'public._ws_is_guest(uuid)', 'execute'), 'служебная функция закрыта';
  assert (select count(*) from public.schema_migrations where version = 94) = 1, 'отметка 94';
  raise notice '   ✓ права и отметка файла 94';
end $$;
SQL
echo "✅ Файл 94: гостевой кабинет — проверки пройдены"
