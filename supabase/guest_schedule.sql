-- =====================================================
-- ULA FACTORY — РАСПИСАНИЕ удаления брошенных гостевых кабинетов (НЕ миграция; НЕ ЗАПУЩЕНО).
--
-- Что делает: раз в сутки в 03:30 (UTC) база вызывает guest_cleanup() из файла 94 — удаляет гостей
-- «без регистрации», которые 30 дней не заходили, вместе с их кабинетом, заказами и клиентами.
-- Зарегистрированных (сохранивших кабинет) не трогает никогда. Пока файл не выполнен, ничего не удаляется.
-- Выполнять после migration_94_guest.sql: SQL Editor → вставить файл → Run.
-- =====================================================
create extension if not exists pg_cron;

select cron.schedule('ula-guest-cleanup', '30 3 * * *', $job$ select public.guest_cleanup(30) $job$);

-- Проверка (отдельно): select jobname, schedule, active from cron.job where jobname = 'ula-guest-cleanup';
--                     select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
-- Выключить: select cron.unschedule('ula-guest-cleanup');
