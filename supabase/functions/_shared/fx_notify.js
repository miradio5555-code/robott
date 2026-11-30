// =====================================================
// ULA FACTORY — сообщения клиенту обмена (сом → юань) в Telegram из очереди fx_notify_queue (файл 82).
// Чистый JavaScript без зависимостей: его запускает order-notify-worker (Deno) и тест tests/fx_notify_worker_test.mjs (Node).
//
// В сообщение попадает только то, что клиент и так видит на странице своей заявки: сумма в юанях и сомах,
// название кабинета, текст обменника из чата и ссылка на заявку.
// =====================================================

export const SITE_URL = "https://ulafactory.com/";

const T = {
  ru: {
    head: (cny, som) => "💱 Обмен ¥ " + cny + (som ? " (" + som + " сом)" : ""),
    confirmed: "✅ Обменник подтвердил вашу оплату. Скоро отправит юани — я напишу, когда отправит.",
    sent: "🎉 Юани отправлены! Проверьте Alipay / WeChat / карту и нажмите на странице заявки «Юани получил». Если что-то не так — напишите в чат заявки.",
    cancelled: "Заявка отменена. Если это ошибка — напишите обменнику.",
    msg: "💬 Новое сообщение от обменника:",
    resolved: "⚖️ Решение по спору:",
    file: "📎 фото",
    link: "Открыть заявку:",
  },
  en: {
    head: (cny, som) => "💱 Exchange ¥ " + cny + (som ? " (" + som + " KGS)" : ""),
    confirmed: "✅ The exchanger has confirmed your payment and will send the yuan soon — I'll let you know when it's sent.",
    sent: "🎉 The yuan has been sent! Check your Alipay / WeChat / card and tap “I received the yuan” on the request page. If something is wrong, write in the request chat.",
    cancelled: "The request has been cancelled. If this is a mistake, message the exchanger.",
    msg: "💬 New message from the exchanger:",
    resolved: "⚖️ Dispute decision:",
    file: "📎 photo",
    link: "Open the request:",
  },
  zh: {
    head: (cny, som) => "💱 兑换 ¥ " + cny + (som ? "（" + som + " 索姆）" : ""),
    confirmed: "✅ 兑换方已确认收到您的付款，很快会汇出人民币，汇出后我会通知您。",
    sent: "🎉 人民币已汇出！请查看支付宝 / 微信 / 银行卡，并在申请页面点击“已收到人民币”。如有问题，请在申请聊天中留言。",
    cancelled: "申请已取消。如有误，请联系兑换方。",
    msg: "💬 兑换方发来新消息：",
    resolved: "⚖️ 争议处理结果：",
    file: "📎 图片",
    link: "打开申请：",
  },
};

function num(v) {
  const n = Number(v);
  if (!isFinite(n)) return "";
  return n.toLocaleString("ru-RU", { maximumFractionDigits: 2 }).replace(/ /g, " ");
}

/** Текст сообщения по задаче из fx_notify_claim; null — сообщения нет. */
export function buildFxMessage(it, siteUrl = SITE_URL) {
  const L = T[it.lang] || T.ru;
  let main;
  if (it.kind === "msg" || it.kind === "resolved") {
    const b = String(it.body || "").trim();
    if (!b) return null;
    main = L[it.kind] + "\n" + (b === "📎" ? L.file : b.slice(0, 600));
  } else {
    main = L[it.kind];
    if (!main) return null;
  }
  return [
    L.head(num(it.cny), num(it.som)),
    "",
    main,
    "",
    L.link,
    siteUrl + "?xr=" + it.request_id,
    ...(it.brand ? ["", "— " + String(it.brand).slice(0, 100)] : []),
  ].join("\n").slice(0, 3900);
}

/**
 * Один проход по очереди обмена. rpc(name, args) → данные или бросает ошибку; send(chatId, text) → { ok, status, body }.
 * Результат для fx_notify_finish: sent | retry | failed (failed снимает подписку — бот заблокирован, чата нет).
 */
export async function processFx({ rpc, send, limit = 20, siteUrl = SITE_URL }) {
  const stats = { claimed: 0, sent: 0, retry: 0, failed: 0 };
  const items = (await rpc("fx_notify_claim", { p_limit: limit })) || [];
  stats.claimed = items.length;
  for (const it of items) {
    let result = "retry", error = "";
    const text = buildFxMessage(it, siteUrl);
    if (!text) { result = "skip"; error = "no_text"; }
    else {
      try {
        const r = await send(it.chat_id, text);
        const code = Number(r && r.status) || 0, body = (r && r.body) || {};
        if (r && r.ok && body.ok !== false) result = "sent";
        else if (code === 403 || code === 400) { result = "failed"; error = "telegram_" + code; }
        else { result = "retry"; error = "telegram_" + (code || "no_status"); }   // 429, 5xx, 401/404 (бот не настроен) — позже
      } catch (_) { result = "retry"; error = "network_error"; }
    }
    try {
      // «нет текста» — ошибка без снятия подписки
      await rpc("fx_notify_finish", { p_id: it.id, p_result: result === "skip" ? "retry_off" : result, p_error: error || null });
      stats[result === "skip" ? "failed" : result]++;
    } catch (_) { /* задача вернётся в очередь через 2 минуты */ }
  }
  return stats;
}
