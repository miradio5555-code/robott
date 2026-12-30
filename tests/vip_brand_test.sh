#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 90 (VIP — свой бренд на страницах клиента) на временной базе.
#
#   bash tests/vip_brand_test.sh        (входит в bash tests/run_db_tests.sh)
#
# Поднимает пустой Postgres в Docker, применяет файлы 0–90 и проверяет: на бесплатном white = false;
# на VIP — white = true в ws_brand, get_shop и get_request_form; страница заявки отдаёт логотип; гостю доступны
# только get_shop и get_request_form, ws_brand закрыта.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-vip-brand-$$"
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
for f in $(ls migration_*.sql | sort -V | awk -F_ '{ if ($2+0 <= 90) print }'); do q < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; exit 1; }; done
q < migration_90_vip_brand.sql >/dev/null 2>&1 || { echo "❌ Файл 90 нельзя запустить повторно"; exit 1; }

q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e1', 'v@test') on conflict do nothing;
insert into public.profiles (user_id, role, full_name) values ('00000000-0000-0000-0000-0000000000e1', 'buyer', 'V')
on conflict (user_id) do update set role = excluded.role, is_active = true;
insert into public.workspaces (id, name, owner_id, logo_path, request_token) values
  ('00000000-0000-0000-0000-00000000e001', 'Бакыт Трейд', '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000e001/logo.png', repeat('e', 32));

do $$ declare ws uuid := '00000000-0000-0000-0000-00000000e001'; tok text := repeat('e', 32); j json; begin
  assert (public.ws_brand(ws)->>'white')::boolean = false, 'бесплатный: white = false';
  assert (public.get_shop(tok)->>'white')::boolean = false, 'витрина бесплатного: white = false';
  j := public.get_request_form(tok);
  assert j->>'name' = 'Бакыт Трейд' and j->>'logo' = '00000000-0000-0000-0000-00000000e001/logo.png' and (j->>'white')::boolean = false, 'заявка: название и логотип ' || j::text;
  raise notice '   ✓ бесплатный: white = false; страница заявки отдаёт название и логотип';

  perform set_config('request.uid', '00000000-0000-0000-0000-00000000000a', false);   -- админ включает VIP
  perform public.admin_set_plan(ws, 'vip', null, 'тест');
  perform set_config('request.uid', '', false);
  assert (public.ws_brand(ws)->>'white')::boolean, 'VIP: white в ws_brand';
  assert (public.get_shop(tok)->>'white')::boolean, 'VIP: white в витрине';
  assert (public.get_request_form(tok)->>'white')::boolean, 'VIP: white на странице заявки';
  assert (public.ws_brand(ws)->>'name') = 'Бакыт Трейд', 'название на месте';
  raise notice '   ✓ VIP: white = true на странице заказа, витрине и странице заявки';

  assert has_function_privilege('anon', 'public.get_shop(text)', 'execute'), 'гость открывает витрину';
  assert has_function_privilege('anon', 'public.get_request_form(text)', 'execute'), 'гость открывает заявку';
  assert not has_function_privilege('anon', 'public.ws_brand(uuid)', 'execute'), 'ws_brand гостю закрыта';
  raise notice '   ✓ права: гость — только витрина и заявка, ws_brand закрыта';
end $$;
SQL
echo "✅ Файл 90: VIP — свой бренд — проверки пройдены"
