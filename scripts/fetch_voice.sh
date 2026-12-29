#!/bin/bash
# =====================================================
# ULA FACTORY — файлы для распознавания слова «Ула» прямо в браузере (без интернета и без лимитов).
#
# Кладёт в папку voice/ (в git не хранится — 50 МБ):
#   • voice/vosk.js        — библиотека vosk-browser 0.0.8 (npm, Apache 2.0);
#   • voice/vosk-worker.js — её рабочий код (вынут из vosk.js — см. ниже);
#   • voice/ru-1.bin, …    — русская модель vosk-model-small-ru-0.22 (alphacephei.com, Apache 2.0),
#                             переупакованная в .tar.gz (так её читает vosk-browser) и порезанная на части
#                             по 20 МБ (Cloudflare не отдаёт файлы больше 25 МБ);
#   • voice/manifest.json  — список частей и общий размер (его читает js/jarvisear.js).
# Оба скачанных файла сверяются по SHA-256: подменённый файл в сайт не попадёт.
# Запускается сам из build_site.sh, если файлов ещё нет. Вручную: bash scripts/fetch_voice.sh
# =====================================================
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/voice"
NPM_URL="https://registry.npmjs.org/vosk-browser/-/vosk-browser-0.0.8.tgz"
NPM_SHA="fd16fc7e64c935d7a79cf07c8f67d84232b6485376a59144af8a234979a9a4b4"
MODEL_URL="https://alphacephei.com/vosk/models/vosk-model-small-ru-0.22.zip"
MODEL_SHA="961d5ff98a17f4aa6de69864d0aa71fa5bac682301d2b5d17a3f24c5c99a46d4"
PART=$((20 * 1024 * 1024))

if [ -f "$OUT/vosk.js" ] && [ -f "$OUT/vosk-worker.js" ] && [ -f "$OUT/manifest.json" ]; then echo "voice: уже на месте"; exit 0; fi
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
mkdir -p "$OUT"

check() { local got; got=$(shasum -a 256 "$1" | cut -d' ' -f1); [ "$got" = "$2" ] || { echo "❌ $1: контрольная сумма не совпала ($got)"; exit 1; }; }

echo "voice: скачиваю vosk-browser…"
curl -fsSL -o "$TMP/vosk.tgz" "$NPM_URL"; check "$TMP/vosk.tgz" "$NPM_SHA"
mkdir -p "$TMP/npm"; tar -xzf "$TMP/vosk.tgz" -C "$TMP/npm"
# рабочий код библиотеки (Web Worker) вынимаем в отдельный файл voice/vosk-worker.js: из blob-адреса он
# подчинялся бы правилам безопасности страницы (CSP запрещает eval/WebAssembly), а файл с сервера — нет.
python3 -I - "$TMP/npm/package/dist/vosk.js" "$OUT" <<'PY'
import re, sys, base64
src, out = sys.argv[1], sys.argv[2]
s = open(src, encoding="utf8").read()
m = re.search(r"createBase64WorkerFactory\('([A-Za-z0-9+/=]+)', null, false\)", s)
if not m: sys.exit("vosk.js: не нашёл встроенный worker")
code = base64.b64decode(m.group(1)).decode("latin-1")
open(out + "/vosk-worker.js", "w", encoding="latin-1").write(code[code.index("\n", 10) + 1:])
s = s[:m.start()] + "(function () { return function WorkerFactory(options) { return new Worker(window.VOSK_WORKER_URL || 'voice/vosk-worker.js', options); }; })()" + s[m.end():]
open(out + "/vosk.js", "w", encoding="utf8").write(s)
PY

echo "voice: скачиваю русскую модель речи (46 МБ)…"
curl -fsSL -o "$TMP/model.zip" "$MODEL_URL"; check "$TMP/model.zip" "$MODEL_SHA"
mkdir -p "$TMP/unz"
python3 -I -c "import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])" "$TMP/model.zip" "$TMP/unz"
mv "$TMP/unz/vosk-model-small-ru-0.22" "$TMP/unz/model"
rm -f "$TMP/unz/model/README"
COPYFILE_DISABLE=1 tar -czf "$TMP/model.tar.gz" -C "$TMP/unz" model
rm -f "$OUT"/ru-*.bin
split -b "$PART" -a 1 "$TMP/model.tar.gz" "$TMP/part-"
i=0; parts=""
for f in "$TMP"/part-*; do i=$((i + 1)); cp "$f" "$OUT/ru-$i.bin"; parts="$parts\"ru-$i.bin\","; done
size=$(stat -f%z "$TMP/model.tar.gz" 2>/dev/null || stat -c%s "$TMP/model.tar.gz")
sha=$(shasum -a 256 "$TMP/model.tar.gz" | cut -d' ' -f1)
printf '{"v":"ru-0.22-1","size":%s,"sha":"%s","parts":[%s]}\n' "$size" "$sha" "${parts%,}" > "$OUT/manifest.json"
echo "voice: готово — $(cat "$OUT/manifest.json")"
