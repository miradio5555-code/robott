-- Проверки файла 111 (повтор задач, список «Готово»). Запускает tests/board_auto_test.sh на временной базе.
insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000b1', 'r1@t', false, '{"full_name":"Доска","workspace_name":"Доска","account_type":"buyer"}'),
  ('00000000-0000-0000-0000-0000000000b2', 'r2@t', false, '{"full_name":"Чужой","workspace_name":"Чужой","account_type":"buyer"}');
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when check_violation then return 'check'; when others then return sqlerrm; end $$;
select set_config('request.uid', '00000000-0000-0000-0000-0000000000b1', false);
set role authenticated;
do $$
declare b uuid; l uuid; x uuid; r text;
begin
  insert into public.my_boards (title) values ('Поездка') returning id into b;
  insert into public.my_lists (board_id, title, pos) values (b, 'Готово', 1) returning id into l;
  assert (select is_done is null from public.my_lists where id = l), 'по умолчанию список узнаётся по названию';
  update public.my_lists set is_done = true where id = l;
  insert into public.my_tasks (title, board_id, list_id) values ('Обычная', b, l) returning id into x;
  assert (select repeat is null from public.my_tasks where id = x), 'по умолчанию без повтора';
  foreach r in array array['day', 'work', 'week', 'month'] loop
    assert pg_temp.err(format('update public.my_tasks set repeat = %L where id = %L', r, x)) = 'ok', 'повтор ' || r;
  end loop;
  assert pg_temp.err(format('update public.my_tasks set repeat = %L where id = %L', 'hour', x)) = 'check', 'чужое значение нельзя';
  assert pg_temp.err(format('update public.my_tasks set repeat = null, col = %L where id = %L', 'done', x)) = 'ok', 'сделано, повтор снят';
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000b2', false);
  assert (select count(*) from public.my_tasks where id = x) = 0 and (select count(*) from public.my_lists where id = l) = 0, 'чужое не видно';
  raise notice '   ✓ повтор и список «Готово»: только известные значения, только свои';
end $$;
reset role;
