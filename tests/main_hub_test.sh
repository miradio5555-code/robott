#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 109 (один склад в Китае) на временной базе.   bash tests/main_hub_test.sh
# Поднимает пустой Postgres в Docker, применяет файлы 0–109 и запускает tests/main_hub_checks.sql.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-mhub-$$"
IMAGE="${PG_IMAGE:-postgres:16-alpine}"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=test "$IMAGE" >/dev/null
for _ in $(seq 1 30); do docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
sleep 1
q() { docker exec -i "$NAME" psql -U postgres -q -v ON_ERROR_STOP=1 "$@"; }
q < tests/supabase_stub.sql >/dev/null
q < supabase_schema.sql >/dev/null 2>&1
for f in $(ls migration_*.sql | sort -V | awk -F_ '{ if ($2+0 <= 109) print }'); do q < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; q < "$f" 2>&1 | grep -m3 ERROR; exit 1; }; done
q < migration_109_main_hub.sql >/dev/null 2>&1 || { echo "❌ Файл 109 нельзя запустить повторно"; exit 1; }
q < tests/main_hub_checks.sql 2>&1 | sed -e 's/^NOTICE:  //'
echo "✅ Файл 109: один склад в Китае"
