-- =====================================================
-- ФАЙЛ 102. КАРГО: НАПОМИНАНИЯ, ПЛАТА ЗА ХРАНЕНИЕ, ПОТЕРЯННЫЕ ПОСЫЛКИ
--
--   • Посылка лежит на пункте 3 и 7 дней — клиенту в Telegram уходит напоминание (одно на все его посылки).
--   • Долг — напоминание через 3 дня после последней выдачи или оплаты, дальше раз в 7 дней, не больше трёх.
--   • Пишем только с 10 до 20 часов по времени карго. Оба напоминания карго может выключить.
--   • Без Telegram — карго видит список «Напомнить» и отправляет готовый текст в WhatsApp.
--   • Плата за хранение: по умолчанию 0 (выключена). Начисляется за каждый день после бесплатных, при выдаче фиксируется.
--     Дни до включения платы не считаются. Для одной посылки её можно снять.
--   • Рейс приехал, а посылку не отсканировали — карго видит «Не нашлись».
--
-- ПОРЯДОК: сначала функция order-notify-worker (знает сообщения pickup и debt), потом этот файл, потом сайт.
-- Запускать после файла 101. Повторный запуск безопасен. Существующие посылки и деньги не меняет.
-- =====================================================
begin;

do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 101) then
    raise exception 'СТОП: сначала запустите файл 101. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 102) then
    raise exception 'СТОП: файл 102 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md.';
  end if;
end $$;

-- 1. ПОЛЯ ------------------------------------------------------------------------------
alter table public.cargo_profiles
  add column if not exists remind      boolean not null default true,
  add column if not exists remind_debt boolean not null default true,
  add column if not exists store_fee   numeric(12,2) not null default 0 check (store_fee >= 0),   -- за посылку в день
  add column if not exists store_from  date;                                                     -- когда плату включили
alter table public.cargo_parcels
  add column if not exists remind_n   int not null default 0,
  add column if not exists remind_at  timestamptz,
  add column if not exists storage    numeric(14,2),                    -- сколько взято за хранение (записывается при выдаче)
  add column if not exists billed     numeric(14,2),                    -- цена за вес на день выдачи: новый тариф старые выдачи не меняет
  add column if not exists no_storage boolean not null default false,   -- за хранение не брать
  add column if not exists lost_ok    boolean not null default false;   -- «разобрались», в «Не нашлись» не показывать
alter table public.cargo_clients
  add column if not exists debt_told_at timestamptz,
  add column if not exists debt_told_n  int not null default 0;

-- 2. ВНУТРЕННИЕ ПРАВИЛА ------------------------------------------------------------------
create or replace function public._cargo_today(p_ws uuid)
returns date language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce(nullif(time_zone, ''), 'Asia/Bishkek'))::date from public.workspaces where id = p_ws
$$;

create or replace function public._cargo_day_hours(p_ws uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select extract(hour from now() at time zone coalesce(nullif(time_zone, ''), 'Asia/Bishkek')) between 10 and 19 from public.workspaces where id = p_ws
$$;

-- последний бесплатный день; пусто — платы за хранение нет
create or replace function public._cargo_free_until(p public.cargo_parcels)
returns date language sql stable security definer set search_path = public as $$
  select greatest((p.arrived_at at time zone coalesce(nullif(w.time_zone, ''), 'Asia/Bishkek'))::date + f.free_days, f.store_from)
    from public.cargo_profiles f join public.workspaces w on w.id = f.workspace_id
   where f.workspace_id = p.workspace_id and f.store_fee > 0 and p.status = 'arrived' and p.arrived_at is not null and not p.no_storage
$$;

-- цена за вес (или своя цена посылки)
create or replace function public._cargo_base(p public.cargo_parcels)
returns numeric language sql stable security definer set search_path = public as $$
  select case when p.status = 'issued' and p.billed is not null then p.billed
    else coalesce(p.price, (select round(coalesce(p.weight, 0) * f.tariff, 2) from public.cargo_profiles f where f.workspace_id = p.workspace_id), 0) end
$$;

create or replace function public._cargo_storage(p public.cargo_parcels)
returns numeric language sql stable security definer set search_path = public as $$
  select case when p.status = 'issued' then coalesce(p.storage, 0)
    else coalesce((select f.store_fee * greatest(public._cargo_today(p.workspace_id) - public._cargo_free_until(p), 0) from public.cargo_profiles f where f.workspace_id = p.workspace_id), 0) end
$$;

-- рейс уже приехал (или давно должен был), а посылку никто не отсканировал
create or replace function public._cargo_lost(p public.cargo_parcels)
returns boolean language sql stable security definer set search_path = public as $$
  select p.status = 'transit' and not p.lost_ok and case when p.trip_id is null then coalesce(p.sent_at < now() - interval '30 days', false)
    else exists (select 1 from public.cargo_trips t where t.id = p.trip_id and (t.arrived_at < now() - interval '1 day' or t.eta < current_date - 3))
      or exists (select 1 from public.cargo_parcels x where x.trip_id = p.trip_id and x.status in ('arrived', 'issued') and x.arrived_at < now() - interval '1 day') end
$$;

create or replace function public._cargo_need_pickup(p_client uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.cargo_parcels p join public.cargo_profiles f on f.workspace_id = p.workspace_id and f.remind
                  where p.client_id = p_client and p.status = 'arrived' and p.arrived_at > now() - interval '14 days'
                    and ((p.remind_n < 1 and p.arrived_at < now() - interval '3 days') or (p.remind_n < 2 and p.arrived_at < now() - interval '7 days')))
     and not exists (select 1 from public.cargo_parcels p where p.client_id = p_client and p.status = 'arrived' and p.remind_at > now() - interval '2 days')
$$;

create or replace function public._cargo_need_debt(p_client uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select sum(i.due - i.paid) > 0 and max(i.created_at) < now() - interval '3 days'
                      and coalesce(c.debt_told_at < now() - interval '7 days', true)
                      and (c.debt_told_at is null or c.debt_told_at < max(i.created_at) or c.debt_told_n < 3)
                     from public.cargo_issues i where i.client_id = c.id), false)
    from public.cargo_clients c join public.cargo_profiles f on f.workspace_id = c.workspace_id and f.remind_debt where c.id = p_client
$$;

-- Telegram у клиента нет (или не доходит) — пишет сам карго
create or replace function public._cargo_by_hand(c public.cargo_clients)
returns boolean language sql stable security definer set search_path = public as $$
  select c.buyer_ws is null and (c.tell_tries >= 5 or not exists (select 1 from public.cargo_tg_subs s where s.client_id = c.id))
$$;

-- о прибытии ещё не сообщали — клиент в списке «Кому сообщить», второй раз не показываем
create or replace function public._cargo_remind_hand(p_client uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select (coalesce(public._cargo_need_pickup(p_client), false) or coalesce(public._cargo_need_debt(p_client), false))
     and not exists (select 1 from public.cargo_parcels p where p.client_id = p_client and p.status = 'arrived' and p.told_at is null)
$$;

create or replace function public._cargo_reminded(p_client uuid)
returns void language sql security definer set search_path = public as $$
  update public.cargo_parcels set remind_at = now(),
         remind_n = greatest(remind_n, case when arrived_at < now() - interval '7 days' then 2 when arrived_at < now() - interval '3 days' then 1 else 0 end)
   where client_id = p_client and status = 'arrived' and arrived_at < now() - interval '3 days'
$$;

create or replace function public._cargo_debt_told(p_client uuid)
returns void language sql security definer set search_path = public as $$
  update public.cargo_clients c set debt_told_at = now(),
         debt_told_n = case when c.debt_told_at < (select max(i.created_at) from public.cargo_issues i where i.client_id = c.id) then 1 else c.debt_told_n + 1 end
   where c.id = p_client
$$;

-- 3. КАРГО -----------------------------------------------------------------------------
-- сотрудник сам напомнил (WhatsApp, звонок)
create or replace function public.cargo_reminded(p_ws uuid, p_client uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._cargo_can(p_ws);
  if not exists (select 1 from public.cargo_clients where id = p_client and workspace_id = p_ws) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if public._cargo_need_debt(p_client) then perform public._cargo_debt_told(p_client); end if;
  perform public._cargo_reminded(p_client);
end $$;

-- не брать за хранение (или снова брать)
create or replace function public.cargo_storage_free(p_ws uuid, p_ids uuid[], p_free boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._cargo_can(p_ws);
  update public.cargo_parcels set no_storage = coalesce(p_free, true) where workspace_id = p_ws and id = any (p_ids) and status = 'arrived';
end $$;

-- потерянная посылка: разобрались
create or replace function public.cargo_lost_done(p_ws uuid, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._cargo_can(p_ws);
  update public.cargo_parcels set lost_ok = true where workspace_id = p_ws and id = p_id and status = 'transit';
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
end $$;

-- прежние функции: добавлены хранение, напоминания и «Не нашлись», остальное как было (файлы 95 и 97)
create or replace function public._cargo_parcel_json(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'track', p.track, 'status', p.status, 'shelf', p.shelf, 'place', p.place, 'weight', p.weight, 'price', p.price,
    'due', public._cargo_base(p) + public._cargo_storage(p), 'storage', public._cargo_storage(p), 'no_storage', p.no_storage, 'free_until', public._cargo_free_until(p), 'lost', public._cargo_lost(p), 'title', p.title, 'claimed', p.claimed,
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
    'lost', (select count(*) from public.cargo_parcels p where p.workspace_id = p_ws and p.status = 'transit' and public._cargo_lost(p)),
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
    remind       = case when p_data ? 'remind' then (p_data->>'remind')::boolean else remind end,
    remind_debt  = case when p_data ? 'remind_debt' then (p_data->>'remind_debt')::boolean else remind_debt end,
    store_from   = case when p_data ? 'store_fee' and store_fee = 0 and coalesce((p_data->>'store_fee')::numeric, 0) > 0 then public._cargo_today(p_ws) else store_from end,
    store_fee    = case when p_data ? 'store_fee' then greatest(coalesce((p_data->>'store_fee')::numeric, 0), 0) else store_fee end,
    self_signup  = case when p_data ? 'self_signup' then (p_data->>'self_signup')::boolean else self_signup end
   where workspace_id = p_ws;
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
       and (not coalesce((p_f->>'lost')::boolean, false) or (p.status = 'transit' and public._cargo_lost(p)))
       and (v_q = '' or position(v_q in lower(p.track)) > 0 or position(v_q in lower(coalesce(c.name, ''))) > 0 or position(v_q in lower(coalesce(c.code, ''))) > 0
            or position(v_q in lower(coalesce(p.title, ''))) > 0 or (char_length(v_q) >= 4 and position(v_q in coalesce(c.phone, '')) > 0))
  ), page as (select id, at from hit order by at desc, id limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0))
  select (select count(*) from hit), (select array_agg(id order by at desc, id) from page) into v_total, v_ids;
  return jsonb_build_object('total', v_total,
    'rows', (select coalesce(jsonb_agg(public._cargo_parcel_json(i) order by n), '[]') from unnest(v_ids) with ordinality u(i, n)));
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
              or (p_filter = 'remind' and public._cargo_by_hand(c) and public._cargo_remind_hand(c.id))
              or (p_filter = 'ready' and exists (select 1 from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived'))
              or (p_filter = 'tell' and c.buyer_ws is null and exists (select 1 from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived' and p.told_at is null)
                  and (c.tell_tries >= 5 or not exists (select 1 from public.cargo_tg_subs s where s.client_id = c.id)))))
    select jsonb_build_object('total', (select count(*) from hit),
      'rows', (select coalesce(jsonb_agg(public._cargo_client_json(z.id) order by z.created_at desc), '[]')
                 from (select * from hit order by created_at desc limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) z)));
end $$;

create or replace function public.cargo_issue(p_ws uuid, p_ids uuid[], p_paid numeric default 0, p_method text default 'cash')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_client uuid; v_n int; v_clients int; v_due numeric; v_w numeric; v_issue uuid; v_pt uuid; x record;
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
  update public.cargo_parcels p set storage = public._cargo_storage(p), billed = public._cargo_base(p) where p.id = any (p_ids);   -- после выдачи суммы не меняются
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

create or replace function public.cargo_told(p_ws uuid, p_client uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._cargo_can(p_ws);
  update public.cargo_parcels set told_at = now() where workspace_id = p_ws and client_id = p_client and status = 'arrived' and told_at is null;
  perform public._cargo_reminded(p_client);
end $$;

-- 4. СТРАНИЦА КЛИЕНТА И СООБЩЕНИЯ -------------------------------------------------------
create or replace function public.cargo_client_page(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('cargo', w.name, 'logo', w.logo_path, 'phone', f.phone, 'code', c.code, 'name', c.name, 'currency', f.currency, 'tariff', f.tariff, 'store_fee', f.store_fee,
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
    -- посылка лежит 3 и 7 дней: напомнить
    select c.id, 'pickup', array_agg(p.id), array_agg(p.track order by p.arrived_at), (array_agg(p.point_id order by p.arrived_at desc))[1], null
      from subs join public.cargo_clients c on c.id = subs.client_id join public.cargo_parcels p on p.client_id = c.id and p.status = 'arrived'
     where c.buyer_ws is null and c.tell_tries < 5 and coalesce(c.tell_next, '-infinity') <= now() and public._cargo_day_hours(c.workspace_id) and public._cargo_need_pickup(c.id)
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
           'due', case when k.kind = 'debt' then public._cargo_debt(c.id) else (select coalesce(sum(public._cargo_base(p) + public._cargo_storage(p)), 0) from public.cargo_parcels p where p.id = any (k.ids)) end,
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
    elsif p_kind = 'debt' then perform public._cargo_debt_told(p_client);
    elsif p_kind = 'cn' then update public.cargo_parcels set cn_told_at = now() where id = any (p_ids) and client_id = p_client;
    else update public.cargo_parcels set sent_told_at = now() where id = any (p_ids) and client_id = p_client; end if;
    update public.cargo_clients set tell_tries = 0, tell_next = null where id = p_client;
  else
    update public.cargo_clients set tell_tries = tell_tries + 1, tell_next = now() + make_interval(mins => power(2, least(tell_tries, 5))::int) where id = p_client;
  end if;
end $$;

-- 5. ПРАВА ------------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['_cargo_today(uuid)', '_cargo_day_hours(uuid)', '_cargo_free_until(public.cargo_parcels)', '_cargo_base(public.cargo_parcels)', '_cargo_storage(public.cargo_parcels)', '_cargo_lost(public.cargo_parcels)',
    '_cargo_need_pickup(uuid)', '_cargo_need_debt(uuid)', '_cargo_by_hand(public.cargo_clients)', '_cargo_remind_hand(uuid)', '_cargo_reminded(uuid)', '_cargo_debt_told(uuid)',
    'cargo_reminded(uuid,uuid)', 'cargo_storage_free(uuid,uuid[],boolean)', 'cargo_lost_done(uuid,uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    if f not like '\_%' then execute 'grant execute on function public.' || f || ' to authenticated'; end if;
  end loop;
end $$;

insert into public.schema_migrations (version, name) values (102, 'migration_102_cargo_remind.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
