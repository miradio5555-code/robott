// =====================================================
// ULA FACTORY — утренняя сводка байеру в Telegram (файл 84).
// Чистый JavaScript без зависимостей: его запускает order-notify-worker (Deno) и тест tests/digest_worker_test.mjs (Node).
//
// Сводка уходит в Telegram, подключённый к кабинету (файл 20), раз в день с 9:00 по времени кабинета.
// Что в ней: новые заявки, просроченные оплаты, сроки доставки, застрявшие заказы (14+ дней без смены статуса),
// не хватает данных, общий долг клиентов. Если ни одной строки нет — сообщения нет.
// =====================================================

export const SITE_URL = "https://ulafactory.com/";

function num(v) {
  const n = Number(v);
  if (!isFinite(n)) return "0";
  return Math.round(n).toLocaleString("ru-RU").replace(/[  ]/g, " ");
}
const CUR = { KGS: "сом", CNY: "¥", USD: "$", RUB: "₽", KZT: "₸", UZS: "сум" };
function money(byCur) {
  return Object.keys(byCur || {}).sort().map((c) => num(byCur[c]) + " " + (CUR[c] || c)).join(" + ");
}
function block(icon, title, part) {
  const n = Number(part && part.n) || 0;
  if (!n) return null;
  const top = ((part && part.top) || []).filter(Boolean).slice(0, 3).map((s) => "   • " + String(s).slice(0, 80));
  const more = n > top.length ? ["   … и ещё " + (n - top.length)] : [];
  return [icon + " " + title + ": " + n, ...top, ...more].join("\n");
}

/** Текст сводки по строке из digest_claim; null — сегодня писать нечего. */
export function buildDigest(it, siteUrl = SITE_URL) {
  const d = (it && it.data) || {};
  const parts = [
    block("🆕", "Новые заявки — посчитать цену", d.requests),
    block("💸", "Просрочена оплата", d.payment_overdue),
    block("🚚", "Доставка опаздывает", d.delivery_overdue),
    block("📦", "Доставка скоро", d.delivery_soon),
    block("⏳", "Застряли (14+ дней без смены статуса)", d.stuck),
    block("✏️", "Не хватает данных", d.missing_data),
  ].filter(Boolean);
  const debt = d.debt || {};
  if (Number(debt.n) > 0 && Object.keys(debt.by_cur || {}).length) {
    parts.push("💰 Клиенты должны: " + money(debt.by_cur) + " (клиентов: " + num(debt.n) + ")");
  }
  if (!parts.length) return null;
  const head = "☀️ Доброе утро! Сводка на " + (it.date || "сегодня") + (it.ws_name ? " — " + String(it.ws_name).slice(0, 60) : "");
  const open = Number(d.open_orders) || 0;
  return [
    head,
    open ? "Заказов в работе: " + num(open) : null,
    "",
    parts.join("\n\n"),
    "",
    "Открыть «Сегодня»: " + siteUrl,
    "",
    "Выключить сводку: Настройки → Telegram.",
  ].filter((x) => x !== null).join("\n").slice(0, 3900);
}

/**
 * Один проход: взять кабинеты, которым пора, отправить, записать итог.
 * rpc(name, args) → данные или бросает ошибку; send(chatId, text) → { ok, status, body }.
 */
export async function processDigest({ rpc, send, limit = 20, siteUrl = SITE_URL }) {
  const stats = { claimed: 0, sent: 0, empty: 0, retry: 0, failed: 0 };
  const items = (await rpc("digest_claim", { p_limit: limit })) || [];
  stats.claimed = items.length;
  for (const it of items) {
    let result;
    const text = buildDigest(it, siteUrl);
    if (!text) result = "empty";
    else {
      try {
        const r = await send(it.chat_id, text);
        const code = Number(r && r.status) || 0, body = (r && r.body) || {};
        if (r && r.ok && body.ok !== false) result = "sent";
        else if (code === 403 || code === 400) result = "failed";   // бот заблокирован или чата нет
        else result = "retry";                                       // 429, 5xx, бот не настроен — позже
      } catch (_) { result = "retry"; }
    }
    try {
      await rpc("digest_finish", { p_ws: it.ws_id, p_result: result });
      stats[result]++;
    } catch (_) { /* итог не записан: сводка за сегодня считается взятой */ }
  }
  return stats;
}
