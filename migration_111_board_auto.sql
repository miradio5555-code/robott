-- =====================================================
-- ФАЙЛ 111. МОИ ЦЕЛИ: ДОСКИ, КОТОРЫЕ ПОМОГАЮТ САМИ
--
--   • my_tasks.repeat — задача повторяется: day (каждый день), work (по будням), week (раз в неделю), month (раз в месяц).
--     Отметили сделанной — сайт сам создаёт следующую с новым сроком.
--   • my_lists.is_done — список «Готово»: карточка, попавшая сюда, считается сделанной. Пусто — сайт узнаёт такой список по названию.
--   • Старые доски, списки и задачи не меняются. Доступ прежний: каждый видит только своё (политики файла 72).
--
-- Запускать после файла 110. Повторный запуск безопасен.
-- =====================================================
begin;

do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 110)
     or to_regclass('public.my_tasks') is null or to_regclass('public.my_lists') is null then
    raise exception 'СТОП: сначала запустите файлы до 110 включительно. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 111) then
    raise exception 'СТОП: файл 111 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md.';
  end if;
end $$;

alter table public.my_tasks add column if not exists repeat text;
alter table public.my_tasks drop constraint if exists my_tasks_repeat_chk;
alter table public.my_tasks add constraint my_tasks_repeat_chk check (repeat is null or repeat in ('day', 'work', 'week', 'month'));

alter table public.my_lists add column if not exists is_done boolean;

insert into public.schema_migrations (version, name) values (111, 'migration_111_board_auto.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
