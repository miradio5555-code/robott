// =====================================================
// ULA FACTORY — ДЕНЬГИ КАРГО: касса, расходы, прибыль рейса, отчёт за месяц. База — migration_103_cargo_money.sql.
// Сотрудник видит только свою кассу и сдаёт её. Владелец видит кассы всех, расходы, прибыль и выгружает месяц в Excel.
// Запускает js/cargo.js: U.cargoMoney(api) → { view, trip, act }.
// =====================================================
(function (U) {
  "use strict";
  U.cargoMoney = function (A) {
    var c = U.core, $ = c.$, esc = c.esc, toast = c.toast, btn = A.btn, sum = A.sum;
    var KINDS = ["freight", "customs", "rent", "salary", "other"], ICON = { freight: "truck", customs: "receipt", rent: "store", salary: "users", other: "wallet" };
    var K = null, R = null, month = "", back = null, closing = null, trips = [], req = 0;
    function I(n, s) { return U.icon(n, s || 20); }
    function row(l, v, cls) { return '<p class="cg-cash' + (cls ? " " + cls : "") + '"><span>' + esc(l) + "</span><b>" + esc(v) + "</b></p>"; }
    function kg(n) { return c.money(Math.round((n || 0) * 10) / 10) + "\u00a0" + t("kg"); }
    function monthName(d) { var s = new Date(d + "T12:00").toLocaleDateString(c.locale(), { month: "long", year: "numeric" }); return s.charAt(0).toUpperCase() + s.slice(1); }
    function shift(d, n) { var x = new Date(d + "T12:00"); x.setDate(1); x.setMonth(x.getMonth() + n); return x.getFullYear() + "-" + ("0" + (x.getMonth() + 1)).slice(-2) + "-01"; }

    // ---------- экран ----------
    async function view() {
      $("#cg-main").innerHTML = '<div class="page-head"><h1 class="page-title">' + esc(t("cm_title")) + '</h1></div><div class="cm"><div id="cm-cash"><p class="muted">' + esc(t("loading")) + "</p></div>" + (A.owner() ? '<div id="cm-rep"></div>' : "") + "</div>";
      month = month || c.todayISO().slice(0, 8) + "01";
      try { K = await A.call("cargo_cash"); cashView(); if (A.owner()) await report(); } catch (e) { gone(e); }
    }
    // файла 103 ещё нет — говорим прямо, а не пустым экраном
    function gone(e) {
      if (/PGRST202|42883/.test(String(e && e.code)) && $("#cm-cash")) $("#cm-cash").innerHTML = '<p class="cg-hint">' + esc(t("cm_soon")) + "</p>"; else A.fail(e);
    }
    function cashView() {
      var el = $("#cm-cash"), m = K.me;
      if (!el) return;
      el.innerHTML = '<section class="cm-till"><h2>' + esc(t("cm_mine")) + '</h2><b class="cm-sum">' + esc(sum(m.cash)) + "</b><p>" + esc(m.n ? t("cm_since", { n: m.n, d: A.time(m.since) }) : t("cm_none")) + "</p>" + (m.n ? btn("cash-close", t("cm_close"), "btn-primary", "check") : "") + "</section>" +
        (K.staff.length ? '<section class="cg-day"><h2>' + esc(t("cm_staff")) + "</h2>" + K.staff.map(function (x) {
          return '<div class="cm-row"><span><b>' + esc(x.name) + "</b><small>" + esc(t("cm_since", { n: x.n, d: A.time(x.since) })) + "</small></span><div><strong>" + esc(sum(x.cash)) + "</strong>" + btn("cash-close", t("cm_take"), "btn-ghost btn-sm", "", x.user_id) + "</div></div>";
        }).join("") + "</section>" : "") +
        (K.closes.length ? '<details class="cg-day cm-hist"><summary>' + esc(t("cm_hist")) + "</summary>" + K.closes.map(function (x) {
          var d = Math.round((x.counted - x.expected) * 100) / 100;
          return '<div class="cm-row"><span><b>' + esc(x.name) + "</b><small>" + esc([A.time(x.at), x.by ? t("cm_by", { n: x.by }) : "", x.note].filter(Boolean).join(", ")) + "</small></span><strong>" + esc(sum(x.counted)) + "<small" + (d < 0 ? ' class="bad"' : "") + ">" + esc(diff(d)) + "</small></strong></div>";
        }).join("") + "</details>" : "");
    }
    function diff(d) { return d === 0 ? t("cm_ok") : t(d < 0 ? "cm_less" : "cm_more", { n: sum(Math.abs(d)) }); }
    function closeSheet(user) {
      var x = user ? K.staff.filter(function (q) { return q.user_id === user; })[0] : K.me;
      if (!x) return;
      closing = { user: user || null, sum: +x.cash };
      A.sheet(user ? t("cm_take_t", { n: x.name }) : t("cm_close"), row(t("cm_must"), sum(x.cash), "cm-must") + A.field("cm-n", t("cm_counted"), "", 'inputmode="decimal" autocomplete="off"') + '<p id="cm-diff" class="cm-diff" aria-live="polite"></p>' + A.field("cm-note", t("cm_note"), "", 'maxlength="300"'), btn("cash-save", t(user ? "cm_take" : "cm_close"), "btn-primary"));
      var inp = "cm-n";   // поле создано строкой выше, в index.html его нет
      $("#" + inp).addEventListener("input", function () {
        var n = c.parseNum(this.value), el = $("#cm-diff"), ok = this.value.trim() !== "" && n >= 0, d = ok ? Math.round((n - closing.sum) * 100) / 100 : 0;
        el.textContent = ok ? diff(d) : ""; el.className = "cm-diff" + (ok ? d < 0 ? " bad" : " good" : "");
      });
    }
    async function saveClose() {
      var n = c.parseNum(A.val("cm-n"));
      if (!A.val("cm-n") || !(n >= 0)) return toast(t("cg_e_bad_payment"), "error");
      try {
        K = await A.call("cargo_cash_close", { p_counted: n, p_expected: closing.sum, p_note: A.val("cm-note"), p_user: closing.user });
        A.closeSheet(); cashView(); toast(t("cm_closed"), "ok");
      } catch (e) {
        A.fail(e);
        if (/cash_changed|cash_empty/.test(String(e && e.message))) { try { K = await A.call("cargo_cash"); cashView(); A.closeSheet(); } catch (x) { /* обновится при следующем входе */ } }
      }
    }

    // ---------- отчёт за месяц ----------
    async function report() {
      var my = ++req, r = await A.call("cargo_report", { p_month: month });
      if (my !== req || !$("#cm-rep")) return;
      R = r;
      var max = Math.max.apply(null, r.days.map(function (d) { return +d.due; }).concat([1])), by = {}, last = new Date(shift(month, 1) + "T12:00"), n;
      last.setDate(0); n = last.getDate();
      r.days.forEach(function (d) { by[+d.d.slice(8)] = d; });
      var bars = "";
      for (var i = 1; i <= n; i++) bars += '<i title="' + esc(i + ": " + sum(by[i] ? by[i].due : 0)) + '"><u style="height:' + (by[i] ? Math.max(4, Math.round(by[i].due / max * 100)) : 0) + '%"></u>' + (i === 1 || i % 10 === 0 ? "<small>" + i + "</small>" : "") + "</i>";
      $("#cm-rep").innerHTML = '<div class="cm-month"><button type="button" class="icon-btn" data-cg="rep-prev" aria-label="' + esc(t("cm_prev")) + '">' + I("back") + "</button><h2>" + esc(monthName(month)) + '</h2><button type="button" class="icon-btn cm-next" data-cg="rep-next" aria-label="' + esc(t("cm_next")) + '"' + (shift(month, 1) > c.todayISO() ? " disabled" : "") + ">" + I("back") + "</button>" + btn("rep-xlsx", "Excel", "btn-ghost btn-sm", "download") + "</div>" +
        '<section class="cm-profit' + (r.profit < 0 ? " bad" : "") + '"><p><span>' + esc(t("cm_income")) + "</span><b>" + esc(sum(r.income)) + "</b></p><p><span>" + esc(t("cm_costs")) + "</span><b>" + esc(sum(r.cost)) + '</b></p><p class="cm-main"><span>' + esc(t(r.profit < 0 ? "cm_loss" : "cm_profit")) + "</span><b>" + esc(sum(Math.abs(r.profit))) + "</b></p></section>" +
        '<section class="cg-day"><h2>' + esc(t("cm_days")) + '</h2><div class="cm-bars" role="img" aria-label="' + esc(t("cm_days")) + '">' + bars + "</div>" +
          row(t("cm_out"), t("cg_n_parcels", { n: r.n }) + ", " + kg(r.weight)) + row(t("cm_got_cash"), sum(r.cash)) + row(t("cm_got_tr"), sum(r.transfer)) + (+r.storage ? row(t("cm_storage"), sum(r.storage)) : "") + (+r.delivery ? row(t("cdv_title"), sum(r.delivery)) : "") + (+r.debt ? row(t("cg_debts"), sum(r.debt)) : "") + (r.no_pin ? row(t("cm_no_pin"), String(r.no_pin)) : "") + "</section>" +
        '<section class="cg-day"><div class="cm-h"><h2>' + esc(t("cm_costs")) + "</h2>" + btn("cost", t("cm_cost_new"), "btn-primary btn-sm", "plus") + "</div>" + (r.costs.map(costRow).join("") || '<p class="muted">' + esc(t("cm_cost_empty")) + "</p>") + "</section>" +
        (r.trips.length ? '<section class="cg-day"><h2>' + esc(t("cm_trips")) + "</h2>" + r.trips.map(function (x) {
          return '<button type="button" class="cm-row" data-cg="trip-money" data-id="' + esc(x.id) + '"><span><b>' + esc(x.name) + "</b><small>" + esc(t("cg_n_parcels", { n: x.n }) + ", " + kg(x.weight)) + "</small></span><strong" + (x.profit < 0 ? ' class="bad"' : "") + ">" + esc(sum(Math.abs(x.profit))) + "<small>" + esc(t(!+x.cost ? "cm_no_cost" : x.profit < 0 ? "cm_loss" : "cm_profit")) + "</small></strong></button>";
        }).join("") + "</section>" : "") +
        (r.staff.length ? '<section class="cg-day"><h2>' + esc(t("cm_people")) + "</h2>" + r.staff.map(function (x) { return '<div class="cm-row"><span><b>' + esc(x.name) + "</b><small>" + esc(t("cm_out_n", { n: x.n })) + "</small></span><strong>" + esc(sum(+x.cash + +x.transfer)) + "</strong></div>"; }).join("") + "</section>" : "");
    }
    function costRow(x) {
      return '<button type="button" class="cm-row" data-cg="cost" data-id="' + esc(x.id) + '"><i>' + I(ICON[x.kind], 20) + "</i><span><b>" + esc(t("cm_k_" + x.kind)) + "</b><small>" + esc([c.fmtDate(x.spent_on), x.trip, x.note].filter(Boolean).join(", ")) + "</small></span><strong>" + esc(sum(x.amount)) + "</strong></button>";
    }

    // ---------- расход ----------
    async function costSheet(id, tripId) {
      var all = ((R && R.costs) || []).concat((back && back.costs) || []), x = all.filter(function (q) { return q.id === id; })[0] || { kind: "freight", trip_id: tripId || "", spent_on: c.todayISO() };
      try { trips = await A.call("cargo_trips_list"); } catch (e) { trips = []; }
      A.sheet(t(x.id ? "cm_cost_edit" : "cm_cost_new"), '<div class="chips cm-kinds" role="group" aria-label="' + esc(t("cm_cost_kind")) + '">' + KINDS.map(function (k) { return '<button type="button" class="chip' + (k === x.kind ? " active" : "") + '" aria-pressed="' + (k === x.kind) + '" data-cg="cost-kind" data-id="' + k + '">' + I(ICON[k], 18) + "<span>" + esc(t("cm_k_" + k)) + "</span></button>"; }).join("") + "</div>" +
        A.field("cm-c-n", t("cm_amount", { c: A.cur() }), x.amount || "", 'inputmode="decimal" autocomplete="off"') +
        '<label class="field"><span>' + esc(t("cm_cost_trip")) + '</span><select id="cm-c-trip"><option value="">' + esc(t("cm_cost_all")) + "</option>" + trips.map(function (q) { return '<option value="' + esc(q.id) + '"' + (q.id === x.trip_id ? " selected" : "") + ">" + esc(q.name) + "</option>"; }).join("") + "</select></label>" +
        '<label class="field"><span>' + esc(t("cm_cost_day")) + '</span><input id="cm-c-day" type="date" value="' + esc(x.spent_on) + '"></label>' + A.field("cm-c-note", t("cm_note"), x.note || "", 'maxlength="200"'),
        (x.id ? btn("cost-del", t("remove"), "btn-ghost cg-danger", "trash", x.id) : "") + btn("cost-save", t("cg_save"), "btn-primary", "", x.id || ""));
    }
    async function after() {
      A.closeSheet();
      if (back) return trip(back.id);
      try { await report(); } catch (e) { A.fail(e); }
    }
    async function saveCost(id) {
      var n = c.parseNum(A.val("cm-c-n")), k = document.querySelector(".cm-kinds .active");
      if (!(n > 0)) return toast(t("cg_e_bad_payment"), "error");
      try { await A.call("cargo_cost_save", { p_id: id || null, p_data: { kind: k.getAttribute("data-id"), amount: n, trip_id: A.val("cm-c-trip"), spent_on: A.val("cm-c-day"), note: A.val("cm-c-note") } }); toast(t("cg_saved"), "ok"); after(); } catch (e) { A.fail(e); }
    }

    // ---------- прибыль рейса ----------
    async function trip(id) {
      try {
        var x = await A.call("cargo_trip_money", { p_id: id });
        back = x;
        A.sheet(x.name, '<section class="cm-profit' + (x.profit < 0 ? " bad" : "") + '"><p><span>' + esc(t("cm_tr_income")) + "</span><b>" + esc(sum(x.income)) + "</b></p><p><span>" + esc(t("cm_costs")) + "</span><b>" + esc(sum(x.cost)) + '</b></p><p class="cm-main"><span>' + esc(t(x.profit < 0 ? "cm_loss" : "cm_profit")) + "</span><b>" + esc(sum(Math.abs(x.profit))) + "</b></p></section>" +
          (x.no_weight ? '<p class="cg-hint">' + esc(t("cm_no_weight", { n: x.no_weight })) + "</p>" : "") + row(t("cm_loaded"), t("cg_n_parcels", { n: x.n }) + ", " + kg(x.weight)) + (x.weight > 0 && +x.cost ? row(t("cm_per_kg"), sum(Math.round(x.cost / x.weight * 100) / 100)) : "") +
          '<h3 class="cg-h3">' + esc(t("cm_costs")) + "</h3>" + (x.costs.map(costRow).join("") || '<p class="muted">' + esc(t("cm_tr_cost_empty")) + "</p>"), btn("trip-cost", t("cm_cost_new"), "btn-primary", "plus", x.id));
      } catch (e) { A.fail(e); }
    }

    // ---------- Excel ----------
    function xlsx() {
      if (!R || !U.xlsx) return;
      var r = R, cur = A.cur(), sub = monthName(month) + ", " + A.name() + ", " + cur, L = [];
      function add(name, cols, rows, total) { L.push({ name: name, title: name, subtitle: sub, columns: cols, rows: rows, total: total || null }); }
      add(t("cm_x_sum"), [{ h: t("cm_x_what"), w: 34 }, { h: cur, w: 18, type: "money" }], [[t("cm_income"), +r.income], [t("cm_costs"), +r.cost], [t("cm_profit"), +r.profit], [t("cm_got_cash"), +r.cash], [t("cm_got_tr"), +r.transfer], [t("cm_storage"), +r.storage], [t("cdv_title"), +r.delivery || 0], [t("cg_debts"), +r.debt]]);
      add(t("cm_days"), [{ h: t("cm_cost_day"), w: 14, type: "date" }, { h: t("cm_x_n"), w: 12, type: "int" }, { h: t("cm_income"), w: 18, type: "money" }, { h: t("cg_paid"), w: 18, type: "money" }], r.days.map(function (d) { return [d.d, +d.n, +d.due, +d.paid]; }), ["", +r.n, +r.income, +r.cash + +r.transfer]);
      add(t("cm_trips"), [{ h: t("cm_x_trip"), w: 30 }, { h: t("cm_x_n"), w: 12, type: "int" }, { h: t("cg_weight"), w: 12, type: "money" }, { h: t("cm_tr_income"), w: 18, type: "money" }, { h: t("cm_costs"), w: 18, type: "money" }, { h: t("cm_profit"), w: 18, type: "money" }], r.trips.map(function (x) { return [x.name, +x.n, +x.weight, +x.income, +x.cost, +x.profit]; }));
      add(t("cm_costs"), [{ h: t("cm_cost_day"), w: 14, type: "date" }, { h: t("cm_cost_kind"), w: 18 }, { h: t("cm_x_trip"), w: 28 }, { h: t("cm_note"), w: 34 }, { h: cur, w: 18, type: "money" }], r.costs.map(function (x) { return [x.spent_on, t("cm_k_" + x.kind), x.trip || "", x.note || "", +x.amount]; }), ["", "", "", "", +r.cost]);
      add(t("cm_people"), [{ h: t("cm_x_person"), w: 28 }, { h: t("cm_x_n"), w: 12, type: "int" }, { h: t("cm_got_cash"), w: 18, type: "money" }, { h: t("cm_got_tr"), w: 18, type: "money" }], r.staff.map(function (x) { return [x.name, +x.n, +x.cash, +x.transfer]; }));
      U.xlsx.download("cargo-" + month.slice(0, 7) + ".xlsx", L);
      toast(t("rp_exported"), "ok");
    }
    async function move(n) { month = shift(month, n); try { await report(); } catch (e) { A.fail(e); } }

    return {
      view: function () { back = null; return view(); }, trip: trip,
      act: {
        money: function () { A.closeSheet(); A.go("money"); }, "cash-close": closeSheet, "cash-save": saveClose,
        "rep-prev": function () { move(-1); }, "rep-next": function () { move(1); }, "rep-xlsx": xlsx,
        cost: function (id) { if (!id) back = null; costSheet(id); }, "trip-cost": function (id) { costSheet("", id); },
        "cost-kind": function (k) { c.$$(".cm-kinds .chip").forEach(function (b) { var on = b.getAttribute("data-id") === k; b.classList.toggle("active", on); b.setAttribute("aria-pressed", on); }); },
        "cost-save": saveCost, "cost-del": async function (id) { if (!window.confirm(t("cm_cost_del_q"))) return; try { await A.call("cargo_cost_delete", { p_id: id }); after(); } catch (e) { A.fail(e); } },
        "trip-money": trip
      }
    };
  };
})(window.ULA);
