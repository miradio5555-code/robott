// Проверка: тексты и отправка клиентам карго (supabase/functions/_shared/cargo_notify.js, файл 95).
//   node tests/cargo_notify_test.mjs     (входит в npm run check)
import assert from "node:assert/strict";
import { buildCargoMessage, buildCargoPush, processCargo } from "../supabase/functions/_shared/cargo_notify.js";
const it = { client_id: "c1", kind: "arrived", ids: ["p1"], tracks: ["YT1", "YT2"], n: 7, code: "ULA-101", token: "f".repeat(32), brand: "Ош Карго", currency: "KGS", due: 1250.5, point: { name: "Ош", address: "Ленина 1", hours: "9–19" }, chats: [{ chat_id: "1", lang: "ru" }] };
const s = buildCargoMessage(it, "ru");
assert.ok(s.includes("посылок: 7") && s.includes("и ещё 5") && s.includes("1 250,5 KGS") && s.includes("Ленина 1") && s.includes("?k=" + it.token) && s.endsWith("— Ош Карго"), s);
const tr = buildCargoMessage({ ...it, kind: "transit", eta: "2027-01-15", n: 2 }, "xx");
assert.ok(tr.includes("Выехали из Китая") && tr.includes("15.01.2027") && !tr.includes("К оплате") && !tr.includes("Ленина"), tr);
const cn = buildCargoMessage({ ...it, kind: "cn", n: 2 }, "ru");
assert.ok(cn.includes("Приняты на складе в Китае") && !cn.includes("К оплате") && !cn.includes("Ленина"), cn);
assert.ok(buildCargoMessage(it, "zh").includes("可以取货了"));
assert.equal(buildCargoMessage({ ...it, kind: "?" }, "ru"), null);
const pk = buildCargoMessage({ ...it, kind: "pickup", store_fee: 20, free_until: "2027-01-10", today: "2027-01-08" }, "ru");
assert.ok(pk.includes("вас ждут посылки: 7") && pk.includes("Ленина 1") && pk.includes("1 250,5 KGS") && pk.includes("бесплатно до 10.01.2027"), pk);
assert.ok(buildCargoMessage({ ...it, kind: "pickup", store_fee: 20, free_until: "2027-01-10", today: "2027-01-11" }, "ru").includes("начисляется 20 KGS в день"));
assert.ok(!/хранение/i.test(buildCargoMessage({ ...it, kind: "pickup", store_fee: 0, free_until: null }, "ru")));
const db = buildCargoMessage({ ...it, kind: "debt", n: 0, tracks: [], ids: [], due: 400 }, "ru");
assert.ok(db.includes("Осталось оплатить: 400 KGS") && !db.includes("К оплате") && !db.includes("Ленина") && !db.includes("undefined"), db);
for (const l of ["en", "zh"]) for (const kind of ["pickup", "debt"]) assert.ok(!/[а-яё]/i.test(buildCargoMessage({ ...it, kind, brand: "X", point: { name: "P" }, store_fee: 5, free_until: "2027-01-10", today: "2027-01-08" }, l)), l + kind);
const cr = buildCargoMessage({ ...it, kind: "courier", n: 2 }, "ru");
assert.ok(cr.includes("Курьер везёт ваши посылки: 2") && cr.includes("К оплате: 1 250,5 KGS") && !cr.includes("Ленина"), cr);
const fin = {};
const items = [it, { ...it, client_id: "c2", chats: [{ chat_id: "2", lang: "ru" }] }, { ...it, client_id: "c3", chats: [{ chat_id: "3", lang: "ru" }, { chat_id: "1", lang: "en" }] }, { ...it, client_id: "c4", chats: [{ chat_id: "4", lang: "ru" }] }];
const st = await processCargo({
  rpc: async (n, a) => { if (n === "cargo_tell_claim") return items; fin[a.p_client] = [a.p_ok, a.p_dead]; },
  send: async (id) => { if (id === "4") throw new Error("ECONNRESET"); return id === "1" ? { ok: true, status: 200, body: { ok: true } } : { ok: false, status: id === "2" ? 429 : 403, body: {} }; },
});
assert.deepEqual(fin, { c1: [true, []], c2: [false, []], c3: [true, ["3"]], c4: [false, []] });
assert.deepEqual(st, { claimed: 4, sent: 2, retry: 2 });
// уведомления на телефон (файл 106)
const pm = buildCargoPush(it, "ru");
assert.ok(pm.title.includes("посылок: 7") && pm.body.includes("Ленина 1") && pm.body.includes("1 250,5 KGS") && pm.body.includes("ULA-101") && pm.url === "./?k=" + it.token, JSON.stringify(pm));
assert.equal(buildCargoPush({ ...it, kind: "?" }, "ru"), null);
const pf = {}, sub = (e) => ({ endpoint: e, p256dh: "p", auth: "a", lang: "en" });
const ps = await processCargo({
  rpc: async (n, a) => { if (n === "cargo_tell_claim") return [{ ...it, client_id: "a", chats: null, push: [sub("good"), sub("gone")] }, { ...it, client_id: "b", chats: null, push: [sub("busy")] }, { ...it, client_id: "c", chats: null, push: [sub("net")] }]; pf[a.p_client] = [a.p_ok, a.p_dead]; },
  send: async () => { throw new Error("Telegram не нужен"); },
  push: async (s, m) => { assert.ok(m.title.startsWith("📦 Ready")); if (s.endpoint === "net") throw new Error("ECONNRESET"); return s.endpoint === "good" ? { ok: true, status: 201 } : { ok: false, status: s.endpoint === "gone" ? 410 : 429 }; },
});
assert.deepEqual(pf, { a: [true, ["gone"]], b: [false, []], c: [false, []] });
assert.deepEqual(ps, { claimed: 3, sent: 1, retry: 2 });
console.log("Карго в Telegram и на телефон: проверки пройдены");
