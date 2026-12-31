// =====================================================
// ULA FACTORY — если сайт не открылся (старый браузер, встроенный браузер мессенджера),
// вместо белого экрана показать подсказку. Вынесено из index.html (правило безопасности CSP).
// =====================================================
// Этот скрипт браузер выполняет сразу после style.css: стили уже здесь — пора качать пакеты скриптов, все вместе (список вписывает scripts/pack_site.mjs)
(function () {
  "use strict";
  (document.documentElement.getAttribute("data-packs") || "").split(" ").forEach(function (src) {
    if (!src) return;
    var l = document.createElement("link");
    l.rel = "preload"; l.as = "script"; l.href = src;
    document.head.appendChild(l);
  });
})();

(function () {
  "use strict";
  function fail() {
    var b = document.getElementById("boot");
    if (!b) return; // сайт уже открылся
    document.documentElement.classList.remove("pre-home");
    document.getElementById("boot-text").innerHTML =
      "Страница не открылась в этом браузере.<br>Откройте ссылку в <b>Chrome</b> или <b>Safari</b>: " +
      "нажмите ⋮ или ••• вверху → «Открыть в браузере».<br><br>" +
      "This page did not open in this browser. Please open the link in Chrome or Safari.";
  }
  window.addEventListener("error", function () { setTimeout(fail, 300); });
  setTimeout(fail, 12000);
})();

// Заставка со знаком при входе в кабинет: один раз за сессию, нажатие — пропустить.
(function () {
  "use strict";
  var el = document.getElementById("intro");
  if (!el) return;
  // новый гость сразу видит главную (js/head.js): заставка её только закрывала бы на несколько секунд
  if (document.documentElement.classList.contains("pre-home")) { el.parentNode.removeChild(el); return; }
  var seen = false;
  try { seen = sessionStorage.getItem("ula_intro") === "1"; sessionStorage.setItem("ula_intro", "1"); } catch (e) {}
  var calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // на страницах для клиентов (витрина, заказ, заявка) заставку не показываем
  var pub = /[?&](order|c|shop|xr|fx|request)=/.test(location.search);
  // когда знак «пролетает» и фон растворяется — сообщить сайту, чтобы блоки «выехали» (app.js, showView)
  var opened = false;
  function open() {
    if (opened) return;
    opened = true;
    el.classList.remove("play-on");
    document.dispatchEvent(new Event("ula-intro-done"));
  }
  function done() { open(); if (el.parentNode) el.parentNode.removeChild(el); }
  if (seen || calm || pub) { done(); return; }
  el.classList.add("play", "play-on");
  el.addEventListener("click", done);
  setTimeout(open, 2400);   // время — в style.css, блок «ЗАСТАВКА ПРИ ВХОДЕ»
  setTimeout(done, 3050);
})();
