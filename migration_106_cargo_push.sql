-- =====================================================
-- ФАЙЛ 106. КАРГО: УВЕДОМЛЕНИЯ НА ТЕЛЕФОН КЛИЕНТА
--
--   • Клиент карго нажимает «Включить» на своей странице, и сообщения о посылках приходят на телефон, даже когда сайт закрыт.
--     Аккаунт и Telegram не нужны. Если включены и Telegram, и телефон, сообщение придёт в оба места.
--   • Адрес телефона принимаем только от настоящих служб уведомлений (Google, Apple, Mozilla, Microsoft), до 5 устройств на клиента.
--   • Рассылает order-notify-worker той же очередью, что и Telegram; ключи — из push_keys (файл 43).
--
-- Запускать после файла 105. Повторный запуск безопасен. Сначала обновите функцию order-notify-worker.
-- =====================================================
begin;

do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 105) then
    raise exception 'СТОП: сначала запустите файл 105. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 106) then
    raise exception 'СТОП: файл 106 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md.';
  end if;
end $$;

-- 1. ПОДПИСКИ --------------------------------------------------------------------------
create table if not exists public.cargo_push_subs (
  client_id  uuid not null references public.cargo_clients(id) on delete cascade,
  endpoint   text not null check (char_length(endpoint) <= 1000),
  p256dh     text not null check (char_length(p256dh) between 20 and 200),
  auth       text not null check (char_length(auth) between 8 and 100),
  lang       text not null default 'ru',
  created_at timestamptz not null default now(),
  primary key (client_id, endpoint)
);
alter table public.cargo_push_subs enable row level security;
revoke all on public.cargo_push_subs from anon, authenticated;

create or replace function public.cargo_push_on(p_token text, p_endpoint text, p_p256dh text, p_auth text, p_lang text default 'ru')
returns void language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  select id into v from public.cargo_clients where p_token ~ '^[a-f0-9]{32}$' and token = p_token for update;
  if v is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  -- сервер сам обращается по этому адресу, поэтому чужие адреса не принимаем
  if coalesce(p_endpoint, '') !~ '^https://(fcm[.]googleapis[.]com|([a-z0-9-]+[.])*push[.]services[.]mozilla[.]com|([a-z0-9-]+[.])*push[.]apple[.]com|([a-z0-9-]+[.])*notify[.]windows[.]com)/[^[:space:]]+$'
     or coalesce(p_p256dh, '') !~ '^[A-Za-z0-9_=+/-]{20,200}$' or coalesce(p_auth, '') !~ '^[A-Za-z0-9_=+/-]{8,100}$' then
    raise exception 'bad_push' using errcode = '22023';
  end if;
  insert into public.cargo_push_subs (client_id, endpoint, p256dh, auth, lang)
  values (v, p_endpoint, p_p256dh, p_auth, case when p_lang in ('ru', 'en', 'zh') then p_lang else 'ru' end)
  on conflict (client_id, endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang, created_at = now();
  delete from public.cargo_push_subs where client_id = v and endpoint in (select endpoint from public.cargo_push_subs where client_id = v and endpoint <> p_endpoint order by created_at desc offset 4);
  update public.cargo_clients set tell_tries = 0, tell_next = null where id = v and tell_tries >= 5;   -- раньше не доходило, теперь есть куда
end $$;

create or replace function public.cargo_push_off(p_token text, p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.cargo_push_subs s using public.cargo_clients c
   where p_token ~ '^[a-f0-9]{32}$' and c.token = p_token and s.client_id = c.id and s.endpoint = p_endpoint
$$;

-- сообщения доходят сами: в Telegram или на телефон
create or replace function public._cargo_reach(p_client uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.cargo_tg_subs where client_id = p_client) or exists (select 1 from public.cargo_push_subs where client_id = p_client)
$$;

-- 2. ПРЕЖНИЕ ФУНКЦИИ: «есть Telegram» → «есть Telegram или телефон», остальное как было ----------------
create or replace function public._cargo_by_hand(c public.cargo_clients)
returns boolean language sql stable security definer set search_path = public as $$
  select c.buyer_ws is null and (c.tell_tries >= 5 or not public._cargo_reach(c.id))
$$;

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
              or (p_filter = 'remind' and public._cargo_by_hand(c) and public._cargo_remind_hand(c.id))
              or (p_filter = 'ready' and exists (select 1 from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived'))
              or (p_filter = 'tell' and c.buyer_ws is null and exists (select 1 from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived' and p.told_at is null)
                  and (c.tell_tries >= 5 or not public._cargo_reach(c.id)))))
    select jsonb_build_object('total', (select count(*) from hit),
      'rows', (select coalesce(jsonb_agg(public._cargo_client_json(z.id) order by z.created_at desc), '[]')
                 from (select * from hit order by created_at desc limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) z)));
end $$;

create or replace function public._cargo_client_json(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'phone', c.phone, 'note', c.note, 'token', c.token, 'point_id', c.point_id,
    'buyer', bw.name, 'discount', c.discount, 'delivery', public._cargo_delivery_of(c.id), 'self', c.self_joined, 'tg', public._cargo_reach(c.id),
    'debt', public._cargo_debt(c.id), 'created_at', c.created_at,
    'ready', (select count(*) from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived'),
    'coming', (select count(*) from public.cargo_parcels p where p.client_id = c.id and p.status in ('expected', 'cn', 'transit')))
  from public.cargo_clients c left join public.workspaces bw on bw.id = c.buyer_ws where c.id = p_id
$$;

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
                and (c.tell_tries >= 5 or not public._cargo_reach(c.id))),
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

create or replace function public.cargo_tell_claim(p_limit int default 20)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  with subs as (select client_id from public.cargo_tg_subs union select client_id from public.cargo_push_subs), due as (
    select c.id, 'arrived' kind, array_agg(p.id) ids, array_agg(p.track order by p.arrived_at) tracks, (array_agg(p.point_id order by p.arrived_at desc))[1] pt, null::date eta
      from public.cargo_clients c join public.cargo_parcels p on p.client_id = c.id and p.status = 'arrived' and p.told_at is null and p.arrived_at > now() - interval '3 days'
     where c.buyer_ws is null and c.tell_tries < 5 and coalesce(c.tell_next, '-infinity') <= now() and public._cargo_reach(c.id)
     group by c.id having max(p.arrived_at) <= now() - interval '90 seconds' or min(p.arrived_at) <= now() - interval '10 minutes'
    union all
    select c.id, 'transit', array_agg(p.id), array_agg(p.track order by p.sent_at), null, max(t.eta)
      from public.cargo_clients c join public.cargo_parcels p on p.client_id = c.id and p.status = 'transit' and p.sent_told_at is null and p.sent_at > now() - interval '3 days'
      join public.cargo_profiles f on f.workspace_id = c.workspace_id and f.tell_transit left join public.cargo_trips t on t.id = p.trip_id
     where c.buyer_ws is null and c.tell_tries < 5 and coalesce(c.tell_next, '-infinity') <= now() and public._cargo_reach(c.id)
     group by c.id having max(p.sent_at) <= now() - interval '90 seconds' or min(p.sent_at) <= now() - interval '10 minutes'
    union all
    -- товар принят на складе в Китае
    select c.id, 'cn', array_agg(p.id), array_agg(p.track order by p.cn_at), null, null
      from public.cargo_clients c join public.cargo_parcels p on p.client_id = c.id and p.status = 'cn' and p.cn_told_at is null and p.cn_at > now() - interval '3 days'
      join public.cargo_profiles f on f.workspace_id = c.workspace_id and f.tell_transit
     where c.buyer_ws is null and c.tell_tries < 5 and coalesce(c.tell_next, '-infinity') <= now() and public._cargo_reach(c.id)
     group by c.id having max(p.cn_at) <= now() - interval '90 seconds' or min(p.cn_at) <= now() - interval '10 minutes'
    union all
    -- курьер забрал посылки и едет к клиенту
    select c.id, 'courier', array_agg(p.id), array_agg(p.track order by p.arrived_at), null, null
      from public.cargo_deliveries d join public.cargo_clients c on c.id = d.client_id join public.cargo_parcels p on p.client_id = c.id and p.status = 'arrived'
     where d.status = 'out' and d.told_at is null and d.out_at between now() - interval '12 hours' and now() - interval '60 seconds'
       and c.buyer_ws is null and c.tell_tries < 5 and coalesce(c.tell_next, '-infinity') <= now() and public._cargo_reach(c.id)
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
           'chats', (select jsonb_agg(jsonb_build_object('chat_id', s.chat_id, 'lang', s.lang)) from public.cargo_tg_subs s where s.client_id = c.id),
           'push', (select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'lang', s.lang)) from public.cargo_push_subs s where s.client_id = c.id))), '[]')
    into v from pick k join lock on lock.id = k.id join public.cargo_clients c on c.id = k.id
    join public.workspaces w on w.id = c.workspace_id join public.cargo_profiles f on f.workspace_id = c.workspace_id;
  return v;
end $$;

create or replace function public.cargo_tell_finish(p_client uuid, p_kind text, p_ids uuid[], p_ok boolean, p_dead text[] default '{}')
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.cargo_tg_subs where client_id = p_client and chat_id = any (coalesce(p_dead, '{}'));
  delete from public.cargo_push_subs where client_id = p_client and endpoint = any (coalesce(p_dead, '{}'));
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

-- 3. ПРАВА ------------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['_cargo_reach(uuid)', 'cargo_push_on(text,text,text,text,text)', 'cargo_push_off(text,text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    if f not like '\_%' then execute 'grant execute on function public.' || f || ' to anon, authenticated'; end if;
  end loop;
end $$;
grant execute on function public.push_public_key() to anon;   -- открытый ключ не секретный, клиент карго входит без аккаунта

insert into public.schema_migrations (version, name) values (106, 'migration_106_cargo_push.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
