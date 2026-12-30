-- Проверки файла 107 (код от карго сразу после регистрации, адрес склада). Запускает tests/client_code_test.sh на временной базе.
insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'cargo@t', false, '{"full_name":"Владелец","workspace_name":"Ош Карго","phone":"+996555000001","account_type":"cargo","city":"Ош"}'),
  ('00000000-0000-0000-0000-0000000000d2', 'cargo2@t', false, '{"full_name":"Владелец 2","workspace_name":"Ош Экспресс","phone":"+996555000002","account_type":"cargo","city":"Бишкек"}'),
  ('00000000-0000-0000-0000-0000000000d3', 'c1@t', false, '{"full_name":"Айгуль","phone":"+996 555 000 111","account_type":"client"}'),
  ('00000000-0000-0000-0000-0000000000d4', 'c2@t', false, '{"full_name":"Нурлан","account_type":"client"}');
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language sql as $$ select set_config('request.uid', u::text, false); $$;
do $$
declare
  O uuid := '00000000-0000-0000-0000-0000000000d1'; O2 uuid := '00000000-0000-0000-0000-0000000000d2'; A uuid := '00000000-0000-0000-0000-0000000000d3'; B uuid := '00000000-0000-0000-0000-0000000000d4';
  w1 uuid; w2 uuid; k1 text; k2 text; t1 text; t2 text; j jsonb;
begin
  select id into w1 from public.workspaces where owner_id = O; select id into w2 from public.workspaces where owner_id = O2;
  select code into k1 from public.cargo_profiles where workspace_id = w1; select code into k2 from public.cargo_profiles where workspace_id = w2;
  assert (select array_agg(prefix order by prefix) from public.cargo_profiles) = array['OSH', 'OSH2'], 'буквы кода из названия, без повторов: ' || (select string_agg(prefix, ',') from public.cargo_profiles);
  assert public._cargo_prefix('Бишкек Express') = 'BIS' and public._cargo_prefix('Чүй карго') = 'CHU' and public._cargo_prefix('广州') = 'CG' and public._cargo_prefix(null) = 'CG' and public._cargo_prefix('Ula') = 'ULA2', 'разные названия';
  perform pg_temp.as_user(A); assert public.cargo_list() = '[]'::jsonb, 'без адреса склада карго в списке нет';
  perform pg_temp.as_user(O); perform public.cargo_profile_save(w1, '{"cn_address":"广州 88号","cn_phone":"138 0000 0000"}');
  perform pg_temp.as_user(O2); perform public.cargo_profile_save(w2, '{"cn_address":"义乌 {code} 5号"}');
  perform pg_temp.as_user(A); j := public.cargo_list();
  assert jsonb_array_length(j) = 2 and j->0 ? 'points' and not (j->0 ? 'phone'), 'список карго: ' || j::text;
  t1 := public.cargo_join_me(lower(k1))->>'token'; j := public.cargo_client_page(t1);
  assert j->>'code' = 'OSH-101' and j->>'name' = 'Айгуль', 'код от карго: ' || (j->>'code');
  assert j->>'cn_address' = '广州 88号 OSH-101' and j->>'cn_raw' = '广州 88号 {code}' and j->>'cn_phone' = '138 0000 0000', 'код в адресе, даже если карго его не вписало: ' || (j->>'cn_address');
  assert public.cargo_join_me(k1)->>'token' = t1 and (select count(*) = 1 from public.cargo_clients where workspace_id = w1), 'повтор — та же карточка';
  t2 := public.cargo_join_me(k2)->>'token'; j := public.cargo_client_page(t2);
  assert j->>'code' = 'OSH2-101' and j->>'cn_address' = '义乌 OSH2-101 5号', 'у второго карго — свой код';
  assert jsonb_array_length(public.client_me()->'links') = 2, 'оба в кабинете';
  perform public.client_link_remove('k', t1); assert public.cargo_join_me(k1)->>'token' = t1, 'убрал и вернулся';
  -- телефон
  perform pg_temp.as_user(B);
  assert pg_temp.err(format('select public.cargo_join_me(%L)', k1)) = 'bad_phone' and pg_temp.err(format('select public.cargo_join_me(%L, ''12'')', k1)) = 'bad_phone', 'без телефона не записать';
  assert pg_temp.err(format('select public.cargo_join_me(%L, ''+996555000111'')', k1)) = 'exists', 'чужая карточка не раскрыта';
  assert pg_temp.err('select public.cargo_join_me(''NOPE99'')') = 'not_found', 'нет такого карго';
  perform public.cargo_join_me(k1, '+996555000999'); assert public.client_me()->>'phone' = '+996555000999', 'телефон запомнен';
  -- скрыться из списка, закрыть запись, блокировка
  perform pg_temp.as_user(O); perform public.cargo_profile_save(w1, '{"listed":false}'); perform pg_temp.as_user(O2); perform public.cargo_profile_save(w2, '{"self_signup":false}');
  perform pg_temp.as_user(B); assert public.cargo_list() = '[]'::jsonb and pg_temp.err(format('select public.cargo_join_me(%L)', k2)) = 'not_found', 'скрытых в списке нет';
  update public.cargo_profiles set listed = true, self_signup = true; update public.profiles set is_active = false where user_id = O2;
  assert jsonb_array_length(public.cargo_list()) = 1, 'заблокированное карго не показываем';
  perform pg_temp.as_user(O); assert pg_temp.err('select public.cargo_list()') = 'forbidden' and pg_temp.err(format('select public.cargo_join_me(%L)', k2)) = 'forbidden', 'только клиенту';
  assert not has_function_privilege('anon', 'public.cargo_join_me(text,text)', 'execute') and not has_function_privilege('anon', 'public.cargo_list()', 'execute') and not has_function_privilege('authenticated', 'public._cargo_cn(uuid)', 'execute'), 'права';
  raise notice '   ✓ код от карго после регистрации, список карго, адрес склада с кодом';
end $$;
