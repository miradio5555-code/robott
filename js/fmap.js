// =====================================================
// ULA FACTORY — раздел «Карта фабрик» (#tab-fmap). Раньше это была отдельная страница: при каждом открытии заново грузились
// библиотеки, вход и данные. Теперь карта живёт внутри приложения: один вход, меню и помощник на месте, второй раз — сразу.
//
//   U.fmap.open()  — показать раздел (зовёт switchTab)     U.fmap.leave() — ушли из раздела
//   U.fmap.warm()  — тихо положить файлы карты в память телефона, пока сайт свободен
//   U.fmap.canBack() / back() — кнопка «назад» телефона идёт по шагам карты
// Файлы карты (factory-map/) подключаются только при первом открытии. Разметка и стили — в Shadow DOM: с приложением не смешиваются.
// =====================================================
(function (U) {
  "use strict";
  var BASE = "factory-map/", host = null, ap = null, uid = "", lang = "", O = null, got = {}, seq = 0;
  function v() { return "?v=" + U.core.APP_VERSION; }
  function pane() { return document.getElementById("tab-fmap"); }
  function need(url, fn) { return got[url] || (got[url] = fn(url).catch(function (e) { delete got[url]; throw e; })); }   // не скачалось — в другой раз попробуем снова
  function get(name, kind) { return need(BASE + name + v(), function (u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error(name + ": " + r.status); return r[kind](); }); }); }
  function script(name) {
    return need(BASE + name + v(), function (u) { return new Promise(function (ok, no) { var s = document.createElement("script"); s.src = u; s.onload = ok; s.onerror = function () { s.remove(); no(new Error(name)); }; document.head.appendChild(s); }); });
  }
  function css(root, name) { return new Promise(function (ok) { var l = document.createElement("link"); l.rel = "stylesheet"; l.href = BASE + name + v(); l.onload = l.onerror = ok; root.appendChild(l); }); }

  // место раздела: под шапкой, правее меню; нижняя панель телефона лежит поверх карты
  function place() {
    var p = pane(), b = document.querySelector("#view-admin .topbar"); if (!p || !b) return;
    var r = b.getBoundingClientRect(); p.style.top = Math.max(0, r.bottom) + "px"; p.style.left = r.left + "px";
  }
  function theme() { if (host) host.toggleAttribute("dark", document.documentElement.getAttribute("data-theme") === "dark"); }

  function wait(text, again) {
    var w = pane().querySelector(".fmap-wait"); w.classList.toggle("hidden", !text); w.querySelector("p").textContent = text || "";
    w.classList.toggle("bad", !!again); w.querySelector("button").classList.toggle("hidden", !again);
  }
  function drop() { if (O) O.dead = true; if (ap) ap.hidden(); if (host) host.remove(); host = ap = O = null; uid = ""; }

  function mount() {
    drop(); var n = ++seq, p = pane(), root;
    uid = U.core.state.me.id; lang = getLang(); host = document.createElement("div"); host.className = "fmap-host"; p.appendChild(host); theme(); wait(window.t("fm_load"));
    root = host.attachShadow({ mode: "open" });
    var o = O = { base: BASE, v: U.core.APP_VERSION, dead: false, home: function () { U.core.switchTab("home"); }, reload: function () { mount(); }, ws: function () { var w = U.core.state.ws; return w && w.id; } };
    var three = U.gl3.ok() ? Promise.all([get("data/china-3d.json", "json"), script("scene.js")]).then(function (x) { return x[0]; }, function () { return null; }) : Promise.resolve(null);
    // карта улиц (Leaflet) нужна позже: объёмный Китай появляется, не дожидаясь её
    o.streets = script("vendor/leaflet/leaflet.js"); o.streets.catch(function () { /* сообщит app.js */ });
    Promise.all([get("view.html", "text"), css(root, "styles.css"), css(root, "vendor/leaflet/leaflet.css"), three, script("remote.js"), script("app.js"), script("read.js")]).then(function (x) {
      if (o.dead || n !== seq) return;
      var box = document.createElement("div"); box.className = "fm buyer"; box.innerHTML = x[0]; root.appendChild(box);
      o.geo3d = x[3]; o.scene = function (el, d) { return x[3] ? U.fmapScene(el, d) : null; };
      wait(""); ap = U.fmapApp(root, U.fmapRemote(U.core.db(), root, o), o);
    }).catch(function (e) { if (o.dead || n !== seq) return; console.warn("карта", e); drop(); wait(window.t("fm_fail"), true); });
  }

  U.fmap = {
    open: function () {
      place();
      if (!U.core.state.me || !U.core.db()) return;
      if (host && uid === U.core.state.me.id && lang === getLang()) { if (ap) ap.shown(); } else mount();
    },
    onLang: function () { if (host && U.core.state.tab === "fmap" && lang !== getLang()) mount(); },   // язык сменили прямо на карте
    leave: function () { if (ap) ap.hidden(); },
    clear: function () { seq++; drop(); },   // вышли из аккаунта: чужая карта не должна остаться в памяти
    canBack: function () { return U.core.state.tab === "fmap" && !!ap && ap.canBack(); },
    back: function () { ap.back(); },
    app: function () { return ap; },
    warm: function () {
      var c = navigator.connection; if (c && (c.saveData || /2g/.test(c.effectiveType || ""))) return;
      ["view.html", "styles.css", "scene.js", "remote.js", "app.js", "read.js", "vendor/leaflet/leaflet.js", "vendor/leaflet/leaflet.css", "data/china-3d.json", "data/china-adm1.json", "data/china-cities.json", "data/china-districts.json"].reduce(function (p, f) {   // по одному, чтобы не мешать сайту; карту уже открыли — она скачает своё сама
        return p.then(function () { return host ? 0 : fetch(BASE + f + v()).then(function (r) { return r.arrayBuffer(); }); }).catch(function () { /* нет сети — загрузится при открытии */ });
      }, Promise.resolve());
    }
  };
  document.addEventListener("click", function (e) { if (e.target.closest && e.target.closest("[data-fmap-again]")) mount(); });
  window.addEventListener("resize", function () { if (U.core && U.core.state.tab === "fmap") place(); });
  new MutationObserver(theme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
})(window.ULA);
