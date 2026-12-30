-- =====================================================
-- ФАЙЛ 108. КАРГО: ХОЗЯИН ПО НАКЛЕЙКЕ, ОПЛАТА ПО QR
--
--   • cargo_sticker(карго, коды) — чьи это коды. Текст с фото читает телефон сотрудника (js/cargosticker.js), сюда приходят
--     только похожие на код кусочки: «0SH-1O1» находит OSH-101 (буквы и цифры, которые путает чтение, считаются одинаковыми).
--   • Оплата: владелец указывает ссылку или QR своего банка (cargo_pay_setup). Клиент видит сумму, платит в банке и жмёт
--     «Я оплатил» (cargo_pay_claim). Сотрудник сверяет с банком и подтверждает (cargo_pay_decide) — долг уменьшается.
--     Деньги идут прямо карго, сайт их не проводит. Банк сам ничего не сообщает: для этого нужен договор с банком.
--   • Предоплата: заплатили до выдачи — долг меньше нуля, при выдаче сумма уменьшается.
--
-- Запускать после файла 107. Повторный запуск безопасен.
-- =====================================================
begin;

do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 107) then
    raise exception 'СТОП: сначала запустите файл 107. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 108) then
    raise exception 'СТОП: файл 108 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md.';
  end if;
end $$;

alter table public.cargo_profiles add column if not exists pay_link text check (pay_link is null or (char_length(pay_link) <= 500 and pay_link ~ '^https://[^[:space:]"<>]{4,}$'));
alter table public.cargo_profiles add column if not exists pay_name text check (pay_name is null or char_length(pay_name) <= 120);
alter table public.cargo_profiles add column if not exists pay_qr text;   -- картинка QR в хранилище cargo-photos

create table if not exists public.cargo_payments (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id    uuid not null references public.cargo_clients (id) on delete cascade,
  amount       numeric(14,2) not null check (amount > 0),
  sender       text check (sender is null or char_length(sender) <= 80),
  status       text not null default 'new' check (status in ('new', 'ok', 'no', 'off')),
  by_user      uuid,
  issue_id     uuid references public.cargo_issues (id) on delete set null,
  created_at   timestamptz not null default now(),
  done_at      timestamptz
);
create unique index if not exists cargo_payments_one_idx on public.cargo_payments (client_id) where status = 'new';
create index if not exists cargo_payments_ws_idx on public.cargo_payments (workspace_id, created_at desc);
create index if not exists cargo_payments_client_idx on public.cargo_payments (client_id, created_at desc);
alter table public.cargo_payments enable row level security;   -- правил нет: доступ только через функции
revoke all on public.cargo_payments from public, anon, authenticated;

-- 1. ХОЗЯИН ПО НАКЛЕЙКЕ ----------------------------------------------------------------
-- буквы, которые при чтении с фото похожи на цифры
create or replace function public._cargo_look(p text)
returns text language sql immutable set search_path = public as $$
  select translate(upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9-]', '', 'g')), 'OQDILZSBG', '000112586')
$$;

create or replace function public.cargo_sticker(p_ws uuid, p_codes text[], p_hub boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare cand uuid[];
begin
  if p_hub then cand := public._cargo_hub(p_ws); else perform public._cargo_can(p_ws); cand := array[p_ws]; end if;
  if coalesce(cardinality(p_codes), 0) > 40 then raise exception 'bad_code' using errcode = '22023'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'cargo_id', c.workspace_id, 'cargo', w.name, 'city', public._cargo_city(c.workspace_id, c.id)) order by c.code), '[]')
    from (select cc.* from public.cargo_clients cc
           where cc.workspace_id = any (cand) and public._cargo_look(cc.code) in (select public._cargo_look(x) from unnest(p_codes) x where char_length(x) between 3 and 20) limit 10) c
    join public.workspaces w on w.id = c.workspace_id);
end $$;

-- 2. ОПЛАТА ----------------------------------------------------------------------------
create or replace function public.cargo_pay_setup(p_ws uuid, p_link text, p_name text, p_qr text)
returns void language plpgsql security definer set search_path = public as $$
declare l text := nullif(btrim(p_link), ''); q text := nullif(btrim(p_qr), '');
begin
  perform public._cargo_own(p_ws);   -- куда идут деньги, решает только владелец
  if l is not null and (char_length(l) > 500 or l !~ '^https://[^[:space:]"<>]{4,}$') then raise exception 'bad_link' using errcode = '22023'; end if;
  if q is not null and (not public._cargo_photos_ok(p_ws, array[q]) or not exists (select 1 from storage.objects where bucket_id = 'cargo-photos' and name = q)) then raise exception 'bad_photo' using errcode = '22023'; end if;
  update public.cargo_profiles set pay_link = l, pay_name = nullif(left(btrim(p_name), 120), ''), pay_qr = q where workspace_id = p_ws;
end $$;

-- сколько клиенту платить сейчас: долг + посылки на выдаче + курьер в пути
create or replace function public._cargo_owe(p_client uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select greatest(public._cargo_debt(p_client)
    + coalesce((select sum(public._cargo_base(p) + public._cargo_storage(p)) from public.cargo_parcels p where p.client_id = p_client and p.status = 'arrived'), 0)
    + coalesce((select sum(d.fee) from public.cargo_deliveries d where d.client_id = p_client and d.status = 'out'), 0), 0)
$$;

create or replace function public.cargo_pay_info(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('owe', public._cargo_owe(c.id), 'link', f.pay_link, 'name', f.pay_name, 'qr', f.pay_qr,
    'claim', (select jsonb_build_object('status', x.status, 'amount', x.amount, 'at', x.created_at) from public.cargo_payments x
               where x.client_id = c.id and (x.status = 'new' or x.status in ('ok', 'no') and x.done_at > now() - interval '3 days') order by x.created_at desc limit 1))
  from public.cargo_clients c join public.cargo_profiles f on f.workspace_id = c.workspace_id
  where p_token ~ '^[a-f0-9]{32}$' and c.token = p_token and c.buyer_ws is null
$$;

-- p_amount = null — передумал
create or replace function public.cargo_pay_claim(p_token text, p_amount numeric, p_sender text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.cargo_clients; f public.cargo_profiles; s text := nullif(left(btrim(regexp_replace(coalesce(p_sender, ''), '[[:space:]]+', ' ', 'g')), 80), '');
begin
  select * into c from public.cargo_clients where p_token ~ '^[a-f0-9]{32}$' and token = p_token and buyer_ws is null for update;
  if c.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_amount is null then
    update public.cargo_payments set status = 'off', done_at = now() where client_id = c.id and status = 'new';
    return public.cargo_pay_info(p_token);
  end if;
  select * into f from public.cargo_profiles where workspace_id = c.workspace_id;
  if f.pay_link is null and f.pay_qr is null then raise exception 'pay_off' using errcode = 'P0001'; end if;
  if not (p_amount > 0 and p_amount < 1000000000) or round(p_amount, 2) = 0 then raise exception 'bad_payment' using errcode = '22023'; end if;
  update public.cargo_payments set amount = round(p_amount, 2), sender = s where client_id = c.id and status = 'new';
  if not found then
    if (select count(*) from public.cargo_payments where client_id = c.id and created_at > now() - interval '1 day') >= 10 then raise exception 'too_many' using errcode = 'P0001'; end if;
    insert into public.cargo_payments (workspace_id, client_id, amount, sender) values (c.workspace_id, c.id, round(p_amount, 2), s);
  end if;
  return public.cargo_pay_info(p_token);
end $$;

create or replace function public.cargo_pay_decide(p_ws uuid, p_id uuid, p_ok boolean, p_amount numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.cargo_payments; v_issue uuid; v_sum numeric;
begin
  perform public._cargo_can(p_ws);
  select * into x from public.cargo_payments where id = p_id and workspace_id = p_ws for update;
  if x.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if x.status <> 'new' then raise exception 'pay_done' using errcode = 'P0001'; end if;   -- второй сотрудник уже ответил
  v_sum := round(coalesce(p_amount, x.amount), 2);
  if p_ok then
    if not (v_sum > 0 and v_sum < 1000000000) then raise exception 'bad_payment' using errcode = '22023'; end if;
    insert into public.cargo_issues (workspace_id, client_id, paid, method, by_user) values (p_ws, x.client_id, v_sum, 'transfer', auth.uid()) returning id into v_issue;
  end if;
  update public.cargo_payments set status = case when p_ok then 'ok' else 'no' end, amount = case when p_ok then v_sum else amount end, by_user = auth.uid(), done_at = now(), issue_id = v_issue where id = x.id;
  return public._cargo_client_json(x.client_id);
end $$;

-- 3. ГЛАВНАЯ КАРГО И СТРАНИЦА КЛИЕНТА (изменены строки debt и pays) -----------------------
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
    'debt', (select coalesce(sum(greatest(q.n, 0)), 0) from (select sum(due - paid) n from public.cargo_issues where workspace_id = p_ws group by client_id) q),   -- предоплата одного не прячет долг другого
    'pays', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'client_id', x.client_id, 'code', c.code, 'name', c.name, 'amount', x.amount, 'sender', x.sender, 'at', x.created_at) order by x.created_at), '[]')
               from public.cargo_payments x join public.cargo_clients c on c.id = x.client_id where x.workspace_id = p_ws and x.status = 'new'),
    'coming', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'code', c.code, 'at', c.coming_at,
                 'cells', (select jsonb_agg(distinct jsonb_build_object('point', p.point_id, 'shelf', p.shelf)) from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived')) order by c.coming_at), '[]')
               from public.cargo_clients c where c.workspace_id = p_ws and c.coming_at > now() - interval '2 hours'
                and exists (select 1 from public.cargo_parcels p where p.client_id = c.id and p.status = 'arrived')),
    'buyers', (select coalesce(jsonb_agg(w.name order by l.created_at), '[]') from public.cargo_links l join public.workspaces w on w.id = l.buyer_ws where l.cargo_ws = p_ws));
end $$;

create or replace function public.cargo_client_page(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('cargo', w.name, 'logo', w.logo_path, 'phone', f.phone, 'code', c.code, 'name', c.name, 'currency', f.currency, 'tariff', f.tariff, 'store_fee', f.store_fee, 'tariff_air', f.tariff_air, 'discount', c.discount, 'delivery_on', f.delivery, 'delivery_fee', f.delivery_fee, 'delivery', public._cargo_delivery_of(c.id), 'my_phone', c.phone, 'pin', case when f.issue_pin then c.pin end,
    'cn_address', replace(replace(a.address, '{code}', c.code), '{name}', c.name), 'cn_raw', a.address, 'cn_phone', a.phone,
    'tg', exists (select 1 from public.cargo_tg_subs s where s.client_id = c.id),
    'debt', public._cargo_debt(c.id),   -- меньше нуля: клиент заплатил заранее
    'coming', case when c.coming_at > now() - interval '2 hours' then c.coming_at end,
    'points', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'city', x.city, 'address', x.address, 'hours', x.hours, 'phone', x.phone) order by x.created_at), '[]') from public.cargo_points x where x.workspace_id = w.id and x.is_active),
    'parcels', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'track', p.track, 'status', p.status, 'title', p.title, 'photos', p.photos, 'weight', p.weight, 'point_id', p.point_id,
        'due', p.bs + p.st, 'storage', p.st, 'free_until', p.fu, 'cn_at', p.cn_at, 'sent_at', p.sent_at, 'arrived_at', p.arrived_at, 'issued_at', p.issued_at, 'created_at', p.created_at, 'eta', p.eta) order by p.created_at desc), '[]')
      from (select x.*, t.eta, public._cargo_base(x) bs, public._cargo_storage(x) st, public._cargo_free_until(x) fu from public.cargo_parcels x left join public.cargo_trips t on t.id = x.trip_id where x.client_id = c.id order by (x.status = 'issued'), x.created_at desc limit 200) p))
  from public.cargo_clients c join public.workspaces w on w.id = c.workspace_id join public.cargo_profiles f on f.workspace_id = w.id left join lateral public._cargo_cn(w.id) a on true
  where p_token ~ '^[a-f0-9]{32}$' and c.token = p_token
$$;

-- 4. ПРАВА ------------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['_cargo_look(text)', '_cargo_owe(uuid)', 'cargo_sticker(uuid,text[],boolean)', 'cargo_pay_setup(uuid,text,text,text)', 'cargo_pay_decide(uuid,uuid,boolean,numeric)', 'cargo_home(uuid)',
                           'cargo_pay_info(text)', 'cargo_pay_claim(text,numeric,text)', 'cargo_client_page(text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    if f not like '\_%' then execute 'grant execute on function public.' || f || ' to authenticated'; end if;
    if f ~ '^cargo_(pay_info|pay_claim|client_page)' then execute 'grant execute on function public.' || f || ' to anon'; end if;   -- доступ по секретной ссылке клиента
  end loop;
end $$;

insert into public.schema_migrations (version, name) values (108, 'migration_108_cargo_auto.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
