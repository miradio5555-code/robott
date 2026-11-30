-- =====================================================
-- ULA FACTORY — миграция 82: фото байера для клиентов и Telegram-уведомления клиенту по обмену юаней
--
-- ЗАЧЕМ.
--   1) Клиенты на своих страницах (заказ, кабинет, витрина, обмен) видели только логотип кабинета. Байер без
--      логотипа менял фото в профиле — а клиенты продолжали видеть букву. Теперь: есть логотип — показываем
--      логотип; логотипа нет — фото владельца кабинета из профиля (profiles.avatar_path, хранилище avatars).
--   2) Клиент обмена (сом → юань) не узнавал, что байер подтвердил оплату или отправил юани, пока сам не откроет
--      страницу заявки. Теперь на странице заявки клиент один раз нажимает «Получать уведомления в Telegram» —
--      и бот сам пишет: оплата подтверждена, юани отправлены, заявка отменена, новое сообщение от обменника,
--      решение по спору. Так же, как уже работает для заказов (файлы 25 и 57).
--
-- КАК УСТРОЕНО.
--   • ws_brand, get_shop, get_exchange_status — в «brand» новое поле avatar (путь к фото владельца, только когда
--     у кабинета нет логотипа). Остальные поля не меняются: старые страницы работают как раньше.
--   • fx_tg_subs — кто из клиентов подписан на какую заявку (чат Telegram). Пишет и удаляет только функция
--     telegram-notify (действия fx_client_connect / fx_client_disconnect по секретному номеру заявки).
--   • fx_notify_queue — очередь сообщений клиентам. Ставится в той же транзакции, что и смена статуса
--     (триггер на exchange_requests) или новое сообщение обменника/администратора (триггер на exchange_events).
--     Отправляет order-notify-worker (тот же, что для заказов, по расписанию раз в минуту): fx_notify_claim →
--     отправка → fx_notify_finish. Временная ошибка — повтор через 1, 2, 4… минут (не больше 5 попыток),
--     постоянная (бот заблокирован, чат удалён) — сразу «ошибка» и подписка снимается.
--   • Перед отправкой подписка проверяется ещё раз: клиент отключил уведомления — сообщение не уйдёт.
--
-- ЧЬИ ДАННЫЕ. В сообщение клиенту попадают только сумма заявки, название кабинета и текст обменника — то,
-- что клиент и так видит на своей странице. Таблицы закрыты для anon и authenticated, функции очереди — только service_role.
-- Заказы, клиенты, платежи, балансы и аккаунты этот файл НЕ меняет. Суммы и статусы заявок не меняются.
--
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: в базе есть schema_migrations, файл 81 запущен, ни один файл новее 82 ещё не запущен.
-- ПОРЯДОК ВЫПУСКА: 1) этот файл, 2) функции telegram-notify и order-notify-worker, 3) сайт.
-- Как запустить: SQL Editor → вставить весь файл → Run (одной транзакцией; при ошибке откатывается всё). Можно запускать повторно.
-- =====================================================
begin;

-- ⛔ ЗАЩИТА
do $$
begin
  if to_regclass('public.schema_migrations') is null then
    raise exception 'СТОП: в базе нет schema_migrations — сначала запустите предыдущие файлы. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 82) then
    raise exception 'СТОП: файл 82 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
  if not exists (select 1 from public.schema_migrations where version = 81) then
    raise exception 'СТОП: сначала запустите миграцию 81 (фото мест на карте). Ничего не изменено.';
  end if;
end $$;


-- 1. Фото владельца кабинета — только когда логотипа нет (внутренняя функция)
create or replace function public.ws_face(p_ws uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select p.avatar_path
    from public.workspaces w
    join public.profiles p on p.user_id = w.owner_id
   where w.id = p_ws and w.logo_path is null
   limit 1;
$$;
revoke all on function public.ws_face(uuid) from public, anon, authenticated;

-- Бренд кабинета для страниц клиента (функция из файла 28 + avatar)
create or replace function public.ws_brand(p_ws uuid)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object('name', w.name, 'logo', w.logo_path, 'avatar', public.ws_face(w.id), 'fx', public.ws_fx(w.id))
  from public.workspaces w where w.id = p_ws;
$$;
revoke all on function public.ws_brand(uuid) from public, anon, authenticated;

-- Витрина (функция из файла 28 + avatar)
create or replace function public.get_shop(p_token text)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object(
    'name', w.name,
    'logo', w.logo_path,
    'avatar', public.ws_face(w.id),
    'fx', public.ws_fx(w.id),
    'products', coalesce((
      select json_agg(json_build_object(
               'id', p.id, 'title', p.title, 'description', p.description,
               'price', p.price, 'currency', p.currency, 'photo', p.photo_path)
             order by p.sort, p.created_at desc)
        from public.shop_products p
       where p.workspace_id = w.id and p.is_active), '[]'::json))
    from public.workspaces w
   where p_token ~ '^[a-f0-9]{32}$' and w.request_token = p_token
   limit 1;
$$;
revoke all on function public.get_shop(text) from public, anon, authenticated;
grant execute on function public.get_shop(text) to anon, authenticated;


-- 2. Для клиента: статус заявки (функция из файла 78, в brand добавлено avatar)
create or replace function public.get_exchange_status(p_id uuid)
returns json
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform public.fx_autoclose(p_id, null);
  return (
    select json_build_object(
      'status',     r.status,
      'cny',        r.cny,
      'som',        r.som,
      'rate',       r.rate,
      'created_at', r.created_at,
      'paid_at',    r.paid_at,
      'status_at',  r.status_at,
      'eta_until',  r.eta_until,
      'buyer_note', r.buyer_note,
      'has_proof',  r.proof_path is not null,
      'note',       case when r.status = 'new' then w.fx_note end,
      'eta',        w.fx_eta,
      'can_upload', r.status = 'new' and r.proof_path is null and r.created_at > now() - interval '1 day',
      'brand',      json_build_object('name', w.name, 'logo', w.logo_path, 'avatar', public.ws_face(w.id)),
      'sent_at',    r.sent_at,
      'sent_proof', r.sent_proof,
      'close_at',   case when r.status = 'sent' then r.sent_at + interval '24 hours' end,
      'received_at', r.received_at,
      'rating',     r.rating,
      'dispute',    r.dispute,
      'dispute_by', r.dispute_by,
      'dispute_result', r.dispute_result,
      'dispute_note', r.dispute_note,
      'can_dispute', public.fx_can_dispute(r.id, 'client'),
      -- когда клиент сможет открыть спор (если пока нельзя)
      'dispute_from', case
        when r.dispute is not null then null
        when r.status = 'paid' then r.paid_at + interval '2 hours'
        when r.status = 'confirmed' then coalesce(r.eta_until, r.status_at + interval '2 hours') end,
      -- куда получить юани: клиенту — сами реквизиты и отметка о QR (путь к закрытому файлу — нет)
      'recv_method',  r.recv_method,
      'recv_account', r.recv_account,
      'recv_name',    r.recv_name,
      'has_recv_qr',  r.recv_qr is not null,
      'recv_edit',    public.fx_recv_editable(r.status, r.dispute, r.created_at),
      -- чат
      'chat_open',  public.fx_chat_open(r.status, r.dispute, r.created_at, r.status_at),
      'buyer_seen', r.chat_buyer_seen,
      'events', coalesce((select json_agg(json_build_object('id', e.id, 'kind', e.kind, 'author', e.author, 'body', e.body,
                    -- клиенту — только открытые файлы обменника; про свои фото — только отметка, что фото было
                    'file', case when e.file_pub then e.file_path end,
                    'photo', e.file_path is not null,
                    'at', e.created_at) order by e.id)
                    from public.exchange_events e where e.request_id = r.id and e.kind in ('dispute', 'msg', 'resolved')), '[]'::json)
    )
    from public.exchange_requests r
    join public.workspaces w on w.id = r.workspace_id
    where r.id = p_id
      and r.created_at > now() - interval '60 days');
end;
$$;
revoke all on function public.get_exchange_status(uuid) from public, anon, authenticated;
grant execute on function public.get_exchange_status(uuid) to anon, authenticated;


-- 3. Подписки клиентов обмена на Telegram
create table if not exists public.fx_tg_subs (
  request_id uuid not null references public.exchange_requests(id) on delete cascade,
  chat_id    text not null check (char_length(chat_id) <= 40),
  lang       text not null default 'ru' check (lang in ('ru', 'en', 'zh')),
  created_at timestamptz not null default now(),
  primary key (request_id, chat_id)
);
alter table public.fx_tg_subs enable row level security;
revoke all on public.fx_tg_subs from anon, authenticated;


-- 4. Очередь сообщений клиентам обмена: одна строка = одно сообщение одному подписчику
create table if not exists public.fx_notify_queue (
  id              bigserial primary key,
  request_id      uuid not null references public.exchange_requests(id) on delete cascade,
  chat_id         text not null check (char_length(chat_id) <= 40),
  lang            text not null default 'ru' check (lang in ('ru', 'en', 'zh')),
  kind            text not null check (kind in ('confirmed', 'sent', 'cancelled', 'msg', 'resolved')),
  body            text check (body is null or char_length(body) <= 600),
  status          text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'failed', 'skipped')),
  attempts        int  not null default 0,
  next_attempt_at timestamptz not null default now(),
  locked_until    timestamptz,
  last_error      text check (last_error is null or char_length(last_error) <= 200),
  sent_at         timestamptz,
  created_at      timestamptz not null default now()
);
create index if not exists fx_notify_queue_due_idx on public.fx_notify_queue (next_attempt_at) where status in ('pending', 'processing');
alter table public.fx_notify_queue enable row level security;
revoke all on public.fx_notify_queue from anon, authenticated;
revoke all on sequence public.fx_notify_queue_id_seq from anon, authenticated;

-- Смена статуса заявки → сообщение подписчикам (в той же транзакции)
create or replace function public._fx_notify_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- «оплачена» клиент ставит сам, «готово» — сам подтверждает получение; о них не пишем
  if new.status in ('confirmed', 'sent', 'cancelled') then
    insert into public.fx_notify_queue (request_id, chat_id, lang, kind)
    select new.id, s.chat_id, s.lang, new.status from public.fx_tg_subs s where s.request_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function public._fx_notify_status() from public, anon, authenticated;
drop trigger if exists fx_notify_status on public.exchange_requests;
create trigger fx_notify_status after update of status on public.exchange_requests
  for each row when (old.status is distinct from new.status)
  execute function public._fx_notify_status();

-- Сообщение обменника в чате или решение администратора по спору → подписчикам
create or replace function public._fx_notify_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.kind = 'msg' and new.author in ('buyer', 'admin')) or new.kind = 'resolved' then
    insert into public.fx_notify_queue (request_id, chat_id, lang, kind, body)
    select new.request_id, s.chat_id, s.lang, new.kind,
           left(coalesce(nullif(btrim(new.body), ''), case when new.file_path is not null then '📎' end), 600)
      from public.fx_tg_subs s where s.request_id = new.request_id;
  end if;
  return new;
end;
$$;
revoke all on function public._fx_notify_event() from public, anon, authenticated;
drop trigger if exists fx_notify_event on public.exchange_events;
create trigger fx_notify_event after insert on public.exchange_events
  for each row execute function public._fx_notify_event();


-- 5. Для обработчика (только service_role): взять пачку задач
create or replace function public.fx_notify_claim(p_limit int default 20)
returns json
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_out json;
begin
  -- клиент отключил уведомления после события — сообщение не уходит
  update public.fx_notify_queue q set status = 'skipped', last_error = 'unsubscribed', locked_until = null
   where q.status in ('pending', 'processing') and q.next_attempt_at <= now()
     and not exists (select 1 from public.fx_tg_subs s where s.request_id = q.request_id and s.chat_id = q.chat_id);
  -- зависшие «в работе» (обработчик упал) возвращаются в очередь
  update public.fx_notify_queue set status = 'pending'
   where status = 'processing' and locked_until < now();

  with pick as (
    select id from public.fx_notify_queue
     where status = 'pending' and next_attempt_at <= now()
     order by id
     limit greatest(1, least(coalesce(p_limit, 20), 50))
     for update skip locked
  ), upd as (
    update public.fx_notify_queue q
       set status = 'processing', attempts = q.attempts + 1, locked_until = now() + interval '2 minutes'
      from pick where q.id = pick.id
    returning q.*
  )
  select coalesce(json_agg(json_build_object(
           'id', u.id, 'request_id', u.request_id, 'chat_id', u.chat_id, 'lang', u.lang, 'kind', u.kind, 'body', u.body,
           'cny', r.cny, 'som', r.som, 'brand', w.name) order by u.id), '[]'::json)
    into v_out
    from upd u
    join public.exchange_requests r on r.id = u.request_id
    join public.workspaces w on w.id = r.workspace_id;
  return v_out;
end;
$$;
revoke all on function public.fx_notify_claim(int) from public, anon, authenticated;
grant execute on function public.fx_notify_claim(int) to service_role;

-- Результат отправки: p_result = 'sent' | 'retry' | 'failed' (постоянная ошибка — подписка снимается)
create or replace function public.fx_notify_finish(p_id bigint, p_result text, p_error text default null)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  q public.fx_notify_queue;
begin
  select * into q from public.fx_notify_queue where id = p_id and status = 'processing' for update;
  if not found then return; end if;
  if p_result = 'sent' then
    update public.fx_notify_queue set status = 'sent', sent_at = now(), last_error = null, locked_until = null where id = p_id;
  elsif p_result = 'retry' and q.attempts < 5 then
    update public.fx_notify_queue
       set status = 'pending', locked_until = null, last_error = left(p_error, 200),
           next_attempt_at = now() + make_interval(mins => least(60, power(2, q.attempts - 1)::int))
     where id = p_id;
  else
    update public.fx_notify_queue set status = 'failed', locked_until = null, last_error = left(coalesce(p_error, 'failed'), 200) where id = p_id;
    if p_result = 'failed' then
      -- бот заблокирован или чат удалён: дальше не пытаемся
      delete from public.fx_tg_subs where request_id = q.request_id and chat_id = q.chat_id;
    end if;
  end if;
end;
$$;
revoke all on function public.fx_notify_finish(bigint, text, text) from public, anon, authenticated;
grant execute on function public.fx_notify_finish(bigint, text, text) to service_role;


insert into public.schema_migrations (version, name) values (82, 'migration_82_client_face_fx_tg.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
