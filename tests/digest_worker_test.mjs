// Проверка: текст утренней сводки байеру и обработка ответов Telegram (supabase/functions/_shared/digest.js, файл 84).
//   node tests/digest_worker_test.mjs     (входит в npm run check)
import assert from "node:assert/strict";
import { buildDigest, processDigest } from "../supabase/functions/_shared/digest.js";

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const zero = { n: 0, top: [] };
const empty = { requests: zero, payment_overdue: zero, delivery_overdue: zero, delivery_soon: zero, missing_data: zero, stuck: zero, debt: { n: 0, by_cur: {} }, open_orders: 3 };

ok(buildDigest({ date: "01.12", ws_name: "Кабинет", data: empty }) === null, "делать нечего — сообщения нет");

const full = {
  ...empty,
  requests: { n: 1, top: ["Айбек"] },
  payment_overdue: { n: 5, top: ["A-1 Мира", "A-2 Бек", "A-3 Нур"] },
  stuck: { n: 2, top: ["A-7 Айбек · 20 дн.", "A-9 Мира · 15 дн."] },
  debt: { n: 4, by_cur: { KGS: 125000, USD: 300 } },
};
const s = buildDigest({ date: "01.12", ws_name: "Кабинет", data: full });
ok(s.startsWith("☀️ Доброе утро! Сводка на 01.12 — Кабинет"), "шапка");
ok(s.includes("Заказов в работе: 3"), "заказов в работе");
ok(s.includes("🆕 Новые заявки — посчитать цену: 1\n   • Айбек"), "заявки");
ok(s.includes("💸 Просрочена оплата: 5") && s.includes("   … и ещё 2"), "оплаты и «ещё»");
ok(s.includes("A-7 Айбек · 20 дн."), "застрявшие");
ok(s.includes("💰 Клиенты должны: 125 000 сом + 300 $ (клиентов: 4)"), "долг: " + s);
ok(!s.includes("Доставка"), "пустые блоки не показываются");
ok(s.includes("Настройки → Telegram"), "как выключить");
ok(buildDigest({ data: { ...empty, debt: { n: 1, by_cur: { KGS: 500 } } } }).includes("(клиентов: 1)"), "один клиент");

// обработка: ответы Telegram → итог для digest_finish
const items = [1, 2, 3, 4, 5].map((i) => ({ ws_id: "w" + i, chat_id: "c" + i, date: "01.12", data: i === 4 ? empty : full }));
const replies = { c1: { ok: true, status: 200, body: { ok: true } }, c2: { ok: false, status: 403, body: {} }, c3: { ok: false, status: 429, body: {} }, c5: "throw" };
const fin = {};
const rpc = async (name, a) => {
  if (name === "digest_claim") return items;
  if (name === "digest_finish") { fin[a.p_ws] = a.p_result; return null; }
  throw new Error("unexpected " + name);
};
const sent = [];
const send = async (chat) => { sent.push(chat); const r = replies[chat]; if (r === "throw") throw new Error("ECONNRESET"); return r; };
const st = await processDigest({ rpc, send });
assert.deepEqual(fin, { w1: "sent", w2: "failed", w3: "retry", w4: "empty", w5: "retry" });
ok(!sent.includes("c4"), "пустая сводка не отправляется");
ok(st.claimed === 5 && st.sent === 1 && st.failed === 1 && st.retry === 2 && st.empty === 1, "счётчики: " + JSON.stringify(st));
console.log("Утренняя сводка: проверок пройдено — " + n);
