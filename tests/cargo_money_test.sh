#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 103 (касса, расходы, прибыль рейса, отчёт карго) на временной базе.   bash tests/cargo_money_test.sh
# Поднимает пустой Postgres в Docker, применяет файлы 0–103 и запускает tests/cargo_money_checks.sql.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-money-$$"
IMAGE="${PG_IMAGE:-postgres:16-alpine}"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=test "$IMAGE" >/dev/null
for _ in $(seq 1 30); do docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
sleep 1
q() { docker exec -i "$NAME" psql -U postgres -q -v ON_ERROR_STOP=1 "$@"; }
q < tests/supabase_stub.sql >/dev/null
q < supabase_schema.sql >/dev/null 2>&1
for f in $(ls migration_*.sql | sort -V | awk -F_ '{ if ($2+0 <= 103) print }'); do q < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; q < "$f" 2>&1 | grep -m3 ERROR; exit 1; }; done
q < migration_103_cargo_money.sql >/dev/null 2>&1 || { echo "❌ Файл 103 нельзя запустить повторно"; exit 1; }
q < tests/cargo_money_checks.sql 2>&1 | sed -e 's/^NOTICE:  //'
echo "✅ Файл 103: касса, расходы, прибыль рейса, отчёт карго"
