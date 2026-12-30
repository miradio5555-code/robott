#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 79 (карточки досок «Мои цели»: метки, срок «с — по», свой порядок) на временной базе.
#
#   bash tests/board_cards_test.sh        (входит в bash tests/run_db_tests.sh)
#
# Метки — только из разрешённых цветов, не больше 6, название до 40 знаков. Начало не позже срока.
# my_tasks_order() расставляет порядок только своим карточкам; чужие не трогает и не видит.
# Посетителю без входа закрыто. Старые карточки (до файла 79) остаются как были. Повторный запуск ничего не ломает.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-boardcardstest-$$"
IMAGE="${PG_IMAGE:-postgres:16-alpine}"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=test "$IMAGE" >/dev/null
for _ in $(seq 1 30); do docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
sleep 1
q() { docker exec -i "$NAME" psql -U postgres -q -v ON_ERROR_STOP=1 "$@"; }

q < tests/supabase_stub.sql >/dev/null
q < supabase_schema.sql >/dev/null 2>&1
for f in $(ls migration_*.sql | sort -V | awk -F_ '{ if ($2+0 <= 78) print }'); do q < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; exit 1; }; done

# карточка «до файла 79» — она должна остаться как была
q >/dev/null <<'SQL'
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'me@test'), ('00000000-0000-0000-0000-0000000000d2', 'other@test')
on conflict do nothing;
insert into public.my_tasks (user_id, title, col, due) values ('00000000-0000-0000-0000-0000000000d1', 'Старая карточка', 'plan', '2027-05-30');
SQL

echo "▶ Файл 79 и повторный запуск…"
q < migration_79_board_cards.sql >/dev/null || { echo "❌ файл 79 не запустился"; exit 1; }
q < migration_79_board_cards.sql >/dev/null || { echo "❌ повторный запуск файла 79 упал"; exit 1; }

q >/dev/null <<'SQL'
create schema t;
grant usage on schema t to authenticated, anon;
create function t.err(p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'ОЖИДАЛАСЬ ОШИБКА «%», а запрос прошёл: %', p_pattern, p_sql;
exception when others then
  if sqlerrm like 'ОЖИДАЛАСЬ%' or sqlerrm !~* p_pattern then raise exception 'ожидалось «%», получено «%» в %', p_pattern, sqlerrm, p_sql; end if;
end $$;
grant execute on function t.err(text, text) to authenticated, anon;
create function t.u(p text) returns void language sql as $$ select set_config('request.uid', p, false); $$;
grant execute on function t.u(text) to authenticated, anon;
SQL

q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
set role authenticated;
do $$
declare b uuid; l uuid; a uuid; c uuid; d uuid; ot uuid; n int;
begin
  perform t.u('00000000-0000-0000-0000-0000000000d2');
  insert into public.my_tasks (title, col) values ('Чужая', 'plan') returning id into ot;

  perform t.u('00000000-0000-0000-0000-0000000000d1');
  assert (select labels = '[]'::jsonb and start_date is null and pos = 0 and due = '2027-05-30' from public.my_tasks where title = 'Старая карточка'),
    'старая карточка: меток нет, начала нет, порядок 0, срок на месте';

  insert into public.my_boards (title) values ('HSK 5') returning id into b;
  insert into public.my_lists (board_id, title) values (b, 'Задачи по порядку') returning id into l;
  insert into public.my_tasks (title, col, board_id, list_id, labels, start_date, due)
    values ('Урок 5', 'plan', b, l, '[{"c":"green","n":"Учёба"},{"c":"red"}]', '2026-09-01', '2027-05-30') returning id into a;
  insert into public.my_tasks (title, col, board_id, list_id) values ('Урок 6', 'plan', b, l) returning id into c;
  insert into public.my_tasks (title, col, board_id, list_id) values ('Урок 7', 'plan', b, l) returning id into d;
  assert (select jsonb_array_length(labels) from public.my_tasks where id = a) = 2, 'две метки сохранились';

  perform t.err(format('update public.my_tasks set labels = %L where id = %L', '[{"c":"black"}]', a), 'labels_ok');
  perform t.err(format('update public.my_tasks set labels = %L where id = %L', '[{"c":"red","n":"' || repeat('я', 41) || '"}]', a), 'labels_ok');
  perform t.err(format('update public.my_tasks set labels = %L where id = %L', '[{"c":"red","n":5}]', a), 'labels_ok');
  perform t.err(format('update public.my_tasks set labels = %L where id = %L', '{"c":"red"}', a), 'labels_ok');
  perform t.err(format('update public.my_tasks set labels = %L where id = %L', '["red"]', a), 'labels_ok');
  perform t.err(format('update public.my_tasks set labels = %L where id = %L',
    '[{"c":"red"},{"c":"red"},{"c":"red"},{"c":"red"},{"c":"red"},{"c":"red"},{"c":"red"}]', a), 'labels_ok');
  perform t.err(format('update public.my_tasks set labels = null where id = %L', a), 'null');
  perform t.err(format('update public.my_tasks set start_date = %L where id = %L', '2027-06-01', a), 'start_le_due');
  perform t.err(format('update public.my_tasks set pos = -1 where id = %L', a), 'pos_ok');
  update public.my_tasks set start_date = '2027-05-30' where id = a;   -- в один день — можно
  update public.my_tasks set due = null where id = a;                  -- начало без срока — можно

  n := public.my_tasks_order(array[d, a, c, ot]);
  assert n = 3, 'порядок записан только трём своим карточкам, получено ' || n;
  assert (select string_agg(title, ',' order by pos) from public.my_tasks where list_id = l) = 'Урок 7,Урок 5,Урок 6', 'новый порядок';
  n := public.my_tasks_order(array[d, a, c]);
  assert n = 0, 'тот же порядок — ничего не переписывается';
  perform t.err(format('select public.my_tasks_order(%L::uuid[])', (select array_agg(gen_random_uuid()) from generate_series(1, 501))), 'too_many_ids');
  assert public.my_tasks_order(null) = 0, 'пустой порядок — ничего';

  perform t.u('00000000-0000-0000-0000-0000000000d2');
  assert (select pos from public.my_tasks where id = ot) = 0, 'чужой карточке порядок не поменяли';
  assert (select count(*) from public.my_tasks where id = a) = 0, 'чужие карточки не видны';
  raise notice '   ✓ метки (цвета, до 6, название до 40), начало не позже срока, порядок только своим карточкам, старые карточки целы';
end $$;
reset role;

set role anon;
select t.err('select public.my_tasks_order(array[]::uuid[])', 'permission denied');
select t.err('select count(*) from public.my_tasks', 'permission denied');
reset role;
\echo '   ✓ посетителю без входа закрыто'
SQL

echo "✅ Файл 79: проверки пройдены"
