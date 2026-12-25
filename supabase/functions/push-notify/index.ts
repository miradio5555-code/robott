// =====================================================
// ULA FACTORY — push-уведомления (Supabase Edge Function)
//
// Приходят на телефон и компьютер, даже когда сайт закрыт. Что умеет (поле action):
//   "support" — написали в поддержку: байер → всем администраторам; администратор (с полем user) → этому байеру.
//   "kyc"     — байер отправил документы на проверку → администраторам.
//   "exchange" / "exchange_paid" — клиент оставил заявку на обмен / загрузил оплату (без входа, по номеру заявки);
//   "exchange_msg" — клиент написал в чат заявки на обмен (без входа, по номеру заявки; файл 77).
//      Об обмене получают владелец кабинета и активные сотрудники с полным доступом (право orders.all).
//   "request" — клиент оставил заявку на товар по ссылке (без входа, по ссылке слежения) → владельцу кабинета.
//   "chat" — сотрудник написал в «Чаты» (файл 93) → участникам чата, кроме «без звука»; "chat_client" — то же от клиента
//      по его общей ссылке (без входа). Кому слать и «один раз» решает база: chat_push_claim. Ответ команды в чате
//      клиента уходит и самому клиенту в Telegram (если он подписан у бота на свои заказы; секрет TELEGRAM_BOT_TOKEN).
// Ключи отправителя создаются сами при первом запуске и лежат в таблице push_keys (читает только эта функция).
// =====================================================

import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const auth = req.headers.get("Authorization") ?? "";
    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? "");
    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

    let { data: keys } = await db.from("push_keys").select("pub, priv").eq("id", 1).maybeSingle();
    if (!keys?.pub || !keys?.priv) {
      // первый запуск: создаём пару ключей прямо здесь, секретный ключ остаётся только в базе
      const k = webpush.generateVAPIDKeys();
      await db.from("push_keys").upsert({ id: 1, pub: k.publicKey, priv: k.privateKey });
      keys = { pub: k.publicKey, priv: k.privateKey };
    }
    if (action === "init") return json({ ok: true });
    webpush.setVapidDetails("mailto:miradio.5555@gmail.com", keys.pub, keys.priv);

    // отправить всем подпискам этих людей; умершие подписки (телефон отписался) удаляем
    const send = async (userIds: string[], msg: { title: string; body: string; tag: string; url?: string }) => {
      if (!userIds.length) return 0;
      const { data: subs } = await db.from("push_subs").select("endpoint, p256dh, auth").in("user_id", userIds);
      let n = 0;
      await Promise.all((subs ?? []).map(async (s: any) => {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify({ ...msg, url: msg.url || "./" }),
            { TTL: 3600, urgency: "high" },
          );
          n++;
        } catch (e: any) {
          if (e?.statusCode === 404 || e?.statusCode === 410) await db.from("push_subs").delete().eq("endpoint", s.endpoint);
        }
      }));
      return n;
    };
    // кому в кабинете слать push об обмене: владелец + активные сотрудники с полным доступом
    // (роль владельца или право orders.all — те же люди, что видят заявки на обмен, как is_member в базе)
    const wsPeople = async (wsId: string, ownerId: string | null) => {
      const ids = new Set<string>();
      if (ownerId) ids.add(ownerId);
      const { data: mem } = await db.from("workspace_members").select("user_id, role, role_key, deactivated_at").eq("workspace_id", wsId);
      const { data: roles } = await db.from("ws_roles").select("key, permissions").eq("workspace_id", wsId);
      const full = new Set((roles ?? []).filter((r: any) => (r.permissions ?? []).includes("orders.all")).map((r: any) => r.key as string));
      const cand = (mem ?? []).filter((m: any) => !m.deactivated_at && (m.role === "owner" || (m.role_key && full.has(m.role_key))))
        .map((m: any) => m.user_id as string);
      if (cand.length) {
        const { data: act } = await db.from("profiles").select("user_id").in("user_id", cand).eq("is_active", true);
        (act ?? []).forEach((p: any) => ids.add(p.user_id as string));
      }
      return [...ids];
    };
    const admins = async () => {
      const { data } = await db.from("profiles").select("user_id").eq("role", "admin").eq("is_active", true);
      return (data ?? []).map((r: any) => r.user_id as string);
    };

    // ---------- без входа: заявка клиента на обмен ----------
    if (action === "exchange" || action === "exchange_paid") {
      const id = String(body.id ?? "");
      if (!/^[0-9a-f-]{36}$/.test(id)) return json({ ok: false });
      const paid = action === "exchange_paid";
      const since = new Date(Date.now() - (paid ? 24 * 60 : 15) * 60 * 1000).toISOString();
      let q = db.from("exchange_requests")
        .update(paid ? { push_paid_at: new Date().toISOString() } : { push_at: new Date().toISOString() })
        .eq("id", id).gte("created_at", since);
      q = paid ? q.eq("status", "paid").is("push_paid_at", null) : q.is("push_at", null);
      const { data: x } = await q.select("workspace_id, client_name, cny, som").maybeSingle();
      if (!x) return json({ ok: true, sent: 0 });
      const { data: w } = await db.from("workspaces").select("owner_id").eq("id", x.workspace_id).maybeSingle();
      const sent = await send(await wsPeople(x.workspace_id, w?.owner_id ?? null), {
        title: paid ? "💰 Клиент оплатил обмен" : "💱 Новая заявка на обмен",
        body: String(x.client_name || "—").slice(0, 60) + " · ¥" + x.cny + " = " + x.som + " сом",
        tag: "fx",
      });
      return json({ ok: true, sent });
    }

    // ---------- без входа: клиент написал в чат заявки на обмен (файл 77) ----------
    // «забираем» свежие сообщения клиента одним действием (отметка push_at): повторный вызов уже ничего не найдёт,
    // поэтому одно сообщение не придёт дважды и засыпать обменника уведомлениями нельзя
    if (action === "exchange_msg") {
      const id = String(body.id ?? "");
      if (!/^[0-9a-f-]{36}$/.test(id)) return json({ ok: false });
      const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const { data: evs, error: evErr } = await db.from("exchange_events")
        .update({ push_at: new Date().toISOString() })
        .eq("request_id", id).eq("kind", "msg").eq("author", "client").is("push_at", null).gte("created_at", since)
        .select("body, file_path, created_at");
      if (evErr || !evs || !evs.length) return json({ ok: true, sent: 0 });
      const { data: x } = await db.from("exchange_requests").select("workspace_id, client_name").eq("id", id).maybeSingle();
      if (!x) return json({ ok: true, sent: 0 });
      const { data: w } = await db.from("workspaces").select("owner_id").eq("id", x.workspace_id).maybeSingle();
      const list = [...evs].sort((a: any, b: any) => String(a.created_at).localeCompare(String(b.created_at)));
      const last = list[list.length - 1];
      const text = String(last.body || (last.file_path ? "📷 Фото" : "")).slice(0, 140);
      const sent = await send(await wsPeople(x.workspace_id, w?.owner_id ?? null), {
        title: "💬 " + String(x.client_name || "Клиент").slice(0, 60) + (list.length > 1 ? " · " + list.length + " сообщ." : ""),
        body: text + "\nЧат заявки на обмен — откройте «Обмен», чтобы ответить.",
        tag: "fxchat-" + id,
      });
      return json({ ok: true, sent });
    }

    // ---------- чаты (файл 93): база сама проверяет автора, «забирает» сообщение один раз и говорит, кому слать ----------
    // Нажатие на уведомление открывает этот чат (?chat=…, js/chat.js). Ответ команды в чате клиента — ещё и клиенту
    // в Telegram, если он подписан у бота на свои заказы: база решает, кому и не слишком ли часто (client_tg, link).
    const TG_TEXT: Record<string, (b: string) => string> = {
      ru: (b) => `💬 ${b}: вам ответили в чате.`,
      en: (b) => `💬 ${b}: you have a new reply in the chat.`,
      zh: (b) => `💬 ${b}：聊天中有新回复。`,
    };
    const TG_OPEN: Record<string, string> = { ru: "Открыть чат", en: "Open chat", zh: "打开聊天" };
    const clientTg = async (info: any) => {
      const tok = Deno.env.get("TELEGRAM_BOT_TOKEN");
      const list = Array.isArray(info?.client_tg) ? info.client_tg.slice(0, 5) : [];
      if (!tok || !list.length || !/^[a-f0-9]{32}$/.test(String(info.link || ""))) return 0;
      const site = (Deno.env.get("SITE_URL") || "https://ulafactory.com").replace(/\/+$/, "");
      const brand = String(info.brand || "ULA Factory").slice(0, 60);
      let n = 0;
      await Promise.all(list.map(async (x: any) => {
        const lang = TG_TEXT[x?.lang] ? x.lang : "ru";
        const text = TG_TEXT[lang](brand) + "\n«" + String(info.text || "").slice(0, 200) + "»\n\n" + TG_OPEN[lang] + ": " + site + "/?c=" + info.link;
        try {
          const r = await fetch(`https://api.telegram.org/bot${tok}/sendMessage`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: String(x.chat_id), text, disable_web_page_preview: true }),
            signal: AbortSignal.timeout(8000),
          });
          if (r.ok) n++;
        } catch (_) { /* Telegram недоступен — клиент увидит ответ на своей странице */ }
      }));
      return n;
    };
    const chatPush = async (info: any) => {
      if (!info) return 0;
      const tg = await clientTg(info);
      if (!Array.isArray(info.targets) || !info.targets.length) return tg;
      const head = info.kind === "direct" ? String(info.author || "") : String(info.title || "") + " · " + String(info.author || "");
      return tg + await send(info.targets as string[], {
        title: "💬 " + head.slice(0, 80),
        body: String(info.text || "").slice(0, 140),
        tag: "chat-" + String(info.chat || ""),
        url: /^[0-9a-f-]{36}$/i.test(String(info.chat || "")) ? "./?chat=" + info.chat : "./",
      });
    };
    // без входа: клиент написал со своей страницы (по своему токену)
    if (action === "chat_client") {
      const tok = String(body.token ?? ""), msg = Number(body.msg);
      if (!/^[a-f0-9]{32}$/.test(tok) || !(msg > 0)) return json({ ok: false });
      const { data: info } = await db.rpc("chat_push_claim", { p_msg: msg, p_user: null, p_token: tok });
      return json({ ok: true, sent: await chatPush(info) });
    }

    // ---------- без входа: заявка на товар (новый заказ) ----------
    if (action === "request") {
      const tok = String(body.token ?? "");
      if (tok.length < 16 || tok.length > 128) return json({ ok: false });
      const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const { data: o } = await db.from("orders").select("id, workspace_id, client_name, product_ru, order_number")
        .eq("public_token", tok).eq("source", "request").gte("created_at", since).maybeSingle();
      if (!o) return json({ ok: true, sent: 0 });
      const { error: dup } = await db.from("order_push").insert({ order_id: o.id });
      if (dup) return json({ ok: true, sent: 0 });   // уже отправляли
      const { data: w } = await db.from("workspaces").select("owner_id").eq("id", o.workspace_id).maybeSingle();
      if (!w?.owner_id) return json({ ok: true, sent: 0 });
      const { count } = await db.from("order_photos").select("id", { count: "exact", head: true }).eq("order_id", o.id);
      const sent = await send([w.owner_id], {
        title: "🛍 Новая заявка № " + (o.order_number || ""),
        body: String(o.client_name || "—").slice(0, 60) + " · " + String(o.product_ru || "").slice(0, 80) + (count ? " · 📷 " + count : "") +
          "\nОткройте и дополните заказ: цена, поставщик, вес.",
        tag: "request",
      });
      return json({ ok: true, sent });
    }

    // ---------- дальше нужен вход ----------
    const userSb = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") || req.headers.get("apikey") || "", {
      global: { headers: { Authorization: auth } },
    });
    const { data: who } = await userSb.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
    const user = who?.user;
    if (!user) return json({ error: "not_authenticated" }, 401);

    // сотрудник написал в чат: только автор этого сообщения и только один раз
    if (action === "chat") {
      const msg = Number(body.msg);
      if (!(msg > 0)) return json({ ok: false });
      const { data: info } = await db.rpc("chat_push_claim", { p_msg: msg, p_user: user.id, p_token: null });
      return json({ ok: true, sent: await chatPush(info) });
    }
    const { data: isAdmin } = await userSb.rpc("is_admin");

    if (action === "support" || action === "kyc") {
      const since = new Date(Date.now() - 2 * 60 * 1000).toISOString();
      if (isAdmin === true && action === "support") {
        // ответ администратора — этому байеру (только если он правда что-то написал минуту назад)
        const target = String(body.user ?? "");
        if (!/^[0-9a-f-]{36}$/.test(target)) return json({ ok: false });
        const { data: m } = await db.from("support_messages").select("body").eq("user_id", target)
          .eq("from_admin", true).gte("created_at", since).order("created_at", { ascending: false }).limit(1).maybeSingle();
        if (!m) return json({ ok: true, sent: 0 });
        const sent = await send([target], { title: "Поддержка ответила", body: String(m.body || "📎 файл").slice(0, 120), tag: "support" });
        return json({ ok: true, sent });
      }
      // байер → всем администраторам (только если сообщение действительно было минуту назад)
      const { data: m } = await db.from("support_messages").select("body").eq("user_id", user.id)
        .eq("from_admin", false).gte("created_at", since).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (!m) return json({ ok: true, sent: 0 });
      const { data: p } = await db.from("profiles").select("full_name").eq("user_id", user.id).maybeSingle();
      const sent = await send(await admins(), {
        title: action === "kyc" ? "🪪 Новая проверка личности" : "💬 Новое сообщение в поддержку",
        body: (p?.full_name ? p.full_name + ": " : "") + String(m.body || "📎 файл").slice(0, 100),
        tag: action === "kyc" ? "kyc" : "support",
      });
      return json({ ok: true, sent });
    }

    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    console.error("push-notify", String(e));
    return json({ error: "server_error" }, 500);
  }
});
