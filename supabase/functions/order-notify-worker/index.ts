// =====================================================
// ULA FACTORY — обработчик очереди уведомлений клиентам о статусах заказов (Supabase Edge Function, файл 57).
//
// Работает БЕЗ открытого сайта: его запускает расписание (supabase/notify_schedule.sql), раз в минуту.
// Берёт из очереди (public.order_notify_queue) готовые задачи, отправляет сообщение клиенту в Telegram и записывает
// результат. Затем утренняя сводка байерам (файл 84, ../_shared/digest.js). Затем так же — очередь клиентов обмена (public.fx_notify_queue, файл 82, ../_shared/fx_notify.js). Повторы, задержки, защита от параллельной обработки и проверка получателя — в базе (notify_claim,
// notify_begin_send, notify_finish); тексты и разбор ответов Telegram — в ../_shared/order_notify.js.
//
// Доступ: только по секрету расписания в заголовке x-worker-secret (секрет NOTIFY_WORKER_SECRET). Сайт и вошедшие
// пользователи эту функцию не зовут. Деплой: supabase functions deploy order-notify-worker --no-verify-jwt
// (проверка JWT выключена, потому что вместо неё — секрет; без секрета функция отвечает 503/401).
// Секреты: TELEGRAM_BOT_TOKEN (тот же, что у telegram-notify), NOTIFY_WORKER_SECRET, SUPABASE_URL и
// SUPABASE_SERVICE_ROLE_KEY (Supabase подставляет сам).
// =====================================================
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { processBatch, safeError } from "../_shared/order_notify.js";
import { processFx } from "../_shared/fx_notify.js";
import { processDigest } from "../_shared/digest.js";
import { processCargo } from "../_shared/cargo_notify.js";

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const secret = Deno.env.get("NOTIFY_WORKER_SECRET") ?? "";
  if (secret.length < 32) return json({ error: "not_configured" }, 503);   // секрет не задан или слишком короткий: обработчик не работает
  if (!sameSecret(req.headers.get("x-worker-secret") ?? "", secret)) return json({ error: "unauthorized" }, 401);
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!token) return json({ error: "no_bot_token" }, 503);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const rpc = async (name: string, args: Record<string, unknown>) => {
    const { data, error } = await db.rpc(name, args);
    if (error) throw new Error(error.code || "rpc_error");
    return data;
  };
  const send = async (chatId: string, text: string) => {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(10000),
    });
    const body = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, body };
  };
  // уведомления на телефон клиентам карго (файл 106): ключи те же, что у push-notify; пока их нет — только Telegram
  const { data: keys } = await db.from("push_keys").select("pub, priv").eq("id", 1).maybeSingle();
  const push = keys?.pub && keys?.priv
    ? async (s: { endpoint: string; p256dh: string; auth: string }, msg: unknown) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg),
          { TTL: 86400, urgency: "high", timeout: 10000, vapidDetails: { subject: "https://ulafactory.com", publicKey: keys.pub, privateKey: keys.priv } });
        return { ok: true, status: 201 };
      } catch (e) { return { ok: false, status: Number((e as { statusCode?: number })?.statusCode) || 0 }; }
    }
    : undefined;
  try {
    const stats = await processBatch({ rpc, send, worker: "edge-" + crypto.randomUUID(), limit: 20 });
    // клиенты обмена (файл 82): своя очередь; без файла 82 или при её сбое заказы всё равно уходят
    const fx = await processFx({ rpc, send, limit: 20 }).catch(() => null);
    // клиенты карго (файл 95): «выехала», «можно забирать»; без файла 95 или при сбое остальное всё равно уходит
    const cargo = await processCargo({ rpc, send, push, limit: 20 }).catch(() => null);
    // утренняя сводка байеру (файл 84); без файла 84 или при её сбое остальное всё равно уходит
    const digest = await processDigest({ rpc, send, limit: 20 }).catch(() => null);
    await rpc("job_beat", { p_job: "order_notify_worker", p_ok: true, p_detail: null }).catch(() => {});   // «пульс» для администратора
    return json({ ok: true, ...stats, fx, cargo, digest });
  } catch (e) {
    await rpc("job_beat", { p_job: "order_notify_worker", p_ok: false, p_detail: "worker_error" }).catch(() => {});
    return json({ ok: false, error: safeError((e as Error).message) }, 500);
  }
});
