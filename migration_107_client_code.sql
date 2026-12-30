-- =====================================================
-- ФАЙЛ 107. КОД КЛИЕНТА ОТ КАРГО СРАЗУ ПОСЛЕ РЕГИСТРАЦИИ, АДРЕС СКЛАДА СОБИРАЕТСЯ САМ
--
--   • Клиент зарегистрировался → выбрал своё карго из списка → сразу получил код этого карго (OSH-101) и адрес склада.
--     cargo_list() — карго, которые разрешили запись, не скрылись (listed) и указали адрес склада; видит только вошедший клиент.
--     cargo_join_me(код карго, телефон) — запись в одно нажатие; cargo_clients.user_id — чья карточка.
--   • Начало кода у нового карго берётся из его названия («Ош Экспресс» → OSH) и не повторяется. Карго меняет его в настройках.
--     Карго, где ещё нет ни одного клиента, а буквы остались общими (ULA), получают свои этим файлом.
--   • Адрес склада: карго пишет только адрес, код добавляется всегда, даже если забыли {code}. cn_phone — телефон склада.
--     Имя латиницей добавляет сайт (js/cargoaddr.js).
--
-- Запускать после файла 106. Повторный запуск безопасен. Коды уже записанных клиентов не меняются.
-- =====================================================
begin;

do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 106) then
    raise exception 'СТОП: сначала запустите файл 106. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 107) then
    raise exception 'СТОП: файл 107 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md.';
  end if;
end $$;

alter table public.cargo_profiles add column if not exists cn_phone text check (cn_phone is null or char_length(cn_phone) <= 30);
alter table public.cargo_profiles add column if not exists listed boolean not null default true;   -- показывать в списке карго
alter table public.cargo_clients add column if not exists user_id uuid references auth.users (id) on delete set null;
create unique index if not exists cargo_clients_user_idx on public.cargo_clients (workspace_id, user_id) where user_id is not null;

-- 1. НАЧАЛО КОДА ИЗ НАЗВАНИЯ ---------------------------------------------------------------
create or replace function public._cargo_prefix(p_name text)
returns text language plpgsql stable security definer set search_path = public as $$
declare v text := lower(coalesce(p_name, '')); r text; n int := 1;
begin
  v := replace(replace(replace(replace(replace(replace(replace(replace(v, 'ш', 'sh'), 'щ', 'sh'), 'ч', 'ch'), 'ж', 'j'), 'ю', 'yu'), 'я', 'ya'), 'ц', 'ts'), 'ё', 'e');
  v := translate(v, 'абвгдезийклмнопрстуфхыэңөүқғұәіһўҳъь', 'abvgdeziiklmnoprstufhyenouqguaihuh');
  v := regexp_replace(v, '(cargo|kargo|express|ekspress|logistics|logistik)', '', 'g');   -- эти слова есть у всех
  v := substr(upper(regexp_replace(v, '[^a-z0-9]', '', 'g')), 1, 3);
  if char_length(v) < 2 then v := 'CG'; end if;
  r := v;
  while r = 'ULA' or exists (select 1 from public.cargo_profiles where prefix = r) loop n := n + 1; r := v || n; end loop;
  return left(r, 6);
end $$;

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
    insert into public.cargo_profiles (workspace_id, code, prefix, phone) values (p_ws, v_code, public._cargo_prefix((select name from public.workspaces where id = p_ws)), nullif(left(btrim(coalesce(p_phone, '')), 30), ''));
    insert into public.cargo_points (workspace_id, name, city, address, phone)
    values (p_ws, coalesce(nullif(left(btrim(coalesce(p_city, '')), 80), ''), 'Пункт выдачи'), nullif(left(btrim(coalesce(p_city, '')), 80), ''),
            nullif(left(btrim(coalesce(p_address, '')), 200), ''), nullif(left(btrim(coalesce(p_phone, '')), 30), ''));
  end if;
end $$;

do $$
declare x record;
begin
  for x in select f.workspace_id, w.name from public.cargo_profiles f join public.workspaces w on w.id = f.workspace_id
            where f.prefix = 'ULA' and not exists (select 1 from public.cargo_clients c where c.workspace_id = f.workspace_id) order by f.created_at loop
    update public.cargo_profiles set prefix = public._cargo_prefix(x.name) where workspace_id = x.workspace_id;
  end loop;
end $$;

-- 2. АДРЕС СКЛАДА -------------------------------------------------------------------------
-- свой адрес или адрес общего склада; {code} есть всегда
create or replace function public._cargo_cn(p_ws uuid, out address text, out phone text)
language sql stable security definer set search_path = public as $$
  select case when position('{code}' in x.a) > 0 then x.a else x.a || ' {code}' end, x.ph from (
    select f.cn_address a, f.cn_phone ph, 1 o from public.cargo_profiles f where f.workspace_id = p_ws and f.cn_address is not null
    union all
    select h.cn_address, h.cn_phone, 2 from public.cargo_hub_links l join public.cargo_profiles h on h.workspace_id = l.hub_ws where l.cargo_ws = p_ws and l.ok and h.cn_address is not null
    order by o limit 1) x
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
    cn_phone     = case when p_data ? 'cn_phone' then nullif(left(btrim(p_data->>'cn_phone'), 30), '') else cn_phone end,
    listed       = case when p_data ? 'listed' then (p_data->>'listed')::boolean else listed end,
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

create or replace function public.cargo_client_page(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('cargo', w.name, 'logo', w.logo_path, 'phone', f.phone, 'code', c.code, 'name', c.name, 'currency', f.currency, 'tariff', f.tariff, 'store_fee', f.store_fee, 'tariff_air', f.tariff_air, 'discount', c.discount, 'delivery_on', f.delivery, 'delivery_fee', f.delivery_fee, 'delivery', public._cargo_delivery_of(c.id), 'my_phone', c.phone, 'pin', case when f.issue_pin then c.pin end,
    'cn_address', replace(replace(a.address, '{code}', c.code), '{name}', c.name), 'cn_raw', a.address, 'cn_phone', a.phone,
    'tg', exists (select 1 from public.cargo_tg_subs s where s.client_id = c.id),
    'debt', greatest(public._cargo_debt(c.id), 0),
    'coming', case when c.coming_at > now() - interval '2 hours' then c.coming_at end,
    'points', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'city', x.city, 'address', x.address, 'hours', x.hours, 'phone', x.phone) order by x.created_at), '[]') from public.cargo_points x where x.workspace_id = w.id and x.is_active),
    'parcels', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'track', p.track, 'status', p.status, 'title', p.title, 'photos', p.photos, 'weight', p.weight, 'point_id', p.point_id,
        'due', p.bs + p.st, 'storage', p.st, 'free_until', p.fu, 'cn_at', p.cn_at, 'sent_at', p.sent_at, 'arrived_at', p.arrived_at, 'issued_at', p.issued_at, 'created_at', p.created_at, 'eta', p.eta) order by p.created_at desc), '[]')
      from (select x.*, t.eta, public._cargo_base(x) bs, public._cargo_storage(x) st, public._cargo_free_until(x) fu from public.cargo_parcels x left join public.cargo_trips t on t.id = x.trip_id where x.client_id = c.id order by (x.status = 'issued'), x.created_at desc limit 200) p))
  from public.cargo_clients c join public.workspaces w on w.id = c.workspace_id join public.cargo_profiles f on f.workspace_id = w.id left join lateral public._cargo_cn(w.id) a on true
  where p_token ~ '^[a-f0-9]{32}$' and c.token = p_token
$$;

-- 3. ВЫБРАТЬ КАРГО И ЗАПИСАТЬСЯ ---------------------------------------------------------------
create or replace function public.cargo_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.client_accounts where user_id = auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('code', z.code, 'name', z.name, 'points', z.pts) order by z.clients desc, z.name), '[]') from (
    select f.code, w.name, (select count(*) from public.cargo_clients c where c.workspace_id = w.id) clients,
           (select jsonb_agg(jsonb_build_object('city', x.city, 'name', x.name, 'address', x.address) order by x.created_at) from public.cargo_points x where x.workspace_id = w.id and x.is_active) pts
      from public.cargo_profiles f join public.workspaces w on w.id = f.workspace_id join public.profiles p on p.user_id = w.owner_id
     where f.self_signup and f.listed and p.is_active and (select a.address from public._cargo_cn(w.id) a) is not null
     order by clients desc limit 200) z where z.pts is not null);
end $$;

create or replace function public.cargo_join_me(p_code text, p_phone text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare f public.cargo_profiles; a public.client_accounts; v_phone text; v_code text; v_tok text;
begin
  select * into a from public.client_accounts where user_id = auth.uid();
  if a.user_id is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into f from public.cargo_profiles where code = upper(btrim(coalesce(p_code, ''))) for update;
  if f.workspace_id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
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
    insert into public.cargo_clients (workspace_id, code, name, phone, self_joined, user_id)
    values (f.workspace_id, v_code, coalesce(nullif(btrim(a.name), ''), v_code), v_phone, true, a.user_id) returning token into v_tok;
    if a.phone is null then update public.client_accounts set phone = v_phone where user_id = a.user_id; end if;
  end if;
  insert into public.client_links (user_id, kind, token, name)
  values (a.user_id, 'k', v_tok, (select left(name, 120) from public.workspaces where id = f.workspace_id)) on conflict (user_id, kind, token) do nothing;
  return jsonb_build_object('token', v_tok);
end $$;

-- 4. ПРАВА ------------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['_cargo_prefix(text)', '_cargo_cn(uuid)', 'cargo_list()', 'cargo_join_me(text,text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    if f not like '\_%' then execute 'grant execute on function public.' || f || ' to authenticated'; end if;
  end loop;
end $$;

insert into public.schema_migrations (version, name) values (107, 'migration_107_client_code.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
