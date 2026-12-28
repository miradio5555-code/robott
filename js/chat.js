// =====================================================
// ULA FACTORY — раздел «Чаты» (файл 93): переписка команды и чаты с клиентами, как в Телеграме.
//   • список чатов: закреплённые сверху, непрочитанные, «без звука», поиск по чатам и по тексту сообщений;
//   • личный чат, группа (люди и целые отделы), чат клиента (клиент пишет со своей страницы по ссылке, Pro/VIP);
//   • сообщения: текст со ссылками, фото, файлы, голосовые, ответ на сообщение, пересылка, правка и удаление,
//     реакции, закреплённое сообщение, ✓ / ✓✓ «прочитано», «печатает…», «в сети», заявка клиента «Найти товар»;
//   • новое приходит сразу (Realtime), без него — раз в 20 секунд.
// Права проверяет база (файл 93). Без файла 93 раздел показывает понятное сообщение, остальной сайт работает.
// Подключается после app.js. ULA.chat: start(ws), open(), unread(), openClient(clientId)
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var $ = c.$, $$ = c.$$, esc = c.esc, toast = c.toast, state = c.state;

  var EMOJI = ["👍", "❤️", "😂", "😮", "😢", "🙏", "🔥", "✅", "👌"];
  var PAGE = 60, EDIT_HOURS = 48, MAX_FILE = 25 * 1024 * 1024;
  var S = {
    ws: null, on: false, missing: false, loaded: false, me: null, clientOn: false,
    people: {}, peopleList: [], depts: [], chats: [], open: null,
    msgs: [], reacts: {}, hasOlder: false, loadingOlder: false,
    reply: null, edit: null, q: "", found: null, urls: {}, busy: false,
    dbCh: null, rtCh: null, live: false, typing: {}, online: {}, typingSentAt: 0,
    rec: null, listTimer: null, pollTimer: null, readTimer: null, bound: false, jump: null,
    tmpN: 0, alias: {}, folder: "all", svc: []   // alias: id настоящего сообщения → ключ его временной копии (пузырь не мигает при замене)
  };
  function reduced() { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); }

  function db() { return c.db(); }
  function tr(k, v) { return t(k, v); }
  function icon(n, s) { return U.icon ? U.icon(n, s || 18) : ""; }
  function isPhone() { return window.matchMedia("(max-width: 899px)").matches; }
  function chatById(id) { return S.chats.filter(function (x) { return x.id === id; })[0] || null; }
  function cur() { return S.open ? chatById(S.open) : null; }
  function bucketOf(ch) { return ch && ch.kind === "client" ? "chat-client" : "chat-files"; }
  function rid() { return String(c.uid()).replace(/-/g, "").slice(0, 24); }
  function missingFn(err) {
    var m = String((err && (err.message || err.details)) || "");
    return (err && (err.code === "PGRST202" || err.code === "42883")) || /Could not find the function|does not exist/i.test(m);
  }

  // ---------- люди, имена, аватары ----------
  function person(id) { return S.people[id] || { id: id, name: tr("ch_someone") }; }
  function initials(name) {
    var first = function (x) { var m = /[\p{L}\p{N}]/u.exec(x); return m ? m[0] : ""; };
    var w = String(name || "").split(/\s+/).map(first).filter(Boolean);
    return ((w[0] || "?") + (w[1] || "")).toUpperCase();
  }
  function hue(s) { var h = 0; String(s || "").split("").forEach(function (ch) { h = (h * 31 + ch.charCodeAt(0)) % 360; }); return h; }
  function avaUrl(p) { return p && p.avatar ? db().storage.from("avatars").getPublicUrl(p.avatar).data.publicUrl : ""; }
  function avaHtml(seed, name, url, cls, online) {
    return '<span class="ch-ava ' + (cls || "") + '" style="--h:' + hue(seed) + '">' +
      (url ? '<img src="' + esc(url) + '" alt="" loading="lazy">' : esc(initials(name))) +
      (online ? '<i class="ch-online" aria-hidden="true"></i>' : "") + "</span>";
  }
  function otherOf(ch) {
    if (!ch || ch.kind !== "direct") return null;
    var o = (ch.members || []).filter(function (u) { return u !== S.me; })[0];
    return o ? person(o) : null;
  }
  function title(ch) {
    if (!ch) return "";
    if (ch.kind === "direct") { var o = otherOf(ch); return o ? o.name : tr("ch_someone"); }
    if (ch.kind === "client") return ch.client_name || tr("ch_client");
    return ch.title || tr("ch_group");
  }
  function chatAva(ch, cls) {
    if (ch.kind === "direct") { var o = otherOf(ch); return avaHtml(o ? o.id : ch.id, title(ch), avaUrl(o), cls, o && S.online[o.id]); }
    if (ch.kind === "group") return '<span class="ch-ava ch-ava-group ' + (cls || "") + '" style="--h:' + hue(ch.id) + '">' + icon("users", 20) + "</span>";
    return avaHtml(ch.client_id || ch.id, title(ch), "", "ch-ava-client " + (cls || ""));
  }
  function memberCount(ch) {
    var ids = {};
    (ch.members || []).forEach(function (u) { ids[u] = 1; });
    (ch.depts || []).forEach(function (d) { S.peopleList.forEach(function (p) { if (p.dept === d) ids[p.id] = 1; }); });
    return Object.keys(ids).length;
  }

  // ---------- время ----------
  function dayKey(s) { var d = new Date(s); return d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate(); }
  function hhmm(s) { try { return new Date(s).toLocaleTimeString(c.locale(), { hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; } }
  function dayLabel(s) {
    var d = new Date(s), now = new Date(), y = new Date(); y.setDate(now.getDate() - 1);
    if (dayKey(d) === dayKey(now)) return tr("ch_today");
    if (dayKey(d) === dayKey(y)) return tr("ch_yesterday");
    var o = { day: "numeric", month: "long" };
    if (d.getFullYear() !== now.getFullYear()) o.year = "numeric";
    return d.toLocaleDateString(c.locale(), o);
  }
  function listTime(s) {
    if (!s) return "";
    var d = new Date(s), now = new Date();
    if (dayKey(d) === dayKey(now)) return hhmm(s);
    if (now - d < 6 * 864e5) return d.toLocaleDateString(c.locale(), { weekday: "short" });
    return d.toLocaleDateString(c.locale(), { day: "2-digit", month: "2-digit" });
  }
  function sizeStr(n) {
    n = Number(n) || 0;
    return n < 1024 ? n + " B" : n < 1048576 ? Math.round(n / 1024) + " KB" : (n / 1048576).toFixed(1) + " MB";
  }
  function durStr(s) { s = Math.max(0, Math.round(Number(s) || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }

  // текст: экранируем и превращаем ссылки в кликабельные
  function richText(s) {
    var out = "", re = /\bhttps?:\/\/[^\s<>"']+/gi, last = 0, m;
    s = String(s || "");
    while ((m = re.exec(s))) {
      var url = m[0].replace(/[.,;:!?)\]]+$/, "");
      out += esc(s.slice(last, m.index)) + '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(url) + "</a>";
      last = m.index + url.length;
      re.lastIndex = last;
    }
    return (out + esc(s.slice(last))).replace(/\n/g, "<br>");
  }

  // =====================================================
  //  ЗАГРУЗКА
  // =====================================================
  // включены ли чаты в этом кабинете — как было в прошлый раз (чтобы раздел был в меню сразу)
  function prime(ws) {
    S.ws = ws; S.loaded = false;
    try { S.on = !!ws && localStorage.getItem("ula_ch_on_" + ws.id) === "1"; } catch (e) { S.on = false; }
    document.body.classList.toggle("ch-on", S.on);
  }
  // true — включённость поменялась (меню нужно перестроить)
  async function start(ws) {
    stopLive();
    if (!S.ws || !ws || S.ws.id !== ws.id) prime(ws);
    var was = S.on;
    S.ws = ws; S.on = false; S.missing = false; S.loaded = false; S.chats = []; S.open = null; S.msgs = []; clientsCache = null;
    if (!ws || !db()) { S.loaded = true; return was !== S.on; }
    try {
      var r = await db().rpc("chat_people", { p_ws: ws.id });
      if (r.error) throw r.error;
      applyPeople(r.data || {});
      S.on = true;
      await loadList();
      startLive();
      // ссылка из push-уведомления (sw.js): ?chat=… — открыть этот чат и убрать метку из адреса
      var deep = new URLSearchParams(location.search).get("chat");
      if (deep) {
        try { var u = new URL(location.href); u.searchParams.delete("chat"); history.replaceState(null, "", u.pathname + u.search + u.hash); } catch (e) { /* ignore */ }
        if (chatById(deep)) { c.switchTab("chats"); openChat(deep); }
      }
    } catch (err) {
      S.missing = missingFn(err);
      if (!S.missing) console.warn("chats", err);
    }
    S.loaded = true;
    document.body.classList.toggle("ch-on", S.on);
    try { localStorage.setItem("ula_ch_on_" + ws.id, S.on ? "1" : "0"); } catch (e) { /* ignore */ }
    updateBadge();
    if (state.tab === "chats") render();
    return was !== S.on;
  }
  function applyPeople(d) {
    S.me = d.me || (state.me && state.me.user_id) || null;
    S.clientOn = !!d.client_chats;
    S.peopleList = d.people || [];
    S.depts = d.depts || [];
    S.people = {};
    S.peopleList.forEach(function (p) { S.people[p.id] = p; });
  }

  async function loadList() {
    if (!S.ws) return;
    var r = await db().rpc("chat_list", { p_ws: S.ws.id });
    if (r.error) throw r.error;
    S.chats = r.data || [];
    updateBadge();
    if (state.tab === "chats") { renderList(); if (S.open) { renderHead(); renderLog(false); } }
  }
  function reloadListSoon() {
    clearTimeout(S.listTimer);
    S.listTimer = setTimeout(function () { loadList().catch(function () { /* попробуем позже */ }); }, 350);
  }

  function unread() {
    return S.chats.reduce(function (s, ch) { return s + (ch.muted ? 0 : Number(ch.unread) || 0); }, 0);
  }
  function updateBadge() {
    var n = S.on ? unread() : 0;
    ["#chats-badge", "#bn-chats-badge"].forEach(function (sel) {
      var b = $(sel);
      if (!b) return;
      b.textContent = n > 99 ? "99+" : String(n);
      b.classList.toggle("hidden", !n);
    });
    if (U.msghub && U.msghub.paint) U.msghub.paint();
  }

  // ---------- сообщения открытого чата ----------
  async function loadMsgs(id, opts) {
    opts = opts || {};
    var q = db().from("chat_messages").select("*").eq("chat_id", id).order("id", { ascending: false }).limit(PAGE);
    if (opts.before) q = q.lt("id", opts.before);
    var r = await q;
    if (r.error) throw r.error;
    var rows = (r.data || []).slice().reverse();
    if (S.open !== id) return;
    if (opts.before) { S.msgs = rows.concat(S.msgs); }
    else S.msgs = rows;
    S.hasOlder = (r.data || []).length === PAGE;
    await Promise.all([loadReacts(id), signFiles()]);
  }
  async function loadNewer(id) {
    var real = S.msgs.filter(function (m) { return !m.pending; });
    var last = real.length ? real[real.length - 1].id : 0;
    var r = await db().from("chat_messages").select("*").eq("chat_id", id).gt("id", last).order("id", { ascending: true }).limit(200);
    if (r.error || S.open !== id) return;
    (r.data || []).forEach(upsertMsg);
    await signFiles();
  }
  async function loadAround(id, mid) {
    var a = await db().from("chat_messages").select("*").eq("chat_id", id).lte("id", mid).order("id", { ascending: false }).limit(30);
    var b = await db().from("chat_messages").select("*").eq("chat_id", id).gt("id", mid).order("id", { ascending: true }).limit(400);
    if (a.error || b.error || S.open !== id) return;
    S.msgs = (a.data || []).slice().reverse().concat(b.data || []);
    S.hasOlder = (a.data || []).length === 30;
    await Promise.all([loadReacts(id), signFiles()]);
  }
  async function loadReacts(id) {
    var r = await db().from("chat_reactions").select("message_id, who, emoji").eq("chat_id", id);
    if (r.error || S.open !== id) return;
    S.reacts = {};
    (r.data || []).forEach(function (x) { (S.reacts[x.message_id] = S.reacts[x.message_id] || []).push(x); });
  }
  function upsertMsg(m) {
    if (!m || m.chat_id !== S.open) return;
    for (var i = 0; i < S.msgs.length; i++) {
      if (S.msgs[i].id === m.id) { S.msgs[i] = m; return; }
    }
    if (!m.from_client && m.author_user === S.me && m.kind === "text") {
      var tmp = S.msgs.filter(function (x) { return x.pending && x.body === m.body; })[0];
      if (tmp) { S.alias[m.id] = tmp.id; S.msgs = S.msgs.filter(function (x) { return x !== tmp; }); }
    }
    S.msgs.push(m);
    S.msgs.sort(function (a, b) { return (a.pending ? 1e15 : a.id) - (b.pending ? 1e15 : b.id); });
  }
  function msgById(id) { return S.msgs.filter(function (m) { return m.id === id; })[0] || null; }

  // закрытое хранилище — временные ссылки; файлы чатов клиентов — постоянные ссылки
  async function signFiles() {
    var ch = cur();
    if (!ch || ch.kind === "client") return;
    var need = S.msgs.map(function (m) { return m.file_path; }).filter(function (p, i, a) {
      var x = S.urls[p];
      return p && a.indexOf(p) === i && !(x && Date.now() - x.at < 50 * 60 * 1000);
    });
    if (!need.length) return;
    try {
      var r = await db().storage.from("chat-files").createSignedUrls(need, 3600);
      (r.data || []).forEach(function (x) { if (x && x.signedUrl && !x.error) S.urls[x.path] = { u: x.signedUrl, at: Date.now() }; });
    } catch (e) { console.warn("chat files", e); }
  }
  function fileUrl(path, ch) {
    if (!path) return "";
    ch = ch || cur();
    if (ch && ch.kind === "client") return db().storage.from("chat-client").getPublicUrl(path).data.publicUrl;
    return (S.urls[path] || {}).u || "";
  }

  // ---------- «прочитано» ----------
  function markReadSoon() {
    clearTimeout(S.readTimer);
    S.readTimer = setTimeout(markRead, 500);
  }
  function markRead() {
    var ch = cur();
    if (!ch || document.hidden || state.tab !== "chats" || !S.msgs.length) return;
    var last = S.msgs[S.msgs.length - 1].id;
    if (last <= (Number(ch.my_read) || 0)) return;
    ch.my_read = last; ch.unread = 0;
    updateBadge(); renderList();
    db().rpc("chat_read", { p_chat: ch.id, p_upto: last }).then(function () { /* ok */ }, function () { /* ok */ });
  }

  // =====================================================
  //  ЖИВЫЕ ОБНОВЛЕНИЯ
  // =====================================================
  function startLive() {
    var d = db();
    if (!d || !d.channel || !S.ws) return;
    var ws = S.ws.id;
    S.dbCh = d.channel("chat-db-" + ws)
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_messages" }, onMsgRow)
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_reactions" }, function () {
        if (S.open) loadReacts(S.open).then(function () { renderLog(false); });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "chats" }, reloadListSoon)
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_members" }, reloadListSoon)
      .subscribe(function (st) {
        var was = S.live;
        S.live = st === "SUBSCRIBED";
        if (S.live && !was) { reloadListSoon(); if (S.open) loadNewer(S.open).then(function () { renderLog(false); }); }
      });
    // «в сети» и «печатает…»
    S.rtCh = d.channel("chat-rt-" + ws, { config: { presence: { key: String(S.me || "") } } });
    S.rtCh.on("presence", { event: "sync" }, function () {
      var st = S.rtCh.presenceState(), on = {};
      Object.keys(st).forEach(function (k) { on[k] = true; });
      S.online = on;
      if (state.tab === "chats") { renderList(); renderHead(); }
    }).on("broadcast", { event: "typing" }, function (msg) {
      var p = msg.payload || {};
      if (!p.c || !p.u || p.u === S.me) return;
      (S.typing[p.c] = S.typing[p.c] || {})[p.u] = Date.now() + 4500;
      if (state.tab === "chats") { renderHead(); renderList(); }
      setTimeout(function () { if (state.tab === "chats") { renderHead(); renderList(); } }, 4600);
    }).subscribe(function (st) { if (st === "SUBSCRIBED" && S.me) S.rtCh.track({ u: S.me }); });
    // запасной путь: если Realtime не подключился
    clearInterval(S.pollTimer);
    S.pollTimer = setInterval(function () {
      if (S.live || document.hidden) return;
      loadList().catch(function () { /* ignore */ });
      if (S.open) loadNewer(S.open).then(function () { renderLog(false); markReadSoon(); });
    }, 20000);
  }
  function stopLive() {
    var d = db();
    [S.dbCh, S.rtCh].forEach(function (ch) { if (ch && d) d.removeChannel(ch); });
    S.dbCh = S.rtCh = null; S.live = false; S.online = {}; S.typing = {};
    clearInterval(S.pollTimer);
  }

  function onMsgRow(p) {
    var m = p.new && p.new.id ? p.new : null;
    if (m && m.chat_id === S.open) {
      upsertMsg(m);
      signFiles().then(function () { renderLog(false); markReadSoon(); });
    }
    reloadListSoon();
    if (p.eventType !== "INSERT" || !m || m.kind === "system" || (!m.from_client && m.author_user === S.me)) return;
    var ch = chatById(m.chat_id);
    if (ch && ch.muted) return;
    var visible = state.tab === "chats" && S.open === m.chat_id && !document.hidden;
    if (visible) return;
    if (U.alerts && U.alerts.ping) {
      var who = m.from_client ? (ch ? title(ch) : tr("ch_client")) : person(m.author_user).name;
      U.alerts.ping({ title: (ch && ch.kind !== "direct" ? title(ch) + " · " : "") + who, body: previewOf(m), tag: "chat-" + m.chat_id });
    }
  }
  function previewOf(m) {
    if (m.deleted_at) return tr("ch_deleted");
    var b = m.body ? String(m.body).replace(/\s+/g, " ").slice(0, 120) : "";
    if (m.kind === "photo") return "📷 " + (b || tr("ch_photo"));
    if (m.kind === "voice") return "🎤 " + tr("ch_voice");
    if (m.kind === "file") return "📎 " + (m.file_name || tr("ch_file"));
    if (m.kind === "product") return "🔎 " + (b || tr("ch_product"));
    return b;
  }
  function typingNames(chatId) {
    var t0 = S.typing[chatId] || {}, now = Date.now();
    return Object.keys(t0).filter(function (u) { return t0[u] > now; }).map(function (u) { return person(u).name; });
  }
  function sendTyping() {
    if (!S.rtCh || !S.rtCh.send || !S.open || Date.now() - S.typingSentAt < 2500) return;
    S.typingSentAt = Date.now();
    S.rtCh.send({ type: "broadcast", event: "typing", payload: { c: S.open, u: S.me } });
  }

  // =====================================================
  //  ЭКРАН
  // =====================================================
  function open() {
    bind();
    render();
    if (S.on) loadList().catch(function () { /* ignore */ });
  }
  function render() {
    bind();
    var box = $("#ch-root");
    if (!box) return;
    if (!S.loaded) { box.innerHTML = '<div class="state-box">' + esc(tr("loading")) + "</div>"; return; }
    if (!S.on) {
      box.innerHTML = '<div class="state-box"><strong>' + esc(tr("ch_title")) + "</strong><br>" + esc(tr(S.missing ? "ch_missing" : "ch_no_access")) + "</div>";
      return;
    }
    if (!$("#ch-list")) {
      box.innerHTML =
        '<div class="ch-wrap">' +
          '<aside class="ch-side">' +
            '<div class="ch-side-head"><h1 class="page-title">' + esc(tr("ch_title")) + '</h1>' +
              '<button type="button" class="btn btn-primary ch-new" data-ch="new" data-plus="bn_p_chat">' + icon("plus", 18) + "<span>" + esc(tr("ch_new")) + "</span></button></div>" +
            '<p class="page-sub ch-sub">' + esc(tr("ch_sub")) + "</p>" +
            '<input id="ch-search" class="search" type="search" autocomplete="off" placeholder="' + esc(tr("ch_search")) + '">' +
            // папки, как в Телеграме: все чаты, только клиенты, только команда (личные и группы)
            '<nav id="ch-folders" class="chips ch-folders" role="tablist" aria-label="' + esc(tr("ch_title")) + '"></nav>' +
            '<div id="ch-list" class="ch-list" role="list"></div>' +
          "</aside>" +
          '<section id="ch-main" class="ch-main ch-gone"></section>' +
        "</div>";
      $("#ch-search").value = S.q;
      if (U.msghub && U.msghub.paint) U.msghub.paint();
    }
    renderList();
    renderMain();
  }

  // ---------- папки и другие переписки ----------
  function inFolder(ch, f) { return f === "clients" ? ch.kind === "client" : f === "team" ? ch.kind !== "client" : true; }
  function renderFolders() {
    var nav = $("#ch-folders");
    if (!nav) return;
    var hasClients = S.clientOn || S.chats.some(function (ch) { return ch.kind === "client"; });
    var fs = hasClients ? ["all", "clients", "team"] : ["all", "team"];
    if (fs.indexOf(S.folder) === -1) S.folder = "all";
    nav.innerHTML = fs.map(function (f) {
      var n = S.chats.filter(function (ch) { return inFolder(ch, f) && Number(ch.unread) > 0; }).length;
      return '<button type="button" class="chip' + (S.folder === f ? " active" : "") + '" role="tab" aria-selected="' + (S.folder === f) + '" data-folder="' + f + '">' +
        esc(tr("ch_f_" + f)) + (n ? " <b>" + n + "</b>" : "") + "</button>";
    }).join("");
  }
  var SVC = { support: { ico: "lifebuoy", t: "ch_svc_support", d: "ch_svc_support_d" }, clients: { ico: "message", t: "ch_svc_wa", d: "ch_svc_wa_d" },
    fx: { ico: "swap", t: "ch_svc_fx", d: "ch_svc_fx_d" }, team: { ico: "select", t: "ch_svc_team", d: "ch_svc_team_d" } };
  function svcHtml() {
    if (!S.svc.length) return "";
    return '<div class="ch-svc" id="ch-svc">' + S.svc.map(function (c) {
      var m = SVC[c.k];
      if (!m) return "";
      return '<button type="button" class="ch-item ch-svc-item" data-svc="' + c.k + '">' +
        '<span class="ch-ava ch-svc-ava ch-svc-' + c.k + '">' + icon(m.ico, 22) + "</span>" +
        '<span class="ch-item-t"><span class="ch-item-row"><b>' + esc(tr(m.t)) + "</b>" + '<span class="ch-svc-go" aria-hidden="true">›</span></span>' +
        '<span class="ch-item-row"><span class="ch-prev">' + esc(tr(m.d)) + "</span>" +
        (c.n ? '<b class="ch-n">' + (c.n > 99 ? "99+" : c.n) + "</b>" : "") + "</span></span></button>";
    }).join("") + "</div>";
  }
  function paintServices(list) {
    var key = JSON.stringify(list.map(function (c) { return [c.k, c.n]; }));
    if (key === S.svcKey) return;
    S.svcKey = key; S.svc = list;
    renderList();
  }

  // ---------- список чатов ----------
  function renderList() {
    var box = $("#ch-list");
    if (!box) return;
    var q = S.q.trim().toLowerCase();
    renderFolders();
    var list = S.chats.filter(function (ch) {
      if (!inFolder(ch, S.folder)) return false;
      if (!q) return true;
      return (title(ch) + " " + (ch.client_phone || "") + " " + (ch.last_text || "")).toLowerCase().indexOf(q) !== -1;
    });
    var html = list.map(function (ch) {
      var typing = typingNames(ch.id), n = Number(ch.unread) || 0;
      var mine = ch.last_author && ch.last_author === S.me;
      var prev = typing.length ? '<span class="ch-typing">' + esc(tr("ch_typing")) + "</span>"
        : esc((mine ? tr("ch_you") + ": " : ch.kind !== "direct" && ch.last_author && ch.last_author !== "client" ? person(ch.last_author).name + ": " : "") + (ch.last_text || tr("ch_no_msgs")));
      return '<button type="button" class="ch-item' + (ch.id === S.open ? " on" : "") + '" data-open="' + esc(ch.id) + '" role="listitem">' +
        chatAva(ch) +
        '<span class="ch-item-t"><span class="ch-item-row"><b>' + esc(title(ch)) + "</b>" +
          (ch.kind === "client" ? '<span class="ch-tag">' + esc(tr("ch_client")) + "</span>" : ch.kind === "group" ? '<span class="ch-tag ch-tag-group">' + esc(tr("ch_group_tag")) + "</span>" : "") +
          (ch.muted ? '<span class="ch-muted" title="' + esc(tr("ch_muted")) + '">' + icon("bell", 13) + "</span>" : "") +
          '<span class="ch-time">' + (mine && ch.last_id ? '<span class="ch-ticks' + (Number(ch.others_read) >= Number(ch.last_id) ? " read" : "") + '">' + (Number(ch.others_read) >= Number(ch.last_id) ? "✓✓" : "✓") + "</span> " : "") + esc(listTime(ch.last_at)) + "</span></span>" +
          '<span class="ch-item-row"><span class="ch-prev">' + prev + "</span>" +
          (ch.pinned ? '<span class="ch-pinned" aria-hidden="true">' + icon("pin", 13) + "</span>" : "") +
          (n ? '<b class="ch-n' + (ch.muted ? " mute" : "") + '">' + (n > 99 ? "99+" : n) + "</b>" : "") + "</span></span></button>";
    }).join("");
    if (!S.chats.length) html = '<div class="ch-empty-list"><p>' + esc(tr("ch_empty_list")) + "</p></div>";
    else if (!list.length && !q) html = '<div class="ch-empty-list"><p>' + esc(tr("ch_f_empty_" + S.folder)) + "</p></div>";
    // «Все»: сверху — другие переписки (поддержка, WhatsApp, обмен); они открывают свои разделы
    if (S.folder === "all" && !q) html = svcHtml() + (S.svc.length && list.length ? '<p class="ch-list-h">' + esc(tr("ch_list_h")) + "</p>" : "") + html;
    else if (!list.length && !(S.found && S.found.length)) html = '<p class="fine-print ch-pad">' + esc(tr("nothing_found")) + "</p>";
    if (S.found && S.found.length) {
      html += '<div class="ch-found-h">' + esc(tr("ch_found_msgs")) + "</div>" + S.found.map(function (m) {
        var ch = chatById(m.chat_id);
        if (!ch) return "";
        return '<button type="button" class="ch-item ch-found" data-open="' + esc(ch.id) + '" data-jump="' + m.id + '">' + chatAva(ch) +
          '<span class="ch-item-t"><span class="ch-item-row"><b>' + esc(title(ch)) + '</b><span class="ch-time">' + esc(listTime(m.at)) + "</span></span>" +
          '<span class="ch-item-row"><span class="ch-prev">' + esc(m.body || "") + "</span></span></span></button>";
      }).join("");
    }
    box.innerHTML = html;
  }

  var searchTimer = null;
  function onSearch(v) {
    S.q = v;
    renderList();
    clearTimeout(searchTimer);
    if (v.trim().length < 2) { S.found = null; renderList(); return; }
    searchTimer = setTimeout(async function () {
      var r = await db().rpc("chat_search", { p_ws: S.ws.id, p_q: v.trim() });
      if (!r.error && S.q === v) { S.found = r.data || []; renderList(); }
    }, 350);
  }

  // ---------- открытый чат ----------
  async function openChat(id, jumpTo) {
    if (!chatById(id)) return;
    stopRecording(true);
    S.open = id; S.reply = null; S.edit = null; S.msgs = []; S.reacts = {}; S.jump = jumpTo || null;
    render();
    // телефон: переписка выезжает справа — вернуть её на страницу, дать браузеру кадр, потом поехать
    var mainEl = $("#ch-main");
    if (mainEl) { mainEl.classList.remove("ch-gone"); void mainEl.offsetWidth; }
    document.body.classList.toggle("ch-in", isPhone());
    if (c.armBack) c.armBack();   // на телефоне «назад» (кнопка, жест) закрывает чат, а не уходит с сайта
    try {
      if (jumpTo) await loadAround(id, jumpTo); else await loadMsgs(id);
    } catch (err) { c.handleError(err); }
    renderMain();
    markReadSoon();
    if (!isPhone()) { var inp = $("#ch-input"); if (inp) inp.focus(); }
  }
  function closeChat() {
    stopRecording(true);
    S.open = null;
    var phone = document.body.classList.contains("ch-in");
    document.body.classList.remove("ch-in");
    renderList();
    // на телефоне переписка уезжает вправо (style.css) — очищаем её, когда уехала
    var hide = function () { if (S.open) return; renderMain(); var m = $("#ch-main"); if (m) m.classList.add("ch-gone"); };
    if (phone && !reduced()) setTimeout(hide, 300); else hide();
  }

  function renderMain() {
    var main = $("#ch-main");
    if (!main) return;
    var ch = cur();
    $(".ch-wrap").classList.toggle("has-open", !!ch);
    if (!ch) {
      main.innerHTML = '<div class="ch-pick">' + icon("message", 40) + "<p>" + esc(tr("ch_pick")) + "</p></div>";
      return;
    }
    if (!$("#ch-log") || main.getAttribute("data-chat") !== ch.id) {
      main.setAttribute("data-chat", ch.id);
      main.innerHTML =
        '<header class="ch-head" id="ch-head"></header>' +
        '<div id="ch-pinbar" class="ch-pinbar hidden"></div>' +
        '<div id="ch-log" class="ch-log" aria-live="polite"></div>' +
        '<button type="button" id="ch-down" class="ch-down hidden" data-ch="down" aria-label="' + esc(tr("ch_down")) + '">↓<b id="ch-down-n"></b></button>' +
        '<div class="ch-compose" id="ch-compose">' +
          '<div id="ch-bar" class="ch-bar hidden"></div>' +
          '<div id="ch-recbar" class="ch-recbar hidden"><i class="ch-rec-dot"></i><span id="ch-rec-t">0:00</span>' +
            '<button type="button" class="ch-icon" data-ch="rec-cancel" aria-label="' + esc(tr("cancel")) + '">' + icon("x", 20) + "</button>" +
            '<button type="button" class="ch-send" data-ch="rec-send" aria-label="' + esc(tr("ch_send")) + '">' + icon("send", 20) + "</button></div>" +
          '<div class="ch-row" id="ch-row">' +
            '<button type="button" class="ch-icon" data-ch="attach" aria-label="' + esc(tr("ch_attach")) + '" title="' + esc(tr("ch_attach")) + '">' + icon("clip", 22) + "</button>" +
            '<textarea id="ch-input" rows="1" maxlength="4000" placeholder="' + esc(tr("ch_placeholder")) + '"></textarea>' +
            '<button type="button" class="ch-icon ch-mic" data-ch="mic" aria-label="' + esc(tr("ch_voice")) + '" title="' + esc(tr("ch_voice")) + '">' + icon("mic", 22) + "</button>" +
            '<button type="button" class="ch-send hidden" data-ch="send" aria-label="' + esc(tr("ch_send")) + '">' + icon("send", 20) + "</button>" +
          "</div>" +
          '<input id="ch-file" type="file" multiple hidden>' +
        "</div>";
      bindLog();
    }
    renderHead();
    renderLog(true);
    renderBar();
    syncSendBtn();
    var plan = ch.kind === "client" && !S.clientOn;
    $("#ch-compose").classList.toggle("ch-locked", plan);
    $("#ch-input").disabled = plan;
    $("#ch-input").placeholder = plan ? tr("ch_plan_locked") : tr("ch_placeholder");
  }

  function renderHead() {
    var head = $("#ch-head"), ch = cur();
    if (!head || !ch) return;
    var typing = typingNames(ch.id), sub;
    if (typing.length) sub = '<span class="ch-typing">' + esc(ch.kind === "direct" ? tr("ch_typing") : tr("ch_typing_who", { name: typing.join(", ") })) + "</span>";
    else if (ch.kind === "direct") { var o = otherOf(ch); sub = esc(o && S.online[o.id] ? tr("ch_online") : (o && o.title) || ""); }
    else if (ch.kind === "client") sub = esc(tr("ch_client_sub", { n: memberCount(ch) }) + (ch.client_phone ? " · " + ch.client_phone : ""));
    else sub = esc(tr("ch_members_n", { n: memberCount(ch) }));
    head.innerHTML =
      // «Назад» к списку чатов — крупная стрелка и цифра непрочитанных в других чатах, как в Телеграме
      '<button type="button" class="ch-back" data-ch="back" aria-label="' + esc(tr("ch_back_list")) + '">' + icon("back", 26) +
        (function () { var n = unread() - (Number(ch.unread) || 0); return n > 0 ? '<b class="ch-back-n">' + (n > 99 ? "99+" : n) + "</b>" : ""; })() + "</button>" +
      '<button type="button" class="ch-head-who" data-ch="info">' + chatAva(ch, "sm") +
        '<span class="ch-head-t"><b>' + esc(title(ch)) + "</b><small>" + sub + "</small></span></button>" +
      '<button type="button" class="ch-icon" data-ch="info" aria-label="' + esc(tr("ch_info")) + '" title="' + esc(tr("ch_info")) + '">⋯</button>';
    // закреплённое сообщение
    var bar = $("#ch-pinbar"), pm = ch.pinned_msg ? msgById(Number(ch.pinned_msg)) : null;
    if (bar) {
      bar.classList.toggle("hidden", !ch.pinned_msg);
      bar.innerHTML = ch.pinned_msg ? '<button type="button" class="ch-pin-go" data-jump="' + ch.pinned_msg + '">' + icon("pin", 15) +
        "<span><b>" + esc(tr("ch_pinned")) + "</b><small>" + esc(pm ? previewOf(pm) : "…") + "</small></span></button>" +
        '<button type="button" class="ch-icon" data-ch="unpin" aria-label="' + esc(tr("ch_unpin")) + '">' + icon("x", 16) + "</button>" : "";
    }
  }

  function sysText(m) {
    var me = m.meta || {}, who = person(m.author_user).name;
    var names = function (ids) { return (ids || []).map(function (u) { return person(u).name; }); };
    var depts = function (ids) { return (ids || []).map(function (d) { var x = S.depts.filter(function (z) { return z.id === d; })[0]; return x ? "«" + x.name + "»" : ""; }).filter(Boolean); };
    if (me.sys === "created") return tr("ch_sys_created", { name: who });
    if (me.sys === "title") return tr("ch_sys_title", { name: who, title: me.title || "" });
    if (me.sys === "added") return tr("ch_sys_added", { name: who, list: names(me.users).concat(depts(me.depts)).join(", ") });
    if (me.sys === "removed") return tr("ch_sys_removed", { name: who, list: names(me.users).concat(depts(me.depts)).join(", ") });
    if (me.sys === "left") return tr("ch_sys_left", { name: who });
    return "";
  }

  function sameGroup(a, b) {
    return !!a && !!b && a.kind !== "system" && b.kind !== "system" && a.from_client === b.from_client && a.author_user === b.author_user &&
      dayKey(a.created_at) === dayKey(b.created_at) && Math.abs(new Date(b.created_at) - new Date(a.created_at)) < 5 * 60000;
  }
  function msgHtml(m, prev, ch, next) {
    if (m.kind === "system") return '<div class="ch-sys">' + esc(sysText(m)) + "</div>";
    var mine = !m.from_client && m.author_user === S.me;
    var sameAuthor = sameGroup(prev, m), lastInGroup = !sameGroup(m, next);
    var author = m.from_client ? title(ch) : person(m.author_user).name;
    var showName = !mine && ch.kind !== "direct" && !sameAuthor;
    var meta = m.meta || {}, body = "";
    if (m.deleted_at) {
      body = '<p class="ch-deleted">' + esc(tr("ch_deleted")) + "</p>";
    } else {
      if (meta.fwd) body += '<div class="ch-fwd">' + esc(tr("ch_fwd_from", { name: meta.fwd })) + "</div>";
      if (m.reply_to) {
        var r = msgById(Number(m.reply_to));
        body += '<button type="button" class="ch-quote" data-jump="' + m.reply_to + '"><b>' +
          esc(r ? (r.from_client ? title(ch) : person(r.author_user).name) : "…") + "</b><span>" + esc(r ? previewOf(r) : tr("ch_quote_old")) + "</span></button>";
      }
      var url = fileUrl(m.file_path, ch);
      if (m.kind === "photo") {
        body += '<button type="button" class="ch-photo" data-photo="' + m.id + '"' + (meta.w && meta.h ? ' style="aspect-ratio:' + Number(meta.w) + "/" + Number(meta.h) + '"' : "") + ">" +
          (url ? '<img src="' + esc(url) + '" alt="" loading="lazy">' : '<span class="ch-ph-wait">' + icon("camera", 28) + "</span>") + "</button>";
      } else if (m.kind === "file") {
        body += '<a class="ch-filecard" ' + (url ? 'href="' + esc(url) + '" target="_blank" rel="noopener" download="' + esc(m.file_name || "file") + '"' : "") + ">" +
          '<span class="ch-file-ico">' + icon("file", 22) + '</span><span class="ch-file-t"><b>' + esc(m.file_name || tr("ch_file")) + "</b><small>" + esc(sizeStr(m.file_size)) + "</small></span></a>";
      } else if (m.kind === "voice") {
        body += '<div class="ch-voice">' + (url ? '<audio controls preload="none" src="' + esc(url) + '"></audio>' : "") + '<small>' + esc(durStr(m.duration)) + "</small></div>";
      } else if (m.kind === "product") {
        body += '<div class="ch-product"><b>' + icon("search", 16) + ' ' + esc(tr("ch_product_req")) + "</b>" +
          (url ? '<button type="button" class="ch-photo" data-photo="' + m.id + '"><img src="' + esc(url) + '" alt="" loading="lazy"></button>' : "") +
          (meta.link ? '<a href="' + esc(/^https?:\/\//i.test(meta.link) ? meta.link : "") + '" target="_blank" rel="noopener noreferrer">' + esc(meta.link) + "</a>" : "") +
          (meta.qty ? "<span>" + esc(tr("ch_qty")) + ": " + esc(meta.qty) + "</span>" : "") +
          (meta.price ? "<span>" + esc(tr("ch_price")) + ": " + esc(meta.price) + "</span>" : "") +
          (!m.from_client ? "" : '<button type="button" class="btn btn-sm" data-order="' + m.id + '" data-write>' + esc(tr("ch_make_order")) + "</button>") + "</div>";
      }
      if (m.body && m.kind !== "product") body += '<div class="ch-text">' + richText(m.body) + "</div>";
      else if (m.body) body += '<div class="ch-text">' + richText(m.body) + "</div>";
    }
    var reacts = m.deleted_at ? [] : (S.reacts[m.id] || []), groups = {};
    reacts.forEach(function (x) { (groups[x.emoji] = groups[x.emoji] || []).push(x.who); });
    var reactHtml = Object.keys(groups).length ? '<div class="ch-reacts">' + Object.keys(groups).map(function (e) {
      var me = groups[e].indexOf(String(S.me)) !== -1;
      var who = groups[e].map(function (w) { return w === "client" ? title(ch) : person(w).name; }).join(", ");
      return '<button type="button" class="ch-react' + (me ? " me" : "") + '" data-react="' + m.id + '" data-e="' + esc(e) + '" title="' + esc(who) + '">' + e + (groups[e].length > 1 ? " " + groups[e].length : "") + "</button>";
    }).join("") + "</div>" : "";
    var read = mine && !m.pending && Number(ch.others_read) >= m.id;
    return '<div class="ch-msg' + (mine ? " me" : "") + (sameAuthor ? " cont" : "") + (lastInGroup ? " last" : "") + (m.pending ? " pending" : "") + (m.id === S.jump ? " flash" : "") + '" data-mid="' + m.id + '">' +
      (!mine && ch.kind !== "direct" ? (!lastInGroup ? '<span class="ch-ava-gap"></span>' : (m.from_client ? avaHtml(ch.client_id, author, "", "xs") : avaHtml(m.author_user, author, avaUrl(person(m.author_user)), "xs"))) : "") +
      '<div class="ch-bubble' + (m.kind === "photo" && !m.body ? " media" : "") + '">' +
        (showName ? '<b class="ch-author" style="--h:' + hue(m.from_client ? ch.client_id : m.author_user) + '">' + esc(author) + (m.from_client ? ' <span class="ch-tag">' + esc(tr("ch_client")) + "</span>" : "") + "</b>" : "") +
        body + reactHtml +
        '<span class="ch-meta">' + (m.edited_at && !m.deleted_at ? esc(tr("ch_edited")) + " · " : "") + esc(hhmm(m.created_at)) +
          (mine ? (m.pending ? ' <span class="ch-ticks wait" title="' + esc(tr("ch_sending")) + '">' + icon("clock", 12) + "</span>"
            : ' <span class="ch-ticks' + (read ? " read" : "") + '" title="' + esc(tr(read ? "ch_read" : "ch_sent")) + '">' + (read ? "✓✓" : "✓") + "</span>") : "") + "</span>" +
        (m.deleted_at || m.pending ? "" : '<button type="button" class="ch-more" data-menu="' + m.id + '" aria-label="' + esc(tr("ch_actions")) + '">⌄</button>') +
      "</div></div>";
  }

  function nearBottom(log) { return log.scrollHeight - log.scrollTop - log.clientHeight < 140; }
  function renderLog(forceBottom) {
    var log = $("#ch-log"), ch = cur();
    if (!log || !ch) return;
    var stick = forceBottom || nearBottom(log), prevH = log.scrollHeight, prevTop = log.scrollTop;
    var first = !log.firstChild, items = [];
    if (S.hasOlder) items.push({ k: "older", h: '<button type="button" class="ch-older" data-ch="older">' + esc(tr("ch_older")) + "</button>" });
    var lastDay = "";
    if (!S.msgs.length) items.push({ k: "empty", h: '<div class="ch-empty">' + esc(tr(ch.kind === "client" ? "ch_empty_client" : "ch_empty")) + "</div>" });
    S.msgs.forEach(function (m, i) {
      var dk = dayKey(m.created_at);
      if (dk !== lastDay) { items.push({ k: "d:" + dk, h: '<div class="ch-day"><span>' + esc(dayLabel(m.created_at)) + "</span></div>" }); lastDay = dk; }
      items.push({ k: "m:" + (S.alias[m.id] || m.id), h: msgHtml(m, S.msgs[i - 1], ch, S.msgs[i + 1]), msg: true });
    });
    if (typingNames(ch.id).length) items.push({ k: "typing", h: '<div class="ch-typing-row"><span class="ch-dots"><i></i><i></i><i></i></span></div>' });
    patchLog(log, items, !first && !S.loadingOlder);
    if (S.jump) {
      var el = log.querySelector('[data-mid="' + S.jump + '"]');
      if (el) { el.scrollIntoView({ block: "center" }); S.jump = null; return; }
      S.jump = null;
    }
    if (stick) {
      if (first || reduced()) log.scrollTop = log.scrollHeight;
      else log.scrollTo({ top: log.scrollHeight, behavior: "smooth" });
    } else if (S.loadingOlder) log.scrollTop = prevTop + (log.scrollHeight - prevH);
    updateDownBtn();
  }
  // заменить в ленте только изменившиеся пузыри; новые снизу — мягко «выпрыгивают» (класс ch-pop)
  function patchLog(log, items, animate) {
    var old = {}, had = false;
    Array.prototype.forEach.call(log.children, function (n) { if (n._k) { old[n._k] = n; had = true; } else n.remove(); });
    var tpl = document.createElement("template"), prev = null, fresh = [];
    items.forEach(function (it) {
      var n = old[it.k];
      if (n && n._h === it.h) delete old[it.k];
      else {
        tpl.innerHTML = it.h;
        var nn = tpl.content.firstElementChild;
        nn._k = it.k; nn._h = it.h;
        if (n) { delete old[it.k]; n.replaceWith(nn); }
        else if (had && animate && it.msg) fresh.push(nn);
        n = nn;
      }
      var want = prev ? prev.nextSibling : log.firstChild;
      if (n !== want) log.insertBefore(n, want);
      prev = n;
    });
    Object.keys(old).forEach(function (k) { old[k].remove(); });
    if (reduced()) return;
    fresh.forEach(function (n) {
      n.classList.add("ch-pop");
      n.addEventListener("animationend", function () { n.classList.remove("ch-pop"); }, { once: true });
    });
  }
  function updateDownBtn() {
    var log = $("#ch-log"), b = $("#ch-down"), ch = cur();
    if (!log || !b || !ch) return;
    var away = !nearBottom(log);
    b.classList.toggle("hidden", !away);
    var n = Number(ch.unread) || 0;
    $("#ch-down-n").textContent = n ? String(n) : "";
  }

  // ---------- поле ввода: ответ, изменение ----------
  function renderBar() {
    var bar = $("#ch-bar");
    if (!bar) return;
    var m = S.edit || S.reply, ch = cur();
    bar.classList.toggle("hidden", !m);
    if (!m) { bar.innerHTML = ""; return; }
    bar.innerHTML = '<span class="ch-bar-ico">' + (S.edit ? "✎" : "↩") + '</span><span class="ch-bar-t"><b>' +
      esc(S.edit ? tr("ch_editing") : tr("ch_reply_to", { name: m.from_client ? title(ch) : person(m.author_user).name })) + "</b><small>" + esc(previewOf(m)) + "</small></span>" +
      '<button type="button" class="ch-icon" data-ch="bar-x" aria-label="' + esc(tr("cancel")) + '">' + icon("x", 18) + "</button>";
  }
  function syncSendBtn() {
    var inp = $("#ch-input");
    if (!inp) return;
    var has = !!inp.value.trim() || !!S.edit;
    $('[data-ch="send"]').classList.toggle("hidden", !has);
    $('[data-ch="mic"]').classList.toggle("hidden", has || !canRecord());
    inp.style.height = "auto";
    inp.style.height = Math.min(inp.scrollHeight, 160) + "px";
  }

  // =====================================================
  //  ОТПРАВКА
  // =====================================================
  function planErr(err) {
    if (/plan_chat/.test(String((err && err.message) || ""))) { toast(tr("ch_plan_locked"), "error"); if (U.plans && U.plans.offer) U.plans.offer("chat"); return true; }
    if (/too_fast/.test(String((err && err.message) || ""))) { toast(tr("ch_too_fast"), "error"); return true; }
    return false;
  }
  async function sendText() {
    var inp = $("#ch-input"), ch = cur();
    if (!inp || !ch || S.busy) return;
    var txt = inp.value.trim();
    if (S.edit) {
      var m = S.edit;
      if (!txt && m.kind === "text") return;
      S.busy = true;
      var r = await db().rpc("chat_edit", { p_msg: m.id, p_body: txt });
      S.busy = false;
      if (r.error) { if (/too_late/.test(r.error.message || "")) toast(tr("ch_edit_late"), "error"); else c.handleError(r.error); return; }
      m.body = txt || null; m.edited_at = new Date().toISOString();
      S.edit = null; inp.value = "";
      renderBar(); syncSendBtn(); renderLog(false);
      return;
    }
    if (!txt) return;
    inp.value = ""; syncSendBtn();
    await send(ch, "text", txt, null, null);
  }
  async function send(ch, kind, body, file, meta) {
    S.busy = true;
    var reply = S.reply ? S.reply.id : null;
    S.reply = null; renderBar();
    var tmp = null;
    if (kind === "text") {
      tmp = { id: "tmp" + (++S.tmpN), chat_id: ch.id, kind: "text", body: body, author_user: S.me, from_client: false,
        created_at: new Date().toISOString(), reply_to: reply, pending: true };
      S.msgs.push(tmp);
      renderLog(true);
    }
    try {
      var r = await db().rpc("chat_send", { p_chat: ch.id, p_kind: kind, p_body: body || null, p_file: file || null, p_reply: reply, p_meta: meta || null });
      if (r.error) throw r.error;
      if (tmp && S.msgs.indexOf(tmp) !== -1) { S.alias[r.data] = tmp.id; S.msgs = S.msgs.filter(function (x) { return x !== tmp; }); }
      ch.last_author = S.me;
      await loadNewer(ch.id);
      renderLog(true);
      reloadListSoon();
      notifyPush(ch.id, r.data);
      return r.data;
    } catch (err) {
      if (tmp) { S.msgs = S.msgs.filter(function (x) { return x !== tmp; }); renderLog(false); }
      if (!planErr(err)) c.handleError(err);
      if (kind === "text") { var inp = $("#ch-input"); if (inp && !inp.value) { inp.value = body; syncSendBtn(); } }
      return null;
    } finally { S.busy = false; }
  }
  // push-уведомление участникам (сервер сам проверяет права и не шлёт повторно)
  function notifyPush(chatId, msgId) {
    if (!msgId || !db().functions) return;
    try { db().functions.invoke("push-notify", { body: { action: "chat", chat: chatId, msg: msgId } }).catch(function () { /* ignore */ }); } catch (e) { /* ignore */ }
  }

  async function uploadAndSend(ch, file, kind, extraMeta) {
    if (file.size > MAX_FILE) { toast(tr("ch_too_big"), "error"); return; }
    var bucket = bucketOf(ch), blob = file, mime = file.type || "application/octet-stream", meta = extraMeta || null;
    var ext = (/\.([A-Za-z0-9]{1,8})$/.exec(file.name || "") || [])[1] || "";
    if (kind === "photo") {
      blob = await c.shrinkImage(file, 1600, 380 * 1024);
      mime = blob.type || "image/jpeg";
      ext = mime === "image/webp" ? "webp" : mime === "image/png" ? "png" : "jpg";
      try { var bmp = await createImageBitmap(blob); meta = Object.assign({}, meta, { w: bmp.width, h: bmp.height }); } catch (e) { /* размер не обязателен */ }
    }
    var path = ch.id + "/" + (ch.kind === "client" ? "t-" : "") + rid() + (ext ? "." + ext.toLowerCase() : "");
    var tmp = { id: -Date.now(), chat_id: ch.id, author_user: S.me, kind: "text", body: "⏳ " + (file.name || tr("ch_file")), created_at: new Date().toISOString(), meta: {} };
    S.msgs.push(tmp); renderLog(true);
    try {
      var up = await db().storage.from(bucket).upload(path, blob, { contentType: mime, upsert: false });
      if (up.error) throw up.error;
      var id = await send(ch, kind, kind === "photo" || kind === "file" ? captionTake() : null,
        { path: path, name: (file.name || (kind === "voice" ? "voice." + ext : "file")).slice(0, 200), size: blob.size, mime: mime, dur: file.dur || null }, meta);
      if (!id) db().storage.from(bucket).remove([path]).catch(function () { /* ignore */ });
    } catch (err) {
      c.handleError(err);
    } finally {
      S.msgs = S.msgs.filter(function (m) { return m !== tmp; });
      renderLog(false);
    }
  }
  // подпись к фото — текст из поля ввода, если он есть
  function captionTake() {
    var inp = $("#ch-input");
    if (!inp || !inp.value.trim()) return null;
    var v = inp.value.trim(); inp.value = ""; syncSendBtn();
    return v;
  }
  async function sendFiles(files) {
    var ch = cur();
    if (!ch || !files || !files.length) return;
    if (ch.kind === "client" && !S.clientOn) { toast(tr("ch_plan_locked"), "error"); return; }
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      await uploadAndSend(ch, f, /^image\/(jpeg|png|webp|gif|heic|heif)$/i.test(f.type || "") ? "photo" : "file");
    }
  }

  // ---------- голосовые ----------
  function canRecord() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder); }
  async function startRecording() {
    if (S.rec || !canRecord()) return;
    try {
      var stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      var type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].filter(function (x) { return MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(x); })[0] || "";
      var rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined), chunks = [];
      S.rec = { rec: rec, stream: stream, chunks: chunks, at: Date.now(), timer: null, cancel: false };
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () {
        var r = S.rec; S.rec = null;
        stream.getTracks().forEach(function (tk) { tk.stop(); });
        clearInterval(r && r.timer);
        showRecBar(false);
        if (!r || r.cancel || !chunks.length) return;
        var mime = (rec.mimeType || "audio/webm").split(";")[0];
        var ext = /mp4/.test(mime) ? "m4a" : /ogg/.test(mime) ? "ogg" : "webm";
        var f = new File(chunks, "voice." + ext, { type: mime });
        f.dur = Math.round((Date.now() - r.at) / 1000);
        if (f.dur < 1) return;
        var ch = cur();
        if (ch) uploadAndSend(ch, f, "voice");
      };
      rec.start();
      showRecBar(true);
      S.rec.timer = setInterval(function () {
        var s = Math.round((Date.now() - (S.rec ? S.rec.at : Date.now())) / 1000);
        var el = $("#ch-rec-t"); if (el) el.textContent = durStr(s);
        if (s >= 600) stopRecording(false);
      }, 300);
    } catch (e) {
      toast(tr("ch_mic_denied"), "error");
    }
  }
  function stopRecording(cancel) {
    if (!S.rec) return;
    S.rec.cancel = !!cancel;
    try { S.rec.rec.stop(); } catch (e) { /* ignore */ }
  }
  function showRecBar(on) {
    var b = $("#ch-recbar"), row = $("#ch-row");
    if (b) b.classList.toggle("hidden", !on);
    if (row) row.classList.toggle("hidden", on);
    var t0 = $("#ch-rec-t"); if (t0 && on) t0.textContent = "0:00";
  }

  // =====================================================
  //  МЕНЮ СООБЩЕНИЯ
  // =====================================================
  function closeMenu() { var m = $("#ch-menu"); if (m) m.remove(); }
  function openMenu(mid, x, y) {
    closeMenu();
    var m = msgById(mid), ch = cur();
    if (!m || !ch || m.deleted_at || m.kind === "system") return;
    var mine = !m.from_client && m.author_user === S.me;
    var canEdit = mine && (m.kind === "text" || m.kind === "photo" || m.kind === "file") && Date.now() - new Date(m.created_at) < EDIT_HOURS * 3600000;
    var canDel = mine || (ch.kind !== "direct" && ch.admin);
    var items = [
      ["reply", tr("ch_reply")],
      m.body ? ["copy", tr("ch_copy")] : null,
      ["forward", tr("ch_forward")],
      [Number(ch.pinned_msg) === m.id ? "unpin" : "pin", Number(ch.pinned_msg) === m.id ? tr("ch_unpin") : tr("ch_pin")],
      canEdit ? ["edit", tr("ch_edit")] : null,
      canDel ? ["delete", tr("ch_delete")] : null
    ].filter(Boolean);
    var el = document.createElement("div");
    el.id = "ch-menu";
    el.className = "ch-menu";
    el.setAttribute("role", "menu");
    el.innerHTML = '<div class="ch-menu-emoji">' + EMOJI.map(function (e) { return '<button type="button" data-react="' + mid + '" data-e="' + e + '">' + e + "</button>"; }).join("") + "</div>" +
      items.map(function (it) { return '<button type="button" class="ch-menu-i' + (it[0] === "delete" ? " danger" : "") + '" data-act="' + it[0] + '" data-mid="' + mid + '" role="menuitem">' + esc(it[1]) + "</button>"; }).join("");
    document.body.appendChild(el);
    var w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + "px";
    el.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + "px";
  }
  async function menuAct(act, mid) {
    closeMenu();
    var m = msgById(mid), ch = cur();
    if (!m || !ch) return;
    if (act === "reply") { S.reply = m; S.edit = null; renderBar(); $("#ch-input").focus(); return; }
    if (act === "copy") { c.copyText(m.body || "").then(function (okc) { toast(tr(okc ? "copied" : "error_generic"), okc ? "ok" : "error"); }); return; }
    if (act === "edit") { S.edit = m; S.reply = null; var inp = $("#ch-input"); inp.value = m.body || ""; renderBar(); syncSendBtn(); inp.focus(); return; }
    if (act === "pin" || act === "unpin") {
      var r = await db().rpc("chat_pin", { p_chat: ch.id, p_msg: act === "pin" ? m.id : null });
      if (r.error) return c.handleError(r.error);
      ch.pinned_msg = act === "pin" ? m.id : null; renderHead(); return;
    }
    if (act === "delete") {
      if (!window.confirm(tr("ch_delete_q"))) return;
      var d = await db().rpc("chat_delete", { p_msg: m.id });
      if (d.error) return c.handleError(d.error);
      if (d.data) db().storage.from(bucketOf(ch)).remove([d.data]).catch(function () { /* ignore */ });
      m.deleted_at = new Date().toISOString(); m.body = null; m.file_path = null; delete S.reacts[m.id];
      if (Number(ch.pinned_msg) === m.id) ch.pinned_msg = null;
      renderLog(false); reloadListSoon(); return;
    }
    if (act === "forward") openForward(m);
  }
  async function react(mid, e) {
    closeMenu();
    var ch = cur();
    if (!ch) return;
    var list = S.reacts[mid] || [], mine = list.filter(function (x) { return x.who === String(S.me); })[0];
    // сразу на экране, база подтвердит
    S.reacts[mid] = list.filter(function (x) { return x.who !== String(S.me); });
    if (!mine || mine.emoji !== e) S.reacts[mid].push({ message_id: mid, who: String(S.me), emoji: e });
    renderLog(false);
    var r = await db().rpc("chat_react", { p_msg: mid, p_emoji: e });
    if (r.error) { c.handleError(r.error); loadReacts(ch.id).then(function () { renderLog(false); }); }
  }

  // =====================================================
  //  ОКНА: новый чат, о чате, переслать
  // =====================================================
  function dlg(html) {
    var box = $("#ch-dlg-body");
    box.innerHTML = html;
    c.openModal("modal-chat");
  }
  function peoplePick(selected, exclude) {
    return '<input type="search" class="search ch-pick-q" data-pick-q placeholder="' + esc(tr("ch_find_person")) + '">' +
      '<div class="ch-pick-list">' + S.peopleList.filter(function (p) { return p.id !== S.me && (exclude || []).indexOf(p.id) === -1; }).map(function (p) {
        var dept = S.depts.filter(function (d) { return d.id === p.dept; })[0];
        return '<label class="ch-pick-row" data-name="' + esc((p.name + " " + (p.title || "") + " " + (dept ? dept.name : "")).toLowerCase()) + '">' +
          '<input type="checkbox" name="u" value="' + esc(p.id) + '"' + ((selected || []).indexOf(p.id) !== -1 ? " checked" : "") + ">" +
          avaHtml(p.id, p.name, avaUrl(p), "sm", S.online[p.id]) + '<span><b>' + esc(p.name) + "</b><small>" + esc([p.title, dept && dept.name].filter(Boolean).join(" · ")) + "</small></span></label>";
      }).join("") + "</div>";
  }
  function deptPick(selected) {
    if (!S.depts.length) return '<p class="fine-print">' + esc(tr("ch_no_depts")) + "</p>";
    return '<div class="ch-dept-list">' + S.depts.map(function (d) {
      var n = S.peopleList.filter(function (p) { return p.dept === d.id; }).length;
      return '<label class="chip ch-dept"><input type="checkbox" name="d" value="' + esc(d.id) + '"' + ((selected || []).indexOf(d.id) !== -1 ? " checked" : "") + "> " + esc(d.name) + " <b>" + n + "</b></label>";
    }).join("") + "</div>";
  }
  function checked(name) { return $$('#ch-dlg-body input[name="' + name + '"]:checked').map(function (x) { return x.value; }); }

  function openNew(tab) {
    tab = tab || "direct";
    var tabs = '<div class="ch-tabs" role="tablist">' + ["direct", "group", "client"].map(function (k) {
      return '<button type="button" class="ch-tab' + (k === tab ? " on" : "") + '" data-newtab="' + k + '">' + esc(tr("ch_new_" + k)) + "</button>";
    }).join("") + "</div>";
    var body = "";
    if (tab === "direct") {
      body = '<p class="fine-print">' + esc(tr("ch_new_direct_hint")) + "</p>" +
        '<div class="ch-pick-list">' + S.peopleList.filter(function (p) { return p.id !== S.me; }).map(function (p) {
          return '<button type="button" class="ch-pick-row" data-direct="' + esc(p.id) + '">' + avaHtml(p.id, p.name, avaUrl(p), "sm", S.online[p.id]) +
            "<span><b>" + esc(p.name) + "</b><small>" + esc(p.title || "") + "</small></span></button>";
        }).join("") + "</div>" +
        (S.peopleList.length < 2 ? '<p class="fine-print">' + esc(tr("ch_no_team")) + "</p>" : "");
    } else if (tab === "group") {
      body = '<label class="field"><span>' + esc(tr("ch_group_name")) + '</span><input id="ch-g-title" maxlength="80" placeholder="' + esc(tr("ch_group_ph")) + '"></label>' +
        '<div class="field"><span>' + esc(tr("ch_add_depts")) + "</span>" + deptPick([]) + "</div>" +
        '<div class="field"><span>' + esc(tr("ch_add_people")) + "</span>" + peoplePick([]) + "</div>" +
        '<button type="button" class="btn btn-primary ch-dlg-go" data-ch="create-group">' + esc(tr("ch_create")) + "</button>";
    } else {
      body = S.clientOn
        ? '<p class="fine-print">' + esc(tr("ch_new_client_hint")) + "</p>" +
          '<input type="search" class="search" id="ch-cl-q" placeholder="' + esc(tr("ch_find_client")) + '"><div id="ch-cl-list" class="ch-pick-list"><div class="state-box">' + esc(tr("loading")) + "</div></div>"
        : '<div class="ch-plan-box"><b>' + esc(tr("ch_client_pro_t")) + "</b><p>" + esc(tr("ch_client_pro")) + '</p><button type="button" class="btn btn-primary" data-ch="plans">' + esc(tr("ch_see_plans")) + "</button></div>";
    }
    $("#ch-dlg-title").textContent = tr("ch_new");
    dlg(tabs + body);
    if (tab === "client" && S.clientOn) loadClientPick("");
  }
  var clientsCache = null;
  async function loadClientPick(q) {
    var box = $("#ch-cl-list");
    if (!box) return;
    if (!clientsCache) {
      var r = await db().from("clients").select("id, name, phone").eq("workspace_id", S.ws.id).order("name", { ascending: true }).limit(2000);
      if (r.error) { box.innerHTML = '<p class="fine-print">' + esc(tr("error_generic")) + "</p>"; return; }
      clientsCache = r.data || [];
    }
    var qq = String(q || "").trim().toLowerCase();
    var list = clientsCache.filter(function (x) { return !qq || ((x.name || "") + " " + (x.phone || "")).toLowerCase().indexOf(qq) !== -1; }).slice(0, 80);
    box.innerHTML = list.length ? list.map(function (x) {
      var has = S.chats.some(function (ch) { return ch.client_id === x.id; });
      return '<button type="button" class="ch-pick-row" data-client="' + esc(x.id) + '">' + avaHtml(x.id, x.name, "", "sm ch-ava-client") +
        "<span><b>" + esc(x.name || "—") + "</b><small>" + esc(x.phone || "") + (has ? " · " + esc(tr("ch_has_chat")) : "") + "</small></span></button>";
    }).join("") : '<p class="fine-print">' + esc(tr("nothing_found")) + "</p>";
  }

  async function openDirect(uid) {
    var r = await db().rpc("chat_open_direct", { p_ws: S.ws.id, p_user: uid });
    if (r.error) return c.handleError(r.error);
    c.closeModal("modal-chat");
    await loadList();
    openChat(r.data);
  }
  async function createGroup() {
    var name = ($("#ch-g-title").value || "").trim();
    if (!name) { toast(tr("ch_group_need"), "error"); $("#ch-g-title").focus(); return; }
    var r = await db().rpc("chat_create_group", { p_ws: S.ws.id, p_title: name, p_users: checked("u"), p_depts: checked("d") });
    if (r.error) return c.handleError(r.error);
    c.closeModal("modal-chat");
    await loadList();
    openChat(r.data);
  }
  async function openClient(clientId) {
    if (!S.on) { toast(tr("ch_missing"), "error"); return; }
    var r = await db().rpc("chat_open_client", { p_ws: S.ws.id, p_client: clientId, p_users: null, p_depts: null });
    if (r.error) { if (!planErr(r.error)) c.handleError(r.error); return; }
    c.closeModal("modal-chat");
    if (state.tab !== "chats") c.switchTab("chats");
    await loadList();
    if (!chatById(r.data)) {   // пустой чат клиента в список не попадает — показываем его сразу
      S.chats.unshift({ id: r.data, kind: "client", client_id: clientId, client_name: ((clientsCache || []).filter(function (x) { return x.id === clientId; })[0] || {}).name,
        members: [S.me], depts: [], unread: 0, my_read: 0, others_read: 0, admin: true, last_at: new Date().toISOString() });
    }
    openChat(r.data);
  }

  function openInfo() {
    var ch = cur();
    if (!ch) return;
    var members = (ch.members || []).map(person);
    var html = '<div class="ch-info-top">' + chatAva(ch, "lg") + "<div><b>" + esc(title(ch)) + "</b><small>" +
      esc(ch.kind === "group" ? tr("ch_members_n", { n: memberCount(ch) }) : ch.kind === "client" ? tr("ch_client_sub", { n: memberCount(ch) }) : (otherOf(ch) || {}).title || "") + "</small></div></div>";
    if (ch.kind === "group" && ch.admin) {
      html += '<label class="field"><span>' + esc(tr("ch_group_name")) + '</span><input id="ch-i-title" maxlength="80" value="' + esc(ch.title || "") + '"></label>';
    }
    if (ch.kind === "client") html += '<p class="fine-print">' + esc(tr("ch_client_info")) + "</p>";
    html += '<div class="ch-prefs">' +
      '<label class="check-line"><span>' + esc(tr("ch_mute")) + '</span><input type="checkbox" id="ch-i-mute"' + (ch.muted ? " checked" : "") + "></label>" +
      '<label class="check-line"><span>' + esc(tr("ch_pin_chat")) + '</span><input type="checkbox" id="ch-i-pin"' + (ch.pinned ? " checked" : "") + "></label></div>";
    if (ch.kind !== "direct") {
      var deptNames = (ch.depts || []).map(function (d) { return S.depts.filter(function (z) { return z.id === d; })[0]; }).filter(Boolean);
      html += "<h3>" + esc(tr("ch_members")) + "</h3>" +
        (deptNames.length ? '<div class="ch-dept-list">' + deptNames.map(function (d) {
          return '<span class="chip">' + esc(d.name) + (ch.admin ? ' <button type="button" class="ch-x" data-rm-dept="' + esc(d.id) + '" aria-label="' + esc(tr("ch_remove")) + '">×</button>' : "") + "</span>";
        }).join("") + "</div>" : "") +
        '<div class="ch-pick-list">' + members.map(function (p) {
          return '<div class="ch-pick-row">' + avaHtml(p.id, p.name, avaUrl(p), "sm", S.online[p.id]) + "<span><b>" + esc(p.name) + (p.id === S.me ? " (" + esc(tr("ch_you")) + ")" : "") +
            "</b><small>" + esc(p.title || "") + "</small></span>" +
            (p.id !== S.me ? '<button type="button" class="btn btn-sm" data-direct="' + esc(p.id) + '">' + esc(tr("ch_write")) + "</button>" : "") +
            (ch.admin && p.id !== S.me ? '<button type="button" class="ch-x" data-rm-user="' + esc(p.id) + '" aria-label="' + esc(tr("ch_remove")) + '">×</button>' : "") + "</div>";
        }).join("") + "</div>";
      if (ch.admin) {
        html += '<details class="ch-add"><summary>' + esc(tr("ch_add")) + "</summary>" +
          '<div class="field"><span>' + esc(tr("ch_add_depts")) + "</span>" + deptPick([]) + "</div>" +
          '<div class="field"><span>' + esc(tr("ch_add_people")) + "</span>" + peoplePick([], ch.members) + "</div></details>";
      }
      html += '<div class="ch-dlg-foot">' + (ch.admin ? '<button type="button" class="btn btn-primary" data-ch="save-info">' + esc(tr("save")) + "</button>" : "") +
        ((ch.members || []).indexOf(S.me) !== -1 && ch.kind === "group" ? '<button type="button" class="btn btn-danger" data-ch="leave">' + esc(tr("ch_leave")) + "</button>" : "") + "</div>";
    }
    $("#ch-dlg-title").textContent = tr("ch_info");
    dlg(html);
  }
  async function savePrefs() {
    var ch = cur();
    if (!ch) return;
    var mute = $("#ch-i-mute").checked, pin = $("#ch-i-pin").checked;
    if (mute === !!ch.muted && pin === !!ch.pinned) return;
    ch.muted = mute; ch.pinned = pin;
    var r = await db().rpc("chat_prefs", { p_chat: ch.id, p_muted: mute, p_pinned: pin });
    if (r.error) c.handleError(r.error);
    updateBadge(); loadList().catch(function () { /* ignore */ });
  }
  async function saveInfo(rmUsers, rmDepts) {
    var ch = cur();
    if (!ch) return;
    var tIn = $("#ch-i-title");
    var r = await db().rpc("chat_update", {
      p_chat: ch.id, p_title: tIn ? tIn.value.trim() || null : null,
      p_add_users: checked("u"), p_remove_users: rmUsers || null, p_add_depts: checked("d"), p_remove_depts: rmDepts || null
    });
    if (r.error) return c.handleError(r.error);
    await loadList();
    if (rmUsers || rmDepts) openInfo(); else { c.closeModal("modal-chat"); toast(tr("saved"), "ok"); }
    loadNewer(ch.id).then(function () { renderLog(false); });
  }
  async function leave() {
    var ch = cur();
    if (!ch || !window.confirm(tr("ch_leave_q"))) return;
    var r = await db().rpc("chat_leave", { p_chat: ch.id });
    if (r.error) return c.handleError(r.error);
    c.closeModal("modal-chat");
    closeChat();   // и на телефоне переписка уезжает, а не остаётся пустой
    await loadList();
    renderList();
  }

  var fwdMsg = null;
  function openForward(m) {
    fwdMsg = m;
    $("#ch-dlg-title").textContent = tr("ch_forward");
    dlg('<div class="ch-pick-list">' + S.chats.map(function (ch) {
      return '<button type="button" class="ch-pick-row" data-fwd="' + esc(ch.id) + '">' + chatAva(ch, "sm") + "<span><b>" + esc(title(ch)) + "</b><small>" +
        esc(ch.kind === "client" ? tr("ch_client") : ch.kind === "group" ? tr("ch_group") : "") + "</small></span></button>";
    }).join("") + "</div>");
  }
  async function doForward(toId) {
    var m = fwdMsg, from = cur(), to = chatById(toId);
    if (!m || !to) return;
    if (to.kind === "client" && !S.clientOn) { toast(tr("ch_plan_locked"), "error"); return; }
    c.closeModal("modal-chat");
    var who = m.from_client ? title(from) : person(m.author_user).name;
    var meta = Object.assign({}, m.meta || {}, { fwd: who });
    delete meta.fwd_ok;
    var file = null;
    if (m.file_path) {
      // файл копируем в папку нужного чата (у каждого чата свои права)
      try {
        var url = fileUrl(m.file_path, from);
        if (!url) { await signFiles(); url = fileUrl(m.file_path, from); }
        var blob = await (await fetch(url)).blob();
        var ext = (/\.([A-Za-z0-9]{1,8})$/.exec(m.file_path) || [])[1] || "";
        var path = to.id + "/" + (to.kind === "client" ? "t-" : "") + rid() + (ext ? "." + ext : "");
        var up = await db().storage.from(bucketOf(to)).upload(path, blob, { contentType: m.file_mime || blob.type, upsert: false });
        if (up.error) throw up.error;
        file = { path: path, name: m.file_name, size: m.file_size, mime: m.file_mime, dur: m.duration };
      } catch (e) { c.handleError(e); return; }
    }
    var r = await db().rpc("chat_send", { p_chat: to.id, p_kind: m.kind, p_body: m.body, p_file: file, p_reply: null, p_meta: meta });
    if (r.error) { if (!planErr(r.error)) c.handleError(r.error); return; }
    toast(tr("ch_forwarded", { name: title(to) }), "ok");
    notifyPush(to.id, r.data);
    reloadListSoon();
  }

  // заявка клиента «Найти товар» → новый заказ с заполненными полями
  function makeOrder(mid) {
    var m = msgById(mid), ch = cur();
    if (!m || !ch) return;
    c.openOrderForm(null);
    setTimeout(function () {
      if (ch.client_id && c.setPickedClient) { try { c.setPickedClient(ch.client_id); } catch (e) { /* ignore */ } }
      var set = function (id, v) { var el = $("#f-" + id); if (el && v) { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); } };
      set("product_ru", (m.body || "").split("\n")[0].slice(0, 200));
      set("supplier_link", m.meta && /^https?:\/\//i.test(m.meta.link || "") ? m.meta.link : "");
      if (m.meta && m.meta.qty && /^\d+$/.test(String(m.meta.qty).trim())) set("quantity", String(m.meta.qty).trim());
      set("client_comment", m.body || "");
    }, 60);
  }

  // =====================================================
  //  СОБЫТИЯ
  // =====================================================
  function bind() {
    if (S.bound || !$("#ch-root")) return;
    S.bound = true;
    var root = $("#ch-root");
    // Смахнуть открытый чат вправо от левого края — назад к списку. Только в установленном приложении
    // (иконка на экране, приложение iPhone): в браузере этот жест уже делает сам телефон, через «Назад» в app.js.
    var sw = null;
    var standalone = !!(navigator.standalone || window.Capacitor || (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches));
    root.addEventListener("touchstart", function (e) {
      var p = e.touches[0];
      sw = standalone && canBack() && e.touches.length === 1 && p.clientX < 28 ? { x: p.clientX, y: p.clientY } : null;
    }, { passive: true });
    root.addEventListener("touchend", function (e) {
      if (!sw) return;
      var p = e.changedTouches[0], dx = p.clientX - sw.x, dy = Math.abs(p.clientY - sw.y);
      sw = null;
      if (dx > 70 && dy < 60 && canBack()) { if (c.stepBack) c.stepBack(); else closeChat(); }
    }, { passive: true });
    root.addEventListener("input", function (e) {
      if (e.target.id === "ch-search") onSearch(e.target.value);
      if (e.target.id === "ch-input") { syncSendBtn(); sendTyping(); }
    });
    root.addEventListener("keydown", function (e) {
      if (e.target.id !== "ch-input") return;
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing && window.matchMedia("(pointer: fine)").matches) { e.preventDefault(); sendText(); }
      if (e.key === "Escape" && (S.reply || S.edit)) { S.reply = S.edit = null; e.target.value = ""; renderBar(); syncSendBtn(); }
      if (e.key === "ArrowUp" && !e.target.value) {
        var last = S.msgs.slice().reverse().filter(function (m) { return !m.from_client && m.author_user === S.me && !m.deleted_at && m.kind === "text"; })[0];
        if (last) { e.preventDefault(); menuAct("edit", last.id); }
      }
    });
    root.addEventListener("paste", function (e) {
      if (e.target.id !== "ch-input") return;
      var files = e.clipboardData && e.clipboardData.files;
      if (files && files.length) { e.preventDefault(); sendFiles(Array.prototype.slice.call(files)); }
    });
    root.addEventListener("change", function (e) {
      if (e.target.id === "ch-file") { sendFiles(Array.prototype.slice.call(e.target.files || [])); e.target.value = ""; }
    });
    root.addEventListener("dragover", function (e) { if (S.open && e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], "Files") !== -1) { e.preventDefault(); root.classList.add("ch-drop"); } });
    root.addEventListener("dragleave", function (e) { if (e.target === root || !root.contains(e.relatedTarget)) root.classList.remove("ch-drop"); });
    root.addEventListener("drop", function (e) {
      root.classList.remove("ch-drop");
      if (!S.open || !e.dataTransfer || !e.dataTransfer.files.length) return;
      e.preventDefault(); sendFiles(Array.prototype.slice.call(e.dataTransfer.files));
    });
    root.addEventListener("click", function (e) {
      var b;
      if ((b = e.target.closest("[data-folder]"))) { S.folder = b.getAttribute("data-folder"); renderList(); return; }
      if ((b = e.target.closest("[data-open]"))) { var j = b.getAttribute("data-jump"); openChat(b.getAttribute("data-open"), j ? Number(j) : null); return; }
      if ((b = e.target.closest("[data-jump]"))) { jumpTo(Number(b.getAttribute("data-jump"))); return; }
      if ((b = e.target.closest("[data-react]"))) { react(Number(b.getAttribute("data-react")), b.getAttribute("data-e")); return; }
      if ((b = e.target.closest("[data-menu]"))) { var r = b.getBoundingClientRect(); openMenu(Number(b.getAttribute("data-menu")), r.left - 160, r.bottom + 4); return; }
      if ((b = e.target.closest("[data-photo]"))) { openPhotos(Number(b.getAttribute("data-photo"))); return; }
      if ((b = e.target.closest("[data-order]"))) { makeOrder(Number(b.getAttribute("data-order"))); return; }
      if ((b = e.target.closest("[data-ch]"))) chAct(b.getAttribute("data-ch"));
    });
    // долгое нажатие / правая кнопка — меню сообщения
    root.addEventListener("contextmenu", function (e) {
      var msg = e.target.closest(".ch-msg[data-mid]");
      if (!msg || e.target.closest("a")) return;
      e.preventDefault();
      openMenu(Number(msg.getAttribute("data-mid")), e.clientX, e.clientY);
    });
    var pressT = null;
    root.addEventListener("touchstart", function (e) {
      var msg = e.target.closest(".ch-msg[data-mid]");
      if (!msg || e.target.closest("a, button, audio")) return;
      var tch = e.touches[0];
      pressT = setTimeout(function () { openMenu(Number(msg.getAttribute("data-mid")), tch.clientX, tch.clientY); }, 480);
    }, { passive: true });
    ["touchend", "touchmove", "touchcancel"].forEach(function (ev) { root.addEventListener(ev, function () { clearTimeout(pressT); }, { passive: true }); });
    document.addEventListener("click", function (e) {
      var mb = e.target.closest("#ch-menu [data-act]"), me = e.target.closest("#ch-menu [data-react]");
      if (me) { react(Number(me.getAttribute("data-react")), me.getAttribute("data-e")); return; }
      if (mb) { menuAct(mb.getAttribute("data-act"), Number(mb.getAttribute("data-mid"))); return; }
      if (!e.target.closest("#ch-menu") && !e.target.closest("[data-menu]")) closeMenu();
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeMenu(); });
    document.addEventListener("visibilitychange", function () { if (!document.hidden && S.open) { if (!S.live) loadNewer(S.open).then(function () { renderLog(false); }); markReadSoon(); } });
    window.addEventListener("resize", function () { document.body.classList.toggle("ch-in", !!S.open && isPhone() && state.tab === "chats"); });

    // окно чата (новый чат, о чате, переслать)
    var dl = $("#modal-chat");
    dl.addEventListener("click", function (e) {
      var b;
      if ((b = e.target.closest("[data-newtab]"))) { openNew(b.getAttribute("data-newtab")); return; }
      if ((b = e.target.closest("[data-direct]"))) { openDirect(b.getAttribute("data-direct")); return; }
      if ((b = e.target.closest("[data-client]"))) { openClient(b.getAttribute("data-client")); return; }
      if ((b = e.target.closest("[data-fwd]"))) { doForward(b.getAttribute("data-fwd")); return; }
      if ((b = e.target.closest("[data-rm-user]"))) { if (window.confirm(tr("ch_remove_q"))) saveInfo([b.getAttribute("data-rm-user")], null); return; }
      if ((b = e.target.closest("[data-rm-dept]"))) { if (window.confirm(tr("ch_remove_q"))) saveInfo(null, [b.getAttribute("data-rm-dept")]); return; }
      if ((b = e.target.closest("[data-ch]"))) chAct(b.getAttribute("data-ch"));
    });
    dl.addEventListener("input", function (e) {
      if (e.target.matches("[data-pick-q]")) {
        var q = e.target.value.trim().toLowerCase();
        $$("#ch-dlg-body .ch-pick-row[data-name]").forEach(function (r) { r.classList.toggle("hidden", !!q && r.getAttribute("data-name").indexOf(q) === -1); });
      }
      if (e.target.id === "ch-cl-q") loadClientPick(e.target.value);
    });
    dl.addEventListener("change", function (e) { if (e.target.id === "ch-i-mute" || e.target.id === "ch-i-pin") savePrefs(); });
  }
  function bindLog() {
    var log = $("#ch-log");
    if (!log) return;
    var sw = null;
    log.addEventListener("touchstart", function (e) {
      var row = e.target.closest(".ch-msg[data-mid]");
      sw = row && e.touches.length === 1 && !row.classList.contains("pending") ? { el: row, x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, on: false } : null;
    }, { passive: true });
    log.addEventListener("touchmove", function (e) {
      if (!sw) return;
      var t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
      if (!sw.on) {
        if (Math.abs(dy) > 12) { sw = null; return; }
        if (dx < -12 && Math.abs(dx) > Math.abs(dy) * 1.5) sw.on = true; else return;
      }
      sw.dx = Math.max(-80, Math.min(0, dx));
      sw.el.style.transform = "translateX(" + sw.dx + "px)";
      sw.el.classList.toggle("ch-swipe-ok", sw.dx < -56);
    }, { passive: true });
    var swEnd = function () {
      if (!sw) return;
      var s0 = sw; sw = null;
      s0.el.classList.add("ch-swipe-back");
      s0.el.style.transform = "";
      s0.el.classList.remove("ch-swipe-ok");
      setTimeout(function () { s0.el.classList.remove("ch-swipe-back"); }, 220);
      if (!s0.on || s0.dx > -56) return;
      var m = msgById(Number(s0.el.getAttribute("data-mid")));
      if (!m || m.deleted_at) return;
      S.reply = m; S.edit = null; renderBar();
      var inp = $("#ch-input"); if (inp) inp.focus();
      if (navigator.vibrate) try { navigator.vibrate(8); } catch (x) { /* ignore */ }
    };
    log.addEventListener("touchend", swEnd);
    log.addEventListener("touchcancel", swEnd);
    log.addEventListener("scroll", function () {
      updateDownBtn();
      if (log.scrollTop < 80 && S.hasOlder && !S.loadingOlder && S.open && S.msgs.length) {
        S.loadingOlder = true;
        loadMsgs(S.open, { before: S.msgs[0].id }).then(function () { renderLog(false); }).finally(function () { S.loadingOlder = false; });
      }
      if (nearBottom(log)) markReadSoon();
    }, { passive: true });
  }
  async function jumpTo(mid) {
    var ch = cur();
    if (!ch || !mid) return;
    if (!msgById(mid)) { await loadAround(ch.id, mid); }
    S.jump = mid;
    renderLog(false);
  }
  async function openPhotos(mid) {
    var ch = cur();
    var photos = S.msgs.filter(function (m) { return (m.kind === "photo" || m.kind === "product") && m.file_path && !m.deleted_at; });
    var urls = photos.map(function (m) { return fileUrl(m.file_path, ch); }).filter(Boolean);
    var i = photos.map(function (m) { return m.id; }).indexOf(mid);
    if (urls.length) c.openLightbox(urls, Math.max(0, i));
  }
  function chAct(a) {
    if (a === "new") return openNew("direct");
    if (a === "back") { if (c.stepBack) c.stepBack(); else closeChat(); return; }
    if (a === "info") return openInfo();
    if (a === "send") return sendText();
    if (a === "attach") return $("#ch-file").click();
    if (a === "mic") return startRecording();
    if (a === "rec-cancel") return stopRecording(true);
    if (a === "rec-send") return stopRecording(false);
    if (a === "bar-x") { S.reply = S.edit = null; if ($("#ch-input")) $("#ch-input").value = ""; renderBar(); syncSendBtn(); return; }
    if (a === "older") { if (S.msgs.length) { S.loadingOlder = true; loadMsgs(S.open, { before: S.msgs[0].id }).then(function () { renderLog(false); }).finally(function () { S.loadingOlder = false; }); } return; }
    if (a === "down") { var log = $("#ch-log"); log.scrollTo({ top: log.scrollHeight, behavior: reduced() ? "auto" : "smooth" }); markReadSoon(); return; }
    if (a === "unpin") { var ch = cur(); if (ch) menuAct("unpin", Number(ch.pinned_msg)); return; }
    if (a === "create-group") return createGroup();
    if (a === "save-info") return saveInfo(null, null);
    if (a === "leave") return leave();
    if (a === "plans") { c.closeModal("modal-chat"); if (U.plans && U.plans.offer) U.plans.offer("chat"); }
  }

  // вызывается при уходе из раздела
  function onLeave() { closeMenu(); document.body.classList.remove("ch-in"); }

  // готовый текст (например, напоминание о долге) — в чат клиента: чат создаётся сам, клиенту уходит push/Telegram.
  // Ошибку тарифа показывает сам (окно тарифов) и пробрасывает дальше, чтобы окно с текстом не закрылось.
  async function sendToClient(clientId, text) {
    if (!S.on || !clientId) throw new Error("chat_off");
    var r = await db().rpc("chat_open_client", { p_ws: S.ws.id, p_client: clientId, p_users: null, p_depts: null });
    if (!r.error) r = await db().rpc("chat_send", { p_chat: r.data, p_kind: "text", p_body: String(text).slice(0, 4000), p_file: null, p_reply: null, p_meta: null }).then(function (x) { x.chat = r.data; return x; });
    if (r.error) { if (!planErr(r.error)) c.handleError(r.error); throw r.error; }
    notifyPush(r.chat, r.data);
    reloadListSoon();
    return r.chat;
  }

  // «Назад» (app.js): на телефоне открытый чат занимает весь экран — шаг назад закрывает его
  function canBack() { return !!S.open && isPhone() && state.tab === "chats"; }
  function back() { closeMenu(); closeChat(); }

  // открыть чат по id (нажали на push, когда сайт уже открыт)
  async function go(id) {
    if (!S.on) return;
    if (!chatById(id)) await loadList().catch(function () { /* ignore */ });
    if (!chatById(id)) return;
    if (state.tab !== "chats") c.switchTab("chats");
    openChat(id);
  }

  U.chat = {
    start: start, prime: prime, open: open, unread: unread, openClient: openClient, onLeave: onLeave, go: go, canBack: canBack, back: back, sendToClient: sendToClient,
    isOn: function () { return S.on; }, clientOn: function () { return S.clientOn; }, title: title, patchLog: patchLog, paintServices: paintServices,
    _state: S
  };
})(window.ULA = window.ULA || {});
