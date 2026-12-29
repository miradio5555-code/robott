// =====================================================
// ULA FACTORY — панели «Помощника ULA»: плитки, график по дням, полосы и список «На что посмотреть».
//
// ИИ только выбирает, КАКУЮ панель показать (view из supabase/functions/jarvis); все цифры считаются здесь,
// по заказам, которые уже загружены в кабинете, — поэтому они точные и совпадают с разделами сайта.
// Панели байера: overview, debts, pipeline, profit, clients, orders (+ статус). Клиента: order (его заказ или кабинет).
// ULA.jarvisViews.html(view, status) → HTML или "" (нечего показать).
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var esc = c.esc, state = c.state, num = c.num;
  var DAY = 86400000;

  function owner() { return state.myRole === "owner" || !!(state.me && state.me.role === "admin"); }
  function days(iso) { return iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / DAY)) : 0; }
  function priced(o) { return o.client_price != null; }
  function live(o) { return o.status !== "cancelled"; }
  function active(o) { return o.status !== "delivered" && o.status !== "cancelled"; }
  function orders() { return state.orders || []; }
  function mainCur(list) {
    var n = {};
    list.forEach(function (o) { if (live(o)) n[o.client_currency || "KGS"] = (n[o.client_currency || "KGS"] || 0) + 1; });
    return Object.keys(n).sort(function (a, b) { return n[b] - n[a]; })[0] || "KGS";
  }
  function big(v) { return c.money(Math.round(v)); }
  function owe(o) { return priced(o) && live(o) ? Math.max(0, num(o.balance_som)) : 0; }

  // ---------- кирпичики ----------
  function tile(label, value, sub, tone) {
    return '<div class="jvv-tile' + (tone ? " " + tone : "") + '"><b>' + esc(String(value)) + "</b><span>" + esc(label) + "</span>" + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</div>";
  }
  function tiles(list) { return '<div class="jvv-tiles">' + list.join("") + "</div>"; }
  function card(title, body, side) {
    return '<section class="jvv-card"><div class="jvv-card-h"><h3>' + esc(title) + "</h3>" + (side ? "<span>" + esc(side) + "</span>" : "") + "</div>" + body + "</section>";
  }
  // столбики: [{ label, v, hot }] — серое всё, красным — «горящая» часть
  function columns(points, legend) {
    var max = Math.max.apply(null, points.map(function (p) { return p.v; }).concat([1]));
    var every = Math.max(1, Math.ceil(points.length / 6));
    return (legend ? '<p class="jvv-leg"><i></i>' + esc(legend) + "</p>" : "") +
      '<div class="jvv-cols" role="img" aria-label="' + esc(points.map(function (p) { return p.label + ": " + p.v; }).join(", ")) + '">' +
      points.map(function (p, i) {
        var h = Math.round(p.v / max * 100), hot = p.v ? Math.round((p.hot || 0) / p.v * h) : 0;
        return '<div class="jvv-col"><span style="height:' + h + '%"><i style="height:' + (h ? Math.round(hot / h * 100) : 0) + '%"></i></span>' +
          "<small>" + (i % every === 0 ? esc(p.label) : "") + "</small></div>";
      }).join("") + "</div>";
  }
  // полосы: [{ label, v, text }]
  function bars(rows) {
    var max = Math.max.apply(null, rows.map(function (r) { return r.v; }).concat([1]));
    return '<div class="jvv-bars">' + rows.map(function (r) {
      return '<div class="jvv-bar"><div class="jvv-bar-t"><span>' + esc(r.label) + "</span><b>" + esc(r.text != null ? r.text : String(r.v)) + "</b></div>" +
        '<i style="width:' + Math.max(2, Math.round(r.v / max * 100)) + '%"></i></div>';
    }).join("") + "</div>";
  }
  // список: [{ id, title, sub, tag, tone }]
  function items(rows) {
    if (!rows.length) return '<p class="jvv-none">' + esc(t("jvv_all_fine")) + "</p>";
    return '<div class="jvv-items">' + rows.map(function (r) {
      return '<button type="button" class="jvv-item"' + (r.id ? ' data-jv-order="' + esc(r.id) + '"' : "") + "><b>" + esc(r.title) + "</b>" +
        (r.tag ? '<em class="' + (r.tone || "") + '">' + esc(r.tag) + "</em>" : "") + "<span>" + esc(r.sub || "") + "</span></button>";
    }).join("") + "</div>";
  }
  function head(title, sub) { return '<div class="jvv-head"><h2>' + esc(title) + "</h2>" + (sub ? "<p>" + esc(sub) + "</p>" : "") + "</div>"; }
  function dm(d) { return d.toLocaleDateString(c.locale(), { day: "numeric", month: "short" }); }

  // ---------- общие расчёты ----------
  function perDay(list, n) {
    var out = [], idx = {};
    for (var i = n - 1; i >= 0; i--) {
      var d = new Date(Date.now() - i * DAY), k = d.toISOString().slice(0, 10);
      idx[k] = out.length; out.push({ label: dm(d), v: 0, hot: 0 });
    }
    list.forEach(function (o) {
      var k = String(o.order_date || "").slice(0, 10);
      if (idx[k] == null || !live(o)) return;
      var p = out[idx[k]]; p.v++; if (owe(o) > 0 || !priced(o)) p.hot++;
    });
    return out;
  }
  function look(list, cur) {
    var rows = [];
    list.filter(function (o) { return (o.status === "arrived" || o.status === "delivered") && owe(o) > 0; })
      .sort(function (a, b) { return days(b.order_date) - days(a.order_date); }).slice(0, 3).forEach(function (o) {
        rows.push({ id: o.id, title: "№ " + o.order_number, tag: t("jvv_tag_debt"), tone: "hot", sub: (o.client_name || "") + " · " + t("jvv_l_debt", { sum: c.cur(owe(o), o.client_currency), d: days(o.order_date) }) });
      });
    list.filter(function (o) { return active(o) && days(o.updated_at) >= 14; })
      .sort(function (a, b) { return days(b.updated_at) - days(a.updated_at); }).slice(0, 2).forEach(function (o) {
        rows.push({ id: o.id, title: "№ " + o.order_number, tag: t("status_" + o.status), sub: (o.product_ru || "") + " · " + t("jvv_l_stuck", { d: days(o.updated_at) }) });
      });
    list.filter(function (o) { return active(o) && !priced(o); }).slice(0, 2).forEach(function (o) {
      rows.push({ id: o.id, title: "№ " + o.order_number, tag: t("jvv_tag_noprice"), tone: "warn", sub: (o.client_name || "") + " · " + (o.product_ru || "") });
    });
    return rows.slice(0, 6);
  }
  function debtors(list, cur) {
    var g = {};
    list.forEach(function (o) {
      var v = owe(o);
      if (!v || (o.client_currency || "KGS") !== cur) return;
      var k = o.client_name || "—", x = (g[k] = g[k] || { name: k, v: 0, n: 0, d: 0, id: o.id });
      x.v += v; x.n++; x.d = Math.max(x.d, days(o.order_date));
    });
    return Object.keys(g).map(function (k) { return g[k]; }).sort(function (a, b) { return b.v - a.v; });
  }
  function profitIn(list, from, to) {
    return list.reduce(function (s, o) {
      var d = String(o.order_date || "").slice(0, 10);
      return live(o) && o.profit_som != null && d >= from && d < to ? s + num(o.profit_som) : s;
    }, 0);
  }
  function monthStart(off) { var d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + off); return d.toISOString().slice(0, 10); }

  // ---------- панели байера ----------
  var V = {};
  V.overview = function () {
    var list = orders(), cur = mainCur(list), act = list.filter(active);
    var await_ = list.filter(function (o) { return o.status === "awaiting_payment"; }).length;
    var debt = list.reduce(function (s, o) { return (o.client_currency || "KGS") === cur ? s + owe(o) : s; }, 0);
    var pm0 = owner() ? profitIn(list, monthStart(0), "9999") : 0;
    var t4 = owner() ? tile(t("jvv_t_profit_m"), big(pm0), cur, pm0 < 0 ? "neg" : "ok")
      : tile(t("jvv_t_noprice"), act.filter(function (o) { return !priced(o); }).length, "", "warn");
    var stages = c.STATUSES.filter(function (s) { return s !== "cancelled" && s !== "delivered"; });
    return head(t("jvv_overview"), t("jvv_p45")) +
      tiles([tile(t("jvv_t_total"), list.length), tile(t("jvv_t_active"), act.length), tile(t("jvv_t_await"), await_, "", await_ ? "hot" : ""),
        tile(t("jvv_t_debt"), big(debt), cur, debt ? "hot" : ""), t4]) +
      card(t("jvv_by_day"), columns(perDay(list, 45), t("jvv_by_day_leg"))) +
      '<div class="jvv-two">' +
        card(t("jvv_by_stage"), bars(stages.map(function (s) { return { label: t("status_" + s), v: act.filter(function (o) { return o.status === s; }).length }; }))) +
        card(t("jvv_look"), items(look(list, cur))) +
      "</div>";
  };
  V.debts = function () {
    var list = orders(), cur = mainCur(list), g = debtors(list, cur);
    var total = g.reduce(function (s, x) { return s + x.v; }, 0);
    return head(t("jvv_debts"), cur) +
      tiles([tile(t("jvv_t_owe"), big(total), cur, total ? "hot" : ""), tile(t("jvv_t_debtors"), g.length),
        tile(t("jvv_t_old30"), g.filter(function (x) { return x.d > 30; }).length, "", "warn"),
        tile(t("jvv_t_oldest"), g.length ? t("jvv_days", { n: Math.max.apply(null, g.map(function (x) { return x.d; })) }) : "—")]) +
      '<div class="jvv-two">' +
        card(t("jvv_top_debt"), bars(g.slice(0, 8).map(function (x) { return { label: x.name, v: x.v, text: big(x.v) }; }))) +
        card(t("jvv_look"), items(g.slice(0, 7).map(function (x) {
          return { title: x.name, tag: t("jvv_days", { n: x.d }), tone: x.d > 30 ? "hot" : "warn", sub: c.cur(x.v, cur) + " · " + t("jvv_n_orders", { n: x.n }) };
        }))) +
      "</div>";
  };
  V.pipeline = function () {
    var list = orders(), act = list.filter(active);
    var stages = c.STATUSES.filter(function (s) { return s !== "cancelled" && s !== "delivered"; });
    var cnt = function (s) { return act.filter(function (o) { return o.status === s; }).length; };
    var go = list.filter(function (o) { return o.status === "in_transit"; }).sort(function (a, b) { return days(b.updated_at) - days(a.updated_at); });
    return head(t("jvv_pipeline"), t("jvv_now")) +
      tiles(stages.map(function (s) { return tile(t("status_" + s), cnt(s), "", s === "in_transit" ? "hot" : ""); })) +
      '<div class="jvv-two">' +
        card(t("jvv_by_stage"), bars(stages.map(function (s) { return { label: t("status_" + s), v: cnt(s) }; }))) +
        card(t("jvv_in_transit"), items(go.slice(0, 7).map(function (o) {
          return { id: o.id, title: "№ " + o.order_number, tag: t("jvv_days", { n: days(o.updated_at) }), sub: (o.client_name || "") + " · " + (o.product_ru || "") };
        }))) +
      "</div>";
  };
  V.profit = function () {
    if (!owner()) return V.overview();
    var list = orders(), cur = mainCur(list), m0 = monthStart(0), m1 = monthStart(-1);
    var mine = list.filter(function (o) { return (o.client_currency || "KGS") === cur; });
    var pm = profitIn(mine, m0, "9999"), pp = profitIn(mine, m1, m0);
    var nm = mine.filter(function (o) { return live(o) && o.profit_som != null && String(o.order_date).slice(0, 10) >= m0; }).length;
    var weeks = [];
    for (var i = 11; i >= 0; i--) {
      var a = new Date(Date.now() - (i + 1) * 7 * DAY), b = new Date(Date.now() - i * 7 * DAY);
      weeks.push({ label: dm(a), v: Math.max(0, Math.round(profitIn(mine, a.toISOString().slice(0, 10), b.toISOString().slice(0, 10)))), hot: 0 });
    }
    var byC = {}, since = new Date(Date.now() - 90 * DAY).toISOString().slice(0, 10);
    mine.forEach(function (o) { if (live(o) && o.profit_som != null && String(o.order_date).slice(0, 10) >= since) byC[o.client_name || "—"] = (byC[o.client_name || "—"] || 0) + num(o.profit_som); });
    var top = Object.keys(byC).map(function (k) { return { label: k, v: Math.max(0, byC[k]), text: big(byC[k]) }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 7);
    return head(t("jvv_profit"), cur) +
      tiles([tile(t("jvv_t_profit_m"), big(pm), cur, pm < 0 ? "neg" : "ok"), tile(t("jvv_t_prev"), big(pp), cur, pp < 0 ? "neg" : ""),
        tile(t("jvv_t_avg"), nm ? big(pm / nm) : "—", cur), tile(t("jvv_t_noprice"), list.filter(function (o) { return active(o) && !priced(o); }).length, "", "warn")]) +
      '<div class="jvv-two">' + card(t("jvv_by_week"), columns(weeks)) + card(t("jvv_top_profit"), bars(top)) + "</div>";
  };
  V.clients = function () {
    var list = orders(), cl = state.clients || [], since = Date.now() - 30 * DAY;
    var by = {};
    list.forEach(function (o) { if (live(o)) { var k = o.client_name || "—"; (by[k] = by[k] || { n: 0, a: 0 }).n++; if (active(o)) by[k].a++; } });
    var debtorsN = debtors(list, mainCur(list)).length;
    var top = Object.keys(by).map(function (k) { return { label: k, v: by[k].n }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 8);
    return head(t("jvv_clients"), "") +
      tiles([tile(t("jvv_t_clients"), cl.length || Object.keys(by).length), tile(t("jvv_t_new30"), cl.filter(function (x) { return new Date(x.created_at).getTime() >= since; }).length),
        tile(t("jvv_t_withact"), Object.keys(by).filter(function (k) { return by[k].a; }).length), tile(t("jvv_t_withdebt"), debtorsN, "", debtorsN ? "hot" : "")]) +
      card(t("jvv_top_clients"), bars(top));
  };
  V.orders = function (st) {
    var list = orders().filter(function (o) { return st === "active" ? active(o) : o.status === st; });
    var cur = mainCur(list), sum = 0, left = 0;
    list.forEach(function (o) { if ((o.client_currency || "KGS") === cur && priced(o)) { sum += num(o.total_som); left += owe(o); } });
    return head(t("jvv_orders", { s: st === "active" ? t("filter_active") : t("status_" + st) }), "") +
      tiles([tile(t("jvv_t_count"), list.length), tile(t("jvv_t_sum"), big(sum), cur), tile(t("jvv_t_left"), big(left), cur, left ? "hot" : "")]) +
      card(t("jvv_list"), items(list.slice(0, 12).map(function (o) {
        return { id: o.id, title: "№ " + o.order_number, tag: priced(o) ? (owe(o) ? c.cur(owe(o), o.client_currency) : t("pay_full")) : t("jvv_tag_noprice"),
          tone: priced(o) ? (owe(o) ? "hot" : "ok") : "warn", sub: (o.client_name || "") + " · " + (o.product_ru || "") };
      })), list.length > 12 ? t("jvv_more", { n: list.length - 12 }) : "");
  };

  // ---------- панель клиента ----------
  var FLOW = ["new", "awaiting_payment", "purchasing", "china_warehouse", "in_transit", "arrived", "delivered"];
  function route(st) {
    var i = FLOW.indexOf(st);
    return '<div class="jvv-route">' + FLOW.map(function (s, k) {
      return '<div class="' + (k < i ? "done" : k === i ? "now" : "") + '"><i></i><span>' + esc(t("status_" + s)) + "</span></div>";
    }).join("") + "</div>";
  }
  V.order = function () {
    var o = state.client;
    var cab = U.clientCab ? U.clientCab() : null;
    if (cab && cab.orders && !o) {
      var act = cab.orders.filter(function (x) { return x.status !== "delivered" && x.status !== "cancelled"; });
      return head(t("jvv_cabinet"), "") +
        tiles((cab.debt || []).map(function (d) { return tile(t("jvv_t_left"), big(d.amount), d.currency, "hot"); }).concat([tile(t("jvv_t_active"), act.length)])) +
        card(t("jvv_list"), items(act.slice(0, 10).map(function (x) { return { title: "№ " + x.order_number, tag: t("status_" + x.status), sub: x.product_ru || "" }; })));
    }
    if (!o) return "";
    var left = o.price_set === false ? null : num(o.balance_som);
    return head(t("jvv_order") + " № " + o.order_number, o.product_ru || "") +
      tiles([tile(t("jvv_t_status"), t("status_" + o.status), "", "hot"),
        tile(t("jvv_t_left"), left == null ? "—" : big(left), left == null ? t("jvv_tag_noprice") : o.client_currency, left ? "warn" : "ok"),
        tile(t("jvv_t_eta"), o.delivery_eta_to ? c.fmtDate(o.delivery_eta_to) : "—")]) +
      card(t("jvv_route"), route(o.status));
  };

  function html(view, status) {
    try {
      if (view === "orders") return status ? V.orders(status) : "";
      return V[view] ? V[view]() : "";
    } catch (e) { console.error(e); return ""; }
  }
  U.jarvisViews = { html: html };
})(window.ULA);
