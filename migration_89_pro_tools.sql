-- =====================================================
-- ULA FACTORY — миграция 89: инструменты Pro и VIP (напоминание о долге ботом, быстрые ответы, VIP в поддержке)
--
-- ЗАЧЕМ. В «Долгах» байер нажимает «Отправить через бота» (или «Напомнить всем просроченным»),
-- и напоминание уходит клиенту с подключённого номера WhatsApp само, без копирования текста.
-- Это главная польза Pro: долги собираются быстрее.
--
-- ЧТО ДОБАВЛЯЕТСЯ
--   • wa_remind(кабинет, телефон, имя, текст, заказы[]) — ставит сообщение в очередь бота:
--       – только участник кабинета; только на тарифе с WhatsApp (иначе plan_whatsapp);
--       – отправка WhatsApp включена; номер не в «исключённых» и клиент не отключил сообщения;
--       – заказы — из этого кабинета; диалог с клиентом создаётся, если его ещё нет;
--       – одному номеру не чаще раза в сутки (already_reminded), не больше 30 в минуту от человека;
--       – в конце текста строка «STOP / СТОП — отключить уведомления», как у остальных авто-сообщений.
--   • wa_reminders(кабинет) — когда каждому номеру последний раз напоминали (за 90 дней),
--     чтобы вся команда видела «Напоминали: сегодня» на любом устройстве.
--   • быстрые ответы в чате: wa_settings.quick_replies (список строк, общий для команды) и
--     wa_quick_replies_save(кабинет, список) — меняет только владелец; до 30 ответов, каждый до 1000 знаков.
--     Пусто — сайт показывает готовые ответы по умолчанию.
--   • admin_support_plans() — тариф каждого, кто писал в поддержку: у админа обращения VIP идут первыми
--     с пометкой «VIP» (обещание тарифа «Поддержка в первую очередь»). Только для администратора.
--
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: запущены файлы 52–55 (WhatsApp) и 87 (тарифы). Одной транзакцией,
-- повторный запуск безопасен. Как запустить: SQL Editor → вставить весь файл → Run.
-- =====================================================
begin;

-- ⛔ ЗАЩИТА
do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 88) then
    raise exception 'СТОП: сначала запустите файл 88. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 89) then
    raise exception 'СТОП: файл 89 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
  if to_regclass('public.wa_messages') is null or to_regclass('public.wa_settings') is null then
    raise exception 'СТОП: в базе нет WhatsApp (файлы 52–55). Ничего не изменено.';
  end if;
end $$;


-- 1. Напоминание о долге через бота
create or replace function public.wa_remind(p_workspace uuid, p_phone text, p_name text, p_body text, p_orders uuid[])
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.wa_settings;
  t public.wa_threads;
  ph text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_orders uuid[] := coalesce(p_orders, '{}'::uuid[]);
  v_day date := (now() at time zone 'Asia/Bishkek')::date;
  m uuid;
begin
  if p_workspace is null or not public.is_member(p_workspace) then
    raise exception 'access_denied' using errcode = '42501';
  end if;
  if not coalesce((select whatsapp from public.platform_plans where code = public._ws_plan(p_workspace)), false) then
    raise exception 'plan_whatsapp' using errcode = 'P0001';
  end if;
  select * into s from public.wa_settings where workspace_id = p_workspace and enabled;
  if s.workspace_id is null then raise exception 'whatsapp_not_enabled'; end if;
  if ph !~ '^[0-9]{9,15}$' then raise exception 'invalid_phone'; end if;
  if ph = any(coalesce(s.excluded_numbers, '{}'::text[])) then raise exception 'contact_excluded'; end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 2000 then raise exception 'invalid_message'; end if;
  if cardinality(v_orders) > 50
     or (select count(*) from public.orders where id = any(v_orders) and workspace_id = p_workspace) <> cardinality(v_orders) then
    raise exception 'access_denied' using errcode = '42501';
  end if;
  if (select count(*) from public.wa_messages
       where workspace_id = p_workspace and created_by = auth.uid() and dedupe_key like 'remind:%'
         and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'rate_limit';
  end if;

  insert into public.wa_threads (workspace_id, phone, display_name)
  values (p_workspace, ph, left(coalesce(nullif(btrim(p_name), ''), ''), 120))
  on conflict (workspace_id, phone) do nothing;
  select * into t from public.wa_threads where workspace_id = p_workspace and phone = ph;
  if t.opted_out then raise exception 'contact_opted_out'; end if;

  insert into public.wa_messages (thread_id, workspace_id, direction, kind, body, created_by, dedupe_key)
  values (t.id, p_workspace, 'out', 'payment',
          left(btrim(p_body) || E'\n\nSTOP / СТОП — отключить уведомления', 4000),
          auth.uid(), 'remind:' || ph || ':' || v_day)
  on conflict (workspace_id, dedupe_key) do nothing
  returning id into m;
  if m is null then raise exception 'already_reminded'; end if;

  insert into public.wa_thread_orders (thread_id, order_id)
  select t.id, o from unnest(v_orders) o
  on conflict do nothing;
  update public.wa_threads set last_message_at = now() where id = t.id;
  return m;
end;
$$;
revoke all on function public.wa_remind(uuid, text, text, text, uuid[]) from public, anon, authenticated;
grant execute on function public.wa_remind(uuid, text, text, text, uuid[]) to authenticated;


-- 2. Когда последний раз напоминали каждому номеру (для «Напоминали: сегодня» у всей команды)
create or replace function public.wa_reminders(p_workspace uuid)
returns table (phone text, last_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_workspace is null or not public.is_member(p_workspace) then
    raise exception 'access_denied' using errcode = '42501';
  end if;
  return query
    select t.phone, max(m.created_at)
      from public.wa_messages m
      join public.wa_threads t on t.id = m.thread_id
     where m.workspace_id = p_workspace and m.dedupe_key like 'remind:%'
       and m.created_at > now() - interval '90 days'
       and m.state <> 'cancelled'
     group by t.phone;
end;
$$;
revoke all on function public.wa_reminders(uuid) from public, anon, authenticated;
grant execute on function public.wa_reminders(uuid) to authenticated;


-- 3. Быстрые ответы в чате (общие для команды кабинета)
alter table public.wa_settings add column if not exists quick_replies jsonb;
alter table public.wa_settings drop constraint if exists wa_settings_quick_replies_chk;
alter table public.wa_settings add constraint wa_settings_quick_replies_chk
  check (quick_replies is null or (jsonb_typeof(quick_replies) = 'array' and jsonb_array_length(quick_replies) <= 30));

create or replace function public.wa_quick_replies_save(p_workspace uuid, p_items jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v jsonb;
begin
  if p_workspace is null or not public.is_owner(p_workspace) then
    raise exception 'access_denied' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) = 'null' then
    v := null;
  else
    if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 30
       or exists (select 1 from jsonb_array_elements(p_items) e
                   where jsonb_typeof(e) <> 'string' or char_length(btrim(e #>> '{}')) not between 1 and 1000) then
      raise exception 'invalid_quick_replies';
    end if;
    select coalesce(jsonb_agg(btrim(e #>> '{}')), '[]'::jsonb) into v from jsonb_array_elements(p_items) e;
  end if;
  insert into public.wa_settings (workspace_id, quick_replies) values (p_workspace, v)
  on conflict (workspace_id) do update set quick_replies = excluded.quick_replies;
end;
$$;
revoke all on function public.wa_quick_replies_save(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.wa_quick_replies_save(uuid, jsonb) to authenticated;


-- 4. VIP в поддержке: тариф кабинета каждого, кто писал (для сортировки и пометки у админа)
create or replace function public.admin_support_plans()
returns table (user_id uuid, plan text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
    select u.user_id,
           -- лучший действующий тариф среди кабинетов байера (VIP > Pro > Бесплатный)
           coalesce((select x.p from (select public._ws_plan(w.id) as p from public.workspaces w where w.owner_id = u.user_id) x
                      order by case x.p when 'vip' then 3 when 'pro' then 2 else 1 end desc limit 1), 'free')
      from (select distinct m.user_id from public.support_messages m) u;
end;
$$;
revoke all on function public.admin_support_plans() from public, anon, authenticated;
grant execute on function public.admin_support_plans() to authenticated;


insert into public.schema_migrations (version, name) values (89, 'migration_89_pro_tools.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
