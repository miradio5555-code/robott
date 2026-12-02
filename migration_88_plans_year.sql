-- =====================================================
-- ULA FACTORY — миграция 88: оплата тарифа за год со скидкой
--
-- ЗАЧЕМ. Байер может оплатить Pro или VIP сразу за год дешевле, чем 12 месяцев по отдельности:
--   • Pro — 13 490 сом в год (вместо 17 880: «3 месяца в подарок»);
--   • VIP — 35 900 сом в год (вместо 47 880).
-- Цена за год лежит в platform_plans.price_year_som: её меняют там, сайт переделывать не нужно.
-- Пусто — оплаты за год у тарифа нет (у бесплатного её нет).
--
-- ЧТО МЕНЯЕТСЯ. public_plans() (и my_plan, который её вызывает) отдаёт ещё поле price_year.
-- Включение тарифа не меняется: после оплаты администратор в карточке байера жмёт «+12 мес.»
-- (admin_set_plan с датой «до» через год).
--
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: запущен файл 87. Одной транзакцией; повторный запуск безопасен
-- и уже изменённые годовые цены не перезаписывает.
-- Как запустить: SQL Editor → вставить весь файл → Run.
-- =====================================================
begin;

-- ⛔ ЗАЩИТА
do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 87) then
    raise exception 'СТОП: сначала запустите файл 87. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 88) then
    raise exception 'СТОП: файл 88 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
end $$;


-- 1. Цена за год
alter table public.platform_plans add column if not exists price_year_som numeric(12,2);
alter table public.platform_plans drop constraint if exists platform_plans_price_year_chk;
alter table public.platform_plans add constraint platform_plans_price_year_chk
  check (price_year_som is null or price_year_som > 0);

-- только если цену за год ещё не ставили
update public.platform_plans set price_year_som = 13490, updated_at = now() where code = 'pro' and price_year_som is null;
update public.platform_plans set price_year_som = 35900, updated_at = now() where code = 'vip' and price_year_som is null;


-- 2. Для сайта: тарифы с ценой за год
create or replace function public.public_plans()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'code', code, 'price', price_som, 'price_year', price_year_som, 'orders_month', orders_month,
           'members', members, 'whatsapp', whatsapp) order by sort), '[]'::jsonb)
    from public.platform_plans;
$$;
revoke all on function public.public_plans() from public, anon, authenticated;
grant execute on function public.public_plans() to anon, authenticated;


insert into public.schema_migrations (version, name) values (88, 'migration_88_plans_year.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
