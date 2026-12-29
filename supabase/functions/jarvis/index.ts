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
// В Google Gemini уходят имена клиентов и цифры заказов. Телефоны, адреса, Telegram и ссылки — НЕ уходят.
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
const TABS = ["home", "orders", "clients", "debts", "chats", "exchange", "quote", "expenses", "analytics", "suppliers", "goals", "team", "shipments"];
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
async function buyerContext(sb: any, ws: string, owner: boolean) {
  const cols = "order_number, status, product_ru, quantity, client_name, client_currency, client_price, total_som, paid_amount, balance_som, " +
    (owner ? "profit_som, " : "") + "order_date, updated_at, weight_kg, tracking_number, source";
  const { data: rows, error } = await sb.from("orders").select(cols).eq("workspace_id", ws).order("order_date", { ascending: false }).limit(3000);
  if (error) throw error;
  const orders = rows || [];
  const month = new Date().toISOString().slice(0, 7);
  const byStatus: Record<string, number> = {};
  const money: Record<string, { due: number; paid: number; debt: number; profit?: number; profit_month?: number }> = {};
  const debtors: Record<string, { name: string; debt: Record<string, number>; orders: number; oldest: number }> = {};
  for (const o of orders) {
    byStatus[o.status] = (byStatus[o.status] || 0) + 1;
    if (o.status === "cancelled") continue;
    const c = o.client_currency || "KGS";
    const m = (money[c] ??= owner ? { due: 0, paid: 0, debt: 0, profit: 0, profit_month: 0 } : { due: 0, paid: 0, debt: 0 });
    if (o.client_price != null) m.due += n(o.total_som);
    m.paid += n(o.paid_amount);
    const bal = o.client_price != null ? Math.max(0, n(o.balance_som)) : 0;
    m.debt += bal;
    if (owner && o.profit_som != null) {
      m.profit! += n(o.profit_som);
      if (String(o.order_date).slice(0, 7) === month) m.profit_month! += n(o.profit_som);
    }
    if (bal > 0) {
      const k = String(o.client_name || "—");
      const d = (debtors[k] ??= { name: k, debt: {}, orders: 0, oldest: 0 });
      d.debt[c] = (d.debt[c] || 0) + bal;
      d.orders++;
      d.oldest = Math.max(d.oldest, days(o.order_date) || 0);
    }
  }
  for (const m of Object.values(money)) for (const k of Object.keys(m)) (m as any)[k] = Math.round((m as any)[k]);
  const row = (o: any) => [o.order_number, o.status, short(o.product_ru), n(o.quantity) || null, short(o.client_name, 32), o.client_currency,
    o.client_price == null ? null : Math.round(n(o.total_som)), Math.round(n(o.paid_amount)), o.client_price == null ? null : Math.round(n(o.balance_som)),
    String(o.order_date || "").slice(0, 10), days(o.updated_at), n(o.weight_kg) || null, o.tracking_number ? 1 : 0, o.source === "request" ? 1 : 0,
    ...(owner ? [o.profit_som == null ? null : Math.round(n(o.profit_som))] : [])];
  const active = orders.filter((o: any) => o.status !== "delivered" && o.status !== "cancelled");
  const done = orders.filter((o: any) => o.status === "delivered").slice(0, 30);
  return {
    today: new Date().toISOString().slice(0, 10),
    orders_total: orders.length,
    no_client_price: active.filter((o: any) => o.client_price == null).length,
    orders_by_status: byStatus,
    money_by_currency: money,
    debtors: Object.values(debtors).sort((a, b) => b.oldest - a.oldest || b.orders - a.orders).slice(0, 25)
      .map((d) => ({ client: d.name, debt: Object.fromEntries(Object.entries(d.debt).map(([k, v]) => [k, Math.round(v)])), orders: d.orders, oldest_days: d.oldest })),
    order_columns: ["number", "status", "product", "qty", "client", "currency", "client_total", "paid", "left_to_pay", "date", "days_since_change",
      "weight_kg", "has_tracking", "from_client_request", ...(owner ? ["profit"] : [])],
    active_orders: active.slice(0, 250).map(row),
    active_orders_not_shown: Math.max(0, active.length - 250),
    recent_delivered: done.map(row),
  };
}

// ---------- данные клиента по ссылке (без телефонов и адресов) ----------
function clientOrder(o: any) {
  if (!o) return null;
  return {
    number: o.order_number, product: short(o.product_ru, 80), qty: o.quantity, status: o.status, stage: o.track_stage || o.stage || null,
    currency: o.client_currency, total: o.price_set === false ? null : o.total_som, paid: o.paid_amount ?? o.paid_total, left_to_pay: o.price_set === false ? null : o.balance_som,
    date: o.order_date, eta_from: o.delivery_eta_from || null, eta_to: o.delivery_eta_to || null, shipped_at: o.shipped_at || null,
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
const SCHEMA_BUYER = {
  type: "OBJECT",
  properties: {
    heard: { type: "STRING", nullable: true },
    ignore: { type: "BOOLEAN", nullable: true },
    answer: { type: "STRING" },
    // какую панель с цифрами показать рядом с ответом (цифры считает сам сайт по заказам)
    view: { type: "STRING", enum: ["none", "overview", "debts", "pipeline", "profit", "clients", "orders"], nullable: true },
    view_status: { type: "STRING", enum: [...STATUSES, "active"], nullable: true },
    action: {
      type: "OBJECT", nullable: true,
      properties: {
        type: { type: "STRING", enum: ["none", "open_tab", "filter_orders", "open_order", "open_client", "new_order", "remind_debt"] },
        tab: { type: "STRING", enum: TABS, nullable: true },
        status: { type: "STRING", enum: [...STATUSES, "active", "all"], nullable: true },
        order_number: { type: "STRING", nullable: true },
        client_name: { type: "STRING", nullable: true },
        product: { type: "STRING", nullable: true },
        quantity: { type: "NUMBER", nullable: true },
        client_price: { type: "NUMBER", nullable: true },
      },
      required: ["type"],
    },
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

function systemBuyer(lang: string, owner: boolean, ctx: unknown) {
  return "Ты — «Помощник ULA», личный ассистент байера в программе ULA Factory (байер закупает товары в Китае для своих клиентов " +
    "и отправляет карго в Центральную Азию). Отвечай коротко и по делу, на " + LANGS[lang] + " языке, простыми словами, без жаргона. " +
    "Про заказы, клиентов, долги и деньги отвечай ТОЛЬКО по данным ниже; ничего не придумывай; если данных нет — так и скажи. " +
    "Статусы: " + STATUS_RU + ". Суммы в разных валютах не складывай. left_to_pay = null — цена для клиента не указана. " +
    "Говори словами, как люди: «вам должны», «долг», «никто вам не должен», «оплатил», «осталось заплатить»; " +
    "не говори «дебиторы», «задолженность», «кредиторская», «KGS» (говори «сом»). Статусы заказов называй словами " +
    "из списка выше, а не кодом (не «new», а «новый»). " +
    "Если у заказов не указана цена для клиента (no_client_price > 0), долг и прибыль по ним не считаются: когда спрашивают " +
    "про долги, оплату, прибыль или что делать — скажи об этом и посоветуй указать цену клиенту в этих заказах. " +
    "На «что сделать» назови 1–3 самых важных дела по данным: кому напомнить о долге, где нет цены, какие заказы давно без движения. " +
    (owner ? "" : "Прибыль этому пользователю не показывай. ") +
    "Можешь писать тексты: сообщение клиенту, письмо поставщику на китайском, перевод. " +
    "Если пользователь просит что-то открыть, показать, найти, создать заказ или напомнить о долге — заполни action: " +
    "open_tab (tab), filter_orders (status; active — все в работе), open_order (order_number как в данных), open_client (client_name), " +
    "new_order (client_name, product, quantity, client_price — что назвал пользователь), remind_debt (client_name из debtors). " +
    "Сам ничего не записываешь: сайт откроет форму, и пользователь подтвердит. В answer коротко скажи, что сделаешь. " +
    "Если действие не нужно — action.type = none. Номер заказа пиши как в данных. " +
    "Ответ будет прочитан вслух: пиши разговорно, 1–3 коротких предложения, без таблиц; цифры округляй. " +
    "Если вопрос про цифры — выбери панель view, сайт сам покажет плитки и графики: overview — общая картина по заказам, " +
    "debts — долги клиентов, pipeline — где заказы по этапам, profit — прибыль, clients — клиенты, orders — список заказов " +
    "в одном статусе (view_status). Иначе view = none.\n" +
    "ДАННЫЕ КАБИНЕТА (JSON):\n" + JSON.stringify(ctx);
}
function systemClient(lang: string, ctx: unknown) {
  return "Ты — «Помощник ULA» на странице заказа клиента. Клиент купил товар в Китае через байера (продавца). " +
    "Отвечай коротко, вежливо, на " + LANGS[lang] + " языке, простыми словами. Отвечай ТОЛЬКО по данным ниже: где сейчас товар, " +
    "когда ожидать, сколько оплачено и сколько осталось оплатить. Ничего не придумывай и не обещай сроков, которых нет в данных. " +
    "Статусы: " + STATUS_RU + ". total = null — продавец ещё не назвал цену. " +
    "Если вопрос не про данные (обмен, скидка, изменить заказ, жалоба) — посоветуй написать продавцу и поставь action.type = open_chat. " +
    "Иначе action.type = none. Ответ будет прочитан вслух: 1–3 коротких предложения. " +
    "Если спрашивают, где заказ, сколько платить или когда привезут — view = order (сайт покажет путь заказа), иначе none.\n" +
    "ДАННЫЕ ЗАКАЗА (JSON):\n" + JSON.stringify(ctx);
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

// действие проверяем ещё раз: только из списка и только понятные поля
function cleanAction(a: any, mode: string) {
  if (!a || typeof a !== "object" || !a.type || a.type === "none") return null;
  if (mode === "client") return a.type === "open_chat" ? { type: "open_chat" } : null;
  const out: Record<string, unknown> = { type: a.type };
  if (a.type === "open_tab") { if (!TABS.includes(a.tab)) return null; out.tab = a.tab; }
  else if (a.type === "filter_orders") { if (![...STATUSES, "active", "all"].includes(a.status)) return null; out.status = a.status; }
  else if (a.type === "open_order") { if (!a.order_number) return null; out.order_number = short(a.order_number, 40); }
  else if (a.type === "open_client" || a.type === "remind_debt") { if (!a.client_name) return null; out.client_name = short(a.client_name, 80); }
  else if (a.type === "new_order") {
    out.client_name = a.client_name ? short(a.client_name, 80) : null;
    out.product = a.product ? short(a.product, 120) : null;
    out.quantity = n(a.quantity) > 0 ? Math.min(1e6, n(a.quantity)) : null;
    out.client_price = n(a.client_price) > 0 ? n(a.client_price) : null;
  } else return null;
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
async function groqAsk(key: string, system: string, history: Turn[], question: string, shape: string) {
  const messages = [
    { role: "system", content: system + "\nОтветь ТОЛЬКО одним объектом JSON такого вида: " + shape },
    ...history.map((t) => ({ role: t.role === "model" ? "assistant" : "user", content: t.text })),
    { role: "user", content: question },
  ];
  let why = "";
  for (const model of GROQ_MODELS) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const body: Record<string, unknown> = { model, messages, temperature: 0.3, max_completion_tokens: 900, response_format: { type: "json_object" } };
      if (model.startsWith("openai/gpt-oss")) body.reasoning_effort = "low";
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

// примеры для Llama (Groq): когда заполнять action — иначе она отвечает словами и ничего не открывает
const EXAMPLES_BUYER = "\nПримеры (вопрос → JSON):\n" +
  '«Покажи новые заказы» → {"answer":"Показываю новые заказы.","view":"orders","view_status":"new","action":{"type":"filter_orders","status":"new"}}\n' +
  '«Открой долги» → {"answer":"Открываю долги.","view":"debts","view_status":null,"action":{"type":"open_tab","tab":"debts"}}\n' +
  '«Создай заказ Айбеку: кроссовки 40 пар по 1500» → {"answer":"Открываю новый заказ для Айбека — проверьте и сохраните.","view":"none","view_status":null,' +
  '"action":{"type":"new_order","client_name":"Айбек","product":"кроссовки","quantity":40,"client_price":1500}}\n' +
  '«Напомни Нурлану о долге» → {"answer":"Открываю напоминание для Нурлана.","view":"none","view_status":null,"action":{"type":"remind_debt","client_name":"Нурлан"}}\n' +
  '«Сколько заказов в пути?» → {"answer":"В пути 5 заказов.","view":"pipeline","view_status":null,"action":{"type":"none"}}\n' +
  "Если просят открыть, показать, найти, создать или напомнить — action ОБЯЗАТЕЛЕН. Цифры бери только из данных.";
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

const SHAPE_BUYER = '{"answer": "текст", "view": "none|overview|debts|pipeline|profit|clients|orders", "view_status": null или статус, ' +
  '"action": {"type": "none|open_tab|filter_orders|open_order|open_client|new_order|remind_debt", "tab": null, "status": null, "order_number": null, ' +
  '"client_name": null, "product": null, "quantity": null, "client_price": null}}';
const SHAPE_CLIENT = '{"answer": "текст", "view": "none|order", "action": {"type": "none|open_chat"}}';

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const mode = body.mode === "client" ? "client" : "buyer";
    const question = String(body.question ?? "").trim().slice(0, 1500);
    const lang = LANGS[body.lang] ? body.lang : "ru";
    const history: Turn[] = Array.isArray(body.history)
      ? body.history.slice(-6).map((t: Turn) => ({ role: t.role === "model" ? "model" : "user", text: String(t.text ?? "").slice(0, 1500) }))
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
    const anon = Deno.env.get("SUPABASE_ANON_KEY") || req.headers.get("apikey") || "";

    let system = "", schema: unknown = SCHEMA_BUYER, hearHint = "";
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
        buyerContext(sb, ws, true).catch((e: unknown) => ({ __err: e })),
      ]);
      if (!mem && admin !== true) return json({ error: "forbidden" }, 403);
      if (admin !== true && !(await wsIsVip(ws))) return json({ error: "plan_vip" }, 402);
      if (body.check === true) return json({ ok: true });
      const owner = admin === true || mem?.role === "owner";
      if ((full as { __err?: unknown }).__err) throw (full as { __err: unknown }).__err;
      system = systemBuyer(lang, owner, owner ? full : await buyerContext(sb, ws, false));
      // подсказка распознаванию речи: имена клиентов и товары из заказов (только слова, без цифр и контактов)
      const fc = full as { active_orders?: unknown[][]; recent_delivered?: unknown[][] };
      const rows = [...(fc.active_orders || []), ...(fc.recent_delivered || [])];
      const uniq = (k: number) => [...new Set(rows.map((r) => String(r[k] || "").split("\n")[0].trim()).filter(Boolean))];
      hearHint = [...uniq(4).slice(0, 25), ...uniq(2).slice(0, 15)].join(", ");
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
      system = systemClient(lang, ctx);
      schema = SCHEMA_CLIENT;
    }

    const voiceHint = wake
      ? "Это запись с микрофона, помощник слушает без кнопки. Распознай речь и запиши дословно в heard. Если к помощнику НЕ обращаются по имени «Ула» " +
        "(подходят похожие: Юла, Уля, Ulla, ULA, «помощник») — это посторонний разговор: верни ignore = true, answer пустой, action none. " +
        "Если обращаются — выполни просьбу после имени, ignore = false."
      : "Это голосовое сообщение пользователя. Распознай речь, запиши дословно в heard и ответь на него. Если речи не слышно — heard пустой и попроси повторить.";
    let out: any, heard = "", engine = groq ? "groq" : "gemini";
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
        if (!q) return json({ answer: lang === "ru" ? "Не расслышал. Повторите, пожалуйста." : "Sorry, I didn't catch that.", heard: "", action: null, view: null });
      }
      out = await groqAsk(groq, system, history, q, mode === "client" ? SHAPE_CLIENT : SHAPE_BUYER + EXAMPLES_BUYER);
      return null;
    };
    const viaGemini = async (models?: string[], budget?: number) => {
      const userParts = audio ? [{ inline_data: { mime_type: mime, data: audio } }, { text: voiceHint }] : [{ text: question }];
      out = await askGemini(key, system, history, userParts, schema, models, budget);
      if (audio && out?.ignore === true) return json({ ignore: true, heard: String(out?.heard || "").slice(0, 500) });
      heard = String(out?.heard || "");
      return null;
    };
    // порядок: сначала самый быстрый, потом самые «вместительные» (бесплатно в день):
    // Groq ~200 (2 модели, ~2 с) → Gemini Flash-Lite 500 (~6 с) → Gemma 4 14 400 (только текст) → Gemini Flash 20.
    // Кончился лимит или сбой — молча берём следующую.
    const LITE = Deno.env.get("GEMINI_LITE_MODEL") || "gemini-flash-lite-latest";
    const steps: [string, () => Promise<Response | null>][] = [];
    if (groq) steps.push(["groq", viaGroq]);
    if (key) steps.push(["gemini", () => viaGemini([LITE], 15000)]);
    if (key && !audio) steps.push(["gemma", async () => { out = await askGemma(key, system, history, question, mode === "client" ? SHAPE_CLIENT : SHAPE_BUYER + EXAMPLES_BUYER); return null; }]);
    if (key) steps.push(["gemini", () => viaGemini([Deno.env.get("GEMINI_MODEL") || "gemini-flash-latest"], 20000)]);
    let early: Response | null = null, lastErr: unknown = null, done = false;
    const tAi = Date.now();
    for (const [name, run] of steps) {
      try { heard = ""; early = await run(); engine = name; done = true; break; }
      catch (e) { lastErr = e; console.error(name + " failed:", (e as { why?: string })?.why || (e as Error).message); }
    }
    if (!done) throw lastErr ?? new Error("ai_failed");
    if (early) return early;
    const VIEWS = mode === "client" ? ["order"] : ["overview", "debts", "pipeline", "profit", "clients", "orders"];
    const view = VIEWS.includes(out?.view) ? out.view : null;
    const vs = view === "orders" && [...STATUSES, "active"].includes(out?.view_status) ? out.view_status : null;
    const answer = String(out?.answer || "—").slice(0, 4000);
    // живой голос (ElevenLabs), если сайт просит озвучку и ключ есть; иначе сайт прочтёт голосом браузера
    // голос: ElevenLabs → бесплатный Gemini → (на сайте) голос браузера
    const msAi = Date.now() - tAi, tVoice = Date.now();
    let voice = wantVoice ? await speakEleven(answer) : "", voiceMime = "audio/mpeg";
    if (wantVoice && !voice && key) { voice = await speakGemini(key, answer); voiceMime = "audio/wav"; }
    return json({ answer, heard: audio ? heard.slice(0, 500) : undefined,
      action: cleanAction(out?.action, mode), view: view === "orders" && !vs ? null : view, view_status: vs,
      audio: voice || undefined, audio_mime: voice ? voiceMime : undefined, engine, meta: { ...(engine === "groq" ? groqMeta : { model: usedModel, ...usedTokens }), chars: answer.length, ms_ai: msAi, ms_voice: Date.now() - tVoice },
      voice_why: wantVoice ? [elevenWhy && "eleven " + elevenWhy, geminiVoiceWhy && "gemini " + geminiVoiceWhy].filter(Boolean).join("; ") || undefined : undefined });
  } catch (e) {
    const msg = String((e as Error)?.message || "");
    // why — короткая причина от Google (без ключей и данных), чтобы понимать, что случилось
    if (msg === "rate_limited" || msg === "ai_failed") return json({ error: msg, why: String((e as { why?: string })?.why || "").slice(0, 200) }, 502);
    console.error(e);
    return json({ error: "server_error" }, 500);
  }
});
