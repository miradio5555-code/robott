// =====================================================
// ULA FACTORY — «МОИ ПОСЫЛКИ»: кабинет клиента. Без регистрации — ?my=1; с аккаунтом клиента (файл 96) — сразу после входа.
// Все карго (?k=), байеры (?c=) и отдельные заказы (?order=), чьи ссылки человек открывал, — на одном экране:
//   • дорога из Китая: каждая посылка — коробка на своём месте пути;
//   • код для выдачи на весь экран (работает и без интернета: последние данные лежат на устройстве);
//   • «Я иду» — пункт выдачи заранее достаёт посылки (cargo_coming, файл 95);
//   • что изменилось с прошлого раза.
// Без регистрации список ссылок хранится только на этом устройстве, с аккаунтом — ещё и в базе (client_links): один на всех устройствах.
// U.my для входа: whoami() → аккаунт или null, open(), enter(аккаунт), leave(), fromWork(), signedOut(), hasAccount(), adminList().
// Данные — теми же функциями по токену, что и страницы по ссылке.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core, $ = c.$, esc = c.esc, toast = c.toast;
  var KEY = "ula_my", CACHE = "ula_my_data", SEEN = "ula_my_seen", ROLE = "ula_role", ACC = "ula_client_acc";
  var STAGE = { expected: 0, new: 0, awaiting_payment: 0, purchasing: 0, cn: 1, china_warehouse: 1, transit: 2, in_transit: 2, arrived: 3, issued: 4, delivered: 4 };
  var LAB = ["expected", "cn", "transit", "arrived", "issued"];
  var acc = null, cargos = null, fx = null, noLink = false, on = false, S = { data: {}, old: false, lost: {}, busy: false, news: {}, scan: false };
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
    try { buyer = localStorage.getItem("ula_signed_in") === "1" && !hasAccount(); } catch (e) { /* ignore */ }
    if (!old && buyer && !on) return;
    if (old) old.name = name || old.name; else l.unshift({ k: k, t: t, name: name || "" });
    write(KEY, l.slice(0, 100));
    links();
  }
  function links() {
    var show = !on && !noLink && list().length > 0;
    c.$$("[data-my-link]").forEach(function (a) { a.classList.toggle("hidden", !show); });
  }

  // =====================================================
  //  АККАУНТ КЛИЕНТА (файл 96)
  // =====================================================
  function hasAccount() { try { return localStorage.getItem(ACC) === "1"; } catch (e) { return false; } }
  // null — не клиент (или база без файла 96); { error: true } — спросить не удалось
  async function whoami() {
    var want = "";
    try { want = sessionStorage.getItem("ula_account_type") || ""; } catch (e) { /* ignore */ }
    try {
      var r = await c.db().rpc("client_me");
      if (r.error) return r.error.code === "PGRST202" ? null : { error: true };
      if (r.data || want !== "client") return r.data || null;
      sessionStorage.removeItem("ula_account_type");
      return await open(true);   // регистрация клиента через Google
    } catch (e) { return { error: true }; }
  }
  // сделать вошедшего клиентом. Кабинет, где уже работали, база не отдаст (has_own_data) — тогда откроется он
  async function open(quiet) {
    var r = await c.db().rpc("client_open");
    if (!r.error) return r.data;
    if (/has_own_data/.test(r.error.message || "")) { if (!quiet) toast(t("tc_own"), "error"); return null; }
    if (!quiet) toast(t("error_generic"), "error");
    return { error: true };
  }
  async function leave() { var r = await c.db().rpc("client_to_work"); if (r.error) throw r.error; signedOut(); }
  async function fromWork(btn) {
    btn.disabled = true;
    try { var a = await open(); if (a && !a.error) { location.replace(location.pathname + "#/"); location.reload(); } } finally { btn.disabled = false; }
  }
  async function toWork(kind) {
    if (!window.confirm(t("tc_work_q"))) { U.cabinets.draft(null); return; }
    try {
      await leave();
      if (kind === "cargo") sessionStorage.setItem("ula_account_type", "cargo-now");
      location.replace(location.pathname + "#/"); location.reload();
    } catch (e) { console.error(e); toast(t("error_generic"), "error"); }
  }
  // вышел из аккаунта: его посылки на этом устройстве не остаются. Ссылки, которые не успели сохраниться в базе, не теряем
  function signedOut() {
    if (!hasAccount()) return;
    acc = null; on = false; S.data = {};
    try { [ACC, ROLE, CACHE, SEEN].forEach(function (k) { localStorage.removeItem(k); }); } catch (e) { /* ignore */ }
    write(KEY, list().filter(function (x) { return !x.s; }));
  }
  async function enter(a) {
    acc = a;
    try { localStorage.setItem(ACC, "1"); if (U.home) U.home.rememberSignedIn(); } catch (e) { /* ignore */ }
    take(a.links, true);
    U.home.rate().then(function (r) { fx = r; if (acc) render(); }, function () { /* без курса */ });
    await sync();
    await init();
    if (!list().some(function (x) { return x.k === "k"; })) rpc("cargo_list").then(function (r) { cargos = r; render(); }, function () { /* список не открылся — можно ввести код */ });
    // открыл плакат или ссылку карго, уже имея кабинет (js/cargoclient.js, initJoin)
    var code = "";
    try { code = sessionStorage.getItem("ula_join_cargo") || ""; sessionStorage.removeItem("ula_join_cargo"); } catch (e) { /* ignore */ }
    if (code) add(code);
  }
  // список из базы + ссылки этого устройства, которых в базе ещё нет (s — уже сохранена)
  function take(srv, first) {
    var has = {}; srv.forEach(function (x) { has[id(x)] = true; });
    var mine = list().filter(function (x) { return !has[id(x)] && (!first || !x.s); });
    write(KEY, mine.concat(srv.map(function (x) { return { k: x.k, t: x.t, name: x.name || "", s: 1 }; })).slice(0, 100));
  }
  async function sync() {
    if (!acc || !list().some(function (x) { return !x.s; })) return;
    try { take(await rpc("client_links_add", { p_links: list().map(function (x) { return { k: x.k, t: x.t, name: x.name || "" }; }) })); }
    catch (e) { console.warn("client links", e); }   // нет сети — сохраним в следующий раз
  }
  async function logout() { try { await sync(); } catch (e) { /* ignore */ } await c.db().auth.signOut(); signedOut(); location.href = location.pathname + "#/login"; location.reload(); }

  // администратор: сколько обычных клиентов и кто они. Их пустые кабинеты убираем из списка байеров
  async function adminList() {
    var el = $("#adm-clients"), r = await c.db().rpc("admin_clients");
    el.classList.toggle("hidden", !!r.error || !r.data);
    if (r.error || !r.data) return;
    var d = r.data;
    c.state.buyers = c.state.buyers.filter(function (w) { return d.hide.indexOf(w.id) === -1; });
    el.innerHTML = "<details><summary><b>" + esc(t("ac_t")) + "</b><span>" + esc(t("ac_n", { n: d.n, w: d.week })) + "</span></summary>" + (d.rows.length ? "<ul>" + d.rows.map(function (x) {
      return "<li><b>" + esc(x.name || t("ac_noname")) + "</b>" + (x.phone ? '<a href="tel:' + esc(x.phone) + '">' + esc(x.phone) + "</a>" : "<span></span>") + "<small>" + esc(day(x.at)) + ", " + esc(t("ac_links", { n: x.links })) + "</small></li>";
    }).join("") + "</ul>" : "<p>" + esc(t("ac_none")) + "</p>") + "</details>";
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
  // сколько платить этому карго: сама оплата — на его странице
  function owe(k) {
    var n = k.d.parcels.reduce(function (a, p) { return a + (p.status === "arrived" ? +p.due || 0 : 0); }, +k.d.debt || 0);
    return n > 0 ? '<a class="my-dl" href="' + esc(location.pathname) + "?k=" + esc(k.x.t) + '">' + I("wallet", 20) + "<span>" + esc(t("cpy_c_t") + ": " + c.money(n) + " " + (k.d.currency || "")) + "</span>" + I("chevron", 18) + "</a>" : "";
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
    if ($("#my-join")) return;   // человек записывается в карго — не сбиваем
    var keep = $("#my-code") ? $("#my-code").value : "", l = list(), all = items();
    el.classList.add("my");
    if (!l.length) el.innerHTML = '<div class="my-first"><div class="my-road"></div><h1>' + esc(acc && acc.name ? t("cp_hello", { name: acc.name }) : t("my_first")) + "</h1>" + "<p>" + esc(t("my_first_h")) + "</p></div>" + U.tryout.card() + pickHtml() + addHtml() + whereHtml() + rateHtml() + saveHtml() + foot();
    else {
      var ready = all.filter(function (p) { return p.stage === 3; }), way = all.filter(function (p) { return p.stage < 3; }), done = all.filter(function (p) { return p.stage === 4; });
      way.sort(function (a, b) { return b.stage - a.stage || String(a.eta || "9").localeCompare(String(b.eta || "9")); });
      done.sort(function (a, b) { return String(b.at || "").localeCompare(String(a.at || "")); });
      el.innerHTML = '<div class="my-hero"><h1>' + esc(t(ready.length ? "cp_ready" : way.length ? "cp_way" : S.busy ? "loading" : "my_none", { n: ready.length || way.length })) + "</h1>" +
          (S.old ? '<p class="my-old">' + I("clock", 18) + esc(t("my_old")) + "</p>" : "") +
          '<div class="my-road"></div></div>' + passes(l) + U.cargoPush.card(l.filter(function (x) { return x.k === "k"; }).map(function (x) { return x.t; })) +
        group(t("cp_g_ready"), ready) + group(t("cp_g_way"), way) +
        (done.length ? '<details class="my-done"><summary>' + esc(t("cp_g_done")) + " <span>" + done.length + "</span></summary>" + rows(done.slice(0, 60)) + "</details>" : "") +
        addHtml() + rateHtml() + sources(l) + saveHtml() + U.tryout.link() + foot();
    }
    if (acc) el.insertAdjacentHTML("afterbegin", '<div class="my-acc"><b>' + esc(list().length && acc.name || t("my_t")) + '</b><button type="button" class="link-btn" data-my="out">' + esc(t("logout")) + "</button></div>");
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
  // Мир, коробки и машины рисует js/road.js. Место: 0 — ждём, 2 — склад в Китае, 3 — в пути (по датам рейса), 4 — можно забирать.
  function place(arr) {
    var n = [0, 0, 0, 0, 0], trucks = [];
    arr.forEach(function (p) {
      if (p.stage > 3) return;
      n[[0, 2, 3, 4][p.stage]]++;
      if (p.stage !== 2) return;
      var a = +new Date(p.from), b = p.eta ? +new Date(p.eta + "T12:00") : NaN, k = (Date.now() - a) / Math.max(1, b - a);
      trucks.push(p.from && p.eta && isFinite(k) ? Math.max(0, Math.min(.98, k)) : .5);
    });
    trucks = trucks.filter(function (k, i) { return trucks.every(function (q, j) { return j >= i || Math.abs(q - k) > .12; }); });   // едут вместе — одна машина
    return { n: n, trucks: trucks };
  }
  function drive(anim) {
    var el = $(".my-road"), p = place(items()), n = p.n;
    if (el) U.road.parcels(el, { n: n, trucks: p.trucks, names: [t("my_s0"), null, t("cg_china"), t("cg_st_transit"), t("my_s3")],
      label: t("my_road", { a: n[0] + n[2], b: n[3], c: n[4] }) }, anim);
  }

  // страна → город → пункт выдачи: сразу код и адрес склада (файлы 107, 109)
  var land = null;
  function lands() {
    var l = cargos.map(function (x) { return x.country || ""; }).filter(function (v, i, a) { return v && a.indexOf(v) === i; });
    if (land === null || (land && l.indexOf(land) < 0)) {   // страну человека угадываем по телефону или часам
      var z = ""; try { z = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { /* ignore */ }
      var g = c.countryByPhone(acc.phone) || { "Asia/Bishkek": "KG", "Asia/Almaty": "KZ", "Asia/Tashkent": "UZ", "Asia/Dushanbe": "TJ", "Europe/Moscow": "RU" }[z] || "";
      land = l.length > 1 && l.indexOf(g) >= 0 ? g : "";
    }
    return l;
  }
  function pickHtml() {
    if (!acc || !cargos || !cargos.length) return "";
    var l = lands();
    return '<section class="cp-card my-pick"><h2>' + esc(t("uc_t")) + "</h2><p>" + esc(t("uc_h")) + "</p>" +
      (l.length > 1 ? '<div class="chips my-lands" role="group" aria-label="' + esc(t("join_country")) + '">' + [""].concat(l).map(function (k) { return '<button type="button" class="chip' + (k === land ? " active" : "") + '" aria-pressed="' + (k === land) + '" data-my="land" data-id="' + esc(k) + '">' + esc(k ? c.countryFlag(k) + " " + c.countryName(k) : t("filter_all")) + "</button>"; }).join("") + "</div>" : "") +
      (cargos.length > 6 ? '<input id="my-pick-q" type="search" autocomplete="off" placeholder="' + esc(t("uc_find")) + '" aria-label="' + esc(t("uc_find")) + '">' : "") + '<div class="my-pick-l">' + pickRows("") + "</div></section>";
  }
  function pickRows(q) {
    q = q.trim().toLowerCase();
    var l = [];
    cargos.forEach(function (x) {
      if (land && !q && x.country !== land) return;   // поиск — по всем странам
      x.points.forEach(function (p) { if (!q || [x.name, p.city, p.name, p.address, x.country ? c.countryName(x.country) : ""].join(" ").toLowerCase().indexOf(q) >= 0) l.push({ x: x, p: p, city: p.city || p.name }); });
    });
    l.sort(function (a, b) { return a.city.localeCompare(b.city); });
    return l.slice(0, 40).map(function (r) {
      return '<button type="button" class="my-pick-r" data-my="pick" data-id="' + esc(r.x.code + "|" + (r.p.id || "")) + '">' + I("pin", 20) + "<span><b>" + esc(r.city) + "</b><small>" + esc([r.x.name, r.p.name !== r.city ? r.p.name : "", r.p.address].filter(Boolean).join(", ")) + "</small></span>" + I("chevron", 18) + "</button>";
    }).join("") || "<p>" + esc(t("uc_none")) + "</p>";
  }
  // запись в карго из кабинета: имя и телефон уже есть, остаётся подтвердить
  function joinCard(code, d, after, point) {
    var pts = (d.points || []).filter(function (p) { return !point || p.id === point; });
    var old = $("#my-join"); if (old) old.remove();
    (after || $(".my-add")).insertAdjacentHTML("afterend", '<form id="my-join" class="cp-card my-join" novalidate data-code="' + esc(code) + '" data-point="' + esc(point || "") + '"><h2>' + esc(d.name) + "</h2><p>" + esc(pts.map(function (p) { return [p.city !== p.name ? p.city : "", p.name, p.address].filter(Boolean).join(", "); }).slice(0, 3).join("; ")) + '</p><label class="field"><span>' + esc(t("join_phone")) + '</span><input id="my-join-p" type="tel" inputmode="tel" autocomplete="tel" maxlength="30" value="' + esc(acc.phone || "") + '"></label><p class="my-note">' + esc(t("uc_share")) + '</p><button type="submit" class="btn btn-primary">' + esc(t("uc_join")) + "</button></form>");
    $("#my-join").scrollIntoView({ block: "center", behavior: "smooth" });
  }
  async function join(form) {
    var b = form.querySelector("button"), p = $("#my-join-p").value.trim();
    if (p.replace(/\D/g, "").length < 9) { toast(t("cp_e_bad_phone"), "error"); $("#my-join-p").focus(); return; }
    b.disabled = true;
    var arg = { p_code: form.getAttribute("data-code"), p_phone: p }, pt = form.getAttribute("data-point");
    if (pt) arg.p_point = pt;
    try { location.href = "?k=" + (await rpc("cargo_join_me", arg)).token; }
    catch (e) {
      b.disabled = false;
      var m = /exists|bad_phone|too_many/.exec((e && e.message) || "");
      toast(t(m ? "cp_e_" + m[0] : U.cargoScan.isNetErr(e) ? "cg_e_net" : "error_generic"), "error");
    }
  }

  // ---------- коды для выдачи ----------
  function passes(l) {
    var ks = l.filter(function (x) { return x.k === "k" && S.data[id(x)]; }).map(function (x) { return { x: x, d: S.data[id(x)], n: S.data[id(x)].parcels.filter(function (p) { return p.status === "arrived"; }).length }; });
    ks.sort(function (a, b) { return b.n - a.n; });
    if (!ks.length) return "";
    return '<section class="my-passes' + (ks.length > 1 ? " many" : "") + '" aria-label="' + esc(t("my_passes")) + '">' + ks.map(function (k) {
      return '<article class="my-pass' + (k.n ? " is-ready" : "") + '"><button type="button" class="my-pass-b" data-my="pass" data-id="' + esc(k.x.t) + '"><span>' + esc(k.d.cargo) + "</span><b>" + esc(k.d.code) + "</b><small>" + I("qr", 18) + esc(t("my_show")) + "</small></button>" + (k.n ? (k.d.delivery ? "" : comingHtml(k.d, k.x.t)) + owe(k) + (k.d.delivery || k.d.delivery_on ? '<a class="my-dl" href="' + esc(location.pathname) + "?k=" + esc(k.x.t) + '">' + I("truck", 20) + "<span>" + esc(t(!k.d.delivery ? "cdv_c_t" : k.d.delivery.status === "out" ? "cdv_c_out" : "cdv_c_new")) + "</span>" + I("chevron", 18) + "</a>" : "") : "") + "</article>";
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
    el.innerHTML = "<p>" + esc(d.cargo) + "</p><b>" + esc(d.code) + "</b><span>" + esc(d.name) + '</span><div class="my-full-qr">' + (window.qrcode ? U.tools.qrSvg(full) : "") + '</div><div class="my-full-bar">' + U.barcode.svg(d.code, { height: 60 }) + "</div>" + (d.pin && d.parcels.some(function (q) { return q.status === "arrived"; }) ? '<p class="cp-pin"><span>' + esc(t("cp_pin")) + "</span><b>" + esc(d.pin) + "</b></p>" : "") + '<button type="button" class="btn" data-my="close">' + esc(t("close")) + "</button>";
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
    }).join("") + '<p class="my-note">' + esc(t(acc ? "my_note_acc" : "my_note")) + "</p></section>";
  }
  function whereHtml() {
    return '<section class="cp-card my-where"><h2>' + esc(t("mw_t")) + "</h2><dl><dt>" + esc(t("mw_1")) + "</dt><dd>" + esc(t("mw_1d")) + "</dd><dt>" + esc(t("mw_2")) + "</dt><dd>" + esc(t("mw_2d")) + "</dd></dl></section>";
  }
  function rateHtml() {
    return fx ? '<section class="cp-card my-rate"><p>' + esc(t("lp_rate_h")) + "<b>1 ¥ = " + esc(fx.rate) + " " + esc(t("fx_som_short")) + "</b></p>" + (fx.url ? '<a class="btn" href="' + esc(fx.url) + '">' + esc(t("lp_rate_cta")) + "</a>" : "") + "</section>" : "";
  }
  // без аккаунта: предложить сохранить список
  function saveHtml() {
    return acc ? "" : '<section class="cp-card my-save"><h2>' + esc(t("ms_t")) + "</h2><p>" + esc(t("ms_h")) + '</p><a class="btn btn-primary" href="./#/join">' + esc(t("hc_join")) + '</a><a class="link-btn" href="./#/login">' + esc(t("login_btn")) + "</a></section>";
  }
  function foot() {
    return acc ? '<details class="my-foot my-work"><summary>' + esc(t("my_work")) + "</summary><p>" + esc(t("tc_work_h")) + '</p><button type="button" class="btn" data-my="buyer">' + esc(t("jk_buyer")) + '</button><button type="button" class="btn" data-my="cargo">' + esc(t("jk_cargo")) + "</button></details>"
      : '<p class="my-foot"><a href="./#/business">' + esc(t("my_work")) + "</a></p>";
  }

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
        var pub = await rpc("cargo_public", { p_code: p.cargo });
        stopScan();
        if (!pub) toast(t("shc_e"), "error"); else if (acc && pub.open) joinCard(p.cargo, pub); else location.href = "?cargo=" + p.cargo + (acc ? "&as=guest" : "");
        return;
      }
      var tryIt = p.any ? ["k", "c", "order"].map(function (k) { return { k: k, t: p.any }; }) : [p];
      for (var i = 0; i < tryIt.length; i++) {
        var d = await fetchOne(tryIt[i]).catch(function (e) { if (tryIt.length > 1 && !U.cargoScan.isNetErr(e)) return null; throw e; });
        if (d) {
          S.data[id(tryIt[i])] = d;
          remember(tryIt[i].k, tryIt[i].t, nameOf(tryIt[i], d));
          await sync();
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
    else if (a === "land") { land = x; var old = $("#my-join"); if (old) old.remove(); render(); }
    else if (a === "pick") { var xx = x.split("|"), k = cargos.filter(function (q) { return q.code === xx[0]; })[0]; if (k) joinCard(k.code, k, b.closest("section"), xx[1]); }
    else if (a === "out") { b.disabled = true; logout().catch(function () { b.disabled = false; toast(t("error_generic"), "error"); }); }
    else if (a === "buyer" || a === "cargo") toWork(a);
    else if (a === "del") {
      if (!window.confirm(t("my_del_q"))) return;
      var gone = list().filter(function (q) { return id(q) === x; })[0];
      if (acc && gone) rpc("client_link_remove", { p_kind: gone.k, p_token: gone.t }).catch(function () { toast(t("cg_e_net"), "error"); });
      write(KEY, list().filter(function (q) { return id(q) !== x; })); delete S.data[x]; write(CACHE, S.data); render();
    }
  });
  document.addEventListener("submit", function (e) { if (e.target.id === "my-form") { e.preventDefault(); add($("#my-code").value); } else if (e.target.id === "my-join") { e.preventDefault(); join(e.target); } });
  document.addEventListener("input", function (e) { if (e.target.id === "my-pick-q") $(".my-pick-l").innerHTML = pickRows(e.target.value); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && $("#my-full")) closePass(); });
  document.addEventListener("visibilitychange", function () {
    if (!on) return;
    if (document.visibilityState === "hidden") stopScan(); else if (!S.busy) load();
  });

  U.my = { whoami: whoami, open: open, enter: enter, leave: leave, toWork: toWork, fromWork: fromWork, signedOut: signedOut, hasAccount: hasAccount, adminList: adminList, init: init, active: function () { return on; }, render: render, remember: remember, links: links, comingHtml: comingHtml, _parse: parse, _place: place };
})(window.ULA);
