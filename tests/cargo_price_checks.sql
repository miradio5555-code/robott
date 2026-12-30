-- Проверки файла 104 (цены карго и код получения). Запускает tests/cargo_price_test.sh на временной базе.
insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'cargo@t', false, '{"full_name":"Владелец","workspace_name":"Ош Карго","phone":"+996555000001","account_type":"cargo","city":"Ош"}'),
  ('00000000-0000-0000-0000-0000000000d3', 'staff@t', false, '{"full_name":"Азамат","workspace_name":"Азамат","account_type":"cargo","city":"Ош"}');
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlerrm; end $$;
do $$
declare
  O uuid := '00000000-0000-0000-0000-0000000000d1'; A uuid := '00000000-0000-0000-0000-0000000000d3';
  wc uuid; pt uuid; tr uuid; ta uuid; k uuid; p1 uuid; p2 uuid; p3 uuid; j jsonb; tok text; pin1 text;
begin
  select id into wc from public.workspaces where owner_id = O; select id into pt from public.cargo_points where workspace_id = wc;
  insert into public.workspace_members (workspace_id, user_id, role) values (wc, A, 'staff');
  perform set_config('request.uid', O::text, false);
  perform public.cargo_profile_save(wc, '{"tariff":100}');
  k := (public.cargo_client_save(wc, null, '{"name":"Айбек","phone":"+996700111222"}')->>'id')::uuid; select token into tok from public.cargo_clients where id = k;
  tr := public.cargo_trip_save(wc, null, '{"name":"Фура"}'); ta := public.cargo_trip_save(wc, null, '{"name":"Самолёт","mode":"air"}');
  assert (select string_agg(x->>'mode', ',' order by x->>'mode') from jsonb_array_elements(public.cargo_trips_list(wc)) x) = 'air,truck', 'чем едет';
  p1 := (public.cargo_scan(wc, 'cn', 'PP00001', pt, tr)#>>'{parcel,id}')::uuid; p2 := (public.cargo_scan(wc, 'cn', 'PP00002', pt, ta)#>>'{parcel,id}')::uuid; p3 := (public.cargo_scan(wc, 'cn', 'PP00003', pt, tr)#>>'{parcel,id}')::uuid;
  update public.cargo_parcels set client_id = k, weight = 2 where workspace_id = wc;
  assert (public.cargo_parcel_get(wc, p2)->>'due')::numeric = 200, 'цены самолёта нет — обычная';
  perform public.cargo_profile_save(wc, '{"tariff_air":300}');
  assert (public.cargo_parcel_get(wc, p2)->>'due')::numeric = 600 and (public.cargo_parcel_get(wc, p1)->>'due')::numeric = 200, 'самолёт дороже';
  j := public.cargo_parcel_save(wc, p1, '{"dims":"60*40*50"}');
  assert j->>'dims' = '60x40x50' and (j->>'due')::numeric = 200, 'объёмный вес выключен: ' || j::text;
  perform public.cargo_profile_save(wc, '{"vol_div":6000}');
  j := public.cargo_parcel_get(wc, p1);
  assert (j->>'pay_kg')::numeric = 20 and (j->>'due')::numeric = 2000, 'лёгкая большая коробка — 20 кг: ' || j::text;
  j := public.cargo_parcel_save(wc, p1, '{"dims":"10 x 10,5 x 10"}');
  assert j->>'dims' = '10x10.5x10' and (j->>'due')::numeric = 200, 'тяжёлая маленькая — по весам: ' || j::text;
  assert pg_temp.err(format('select public.cargo_parcel_save(%L, %L, ''{"dims":"60x40"}'')', wc, p1)) = 'bad_dims' and pg_temp.err(format('select public.cargo_parcel_save(%L, %L, ''{"dims":"0x4x5"}'')', wc, p1)) = 'bad_dims', 'плохой размер';
  assert public.cargo_parcel_save(wc, p1, '{"dims":""}')->>'dims' is null, 'размер убран';
  raise notice '   ✓ фура и самолёт, объёмный вес';

  perform set_config('request.uid', A::text, false);
  perform public.cargo_client_save(wc, k, '{"name":"Айбек","discount":"50"}');
  assert (public.cargo_parcel_get(wc, p1)->>'due')::numeric = 200, 'сотрудник скидку не ставит';
  perform set_config('request.uid', O::text, false);
  j := public.cargo_client_save(wc, k, '{"name":"Айбек","discount":"10"}');
  assert (j->>'discount')::numeric = 10 and j->>'pin' is null and (public.cargo_parcel_get(wc, p1)->>'due')::numeric = 180, 'скидка 10 %: ' || j::text;
  perform public.cargo_client_save(wc, k, '{"name":"Айбек Т."}');
  assert (public.cargo_parcel_get(wc, p1)->>'due')::numeric = 180, 'правка имени скидку не снимает';
  perform public.cargo_parcel_save(wc, p3, '{"price":"77"}');
  assert (public.cargo_parcel_get(wc, p3)->>'due')::numeric = 77, 'на свою цену скидки нет';
  raise notice '   ✓ скидка клиента: ставит владелец';

  perform public.cargo_trip_go(wc, tr, 'sent'); perform public.cargo_trip_go(wc, ta, 'sent');
  perform public.cargo_scan(wc, 'arrive', 'PP00001', pt); perform public.cargo_scan(wc, 'arrive', 'PP00002', pt); perform public.cargo_scan(wc, 'arrive', 'PP00003', pt);
  assert public.cargo_client_page(tok)->>'pin' is null, 'код выключен — клиент его не видит';
  assert (public.cargo_issue(wc, array[p3], 77, 'cash')->>'due')::numeric = 77, 'без настройки код не нужен';
  perform public.cargo_profile_save(wc, '{"issue_pin":true}');
  pin1 := public.cargo_client_page(tok)->>'pin';
  assert pin1 ~ '^[0-9]{4}$', 'код у клиента: ' || coalesce(pin1, '-');
  assert pg_temp.err(format('select public.cargo_issue(%L, %L, 0, ''debt'')', wc, array[p1])) = 'pin_need' and pg_temp.err(format('select public.cargo_issue(%L, %L, 0, ''debt'', ''x'')', wc, array[p1])) = 'pin_bad', 'без кода не выдаётся';
  j := public.cargo_issue(wc, array[p1], 0, 'debt', ' ' || pin1 || ' ');
  assert (j->>'due')::numeric = 180, 'по коду выдано';
  perform public.cargo_issue(wc, array[p2], 540, 'cash', 'skip');
  assert (public.cargo_report(wc)->>'no_pin')::int = 1, 'выдача без кода видна в отчёте';
  assert (select count(distinct public._cargo_pin()) from generate_series(1, 50)) > 30, 'коды разные';
  raise notice '   ✓ код получения: у клиента на странице, без кода — отметка в отчёте';
  assert not has_function_privilege('anon', 'public.cargo_issue(uuid,uuid[],numeric,text,text)', 'execute') and not has_function_privilege('authenticated', 'public._cargo_pin()', 'execute')
     and to_regprocedure('public.cargo_issue(uuid,uuid[],numeric,text)') is null, 'права и одна функция выдачи';
end $$;
