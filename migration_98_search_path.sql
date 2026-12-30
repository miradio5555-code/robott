-- =====================================================
-- ULA FACTORY — ФАЙЛ 98: search_path У ТРЁХ ВНУТРЕННИХ ФУНКЦИЙ КАРГО
--
-- _cargo_track, _cargo_tokens и _cargo_rank (файл 95) созданы без явного search_path: это нарушает правило
-- проекта (tests/db_checks.sql, проверка 26). Дыры нет: они не security definer и закрыты для anon и authenticated.
-- Меняется только эта настройка: ни данные, ни работа функций не меняются.
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: запущен файл 97. Одна транзакция, можно запускать повторно.
-- =====================================================
begin;

do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 97) then
    raise exception 'СТОП: сначала запустите файл 97. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 98) then
    raise exception 'СТОП: файл 98 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md.';
  end if;
end $$;

alter function public._cargo_track(text)  set search_path = public;
alter function public._cargo_tokens(text) set search_path = public;
alter function public._cargo_rank(text)   set search_path = public;

insert into public.schema_migrations (version, name) values (98, 'migration_98_search_path.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
