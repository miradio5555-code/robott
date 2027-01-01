// =====================================================
// СТЕНД ДЛЯ ПРОВЕРКИ САЙТА В БРАУЗЕРЕ (ничего не отправляет наружу, настоящая база не нужна).
//   node tests/browser/server.mjs [порт]      → http://127.0.0.1:8765/index.html?scn=veteran
// Настоящий index.html, app.js и стили, но вместо Supabase — поддельный клиент (tests/browser/fake_supabase.js),
// который обращается к этому серверу. Данные — в памяти, по сценариям: empty, new1, veteran, staff, team, teamstaff, fxoff, fxoff0, clients, no55, no54, nqfail, admin (раздел «Байеры», карточка байера, новости — файл 86).
// Правила сервера повторяют файлы 56–59 в нужных местах (клиент заказа, пояс, модули, профиль), но это МОДЕЛЬ, а не база:
// настоящие правила проверяет tests/run_db_tests.sh.
// =====================================================
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { teamRpc } from "./team_model.mjs";
import { chatSeed, chatRpc, clientChatRpc } from "./fake_chat.mjs";
import { cargoRpc, CARGO_TOKEN } from "./cargo_mock.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PORT = Number(process.argv[2] || 8765);
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".json": "application/json" };

let seq = 1000;
const uid = (p = "id") => `${p}-${++seq}`;
const NOW = () => new Date();
const iso = (d) => d.toISOString();
const days = (n) => iso(new Date(Date.now() + n * 864e5));

function build(scn) {
  const ws = { id: "ws1", name: "Тест-карго", order_prefix: "CN", warehouse_address: "Иу, склад 5", warehouse_contacts: "+86 100", logo_path: null, fx_on: false, fx_tiers: [], fx_note: null, fx_updated_at: null, fx_eta: null,
    default_purchase_currency: "CNY", default_client_currency: "KGS", default_delivery_currency: "USD", default_delivery_tariff: 3, custom_rates: null, request_token: "reqtok", profit_goals: null, country: "KG",
    time_zone: "Asia/Bishkek", time_zone_confirmed_at: null, module_shop: true, module_exchange: true };
  ws.kind = /^cargo/.test(scn) ? "cargo" : "buyer";   // twocab — байер, который открывает второй кабинет (файл 100)
  const staff = scn === "staff" || scn === "teamstaff";   // teamstaff: закупщик в команде (файлы 67–68)
  const me = staff ? "u-staff" : "u-owner";
  const db = {
    scn, me, staff, has55: scn !== "no55" && scn !== "no54", has54: scn !== "no54",
    profiles: [{ user_id: me, role: "buyer", full_name: staff ? "Помощник" : "Байер Тест", phone: "+996555000111", is_active: true, ui_simple: null, ui_simple_explicit: false }],
    workspaces: [ws],
    workspace_members: [{ workspace_id: "ws1", user_id: me, role: staff ? "staff" : "owner", created_at: "2026-01-01T00:00:00Z" }],
    orders: [], clients: [], exchange_requests: [], tz_log: [], rpc_log: [], writes: [],
    // файл 72: «Мои цели» — личные цели и доска (модель: без правил доступа, их проверяет tests/goals_test.sh)
    my_goals: [], my_tasks: [], my_focus_days: [], my_boards: [], my_lists: [],
    // файл 73: «Карта фабрик» — своя карта человека (модель: строка с user_id = я; правила проверяет tests/factory_maps_test.sh).
    // Чужая карта лежит рядом, чтобы видеть, что страница её не берёт. Сценарий nofmap — файл 73 ещё не запущен.
    factory_maps: scn === "nofmap" ? undefined : [{ user_id: "u-other", version: 4, data: { factories: [{ id: "x1", company_cn: "别人的工厂有限公司" }], areas: [], tasks: [] } }],
    // Сценарий fmadmin — карта администратора (factory_map_data, строка main): после файла 80 фабрик и поездок в ней нет.
    // fmfull — та же карта, где фабрики уже есть (в трёх провинциях), и поставщик с городом, которого на карте ещё нет.
    factory_map_data: scn === "fmfull" ? [{ name: "main", version: 5, data: { visits: [], areas: [], tasks: [], news: [], logs: [], cities: [], places: [], factories: [["f1", "广州美衣服饰有限公司", "Платья / 连衣裙", "guangzhou"], ["f2", "广州新塘牛仔厂", "Джинсы / 牛仔裤", "guangzhou"], ["f3", "东莞恒达毛衣厂", "Свитера / 毛衣", "dongguan"], ["f4", "义乌小商品厂", "Игрушки / 玩具", "yiwu"], ["f5", "泉州鞋业有限公司", "Кроссовки / 运动鞋", "quanzhou"], ["f6", "广州皮具厂", "Сумки / 包", "guangzhou"]].map((f) => ({ id: f[0], company_cn: f[1], product: f[2], city: f[3], area: "", status: "кандидат", createdAt: "2026-06-20" })) } }] : scn === "fmadmin" ? [{ name: "main", version: 5, data: { factories: [], visits: [], areas: [], tasks: [], news: [], logs: [], cities: [] } }] : undefined,
  };
  if (scn === "fxoff") { ws.module_exchange = false; db.exchange_requests.push({ id: "fx1", workspace_id: "ws1", status: "sent", dispute: null }, { id: "fx2", workspace_id: "ws1", status: "paid", dispute: "open" }); }
  if (scn === "fxoff0") { ws.module_exchange = false; ws.module_shop = false; }
  // файл 76: у обменника две заявки, клиенты написали в чат (одна переписка частично прочитана)
  if (scn === "fxchat") {
    const at = (m) => iso(new Date(Date.now() - m * 60000));
    const base = { workspace_id: "ws1", source: "shop", rate: 12.62, comment: null, buyer_note: null, eta_until: null, sent_at: null, sent_proof: null, rating: null, dispute: null, client_flag: false };
    db.exchange_requests.push(
      { ...base, id: "fxr-1", client_name: "Азамат", client_phone: "+996555111222", cny: 1000, som: 12620, status: "paid", created_at: at(40), status_at: at(38), paid_at: at(38), proof_path: "fxr-1/pay.jpg", chat_buyer_seen: 11, chat_client_seen: 0,
        recv_method: "alipay", recv_account: null, recv_name: null, recv_qr: "fxr-1/q-abcdefgh12.jpg", recv_at: at(10) },
      { ...base, id: "fxr-2", client_name: "Бакыт", client_phone: "+996777000111", cny: 3000, som: 37860, status: "new", created_at: at(6), status_at: at(6), paid_at: null, proof_path: null, chat_buyer_seen: 0, chat_client_seen: 0,
        recv_method: null, recv_account: null, recv_name: null, recv_qr: null, recv_at: null });
    db.exchange_events = [
      { id: 11, request_id: "fxr-1", kind: "msg", author: "client", body: "Здравствуйте! Оплатил, проверьте, пожалуйста", file_path: null, file_pub: false, created_at: at(30) },
      { id: 12, request_id: "fxr-1", kind: "msg", author: "client", body: "Когда придут юани?", file_path: null, file_pub: false, created_at: at(3) },
      { id: 13, request_id: "fxr-2", kind: "msg", author: "client", body: "Что с моей заявкой?", file_path: null, file_pub: false, created_at: at(2) },
    ];
  }
  const mkClient = (name, phone, extra = {}) => { const c = { id: uid("c"), workspace_id: "ws1", name, phone: phone || null, match_phone: phone || null, telegram: null, city: null, address: null, pickup_point: null, has_card: false, created_at: iso(NOW()), ...extra }; db.clients.push(c); return c; };
  const mkOrder = (o) => {
    const c = o.client_id ? db.clients.find((x) => x.id === o.client_id) : mkClient(o.client_name, o.client_phone);
    const r = { id: uid("o"), workspace_id: "ws1", order_number: `CN-${db.orders.length + 1}`, order_date: iso(NOW()).slice(0, 10), status: "new", source: "manual", client_phone: null, client_wechat: null,
      product_ru: "Товар", product_zh: null, supplier: null, supplier_link: null, supplier_wechat: null, purchase_currency: "CNY", client_currency: "KGS", quantity: 1, unit_price_cny: 100, exchange_rate: 12,
      weight_kg: 0, delivery_cost: 0, delivery_currency: "USD", delivery_tariff: 3, delivery_rate: 88, client_price: null, paid_amount: 0, tracking_number: null, delivery_info: null, client_comment: null, admin_comment: null,
      shipment_id: null, public_token: uid("tok"), created_at: iso(NOW()), updated_at: iso(NOW()), payment_due_at: null, delivery_eta_from: null, delivery_eta_to: null, reminders_paused_at: null, client_id: c.id, ...o };
    db.orders.push(calc(r));
    return r;
  };
  db.mkOrder = mkOrder; db.mkClient = mkClient;
  const N = { cab: 0, demo: 0, demovip: 0, empty: 0, new1: 3, veteran: 420, staff: 40, fxoff: 12, fxoff0: 12, clients: 4, no55: 30, no54: 30 }[scn] ?? 12;
  const flow = ["new", "awaiting_payment", "purchasing", "china_warehouse", "in_transit", "arrived", "delivered", "cancelled"];
  for (let i = 0; i < N; i++) {
    const st = flow[i % flow.length];
    mkOrder({ client_name: `Клиент ${i % 37}`, client_phone: i % 3 ? `+99655${String(1000000 + i).slice(1)}` : null, product_ru: `Товар ${i + 1} ${i % 5 === 0 ? "с очень длинным названием для проверки переноса строк в карточке заказа" : ""}`.trim(),
      status: st, client_price: i % 7 === 0 ? null : 1000 + i * 10, paid_amount: st === "delivered" ? 1000 + i * 10 : i % 4 === 0 ? 300 : 0, weight_kg: st === "china_warehouse" && i % 2 ? 0 : 2,
      tracking_number: st === "in_transit" && i % 2 ? null : "TRK" + i, source: i % 11 === 0 && st === "new" ? "request" : "manual", order_date: iso(new Date(Date.now() - i * 864e5)).slice(0, 10), created_at: days(-i) });
  }
  if (scn === "veteran" || scn === "staff") {
    // сроки: просрочки оплаты/доставки, скоро доставка
    const act = db.orders.filter((o) => !["delivered", "cancelled"].includes(o.status) && o.client_price != null);
    act.slice(0, 3).forEach((o) => { o.payment_due_at = days(-2); o.paid_amount = 100; calc(o); });
    act.slice(3, 5).forEach((o) => { o.delivery_eta_from = days(-9); o.delivery_eta_to = days(-1); });
    act.slice(5, 7).forEach((o) => { o.delivery_eta_from = days(1); o.delivery_eta_to = days(2); });
    // 5 новых заявок
    for (let k = 0; k < 5; k++) mkOrder({ client_name: `Заявка ${k + 1}`, source: "request", status: "new", product_ru: `Заявка-товар ${k + 1}` });
  }
  db.no111 = scn === "goalsold";   // доски на базе без файла 111: повтора нет, остальное работает
  if (scn === "peak") {
    const now = new Date(), prev = new Date(now.getFullYear(), now.getMonth() - 1, 2);   // прошлый месяц: есть с чем сравнить прибыль
    db.orders.slice(0, 3).forEach((o, i) => db.orders.push({ ...o, id: "pm" + i, order_number: "PM-" + i, order_date: prev.getFullYear() + "-" + String(prev.getMonth() + 1).padStart(2, "0") + "-0" + (i + 1), status: "delivered", total_som: 5000, cost_som: 3500, profit_som: 1500, paid_amount: 5000, balance_som: 0 }));   // «Мои цели»: гора; цель «прибыль» считается по заказам (файл 110)
    if (now.getDate() <= 5) {   // в первые дни месяца новых заказов ещё нет: прошлый месяц сравниваем с позапрошлым
      const p2 = new Date(now.getFullYear(), now.getMonth() - 2, 1), d2 = p2.getFullYear() + "-" + String(p2.getMonth() + 1).padStart(2, "0") + "-01";
      db.orders.push({ ...db.orders[0], id: "pn0", order_number: "PN-0", order_date: d2, status: "delivered", total_som: 4000, cost_som: 3000, profit_som: 1000, paid_amount: 4000, balance_som: 0 });
    }
    const day = (n) => iso(new Date(Date.now() + n * 864e5)).slice(0, 10);
    db.my_goals.push({ id: "pg1", title: "Заработать на открытие склада", horizon: "year", status: "active", area: "Бизнес", parent_id: null, due: day(60), created_at: days(-90), metric: "revenue", target: 12000, metric_cur: "KGS", metric_ws: "ws1", since: day(-60) },
      { id: "pg2", title: "Сдать HSK 5", horizon: "year", status: "active", area: null, parent_id: null, due: day(120), created_at: days(-80) }, { id: "pg3", title: "100 заказов", horizon: "month", status: "active", area: null, parent_id: null, due: day(20), created_at: days(-10), metric: "orders", target: 40, metric_cur: null, metric_ws: "ws1", since: day(-30) });
    db.my_tasks.push({ id: "pt1", title: "Купить учебник", goal_id: "pg2", col: "done", done_at: days(-3), created_at: days(-9) }, { id: "pt2", title: "Записаться на экзамен", goal_id: "pg2", col: "plan", created_at: days(-9) });
  }
  if (scn === "hero" || scn === "hero1") {   // «Мои цели»: игра — три дела дня, одно сегодня уже сделано, герой в третьем месте
    const d0 = iso(new Date()).slice(0, 10);
    db.my_goals.push({ id: "hg1", title: "Открыть свой пункт выдачи", horizon: "year", status: "active", area: "Бизнес", parent_id: null, due: null, created_at: days(-50) }, { id: "hg2", title: "Китайский до HSK 3", horizon: "year", status: "active", area: "Учёба", parent_id: null, due: null, created_at: days(-80) });
    for (let i = 0; i < 9; i++) db.my_tasks.push({ id: "he" + i, title: "Урок " + (i + 1), goal_id: "hg2", col: "done", done_at: days(-(35 + i)), created_at: days(-60), focus_min: 10, pos: 0, notes: i ? null : "★ Впервые сам заказал еду на китайском" });
    ["Ответить клиентам", "Позвонить на склад", "Подготовить партию к отправке"].slice(0, scn === "hero1" ? 1 : 3).forEach((x, i) => db.my_tasks.push({ id: "ht" + (i + 1), title: x, goal_id: "hg1", col: "plan", focus_date: d0, focus_order: i + 1, focus_min: 0, pos: i, created_at: days(-2) }));
    for (let i = 0; i < 22; i++) db.my_tasks.push({ id: "hd" + i, title: "Готово " + i, goal_id: "hg1", col: "done", done_at: days(i < 1 ? 0 : -(1 + i % 5)), created_at: days(-9), focus_min: 0, pos: 0 });
  }
  if (scn === "load") {   // «Партии»: шесть заказов ждут на складе, часть клиентов в Telegram, одна партия собрана, но не отправлена
    db.shipments = [{ id: "sh1", workspace_id: "ws1", name: "Гуанчжоу, обувь", cargo: null, sent_at: null, delivery_currency: "USD", tariff: 3, actual_weight: null, total_cost: null, notes: null, created_at: days(-2) }];
    [["Айгуль", 18, 1, "Платья"], ["Бакыт", 4, 1, "Чехлы"], ["Нурлан", 9.5, 0, "Кроссовки"], ["Айгуль", 2, 1, "Сумка"], ["Мээрим", 0, 0, "Посуда"], ["Эрлан", 32, 1, "Инструменты"], ["Салтанат", 6, 0, "Игрушки"]].forEach((x) => mkOrder({ client_name: x[0], weight_kg: x[1], tg: x[2], product_ru: x[3], status: "china_warehouse", client_price: 5000 }));
    [["Жанар", 12], ["Тилек", 7]].forEach((x) => mkOrder({ client_name: x[0], weight_kg: x[1], tg: 1, product_ru: "Ботинки", status: "china_warehouse", client_price: 7000, shipment_id: "sh1" }));
  }
  if (scn === "anon") db.orders = db.orders.slice(0, 3);   // гость: 3 из 5 заказов
  if (scn === "nqfail") db.orders[3].supplier_link = "https://detail.1688.com/offer/777123.html";   // поиск по ссылке на товар
  if (scn === "new1") {
    mkOrder({ client_name: "Айбек", product_ru: "Кроссовки", source: "request", status: "new" });
  }
  if (scn === "goalsquare") {   // «Мои цели» → «Квадрат» (js/goalsquare.js): частично заполнен, есть сделанные действия
    db.my_goals.push({ id: "qg1", title: "Своя компания с командой 20 человек", horizon: "5y", status: "active", area: "Бизнес", parent_id: null, due: null, created_at: "2026-01-01T00:00:00Z" },
      { id: "qg2", title: "100 постоянных клиентов", horizon: "year", status: "active", area: "Бизнес", parent_id: "qg1", due: new Date(Date.now() + 200 * 86400000).toISOString().slice(0, 10), created_at: "2026-01-02T00:00:00Z" });
    db.my_boards.push({ id: "qb1", title: "100 постоянных клиентов за год", color: "red", goal_id: "qg2", starred: false, archived: false, viewed_at: new Date().toISOString(), created_at: "2026-01-03T00:00:00Z" });
    const dirs = [["Клиенты", ["Звонить 5 клиентам в день", "Спрашивать отзыв после доставки", "Дарить скидку на третий заказ", "Поздравлять с праздниками", "Ответ в чате за 10 минут", "Витрина с новинками каждую неделю", "Рассказать друзьям", "Опрос раз в месяц"]],
      ["Поставщики", ["5 новых фабрик в месяц", "Образцы перед партией", "Договор на китайском", "Рейтинг фабрик"]], ["Доставка", ["Два карго на выбор", "Фото груза на складе"]], ["Деньги", ["Считать прибыль по пятницам"]], ["Команда", []], ["Реклама", ["3 видео в неделю"]], ["—", []], ["Китайский язык", ["20 слов каждое утро", "HSK 4 к лету"]]];
    dirs.forEach(([title, xs], k) => {
      db.my_lists.push({ id: "ql" + (k + 1), board_id: "qb1", title, pos: 9001 + k, created_at: "2026-01-03T00:00:00Z" });
      xs.forEach((x, n) => db.my_tasks.push({ id: `qt${k + 1}-${n + 1}`, title: x, col: (k + n) % 3 === 0 ? "done" : "plan", done_at: (k + n) % 3 === 0 ? new Date(Date.now() - 120 * 86400000).toISOString() : null, board_id: "qb1", list_id: "ql" + (k + 1), goal_id: "qg2", notes: null, checklist: [], labels: [], start_date: null, due: null, pos: n + 1, focus_date: null, focus_order: 0, focus_min: 0, created_at: "2026-01-03T00:00:00Z" }));
    });
  }
  if ((scn === "goalsboard" || scn === "goalsold")) {   // файл 79: доска «Мои цели» с метками, сроком «с — по» и своим порядком
    const iso = (n) => { const d = new Date(Date.now() + n * 86400000); return d.toISOString().slice(0, 10); };
    db.my_boards.push({ id: "gb1", title: "HSK 5", color: "blue", starred: true, archived: false, viewed_at: new Date().toISOString(), created_at: "2026-01-01T00:00:00Z" });
    ["Цель и срок", "Задачи по порядку", "Делаю сейчас", "Готово"].forEach((title, i) => db.my_lists.push({ id: "gl" + (i + 1), board_id: "gb1", title, pos: i + 1, created_at: "2026-01-01T00:00:00Z" }));
    const card = (id, list, title, extra) => db.my_tasks.push(Object.assign({ id, title, col: "plan", board_id: "gb1", list_id: list, notes: null, checklist: [], labels: [], start_date: null, due: null, pos: 0, focus_min: 0, created_at: "2026-01-0" + id.slice(-1) + "T00:00:00Z" }, extra));
    card("gt1", "gl1", "Сдать HSK 5", { labels: [{ c: "green", n: "Учёба" }], start_date: iso(-60), due: iso(150), notes: "Экзамен в мае" });
    card("gt2", "gl2", "Уроки 5–10", { labels: [{ c: "red", n: "Срочно" }, { c: "yellow" }], due: iso(-2), pos: 1, checklist: [{ t: "Урок 5", d: true }, { t: "Урок 6", d: false }] });
    card("gt3", "gl2", "Слова урока 7", { pos: 2, checklist: [{ t: "40 слов", d: true }] });
    card("gt4", "gl3", "Каждое утро 2 часа", { labels: [{ c: "green", n: "Учёба" }] });
    card("gt5", "gl4", "Урок 4", { col: "done", done_at: new Date().toISOString() });
    card("gt6", "gl2", "Тест по неделе", { due: iso(0), pos: 3, repeat: "week" });
    for (let i = 0; i < 7; i++) card("gtd" + i, "gl4", "Слова урока " + (i + 1), { col: "done", done_at: days(-2 - i), created_at: days(-20) });
  }
  // «Сообщения» с диалогами WhatsApp: список, фильтр кнопками, цифры непрочитанных (js/inbox.js, js/msghub.js)
  if (scn === "wa") {
    const at = (h) => new Date(Date.now() - h * 3600000).toISOString();
    db.wa_threads = [
      { id: "wt1", workspace_id: ws.id, phone: "996700111222", display_name: "Айбек", mode: "human", unread: 2, assigned_to: null, last_message_at: at(1) },
      { id: "wt2", workspace_id: ws.id, phone: "996555333444", display_name: "Нурлан", mode: "bot", unread: 0, assigned_to: null, last_message_at: at(5) },
      { id: "wt3", workspace_id: ws.id, phone: "996777888999", display_name: "Гульмира", mode: "bot", unread: 1, assigned_to: null, last_message_at: at(26) },
    ];
    const m = (h, dir, body, state, extra) => ({ id: "wm" + Math.round(h * 100) + dir, thread_id: "wt1", workspace_id: ws.id, direction: dir, kind: "text", body, state, attempts: 1, created_at: at(h), ...extra });
    db.wa_pairing = [{ workspace_id: ws.id, state: "connected" }];
    db.wa_messages = [
      m(27, "in", "Здравствуйте! Сколько будет стоить доставка 20 кг кроссовок?", "received"),
      m(26.9, "out", "Здравствуйте! Доставка 9 $/кг, срок 12–18 дней. Пришлите ссылку на товар — посчитаю итог.", "read"),
      m(26, "in", "https://detail.1688.com/offer/777123.html", "received"),
      m(3, "out", "Посчитал: товар 18 400 сом + доставка 15 300 сом. Отправляю расчёт.", "delivered"),
      m(2.5, "out", "Если всё устраивает — подтвердите, и я оформлю заказ.", "failed", { attempts: 3 }),
      m(1.2, "in", "А можно быстрее? Нужно к 20 декабря", "received"),
      m(1, "in", "И скиньте фото с фабрики, пожалуйста", "received", { media_path: "x/1.jpg" }),
    ];
    const o1 = db.orders[0], o2 = db.orders[1];
    db.wa_thread_orders = [{ thread_id: "wt1", order_id: o1.id }, { thread_id: "wt1", order_id: o2.id }];
    db.wa_quotes = [{ id: "q1", thread_id: "wt1", order_id: o1.id, state: "pending", created_at: at(3) }];
  }
  if (scn === "planpro") db.wa_settings = [{ workspace_id: ws.id, enabled: true, language: "ru" }];
  if (scn === "fmfull") (db.suppliers = db.suppliers || []).push({ id: "sp-map", workspace_id: "ws1", name: "深圳灯具厂", kind: "supplier", city: "Шэньчжэнь", category: "Светильники / 灯具", address: "深圳市宝安区", phone: "", wechat: "szlight" });
  db.suppliers = db.suppliers || [];   // контакты WeChat (файл 91); contactsold — база без файла 91
  if (scn === "contacts" || scn === "contactsold" || scn === "contacts91") {
    const c = (name, wechat, kind, extra = {}) => db.suppliers.push({ id: uid("sp"), workspace_id: "ws1", name, wechat, kind, role: null, met_at: null, is_friend: false, source: "manual",
      contact_person: null, phone: null, supplier_link: null, city: null, category: null, address: null, notes: null, created_at: days(-30), updated_at: null, ...extra });
    c("Фабрика Лю", "liu_factory", "supplier", { category: "Куртки", city: "Гуанчжоу", is_friend: true, phone: "+86 138 0013 8000", updated_at: days(-1) });
    c("Сумки Ван", "bag_wang", "supplier", { source: "order", supplier_link: "https://detail.1688.com/offer/1.html" });
    c("Карго «Быстрый путь»", "cargo_fast", "cargo", { role: "Авиа и авто до Бишкека", city: "Гуанчжоу" });
    c("Склад Иу", "yiwu_wh", "warehouse", { city: "Иу", address: "Futian market, gate 5" });
    c("Айгуль", "aigul_gz", "person", { role: "Переводчик", met_at: "Кантонская ярмарка", is_friend: true, updated_at: days(-2) });
    c("Мадина", "madina_tr", "person", { role: "Переводчик", city: "Иу" });
    c("Чэнь", "chen_driver", "person", { role: "Водитель", city: "Гуанчжоу" });
    c("Лао Ли", "laoli_qc", "person", { role: "Проверка качества" });
    db.orders.slice(0, 3).forEach((o) => { o.supplier = "Фабрика Лю"; o.supplier_wechat = "liu_factory"; });
    if (scn === "contactsold") db.noCt91 = true;
    if (scn === "contacts91") db.noCt92 = true;   // база с файлом 91, но без 92 (фото контактов)
  }
  db.shop_products = db.shop_products || [];   // витрина: товары сохраняются (быстрое добавление — js/shop.js)
  if (scn === "cab") buildCab(db, ws, mkClient, mkOrder);
  db.scn = db.scn || scn; chatSeed(db, scn);   // «Чаты» (файл 93): scn=chats, chatsfree, cab
  if (scn === "demo" || scn === "demovip") buildDemo(db, ws, mkClient, mkOrder);   // demovip — VIP: только бренд байера (файл 90)
  // байер с файлом 64: у заказов есть поля пути заказа → в карточке виден блок «Путь заказа для клиента»
  if (scn === "track") db.orders.forEach((o) => Object.assign(o, { track_stage: null, shipped_at: null, transit_days_min: null, transit_days_max: null, ship_to: null }));
  if (scn === "clients") {
    // два «Айбека» без адреса и без телефона; у одного заказ уже есть
    const a = mkClient("Айбек", null), b = mkClient("Айбек", null), c = mkClient("Нурлан", "+996700111222");
    mkOrder({ client_name: "Айбек", client_id: a.id, product_ru: "Старый заказ А" });
    mkOrder({ client_name: "Айбек", client_id: b.id, product_ru: "Старый заказ Б" });
  }
  // Сценарий admin — администратор платформы: раздел «Байеры», карточка байера и адресные новости (файл 86)
  if (scn === "admin") {
    db.profiles[0].role = "admin"; db.profiles[0].full_name = "Админ";
    const B = (id, name, owner, email, phone, country, health, reasons, seen, tags, extra = {}) => ({ id, name, owner_id: owner, owner_email: email, owner_name: owner === "u-b1" ? "Азамат" : owner === "u-b2" ? "Бермет" : "Канат",
      owner_phone: phone, owner_active: health !== "blocked", owner_role: "buyer", orders_count: extra.orders || 0, clients_count: extra.clients || 0, created_at: days(-(extra.age || 100)), country,
      _o: { health, reasons, last_seen: seen, tags } });
    db.adminWs = [
      B("ws-b1", "Азамат Карго", "u-b1", "azamat@test", "+996555123456", "KG", "red", [{ k: "away", n: 16 }, { k: "drop", n: 67 }], days(-16), ["VIP"], { orders: 214, clients: 58, age: 300 }),
      B("ws-b2", "Бермет Опт", "u-b2", "bermet@test", "+996700222333", "KG", "new", [{ k: "new", n: 1 }], days(0), [], { orders: 1, clients: 1, age: 3 }),
      B("ws-b3", "Канат Логистик", "u-b3", "kanat@test", "+77011234567", "KZ", "green", [], days(-1), ["Опт"], { orders: 96, clients: 31, age: 150 }),
    ];
    db.adminNotes = { "u-b1": { note: "Надёжный, просил скидку на доставку", tags: ["VIP"], updated_at: days(-2) }, "u-b3": { note: "", tags: ["Опт"], updated_at: days(-10) } };
    const K = (id, name, owner, cities, state, last, x) => ({ id, name, at: days(-x.age), hub: !!x.hub, state, last: last == null ? null : days(last), cities, points: cities.length, clients: x.cl || 0,
      owner: { id: "k-" + id, name: owner, email: id + "@test", phone: x.phone || null, role: "buyer", active: state !== "blocked", seen: last == null ? null : days(last) },
      cn: x.cn || 0, transit: x.tr || 0, arrived: x.ar || 0, stale: x.st || 0, nobody: x.no || 0, issued30: x.is || 0 });
    db.adminCargos = [K("kg1", "Ош Экспресс Карго", "Азиз Мамытов", ["Ош", "Джалал-Абад"], "work", 0, { age: 90, cl: 214, cn: 38, tr: 126, ar: 57, st: 6, no: 4, is: 312, phone: "+996555010203" }),
      K("kg2", "Гуанчжоу Склад", "Чен Вэй", ["Бишкек"], "work", -1, { age: 60, cl: 48, cn: 91, tr: 44, ar: 12, is: 97, hub: 1 }),
      K("kg3", "Нарын Карго", "Бакыт Осмонов", ["Нарын"], "quiet", -16, { age: 45, cl: 19, ar: 8, st: 8, is: 3, phone: "+996700445566" }),
      K("kg4", "Баткен Экспресс", "Айбек Токтосунов", ["Баткен"], "start", null, { age: 2 })];
    db.invites = [];
    db.platform_news = [
      { id: 1, body: "С понедельника новый курс доставки авиа: 9 $/кг.", created_at: days(-1), audience_tag: null, important: true },
      { id: 2, body: "Для VIP: скидка 5% на обмен до конца месяца.", created_at: days(-3), audience_tag: "VIP", important: false },
    ];
    db.newsReads = { 1: ["u-b3"], 2: [] };
  }
  return db;
}
// Кабинет клиента (задание 7): несколько клиентов, у каждого своя общая ссылка. Токены — фиксированные, чтобы проверять руками.
const T = { A: "1".repeat(32), B: "2".repeat(32), C: "3".repeat(32), REVOKED: "4".repeat(32) };
const OT = (n) => "f" + String(n).padStart(31, "0");   // ссылка отдельного заказа № n
function buildCab(db, ws, mkClient, mkOrder) {
  ws.client_contact_phone = "+996555123456"; ws.client_contact_tg = "buyer_tg";
  db.cabinets = [];
  const A = mkClient("Айбек Тестов", "+996555111222", { city: "Бишкек", address: "ул. Ленина 1, кв. 5", has_card: true });
  const A0 = mkClient("Айбек", "+996555111222");                 // клиент, которого потом объединили с A
  const B = mkClient("Айбек Тестов", "+996555111223", { city: "Ош", pickup_point: "Пункт выдачи 7", has_card: true });   // тёзка, похожий номер
  const C = mkClient("Новый Клиент", "+996700000001");           // без карточки
  db.clientsKey = { A: A.id, A0: A0.id, B: B.id, C: C.id };
  let n = 0;
  const o = (cl, x) => { n++; return mkOrder({ client_id: cl.id, order_number: "CAB-" + n, public_token: OT(n), order_date: "2026-11-0" + Math.min(n, 9), unit_price_cny: 100, exchange_rate: 12, quantity: 1, delivery_cost: 0, supplier: "СЕКРЕТНЫЙ ПОСТАВЩИК", admin_comment: "ВНУТРЕННЯЯ ЗАМЕТКА", ...x }); };
  o(A, { product_ru: "Куртка зимняя", status: "in_transit", client_price: 5000, paid_amount: 2000, tracking_number: "TRK-100500", delivery_eta_from: "2026-12-10T00:00:00+06:00", delivery_eta_to: "2026-12-15T23:59:59+06:00", client_card_ok: true });
  o(A, { product_ru: "Наушники", status: "awaiting_payment", client_currency: "USD", client_price: 300, paid_amount: 0 });
  o(A, { product_ru: "Заказ без цены", status: "new", client_price: null, paid_amount: 150 });   // себестоимость 1200 (100 × 12) клиенту видна быть не должна
  o(A, { product_ru: "Старый заказ (доставлен)", status: "delivered", client_price: 1000, paid_amount: 1000 });
  o(A, { product_ru: "Отменённый заказ", status: "cancelled", client_price: 1000, paid_amount: 500 });
  o(A, { product_ru: "Сумка (прибыла)", status: "arrived", client_price: 1000, paid_amount: 1000, delivery_eta_from: "2026-11-20T00:00:00+06:00", delivery_eta_to: "2026-11-20T23:59:59+06:00" });
  o(A0, { product_ru: "Заказ после объединения", status: "purchasing", client_price: 800, paid_amount: 0 });   // CAB-7: card_ok=false (чужая карточка)
  const ob = o(B, { product_ru: "ЧУЖОЙ заказ тёзки Б", status: "purchasing", client_price: 900, paid_amount: 100 });
  o(C, { product_ru: "Единственный заказ", status: "new", client_price: 1200, paid_amount: 0 });
  // «слияние»: заказ A0 переехал к A (карточка A не «карточка этого заказа»)
  db.orders.filter((x) => x.client_id === A0.id).forEach((x) => { x.client_id = A.id; x.client_card_ok = false; });
  db.cabinets.push({ token: T.A, client_id: A.id }, { token: T.B, client_id: B.id }, { token: T.C, client_id: C.id });
  db.wallet = [
    { client_id: A.id, currency: "KGS", amount: 700, kind: "deposit", order_number: null, created_at: "2026-11-01T10:00:00Z" },
    { client_id: A.id, currency: "USD", amount: 50, kind: "deposit", order_number: null, created_at: "2026-11-02T10:00:00Z" },
    { client_id: null, currency: "KGS", amount: 99999, kind: "deposit", order_number: null, created_at: "2026-11-03T10:00:00Z" },   // спорная, ничья
    { client_id: B.id, currency: "KGS", amount: 12345, kind: "deposit", order_number: null, created_at: "2026-11-03T10:00:00Z" },
  ];
  db.delivery = {};   // файл 61: адрес заказа (id заказа → строка)
  const cab2 = db.orders.find((x) => x.order_number === "CAB-2");
  db.delivery[cab2.id] = { name: "Айбек Тестов", phone: "+996555111222", telegram: null, city: "Бишкек", address: "ул. Абая 10", pickup_point: null, state: "proposed", source: "cabinet" };
  db.tgOn = new Set([db.orders.find((x) => x.order_number === "CAB-1").id]);
  buildTrack(db, mkClient, o);
}
// Путь заказа (файл 64): клиент D, заказы на разных этапах. Ссылка заказа: ?order=OT(n), общая ссылка: ?c=T.D
// Заказы CAB-1…CAB-9 полей файла 64 не имеют — это «старые» заказы (этап из статуса).
T.D = "5".repeat(32);
function buildTrack(db, mkClient, o) {
  const D = mkClient("Дина Трекова", "+996555777888", { city: "Бишкек", address: "ул. Токтогула 5", has_card: true });
  const day = (n) => days(n).slice(0, 10);
  const at = (n, s = 0) => iso(new Date(Date.now() + n * 864e5 + s * 1000));
  const tk = (x) => o(D, { client_price: 4000, paid_amount: 0, client_card_ok: true, track_stage: null, shipped_at: null, transit_days_min: null, transit_days_max: null, ship_to: null, history: [], ...x });
  tk({ product_ru: "Кроссовки (в пути)", status: "in_transit", paid_amount: 4000, track_stage: "shipped", shipped_at: day(-8), transit_days_min: 10, transit_days_max: 20,
    ship_to: "Бишкек, Кыргызстан", tracking_number: "YT2611080001", client_comment: "Груз в машине, всё по плану",
    history: [
      { event_type: "status", status: "new", created_at: at(-20) }, { event_type: "payment", paid_total: 4000, created_at: at(-19) },
      { event_type: "status", status: "purchasing", created_at: at(-15) }, { event_type: "stage", status: "purchasing", stage: "bought", note: null, created_at: at(-13) },
      { event_type: "status", status: "china_warehouse", created_at: at(-11) },
      { event_type: "stage", status: "china_warehouse", stage: "packing", note: "Вес 2,4 кг, упаковали в коробку", created_at: at(-9) },
      { event_type: "status", status: "in_transit", created_at: at(-8) }, { event_type: "stage", status: "in_transit", stage: "shipped", note: "Груз в машине, всё по плану", created_at: at(-8, 2) },
    ] });                                                                                                         // CAB-10
  tk({ product_ru: "Платье (срок прошёл)", status: "in_transit", track_stage: "shipped", shipped_at: day(-25), transit_days_min: 10, transit_days_max: 18, ship_to: "Ош" });   // CAB-11
  tk({ product_ru: "Сумка (выкуплена)", status: "purchasing", track_stage: "bought" });                                    // CAB-12
  tk({ product_ru: "Куртка (готовим к отправке)", status: "china_warehouse", track_stage: "packing" });                     // CAB-13
  tk({ product_ru: "Часы (прибыли)", status: "arrived", track_stage: null });                                               // CAB-14
  tk({ product_ru: "Плед (по городу)", status: "arrived", track_stage: "local" });                                          // CAB-15
  tk({ product_ru: "Лампа (готова к выдаче)", status: "arrived", track_stage: "ready" });                                   // CAB-16
  tk({ product_ru: "Чайник (получен)", status: "delivered", track_stage: "received", paid_amount: 4000 });                  // CAB-17
  tk({ product_ru: "Рюкзак (заявка)", status: "new" });                                                                     // CAB-18
  tk({ product_ru: "Шарф (этап не подходит к статусу)", status: "arrived", track_stage: "buying" });                        // CAB-19 → «Прибыл в страну назначения»
  tk({ product_ru: "Зонт (в пути без даты)", status: "in_transit", history: [{ event_type: "status", status: "in_transit", created_at: at(-3) }] });   // CAB-20: дата из истории
  db.cabinets.push({ token: T.D, client_id: D.id });
}
// Витрина для главной страницы (scripts/landing_shots.mjs): правдоподобный кабинет байера за год — клиенты, товары, деньги.
// Всё выдумано и одинаково при каждом запуске. Заказ для страницы клиента: ?scn=demo&order=DEMO_TOKEN.
export const DEMO_TOKEN = "d".repeat(32);
function buildDemo(db, ws, mkClient, mkOrder) {
  ws.name = "Silk Road Cargo"; ws.order_prefix = "SR"; ws.client_contact_phone = "+996555123456"; ws.client_contact_tg = "silkroad_cargo";
  db.cabinets = []; db.wallet = []; db.delivery = {}; db.tgOn = new Set();
  db.profiles[0].full_name = "Айбек Касымов";
  const names = ["Айгерим Сапарова", "Бакыт Токтогулов", "Нурлан Асанов", "Элина Кадырова", "Тимур Жумабаев", "Мээрим Осмонова",
    "Азамат Беков", "Жылдыз Маматова", "Улан Исаков", "Динара Абдыкадырова", "Эрлан Сыдыков", "Асель Нурбекова"];
  const cities = ["Бишкек", "Бишкек", "Ош", "Бишкек", "Каракол", "Бишкек"];
  const people = names.map((n, i) => mkClient(n, "+99655" + String(5100000 + i * 7311).slice(0, 7), { city: cities[i % cities.length], address: "ул. Киевская " + (10 + i), has_card: true }));
  // товар, цена за штуку в юанях, сколько штук, вес кг, наценка
  const goods = [["Кроссовки беговые", 118, 40, 38, 1.32], ["Детские пуховики", 145, 25, 30, 1.3], ["Чехлы для телефонов", 6.5, 300, 9, 1.6],
    ["Женские сумки", 86, 30, 21, 1.38], ["Беспроводные наушники", 52, 60, 7, 1.42], ["Постельное бельё", 98, 24, 36, 1.3],
    ["Конструкторы для детей", 41, 80, 44, 1.35], ["Зимние ботинки", 132, 36, 48, 1.3], ["Термосы 0,5 л", 23, 120, 42, 1.45],
    ["LED-лампы", 9.8, 400, 26, 1.5], ["Школьные рюкзаки", 58, 45, 27, 1.36], ["Спортивные костюмы", 89, 40, 34, 1.33],
    ["Кухонные наборы", 74, 30, 52, 1.34], ["Солнцезащитные очки", 14, 150, 8, 1.7], ["Пледы флисовые", 39, 60, 45, 1.4]];
  const RATE = 12.4, USD = 87.5, TARIFF = 3.2;
  const day = (n) => new Date(Date.now() - n * 864e5);
  // активные заказы: последние две недели, все этапы
  const active = [["new", 0, 0], ["new", 1, 0], ["awaiting_payment", 2, 0], ["awaiting_payment", 3, 0.5], ["purchasing", 4, 1], ["purchasing", 5, 1],
    ["china_warehouse", 6, 1], ["china_warehouse", 8, 1], ["in_transit", 9, 1], ["in_transit", 11, 0.6], ["arrived", 13, 1], ["arrived", 14, 0.7]];
  let n = 0, featured = null;
  const make = (status, ago, paidPart, k) => {
    const [title, unit, qty, kg, markup] = goods[k % goods.length];
    const q = Math.round(qty * (0.8 + ((k * 37) % 9) / 20));
    const cost = q * unit * RATE + kg * TARIFF * USD;
    const price = Math.round((cost * markup) / 100) * 100;
    const d = day(ago);
    n++;
    const o = mkOrder({ client_id: people[k % people.length].id, client_name: people[k % people.length].name, client_phone: people[k % people.length].phone, order_number: "SR-" + (1000 + n), status, product_ru: title + ", " + q + " шт",
      unit_price_cny: unit, quantity: q, exchange_rate: RATE, weight_kg: ["new", "awaiting_payment", "purchasing"].includes(status) ? 0 : kg, delivery_cost: kg * TARIFF, delivery_rate: USD,
      client_currency: "KGS", client_price: price, paid_amount: Math.round(price * paidPart / 100) * 100, tracking_number: ["in_transit", "arrived", "delivered"].includes(status) ? "YT26" + String(110000 + n * 731) : null,
      order_date: iso(d).slice(0, 10), created_at: iso(d), supplier: "1688" });
    return o;
  };
  // история за 12 месяцев: выданные заказы (растущий бизнес: к концу года заказов больше)
  for (let m = 11; m >= 0; m--) {
    const cnt = 3 + Math.round((11 - m) * 0.6);
    for (let i = 0; i < cnt; i++) make(i === cnt - 1 && m % 4 === 2 ? "cancelled" : "delivered", 16 + m * 30 + i * 4, i === 0 && m < 2 ? 0.5 : 1, m * 7 + i * 3);
  }
  active.slice().reverse().forEach(([st, ago, paid], i) => { const o = make(st, ago, paid, i * 5 + 2); if (st === "in_transit" && !featured) featured = o; });
  // заказ для страницы клиента: кроссовки в пути, путь заказа заполнен
  const at = (k) => iso(day(k));
  Object.assign(featured, { product_ru: "Кроссовки беговые, 40 шт", public_token: DEMO_TOKEN, track_stage: "shipped", shipped_at: at(6).slice(0, 10), transit_days_min: 10, transit_days_max: 14,
    ship_to: "Бишкек, Кыргызстан", client_comment: "Груз в машине, всё по плану", client_card_ok: true,
    history: [{ event_type: "status", status: "new", created_at: at(16) }, { event_type: "payment", paid_total: featured.paid_amount, created_at: at(15) },
      { event_type: "status", status: "purchasing", created_at: at(14) }, { event_type: "stage", status: "purchasing", stage: "bought", note: null, created_at: at(12) },
      { event_type: "status", status: "china_warehouse", created_at: at(9) }, { event_type: "stage", status: "china_warehouse", stage: "packing", note: "Вес 38 кг, 2 коробки", created_at: at(8) },
      { event_type: "status", status: "in_transit", created_at: at(6) }, { event_type: "stage", status: "in_transit", stage: "shipped", note: "Груз в машине, всё по плану", created_at: at(6) }] });
  calc(featured);
  db.tgOn.add(featured.id);
}
function calc(r) {
  const cost = Number(r.quantity) * Number(r.unit_price_cny) * Number(r.exchange_rate) + Number(r.delivery_cost) * Number(r.delivery_rate);
  r.cost_som = cost; r.total_som = r.client_price == null ? cost : Number(r.client_price); r.balance_som = r.total_som - Number(r.paid_amount);
  r.profit_som = r.client_price == null ? null : Number(r.client_price) - cost; r.updated_at = iso(NOW());
  return r;
}

const DBS = new Map();
const get = (scn) => { if (!DBS.has(scn)) DBS.set(scn, build(scn)); return DBS.get(scn); };

// ---------- «РПЦ» ----------
const err = (message, code = "P0001") => ({ error: { message, code } });
const ok = (data) => ({ data, error: null });
const active = (o) => !["delivered", "cancelled"].includes(o.status);
function tasks(db) {
  const now = Date.now(), out = [];
  for (const o of db.orders.filter(active)) {
    const d = (x) => ({ id: `${o.id}:${x}`, order_id: o.id, order_number: o.order_number });
    if (o.payment_due_at && Date.parse(o.payment_due_at) < now && o.balance_som > 0 && o.client_price != null) out.push({ ...d("pay"), kind: "payment_overdue", details: { due_at: o.payment_due_at, balance: o.balance_som, currency: o.client_currency } });
    if (o.delivery_eta_to && Date.parse(o.delivery_eta_to) < now) out.push({ ...d("late"), kind: "delivery_overdue", details: { eta_from: o.delivery_eta_from, eta_to: o.delivery_eta_to } });
    else if (o.delivery_eta_to && Date.parse(o.delivery_eta_to) - now < 2 * 864e5) out.push({ ...d("soon"), kind: "delivery_soon", details: { eta_from: o.delivery_eta_from, eta_to: o.delivery_eta_to } });
    if (o.status === "awaiting_payment" && o.client_price == null) out.push({ ...d("m1"), kind: "missing_data", details: { missing: "no_price" } });
    if (o.status === "china_warehouse" && !(Number(o.weight_kg) > 0)) out.push({ ...d("m2"), kind: "missing_data", details: { missing: "no_weight" } });
    if (o.status === "in_transit" && !o.tracking_number) out.push({ ...d("m3"), kind: "missing_data", details: { missing: "no_tracking" } });
  }
  return out;
}
const dayOf = (v) => (v ? String(v).slice(0, 10) : null);
function contactOf(db) { const w = db.workspaces[0]; return !db.hideContact && (w.client_contact_phone || w.client_contact_tg) ? { phone: w.client_contact_phone || null, telegram: w.client_contact_tg || null } : null; }
// сервер с файлом 61: сумма и остаток — только при назначенной цене; srv56=1 воспроизводит старую базу (с подстановкой себестоимости)
function money(db, o) {
  if (db.srv56) return { total_som: o.total_som, paid_amount: o.paid_amount, balance_som: o.balance_som };
  const set = o.client_price != null;
  return { price_set: set, total_som: set ? o.total_som : null, paid_amount: o.paid_amount, balance_som: set ? o.balance_som : null };
}
const delOf = (db, o) => (db.delivery && db.delivery[o.id]) || null;
const delView = (d) => d && { name: d.name, phone: d.phone, telegram: d.telegram, city: d.city, address: d.address, pickup_point: d.pickup_point, state: d.state };
function putDelivery(db, o, a, source) {
  if (["delivered", "cancelled"].includes(o.status)) return err("order_locked");
  const d = delOf(db, o); if (d && d.state === "confirmed") return err("delivery_confirmed");
  db.delivery[o.id] = { name: a.p_name, phone: a.p_phone, telegram: a.p_telegram || null, city: a.p_city, address: a.p_address || null, pickup_point: a.p_pickup_point || null, state: "proposed", source };
  db.writes.push("delivery:" + o.order_number + ":" + source);
  return ok({ ...delView(db.delivery[o.id]) });
}
function cardOf(db, o, needOk) { const c = db.clients.find((x) => x.id === o.client_id); return c && c.city && (!needOk || o.client_card_ok) ? { name: c.name, phone: c.phone, telegram: c.telegram, city: c.city, address: c.address, pickup_point: c.pickup_point } : null; }
// только то, что видит клиент: никаких закупочных цен, прибыли, заметок, поставщика, чужих полей
function orderView(db, o, needOk, extra) {
  return { brand: { name: db.workspaces[0].name, logo: null, fx: null, white: db.scn === "demovip" }, contact: contactOf(db), order_number: o.order_number, order_date: o.order_date, product_ru: o.product_ru, product_zh: o.product_zh,
    quantity: o.quantity, weight_kg: o.weight_kg, status: o.status, client_currency: o.client_currency, ...money(db, o),
    delivery_info: o.delivery_info, client_comment: o.client_comment, tracking_number: o.tracking_number, delivery_eta_from: dayOf(o.delivery_eta_from), delivery_eta_to: dayOf(o.delivery_eta_to),
    updated_at: o.updated_at, status_history: o.history || [], photos: [], ...(db.srv56 ? {} : { delivery: delView(delOf(db, o)) }), client: cardOf(db, o, needOk),
    // файл 64: только публичные поля пути заказа (у «старых» заказов стенда их нет — как в базе без файла 64)
    ...("track_stage" in o ? { track_stage: o.track_stage, shipped_at: dayOf(o.shipped_at), transit_days_min: o.transit_days_min, transit_days_max: o.transit_days_max, ship_to: o.ship_to } : {}),
    ...extra };
}
const GUEST_FX = "e".repeat(32);
const FX_NEW = "11111111-2222-4333-8444-555555555555", FX_TALK = "11111111-2222-4333-8444-555555555556";
function fxReq(db, id) {
  if (id !== FX_NEW && id !== FX_TALK) return null;
  db.fxReqs = db.fxReqs || {}; db.fxSeq = db.fxSeq || 100;
  if (!db.fxReqs[id]) {
    const at = (m) => iso(new Date(NOW().getTime() - m * 60000)), talk = id === FX_TALK;
    const view = { status: talk ? "confirmed" : "paid", cny: 1000, som: 12620, rate: 12.62, created_at: at(40), paid_at: at(38), status_at: at(talk ? 20 : 38),
      eta_until: talk ? iso(new Date(NOW().getTime() + 25 * 60000)) : null, buyer_note: null, has_proof: true, note: null, eta: 30, can_upload: false,
      brand: { name: "ULA Factory", logo: null }, sent_at: null, sent_proof: null, close_at: null, received_at: null, rating: null,
      dispute: null, dispute_by: null, dispute_result: null, dispute_note: null, can_dispute: false, dispute_from: at(-80),
      // файл 78: в переписке клиент уже указал Alipay, у новой заявки реквизитов нет
      recv_method: talk ? "alipay" : null, recv_account: null, recv_name: null, has_recv_qr: talk, recv_edit: true };
    const events = talk ? [
      { id: 11, kind: "msg", author: "client", body: "Здравствуйте! Я оплатил 12 620 сом, проверьте, пожалуйста", file: null, photo: false, at: at(30) },
      { id: 12, kind: "msg", author: "client", body: null, file: null, photo: true, at: at(29) },
      { id: 13, kind: "msg", author: "buyer", body: "Здравствуйте! Оплату получили, спасибо. Юани отправим в течение 30 минут на ваш Alipay.", file: null, photo: false, at: at(20) },
    ] : [];
    db.fxReqs[id] = { view, events, buyer_seen: talk ? 12 : 0 };
  }
  return db.fxReqs[id];
}
function clientRpc(db, name, a) {
  if (name === "push_public_key") return ok("BPz0");
  { const r = cargoRpc(db, name, a); if (r) return r; }
  { const r = clientChatRpc(db, name, a); if (r) return r; }
  const cab = (tok) => (typeof tok === "string" && /^[a-f0-9]{32}$/.test(tok) ? (db.cabinets || []).find((x) => x.token === tok) : null);
  switch (name) {
    // ссылка обмена ULA для гостей с главной (scn=guestfx, config.js → EXCHANGE_LINK)
    case "get_shop": {
      if (a.p_token !== GUEST_FX) return ok(null);
      const d = NOW(); d.setHours(9, 30, 0, 0);
      return ok({ name: "ULA Factory", logo: null, products: [],
        fx: { tiers: [{ from: 1000, rate: 12.62 }, { from: 10000, rate: 12.55 }, { from: 50000, rate: 12.48 }], note: "Mbank 0555 000 000 · ULA", eta: 30, updated_at: iso(d) } });
    }
    case "submit_exchange": {
      if (a.p_token !== GUEST_FX) return err("link_not_found", "P0002");
      const cny = Number(a.p_cny), rate = cny >= 50000 ? 12.48 : cny >= 10000 ? 12.55 : cny >= 1000 ? 12.62 : 0;
      if (!rate) return err("below_min", "22023");
      (db.writes = db.writes || []).push("exchange:" + cny + (a.p_recv_method ? ":" + a.p_recv_method + ":" + (a.p_recv_account || "") : ""));
      return ok({ ok: true, id: "11111111-2222-4333-8444-555555555555", cny, som: Math.round(cny * rate * 100) / 100, rate, note: "Mbank 0555 000 000 · ULA" });
    }
    case "fx_attach_proof": (db.writes = db.writes || []).push("exchange_proof"); return ok(true);
    case "fx_set_recv": {
      const r = fxReq(db, a.p_id); if (!r) return err("request_not_found", "P0002");
      if (!["alipay", "wechat", "bank"].includes(a.p_method)) return err("invalid_recv_method", "22023");
      const qr = a.p_qr ? true : a.p_drop_qr ? false : r.view.has_recv_qr;
      if (!a.p_account && !qr) return err("recv_empty", "22023");
      Object.assign(r.view, { recv_method: a.p_method, recv_account: a.p_account || null, recv_name: a.p_name || null, has_recv_qr: qr });
      (db.writes = db.writes || []).push("fx_recv:" + a.p_method + ":" + (a.p_account || "") + (qr ? ":qr" : ""));
      return ok({ ok: true });
    }
    // страница заявки клиента с чатом (файл 76): …555 — новая заявка без сообщений, …556 — идёт переписка
    case "get_exchange_status": {
      const r = fxReq(db, a.p_id); if (!r) return ok(null);
      return ok({ ...r.view, buyer_seen: r.buyer_seen, chat_open: true, events: r.events });
    }
    case "fx_chat_post": {
      const r = fxReq(db, a.p_id); if (!r) return err("request_not_found", "P0002");
      const body = a.p_body == null ? null : String(a.p_body).trim();
      if (!body && !a.p_file) return err("empty", "22023");
      if (body === "!fast") return err("too_fast", "P0001");
      const id = ++db.fxSeq;
      r.events.push({ id, kind: "msg", author: "client", body: body || null, file: null, photo: !!a.p_file, at: iso(NOW()) });
      (db.writes = db.writes || []).push("fx_chat:" + (body || "photo"));
      return ok(id);
    }
    case "fx_chat_seen": { const r = fxReq(db, a.p_id); return ok(r ? r.events.reduce((m, e) => Math.max(m, e.id), 0) : null); }
    case "get_client_cabinet": {
      const k = cab(a.p_token); if (!k) return ok(null);
      const mine = db.orders.filter((o) => o.client_id === k.client_id), cl = db.clients.find((c) => c.id === k.client_id);
      const debt = {}; mine.filter((o) => o.status !== "cancelled" && (db.srv56 || o.client_price != null) && o.balance_som > 0).forEach((o) => { debt[o.client_currency] = (debt[o.client_currency] || 0) + o.balance_som; });
      const wal = {}; db.wallet.filter((w) => w.client_id === k.client_id).forEach((w) => { wal[w.currency] = (wal[w.currency] || 0) + w.amount; });
      return ok({ brand: { name: db.workspaces[0].name, logo: null, fx: null }, contact: contactOf(db), name: cl.name, card: !!cl.city,
        orders: mine.map((o) => ({ order_number: o.order_number, order_date: o.order_date, product_ru: o.product_ru, quantity: o.quantity, status: o.status, tracking_number: o.tracking_number, client_currency: o.client_currency,
          ...money(db, o), ...(db.srv56 ? {} : { delivery_state: (delOf(db, o) || {}).state || null }), delivery_eta_from: dayOf(o.delivery_eta_from), delivery_eta_to: dayOf(o.delivery_eta_to), tg_on: db.tgOn.has(o.id), photo: null })),
        debt: Object.entries(debt).map(([currency, amount]) => ({ currency, amount })), wallet: Object.entries(wal).filter(([, v]) => v !== 0).map(([currency, amount]) => ({ currency, amount })),
        wallet_ops: db.wallet.filter((w) => w.client_id === k.client_id).map((w) => ({ kind: w.kind, amount: w.amount, currency: w.currency, order_number: w.order_number, created_at: w.created_at })) });
    }
    case "get_cabinet_order": {
      const k = cab(a.p_token); if (!k) return ok(null);
      const o = db.orders.find((x) => x.client_id === k.client_id && x.order_number === a.p_order_number); if (!o) return ok(null);
      return ok(orderView(db, o, false, { tg_on: db.tgOn.has(o.id) }));
    }
    case "get_client_order": {
      const o = typeof a.p_token === "string" ? db.orders.find((x) => x.public_token === a.p_token) : null; if (!o) return ok(null);
      return ok(orderView(db, o, true, {}));
    }
    case "save_client_info": {   // файл 61: предложение в этот заказ; srv56 — модель файла 56 (карточка/перепривязка)
      const o = db.orders.find((x) => x.public_token === a.p_token); if (!o) return err("order_not_found", "P0002");
      if (!db.srv56) return putDelivery(db, o, a, "order_link");
      if (["delivered", "cancelled"].includes(o.status)) return err("order_locked");
      const c = db.clients.find((x) => x.id === o.client_id);
      if (c && o.client_card_ok) Object.assign(c, { name: a.p_name, phone: a.p_phone, city: a.p_city, address: a.p_address, pickup_point: a.p_pickup_point, has_card: true });
      else { const n = db.mkClient(a.p_name, a.p_phone, { city: a.p_city, address: a.p_address, pickup_point: a.p_pickup_point, has_card: true }); o.client_id = n.id; o.client_card_ok = true; }
      db.writes.push("save_client_info:" + o.order_number);
      return ok({ name: a.p_name, phone: a.p_phone, telegram: a.p_telegram, city: a.p_city, address: a.p_address, pickup_point: a.p_pickup_point });
    }
    case "save_cabinet_client_info": {   // модель файла 60: только пустая карточка своего клиента
      const k = cab(a.p_token); if (!k) return err("order_not_found", "P0002");
      const o = db.orders.find((x) => x.client_id === k.client_id && x.order_number === a.p_order_number); if (!o) return err("order_not_found", "P0002");
      if (!db.srv56) return putDelivery(db, o, a, "cabinet");
      if (["delivered", "cancelled"].includes(o.status)) return err("order_locked");
      const c = db.clients.find((x) => x.id === k.client_id); if (c.city) return err("card_exists");
      Object.assign(c, { name: a.p_name, phone: a.p_phone, telegram: a.p_telegram, city: a.p_city, address: a.p_address, pickup_point: a.p_pickup_point, has_card: true });
      db.writes.push("save_cabinet_client_info:" + o.order_number);
      return ok({ name: a.p_name, phone: a.p_phone, telegram: a.p_telegram, city: a.p_city, address: a.p_address, pickup_point: a.p_pickup_point });
    }
  }
  return null;
}
// файл 75: курс ULA для главной (гостю — только цифры курса, без заметки с реквизитами). Сценарий nofx — гость, курса нет.
// карточка карго у администратора (файл 101)
function cargoCard(db, id) {
  const x = db.adminCargos.find((k) => k.id === id), big = id === "kg1", none = id === "kg4", mon = (n) => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - n * 7); return d.toLocaleDateString("sv"); };
  return { id, code: "OSH2026", tariff: none ? 0 : 280, currency: "KGS", free_days: 7, cn_address: !none, buyers: big ? 5 : 0, hub_name: big ? "Гуанчжоу Склад" : null, hub_ok: big, served: id === "kg2" ? 3 : 0,
    points: x.cities.map((c, i) => ({ name: c + (i ? "" : ", центр"), city: c, address: i ? null : "ул. Масалиева, 42", phone: null, arrived: i ? 15 : x.arrived - (x.cities.length > 1 ? 15 : 0) })),
    staff: big ? [{ name: "Гульзат", seen: new Date().toISOString() }, { name: "Эрлан", seen: null }] : [],
    weeks: [7, 6, 5, 4, 3, 2, 1, 0].map((n, i) => ({ d: mon(n), arrived: none ? 0 : [22, 35, 41, 38, 60, 72, 81, 33][i], issued: none ? 0 : [18, 30, 44, 31, 52, 70, 76, 20][i] })),
    money: none ? { n: 0, weight: 0, due: 0, paid: 0 } : { n: 118, weight: 640.5, due: 179340, paid: 164200 }, buyer_ws: big ? "ws-b1" : null, note: big ? { note: "Просит второй сканер", tags: [], updated_at: new Date().toISOString() } : null };
}

function publicFx(db) {
  if (db.scn === "nofx") return null;
  const day = (k, h) => { const d = NOW(); d.setDate(d.getDate() - k); d.setHours(h, 30, 0, 0); return iso(d); };
  const hist = [[34, 12.74], [26, 12.70], [21, 12.66], [15, 12.71], [11, 12.68], [6, 12.64], [3, 12.69], [0, 12.62]].map(([k, r]) => ({ at: day(k, 9), r }));
  return { tiers: [{ from: 1000, rate: 12.62 }, { from: 10000, rate: 12.55 }, { from: 50000, rate: 12.48 }], eta: 120, updated_at: day(0, 9), hist };
}
function rpc(db, name, a) {
  if (name === "cargo_list") return ok([{ code: "OSH724", name: "Ош Экспресс Карго", country: "KG", points: [{ id: "pt1", city: "Ош", name: "Масалиева", address: "пр. Масалиева, 42" }, { id: "pt2", city: "Джалал-Абад", name: "Ленина", address: "ул. Ленина, 7" }] },
    ...[["Бишкек", "Дордой Карго", "KG"], ["Алматы", "Алатау Логистик", "KZ"], ["Астана", "Есиль Карго", "KZ"], ["Нарын", "Ала-Тоо", "KG"], ["Каракол", "Жол Карго", "KG"], ["Ташкент", "Чорсу Карго", "UZ"], ["Москва", "Люблино Карго", "RU"]].map(([city, n, country], i) => ({ code: "TST" + (100 + i), name: n, country, points: [{ id: "x" + i, city, name: "Центр", address: null }] }))]);
  if (name === "cargo_join_me") { if (!a.p_phone) return err("bad_phone"); if (/999$/.test(a.p_phone)) return err("exists"); return ok({ token: CARGO_TOKEN }); }   // файл 107
  { const r = cargoRpc(db, name, a); if (r) return r; }   // файл 95: сценарии cargo, cargonew
  if (name === "push_public_key") return ok("BPz0");
  if (name === "public_fx") return ok(publicFx(db));
  // файл 96: аккаунт клиента. client — с посылками, clientnew — только что зарегистрировался
  if (db.clientAcc === undefined) db.clientAcc = db.scn === "client" ? { name: "Айгуль Асанова", phone: "+996555000111", links: [{ k: "k", t: CARGO_TOKEN, name: "Ош Экспресс Карго" }] } : db.scn === "clientnew" ? { name: "Айгуль Асанова", phone: null, links: [] } : null;
  if (name === "__signup") { db.clientAcc = a.account_type === "client" ? { name: a.full_name, phone: a.phone, links: [] } : null; return ok(null); }
  if (name === "client_me") return ok(db.clientAcc);
  if (name === "client_open") return db.orders.length > 3 ? err("has_own_data", "P0001") : ok(db.clientAcc = { name: "Тест", phone: null, links: [] });
  if (name === "client_to_work") { db.clientAcc = null; return ok(null); }
  if (name === "client_links_add") { a.p_links.forEach((x) => { if (!db.clientAcc.links.some((y) => y.k === x.k && y.t === x.t)) db.clientAcc.links.unshift(x); }); return ok(db.clientAcc.links); }
  if (name === "client_link_remove") { db.clientAcc.links = db.clientAcc.links.filter((x) => x.k !== a.p_kind || x.t !== a.p_token); return ok(null); }
  if (name === "admin_clients") return ok({ n: 128, week: 17, hide: [], rows: [["Айгуль Асанова", "+996555000111", 1, 2], ["Нурлан", null, 2, 0], ["Мээрим Жолдошева", "+996700222333", 5, 1]].map((x) => ({ name: x[0], phone: x[1], at: days(-x[2]), links: x[3] })) });
  // файл 94: гостевой кабинет (сценарий anon; после «Попробовать без регистрации» на loggedout — тоже гость)
  if (name === "guest_status") return ok(db.scn === "anon" || db.scn === "loggedout"
    ? { guest: true, orders: db.orders.filter((o) => o.workspace_id === "ws1").length, limit: 5, delete_at: iso(new Date(NOW().getTime() + 29 * 86400000)) }
    : { guest: false });
  if (name === "guest_touch") return ok(null);
  if (/^chat_/.test(name)) { const r = chatRpc(db, name, a); if (r) return r; }
  // файл 87: тарифы. planwarn — 27 из 30, planfull — 30 из 30, planpro — Pro, осталось 3 дня; admin — блок в карточке байера
  if ((name === "my_plan" || name === "admin_set_plan") && (/^plan/.test(db.scn || "") || db.adminWs)) {
    const plans = [{ code: "free", price: 0, orders_month: 30, members: 0, whatsapp: false },
      { code: "pro", price: 1490, price_year: 13490, orders_month: null, members: 1, whatsapp: true }, { code: "vip", price: 3990, price_year: 35900, orders_month: null, members: null, whatsapp: true }];
    if (!db.planState) db.planState = db.scn === "planpro" ? { plan: "pro", until: iso(new Date(NOW().getTime() + 3 * 86400000)) } : { plan: "free", until: null };
    if (name === "admin_set_plan") db.planState = { plan: a.p_plan, until: a.p_plan === "free" || !a.p_until ? null : a.p_until + "T18:00:00Z" };
    const st = db.planState, p = plans.find((x) => x.code === st.plan);
    return ok({ plan: st.plan, set_plan: st.plan, until: st.until, expired: false, used: db.scn === "planfull" ? 30 : 27,
      limit: p.orders_month, members: 0, members_limit: p.members, whatsapp: p.whatsapp, plans });
  }
  // файл 76: чат заявки у обменника
  if (db.exchange_events && (name === "fx_chat_post" || name === "fx_chat_seen" || name === "fx_chat_unread")) {
    const ev = db.exchange_events, maxOf = (id) => ev.filter((e) => e.request_id === id).reduce((m, e) => Math.max(m, e.id), 0);
    if (name === "fx_chat_unread") return ok(db.exchange_requests.reduce((n, r) => n + ev.filter((e) => e.request_id === r.id && e.author !== "buyer" && e.id > (r.chat_buyer_seen || 0)).length, 0));
    const r = db.exchange_requests.find((x) => x.id === a.p_id); if (!r) return err("request_not_found", "P0002");
    if (name === "fx_chat_seen") { r.chat_buyer_seen = maxOf(r.id); return ok(r.chat_buyer_seen); }
    const body = a.p_body == null ? null : String(a.p_body).trim();
    if (!body && !a.p_file) return err("empty", "22023");
    const id = ev.reduce((m, e) => Math.max(m, e.id), 0) + 1;
    ev.push({ id, request_id: r.id, kind: "msg", author: "buyer", body, file_path: a.p_file || null, file_pub: !!a.p_file, created_at: iso(NOW()) });
    r.chat_buyer_seen = id; db.writes.push("fx_chat_buyer:" + (body || "photo"));
    return ok(id);
  }
  if (name === "fx_autoclose_ws") return ok(0);
  if (name === "my_focus_add") {   // файл 72: минуты к дню и к задаче
    const m = Number(a.p_minutes); if (!(m >= 1 && m <= 240)) return err("bad_minutes", "22023");
    let d = db.my_focus_days.find((x) => x.day === a.p_day); if (!d) { d = { day: a.p_day, minutes: 0 }; db.my_focus_days.push(d); }
    d.minutes = Math.min(1440, d.minutes + m);
    const t = a.p_task ? db.my_tasks.find((x) => x.id === a.p_task) : null; if (t) t.focus_min = (t.focus_min || 0) + m;
    return ok({ day_minutes: d.minutes, task_minutes: t ? t.focus_min : null });
  }
  if (db.scn === "wa" && name === "is_owner") return ok(true);
  if (db.scn === "wa" && name === "wa_send") { db.wa_messages.push({ id: "wm-new" + db.wa_messages.length, thread_id: a.p_thread, workspace_id: "ws1", direction: "out", kind: "text", body: a.p_body, state: "queued", attempts: 0, created_at: new Date().toISOString() }); return ok(true); }
  if (db.scn === "wa" && name === "wa_thread_action") { const th = db.wa_threads.find((x) => x.id === a.p_thread); if (th && a.p_action === "read") th.unread = 0; if (th && a.p_action === "take") th.mode = "human"; if (th && a.p_action === "bot") th.mode = "bot"; if (th && a.p_action === "close") th.mode = "closed"; return ok(true); }
  if (db.scn === "wa" && /^wa_(retry|publish_quote|settings_save)$/.test(name)) return ok(true);
  if (db.scn === "wa" && name === "wa_settings_owner") return ok({ workspace_id: a.p_workspace, enabled: true, bot_enabled: true, connection_ok: true, last_heartbeat: new Date().toISOString(), client_numbers: [], excluded_numbers: [] });
  // напоминание о долге через бота (файл 89): на Pro — в «очередь», на бесплатном — plan_whatsapp
  if (name === "wa_reminders") return ok(db.waRem || []);
  if (name === "wa_remind") {
    if (db.planState && db.planState.plan === "free") return err("plan_whatsapp", "P0001");
    db.waRem = db.waRem || [];
    const ph = String(a.p_phone || "").replace(/\D/g, "");
    if (db.waRem.some((r) => r.phone === ph)) return err("already_reminded", "P0001");
    db.waRem.push({ phone: ph, last_at: new Date().toISOString() }); (db.writes = db.writes || []).push("wa_remind:" + ph);
    return ok("m-" + ph);
  }
  if (name === "is_admin") return ok(db.scn === "fmadmin" || db.scn === "fmfull" || db.scn === "admin");
  // поддержка у админа: обращения и тарифы (файл 89 — VIP первыми)
  if (db.scn === "admin" && name === "admin_support_threads") {
    const at = (h) => new Date(Date.now() - h * 3600000).toISOString();
    return ok([
      { user_id: "su1", full_name: "Азамат (бесплатный)", phone: "+996700000001", email: "a@x", ws_name: "Азамат Карго", last_body: "Как добавить заказ?", last_from_admin: false, last_at: at(0.2), unread: 1 },
      { user_id: "su2", full_name: "Бакыт (VIP)", phone: "+996700000002", email: "b@x", ws_name: "Бакыт Трейд", last_body: "Срочно: не работает WhatsApp", last_from_admin: false, last_at: at(2), unread: 2 },
      { user_id: "su3", full_name: "Чолпон (Pro)", phone: "+996700000003", email: "c@x", ws_name: "Чолпон Китай", last_body: "Спасибо!", last_from_admin: true, last_at: at(5), unread: 0 },
    ]);
  }
  // администратор: непрочитанное в поддержке, проверка обменников, споры, аналитика кабинета (файлы 30, 31, 51)
  if (db.scn === "admin" && name === "support_unread") return ok(3);
  if (db.scn === "admin" && name === "admin_kyc_list") return ok([
    { user_id: "u-b2", workspace_id: "ws-b2", ws_name: "Бермет Опт", full_name: "Бермет Асанова", doc_number: "ID1234567", front_path: null, back_path: null, selfie_path: null,
      email: "bermet@test", phone: "+996700222333", status: "pending", reason: null, submitted_at: days(0), reviewed_at: null },
    { user_id: "u-b3", workspace_id: "ws-b3", ws_name: "Канат Логистик", full_name: "Канат Ермеков", doc_number: "N7654321", email: "kanat@test", phone: "+77011234567",
      status: "approved", reason: null, submitted_at: days(-20), reviewed_at: days(-19) },
  ]);
  if (db.scn === "admin" && name === "admin_fx_disputes") return ok([
    { id: "d-1", ws_name: "Азамат Карго", ws_id: "ws-b1", buyer_name: "Азамат", buyer_phone: "+996555123456", buyer_kyc: "approved",
      client_name: "Эрмек", client_phone: "+996777000111", client_flag: null, cny: 5000, som: 63000, rate: 12.6, status: "paid",
      created_at: days(-2), paid_at: days(-2), sent_at: null, eta_until: days(-1), proof_path: null, sent_proof: null, buyer_note: null,
      dispute: "open", dispute_by: "client", dispute_at: days(-1), dispute_result: null, dispute_note: "Оплатил, юани не пришли", resolved_at: null,
      strikes: 1, blacklisted: false, events: [] },
  ]);
  if (db.scn === "admin" && name === "admin_business_overview") return ok({ workspace_name: "Тест-карго", from: a.p_from, to: a.p_to, active: 9, completed: 3,
    currencies: [{ code: "KGS", orders_count: 12, missing_price: 0, missing_cost: 2, expenses_count: 0, order_value: "11790.00", average_value: "982.50",
      order_profit: null, average_profit: null, expenses: null }, { code: "USD", orders_count: 2, missing_price: 0, missing_cost: 0, expenses_count: 1,
      order_value: "640.00", average_value: "320.00", order_profit: "96.00", average_profit: "48.00", expenses: "20.00" }] });
  if (db.scn === "admin" && name === "admin_support_plans") return ok([{ user_id: "su1", plan: "free" }, { user_id: "su2", plan: "vip" }, { user_id: "su3", plan: "pro" }]);
  if (db.adminWs) {   // сценарий admin (файл 86)
    const tagsOf = (u) => (db.adminNotes[u] || { tags: [] }).tags;
    const aud = (tag) => db.adminWs.filter((w) => w.owner_active && (!tag || tagsOf(w.owner_id).includes(tag)));
    if (name === "admin_list_workspaces") return ok(db.adminWs.map(({ _o, ...w }) => w));
    if (name === "admin_cargos_list") return ok(db.adminCargos.map((x) => ({ ...x, main: !!x.main })));
    if (name === "admin_main_hub") { db.adminCargos.forEach((x) => { x.main = x.id === a.p_ws && a.p_on; if (x.main) x.hub = true; }); return ok(a.p_on ? 2 : 0); }   // файл 109
    if (name === "admin_cargo_card") return ok(cargoCard(db, a.p_ws));
    if (name === "admin_buyers_overview") return ok(db.adminWs.map((w) => ({ ws_id: w.id, health: w._o.health, reasons: w._o.reasons, last_seen: w._o.last_seen, tags: tagsOf(w.owner_id) })));
    if (name === "admin_buyer_tags") return ok([...new Set(Object.values(db.adminNotes).flatMap((n) => n.tags))].sort());
    if (name === "admin_buyer_card") {
      const w = db.adminWs.find((x) => x.id === a.p_ws); if (!w) return err("not_found", "P0002");
      const red = w._o.health === "red";
      return ok({ ws: { id: w.id, name: w.name, country: w.country, created_at: w.created_at },
        owner: { id: w.owner_id, name: w.owner_name, email: w.owner_email, phone: w.owner_phone, avatar_path: null, active: w.owner_active, role: "buyer", registered: w.created_at, seen: w._o.last_seen },
        health: { health: w._o.health, reasons: w._o.reasons, last_seen: red ? days(-3) : w._o.last_seen, days_away: 16, orders_total: w.orders_count, orders_30: red ? 4 : 18, orders_prev_30: red ? 12 : 15, overdue: red ? 6 : 0, errors_30: 0 },
        orders: { total: w.orders_count, last_at: days(red ? -9 : -1), active: red ? 23 : 11, awaiting_payment: red ? 7 : 2, delivered: 150, cancelled: 4, no_price: red ? 3 : 0, by_status: {} },
        months: [5, 4, 3, 2, 1, 0].map((k) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - k); return { m: d.toISOString().slice(0, 7), n: red ? [22, 25, 19, 14, 9, 4][5 - k] : [12, 14, 15, 13, 15, 18][5 - k] }; }),
        tasks: red ? { payment_overdue: 4, delivery_overdue: 2, delivery_soon: 3 } : {},
        clients: w.clients_count, team: red ? 2 : 0, fx_30: red ? 5 : 0,
        support: { last_at: days(-5), last_from_admin: false, unread: red ? 2 : 0 },
        errors: red ? [{ message: "TypeError: Cannot read properties of null (reading 'value')", hits: 3, last_seen: days(-4) }] : [],
        note: db.adminNotes[w.owner_id] || { note: "", tags: [], updated_at: null } });
    }
    if (name === "admin_set_user_active") {
      const k = db.adminCargos.find((x) => x.owner.id === a.p_user);
      if (k) { k.owner.active = a.p_active; k.state = a.p_active ? "work" : "blocked"; return ok(null); }
      const w = db.adminWs.find((x) => x.owner_id === a.p_user); if (!w) return err("not_found", "P0002");
      w.owner_active = !!a.p_active; w._o.health = w.owner_active ? (w._o.was || "green") : (w._o.was = w._o.health, "blocked");
      db.writes.push("user_active:" + a.p_user + ":" + w.owner_active); return ok(null);
    }
    if (name === "admin_buyer_note_save") {
      const n = { note: String(a.p_note || "").slice(0, 2000), tags: (a.p_tags || []).slice(0, 8), updated_at: iso(NOW()) };
      db.adminNotes[a.p_user] = n; db.writes.push("buyer_note:" + a.p_user + ":" + n.tags.join("|")); return ok(n);
    }
    if (name === "admin_post_news") {
      const id = db.platform_news.reduce((m, n) => Math.max(m, n.id), 0) + 1;
      db.platform_news.unshift({ id, body: a.p_body, created_at: iso(NOW()), audience_tag: a.p_tag || null, important: !!a.p_important }); db.newsReads[id] = [];
      db.writes.push("news:" + (a.p_tag || "*") + ":" + !!a.p_important); return ok(id);
    }
    if (name === "admin_news_stats") return ok(db.platform_news.map((n) => ({ news_id: n.id, audience: aud(n.audience_tag).length, reads: aud(n.audience_tag).filter((w) => (db.newsReads[n.id] || []).includes(w.owner_id)).length })));
    if (name === "admin_news_readers") {
      const n = db.platform_news.find((x) => x.id === a.p_id); if (!n) return err("not_found", "P0002");
      return ok(aud(n.audience_tag).map((w) => ({ ws_id: w.id, ws_name: w.name, owner_name: w.owner_name, read_at: (db.newsReads[n.id] || []).includes(w.owner_id) ? days(-1) : null })));
    }
  }
  if (name === "my_tasks_order") {   // файл 79: свой порядок карточек в списке
    const ids = a.p_ids || []; if (ids.length > 500) return err("too_many_ids", "54000");
    let n = 0; ids.forEach((id, i) => { const t = db.my_tasks.find((x) => x.id === id); if (t && t.pos !== i + 1) { t.pos = i + 1; n++; } });
    db.writes.push("my_tasks_order:" + ids.length);
    return ok(n);
  }
  db.rpc_log.push(name);
  { const r = clientRpc(db, name, a); if (r) return r; }
  { const r = teamRpc(db, name, a); if (r) return r; }   // файлы 67–68: только сценарии team и teamstaff
  if (name === "ws_client_contact_get" || name === "ws_set_client_contact") {
    const w = db.workspaces[0];
    if (db.scn === "no56") return err(`Could not find the function public.${name}`, "PGRST202");
    if (name === "ws_client_contact_get") return ok({ phone: w.client_contact_phone || null, telegram: w.client_contact_tg || null });
    if (db.staff) return err("forbidden", "42501");
    const ph = String(a.p_phone || "").replace(/[\s().-]/g, "") || null, tg = String(a.p_telegram || "").trim().replace(/^(https?:\/\/)?(t\.me\/)?@?/i, "") || null;
    if (ph && !/^\+?[0-9]{9,15}$/.test(ph)) return err("invalid_phone", "22023");
    if (tg && !/^[A-Za-z0-9_]{5,32}$/.test(tg)) return err("invalid_telegram", "22023");
    w.client_contact_phone = ph; w.client_contact_tg = tg; return ok({ phone: ph, telegram: tg });
  }
  if (name === "order_delivery_get" || name === "order_delivery_review") {
    if (db.srv56 || !db.delivery) return err(`Could not find the function public.${name}`, "PGRST202");
    const o = db.orders.find((x) => x.id === a.p_order); if (!o) return err("forbidden", "42501");
    const d = db.delivery[o.id] || null;
    if (name === "order_delivery_get") return ok(d && { ...d, submitted_at: iso(NOW()) });
    if (!d) return err("no_delivery", "P0002");
    if (a.p_action === "confirm") { d.state = "confirmed"; db.writes.push("delivery_confirm:" + o.order_number); return ok({ state: "confirmed" }); }
    if (a.p_action === "reject") { delete db.delivery[o.id]; db.writes.push("delivery_reject:" + o.order_number); return ok({ state: null }); }
    return err("invalid_action", "22023");
  }
  const w = db.workspaces[0], prof = db.profiles[0], owner = !db.staff;
  const has55 = db.has55, has54 = db.has54;
  switch (name) {
    // Telegram кабинета (файл 20) + утренняя сводка (файл 84): на стенде Telegram подключён, сводка включена
    // партии (файл 16): деление доставки и общий статус; машина в «Партиях» (js/shipload.js)
    case "shipment_recalc": (db.writes = db.writes || []).push("sh_recalc"); return ok({ ok: true });
    case "shipment_set_status": { const os = db.orders.filter((o) => o.shipment_id === a.p_shipment && o.status !== "cancelled" && o.status !== a.p_status); os.forEach((o) => { o.status = a.p_status; o.updated_at = iso(NOW()); }); (db.writes = db.writes || []).push("sh_status:" + os.length); return ok(os.length); }
    case "tg_status": if (!owner) return err("forbidden", "42501"); return ok({ connected: true, name: "Байер", digest: db.digest !== false });
    case "tg_digest_set": if (!owner) return err("forbidden", "42501"); db.digest = !!a.p_on; (db.writes = db.writes || []).push("digest:" + db.digest); return ok(db.digest);
    case "my_ui_prefs": if (!has55) break; return ok({ simple: prof.ui_simple, explicit: prof.ui_simple_explicit });
    case "my_ui_prefs_set":
      if (!has55) break;
      if (a.p_explicit !== false) { prof.ui_simple = !!a.p_simple; prof.ui_simple_explicit = true; }
      else if (prof.ui_simple == null) { prof.ui_simple = !!a.p_simple; prof.ui_simple_explicit = false; }
      return ok({ simple: prof.ui_simple, explicit: prof.ui_simple_explicit });
    case "ws_daily_get": if (!has55) break;
      return ok({ shop: w.module_shop, exchange: w.module_exchange, shop_open: 0, time_zone: w.time_zone, time_zone_confirmed_at: w.time_zone_confirmed_at,
        exchange_open: db.exchange_requests.filter((r) => ["new", "paid", "confirmed", "sent"].includes(r.status) || r.dispute === "open").length });
    case "ws_daily_set_modules": if (!has55) break;
      if (!owner) return err("forbidden", "42501");
      w.module_shop = !!a.p_shop; w.module_exchange = !!a.p_exchange; db.writes.push("modules"); return rpc(db, "ws_daily_get", a);
    case "ws_confirm_timezone": if (!has55) break; if (!owner) return err("forbidden", "42501"); w.time_zone_confirmed_at = iso(NOW()); return ok(w.time_zone_confirmed_at);
    case "ws_timezone_preview": if (!has55) break; if (!owner) return err("forbidden", "42501");
      return ok({ old: w.time_zone, new: a.p_tz, orders_with_deadlines: db.orders.filter((o) => active(o) && (o.payment_due_at || o.delivery_eta_to)).length, date_changes: 1 });
    case "ws_set_timezone": if (!has55) break; if (!owner) return err("forbidden", "42501");
      db.tz_log.push([w.time_zone, a.p_tz]); w.time_zone = a.p_tz; w.time_zone_confirmed_at = iso(NOW()); return ok(a.p_tz);
    case "tasks_list": if (!has54) break; return ok(tasks(db));
    case "reminder_settings_get": if (!has54) break;
      return ok({ enabled: false, send_from: 9, send_to: 20, grace_hours: 24, min_gap_hours: 72, max_per_order: 3, max_per_day: 50, time_zone: w.time_zone });
    case "order_set_deadlines": if (!has54) break; {
      const o = db.orders.find((x) => x.id === a.p_order); if (!o) return err("not_found");
      o.payment_due_at = a.p_payment_due ? new Date(a.p_payment_due + "Z").toISOString() : null; return ok({}); }
    case "order_deadline_history": return ok([]);
    case "order_reminders_pause": return ok({});
    case "client_link_candidates": {
      // возможные совпадения: только по именам одинаковых клиентов (ничего не объединяется само)
      const out = [], cs = db.clients;
      for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++)
        if (cs[i].name === cs[j].name && cs[i].name !== "Клиент") out.push({ a_id: cs[i].id, a_name: cs[i].name, a_phone: cs[i].phone, a_orders: db.orders.filter((o) => o.client_id === cs[i].id).length,
          b_id: cs[j].id, b_name: cs[j].name, b_phone: cs[j].phone, b_orders: db.orders.filter((o) => o.client_id === cs[j].id).length, reason: "same_name" });
      return ok(out.slice(0, 20)); }
    case "client_wallet_review": case "wallet_reconcile": return ok([]);
    case "wallet_totals": return ok([]);
    case "notify_queue_list": {   // сценарий nqfail: два сообщения клиентам не ушли
      if (db.scn !== "nqfail") return ok({ counts: { pending: 0, failed: 0, sent_7d: 0, skipped_7d: 0 }, items: [] });
      const it = (id, n) => ({ id, status: "failed", to_status: "arrived", order_number: n, attempts: 5, max_attempts: 5, last_error: "telegram_403", created_at: iso(NOW()), history: [] });
      return ok({ counts: { pending: 0, failed: 2, sent_7d: 7, skipped_7d: 0 }, items: [it("nq1", "CN-0001"), it("nq2", "CN-0002")] });
    }
  }
  return err(`Could not find the function public.${name}`, "PGRST202");
}

// ---------- «таблицы» ----------
function embed(db, table, row, sel) {
  const out = { ...row };
  if (table === "orders") {
    out.client = db.clients.find((c) => c.id === row.client_id) || null;
    out.order_photos = []; out.status_history = []; out.tg_subs = row.tg ? [{ id: "s1" }] : [];
  }
  if (table === "workspace_members") out.workspace = db.scn === "teamstaff" ? null : db.workspaces.find((x) => x.id === row.workspace_id);   // файл 69: у закупщика нет доступа ко всему кабинету
  if (table === "clients") out.orders = db.orders.filter((o) => o.client_id === row.id).map((o) => ({ id: o.id, order_number: o.order_number, status: o.status, order_date: o.order_date }));
  return out;
}
function match(row, f) {
  const v = row[f.col];
  switch (f.op) {
    case "eq": return String(v) === String(f.val);
    case "neq": return String(v) !== String(f.val);
    case "in": return f.val.map(String).includes(String(v));
    case "is": return f.val === null ? v == null : v === f.val;
    case "gte": return v >= f.val; case "lte": return v <= f.val; case "gt": return v > f.val; case "lt": return v < f.val;
    default: return true;
  }
}
function query(db, q) {
  if (q.table === "expenses" && !db.expenses) db.expenses = [];   // расходы появляются, когда их записали
  const t = db[q.table];
  if (q.table === "factory_maps") {
    if (!t) return err("Could not find the table 'public.factory_maps' in the schema cache", "PGRST205");
    const mine = t.filter((r) => r.user_id === db.me);
    const pick = (rows) => rows.filter((r) => (q.filters || []).every((f) => match(r, f)));
    if (q.method === "insert") {
      if (mine.length) return err("duplicate key value violates unique constraint \"factory_maps_pkey\"", "23505");
      const row = { user_id: db.me, version: 1, data: q.payload.data };
      t.push(row); db.writes.push("fmap-insert"); return ok([row]);
    }
    if (q.method === "update") {
      const rows = pick(mine);
      rows.forEach((r) => { if (q.payload.version !== r.version + 1) throw new Error("stale_version"); Object.assign(r, q.payload); });
      db.writes.push("fmap-update:" + rows.length); return ok(rows.map((r) => ({ version: r.version, data: r.data })));
    }
    return ok(pick(mine).map((r) => ({ version: r.version, data: r.data })));
  }
  if (q.table === "factory_map_data") {
    if (!t) return err("permission denied for table factory_map_data", "42501");
    const pick = (rows) => rows.filter((r) => (q.filters || []).every((f) => match(r, f)));
    if (q.method === "update") {
      const rows = pick(t);
      rows.forEach((r) => { if (q.payload.version !== r.version + 1) throw new Error("stale_version"); Object.assign(r, q.payload); });
      db.writes.push("fmap-admin-update:" + rows.length); return ok(rows.map((r) => ({ version: r.version })));
    }
    return ok(pick(t).map((r) => ({ data: r.data, version: r.version })));
  }
  if (q.table === "suppliers" && (db.noCt91 || db.noCt92) && (/\bphotos\b/.test(q.select || "") || (q.payload && "photos" in [].concat(q.payload)[0]))) return err("column suppliers.photos does not exist", "42703");
  if (db.no111 && ((q.table === "my_tasks" && (/\brepeat\b/.test(q.select || "") || (q.payload && [].concat(q.payload).some((x) => "repeat" in x)))) || (q.table === "my_lists" && (/\bis_done\b/.test(q.select || "") || (q.payload && [].concat(q.payload).some((x) => "is_done" in x)))))) return err("column does not exist (файл 111 не запущен)", "42703");
  if (q.table === "suppliers" && db.noCt91 && (/\bkind\b/.test(q.select || "") || (q.payload && "kind" in [].concat(q.payload)[0]))) return err("column suppliers.kind does not exist", "42703");
  if (!Array.isArray(t)) return ok(q.single || q.maybe ? null : []);
  let rows = t.filter((r) => (q.filters || []).every((f) => match(r, f)));
  if (q.method === "insert") {
    const made = [];
    for (const p of [].concat(q.payload)) {
      let row = { id: uid(q.table.slice(0, 2)), workspace_id: "ws1", created_at: iso(NOW()), ...p };
      if (q.table === "orders") {
        if (p.client_id) { const c = db.clients.find((x) => x.id === p.client_id); if (!c || c.workspace_id !== row.workspace_id) return err("bad_client", "22023"); }
        else { const ph = (p.client_phone || "").replace(/\D/g, ""); const found = ph.length >= 11 && p.source !== "request" ? db.clients.filter((c) => (c.match_phone || "").replace(/\D/g, "") === ph) : []; row.client_id = found.length === 1 ? found[0].id : db.mkClient(p.client_name, p.client_phone || null).id; }
        row = { quantity: 1, unit_price_cny: 0, exchange_rate: 0, weight_kg: 0, delivery_cost: 0, delivery_rate: 0, paid_amount: 0, source: "manual", delivery_currency: "USD", delivery_tariff: 0, ...row };
        row.order_number = `CN-${db.orders.length + 1}`; row.public_token = uid("tok"); calc(row);
        db.writes.push("order-insert:" + JSON.stringify(p));
      }
      t.push(row); made.push(row);
    }
    return ok(q.single ? made[0] : made);
  }
  if (q.method === "update") {
    // сервер не даёт менять «сервисные» поля, как и настоящая база (здесь важно только поведение формы)
    if (q.table === "orders" && q.payload.client_id) { const c = db.clients.find((x) => x.id === q.payload.client_id); if (!c || c.workspace_id !== "ws1") return err("bad_client", "22023"); }
    if (q.table === "orders" && q.payload.__fail) return err("violates check constraint \"orders_weight_kg_check\" on column weight_kg", "23514");
    if (db.staff && q.table === "workspaces") return ok(null);
    rows.forEach((r) => { Object.assign(r, q.payload); if (q.table === "orders") calc(r); if (q.table === "my_tasks") r.done_at = r.col === "done" ? r.done_at || new Date().toISOString() : null; });   // done_at в базе ставит триггер
    if (q.table === "orders") db.writes.push("order-update:" + JSON.stringify(q.payload));
    return ok(q.select !== "*" ? rows.map((r) => ({ id: r.id })) : null);
  }
  if (q.method === "delete") {
    if (db.staff) return ok(null);
    db[q.table] = t.filter((r) => !rows.includes(r)); return ok(null);
  }
  (q.orders || []).slice().reverse().forEach((o) => rows.sort((x, y) => (x[o.col] > y[o.col] ? 1 : x[o.col] < y[o.col] ? -1 : 0) * (o.asc ? 1 : -1)));
  const total = rows.length;
  if (q.range) rows = rows.slice(q.range[0], q.range[1] + 1);
  if (q.limit != null) rows = rows.slice(0, q.limit);
  if (q.head) return { data: null, count: total, error: null };
  rows = rows.map((r) => embed(db, q.table, r, q.select));
  if (q.single) return rows.length === 1 ? ok(rows[0]) : err("JSON object requested, multiple (or no) rows returned", "PGRST116");
  if (q.maybe) return ok(rows[0] || null);
  return { data: rows, count: q.count ? total : null, error: null };
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/__api" && req.method === "POST") {
    let b = ""; for await (const d of req) b += d;
    const q = JSON.parse(b), db = get(q.scn || "veteran");
    let out;
    try { out = q.op === "rpc" ? rpc(db, q.name, q.args || {}) : q.op === "state" ? ok({ profiles: db.profiles, workspaces: db.workspaces, writes: db.writes, tz_log: db.tz_log, rpc_log: db.rpc_log, orders: db.orders.length, clients: db.clients }) : query(db, q); }
    catch (e) { out = err(String(e && e.message)); }
    res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(out)); return;
  }
  // сайт при входе спрашивает у Supabase, какие способы входа включены (app.js, «Войти через Google»)
  if (u.pathname === "/auth/v1/settings") { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ external: { email: true, google: true } })); return; }
  const rest = u.pathname.match(/^\/rest\/v1\/rpc\/([a-z_0-9]+)$/);
  if (rest && req.method === "POST") {
    let b = ""; for await (const d of req) b += d;
    const sp = new URLSearchParams(String(req.headers["x-stand-q"] || "")), db = get(sp.get("scn") || "cab");
    db.hideContact = !!sp.get("nocontact"); db.srv56 = !!sp.get("srv56");   // проверка: байер не указал способ связи
    if (sp.get("neterr")) { res.writeHead(503, { "Content-Type": "application/json" }); res.end(JSON.stringify({ message: "network down" })); return; }
    let out = sp.get("legacy") && rest[1] === "save_cabinet_client_info" ? null : clientRpc(db, rest[1], JSON.parse(b || "{}"));
    if (out && out.data && sp.get("legacy")) {   // база без файла 60: новых полей в ответе нет
      const strip = (x) => { if (Array.isArray(x)) x.forEach(strip); else if (x && typeof x === "object") { for (const k of ["contact", "card", "delivery_eta_from", "delivery_eta_to", "tg_on"]) delete x[k]; Object.values(x).forEach(strip); } };
      out = ok(JSON.parse(JSON.stringify(out.data))); strip(out.data);
    }
    out = out || err(`Could not find the function public.${rest[1]}`, "PGRST202");
    db.rpc_log.push("rest:" + rest[1]);
    if (out.error) { res.writeHead(400, { "Content-Type": "application/json" }); res.end(JSON.stringify(out.error)); } else { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(out.data)); }
    return;
  }
  if (u.pathname.startsWith("/functions/v1/")) {
    // Telegram клиента обмена (файл 82): бот есть, подписка включается кнопкой «Проверить подключение»
    let out = { ok: false };
    // Помощник ULA у клиента: проверка тарифа байера (VIP) — на стенде есть
    if (u.pathname === "/functions/v1/jarvis" && req.method === "POST") {
      let b = ""; for await (const ch of req) b += ch;
      const q = JSON.parse(b || "{}");
      out = q.check === true ? { ok: true } : { answer: "Ваш заказ в пути, ожидаем на складе через 5 дней.", view: "order", action: null };
      res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(out));
      return;
    }
    if (u.pathname === "/functions/v1/telegram-notify" && req.method === "POST") {
      let b = ""; for await (const ch of req) b += ch;
      const q = JSON.parse(b || "{}"), db = get(new URLSearchParams(String(req.headers["x-stand-q"] || "")).get("scn") || "cab");
      db.fxTg = db.fxTg || {};
      if (/^cargo_client_/.test(q.action)) { db.cgTg = q.action === "cargo_client_connect" || (q.action === "cargo_client_info" && !!db.cgTg); out = { ok: true, bot: "ula_test_bot", subscribed: db.cgTg }; }
      else if (q.action === "fx_client_info") out = { ok: true, bot: "ula_test_bot", subscribed: !!db.fxTg[q.id] };
      else if (q.action === "fx_client_connect") { db.fxTg[q.id] = true; out = { ok: true, subscribed: true }; }
      else if (q.action === "fx_client_disconnect") { delete db.fxTg[q.id]; out = { ok: true, subscribed: false }; }
    }
    res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(out)); return;
  }
  if (u.pathname.startsWith("/storage/v1/object/fx-proofs/") && req.method === "POST") { for await (const _ of req) { /* тело не нужно */ } res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ Key: "ok" })); return; }
  if (u.pathname.startsWith("/storage/")) { res.writeHead(404); res.end("no"); return; }
  if (u.pathname === "/__reset") { if (u.searchParams.get("scn") === "*") DBS.clear(); else DBS.delete(u.searchParams.get("scn") || "veteran"); res.writeHead(200); res.end("ok"); return; }
  if (u.pathname === "/__state") { const db = get(u.searchParams.get("scn") || "veteran"); res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ profile: db.profiles[0], ws: db.workspaces[0], writes: db.writes, tz_log: db.tz_log, orders: db.orders.length, fmaps: db.factory_maps })); return; }
  let p = decodeURIComponent(u.pathname); if (p === "/") p = "/index.html"; if (p === "/factory-map/") p = "/factory-map/index.html";
  // STAND_DIST=1 — показать собранный сайт (dist: сжатые и склеенные файлы), как он уйдёт на ulafactory.com
  const SITE = process.env.STAND_DIST && !p.startsWith("/tests/") ? path.join(ROOT, "dist") : ROOT;
  const file = path.join(SITE, p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end("not found"); return; }
  let body = fs.readFileSync(file);
  if (p === "/index.html") {
    // вместо настоящей библиотеки Supabase — поддельный клиент
    body = Buffer.from(body.toString("utf8").replace(/<script src="supabase\.js[^"]*"><\/script>/, '<script src="/tests/browser/fake_supabase.js"></script>'));
  }
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
  res.end(body);
});
server.listen(PORT, "127.0.0.1", () => console.log(`Стенд: http://127.0.0.1:${PORT}/index.html?scn=veteran`));
