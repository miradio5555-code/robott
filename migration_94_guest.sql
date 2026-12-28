-- =====================================================
-- ULA FACTORY — ФАЙЛ 94: ГОСТЕВОЙ КАБИНЕТ («Попробовать без регистрации»)
--
-- Человек нажимает «Попробовать без регистрации» — Supabase создаёт анонимного пользователя
-- (auth.users.is_anonymous = true), и обычный триггер регистрации (файл 06) сам заводит ему кабинет.
-- Гость работает с настоящей базой, а чтобы не потерять данные, сохраняет кабинет: указывает почту и пароль.
-- После этого is_anonymous = false и все ограничения ниже снимаются сами — данные остаются.
--
-- Что нельзя гостю (проверяет база, обойти с сайта нельзя; ошибка 'guest_register' → сайт предлагает сохранить кабинет):
--   • больше 5 заказов в кабинете ('guest_limit');
--   • команда: приглашения сотрудников (team_invites);
--   • ссылки клиентам: страница заказа (?order=), кабинет клиента (?c=), ссылка для заявок / витрина / обмен (?request, ?shop, ?fx);
--   • обмен валюты: включить обмен в кабинете (fx_on) и проверка личности (fx_kyc).
--
-- Брошенные гостевые кабинеты: guest_cleanup() удаляет гостя, который 30 дней не заходил (guest_touch() отмечает заход).
-- Расписание — отдельный файл supabase/guest_schedule.sql (не миграция; включается отдельно).
--
-- Новое: profiles.guest_seen_at; _ws_is_guest, _guest_check, guest_status, guest_touch, guest_cleanup; триггеры ниже.
-- Повторный запуск безопасен.
-- =====================================================
begin;

do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 93) then
    raise exception 'СТОП: сначала запустите файл 93. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 94) then
    raise exception 'СТОП: файл 94 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
end $$;


-- 1. Когда гость заходил последний раз (для удаления брошенных кабинетов) ----------------
alter table public.profiles add column if not exists guest_seen_at timestamptz;


-- 2. Кабинет гостя: владелец — анонимный пользователь ------------------------------------
create or replace function public._ws_is_guest(p_ws uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select u.is_anonymous from public.workspaces w join auth.users u on u.id = w.owner_id where w.id = p_ws), false)
$$;
revoke all on function public._ws_is_guest(uuid) from public, anon, authenticated;

create or replace function public._guest_check(p_ws uuid, p_what text)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_ws is not null and public._ws_is_guest(p_ws) then
    raise exception 'guest_register' using errcode = 'P0001', hint = p_what;
  end if;
end;
$$;
revoke all on function public._guest_check(uuid, text) from public, anon, authenticated;


-- 3. Заказы: не больше 5, и без ссылки для клиента -------------------------------------
create or replace function public._orders_guest()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.workspace_id is null or not public._ws_is_guest(new.workspace_id) then return new; end if;
  if tg_op = 'INSERT' then
    if (select count(*) from public.orders where workspace_id = new.workspace_id) >= 5 then
      raise exception 'guest_limit' using errcode = 'P0001', hint = '5';
    end if;
    new.public_token := null;   -- ссылка на заказ появится после сохранения кабинета
  elsif new.public_token is not null and new.public_token is distinct from old.public_token then
    raise exception 'guest_register' using errcode = 'P0001', hint = 'link';
  end if;
  return new;
end;
$$;
revoke all on function public._orders_guest() from public, anon, authenticated;
drop trigger if exists orders_guest on public.orders;
create trigger orders_guest before insert or update of public_token on public.orders
  for each row execute function public._orders_guest();


-- 4. Команда, кабинет клиента, проверка личности — только после сохранения кабинета ---------
create or replace function public._guest_block_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public._guest_check(new.workspace_id, tg_argv[0]);
  return new;
end;
$$;
revoke all on function public._guest_block_insert() from public, anon, authenticated;

drop trigger if exists team_invites_guest on public.team_invites;
create trigger team_invites_guest before insert on public.team_invites
  for each row execute function public._guest_block_insert('team');
drop trigger if exists client_cabinets_guest on public.client_cabinets;
create trigger client_cabinets_guest before insert on public.client_cabinets
  for each row execute function public._guest_block_insert('link');
drop trigger if exists fx_kyc_guest on public.fx_kyc;
create trigger fx_kyc_guest before insert on public.fx_kyc
  for each row execute function public._guest_block_insert('fx');

-- ссылка для заявок (она же витрина и обмен) и включение обмена
create or replace function public._workspaces_guest()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public._ws_is_guest(new.id) then return new; end if;
  if new.request_token is not null and new.request_token is distinct from old.request_token then
    raise exception 'guest_register' using errcode = 'P0001', hint = 'link';
  end if;
  if new.fx_on and not coalesce(old.fx_on, false) then
    raise exception 'guest_register' using errcode = 'P0001', hint = 'fx';
  end if;
  return new;
end;
$$;
revoke all on function public._workspaces_guest() from public, anon, authenticated;
drop trigger if exists workspaces_guest on public.workspaces;
create trigger workspaces_guest before update of request_token, fx_on on public.workspaces
  for each row execute function public._workspaces_guest();


-- 5. Для сайта: я гость? сколько заказов? когда удалится? ---------------------------------
create or replace function public.guest_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_ws uuid;
  v_seen timestamptz;
begin
  if v_me is null or not coalesce((select is_anonymous from auth.users where id = v_me), false) then
    return jsonb_build_object('guest', false);
  end if;
  select id into v_ws from public.workspaces where owner_id = v_me order by created_at limit 1;
  select coalesce(p.guest_seen_at, u.created_at) into v_seen
    from auth.users u left join public.profiles p on p.user_id = u.id where u.id = v_me;
  return jsonb_build_object(
    'guest', true,
    'orders', (select count(*) from public.orders where workspace_id = v_ws),
    'limit', 5,
    'delete_at', v_seen + interval '30 days'
  );
end;
$$;
revoke all on function public.guest_status() from public, anon;
grant execute on function public.guest_status() to authenticated;

-- заход гостя: срок удаления снова 30 дней (сайт вызывает при входе, не чаще раза в час)
create or replace function public.guest_touch()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not coalesce((select is_anonymous from auth.users where id = auth.uid()), false) then return; end if;
  update public.profiles set guest_seen_at = now()
   where user_id = auth.uid() and (guest_seen_at is null or guest_seen_at < now() - interval '1 hour');
end;
$$;
revoke all on function public.guest_touch() from public, anon;
grant execute on function public.guest_touch() to authenticated;


-- 6. Удаление брошенных гостевых кабинетов (30 дней без захода) -------------------------
-- Удаляет кабинет целиком: заказы, клиентов, всё остальное (каскадом) и самого анонимного пользователя.
-- Зарегистрированных (is_anonymous = false) не трогает никогда. Возвращает, сколько гостей удалено.
create or replace function public.guest_cleanup(p_days int default 30)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  w record;
  n int := 0;
begin
  if coalesce(p_days, 0) < 7 then
    raise exception 'guest_cleanup_days' using errcode = 'P0001', hint = 'не меньше 7 дней';
  end if;
  for r in
    select u.id from auth.users u left join public.profiles p on p.user_id = u.id
     where u.is_anonymous
       and coalesce(p.guest_seen_at, u.created_at) < now() - make_interval(days => p_days)
     limit 500
  loop
    for w in select id from public.workspaces where owner_id = r.id loop
      delete from public.client_wallet where workspace_id = w.id;
      delete from public.orders  where workspace_id = w.id;
      delete from public.client_wallet where workspace_id = w.id;   -- записи, что могли появиться при удалении заказов
      delete from public.clients where workspace_id = w.id;
      delete from public.workspaces where id = w.id;
    end loop;
    delete from public.profiles where user_id = r.id;
    delete from auth.users where id = r.id and is_anonymous;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.guest_cleanup(int) from public, anon, authenticated;


insert into public.schema_migrations (version, name) values (94, 'migration_94_guest.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
