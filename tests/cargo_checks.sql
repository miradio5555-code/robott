-- Проверки файла 95 (приложение для карго). Запускает tests/cargo_test.sh на временной базе.
insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c1', 'cargo@t', false, '{"full_name":"Карго","workspace_name":"Ош Карго","phone":"+996555000001","account_type":"cargo","city":"Ош","address":"Ленина 1"}'),
  ('00000000-0000-0000-0000-0000000000c2', 'buyer@t', false, '{"full_name":"Байер","workspace_name":"Байер А","phone":"+996555000002"}'),
  ('00000000-0000-0000-0000-0000000000c3', 'other@t', false, '{"full_name":"Чужой","workspace_name":"Чужое карго","account_type":"cargo","city":"Бишкек"}'),
  ('00000000-0000-0000-0000-0000000000c4', 'google@t', false, '{"full_name":"Гугл"}'),
  ('00000000-0000-0000-0000-0000000000c5', 'staff@t', false, '{"full_name":"Сотрудник"}'),
  ('00000000-0000-0000-0000-0000000000c6', null, true, '{"account_type":"cargo"}');
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.uid', u, false); $$;
update public.cargo_profiles set prefix = 'ULA';   -- файл 107 берёт буквы кода из названия; здесь проверяется порядок номеров
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare
  C uuid := '00000000-0000-0000-0000-0000000000c1'; B uuid := '00000000-0000-0000-0000-0000000000c2'; X uuid := '00000000-0000-0000-0000-0000000000c3';
  G uuid := '00000000-0000-0000-0000-0000000000c4'; S uuid := '00000000-0000-0000-0000-0000000000c5'; A uuid := '00000000-0000-0000-0000-0000000000c6';
  wc uuid; wb uuid; wx uuid; pt uuid; ptx uuid; j jsonb; k jsonb; tok text; c1 uuid; c2 uuid; o1 uuid; o2 uuid; p1 uuid; p2 uuid; tr uuid; code text; inv text; i int; st text; nq int;
begin
  select id into wc from public.workspaces where owner_id = C; select id into wb from public.workspaces where owner_id = B; select id into wx from public.workspaces where owner_id = X;
  assert (select kind from public.workspaces where id = wc) = 'cargo' and (select kind from public.workspaces where id = wb) = 'buyer', 'вид кабинета по выбору в форме';
  assert (select kind from public.workspaces where owner_id = A) = 'buyer', 'гость не становится карго';
  select id into pt from public.cargo_points where workspace_id = wc; select id into ptx from public.cargo_points where workspace_id = wx;
  assert (select city from public.cargo_points where id = pt) = 'Ош', 'первый пункт выдачи создан сам';
  perform pg_temp.as_user(G::text);
  assert public.cargo_me() is null, 'байер — не карго';
  perform public.cargo_open('Гугл Карго', 'Талас');
  assert public.cargo_me()->>'name' = 'Гугл Карго', 'вход через Google: пустой кабинет стал карго';
  perform pg_temp.as_user(A::text);
  assert pg_temp.err('select public.cargo_open(''Х'', ''Ош'')') = 'guest_register', 'гость сначала регистрируется';
  raise notice '   ✓ регистрация: байер, карго, Google, гость';

  -- доступ
  perform pg_temp.as_user(X::text);
  assert pg_temp.err(format('select public.cargo_home(%L)', wc)) = 'forbidden', 'чужое карго закрыто';
  assert pg_temp.err(format('select public.cargo_scan(%L, %L, %L, %L)', wc, 'arrive', 'YT1234567890', pt)) = 'forbidden', 'чужой не сканирует';
  perform pg_temp.as_user(B::text);
  assert pg_temp.err(format('select public.cargo_home(%L)', wb)) = 'forbidden', 'кабинет байера — не карго';
  perform pg_temp.as_user(C::text);
  assert pg_temp.err(format('select public.cargo_scan(%L, %L, %L, %L)', wc, 'arrive', 'YT1234567890', ptx)) = 'bad_point', 'чужой пункт нельзя';

  -- клиенты
  c1 := (public.cargo_client_save(wc, null, '{"name":"Айбек","phone":"+996 700 111 222"}')->>'id')::uuid;
  c2 := (public.cargo_client_save(wc, null, '{"name":"Нурлан","phone":"+996700333444"}')->>'id')::uuid;
  assert (select cc.code from public.cargo_clients cc where id = c1) = 'ULA-101', 'код клиента по порядку';
  assert pg_temp.err(format('select public.cargo_client_save(%L, null, %L)', wc, '{"name":"Двойник","phone":"+996700111222"}')) = 'duplicate', 'один телефон — один клиент';
  select token into tok from public.cargo_clients where id = c1;
  assert public.cargo_client_add(tok, ' yt 100-000-0001 ', 'Кроссовки') = 'added', 'клиент добавил трек-номер';
  assert public.cargo_client_add(tok, 'YT100-000-0001') = 'known', 'повтор не страшен';
  assert pg_temp.err(format('select public.cargo_client_add(%L, %L)', repeat('f', 32), 'YT99999')) = 'not_found', 'чужой токен не работает';

  -- пик
  j := public.cargo_scan(wc, 'arrive', 'YT100-000-0001', pt, null, 2.5);
  assert j->>'result' = 'ok' and j#>>'{client,name}' = 'Айбек' and (j#>>'{parcel,shelf}')::int = 1, 'пик: чья и в какую ячейку: ' || j::text;
  p1 := (j#>>'{parcel,id}')::uuid;
  assert public.cargo_scan(wc, 'arrive', 'YT100-000-0001', pt)->>'result' = 'again', 'второй пик — «уже принята»';
  perform public.cargo_expect(wc, '[{"track":"SF2000001","client":"ULA-101"},{"track":"SF2000002","client":"ULA-102","weight":"1,2"},{"track":"!!"}]');
  assert (public.cargo_scan(wc, 'arrive', 'SF2000001', pt)#>>'{parcel,shelf}')::int = 1, 'посылки одного клиента — в одной ячейке';
  assert (public.cargo_scan(wc, 'arrive', 'SF2000002', pt)#>>'{parcel,shelf}')::int = 2, 'другому клиенту — своя ячейка';
  assert (select weight from public.cargo_parcels where track = 'SF2000002') = 1.2, 'вес из списка с запятой';
  j := public.cargo_scan(wc, 'arrive', 'JD0000777', pt);
  assert j->>'result' = 'ok' and j->'client' = 'null'::jsonb and j#>>'{parcel,shelf}' is null, 'ничья посылка — без ячейки';
  assert (public.cargo_home(wc)->>'unknown')::int = 1, 'ничья видна на главной';
  assert public.cargo_client_add(tok, 'JD0000777') = 'found', 'клиент нашёл свою';
  assert (select claimed and shelf = 1 from public.cargo_parcels where track = 'JD0000777'), 'клиент нашёл свою; пометка стоит, ячейка назначена';
  assert pg_temp.err(format('select public.cargo_client_add(%L, %L)', tok, 'SF2000002')) = 'taken', 'чужую посылку забрать нельзя';
  assert public.cargo_scan(wc, 'issue', 'NOPE12345', pt)->>'result' = 'unknown', 'незнакомая';
  assert not exists (select 1 from public.cargo_parcels where track = 'NOPE12345'), 'выдача незнакомой ничего не создаёт';
  assert public.cargo_scan(wc, 'issue', 'https://ulafactory.com/?k=' || tok, pt)#>>'{client,code}' = 'ULA-101', 'QR клиента открывает клиента';
  assert public.cargo_scan(wc, 'find', '12', pt)->>'result' = 'bad', 'мусор отклонён';
  raise notice '   ✓ сканер: хозяин, ячейка, повтор, ничья, QR клиента';

  -- отмена
  j := public.cargo_scan(wc, 'cn', 'ERR0000001'); j := public.cargo_undo(wc, (j#>>'{parcel,id}')::uuid);
  assert (j->>'deleted')::boolean and not exists (select 1 from public.cargo_parcels where track = 'ERR0000001'), 'ошибочное пик отменено без следа';
  perform public.cargo_undo(wc, p1);
  assert (select status = 'expected' and shelf is null from public.cargo_parcels where id = p1), 'отмена прихода возвращает «ожидается»';
  perform public.cargo_scan(wc, 'arrive', 'YT100-000-0001', pt);

  -- выдача и деньги
  perform public.cargo_profile_save(wc, '{"tariff":300,"cn_address":"广州 {code} 仓库","prefix":"osh"}');
  assert (select prefix from public.cargo_profiles where workspace_id = wc) = 'OSH', 'приставка кода';
  assert pg_temp.err(format('select public.cargo_issue(%L, %L::uuid[])', wc, (select array_agg(id) from public.cargo_parcels where workspace_id = wc and status = 'arrived'))) = 'different_clients', 'выдать двум клиентам разом нельзя';
  assert public.cargo_coming(tok, 15) > now() + interval '14 minutes', 'клиент: «Я иду»';
  j := public.cargo_home(wc)->'coming';
  assert jsonb_array_length(j) = 1 and (j#>>'{0,id}')::uuid = c1 and (j#>>'{0,cells,0,shelf}') is not null, 'карго видит, кто идёт и ячейку: ' || j::text;
  assert public.cargo_client_page(tok)->>'coming' is not null, 'клиент видит, что его ждут';
  perform public.cargo_coming(tok, null);
  assert jsonb_array_length(public.cargo_home(wc)->'coming') = 0, 'передумал';
  assert pg_temp.err(format('select public.cargo_coming(%L, 5)', repeat('0', 32))) = 'not_found', 'чужой токен';
  perform public.cargo_coming(tok, 9999); assert (select coming_at from public.cargo_clients where id = c1) < now() + interval '241 minutes', 'не дальше 4 часов';
  j := public.cargo_issue(wc, (select array_agg(id) from public.cargo_parcels where client_id = c1 and status = 'arrived'), 500, 'cash');
  assert (select coming_at from public.cargo_clients where id = c1) is null, 'выдали — больше не ждём';
  assert pg_temp.err(format('select public.cargo_coming(%L, 5)', tok)) = 'nothing', 'идти не за чем';
  assert (j->>'n')::int = 3 and (j->>'due')::numeric = 750 and (j#>>'{client,debt}')::numeric = 250, 'сумма по весу и долг: ' || j::text;
  assert pg_temp.err(format('select public.cargo_issue(%L, array[%L]::uuid[])', wc, p1)) = 'not_ready', 'второй раз не выдать';
  assert public.cargo_scan(wc, 'arrive', 'YT100-000-0001', pt)->>'result' = 'issued', 'пик выданной — предупреждение';
  assert (public.cargo_pay(wc, c1, 250)->>'debt')::numeric = 0, 'долг погашен';
  assert (public.cargo_home(wc)#>>'{today,cash}')::numeric = 750, 'касса за день';
  perform public.cargo_undo(wc, p1);
  assert (select count(*) from public.cargo_parcels where client_id = c1 and status = 'arrived') = 3 and not exists (select 1 from public.cargo_issues where n = 3), 'выдачу можно отменить целиком';
  k := public.cargo_client_page(tok);
  assert k->>'cn_address' = '广州 ULA-101 仓库' and jsonb_array_length(k->'parcels') = 3 and not (k ? 'note'), 'страница клиента: ' || k::text;
  raise notice '   ✓ отмена, выдача, оплата, долг, страница клиента';

  -- рейс
  tr := public.cargo_trip_save(wc, null, jsonb_build_object('name', 'Рейс 1', 'point_id', pt));
  perform public.cargo_scan(wc, 'cn', 'TR0000001', null, tr); perform public.cargo_scan(wc, 'cn', 'TR0000002', null, tr);
  assert public.cargo_trip_go(wc, tr, 'sent') = 2, 'рейс уехал — все посылки в пути';
  j := public.cargo_scan(wc, 'arrive', 'TR0000001', pt);
  assert (j#>>'{trip,done}')::int = 1 and (j#>>'{trip,total}')::int = 2, 'видно, сколько приехало из рейса';
  assert (public.cargo_parcels_list(wc, jsonb_build_object('trip', tr, 'status', 'transit'))#>>'{rows,0,track}') = 'TR0000002', 'видно, чего не хватает';
  assert pg_temp.err(format('select public.cargo_trip_delete(%L, %L)', wc, tr)) = 'trip_busy', 'уехавший рейс не удалить';
  assert (public.cargo_shelves(wc, pt)->>'none')::int = 1 and jsonb_array_length(public.cargo_shelves(wc, pt)->'used') = 2, 'стеллаж';
  raise notice '   ✓ рейс, недостача, стеллаж';

  -- байер
  select cp.code into code from public.cargo_profiles cp where workspace_id = wc;
  perform pg_temp.as_user(B::text);
  insert into public.orders (workspace_id, client_name, client_phone, product_ru, tracking_number, status) values (wb, 'Клиент байера', '+996555777888', 'Сумки', 'BB0000001, BB0000002', 'purchasing') returning id into o1;
  insert into public.order_tg_subs (order_id, chat_id, lang) values (o1, '777', 'ru');
  perform pg_temp.as_user(C::text);
  assert public.cargo_scan(wc, 'arrive', 'BB0000001', pt)->'client' = 'null'::jsonb, 'пока байер не подключил карго — посылка ничья';
  assert pg_temp.err(format('select public.cargo_link_add(%L, %L)', wb, code)) = 'forbidden', 'подключить может только сам байер';
  perform pg_temp.as_user(B::text);
  assert pg_temp.err(format('select public.cargo_link_add(%L, %L)', wb, 'NOCODE')) = 'not_found', 'неверный код';
  j := public.cargo_link_add(wb, lower(code));
  assert jsonb_array_length(j) = 1 and (select order_id from public.cargo_parcels where track = 'BB0000001') = o1, 'посылка нашла свой заказ';
  assert (select status from public.orders where id = o1) = 'purchasing', 'приехала одна из двух — заказ ещё не прибыл';
  perform pg_temp.as_user(C::text);
  j := public.cargo_scan(wc, 'arrive', 'BB0000002', pt);
  assert j#>>'{client,name}' = 'Клиент байера' and j#>>'{client,buyer}' = 'Байер А' and j#>>'{client,phone}' is null, 'карго видит имя, но не телефон';
  assert (select status = 'arrived' and track_stage = 'ready' and shipped_at is not null from public.orders where id = o1), 'обе приехали — заказ «Прибыл», «Готов к выдаче»';
  select count(*) into nq from public.order_notify_queue where order_id = o1 and to_status = 'arrived';
  assert nq = 1, 'клиенту байера поставлено одно сообщение';
  j := public.cargo_issue(wc, (select array_agg(id) from public.cargo_parcels where order_id = o1), 0, 'debt');
  assert (select status from public.orders where id = o1) = 'delivered', 'выдали — заказ «Выдан»';
  perform public.cargo_scan(wc, 'cn', 'LATE000001');
  perform pg_temp.as_user(B::text);
  insert into public.orders (workspace_id, client_name, product_ru, status) values (wb, 'Поздний', 'Чехлы', 'purchasing') returning id into o2;
  update public.orders set tracking_number = 'LATE000001' where id = o2;
  assert (select status from public.orders where id = o2) = 'china_warehouse', 'трек-номер вписали позже — статус догнал';
  assert pg_temp.err(format('select public.cargo_scan(%L, %L, %L, %L)', wc, 'arrive', 'LATE000001', pt)) = 'forbidden', 'байер в карго не хозяйничает';
  assert jsonb_array_length(public.cargo_link_remove(wb, wc)) = 0, 'байер отключил карго';
  raise notice '   ✓ байер: подключение, заказ двигается сам, сообщение одно, телефон не виден';

  -- сотрудник без тарифа, и кабинет карго нельзя снести
  perform pg_temp.as_user(C::text); inv := public.team_invite_create(wc);
  perform pg_temp.as_user(S::text); perform public.team_join(inv);
  assert public.cargo_me()->>'owner' = 'false' and public.cargo_scan(wc, 'find', 'SF2000002', pt)->>'result' = 'ok', 'сотрудник сканирует';
  assert pg_temp.err(format('select public.cargo_profile_save(%L, %L)', wc, '{"tariff":1}')) = 'forbidden', 'настройки — только владелец';
  perform pg_temp.as_user(X::text); perform public.cargo_scan(wx, 'arrive', 'XX0000001', ptx); inv := public.team_invite_create(wx);
  perform pg_temp.as_user(C::text);
  assert pg_temp.err(format('select public.team_join(%L)', inv)) = 'has_own_data', 'вступление в чужую команду не стирает карго с посылками';
  raise notice '   ✓ сотрудник пункта и защита кабинета';

  -- самозапись клиента
  perform pg_temp.as_user('');
  j := public.cargo_join(code, 'Новый клиент', '+996701000000');
  assert public.cargo_client_page(j->>'token')->>'code' like 'OSH-%', 'клиент записался сам';
  assert pg_temp.err(format('select public.cargo_join(%L, %L, %L)', code, 'Кто-то', '+996701000000')) = 'exists', 'чужая ссылка по телефону не раскрывается';
  assert public.cargo_public(code)->>'name' = 'Ош Карго' and not (public.cargo_public(code) ? 'tariff'), 'публичная страница';

  -- сообщения
  insert into public.cargo_tg_subs (client_id, chat_id) values (c1, '555');
  assert jsonb_array_length(public.cargo_tell_claim(20)) = 0, 'сразу после пик ждём, пока досканируют';
  update public.cargo_parcels set arrived_at = now() - interval '3 minutes' where client_id = c1;
  j := public.cargo_tell_claim(20);
  assert jsonb_array_length(j) = 1 and (j#>>'{0,n}')::int = 3 and j#>>'{0,point,name}' = 'Ош', 'одно сообщение на три посылки: ' || j::text;
  assert jsonb_array_length(public.cargo_tell_claim(20)) = 0, 'дважды не берётся';
  perform public.cargo_tell_finish(c1, 'arrived', array(select jsonb_array_elements_text(j#>'{0,ids}')::uuid), true);
  assert not exists (select 1 from public.cargo_parcels where client_id = c1 and told_at is null), 'отмечено «сообщили»';
  perform pg_temp.as_user(C::text);
  assert (public.cargo_clients_list(wc, '', 'tell')->>'total')::int = 1 and (public.cargo_home(wc)->>'tell')::int = 1, 'без Telegram — в списке «Кому сообщить»';
  perform public.cargo_told(wc, c2);
  assert (public.cargo_home(wc)->>'tell')::int = 0, 'сообщили вручную';
  raise notice '   ✓ самозапись, одно сообщение на все посылки, список «Кому сообщить»';
end $$;

-- права ролей API
do $$
declare t text; f record;
begin
  foreach t in array array['cargo_profiles','cargo_points','cargo_clients','cargo_trips','cargo_issues','cargo_parcels','cargo_events','cargo_links','cargo_tg_subs','cargo_payments'] loop
    assert not has_table_privilege('authenticated', 'public.' || t, 'select') and not has_table_privilege('anon', 'public.' || t, 'select'), 'таблица открыта: ' || t;
  end loop;
  for f in select p.oid, p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname ~ '^_?cargo_|^_orders_cargo' loop
    assert has_function_privilege('anon', f.oid, 'execute') = (f.proname in ('cargo_public','cargo_join','cargo_client_page','cargo_client_add','cargo_client_remove','cargo_coming','cargo_delivery_ask','cargo_delivery_cancel','cargo_push_on','cargo_push_off','cargo_pay_info','cargo_pay_claim')), 'права anon: ' || f.proname;
    if f.proname like '\_%' or f.proname like 'cargo\_tell%' then assert not has_function_privilege('authenticated', f.oid, 'execute'), 'права authenticated: ' || f.proname; end if;
  end loop;
end $$;
set request.uid = '00000000-0000-0000-0000-0000000000c2';
set role authenticated;
do $$ begin
  update public.workspaces set kind = 'cargo' where owner_id = '00000000-0000-0000-0000-0000000000c2';
  raise exception 'вид кабинета сменился напрямую';
exception when insufficient_privilege then raise notice '   ✓ права: таблицы закрыты, вид кабинета напрямую не сменить';
end $$;
reset role;
