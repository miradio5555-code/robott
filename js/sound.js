// =====================================================
// ULA FACTORY — безопасное включение звука.
// iPhone может не дать включить звук (идёт звонок, играет другое приложение, экран только что разблокировали):
// resume() тогда не падает сразу, а отказывает позже, и обычный try/catch этого не ловит.
// U.wakeSound(ctx, onFail) — включить; не вышло — тихо, onFail() даёт завести новый звук при следующем нажатии.
// =====================================================
(function (U) {
  "use strict";
  U.wakeSound = function (ctx, onFail) {
    if (!ctx || ctx.state === "running" || ctx.state === "closed") return;
    function fail() { if (onFail) { try { onFail(); } catch (e) { /* ignore */ } } }
    try { var p = ctx.resume(); if (p && p.catch) p.catch(fail); } catch (e) { fail(); }
  };
})(window.ULA = window.ULA || {});
