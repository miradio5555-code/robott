// =====================================================
// ULA FACTORY — путь заказа для клиента: 10 этапов, «в пути N дней», маршрут, история (файл 64).
//
// • Статусы заказа (8 штук) не меняются. Этап — уточнение статуса (orders.track_stage). Если этап не задан
//   или не подходит к статусу (байер сменил статус обычной кнопкой), этап берётся из статуса: так работают
//   все старые заказы и база без файла 64.
// • «В пути» считается по дате отправки и сроку в днях; трек-номер не нужен. Без даты отправки берётся время,
//   когда заказу поставили статус «В пути» (из истории). Прогресс ориентировочный — это не GPS.
// • Клиенту — только публичные поля: этап, дата отправки, срок, город назначения, трек-номер, публичный комментарий.
// • Байеру — блок «Путь заказа для клиента» в карточке заказа (только с файлом 64). Смена этапа ничего
//   не отправляет; уведомление уходит только при смене статуса (как и раньше, файл 57).
//
// ULA.tracking: stageIndex(o), transit(o), clientHtml(o, dest), routeHtml(o, dest), historyHtml(o), buyerHtml(o), historyText(item)
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var esc = c.esc;

  var STAGES = ["accepted", "buying", "bought", "cn_warehouse", "packing", "shipped", "arrived_dest", "local", "ready", "received"];
  // какие этапы относятся к какому статусу [первый, последний]; первый — этап по умолчанию
  var RANGE = { "new": [0, 0], awaiting_payment: [0, 0], purchasing: [1, 2], china_warehouse: [3, 4], in_transit: [5, 5], arrived: [6, 8], delivered: [9, 9] };
  // статус, который ставится, если байер выбрал этап вне текущего статуса
  var STATUS_OF = ["new", "purchasing", "purchasing", "china_warehouse", "china_warehouse", "in_transit", "arrived", "arrived", "arrived", "delivered"];
  var SHIPPED = 5, DEF_MIN = 10, DEF_MAX = 20, DAY = 864e5;

  // ---------- этап ----------
  function rangeOf(status) { return RANGE[status] || RANGE["new"]; }
  function stageIndex(o) {
    if (!o || o.status === "cancelled") return -1;
    var r = rangeOf(o.status), i = STAGES.indexOf(o.track_stage);
    return i >= r[0] && i <= r[1] ? i : r[0];
  }
  function statusFor(idx, current) {
    var r = rangeOf(current);
    return idx >= r[0] && idx <= r[1] && RANGE[current] ? current : STATUS_OF[idx];
  }
  function stageName(i) { return t("tk_s_" + STAGES[i]); }

  // ---------- даты (календарные дни, без часовых поясов) ----------
  function now() { return U.tracking && U.tracking._now ? U.tracking._now() : new Date(); }
  function dayOfIso(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || "").slice(0, 10));
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY : null;
  }
  function dayOfMoment(s) {
    var d = new Date(s);
    return isNaN(d.getTime()) ? null : Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;
  }
  function today() { var d = now(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY; }
  function isoOfDay(n) { return new Date(n * DAY).toISOString().slice(0, 10); }
  function int(v) { var n = parseInt(v, 10); return isFinite(n) && n > 0 ? n : 0; }

  // день отправки: указанный байером или момент, когда поставили статус «В пути» (последний такой переход)
  function shipDay(o) {
    var d = dayOfIso(o.shipped_at);
    if (d != null) return d;
    var best = null;
    (o.status_history || []).forEach(function (h) {
      var st = h.status || h.new_status;
      var hit = (h.event_type || "status") === "status" ? st === "in_transit" : h.event_type === "stage" && h.stage === "shipped";
      if (hit && (!best || String(h.created_at) > String(best))) best = h.created_at;
    });
    return best ? dayOfMoment(best) : null;
  }

  // «в пути»: сколько дней, обычный срок, ориентировочные даты, «срок увеличен», положение на маршруте (0…1)
  function transit(o) {
    var idx = stageIndex(o), mn = int(o.transit_days_min), mx = int(o.transit_days_max);
    var custom = mn > 0 && mx > 0 && mn <= mx;
    var lo = custom ? mn : DEF_MIN, hi = custom ? mx : DEF_MAX;
    var ship = shipDay(o), td = today();
    var days = ship != null ? Math.max(0, td - ship) : null;
    // даты из блока «Сроки» (файл 58) байер вписал сам — они главнее расчёта; иначе дата отправки + срок в днях
    var eta = null;
    if (o.delivery_eta_from && o.delivery_eta_to) eta = [String(o.delivery_eta_from).slice(0, 10), String(o.delivery_eta_to).slice(0, 10)];
    else if (ship != null) eta = [isoOfDay(ship + lo), isoOfDay(ship + hi)];
    // «срок увеличен» — только по сроку, который назвал байер (даты в «Сроках» или свой срок в днях), не по обычным 10–20
    var etaTo = o.delivery_eta_to ? dayOfIso(String(o.delivery_eta_to).slice(0, 10)) : null;
    var late = idx >= SHIPPED && idx <= 7 &&
      (etaTo != null ? td > etaTo : ship != null && custom && days > hi);
    var p = idx < SHIPPED ? 0 : idx > SHIPPED ? 1 : days == null ? 0.5 : Math.min(0.9, Math.max(0.06, days / hi));
    // откуда срок: даты вписал байер / срок в днях от байера / обычный срок кабинета. Данных перевозчика здесь нет.
    var src = o.delivery_eta_from && o.delivery_eta_to ? "dates" : custom ? "days" : "usual";
    // на сколько дней позже названного срока (только когда срок действительно прошёл)
    var over = !late ? 0 : etaTo != null ? td - etaTo : days - hi;
    return { idx: idx, days: days, min: lo, max: hi, custom: custom, eta: eta, late: !!late, over: Math.max(0, over), src: src, p: p, ship: ship != null ? isoOfDay(ship) : null };
  }

  // ---------- иконки (тонкие линии, цвет — от текста) ----------
  var P = {
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6"/><path d="M9 17h4"/>',
    bag: '<path d="M5.5 8h13l-1 12a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z"/><path d="M9 8V7a3 3 0 0 1 6 0v1"/>',
    bagok: '<path d="M5.5 8h13l-1 12a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z"/><path d="M9 8V7a3 3 0 0 1 6 0v1"/><path class="tk-draw" pathLength="1" d="m9 14.5 2 2 4-4.5"/>',
    house: '<path d="M2.5 21V9.5L12 4l9.5 5.5V21"/><path d="M6.5 21v-8h11v8"/><path d="M6.5 17h11"/>',
    box: '<path class="tk-lid" d="M3 8.5 12 4l9 4.5-9 4.5z"/><path d="M3 8.5v9l9 4.5 9-4.5v-9"/><path d="M12 13v9"/>',
    truck: '<path d="M2 6.5h12v9.5H2z"/><path d="M14 10h4l3.5 3.5V16H14"/><circle cx="6" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/>',
    flag: '<path d="M5 22V3"/><path class="tk-wave" d="M5 4h12l-2.5 4L17 12H5"/>',
    car: '<path d="M3 16.5V12l2.2-5h9.6l3.2 5H21v4.5"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><path d="M9 17h6"/><path d="M5 12h13"/>',
    boxok: '<path d="M3 8 12 3.5 21 8v9L12 21.5 3 17z"/><path class="tk-draw" pathLength="1" d="m8.5 12.5 2.5 2.5 4.5-5"/>',
    done: '<circle cx="12" cy="12" r="9.5"/><path class="tk-draw" pathLength="1" d="m7.5 12.5 3 3 6-6.5"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    pin: '<path d="M19 10c0 5-7 11-7 11s-7-6-7-11a7 7 0 0 1 14 0z"/><circle cx="12" cy="10" r="2.5"/>',
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9v12h14V9"/><path d="M10 21v-6h4v6"/>',
    smallbox: '<path d="M4 8 12 4l8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4"/><path d="M12 12v8"/>'
  };
  var ICON = ["doc", "bag", "bagok", "house", "box", "truck", "flag", "car", "boxok", "done"];
  function svg(name, size, cls) {
    return '<svg class="tk-ico' + (cls ? " " + cls : "") + '" viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + P[name] + "</svg>";
  }

  // ---------- клиент: текущий этап + шкала ----------
  // большая иконка текущего этапа со своей короткой анимацией (CSS; без анимации — статичная)
  function nowIconHtml(i) {
    var k = STAGES[i], extra = "";
    if (k === "buying") extra = '<span class="tk-dots" aria-hidden="true"><i></i><i></i><i></i></span>';
    if (k === "cn_warehouse") extra = '<span class="tk-mover" aria-hidden="true">' + svg("smallbox", 16) + "</span>";
    return '<span class="tk-now-icon tk-a-' + k + '">' + svg(ICON[i], 34) + extra + "</span>";
  }

  function timelineHtml(idx) {
    var last = STAGES.length - 1;
    return '<ol class="tl" aria-label="' + esc(t("tk_path")) + '">' + STAGES.map(function (k, i) {
      // заказ получен — весь путь пройден, последний шаг тоже зелёный с галочкой
      var finished = i < idx || (idx === last && i === last);
      var st = finished ? "done" : i === idx ? "current" : "todo";
      return '<li class="tl-step ' + st + '"' + (i === idx ? ' aria-current="step"' : "") + ">" +
        '<span class="tl-dot">' + svg(finished ? "check" : ICON[i], finished ? 14 : 15) + "</span>" +
        '<span class="tl-label">' + esc(stageName(i)) + '<span class="sr-only"> — ' + esc(t("tk_" + st)) + "</span></span></li>";
    }).join("") + "</ol>";
  }

  // конфетти — только один раз на этом устройстве и только если анимации разрешены
  function confettiOnce(o) {
    var key = "ula_tk_cf_" + String(o.order_number || "");
    try {
      if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return "";
      if (localStorage.getItem(key)) return "";
      localStorage.setItem(key, "1");
    } catch (e) { return ""; }
    var colors = ["#4CC38A", "#FFD166", "#FF7A89", "#7FB7FF", "#FFFFFF"], h = "";
    for (var i = 0; i < 14; i++) {
      h += '<i style="left:' + (6 + i * 6.6).toFixed(1) + "%;background:" + colors[i % colors.length] + ";animation-delay:" + ((i % 5) * 0.07).toFixed(2) + "s;--dx:" + ((i % 2 ? 1 : -1) * (8 + (i * 7) % 22)) + 'px"></i>';
    }
    return '<span class="tk-confetti" aria-hidden="true">' + h + "</span>";
  }

  // шапка заказа у клиента: текущий этап, описание, «срок увеличен», шкала из 10 этапов
  function clientHtml(o, fold) {
    if (o.status === "cancelled") return '<p class="cancelled-note">' + esc(t("cl_cancelled")) + "</p>";
    var idx = stageIndex(o), k = STAGES[idx];
    return '<div class="tk-now tk-now-' + k + '">' + nowIconHtml(idx) +
        '<div class="tk-now-text"><p class="tk-now-step">' + esc(t("tk_step_of", { n: idx + 1, total: STAGES.length })) + "</p>" +
        '<p class="client-hero-status">' + esc(stageName(idx)) + "</p>" +
        '<p class="tk-now-desc">' + esc(t("tk_d_" + k)) + "</p></div></div>" +
      (fold ? '<details class="dt-fold"><summary>' + esc(t("rd_steps")) + "</summary>" + timelineHtml(idx) + "</details>" : timelineHtml(idx)) +
      (k === "received" ? confettiOnce(o) : "");
  }

  // «1 день / 3 дня / 12 дней» по правилам языка
  function daysText(n) {
    var f = "other";
    try { f = new Intl.PluralRules(c.locale()).select(n); } catch (e) { /* старый браузер */ }
    var k = "tk_days_" + f, s = t(k, { n: n });
    return s === k ? t("tk_days_other", { n: n }) : s;
  }

  // ---------- карта Китай → Центральная Азия (стилизованная SVG-схема, без внешних карт) ----------
  // Координаты — [долгота, широта], упрощённые границы. Проекция простая: 8 точек на градус.
  // рамка: Кыргызстан и западная/центральная часть Китая (восток обрезан — Кыргызстан крупнее)
  var G = { lon0: 66, lon1: 106, lat0: 33, lat1: 46.8, k: 11.5, ky: 15 };
  var GW = (G.lon1 - G.lon0) * G.k, GH = (G.lat1 - G.lat0) * G.ky;
  function gp(p) { return [Math.round((p[0] - G.lon0) * G.k * 10) / 10, Math.round((G.lat1 - p[1]) * G.ky * 10) / 10]; }
  function gPoly(pts) { return "M" + pts.map(function (p) { return gp(p).join(" "); }).join("L") + "Z"; }
  function gLine(pts) { return "M" + pts.map(function (p) { return p.join(" "); }).join("L"); }
  var GEO = {
    cn: [[73.7,39.5],[74.6,37.2],[75.5,36],[78,35.5],[79.5,33],[78.8,31.5],[81,30.2],[85,28.3],[88,27.9],[92,27.8],[96,28.4],[97.5,28.2],[98.6,25],[97.6,24],[99.5,22.2],[101.6,21.2],[103,22.5],[106.5,22.3],[108,21.6],[110,20.3],[111,21.5],[113.5,22.2],[116,22.9],[117.5,23.8],[119.5,25.5],[120.5,27.5],[122,29.9],[121,31],[121.8,31.8],[120.5,33.5],[119.3,35],[122.5,37],[121,37.6],[118.8,37.5],[117.8,38.9],[119.5,39.8],[121.5,40.8],[124,40],[124,49],[117,49],[116,47.5],[119.5,46.6],[116.5,46.3],[113,44.8],[111.8,43.7],[110,42.6],[107,42.4],[105,41.6],[100,42.6],[96.4,42.7],[95.5,44.3],[93.5,45],[90.9,45.2],[90.7,46.9],[88,48.4],[87.3,49],[86,48.5],[85.5,47],[83,47.2],[82.3,45.5],[80.2,45],[80.5,44],[80.8,43.2],[80.2,42.1],[78,41.1],[76.8,40.9],[75.6,40.6],[74.8,40.4]],
    kg: [[73.7,39.5],[73,39.4],[71.5,39.5],[70.2,39.6],[69.4,39.7],[69.6,40.1],[70.6,40.1],[71.7,40.3],[72.6,40.6],[73.1,40.9],[72.2,41.1],[71.3,41.2],[70.4,41.5],[71,42.1],[71.8,42.3],[73.4,42.5],[74.4,43],[75.6,42.9],[77,42.9],[78.5,42.9],[79.6,42.6],[80.2,42.1],[78,41.1],[76.8,40.9],[75.6,40.6],[74.8,40.4]],
  };
  // Маршрут — схема, а не дорога: от склада в Китае одной плавной дугой к погранпереходу и прямо в город.
  var WH = [100, 37];   // условная точка «Склад в Китае»
  // Доставляем только в Бишкек: один маршрут, граница Китай — Кыргызстан
  var BISHKEK = { bp: [75.4, 40.53], end: [74.6, 42.87] };
  // точки дуги (квадратичная кривая, выгнута на север) + прямой отрезок граница → город
  function routePts(d) {
    var a = WH, b = d.bp, cp = [(a[0] + b[0]) / 2, Math.max(a[1], b[1]) + 3.2], out = [];
    for (var i = 0; i <= 24; i++) {
      var u = i / 24, v = 1 - u;
      out.push([v * v * a[0] + 2 * v * u * cp[0] + u * u * b[0], v * v * a[1] + 2 * v * u * cp[1] + u * u * b[1]]);
    }
    for (var j = 1; j <= 4; j++) out.push([b[0] + (d.end[0] - b[0]) * j / 4, b[1] + (d.end[1] - b[1]) * j / 4]);
    return out;
  }
  // часть ломаной от начала до доли f её длины
  function subLine(pts, f) {
    var seg = [], total = 0, i;
    for (i = 1; i < pts.length; i++) { var d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(d); total += d; }
    var left = total * Math.max(0, Math.min(1, f)), out = [pts[0]];
    for (i = 1; i < pts.length; i++) {
      if (left >= seg[i - 1]) { out.push(pts[i]); left -= seg[i - 1]; continue; }
      var r = seg[i - 1] ? left / seg[i - 1] : 0;
      out.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * r, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * r]);
      break;
    }
    return out.map(function (p) { return [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]; });
  }
  function reducedMotion() { try { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } }
  // подпись-«пузырь» у точки: у краёв карты прижимается внутрь, чтобы не обрезаться; below — под точкой
  function gPin(pt, cls, inner, below) {
    var xy = gp(pt), x = xy[0] / GW * 100, y = xy[1] / GH * 100;
    var ax = x < 30 ? -8 : x > 70 ? -92 : -50;
    return '<span class="g-pin ' + cls + '" style="left:' + x.toFixed(2) + "%;top:" + y.toFixed(2) + "%;transform:translate(" + ax + "%," + (below ? "40%" : "-135%") + ')">' + inner + "</span>";
  }

  function geoMapHtml(p, arrived, aria) {
    var d = BISHKEK, pts = routePts(d), all = pts.map(gp), done = subLine(all, p), at = done[done.length - 1];
    var still = reducedMotion();
    var lbl = function (lon, lat, txt, cls) { var xy = gp([lon, lat]); return '<text x="' + xy[0] + '" y="' + xy[1] + '" class="g-lbl ' + (cls || "") + '">' + esc(txt) + "</text>"; };
    return '<div class="tk-geo' + (arrived ? " is-arrived" : "") + '" role="img" aria-label="' + esc(aria) + '">' +
      '<svg viewBox="0 0 ' + GW + " " + GH + '" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">' +
        '<rect class="g-bg" width="' + GW + '" height="' + GH + '"/>' +
        '<path class="g-cn" d="' + gPoly(GEO.cn) + '"/>' +
        '<path class="g-kg" d="' + gPoly(GEO.kg) + '"/>' +
        lbl(80, 35.2, t("tk_from_cn"), "g-big") + lbl(77.6, 41.55, t("tk_g_kg"), "g-kgl") +
        '<path class="g-route" d="' + gLine(all) + '"/>' +
        '<path class="g-done" pathLength="1" d="' + gLine(done) + '"/>' +
        '<g class="g-truck"' + (still ? ' transform="translate(' + at[0] + " " + at[1] + ')"' : "") + ">" +
          (still ? "" : '<animateMotion dur="1.8s" begin="0.2s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="0.2 0.7 0.2 1" path="' + gLine(done) + '"/>') +
          '<circle class="g-truck-bg" r="15"/>' +
          '<g transform="translate(10 -10) scale(-0.84 0.84)" class="g-truck-ico">' + P.truck + "</g>" +
        "</g>" +
      "</svg>" +
      gPin(WH, "g-pin-start", "<i>" + svg("house", 13) + "</i><b>" + esc(t("tk_g_wh")) + "</b>", true) +
      gPin(d.bp, "g-pin-border", "<b>" + esc(t("tk_bd_kg")) + "</b>", true) +
      gPin(d.end, "g-pin-end", "<i>" + svg(arrived ? "check" : "flag", 13) + "</i><b>" + esc(t("tk_c_bishkek")) + "</b>", false) +
    "</div>";
  }

  // ---------- клиент: маршрут Китай → город (только этапы «отправлен», «прибыл», «по городу») ----------
  function routeHtml(o, dest) {
    var tr = transit(o), idx = tr.idx;
    if (idx < SHIPPED || idx > 7) return "";
    var local = idx === 7, to = t("tk_c_bishkek");   // доставляем только в Бишкек
    var from = local ? to : t("tk_from_cn"), end = local ? t("tk_to_door") : to;
    var p = local ? 0.6 : tr.p;
    var rows = "";
    if (!local) {
      if (idx === SHIPPED && tr.days != null) rows += "<div><dt>" + esc(t("tk_days_label")) + "</dt><dd>" + esc(daysText(tr.days)) + "</dd></div>";
      rows += "<div><dt>" + esc(t("tk_usual_label")) + "</dt><dd>" + esc(t("tk_usual", { a: tr.min, b: tr.max })) + "</dd></div>";
      if (tr.eta && idx === SHIPPED) rows += "<div><dt>" + esc(t("tk_eta_label")) + "</dt><dd>" + esc(tr.eta[0] === tr.eta[1] ? c.fmtDate(tr.eta[0]) : c.fmtDate(tr.eta[0]) + " – " + c.fmtDate(tr.eta[1])) + "</dd></div>";
      if (tr.ship) rows += "<div><dt>" + esc(t("tk_shipped_label")) + "</dt><dd>" + esc(c.fmtDate(tr.ship)) + "</dd></div>";
    }
    // путь Китай → Бишкек — карта; доставка по городу — простая схема «Бишкек → адрес»
    var picture = !local
      ? geoMapHtml(idx === SHIPPED ? p : 1, idx === 6, t("tk_route_aria", { a: from, b: end }))
      : '<div class="tk-map' + (idx === 6 ? " is-arrived" : "") + (local ? " is-local" : "") + '" style="--p:' + p.toFixed(3) + '" role="img" aria-label="' +
          esc(t("tk_route_aria", { a: from, b: end })) + '">' +
          '<span class="tk-end tk-end-a">' + svg(local ? "house" : "pin", 18) + "</span>" +
          '<span class="tk-line"><span class="tk-fill"></span></span>' +
          '<span class="tk-vehicle">' + svg(local ? "car" : "truck", 26) + "</span>" +
          '<span class="tk-end tk-end-b">' + svg(local ? "home" : "flag", 18) + "</span>" +
        "</div>" +
        '<div class="tk-ends"><span>' + esc(from) + "</span><span>" + esc(end) + "</span></div>";
    return '<section class="client-block tk-route" aria-labelledby="tk-route-t"><h2 id="tk-route-t">' + esc(t(local ? "tk_route_local" : "tk_route")) + "</h2>" +
      picture +
      (rows ?'<dl class="tk-facts">' + rows + "</dl>" : "") +
      (tr.late ? '<div class="tk-late" role="status"><p>' + esc(t("tk_late")) + (tr.over > 0 ? " " + esc(t("tk_late_by", { n: tr.over })) : "") + "</p>" +
        // связь — только если байер указал способ связи (тот же блок «Связаться», что ниже на странице)
        (o.contact && (o.contact.telegram || o.contact.phone) ? '<a class="btn btn-sm tk-ask" href="#cab-contact-t">' + esc(t("tk_ask")) + "</a>" : "") + "</div>" : "") +
      (!local ? '<p class="fine-print tk-src">' + esc(t("tk_src_" + tr.src)) + "</p>" : "") +
      '<p class="fine-print">' + esc(t("tk_approx")) + "</p></section>";
  }

  // ---------- история заказа (клиент) ----------
  function eventStage(h) {
    var i = STAGES.indexOf(h.stage);
    if (i !== -1) return i;
    var st = h.status || h.new_status;
    return RANGE[st] ? RANGE[st][0] : -1;
  }
  function historyText(h) {
    var st = h.status || h.new_status;
    // в истории байера (app.js) поля stage нет — там просто «этап для клиента обновлён»
    if (h.event_type === "stage") { var i = "stage" in h ? eventStage(h) : -1; return i === -1 ? t("tk_h_stage") : stageName(i); }
    if (st === "awaiting_payment" || st === "cancelled" || !RANGE[st]) return t("status_" + st);
    return stageName(RANGE[st][0]);
  }
  function historyHtml(o) {
    var all = (o.status_history || []).slice();
    var stageAt = all.filter(function (h) { return h.event_type === "stage"; }).map(function (h) { return Date.parse(h.created_at); });
    // смена этапа, которая сменила и статус, даёт две записи почти в одну секунду — показываем одну (с этапом)
    var items = all.filter(function (h) {
      if (h.event_type === "payment") return true;
      if (h.event_type === "stage") return true;
      if ((h.event_type || "status") !== "status") return false;
      var at = Date.parse(h.created_at);
      return !stageAt.some(function (s) { return Math.abs(s - at) < 10000; });
    }).sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); });
    var list = items.map(function (h) {
      var title = h.event_type === "payment" ? t("history_payment", { amount: c.cur(h.paid_total, o.client_currency) }) : esc(historyText(h));
      var d = new Date(h.created_at);
      var when = isNaN(d.getTime()) ? "" : d.toLocaleString(c.locale(), { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
      return '<li class="tk-h' + (h.event_type === "payment" ? " pay" : "") + '"><time datetime="' + esc(h.created_at) + '">' + esc(when) + "</time>" +
        '<span class="tk-h-title">' + title + "</span>" +
        (h.note ? '<span class="tk-h-note pre"><span class="tk-h-who">' + esc(t("tk_h_buyer")) + ":</span> " + esc(h.note) + "</span>" : "") + "</li>";
    }).join("");
    if (!list) {   // старый заказ без истории: хотя бы текущий этап и дата обновления
      var idx = stageIndex(o);
      list = '<li class="tk-h"><time>' + esc(o.updated_at ? new Date(o.updated_at).toLocaleDateString(c.locale()) : "") + "</time>" +
        '<span class="tk-h-title">' + esc(idx === -1 ? t("status_cancelled") : stageName(idx)) + "</span></li>";
    }
    return '<section class="client-block tk-history" aria-labelledby="tk-hist-t"><h2 id="tk-hist-t">' + esc(t("history_title")) + '</h2><ol class="tk-hist">' + list + "</ol></section>";
  }

  // ---------- байер: блок «Путь заказа для клиента» в карточке заказа ----------
  function hasColumns(o) { return !!o && Object.prototype.hasOwnProperty.call(o, "track_stage"); }
  function buyerHtml(o) {
    if (!hasColumns(o) || o.status === "cancelled") return "";
    var idx = stageIndex(o);
    var opts = STAGES.map(function (k, i) { return '<option value="' + i + '"' + (i === idx ? " selected" : "") + ">" + (i + 1) + ". " + esc(stageName(i)) + "</option>"; }).join("");
    var v = function (x) { return x == null ? "" : esc(x); };
    return '<div class="tk-buyer" data-tk-order="' + esc(o.id) + '"><h4>' + esc(t("tk_b_title")) + "</h4>" +
      '<p class="field-hint">' + esc(t("tk_b_hint")) + "</p>" +
      '<label class="field"><span>' + esc(t("tk_b_stage")) + '</span><select data-tk-stage>' + opts + "</select></label>" +
      '<p class="field-hint tk-b-note hidden" data-tk-status-note></p>' +
      '<fieldset class="tk-b-ship"><legend>' + esc(t("tk_b_ship")) + "</legend>" +
        '<label class="field"><span>' + esc(t("tk_b_shipped")) + '</span><input type="date" data-tk-shipped value="' + v(o.shipped_at && String(o.shipped_at).slice(0, 10)) + '"></label>' +
        '<div class="tk-b-grid">' +
          '<label class="field"><span>' + esc(t("tk_b_min")) + '</span><input type="number" inputmode="numeric" min="1" max="180" step="1" placeholder="' + (wsDef.min || DEF_MIN) + '" data-tk-min value="' + v(o.transit_days_min) + '"></label>' +
          '<label class="field"><span>' + esc(t("tk_b_max")) + '</span><input type="number" inputmode="numeric" min="1" max="180" step="1" placeholder="' + (wsDef.max || DEF_MAX) + '" data-tk-max value="' + v(o.transit_days_max) + '"></label>' +
        "</div>" +
        // продлить срок одним нажатием (при задержке карго): сдвигает «до», сразу сохраняется
        '<div class="tk-ext"><span>' + esc(t("tk_ext_label")) + "</span>" + [3, 5, 7].map(function (n) {
          return '<button type="button" class="btn btn-light" data-tk-ext="' + n + '" data-write>' + esc(t("tk_ext_btn", { n: n })) + "</button>";
        }).join("") + "</div>" +
        '<label class="field"><span>' + esc(t("tk_b_track")) + ' <span class="opt">(' + esc(t("cd_optional")) + ')</span></span><input type="text" maxlength="100" autocomplete="off" spellcheck="false" data-tk-track value="' + v(o.tracking_number) + '"></label>' +
      "</fieldset>" +
      '<label class="field"><span>' + esc(t("tk_b_comment")) + '</span><textarea rows="2" maxlength="500" data-tk-comment>' + v(o.client_comment) + "</textarea></label>" +
      '<p class="field-hint">' + esc(t("tk_b_comment_hint")) + "</p>" +
      '<div class="dl-acts"><button type="button" class="btn btn-primary" data-tk-save data-write>' + esc(t("tk_b_save")) + "</button></div>" +
      '<details data-tk-hist="' + esc(o.id) + '"><summary>' + esc(t("tk_b_history")) + '</summary><ol class="tk-hist tk-hist-b"><li>…</li></ol></details>' +
      "</div>";
  }

  function orderById(id) { return (c.state.orders || []).filter(function (x) { return x.id === id; })[0]; }

  function statusNote(box) {
    var o = orderById(box.getAttribute("data-tk-order")); if (!o) return;
    var idx = Number(box.querySelector("[data-tk-stage]").value), st = statusFor(idx, o.status);
    var el = box.querySelector("[data-tk-status-note]");
    el.textContent = st !== o.status ? t("tk_b_status_change", { s: t("status_" + st) }) : "";
    el.classList.toggle("hidden", st === o.status);
    var ship = box.querySelector("[data-tk-shipped]");
    if (idx >= SHIPPED && !ship.value) ship.value = c.todayISO();   // видно и можно поменять до сохранения
  }

  // проверка полей; null — всё в порядке, иначе ключ текста ошибки
  function validate(v) {
    if (v.min && !(v.min >= 1 && v.min <= 180)) return "tk_e_days";
    if (v.max && !(v.max >= 1 && v.max <= 180)) return "tk_e_days";
    if ((v.min && !v.max) || (!v.min && v.max)) return "tk_e_both";
    if (v.min && v.max && v.min > v.max) return "tk_e_order";
    if (v.shipped && (dayOfIso(v.shipped) == null || dayOfIso(v.shipped) > today() + 1)) return "tk_e_date";
    return null;
  }

  var saving = false;
  function save(box) {
    var id = box.getAttribute("data-tk-order"), o = orderById(id);
    if (!o || saving) return;
    var q = function (s) { return box.querySelector(s).value.trim(); };
    var idx = Number(q("[data-tk-stage]"));
    var v = { shipped: q("[data-tk-shipped]"), min: q("[data-tk-min]") ? Number(q("[data-tk-min]")) : 0, max: q("[data-tk-max]") ? Number(q("[data-tk-max]")) : 0 };
    var bad = validate(v);
    if (bad) { c.toast(t(bad), "error"); return; }
    var payload = {
      track_stage: STAGES[idx],
      shipped_at: v.shipped || null,
      transit_days_min: v.min || null,
      transit_days_max: v.max || null,
      tracking_number: q("[data-tk-track]").replace(/\s+/g, " ").slice(0, 100) || null,
      client_comment: q("[data-tk-comment]").slice(0, 500) || null
    };
    var st = statusFor(idx, o.status);
    if (st !== o.status) payload.status = st;
    saving = true;
    Promise.resolve(c.db().from("orders").update(payload).eq("id", id)).then(function (r) {
      saving = false;
      if (r && r.error) { c.handleError(r.error); return; }
      c.toast(t("tk_b_saved"), "ok");
      return afterSave(id);
    }).catch(function (e) { saving = false; c.handleError(e); });
  }

  // после сохранения: свежие заказы, списки и открытая карточка этого заказа (иначе в ней остались бы старые значения)
  function afterSave(id) {
    return Promise.resolve(c.reloadOrders ? c.reloadOrders(true) : null).then(function () {
      if (c.renderAll) c.renderAll();
      var m = document.getElementById("modal-detail");
      if (m && m.classList.contains("open") && c.openDetail) c.openDetail(id);
    });
  }

  // ---------- продление срока ----------
  function extend(box, n) {
    var id = box.getAttribute("data-tk-order"), o = orderById(id);
    if (!o || saving) return;
    if (o.delivery_eta_to) { c.toast(t("tk_ext_eta"), "error"); return; }   // срок задан датами в блоке «Сроки» (файл 58) — он главнее
    var q = function (sel) { var x = Number(box.querySelector(sel).value); return x > 0 ? x : 0; };
    var mn = q("[data-tk-min]") || wsDef.min || DEF_MIN, mx = q("[data-tk-max]") || wsDef.max || DEF_MAX;
    var next = Math.min(180, mx + n);
    if (next === mx) return;
    saving = true;
    Promise.resolve(c.db().from("orders").update({ transit_days_min: Math.min(mn, next), transit_days_max: next }).eq("id", id)).then(function (r) {
      saving = false;
      if (r && r.error) { c.handleError(r.error); return; }
      c.toast(t("tk_ext_done", { n: next }), "ok");
      return afterSave(id);
    }).catch(function (e) { saving = false; c.handleError(e); });
  }

  // ---------- обычный срок кабинета (Настройки, файл 65) ----------
  // Без файла 65 столбцов нет — запрос вернёт ошибку, и блок в Настройках остаётся скрытым.
  var wsDef = { ws: null, ok: false, min: null, max: null };
  function loadDefaults() {
    var db = c.db(), ws = c.state.ws && c.state.ws.id;
    if (!db || !ws) return Promise.resolve();
    return Promise.resolve(db.from("workspaces").select("default_transit_min, default_transit_max").eq("id", ws).maybeSingle()).then(function (r) {
      var ok = !!r && !r.error && !!r.data;
      wsDef = { ws: ws, ok: ok, min: ok ? r.data.default_transit_min : null, max: ok ? r.data.default_transit_max : null };
    }).catch(function () { wsDef = { ws: ws, ok: false, min: null, max: null }; });
  }
  function refreshSettings() {
    var sec = document.getElementById("tk-def-section");
    if (!sec) return Promise.resolve();
    return loadDefaults().then(function () {
      var show = wsDef.ok && c.state.myRole === "owner";
      sec.classList.toggle("hidden", !show);
      if (!show) return;
      document.getElementById("tk-def-min").value = wsDef.min || "";
      document.getElementById("tk-def-max").value = wsDef.max || "";
    });
  }
  function saveDefaults() {
    var ws = c.state.ws && c.state.ws.id;
    var num = function (id) { var x = document.getElementById(id).value.trim(); return x ? Number(x) : 0; };
    var v = { min: num("tk-def-min"), max: num("tk-def-max") }, bad = validate(v);
    if (bad) { c.toast(t(bad), "error"); return; }
    Promise.resolve(c.db().from("workspaces").update({ default_transit_min: v.min || null, default_transit_max: v.max || null }).eq("id", ws)).then(function (r) {
      if (r && r.error) { c.handleError(r.error); return; }
      wsDef.min = v.min || null; wsDef.max = v.max || null;
      c.toast(t("tk_def_saved"), "ok");
    }).catch(c.handleError);
  }

  function loadHistory(id, det) {
    Promise.resolve(c.db().from("order_status_history").select("event_type, new_status, stage, note, created_at")
      .eq("order_id", id).eq("event_type", "stage").order("created_at", { ascending: false })).then(function (r) {
      var rows = (r && !r.error ? r.data || [] : []).map(function (h) {
        return '<li class="tk-h"><time>' + esc(new Date(h.created_at).toLocaleString(c.locale())) + '</time><span class="tk-h-title">' + esc(historyText(h)) + "</span>" +
          (h.note ? '<span class="tk-h-note pre">' + esc(h.note) + "</span>" : "") + "</li>";
      }).join("") || '<li class="muted">' + esc(t("history_empty")) + "</li>";
      var ol = det.querySelector("ol"); if (ol) ol.innerHTML = rows;
    });
  }

  document.addEventListener("change", function (e) {
    var s = e.target.closest && e.target.closest("[data-tk-stage]");
    if (s) statusNote(s.closest("[data-tk-order]"));
  });
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-tk-save],[data-tk-ext],#tk-def-save");
    if (!b) return;
    if (b.id === "tk-def-save") saveDefaults();
    else if (b.hasAttribute("data-tk-ext")) extend(b.closest("[data-tk-order]"), Number(b.getAttribute("data-tk-ext")));
    else save(b.closest("[data-tk-order]"));
  });
  document.addEventListener("toggle", function (e) {
    var det = e.target;
    if (det && det.matches && det.matches("[data-tk-hist]") && det.open) loadHistory(det.getAttribute("data-tk-hist"), det);
  }, true);

  U.tracking = {
    STAGES: STAGES, stageIndex: stageIndex, statusFor: statusFor, transit: transit, validate: validate,
    clientHtml: clientHtml, routeHtml: routeHtml, loadDefaults: loadDefaults, refreshSettings: refreshSettings, historyHtml: historyHtml, buyerHtml: buyerHtml, historyText: historyText,
    _now: null
  };
})(window.ULA);
