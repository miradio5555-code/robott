-- Проверки файла 110 (цель числом). Запускает tests/goal_numbers_test.sh на временной базе.
insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000b1', 'g1@t', false, '{"full_name":"Цель","workspace_name":"Цель","account_type":"buyer"}'),
  ('00000000-0000-0000-0000-0000000000b2', 'g2@t', false, '{"full_name":"Чужой","workspace_name":"Чужой","account_type":"buyer"}');
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when check_violation then return 'check'; when others then return sqlerrm; end $$;
do $$
declare A uuid := '00000000-0000-0000-0000-0000000000b1'; w uuid; g uuid;
begin
  select id into w from public.workspaces where owner_id = A;
  perform set_config('request.uid', A::text, false);
  insert into public.my_goals (user_id, title, horizon) values (A, 'Обычная', 'year');   -- старые цели живут без числа
  insert into public.my_goals (user_id, title, horizon, metric, target, metric_cur, metric_ws, since) values (A, 'Прибыль', 'year', 'profit', 100000, 'KGS', w, '2026-12-01') returning id into g;
  insert into public.my_goals (user_id, title, horizon, metric, target, since) values (A, 'Заказы', 'month', 'orders', 40, '2026-12-01');   -- заказам валюта не нужна
  assert pg_temp.err(format('update public.my_goals set target = 0 where id = %L', g)) = 'check', 'ноль нельзя';
  assert pg_temp.err(format('update public.my_goals set target = null where id = %L', g)) = 'check', 'без числа нельзя';
  assert pg_temp.err(format('update public.my_goals set metric_cur = null where id = %L', g)) = 'check', 'деньгам нужна валюта';
  assert pg_temp.err(format('update public.my_goals set since = null where id = %L', g)) = 'check', 'нужна дата начала';
  assert pg_temp.err(format('update public.my_goals set metric = %L where id = %L', 'чужое', g)) = 'check', 'только известные показатели';
  assert pg_temp.err(format('update public.my_goals set metric = null, target = null, metric_cur = null, metric_ws = null, since = null where id = %L', g)) = 'ok', 'счёт можно убрать';
  assert (select count(*) from pg_policies where tablename = 'my_goals') = 1, 'доступ прежний: одна политика «только свои»';
end $$;
