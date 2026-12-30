-- =====================================================
-- ФАЙЛ 107. СВОЙ КОД У КАЖДОГО КЛИЕНТА СРАЗУ ПОСЛЕ РЕГИСТРАЦИИ
--
--   • Зарегистрировался — получил код вида U-10001. Он постоянный и один для всех карго.
--     Уже зарегистрированным клиентам код выдаётся этим файлом.
--   • client_codes живёт отдельно от client_accounts: перешёл в байеры и вернулся — код тот же.
--   • cargo_join_me(код карго, телефон) — вошедший клиент записывается в карго одной кнопкой и получает там СВОЙ код.
--     Карго не может искать людей по коду U-…: коды идут подряд, так можно было бы собрать чужие имена и телефоны.
--   • Коды карго (OSH-101) у уже записанных клиентов не меняются. Приставка карго — от 2 букв, с «U-» не совпадёт.
--
-- Запускать после файла 106. Повторный запуск безопасен.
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

-- 1. КОДЫ -------------------------------------------------------------------------------
create sequence if not exists public.client_code_seq start 10001;
revoke all on sequence public.client_code_seq from public, anon, authenticated;
create table if not exists public.client_codes (
  user_id uuid primary key references auth.users (id) on delete cascade,
  code    text not null unique default 'U-' || nextval('public.client_code_seq')
);
alter table public.client_codes enable row level security;
revoke all on public.client_codes from anon, authenticated;
insert into public.client_codes (user_id) select user_id from public.client_accounts order by created_at on conflict (user_id) do nothing;

alter table public.cargo_clients add column if not exists user_id uuid references auth.users (id) on delete set null;   -- чья это карточка, если клиент записался из своего кабинета
create unique index if not exists cargo_clients_user_idx on public.cargo_clients (workspace_id, user_id) where user_id is not null;

create or replace function public._client_create(p_user uuid, p_name text, p_phone text)
returns void language sql security definer set search_path = public as $$
  insert into public.client_accounts (user_id, name, phone)
  values (p_user, nullif(left(btrim(coalesce(p_name, '')), 120), ''),
    case when public._clean_phone(p_phone) ~ '^\+?[0-9]{9,15}$' then public._clean_phone(p_phone) end)
  on conflict (user_id) do nothing;
  insert into public.client_codes (user_id) values (p_user) on conflict (user_id) do nothing
$$;

create or replace function public.client_me()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', a.name, 'phone', a.phone, 'code', (select k.code from public.client_codes k where k.user_id = a.user_id),
    'links', (select coalesce(jsonb_agg(jsonb_build_object('k', l.kind, 't', l.token, 'name', l.name) order by l.created_at desc), '[]')
                from public.client_links l where l.user_id = a.user_id))
  from public.client_accounts a where a.user_id = auth.uid()
$$;

-- 2. ЗАПИСЬ В КАРГО ИЗ СВОЕГО КАБИНЕТА ------------------------------------------------------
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
    select code into v_code from public.client_codes where user_id = a.user_id;
    if v_code is null or exists (select 1 from public.cargo_clients where workspace_id = f.workspace_id and code = v_code) then v_code := public._cargo_new_code(f.workspace_id); end if;
    insert into public.cargo_clients (workspace_id, code, name, phone, self_joined, user_id)
    values (f.workspace_id, v_code, coalesce(nullif(btrim(a.name), ''), v_code), v_phone, true, a.user_id) returning token into v_tok;
    if a.phone is null then update public.client_accounts set phone = v_phone where user_id = a.user_id; end if;
  end if;
  insert into public.client_links (user_id, kind, token, name)
  values (a.user_id, 'k', v_tok, (select left(name, 120) from public.workspaces where id = f.workspace_id)) on conflict (user_id, kind, token) do nothing;
  return jsonb_build_object('token', v_tok);
end $$;

revoke all on function public.cargo_join_me(text, text) from public, anon, authenticated;
grant execute on function public.cargo_join_me(text, text) to authenticated;

insert into public.schema_migrations (version, name) values (107, 'migration_107_client_code.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
