-- =====================================================
-- ULA FACTORY — миграция 86: карточка байера для администратора и адресные новости
--
-- ЗАЧЕМ. Администратор видел о байере только имя, телефон и число заказов. Теперь у каждого байера есть
-- карточка: когда заходил, как идут заказы, какие проблемы, оценка «здоровья» и заметки администратора.
-- А новости можно отправить не всем, а только байерам с меткой, отметить как «важное» и увидеть, кто прочитал.
--
-- КАРТОЧКА БАЙЕРА (только администратор).
--   • admin_buyer_notes — заметка и метки администратора о байере (VIP, новичок…). Байер их НЕ видит.
--   • _buyer_health(кабинет) — «здоровье» кабинета, считает база:
--       new    — зарегистрировался меньше 14 дней назад и сделал меньше 3 заказов;
--       red    — никто из кабинета не заходил 14+ дней, или заказов за 30 дней вдвое меньше, чем за прошлые 30;
--       yellow — не заходили 7+ дней, или заказов меньше, чем за прошлые 30 дней, или 5+ просроченных задач,
--                или у людей кабинета были ошибки сайта;
--       green  — всё в порядке; blocked — владелец заблокирован.
--     Вместе с оценкой — причины (away / drop / overdue / errors / new) с числами.
--   • admin_buyers_overview() — оценка, причины, когда заходили и метки для всего списка «Байеры».
--   • admin_buyer_card(кабинет) — всё для карточки: владелец, заказы (за 30 дней, по месяцам, по статусам),
--     клиенты, команда, просроченные задачи, ошибки, поддержка, обмен, заметка и метки.
--   • admin_buyer_note_save(человек, заметка, метки) и admin_buyer_tags() — сохранить и список всех меток.
--
-- НОВОСТИ (дополнение к файлам 33–34).
--   • platform_news.audience_tag — новость только для байеров с этой меткой (и их помощников); пусто — всем.
--   • platform_news.important — «важная» новость: у байера выделена.
--   • platform_news_reads — кто нажал «Понятно» (считаем людей-владельцев: у кого два кабинета — один раз). news_mark_read(новость) — отметить; admin_news_stats() —
--     сколько байеров должны увидеть и сколько прочитали; admin_news_readers(новость) — кто именно.
--   • admin_post_news(текст, метка, важная) — прежний вызов admin_post_news(текст) работает как раньше.
--
-- Заказы, клиенты, деньги и аккаунты этот файл НЕ меняет. Байер не видит ни заметок, ни меток, ни оценки.
--
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: запущен файл 85. Одной транзакцией; повторный запуск безопасен.
-- Как запустить: SQL Editor → вставить весь файл → Run.
-- =====================================================
begin;

-- ⛔ ЗАЩИТА
do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 85) then
    raise exception 'СТОП: сначала запустите файл 85. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 86) then
    raise exception 'СТОП: файл 86 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
end $$;


-- 1. Заметки и метки администратора о байере
create table if not exists public.admin_buyer_notes (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  note       text not null default '' check (char_length(note) <= 2000),
  tags       text[] not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
alter table public.admin_buyer_notes drop constraint if exists admin_buyer_notes_tags_chk;
alter table public.admin_buyer_notes add constraint admin_buyer_notes_tags_chk
  check (cardinality(tags) <= 8);
create index if not exists admin_buyer_notes_tags_idx on public.admin_buyer_notes using gin (tags);
alter table public.admin_buyer_notes enable row level security;
revoke all on public.admin_buyer_notes from anon, authenticated;
-- читать и писать — только через функции ниже


-- 2. «Здоровье» кабинета
create or replace function public._buyer_health(p_ws uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_owner uuid; v_active boolean; v_reg timestamptz;
  v_seen timestamptz; v_days int;
  v_total int; v_o30 int; v_prev int; v_overdue int; v_errors int;
  v_health text := 'green';
  v_reasons jsonb := '[]'::jsonb;
  v_drop int;
begin
  select w.owner_id, coalesce(p.is_active, false), coalesce(p.created_at, w.created_at)
    into v_owner, v_active, v_reg
    from public.workspaces w left join public.profiles p on p.user_id = w.owner_id
   where w.id = p_ws;
  if not found then return null; end if;

  -- когда кто-нибудь из кабинета (владелец или действующий помощник) был в сети
  select max(d.last_seen) into v_seen
    from public.user_devices d
   where d.user_id = v_owner
      or d.user_id in (select m.user_id from public.workspace_members m
                        where m.workspace_id = p_ws and m.deactivated_at is null);
  v_days := floor(extract(epoch from (now() - coalesce(v_seen, v_reg))) / 86400)::int;

  select count(*),
         count(*) filter (where o.created_at >= now() - interval '30 days'),
         count(*) filter (where o.created_at <  now() - interval '30 days' and o.created_at >= now() - interval '60 days')
    into v_total, v_o30, v_prev
    from public.orders o where o.workspace_id = p_ws;

  select count(*) into v_overdue
    from public.order_tasks t
   where t.workspace_id = p_ws and t.status = 'open'
     and t.kind in ('payment_overdue', 'delivery_overdue')
     and (t.snoozed_until is null or t.snoozed_until <= now());

  select count(*) into v_errors
    from public.client_errors e
   where e.last_seen >= now() - interval '30 days'
     and e.user_ids && (array[v_owner] || array(select m.user_id from public.workspace_members m where m.workspace_id = p_ws));

  if not v_active then
    v_health := 'blocked';
  elsif v_reg >= now() - interval '14 days' and v_total < 3 then
    v_health := 'new';
    v_reasons := v_reasons || jsonb_build_object('k', 'new', 'n', v_total);
  else
    if v_days >= 14 then
      v_health := 'red';
      v_reasons := v_reasons || jsonb_build_object('k', 'away', 'n', v_days);
    elsif v_days >= 7 then
      v_health := 'yellow';
      v_reasons := v_reasons || jsonb_build_object('k', 'away', 'n', v_days);
    end if;
    if v_prev >= 2 and v_o30 < v_prev then
      v_drop := round(100.0 * (v_prev - v_o30) / v_prev)::int;
      v_reasons := v_reasons || jsonb_build_object('k', 'drop', 'n', v_drop);
      if v_prev >= 4 and v_o30 * 2 <= v_prev then v_health := 'red';
      elsif v_health = 'green' then v_health := 'yellow'; end if;
    end if;
    if v_overdue >= 5 then
      v_reasons := v_reasons || jsonb_build_object('k', 'overdue', 'n', v_overdue);
      if v_health = 'green' then v_health := 'yellow'; end if;
    end if;
    if v_errors > 0 then
      v_reasons := v_reasons || jsonb_build_object('k', 'errors', 'n', v_errors);
      if v_health = 'green' then v_health := 'yellow'; end if;
    end if;
  end if;

  return jsonb_build_object(
    'health', v_health, 'reasons', v_reasons, 'last_seen', v_seen, 'days_away', v_days,
    'orders_total', v_total, 'orders_30', v_o30, 'orders_prev_30', v_prev,
    'overdue', v_overdue, 'errors_30', v_errors);
end;
$$;
revoke all on function public._buyer_health(uuid) from public, anon, authenticated;


-- 3. Оценка для всего списка «Байеры»
create or replace function public.admin_buyers_overview()
returns table (ws_id uuid, health text, reasons jsonb, last_seen timestamptz, tags text[])
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
    select w.id, h->>'health', h->'reasons', (h->>'last_seen')::timestamptz, coalesce(n.tags, '{}'::text[])
      from public.workspaces w
      cross join lateral public._buyer_health(w.id) h
      left join public.admin_buyer_notes n on n.user_id = w.owner_id;
end;
$$;
revoke all on function public.admin_buyers_overview() from public, anon, authenticated;
grant execute on function public.admin_buyers_overview() to authenticated;


-- 4. Карточка байера
create or replace function public.admin_buyer_card(p_ws uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_w public.workspaces%rowtype;
  v_owner jsonb; v_orders jsonb; v_months jsonb; v_tasks jsonb; v_support jsonb; v_note jsonb; v_errors jsonb;
  v_clients int; v_team int; v_fx int;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_w from public.workspaces where id = p_ws;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;

  select jsonb_build_object(
           'id', v_w.owner_id, 'name', p.full_name, 'email', u.email, 'phone', p.phone,
           'avatar_path', p.avatar_path, 'active', coalesce(p.is_active, false), 'role', p.role,
           'registered', coalesce(p.created_at, v_w.created_at),
           'seen', (select max(d.last_seen) from public.user_devices d where d.user_id = v_w.owner_id))
    into v_owner
    from (select 1) x
    left join public.profiles p on p.user_id = v_w.owner_id
    left join auth.users u on u.id = v_w.owner_id;

  select jsonb_build_object(
           'total', count(*),
           'last_at', max(o.created_at),
           'active', count(*) filter (where o.status not in ('delivered', 'cancelled')),
           'awaiting_payment', count(*) filter (where o.status = 'awaiting_payment'),
           'delivered', count(*) filter (where o.status = 'delivered'),
           'cancelled', count(*) filter (where o.status = 'cancelled'),
           'no_price', count(*) filter (where o.client_price is null and o.status not in ('delivered', 'cancelled')),
           'by_status', coalesce((select jsonb_object_agg(s.status, s.n)
                                    from (select status, count(*) n from public.orders
                                           where workspace_id = p_ws group by status) s), '{}'::jsonb))
    into v_orders
    from public.orders o where o.workspace_id = p_ws;

  -- заказы по месяцам: последние 6 месяцев, включая пустые
  select jsonb_agg(jsonb_build_object('m', to_char(m.m, 'YYYY-MM'),
           'n', (select count(*) from public.orders o
                  where o.workspace_id = p_ws and o.created_at >= m.m and o.created_at < m.m + interval '1 month'))
           order by m.m)
    into v_months
    from generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') m(m);

  select coalesce(jsonb_object_agg(t.kind, t.n), '{}'::jsonb) into v_tasks
    from (select kind, count(*) n from public.order_tasks
           where workspace_id = p_ws and status = 'open'
             and (snoozed_until is null or snoozed_until <= now())
           group by kind) t;

  select count(*) into v_clients from public.clients where workspace_id = p_ws;
  select count(*) into v_team from public.workspace_members
   where workspace_id = p_ws and deactivated_at is null and user_id is distinct from v_w.owner_id;
  select count(*) into v_fx from public.exchange_requests
   where workspace_id = p_ws and created_at >= now() - interval '30 days';

  select jsonb_build_object(
           'last_at', max(s.created_at),
           'last_from_admin', (select s2.from_admin from public.support_messages s2
                                where s2.user_id = v_w.owner_id order by s2.created_at desc limit 1),
           'unread', count(*) filter (where not s.from_admin and s.read_at is null))
    into v_support
    from public.support_messages s where s.user_id = v_w.owner_id;

  select coalesce(jsonb_agg(jsonb_build_object('message', left(e.message, 200), 'hits', e.hits, 'last_seen', e.last_seen)
                   order by e.last_seen desc), '[]'::jsonb)
    into v_errors
    from (select * from public.client_errors e
           where e.last_seen >= now() - interval '30 days'
             and e.user_ids && (array[v_w.owner_id] || array(select m.user_id from public.workspace_members m where m.workspace_id = p_ws))
           order by e.last_seen desc limit 5) e;

  select jsonb_build_object('note', n.note, 'tags', to_jsonb(n.tags), 'updated_at', n.updated_at)
    into v_note
    from public.admin_buyer_notes n where n.user_id = v_w.owner_id;

  return jsonb_build_object(
    'ws', jsonb_build_object('id', v_w.id, 'name', v_w.name, 'country', v_w.country, 'created_at', v_w.created_at),
    'owner', v_owner,
    'health', public._buyer_health(p_ws),
    'orders', v_orders,
    'months', coalesce(v_months, '[]'::jsonb),
    'tasks', v_tasks,
    'clients', v_clients,
    'team', v_team,
    'fx_30', v_fx,
    'support', v_support,
    'errors', v_errors,
    'note', coalesce(v_note, jsonb_build_object('note', '', 'tags', '[]'::jsonb, 'updated_at', null)));
end;
$$;
revoke all on function public.admin_buyer_card(uuid) from public, anon, authenticated;
grant execute on function public.admin_buyer_card(uuid) to authenticated;


-- 5. Сохранить заметку и метки (метки: до 8 штук, каждая 1–24 символа, без повторов)
create or replace function public.admin_buyer_note_save(p_user uuid, p_note text, p_tags text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare v_tags text[]; v_note text := left(coalesce(p_note, ''), 2000);
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_user is null or not exists (select 1 from auth.users where id = p_user) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select coalesce(array_agg(t order by ord), '{}') into v_tags
    from (select distinct on (lower(t)) t, ord
            from (select left(regexp_replace(btrim(x), '\s+', ' ', 'g'), 24) t, ord
                    from unnest(coalesce(p_tags, '{}'::text[])) with ordinality u(x, ord)) a
           where t <> ''
           order by lower(t), ord) b;
  if cardinality(v_tags) > 8 then raise exception 'too_many_tags' using errcode = '22023'; end if;
  insert into public.admin_buyer_notes (user_id, note, tags, updated_at, updated_by)
  values (p_user, v_note, v_tags, now(), auth.uid())
  on conflict (user_id) do update
    set note = excluded.note, tags = excluded.tags, updated_at = now(), updated_by = auth.uid();
  return jsonb_build_object('note', v_note, 'tags', to_jsonb(v_tags), 'updated_at', now());
end;
$$;
revoke all on function public.admin_buyer_note_save(uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.admin_buyer_note_save(uuid, text, text[]) to authenticated;


create or replace function public.admin_buyer_tags()
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select array_agg(t order by t) from (select distinct unnest(tags) t from public.admin_buyer_notes) x), '{}');
end;
$$;
revoke all on function public.admin_buyer_tags() from public, anon, authenticated;
grant execute on function public.admin_buyer_tags() to authenticated;


-- 6. Новости: для кого и «важное»
alter table public.platform_news add column if not exists audience_tag text;
alter table public.platform_news add column if not exists important boolean not null default false;
alter table public.platform_news drop constraint if exists platform_news_tag_chk;
alter table public.platform_news add constraint platform_news_tag_chk
  check (audience_tag is null or char_length(audience_tag) between 1 and 24);

-- Есть ли метка у меня или у владельца кабинета, где я работаю (для правила чтения новостей)
create or replace function public._news_tag_mine(p_tag text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1 from public.admin_buyer_notes n
     where p_tag = any (n.tags)
       and (n.user_id = auth.uid()
            or n.user_id in (select w.owner_id from public.workspaces w
                               join public.workspace_members m on m.workspace_id = w.id
                              where m.user_id = auth.uid() and m.deactivated_at is null)))
$$;
revoke all on function public._news_tag_mine(text) from public, anon;
grant execute on function public._news_tag_mine(text) to authenticated;

drop policy if exists "platform_news: read" on public.platform_news;
create policy "platform_news: read" on public.platform_news for select to authenticated
  using (audience_tag is null or (select public.is_admin()) or public._news_tag_mine(audience_tag));

drop function if exists public.admin_post_news(text);
create or replace function public.admin_post_news(p_body text, p_tag text default null, p_important boolean default false)
returns bigint
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_body text := left(btrim(coalesce(p_body, '')), 1000);
  v_tag text := nullif(left(regexp_replace(btrim(coalesce(p_tag, '')), '\s+', ' ', 'g'), 24), '');
  v_id bigint;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_body = '' then raise exception 'empty_news' using errcode = '22023'; end if;
  insert into public.platform_news (body, audience_tag, important)
  values (v_body, v_tag, coalesce(p_important, false)) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.admin_post_news(text, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_post_news(text, text, boolean) to authenticated;


-- 7. Кто прочитал новость
create table if not exists public.platform_news_reads (
  news_id bigint not null references public.platform_news(id) on delete cascade,
  user_id uuid   not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (news_id, user_id)
);
alter table public.platform_news_reads enable row level security;
revoke all on public.platform_news_reads from anon, authenticated;

create or replace function public.news_mark_read(p_id bigint)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.platform_news_reads (news_id, user_id)
  select n.id, auth.uid() from public.platform_news n
   where n.id = p_id and (n.audience_tag is null or public._news_tag_mine(n.audience_tag))
  on conflict do nothing;
end;
$$;
revoke all on function public.news_mark_read(bigint) from public, anon, authenticated;
grant execute on function public.news_mark_read(bigint) to authenticated;

-- Кому адресована новость: владельцы кабинетов (действующие байеры), с меткой — только с ней
create or replace function public._news_audience(p_tag text)
returns table (ws_id uuid, ws_name text, owner_id uuid, owner_name text)
language sql
stable
security definer
set search_path = public
as $$
  -- один человек — одна строка, даже если у него несколько кабинетов (берём самый старый)
  select distinct on (w.owner_id) w.id, w.name, w.owner_id, p.full_name
    from public.workspaces w
    join public.profiles p on p.user_id = w.owner_id and p.role = 'buyer' and p.is_active
   where p_tag is null
      or exists (select 1 from public.admin_buyer_notes n where n.user_id = w.owner_id and p_tag = any (n.tags))
   order by w.owner_id, w.created_at
$$;
revoke all on function public._news_audience(text) from public, anon, authenticated;

create or replace function public.admin_news_stats()
returns table (news_id bigint, audience bigint, reads bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
    select n.id,
           (select count(*) from public._news_audience(n.audience_tag) a),
           (select count(*) from public._news_audience(n.audience_tag) a
              join public.platform_news_reads r on r.news_id = n.id and r.user_id = a.owner_id)
      from public.platform_news n
     where n.created_at >= now() - interval '60 days';
end;
$$;
revoke all on function public.admin_news_stats() from public, anon, authenticated;
grant execute on function public.admin_news_stats() to authenticated;

create or replace function public.admin_news_readers(p_id bigint)
returns table (ws_id uuid, ws_name text, owner_name text, read_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_tag text;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select audience_tag into v_tag from public.platform_news where id = p_id;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  return query
    select a.ws_id, a.ws_name, a.owner_name, r.read_at
      from public._news_audience(v_tag) a
      left join public.platform_news_reads r on r.news_id = p_id and r.user_id = a.owner_id
     order by r.read_at is not null, r.read_at desc, a.ws_name;
end;
$$;
revoke all on function public.admin_news_readers(bigint) from public, anon, authenticated;
grant execute on function public.admin_news_readers(bigint) to authenticated;


insert into public.schema_migrations (version, name) values (86, 'migration_86_buyer_card.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
