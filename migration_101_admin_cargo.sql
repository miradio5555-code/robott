-- =====================================================
-- ФАЙЛ 101. РАЗДЕЛ АДМИНИСТРАТОРА «КАРГО»
--
--   • admin_cargos_list()      — все карго платформы: кто владелец, работает ли, сколько посылок на каждом шаге.
--   • admin_cargo_card(карго)  — один карго подробно: пункты выдачи, сотрудники, движение по неделям, оплата, что настроить.
-- Видит только администратор. Имён, телефонов и трек-номеров клиентов карго здесь нет — только количества.
-- Заблокировать владельца и записать заметку — прежние admin_set_user_active (файл 2) и admin_buyer_note_save (файл 86).
--
-- Запускать после файла 100. Повторный запуск безопасен. Только чтение: таблицы и данные не меняет.
-- =====================================================
begin;

do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 100) then
    raise exception 'СТОП: сначала запустите файл 100 (migration_100_two_cabinets.sql). Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 101) then
    raise exception 'СТОП: файл 101 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md.';
  end if;
end $$;


-- 1. ВСЕ КАРГО --------------------------------------------------------------------------
-- state: blocked — владелец заблокирован; start — ещё не отсканировал ни одной посылки;
--        quiet — последний «пик» больше 7 дней назад; work — работает.
create or replace function public.admin_cargos_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', w.id, 'name', w.name, 'at', w.created_at, 'hub', coalesce(f.is_hub, false),
      'owner', jsonb_build_object('id', w.owner_id, 'name', p.full_name, 'email', u.email, 'phone', coalesce(f.phone, p.phone),
        'role', p.role, 'active', coalesce(p.is_active, false),
        'seen', (select max(d.last_seen) from public.user_devices d where d.user_id = w.owner_id)),
      'cities', (select coalesce(jsonb_agg(distinct x.city), '[]') from public.cargo_points x where x.workspace_id = w.id and x.is_active and coalesce(x.city, '') <> ''),
      'points', (select count(*) from public.cargo_points x where x.workspace_id = w.id and x.is_active),
      'clients', (select count(*) from public.cargo_clients x where x.workspace_id = w.id),
      'last', e.last,
      'state', case when not coalesce(p.is_active, false) then 'blocked' when e.last is null then 'start' when e.last < now() - interval '7 days' then 'quiet' else 'work' end,
      'cn', q.cn, 'transit', q.transit, 'arrived', q.arrived, 'stale', q.stale, 'nobody', q.nobody, 'issued30', q.issued30
    ) order by e.last desc nulls last, w.created_at desc), '[]')
    from public.workspaces w
    left join public.cargo_profiles f on f.workspace_id = w.id
    left join public.profiles p on p.user_id = w.owner_id
    left join auth.users u on u.id = w.owner_id
    left join lateral (select max(created_at) as last from public.cargo_events where workspace_id = w.id) e on true
    left join lateral (select count(*) filter (where c.status = 'cn') as cn, count(*) filter (where c.status = 'transit') as transit,
        count(*) filter (where c.status = 'arrived') as arrived,
        count(*) filter (where c.status = 'arrived' and c.arrived_at < now() - make_interval(days => coalesce(f.free_days, 7))) as stale,
        count(*) filter (where c.status <> 'issued' and c.client_id is null) as nobody,
        count(*) filter (where c.status = 'issued' and c.issued_at > now() - interval '30 days') as issued30
      from public.cargo_parcels c where c.workspace_id = w.id) q on true
    where w.kind = 'cargo');
end $$;


-- 2. ОДИН КАРГО -------------------------------------------------------------------------
create or replace function public.admin_cargo_card(p_ws uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  w public.workspaces;
  f public.cargo_profiles;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into w from public.workspaces where id = p_ws and kind = 'cargo';
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into f from public.cargo_profiles where workspace_id = p_ws;

  return jsonb_build_object(
    'id', w.id, 'code', f.code, 'tariff', f.tariff, 'currency', f.currency, 'free_days', f.free_days,
    'cn_address', coalesce(btrim(f.cn_address), '') <> '',
    'points', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'city', x.city, 'address', x.address, 'phone', x.phone,
          'arrived', (select count(*) from public.cargo_parcels c where c.point_id = x.id and c.status = 'arrived')) order by x.created_at), '[]')
        from public.cargo_points x where x.workspace_id = p_ws and x.is_active),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('name', p.full_name,
          'seen', (select max(d.last_seen) from public.user_devices d where d.user_id = m.user_id)) order by m.created_at), '[]')
        from public.workspace_members m left join public.profiles p on p.user_id = m.user_id
       where m.workspace_id = p_ws and m.role <> 'owner' and m.deactivated_at is null),
    'buyers', (select count(*) from public.cargo_links where cargo_ws = p_ws),
    -- к какому общему складу подключён (файл 97) и подтвердил ли хозяин склада
    'hub_name', (select h.name from public.cargo_hub_links l join public.workspaces h on h.id = l.hub_ws where l.cargo_ws = p_ws),
    'hub_ok', coalesce((select l.ok from public.cargo_hub_links l where l.cargo_ws = p_ws), false),
    'served', (select count(*) from public.cargo_hub_links where hub_ws = p_ws and ok),
    'weeks', (select jsonb_agg(jsonb_build_object('d', s.d::date,
          'arrived', (select count(*) from public.cargo_parcels c where c.workspace_id = p_ws and c.arrived_at >= s.d and c.arrived_at < s.d + interval '7 days'),
          'issued', (select count(*) from public.cargo_parcels c where c.workspace_id = p_ws and c.issued_at >= s.d and c.issued_at < s.d + interval '7 days')) order by s.d)
        from generate_series(date_trunc('week', now()) - interval '7 weeks', date_trunc('week', now()), interval '7 days') s(d)),
    'money', (select jsonb_build_object('n', count(*), 'weight', coalesce(sum(i.weight), 0), 'due', coalesce(sum(i.due), 0), 'paid', coalesce(sum(i.paid), 0))
        from public.cargo_issues i where i.workspace_id = p_ws and i.created_at > now() - interval '30 days'),
    -- на этой же почте есть кабинет байера (файл 100): блокировка закроет оба
    'buyer_ws', (select b.id from public.workspaces b where b.owner_id = w.owner_id and b.kind = 'buyer' order by b.created_at limit 1),
    'note', (select jsonb_build_object('note', n.note, 'tags', n.tags, 'updated_at', n.updated_at) from public.admin_buyer_notes n where n.user_id = w.owner_id));
end $$;


-- 3. ПРАВА ------------------------------------------------------------------------------
revoke all on function public.admin_cargos_list() from public, anon, authenticated;
revoke all on function public.admin_cargo_card(uuid) from public, anon, authenticated;
grant execute on function public.admin_cargos_list() to authenticated;
grant execute on function public.admin_cargo_card(uuid) to authenticated;


insert into public.schema_migrations (version, name) values (101, 'migration_101_admin_cargo.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
