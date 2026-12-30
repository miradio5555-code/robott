-- =====================================================
-- ULA FACTORY — ФАЙЛ 97: ОБЩИЙ СКЛАД В КИТАЕ ДЛЯ ВСЕХ КАРГО И БЫСТРЫЙ ПОИСК НА ВЫДАЧЕ
--
-- КАК УСТРОЕНО.
--   • Общий склад — обычный кабинет карго с отметкой cargo_profiles.is_hub. Остальные карго подключаются к нему по его коду
--     (cargo_hub_join), хозяин склада подтверждает (cargo_hub_accept). У карго может быть один общий склад.
--   • Работник сканирует трек-номер и вписывает код клиента с коробки (OSH-101 или просто 101): cargo_hub_scan сама находит,
--     какому карго и в какой город посылка, и кладёт её в кабинет этого карго. Клиент сразу видит «На складе в Китае».
--   • Чья посылка, неизвестно — она ждёт в кабинете склада. Клиент впишет трек-номер на своей странице — посылка перейдёт к нему.
--   • cargo_hub_send: «отправить всё в Ош» — у карго появляется рейс, посылки «в пути».
--   • Склад видит только коды, города и названия карго: имена и телефоны клиентов чужих карго — нет.
--   • cargo_find — поиск на выдаче по имени, коду, последним цифрам телефона или трек-номера: сразу ячейка.
--   • cargo_parcels.place — место вне стеллажа для крупной коробки («у двери»); cargo_points.row_len — ячеек в одном ряду.
--   • Клиенту в Telegram сообщаем и о приёмке в Китае (kind 'cn').
--
-- СНАЧАЛА выложите функцию order-notify-worker: старая не знает сообщения 'cn'.
-- БЕЗОПАСНОСТЬ. Таблица закрыта (RLS без правил), доступ только через функции с проверкой кабинета.
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: запущен файл 96. Одна транзакция, можно запускать повторно.
-- =====================================================
begin;

do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 96) then
    raise exception 'СТОП: сначала запустите файл 96. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 97) then
    raise exception 'СТОП: файл 97 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md.';
  end if;
end $$;


-- 1. ТАБЛИЦЫ ----------------------------------------------------------------------------
alter table public.cargo_profiles add column if not exists is_hub boolean not null default false;
alter table public.cargo_points   add column if not exists row_len int not null default 10 check (row_len between 1 and 50);
alter table public.cargo_parcels  add column if not exists place text check (place is null or char_length(place) <= 40);
alter table public.cargo_parcels  add column if not exists hub_ws uuid references public.workspaces(id) on delete set null;   -- какой общий склад принял
alter table public.cargo_parcels  add column if not exists hub_new boolean not null default false;                            -- посылку завело «пик» склада
alter table public.cargo_parcels  add column if not exists cn_told_at timestamptz;
create index if not exists cargo_parcels_hub_idx on public.cargo_parcels (hub_ws, status) where hub_ws is not null;

create table if not exists public.cargo_hub_links (
  cargo_ws   uuid primary key references public.workspaces(id) on delete cascade,
  hub_ws     uuid not null references public.workspaces(id) on delete cascade,
  ok         boolean not null default false,       -- хозяин склада подтвердил
  created_at timestamptz not null default now(),
  check (cargo_ws <> hub_ws)
);
create index if not exists cargo_hub_links_hub_idx on public.cargo_hub_links (hub_ws);
alter table public.cargo_hub_links enable row level security;
revoke all on public.cargo_hub_links from public, anon, authenticated;

-- положили в ячейку — место «у двери» больше не верно; выдали — тоже
create or replace function public._cargo_place_clear()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status <> 'arrived' or (new.shelf is not null and new.shelf is distinct from old.shelf) then new.place := null; end if;
  return new;
end $$;
drop trigger if exists cargo_place_clear on public.cargo_parcels;
create trigger cargo_place_clear before update on public.cargo_parcels for each row when (old.place is not null) execute function public._cargo_place_clear();


-- 2. СЛУЖЕБНЫЕ --------------------------------------------------------------------------
create or replace function public._cargo_norm(p text)
returns text language sql immutable set search_path = public as $$
  select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g'))
$$;

create or replace function public._cargo_hub(p_ws uuid)
returns uuid[] language plpgsql stable security definer set search_path = public as $$
begin
  perform public._cargo_can(p_ws);
  if not coalesce((select is_hub from public.cargo_profiles where workspace_id = p_ws), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  return array[p_ws] || coalesce((select array_agg(cargo_ws) from public.cargo_hub_links where hub_ws = p_ws and ok), '{}');
end $$;

-- посылка без хозяина переходит из кабинета склада в кабинет карго
create or replace function public._cargo_rehome(p_parcel uuid, p_to uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.cargo_parcels set workspace_id = p_to, trip_id = null, point_id = null, shelf = null where id = p_parcel;
  update public.cargo_events set workspace_id = p_to where parcel_id = p_parcel;
end $$;

create or replace function public._cargo_city(p_ws uuid, p_client uuid default null)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(x.city, x.name) from public.cargo_points x
   where x.workspace_id = p_ws and x.is_active
   order by (x.id = (select point_id from public.cargo_clients where id = p_client)) desc nulls last, x.created_at limit 1
$$;

create or replace function public._cargo_hub_json(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'track', p.track, 'status', p.status, 'weight', p.weight, 'cn_at', p.cn_at,
    'code', c.code, 'cargo_id', case when c.id is not null then w.id end, 'cargo', case when c.id is not null then w.name end,
    'city', case when c.id is not null then public._cargo_city(w.id, c.id) end)
  from public.cargo_parcels p join public.workspaces w on w.id = p.workspace_id left join public.cargo_clients c on c.id = p.client_id
  where p.id = p_id
$$;

create or replace function public._cargo_parcel_json(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'track', p.track, 'status', p.status, 'shelf', p.shelf, 'place', p.place, 'weight', p.weight, 'price', p.price,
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


-- 3. ПОДКЛЮЧЕНИЕ К СКЛАДУ ---------------------------------------------------------------
create or replace function public.cargo_hub_home(p_ws uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_hub boolean; v_day timestamptz;
begin
  perform public._cargo_can(p_ws);
  select is_hub into v_hub from public.cargo_profiles where workspace_id = p_ws;
  v_day := date_trunc('day', now() at time zone 'Asia/Shanghai') at time zone 'Asia/Shanghai';
  return jsonb_build_object('hub', v_hub,
    'mine', (select jsonb_build_object('name', w.name, 'ok', l.ok, 'address', case when l.ok then f.cn_address end)
               from public.cargo_hub_links l join public.workspaces w on w.id = l.hub_ws join public.cargo_profiles f on f.workspace_id = l.hub_ws where l.cargo_ws = p_ws),
    'today', case when v_hub then (select count(*) from public.cargo_parcels where hub_ws = p_ws and cn_at >= v_day) end,
    'none', case when v_hub then (select count(*) from public.cargo_parcels where workspace_id = p_ws and hub_ws = p_ws and status = 'cn' and client_id is null) end,
    'cargos', case when v_hub then (
      select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'city', public._cargo_city(q.id), 'ok', q.ok, 'own', q.id = p_ws, 'n', n.n, 'weight', n.w) order by q.ok, n.n desc, q.name), '[]')
        from (select w.id, w.name, l.ok from public.cargo_hub_links l join public.workspaces w on w.id = l.cargo_ws where l.hub_ws = p_ws
              union all select w.id, w.name, true from public.workspaces w where w.id = p_ws) q
        cross join lateral (select count(*) n, coalesce(sum(weight), 0) w from public.cargo_parcels where workspace_id = q.id and hub_ws = p_ws and status = 'cn' and client_id is not null) n) end);
end $$;

create or replace function public.cargo_hub_set(p_ws uuid, p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public._cargo_own(p_ws);
  if p_on and exists (select 1 from public.cargo_hub_links where cargo_ws = p_ws) then raise exception 'hub_has' using errcode = 'P0001'; end if;
  if not coalesce(p_on, false) and exists (select 1 from public.cargo_hub_links where hub_ws = p_ws and ok) then raise exception 'hub_busy' using errcode = 'P0001'; end if;
  update public.cargo_profiles set is_hub = coalesce(p_on, false) where workspace_id = p_ws;
  if not coalesce(p_on, false) then delete from public.cargo_hub_links where hub_ws = p_ws; end if;
  return public.cargo_hub_home(p_ws);
end $$;

create or replace function public.cargo_hub_join(p_ws uuid, p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_hub uuid; v_pre text;
begin
  perform public._cargo_own(p_ws);
  select workspace_id into v_hub from public.cargo_profiles where code = public._cargo_norm(p_code) and is_hub;
  if v_hub is null or v_hub = p_ws then raise exception 'no_hub' using errcode = 'P0002'; end if;
  if (select is_hub from public.cargo_profiles where workspace_id = p_ws) then raise exception 'hub_self' using errcode = 'P0001'; end if;
  -- по букве кода склад узнаёт город: у всех карго склада она своя
  select prefix into v_pre from public.cargo_profiles where workspace_id = p_ws;
  if exists (select 1 from public.cargo_profiles f where f.prefix = v_pre and f.workspace_id <> p_ws
              and (f.workspace_id = v_hub or f.workspace_id in (select cargo_ws from public.cargo_hub_links where hub_ws = v_hub))) then
    raise exception 'prefix_taken' using errcode = 'P0001';
  end if;
  insert into public.cargo_hub_links (cargo_ws, hub_ws) values (p_ws, v_hub)
  on conflict (cargo_ws) do update set hub_ws = excluded.hub_ws, ok = cargo_hub_links.ok and cargo_hub_links.hub_ws = excluded.hub_ws;
  return public.cargo_hub_home(p_ws);
end $$;

create or replace function public.cargo_hub_leave(p_ws uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public._cargo_own(p_ws);
  delete from public.cargo_hub_links where cargo_ws = p_ws;
  return public.cargo_hub_home(p_ws);
end $$;

create or replace function public.cargo_hub_accept(p_ws uuid, p_cargo uuid, p_ok boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public._cargo_own(p_ws);
  if p_ok then update public.cargo_hub_links set ok = true where cargo_ws = p_cargo and hub_ws = p_ws;
  else delete from public.cargo_hub_links where cargo_ws = p_cargo and hub_ws = p_ws; end if;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  return public.cargo_hub_home(p_ws);
end $$;


-- 4. СКЛАД РАБОТАЕТ ---------------------------------------------------------------------
-- result: ok, again (уже принята или уехала), who (чья — неизвестно, нужен код), choose (код есть у двух карго), no_code, taken, client (это код клиента, а не посылка), bad
create or replace function public.cargo_hub_scan(p_ws uuid, p_code text, p_owner text default null, p_cargo uuid default null, p_weight numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  cand uuid[] := public._cargo_hub(p_ws); v_code text := btrim(coalesce(p_code, '')); v_own text := public._cargo_norm(p_owner); v_track text; v_tok text;
  v_ids uuid[]; v_client uuid; v_ws uuid; v_target uuid; p public.cargo_parcels; v_prev text; v_res text := 'ok'; v_txt text;
begin
  if p_weight is not null and (p_weight < 0 or p_weight > 5000) then raise exception 'bad_weight' using errcode = '22023'; end if;
  -- отсканировали код или QR клиента
  v_tok := substring(v_code from '[?&]k=([a-f0-9]{32})');
  select cc.code into v_txt from public.cargo_clients cc where cc.workspace_id = any (cand)
     and case when v_tok is not null then cc.token = v_tok else public._cargo_norm(cc.code) = public._cargo_norm(v_code) end limit 1;
  if v_txt is not null then return jsonb_build_object('result', 'client', 'code', v_txt); end if;
  v_track := public._cargo_track(v_code);
  if v_tok is not null or v_track !~ '^[A-Z0-9-]{5,60}$' then return jsonb_build_object('result', 'bad'); end if;

  -- код с коробки: целиком (OSH-101) или только номер (101)
  if v_own <> '' then
    select array_agg(cc.id) into v_ids from public.cargo_clients cc where cc.workspace_id = any (cand) and (p_cargo is null or cc.workspace_id = p_cargo)
       and case when v_own ~ '^\d+$' then substring(cc.code from '(\d+)$') = v_own else public._cargo_norm(cc.code) = v_own end;
    if v_ids is null then return jsonb_build_object('result', 'no_code', 'code', upper(btrim(p_owner))); end if;
    if cardinality(v_ids) > 1 then
      return jsonb_build_object('result', 'choose', 'list', (select jsonb_agg(jsonb_build_object('cargo_id', cc.workspace_id, 'code', cc.code, 'cargo', w.name, 'city', public._cargo_city(cc.workspace_id, cc.id)) order by cc.code)
        from public.cargo_clients cc join public.workspaces w on w.id = cc.workspace_id where cc.id = any (v_ids)));
    end if;
    v_client := v_ids[1];
    select workspace_id into v_ws from public.cargo_clients where id = v_client;
  end if;

  -- посылку без хозяина из кабинета другого карго не трогаем: берём свою (склада) или нужного карго
  select * into p from public.cargo_parcels where workspace_id = any (cand) and track = v_track
     and (v_ws is null or client_id is not null or workspace_id in (v_ws, p_ws))
   order by (status <> 'issued') desc, coalesce(workspace_id = v_ws, false) desc, (client_id is not null) desc, created_at desc limit 1 for update;
  if p.id is null then
    -- трек-номер из заказа байера, подключённого к одному из карго
    select l.cargo_ws into v_target from public.cargo_links l join public.orders x on x.workspace_id = l.buyer_ws
     where l.cargo_ws = any (cand) and x.tracking_number is not null and x.status <> 'cancelled' and v_track = any (public._cargo_tokens(x.tracking_number))
     order by x.created_at desc limit 1;
    v_target := coalesce(v_ws, v_target, p_ws);
    insert into public.cargo_parcels (workspace_id, track, hub_new) values (v_target, v_track, true) on conflict (workspace_id, track) do nothing;
    select * into p from public.cargo_parcels where workspace_id = v_target and track = v_track for update;
  end if;
  v_prev := p.status;
  if v_client is not null and p.client_id is not null and p.client_id <> v_client then
    return jsonb_build_object('result', 'taken', 'parcel', public._cargo_hub_json(p.id));
  end if;
  if v_client is not null and p.client_id is null and p.workspace_id <> v_ws then perform public._cargo_rehome(p.id, v_ws); end if;
  perform public._cargo_match(p.id);
  if v_client is not null then update public.cargo_parcels set client_id = v_client where id = p.id and client_id is null; end if;
  select * into p from public.cargo_parcels where id = p.id;
  if p_weight is not null and p.status <> 'issued' then update public.cargo_parcels set weight = p_weight where id = p.id; end if;
  if public._cargo_rank(p.status) >= 1 then v_res := 'again';
  else
    update public.cargo_parcels set hub_ws = p_ws where id = p.id;
    perform public._cargo_move(p.id, 'cn');
    perform public._cargo_sync_order(p.order_id, p.workspace_id);
  end if;
  if p.client_id is null then v_res := 'who'; end if;
  return jsonb_build_object('result', v_res, 'prev', v_prev, 'parcel', public._cargo_hub_json(p.id),
    'n', (select count(*) from public.cargo_parcels x where x.workspace_id = p.workspace_id and x.hub_ws = p_ws and x.status = 'cn' and x.client_id is not null));
end $$;

-- отменить приёмку на складе (не тот код, не та коробка)
create or replace function public.cargo_hub_undo(p_ws uuid, p_parcel uuid)
returns void language plpgsql security definer set search_path = public as $$
declare cand uuid[] := public._cargo_hub(p_ws); p public.cargo_parcels;
begin
  select * into p from public.cargo_parcels where id = p_parcel and hub_ws = p_ws and workspace_id = any (cand) for update;
  if p.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p.status <> 'cn' or p.cn_at < now() - interval '1 day' then raise exception 'too_late' using errcode = 'P0001'; end if;
  if p.hub_new then delete from public.cargo_parcels where id = p.id; return; end if;
  update public.cargo_parcels set status = 'expected', cn_at = null, hub_ws = null where id = p.id;
  delete from public.cargo_events where parcel_id = p.id and to_status = 'cn';
end $$;

-- что лежит на складе для одного карго; p_cargo = null — без хозяина
create or replace function public.cargo_hub_list(p_ws uuid, p_cargo uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare cand uuid[] := public._cargo_hub(p_ws);
begin
  return (select coalesce(jsonb_agg(public._cargo_hub_json(q.id) order by q.cn_at desc), '[]') from (
    select id, cn_at from public.cargo_parcels where hub_ws = p_ws and status = 'cn' and workspace_id = any (cand)
       and case when p_cargo is null then client_id is null else workspace_id = p_cargo and client_id is not null end
     order by cn_at desc limit 500) q);
end $$;

-- «отправить всё в Ош»: у карго появляется рейс, посылки «в пути»
create or replace function public.cargo_hub_send(p_ws uuid, p_cargo uuid, p_name text, p_eta date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare cand uuid[] := public._cargo_hub(p_ws); v_trip uuid; x record; n int := 0; v_name text := left(btrim(coalesce(p_name, '')), 80);
begin
  if p_cargo is null or not (p_cargo = any (cand)) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_name = '' then raise exception 'bad_name' using errcode = '22023'; end if;
  for x in select id, order_id from public.cargo_parcels where hub_ws = p_ws and workspace_id = p_cargo and status = 'cn' and client_id is not null order by cn_at for update loop
    if v_trip is null then insert into public.cargo_trips (workspace_id, name, eta, status, sent_at) values (p_cargo, v_name, p_eta, 'sent', now()) returning id into v_trip; end if;
    update public.cargo_parcels set trip_id = v_trip where id = x.id;
    perform public._cargo_move(x.id, 'transit');
    perform public._cargo_sync_order(x.order_id, p_cargo);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'nothing' using errcode = 'P0001'; end if;
  return jsonb_build_object('n', n, 'home', public.cargo_hub_home(p_ws));
end $$;


-- 5. ПУНКТ ВЫДАЧИ: НАЙТИ ЗА СЕКУНДУ -----------------------------------------------------
-- имя, код, конец телефона или трек-номера → кто это и где лежат его посылки
create or replace function public.cargo_find(p_ws uuid, p_q text, p_point uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_q text := lower(btrim(coalesce(p_q, ''))); v_d text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g'); v_n text := public._cargo_norm(p_q);
begin
  perform public._cargo_can(p_ws);
  if char_length(v_q) < 2 then return '[]'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', z.id, 'name', z.name, 'code', z.code, 'phone', z.phone, 'n', z.n, 'elsewhere', z.other,
      'shelves', z.shelves, 'places', z.places) order by z.sort, z.name), '[]')
    from (select c.id, c.name, c.code, c.phone, a.n, a.other, a.shelves, a.places,
            case when public._cargo_norm(c.code) = v_n or substring(c.code from '(\d+)$') = v_q then 0 when position(v_q in lower(c.name)) = 1 then 1 else 2 end sort
       from public.cargo_clients c
       cross join lateral (select count(*) filter (where p_point is null or p.point_id = p_point) n, count(*) filter (where p_point is not null and p.point_id is distinct from p_point) other,
              array_agg(distinct p.shelf order by p.shelf) filter (where p.shelf is not null and (p_point is null or p.point_id = p_point)) shelves,
              array_agg(distinct p.place) filter (where p.place is not null and (p_point is null or p.point_id = p_point)) places
              from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived') a
      where c.workspace_id = p_ws and a.n + a.other > 0
        and (position(v_q in lower(c.name)) > 0 or (v_n <> '' and position(v_n in public._cargo_norm(c.code)) > 0)
             or (char_length(v_d) >= 3 and right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), char_length(v_d)) = v_d)
             or (char_length(v_n) >= 4 and exists (select 1 from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived' and right(p.track, char_length(v_n)) = v_n)))
      order by sort, c.name limit 12) z);
end $$;

-- крупная коробка не влезла в ячейку: где стоит
create or replace function public.cargo_place(p_ws uuid, p_id uuid, p_place text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v text := nullif(left(btrim(coalesce(p_place, '')), 40), '');
begin
  perform public._cargo_can(p_ws);
  update public.cargo_parcels set shelf = case when v is null then shelf end, place = v where id = p_id and workspace_id = p_ws and status = 'arrived';
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  return public._cargo_parcel_json(p_id);
end $$;

create or replace function public.cargo_row_len(p_ws uuid, p_id uuid, p_n int)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._cargo_own(p_ws);
  update public.cargo_points set row_len = least(greatest(coalesce(p_n, 10), 1), 50) where id = p_id and workspace_id = p_ws;
end $$;


-- 6. СТРАНИЦА КЛИЕНТА И СООБЩЕНИЯ -------------------------------------------------------
create or replace function public.cargo_client_page(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('cargo', w.name, 'logo', w.logo_path, 'phone', f.phone, 'code', c.code, 'name', c.name, 'currency', f.currency, 'tariff', f.tariff,
    'cn_address', case when f.cn_address is not null then replace(f.cn_address, '{code}', c.code)
      else (select replace(case when position('{code}' in h.cn_address) > 0 then h.cn_address else h.cn_address || ' {code}' end, '{code}', c.code)
              from public.cargo_hub_links l join public.cargo_profiles h on h.workspace_id = l.hub_ws where l.cargo_ws = w.id and l.ok) end,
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

create or replace function public.cargo_client_add(p_token text, p_track text, p_title text default null)
returns text language plpgsql security definer set search_path = public as $$
declare c public.cargo_clients; p public.cargo_parcels; v_track text := public._cargo_track(p_track);
begin
  select * into c from public.cargo_clients where p_token ~ '^[a-f0-9]{32}$' and token = p_token;
  if c.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_track !~ '^[A-Z0-9-]{5,60}$' then raise exception 'bad_track' using errcode = '22023'; end if;
  if (select count(*) from public.cargo_parcels where client_id = c.id and status = 'expected') >= 200 then raise exception 'too_many' using errcode = 'P0001'; end if;
  -- посылку уже принял общий склад в Китае, но не знал, чья она: забираем к своему карго
  if not exists (select 1 from public.cargo_parcels where workspace_id = c.workspace_id and track = v_track) then
    select x.* into p from public.cargo_hub_links l join public.cargo_parcels x on x.workspace_id = l.hub_ws and x.track = v_track
     where l.cargo_ws = c.workspace_id and l.ok and x.client_id is null and x.status = 'cn' for update of x;
    if p.id is not null then perform public._cargo_rehome(p.id, c.workspace_id); end if;
  end if;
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
    union all
    -- товар принят на складе в Китае
    select c.id, 'cn', array_agg(p.id), array_agg(p.track order by p.cn_at), null, null
      from public.cargo_clients c join public.cargo_parcels p on p.client_id = c.id and p.status = 'cn' and p.cn_told_at is null and p.cn_at > now() - interval '3 days'
      join public.cargo_profiles f on f.workspace_id = c.workspace_id and f.tell_transit
     where c.buyer_ws is null and c.tell_tries < 5 and coalesce(c.tell_next, '-infinity') <= now() and exists (select 1 from public.cargo_tg_subs s where s.client_id = c.id)
     group by c.id having max(p.cn_at) <= now() - interval '90 seconds' or min(p.cn_at) <= now() - interval '10 minutes'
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
    elsif p_kind = 'cn' then update public.cargo_parcels set cn_told_at = now() where id = any (p_ids) and client_id = p_client;
    else update public.cargo_parcels set sent_told_at = now() where id = any (p_ids) and client_id = p_client; end if;
    update public.cargo_clients set tell_tries = 0, tell_next = null where id = p_client;
  else
    update public.cargo_clients set tell_tries = tell_tries + 1, tell_next = now() + make_interval(mins => power(2, least(tell_tries, 5))::int) where id = p_client;
  end if;
end $$;


-- 7. ПРАВА ------------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select p.oid::regprocedure f, p.proname n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname = 'public' and (p.proname like 'cargo\_%' or p.proname like '\_cargo\_%') loop
    execute 'revoke all on function ' || r.f || ' from public, anon, authenticated';
    if r.n like '\_%' then continue;
    elsif r.n in ('cargo_tell_claim', 'cargo_tell_finish') then execute 'grant execute on function ' || r.f || ' to service_role';
    elsif r.n in ('cargo_public', 'cargo_join', 'cargo_client_page', 'cargo_client_add', 'cargo_client_remove', 'cargo_coming') then execute 'grant execute on function ' || r.f || ' to anon, authenticated';
    else execute 'grant execute on function ' || r.f || ' to authenticated'; end if;
  end loop;
end $$;


insert into public.schema_migrations (version, name) values (97, 'migration_97_cargo_hub.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
