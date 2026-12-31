#!/bin/bash
# =====================================================
# Папка с сайтом для выкладки на ulafactory.com (Cloudflare).
#
#   bash scripts/build_site.sh        собрать заново в dist/
#   npx wrangler@4 deploy             выложить dist/ и worker/index.js (новости) на ulafactory.com (настройки — wrangler.jsonc)
# _headers — сколько браузер хранит картинки и шрифты.
#
# В папку попадают только файлы, которые открывает браузер: страницы, скрипты, стили, картинки,
# шрифты и «Карта фабрик». Файлы базы (migration_*.sql, factory-map/setup.sql), функции Supabase,
# интеграции, тесты, документы и приложение iPhone на сайт не выкладываются.
# dist/ создаётся заново при каждой сборке и в git не хранится.
# =====================================================
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
DST="$SRC/dist"

rm -rf "$DST"
mkdir -p "$DST"
cp "$SRC"/index.html "$SRC"/app.js "$SRC"/supabase.js "$SRC"/config.js "$SRC"/sw.js \
   "$SRC"/i18n*.js "$SRC"/style.css "$SRC"/manifest.webmanifest "$SRC"/parcels.webmanifest \
   "$SRC"/privacy.html "$SRC"/terms.html "$SRC"/_headers "$DST"/
cp -R "$SRC"/js "$SRC"/img "$SRC"/fonts "$SRC"/factory-map "$DST"/
# распознавание «Ула» в браузере (50 МБ, в git не хранится): скачать, если ещё нет, и положить в сайт
bash "$SRC"/scripts/fetch_voice.sh
mkdir -p "$DST"/voice && cp "$SRC"/voice/vosk.js "$SRC"/voice/vosk-worker.js "$SRC"/voice/manifest.json "$SRC"/voice/ru-*.bin "$DST"/voice/
# чтение наклеек с фото у карго (7 МБ, в git не хранится)
bash "$SRC"/scripts/fetch_ocr.sh
mkdir -p "$DST"/ocr && cp "$SRC"/ocr/tesseract.min.js "$SRC"/ocr/worker.min.js "$SRC"/ocr/core.wasm.js "$SRC"/ocr/eng.traineddata.gz "$DST"/ocr/
# «Путь стратега» — личный трекер учёбы (ulafactory.com/academy/), отдельная страница без базы.
cp -R "$SRC"/academy "$DST"/
rm -f "$DST"/factory-map/setup.sql "$DST"/factory-map/data/geo/china-adm1.geojson
find "$DST" -name .DS_Store -delete

# Всё, что подключают страницы, должно быть в папке: ловит «добавили файл, а в список выше — забыли».
missing=0
check() {   # check <страница> <папка страницы внутри dist>
  local page="$1" base="$2" ref
  while IFS= read -r ref; do
    ref="${ref%%\?*}"; ref="${ref%%#*}"
    case "$ref" in ""|http:*|https:*|data:*|mailto:*|tel:*|./|factory-map/) continue ;; esac
    if [ ! -e "$base/$ref" ]; then echo "❌ $page подключает $ref, а в dist его нет (добавьте в scripts/build_site.sh)"; missing=1; fi
  done < <(grep -oE '(src|href)="[^"]+"' "$SRC/$page" | sed -E 's/^(src|href)="//; s/"$//' | sort -u)
}
check index.html "$DST"
check factory-map/index.html "$DST/factory-map"
check academy/index.html "$DST/academy"
[ "$missing" = 0 ] || exit 1

# Сжатие скриптов и стилей кабинета (esbuild --minify): без комментариев и пробелов файлы на треть меньше —
# быстрее грузятся и разбираются на телефоне. Каждый файл сжимается отдельно, имена на уровне файла
# не меняются (скрипты обычные, не модули), поэтому файлы по-прежнему видят друг друга. Исходники не трогаются.
# target=es2017 — понятно и старым iPhone (iOS 11+). sw.js и config.js не сжимаем: они маленькие, их удобно читать.
# Без сети или при ошибке сжатия сайт собирается как раньше, только несжатым.
ESBUILD="esbuild@0.24.0"
min_list=$(cd "$DST" && ls app.js supabase.js i18n*.js style.css js/*.js factory-map/*.js factory-map/styles.css)
if (cd "$DST" && echo "$min_list" | xargs npx -y "$ESBUILD" --minify --target=es2017 --charset=utf8 --log-level=error --outdir=. --outbase=. --allow-overwrite) >/dev/null 2>&1; then
  echo "Сжато: $(echo "$min_list" | wc -l | tr -d ' ') файлов (esbuild)"
else
  echo "⚠️  Сжать не получилось (нет сети или esbuild) — собираю без сжатия, сайт работает так же"
  rm -rf "$DST/js" "$DST"/*.js "$DST/style.css"
  cp "$SRC"/app.js "$SRC"/supabase.js "$SRC"/config.js "$SRC"/sw.js "$SRC"/i18n*.js "$SRC"/style.css "$DST"/
  cp -R "$SRC"/js "$DST"/
  cp "$SRC"/factory-map/*.js "$SRC"/factory-map/styles.css "$DST"/factory-map/
fi

# 80+ скриптов → несколько пакетов: меньше ожиданий сети, кнопки оживают быстрее
node "$SRC"/scripts/pack_site.mjs "$DST"

size=$(find "$DST" -type f -print0 | xargs -0 stat -f %z 2>/dev/null | awk '{s+=$1} END {printf "%.1f", s/1048576}')
count=$(find "$DST" -type f | wc -l | tr -d ' ')
echo "Готово: $count файлов, $size МБ → $DST"
