// =====================================================
// ULA FACTORY — общий поиск по кабинету (кнопка-лупа в шапке, на компьютере ещё «/» или Ctrl+K).
// Одна строка ищет сразу в заказах, клиентах, контактах WeChat и чатах — по тому, что уже загружено на странице.
// Нажатие на найденное открывает его: заказ, карточку клиента, контакт (раздел «Контакты» с поиском), чат.
// Только чтение: ничего не меняет и в базу отдельно не ходит.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var $ = c.$, esc = c.esc, state = c.state;
  var LIMIT = 6;   // строк в каждой группе

  function icon(n, s) { return U.icon ? U.icon(n, s || 18) : ""; }
  function low(v) { return String(v == null ? "" : v).toLowerCase(); }
  function digits(v) { return String(v == null ? "" : v).replace(/\D/g, ""); }
  function hit(q, qd, parts, phones) {
    if (parts.filter(Boolean).join(" ").toLowerCase().indexOf(q) !== -1) return true;
    return qd.length >= 3 && phones.some(function (p) { return digits(p).indexOf(qd) !== -1; });
  }

  function build() {
    if ($("#modal-gsearch")) return;
    var m = document.createElement("div");
    m.id = "modal-gsearch"; m.className = "modal gs-modal"; m.setAttribute("aria-hidden", "true");
    m.innerHTML = '<div class="modal-backdrop" data-close></div>' +
      '<div class="modal-sheet" role="dialog" aria-modal="true" aria-labelledby="gs-title">' +
        '<div class="modal-head"><h2 id="gs-title">' + esc(t("gs_title")) + '</h2><button class="icon-btn" type="button" data-close aria-label="' + esc(t("close")) + '">×</button></div>' +
        '<div class="modal-body"><label class="gs-field">' + icon("search", 20) +
          '<input id="gs-q" type="search" autocomplete="off" spellcheck="false" enterkeyhint="search" placeholder="' + esc(t("gs_ph")) + '" aria-controls="gs-res"></label>' +
          '<div id="gs-res" class="gs-res" aria-live="polite"></div></div></div>';
    document.body.appendChild(m);
    $("#gs-q").addEventListener("input", render);
    $("#gs-q").addEventListener("keydown", function (e) {
      if (e.key === "Enter") { var f = $("#gs-res [data-gs]"); if (f) { e.preventDefault(); f.click(); } }
    });
    $("#gs-res").addEventListener("click", function (e) {
      var b = e.target.closest("[data-gs]");
      if (b) go(b.getAttribute("data-gs"), b.getAttribute("data-id"), b.getAttribute("data-q"));
    });
  }

  function group(key, rows) {
    if (!rows.length) return "";
    return '<section class="gs-grp"><h3>' + esc(t(key)) + " · " + rows.length + "</h3>" + rows.slice(0, LIMIT).join("") + "</section>";
  }
  function row(kind, id, ico, title, sub, q) {
    return '<button type="button" class="gs-row" data-gs="' + kind + '" data-id="' + esc(id) + '"' + (q ? ' data-q="' + esc(q) + '"' : "") + ">" +
      '<span class="gs-ico" aria-hidden="true">' + icon(ico, 18) + '</span><span class="gs-t"><b>' + esc(title) + "</b>" + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</span></button>";
  }

  function render() {
    var raw = $("#gs-q").value.trim(), q = raw.toLowerCase(), qd = digits(raw), box = $("#gs-res");
    if (q.length < 2) { box.innerHTML = '<p class="gs-hint">' + esc(t("gs_hint")) + "</p>"; return; }
    var orders = (state.orders || []).filter(function (o) {
      var k = o.client || {};
      return hit(q, qd, [o.order_number, o.client_name, o.product_ru, o.product_zh, o.supplier, o.tracking_number, k.name, k.telegram], [o.client_phone, k.phone]);
    }).map(function (o) {
      return row("order", o.id, "package", (o.order_number ? "№ " + o.order_number + " · " : "") + (o.product_ru || o.product_zh || ""), [o.client_name || (o.client && o.client.name), o.order_date].filter(Boolean).join(" · "));
    });
    var clients = (state.clients || []).filter(function (k) { return hit(q, qd, [k.name, k.telegram, k.city], [k.phone]); })
      .map(function (k) { return row("client", k.id, "users", k.name || "—", [k.phone ? c.fmtPhone(k.phone) : "", k.city].filter(Boolean).join(" · ")); });
    var contacts = (state.suppliers || []).filter(function (s) { return hit(q, qd, [s.name, s.wechat, s.city, s.category, s.notes], [s.phone]); })
      .map(function (s) { return row("contact", s.id, "factory", s.name || "—", [s.wechat, s.city].filter(Boolean).join(" · "), s.name); });
    var cs = U.chat && U.chat._state && U.chat._state.on ? U.chat._state.chats || [] : [];
    var name = function (ch) { return (U.chat.title ? U.chat.title(ch) : ch.title || ch.client_name) || t("ch_title"); };
    var chats = cs.filter(function (ch) { return hit(q, qd, [name(ch), ch.last_text], [ch.client_phone]); })
      .map(function (ch) { return row("chat", ch.id, "message", name(ch), ch.last_text || ""); });
    var html = group("gs_orders", orders) + group("gs_clients", clients) + group("gs_contacts", contacts) + group("gs_chats", chats);
    box.innerHTML = html || '<p class="gs-hint">' + esc(t("gs_none")) + "</p>";
  }

  function go(kind, id, q) {
    c.closeModal("modal-gsearch");
    if (kind === "order") { c.switchTab("orders"); c.openDetail(id); }
    else if (kind === "client" && U.clientcard) U.clientcard.open(id);
    else if (kind === "contact") {
      c.switchTab("suppliers");
      var inp = $("#suppliers-search");
      if (inp) { inp.value = q || ""; inp.dispatchEvent(new Event("input", { bubbles: true })); }
    } else if (kind === "chat" && U.chat) { c.switchTab("chats"); U.chat.go(id); }
  }

  function open() {
    build();
    c.openModal("modal-gsearch");
    var q = $("#gs-q");
    q.value = ""; render();
    setTimeout(function () { q.focus(); }, 40);
  }

  document.addEventListener("click", function (e) { if (e.target.closest("#gsearch-btn")) open(); });
  document.addEventListener("keydown", function (e) {
    if (!state.me || !state.ws) return;
    var tag = (e.target && e.target.tagName) || "";
    var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(tag) || (e.target && e.target.isContentEditable);
    if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) { e.preventDefault(); open(); }
    else if (e.key === "/" && !typing && !document.querySelector(".modal.open")) { e.preventDefault(); open(); }
  });

  U.gsearch = { open: open };
})(window.ULA = window.ULA || {});
