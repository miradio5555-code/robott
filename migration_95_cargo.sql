-- =====================================================
-- ULA FACTORY — ФАЙЛ 95: ПРИЛОЖЕНИЕ ДЛЯ КАРГО (пункт выдачи, сканер штрих-кодов, ячейки, рейсы, сообщения клиентам)
--
-- КАК УСТРОЕНО.
--   • Карго — это тот же кабинет (workspaces), но kind = 'cargo'. Регистрация: в форме выбрано «Я карго»
--     (user_metadata.account_type = 'cargo') или cargo_open() для вошедшего через Google с пустым кабинетом.
--   • Посылка (cargo_parcels) — один трек-номер (штрих-код). Путь: expected → cn → transit → arrived → issued.
--   • Одно «пик» сканера = cargo_scan(): находит или заводит посылку, двигает её по пути, при приходе в пункт сам
--     назначает ячейку (все посылки одного клиента — в одной ячейке) и говорит, чья она.
--   • Клиент карго (cargo_clients) имеет код (ULA-101) и личную страницу ?k=<токен>: видит посылки, добавляет трек-номера,
--     показывает QR при выдаче, подключает Telegram.
--   • Байер подключает карго по коду (cargo_links). Тогда посылки с трек-номером из его заказов узнаются сами, и статус
--     заказа двигается вперёд (на складе → в пути → прибыл → выдан). Клиенту байера сообщает уже работающая очередь
--     уведомлений о статусах (файл 57). Карго видит только: имя кабинета байера, номер заказа, товар и имя клиента;
--     телефон, цены и прибыль — нет.
--   • Своим клиентам карго сообщает обработчик order-notify-worker (cargo_tell_claim / cargo_tell_finish): одно сообщение
--     «прибыло N посылок», а не по письму на каждый «пик». Кому нельзя в Telegram — список «Кому сообщить» (WhatsApp в одно нажатие).
--
-- БЕЗОПАСНОСТЬ. Все таблицы закрыты (RLS без правил); доступ только через функции ниже, каждая проверяет _cargo_can().
-- Страница клиента — по секретному токену. Существующие данные байеров файл не меняет.
--
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: запущен файл 94. Одна транзакция, можно запускать повторно.
-- =====================================================
begin;

do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 94) then
    raise exception 'СТОП: сначала запустите файл 94. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 95) then
    raise exception 'СТОП: файл 95 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
end $$;


-- 1. ТАБЛИЦЫ ---------------------------------------------------------------------------
alter table public.workspaces add column if not exists kind text not null default 'buyer';
alter table public.workspaces drop constraint if exists workspaces_kind_chk;
alter table public.workspaces add constraint workspaces_kind_chk check (kind in ('buyer', 'cargo'));

create table if not exists public.cargo_profiles (
  workspace_id  uuid primary key references public.workspaces(id) on delete cascade,
  code          text not null unique check (code ~ '^[A-Z0-9]{4,12}$'),     -- по нему подключаются байеры и клиенты
  prefix        text not null default 'ULA' check (prefix ~ '^[A-Z0-9]{2,6}$'),
  next_no       int  not null default 101,
  tariff        numeric(12,2) not null default 0 check (tariff >= 0),       -- цена за 1 кг
  currency      text not null default 'KGS' check (currency ~ '^[A-Z]{3}$'),
  free_days     int  not null default 7 check (free_days between 1 and 90), -- дольше — «залежалась»
  cn_address    text check (cn_address is null or char_length(cn_address) <= 500),  -- адрес склада в Китае; {code} — код клиента
  phone         text check (phone is null or char_length(phone) <= 30),
  tell_transit  boolean not null default true,
  self_signup   boolean not null default true,                               -- клиент может записаться сам по ссылке
  created_at    timestamptz not null default now()
);

create table if not exists public.cargo_points (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 80),
  city         text check (city is null or char_length(city) <= 80),
  address      text check (address is null or char_length(address) <= 200),
  hours        text check (hours is null or char_length(hours) <= 80),
  phone        text check (phone is null or char_length(phone) <= 30),
  cells        int not null default 40 check (cells between 1 and 500),
  is_active    boolean not null default true,
  created_at   timestamptz not null default now()
);
create index if not exists cargo_points_ws_idx on public.cargo_points (workspace_id, created_at);

create table if not exists public.cargo_clients (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  code            text not null check (char_length(code) between 2 and 24),
  name            text not null check (char_length(btrim(name)) between 1 and 120),
  phone           text check (phone is null or char_length(phone) <= 24),
  note            text check (note is null or char_length(note) <= 300),
  point_id        uuid references public.cargo_points(id) on delete set null,
  token           text not null unique default replace(gen_random_uuid()::text, '-', ''),
  buyer_ws        uuid references public.workspaces(id) on delete cascade,   -- клиент подключённого байера
  buyer_client_id uuid,
  self_joined     boolean not null default false,
  tell_tries      int not null default 0,
  tell_next       timestamptz,
  coming_at       timestamptz,   -- «Я иду»: во сколько клиент обещал быть
  created_at      timestamptz not null default now(),
  unique (workspace_id, code)
);
create unique index if not exists cargo_clients_phone_idx on public.cargo_clients (workspace_id, phone) where phone is not null and buyer_ws is null;
create unique index if not exists cargo_clients_buyer_idx on public.cargo_clients (workspace_id, buyer_ws, buyer_client_id) where buyer_ws is not null;

create table if not exists public.cargo_trips (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 80),
  status       text not null default 'open' check (status in ('open', 'sent', 'arrived')),
  point_id     uuid references public.cargo_points(id) on delete set null,
  eta          date,
  sent_at      timestamptz,
  arrived_at   timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists cargo_trips_ws_idx on public.cargo_trips (workspace_id, created_at desc);

create table if not exists public.cargo_issues (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_id    uuid not null references public.cargo_clients(id) on delete cascade,
  point_id     uuid references public.cargo_points(id) on delete set null,
  n            int not null default 0,
  weight       numeric(12,3) not null default 0,
  due          numeric(14,2) not null default 0 check (due >= 0),
  paid         numeric(14,2) not null default 0 check (paid >= 0),
  method       text not null default 'cash' check (method in ('cash', 'transfer', 'debt')),
  by_user      uuid,
  created_at   timestamptz not null default now()
);
create index if not exists cargo_issues_ws_idx on public.cargo_issues (workspace_id, created_at desc);
create index if not exists cargo_issues_client_idx on public.cargo_issues (client_id);

create table if not exists public.cargo_parcels (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  track        text not null check (track ~ '^[A-Z0-9-]{5,60}$'),
  status       text not null default 'expected' check (status in ('expected', 'cn', 'transit', 'arrived', 'issued')),
  client_id    uuid references public.cargo_clients(id) on delete set null,
  order_id     uuid references public.orders(id) on delete set null,
  point_id     uuid references public.cargo_points(id) on delete set null,
  trip_id      uuid references public.cargo_trips(id) on delete set null,
  issue_id     uuid references public.cargo_issues(id) on delete set null,
  shelf        int check (shelf is null or shelf between 1 and 500),
  weight       numeric(10,3) check (weight is null or weight between 0 and 5000),
  price        numeric(14,2) check (price is null or price >= 0),            -- пусто = вес × тариф
  title        text check (title is null or char_length(title) <= 160),
  claimed      boolean not null default false,                                -- клиент сам указал уже приехавшую ничью посылку
  cn_at        timestamptz,
  sent_at      timestamptz,
  arrived_at   timestamptz,
  issued_at    timestamptz,
  told_at      timestamptz,                                                   -- клиенту сообщили о прибытии
  sent_told_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (workspace_id, track)
);
create index if not exists cargo_parcels_status_idx on public.cargo_parcels (workspace_id, status, created_at desc);
create index if not exists cargo_parcels_client_idx on public.cargo_parcels (client_id, status);
create index if not exists cargo_parcels_trip_idx on public.cargo_parcels (trip_id) where trip_id is not null;
create index if not exists cargo_parcels_order_idx on public.cargo_parcels (order_id) where order_id is not null;
create index if not exists cargo_parcels_shelf_idx on public.cargo_parcels (point_id, shelf) where status = 'arrived';

create table if not exists public.cargo_events (
  id           bigserial primary key,
  parcel_id    uuid not null references public.cargo_parcels(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  from_status  text,
  to_status    text not null,
  by_user      uuid,
  created_at   timestamptz not null default now()
);
create index if not exists cargo_events_parcel_idx on public.cargo_events (parcel_id, id);
create index if not exists cargo_events_ws_idx on public.cargo_events (workspace_id, id desc);

create table if not exists public.cargo_links (
  buyer_ws   uuid not null references public.workspaces(id) on delete cascade,
  cargo_ws   uuid not null references public.workspaces(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (buyer_ws, cargo_ws)
);
create index if not exists cargo_links_cargo_idx on public.cargo_links (cargo_ws);

create table if not exists public.cargo_tg_subs (
  client_id  uuid not null references public.cargo_clients(id) on delete cascade,
  chat_id    text not null check (char_length(chat_id) <= 40),
  lang       text not null default 'ru' check (lang in ('ru', 'en', 'zh')),
  created_at timestamptz not null default now(),
  primary key (client_id, chat_id)
);

do $$
declare x text;
begin
  foreach x in array array['cargo_profiles','cargo_points','cargo_clients','cargo_trips','cargo_issues','cargo_parcels','cargo_events','cargo_links','cargo_tg_subs'] loop
    execute format('alter table public.%I enable row level security', x);
    execute format('revoke all on public.%I from anon, authenticated', x);
  end loop;
end $$;
revoke all on sequence public.cargo_events_id_seq from anon, authenticated;


-- 2. ВНУТРЕННИЕ ПОМОЩНИКИ ---------------------------------------------------------------
create or replace function public._cargo_can(p_ws uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_member(p_ws)
     or not exists (select 1 from public.workspaces where id = p_ws and kind = 'cargo') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end $$;

create or replace function public._cargo_own(p_ws uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  perform public._cargo_can(p_ws);
  if not public.is_owner(p_ws) then raise exception 'forbidden' using errcode = '42501'; end if;
end $$;

create or replace function public._cargo_track(p text)
returns text language sql immutable as $$
  select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9-]', '', 'g'))
$$;

-- трек-номера заказа байера: в поле их может быть несколько
create or replace function public._cargo_tokens(p text)
returns text[] language sql immutable as $$
  select coalesce(array_agg(distinct x), '{}') from regexp_split_to_table(upper(coalesce(p, '')), '[^A-Z0-9-]+') x where char_length(x) between 5 and 60
$$;

create or replace function public._cargo_rank(p text)
returns int language sql immutable as $$
  select case p when 'cn' then 1 when 'transit' then 2 when 'arrived' then 3 when 'issued' then 4 else 0 end
$$;

create or replace function public._cargo_init(p_ws uuid, p_city text, p_address text, p_phone text)
returns void language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  update public.workspaces set kind = 'cargo' where id = p_ws;
  if not exists (select 1 from public.cargo_profiles where workspace_id = p_ws) then
    loop
      v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
      exit when not exists (select 1 from public.cargo_profiles where code = v_code);
    end loop;
    insert into public.cargo_profiles (workspace_id, code, phone) values (p_ws, v_code, nullif(left(btrim(coalesce(p_phone, '')), 30), ''));
    insert into public.cargo_points (workspace_id, name, city, address, phone)
    values (p_ws, coalesce(nullif(left(btrim(coalesce(p_city, '')), 80), ''), 'Пункт выдачи'), nullif(left(btrim(coalesce(p_city, '')), 80), ''),
            nullif(left(btrim(coalesce(p_address, '')), 200), ''), nullif(left(btrim(coalesce(p_phone, '')), 30), ''));
  end if;
end $$;

create or replace function public._cargo_new_code(p_ws uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_no int; v_pre text;
begin
  loop
    update public.cargo_profiles set next_no = next_no + 1 where workspace_id = p_ws returning next_no - 1, prefix into v_no, v_pre;
    exit when not exists (select 1 from public.cargo_clients where workspace_id = p_ws and code = v_pre || '-' || v_no);
  end loop;
  return v_pre || '-' || v_no;
end $$;

-- найти хозяина посылки среди заказов подключённых байеров
create or replace function public._cargo_match(p_parcel uuid)
returns void language plpgsql security definer set search_path = public as $$
declare p public.cargo_parcels; o record; v_client uuid;
begin
  select * into p from public.cargo_parcels where id = p_parcel;
  if p.id is null or p.order_id is not null or p.client_id is not null then return; end if;
  select x.id, x.workspace_id, x.client_id, x.client_name, x.product_ru, x.order_number into o
    from public.cargo_links l join public.orders x on x.workspace_id = l.buyer_ws
   where l.cargo_ws = p.workspace_id and x.tracking_number is not null and x.status <> 'cancelled'
     and p.track = any (public._cargo_tokens(x.tracking_number))
   order by x.created_at desc limit 1;
  if o.id is null then return; end if;
  if o.client_id is not null then
    select id into v_client from public.cargo_clients
     where workspace_id = p.workspace_id and buyer_ws = o.workspace_id and buyer_client_id = o.client_id;
  end if;
  if v_client is null then
    insert into public.cargo_clients (workspace_id, code, name, buyer_ws, buyer_client_id)
    values (p.workspace_id, public._cargo_new_code(p.workspace_id), left(coalesce(nullif(btrim(o.client_name), ''), o.order_number, '—'), 120), o.workspace_id, o.client_id)
    returning id into v_client;
  end if;
  update public.cargo_parcels set order_id = o.id, client_id = v_client,
         title = coalesce(title, left(concat_ws(' · ', o.order_number, nullif(btrim(o.product_ru), '')), 160)) where id = p.id;
end $$;

-- статус заказа байера — только вперёд и только когда ВСЕ его трек-номера дошли до этого шага
create or replace function public._cargo_sync_order(p_order uuid, p_ws uuid)
returns void language plpgsql security definer set search_path = public as $$
declare o record; v_min int; v_to text; v_now int;
begin
  if p_order is null then return; end if;
  select id, status, tracking_number, shipped_at into o from public.orders where id = p_order for update;
  if o.id is null or o.status = 'cancelled' then return; end if;
  select min(coalesce(public._cargo_rank(p.status), 0)) into v_min
    from unnest(public._cargo_tokens(o.tracking_number)) t
    left join public.cargo_parcels p on p.workspace_id = p_ws and p.track = t;
  v_to := (array['china_warehouse', 'in_transit', 'arrived', 'delivered'])[v_min];
  v_now := coalesce(array_position(array['china_warehouse', 'in_transit', 'arrived', 'delivered'], o.status), 0);
  if v_to is null or v_min <= v_now then return; end if;
  update public.orders set status = v_to,
         track_stage = case when v_to = 'arrived' then 'ready' end,
         shipped_at = case when v_min >= 2 then coalesce(shipped_at, current_date) else shipped_at end
   where id = p_order;
end $$;

-- ячейка: рядом с остальными посылками клиента, иначе первая свободная, иначе где меньше всего
create or replace function public._cargo_shelf(p_point uuid, p_client uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v int; v_cells int;
begin
  if p_client is null then return null; end if;
  select cells into v_cells from public.cargo_points where id = p_point for update;
  if v_cells is null then return null; end if;
  select shelf into v from public.cargo_parcels where point_id = p_point and status = 'arrived' and client_id = p_client and shelf is not null
   group by shelf order by count(*) desc, shelf limit 1;
  if v is not null then return v; end if;
  select g into v from generate_series(1, v_cells) g
    left join public.cargo_parcels p on p.point_id = p_point and p.status = 'arrived' and p.shelf = g
   group by g order by count(p.id), g limit 1;
  return v;
end $$;

create or replace function public._cargo_move(p_parcel uuid, p_to text)
returns void language plpgsql security definer set search_path = public as $$
declare v_from text; v_ws uuid;
begin
  select status, workspace_id into v_from, v_ws from public.cargo_parcels where id = p_parcel for update;
  update public.cargo_parcels set status = p_to,
         cn_at      = case when p_to = 'cn' then now() else cn_at end,
         sent_at    = case when p_to = 'transit' then now() else sent_at end,
         arrived_at = case when p_to = 'arrived' then now() else arrived_at end,
         issued_at  = case when p_to = 'issued' then now() else issued_at end
   where id = p_parcel;
  insert into public.cargo_events (parcel_id, workspace_id, from_status, to_status, by_user) values (p_parcel, v_ws, v_from, p_to, auth.uid());
end $$;

create or replace function public._cargo_parcel_json(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'track', p.track, 'status', p.status, 'shelf', p.shelf, 'weight', p.weight, 'price', p.price,
    'due', coalesce(p.price, round(coalesce(p.weight, 0) * f.tariff, 2)), 'title', p.title, 'claimed', p.claimed,
    'point_id', p.point_id, 'trip_id', p.trip_id, 'trip', t.name,
    'client_id', c.id, 'client_code', c.code, 'client_name', c.name, 'buyer', bw.name,
    'cn_at', p.cn_at, 'sent_at', p.sent_at, 'arrived_at', p.arrived_at, 'issued_at', p.issued_at, 'told_at', p.told_at, 'created_at', p.created_at)
  from public.cargo_parcels p
  join public.cargo_profiles f on f.workspace_id = p.workspace_id
  left join public.cargo_clients c on c.id = p.client_id
  left join public.workspaces bw on bw.id = c.buyer_ws
  left join public.cargo_trips t on t.id = p.trip_id
  where p.id = p_id
$$;

create or replace function public._cargo_debt(p_client uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(due - paid), 0) from public.cargo_issues where client_id = p_client
$$;

create or replace function public._cargo_client_json(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'phone', c.phone, 'note', c.note, 'token', c.token, 'point_id', c.point_id,
    'buyer', bw.name, 'self', c.self_joined, 'tg', exists (select 1 from public.cargo_tg_subs s where s.client_id = c.id),
    'debt', public._cargo_debt(c.id), 'created_at', c.created_at,
    'ready', (select count(*) from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived'),
    'coming', (select count(*) from public.cargo_parcels p where p.client_id = c.id and p.status in ('expected', 'cn', 'transit')))
  from public.cargo_clients c left join public.workspaces bw on bw.id = c.buyer_ws where c.id = p_id
$$;

do $$
declare f text;
begin
  foreach f in array array['_cargo_can(uuid)','_cargo_own(uuid)','_cargo_track(text)','_cargo_tokens(text)','_cargo_rank(text)',
    '_cargo_init(uuid,text,text,text)','_cargo_new_code(uuid)','_cargo_match(uuid)','_cargo_sync_order(uuid,uuid)','_cargo_shelf(uuid,uuid)',
    '_cargo_move(uuid,text)','_cargo_parcel_json(uuid)','_cargo_debt(uuid)','_cargo_client_json(uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
  end loop;
end $$;


-- 3. РЕГИСТРАЦИЯ ------------------------------------------------------------------------
-- функция из файла 06 + «Я карго»
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  m      jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_name text  := coalesce(m ->> 'full_name', m ->> 'name');
  v_ws   uuid;
begin
  begin
    if m ? 'invite_code' then
      v_ws := public._claim_invite(new.id, m ->> 'invite_code', v_name, m ->> 'workspace_name', m ->> 'phone');
    end if;
    if v_ws is null then
      v_ws := public._register_buyer(new.id, v_name, m ->> 'workspace_name', m ->> 'phone');
      if v_ws is not null and m ->> 'account_type' = 'cargo' and not coalesce(new.is_anonymous, false) then
        perform public._cargo_init(v_ws, m ->> 'city', m ->> 'address', m ->> 'phone');
      end if;
    end if;
  exception when others then
    -- ошибка здесь не должна мешать регистрации
    raise warning 'buyer setup failed for %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

-- вошёл через Google и выбрал «Я карго»: пустой кабинет байера становится кабинетом карго
create or replace function public.cargo_open(p_name text, p_city text, p_address text default null, p_phone text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_ws uuid; v_kind text;
begin
  if auth.uid() is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select w.id, w.kind into v_ws, v_kind from public.workspaces w where w.owner_id = auth.uid() order by w.created_at limit 1;
  if v_ws is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_kind = 'cargo' then return v_ws; end if;
  perform public._guest_check(v_ws, 'cargo');
  if exists (select 1 from public.orders where workspace_id = v_ws) or exists (select 1 from public.clients where workspace_id = v_ws)
     or exists (select 1 from public.workspace_members where workspace_id = v_ws and role = 'staff') then
    raise exception 'has_own_data' using errcode = 'P0001';
  end if;
  update public.workspaces set name = coalesce(nullif(left(btrim(coalesce(p_name, '')), 120), ''), name) where id = v_ws;
  perform public._cargo_init(v_ws, p_city, p_address, p_phone);
  return v_ws;
end $$;

-- я карго? (сайт спрашивает при входе: какой кабинет открыть)
create or replace function public.cargo_me()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('ws', w.id, 'name', w.name, 'logo', w.logo_path, 'owner', m.role = 'owner')
    from public.workspace_members m join public.workspaces w on w.id = m.workspace_id
   where m.user_id = auth.uid() and m.deactivated_at is null and w.kind = 'cargo' and public._ws_full(w.id, auth.uid())
   order by (m.role = 'staff') desc, m.created_at limit 1
$$;

-- вид кабинета меняет только база (через _cargo_init); кабинет карго с посылками нельзя снести вступлением в чужую команду
create or replace function public._workspaces_cargo_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.kind = 'cargo' and auth.uid() is not null and not public.is_admin()
     and exists (select 1 from public.cargo_parcels where workspace_id = old.id) then
    raise exception 'has_own_data' using errcode = 'P0001';
  end if;
  return old;
end $$;
drop trigger if exists workspaces_cargo_guard on public.workspaces;
drop trigger if exists workspaces_cargo_kind on public.workspaces;
create trigger workspaces_cargo_guard before delete on public.workspaces for each row execute function public._workspaces_cargo_guard();
-- проверка роли должна видеть того, кто выполняет запрос, поэтому отдельная функция без security definer
create or replace function public._workspaces_kind_lock()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.kind is distinct from old.kind and current_user in ('anon', 'authenticated') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger workspaces_cargo_kind before update of kind on public.workspaces for each row execute function public._workspaces_kind_lock();
revoke all on function public._workspaces_cargo_guard() from public, anon, authenticated;
revoke all on function public._workspaces_kind_lock() from public, anon, authenticated;

-- помощники: тарифы Pro/VIP — для байеров; у карго сотрудники пункта входят без тарифа (предел 5 человек — файл 67)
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
  if exists (select 1 from public.workspaces where id = p_ws and kind = 'cargo') then return; end if;
  select members into v_limit from public.platform_plans where code = public._ws_plan(p_ws);
  if v_limit is not null and public._plan_active_staff(p_ws) + p_pending >= v_limit then
    raise exception 'plan_team' using errcode = 'P0001', hint = v_limit::text;
  end if;
end;
$$;
revoke all on function public._plan_members_check(uuid, int) from public, anon, authenticated;


-- 4. КАБИНЕТ КАРГО ----------------------------------------------------------------------
-- всё для главного экрана одним запросом
create or replace function public.cargo_home(p_ws uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_tz text; v_day timestamptz;
begin
  perform public._cargo_can(p_ws);
  select coalesce(nullif(time_zone, ''), 'Asia/Bishkek') into v_tz from public.workspaces where id = p_ws;
  v_day := date_trunc('day', now() at time zone v_tz) at time zone v_tz;
  return jsonb_build_object(
    'name', (select name from public.workspaces where id = p_ws),
    'owner', public.is_owner(p_ws),
    'profile', (select to_jsonb(f) - 'workspace_id' - 'next_no' from public.cargo_profiles f where f.workspace_id = p_ws),
    'points', (select coalesce(jsonb_agg(to_jsonb(x) - 'workspace_id' order by x.created_at), '[]') from public.cargo_points x where x.workspace_id = p_ws and x.is_active),
    'counts', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from public.cargo_parcels where workspace_id = p_ws group by status) q),
    'today', jsonb_build_object(
      'arrived', (select count(*) from public.cargo_parcels where workspace_id = p_ws and arrived_at >= v_day),
      'issued', (select count(*) from public.cargo_parcels where workspace_id = p_ws and issued_at >= v_day and status = 'issued'),
      'cash', (select coalesce(sum(paid), 0) from public.cargo_issues where workspace_id = p_ws and created_at >= v_day),
      'week', (select jsonb_agg(jsonb_build_object('d', to_char(d, 'YYYY-MM-DD'), 'n', (select count(*) from public.cargo_parcels p where p.workspace_id = p_ws
                 and p.arrived_at >= (d at time zone v_tz) and p.arrived_at < ((d + interval '1 day') at time zone v_tz))) order by d)
               from generate_series(date_trunc('day', now() at time zone v_tz) - interval '6 days', date_trunc('day', now() at time zone v_tz), interval '1 day') d)),
    'unknown', (select count(*) from public.cargo_parcels where workspace_id = p_ws and status in ('cn', 'transit', 'arrived') and client_id is null),
    'stale', (select count(*) from public.cargo_parcels p join public.cargo_profiles f on f.workspace_id = p.workspace_id
               where p.workspace_id = p_ws and p.status = 'arrived' and p.arrived_at < now() - make_interval(days => f.free_days)),
    'tell', (select count(distinct p.client_id) from public.cargo_parcels p join public.cargo_clients c on c.id = p.client_id
              where p.workspace_id = p_ws and p.status = 'arrived' and p.told_at is null and c.buyer_ws is null
                and (c.tell_tries >= 5 or not exists (select 1 from public.cargo_tg_subs s where s.client_id = c.id))),
    'debt', (select coalesce(sum(due - paid), 0) from public.cargo_issues where workspace_id = p_ws),
    'coming', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'code', c.code, 'at', c.coming_at,
                 'cells', (select jsonb_agg(distinct jsonb_build_object('point', p.point_id, 'shelf', p.shelf)) from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived')) order by c.coming_at), '[]')
               from public.cargo_clients c where c.workspace_id = p_ws and c.coming_at > now() - interval '2 hours'
                and exists (select 1 from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived')),
    'buyers', (select coalesce(jsonb_agg(w.name order by l.created_at), '[]') from public.cargo_links l join public.workspaces w on w.id = l.buyer_ws where l.cargo_ws = p_ws));
end $$;

create or replace function public.cargo_profile_save(p_ws uuid, p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._cargo_own(p_ws);
  if p_data ? 'name' and char_length(btrim(p_data->>'name')) between 1 and 120 then
    update public.workspaces set name = btrim(p_data->>'name') where id = p_ws;
  end if;
  update public.cargo_profiles set
    prefix       = case when upper(p_data->>'prefix') ~ '^[A-Z0-9]{2,6}$' then upper(p_data->>'prefix') else prefix end,
    tariff       = case when p_data ? 'tariff' then greatest(coalesce((p_data->>'tariff')::numeric, 0), 0) else tariff end,
    currency     = case when upper(p_data->>'currency') ~ '^[A-Z]{3}$' then upper(p_data->>'currency') else currency end,
    free_days    = case when p_data ? 'free_days' then least(greatest(coalesce((p_data->>'free_days')::int, 7), 1), 90) else free_days end,
    cn_address   = case when p_data ? 'cn_address' then nullif(left(btrim(p_data->>'cn_address'), 500), '') else cn_address end,
    phone        = case when p_data ? 'phone' then nullif(left(btrim(p_data->>'phone'), 30), '') else phone end,
    tell_transit = case when p_data ? 'tell_transit' then (p_data->>'tell_transit')::boolean else tell_transit end,
    self_signup  = case when p_data ? 'self_signup' then (p_data->>'self_signup')::boolean else self_signup end
   where workspace_id = p_ws;
end $$;

create or replace function public.cargo_point_save(p_ws uuid, p_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := p_id; v_name text := left(btrim(coalesce(p_data->>'name', '')), 80);
begin
  perform public._cargo_own(p_ws);
  if v_name = '' then raise exception 'bad_name' using errcode = '22023'; end if;
  if v is null then
    if (select count(*) from public.cargo_points where workspace_id = p_ws and is_active) >= 30 then raise exception 'too_many' using errcode = 'P0001'; end if;
    insert into public.cargo_points (workspace_id, name) values (p_ws, v_name) returning id into v;
  end if;
  update public.cargo_points set name = v_name, city = nullif(left(btrim(p_data->>'city'), 80), ''), address = nullif(left(btrim(p_data->>'address'), 200), ''),
         hours = nullif(left(btrim(p_data->>'hours'), 80), ''), phone = nullif(left(btrim(p_data->>'phone'), 30), ''),
         cells = least(greatest(coalesce((p_data->>'cells')::int, 40), 1), 500)
   where id = v and workspace_id = p_ws;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  return v;
end $$;

create or replace function public.cargo_point_off(p_ws uuid, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._cargo_own(p_ws);
  if exists (select 1 from public.cargo_parcels where point_id = p_id and workspace_id = p_ws and status = 'arrived') then raise exception 'point_busy' using errcode = 'P0001'; end if;
  if (select count(*) from public.cargo_points where workspace_id = p_ws and is_active) <= 1 then raise exception 'last_point' using errcode = 'P0001'; end if;
  update public.cargo_points set is_active = false where id = p_id and workspace_id = p_ws;
end $$;

-- ОДНО «ПИК» СКАНЕРА
-- p_mode: cn (принять в Китае) | send (отправить) | arrive (прибыло в пункт) | issue (выдать) | find (узнать, чья)
-- result: ok | again (уже отмечена) | issued (уже выдана) | unknown (такой нет) | client (отсканирован QR или код клиента) | bad
create or replace function public.cargo_scan(p_ws uuid, p_mode text, p_code text, p_point uuid default null, p_trip uuid default null, p_weight numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_code text := btrim(coalesce(p_code, '')); v_track text; v_tok text; v_client uuid; p public.cargo_parcels;
  v_to text; v_prev text; v_res text := 'ok'; v_pt uuid;
begin
  perform public._cargo_can(p_ws);
  if p_mode not in ('cn', 'send', 'arrive', 'issue', 'find') then raise exception 'bad_mode' using errcode = '22023'; end if;
  if p_weight is not null and (p_weight < 0 or p_weight > 5000) then raise exception 'bad_weight' using errcode = '22023'; end if;

  -- QR клиента (?k=токен) или его код
  v_tok := substring(v_code from '[?&]k=([a-f0-9]{32})');
  if v_tok is not null then
    select id into v_client from public.cargo_clients where workspace_id = p_ws and token = v_tok;
    if v_client is null then return jsonb_build_object('result', 'unknown', 'track', null); end if;
  else
    select id into v_client from public.cargo_clients where workspace_id = p_ws and code = upper(v_code);
  end if;
  if v_client is not null then
    return jsonb_build_object('result', 'client', 'client', public._cargo_client_json(v_client));
  end if;

  v_track := public._cargo_track(v_code);
  if v_track !~ '^[A-Z0-9-]{5,60}$' then return jsonb_build_object('result', 'bad'); end if;
  if p_point is not null then
    select id into v_pt from public.cargo_points where id = p_point and workspace_id = p_ws and is_active;
    if v_pt is null then raise exception 'bad_point' using errcode = '22023'; end if;
  end if;
  if p_trip is not null and not exists (select 1 from public.cargo_trips where id = p_trip and workspace_id = p_ws) then
    raise exception 'bad_trip' using errcode = '22023';
  end if;

  if p_mode in ('issue', 'find') then
    select * into p from public.cargo_parcels where workspace_id = p_ws and track = v_track;
    if p.id is null then return jsonb_build_object('result', 'unknown', 'track', v_track); end if;
    perform public._cargo_match(p.id);
    return jsonb_build_object('result', case when p.status = 'issued' then 'issued' else 'ok' end, 'parcel', public._cargo_parcel_json(p.id),
      'client', (select public._cargo_client_json(client_id) from public.cargo_parcels where id = p.id and client_id is not null));
  end if;

  if p_mode = 'arrive' and v_pt is null then raise exception 'bad_point' using errcode = '22023'; end if;
  insert into public.cargo_parcels (workspace_id, track) values (p_ws, v_track) on conflict (workspace_id, track) do nothing;
  select * into p from public.cargo_parcels where workspace_id = p_ws and track = v_track for update;
  v_prev := p.status;
  perform public._cargo_match(p.id);
  select * into p from public.cargo_parcels where id = p.id;

  v_to := case p_mode when 'cn' then 'cn' when 'send' then 'transit' else 'arrived' end;
  if p.status = 'issued' then v_res := 'issued';
  elsif public._cargo_rank(p.status) >= public._cargo_rank(v_to) then
    v_res := 'again';
    if p_mode = 'arrive' and p.shelf is null and p.client_id is not null then
      update public.cargo_parcels set shelf = public._cargo_shelf(coalesce(p.point_id, v_pt), p.client_id) where id = p.id;
    end if;
  else
    if p_mode = 'arrive' then
      update public.cargo_parcels set point_id = v_pt, shelf = public._cargo_shelf(v_pt, p.client_id) where id = p.id;
    end if;
    perform public._cargo_move(p.id, v_to);
    perform public._cargo_sync_order(p.order_id, p_ws);
  end if;
  if v_res <> 'issued' then
    update public.cargo_parcels set weight = coalesce(p_weight, weight),
           trip_id = case when p_mode in ('cn', 'send') and p_trip is not null then p_trip else trip_id end where id = p.id;
  end if;
  return jsonb_build_object('result', v_res, 'prev', v_prev, 'parcel', public._cargo_parcel_json(p.id),
    'client', (select public._cargo_client_json(client_id) from public.cargo_parcels where id = p.id and client_id is not null),
    'trip', (select jsonb_build_object('id', t.id, 'name', t.name, 'total', count(x.id), 'done', count(x.id) filter (where x.status in ('arrived', 'issued')))
               from public.cargo_trips t join public.cargo_parcels x on x.trip_id = t.id
              where t.id = (select trip_id from public.cargo_parcels where id = p.id) group by t.id));
end $$;

-- отменить последнее действие с посылкой (ошибочное «пик» или вся выдача целиком)
create or replace function public.cargo_undo(p_ws uuid, p_parcel uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.cargo_parcels; e public.cargo_events; x record;
begin
  perform public._cargo_can(p_ws);
  select * into p from public.cargo_parcels where id = p_parcel and workspace_id = p_ws for update;
  if p.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p.status = 'issued' and p.issue_id is not null then
    if not exists (select 1 from public.cargo_issues where id = p.issue_id and (created_at > now() - interval '1 hour' or public.is_owner(p_ws))) then
      raise exception 'too_late' using errcode = 'P0001';
    end if;
    for x in select id from public.cargo_parcels where issue_id = p.issue_id loop
      perform public._cargo_move(x.id, 'arrived');
      update public.cargo_parcels c set arrived_at = coalesce(p.arrived_at, now()), issued_at = null where c.id = x.id;
    end loop;
    delete from public.cargo_issues where id = p.issue_id;
    return public._cargo_parcel_json(p.id);
  end if;
  select * into e from public.cargo_events where parcel_id = p.id order by id desc limit 1;
  if e.id is null or e.to_status <> p.status or e.from_status is null then raise exception 'nothing' using errcode = 'P0001'; end if;
  if e.from_status = 'expected' and p.client_id is null and p.trip_id is null and p.created_at > now() - interval '1 day' then
    delete from public.cargo_parcels where id = p.id;   -- посылку завело это же ошибочное «пик»
    return jsonb_build_object('deleted', true, 'track', p.track);
  end if;
  update public.cargo_parcels set status = e.from_status,
         shelf = case when p.status = 'arrived' then null else shelf end, point_id = case when p.status = 'arrived' then null else point_id end,
         arrived_at = case when p.status = 'arrived' then null else arrived_at end, sent_at = case when p.status = 'transit' then null else sent_at end,
         cn_at = case when p.status = 'cn' then null else cn_at end
   where id = p.id;
  delete from public.cargo_events where id = e.id;
  return public._cargo_parcel_json(p.id);
end $$;

create or replace function public.cargo_parcels_list(p_ws uuid, p_f jsonb default '{}', p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_q text := lower(btrim(coalesce(p_f->>'q', ''))); v_ids uuid[]; v_total int;
begin
  perform public._cargo_can(p_ws);
  with hit as (
    select p.id, coalesce(p.issued_at, p.arrived_at, p.sent_at, p.cn_at, p.created_at) at
      from public.cargo_parcels p left join public.cargo_clients c on c.id = p.client_id
      join public.cargo_profiles f on f.workspace_id = p.workspace_id
     where p.workspace_id = p_ws
       and (p_f->>'status' is null or p.status = p_f->>'status')
       and (p_f->>'client' is null or p.client_id = (p_f->>'client')::uuid)
       and (p_f->>'trip' is null or p.trip_id = (p_f->>'trip')::uuid)
       and (p_f->>'shelf' is null or (p.shelf = (p_f->>'shelf')::int and p.status = 'arrived'))
       and (p_f->>'point' is null or p.point_id = (p_f->>'point')::uuid)
       and (not coalesce((p_f->>'unknown')::boolean, false) or (p.client_id is null and p.status in ('cn', 'transit', 'arrived')))
       and (not coalesce((p_f->>'stale')::boolean, false) or (p.status = 'arrived' and p.arrived_at < now() - make_interval(days => f.free_days)))
       and (v_q = '' or position(v_q in lower(p.track)) > 0 or position(v_q in lower(coalesce(c.name, ''))) > 0 or position(v_q in lower(coalesce(c.code, ''))) > 0
            or position(v_q in lower(coalesce(p.title, ''))) > 0 or (char_length(v_q) >= 4 and position(v_q in coalesce(c.phone, '')) > 0))
  ), page as (select id, at from hit order by at desc, id limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0))
  select (select count(*) from hit), (select array_agg(id order by at desc, id) from page) into v_total, v_ids;
  return jsonb_build_object('total', v_total,
    'rows', (select coalesce(jsonb_agg(public._cargo_parcel_json(i) order by n), '[]') from unnest(v_ids) with ordinality u(i, n)));
end $$;

create or replace function public.cargo_parcel_get(p_ws uuid, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._cargo_can(p_ws);
  if not exists (select 1 from public.cargo_parcels where id = p_id and workspace_id = p_ws) then raise exception 'not_found' using errcode = 'P0002'; end if;
  return public._cargo_parcel_json(p_id) || jsonb_build_object('events', (select coalesce(jsonb_agg(jsonb_build_object('from', e.from_status, 'to', e.to_status, 'at', e.created_at, 'by', pr.full_name) order by e.id), '[]')
    from public.cargo_events e left join public.profiles pr on pr.user_id = e.by_user where e.parcel_id = p_id));
end $$;

create or replace function public.cargo_parcel_save(p_ws uuid, p_id uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.cargo_parcels; v_client uuid;
begin
  perform public._cargo_can(p_ws);
  select * into p from public.cargo_parcels where id = p_id and workspace_id = p_ws for update;
  if p.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_data ? 'client_id' then
    v_client := nullif(p_data->>'client_id', '')::uuid;
    if v_client is not null and not exists (select 1 from public.cargo_clients where id = v_client and workspace_id = p_ws) then raise exception 'not_found' using errcode = 'P0002'; end if;
    if v_client is distinct from p.client_id then
      if p.status = 'issued' then raise exception 'already_issued' using errcode = 'P0001'; end if;
      -- другой хозяин: заказ байера отвязываем, ячейку подбираем заново
      update public.cargo_parcels set client_id = v_client, order_id = null, claimed = false, told_at = null, sent_told_at = null where id = p.id;
      if p.status = 'arrived' then update public.cargo_parcels set shelf = public._cargo_shelf(p.point_id, v_client) where id = p.id; end if;
    end if;
  end if;
  update public.cargo_parcels set
    weight = case when p_data ? 'weight' then nullif(p_data->>'weight', '')::numeric else weight end,
    price  = case when p_data ? 'price' then nullif(p_data->>'price', '')::numeric else price end,
    title  = case when p_data ? 'title' then nullif(left(btrim(p_data->>'title'), 160), '') else title end,
    shelf  = case when p_data ? 'shelf' and status = 'arrived' then nullif(p_data->>'shelf', '')::int else shelf end
   where id = p.id;
  return public._cargo_parcel_json(p.id);
end $$;

create or replace function public.cargo_parcel_delete(p_ws uuid, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._cargo_can(p_ws);
  delete from public.cargo_parcels where id = p_id and workspace_id = p_ws and status <> 'issued'
     and (status = 'expected' or public.is_owner(p_ws));
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
end $$;

-- список ожидаемых посылок одним махом: [{track, client (код), weight, title}]
create or replace function public.cargo_expect(p_ws uuid, p_rows jsonb, p_trip uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb; v_track text; v_client uuid; v_id uuid; v_new int := 0; v_old int := 0; v_bad int := 0; v_w text;
begin
  perform public._cargo_can(p_ws);
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then raise exception 'too_many' using errcode = '22023'; end if;
  if p_trip is not null and not exists (select 1 from public.cargo_trips where id = p_trip and workspace_id = p_ws) then raise exception 'bad_trip' using errcode = '22023'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_track := public._cargo_track(r->>'track');
    if v_track !~ '^[A-Z0-9-]{5,60}$' then v_bad := v_bad + 1; continue; end if;
    v_client := null;
    if coalesce(r->>'client', '') <> '' then select id into v_client from public.cargo_clients where workspace_id = p_ws and code = upper(btrim(r->>'client')); end if;
    v_w := replace(coalesce(r->>'weight', ''), ',', '.');
    insert into public.cargo_parcels (workspace_id, track, client_id, title, trip_id, weight)
    values (p_ws, v_track, v_client, nullif(left(btrim(coalesce(r->>'title', '')), 160), ''), p_trip, case when v_w ~ '^\d{1,4}(\.\d+)?$' then v_w::numeric end)
    on conflict (workspace_id, track) do nothing returning id into v_id;
    if v_id is null then
      v_old := v_old + 1;
      update public.cargo_parcels set client_id = coalesce(client_id, v_client), trip_id = coalesce(p_trip, trip_id) where workspace_id = p_ws and track = v_track and status <> 'issued';
    else v_new := v_new + 1; perform public._cargo_match(v_id); end if;
    v_id := null;
  end loop;
  return jsonb_build_object('added', v_new, 'known', v_old, 'bad', v_bad);
end $$;

-- стеллаж: что в какой ячейке и сколько лежит
create or replace function public.cargo_shelves(p_ws uuid, p_point uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._cargo_can(p_ws);
  return (select jsonb_build_object('cells', x.cells, 'free_days', f.free_days,
    'none', (select count(*) from public.cargo_parcels p where p.point_id = x.id and p.status = 'arrived' and p.shelf is null),
    'used', (select coalesce(jsonb_agg(q order by q.shelf), '[]') from (
        select p.shelf, count(*) n, coalesce(sum(p.weight), 0) weight, min(p.arrived_at) since,
               count(distinct p.client_id) clients, min(c.name) client_name, min(c.code) client_code
          from public.cargo_parcels p left join public.cargo_clients c on c.id = p.client_id
         where p.point_id = x.id and p.status = 'arrived' and p.shelf is not null group by p.shelf) q))
    from public.cargo_points x join public.cargo_profiles f on f.workspace_id = x.workspace_id where x.id = p_point and x.workspace_id = p_ws);
end $$;

create or replace function public.cargo_clients_list(p_ws uuid, p_q text default '', p_filter text default null, p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_q text := lower(btrim(coalesce(p_q, '')));
begin
  perform public._cargo_can(p_ws);
  return (with hit as (
      select c.id, c.created_at from public.cargo_clients c where c.workspace_id = p_ws
         and (v_q = '' or position(v_q in lower(c.name)) > 0 or position(v_q in lower(c.code)) > 0
              or (regexp_replace(v_q, '\D', '', 'g') ~ '^\d{3,}$' and position(regexp_replace(v_q, '\D', '', 'g') in regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) > 0))
         and (p_filter is null
              or (p_filter = 'debt' and public._cargo_debt(c.id) > 0)
              or (p_filter = 'ready' and exists (select 1 from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived'))
              or (p_filter = 'tell' and c.buyer_ws is null and exists (select 1 from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived' and p.told_at is null)
                  and (c.tell_tries >= 5 or not exists (select 1 from public.cargo_tg_subs s where s.client_id = c.id)))))
    select jsonb_build_object('total', (select count(*) from hit),
      'rows', (select coalesce(jsonb_agg(public._cargo_client_json(z.id) order by z.created_at desc), '[]')
                 from (select * from hit order by created_at desc limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) z)));
end $$;

create or replace function public.cargo_client_get(p_ws uuid, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._cargo_can(p_ws);
  if not exists (select 1 from public.cargo_clients where id = p_id and workspace_id = p_ws) then raise exception 'not_found' using errcode = 'P0002'; end if;
  return public._cargo_client_json(p_id) || jsonb_build_object(
    'parcels', (select coalesce(jsonb_agg(public._cargo_parcel_json(q.id) order by public._cargo_rank(q.status) = 3 desc, q.created_at desc), '[]')
                  from (select id, status, created_at from public.cargo_parcels where client_id = p_id order by (status = 'arrived') desc, (status = 'issued'), created_at desc limit 100) q),
    'issues', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'n', i.n, 'weight', i.weight, 'due', i.due, 'paid', i.paid, 'method', i.method, 'at', i.created_at) order by i.created_at desc), '[]')
                 from (select * from public.cargo_issues where client_id = p_id order by created_at desc limit 30) i));
end $$;

create or replace function public.cargo_client_save(p_ws uuid, p_id uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v uuid := p_id; v_name text := left(btrim(coalesce(p_data->>'name', '')), 120); v_phone text := nullif(public._clean_phone(p_data->>'phone'), '');
        v_code text := upper(nullif(btrim(coalesce(p_data->>'code', '')), ''));
begin
  perform public._cargo_can(p_ws);
  if v_name = '' then raise exception 'bad_name' using errcode = '22023'; end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9]{9,15}$' then raise exception 'bad_phone' using errcode = '22023'; end if;
  if v_code is not null and v_code !~ '^[A-Z0-9-]{2,24}$' then raise exception 'bad_code' using errcode = '22023'; end if;
  begin
    if v is null then
      insert into public.cargo_clients (workspace_id, code, name, phone, note)
      values (p_ws, coalesce(v_code, public._cargo_new_code(p_ws)), v_name, v_phone, nullif(left(btrim(coalesce(p_data->>'note', '')), 300), '')) returning id into v;
    else
      update public.cargo_clients set name = v_name, phone = v_phone, code = coalesce(v_code, code), note = nullif(left(btrim(coalesce(p_data->>'note', '')), 300), '')
       where id = v and workspace_id = p_ws;
      if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
    end if;
  exception when unique_violation then raise exception 'duplicate' using errcode = 'P0001';
  end;
  return public._cargo_client_json(v);
end $$;

-- выдача: посылки одного клиента, сумма к оплате считается базой
create or replace function public.cargo_issue(p_ws uuid, p_ids uuid[], p_paid numeric default 0, p_method text default 'cash')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_client uuid; v_n int; v_clients int; v_due numeric; v_w numeric; v_issue uuid; v_pt uuid; x record;
begin
  perform public._cargo_can(p_ws);
  if p_method not in ('cash', 'transfer', 'debt') or coalesce(p_paid, 0) < 0 then raise exception 'bad_payment' using errcode = '22023'; end if;
  perform 1 from public.cargo_parcels where id = any (p_ids) and workspace_id = p_ws for update;
  select count(*), count(distinct coalesce(p.client_id::text, '-')), (array_agg(p.client_id))[1], coalesce(sum(coalesce(p.price, round(coalesce(p.weight, 0) * f.tariff, 2))), 0), coalesce(sum(p.weight), 0), (array_agg(p.point_id))[1]
    into v_n, v_clients, v_client, v_due, v_w, v_pt
    from public.cargo_parcels p join public.cargo_profiles f on f.workspace_id = p.workspace_id
   where p.id = any (p_ids) and p.workspace_id = p_ws and p.status = 'arrived';
  if v_n = 0 or v_n <> (select count(distinct i) from unnest(p_ids) i) then raise exception 'not_ready' using errcode = 'P0001'; end if;
  if v_clients <> 1 then raise exception 'different_clients' using errcode = 'P0001'; end if;
  if v_client is null then raise exception 'no_client' using errcode = 'P0001'; end if;
  insert into public.cargo_issues (workspace_id, client_id, point_id, n, weight, due, paid, method, by_user)
  values (p_ws, v_client, v_pt, v_n, v_w, v_due, case when p_method = 'debt' then 0 else round(coalesce(p_paid, 0), 2) end, p_method, auth.uid()) returning id into v_issue;
  for x in select id from public.cargo_parcels where id = any (p_ids) loop
    perform public._cargo_move(x.id, 'issued');
    update public.cargo_parcels set issue_id = v_issue where id = x.id;
  end loop;
  for x in select distinct order_id from public.cargo_parcels where id = any (p_ids) and order_id is not null loop
    perform public._cargo_sync_order(x.order_id, p_ws);
  end loop;
  update public.cargo_clients set coming_at = null where id = v_client;
  return jsonb_build_object('id', v_issue, 'n', v_n, 'due', v_due, 'client', public._cargo_client_json(v_client));
end $$;

-- клиент погасил долг
create or replace function public.cargo_pay(p_ws uuid, p_client uuid, p_amount numeric, p_method text default 'cash')
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public._cargo_can(p_ws);
  if p_amount is null or p_amount <= 0 or p_method not in ('cash', 'transfer') then raise exception 'bad_payment' using errcode = '22023'; end if;
  if not exists (select 1 from public.cargo_clients where id = p_client and workspace_id = p_ws) then raise exception 'not_found' using errcode = 'P0002'; end if;
  insert into public.cargo_issues (workspace_id, client_id, paid, method, by_user) values (p_ws, p_client, round(p_amount, 2), p_method, auth.uid());
  return public._cargo_client_json(p_client);
end $$;

-- сотрудник сам сообщил клиенту (WhatsApp, звонок)
create or replace function public.cargo_told(p_ws uuid, p_client uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._cargo_can(p_ws);
  update public.cargo_parcels set told_at = now() where workspace_id = p_ws and client_id = p_client and status = 'arrived' and told_at is null;
end $$;

-- рейсы
create or replace function public.cargo_trips_list(p_ws uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._cargo_can(p_ws);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'status', t.status, 'point_id', t.point_id, 'eta', t.eta, 'sent_at', t.sent_at, 'arrived_at', t.arrived_at, 'created_at', t.created_at,
      'n', q.n, 'weight', q.w, 'done', q.done, 'unknown', q.unk) order by t.created_at desc), '[]')
    from (select * from public.cargo_trips where workspace_id = p_ws order by created_at desc limit 60) t
    cross join lateral (select count(*) n, coalesce(sum(weight), 0) w, count(*) filter (where status in ('arrived', 'issued')) done, count(*) filter (where client_id is null) unk
                          from public.cargo_parcels where trip_id = t.id) q);
end $$;

create or replace function public.cargo_trip_save(p_ws uuid, p_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := p_id; v_name text := left(btrim(coalesce(p_data->>'name', '')), 80); v_pt uuid := nullif(p_data->>'point_id', '')::uuid;
begin
  perform public._cargo_can(p_ws);
  if v_name = '' then raise exception 'bad_name' using errcode = '22023'; end if;
  if v_pt is not null and not exists (select 1 from public.cargo_points where id = v_pt and workspace_id = p_ws) then raise exception 'bad_point' using errcode = '22023'; end if;
  if v is null then insert into public.cargo_trips (workspace_id, name, point_id, eta) values (p_ws, v_name, v_pt, nullif(p_data->>'eta', '')::date) returning id into v;
  else update public.cargo_trips set name = v_name, point_id = v_pt, eta = nullif(p_data->>'eta', '')::date where id = v and workspace_id = p_ws;
    if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  end if;
  return v;
end $$;

-- sent: рейс уехал, все его посылки «в пути»; arrived: рейс разобран (чего не хватает — видно по cargo_parcels_list {trip, status: transit})
create or replace function public.cargo_trip_go(p_ws uuid, p_id uuid, p_to text)
returns int language plpgsql security definer set search_path = public as $$
declare x record; n int := 0;
begin
  perform public._cargo_can(p_ws);
  if p_to not in ('sent', 'arrived') then raise exception 'bad_status' using errcode = '22023'; end if;
  perform 1 from public.cargo_trips where id = p_id and workspace_id = p_ws for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_to = 'sent' then
    for x in select id, order_id from public.cargo_parcels where trip_id = p_id and status in ('expected', 'cn') loop
      perform public._cargo_move(x.id, 'transit'); n := n + 1;
      perform public._cargo_sync_order(x.order_id, p_ws);
    end loop;
    update public.cargo_trips set status = 'sent', sent_at = coalesce(sent_at, now()) where id = p_id;
  else
    update public.cargo_trips set status = 'arrived', arrived_at = now() where id = p_id;
  end if;
  return n;
end $$;

create or replace function public.cargo_trip_delete(p_ws uuid, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._cargo_can(p_ws);
  delete from public.cargo_trips t where t.id = p_id and t.workspace_id = p_ws and t.status = 'open'
     and not exists (select 1 from public.cargo_parcels where trip_id = t.id);
  if not found then raise exception 'trip_busy' using errcode = 'P0001'; end if;
end $$;


-- 5. БАЙЕР ПОДКЛЮЧАЕТ КАРГО --------------------------------------------------------------
create or replace function public.cargo_link_add(p_ws uuid, p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cargo uuid; x record;
begin
  if not public.is_owner(p_ws) or exists (select 1 from public.workspaces where id = p_ws and kind = 'cargo') then raise exception 'forbidden' using errcode = '42501'; end if;
  perform public._guest_check(p_ws, 'cargo');
  select workspace_id into v_cargo from public.cargo_profiles where code = upper(btrim(coalesce(p_code, '')));
  if v_cargo is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if (select count(*) from public.cargo_links where buyer_ws = p_ws) >= 20 then raise exception 'too_many' using errcode = 'P0001'; end if;
  insert into public.cargo_links (buyer_ws, cargo_ws) values (p_ws, v_cargo) on conflict do nothing;
  -- посылки, которые карго уже приняло как ничьи
  for x in select p.id from public.cargo_parcels p where p.workspace_id = v_cargo and p.client_id is null and p.order_id is null and p.status <> 'issued'
             and exists (select 1 from public.orders o where o.workspace_id = p_ws and o.tracking_number is not null and p.track = any (public._cargo_tokens(o.tracking_number))) loop
    perform public._cargo_match(x.id);
    update public.cargo_parcels set shelf = public._cargo_shelf(point_id, client_id) where id = x.id and status = 'arrived';
    perform public._cargo_sync_order((select order_id from public.cargo_parcels where id = x.id), v_cargo);
  end loop;
  return public.cargo_links_list(p_ws);
end $$;

create or replace function public.cargo_links_list(p_ws uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.can_read_ws(p_ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'code', f.code, 'phone', f.phone,
      'points', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'city', x.city, 'address', x.address, 'hours', x.hours, 'phone', x.phone) order by x.created_at), '[]') from public.cargo_points x where x.workspace_id = w.id and x.is_active),
      'n', (select count(*) from public.cargo_parcels p join public.orders o on o.id = p.order_id where p.workspace_id = w.id and o.workspace_id = p_ws and p.status <> 'issued')) order by l.created_at), '[]')
    from public.cargo_links l join public.workspaces w on w.id = l.cargo_ws join public.cargo_profiles f on f.workspace_id = w.id where l.buyer_ws = p_ws);
end $$;

create or replace function public.cargo_link_remove(p_ws uuid, p_cargo uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner(p_ws) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.cargo_links where buyer_ws = p_ws and cargo_ws = p_cargo;
  return public.cargo_links_list(p_ws);
end $$;

-- байер вписал трек-номер ПОСЛЕ того, как карго приняло посылку
create or replace function public._orders_cargo_match()
returns trigger language plpgsql security definer set search_path = public as $$
declare x record;
begin
  if new.tracking_number is null or new.status = 'cancelled' then return null; end if;
  for x in select p.id, p.workspace_id from public.cargo_links l join public.cargo_parcels p on p.workspace_id = l.cargo_ws
            where l.buyer_ws = new.workspace_id and p.order_id is null and p.client_id is null and p.status <> 'issued'
              and p.track = any (public._cargo_tokens(new.tracking_number)) loop
    perform public._cargo_match(x.id);
    update public.cargo_parcels set shelf = public._cargo_shelf(point_id, client_id) where id = x.id and status = 'arrived';
    perform public._cargo_sync_order(new.id, x.workspace_id);
  end loop;
  return null;
end $$;
revoke all on function public._orders_cargo_match() from public, anon, authenticated;
drop trigger if exists orders_cargo_match on public.orders;
create trigger orders_cargo_match after insert or update of tracking_number on public.orders
  for each row when (new.tracking_number is not null) execute function public._orders_cargo_match();


-- 6. СТРАНИЦА КЛИЕНТА КАРГО (без входа) ---------------------------------------------------
create or replace function public.cargo_public(p_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', w.name, 'logo', w.logo_path, 'phone', f.phone, 'open', f.self_signup,
    'points', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'city', x.city, 'address', x.address, 'hours', x.hours) order by x.created_at), '[]') from public.cargo_points x where x.workspace_id = w.id and x.is_active))
  from public.cargo_profiles f join public.workspaces w on w.id = f.workspace_id where f.code = upper(btrim(coalesce(p_code, '')))
$$;

create or replace function public.cargo_join(p_code text, p_name text, p_phone text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare f public.cargo_profiles; v_name text := left(btrim(coalesce(p_name, '')), 120); v_phone text := public._clean_phone(p_phone); v_tok text;
begin
  select * into f from public.cargo_profiles where code = upper(btrim(coalesce(p_code, ''))) for update;
  if f.workspace_id is null or not f.self_signup then raise exception 'not_found' using errcode = 'P0002'; end if;
  if char_length(v_name) < 2 then raise exception 'bad_name' using errcode = '22023'; end if;
  if coalesce(v_phone, '') !~ '^\+?[0-9]{9,15}$' then raise exception 'bad_phone' using errcode = '22023'; end if;
  -- телефон уже записан: ссылку не раскрываем (её может спросить чужой человек), её отправит карго
  if exists (select 1 from public.cargo_clients where workspace_id = f.workspace_id and phone = v_phone and buyer_ws is null) then raise exception 'exists' using errcode = 'P0001'; end if;
  if (select count(*) from public.cargo_clients where workspace_id = f.workspace_id and self_joined and created_at > now() - interval '1 day') >= 200 then raise exception 'too_many' using errcode = 'P0001'; end if;
  insert into public.cargo_clients (workspace_id, code, name, phone, self_joined) values (f.workspace_id, public._cargo_new_code(f.workspace_id), v_name, v_phone, true) returning token into v_tok;
  return jsonb_build_object('token', v_tok);
end $$;

create or replace function public.cargo_client_page(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('cargo', w.name, 'logo', w.logo_path, 'phone', f.phone, 'code', c.code, 'name', c.name, 'currency', f.currency, 'tariff', f.tariff,
    'cn_address', case when f.cn_address is not null then replace(f.cn_address, '{code}', c.code) end,
    'tg', exists (select 1 from public.cargo_tg_subs s where s.client_id = c.id),
    'debt', greatest(public._cargo_debt(c.id), 0),
    'coming', case when c.coming_at > now() - interval '2 hours' then c.coming_at end,
    'points', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'city', x.city, 'address', x.address, 'hours', x.hours, 'phone', x.phone) order by x.created_at), '[]') from public.cargo_points x where x.workspace_id = w.id and x.is_active),
    'parcels', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'track', p.track, 'status', p.status, 'title', p.title, 'weight', p.weight, 'point_id', p.point_id,
        'due', coalesce(p.price, round(coalesce(p.weight, 0) * f.tariff, 2)), 'cn_at', p.cn_at, 'sent_at', p.sent_at, 'arrived_at', p.arrived_at, 'issued_at', p.issued_at, 'created_at', p.created_at, 'eta', p.eta) order by p.created_at desc), '[]')
      from (select x.*, t.eta from public.cargo_parcels x left join public.cargo_trips t on t.id = x.trip_id where x.client_id = c.id order by (x.status = 'issued'), x.created_at desc limit 200) p))
  from public.cargo_clients c join public.workspaces w on w.id = c.workspace_id join public.cargo_profiles f on f.workspace_id = w.id
  where p_token ~ '^[a-f0-9]{32}$' and c.token = p_token
$$;

-- клиент сам вписывает трек-номера; ничью посылку (в том числе уже приехавшую) забирает на себя — сотрудник увидит пометку
create or replace function public.cargo_client_add(p_token text, p_track text, p_title text default null)
returns text language plpgsql security definer set search_path = public as $$
declare c public.cargo_clients; p public.cargo_parcels; v_track text := public._cargo_track(p_track);
begin
  select * into c from public.cargo_clients where p_token ~ '^[a-f0-9]{32}$' and token = p_token;
  if c.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_track !~ '^[A-Z0-9-]{5,60}$' then raise exception 'bad_track' using errcode = '22023'; end if;
  if (select count(*) from public.cargo_parcels where client_id = c.id and status = 'expected') >= 200 then raise exception 'too_many' using errcode = 'P0001'; end if;
  insert into public.cargo_parcels (workspace_id, track, client_id, title) values (c.workspace_id, v_track, c.id, nullif(left(btrim(coalesce(p_title, '')), 160), ''))
  on conflict (workspace_id, track) do nothing;
  if found then return 'added'; end if;
  select * into p from public.cargo_parcels where workspace_id = c.workspace_id and track = v_track for update;
  if p.client_id = c.id then return 'known'; end if;
  if p.client_id is not null or p.status = 'issued' then raise exception 'taken' using errcode = 'P0001'; end if;
  update public.cargo_parcels set client_id = c.id, claimed = true, title = coalesce(title, nullif(left(btrim(coalesce(p_title, '')), 160), '')) where id = p.id;
  if p.status = 'arrived' then update public.cargo_parcels set shelf = public._cargo_shelf(p.point_id, c.id) where id = p.id; end if;
  return 'found';
end $$;

-- «Я иду»: клиент предупреждает пункт, через сколько минут придёт (null — передумал). Сотрудник заранее достаёт посылки
create or replace function public.cargo_coming(p_token text, p_min int)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare v_id uuid; v timestamptz;
begin
  select id into v_id from public.cargo_clients where p_token ~ '^[a-f0-9]{32}$' and token = p_token;
  if v_id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_min is not null then
    if not exists (select 1 from public.cargo_parcels where client_id = v_id and status = 'arrived') then raise exception 'nothing' using errcode = 'P0001'; end if;
    v := now() + make_interval(mins => least(greatest(p_min, 0), 240));
  end if;
  update public.cargo_clients set coming_at = v where id = v_id;
  return v;
end $$;

create or replace function public.cargo_client_remove(p_token text, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.cargo_parcels p using public.cargo_clients c
   where p_token ~ '^[a-f0-9]{32}$' and c.token = p_token and p.client_id = c.id and p.id = p_id and p.status = 'expected' and p.order_id is null and p.trip_id is null;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
end $$;


-- 7. СООБЩЕНИЯ КЛИЕНТАМ КАРГО В TELEGRAM (только service_role) -----------------------------
-- Ждём, пока закончат сканировать (1,5 минуты без новых посылок клиента, но не дольше 10 минут), и шлём одно сообщение.
create or replace function public.cargo_tell_claim(p_limit int default 20)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  with due as (
    select c.id, 'arrived' kind, array_agg(p.id) ids, array_agg(p.track order by p.arrived_at) tracks, (array_agg(p.point_id order by p.arrived_at desc))[1] pt, null::date eta
      from public.cargo_clients c join public.cargo_parcels p on p.client_id = c.id and p.status = 'arrived' and p.told_at is null and p.arrived_at > now() - interval '3 days'
     where c.buyer_ws is null and c.tell_tries < 5 and coalesce(c.tell_next, '-infinity') <= now() and exists (select 1 from public.cargo_tg_subs s where s.client_id = c.id)
     group by c.id having max(p.arrived_at) <= now() - interval '90 seconds' or min(p.arrived_at) <= now() - interval '10 minutes'
    union all
    select c.id, 'transit', array_agg(p.id), array_agg(p.track order by p.sent_at), null, max(t.eta)
      from public.cargo_clients c join public.cargo_parcels p on p.client_id = c.id and p.status = 'transit' and p.sent_told_at is null and p.sent_at > now() - interval '3 days'
      join public.cargo_profiles f on f.workspace_id = c.workspace_id and f.tell_transit left join public.cargo_trips t on t.id = p.trip_id
     where c.buyer_ws is null and c.tell_tries < 5 and coalesce(c.tell_next, '-infinity') <= now() and exists (select 1 from public.cargo_tg_subs s where s.client_id = c.id)
     group by c.id having max(p.sent_at) <= now() - interval '90 seconds' or min(p.sent_at) <= now() - interval '10 minutes'
  ), pick as (
    select distinct on (c.id) c.id, d.kind, d.ids, d.tracks, d.pt, d.eta from public.cargo_clients c join due d on d.id = c.id order by c.id, d.kind limit least(greatest(p_limit, 1), 50)
  ), lock as (
    update public.cargo_clients c set tell_next = now() + interval '2 minutes' from pick
     where c.id = pick.id and coalesce(c.tell_next, '-infinity') <= now() returning c.id
  )
  select coalesce(jsonb_agg(jsonb_build_object('client_id', c.id, 'kind', k.kind, 'ids', k.ids, 'tracks', k.tracks[1:5], 'n', cardinality(k.ids), 'eta', k.eta,
           'code', c.code, 'token', c.token, 'brand', w.name, 'currency', f.currency,
           'due', (select coalesce(sum(coalesce(p.price, round(coalesce(p.weight, 0) * f.tariff, 2))), 0) from public.cargo_parcels p where p.id = any (k.ids)),
           'point', (select jsonb_build_object('name', x.name, 'address', x.address, 'hours', x.hours, 'phone', x.phone) from public.cargo_points x where x.id = k.pt),
           'chats', (select jsonb_agg(jsonb_build_object('chat_id', s.chat_id, 'lang', s.lang)) from public.cargo_tg_subs s where s.client_id = c.id))), '[]')
    into v from pick k join lock on lock.id = k.id join public.cargo_clients c on c.id = k.id
    join public.workspaces w on w.id = c.workspace_id join public.cargo_profiles f on f.workspace_id = c.workspace_id;
  return v;
end $$;

create or replace function public.cargo_tell_finish(p_client uuid, p_kind text, p_ids uuid[], p_ok boolean, p_dead text[] default '{}')
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.cargo_tg_subs where client_id = p_client and chat_id = any (coalesce(p_dead, '{}'));
  if p_ok then
    if p_kind = 'arrived' then update public.cargo_parcels set told_at = now() where id = any (p_ids) and client_id = p_client;
    else update public.cargo_parcels set sent_told_at = now() where id = any (p_ids) and client_id = p_client; end if;
    update public.cargo_clients set tell_tries = 0, tell_next = null where id = p_client;
  else
    update public.cargo_clients set tell_tries = tell_tries + 1, tell_next = now() + make_interval(mins => power(2, least(tell_tries, 5))::int) where id = p_client;
  end if;
end $$;


-- 8. АДМИНИСТРАТОР: какие кабинеты — карго ------------------------------------------------
create or replace function public.admin_cargos()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'city', (select city from public.cargo_points x where x.workspace_id = w.id order by created_at limit 1),
    'parcels', (select count(*) from public.cargo_parcels p where p.workspace_id = w.id), 'clients', (select count(*) from public.cargo_clients c where c.workspace_id = w.id))), '[]')
    from public.workspaces w where w.kind = 'cargo');
end $$;


-- 9. ПРАВА ------------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select p.oid::regprocedure f, p.proname n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname = 'public' and (p.proname like 'cargo\_%' or p.proname = 'admin_cargos') loop
    execute 'revoke all on function ' || r.f || ' from public, anon, authenticated';
    if r.n in ('cargo_tell_claim', 'cargo_tell_finish') then execute 'grant execute on function ' || r.f || ' to service_role';
    elsif r.n in ('cargo_public', 'cargo_join', 'cargo_client_page', 'cargo_client_add', 'cargo_client_remove', 'cargo_coming') then execute 'grant execute on function ' || r.f || ' to anon, authenticated';
    else execute 'grant execute on function ' || r.f || ' to authenticated'; end if;
  end loop;
end $$;


insert into public.schema_migrations (version, name) values (95, 'migration_95_cargo.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
