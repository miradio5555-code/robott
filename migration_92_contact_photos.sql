-- =====================================================
-- ULA FACTORY — миграция 92: фото у контактов WeChat
--
-- ЗАЧЕМ. В разделе «Контакты» у человека или фабрики можно сохранить до 3 фото: лицо, визитку, QR-код WeChat,
-- витрину. Первое фото видно в списке рядом с именем — человека узнаёшь сразу.
--
-- ЧТО МЕНЯЕТСЯ (ничего не удаляется):
--   • suppliers.photos — список до 3 путей к фото (первое — главное). Путь всегда в папке своего кабинета:
--     «<кабинет>/<имя>_m.webp|jpg»; рядом маленькая копия «<имя>_t.jpg» для списка;
--   • закрытое хранилище contact-photos (до 2 МБ, jpeg/png/webp). Фото не публичные: сайт получает временную ссылку.
--     Видят, кладут и удаляют только участники кабинета с доступом ко всем заказам (как сам справочник);
--     админ платформы — только видит. Посетителю без входа закрыто.
--
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: запущен файл 91. Одной транзакцией, повторный запуск безопасен.
-- Как запустить: SQL Editor → вставить весь файл → Run.
-- =====================================================
begin;

-- ⛔ ЗАЩИТА
do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 91) then
    raise exception 'СТОП: сначала запустите файл 91. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 92) then
    raise exception 'СТОП: файл 92 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
end $$;


-- 1. Пути к фото у контакта: не больше 3, и все — в папке своего кабинета
create or replace function public._contact_photos_ok(p_ws uuid, p_photos text[])
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(cardinality(p_photos), 0) <= 3
     and coalesce((select bool_and(x ~ ('^' || p_ws::text || '/[a-z0-9]{6,40}_m\.(webp|jpg)$'))
                     from unnest(p_photos) x), true);
$$;
revoke all on function public._contact_photos_ok(uuid, text[]) from public, anon;
grant execute on function public._contact_photos_ok(uuid, text[]) to authenticated;

alter table public.suppliers add column if not exists photos text[] not null default '{}';
alter table public.suppliers drop constraint if exists suppliers_photos_chk;
alter table public.suppliers add constraint suppliers_photos_chk check (public._contact_photos_ok(workspace_id, photos));


-- 2. Закрытое хранилище фото контактов
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('contact-photos', 'contact-photos', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Можно ли трогать файл: первая папка в имени — кабинет; читать — can_read_ws, менять — is_member
create or replace function public.contact_photo_ok(p_name text, p_write boolean)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when split_part(coalesce(p_name, ''), '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      coalesce(case when p_write then public.is_member(split_part(p_name, '/', 1)::uuid)
                    else public.can_read_ws(split_part(p_name, '/', 1)::uuid) end, false)
    else false
  end;
$$;
revoke all on function public.contact_photo_ok(text, boolean) from public, anon;
grant execute on function public.contact_photo_ok(text, boolean) to authenticated;

drop policy if exists "contact-photos: read"   on storage.objects;
drop policy if exists "contact-photos: insert" on storage.objects;
drop policy if exists "contact-photos: update" on storage.objects;
drop policy if exists "contact-photos: delete" on storage.objects;
create policy "contact-photos: read" on storage.objects for select to authenticated
  using (bucket_id = 'contact-photos' and public.contact_photo_ok(name, false));
create policy "contact-photos: insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'contact-photos' and public.contact_photo_ok(name, true));
create policy "contact-photos: update" on storage.objects for update to authenticated
  using (bucket_id = 'contact-photos' and public.contact_photo_ok(name, true))
  with check (bucket_id = 'contact-photos' and public.contact_photo_ok(name, true));
create policy "contact-photos: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'contact-photos' and public.contact_photo_ok(name, true));


insert into public.schema_migrations (version, name) values (92, 'migration_92_contact_photos.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
