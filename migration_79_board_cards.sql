-- =====================================================
-- ULA FACTORY — миграция 79: карточки досок «Мои цели» ближе к Trello — метки, срок «с — по», свой порядок
--
-- ЗАЧЕМ. Доски в «Мои цели» сделаны как в Trello, но трёх привычных вещей не хватало:
--   • цветных меток на карточке («Срочно», «Учёба», «Бизнес»…);
--   • срока «с — по» (например, «1 сентября — 25 июня»), а не только дня окончания;
--   • своего порядка карточек в списке: перетащить карточку выше или ниже, как в Trello. Раньше карточки
--     всегда стояли по сроку.
--
-- КАК УСТРОЕНО.
--   • my_tasks.labels — метки карточки: список до 6 штук вида {"c": цвет, "n": название}. Цвет — один из
--     green, yellow, orange, red, purple, blue, teal, pink; название — до 40 знаков, можно пустое (просто цвет).
--   • my_tasks.start_date — день начала. Начало не может быть позже срока (due).
--   • my_tasks.pos — место карточки в списке (меньше — выше). У старых карточек 0: они стоят по сроку, как раньше.
--   • my_tasks_order(карточки) — записать новый порядок одним запросом: первой карточке 1, второй 2 и так далее.
--     Меняет только свои карточки (правила доступа файла 72 действуют и здесь), не больше 500 за раз.
--
-- ЧЬИ ДАННЫЕ. Как и в файле 72: всё личное, строку видит и меняет только её владелец. Посетителю без входа закрыто всё.
-- Заказы, клиенты, платежи, балансы и аккаунты этот файл НЕ меняет. Старые карточки, цели и доски не меняются.
--
-- ПРЕДВАРИТЕЛЬНОЕ УСЛОВИЕ: в базе есть schema_migrations, файл 78 запущен, ни один файл новее 79 ещё не запущен.
-- Как запустить: SQL Editor → вставить весь файл → Run (одной транзакцией; при ошибке откатывается всё). Можно запускать повторно.
-- =====================================================
begin;

-- ⛔ ЗАЩИТА
do $$
begin
  if to_regclass('public.schema_migrations') is null then
    raise exception 'СТОП: в базе нет schema_migrations — сначала запустите предыдущие файлы. Ничего не изменено.';
  end if;
  if exists (select 1 from public.schema_migrations where version > 79) then
    raise exception 'СТОП: файл 79 старше уже запущенных в базе. Ничего не изменено. Смотрите DATABASE.md';
  end if;
  if not exists (select 1 from public.schema_migrations where version = 78) then
    raise exception 'СТОП: сначала запустите миграцию 78 (реквизиты клиента в обмене). Ничего не изменено.';
  end if;
  if to_regclass('public.my_tasks') is null then
    raise exception 'СТОП: нет таблицы my_tasks — сначала запустите миграцию 72 («Мои цели»). Ничего не изменено.';
  end if;
end $$;


-- 1. Метки: проверка содержимого (в check нельзя писать подзапрос, поэтому — отдельная функция)
create or replace function public._my_labels_ok(p jsonb)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $$
  select jsonb_typeof(p) = 'array'
     and jsonb_array_length(p) <= 6
     and pg_column_size(p) <= 2000
     and not exists (
       select 1 from jsonb_array_elements(p) e
        where jsonb_typeof(e) <> 'object'
           or coalesce(e ->> 'c', '') not in ('green', 'yellow', 'orange', 'red', 'purple', 'blue', 'teal', 'pink')
           or (e ? 'n' and jsonb_typeof(e -> 'n') <> 'string')
           or char_length(coalesce(e ->> 'n', '')) > 40
     );
$$;
revoke all on function public._my_labels_ok(jsonb) from public, anon;
grant execute on function public._my_labels_ok(jsonb) to authenticated;   -- check вызывает её от имени того, кто пишет строку


-- 2. Новые поля карточки
alter table public.my_tasks add column if not exists labels     jsonb not null default '[]'::jsonb;
alter table public.my_tasks add column if not exists start_date date;
alter table public.my_tasks add column if not exists pos        double precision not null default 0;

alter table public.my_tasks drop constraint if exists my_tasks_labels_ok;
alter table public.my_tasks add constraint my_tasks_labels_ok check (public._my_labels_ok(labels));
alter table public.my_tasks drop constraint if exists my_tasks_start_le_due;
alter table public.my_tasks add constraint my_tasks_start_le_due check (start_date is null or due is null or start_date <= due);
alter table public.my_tasks drop constraint if exists my_tasks_pos_ok;
alter table public.my_tasks add constraint my_tasks_pos_ok check (pos >= 0 and pos < 1e9);


-- 3. Новый порядок карточек одним запросом
create or replace function public.my_tasks_order(p_ids uuid[])
returns integer
language plpgsql
security invoker
set search_path = public, pg_catalog
as $$
declare
  n integer;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if coalesce(cardinality(p_ids), 0) > 500 then raise exception 'too_many_ids' using errcode = '54000'; end if;
  update public.my_tasks t
     set pos = u.ord
    from unnest(p_ids) with ordinality as u(id, ord)
   where t.id = u.id and t.user_id = auth.uid() and t.pos is distinct from u.ord;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.my_tasks_order(uuid[]) from public, anon, authenticated;
grant execute on function public.my_tasks_order(uuid[]) to authenticated;


insert into public.schema_migrations (version, name) values (79, 'migration_79_board_cards.sql')
on conflict (version) do update set name = excluded.name, applied_at = now();

commit;
