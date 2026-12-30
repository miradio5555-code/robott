-- Проверки файла 103 (касса, расходы, прибыль рейса, отчёт карго). Запускает tests/cargo_money_test.sh на временной базе.
insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'cargo@t', false, '{"full_name":"Владелец","workspace_name":"Ош Карго","phone":"+996555000001","account_type":"cargo","city":"Ош"}'),
  ('00000000-0000-0000-0000-0000000000d2', 'other@t', false, '{"full_name":"Чужой","workspace_name":"Чужое","account_type":"cargo","city":"Бишкек"}'),
  ('00000000-0000-0000-0000-0000000000d3', 'staff@t', false, '{"full_name":"Азамат","workspace_name":"Азамат","account_type":"cargo","city":"Ош"}');
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlerrm; end $$;
do $$
declare
  O uuid := '00000000-0000-0000-0000-0000000000d1'; X uuid := '00000000-0000-0000-0000-0000000000d2'; A uuid := '00000000-0000-0000-0000-0000000000d3';
  wc uuid; pt uuid; tr uuid; k uuid; ids uuid[]; j jsonb; p uuid; v_today date;
begin
  select id into wc from public.workspaces where owner_id = O; select id into pt from public.cargo_points where workspace_id = wc; v_today := public._cargo_today(wc);
  insert into public.workspace_members (workspace_id, user_id, role) values (wc, A, 'staff');
  perform set_config('request.uid', O::text, false);
  perform public.cargo_profile_save(wc, '{"tariff":100}');
  k := (public.cargo_client_save(wc, null, '{"name":"Айбек","phone":"+996700111222"}')->>'id')::uuid;
  tr := public.cargo_trip_save(wc, null, '{"name":"Рейс 1"}');
  for i in 1..4 loop perform public.cargo_scan(wc, 'cn', 'MM0000' || i, pt, tr); end loop;
  update public.cargo_parcels set client_id = k, weight = 2 where workspace_id = wc;
  perform public.cargo_trip_go(wc, tr, 'sent');
  for i in 1..4 loop perform public.cargo_scan(wc, 'arrive', 'MM0000' || i, pt); end loop;
  select array_agg(id order by track) into ids from public.cargo_parcels where workspace_id = wc;

  -- касса сотрудника
  perform set_config('request.uid', A::text, false);
  perform public.cargo_issue(wc, array[ids[1]], 200, 'cash');
  perform public.cargo_issue(wc, array[ids[2]], 200, 'transfer');
  perform public.cargo_issue(wc, array[ids[3]], 50, 'cash');
  j := public.cargo_cash(wc);
  assert (j#>>'{me,cash}')::numeric = 250 and (j#>>'{me,n}')::int = 2 and j->'staff' = '[]', 'наличные сотрудника: ' || j::text;
  assert pg_temp.err(format('select public.cargo_cash_close(%L, 240, 200)', wc)) = 'cash_changed', 'пока считали, прошла оплата';
  assert pg_temp.err(format('select public.cargo_cash_close(%L, 0, 0, null, %L)', wc, O)) = 'forbidden', 'чужую кассу закрывает только владелец';
  j := public.cargo_cash_close(wc, 240, 250, ' не хватает 10 ');
  assert (j#>>'{me,cash}')::numeric = 0 and (j#>>'{closes,0,expected}')::numeric = 250 and (j#>>'{closes,0,counted}')::numeric = 240 and j#>>'{closes,0,note}' = 'не хватает 10', 'сдал: ' || j::text;
  assert pg_temp.err(format('select public.cargo_cash_close(%L, 0, 0)', wc)) = 'cash_empty', 'сдавать нечего';
  assert pg_temp.err(format('select public.cargo_undo(%L, %L)', wc, ids[1])) = 'cash_closed', 'сданное сотрудник не отменяет';
  assert pg_temp.err(format('select public.cargo_undo(%L, %L)', wc, ids[2])) = 'ok', 'перевод отменить можно';
  perform public.cargo_issue(wc, array[ids[2]], 200, 'transfer');
  perform public.cargo_pay(wc, k, 100);
  raise notice '   ✓ касса: своя у каждого, разница, сданное не меняется';

  -- владелец
  perform set_config('request.uid', O::text, false);
  j := public.cargo_cash(wc);
  assert (j#>>'{me,cash}')::numeric = 0 and jsonb_array_length(j->'staff') = 1 and (j#>>'{staff,0,cash}')::numeric = 100 and j#>>'{staff,0,name}' = 'Азамат', 'владелец видит кассы: ' || j::text;
  update public.cargo_cash_closes set created_at = now() - interval '1 hour';
  j := public.cargo_cash_close(wc, 100, 100, null, A);
  assert j->'staff' = '[]' and j#>>'{closes,0,by}' = 'Владелец', 'принял кассу: ' || j::text;
  update public.cargo_profiles set cash_from = now() + interval '1 minute' where workspace_id = wc;
  perform public.cargo_pay(wc, k, 1);
  assert (public.cargo_cash(wc)#>>'{me,cash}')::numeric = 0, 'до начала учёта в кассу не попадает';
  delete from public.cargo_issues where paid = 1; update public.cargo_profiles set cash_from = now() - interval '1 day' where workspace_id = wc;
  raise notice '   ✓ касса: владелец видит всех и принимает';

  -- расходы, рейс, отчёт
  perform public.cargo_cost_save(wc, null, jsonb_build_object('kind', 'freight', 'amount', 300, 'trip_id', tr));
  p := public.cargo_cost_save(wc, null, '{"kind":"rent","amount":"150","note":"Склад"}');
  perform public.cargo_cost_save(wc, null, jsonb_build_object('kind', 'rent', 'amount', 999, 'spent_on', (date_trunc('month', v_today) - interval '1 day')::date));
  assert pg_temp.err(format('select public.cargo_cost_save(%L, null, ''{"kind":"rent","amount":0}'')', wc)) = 'bad_payment' and pg_temp.err(format('select public.cargo_cost_save(%L, null, ''{"kind":"x","amount":5}'')', wc)) = 'bad_payment', 'плохой расход';
  j := public.cargo_trip_money(wc, tr);
  assert (j->>'income')::numeric = 800 and (j->>'cost')::numeric = 300 and (j->>'profit')::numeric = 500 and jsonb_array_length(j->'costs') = 1, 'прибыль рейса: ' || j::text;
  j := public.cargo_report(wc);
  assert (j->>'income')::numeric = 600 and (j->>'cash')::numeric = 350 and (j->>'transfer')::numeric = 200 and (j->>'cost')::numeric = 450 and (j->>'profit')::numeric = 150
     and (j->>'debt')::numeric = 50 and (j->>'n')::int = 3 and jsonb_array_length(j->'trips') = 1 and jsonb_array_length(j->'costs') = 2 and j#>>'{staff,0,name}' = 'Азамат' and (j#>>'{days,0,d}')::date = v_today, 'отчёт: ' || j::text;
  perform public.cargo_profile_save(wc, '{"tariff":500}');
  assert (public.cargo_trip_money(wc, tr)->>'income')::numeric = 600 + 1000, 'новый тариф выданные посылки не меняет';
  j := public.cargo_report(wc, (v_today - interval '1 month')::date);
  assert (j->>'income')::numeric = 0 and (j->>'cost')::numeric = 999 and j->'days' = '[]', 'прошлый месяц: ' || j::text;
  perform public.cargo_cost_save(wc, p, '{"kind":"rent","amount":100}'); perform public.cargo_cost_delete(wc, p);
  assert (public.cargo_report(wc)->>'cost')::numeric = 300, 'расход удалён';
  raise notice '   ✓ расходы, прибыль рейса, отчёт за месяц';

  -- доступ
  perform set_config('request.uid', A::text, false);
  assert pg_temp.err(format('select public.cargo_report(%L)', wc)) = 'forbidden' and pg_temp.err(format('select public.cargo_trip_money(%L, %L)', wc, tr)) = 'forbidden'
     and pg_temp.err(format('select public.cargo_cost_save(%L, null, ''{"kind":"rent","amount":5}'')', wc)) = 'forbidden', 'деньги видит только владелец';
  perform set_config('request.uid', X::text, false);
  assert pg_temp.err(format('select public.cargo_cash(%L)', wc)) = 'forbidden' and pg_temp.err(format('select public.cargo_cost_delete(%L, %L)', wc, p)) = 'forbidden', 'чужое карго закрыто';
  assert not has_function_privilege('anon', 'public.cargo_report(uuid,date)', 'execute') and not has_function_privilege('authenticated', 'public._cargo_trip_money(uuid)', 'execute')
     and not has_table_privilege('authenticated', 'public.cargo_costs', 'select'), 'права';
  raise notice '   ✓ доступ: отчёт и расходы только владельцу';
end $$;
