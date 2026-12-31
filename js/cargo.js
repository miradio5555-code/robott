// =====================================================
// ULA FACTORY — ПРИЛОЖЕНИЕ КАРГО (пункт выдачи). База — migration_95_cargo.sql.
// Общий склад в Китае (вкладка «Склад») — js/cargohub.js.
// Разделы: Сканер · Стеллаж · Посылки · Рейсы · Клиенты, настройки — в окне.
// Главное — экран сканера: «пик» → из прорези выезжает этикетка с номером ячейки, голос называет ячейку,
// посылка уезжает на ленту. Одно и то же поле принимает трек-номер, код клиента и QR клиента.
// Запускает app.js (enterAdmin), если cargo_me() вернула кабинет карго.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core, X = U.cargoScan;
  var $ = c.$, $$ = c.$$, esc = c.esc, toast = c.toast;
  function I(n, s) { return U.icon(n, s || 20); }
  var pay = U.cargoPay({ call: function (n, a) { return call(n, a); }, fail: fail, btn: btn, field: field, val: val, sheet: sheet, closeSheet: closeSheet, sum: function (n) { return sum(n); }, time: function (d) { return time(d); }, home: function () { return S.home; }, prof: function () { return prof(); },
    owner: function () { return S.owner; }, put: function (f) { return dlv.put(f); }, reload: async function (cl) { await loadHome(); if (cl && S.issue && S.issue.client.id === cl.id) S.issue.client = cl; payView(); sideView(); if (S.tab === "scan") stageView(); else if (S.tab === "clients") go("clients"); } });

  var TABS = [["scan", "barcode"], ["shelf", "rack"], ["parcels", "package"], ["trips", "truck"], ["clients", "users"]];
  var MODES = [["cn", "factory"], ["send", "truck"], ["arrive", "store"], ["issue", "check"]];
  var ST = ["expected", "cn", "transit", "arrived", "issued"];
  var setup = U.cargoSetup({ btn: btn, sheet: sheet, closeSheet: closeSheet, coarse: coarse, go: go, camera: toggleCamera });
  var hub = U.cargoHub({ call: function (n, a) { return call(n, a); }, fail: fail, btn: btn, field: field, val: val, sheet: sheet, closeSheet: closeSheet, form: form, coarse: coarse, go: go, head: function () { nav(); head(); },
    settings: function () { settings(); }, owner: function () { return S.owner; }, code: function () { return prof().code; }, address: function () { return prof().cn_address; } });
  var money = U.cargoMoney({ call: function (n, a) { return call(n, a); }, fail: fail, btn: btn, field: field, val: val, sheet: sheet, closeSheet: closeSheet, go: go, sum: function (n) { return sum(n); }, time: function (d) { return time(d); },
    owner: function () { return S.owner; }, cur: function () { return prof().currency; }, name: function () { return S.home.name; } });   // касса и отчёт — js/cargomoney.js
  var dlv = U.cargoDelivery({ call: function (n, a) { return call(n, a); }, fail: fail, btn: btn, closeSheet: closeSheet, go: go, sum: function (n) { return sum(n); }, time: function (d) { return time(d); }, owner: function () { return S.owner; }, ws: function () { return S.ws; },
    on: function () { return !!prof().delivery; }, home: function () { return S.home; }, refresh: function () { refreshSoon(); }, parcel: function (id) { parcelSheet(id); } });   // доставка и фото — js/cargodelivery.js
  function tabs() { return hub.on() ? [["hub", "factory"]].concat(TABS) : TABS; }
  var S = null;   // состояние открытого кабинета

  function fresh(me) {
    return { ws: me.ws, owner: !!me.owner, home: null, tab: "scan", mode: get("cg_mode", "arrive"), point: get("cg_point_" + me.ws, ""), trip: get("cg_trip_" + me.ws, ""),
      belt: [], cur: null, issue: null, trips: [], seq: Promise.resolve(), n: 0, shelf: null,
      p: { q: "", status: "", flag: "", rows: [], total: 0 }, cl: { q: "", filter: "", rows: [], total: 0 } };
  }
  function get(k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } }
  function put(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }

  // ---------- связь с базой ----------
  var KNOWN = /no_hub|hub_has|hub_self|hub_busy|prefix_taken|different_clients|no_client|not_ready|duplicate|bad_phone|bad_name|bad_code|point_busy|last_point|trip_busy|too_late|nothing|already_issued|bad_payment|cash_changed|cash_empty|cash_closed|pin_need|pin_bad|bad_dims|photo_max|bad_photo|bad_link|pay_done|delivery_changed|too_many|bad_weight|bad_point/;
  async function call(name, args) {
    var res;
    try { res = await c.db().rpc(name, Object.assign({ p_ws: S.ws }, args || {})); }
    catch (e) { res = { error: e }; }
    if (res.error) throw res.error;
    return res.data;
  }
  function fail(err) {
    var m = KNOWN.exec(String((err && err.message) || ""));
    if (m) toast(t("cg_e_" + m[0]), "error");
    else if (X.isNetErr(err)) toast(t("cg_e_net"), "error");
    else c.handleError(err);
  }
  async function loadHome() {
    S.home = await call("cargo_home");
    var pts = S.home.points;
    if (!pts.some(function (p) { return p.id === S.point; })) S.point = pts[0] ? pts[0].id : "";
  }
  async function loadTrips() { S.trips = await call("cargo_trips_list"); }

  // ---------- мелочи ----------
  function prof() { return S.home.profile; }
  function sum(n) { return c.money(n || 0) + "\u00a0" + prof().currency; }
  function phone(p) { var d = String(p || "").replace(/\D/g, ""); return d ? "+" + (d.length === 12 ? d.replace(/(...)(...)(...)(...)/, "$1 $2 $3 $4") : d.length === 11 ? d.replace(/(.)(...)(...)(..)(..)/, "$1 $2 $3 $4 $5") : d) : ""; }
  function kg(n) { return n ? c.money(n) + " " + t("kg") : ""; }
  function point(id) { return S.home.points.filter(function (p) { return p.id === (id || S.point); })[0] || {}; }
  function day(s) { return s ? c.fmtDate(new Date(s).toLocaleDateString("sv")) : ""; }
  function time(s) { return s ? day(s) + ", " + new Date(s).toLocaleTimeString(c.locale(), { hour: "2-digit", minute: "2-digit" }) : ""; }
  function daysIn(s) { return s ? Math.floor((Date.now() - new Date(s)) / 86400000) : 0; }
  function base() { return location.origin + location.pathname.replace(/index\.html$/, ""); }
  function clientUrl(cl) { return base() + "?k=" + cl.token; }
  function joinUrl() { return base() + "?cargo=" + prof().code; }
  function btn(act, label, cls, icon, data) {
    return '<button type="button" class="btn ' + (cls || "btn-ghost") + '" data-cg="' + act + '"' + (data ? ' data-id="' + esc(data) + '"' : "") + ">" + (icon ? I(icon, 18) : "") + "<span>" + esc(label) + "</span></button>";
  }
  function pill(st) { return '<span class="cg-pill s-' + st + '">' + esc(t("cg_st_" + st)) + "</span>"; }
  function empty(icon, title, text, action) {
    return '<div class="cg-empty">' + I(icon, 34) + "<b>" + esc(title) + "</b><p>" + esc(text) + "</p>" + (action || "") + "</div>";
  }

  // =====================================================
  //  КАРКАС
  // =====================================================
  // чат с поддержкой ULA — тот же, что у байера; администратор сам и есть поддержка
  function ula() { return !!c.state.me && c.state.me.role !== "admin"; }
  function shell() {
    $("#view-cargo").innerHTML =
      '<header class="cg-top"><div class="cg-brand"><span class="cg-mark" aria-hidden="true">U</span><div><b id="cg-name"></b><small>' + esc(t("cg_app")) + "</small></div></div>" +
        '<label class="cg-point">' + I("pin", 18) + '<select id="cg-point" aria-label="' + esc(t("cg_point")) + '"></select></label>' +
        '<div class="cg-top-act"><button type="button" class="icon-btn" data-cg="money" title="' + esc(t("cm_title")) + '" aria-label="' + esc(t("cm_title")) + '">' + I("wallet", 20) + "</button>" + (ula() ? '<button type="button" class="icon-btn badge-wrap" data-cg="ula" title="' + esc(t("ak_ask")) + '" aria-label="' + esc(t("ak_ask")) + '">' + I("message", 20) + '<span class="badge hidden" data-support-n></span></button>' : "") + '<button type="button" class="icon-btn" data-cg="sound" id="cg-sound"></button>' +
        '<button type="button" class="btn btn-ghost cg-set-btn" data-cg="settings">' + I("dots", 20) + "<span>" + esc(t("cg_settings")) + "</span></button></div></header>" +
      '<nav class="cg-nav" aria-label="' + esc(t("cg_app")) + '"></nav>' +
      '<main id="cg-main" class="cg-main"></main>';
    nav(); head();
  }
  function nav() {
    var l = tabs(), el = $(".cg-nav");
    if (el.children.length === l.length) return;
    el.innerHTML = l.map(function (x) { return '<button type="button" data-cg-tab="' + x[0] + '">' + I(x[1], 24) + "<span>" + esc(t("cg_tab_" + x[0])) + '</span><i class="cg-dot hidden"></i></button>'; }).join("");
    el.classList.toggle("six", l.length > 5);
  }
  function head() {
    $("#cg-name").textContent = S.home.name;
    $("#cg-point").innerHTML = S.home.points.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === S.point ? " selected" : "") + ">" + esc(p.name) + "</option>"; }).join("");
    var on = X.on("cg_voice");
    $("#cg-sound").innerHTML = I(on ? "volume" : "mute", 20);
    $("#cg-sound").title = t(on ? "cg_voice_off" : "cg_voice_on");
    $("#cg-sound").setAttribute("aria-label", $("#cg-sound").title);
    $$("[data-cg-tab]").forEach(function (b) {
      var id = b.getAttribute("data-cg-tab"), on = id === S.tab;
      b.classList.toggle("active", on);
      if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
      b.querySelector(".cg-dot").classList.toggle("hidden", !((id === "clients" && S.home.tell > 0) || (id === "hub" && hub.asks())));
    });
    U.motion.glide($(".cg-nav"));
  }
  function go(tab) {
    if (tab === "hub" && !hub.on()) tab = "scan";
    if (tab !== S.tab) X.stopCamera();
    var way = tab === S.tab ? "" : " from-" + U.motion.way($(".cg-nav"), S.tab, tab);
    S.tab = tab;
    head();
    var m = $("#cg-main");
    m.className = "cg-main cg-in t-" + tab + way;
    ({ hub: hub.view, scan: scanView, shelf: shelfView, parcels: parcelsView, trips: tripsView, clients: clientsView, money: money.view, delivery: dlv.view })[tab]();
    window.scrollTo(0, 0);
  }
  // «Я иду» от клиента: кто идёт в этот пункт и из какой ячейки достать
  function comers() {
    return (S.home.coming || []).map(function (x) {
      return Object.assign({}, x, { shelf: (x.cells || []).filter(function (q) { return q.point === S.point; }).map(function (q) { return q.shelf; }).filter(Boolean), here: (x.cells || []).some(function (q) { return q.point === S.point; }) });
    }).filter(function (x) { return x.here; });
  }
  function comingView() {
    var el = $("#cg-coming"), l = comers(), bn = $("#cg-dl");
    if (!el) return;
    bn.innerHTML = dlv.banner();
    el.classList.toggle("hidden", !l.length);
    el.innerHTML = l.length ? "<h2>" + esc(t("cg_co_t")) + '</h2><div class="cg-co-l">' + l.map(function (x) {
      var m = Math.round((new Date(x.at) - Date.now()) / 60000);
      return '<button type="button" class="cg-co' + (m <= 1 ? " now" : "") + '" data-cg="issue" data-id="' + esc(x.id) + '"><b>' + (x.shelf.join(", ") || "—") + "</b><span>" + esc(x.name) + "<small>" + esc(m <= 1 ? t("cg_co_now") : t("cg_co_in", { n: m })) + "</small></span></button>";
    }).join("") + "</div>" : "";
  }
  // раз в 40 секунд смотрим, не идёт ли кто-то новый; о новом говорим голосом
  async function watchComing() {
    if (!S || !S.home || document.visibilityState !== "visible" || navigator.onLine === false) return;
    var my = S, had = {};
    comers().forEach(function (x) { had[x.id] = x.at; });
    var asked = (S.home.deliveries || {})["new"] || 0;
    try { await loadHome(); } catch (e) { return; }
    if (my !== S) return;
    head();
    if (((S.home.deliveries || {})["new"] || 0) > asked) { X.beep("ok"); X.say(t("cdv_say")); }
    comers().forEach(function (x) { if (had[x.id] !== x.at) { X.beep("ok"); X.say(t("cg_co_say", { name: x.name, n: x.shelf.join(", ") })); } });
    if (S.tab === "scan") { routeView(); sideView(); comingView(); }
  }
  // тихое обновление цифр после действий
  var homeTimer = null;
  function refreshSoon() {
    clearTimeout(homeTimer);
    homeTimer = setTimeout(async function () {
      try { await loadHome(); head(); if (S.tab === "scan") { routeView(); sideView(); comingView(); payView(); } } catch (e) { /* цифры обновятся в следующий раз */ }
    }, 900);
  }

  // =====================================================
  //  СКАНЕР
  // =====================================================
  // поле «пика» с камерой: одно и то же у сканера и у склада
  function form(ph) {
    return '<form class="cg-form" id="cg-form" autocomplete="off"><span class="cg-form-ic">' + I("barcode", 24) + '</span><input id="cg-code" data-scan type="text" inputmode="text" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="200" enterkeyhint="go" aria-label="' + esc(ph) + '" placeholder="' + esc(ph) + '">' +
        '<button type="button" class="cg-cam-btn" data-cg="camera">' + I("camera", 22) + "<span>" + esc(t("cg_camera")) + "</span></button></form>" +
        '<div class="cg-cam hidden" id="cg-cam"><video id="cg-video" muted playsinline></video><i class="cg-laser" aria-hidden="true"></i><button type="button" class="btn" data-cg="camera">' + esc(t("cg_camera_off")) + "</button></div>";
  }
  function scanView() {
    $("#cg-main").innerHTML = '<h1 class="sr-only">' + esc(t("cg_tab_scan")) + '</h1><div class="cg-route" id="cg-route" role="group" aria-label="' + esc(t("cg_modes")) + '"></div><div class="cg-bans"><div id="cg-pays" aria-live="polite"></div><div id="cg-dl" aria-live="polite"></div></div><section id="cg-coming" class="cg-coming hidden" aria-live="polite"></section>' +
      '<div class="cg-desk"><section class="cg-machine" id="cg-machine">' +
        form(t("cg_code_ph")) + '<div class="cg-scale-w" aria-live="off"></div><div id="cg-found" class="cg-found" aria-live="polite"></div><div id="cg-tripline"></div>' +
        '<div class="cg-slot" aria-hidden="true"></div><div class="cg-stage" id="cg-stage" aria-live="polite"></div><div id="cg-3d" class="cg-3d"></div>' +
      '</section><aside class="cg-side" id="cg-side"></aside></div><section class="cg-belt" id="cg-belt" aria-label="' + esc(t("cg_belt")) + '"></section>';
    routeView(); tripLine(); stageView(); beltView(); sideView(); comingView(); finder(); payView(); scaleView();
    if (!coarse()) $("#cg-code").focus();
  }
  // 3D-стеллаж под этикеткой: куда положить и откуда снять (js/scene3dwork.js). Занятые ячейки берём не чаще раза в 20 секунд
  var rackAt = 0, rackWait = null;
  function boxesOf(d) {
    var o = {}; d.used.forEach(function (u) { var a = daysIn(u.since); o[u.shelf] = { n: u.n, cls: a >= d.free_days ? "old" : a >= Math.ceil(d.free_days / 2) ? "mid" : "ok" }; }); return o;
  }
  function rackView() {
    var el = $("#cg-3d"), m = $("#cg-machine"), need = {}, done = {}, p = !S.issue && S.cur && S.cur.parcel, d = S.shelf && S.shelfPoint === S.point ? S.shelf : null, on = false, fly = null;
    if (!el || S.tab !== "scan") return;
    if (/^(arrive|issue)$/.test(S.mode) && U.gl3.ok()) {
      if (S.issue) S.issue.list.forEach(function (q) { if (q.shelf && (!q.point_id || q.point_id === S.point)) (S.issue.got[q.id] ? done : need)[q.shelf] = 1; });
      else if (p && p.status === "arrived" && p.shelf && (!p.point_id || p.point_id === S.point)) {
        need[p.shelf] = 1;
        if (S.cur.result === "ok") { fly = { n: p.shelf, key: p.id + ":" + p.shelf }; if (fly.key !== S.flew) { S.flew = fly.key; rackAt = 0; } }   // посылка легла в ячейку: полёт и свежий счёт на полке
      }
      on = U.scene3d.mount("rack", el, { cells: point().cells || 40, row: point().row_len || 10, name: point().name, boxes: d ? boxesOf(d) : {}, need: need, done: done, fly: fly, label: t("cg_tab_shelf") + (Object.keys(need).length ? ": " + Object.keys(need).join(", ") : ""), pick: cellSheet }, function () { el.textContent = ""; m.classList.remove("has-3d"); });
      if (on && (!d || Date.now() - rackAt > 20000)) rackLoad();
    }
    if (!on) el.textContent = "";
    m.classList.toggle("has-3d", !!on);
  }
  function rackLoad() {
    clearTimeout(rackWait); rackAt = Date.now();
    rackWait = setTimeout(async function () {
      var my = S, pt = S.point;
      try { var d = await call("cargo_shelves", { p_point: pt }); if (my !== S || pt !== S.point) return; S.shelf = d; S.shelfPoint = pt; rackView(); } catch (e) { /* нет сети: стеллаж останется прежним */ }
    }, 500);
  }
  function payView() { var el = $("#cg-pays"); if (el) el.innerHTML = pay.banner(); }
  // весы подключены: живой вес рядом со сканером; нажать — записать вес в посылку на бирке
  function scaleView() {
    var el = $(".cg-scale-w"), s = U.scale.state();
    if (!el) return;
    if (!U.scale.on()) { if (el.innerHTML) el.innerHTML = ""; return; }
    if (!el.firstChild) el.innerHTML = '<button type="button" class="cg-scale" data-cg="scale-take">' + I("scale", 22) + "<b></b><span></span></button>";
    el.firstChild.classList.toggle("ok", s.stable);
    el.querySelector("b").textContent = s.kg == null ? "…" : (Math.round(s.kg * 1000) / 1000).toFixed(2) + " " + t("kg");
    el.querySelector("span").textContent = t(s.kg == null ? "csc_wait" : s.stable ? "csc_ok" : "csc_move");
  }
  // вес → посылка на бирке. force — нажали сами или весы «напечатали»: можно заменить старый вес
  function weigh(w, force) {
    if (!S || $("#modal-cargo").classList.contains("open")) return false;
    if (S.tab === "hub") return hub.weigh(w, force);
    var p = S.tab === "scan" && !S.issue && S.cur && S.cur.parcel;
    if (!p || !p.id || p.status === "issued" || S.cur.kind === "bad" || (p.weight != null && !force)) return false;
    var i = $("#cg-weight"); if (i) i.value = String(w);
    p.weight = null; saveWeight(String(w)); X.beep("ok");
    return true;
  }
  function coarse() { return window.matchMedia && matchMedia("(pointer: coarse)").matches; }

  function routeView() {
    var n = S.home.counts, num = { cn: n.cn || 0, send: n.transit || 0, arrive: n.arrived || 0, issue: S.home.today.issued || 0 };
    $("#cg-route").innerHTML = MODES.map(function (m, i) {
      var on = m[0] === S.mode;
      return (i ? '<i class="cg-rail' + (MODES.findIndex(function (q) { return q[0] === S.mode; }) >= i ? " on" : "") + '" aria-hidden="true"></i>' : "") +
        '<button type="button" class="cg-stop' + (on ? " active" : "") + '" aria-pressed="' + on + '" data-cg-mode="' + m[0] + '"><span class="cg-stop-ic">' + I(m[1], 24) + "</span><b>" + esc(t("cg_m_" + m[0])) + "</b><small>" + esc(t("cg_mn_" + m[0], { n: num[m[0]] })) + "</small></button>";
    }).join("");
  }

  function openTrips() { return S.trips.filter(function (x) { return x.status === "open"; }); }
  function tripLine() {
    var el = $("#cg-tripline");
    if (!el) return;
    if (S.mode !== "cn" && S.mode !== "send") { el.innerHTML = ""; return; }
    var list = openTrips();
    if (!list.some(function (x) { return x.id === S.trip; })) S.trip = "";
    el.innerHTML = '<div class="cg-tripline"><label>' + I("truck", 18) + "<span>" + esc(t("cg_to_trip")) + '</span><select id="cg-trip"><option value="">' + esc(t("cg_no_trip")) + "</option>" + list.map(function (x) {
      return '<option value="' + esc(x.id) + '"' + (x.id === S.trip ? " selected" : "") + ">" + esc(x.name) + " (" + x.n + ")</option>";
    }).join("") + "</select></label>" + btn("trip-new", t("cg_trip_new"), "btn-ghost btn-sm", "plus") + "</div>";
  }

  // этикетка — ответ на «пик»
  function stageView() { stageBody(); rackView(); }
  function stageBody() {
    var el = $("#cg-stage"), r = S.cur;
    if (!el) return;
    if (S.mode === "issue" && S.issue) { el.className = "cg-stage"; el.innerHTML = issueHtml(); issueSum(); return; }
    if (!r) {
      el.className = "cg-stage is-idle";
      el.innerHTML = '<div class="cg-idle"><b>' + esc(t("cg_idle_" + S.mode)) + "</b><p>" + esc(t("cg_idle_hint")) + "</p>" + setup.hint() + "</div>" + startSteps();
      return;
    }
    var p = r.parcel || {}, cl = r.client, cell = p.status === "arrived" ? p.shelf || p.place : null;
    el.className = "cg-stage is-" + r.kind;
    var left = cell ? '<div class="cg-cell"><small>' + esc(t(p.shelf ? "cg_cell" : "cg_spot")) + "</small><b" + (p.shelf ? "" : ' class="many"') + ">" + esc(cell) + "</b></div>"
      : '<div class="cg-cell cg-cell-ic">' + I(r.kind === "bad" ? "x" : r.kind === "warn" ? "alert" : r.kind === "wait" ? "clock" : "check", 64) + "</div>";
    var who = cl ? '<button type="button" class="cg-who" data-cg="client" data-id="' + esc(cl.id) + '">' + esc(cl.name) + "</button>" +
        '<p class="cg-sub">' + esc(cl.code) + (cl.buyer ? ", " + esc(t("cg_buyer", { n: cl.buyer })) : "") + (p.title ? ". " + esc(p.title) : "") + "</p>"
      : r.track || p.track ? '<p class="cg-sub">' + esc(r.kind === "wait" ? t("cg_r_wait_h") : r.result === "unknown" ? t("cg_r_unknown_h") : t("cg_owner_no_h")) + "</p>" : "";
    var bar = (p.track || r.track) ? '<div class="cg-code-bar">' + U.barcode.svg(p.track || r.track, { height: 40 }) + "<span>" + esc(p.track || r.track) + "</span></div>" : "";
    var weigh = p.id && p.status !== "issued" && r.kind !== "bad"
      ? '<label class="cg-weigh">' + I("scale", 20) + '<input id="cg-weight" data-scan type="text" inputmode="decimal" autocomplete="off" maxlength="60" value="' + (p.weight != null ? esc(String(p.weight)) : "") + '" placeholder="0.0" aria-label="' + esc(t("cg_weight")) + '"><span>' + esc(t("kg")) + '</span><b id="cg-due">' + (p.due > 0 ? esc(sum(p.due)) : "") + "</b></label>" : "";
    var acts = p.id ? '<div class="cg-acts">' +
      (!cl && p.status !== "issued" ? btn("owner", t("cg_owner_set"), "btn-ghost", "users", p.id) : "") +
      (r.result === "ok" && r.prev !== undefined ? btn("undo", t("cg_undo"), "btn-ghost", "back", p.id) : "") +
      (p.status === "arrived" && cl ? btn("place", t("cg_place"), "btn-ghost", "box", p.id) : "") + (!cl && p.status !== "issued" ? stickBtn(p) : p.status !== "issued" ? dlv.snap(p) : "") + btn("parcel", t("cg_more"), "btn-ghost", "", p.id) + "</div>" : "";
    var trip = r.trip ? '<div class="cg-prog"><span>' + esc(t("cg_trip_left", { t: r.trip.name, a: r.trip.done, b: r.trip.total })) + '</span><i><u style="width:' + Math.round(r.trip.done / r.trip.total * 100) + '%"></u></i></div>' : "";
    el.innerHTML = '<article class="cg-label"' + (r.seen ? "" : ' data-new="1"') + ">" + left + '<div class="cg-label-b"><p class="cg-verdict">' + esc(verdict(r)) + "</p>" + who + bar + weigh + trip + dlv.photos(p) + acts + "</div></article>";
    r.seen = true;
  }
  function verdict(r) {
    if (r.result === "ok") return r.client || S.mode === "issue" ? t("cg_v_" + S.mode) : t("cg_v_owner");
    return t("cg_v_" + r.result);
  }
  // первые шаги: пока карго не настроено и ничего не отсканировано
  function startSteps() {
    var h = S.home, total = ST.reduce(function (a, s) { return a + (h.counts[s] || 0); }, 0);
    if (total > 5 || !S.owner) return "";
    var steps = [[+prof().tariff > 0, "cg_s_tariff", "settings"], [!!prof().cn_address || hub.linked(), "cg_s_cn", "settings"], [get("cg_printed", "") === "1", "cg_s_cells", "print-cells"], [get("cg_shared", "") === "1", "cg_s_share", "share"]];
    if (steps.every(function (s) { return s[0]; })) return "";
    return '<ul class="cg-steps">' + steps.map(function (s) {
      return '<li><button type="button" data-cg="' + s[2] + '" class="' + (s[0] ? "done" : "") + '"><i>' + (s[0] ? I("check", 16) : "") + "</i>" + esc(t(s[1])) + "</button></li>";
    }).join("") + "</ul>";
  }

  function beltView() {
    var el = $("#cg-belt");
    if (!el) return;
    if (!S.belt.length) { el.innerHTML = ""; el.classList.add("hidden"); return; }
    el.classList.remove("hidden");
    el.innerHTML = '<div class="cg-belt-in">' + S.belt.map(function (b) {
      return '<button type="button" class="cg-box k-' + b.kind + (b.fresh ? " new" : "") + '" data-cg="belt" data-id="' + b.n + '"><b>' + (b.cell || (b.kind === "bad" ? "!" : b.kind === "warn" ? "?" : b.kind === "wait" ? "…" : "✓")) + "</b><span>" + esc(b.name || "") + "</span><small>" + esc(String(b.track || "").slice(-6)) + "</small></button>";
    }).join("") + "</div>";
    S.belt.forEach(function (b) { b.fresh = false; });
  }

  function sideView() {
    var el = $("#cg-side"), h = S.home, q = X.queue(S.ws).length;
    if (!el) return;
    var max = Math.max.apply(null, h.today.week.map(function (d) { return d.n; }).concat([1]));
    var need = [["unknown", "cg_n_unknown", h.unknown, "alert"], ["lost", "cg_n_lost", h.lost, "search"], ["tell", "cg_n_tell", h.tell, "send"], ["remind", "cg_n_remind", h.remind, "bell"], ["stale", "cg_n_stale", h.stale, "clock"]].filter(function (x) { return x[2] > 0; });
    el.innerHTML = (q ? '<button type="button" class="cg-need net" data-cg="flush">' + I("clock", 20) + "<span>" + esc(t("cg_queue", { n: q })) + "</span></button>" : "") +
      need.map(function (x) { return '<button type="button" class="cg-need n-' + x[0] + '" data-cg="need" data-id="' + x[0] + '">' + I(x[3], 20) + "<span>" + esc(t(x[1])) + "</span><b>" + x[2] + "</b></button>"; }).join("") +
      '<div class="cg-day"><h2>' + esc(t("cg_today")) + '</h2><div class="cg-day-n"><p><b>' + h.today.arrived + "</b>" + esc(t("cg_t_arrived")) + "</p><p><b>" + h.today.issued + "</b>" + esc(t("cg_t_issued")) + "</p></div>" +
        '<div class="cg-week" role="img" aria-label="' + esc(t("cg_week")) + '">' + h.today.week.map(function (d, i) {
          return '<i class="' + (i === 6 ? "now" : "") + '"><u style="height:' + Math.max(4, Math.round(d.n / max * 100)) + '%"></u><small>' + esc(new Date(d.d + "T12:00").toLocaleDateString(c.locale(), { weekday: "short" })) + "</small></i>";
        }).join("") + "</div>" +
        '<button type="button" class="cg-cash cg-debt" data-cg="money"><span>' + esc(t("cg_cash")) + "</span><b>" + esc(sum(h.today.cash)) + "</b></button>" + (prof().delivery ? '<button type="button" class="cg-cash cg-debt" data-cg="delivery"><span>' + esc(t("cdv_title")) + "</span><b>" + (((h.deliveries || {})["new"] || 0) + ((h.deliveries || {}).out || 0)) + "</b></button>" : "") + (h.debt > 0 ? '<button type="button" class="cg-cash cg-debt" data-cg="need" data-id="debt"><span>' + esc(t("cg_debts")) + "</span><b>" + esc(sum(h.debt)) + "</b></button>" : "") + "</div>";
  }

  // ---------- «пик» ----------
  function onCode(code) {
    code = String(code || "").trim();
    if (!code || !S || setup.take(code)) return;   // открыто «Подключить сканер» — это проверка
    if ($("#modal-cargo").classList.contains("open")) c.closeModal("modal-cargo");
    var typed = U.scale.typed(code);   // весы-клавиатура прислали вес, а не код
    if (typed != null) { if (!weigh(typed, true)) toast(t("csc_first"), "error"); return; }
    var cell = /^CELL-(\d{1,3})$/i.exec(code);
    if (cell) return onCell(+cell[1]);
    if (S.tab === "hub") return hub.scan(code);
    if (S.tab !== "scan") return findCode(code);   // в любом разделе «пик» просто открывает посылку или клиента
    // посылка из открытой выдачи: отмечаем «снята с полки», сервер не нужен
    if (S.mode === "issue" && S.issue) {
      var tr = code.toUpperCase().replace(/[^A-Z0-9-]/g, ""), hit = S.issue.list.filter(function (p) { return p.track === tr; })[0];
      if (hit) return gotOne(hit);
    }
    var job = { n: ++S.n, mode: S.mode, code: code, point: S.point || null, trip: (S.mode === "cn" || S.mode === "send") && S.trip ? S.trip : null };
    S.belt.unshift({ n: job.n, kind: "wait", track: code, fresh: true });
    S.belt = S.belt.slice(0, 40);
    beltView();
    S.seq = S.seq.then(function () { return run(job); });   // по одному и по порядку, но поле сразу свободно для следующего
  }

  async function run(job) {
    var item = S.belt.filter(function (b) { return b.n === job.n; })[0] || {}, r;
    try {
      if (X.queue(S.ws).length && job.mode !== "issue" && navigator.onLine === false) throw new Error("failed to fetch");
      r = await call("cargo_scan", { p_mode: job.mode, p_code: job.code, p_point: job.point, p_trip: job.trip });
    } catch (err) {
      if (X.isNetErr(err) && job.mode !== "issue") {   // интернета нет: код ждёт на устройстве и уйдёт сам
        X.saveQueue(S.ws, X.queue(S.ws).concat([{ mode: job.mode, code: job.code, point: job.point, trip: job.trip }]));
        r = { result: "wait", track: job.code };
        sideView();
      } else { fail(err); r = { result: "error", track: job.code }; }
    }
    r.kind = { ok: "ok", client: "ok", again: "warn", wait: "wait" }[r.result] || "bad";
    if (r.result === "ok" && !r.client && job.mode !== "issue") r.kind = "warn";
    X.beep(r.kind === "wait" ? "ok" : r.kind);
    if (r.result === "client" || (r.result === "ok" && job.mode === "issue" && r.client)) {
      item.kind = "ok"; item.name = r.client.name; item.id = r.parcel && r.parcel.id;
      var own = S.cur && S.cur.parcel;
      if (job.mode !== "issue" && own && !S.cur.client && own.status !== "issued") {   // сначала коробка, потом код клиента на ней: хозяин найден
        try {
          S.cur = { result: "ok", kind: "ok", prev: S.cur.prev, client: r.client, parcel: await call("cargo_parcel_save", { p_id: own.id, p_data: { client_id: r.client.id } }) };
          S.belt = S.belt.filter(function (b) { return b.n !== job.n; });
          S.belt.forEach(function (b) { if (b.id === own.id) { b.kind = "ok"; b.name = r.client.name; b.cell = S.cur.parcel.status === "arrived" ? S.cur.parcel.shelf : ""; } });
          X.say(S.cur.parcel.shelf ? t("cg_say_cell", { n: S.cur.parcel.shelf }) : r.client.name);
        } catch (e) { fail(e); }
        stageView(); beltView(); refreshSoon();
        return;
      }
      if (job.mode !== "issue") { S.cur = null; beltView(); return clientSheet(r.client.id); }
      beltView();
      return openIssue(r.client.id, r.parcel);
    }
    if (job.mode === "issue" && !r.parcel && (r.result === "unknown" || r.result === "bad")) {   // не трек-номер: ищем по телефону, коду, концу трека
      S.belt = S.belt.filter(function (b) { return b.n !== job.n; }); S.cur = null;
      stageView(); beltView();
      return find(job.code, true);
    }
    var p = r.parcel || {};
    item.kind = r.kind; item.track = p.track || job.code; item.id = p.id; item.name = r.client ? r.client.name : ""; item.cell = p.status === "arrived" ? p.shelf : "";
    S.cur = r;
    if (r.result === "ok" || r.result === "again") {
      if (p.status === "arrived" && p.shelf) X.say(t("cg_say_cell", { n: p.shelf }));
      else if (p.status === "arrived" && p.place) X.say(p.place);
      else if (!r.client) X.say(t("cg_say_owner"));
    } else if (r.result !== "wait") X.say(verdict(r));
    if (S.tab === "scan") {
      stageView(); beltView();
      var w = $("#cg-weight");
      // вес ещё не вписан — курсор уже там; следующий «пик» всё равно распознается
      if (w && !coarse() && !w.value && (job.mode === "arrive" || job.mode === "cn")) w.focus(); else if (!coarse() && $("#cg-code")) $("#cg-code").focus();
    }
    if (p.id && p.weight == null) U.scale.take();   // коробка уже стояла на весах
    refreshSoon();
  }

  async function findCode(code) {
    try {
      var r = await call("cargo_scan", { p_mode: "find", p_code: code });
      X.beep(r.parcel || r.client ? "ok" : "bad");
      if (r.parcel) return parcelSheet(r.parcel.id);
      if (r.client) return clientSheet(r.client.id);
      toast(t("cg_v_unknown"), "error");
    } catch (e) { fail(e); }
  }
  // отсканирована наклейка на ячейке: положить туда последнюю посылку или показать, что в ячейке
  async function onCell(n) {
    if (S.tab === "scan" && S.mode === "issue" && S.issue) {   // выдача: та ли это ячейка
      var need = cellsOf(S.issue.list.filter(function (p) { return !S.issue.got[p.id]; })), ok = need.indexOf(n) >= 0;
      X.beep(ok ? "ok" : "bad"); X.say(t(ok ? "cg_cell_yes" : "cg_cell_not")); toast(t(ok ? "cg_cell_yes" : "cg_cell_not"), ok ? "ok" : "error");
      return;
    }
    var p = S.tab === "scan" && S.cur && S.cur.parcel;
    if (!p || p.status !== "arrived") { X.beep("ok"); return cellSheet(n); }
    try {
      S.cur.parcel = await call("cargo_parcel_save", { p_id: p.id, p_data: { shelf: n } });
      S.belt.forEach(function (b) { if (b.id === p.id) b.cell = n; });
      X.beep("ok"); X.say(t("cg_say_cell", { n: n })); stageView(); beltView();
    } catch (e) { X.beep("bad"); fail(e); }
  }

  var flushing = false;
  async function flush() {
    if (!S || flushing) return;
    var list = X.queue(S.ws);
    if (!list.length) return;
    flushing = true;
    var done = 0;
    try {
      while (list.length) {
        var j = list[0];
        try { await call("cargo_scan", { p_mode: j.mode, p_code: j.code, p_point: j.point, p_trip: j.trip }); }
        catch (e) { if (X.isNetErr(e)) break; }   // отказ базы (например, пункт закрыт) не должен держать остальные
        list = X.queue(S.ws).slice(1);
        X.saveQueue(S.ws, list);
        done++;
      }
    } finally { flushing = false; }
    if (done) { toast(t("cg_queue_sent", { n: done }), "ok"); refreshSoon(); }
  }

  async function saveWeight(v) {
    var p = S.cur && S.cur.parcel, w = c.parseNum(v);
    if (!p || !p.id) return;
    if (v.trim() && !(w >= 0 && w <= 5000)) { toast(t("cg_e_bad_weight"), "error"); return; }
    if (String(p.weight == null ? "" : p.weight) === (v.trim() ? String(w) : "")) return;
    try {
      var np = await call("cargo_parcel_save", { p_id: p.id, p_data: { weight: v.trim() ? w : "" } });
      if (S.cur && S.cur.parcel && S.cur.parcel.id === np.id) { S.cur.parcel = np; if ($("#cg-due")) $("#cg-due").textContent = np.due > 0 ? sum(np.due) : ""; }
      toast(t("cg_saved"), "ok");
    } catch (e) { fail(e); }
  }

  async function toggleCamera() {
    var box = $("#cg-cam");
    if (X.cameraOn()) { X.stopCamera(); box.classList.add("hidden"); $("#cg-machine").classList.remove("cam"); return; }
    box.classList.remove("hidden");
    $("#cg-machine").classList.add("cam");
    try { await X.startCamera($("#cg-video"), onCode); }
    catch (e) { box.classList.add("hidden"); $("#cg-machine").classList.remove("cam"); toast(t(e.message === "denied" ? "cg_cam_denied" : "cg_cam_none"), "error"); }
  }

  // ---------- выдача ----------
  async function openIssue(clientId, parcel) {
    try {
      var d = await call("cargo_client_get", { p_id: clientId });
      var list = d.parcels.filter(function (p) { return p.status === "arrived"; });
      var iss = { client: d, list: list, sel: {}, got: {}, method: "cash", paid: "" };
      list.forEach(function (p) { iss.sel[p.id] = true; });
      if (parcel) iss.got[parcel.id] = true;
      S.issue = iss; S.mode = "issue"; put("cg_mode", "issue");
      if (S.tab !== "scan") go("scan"); else { routeView(); tripLine(); stageView(); finder(); }
      var cells = cellsOf(list);
      if (cells.length) X.say(t("cg_say_cell", { n: cells.join(", ") }));
      if (matchMedia("(max-width: 767px)").matches) $("#cg-stage").scrollIntoView({ block: "start", behavior: "smooth" });
    } catch (e) { fail(e); }
  }
  function cellsOf(list) { return list.map(function (p) { return p.shelf || p.place; }).filter(function (x, i, a) { return x && a.indexOf(x) === i; }); }
  // где стоит: ряд стеллажа и нужная ячейка горит; снятая с полки гаснет
  function rackMap(q, left) {
    var pt = point(), rl = pt.row_len || 10, need = {}, had = {}, top = pt.cells || 40;
    q.list.forEach(function (p) { if (p.shelf && (!p.point_id || p.point_id === S.point)) { had[p.shelf] = 1; top = Math.max(top, p.shelf); } });
    left.forEach(function (p) { if (p.shelf) need[p.shelf] = 1; });
    var keys = Object.keys(had).map(Number), rows = {};
    if (!keys.length) return "";
    keys.forEach(function (n) { rows[Math.ceil(n / rl)] = 1; });
    var all = Math.ceil(top / rl), html = "";
    for (var r = 1; r <= all; r++) {
      if (!rows[r] && all > 6) continue;
      html += '<div class="cg-map-r' + (rows[r] ? " on" : "") + '"><small>' + r + "</small>";
      for (var i = (r - 1) * rl + 1; i <= Math.min(top, r * rl); i++) html += '<i class="' + (need[i] ? "need" : had[i] ? "done" : "") + '">' + (had[i] ? i : "") + "</i>";
      html += "</div>";
    }
    return '<div class="cg-map" role="img" aria-label="' + esc(keys.map(function (n) { return t("cg_where", { r: Math.ceil(n / rl), n: (n - 1) % rl + 1 }); }).join("; ")) + '">' + html + "</div>" +
      '<p class="cg-where">' + keys.map(function (n) { return "<span" + (need[n] ? "" : ' class="done"') + "><b>" + n + "</b>" + esc(t("cg_where", { r: Math.ceil(n / rl), n: (n - 1) % rl + 1 })) + "</span>"; }).join("") + "</p>";
  }
  function gotOne(p) {
    var q = S.issue;
    q.got[p.id] = q.sel[p.id] = true;
    X.beep("ok"); stageView();
    var left = q.list.filter(function (x) { return !q.got[x.id]; });
    X.say(left.length ? t("cg_say_cell", { n: cellsOf(left)[0] || "" }) : t("cg_got_all"));
  }

  // ---------- найти клиента за секунду: имя, код, конец телефона или трек-номера ----------
  var findN = 0;
  function finder() {
    var el = $("#cg-code"), on = S.mode === "issue";
    if (!el || !$("#cg-found")) return;
    el.toggleAttribute("data-free", on);   // на выдаче набирают имя русскими буквами
    el.placeholder = t(on ? "cg_find_ph" : "cg_code_ph");
    el.setAttribute("aria-label", el.placeholder);
    findN++; $("#cg-found").innerHTML = "";
  }
  async function find(q, enter) {
    var my = ++findN, box = $("#cg-found");
    if (!box) return;
    if (q.length < 2) { box.innerHTML = ""; return; }
    try {
      var l = await call("cargo_find", { p_q: q, p_point: S.point || null });
      if (my !== findN || !(box = $("#cg-found")) || S.mode !== "issue") return;
      if (enter && l.length === 1) return openFound(l[0].id);
      box.innerHTML = l.length ? l.map(function (x) {
        var at = (x.shelves || []).concat(x.places || []);
        return '<button type="button" data-cg="found" data-id="' + esc(x.id) + '"><b' + (at.length > 1 || (x.places || []).length ? ' class="many"' : "") + ">" + (esc(at.join(", ")) || "—") + "</b><span>" + esc(x.name) + "<small>" + esc([x.code, phone(x.phone)].filter(Boolean).join(", ")) + "</small></span><em>" + esc(x.n ? t("cg_n_parcels", { n: x.n }) : t("cg_elsewhere")) + "</em></button>";
      }).join("") : '<p>' + esc(t("cg_find_none")) + "</p>";
      if (enter) X.beep(l.length ? "ok" : "bad");
    } catch (e) { if (enter) fail(e); }
  }
  function openFound(id) { $("#cg-code").value = ""; openIssue(id); }

  // ---------- крупная коробка: место вне стеллажа ----------
  function placeSheet(id) {
    sheet(t("cg_place"), '<p class="cg-hint">' + esc(t("cg_place_h")) + '</p><div class="cg-places">' + ["door", "floor", "desk", "back"].map(function (k) { return btn("place-set", t("cg_pl_" + k), "btn-ghost", "", id + "|" + t("cg_pl_" + k)); }).join("") + "</div>" + field("cg-place", t("cg_place_own"), "", 'maxlength="40"'), btn("place-own", t("cg_save"), "btn-primary", "", id));
  }
  async function setPlace(id, v) {
    if (!v) return;
    try {
      var p = await call("cargo_place", { p_id: id, p_place: v });
      if (S.cur && S.cur.parcel && S.cur.parcel.id === id) S.cur.parcel = p;
      S.belt.forEach(function (b) { if (b.id === id) b.cell = "↓"; });
      closeSheet(); toast(t("cg_saved"), "ok");
      if (S.tab === "scan") { stageView(); beltView(); } else go(S.tab);
    } catch (e) { fail(e); }
  }
  function issuePicked() { return S.issue.list.filter(function (p) { return S.issue.sel[p.id]; }); }
  function issueHtml() {
    var q = S.issue, cl = q.client, left = q.list.filter(function (p) { return !q.got[p.id]; }), got = q.list.length - left.length, cells = cellsOf(left);
    if (!q.list.length) return '<article class="cg-label"><div class="cg-cell cg-cell-ic">' + I("box", 64) + '</div><div class="cg-label-b"><p class="cg-verdict">' + esc(t("cg_is_none")) + '</p><button type="button" class="cg-who" data-cg="client" data-id="' + esc(cl.id) + '">' + esc(cl.name) + '</button><p class="cg-sub">' + esc(cl.code) + (cl.coming ? ". " + esc(t("cg_is_coming", { n: cl.coming })) : "") + '</p><div class="cg-acts">' + btn("issue-close", t("cg_next_client"), "btn-primary") + "</div></div></article>";
    return '<article class="cg-label cg-issue"><div class="cg-cell' + (left.length ? "" : " cg-cell-ic") + '">' + (left.length ? "<small>" + esc(t(cells.length > 1 ? "cg_cells" : "cg_cell")) + "</small><b" + (cells.length > 1 || typeof cells[0] === "string" ? ' class="many"' : "") + ">" + (esc(cells.join(", ")) || "—") + "</b>" : I("check", 64) + "<small>" + esc(t("cg_got_all")) + "</small>") + '</div><div class="cg-label-b">' +
      rackMap(q, left) + '<p class="cg-got-n"><i style="--p:' + Math.round(got / q.list.length * 100) + '%"></i><span>' + esc(t("cg_got_n", { a: got, b: q.list.length })) + "</span></p>" +
      '<button type="button" class="cg-who" data-cg="client" data-id="' + esc(cl.id) + '">' + esc(cl.name) + '</button><p class="cg-sub">' + esc(cl.code) + (cl.phone ? ", " + esc(phone(cl.phone)) : "") + "</p>" +
      '<ul class="cg-pick">' + q.list.map(function (p) {
        return '<li><label class="' + (q.got[p.id] ? "got" : "") + '"><input type="checkbox" data-cg-sel="' + esc(p.id) + '"' + (q.sel[p.id] ? " checked" : "") + '><button type="button" class="cg-pick-c" data-cg="got" data-id="' + esc(p.id) + '" aria-label="' + esc(t("cg_got")) + '">' + (q.got[p.id] ? I("check", 20) : p.shelf || "↓") + "</button><span><b>" + esc(p.title || p.track) + "</b><small>" + esc([p.title ? p.track : "", p.place, kg(p.weight), p.claimed ? t("cg_claimed") : ""].filter(Boolean).join(", ")) + "</small></span><em>" + (p.due > 0 ? esc(sum(p.due)) : "") + "</em></label></li>";
      }).join("") + "</ul>" +
      (cl.debt > 0 ? '<p class="cg-old-debt">' + esc(t("cg_old_debt", { n: sum(cl.debt) })) + "</p>" : "") + storeLine(q.list, "i") + dlv.line(cl) + pay.line(cl) +
      '<div class="cg-pay"><div class="cg-pay-m" role="group" aria-label="' + esc(t("cg_pay_how")) + '">' + ["cash", "transfer", "debt"].map(function (m) {
        return '<button type="button" data-cg-pay="' + m + '" aria-pressed="' + (q.method === m) + '" class="' + (q.method === m ? "active" : "") + '">' + esc(t("cg_pay_" + m)) + "</button>";
      }).join("") + '</div><label class="cg-paid' + (q.method === "debt" ? " hidden" : "") + '"><span>' + esc(t("cg_paid")) + '</span><input id="cg-paid" type="text" inputmode="decimal" autocomplete="off" value="' + esc(q.paid) + '"></label></div>' + (needPin(cl) ? '<div class="cg-pin"><label for="cg-pin"><b>' + esc(t("cg_pin")) + "</b><small>" + esc(t("cg_pin_h")) + '</small></label><input id="cg-pin" data-scan type="text" inputmode="numeric" autocomplete="off" maxlength="4" value="' + esc(q.pin || "") + '">' + btn("give-nopin", t("cg_pin_skip"), "btn-ghost btn-sm") + "</div>" : "") +
      '<div class="cg-acts"><button type="button" class="btn btn-primary cg-give" data-cg="give"></button>' + btn("issue-close", t("cancel")) + "</div></div></article>";
  }
  function issueSum() {
    var b = $(".cg-give");
    if (!b) return;
    var l = issuePicked(), due = l.reduce(function (a, p) { return a + (+p.due || 0); }, 0) + (l.length ? dlv.fee(S.issue.client) : 0);
    b.disabled = !l.length;
    if (S.issue.client.debt < 0) due = Math.max(0, due + S.issue.client.debt);   // заплатил заранее
    b.textContent = t("cg_give", { n: l.length }) + (due > 0 ? ", " + sum(due) : "");
    if (!S.issue.touched) { S.issue.paid = due ? String(Math.round(due * 100) / 100) : ""; $("#cg-paid").value = S.issue.paid; }
  }
  function needPin(cl) { return !!prof().issue_pin && !cl.buyer; }
  async function give(skip) {
    var q = S.issue, pin = {}, l = issuePicked(), paid = c.parseNum(q.paid || "0");
    if (!l.length) return;
    if (q.method !== "debt" && !(paid >= 0)) { toast(t("cg_e_bad_payment"), "error"); return; }
    if (needPin(q.client)) {
      pin = { p_pin: skip === "skip" ? "skip" : val("cg-pin") };
      if (!pin.p_pin) { toast(t("cg_e_pin_need"), "error"); $('[id="cg-pin"]').focus(); return; }
    }
    $(".cg-give").disabled = true;
    try {
      var r = await call("cargo_issue", Object.assign(pin, { p_ids: l.map(function (p) { return p.id; }), p_paid: q.method === "debt" ? 0 : paid, p_method: q.method }));
      X.beep("ok");
      S.issue = null;
      S.cur = { result: "ok", kind: "ok", prev: "arrived", client: r.client, parcel: Object.assign({}, l[0], { status: "issued", shelf: null, title: t("cg_given", { n: r.n }) }) };
      stageView(); refreshSoon();
    } catch (e) { $(".cg-give").disabled = false; X.beep("bad"); fail(e); }
  }

  async function undo(id) {
    try {
      var r = await call("cargo_undo", { p_parcel: id });
      S.belt = S.belt.filter(function (b) { return b.id !== id; });
      if (S.cur && S.cur.parcel && S.cur.parcel.id === id) S.cur = null;
      c.closeModal("modal-cargo");
      toast(t(r.deleted ? "cg_undone_del" : "cg_undone"), "ok");
      if (S.tab === "scan") { stageView(); beltView(); } else go(S.tab);
      refreshSoon();
    } catch (e) { fail(e); }
  }

  // =====================================================
  //  ОКНО (одно на всё приложение)
  // =====================================================
  function sheet(title, html, foot) {
    $("#cg-sheet-title").textContent = title;
    $("#cg-sheet-body").innerHTML = html;
    $("#cg-sheet-foot").innerHTML = foot || "";
    $("#cg-sheet-foot").classList.toggle("hidden", !foot);
    $("#cg-sheet-body").scrollTop = 0;
    c.openModal("modal-cargo");
  }
  function closeSheet() { c.closeModal("modal-cargo"); }
  function field(id, label, value, attr, hint) {
    return '<label class="field"><span>' + esc(label) + '</span><input id="' + id + '" type="text" autocomplete="off" value="' + esc(value == null ? "" : String(value)) + '" ' + (attr || "") + ">" + (hint ? '<p class="field-hint">' + esc(hint) + "</p>" : "") + "</label>";
  }
  function val(id) { var e = document.getElementById(id); return e ? e.value.trim() : ""; }

  async function parcelSheet(id) {
    try {
      var p = await call("cargo_parcel_get", { p_id: id });
      S.open = p;
      var step = ST.indexOf(p.status);
      var at = { expected: p.created_at, cn: p.cn_at, transit: p.sent_at, arrived: p.arrived_at, issued: p.issued_at };
      sheet(p.title || p.track, (p.lost ? '<div class="cg-lost"><p><b>' + esc(t("cg_lost_t")) + "</b>" + esc(t("cg_lost_h", { t: p.trip || "—" })) + "</p>" + btn("lost-done", t("cg_lost_btn"), "btn-ghost btn-sm", "check", p.id) + "</div>" : "") + '<div class="cg-code-bar big">' + U.barcode.svg(p.track, { height: 48 }) + "<span>" + esc(p.track) + "</span></div>" +
        '<ol class="cg-line">' + ST.map(function (s, i) { return '<li class="' + (i <= step ? "on" : "") + (i === step ? " now" : "") + '"><i></i><b>' + esc(t("cg_st_" + s)) + "</b><small>" + esc(at[s] && i <= step ? time(at[s]) : "") + "</small></li>"; }).join("") + "</ol>" +
        '<button type="button" class="cg-row-btn" data-cg="' + (p.client_id ? "client" : "owner") + '" data-id="' + esc(p.client_id || p.id) + '">' + I("users", 20) + "<span><b>" + esc(p.client_name || t("cg_owner_no")) + "</b><small>" + esc(p.client_code ? p.client_code + (p.buyer ? ", " + t("cg_buyer", { n: p.buyer }) : "") : t("cg_owner_set")) + "</small></span>" + I("chevron", 18) + "</button>" +
        (p.claimed ? '<p class="cg-claimed">' + esc(t("cg_claimed_h")) + "</p>" : "") +
        (p.status !== "issued" ? '<div class="grid-3 cg-edit">' + field("cg-p-weight", t("cg_weight"), p.weight, 'inputmode="decimal"') + field("cg-p-price", t("cg_price"), p.price, 'inputmode="decimal" placeholder="' + esc(c.money(p.due - (p.storage || 0))) + '"') + (p.status === "arrived" ? field("cg-p-shelf", t("cg_cell"), p.shelf, 'inputmode="numeric"') : "") + "</div>" + (prof().vol_div > 0 ? field("cg-p-dims", t("cg_dims"), p.dims, 'maxlength="40" placeholder="60x40x50"', p.pay_kg > (p.weight || 0) ? t("cg_dims_pay", { n: kg(p.pay_kg) }) : t("cg_dims_h")) : "") + field("cg-p-title", t("cg_what"), p.title, 'maxlength="160"') : "") +
        dlv.photos(p, true) + storeLine([p], "p") +
        (p.told_at ? '<p class="cg-told">' + I("check", 16) + esc(t("cg_told_at", { d: time(p.told_at) })) + "</p>" : "") +
        '<div class="cg-sheet-acts">' + (p.status !== "issued" ? (p.client_id ? dlv.snap(p, "btn-sm") : stickBtn(p, "btn-sm")) + btn("owner", t("cg_owner_change"), "btn-ghost btn-sm", "users", p.id) : "") + btn("print-parcel", t("cg_print_label"), "btn-ghost btn-sm", "receipt", p.id) +
        (p.events.length && p.status !== "expected" ? btn("undo", t(p.status === "issued" ? "cg_undo_issue" : "cg_undo"), "btn-ghost btn-sm", "back", p.id) : "") +
        (p.status !== "issued" && (p.status === "expected" || S.owner) ? btn("parcel-del", t("remove"), "btn-ghost btn-sm cg-danger", "trash", p.id) : "") + "</div>",
        p.status !== "issued" ? (p.status === "arrived" && p.client_id ? btn("issue", t("cg_to_issue"), "btn-ghost", "check", p.client_id) : "") + btn("parcel-save", t("cg_save"), "btn-primary", "", p.id) : "");
    } catch (e) { fail(e); }
  }
  // ---------- хозяин по наклейке: фото читает телефон, чей код — отвечает база ----------
  function stickBtn(p, cls) {
    return '<label class="btn btn-primary cg-snap ' + (cls || "") + '">' + I("camera", 18) + "<span>" + esc(t("cst_btn")) + '</span><input type="file" accept="image/*" capture="environment" data-cg-stick="' + esc(p.id) + '"></label>';
  }
  function askCodes(hubMode) { return function (l) { return call("cargo_sticker", { p_codes: l, p_hub: !!hubMode }); }; }
  async function stick(id, el) {
    var f = el.files[0], my = S;
    el.value = "";
    if (!f) return;
    var full = [S.cur && S.cur.parcel, S.open].some(function (p) { return p && p.id === id && (p.photos || []).length >= 3; });
    sheet(t("cst_t"), '<div class="cg-read">' + I("search", 34) + "<b>" + esc(t("cst_read")) + "</b><p>" + esc(t("cst_read_h")) + '</p><i aria-hidden="true"></i></div>', "");
    var read = U.sticker.find(f, askCodes()), up = full ? null : dlv.upload(id, f, true);
    var r = null, bad = false;
    try { r = await read; } catch (e) { bad = true; console.warn("sticker", e); }
    var p = await up;
    if (my !== S) return;
    if (p && S.cur && S.cur.parcel && S.cur.parcel.id === id) S.cur.parcel = Object.assign({}, S.cur.parcel, { photos: p.photos });
    var there = document.querySelector("#modal-cargo.open .cg-read");
    if (!there) { if (S.tab === "scan" && !S.issue) stageView(); return; }   // окно закрыли — не мешаем
    S.pick = id;
    if (r && r.sure) { X.beep("ok"); toast(t("cst_ok", { n: r.sure.code + " " + r.sure.name }), "ok"); return setOwner(r.sure.id); }
    X.beep("warn");
    var list = r ? r.list : [];
    sheet(t("cst_t"), list.length ? '<p class="muted">' + esc(t("cst_maybe")) + '</p><div class="cg-list">' + list.map(function (cl) { return clientRow(cl, "owner-pick"); }).join("") + "</div>"
      : '<div class="cg-read off">' + I("alert", 34) + "<b>" + esc(t(bad ? "cst_bad" : r.seen ? "cst_none" : "cst_empty")) + "</b><p>" + esc(t(bad ? "cst_bad_h" : "cst_empty_h")) + "</p></div>", stickBtn({ id: id }) + btn("owner", t("cst_other"), "btn-ghost", "users", id));
    if (S.tab === "scan" && !S.issue) stageView();
  }
  // все посылки без хозяина, у которых уже есть фото
  var reading = false;
  async function stickAll() {
    if (reading) return;
    var l = S.p.rows.filter(function (p) { return !p.client_id && p.status !== "issued" && (p.photos || []).length; }), my = S, n = 0, b = document.querySelector('[data-cg="stick-all"]');
    if (!l.length) return toast(t("cst_all_no"), "error");
    reading = true; b.disabled = true;
    try {
      for (var i = 0; i < l.length && my === S; i++) {
        b.querySelector("span").textContent = t("cst_all_n", { a: i + 1, b: l.length });
        for (var k = 0; k < l[i].photos.length; k++) {
          var r = await U.sticker.find(await (await fetch(dlv.url(l[i].photos[k]))).blob(), askCodes()).catch(function (e) { if (/ocr_load/.test(e.message)) throw e; return {}; });
          if (r.sure) { await call("cargo_parcel_save", { p_id: l[i].id, p_data: { client_id: r.sure.id } }); n++; break; }
        }
      }
      toast(t("cst_all_ok", { a: n, b: l.length }), n ? "ok" : undefined);
    } catch (e) { console.warn("sticker", e); toast(t("cst_bad"), "error"); }
    reading = false;
    if (my !== S) return;
    await loadHome().catch(fail);
    if (S.tab === "parcels") parcelsView();
  }
  // сняли фото: у сканера — на бирке, в карточке — в карточке
  async function snapped(id, el) {
    var sheetOpen = !!el.closest("#modal-cargo"), my = S, p = await dlv.upload(id, el.files[0]);
    el.value = "";
    if (!p || my !== S) return;
    if (S.cur && S.cur.parcel && S.cur.parcel.id === id) { S.cur.parcel = Object.assign({}, S.cur.parcel, { photos: p.photos }); if (S.tab === "scan" && !S.issue) stageView(); }
    if (sheetOpen && $("#modal-cargo").classList.contains("open") && S.open && S.open.id === id) parcelSheet(id);
  }
  // плата за хранение: сколько набежало, до какого дня бесплатно, «не брать»
  function storeLine(list, where) {
    if (!(prof().store_fee > 0)) return "";
    var n = list.reduce(function (a, p) { return a + (+p.storage || 0); }, 0), off = list.some(function (p) { return p.no_storage; }), free = list.map(function (p) { return p.free_until; }).filter(Boolean).sort()[0];
    if (!n && !off && !free) return "";
    return '<div class="cg-store' + (n ? " on" : "") + '"><span>' + esc(n ? t("cg_store_n", { n: sum(n) }) : off ? t("cg_store_off") : t("cg_store_free", { d: c.fmtDate(free) })) + "</span>" +
      ((n || off) && list[0].status === "arrived" ? btn("store-" + (n ? "off" : "on"), t(n ? "cg_store_no" : "cg_store_yes"), "btn-ghost btn-sm", "", where) : "") + "</div>";
  }
  async function storage(where, free) {
    var l = where === "p" ? [S.open] : S.issue.list;
    try {
      await call("cargo_storage_free", { p_ids: l.map(function (p) { return p.id; }), p_free: free });
      if (where === "p") return parcelSheet(S.open.id);
      var id = S.issue.client.id, d = await call("cargo_client_get", { p_id: id }), by = {};
      if (!S.issue || S.issue.client.id !== id) return;
      d.parcels.forEach(function (p) { by[p.id] = p; });
      S.issue.list = S.issue.list.map(function (p) { return by[p.id] || p; });
      stageView();
    } catch (e) { fail(e); }
  }
  async function saveParcel(id) {
    var d = { weight: val("cg-p-weight").replace(",", "."), price: val("cg-p-price").replace(",", ".").replace(/\s/g, ""), title: val("cg-p-title") };
    if ((d.weight && !(+d.weight >= 0 && +d.weight <= 5000)) || (d.price && !(+d.price >= 0))) return toast(t("cg_e_bad_weight"), "error");
    if ($('[id="cg-p-dims"]')) d.dims = val("cg-p-dims");
    if ($('[id="cg-p-shelf"]')) {   // поле есть только у прибывшей посылки
      d.shelf = val("cg-p-shelf");
      if (d.shelf && !(/^\d{1,3}$/.test(d.shelf) && +d.shelf >= 1 && +d.shelf <= 500)) return toast(t("cg_e_cell"), "error");
    }
    try { await call("cargo_parcel_save", { p_id: id, p_data: d }); toast(t("cg_saved"), "ok"); closeSheet(); after(); } catch (e) { fail(e); }
  }
  function after() { if (S.tab !== "scan") go(S.tab); refreshSoon(); }

  // чья посылка: поиск клиента или новый
  var pickTimer = null;
  function ownerSheet(id) {
    S.pick = id;
    sheet(t("cg_owner_set"), '<input id="cg-pick-q" type="search" class="cg-search-in" autocomplete="off" placeholder="' + esc(t("cg_cl_search")) + '" aria-label="' + esc(t("cg_cl_search")) + '"><div id="cg-pick-list" class="cg-list"></div>', btn("client-new", t("cg_cl_new"), "btn-ghost", "plus"));
    pickList("");
  }
  async function pickList(q) {
    try {
      var r = await call("cargo_clients_list", { p_q: q, p_limit: 20 });
      var el = $("#cg-pick-list");
      if (!el || val("cg-pick-q") !== q) return;
      el.innerHTML = r.rows.map(function (cl) { return clientRow(cl, "owner-pick"); }).join("") || '<p class="muted">' + esc(t("cg_nothing")) + "</p>";
    } catch (e) { fail(e); }
  }
  async function setOwner(clientId) {
    var id = S.pick;
    try {
      var p = await call("cargo_parcel_save", { p_id: id, p_data: { client_id: clientId } });
      closeSheet();
      if (S.cur && S.cur.parcel && S.cur.parcel.id === id) {
        S.cur = { result: "ok", kind: "ok", parcel: p, client: { id: p.client_id, name: p.client_name, code: p.client_code, buyer: p.buyer } };
        S.belt.forEach(function (b) { if (b.id === id) { b.kind = "ok"; b.name = p.client_name; b.cell = p.shelf || ""; } });
        if (p.shelf) X.say(t("cg_say_cell", { n: p.shelf }));
      }
      S.pick = null;
      if (S.tab === "scan") { stageView(); beltView(); }
      after();
    } catch (e) { fail(e); }
  }

  // =====================================================
  //  СТЕЛЛАЖ
  // =====================================================
  async function shelfView() {
    var m = $("#cg-main");
    m.innerHTML = '<div class="page-head obj obj-shelf"><div><h1 class="page-title">' + esc(t("cg_tab_shelf")) + '</h1><p class="page-sub">' + esc(point().name || "") + "</p></div>" + btn("print-cells", t("cg_print_cells"), "btn-ghost", "receipt") + '</div><div id="cg-shelf"><p class="muted">' + esc(t("loading")) + "</p></div>";
    try {
      var pt = S.point, d = S.shelf = await call("cargo_shelves", { p_point: pt }), rl = point().row_len || 10, by = {}, top = d.cells;
      S.shelfPoint = pt; rackAt = Date.now();
      if (S.tab !== "shelf") return;
      d.used.forEach(function (u) { by[u.shelf] = u; top = Math.max(top, u.shelf); });
      var html = "";
      for (var r = 0; r * rl < top; r++) {
        html += '<div class="cg-shelf-row" style="--rl:' + rl + '">';
        for (var i = r * rl + 1; i <= Math.min(top, r * rl + rl); i++) {
          var u = by[i], age = u ? daysIn(u.since) : 0, cls = !u ? "free" : age >= d.free_days ? "old" : age >= Math.ceil(d.free_days / 2) ? "mid" : "ok";
          var boxes = "";
          for (var b = 0; u && b < Math.min(u.n, 6); b++) boxes += "<i></i>";
          html += '<button type="button" class="cg-c ' + cls + '" data-cg="' + (u ? "cell" : "") + '" data-id="' + i + '"' + (u ? "" : " disabled") + ' aria-label="' + esc(t("cg_cell") + " " + i + (u ? ", " + t("cg_n_parcels", { n: u.n }) : ", " + t("cg_free"))) + '"><span class="cg-c-b">' + boxes + "</span><b>" + i + "</b><small>" + esc(u ? (u.clients > 1 ? t("cg_n_clients", { n: u.clients }) : u.client_name || "") : "") + "</small></button>";
        }
        html += "</div>";
      }
      $("#cg-shelf").innerHTML = '<p class="cg-legend"><span class="ok">' + esc(t("cg_lg_ok")) + '</span><span class="mid">' + esc(t("cg_lg_mid")) + '</span><span class="old">' + esc(t("cg_lg_old", { n: d.free_days })) + "</span><b>" + esc(t("cg_lg_used", { a: d.used.length, b: d.cells })) + "</b></p>" +
        '<div id="cg-3d" class="cg-3d"></div><div class="cg-rack">' + html + "</div>" + (d.none ? '<button type="button" class="cg-need n-unknown" data-cg="need" data-id="unknown">' + I("alert", 20) + "<span>" + esc(t("cg_tray")) + "</span><b>" + d.none + "</b></button>" : "");
      var el = $("#cg-3d");
      if (!U.gl3.ok() || !U.scene3d.mount("rack", el, { cells: d.cells, row: rl, name: point().name, boxes: boxesOf(d), need: {}, pick: cellSheet, label: t("cg_tab_shelf") }, function () { el.remove(); })) el.remove();
    } catch (e) { fail(e); }
  }
  async function cellSheet(n) {
    try {
      var r = await call("cargo_parcels_list", { p_f: { shelf: n, point: S.point }, p_limit: 100 }), ids = [], groups = {};
      r.rows.forEach(function (p) { var k = p.client_id || ""; if (!groups[k]) { groups[k] = []; ids.push(k); } groups[k].push(p); });
      sheet(t("cg_cell") + " " + n, ids.map(function (k) {
        var l = groups[k];
        return '<div class="cg-cellgroup"><div class="cg-cellgroup-h"><b>' + esc(l[0].client_name || t("cg_owner_no")) + "</b>" + (k ? btn("issue", t("cg_to_issue"), "btn-primary btn-sm", "", k) : "") + "</div>" + l.map(parcelRow).join("") + "</div>";
      }).join("") || '<p class="muted">' + esc(t("cg_cell_empty")) + "</p>");
    } catch (e) { fail(e); }
  }

  // =====================================================
  //  ПОСЫЛКИ
  // =====================================================
  function parcelRow(p) {
    var age = p.status === "arrived" ? daysIn(p.arrived_at) : 0;
    return '<button type="button" class="cg-item" data-cg="parcel" data-id="' + esc(p.id) + '"><span class="cg-item-c s-' + p.status + '">' + (p.status === "arrived" && p.shelf ? p.shelf : I({ expected: "clock", cn: "factory", transit: "truck", arrived: "alert", issued: "check" }[p.status], 20)) + "</span><span class=\"cg-item-b\"><b>" + esc(p.client_name || t("cg_owner_no")) + "</b><small>" + esc([p.place, p.track, p.title, kg(p.weight)].filter(Boolean).join(", ")) + '</small></span><span class="cg-item-e">' + pill(p.status) + "<small>" + esc(p.status === "arrived" && age > 0 ? t("cg_days", { n: age }) : day(p.issued_at || p.arrived_at || p.sent_at || p.cn_at || p.created_at)) + "</small></span></button>";
  }
  function parcelsView() {
    var f = S.p, chips = [["", "cg_all"]].concat(ST.map(function (s) { return [s, "cg_st_" + s]; }), [["!unknown", "cg_f_unknown"], ["!stale", "cg_f_stale"]], S.home.lost || f.flag === "lost" ? [["!lost", "cg_n_lost"]] : []);
    $("#cg-main").innerHTML = '<div class="page-head obj obj-parcel"><h1 class="page-title">' + esc(t("cg_tab_parcels")) + "</h1>" + btn("expect", t("cg_add_list"), "btn-primary", "plus") + "</div>" +
      '<input id="cg-p-q" type="search" class="cg-search-in" autocomplete="off" value="' + esc(f.q) + '" placeholder="' + esc(t("cg_p_search")) + '" aria-label="' + esc(t("cg_p_search")) + '">' +
      '<div class="chips cg-chips">' + chips.map(function (x) {
        var on = x[0] === (f.flag ? "!" + f.flag : f.status), n = x[0] === "!unknown" ? S.home.unknown : x[0] === "!stale" ? S.home.stale : x[0] === "!lost" ? S.home.lost : S.home.counts[x[0]];
        return '<button type="button" class="chip' + (on ? " active" : "") + '" aria-pressed="' + on + '" data-cg-st="' + x[0] + '"><span>' + esc(t(x[1])) + "</span>" + (n ? "<b>" + n + "</b>" : "") + "</button>";
      }).join("") + "</div>" + (f.flag === "unknown" && S.home.unknown ? '<div class="cst-all">' + btn("stick-all", t("cst_all"), "btn-primary", "search") + "<p>" + esc(t("cst_all_h")) + "</p></div>" : "") + '<div id="cg-p-list" class="cg-list"><p class="muted">' + esc(t("loading")) + "</p></div>";
    f.rows = [];
    loadParcels();
  }
  async function loadParcels(more) {
    var f = S.p, my = f.req = (f.req || 0) + 1, q = { q: f.q };
    if (f.status) q.status = f.status;
    if (f.flag) q[f.flag] = true;
    if (f.trip) q.trip = f.trip;
    try {
      var r = await call("cargo_parcels_list", { p_f: q, p_limit: 50, p_offset: more ? f.rows.length : 0 });
      if (my !== f.req || !$("#cg-p-list")) return;
      f.rows = more ? f.rows.concat(r.rows) : r.rows; f.total = r.total;
      $("#cg-p-list").innerHTML = (f.trip ? '<p class="cg-tripfilter">' + esc(f.tripName) + " " + btn("trip-clear", t("cg_f_clear"), "btn-ghost btn-sm", "x") + "</p>" : "") +
        (f.rows.map(parcelRow).join("") || empty("package", t("cg_p_empty"), t(f.q || f.status || f.flag ? "cg_p_empty_f" : "cg_p_empty_h"))) + (f.rows.length < f.total ? btn("p-more", t("cg_show_more", { n: f.total - f.rows.length }), "btn-ghost btn-block") : "");
    } catch (e) { fail(e); }
  }
  async function expectSheet() {
    await loadTrips().catch(function () { /* список рейсов не обязателен */ });
    sheet(t("cg_add_list"), '<p class="muted">' + esc(t("cg_add_hint")) + '</p><label class="field"><span>' + esc(t("cg_add_rows")) + '</span><textarea id="cg-e-text" rows="9" spellcheck="false" placeholder="YT7512345678901 ' + esc(prof().prefix) + "-101 2.4\nSF1390001234567 " + esc(prof().prefix) + '-102"></textarea></label><p id="cg-e-n" class="field-hint"></p>' +
      '<label class="field"><span>' + esc(t("cg_to_trip")) + '</span><select id="cg-e-trip"><option value="">' + esc(t("cg_no_trip")) + "</option>" + S.trips.filter(function (x) { return x.status !== "arrived"; }).map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.name) + "</option>"; }).join("") + "</select></label>", btn("expect-save", t("cg_add_btn"), "btn-primary"));
  }
  // строка: трек-номер, дальше в любом порядке код клиента и вес
  function parseRows(text) {
    return String(text).split(/\n+/).map(function (l) {
      var w = l.trim().split(/[\s;|]+/).filter(Boolean), r = { track: w.shift() || "" };
      w.forEach(function (x) { if (/^\d{1,4}([.,]\d+)?$/.test(x)) r.weight = x; else if (/^[a-z0-9]+-[a-z0-9]+$/i.test(x)) r.client = x; else r.title = (r.title ? r.title + " " : "") + x; });
      return r;
    }).filter(function (r) { return r.track; });
  }
  async function saveExpect() {
    var rows = parseRows($("#cg-e-text").value);
    if (!rows.length) return toast(t("cg_add_none"), "error");
    try {
      var r = await call("cargo_expect", { p_rows: rows, p_trip: val("cg-e-trip") || null });
      toast(t("cg_added", { a: r.added, b: r.known, c: r.bad }), r.added || r.known ? "ok" : "error");
      closeSheet(); await loadHome(); head(); go("parcels");
    } catch (e) { fail(e); }
  }

  // =====================================================
  //  РЕЙСЫ
  // =====================================================
  async function tripsView() {
    $("#cg-main").innerHTML = '<div class="page-head obj obj-truck"><h1 class="page-title">' + esc(t("cg_tab_trips")) + "</h1>" + btn("trip-new", t("cg_trip_new"), "btn-primary", "plus") + '</div><div id="cg-trips"><p class="muted">' + esc(t("loading")) + "</p></div>";
    try {
      await loadTrips();
      if (S.tab !== "trips") return;
      $("#cg-trips").innerHTML = S.trips.map(tripCard).join("") || empty("truck", t("cg_tr_empty"), t("cg_tr_empty_h"));
    } catch (e) { fail(e); }
  }
  function tripCard(x) {
    var pt = point(x.point_id), pos = x.status === "open" ? 0 : x.status === "arrived" ? 100 : 50, left = x.n - x.done;
    if (x.status === "sent" && x.eta && x.sent_at) { var a = +new Date(x.sent_at), b = +new Date(x.eta + "T12:00"); pos = Math.max(6, Math.min(94, (Date.now() - a) / Math.max(1, b - a) * 100)); }
    return '<article class="cg-trip st-' + x.status + '"><div class="cg-trip-h"><b>' + esc(x.name) + '</b><span class="cg-pill s-' + { open: "cn", sent: "transit", arrived: "arrived" }[x.status] + '">' + esc(t("cg_ts_" + x.status)) + "</span></div>" +
      '<div class="cg-road" aria-hidden="true"><span>' + esc(t("cg_china")) + '</span><div><u style="width:' + pos + '%"></u><i style="left:' + pos + '%">' + I("truck", 20) + "</i></div><span>" + esc(pt.city || pt.name || "") + "</span></div>" +
      '<p class="cg-trip-n">' + esc([x.mode === "air" ? t("cg_mode_air") : "", t("cg_n_parcels", { n: x.n }), kg(x.weight), x.unknown ? t("cg_tr_unknown", { n: x.unknown }) : "", x.eta && x.status !== "arrived" ? t("cg_tr_eta", { d: c.fmtDate(x.eta) }) : ""].filter(Boolean).join(", ")) + "</p>" +
      (x.status !== "open" && x.n ? '<div class="cg-prog"><span>' + esc(t("cg_tr_done", { a: x.done, b: x.n })) + "</span><i><u style=\"width:" + Math.round(x.done / x.n * 100) + '%"></u></i></div>' : "") +
      '<div class="cg-acts">' + (x.status === "open" ? btn("trip-load", t("cg_tr_load"), x.n ? "btn-ghost" : "btn-primary", "barcode", x.id) + (x.n ? btn("trip-send", t("cg_tr_send"), "btn-primary", "truck", x.id) : btn("trip-del", t("remove"), "btn-ghost cg-danger", "trash", x.id)) : "") +
      (x.status === "sent" ? btn("trip-unload", t("cg_tr_unload"), "btn-primary", "barcode", x.id) : "") + (x.status !== "open" && left ? btn("trip-miss", t("cg_tr_miss", { n: left }), "btn-ghost", "alert", x.id) : "") + (x.status === "sent" && x.done ? btn("trip-done", t("cg_tr_close"), "btn-ghost", "check", x.id) : "") +
      (x.n ? btn("trip-list", t("cg_tr_list"), "btn-ghost", "package", x.id) + (S.owner ? btn("trip-money", t("cm_profit"), "btn-ghost", "wallet", x.id) : "") : "") + "</div></article>";
  }
  function tripSheet() {
    sheet(t("cg_trip_new"), field("cg-t-name", t("cg_tr_name"), t("cg_tr_def", { d: c.fmtDate(c.todayISO()) }), 'maxlength="80"') + '<label class="field"><span>' + esc(t("cg_tr_where")) + '</span><select id="cg-t-point">' + S.home.points.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + "</option>"; }).join("") + '</select></label>' + (prof().tariff_air > 0 ? '<label class="field"><span>' + esc(t("cg_tr_mode")) + '</span><select id="cg-t-mode"><option value="truck">' + esc(t("cg_mode_truck")) + '</option><option value="air">' + esc(t("cg_mode_air")) + "</option></select></label>" : "") + '<label class="field"><span>' + esc(t("cg_tr_eta_f")) + '</span><input id="cg-t-eta" type="date"></label>', btn("trip-save", t("cg_tr_create"), "btn-primary"));
  }
  async function saveTrip() {
    try {
      S.trip = await call("cargo_trip_save", { p_id: null, p_data: { name: val("cg-t-name"), point_id: val("cg-t-point"), eta: val("cg-t-eta"), mode: $('[id="cg-t-mode"]') ? val("cg-t-mode") : "truck" } });
      put("cg_trip_" + S.ws, S.trip);
      closeSheet(); await loadTrips();
      if (S.tab === "scan") tripLine(); else go("trips");
      toast(t("cg_tr_created"), "ok");
    } catch (e) { fail(e); }
  }
  async function tripGo(id, to) {
    var x = S.trips.filter(function (q) { return q.id === id; })[0];
    if (!window.confirm(t(to === "sent" ? "cg_tr_send_q" : x.n - x.done ? "cg_tr_close_q" : "cg_tr_close_ok", { t: x.name, n: to === "sent" ? x.n : x.n - x.done }))) return;
    try { await call("cargo_trip_go", { p_id: id, p_to: to }); toast(t(to === "sent" ? "cg_tr_sent" : "cg_tr_closed"), "ok"); await loadHome(); go("trips"); } catch (e) { fail(e); }
  }

  // =====================================================
  //  КЛИЕНТЫ
  // =====================================================
  function clientRow(cl, act) {
    return '<button type="button" class="cg-item" data-cg="' + act + '" data-id="' + esc(cl.id) + '"><span class="cg-item-c' + (cl.ready ? " s-arrived" : "") + '">' + (cl.ready || esc(cl.name.slice(0, 1).toUpperCase())) + '</span><span class="cg-item-b"><b>' + esc(cl.name) + "</b><small>" + esc([cl.code, cl.buyer ? t("cg_buyer", { n: cl.buyer }) : phone(cl.phone)].filter(Boolean).join(", ")) + '</small></span><span class="cg-item-e">' + (cl.ready ? "<small>" + esc(t("cg_cl_ready", { n: cl.ready })) + "</small>" : cl.coming ? "<small>" + esc(t("cg_cl_coming", { n: cl.coming })) + "</small>" : "") + (cl.debt > 0 ? '<em class="cg-debt-t">' + esc(sum(cl.debt)) + "</em>" : "") + "</span></button>";
  }
  function clientsView() {
    var f = S.cl;
    $("#cg-main").innerHTML = '<div class="page-head obj obj-clients"><h1 class="page-title">' + esc(t("cg_tab_clients")) + '</h1><div class="cg-head-acts">' + btn("share", t("cg_share"), "btn-ghost", "link") + btn("client-new", t("cg_cl_new"), "btn-primary", "plus") + "</div></div>" +
      '<input id="cg-c-q" type="search" class="cg-search-in" autocomplete="off" value="' + esc(f.q) + '" placeholder="' + esc(t("cg_cl_search")) + '" aria-label="' + esc(t("cg_cl_search")) + '">' +
      '<div class="chips cg-chips">' + [["", "cg_all"], ["ready", "cg_cf_ready"], ["tell", "cg_n_tell"], ["remind", "cg_n_remind"], ["debt", "cg_cf_debt"]].map(function (x) {
        var on = x[0] === f.filter;
        return '<button type="button" class="chip' + (on ? " active" : "") + '" aria-pressed="' + on + '" data-cg-cf="' + x[0] + '"><span>' + esc(t(x[1])) + "</span>" + ((x[0] === "tell" || x[0] === "remind") && S.home[x[0]] ? "<b>" + S.home[x[0]] + "</b>" : "") + "</button>";
      }).join("") + '</div><div id="cg-c-list" class="cg-list"><p class="muted">' + esc(t("loading")) + "</p></div>";
    loadClients();
  }
  async function loadClients(more) {
    var f = S.cl, my = f.req = (f.req || 0) + 1;
    try {
      var r = await call("cargo_clients_list", { p_q: f.q, p_filter: f.filter || null, p_limit: 50, p_offset: more ? f.rows.length : 0 });
      if (my !== f.req || !$("#cg-c-list")) return;
      f.rows = more ? f.rows.concat(r.rows) : r.rows;
      $("#cg-c-list").innerHTML = ((f.filter === "tell" || f.filter === "remind") && f.rows.length ? '<p class="cg-hint">' + esc(t("cg_tell_hint")) + "</p>" + f.rows.map(f.filter === "tell" ? tellRow : remindRow).join("") : f.rows.map(function (x) { return clientRow(x, "client"); }).join("")) ||
        empty("users", t(f.q || f.filter ? "cg_nothing" : "cg_cl_empty"), t(f.filter === "tell" ? "cg_tell_empty" : f.filter === "remind" ? "cg_rem_empty" : f.q || f.filter ? "cg_p_empty_f" : "cg_cl_empty_h"));
      if (f.rows.length < r.total) $("#cg-c-list").insertAdjacentHTML("beforeend", btn("c-more", t("cg_show_more", { n: r.total - f.rows.length }), "btn-ghost btn-block"));
    } catch (e) { fail(e); }
  }
  function tellRow(cl) {
    return '<div class="cg-tell"><button type="button" class="cg-who-s" data-cg="client" data-id="' + esc(cl.id) + '"><b>' + esc(cl.name) + "</b><small>" + esc(cl.code + ", " + t("cg_cl_ready", { n: cl.ready })) + "</small></button>" + (cl.phone ? '<a class="btn btn-sm btn-primary" target="_blank" rel="noopener" data-cg-wa="' + esc(cl.id) + '" href="' + esc(waLink(cl)) + '">WhatsApp</a>' : "") + btn("told", t("cg_told_btn"), "btn-ghost btn-sm", "check", cl.id) + "</div>";
  }
  // «Напомнить»: посылка лежит или не оплачен долг — готовый текст
  function remindRow(cl) {
    return '<div class="cg-tell"><button type="button" class="cg-who-s" data-cg="client" data-id="' + esc(cl.id) + '"><b>' + esc(cl.name) + "</b><small>" + esc([cl.code, cl.ready ? t("cg_cl_ready", { n: cl.ready }) : "", cl.debt > 0 ? t("cg_debt") + " " + sum(cl.debt) : ""].filter(Boolean).join(", ")) + "</small></button>" + (cl.phone ? '<a class="btn btn-sm btn-primary" target="_blank" rel="noopener" data-cg-war="' + esc(cl.id) + '" href="' + esc(remindLink(cl)) + '">WhatsApp</a>' : "") + btn("reminded", t("cg_rem_btn"), "btn-ghost btn-sm", "check", cl.id) + "</div>";
  }
  function remindLink(cl) {
    var p = point(cl.point_id), pr = prof(), s = [t("cg_wr_hi", { name: cl.name, cargo: S.home.name })];
    if (cl.ready) s.push(t("cg_wr_pick", { n: cl.ready, addr: [p.city, p.address, p.hours].filter(Boolean).join(", ") || p.name || "" }) + (pr.store_fee > 0 ? " " + t("cg_wr_store", { d: pr.free_days, n: sum(pr.store_fee) }) : ""));
    if (cl.debt > 0) s.push(t("cg_wr_debt", { n: sum(cl.debt) }));
    s.push(t("cg_wr_end", { code: cl.code, url: clientUrl(cl) }));
    return "https://wa.me/" + String(cl.phone).replace(/\D/g, "") + "?text=" + encodeURIComponent(s.join(" "));
  }
  async function reminded(id) {
    try { await call("cargo_reminded", { p_client: id }); await loadHome(); head(); if (S.tab === "clients") clientsView(); } catch (e) { fail(e); }
  }
  function waLink(cl) {
    var p = point(cl.point_id);
    return "https://wa.me/" + String(cl.phone).replace(/\D/g, "") + "?text=" + encodeURIComponent(cl.ready
      ? t("cg_wa_ready", { name: cl.name, cargo: S.home.name, n: cl.ready, addr: [p.city, p.address, p.hours].filter(Boolean).join(", ") || p.name || "", code: cl.code, url: clientUrl(cl) })
      : t("cg_wa_link", { name: cl.name, cargo: S.home.name, code: cl.code, url: clientUrl(cl) }));
  }
  async function told(id) {
    try { await call("cargo_told", { p_client: id }); await loadHome(); head(); if (S.tab === "clients") clientsView(); } catch (e) { fail(e); }
  }

  async function clientSheet(id) {
    try {
      var d = await call("cargo_client_get", { p_id: id });
      S.client = d;
      sheet(d.name, '<div class="cg-cl-top"><div class="cg-cl-code"><small>' + esc(t("cg_cl_code")) + "</small><b>" + esc(d.code) + "</b></div><div>" + (d.phone ? '<a href="tel:' + esc(d.phone) + '">' + esc(phone(d.phone)) + "</a>" : "") + "<p>" + esc(d.buyer ? t("cg_buyer_h", { n: d.buyer }) : t(d.tg ? "cg_tg_on" : "cg_tg_off")) + "</p>" + (d.note ? "<p>" + esc(d.note) + "</p>" : "") + "</div></div>" +
        (d.buyer ? "" : '<div class="cg-sheet-acts">' + btn("client-link", t("cg_cl_link"), "btn-ghost btn-sm", "copy", d.id) + (d.phone ? '<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" data-cg-wa="' + esc(d.id) + '" href="' + esc(waLink(d)) + '">' + I("send", 18) + "<span>WhatsApp</span></a>" : "") + btn("client-edit", t("edit"), "btn-ghost btn-sm", "edit", d.id) + "</div>") +
        (d.debt > 0 ? '<div class="cg-debtbox"><span>' + esc(t("cg_debt")) + "<b>" + esc(sum(d.debt)) + '</b></span><input id="cg-debt-n" type="text" inputmode="decimal" autocomplete="off" aria-label="' + esc(t("cg_paid")) + '" value="' + esc(String(d.debt)) + '">' + btn("debt-pay", t("cg_pay_cash"), "btn-primary btn-sm", "", d.id) + btn("debt-tr", t("cg_pay_transfer"), "btn-ghost btn-sm", "", d.id) + "</div>" : "") +
        '<h3 class="cg-h3">' + esc(t("cg_tab_parcels")) + "</h3>" + (d.parcels.map(parcelRow).join("") || '<p class="muted">' + esc(t("cg_cl_no_parcels")) + "</p>") +
        (d.issues.length ? '<h3 class="cg-h3">' + esc(t("cg_history")) + '</h3><ul class="cg-hist">' + d.issues.map(function (i) { return "<li><span>" + esc(time(i.at)) + "</span><span>" + esc(i.n ? t("cg_given", { n: i.n }) : t("cg_h_pay")) + "</span><b>" + esc(sum(i.paid)) + (i.due > i.paid ? " / " + esc(sum(i.due)) : "") + "</b></li>"; }).join("") + "</ul>" : ""),
        d.ready ? btn("issue", t("cg_give", { n: d.ready }), "btn-primary", "check", d.id) : "");
    } catch (e) { fail(e); }
  }
  function clientForm(cl) {
    cl = cl || {};
    sheet(t(cl.id ? "edit" : "cg_cl_new"), field("cg-c-name", t("cg_cl_name"), cl.name, 'maxlength="120"') + field("cg-c-phone", t("cg_cl_phone"), cl.phone, 'type="tel" inputmode="tel" maxlength="24" placeholder="+996 ___ ___ ___"') + field("cg-c-code", t("cg_cl_code"), cl.code, 'maxlength="24" placeholder="' + esc(t("cg_cl_code_auto")) + '"') + (S.owner ? field("cg-c-disc", t("cg_disc"), cl.discount > 0 ? cl.discount : "", 'inputmode="decimal" maxlength="5" placeholder="0"') : "") + field("cg-c-note", t("cg_note"), cl.note, 'maxlength="300"'), btn("client-save", t("cg_save"), "btn-primary", "", cl.id || ""));
  }
  async function saveClient(id) {
    var d = { name: val("cg-c-name"), phone: val("cg-c-phone"), code: val("cg-c-code"), note: val("cg-c-note") };
    if ($('[id="cg-c-disc"]')) { d.discount = c.parseNum(val("cg-c-disc") || "0"); if (!(d.discount >= 0 && d.discount <= 100)) return toast(t("cg_e_disc"), "error"); }
    try {
      var r = await call("cargo_client_save", { p_id: id || null, p_data: d });
      toast(t("cg_saved"), "ok");
      if (S.pick) return setOwner(r.id);
      if (S.tab === "clients") clientsView();
      clientSheet(r.id);
    } catch (e) { fail(e); }
  }

  // =====================================================
  //  НАСТРОЙКИ
  // =====================================================
  function settings() {
    var p = prof(), th = c.getTheme(), dis = S.owner ? "" : " disabled";
    sheet(t("cg_settings"),
      (U.cabinets.both() ? '<section class="cg-setg cg-cab"><h3>' + esc(t("cb_two")) + "</h3><p>" + esc(t("cb_two_h")) + "</p>" + btn("cabinet", t("cb_go_buyer"), "", "store") + "</section>" : "") + '<section class="cg-setg"><h3>' + esc(t("cg_set_main")) + "</h3>" + field("cg-s-name", t("cg_set_name"), S.home.name, 'maxlength="120"' + dis) + '<div class="grid-3">' + field("cg-s-tariff", t("cg_set_tariff"), p.tariff || "", 'inputmode="decimal"' + dis) +
        '<label class="field"><span>' + esc(t("cg_set_cur")) + '</span><select id="cg-s-cur"' + dis + ">" + ["KGS", "KZT", "UZS", "RUB", "USD", "CNY", "TJS"].concat(p.currency).filter(function (x, i, l) { return x && l.indexOf(x) === i; }).map(function (x) { return "<option" + (x === p.currency ? " selected" : "") + ">" + x + "</option>"; }).join("") + "</select></label>" + field("cg-s-days", t("cg_set_days"), p.free_days, 'inputmode="numeric"' + dis) + "</div>" +
        field("cg-s-prefix", t("cg_set_prefix"), p.prefix, 'maxlength="6"' + dis, t("cg_set_prefix_h", { c: p.prefix + "-101" })) + field("cg-s-phone", t("cg_set_phone"), p.phone, 'inputmode="tel" maxlength="30"' + dis) +
        '<label class="field"><span>' + esc(t("cg_set_cn")) + '</span><textarea id="cg-s-cn" rows="3" maxlength="500"' + dis + ' placeholder="广东省广州市白云区石井街道88号">' + esc((p.cn_address || "").replace(/\s*\{code\}\s*$/, "")) + '</textarea><p class="field-hint">' + esc(t("cg_set_cn_h")) + "</p></label>" + field("cg-s-cnph", t("cg_set_cnph"), p.cn_phone, 'inputmode="tel" maxlength="30" placeholder="138 0000 0000"' + dis) + '<div id="cg-cn-pv" class="cg-cn-pv" aria-live="polite"></div>' +
        '<label class="cg-check"><input type="checkbox" id="cg-s-transit"' + (p.tell_transit ? " checked" : "") + dis + "><span>" + esc(t("cg_set_transit")) + '</span></label><label class="cg-check"><input type="checkbox" id="cg-s-self"' + (p.self_signup ? " checked" : "") + dis + "><span>" + esc(t("cg_set_self")) + '</span></label><label class="cg-check"><input type="checkbox" id="cg-s-list"' + (p.listed !== false ? " checked" : "") + dis + "><span>" + esc(t("cg_set_list")) + '</span></label><p class="field-hint">' + esc(t("cg_set_list_h")) + "</p></section>" +
      '<section class="cg-setg"><h3>' + esc(t("cg_set_price")) + "</h3>" + field("cg-s-air", t("cg_set_air"), p.tariff_air > 0 ? p.tariff_air : "", 'inputmode="decimal" placeholder="0"' + dis, t("cg_set_air_h")) +
        '<label class="field"><span>' + esc(t("cg_set_vol")) + '</span><select id="cg-s-vol"' + dis + ">" + [0, 6000, 5000].map(function (x) { return '<option value="' + x + '"' + (x === (p.vol_div || 0) ? " selected" : "") + ">" + esc(x ? t("cg_set_vol_n", { n: x }) : t("cg_set_vol_0")) + "</option>"; }).join("") + '</select><p class="field-hint">' + esc(t("cg_set_vol_h")) + "</p></label>" +
        '<label class="cg-check"><input type="checkbox" id="cg-s-pin"' + (p.issue_pin ? " checked" : "") + dis + "><span>" + esc(t("cg_set_pin")) + '</span></label><p class="field-hint">' + esc(t("cg_set_pin_h")) + '</p><label class="cg-check"><input type="checkbox" id="cg-s-dl"' + (p.delivery ? " checked" : "") + dis + "><span>" + esc(t("cdv_set")) + '</span></label><p class="field-hint">' + esc(t("cdv_set_h")) + "</p>" +
        field("cg-s-dlfee", t("cdv_set_fee"), p.delivery_fee > 0 ? p.delivery_fee : "", 'inputmode="decimal" placeholder="0"' + dis) + "</section>" +
      pay.settings() + setup.section() + '<section class="cg-setg" id="cg-s-scale">' + scaleSet() + "</section>" +
      '<section class="cg-setg"><h3>' + esc(t("cg_set_rem")) + '</h3><label class="cg-check"><input type="checkbox" id="cg-s-remind"' + (p.remind ? " checked" : "") + dis + "><span>" + esc(t("cg_set_rem_pick")) + '</span></label><label class="cg-check"><input type="checkbox" id="cg-s-remdebt"' + (p.remind_debt ? " checked" : "") + dis + "><span>" + esc(t("cg_set_rem_debt")) + '</span></label><p class="field-hint">' + esc(t("cg_set_rem_h")) + "</p>" +
        field("cg-s-store", t("cg_set_store", { c: p.currency }), p.store_fee > 0 ? p.store_fee : "", 'inputmode="decimal" placeholder="0"' + dis, t("cg_set_store_h", { n: p.free_days })) + "</section>" +
      '<section class="cg-setg"><h3>' + esc(t("cg_set_points")) + "</h3>" + S.home.points.map(function (x) { return '<button type="button" class="cg-row-btn" data-cg="' + (S.owner ? "point" : "") + '" data-id="' + esc(x.id) + '"' + dis + ">" + I("pin", 20) + "<span><b>" + esc(x.name) + "</b><small>" + esc([x.address, x.hours, t("cg_set_cells_n", { n: x.cells })].filter(Boolean).join(", ")) + "</small></span>" + I("chevron", 18) + "</button>"; }).join("") + (S.owner ? btn("point", t("cg_point_new"), "btn-ghost btn-sm", "plus") : "") + "</section>" +
      (S.owner ? '<section class="cg-setg"><h3>' + esc(t("cg_set_staff")) + '</h3><div id="cg-staff"><p class="muted">' + esc(t("loading")) + "</p></div>" + btn("staff-add", t("cg_staff_add"), "btn-ghost btn-sm", "plus") + "</section>" : "") +
      hub.settings() + '<section class="cg-setg"><h3>' + esc(t("cg_set_buyers")) + "</h3><p>" + esc(t("cg_set_buyers_h")) + '</p><p class="cg-bigcode"><b>' + esc(p.code) + "</b>" + btn("copy-code", t("cg_copy"), "btn-ghost btn-sm", "copy") + "</p>" + (S.home.buyers.length ? '<p class="cg-hint">' + esc(t("cg_set_buyers_n", { n: S.home.buyers.join(", ") })) + "</p>" : "") + "</section>" +
      '<section class="cg-setg"><h3>' + esc(t("cg_set_app")) + '</h3><label class="cg-check"><input type="checkbox" data-cg-pref="cg_sound"' + (X.on("cg_sound") ? " checked" : "") + "><span>" + esc(t("cg_set_sound")) + '</span></label><label class="cg-check"><input type="checkbox" data-cg-pref="cg_voice"' + (X.on("cg_voice") ? " checked" : "") + "><span>" + esc(t("cg_set_voice")) + "</span></label>" +
        '<div class="cg-seg" role="group" aria-label="Language">' + [["ru", "Русский"], ["en", "English"], ["zh", "中文"], ["vi", "Tiếng Việt"]].map(function (l) { return '<button type="button" data-lang="' + l[0] + '" class="' + (getLang() === l[0] ? "active" : "") + '">' + l[1] + "</button>"; }).join("") + "</div>" +
        '<div class="cg-seg" role="group" aria-label="' + esc(t("cg_set_theme")) + '">' + ["auto", "light", "dark"].map(function (x) { return '<button type="button" data-cg-theme="' + x + '" class="' + (th === x ? "active" : "") + '">' + esc(t("cg_th_" + x)) + "</button>"; }).join("") + "</div></section>",
      btn("logout", t("logout"), "btn-ghost") + (S.owner ? btn("settings-save", t("cg_save"), "btn-primary") : ""));
    if (S.owner) staff();
    cnPreview();
  }
  // весы: провод — Chrome или Edge на компьютере, Bluetooth — ещё и телефоны на Android
  function scaleSet() {
    var k = U.scale.can(), on = U.scale.on(), s = U.scale.state();
    return "<h3>" + esc(t("csc_t")) + "</h3><p>" + esc(t(on ? "csc_on" : k.usb || k.bt ? "csc_h" : "csc_no")) + "</p>" + (on ? '<p class="cg-bigcode"><b>' + esc(s.kg == null ? "…" : s.kg.toFixed(2) + " " + t("kg")) + "</b>" + btn("scale-off", t("csc_off"), "btn-ghost btn-sm") + "</p>"
      : '<div class="cg-sheet-acts">' + (k.usb ? btn("scale-usb", t("csc_usb"), "btn-ghost", "scale") : "") + (k.bt ? btn("scale-bt", t("csc_bt"), "btn-ghost", "scale") : "") + "</div>") + '<p class="field-hint">' + esc(t("csc_kb")) + "</p>";
  }
  async function scaleOn(kind) {
    try { await U.scale.connect(kind); toast(t("csc_done"), "ok"); }
    catch (e) { if (!/NotFound|Abort/.test(e.name || "")) { console.warn("scale", e); toast(t("csc_e"), "error"); } }   // просто закрыли окно выбора — молчим
  }
  // адрес склада так, как его увидит клиент: меняется сразу, пока карго печатает
  function cnPreview() {
    var el = $("#cg-cn-pv"); if (!el) return;
    var pre = val("cg-s-prefix").toUpperCase(), a = U.cnAddr.make({ raw: $("#cg-s-cn").value, phone: val("cg-s-cnph"), code: (/^[A-Z0-9]{2,6}$/.test(pre) ? pre : prof().prefix) + "-101", name: t("cg_cn_name") });
    el.innerHTML = a ? "<b>" + esc(t("cg_cn_pv")) + "</b><p>" + esc(t("cn_who")) + ": <span>" + esc(a.who) + "</span></p>" + (a.phone ? "<p>" + esc(t("cn_ph")) + ": <span>" + esc(a.phone) + "</span></p>" : "") + "<p>" + esc(t("cn_addr")) + ': <span lang="zh">' + esc(a.addr) + "</span></p>" : "";
  }
  document.addEventListener("input", function (e) { if (/^cg-s-(cn|cnph|prefix)$/.test(e.target.id)) cnPreview(); });
  async function saveSettings() {
    var tar = c.parseNum(val("cg-s-tariff") || "0"), store = c.parseNum(val("cg-s-store") || "0"), air = c.parseNum(val("cg-s-air") || "0"), dfee = c.parseNum(val("cg-s-dlfee") || "0"), d = parseInt(val("cg-s-days"), 10);
    if (!(tar >= 0) || !(store >= 0) || !(air >= 0) || !(dfee >= 0)) return toast(t("cg_e_tariff"), "error");
    if (!/^[a-z0-9]{2,6}$/i.test(val("cg-s-prefix"))) return toast(t("cg_e_prefix"), "error");
    if (!pay.check()) return;
    try {
      await call("cargo_profile_save", { p_data: { name: val("cg-s-name"), tariff: tar, currency: val("cg-s-cur"), free_days: d > 0 ? d : 7, prefix: val("cg-s-prefix"), phone: val("cg-s-phone"), cn_address: $("#cg-s-cn").value, cn_phone: val("cg-s-cnph"), listed: $("#cg-s-list").checked, tell_transit: $("#cg-s-transit").checked, remind: $("#cg-s-remind").checked, remind_debt: $("#cg-s-remdebt").checked, store_fee: store, tariff_air: air, vol_div: +val("cg-s-vol"), issue_pin: $("#cg-s-pin").checked, delivery: $("#cg-s-dl").checked, delivery_fee: dfee, self_signup: $("#cg-s-self").checked } });
      await pay.save(); await loadHome(); closeSheet(); head(); go(S.tab); toast(t("cg_saved"), "ok");
    } catch (e) { fail(e); }
  }
  async function staff() {
    try {
      var r = await call("team_list"), el = $("#cg-staff");
      if (!el) return;
      el.innerHTML = r.members.filter(function (m) { return m.role === "staff"; }).map(function (m) { var id = m.user_id; return '<div class="cg-staff-row"><span><b>' + esc(m.full_name || t("cg_set_staff")) + "</b></span>" + btn("staff-del", t("remove"), "btn-ghost btn-sm cg-danger", "", id) + "</div>"; }).join("") || '<p class="muted">' + esc(t("cg_staff_none")) + "</p>";
    } catch (e) { fail(e); }
  }
  async function addStaff() {
    try {
      var code = await call("team_invite_create"), url = base() + "?team=" + code;
      var ok = await c.copyText(url);
      $("#cg-staff").insertAdjacentHTML("beforeend", '<label class="field cg-invite"><span>' + esc(t("cg_staff_link")) + '</span><input type="text" readonly value="' + esc(url) + '"></label>');
      if (ok) toast(t("cg_copied"), "ok");
    } catch (e) { fail(e); }
  }
  function pointSheet(id) {
    var p = id ? point(id) : { cells: 40, row_len: 10 };
    sheet(t(id ? "cg_point" : "cg_point_new"), field("cg-pt-name", t("cg_pt_name"), p.name, 'maxlength="80"') + field("cg-pt-city", t("cg_pt_city"), p.city, 'maxlength="80"') + field("cg-pt-address", t("cg_pt_address"), p.address, 'maxlength="200"') + field("cg-pt-hours", t("cg_pt_hours"), p.hours, 'maxlength="80" placeholder="' + esc(t("cg_pt_hours_ph")) + '"') + field("cg-pt-phone", t("cg_set_phone"), p.phone, 'inputmode="tel" maxlength="30"') + field("cg-pt-cells", t("cg_pt_cells"), p.cells, 'inputmode="numeric"', t("cg_pt_cells_h")) + field("cg-pt-row", t("cg_pt_row"), p.row_len || 10, 'inputmode="numeric"', t("cg_pt_row_h")),
      (id ? btn("point-off", t("cg_pt_off"), "btn-ghost cg-danger", "", id) : "") + btn("point-save", t("cg_save"), "btn-primary", "", id || ""));
  }
  async function savePoint(id) {
    var d = {}; ["name", "city", "address", "hours", "phone", "cells"].forEach(function (k) { d[k] = val("cg-pt-" + k); });
    d.cells = parseInt(d.cells, 10) || 40;
    var rl = Math.min(20, Math.max(1, parseInt(val("cg-pt-row"), 10) || 10)), was = id ? point(id).row_len || 10 : 10;
    try { var pid = await call("cargo_point_save", { p_id: id || null, p_data: d }); if (rl !== was) await call("cargo_row_len", { p_id: pid, p_n: rl }); await loadHome(); head(); go(S.tab); settings(); toast(t("cg_saved"), "ok"); } catch (e) { fail(e); }
  }

  // ссылка и плакат с QR: клиент записывается сам
  async function share() {
    put("cg_shared", "1");
    sheet(t("cg_share"), '<p>' + esc(t("cg_share_h")) + '</p><div class="cg-qr" id="cg-qr"></div><label class="field"><span>' + esc(t("cg_share_link")) + '</span><input type="text" readonly value="' + esc(joinUrl()) + '"></label>', btn("print-poster", t("cg_print_poster"), "btn-ghost", "receipt") + btn("copy-join", t("cg_copy"), "btn-primary", "copy"));
    await U.tools.loadQr();
    if ($("#cg-qr")) $("#cg-qr").innerHTML = U.tools.qrSvg(joinUrl());
  }

  // ---------- печать ----------
  var LABEL_CSS = "body{margin:0;font:14px/1.3 system-ui,sans-serif;color:#000}.g{display:flex;flex-wrap:wrap;gap:4mm;padding:6mm}.l{width:58mm;height:40mm;border:.3mm solid #000;border-radius:2mm;box-sizing:border-box;padding:3mm;display:flex;flex-direction:column;justify-content:space-between;align-items:center;break-inside:avoid;text-align:center}.l b{font-size:22mm;line-height:.9;font-weight:900}.l svg{width:46mm;height:9mm}.l .n{font-size:6mm}.l .t{font-size:3.6mm}.p{text-align:center;padding:20mm 15mm}.p h1{font-size:14mm;margin:0 0 6mm;line-height:1.05}.p p{font-size:6mm;margin:0 0 10mm}.p svg{width:110mm;height:110mm}.p .c{margin:8mm 0 4mm}.p svg.bar{width:90mm;height:16mm}@page{margin:4mm}";
  function printCells() {
    put("cg_printed", "1");
    var n = point().cells || 40, h = "";
    for (var i = 1; i <= n; i++) h += '<div class="l"><b>' + i + "</b>" + U.barcode.svg("CELL-" + i, { height: 40 }) + "</div>";
    U.tools.printDoc(t("cg_print_cells"), LABEL_CSS, '<div class="g">' + h + "</div>");
    if (S.tab === "scan") stageView();
  }
  function printParcel() {
    var p = S.open;
    U.tools.printDoc(p.track, LABEL_CSS, '<div class="g"><div class="l"><b class="n">' + esc(p.client_code || "—") + '</b><span class="t">' + esc(p.client_name || "") + (p.shelf ? ", " + esc(t("cg_cell")) + " " + p.shelf : "") + "</span>" + U.barcode.svg(p.track, { height: 40 }) + '<span class="t">' + esc(p.track) + "</span></div></div>");
  }
  async function printPoster() {
    var w = null; try { w = window.open("", "_blank"); } catch (e) { w = null; }
    await U.tools.loadQr();
    U.tools.printDoc(S.home.name, LABEL_CSS, '<div class="p"><h1>' + esc(S.home.name) + "</h1><p>" + esc(t("cg_poster")) + "</p>" + U.tools.qrSvg(joinUrl()) + '<p class="c">' + esc(t("cg_poster_code")) + " <b>" + esc(prof().code) + "</b></p>" + U.barcode.svg("CARGO-" + prof().code, { height: 40 }).replace("<svg", '<svg class="bar"') + "</div>", w);
  }

  // =====================================================
  //  СОБЫТИЯ
  // =====================================================
  async function payDebt(id, how) {
    var n = c.parseNum(val("cg-debt-n"));
    if (!(n > 0)) return toast(t("cg_e_bad_payment"), "error");
    try { await call("cargo_pay", { p_client: id, p_amount: n, p_method: how }); toast(t("cg_saved"), "ok"); clientSheet(id); refreshSoon(); } catch (e) { fail(e); }
  }
  var ACT = {
    settings: settings, camera: toggleCamera, flush: flush, share: share, expect: expectSheet, give: function () { give(); }, "give-nopin": function () { if (window.confirm(t("cg_pin_skip_q"))) give("skip"); },
    "stick-all": stickAll, "scale-usb": function () { scaleOn("usb"); }, "scale-bt": function () { scaleOn("bt"); }, "scale-off": function () { U.scale.off(); },
    "scale-take": function () { var s = U.scale.state(); if (s.kg > .02) { if (!weigh(Math.round(s.kg * 1000) / 1000, true)) toast(t("csc_first"), "error"); } },
    sound: function () { X.set("cg_voice", !X.on("cg_voice")); head(); if (X.on("cg_voice")) X.say(t("cg_say_cell", { n: 12 })); },
    got: function (id) { var p = S.issue.list.filter(function (x) { return x.id === id; })[0]; if (S.issue.got[id]) { delete S.issue.got[id]; stageView(); } else gotOne(p); },
    found: openFound, place: placeSheet, "place-own": function (id) { setPlace(id, val("cg-place")); }, "place-set": function (x) { setPlace(x.split("|")[0], x.split("|")[1]); },
    undo: undo, parcel: parcelSheet, client: clientSheet, owner: ownerSheet, "owner-pick": setOwner, cell: function (n) { cellSheet(+n); },
    belt: function (n) { var b = S.belt.filter(function (x) { return x.n === +n; })[0]; if (b && b.id) parcelSheet(b.id); },
    issue: function (id) { closeSheet(); openIssue(id); }, "issue-close": function () { S.issue = null; S.cur = null; stageView(); },
    need: function (k) {
      if (k === "tell" || k === "debt" || k === "remind") { S.cl.filter = k; S.cl.q = ""; go("clients"); }
      else { S.p.status = ""; S.p.flag = k; S.p.q = ""; S.p.trip = ""; go("parcels"); }
    },
    reminded: reminded, "store-off": function (w) { storage(w, true); }, "store-on": function (w) { storage(w, false); },
    "lost-done": async function (id) { if (!window.confirm(t("cg_lost_q"))) return; try { await call("cargo_lost_done", { p_id: id }); await loadHome(); closeSheet(); go(S.tab); toast(t("cg_saved"), "ok"); } catch (e) { fail(e); } },
    "parcel-save": saveParcel, "print-parcel": printParcel, "print-cells": printCells, "print-poster": printPoster,
    "parcel-del": async function (id) { if (!window.confirm(t("cg_del_q"))) return; try { await call("cargo_parcel_delete", { p_id: id }); if (S.cur && S.cur.parcel && S.cur.parcel.id === id) S.cur = null; closeSheet(); await loadHome(); go(S.tab); } catch (e) { fail(e); } },
    "p-more": function () { loadParcels(true); }, "c-more": function () { loadClients(true); }, "expect-save": saveExpect,
    "trip-new": tripSheet, "trip-save": saveTrip, "trip-send": function (id) { tripGo(id, "sent"); }, "trip-done": function (id) { tripGo(id, "arrived"); },
    "trip-del": async function (id) { try { await call("cargo_trip_delete", { p_id: id }); go("trips"); } catch (e) { fail(e); } },
    "trip-load": function (id) { S.trip = id; put("cg_trip_" + S.ws, id); setMode("cn"); }, "trip-unload": function () { setMode("arrive"); },
    "trip-list": function (id) { tripFilter(id, ""); }, "trip-miss": function (id) { tripFilter(id, "transit"); }, "trip-clear": function () { S.p.trip = ""; S.p.status = ""; parcelsView(); },
    "client-new": function () { if (!document.getElementById("cg-pick-q")) S.pick = null; clientForm(); }, "client-edit": function () { clientForm(S.client); }, "client-save": saveClient, told: told,
    "client-link": async function () { if (await c.copyText(clientUrl(S.client))) toast(t("cg_copied"), "ok"); },
    "debt-pay": function (id) { payDebt(id, "cash"); }, "debt-tr": function (id) { payDebt(id, "transfer"); },
    "settings-save": saveSettings, "staff-add": addStaff, point: pointSheet, "point-save": savePoint,
    "staff-del": async function (id) { if (!window.confirm(t("cg_staff_del_q"))) return; try { await call("team_remove", { p_user: id }); staff(); } catch (e) { fail(e); } },
    "point-off": async function (id) { if (!window.confirm(t("cg_pt_off_q"))) return; try { await call("cargo_point_off", { p_id: id }); await loadHome(); head(); go(S.tab); settings(); } catch (e) { fail(e); } },
    "copy-code": async function () { if (await c.copyText(prof().code)) toast(t("cg_copied"), "ok"); },
    "copy-join": async function () { if (await c.copyText(joinUrl())) toast(t("cg_copied"), "ok"); },
    ula: function () { closeSheet(); U.support.open(null, null); },
    cabinet: function () { U.cabinets.go("buyer"); },   // второй кабинет этой же почты (файл 100)
    logout: async function () {
      if (X.queue(S.ws).length && !window.confirm(t("cg_logout_q", { n: X.queue(S.ws).length }))) return;
      X.stopCamera(); await c.db().auth.signOut(); location.href = location.pathname + "#/login"; location.reload();
    }
  };
  Object.assign(ACT, setup.act);
  function tripFilter(id, st) {
    var x = S.trips.filter(function (q) { return q.id === id; })[0] || {};
    S.p.trip = id; S.p.tripName = x.name || ""; S.p.status = st; S.p.flag = ""; S.p.q = ""; go("parcels");
  }
  function setMode(m) {
    S.mode = m; put("cg_mode", m); S.cur = null; S.issue = null;
    if (S.tab !== "scan") return go("scan");
    routeView(); tripLine(); stageView(); finder();
    if (!coarse()) $("#cg-code").focus();
  }

  var bound = false, typing = null;
  function bind() {
    if (bound) return;
    bound = true;
    var inApp = function (e) { return S && e.target.closest && e.target.closest("#view-cargo, #modal-cargo"); };
    document.addEventListener("click", function (e) {
      if (!inApp(e)) return;
      var b = e.target.closest("[data-cg]"), x;
      if (b && !b.disabled) { var k = b.getAttribute("data-cg"), f = ACT[k] || hub.act[k] || money.act[k] || dlv.act[k] || pay.act[k]; if (f) f(b.getAttribute("data-id") || undefined); return; }
      if ((x = e.target.closest("[data-cg-tab]"))) { S.pick = null; return go(x.getAttribute("data-cg-tab")); }
      if ((x = e.target.closest("[data-cg-mode]"))) return setMode(x.getAttribute("data-cg-mode"));
      if ((x = e.target.closest("[data-cg-st]"))) { var v = x.getAttribute("data-cg-st"); S.p.flag = v[0] === "!" ? v.slice(1) : ""; S.p.status = v[0] === "!" ? "" : v; S.p.trip = ""; return parcelsView(); }
      if ((x = e.target.closest("[data-cg-cf]"))) { S.cl.filter = x.getAttribute("data-cg-cf"); return clientsView(); }
      if ((x = e.target.closest("[data-cg-pay]"))) { S.issue.method = x.getAttribute("data-cg-pay"); return stageView(); }
      if ((x = e.target.closest("[data-cg-theme]"))) { c.applyTheme(x.getAttribute("data-cg-theme")); $$("[data-cg-theme]").forEach(function (q) { q.classList.toggle("active", q === x); }); return; }
      // написали в WhatsApp — отмечаем «сообщили» сами
      if ((x = e.target.closest("[data-cg-wa]"))) { var id = x.getAttribute("data-cg-wa"); setTimeout(function () { told(id); }, 400); }
      if ((x = e.target.closest("[data-cg-war]"))) { var rid = x.getAttribute("data-cg-war"); setTimeout(function () { reminded(rid); }, 400); }
    });
    document.addEventListener("submit", function (e) {
      if (e.target.id !== "cg-form") return;
      e.preventDefault();
      var i = $("#cg-code"), v = i.value;
      i.value = "";
      clearTimeout(typing);
      if (S.tab === "scan" && S.mode === "issue" && (/[^\x00-\x7f]|\s/.test(v.trim()) || v.trim().length < 5)) { i.value = v; return find(v.trim(), true); }
      if (v.trim()) onCode(v);
    });
    document.addEventListener("change", function (e) {
      if (!inApp(e)) return;
      var el = e.target, x;
      if ((x = el.getAttribute("data-cg-snap"))) return snapped(x, el);
      if ((x = el.getAttribute("data-cg-stick"))) return stick(x, el);
      if (el.id === "cg-point") { S.point = el.value; put("cg_point_" + S.ws, S.point); if (S.tab === "shelf") shelfView(); }
      else if (el.id === "cg-trip") { S.trip = el.value; put("cg_trip_" + S.ws, S.trip); }
      else if (el.id === "cg-weight") saveWeight(el.value);
      else if ((x = el.getAttribute("data-cg-sel"))) { S.issue.sel[x] = el.checked; issueSum(); }
      else if ((x = el.getAttribute("data-cg-pref"))) { X.set(x, el.checked); head(); }
    });
    document.addEventListener("keydown", function (e) {
      if (S && e.key === "Enter" && e.target.id === "cg-weight") { e.preventDefault(); e.target.blur(); if (!coarse()) $("#cg-code").focus(); }
    });
    document.addEventListener("input", function (e) {
      if (!inApp(e)) return;
      var el = e.target;
      if (el.id === "cg-paid") { S.issue.paid = el.value; S.issue.touched = true; return; }
      if (el.id === "cg-e-text") { $("#cg-e-n").textContent = t("cg_add_n", { n: parseRows(el.value).length }); return; }
      clearTimeout(typing);
      if (el.id === "cg-code" && S.tab === "scan" && S.mode === "issue") typing = setTimeout(function () { find(el.value.trim()); }, 220);
      else if (el.id === "cg-p-q") typing = setTimeout(function () { S.p.q = el.value.trim(); loadParcels(); }, 250);
      else if (el.id === "cg-c-q") typing = setTimeout(function () { S.cl.q = el.value.trim(); loadClients(); }, 250);
      else if (el.id === "cg-pick-q") pickTimer = typing = setTimeout(function () { pickList(el.value.trim()); }, 250);
    });
    X.listen(function () { return !!S && !$("#view-cargo").classList.contains("hidden"); }, function (code) { setup.used(); onCode(code); });
    window.addEventListener("online", flush);
    setInterval(function () { if (S && X.queue(S.ws).length && navigator.onLine !== false) flush(); }, 15000);
    setInterval(watchComing, 40000);
    document.addEventListener("visibilitychange", function () {
      if (!S) return;
      if (document.visibilityState === "hidden") { if (X.cameraOn()) toggleCamera(); } else refreshSoon();
    });
  }

  // me — ответ cargo_me()
  async function start(me) {
    S = fresh(me);
    bind();
    try { await loadHome(); await Promise.all([loadTrips(), hub.load()]); }
    catch (e) { S = null; throw e; }
    if (!MODES.some(function (m) { return m[0] === S.mode; })) S.mode = "arrive";
    document.body.classList.add("is-cargo");
    shell(); go(hub.on() ? "hub" : "scan");
    c.showView("cargo");
    U.scale.start(weigh, function (bad) { if (!S) return; if (bad) toast(t("csc_e"), "error"); scaleView(); var b = document.querySelector("#cg-s-scale .cg-bigcode b"), k = U.scale.state(); if (b && U.scale.on()) b.textContent = k.kg == null ? "…" : k.kg.toFixed(2) + " " + t("kg"); else if ($("#cg-s-scale")) $("#cg-s-scale").innerHTML = scaleSet(); });
    if (ula()) U.support.startPolling();   // цифра новых ответов в шапке
    flush();
  }

  U.cargo = {
    start: start, onLang: function () { if (S) { var open = $("#modal-cargo").classList.contains("open"); shell(); go(S.tab); if (open) settings(); } },
    _parse: parseRows
  };
})(window.ULA);
