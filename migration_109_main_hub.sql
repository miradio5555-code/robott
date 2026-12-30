-- =====================================================
-- ФАЙЛ 109. ОДИН СКЛАД В КИТАЕ НА ВСЕ ПУНКТЫ ВЫДАЧИ
--
--   • Главный склад — один общий склад платформы (cargo_profiles.is_main). Его отмечает администратор: admin_main_hub.
--     Новое карго само просится к нему: хозяин склада нажимает «Подключить». Включил hub_auto — подключаются сразу.
--     Код склада вписывать больше не нужно. У кого указан свой адрес в Китае, того не трогаем.
--   • Валюта нового карго — по его стране (KZ → KZT), раньше у всех стояли сомы.
--   • Начало кода не может совпасть у двух карго одного склада, даже если его поменяли в настройках.
--   • Клиент выбирает страну, город и пункт: cargo_list отдаёт страну и номер пункта, cargo_join_me запоминает пункт.
--   • cargo_hub_send_all — отправить все собранные города разом: у каждого карго свой рейс.
--
-- Запускать после файла 108. Повторный запуск безопасен. Никакие посылки, клиенты и коды не меняются.
-- =====================================================
begin;

do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 108) then
    raise exception 'СТОП: сначала запустите файл 108. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 109) then
    raise exception 'СТОП: файл 109 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md.';
  end if;
end $$;

alter table public.cargo_profiles add column if not exists is_main  boolean not null default false;   -- главный склад платформы
alter table public.cargo_profiles add column if not exists hub_auto boolean not null default false;   -- подключать карго без подтверждения
create unique index if not exists cargo_profiles_main_idx on public.cargo_profiles (is_main) where is_main;

-- 1. НОВОЕ КАРГО ---------------------------------------------------------------------------
create or replace function public._cargo_new_profile()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_cur text;
begin
  select case w.country when 'KZ' then 'KZT' when 'UZ' then 'UZS' when 'TJ' then 'TJS' when 'RU' then 'RUB' when 'TR' then 'TRY' when 'AE' then 'AED' when 'AZ' then 'AZN'
      when 'GE' then 'GEL' when 'AM' then 'AMD' when 'BY' then 'BYN' when 'MN' then 'MNT' when 'TM' then 'TMT' when 'UA' then 'UAH' when 'VN' then 'VND' when 'CN' then 'CNY' end
    into v_cur from public.workspaces w where w.id = new.workspace_id;
  if v_cur is not null and new.currency = 'KGS' then new.currency := v_cur; end if;
  return new;
end $$;
drop trigger if exists cargo_new_profile on public.cargo_profiles;
create trigger cargo_new_profile before insert on public.cargo_profiles for each row execute function public._cargo_new_profile();

create or replace function public._cargo_to_main()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.cargo_hub_links (cargo_ws, hub_ws, ok)
  select new.workspace_id, h.workspace_id, h.hub_auto from public.cargo_profiles h where h.is_main and h.is_hub and h.workspace_id <> new.workspace_id
  on conflict (cargo_ws) do nothing;
  return null;
end $$;
drop trigger if exists cargo_to_main on public.cargo_profiles;
create trigger cargo_to_main after insert on public.cargo_profiles for each row execute function public._cargo_to_main();

-- начало кода у карго одного склада разное; закрытый склад — не главный
create or replace function public._cargo_profile_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_hub uuid;
begin
  if not new.is_hub then new.is_main := false; new.hub_auto := false; end if;
  if new.prefix is distinct from old.prefix then
    v_hub := case when new.is_hub then new.workspace_id else (select hub_ws from public.cargo_hub_links where cargo_ws = new.workspace_id) end;
    if v_hub is not null and exists (select 1 from public.cargo_profiles f where f.prefix = new.prefix and f.workspace_id <> new.workspace_id
         and (f.workspace_id = v_hub or f.workspace_id in (select cargo_ws from public.cargo_hub_links where hub_ws = v_hub))) then
      raise exception 'prefix_taken' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists cargo_profile_guard on public.cargo_profiles;
create trigger cargo_profile_guard before update on public.cargo_profiles for each row execute function public._cargo_profile_guard();

-- 2. ГЛАВНЫЙ СКЛАД (администратор) ------------------------------------------------------------
create or replace function public.admin_main_hub(p_ws uuid, p_on boolean)
returns int language plpgsql security definer set search_path = public as $$
declare f public.cargo_profiles; n int := 0;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('cargo_main_hub', 0));
  select * into f from public.cargo_profiles where workspace_id = p_ws for update;
  if f.workspace_id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not coalesce(p_on, false) then update public.cargo_profiles set is_main = false where workspace_id = p_ws; return 0; end if;
  if f.cn_address is null then raise exception 'no_address' using errcode = 'P0001'; end if;
  if exists (select 1 from public.cargo_hub_links where cargo_ws = p_ws) then raise exception 'hub_has' using errcode = 'P0001'; end if;
  update public.cargo_profiles set is_main = false where is_main and workspace_id <> p_ws;
  update public.cargo_profiles set is_hub = true, is_main = true where workspace_id = p_ws;
  -- карго без склада и без своего адреса в Китае просятся сюда; совпало начало кода — пусть сначала поменяют его
  insert into public.cargo_hub_links (cargo_ws, hub_ws, ok)
  select x.workspace_id, p_ws, f.hub_auto from public.cargo_profiles x
   where x.workspace_id <> p_ws and not x.is_hub and x.cn_address is null and x.prefix <> f.prefix
     and not exists (select 1 from public.cargo_hub_links l where l.cargo_ws = x.workspace_id)
     and not exists (select 1 from public.cargo_profiles y where y.prefix = x.prefix and y.workspace_id <> x.workspace_id)
  on conflict (cargo_ws) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.admin_cargos_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', w.id, 'name', w.name, 'at', w.created_at, 'hub', coalesce(f.is_hub, false), 'main', coalesce(f.is_main, false),
      'owner', jsonb_build_object('id', w.owner_id, 'name', p.full_name, 'email', u.email, 'phone', coalesce(f.phone, p.phone),
        'role', p.role, 'active', coalesce(p.is_active, false),
        'seen', (select max(d.last_seen) from public.user_devices d where d.user_id = w.owner_id)),
      'cities', (select coalesce(jsonb_agg(distinct x.city), '[]') from public.cargo_points x where x.workspace_id = w.id and x.is_active and coalesce(x.city, '') <> ''),
      'points', (select count(*) from public.cargo_points x where x.workspace_id = w.id and x.is_active),
      'clients', (select count(*) from public.cargo_clients x where x.workspace_id = w.id),
      'last', e.last,
      'state', case when not coalesce(p.is_active, false) then 'blocked' when e.last is null then 'start' when e.last < now() - interval '7 days' then 'quiet' else 'work' end,
      'cn', q.cn, 'transit', q.transit, 'arrived', q.arrived, 'stale', q.stale, 'nobody', q.nobody, 'issued30', q.issued30
    ) order by e.last desc nulls last, w.created_at desc), '[]')
    from public.workspaces w
    left join public.cargo_profiles f on f.workspace_id = w.id
    left join public.profiles p on p.user_id = w.owner_id
    left join auth.users u on u.id = w.owner_id
    left join lateral (select max(created_at) as last from public.cargo_events where workspace_id = w.id) e on true
    left join lateral (select count(*) filter (where c.status = 'cn') as cn, count(*) filter (where c.status = 'transit') as transit,
        count(*) filter (where c.status = 'arrived') as arrived,
        count(*) filter (where c.status = 'arrived' and c.arrived_at < now() - make_interval(days => coalesce(f.free_days, 7))) as stale,
        count(*) filter (where c.status <> 'issued' and c.client_id is null) as nobody,
        count(*) filter (where c.status = 'issued' and c.issued_at > now() - interval '30 days') as issued30
      from public.cargo_parcels c where c.workspace_id = w.id) q on true
    where w.kind = 'cargo');
end $$;

-- 3. СКЛАД ---------------------------------------------------------------------------------
create or replace function public.cargo_hub_home(p_ws uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_hub boolean; v_auto boolean; v_main boolean; v_day timestamptz;
begin
  perform public._cargo_can(p_ws);
  select is_hub, hub_auto, is_main into v_hub, v_auto, v_main from public.cargo_profiles where workspace_id = p_ws;
  v_day := date_trunc('day', now() at time zone 'Asia/Shanghai') at time zone 'Asia/Shanghai';
  return jsonb_build_object('hub', v_hub, 'auto', v_auto, 'main', v_main,
    'mine', (select jsonb_build_object('name', w.name, 'ok', l.ok, 'address', case when l.ok then f.cn_address end)
               from public.cargo_hub_links l join public.workspaces w on w.id = l.hub_ws join public.cargo_profiles f on f.workspace_id = l.hub_ws where l.cargo_ws = p_ws),
    'today', case when v_hub then (select count(*) from public.cargo_parcels where hub_ws = p_ws and cn_at >= v_day) end,
    'none', case when v_hub then (select count(*) from public.cargo_parcels where workspace_id = p_ws and hub_ws = p_ws and status = 'cn' and client_id is null) end,
    'cargos', case when v_hub then (
      select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'city', public._cargo_city(q.id), 'country', (select country from public.workspaces where id = q.id), 'ok', q.ok, 'own', q.id = p_ws, 'n', n.n, 'weight', n.w) order by q.ok, n.n desc, q.name), '[]')
        from (select w.id, w.name, l.ok from public.cargo_hub_links l join public.workspaces w on w.id = l.cargo_ws where l.hub_ws = p_ws
              union all select w.id, w.name, true from public.workspaces w where w.id = p_ws) q
        cross join lateral (select count(*) n, coalesce(sum(weight), 0) w from public.cargo_parcels where workspace_id = q.id and hub_ws = p_ws and status = 'cn' and client_id is not null) n) end);
end $$;

-- подключать новых сразу; те, кто уже ждёт, подключаются тоже
create or replace function public.cargo_hub_auto(p_ws uuid, p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public._cargo_own(p_ws);
  update public.cargo_profiles set hub_auto = coalesce(p_on, false) where workspace_id = p_ws and is_hub;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_on then update public.cargo_hub_links set ok = true where hub_ws = p_ws and not ok; end if;
  return public.cargo_hub_home(p_ws);
end $$;

create or replace function public.cargo_hub_send_all(p_ws uuid, p_name text, p_eta date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare cand uuid[] := public._cargo_hub(p_ws); x record; n int := 0; v_c int := 0;
begin
  for x in select p.workspace_id ws from public.cargo_parcels p where p.hub_ws = p_ws and p.workspace_id = any (cand) and p.status = 'cn' and p.client_id is not null group by p.workspace_id order by p.workspace_id loop
    n := n + (public.cargo_hub_send(p_ws, x.ws, p_name, p_eta) ->> 'n')::int; v_c := v_c + 1;
  end loop;
  if n = 0 then raise exception 'nothing' using errcode = 'P0001'; end if;
  return jsonb_build_object('n', n, 'cities', v_c, 'home', public.cargo_hub_home(p_ws));
end $$;

-- 4. КЛИЕНТ ВЫБИРАЕТ СТРАНУ, ГОРОД И ПУНКТ ------------------------------------------------------
create or replace function public.cargo_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.client_accounts where user_id = auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('code', z.code, 'name', z.name, 'country', z.country, 'points', z.pts) order by z.clients desc, z.name), '[]') from (
    select f.code, w.name, w.country, (select count(*) from public.cargo_clients c where c.workspace_id = w.id) clients,
           (select jsonb_agg(jsonb_build_object('id', x.id, 'city', x.city, 'name', x.name, 'address', x.address) order by x.created_at) from public.cargo_points x where x.workspace_id = w.id and x.is_active) pts
      from public.cargo_profiles f join public.workspaces w on w.id = f.workspace_id join public.profiles p on p.user_id = w.owner_id
     where f.self_signup and f.listed and p.is_active and (select a.address from public._cargo_cn(w.id) a) is not null
     order by clients desc limit 200) z where z.pts is not null);
end $$;

drop function if exists public.cargo_join_me(text, text);
create or replace function public.cargo_join_me(p_code text, p_phone text default null, p_point uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare f public.cargo_profiles; a public.client_accounts; v_phone text; v_code text; v_tok text; v_point uuid;
begin
  select * into a from public.client_accounts where user_id = auth.uid();
  if a.user_id is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into f from public.cargo_profiles where code = upper(btrim(coalesce(p_code, ''))) for update;
  if f.workspace_id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  select id into v_point from public.cargo_points where id = p_point and workspace_id = f.workspace_id and is_active;
  -- уже записан: из кабинета или по секретной ссылке, которая сохранена в кабинете
  select c.token into v_tok from public.cargo_clients c where c.workspace_id = f.workspace_id
     and (c.user_id = a.user_id or exists (select 1 from public.client_links l where l.user_id = a.user_id and l.kind = 'k' and l.token = c.token))
   order by (c.user_id = a.user_id) desc nulls last limit 1;
  if v_tok is null then
    if not f.self_signup then raise exception 'not_found' using errcode = 'P0002'; end if;
    v_phone := coalesce(nullif(public._clean_phone(p_phone), ''), a.phone);
    if coalesce(v_phone, '') !~ '^\+?[0-9]{9,15}$' then raise exception 'bad_phone' using errcode = '22023'; end if;
    -- телефон записан на другую карточку: не раскрываем её (как в cargo_join)
    if exists (select 1 from public.cargo_clients where workspace_id = f.workspace_id and phone = v_phone and buyer_ws is null) then raise exception 'exists' using errcode = 'P0001'; end if;
    if (select count(*) from public.cargo_clients where workspace_id = f.workspace_id and self_joined and created_at > now() - interval '1 day') >= 200 then raise exception 'too_many' using errcode = 'P0001'; end if;
    v_code := public._cargo_new_code(f.workspace_id);
    insert into public.cargo_clients (workspace_id, code, name, phone, self_joined, user_id, point_id)
    values (f.workspace_id, v_code, coalesce(nullif(btrim(a.name), ''), v_code), v_phone, true, a.user_id, v_point) returning token into v_tok;
    if a.phone is null then update public.client_accounts set phone = v_phone where user_id = a.user_id; end if;
  end if;
  insert into public.client_links (user_id, kind, token, name)
  values (a.user_id, 'k', v_tok, (select left(name, 120) from public.workspaces where id = f.workspace_id)) on conflict (user_id, kind, token) do nothing;
  return jsonb_build_object('token', v_tok);
end $$;

-- 5. ПРАВА ---------------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['_cargo_new_profile()', '_cargo_to_main()', '_cargo_profile_guard()', 'admin_main_hub(uuid,boolean)', 'admin_cargos_list()', 'cargo_hub_home(uuid)',
      'cargo_hub_auto(uuid,boolean)', 'cargo_hub_send_all(uuid,text,date)', 'cargo_list()', 'cargo_join_me(text,text,uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    if f not like '\_%' then execute 'grant execute on function public.' || f || ' to authenticated'; end if;
  end loop;
end $$;

insert into public.schema_migrations (version, name) values (109, 'migration_109_main_hub.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
