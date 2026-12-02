-- =====================================================
-- ULA FACTORY — миграция 90: VIP — свой бренд на страницах для клиентов
--
-- ЗАЧЕМ. У VIP-байера клиент видит только его компанию: логотип и название в шапке и в заголовке вкладки,
-- без «ULA Factory» и без блока «Эта страница сделана в ULA Factory». На других тарифах — как раньше.
--
-- ЧТО МЕНЯЕТСЯ (только данные для страниц клиента, ничего не удаляется):
--   • ws_brand(кабинет) — страница заказа и общая ссылка клиента: добавлено поле white (true на VIP);
--   • get_shop(токен) — витрина: добавлено white;
--   • get_request_form(токен) — страница заявки: кроме названия теперь логотип, фото и white,
--     чтобы и там была шапка байера.
-- Логотип загружается как раньше: «Профиль» → «Логотип» (файл 27).
--
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: запущены файлы 82 (ws_brand, get_shop) и 87 (тарифы). Одной транзакцией,
-- повторный запуск безопасен. Как запустить: SQL Editor → вставить весь файл → Run.
-- =====================================================
begin;

-- ⛔ ЗАЩИТА
do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 89) then
    raise exception 'СТОП: сначала запустите файл 89. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 90) then
    raise exception 'СТОП: файл 90 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
end $$;


-- 1. Бренд для страницы заказа и общей ссылки клиента (функция из файла 82 + white)
create or replace function public.ws_brand(p_ws uuid)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object('name', w.name, 'logo', w.logo_path, 'avatar', public.ws_face(w.id), 'fx', public.ws_fx(w.id),
                           'white', public._ws_plan(w.id) = 'vip')
  from public.workspaces w where w.id = p_ws;
$$;
revoke all on function public.ws_brand(uuid) from public, anon, authenticated;


-- 2. Витрина (функция из файла 82 + white)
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
    'white', public._ws_plan(w.id) = 'vip',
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


-- 3. Страница заявки (функция из файла 17): название + логотип, фото и white
create or replace function public.get_request_form(p_token text)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object('name', w.name, 'logo', w.logo_path, 'avatar', public.ws_face(w.id),
                           'white', public._ws_plan(w.id) = 'vip')
    from public.workspaces w
   where p_token ~ '^[a-f0-9]{32}$' and w.request_token = p_token
   limit 1;
$$;
revoke all on function public.get_request_form(text) from public, anon, authenticated;
grant execute on function public.get_request_form(text) to anon, authenticated;


insert into public.schema_migrations (version, name) values (90, 'migration_90_vip_brand.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
