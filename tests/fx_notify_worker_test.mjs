// Проверка: тексты и обработка очереди клиентов обмена (supabase/functions/_shared/fx_notify.js, файл 82).
//   node tests/fx_notify_worker_test.mjs     (входит в npm run check)
import assert from "node:assert/strict";
import { buildFxMessage, processFx } from "../supabase/functions/_shared/fx_notify.js";

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const base = { id: 1, request_id: "11111111-2222-3333-4444-555555555555", chat_id: "9", lang: "ru", cny: 2000, som: 26800, brand: "ULA обмен" };

const s = buildFxMessage({ ...base, kind: "sent" });
ok(s.includes("¥ 2 000") && s.includes("26 800 сом"), "сумма в шапке");
ok(s.includes("Юани отправлены") && s.includes("?xr=" + base.request_id) && s.endsWith("— ULA обмен"), "текст, ссылка, кабинет");
ok(buildFxMessage({ ...base, kind: "confirmed", lang: "zh" }).includes("兑换方已确认"), "китайский");
ok(buildFxMessage({ ...base, kind: "cancelled", lang: "xx" }).includes("Заявка отменена"), "неизвестный язык → русский");
ok(buildFxMessage({ ...base, kind: "msg", body: "Проверьте" }).includes("Новое сообщение от обменника:\nПроверьте"), "сообщение обменника");
ok(buildFxMessage({ ...base, kind: "msg", body: "📎", lang: "en" }).includes("📎 photo"), "фото без текста");
ok(buildFxMessage({ ...base, kind: "msg", body: "  " }) === null, "пустое сообщение — нет");
ok(buildFxMessage({ ...base, kind: "paid" }) === null, "неизвестный вид — нет");

// обработка: ответы Telegram → результат для fx_notify_finish
const items = [
  { ...base, id: 1, kind: "sent" }, { ...base, id: 2, kind: "confirmed" }, { ...base, id: 3, kind: "confirmed" },
  { ...base, id: 4, kind: "msg", body: "" }, { ...base, id: 5, kind: "cancelled" }, { ...base, id: 6, kind: "sent" },
];
const replies = { 1: { ok: true, status: 200, body: { ok: true } }, 2: { ok: false, status: 403, body: {} }, 3: { ok: false, status: 429, body: {} }, 5: "throw", 6: { ok: false, status: 404, body: {} } };
const fin = {};
let cur = 0;
const rpc = async (name, a) => {
  if (name === "fx_notify_claim") return items;
  if (name === "fx_notify_finish") { fin[a.p_id] = a.p_result; return null; }
  throw new Error("unexpected " + name);
};
const send = async () => { const it = items.filter((x) => x.id !== 4)[cur++]; const r = replies[it.id]; if (r === "throw") throw new Error("ECONNRESET"); return r; };
const st = await processFx({ rpc, send });
assert.deepEqual(fin, { 1: "sent", 2: "failed", 3: "retry", 4: "retry_off", 5: "retry", 6: "retry" });
ok(st.claimed === 6 && st.sent === 1 && st.failed === 2 && st.retry === 3, "счётчики: " + JSON.stringify(st));
console.log("Обмен в Telegram: проверок пройдено — " + n);
