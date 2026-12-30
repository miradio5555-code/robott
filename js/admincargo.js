// =====================================================
// ULA FACTORY — раздел администратора «Карго» (файл 101).
//
// Сверху — путь всех посылок платформы: склад в Китае → в дороге → ждут выдачи → выдано за месяц.
// Ниже — все карго: кто работает, кто замолчал, кто ещё не начал. Нажатие открывает карточку одного карго:
// пункты, сотрудники, движение по неделям, что не настроено, написать владельцу, заметка, блокировка.
// Данных клиентов карго (имён, телефонов, трек-номеров) здесь нет — база отдаёт только количества.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var $ = c.$, esc = c.esc, toast = c.toast, state = c.state;
  var S = { list: null, filter: "", q: "", card: null, id: "", busy: false };
  var TONE = { work: "bh-green", quiet: "bh-yellow", start: "bh-new", blocked: "bh-red" };

  function isAdmin() { return !!(state.me && state.me.role === "admin"); }
  function n(x) { return Number(x) || 0; }
  function sum(k) { return (S.list || []).reduce(function (a, x) { return a + n(x[k]); }, 0); }
  function ago(iso) {
    if (!iso) return t("bc_never");
    var d = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400000);
    return d <= 0 ? t("ak_today") : d === 1 ? t("ak_yesterday") : t("ak_days_ago", { n: d });
  }
  function pill(x) { return '<span class="pill ak-pill ' + TONE[x.state] + '">' + esc(t("ak_s_" + x.state)) + "</span>"; }
  function low(s) { return s.charAt(0).toLowerCase() + s.slice(1); }   // «Китае» остаётся с большой
  function needs(x) { return x.state === "quiet" || x.state === "start" || n(x.stale) > 0; }
  function byId(id) { return (S.list || []).filter(function (x) { return x.id === id; })[0]; }

  // Список нужен и «Байерам»: карго там не показываем. null — файл 101 ещё не запущен
  async function load() {
    if (!isAdmin() || !c.db()) return null;
    var r = await c.db().rpc("admin_cargos_list");
    if (r.error) { if (!S.list) console.warn("cargos", r.error.message); return S.list; }
    S.list = r.data || [];
    return S.list;
  }

  async function open() {
    var box = $("#ak-body");
    if (!S.list) box.innerHTML = '<div class="state-box">' + esc(t("loading")) + "</div>"; else render();
    await load();
    if (!S.list) { box.innerHTML = '<div class="state-box">' + esc(t("ak_err")) + '<br><button type="button" class="btn" data-ak="retry">' + esc(t("cab_retry")) + "</button></div>"; return; }
    render();
  }

  function step(ico, key, val, sub, warn) {
    return '<li class="' + (warn ? "warn" : "") + '"><i>' + U.icon(ico, 22) + "</i><b>" + esc(c.money(val)) + "</b><span>" + esc(t(key)) + "</span>" + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</li>";
  }
  function render() {
    var l = S.list, stale = sum("stale"), nobody = sum("nobody");
    var cnt = { "": l.length, need: l.filter(needs).length };
    ["work", "quiet", "start", "blocked"].forEach(function (k) { cnt[k] = l.filter(function (x) { return x.state === k; }).length; });
    if (S.filter && !cnt[S.filter]) S.filter = "";
    $("#ak-body").innerHTML =
      '<section class="ak-road" aria-label="' + esc(t("ak_road")) + '"><h2>' + esc(t("ak_road")) + '</h2><div id="ak-3d" class="my-road is-3d"></div><ol>' +
        step("factory", "ak_cn", sum("cn")) + step("truck", "ak_transit", sum("transit")) +
        step("box", "ak_arrived", sum("arrived"), stale ? t("ak_stale_n", { n: stale }) : "", stale > 0) + step("check", "ak_issued", sum("issued30")) + "</ol>" +
        (nobody ? "<p>" + esc(t("ak_nobody_n", { n: nobody })) + "</p>" : "") + "</section>" +
      '<section class="b-list"><div class="b-list-head"><h2 class="section-title">' + esc(t("ak_all")) + '</h2><span id="ak-count" class="muted"></span></div>' +
        '<label class="sr-only" for="ak-q">' + esc(t("ak_search")) + '</label><input id="ak-q" class="b-search" type="search" maxlength="80" autocomplete="off" placeholder="' + esc(t("ak_search")) + '" value="' + esc(S.q) + '">' +
        '<div class="chips buyers-countries">' + ["", "need", "work", "quiet", "start", "blocked"].filter(function (k) { return !k || cnt[k]; }).map(function (k) {
          return '<button type="button" class="chip' + (S.filter === k ? " active" : "") + '" aria-pressed="' + (S.filter === k) + '" data-ak-f="' + k + '">' + esc(t(k ? k === "need" ? "ak_need" : "ak_s_" + k : "filter_all")) + " <b>" + cnt[k] + "</b></button>";
        }).join("") + '</div><div id="ak-rows" class="b-rows"></div></section>';
    rows(); island();
  }
  // 3D-остров: посылки всех карго вместе (js/scene3d.js)
  function island() {
    var el = $("#ak-3d"), a = sum("cn"), b = sum("transit"), z = sum("arrived"), tr = [], i;
    for (i = 0; i < Math.min(4, b); i++) tr.push((i + 1) / (Math.min(4, b) + 1));
    if (!U.scene3d || !U.scene3d.road(el, { n: [0, 0, a, b, z], trucks: tr, names: [null, null, t("ak_cn"), t("ak_transit"), t("ak_arrived")], label: t("ak_road") }, function () { el.remove(); })) el.remove();
  }
  function rows() {
    var q = S.q.trim().toLowerCase(), qd = q.replace(/\D/g, "");
    var l = S.list.filter(function (x) {
      if (S.filter === "need" ? !needs(x) : S.filter && x.state !== S.filter) return false;
      return !q || [x.name, x.owner.name, x.owner.email].concat(x.cities).join(" ").toLowerCase().indexOf(q) !== -1 || (qd.length >= 3 && String(x.owner.phone || "").replace(/\D/g, "").indexOf(qd) !== -1);
    });
    $("#ak-count").textContent = t("b_shown", { n: l.length, m: S.list.length });
    $("#ak-rows").innerHTML = l.map(function (x) {
      var now = [["cn", "ak_cn"], ["transit", "ak_transit"], ["arrived", "ak_arrived"]].filter(function (k) { return n(x[k[0]]); }).map(function (k) { return "<span><b>" + n(x[k[0]]) + "</b> " + esc(low(t(k[1]))) + "</span>"; }).join("");
      return '<button type="button" class="buyer-row2 ak-row ' + TONE[x.state] + (x.state === "blocked" ? " is-off" : "") + '" data-ak-open="' + esc(x.id) + '">' +
        '<span class="br-ava" aria-hidden="true">' + U.icon("truck", 22) + "</span>" +
        '<span class="br-main"><span class="br-top"><b class="br-name">' + esc(x.name) + "</b>" + pill(x) + (x.hub ? '<span class="bc-tag">' + esc(t(x.main ? "ak_main" : "ak_hub")) + "</span>" : "") + "</span>" +
          '<span class="br-sub">' + esc([x.cities.join(", "), x.owner.name].filter(Boolean).join(" · ")) + "</span>" +
          '<span class="br-why">' + esc(x.last ? t("ak_last", { when: ago(x.last) }) : t("ak_since", { d: c.fmtDate(x.at) })) + (n(x.stale) ? ' <b class="ak-warn">' + esc(t("ak_stale_n", { n: x.stale })) + "</b>" : "") + "</span></span>" +
        '<span class="ak-now">' + (now || '<span class="muted">' + esc(t("ak_no_parcels")) + "</span>") + "</span>" + '<span class="ak-go" aria-hidden="true">' + U.icon("chevron", 20) + "</span></button>";
    }).join("") || '<div class="state-box">' + esc(t(S.list.length ? "b_search_none" : "ak_none")) + "</div>";
  }

  // ---------- карточка ----------
  async function openCard(id) {
    var x = byId(id);
    if (!x) return;
    S.id = id; S.card = null;
    $("#ak-title").textContent = x.name;
    $("#ak-card").innerHTML = '<div class="state-box">' + esc(t("loading")) + "</div>";
    c.openModal("modal-akargo");
    var r = await c.db().rpc("admin_cargo_card", { p_ws: id });
    if (S.id !== id) return;   // пока ждали, открыли другое карго
    if (r.error) { $("#ak-card").innerHTML = '<div class="state-box">' + esc(t("ak_err")) + "</div>"; return; }
    S.card = r.data;
    card();
  }
  function weeks(l) {
    var max = Math.max.apply(null, [1].concat(l.map(function (w) { return Math.max(n(w.arrived), n(w.issued)); })));
    var bar = function (k, v) { return '<i class="' + k + '" style="height:' + (v ? Math.max(4, Math.round(v / max * 84)) : 2) + 'px"></i>'; };
    return '<div class="ak-weeks" role="img" aria-label="' + esc(l.map(function (w) { return c.fmtDate(w.d) + ": " + t("ak_got") + " " + w.arrived + ", " + t("ak_gave") + " " + w.issued; }).join("; ")) + '">' + l.map(function (w, i) {
      return '<div><span>' + bar("a", n(w.arrived)) + bar("b", n(w.issued)) + "</span><small>" + (i % 2 ? "" : esc(new Date(w.d + "T12:00:00").toLocaleDateString(c.locale(), { day: "numeric", month: "short" }))) + "</small></div>";
    }).join("") + '</div><p class="ak-legend"><span class="a">' + esc(t("ak_got")) + " <b>" + l.reduce(function (s, w) { return s + n(w.arrived); }, 0) + '</b></span><span class="b">' + esc(t("ak_gave")) + " <b>" + l.reduce(function (s, w) { return s + n(w.issued); }, 0) + "</b></span></p>";
  }
  function sec(title, body) { return '<section class="bc-sec"><h3>' + esc(t(title)) + "</h3>" + body + "</section>"; }
  function tile(label, val, sub) { return '<div class="bc-tile"><span>' + esc(label) + "</span><b>" + esc(String(val)) + "</b>" + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</div>"; }
  function card() {
    var d = S.card, x = byId(S.id), o = x.owner, m = d.money, cur = " " + (d.currency || "");
    var todo = [[!n(x.clients), "ak_t_clients"], [!n(d.tariff), "ak_t_tariff"], [!d.cn_address, "ak_t_address"], [x.state === "start", "ak_t_scan"], [n(x.stale), "ak_t_stale", x.stale], [n(x.nobody), "ak_t_nobody", x.nobody]].filter(function (k) { return k[0]; });
    var self = state.me && o.id === state.me.id;
    $("#ak-card").innerHTML =
      '<div class="bc-head"><div class="bc-ava" aria-hidden="true">' + U.icon("truck", 24) + '</div><div class="bc-who"><b>' + esc(o.name || "—") + '</b><span class="muted">' + esc([x.cities.join(", "), t("ak_since", { d: c.fmtDate(x.at) })].filter(Boolean).join(" · ")) + "</span></div>" + pill(x) + "</div>" +
      '<div class="bc-contacts">' + (o.phone ? '<a href="tel:' + esc(o.phone) + '">' + esc(c.fmtPhone(o.phone)) + "</a>" : "") + (o.email ? '<a href="mailto:' + esc(o.email) + '">' + esc(o.email) + "</a>" : "") + '<span class="muted">' + esc(t("bc_owner_seen", { when: ago(o.seen) })) + "</span></div>" +
      '<div class="bc-actions">' + (o.id && !self ? '<button type="button" class="btn btn-primary" data-ak="msg">' + esc(t("bc_write")) + "</button>" : "") +
        (o.phone ? '<a class="btn btn-ghost" target="_blank" rel="noopener" href="https://wa.me/' + esc(String(o.phone).replace(/\D/g, "")) + '">WhatsApp</a>' : "") +
        (d.buyer_ws ? '<button type="button" class="btn btn-ghost" data-ak="buyer">' + esc(t("ak_buyer")) + "</button>" : "") + "</div>" +
      (todo.length ? sec("ak_todo", '<ul class="ak-todo">' + todo.map(function (k) { return "<li>" + esc(t(k[1], { n: k[2] })) + "</li>"; }).join("") + "</ul>") : "") +
      sec("ak_now", '<div class="bc-tiles">' + tile(t("ak_cn"), n(x.cn)) + tile(t("ak_transit"), n(x.transit)) + tile(t("ak_arrived"), n(x.arrived), n(x.stale) ? t("ak_stale_n", { n: x.stale }) : "") + tile(t("ak_clients"), n(x.clients)) + tile(t("ak_buyers"), n(d.buyers)) +
        tile(t("ak_paid"), c.money(n(m.paid)) + cur, n(m.due) > n(m.paid) ? t("ak_debt", { s: c.money(n(m.due) - n(m.paid)) + cur }) : t("ak_gives", { n: m.n })) + "</div>") +
      sec("ak_weeks", weeks(d.weeks || [])) +
      sec("ak_points", '<ul class="ak-list">' + d.points.map(function (p) { return "<li><span><b>" + esc(p.name) + "</b><small>" + esc([p.city, p.address].filter(Boolean).join(", ")) + "</small></span><em>" + esc(t("ak_wait", { n: p.arrived })) + "</em></li>"; }).join("") + "</ul>" +
        (d.hub_name ? '<p class="fine-print">' + esc(t(d.hub_ok ? "ak_hub_on" : "ak_hub_ask", { n: d.hub_name })) + "</p>" : "") + (x.hub ? '<p class="fine-print">' + esc(t("ak_serves", { n: d.served })) + "</p>" : "")) +
      (x.main === undefined || (d.hub_name && !x.main) ? "" : sec("ak_main", '<p class="fine-print">' + esc(t(x.main ? "ak_main_on" : "ak_main_h")) + '</p><button type="button" class="btn btn-ghost btn-sm" data-ak="main">' + esc(t(x.main ? "ak_main_off" : "ak_main_set")) + "</button>")) +
      sec("ak_staff", d.staff.length ? '<ul class="ak-list">' + d.staff.map(function (s) { return "<li><span><b>" + esc(s.name || "—") + "</b></span><small>" + esc(ago(s.seen)) + "</small></li>"; }).join("") + "</ul>" : '<p class="muted">' + esc(t("ak_staff_none")) + "</p>") +
      '<section class="bc-sec bc-note"><h3>' + esc(t("ak_note")) + '</h3><p class="fine-print">' + esc(t("ak_note_h")) + '</p><label class="sr-only" for="ak-note">' + esc(t("ak_note")) + '</label><textarea id="ak-note" rows="3" maxlength="2000">' + esc((d.note && d.note.note) || "") + '</textarea><button type="button" class="btn btn-primary btn-sm" data-ak="save">' + esc(t("bc_save")) + "</button></section>" +
      (o.id && !self && o.role !== "admin" ? '<section class="bc-sec bc-access"><h3>' + esc(t("bc_access")) + '</h3><p class="fine-print">' + esc(t(!o.active ? "bc_access_blocked" : d.buyer_ws ? "ak_block_both" : "ak_block_h")) + '</p><button type="button" class="btn ' + (o.active ? "btn-danger" : "btn-primary") + '" data-ak="block">' + esc(t(o.active ? "b_block" : "b_unblock")) + "</button></section>" : "");
  }

  async function save() {
    var d = S.card, x = byId(S.id);
    if (S.busy || !d) return;
    S.busy = true;
    var r = await c.db().rpc("admin_buyer_note_save", { p_user: x.owner.id, p_note: $("#ak-note").value, p_tags: (d.note && d.note.tags) || [] });
    S.busy = false;
    if (r.error) return c.handleError(r.error);
    d.note = r.data;
    toast(t("bc_saved"), "ok");
  }
  async function block() {
    var x = byId(S.id), d = S.card, o = x.owner;
    if (S.busy || (o.active && !window.confirm(t(d.buyer_ws ? "ak_block_q2" : "ak_block_q", { n: x.name })))) return;
    S.busy = true;
    var r = await c.db().rpc("admin_set_user_active", { p_user: o.id, p_active: !o.active });
    S.busy = false;
    if (r.error) return c.handleError(r.error);
    toast(t(o.active ? "b_blocked_ok" : "b_unblocked_ok", { n: x.name }), "ok");
    await load(); render(); openCard(x.id);
  }
  // главный склад в Китае: новые карго подключаются к нему сами (файл 109)
  async function main() {
    var x = byId(S.id), was = (S.list || []).filter(function (k) { return k.main; })[0];
    if (S.busy || !window.confirm(t(x.main ? "ak_main_off_q" : was ? "ak_main_q2" : "ak_main_q", { n: x.name, o: was ? was.name : "" }))) return;
    S.busy = true;
    var r = await c.db().rpc("admin_main_hub", { p_ws: x.id, p_on: !x.main });
    S.busy = false;
    if (r.error) return /no_address/.test(r.error.message || "") ? toast(t("ak_main_addr"), "error") : c.handleError(r.error);
    toast(x.main ? t("bc_saved") : t("ak_main_ok", { n: r.data }), "ok");
    await load(); render(); openCard(x.id);
  }
  function write() {
    var x = byId(S.id), o = x.owner;
    c.closeModal("modal-akargo");
    U.support.open(o.id, { full_name: o.name, email: o.email, phone: o.phone, ws_name: x.name });
  }
  async function invite() {
    if (await c.copyText(location.origin + location.pathname.replace(/index\.html$/, "") + "?as=cargo#/join")) toast(t("ak_invited"), "ok");
  }

  function bind() {
    $("#tab-cargos").addEventListener("click", function (e) {
      var b = e.target.closest("[data-ak-open]");
      if (b) return openCard(b.getAttribute("data-ak-open"));
      if ((b = e.target.closest("[data-ak-f]"))) { S.filter = b.getAttribute("data-ak-f"); return render(); }
      if ((b = e.target.closest("[data-ak]"))) { if (b.getAttribute("data-ak") === "invite") invite(); else open(); }
    });
    $("#tab-cargos").addEventListener("input", function (e) { if (e.target.id === "ak-q") { S.q = e.target.value; rows(); } });
    $("#ak-card").addEventListener("click", function (e) {
      var b = e.target.closest("[data-ak]"), a = b && b.getAttribute("data-ak");
      if (a === "msg") write(); else if (a === "save") save(); else if (a === "block") block(); else if (a === "main") main();
      else if (a === "buyer") { c.closeModal("modal-akargo"); U.buyercard.open(S.card.buyer_ws); }
    });
  }

  U.admincargo = { bind: bind, open: open, load: load, count: function () { return S.list && S.list.length; }, needCount: function () { return (S.list || []).filter(needs).length; } };
})(window.ULA);
