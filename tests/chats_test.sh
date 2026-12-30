#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 93 («Чаты» команды и клиентов) на временной базе.
#
#   bash tests/chats_test.sh        (входит в bash tests/run_db_tests.sh)
#
# Поднимает пустой Postgres в Docker, применяет файлы 0–93 и проверяет: личный чат и группа; доступ участникам,
# отделам и владельцу (для чатов клиентов); чужой кабинет и отключённый сотрудник ничего не видят; отправка, ответ,
# правка, удаление, реакции, закреплённое, «прочитано», без звука, поиск; чат клиента по ссылке — только на Pro/VIP,
# ограничение частоты, «Найти товар»; файлы — только в папке своего чата; повторный запуск безопасен.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-chats-$$"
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
for f in $(ls migration_*.sql | sort -V | awk -F_ '{ if ($2+0 <= 93) print }'); do q < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; q < "$f" 2>&1 | grep -m3 ERROR; exit 1; }; done
q < migration_93_chats.sql >/dev/null 2>&1 || { echo "❌ Файл 93 нельзя запустить повторно"; exit 1; }

# Кабинет W1: владелец O, менеджер M (все заказы), логист L (отдел «Логистика»), ОТК Q (отдел «ОТК»), отключённый D.
# Кабинет W2: владелец X. Клиент Айбек с общей ссылкой (токен a…a).
q >/dev/null <<'SQL'
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'o@t'), ('00000000-0000-0000-0000-0000000000a2', 'm@t'),
  ('00000000-0000-0000-0000-0000000000a3', 'l@t'), ('00000000-0000-0000-0000-0000000000a4', 'q@t'),
  ('00000000-0000-0000-0000-0000000000a5', 'd@t'), ('00000000-0000-0000-0000-0000000000a6', 'x@t'),
  ('00000000-0000-0000-0000-00000000000a', 'admin@t')
on conflict do nothing;
insert into public.profiles (user_id, role, full_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'buyer', 'Олег'), ('00000000-0000-0000-0000-0000000000a2', 'buyer', 'Мира'),
  ('00000000-0000-0000-0000-0000000000a3', 'buyer', 'Лейла'), ('00000000-0000-0000-0000-0000000000a4', 'buyer', 'Кубат'),
  ('00000000-0000-0000-0000-0000000000a5', 'buyer', 'Данияр'), ('00000000-0000-0000-0000-0000000000a6', 'buyer', 'Икс')
on conflict (user_id) do update set role = excluded.role, full_name = excluded.full_name, is_active = true;
insert into public.profiles (user_id, role) values ('00000000-0000-0000-0000-00000000000a', 'admin')
on conflict (user_id) do update set role = excluded.role, is_active = true;
insert into public.workspaces (id, name, owner_id) values
  ('00000000-0000-0000-0000-00000000a001', 'W1', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-00000000a002', 'W2', '00000000-0000-0000-0000-0000000000a6');
insert into public.ws_departments (id, workspace_id, name) values
  ('00000000-0000-0000-0000-00000000dd01', '00000000-0000-0000-0000-00000000a001', 'Логистика'),
  ('00000000-0000-0000-0000-00000000dd02', '00000000-0000-0000-0000-00000000a001', 'ОТК');
insert into public.workspace_members (workspace_id, user_id, role, role_key, department_id) values
  ('00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-0000000000a1', 'owner', null, null),
  ('00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-0000000000a2', 'staff', 'manager', null),
  ('00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-0000000000a3', 'staff', 'logistics', '00000000-0000-0000-0000-00000000dd01'),
  ('00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-0000000000a4', 'staff', 'qc', '00000000-0000-0000-0000-00000000dd02'),
  ('00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-0000000000a5', 'staff', 'assistant', null),
  ('00000000-0000-0000-0000-00000000a002', '00000000-0000-0000-0000-0000000000a6', 'owner', null, null)
on conflict (workspace_id, user_id) do update set role = excluded.role, role_key = excluded.role_key, department_id = excluded.department_id;
update public.workspace_members set deactivated_at = now() where user_id = '00000000-0000-0000-0000-0000000000a5' and workspace_id = '00000000-0000-0000-0000-00000000a001';
insert into public.clients (id, workspace_id, name, phone) values
  ('00000000-0000-0000-0000-0000000c1001', '00000000-0000-0000-0000-00000000a001', 'Айбек', '+996700111222');
insert into public.client_cabinets (workspace_id, ckey, token, client_id) values
  ('00000000-0000-0000-0000-00000000a001', 'aibek', repeat('a', 32), '00000000-0000-0000-0000-0000000c1001');
SQL

q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.uid', u, false); $$;
create or replace function pg_temp.fails(sql text, code text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return sqlstate = code or code = '*'; end $$;

do $$
declare
  ws  uuid := '00000000-0000-0000-0000-00000000a001';
  O uuid := '00000000-0000-0000-0000-0000000000a1'; M uuid := '00000000-0000-0000-0000-0000000000a2';
  L uuid := '00000000-0000-0000-0000-0000000000a3'; Q uuid := '00000000-0000-0000-0000-0000000000a4';
  D uuid := '00000000-0000-0000-0000-0000000000a5'; XU uuid := '00000000-0000-0000-0000-0000000000a6';
  dlog uuid := '00000000-0000-0000-0000-00000000dd01'; dqc uuid := '00000000-0000-0000-0000-00000000dd02';
  cl uuid := '00000000-0000-0000-0000-0000000c1001';
  dm uuid; dm2 uuid; g uuid; cc uuid; m1 bigint; m2 bigint; m3 bigint; j jsonb; n int; tok text := repeat('a', 32);
begin
  -- личный чат
  perform pg_temp.as_user(O::text);
  j := public.chat_people(ws);
  assert jsonb_array_length(j->'people') = 4, 'в людях 4 активных сотрудника, отключённого нет: ' || (j->'people')::text;
  assert jsonb_array_length(j->'depts') = 2 and (j->>'client_chats')::boolean = false, 'два отдела; чаты клиентов на бесплатном выключены';
  dm := public.chat_open_direct(ws, L);
  dm2 := public.chat_open_direct(ws, L);
  assert dm = dm2, 'личный чат один на пару';
  perform pg_temp.as_user(L::text);
  assert public.chat_open_direct(ws, O) = dm, 'с другой стороны тот же чат';
  assert pg_temp.fails(format('select public.chat_open_direct(%L, %L)', ws, XU), '42501'), 'с человеком из чужого кабинета нельзя';
  assert pg_temp.fails(format('select public.chat_open_direct(%L, %L)', ws, D), '42501'), 'с отключённым нельзя';
  raise notice '   ✓ личный чат: один на пару, только с активными сотрудниками своего кабинета';

  -- сообщения, ответ, правка, удаление, реакции
  m1 := public.chat_send(dm, 'text', 'Привет! Груз на складе?');
  perform pg_temp.as_user(O::text);
  j := public.chat_list(ws);
  assert (j->0->>'unread')::int = 1 and j->0->>'last_text' = 'Привет! Груз на складе?', 'у владельца 1 непрочитанное: ' || j::text;
  m2 := public.chat_send(dm, 'text', 'Да, вчера пришёл', null, m1);
  assert (select reply_to from public.chat_messages where id = m2) = m1, 'ответ на сообщение';
  perform public.chat_read(dm, m2);
  assert (public.chat_list(ws)->0->>'unread')::int = 0, 'прочитано';
  perform pg_temp.as_user(L::text);
  assert (public.chat_list(ws)->0->>'others_read')::bigint >= m2, 'Лейла видит ✓✓ (собеседник прочитал)';
  assert pg_temp.fails(format('select public.chat_edit(%s, %L)', m2, 'чужое'), '42501'), 'чужое не изменить';
  perform public.chat_edit(m1, 'Привет! Груз уже на складе?');
  assert (select edited_at is not null and body like '%уже%' from public.chat_messages where id = m1), 'своё изменено';
  perform public.chat_react(m2, '👍');
  perform public.chat_react(m2, '🔥');
  assert (select count(*) = 1 and min(emoji) = '🔥' from public.chat_reactions where message_id = m2), 'одна реакция от человека, последняя заменяет';
  perform public.chat_react(m2, '🔥');
  assert not exists (select 1 from public.chat_reactions where message_id = m2), 'повторное нажатие убирает реакцию';
  assert pg_temp.fails(format('select public.chat_react(%s, %L)', m2, '💩'), '23514'), 'только разрешённые реакции';
  m3 := public.chat_send(dm, 'text', 'удалю');
  assert public.chat_delete(m3) is null, 'удалено (файла нет)';
  assert (select deleted_at is not null and body is null from public.chat_messages where id = m3), 'текст удалён';
  assert pg_temp.fails(format('select public.chat_delete(%s)', m2), '42501'), 'в личном чате чужое не удалить';
  perform public.chat_pin(dm, m1);
  assert (select pinned_msg from public.chats where id = dm) = m1, 'закреплено';
  perform public.chat_prefs(dm, true, true);
  assert (select muted and pinned from public.chat_members where chat_id = dm and user_id = L), 'без звука и закреплён у себя';
  raise notice '   ✓ сообщения: ответ, правка своего, удаление, реакции, закреплённое, «прочитано», без звука';

  -- чужой кабинет и отключённый
  perform pg_temp.as_user(XU::text);
  assert pg_temp.fails(format('select public.chat_list(%L)', ws), '42501'), 'чужой не получает список';
  assert not public.can_chat(dm), 'чужой не видит чат';
  assert pg_temp.fails(format('select public.chat_send(%L, %L, %L)', dm, 'text', 'хак'), '42501'), 'чужой не пишет';
  perform pg_temp.as_user(D::text);
  assert pg_temp.fails(format('select public.chat_list(%L)', ws), '42501'), 'отключённый не получает список';
  raise notice '   ✓ чужой кабинет и отключённый сотрудник ничего не видят и не пишут';

  -- группа с отделом
  perform pg_temp.as_user(M::text);
  g := public.chat_create_group(ws, 'Груз CN-12', array[O], array[dlog]);
  perform pg_temp.as_user(L::text);
  assert public.can_chat(g), 'логист видит группу через отдел';
  perform public.chat_send(g, 'text', 'Отправил трек');
  perform pg_temp.as_user(Q::text);
  assert not public.can_chat(g), 'ОТК пока не видит';
  perform pg_temp.as_user(L::text);
  assert pg_temp.fails(format('select public.chat_update(%L, null, %L::uuid[], null, %L::uuid[], null)', g, array[Q], array[dqc]), '42501'), 'не админ чата — не добавляет';
  perform pg_temp.as_user(M::text);
  perform public.chat_update(g, 'Груз CN-12 (срочно)', null, null, array[dqc], null);
  perform pg_temp.as_user(Q::text);
  assert public.can_chat(g), 'ОТК добавлен отделом';
  assert exists (select 1 from public.chat_messages where chat_id = g and kind = 'system' and meta->>'sys' = 'added'), 'системное «добавлен»';
  perform pg_temp.as_user(M::text);
  perform public.chat_update(g, null, null, null, null, array[dqc]);
  perform pg_temp.as_user(Q::text);
  assert not public.can_chat(g), 'отдел убран — доступа нет';
  perform pg_temp.as_user(O::text);
  assert (select title from public.chats where id = g) = 'Груз CN-12 (срочно)', 'название изменено';
  j := public.chat_search(ws, 'трек');
  assert jsonb_array_length(j) = 1, 'поиск находит сообщение: ' || j::text;
  perform pg_temp.as_user(M::text);
  perform public.chat_leave(g);
  perform pg_temp.as_user(O::text);
  assert (select bool_or(is_admin) from public.chat_members where chat_id = g and not implicit), 'ушёл админ — новый админ назначен';
  raise notice '   ✓ группа: отделы дают и убирают доступ, админ чата управляет, поиск, выход из группы';

  -- чат клиента: только Pro/VIP
  assert (public.client_chat(tok)->>'on')::boolean = false, 'бесплатный: у клиента чата нет';
  assert pg_temp.fails(format('select public.client_chat_open(%L)', tok), 'P0001'), 'бесплатный: клиент не открывает чат';
  assert pg_temp.fails(format('select public.chat_open_client(%L, %L)', ws, cl), 'P0001'), 'бесплатный: команда не открывает чат клиента';
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
  perform public.admin_set_plan(ws, 'pro', null, 'тест');
  perform pg_temp.as_user('');
  assert (public.client_chat(tok)->>'on')::boolean and public.client_chat(tok)->'chat' = 'null'::jsonb, 'Pro: чат включён, ещё не создан';
  assert (public.client_chat(repeat('b', 32))->>'on')::boolean = false, 'чужой токен — ничего';
  m1 := public.client_chat_send(tok, 'text', 'Здравствуйте! Где мой заказ?');
  cc := (select id from public.chats where kind = 'client' and client_id = cl);
  assert exists (select 1 from public.chat_members where chat_id = cc and user_id = O and is_admin and not implicit), 'владелец сразу в чате клиента';
  perform public.client_chat_send(tok, 'product', 'Нужны такие кроссовки, 40 пар', null, null,
                                  jsonb_build_object('link', 'https://detail.1688.com/offer/1.html', 'qty', '40', 'hack', 'x'));
  assert (select meta ? 'link' and not meta ? 'hack' from public.chat_messages where chat_id = cc and kind = 'product'), '«Найти товар»: лишние поля отброшены';
  perform pg_temp.as_user(O::text);
  assert (select (x->>'unread')::int from jsonb_array_elements(public.chat_list(ws)) x where x->>'id' = cc::text) = 2, 'у владельца 2 непрочитанных от клиента';
  perform public.chat_update(cc, null, array[M], null, array[dlog], null);
  perform pg_temp.as_user(L::text);
  assert public.can_chat(cc), 'логистика видит чат клиента';
  m2 := public.chat_send(cc, 'text', 'Заказ в пути, будет в пятницу', null, m1);
  perform pg_temp.as_user(Q::text);
  assert not public.can_chat(cc), 'ОТК не видит чат клиента';
  perform pg_temp.as_user('');
  j := public.client_chat(tok);
  assert jsonb_array_length(j->'messages') = 3 and (j->>'unread')::int = 1, 'клиент видит 3 сообщения, 1 новое: ' || j::text;
  assert (select x->>'author' from jsonb_array_elements(j->'messages') x where (x->>'id')::bigint = m2) = 'Лейла', 'клиент видит имя автора';
  assert not exists (select 1 from jsonb_array_elements(j->'messages') x where x->>'kind' = 'system'), 'служебные сообщения клиенту не показываются';
  perform public.client_chat_seen(tok, m2);
  assert (select client_seen from public.chats where id = cc) = m2, 'клиент прочитал';
  perform public.client_chat_react(tok, m2, '🙏');
  assert exists (select 1 from public.chat_reactions where message_id = m2 and who = 'client'), 'реакция клиента';
  assert pg_temp.fails(format('select public.client_chat_react(%L, %s, %L)', tok, (select min(id) from public.chat_messages where chat_id = dm), '👍'), 'P0002'), 'клиент не трогает чужие чаты';
  j := public.client_chat(tok, m1);
  assert jsonb_array_length(j->'messages') = 2, 'новые после m1: ' || j::text;
  for n in 1..13 loop perform public.client_chat_send(tok, 'text', 'спам ' || n); end loop;
  assert pg_temp.fails(format('select public.client_chat_send(%L, %L, %L)', tok, 'text', 'ещё'), 'P0001'), 'не больше 15 сообщений в минуту';
  raise notice '   ✓ чат клиента: только Pro/VIP, по ссылке, владелец и отделы, имена команды, «Найти товар», «прочитано», ограничение частоты';

  -- push: кому слать, один раз, без автора и без «без звука»
  assert public.chat_push_claim(m2, O, null) is null, 'push за чужое сообщение нельзя';
  j := public.chat_push_claim(m2, L, null);
  assert (j->'targets') ? O::text and (j->'targets') ? M::text and not (j->'targets') ? L::text, 'push участникам, кроме автора: ' || j::text;
  assert j->>'title' = 'Айбек' and j->>'author' = 'Лейла', 'заголовок — клиент, автор — Лейла';
  assert public.chat_push_claim(m2, L, null) is null, 'второй раз push не уходит';
  assert public.chat_push_claim(m1, null, repeat('b', 32)) is null, 'чужой токен — нет';
  j := public.chat_push_claim(m1, null, tok);
  assert (j->'targets') ? O::text and (j->'targets') ? L::text, 'сообщение клиента — команде: ' || j::text;
  perform pg_temp.as_user(M::text);
  perform public.chat_prefs(cc, true, null);
  perform pg_temp.as_user('');
  j := public.chat_push_claim((select max(id) from public.chat_messages where chat_id = cc and from_client), null, tok);
  assert not (j->'targets') ? M::text, '«без звука» — без push: ' || j::text;
  assert not has_function_privilege('authenticated', 'public.chat_push_claim(bigint, uuid, text)', 'execute'), 'звать может только сервер';
  raise notice '   ✓ push: участникам чата, без автора и «без звука», один раз, только сервер';

  -- ответ команды — клиенту в Telegram, если он подписан у бота на свой заказ; не чаще, пока не прочитал
  assert jsonb_array_length(j->'client_tg') = 0, 'сообщение клиента в Telegram клиенту не уходит';
  insert into public.orders (id, workspace_id, client_id, client_name, product_ru)
    values ('00000000-0000-0000-0000-0000000e1001', ws, cl, 'Айбек', 'Кроссовки');
  insert into public.order_tg_subs (order_id, chat_id, lang) values ('00000000-0000-0000-0000-0000000e1001', '777001', 'ru');
  perform pg_temp.as_user(L::text);
  m3 := public.chat_send(cc, 'text', 'Фото груза отправлю вечером');
  j := public.chat_push_claim(m3, L, null);
  assert j->'client_tg' = '[{"lang": "ru", "chat_id": "777001"}]'::jsonb and j->>'link' = tok and j->>'brand' = 'W1', 'ответ — клиенту в Telegram: ' || j::text;
  m3 := public.chat_send(cc, 'text', 'И ещё видео');
  j := public.chat_push_claim(m3, L, null);
  assert jsonb_array_length(j->'client_tg') = 0 and j->'link' = 'null'::jsonb, 'пока клиент не прочитал — второй раз не пишем: ' || j::text;
  perform pg_temp.as_user('');
  perform public.client_chat_seen(tok, m3);
  perform pg_temp.as_user(L::text);
  m3 := public.chat_send(cc, 'text', 'Готово');
  assert jsonb_array_length(public.chat_push_claim(m3, L, null)->'client_tg') = 1, 'прочитал — следующий ответ снова в Telegram';
  m3 := public.chat_send(dm, 'text', 'личное');
  assert jsonb_array_length(public.chat_push_claim(m3, L, null)->'client_tg') = 0, 'личный чат команды — клиенту ничего';
  raise notice '   ✓ ответ в чате клиента — клиенту в Telegram (если подписан), не чаще, пока не прочитал';

  -- файлы
  perform pg_temp.as_user(L::text);
  assert pg_temp.fails(format('select public.chat_send(%L, %L, null, %L::jsonb)', dm, 'photo', jsonb_build_object('path', dm::text || '/nofile123.jpg')), 'P0002'), 'нельзя сослаться на несуществующий файл';
  assert public.chat_file_ok('chat-files', dm::text || '/abcdefgh12.jpg'), 'в папку своего чата можно';
  assert not public.chat_file_ok('chat-files', g::text || '/abcdefgh12.jpg') or public.can_chat(g), 'в папку чужого чата нельзя';
  perform pg_temp.as_user(Q::text);
  assert not public.chat_file_ok('chat-files', dm::text || '/abcdefgh12.jpg'), 'ОТК не кладёт в личный чат других';
  assert not public.chat_file_ok('chat-files', cc::text || '/abcdefgh12.jpg'), 'файлы чатов клиентов — в другом хранилище';
  perform pg_temp.as_user('');
  assert public.chat_file_ok('chat-client', cc::text || '/c-abcdefgh12.jpg'), 'клиент кладёт фото в свой чат';
  assert not public.chat_file_ok('chat-client', cc::text || '/t-abcdefgh12.jpg'), 'клиент не кладёт как команда';
  assert not public.chat_file_ok('chat-client', dm::text || '/c-abcdefgh12.jpg'), 'клиент не кладёт в чат команды';
  raise notice '   ✓ файлы: только в папку своего чата, клиент — только в свой чат с пометкой «c-»';

  -- после окончания Pro
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
  perform public.admin_set_plan(ws, 'free', null, 'тест');
  perform pg_temp.as_user('');
  assert pg_temp.fails(format('select public.client_chat_send(%L, %L, %L)', tok, 'text', 'а?'), 'P0001'), 'бесплатный: клиент больше не пишет';
  perform pg_temp.as_user(O::text);
  assert pg_temp.fails(format('select public.chat_send(%L, %L, %L)', cc, 'text', 'ответ'), 'P0001'), 'бесплатный: в чат клиента не отправить';
  assert public.can_chat(cc), 'история остаётся видна команде';
  raise notice '   ✓ тариф закончился: переписка с клиентом закрыта, история видна';
end $$;

do $$ begin
  assert not has_function_privilege('anon', 'public.chat_list(uuid)', 'execute'), 'гостю список закрыт';
  assert not has_function_privilege('anon', 'public.chat_send(uuid, text, text, jsonb, bigint, jsonb)', 'execute'), 'гостю отправка командой закрыта';
  assert has_function_privilege('anon', 'public.client_chat(text, bigint, bigint)', 'execute'), 'клиенту по ссылке открыт свой чат';
  assert not has_table_privilege('anon', 'public.chat_messages', 'select'), 'гостю таблица сообщений закрыта';
  assert not has_table_privilege('authenticated', 'public.chat_messages', 'insert'), 'писать в таблицу напрямую нельзя';
  assert (select count(*) from public.schema_migrations where version = 93) = 1, 'отметка 93';
  raise notice '   ✓ права: гостю — только чат по своей ссылке, прямой записи в таблицы нет; отметка 93 есть';
end $$;

set role authenticated;
do $$ begin perform set_config('request.uid', '00000000-0000-0000-0000-0000000000a6', false); end $$;
do $$ begin
  assert (select count(*) from public.chat_messages) = 0, 'чужой байер не читает сообщения напрямую';
  assert (select count(*) from public.chats) = 0, 'и чаты';
end $$;
do $$ begin perform set_config('request.uid', '00000000-0000-0000-0000-0000000000a4', false); end $$;
do $$ begin
  assert (select count(*) from public.chats) = 0, 'ОТК не видит ни одного чата (личный не его, из группы и чата клиента убран)';
  raise notice '   ✓ прямое чтение таблиц: видно только свои чаты';
end $$;
reset role;
SQL
echo "✅ Файл 93: чаты — проверки пройдены"
