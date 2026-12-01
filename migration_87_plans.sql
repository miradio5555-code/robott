-- =====================================================
-- ULA FACTORY — миграция 87: тарифы «Бесплатный», Pro и VIP
--
-- ЗАЧЕМ. Платформа начинает зарабатывать. У каждого кабинета есть тариф:
--   • free — до 30 заказов в календарный месяц (по времени Бишкека), без помощников, без WhatsApp-бота;
--   • pro  — заказы без лимита, WhatsApp, отчёты и аналитика, витрина, 1 помощник;
--   • vip  — всё из Pro и команда без ограничений.
-- Цены и лимиты лежат в таблице platform_plans: их меняют там, сайт переделывать не нужно.
--
-- ЧТО ПРОВЕРЯЕТ БАЗА (обойти из браузера нельзя):
--   • 31-й заказ за месяц на бесплатном тарифе не сохраняется: ошибка plan_limit.
--     Заявки клиентов (source = 'request': по ссылке, через WhatsApp-бота) принимаются всегда и
--     в лимит входят — клиент не должен получить отказ из-за тарифа байера.
--     Администратор в режиме правки кабинета и сервер (SQL Editor, функции) лимитом не ограничены.
--   • приглашение и возврат помощника сверх лимита тарифа: ошибка plan_team;
--   • новое подключение WhatsApp на бесплатном тарифе: ошибка plan_whatsapp
--     (уже подключённый номер продолжает работать).
--   • поменять тариф может только администратор (admin_set_plan) — байер свой тариф изменить не может.
-- То, что было до этого файла (помощники, подключённый WhatsApp), не отключается.
-- Отчёты, аналитику и витрину закрывает сайт (js/plans.js).
--
-- ОПЛАТА. Платёжного сервиса пока нет: после оплаты администратор включает тариф в карточке байера
-- (admin_set_plan). Тариф с датой «до» сам становится бесплатным после этой даты.
--
-- ФУНКЦИИ.
--   • _ws_plan(кабинет)            — действующий тариф с учётом даты окончания;
--   • _plan_month_orders(кабинет)  — заказов в этом месяце;
--   • my_plan(кабинет)             — для участника кабинета и администратора: тариф, «до», использовано,
--                                    лимиты и список всех тарифов с ценами;
--   • public_plans()               — тарифы и цены для всех (страница тарифов, главная);
--   • admin_set_plan(кабинет, тариф, до, заметка) — только администратор; пишет историю plan_history.
--
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: запущен файл 86. Одной транзакцией; повторный запуск безопасен.
-- Как запустить: SQL Editor → вставить весь файл → Run.
-- =====================================================
begin;

-- ⛔ ЗАЩИТА
do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 86) then
    raise exception 'СТОП: сначала запустите файл 86. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 87) then
    raise exception 'СТОП: файл 87 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
end $$;


-- 1. Тарифы и цены
create table if not exists public.platform_plans (
  code          text primary key check (code in ('free', 'pro', 'vip')),
  price_som     numeric(12,2) not null default 0 check (price_som >= 0),
  orders_month  integer check (orders_month is null or orders_month >= 0),   -- null = без лимита
  members       integer check (members is null or members >= 0),             -- помощников; null = без лимита
  whatsapp      boolean not null default false,
  sort          integer not null default 0,
  updated_at    timestamptz not null default now()
);
alter table public.platform_plans enable row level security;
revoke all on public.platform_plans from public, anon, authenticated;

-- цены не перезаписываются при повторном запуске: если их уже поменяли — остаются
insert into public.platform_plans (code, price_som, orders_month, members, whatsapp, sort) values
  ('free', 0,    30,   0,    false, 1),
  ('pro',  1490, null, 1,    true,  2),
  ('vip',  3990, null, null, true,  3)
on conflict (code) do nothing;


-- 2. Тариф кабинета
alter table public.workspaces add column if not exists plan       text not null default 'free';
alter table public.workspaces add column if not exists plan_until timestamptz;
alter table public.workspaces drop constraint if exists workspaces_plan_chk;
alter table public.workspaces add constraint workspaces_plan_chk check (plan in ('free', 'pro', 'vip'));

create table if not exists public.plan_history (
  id           bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  plan         text not null,
  plan_until   timestamptz,
  note         text check (note is null or char_length(note) <= 500),
  changed_by   uuid references auth.users(id) on delete set null,
  changed_at   timestamptz not null default now()
);
create index if not exists plan_history_ws_idx on public.plan_history(workspace_id, changed_at desc);
alter table public.plan_history enable row level security;
revoke all on public.plan_history from public, anon, authenticated;

-- Байер может менять свой кабинет (название, настройки), но не тариф.
-- auth.uid() пустой — это SQL Editor или сервер: им можно.
create or replace function public._ws_plan_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.plan := 'free';
    new.plan_until := null;
  elsif new.plan is distinct from old.plan or new.plan_until is distinct from old.plan_until then
    raise exception 'plan_forbidden' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public._ws_plan_guard() from public, anon, authenticated;
drop trigger if exists workspaces_plan_guard on public.workspaces;
create trigger workspaces_plan_guard before insert or update on public.workspaces
  for each row execute function public._ws_plan_guard();


-- 3. Действующий тариф и счётчик заказов
create or replace function public._ws_plan(p_ws uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select case when w.plan <> 'free' and (w.plan_until is null or w.plan_until > now()) then w.plan else 'free' end
      from public.workspaces w where w.id = p_ws
  ), 'free');
$$;
revoke all on function public._ws_plan(uuid) from public, anon, authenticated;

create or replace function public._plan_month_start()
returns timestamptz
language sql
stable
set search_path = public
as $$
  select date_trunc('month', now() at time zone 'Asia/Bishkek') at time zone 'Asia/Bishkek';
$$;
revoke all on function public._plan_month_start() from public, anon, authenticated;

-- volatile: при вставке нескольких строк одной командой (импорт) видит уже вставленные строки этой же команды
create or replace function public._plan_month_orders(p_ws uuid)
returns integer
language sql
volatile
security definer
set search_path = public
as $$
  select count(*)::int from public.orders
   where workspace_id = p_ws and created_at >= public._plan_month_start();
$$;
revoke all on function public._plan_month_orders(uuid) from public, anon, authenticated;

create or replace function public._plan_active_staff(p_ws uuid)
returns integer
language sql
volatile
security definer
set search_path = public
as $$
  select count(*)::int from public.workspace_members
   where workspace_id = p_ws and role = 'staff' and deactivated_at is null;
$$;
revoke all on function public._plan_active_staff(uuid) from public, anon, authenticated;


-- 4. Лимит заказов
create or replace function public._orders_plan_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_limit int;
begin
  if coalesce(new.source, 'manual') = 'request' or auth.uid() is null or public.is_admin() then return new; end if;
  select orders_month into v_limit from public.platform_plans where code = public._ws_plan(new.workspace_id);
  if v_limit is not null and public._plan_month_orders(new.workspace_id) >= v_limit then
    raise exception 'plan_limit' using errcode = 'P0001', hint = v_limit::text;
  end if;
  return new;
end;
$$;
revoke all on function public._orders_plan_limit() from public, anon, authenticated;
drop trigger if exists orders_plan_limit on public.orders;
create trigger orders_plan_limit before insert on public.orders
  for each row execute function public._orders_plan_limit();


-- 5. Лимит помощников: новое приглашение, вступление и возврат отключённого
create or replace function public._plan_members_check(p_ws uuid, p_pending int)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare v_limit int;
begin
  if auth.uid() is null or public.is_admin() then return; end if;
  select members into v_limit from public.platform_plans where code = public._ws_plan(p_ws);
  if v_limit is not null and public._plan_active_staff(p_ws) + p_pending >= v_limit then
    raise exception 'plan_team' using errcode = 'P0001', hint = v_limit::text;
  end if;
end;
$$;
revoke all on function public._plan_members_check(uuid, int) from public, anon, authenticated;

create or replace function public._invites_plan_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_open int;
begin
  -- открытые приглашения тоже занимают место, иначе можно раздать десять кодов сразу
  select count(*)::int into v_open from public.team_invites
   where workspace_id = new.workspace_id and used_at is null and expires_at > now();
  perform public._plan_members_check(new.workspace_id, v_open);
  return new;
end;
$$;
revoke all on function public._invites_plan_limit() from public, anon, authenticated;
drop trigger if exists team_invites_plan_limit on public.team_invites;
create trigger team_invites_plan_limit before insert on public.team_invites
  for each row execute function public._invites_plan_limit();

create or replace function public._members_plan_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role <> 'staff' or new.deactivated_at is not null then return new; end if;
  if tg_op = 'UPDATE' and old.deactivated_at is null and old.role = 'staff' then return new; end if;
  perform public._plan_members_check(new.workspace_id, 0);
  return new;
end;
$$;
revoke all on function public._members_plan_limit() from public, anon, authenticated;
drop trigger if exists workspace_members_plan_limit on public.workspace_members;
create trigger workspace_members_plan_limit before insert or update of role, deactivated_at on public.workspace_members
  for each row execute function public._members_plan_limit();


-- 6. WhatsApp: новое подключение — только на платном тарифе (подключённый номер не трогаем)
create or replace function public._wa_plan_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.request_seq is not distinct from old.request_seq or new.action = 'disconnect'
     or old.state = 'connected' or public.is_admin() then
    return new;
  end if;
  if not coalesce((select whatsapp from public.platform_plans where code = public._ws_plan(new.workspace_id)), false) then
    raise exception 'plan_whatsapp' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public._wa_plan_limit() from public, anon, authenticated;
do $$
begin
  if to_regclass('public.wa_pairing') is not null then
    execute 'drop trigger if exists wa_pairing_plan_limit on public.wa_pairing';
    execute 'create trigger wa_pairing_plan_limit before update on public.wa_pairing
               for each row execute function public._wa_plan_limit()';
  end if;
end $$;


-- 7. Для сайта
create or replace function public.public_plans()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'code', code, 'price', price_som, 'orders_month', orders_month,
           'members', members, 'whatsapp', whatsapp) order by sort), '[]'::jsonb)
    from public.platform_plans;
$$;
revoke all on function public.public_plans() from public, anon, authenticated;
grant execute on function public.public_plans() to anon, authenticated;

create or replace function public.my_plan(p_ws uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare w public.workspaces; v_plan text; p public.platform_plans;
begin
  if not (public.is_member(p_ws) or public.is_owner(p_ws) or public.is_admin()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into w from public.workspaces where id = p_ws;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  v_plan := public._ws_plan(p_ws);
  select * into p from public.platform_plans where code = v_plan;
  return jsonb_build_object(
    'plan', v_plan,
    'set_plan', w.plan,                                         -- что включено (может уже закончиться)
    'until', case when v_plan <> 'free' then w.plan_until end,
    'expired', w.plan <> 'free' and v_plan = 'free',
    'used', public._plan_month_orders(p_ws),
    'limit', p.orders_month,
    'members', public._plan_active_staff(p_ws),
    'members_limit', p.members,
    'whatsapp', p.whatsapp,
    'month_start', public._plan_month_start(),
    'plans', public.public_plans()
  );
end;
$$;
revoke all on function public.my_plan(uuid) from public, anon, authenticated;
grant execute on function public.my_plan(uuid) to authenticated;

create or replace function public.admin_set_plan(p_ws uuid, p_plan text, p_until date default null, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_until timestamptz;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_plan not in ('free', 'pro', 'vip') then raise exception 'invalid_plan' using errcode = '22023'; end if;
  if p_plan <> 'free' and p_until is not null and p_until < (now() at time zone 'Asia/Bishkek')::date then
    raise exception 'invalid_until' using errcode = '22023';
  end if;
  -- «до 31 января» — включительно, до конца дня по Бишкеку
  v_until := case when p_plan = 'free' or p_until is null then null
                  else (p_until + 1)::timestamp at time zone 'Asia/Bishkek' end;
  update public.workspaces set plan = p_plan, plan_until = v_until where id = p_ws;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  insert into public.plan_history (workspace_id, plan, plan_until, note, changed_by)
  values (p_ws, p_plan, v_until, nullif(left(trim(coalesce(p_note, '')), 500), ''), auth.uid());
  return public.my_plan(p_ws);
end;
$$;
revoke all on function public.admin_set_plan(uuid, text, date, text) from public, anon, authenticated;
grant execute on function public.admin_set_plan(uuid, text, date, text) to authenticated;

create or replace function public.admin_plan_history(p_ws uuid)
returns table (plan text, plan_until timestamptz, note text, changed_by_name text, changed_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
    select h.plan, h.plan_until, h.note, p.full_name, h.changed_at
      from public.plan_history h
      left join public.profiles p on p.user_id = h.changed_by
     where h.workspace_id = p_ws
     order by h.changed_at desc
     limit 20;
end;
$$;
revoke all on function public.admin_plan_history(uuid) from public, anon, authenticated;
grant execute on function public.admin_plan_history(uuid) to authenticated;


insert into public.schema_migrations (version, name) values (87, 'migration_87_plans.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
