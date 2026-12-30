-- =====================================================
-- ФАЙЛ 103. КАРГО: КАССА, РАСХОДЫ, ПРИБЫЛЬ РЕЙСА, ОТЧЁТ ЗА МЕСЯЦ
--
--   • Касса: у каждого сотрудника видно, сколько наличных он принял и ещё не сдал. «Сдать кассу» — сколько должно быть,
--     сколько насчитали, разница. Владелец видит кассы всех и может принять кассу у сотрудника.
--   • Расходы: фура, растаможка, аренда, зарплата. Расход можно привязать к рейсу — тогда видна прибыль рейса.
--   • Отчёт за месяц (только владелец): выдано, получено, расходы, прибыль, по дням, рейсам и сотрудникам.
--
-- Наличные, принятые до этого файла, в кассу не попадают: считаем с дня запуска.
-- Запускать после файла 102. Повторный запуск безопасен. Существующие оплаты не меняет.
-- =====================================================
begin;

do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 102) then
    raise exception 'СТОП: сначала запустите файл 102. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 103) then
    raise exception 'СТОП: файл 103 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md.';
  end if;
end $$;

-- 1. ТАБЛИЦЫ ---------------------------------------------------------------------------
create table if not exists public.cargo_cash_closes (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id      uuid not null,                       -- чья касса
  by_user      uuid not null,                       -- кто закрыл
  expected     numeric(14,2) not null,
  counted      numeric(14,2) not null check (counted >= 0),
  n            int not null default 0,
  note         text check (char_length(note) <= 300),
  created_at   timestamptz not null default now()
);
create index if not exists cargo_cash_closes_ws_idx on public.cargo_cash_closes (workspace_id, created_at desc);

create table if not exists public.cargo_costs (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  trip_id      uuid references public.cargo_trips(id) on delete set null,
  kind         text not null check (kind in ('freight', 'customs', 'rent', 'salary', 'other')),
  amount       numeric(14,2) not null check (amount > 0),
  note         text check (char_length(note) <= 200),
  spent_on     date not null,
  by_user      uuid,
  created_at   timestamptz not null default now()
);
create index if not exists cargo_costs_ws_idx on public.cargo_costs (workspace_id, spent_on);
create index if not exists cargo_costs_trip_idx on public.cargo_costs (trip_id) where trip_id is not null;

alter table public.cargo_issues   add column if not exists close_id uuid references public.cargo_cash_closes(id) on delete set null;
alter table public.cargo_issues   add column if not exists no_pin boolean not null default false;   -- выдали без кода получения (файл 104)
alter table public.cargo_issues   add column if not exists delivery numeric(14,2) not null default 0;   -- сколько из суммы — доставка до двери (файл 105)
alter table public.cargo_profiles add column if not exists cash_from timestamptz not null default now();
create index if not exists cargo_issues_open_cash_idx on public.cargo_issues (workspace_id, by_user) where close_id is null and method = 'cash';

do $$
declare x text;
begin
  foreach x in array array['cargo_cash_closes', 'cargo_costs'] loop
    execute format('alter table public.%I enable row level security', x);
    execute format('revoke all on public.%I from anon, authenticated', x);
  end loop;
end $$;

-- 2. КАССА -----------------------------------------------------------------------------
create or replace function public._cargo_who(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(btrim(full_name), ''), '—') from public.profiles where user_id = p_user
$$;

create or replace function public._cargo_cash_of(p_ws uuid, p_user uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('user_id', p_user, 'name', public._cargo_who(p_user), 'cash', coalesce(sum(i.paid), 0), 'n', count(*), 'since', min(i.created_at))
    from public.cargo_issues i join public.cargo_profiles f on f.workspace_id = i.workspace_id
   where i.workspace_id = p_ws and i.by_user = p_user and i.method = 'cash' and i.paid > 0 and i.close_id is null and i.created_at >= f.cash_from
$$;

create or replace function public.cargo_cash(p_ws uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_own boolean;
begin
  perform public._cargo_can(p_ws);
  v_own := public.is_owner(p_ws);
  return jsonb_build_object('me', public._cargo_cash_of(p_ws, auth.uid()),
    'staff', case when v_own then (select coalesce(jsonb_agg(q.j order by (q.j->>'cash')::numeric desc), '[]') from (
        select public._cargo_cash_of(p_ws, u.id) j from (select distinct i.by_user id from public.cargo_issues i join public.cargo_profiles f on f.workspace_id = i.workspace_id
           where i.workspace_id = p_ws and i.method = 'cash' and i.paid > 0 and i.close_id is null and i.created_at >= f.cash_from and i.by_user <> auth.uid()) u) q) else '[]' end,
    'closes', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', public._cargo_who(k.user_id), 'by', case when k.by_user <> k.user_id then public._cargo_who(k.by_user) end,
          'expected', k.expected, 'counted', k.counted, 'n', k.n, 'note', k.note, 'at', k.created_at) order by k.created_at desc), '[]')
        from (select * from public.cargo_cash_closes where workspace_id = p_ws and (v_own or user_id = auth.uid()) order by created_at desc limit 20) k));
end $$;

-- p_expected — сколько было на экране: пока считали, могла пройти ещё одна оплата
create or replace function public.cargo_cash_close(p_ws uuid, p_counted numeric, p_expected numeric, p_note text default null, p_user uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_user uuid := coalesce(p_user, auth.uid()); v_sum numeric; v_n int; v_id uuid; v_ids uuid[];
begin
  perform public._cargo_can(p_ws);
  if v_user <> auth.uid() then perform public._cargo_own(p_ws); end if;
  if p_counted is null or p_counted < 0 then raise exception 'bad_payment' using errcode = '22023'; end if;
  select coalesce(sum(q.paid), 0), count(*), array_agg(q.id) into v_sum, v_n, v_ids from (
    select i.id, i.paid from public.cargo_issues i join public.cargo_profiles f on f.workspace_id = i.workspace_id
     where i.workspace_id = p_ws and i.by_user = v_user and i.method = 'cash' and i.paid > 0 and i.close_id is null and i.created_at >= f.cash_from
       for update of i) q;
  if v_n = 0 then raise exception 'cash_empty' using errcode = 'P0001'; end if;
  if v_sum <> round(coalesce(p_expected, -1), 2) then raise exception 'cash_changed' using errcode = 'P0001'; end if;
  insert into public.cargo_cash_closes (workspace_id, user_id, by_user, expected, counted, n, note)
  values (p_ws, v_user, auth.uid(), v_sum, round(p_counted, 2), v_n, nullif(left(btrim(coalesce(p_note, '')), 300), '')) returning id into v_id;
  update public.cargo_issues set close_id = v_id where id = any (v_ids);
  return public.cargo_cash(p_ws);
end $$;

-- 3. РАСХОДЫ (владелец) ------------------------------------------------------------------
create or replace function public.cargo_cost_save(p_ws uuid, p_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := p_id; v_kind text := p_data->>'kind'; v_sum numeric := round((p_data->>'amount')::numeric, 2); v_trip uuid := nullif(p_data->>'trip_id', '')::uuid;
        v_day date := coalesce(nullif(p_data->>'spent_on', '')::date, public._cargo_today(p_ws)); v_note text := nullif(left(btrim(coalesce(p_data->>'note', '')), 200), '');
begin
  perform public._cargo_own(p_ws);
  if v_sum is null or v_sum <= 0 or coalesce(v_kind, '') not in ('freight', 'customs', 'rent', 'salary', 'other') then raise exception 'bad_payment' using errcode = '22023'; end if;
  if v_trip is not null and not exists (select 1 from public.cargo_trips where id = v_trip and workspace_id = p_ws) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v is null then
    if (select count(*) from public.cargo_costs where workspace_id = p_ws and created_at > now() - interval '1 day') >= 500 then raise exception 'too_many' using errcode = 'P0001'; end if;
    insert into public.cargo_costs (workspace_id, trip_id, kind, amount, note, spent_on, by_user) values (p_ws, v_trip, v_kind, v_sum, v_note, v_day, auth.uid()) returning id into v;
  else
    update public.cargo_costs set trip_id = v_trip, kind = v_kind, amount = v_sum, note = v_note, spent_on = v_day where id = v and workspace_id = p_ws;
    if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  end if;
  return v;
end $$;

create or replace function public.cargo_cost_delete(p_ws uuid, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._cargo_own(p_ws);
  delete from public.cargo_costs where id = p_id and workspace_id = p_ws;
end $$;

-- 4. ПРИБЫЛЬ РЕЙСА И ОТЧЁТ (владелец) ----------------------------------------------------
create or replace function public._cargo_trip_money(p_trip uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', t.id, 'name', t.name, 'status', t.status, 'n', q.n, 'weight', q.w, 'income', q.s, 'no_weight', q.nw, 'cost', k.s, 'profit', q.s - k.s)
    from public.cargo_trips t
    cross join lateral (select count(*) n, coalesce(sum(p.weight), 0) w, coalesce(sum(public._cargo_base(p) + public._cargo_storage(p)), 0) s,
                               count(*) filter (where p.weight is null and p.price is null) nw from public.cargo_parcels p where p.trip_id = t.id) q
    cross join lateral (select coalesce(sum(amount), 0) s from public.cargo_costs where trip_id = t.id) k
   where t.id = p_trip
$$;

create or replace function public._cargo_cost_json(x public.cargo_costs)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', x.id, 'kind', x.kind, 'amount', x.amount, 'note', x.note, 'spent_on', x.spent_on, 'trip_id', x.trip_id, 'trip', (select name from public.cargo_trips where id = x.trip_id))
$$;

create or replace function public.cargo_trip_money(p_ws uuid, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._cargo_own(p_ws);
  if not exists (select 1 from public.cargo_trips where id = p_id and workspace_id = p_ws) then raise exception 'not_found' using errcode = 'P0002'; end if;
  return public._cargo_trip_money(p_id) || jsonb_build_object('costs', (select coalesce(jsonb_agg(public._cargo_cost_json(x) order by x.spent_on, x.created_at), '[]') from public.cargo_costs x where x.trip_id = p_id));
end $$;

create or replace function public.cargo_report(p_ws uuid, p_month date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tz text; d1 date; d2 date; a timestamptz; b timestamptz; v_due numeric; v_cost numeric;
begin
  perform public._cargo_own(p_ws);
  select coalesce(nullif(time_zone, ''), 'Asia/Bishkek') into tz from public.workspaces where id = p_ws;
  d1 := date_trunc('month', coalesce(p_month, public._cargo_today(p_ws)))::date; d2 := (d1 + interval '1 month')::date;
  a := d1::timestamp at time zone tz; b := d2::timestamp at time zone tz;
  select coalesce(sum(due), 0) into v_due from public.cargo_issues where workspace_id = p_ws and created_at >= a and created_at < b;
  select coalesce(sum(amount), 0) into v_cost from public.cargo_costs where workspace_id = p_ws and spent_on >= d1 and spent_on < d2;
  return jsonb_build_object('month', d1, 'income', v_due, 'cost', v_cost, 'profit', v_due - v_cost,
    'debt', (select coalesce(sum(greatest(q.d, 0)), 0) from (select sum(due - paid) d from public.cargo_issues where workspace_id = p_ws group by client_id) q),
    'no_pin', (select count(*) from public.cargo_issues where workspace_id = p_ws and no_pin and created_at >= a and created_at < b),
    'delivery', (select coalesce(sum(delivery), 0) from public.cargo_issues where workspace_id = p_ws and created_at >= a and created_at < b),
    'storage', (select coalesce(sum(p.storage), 0) from public.cargo_parcels p join public.cargo_issues i on i.id = p.issue_id where i.workspace_id = p_ws and i.created_at >= a and i.created_at < b),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('d', q.d, 'due', q.due, 'paid', q.paid, 'n', q.n) order by q.d), '[]') from (
        select (created_at at time zone tz)::date d, sum(due) due, sum(paid) paid, sum(n) n from public.cargo_issues where workspace_id = p_ws and created_at >= a and created_at < b group by 1) q),
    'costs', (select coalesce(jsonb_agg(public._cargo_cost_json(x) order by x.spent_on desc, x.created_at desc), '[]') from public.cargo_costs x where x.workspace_id = p_ws and x.spent_on >= d1 and x.spent_on < d2),
    'trips', (select coalesce(jsonb_agg(public._cargo_trip_money(t.id) order by coalesce(t.sent_at, t.created_at) desc), '[]') from public.cargo_trips t
        where t.workspace_id = p_ws and coalesce(t.sent_at, t.created_at) >= a and coalesce(t.sent_at, t.created_at) < b),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('name', public._cargo_who(q.by_user), 'n', q.n, 'cash', q.cash, 'transfer', q.tr) order by q.cash + q.tr desc), '[]') from (
        select by_user, sum(n) n, coalesce(sum(paid) filter (where method = 'cash'), 0) cash, coalesce(sum(paid) filter (where method = 'transfer'), 0) tr
          from public.cargo_issues where workspace_id = p_ws and created_at >= a and created_at < b group by by_user) q))
    || (select jsonb_build_object('n', coalesce(sum(n), 0), 'weight', coalesce(sum(weight), 0), 'cash', coalesce(sum(paid) filter (where method = 'cash'), 0), 'transfer', coalesce(sum(paid) filter (where method = 'transfer'), 0))
          from public.cargo_issues where workspace_id = p_ws and created_at >= a and created_at < b);
end $$;

-- 5. ОТМЕНА ВЫДАЧИ: сданную кассу сотрудник задним числом не меняет (остальное как в файле 95) -----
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

-- 6. ПРАВА ------------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['_cargo_who(uuid)', '_cargo_cash_of(uuid,uuid)', '_cargo_trip_money(uuid)', '_cargo_cost_json(public.cargo_costs)',
    'cargo_cash(uuid)', 'cargo_cash_close(uuid,numeric,numeric,text,uuid)', 'cargo_cost_save(uuid,uuid,jsonb)', 'cargo_cost_delete(uuid,uuid)', 'cargo_trip_money(uuid,uuid)', 'cargo_report(uuid,date)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    if f not like '\_%' then execute 'grant execute on function public.' || f || ' to authenticated'; end if;
  end loop;
end $$;

insert into public.schema_migrations (version, name) values (103, 'migration_103_cargo_money.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
