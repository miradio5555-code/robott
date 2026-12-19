-- =====================================================
-- ULA FACTORY — миграция 91: контакты WeChat — быстро добавить и сразу найти
--
-- ЗАЧЕМ. Раздел «Поставщики» становится записной книжкой контактов WeChat: фабрики, магазины, карго, склады,
-- посредники и просто люди (переводчик, водитель, гид…). Контакт не теряется: WeChat поставщика из заказа
-- сам попадает в справочник.
--
-- ЧТО МЕНЯЕТСЯ (ничего не удаляется, старые записи остаются как были):
--   • suppliers: новые поля
--       kind       — тип: supplier (фабрика / поставщик), shop (магазин 1688, Taobao), cargo, warehouse,
--                    agent (посредник), person (человек — услуги), other. Старые записи — supplier;
--       role       — «Чем занимается» свободным текстом (переводчик, водитель, ткани…), по нему фильтр;
--       met_at     — где познакомились (Кантонская ярмарка, Иу, 1688…);
--       is_friend  — уже добавлен в друзья в WeChat;
--       source     — manual (добавлен вручную) или order (взят из заказа);
--       updated_at — когда меняли (для сортировки «недавние»).
--   • индекс по WeChat без учёта регистра — быстрый поиск повторов;
--   • заказ с WeChat поставщика, которого ещё нет в справочнике, сам добавляет контакт (триггер);
--   • один раз переносит WeChat поставщиков из уже существующих заказов.
-- Права прежние: справочник видят только владелец и сотрудники с доступом ко всем заказам.
--
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: запущен файл 90. Одной транзакцией, повторный запуск безопасен.
-- Как запустить: SQL Editor → вставить весь файл → Run.
-- =====================================================
begin;

-- ⛔ ЗАЩИТА
do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 90) then
    raise exception 'СТОП: сначала запустите файл 90. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 91) then
    raise exception 'СТОП: файл 91 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
end $$;


-- 1. Новые поля справочника
alter table public.suppliers add column if not exists kind text not null default 'supplier';
alter table public.suppliers add column if not exists role text;
alter table public.suppliers add column if not exists met_at text;
alter table public.suppliers add column if not exists is_friend boolean not null default false;
alter table public.suppliers add column if not exists source text not null default 'manual';
alter table public.suppliers add column if not exists updated_at timestamptz;

alter table public.suppliers drop constraint if exists suppliers_kind_chk;
alter table public.suppliers add constraint suppliers_kind_chk
  check (kind in ('supplier', 'shop', 'cargo', 'warehouse', 'agent', 'person', 'other'));
alter table public.suppliers drop constraint if exists suppliers_role_len;
alter table public.suppliers add constraint suppliers_role_len check (role is null or char_length(role) <= 100);
alter table public.suppliers drop constraint if exists suppliers_met_at_len;
alter table public.suppliers add constraint suppliers_met_at_len check (met_at is null or char_length(met_at) <= 100);
alter table public.suppliers drop constraint if exists suppliers_source_chk;
alter table public.suppliers add constraint suppliers_source_chk check (source in ('manual', 'order'));

create index if not exists suppliers_ws_wechat_idx
  on public.suppliers (workspace_id, lower(btrim(wechat)))
  where wechat is not null;


-- 2. WeChat поставщика из заказа → в справочник (если такого WeChat там ещё нет)
create or replace function public.suppliers_from_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_wx text := nullif(btrim(coalesce(new.supplier_wechat, '')), '');
begin
  if v_wx is null or new.workspace_id is null then return new; end if;
  if tg_op = 'UPDATE' and lower(v_wx) = lower(btrim(coalesce(old.supplier_wechat, ''))) then return new; end if;
  if exists (select 1 from public.suppliers s
              where s.workspace_id = new.workspace_id and s.wechat is not null
                and lower(btrim(s.wechat)) = lower(v_wx)) then
    return new;
  end if;
  insert into public.suppliers (workspace_id, name, wechat, supplier_link, kind, source)
  values (new.workspace_id,
          left(coalesce(nullif(btrim(coalesce(new.supplier, '')), ''), v_wx), 120),
          left(v_wx, 100),
          case when char_length(coalesce(new.supplier_link, '')) between 1 and 2048 then new.supplier_link end,
          'supplier', 'order');
  return new;
exception when others then
  return new;   -- справочник никогда не мешает сохранить заказ
end;
$$;
revoke all on function public.suppliers_from_order() from public, anon, authenticated;

drop trigger if exists orders_supplier_contact on public.orders;
create trigger orders_supplier_contact
  after insert or update of supplier_wechat on public.orders
  for each row execute function public.suppliers_from_order();


-- 3. Один раз: WeChat поставщиков из уже существующих заказов (самый свежий заказ даёт имя и ссылку)
insert into public.suppliers (workspace_id, name, wechat, supplier_link, kind, source, created_at)
select x.workspace_id, x.name, x.wx, x.link, 'supplier', 'order', x.created_at
  from (
    select distinct on (o.workspace_id, lower(btrim(o.supplier_wechat)))
           o.workspace_id,
           left(coalesce(nullif(btrim(coalesce(o.supplier, '')), ''), btrim(o.supplier_wechat)), 120) as name,
           left(btrim(o.supplier_wechat), 100) as wx,
           case when char_length(coalesce(o.supplier_link, '')) between 1 and 2048 then o.supplier_link end as link,
           o.created_at
      from public.orders o
     where o.workspace_id is not null and nullif(btrim(coalesce(o.supplier_wechat, '')), '') is not null
     order by o.workspace_id, lower(btrim(o.supplier_wechat)), o.created_at desc
  ) x
 where not exists (select 1 from public.suppliers s
                    where s.workspace_id = x.workspace_id and s.wechat is not null
                      and lower(btrim(s.wechat)) = lower(x.wx));


insert into public.schema_migrations (version, name) values (91, 'migration_91_wechat_contacts.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
