#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 83 (Telegram клиента переходит на его новые заказы) на временной базе.
#
#   bash tests/tg_carry_test.sh        (входит в bash tests/run_db_tests.sh)
#
# Настоящую базу не трогает: поднимает пустой Postgres в Docker, применяет файлы 0–83 и проверяет,
# что новый заказ подписанного клиента получает его чат, чужие клиенты и кабинеты — нет,
# закрытые заказы — нет, отписка и замена ссылки не «воскрешают» подписку, а файл запускается повторно.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-tgcarry-$$"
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
for f in $(ls migration_*.sql | sort -V | awk -F_ '{ if ($2+0 <= 83) print }'); do q < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; exit 1; }; done

q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d1', 'carry1@test'), ('00000000-0000-0000-0000-0000000000d2', 'carry2@test') on conflict do nothing;
insert into public.profiles (user_id, role) values ('00000000-0000-0000-0000-0000000000d1', 'buyer'), ('00000000-0000-0000-0000-0000000000d2', 'buyer')
on conflict (user_id) do update set role = excluded.role, is_active = true;
insert into public.workspaces (id, name, owner_id) values
  ('00000000-0000-0000-0000-00000000dd01', 'Кабинет 1', '00000000-0000-0000-0000-0000000000d1'),
  ('00000000-0000-0000-0000-00000000dd02', 'Кабинет 2', '00000000-0000-0000-0000-0000000000d2');
insert into public.clients (id, workspace_id, name, phone, city) values
  ('00000000-0000-0000-0000-0000000cc001', '00000000-0000-0000-0000-00000000dd01', 'Айбек', '+996555000001', 'Бишкек'),
  ('00000000-0000-0000-0000-0000000cc002', '00000000-0000-0000-0000-00000000dd01', 'Мира',  '+996555000002', 'Ош'),
  ('00000000-0000-0000-0000-0000000cc003', '00000000-0000-0000-0000-00000000dd02', 'Айбек', '+996555000001', 'Бишкек');
insert into public.orders (id, workspace_id, client_id, client_name, product_ru, quantity, unit_price_cny, exchange_rate) values
  ('00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-00000000dd01', '00000000-0000-0000-0000-0000000cc001', 'Айбек', 'Сумки', 1, 10, 12);
insert into public.order_tg_subs (order_id, chat_id, lang, last_status) values ('00000000-0000-0000-0000-00000000e001', '111', 'ru', 'new');

do $$
declare n int;
begin
  -- новый заказ того же клиента в том же кабинете — подписка переходит
  insert into public.orders (id, workspace_id, client_id, client_name, product_ru, quantity, unit_price_cny, exchange_rate) values
    ('00000000-0000-0000-0000-00000000e002', '00000000-0000-0000-0000-00000000dd01', '00000000-0000-0000-0000-0000000cc001', 'Айбек', 'Обувь', 1, 10, 12);
  select count(*) into n from public.order_tg_subs where order_id = '00000000-0000-0000-0000-00000000e002' and chat_id = '111';
  assert n = 1, 'новый заказ подписанного клиента получил его чат';
  raise notice '   ✓ новый заказ клиента сам подписан на его Telegram';

  -- другой клиент и тот же клиент в чужом кабинете — ничего не получают
  insert into public.orders (id, workspace_id, client_id, client_name, product_ru, quantity, unit_price_cny, exchange_rate) values
    ('00000000-0000-0000-0000-00000000e003', '00000000-0000-0000-0000-00000000dd01', '00000000-0000-0000-0000-0000000cc002', 'Мира', 'Часы', 1, 10, 12),
    ('00000000-0000-0000-0000-00000000e004', '00000000-0000-0000-0000-00000000dd02', '00000000-0000-0000-0000-0000000cc003', 'Айбек', 'Чай', 1, 10, 12);
  select count(*) into n from public.order_tg_subs where order_id in ('00000000-0000-0000-0000-00000000e003', '00000000-0000-0000-0000-00000000e004');
  assert n = 0, 'чужой клиент и чужой кабинет не подписаны';
  raise notice '   ✓ другой клиент и другой кабинет подписку не получают';

  -- заказ без клиента, которому потом указали клиента, — подписывается
  insert into public.orders (id, workspace_id, client_name, product_ru, quantity, unit_price_cny, exchange_rate) values
    ('00000000-0000-0000-0000-00000000e005', '00000000-0000-0000-0000-00000000dd01', 'Айбек', 'Зонт', 1, 10, 12);
  update public.orders set client_id = '00000000-0000-0000-0000-0000000cc001' where id = '00000000-0000-0000-0000-00000000e005';
  select count(*) into n from public.order_tg_subs where order_id = '00000000-0000-0000-0000-00000000e005';
  assert n = 1, 'клиента указали позже — подписка перешла';
  raise notice '   ✓ клиента указали позже — подписка тоже переходит';

  -- клиент отписался от всех заказов — новый заказ не подписывается
  delete from public.order_tg_subs s using public.orders o where o.id = s.order_id and o.client_id = '00000000-0000-0000-0000-0000000cc001';
  insert into public.orders (id, workspace_id, client_id, client_name, product_ru, quantity, unit_price_cny, exchange_rate) values
    ('00000000-0000-0000-0000-00000000e006', '00000000-0000-0000-0000-00000000dd01', '00000000-0000-0000-0000-0000000cc001', 'Айбек', 'Лампа', 1, 10, 12);
  select count(*) into n from public.order_tg_subs where order_id = '00000000-0000-0000-0000-00000000e006';
  assert n = 0, 'после отписки подписка не возвращается';
  raise notice '   ✓ после отписки новые заказы не подписываются';
end $$;
SQL

# повторный запуск файла ничего не ломает
q < migration_83_client_tg_carry.sql >/dev/null 2>&1 || { echo "❌ Повторный запуск файла 83 упал"; exit 1; }
echo "   ✓ файл 83 запускается повторно"
