// =====================================================
// ULA FACTORY — «Сообщения»: одна полоса каналов вверху раздела.
// Клиенты (WhatsApp, js/inbox.js) открыты здесь же; Поддержка ULA, Обмен и Команда — в один тап,
// у каждого канала своя красная цифра. Цифры берутся из уже существующих значков
// (#support-badge, #fx-badge, #team-badge) и из U.inbox.unread(), поэтому модуль ничего не грузит сам.
// Ещё он ставит общую цифру на «Сообщения» в меню и на нижней панели телефона.
// =====================================================
(function (U) {
  "use strict";
  var $ = function (s) { return document.querySelector(s); };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]; }); }
  function tr(k) { return typeof window.t === "function" ? window.t(k) : k; }
  function isAdmin() { var s = U.core && U.core.state; return !!(s && s.me && s.me.role === "admin"); }

  // число из значка; спрятанный значок — 0
  function badgeNum(sel) {
    var b = $(sel);
    if (!b || b.classList.contains("hidden")) return 0;
    var n = parseInt(b.textContent, 10);
    return isNaN(n) ? (b.textContent.trim() ? 1 : 0) : n;
  }
  // раздел есть в меню (модуль включён, хватает прав)
  function tabShown(tab) {
    var b = document.querySelector('.section-menu .tab[data-tab="' + tab + '"]');
    return !!b && getComputedStyle(b).display !== "none" && !b.classList.contains("hidden");
  }

  function channels() {
    var admin = isAdmin();
    var list = [{ k: "clients", ico: "message", label: "mh_clients", n: U.inbox && U.inbox.unread ? U.inbox.unread() : 0, on: true }];
    if (U.chat && U.chat.isOn()) list.push({ k: "chats", ico: "message", label: "ch_title", n: U.chat.unread() });
    list.push({ k: "support", ico: "lifebuoy", label: "mh_support", n: badgeNum(admin ? "#support-tab-badge" : "#support-badge") });
    if (tabShown("exchange")) list.push({ k: "fx", ico: "swap", label: "mh_fx", n: badgeNum("#fx-badge") });
    if (document.body.classList.contains("tw-on") && tabShown("team")) list.push({ k: "team", ico: "select", label: "mh_team", n: badgeNum("#team-badge") });
    return list;
  }

  function setCount(sel, n) {
    var b = $(sel);
    if (!b) return;
    b.textContent = n > 99 ? "99+" : String(n);
    b.classList.toggle("hidden", !n);
  }

  var lastHtml = "";
  function paint() {
    var list = channels();
    // общая цифра на «Сообщениях»: непрочитанные клиентов + поддержки
    var total = list.filter(function (c) { return c.k === "clients" || c.k === "support"; }).reduce(function (s, c) { return s + c.n; }, 0);
    setCount("#msg-badge", total);
    setCount("#bn-msg-badge", total);
    var bar = $("#mh-bar");
    if (!bar) return;
    var html = list.map(function (c) {
      return '<button type="button" class="mh-ch' + (c.on ? " on" : "") + '" data-mh="' + c.k + '"' + (c.on ? ' aria-current="page"' : "") + ">" +
        '<i class="mh-ico" aria-hidden="true">' + (U.icon ? U.icon(c.ico, 18) : "") + "</i>" +
        '<span class="mh-t">' + esc(tr(c.label)) + "</span>" +
        (c.n ? '<b class="mh-n">' + (c.n > 99 ? "99+" : c.n) + "</b>" : "") +
        (c.on ? "" : '<span class="mh-go" aria-hidden="true">›</span>') + "</button>";
    }).join("");
    if (html !== lastHtml) { bar.innerHTML = html; lastHtml = html; }
  }

  function go(k) {
    var c = U.core;
    if (k === "support") { if (isAdmin()) c.switchTab("support"); else if (U.support) U.support.open(); return; }
    if (k === "fx") { c.switchTab("exchange"); return; }
    if (k === "chats") { c.switchTab("chats"); return; }
    if (k === "team") { c.switchTab("team"); }
  }

  function bind() {
    var bar = $("#mh-bar");
    if (!bar) return;
    bar.addEventListener("click", function (e) {
      var b = e.target.closest("[data-mh]");
      if (b && !b.classList.contains("on")) go(b.getAttribute("data-mh"));
    });
    // цифры других каналов меняются сами (Realtime, опрос) — следим за их значками
    var mo = new MutationObserver(function () { paint(); });
    ["#support-badge", "#support-tab-badge", "#fx-badge", "#team-badge"].forEach(function (sel) {
      var b = $(sel);
      if (b) mo.observe(b, { attributes: true, attributeFilter: ["class"], childList: true, characterData: true, subtree: true });
    });
    paint();
  }

  U.msghub = { bind: bind, paint: paint };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind); else bind();
})(window.ULA);
