-- Проверки файла 105 (фото посылки и доставка). Запускает tests/cargo_delivery_test.sh на временной базе.
insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'cargo@t', false, '{"full_name":"Владелец","workspace_name":"Ош Карго","phone":"+996555000001","account_type":"cargo","city":"Ош"}'),
  ('00000000-0000-0000-0000-0000000000d2', 'other@t', false, '{"full_name":"Чужой","workspace_name":"Другое","phone":"+996555000002","account_type":"cargo","city":"Ош"}'),
  ('00000000-0000-0000-0000-0000000000d3', 'staff@t', false, '{"full_name":"Азамат","workspace_name":"Азамат","account_type":"cargo","city":"Ош"}');
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlerrm; end $$;
do $$
declare
  O uuid := '00000000-0000-0000-0000-0000000000d1'; X uuid := '00000000-0000-0000-0000-0000000000d2'; A uuid := '00000000-0000-0000-0000-0000000000d3';
  wc uuid; pt uuid; k uuid; p1 uuid; p2 uuid; j jsonb; tok text; ph text; dl uuid;
begin
  select id into wc from public.workspaces where owner_id = O; select id into pt from public.cargo_points where workspace_id = wc;
  insert into public.workspace_members (workspace_id, user_id, role) values (wc, A, 'staff');
  perform set_config('request.uid', O::text, false);
  perform public.cargo_profile_save(wc, '{"tariff":100}');
  k := (public.cargo_client_save(wc, null, '{"name":"Айбек","phone":"+996700111222"}')->>'id')::uuid; select token into tok from public.cargo_clients where id = k;
  p1 := (public.cargo_scan(wc, 'cn', 'PP00001', pt)#>>'{parcel,id}')::uuid; p2 := (public.cargo_scan(wc, 'cn', 'PP00002', pt)#>>'{parcel,id}')::uuid;
  update public.cargo_parcels set client_id = k, weight = 2 where workspace_id = wc;

  -- фото
  ph := wc || '/' || repeat('a', 32) || '_m.webp';
  assert pg_temp.err(format('select public.cargo_parcel_photo(%L, %L, %L)', wc, p1, ph)) = 'bad_photo', 'файла нет — не добавится';
  insert into storage.objects (bucket_id, name) select 'cargo-photos', wc || '/' || repeat(q, 32) || '_m.webp' from unnest(array['a', 'b', 'c', 'd']) q;
  perform set_config('request.uid', A::text, false);
  assert public.cargo_photo_ok(ph, false) and not public.cargo_photo_ok(ph, true), 'сотрудник загружает, но не удаляет';
  assert public.cargo_parcel_photo(wc, p1, ph)->'photos' = to_jsonb(array[ph]), 'фото добавлено';
  perform public.cargo_parcel_photo(wc, p1, wc || '/' || repeat('b', 32) || '_m.webp'); perform public.cargo_parcel_photo(wc, p1, wc || '/' || repeat('c', 32) || '_m.webp');
  assert pg_temp.err(format('select public.cargo_parcel_photo(%L, %L, %L)', wc, p1, wc || '/' || repeat('d', 32) || '_m.webp')) = 'photo_max', 'не больше трёх';
  assert pg_temp.err(format('select public.cargo_parcel_photo(%L, %L, %L, false)', wc, p1, ph)) <> 'ok', 'сотрудник фото не убирает';
  assert exists (select 1 from jsonb_array_elements(public.cargo_client_page(tok)->'parcels') q where jsonb_array_length(q->'photos') = 3), 'клиент видит фото';
  perform set_config('request.uid', X::text, false);
  assert not public.cargo_photo_ok(ph, false) and not public.cargo_photo_ok('x/../y', false) and pg_temp.err(format('select public.cargo_parcel_photo(%L, %L, %L)', wc, p2, ph)) <> 'ok', 'чужое карго не пускаем';
  perform set_config('request.uid', O::text, false);
  assert jsonb_array_length(public.cargo_parcel_photo(wc, p1, ph, false)->'photos') = 2, 'владелец убрал';
  assert pg_temp.err(format('select public.cargo_parcel_photo(%L, %L, %L)', wc, p2, X || '/' || repeat('a', 32) || '_m.webp')) = 'bad_photo', 'файл из чужой папки';
  raise notice '   ✓ фото: снимает сотрудник, убирает владелец, видит клиент';

  -- доставка
  assert pg_temp.err(format('select public.cargo_delivery_ask(%L, ''Ош, Ленина 5'')', tok)) = 'delivery_off', 'выключено';
  perform public.cargo_profile_save(wc, '{"delivery":true,"delivery_fee":150}');
  assert pg_temp.err(format('select public.cargo_delivery_ask(%L, ''Ош, Ленина 5'')', tok)) = 'nothing', 'ничего не прибыло';
  perform public.cargo_scan(wc, 'arrive', 'PP00001', pt); perform public.cargo_scan(wc, 'arrive', 'PP00002', pt);
  assert pg_temp.err(format('select public.cargo_delivery_ask(%L, '' '')', tok)) = 'bad_address' and pg_temp.err('select public.cargo_delivery_ask(''x'', ''Ош, Ленина 5'')') = 'not_found', 'адрес и ссылка';
  perform public.cargo_coming(tok, 15);
  j := public.cargo_delivery_ask(tok, '  Ош,  Ленина 5 ', '', 'домофон 12');
  dl := (j->>'id')::uuid;
  assert j->>'address' = 'Ош, Ленина 5' and j->>'phone' = '+996700111222' and (j->>'fee')::numeric = 150 and public.cargo_client_page(tok)->>'coming' is null, 'заявка: ' || j::text;
  perform public.cargo_profile_save(wc, '{"delivery_fee":999}');
  j := public.cargo_delivery_ask(tok, 'Ош, Ленина 7');
  assert (j->>'id')::uuid = dl and j->>'address' = 'Ош, Ленина 7' and (j->>'fee')::numeric = 150, 'правка адреса, цена прежняя';
  assert public.cargo_home(wc)->'deliveries' = '{"new": 1, "out": 0}'::jsonb, 'счётчик';
  j := public.cargo_deliveries(wc)->0;
  assert (j->>'n')::int = 2 and (j->>'due')::numeric = 550 and jsonb_array_length(j->'cells') > 0, 'список: ' || j::text;
  perform set_config('request.uid', X::text, false);
  assert pg_temp.err(format('select public.cargo_deliveries(%L)', wc)) <> 'ok' and pg_temp.err(format('select public.cargo_delivery_set(%L, %L, ''take'')', wc, dl)) <> 'ok', 'чужие не видят адреса';

  -- клиент подписан на Telegram: сообщение, что курьер выехал
  insert into public.cargo_tg_subs (client_id, chat_id, lang) values (k, '77', 'ru');
  update public.cargo_parcels set told_at = now(), arrived_at = now() - interval '4 days' where client_id = k;
  perform set_config('request.uid', A::text, false);
  perform public.cargo_delivery_set(wc, dl, 'take');
  assert pg_temp.err(format('select public.cargo_delivery_set(%L, %L, ''take'')', wc, dl)) = 'delivery_changed', 'второй курьер не возьмёт';
  assert pg_temp.err(format('select public.cargo_delivery_cancel(%L)', tok)) = 'delivery_out' and pg_temp.err(format('select public.cargo_delivery_ask(%L, ''Другой адрес'')', tok)) = 'delivery_out', 'курьер уже едет';
  assert jsonb_array_length(public.cargo_tell_claim(20)) = 0, 'минута на отмену и без напоминания «заберите»';
  update public.cargo_deliveries set out_at = now() - interval '2 minutes' where id = dl;
  j := public.cargo_tell_claim(20)->0;
  assert j->>'kind' = 'courier' and (j->>'due')::numeric = 550 and (j->>'n')::int = 2, 'курьер едет: ' || coalesce(j::text, '-');
  perform public.cargo_tell_finish(k, 'courier', '{}', true);
  assert jsonb_array_length(public.cargo_tell_claim(20)) = 0, 'один раз';

  -- вручил: доставка в сумме и в кассе курьера
  j := public.cargo_issue(wc, array[p1, p2], 550, 'cash');
  assert (j->>'due')::numeric = 550 and (j#>>'{client,debt}')::numeric = 0 and j#>'{client,delivery}' = 'null'::jsonb, 'вручено: ' || j::text;
  assert (public.cargo_cash(wc)#>>'{me,cash}')::numeric = 550, 'деньги в кассе курьера';
  assert (select status from public.cargo_deliveries where id = dl) = 'done', 'заявка закрыта';
  perform public.cargo_undo(wc, p1);
  assert (select status from public.cargo_deliveries where id = dl) = 'out' and (public.cargo_cash(wc)#>>'{me,cash}')::numeric = 0, 'отмена вернула заявку курьеру';
  perform public.cargo_delivery_set(wc, dl, 'back');
  j := public.cargo_issue(wc, array[p1], 200, 'cash');
  assert (j->>'due')::numeric = 200 and j#>>'{client,delivery,status}' = 'new', 'пришёл сам за одной: доставки в сумме нет, вторую ещё везём';
  perform public.cargo_issue(wc, array[p2], 200, 'cash');
  assert (select status from public.cargo_deliveries where id = dl) = 'cancel', 'забрал всё сам — заявка снята';
  perform set_config('request.uid', O::text, false);
  assert (public.cargo_report(wc)->>'delivery')::numeric = 0 and (public.cargo_report(wc)->>'income')::numeric = 400, 'отчёт';
  raise notice '   ✓ доставка: заявка, курьер, сообщение, касса, отмена';
  assert has_function_privilege('anon', 'public.cargo_delivery_ask(text,text,text,text)', 'execute') and not has_function_privilege('anon', 'public.cargo_deliveries(uuid)', 'execute')
     and not has_function_privilege('anon', 'public.cargo_parcel_photo(uuid,uuid,text,boolean)', 'execute') and not has_table_privilege('authenticated', 'public.cargo_deliveries', 'select'), 'права';
end $$;
