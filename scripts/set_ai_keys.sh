#!/bin/zsh
# =====================================================
# Ключи «Помощника ULA» в Supabase: Groq (мозг и распознавание речи) и ElevenLabs (живой голос).
#
#   bash scripts/set_ai_keys.sh      (или: zsh scripts/set_ai_keys.sh)
#
# Спрашивает каждый ключ по очереди; ключ на экране не показывается. Пустой ответ (просто Enter) — оставить как было.
# Ключи уходят только в секреты Supabase (Edge Functions → Secrets); в файлах проекта их нет.
# =====================================================
REF=gjybwrvllxlafkxybstg
cd "$(dirname "$0")/.." || exit 1

ask() {   # $1 — подсказка; ответ — в переменной KEY, без пробелов по краям
  printf "%s" "$1"
  stty -echo 2>/dev/null; IFS= read -r KEY; stty echo 2>/dev/null; echo
  KEY="${KEY//[[:space:]]/}"
}

echo "Помощник ULA — ключи ИИ"
echo "Вставьте ключ (Cmd+V) и нажмите Enter. На экране ключ не появится — так и задумано."
echo

ask "1) Ключ Groq (начинается с gsk_), Enter — пропустить: "
if [ -n "$KEY" ]; then
  case "$KEY" in gsk_*) ;; *) echo "   Похоже, это не ключ Groq (он начинается с gsk_). Пропускаю."; KEY="";; esac
fi
if [ -n "$KEY" ]; then
  npx --yes supabase@latest secrets set "GROQ_API_KEY=$KEY" --project-ref "$REF" --yes >/dev/null 2>&1 \
    && echo "   ✅ Ключ Groq сохранён." || echo "   ❌ Не получилось сохранить ключ Groq. Проверьте вход в Supabase и попробуйте ещё раз."
fi
KEY=""

ask "2) Ключ ElevenLabs (для живого голоса), Enter — пропустить: "
if [ -n "$KEY" ]; then
  npx --yes supabase@latest secrets set "ELEVENLABS_API_KEY=$KEY" --project-ref "$REF" --yes >/dev/null 2>&1 \
    && echo "   ✅ Ключ ElevenLabs сохранён." || echo "   ❌ Не получилось сохранить ключ ElevenLabs."
else
  echo "   Пропущено: ключ ElevenLabs оставлен как был."
fi
KEY=""
echo
echo "Готово. Напишите в чат «готово» — проверю скорость и голос."
