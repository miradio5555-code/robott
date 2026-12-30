-- Проверки файла 108 (хозяин по наклейке, оплата по QR, предоплата). Запускает tests/cargo_auto_test.sh на временной базе.
insert into auth.users (id, email, is_anonymous, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'cargo@t', false, '{"full_name":"Владелец","workspace_name":"Ош Карго","phone":"+996555000001","account_type":"cargo","city":"Ош"}'),
  ('00000000-0000-0000-0000-0000000000d2', 'cargo2@t', false, '{"full_name":"Другой","workspace_name":"Нарын Карго","phone":"+996555000002","account_type":"cargo","city":"Нарын"}'),
  ('00000000-0000-0000-0000-0000000000d5', 'staff@t', false, '{"full_name":"Сотрудник","workspace_name":"Сотрудник","account_type":"cargo","city":"Ош"}');
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'ok'; exception when others then return sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language sql as $$ select set_config('request.uid', u::text, false); $$;
do $$
declare
  O uuid := '00000000-0000-0000-0000-0000000000d1'; O2 uuid := '00000000-0000-0000-0000-0000000000d2'; E uuid := '00000000-0000-0000-0000-0000000000d5';
  w1 uuid; w2 uuid; pt uuid; c1 uuid; c2 uuid; p1 uuid; t1 text; j jsonb; x uuid; q text;
begin
  select id into w1 from public.workspaces where owner_id = O; select id into w2 from public.workspaces where owner_id = O2;
  select id into pt from public.cargo_points where workspace_id = w1;
  insert into public.workspace_members (workspace_id, user_id, role) values (w1, E, 'staff');
  perform pg_temp.as_user(O); perform public.cargo_profile_save(w1, '{"tariff":100}');
  c1 := (public.cargo_client_save(w1, null, '{"name":"Айбек","phone":"+996700111222"}')->>'id')::uuid;
  c2 := (public.cargo_client_save(w1, null, '{"name":"Нурлан","phone":"+996700333444"}')->>'id')::uuid;
  select token into t1 from public.cargo_clients where id = c1;

  -- наклейка
  j := public.cargo_sticker(w1, array['0SH-1O1', 'YT-55']);
  assert jsonb_array_length(j) = 1 and j#>>'{0,code}' = 'OSH-101' and j#>>'{0,name}' = 'Айбек', 'перепутанные буквы и цифры: ' || j::text;
  assert public.cargo_sticker(w1, array['OSH-10', 'OS-H101', 'X']) = '[]' and public.cargo_sticker(w1, null) = '[]', 'похожее, но не то';
  assert pg_temp.err(format('select public.cargo_sticker(%L, array[''OSH-101''], true)', w1)) = 'forbidden', 'не склад — чужих клиентов не ищет';
  perform pg_temp.as_user(O2);
  assert pg_temp.err(format('select public.cargo_sticker(%L, array[''OSH-101''])', w1)) = 'forbidden' and public.cargo_sticker(w2, array['OSH-101']) = '[]', 'чужое карго не видит клиентов';
  raise notice '   ✓ хозяин по наклейке: свои клиенты, путаница букв и цифр, чужие закрыты';

  -- реквизиты
  perform pg_temp.as_user(E);
  assert pg_temp.err(format('select public.cargo_pay_setup(%L, ''https://pay.bank/x'', null, null)', w1)) = 'forbidden', 'сотрудник не меняет, куда идут деньги';
  perform pg_temp.as_user(O);
  assert pg_temp.err(format('select public.cargo_pay_setup(%L, ''javascript:alert(1)'', null, null)', w1)) = 'bad_link' and pg_temp.err(format('select public.cargo_pay_setup(%L, ''http://bank.kg/1'', null, null)', w1)) = 'bad_link', 'только https';
  q := w2 || '/' || repeat('a', 32) || '_m.jpg';
  assert pg_temp.err(format('select public.cargo_pay_setup(%L, null, null, %L)', w1, q)) = 'bad_photo', 'картинка чужого карго не подходит';
  assert pg_temp.err(format('select public.cargo_pay_claim(%L, 100)', t1)) = 'pay_off', 'реквизитов нет — нечего сообщать';
  perform public.cargo_pay_setup(w1, ' https://pay.bank/x ', ' Иванов И. ', '');
  j := public.cargo_pay_info(t1);
  assert j->>'link' = 'https://pay.bank/x' and j->>'name' = 'Иванов И.' and (j->>'owe')::numeric = 0 and j->>'claim' is null, 'реквизиты: ' || j::text;
  assert public.cargo_pay_info(repeat('0', 32)) is null and public.cargo_pay_info('x') is null, 'чужая ссылка';

  -- оплата до выдачи
  perform public.cargo_expect(w1, '[{"track":"AA00001","client":"OSH-101","weight":"3"}]');
  p1 := (public.cargo_scan(w1, 'arrive', 'AA00001', pt)#>>'{parcel,id}')::uuid;
  assert (public.cargo_pay_info(t1)->>'owe')::numeric = 300, 'к оплате — посылка на выдаче';
  assert pg_temp.err(format('select public.cargo_pay_claim(%L, -5)', t1)) = 'bad_payment' and pg_temp.err(format('select public.cargo_pay_claim(%L, ''NaN'')', t1)) = 'bad_payment', 'плохая сумма';
  perform public.cargo_pay_claim(t1, 250, 'А.');
  j := public.cargo_pay_claim(t1, 300, '  Айбек   Т. ');
  assert j#>>'{claim,status}' = 'new' and (j#>>'{claim,amount}')::numeric = 300 and (select count(*) from public.cargo_payments) = 1, 'повтор правит ту же заявку';
  j := public.cargo_home(w1)->'pays';
  assert jsonb_array_length(j) = 1 and j#>>'{0,sender}' = 'Айбек Т.' and j#>>'{0,code}' = 'OSH-101', 'карго видит заявку';
  assert public._cargo_debt(c1) = 0, 'слова клиента долг не меняют';
  x := (j#>>'{0,id}')::uuid;
  perform pg_temp.as_user(O2);
  assert pg_temp.err(format('select public.cargo_pay_decide(%L, %L, true)', w2, x)) = 'not_found' and pg_temp.err(format('select public.cargo_pay_decide(%L, %L, true)', w1, x)) = 'forbidden', 'чужое карго не подтверждает';
  perform pg_temp.as_user(E);
  j := public.cargo_pay_decide(w1, x, true, 280);
  assert (j->>'debt')::numeric = -280 and (select by_user = E and status = 'ok' and amount = 280 from public.cargo_payments where id = x), 'пришло меньше — записали сколько пришло';
  assert pg_temp.err(format('select public.cargo_pay_decide(%L, %L, true)', w1, x)) = 'pay_done' and public._cargo_debt(c1) = -280, 'дважды не зачисляется';
  assert (public.cargo_pay_info(t1)->>'owe')::numeric = 20 and (public.cargo_client_page(t1)->>'debt')::numeric = -280, 'осталось доплатить 20';
  perform public.cargo_issue(w1, array[p1], 20, 'cash');
  assert public._cargo_debt(c1) = 0 and (public.cargo_pay_info(t1)->>'owe')::numeric = 0, 'после выдачи всё закрыто';
  raise notice '   ✓ оплата: заявка, подтверждение, предоплата при выдаче';

  -- «не пришли», отмена и чужая предоплата
  update public.cargo_payments set created_at = now() - interval '1 hour';
  perform public.cargo_pay_claim(t1, 500); x := (select id from public.cargo_payments where status = 'new');
  perform public.cargo_pay_decide(w1, x, false);
  assert public.cargo_pay_info(t1)#>>'{claim,status}' = 'no' and public._cargo_debt(c1) = 0, 'не пришли — долг прежний';
  perform public.cargo_pay_claim(t1, 500);
  j := public.cargo_pay_claim(t1, null);
  assert not exists (select 1 from public.cargo_payments where status = 'new') and jsonb_array_length(public.cargo_home(w1)->'pays') = 0, 'отменил';
  insert into public.cargo_issues (workspace_id, client_id, due, paid) values (w1, c1, 0, 100), (w1, c2, 70, 0);
  assert (public.cargo_home(w1)->>'debt')::numeric = 70, 'предоплата одного не прячет долг другого: ' || (public.cargo_home(w1)->>'debt');
  assert not has_table_privilege('authenticated', 'public.cargo_payments', 'select') and has_function_privilege('anon', 'public.cargo_pay_info(text)', 'execute')
     and not has_function_privilege('anon', 'public.cargo_pay_decide(uuid,uuid,boolean,numeric)', 'execute') and not has_function_privilege('anon', 'public.cargo_sticker(uuid,text[],boolean)', 'execute'), 'права';
  raise notice '   ✓ «не пришли», отмена, долги разных клиентов, права';
end $$;
