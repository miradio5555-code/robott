#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 88 (оплата тарифа за год) на временной базе.
#
#   bash tests/plans_year_test.sh        (входит в bash tests/run_db_tests.sh)
#
# Поднимает пустой Postgres в Docker, применяет файлы 0–88 и проверяет: цены за год Pro 13 490 и VIP 35 900,
# у бесплатного цены за год нет; public_plans отдаёт price_year (и гостю); повторный запуск файла
# не перезаписывает изменённую цену за год.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-plans-year-$$"
IMAGE="${PG_IMAGE:-postgres:16-alpine}"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=test "$IMAGE" >/dev/null
for _ in $(seq 1 30); do docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
sleep 1
q() { docker exec -i "$NAME" psql -U postgres -q -v ON_ERROR_STOP=1 "$@"; }

q < tests/supabase_stub.sql >/dev/null
q < supabase_schema.sql >/dev/null 2>&1
for f in $(ls migration_*.sql | sort -V | awk -F_ '{ if ($2+0 <= 88) print }'); do q < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; exit 1; }; done

q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
do $$ declare j jsonb; begin
  j := public.public_plans();
  assert (select (e->>'price_year')::numeric from jsonb_array_elements(j) e where e->>'code' = 'pro') = 13490, 'pro: 13 490 в год';
  assert (select (e->>'price_year')::numeric from jsonb_array_elements(j) e where e->>'code' = 'vip') = 35900, 'vip: 35 900 в год';
  assert (select e->'price_year' from jsonb_array_elements(j) e where e->>'code' = 'free') = 'null'::jsonb, 'free: без цены за год';
  assert has_function_privilege('anon', 'public.public_plans()', 'execute'), 'гость видит тарифы';
  raise notice '   ✓ цены за год: Pro 13 490, VIP 35 900, у бесплатного нет';
  update public.platform_plans set price_year_som = 12990 where code = 'pro';
end $$;
SQL
q < migration_88_plans_year.sql >/dev/null 2>&1 || { echo "❌ Файл 88 нельзя запустить повторно"; exit 1; }
q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
do $$ begin
  assert (select price_year_som from public.platform_plans where code = 'pro') = 12990, 'повторный запуск не трогает цену';
  raise notice '   ✓ повторный запуск не перезаписывает изменённую цену за год';
end $$;
SQL
echo "✅ Файл 88: оплата за год — проверки пройдены"
