// =====================================================
// ULA FACTORY — сообщения клиентам карго в Telegram (файлы 95 и 97): «принята в Китае», «посылка выехала», «можно забирать».
// Чистый JavaScript без зависимостей: его запускает order-notify-worker (Deno) и тест tests/cargo_notify_test.mjs (Node).
// Одно сообщение на все посылки клиента, а не по одному на каждый «пик» сканера (группирует база, cargo_tell_claim).
// =====================================================

export const SITE_URL = "https://ulafactory.com/";

const T = {
  ru: { arrived: (n) => "📦 Можно забирать! Прибыло посылок: " + n, cn: (n) => "🏭 Приняты на складе в Китае, посылок: " + n, transit: (n) => "🚚 Выехали из Китая, посылок: " + n,
    code: "Ваш код: ", due: "К оплате: ", eta: "Ждём: ", more: (n) => "и ещё " + n, link: "Показать код и посылки:" },
  en: { arrived: (n) => "📦 Ready to collect! Parcels arrived: " + n, cn: (n) => "🏭 Received at the China warehouse, parcels: " + n, transit: (n) => "🚚 Left China, parcels: " + n,
    code: "Your code: ", due: "To pay: ", eta: "Expected: ", more: (n) => "and " + n + " more", link: "Show your code and parcels:" },
  zh: { arrived: (n) => "📦 可以取货了！到货包裹：" + n, cn: (n) => "🏭 中国仓库已收货，包裹：" + n, transit: (n) => "🚚 已从中国发出，包裹：" + n,
    code: "您的编号：", due: "应付：", eta: "预计到达：", more: (n) => "另有 " + n + " 件", link: "查看编号和包裹：" },
};

const clip = (s, n) => String(s || "").slice(0, n);

/** Текст по задаче из cargo_tell_claim. */
export function buildCargoMessage(it, lang, siteUrl = SITE_URL) {
  const L = T[lang] || T.ru, head = L[it.kind];
  if (!head) return null;
  const p = it.point || {}, rest = it.n - (it.tracks || []).length;
  return [
    head(it.n),
    ...(it.tracks || []).map((x) => "• " + x),
    ...(rest > 0 ? [L.more(rest)] : []),
    "",
    ...(it.kind === "arrived" && p.name ? ["📍 " + [p.name, p.address, p.hours, p.phone].filter(Boolean).map((x) => clip(x, 200)).join(", ")] : []),
    ...(it.kind === "transit" && it.eta ? [L.eta + String(it.eta).split("-").reverse().join(".")] : []),
    ...(it.kind === "arrived" && Number(it.due) > 0 ? [L.due + Number(it.due).toLocaleString("ru-RU", { maximumFractionDigits: 2 }).replace(/[\u00a0\u202f]/g, " ") + " " + it.currency] : []),
    L.code + it.code,
    "",
    L.link,
    siteUrl + "?k=" + it.token,
    "",
    "— " + clip(it.brand, 100),
  ].join("\n").slice(0, 3900);
}

/** Один проход. rpc(name, args) → данные или бросает ошибку; send(chatId, text) → { ok, status, body }. */
export async function processCargo({ rpc, send, limit = 20, siteUrl = SITE_URL }) {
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
    try {
      await rpc("cargo_tell_finish", { p_client: it.client_id, p_kind: it.kind, p_ids: it.ids, p_ok: ok, p_dead: dead });
      stats[ok ? "sent" : "retry"]++;
    } catch (_) { /* вернётся в очередь через 2 минуты */ }
  }
  return stats;
}
