-- =====================================================
-- ФАЙЛ 105. КАРГО: ФОТО ПОСЫЛКИ И ДОСТАВКА ДО ДВЕРИ
--
--   • Фото: до трёх на посылку. Снимает любой сотрудник, убирает только владелец: это доказательство в споре.
--     Клиент видит фото на своей странице. Имя файла — случайные 32 знака, списка файлов посторонний не получит.
--   • Доставка: клиент на своей странице пишет адрес, сотрудник нажимает «Беру», клиенту приходит сообщение.
--     При вручении цена доставки входит в сумму выдачи, деньги попадают в кассу курьера. По умолчанию выключено.
--
-- Запускать после файла 104. Повторный запуск безопасен. Сначала обновите функцию order-notify-worker.
-- =====================================================
begin;

do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 104) then
    raise exception 'СТОП: сначала запустите файл 104. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 105) then
    raise exception 'СТОП: файл 105 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md.';
  end if;
end $$;

-- 1. ФОТО ------------------------------------------------------------------------------
create or replace function public._cargo_photos_ok(p_ws uuid, p_photos text[])
returns boolean language sql immutable set search_path = public as $$
  select coalesce(cardinality(p_photos), 0) <= 3
     and coalesce((select bool_and(x ~ ('^' || p_ws::text || '/[a-f0-9]{32}_m[.](webp|jpg)$')) from unnest(p_photos) x), true)
$$;
alter table public.cargo_parcels add column if not exists photos text[] not null default '{}';
alter table public.cargo_parcels drop constraint if exists cargo_parcels_photos_chk;
alter table public.cargo_parcels add constraint cargo_parcels_photos_chk check (public._cargo_photos_ok(workspace_id, photos));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cargo-photos', 'cargo-photos', true, 2097152, array['image/jpeg', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- первая папка в имени файла — кабинет карго
create or replace function public.cargo_photo_ok(p_name text, p_del boolean)
returns boolean language sql stable security definer set search_path = public as $$
  select case when coalesce(p_name, '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-f0-9]{32}_[mt][.](webp|jpg)$' then
    exists (select 1 from public.cargo_profiles f where f.workspace_id = split_part(p_name, '/', 1)::uuid)
    and coalesce(case when p_del then public.is_owner(split_part(p_name, '/', 1)::uuid) else public.is_member(split_part(p_name, '/', 1)::uuid) end, false)
  else false end
$$;
drop policy if exists "cargo-photos: read"   on storage.objects;
drop policy if exists "cargo-photos: insert" on storage.objects;
drop policy if exists "cargo-photos: delete" on storage.objects;
create policy "cargo-photos: read"   on storage.objects for select to authenticated using (bucket_id = 'cargo-photos' and public.cargo_photo_ok(name, false));
create policy "cargo-photos: insert" on storage.objects for insert to authenticated with check (bucket_id = 'cargo-photos' and public.cargo_photo_ok(name, false));
create policy "cargo-photos: delete" on storage.objects for delete to authenticated using (bucket_id = 'cargo-photos' and public.cargo_photo_ok(name, true));

-- 2. ДОСТАВКА --------------------------------------------------------------------------
alter table public.cargo_profiles
  add column if not exists delivery     boolean not null default false,
  add column if not exists delivery_fee numeric(12,2) not null default 0 check (delivery_fee >= 0);

create table if not exists public.cargo_deliveries (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_id    uuid not null references public.cargo_clients(id) on delete cascade,
  address      text not null check (char_length(address) between 3 and 300),
  phone        text check (char_length(phone) <= 30),
  note         text check (char_length(note) <= 300),
  fee          numeric(12,2) not null default 0 check (fee >= 0),
  status       text not null default 'new' check (status in ('new', 'out', 'done', 'cancel')),
  courier      uuid references auth.users(id) on delete set null,
  issue_id     uuid references public.cargo_issues(id) on delete set null,
  created_at   timestamptz not null default now(),
  out_at       timestamptz,
  done_at      timestamptz,
  told_at      timestamptz
);
create unique index if not exists cargo_deliveries_open_idx on public.cargo_deliveries (client_id) where status in ('new', 'out');
create index if not exists cargo_deliveries_ws_idx on public.cargo_deliveries (workspace_id, status, created_at desc);
create index if not exists cargo_deliveries_issue_idx on public.cargo_deliveries (issue_id) where issue_id is not null;
alter table public.cargo_deliveries enable row level security;
revoke all on public.cargo_deliveries from anon, authenticated;

-- открытая заявка клиента
create or replace function public._cargo_delivery_of(p_client uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', d.id, 'status', d.status, 'address', d.address, 'phone', d.phone, 'note', d.note, 'fee', d.fee, 'at', d.created_at)
    from public.cargo_deliveries d where d.client_id = p_client and d.status in ('new', 'out')
$$;

create or replace function public.cargo_delivery_ask(p_token text, p_address text, p_phone text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.cargo_clients; f public.cargo_profiles; d public.cargo_deliveries; a text := btrim(regexp_replace(coalesce(p_address, ''), '[[:space:]]+', ' ', 'g'));
begin
  select * into c from public.cargo_clients where p_token ~ '^[a-f0-9]{32}$' and token = p_token for update;
  if c.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into f from public.cargo_profiles where workspace_id = c.workspace_id;
  select * into d from public.cargo_deliveries where client_id = c.id and status in ('new', 'out');
  if d.status = 'out' then raise exception 'delivery_out' using errcode = 'P0001'; end if;
  if not f.delivery then raise exception 'delivery_off' using errcode = 'P0001'; end if;
  if char_length(a) not between 3 and 300 then raise exception 'bad_address' using errcode = '22023'; end if;
  if not exists (select 1 from public.cargo_parcels where client_id = c.id and status = 'arrived') then raise exception 'nothing' using errcode = 'P0001'; end if;
  if d.id is not null then
    update public.cargo_deliveries set address = a, phone = coalesce(nullif(left(btrim(p_phone), 30), ''), c.phone), note = nullif(left(btrim(p_note), 300), '') where id = d.id;
  else
    insert into public.cargo_deliveries (workspace_id, client_id, address, phone, note, fee)
    values (c.workspace_id, c.id, a, coalesce(nullif(left(btrim(p_phone), 30), ''), c.phone), nullif(left(btrim(p_note), 300), ''), f.delivery_fee);
    update public.cargo_clients set coming_at = null where id = c.id;
  end if;
  return public._cargo_delivery_of(c.id);
end $$;

-- отменить может сам клиент, пока курьер не выехал
create or replace function public.cargo_delivery_cancel(p_token text)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.cargo_deliveries d set status = 'cancel', done_at = now() from public.cargo_clients c
   where p_token ~ '^[a-f0-9]{32}$' and c.token = p_token and d.client_id = c.id and d.status = 'new';
  if not found then raise exception 'delivery_out' using errcode = 'P0001'; end if;
end $$;

create or replace function public.cargo_deliveries(p_ws uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._cargo_can(p_ws);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'status', q.status, 'address', q.address, 'phone', q.phone, 'note', q.note, 'fee', q.fee, 'at', q.created_at, 'out_at', q.out_at, 'done_at', q.done_at,
      'courier', case when q.courier is not null then public._cargo_who(q.courier) end, 'mine', q.courier is not distinct from auth.uid(), 'client_id', c.id, 'name', c.name, 'code', c.code,
      'n', z.n, 'due', z.due + q.fee, 'debt', greatest(public._cargo_debt(c.id), 0), 'cells', z.cells) order by array_position(array['new', 'out', 'done'], q.status), case when q.status = 'done' then null else q.created_at end, q.done_at desc), '[]')
    from (select * from public.cargo_deliveries where workspace_id = p_ws and status in ('new', 'out')
          union all (select * from public.cargo_deliveries where workspace_id = p_ws and status = 'done' order by done_at desc limit 20)) q
    join public.cargo_clients c on c.id = q.client_id
    cross join lateral (select count(*) n, coalesce(sum(public._cargo_base(p) + public._cargo_storage(p)), 0) due, coalesce(jsonb_agg(distinct p.shelf) filter (where p.shelf is not null), '[]') cells
                          from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived') z);
end $$;

create or replace function public.cargo_delivery_set(p_ws uuid, p_id uuid, p_do text)
returns void language plpgsql security definer set search_path = public as $$
declare d public.cargo_deliveries;
begin
  perform public._cargo_can(p_ws);
  select * into d from public.cargo_deliveries where id = p_id and workspace_id = p_ws for update;
  if d.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_do = 'take' and d.status = 'new' then
    if not exists (select 1 from public.cargo_parcels where client_id = d.client_id and status = 'arrived') then raise exception 'nothing' using errcode = 'P0001'; end if;
    update public.cargo_deliveries set status = 'out', courier = auth.uid(), out_at = now(), told_at = null where id = d.id;
  elsif p_do = 'back' and d.status = 'out' then update public.cargo_deliveries set status = 'new', courier = null, out_at = null, told_at = null where id = d.id;
  elsif p_do = 'cancel' and d.status = 'new' then update public.cargo_deliveries set status = 'cancel', done_at = now() where id = d.id;
  else raise exception 'delivery_changed' using errcode = 'P0001'; end if;   -- заявку уже взял другой сотрудник
end $$;

-- 3. ПРЕЖНИЕ ФУНКЦИИ: добавлены фото и доставка, остальное как было ----------------------------
create or replace function public._cargo_parcel_json(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'track', p.track, 'status', p.status, 'shelf', p.shelf, 'place', p.place, 'weight', p.weight, 'price', p.price,
    'due', public._cargo_base(p) + public._cargo_storage(p), 'storage', public._cargo_storage(p), 'no_storage', p.no_storage, 'free_until', public._cargo_free_until(p), 'lost', public._cargo_lost(p), 'dims', p.dims, 'photos', p.photos, 'pay_kg', public._cargo_pay_kg(p), 'title', p.title, 'claimed', p.claimed,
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
    'buyer', bw.name, 'discount', c.discount, 'delivery', public._cargo_delivery_of(c.id), 'self', c.self_joined, 'tg', exists (select 1 from public.cargo_tg_subs s where s.client_id = c.id),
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
    delivery     = case when p_data ? 'delivery' then (p_data->>'delivery')::boolean else delivery end,
    delivery_fee = case when p_data ? 'delivery_fee' then greatest(coalesce((p_data->>'delivery_fee')::numeric, 0), 0) else delivery_fee end,
    store_from   = case when p_data ? 'store_fee' and store_fee = 0 and coalesce((p_data->>'store_fee')::numeric, 0) > 0 then public._cargo_today(p_ws) else store_from end,
    store_fee    = case when p_data ? 'store_fee' then greatest(coalesce((p_data->>'store_fee')::numeric, 0), 0) else store_fee end,
    self_signup  = case when p_data ? 'self_signup' then (p_data->>'self_signup')::boolean else self_signup end
   where workspace_id = p_ws;
end $$;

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
    'remind', (select count(*) from public.cargo_clients c where c.workspace_id = p_ws and public._cargo_by_hand(c)
                and c.id in (select client_id from public.cargo_parcels where workspace_id = p_ws and status = 'arrived' and arrived_at < now() - interval '3 days'
                             union select client_id from public.cargo_issues where workspace_id = p_ws group by client_id having sum(due - paid) > 0)
                and public._cargo_remind_hand(c.id)),
    'deliveries', (select jsonb_build_object('new', count(*) filter (where status = 'new'), 'out', count(*) filter (where status = 'out')) from public.cargo_deliveries where workspace_id = p_ws),
    'lost', (select count(*) from public.cargo_parcels p where p.workspace_id = p_ws and p.status = 'transit' and public._cargo_lost(p)),
    'debt', (select coalesce(sum(due - paid), 0) from public.cargo_issues where workspace_id = p_ws),
    'coming', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'code', c.code, 'at', c.coming_at,
                 'cells', (select jsonb_agg(distinct jsonb_build_object('point', p.point_id, 'shelf', p.shelf)) from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived')) order by c.coming_at), '[]')
               from public.cargo_clients c where c.workspace_id = p_ws and c.coming_at > now() - interval '2 hours'
                and exists (select 1 from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived')),
    'buyers', (select coalesce(jsonb_agg(w.name order by l.created_at), '[]') from public.cargo_links l join public.workspaces w on w.id = l.buyer_ws where l.cargo_ws = p_ws));
end $$;

create or replace function public.cargo_issue(p_ws uuid, p_ids uuid[], p_paid numeric default 0, p_method text default 'cash', p_pin text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_client uuid; v_n int; v_clients int; v_due numeric; v_w numeric; v_issue uuid; v_pt uuid; x record; v_need boolean; v_pin text; d public.cargo_deliveries; v_fee numeric := 0;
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
  -- везёт курьер: доставка входит в сумму выдачи
  select * into d from public.cargo_deliveries where client_id = v_client and status in ('new', 'out') for update;
  if d.status = 'out' then v_fee := d.fee; v_due := v_due + v_fee; end if;
  update public.cargo_parcels p set storage = public._cargo_storage(p), billed = public._cargo_base(p) where p.id = any (p_ids);   -- после выдачи суммы не меняются
  insert into public.cargo_issues (workspace_id, client_id, point_id, n, weight, due, paid, method, by_user, no_pin, delivery)
  values (p_ws, v_client, v_pt, v_n, v_w, v_due, case when p_method = 'debt' then 0 else round(coalesce(p_paid, 0), 2) end, p_method, auth.uid(), v_need and p_pin = 'skip', v_fee) returning id into v_issue;
  for x in select id from public.cargo_parcels where id = any (p_ids) loop
    perform public._cargo_move(x.id, 'issued');
    update public.cargo_parcels set issue_id = v_issue where id = x.id;
  end loop;
  for x in select distinct order_id from public.cargo_parcels where id = any (p_ids) and order_id is not null loop
    perform public._cargo_sync_order(x.order_id, p_ws);
  end loop;
  if d.status = 'out' then update public.cargo_deliveries set status = 'done', done_at = now(), issue_id = v_issue where id = d.id;
  elsif d.id is not null and not exists (select 1 from public.cargo_parcels where client_id = v_client and status = 'arrived') then
    update public.cargo_deliveries set status = 'cancel', done_at = now() where id = d.id;   -- клиент пришёл сам и всё забрал
  end if;
  update public.cargo_clients set coming_at = null, pin = public._cargo_pin() where id = v_client;
  return jsonb_build_object('id', v_issue, 'n', v_n, 'due', v_due, 'client', public._cargo_client_json(v_client));
end $$;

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
    if exists (select 1 from public.cargo_issues where id = p.issue_id and close_id is not null) and not public.is_owner(p_ws) then
      raise exception 'cash_closed' using errcode = 'P0001';   -- деньги уже сданы: отменяет только владелец
    end if;
    for x in select id from public.cargo_parcels where issue_id = p.issue_id loop
      perform public._cargo_move(x.id, 'arrived');
      update public.cargo_parcels c set arrived_at = coalesce(p.arrived_at, now()), issued_at = null where c.id = x.id;
    end loop;
    update public.cargo_deliveries k set status = 'out', done_at = null, issue_id = null where k.issue_id = p.issue_id
       and not exists (select 1 from public.cargo_deliveries o where o.client_id = k.client_id and o.status in ('new', 'out'));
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

create or replace function public.cargo_client_page(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('cargo', w.name, 'logo', w.logo_path, 'phone', f.phone, 'code', c.code, 'name', c.name, 'currency', f.currency, 'tariff', f.tariff, 'store_fee', f.store_fee, 'tariff_air', f.tariff_air, 'discount', c.discount, 'delivery_on', f.delivery, 'delivery_fee', f.delivery_fee, 'delivery', public._cargo_delivery_of(c.id), 'my_phone', c.phone, 'pin', case when f.issue_pin then c.pin end,
    'cn_address', case when f.cn_address is not null then replace(f.cn_address, '{code}', c.code)
      else (select replace(case when position('{code}' in h.cn_address) > 0 then h.cn_address else h.cn_address || ' {code}' end, '{code}', c.code)
              from public.cargo_hub_links l join public.cargo_profiles h on h.workspace_id = l.hub_ws where l.cargo_ws = w.id and l.ok) end,
    'tg', exists (select 1 from public.cargo_tg_subs s where s.client_id = c.id),
    'debt', greatest(public._cargo_debt(c.id), 0),
    'coming', case when c.coming_at > now() - interval '2 hours' then c.coming_at end,
    'points', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'city', x.city, 'address', x.address, 'hours', x.hours, 'phone', x.phone) order by x.created_at), '[]') from public.cargo_points x where x.workspace_id = w.id and x.is_active),
    'parcels', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'track', p.track, 'status', p.status, 'title', p.title, 'photos', p.photos, 'weight', p.weight, 'point_id', p.point_id,
        'due', p.bs + p.st, 'storage', p.st, 'free_until', p.fu, 'cn_at', p.cn_at, 'sent_at', p.sent_at, 'arrived_at', p.arrived_at, 'issued_at', p.issued_at, 'created_at', p.created_at, 'eta', p.eta) order by p.created_at desc), '[]')
      from (select x.*, t.eta, public._cargo_base(x) bs, public._cargo_storage(x) st, public._cargo_free_until(x) fu from public.cargo_parcels x left join public.cargo_trips t on t.id = x.trip_id where x.client_id = c.id order by (x.status = 'issued'), x.created_at desc limit 200) p))
  from public.cargo_clients c join public.workspaces w on w.id = c.workspace_id join public.cargo_profiles f on f.workspace_id = w.id
  where p_token ~ '^[a-f0-9]{32}$' and c.token = p_token
$$;

create or replace function public.cargo_tell_claim(p_limit int default 20)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  with subs as (select distinct client_id from public.cargo_tg_subs), due as (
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
    union all
    -- курьер забрал посылки и едет к клиенту
    select c.id, 'courier', array_agg(p.id), array_agg(p.track order by p.arrived_at), null, null
      from public.cargo_deliveries d join public.cargo_clients c on c.id = d.client_id join public.cargo_parcels p on p.client_id = c.id and p.status = 'arrived'
     where d.status = 'out' and d.told_at is null and d.out_at between now() - interval '12 hours' and now() - interval '60 seconds'
       and c.buyer_ws is null and c.tell_tries < 5 and coalesce(c.tell_next, '-infinity') <= now() and exists (select 1 from public.cargo_tg_subs s where s.client_id = c.id)
     group by c.id
    union all
    -- посылка лежит 3 и 7 дней: напомнить
    select c.id, 'pickup', array_agg(p.id), array_agg(p.track order by p.arrived_at), (array_agg(p.point_id order by p.arrived_at desc))[1], null
      from subs join public.cargo_clients c on c.id = subs.client_id join public.cargo_parcels p on p.client_id = c.id and p.status = 'arrived'
     where c.buyer_ws is null and c.tell_tries < 5 and coalesce(c.tell_next, '-infinity') <= now() and public._cargo_day_hours(c.workspace_id) and public._cargo_need_pickup(c.id)
       and not exists (select 1 from public.cargo_deliveries d where d.client_id = c.id and d.status in ('new', 'out'))
     group by c.id
    union all
    select c.id, 'debt', '{}'::uuid[], '{}'::text[], c.point_id, null
      from subs join public.cargo_clients c on c.id = subs.client_id
     where c.buyer_ws is null and c.tell_tries < 5 and coalesce(c.tell_next, '-infinity') <= now() and public._cargo_day_hours(c.workspace_id) and public._cargo_need_debt(c.id)
  ), pick as (
    select distinct on (c.id) c.id, d.kind, d.ids, d.tracks, d.pt, d.eta from public.cargo_clients c join due d on d.id = c.id order by c.id, d.kind limit least(greatest(p_limit, 1), 50)
  ), lock as (
    update public.cargo_clients c set tell_next = now() + interval '2 minutes' from pick
     where c.id = pick.id and coalesce(c.tell_next, '-infinity') <= now() returning c.id
  )
  select coalesce(jsonb_agg(jsonb_build_object('client_id', c.id, 'kind', k.kind, 'ids', k.ids, 'tracks', k.tracks[1:5], 'n', cardinality(k.ids), 'eta', k.eta,
           'code', c.code, 'token', c.token, 'brand', w.name, 'currency', f.currency,
           'due', case when k.kind = 'debt' then public._cargo_debt(c.id) else (select coalesce(sum(public._cargo_base(p) + public._cargo_storage(p)), 0) from public.cargo_parcels p where p.id = any (k.ids))
             + case when k.kind = 'courier' then coalesce((select d.fee from public.cargo_deliveries d where d.client_id = c.id and d.status = 'out'), 0) else 0 end end,
           'store_fee', f.store_fee, 'free_until', (select min(public._cargo_free_until(p)) from public.cargo_parcels p where p.id = any (k.ids)), 'today', public._cargo_today(c.workspace_id),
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
    elsif p_kind = 'pickup' then
      update public.cargo_parcels set told_at = coalesce(told_at, now()) where id = any (p_ids) and client_id = p_client;
      perform public._cargo_reminded(p_client);
    elsif p_kind = 'courier' then update public.cargo_deliveries set told_at = now() where client_id = p_client and status = 'out';
    elsif p_kind = 'debt' then perform public._cargo_debt_told(p_client);
    elsif p_kind = 'cn' then update public.cargo_parcels set cn_told_at = now() where id = any (p_ids) and client_id = p_client;
    else update public.cargo_parcels set sent_told_at = now() where id = any (p_ids) and client_id = p_client; end if;
    update public.cargo_clients set tell_tries = 0, tell_next = null where id = p_client;
  else
    update public.cargo_clients set tell_tries = tell_tries + 1, tell_next = now() + make_interval(mins => power(2, least(tell_tries, 5))::int) where id = p_client;
  end if;
end $$;

create or replace function public.cargo_parcel_photo(p_ws uuid, p_id uuid, p_path text, p_add boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.cargo_parcels;
begin
  if p_add then perform public._cargo_can(p_ws); else perform public._cargo_own(p_ws); end if;
  select * into p from public.cargo_parcels where id = p_id and workspace_id = p_ws for update;
  if p.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_add then
    if cardinality(p.photos) >= 3 then raise exception 'photo_max' using errcode = 'P0001'; end if;
    if not public._cargo_photos_ok(p_ws, array[p_path]) or not exists (select 1 from storage.objects where bucket_id = 'cargo-photos' and name = p_path) then raise exception 'bad_photo' using errcode = '22023'; end if;
    update public.cargo_parcels set photos = array_append(array_remove(photos, p_path), p_path) where id = p.id;
  else update public.cargo_parcels set photos = array_remove(photos, p_path) where id = p.id; end if;
  return public._cargo_parcel_json(p.id);
end $$;

-- 4. ПРАВА ------------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['_cargo_photos_ok(uuid,text[])', 'cargo_photo_ok(text,boolean)', '_cargo_delivery_of(uuid)', 'cargo_delivery_ask(text,text,text,text)', 'cargo_delivery_cancel(text)',
      'cargo_deliveries(uuid)', 'cargo_delivery_set(uuid,uuid,text)', 'cargo_parcel_photo(uuid,uuid,text,boolean)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    if f like 'cargo\_delivery\_ask%' or f like 'cargo\_delivery\_cancel%' then execute 'grant execute on function public.' || f || ' to anon, authenticated';
    elsif f not like '\_%' then execute 'grant execute on function public.' || f || ' to authenticated'; end if;
  end loop;
end $$;

insert into public.schema_migrations (version, name) values (105, 'migration_105_cargo_delivery.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
