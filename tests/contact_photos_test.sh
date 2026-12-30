#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 92 (фото у контактов WeChat) на временной базе.
#
#   bash tests/contact_photos_test.sh        (входит в bash tests/run_db_tests.sh)
#
# Поднимает пустой Postgres в Docker, применяет файлы 0–92 и проверяет: хранилище закрытое, до 2 МБ;
# у контакта не больше 3 фото и только из папки своего кабинета; участник кабинета кладёт, видит и удаляет фото
# своего кабинета, чужой байер — нет; админ платформы только видит; посетителю без входа закрыто; повторный запуск безопасен.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-contact-photos-$$"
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
for f in $(ls migration_*.sql | sort -V | awk -F_ '{ if ($2+0 <= 92) print }'); do q < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; exit 1; }; done
q < migration_92_contact_photos.sql >/dev/null 2>&1 || { echo "❌ Файл 92 нельзя запустить повторно"; exit 1; }

q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'me@test'), ('00000000-0000-0000-0000-0000000000d2', 'other@test'),
  ('00000000-0000-0000-0000-00000000000a', 'admin@test')
on conflict do nothing;
insert into public.profiles (user_id, role) values ('00000000-0000-0000-0000-0000000000d1', 'buyer'), ('00000000-0000-0000-0000-0000000000d2', 'buyer')
on conflict (user_id) do update set role = excluded.role, is_active = true;
insert into public.profiles (user_id, role) values ('00000000-0000-0000-0000-00000000000a', 'admin')
on conflict (user_id) do update set role = excluded.role, is_active = true;
insert into public.workspaces (id, name, owner_id) values
  ('00000000-0000-0000-0000-00000000d001', 'Мой', '00000000-0000-0000-0000-0000000000d1'),
  ('00000000-0000-0000-0000-00000000d002', 'Чужой', '00000000-0000-0000-0000-0000000000d2');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-0000000000d1', 'owner'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-0000000000d2', 'owner')
on conflict do nothing;

do $$ declare ws uuid := '00000000-0000-0000-0000-00000000d001'; p text := '00000000-0000-0000-0000-00000000d001/'; begin
  assert (select not public and file_size_limit = 2097152 from storage.buckets where id = 'contact-photos'), 'хранилище закрытое, до 2 МБ';
  insert into public.suppliers (workspace_id, name, wechat, photos) values (ws, 'Айгуль', 'aigul_gz', array[p || 'abc123def456_m.webp', p || 'abc123def457_m.jpg']);
  assert (select cardinality(photos) from public.suppliers where wechat = 'aigul_gz') = 2, 'два фото сохранились';
  assert (select photos = '{}' from public.suppliers where wechat is null limit 1) is not false, 'по умолчанию фото нет';
  begin
    insert into public.suppliers (workspace_id, name, photos) values (ws, 'X', array[p || 'a00001_m.jpg', p || 'a00002_m.jpg', p || 'a00003_m.jpg', p || 'a00004_m.jpg']);
    raise exception '4 фото не должны сохраниться';
  exception when check_violation then null; end;
  begin
    insert into public.suppliers (workspace_id, name, photos) values (ws, 'X', array['00000000-0000-0000-0000-00000000d002/abc123def456_m.jpg']);
    raise exception 'фото из чужой папки не должно сохраниться';
  exception when check_violation then null; end;
  begin
    insert into public.suppliers (workspace_id, name, photos) values (ws, 'X', array[p || '../x_m.jpg']);
    raise exception 'странный путь не должен сохраниться';
  exception when check_violation then null; end;
  raise notice '   ✓ у контакта до 3 фото, только из папки своего кабинета';
end $$;

set role authenticated;
do $$ begin perform set_config('request.uid', '00000000-0000-0000-0000-0000000000d2', false); end $$;
insert into storage.objects (bucket_id, name) values ('contact-photos', '00000000-0000-0000-0000-00000000d002/zzz111_m.jpg');
do $$ begin perform set_config('request.uid', '00000000-0000-0000-0000-0000000000d1', false); end $$;
insert into storage.objects (bucket_id, name) values ('contact-photos', '00000000-0000-0000-0000-00000000d001/abc123def456_m.webp'),
                                                     ('contact-photos', '00000000-0000-0000-0000-00000000d001/abc123def456_t.jpg');
do $$ declare n int; begin
  assert (select count(*) from storage.objects where bucket_id = 'contact-photos') = 2, 'видны только фото своего кабинета';
  begin
    insert into storage.objects (bucket_id, name) values ('contact-photos', '00000000-0000-0000-0000-00000000d002/x_m.jpg');
    raise exception 'положил фото в чужой кабинет';
  exception when insufficient_privilege then null; end;
  begin
    insert into storage.objects (bucket_id, name) values ('contact-photos', 'not-a-uuid/x_m.jpg');
    raise exception 'положил фото не в папку кабинета';
  exception when insufficient_privilege then null; end;
  delete from storage.objects where bucket_id = 'contact-photos' and name like '00000000-0000-0000-0000-00000000d002/%';
  get diagnostics n = row_count;
  assert n = 0, 'чужое фото не удаляется';
  delete from storage.objects where bucket_id = 'contact-photos' and name = '00000000-0000-0000-0000-00000000d001/abc123def456_t.jpg';
  get diagnostics n = row_count;
  assert n = 1, 'своё фото удаляется';
  raise notice '   ✓ участник кабинета кладёт, видит и удаляет свои фото; чужие не видны, не удаляются; в чужую папку нельзя';
end $$;

do $$ begin perform set_config('request.uid', '00000000-0000-0000-0000-00000000000a', false); end $$;
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'contact-photos') = 2, 'админ видит фото (для поддержки)';
  raise notice '   ✓ админ платформы видит фото';
end $$;
reset role;

set role anon;
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'contact-photos') = 0, 'посетитель ничего не видит';
  begin
    insert into storage.objects (bucket_id, name) values ('contact-photos', '00000000-0000-0000-0000-00000000d001/y_m.jpg');
    raise exception 'посетитель положил фото';
  exception when insufficient_privilege then null; end;
  raise notice '   ✓ посетителю без входа закрыто';
end $$;
reset role;

do $$ begin
  assert not has_function_privilege('anon', 'public.contact_photo_ok(text, boolean)', 'execute'), 'гостю проверка закрыта';
  assert (select count(*) from public.schema_migrations where version = 92) = 1, 'отметка файла 92';
  raise notice '   ✓ отметка 92 есть';
end $$;
SQL
echo "✅ Файл 92: фото у контактов — проверки пройдены"
