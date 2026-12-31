// =====================================================
// ULA FACTORY — «ПРОБНАЯ ПОСЫЛКА»: обучение клиента. Пять шагов, каждый он делает сам:
//   скопировать адрес → вставить его в магазине → добавить трек-номер → провести посылку домой → получить по коду.
// Всё ненастоящее: в базу ничего не пишется, в буфер обмена учебный адрес не попадает (иначе его вставят в настоящий магазин).
//   U.tryout.card()  — приглашение для пустого кабинета (строка html); после прохождения — короткая ссылка
//   U.tryout.link()  — только ссылка
//   U.tryout.open()  — открыть; то же делает любая кнопка с data-try="open"
// Дорогу рисует js/road.js (tour), адрес — js/cargoaddr.js, штрих-код — js/barcode.js.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core, esc = c.esc, KEY = "ula_try_done", CODE = "ULA-777", TRACK = "YT7700112233445", N = 5;
  var ADDR = U.cnAddr.make({ raw: "浙江省 金华市 义乌市 示例路 8号", phone: "138 0000 0000", code: CODE, name: "AIBEK" });
  var i = 0, did = false, place = 0, run = 0;   // i — шаг 0…5 (5 — итог); did — действие шага сделано
  function I(n, s) { return U.icon(n, s || 20); }
  function $(s) { return document.querySelector(s); }
  function passed() { try { return localStorage.getItem(KEY) === "1"; } catch (e) { return false; } }
  function mark(s) { return esc(s).split(CODE).join("<mark>" + CODE + "</mark>"); }

  function link() { return '<button type="button" class="link-btn ty-link" data-try="open">' + esc(t("ty_again")) + "</button>"; }
  function card() {
    if (passed()) return link();
    return '<section class="cp-card ty-card"><img src="img/w/parcel.webp?r=1" alt="" width="78" height="66"><div><h2>' + esc(t("ty_t")) + "</h2><p>" + esc(t("ty_card")) + '</p></div><button type="button" class="btn btn-primary" data-try="open">' + esc(t("ty_start")) + "</button></section>";
  }

  // ---------- картинка каждого шага ----------
  function row(zh, key, val) {
    return '<div class="ty-f"><span><b lang="zh">' + zh + "</b>" + esc(t(key)) + '</span><i lang="zh">' + (did ? mark(val) : "") + "</i></div>";
  }
  var ART = [
    function () {
      return '<dl class="ty-label"><div><dt>' + esc(t("cn_who")) + "</dt><dd>" + mark(ADDR.who) + "</dd></div><div><dt>" + esc(t("cn_ph")) + "</dt><dd>" + ADDR.phone + "</dd></div><div><dt>" + esc(t("cn_addr")) + '</dt><dd lang="zh">' + mark(ADDR.addr) + "</dd></div></dl>";
    },
    function () {
      return '<div class="ty-phone' + (did ? " full" : "") + '"><p lang="zh">收货地址</p>' + row("收货人", "cn_who", ADDR.who) + row("手机号", "cn_ph", ADDR.phone) + row("详细地址", "cn_addr", ADDR.addr) + "</div>";
    },
    function () {
      return '<div class="ty-msg"><small>' + esc(t("ty_shop")) + '</small><p><span lang="zh">快递单号</span> <b>' + TRACK + "</b></p></div>" +
        '<div class="ty-box' + (did ? " in" : "") + '">' + (did ? '<img src="img/w/parcel.webp?r=1" alt="" width="52" height="44"><span><b>' + esc(t("ty_item")) + "</b><small>" + TRACK + "</small></span><em>" + esc(t("cg_st_expected")) + "</em>" : "<span>" + esc(t("ty_empty")) + "</span>") + "</div>";
    },
    function () { return '<div class="ty-road" id="ty-road"></div><p class="ty-note" id="ty-note" role="status"></p>'; },
    function () {
      return '<div class="ty-pass' + (did ? " ok" : "") + '"><small>' + esc(t("cp_code")) + "</small><b>" + CODE + '</b><div class="ty-bar">' + U.barcode.svg(CODE, { height: 64 }) + "</div>" + (did ? '<span class="ty-stamp">' + I("check", 26) + esc(t("cg_st_issued")) + "</span>" : "") + "</div>";
    }
  ];

  // куда идти после обучения: зависит от того, где человек его открыл
  function next() {
    var seen = function (s) { return [].filter.call(document.querySelectorAll(s), function (e) { return e.offsetParent !== null; })[0]; }, e;
    if ((e = seen(".cn-card"))) return { t: "ty_go_addr", el: e };
    if ((e = seen(".my-pick"))) return { t: "ty_go_pick", el: e };
    if ((e = seen(".my-add"))) return { t: "ty_go_add", el: e, focus: "#my-code" };
    return { t: "hc_join", hash: "#/join" };
  }

  function draw(turn) {
    var m = $("#modal-try"), end = i === N, k = "ty_" + (i + 1);
    var main = end ? t(next().t) : t(did ? "ty_next" : k + "_b");
    m.querySelector(".ty-way").innerHTML = ART.map(function (x, n) { return '<i class="' + (n < i || (n === i && did) ? "on" : n === i ? "now" : "") + '"></i>'; }).join("");
    m.querySelector(".ty-n").textContent = end ? t("ty_done_n") : t("ty_step", { a: i + 1, b: N });
    m.querySelector(".modal-body").innerHTML = '<div class="ty-s' + (turn ? " turn" : "") + '"><h3 tabindex="-1" id="ty-h">' + esc(t(end ? "ty_end" : did ? k + "_ok" : k + "_t")) + "</h3><p>" + esc(t(end ? "ty_end_h" : did ? k + "_okh" : k + "_h")) + "</p>" +
      (end ? '<ol class="ty-sum">' + [1, 2, 3].map(function (n) { return "<li>" + I("check", 22) + "<span>" + esc(t("ty_sum" + n)) + "</span></li>"; }).join("") + "</ol>" : '<div class="ty-art">' + ART[i]() + "</div>") + "</div>";
    m.querySelector(".modal-foot").innerHTML = (i ? '<button type="button" class="btn btn-ghost" data-try="' + (end ? "again" : "back") + '">' + esc(t(end ? "ty_repeat" : "ty_back")) + "</button>" : "") +
      '<button type="button" class="btn btn-primary" id="ty-go" data-try="' + (end ? "finish" : did ? "next" : "do") + '">' + esc(main) + "</button>";
    m.querySelector(".modal-foot").classList.toggle("one", !i);
    if (i === 3) road();
  }
  // после смены шага чтец начинает с заголовка, а клавиатура — с начала шага
  function focus() { var h = $("#ty-h"); if (h) h.focus({ preventScroll: true }); $("#modal-try .modal-body").scrollTop = 0; }

  var trip = null;
  function road() {
    function note() { return t("ty_r" + place, { n: CODE }); }
    var was = -1;
    place = did ? 4 : 0;
    trip = U.road.tour($("#ty-road"), {
      at: did ? 1 : null, wait: true, hint: t("hc_drag"), label: t("ty_4_t"),
      names: [t("ty_p0"), t("ty_p1"), t("cg_china"), t("cg_st_transit"), t("ty_p4")],
      say: note,
      go: function (n) {
        if (did) n = 4;   // приехала — назад слова не меняем, даже если посылку ещё двигают
        place = n;
        if (n === was) return false;
        was = n;
        var el = $("#ty-note");
        if (!el) return false;
        el.className = "ty-note" + (n === 4 ? " ok" : ""); void el.offsetWidth; el.classList.add("pop");
        el.innerHTML = I(n === 4 ? "check" : n === 3 ? "truck" : "box", 22) + "<span>" + esc(note()) + "</span>";
        if (n === 4 && !did) { did = true; arrive(); }
        return true;
      }
    });
  }
  // посылку довели: меняем слова и кнопку, дорогу не перерисовываем — палец ещё на посылке
  function arrive() {
    var b = $("#ty-go"), w = $("#modal-try .ty-way .now");
    $("#ty-h").textContent = t("ty_4_ok"); $("#ty-h").nextElementSibling.textContent = t("ty_4_okh");
    b.disabled = false; b.setAttribute("data-try", "next"); b.textContent = t("ty_next");
    if (w) w.className = "on";
  }

  function act() {
    if (i === 3) { $("#ty-go").disabled = true; trip.to(4, 5200); return; }
    if (i === 4 && !U.motion.still()) {   // сканер проходит по штрих-коду, потом — печать «Выдано»
      var my = ++run;
      $("#ty-go").disabled = true; $(".ty-pass").classList.add("scan");
      setTimeout(function () { if (my === run && i === 4 && $("#modal-try.open")) { did = true; draw(); focus(); } }, 1100);
      return;
    }
    did = true; draw(); focus();
  }
  function step(n) { run++; i = n; did = false; if (n === N) finished(); draw(true); focus(); }
  function finished() {   // приглашение на экране под окном становится короткой ссылкой
    try { localStorage.setItem(KEY, "1"); } catch (e) { /* ignore */ }
    [].forEach.call(document.querySelectorAll(".ty-card"), function (e) { e.outerHTML = link(); });
  }

  function open() {
    var m = $("#modal-try");
    if (!m) {
      m = document.createElement("div");
      m.id = "modal-try"; m.className = "modal ty"; m.setAttribute("aria-hidden", "true");
      document.body.appendChild(m);
    }
    m.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-sheet"><div class="modal-head"><div><h2>' + esc(t("ty_t")) + "</h2><p>" + esc(t("ty_safe")) + '</p></div><button type="button" class="icon-btn" data-close aria-label="' + esc(t("close")) + '">' + I("x", 22) + '</button></div>' +
      '<div class="ty-prog"><div class="ty-way" aria-hidden="true"></div><span class="ty-n"></span></div><div class="modal-body"></div><div class="modal-foot"></div></div>';
    i = 0; did = false; run++;
    c.openModal("modal-try");
    draw(true);
  }
  function finish() {
    var to = next();
    c.closeModal("modal-try");
    if (to.hash) { location.hash = to.hash; return; }
    to.el.scrollIntoView({ block: "start", behavior: U.motion.still() ? "auto" : "smooth" });
    if (to.focus) $(to.focus).focus({ preventScroll: true });
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-try]");
    if (!b || b.disabled) return;
    var a = b.getAttribute("data-try");
    if (a === "open") open();
    else if (a === "do") act();
    else if (a === "next") step(i + 1);
    else if (a === "back") step(i - 1);
    else if (a === "again") step(0);
    else if (a === "finish") finish();
  });

  U.tryout = { open: open, card: card, link: link };
})(window.ULA);
