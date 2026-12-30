-- =====================================================
-- ULA FACTORY — ФАЙЛ 96: АККАУНТ КЛИЕНТА (обычный человек, который ждёт посылку)
--
-- КАК УСТРОЕНО.
--   • Раньше любая регистрация создавала кабинет байера. Теперь у клиента свой аккаунт (client_accounts):
--     ни рабочего кабинета, ни профиля байера. После входа он видит «Мои посылки».
--   • Регистрация: user_metadata.account_type = 'client'. Вошёл через Google или по ошибке зарегистрировался
--     байером — client_open(): ПУСТОЙ кабинет байера становится видом 'client' (ничего не удаляется).
--     Кабинет с заказами, клиентами или сотрудниками так не перевести (has_own_data).
--   • client_to_work() — обратно: кабинет снова байерский, а если его не было — создаётся.
--   • client_links — ссылки на посылки (карго ?k=, байер ?c=, заказ ?order=): один список на всех устройствах.
--     Это те же секретные ссылки, что человек уже открывал; данные посылок здесь не хранятся.
--   • По телефону посылки НЕ подбираются: номер при регистрации не проверяется, чужие посылки увидеть нельзя.
--
-- БЕЗОПАСНОСТЬ. Таблицы закрыты (RLS без правил), доступ только через функции ниже — каждая работает
-- только со своим auth.uid(). Данные байеров и карго файл не меняет.
--
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: запущен файл 95. Одна транзакция, можно запускать повторно.
-- =====================================================
begin;

do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 95) then
    raise exception 'СТОП: сначала запустите файл 95. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 96) then
    raise exception 'СТОП: файл 96 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
end $$;


-- 1. ТАБЛИЦЫ ---------------------------------------------------------------------------
create table if not exists public.client_accounts (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  name       text check (char_length(name) <= 120),
  phone      text check (phone ~ '^\+?[0-9]{9,15}$'),
  created_at timestamptz not null default now()
);
create table if not exists public.client_links (
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('k', 'c', 'order')),
  token      text not null check (token ~ '^[A-Za-z0-9-]{16,64}$'),
  name       text check (char_length(name) <= 120),
  created_at timestamptz not null default now(),
  primary key (user_id, kind, token)
);
create index if not exists client_accounts_created_idx on public.client_accounts (created_at desc);
alter table public.client_accounts enable row level security;
alter table public.client_links enable row level security;
revoke all on public.client_accounts, public.client_links from public, anon, authenticated;

alter table public.workspaces drop constraint if exists workspaces_kind_chk;
alter table public.workspaces add constraint workspaces_kind_chk check (kind in ('buyer', 'cargo', 'client'));


-- 2. ВНУТРЕННИЕ ФУНКЦИИ ------------------------------------------------------------------
create or replace function public._client_create(p_user uuid, p_name text, p_phone text)
returns void language sql security definer set search_path = public as $$
  insert into public.client_accounts (user_id, name, phone)
  values (p_user, nullif(left(btrim(coalesce(p_name, '')), 120), ''),
    case when public._clean_phone(p_phone) ~ '^\+?[0-9]{9,15}$' then public._clean_phone(p_phone) end)
  on conflict (user_id) do nothing
$$;
revoke all on function public._client_create(uuid, text, text) from public, anon, authenticated;


-- 3. РЕГИСТРАЦИЯ ------------------------------------------------------------------------
-- функция из файла 95 + «клиент»
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  m      jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_name text  := coalesce(m ->> 'full_name', m ->> 'name');
  v_ws   uuid;
begin
  begin
    if m ? 'invite_code' then
      v_ws := public._claim_invite(new.id, m ->> 'invite_code', v_name, m ->> 'workspace_name', m ->> 'phone');
    elsif m ->> 'account_type' = 'client' and not coalesce(new.is_anonymous, false) then
      perform public._client_create(new.id, v_name, m ->> 'phone');
      return new;
    end if;
    if v_ws is null then
      v_ws := public._register_buyer(new.id, v_name, m ->> 'workspace_name', m ->> 'phone');
      if v_ws is not null and m ->> 'account_type' = 'cargo' and not coalesce(new.is_anonymous, false) then
        perform public._cargo_init(v_ws, m ->> 'city', m ->> 'address', m ->> 'phone');
      end if;
    end if;
  exception when others then
    -- ошибка здесь не должна мешать регистрации
    raise warning 'account setup failed for %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;


-- 4. КЛИЕНТ -----------------------------------------------------------------------------
-- я клиент? null — нет (байер, карго, администратор)
create or replace function public.client_me()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', a.name, 'phone', a.phone,
    'links', (select coalesce(jsonb_agg(jsonb_build_object('k', l.kind, 't', l.token, 'name', l.name) order by l.created_at desc), '[]')
                from public.client_links l where l.user_id = a.user_id))
  from public.client_accounts a where a.user_id = auth.uid()
$$;

create or replace function public.client_open(p_name text default null, p_phone text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.profiles; v_ws uuid;
begin
  if auth.uid() is null or public.is_admin()
     or exists (select 1 from auth.users where id = auth.uid() and coalesce(is_anonymous, false)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from public.client_accounts where user_id = auth.uid()) then return public.client_me(); end if;
  select * into p from public.profiles where user_id = auth.uid();
  if p.user_id is not null and not p.is_active then raise exception 'forbidden' using errcode = '42501'; end if;
  -- чужая команда, карго или кабинет, в котором уже работали, — это не клиент
  if exists (select 1 from public.workspace_members where user_id = auth.uid() and role = 'staff' and deactivated_at is null)
     or exists (select 1 from public.workspaces w where w.owner_id = auth.uid() and (w.kind = 'cargo'
          or exists (select 1 from public.orders o where o.workspace_id = w.id)
          or exists (select 1 from public.clients c where c.workspace_id = w.id)
          or exists (select 1 from public.workspace_members m where m.workspace_id = w.id and m.role = 'staff'))) then
    raise exception 'has_own_data' using errcode = 'P0001';
  end if;
  update public.workspaces set kind = 'client' where owner_id = auth.uid() and kind = 'buyer';
  perform public._client_create(auth.uid(), coalesce(nullif(btrim(coalesce(p_name, '')), ''), p.full_name), coalesce(nullif(btrim(coalesce(p_phone, '')), ''), p.phone));
  return public.client_me();
end $$;

-- клиент решил вести заказы сам: рабочий кабинет байера. Список посылок остаётся за ним
create or replace function public.client_to_work()
returns void language plpgsql security definer set search_path = public as $$
declare a public.client_accounts;
begin
  delete from public.client_accounts where user_id = auth.uid() returning * into a;
  if a.user_id is null then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.workspaces set kind = 'buyer' where owner_id = auth.uid() and kind = 'client';
  perform public._register_buyer(a.user_id, a.name, null, a.phone);   -- профиль уже есть — ничего не делает
end $$;

-- добавить ссылки (или обновить имена); возвращает весь список
create or replace function public.client_links_add(p_links jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.client_accounts where user_id = auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  if jsonb_typeof(p_links) is distinct from 'array' or jsonb_array_length(p_links) > 100 then raise exception 'bad_links' using errcode = '22023'; end if;
  insert into public.client_links (user_id, kind, token, name)
  select distinct on (x ->> 'k', x ->> 't') auth.uid(), x ->> 'k', x ->> 't', nullif(left(btrim(coalesce(x ->> 'name', '')), 120), '')
    from jsonb_array_elements(p_links) x
   where x ->> 'k' in ('k', 'c', 'order') and x ->> 't' ~ '^[A-Za-z0-9-]{16,64}$'
  on conflict (user_id, kind, token) do update set name = coalesce(excluded.name, client_links.name);
  delete from public.client_links l where l.user_id = auth.uid() and (l.kind, l.token) in
    (select z.kind, z.token from public.client_links z where z.user_id = auth.uid() order by z.created_at desc, z.token offset 100);
  return public.client_me() -> 'links';
end $$;

create or replace function public.client_link_remove(p_kind text, p_token text)
returns void language sql security definer set search_path = public as $$
  delete from public.client_links where user_id = auth.uid() and kind = p_kind and token = p_token
$$;


-- 5. АДМИНИСТРАТОР: сколько клиентов и кто они ----------------------------------------------
create or replace function public.admin_clients(p_limit int default 50)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'n', (select count(*) from public.client_accounts),
    'week', (select count(*) from public.client_accounts where created_at > now() - interval '7 days'),
    -- пустые кабинеты людей, которые перешли в клиенты: в списке байеров их не показываем
    'hide', (select coalesce(jsonb_agg(id), '[]') from public.workspaces where kind = 'client'),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('name', a.name, 'phone', a.phone, 'at', a.created_at,
        'links', (select count(*) from public.client_links l where l.user_id = a.user_id)) order by a.created_at desc), '[]')
      from (select * from public.client_accounts order by created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) a));
end $$;


-- 6. ПРАВА ------------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['client_me()', 'client_open(text,text)', 'client_to_work()', 'client_links_add(jsonb)', 'client_link_remove(text,text)', 'admin_clients(int)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;


insert into public.schema_migrations (version, name) values (96, 'migration_96_clients.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
