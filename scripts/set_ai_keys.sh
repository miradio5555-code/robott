#!/bin/zsh
# =====================================================
# Ключи «Помощника ULA» в Supabase: Groq (мозг и распознавание речи) и ElevenLabs (живой голос).
#
#   zsh scripts/set_ai_keys.sh
#
# Спрашивает каждый ключ по очереди; ключ на экране не показывается. Пустой ответ (просто Enter) — оставить как было.
# Перед сохранением ПРОВЕРЯЕТ ключ у самого сервиса: неподходящий не сохраняется, а программа говорит почему.
# Ключи уходят только в секреты Supabase (Edge Functions → Secrets); в файлах проекта их нет.
# =====================================================
REF=gjybwrvllxlafkxybstg
cd "$(dirname "$0")/.." || exit 1

ask() {   # $1 — подсказка; ответ — в переменной KEY, без пробелов
  printf "%s" "$1"
  stty -echo 2>/dev/null; IFS= read -r KEY; stty echo 2>/dev/null; echo
  KEY="${KEY//[[:space:]]/}"
}
save() {   # $1 — имя секрета
  npx --yes supabase@latest secrets set "$1=$KEY" --project-ref "$REF" --yes >/dev/null 2>&1 \
    && echo "   ✅ Сохранено." || echo "   ❌ Не получилось сохранить в Supabase — попробуйте ещё раз."
}

echo "Помощник ULA — ключи ИИ"
echo "Вставьте ключ (Cmd+V) и нажмите Enter. На экране ключ не появится — так и задумано."
echo

ask "1) Ключ Groq (начинается с gsk_), Enter — оставить как есть: "
if [ -n "$KEY" ]; then
  case "$KEY" in
    gsk_*)
      code=$(curl -s -o /dev/null -w "%{http_code}" https://api.groq.com/openai/v1/models -H "Authorization: Bearer $KEY")
      if [ "$code" = "200" ]; then echo "   Groq принял ключ."; save GROQ_API_KEY
      else echo "   ❌ Groq не принял этот ключ (код $code). Создайте новый на console.groq.com → API Keys."; fi ;;
    sk_*) echo "   Это ключ ElevenLabs (sk_…), а здесь нужен ключ Groq (gsk_…). Пропускаю — вставьте его на следующем шаге." ;;
    *) echo "   Это не ключ Groq: он начинается с gsk_. Пропускаю." ;;
  esac
fi
KEY=""

ask "2) Ключ ElevenLabs (начинается с sk_), Enter — оставить как есть: "
if [ -n "$KEY" ]; then
  case "$KEY" in
    sk_*)
      code=$(curl -s -o /dev/null -w "%{http_code}" https://api.elevenlabs.io/v1/models -H "xi-api-key: $KEY")
      if [ "$code" = "200" ]; then echo "   ElevenLabs принял ключ."; save ELEVENLABS_API_KEY
      else echo "   ❌ ElevenLabs не принял этот ключ (код $code). На elevenlabs.io → Developers → API Keys создайте новый, у «Text to Speech» выберите Access."; fi ;;
    gsk_*) echo "   Это ключ Groq, а здесь нужен ключ ElevenLabs (sk_…). Пропускаю." ;;
    *) echo "   Это не ключ ElevenLabs: он начинается с sk_. Пропускаю." ;;
  esac
fi
KEY=""
echo
echo "Готово. Напишите в чат «готово» — проверю."
