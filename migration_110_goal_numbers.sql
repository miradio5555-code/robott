-- =====================================================
-- ФАЙЛ 110. МОИ ЦЕЛИ: ЦЕЛЬ ЧИСЛОМ, КОТОРАЯ СЧИТАЕТСЯ САМА
--
--   • У цели можно указать, что считать: прибыль, выручку, полученные оплаты или число заказов, и сколько нужно.
--     Сайт сам считает, сколько уже сделано, по заказам кабинета с выбранного дня.
--   • Новые поля в my_goals: metric, target, metric_cur, metric_ws, since. Старые цели не меняются.
--   • Доступ прежний: цели видит только сам человек (политика my_goals_own, файл 72).
--
-- Запускать после файла 109. Повторный запуск безопасен.
-- =====================================================
begin;

do $$
begin
  if to_regclass('public.schema_migrations') is null
     or not exists (select 1 from public.schema_migrations where version = 109)
     or to_regclass('public.my_goals') is null then
    raise exception 'СТОП: сначала запустите файлы до 109 включительно. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 110) then
    raise exception 'СТОП: файл 110 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md.';
  end if;
end $$;

alter table public.my_goals
  add column if not exists metric     text,
  add column if not exists target     numeric(16,2),
  add column if not exists metric_cur text,
  add column if not exists metric_ws  uuid references public.workspaces(id) on delete set null,
  add column if not exists since      date;

alter table public.my_goals drop constraint if exists my_goals_metric_chk;
alter table public.my_goals add constraint my_goals_metric_chk check (
  metric is null
  or (metric in ('profit', 'revenue', 'paid', 'orders') and target is not null and target > 0 and since is not null
      and (metric = 'orders' or (metric_cur is not null and metric_cur ~ '^[A-Z]{3,4}$')))
);

insert into public.schema_migrations (version, name) values (110, 'migration_110_goal_numbers.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
