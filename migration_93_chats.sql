-- =====================================================
-- ULA FACTORY — миграция 93: «Чаты» как в Телеграме — команда и клиенты
--
-- ЗАЧЕМ. Переписка внутри кабинета без сторонних мессенджеров:
--   • личный чат двух сотрудников и группы (например «Логистика», «Проверка качества»);
--   • чат клиента — группа вокруг одного клиента: клиент пишет со своей страницы по ссылке (без регистрации),
--     в чате нужные люди команды — руководитель, менеджер, целые отделы. Чаты с клиентами — тариф Pro и VIP.
-- Инструменты: фото и файлы, голосовые, ответ на сообщение, правка и удаление своих, реакции, закреплённое сообщение,
-- пересылка, «прочитано» (✓✓), без звука, закрепить чат, поиск, заявка клиента «Найти товар».
--
-- ЧТО ДОБАВЛЯЕТСЯ (ничего не удаляется):
--   • chats, chat_members (участники и «прочитано до»), chat_depts (отделы в чате), chat_messages, chat_reactions;
--   • доступ к чату: участник, или его отдел добавлен в чат, или (для чатов клиентов) владелец кабинета.
--     Сотрудник должен быть активным в кабинете. Чужой кабинет и посетитель без входа ничего не видят;
--   • функции для команды: chat_people, chat_list, chat_open_direct, chat_create_group, chat_open_client,
--     chat_update, chat_leave, chat_send, chat_edit, chat_delete, chat_read, chat_react, chat_pin, chat_prefs, chat_search;
--   • функции для клиента по общей ссылке (токен client_cabinets): client_chat, client_chat_open, client_chat_send,
--     client_chat_seen, client_chat_react;
--   • хранилища: chat-files (закрытое, чаты команды) и chat-client (файлы чатов клиентов: читаются по ссылке
--     со случайным именем, класть — только участникам чата и клиенту этого чата);
--   • новые сообщения приходят сразу (Realtime).
--   • ответ команды в чате клиента — клиенту в Telegram, если он подписан у бота на свои заказы
--     (не чаще раза в 15 минут, пока он не прочитал прошлое напоминание; отправляет функция push-notify).
--
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: запущен файл 92. Одной транзакцией, повторный запуск безопасен.
-- Как запустить: SQL Editor → вставить весь файл → Run.
-- =====================================================
begin;

-- ⛔ ЗАЩИТА
do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 92) then
    raise exception 'СТОП: сначала запустите файл 92. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 93) then
    raise exception 'СТОП: файл 93 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
end $$;


-- 1. Таблицы ---------------------------------------------------------------
create table if not exists public.chats (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind         text not null check (kind in ('direct', 'group', 'client')),
  title        text check (title is null or char_length(btrim(title)) between 1 and 80),
  direct_key   text,
  client_id    uuid references public.clients(id) on delete cascade,
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  last_at      timestamptz not null default now(),
  last_text    text,
  last_id      bigint not null default 0,
  pinned_msg   bigint,
  client_seen  bigint not null default 0,
  check ((kind = 'direct') = (direct_key is not null)),
  check ((kind = 'client') = (client_id is not null))
);
create unique index if not exists chats_direct_uidx on public.chats (workspace_id, direct_key) where kind = 'direct';
create unique index if not exists chats_client_uidx on public.chats (client_id) where kind = 'client';
create index if not exists chats_ws_last_idx on public.chats (workspace_id, last_at desc);

create table if not exists public.chat_members (
  chat_id   uuid not null references public.chats(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  is_admin  boolean not null default false,
  implicit  boolean not null default false,   -- true: строка только для «прочитано» и настроек (доступ через отдел или владельца)
  last_read bigint not null default 0,
  muted     boolean not null default false,
  pinned    boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (chat_id, user_id)
);
create index if not exists chat_members_user_idx on public.chat_members (user_id);

create table if not exists public.chat_depts (
  chat_id       uuid not null references public.chats(id) on delete cascade,
  department_id uuid not null references public.ws_departments(id) on delete cascade,
  primary key (chat_id, department_id)
);

create table if not exists public.chat_messages (
  id          bigserial primary key,
  chat_id     uuid not null references public.chats(id) on delete cascade,
  author_user uuid references auth.users(id) on delete set null,
  from_client boolean not null default false,
  kind        text not null default 'text' check (kind in ('text', 'photo', 'file', 'voice', 'product', 'system')),
  body        text check (body is null or char_length(body) <= 4000),
  file_path   text check (file_path is null or char_length(file_path) <= 300),
  file_name   text check (file_name is null or char_length(file_name) <= 200),
  file_size   integer check (file_size is null or file_size between 0 and 52428800),
  file_mime   text check (file_mime is null or char_length(file_mime) <= 100),
  duration    integer check (duration is null or duration between 0 and 900),
  reply_to    bigint references public.chat_messages(id) on delete set null,
  meta        jsonb not null default '{}'::jsonb check (pg_column_size(meta) <= 4000),
  edited_at   timestamptz,
  deleted_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists chat_messages_chat_idx on public.chat_messages (chat_id, id desc);

create table if not exists public.chat_reactions (
  message_id bigint not null references public.chat_messages(id) on delete cascade,
  chat_id    uuid not null references public.chats(id) on delete cascade,
  who        text not null check (who ~ '^(client|[0-9a-f-]{36})$'),
  emoji      text not null check (emoji in ('👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '✅', '👌')),
  created_at timestamptz not null default now(),
  primary key (message_id, who)
);
create index if not exists chat_reactions_chat_idx on public.chat_reactions (chat_id);

alter table public.chats          enable row level security;
alter table public.chat_members   enable row level security;
alter table public.chat_depts     enable row level security;
alter table public.chat_messages  enable row level security;
alter table public.chat_reactions enable row level security;
revoke all on public.chats, public.chat_members, public.chat_depts, public.chat_messages, public.chat_reactions from anon, authenticated;
grant select on public.chats, public.chat_members, public.chat_depts, public.chat_messages, public.chat_reactions to authenticated;
revoke all on sequence public.chat_messages_id_seq from anon, authenticated;


-- 2. Кто есть кто ------------------------------------------------------------
-- активный сотрудник кабинета (любой: владелец, полный доступ или только свои заказы)
create or replace function public._chat_staff(p_ws uuid, p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_ws is not null and p_uid is not null and exists (
    select 1 from public.workspace_members m
      join public.profiles p on p.user_id = m.user_id and p.is_active
     where m.workspace_id = p_ws and m.user_id = p_uid and m.deactivated_at is null);
$$;
revoke all on function public._chat_staff(uuid, uuid) from public, anon, authenticated;

create or replace function public._chat_access(p_chat uuid, p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.chats c
      join public.workspace_members m on m.workspace_id = c.workspace_id and m.user_id = p_uid and m.deactivated_at is null
      join public.profiles p on p.user_id = m.user_id and p.is_active
     where c.id = p_chat
       and (exists (select 1 from public.chat_members cm where cm.chat_id = c.id and cm.user_id = p_uid and not cm.implicit)
            or (c.kind <> 'direct' and m.department_id is not null
                and exists (select 1 from public.chat_depts d where d.chat_id = c.id and d.department_id = m.department_id))
            or (c.kind = 'client' and m.role = 'owner')));
$$;
revoke all on function public._chat_access(uuid, uuid) from public, anon, authenticated;

create or replace function public.can_chat(p_chat uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public._chat_access(p_chat, auth.uid());
$$;
revoke all on function public.can_chat(uuid) from public, anon;
grant execute on function public.can_chat(uuid) to authenticated;

-- управлять чатом: админ чата или владелец кабинета (в личном чате — никто)
create or replace function public._chat_manager(p_chat uuid, p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.chats c
     where c.id = p_chat and c.kind <> 'direct' and public._chat_access(c.id, p_uid)
       and (exists (select 1 from public.chat_members cm where cm.chat_id = c.id and cm.user_id = p_uid and cm.is_admin and not cm.implicit)
            or exists (select 1 from public.workspace_members m where m.workspace_id = c.workspace_id and m.user_id = p_uid and m.role = 'owner')));
$$;
revoke all on function public._chat_manager(uuid, uuid) from public, anon, authenticated;

create or replace function public._chat_client_on(p_ws uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public._ws_plan(p_ws) in ('pro', 'vip');
$$;
revoke all on function public._chat_client_on(uuid) from public, anon, authenticated;

drop policy if exists "chats: read" on public.chats;
create policy "chats: read" on public.chats for select to authenticated using (public.can_chat(id));
drop policy if exists "chat_members: read" on public.chat_members;
create policy "chat_members: read" on public.chat_members for select to authenticated using (public.can_chat(chat_id));
drop policy if exists "chat_depts: read" on public.chat_depts;
create policy "chat_depts: read" on public.chat_depts for select to authenticated using (public.can_chat(chat_id));
drop policy if exists "chat_messages: read" on public.chat_messages;
create policy "chat_messages: read" on public.chat_messages for select to authenticated using (public.can_chat(chat_id));
drop policy if exists "chat_reactions: read" on public.chat_reactions;
create policy "chat_reactions: read" on public.chat_reactions for select to authenticated using (public.can_chat(chat_id));


-- 3. Служебное ---------------------------------------------------------------
-- превью последнего сообщения в списке чатов
create or replace function public._chat_preview(p_kind text, p_body text, p_name text)
returns text
language sql
immutable
set search_path = public
as $$
  select left(coalesce(nullif(btrim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g')), ''),
                       case p_kind when 'photo' then '📷' when 'voice' then '🎤' when 'file' then '📎 ' || coalesce(p_name, '')
                                   when 'product' then '🔎' else '' end), 200);
$$;

create or replace function public._chat_touch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.kind <> 'system' then
    update public.chats set last_at = new.created_at, last_id = new.id,
           last_text = public._chat_preview(new.kind, new.body, new.file_name)
     where id = new.chat_id;
  else
    update public.chats set last_at = new.created_at, last_id = new.id where id = new.chat_id;
  end if;
  return new;
end;
$$;
revoke all on function public._chat_touch() from public, anon, authenticated;
drop trigger if exists chat_messages_touch on public.chat_messages;
create trigger chat_messages_touch after insert on public.chat_messages for each row execute function public._chat_touch();

-- файл сообщения: лежит в нужном хранилище и в папке этого чата
create or replace function public._chat_file_ok(p_chat uuid, p_kind text, p_path text, p_client boolean)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_path is not null
     and split_part(p_path, '/', 1) = p_chat::text
     and (case when p_client then split_part(p_path, '/', 2) like 'c-%' else true end)
     and exists (select 1 from storage.objects o
                  where o.name = p_path
                    and o.bucket_id = (select case when c.kind = 'client' then 'chat-client' else 'chat-files' end from public.chats c where c.id = p_chat));
$$;
revoke all on function public._chat_file_ok(uuid, text, text, boolean) from public, anon, authenticated;

-- проверка и запись сообщения (общая для команды и клиента)
create or replace function public._chat_insert(p_chat uuid, p_uid uuid, p_client boolean, p_kind text, p_body text,
                                               p_file jsonb, p_reply bigint, p_meta jsonb)
returns bigint
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_txt  text := nullif(btrim(coalesce(p_body, '')), '');
  v_kind text := coalesce(nullif(p_kind, ''), 'text');
  v_meta jsonb := coalesce(p_meta, '{}'::jsonb);
  v_path text := nullif(p_file->>'path', '');
  v_id   bigint;
begin
  if v_kind not in ('text', 'photo', 'file', 'voice', 'product') then raise exception 'bad_kind' using errcode = '22023'; end if;
  if v_txt is not null and char_length(v_txt) > 4000 then raise exception 'too_long' using errcode = '22023'; end if;
  if jsonb_typeof(v_meta) <> 'object' or pg_column_size(v_meta) > 3000 then raise exception 'bad_meta' using errcode = '22023'; end if;
  -- только известные поля: пересланное от кого, заявка «Найти товар»
  v_meta := (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(v_meta) e(k, v)
              where k in ('fwd', 'link', 'qty', 'price', 'note', 'w', 'h'));
  if v_kind = 'text' and v_txt is null then raise exception 'empty' using errcode = '22023'; end if;
  if v_kind in ('photo', 'file', 'voice') and not public._chat_file_ok(p_chat, v_kind, v_path, p_client) then
    raise exception 'file_not_found' using errcode = 'P0002';
  end if;
  if v_kind = 'product' and v_txt is null and v_path is null and coalesce(v_meta->>'link', '') = '' then
    raise exception 'empty' using errcode = '22023';
  end if;
  if v_kind = 'product' and v_path is not null and not public._chat_file_ok(p_chat, 'photo', v_path, p_client) then
    raise exception 'file_not_found' using errcode = 'P0002';
  end if;
  if v_kind not in ('photo', 'file', 'voice', 'product') then v_path := null; end if;
  if p_reply is not null and not exists (select 1 from public.chat_messages r where r.id = p_reply and r.chat_id = p_chat) then
    p_reply := null;
  end if;
  insert into public.chat_messages (chat_id, author_user, from_client, kind, body, file_path, file_name, file_size, file_mime, duration, reply_to, meta)
  values (p_chat, case when p_client then null else p_uid end, p_client, v_kind, v_txt, v_path,
          case when v_path is null then null else left(nullif(btrim(coalesce(p_file->>'name', '')), ''), 200) end,
          case when v_path is null then null else least(greatest(coalesce((p_file->>'size')::numeric, 0), 0), 52428800)::int end,
          case when v_path is null then null else left(nullif(p_file->>'mime', ''), 100) end,
          case when v_kind = 'voice' then least(greatest(coalesce((p_file->>'dur')::numeric, 0), 0), 900)::int end,
          p_reply, v_meta)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public._chat_insert(uuid, uuid, boolean, text, text, jsonb, bigint, jsonb) from public, anon, authenticated;

create or replace function public._chat_system(p_chat uuid, p_uid uuid, p_meta jsonb)
returns void
language sql
volatile
security definer
set search_path = public
as $$
  insert into public.chat_messages (chat_id, author_user, kind, meta) values (p_chat, p_uid, 'system', coalesce(p_meta, '{}'::jsonb));
$$;
revoke all on function public._chat_system(uuid, uuid, jsonb) from public, anon, authenticated;


-- 4. Команда ---------------------------------------------------------------
-- люди и отделы кабинета: для имён, аватаров и выбора участников
create or replace function public.chat_people(p_ws uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public._chat_staff(p_ws, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'me', auth.uid(),
    'client_chats', public._chat_client_on(p_ws),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.user_id, 'name', coalesce(nullif(btrim(p.full_name), ''), split_part(u.email, '@', 1)),
               'title', m.title, 'dept', m.department_id, 'owner', m.role = 'owner', 'avatar', p.avatar_path)
               order by (m.role = 'owner') desc, coalesce(p.full_name, u.email))
        from public.workspace_members m
        join public.profiles p on p.user_id = m.user_id and p.is_active
        left join auth.users u on u.id = m.user_id
       where m.workspace_id = p_ws and m.deactivated_at is null), '[]'::jsonb),
    'depts', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name) order by d.name)
        from public.ws_departments d where d.workspace_id = p_ws), '[]'::jsonb));
end;
$$;

-- список моих чатов: непрочитанные, «прочитано собеседником до», настройки
create or replace function public.chat_list(p_ws uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
begin
  if not public._chat_staff(p_ws, v_me) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(x order by (x->>'pinned')::boolean desc, x->>'last_at' desc)
      from (
        select jsonb_build_object(
                 'id', c.id, 'kind', c.kind, 'title', c.title, 'client_id', c.client_id,
                 'client_name', cl.name, 'client_phone', cl.phone,
                 'last_at', c.last_at, 'last_text', c.last_text, 'last_id', c.last_id, 'pinned_msg', c.pinned_msg,
                 'last_author', (select case when lm.from_client then 'client' else lm.author_user::text end
                                   from public.chat_messages lm where lm.id = c.last_id),
                 'unread', (select count(*) from public.chat_messages x
                             where x.chat_id = c.id and x.id > coalesce(me.last_read, 0) and x.deleted_at is null
                               and x.kind <> 'system' and (x.from_client or x.author_user is distinct from v_me)),
                 'my_read', coalesce(me.last_read, 0),
                 'others_read', greatest(coalesce((select max(o.last_read) from public.chat_members o where o.chat_id = c.id and o.user_id <> v_me), 0),
                                         case when c.kind = 'client' then c.client_seen else 0 end),
                 'muted', coalesce(me.muted, false), 'pinned', coalesce(me.pinned, false),
                 'admin', public._chat_manager(c.id, v_me),
                 'members', (select coalesce(jsonb_agg(cm.user_id), '[]'::jsonb) from public.chat_members cm where cm.chat_id = c.id and not cm.implicit),
                 'depts', (select coalesce(jsonb_agg(cd.department_id), '[]'::jsonb) from public.chat_depts cd where cd.chat_id = c.id)
               ) x
          from public.chats c
          left join public.chat_members me on me.chat_id = c.id and me.user_id = v_me
          left join public.clients cl on cl.id = c.client_id
         where c.workspace_id = p_ws and public._chat_access(c.id, v_me)
           and (c.kind <> 'client' or c.last_id > 0)
      ) s), '[]'::jsonb);
end;
$$;

create or replace function public.chat_open_direct(p_ws uuid, p_user uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_me  uuid := auth.uid();
  v_key text;
  v_id  uuid;
begin
  if not public._chat_staff(p_ws, v_me) or not public._chat_staff(p_ws, p_user) or p_user = v_me then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_key := least(v_me::text, p_user::text) || ':' || greatest(v_me::text, p_user::text);
  select id into v_id from public.chats where workspace_id = p_ws and kind = 'direct' and direct_key = v_key;
  if v_id is null then
    insert into public.chats (workspace_id, kind, direct_key, created_by) values (p_ws, 'direct', v_key, v_me)
    on conflict (workspace_id, direct_key) where kind = 'direct' do nothing
    returning id into v_id;
    if v_id is null then select id into v_id from public.chats where workspace_id = p_ws and kind = 'direct' and direct_key = v_key; end if;
  end if;
  insert into public.chat_members (chat_id, user_id) values (v_id, v_me), (v_id, p_user)
  on conflict (chat_id, user_id) do update set implicit = false;
  return v_id;
end;
$$;

-- добавить людей и отделы (только сотрудники этого кабинета и его отделы)
create or replace function public._chat_add(p_chat uuid, p_ws uuid, p_users uuid[], p_depts uuid[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_u uuid[];
  v_d uuid[];
begin
  select coalesce(array_agg(distinct u), '{}') into v_u from unnest(coalesce(p_users, '{}')) u
   where public._chat_staff(p_ws, u)
     and not exists (select 1 from public.chat_members cm where cm.chat_id = p_chat and cm.user_id = u and not cm.implicit);
  insert into public.chat_members (chat_id, user_id) select p_chat, u from unnest(v_u) u
  on conflict (chat_id, user_id) do update set implicit = false;
  select coalesce(array_agg(distinct d), '{}') into v_d from unnest(coalesce(p_depts, '{}')) d
   where exists (select 1 from public.ws_departments wd where wd.id = d and wd.workspace_id = p_ws)
     and not exists (select 1 from public.chat_depts cd where cd.chat_id = p_chat and cd.department_id = d);
  insert into public.chat_depts (chat_id, department_id) select p_chat, d from unnest(v_d) d on conflict do nothing;
  return jsonb_build_object('users', to_jsonb(v_u), 'depts', to_jsonb(v_d));
end;
$$;
revoke all on function public._chat_add(uuid, uuid, uuid[], uuid[]) from public, anon, authenticated;

create or replace function public.chat_create_group(p_ws uuid, p_title text, p_users uuid[], p_depts uuid[])
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
  v_t  text := nullif(btrim(coalesce(p_title, '')), '');
begin
  if not public._chat_staff(p_ws, v_me) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_t is null or char_length(v_t) > 80 then raise exception 'bad_title' using errcode = '22023'; end if;
  if (select count(*) from public.chats where workspace_id = p_ws and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too_fast' using errcode = 'P0001';
  end if;
  insert into public.chats (workspace_id, kind, title, created_by) values (p_ws, 'group', v_t, v_me) returning id into v_id;
  insert into public.chat_members (chat_id, user_id, is_admin) values (v_id, v_me, true);
  perform public._chat_add(v_id, p_ws, p_users, p_depts);
  perform public._chat_system(v_id, v_me, jsonb_build_object('sys', 'created'));
  return v_id;
end;
$$;

-- чат клиента: один на клиента; открыть или создать (Pro и VIP)
create or replace function public.chat_open_client(p_ws uuid, p_client uuid, p_users uuid[] default null, p_depts uuid[] default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_me    uuid := auth.uid();
  v_id    uuid;
  v_owner uuid;
begin
  if not public._chat_staff(p_ws, v_me) or not public._ws_full(p_ws, v_me) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.clients where id = p_client and workspace_id = p_ws) then raise exception 'client_not_found' using errcode = 'P0002'; end if;
  select id into v_id from public.chats where kind = 'client' and client_id = p_client;
  if v_id is null then
    if not public._chat_client_on(p_ws) then raise exception 'plan_chat' using errcode = 'P0001'; end if;
    insert into public.chats (workspace_id, kind, client_id, created_by) values (p_ws, 'client', p_client, v_me)
    on conflict (client_id) where kind = 'client' do nothing
    returning id into v_id;
    if v_id is null then select id into v_id from public.chats where kind = 'client' and client_id = p_client; end if;
    select owner_id into v_owner from public.workspaces where id = p_ws;
    insert into public.chat_members (chat_id, user_id, is_admin) values (v_id, v_me, true) on conflict (chat_id, user_id) do update set implicit = false, is_admin = true;
    if v_owner is not null and v_owner <> v_me and public._chat_staff(p_ws, v_owner) then
      insert into public.chat_members (chat_id, user_id, is_admin) values (v_id, v_owner, true) on conflict (chat_id, user_id) do update set implicit = false;
    end if;
    perform public._chat_system(v_id, v_me, jsonb_build_object('sys', 'created'));
  elsif not public._chat_access(v_id, v_me) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_users is not null or p_depts is not null then perform public.chat_update(v_id, null, p_users, null, p_depts, null); end if;
  return v_id;
end;
$$;

-- название, добавить / убрать людей и отделы (админ чата или владелец кабинета)
create or replace function public.chat_update(p_chat uuid, p_title text, p_add_users uuid[], p_remove_users uuid[],
                                              p_add_depts uuid[], p_remove_depts uuid[])
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_me  uuid := auth.uid();
  c     record;
  v_add jsonb;
  v_rm  uuid[];
  v_rd  uuid[];
begin
  select * into c from public.chats where id = p_chat;
  if c.id is null or not public._chat_manager(p_chat, v_me) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_title is not null and c.kind = 'group' then
    if char_length(btrim(p_title)) not between 1 and 80 then raise exception 'bad_title' using errcode = '22023'; end if;
    if btrim(p_title) is distinct from c.title then
      update public.chats set title = btrim(p_title) where id = p_chat;
      perform public._chat_system(p_chat, v_me, jsonb_build_object('sys', 'title', 'title', btrim(p_title)));
    end if;
  end if;
  v_add := public._chat_add(p_chat, c.workspace_id, p_add_users, p_add_depts);
  if jsonb_array_length(v_add->'users') > 0 or jsonb_array_length(v_add->'depts') > 0 then
    perform public._chat_system(p_chat, v_me, jsonb_build_object('sys', 'added', 'users', v_add->'users', 'depts', v_add->'depts'));
  end if;
  with d as (delete from public.chat_members where chat_id = p_chat and not implicit and user_id = any (coalesce(p_remove_users, '{}')) and user_id <> v_me
             returning user_id)
  select coalesce(array_agg(user_id), '{}') into v_rm from d;
  with d as (delete from public.chat_depts where chat_id = p_chat and department_id = any (coalesce(p_remove_depts, '{}')) returning department_id)
  select coalesce(array_agg(department_id), '{}') into v_rd from d;
  if cardinality(v_rm) > 0 or cardinality(v_rd) > 0 then
    perform public._chat_system(p_chat, v_me, jsonb_build_object('sys', 'removed', 'users', to_jsonb(v_rm), 'depts', to_jsonb(v_rd)));
  end if;
end;
$$;

create or replace function public.chat_leave(p_chat uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_k  text;
begin
  select kind into v_k from public.chats where id = p_chat;
  if v_k is null or v_k = 'direct' or not exists (select 1 from public.chat_members where chat_id = p_chat and user_id = v_me and not implicit) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from public.chat_members where chat_id = p_chat and user_id = v_me;
  perform public._chat_system(p_chat, v_me, jsonb_build_object('sys', 'left'));
  -- последний админ ушёл — админом становится самый давний участник
  if not exists (select 1 from public.chat_members where chat_id = p_chat and is_admin and not implicit) then
    update public.chat_members set is_admin = true
     where (chat_id, user_id) = (select chat_id, user_id from public.chat_members where chat_id = p_chat and not implicit order by joined_at limit 1);
  end if;
end;
$$;

create or replace function public.chat_send(p_chat uuid, p_kind text, p_body text, p_file jsonb default null,
                                            p_reply bigint default null, p_meta jsonb default null)
returns bigint
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  c    record;
  v_id bigint;
begin
  select * into c from public.chats where id = p_chat;
  if c.id is null or not public._chat_access(p_chat, v_me) then raise exception 'forbidden' using errcode = '42501'; end if;
  if c.kind = 'client' and not public._chat_client_on(c.workspace_id) then raise exception 'plan_chat' using errcode = 'P0001'; end if;
  if (select count(*) from public.chat_messages m where m.author_user = v_me and m.created_at > now() - interval '1 minute') >= 60 then
    raise exception 'too_fast' using errcode = 'P0001';
  end if;
  v_id := public._chat_insert(p_chat, v_me, false, p_kind, p_body, p_file, p_reply, p_meta);
  insert into public.chat_members (chat_id, user_id, implicit, last_read) values (p_chat, v_me, true, v_id)
  on conflict (chat_id, user_id) do update set last_read = greatest(public.chat_members.last_read, excluded.last_read);
  return v_id;
end;
$$;

-- изменить своё сообщение (текст и подпись) — в течение 48 часов
create or replace function public.chat_edit(p_msg bigint, p_body text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  m     record;
  v_txt text := nullif(btrim(coalesce(p_body, '')), '');
begin
  select * into m from public.chat_messages where id = p_msg;
  if m.id is null or m.from_client or m.author_user is distinct from auth.uid() or m.deleted_at is not null or m.kind = 'system'
     or not public.can_chat(m.chat_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if m.created_at < now() - interval '48 hours' then raise exception 'too_late' using errcode = 'P0001'; end if;
  if (m.kind = 'text' and v_txt is null) or char_length(coalesce(v_txt, '')) > 4000 then raise exception 'bad_body' using errcode = '22023'; end if;
  update public.chat_messages set body = v_txt, edited_at = now() where id = p_msg;
  if (select last_id from public.chats where id = m.chat_id) = p_msg then
    update public.chats set last_text = public._chat_preview(m.kind, v_txt, m.file_name) where id = m.chat_id;
  end if;
end;
$$;

-- удалить: своё — всегда; чужое — админ чата или владелец кабинета (кроме личных чатов). Возвращает путь файла,
-- чтобы сайт удалил его из хранилища.
create or replace function public.chat_delete(p_msg bigint)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  m record;
begin
  select * into m from public.chat_messages where id = p_msg;
  if m.id is null or m.deleted_at is not null or m.kind = 'system' or not public.can_chat(m.chat_id)
     or not ((not m.from_client and m.author_user = auth.uid()) or public._chat_manager(m.chat_id, auth.uid())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.chat_messages set deleted_at = now(), body = null, file_path = null, file_name = null, file_size = null,
         file_mime = null, duration = null, meta = '{}'::jsonb where id = p_msg;
  delete from public.chat_reactions where message_id = p_msg;
  update public.chats set pinned_msg = null where id = m.chat_id and pinned_msg = p_msg;
  if (select last_id from public.chats where id = m.chat_id) = p_msg then
    update public.chats set last_text = null where id = m.chat_id;
  end if;
  return m.file_path;
end;
$$;

create or replace function public.chat_read(p_chat uuid, p_upto bigint)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_last bigint;
begin
  if not public.can_chat(p_chat) then raise exception 'forbidden' using errcode = '42501'; end if;
  select last_id into v_last from public.chats where id = p_chat;
  insert into public.chat_members (chat_id, user_id, implicit, last_read) values (p_chat, auth.uid(), true, least(coalesce(p_upto, 0), v_last))
  on conflict (chat_id, user_id) do update set last_read = greatest(public.chat_members.last_read, excluded.last_read);
end;
$$;

create or replace function public.chat_react(p_msg bigint, p_emoji text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  m record;
  v_who text := auth.uid()::text;
begin
  select * into m from public.chat_messages where id = p_msg;
  if m.id is null or m.deleted_at is not null or m.kind = 'system' or not public.can_chat(m.chat_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if exists (select 1 from public.chat_reactions where message_id = p_msg and who = v_who and emoji = p_emoji) then
    delete from public.chat_reactions where message_id = p_msg and who = v_who;
  else
    insert into public.chat_reactions (message_id, chat_id, who, emoji) values (p_msg, m.chat_id, v_who, p_emoji)
    on conflict (message_id, who) do update set emoji = excluded.emoji, created_at = now();
  end if;
end;
$$;

create or replace function public.chat_pin(p_chat uuid, p_msg bigint)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if not public.can_chat(p_chat) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_msg is not null and not exists (select 1 from public.chat_messages where id = p_msg and chat_id = p_chat and deleted_at is null and kind <> 'system') then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  update public.chats set pinned_msg = p_msg where id = p_chat;
end;
$$;

-- без звука / закрепить чат вверху списка (свои настройки)
create or replace function public.chat_prefs(p_chat uuid, p_muted boolean, p_pinned boolean)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if not public.can_chat(p_chat) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.chat_members (chat_id, user_id, implicit, muted, pinned)
  values (p_chat, auth.uid(), true, coalesce(p_muted, false), coalesce(p_pinned, false))
  on conflict (chat_id, user_id) do update
    set muted = coalesce(p_muted, public.chat_members.muted), pinned = coalesce(p_pinned, public.chat_members.pinned);
end;
$$;

create or replace function public.chat_search(p_ws uuid, p_q text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_q text := btrim(coalesce(p_q, ''));
begin
  if not public._chat_staff(p_ws, auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(v_q) < 2 then return '[]'::jsonb; end if;
  v_q := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', m.id, 'chat_id', m.chat_id, 'body', left(coalesce(m.body, m.file_name), 300),
                                        'at', m.created_at, 'author', m.author_user, 'client', m.from_client) order by m.id desc)
      from (select m.* from public.chat_messages m join public.chats c on c.id = m.chat_id
             where c.workspace_id = p_ws and m.deleted_at is null and m.kind <> 'system'
               and (m.body ilike v_q or m.file_name ilike v_q)
               and public._chat_access(c.id, auth.uid())
             order by m.id desc limit 60) m), '[]'::jsonb);
end;
$$;


-- 5. Клиент по общей ссылке (токен из client_cabinets) ------------------------
create or replace function public._chat_cab(p_token text)
returns record
language sql
stable
security definer
set search_path = public
as $$
  select cc.workspace_id, cc.client_id
    from public.client_cabinets cc
   where p_token ~ '^[a-f0-9]{32}$' and cc.token = p_token and cc.client_id is not null
   limit 1;
$$;
revoke all on function public._chat_cab(text) from public, anon, authenticated;

-- сообщения для клиента: имя автора из команды, без служебных полей
create or replace function public._chat_client_msgs(p_chat uuid, p_after bigint, p_before bigint)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(x order by (x->>'id')::bigint), '[]'::jsonb) from (
    select jsonb_build_object(
             'id', m.id, 'kind', m.kind, 'mine', m.from_client, 'body', m.body,
             'author', case when m.from_client then null else coalesce(nullif(btrim(p.full_name), ''), '—') end,
             'file', m.file_path, 'file_name', m.file_name, 'file_size', m.file_size, 'file_mime', m.file_mime, 'dur', m.duration,
             'reply_to', m.reply_to, 'meta', m.meta, 'edited', m.edited_at is not null, 'deleted', m.deleted_at is not null,
             'at', m.created_at,
             'reactions', (select coalesce(jsonb_agg(jsonb_build_object('e', r.emoji, 'me', r.who = 'client')), '[]'::jsonb)
                             from public.chat_reactions r where r.message_id = m.id)) x
      from public.chat_messages m
      left join public.profiles p on p.user_id = m.author_user
     where m.chat_id = p_chat and m.kind <> 'system'
       and (p_after is null or m.id > p_after)
       and (p_before is null or m.id < p_before)
     order by m.id desc
     limit 80) s;
$$;
revoke all on function public._chat_client_msgs(uuid, bigint, bigint) from public, anon, authenticated;

-- состояние чата для клиента: включён ли, есть ли чат, сообщения после p_after (или старше p_before)
create or replace function public.client_chat(p_token text, p_after bigint default null, p_before bigint default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_ws uuid; v_cl uuid;
  c    record;
begin
  select workspace_id, client_id into v_ws, v_cl from public._chat_cab(p_token) as t(workspace_id uuid, client_id uuid);
  if v_ws is null then return jsonb_build_object('on', false); end if;
  select * into c from public.chats where kind = 'client' and client_id = v_cl;
  if c.id is null then return jsonb_build_object('on', public._chat_client_on(v_ws), 'chat', null); end if;
  return jsonb_build_object(
    'on', public._chat_client_on(v_ws), 'chat', c.id, 'pinned', c.pinned_msg, 'seen', c.client_seen,
    'team_read', coalesce((select max(last_read) from public.chat_members where chat_id = c.id), 0),
    'unread', (select count(*) from public.chat_messages m where m.chat_id = c.id and m.id > c.client_seen and not m.from_client
                and m.kind <> 'system' and m.deleted_at is null),
    'messages', public._chat_client_msgs(c.id, p_after, p_before));
end;
$$;

-- клиент нажал «Написать»: чат создаётся (Pro и VIP), в нём владелец кабинета
create or replace function public.client_chat_open(p_token text)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_ws uuid; v_cl uuid; v_id uuid; v_owner uuid;
begin
  select workspace_id, client_id into v_ws, v_cl from public._chat_cab(p_token) as t(workspace_id uuid, client_id uuid);
  if v_ws is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not public._chat_client_on(v_ws) then raise exception 'plan_chat' using errcode = 'P0001'; end if;
  select id into v_id from public.chats where kind = 'client' and client_id = v_cl;
  if v_id is null then
    insert into public.chats (workspace_id, kind, client_id) values (v_ws, 'client', v_cl)
    on conflict (client_id) where kind = 'client' do nothing returning id into v_id;
    if v_id is null then select id into v_id from public.chats where kind = 'client' and client_id = v_cl; end if;
    select owner_id into v_owner from public.workspaces where id = v_ws;
    if v_owner is not null and public._chat_staff(v_ws, v_owner) then
      insert into public.chat_members (chat_id, user_id, is_admin) values (v_id, v_owner, true) on conflict (chat_id, user_id) do update set implicit = false;
    end if;
  end if;
  return v_id;
end;
$$;

create or replace function public.client_chat_send(p_token text, p_kind text, p_body text, p_file jsonb default null,
                                                   p_reply bigint default null, p_meta jsonb default null)
returns bigint
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_ws uuid; v_cl uuid; v_chat uuid; v_id bigint;
begin
  select workspace_id, client_id into v_ws, v_cl from public._chat_cab(p_token) as t(workspace_id uuid, client_id uuid);
  if v_ws is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  v_chat := public.client_chat_open(p_token);
  if (select count(*) from public.chat_messages m where m.chat_id = v_chat and m.from_client and m.created_at > now() - interval '1 minute') >= 15 then
    raise exception 'too_fast' using errcode = 'P0001';
  end if;
  if (select count(*) from public.chat_messages m where m.chat_id = v_chat and m.from_client and m.created_at > now() - interval '1 day') >= 500 then
    raise exception 'too_many_messages' using errcode = 'P0001';
  end if;
  v_id := public._chat_insert(v_chat, null, true, p_kind, p_body, p_file, p_reply, p_meta);
  update public.chats set client_seen = greatest(client_seen, v_id) where id = v_chat;
  return v_id;
end;
$$;

create or replace function public.client_chat_seen(p_token text, p_upto bigint)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_ws uuid; v_cl uuid;
begin
  select workspace_id, client_id into v_ws, v_cl from public._chat_cab(p_token) as t(workspace_id uuid, client_id uuid);
  if v_ws is null then return; end if;
  update public.chats set client_seen = greatest(client_seen, least(coalesce(p_upto, 0), last_id))
   where kind = 'client' and client_id = v_cl;
end;
$$;

create or replace function public.client_chat_react(p_token text, p_msg bigint, p_emoji text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_ws uuid; v_cl uuid; m record;
begin
  select workspace_id, client_id into v_ws, v_cl from public._chat_cab(p_token) as t(workspace_id uuid, client_id uuid);
  select cm.* into m from public.chat_messages cm join public.chats c on c.id = cm.chat_id
   where cm.id = p_msg and c.kind = 'client' and c.client_id = v_cl;
  if v_ws is null or m.id is null or m.deleted_at is not null or m.kind = 'system' then raise exception 'not_found' using errcode = 'P0002'; end if;
  if exists (select 1 from public.chat_reactions where message_id = p_msg and who = 'client' and emoji = p_emoji) then
    delete from public.chat_reactions where message_id = p_msg and who = 'client';
  else
    insert into public.chat_reactions (message_id, chat_id, who, emoji) values (p_msg, m.chat_id, 'client', p_emoji)
    on conflict (message_id, who) do update set emoji = excluded.emoji, created_at = now();
  end if;
end;
$$;


-- 6. Хранилища файлов ------------------------------------------------------
-- chat-files: чаты команды, закрытое; «<чат>/<случайное>.<расширение>»
-- chat-client: чаты клиентов, файл открывается по ссылке со случайным именем; «<чат>/c-…» — клиент, «<чат>/t-…» — команда
insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-files', 'chat-files', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;
insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-client', 'chat-client', true, 26214400)
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit;

create or replace function public.chat_file_ok(p_bucket text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(p_name, '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9_-]{8,80}(\.[A-Za-z0-9]{1,8})?$'
     and exists (
       select 1 from public.chats c
        where c.id = split_part(p_name, '/', 1)::uuid
          and case
                when p_bucket = 'chat-files' then c.kind <> 'client' and public._chat_access(c.id, auth.uid())
                when p_bucket = 'chat-client' then c.kind = 'client'
                  and (case when split_part(p_name, '/', 2) like 't-%' then public._chat_access(c.id, auth.uid())
                            when split_part(p_name, '/', 2) like 'c-%' then public._chat_client_on(c.workspace_id)
                              and (select count(*) from storage.objects o
                                    where o.bucket_id = 'chat-client' and split_part(o.name, '/', 1) = c.id::text
                                      and split_part(o.name, '/', 2) like 'c-%' and o.created_at > now() - interval '1 day') < 60
                            else false end)
                else false
              end);
$$;
revoke all on function public.chat_file_ok(text, text) from public;
grant execute on function public.chat_file_ok(text, text) to anon, authenticated;

drop policy if exists "chat-files: read"   on storage.objects;
drop policy if exists "chat-files: insert" on storage.objects;
drop policy if exists "chat-files: delete" on storage.objects;
create policy "chat-files: read" on storage.objects for select to authenticated
  using (bucket_id = 'chat-files' and public.chat_file_ok('chat-files', name));
create policy "chat-files: insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-files' and public.chat_file_ok('chat-files', name));
create policy "chat-files: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'chat-files' and public.chat_file_ok('chat-files', name));

-- участник чата клиента видит список файлов чата (нужно, чтобы удалить свой файл); сами файлы открываются по ссылке
create or replace function public.chat_client_read_ok(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(p_name, '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
     and public._chat_access(split_part(p_name, '/', 1)::uuid, auth.uid());
$$;
revoke all on function public.chat_client_read_ok(text) from public, anon;
grant execute on function public.chat_client_read_ok(text) to authenticated;

drop policy if exists "chat-client: read"   on storage.objects;
drop policy if exists "chat-client: insert" on storage.objects;
drop policy if exists "chat-client: delete" on storage.objects;
create policy "chat-client: read" on storage.objects for select to authenticated
  using (bucket_id = 'chat-client' and public.chat_client_read_ok(name));
create policy "chat-client: insert" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'chat-client' and public.chat_file_ok('chat-client', name));
create policy "chat-client: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'chat-client' and split_part(name, '/', 2) like 't-%' and public.chat_file_ok('chat-client', name));


-- 7. Права на функции ----------------------------------------------------------
revoke all on function public._chat_preview(text, text, text) from public, anon, authenticated;
revoke all on function public.chat_people(uuid) from public, anon;
revoke all on function public.chat_list(uuid) from public, anon;
revoke all on function public.chat_open_direct(uuid, uuid) from public, anon;
revoke all on function public.chat_create_group(uuid, text, uuid[], uuid[]) from public, anon;
revoke all on function public.chat_open_client(uuid, uuid, uuid[], uuid[]) from public, anon;
revoke all on function public.chat_update(uuid, text, uuid[], uuid[], uuid[], uuid[]) from public, anon;
revoke all on function public.chat_leave(uuid) from public, anon;
revoke all on function public.chat_send(uuid, text, text, jsonb, bigint, jsonb) from public, anon;
revoke all on function public.chat_edit(bigint, text) from public, anon;
revoke all on function public.chat_delete(bigint) from public, anon;
revoke all on function public.chat_read(uuid, bigint) from public, anon;
revoke all on function public.chat_react(bigint, text) from public, anon;
revoke all on function public.chat_pin(uuid, bigint) from public, anon;
revoke all on function public.chat_prefs(uuid, boolean, boolean) from public, anon;
revoke all on function public.chat_search(uuid, text) from public, anon;
grant execute on function public.chat_people(uuid), public.chat_list(uuid), public.chat_open_direct(uuid, uuid),
  public.chat_create_group(uuid, text, uuid[], uuid[]), public.chat_open_client(uuid, uuid, uuid[], uuid[]),
  public.chat_update(uuid, text, uuid[], uuid[], uuid[], uuid[]), public.chat_leave(uuid),
  public.chat_send(uuid, text, text, jsonb, bigint, jsonb), public.chat_edit(bigint, text), public.chat_delete(bigint),
  public.chat_read(uuid, bigint), public.chat_react(bigint, text), public.chat_pin(uuid, bigint),
  public.chat_prefs(uuid, boolean, boolean), public.chat_search(uuid, text) to authenticated;

revoke all on function public.client_chat(text, bigint, bigint) from public;
revoke all on function public.client_chat_open(text) from public;
revoke all on function public.client_chat_send(text, text, text, jsonb, bigint, jsonb) from public;
revoke all on function public.client_chat_seen(text, bigint) from public;
revoke all on function public.client_chat_react(text, bigint, text) from public;
grant execute on function public.client_chat(text, bigint, bigint), public.client_chat_open(text),
  public.client_chat_send(text, text, text, jsonb, bigint, jsonb), public.client_chat_seen(text, bigint),
  public.client_chat_react(text, bigint, text) to anon, authenticated;


-- 8. Push-уведомления (функция push-notify, действия chat и chat_client) ------------
-- Сообщение «забирается» один раз (push_at): повторный вызов ничего не находит, засыпать людей уведомлениями нельзя.
-- Звать может только сервер (service_role): автор-сотрудник (p_user) или клиент своего чата (p_token).
alter table public.chat_messages add column if not exists push_at timestamptz;
-- Клиенту — в Telegram (если он подписан на свои заказы у бота, order_tg_subs): «вам ответили, откройте чат».
-- Не чаще раза в 15 минут, пока клиент не прочитал прошлое такое сообщение: одно напоминание на пачку ответов.
alter table public.chats add column if not exists client_tg_at  timestamptz;
alter table public.chats add column if not exists client_tg_msg bigint not null default 0;

create or replace function public.chat_push_claim(p_msg bigint, p_user uuid, p_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  m  record;
  c  record;
  v_cl uuid;
  v_to uuid[];
  v_author text;
  v_tg jsonb := '[]'::jsonb;
  v_link text;
begin
  select * into m from public.chat_messages where id = p_msg;
  if m.id is null or m.push_at is not null or m.kind = 'system' or m.deleted_at is not null
     or m.created_at < now() - interval '3 minutes' then
    return null;
  end if;
  if p_user is not null then
    if m.from_client or m.author_user is distinct from p_user then return null; end if;
  else
    select cc.client_id into v_cl from public.client_cabinets cc where coalesce(p_token, '') ~ '^[a-f0-9]{32}$' and cc.token = p_token;
    if v_cl is null or not m.from_client
       or not exists (select 1 from public.chats where id = m.chat_id and kind = 'client' and client_id = v_cl) then
      return null;
    end if;
  end if;
  update public.chat_messages set push_at = now() where id = p_msg and push_at is null;
  if not found then return null; end if;
  select * into c from public.chats where id = m.chat_id;
  select coalesce(array_agg(distinct x.user_id), '{}') into v_to from (
    select cm.user_id from public.chat_members cm where cm.chat_id = c.id and not cm.implicit
    union
    select wm.user_id from public.workspace_members wm join public.chat_depts d on d.department_id = wm.department_id
     where d.chat_id = c.id and c.kind <> 'direct'
    union
    select wm.user_id from public.workspace_members wm where c.kind = 'client' and wm.workspace_id = c.workspace_id and wm.role = 'owner'
  ) x
   where x.user_id is distinct from m.author_user
     and public._chat_access(c.id, x.user_id)
     and not exists (select 1 from public.chat_members mu where mu.chat_id = c.id and mu.user_id = x.user_id and mu.muted);
  -- ответ команды в чате клиента: кому из клиента написать в Telegram и куда вести (общая ссылка ?c=)
  if c.kind = 'client' and not m.from_client and public._chat_client_on(c.workspace_id)
     and (c.client_tg_msg = 0 or c.client_seen >= c.client_tg_msg or c.client_tg_at < now() - interval '15 minutes') then
    select cc.token into v_link from public.client_cabinets cc
     where cc.workspace_id = c.workspace_id and cc.client_id = c.client_id order by cc.created_at desc limit 1;
    if v_link is not null then
      select coalesce(jsonb_agg(jsonb_build_object('chat_id', s.chat_id, 'lang', s.lang)), '[]'::jsonb) into v_tg from (
        select distinct on (t.chat_id) t.chat_id, t.lang
          from public.order_tg_subs t join public.orders o on o.id = t.order_id
         where o.client_id = c.client_id and o.workspace_id = c.workspace_id
         order by t.chat_id, t.created_at desc
         limit 5) s;
      if jsonb_array_length(v_tg) > 0 then
        update public.chats set client_tg_at = now(), client_tg_msg = m.id where id = c.id;
      end if;
    end if;
  end if;
  v_author := case when m.from_client then (select name from public.clients where id = c.client_id)
                   else (select coalesce(nullif(btrim(full_name), ''), '—') from public.profiles where user_id = m.author_user) end;
  return jsonb_build_object(
    'chat', c.id, 'kind', c.kind,
    'title', case c.kind when 'group' then c.title when 'client' then (select name from public.clients where id = c.client_id) end,
    'author', v_author, 'text', public._chat_preview(m.kind, m.body, m.file_name), 'targets', to_jsonb(v_to),
    'client_tg', v_tg, 'link', case when jsonb_array_length(v_tg) > 0 then v_link end,
    'brand', case when jsonb_array_length(v_tg) > 0 then (select name from public.workspaces where id = c.workspace_id) end);
end;
$$;
revoke all on function public.chat_push_claim(bigint, uuid, text) from public, anon, authenticated;
grant execute on function public.chat_push_claim(bigint, uuid, text) to service_role;


-- 9. Новые сообщения приходят сразу (Realtime) ------------------------------
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['chat_messages', 'chat_reactions', 'chats', 'chat_members'] loop
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;


insert into public.schema_migrations (version, name) values (93, 'migration_93_chats.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
