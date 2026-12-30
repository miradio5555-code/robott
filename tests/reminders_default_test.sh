#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 85 (напоминания об оплате включены по умолчанию, срок оплаты ставится сам) на временной базе.
#
#   bash tests/reminders_default_test.sh        (входит в bash tests/run_db_tests.sh)
#
# Настоящую базу не трогает: поднимает пустой Postgres в Docker, применяет файлы 0–85 и проверяет,
# что кабинет без настроек получил включённые напоминания, а настроенный владельцем — не изменился;
# что новый кабинет сразу включён; что срок оплаты ставится при переходе в «Ожидает оплаты» с ценой,
# не ставится без цены, не перезаписывает заданный срок и не возвращается, если байер его убрал;
# что при выключенных напоминаниях срок не ставится; и что файл запускается повторно.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-remdef-$$"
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

# до файла 85: кабинет A без настроек, кабинет B — владелец сам выключил напоминания
q >/dev/null <<'SQL'
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'rd1@test'), ('00000000-0000-0000-0000-0000000000a2', 'rd2@test'), ('00000000-0000-0000-0000-0000000000a3', 'rd3@test') on conflict do nothing;
insert into public.profiles (user_id, role) values ('00000000-0000-0000-0000-0000000000a1', 'buyer'), ('00000000-0000-0000-0000-0000000000a2', 'buyer'), ('00000000-0000-0000-0000-0000000000a3', 'buyer')
on conflict (user_id) do update set role = excluded.role, is_active = true;
insert into public.workspaces (id, name, owner_id) values
  ('00000000-0000-0000-0000-00000000aa01', 'Кабинет A', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-00000000aa02', 'Кабинет B', '00000000-0000-0000-0000-0000000000a2');
insert into public.workspace_members (workspace_id, user_id, role) values ('00000000-0000-0000-0000-00000000aa01', '00000000-0000-0000-0000-0000000000a1', 'owner') on conflict do nothing;
delete from public.ws_reminder_settings where workspace_id in ('00000000-0000-0000-0000-00000000aa01', '00000000-0000-0000-0000-00000000aa02');
insert into public.ws_reminder_settings (workspace_id, enabled) values ('00000000-0000-0000-0000-00000000aa02', false);
SQL
q < migration_85_reminders_default.sql >/dev/null 2>&1 || { echo "❌ Ошибка в migration_85_reminders_default.sql"; exit 1; }

q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
do $$
declare d timestamptz; n int;
begin
  assert (select enabled from public.ws_reminder_settings where workspace_id = '00000000-0000-0000-0000-00000000aa01'), 'кабинет без настроек — включено';
  assert not (select enabled from public.ws_reminder_settings where workspace_id = '00000000-0000-0000-0000-00000000aa02'), 'выключенный владельцем — не тронут';
  raise notice '   ✓ кабинет без настроек включён, выключенный владельцем — не тронут';

  insert into public.workspaces (id, name, owner_id) values ('00000000-0000-0000-0000-00000000aa03', 'Кабинет C', '00000000-0000-0000-0000-0000000000a3');
  assert (select enabled from public.ws_reminder_settings where workspace_id = '00000000-0000-0000-0000-00000000aa03'), 'новый кабинет — включено';
  raise notice '   ✓ новый кабинет сразу с включёнными напоминаниями';

  -- новый заказ → «Ожидает оплаты» с ценой: срок через 3 дня
  insert into public.orders (id, workspace_id, client_name, product_ru, quantity, unit_price_cny, exchange_rate) values
    ('00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa01', 'Айбек', 'Сумки', 1, 10, 12);
  update public.orders set client_price = 500 where id = '00000000-0000-0000-0000-00000000ab01';
  assert (select payment_due_at from public.orders where id = '00000000-0000-0000-0000-00000000ab01') is null, 'статус «Новый» — срока нет';
  update public.orders set status = 'awaiting_payment' where id = '00000000-0000-0000-0000-00000000ab01';
  select payment_due_at into d from public.orders where id = '00000000-0000-0000-0000-00000000ab01';
  assert d between now() + interval '71 hours' and now() + interval '73 hours', 'срок через 3 дня: ' || coalesce(d::text, 'null');
  raise notice '   ✓ переход в «Ожидает оплаты» с ценой — срок оплаты через 3 дня';

  -- байер убрал срок — не возвращается при следующих правках
  update public.orders set payment_due_at = null where id = '00000000-0000-0000-0000-00000000ab01';
  update public.orders set status = 'awaiting_payment', client_price = 600 where id = '00000000-0000-0000-0000-00000000ab01';
  assert (select payment_due_at from public.orders where id = '00000000-0000-0000-0000-00000000ab01') is null, 'убранный срок не возвращается';
  raise notice '   ✓ убранный байером срок сам не возвращается';

  -- без цены — срока нет; цена появилась в этом статусе — срок есть
  insert into public.orders (id, workspace_id, client_name, product_ru, quantity, unit_price_cny, exchange_rate, status) values
    ('00000000-0000-0000-0000-00000000ab02', '00000000-0000-0000-0000-00000000aa01', 'Мира', 'Обувь', 1, 10, 12, 'awaiting_payment');
  assert (select payment_due_at from public.orders where id = '00000000-0000-0000-0000-00000000ab02') is null, 'без цены — срока нет';
  update public.orders set client_price = 300 where id = '00000000-0000-0000-0000-00000000ab02';
  assert (select payment_due_at from public.orders where id = '00000000-0000-0000-0000-00000000ab02') is not null, 'цена появилась — срок есть';
  raise notice '   ✓ без цены срока нет; цена появилась — срок ставится';

  -- заданный вручную срок не перезаписывается
  insert into public.orders (id, workspace_id, client_name, product_ru, quantity, unit_price_cny, exchange_rate, client_price, payment_due_at, status) values
    ('00000000-0000-0000-0000-00000000ab03', '00000000-0000-0000-0000-00000000aa01', 'Нур', 'Часы', 1, 10, 12, 100, '2030-01-01T00:00:00Z', 'awaiting_payment');
  assert (select payment_due_at from public.orders where id = '00000000-0000-0000-0000-00000000ab03') = '2030-01-01T00:00:00Z', 'ручной срок не трогаем';
  raise notice '   ✓ заданный вручную срок не меняется';

  -- кабинет с выключенными напоминаниями — срок не ставится
  insert into public.orders (id, workspace_id, client_name, product_ru, quantity, unit_price_cny, exchange_rate, client_price, status) values
    ('00000000-0000-0000-0000-00000000ab04', '00000000-0000-0000-0000-00000000aa02', 'Бек', 'Чай', 1, 10, 12, 100, 'awaiting_payment');
  assert (select payment_due_at from public.orders where id = '00000000-0000-0000-0000-00000000ab04') is null, 'напоминания выключены — срока нет';
  raise notice '   ✓ напоминания выключены — срок не ставится';
end $$;

set request.uid = '00000000-0000-0000-0000-0000000000a1';
do $$ declare j jsonb; begin
  j := public.reminder_settings_get('00000000-0000-0000-0000-00000000aa01');
  assert (j->>'enabled')::boolean and (j->>'auto_due_days')::int = 3, 'настройки: ' || j::text;
  raise notice '   ✓ reminder_settings_get показывает «включено» и срок 3 дня';
end $$;
reset request.uid;
SQL

q < migration_85_reminders_default.sql >/dev/null 2>&1 || { echo "❌ Повторный запуск файла 85 упал"; exit 1; }
echo "   ✓ файл 85 запускается повторно"
