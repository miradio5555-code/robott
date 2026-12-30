// =====================================================
// ULA FACTORY — сообщения клиентам карго в Telegram (файлы 95, 97, 102, 105): «принята в Китае», «посылка выехала»,
// «можно забирать», напоминания «посылка ждёт» и «остался долг», «курьер выехал».
// Чистый JavaScript без зависимостей: его запускает order-notify-worker (Deno) и тест tests/cargo_notify_test.mjs (Node).
// Одно сообщение на все посылки клиента, а не по одному на каждый «пик» сканера (группирует база, cargo_tell_claim).
// =====================================================

export const SITE_URL = "https://ulafactory.com/";

const T = {
  ru: { arrived: (n) => "📦 Можно забирать! Прибыло посылок: " + n, cn: (n) => "🏭 Приняты на складе в Китае, посылок: " + n, transit: (n) => "🚚 Выехали из Китая, посылок: " + n,
    code: "Ваш код: ", due: "К оплате: ", eta: "Ждём: ", more: (n) => "и ещё " + n, link: "Показать код и посылки:",
    pickup: (n) => "⏰ Напоминаем: вас ждут посылки: " + n, debt: () => "💳 Напоминаем об оплате", courier: (n) => "🛵 Курьер везёт ваши посылки: " + n, owe: "Осталось оплатить: ", free: "Хранение бесплатно до ", store: (x) => "За хранение уже начисляется " + x + " в день за посылку. Заберите поскорее." },
  en: { arrived: (n) => "📦 Ready to collect! Parcels arrived: " + n, cn: (n) => "🏭 Received at the China warehouse, parcels: " + n, transit: (n) => "🚚 Left China, parcels: " + n,
    code: "Your code: ", due: "To pay: ", eta: "Expected: ", more: (n) => "and " + n + " more", link: "Show your code and parcels:",
    pickup: (n) => "⏰ Reminder: parcels waiting for you: " + n, debt: () => "💳 Payment reminder", courier: (n) => "🛵 The courier is on the way, parcels: " + n, owe: "Left to pay: ", free: "Free storage until ", store: (x) => "Storage now costs " + x + " a day per parcel. Please collect soon." },
  zh: { arrived: (n) => "📦 可以取货了！到货包裹：" + n, cn: (n) => "🏭 中国仓库已收货，包裹：" + n, transit: (n) => "🚚 已从中国发出，包裹：" + n,
    code: "您的编号：", due: "应付：", eta: "预计到达：", more: (n) => "另有 " + n + " 件", link: "查看编号和包裹：",
    pickup: (n) => "⏰ 提醒：您有包裹待取：" + n, debt: () => "💳 付款提醒", courier: (n) => "🛵 快递员正在派送，包裹：" + n, owe: "待付：", free: "免费保管至 ", store: (x) => "已开始收取保管费：每件每天 " + x + "，请尽快取货。" },
};

const clip = (s, n) => String(s || "").slice(0, n);

const cash = (n, cur) => Number(n).toLocaleString("ru-RU", { maximumFractionDigits: 2 }).replace(/[\u00a0\u202f]/g, " ") + " " + cur;
const dmy = (d) => String(d).split("-").reverse().join(".");

/** Текст по задаче из cargo_tell_claim. */
export function buildCargoMessage(it, lang, siteUrl = SITE_URL) {
  const L = T[lang] || T.ru, head = L[it.kind];
  if (!head) return null;
  const p = it.point || {}, rest = it.n - (it.tracks || []).length;
  const here = it.kind === "arrived" || it.kind === "pickup";
  return [
    head(it.n),
    ...(it.tracks || []).map((x) => "• " + x),
    ...(rest > 0 ? [L.more(rest)] : []),
    "",
    ...(here && p.name ? ["📍 " + [p.name, p.address, p.hours, p.phone].filter(Boolean).map((x) => clip(x, 200)).join(", ")] : []),
    ...(it.kind === "transit" && it.eta ? [L.eta + dmy(it.eta)] : []),
    ...((here || it.kind === "courier") && Number(it.due) > 0 ? [L.due + cash(it.due, it.currency)] : []),
    ...(it.kind === "debt" ? [L.owe + cash(it.due, it.currency)] : []),
    ...(here && it.free_until && Number(it.store_fee) > 0 ? [it.today > it.free_until ? L.store(cash(it.store_fee, it.currency)) : L.free + dmy(it.free_until)] : []),
    L.code + it.code,
    "",
    L.link,
    siteUrl + "?k=" + it.token,
    "",
    "— " + clip(it.brand, 100),
  ].join("\n").slice(0, 3900);
}

/** То же коротко — для уведомления на телефон (файл 106). */
export function buildCargoPush(it, lang) {
  const L = T[lang] || T.ru, head = L[it.kind];
  if (!head) return null;
  const p = it.point || {}, here = it.kind === "arrived" || it.kind === "pickup", owe = Number(it.due) > 0;
  return {
    title: head(it.n),
    body: [
      clip(it.brand, 60) + ", " + L.code.toLowerCase() + it.code,
      ...(here && p.name ? [[p.name, p.address, p.hours].filter(Boolean).map((x) => clip(x, 80)).join(", ")] : []),
      ...(it.kind === "transit" && it.eta ? [L.eta + dmy(it.eta)] : []),
      ...((here || it.kind === "courier") && owe ? [L.due + cash(it.due, it.currency)] : []),
      ...(it.kind === "debt" && owe ? [L.owe + cash(it.due, it.currency)] : []),
    ].join("\n"),
    tag: "cargo-" + it.kind + "-" + it.code,
    url: "./?k=" + it.token,
  };
}

/** Один проход. rpc(name, args) → данные или бросает ошибку; send(chatId, text) → { ok, status, body };
 *  push(подписка, сообщение) → { ok, status } — уведомление на телефон, необязательно. */
export async function processCargo({ rpc, send, push, limit = 20, siteUrl = SITE_URL }) {
  const stats = { claimed: 0, sent: 0, retry: 0 };
  const items = (await rpc("cargo_tell_claim", { p_limit: limit })) || [];
  stats.claimed = items.length;
  for (const it of items) {
    let ok = false;
    const dead = [];
    for (const ch of it.chats || []) {
      const text = buildCargoMessage(it, ch.lang, siteUrl);
      if (!text) continue;
      try {
        const r = await send(ch.chat_id, text), code = Number(r && r.status) || 0;
        if (r && r.ok && (r.body || {}).ok !== false) ok = true;
        else if (code === 403 || code === 400) dead.push(ch.chat_id);   // бот заблокирован или чата нет — подписку снимаем
      } catch (_) { /* сеть — повторим позже */ }
    }
    for (const s of (push && it.push) || []) {
      const msg = buildCargoPush(it, s.lang);
      if (!msg) continue;
      try {
        const r = await push(s, msg), code = Number(r && r.status) || 0;
        if (r && r.ok) ok = true;
        else if (code === 404 || code === 410) dead.push(s.endpoint);   // уведомления на телефоне выключили
      } catch (_) { /* сеть — повторим позже */ }
    }
    try {
      await rpc("cargo_tell_finish", { p_client: it.client_id, p_kind: it.kind, p_ids: it.ids, p_ok: ok, p_dead: dead });
      stats[ok ? "sent" : "retry"]++;
    } catch (_) { /* вернётся в очередь через 2 минуты */ }
  }
  return stats;
}
