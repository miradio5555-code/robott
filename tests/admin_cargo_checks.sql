-- Проверки файла 101 (раздел администратора «Карго»). Запускает tests/admin_cargo_test.sh на временной базе.
insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f1', 'work@t', false, '{"full_name":"Азиз","workspace_name":"Ош Карго","account_type":"cargo","city":"Ош"}'),
  ('00000000-0000-0000-0000-0000000000f2', 'quiet@t', false, '{"full_name":"Бакыт","workspace_name":"Нарын Карго","account_type":"cargo","city":"Нарын"}'),
  ('00000000-0000-0000-0000-0000000000f3', 'start@t', false, '{"full_name":"Байер","workspace_name":"Байер А"}'),
  ('00000000-0000-0000-0000-0000000000f7', 'admin@t', false, '{"full_name":"Админ"}');
update public.profiles set role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000f7';
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.uid', u, false); $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare
  A uuid := '00000000-0000-0000-0000-0000000000f1'; Q uuid := '00000000-0000-0000-0000-0000000000f2'; B uuid := '00000000-0000-0000-0000-0000000000f3'; M uuid := '00000000-0000-0000-0000-0000000000f7';
  wa uuid; wq uuid; wb uuid; wbuyer uuid; pt uuid; cl uuid; j jsonb; r jsonb;
begin
  select id into wa from public.workspaces where owner_id = A; select id into wq from public.workspaces where owner_id = Q; select id into wbuyer from public.workspaces where owner_id = B;
  select id into pt from public.cargo_points where workspace_id = wa;
  perform pg_temp.as_user(A::text);
  perform public.cargo_client_save(wa, null, '{"name":"Айгуль","phone":"+996700111222"}');
  select id into cl from public.cargo_clients where workspace_id = wa;
  perform public.cargo_scan(wa, 'cn', 'CNONE000001');
  perform public.cargo_scan(wa, 'arrive', 'ARRIVED0001', pt); perform public.cargo_scan(wa, 'arrive', 'ARRIVED0002', pt);
  update public.cargo_parcels set client_id = cl, arrived_at = now() - interval '20 days' where workspace_id = wa and track = 'ARRIVED0001';
  perform pg_temp.as_user(Q::text); perform public.cargo_scan(wq, 'cn', 'QUIET000001');
  update public.cargo_events set created_at = now() - interval '12 days' where workspace_id = wq;
  perform pg_temp.as_user(B::text); wb := public.cargo_add('Баткен Карго', 'Баткен');

  -- закрыто всем, кроме администратора
  assert pg_temp.err('select public.admin_cargos_list()') = 'forbidden' and pg_temp.err(format('select public.admin_cargo_card(%L)', wb)) = 'forbidden', 'владельцу карго сводка платформы закрыта';
  perform pg_temp.as_user('');
  assert pg_temp.err('select public.admin_cargos_list()') = 'forbidden', 'без входа закрыто';
  assert not has_function_privilege('anon', 'public.admin_cargos_list()', 'execute') and not has_function_privilege('anon', 'public.admin_cargo_card(uuid)', 'execute'), 'anon закрыт';
  raise notice '   ✓ раздел видит только администратор';

  perform pg_temp.as_user(M::text);
  j := public.admin_cargos_list();
  assert jsonb_array_length(j) = 3 and not j @> jsonb_build_array(jsonb_build_object('id', wbuyer)), 'три карго, кабинет байера не попал';
  select x into r from jsonb_array_elements(j) x where x->>'id' = wa::text;
  assert r->>'state' = 'work' and r->'cities' = '["Ош"]' and (r->>'clients')::int = 1 and r->'owner'->>'email' = 'work@t', 'работающий карго';
  assert (r->>'cn')::int = 1 and (r->>'arrived')::int = 2 and (r->>'stale')::int = 1 and (r->>'nobody')::int = 2, 'посылки по шагам, залежалась одна, без хозяина две';
  assert (select x->>'state' from jsonb_array_elements(j) x where x->>'id' = wq::text) = 'quiet', 'давно не сканировал';
  assert (select x->>'state' from jsonb_array_elements(j) x where x->>'id' = wb::text) = 'start', 'ещё не начал';
  assert j::text not like '%Айгуль%' and j::text not like '%700111222%' and j::text not like '%ARRIVED0001%', 'данных клиентов карго нет';
  raise notice '   ✓ список: состояние и посылки по шагам';

  j := public.admin_cargo_card(wa);
  assert jsonb_array_length(j->'points') = 1 and (j->'points'->0->>'arrived')::int = 2 and jsonb_array_length(j->'weeks') = 8, 'пункт выдачи и восемь недель';
  assert (select sum((x->>'arrived')::int) from jsonb_array_elements(j->'weeks') x) = 2 and j->>'buyer_ws' is null and not (j->>'cn_address')::boolean, 'приёмка по неделям, адреса склада нет';
  assert j::text not like '%Айгуль%' and j::text not like '%ARRIVED0001%', 'и в карточке данных клиентов нет';
  assert public.admin_cargo_card(wb)->>'buyer_ws' = wbuyer::text, 'видно, что на этой почте есть и байер';
  assert pg_temp.err(format('select public.admin_cargo_card(%L)', wbuyer)) = 'not_found', 'кабинет байера карточкой карго не открыть';
  perform public.admin_buyer_note_save(A, 'Просил помочь со сканером', array['Ош']);
  assert public.admin_cargo_card(wa)->'note'->>'note' = 'Просил помочь со сканером', 'заметка сохранилась';
  perform public.admin_set_user_active(A, false);
  assert (select x->>'state' from jsonb_array_elements(public.admin_cargos_list()) x where x->>'id' = wa::text) = 'blocked', 'заблокирован';
  raise notice '   ✓ карточка, заметка и блокировка';
end $$;
