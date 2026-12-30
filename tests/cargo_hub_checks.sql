-- Проверки файла 97 (общий склад в Китае, поиск на выдаче). Запускает tests/cargo_hub_test.sh на временной базе.
insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'hub@t', false, '{"full_name":"Склад","workspace_name":"Склад Гуанчжоу","account_type":"cargo","city":"Гуанчжоу"}'),
  ('00000000-0000-0000-0000-0000000000e2', 'osh@t', false, '{"full_name":"Ош","workspace_name":"Ош Карго","account_type":"cargo","city":"Ош"}'),
  ('00000000-0000-0000-0000-0000000000e3', 'jal@t', false, '{"full_name":"Жалал","workspace_name":"Жалал Карго","account_type":"cargo","city":"Джалал-Абад"}'),
  ('00000000-0000-0000-0000-0000000000e4', 'buy@t', false, '{"full_name":"Байер","workspace_name":"Байер Е"}');
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.uid', u, false); $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare
  H uuid := '00000000-0000-0000-0000-0000000000e1'; O uuid := '00000000-0000-0000-0000-0000000000e2'; Z uuid := '00000000-0000-0000-0000-0000000000e3'; B uuid := '00000000-0000-0000-0000-0000000000e4';
  wh uuid; wo uuid; wz uuid; wb uuid; hc text; oc text; j jsonb; o1 uuid; o2 uuid; z1 uuid; tok text; pt uuid; p1 uuid; ord uuid; ev int;
begin
  select id into wh from public.workspaces where owner_id = H; select id into wo from public.workspaces where owner_id = O;
  select id into wz from public.workspaces where owner_id = Z; select id into wb from public.workspaces where owner_id = B;
  select code into hc from public.cargo_profiles where workspace_id = wh; select code into oc from public.cargo_profiles where workspace_id = wo;

  -- подключение
  perform pg_temp.as_user(O::text);
  assert pg_temp.err(format('select public.cargo_hub_join(%L, %L)', wo, hc)) = 'no_hub', 'обычное карго — не склад';
  assert pg_temp.err(format('select public.cargo_hub_scan(%L, %L)', wo, 'YT1000001')) = 'forbidden', 'без отметки склада раскладывать нельзя';
  perform pg_temp.as_user(H::text);
  perform public.cargo_profile_save(wh, '{"prefix":"HUB","cn_address":"广州 88号"}');
  assert (public.cargo_hub_set(wh, true)->>'hub')::boolean, 'склад включён';
  perform pg_temp.as_user(O::text);
  perform public.cargo_profile_save(wo, '{"prefix":"OSH"}');
  assert (public.cargo_hub_join(wo, lower(hc))#>>'{mine,ok}')::boolean = false, 'ждёт подтверждения';
  o1 := (public.cargo_client_save(wo, null, '{"name":"Айбек","phone":"+996700111222"}')->>'id')::uuid;
  o2 := (public.cargo_client_save(wo, null, '{"name":"Нурлан","phone":"+996700333444"}')->>'id')::uuid;
  perform pg_temp.as_user(H::text);
  assert public.cargo_hub_scan(wh, 'YT1000001', 'OSH-101')->>'result' = 'no_code', 'до подтверждения клиентов карго не видно';
  assert pg_temp.err(format('select public.cargo_hub_accept(%L, %L, true)', wh, wz)) = 'not_found', 'кто не просился, того не подтвердить';
  perform public.cargo_hub_accept(wh, wo, true);
  perform pg_temp.as_user(Z::text);
  perform public.cargo_profile_save(wz, '{"prefix":"OSH"}');
  assert pg_temp.err(format('select public.cargo_hub_join(%L, %L)', wz, hc)) = 'prefix_taken', 'две одинаковые буквы кода у склада нельзя';
  perform public.cargo_profile_save(wz, '{"prefix":"JAL"}');
  perform public.cargo_hub_join(wz, hc);
  z1 := (public.cargo_client_save(wz, null, '{"name":"Гульнара","phone":"+996555777888"}')->>'id')::uuid;
  assert pg_temp.err(format('select public.cargo_hub_home(%L)', wh)) = 'forbidden', 'чужой склад закрыт';
  perform pg_temp.as_user(H::text);
  perform public.cargo_hub_accept(wh, wz, true);
  assert jsonb_array_length(public.cargo_hub_home(wh)->'cargos') = 3, 'склад видит оба карго и себя';
  raise notice '   ✓ подключение карго к складу и подтверждение';

  -- раскладка
  j := public.cargo_hub_scan(wh, 'yt1000001', 'osh101', null, 2.5);
  assert j->>'result' = 'ok' and j#>>'{parcel,city}' = 'Ош' and (j#>>'{parcel,weight}')::numeric = 2.5, 'код на коробке → город: ' || j::text;
  assert j::text !~ 'Айбек|700111222', 'имени и телефона клиента склад не видит';
  assert (select workspace_id = wo and client_id = o1 and status = 'cn' from public.cargo_parcels where track = 'YT1000001'), 'посылка в кабинете нужного карго';
  select token into tok from public.cargo_clients where id = o1;
  j := public.cargo_client_page(tok);
  assert j#>>'{parcels,0,status}' = 'cn', 'клиент сразу видит посылку';
  assert j->>'cn_address' = '广州 88号 OSH-101', 'адрес общего склада с кодом клиента: ' || (j->>'cn_address');
  assert public.cargo_hub_scan(wh, 'YT1000001')->>'result' = 'again', 'второй «пик» — уже принята';
  assert public.cargo_hub_scan(wh, 'YT1000001', 'JAL-101')->>'result' = 'taken', 'чужую посылку не переписать';
  j := public.cargo_hub_scan(wh, 'YT1000002', '101');
  assert j->>'result' = 'choose' and jsonb_array_length(j->'list') = 2, 'номер 101 есть в двух городах';
  assert not exists (select 1 from public.cargo_parcels where track = 'YT1000002'), 'пока не выбрали, ничего не записано';
  assert public.cargo_hub_scan(wh, 'YT1000002', '101', wz)#>>'{parcel,city}' = 'Джалал-Абад', 'город выбран';
  assert public.cargo_hub_scan(wh, 'YT1000003', '102')#>>'{parcel,code}' = 'OSH-102', 'номер есть только в одном городе';
  assert public.cargo_hub_scan(wh, 'OSH-102')->>'result' = 'client' and public.cargo_hub_scan(wh, '!!')->>'result' = 'bad', 'код клиента — не посылка';
  assert public.cargo_hub_scan(wh, 'YT1000009', 'XX-999')->>'result' = 'no_code', 'такого кода нет';
  raise notice '   ✓ раскладка по городам: код, номер, выбор, защита';

  -- без хозяина → клиент вписал трек сам
  j := public.cargo_hub_scan(wh, 'YT1000004');
  assert j->>'result' = 'who' and (public.cargo_hub_home(wh)->>'none')::int = 1, 'без кода посылка ждёт на складе';
  select token into tok from public.cargo_clients where id = z1;
  assert public.cargo_client_add(tok, 'YT1000004', 'Платья') = 'found', 'клиент забрал свою посылку';
  assert (select workspace_id = wz and client_id = z1 and status = 'cn' from public.cargo_parcels where track = 'YT1000004'), 'она перешла в его карго';
  select count(*) into ev from public.cargo_events e join public.cargo_parcels p on p.id = e.parcel_id where p.track = 'YT1000004' and e.workspace_id <> wz;
  assert ev = 0, 'история тоже у карго';
  perform public.cargo_hub_scan(wh, 'YT1000005');
  assert public.cargo_hub_scan(wh, 'YT1000005', 'OSH-101')#>>'{parcel,code}' = 'OSH-101', 'код можно вписать вторым шагом';
  assert (select count(*) from public.cargo_parcels where track = 'YT1000005') = 1, 'двойника нет';
  -- карго Жалал само завело посылку без хозяина; код с коробки — Ош: у Жалала ничего не пропало
  insert into public.cargo_parcels (workspace_id, track) values (wz, 'YT1000008');
  assert public.cargo_hub_scan(wh, 'YT1000008', 'OSH-101')#>>'{parcel,city}' = 'Ош', 'посылка записана Ошу';
  assert (select count(*) from public.cargo_parcels where track = 'YT1000008' and workspace_id in (wz, wo)) = 2, 'посылка другого карго не тронута';
  delete from public.cargo_parcels where track = 'YT1000008';
  -- ожидаемая посылка: клиент вписал трек заранее, код с коробки не нужен
  select token into tok from public.cargo_clients where id = o2;
  perform public.cargo_client_add(tok, 'YT1000006');
  assert public.cargo_hub_scan(wh, 'YT1000006')#>>'{parcel,code}' = 'OSH-102', 'трек вписан заранее — код не нужен';
  -- отмена
  select id into p1 from public.cargo_parcels where track = 'YT1000006'; perform public.cargo_hub_undo(wh, p1);
  assert (select status from public.cargo_parcels where id = p1) = 'expected', 'отмена: снова ждём';
  select id into p1 from public.cargo_parcels where track = 'YT1000003'; perform public.cargo_hub_undo(wh, p1);
  assert not exists (select 1 from public.cargo_parcels where id = p1), 'отмена: заведённая складом исчезла';
  raise notice '   ✓ без хозяина, трек вписан заранее, отмена';

  -- заказ байера
  perform pg_temp.as_user(B::text);
  insert into public.orders (workspace_id, client_name, product_ru, tracking_number, status) values (wb, 'Клиент байера', 'Обувь', 'SF900001', 'purchasing') returning id into ord;
  perform public.cargo_link_add(wb, oc);
  perform pg_temp.as_user(H::text);
  j := public.cargo_hub_scan(wh, 'SF900001');
  assert j->>'result' = 'ok' and j#>>'{parcel,city}' = 'Ош', 'заказ байера узнаётся сам';
  assert (select status from public.orders where id = ord) = 'china_warehouse', 'заказ байера двинулся';

  -- отправка
  j := public.cargo_hub_send(wh, wo, 'Китай 30.12', current_date + 12);
  assert (j->>'n')::int = 3, 'в Ош уехало 3: ' || j::text;
  assert (select count(*) from public.cargo_parcels where workspace_id = wz and status = 'cn') = 2, 'Джалал-Абад остался на складе';
  assert (select status from public.orders where id = ord) = 'in_transit', 'заказ байера в пути';
  assert pg_temp.err(format('select public.cargo_hub_send(%L, %L, %L)', wh, wo, 'Ещё')) = 'nothing', 'отправлять больше нечего';
  assert pg_temp.err(format('select public.cargo_hub_undo(%L, %L)', wh, (select id from public.cargo_parcels where track = 'YT1000001'))) = 'too_late', 'уехавшую не отменить';
  perform pg_temp.as_user(O::text);
  assert public.cargo_trips_list(wo)#>>'{0,name}' = 'Китай 30.12' and (public.cargo_trips_list(wo)#>>'{0,n}')::int = 3, 'карго видит рейс и сколько едет';
  raise notice '   ✓ отправка города одним нажатием, заказ байера';

  -- выдача: найти
  select id into pt from public.cargo_points where workspace_id = wo;
  perform public.cargo_scan(wo, 'arrive', 'YT1000001', pt); perform public.cargo_scan(wo, 'arrive', 'YT1000005', pt);
  assert public.cargo_find(wo, 'айб', pt)#>>'{0,shelves,0}' = '1' and (public.cargo_find(wo, 'айб', pt)#>>'{0,n}')::int = 2, 'по имени: ячейка и сколько';
  assert jsonb_array_length(public.cargo_find(wo, '1222', pt)) = 1 and jsonb_array_length(public.cargo_find(wo, '0005', pt)) = 1 and jsonb_array_length(public.cargo_find(wo, '101', pt)) = 1, 'по телефону, треку, номеру';
  assert public.cargo_find(wo, 'нурлан', pt) = '[]' and public.cargo_find(wo, 'а', pt) = '[]', 'кому нечего выдать — не показываем';
  select id into p1 from public.cargo_parcels where track = 'YT1000005';
  j := public.cargo_place(wo, p1, 'у двери');
  assert j->>'place' = 'у двери' and j->>'shelf' is null and public.cargo_find(wo, 'айбек', pt)#>>'{0,places,0}' = 'у двери', 'крупная коробка вне стеллажа';
  assert public.cargo_parcel_save(wo, p1, '{"shelf":"7"}')->>'place' is null, 'положили в ячейку — место снято';
  assert pg_temp.err(format('select public.cargo_find(%L, %L)', wz, 'гул')) = 'forbidden', 'в чужом карго не искать';
  raise notice '   ✓ выдача: поиск за секунду, место вне стеллажа';

  -- сообщение о приёмке в Китае
  insert into public.cargo_tg_subs (client_id, chat_id) values (z1, '777');
  update public.cargo_parcels set cn_at = now() - interval '5 minutes' where client_id = z1;
  j := public.cargo_tell_claim(20);
  assert j#>>'{0,kind}' = 'cn' and (j#>>'{0,n}')::int = 2, 'одно сообщение на две посылки: ' || j::text;
  perform public.cargo_tell_finish(z1, 'cn', (select array_agg(id) from public.cargo_parcels where client_id = z1), true);
  assert public.cargo_tell_claim(20) = '[]', 'второй раз не пишем';

  -- выключить склад
  perform pg_temp.as_user(H::text);
  assert pg_temp.err(format('select public.cargo_hub_set(%L, false)', wh)) = 'hub_busy', 'пока подключены карго, склад не выключить';
  perform pg_temp.as_user(O::text); perform public.cargo_hub_leave(wo);
  perform pg_temp.as_user(H::text);
  assert public.cargo_hub_scan(wh, 'YT1000077', 'OSH-101')->>'result' = 'no_code', 'карго ушло — его клиентов склад не видит';
  assert not has_table_privilege('authenticated', 'public.cargo_hub_links', 'select') and not has_function_privilege('anon', 'public.cargo_hub_scan(uuid,text,text,uuid,numeric)', 'execute')
     and not has_function_privilege('authenticated', 'public._cargo_rehome(uuid,uuid)', 'execute') and has_function_privilege('anon', 'public.cargo_client_add(text,text,text)', 'execute'), 'права';
  raise notice '   ✓ сообщение из Китая, отключение, права';
end $$;
