// =====================================================
// ULA FACTORY — КАРГО: страницы снаружи приложения.
//   ?k=ТОКЕН      — страница клиента карго: его посылки, код и QR для выдачи, адрес склада в Китае, Telegram
//   ?cargo=КОД    — клиент записывается в карго сам
//   «Моё карго»   — карточка у байера в разделе «Партии»: подключить карго по коду
//   регистрация: клиент, байер или карго, и перевод пустого кабинета в карго после входа через Google
// Первые две работают без входа и без supabase.js (miniClient в app.js); доступ — только функции базы по токену.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core, $ = c.$, $$ = c.$$, esc = c.esc, toast = c.toast;
  function I(n, s) { return U.icon(n, s || 20); }
  var ST = ["expected", "cn", "transit", "arrived", "issued"];

  // =====================================================
  //  СТРАНИЦА КЛИЕНТА
  // =====================================================
  var pg = { kind: "", token: "", code: "", data: null, state: "loading", tg: { bot: null, on: false, opened: false }, busy: false };

  function sum(n) { return c.money(n || 0) + " " + (pg.data.currency || ""); }
  function day(s) { return s ? c.fmtDate(new Date(s).toLocaleDateString("sv")) : ""; }
  function err(e) {
    var m = /taken|too_many|bad_track|bad_name|bad_phone|exists|delivery_out/.exec(String((e && e.message) || ""));
    toast(t(m ? "cp_e_" + m[0] : "error_generic"), "error");
    if (!m) console.error(e);
  }
  async function call(name, args) { var r = await c.db().rpc(name, args); if (r.error) throw r.error; return r.data; }

  async function initClient(token) {
    c.showView("cargopub");
    pg.kind = "client"; pg.token = String(token || "").toLowerCase();
    render();
    await load();
    if (pg.state === "ok") { askTg("cargo_client_info"); U.tools.loadQr().then(render, function () { /* останется штрих-код */ }); }
  }
  async function load() {
    try {
      var good = /^[a-f0-9]{32}$/.test(pg.token), info = good ? call("cargo_pay_info", { p_token: pg.token }).catch(function () { return null; }) : null;   // оплата — файл 108
      pg.data = good ? await call("cargo_client_page", { p_token: pg.token }) : null;
      pg.pay = await info;
      pg.state = pg.data ? "ok" : "none";
      if (pg.data) U.my.remember("k", pg.token, pg.data.cargo);
    } catch (e) { console.error(e); if (!pg.data) pg.state = "error"; }
    render();
  }
  async function initJoin(code) {
    // есть кабинет клиента — записываем оттуда, со своим кодом (файл 107)
    if (U.my.hasAccount() && !/[?&]as=guest/.test(location.search)) {
      try { sessionStorage.setItem("ula_join_cargo", String(code || "")); location.replace(location.pathname + "#/"); return; } catch (e) { /* память закрыта — обычная запись */ }
    }
    c.showView("cargopub");
    pg.kind = "join"; pg.code = String(code || "").toUpperCase();
    render();
    try { pg.data = await call("cargo_public", { p_code: pg.code }); pg.state = pg.data ? "ok" : "none"; }
    catch (e) { console.error(e); pg.state = "error"; }
    render();
  }

  function render() {
    var el = $("#cargopub-content");
    if (!el) return;
    if (pg.state === "loading") { el.innerHTML = '<div class="state-box">' + esc(t("loading")) + "</div>"; return; }
    if (pg.state !== "ok") { el.innerHTML = '<div class="state-box"><strong>' + esc(t(pg.state === "none" ? "cp_nopage" : "cp_err")) + "</strong><p>" + esc(t(pg.state === "none" ? "cp_nopage_h" : "cp_err_h")) + "</p></div>"; return; }
    // не терять то, что человек уже набрал
    var keep = {};
    $$("input", el).forEach(function (i) { if (i.id) keep[i.id] = i.value; });
    el.innerHTML = pg.kind === "join" ? joinHtml() : clientHtml();
    if (pg.kind !== "join") solid();
    Object.keys(keep).forEach(function (k) { var i = document.getElementById(k); if (i && keep[k]) i.value = keep[k]; });
  }

  function pointsHtml(list) {
    return list.map(function (p) { return '<p class="cp-point">' + I("pin", 20) + "<span><b>" + esc(p.name) + "</b>" + esc([p.city !== p.name ? p.city : "", p.address, p.hours].filter(Boolean).join(", ")) + (p.phone ? '<a href="tel:' + esc(p.phone) + '">' + esc(p.phone) + "</a>" : "") + "</span></p>"; }).join("");
  }
  function joinHtml() {
    var d = pg.data;
    return '<div class="cp-head"><p>' + esc(t("cp_join_sub")) + "</p><h1>" + esc(d.name) + "</h1></div>" +
      (d.open ? '<form id="cp-join" class="cp-card" novalidate><label class="field"><span>' + esc(t("join_name")) + '</span><input id="cp-name" type="text" autocomplete="name" maxlength="120"></label><label class="field"><span>' + esc(t("join_phone")) + '</span><input id="cp-phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="24" placeholder="+___ ___ ___ ___"></label><button class="btn btn-primary btn-block" type="submit">' + esc(t("cp_join_btn")) + '</button><p class="fine-print">' + esc(t("cp_join_h")) + "</p></form>"
        : '<div class="cp-card"><p>' + esc(t("cp_join_off")) + "</p>" + (d.phone ? '<a class="btn btn-primary" href="tel:' + esc(d.phone) + '">' + esc(d.phone) + "</a>" : "") + "</div>") +
      '<section class="cp-card">' + pointsHtml(d.points) + "</section>";
  }

  function clientHtml() {
    var d = pg.data, ready = d.parcels.filter(function (p) { return p.status === "arrived"; }), act = d.parcels.filter(function (p) { return p.status !== "issued" && p.status !== "arrived"; }), done = d.parcels.filter(function (p) { return p.status === "issued"; });
    var due = ready.reduce(function (a, p) { return a + (+p.due || 0); }, 0) + (+d.debt || 0);
    var pts = d.points.filter(function (p) { return ready.some(function (r) { return r.point_id === p.id; }); });
    var qr = window.qrcode ? U.tools.qrSvg(location.origin + location.pathname.replace(/index\.html$/, "") + "?k=" + pg.token) : "";
    var cna = U.cnAddr.make({ raw: d.cn_raw || d.cn_address, phone: d.cn_phone, code: d.code, name: d.name });
    var cn = (d.cn_address ? '<section class="cp-card cn-card"><h2>' + esc(t("cp_cn_t")) + "</h2><p>" + esc(t("cp_cn_h")) + "</p>" + U.cnAddr.html(cna) + "</section>" + U.cnGuide.html(cna, d.code, !d.parcels.length) : "");
    return '<div class="cp-head"><p>' + esc(d.cargo) + "</p><h1>" + esc(t(ready.length ? "cp_ready" : act.length ? "cp_way" : "cp_hello", { n: ready.length || act.length, name: d.name })) + "</h1></div>" +
      '<div class="cp-3d" id="cp-3d"></div>' +
      '<section class="cp-pass' + (ready.length ? " is-ready" : "") + '"><div class="cp-pass-l"><small>' + esc(t("cp_code")) + "</small><b>" + esc(d.code) + "</b><p>" + esc(d.name) + "</p>" + (due > 0 ? '<p class="cp-due">' + esc(t("cp_due", { n: sum(due) })) + "</p>" : "") + '</div><div class="cp-pass-r">' + qr + "</div>" +
        '<div class="cp-pass-b">' + U.barcode.svg(d.code, { height: 44 }) + "<small>" + esc(t("cp_show")) + "</small></div>" + (ready.length && d.pin ? '<p class="cp-pin"><span>' + esc(t("cp_pin")) + "</span><b>" + esc(d.pin) + "</b></p>" : "") + (ready.length ? pointsHtml(pts.length ? pts : d.points) + (d.delivery ? "" : U.my.comingHtml(d, pg.token)) : "") + "</section>" + (ready.length ? deliveryHtml(d) : "") + U.payCard({ info: pg.pay, sum: sum, open: pg.payOpen, qr: pg.payQr }) +
      (act.length || ready.length || done.length ? "" : U.tryout.card() + cn) +   // новому клиенту первым делом нужен адрес склада
      '<form id="cp-add" class="cp-card cp-add" novalidate><h2>' + esc(t("cp_add_t")) + "</h2><p>" + esc(t("cp_add_h")) + '</p><div class="cp-add-r"><input id="cp-track" type="text" autocapitalize="characters" autocorrect="off" spellcheck="false" autocomplete="off" maxlength="6000" placeholder="' + esc(t("cp_track_ph")) + '" aria-label="' + esc(t("cp_track_ph")) + '"><input id="cp-title" type="text" autocomplete="off" maxlength="160" placeholder="' + esc(t("cp_title_ph")) + '" aria-label="' + esc(t("cp_title_ph")) + '"><button type="submit" class="btn btn-primary">' + esc(t("cp_add_btn")) + "</button></div></form>" +
      U.cargoPush.card([pg.token]) + tgHtml() +
      (act.length || ready.length ? '<div class="my-road cp-road" id="cp-road"></div>' : "") +
      group(t("cp_g_ready"), ready) + group(t("cp_g_way"), act) + group(t("cp_g_done"), done) +
      (act.length || ready.length || done.length ? cn : "") +
      (ready.length ? "" : '<section class="cp-card"><h2>' + esc(t("cp_points")) + "</h2>" + pointsHtml(d.points) + "</section>");
  }
  // 3D: коробка с кодом клиента (пришла — открывается) и дорога с его посылками (js/scene3d.js)
  function solid() {
    var d = pg.data, el = $("#cp-3d"), road = $("#cp-road"), n = [0, 0, 0, 0, 0], tr = [], ready;
    if (!el || !d) return;
    d.parcels.forEach(function (p) {
      var i = { expected: 0, cn: 2, transit: 3, arrived: 4 }[p.status]; if (i == null) return;
      n[i]++; if (i !== 3) return;
      var a = +new Date(p.sent_at), b = p.eta ? +new Date(p.eta + "T12:00") : NaN, k = (Date.now() - a) / Math.max(1, b - a); k = isFinite(k) && p.sent_at ? Math.max(0, Math.min(.98, k)) : .5;
      if (tr.every(function (q) { return Math.abs(q - k) > .12; })) tr.push(k);
    });
    ready = n[4] > 0;
    if (!U.scene3d || !U.scene3d.parcel(el, { code: d.code, name: d.name, cargo: d.cargo, open: ready, label: t("w3_box", { n: d.code }) }, function () { el.remove(); })) el.remove();
    if (road) U.road.parcels(road, { n: n, trucks: tr, names: [t("my_s0"), null, t("cg_china"), t("cg_st_transit"), t("my_s3")], label: t("my_road", { a: n[0] + n[2], b: n[3], c: n[4] }) });
  }
  // вставили текст с несколькими номерами: добавляем все, по одному
  async function addMany(l) {
    var ok = 0, was = 0, bad = [];
    for (var i = 0; i < Math.min(l.length, 60); i++) {
      try { if (await call("cargo_client_add", { p_token: pg.token, p_track: l[i], p_title: null }) === "known") was++; else ok++; }
      catch (e) { if (U.cargoScan.isNetErr(e)) { bad = bad.concat(l.slice(i)); break; } bad.push(l[i]); }
    }
    $("#cp-track").value = bad.join(" ");   // что не добавилось, остаётся в поле
    toast([t("cp_many", { n: ok }), was ? t("cp_many_was", { n: was }) : "", bad.length ? t("cp_many_bad", { n: bad.length }) : ""].filter(Boolean).join(" "), ok || was ? "ok" : "error");
    await load();
  }
  // ---------- доставка до двери ----------
  function deliveryHtml(d) {
    var x = d.delivery;
    if (x && x.status === "out") return '<section class="cp-card cp-dl on">' + I("truck", 28) + "<div><h2>" + esc(t("cdv_c_out")) + "</h2><p>" + esc(x.address) + "</p>" + (+x.fee ? "<p>" + esc(t("cdv_c_fee", { n: sum(x.fee) })) + "</p>" : "") + "</div></section>";
    if (x && !pg.dlEdit) return '<section class="cp-card cp-dl">' + I("check", 28) + "<div><h2>" + esc(t("cdv_c_new")) + "</h2><p>" + esc(x.address) + "</p>" + (+x.fee ? "<p>" + esc(t("cdv_c_fee", { n: sum(x.fee) })) + "</p>" : "") + '<p class="cp-dl-a"><button type="button" class="btn btn-ghost btn-sm" data-cp="dl-edit">' + esc(t("cdv_c_edit")) + '</button><button type="button" class="btn btn-ghost btn-sm" data-cp="dl-off">' + esc(t("cdv_c_off")) + "</button></p></div></section>";
    if (!d.delivery_on) return "";
    if (!x && !pg.dlEdit) return '<section class="cp-card cp-dl">' + I("truck", 28) + "<div><h2>" + esc(t("cdv_c_t")) + "</h2><p>" + esc(+d.delivery_fee ? t("cdv_c_fee", { n: sum(d.delivery_fee) }) : t("cdv_c_free")) + '</p></div><button type="button" class="btn btn-primary" data-cp="dl-edit">' + esc(t("cdv_c_btn")) + "</button></section>";
    x = x || { address: "", phone: d.my_phone, note: "" };
    return '<form id="cp-dl" class="cp-card cp-dl-f" novalidate><h2>' + esc(t("cdv_c_t")) + "</h2><p>" + esc(+(x.fee != null ? x.fee : d.delivery_fee) ? t("cdv_c_fee", { n: sum(x.fee != null ? x.fee : d.delivery_fee) }) : t("cdv_c_free")) + "</p>" +
      '<label class="field"><span>' + esc(t("cdv_c_addr")) + '</span><input id="cp-dl-a" type="text" autocomplete="street-address" maxlength="300" value="' + esc(x.address) + '" placeholder="' + esc(t("cdv_c_addr_ph")) + '"></label>' +
      '<label class="field"><span>' + esc(t("join_phone")) + '</span><input id="cp-dl-p" type="tel" inputmode="tel" autocomplete="tel" maxlength="30" value="' + esc(x.phone || "") + '"></label>' +
      '<label class="field"><span>' + esc(t("cdv_c_note")) + '</span><input id="cp-dl-n" type="text" maxlength="300" value="' + esc(x.note || "") + '" placeholder="' + esc(t("cdv_c_note_ph")) + '"></label>' +
      '<div class="cp-dl-a"><button type="submit" class="btn btn-primary">' + esc(t("cdv_c_send")) + '</button><button type="button" class="btn btn-ghost" data-cp="dl-close">' + esc(t("cancel")) + "</button></div></form>";
  }
  function photosHtml(p) {
    var l = p.photos || [];
    return l.length ? '<div class="cg-photos">' + l.map(function (x, i) {
      return '<span><button type="button" data-ph="' + esc(l.join("|")) + '" data-i="' + i + '" aria-label="' + esc(t("ph_open", { n: i + 1 })) + '"><img src="' + esc(c.db().storage.from("cargo-photos").getPublicUrl(x.replace(/_m\.(webp|jpg)$/, "_t.jpg")).data.publicUrl) + '" alt="" loading="lazy" width="96" height="96"></button></span>';
    }).join("") + "</div>" : "";
  }
  function group(title, list) {
    if (!list.length) return "";
    return '<section class="cp-list"><h2>' + esc(title) + " <span>" + list.length + "</span></h2>" + list.map(function (p) {
      var step = ST.indexOf(p.status), at = p.issued_at || p.arrived_at || p.sent_at || p.cn_at || p.created_at;
      return '<article class="cp-parcel"><div class="cp-parcel-h"><b>' + esc(p.title || p.track) + "</b>" + (p.due > 0 ? "<em>" + esc(sum(p.due)) + "</em>" : "") + "</div>" + (p.title ? "<small>" + esc(p.track) + (p.weight ? ", " + esc(c.money(p.weight) + " " + t("kg")) : "") + "</small>" : p.weight ? "<small>" + esc(c.money(p.weight) + " " + t("kg")) + "</small>" : "") +
        photosHtml(p) + '<ol class="cp-steps" aria-label="' + esc(t("cg_st_" + p.status)) + '">' + ST.map(function (s, i) { return '<li class="' + (i <= step ? "on" : "") + (i === step ? " now" : "") + '"></li>'; }).join("") + "</ol>" +
        '<p class="cp-now"><b>' + esc(t("cg_st_" + p.status)) + "</b><span>" + esc(p.status === "transit" && p.eta ? t("cg_tr_eta", { d: c.fmtDate(p.eta) }) : day(at)) + "</span>" + (p.status === "expected" ? '<button type="button" class="link-btn" data-cp="del" data-id="' + esc(p.id) + '">' + esc(t("remove")) + "</button>" : "") + "</p>" + (p.free_until ? '<p class="cp-store' + (p.storage > 0 ? " on" : "") + '">' + esc(p.storage > 0 ? t("cp_store_n", { n: sum(p.storage) }) : t("cp_store_free", { d: c.fmtDate(p.free_until), n: sum(pg.data.store_fee) })) + "</p>" : "") + "</article>";
    }).join("") + "</section>";
  }

  // ---------- Telegram ----------
  function tgHtml() {
    var g = pg.tg;
    if (!g.bot) return "";
    if (g.on) return '<section class="cp-card cp-tg on">' + I("check", 22) + "<p>" + esc(t("cp_tg_on")) + '</p><button type="button" class="link-btn" data-cp="tg-off">' + esc(t("cp_tg_off")) + "</button></section>";
    return '<section class="cp-card cp-tg">' + I("bell", 22) + "<p><b>" + esc(t("cp_tg_t")) + "</b>" + esc(t(g.opened ? "cp_tg_back" : "cp_tg_h")) + "</p>" + (g.opened ? '<button type="button" class="btn btn-primary" data-cp="tg-check">' + esc(t("cp_tg_check")) + "</button>"
      : '<a class="btn btn-primary" data-cp="tg-open" target="_blank" rel="noopener" href="https://t.me/' + esc(g.bot) + "?start=k" + esc(pg.token) + '">' + esc(t("cp_tg_btn")) + "</a>") + "</section>";
  }
  async function askTg(action, quiet) {
    if (pg.busy) return;
    pg.busy = true;
    try {
      var r = await c.db().functions.invoke("telegram-notify", { body: { action: action, token: pg.token } }), d = (r && r.data) || {};
      if (d.ok) {
        if (action === "cargo_client_info") pg.tg.bot = d.bot;
        pg.tg.on = !!d.subscribed;
        if (action !== "cargo_client_info") { pg.tg.opened = false; toast(t(pg.tg.on ? "cp_tg_done" : "cp_tg_offed"), "ok"); }
        render();
      } else if (!quiet && action !== "cargo_client_info") toast(t("cp_tg_e"), "error");
    } catch (e) { if (!quiet && action !== "cargo_client_info") toast(t("cp_tg_e"), "error"); }
    pg.busy = false;
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState !== "visible" || pg.kind !== "client" || pg.state !== "ok") return;
    if (pg.tg.opened && !pg.tg.on) askTg("cargo_client_connect", true);
    load();   // вернулись на страницу — показать свежие статусы
  });

  document.addEventListener("submit", async function (e) {
    if (e.target.id !== "cp-add" && e.target.id !== "cp-join" && e.target.id !== "cp-dl" && e.target.id !== "cp-pay-f") return;
    e.preventDefault();
    var b = e.target.querySelector("[type=submit]");
    b.disabled = true;
    try {
      if (e.target.id === "cp-join") {
        var r = await call("cargo_join", { p_code: pg.code, p_name: $("#cp-name").value.trim(), p_phone: c.cleanPhone($("#cp-phone").value) });
        location.replace(location.pathname + "?k=" + r.token);
        return;
      }
      if (e.target.id === "cp-pay-f") {
        var n = c.parseNum($("#cp-pay-s").value);
        if (!(n > 0)) { $("#cp-pay-s").focus(); toast(t("cg_e_bad_payment"), "error"); return; }
        pg.pay = await call("cargo_pay_claim", { p_token: pg.token, p_amount: n, p_sender: $("#cp-pay-w").value.trim() || null });
        pg.payOpen = pg.payQr = false; toast(t("cpy_c_sent"), "ok"); render();
        return;
      }
      if (e.target.id === "cp-dl") {
        var f = e.target.elements;
        if (f["cp-dl-a"].value.trim().length < 3) { f["cp-dl-a"].focus(); toast(t("cdv_c_e"), "error"); return; }
        await call("cargo_delivery_ask", { p_token: pg.token, p_address: f["cp-dl-a"].value, p_phone: f["cp-dl-p"].value, p_note: f["cp-dl-n"].value });
        pg.dlEdit = false; toast(t("cdv_c_ok"), "ok");
        await load();
        return;
      }
      var tr = $("#cp-track").value;
      if (!tr.trim()) { $("#cp-track").focus(); return; }
      var many = U.cnGuide.tracks(tr);
      if (many.length > 1) return await addMany(many);
      if (many.length === 1 && /\s/.test(tr.trim())) tr = many[0];   // вставили сообщение, а не номер
      var res = await call("cargo_client_add", { p_token: pg.token, p_track: tr, p_title: $("#cp-title").value.trim() || null });
      $("#cp-track").value = ""; $("#cp-title").value = "";
      toast(t("cp_add_" + res), "ok");
      await load();
    } catch (x) { err(x); } finally { b.disabled = false; }
  });
  document.addEventListener("click", async function (e) {
    var b = e.target.closest && e.target.closest("[data-cp]");
    if (!b) return;
    var a = b.getAttribute("data-cp");
    if (a === "tg-open") { pg.tg.opened = true; setTimeout(render, 300); }
    else if (a === "tg-check") askTg("cargo_client_connect");
    else if (a === "tg-off") askTg("cargo_client_disconnect");
    else if (a === "del") { if (!window.confirm(t("cg_del_q"))) return; try { await call("cargo_client_remove", { p_token: pg.token, p_id: b.getAttribute("data-id") }); load(); } catch (x) { err(x); } }
    else if (a === "dl-edit") { pg.dlEdit = true; render(); document.querySelector("#cp-dl input").focus(); }
    else if (a === "dl-close") { pg.dlEdit = false; render(); }
    else if (a === "dl-off") { if (!window.confirm(t("cdv_c_off_q"))) return; try { await call("cargo_delivery_cancel", { p_token: pg.token }); } catch (x) { err(x); } load(); }
    else if (a === "pay-go") { pg.payOpen = true; setTimeout(render, 300); }   // вернётся из банка — форма уже открыта
    else if (a === "pay-done") { pg.payOpen = true; render(); $("#cp-pay-w").focus(); }
    else if (a === "pay-qr") { pg.payQr = true; render(); }
    else if (a === "pay-copy") { if (await c.copyText(String(pg.pay.owe))) toast(t("cg_copied"), "ok"); }
    else if (a === "pay-off") { if (!window.confirm(t("cpy_c_off_q"))) return; try { pg.pay = await call("cargo_pay_claim", { p_token: pg.token, p_amount: null }); render(); } catch (x) { err(x); } }
    else if (a === "link") linkAdd();
    else if (a === "unlink") linkRemove(b.getAttribute("data-id"));
  });

  // =====================================================
  //  У БАЙЕРА: «МОЁ КАРГО» (раздел «Партии»)
  // =====================================================
  async function openLinks() {
    var el = $("#sh-mycargo"), ws = c.state.ws;
    if (!el || !ws) return;
    var r = await c.db().rpc("cargo_links_list", { p_ws: ws.id });
    if (r.error) { el.innerHTML = ""; return; }   // база без файла 95
    links(r.data || []);
  }
  function links(list) {
    var el = $("#sh-mycargo"), can = c.state.myRole === "owner" && !c.state.readOnly;
    if (!list.length && !can) { el.innerHTML = ""; return; }
    el.innerHTML = '<section class="shc"><div class="shc-h">' + I("truck", 24) + "<div><h2>" + esc(t("shc_t")) + "</h2><p>" + esc(t(list.length ? "shc_h_on" : "shc_h")) + "</p></div></div>" +
      list.map(function (x) {
        var p = x.points[0] || {};
        return '<div class="shc-row"><span><b>' + esc(x.name) + "</b><small>" + esc([p.city || p.name, p.address, p.hours, x.phone].filter(Boolean).join(", ")) + "</small></span><em>" + esc(t("shc_n", { n: x.n })) + "</em>" + (can ? '<button type="button" class="btn btn-ghost btn-sm" data-cp="unlink" data-id="' + esc(x.id) + '">' + esc(t("shc_off")) + "</button>" : "") + "</div>";
      }).join("") + (can ? '<div class="shc-add"><input id="shc-code" type="text" autocomplete="off" autocapitalize="characters" maxlength="12" placeholder="' + esc(t("shc_ph")) + '" aria-label="' + esc(t("shc_ph")) + '"><button type="button" class="btn btn-primary" data-cp="link">' + esc(t("shc_btn")) + "</button></div>" : "") + "</section>";
  }
  async function linkAdd() {
    var code = $("#shc-code").value.trim();
    if (!code) return $("#shc-code").focus();
    var r = await c.db().rpc("cargo_link_add", { p_ws: c.state.ws.id, p_code: code });
    if (r.error) { if (/not_found/.test(r.error.message || "")) toast(t("shc_e"), "error"); else c.handleError(r.error); return; }
    links(r.data); toast(t("shc_done"), "ok");
    c.reloadOrders();   // уже принятые посылки могли сдвинуть статусы
  }
  async function linkRemove(id) {
    if (!window.confirm(t("shc_off_q"))) return;
    var r = await c.db().rpc("cargo_link_remove", { p_ws: c.state.ws.id, p_cargo: id });
    if (r.error) c.handleError(r.error); else links(r.data);
  }

  // =====================================================
  //  РЕГИСТРАЦИЯ: КЛИЕНТ (#/join), БАЙЕР И КАРГО (?as=buyer, ?as=cargo)
  // =====================================================
  var KEY = "ula_account_type", client = false;
  function kind() { if (client) return "client"; var r = document.querySelector('input[name="join-kind"]:checked'); return r ? r.value : ""; }
  function label(el, k) { el.setAttribute("data-i18n", k); el.textContent = t(k); }   // переживает смену языка
  // вызывается из initJoin (app.js), когда нет кода приглашения
  function bindJoin() {
    var box = $("#join-kinds"), form = $("#join-form"), q = new URLSearchParams(location.search), want = q.get("as"), other = $("#join-other");
    // приглашения байеров (?ref=) ведут в регистрацию байера; все остальные приходят за своей посылкой
    client = want !== "buyer" && want !== "cargo" && !q.get("ref");
    label(form.querySelector("h1"), client ? "hc_reg_t" : "jk_title");
    other.classList.remove("hidden");
    other.innerHTML = client ? '<span data-i18n="hc_work_q"></span> <a href="?as=buyer#/join" data-i18n="hc_work_a"></a>' : '<a href="' + esc(location.pathname) + '#/join" data-i18n="hc_client_a"></a>';
    $$("[data-i18n]", other).forEach(function (e) { label(e, e.getAttribute("data-i18n")); });
    if (client) {
      form.classList.add("is-client-join");
      label(form.querySelector(".jk-hint"), "hc_reg_h");
      $$("[data-join-work]", form).forEach(function (e) { e.classList.add("hidden"); });
      label($("#view-join .auth-tag"), "au_tag");
      $$("#view-join .auth-points b").forEach(function (e, i) { label(e, "au_b" + (i + 1)); });
      return;
    }
    box.classList.remove("hidden");
    form.classList.add("pick");
    function apply() {
      var k = kind();
      form.classList.toggle("pick", !k);
      form.classList.toggle("is-cargo-join", k === "cargo");
      $$("[data-join-cargo]").forEach(function (e) { e.classList.toggle("hidden", k !== "cargo"); });
      label($("#join-ws-label"), k === "cargo" ? "jk_cargo_ws" : "join_ws");
      label($("#view-join .auth-tag"), k === "cargo" ? "au_c_tag" : "auth_tag");
      $$("#view-join .auth-points b").forEach(function (e, i) { label(e, (k === "cargo" ? "au_c" : "auth_b") + (i + 1)); });
    }
    box.addEventListener("change", apply);
    box.querySelector('[value="' + (want === "cargo" ? "cargo" : "buyer") + '"]').checked = true;
    apply();
  }
  function joinMeta() {
    if (kind() === "client") return { account_type: "client", workspace_name: undefined, country: undefined };
    return kind() === "cargo" ? { account_type: "cargo", city: $("#join-city").value.trim(), address: $("#join-address").value.trim() } : {};
  }
  // кнопка Google уводит со страницы: запоминаем, кем человек регистрировался. Вход через Google ничего не меняет
  function markGoogle(join) { try { if (join && kind()) sessionStorage.setItem(KEY, kind()); else sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ } }

  // какой кабинет открывать после входа: null — обычный (байер), иначе ответ cargo_me()
  async function whoami(user) {
    var r = await c.db().rpc("cargo_me");
    if (r.error) return null;   // база без файла 95
    var want = "", d = U.cabinets.wanted() || {};
    try { want = sessionStorage.getItem(KEY) || ""; sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    if (r.data || !/^cargo/.test(want)) return r.data || null;
    // нажали «Я карго» → «Войти через Google» и аккаунт создан только что: его пустой кабинет байера становится карго.
    // cargo-now — клиент сам перешёл в карго (js/clienthub.js). Кабинет байера, который был раньше, не трогаем: карго будет вторым
    if (want !== "cargo-now" && !(Date.now() - new Date(user && user.created_at) < 600e3)) { U.cabinets.draft(d); return null; }
    var o = await c.db().rpc("cargo_open", { p_name: d.name || null, p_city: d.city || null, p_address: d.address || null, p_phone: d.phone || null });
    if (o.error) {
      if (/has_own_data/.test(o.error.message || "")) U.cabinets.draft(d); else toast(t("error_generic"), "error");
      return null;
    }
    r = await c.db().rpc("cargo_me");
    return r.data || null;
  }

  U.cargoPub = { initClient: initClient, initJoin: initJoin, render: render, openLinks: openLinks, bindJoin: bindJoin, kind: kind, joinMeta: joinMeta, markGoogle: markGoogle, whoami: whoami,
    dataOf: function (tok) { return tok === pg.token ? pg.data : null; }, setComing: function (tok, at) { if (tok === pg.token && pg.data) { pg.data.coming = at; render(); } } };
})(window.ULA);
