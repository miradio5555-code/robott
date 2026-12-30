#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 86 (карточка байера, метки, адресные новости, «кто прочитал») на временной базе.
#
#   bash tests/buyer_card_test.sh        (входит в bash tests/run_db_tests.sh)
#
# Настоящую базу не трогает: поднимает пустой Postgres в Docker, применяет файлы 0–86 и проверяет:
# карточку и список видит только администратор; «здоровье» считается правильно (новичок, красный,
# жёлтый, заблокирован); метки чистятся и не повторяются; байер не может читать заметки;
# новость с меткой видят только байеры с этой меткой и их помощники; «прочитали N из M»;
# старый вызов admin_post_news(текст) работает; файл запускается повторно.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-bcard-$$"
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
for f in $(ls migration_*.sql | sort -V | awk -F_ '{ if ($2+0 <= 86) print }'); do q < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; exit 1; }; done
q < migration_86_buyer_card.sql >/dev/null 2>&1 || { echo "❌ Файл 86 нельзя запустить повторно"; exit 1; }

q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
-- b1 — давний байер, давно не заходил, заказов стало меньше; b2 — новичок; b3 — помощник b1; b4 — заблокирован
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'b1@test'), ('00000000-0000-0000-0000-0000000000b2', 'b2@test'),
  ('00000000-0000-0000-0000-0000000000b3', 'b3@test'), ('00000000-0000-0000-0000-0000000000b4', 'b4@test')
on conflict do nothing;
insert into public.profiles (user_id, role, full_name, created_at) values
  ('00000000-0000-0000-0000-0000000000b1', 'buyer', 'Азамат', now() - interval '200 days'),
  ('00000000-0000-0000-0000-0000000000b2', 'buyer', 'Бермет', now() - interval '3 days'),
  ('00000000-0000-0000-0000-0000000000b3', 'buyer', 'Помощник', now() - interval '100 days'),
  ('00000000-0000-0000-0000-0000000000b4', 'buyer', 'Канат', now() - interval '100 days')
on conflict (user_id) do update set role = excluded.role, full_name = excluded.full_name, created_at = excluded.created_at, is_active = true;
update public.profiles set is_active = false where user_id = '00000000-0000-0000-0000-0000000000b4';
insert into public.workspaces (id, name, owner_id, created_at) values
  ('00000000-0000-0000-0000-00000000bc01', 'Кабинет Азамата', '00000000-0000-0000-0000-0000000000b1', now() - interval '200 days'),
  ('00000000-0000-0000-0000-00000000bc02', 'Кабинет Бермет',  '00000000-0000-0000-0000-0000000000b2', now() - interval '3 days'),
  ('00000000-0000-0000-0000-00000000bc04', 'Кабинет Каната',  '00000000-0000-0000-0000-0000000000b4', now() - interval '100 days');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000bc01', '00000000-0000-0000-0000-0000000000b1', 'owner'),
  ('00000000-0000-0000-0000-00000000bc01', '00000000-0000-0000-0000-0000000000b3', 'staff'),
  ('00000000-0000-0000-0000-00000000bc02', '00000000-0000-0000-0000-0000000000b2', 'owner')
on conflict do nothing;
-- b1: 6 заказов 31–59 дней назад и 1 за последние 30 дней; заходил 20 дней назад
insert into public.orders (workspace_id, client_name, product_ru, created_at)
select '00000000-0000-0000-0000-00000000bc01', 'Клиент', 'Товар', now() - (i || ' days')::interval
  from unnest(array[35, 40, 45, 50, 55, 58, 5]) i;
insert into public.user_devices (user_id, device_id, last_seen) values
  ('00000000-0000-0000-0000-0000000000b1', 'dev1', now() - interval '20 days');
-- b2 — заходил сегодня
insert into public.user_devices (user_id, device_id, last_seen) values
  ('00000000-0000-0000-0000-0000000000b2', 'dev2', now());

do $$
declare h jsonb; c jsonb; n int; r jsonb; id1 bigint; id2 bigint; st record;
begin
  -- ---------- байер не видит ничего из админского ----------
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000b1', false);
  begin perform public.admin_buyer_card('00000000-0000-0000-0000-00000000bc01'); raise exception 'байер открыл карточку';
  exception when insufficient_privilege then null; end;
  begin perform * from public.admin_buyers_overview(); raise exception 'байер открыл список';
  exception when insufficient_privilege then null; end;
  begin perform public.admin_buyer_note_save('00000000-0000-0000-0000-0000000000b1', 'x', '{}'); raise exception 'байер сохранил заметку';
  exception when insufficient_privilege then null; end;
  raise notice '   ✓ карточку, список и заметки байер открыть не может';

  -- ---------- администратор ----------
  perform set_config('request.uid', '00000000-0000-0000-0000-00000000000a', false);
  h := public._buyer_health('00000000-0000-0000-0000-00000000bc01');
  assert h->>'health' = 'red', 'b1 красный: ' || h::text;
  assert h->'reasons' @> '[{"k":"away"}]' and h->'reasons' @> '[{"k":"drop"}]', 'причины away и drop: ' || h::text;
  assert (h->>'days_away')::int between 19 and 21, 'дней не заходил: ' || h::text;
  raise notice '   ✓ давно не заходил и заказов вдвое меньше — красный с причинами';

  h := public._buyer_health('00000000-0000-0000-0000-00000000bc02');
  assert h->>'health' = 'new', 'b2 новичок: ' || h::text;
  h := public._buyer_health('00000000-0000-0000-0000-00000000bc04');
  assert h->>'health' = 'blocked', 'b4 заблокирован: ' || h::text;
  raise notice '   ✓ новичок и заблокированный определяются';

  -- помощник зашёл вчера → кабинет «жив», но заказов всё ещё вдвое меньше — остаётся красным только из-за заказов
  insert into public.user_devices (user_id, device_id, last_seen) values ('00000000-0000-0000-0000-0000000000b3', 'dev3', now() - interval '1 day');
  h := public._buyer_health('00000000-0000-0000-0000-00000000bc01');
  assert not (h->'reasons' @> '[{"k":"away"}]'), 'заход помощника считается: ' || h::text;
  assert h->>'health' = 'red', 'красный из-за заказов: ' || h::text;
  raise notice '   ✓ заход помощника тоже считается активностью кабинета';

  select count(*) into n from public.admin_buyers_overview();
  assert n = (select count(*) from public.workspaces), 'список — все кабинеты';

  c := public.admin_buyer_card('00000000-0000-0000-0000-00000000bc01');
  assert (c->'orders'->>'total')::int = 7, 'заказов 7: ' || (c->'orders')::text;
  assert jsonb_array_length(c->'months') = 6, 'шесть месяцев';
  assert (c->>'team')::int = 1, 'один помощник';
  assert c->'owner'->>'email' = 'b1@test', 'почта владельца';
  assert c->'note'->>'note' = '', 'пустая заметка';
  raise notice '   ✓ карточка: заказы, месяцы, команда, владелец';

  -- ---------- заметки и метки ----------
  r := public.admin_buyer_note_save('00000000-0000-0000-0000-0000000000b1', 'Надёжный', array['  VIP ', 'vip', 'Опт  оптом', '', 'VIP']);
  assert r->'tags' = '["VIP", "Опт оптом"]'::jsonb, 'метки чистятся и не повторяются: ' || (r->'tags')::text;
  begin perform public.admin_buyer_note_save('00000000-0000-0000-0000-0000000000b1', '', array['1','2','3','4','5','6','7','8','9']);
    raise exception 'девять меток прошли';
  exception when invalid_parameter_value then null; end;
  assert public.admin_buyer_tags() = array['VIP', 'Опт оптом'], 'список меток';
  c := public.admin_buyer_card('00000000-0000-0000-0000-00000000bc01');
  assert c->'note'->>'note' = 'Надёжный', 'заметка в карточке';
  raise notice '   ✓ метки: без пробелов по краям, без повторов, не больше 8';

  -- ---------- новости ----------
  id1 := public.admin_post_news('Для всех');
  id2 := public.admin_post_news('Только VIP', 'VIP', true);
  assert (select important from public.platform_news where id = id2), 'важная';
  select * into st from public.admin_news_stats() where news_id = id2;
  assert st.audience = 1 and st.reads = 0, 'VIP-новость: 1 байер, 0 прочитали';
  select * into st from public.admin_news_stats() where news_id = id1;
  -- все действующие байеры, у которых есть кабинет (при регистрации кабинет создаётся сам), без заблокированного
  assert st.audience = (select count(distinct w.owner_id) from public.workspaces w join public.profiles p on p.user_id = w.owner_id
                         where p.role = 'buyer' and p.is_active), 'общая новость — всем действующим байерам';
  assert not exists (select 1 from public._news_audience(null) where owner_id = '00000000-0000-0000-0000-0000000000b4'), 'заблокированному — нет';
  raise notice '   ✓ публикация с меткой и «важное»; кому адресована';
end $$;

-- чтение новостей под ролью authenticated (как на сайте): правило строк
set role authenticated;
select set_config('request.uid', '00000000-0000-0000-0000-0000000000b2', false);
do $$ begin
  assert (select count(*) from public.platform_news where body = 'Только VIP') = 0, 'b2 не видит VIP-новость';
  assert (select count(*) from public.platform_news where body = 'Для всех') = 1, 'b2 видит общую';
  begin perform * from public.admin_buyer_notes; raise exception 'байер прочитал заметки';
  exception when insufficient_privilege then null; end;
  perform public.news_mark_read((select id from public.platform_news where body = 'Для всех'));
end $$;
select set_config('request.uid', '00000000-0000-0000-0000-0000000000b3', false);
do $$ begin
  assert (select count(*) from public.platform_news where body = 'Только VIP') = 1, 'помощник VIP-байера видит VIP-новость';
end $$;
select set_config('request.uid', '00000000-0000-0000-0000-0000000000b1', false);
do $$ declare v bigint; begin
  select id into v from public.platform_news where body = 'Только VIP';
  assert v is not null, 'b1 видит VIP-новость';
  perform public.news_mark_read(v);
  perform public.news_mark_read(v);   -- второй раз — без ошибки
end $$;
-- b2 не может отметить чужую новость прочитанной
select set_config('request.uid', '00000000-0000-0000-0000-0000000000b2', false);
do $$ begin
  perform public.news_mark_read((select id from public.platform_news n where n.body = 'Только VIP' limit 1));
end $$;
reset role;

do $$ declare st record; n int; begin
  perform set_config('request.uid', '00000000-0000-0000-0000-00000000000a', false);
  select * into st from public.admin_news_stats() s join public.platform_news n on n.id = s.news_id where n.body = 'Только VIP';
  assert st.reads = 1, 'VIP прочитал 1';
  select * into st from public.admin_news_stats() s join public.platform_news n on n.id = s.news_id where n.body = 'Для всех';
  assert st.reads = 1, 'общую прочитала 1 (b2)';
  select count(*) into n from public.platform_news_reads r join public.platform_news p on p.id = r.news_id
   where p.body = 'Только VIP' and r.user_id = '00000000-0000-0000-0000-0000000000b2';
  assert n = 0, 'b2 не смог отметить VIP-новость';
  select count(*) into n from public.admin_news_readers((select id from public.platform_news where body = 'Для всех')) where read_at is null;
  assert n = (select count(*) from public._news_audience(null)) - 1, 'не прочитали все, кроме b2';
  raise notice '   ✓ новость с меткой видят только байер с меткой и его помощник; «прочитали N из M»';
end $$;
SQL
echo "✅ Файл 86: карточка байера и адресные новости — проверки пройдены"
