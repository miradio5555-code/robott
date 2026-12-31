// =====================================================
// Помощник ULA (supabase/functions/jarvis): скиллы, подсчёты и действия. База и ИИ поддельные, наружу ничего не идёт.
//   deno run --allow-env --import-map=tests/jarvis_importmap.json tests/jarvis_test.ts
// Смысл ответов живой модели этот тест не проверяет — только то, что ей дают и что от неё принимают.
// =====================================================
// deno-lint-ignore-file no-explicit-any
import { fake } from "./jarvis_fake_supabase.ts";
let handler: (r: Request) => Promise<Response>;
Object.defineProperty(Deno, "serve", { value: (h: any) => { handler = h; }, configurable: true });
for (const [k, v] of Object.entries({ GROQ_API_KEY: "g", GEMINI_API_KEY: "m", SUPABASE_URL: "http://x", SUPABASE_ANON_KEY: "a", SUPABASE_SERVICE_ROLE_KEY: "s" })) Deno.env.set(k, v);
const J = await import("../supabase/functions/jarvis/index.ts");

let bad = 0, good = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) === JSON.stringify(want)) good++;
  else { bad++; console.error("❌ " + name + "\n   есть:  " + JSON.stringify(got) + "\n   нужно: " + JSON.stringify(want)); }
};
const ok = (name: string, v: unknown) => eq(name, !!v, true);

const T = "2026-12-29";   // вторник
const O = (num: string, client: string, product: string, status: string, x: any = {}) => ({ order_number: num, client_name: client, product_ru: product, status, quantity: 10,
  client_currency: "KGS", client_price: 10000, total_som: 10000, paid_amount: 0, balance_som: 10000, profit_som: 2000, order_date: T, updated_at: T, weight_kg: 0, tracking_number: null, delivery_eta_to: null, ...x });
const rows = [
  O("CN-1", "Айбек", "Кроссовки мужские", "in_transit"),
  O("CN-12", "Нурлан Асанов", "Подушки", "arrived", { total_som: 30000, balance_som: 25000, paid_amount: 5000, order_date: "2026-11-10", profit_som: 7000 }),
  O("CN-13", "Гульнара", "Сумки", "delivered", { balance_som: 0, paid_amount: 10000, order_date: "2026-12-28" }),
  O("CN-14", "Гульнара", "Лампы", "new", { client_price: null, total_som: 8000, balance_som: 8000, profit_som: null, order_date: "2026-12-21" }),
  O("CN-15", "Айбек", "Чехлы", "purchasing", { updated_at: "2026-12-01", profit_som: -500, order_date: "2026-12-01" }),
  O("CN-16", "Айбек", "Отменённый", "cancelled", { profit_som: 99999 }),
  O("CN-17", "Асель", "Телефоны", "in_transit", { client_currency: "USD", total_som: 300, balance_som: 300, profit_som: 50, order_date: "2025-06-01", delivery_eta_to: "2026-12-20", tracking_number: "T1" }),
];
const f = J.buildFacts(rows, [{ amount: 1500, currency: "KGS", spent_on: "2026-12-05" }, { amount: 700, currency: "KGS", spent_on: "2026-11-05" }], true, T);

// ---- подсчёты
eq("долги по валютам, без заказа без цены", f.debt, { KGS: 45000, USD: 300 });
eq("должники: первый должен больше всех", f.debtors.map((x: any) => x.client), ["Нурлан Асанов", "Айбек", "Асель"]);
eq("декабрь: заказы и прибыль", [f.per.this_month.orders, f.per.this_month.profit], [4, { KGS: 3500 }]);
eq("декабрь: чистая прибыль", f.per.this_month.net, { KGS: 2000 });
eq("ноябрь", [f.per.last_month.orders, f.per.last_month.profit, f.per.last_month.net], [1, { KGS: 7000 }, { KGS: 6300 }]);
eq("вчера и сегодня", [f.per.yesterday.orders, f.per.today.orders, f.per.this_week.orders], [1, 1, 2]);
eq("проблемы", Object.entries(f.prob).map(([k, a]: any) => k + ":" + a.length).join(" "), "unpaid_arrived:1 no_client_price:1 stuck_14_days:1 in_transit_no_tracking:1 arrived_not_given:1 late_delivery:1 loss:1");
eq("период через Новый год", J.periods("2027-01-01").last_month, ["2026-12-01", "2027-01-01"]);
eq("сегодня по Бишкеку, а не по Гринвичу", J.localDay("Asia/Bishkek", new Date("2026-12-28T20:00:00Z")), T);

// ---- имена в падежах и номера
const names = f.clients.map((x: any) => x.client);
for (const [q, w] of [["создай заказ Айбеку", ["Айбек"]], ["что у Нурлана", ["Нурлан Асанов"]], ["долг Гульнары", ["Гульнара"]], ["напиши Асели", ["Асель"]], ["сколько клиентов", []], ["заказы Бакыта", []]] as [string, string[]][])
  eq("имя: " + q, J.matchClients(q, names), w);
eq("«Клиент 35», а не «Клиент 3»", J.matchClients("что должен клиент 35", ["Клиент 3", "Клиент 35", "Клиент 5"]), ["Клиент 35"]);
const nums = (q: string) => J.matchOrders(q, rows).map((o: any) => o.order_number);
eq("заказ 12", nums("открой заказ 12"), ["CN-12"]);
eq("CN-1 не внутри CN-12", nums("что с CN-12"), ["CN-12"]);
eq("заказ номер CN 13", nums("статус заказа номер CN 13"), ["CN-13"]);
eq("«12 пар» — не номер", nums("создай заказ: 12 пар"), []);

// ---- какой скилл включается
const pick = (q: string, prev = "") => J.pickSkills(q, prev).map((s: any) => s.id);
for (const [q, id] of [["Кто мне должен больше всех?", "debts"], ["Что мне сделать сегодня?", "plan"], ["Какая прибыль за этот месяц?", "profit"], ["Сколько заказов в пути?", "orders"],
  ["Создай заказ Айбеку: кроссовки 40 пар по 1500", "new_order"], ["Айбек принёс 5000", "change"], ["Поставь заказ 12 в статус выдан", "change"], ["Напиши поставщику на китайском: нужен образец", "write"],
  ["Сделай счёт на заказ 12", "tools"], ["Запиши расход: такси 500", "expense"], ["Как добавить сотрудника?", "help"], ["Как проверить поставщика на 1688?", "china"], ["Кто лучший клиент?", "clients"]] as [string, string][])
  ok("скилл «" + id + "» на: " + q + " → " + pick(q), pick(q).includes(id));
ok("продолжение «а в прошлом?» помнит прибыль", pick("а в прошлом?", "Какая прибыль за этот месяц?").includes("profit"));
eq("«привет» — без скиллов", pick("привет"), []);
ok("не больше трёх", SKILL_MAX());
function SKILL_MAX() { return pick("напиши клиенту счёт про долг, прибыль и расход по заказу, что делать и как проверить карго").length <= 3; }

// ---- что получает модель
const sys = J.systemBuyer("ru", f, "Сколько должен Нурлан?");
ok("в данных найденный клиент", /"found":\{"clients":\[\{"client":"Нурлан Асанов"/.test(sys.text));
ok("помещается в лимит Groq: " + sys.text.length, sys.text.length < 12000);
const staff = J.buildFacts(rows, null, false, T);
for (const q of ["Какая прибыль?", "Что мне делать?", "Кто лучший клиент?", "Что с заказом 12?"]) ok("сотруднику без прибыли: " + q, !/"(profit|net|loss|top_by_profit|loss_orders)"/.test(J.systemBuyer("ru", staff, q).text));
const many = Array.from({ length: 3000 }, (_, i) => O("CN-" + (100 + i), "Клиент номер " + (i % 400), "Очень длинное название товара для проверки размера " + i, "in_transit"));
const bigF = J.buildFacts(many, [], true, T);
for (const q of ["Что мне сделать сегодня?", "Кто мне должен?", "Прибыль за месяц и заказы", "Покажи заказы клиентов в пути"]) { const n = J.systemBuyer("ru", bigF, q).text.length; ok("3000 заказов, «" + q + "»: " + n, n < 14000); }

// ---- действия
const act = (a: any, draft = "") => J.cleanAction(a, "buyer", f, draft);
eq("цена за штуку × количество", act({ type: "new_order", client_name: "Айбеку", product: "кроссовки", quantity: 40, unit_price: 1500 }), { type: "new_order", client_name: "Айбек", product: "кроссовки", quantity: 40, client_price: 60000 });
eq("цена за всё", act({ type: "new_order", quantity: 40, client_price: 60000 }).client_price, 60000);
eq("оплата", act({ type: "fill_order", order_number: "12", field: "payment", value: "5 000 сом" }), { type: "fill_order", order_number: "CN-12", field: "payment", value: 5000 });
eq("трек", act({ type: "fill_order", order_number: "CN-1", field: "track", value: "yt 123-45" }).value, "YT123-45");
eq("несуществующий заказ", act({ type: "open_order", order_number: "CN-999" }), null);
eq("статус не из списка", act({ type: "change_status", order_number: "CN-1", status: "lost" }), null);
eq("сообщение без текста", act({ type: "message_client", client_name: "Асель" }), null);
eq("сообщение", act({ type: "message_client", client_name: "Асели" }, "Здравствуйте!"), { type: "message_client", client_name: "Асель", text: "Здравствуйте!" });
eq("расход", act({ type: "add_expense", value: "500", category: "taxi", text: "такси" }), { type: "add_expense", value: 500, category: "other", text: "такси", currency: null });
eq("клиенту чужие действия закрыты", J.cleanAction({ type: "change_status", order_number: "CN-1", status: "new" }, "client"), null);
eq("коды в ответе", J.polish("Заказ in_transit, 500 KGS", "ru"), "Заказ в пути, 500 сом");

// ---- несколько дел из одной фразы
const steps = (list: any[], d = "", s: any = null) => J.cleanSteps({ actions: list }, f, d, s);
eq("три дела по одному заказу: статус и сообщение берут его же", steps([{ type: "fill_order", client_name: "Нурлану", field: "payment", value: "5000" }, { type: "change_status", status: "delivered" }, { type: "message_client", text: "Спасибо!" }]),
  [{ type: "fill_order", order_number: "CN-12", field: "payment", value: 5000 }, { type: "change_status", order_number: "CN-12", status: "delivered" }, { type: "message_client", client_name: "Нурлан Асанов", text: "Спасибо!" }]);
eq("у Айбека два заказа — даём выбрать, а не угадываем", steps([{ type: "fill_order", client_name: "Айбек", field: "payment", value: 700 }]),
  [{ type: "fill_order", order_number: null, field: "payment", value: 700, client_name: "Айбек", miss: true, options: ["CN-1", "CN-15"] }]);
eq("второе дело не прыгает на заказ с экрана, если первое не ясно", steps([{ type: "fill_order", client_name: "Айбек", field: "payment", value: 700 }, { type: "change_status", status: "arrived" }], "", { tab: "", order: rows[1], client: "", list: [] }).map((x: any) => [x.order_number, x.miss]), [[null, true], [null, true]]);
eq("оплата за новый заказ не уходит в старый", steps([{ type: "new_order", client_name: "Нурлан", product: "Чай", quantity: 2, value: 300 }, { type: "fill_order", client_name: "Нурлан", field: "payment", value: 300 }]).map((x: any) => [x.type, x.paid ?? null, x.miss ?? false, x.options ?? null]),
  [["new_order", 300, false, null], ["fill_order", null, true, []]]);
eq("разные клиенты в одной фразе", steps([{ type: "change_status", client_name: "Нурлан", status: "delivered" }, { type: "change_status", client_name: "Асель", status: "arrived" }]).map((x: any) => x.order_number), ["CN-12", "CN-17"]);
eq("мусор и чужие статусы отброшены, не больше восьми", [steps([null, 5, { type: "none" }, { type: "change_status", order_number: "CN-1", status: "lost" }]).length, steps(Array(20).fill({ type: "open_tab", tab: "debts" })).length], [0, 8]);
eq("одно дело по-старому", J.cleanSteps({ action: { type: "open_tab", tab: "debts" } }, f), [{ type: "open_tab", tab: "debts" }]);

// ---- весь путь запроса
const seen: any[] = [];
let groqOk = true;
globalThis.fetch = ((url: string, init: any) => {
  const u = String(url);
  if (u.includes("/audio/transcriptions")) return Promise.resolve(Response.json({ text: "Ула, кто мне должен?" }));
  const b = JSON.parse(init.body); seen.push({ u, b });
  if (u.includes("groq")) return Promise.resolve(groqOk ? Response.json({ choices: [{ message: { content: JSON.stringify({ answer: "Нурлан, 25000 KGS", draft: "null", view: "debts", action: { type: "remind_debt", client_name: "Нурлану" } }) } }] })
    : Response.json({ error: { message: "limit" } }, { status: 429 }));
  return Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text: '{"answer":"запасной"}' }] } }] }));
}) as any;
Object.assign(fake, { orders: rows, expenses: [] });
const post = async (body: any) => { const r = await handler(new Request("http://x", { method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify({ ws: "11111111-1111-1111-1111-111111111111", lang: "ru", tz: "Asia/Bishkek", ...body }) })); return { status: r.status, ...(await r.json()) }; };
let r = await post({ question: "Кто мне должен?" });
eq("ответ", [r.answer, r.view, r.action, r.draft, r.meta.skills], ["Нурлан, 25000 сом", "debts", { type: "remind_debt", client_name: "Нурлан Асанов" }, undefined, ["debts"]]);
groqOk = false; seen.length = 0;
r = await post({ audio: "AAAA" });
eq("Groq упёрся в лимит — Gemini получает уже распознанный текст", [r.answer, r.heard, seen.at(-1).b.contents.at(-1).parts], ["запасной", "Ула, кто мне должен?", [{ text: "кто мне должен?" }]]);
fake.plan = "free";
eq("без VIP закрыто", (await post({ question: "привет" })).status, 402);
fake.plan = "vip"; groqOk = true; fake.orders = many.slice(0, 2500); seen.length = 0;
await post({ question: "Сколько заказов в пути?" });
ok("больше 1000 заказов читаем страницами", /"orders_total":2500/.test(seen[0].b.messages[0].content));

// ---- что на экране: «этот заказ», «первый»; другой заказ вместо названного не подставляем
const scr = J.readScreen({ tab: "orders", order: "CN-12", client: "Чужой", list: ["CN-1", "НЕТ-9", "CN-12", 5] }, f);
eq("экран: только то, что есть в кабинете", [scr.tab, scr.order.order_number, scr.client, scr.list.map((o: any) => o.order_number)], ["Заказы", "CN-12", "", ["CN-1", "CN-12"]]);
eq("экран не прислали", J.readScreen(undefined, f), null);
const onScr = (a: any, s: any = scr) => J.cleanAction(a, "buyer", f, "", s)?.order_number ?? null;
eq("«открой этот заказ» — открытый на экране", onScr({ type: "open_order", order_number: null }), "CN-12");
eq("назвали несуществующий номер — не подменяем", onScr({ type: "open_order", order_number: "CN-999" }), null);
eq("заказ Нурлана — он один", onScr({ type: "open_order", client_name: "Нурлану" }, null), "CN-12");
eq("у Айбека два незакрытых — переспросить", onScr({ type: "open_order", client_name: "Айбек" }), null);
eq("без экрана и номера — ничего", onScr({ type: "open_order" }, null), null);
const sysScr = J.systemBuyer("ru", f, "открой первый", "", [], scr).text;
ok("экран попал в указания", /"screen":\{"section":"Заказы","open_order"/.test(sysScr) && /"list":\[\{"n":1,"number":"CN-1"/.test(sysScr));
ok("с экраном помещается в лимит: " + sysScr.length, sysScr.length < 13000);

// ответ частями: услышал → текст → голос; ошибка до ответа приходит последней частью
const streamed = async (body: any) => {
  const res = await handler(new Request("http://x", { method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify({ mode: "buyer", ws: "11111111-1111-1111-1111-111111111111", stream: true, ...body }) }));
  const txt = await res.text();
  return { type: res.headers.get("content-type"), parts: txt.trim().split("\n\n").map((x) => JSON.parse(x.replace(/^data: /, ""))) };
};
let sr = await streamed({ audio: "AAAA" });
eq("ответ частями: порядок", [sr.type?.split(";")[0], sr.parts.map((x: any) => x.t)], ["text/event-stream", ["heard", "answer", "done"]]);
ok("ответ частями: текст и действие есть уже во второй части", !!sr.parts[1].answer && sr.parts[1].skills.length > 0 && sr.parts[1].answer === sr.parts[2].answer);

if (bad) { console.error("❌ Помощник ULA: ошибок " + bad); Deno.exit(1); }
console.log("✅ Помощник ULA: " + good + " проверок");
