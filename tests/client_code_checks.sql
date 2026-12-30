-- Проверки файла 107 (код клиента после регистрации). Запускает tests/client_code_test.sh на временной базе.
insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'cargo@t', false, '{"full_name":"Владелец","workspace_name":"Ош Карго","phone":"+996555000001","account_type":"cargo","city":"Ош"}'),
  ('00000000-0000-0000-0000-0000000000d2', 'cargo2@t', false, '{"full_name":"Владелец 2","workspace_name":"Бишкек Карго","phone":"+996555000002","account_type":"cargo","city":"Бишкек"}'),
  ('00000000-0000-0000-0000-0000000000d3', 'c1@t', false, '{"full_name":"Айгуль","phone":"+996 555 000 111","account_type":"client"}'),
  ('00000000-0000-0000-0000-0000000000d4', 'c2@t', false, '{"full_name":"Нурлан","account_type":"client"}');
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language sql as $$ select set_config('request.uid', u::text, false); $$;
do $$
declare
  O uuid := '00000000-0000-0000-0000-0000000000d1'; O2 uuid := '00000000-0000-0000-0000-0000000000d2'; A uuid := '00000000-0000-0000-0000-0000000000d3'; B uuid := '00000000-0000-0000-0000-0000000000d4';
  w1 uuid; w2 uuid; k1 text; k2 text; ca text; cb text; t1 text; t2 text; j jsonb;
begin
  select id into w1 from public.workspaces where owner_id = O; select id into w2 from public.workspaces where owner_id = O2;
  select code into k1 from public.cargo_profiles where workspace_id = w1; select code into k2 from public.cargo_profiles where workspace_id = w2;
  update public.cargo_profiles set cn_address = 'Гуанчжоу {code}' where workspace_id = w1;
  perform pg_temp.as_user(A); ca := public.client_me()->>'code'; perform pg_temp.as_user(B); cb := public.client_me()->>'code';
  assert ca ~ '^U-[0-9]{5,}$' and cb ~ '^U-[0-9]{5,}$' and ca <> cb, 'код сразу после регистрации: ' || coalesce(ca, '-');
  perform public.client_to_work(); perform public.client_open(); assert public.client_me()->>'code' = cb, 'вернулся — код тот же';
  assert pg_temp.err(format('select public.cargo_join_me(%L)', k1)) = 'bad_phone' and pg_temp.err(format('select public.cargo_join_me(%L, ''12'')', k1)) = 'bad_phone', 'без телефона карго не записать';
  assert pg_temp.err('select public.cargo_join_me(''NOPE99'')') = 'not_found', 'нет такого карго';
  assert pg_temp.err(format('select public.cargo_join_me(%L, ''+996555000999'')', k1)) = 'ok', 'записан с телефоном';
  assert public.client_me()->>'phone' = '+996555000999', 'телефон запомнен';
  perform pg_temp.as_user(A);
  t1 := public.cargo_join_me(k1)->>'token'; j := public.cargo_client_page(t1);
  assert j->>'code' = ca and j->>'name' = 'Айгуль' and position(ca in j->>'cn_address') > 0, 'в карго и в адресе склада — свой код: ' || j::text;
  assert public.cargo_join_me(lower(k1))->>'token' = t1 and (select count(*) = 1 from public.cargo_clients where workspace_id = w1 and user_id = A), 'повтор — та же карточка';
  t2 := public.cargo_join_me(k2)->>'token';
  assert t2 <> t1 and public.cargo_client_page(t2)->>'code' = ca and jsonb_array_length(public.client_me()->'links') = 2, 'второе карго — тот же код';
  perform public.client_link_remove('k', t1); assert public.cargo_join_me(k1)->>'token' = t1, 'убрал и вернулся';
  -- чужой телефон и закрытая запись
  assert pg_temp.err(format('select public.cargo_join(%L, ''Чужой'', ''+996555000111'')', k1)) = 'exists', 'гость с чужим телефоном ссылку не узнает';
  update public.client_accounts set phone = '+996555000111' where user_id = B; perform pg_temp.as_user(B); assert pg_temp.err(format('select public.cargo_join_me(%L)', k2)) = 'exists', 'чужая карточка не раскрыта';
  update public.cargo_profiles set self_signup = false where workspace_id = w2; update public.client_accounts set phone = '+996555000777' where user_id = B;
  assert pg_temp.err(format('select public.cargo_join_me(%L)', k2)) = 'not_found', 'запись закрыта';
  -- код уже занят в карго: не мешает записаться
  update public.cargo_profiles set self_signup = true where workspace_id = w2; perform pg_temp.as_user(O2); perform public.cargo_client_save(w2, null, jsonb_build_object('name', 'Ручной', 'code', cb));
  perform pg_temp.as_user(B); t2 := public.cargo_join_me(k2)->>'token'; assert public.cargo_client_page(t2)->>'code' <> cb, 'занятый код заменён';
  perform pg_temp.as_user(O); assert public.client_me() is null and pg_temp.err(format('select public.cargo_join_me(%L)', k2)) = 'forbidden', 'карго — не клиент';
  assert not has_function_privilege('anon', 'public.cargo_join_me(text,text)', 'execute') and not has_table_privilege('authenticated', 'public.client_codes', 'select') and not has_sequence_privilege('authenticated', 'public.client_code_seq', 'usage'), 'права';
  raise notice '   ✓ код клиента: после регистрации, один для всех карго, чужие карточки закрыты';
end $$;
