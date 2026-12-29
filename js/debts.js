// =====================================================
// ULA FACTORY — раздел «Долги»: кто должен, сколько и как давно,
// и готовое напоминание об оплате в один клик (WhatsApp / Telegram / копирование).
//
// Долгом считается остаток по заказу (к оплате − оплачено) только там, где байер
// указал цену для клиента: иначе «к оплате» равно себестоимости, а её клиенту
// называть нельзя. Отменённые заказы не считаются.
// В напоминание попадают только суммы, которые клиент видит на своей странице.
//
// Вынесено из app.js. Общие помощники берутся из window.ULA.core.
// Подключается после app.js и js/notify.js.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var $ = c.$, $$ = c.$$, esc = c.esc, money = c.money, num = c.num, cur = c.cur,
      fmtPhone = c.fmtPhone, state = c.state;

  var OVERDUE_DAYS = 7;       // столько дней без оплаты — «просрочено»
  var FIRM_DAYS = 14;         // дольше — в напоминание добавляем строгую фразу
  var REMIND_KEY = "cc_debt_reminded";   // когда последний раз напоминали (в этом браузере)
  var ui = { filter: "all", limit: 20, open: null };   // limit — сколько клиентов видно; open — у кого раскрыт список заказов

  // ---------- Какие просрочки уже видели (в этом браузере, по кабинетам) ----------
  function seenKey() { return "ula_debt_seen_" + ((state.ws && state.ws.id) || ""); }
  function seenLoad() {
    try { var a = JSON.parse(localStorage.getItem(seenKey()) || "[]"), m = {}; a.forEach(function (k) { m[k] = 1; }); return m; }
    catch (e) { return {}; }
  }
  function seenSave(keys) { try { localStorage.setItem(seenKey(), JSON.stringify(keys)); } catch (e) { /* без хранилища — не страшно */ } }

  // ---------- Когда напоминали (запоминаем в браузере, по кабинетам) ----------
  function reminded() {
    try { return JSON.parse(localStorage.getItem(REMIND_KEY) || "{}") || {}; } catch (e) { return {}; }
  }
  function remindedAt(key) {
    var r = reminded()[state.ws && state.ws.id];
    return r && r[key] ? r[key] : null;
  }
  function markReminded(key, quiet) {
    var all = reminded(), id = state.ws && state.ws.id;
    if (!id) return;
    all[id] = all[id] || {};
    all[id][key] = todayISO();
    try { localStorage.setItem(REMIND_KEY, JSON.stringify(all)); } catch (e) { /* ignore */ }
    if (!quiet) render();
  }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function daysSince(dateOrIso) {
    var d = new Date(String(dateOrIso).length === 10 ? dateOrIso + "T00:00:00" : dateOrIso);
    return Math.max(0, Math.floor((Date.now() - d.getTime()) / 864e5));
  }

  // ---------- Сбор должников ----------
  // «Давно не платит» = сколько дней прошло с заказа или с последней оплаты (что позже)
  function orderAge(o) {
    var ref = o.order_date ? new Date(o.order_date + "T00:00:00").getTime() : 0;
    (o.status_history || []).forEach(function (h) {
      if (h.event_type === "payment") ref = Math.max(ref, new Date(h.created_at).getTime());
    });
    return ref ? Math.max(0, Math.floor((Date.now() - ref) / 864e5)) : 0;
  }

  function clientKey(o) {
    // клиент = постоянный номер из карточки клиента (client_id), а не «последние 9 цифр или имя»;
    // заказ без client_id (база ещё без файла 56) ни с кем не объединяется
    return o.client_id ? "c" + o.client_id : "o" + o.id;
  }

  function collect() {
    var map = {};
    (state.orders || []).forEach(function (o) {
      if (o.status === "cancelled" || o.profit_som == null || num(o.balance_som) <= 0.5) return;
      var k = clientKey(o);
      var g = map[k] || (map[k] = {
        key: k, clientId: o.client_id || "", name: (o.client && o.client.name) || o.client_name || "—",
        phone: String((o.client && o.client.phone) || o.client_phone || "").replace(/[\s().-]/g, ""),
        telegram: String((o.client && o.client.telegram) || "").replace(/^@/, ""),
        orders: [], totals: {}, maxAge: 0, atClient: false
      });
      if (!/^\+\d{9,15}$/.test(g.phone)) g.phoneOk = false; else g.phoneOk = true;
      var age = orderAge(o);
      g.orders.push({ o: o, age: age });
      g.totals[o.client_currency] = (g.totals[o.client_currency] || 0) + num(o.balance_som);
      g.maxAge = Math.max(g.maxAge, age);
      if (o.status === "arrived" || o.status === "delivered") g.atClient = true;   // товар уже у клиента — срочнее
    });
    var list = Object.keys(map).map(function (k) { return map[k]; });
    list.forEach(function (g) {
      g.orders.sort(function (a, b) { return b.age - a.age; });
      g.overdue = g.maxAge >= OVERDUE_DAYS;
    });
    // сначала те, у кого товар уже на руках, потом по давности
    list.sort(function (a, b) { return (b.atClient - a.atClient) || (b.maxAge - a.maxAge); });
    return list;
  }

  function totalsText(totals) {
    return Object.keys(totals).map(function (code) { return cur(totals[code], code); }).join(" + ").replace(/&amp;/g, "&");
  }
  function plain(s) { return String(s).replace(/[  ]/g, " "); }

  // ---------- Бот напоминает сам (Pro, файл 89) ----------
  // state: off — нет кабинета/только просмотр; free — тариф без WhatsApp; nowa — WhatsApp не включён;
  //        ready — можно отправлять через бота; missing — файл 89 ещё не запущен (ничего не показываем)
  var bot = { ws: null, state: "off", lang: "ru", last: {}, busy: false, loading: false };
  function digits(p) { return String(p || "").replace(/\D/g, ""); }
  async function loadBot() {
    var ws = state.ws && state.ws.id;
    if (!ws || !c.db() || state.readOnly || state.limited) { bot.state = "off"; return; }
    if (bot.loading) return;
    bot.loading = true;
    try {
      var info = U.plans && U.plans.isOn() ? U.plans.info() : null;
      if (info && !info.whatsapp) { bot.state = "free"; bot.ws = ws; return; }
      var r = await Promise.all([
        c.db().from("wa_settings").select("enabled,language").eq("workspace_id", ws).maybeSingle(),
        c.db().rpc("wa_reminders", { p_workspace: ws })
      ]);
      if (!state.ws || state.ws.id !== ws) return;
      if (r[1].error || r[0].error) { bot.state = "missing"; return; }
      var st = r[0].data || {};
      bot.lang = st.language || "ru";
      bot.state = st.enabled ? "ready" : "nowa";
      bot.last = {};
      (r[1].data || []).forEach(function (x) { bot.last[x.phone] = x.last_at; });
      bot.ws = ws;
    } catch (e) { bot.state = "missing"; }
    finally { bot.loading = false; }
  }
  // последнее напоминание: из этого браузера или от бота (видно всей команде)
  function lastReminded(g) {
    var a = remindedAt(g.key), b = bot.last[digits(g.phone)];
    var bd = b ? new Date(b) : null;
    var bIso = bd ? bd.getFullYear() + "-" + String(bd.getMonth() + 1).padStart(2, "0") + "-" + String(bd.getDate()).padStart(2, "0") : null;
    if (!a) return bIso;
    if (!bIso) return a;
    return a > bIso ? a : bIso;
  }
  function remindedToday(g) { var d = lastReminded(g); return !!d && daysSince(d) === 0; }
  function botTargets(list) { return list.filter(function (g) { return g.overdue && g.phoneOk && !remindedToday(g); }); }
  function botErr(err) {
    var m = String((err && err.message) || "");
    if (U.plans && U.plans.fromError(err)) return "plan";
    var k = /already_reminded/.test(m) ? "already" : /opted_out/.test(m) ? "optout" : /excluded/.test(m) ? "excluded"
      : /not_enabled/.test(m) ? "off" : /rate_limit/.test(m) ? "rate" : "fail";
    return k;
  }
  async function sendBot(g, text) {
    var res = await c.db().rpc("wa_remind", {
      p_workspace: state.ws.id, p_phone: g.phone, p_name: g.name, p_body: text,
      p_orders: g.orders.map(function (x) { return x.o.id; })
    });
    if (res.error) throw res.error;
    bot.last[digits(g.phone)] = new Date().toISOString();
    return res.data;
  }
  // подсказку «Подключите WhatsApp» / «бот на Pro» можно скрыть на 30 дней (крестик)
  var HIDE_KEY = "ula_debts_bot_hide";
  function botHidden() { try { var v = JSON.parse(localStorage.getItem(HIDE_KEY) || "null"); return !!v && v.s === bot.state && Date.now() - v.at < 30 * 864e5; } catch (e) { return false; } }
  function botX() { return '<button type="button" class="debts-bot-x" data-bot-hide aria-label="' + esc(t("d_bot_hide")) + '" title="' + esc(t("d_bot_hide")) + '">' + (U.icon ? U.icon("x", 18) : "×") + "</button>"; }
  function botBarHtml(list) {
    if (!list.length) return "";
    if ((bot.state === "free" || bot.state === "nowa") && botHidden()) return "";
    var ico = '<span class="debts-bot-ico" aria-hidden="true">' + (U.icon ? U.icon("message", 20) : "") + "</span>";
    if (bot.state === "free") {
      var n = list.filter(function (g) { return g.phoneOk; }).length;
      if (!n) return "";
      return '<div class="debts-bot debts-bot-promo">' + ico + '<div class="debts-bot-copy"><b>' + esc(t("d_bot_free_t", { n: n })) + "</b><span>" + esc(t("d_bot_free_s")) + "</span></div>" +
        '<button type="button" class="btn btn-primary" data-bot-offer><span class="pl-pro-tag">Pro</span> ' + esc(t("d_bot_pro_btn")) + "</button>" + botX() + "</div>";
    }
    if (bot.state === "nowa") {
      return '<div class="debts-bot">' + ico + '<div class="debts-bot-copy"><b>' + esc(t("d_bot_nowa_t")) + "</b><span>" + esc(t("d_bot_ready_s")) + "</span></div>" +
        '<button type="button" class="btn" data-bot-connect>' + esc(t("d_bot_nowa_btn")) + "</button>" + botX() + "</div>";
    }
    if (bot.state === "ready") {
      var k = botTargets(list).length;
      return '<div class="debts-bot debts-bot-on">' + ico + '<div class="debts-bot-copy"><b>' + esc(t("d_bot_ready_t")) + "</b><span>" + esc(t("d_bot_ready_s")) + "</span></div>" +
        (k ? '<button type="button" class="btn btn-primary" data-bot-all data-write' + (bot.busy ? " disabled" : "") + ">" + esc(bot.busy || t("d_bot_all", { n: k })) + "</button>"
           : '<span class="debts-bot-done">✓ ' + esc(t("d_bot_all_done")) + "</span>") + "</div>";
    }
    return "";
  }
  async function remindAll() {
    if (bot.busy || bot.state !== "ready") return;
    var targets = botTargets(collect());
    if (!targets.length) return;
    if (!window.confirm(t("d_bot_confirm", { n: targets.length }))) return;
    var ok = 0, skip = 0, stop = "";
    for (var i = 0; i < targets.length; i++) {
      bot.busy = t("d_bot_progress", { i: i + 1, n: targets.length });
      render();
      try { await sendBot(targets[i], buildReminder(targets[i], bot.lang)); ok++; markReminded(targets[i].key, true); }
      catch (err) {
        var k = botErr(err);
        if (k === "plan" || k === "off" || k === "rate") { stop = k; break; }
        skip++;
      }
    }
    bot.busy = false;
    render();
    if (stop && stop !== "plan") c.toast(t("d_bot_e_" + stop), "error");
    c.toast(t("d_bot_done", { ok: ok, skip: skip + (stop ? targets.length - ok - skip : 0) }), ok ? "ok" : "error");
  }

  // ---------- Показ ----------
  function render() {
    var list = collect();
    var overdueN = list.filter(function (g) { return g.overdue; }).length;

    // красная цифра у пункта меню — только НОВЫЕ просрочки с последнего захода в «Долги»:
    // когда красное всё время (267), его перестают замечать. Все просрочки видны в самом разделе.
    var open = !$("#tab-debts").classList.contains("hidden");
    var lateKeys = list.filter(function (g) { return g.overdue; }).map(function (g) { return g.key; });
    if (open) seenSave(lateKeys);
    var seen = seenLoad(), fresh = lateKeys.filter(function (k) { return !seen[k]; }).length;
    var label = fresh > 99 ? "99+" : String(fresh);
    ["#debts-badge", "#bn-debts-badge", "#bn-more-badge"].forEach(function (sel) {   // у байера «Долги» лежат в «Ещё»
      var b = $(sel);
      if (!b) return;
      // на «Ещё» — только точка: число без названия раздела ничего не говорит (было «99+»)
      var dot = sel === "#bn-more-badge";
      b.textContent = dot ? "" : label;
      b.classList.toggle("bn-dot", dot);
      if (dot) b.setAttribute("aria-label", t("nav_debts") + ": " + label);
      b.classList.toggle("hidden", fresh === 0);
    });

    if (!open) return;

    // заказы с остатком, но без цены для клиента — в долги не входят, говорим об этом
    var unpriced = (state.orders || []).filter(function (o) {
      return o.status !== "cancelled" && o.profit_som == null && num(o.balance_som) > 0.5 && num(o.paid_amount) >= 0 && num(o.total_som) > 0;
    }).length;
    $("#debts-note").textContent = t("d_note") + (unpriced ? " " + t("d_unpriced", { n: unpriced }) : "");

    var shown = ui.filter === "overdue" ? list.filter(function (g) { return g.overdue; }) : list;
    var grand = {};
    list.forEach(function (g) { Object.keys(g.totals).forEach(function (k) { grand[k] = (grand[k] || 0) + g.totals[k]; }); });

    $("#debts-total").innerHTML = list.length
      ? '<span class="debts-total-label">' + esc(t("d_total")) + "</span><b>" + totalsText(grand) + "</b>" +
        '<span class="debts-total-sub">' + esc(t("d_clients", { n: list.length })) + "</span>"
      : "";
    $("#debts-total").insertAdjacentHTML("beforeend", U.wallet ? U.wallet.debtsNote() : "");
    $("#debts-bot").innerHTML = botBarHtml(list);   // предоплата клиентов (файл 50)
    $("#debts-chips").innerHTML = ["all", "overdue"].map(function (f) {
      var n = f === "all" ? list.length : overdueN;
      return '<button type="button" class="chip' + (ui.filter === f ? " active" : "") + '" data-filter="' + f + '"><span>' +
        esc(t(f === "all" ? "d_filter_all" : "d_filter_overdue")) + "</span><b>" + n + "</b></button>";
    }).join("");
    $("#debts-chips").classList.toggle("hidden", !list.length);

    if (!shown.length) {
      $("#debts").innerHTML = "";
      $("#debts-empty").textContent = t(list.length ? "d_empty_overdue" : "d_empty");
      $("#debts-empty").classList.remove("hidden");
      return;
    }
    $("#debts-empty").classList.add("hidden");
    // по шагам: сначала 20 клиентов (самые срочные сверху), дальше — кнопкой «Показать ещё»
    var part = shown.slice(0, ui.limit);
    $("#debts").innerHTML = part.map(cardHtml).join("") +
      (shown.length > part.length ? '<button type="button" class="btn btn-block more" data-debts-more>' + esc(t("td_more", { n: shown.length - part.length })) + "</button>" : "");
  }

  function cardHtml(g) {
    var last = lastReminded(g);
    var when = last ? (daysSince(last) === 0 ? t("d_today") : t("d_ago", { n: daysSince(last) })) : "";
    var rows = g.orders.map(function (x) {
      var o = x.o;
      return '<button type="button" class="debt-order" data-open="' + esc(o.id) + '"><span class="debt-order-no">№ ' + esc(o.order_number) +
        "</span><span class=\"debt-order-name\">" + esc(o.product_ru) + "</span><b>" + cur(o.balance_som, o.client_currency) +
        '</b><small class="muted">' + esc(t("d_days", { n: x.age })) + "</small></button>";
    }).join("");
    return '<article class="debt-card' + (g.overdue ? " overdue" : "") + '" data-key="' + esc(g.key) + '">' +
      '<div class="debt-head"><div><h3>' + esc(g.name) + "</h3>" +
        (g.phone ? '<div class="debt-meta muted">' + esc(fmtPhone(g.phone)) + "</div>" : "") + "</div>" +
        '<div class="debt-sum">' + totalsText(g.totals) + "</div></div>" +
      '<div class="debt-flags">' +
        (g.overdue ? '<span class="debt-flag late">' + esc(t("d_overdue", { n: g.maxAge })) + "</span>" : '<span class="debt-flag">' + esc(t("d_days", { n: g.maxAge })) + "</span>") +
        (g.atClient ? '<span class="debt-flag late">' + esc(t("d_at_client")) + "</span>" : "") +
        '<span class="debt-flag muted-flag">' + esc(when ? t("d_reminded", { when: when }) : t("d_never")) + "</span>" +
        (U.wallet ? U.wallet.chip(g.clientId, g.name, true) : "") +
      "</div>" +
      // список заказов свёрнут: раскрывается у одного клиента за раз
      '<div class="debt-foot"><button type="button" class="debt-toggle" data-debt-toggle="' + esc(g.key) + '" aria-expanded="' + (ui.open === g.key) + '">' +
        "<span>" + esc(t("d_orders", { n: g.orders.length })) + '</span><i aria-hidden="true">›</i></button>' +
      '<button type="button" class="btn btn-primary" data-remind="' + esc(g.key) + '" data-write>' + esc(t("d_remind_s")) + "</button></div>" +
      (ui.open === g.key ? '<div class="debt-orders">' + rows + "</div>" : "") +
    "</article>";
  }

  // ---------- Текст напоминания ----------
  var TXT = {
    ru: {
      hello: function (n) { return n ? "Здравствуйте, " + n + "!" : "Здравствуйте!"; },
      intro: "Напоминаю об оплате.",
      one: function (no, prod, left, total, paid) {
        return "По заказу № " + no + (prod ? " («" + prod + "»)" : "") + " осталось оплатить " + left +
          (paid ? " (всего " + total + ", оплачено " + paid + ")" : "") + ".";
      },
      many: "К оплате по заказам:",
      line: function (no, prod, left) { return "• № " + no + (prod ? " («" + prod + "»)" : "") + " — " + left; },
      more: function (n) { return "…и ещё заказов: " + n; },
      sum: "Итого к оплате: ",
      firm: "Прошу погасить задолженность в ближайшие дни.",
      ask: "Когда сможете оплатить? Если уже оплатили — пришлите, пожалуйста, чек.",
      link: "Детали заказа:"
    },
    en: {
      hello: function (n) { return n ? "Hello, " + n + "!" : "Hello!"; },
      intro: "A friendly reminder about payment.",
      one: function (no, prod, left, total, paid) {
        return "For order " + no + (prod ? " (\"" + prod + "\")" : "") + " there is " + left + " left to pay" +
          (paid ? " (total " + total + ", paid " + paid + ")" : "") + ".";
      },
      many: "Amounts due by order:",
      line: function (no, prod, left) { return "• " + no + (prod ? " (\"" + prod + "\")" : "") + " — " + left; },
      more: function (n) { return "…and " + n + " more orders"; },
      sum: "Total due: ",
      firm: "Please settle the balance in the next few days.",
      ask: "When can you pay? If you have already paid, please send me the receipt.",
      link: "Order details:"
    },
    zh: {
      hello: function (n) { return n ? "您好，" + n + "！" : "您好！"; },
      intro: "温馨提醒付款。",
      one: function (no, prod, left, total, paid) {
        return "订单 " + no + (prod ? "（" + prod + "）" : "") + " 还需支付 " + left +
          (paid ? "（总计 " + total + "，已付 " + paid + "）" : "") + "。";
      },
      many: "各订单待付金额：",
      line: function (no, prod, left) { return "• " + no + (prod ? "（" + prod + "）" : "") + " — " + left; },
      more: function (n) { return "……还有 " + n + " 个订单"; },
      sum: "合计待付：",
      firm: "请在这几天内结清欠款。",
      ask: "您什么时候方便付款？如已付款，请发我付款凭证。",
      link: "订单详情："
    }
  };

  function buildReminder(g, lang) {
    var T = TXT[lang] || TXT.ru;
    var name = String(g.name || "").trim();
    var lines = [T.hello(name && name.length <= 30 ? name : ""), "", T.intro, ""];
    function prod(o) {
      var p = String(lang === "zh" ? (o.product_zh || o.product_ru) : o.product_ru || "").trim();
      return p.length > 40 ? p.slice(0, 37) + "…" : p;
    }
    var link = "";
    if (g.orders.length === 1) {
      var o = g.orders[0].o, cc = o.client_currency;
      lines.push(T.one(o.order_number, prod(o), plain(cur(o.balance_som, cc)), plain(cur(o.total_som, cc)), num(o.paid_amount) > 0 ? plain(cur(o.paid_amount, cc)) : ""));
      link = c.clientUrl(o);
    } else {
      lines.push(T.many);
      g.orders.slice(0, 5).forEach(function (x) {
        lines.push(T.line(x.o.order_number, prod(x.o), plain(cur(x.o.balance_som, x.o.client_currency))));
      });
      if (g.orders.length > 5) lines.push(T.more(g.orders.length - 5));
      lines.push(T.sum + plain(totalsText(g.totals)));
    }
    if (g.maxAge >= FIRM_DAYS) { lines.push(""); lines.push(T.firm); }
    lines.push(""); lines.push(T.ask);
    if (link) { lines.push(""); lines.push(T.link); lines.push(link); }
    return lines.join("\n");
  }

  function remind(key) {
    var g = collect().filter(function (x) { return x.key === key; })[0];
    if (!g) return;
    c.openNotifyText({
      title: t("d_remind_title"),
      sub: g.name + " · " + plain(totalsText(g.totals)),
      build: function (lang) { return buildReminder(g, lang); },
      phone: g.phoneOk ? g.phone : "",
      tg: /^[A-Za-z0-9_]{3,32}$/.test(g.telegram) ? g.telegram : "",
      onSent: function () { markReminded(key); },
      // чат клиента включён (Pro/VIP, файл 93) — напоминание прямо в его чат
      chat: g.clientId && U.chat && U.chat.isOn() && U.chat.clientOn() ? function (text) { return U.chat.sendToClient(g.clientId, text); } : null,
      // Pro: отправить с подключённого номера через бота; на бесплатном — та же кнопка с пометкой Pro
      bot: bot.state === "ready" && g.phoneOk ? function (text) {
        return sendBot(g, text).then(function () { c.toast(t("d_bot_sent"), "ok"); }, function (err) {
          var k = botErr(err);
          if (k !== "plan") c.toast(t("d_bot_e_" + k), "error");
          throw err;
        });
      } : null,
      botLocked: bot.state === "free" && g.phoneOk ? function () { offerBot(); } : null
    });
  }

  function offerBot() {
    var list = collect().filter(function (g) { return g.phoneOk; }), grand = {};
    list.forEach(function (g) { Object.keys(g.totals).forEach(function (k) { grand[k] = (grand[k] || 0) + g.totals[k]; }); });
    if (U.plans) U.plans.offer("remind", { n: list.length, sum: plain(totalsText(grand)) });
  }

  // ---------- События ----------
  function bind() {
    $("#tab-debts").addEventListener("click", function (e) {
      var f = e.target.closest("[data-filter]");
      if (f) { ui.filter = f.getAttribute("data-filter"); ui.limit = 20; render(); return; }
      if (e.target.closest("[data-debts-more]")) { ui.limit += 20; render(); return; }
      var tg = e.target.closest("[data-debt-toggle]");
      if (tg) {
        var k = tg.getAttribute("data-debt-toggle");
        ui.open = ui.open === k ? null : k;
        render();
        return;
      }
      if (e.target.closest("[data-bot-all]")) { remindAll(); return; }
      if (e.target.closest("[data-bot-offer]")) { offerBot(); return; }
      if (e.target.closest("[data-bot-connect]")) { c.switchTab("inbox"); return; }
      if (e.target.closest("[data-bot-hide]")) { try { localStorage.setItem(HIDE_KEY, JSON.stringify({ s: bot.state, at: Date.now() })); } catch (x) { /* без хранилища — просто скрыть */ } var bar = $("#debts-bot"); if (bar) bar.innerHTML = ""; return; }
      var r = e.target.closest("[data-remind]");
      if (r) { remind(r.getAttribute("data-remind")); return; }
      var op = e.target.closest("[data-open]");
      if (op) c.openDetail(op.getAttribute("data-open"));
    });
    // карточка «Долг клиентов» на главной ведёт сюда
    var item = $("#sum-debt") && $("#sum-debt").closest(".summary-item");
    if (item) {
      item.classList.add("summary-link");
      item.setAttribute("role", "button");
      item.setAttribute("tabindex", "0");
      var go = function () { c.switchTab("debts"); };
      item.addEventListener("click", go);
      item.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
    }
  }

  function open() {
    render();
    loadBot().then(function () { if (!$("#tab-debts").classList.contains("hidden")) render(); });
  }

  // «Помощник ULA»: напомнить клиенту по имени (одно совпадение — открываем окно напоминания)
  function remindName(name) {
    var q = String(name || "").toLowerCase().trim();
    if (!q) return false;
    var list = collect(), hit = list.filter(function (g) { return String(g.name || "").toLowerCase().trim() === q; });
    if (hit.length !== 1) hit = list.filter(function (g) { return String(g.name || "").toLowerCase().indexOf(q) !== -1; });
    if (hit.length !== 1) return false;
    remind(hit[0].key);
    return true;
  }
  U.debts = { open: open, refresh: render, bind: bind, remindName: remindName, _collect: collect, _build: buildReminder };
})(window.ULA);
