#!/bin/bash
# =====================================================
# ULA FACTORY — чтение текста с фото наклейки прямо на телефоне (карго: «чья посылка»). Фото никуда не отправляется.
# Кладёт в папку ocr/ (в git не хранится — 7 МБ), всё с официального npm:
#   • tesseract.min.js, worker.min.js — tesseract.js 7.0.0 (Apache 2.0);
#   • core.wasm.js                    — tesseract.js-core 7.0.0 (Apache 2.0), только быстрый вариант;
#   • eng.traineddata.gz              — @tesseract.js-data/eng 1.0.0 (MIT): латинские буквы и цифры.
# Файлы сверяются по SHA-256. Запускается сам из build_site.sh. Вручную: bash scripts/fetch_ocr.sh
# =====================================================
set -euo pipefail
OUT="$(cd "$(dirname "$0")/.." && pwd)/ocr"
if [ -f "$OUT/tesseract.min.js" ] && [ -f "$OUT/worker.min.js" ] && [ -f "$OUT/core.wasm.js" ] && [ -f "$OUT/eng.traineddata.gz" ]; then echo "ocr: уже на месте"; exit 0; fi
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
mkdir -p "$OUT"
get() {   # get <имя> <адрес> <сумма>
  curl -fsSL -o "$TMP/$1.tgz" "$2"
  local got; got=$(shasum -a 256 "$TMP/$1.tgz" | cut -d' ' -f1)
  [ "$got" = "$3" ] || { echo "❌ $1: контрольная сумма не совпала ($got)"; exit 1; }
  mkdir -p "$TMP/$1"; tar -xzf "$TMP/$1.tgz" -C "$TMP/$1"
}
N=https://registry.npmjs.org
get lib "$N/tesseract.js/-/tesseract.js-7.0.0.tgz" 9a93bf51c3387f945d10a24bf8b3a4bf2e45c7c7161b8242aafbaf9d3c4b606a
get core "$N/tesseract.js-core/-/tesseract.js-core-7.0.0.tgz" ba584355515eaff877552022853c0e71f2cb70466e759d1d6940484929718ee0
get eng "$N/@tesseract.js-data/eng/-/eng-1.0.0.tgz" c9bddf2e2f0a214ac7918f3f4a3caf45e09ce8674fe26662ae7787ac8927f7bb
cp "$TMP/lib/package/dist/tesseract.min.js" "$TMP/lib/package/dist/worker.min.js" "$OUT/"
cp "$TMP/core/package/tesseract-core-simd-lstm.wasm.js" "$OUT/core.wasm.js"
cp "$TMP/eng/package/4.0.0_best_int/eng.traineddata.gz" "$OUT/"
echo "ocr: готово — $(du -sh "$OUT" | cut -f1)"
