-- =====================================================
-- ФАЙЛ 104. КАРГО: ГИБКИЕ ЦЕНЫ И КОД ПОЛУЧЕНИЯ
--
--   • Две цены за кг: фура и самолёт. У рейса указано, чем он едет; цена самолёта 0 — считаем по обычной.
--   • Объёмный вес: Д × Ш × В (см) / 6000 или 5000. Платный вес — больший из двух. По умолчанию выключено.
--   • Скидка клиента в процентах (оптовые). Ставит только владелец. На «свою цену» посылки не действует.
--   • Код получения: четыре цифры на странице клиента, новые после каждой выдачи. По умолчанию выключено.
--     Без кода выдать можно, но это записывается и видно в отчёте.
--
-- Запускать после файла 103. Повторный запуск безопасен. Пока настройки не включены, цены остаются прежними.
-- =====================================================
begin;

do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 103) then
    raise exception 'СТОП: сначала запустите файл 103. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 104) then
    raise exception 'СТОП: файл 104 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md.';
  end if;
end $$;

-- 1. ПОЛЯ ------------------------------------------------------------------------------
create or replace function public._cargo_pin()
returns text language sql volatile security definer set search_path = public as $$
  select lpad(((('x' || substr(md5(gen_random_uuid()::text), 1, 7))::bit(28)::int) % 10000)::text, 4, '0')
$$;

alter table public.cargo_profiles
  add column if not exists tariff_air numeric(12,2) not null default 0 check (tariff_air >= 0),
  add column if not exists vol_div    int not null default 0 check (vol_div in (0, 5000, 6000)),
  add column if not exists issue_pin  boolean not null default false;
alter table public.cargo_trips   add column if not exists mode text not null default 'truck' check (mode in ('truck', 'air'));
alter table public.cargo_parcels
  add column if not exists dims   text check (char_length(dims) <= 40),
  add column if not exists volume numeric(12,6) check (volume >= 0);     -- м³
alter table public.cargo_clients
  add column if not exists discount numeric(5,2) not null default 0 check (discount between 0 and 100),
  add column if not exists pin      text not null default public._cargo_pin();

-- 2. ЦЕНА ------------------------------------------------------------------------------
create or replace function public._cargo_pay_kg(p public.cargo_parcels)
returns numeric language sql stable security definer set search_path = public as $$
  select greatest(p.weight, (select case when f.vol_div > 0 then round(p.volume * 1000000 / f.vol_div, 2) end from public.cargo_profiles f where f.workspace_id = p.workspace_id))
$$;

create or replace function public._cargo_base(p public.cargo_parcels)
returns numeric language sql stable security definer set search_path = public as $$
  select case when p.status = 'issued' and p.billed is not null then p.billed
    else coalesce(p.price, (select round(coalesce(public._cargo_pay_kg(p), 0)
        * case when f.tariff_air > 0 and exists (select 1 from public.cargo_trips t where t.id = p.trip_id and t.mode = 'air') then f.tariff_air else f.tariff end
        * (1 - coalesce((select c.discount from public.cargo_clients c where c.id = p.client_id), 0) / 100), 2)
      from public.cargo_profiles f where f.workspace_id = p.workspace_id), 0) end
$$;

-- 3. ПРЕЖНИЕ ФУНКЦИИ: добавлены новые поля, остальное как было -------------------------------
create or replace function public._cargo_parcel_json(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'track', p.track, 'status', p.status, 'shelf', p.shelf, 'place', p.place, 'weight', p.weight, 'price', p.price,
    'due', public._cargo_base(p) + public._cargo_storage(p), 'storage', public._cargo_storage(p), 'no_storage', p.no_storage, 'free_until', public._cargo_free_until(p), 'lost', public._cargo_lost(p), 'dims', p.dims, 'pay_kg', public._cargo_pay_kg(p), 'title', p.title, 'claimed', p.claimed,
    'point_id', p.point_id, 'trip_id', p.trip_id, 'trip', t.name, 'mode', t.mode,
    'client_id', c.id, 'client_code', c.code, 'client_name', c.name, 'buyer', bw.name,
    'cn_at', p.cn_at, 'sent_at', p.sent_at, 'arrived_at', p.arrived_at, 'issued_at', p.issued_at, 'told_at', p.told_at, 'created_at', p.created_at)
  from public.cargo_parcels p
  join public.cargo_profiles f on f.workspace_id = p.workspace_id
  left join public.cargo_clients c on c.id = p.client_id
  left join public.workspaces bw on bw.id = c.buyer_ws
  left join public.cargo_trips t on t.id = p.trip_id
  where p.id = p_id
$$;

create or replace function public._cargo_client_json(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'phone', c.phone, 'note', c.note, 'token', c.token, 'point_id', c.point_id,
    'buyer', bw.name, 'discount', c.discount, 'self', c.self_joined, 'tg', exists (select 1 from public.cargo_tg_subs s where s.client_id = c.id),
    'debt', public._cargo_debt(c.id), 'created_at', c.created_at,
    'ready', (select count(*) from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived'),
    'coming', (select count(*) from public.cargo_parcels p where p.client_id = c.id and p.status in ('expected', 'cn', 'transit')))
  from public.cargo_clients c left join public.workspaces bw on bw.id = c.buyer_ws where c.id = p_id
$$;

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
    remind       = case when p_data ? 'remind' then (p_data->>'remind')::boolean else remind end,
    remind_debt  = case when p_data ? 'remind_debt' then (p_data->>'remind_debt')::boolean else remind_debt end,
    tariff_air   = case when p_data ? 'tariff_air' then greatest(coalesce((p_data->>'tariff_air')::numeric, 0), 0) else tariff_air end,
    vol_div      = case when (p_data->>'vol_div') in ('0', '5000', '6000') then (p_data->>'vol_div')::int else vol_div end,
    issue_pin    = case when p_data ? 'issue_pin' then (p_data->>'issue_pin')::boolean else issue_pin end,
    store_from   = case when p_data ? 'store_fee' and store_fee = 0 and coalesce((p_data->>'store_fee')::numeric, 0) > 0 then public._cargo_today(p_ws) else store_from end,
    store_fee    = case when p_data ? 'store_fee' then greatest(coalesce((p_data->>'store_fee')::numeric, 0), 0) else store_fee end,
    self_signup  = case when p_data ? 'self_signup' then (p_data->>'self_signup')::boolean else self_signup end
   where workspace_id = p_ws;
end $$;

create or replace function public.cargo_trips_list(p_ws uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._cargo_can(p_ws);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'status', t.status, 'mode', t.mode, 'point_id', t.point_id, 'eta', t.eta, 'sent_at', t.sent_at, 'arrived_at', t.arrived_at, 'created_at', t.created_at,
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
  if p_data->>'mode' in ('truck', 'air') then update public.cargo_trips set mode = p_data->>'mode' where id = v; end if;
  return v;
end $$;

create or replace function public.cargo_parcel_save(p_ws uuid, p_id uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.cargo_parcels; v_client uuid; v_d numeric[];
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
  -- размер коробки: «60x40x50», «60*40*50», «60 40 50» — длина, ширина, высота в сантиметрах
  if p_data ? 'dims' then
    if btrim(coalesce(p_data->>'dims', '')) = '' then update public.cargo_parcels set dims = null, volume = null where id = p.id;
    else
      select array_agg(x[1]::numeric) into v_d from regexp_matches(replace(p_data->>'dims', ',', '.'), '[0-9]{1,4}(?:[.][0-9]{1,2})?', 'g') x;
      if coalesce(array_length(v_d, 1), 0) <> 3 or 0 = any (v_d) or greatest(v_d[1], v_d[2], v_d[3]) > 1000 then raise exception 'bad_dims' using errcode = '22023'; end if;
      update public.cargo_parcels set dims = v_d[1]::float8 || 'x' || v_d[2]::float8 || 'x' || v_d[3]::float8, volume = v_d[1] * v_d[2] * v_d[3] / 1000000 where id = p.id;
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
  if p_data ? 'discount' and public.is_owner(p_ws) then   -- скидку ставит только владелец
    update public.cargo_clients set discount = least(greatest(coalesce(nullif(p_data->>'discount', '')::numeric, 0), 0), 100) where id = v;
  end if;
  return public._cargo_client_json(v);
end $$;

-- 4. ВЫДАЧА С КОДОМ ----------------------------------------------------------------------
drop function if exists public.cargo_issue(uuid, uuid[], numeric, text);
create or replace function public.cargo_issue(p_ws uuid, p_ids uuid[], p_paid numeric default 0, p_method text default 'cash', p_pin text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_client uuid; v_n int; v_clients int; v_due numeric; v_w numeric; v_issue uuid; v_pt uuid; x record; v_need boolean; v_pin text;
begin
  perform public._cargo_can(p_ws);
  if p_method not in ('cash', 'transfer', 'debt') or coalesce(p_paid, 0) < 0 then raise exception 'bad_payment' using errcode = '22023'; end if;
  perform 1 from public.cargo_parcels where id = any (p_ids) and workspace_id = p_ws for update;
  select count(*), count(distinct coalesce(p.client_id::text, '-')), (array_agg(p.client_id))[1], coalesce(sum(public._cargo_base(p) + public._cargo_storage(p)), 0), coalesce(sum(p.weight), 0), (array_agg(p.point_id))[1]
    into v_n, v_clients, v_client, v_due, v_w, v_pt
    from public.cargo_parcels p join public.cargo_profiles f on f.workspace_id = p.workspace_id
   where p.id = any (p_ids) and p.workspace_id = p_ws and p.status = 'arrived';
  if v_n = 0 or v_n <> (select count(distinct i) from unnest(p_ids) i) then raise exception 'not_ready' using errcode = 'P0001'; end if;
  if v_clients <> 1 then raise exception 'different_clients' using errcode = 'P0001'; end if;
  if v_client is null then raise exception 'no_client' using errcode = 'P0001'; end if;
  select f.issue_pin and c.buyer_ws is null, c.pin into v_need, v_pin from public.cargo_clients c join public.cargo_profiles f on f.workspace_id = c.workspace_id where c.id = v_client;
  if v_need and coalesce(btrim(p_pin), '') = '' then raise exception 'pin_need' using errcode = 'P0001'; end if;
  if v_need and p_pin <> 'skip' and btrim(p_pin) <> v_pin then raise exception 'pin_bad' using errcode = 'P0001'; end if;
  update public.cargo_parcels p set storage = public._cargo_storage(p), billed = public._cargo_base(p) where p.id = any (p_ids);   -- после выдачи суммы не меняются
  insert into public.cargo_issues (workspace_id, client_id, point_id, n, weight, due, paid, method, by_user, no_pin)
  values (p_ws, v_client, v_pt, v_n, v_w, v_due, case when p_method = 'debt' then 0 else round(coalesce(p_paid, 0), 2) end, p_method, auth.uid(), v_need and p_pin = 'skip') returning id into v_issue;
  for x in select id from public.cargo_parcels where id = any (p_ids) loop
    perform public._cargo_move(x.id, 'issued');
    update public.cargo_parcels set issue_id = v_issue where id = x.id;
  end loop;
  for x in select distinct order_id from public.cargo_parcels where id = any (p_ids) and order_id is not null loop
    perform public._cargo_sync_order(x.order_id, p_ws);
  end loop;
  update public.cargo_clients set coming_at = null, pin = public._cargo_pin() where id = v_client;
  return jsonb_build_object('id', v_issue, 'n', v_n, 'due', v_due, 'client', public._cargo_client_json(v_client));
end $$;

create or replace function public.cargo_client_page(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('cargo', w.name, 'logo', w.logo_path, 'phone', f.phone, 'code', c.code, 'name', c.name, 'currency', f.currency, 'tariff', f.tariff, 'store_fee', f.store_fee, 'tariff_air', f.tariff_air, 'discount', c.discount, 'pin', case when f.issue_pin then c.pin end,
    'cn_address', case when f.cn_address is not null then replace(f.cn_address, '{code}', c.code)
      else (select replace(case when position('{code}' in h.cn_address) > 0 then h.cn_address else h.cn_address || ' {code}' end, '{code}', c.code)
              from public.cargo_hub_links l join public.cargo_profiles h on h.workspace_id = l.hub_ws where l.cargo_ws = w.id and l.ok) end,
    'tg', exists (select 1 from public.cargo_tg_subs s where s.client_id = c.id),
    'debt', greatest(public._cargo_debt(c.id), 0),
    'coming', case when c.coming_at > now() - interval '2 hours' then c.coming_at end,
    'points', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'city', x.city, 'address', x.address, 'hours', x.hours, 'phone', x.phone) order by x.created_at), '[]') from public.cargo_points x where x.workspace_id = w.id and x.is_active),
    'parcels', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'track', p.track, 'status', p.status, 'title', p.title, 'weight', p.weight, 'point_id', p.point_id,
        'due', p.bs + p.st, 'storage', p.st, 'free_until', p.fu, 'cn_at', p.cn_at, 'sent_at', p.sent_at, 'arrived_at', p.arrived_at, 'issued_at', p.issued_at, 'created_at', p.created_at, 'eta', p.eta) order by p.created_at desc), '[]')
      from (select x.*, t.eta, public._cargo_base(x) bs, public._cargo_storage(x) st, public._cargo_free_until(x) fu from public.cargo_parcels x left join public.cargo_trips t on t.id = x.trip_id where x.client_id = c.id order by (x.status = 'issued'), x.created_at desc limit 200) p))
  from public.cargo_clients c join public.workspaces w on w.id = c.workspace_id join public.cargo_profiles f on f.workspace_id = w.id
  where p_token ~ '^[a-f0-9]{32}$' and c.token = p_token
$$;

-- 5. ПРАВА ------------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['_cargo_pin()', '_cargo_pay_kg(public.cargo_parcels)', '_cargo_base(public.cargo_parcels)', 'cargo_issue(uuid,uuid[],numeric,text,text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    if f not like '\_%' then execute 'grant execute on function public.' || f || ' to authenticated'; end if;
  end loop;
end $$;

insert into public.schema_migrations (version, name) values (104, 'migration_104_cargo_price.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
