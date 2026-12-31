// =====================================================
// ULA FACTORY — «Живая дорога»: один объёмный мир для главного экрана, окна заказа, страницы клиента и «Моих посылок».
//
// Рынок (заявки) → фабрика (закупка) → склад в Китае → перевал (в пути) → Бишкек (прибыл).
// Мир — готовые картинки макета (img/w): world — широкая, tall — для телефона, night/tall-night — те же места вечером
// (тёмная тема). Поверх них — настоящие данные: коробок у места тем больше, чем больше заказов на этапе, машин на дороге
// столько, сколько заказов в пути (не больше четырёх), труба дымит только в рабочие часы Китая.
// Нажали на место — камера подлетает к нему, под картой появляются посылки; нажали на посылку — открывается заказ,
// и камера в нём продолжает полёт с того же места.
//
// Все координаты — в точках картинки (WIDE 1800×648, TALL 680×920). Заменили картинку — разметьте заново pts (середина
// дороги), stop, tag, pile, look и chim.
//
// ULA.road: home(el, data) — дорога на главном; journeyHtml(o) + mount(root) — путь одной посылки; pos(o) — место 0…4;
//           parcels(el, data) — «Мои посылки»: все посылки клиента на одной дороге
//           tour(el, data) — главная для гостей: посылку ведут пальцем, мышью или стрелками от рынка до Бишкека
// =====================================================
(function (U) {
  "use strict";
  var c = U.core, esc = c.esc, t = U.t || window.t;
  var STOPS = ["new", "purchasing", "china_warehouse", "in_transit", "arrived"], R = "?r=1";
  var WIDE = { id: "w", w: 1800, h: 648, img: "world", night: "night", big: true, near: 800, truck: 76, box: 30, lane: 5,
    pts: [[-40, 467], [0, 465], [100, 460], [200, 449], [300, 438], [400, 435], [500, 438], [600, 447], [665, 461], [750, 471], [850, 484], [950, 490], [1050, 491], [1150, 486], [1240, 476], [1350, 471], [1415, 475], [1480, 481], [1560, 492], [1650, 507], [1755, 520], [1850, 531]],
    stop: [[200, 449], [560, 443], [930, 489], [1290, 473], [1610, 500]], tag: [[170, 258], [585, 254], [1000, 292], [1300, 300], [1640, 234]],
    pile: [[352, 424], [668, 424], [985, 452], null, [1622, 480]], look: [[230, 360], [560, 350], [960, 390], [1300, 370], [1560, 390]], chim: [433, 210] };
  var TALL = { id: "t", w: 680, h: 920, view: 850, img: "tall", night: "tall-night", near: 400, truck: 50, box: 21, lane: 4,
    pts: [[-20, 208], [25, 221], [50, 231], [85, 240], [125, 243], [165, 244], [210, 241], [260, 241], [310, 247], [360, 253], [410, 260], [460, 268], [505, 276], [545, 283], [585, 289], [615, 296], [637, 306], [650, 320], [652, 336], [645, 350], [660, 420], [700, 520], [680, 561], [650, 565], [600, 567], [550, 566], [500, 564], [450, 559], [400, 551], [350, 540], [300, 525], [250, 509], [210, 495], [165, 481], [125, 475], [90, 474], [65, 479], [51, 492], [49, 507], [56, 522], [75, 537], [105, 553], [145, 568], [190, 582], [225, 594], [260, 609], [285, 627], [298, 650], [305, 675], [314, 697], [332, 716], [360, 732], [395, 746], [440, 760], [490, 773], [540, 784], [590, 793], [640, 800], [700, 807]],
    stop: [[165, 244], [505, 276], [165, 481], [270, 615], [540, 784]], tag: [[145, 122], [505, 130], [215, 312], [300, 585], [468, 650]],
    pile: [[276, 222], [470, 246], [216, 440], null, [548, 752]], look: [[190, 200], [470, 215], [210, 410], [290, 610], [480, 700]], chim: [410, 110], hid: [635, 352, 566] };
  var still = function () { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };
  function f(n) { return Math.round(n * 10) / 10; }

  // ---------- дорога: точки разметки → плавная линия с длиной ----------
  function line(W) {
    if (W.L) return W.L;
    var p = W.pts, L = [], d = 0;
    for (var i = 0; i < p.length - 1; i++) {
      var a = p[i - 1] || p[i], b = p[i], q = p[i + 1], e = p[i + 2] || q;
      for (var k = 0; k < 8; k++) {
        var u = k / 8, pt = [0, 1].map(function (j) {
          return .5 * (2 * b[j] + (q[j] - a[j]) * u + (2 * a[j] - 5 * b[j] + 4 * q[j] - e[j]) * u * u + (3 * b[j] - a[j] - 3 * q[j] + e[j]) * u * u * u);
        });
        if (L.length) d += Math.hypot(pt[0] - L[L.length - 1][0], pt[1] - L[L.length - 1][1]);
        L.push([pt[0], pt[1], d]);
      }
    }
    W.L = L;
    W.at = W.stop.map(function (s) {
      return L.reduce(function (m, q) { var r = Math.hypot(q[0] - s[0], q[1] - s[1]); return r < m[0] ? [r, q[2]] : m; }, [1e9, 0])[1];
    });
    return L;
  }
  function on(W, d) {   // место на дороге через d точек пути; left — дорога здесь ведёт влево
    var L = line(W), a = 0, b = L.length - 1;
    while (b - a > 1) { var m = (a + b) >> 1; if (L[m][2] <= d) a = m; else b = m; }
    var k = Math.max(0, Math.min(1, (d - L[a][2]) / ((L[b][2] - L[a][2]) || 1)));
    return { x: L[a][0] + (L[b][0] - L[a][0]) * k, y: L[a][1] + (L[b][1] - L[a][1]) * k, left: L[b][0] < L[a][0] };
  }
  function trace(W, d) {   // пройденный путь; участок за горой (W.hid) не рисуем
    var pen = false, h = W.hid;
    return line(W).filter(function (q) { return q[2] <= d; }).map(function (q) {
      if (h && q[0] > h[0] && q[1] > h[1] && q[1] < h[2]) { pen = false; return ""; }
      var s = (pen ? "L" : "M") + f(q[0]) + " " + f(q[1]); pen = true; return s;
    }).join("");
  }
  function ride(W) { line(W); return [W.at[2] + (W.at[4] - W.at[2]) * .1, W.at[4] - (W.at[4] - W.at[2]) * .06]; }   // участок «в пути»

  function hourIn(tz) { try { return Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(new Date())); } catch (e) { return 12; } }
  function cnWorks() {
    var h = hourIn("Asia/Shanghai"), d = ""; try { d = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Shanghai", weekday: "short" }).format(new Date()); } catch (e) { /* без дня */ }
    return d !== "Sun" && h >= 9 && h < 18;
  }

  // ---------- мир ----------
  function pic(name, cls) { return '<img class="' + cls + '" src="img/w/' + name + ".webp" + R + '" alt="" loading="lazy" decoding="async" draggable="false">'; }
  function at(x, y, w, inner, cls, more) {   // предмет стоит нижним краем в точке (x, y)
    return '<span class="rd-it ' + cls + '" style="left:' + f(x) + "px;top:" + f(y) + "px;width:" + f(w) + 'px"' + (more || "") + ">" + inner + "</span>";
  }
  function pile(W, i, n) {
    var p = W.pile[i], big = n > 9, w = W.box * (n === 1 ? 1 : big ? 2.6 + Math.min(1.1, Math.log(n / 9) * .32) : 1.7 + n * .07);
    return p ? at(p[0], p[1], w, pic(n === 1 ? "parcel" : big ? "pile2" : "pile1", "rd-sp"), "rd-pile") : "";
  }
  // o: { n: [5 чисел], trucks: число или [доли пути 0…1], me: { d, drive } }
  function world(W, o) {
    var s = ride(W), list = Array.isArray(o.trucks) ? o.trucks : [], h = pic(W.img, "rd-map rd-day") + pic(W.night, "rd-map rd-night");
    if (typeof o.trucks === "number") for (var i = 0; i < o.trucks; i++) list.push((i + .5) / o.trucks);
    if (cnWorks()) h += '<i class="rd-smoke" style="left:' + W.chim[0] + "px;top:" + W.chim[1] + 'px"><i></i><i></i><i></i></i>';
    if (o.me) h += '<svg class="rd-line" viewBox="0 0 ' + W.w + " " + W.h + '" aria-hidden="true"><path d="' + trace(W, o.me.d) + '"/></svg>';
    (o.n || []).forEach(function (n, i) { if (n) h += pile(W, i, n); });
    list.forEach(function (k) { h += at(0, 0, W.truck, pic("truck", "rd-sp"), "rd-truck", ' data-d="' + f(s[0] + (s[1] - s[0]) * k) + '"'); });
    if (o.me) {
      var q = on(W, o.me.d);
      h += at(q.x, q.y + W.lane, o.me.drive ? W.truck * 1.1 : W.box * 1.5, (o.me.drive ? "" : '<i class="rd-ring"></i>') + pic(o.me.drive ? "truck" : "parcel", "rd-sp" + (q.left ? " flip" : "")) +
        '<svg class="rd-pin" viewBox="-15 -73 30 41" aria-hidden="true"><path d="M0-34C-5-43-13-49-13-58a13 13 0 0 1 26 0c0 9-8 15-13 24Z"/><circle cy="-58" r="5"/></svg>', "rd-me");
    }
    return '<div class="rd-cam" style="width:' + W.w + "px;height:" + W.h + 'px">' + h + "</div>";
  }

  // ---------- камера: какой кусок мира виден — [x, y, ширина, высота] ----------
  function frame(sc, W, x, y, w) {   // окно шириной w вокруг точки, не выходя за край картинки
    var r = sc.clientWidth / Math.max(1, sc.clientHeight), vw = Math.min(w, W.w, W.h * r), vh = vw / r;
    return [Math.max(0, Math.min(W.w - vw, x - vw / 2)), Math.max(0, Math.min(W.h - vh, y - vh / 2)), vw, vh];
  }
  function look(sc, v) {
    var cam = sc.querySelector(".rd-cam"), k = sc.clientWidth / v[2];
    sc._v = v;
    if (sc.clientWidth) cam.style.transform = "translate(" + f(-v[0] * k) + "px," + f(-v[1] * k) + "px) scale(" + k.toFixed(4) + ")";
  }
  function fly(sc, to, ms, tick) {
    var from = sc._v || to, t0 = 0, cam = sc.querySelector(".rd-cam");
    cancelAnimationFrame(sc._f || 0);
    function set(v) { look(sc, v); if (tick) tick(v); }
    if (still() || !ms) { cam.style.willChange = ""; set(to); return; }
    cam.style.willChange = "transform";   // пока летим — двигает видеокарта; прилетели — картинка снова резкая
    sc._f = requestAnimationFrame(function step(now) {
      if (!sc.isConnected) return;
      if (!t0) t0 = now;
      var u = Math.min(1, (now - t0) / ms), e = u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      set(from.map(function (q, i) { return q + (to[i] - q) * e; }));
      if (u < 1) sc._f = requestAnimationFrame(step); else cam.style.willChange = "";
    });
  }
  function sharp(sc, W) {   // вблизи нужна картинка вдвое крупнее; грузим её только при первом приближении
    if (!W.big || sc._big) return;
    sc._big = 1;
    var name = (document.documentElement.getAttribute("data-theme") === "dark" ? W.night : W.img), im = new Image();
    im.onload = function () { var el = sc.querySelector(name === W.img ? ".rd-day" : ".rd-night"); if (el) el.src = im.src; };
    im.src = "img/w/" + name + "-2x.webp" + R;
  }
  // машины едут только пока карту видно
  function drive(sc, W) {
    var s = ride(W), list = [].slice.call(sc.querySelectorAll(".rd-truck")), seen = true, last = 0;
    function put(g) {
      var q = on(W, g._d), edge = Math.min(1, (g._d - s[0]) / 40, (s[1] - g._d) / 40);
      g.style.transform = "translate(" + f(q.x) + "px," + f(q.y + (q.left ? -1 : W.lane)) + "px) translate(-50%,-94%)" + (q.left ? " scaleX(-1)" : "");
      g.style.opacity = Math.max(0, Math.min(1, edge + .001));
    }
    list.forEach(function (g) { g._d = Number(g.dataset.d); put(g); });
    if (!list.length || still()) return;
    if (window.IntersectionObserver) new IntersectionObserver(function (e) { seen = e[e.length - 1].isIntersecting; }).observe(sc);
    requestAnimationFrame(function step(now) {
      if (!sc.isConnected) return;
      var dt = last ? Math.min(60, now - last) : 0; last = now;
      if (seen && !document.hidden) list.forEach(function (g) { g._d += dt * .011 * W.truck / 76; if (g._d >= s[1]) g._d = s[0]; put(g); });
      requestAnimationFrame(step);
    });
  }
  // таблички держатся за свои места, пока камера летит, и не выходят за край карты
  function tags(sc, W, v, sel) {
    var cw = sc.clientWidth || 1, k = cw / v[2], ch = sc.clientHeight, top = sc.closest(".home-route") && sel == null ? (W === TALL ? 84 : 148) : 54;   // на обзоре сверху стоят часы
    [].forEach.call(sc.querySelectorAll(".rd-stop"), function (b) {
      var i = Number(b.dataset.i), p = W.tag[i], x = (p[0] - v[0]) * k, y = (p[1] - v[1]) * k, half = (b._w = b._w || b.offsetWidth) / 2 + 8;
      b.style.transform = "translate(" + f(Math.max(half, Math.min(cw - half, x))) + "px," + f(Math.max(top, Math.min(ch - 8, y))) + "px) translate(-50%,-100%)";
      b.classList.toggle("off", sel != null && sel !== i);
    });
  }

  // ---------- главный экран ----------
  var H = { sel: null, data: null, el: null, W: null, sig: "" }, lastCam = null;
  function whole(W) { return [0, 0, W.w, W.view || W.h]; }
  function home(el, d) {
    H.el = el; H.data = d;
    if (solid(el, d)) return;
    var W = el.clientWidth && el.clientWidth < 620 ? TALL : WIDE, sig = W.id + d.n.join() + document.documentElement.lang + cnWorks();
    if (H.sel != null && !d.n[H.sel]) H.sel = null;
    if (sig === H.sig && el.querySelector(".rd-cam")) { el.querySelector(".rd-top").innerHTML = d.top; el.querySelector(".hr-note").innerHTML = d.note; shelf(); return; }
    H.sig = sig; H.W = W;
    el.innerHTML = '<div class="rd-scene rd-' + W.id + '" style="aspect-ratio:' + W.w + "/" + (W.view || W.h) + '">' + world(W, { n: d.n, trucks: Math.min(4, d.n[3]) }) +
        '<div class="hr-shores rd-top">' + d.top + "</div>" +
        STOPS.map(function (k, i) {
          return '<button type="button" class="rd-stop' + (d.n[i] ? "" : " none") + '" data-i="' + i + '" data-rd-stop="' + i + '" aria-pressed="false" aria-label="' + esc(t("hr_s_" + k) + ": " + d.n[i]) + '"><b>' + d.n[i] + "</b><span>" + esc(t("hr_s_" + k)) + "</span></button>";
        }).join("") +
        '<button type="button" class="rd-back hidden" data-rd-back>' + esc(t("rd_whole")) + "</button></div>" +
      '<div class="rd-shelf" aria-live="polite"></div><p class="hr-note">' + d.note + "</p>";
    var sc = el.querySelector(".rd-scene");
    aim(0); drive(sc, W); shelf();
    watch(sc, function () { if ((sc.clientWidth < 620 ? TALL : WIDE) !== W) { H.sig = ""; home(H.el, H.data); } else aim(0); });
  }
  // 3D-остров с заказами; не умеет устройство — рисованная дорога, как раньше
  function solid(el, d) {
    if (H.flat || !U.scene3d || !U.gl3.ok()) return false;
    if (!el.querySelector(".hr-3d")) el.innerHTML = '<div class="hr-3d"><div class="hr-3d-in"></div><div class="hr-shores rd-top"></div></div><div class="rd-shelf" aria-live="polite"></div><p class="hr-note"></p>';
    var n = d.n[3], tr = []; for (var i = 0; i < Math.min(4, n); i++) tr.push((i + 1) / (Math.min(4, n) + 1));
    var ok = U.scene3d.road(el.querySelector(".hr-3d-in"), { head: 36, n: d.n, trucks: tr, names: STOPS.map(function (k) { return t("hr_s_" + k); }), label: STOPS.map(function (k, i) { return t("hr_s_" + k) + ": " + d.n[i]; }).join(", "),
      pick: function (i) { H.sel = i; shelf(true); } }, function () { H.flat = true; if (H.el && H.el.isConnected) { H.el.innerHTML = ""; H.sig = ""; home(H.el, H.data); } });
    if (!ok) { H.flat = true; el.innerHTML = ""; H.sig = ""; return false; }
    H.sel = U.scene3d.get().road.s.sel;
    el.querySelector(".rd-top").innerHTML = d.top; el.querySelector(".hr-note").innerHTML = d.note; shelf();
    return true;
  }
  function aim(ms) {
    var sc = H.el.querySelector(".rd-scene"), W = H.W, to = whole(W);
    if (!sc.clientWidth) return;   // раздел ещё скрыт — встанем на место, когда его покажут
    if (H.sel != null) { var p = W.look[H.sel]; to = frame(sc, W, p[0], p[1], W.near); sharp(sc, W); }
    if (W === WIDE) lastCam = H.sel == null ? null : to;
    fly(sc, to, ms, function (v) { tags(sc, W, v, H.sel); });
  }
  function select(i) {
    H.sel = H.sel === i ? null : i;
    shelf(true); aim(850);   // сначала полка: на телефоне она меняет высоту карты
  }
  function thumb(o) {
    var ph = c.photoThumbs(o)[0];
    return '<img src="' + (ph ? esc(ph) : "img/w/parcel.webp" + R) + '" alt="" loading="lazy"' + (ph ? "" : ' class="no"') + ">";
  }
  function shelf(fresh) {
    var el = H.el.querySelector(".rd-shelf"), i = H.sel;
    H.el.querySelector(".rd-back").classList.toggle("hidden", i == null);
    H.el.querySelector(".rd-scene, .hr-3d").classList.toggle("near", i != null);
    [].forEach.call(H.el.querySelectorAll(".rd-stop"), function (b, k) { b.setAttribute("aria-pressed", String(k === i)); });
    if (i == null) { el.innerHTML = ""; el.classList.remove("open"); return; }
    var k = STOPS[i], list = H.data.orders(k), row = el.querySelector(".rd-row"), left = row && !fresh ? row.scrollLeft : 0;
    el.innerHTML = '<div class="rd-row' + (fresh ? " fresh" : "") + '">' + list.slice(0, 12).map(function (o, n) {
      var bal = c.num(o.balance_som), eta = U.deadlines ? U.deadlines.etaText(o) : "";
      return '<button type="button" class="rd-parcel" style="--i:' + n + '" data-rd-order="' + esc(o.id) + '"><span class="rd-pic">' + thumb(o) + "</span><span class=\"rd-tx\"><b>" + esc(o.product_ru || o.order_number) + "</b><span>" + esc(o.client_name || o.order_number) + "</span>" +
        (o.client_price != null && bal > 0 ? '<em class="owe">' + esc(t("rd_owe", { s: c.cur(bal, o.client_currency) })) + "</em>" : eta ? "<em>" + esc(t("ca_eta", { d: eta })) + "</em>" : "<em>" + esc(o.order_number) + "</em>") + "</span></button>";
    }).join("") + "</div>" + '<button type="button" class="rd-all" data-hr-status="' + k + '">' + esc(t("rd_all", { n: list.length })) + "</button>";
    el.classList.add("open"); el.firstChild.scrollLeft = left;
  }
  // карту показали или поменяли её ширину (раздел открыли, телефон повернули) — ставим камеру заново
  function watch(sc, fn) {
    var w = sc.clientWidth;
    if (!window.ResizeObserver) return;
    new ResizeObserver(function () { if (sc.clientWidth && sc.clientWidth !== w) { w = sc.clientWidth; fn(); } }).observe(sc);
  }

  // ---------- путь одной посылки ----------
  function pos(o) {   // место: 0…4 и доля участка «в пути»
    var i = STOPS.indexOf(o.status === "awaiting_payment" ? "new" : o.status === "delivered" ? "arrived" : o.status);
    if (i < 0) return null;
    return { i: i, p: i === 3 ? (U.tracking && U.tracking.transit ? U.tracking.transit(o).p : .5) : 0, drive: i === 3 };
  }
  function journeyHtml(o, title, img) {   // img — фото товара: наклейка на 3D-коробке
    var p = pos(o);
    if (!p) return "";
    return '<div class="rd-journey rd-scene" data-i="' + p.i + '" data-p="' + p.p + '" data-key="' + esc(o.order_number || "") + '"' + (o.status === "delivered" ? ' data-done="1"' : "") + (img ? ' data-img="' + esc(img) + '"' : "") + ' role="group" aria-label="' + esc(t("rd_aria", { s: title || t("status_" + o.status) })) + '"></div>';
  }
  var shown = {};   // путь уже показан — при перерисовке камера не летит заново
  function mount(root) {
    [].forEach.call((root || document).querySelectorAll(".rd-journey:not(.on)"), function start(sc) {
      if (!sc._flat && U.scene3d && U.gl3.ok()) {   // 3D: коробка с фото товара идёт по остановкам (js/scene3dview.js)
        var ok3 = U.scene3d.mount("trip", sc, { i: Number(sc.dataset.i), p: Number(sc.dataset.p), done: !!sc.dataset.done, img: sc.dataset.img || "", key: sc.dataset.key, fresh: true, label: sc.getAttribute("aria-label"),
          names: STOPS.map(function (k) { return t("status_" + k); }) }, function () { sc._flat = true; sc.classList.remove("on", "is-3d"); sc.textContent = ""; if (sc.isConnected) start(sc); });
        if (ok3) { sc.classList.add("on", "is-3d"); return; }
      }
      if (!sc.clientWidth) { if (!sc._w) { sc._w = 1; requestAnimationFrame(function () { if (sc.isConnected) start(sc); }); } return; }
      var W = sc.clientWidth < 520 ? TALL : WIDE, i = Number(sc.dataset.i), p = Number(sc.dataset.p), s = ride(W), d = i === 3 ? s[0] + (s[1] - s[0]) * Math.max(0, Math.min(1, p)) : W.at[i];
      var q = on(W, d), key = sc.dataset.key + i + p, again = shown[key], full = false;
      shown[key] = 1;
      sc.classList.add("on");
      sc.innerHTML = world(W, { me: { d: d, drive: i === 3 } }) + '<button type="button" class="rd-back" data-rd-whole aria-pressed="false">' + esc(t("rd_whole")) + "</button>";
      sc._aim = function (ms, all) {
        if (all != null) full = all;
        sc.classList.toggle("tall", full && W === TALL);   // на телефоне весь путь виден, когда карта раскрыта
        fly(sc, full ? (W === TALL ? whole(W) : frame(sc, W, 900, 400, 1800)) : frame(sc, W, q.x + (W === TALL ? 0 : 30), q.y - W.near * .09, W.near * (W === TALL ? .92 : .95)), ms);
      };
      sharp(sc, W); watch(sc, function () { sc._aim(0); });
      if (again || still()) { sc._aim(0); return; }
      sc._v = lastCam && W === WIDE && root && root.id === "detail-body" ? lastCam : frame(sc, W, W.w / 2, W.h * .55, W.w);
      look(sc, sc._v); sc._aim(1500);
    });
  }

  // ---------- «Мои посылки»: все посылки клиента на одной дороге ----------
  // d: { n: [5 чисел], trucks: [доли пути], names: [5 подписей или null], label }; на телефоне карту листают пальцем
  function parcels(el, d, anim) {
    var solid = U.scene3d && !d.flat && U.scene3d.road(el, d, function () { d.flat = true; if (el.isConnected) parcels(el, d); });   // 3D-остров; не умеет устройство — картинка ниже
    el.classList.toggle("is-3d", !!solid);
    if (solid) return;
    el.innerHTML = '<div class="rd-free rd-scene rd-w" role="img" aria-label="' + esc(d.label || "") + '">' + world(WIDE, { n: d.n, trucks: d.trucks.slice(0, 4) }) +
      d.names.map(function (s, i) { return s ? '<span class="rd-stop' + (d.n[i] ? i === 4 ? " ok" : "" : " none") + '" data-i="' + i + '">' + (d.n[i] ? "<b>" + d.n[i] + "</b>" : "") + "<span>" + esc(s) + "</span></span>" : ""; }).join("") + "</div>";
    var sc = el.firstChild, best = [4, 3, 2, 0].filter(function (i) { return d.n[i]; })[0];
    sc._aim = function () { var v = whole(WIDE); look(sc, v); tags(sc, WIDE, v, null); };
    watch(sc, function () { sc._aim(); });
    function place() {
      sc._aim(); drive(sc, WIDE);
      if (el.scrollWidth <= el.clientWidth + 2) return;
      var to = best == null ? 0 : WIDE.stop[best][0] / WIDE.w * el.scrollWidth - el.clientWidth / 2;
      if (anim && !still()) { el.scrollLeft = 0; setTimeout(function () { el.scrollTo({ left: to, behavior: "smooth" }); }, 450); } else el.scrollLeft = to;
    }
    if (sc.clientWidth) place(); else requestAnimationFrame(function () { if (sc.isConnected) place(); });
  }

  // ---------- главная для гостей: посылку ведёт сам посетитель ----------
  // d: { names: [5 подписей мест], hint, label, say(место, доля пути) → строка для чтеца, go(место, доля пути) }
  // Камера на телефоне едет за посылкой, поэтому палец сдвигает посылку на разницу движения, а не «в точку под пальцем».
  function tour(el, d) {
    var W = WIDE, a, z, cur = 0, stage = -1, touched = false, raf = 0, sc = document.createElement("div");
    line(W); a = W.at[0]; z = W.at[4];
    var s = [W.at[2] + (W.at[4] - W.at[2]) * .1, z - 14];   // участок, где посылка едет в машине
    sc.className = "rd-scene rd-tour";
    sc.innerHTML = world(W, { trucks: [], me: { d: a, drive: false } });
    el.textContent = ""; el.appendChild(sc);
    var cam = sc.querySelector(".rd-cam"), me = sc.querySelector(".rd-me"), path = sc.querySelector(".rd-line path"), stops = [];
    me.remove();
    me = document.createElement("div");
    me.className = "rd-drag"; me.tabIndex = 0;
    [["role", "slider"], ["aria-label", d.label], ["aria-valuemin", "0"], ["aria-valuemax", "100"]].forEach(function (x) { me.setAttribute(x[0], x[1]); });
    me.innerHTML = '<span class="rd-hint">' + esc(d.hint) + '</span><span class="rd-grip"><i class="rd-ring"></i>' + pic("parcel", "rd-sp is-box") + pic("truck", "rd-sp is-truck") + "</span>";
    cam.parentNode.appendChild(me);
    d.names.forEach(function (n, i) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "rd-stop"; b.textContent = n; b.tabIndex = -1;   // с клавиатуры места проходят стрелками
      b.addEventListener("click", function () { hold(); run(W.at[i], 900); });
      sc.appendChild(b); stops.push(b);
    });
    function place(x) { return x < W.at[1] - 60 ? 0 : x < W.at[2] - 90 ? 1 : x < s[0] ? 2 : x < s[1] ? 3 : 4; }
    function set(x) {
      cur = Math.max(a, Math.min(z, x));
      var q = on(W, cur), cw = sc.clientWidth, k = Math.max(cw, 1100) / W.w, vw = cw / k, vx = Math.max(0, Math.min(W.w - vw, q.x - vw / 2)), i = place(cur), p = (cur - a) / (z - a);
      cam.style.transform = "translate(" + f(-vx * k) + "px,0) scale(" + k.toFixed(4) + ")";
      path.setAttribute("d", trace(W, cur));
      me.style.transform = "translate(" + f((q.x - vx) * k) + "px," + f((q.y + W.lane) * k) + "px)";
      stops.forEach(function (b, n) {
        b.style.transform = "translate(" + f((W.tag[n][0] - vx) * k) + "px," + f((n === 3 ? 262 : W.tag[n][1] + 6) * k) + "px) translate(-50%,-100%)";
        b.classList.toggle("done", n < i); b.classList.toggle("now", n === i);
      });
      me.classList.toggle("drive", i === 3);
      me.setAttribute("aria-valuenow", String(Math.round(p * 100)));
      if (d.go(i, i === 3 ? (cur - s[0]) / (s[1] - s[0]) : 0) || i !== stage) { stage = i; me.setAttribute("aria-valuetext", d.say()); }
    }
    function run(to, ms) {
      cancelAnimationFrame(raf);
      var from = cur, t0 = 0;
      if (still() || !ms) { set(to); return; }
      raf = requestAnimationFrame(function step(now) {
        if (!sc.isConnected) return;
        if (!t0) t0 = now;
        var u = Math.min(1, (now - t0) / ms), e = u < .5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        set(from + (to - from) * e);
        if (u < 1) raf = requestAnimationFrame(step);
      });
    }
    function hold() { touched = true; cancelAnimationFrame(raf); sc.classList.add("touched"); }
    me.addEventListener("pointerdown", function (e) {
      if (e.button) return;
      hold(); e.preventDefault();
      var x0 = e.clientX, from = cur, cw = sc.clientWidth, gain = cw < 1100 ? (z - a) / (cw * .78) : W.w / cw;
      try { me.setPointerCapture(e.pointerId); } catch (er) { /* старый браузер */ }
      me.classList.add("held");
      function move(ev) { set(from + (ev.clientX - x0) * gain); }
      function up() { me.classList.remove("held"); me.removeEventListener("pointermove", move); me.removeEventListener("pointerup", up); me.removeEventListener("pointercancel", up); }
      me.addEventListener("pointermove", move); me.addEventListener("pointerup", up); me.addEventListener("pointercancel", up);
    });
    me.addEventListener("keydown", function (e) {
      var i = place(cur), n = { ArrowRight: i + 1, ArrowUp: i + 1, ArrowLeft: i - 1, ArrowDown: i - 1, Home: 0, End: 4 }[e.key];
      if (n == null) return;
      e.preventDefault(); hold(); run(n === 3 ? (W.at[2] + z) / 2 : W.at[Math.max(0, Math.min(4, n))], 500);
    });
    watch(sc, function () { set(cur); if (sc.clientWidth > 1100) sharp(sc, W); });
    var rest = s[0] + (s[1] - s[0]) * .42;
    function start() {   // один раз показываем путь сами: рынок → перевал; дальше ведёт человек
      if (sc.clientWidth * (window.devicePixelRatio || 1) > 1900) sharp(sc, W);
      if (d.at != null) { hold(); set(a + (z - a) * d.at); return; }
      if (d.wait) { set(a); return; }   // обучение: ведёт только человек
      set(still() ? rest : a);
      if (still()) return;
      function show() { setTimeout(function () { if (!touched && sc.isConnected) run(rest, 3600); }, 400); }
      if (!window.IntersectionObserver) { show(); return; }
      var io = new IntersectionObserver(function (e) { if (e[e.length - 1].isIntersecting) { io.disconnect(); show(); } }, { threshold: .55 });   // на телефоне дорога ниже первого экрана
      io.observe(sc);
    }
    // мир появляется целиком: пока картинка грузится, таблички и посылка не висят в пустоте
    var map = sc.querySelector(document.documentElement.getAttribute("data-theme") === "dark" ? ".rd-night" : ".rd-day"), gone = false;
    [].forEach.call(sc.querySelectorAll("img"), function (im) { im.loading = "eager"; });
    function ready() { if (gone || !sc.isConnected) return; gone = true; sc.classList.add("ready"); start(); }
    if (map.complete && map.naturalWidth) requestAnimationFrame(ready); else { map.addEventListener("load", ready); map.addEventListener("error", ready); }
    set(d.at != null ? a + (z - a) * d.at : a);
    return { at: function () { return touched ? (cur - a) / (z - a) : null; }, to: function (i, ms) { hold(); run(W.at[i], ms); } };
  }

  document.addEventListener("click", function (e) {
    var q = function (s) { return e.target.closest && e.target.closest(s); }, b;
    if ((b = q("[data-rd-stop]"))) select(Number(b.getAttribute("data-rd-stop")));
    else if (q("[data-rd-back]")) select(H.sel);
    else if ((b = q("[data-rd-order]"))) c.openDetail(b.getAttribute("data-rd-order"));
    else if ((b = q("[data-rd-whole]"))) {
      var sc = b.closest(".rd-journey"), all = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", String(all)); b.textContent = t(all ? "rd_near" : "rd_whole");
      sc._aim(1000, all);
    }
  });

  U.road = { home: home, journeyHtml: journeyHtml, mount: mount, parcels: parcels, tour: tour, pos: pos, STOPS: STOPS };
})(window.ULA);
