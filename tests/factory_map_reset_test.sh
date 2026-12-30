#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 80 («Карта фабрик» администратора: старые фабрики убраны, копия сохранена) на временной базе.
#
#   bash tests/factory_map_reset_test.sh        (входит в bash tests/run_db_tests.sh)
#
# Первый запуск: полная копия карты в factory_map_backups, в карте пусто в factories/visits, журнал с одной записью,
# районы, план и новости на месте, версия +1. Повторный запуск не трогает фабрики, добавленные после первого.
# Личные карты байеров не меняются. Копии не видны ни байеру, ни посетителю без входа.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-fmapreset-$$"
IMAGE="${PG_IMAGE:-postgres:16-alpine}"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=test "$IMAGE" >/dev/null
for _ in $(seq 1 30); do docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
sleep 1
q() { docker exec -i "$NAME" psql -U postgres -q -v ON_ERROR_STOP=1 "$@"; }

q < tests/supabase_stub.sql >/dev/null
q < supabase_schema.sql >/dev/null 2>&1
for f in $(ls migration_*.sql | sort -V | awk -F_ '{ if ($2+0 <= 79) print }'); do q < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; exit 1; }; done
q < factory-map/setup.sql >/dev/null || { echo "❌ factory-map/setup.sql не запустился"; exit 1; }

# карта администратора и личная карта байера «до файла 80»
q >/dev/null <<'SQL'
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d1', 'buyer@test') on conflict do nothing;
insert into public.factory_map_data (name, data) values ('main', '{
  "factories":[{"id":"f1","company_cn":"东莞市甲有限公司"},{"id":"f2","company_cn":"东莞市乙有限公司"}],
  "visits":[{"id":"v1","factoryId":"f1","status":"planned"}],
  "logs":[{"date":"2026-11-01","text":"Карточка 东莞市甲有限公司 сохранена"}],
  "areas":[{"id":"humen","status":"collecting"}],"tasks":[{"week":"1","text":"План"}],
  "news":[{"id":"n1"}],"cities":[{"id":"dongguan"}],"schemaVersion":2}');
select set_config('request.uid', '00000000-0000-0000-0000-0000000000d1', false);   -- личную карту создаёт сам байер
insert into public.factory_maps (user_id, data) values ('00000000-0000-0000-0000-0000000000d1',
  '{"factories":[{"id":"b1","company_cn":"我的工厂"}],"areas":[],"tasks":[]}');
SQL

echo "▶ Файл 80 и повторный запуск…"
q < migration_80_factory_map_reset.sql >/dev/null || { echo "❌ файл 80 не запустился"; exit 1; }

q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
do $$
begin
  assert (select count(*) from public.factory_map_backups) = 1, 'одна копия карты';
  assert (select jsonb_array_length(data->'factories') = 2 and jsonb_array_length(data->'visits') = 1 and version = 1
            from public.factory_map_backups), 'в копии всё как было';
  assert (select jsonb_array_length(data->'factories') = 0 and jsonb_array_length(data->'visits') = 0
             and jsonb_array_length(data->'logs') = 1 and version = 2
            from public.factory_map_data where name = 'main'), 'в карте фабрик и поездок нет, версия +1';
  assert (select data->'areas' = '[{"id":"humen","status":"collecting"}]' and jsonb_array_length(data->'tasks') = 1
             and jsonb_array_length(data->'news') = 1 and jsonb_array_length(data->'cities') = 1 and data->>'schemaVersion' = '2'
            from public.factory_map_data where name = 'main'), 'районы, план, новости и города на месте';
  assert (select jsonb_array_length(data->'factories') from public.factory_maps) = 1, 'личная карта байера не тронута';
  -- администратор добавил свою фабрику, файл запустили ещё раз
  update public.factory_map_data set data = jsonb_set(data, '{factories}', '[{"id":"n1","company_cn":"我知道的工厂"}]'), version = version + 1 where name = 'main';
end $$;
SQL
q < migration_80_factory_map_reset.sql >/dev/null || { echo "❌ повторный запуск файла 80 упал"; exit 1; }

q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
do $$
begin
  assert (select count(*) from public.factory_map_backups) = 1, 'повторный запуск копий не добавил';
  assert (select data->'factories'->0->>'id' from public.factory_map_data where name = 'main') = 'n1', 'новая фабрика после повторного запуска на месте';
  raise notice '   ✓ копия сохранена, старые фабрики и поездки убраны, районы/план/новости целы, повторный запуск ничего не удаляет';
end $$;
set role authenticated;
select set_config('request.uid', '00000000-0000-0000-0000-0000000000d1', false);
do $$ begin
  perform 1 from public.factory_map_backups;
  raise exception 'байер прочитал копии карты';
exception when insufficient_privilege then null;
end $$;
reset role;
set role anon;
do $$ begin
  perform 1 from public.factory_map_backups;
  raise exception 'посетитель прочитал копии карты';
exception when insufficient_privilege then null;
end $$;
reset role;
\echo '   ✓ копии карты не видны ни байеру, ни посетителю без входа'
SQL

echo "✅ Файл 80: проверки пройдены"
