// =====================================================
// ULA FACTORY — «Помощник ULA» делает рутину: несколько дел из одной фразы.
//
// «Айбек оплатил 5000, поставь „в пути“ и напиши ему» → карточка со списком: что было и что станет.
// Одно нажатие («Сделать всё») или слово «да» — и всё записано в базу, без открывания форм.
//   • save — запишет сам: оплата, статус, вес, трек, цена, расход, новый заказ;
//   • go   — откроет нужное место: сообщения клиентам отправляете только вы;
//   • pick — не понятно, какой заказ: помощник не угадывает, а даёт выбрать.
// Перед записью оплаты сумма перечитывается из базы: если за это время платёж внёс сотрудник, он не потеряется.
// «Вернуть как было» возвращает прежние значения, но только если после этого никто не вписал другое.
//
// ULA.jvdo.take(actions, hooks) → список дел или null (тогда всё по-старому) · .html(m, i) · .click(m, k, op, val) · .run(m) · .undo(m)
// Показывает и вызывает js/jarvis.js. Тест — tests/jarvisdo_test.mjs.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core, state = c.state, esc = c.esc;
  var H = {};   // от js/jarvis.js: findOrder, findByName, paint
  var COL = { payment: "paid_amount", price: "client_price", weight: "weight_kg", track: "tracking_number" };
  var round = function (n) { return Math.round(n * 100) / 100; };
  var filled = function (v) { return v != null && v !== ""; };

  function writes(a) {
    if (a.type === "fill_order") return filled(a.value);
    if (a.type === "add_expense") return a.value > 0;
    if (a.type === "new_order") return !!(a.client_name && a.product);
    return a.type === "change_status";
  }
  function defCur() { return (state.ws && state.ws.default_client_currency) || "KGS"; }
  function order(id) { return (state.orders || []).filter(function (x) { return x.id === id; })[0] || null; }

  function take(actions, hooks) {
    H = hooks || H;
    var list = Array.isArray(actions) ? actions : [];
    if (!state.ws || state.readOnly || !list.length) return null;
    var steps = list.map(function (a) {
      var s = { a: a, kind: a.miss ? "pick" : writes(a) ? "save" : "go", on: true, st: "" };
      if (s.kind === "save" && a.order_number) {
        var o = H.findOrder(a.order_number);
        if (!o) { s.kind = "pick"; a.options = []; } else s.oid = o.id;
      }
      if (a.type === "add_expense" && state.myRole !== "owner") { s.kind = "no"; s.on = false; }
      return s;
    });
    // просто «открой» — без карточки, сразу
    if (!steps.some(function (s) { return s.kind === "save" || s.kind === "pick"; }) && steps.length < 2) return null;
    // список клиентов нужен новому заказу: свой клиент или новый
    if (steps.some(function (s) { return s.a.type === "new_order"; }) && !(state.clients || []).length && c.loadClients)
      Promise.resolve(c.loadClients()).then(H.paint, H.paint);
    return steps;
  }
  function clientOf(name) { return H.findByName(state.clients || [], name, function (x) { return x.name; }); }

  // сколько уже оплачено с учётом дел выше в этом же списке — чтобы «было» и «станет» сходились
  function before(m, k) {
    var s = m.steps[k], o = order(s.oid), sum = c.num(o && o.paid_amount);
    m.steps.slice(0, k).forEach(function (x) {
      if (x.kind === "save" && x.on && x.st !== "ok" && x.oid === s.oid && x.a.field === "payment") sum = round(sum + Number(x.a.value));
    });
    return sum;
  }
  // дело словами: заголовок, было → станет, предупреждение
  function words(m, k) {
    var s = m.steps[k], a = s.a, o = s.oid ? order(s.oid) : null, r = { title: "", was: "", now: "", warn: "" };
    if (a.type === "add_expense") {
      r.title = t("jvd_expense"); r.now = c.cur(a.value, a.currency || defCur());
      r.sub = [t("ex_cat_" + a.category), a.text].filter(Boolean).join(" · "); return r;
    }
    if (a.type === "new_order") {
      r.title = t("jvd_new", { x: a.client_name });
      r.sub = [a.product, a.quantity ? c.numStr(a.quantity) + " " + t("jvd_pcs") : ""].filter(Boolean).join(" · ");
      r.now = [a.client_price ? c.cur(a.client_price, defCur()) : t("jvd_noprice"), a.paid ? t("jvd_paid", { x: c.cur(a.paid, defCur()) }) : ""].filter(Boolean).join(" · ");
      if (s.st !== "ok" && (state.clients || []).length && !clientOf(a.client_name)) r.warn = t("jvd_newclient");
      return r;
    }
    if (a.type === "fill_order" || a.type === "change_status") {
      var cu = (o && o.client_currency) || defCur(), v = a.value;
      r.title = a.type === "change_status" ? t("jvd_status") : t("jvd_" + a.field);
      if (o) r.sub = [o.client_name, "№ " + o.order_number, o.product_ru].filter(Boolean).join(" · ");
      else r.sub = a.client_name || "";
      if (a.type === "change_status") { r.now = t("status_" + a.status); if (o) r.was = t("status_" + (s.back ? s.back.was : o.status)); }
      else if (a.field === "payment") {
        if (!o) r.now = "+ " + c.numStr(v);
        else {
          var was = s.back ? s.back.was : before(m, k), sum = round(was + Number(v));
          r.was = c.cur(was, cu); r.now = c.cur(sum, cu);
          if (s.st !== "ok" && o.client_price != null && sum > c.num(o.total_som) + 0.01) r.warn = t("jvd_over", { x: c.cur(round(sum - c.num(o.total_som)), cu) });
        }
      } else {
        var old = s.back ? s.back.was : o ? o[COL[a.field]] : null;
        var show = function (x) { return a.field === "price" ? c.cur(x, cu) : a.field === "weight" ? c.numStr(x) + " " + t("jvd_kg") : String(x); };
        r.now = show(v); r.was = filled(old) && (a.field === "track" || c.num(old) > 0) ? show(old) : "";
      }
      if (a.type === "change_status" && o && s.st !== "ok" && o.status !== a.status && o.tg_subs && o.tg_subs.length) r.warn = t("jvd_tg");
      return r;
    }
    r.title = H.label(a);
    if (a.type === "message_client" && a.text) r.sub = a.text.length > 160 ? a.text.slice(0, 157) + "…" : a.text;
    return r;
  }

  function left(m) { return m.steps.filter(function (s) { return s.kind === "save" && s.on && s.st !== "ok" && s.st !== "undone"; }); }
  function waiting(m) { return !!(m && m.steps && !m.fin && !m.cancel && !m.busy && left(m).length); }

  function row(m, i, k) {
    var s = m.steps[k], w = words(m, k), id = 'data-jv-do="' + i + ":" + k + ":", cls = "jvd-row jvd-" + s.kind + (s.st ? " is-" + s.st : "") + (s.on ? "" : " is-off");
    var body = '<span class="jvd-t"><b>' + esc(w.title) + "</b>" + (w.sub ? "<small>" + esc(w.sub) + "</small>" : "") +
      (w.now ? '<span class="jvd-v">' + (w.was && w.was !== w.now ? "<s>" + esc(w.was) + "</s><i>→</i>" : "") + "<strong>" + esc(w.now) + "</strong></span>" : "") +
      (w.warn ? '<em>' + esc(w.warn) + "</em>" : "") + (s.st === "err" ? "<em>" + esc(t("jvd_err")) + "</em>" : "") + (s.kind === "no" ? "<em>" + esc(t("jvd_no")) + "</em>" : "") + "</span>";
    if (s.kind === "go") return '<li class="' + cls + '">' + body + '<button type="button" class="jv-act-btn" ' + id + 'go">' + esc(t("jvd_open")) + "</button></li>";
    if (s.kind === "pick") {
      var opts = (s.a.options || []).map(H.findOrder).filter(Boolean);
      return '<li class="' + cls + '">' + body + (opts.length ? '<div class="jvd-pick"><small>' + esc(t("jvd_which")) + "</small>" + opts.map(function (o) {
        return '<button type="button" class="jv-act-btn" ' + id + "pick:" + esc(o.id) + '"><b>№ ' + esc(o.order_number) + "</b> " + esc(o.product_ru || "") + "</button>"; }).join("") + "</div>"
        : "<em>" + esc(t("jvd_say")) + "</em>") + "</li>";
    }
    var done = s.st === "ok" || s.st === "undone" || s.st === "busy" || s.kind === "no" || m.fin || m.cancel;
    return '<li class="' + cls + '">' + (done ? '<span class="jvd-c" aria-hidden="true">' + (s.st === "ok" ? "✓" : s.st === "busy" ? "…" : "–") + "</span>" + body
      : '<button type="button" class="jvd-tap" role="checkbox" aria-checked="' + s.on + '" ' + id + 'on"><span class="jvd-c" aria-hidden="true">' + (s.on ? "✓" : "") + "</span>" + body + "</button>" +
        '<button type="button" class="jv-act-btn jvd-edit" ' + id + 'edit">' + esc(t("jvd_edit")) + "</button>") + "</li>";
  }
  function html(m, i) {
    if (!m.steps) return "";
    var n = left(m).length, back = m.steps.some(function (s) { return s.st === "ok" && s.back; }), ok = function (op, text, cls) {
      return '<button type="button" class="' + cls + '" data-jv-do="' + i + "::" + op + '"' + (m.busy ? " disabled" : "") + ">" + esc(text) + "</button>"; };
    var foot = m.cancel ? "" : (n ? ok("all", m.busy ? t("saving") : t(n > 1 ? "jvd_all" : "jvd_one", { n: n }), "jvd-main") + (m.fin || m.busy ? "" : ok("no", t("jv_stop"), "jv-act-btn")) : "") +
      (back && !m.busy ? ok("undo", t("jvd_undo"), "jv-act-btn") : "");
    return '<div class="jv-do' + (m.cancel ? " off" : "") + '"><ul>' + m.steps.map(function (s, k) { return row(m, i, k); }).join("") + "</ul>" + (foot ? '<div class="jvd-foot">' + foot + "</div>" : "") + "</div>";
  }

  // ---------- запись ----------
  // Обновить заказ, только если в базе всё ещё то значение, которое мы видели. Ни одной строки — кто-то изменил раньше нас или нет прав.
  async function upd(id, col, val, was) {
    var p = {}; p[col] = val;
    var q = c.db().from("orders").update(p).eq("id", id);
    q = was == null ? q.is(col, null) : q.eq(col, was);
    var r = await q.select("id");
    if (r.error) throw r.error;
    if (!r.data || !r.data.length) throw new Error("jvd_changed");
  }
  async function fresh(id, col) {
    var r = await c.db().from("orders").select(col).eq("id", id).single();
    if (r.error) throw r.error;
    return r.data[col];
  }
  async function save(s) {
    var a = s.a, was, val;
    if (a.type === "add_expense") {
      var ex = await c.db().from("expenses").insert({ workspace_id: state.ws.id, category: a.category, spent_on: c.todayISO(), amount: round(Number(a.value)),
        currency: a.currency || defCur(), note: a.text || null }).select("id").single();
      if (ex.error) throw ex.error;
      s.back = { table: "expenses", id: ex.data.id };
      return;
    }
    if (a.type === "new_order") {
      var ws = state.ws, cl = clientOf(a.client_name), pc = ws.default_purchase_currency || "CNY", cc = defCur(), dc = ws.default_delivery_currency || "USD";
      var v = { workspace_id: ws.id, order_date: c.todayISO(), status: "new", client_name: cl ? cl.name : a.client_name, client_phone: (cl && cl.phone) || null, client_wechat: (cl && cl.wechat) || null,
        product_ru: a.product, quantity: a.quantity || 1, purchase_currency: pc, client_currency: cc, delivery_currency: dc, unit_price_cny: 0, exchange_rate: c.parseNum(c.lastRateFor(pc, cc)),
        delivery_cost: 0, delivery_tariff: c.num(ws.default_delivery_tariff), delivery_rate: c.parseNum(c.lastRateFor(dc, cc)), weight_kg: 0,
        client_price: a.client_price || null, paid_amount: a.paid || 0 };
      if (cl) v.client_id = cl.id;
      var ins = await c.db().from("orders").insert(v).select("id, order_number").single();
      if (ins.error) throw ins.error;
      s.oid = ins.data.id; s.num = ins.data.order_number;
      return;
    }
    var col = a.type === "change_status" ? "status" : COL[a.field];
    was = await fresh(s.oid, col);
    val = a.type === "change_status" ? a.status : a.field === "payment" ? round(c.num(was) + Number(a.value)) : a.field === "track" ? String(a.value) : round(Number(a.value));
    if (was !== val) await upd(s.oid, col, val, was);
    s.back = { id: s.oid, col: col, was: was, now: val };
  }
  // после записи: доставка партии, уведомления, свежие списки — как при обычном сохранении
  async function settle(list) {
    var ids = {}, exp = false, st = [], made = false;
    list.forEach(function (s) {
      var o = s.oid && order(s.oid);
      if (s.a.type === "add_expense") exp = true;
      if (s.a.type === "new_order") made = true;
      if (s.a.type === "change_status" && s.back && s.back.was !== s.back.now) st.push(s.oid);
      if (o && o.shipment_id && (s.a.field === "weight" || (s.a.type === "change_status" && s.back && (s.back.was === "cancelled" || s.back.now === "cancelled")))) ids[o.shipment_id] = 1;
    });
    try {
      for (var k in ids) await c.db().rpc("shipment_recalc", { p_shipment: k });
      await c.reloadOrders();
      if (exp && U.expenses) await U.expenses.reload();
      if (made && U.plans) U.plans.load(state.ws);
      if (made && U.guest && U.guest.on()) U.guest.refresh();
    } catch (e) { console.error(e); }   // дела уже записаны: не обновился только экран
    return st;
  }
  // дела по порядку: второе может зависеть от первого. Одно не вышло — остальные всё равно делаем
  async function run(m) {
    if (m.busy || m.cancel) return;
    var list = left(m), done = [], bad = null;
    if (!list.length) return;
    m.busy = true; H.paint();
    for (var i = 0; i < list.length; i++) {
      list[i].st = "busy"; H.paint();
      try { await save(list[i]); list[i].st = "ok"; done.push(list[i]); }
      catch (e) { list[i].st = "err"; bad = e; console.error(e); }
    }
    var st = done.length ? await settle(done) : [];
    if (st.length) c.tgNotify(st);
    m.busy = false; m.fin = !bad;
    var nums = done.filter(function (s) { return s.num; }).map(function (s) { return "№ " + s.num; });
    m.text = bad ? t("jvd_part", { a: done.length, b: list.length }) : t("jvd_done", { n: done.length }) + (nums.length ? " " + t("jvd_made", { x: nums.join(", ") }) : "");
    H.paint();
    if (bad && !/jvd_changed/.test(String(bad.message))) c.handleError(bad);
  }
  async function undo(m) {
    if (m.busy) return;
    var list = m.steps.filter(function (s) { return s.st === "ok" && s.back; }).reverse(), bad = 0;
    m.busy = true; H.paint();
    var did = [];
    for (var i = 0; i < list.length; i++) {
      var s = list[i], b = s.back;
      try {
        if (b.table) { var r = await c.db().from(b.table).delete().eq("id", b.id); if (r.error) throw r.error; }
        else if (b.was !== b.now) await upd(b.id, b.col, b.was, b.now);
        s.st = "undone"; did.push(s);
      } catch (e) { bad++; console.error(e); }
    }
    await settle(did.filter(function (x) { return x.a.type !== "new_order"; }));
    did.forEach(function (x) { x.back = null; });
    m.busy = false; m.fin = true;
    m.text = t(bad ? "jvd_undo_part" : "jvd_undone");
    H.paint();
  }

  function click(m, k, op, val) {
    var s = m.steps[k];
    if (m.busy) return;
    if (op === "all") return run(m);
    if (op === "undo") return undo(m);
    if (op === "no") m.cancel = true;
    if (op === "on" && s) s.on = !s.on;
    if (op === "pick" && s) {
      var o = order(val);
      if (!o) return;
      // «у Айбека два заказа»: выбрали один раз — остальные дела про этого клиента берут тот же заказ
      m.steps.forEach(function (x) {
        if (x !== s && !(x.kind === "pick" && x.a.client_name && x.a.client_name === s.a.client_name)) return;
        x.a.order_number = o.order_number; x.oid = o.id; x.kind = writes(x.a) ? "save" : "go"; x.on = true;
      });
      m.fin = false;
    }
    if ((op === "edit" || op === "go") && s) { if (op === "edit") s.on = false; H.open(s.a); return; }
    H.paint();
  }

  // «да», «сделай всё» — подтверждение голосом или текстом; фраза длиннее («да, а сколько он должен?») — это уже новый вопрос
  var YES = /^(да|ага|давай|сделай|делай|сделай все|делай все|подтверждаю|сохрани|сохрани все|да сделай|да делай|да давай|да сохрани|да сделай все|ок|окей|хорошо|yes|ok|okay|do it|yes do it|save|save all|confirm|好|好的|是|是的|确认|保存|可以|có|vâng|đồng ý|lưu|làm đi)$/;
  var NO = /^(нет|не надо|отмена|отмени|стоп|no|cancel|stop|不|不要|取消|không|hủy|thôi)$/;
  function reply(text) {
    var q = String(text || "").toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/^(ула|юла|ula) /, "");
    return YES.test(q) ? "yes" : NO.test(q) ? "no" : "";
  }

  U.jvdo = { take: take, html: html, click: click, run: run, undo: undo, waiting: waiting, reply: reply };
})(window.ULA);
