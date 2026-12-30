-- Проверки файла 106 (уведомления на телефон клиента карго). Запускает tests/cargo_push_test.sh на временной базе.
insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'cargo@t', false, '{"full_name":"Владелец","workspace_name":"Ош Карго","phone":"+996555000001","account_type":"cargo","city":"Ош"}');
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlerrm; end $$;
do $$
declare
  O uuid := '00000000-0000-0000-0000-0000000000d1'; wc uuid; pt uuid; k uuid; p1 uuid; tok text; j jsonb; u text; key text := repeat('B', 87); au text := repeat('a', 22); fcm text := 'https://fcm.googleapis.com/fcm/send/abc:1';
begin
  select id into wc from public.workspaces where owner_id = O; select id into pt from public.cargo_points where workspace_id = wc;
  perform set_config('request.uid', O::text, false);
  k := (public.cargo_client_save(wc, null, '{"name":"Айбек","phone":"+996700111222"}')->>'id')::uuid; select token into tok from public.cargo_clients where id = k;
  p1 := (public.cargo_scan(wc, 'cn', 'PP00001', pt)#>>'{parcel,id}')::uuid; update public.cargo_parcels set client_id = k where id = p1;
  perform public.cargo_scan(wc, 'arrive', 'PP00001', pt);
  update public.cargo_parcels set arrived_at = now() - interval '5 minutes', cn_told_at = now() where id = p1;
  assert (public.cargo_home(wc)->>'tell')::int = 1 and jsonb_array_length(public.cargo_tell_claim(20)) = 0, 'не подписан: сообщить вручную';
  foreach u in array array['http://fcm.googleapis.com/x', 'https://evil.com/x', 'https://fcm.googleapis.com.evil.com/x', 'https://evil.com/fcm.googleapis.com/x', 'https://a@evil.com/', 'https://127.0.0.1/x', '', 'https://evilpush.apple.com/x'] loop
    assert pg_temp.err(format('select public.cargo_push_on(%L, %L, %L, %L)', tok, u, key, au)) = 'bad_push', 'чужой адрес принят: ' || u;
  end loop;
  assert pg_temp.err(format('select public.cargo_push_on(''x'', %L, %L, %L)', fcm, key, au)) = 'not_found' and pg_temp.err(format('select public.cargo_push_on(%L, %L, ''x'', %L)', tok, fcm, au)) = 'bad_push', 'ссылка и ключ';
  perform public.cargo_push_on(tok, fcm, key, au, 'vi'); perform public.cargo_push_on(tok, fcm, key, au, 'en');
  assert (select count(*) = 1 and min(lang) = 'en' from public.cargo_push_subs), 'одно устройство — одна запись';
  assert (public.cargo_home(wc)->>'tell')::int = 0 and (public.cargo_client_get(wc, k)->>'tg')::boolean and not (public.cargo_client_page(tok)->>'tg')::boolean, 'сообщение дойдёт само; Telegram отдельно';
  j := public.cargo_tell_claim(20)->0;
  assert j->>'kind' = 'arrived' and j#>>'{push,0,endpoint}' = fcm and j->'chats' = 'null'::jsonb, 'очередь: ' || coalesce(j::text, '-');
  perform public.cargo_tell_finish(k, 'arrived', array[p1], true);
  assert (select told_at from public.cargo_parcels where id = p1) is not null, 'отмечено';
  for i in 1..7 loop perform public.cargo_push_on(tok, 'https://web.push.apple.com/' || i, key, au); update public.cargo_push_subs set created_at = now() - make_interval(mins => 100 - i) where endpoint like '%apple.com/' || i; end loop;
  assert (select count(*) from public.cargo_push_subs where client_id = k) <= 5 and exists (select 1 from public.cargo_push_subs where endpoint like '%/7'), 'не больше пяти устройств';
  perform public.cargo_tell_finish(k, 'arrived', array[p1], false, array['https://web.push.apple.com/7']);
  assert not exists (select 1 from public.cargo_push_subs where endpoint like '%/7'), 'умершая подписка снята';
  perform public.cargo_push_off(tok, fcm); assert not exists (select 1 from public.cargo_push_subs where endpoint = fcm), 'отключил';
  assert has_function_privilege('anon', 'public.push_public_key()', 'execute') and not has_table_privilege('anon', 'public.push_keys', 'select') and not has_table_privilege('authenticated', 'public.cargo_push_subs', 'select')
     and not has_function_privilege('anon', 'public.cargo_tell_claim(int)', 'execute') and not has_function_privilege('authenticated', 'public.cargo_tell_claim(int)', 'execute'), 'права';
  raise notice '   ✓ уведомления на телефон: подписка, очередь, отписка, чужие адреса не проходят';
end $$;
