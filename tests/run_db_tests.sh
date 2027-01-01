#!/usr/bin/env bash
# =====================================================
# ТЕСТЫ БАЗЫ ULA Factory — запускать перед публикацией изменений в SQL.
#
#   bash tests/run_db_tests.sh
#
# Что делает:
#   1. Запускает временную базу Postgres в Docker (настоящую базу не трогает).
#   2. Применяет все SQL-файлы по порядку (0 → последний).
#   3. Проверяет правила безопасности (tests/db_checks.sql).
#   4. Проверяет защиту: старый файл не запускается поверх новых.
#   5. Удаляет временную базу.
# Нужен Docker Desktop.
# =====================================================
set -euo pipefail
cd "$(dirname "$0")/.."

NAME="ula-dbtest-$$"
IMAGE="${PG_IMAGE:-postgres:16-alpine}"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

echo "▶ Запускаю временную базу ($IMAGE)…"
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=test "$IMAGE" >/dev/null
for _ in $(seq 1 30); do
  docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 && break
  sleep 1
done
sleep 1

psql_run() { docker exec -i "$NAME" psql -U postgres -q -v ON_ERROR_STOP=1 "$@"; }

# все SQL-файлы по номеру: supabase_schema.sql = 0, migration_NN_*.sql = NN
FILES=(supabase_schema.sql $(ls migration_*.sql | sort -V))

echo "▶ Применяю SQL-файлы…"
psql_run < tests/supabase_stub.sql >/dev/null
for f in "${FILES[@]}"; do
  if [ "$f" = "supabase_schema.sql" ]; then
    psql_run < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; psql_run < "$f"; exit 1; }
    # администратор платформы (до файла 02, который делает из него админа)
    echo "insert into public.admins (user_id) values ('00000000-0000-0000-0000-00000000000a') on conflict do nothing;" | psql_run >/dev/null
  else
    psql_run < "$f" >/dev/null 2>&1 || { echo "❌ Ошибка в $f"; psql_run < "$f" 2>&1 | grep -iE "error|ошибка" | head -5; exit 1; }
  fi
  echo "   ✓ $f"
done

echo "▶ Повторный запуск последнего файла (должен пройти)…"
LAST="${FILES[${#FILES[@]}-1]}"
psql_run < "$LAST" >/dev/null 2>&1 || { echo "❌ Последний файл $LAST нельзя запустить повторно"; exit 1; }
echo "   ✓ $LAST"

# Файл 87: на бесплатном тарифе нет помощников и не больше 30 заказов в месяц. Проверки ниже написаны до тарифов
# (приглашают помощников, создают много заказов), поэтому здесь лимиты выключены; сами лимиты — tests/plans_test.sh.
echo "update public.platform_plans set orders_month = null, members = null, whatsapp = true where code = 'free';" | psql_run >/dev/null

echo "▶ Проверка правил безопасности…"
psql_run < tests/db_checks.sql

echo "▶ Защита от запуска старого файла поверх новых…"
before=$(echo "select md5(prosrc) from pg_proc where proname = 'get_client_order';" | psql_run -t -A)
out=$(psql_run < migration_07_client_price.sql 2>&1 || true)
after=$(echo "select md5(prosrc) from pg_proc where proname = 'get_client_order';" | psql_run -t -A)
if ! grep -q "СТОП" <<<"$out"; then echo "❌ Старый файл 07 запустился без остановки"; exit 1; fi
if [ "$before" != "$after" ]; then echo "❌ Старый файл 07 изменил функцию страницы клиента"; exit 1; fi
echo "✅ 8. Старый файл останавливается и ничего не меняет"

echo "▶ Перенос клиентов на постоянный номер (файл 56)…"
bash tests/client_identity_test.sh
bash tests/client_identity_rollback_test.sh
bash tests/preview_56_test.sh

echo "▶ Очередь уведомлений клиентам (файл 57)…"
bash tests/notify_queue_test.sh
echo "▶ Те же проверки очереди поверх файла 58…"
ULA_NOTIFY_WITH_54=1 bash tests/notify_queue_test.sh
echo "▶ Сроки, задачи и напоминания (файл 58)…"
bash tests/deadlines_test.sh
echo "▶ Ежедневная работа (файл 59)…"
bash tests/daily_test.sh
echo "▶ Кабинет клиента (файл 60)…"
bash tests/cabinet_test.sh
echo "▶ Цена для клиента и адрес заказа (файл 61)…"
bash tests/price_delivery_test.sh
echo "▶ Изменения файлов 45 и 46 (файл 63)…"
bash tests/restore_45_46_test.sh
echo "▶ Путь заказа для клиента (файл 64)…"
bash tests/tracking_db_test.sh
echo "▶ Игра: серия дней в профиле (файл 66)…"
bash tests/game_test.sh
echo "▶ Команда и задачи (файлы 67–68)…"
bash tests/team_test.sh
echo "▶ Команда на заказах, этапы, задержки (файл 69)…"
bash tests/order_team_test.sh
echo "▶ Регламенты, инциденты, календарь, сводка, аналитика (файлы 70–71)…"
bash tests/ops_test.sh
echo "▶ Мои цели: личные цели, доска, фокус дня (файл 72)…"
bash tests/goals_test.sh
echo "▶ Карта фабрик у каждого байера своя (файл 73)…"
bash tests/factory_maps_test.sh
echo "▶ Курс юаня на главной для всех (файл 75)…"
bash tests/public_fx_test.sh
echo "▶ Чат по заявке на обмен и push о сообщениях (файлы 76–77)…"
bash tests/exchange_chat_test.sh
echo "▶ Реквизиты клиента в заявке на обмен (файл 78)…"
bash tests/exchange_recv_test.sh
bash tests/fx_notify_test.sh
echo "▶ Доски «Мои цели»: метки, срок «с — по», свой порядок карточек (файл 79)…"
bash tests/board_cards_test.sh
echo "▶ Карта фабрик администратора: старые фабрики убраны, копия сохранена (файл 80)…"
bash tests/factory_map_reset_test.sh
echo "▶ Фото «Полезных мест» в карте фабрик (файл 81)…"
bash tests/map_photos_test.sh
echo "▶ Telegram клиента на его новых заказах (файл 83)…"
bash tests/tg_carry_test.sh
echo "▶ Утренняя сводка байеру в Telegram (файл 84)…"
bash tests/buyer_digest_test.sh
echo "▶ Напоминания об оплате по умолчанию (файл 85)…"
bash tests/reminders_default_test.sh
echo "▶ Карточка байера и адресные новости (файл 86)…"
bash tests/buyer_card_test.sh
bash tests/plans_test.sh
echo "▶ Оплата тарифа за год (файл 88)…"
bash tests/plans_year_test.sh
echo "▶ Инструменты Pro и VIP (файл 89)…"
bash tests/pro_tools_test.sh
echo "▶ VIP — свой бренд (файл 90)…"
bash tests/vip_brand_test.sh
echo "▶ Контакты WeChat (файл 91)…"
bash tests/wechat_contacts_test.sh
echo "▶ Фото у контактов (файл 92)…"
bash tests/contact_photos_test.sh
echo "▶ Чаты команды и клиентов (файл 93)…"
bash tests/chats_test.sh
echo "▶ Гостевой кабинет без регистрации (файл 94)…"
bash tests/guest_test.sh
echo "▶ Приложение для карго (файл 95)…"
bash tests/cargo_test.sh
echo "▶ Аккаунт клиента (файл 96)…"
bash tests/clients_test.sh
echo "▶ Общий склад карго (файл 97)…"
bash tests/cargo_hub_test.sh
echo "▶ Два кабинета на одной почте (файл 100)…"
bash tests/two_cabinets_test.sh
echo "▶ Раздел администратора «Карго» (файл 101)…"
bash tests/admin_cargo_test.sh
echo "▶ Карго: напоминания, хранение, потерянные посылки (файл 102)…"
bash tests/cargo_remind_test.sh
echo "▶ Карго: касса, расходы, отчёт (файл 103)…"
bash tests/cargo_money_test.sh
echo "▶ Карго: цены и код получения (файл 104)…"
bash tests/cargo_price_test.sh
echo "▶ Карго: фото и доставка (файл 105)…"
bash tests/cargo_delivery_test.sh
echo "▶ Карго: уведомления на телефон (файл 106)…"
bash tests/cargo_push_test.sh
echo "▶ Код клиента после регистрации (файл 107)…"
bash tests/client_code_test.sh
echo "▶ Наклейка и оплата по QR (файл 108)…"
bash tests/cargo_auto_test.sh
echo "▶ Один склад в Китае (файл 109)…"
bash tests/main_hub_test.sh
echo "▶ Цель числом (файл 110)…"
bash tests/goal_numbers_test.sh
echo "▶ Доски: повтор и список «Готово» (файл 111)…"
bash tests/board_auto_test.sh

echo ""
echo "🎉 Все проверки пройдены"
