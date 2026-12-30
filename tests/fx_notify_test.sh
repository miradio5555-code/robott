#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 82 (фото байера для клиентов, Telegram-уведомления клиенту по обмену) на временной базе.
#
#   bash tests/fx_notify_test.sh        (входит в bash tests/run_db_tests.sh)
#
# Без логотипа клиенты видят фото владельца, с логотипом — логотип. Подписчику заявки уходят: оплата подтверждена,
# юани отправлены, отмена, сообщение обменника, решение по спору. Своё сообщение клиенту не пересылается.
# Очередь: повтор при временной ошибке, снятие подписки при постоянной, отписка — не отправляем. Гостю всё закрыто.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-fxtgtest-$$"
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
for f in $(ls migration_*.sql | sort -V | awk -F_ '{ if ($2+0 <= 81) print }'); do q < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; exit 1; }; done
echo "▶ Файл 82 и повторный запуск…"
q < migration_82_client_face_fx_tg.sql >/dev/null || { echo "❌ файл 82 не запустился"; exit 1; }
q < migration_82_client_face_fx_tg.sql >/dev/null || { echo "❌ повторный запуск файла 82 упал"; exit 1; }

q >/dev/null <<'SQL'
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'owner@test'), ('00000000-0000-0000-0000-0000000000c1', 'other@test')
on conflict do nothing;
insert into public.profiles (user_id, role, full_name) values
  ('00000000-0000-0000-0000-0000000000b1', 'buyer', 'Обменник'), ('00000000-0000-0000-0000-0000000000c1', 'buyer', 'Чужой')
on conflict (user_id) do update set role = excluded.role, full_name = excluded.full_name, is_active = true;
delete from public.workspaces w where w.owner_id::text like '00000000-0000-0000-0000-0000000000b%'
                                   or w.owner_id::text like '00000000-0000-0000-0000-0000000000c%';
insert into public.workspaces (id, name, owner_id, request_token, fx_on, fx_tiers) values
  ('00000000-0000-0000-0000-00000000aa01', 'ULA обмен', '00000000-0000-0000-0000-0000000000b1',
   'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', true, '[{"from": 1000, "rate": 13.4}, {"from": 10000, "rate": 13.2}]'::jsonb),
  ('00000000-0000-0000-0000-00000000cc01', 'Чужой кабинет', '00000000-0000-0000-0000-0000000000c1', null, false, null);
insert into public.workspace_members (workspace_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000aa01', '00000000-0000-0000-0000-0000000000b1', 'owner'),
  ('00000000-0000-0000-0000-00000000cc01', '00000000-0000-0000-0000-0000000000c1', 'owner')
on conflict do nothing;
create schema t;
grant usage on schema t to authenticated, anon;
create table t.v (k text primary key, v text);
grant all on t.v to authenticated, anon;
create function t.err(p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'ОЖИДАЛАСЬ ОШИБКА «%», а запрос прошёл: %', p_pattern, p_sql;
exception when others then
  if sqlerrm like 'ОЖИДАЛАСЬ%' or sqlerrm !~* p_pattern then raise exception 'ожидалось «%», получено «%» в %', p_pattern, sqlerrm, p_sql; end if;
end $$;
grant execute on function t.err(text, text) to authenticated, anon;
SQL

q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
\set ON_ERROR_STOP 1
-- ===== фото владельца: только когда нет логотипа =====
update public.profiles set avatar_path = '00000000-0000-0000-0000-0000000000b1/face.jpg' where user_id = '00000000-0000-0000-0000-0000000000b1';
set role anon;
do $$
declare r json; s json; sh json;
begin
  r := public.submit_exchange('shop', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'Азамат', '+996555111222', 2000, null, null, 'alipay', 'azamat@mail.com', null);
  insert into t.v values ('r1', r->>'id');
  s := public.get_exchange_status((r->>'id')::uuid);
  assert s->'brand'->>'avatar' = '00000000-0000-0000-0000-0000000000b1/face.jpg' and s->'brand'->>'logo' is null, 'обмен: без логотипа — фото: ' || (s->'brand')::text;
  sh := public.get_shop('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  assert sh->>'avatar' = '00000000-0000-0000-0000-0000000000b1/face.jpg', 'витрина: фото';
  assert s->>'recv_method' = 'alipay' and (s->'events') is not null, 'остальные поля на месте';
  raise notice '   ✓ без логотипа клиенты видят фото владельца (обмен, витрина)';
end $$;
reset role;
update public.workspaces set logo_path = '00000000-0000-0000-0000-00000000aa01/logo.png' where id = '00000000-0000-0000-0000-00000000aa01';
set role anon;
do $$
declare s json := public.get_exchange_status((select v::uuid from t.v where k = 'r1'));
begin
  assert s->'brand'->>'logo' is not null and s->'brand'->>'avatar' is null, 'есть логотип — фото не отдаётся';
  perform t.err('select public.ws_face(''00000000-0000-0000-0000-00000000aa01'')', 'permission denied');
  perform t.err('select * from public.fx_tg_subs', 'permission denied');
  perform t.err('select * from public.fx_notify_queue', 'permission denied');
  perform t.err('select public.fx_notify_claim(10)', 'permission denied');
  perform t.err('select public.fx_notify_finish(1, ''sent'')', 'permission denied');
  raise notice '   ✓ с логотипом — логотип; гостю закрыты подписки, очередь и служебные функции';
end $$;
reset role;
do $$
declare ws json := public.ws_brand('00000000-0000-0000-0000-00000000aa01');
begin
  assert (ws::jsonb) ? 'avatar' and ws->>'name' = 'ULA обмен' and (ws::jsonb) ? 'fx', 'ws_brand: прежние поля и avatar';
end $$;

-- ===== без подписки — очереди нет =====
update public.exchange_requests set status = 'paid', paid_at = now() where id = (select v::uuid from t.v where k = 'r1');
update public.exchange_requests set status = 'confirmed', status_at = now() where id = (select v::uuid from t.v where k = 'r1');
do $$ begin
  assert (select count(*) from public.fx_notify_queue) = 0, 'без подписки сообщений нет';
end $$;

-- ===== подписка: статусы и сообщения обменника =====
insert into public.fx_tg_subs (request_id, chat_id, lang) values ((select v::uuid from t.v where k = 'r1'), '555', 'ru');
update public.exchange_requests set status = 'sent', sent_at = now() where id = (select v::uuid from t.v where k = 'r1');
insert into public.exchange_events (request_id, kind, author, body) values
  ((select v::uuid from t.v where k = 'r1'), 'msg', 'buyer', 'Отправил, проверьте'),
  ((select v::uuid from t.v where k = 'r1'), 'msg', 'client', 'Спасибо'),
  ((select v::uuid from t.v where k = 'r1'), 'sent', 'buyer', null);
update public.exchange_requests set rating = 5 where id = (select v::uuid from t.v where k = 'r1');
do $$
declare j json; n int;
begin
  assert (select string_agg(kind, ',' order by id) from public.fx_notify_queue) = 'sent,msg', 'в очереди: юани отправлены + сообщение обменника, без сообщения клиента: '
    || coalesce((select string_agg(kind, ',' order by id) from public.fx_notify_queue), '—');
  j := public.fx_notify_claim(10);
  assert json_array_length(j) = 2 and j->0->>'chat_id' = '555' and j->0->>'brand' = 'ULA обмен' and (j->0->>'cny')::numeric = 2000, 'взяты 2 задачи: ' || j::text;
  assert j->1->>'body' = 'Отправил, проверьте', 'текст обменника';
  assert json_array_length(public.fx_notify_claim(10)) = 0, 'повторно те же задачи не берутся';
  perform public.fx_notify_finish((j->0->>'id')::bigint, 'sent');
  perform public.fx_notify_finish((j->1->>'id')::bigint, 'retry', 'timeout');
  assert (select status from public.fx_notify_queue where id = (j->0->>'id')::bigint) = 'sent', 'отправлено';
  assert (select status = 'pending' and next_attempt_at > now() from public.fx_notify_queue where id = (j->1->>'id')::bigint), 'повтор позже';
  update public.fx_notify_queue set next_attempt_at = now() where id = (j->1->>'id')::bigint;
  j := public.fx_notify_claim(10);
  perform public.fx_notify_finish((j->0->>'id')::bigint, 'failed', 'blocked');
  assert (select status from public.fx_notify_queue where id = (j->0->>'id')::bigint) = 'failed', 'постоянная ошибка';
  assert not exists (select 1 from public.fx_tg_subs), 'бот заблокирован — подписка снята';
  raise notice '   ✓ статусы и сообщения обменника идут в очередь; повтор, ошибка, снятие подписки';
end $$;

-- ===== отписался после события — не отправляем =====
insert into public.fx_tg_subs (request_id, chat_id, lang) values ((select v::uuid from t.v where k = 'r1'), '777', 'en');
insert into public.exchange_events (request_id, kind, author, body) values ((select v::uuid from t.v where k = 'r1'), 'resolved', 'admin', 'Решено');
delete from public.fx_tg_subs;
do $$ begin
  assert json_array_length(public.fx_notify_claim(10)) = 0, 'отписка — не отправляем';
  assert (select status from public.fx_notify_queue where kind = 'resolved') = 'skipped', 'пропущено';
  raise notice '   ✓ клиент отключил уведомления — сообщение не уходит';
end $$;
SQL
echo "✅ Файл 82 проверен"
