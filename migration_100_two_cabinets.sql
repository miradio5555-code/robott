-- =====================================================
-- ФАЙЛ 100. ДВА КАБИНЕТА НА ОДНОЙ ПОЧТЕ: байер + карго
--
-- Раньше человек с кабинетом байера не мог открыть карго: одна почта = один вид кабинета.
-- Теперь cargo_add() создаёт ВТОРОЙ кабинет (kind = 'cargo') рядом с первым. Кабинет байера не меняется:
-- заказы, клиенты и деньги остаются в нём, посылки карго — в новом. Который открыть, помнит сайт (js/cabinets.js).
--
-- Запускать после файла 99. Повторный запуск безопасен. Данные не меняет и не удаляет.
-- =====================================================
begin;

do $$
begin
  if not exists (select 1 from public.schema_migrations where version = 99) then
    raise exception 'СТОП: сначала запустите файл 99 (migration_99_shop_price_text.sql)';
  end if;
end $$;


-- 1. ВТОРОЙ КАБИНЕТ — КАРГО -------------------------------------------------------------
-- Уже есть свой карго → возвращает его (повторное нажатие второй не создаст).
create or replace function public.cargo_add(p_name text, p_city text, p_address text default null, p_phone text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_me   uuid := auth.uid();
  v_name text := left(btrim(coalesce(p_name, '')), 120);
  v_city text := left(btrim(coalesce(p_city, '')), 80);
  v_ws   uuid;
begin
  if v_me is null or not exists (select 1 from public.profiles where user_id = v_me and is_active) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from auth.users where id = v_me and coalesce(is_anonymous, false)) then
    raise exception 'guest_register' using errcode = 'P0001', hint = 'cargo';
  end if;
  -- два нажатия подряд: второе ждёт первое
  perform pg_advisory_xact_lock(hashtextextended('cargo_add:' || v_me::text, 0));
  select id into v_ws from public.workspaces where owner_id = v_me and kind = 'cargo' order by created_at limit 1;
  if v_ws is not null then return v_ws; end if;
  -- сотрудник чужой команды свой кабинет не заводит (как и раньше); администратору можно
  if not public.is_admin() and not exists (select 1 from public.workspaces where owner_id = v_me and kind = 'buyer') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 then raise exception 'bad_name' using errcode = 'P0001'; end if;
  if char_length(v_city) < 2 then raise exception 'bad_city' using errcode = 'P0001'; end if;

  insert into public.workspaces (name, owner_id) values (v_name, v_me) returning id into v_ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (v_ws, v_me, 'owner');
  perform public._cargo_init(v_ws, v_city, p_address, p_phone);
  return v_ws;
end $$;
revoke all on function public.cargo_add(text, text, text, text) from public, anon, authenticated;
grant execute on function public.cargo_add(text, text, text, text) to authenticated;


-- 2. ЗАЩИТА КАРГО ОТ УДАЛЕНИЯ -----------------------------------------------------------
-- Вступление в чужую команду удаляет свои пустые кабинеты. Карго, где уже записаны клиенты, — не пустой
-- (функция из файла 95, раньше смотрела только посылки).
create or replace function public._workspaces_cargo_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.kind = 'cargo' and auth.uid() is not null and not public.is_admin()
     and (exists (select 1 from public.cargo_parcels where workspace_id = old.id)
       or exists (select 1 from public.cargo_clients where workspace_id = old.id)) then
    raise exception 'has_own_data' using errcode = 'P0001';
  end if;
  return old;
end $$;
revoke all on function public._workspaces_cargo_guard() from public, anon, authenticated;


insert into public.schema_migrations (version, name) values (100, 'migration_100_two_cabinets.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
