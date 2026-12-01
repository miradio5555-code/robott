-- =====================================================
-- ULA FACTORY — миграция 85: напоминания об оплате включены по умолчанию + срок оплаты ставится сам
--
-- ЗАЧЕМ. Автонапоминания клиентам (файл 58) были выключены, пока владелец не включит их сам, и срабатывали
-- только по заказам с вручную заданным сроком оплаты. На деле никто не включал и сроков не ставил — напоминания
-- не уходили вообще.
--
-- ЧТО МЕНЯЕТСЯ.
--   • Кабинеты, где владелец НЕ трогал настройки напоминаний (строки в ws_reminder_settings нет), получают
--     включённые напоминания с прежними правилами (с 9 до 20, через 24 ч после срока, раз в 72 ч, не больше 3 на заказ).
--     Кабинеты, где владелец сам сохранил настройки (включил или выключил), НЕ меняются.
--   • Новый кабинет сразу получает включённые напоминания.
--   • Срок оплаты ставится сам: когда у заказа есть цена для клиента и он переходит в «Ожидает оплаты»
--     (или в этом статусе впервые получает цену), а срока ещё нет — срок = сейчас + 3 дня (auto_due_days в настройках
--     кабинета; 0 — не ставить). Байер по-прежнему меняет или убирает срок в заказе; убранный срок сам не возвращается.
--   • Сообщения по-прежнему уходят ТОЛЬКО клиентам, подключившим Telegram к заказу, и только пока есть долг.
--     Владелец выключает напоминания в Настройках → «Напоминания об оплате», как раньше.
--
-- Заказы, платежи, клиенты и аккаунты этот файл НЕ меняет: старым заказам срок не проставляется.
--
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: запущен файл 58, и ни один файл новее 85 ещё не запущен.
-- Как запустить: SQL Editor → вставить весь файл → Run (одной транзакцией; при ошибке откатывается целиком).
-- Можно запускать повторно.
-- =====================================================
begin;

-- ⛔ ЗАЩИТА
do $$
begin
  if to_regclass('public.schema_migrations') is null then
    raise exception 'СТОП: в базе нет schema_migrations — сначала запустите предыдущие файлы. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 85) then
    raise exception 'СТОП: файл 85 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
  if to_regclass('public.ws_reminder_settings') is null then
    raise exception 'СТОП: нет таблицы ws_reminder_settings — сначала запустите файл 58. Ничего не изменено.';
  end if;
end $$;


-- 1. Срок оплаты по умолчанию (дней) и «включено» по умолчанию
alter table public.ws_reminder_settings add column if not exists auto_due_days smallint not null default 3;
alter table public.ws_reminder_settings drop constraint if exists ws_reminder_settings_auto_due_chk;
alter table public.ws_reminder_settings add constraint ws_reminder_settings_auto_due_chk check (auto_due_days between 0 and 60);
alter table public.ws_reminder_settings alter column enabled set default true;


-- 2. Кабинеты без настроек — включить (кто настраивал сам, не трогаем)
insert into public.ws_reminder_settings (workspace_id, enabled)
select w.id, true from public.workspaces w
 where not exists (select 1 from public.ws_reminder_settings s where s.workspace_id = w.id)
on conflict (workspace_id) do nothing;


-- 3. Новый кабинет — сразу с включёнными напоминаниями
create or replace function public._ws_reminders_default()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.ws_reminder_settings (workspace_id, enabled) values (new.id, true)
  on conflict (workspace_id) do nothing;
  return new;
end;
$$;
revoke all on function public._ws_reminders_default() from public, anon, authenticated;
drop trigger if exists workspaces_reminders_default on public.workspaces;
create trigger workspaces_reminders_default after insert on public.workspaces
  for each row execute function public._ws_reminders_default();


-- 4. Срок оплаты ставится сам при переходе в «Ожидает оплаты» (с ценой для клиента)
create or replace function public._orders_auto_due()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_days int;
begin
  if new.payment_due_at is not null or new.status <> 'awaiting_payment' or new.client_price is null then
    return new;
  end if;
  -- только в момент перехода: статус стал «Ожидает оплаты» или в этом статусе впервые появилась цена.
  -- Если байер сам убрал срок у такого заказа — не возвращаем.
  if tg_op = 'UPDATE' and old.status = 'awaiting_payment' and old.client_price is not null then
    return new;
  end if;
  select s.auto_due_days into v_days
    from public.ws_reminder_settings s
   where s.workspace_id = new.workspace_id and s.enabled;
  if coalesce(v_days, 0) > 0 then
    new.payment_due_at := now() + make_interval(days => v_days);
  end if;
  return new;
end;
$$;
revoke all on function public._orders_auto_due() from public, anon, authenticated;
drop trigger if exists orders_auto_due on public.orders;
create trigger orders_auto_due before insert or update of status, client_price on public.orders
  for each row execute function public._orders_auto_due();


-- 5. Чтение настроек: без строки — включено; плюс срок по умолчанию
create or replace function public.reminder_settings_get(p_ws uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  s public.ws_reminder_settings;
  v_tz text;
begin
  if not public.is_member(p_ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into s from public.ws_reminder_settings where workspace_id = p_ws;
  select time_zone into v_tz from public.workspaces where id = p_ws;
  return jsonb_build_object('enabled', coalesce(s.enabled, true), 'send_from', coalesce(s.send_from, 9), 'send_to', coalesce(s.send_to, 20),
    'grace_hours', coalesce(s.grace_hours, 24), 'min_gap_hours', coalesce(s.min_gap_hours, 72), 'max_per_order', coalesce(s.max_per_order, 3),
    'max_per_day', coalesce(s.max_per_day, 50), 'auto_due_days', coalesce(s.auto_due_days, 3), 'time_zone', v_tz, 'updated_at', s.updated_at);
end;
$$;
revoke all on function public.reminder_settings_get(uuid) from public, anon, authenticated;
grant execute on function public.reminder_settings_get(uuid) to authenticated;


insert into public.schema_migrations (version, name) values (85, 'migration_85_reminders_default.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
