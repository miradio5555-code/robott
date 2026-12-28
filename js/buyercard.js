// =====================================================
// ULA FACTORY — карточка байера для администратора (файл 86).
//
// В разделе «Байеры»:
//   • у каждого байера — оценка «здоровья» (зелёный / жёлтый / красный / новичок / заблокирован) с причиной,
//     когда кабинет был в сети и метки администратора; фильтр «Нужно внимание» и фильтр по меткам;
//   • кнопка «Карточка» открывает окно: контакты, заказы (за 30 дней, по месяцам), клиенты, команда,
//     проблемы (просрочки, ошибки сайта, непрочитанные в поддержке), устройства, заметка и метки.
//   • Из карточки — «Открыть кабинет» и «Написать» (чат поддержки с этим байером, js/support.js).
// Всё считает база (admin_buyers_overview, admin_buyer_card); байер ничего из этого не видит.
// Если файл 86 ещё не запущен — список «Байеры» работает как раньше, без оценок и карточки.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var $ = c.$, esc = c.esc, toast = c.toast, state = c.state;

  var bc = { map: {}, tags: [], ready: false, filter: "", card: null, busy: false };
  var HEALTH = ["red", "yellow", "new", "green", "blocked"];

  function isAdmin() { return !!(state.me && state.me.role === "admin"); }

  // ---------- список «Байеры» ----------
  async function loadOverview() {
    if (!isAdmin() || !c.db()) return;
    var r = await c.db().rpc("admin_buyers_overview");
    if (r.error) { bc.ready = false; bc.map = {}; return; }   // файл 86 не запущен — без оценок
    bc.ready = true;
    bc.map = {};
    var tags = {};
    (r.data || []).forEach(function (x) {
      bc.map[x.ws_id] = x;
      (x.tags || []).forEach(function (tg) { tags[tg] = (tags[tg] || 0) + 1; });
    });
    bc.tags = Object.keys(tags).sort(function (a, b) { return tags[b] - tags[a] || a.localeCompare(b); });
    if (bc.filter && bc.filter !== "!" && bc.tags.indexOf(bc.filter.slice(1)) === -1) bc.filter = "";
  }

  function info(wsId) { return bc.map[wsId] || null; }

  function ago(iso) {
    if (!iso) return t("bc_never");
    var d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
    if (d <= 0) return t("bc_today");
    if (d === 1) return t("bc_yesterday");
    return t("bc_days_ago", { n: d });
  }

  function reasonText(r) {
    return t("bc_r_" + r.k, { n: r.n });
  }

  function healthPill(h) {
    return '<span class="pill bh bh-' + esc(h) + '">' + esc(t("bc_h_" + h)) + "</span>";
  }

  // Фильтр: «» — все, «!» — нужно внимание (красные и жёлтые), «#метка» — с меткой
  function filterList(list) {
    if (!bc.ready || !bc.filter) return list;
    return list.filter(function (w) {
      var x = info(w.id);
      if (!x) return false;
      if (bc.filter === "!") return x.health === "red" || x.health === "yellow";
      return (x.tags || []).indexOf(bc.filter.slice(1)) !== -1;
    });
  }

  // Порядок: сначала те, кому нужно внимание
  function sortList(list) {
    if (!bc.ready) return list;
    return list.slice().sort(function (a, b) {
      var x = info(a.id), y = info(b.id);
      return HEALTH.indexOf(x ? x.health : "green") - HEALTH.indexOf(y ? y.health : "green");
    });
  }

  function filtersHtml(list) {
    if (!bc.ready) return "";
    var need = list.filter(function (w) { var x = info(w.id); return x && (x.health === "red" || x.health === "yellow"); }).length;
    var chip = function (key, label, n) {
      return '<button type="button" class="chip' + (bc.filter === key ? " active" : "") + '" data-bcf="' + esc(key) + '">' +
        esc(label) + (n != null ? " <b>" + n + "</b>" : "") + "</button>";
    };
    return chip("", t("filter_all"), list.length) + chip("!", t("bc_need_attention"), need) +
      bc.tags.map(function (tg) {
        var n = list.filter(function (w) { var x = info(w.id); return x && (x.tags || []).indexOf(tg) !== -1; }).length;
        return chip("#" + tg, "#" + tg, n);
      }).join("");
  }

  // Строка оценки под именем байера в списке
  function rowHtml(w) {
    var x = info(w.id);
    if (!x) return "";
    // «не заходили N дн.» не повторяем: рядом уже написано, когда были в сети
    var why = (x.reasons || []).filter(function (r) { return r.k !== "away"; }).map(reasonText).join(" · ");
    return '<div class="bc-row-health">' + healthPill(x.health) +
      '<span class="muted">' + esc(t("bc_seen", { when: ago(x.last_seen) })) + (why ? " · " + esc(why) : "") + "</span>" +
      (x.tags || []).map(function (tg) { return '<span class="bc-tag">#' + esc(tg) + "</span>"; }).join("") +
      "</div>";
  }

  // Для новой строки списка (app.js renderBuyers): оценка, когда был в сети, причины и метки — по отдельности
  function rowBits(w) {
    var x = info(w.id);
    if (!x) return null;
    var why = (x.reasons || []).filter(function (r) { return r.k !== "away"; }).map(reasonText).join(" · ");
    return { health: x.health, pill: healthPill(x.health), seen: t("bc_seen", { when: ago(x.last_seen) }), why: why,
      tags: (x.tags || []).map(function (tg) { return '<span class="bc-tag">#' + esc(tg) + "</span>"; }).join("") };
  }
  function needCount(list) {
    if (!bc.ready) return null;
    return list.filter(function (w) { var x = info(w.id); return x && (x.health === "red" || x.health === "yellow"); }).length;
  }

  function buttonHtml(w) {
    return bc.ready ? '<button type="button" class="btn" data-bc-open="' + esc(w.id) + '">' + esc(t("bc_card")) + "</button>" : "";
  }

  // ---------- карточка ----------
  async function open(wsId) {
    if (!isAdmin()) return;
    bc.card = null;
    $("#bc-title").textContent = t("bc_card");
    $("#bc-body").innerHTML = '<div class="state-box">' + esc(t("loading")) + "</div>";
    c.openModal("modal-buyer");
    var r = await c.db().rpc("admin_buyer_card", { p_ws: wsId });
    if (r.error) { $("#bc-body").innerHTML = '<div class="state-box">' + esc(t("bc_err")) + "</div>"; return; }
    bc.card = r.data;
    render();
  }

  function tile(label, value, sub) {
    return '<div class="bc-tile"><span>' + esc(label) + "</span><b>" + esc(String(value)) + "</b>" +
      (sub ? "<small>" + sub + "</small>" : "") + "</div>";
  }

  function monthsHtml(months) {
    var max = Math.max.apply(null, months.map(function (m) { return m.n; }).concat([1]));
    return '<div class="bc-months" role="img" aria-label="' + esc(t("bc_by_month")) + ": " +
      esc(months.map(function (m) { return monthName(m.m) + " " + m.n; }).join(", ")) + '">' +
      months.map(function (m) {
        return '<div class="bc-month"><i>' + m.n + '</i><span style="height:' + Math.round(4 + 72 * m.n / max) + 'px"></span><small>' +
          esc(monthName(m.m)) + "</small></div>";
      }).join("") + "</div>";
  }

  function monthName(ym) {
    var p = ym.split("-");
    return new Date(Number(p[0]), Number(p[1]) - 1, 1).toLocaleDateString(c.locale(), { month: "short" });
  }

  function problemsHtml(d) {
    var tasks = d.tasks || {}, o = d.orders || {}, sp = d.support || {}, items = [];
    var add = function (n, key, cls) { if (n > 0) items.push('<li class="' + (cls || "") + '"><b>' + n + "</b> " + esc(t(key)) + "</li>"); };
    add(tasks.payment_overdue || 0, "bc_p_payment_overdue", "bad");
    add(tasks.delivery_overdue || 0, "bc_p_delivery_overdue", "bad");
    add(tasks.delivery_soon || 0, "bc_p_delivery_soon");
    add(tasks.missing_data || 0, "bc_p_missing_data");
    add(o.no_price || 0, "bc_p_no_price");
    add(o.awaiting_payment || 0, "bc_p_awaiting");
    add(sp.unread || 0, "bc_p_support_unread", "bad");
    var errs = (d.errors || []).map(function (e) {
      return '<li class="bc-err"><code>' + esc(e.message) + "</code> <span class=\"muted\">×" + e.hits + " · " + esc(ago(e.last_seen)) + "</span></li>";
    }).join("");
    if (!items.length && !errs) return '<p class="muted">' + esc(t("bc_no_problems")) + "</p>";
    return '<ul class="bc-problems">' + items.join("") + "</ul>" +
      (errs ? '<h4 class="bc-h4">' + esc(t("bc_errors")) + '</h4><ul class="bc-problems">' + errs + "</ul>" : "");
  }

  function render() {
    var d = bc.card;
    if (!d) return;
    var w = d.ws || {}, ow = d.owner || {}, h = d.health || {}, o = d.orders || {}, note = d.note || {};
    var why = (h.reasons || []).map(reasonText).join(" · ");
    var o30 = h.orders_30 || 0, prev = h.orders_prev_30 || 0;
    var trend = prev ? (o30 >= prev ? "▲ " : "▼ ") + esc(t("bc_vs_prev", { n: prev })) : "";
    $("#bc-title").textContent = w.name || "—";

    var html =
      '<div class="bc-head">' +
        '<div class="bc-ava" aria-hidden="true">' + esc(((ow.name || ow.email || "?").trim()[0] || "?").toUpperCase()) + "</div>" +
        '<div class="bc-who"><b>' + esc(ow.name || "—") + "</b>" +
          '<span class="muted">' + (w.country ? c.countryFlag(w.country) + " " + esc(c.countryName(w.country)) + " · " : "") +
          esc(t("bc_registered", { d: c.fmtDate(ow.registered) })) + "</span></div>" +
        healthPill(h.health || "green") +
      "</div>" +
      (why ? '<p class="bc-why bh-' + esc(h.health) + '">' + esc(why) + "</p>" : "") +

      '<div class="bc-contacts">' +
        (ow.phone ? '<a href="tel:' + esc(ow.phone) + '">' + esc(c.fmtPhone(ow.phone)) + "</a>" : "") +
        (ow.email ? '<a href="mailto:' + esc(ow.email) + '">' + esc(ow.email) + "</a>" : "") +
        '<span class="muted">' + esc(t("bc_owner_seen", { when: ago(ow.seen) })) + "</span>" +
        (h.last_seen && h.last_seen !== ow.seen ? '<span class="muted">' + esc(t("bc_team_seen", { when: ago(h.last_seen) })) + "</span>" : "") +
      "</div>" +

      '<div class="bc-actions">' +
        '<button type="button" class="btn btn-primary" data-bc="ws">' + esc(t("bc_open_ws")) + "</button>" +
        (ow.id ? '<button type="button" class="btn" data-bc="msg">' + esc(t("bc_write")) + "</button>" : "") +
        (ow.phone ? '<a class="btn btn-ghost" target="_blank" rel="noopener" href="https://wa.me/' + esc(String(ow.phone).replace(/\D/g, "")) + '">WhatsApp</a>' : "") +
        (U.business ? '<button type="button" class="btn btn-ghost" data-bc="bi">' + esc(t("bc_analytics")) + "</button>" : "") +
      "</div>" +

      '<div class="bc-tiles">' +
        tile(t("bc_t_orders_30"), o30, trend) +
        tile(t("bc_t_orders_total"), o.total || 0, o.last_at ? esc(t("bc_last_order", { when: ago(o.last_at) })) : "") +
        tile(t("bc_t_active"), o.active || 0) +
        tile(t("bc_t_clients"), d.clients || 0) +
        tile(t("bc_t_team"), d.team || 0) +
        tile(t("bc_t_fx"), d.fx_30 || 0) +
      "</div>" +

      '<section class="bc-sec"><h3>' + esc(t("bc_by_month")) + "</h3>" + monthsHtml(d.months || []) + "</section>" +
      '<section class="bc-sec"><h3>' + esc(t("bc_problems")) + "</h3>" + problemsHtml(d) + "</section>" +
      '<section class="bc-sec"><h3>' + esc(t("bc_devices")) + '</h3><div id="bc-devices"></div><p id="bc-devices-none" class="muted">' + esc(t("bc_no_devices")) + "</p></section>" +

      '<section class="bc-sec bc-note"><h3>' + esc(t("bc_note")) + "</h3>" +
        '<p class="fine-print">' + esc(t("bc_note_hint")) + "</p>" +
        '<label class="sr-only" for="bc-note-text">' + esc(t("bc_note")) + "</label>" +
        '<textarea id="bc-note-text" rows="3" maxlength="2000" placeholder="' + esc(t("bc_note_ph")) + '">' + esc(note.note || "") + "</textarea>" +
        '<label class="field"><span>' + esc(t("bc_tags")) + '</span><input id="bc-tags" type="text" maxlength="220" autocomplete="off" placeholder="' + esc(t("bc_tags_ph")) + '" value="' +
          esc((note.tags || []).join(", ")) + '"></label>' +
        (bc.tags.length ? '<div class="bc-tag-pick">' + bc.tags.map(function (tg) {
          return '<button type="button" class="bc-tag" data-bc-tag="' + esc(tg) + '">#' + esc(tg) + "</button>";
        }).join("") + "</div>" : "") +
        '<button type="button" class="btn btn-primary btn-sm" data-bc="save">' + esc(t("bc_save")) + "</button>" +
        (note.updated_at ? ' <span class="fine-print">' + esc(t("bc_note_saved_at", { d: c.fmtDate(note.updated_at) })) + "</span>" : "") +
      "</section>" +
      // доступ: блокировка — здесь, в карточке, а не рядом с «Открыть» в списке (не нажать случайно)
      (ow.id && ow.role !== "admin" && !(state.myWs && state.myWs.id === w.id)
        ? '<section class="bc-sec bc-access"><h3>' + esc(t("bc_access")) + '</h3><p class="fine-print">' + esc(t(ow.active === false ? "bc_access_blocked" : "bc_access_hint")) + "</p>" +
          '<button type="button" class="btn ' + (ow.active === false ? "btn-primary" : "btn-danger") + '" data-bc="block">' + esc(t(ow.active === false ? "b_unblock" : "b_block")) + "</button></section>"
        : "");

    $("#bc-body").innerHTML = html;
    // тариф кабинета (файл 87): включить Pro/VIP до даты
    if (U.plans && w.id) U.plans.adminHtml(w.id).then(function (ph) {
      if (!ph || bc.card !== d) return;
      var note = $("#bc-body .bc-note");
      if (note) note.insertAdjacentHTML("beforebegin", ph); else $("#bc-body").insertAdjacentHTML("beforeend", ph);
    });
    // устройства владельца (файл 47): js/device.js рисует сам; нет устройств — короткая подпись
    var box = $("#bc-devices");
    if (U.device && ow.id) {
      U.device.render(ow.id, box);
      setTimeout(function () { var none = $("#bc-devices-none"); if (none) none.classList.toggle("hidden", !box.classList.contains("hidden")); }, 1500);
    }
  }

  function parseTags(s) {
    var seen = {}, out = [];
    String(s || "").split(/[,#]/).forEach(function (x) {
      var v = x.trim().replace(/\s+/g, " ").slice(0, 24);
      if (v && !seen[v.toLowerCase()]) { seen[v.toLowerCase()] = 1; out.push(v); }
    });
    return out;
  }

  async function save() {
    var d = bc.card;
    if (!d || !d.owner || !d.owner.id || bc.busy) return;
    var tags = parseTags($("#bc-tags").value);
    if (tags.length > 8) { toast(t("bc_tags_max"), "error"); return; }
    bc.busy = true;
    var r = await c.db().rpc("admin_buyer_note_save", { p_user: d.owner.id, p_note: $("#bc-note-text").value, p_tags: tags });
    bc.busy = false;
    if (r.error) { c.handleError(r.error); return; }
    d.note = r.data;
    toast(t("bc_saved"), "ok");
    await loadOverview();
    render();
    if (U.buyersRender) U.buyersRender();
  }

  async function openWs() {
    var d = bc.card;
    if (!d || !d.ws) return;
    c.closeModal("modal-buyer");
    var res = await c.db().from("workspaces").select(c.WS_FIELDS).eq("id", d.ws.id).single();
    if (res.error) { c.handleError(res.error); return; }
    await c.openWorkspace(res.data);
  }

  async function block() {
    var d = bc.card;
    if (!d || !d.ws || !U.buyersToggle) return;
    if (await U.buyersToggle(d.ws.id)) open(d.ws.id);
  }

  function write() {
    var d = bc.card;
    if (!d || !d.owner || !U.support) return;
    c.closeModal("modal-buyer");
    U.support.open(d.owner.id, { full_name: d.owner.name, email: d.owner.email, phone: d.owner.phone, ws_name: d.ws.name });
  }

  function bind() {
    if (U.plans) U.plans.adminBind($("#bc-body"), function () { if (bc.card && bc.card.ws) open(bc.card.ws.id); });
    $("#bc-body").addEventListener("click", function (e) {
      var tg = e.target.closest("[data-bc-tag]");
      if (tg) {
        var inp = $("#bc-tags"), list = parseTags(inp.value), v = tg.getAttribute("data-bc-tag");
        if (list.indexOf(v) === -1) list.push(v);
        inp.value = list.join(", ");
        return;
      }
      var b = e.target.closest("[data-bc]");
      if (!b) return;
      var a = b.getAttribute("data-bc");
      if (a === "save") save();
      else if (a === "ws") openWs();
      else if (a === "msg") write();
      else if (a === "block") block();
      else if (a === "bi") { var d = bc.card; if (d && d.ws && U.business) { c.closeModal("modal-buyer"); U.business.select(d.ws.id); c.switchTab("business"); } }
    });
  }

  U.buyercard = {
    bind: bind, loadOverview: loadOverview, open: open, rowHtml: rowHtml, buttonHtml: buttonHtml, rowBits: rowBits, needCount: needCount,
    ready: function () { return bc.ready; },
    filtersHtml: filtersHtml, filterList: filterList, sortList: sortList,
    setFilter: function (f) { bc.filter = f || ""; }
  };
})(window.ULA);
