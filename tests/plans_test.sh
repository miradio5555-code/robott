#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 87 (тарифы free / pro / vip) на временной базе.
#
#   bash tests/plans_test.sh        (входит в bash tests/run_db_tests.sh)
#
# Настоящую базу не трогает: поднимает пустой Postgres в Docker, применяет файлы 0–87 и проверяет:
# 30 заказов в месяц на бесплатном тарифе, 31-й — ошибка plan_limit (и при вставке пачкой тоже);
# заявки клиентов принимаются сверх лимита; заказы прошлого месяца не считаются; на Pro лимита нет;
# помощники: на free нельзя, на Pro один (открытое приглашение занимает место), на VIP без ограничений;
# новое подключение WhatsApp на free — ошибка; байер не может сам поменять тариф;
# тариф с прошедшей датой «до» становится бесплатным; my_plan видит только кабинет и админ;
# admin_set_plan — только админ, пишет историю; файл запускается повторно.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-plans-$$"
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
for f in $(ls migration_*.sql | sort -V | awk -F_ '{ if ($2+0 <= 87) print }'); do q < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; exit 1; }; done
q < migration_87_plans.sql >/dev/null 2>&1 || { echo "❌ Файл 87 нельзя запустить повторно"; exit 1; }

q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
-- p1 — байер на бесплатном, p2 — байер для Pro/VIP, p3/p4/p5 — помощники, x — чужой байер
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'p1@test'), ('00000000-0000-0000-0000-0000000000c2', 'p2@test'),
  ('00000000-0000-0000-0000-0000000000c3', 'p3@test'), ('00000000-0000-0000-0000-0000000000c4', 'p4@test'),
  ('00000000-0000-0000-0000-0000000000c5', 'p5@test'), ('00000000-0000-0000-0000-0000000000c9', 'x@test')
on conflict do nothing;
insert into public.profiles (user_id, role, full_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'buyer', 'Free'), ('00000000-0000-0000-0000-0000000000c2', 'buyer', 'Pro'),
  ('00000000-0000-0000-0000-0000000000c3', 'buyer', 'H3'), ('00000000-0000-0000-0000-0000000000c4', 'buyer', 'H4'),
  ('00000000-0000-0000-0000-0000000000c5', 'buyer', 'H5'), ('00000000-0000-0000-0000-0000000000c9', 'buyer', 'X')
on conflict (user_id) do update set role = excluded.role, full_name = excluded.full_name, is_active = true;
insert into public.workspaces (id, name, owner_id) values
  ('00000000-0000-0000-0000-00000000c001', 'Free', '00000000-0000-0000-0000-0000000000c1'),
  ('00000000-0000-0000-0000-00000000c002', 'Pro',  '00000000-0000-0000-0000-0000000000c2');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000000c1', 'owner'),
  ('00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-0000000000c2', 'owner');
-- 10 заказов прошлого месяца (не считаются) и 29 этого
insert into public.orders (workspace_id, client_name, product_ru, created_at)
select '00000000-0000-0000-0000-00000000c001', 'К', 'Т', public._plan_month_start() - interval '2 days' from generate_series(1, 10);
insert into public.orders (workspace_id, client_name, product_ru)
select '00000000-0000-0000-0000-00000000c001', 'К', 'Т' from generate_series(1, 29);

do $$ declare j jsonb; ok boolean; n int; begin
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000c1', false);
  j := public.my_plan('00000000-0000-0000-0000-00000000c001');
  assert j->>'plan' = 'free' and (j->>'used')::int = 29 and (j->>'limit')::int = 30, 'free: 29 из 30 ' || j::text;
  assert jsonb_array_length(j->'plans') = 3, 'три тарифа';
  insert into public.orders (workspace_id, client_name, product_ru) values ('00000000-0000-0000-0000-00000000c001', 'К', '30-й');
  ok := false;
  begin
    insert into public.orders (workspace_id, client_name, product_ru) values ('00000000-0000-0000-0000-00000000c001', 'К', '31-й');
  exception when others then ok := sqlerrm = 'plan_limit'; end;
  assert ok, '31-й заказ на free — plan_limit';
  insert into public.orders (workspace_id, client_name, product_ru, source) values ('00000000-0000-0000-0000-00000000c001', 'К', 'заявка', 'request');
  raise notice '   ✓ free: 30 заказов в месяц, 31-й не сохраняется; прошлый месяц не считается; заявка клиента принимается';

  -- байер не может сам поменять тариф
  ok := false;
  begin update public.workspaces set plan = 'vip' where id = '00000000-0000-0000-0000-00000000c001';
  exception when others then ok := sqlerrm = 'plan_forbidden'; end;
  assert ok, 'байер не меняет тариф';
  ok := false;
  begin perform public.admin_set_plan('00000000-0000-0000-0000-00000000c001', 'vip', null, null);
  exception when others then ok := sqlerrm = 'forbidden'; end;
  assert ok, 'admin_set_plan — только админ';
  -- чужой кабинет
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000c9', false);
  ok := false;
  begin perform public.my_plan('00000000-0000-0000-0000-00000000c001');
  exception when others then ok := sqlerrm = 'forbidden'; end;
  assert ok, 'чужой не видит тариф';
  raise notice '   ✓ тариф меняет только администратор; чужой кабинет тариф не видит';
end $$;

-- пачка (как импорт): на Pro с истёкшим сроком — снова free, 35 строк одной командой не проходят
do $$ declare ok boolean; n int; j jsonb; begin
  perform set_config('request.uid', '00000000-0000-0000-0000-00000000000a', false);
  update public.workspaces set plan = 'pro', plan_until = now() - interval '1 day' where id = '00000000-0000-0000-0000-00000000c002';
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000c2', false);
  j := public.my_plan('00000000-0000-0000-0000-00000000c002');
  assert j->>'plan' = 'free' and (j->>'expired')::boolean, 'истёкший Pro = free';
  ok := false;
  begin
    insert into public.orders (workspace_id, client_name, product_ru)
    select '00000000-0000-0000-0000-00000000c002', 'К', 'Т' from generate_series(1, 35);
  exception when others then ok := sqlerrm = 'plan_limit'; end;
  assert ok, 'пачка 35 строк на free — plan_limit';
  select count(*) into n from public.orders where workspace_id = '00000000-0000-0000-0000-00000000c002';
  assert n = 0, 'пачка откатилась целиком';
  raise notice '   ✓ истёкший тариф становится бесплатным; пачка сверх лимита не сохраняется целиком';

  perform set_config('request.uid', '00000000-0000-0000-0000-00000000000a', false);
  j := public.admin_set_plan('00000000-0000-0000-0000-00000000c002', 'pro', (now() at time zone 'Asia/Bishkek')::date + 30, 'оплатил');
  assert j->>'plan' = 'pro' and j->>'until' is not null and j->'limit' = 'null'::jsonb, 'Pro включён ' || j::text;
  select count(*) into n from public.admin_plan_history('00000000-0000-0000-0000-00000000c002');
  assert n = 1, 'история';
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000c2', false);
  insert into public.orders (workspace_id, client_name, product_ru)
  select '00000000-0000-0000-0000-00000000c002', 'К', 'Т' from generate_series(1, 40);
  raise notice '   ✓ на Pro заказов без лимита; включение тарифа пишется в историю';
end $$;

-- помощники
do $$ declare ok boolean; begin
  -- free: нельзя пригласить
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000c1', false);
  ok := false;
  begin insert into public.team_invites (workspace_id, created_by) values ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000000c1');
  exception when others then ok := sqlerrm = 'plan_team'; end;
  assert ok, 'free: приглашение — plan_team';
  -- pro: одно приглашение можно, второе — нет (первое ещё открыто)
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000c2', false);
  insert into public.team_invites (workspace_id, created_by) values ('00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-0000000000c2');
  ok := false;
  begin insert into public.team_invites (workspace_id, created_by) values ('00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-0000000000c2');
  exception when others then ok := sqlerrm = 'plan_team'; end;
  assert ok, 'pro: второе приглашение — plan_team';
  delete from public.team_invites where workspace_id = '00000000-0000-0000-0000-00000000c002';
  -- помощник вступил (вставка строки под самим помощником)
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000c3', false);
  insert into public.workspace_members (workspace_id, user_id, role) values ('00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-0000000000c3', 'staff');
  ok := false;
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000c4', false);
  begin insert into public.workspace_members (workspace_id, user_id, role) values ('00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-0000000000c4', 'staff');
  exception when others then ok := sqlerrm = 'plan_team'; end;
  assert ok, 'pro: второй помощник — plan_team';
  raise notice '   ✓ помощники: на free нельзя, на Pro один (открытое приглашение занимает место)';

  perform set_config('request.uid', '00000000-0000-0000-0000-00000000000a', false);
  perform public.admin_set_plan('00000000-0000-0000-0000-00000000c002', 'vip', null, null);
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000c4', false);
  insert into public.workspace_members (workspace_id, user_id, role) values ('00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-0000000000c4', 'staff');
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000c5', false);
  insert into public.workspace_members (workspace_id, user_id, role) values ('00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-0000000000c5', 'staff');
  raise notice '   ✓ VIP: помощники без ограничений';
end $$;

-- WhatsApp
do $$ declare ok boolean; begin
  insert into public.wa_pairing (workspace_id) values ('00000000-0000-0000-0000-00000000c001'), ('00000000-0000-0000-0000-00000000c002') on conflict do nothing;
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000c1', false);
  ok := false;
  begin perform public.wa_request_connection('00000000-0000-0000-0000-00000000c001', 'connect');
  exception when others then ok := sqlerrm = 'plan_whatsapp'; end;
  assert ok, 'free: подключение WhatsApp — plan_whatsapp';
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000c2', false);
  perform public.wa_request_connection('00000000-0000-0000-0000-00000000c002', 'connect');
  raise notice '   ✓ WhatsApp: на free новое подключение закрыто, на VIP работает';
end $$;
SQL
echo "✅ Файл 87: тарифы — проверки пройдены"
