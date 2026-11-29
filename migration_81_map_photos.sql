-- =====================================================
-- ULA FACTORY — миграция 81: фото к «Полезным местам» в «Карте фабрик»
--
-- ЗАЧЕМ. В «Карте фабрик» появился раздел «Места»: отели, кафе, рынки, интересные места — с адресом,
-- точкой на карте и фото, чтобы не забыть и узнать место на месте. Сами места лежат в карте человека
-- (factory_maps или карта администратора factory_map_data — поле places), а фото — в закрытом хранилище map-photos.
--
-- КАК УСТРОЕНО.
--   • Хранилище map-photos — закрытое (public = false): ссылки на фото выдаются на время, только владельцу.
--   • Путь файла: <id владельца>/<имя>.jpg. Читать, класть, менять и удалять можно только свои файлы.
--   • До 3 МБ на фото, только JPEG, PNG, WebP (сайт сам уменьшает фото перед загрузкой).
--
-- ЧЬИ ДАННЫЕ. Всё личное: чужие фото не видны ни байерам, ни сотрудникам кабинета, ни посетителю без входа.
-- Заказы, клиенты, платежи, балансы и аккаунты этот файл НЕ меняет. Карты фабрик не меняются.
--
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: в базе есть schema_migrations, файл 80 запущен, ни один файл новее 81 ещё не запущен.
-- Как запустить: SQL Editor → вставить весь файл → Run (одной транзакцией; при ошибке откатывается всё). Можно запускать повторно.
-- =====================================================
begin;

-- ⛔ ЗАЩИТА
do $$
begin
  if to_regclass('public.schema_migrations') is null then
    raise exception 'СТОП: в базе нет schema_migrations — сначала запустите предыдущие файлы. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 81) then
    raise exception 'СТОП: файл 81 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
  if not exists (select 1 from public.schema_migrations where version = 80) then
    raise exception 'СТОП: сначала запустите миграцию 80 (чистая карта фабрик). Ничего не изменено.';
  end if;
end $$;


-- 1. Закрытое хранилище фото
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('map-photos', 'map-photos', false, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;


-- 2. Только свои файлы: первая папка пути — id владельца
drop policy if exists "map-photos: read"   on storage.objects;
drop policy if exists "map-photos: insert" on storage.objects;
drop policy if exists "map-photos: update" on storage.objects;
drop policy if exists "map-photos: delete" on storage.objects;
create policy "map-photos: read" on storage.objects for select to authenticated
  using (bucket_id = 'map-photos' and split_part(name, '/', 1) = auth.uid()::text);
create policy "map-photos: insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'map-photos' and split_part(name, '/', 1) = auth.uid()::text);
create policy "map-photos: update" on storage.objects for update to authenticated
  using (bucket_id = 'map-photos' and split_part(name, '/', 1) = auth.uid()::text)
  with check (bucket_id = 'map-photos' and split_part(name, '/', 1) = auth.uid()::text);
create policy "map-photos: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'map-photos' and split_part(name, '/', 1) = auth.uid()::text);


insert into public.schema_migrations (version, name) values (81, 'migration_81_map_photos.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
