-- =====================================================
-- ULA FACTORY — миграция 83: Telegram клиента переходит на его новые заказы
--
-- ЗАЧЕМ. Подписка клиента на статусы в Telegram (файл 25, order_tg_subs) привязана к одному заказу.
-- Клиент подключился на первом заказе — а о втором уже ничего не узнает, пока снова не откроет ссылку
-- и не нажмёт «Start». На деле почти никто этого не делает, и автоматические сообщения не доходят.
--
-- КАК УСТРОЕНО.
--   • Новый заказ (или заказ, которому только что указали клиента) сам получает те же чаты Telegram,
--     что подписаны на другие заказы ЭТОГО ЖЕ клиента в ЭТОМ ЖЕ кабинете. Язык берётся из подписки.
--   • Берутся только живые подписки: если клиент отключил уведомления или байер заменил/отключил
--     ссылку (файл 25 удаляет подписки), переносить нечего.
--   • last_status = текущий статус заказа: первое сообщение уйдёт при следующей смене статуса,
--     как и при обычной подписке. Сообщение «заказ создан» этот файл НЕ отправляет.
--   • Клиент отключает уведомления на странице любого заказа, как и раньше.
--
-- Заказы, клиенты, платежи и аккаунты этот файл НЕ меняет: только добавляет строки в order_tg_subs.
--
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: в базе есть schema_migrations, и ни один файл новее 83 ещё не запущен.
-- Как запустить: SQL Editor → вставить весь файл → Run (одной транзакцией; при ошибке откатывается целиком).
-- Можно запускать повторно.
-- =====================================================
begin;

-- ⛔ ЗАЩИТА
do $$
begin
  if to_regclass('public.schema_migrations') is null then
    raise exception 'СТОП: в базе нет schema_migrations — сначала запустите предыдущие файлы. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 83) then
    raise exception 'СТОП: файл 83 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
  if to_regclass('public.order_tg_subs') is null then
    raise exception 'СТОП: нет таблицы order_tg_subs — сначала запустите файл 25. Ничего не изменено.';
  end if;
end $$;


-- 1. Перенос подписок клиента на его заказ
create or replace function public._order_tg_carry()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.client_id is null or new.status in ('delivered', 'cancelled') then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.client_id is not distinct from old.client_id then
    return new;
  end if;
  insert into public.order_tg_subs (order_id, chat_id, lang, last_status)
  select distinct on (s.chat_id) new.id, s.chat_id, s.lang, new.status
    from public.order_tg_subs s
    join public.orders o on o.id = s.order_id
   where o.client_id = new.client_id
     and o.workspace_id = new.workspace_id
     and o.id <> new.id
   order by s.chat_id, s.created_at desc
  on conflict (order_id, chat_id) do nothing;
  return new;
end;
$$;
revoke all on function public._order_tg_carry() from public, anon, authenticated;

drop trigger if exists orders_tg_carry on public.orders;
create trigger orders_tg_carry after insert or update of client_id on public.orders
  for each row execute function public._order_tg_carry();


-- 2. Один раз: открытые заказы клиентов, которые уже подписаны на другой свой заказ
insert into public.order_tg_subs (order_id, chat_id, lang, last_status)
select distinct on (o.id, s.chat_id) o.id, s.chat_id, s.lang, o.status
  from public.orders o
  join public.orders o2 on o2.client_id = o.client_id and o2.workspace_id = o.workspace_id and o2.id <> o.id
  join public.order_tg_subs s on s.order_id = o2.id
 where o.client_id is not null
   and o.status not in ('delivered', 'cancelled')
 order by o.id, s.chat_id, s.created_at desc
on conflict (order_id, chat_id) do nothing;


insert into public.schema_migrations (version, name) values (83, 'migration_83_client_tg_carry.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
