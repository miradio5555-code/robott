#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 84 (утренняя сводка байеру в Telegram) на временной базе.
#
#   bash tests/buyer_digest_test.sh        (входит в bash tests/run_db_tests.sh)
#
# Настоящую базу не трогает: поднимает пустой Postgres в Docker, применяет файлы 0–84 и проверяет,
# что сводку получает только кабинет с подключённым Telegram и включённой сводкой, с 9:00 по его времени,
# один раз в день; что «повторить» и «бот заблокирован» работают; что в сводке заявки, застрявшие заказы и долг;
# что владелец выключает сводку, а чужой — нет; и что файл запускается повторно.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-digest-$$"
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
for f in $(ls migration_*.sql | sort -V | awk -F_ '{ if ($2+0 <= 84) print }'); do q < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; exit 1; }; done

q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'dg1@test'), ('00000000-0000-0000-0000-0000000000f2', 'dg2@test'), ('00000000-0000-0000-0000-0000000000f3', 'dg3@test') on conflict do nothing;
insert into public.profiles (user_id, role) values ('00000000-0000-0000-0000-0000000000f1', 'buyer'), ('00000000-0000-0000-0000-0000000000f2', 'buyer'), ('00000000-0000-0000-0000-0000000000f3', 'buyer')
on conflict (user_id) do update set role = excluded.role, is_active = true;
insert into public.workspaces (id, name, owner_id) values
  ('00000000-0000-0000-0000-00000000ff01', 'Кабинет 1', '00000000-0000-0000-0000-0000000000f1'),
  ('00000000-0000-0000-0000-00000000ff02', 'Кабинет 2', '00000000-0000-0000-0000-0000000000f2'),
  ('00000000-0000-0000-0000-00000000ff03', 'Кабинет 3', '00000000-0000-0000-0000-0000000000f3');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000ff01', '00000000-0000-0000-0000-0000000000f1', 'owner'),
  ('00000000-0000-0000-0000-00000000ff02', '00000000-0000-0000-0000-0000000000f2', 'owner')
on conflict do nothing;
insert into public.ws_telegram (workspace_id, chat_id, chat_name, connected_at) values
  ('00000000-0000-0000-0000-00000000ff01', '501', 'Байер 1', now()),
  ('00000000-0000-0000-0000-00000000ff02', '502', 'Байер 2', now());
update public.ws_telegram set digest_on = false where workspace_id = '00000000-0000-0000-0000-00000000ff02';
insert into public.orders (id, workspace_id, client_name, product_ru, quantity, unit_price_cny, exchange_rate, source, status) values
  ('00000000-0000-0000-0000-00000000fe01', '00000000-0000-0000-0000-00000000ff01', 'Айбек', 'Сумки', 1, 10, 12, 'request', 'new'),
  ('00000000-0000-0000-0000-00000000fe02', '00000000-0000-0000-0000-00000000ff01', 'Мира',  'Обувь', 1, 10, 12, 'manual', 'in_transit'),
  ('00000000-0000-0000-0000-00000000fe03', '00000000-0000-0000-0000-00000000ff01', 'Нур',   'Часы',  2, 100, 12, 'manual', 'purchasing'),
  ('00000000-0000-0000-0000-00000000fe04', '00000000-0000-0000-0000-00000000ff01', 'Бек',   'Чай',   1, 10, 12, 'manual', 'delivered');
update public.orders set client_price = 3000 where id = '00000000-0000-0000-0000-00000000fe03';
-- заказ fe02 стоит в одном статусе 20 дней
update public.orders set created_at = now() - interval '20 days' where id = '00000000-0000-0000-0000-00000000fe02';
update public.order_status_history set created_at = now() - interval '20 days' where order_id = '00000000-0000-0000-0000-00000000fe02';

do $$
declare j jsonb; d jsonb; n int;
begin
  -- 8:00 по Бишкеку (UTC+6) — рано
  j := public.digest_claim(20, date_trunc('day', now()) + interval '2 hours');
  assert jsonb_array_length(j) = 0, 'до 9:00 сводки нет: ' || j::text;
  raise notice '   ✓ до 9:00 по времени кабинета сводки нет';

  -- 10:00 — пора: только кабинет 1 (кабинет 2 выключил сводку, у кабинета 3 нет Telegram)
  j := public.digest_claim(20, date_trunc('day', now()) + interval '4 hours');
  assert jsonb_array_length(j) = 1 and j->0->>'chat_id' = '501', 'сводку берёт только кабинет 1: ' || j::text;
  d := j->0->'data';
  assert (d->'requests'->>'n')::int = 1 and d->'requests'->'top'->>0 = 'Айбек', 'новая заявка: ' || d::text;
  assert (d->'stuck'->>'n')::int = 1, 'застрявший заказ: ' || d::text;
  assert (d->'debt'->>'n')::int = 1 and (d->'debt'->'by_cur'->>'KGS')::numeric > 0, 'долг клиента: ' || d::text;
  assert (d->>'open_orders')::int = 3, 'заказов в работе (без выданного): ' || d::text;
  raise notice '   ✓ сводку получает только кабинет с Telegram и включённой сводкой; заявки, застрявшие и долг посчитаны';

  -- второй раз в тот же день — нет
  j := public.digest_claim(20, date_trunc('day', now()) + interval '5 hours');
  assert jsonb_array_length(j) = 0, 'второй раз за день — нет';
  raise notice '   ✓ один раз в день';

  -- сбой отправки: повтор, но не больше 3 раз за день
  perform public.digest_finish('00000000-0000-0000-0000-00000000ff01', 'retry');
  j := public.digest_claim(20, date_trunc('day', now()) + interval '5 hours');
  assert jsonb_array_length(j) = 1, 'после сбоя — повтор';
  perform public.digest_finish('00000000-0000-0000-0000-00000000ff01', 'retry');
  j := public.digest_claim(20, date_trunc('day', now()) + interval '5 hours');
  assert jsonb_array_length(j) = 1, 'второй повтор';
  perform public.digest_finish('00000000-0000-0000-0000-00000000ff01', 'retry');
  j := public.digest_claim(20, date_trunc('day', now()) + interval '5 hours');
  assert jsonb_array_length(j) = 0, 'после 3 сбоев — до завтра';
  raise notice '   ✓ сбой отправки — повтор, не больше 3 раз за день';

  -- завтра снова
  perform public.digest_finish('00000000-0000-0000-0000-00000000ff01', 'sent');
  j := public.digest_claim(20, date_trunc('day', now()) + interval '1 day 4 hours');
  assert jsonb_array_length(j) = 1, 'на следующий день снова';
  raise notice '   ✓ на следующий день — снова';

  -- бот заблокирован — сводка выключается
  perform public.digest_finish('00000000-0000-0000-0000-00000000ff01', 'failed');
  select count(*) into n from public.ws_telegram where workspace_id = '00000000-0000-0000-0000-00000000ff01' and not digest_on;
  assert n = 1, 'бот заблокирован — сводка выключена';
  raise notice '   ✓ бот заблокирован — сводка выключается сама';
end $$;

-- владелец включает, чужой не может
set request.uid = '00000000-0000-0000-0000-0000000000f1';
do $$ begin perform public.tg_digest_set('00000000-0000-0000-0000-00000000ff01', true); end $$;
do $$ begin
  assert (public.tg_status('00000000-0000-0000-0000-00000000ff01')->>'digest')::boolean, 'владелец включил сводку';
  raise notice '   ✓ владелец включает сводку, tg_status её показывает';
end $$;
set request.uid = '00000000-0000-0000-0000-0000000000f2';
do $$ begin
  begin
    perform public.tg_digest_set('00000000-0000-0000-0000-00000000ff01', false);
    assert false, 'чужой не должен менять сводку';
  exception when others then
    if sqlerrm not like '%forbidden%' then raise; end if;
  end;
  raise notice '   ✓ чужой кабинет сводку не меняет';
end $$;
reset request.uid;
SQL

# повторный запуск файла ничего не ломает
q < migration_84_buyer_digest.sql >/dev/null 2>&1 || { echo "❌ Повторный запуск файла 84 упал"; exit 1; }
echo "   ✓ файл 84 запускается повторно"
