-- Проверки файла 109 (один склад в Китае на все пункты). Запускает tests/main_hub_test.sh на временной базе.
insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a9', 'adm@t', false, '{"full_name":"Админ","workspace_name":"ULA","account_type":"buyer"}'),
  ('00000000-0000-0000-0000-0000000000e1', 'hub@t', false, '{"full_name":"Склад","workspace_name":"Гуанчжоу Склад","account_type":"cargo","city":"Гуанчжоу","country":"CN"}'),
  ('00000000-0000-0000-0000-0000000000e2', 'osh@t', false, '{"full_name":"Ош","workspace_name":"Ош Карго","account_type":"cargo","city":"Ош","country":"KG"}'),
  ('00000000-0000-0000-0000-0000000000e3', 'own@t', false, '{"full_name":"Свой","workspace_name":"Талас Карго","account_type":"cargo","city":"Талас","country":"KG"}'),
  ('00000000-0000-0000-0000-0000000000c9', 'cl@t', false, '{"full_name":"Айгуль","phone":"+996555000111","account_type":"client"}');
update public.profiles set role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000a9';
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language sql as $$ select set_config('request.uid', u::text, false); $$;
do $$
declare
  AD uuid := '00000000-0000-0000-0000-0000000000a9'; H uuid := '00000000-0000-0000-0000-0000000000e1'; O uuid := '00000000-0000-0000-0000-0000000000e2'; W uuid := '00000000-0000-0000-0000-0000000000e3'; C uuid := '00000000-0000-0000-0000-0000000000c9';
  N uuid := '00000000-0000-0000-0000-0000000000e4'; N2 uuid := '00000000-0000-0000-0000-0000000000e5';
  wh uuid; wo uuid; ww uuid; wn uuid; wn2 uuid; j jsonb; k text; tok text; pt uuid; c1 text; c2 text;
begin
  select id into wh from public.workspaces where owner_id = H; select id into wo from public.workspaces where owner_id = O; select id into ww from public.workspaces where owner_id = W;
  assert (select currency from public.cargo_profiles where workspace_id = wo) = 'KGS' and (select currency from public.cargo_profiles where workspace_id = wh) = 'CNY', 'валюта по стране';
  -- отметить главным
  perform pg_temp.as_user(O); assert pg_temp.err(format('select public.admin_main_hub(%L, true)', wo)) = 'forbidden', 'только администратор';
  perform pg_temp.as_user(AD); assert pg_temp.err(format('select public.admin_main_hub(%L, true)', wh)) = 'no_address', 'без адреса нельзя';
  perform pg_temp.as_user(H); perform public.cargo_profile_save(wh, '{"cn_address":"广东省广州市白云区 88号 {code}","cn_phone":"13800000000"}');
  perform pg_temp.as_user(W); perform public.cargo_profile_save(ww, '{"cn_address":"义乌 5号"}');
  perform pg_temp.as_user(AD); assert public.admin_main_hub(wh, true) = 1, 'попросилось только карго без своего адреса';
  assert (select ok from public.cargo_hub_links where cargo_ws = wo) = false and not exists (select 1 from public.cargo_hub_links where cargo_ws = ww), 'ждёт подтверждения, свой адрес не трогаем';
  assert (select count(*) from jsonb_array_elements(public.admin_cargos_list()) x where (x->>'main')::boolean) = 1, 'главный склад виден администратору';
  -- новое карго просится само
  insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values (N, 'alm@t', false, '{"full_name":"Алматы","workspace_name":"Алматы Карго","account_type":"cargo","city":"Алматы","country":"KZ"}');
  select id into wn from public.workspaces where owner_id = N;
  assert (select hub_ws = wh and not ok from public.cargo_hub_links where cargo_ws = wn) and (select currency from public.cargo_profiles where workspace_id = wn) = 'KZT', 'новое карго просится, валюта тенге';
  perform pg_temp.as_user(C); assert jsonb_array_length(public.cargo_list()) = 2, 'неподтверждённых клиент не видит: ' || public.cargo_list()::text;   -- склад и Талас
  -- подключать сразу
  perform pg_temp.as_user(O); assert pg_temp.err(format('select public.cargo_hub_auto(%L, true)', wo)) = 'forbidden', 'не склад';
  assert pg_temp.err(format('select public.cargo_hub_auto(%L, true)', wh)) <> 'ok', 'чужой склад';
  perform pg_temp.as_user(H); j := public.cargo_hub_auto(wh, true);
  assert (j->>'auto')::boolean and (j->>'main')::boolean and (select bool_and(ok) from public.cargo_hub_links where hub_ws = wh), 'ждавшие подключены';
  assert exists (select 1 from jsonb_array_elements(j->'cargos') x where x->>'country' = 'KZ' and x->>'city' = 'Алматы'), 'страна у города';
  insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values (N2, 'msk@t', false, '{"full_name":"Москва","workspace_name":"Москва Карго","account_type":"cargo","city":"Москва","country":"RU"}');
  select id into wn2 from public.workspaces where owner_id = N2;
  assert (select ok from public.cargo_hub_links where cargo_ws = wn2), 'новое подключено сразу';
  -- начало кода не повторяется
  perform pg_temp.as_user(N2); assert pg_temp.err(format('select public.cargo_profile_save(%L, ''{"prefix":"OSH"}'')', wn2)) = 'prefix_taken', 'чужое начало кода';
  perform public.cargo_profile_save(wn2, '{"prefix":"MSK","tariff":"300"}');
  -- клиент: страна, город, пункт
  perform public.cargo_point_save(wn2, null, '{"name":"Люблино","city":"Москва"}');
  perform pg_temp.as_user(C); j := public.cargo_list();
  select x->>'code', (p->>'id')::uuid into k, pt from jsonb_array_elements(j) x, jsonb_array_elements(x->'points') p where x->>'country' = 'RU' and p->>'name' = 'Люблино';
  assert k is not null and pt is not null, 'страна и пункт в списке: ' || j::text;
  tok := public.cargo_join_me(k, null, pt)->>'token';
  assert (select point_id = pt and code = 'MSK-101' from public.cargo_clients where token = tok), 'пункт запомнен';
  assert public.cargo_client_page(tok)->>'cn_raw' = '广东省广州市白云区 88号 {code}', 'адрес главного склада';
  select x->>'code' into k from jsonb_array_elements(j) x where x->>'country' = 'KZ';
  tok := public.cargo_join_me(k, null, pt)->>'token'; assert (select point_id is null from public.cargo_clients where token = tok), 'пункт чужого карго не берём';
  tok := public.cargo_join_me(k)->>'token'; assert tok is not null, 'старый вызов работает';
  select code into c1 from public.cargo_clients where workspace_id = wn2; select code into c2 from public.cargo_clients where workspace_id = wn;
  -- отправить всё
  perform pg_temp.as_user(H); assert pg_temp.err(format('select public.cargo_hub_send_all(%L, ''Китай 30.12'')', wh)) = 'nothing', 'нечего отправлять';
  assert public.cargo_hub_scan(wh, 'YT0000000001', c1)->>'result' = 'ok' and public.cargo_hub_scan(wh, 'YT0000000002', c1)->>'result' = 'ok' and public.cargo_hub_scan(wh, 'YT0000000003', c2)->>'result' = 'ok', 'приняты';
  perform public.cargo_hub_scan(wh, 'YT0000000004');
  j := public.cargo_hub_send_all(wh, 'Китай 30.12', '2027-01-10');
  assert (j->>'n')::int = 3 and (j->>'cities')::int = 2, 'три посылки, два города: ' || (j->>'n');
  assert (select count(*) from public.cargo_trips where name = 'Китай 30.12' and status = 'sent') = 2 and (select status from public.cargo_parcels where track = 'YT0000000004') = 'cn', 'у каждого карго свой рейс, без хозяина осталась';
  perform pg_temp.as_user(O); assert pg_temp.err(format('select public.cargo_hub_send_all(%L, ''x'')', wh)) <> 'ok', 'чужой склад не отправить';
  -- снять отметку; закрытый склад — не главный
  perform pg_temp.as_user(AD); perform public.admin_main_hub(wh, false); assert not (select is_main from public.cargo_profiles where workspace_id = wh) and (select is_hub from public.cargo_profiles where workspace_id = wh), 'снято, склад работает';
  perform public.admin_main_hub(wh, true); update public.cargo_profiles set is_hub = false where workspace_id = wh;
  assert not (select is_main or hub_auto from public.cargo_profiles where workspace_id = wh), 'закрытый склад не главный';
  assert not has_function_privilege('anon', 'public.admin_main_hub(uuid,boolean)', 'execute') and not has_function_privilege('anon', 'public.cargo_hub_send_all(uuid,text,date)', 'execute') and not has_function_privilege('anon', 'public.cargo_join_me(text,text,uuid)', 'execute')
     and not has_function_privilege('authenticated', 'public._cargo_to_main()', 'execute'), 'права';
  raise notice '   ✓ главный склад, новые карго сами, страна и пункт, отправить всё';
end $$;
