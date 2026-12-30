-- Проверки файла 102 (напоминания, хранение, потерянные посылки карго). Запускает tests/cargo_remind_test.sh на временной базе.
insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'cargo@t', false, '{"full_name":"Карго","workspace_name":"Ош Карго","phone":"+996555000001","account_type":"cargo","city":"Ош"}'),
  ('00000000-0000-0000-0000-0000000000d2', 'other@t', false, '{"full_name":"Чужой","workspace_name":"Чужое","account_type":"cargo","city":"Бишкек"}');
update public.cargo_profiles set prefix = 'ULA';   -- файл 107 берёт буквы кода из названия; здесь проверяется порядок номеров
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlerrm; end $$;
do $$
declare
  C uuid := '00000000-0000-0000-0000-0000000000d1'; X uuid := '00000000-0000-0000-0000-0000000000d2';
  wc uuid; pt uuid; c1 uuid; c2 uuid; p1 uuid; p2 uuid; p3 uuid; tr uuid; j jsonb; tok text; day_tz text; night_tz text;
begin
  select id into wc from public.workspaces where owner_id = C; select id into pt from public.cargo_points where workspace_id = wc;
  select name into day_tz from pg_timezone_names where extract(hour from now() at time zone name) between 13 and 15 limit 1;
  select name into night_tz from pg_timezone_names where extract(hour from now() at time zone name) between 1 and 5 limit 1;
  update public.workspaces set time_zone = day_tz where id = wc;
  perform set_config('request.uid', C::text, false);
  perform public.cargo_profile_save(wc, '{"tariff":100}');
  c1 := (public.cargo_client_save(wc, null, '{"name":"Айбек","phone":"+996700111222"}')->>'id')::uuid;
  c2 := (public.cargo_client_save(wc, null, '{"name":"Нурлан","phone":"+996700333444"}')->>'id')::uuid;
  perform public.cargo_expect(wc, '[{"track":"AA00001","client":"ULA-101","weight":"2"},{"track":"AA00002","client":"ULA-101","weight":"1"},{"track":"BB00001","client":"ULA-102","weight":"3"}]');
  p1 := (public.cargo_scan(wc, 'arrive', 'AA00001', pt)#>>'{parcel,id}')::uuid; p2 := (public.cargo_scan(wc, 'arrive', 'AA00002', pt)#>>'{parcel,id}')::uuid; p3 := (public.cargo_scan(wc, 'arrive', 'BB00001', pt)#>>'{parcel,id}')::uuid;
  update public.cargo_parcels set told_at = now() where workspace_id = wc;
  insert into public.cargo_tg_subs (client_id, chat_id) values (c1, '555');

  -- забрать посылку
  assert jsonb_array_length(public.cargo_tell_claim(20)) = 0, 'в первый день не напоминаем';
  update public.cargo_parcels set arrived_at = now() - interval '3 days 1 hour' where id = p1;
  update public.workspaces set time_zone = night_tz where id = wc;
  assert jsonb_array_length(public.cargo_tell_claim(20)) = 0, 'ночью не пишем';
  update public.workspaces set time_zone = day_tz where id = wc;
  perform public.cargo_profile_save(wc, '{"remind":false}');
  assert jsonb_array_length(public.cargo_tell_claim(20)) = 0, 'напоминания выключены';
  perform public.cargo_profile_save(wc, '{"remind":true}');
  j := public.cargo_tell_claim(20);
  assert jsonb_array_length(j) = 1 and j#>>'{0,kind}' = 'pickup' and (j#>>'{0,n}')::int = 2 and (j#>>'{0,due}')::numeric = 300, 'одно напоминание на все посылки: ' || j::text;
  assert jsonb_array_length(public.cargo_tell_claim(20)) = 0, 'дважды не берётся';
  perform public.cargo_tell_finish(c1, 'pickup', array[p1, p2], true);
  assert jsonb_array_length(public.cargo_tell_claim(20)) = 0, 'напомнили — ждём';
  update public.cargo_parcels set arrived_at = now() - interval '7 days 1 hour', remind_at = now() - interval '4 days' where id = p1;
  assert public.cargo_tell_claim(20)#>>'{0,kind}' = 'pickup', 'второе — на 7-й день';
  perform public.cargo_tell_finish(c1, 'pickup', array[p1, p2], true);
  update public.cargo_parcels set arrived_at = now() - interval '12 days', remind_at = now() - interval '5 days' where id = p1;
  assert jsonb_array_length(public.cargo_tell_claim(20)) = 0, 'третьего нет';
  raise notice '   ✓ «заберите посылку»: на 3-й и 7-й день, днём, одно на все посылки, можно выключить';

  -- без Telegram: список «Напомнить»
  assert (public.cargo_home(wc)->>'remind')::int = 0, 'список пуст';
  update public.cargo_parcels set arrived_at = now() - interval '4 days' where id = p3;
  assert (public.cargo_home(wc)->>'remind')::int = 1 and public.cargo_clients_list(wc, '', 'remind')#>>'{rows,0,name}' = 'Нурлан', 'без Telegram — в списке';
  update public.cargo_parcels set told_at = null where id = p3;
  assert (public.cargo_home(wc)->>'remind')::int = 0 and (public.cargo_home(wc)->>'tell')::int = 1, 'ещё не сообщали — только в «Кому сообщить»';
  perform public.cargo_told(wc, c2);
  assert (public.cargo_home(wc)->>'remind')::int = 0 and (public.cargo_home(wc)->>'tell')::int = 0, 'сообщили — сразу не напоминаем';
  update public.cargo_parcels set arrived_at = now() - interval '8 days', remind_at = now() - interval '3 days' where id = p3;
  assert (public.cargo_home(wc)->>'remind')::int = 1, 'на 7-й день снова в списке';
  perform public.cargo_reminded(wc, c2);
  assert (public.cargo_home(wc)->>'remind')::int = 0, 'напомнили вручную';
  raise notice '   ✓ список «Напомнить» для клиентов без Telegram';

  -- хранение
  assert (public.cargo_parcel_get(wc, p1)->>'due')::numeric = 200 and public.cargo_parcel_get(wc, p1)->>'free_until' is null, 'платы за хранение нет, пока её не включили';
  perform public.cargo_profile_save(wc, '{"store_fee":20,"free_days":7}');
  assert (public.cargo_parcel_get(wc, p1)->>'storage')::numeric = 0, 'за прошлые дни не начисляется';
  update public.cargo_profiles set store_from = public._cargo_today(wc) - 30 where workspace_id = wc;
  j := public.cargo_parcel_get(wc, p1);
  assert (j->>'storage')::numeric = 100 and (j->>'due')::numeric = 300, '12 дней, 7 бесплатно, 5 × 20: ' || j::text;
  perform public.cargo_profile_save(wc, '{"store_fee":30}');
  assert (select store_from from public.cargo_profiles where workspace_id = wc) = public._cargo_today(wc) - 30, 'смена цены не сдвигает начало';
  perform public.cargo_profile_save(wc, '{"store_fee":20}');
  select token into tok from public.cargo_clients where id = c1;
  assert (select (e->>'storage')::numeric from jsonb_array_elements(public.cargo_client_page(tok)->'parcels') e where (e->>'id')::uuid = p1) = 100, 'клиент видит то же';
  perform public.cargo_storage_free(wc, array[p1], true);
  assert (public.cargo_parcel_get(wc, p1)->>'due')::numeric = 200, 'за хранение не берём';
  perform public.cargo_storage_free(wc, array[p1], false);
  j := public.cargo_issue(wc, array[p1, p2], 0, 'debt');
  assert (j->>'due')::numeric = 400 and (public.cargo_parcel_get(wc, p1)->>'storage')::numeric = 100, 'выдача: 300 за вес и 100 за хранение: ' || j::text;
  update public.cargo_parcels set arrived_at = now() - interval '40 days' where id = p1;
  assert (public.cargo_parcel_get(wc, p1)->>'storage')::numeric = 100, 'после выдачи не растёт';
  raise notice '   ✓ хранение: бесплатные дни, начало, отмена, сумма при выдаче закреплена';

  -- долг
  assert jsonb_array_length(public.cargo_tell_claim(20)) = 0, 'о свежем долге молчим';
  update public.cargo_issues set created_at = now() - interval '30 days' where client_id = c1;
  for i in 1..3 loop
    j := public.cargo_tell_claim(20);
    assert j#>>'{0,kind}' = 'debt' and (j#>>'{0,due}')::numeric = 400 and jsonb_typeof(j#>'{0,ids}') = 'array', 'долг, раз ' || i || ': ' || j::text;
    perform public.cargo_tell_finish(c1, 'debt', '{}', true);
    assert jsonb_array_length(public.cargo_tell_claim(20)) = 0, 'не чаще раза в неделю';
    update public.cargo_clients set debt_told_at = now() - interval '8 days' where id = c1;
  end loop;
  assert jsonb_array_length(public.cargo_tell_claim(20)) = 0, 'не больше трёх';
  perform public.cargo_pay(wc, c1, 100);
  update public.cargo_issues set created_at = now() - interval '4 days' where client_id = c1 and due = 0;
  assert (public.cargo_tell_claim(20)#>>'{0,due}')::numeric = 300, 'частично оплатил — счёт напоминаний заново';
  perform public.cargo_tell_finish(c1, 'debt', '{}', true);
  assert (select debt_told_n from public.cargo_clients where id = c1) = 1, 'считаем с единицы';
  perform public.cargo_pay(wc, c1, 300);
  update public.cargo_issues set created_at = now() - interval '20 days' where client_id = c1; update public.cargo_clients set debt_told_at = null where id = c1;
  assert jsonb_array_length(public.cargo_tell_claim(20)) = 0, 'долга нет — не пишем';
  raise notice '   ✓ долг: через 3 дня, раз в неделю, до трёх раз, после оплаты молчим';

  -- потерянные
  tr := public.cargo_trip_save(wc, null, '{"name":"Рейс"}');
  perform public.cargo_scan(wc, 'cn', 'LL00001', pt, tr); perform public.cargo_scan(wc, 'cn', 'LL00002', pt, tr); perform public.cargo_trip_go(wc, tr, 'sent');
  assert (public.cargo_home(wc)->>'lost')::int = 0, 'рейс в пути — не потеряна';
  perform public.cargo_scan(wc, 'arrive', 'LL00001', pt);
  assert (public.cargo_home(wc)->>'lost')::int = 0, 'рейс только разгружают';
  update public.cargo_parcels set arrived_at = now() - interval '25 hours' where track = 'LL00001';
  j := public.cargo_parcels_list(wc, '{"lost":true}');
  assert (public.cargo_home(wc)->>'lost')::int = 1 and (j->>'total')::int = 1 and j#>>'{rows,0,track}' = 'LL00002' and (j#>>'{rows,0,lost}')::boolean, 'не нашлась: ' || j::text;
  perform public.cargo_lost_done(wc, (j#>>'{rows,0,id}')::uuid);
  assert (public.cargo_home(wc)->>'lost')::int = 0, 'разобрались';
  raise notice '   ✓ «Не нашлись»: сигнал через сутки после прибытия рейса';

  -- чужой
  perform set_config('request.uid', X::text, false);
  assert pg_temp.err(format('select public.cargo_reminded(%L, %L)', wc, c1)) = 'forbidden' and pg_temp.err(format('select public.cargo_storage_free(%L, %L, true)', wc, array[p3])) = 'forbidden'
     and pg_temp.err(format('select public.cargo_lost_done(%L, %L)', wc, p3)) = 'forbidden', 'чужое карго закрыто';
  assert not has_function_privilege('anon', 'public.cargo_reminded(uuid,uuid)', 'execute') and not has_function_privilege('authenticated', 'public._cargo_need_debt(uuid)', 'execute'), 'права';
  raise notice '   ✓ доступ: чужое карго и гости закрыты';
end $$;
