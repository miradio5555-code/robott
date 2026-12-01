-- =====================================================
-- ULA FACTORY — миграция 84: утренняя сводка байеру в Telegram
--
-- ЗАЧЕМ. Чтобы узнать, что делать сегодня, байер открывает сайт и смотрит «Сегодня» и «Долги». Теперь каждое утро
-- бот сам пишет ему одно сообщение: новые заявки, просроченные оплаты, сроки доставки, застрявшие заказы и общий долг.
--
-- КАК УСТРОЕНО.
--   • Сводка уходит в тот же Telegram, который байер уже подключил к кабинету (Настройки → Telegram, файл 20).
--     Отдельно подключать ничего не нужно. Не подключён Telegram — сводки нет.
--   • Время: с 9:00 по часовому поясу кабинета (workspaces.time_zone, файл 58), один раз в день.
--     Если в 9:00 отправка не прошла, бот пробует ещё до 21:00 (не больше 3 раз), потом ждёт следующего дня.
--   • Если сегодня делать нечего (нет ни одной строки), сообщение НЕ отправляется — без лишнего шума.
--   • Отправляет обработчик уведомлений order-notify-worker, который уже запускается раз в минуту.
--     Новое расписание НЕ нужно.
--   • Владелец кабинета выключает и включает сводку в Настройках рядом с Telegram (tg_digest_set). По умолчанию включена.
--   • Бот заблокирован (Telegram ответил 403/400) — сводка выключается сама, чтобы не стучаться каждый день.
--
-- Заказы, клиенты, платежи и аккаунты этот файл НЕ меняет: только добавляет 3 столбца в ws_telegram и функции.
--
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: запущены файлы 20 и 58, и ни один файл новее 84 ещё не запущен.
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
  if exists (select 1 from public.schema_migrations where version > 84) then
    raise exception 'СТОП: файл 84 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
  if to_regclass('public.ws_telegram') is null then
    raise exception 'СТОП: нет таблицы ws_telegram — сначала запустите файл 20. Ничего не изменено.';
  end if;
  if to_regclass('public.order_tasks') is null then
    raise exception 'СТОП: нет таблицы order_tasks — сначала запустите файл 58. Ничего не изменено.';
  end if;
end $$;


-- 1. Настройки сводки (рядом с подключением Telegram кабинета)
alter table public.ws_telegram add column if not exists digest_on    boolean  not null default true;
alter table public.ws_telegram add column if not exists digest_last  date;                 -- за какой день (по времени кабинета) сводка уже взята
alter table public.ws_telegram add column if not exists digest_tries smallint not null default 0;


-- 2. Владелец: подключено ли + включена ли сводка (прежние поля не меняются, добавлено digest)
create or replace function public.tg_status(p_ws uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r public.ws_telegram;
begin
  if not public.is_owner(p_ws) then raise exception 'forbidden'; end if;
  select * into r from public.ws_telegram where workspace_id = p_ws;
  return jsonb_build_object('connected', r.chat_id is not null, 'name', r.chat_name, 'digest', coalesce(r.digest_on, true));
end;
$$;
revoke all on function public.tg_status(uuid) from public, anon;
grant execute on function public.tg_status(uuid) to authenticated;


-- 3. Владелец: включить / выключить сводку
create or replace function public.tg_digest_set(p_ws uuid, p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_owner(p_ws) then raise exception 'forbidden'; end if;
  insert into public.ws_telegram (workspace_id, digest_on) values (p_ws, coalesce(p_on, true))
  on conflict (workspace_id) do update set digest_on = excluded.digest_on, digest_tries = 0;
  return coalesce(p_on, true);
end;
$$;
revoke all on function public.tg_digest_set(uuid, boolean) from public, anon;
grant execute on function public.tg_digest_set(uuid, boolean) to authenticated;


-- 4. Содержимое сводки по кабинету (только для обработчика; сайт её не зовёт)
create or replace function public._ws_digest(p_ws uuid, p_now timestamptz default now())
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with o as (
    select o.* from public.orders o where o.workspace_id = p_ws
  ),
  tasks as (
    select t.kind, count(*)::int as n,
           (array_agg(x.order_number || ' ' || coalesce(nullif(x.client_name, ''), '—') order by x.created_at))[1:3] as top
      from public.order_tasks t
      join o x on x.id = t.order_id
     where t.status = 'open' and (t.snoozed_until is null or t.snoozed_until <= p_now)
       and x.status not in ('delivered', 'cancelled')
     group by t.kind
  ),
  req as (
    select count(*)::int as n,
           (array_agg(coalesce(nullif(client_name, ''), '—') order by created_at))[1:3] as top
      from o where source = 'request' and status = 'new'
  ),
  stuck as (
    select count(*)::int as n,
           (array_agg(order_number || ' ' || coalesce(nullif(client_name, ''), '—') || ' · ' || days || ' дн.' order by days desc))[1:3] as top
      from (select x.order_number, x.client_name,
                   floor(extract(epoch from p_now - greatest(x.created_at,
                     coalesce((select max(h.created_at) from public.order_status_history h
                                where h.order_id = x.id and coalesce(h.event_type, 'status') = 'status'), x.created_at))) / 86400)::int as days
              from o x where x.status not in ('delivered', 'cancelled')) s
     where days >= 14
  ),
  debt as (
    select coalesce(jsonb_object_agg(cur, amt), '{}'::jsonb) as by_cur, coalesce(sum(cnt), 0)::int as n
      from (select coalesce(client_currency, 'KGS') as cur, round(sum(balance_som))::bigint as amt, count(distinct coalesce(client_id::text, client_name)) as cnt
              from o where status <> 'cancelled' and client_price is not null and balance_som > 0.5
             group by 1) d
  )
  select jsonb_build_object(
    'requests',         (select jsonb_build_object('n', n, 'top', coalesce(to_jsonb(top), '[]'::jsonb)) from req),
    'payment_overdue',  coalesce((select jsonb_build_object('n', n, 'top', to_jsonb(top)) from tasks where kind = 'payment_overdue'),  '{"n":0,"top":[]}'::jsonb),
    'delivery_overdue', coalesce((select jsonb_build_object('n', n, 'top', to_jsonb(top)) from tasks where kind = 'delivery_overdue'), '{"n":0,"top":[]}'::jsonb),
    'delivery_soon',    coalesce((select jsonb_build_object('n', n, 'top', to_jsonb(top)) from tasks where kind = 'delivery_soon'),    '{"n":0,"top":[]}'::jsonb),
    'missing_data',     coalesce((select jsonb_build_object('n', n, 'top', to_jsonb(top)) from tasks where kind = 'missing_data'),     '{"n":0,"top":[]}'::jsonb),
    'stuck',            (select jsonb_build_object('n', n, 'top', coalesce(to_jsonb(top), '[]'::jsonb)) from stuck),
    'debt',             (select jsonb_build_object('n', n, 'by_cur', by_cur) from debt),
    'open_orders',      (select count(*)::int from o where status not in ('delivered', 'cancelled'))
  );
$$;
revoke all on function public._ws_digest(uuid, timestamptz) from public, anon, authenticated;


-- 5. Обработчик: взять кабинеты, которым пора отправить сводку (каждый кабинет — один раз в день)
create or replace function public.digest_claim(p_limit int default 20, p_now timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  r record;
  v_out jsonb := '[]'::jsonb;
begin
  for r in
    select t.workspace_id, t.chat_id, w.name, (v_now at time zone coalesce(w.time_zone, 'Asia/Bishkek')) as local_ts
      from public.ws_telegram t
      join public.workspaces w on w.id = t.workspace_id
     where t.chat_id is not null and t.digest_on
       and extract(hour from v_now at time zone coalesce(w.time_zone, 'Asia/Bishkek')) between 9 and 20
       and t.digest_last is distinct from (v_now at time zone coalesce(w.time_zone, 'Asia/Bishkek'))::date
     order by t.workspace_id
     limit greatest(1, least(coalesce(p_limit, 20), 100))
     for update of t skip locked
  loop
    -- отметка «взято» сразу: два обработчика одновременно не отправят сводку дважды
    update public.ws_telegram set digest_last = r.local_ts::date where workspace_id = r.workspace_id;
    v_out := v_out || jsonb_build_object(
      'ws_id', r.workspace_id, 'chat_id', r.chat_id, 'ws_name', r.name,
      'date', to_char(r.local_ts, 'DD.MM'), 'data', public._ws_digest(r.workspace_id, v_now));
  end loop;
  return v_out;
end;
$$;
revoke all on function public.digest_claim(int, timestamptz) from public, anon, authenticated;
grant execute on function public.digest_claim(int, timestamptz) to service_role;


-- 6. Обработчик: итог отправки. sent / empty — готово на сегодня; retry — ещё раз (не больше 3 за день);
--    failed — бот заблокирован или чата нет: сводка выключается.
create or replace function public.digest_finish(p_ws uuid, p_result text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_result in ('sent', 'empty') then
    update public.ws_telegram set digest_tries = 0 where workspace_id = p_ws;
  elsif p_result = 'retry' then
    update public.ws_telegram
       set digest_tries = case when digest_tries + 1 < 3 then digest_tries + 1 else 0 end,   -- сдались до завтра: счёт заново
           digest_last  = case when digest_tries + 1 < 3 then digest_last - 1 else digest_last end
     where workspace_id = p_ws;
  elsif p_result = 'failed' then
    update public.ws_telegram set digest_on = false, digest_tries = 0 where workspace_id = p_ws;
  else
    raise exception 'bad_result' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.digest_finish(uuid, text) from public, anon, authenticated;
grant execute on function public.digest_finish(uuid, text) to service_role;


insert into public.schema_migrations (version, name) values (84, 'migration_84_buyer_digest.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
