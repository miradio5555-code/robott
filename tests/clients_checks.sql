-- Проверки файла 96 (аккаунт клиента). Запускает tests/clients_test.sh на временной базе.
insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'client@t', false, '{"full_name":"Айгуль","phone":"+996 555 000 111","account_type":"client"}'),
  ('00000000-0000-0000-0000-0000000000d2', 'buyer@t', false, '{"full_name":"Байер","workspace_name":"Байер А","phone":"+996555000002"}'),
  ('00000000-0000-0000-0000-0000000000d3', 'cargo@t', false, '{"full_name":"Карго","workspace_name":"Ош Карго","account_type":"cargo","city":"Ош"}'),
  ('00000000-0000-0000-0000-0000000000d4', 'google@t', false, '{"name":"Гугл"}'),
  ('00000000-0000-0000-0000-0000000000d5', null, true, '{"account_type":"client"}'),
  ('00000000-0000-0000-0000-0000000000d6', 'badphone@t', false, '{"full_name":"Б","phone":"123","account_type":"client"}'),
  ('00000000-0000-0000-0000-0000000000d7', 'admin@t', false, '{"full_name":"Админ"}'),
  ('00000000-0000-0000-0000-0000000000d8', 'blocked@t', false, '{"full_name":"Блок"}'),
  ('00000000-0000-0000-0000-0000000000d9', 'staff@t', false, '{"full_name":"Сотрудник"}');
update public.profiles set role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000d7';
update public.profiles set is_active = false where user_id = '00000000-0000-0000-0000-0000000000d8';
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.uid', u, false); $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare
  C uuid := '00000000-0000-0000-0000-0000000000d1'; B uuid := '00000000-0000-0000-0000-0000000000d2'; K uuid := '00000000-0000-0000-0000-0000000000d3';
  G uuid := '00000000-0000-0000-0000-0000000000d4'; A uuid := '00000000-0000-0000-0000-0000000000d5'; P uuid := '00000000-0000-0000-0000-0000000000d6';
  M uuid := '00000000-0000-0000-0000-0000000000d7'; X uuid := '00000000-0000-0000-0000-0000000000d8'; S uuid := '00000000-0000-0000-0000-0000000000d9';
  t1 text := repeat('a', 32); t2 text := repeat('b', 32); wb uuid; wg uuid; j jsonb;
begin
  select id into wb from public.workspaces where owner_id = B; select id into wg from public.workspaces where owner_id = G;
  -- регистрация: у каждого своё
  assert not exists (select 1 from public.profiles where user_id = C) and not exists (select 1 from public.workspaces where owner_id = C), 'клиент не получает кабинет байера';
  assert (select phone from public.client_accounts where user_id = C) = '+996555000111', 'телефон очищен';
  assert (select phone is null from public.client_accounts where user_id = P), 'неверный телефон не мешает регистрации';
  assert (select kind from public.workspaces where id = wb) = 'buyer' and (select kind from public.workspaces where owner_id = K) = 'cargo', 'байер и карго — как раньше';
  assert not exists (select 1 from public.client_accounts where user_id in (B, K, G, A)), 'остальные — не клиенты; гость остаётся гостем';
  perform pg_temp.as_user(C::text);
  assert public.client_me()->>'name' = 'Айгуль' and public.client_me()->'links' = '[]'::jsonb and public.cargo_me() is null, 'client_me';
  perform pg_temp.as_user(B::text); assert public.client_me() is null, 'байер — не клиент';
  assert pg_temp.err(format('select public.client_links_add(''[{"k":"k","t":"%s"}]'')', t1)) = 'forbidden', 'список — только у клиента';
  assert pg_temp.err('select public.client_to_work()') = 'forbidden', 'байеру переходить некуда';
  assert pg_temp.err('select public.admin_clients()') = 'forbidden', 'список клиентов — только администратору';
  raise notice '   ✓ регистрация: клиент, байер, карго, гость';

  -- список посылок
  perform pg_temp.as_user(C::text);
  j := public.client_links_add(jsonb_build_array(jsonb_build_object('k', 'k', 't', t1, 'name', 'Ош Экспресс'), jsonb_build_object('k', 'c', 't', t2), jsonb_build_object('k', 'zzz', 't', t2), jsonb_build_object('k', 'k', 't', 'мусор'), jsonb_build_object('k', 'k', 't', t1, 'name', 'Ош Экспресс')));
  assert jsonb_array_length(j) = 2, 'мусор и повторы отброшены: ' || j::text;
  perform public.client_links_add(jsonb_build_array(jsonb_build_object('k', 'k', 't', t1)));
  assert (select name from public.client_links where user_id = C and token = t1) = 'Ош Экспресс', 'имя не затирается пустым';
  assert pg_temp.err('select public.client_links_add(''{}'')') = 'bad_links', 'не список';
  assert pg_temp.err('select public.client_links_add(null)') = 'bad_links', 'null';
  perform pg_temp.as_user(P::text); assert public.client_me()->'links' = '[]'::jsonb, 'чужие ссылки не видны';
  perform public.client_link_remove('k', t1);
  assert exists (select 1 from public.client_links where user_id = C and token = t1), 'чужую ссылку не убрать';
  perform public.client_links_add((select jsonb_agg(jsonb_build_object('k', 'k', 't', lpad(i::text, 32, '0'))) from generate_series(1, 100) i));
  perform public.client_links_add(jsonb_build_array(jsonb_build_object('k', 'k', 't', t2)));
  assert (select count(*) from public.client_links where user_id = P) = 100, 'не больше 100';
  perform pg_temp.as_user(C::text); perform public.client_link_remove('k', t1);
  assert jsonb_array_length(public.client_me()->'links') = 1, 'свою — можно';
  raise notice '   ✓ список посылок: свой, без мусора, с пределом';

  -- переход туда и обратно
  perform pg_temp.as_user(G::text);
  j := public.client_open();
  assert j->>'name' = 'Гугл' and (select kind from public.workspaces where id = wg) = 'client', 'пустой кабинет стал клиентским';
  assert public.client_open()->>'name' = 'Гугл', 'повтор безвреден';
  perform public.client_to_work();
  assert public.client_me() is null and (select kind from public.workspaces where id = wg) = 'buyer', 'обратно — тот же кабинет';
  perform pg_temp.as_user(C::text); perform public.client_to_work();
  assert (select count(*) from public.workspaces where owner_id = C and kind = 'buyer') = 1 and (select full_name from public.profiles where user_id = C) = 'Айгуль', 'кабинета не было — создан';
  assert (select count(*) from public.client_links where user_id = C) = 1, 'список посылок сохранён';
  perform public.client_open();
  assert jsonb_array_length(public.client_me()->'links') = 1, 'и вернулся';
  perform pg_temp.as_user(B::text);
  insert into public.orders (workspace_id, client_name, product_ru, status) values (wb, 'Кто-то', 'Сумки', 'new');
  assert pg_temp.err('select public.client_open()') = 'has_own_data', 'кабинет с заказами не превратить';
  assert (select kind from public.workspaces where id = wb) = 'buyer' and (select count(*) from public.orders where workspace_id = wb) = 1, 'и ничего не тронуто';
  perform pg_temp.as_user(K::text); assert pg_temp.err('select public.client_open()') = 'has_own_data', 'карго не превратить';
  perform pg_temp.as_user('');   -- без предела тарифа
  insert into public.workspace_members (workspace_id, user_id, role) values (wb, S, 'staff');
  perform pg_temp.as_user(S::text); assert pg_temp.err('select public.client_open()') = 'has_own_data', 'сотрудник команды — не клиент';
  perform pg_temp.as_user(M::text); assert pg_temp.err('select public.client_open()') = 'forbidden', 'администратор';
  perform pg_temp.as_user(X::text); assert pg_temp.err('select public.client_open()') = 'forbidden', 'заблокированный';
  perform pg_temp.as_user(A::text); assert pg_temp.err('select public.client_open()') = 'forbidden', 'гость';
  perform pg_temp.as_user(''); assert public.client_me() is null and pg_temp.err('select public.client_open()') = 'forbidden', 'без входа';
  raise notice '   ✓ переход: пустой кабинет туда и обратно, рабочий не трогаем';

  perform pg_temp.as_user(G::text); perform public.client_open();
  perform pg_temp.as_user(M::text); j := public.admin_clients();
  assert (j->>'n')::int = 3 and (j->>'week')::int = 3 and jsonb_array_length(j->'rows') = 3 and j->'hide' ? wg::text and not (j->'hide' ? wb::text), 'администратор: ' || j::text;
  assert not (j::text like '%' || t2 || '%'), 'секретные ссылки администратору не отдаём';
  delete from auth.users where id = P;
  assert not exists (select 1 from public.client_links where user_id = P), 'удалили человека — удалён и список';
end $$;

-- прямой доступ и доступ без входа закрыты
do $$
begin
  assert not has_table_privilege('authenticated', 'public.client_links', 'select') and not has_table_privilege('anon', 'public.client_accounts', 'select'), 'таблицы закрыты';
  assert not has_function_privilege('anon', 'public.client_me()', 'execute') and not has_function_privilege('authenticated', 'public._client_create(uuid,text,text)', 'execute'), 'функции закрыты';
  raise notice '   ✓ администратор, доступ';
end $$;
