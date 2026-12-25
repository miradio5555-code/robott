// Поддельные «Чаты» (файл 93) для стенда tests/browser/server.mjs. Только для проверок экрана, права упрощены.
// Сценарии: chats — команда из 4 человек, личный чат, группа отдела, чат клиента с заявкой «Найти товар»;
// chatsfree — то же на бесплатном тарифе (чат клиента закрыт); cab — у клиента Айбека (токен A) есть чат с байером.
// В остальных сценариях функций чатов «нет» — раздел скрыт, как без файла 93.

const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const ok = (data) => ({ data, error: null });
const err = (message, code = "P0001") => ({ error: { message, code } });
const PEOPLE = [
  { id: "u-owner", name: "Байер Тест", title: "Руководитель", dept: null, owner: true, avatar: null },
  { id: "u-m", name: "Мира", title: "Менеджер", dept: null, owner: false, avatar: null },
  { id: "u-l", name: "Лейла", title: "Логист", dept: "d-log", owner: false, avatar: null },
  { id: "u-q", name: "Кубат", title: "Проверка качества", dept: "d-qc", owner: false, avatar: null },
];
const DEPTS = [{ id: "d-log", name: "Логистика" }, { id: "d-qc", name: "Проверка качества" }];

export function chatOn(scn) { return scn === "chats" || scn === "chatsfree" || scn === "cab"; }

export function chatSeed(db, scn) {
  if (!chatOn(scn)) return;
  db.chatPro = scn !== "chatsfree";
  db.chats = []; db.chat_members = []; db.chat_messages = []; db.chat_reactions = [];
  db.chatSeq = 100;
  const chat = (x) => { const c = { last_at: ago(0), last_text: null, last_id: 0, pinned_msg: null, client_seen: 0, title: null, client_id: null, ...x }; db.chats.push(c); return c; };
  const mem = (chat_id, user_id, extra = {}) => db.chat_members.push({ chat_id, user_id, is_admin: false, implicit: false, last_read: 0, muted: false, pinned: false, ...extra });
  const msg = (chat_id, author_user, kind, body, min, extra = {}) => {
    const m = { id: ++db.chatSeq, chat_id, author_user, from_client: false, kind, body, file_path: null, file_name: null, file_size: null, file_mime: null,
      duration: null, reply_to: null, meta: {}, edited_at: null, deleted_at: null, created_at: ago(min), ...extra };
    db.chat_messages.push(m);
    const c = db.chats.find((x) => x.id === chat_id);
    if (kind !== "system") { c.last_text = body || (kind === "file" ? "📎 " + m.file_name : kind === "photo" ? "📷" : kind === "voice" ? "🎤" : "🔎"); }
    c.last_at = m.created_at; c.last_id = m.id;
    return m;
  };
  const dm = chat({ id: "c-dm", workspace_id: "ws1", kind: "direct" });
  mem(dm.id, "u-owner", { last_read: 0 }); mem(dm.id, "u-m");
  const a = msg(dm.id, "u-m", "text", "Доброе утро! Фабрика прислала фото образцов https://detail.1688.com/offer/777123.html", 300);
  msg(dm.id, "u-owner", "text", "Отлично, покажи клиенту и спроси про цвет", 290, { reply_to: a.id });
  msg(dm.id, "u-m", "file", null, 120, { file_path: "c-dm/abcdefgh12.pdf", file_name: "Счёт CN-120.pdf", file_size: 245000, file_mime: "application/pdf" });
  msg(dm.id, "u-m", "text", "Счёт выше, оплату ждут до пятницы", 119);
  db.chat_members.find((x) => x.chat_id === dm.id && x.user_id === "u-m").last_read = a.id + 1;
  db.chat_reactions.push({ message_id: a.id, chat_id: dm.id, who: "u-owner", emoji: "👍" });

  const g = chat({ id: "c-log", workspace_id: "ws1", kind: "group", title: "Логистика — Бишкек" });
  mem(g.id, "u-owner", { is_admin: true }); mem(g.id, "u-m");
  db.chatDepts = [{ chat_id: g.id, department_id: "d-log" }];
  msg(g.id, "u-owner", "system", null, 600, { meta: { sys: "created" } });
  msg(g.id, "u-l", "text", "Партия №14 вышла из Иу, трек отправлю вечером", 60);
  msg(g.id, "u-m", "text", "Принято 🙌", 55);

  const cl = (db.clients || [])[0];
  if (cl) {
    const cc = chat({ id: "c-cl", workspace_id: "ws1", kind: "client", client_id: cl.id });
    mem(cc.id, "u-owner", { is_admin: true });
    const q = msg(cc.id, null, "text", "Здравствуйте! Когда будет мой заказ?", 40, { from_client: true });
    msg(cc.id, "u-owner", "text", "Здравствуйте! Заказ в пути, будет в пятницу", 30, { reply_to: q.id });
    msg(cc.id, null, "product", "Нужны такие кроссовки, белые, 40 пар", 10, { from_client: true, meta: { link: "https://detail.1688.com/offer/555.html", qty: "40" } });
    db.cabChat = { token: "1".repeat(32), client_id: cl.id, chat_id: cc.id };
    db.chats.find((x) => x.id === cc.id).client_seen = q.id + 1;
  }
}

function people(db) { return PEOPLE.filter((p) => db.scn !== "cab" || true); }
function myRow(db, chatId, me) { return db.chat_members.find((x) => x.chat_id === chatId && x.user_id === me); }
function access(db, c, me) {
  if (!c) return false;
  const p = PEOPLE.find((x) => x.id === me);
  if (!p) return false;
  if (db.chat_members.some((x) => x.chat_id === c.id && x.user_id === me && !x.implicit)) return true;
  if (c.kind !== "direct" && p.dept && (db.chatDepts || []).some((d) => d.chat_id === c.id && d.department_id === p.dept)) return true;
  return c.kind === "client" && p.owner;
}
function listJson(db, me) {
  const cl = (id) => (db.clients || []).find((x) => x.id === id) || {};
  return db.chats.filter((c) => access(db, c, me) && (c.kind !== "client" || c.last_id > 0)).map((c) => {
    const r = myRow(db, c.id, me) || {};
    const last = db.chat_messages.find((m) => m.id === c.last_id);
    return {
      id: c.id, kind: c.kind, title: c.title, client_id: c.client_id, client_name: cl(c.client_id).name || null, client_phone: cl(c.client_id).phone || null,
      last_at: c.last_at, last_text: c.last_text, last_id: c.last_id, pinned_msg: c.pinned_msg,
      last_author: last ? (last.from_client ? "client" : last.author_user) : null,
      unread: db.chat_messages.filter((m) => m.chat_id === c.id && m.id > (r.last_read || 0) && !m.deleted_at && m.kind !== "system" && (m.from_client || m.author_user !== me)).length,
      my_read: r.last_read || 0,
      others_read: Math.max(0, ...db.chat_members.filter((x) => x.chat_id === c.id && x.user_id !== me).map((x) => x.last_read), c.kind === "client" ? c.client_seen : 0),
      muted: !!r.muted, pinned: !!r.pinned, admin: c.kind !== "direct" && (!!r.is_admin || me === "u-owner"),
      members: db.chat_members.filter((x) => x.chat_id === c.id && !x.implicit).map((x) => x.user_id),
      depts: (db.chatDepts || []).filter((d) => d.chat_id === c.id).map((d) => d.department_id),
    };
  }).sort((x, y) => (y.pinned - x.pinned) || (x.last_at < y.last_at ? 1 : -1));
}
function insert(db, c, me, a, fromClient) {
  const kind = a.p_kind || "text", f = a.p_file || null;
  if (kind === "text" && !String(a.p_body || "").trim()) return err("empty", "22023");
  const m = { id: ++db.chatSeq, chat_id: c.id, author_user: fromClient ? null : me, from_client: !!fromClient, kind, body: (a.p_body || "").trim() || null,
    file_path: f ? f.path : null, file_name: f ? f.name : null, file_size: f ? f.size : null, file_mime: f ? f.mime : null, duration: f ? f.dur : null,
    reply_to: a.p_reply || null, meta: a.p_meta || {}, edited_at: null, deleted_at: null, created_at: new Date().toISOString() };
  db.chat_messages.push(m);
  c.last_id = m.id; c.last_at = m.created_at; c.last_text = m.body || (kind === "photo" ? "📷" : kind === "voice" ? "🎤" : kind === "file" ? "📎 " + m.file_name : "🔎");
  return m;
}

export function chatRpc(db, name, a) {
  if (!db.chats) return err("Could not find the function public." + name, "PGRST202");
  const me = db.me || "u-owner";
  const c = a.p_chat ? db.chats.find((x) => x.id === a.p_chat) : null;
  db.rpc_log.push(name);
  switch (name) {
    case "chat_people": return ok({ me, client_chats: !!db.chatPro, people: people(db), depts: DEPTS });
    case "chat_list": return ok(listJson(db, me));
    case "chat_search": {
      const q = String(a.p_q || "").toLowerCase();
      return ok(db.chat_messages.filter((m) => !m.deleted_at && m.kind !== "system" && access(db, db.chats.find((x) => x.id === m.chat_id), me) && (m.body || "").toLowerCase().includes(q))
        .map((m) => ({ id: m.id, chat_id: m.chat_id, body: m.body, at: m.created_at, author: m.author_user, client: m.from_client })));
    }
    case "chat_open_direct": {
      const key = [me, a.p_user].sort().join(":");
      let d = db.chats.find((x) => x.kind === "direct" && x.direct_key === key) || db.chats.find((x) => x.kind === "direct" && db.chat_members.some((m) => m.chat_id === x.id && m.user_id === a.p_user));
      if (!d) { d = { id: "c-" + (++db.chatSeq), workspace_id: "ws1", kind: "direct", direct_key: key, last_at: new Date().toISOString(), last_id: 0, last_text: null, client_seen: 0 }; db.chats.push(d); }
      [me, a.p_user].forEach((u) => { if (!myRow(db, d.id, u)) db.chat_members.push({ chat_id: d.id, user_id: u, is_admin: false, implicit: false, last_read: 0, muted: false, pinned: false }); });
      return ok(d.id);
    }
    case "chat_create_group": {
      if (!String(a.p_title || "").trim()) return err("bad_title", "22023");
      const g = { id: "c-" + (++db.chatSeq), workspace_id: "ws1", kind: "group", title: a.p_title.trim(), last_at: new Date().toISOString(), last_id: 0, last_text: null, client_seen: 0 };
      db.chats.push(g);
      db.chat_members.push({ chat_id: g.id, user_id: me, is_admin: true, implicit: false, last_read: 0 });
      (a.p_users || []).forEach((u) => db.chat_members.push({ chat_id: g.id, user_id: u, is_admin: false, implicit: false, last_read: 0 }));
      (a.p_depts || []).forEach((d) => (db.chatDepts = db.chatDepts || []).push({ chat_id: g.id, department_id: d }));
      insert(db, g, me, { p_kind: "system" }, false);
      db.chat_messages[db.chat_messages.length - 1].kind = "system";
      db.chat_messages[db.chat_messages.length - 1].meta = { sys: "created" };
      return ok(g.id);
    }
    case "chat_open_client": {
      let x = db.chats.find((z) => z.kind === "client" && z.client_id === a.p_client);
      if (!x) {
        if (!db.chatPro) return err("plan_chat");
        x = { id: "c-" + (++db.chatSeq), workspace_id: "ws1", kind: "client", client_id: a.p_client, last_at: new Date().toISOString(), last_id: 0, last_text: null, client_seen: 0 };
        db.chats.push(x);
        db.chat_members.push({ chat_id: x.id, user_id: me, is_admin: true, implicit: false, last_read: 0 });
      }
      return ok(x.id);
    }
    case "chat_update": {
      if (!c) return err("forbidden", "42501");
      if (a.p_title) c.title = a.p_title;
      (a.p_add_users || []).forEach((u) => { if (!myRow(db, c.id, u)) db.chat_members.push({ chat_id: c.id, user_id: u, is_admin: false, implicit: false, last_read: 0 }); });
      (a.p_add_depts || []).forEach((d) => (db.chatDepts = db.chatDepts || []).push({ chat_id: c.id, department_id: d }));
      db.chat_members = db.chat_members.filter((x) => !(x.chat_id === c.id && (a.p_remove_users || []).includes(x.user_id)));
      db.chatDepts = (db.chatDepts || []).filter((x) => !(x.chat_id === c.id && (a.p_remove_depts || []).includes(x.department_id)));
      return ok(null);
    }
    case "chat_leave": db.chat_members = db.chat_members.filter((x) => !(x.chat_id === a.p_chat && x.user_id === me)); return ok(null);
    case "chat_send": {
      if (!c || !access(db, c, me)) return err("forbidden", "42501");
      if (c.kind === "client" && !db.chatPro) return err("plan_chat");
      const m = insert(db, c, me, a, false);
      if (m.error) return m;
      const r = myRow(db, c.id, me); if (r) r.last_read = m.id;
      return ok(m.id);
    }
    case "chat_edit": { const m = db.chat_messages.find((x) => x.id === a.p_msg); if (!m || m.author_user !== me) return err("forbidden", "42501"); m.body = a.p_body; m.edited_at = new Date().toISOString(); return ok(null); }
    case "chat_delete": { const m = db.chat_messages.find((x) => x.id === a.p_msg); if (!m) return err("forbidden", "42501"); const p = m.file_path; Object.assign(m, { deleted_at: new Date().toISOString(), body: null, file_path: null }); return ok(p); }
    case "chat_read": { let r = myRow(db, a.p_chat, me); if (!r) { r = { chat_id: a.p_chat, user_id: me, implicit: true, last_read: 0 }; db.chat_members.push(r); } r.last_read = Math.max(r.last_read, a.p_upto || 0); return ok(null); }
    case "chat_react": {
      const m = db.chat_messages.find((x) => x.id === a.p_msg);
      const had = db.chat_reactions.find((x) => x.message_id === a.p_msg && x.who === me);
      db.chat_reactions = db.chat_reactions.filter((x) => !(x.message_id === a.p_msg && x.who === me));
      if (!had || had.emoji !== a.p_emoji) db.chat_reactions.push({ message_id: a.p_msg, chat_id: m.chat_id, who: me, emoji: a.p_emoji });
      return ok(null);
    }
    case "chat_pin": if (c) c.pinned_msg = a.p_msg; return ok(null);
    case "chat_prefs": { let r = myRow(db, a.p_chat, me); if (!r) { r = { chat_id: a.p_chat, user_id: me, implicit: true, last_read: 0 }; db.chat_members.push(r); } if (a.p_muted != null) r.muted = a.p_muted; if (a.p_pinned != null) r.pinned = a.p_pinned; return ok(null); }
    default: return null;
  }
}

// клиент по общей ссылке (?c=токен)
export function clientChatRpc(db, name, a) {
  if (!/^client_chat/.test(name)) return null;
  const cc = db.cabChat && a.p_token === db.cabChat.token ? db.cabChat : null;
  if (!cc) return name === "client_chat" ? ok({ on: false }) : err("not_found", "P0002");
  const c = db.chats.find((x) => x.id === cc.chat_id);
  const authorName = (id) => (PEOPLE.find((p) => p.id === id) || {}).name || "—";
  const view = (m) => ({ id: m.id, kind: m.kind, mine: m.from_client, body: m.body, author: m.from_client ? null : authorName(m.author_user), file: m.file_path, file_name: m.file_name,
    file_size: m.file_size, file_mime: m.file_mime, dur: m.duration, reply_to: m.reply_to, meta: m.meta, edited: !!m.edited_at, deleted: !!m.deleted_at, at: m.created_at,
    reactions: db.chat_reactions.filter((r) => r.message_id === m.id).map((r) => ({ e: r.emoji, me: r.who === "client" })) });
  switch (name) {
    case "client_chat": {
      const msgs = db.chat_messages.filter((m) => m.chat_id === c.id && m.kind !== "system" && (a.p_after == null || m.id > a.p_after) && (a.p_before == null || m.id < a.p_before)).slice(-80);
      return ok({ on: !!db.chatPro, chat: c.id, pinned: c.pinned_msg, seen: c.client_seen,
        team_read: Math.max(0, ...db.chat_members.filter((x) => x.chat_id === c.id).map((x) => x.last_read)),
        unread: db.chat_messages.filter((m) => m.chat_id === c.id && m.id > c.client_seen && !m.from_client && m.kind !== "system" && !m.deleted_at).length,
        messages: msgs.map(view) });
    }
    case "client_chat_open": return db.chatPro ? ok(c.id) : err("plan_chat");
    case "client_chat_send": { if (!db.chatPro) return err("plan_chat"); const m = insert(db, c, null, a, true); if (m.error) return m; c.client_seen = m.id; return ok(m.id); }
    case "client_chat_seen": c.client_seen = Math.max(c.client_seen, a.p_upto || 0); return ok(null);
    case "client_chat_react": {
      const had = db.chat_reactions.find((x) => x.message_id === a.p_msg && x.who === "client");
      db.chat_reactions = db.chat_reactions.filter((x) => !(x.message_id === a.p_msg && x.who === "client"));
      if (!had || had.emoji !== a.p_emoji) db.chat_reactions.push({ message_id: a.p_msg, chat_id: c.id, who: "client", emoji: a.p_emoji });
      return ok(null);
    }
    default: return null;
  }
}
