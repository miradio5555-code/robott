#!/usr/bin/env bash
# =====================================================
# ПРОВЕРКА ФАЙЛА 89 (инструменты Pro и VIP) на временной базе.
#
#   bash tests/pro_tools_test.sh        (входит в bash tests/run_db_tests.sh)
#
# Поднимает пустой Postgres в Docker, применяет файлы 0–89 и проверяет: на бесплатном — plan_whatsapp;
# на Pro без включённой отправки — whatsapp_not_enabled; с включённой — сообщение в очереди бота,
# диалог создан, заказы привязаны, в конце строка STOP; второй раз за день — already_reminded;
# чужой заказ и чужой кабинет — access_denied; исключённый номер и отписавшийся клиент — отказ;
# wa_reminders показывает дату последнего напоминания только участникам кабинета;
# быстрые ответы сохраняет только владелец, с проверкой длины и количества.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="ula-pro-tools-$$"
IMAGE="${PG_IMAGE:-postgres:16-alpine}"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=test "$IMAGE" >/dev/null
for _ in $(seq 1 30); do docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
sleep 1
q() { docker exec -i "$NAME" psql -U postgres -q -v ON_ERROR_STOP=1 "$@"; }

q < tests/supabase_stub.sql >/dev/null
q < supabase_schema.sql >/dev/null 2>&1
echo "insert into public.admins (user_id) values ('00000000-0000-0000-0000-00000000000a') on conflict do nothing;" | q >/dev/null
for f in $(ls migration_*.sql | sort -V | awk -F_ '{ if ($2+0 <= 89) print }'); do q < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; exit 1; }; done
q < migration_89_pro_tools.sql >/dev/null 2>&1 || { echo "❌ Файл 89 нельзя запустить повторно"; exit 1; }

q 2>&1 <<'SQL' | sed -e 's/^NOTICE:  //'
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'b1@test'), ('00000000-0000-0000-0000-0000000000d9', 'x@test')
on conflict do nothing;
insert into public.profiles (user_id, role, full_name) values
  ('00000000-0000-0000-0000-0000000000d1', 'buyer', 'B1'), ('00000000-0000-0000-0000-0000000000d9', 'buyer', 'X')
on conflict (user_id) do update set role = excluded.role, is_active = true;
insert into public.workspaces (id, name, owner_id) values
  ('00000000-0000-0000-0000-00000000d001', 'B1', '00000000-0000-0000-0000-0000000000d1'),
  ('00000000-0000-0000-0000-00000000d009', 'X',  '00000000-0000-0000-0000-0000000000d9');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-0000000000d1', 'owner'),
  ('00000000-0000-0000-0000-00000000d009', '00000000-0000-0000-0000-0000000000d9', 'owner');
insert into public.orders (id, workspace_id, client_name, client_phone, product_ru) values
  ('00000000-0000-0000-0000-0000000d0a01', '00000000-0000-0000-0000-00000000d001', 'Айбек', '+996 700 111 222', 'Кроссовки'),
  ('00000000-0000-0000-0000-0000000d0a02', '00000000-0000-0000-0000-00000000d001', 'Айбек', '+996 700 111 222', 'Куртки'),
  ('00000000-0000-0000-0000-0000000d0a09', '00000000-0000-0000-0000-00000000d009', 'Чужой', '+996 555 000 111', 'Т');

do $$ declare ok boolean; m uuid; n int; ws uuid := '00000000-0000-0000-0000-00000000d001';
  o1 uuid := '00000000-0000-0000-0000-0000000d0a01'; o2 uuid := '00000000-0000-0000-0000-0000000d0a02'; ox uuid := '00000000-0000-0000-0000-0000000d0a09';
begin
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000d1', false);

  ok := false;
  begin perform public.wa_remind(ws, '996700111222', 'Айбек', 'Напоминаю об оплате', array[o1]);
  exception when others then ok := sqlerrm = 'plan_whatsapp'; end;
  assert ok, 'бесплатный тариф — plan_whatsapp';

  perform set_config('request.uid', '00000000-0000-0000-0000-00000000000a', false);   -- админ включает Pro
  perform public.admin_set_plan(ws, 'pro', null, 'тест');
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000d1', false);
  ok := false;
  begin perform public.wa_remind(ws, '996700111222', 'Айбек', 'Напоминаю об оплате', array[o1]);
  exception when others then ok := sqlerrm = 'whatsapp_not_enabled'; end;
  assert ok, 'Pro без включённой отправки — whatsapp_not_enabled';
  raise notice '   ✓ бесплатный тариф — отказ plan_whatsapp; без включённого WhatsApp — отказ';

  insert into public.wa_settings (workspace_id, enabled) values (ws, true)
  on conflict (workspace_id) do update set enabled = true;
  m := public.wa_remind(ws, '+996 (700) 111-222', 'Айбек', 'Напоминаю об оплате: 12 400 сом', array[o1, o2]);
  assert m is not null, 'сообщение создано';
  assert (select direction = 'out' and kind = 'payment' and state = 'queued' and body like '%STOP / СТОП%' and created_by = '00000000-0000-0000-0000-0000000000d1'
            from public.wa_messages where id = m), 'в очереди бота, с STOP, автор — байер';
  assert (select count(*) from public.wa_threads where workspace_id = ws and phone = '996700111222') = 1, 'диалог создан по номеру';
  assert (select count(*) from public.wa_thread_orders o join public.wa_threads t on t.id = o.thread_id where t.phone = '996700111222') = 2, 'два заказа привязаны';
  raise notice '   ✓ Pro: напоминание в очереди бота, диалог создан, заказы привязаны, строка STOP в конце';

  ok := false;
  begin perform public.wa_remind(ws, '996700111222', 'Айбек', 'Ещё раз', array[o1]);
  exception when others then ok := sqlerrm = 'already_reminded'; end;
  assert ok, 'второй раз за день — already_reminded';

  ok := false;
  begin perform public.wa_remind(ws, '996700111222', 'Айбек', 'Т', array[ox]);
  exception when others then ok := sqlerrm = 'access_denied'; end;
  assert ok, 'чужой заказ — access_denied';

  ok := false;
  begin perform public.wa_remind('00000000-0000-0000-0000-00000000d009', '996555000111', 'Ч', 'Т', array[ox]);
  exception when others then ok := sqlerrm = 'access_denied'; end;
  assert ok, 'чужой кабинет — access_denied';

  update public.wa_settings set excluded_numbers = array['996777000000'] where workspace_id = ws;
  ok := false;
  begin perform public.wa_remind(ws, '996777000000', 'Искл', 'Т', '{}');
  exception when others then ok := sqlerrm = 'contact_excluded'; end;
  assert ok, 'исключённый номер — отказ';

  insert into public.wa_threads (workspace_id, phone, display_name, opted_out) values (ws, '996777111111', 'Отписался', true);
  ok := false;
  begin perform public.wa_remind(ws, '996777111111', 'Отписался', 'Т', '{}');
  exception when others then ok := sqlerrm = 'contact_opted_out'; end;
  assert ok, 'клиент отключил сообщения — отказ';

  ok := false;
  begin perform public.wa_remind(ws, '12', 'К', 'Т', '{}');
  exception when others then ok := sqlerrm = 'invalid_phone'; end;
  assert ok, 'неверный номер — отказ';
  raise notice '   ✓ раз в сутки на номер; чужие заказы и кабинет, исключённый и отписавшийся номер, плохой номер — отказ';

  select count(*) into n from public.wa_reminders(ws) where phone = '996700111222' and last_at > now() - interval '1 minute';
  assert n = 1, 'wa_reminders видит сегодняшнее напоминание';
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000d9', false);
  ok := false;
  begin perform * from public.wa_reminders(ws);
  exception when others then ok := sqlerrm = 'access_denied'; end;
  assert ok, 'чужой не видит журнал напоминаний';
  assert not has_function_privilege('anon', 'public.wa_remind(uuid,text,text,text,uuid[])', 'execute'), 'гостю нельзя';
  raise notice '   ✓ журнал напоминаний: свой кабинет видит, чужой — нет; гостю функции закрыты';

  -- быстрые ответы: чужой не может, владелец сохраняет, плохие данные — отказ, null — сброс
  ok := false;
  begin perform public.wa_quick_replies_save(ws, '["Привет"]'::jsonb);
  exception when others then ok := sqlerrm = 'access_denied'; end;
  assert ok, 'чужой не меняет быстрые ответы';
  perform set_config('request.uid', '00000000-0000-0000-0000-0000000000d1', false);
  perform public.wa_quick_replies_save(ws, '["  Здравствуйте, {name}!  ", "Сумма {total}"]'::jsonb);
  assert (select quick_replies from public.wa_settings where workspace_id = ws) = '["Здравствуйте, {name}!", "Сумма {total}"]'::jsonb, 'сохранено и обрезаны пробелы';
  ok := false;
  begin perform public.wa_quick_replies_save(ws, '[""]'::jsonb);
  exception when others then ok := sqlerrm = 'invalid_quick_replies'; end;
  assert ok, 'пустой ответ — отказ';
  ok := false;
  begin perform public.wa_quick_replies_save(ws, (select jsonb_agg('x'::text) from generate_series(1, 31)));
  exception when others then ok := sqlerrm = 'invalid_quick_replies'; end;
  assert ok, 'больше 30 — отказ';
  perform public.wa_quick_replies_save(ws, null);
  assert (select quick_replies is null from public.wa_settings where workspace_id = ws), 'сброс к готовым ответам';
  raise notice '   ✓ быстрые ответы: сохраняет только владелец, проверка длины и количества, сброс';

  -- VIP в поддержке: админ видит тариф каждого, кто писал; байеру функция закрыта
  insert into public.support_messages (user_id, body, from_admin) values ('00000000-0000-0000-0000-0000000000d1', 'Помогите', false);
  ok := false;
  begin perform * from public.admin_support_plans();
  exception when others then ok := sqlerrm = 'forbidden'; end;
  assert ok, 'байеру admin_support_plans закрыта';
  perform set_config('request.uid', '00000000-0000-0000-0000-00000000000a', false);
  assert (select plan from public.admin_support_plans() where user_id = '00000000-0000-0000-0000-0000000000d1') = 'pro', 'админ видит тариф Pro';
  raise notice '   ✓ поддержка: админ видит тариф каждого, кто писал; байеру — нельзя';
end $$;
SQL
echo "✅ Файл 89: инструменты Pro и VIP — проверки пройдены"
