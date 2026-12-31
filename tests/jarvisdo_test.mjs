// =====================================================
// Помощник ULA: несколько дел из одной фразы (js/jarvisdo.js). База поддельная, наружу ничего не идёт.
//   node tests/jarvisdo_test.mjs
// Главное: ничего не пишем без подтверждения, чужой платёж не теряем, «Вернуть как было» не затирает чужие правки.
// =====================================================
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let n = 0;
const ok = (v, name) => { if (!v) { console.error("❌ " + name); process.exit(1); } n++; console.log("   ✓ " + name); };
let base, log, failOn = "";
const O = (id, num, client, x = {}) => ({ id, order_number: num, client_name: client, product_ru: "Чай", status: "purchasing", paid_amount: 1000, client_price: 5000, total_som: 5000, weight_kg: 0, tracking_number: null, client_currency: "KGS", ...x });
const reset = () => { log = []; failOn = ""; base = { orders: [O("a", "CN-1", "Айбек"), O("b", "CN-2", "Айбек", { tg_subs: [1] }), O("d", "CN-3", "Асель", { shipment_id: "s1" })], expenses: [] };
  state.orders = structuredClone(base.orders); state.readOnly = false; state.myRole = "owner"; state.clients = [{ id: "c1", name: "Айбек", phone: "+996700000001" }]; };
const from = (table) => { const q = { f: [], op: "read" }; const b = {
  select: () => b, single: () => { q.one = true; return b; }, update: (p) => { q.op = "update"; q.p = p; return b; }, insert: (p) => { q.op = "insert"; q.p = p; return b; }, delete: () => { q.op = "delete"; return b; },
  eq: (c, v) => { q.f.push((r) => r[c] === v); return b; }, is: (c) => { q.f.push((r) => r[c] == null); return b; },
  then: (good) => { const rows = base[table].filter((r) => q.f.every((x) => x(r)));
    if (q.op !== "read" && failOn && q.p && failOn in q.p) return Promise.resolve({ data: null, error: { message: "сбой" } }).then(good);
    if (q.op !== "read") log.push([q.op, table, q.p]);
    if (q.op === "update") rows.forEach((r) => Object.assign(r, q.p));
    if (q.op === "insert") { const r = { id: "n" + log.length, order_number: "CN-9", ...q.p }; base[table].push(r); return Promise.resolve({ data: structuredClone(r) }).then(good); }
    if (q.op === "delete") base[table] = base[table].filter((r) => !rows.includes(r));
    return Promise.resolve({ data: structuredClone(q.one ? rows[0] : rows) }).then(good); } }; return b; };
const state = { ws: { id: "w", default_client_currency: "KGS" } }, told = [], rpc = [];
const core = { state, esc: String, num: (v) => Number(v) || 0, parseNum: (v) => Number(v) || 0, numStr: String, cur: (v, c) => v + " " + c, todayISO: () => "2026-12-31", lastRateFor: () => "12",
  db: () => ({ from, rpc: async (f, a) => { rpc.push([f, a]); } }), reloadOrders: async () => { state.orders = structuredClone(base.orders); }, tgNotify: (x) => told.push(...x), handleError: () => {} };
const win = { ULA: { core } };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "js/jarvisdo.js"), "utf8"), { window: win, console: { error() {} }, t: (k, v) => k + (v ? JSON.stringify(v) : ""), Promise });
const D = win.ULA.jvdo;
const hooks = { findOrder: (x) => state.orders.find((o) => o.order_number === x) || null, findByName: (l, x, g) => l.find((y) => g(y) === x) || null, paint() {}, label: (a) => a.type, open() {} };
const card = (list) => ({ role: "model", text: "", steps: D.take(list, hooks) });
const pay = (o, v) => ({ type: "fill_order", order_number: o, field: "payment", value: v }), st = (o, s) => ({ type: "change_status", order_number: o, status: s });
const row = (id) => base.orders.find((o) => o.id === id);

reset();
ok(D.take([{ type: "open_tab", tab: "debts" }], hooks) === null, "просто «открой» — без карточки");
let m = card([pay("CN-1", 500), pay("CN-1", 200), st("CN-2", "in_transit")]);
ok(D.waiting(m) && log.length === 0, "до подтверждения в базу ничего не пишется");
ok(/1000 KGS.*1500 KGS.*1500 KGS.*1700 KGS/s.test(D.html(m, 0)), "«было → станет» учитывает дела выше в списке");
ok(/jvd_tg/.test(D.html(m, 0)), "предупреждает, что клиенту придёт сообщение");
row("a").paid_amount = 3000;   // сотрудник внёс платёж, пока карточка была на экране
await D.run(m);
ok(row("a").paid_amount === 3700, "чужой платёж не потерян: 3000 + 500 + 200");
ok(row("b").status === "in_transit" && told.join() === "b", "статус записан, уведомление одно");
ok(m.fin && !D.waiting(m), "второй раз не запишется");
const wrote = log.length; await D.run(m); ok(log.length === wrote, "повторное нажатие ничего не меняет");
row("b").status = "arrived";   // после помощника статус поменял человек
await D.undo(m);
ok(row("a").paid_amount === 3000, "«Вернуть как было» вернуло оплату");
ok(row("b").status === "arrived" && /undo_part/.test(m.text), "чужую правку отмена не затёрла и честно об этом сказала");

reset(); m = card([pay("CN-1", 500), { type: "fill_order", order_number: "CN-3", field: "weight", value: 7 }]); failOn = "paid_amount"; await D.run(m);
ok(m.steps[0].st === "err" && m.steps[1].st === "ok" && !m.fin, "одно дело не вышло — остальные сделаны");
ok(rpc.some((x) => x[1].p_shipment === "s1"), "вес в партии — доставка пересчитана");
failOn = ""; await D.run(m); ok(row("a").paid_amount === 1500 && row("d").weight_kg === 7 && m.fin, "повтор доделывает только неудавшееся");

reset(); m = card([{ type: "fill_order", order_number: null, client_name: "Айбек", field: "payment", value: 50, miss: true, options: ["CN-1", "CN-2"] }, { type: "change_status", order_number: null, client_name: "Айбек", status: "arrived", miss: true, options: ["CN-1", "CN-2"] }]);
ok(!D.waiting(m), "непонятно, какой заказ, — записывать нечего"); await D.run(m); ok(log.length === 0, "и ничего не записано");
D.click(m, 0, "pick", "b"); await D.run(m);
ok(row("b").paid_amount === 1050 && row("b").status === "arrived" && row("a").paid_amount === 1000, "выбрали один раз — оба дела в этом заказе");

reset(); m = card([{ type: "new_order", client_name: "Айбек", product: "Лампы", quantity: 3, client_price: 900, paid: 100 }, { type: "add_expense", category: "transport", value: 300 }, { type: "message_client", client_name: "Айбек", text: "Здравствуйте" }]);
await D.run(m); const made = base.orders.at(-1);
ok(made.client_id === "c1" && made.paid_amount === 100 && made.client_price === 900 && base.expenses.length === 1, "новый заказ своему клиенту и расход записаны");
ok(/data-jv-do="0:2:go"/.test(D.html(m, 0)), "сообщение само не уходит — только кнопка");
await D.undo(m); ok(base.expenses.length === 0 && base.orders.includes(made), "отмена убирает расход, новый заказ не удаляет");

reset(); m = card([pay("CN-1", 500), pay("CN-2", 5)]); D.click(m, 0, "on"); await D.run(m); ok(row("a").paid_amount === 1000 && row("b").paid_amount === 1005, "снятая галочка не записывается");
reset(); state.readOnly = true; ok(D.take([pay("CN-1", 5)], hooks) === null, "только просмотр — карточки нет");
reset(); state.myRole = "staff"; m = card([{ type: "add_expense", category: "ads", value: 5 }, pay("CN-1", 5)]); await D.run(m); ok(base.expenses.length === 0 && row("a").paid_amount === 1005, "сотрудник расходы не пишет");
ok(["Да!", "Ула, да", "сделай всё", "好的"].every((x) => D.reply(x) === "yes") && D.reply("не надо") === "no" && !D.reply("да, а сколько он должен?") && !D.reply("давай откроем долги"), "«да» — это подтверждение, длинная фраза — новый вопрос");
console.log("✅ Дела помощника: " + n + " проверок");
