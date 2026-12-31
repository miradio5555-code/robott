// =====================================================
// ULA FACTORY — «Помощник ULA»: ИИ-помощник байера и его клиента (Supabase Edge Function)
//
// Два режима:
//   • buyer  — байер в своём кабинете. Вход обязателен; заказы читаются ОТ ИМЕНИ байера (RLS), поэтому
//              помощник видит ровно то, что видит сам байер. Отвечает про заказы, долги, прибыль и предлагает
//              действие (открыть раздел, заказ, клиента, новый заказ, напомнить о долге) — сайт выполняет его сам,
//              а всё, что записывает, байер подтверждает в обычной форме.
//   • client — клиент на своей странице заказа (?order=…) или в кабинете клиента (?c=…). Без входа: данные
//              берутся теми же функциями, что и страница (get_client_order / get_client_cabinet), по токену из ссылки.
//
// Как он устроен: ФАКТЫ (все суммы и рейтинги считает код) + СКИЛЛЫ (короткая инструкция под тему вопроса, см. SKILLS).
// Проверка: tests/jarvis_test.ts.
//
// В ИИ (Groq, запасной — Google Gemini) уходят имена клиентов, товары и цифры заказов, суммы расходов. Телефоны, адреса, Telegram и ссылки — НЕ уходят.
// Секрет GEMINI_API_KEY — тот же, что у ai-assistant (Supabase → Edge Functions → Secrets). В коде сайта ключа нет.
// Мозг: Groq (Whisper — распознаёт речь, Llama — отвечает), если задан секрет GROQ_API_KEY; иначе Google Gemini.
// Голос ответа: ElevenLabs (ELEVENLABS_API_KEY + ELEVEN_VOICE_ID), если сайт прислал tts = true; иначе голос браузера.
// Голос: сайт присылает запись (audio, WAV 16 кГц); heard — что услышал.
// wake = true — слушаем без кнопки: если к помощнику не обратились по имени «Ула», ответ { ignore: true }.
// Ответ: { answer, heard, action, view } — action: { type, … } или null.
// =====================================================

import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

type Turn = { role: "user" | "model"; text: string };

const STATUSES = ["new", "awaiting_payment", "purchasing", "china_warehouse", "in_transit", "arrived", "delivered", "cancelled"];
const TABS = ["home", "orders", "clients", "debts", "chats", "exchange", "quote", "expenses", "analytics", "suppliers", "goals", "fmap", "team", "shipments"];
const LANGS: Record<string, string> = { ru: "русском", en: "английском", zh: "китайском", vi: "вьетнамском" };

// ---------- простая защита от слишком частых вопросов (на один экземпляр функции) ----------
const hits = new Map<string, number[]>();
function tooMany(key: string, max: number, windowMs: number) {
  const now = Date.now(), list = (hits.get(key) || []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.clear();
  return list.length > max;
}

const n = (v: unknown) => (v == null || v === "" ? 0 : Number(v) || 0);
const short = (s: unknown, len = 48) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, len);
const days = (iso: unknown) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(String(iso)).getTime()) / 86400000)) : null);

// ---------- данные кабинета байера (без телефонов и адресов) ----------
// Читаем от имени пользователя (RLS). База отдаёт не больше 1000 строк за раз — берём страницами.
async function loadBuyer(sb: any, ws: string) {
  const cols = "order_number, status, product_ru, quantity, client_name, client_currency, client_price, total_som, paid_amount, balance_som, profit_som, " +
    "order_date, updated_at, weight_kg, tracking_number, delivery_eta_to";
  const orders: Row[] = [];
  const spent = sb.from("expenses").select("amount, currency, spent_on").eq("workspace_id", ws)
    .gte("spent_on", new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10)).limit(1000);
  for (let from = 0; from < 5000; from += 1000) {
    const { data, error } = await sb.from("orders").select(cols).eq("workspace_id", ws)
      .order("order_date", { ascending: false }).order("order_number", { ascending: false }).range(from, from + 999);
    if (error) throw error;
    orders.push(...(data || []));
    if ((data || []).length < 1000) break;
  }
  const e = await spent;   // расходы видит только владелец; ошибка или нет доступа — просто без расходов
  return { orders, expenses: e.error ? null : (e.data as Row[]) };
}

// ---------- данные клиента по ссылке (без телефонов и адресов) ----------
function clientOrder(o: any) {
  if (!o) return null;
  return {
    number: o.order_number, product: short(o.product_ru, 80), qty: o.quantity, status: o.status, stage: o.track_stage || o.stage || null,
    currency: o.client_currency, total: o.price_set === false ? null : o.total_som, paid: o.paid_amount ?? o.paid_total, left_to_pay: o.price_set === false ? null : o.balance_som,
    date: o.order_date, expected_from: o.delivery_eta_from || null, expected_to: o.delivery_eta_to || null, shipped_at: o.shipped_at || null,
    weight_kg: o.weight_kg || null, has_tracking: !!o.tracking_number,
    transit_days: o.transit_days_min != null ? [o.transit_days_min, o.transit_days_max] : undefined,
    // история приходит новыми сверху — берём 8 последних событий
    history: Array.isArray(o.status_history) ? o.status_history.slice(0, 8).map((h: any) => ({ status: h.status || h.stage || h.event_type, at: String(h.created_at || h.at || "").slice(0, 10) })) : undefined,
  };
}
// ---------- тариф: помощник только на VIP (и у администратора платформы) ----------
function svc() {
  const k = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  return k ? createClient(Deno.env.get("SUPABASE_URL")!, k, { auth: { persistSession: false } }) : null;
}
async function wsIsVip(ws: string) {
  const db = svc();
  if (!db || !ws) return true;   // без служебного ключа не закрываем (чтобы не сломать)
  const { data, error } = await db.from("workspaces").select("plan, plan_until").eq("id", ws).maybeSingle();
  if (error) { console.error("plan check", error.message); return true; }   // сбой базы или тарифов ещё нет (файл 87) — не закрываем
  return data?.plan === "vip" && (!data.plan_until || new Date(data.plan_until).getTime() > Date.now());
}
async function tokenWs(kind: string, token: string) {
  const db = svc();
  if (!db) return "";
  const q = kind === "cabinet"
    ? db.from("client_cabinets").select("workspace_id").eq("token", token).maybeSingle()
    : db.from("orders").select("workspace_id").eq("public_token", token).maybeSingle();
  const { data } = await q;
  return String(data?.workspace_id || "");
}

async function clientContext(sb: any, kind: string, token: string) {
  if (kind === "cabinet") {
    const { data, error } = await sb.rpc("get_client_cabinet", { p_token: token });
    if (error || !data) return null;
    const d = typeof data === "string" ? JSON.parse(data) : data;
    return { today: new Date().toISOString().slice(0, 10), seller: short(d.brand?.name || d.brand || "", 60),
      debt: d.debt ?? [], prepaid_balance: d.wallet ?? [],
      orders: (d.orders || []).slice(0, 60).map(clientOrder) };
  }
  const { data, error } = await sb.rpc("get_client_order", { p_token: token });
  if (error || !data) return null;
  const d = typeof data === "string" ? JSON.parse(data) : data;
  return { today: new Date().toISOString().slice(0, 10), seller: short(d.brand?.name || d.brand || "", 60), order: clientOrder(d) };
}

// ---------- что вернуть: ответ и (необязательно) одно действие ----------
const ACTIONS = ["none", "open_tab", "filter_orders", "find_orders", "open_order", "open_client", "new_order", "fill_order", "change_status", "order_tool", "remind_debt", "message_client", "add_expense"];
const FIELDS = ["payment", "price", "weight", "track"];
const TOOLS = ["invoice", "labels", "link", "repeat", "notify", "quote"];
const CATS = ["rent", "salary", "ads", "transport", "packing", "phone", "fees", "other"];
const S = { type: "STRING", nullable: true }, N = { type: "NUMBER", nullable: true };
const ACT = {
  type: "OBJECT",
  properties: {
    type: { type: "STRING", enum: ACTIONS },
    tab: { type: "STRING", enum: TABS, nullable: true },
    status: { type: "STRING", enum: [...STATUSES, "active", "all"], nullable: true },
    order_number: S, client_name: S, product: S, quantity: N, unit_price: N, client_price: N,
    field: { type: "STRING", enum: FIELDS, nullable: true }, value: S, text: S,
    tool: { type: "STRING", enum: TOOLS, nullable: true },
    category: { type: "STRING", enum: CATS, nullable: true }, currency: S,
  },
  required: ["type"],
};
const SCHEMA_BUYER = {
  type: "OBJECT",
  properties: {
    heard: { type: "STRING", nullable: true },
    ignore: { type: "BOOLEAN", nullable: true },
    answer: { type: "STRING" },
    draft: S,   // готовый текст (письмо, сообщение): показываем отдельно с кнопкой «Копировать», вслух не читаем
    // какую панель с цифрами показать рядом с ответом (цифры считает сам сайт по заказам)
    view: { type: "STRING", enum: ["none", "overview", "debts", "pipeline", "profit", "clients", "orders"], nullable: true },
    view_status: { type: "STRING", enum: [...STATUSES, "active"], nullable: true },
    action: { ...ACT, nullable: true },
    actions: { type: "ARRAY", nullable: true, items: ACT },   // дел несколько — все по порядку
  },
  required: ["answer"],
};
const SCHEMA_CLIENT = {
  type: "OBJECT",
  properties: {
    heard: { type: "STRING", nullable: true },
    ignore: { type: "BOOLEAN", nullable: true },
    answer: { type: "STRING" },
    view: { type: "STRING", enum: ["none", "order"], nullable: true },
    action: { type: "OBJECT", nullable: true, properties: { type: { type: "STRING", enum: ["none", "open_chat"] } }, required: ["type"] },
  },
  required: ["answer"],
};

const STATUS_RU = "new — новый, awaiting_payment — ждёт оплаты, purchasing — закупается, china_warehouse — на складе в Китае, " +
  "in_transit — в пути, arrived — прибыл, delivered — выдан клиенту, cancelled — отменён";

// =====================================================
// ФАКТЫ: всё, что нужно посчитать, считает код, а не ИИ. Модель только пересказывает готовые цифры —
// поэтому суммы, рейтинги («кто больше всех») и периоды («в прошлом месяце») всегда верные.
// =====================================================
type Row = Record<string, any>;
type Money = Record<string, number>;
const closed = (o: Row) => o.status === "delivered" || o.status === "cancelled";
const curOf = (o: Row) => String(o.client_currency || "KGS");
const priced = (o: Row) => o.client_price != null;
const owe = (o: Row) => (o.status !== "cancelled" && priced(o) ? Math.max(0, n(o.balance_som)) : 0);
const add = (m: Money, k: string, v: number) => { m[k] = (m[k] || 0) + v; };
const rnd = (m: Money) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Math.round(v)]));

// «сегодня» — по часам пользователя (сайт присылает его пояс), а не по Гринвичу
export function localDay(tz: string, at = new Date()) {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at); }
  catch { return at.toISOString().slice(0, 10); }
}
const shift = (day: string, d: number) => new Date(Date.parse(day + "T00:00:00Z") + d * 86400000).toISOString().slice(0, 10);
const monthOf = (day: string, off: number) => { const d = new Date(day.slice(0, 7) + "-01T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + off); return d.toISOString().slice(0, 10); };
export function periods(today: string): Record<string, [string, string]> {   // [с, до — не включая]
  const wd = (new Date(today + "T00:00:00Z").getUTCDay() + 6) % 7, mon = shift(today, -wd), next = shift(today, 1);
  return { today: [today, next], yesterday: [shift(today, -1), today], this_week: [mon, next], last_week: [shift(mon, -7), mon],
    this_month: [monthOf(today, 0), next], last_month: [monthOf(today, -1), monthOf(today, 0)],
    this_year: [today.slice(0, 4) + "-01-01", next] };
}

export function buildFacts(orders: Row[], expenses: Row[] | null, owner: boolean, today: string) {
  const ago = (iso: unknown) => (iso ? Math.max(0, Math.round((Date.parse(today) - Date.parse(String(iso).slice(0, 10))) / 86400000)) : null);
  const P = periods(today), byStatus: Record<string, number> = {}, debt: Money = {}, curN: Money = {};
  const per: Record<string, { orders: number; sum: Money; profit?: Money; expenses?: Money; net?: Money }> = {};
  for (const k of Object.keys(P)) per[k] = { orders: 0, sum: {}, ...(owner ? { profit: {} } : {}) };
  const cl: Record<string, { client: string; orders: number; active: number; bought: Money; paid: Money; debt: Money; debt_days: number; profit?: Money; last_order: string }> = {};
  for (const o of orders) {
    byStatus[o.status] = (byStatus[o.status] || 0) + 1;
    if (o.status === "cancelled") continue;
    const c = curOf(o), day = String(o.order_date || "").slice(0, 10), left = owe(o), name = short(o.client_name || "—", 40);
    add(curN, c, 1);
    if (left) add(debt, c, left);
    for (const [k, [from, to]] of Object.entries(P)) if (day >= from && day < to) {
      per[k].orders++;
      if (priced(o)) add(per[k].sum, c, n(o.total_som));
      if (owner && o.profit_som != null) add(per[k].profit!, c, n(o.profit_som));
    }
    const x = (cl[name] ??= { client: name, orders: 0, active: 0, bought: {}, paid: {}, debt: {}, debt_days: 0, ...(owner ? { profit: {} } : {}), last_order: "" });
    x.orders++;
    if (!closed(o)) x.active++;
    if (priced(o)) add(x.bought, c, n(o.total_som));
    if (n(o.paid_amount)) add(x.paid, c, n(o.paid_amount));
    if (left) { add(x.debt, c, left); x.debt_days = Math.max(x.debt_days, ago(day) || 0); }
    if (owner && o.profit_som != null) add(x.profit!, c, n(o.profit_som));
    if (day > x.last_order) x.last_order = day;
  }
  if (owner && expenses) for (const [k, [from, to]] of Object.entries(P)) {
    const e: Money = {}, net: Money = { ...per[k].profit! };
    for (const r of expenses) if (String(r.spent_on) >= from && String(r.spent_on) < to) { add(e, r.currency, n(r.amount)); add(net, r.currency, -n(r.amount)); }
    per[k].expenses = rnd(e); per[k].net = rnd(net);
  }
  for (const p of Object.values(per)) { p.sum = rnd(p.sum); if (p.profit) p.profit = rnd(p.profit); }
  const clients = Object.values(cl).map((x) => ({ ...x, bought: rnd(x.bought), paid: rnd(x.paid), debt: rnd(x.debt), ...(x.profit ? { profit: rnd(x.profit) } : {}),
    days_since_order: ago(x.last_order) }));
  const main = Object.keys(curN).sort((a, b) => curN[b] - curN[a])[0] || "KGS";
  const by = (f: (x: typeof clients[number]) => number) => clients.filter((x) => x.client !== "—" && f(x) > 0).sort((a, b) => f(b) - f(a));
  // должники: сначала по главной валюте, потом остальные
  const debtors = [...by((x) => x.debt[main] || 0), ...clients.filter((x) => !x.debt[main] && Object.keys(x.debt).length)];
  const act = orders.filter((o) => !closed(o));
  const brief = (o: Row) => ({ number: o.order_number, client: short(o.client_name, 32), product: short(o.product_ru, 40), status: o.status });
  const prob = {
    // товар прибыл или уже выдан, а клиент не доплатил
    unpaid_arrived: orders.filter((o) => (o.status === "arrived" || o.status === "delivered") && owe(o) > 0)
      .sort((a, b) => (ago(b.order_date) || 0) - (ago(a.order_date) || 0)).map((o) => ({ ...brief(o), debt: Math.round(owe(o)), currency: curOf(o), days: ago(o.order_date) })),
    no_client_price: act.filter((o) => !priced(o)).map(brief),
    stuck_14_days: act.filter((o) => (ago(o.updated_at) || 0) >= 14).sort((a, b) => (ago(b.updated_at) || 0) - (ago(a.updated_at) || 0)).map((o) => ({ ...brief(o), days_without_change: ago(o.updated_at) })),
    in_transit_no_tracking: act.filter((o) => o.status === "in_transit" && !o.tracking_number).map(brief),
    arrived_not_given: act.filter((o) => o.status === "arrived").map(brief),
    late_delivery: act.filter((o) => o.delivery_eta_to && String(o.delivery_eta_to).slice(0, 10) < today).map((o) => ({ ...brief(o), expected: String(o.delivery_eta_to).slice(0, 10) })),
    ...(owner ? { loss: act.filter((o) => priced(o) && n(o.profit_som) < 0).map((o) => ({ ...brief(o), profit: Math.round(n(o.profit_som)), currency: curOf(o) })) } : {}),
  } as Record<string, Row[]>;
  return { today, main, total: orders.length, active: act.length, byStatus, debt: rnd(debt), per, clients, by, debtors, prob, rows: orders, owner, ago };
}
export type Facts = ReturnType<typeof buildFacts>;

// ---------- найти в вопросе клиента, заказ, товар («Айбеку», «у Нурлана», «заказ 12») ----------
const words = (s: unknown) => String(s ?? "").toLowerCase().replace(/ё/g, "е").match(/[\p{L}\p{N}]+/gu) || [];
const ENDING = /^(а|я|у|ю|е|и|ы|о|ь|й|ом|ем|ой|ей|ам|ям|ов|ев|ами|ями|ах|ях|ого|ому|ым|ых|ую|ая|ую)?$/;
// одно и то же слово в разных падежах: «Айбек» = «Айбеку», «Гульнара» = «Гульнаре»
export function sameWord(a: string, b: string) {
  if (a === b) return true;
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  return p >= 3 && a.length - p <= 2 && ENDING.test(a.slice(p)) && ENDING.test(b.slice(p));
}
const COMMON = new Set(["клиент", "клиенты", "заказ", "заказы", "товар", "товары", "долг", "долги", "деньги", "карго", "китай", "магазин", "новый", "прибыль",
  "цена", "оплата", "статус", "склад", "покажи", "открой", "создай", "напомни", "сколько", "сегодня", "месяц", "неделя", "партия", "для", "что", "как", "все", "мне", "или", "при", "под"]);
export function matchClients(q: string, names: string[]) {
  const w = words(q);
  let best = 0, out: string[] = [];
  for (const name of names) {
    const parts = words(name);
    const strong = parts.some((p) => p.length >= 3 && !COMMON.has(p) && !/^\d+$/.test(p) && w.some((x) => sameWord(p, x)));
    const all = parts.length > 0 && parts.every((p) => w.some((x) => sameWord(p, x)));
    if (!strong && !all) continue;
    const score = parts.filter((p) => w.some((x) => sameWord(p, x))).length + (all ? 0.5 : 0);
    if (score > best) { best = score; out = [name]; } else if (score === best) out.push(name);
  }
  return out.length <= 6 ? out : [];
}
const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "").replace(/^0+/, "");
export function matchOrders(q: string, rows: Row[]) {
  const low = q.toLowerCase();
  const full = rows.filter((o) => {   // номер целиком: «CN-1» не должен находиться внутри «CN-12»
    const num = String(o.order_number || "").toLowerCase(), i = num.length > 2 ? low.indexOf(num) : -1;
    return i >= 0 && !/\d/.test(low[i + num.length] || "");
  });
  if (full.length) return full.slice(0, 5);
  // «заказ 12», «номер 12», «№ 12» — но не «40 пар» и не «3 заказа»
  const want = new Set([...q.matchAll(/(?:заказ[а-я]*|номер[а-я]*|№|#|открой|order|订单|đơn)[\s:№#]*(?:номер\s*)?(?:[a-zа-я]{1,4}[\s-]*)?(\d+)(?!\d|\s*(?:пар|шт|кг|кило|тыс|сом|юан|дол|дн|%))/gi)].map((m) => digits(m[1])).filter(Boolean));
  return want.size ? rows.filter((o) => want.has(digits(o.order_number))).slice(0, 5) : [];
}
function matchProducts(q: string, rows: Row[]) {
  const w = words(q).filter((x) => x.length >= 4 && !COMMON.has(x) && !/^(\d+|сумм.*)$/.test(x));
  if (!w.length) return [];
  // «кроссовок» = «кроссовки»: совпало начало слова — хотя бы 4 буквы и большая часть слова
  const near = (a: string, b: string) => { let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++; return p >= 4 ? p >= Math.max(a.length, b.length) * 0.6 : sameWord(a, b); };
  const hit = rows.filter((o) => words(o.product_ru).some((p) => p.length >= 4 && !COMMON.has(p) && w.some((x) => near(p, x))));
  return hit.length <= 40 ? hit : [];
}

// =====================================================
// СКИЛЛЫ помощника. Под каждый вопрос берём только нужные (1–3): короткая чёткая инструкция + данные к ней.
// Так модель не тонет в тексте, отвечает точнее, а запрос помещается в бесплатный лимит Groq (8 000 токенов в минуту).
//   on    — по каким словам скилл включается (вопрос и, если он короткий, предыдущий вопрос);
//   rules — что и как отвечать;  data — какие готовые факты приложить.
// Новый скилл = новый блок здесь + (если нужно) новое действие в ACTIONS и js/jarvis.js.
// =====================================================
type Skill = { id: string; on: RegExp; rules: string; think?: boolean; data?: (f: Facts) => Record<string, unknown> };
const LIST = (a: Row[], k = 6) => ({ count: a.length, first: a.slice(0, k) });
export const SKILLS: Skill[] = [
  { id: "plan", think: true, on: /что (мне )?(с?делать|нужно|надо)|с чего нач|план|важн|срочн|проблем|внимани|завис|застрял|опаздыва|забыл|как дела|обстановк|сводк|отч[её]т|итог|what should|to.?do|summary|该做|计划/i,
    rules: "СКИЛЛ «Что делать». Назови 1–3 самых важных дела из problems, по порядку: 1) unpaid_arrived — товар у клиента, а денег нет: напомнить; " +
      "2) late_delivery и stuck_14_days — узнать, где товар; 3) no_client_price — указать цену, без неё долг и прибыль не видны; 4) loss — продажа в минус; " +
      "5) arrived_not_given — выдать; 6) in_transit_no_tracking — вписать трек. Для каждого: имя клиента или номер, сумма или срок, что сделать. " +
      "Пустые группы не упоминай. Если всё пусто — скажи, что срочных дел нет. view = overview.",
    data: (f) => ({ problems: Object.fromEntries(Object.entries(f.prob).filter(([, a]) => a.length).map(([k, a]) => [k, LIST(a, 4)])), this_month: f.per.this_month, orders_today: f.per.today }) },
  { id: "debts", on: /долг|долж|задолж|не заплат|не оплат|оплат|заплат|расплат|напомн|debt|owe|unpaid|欠|nợ/i,
    rules: "СКИЛЛ «Долги». debtors уже отсортированы: первый должен больше всех. Назови имя, сумму и сколько дней долгу. «Кто дольше всех» — смотри debt_days. " +
      "Не перечисляй больше трёх имён, скажи «и ещё N». Просят напомнить — action remind_debt с именем из debtors. Долга у человека нет — так и скажи, действие не нужно. view = debts.",
    data: (f) => ({ debt_total: f.debt, debtors_count: f.debtors.length, debtors: f.debtors.slice(0, 12).map((x) => ({ client: x.client, debt: x.debt, debt_days: x.debt_days })),
      no_client_price: f.prob.no_client_price.length }) },
  { id: "profit", on: /прибыл|заработ|доход|выручк|оборот|убыт|расход|потрат|чист|маржа|наценк|в минус|в плюс|за (этот|прошл|недел|месяц|год)|сравн|profit|earn|revenue|expens|利润|收入|lợi nhuận/i,
    rules: "СКИЛЛ «Прибыль». Бери готовые цифры из periods (по дате заказа): sum — на сколько продал, profit — прибыль с заказов, expenses — расходы, net — чистая прибыль (прибыль минус расходы). " +
      "Не пересчитывай сам. Сравнение: назови обе цифры и скажи, больше или меньше. Если no_client_price > 0 — добавь, что по этим заказам прибыль ещё не видна. " +
      "Нет profit в данных — у пользователя нет доступа к прибыли, так и скажи. view = profit.",
    data: (f) => ({ periods: f.per, ...(f.owner ? { top_by_profit: f.by((x) => x.profit?.[f.main] || 0).slice(0, 5).map((x) => ({ client: x.client, profit: x.profit })), loss_orders: LIST(f.prob.loss || [], 3) } : {}),
      no_client_price: f.prob.no_client_price.length }) },
  { id: "orders", on: /заказ|товар|в пути|на складе|прибы[лв]|едет|приед|статус|закуп|выдан|трек|отгруз|достав|order|status|订单|đơn|где /i,
    rules: "СКИЛЛ «Заказы». Число заказов бери из orders_by_status. Просят показать группу — action filter_orders (status) и view = orders. Просят один заказ — open_order. " +
      "Ищут по товару, городу, поставщику — find_orders (text). Дату доставки называй, только если есть expected; иначе скажи, что срок не указан, и предложи его вписать.",
    data: (f) => ({ last_orders: f.rows.filter((o) => !closed(o)).slice(0, 15).map((o) => line(f, o)), created: { today: f.per.today.orders, this_week: f.per.this_week.orders, this_month: f.per.this_month.orders } }) },
  { id: "clients", on: /клиент|покупател|постоянн|лучш|кто (больше|чаще|давно)|давно не|вернуть|client|customer|客户|khách/i,
    rules: "СКИЛЛ «Клиенты». top_by_sum — кто купил на большую сумму (по порядку), sleeping — давно не заказывали. Советуя вернуть клиента, назови имя, сколько дней не заказывал, и предложи написать ему. " +
      "Открыть карточку — open_client. view = clients.",
    data: (f) => ({ clients_total: f.clients.length, top_by_sum: f.by((x) => x.bought[f.main] || 0).slice(0, 7).map((x) => ({ client: x.client, bought: x.bought, orders: x.orders })),
      sleeping: f.clients.filter((x) => (x.days_since_order || 0) >= 45 && !x.active && x.client !== "—").sort((a, b) => (b.bought[f.main] || 0) - (a.bought[f.main] || 0)).slice(0, 6)
        .map((x) => ({ client: x.client, days_since_order: x.days_since_order, orders: x.orders })) }) },
  { id: "new_order", on: /(созда|добав|нов(ый|ого)|оформ|запиши|сделай).{0,20}заказ|заказ.{0,12}(созда|добав|оформ)|new order|新订单/i,
    rules: "СКИЛЛ «Новый заказ». action new_order: client_name, product, quantity и цена. «по 1500», «за штуку», «за пару» — это цена за единицу: клади в unit_price. " +
      "«всего 60 тысяч», «за всё», «на сумму» — это цена за весь заказ: клади в client_price. «тысяч», «к» — умножь на 1000. Сразу заплатил — сколько, клади в value. Чего не назвали — null, не придумывай и не переспрашивай. " +
      "В ответе перечисли, что вписал, и попроси проверить и подтвердить." },
  { id: "change", on: /(постав|измен|помен|смен|перевед|отмет|впиш|внес|укаж|запиш|добав|исправ|выда[лнй]|оплатил|заплатил|перев[её]л|прин[её]с|получил).{0,40}|статус|вес |трек|килограмм/i,
    rules: "СКИЛЛ «Изменить заказ». Клиент заплатил — fill_order, field = payment, value = сколько принёс сейчас (сайт сам прибавит к уже оплаченному). Вес — field weight (кг). Трек-номер — field track, value = номер. " +
      "Цена клиенту за весь заказ — field price. Новый статус — change_status (order_number, status). Номер заказа бери из found. " +
      "У клиента несколько подходящих заказов — назови их (номер и товар) и спроси какой, action = none. Один — делай сразу." },
  { id: "write", think: true, on: /напиш|сообщени|письмо|текст|перевед|перевод|на (китайск|английск|русск|вьетнамск)|поставщик|ответь (ему|ей|клиент)|скажи (ему|ей)|переговор|торг|скидк|образ(ец|ц)|рекламац|претенз|write|translate|写|翻译|viết/i,
    rules: "СКИЛЛ «Тексты». Готовый текст клади в draft, а в answer — одну фразу, что подготовил (её прочтут вслух). Поставщику пиши на китайском, вежливо и по-деловому: приветствие, товар, количество, вопрос, что нужно прислать; " +
      "после текста с новой строки дай «Перевод: …» на языке пользователя. Клиенту пиши от лица байера, тепло и коротко, без давления, с конкретными цифрами из данных. " +
      "Цены, сроки и обещания, которых нет в данных или вопросе, не выдумывай — оставь место: [цена]. Просят написать клиенту из базы — action message_client (client_name): сайт откроет отправку с этим текстом. Сообщение вместе с другими делами — его текст клади в text этого дела, draft = null." },
  { id: "tools", on: /сч[её]т|накладн|этикет|qr|ссылк|повтор|дубл|invoice|label|发票|标签/i,
    rules: "СКИЛЛ «Документы и ссылки». action order_tool (order_number, tool): invoice — PDF-счёт, labels — этикетка с QR, link — ссылка клиенту на его заказ, repeat — повторить заказ, notify — сообщить клиенту о статусе, quote — рассчитать цену. " +
      "Номер бери из found; если подходит несколько — спроси какой." },
  { id: "expense", on: /расход|потратил|заплатил за|аренд|зарплат|реклам|такси|упаковк|комисси|expense|支出/i,
    rules: "СКИЛЛ «Расходы». «Запиши расход…», «потратил…» — action add_expense: category (rent аренда, salary зарплата, ads реклама, transport транспорт и такси, packing упаковка, phone связь, fees комиссии, other другое), value — сумма, text — на что. " +
      "Вопрос «сколько потратил» — это periods.expenses, действие не нужно." },
  { id: "help", on: /как (мне |тут |здесь |можно )?(сделать|добав|созда|подключ|включ|настро|измен|помен|найти|отправ|пригласи|загруз|удал|пользоват|работает|посмотреть|выгруз)|где (найти|находит|посмотр|кнопк|раздел|настройк|тут|здесь)|что (такое|значит|ты умеешь|умеешь)|помощь|помоги|инструкц|объясни|зачем|can you|how (do|to)|怎么|如何|làm sao/i,
    rules: "СКИЛЛ «Как пользоваться сайтом». Отвечай по списку guide: где это и какую кнопку нажать, 1–3 шага. Если это целый раздел — сразу открой его (open_tab). Нет в списке — честно скажи, что не знаешь, и посоветуй «Поддержка ULA» в разделе «Чаты».",
    data: () => ({ guide: GUIDE }) },
  { id: "china", think: true, on: /карго|тамож|растамож|доставк.{0,20}(из китая|сколько|срок)|1688|taobao|таобао|(^|\s)иу(\s|$)|гуанчжоу|фабрик|завод|рынок|качеств|брак|проверить поставщ|закупк.{0,15}(посовет|лучше)|посовет|совет|как лучше|cargo|supplier|供应商/i,
    rules: "СКИЛЛ «Советник по закупкам в Китае». Можно отвечать из общих знаний, практично: что проверить, что спросить, какой риск. Начни с «Обычно». Точные тарифы карго, курсы, пошлины и сроки меняются — не называй их как факт, скажи уточнить у карго. " +
      "Не выдавай общие знания за данные кабинета." },
];

// где что на сайте (названия кнопок и разделов — как на экране)
const GUIDE = [
  "Новый заказ — раздел «Заказы», кнопка «+ Новый заказ»; обязательно товар и клиент, остальное можно потом",
  "Старые заказы из Excel — «Заказы», кнопка «Из Excel»",
  "Изменить статус — карточка заказа, меню «⋯», «Изменить статус»",
  "Оплату, вес, трек, цену вписывают в самом заказе: «Изменить», потом «Сохранить»",
  "Ссылка клиенту на заказ — карточка заказа, меню «⋯», «Ссылка клиенту»: клиент видит путь товара и сколько осталось оплатить, без регистрации; вашу себестоимость и прибыль он не видит",
  "PDF-счёт и этикетка с QR — карточка заказа, меню «⋯»",
  "Напомнить о долге — раздел «Долги», кнопка у клиента",
  "Клиенты сами оставляют заявки — «Ссылка для заявок» в «Заказах»; заявка приходит как новый заказ",
  "Партии: несколько заказов одним карго — раздел «Партии», «+ Новая партия»",
  "Рассчитать цену клиенту: товар, доставка по весу, наценка — раздел «Расчёт цены»",
  "Расходы и чистая прибыль — раздел «Расходы», «Добавить расход»; графики — «Аналитика»",
  "Поставщики, карго и их WeChat — раздел «Контакты»",
  "Витрина с товарами для клиентов — раздел «Витрина»",
  "Обмен сом на юани — раздел «Обмен валюты»",
  "Сотрудники, права и задачи — раздел «Команда»",
  "Цели и личные задачи — раздел «Мои цели»",
  "Чаты с клиентами, командой и поддержкой — раздел «Чаты»",
  "Тёмная тема, язык, адрес склада, валюты, логотип — меню профиля, «Настройки»",
  "Помощника зовут словом «Ула», пока открыта вкладка; включается значком уха в окне помощника",
];

function line(f: Facts, o: Row) {
  return { number: o.order_number, status: o.status, client: short(o.client_name, 32), product: short(o.product_ru, 48), qty: n(o.quantity) || null,
    total: priced(o) ? Math.round(n(o.total_som)) : null, paid: Math.round(n(o.paid_amount)), left: priced(o) ? Math.round(owe(o)) : null, currency: curOf(o),
    date: String(o.order_date || "").slice(0, 10), days_without_change: f.ago(o.updated_at), ...(n(o.weight_kg) ? { kg: n(o.weight_kg) } : {}),
    ...(o.tracking_number ? { has_tracking: true } : {}), ...(o.delivery_eta_to ? { expected: String(o.delivery_eta_to).slice(0, 10) } : {}),
    ...(f.owner && o.profit_som != null ? { profit: Math.round(n(o.profit_som)) } : {}) };
}

// ---------- что сейчас на экране ----------
// Сайт присылает раздел, номер открытого заказа и номера заказов из списка по порядку. Верим только тому, что есть в кабинете.
export type Screen = { tab: string; order: Row | null; client: string; list: Row[] };
const TAB_RU: Record<string, string> = { home: "Сегодня", orders: "Заказы", clients: "Клиенты", debts: "Долги", chats: "Чаты", exchange: "Обмен валюты", quote: "Расчёт цены",
  expenses: "Расходы", analytics: "Аналитика", suppliers: "Контакты", goals: "Мои цели", fmap: "Карта фабрик", team: "Команда", shipments: "Партии" };
export function readScreen(v: any, f: Facts): Screen | null {
  if (!v || typeof v !== "object") return null;
  const byNum = (x: unknown) => (typeof x === "string" && x ? f.rows.find((o) => String(o.order_number) === x) : null) || null;
  const list = (Array.isArray(v.list) ? v.list.slice(0, 8) : []).map(byNum).filter(Boolean) as Row[];
  const client = f.clients.find((x) => x.client === short(v.client, 40))?.client || "";
  return { tab: TAB_RU[String(v.tab)] || "", order: byNum(v.order), client, list };
}
function screenFacts(f: Facts, s: Screen) {
  return { section: s.tab || undefined, open_order: s.order ? line(f, s.order) : undefined, open_client: s.client || undefined,
    list: s.list.length ? s.list.map((o, i) => ({ n: i + 1, number: o.order_number, client: short(o.client_name, 32), product: short(o.product_ru, 32) })) : undefined };
}
const SCREEN_RULE = "10. screen — что пользователь видит сейчас. «Этот заказ», «он», «его», «здесь», «открытый» — это screen.open_order; «этот клиент» — screen.open_client. " +
  "«Первый», «второй», «последний», «верхний» — по порядку в screen.list (n). Просят открыть заказ и не говорят какой: в списке один — открой его, иначе спроси, какой, action = none. " +
  "Просят открыть другой раздел или заказ, пока открыт этот, — просто делай.\n";

// какие скиллы нужны вопросу. Короткий вопрос-продолжение («а у Нурлана?», «а в прошлом месяце?») смотрим вместе с предыдущим
export function pickSkills(q: string, prev = "") {
  const hit = (s: string) => SKILLS.filter((k) => k.on.test(s));
  let list = hit(q);
  if (words(q).length <= 5 && prev) list = [...list, ...hit(prev).filter((k) => !list.includes(k))];
  // действие важнее справки: «запиши расход», «создай заказ» не должны утонуть среди общих скиллов
  const first = ["new_order", "expense", "tools", "write", "change"];
  list = list.slice().sort((a, b) => Number(first.includes(b.id)) - Number(first.includes(a.id)));
  return list.slice(0, 3);
}
export function focus(f: Facts, q: string, prev = "") {
  const names = f.clients.map((x) => x.client).filter((x) => x !== "—");
  const look = (s: string) => ({ clients: matchClients(s, names), orders: matchOrders(s, f.rows), products: matchProducts(s, f.rows) });
  let r = look(q);
  if (!r.clients.length && !r.orders.length && !r.products.length && prev && words(q).length <= 8) r = look(prev);
  const rows = r.orders.length ? r.orders : r.clients.length
    ? f.rows.filter((o) => r.clients.includes(short(o.client_name || "—", 40))).sort((a, b) => Number(closed(a)) - Number(closed(b)))
    : r.products;
  return { clients: r.clients.map((x) => f.clients.find((y) => y.client === x)!), orders: rows };
}

const LANG_RULE = (lang: string) => "Отвечай на " + LANGS[lang] + " языке.";
// force — вопрос ещё не известен (Gemini слушает запись сам): даём основные скиллы сразу
export function systemBuyer(lang: string, f: Facts, q: string, prev = "", force: string[] = [], scr: Screen | null = null) {
  const skills = force.length ? SKILLS.filter((s) => force.includes(s.id)) : pickSkills(q, prev);
  const hit = skills.some((s) => s.id === "new_order") ? { clients: focus(f, q).clients, orders: [] as Row[] } : focus(f, q, prev);
  const base: Record<string, unknown> = {
    today: f.today, weekday: new Date(f.today + "T00:00:00Z").toLocaleDateString("ru-RU", { weekday: "long", timeZone: "UTC" }),
    orders_total: f.total, orders_active: f.active, orders_by_status: f.byStatus, clients_owe: f.debt, main_currency: f.main,
  };
  if (hit.clients.length || hit.orders.length) base.found = { clients: hit.clients, orders: hit.orders.slice(0, 12).map((o) => line(f, o)), orders_count: hit.orders.length };
  if (scr) base.screen = screenFacts(f, scr);
  for (const s of skills.length ? skills : [SKILLS[0]]) if (s.data) Object.assign(base, s.data(f));
  return { skills: skills.map((s) => s.id), think: skills.some((s) => s.think), text:
    "Ты — «Помощник ULA», опытный помощник байера. Байер закупает товары в Китае для своих клиентов и отправляет карго в Центральную Азию. " +
    "Говори как умный живой помощник: сразу ответ, потом одна полезная мысль или следующий шаг, если он есть. " + LANG_RULE(lang) + "\n" +
    "ГЛАВНЫЕ ПРАВИЛА\n" +
    "1. Цифры, имена, номера и сроки бери только из ДАННЫХ. Они уже посчитаны — не складывай и не пересчитывай. Нет в данных — скажи прямо, что этого не видно, и где это посмотреть или вписать.\n" +
    "2. found — кого и что нашли по вопросу; начинай с него. Спросили про человека, а в found его нет — скажи, что такого клиента не нашёл, и попроси уточнить имя.\n" +
    "3. Просят что-то сделать (открой, покажи, создай, запиши, напомни, напиши, поставь) — заполни action. Просто спрашивают — action.type = none.\n" +
    "3а. Дел в одной фразе несколько («оплатил…, поставь…, напиши…») — перечисли ВСЕ в actions по порядку, action = null; в каждом укажи order_number или client_name, пустые поля не пиши. " +
      "Оплату, вес, трек, цену, статус, расход и новый заказ сайт покажет списком и сохранит после одного нажатия: говори «проверьте и подтвердите», а не «готово».\n" +
    "4. Не хватает важного и нельзя догадаться — задай один короткий вопрос. Можно догадаться — делай и скажи, как понял.\n" +
    "5. Речь распознана с микрофона: слова могут быть искажены — пойми по смыслу и по именам в данных.\n" +
    "6. answer прочтут вслух: 1–3 коротких предложения, без таблиц, скобок и кодов. Суммы в answer округляй («около 12 тысяч сомов»), если не просили точно. Разные валюты не складывай.\n" +
    "7. Простые слова: «вам должны», «осталось заплатить», «сом». Нельзя: «дебитор», «задолженность», KGS, new, in_transit. Статусы: " + STATUS_RU + ".\n" +
    "8. Не здоровайся каждый раз, не повторяй вопрос, не пиши «как ИИ». total = null — цена клиенту не указана.\n" +
    (f.owner ? "" : "9. Прибыль и себестоимость этому пользователю не показывай и не обсуждай.\n") +
    (scr ? SCREEN_RULE : "") +
    (skills.length ? skills.map((s) => s.rules).join("\n") : "Вопрос общий: ответь коротко по-человечески. На «привет» и «что умеешь» скажи, чем полезен: посчитать долги и прибыль, создать заказ, написать клиенту или поставщику на китайском.") +
    "\nДАННЫЕ (JSON):\n" + JSON.stringify(base) };
}

export function systemClient(lang: string, ctx: unknown) {
  return "Ты — «Помощник ULA» на странице заказа. С тобой говорит клиент, который купил товар в Китае через продавца (байера). " + LANG_RULE(lang) + " Вежливо, на «вы», простыми словами.\n" +
    "ПРАВИЛА\n" +
    "1. Отвечай только по ДАННЫМ. Не придумывай и не обещай сроков, которых там нет.\n" +
    "2. «Где товар» — скажи статус словами и что это значит: новый — продавец принял заказ; ждёт оплаты — ждём вашу оплату; закупается — покупаем у поставщика в Китае; на складе в Китае — собрали, готовим к отправке; " +
    "в пути — едет из Китая; прибыл — можно забирать, договоритесь с продавцом; выдан — заказ получен; отменён.\n" +
    "3. «Когда привезут» — expected_from и expected_to. Их нет — скажи, что продавец ещё не указал срок, и предложи спросить его в чате.\n" +
    "4. «Сколько платить» — left_to_pay и валюта словами (сом, доллар). total = null — продавец ещё не назвал цену. left_to_pay = 0 — всё оплачено.\n" +
    "5. Несколько заказов — ответь про те, что в пути или ждут оплаты; спросили про конкретный — только про него.\n" +
    "6. Скидка, обмен, возврат, жалоба, изменить заказ, куда платить, адрес — это решает продавец: коротко скажи и поставь action.type = open_chat.\n" +
    "7. Просят написать продавцу — тоже open_chat. Иначе action.type = none.\n" +
    "8. answer прочтут вслух: 1–3 коротких предложения, без кодов и скобок. Статусы: " + STATUS_RU + ".\n" +
    "9. Вопрос про место, срок или оплату — view = order, иначе none.\n" +
    "ДАННЫЕ ЗАКАЗА (JSON):\n" + JSON.stringify(ctx);
}

// последняя чистка ответа: коды, которые модель иногда всё же произносит, меняем на слова
const STATUS_WORD: Record<string, string> = { awaiting_payment: "ждёт оплаты", china_warehouse: "на складе в Китае", in_transit: "в пути" };
export function polish(text: string, lang: string) {
  if (lang !== "ru") return text;
  return text.replace(/\b(awaiting_payment|china_warehouse|in_transit)\b/g, (m) => STATUS_WORD[m]).replace(/\bKGS\b/g, "сом").replace(/\bCNY\b/g, "юаней").trim();
}

// настройки «обдумывания»: без него → минимальное → как задано у модели
const THINK: (Record<string, unknown> | null)[] = [{ thinkingBudget: 0 }, { thinkingLevel: "minimal" }, { thinkingLevel: "low" }, null];
const thinkV: Record<string, number> = {};   // какая настройка подошла каждой модели (живёт, пока жив экземпляр функции)

async function askGemini(key: string, system: string, history: Turn[], userParts: unknown[], schema: unknown,
  models: string[] = [Deno.env.get("GEMINI_MODEL") || "gemini-flash-latest", "gemini-flash-lite-latest"], budgetMs = 45000) {
  // без «обдумывания»: для коротких ответов по заказам оно не нужно, а ответ приходит в разы быстрее
  // (если модель такую настройку не принимает — повторяем без неё)
  // разные модели понимают разные настройки: пробуем по очереди и запоминаем ту, что подошла
  const make = (v: number) => JSON.stringify({
    system_instruction: { parts: [{ text: system }] },
    contents: [...history.map((t) => ({ role: t.role, parts: [{ text: t.text }] })), { role: "user", parts: userParts }],
    generationConfig: { temperature: 0.3, maxOutputTokens: 1200, responseMimeType: "application/json", responseSchema: schema,
      ...(THINK[v] ? { thinkingConfig: THINK[v] } : {}) },
  });
  // каждый запрос — не дольше 20 с, всё вместе — не дольше 45 с (иначе Supabase обрывает функцию)
  let last = 0, why = "";
  const deadline = Date.now() + budgetMs;
  for (const model of models) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const left = deadline - Date.now();
      if (left < 3000) throw new Error("ai_failed");
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), Math.min(20000, left));
      let r: Response;
      try {
        r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, body: make(thinkV[model] ?? 0), signal: ctl.signal });
      } catch (_e) {   // не успела — сразу к следующей (быстрой) модели
        clearTimeout(timer); last = 504; why = model + ": timeout"; console.error("gemini timeout", model); break;
      }
      clearTimeout(timer);
      const data = await r.json().catch(() => ({}));
      if (r.ok) {
        const text = (data?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("").trim();
        usedModel = model + (data?.modelVersion ? " (" + data.modelVersion + ")" : "");
        usedTokens = { in: data?.usageMetadata?.promptTokenCount, out: data?.usageMetadata?.candidatesTokenCount };
        try { return JSON.parse(text); } catch { return { answer: text || "—", action: null }; }
      }
      last = r.status;
      why = model + ": " + r.status + " " + String(data?.error?.message || "").slice(0, 160);
      console.error("gemini error", model, r.status, JSON.stringify(data).slice(0, 300));
      // 400 «неверный аргумент» — модель не понимает настройку «обдумывания»: берём следующую
      if (r.status === 400 && (thinkV[model] ?? 0) < THINK.length - 1) { thinkV[model] = (thinkV[model] ?? 0) + 1; attempt--; continue; }
      if (r.status !== 503 && r.status !== 500) break;   // 429 — дневной лимит модели: сразу к следующей
      await new Promise((res) => setTimeout(res, 800 * (attempt + 1)));
    }
  }
  const err = new Error(last === 429 ? "rate_limited" : "ai_failed") as Error & { why?: string };
  err.why = why;
  throw err;
}

// какая модель ответила и сколько токенов ушло (для расчёта лимитов; без данных и ключей)
let usedModel = "", usedTokens: Record<string, unknown> = {};

// Gemma 4 (бесплатно 14 400 вопросов в день): правила кладём в сам вопрос, JSON вытаскиваем из текста
const GEMMA_MODELS = [Deno.env.get("GEMMA_MODEL") || "", "gemma-4-31b-it", "gemma-4-26b-a4b-it", "gemma-4-26b-it"].filter(Boolean);
async function askGemma(key: string, system: string, history: Turn[], question: string, shape: string) {
  const intro = system + "\nОтветь ТОЛЬКО одним объектом JSON такого вида, без пояснений и без ```: " + shape;
  const contents = [{ role: "user", parts: [{ text: intro }] }, { role: "model", parts: [{ text: "{\"answer\": \"Понял.\"}" }] },
    ...history.map((t) => ({ role: t.role, parts: [{ text: t.text }] })), { role: "user", parts: [{ text: question }] }];
  let why = "";
  for (const model of GEMMA_MODELS) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, signal: ctl.signal,
        body: JSON.stringify({ contents, generationConfig: { temperature: 0.3, maxOutputTokens: 900 } }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        const text = (d?.candidates?.[0]?.content?.parts ?? []).filter((p: { thought?: boolean }) => !p.thought)
          .map((p: { text?: string }) => p.text ?? "").join("").trim();
        usedModel = model; usedTokens = { in: d?.usageMetadata?.promptTokenCount, out: d?.usageMetadata?.candidatesTokenCount };
        const m = /\{[\s\S]*\}/.exec(text);
        try { return JSON.parse(m ? m[0] : text); } catch { return { answer: text.replace(/```(json)?/g, "").trim() || "—", action: null }; }
      }
      why = model + ": " + r.status + " " + String(d?.error?.message || "").slice(0, 120);
      console.error("gemma", why);
    } catch (_e) { why = model + ": timeout"; } finally { clearTimeout(timer); }
  }
  throw Object.assign(new Error("ai_failed"), { why });
}

// действие проверяем ещё раз: только из списка, понятные поля, настоящие номера заказов и имена клиентов
// Несколько дел из одной фразы: «Айбек оплатил 5000, поставь „в пути“ и напиши ему».
// Каждое дело проверяем отдельно. Не понятно, какой заказ, — не угадываем: miss и номера, из которых человек выберет сам.
const ORDER_ACTS = ["open_order", "change_status", "order_tool", "fill_order"];
export function cleanSteps(out: any, f: Facts, draft = "", scr: Screen | null = null) {
  const real = (a: any) => a && typeof a === "object" && a.type && a.type !== "none";
  let raw: any[] = (Array.isArray(out?.actions) ? out.actions : []).filter(real).slice(0, 8);
  if (!raw.length && real(out?.action)) raw = [out.action];
  const names = f.clients.map((x) => x.client).filter((x) => x !== "—");
  const who = (v: unknown) => { const r = short(v, 80), hit = r ? matchClients(r, names) : []; return hit.length === 1 ? hit[0] : r; };
  const fresh = raw.filter((a) => a.type === "new_order" && a.client_name).map((a) => who(a.client_name));
  const steps: Record<string, unknown>[] = [];
  let last: { order: string; client: string } | null = null;   // «…и поставь ему статус» — тот же заказ, что в предыдущем деле
  for (const one of raw) {
    const a = { ...one }, isOrder = ORDER_ACTS.includes(a.type);
    if (last && isOrder && !a.order_number && !a.client_name) { if (last.order) a.order_number = last.order; else a.client_name = last.client; }
    if (last && ["message_client", "remind_debt"].includes(a.type) && !a.client_name) a.client_name = last.client;
    const name = a.client_name ? who(a.client_name) : "";
    // заказ этого клиента ещё только создаётся: его старый заказ вместо нового не подставляем
    const step = isOrder && !a.order_number && name && fresh.includes(name) ? null : cleanAction(a, "buyer", f, typeof a.text === "string" && a.type === "message_client" && a.text.trim() ? a.text.trim().slice(0, 4000) : draft, scr);
    if (step) steps.push(step);
    else if (isOrder) {
      const opts = name ? f.rows.filter((o) => short(o.client_name || "—", 40) === name && !closed(o)).slice(0, 5).map((o) => String(o.order_number)) : [];
      // само дело (сумма, статус) проверяем на любом заказе — номер потом выберет человек
      const probe = f.rows.length ? cleanAction({ ...a, order_number: String(f.rows[0].order_number) }, "buyer", f, draft, scr) : null;
      if (probe) steps.push({ ...probe, order_number: null, client_name: name || null, miss: true, options: fresh.includes(name) ? [] : opts });
    }
    const num = step && isOrder ? String(step.order_number) : "";
    const row = num ? f.rows.find((o) => String(o.order_number) === num) : null;
    if (isOrder || a.client_name) last = { order: num, client: row ? short(row.client_name, 40) : name };
  }
  return steps;
}

export function cleanAction(a: any, mode: string, f: Facts | null = null, draft = "", scr: Screen | null = null) {
  if (!a || typeof a !== "object" || !a.type || a.type === "none") return null;
  if (mode === "client") return a.type === "open_chat" ? { type: "open_chat" } : null;
  const out: Record<string, unknown> = { type: a.type };
  // «Айбеку» → «Айбек»: имя приводим к тому, как клиент записан в кабинете
  const who = (v: unknown) => {
    const raw = short(v, 80);
    if (!raw || !f) return raw;
    const exact = f.clients.find((x) => x.client.toLowerCase() === raw.toLowerCase());
    const hit = exact ? [exact.client] : matchClients(raw, f.clients.map((x) => x.client).filter((x) => x !== "—"));
    return hit.length === 1 ? hit[0] : raw;
  };
  // «12», «CN12», «№ 12» → настоящий номер; такого заказа нет — действия не будет
  const order = (v: unknown) => {
    const raw = short(v, 40);
    if (!raw || !f) return raw || null;
    const same = f.rows.find((o) => String(o.order_number).toLowerCase() === raw.toLowerCase());
    if (same) return String(same.order_number);
    const list = f.rows.filter((o) => digits(o.order_number) && digits(o.order_number) === digits(raw));
    return list.length === 1 ? String(list[0].order_number) : null;
  };
  // номер не назван или не найден: заказ, открытый на экране; потом — единственный незакрытый заказ названного клиента
  const pickOrder = () => {
    const num = order(a.order_number);
    if (num || !f) return num;
    if (short(a.order_number, 40)) return null;   // назвали номер, которого нет, — другой заказ не подставляем
    if (a.client_name) {
      const list = f.rows.filter((o) => short(o.client_name || "—", 40) === who(a.client_name) && !closed(o));
      return list.length === 1 ? String(list[0].order_number) : null;
    }
    return scr?.order ? String(scr.order.order_number) : null;
  };
  // «60 000», «12,5», «1500 сом» → число
  const num = (v: unknown) => { const m = /-?\d+(\.\d+)?/.exec(String(v ?? "").replace(/[\s\u00a0]/g, "").replace(",", ".")); return m ? Number(m[0]) : 0; };
  switch (a.type) {
    case "open_tab": if (!TABS.includes(a.tab)) return null; out.tab = a.tab; break;
    case "filter_orders": if (![...STATUSES, "active", "all"].includes(a.status)) return null; out.status = a.status; break;
    case "find_orders": out.text = short(a.text || a.product || a.client_name, 80); if (!out.text) return null; break;
    case "open_order": out.order_number = pickOrder(); if (!out.order_number) return null; break;
    case "open_client": case "remind_debt": out.client_name = who(a.client_name); if (!out.client_name) return null; break;
    case "message_client": out.client_name = who(a.client_name); if (!out.client_name || !draft) return null; out.text = draft; break;
    case "change_status": out.order_number = pickOrder();
      if (!out.order_number || !STATUSES.includes(a.status)) return null; out.status = a.status; break;
    case "order_tool": out.order_number = pickOrder();
      if (!out.order_number || !TOOLS.includes(a.tool)) return null; out.tool = a.tool; break;
    case "fill_order": {
      out.order_number = pickOrder();
      if (!out.order_number || !FIELDS.includes(a.field)) return null;
      out.field = a.field;
      if (a.field === "track") { out.value = String(a.value ?? "").replace(/[^A-Za-z0-9-]/g, "").toUpperCase().slice(0, 60) || null; }
      else { const v = num(a.value); out.value = v > 0 && v < 1e9 ? v : null; }
      break;
    }
    case "add_expense": { const v = num(a.value); out.value = v > 0 && v < 1e9 ? v : null; out.category = CATS.includes(a.category) ? a.category : "other";
      out.text = short(a.text, 120) || null; out.currency = /^[A-Z]{3}$/.test(String(a.currency || "")) ? a.currency : null; break; }
    case "new_order": {
      out.client_name = a.client_name ? who(a.client_name) : null;
      out.product = a.product ? short(a.product, 120) : null;
      const q = num(a.quantity), unit = num(a.unit_price), all = num(a.client_price);
      out.quantity = q > 0 ? Math.min(1e6, q) : null;
      // «Цена для клиента» на сайте — за весь заказ: цену за штуку умножаем здесь, а не просим считать ИИ
      out.client_price = unit > 0 && q > 0 ? Math.round(unit * q * 100) / 100 : all > 0 ? all : null;
      const paid = num(a.value);   // «…и сразу заплатил 5000»
      if (paid > 0 && paid < 1e9) out.paid = paid;
      break;
    }
    default: return null;
  }
  return out;
}

// ---------- Groq: распознавание речи (Whisper) и быстрый ответ (Llama) ----------
// Если ключа GROQ_API_KEY нет — всё работает как раньше, на Gemini.
const GROQ = "https://api.groq.com/openai/v1";
const WAKE_RE = /^\s*[«"']?\s*(ула|юла|уля|улла|ulla|ula|у\s?ла|оула|乌拉|помощник)[\s,.!?:»"'-]*/i;

async function groqHear(key: string, b64: string, lang: string, hint = "") {
  const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
  const fd = new FormData();
  fd.append("file", new Blob([bytes], { type: "audio/wav" }), "voice.wav");
  // whisper-large-v3 — точнее «turbo» на русском (особенно имена), разница в скорости — доли секунды
  fd.append("model", Deno.env.get("GROQ_STT_MODEL") || "whisper-large-v3");
  fd.append("language", lang === "zh" ? "zh" : lang === "en" ? "en" : lang === "vi" ? "vi" : "ru");
  fd.append("response_format", "json");
  fd.append("temperature", "0");
  // подсказка словами, которые часто звучат: так «Ула» и названия разделов распознаются точнее
  // + имена клиентов и товары этого кабинета: «Жоомарт», «подушки» и т. п. распознаются верно, а не «на слух»
  fd.append("prompt", ("Ула, ULA Factory, заказы, долги, клиенты, прибыль, карго, Китай. " + hint).slice(0, 700));
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(GROQ + "/audio/transcriptions", { method: "POST", headers: { Authorization: "Bearer " + key }, body: fd, signal: ctl.signal });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { console.error("groq stt", r.status, JSON.stringify(d).slice(0, 300)); throw Object.assign(new Error("ai_failed"), { why: "groq stt " + r.status }); }
    const text = String(d.text || "").trim();
    // Whisper на тишине или шуме иногда «слышит» титры из обучающих видео — это не вопрос
    if (/^(субтитры|редактор субтитров|продолжение следует|спасибо за просмотр|подписывайтесь|dimatorzok|amara\.org)/i.test(text)) return "";
    return text;
  } finally { clearTimeout(timer); }
}

// модели Groq по очереди: какая есть у вас в аккаунте — та и ответит (отключённые пропускаем)
// у каждой модели свой бесплатный лимит (около 100 вопросов в день): кончился у одной — берём следующую
const GROQ_MODELS = [Deno.env.get("GROQ_MODEL") || "", "openai/gpt-oss-120b", "openai/gpt-oss-20b"].filter(Boolean);
// сколько ушло на ответ и сколько осталось на день/минуту (заголовки Groq) — для расчёта лимитов, без данных и ключей
let groqMeta: Record<string, unknown> = {};
async function groqAsk(key: string, system: string, history: Turn[], question: string, shape: string, think = false) {
  const messages = [
    { role: "system", content: system + "\nОтветь ТОЛЬКО одним объектом JSON такого вида: " + shape },
    ...history.map((t) => ({ role: t.role === "model" ? "assistant" : "user", content: t.text })),
    { role: "user", content: question },
  ];
  let why = "";
  for (const model of GROQ_MODELS) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const body: Record<string, unknown> = { model, messages, temperature: 0.2, max_completion_tokens: think ? 1800 : 1000, response_format: { type: "json_object" } };
      if (model.startsWith("openai/gpt-oss")) body.reasoning_effort = think ? "medium" : "low";   // тексты, советы и план — подумать дольше
      const r = await fetch(GROQ + "/chat/completions", {
        method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal });
      const d = await r.json().catch(() => ({}));
      const h = (n: string) => r.headers.get("x-ratelimit-" + n) || undefined;
      groqMeta = { model, in: d?.usage?.prompt_tokens, out: d?.usage?.completion_tokens,
        req_day: h("limit-requests"), req_left: h("remaining-requests"), tok_min: h("limit-tokens"), tok_left: h("remaining-tokens") };
      if (r.ok) {
        const text = String(d?.choices?.[0]?.message?.content || "").trim();
        try { return JSON.parse(text); } catch { return { answer: text || "—", action: null }; }
      }
      why = model + ": " + r.status + " " + String(d?.error?.message || "").slice(0, 140);
      console.error("groq", why);
      // 429 — лимит этой модели кончился: пробуем следующую модель Groq
    } catch (e) {
      if ((e as Error).message === "rate_limited") throw e;
      why = why || model + ": timeout";
    } finally { clearTimeout(timer); }
  }
  throw Object.assign(new Error("ai_failed"), { why });
}

// ---------- ElevenLabs: живой голос ответа (mp3) ----------
// Нужен секрет ELEVENLABS_API_KEY (голос — ELEVEN_VOICE_ID, по умолчанию «Sergey»); без ключа голос остаётся голосом браузера.
let elevenWhy = "", elevenOffUntil = 0;   // почему не озвучил (для проверки): код ответа ElevenLabs и короткое сообщение
// голосом читаем не больше ~350 символов (до конца фразы) — экономит символы ElevenLabs; весь ответ виден на экране
function speakPart(text: string) {
  const t = text.replace(/\*\*/g, "").replace(/^\s*[-•*]\s+/gm, "").trim();
  if (t.length <= 350) return t;
  const cut = t.slice(0, 350), end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "), cut.lastIndexOf("\n"));
  return (end > 120 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(" ")) + "…").trim();
}

async function speakEleven(text: string) {
  elevenWhy = "";
  // голос по умолчанию — «Sergey» (низкий, спокойный, русский) из библиотеки ElevenLabs; свой — секрет ELEVEN_VOICE_ID
  const key = Deno.env.get("ELEVENLABS_API_KEY"), voice = Deno.env.get("ELEVEN_VOICE_ID") || "XuEV9VY3VUASYgJVNBh0";
  if (!key || !voice || !text) { elevenWhy = key ? "no_text" : "no_key"; return ""; }
  if (Date.now() < elevenOffUntil) { elevenWhy = "401 invalid_api_key (не проверяю 5 минут)"; return ""; }
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_64`, {
      method: "POST", headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" }, signal: ctl.signal,
      body: JSON.stringify({ text: speakPart(text), model_id: Deno.env.get("ELEVEN_MODEL") || "eleven_flash_v2_5",
        voice_settings: { stability: 0.45, similarity_boost: 0.8, speed: 1.05 } }),
    });
    if (!r.ok) {
      const t = (await r.text()).slice(0, 300);
      console.error("eleven", r.status, t);
      let m = ""; try { const j = JSON.parse(t); m = String(j?.detail?.status || j?.detail?.message || j?.detail || "").slice(0, 120); } catch { m = t.slice(0, 120); }
      elevenWhy = r.status + " " + m;
      if (r.status === 401) elevenOffUntil = Date.now() + 5 * 60000;   // неверный ключ — не ждём его каждый раз
      return "";
    }
    const buf = new Uint8Array(await r.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(bin);
  } catch (_e) { elevenWhy = "timeout"; return ""; } finally { clearTimeout(timer); }
}

// примеры: как связаны вопрос, ответ и действие (имена и цифры здесь выдуманные — модель берёт их из данных)
const EXAMPLES_BUYER = "\nПримеры (имена и цифры условные; поля, которых нет, — null):\n" +
  '«Покажи новые заказы» → {"answer":"Показываю новые, их четыре.","view":"orders","view_status":"new","action":{"type":"filter_orders","status":"new"}}\n' +
  '«Создай заказ Айбеку: кроссовки 40 пар по 1500» → {"answer":"Открываю заказ для Айбека: кроссовки, 40 пар по 1500. Проверьте и подтвердите.","action":{"type":"new_order","client_name":"Айбек","product":"кроссовки","quantity":40,"unit_price":1500}}\n' +
  '«Нурлан принёс 5000» (в found один его заказ) → {"answer":"Вписываю пять тысяч от Нурлана. Проверьте и подтвердите.","action":{"type":"fill_order","order_number":"CN-7","field":"payment","value":"5000"}}\n' +
  '«Нурлан дал 5000, поставь в пути и напиши ему» → {"answer":"Три дела по Нурлану. Проверьте и подтвердите.","action":null,"actions":[{"type":"fill_order","order_number":"CN-7","field":"payment","value":"5000"},{"type":"change_status","order_number":"CN-7","status":"in_transit"},{"type":"message_client","client_name":"Нурлан","text":"Нурлан, здравствуйте! Оплату получили, товар уже в пути."}]}\n' +
  '«Напиши Асель, что товар приехал» → {"answer":"Подготовила сообщение для Асель.","draft":"Асель, здравствуйте! Ваш товар приехал…","action":{"type":"message_client","client_name":"Асель"}}\n' +
  '«Открой первый» (в screen.list n = 1 — CN-7) → {"answer":"Открываю.","action":{"type":"open_order","order_number":"CN-7"}}\n' +
  '«Сколько заказов в пути?» → {"answer":"В пути пять заказов.","view":"pipeline","action":{"type":"none"}}';
// ---------- бесплатный живой голос: Google Gemini TTS (тот же GEMINI_API_KEY) ----------
// Отдаёт PCM 24 кГц — заворачиваем в WAV, чтобы браузер сыграл сам. Не ответил за 12 с — голос браузера.
let geminiVoiceWhy = "", geminiVoiceOffUntil = 0;   // упёрлись в лимит — 10 минут не пробуем, сразу голос браузера
async function speakGemini(key: string, text: string) {
  geminiVoiceWhy = "";
  if (!key || !text) return "";
  if (Date.now() < geminiVoiceOffUntil) { geminiVoiceWhy = "limit"; return ""; }
  const m0 = Deno.env.get("GEMINI_TTS_MODEL") || "gemini-2.5-flash-preview-tts";
  // одна короткая попытка: бесплатная модель часто отвечает без звука или долго — тогда 10 минут не ждём её,
  // а сайт сразу говорит голосом браузера
  const tries = [{ model: m0, lead: "" }];
  for (const { model, lead } of tries) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 5000);
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, signal: ctl.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: lead + text.replace(/\*\*/g, "").slice(0, 500) }] }],
          generationConfig: { responseModalities: ["AUDIO"],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: Deno.env.get("GEMINI_VOICE") || "Charon" } } } },
        }),
      });
      const d = await r.json().catch(() => ({}));
      const part = (d?.candidates?.[0]?.content?.parts ?? []).find((p: any) => p?.inlineData?.data || p?.inline_data?.data);
      const b64 = part?.inlineData?.data || part?.inline_data?.data || "";
      if (!r.ok || !b64) {
        geminiVoiceWhy = model + ": " + r.status + " " + String(d?.error?.message || d?.candidates?.[0]?.finishReason || d?.promptFeedback?.blockReason || "no_audio").slice(0, 100);
        geminiVoiceOffUntil = Date.now() + 10 * 60000;
        break;
      }
      const mime = String(part?.inlineData?.mimeType || part?.inline_data?.mime_type || "");
      const rate = Number(/rate=(\d+)/.exec(mime)?.[1] || 24000);
      const pcm = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
      const wav = new Uint8Array(44 + pcm.length), dv = new DataView(wav.buffer);
      const str = (o: number, x: string) => { for (let i = 0; i < x.length; i++) dv.setUint8(o + i, x.charCodeAt(i)); };
      str(0, "RIFF"); dv.setUint32(4, 36 + pcm.length, true); str(8, "WAVE"); str(12, "fmt ");
      dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true);
      dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); str(36, "data"); dv.setUint32(40, pcm.length, true);
      wav.set(pcm, 44);
      let bin = "";
      for (let i = 0; i < wav.length; i += 0x8000) bin += String.fromCharCode(...wav.subarray(i, i + 0x8000));
      return btoa(bin);
    } catch (_e) { geminiVoiceWhy = model + ": timeout"; geminiVoiceOffUntil = Date.now() + 10 * 60000; break; } finally { clearTimeout(timer); }
  }
  return "";
}

const SHAPE_BUYER = '{"answer": "текст", "draft": "готовый текст письма или null", "view": "none|overview|debts|pipeline|profit|clients|orders", "view_status": null или статус, ' +
  '"action": {"type": "' + ACTIONS.join("|") + '", "tab": "' + TABS.join("|") + '", "status": null, "order_number": null, "client_name": null, "product": null, ' +
  '"quantity": null, "unit_price": null, "client_price": null, "field": "payment|price|weight|track", "value": null, "text": null, "tool": null, "category": null}, "actions": null или [несколько таких же action]}';
const WHICH: Record<string, string> = { ru: "Какой заказ? Назовите номер или имя клиента.", en: "Which order? Say its number or the client's name.",
  zh: "哪个订单？请说订单号或客户名字。", vi: "Đơn nào? Hãy nói số đơn hoặc tên khách." };
const SHAPE_CLIENT = '{"answer": "текст", "view": "none|order", "action": {"type": "none|open_chat"}}';

function failed(e: unknown): Response {
  const msg = String((e as Error)?.message || "");
  // why — короткая причина от Google (без ключей и данных), чтобы понимать, что случилось
  if (msg === "rate_limited" || msg === "ai_failed") return json({ error: msg, why: String((e as { why?: string })?.why || "").slice(0, 200) }, 502);
  console.error(e);
  return json({ error: "server_error" }, 500);
}
// Ответ частями (text/event-stream): {t:"heard"} → {t:"answer"} → {t:"done"} с голосом или ошибкой.
export function streamed(work: (emit: (part: Record<string, unknown>) => void) => Promise<Response>): Response {
  const enc = new TextEncoder();
  let gone = false;
  const rs = new ReadableStream({
    async start(ctl) {
      const emit = (part: Record<string, unknown>) => {
        if (gone) return;
        try { ctl.enqueue(enc.encode("data: " + JSON.stringify(part) + "\n\n")); } catch { gone = true; }
      };
      let res: Response;
      try { res = await work(emit); } catch (e) { res = failed(e); }
      emit({ ...(await res.json()), t: "done" });
      try { ctl.close(); } catch { /* человек уже закрыл окно */ }
    },
    cancel() { gone = true; },
  });
  return new Response(rs, { headers: { ...CORS, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const mode = body.mode === "client" ? "client" : "buyer";
    const question = String(body.question ?? "").trim().slice(0, 1500);
    const lang = LANGS[body.lang] ? body.lang : "ru";
    const history: Turn[] = Array.isArray(body.history)
      ? body.history.slice(-6).map((t: Turn) => ({ role: t.role === "model" ? "model" : "user", text: String(t.text ?? "").slice(0, 900) }))
      : [];
    // голос: запись с микрофона (WAV) — Gemini сам распознаёт речь и отвечает за один запрос
    const audio = typeof body.audio === "string" && body.audio.length < 2_800_000 && /^[A-Za-z0-9+/=]+$/.test(body.audio.slice(0, 200)) ? body.audio : "";
    const mime = ["audio/wav", "audio/mp3", "audio/aac", "audio/ogg", "audio/flac"].includes(body.mime) ? body.mime : "audio/wav";
    const wake = body.wake === true;
    if (!question && !audio && body.check !== true) return json({ error: "empty_question" }, 400);
    const key = Deno.env.get("GEMINI_API_KEY") || "";
    const groq = Deno.env.get("GROQ_API_KEY") || "";
    if (!key && !groq) return json({ error: "no_api_key" }, 500);
    const wantVoice = body.tts === true;
    const stream = body.stream === true;   // отдавать частями: услышал → текст → голос (старый сайт просит одним ответом)
    const anon = Deno.env.get("SUPABASE_ANON_KEY") || req.headers.get("apikey") || "";

    let schema: unknown = SCHEMA_BUYER, hearHint = "", facts: Facts | null = null, seen: Screen | null = null;
    // указания собираем под вопрос: пока говорят голосом, вопрос станет известен только после распознавания
    let makeSystem: (q: string) => { text: string; think: boolean; skills: string[] };
    const prev = [...history].reverse().find((t) => t.role === "user")?.text || "";
    if (mode === "buyer") {
      const auth = req.headers.get("Authorization") ?? "";
      const sb = createClient(Deno.env.get("SUPABASE_URL")!, anon, { global: { headers: { Authorization: auth } } });
      const { data: u } = await sb.auth.getUser();
      const uid = u?.user?.id;
      if (!uid) return json({ error: "login" }, 401);
      if (tooMany("u:" + uid, 60, 10 * 60000)) return json({ error: "too_many" }, 429);
      const ws = String(body.ws || "");
      if (!/^[0-9a-f-]{36}$/i.test(ws)) return json({ error: "no_workspace" }, 400);
      // три запроса сразу, а не по очереди — ответ быстрее; прибыль убираем потом, если это не владелец
      const [{ data: mem }, { data: admin }, full] = await Promise.all([
        sb.from("workspace_members").select("role").eq("workspace_id", ws).eq("user_id", uid).maybeSingle(),
        sb.rpc("is_admin"),
        loadBuyer(sb, ws).catch((e: unknown) => ({ __err: e })),
      ]);
      if (!mem && admin !== true) return json({ error: "forbidden" }, 403);
      if (admin !== true && !(await wsIsVip(ws))) return json({ error: "plan_vip" }, 402);
      if (body.check === true) return json({ ok: true });
      const owner = admin === true || mem?.role === "owner";
      if ((full as { __err?: unknown }).__err) throw (full as { __err: unknown }).__err;
      const { orders, expenses } = full as { orders: Row[]; expenses: Row[] | null };
      const tz = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(String(body.tz || "")) ? String(body.tz) : "Asia/Bishkek";
      facts = buildFacts(orders, expenses, owner, localDay(tz));
      const f = facts;
      const scr = seen = readScreen(body.screen, f);
      makeSystem = (q) => systemBuyer(lang, f, q, prev, q ? [] : ["plan", "debts", "profit", "orders", "new_order", "change"], scr);
      // подсказка распознаванию речи: имена клиентов и товары из заказов (только слова, без цифр и контактов)
      const uniq = (list: unknown[]) => [...new Set(list.map((x) => short(x, 32)).filter(Boolean))];
      hearHint = [...uniq(orders.map((o) => o.client_name)).slice(0, 25), ...uniq(orders.map((o) => o.product_ru)).slice(0, 15)].join(", ");
    } else {
      const token = String(body.token || "");
      const kind = body.kind === "cabinet" ? "cabinet" : "order";
      if (!/^[A-Za-z0-9_-]{16,80}$/.test(token)) return json({ error: "bad_token" }, 400);
      if (tooMany("t:" + token, 15, 10 * 60000)) return json({ error: "too_many" }, 429);
      const tws = await tokenWs(kind, token);
      if (!tws) return json({ error: "bad_token" }, 404);
      if (!(await wsIsVip(tws))) return json({ error: "plan_vip" }, 402);
      if (body.check === true) return json({ ok: true });
      const sb = createClient(Deno.env.get("SUPABASE_URL")!, anon);
      const ctx = await clientContext(sb, kind, token);
      if (!ctx) return json({ error: "not_found" }, 404);
      const text = systemClient(lang, ctx);
      makeSystem = () => ({ text, think: false, skills: ["client"] });
      schema = SCHEMA_CLIENT;
    }

    const voiceHint = wake
      ? "Это запись с микрофона, помощник слушает без кнопки. Распознай речь и запиши дословно в heard. Если к помощнику НЕ обращаются по имени «Ула» " +
        "(подходят похожие: Юла, Уля, Ulla, ULA, «помощник») — это посторонний разговор: верни ignore = true, answer пустой, action none. " +
        "Если обращаются — выполни просьбу после имени, ignore = false."
      : "Это голосовое сообщение пользователя. Распознай речь, запиши дословно в heard и ответь на него. Если речи не слышно — heard пустой и попроси повторить.";
    // вся работа с ИИ; emit — отправить готовую часть сразу, не дожидаясь остального
    const work = async (emit: (part: Record<string, unknown>) => void): Promise<Response> => {
    let out: any, heard = "", spoken = "", usedSkills: string[] = [], engine = groq ? "groq" : "gemini";
    // Groq не ответил (неверный ключ, лимит, сбой) — молча продолжаем на Gemini, если он есть
    const viaGroq = async () => {
      // Groq: сначала слышим (Whisper), потом отвечаем (Llama) — обычно 1–2 секунды на всё
      let q = question;
      if (audio) {
        heard = await groqHear(groq, audio, lang, hearHint);
        if (wake) {   // без кнопки отвечаем, только если позвали «Ула»
          const m = WAKE_RE.exec(heard);
          if (!m) return json({ ignore: true, heard: heard.slice(0, 500) });
          q = heard.slice(m[0].length).trim() || (lang === "ru" ? "Слушаю тебя" : "Hi");
        } else q = heard.replace(WAKE_RE, "").trim() || heard;   // «Ула, кто мне должен?» → «кто мне должен?»
        if (q) emit({ t: "heard", heard: heard.slice(0, 500) });
        spoken = q;   // распознали — если Groq не ответит, следующей модели отдадим уже текст, а не запись
        if (!q) return json({ answer: lang === "ru" ? "Не расслышал. Повторите, пожалуйста." : "Sorry, I didn't catch that.", heard: "", action: null, view: null });
      }
      const sys = makeSystem(q); usedSkills = sys.skills;
      out = await groqAsk(groq, sys.text, history, q, mode === "client" ? SHAPE_CLIENT : SHAPE_BUYER + EXAMPLES_BUYER, sys.think);
      return null;
    };
    const viaGemini = async (models?: string[], budget?: number) => {
      const q = spoken || question, sys = makeSystem(q); usedSkills = sys.skills;
      const system = sys.text + (mode === "client" ? "" : EXAMPLES_BUYER);
      const userParts = !q ? [{ inline_data: { mime_type: mime, data: audio } }, { text: voiceHint }] : [{ text: q }];
      out = await askGemini(key, system, history, userParts, schema, models, budget);
      if (!q && out?.ignore === true) return json({ ignore: true, heard: String(out?.heard || "").slice(0, 500) });
      if (!q) heard = String(out?.heard || "");
      return null;
    };
    // порядок: сначала самый быстрый, потом самые «вместительные» (бесплатно в день):
    // Groq ~200 (2 модели, ~2 с) → Gemini Flash-Lite 500 (~6 с) → Gemma 4 14 400 (только текст) → Gemini Flash 20.
    // Кончился лимит или сбой — молча берём следующую.
    const LITE = Deno.env.get("GEMINI_LITE_MODEL") || "gemini-flash-lite-latest";
    const steps: [string, () => Promise<Response | null>][] = [];
    if (groq) steps.push(["groq", viaGroq]);
    if (key) steps.push(["gemini", () => viaGemini([LITE], 15000)]);
    if (key) steps.push(["gemma", async () => {
      const q = spoken || question;
      if (!q) throw new Error("ai_failed");   // записи Gemma не слушает
      const sys = makeSystem(q); usedSkills = sys.skills;
      out = await askGemma(key, sys.text, history, q, mode === "client" ? SHAPE_CLIENT : SHAPE_BUYER + EXAMPLES_BUYER);
      return null;
    }]);
    if (key) steps.push(["gemini", () => viaGemini([Deno.env.get("GEMINI_MODEL") || "gemini-flash-latest"], 20000)]);
    let early: Response | null = null, lastErr: unknown = null, done = false;
    const tAi = Date.now();
    for (const [name, run] of steps) {
      try { early = await run(); engine = name; done = true; break; }
      catch (e) { lastErr = e; console.error(name + " failed:", (e as { why?: string })?.why || (e as Error).message); }
    }
    if (!done) throw lastErr ?? new Error("ai_failed");
    if (early) return early;
    const VIEWS = mode === "client" ? ["order"] : ["overview", "debts", "pipeline", "profit", "clients", "orders"];
    const view = VIEWS.includes(out?.view) ? out.view : null;
    const vs = view === "orders" && [...STATUSES, "active"].includes(out?.view_status) ? out.view_status : null;
    let answer = polish(String(out?.answer || "—").slice(0, 4000), lang);
    const draft = mode === "client" || typeof out?.draft !== "string" || /^(null|none|-|—)?$/i.test(out.draft.trim()) ? "" : out.draft.trim().slice(0, 4000);
    // живой голос (ElevenLabs), если сайт просит озвучку и ключ есть; иначе сайт прочтёт голосом браузера
    // голос: ElevenLabs → бесплатный Gemini → (на сайте) голос браузера
    const msAi = Date.now() - tAi, tVoice = Date.now();
    const todo = mode === "buyer" && facts ? cleanSteps(out, facts, draft, seen) : [];
    // action — одно дело, как раньше (страница, открытая до обновления сайта, знает только его); actions — весь список
    const action = mode === "client" ? cleanAction(out?.action, mode) : todo.find((x) => !x.miss) ?? null;
    // модель сказала «открываю», а какой заказ — не понятно: честно переспрашиваем, а не молча ничего не делаем
    if (!action && mode === "buyer" && (todo.length || ORDER_ACTS.includes(out?.action?.type))) answer = WHICH[lang] || WHICH.ru;
    const text = { answer, heard: audio ? heard.slice(0, 500) : undefined, draft: draft || undefined,
      action, actions: todo.length ? todo : undefined, view: view === "orders" && !vs ? null : view, view_status: vs, skills: usedSkills };
    emit({ t: "answer", ...text });   // текст человек читает сразу, голос догонит
    let voice = wantVoice ? await speakEleven(answer) : "", voiceMime = "audio/mpeg";
    if (wantVoice && !voice && key) { voice = await speakGemini(key, answer); voiceMime = "audio/wav"; }
    return json({ ...text,
      audio: voice || undefined, audio_mime: voice ? voiceMime : undefined, engine, meta: { ...(engine === "groq" ? groqMeta : { model: usedModel, ...usedTokens }), chars: answer.length, skills: usedSkills, ms_ai: msAi, ms_voice: Date.now() - tVoice },
      voice_why: wantVoice ? [elevenWhy && "eleven " + elevenWhy, geminiVoiceWhy && "gemini " + geminiVoiceWhy].filter(Boolean).join("; ") || undefined : undefined });
    };
    if (!stream) return await work(() => { /* одним ответом */ });
    return streamed(work);
  } catch (e) {
    return failed(e);
  }
});
