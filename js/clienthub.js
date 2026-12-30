// =====================================================
// ULA FACTORY — «МОИ ПОСЫЛКИ» (?my=1): приложение клиента без регистрации.
// Все карго (?k=), байеры (?c=) и отдельные заказы (?order=), чьи ссылки человек открывал, — на одном экране:
//   • дорога из Китая: каждая посылка — коробка на своём месте пути;
//   • код для выдачи на весь экран (работает и без интернета: последние данные лежат на устройстве);
//   • «Я иду» — пункт выдачи заранее достаёт посылки (cargo_coming, файл 95);
//   • что изменилось с прошлого раза.
// Список ссылок хранится только на этом устройстве. Данные — теми же функциями по токену, что и страницы по ссылке.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core, $ = c.$, esc = c.esc, toast = c.toast;
  var KEY = "ula_my", CACHE = "ula_my_data", SEEN = "ula_my_seen", ROLE = "ula_role";
  var STAGE = { expected: 0, new: 0, awaiting_payment: 0, purchasing: 0, cn: 1, china_warehouse: 1, transit: 2, in_transit: 2, arrived: 3, issued: 4, delivered: 4 };
  var LAB = ["expected", "cn", "transit", "arrived", "issued"];
  var noLink = false, on = false, S = { data: {}, old: false, lost: {}, busy: false, news: {}, scan: false };
  function I(n, s) { return U.icon(n, s || 20); }
  function read(k, d) { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }
  function write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* память устройства закрыта — работаем без неё */ } }
  function list() { return read(KEY, []).filter(function (x) { return x && /^(k|c|order)$/.test(x.k) && /^[A-Za-z0-9-]{16,64}$/.test(x.t); }); }
  function url(x) { return "?" + x.k + "=" + encodeURIComponent(x.t); }
  function id(x) { return x.k + ":" + x.t; }

  // открыли страницу по ссылке — она появляется в «Моих посылках». Байеру, который смотрит страницу своего клиента, — нет
  function remember(k, t, name, white) {
    noLink = !!white;   // страница под брендом байера (VIP): ссылку на ULA не показываем
    var l = list(), old = l.filter(function (x) { return x.k === k && x.t === t; })[0], buyer = false;
    try { buyer = localStorage.getItem("ula_signed_in") === "1"; } catch (e) { /* ignore */ }
    if (!old && buyer && !on) return;
    if (old) old.name = name || old.name; else l.unshift({ k: k, t: t, name: name || "" });
    write(KEY, l.slice(0, 40));
    links();
  }
  function links() {
    var show = !on && !noLink && list().length > 0;
    c.$$("[data-my-link]").forEach(function (a) { a.classList.toggle("hidden", !show); });
  }

  // ---------- данные ----------
  async function rpc(name, args) { var r = await c.db().rpc(name, args); if (r.error) throw r.error; return r.data; }
  function fetchOne(x) {
    return x.k === "k" ? rpc("cargo_client_page", { p_token: x.t }) : x.k === "c" ? rpc("get_client_cabinet", { p_token: x.t }) : rpc("get_client_order", { p_token: x.t });
  }
  async function load() {
    var l = list();
    S.busy = true;
    S.old = false;
    await Promise.all(l.map(async function (x) {
      try {
        var d = await fetchOne(x);
        if (d) { S.data[id(x)] = d; delete S.lost[id(x)]; x.name = nameOf(x, d) || x.name; }
        else S.lost[id(x)] = true;   // ссылку закрыли; данные не выдумываем
      } catch (e) { S.old = true; }   // нет сети — остаются последние сохранённые
    }));
    S.busy = false;
    var keep = {};
    l.forEach(function (x) { if (S.data[id(x)] && !S.lost[id(x)]) keep[id(x)] = S.data[id(x)]; });
    S.data = keep;
    write(CACHE, keep);
    // пока ждали ответа, список могли изменить — обновляем только имена
    var names = {}; l.forEach(function (x) { names[id(x)] = x.name; });
    write(KEY, list().map(function (x) { x.name = names[id(x)] || x.name; return x; }));
    changes();
    render();
  }
  function nameOf(x, d) { return x.k === "k" ? d.cargo : d.brand && d.brand.name; }
  // что сдвинулось с прошлого открытия
  function changes() {
    if (S.old) return;
    var was = read(SEEN, null), now = {};
    items().forEach(function (p) { now[p.key] = p.stage; if (was && was[p.key] !== undefined && was[p.key] !== p.stage) S.news[p.key] = true; });
    write(SEEN, now);
  }
  // всё в одном виде: { key, src, title, sub, stage, at, eta, from, due, url }
  function items() {
    var out = [];
    list().forEach(function (x, i) {
      var d = S.data[id(x)];
      if (!d) return;
      var arr = x.k === "k" ? d.parcels : x.k === "c" ? d.orders : [d];
      (arr || []).forEach(function (p) {
        var st = STAGE[p.status];
        if (st === undefined) return;   // отменённые не показываем
        out.push(x.k === "k"
          ? { key: id(x) + p.id, src: x, hue: i, title: p.title || p.track, sub: p.title ? p.track : "", stage: st, at: p.issued_at || p.arrived_at || p.sent_at || p.cn_at || p.created_at, from: p.sent_at, eta: p.eta, url: url(x) }
          : { key: id(x) + p.order_number, src: x, hue: i, title: p.product_ru || "№ " + p.order_number, sub: p.tracking_number || "№ " + p.order_number, stage: st, at: null, from: p.shipped_at || null, eta: p.delivery_eta_to || p.delivery_eta_from || null, url: url(x) });
      });
    });
    return out;
  }
  function day(s) { return s ? c.fmtDate(String(s).length > 10 ? new Date(s).toLocaleDateString("sv") : s) : ""; }

  // =====================================================
  //  ЭКРАН
  // =====================================================
  async function init() {
    on = true;
    try { localStorage.setItem(ROLE, "client"); } catch (e) { /* ignore */ }
    document.title = t("my_t");
    c.showView("cargopub");
    S.data = read(CACHE, {});
    links();
    S.busy = list().length > 0;
    render();
    U.tools.loadQr().then(render, function () { /* останется штрих-код */ });
    await load();
    drive(true);
  }
  function render() {
    var el = $("#cargopub-content");
    if (!on || !el) return;
    var keep = $("#my-code") ? $("#my-code").value : "", l = list(), all = items();
    el.classList.add("my");
    if (!l.length) el.innerHTML = '<div class="my-first"><div class="my-road">' + road([]) + "</div><h1>" + esc(t("my_first")) + "</h1><p>" + esc(t("my_first_h")) + "</p></div>" + addHtml() + foot();
    else {
      var ready = all.filter(function (p) { return p.stage === 3; }), way = all.filter(function (p) { return p.stage < 3; }), done = all.filter(function (p) { return p.stage === 4; });
      way.sort(function (a, b) { return b.stage - a.stage || String(a.eta || "9").localeCompare(String(b.eta || "9")); });
      done.sort(function (a, b) { return String(b.at || "").localeCompare(String(a.at || "")); });
      el.innerHTML = '<div class="my-hero"><h1>' + esc(t(ready.length ? "cp_ready" : way.length ? "cp_way" : S.busy ? "loading" : "my_none", { n: ready.length || way.length })) + "</h1>" +
          (S.old ? '<p class="my-old">' + I("clock", 18) + esc(t("my_old")) + "</p>" : "") +
          '<div class="my-road">' + road(way.concat(ready)) + "</div></div>" + passes(l) +
        group(t("cp_g_ready"), ready) + group(t("cp_g_way"), way) +
        (done.length ? '<details class="my-done"><summary>' + esc(t("cp_g_done")) + " <span>" + done.length + "</span></summary>" + rows(done.slice(0, 60)) + "</details>" : "") +
        addHtml() + sources(l) + foot();
    }
    if (keep) $("#my-code").value = keep;
    drive(false);
  }
  function group(title, arr) { return arr.length ? '<section class="my-g"><h2>' + esc(title) + " <span>" + arr.length + "</span></h2>" + rows(arr) + "</section>" : ""; }
  function rows(arr) {
    var many = list().length > 1;   // одно карго — его имя уже на карточке с кодом
    return '<div class="my-list">' + arr.map(function (p) {
      var when = p.stage === 2 && p.eta ? t("cg_tr_eta", { d: c.fmtDate(p.eta) }) : day(p.at);
      return '<a class="my-row" href="' + esc(p.url) + '"><i class="my-box h' + p.hue % 4 + '"></i><span class="my-row-b"><b>' + esc(p.title) + "</b><small>" + esc([many ? p.src.name : "", p.sub].filter(Boolean).join(", ") || p.src.name || "") + '</small></span><span class="my-row-e">' +
        (S.news[p.key] ? '<em>' + esc(t("my_new")) + "</em>" : "") + "<b>" + esc(t("cg_st_" + LAB[p.stage])) + "</b><small>" + esc(when) + "</small></span></a>";
    }).join("") + "</div>";
  }

  // ---------- дорога из Китая ----------
  var PATH = "M22 118 C 70 118 62 44 118 44 S 176 112 232 112 S 286 52 338 52";
  function road(arr) {
    var stops = [[22, 118, "my_s0"], [118, 44, "cg_china"], [338, 52, "my_s3"]];
    return '<svg viewBox="0 0 360 160" role="img" aria-label="' + esc(t("my_road", { a: arr.filter(function (p) { return p.stage < 2; }).length, b: arr.filter(function (p) { return p.stage === 2; }).length, c: arr.filter(function (p) { return p.stage === 3; }).length })) + '">' +
      '<path class="r0" d="' + PATH + '"/><path class="r1" id="my-path" d="' + PATH + '"/>' +
      stops.map(function (s, i) { return '<circle class="st' + (i === 2 ? " end" : "") + '" cx="' + s[0] + '" cy="' + s[1] + '" r="6"/><text x="' + (i === 0 ? 8 : i === 2 ? 352 : s[0]) + '" y="' + (s[1] + (i === 2 ? 48 : 26)) + '" text-anchor="' + ["start", "middle", "end"][i] + '">' + esc(t(s[2])) + "</text>"; }).join("") +
      place(arr).map(function (p) { return '<g class="bx h' + p.hue % 4 + (p.stage === 3 ? " ok" : "") + '" data-to="' + p.pos + '" data-up="' + p.up + '"><rect x="-9" y="-18" width="18" height="18" rx="3.5"/><path d="M0-18v18"/></g>'; }).join("") + "</svg>";
  }
  // место на дороге: 0 — ждём, .33 — склад в Китае, дальше — по датам рейса, 1 — пункт выдачи. Рядом стоящие складываем стопкой
  function place(arr) {
    var used = {};
    return arr.slice(0, 24).map(function (p) {
      var pos = p.stage === 0 ? 0 : p.stage === 1 ? .33 : p.stage === 3 ? 1 : .62;
      if (p.stage === 2 && p.from && p.eta) { var a = +new Date(p.from), b = +new Date(p.eta + "T12:00"); pos = .4 + .5 * Math.max(0, Math.min(1, (Date.now() - a) / Math.max(1, b - a))); }
      var slot = Math.round(pos * 14), n = used[slot] = (used[slot] || 0) + 1;
      return { hue: p.hue, stage: p.stage, pos: n > 4 ? -1 : slot / 14, up: n - 1 };
    }).filter(function (p) { return p.pos >= 0; });
  }
  var raf = 0;
  function drive(anim) {
    var path = document.getElementById("my-path");
    if (!path) return;
    var len = path.getTotalLength(), g = c.$$(".my-road .bx"), t0 = 0;
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) anim = false;
    cancelAnimationFrame(raf);
    function put(k) {
      g.forEach(function (b) { var q = path.getPointAtLength(len * b.getAttribute("data-to") * k); b.setAttribute("transform", "translate(" + q.x.toFixed(1) + " " + (q.y - 7 - 20 * b.getAttribute("data-up")).toFixed(1) + ")"); });
    }
    if (!anim) { put(1); return; }
    put(0);
    raf = requestAnimationFrame(function f(now) { t0 = t0 || now; var k = Math.min(1, (now - t0) / 1100); put(1 - Math.pow(1 - k, 3)); if (k < 1) raf = requestAnimationFrame(f); });
  }

  // ---------- коды для выдачи ----------
  function passes(l) {
    var ks = l.filter(function (x) { return x.k === "k" && S.data[id(x)]; }).map(function (x) { return { x: x, d: S.data[id(x)], n: S.data[id(x)].parcels.filter(function (p) { return p.status === "arrived"; }).length }; });
    ks.sort(function (a, b) { return b.n - a.n; });
    if (!ks.length) return "";
    return '<section class="my-passes' + (ks.length > 1 ? " many" : "") + '" aria-label="' + esc(t("my_passes")) + '">' + ks.map(function (k) {
      return '<article class="my-pass' + (k.n ? " is-ready" : "") + '"><button type="button" class="my-pass-b" data-my="pass" data-id="' + esc(k.x.t) + '"><span>' + esc(k.d.cargo) + "</span><b>" + esc(k.d.code) + "</b><small>" + I("qr", 18) + esc(t("my_show")) + "</small></button>" + (k.n ? comingHtml(k.d, k.x.t) : "") + "</article>";
    }).join("") + "</section>";
  }
  // «Я иду» — общий блок для этого экрана и страницы ?k=
  function comingHtml(d, token) {
    var at = d.coming ? new Date(d.coming) : null;
    if (at) return '<div class="my-go on"><p>' + I("check", 20) + esc(at - Date.now() < 60000 ? t("my_go_here") : t("my_go_at", { h: at.toLocaleTimeString(c.locale(), { hour: "2-digit", minute: "2-digit" }) })) + '</p><button type="button" data-my="go" data-id="' + esc(token) + '" data-min="">' + esc(t("my_go_off")) + "</button></div>";
    return '<div class="my-go"><p>' + esc(t("my_go_q")) + "</p><div>" + [0, 15, 30, 60].map(function (m) { return '<button type="button" data-my="go" data-id="' + esc(token) + '" data-min="' + m + '">' + esc(m ? t("my_go_m", { n: m }) : t("my_go_0")) + "</button>"; }).join("") + "</div></div>";
  }
  async function coming(token, min) {
    try {
      var at = await rpc("cargo_coming", { p_token: token, p_min: min });
      if (S.data["k:" + token]) { S.data["k:" + token].coming = at; write(CACHE, S.data); }
      if (U.cargoPub.setComing) U.cargoPub.setComing(token, at);
      toast(t(at ? "my_go_ok" : "my_go_cancel"), "ok");
      render();
    } catch (e) { toast(t(/nothing/.test((e && e.message) || "") ? "my_go_e" : "cg_e_net"), "error"); }
  }

  // код на весь экран; экран не гаснет, пока он открыт
  var lock = null, back = null;
  async function pass(token) {
    var d = S.data["k:" + token] || (U.cargoPub.dataOf && U.cargoPub.dataOf(token));
    if (!d) return;
    back = document.activeElement;
    var el = document.createElement("div"), full = location.origin + location.pathname.replace(/index\.html$/, "") + "?k=" + token;
    el.id = "my-full"; el.className = "my-full"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", t("my_show"));
    el.innerHTML = "<p>" + esc(d.cargo) + "</p><b>" + esc(d.code) + "</b><span>" + esc(d.name) + '</span><div class="my-full-qr">' + (window.qrcode ? U.tools.qrSvg(full) : "") + '</div><div class="my-full-bar">' + U.barcode.svg(d.code, { height: 60 }) + '</div><button type="button" class="btn" data-my="close">' + esc(t("close")) + "</button>";
    document.body.appendChild(el);
    el.querySelector("button").focus();
    try { lock = await navigator.wakeLock.request("screen"); if (!$("#my-full")) unlock(); } catch (e) { lock = null; }
  }
  function unlock() { if (lock) { lock.release().catch(function () { /* уже снят */ }); lock = null; } }
  function closePass() { var e = $("#my-full"); if (e) e.remove(); unlock(); if (back && back.focus) back.focus(); }

  // ---------- добавить ----------
  function addHtml() {
    return '<section class="cp-card my-add"><h2>' + esc(t("my_add")) + "</h2><p>" + esc(t("my_add_h")) + '</p><form id="my-form" novalidate><input id="my-code" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="300" placeholder="' + esc(t("my_add_ph")) + '" aria-label="' + esc(t("my_add_ph")) + '"><button type="submit" class="btn btn-primary">' + esc(t("cp_add_btn")) + '</button></form><button type="button" class="btn btn-ghost" data-my="scan">' + I("camera", 20) + "<span>" + esc(t("my_scan")) + '</span></button><div id="my-cam" class="cg-cam hidden"><video id="my-video" muted playsinline></video><i class="cg-laser" aria-hidden="true"></i><button type="button" class="btn" data-my="scan">' + esc(t("cg_camera_off")) + "</button></div></section>";
  }
  function sources(l) {
    return '<section class="cp-card"><h2>' + esc(t("my_src")) + "</h2>" + l.map(function (x, i) {
      return '<div class="my-src"><i class="my-box h' + i % 4 + '"></i><a href="' + esc(url(x)) + '"><b>' + esc(x.name || t("my_src_" + x.k)) + "</b><small>" + esc(S.lost[id(x)] ? t("my_lost") : t("my_src_" + x.k)) + '</small></a><button type="button" class="icon-btn" data-my="del" data-id="' + esc(id(x)) + '" aria-label="' + esc(t("my_del", { n: x.name || "" })) + '">' + I("x", 18) + "</button></div>";
    }).join("") + '<p class="my-note">' + esc(t("my_note")) + "</p></section>";
  }
  function foot() { return '<p class="my-foot"><a href="./#/login">' + esc(t("my_work")) + "</a></p>"; }

  // из ссылки, кода карго или кода со штрих-кода плаката → { k, t } или { cargo }
  function parse(raw) {
    var v = String(raw || "").trim(), q = null, m;
    if ((m = /[?&](k|c|order|cargo)=([A-Za-z0-9-]+)/.exec(v))) q = { k: m[1], t: m[2] };
    if (q && q.k === "cargo") return { cargo: q.t.toUpperCase() };
    if (q) return /^[A-Za-z0-9-]{16,64}$/.test(q.t) ? q : null;
    if (/^[A-Za-z0-9-]{24,64}$/.test(v)) return { any: v };
    v = v.toUpperCase().replace(/^CARGO-/, "").replace(/[\s-]/g, "");
    return /^[A-Z0-9]{4,12}$/.test(v) ? { cargo: v } : null;
  }
  async function add(raw) {
    var p = parse(raw);
    if (!p) return toast(t("my_e_code"), "error");
    try {
      if (p.cargo) {
        if (await rpc("cargo_public", { p_code: p.cargo })) location.href = "?cargo=" + p.cargo; else toast(t("shc_e"), "error");
        return;
      }
      var tryIt = p.any ? ["k", "c", "order"].map(function (k) { return { k: k, t: p.any }; }) : [p];
      for (var i = 0; i < tryIt.length; i++) {
        var d = await fetchOne(tryIt[i]).catch(function (e) { if (tryIt.length > 1 && !U.cargoScan.isNetErr(e)) return null; throw e; });
        if (d) {
          S.data[id(tryIt[i])] = d;
          remember(tryIt[i].k, tryIt[i].t, nameOf(tryIt[i], d));
          $("#my-code").value = "";
          stopScan(); write(CACHE, S.data); changes(); render(); drive(true);
          toast(t("my_added"), "ok"); window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
      }
      toast(t("my_e_none"), "error");
    } catch (e) { toast(t(U.cargoScan.isNetErr(e) ? "cg_e_net" : "error_generic"), "error"); }
  }
  function stopScan() { U.cargoScan.stopCamera(); if ($("#my-cam")) $("#my-cam").classList.add("hidden"); }
  async function scan() {
    if (U.cargoScan.cameraOn()) return stopScan();
    $("#my-cam").classList.remove("hidden");
    try { await U.cargoScan.startCamera($("#my-video"), function (code) { U.cargoScan.beep("ok"); stopScan(); add(code); }); }
    catch (e) { stopScan(); toast(t(e.message === "denied" ? "cg_cam_denied" : "cg_cam_none"), "error"); }
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-my]");
    if (!b) return;
    var a = b.getAttribute("data-my"), x = b.getAttribute("data-id");
    if (a === "pass") pass(x);
    else if (a === "close") closePass();
    else if (a === "scan") scan();
    else if (a === "go") { b.disabled = true; coming(x, b.getAttribute("data-min") === "" ? null : +b.getAttribute("data-min")).then(function () { b.disabled = false; }); }
    else if (a === "del") {
      if (!window.confirm(t("my_del_q"))) return;
      write(KEY, list().filter(function (q) { return id(q) !== x; })); delete S.data[x]; write(CACHE, S.data); render();
    }
  });
  document.addEventListener("submit", function (e) { if (e.target.id === "my-form") { e.preventDefault(); add($("#my-code").value); } });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && $("#my-full")) closePass(); });
  document.addEventListener("visibilitychange", function () {
    if (!on) return;
    if (document.visibilityState === "hidden") stopScan(); else if (!S.busy) load();
  });

  U.my = { init: init, active: function () { return on; }, render: render, remember: remember, links: links, comingHtml: comingHtml, _parse: parse, _place: place };
})(window.ULA);
