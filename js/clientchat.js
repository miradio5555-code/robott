// =====================================================
// ULA FACTORY — чат клиента на его странице по общей ссылке (?c=токен, файл 93). Клиент без регистрации пишет
// байеру и его команде: текст, фото, файлы, ответ на сообщение, реакции, «Найти товар» (фото, ссылка, количество).
// Видит ✓✓, когда команда прочитала. Новое — раз в 4 секунды, пока чат открыт; иначе раз в 30 секунд (цифра на кнопке).
// Права проверяет база: только свой чат по своему токену, только на тарифе Pro/VIP байера.
// Подключается после app.js и client.js. ULA.clientChat: mount(token, brand)
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var $ = c.$, esc = c.esc, toast = c.toast;
  var EMOJI = ["👍", "❤️", "😂", "😮", "🙏", "✅"];
  var K = { token: "", brand: null, on: false, chat: null, msgs: [], teamRead: 0, unread: 0, open: false, reply: null,
            timer: null, busy: false, bound: false, lastFull: 0 };

  function db() { return c.db(); }
  function tr(k, v) { return t(k, v); }
  function icon(n, s) { return U.icon ? U.icon(n, s || 20) : ""; }
  function rid() { return String(c.uid()).replace(/-/g, "").slice(0, 24); }
  function brandName() { return (K.brand && K.brand.name) || tr("cc_buyer"); }
  function hhmm(s) { try { return new Date(s).toLocaleTimeString(c.locale(), { hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; } }
  function dayKey(s) { var d = new Date(s); return d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate(); }
  function dayLabel(s) {
    var d = new Date(s), now = new Date(), y = new Date(); y.setDate(now.getDate() - 1);
    if (dayKey(d) === dayKey(now)) return tr("ch_today");
    if (dayKey(d) === dayKey(y)) return tr("ch_yesterday");
    return d.toLocaleDateString(c.locale(), { day: "numeric", month: "long" });
  }
  function fileUrl(p) { return p ? db().storage.from("chat-client").getPublicUrl(p).data.publicUrl : ""; }
  function richText(s) {
    var out = "", re = /\bhttps?:\/\/[^\s<>"']+/gi, last = 0, m;
    s = String(s || "");
    while ((m = re.exec(s))) {
      var url = m[0].replace(/[.,;:!?)\]]+$/, "");
      out += esc(s.slice(last, m.index)) + '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(url) + "</a>";
      last = m.index + url.length; re.lastIndex = last;
    }
    return (out + esc(s.slice(last))).replace(/\n/g, "<br>");
  }
  function previewOf(m) {
    if (m.deleted) return tr("ch_deleted");
    var b = m.body ? String(m.body).replace(/\s+/g, " ").slice(0, 100) : "";
    if (m.kind === "photo") return "📷 " + (b || tr("ch_photo"));
    if (m.kind === "file") return "📎 " + (m.file_name || tr("ch_file"));
    if (m.kind === "voice") return "🎤 " + tr("ch_voice");
    if (m.kind === "product") return "🔎 " + (b || tr("ch_product"));
    return b;
  }

  // ---------- загрузка ----------
  async function load(full) {
    var after = !full && K.msgs.length ? K.msgs[K.msgs.length - 1].id : null;
    var r = await db().rpc("client_chat", { p_token: K.token, p_after: after, p_before: null });
    if (r.error || !r.data) return;
    var d = r.data;
    K.on = !!d.on; K.chat = d.chat || K.chat; K.teamRead = Number(d.team_read) || 0; K.unread = Number(d.unread) || 0;
    var rows = d.messages || [];
    if (full || !after) { K.msgs = rows; K.lastFull = Date.now(); }
    else rows.forEach(function (m) { if (!K.msgs.some(function (x) { return x.id === m.id; })) K.msgs.push(m); });
    renderButton();
    if (K.open) { renderLog(rows.length > 0); seen(); }
  }
  function seen() {
    if (!K.open || document.hidden || !K.msgs.length) return;
    var last = K.msgs[K.msgs.length - 1].id;
    if (!K.unread) return;
    K.unread = 0; renderButton();
    db().rpc("client_chat_seen", { p_token: K.token, p_upto: last }).then(function () { /* ok */ }, function () { /* ok */ });
  }
  function schedule() {
    clearTimeout(K.timer);
    K.timer = setTimeout(async function () {
      if (!document.hidden) { try { await load(K.open && Date.now() - K.lastFull > 20000); } catch (e) { /* сеть */ } }
      schedule();
    }, K.open ? 4000 : 30000);
  }

  // ---------- кнопка «Написать» ----------
  async function mount(token, brand) {
    K.brand = brand || K.brand;
    if (K.token === token && $("#cc-btn")) { renderButton(); return; }
    K.token = token; K.msgs = []; K.chat = null;
    bind();
    try { await load(true); } catch (e) { return; }
    schedule();
  }
  function renderButton() {
    var b = $("#cc-btn");
    if (!b) return;
    b.classList.toggle("hidden", !K.on || K.open);
    b.innerHTML = icon("message", 22) + "<span>" + esc(tr("cch_write", { name: brandName() })) + "</span>" + (K.unread ? "<b>" + (K.unread > 99 ? "99+" : K.unread) + "</b>" : "");
  }

  // ---------- окно чата ----------
  function openChat() {
    if (!K.on) return;
    K.open = true;
    document.body.classList.add("cc-in");
    var p = $("#cc-panel");
    p.classList.remove("hidden");
    p.setAttribute("aria-hidden", "false");
    var logo = K.brand && K.brand.logo ? db().storage.from("logos").getPublicUrl(K.brand.logo).data.publicUrl
      : K.brand && K.brand.avatar ? db().storage.from("avatars").getPublicUrl(K.brand.avatar).data.publicUrl : "";
    $("#cc-head-t").innerHTML = (logo ? '<img src="' + esc(logo) + '" alt="">' : '<span class="ch-ava sm" style="--h:210">' + esc(brandName().slice(0, 1).toUpperCase()) + "</span>") +
      "<span><b>" + esc(brandName()) + "</b><small>" + esc(tr("cc_sub")) + "</small></span>";
    renderButton(); renderLog(true); renderBar();
    load(true).then(function () { renderLog(true); seen(); });
    schedule();
    setTimeout(function () { if (window.matchMedia("(pointer: fine)").matches) $("#cc-input").focus(); }, 80);
    // «назад» телефона закрывает чат, а не уходит со страницы клиента
    if (!K.hist) { try { history.pushState({ ulaCc: 1 }, ""); K.hist = true; } catch (e) { /* ignore */ } }
  }
  function closeChat(fromHistory) {
    // закрыли крестиком — убрать и нашу запись из истории (её «назад» ничего не должен делать)
    if (K.hist && fromHistory !== true) { K.skipPop = true; try { history.back(); } catch (e) { K.skipPop = false; } }
    K.hist = false;
    K.open = false;
    document.body.classList.remove("cc-in");
    $("#cc-panel").classList.add("hidden");
    $("#cc-panel").setAttribute("aria-hidden", "true");
    $("#cc-find").classList.add("hidden");
    renderButton(); schedule();
  }

  window.addEventListener("popstate", function () {
    if (K.skipPop) { K.skipPop = false; return; }
    if (K.hist) closeChat(true);
  });

  function msgHtml(m, prev) {
    var mine = !!m.mine, body = "", meta = m.meta || {};
    var cont = prev && !!prev.mine === mine && prev.author === m.author && dayKey(prev.at) === dayKey(m.at) && new Date(m.at) - new Date(prev.at) < 5 * 60000;
    if (m.deleted) body = '<p class="ch-deleted">' + esc(tr("ch_deleted")) + "</p>";
    else {
      if (meta.fwd) body += '<div class="ch-fwd">' + esc(tr("ch_fwd_from", { name: meta.fwd })) + "</div>";
      if (m.reply_to) {
        var r = K.msgs.filter(function (x) { return x.id === Number(m.reply_to); })[0];
        body += '<div class="ch-quote"><b>' + esc(r ? (r.mine ? tr("ch_you") : r.author || brandName()) : "…") + "</b><span>" + esc(r ? previewOf(r) : tr("ch_quote_old")) + "</span></div>";
      }
      var url = fileUrl(m.file);
      if (m.kind === "photo" || (m.kind === "product" && m.file)) body += '<button type="button" class="ch-photo" data-cc-photo="' + m.id + '"><img src="' + esc(url) + '" alt="" loading="lazy"></button>';
      if (m.kind === "file") body += '<a class="ch-filecard" href="' + esc(url) + '" target="_blank" rel="noopener" download><span class="ch-file-ico">' + icon("file", 22) + '</span><span class="ch-file-t"><b>' +
        esc(m.file_name || tr("ch_file")) + "</b><small>" + esc(String(Math.round((m.file_size || 0) / 1024)) + " KB") + "</small></span></a>";
      if (m.kind === "voice") body += '<div class="ch-voice"><audio controls preload="none" src="' + esc(url) + '"></audio></div>';
      if (m.kind === "product") body += '<div class="ch-product"><b>' + icon("search", 16) + ' ' + esc(tr("cc_find_sent")) + "</b>" +
        (meta.link ? '<a href="' + esc(/^https?:\/\//i.test(meta.link) ? meta.link : "") + '" target="_blank" rel="noopener noreferrer">' + esc(meta.link) + "</a>" : "") +
        (meta.qty ? "<span>" + esc(tr("ch_qty")) + ": " + esc(meta.qty) + "</span>" : "") + "</div>";
      if (m.body) body += '<div class="ch-text">' + richText(m.body) + "</div>";
    }
    var groups = {};
    (m.reactions || []).forEach(function (x) { (groups[x.e] = groups[x.e] || { n: 0, me: false }).n++; if (x.me) groups[x.e].me = true; });
    var reacts = !m.deleted && Object.keys(groups).length ? '<div class="ch-reacts">' + Object.keys(groups).map(function (e) {
      return '<button type="button" class="ch-react' + (groups[e].me ? " me" : "") + '" data-cc-react="' + m.id + '" data-e="' + esc(e) + '">' + e + (groups[e].n > 1 ? " " + groups[e].n : "") + "</button>";
    }).join("") + "</div>" : "";
    var read = mine && K.teamRead >= m.id;
    return '<div class="ch-msg' + (mine ? " me" : "") + (cont ? " cont" : "") + '" data-cc-mid="' + m.id + '"><div class="ch-bubble' + (m.kind === "photo" && !m.body ? " media" : "") + '">' +
      (!mine && !cont ? '<b class="ch-author" style="--h:210">' + esc(m.author || brandName()) + "</b>" : "") + body + reacts +
      '<span class="ch-meta">' + (m.edited && !m.deleted ? esc(tr("ch_edited")) + " · " : "") + esc(hhmm(m.at)) +
        (mine ? ' <span class="ch-ticks' + (read ? " read" : "") + '">' + (read ? "✓✓" : "✓") + "</span>" : "") + "</span>" +
      (m.deleted ? "" : '<button type="button" class="ch-more" data-cc-menu="' + m.id + '" aria-label="' + esc(tr("ch_actions")) + '">⌄</button>') + "</div></div>";
  }
  function renderLog(stickBottom) {
    var log = $("#cc-log");
    if (!log) return;
    var near = log.scrollHeight - log.scrollTop - log.clientHeight < 140;
    var first = !log.firstChild, items = [], lastDay = "";
    if (!K.msgs.length) items.push({ k: "empty", h: '<div class="ch-empty">' + esc(tr("cc_empty", { name: brandName() })) + "</div>" });
    K.msgs.forEach(function (m, i) {
      var dk = dayKey(m.at);
      if (dk !== lastDay) { items.push({ k: "d:" + dk, h: '<div class="ch-day"><span>' + esc(dayLabel(m.at)) + "</span></div>" }); lastDay = dk; }
      items.push({ k: "m:" + m.id, h: msgHtml(m, K.msgs[i - 1]), msg: true });
    });
    // как в чатах команды (js/chat.js → patchLog): меняются только изменившиеся пузыри, новые мягко появляются
    if (U.chat && U.chat.patchLog) U.chat.patchLog(log, items, !first);
    else log.innerHTML = items.map(function (x) { return x.h; }).join("");
    var calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (stickBottom || near) { if (first || calm) log.scrollTop = log.scrollHeight; else log.scrollTo({ top: log.scrollHeight, behavior: "smooth" }); }
  }
  function renderBar() {
    var bar = $("#cc-bar"), m = K.reply;
    bar.classList.toggle("hidden", !m);
    bar.innerHTML = m ? '<span class="ch-bar-ico">↩</span><span class="ch-bar-t"><b>' + esc(tr("ch_reply_to", { name: m.mine ? tr("ch_you") : m.author || brandName() })) +
      "</b><small>" + esc(previewOf(m)) + '</small></span><button type="button" class="ch-icon" data-cc="bar-x" aria-label="' + esc(tr("cancel")) + '">' + icon("x", 18) + "</button>" : "";
  }
  function syncSend() {
    var inp = $("#cc-input");
    inp.style.height = "auto";
    inp.style.height = Math.min(inp.scrollHeight, 140) + "px";
  }

  // ---------- отправка ----------
  async function send(kind, body, file, meta) {
    if (K.busy) return null;
    K.busy = true;
    var reply = K.reply ? K.reply.id : null;
    K.reply = null; renderBar();
    try {
      var r = await db().rpc("client_chat_send", { p_token: K.token, p_kind: kind, p_body: body || null, p_file: file || null, p_reply: reply, p_meta: meta || null });
      if (r.error) throw r.error;
      try { db().functions.invoke("push-notify", { body: { action: "chat_client", token: K.token, msg: r.data } }); } catch (e) { /* ignore */ }
      await load(false);
      renderLog(true);
      return r.data;
    } catch (err) {
      var m = String((err && err.message) || "");
      toast(tr(/too_fast/.test(m) ? "ch_too_fast" : /plan_chat/.test(m) ? "cc_off" : "error_generic"), "error");
      return null;
    } finally { K.busy = false; }
  }
  async function sendText() {
    var inp = $("#cc-input"), v = inp.value.trim();
    if (!v) return;
    inp.value = ""; syncSend();
    var id = await send("text", v);
    if (!id && !inp.value) { inp.value = v; syncSend(); }
  }
  async function ensureChat() {
    if (K.chat) return K.chat;
    var r = await db().rpc("client_chat_open", { p_token: K.token });
    if (r.error) throw r.error;
    K.chat = r.data;
    return K.chat;
  }
  async function upload(file, photo) {
    var chat = await ensureChat(), blob = file, mime = file.type || "application/octet-stream";
    var ext = (/\.([A-Za-z0-9]{1,8})$/.exec(file.name || "") || [])[1] || "";
    if (photo) {
      blob = await c.shrinkImage(file, 1600, 380 * 1024);
      mime = blob.type || "image/jpeg";
      ext = mime === "image/webp" ? "webp" : mime === "image/png" ? "png" : "jpg";
    }
    if (blob.size > 25 * 1024 * 1024) throw { message: "too_big" };
    var path = chat + "/c-" + rid() + (ext ? "." + ext.toLowerCase() : "");
    var up = await db().storage.from("chat-client").upload(path, blob, { contentType: mime });
    if (up.error) throw up.error;
    return { path: path, name: (file.name || "file").slice(0, 200), size: blob.size, mime: mime };
  }
  async function sendFiles(files) {
    for (var i = 0; i < files.length; i++) {
      var f = files[i], photo = /^image\//i.test(f.type || "");
      try {
        var info = await upload(f, photo);
        var cap = $("#cc-input").value.trim();
        if (cap) { $("#cc-input").value = ""; syncSend(); }
        await send(photo ? "photo" : "file", cap || null, info, null);
      } catch (err) {
        toast(tr(/too_big/.test(String(err && err.message)) ? "ch_too_big" : "error_generic"), "error");
      }
    }
  }
  // «Найти товар»: фото, ссылка, количество, что нужно
  async function sendFind() {
    var note = $("#cc-f-note").value.trim(), link = $("#cc-f-link").value.trim(), qty = $("#cc-f-qty").value.trim();
    var f = $("#cc-f-photo").files && $("#cc-f-photo").files[0];
    if (!note && !link && !f) { toast(tr("cc_find_need"), "error"); return; }
    var btn = $("#cc-f-send");
    btn.disabled = true;
    try {
      var info = f ? await upload(f, true) : null;
      var id = await send("product", note || null, info, { link: link.slice(0, 500) || undefined, qty: qty.slice(0, 40) || undefined });
      if (id) {
        ["#cc-f-note", "#cc-f-link", "#cc-f-qty"].forEach(function (s) { $(s).value = ""; });
        $("#cc-f-photo").value = ""; $("#cc-f-photo-name").textContent = "";
        $("#cc-find").classList.add("hidden");
      }
    } catch (err) {
      toast(tr("error_generic"), "error");
    } finally { btn.disabled = false; }
  }
  async function react(mid, e) {
    closeMenu();
    var r = await db().rpc("client_chat_react", { p_token: K.token, p_msg: mid, p_emoji: e });
    if (r.error) { toast(tr("error_generic"), "error"); return; }
    load(true);
  }

  // ---------- меню сообщения ----------
  function closeMenu() { var m = $("#cc-menu"); if (m) m.remove(); }
  function openMenu(mid, x, y) {
    closeMenu();
    var m = K.msgs.filter(function (z) { return z.id === mid; })[0];
    if (!m || m.deleted) return;
    var el = document.createElement("div");
    el.id = "cc-menu"; el.className = "ch-menu"; el.setAttribute("role", "menu");
    el.innerHTML = '<div class="ch-menu-emoji">' + EMOJI.map(function (e) { return '<button type="button" data-cc-react="' + mid + '" data-e="' + e + '">' + e + "</button>"; }).join("") + "</div>" +
      '<button type="button" class="ch-menu-i" data-cc-act="reply" data-mid="' + mid + '">' + esc(tr("ch_reply")) + "</button>" +
      (m.body ? '<button type="button" class="ch-menu-i" data-cc-act="copy" data-mid="' + mid + '">' + esc(tr("ch_copy")) + "</button>" : "");
    document.body.appendChild(el);
    el.style.left = Math.max(8, Math.min(x, innerWidth - el.offsetWidth - 8)) + "px";
    el.style.top = Math.max(8, Math.min(y, innerHeight - el.offsetHeight - 8)) + "px";
  }

  // ---------- разметка и события ----------
  function bind() {
    if (K.bound) return;
    K.bound = true;
    var wrap = document.createElement("div");
    wrap.innerHTML =
      '<button type="button" id="cc-btn" class="cc-btn hidden" data-cc="open"></button>' +
      '<section id="cc-panel" class="cc-panel hidden" aria-hidden="true" role="dialog">' +
        '<header class="ch-head"><button type="button" class="ch-icon ch-back cc-back" data-cc="close" aria-label="' + esc(tr("a11y_back")) + '">‹</button>' +
          '<div id="cc-head-t" class="cc-head-t"></div>' +
          '<button type="button" class="ch-icon" data-cc="close" aria-label="' + esc(tr("close")) + '">' + icon("x", 20) + "</button></header>" +
        '<div id="cc-log" class="ch-log"></div>' +
        '<div id="cc-find" class="cc-find hidden">' +
          '<b>' + icon("search", 18) + ' ' + esc(tr("cc_find_t")) + '</b><small class="fine-print">' + esc(tr("cc_find_hint")) + "</small>" +
          '<label class="cc-f-photo"><input id="cc-f-photo" type="file" accept="image/*" hidden>' + icon("camera", 20) + '<span>' + esc(tr("cc_find_photo")) + '</span><small id="cc-f-photo-name"></small></label>' +
          '<input id="cc-f-link" type="url" inputmode="url" maxlength="500" placeholder="' + esc(tr("cc_find_link")) + '">' +
          '<input id="cc-f-qty" maxlength="40" inputmode="numeric" placeholder="' + esc(tr("ch_qty")) + '">' +
          '<textarea id="cc-f-note" rows="2" maxlength="2000" placeholder="' + esc(tr("cc_find_note")) + '"></textarea>' +
          '<div class="cc-f-row"><button type="button" class="btn" data-cc="find-x">' + esc(tr("cancel")) + '</button><button type="button" id="cc-f-send" class="btn btn-primary" data-cc="find-send">' + esc(tr("ch_send")) + "</button></div>" +
        "</div>" +
        '<div class="ch-compose">' +
          '<div id="cc-bar" class="ch-bar hidden"></div>' +
          '<button type="button" class="chip cc-find-chip" data-cc="find">' + icon("search", 16) + ' ' + esc(tr("ch_product")) + "</button>" +
          '<div class="ch-row"><button type="button" class="ch-icon" data-cc="attach" aria-label="' + esc(tr("ch_attach")) + '">' + icon("clip", 22) + "</button>" +
            '<textarea id="cc-input" rows="1" maxlength="4000" placeholder="' + esc(tr("ch_placeholder")) + '"></textarea>' +
            '<button type="button" class="ch-send" data-cc="send" aria-label="' + esc(tr("ch_send")) + '">' + icon("send", 20) + "</button></div>" +
          '<input id="cc-file" type="file" multiple hidden>' +
        "</div>" +
      "</section>";
    while (wrap.firstChild) document.body.appendChild(wrap.firstChild);
    document.addEventListener("click", function (e) {
      var b;
      if ((b = e.target.closest("#cc-menu [data-cc-react]")) || (b = e.target.closest("[data-cc-react]"))) { react(Number(b.getAttribute("data-cc-react")), b.getAttribute("data-e")); return; }
      if ((b = e.target.closest("#cc-menu [data-cc-act]"))) {
        var m = K.msgs.filter(function (z) { return z.id === Number(b.getAttribute("data-mid")); })[0];
        closeMenu();
        if (!m) return;
        if (b.getAttribute("data-cc-act") === "reply") { K.reply = m; renderBar(); $("#cc-input").focus(); }
        else c.copyText(m.body || "").then(function (okc) { toast(tr(okc ? "copied" : "error_generic"), okc ? "ok" : "error"); });
        return;
      }
      if ((b = e.target.closest("[data-cc-menu]"))) { var rc = b.getBoundingClientRect(); openMenu(Number(b.getAttribute("data-cc-menu")), rc.left - 150, rc.bottom + 4); return; }
      if ((b = e.target.closest("[data-cc-photo]"))) {
        var ph = K.msgs.filter(function (z) { return z.file && (z.kind === "photo" || z.kind === "product") && !z.deleted; });
        var i = ph.map(function (z) { return z.id; }).indexOf(Number(b.getAttribute("data-cc-photo")));
        c.openLightbox(ph.map(function (z) { return fileUrl(z.file); }), Math.max(0, i));
        return;
      }
      if (!e.target.closest("#cc-menu") && !e.target.closest("[data-cc-menu]")) closeMenu();
      if (!(b = e.target.closest("[data-cc]"))) return;
      var a = b.getAttribute("data-cc");
      if (a === "open") openChat();
      else if (a === "close") closeChat();
      else if (a === "send") sendText();
      else if (a === "attach") $("#cc-file").click();
      else if (a === "bar-x") { K.reply = null; renderBar(); }
      else if (a === "find") { $("#cc-find").classList.toggle("hidden"); }
      else if (a === "find-x") $("#cc-find").classList.add("hidden");
      else if (a === "find-send") sendFind();
    });
    document.addEventListener("contextmenu", function (e) {
      var msg = e.target.closest("#cc-log .ch-msg[data-cc-mid]");
      if (!msg || e.target.closest("a")) return;
      e.preventDefault(); openMenu(Number(msg.getAttribute("data-cc-mid")), e.clientX, e.clientY);
    });
    var pressT = null;
    document.addEventListener("touchstart", function (e) {
      var msg = e.target.closest && e.target.closest("#cc-log .ch-msg[data-cc-mid]");
      if (!msg || e.target.closest("a, button, audio")) return;
      var tch = e.touches[0];
      pressT = setTimeout(function () { openMenu(Number(msg.getAttribute("data-cc-mid")), tch.clientX, tch.clientY); }, 480);
    }, { passive: true });
    ["touchend", "touchmove", "touchcancel"].forEach(function (ev) { document.addEventListener(ev, function () { clearTimeout(pressT); }, { passive: true }); });
    $("#cc-input").addEventListener("input", syncSend);
    $("#cc-input").addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing && window.matchMedia("(pointer: fine)").matches) { e.preventDefault(); sendText(); }
    });
    $("#cc-input").addEventListener("paste", function (e) {
      var files = e.clipboardData && e.clipboardData.files;
      if (files && files.length) { e.preventDefault(); sendFiles(Array.prototype.slice.call(files)); }
    });
    $("#cc-file").addEventListener("change", function (e) { sendFiles(Array.prototype.slice.call(e.target.files || [])); e.target.value = ""; });
    $("#cc-f-photo").addEventListener("change", function (e) { var f = e.target.files && e.target.files[0]; $("#cc-f-photo-name").textContent = f ? f.name : ""; });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { if ($("#cc-menu")) closeMenu(); else if (K.open) closeChat(); } });
    document.addEventListener("visibilitychange", function () { if (!document.hidden && K.token) load(false).catch(function () { /* сеть */ }); });
  }

  U.clientChat = { mount: mount, _state: K };
})(window.ULA = window.ULA || {});
