// =====================================================
// ULA FACTORY — движение внутри программы (стили — блок «ДВИЖЕНИЕ» в конце style.css).
//   U.motion.glide(nav)        — подложка выбранного раздела переезжает к новому (нижнее меню байера и карго)
//   U.motion.way(from, to, back) — с какой стороны въезжает раздел: "r" или "l"
//   U.motion.steps(ol)         — «Как начать» на главной: посылка едет от шага к шагу вслед за прокруткой
// Всё выключается, если в телефоне включено «Уменьшить движение».
// =====================================================
(function (U) {
  "use strict";
  function still() { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); }

  function glide(nav) {
    if (!nav) return;
    var a = nav.querySelector(".active:not(.hidden)"), w = a ? a.offsetWidth : 0;
    if (!w) { nav.classList.remove("glide"); return; }   // раздел открыт из «Ещё» или меню спрятано
    nav.style.setProperty("--gx", a.offsetLeft + "px");
    nav.style.setProperty("--gw", w + "px");
    if (nav.classList.contains("glide")) return;
    nav.classList.add("glide", "glide-0");               // первый раз — сразу на месте, без проезда через всё меню
    requestAnimationFrame(function () { requestAnimationFrame(function () { nav.classList.remove("glide-0"); }); });
  }
  window.addEventListener("resize", function () { [].forEach.call(document.querySelectorAll(".bottom-nav, .cg-nav"), glide); });

  // порядок — как в нижнем меню; чего там нет, лежит «правее» (в «Ещё»)
  function way(nav, from, to, back) {
    if (back) return "l";
    function at(id) {
      var b = nav && nav.querySelector('[data-tab="' + id + '"]:not(.hidden), [data-cg-tab="' + id + '"]');
      return b ? b.offsetLeft : 9999;
    }
    return at(to) < at(from) ? "l" : "r";
  }

  function steps(ol) {
    if (!ol || ol._ride) return;
    var li = [].slice.call(ol.children), box = document.createElement("li"), wait = 0;
    box.className = "lp-ride"; box.setAttribute("aria-hidden", "true"); box.setAttribute("role", "presentation");
    box.innerHTML = '<img src="img/w/parcel.webp?r=1" alt="" width="52" height="44" loading="lazy" decoding="async">';
    ol.appendChild(box); ol._ride = box; ol.classList.add("has-ride");
    function put() {
      wait = 0;
      var r = ol.getBoundingClientRect(), h = window.innerHeight || 1, wide = window.innerWidth >= 900;
      if (r.bottom < -200 || r.top > h + 200) return;
      // начало — список показался снизу; конец — последний шаг поднялся к середине экрана
      var p = still() ? 1 : Math.max(0, Math.min(1, wide ? (h * .92 - r.top) / (h * .5) : (h * .72 - r.top) / Math.max(1, r.height)));
      ol.style.setProperty("--p", p.toFixed(4));
      li.forEach(function (x, i) { x.classList.toggle("on", p >= i / (li.length - 1) * .98 - .01); });
    }
    function ask() { if (!wait) wait = requestAnimationFrame(put); }
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    put();
  }

  U.motion = { glide: glide, way: way, steps: steps, still: still };
})(window.ULA = window.ULA || {});
