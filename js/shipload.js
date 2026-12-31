// =====================================================
// ULA FACTORY — «Погрузка» в разделе «Партии»: сайт сам собирает машину.
// Заказы со статусом «Склад в Китае», которые ещё не в партии, уже лежат в кузове. Лишнее снимают галочкой,
// вес вписывают тут же, «Отправить» — партия создаётся, доставка делится по весу, у всех заказов «В пути».
// Перед отправкой видно, кому придёт сообщение в Telegram, а кому написать самому.
// Партию, которую собрали вручную и ещё не отправили, отправляют здесь же (кнопки над машиной).
// Рисует js/scene3dload.js; устройство без 3D показывает плоскую машину.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core, $ = c.$, esc = c.esc, num = c.num, state = c.state, toast = c.toast;
  var BEFORE = ["new", "awaiting_payment", "purchasing", "china_warehouse"], SHOW = 5;
  var L = { ws: null, to: "new", off: {}, ask: false, busy: false, all: false, sent: null };

  function live(o) { return o.status !== "cancelled"; }
  function ready() { return (state.orders || []).filter(function (o) { return o.status === "china_warehouse" && !o.shipment_id; }); }
  // собранные, но не отправленные партии: ни один заказ ещё не уехал
  function waiting() {
    return U.shipments.all().filter(function (s) {
      var os = U.shipments.ordersOf(s.id).filter(live);
      return os.length && os.every(function (o) { return BEFORE.indexOf(o.status) !== -1; });
    });
  }
  function pool() { return L.to === "new" ? ready() : U.shipments.ordersOf(L.to).filter(live); }
  function picked() { return pool().filter(function (o) { return L.to !== "new" || !L.off[o.id]; }); }
  function who(o) { return (o.client && o.client.name) || o.client_name || "—"; }
  function kg(n) { return c.money(Math.round(n * 100) / 100) + " " + t("kg"); }
  function inTg(o) { return !!(o.tg_subs && o.tg_subs.length); }
  function newName() {
    var d = new Date(), base = t("shl_name", { d: ("0" + d.getDate()).slice(-2) + "." + ("0" + (d.getMonth() + 1)).slice(-2) }), n = base, i = 2;
    while (U.shipments.all().some(function (s) { return s.name === n; })) n = base + " (" + i++ + ")";
    return n;
  }

  // ---------- показ ----------
  function shell(box) {
    if ($("#shl-3d")) return;
    box.innerHTML = '<div class="shl-top"><div><h2 id="shl-h"></h2><p id="shl-sum" class="muted" aria-live="polite"></p></div><div id="shl-to" class="chips"></div></div><div id="shl-3d"></div><div id="shl-body"></div>';
  }
  function flat(list) {   // без 3D: та же машина рисунком
    var x = 20, r = list.slice(0, 12).map(function (o) { var s = Math.max(14, Math.min(34, 12 + 6 * Math.cbrt(num(o.weight_kg)))), a = '<rect x="' + x + '" y="' + (74 - s * .8) + '" width="' + s + '" height="' + s * .8 + '" rx="2" fill="#C99A63"/><rect x="' + (x + s * .38) + '" y="' + (74 - s * .8) + '" width="' + s * .24 + '" height="' + s * .8 + '" fill="' + (num(o.weight_kg) > 0 ? "#C8102E" : "#E0A030") + '"/>'; x += s + 3; return a; }).join("");
    var w = Math.max(200, x + 6);
    return '<svg class="shl-flat" viewBox="0 0 ' + (w + 80) + ' 112" aria-hidden="true">' + r + '<path d="M12 74h' + (w - 8) + 'v14H12z" fill="#8E0E20"/><path d="M' + (w + 8) + ' 40h34l20 24v24h-54z" fill="#C8102E"/><path d="M' + (w + 32) + ' 46h8l13 17h-21z" fill="#F7F2EC"/><g fill="#3A3234"><circle cx="44" cy="92" r="12"/><circle cx="74" cy="92" r="12"/><circle cx="' + (w + 36) + '" cy="92" r="12"/></g></svg>';
  }
  function truck(list) {
    var el = $("#shl-3d"), s = L.to === "new" ? "" : U.shipments.name(L.to), kgs = list.reduce(function (a, o) { return a + num(o.weight_kg); }, 0);
    var ok = U.scene3d.mount("load", el, {
      items: list.map(function (o) { return { id: o.id, w: num(o.weight_kg), tag: "№ " + o.order_number + ", " + (num(o.weight_kg) > 0 ? kg(num(o.weight_kg)) : t("sh_no_weight")) + ", " + who(o) }; }),
      sign: s || (state.ws && state.ws.name) || "ULA FACTORY", none: t("shl_empty"), label: t("shl_aria", { n: list.length, w: kg(kgs) })
    }, function () { if (el.isConnected) { el.textContent = ""; refresh(); } });
    if (!ok) el.innerHTML = flat(list);
  }
  function row(o) {
    var w = num(o.weight_kg), mine = L.to === "new", id = esc(o.id);
    return '<li class="shl-row' + (mine && L.off[o.id] ? " off" : "") + '"><label class="shl-check">' +
      (mine ? '<input type="checkbox" data-shl-pick="' + id + '"' + (L.off[o.id] ? "" : " checked") + (L.busy ? " disabled" : "") + ">" : "") +
      "<span><b>№ " + esc(o.order_number) + "</b> " + esc(who(o)) + "<small>" + esc(o.product_ru || "") + (o.status !== "china_warehouse" ? ", " + esc(t("status_" + o.status)) : "") + "</small></span></label>" +
      (w > 0 ? "<em>" + esc(kg(w)) + "</em>" : '<span class="shl-w"><input type="text" inputmode="decimal" autocomplete="off" data-shl-w="' + id + '" placeholder="0.0" aria-label="' + esc(t("shl_weight", { n: o.order_number })) + '"><i>' + esc(t("kg")) + "</i></span>") + "</li>";
  }
  function names(list) { return list.map(who).filter(function (n, i, a) { return a.indexOf(n) === i; }).join(", "); }
  function askHtml(list) {
    var tg = list.filter(inTg), no = list.filter(function (o) { return !inTg(o); }), far = list.filter(function (o) { return o.status !== "china_warehouse"; }), nw = list.filter(function (o) { return !(num(o.weight_kg) > 0); });
    function line(ic, cls, head, text) { return '<li class="' + cls + '">' + U.icon(ic, 20) + "<p><b>" + esc(head) + "</b>" + (text ? "<span>" + esc(text) + "</span>" : "") + "</p></li>"; }
    return '<div class="shl-ask" role="group" aria-labelledby="shl-ask-h"><h3 id="shl-ask-h" tabindex="-1">' + esc(t("shl_ask", { n: list.length })) + "</h3><ul>" +
      line("truck", "", t("shl_a_status", { s: t("status_in_transit") }), "") +
      (tg.length ? line("send", "ok", t("shl_a_tg", { n: tg.length }), names(tg)) : line("send", "", t("shl_a_tg0"), "")) +
      (no.length ? line("message", "", t("shl_a_no", { n: no.length }), names(no)) : "") +
      (far.length ? line("alert", "warn", t("shl_a_far", { n: far.length }), far.map(function (o) { return "№ " + o.order_number; }).join(", ")) : "") +
      (nw.length ? line("alert", "warn", t("shl_a_nw", { n: nw.length }), "") : "") +
      '</ul><div class="shl-acts"><button type="button" class="btn btn-primary" data-shl="yes">' + esc(t("shl_yes")) + '</button><button type="button" class="btn" data-shl="no">' + esc(t("cancel")) + "</button></div></div>";
  }
  function sentHtml() {
    var os = (state.orders || []).filter(function (o) { return L.sent.ids.indexOf(o.id) !== -1 && !inTg(o); });
    return '<div class="shl-sent" role="status"><p><b>' + esc(t("shl_sent", { n: L.sent.ids.length })) + "</b><span>" + esc(t(os.length ? "shl_sent_no" : "shl_sent_ok")) + "</span></p>" +
      (os.length ? "<ul>" + os.map(function (o) { return "<li><span><b>№ " + esc(o.order_number) + "</b> " + esc(who(o)) + '</span><button type="button" class="btn btn-sm" data-shl-tell="' + esc(o.id) + '">' + esc(t("sh_notify_btn")) + "</button></li>"; }).join("") + "</ul>" : "") +
      '<button type="button" class="btn btn-ghost btn-sm" data-shl="hide">' + esc(t("close")) + "</button></div>";
  }
  function refresh() {
    var box = $("#sh-load");
    if (!box || !U.shipments || state.tab !== "shipments") return;
    if (L.ws !== (state.ws && state.ws.id)) L = { ws: state.ws && state.ws.id, to: "new", off: {}, ask: false, busy: false, all: false, sent: null };
    var w = waiting(), rd = ready();
    if (L.to !== "new" && !w.some(function (s) { return s.id === L.to; })) { L.to = "new"; L.ask = false; }
    if (L.to === "new" && !rd.length && w.length && !L.sent && !L.busy) L.to = w[0].id;
    var has = !state.readOnly && (rd.length || w.length || L.sent || (state.orders || []).length);
    box.classList.toggle("hidden", !has);
    if (!has) { box.textContent = ""; return; }
    shell(box);
    var all = pool(), list = picked(), kgs = list.reduce(function (a, o) { return a + num(o.weight_kg); }, 0), nw = list.filter(function (o) { return !(num(o.weight_kg) > 0); }).length;
    if (!list.length) L.ask = false;
    $("#shl-h").textContent = t(all.length ? "shl_title" : "shl_title0");
    $("#shl-sum").textContent = !all.length ? t("shl_empty_d") : t("shl_sum", { n: list.length, w: kg(kgs) }) + (nw ? ". " + t("shl_nw", { n: nw }) : "");
    $("#shl-to").innerHTML = !w.length ? "" : [{ id: "new", name: t("shl_new"), n: rd.length }].concat(w.map(function (s) { return { id: s.id, name: s.name, n: U.shipments.ordersOf(s.id).filter(live).length }; })).filter(function (x) { return x.n; }).map(function (x) {
      return '<button type="button" class="chip' + (x.id === L.to ? " active" : "") + '" aria-pressed="' + (x.id === L.to) + '" data-shl-to="' + esc(x.id) + '"' + (L.busy ? " disabled" : "") + "><span>" + esc(x.name) + "</span> <b>" + x.n + "</b></button>";
    }).join("");
    // пока вписывают вес, список под пальцами не перерисовываем
    var ae = document.activeElement, typing = ae && ae.hasAttribute && ae.hasAttribute("data-shl-w") && ae.value && !L.ask;
    if (!typing) $("#shl-body").innerHTML = (L.sent ? sentHtml() : "") + (!all.length ? "" : L.ask ? askHtml(list) :
      '<ul class="shl-list">' + all.slice(0, L.all ? 200 : SHOW).map(row).join("") + "</ul>" +
      '<div class="shl-acts"><button type="button" class="btn btn-primary shl-go" data-shl="ask"' + (list.length && !L.busy ? "" : " disabled") + ">" + U.icon("truck", 20) + "<span>" + esc(t(L.busy ? "shl_busy" : "shl_go", { n: list.length })) + "</span></button>" +
        (all.length > SHOW ? '<button type="button" class="btn" data-shl="all">' + esc(L.all ? t("shl_less") : t("shl_all", { n: all.length })) + "</button>" : "") + "</div>");
    truck(list);
  }

  // ---------- вес и отправка ----------
  async function weight(inp) {
    var id = inp.getAttribute("data-shl-w"), v = c.parseNum(inp.value);
    if (!inp.value.trim()) return;
    if (!(v > 0 && v < 100000)) { toast(t("shl_bad_w"), "error"); return; }
    inp.disabled = true;
    try {
      var r = await c.db().from("orders").update({ weight_kg: Math.round(v * 100) / 100 }).eq("id", id);
      if (r.error) throw r.error;
      inp.value = ""; await c.reloadOrders(); refresh();
    } catch (e) { inp.disabled = false; c.handleError(e); }
  }
  async function send() {
    var list = picked(), ids = list.map(function (o) { return o.id; }), db = c.db(), id = L.to, ws = state.ws || {};
    if (L.busy || state.readOnly || !ids.length) return;
    L.busy = true; L.ask = false; L.sent = null; refresh();
    try {
      var r;
      if (id === "new") {
        r = await db.from("shipments").insert({ workspace_id: ws.id, name: newName(), sent_at: c.todayISO(), delivery_currency: ws.default_delivery_currency || "USD", tariff: num(ws.default_delivery_tariff) > 0 ? num(ws.default_delivery_tariff) : null }).select("id").single();
        if (r.error) throw r.error;
        id = r.data.id;
        r = await db.from("orders").update({ shipment_id: id }).in("id", ids); if (r.error) throw r.error;
        r = await db.rpc("shipment_recalc", { p_shipment: id }); if (r.error) throw r.error;
      } else if (!(U.shipments.all().filter(function (s) { return s.id === id; })[0] || {}).sent_at) {
        r = await db.from("shipments").update({ sent_at: c.todayISO() }).eq("id", id); if (r.error) throw r.error;
      }
      r = await db.rpc("shipment_set_status", { p_shipment: id, p_status: "in_transit" }); if (r.error) throw r.error;
      var x = U.scene3d.get().load; if (x && x.el.isConnected) x.go(refresh);
      L.sent = { ids: ids }; L.to = "new"; L.off = {}; L.all = false;
      toast(t("shl_sent", { n: ids.length }), "ok");
      await c.reloadOrders(); await U.shipments.load(true);
      c.tgNotify(ids);
    } catch (e) {   // партия могла уже создаться: она появится кнопкой над машиной, отправку повторяют
      c.handleError(e);
      try { await c.reloadOrders(); await U.shipments.load(true); } catch (e2) { /* сеть вернётся — список обновится */ }
    }
    L.busy = false; refresh();
  }

  var box = $("#sh-load");
  if (box) {
    box.addEventListener("change", function (e) {
      var p = e.target.getAttribute("data-shl-pick");
      if (p) { if (e.target.checked) delete L.off[p]; else L.off[p] = 1; refresh(); var again = box.querySelector('[data-shl-pick="' + p + '"]'); if (again) again.focus(); }
      else if (e.target.hasAttribute("data-shl-w")) weight(e.target);
    });
    box.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.hasAttribute("data-shl-w")) e.target.blur(); });
    box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      var to = b.getAttribute("data-shl-to"), tell = b.getAttribute("data-shl-tell"), a = b.getAttribute("data-shl");
      if (to) { L.to = to; L.ask = false; L.all = false; refresh(); }
      else if (tell) { var o = (state.orders || []).filter(function (x) { return x.id === tell; })[0]; if (o) U.notify.open(o); }
      else if (a === "ask") { L.ask = true; L.sent = null; refresh(); var h = $("#shl-ask-h"); if (h) { h.focus({ preventScroll: true }); h.parentNode.scrollIntoView({ block: "nearest", behavior: "smooth" }); } }
      else if (a === "no") { L.ask = false; refresh(); }
      else if (a === "yes") send();
      else if (a === "all") { L.all = !L.all; refresh(); }
      else if (a === "hide") { L.sent = null; refresh(); }
    });
  }
  U.shipload = { refresh: refresh, ready: ready };
})(window.ULA);
