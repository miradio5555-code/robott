-- =====================================================
-- ULA FACTORY — миграция 80: «Карта фабрик» администратора — убрать старые фабрики, оставить чистую карту
--
-- ЗАЧЕМ. В карте администратора (factory_map_data, строка 'main') лежали фабрики, собранные из каталогов.
-- Администратор будет вносить только те фабрики, которые знает сам. Старые записи с карты убираются.
--
-- ЧТО ДЕЛАЕТ (один раз — при первом запуске файла):
--   1. Кладёт полную копию карты в factory_map_backups (фабрики, поездки, журнал — всё как было).
--      Таблицу копий видит только владелец базы (SQL Editor): сайт, байеры и посетители её не читают.
--   2. В карте очищает список фабрик (factories), поездки к ним (visits) и журнал правок (logs), где были их названия.
--      Районы и их статусы, города, план (tasks) и новости остаются как были.
--   Повторный запуск файла ничего не удаляет: фабрики, добавленные после первого запуска, не тронутся.
--
-- КАК ВЕРНУТЬ, если понадобится: в SQL Editor
--   update public.factory_map_data m set data = b.data, version = m.version + 1
--     from (select data from public.factory_map_backups where map_name = 'main' order by id desc limit 1) b
--    where m.name = 'main';
--
-- ЧЬИ ДАННЫЕ. Только карта администратора. Личные карты байеров (factory_maps, файл 73) этот файл НЕ меняет.
-- Заказы, клиенты, платежи, балансы и аккаунты этот файл НЕ меняет.
--
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: в базе есть schema_migrations, файл 79 запущен, ни один файл новее 80 ещё не запущен.
-- Как запустить: SQL Editor → вставить весь файл → Run (одной транзакцией; при ошибке откатывается всё). Можно запускать повторно.
-- =====================================================
begin;

-- ⛔ ЗАЩИТА
do $$
begin
  if to_regclass('public.schema_migrations') is null then
    raise exception 'СТОП: в базе нет schema_migrations — сначала запустите предыдущие файлы. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 80) then
    raise exception 'СТОП: файл 80 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
  if not exists (select 1 from public.schema_migrations where version = 79) then
    raise exception 'СТОП: сначала запустите миграцию 79 (карточки досок «Мои цели»). Ничего не изменено.';
  end if;
end $$;


-- 1. Копии карты: только для владельца базы
create table if not exists public.factory_map_backups (
  id        bigint generated always as identity primary key,
  map_name  text not null,
  version   bigint not null,
  data      jsonb not null,
  reason    text not null,
  saved_at  timestamptz not null default now()
);
alter table public.factory_map_backups enable row level security;
revoke all on table public.factory_map_backups from public, anon, authenticated;


-- 2. Копия и очистка — только при первом запуске файла
do $$
declare
  n_backup integer := 0;
  n_clean  integer := 0;
begin
  if exists (select 1 from public.schema_migrations where version = 80) then
    raise notice 'Файл 80 уже запускался: карту не трогаю.';
    return;
  end if;
  if to_regclass('public.factory_map_data') is null then
    raise notice 'Таблицы карты администратора нет: очищать нечего.';
    return;
  end if;

  insert into public.factory_map_backups (map_name, version, data, reason)
  select name, version, data, 'migration_80: старые фабрики убраны с карты'
    from public.factory_map_data
   where name = 'main';
  get diagnostics n_backup = row_count;

  update public.factory_map_data
     set data = data || jsonb_build_object(
                  'factories', '[]'::jsonb,
                  'visits',    '[]'::jsonb,
                  'logs',      jsonb_build_array(jsonb_build_object(
                                 'date', to_char(now() at time zone 'Asia/Shanghai', 'YYYY-MM-DD'),
                                 'text', 'Старые фабрики убраны с карты. Добавляйте свои.'))),
         version = version + 1
   where name = 'main';
  get diagnostics n_clean = row_count;

  raise notice 'Карта администратора: копий сохранено %, карт очищено %.', n_backup, n_clean;
end $$;


insert into public.schema_migrations (version, name) values (80, 'migration_80_factory_map_reset.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
