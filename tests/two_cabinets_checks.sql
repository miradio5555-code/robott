-- Проверки файла 100 (два кабинета на одной почте). Запускает tests/two_cabinets_test.sh на временной базе.
insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'buyer@t', false, '{"full_name":"Байер","workspace_name":"Байер А","phone":"+996555000002","country":"KG"}'),
  ('00000000-0000-0000-0000-0000000000e2', 'cargo@t', false, '{"full_name":"Карго","workspace_name":"Ош Карго","account_type":"cargo","city":"Ош"}'),
  ('00000000-0000-0000-0000-0000000000e3', 'client@t', false, '{"full_name":"Клиент","account_type":"client"}'),
  ('00000000-0000-0000-0000-0000000000e4', null, true, '{}'),
  ('00000000-0000-0000-0000-0000000000e5', 'blocked@t', false, '{"full_name":"Блок"}'),
  ('00000000-0000-0000-0000-0000000000e6', 'staff@t', false, '{"full_name":"Сотрудник"}'),
  ('00000000-0000-0000-0000-0000000000e7', 'admin@t', false, '{"full_name":"Админ"}'),
  ('00000000-0000-0000-0000-0000000000e8', 'boss@t', false, '{"full_name":"Другой байер"}');
update public.profiles set role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000e7';
update public.profiles set is_active = false where user_id = '00000000-0000-0000-0000-0000000000e5';
-- сотрудников приглашают на платном тарифе (файл 87)
update public.workspaces set plan = 'vip' where owner_id = '00000000-0000-0000-0000-0000000000e8';
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.uid', u, false); $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare
  B uuid := '00000000-0000-0000-0000-0000000000e1'; K uuid := '00000000-0000-0000-0000-0000000000e2'; C uuid := '00000000-0000-0000-0000-0000000000e3';
  G uuid := '00000000-0000-0000-0000-0000000000e4'; X uuid := '00000000-0000-0000-0000-0000000000e5'; S uuid := '00000000-0000-0000-0000-0000000000e6';
  M uuid := '00000000-0000-0000-0000-0000000000e7'; O uuid := '00000000-0000-0000-0000-0000000000e8';
  add text := 'select public.cargo_add(''Ош Экспресс'', ''Ош'', ''Масалиева 42'', ''+996555010203'')';
  wb uuid; wc uuid; w2 uuid; inv text; before jsonb;
begin
  select id into wb from public.workspaces where owner_id = B;
  perform pg_temp.as_user(B::text);
  insert into public.clients (workspace_id, name) values (wb, 'Нурлан');
  select to_jsonb(w) into before from public.workspaces w where id = wb;

  -- байер с данными получает второй кабинет, первый не меняется
  assert public.cargo_me() is null, 'карго пока нет';
  assert pg_temp.err('select public.cargo_add('' '', ''Ош'')') = 'bad_name' and pg_temp.err('select public.cargo_add(''Ош Экспресс'', '''')') = 'bad_city', 'пустые поля';
  wc := public.cargo_add('Ош Экспресс', 'Ош', 'Масалиева 42', '+996555010203');
  assert wc <> wb and (select kind from public.workspaces where id = wc) = 'cargo', 'новый кабинет — карго';
  assert (select to_jsonb(w) from public.workspaces w where id = wb) = before, 'кабинет байера не изменился';
  assert (select count(*) from public.clients where workspace_id = wb) = 1, 'клиенты байера на месте';
  assert (public.cargo_me()->>'ws')::uuid = wc and (public.cargo_me()->>'owner')::boolean and public.cargo_me()->>'name' = 'Ош Экспресс', 'cargo_me открывает карго';
  assert (select city from public.cargo_points where workspace_id = wc) = 'Ош', 'пункт выдачи создан';
  assert (select count(*) from public.workspace_members where user_id = B and role = 'owner') = 2, 'хозяин обоих';
  assert public.is_owner(wb) and public.is_owner(wc), 'права в обоих';
  w2 := public.cargo_add('Ещё один', 'Бишкек');
  assert w2 = wc and (select count(*) from public.workspaces where owner_id = B) = 2, 'повторное нажатие второй карго не создаёт';
  assert (public.cargo_home(wc)->>'name') = 'Ош Экспресс' and pg_temp.err(format('select public.cargo_home(%L)', wb)) = 'forbidden', 'приложение карго — только в кабинете карго';
  raise notice '   ✓ байер получил второй кабинет, свой не потерял';

  -- чужим закрыто
  perform pg_temp.as_user(O::text);
  assert not public.is_member(wc) and pg_temp.err(format('select public.cargo_home(%L)', wc)) = 'forbidden', 'другой байер карго не видит';
  -- кому нельзя
  perform pg_temp.as_user(G::text); assert pg_temp.err(add) = 'guest_register', 'гостю — сначала регистрация';
  perform pg_temp.as_user(X::text); assert pg_temp.err(add) = 'forbidden', 'заблокированному нельзя';
  perform pg_temp.as_user(C::text); assert pg_temp.err(add) = 'forbidden', 'клиенту нельзя (у него свой переход)';
  perform set_config('request.uid', '', false); assert pg_temp.err(add) = 'forbidden', 'без входа нельзя';
  perform pg_temp.as_user(K::text);
  assert public.cargo_add('Другое', 'Нарын') = (select id from public.workspaces where owner_id = K), 'карго получает свой же кабинет';
  assert (select name from public.workspaces where owner_id = K) = 'Ош Карго', 'и он не переименован';
  perform pg_temp.as_user(M::text); assert pg_temp.err(add) = 'ok', 'администратору можно';
  assert not has_function_privilege('anon', 'public.cargo_add(text, text, text, text)', 'execute'), 'anon закрыт';
  raise notice '   ✓ гость, клиент, чужой и заблокированный не проходят';

  -- сотрудник чужой команды и защита карго с клиентами
  perform pg_temp.as_user(O::text);
  inv := public.team_invite_create((select id from public.workspaces where owner_id = O));
  perform pg_temp.as_user(S::text); perform public.team_join(inv);
  assert pg_temp.err(add) = 'forbidden', 'сотрудник чужой команды свой карго не заводит';
  perform pg_temp.as_user(O::text);
  inv := public.team_invite_create((select id from public.workspaces where owner_id = O));
  perform pg_temp.as_user(K::text);
  perform public.cargo_client_save((select id from public.workspaces where owner_id = K), null, '{"name":"Айгуль","phone":"+996700111222"}');
  assert pg_temp.err(format('select public.team_join(%L)', inv)) = 'has_own_data', 'карго с клиентами не стирается вступлением в команду';
  raise notice '   ✓ карго с клиентами защищён от удаления';
end $$;
