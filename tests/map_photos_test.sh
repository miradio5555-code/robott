#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 81 (фото «Полезных мест» в «Карте фабрик») на временной базе.
#
#   bash tests/map_photos_test.sh        (входит в bash tests/run_db_tests.sh)
#
# Хранилище map-photos закрытое. Свои фото можно класть, видеть и удалять; чужие не видны и не удаляются;
# в чужую папку положить нельзя; посетителю без входа закрыто. Повторный запуск файла ничего не ломает.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-mapphotos-$$"
IMAGE="${PG_IMAGE:-postgres:16-alpine}"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=test "$IMAGE" >/dev/null
for _ in $(seq 1 30); do docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
sleep 1
q() { docker exec -i "$NAME" psql -U postgres -q -v ON_ERROR_STOP=1 "$@"; }

q < tests/supabase_stub.sql >/dev/null
q < supabase_schema.sql >/dev/null 2>&1
for f in $(ls migration_*.sql | sort -V | awk -F_ '{ if ($2+0 <= 80) print }'); do q < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; exit 1; }; done

echo "▶ Файл 81 и повторный запуск…"
q < migration_81_map_photos.sql >/dev/null || { echo "❌ файл 81 не запустился"; exit 1; }
q < migration_81_map_photos.sql >/dev/null || { echo "❌ повторный запуск файла 81 упал"; exit 1; }

q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'me@test'), ('00000000-0000-0000-0000-0000000000e2', 'other@test')
on conflict do nothing;
do $$
begin
  assert (select not public and file_size_limit = 3145728 from storage.buckets where id = 'map-photos'), 'хранилище закрытое, до 3 МБ';
end $$;
set role authenticated;
select set_config('request.uid', '00000000-0000-0000-0000-0000000000e2', false);
insert into storage.objects (bucket_id, name) values ('map-photos', '00000000-0000-0000-0000-0000000000e2/a.jpg');
select set_config('request.uid', '00000000-0000-0000-0000-0000000000e1', false);
insert into storage.objects (bucket_id, name) values ('map-photos', '00000000-0000-0000-0000-0000000000e1/b.jpg');
do $$
declare n int;
begin
  assert (select count(*) from storage.objects where bucket_id = 'map-photos') = 1, 'видно только своё фото';
  begin
    insert into storage.objects (bucket_id, name) values ('map-photos', '00000000-0000-0000-0000-0000000000e2/x.jpg');
    raise exception 'положил фото в чужую папку';
  exception when insufficient_privilege then null;
  end;
  delete from storage.objects where bucket_id = 'map-photos' and name like '00000000-0000-0000-0000-0000000000e2/%';
  get diagnostics n = row_count;
  assert n = 0, 'чужое фото не удаляется';
  delete from storage.objects where bucket_id = 'map-photos' and name = '00000000-0000-0000-0000-0000000000e1/b.jpg';
  get diagnostics n = row_count;
  assert n = 1, 'своё фото удаляется';
  raise notice '   ✓ свои фото — класть, видеть, удалять; чужие не видны и не удаляются; в чужую папку нельзя';
end $$;
reset role;
set role anon;
do $$
begin
  assert (select count(*) from storage.objects where bucket_id = 'map-photos') = 0, 'посетитель ничего не видит';
  begin
    insert into storage.objects (bucket_id, name) values ('map-photos', 'x/y.jpg');
    raise exception 'посетитель положил фото';
  exception when insufficient_privilege then null;
  end;
  raise notice '   ✓ посетителю без входа закрыто';
end $$;
reset role;
SQL

echo "✅ Файл 81: проверки пройдены"
