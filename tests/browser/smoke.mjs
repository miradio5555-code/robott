// =====================================================
// ПРОВЕРКА ЭКРАНОВ САЙТА В НАСТОЯЩЕМ CHROME — без сторонних пакетов и без рабочей Supabase.
//
//   npm run smoke                         (то же: node tests/browser/smoke.mjs)
//   node tests/browser/smoke.mjs --shots=папка      ещё и сохранить снимки экранов
//   node tests/browser/smoke.mjs --only=375         только одна ширина (375, 390, 768, 1280)
//   node tests/browser/smoke.mjs --screens=admin- только экраны, чьё имя начинается так, можно несколько через запятую (--full — снимок всей страницы)
//   node tests/browser/smoke.mjs --verbose          показать мелкие кнопки по экранам
//   node tests/browser/smoke.mjs --theme=light       светлая или тёмная тема (dark); по умолчанию — как у системы
//   node tests/browser/smoke.mjs --audit=файл.json  ещё и разбор интерфейса: размеры шрифта, контраст, значки-эмодзи,
//                                                   поля мельче 16 px на телефоне, обрезанный текст (сводка: node tests/browser/ui_report.mjs файл.json)
//
// Сам запускает стенд (tests/browser/server.mjs: настоящие index.html, app.js и стили, вместо Supabase — поддельная база в памяти),
// открывает Chrome без окна и проходит основные экраны на телефоне (375 и 390), планшете (768) и компьютере (1280):
// вход, «Сегодня», заказы, карточка заказа, новый заказ, клиенты, карточка клиента, долги, импорт, путь доставки,
// страница клиента по ссылке, кабинет клиента, настройки, «Ещё».
//
// На каждом экране проверяет:
//   • нет ошибок в скриптах и в консоли;
//   • страница не шире экрана (нет прокрутки вбок);
//   • нужный блок действительно виден;
//   • нет кнопок без названия (их не прочитает экранный диктор) и не вылез ключ фразы вместо текста;
//   • содержимое страницы не лежит поверх шапки, меню и открытого окна;
//   • на телефоне нет кнопок меньше 24 px (кнопки меньше 44 px считаются и выводятся как замечание).
//
// Chrome ищется сам; другой путь — переменная CHROME_BIN. Нужен Node 22 или новее.
// Код выхода: 0 — всё хорошо, 1 — найдены ошибки, 3 — проверку нельзя выполнить (нет Chrome или старый Node).
// =====================================================
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const arg = (n) => (process.argv.find((a) => a.startsWith("--" + n + "=")) || "").split("=").slice(1).join("=");
const SHOTS = arg("shots"), ONLY = arg("only"), SCR = arg("screens"), FULL = process.argv.includes("--full"), VERBOSE = process.argv.includes("--verbose"), AUDIT = arg("audit"), THEME = arg("theme");

function cannot(msg) { console.log("⚠️  Экраны НЕ проверены: " + msg); process.exit(3); }
if (typeof WebSocket === "undefined") cannot("нужен Node 22 или новее (сейчас " + process.version + ")");

function findChrome() {
  const list = [process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium-browser", "/usr/bin/chromium", "/snap/bin/chromium"];
  return list.find((p) => p && fs.existsSync(p));
}
const CHROME = findChrome();
if (!CHROME) cannot("Chrome не найден. Установите Chrome или задайте путь: CHROME_BIN=/путь/к/chrome npm run smoke");

const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kids = [];
let tmp = "";
function cleanup() { kids.forEach((k) => { try { k.kill("SIGKILL"); } catch (e) { /* уже завершён */ } }); if (tmp) try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* ignore */ } }
process.on("exit", cleanup);
process.on("SIGINT", () => process.exit(130));

// ---------- стенд ----------
const port = await freePort();
const stand = spawn(process.execPath, [path.join(ROOT, "tests/browser/server.mjs"), String(port)], { stdio: "ignore" });
kids.push(stand);
const BASE = "http://127.0.0.1:" + port + "/index.html";
for (let i = 0; ; i++) {
  try { const r = await fetch(BASE); if (r.ok) break; } catch (e) { /* ещё не поднялся */ }
  if (i > 50) { console.error("❌ Стенд не запустился (tests/browser/server.mjs)"); process.exit(1); }
  await sleep(100);
}

// ---------- Chrome ----------
tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ula-smoke-"));
const flags = ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + tmp, "--no-first-run", "--no-default-browser-check",
  "--disable-gpu", "--enable-unsafe-swiftshader", "--hide-scrollbars", "--disable-extensions", "--disable-background-networking", "--mute-audio", "about:blank"];
if (process.env.CI || process.platform === "linux") flags.unshift("--no-sandbox", "--disable-dev-shm-usage");
const chrome = spawn(CHROME, flags, { stdio: ["ignore", "ignore", "pipe"] });
kids.push(chrome);
const wsUrl = await new Promise((res, rej) => {
  let buf = "";
  const to = setTimeout(() => rej(new Error("Chrome не ответил за 60 секунд")), 60000);
  chrome.stderr.on("data", (d) => { buf += d; const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf); if (m) { clearTimeout(to); res(m[1]); } });
  chrome.on("exit", () => rej(new Error("Chrome закрылся при запуске")));
}).catch((e) => cannot(e.message));

const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("нет связи с Chrome")); }).catch((e) => cannot(e.message));
let seq = 0;
const waiting = new Map();
const events = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && waiting.has(d.id)) { const w = waiting.get(d.id); waiting.delete(d.id); d.error ? w.rej(new Error(d.error.message)) : w.res(d.result); }
  else if (d.method) events.push(d);
};
// Браузер обязан ответить за 30 секунд: без предела зависшая страница держит проверку часами и не видно, какой экран виноват
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++seq;
  const to = setTimeout(() => { waiting.delete(id); reject(new Error("браузер не ответил за 30 секунд: " + method + " " + String(params.expression || params.url || "").slice(0, 120))); }, 30000);
  const res = (v) => { clearTimeout(to); resolve(v); }, rej = (e) => { clearTimeout(to); reject(e); };
  waiting.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params, sessionId })); });

const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
const cdp = (m, p) => send(m, p, sessionId);
await cdp("Page.enable"); await cdp("Runtime.enable"); await cdp("Log.enable");
// заставку и обучение показываем один раз в жизни — в проверке они только мешают
// окно «Новый уровень» тоже: сценарии стенда с одним и тем же байером и разным числом заказов вызывали бы его на каждом экране
await cdp("Page.addScriptToEvaluateOnNewDocument", { source: "if(/[?&]gl3=1/.test(location.search))window.__gl3force=1;if(/[?&]app=1/.test(location.search))Object.defineProperty(navigator,'standalone',{value:true});try{sessionStorage.setItem('ula_intro','1');localStorage.setItem('ula_game_seen_u-owner_ws1',JSON.stringify({lv:99,b:[\"first\",\"deliv1\",\"deliv10\",\"deliv50\",\"repeat\",\"clients10\",\"full10\",\"tracked\",\"paid\"]}))}catch(e){}" });
// Поддельный микрофон (?mic=1): __mic.ok=false — звук «спит», как на iPhone без нажатия; __mic.loud — говорят
// Поддельный проигрыватель (?voice=1): __voice.out — что звучит и через какой канал; ?ios=1 — сайт думает, что это iPhone
const VOICE_STUB = `if(/[?&]ios=1/.test(location.search))Object.defineProperty(navigator,"userAgent",{value:"Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) Safari/604.1"});
if(/[?&]voice=1/.test(location.search)){(function(){
  var V=window.__voice={out:[],routed:0,stuck:false,said:0,ses:{type:"auto"}};window.__jvAudio="AAAA";
  Object.defineProperty(navigator,"audioSession",{value:V.ses});
  window.Audio=function(){var a=this;a.paused=true;a.currentTime=0;a.play=function(){a.currentTime=0;if(V.stuck)return new Promise(function(){});a.paused=false;a.currentTime=.1;
    var real=/mpeg/.test(a.src);if(real)V.out.push({routed:!!a.ctx,mute:!!a.ctx&&a.ctx.state!=="running",ses:V.ses.type});if(a.onplay)a.onplay();clearTimeout(a.t);a.t=setTimeout(function(){a.paused=true;if(a.onended)a.onended()},real?500:50);return Promise.resolve()};a.pause=function(){a.paused=true;clearTimeout(a.t)}};
  var P=window.AudioContext.prototype;P.createMediaElementSource=function(a){a.ctx=this;V.routed++;return{connect:function(){}}};
  P.createAnalyser=function(){return{fftSize:0,connect:function(){},getByteTimeDomainData:function(){}}};
  window.speechSynthesis.speak=function(u){V.said++;setTimeout(function(){if(u.onstart)u.onstart();if(u.onend)u.onend()},50)};
})()}`;
const MIC_STUB = `if(/[?&]mic=1/.test(location.search)){(function(){
  var M=window.__mic={ok:true,loud:0,opened:0,live:0};
  function Ctx(){this.state=M.ok?"running":"suspended";this.sampleRate=48000;this.currentTime=0;this.destination={};this.p=[];var c=this;this.iv=setInterval(function(){if(c.state!=="running"||!M.ok)return;c.p.forEach(function(p){if(!p.onaudioprocess||!p.on)return;var d=new Float32Array(p.n);for(var i=0;i<p.n;i++)d[i]=(M.loud?.3:.0005)*Math.sin(i/7);p.onaudioprocess({inputBuffer:{getChannelData:function(){return d}}})})},85)}
  Ctx.prototype={resume:function(){if(M.ok&&this.state!=="closed")this.state="running";return Promise.resolve()},close:function(){this.state="closed";clearInterval(this.iv);return Promise.resolve()},
    createMediaStreamSource:function(){return{connect:function(){},disconnect:function(){}}},createMediaElementSource:function(){return{connect:function(){},disconnect:function(){}}},createAnalyser:function(){return{fftSize:0,frequencyBinCount:8,connect:function(){},getByteTimeDomainData:function(){},getByteFrequencyData:function(){}}},
    createScriptProcessor:function(n){var p={n:n,on:true,connect:function(){},disconnect:function(){p.on=false}};this.p.push(p);return p},
    createOscillator:function(){return{frequency:{setValueAtTime:function(){}},connect:function(){},start:function(){},stop:function(){}}},createGain:function(){return{gain:{setValueAtTime:function(){},exponentialRampToValueAtTime:function(){}},connect:function(){}}}};
  window.AudioContext=window.webkitAudioContext=Ctx;
  var gum=function(){M.opened++;M.live++;var tr={readyState:"live",muted:false,stop:function(){if(tr.readyState==="live"){tr.readyState="ended";M.live--}}};return Promise.resolve({getTracks:function(){return[tr]}})};
  if(!navigator.mediaDevices)Object.defineProperty(navigator,"mediaDevices",{value:{getUserMedia:gum}});else navigator.mediaDevices.getUserMedia=gum;
  function K(){} K.prototype={setWords:function(){},on:function(){},remove:function(){},acceptWaveformFloat:function(){}};
  window.Vosk={createModel:function(){return Promise.resolve({KaldiRecognizer:K,terminate:function(){}})}};
  var f=window.fetch;window.fetch=function(u){return /voice\\/manifest/.test(String(u&&u.url||u))?Promise.resolve(new Response('{"v":"t","size":1,"parts":[]}')):f.apply(this,arguments)};
})()}`;
await cdp("Page.addScriptToEvaluateOnNewDocument", { source: MIC_STUB });
await cdp("Page.addScriptToEvaluateOnNewDocument", { source: VOICE_STUB });
if (THEME) await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: THEME }] });

async function ev(expression) {
  const r = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
  return r.result.value;
}
async function waitFor(expression, what, timeout = 8000) {
  const t0 = Date.now();
  for (;;) {
    let v = false;
    try { v = await ev(expression); } catch (e) { /* страница ещё загружается */ }
    if (v) return true;
    if (Date.now() - t0 > timeout) throw new Error("не дождались: " + what);
    await sleep(60);
  }
}
// «fm:…» — искать внутри раздела «Карта фабрик» (его разметка живёт в Shadow DOM, js/fmap.js)
const one = (sel) => sel.startsWith("fm:") ? `((document.querySelector("#tab-fmap:not(.hidden) .fmap-host")||{}).shadowRoot||document.createElement("i")).querySelector(${JSON.stringify(sel.slice(3))})` : `document.querySelector(${JSON.stringify(sel)})`;
const visible = (sel) => `(function(){var e=${one(sel)};if(!e)return false;var r=e.getBoundingClientRect();var s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=="hidden"&&s.display!=="none"})()`;
const click = (sel) => ev(`(function(){var e=${one(sel)};if(!e)throw new Error("нет элемента ${sel.replace(/"/g, "'")}");e.click();return true})()`);
async function open(query) {
  events.length = 0;
  await cdp("Page.navigate", { url: BASE + query });
  await waitFor("document.readyState==='complete' && !document.getElementById('boot')", "сайт открылся (" + query + ")", 15000);
  await sleep(150);
}
const tab = async (name) => { if (name === "chats") await waitFor("document.body.classList.contains('ch-on')", "«Чаты» есть в меню"); await click('.tab[data-tab="' + name + '"]'); await waitFor(visible("#tab-" + name), "раздел " + name); };
const closeModals = () => ev(`(function(){document.querySelectorAll(".modal.open [data-close]").forEach(function(b){b.click()});return true})()`);

// Слои: содержимое страницы не должно лежать поверх шапки, меню и окон (подписи 3D однажды закрыли «Все разделы» и помощника)
const LAYERS = `(function(){
  var bad = [], name = function(e){ return e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\\s+/).slice(0, 2).join(".") : ""); };
  function ctx(s){ return s.position === "fixed" || s.position === "sticky" || (s.zIndex !== "auto" && s.position !== "static") || s.opacity !== "1" || s.transform !== "none" || s.filter !== "none" || s.isolation === "isolate" || (s.backdropFilter && s.backdropFilter !== "none") || /transform|opacity|filter/.test(s.willChange) || /paint|layout|strict|content/.test(s.contain); }
  // 1) обычные блоки страницы: их слой, видимый снаружи, ниже шапки (20)
  document.querySelectorAll("body *").forEach(function(e){
    var s = getComputedStyle(e), z = parseInt(s.zIndex, 10); if (!(z >= 20) || s.position === "static" || !e.getClientRects().length) return;
    for (var p = e, pin = false; p && p !== document.body; p = p.parentElement) { var q = getComputedStyle(p); if (q.position === "fixed" || q.position === "sticky") pin = true; if (ctx(q)) z = parseInt(q.zIndex, 10) || 0; }
    if (!pin && z >= 20) bad.push(name(e) + " (слой " + z + ")");
  });
  document.querySelectorAll(".w3-road .w3-tags").forEach(function(g){ var a = [].filter.call(g.children, function(b){ return b.getClientRects().length && !b.classList.contains("off"); }), t = g.closest(".hr-3d"); t = t && !t.classList.contains("near") ? [].slice.call(t.querySelectorAll(".rd-top > *")) : [];
    a.forEach(function(b, i){ var r = b.getBoundingClientRect(); a.slice(i + 1).concat(t).forEach(function(c){ var q = c.getBoundingClientRect(); if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 2 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 2) bad.push("подпись «" + b.textContent + "» налезла на «" + c.textContent.trim() + "»"); }); }); });
  // 2) открытое окно и шторка «Все разделы»: в каждой точке сверху они сами, а не страница под ними
  var st = document.createElement("style"); st.textContent = "*,*::before,*::after{pointer-events:auto!important;animation:none!important;transition:none!important}"; document.head.appendChild(st);
  function over(box, what){
    var r = box.getBoundingClientRect(), x, y, e;
    for (y = Math.max(0, r.top) + 6; y < Math.min(innerHeight, r.bottom); y += 14) for (x = Math.max(0, r.left) + 6; x < Math.min(innerWidth, r.right); x += 18) {
      if (Math.min(x - r.left, r.right - x) < 26 && Math.min(y - r.top, r.bottom - y) < 26) continue;   // скруглённые углы: там законно видна страница
      e = document.elementFromPoint(x, y);
      if (e && !box.contains(e) && !e.contains(box) && !e.closest(".toast,.pwa-update,.modal.open,.modal.closing,.lightbox,.pk-lock,.tour,.gm-lvup,.jv-line,.crop-modal,.mem-pop,dialog,.gl-undo")) bad.push(name(e) + " поверх «" + what + "»");
    }
  }
  var w = [].slice.call(document.querySelectorAll(".modal.open")); if (w.length === 1) over(w[0], "окна " + w[0].id);
  var m = document.getElementById("section-menu"), b = [document.getElementById("bn-more"), m && m.parentElement.querySelector("button")].filter(function(x){   // кнопка меню и правда доступна: не спрятана и не закрыта, например, открытым чатом
    var r = x && x.getBoundingClientRect(), e = r && r.width && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e && x.contains(e); })[0];
  if (!w.length && m && b) { var h = m.classList.contains("hidden"); m.classList.remove("hidden"); if (m.getClientRects().length) over(m, "Все разделы"); if (h) m.classList.add("hidden"); }
  st.remove();
  return bad.filter(function(x, i){ return bad.indexOf(x) === i; }).slice(0, 6);
})()`;

// Что измеряем на экране (выполняется внутри страницы)
const MEASURE = `(function(){
  var vw = window.innerWidth, out = { overflow: Math.max(document.documentElement.scrollWidth - vw, vw < 1000 && navigator.maxTouchPoints ? vw - screen.width : 0), wide: [], nameless: [], tiny: [], small: 0, smallList: [], keys: [] };
  function shown(e){ var r=e.getBoundingClientRect(), s=getComputedStyle(e); return r.width>0&&r.height>0&&s.visibility!=="hidden"&&s.display!=="none"&&s.opacity!=="0"; }
  function onTop(e){ var r=e.getBoundingClientRect(); var x=Math.min(vw-1,Math.max(0,r.left+r.width/2)), y=Math.min(innerHeight-1,Math.max(0,r.top+r.height/2)); if(r.bottom<0||r.top>innerHeight) return false; var t=e.getRootNode().elementFromPoint(x,y); return !!t&&(e===t||e.contains(t)||t.contains(e)); }
  function name(e){ return (e.id?"#"+e.id:e.tagName.toLowerCase()+(e.className&&typeof e.className==="string"?"."+e.className.trim().split(/\\s+/).slice(0,2).join("."):"")); }
  var scope = document.querySelector(".modal.open:last-of-type") || document;
  var open = Array.prototype.slice.call(document.querySelectorAll(".modal.open")); if (open.length) scope = open[open.length-1];
  if (out.overflow > 1) Array.prototype.forEach.call(document.body.querySelectorAll("*"), function(e){ if(out.wide.length<5&&shown(e)){ var r=e.getBoundingClientRect(); if(r.right>vw+1&&r.width<=vw*3&&!e.closest(".chips,.tabs,[data-scroll-x],.table-wrap,.an-chart")) out.wide.push(name(e)+" →"+Math.round(r.right)); } });
  var deep = document.querySelector("#tab-fmap:not(.hidden) .fmap-host"); deep = scope === document && deep && deep.shadowRoot;   // «Карта фабрик»
  var press = "button, a[href], [role=button], input[type=checkbox], input[type=radio], select";
  if (deep) Array.prototype.forEach.call(deep.querySelectorAll(".fm *"), function(e){ if(out.wide.length<5&&shown(e)&&!e.closest(".leaflet-container,.tabbar,.finds,.rail-list,.scene3d,.kind-chips")){ var r=e.getBoundingClientRect(); if(r.right>vw+1){ out.wide.push(name(e)+" →"+Math.round(r.right)); out.overflow=Math.max(out.overflow,Math.round(r.right-vw)); } } });
  Array.prototype.slice.call(scope.querySelectorAll(press)).concat(deep ? Array.prototype.slice.call(deep.querySelectorAll(press)) : []).forEach(function(e){
    if(!shown(e)||!onTop(e)) return;
    var r=e.getBoundingClientRect();
    if(/^(BUTTON|A)$/.test(e.tagName)||e.getAttribute("role")==="button"){
      var label=(e.getAttribute("aria-label")||e.getAttribute("title")||e.textContent||"").trim();
      if(!label && !e.querySelector("img[alt]:not([alt=''])")) out.nameless.push(name(e));
    }
    if(e.tagName==="A" && getComputedStyle(e).display==="inline") return;   // ссылка внутри текста
    var w=Math.round(r.width),h=Math.round(r.height), lab=e.closest("label"); if(lab){ var lr=lab.getBoundingClientRect(); w=Math.max(w,Math.round(lr.width)); h=Math.max(h,Math.round(lr.height)); }
    if(Math.min(w,h)<24) out.tiny.push(name(e)+" "+Math.round(w)+"×"+Math.round(h)); else if(Math.min(w,h)<44){ out.small++; out.smallList.push(name(e)+" "+Math.round(w)+"×"+Math.round(h)); }
  });
  var tw=document.createTreeWalker(scope===document?document.body:scope, NodeFilter.SHOW_TEXT), n;
  while((n=tw.nextNode())){ var s=n.nodeValue.trim(); if(/^[a-z]{1,6}_[a-z0-9_]{2,}$/.test(s)&&n.parentElement&&!n.parentElement.closest("code,pre,script,style,input,textarea,[data-raw]")&&shown(n.parentElement)) out.keys.push(s); }
  return out;
})()`;


// Разбор интерфейса (только с --audit): что видит человек на экране
const AUDIT_JS = `(function(){
  var vw=innerWidth, vh=innerHeight, scope=document.body, open=document.querySelectorAll(".modal.open"); if(open.length) scope=open[open.length-1];
  function shown(e){ var r=e.getBoundingClientRect(), s=getComputedStyle(e); return r.width>0&&r.height>0&&r.bottom>0&&r.top<vh*3&&s.visibility!=="hidden"&&s.display!=="none"&&+s.opacity>0.05; }
  function rgb(c){ var m=/rgba?\\(([^)]+)\\)/.exec(c); if(!m) return null; var p=m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return {r:p[0],g:p[1],b:p[2],a:p.length>3?p[3]:1}; }
  function lum(c){ return [c.r,c.g,c.b].map(function(v){v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)}).reduce(function(a,v,i){return a+v*[0.2126,0.7152,0.0722][i]},0); }
  function bgOf(e){ for(var x=e;x;x=x.parentElement){ var s=getComputedStyle(x); if(s.backgroundImage&&s.backgroundImage!=="none") return null; var c=rgb(s.backgroundColor); if(c&&c.a>0.9) return c; } return rgb(getComputedStyle(document.body).backgroundColor)||{r:255,g:255,b:255,a:1}; }
  function nm(e){ return e.id?"#"+e.id:e.tagName.toLowerCase()+(typeof e.className==="string"&&e.className.trim()?"."+e.className.trim().split(/\\s+/).slice(0,2).join("."):""); }
  var out={sizes:{},weights:{},tinyText:[],lowContrast:[],emoji:[],svgIcons:0,inputsSmall:[],truncated:0,buttons:0,dom:document.getElementsByTagName("*").length,headings:0};
  var seen=new Set(), emo=/\\p{Extended_Pictographic}/u;
  var tw=document.createTreeWalker(scope,NodeFilter.SHOW_TEXT),n;
  while((n=tw.nextNode())){
    var t=n.nodeValue.trim(), e=n.parentElement; if(!t||!e||seen.has(e)||e.closest("script,style,svg,code,pre,[aria-hidden=true],.sr-only,[role=img],.brand,.lp-logo,.auth-brand,.tab-brand")||!shown(e)) continue; seen.add(e);
    var s=getComputedStyle(e), fs=parseFloat(s.fontSize), fw=s.fontWeight;
    out.sizes[fs]=(out.sizes[fs]||0)+1; out.weights[fw]=(out.weights[fw]||0)+1;
    if(fs<12 && /[\\p{L}\\p{N}]/u.test(t)) out.tinyText.push(nm(e)+" "+fs+"px «"+t.slice(0,24)+"»");
    var fg=rgb(s.color), bg=bgOf(e);
    if(fg&&bg&&/[\\p{L}\\p{N}]/u.test(t)){ var a=fg.a*(+s.opacity||1); var mix={r:fg.r*a+bg.r*(1-a),g:fg.g*a+bg.g*(1-a),b:fg.b*a+bg.b*(1-a)}; var L1=lum(mix),L2=lum(bg), cr=(Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05);
      var big=fs>=24||(fs>=18.66&&+fw>=700); if(cr<(big?3:4.5)&&!e.closest("button[disabled],[disabled],.is-disabled,input::placeholder")) out.lowContrast.push(nm(e)+" "+cr.toFixed(1)+":1 «"+t.slice(0,20)+"»"); }
    if(emo.test(t) && !e.closest(".ch-prev,.ch-bubble,.xc-text,.sp-bubble,.ch-reacts") && e.closest("button,a,[role=button],.tab,.chip,h1,h2,h3,label")) out.emoji.push(nm(e.closest("button,a,[role=button],.tab,.chip,h1,h2,h3,label"))+" «"+t.slice(0,16)+"»");
    if(s.textOverflow==="ellipsis"&&e.scrollWidth>e.clientWidth+1) out.truncated++;
  }
  Array.prototype.forEach.call(scope.querySelectorAll("svg"),function(e){ if(shown(e)&&e.closest("button,a,.tab")) out.svgIcons++; });
  Array.prototype.forEach.call(scope.querySelectorAll("button,[role=button]"),function(e){ if(shown(e)) out.buttons++; });
  Array.prototype.forEach.call(scope.querySelectorAll("h1,h2"),function(e){ if(shown(e)) out.headings++; });
  if(vw<700) Array.prototype.forEach.call(scope.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=color]),textarea,select"),function(e){ if(shown(e)&&parseFloat(getComputedStyle(e).fontSize)<16) out.inputsSmall.push(nm(e)+" "+getComputedStyle(e).fontSize); });
  return out;
})()`;
const audit = [];
const VIEWPORTS = [
  { id: "375", w: 375, h: 812, phone: true, name: "телефон 375" },
  { id: "390", w: 390, h: 844, phone: true, name: "телефон 390" },
  { id: "768", w: 768, h: 1024, phone: false, name: "планшет 768" },
  { id: "1280", w: 1280, h: 800, phone: false, name: "компьютер 1280" },
].filter((v) => !ONLY || v.id === ONLY);

// Экраны: что открыть и какой блок должен быть виден
// карго (файл 95): открыть приложение, перейти в раздел, «пикнуть» код как сканером
const cargo = async (tabName, scn = "cargo") => { await open("?scn=" + scn); await waitFor(visible("#view-cargo .cg-route"), "приложение карго"); if (tabName) await click('[data-cg-tab="' + tabName + '"]'); };
const cgScan = (code) => ev(`(function(){var i=document.getElementById("cg-code");i.value=${JSON.stringify(code)};document.getElementById("cg-form").requestSubmit();return true})()`);
// наклейка с посылки: иероглифы, код, имя, трек; o.turn — снята боком, o.tilt — чуть криво, с шумом, как на телефоне
const cgLabel = (sel, lines, o = {}) => ev(`(async function(){var k=document.createElement("canvas");k.width=1500;k.height=1100;var g=k.getContext("2d");g.fillStyle="#b98d59";g.fillRect(0,0,1500,1100);g.save();g.translate(750,550);g.rotate(${(o.tilt || 0) * Math.PI / 180});g.fillStyle="#f3f1ec";g.fillRect(-600,-420,1200,840);g.fillStyle="#1c1c1c";${JSON.stringify(lines)}.forEach(function(x,n){g.font=(n===1?"700 62px":"46px")+" Arial, sans-serif";g.fillText(x,-550,-320+n*110)});for(var b=0;b<90;b++)g.fillRect(-550+b*11,170,3+(b*7%5),130);g.restore();var d=g.getImageData(0,0,1500,1100),z=7;for(var i=0;i<d.data.length;i+=4){z=(z*16807)%2147483647;var q=z%36-18;d.data[i]+=q;d.data[i+1]+=q;d.data[i+2]+=q}g.putImageData(d,0,0);if(${!!o.turn}){var r=document.createElement("canvas");r.width=1100;r.height=1500;var h=r.getContext("2d");h.translate(550,750);h.rotate(Math.PI/2);h.drawImage(k,-750,-550);k=r}var bl=await new Promise(function(r){k.toBlob(r,"image/jpeg",.8)}),t=new DataTransfer(),f=document.querySelector(${JSON.stringify(sel)});t.items.add(new File([bl],"a.jpg",{type:"image/jpeg"}));f.files=t.files;f.dispatchEvent(new Event("change",{bubbles:true}));return true})()`);
// сканер-пистолет: печатает код по букве и жмёт Enter
const cgGun = (code, ms, enter) => ev(`(async function(){var s=${JSON.stringify(code)};function k(o){(document.activeElement||document.body).dispatchEvent(new KeyboardEvent("keydown",Object.assign({bubbles:true,cancelable:true},o)))}for(var i=0;i<s.length;i++){var h=s[i];k({key:h,code:/[A-Z]/.test(h)?"Key"+h:h==="-"?"Minus":"Digit"+h,shiftKey:/[A-Z]/.test(h)});await new Promise(function(r){setTimeout(r,${ms})})}if(${enter})k({key:"Enter",code:"Enter"});return true})()`);
const cgMode = (m) => click('[data-cg-mode="' + m + '"]');
const SCREENS = [
  { id: "home", name: "Главная (гость)", go: async () => { await open("?scn=loggedout#/"); }, see: "#view-home .lp-h1" },
  { id: "home-road", name: "Главная: посылку довели до Бишкека", go: async () => { await open("?scn=loggedout#/"); await waitFor("!!document.querySelector('.rd-tour.ready')", "дорога появилась");
      const phone = await ev("innerWidth<700"); await ev(`(function(){var r=document.querySelector(".rd-grip").getBoundingClientRect();window.scrollBy(0,r.top-innerHeight*.75);return true})()`); await sleep(120);
      const p = await ev(`(function(){var r=document.querySelector(".rd-grip").getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`), n = 12, to = phone ? 380 : await ev("innerWidth-20");
      for (let i = 0; i <= n + 1; i++) {   // настоящий палец или мышь, а не вызов функции
        const x = p[0] + (to - p[0]) * Math.min(n, i) / n, y = p[1];
        if (phone) await cdp("Input.dispatchTouchEvent", { type: i === 0 ? "touchStart" : i > n ? "touchEnd" : "touchMove", touchPoints: i > n ? [] : [{ x, y }] });
        else await cdp("Input.dispatchMouseEvent", { type: i === 0 ? "mousePressed" : i > n ? "mouseReleased" : "mouseMoved", x, y, button: "left", buttons: i > n ? 0 : 1, clickCount: 1 });
        await sleep(16);
      }
      await waitFor(`Number(document.querySelector(".rd-drag").getAttribute("aria-valuenow"))>=${phone ? 70 : 99}`, "посылка доехала");
      if (phone) await ev(`document.querySelector(".rd-drag").dispatchEvent(new KeyboardEvent("keydown",{key:"End",bubbles:true}))`);
      await waitFor(`!!document.querySelector("#lp-demo.here")`, "карточка: можно забирать"); }, see: ".rd-tour .rd-stop.now" },
  { id: "home-biz", name: "Главная → «Байерам и карго»", go: async () => { await click("#view-home .lp-biz-l"); await waitFor(visible("#view-biz .lp-h1"), "страница для работы"); }, see: "#view-biz .lp-who-in" },
  { id: "home-steps", name: "Главная: посылка доезжает до последнего шага, заголовок открыт", go: async () => { await open("?scn=loggedout#/"); await waitFor("!!document.querySelector('.lp-steps.has-ride')", "дорожка шагов"); await ev(`document.querySelector(".lp-steps").scrollIntoView({block:"start"})`); await waitFor(`document.querySelectorAll(".lp-steps > li.on").length===3`, "все три шага пройдены"); await waitFor(`!document.documentElement.classList.contains("arrive")&&getComputedStyle(document.querySelector(".lp-lane")).display==="none"`, "грузовик уехал"); }, see: ".lp-steps li.on" },
  { id: "home-try", name: "Главная: пробная посылка без регистрации", go: async () => { await open("?scn=loggedout#/"); await click("#view-home [data-try=open]"); await waitFor(visible("#modal-try.open .ty-label"), "обучение"); await sleep(400); }, see: "#modal-try .ty-label" },
  { id: "home-find", name: "Главная: код карго сразу открывает карго", go: async () => { await open("?scn=loggedout#/"); await ev('(function(){document.getElementById("lp-track-input").value="OSH724";document.getElementById("lp-track-form").requestSubmit()})()'); await waitFor(visible("#cp-join"), "запись в карго"); }, see: "#cp-join" },
  { id: "join-client", name: "Регистрация клиента: короткая форма", go: async () => { await open("?scn=loggedout#/join"); await waitFor(visible("#join-other a"), "форма"); await waitFor(visible("#join-form [data-google]"), "кнопка Google сразу"); }, see: "#join-form.is-client-join" },
  { id: "join-client-go", name: "Клиент зарегистрировался → свой кабинет", go: async () => { await ev('(function(){var v={name:"Айгуль",phone:"+996555000111",email:"a@example.test",password:"stand-pass-1"};for(var k in v)document.getElementById("join-"+k).value=v[k];document.getElementById("join-form").requestSubmit()})()'); await waitFor(visible(".my-acc"), "кабинет клиента"); }, see: ".my-where" },
  { id: "join-have", name: "Почта занята: кабинет уже есть, а не «ждите письмо»", go: async () => { await open("?scn=loggedout&n=join-have#/join"); await waitFor(visible("#join-other a"), "форма"); await ev('(function(){var v={name:"Айгуль",phone:"+996555000111",email:"old@example.test",password:"stand-pass-1"};for(var k in v)document.getElementById("join-"+k).value=v[k];document.getElementById("join-form").requestSubmit()})()'); await waitFor(visible("#join-have"), "кабинет уже есть"); }, see: "#jh-reset" },
  { id: "join-mail", name: "Проверьте почту: код, ещё раз, другая почта", go: async () => { await open("?scn=loggedout&n=join-mail#/join"); await waitFor(visible("#join-other a"), "форма"); await ev('(function(){var v={name:"Айгуль",phone:"+996555000111",email:"new@gmail.com",password:"stand-pass-1"};for(var k in v)document.getElementById("join-"+k).value=v[k];document.getElementById("join-form").requestSubmit()})()'); await waitFor(visible("#join-done"), "проверьте почту"); await waitFor(`document.querySelector("#jd-again").disabled&&/\\d/.test(document.querySelector("#jd-again").textContent)`, "отсчёт"); await waitFor(visible("#jd-open"), "кнопка почты"); }, see: "#jd-code" },
  { id: "join-code", name: "Неверный код — понятная ошибка, верный — кабинет", go: async () => { const put = (v) => ev(`(function(){var i=document.getElementById("jd-code");i.value="${v}";i.dispatchEvent(new Event("input",{bubbles:true}))})()`); await put("00000000"); await waitFor(visible("#jd-error"), "ошибка кода"); await put("12345678"); await waitFor(visible(".my-acc"), "кабинет клиента"); }, see: ".my-where" },
  { id: "client-code", name: "Новый клиент: выбрать карго", go: async () => { await open("?scn=clientnew"); await waitFor(visible(".my-pick-r"), "список карго"); await ev('(function(){var i=document.getElementById("my-pick-q");i.value="ош";i.dispatchEvent(new Event("input",{bubbles:true}))})()'); await waitFor('document.querySelectorAll(".my-pick-r").length===2', "поиск по городу и названию"); }, see: ".my-pick" },
  { id: "client-code-land", name: "Новый клиент: страна и её города", go: async () => { await ev('(function(){var i=document.getElementById("my-pick-q");i.value="";i.dispatchEvent(new Event("input",{bubbles:true}))})()'); await click('[data-my="land"][data-id="KZ"]'); await waitFor('document.querySelectorAll(".my-pick-r").length===2', "города Казахстана"); const x = await ev('document.querySelector(".my-pick-l").innerText'); if (!/Алматы/.test(x) || !/Астана/.test(x)) throw new Error(x); await ev('window.confirm=function(){return true}'); await click('[data-my="land"][data-id="KG"]'); await waitFor(visible('.my-pick-r[data-id="OSH724|pt1"]'), "пункты Кыргызстана"); }, see: ".my-lands" },
  { id: "client-code-join", name: "Новый клиент: записаться в карго", go: async () => { await click('.my-pick-r[data-id="OSH724|pt1"]'); await waitFor(visible("#my-join"), "карточка карго"); await ev('document.getElementById("my-join-p").value="+996555000999"'); await click("#my-join button"); await waitFor('/уже записан/.test(document.body.innerText)', "телефон занят"); }, see: "#my-join" },
  { id: "client-code-go", name: "Новый клиент: код и адрес склада с именем", go: async () => { await ev('document.getElementById("my-join-p").value="+996555000111"'); await click("#my-join button"); await waitFor(visible(".cn-a"), "страница карго"); const x = await ev('document.querySelector(".cn-a").innerText'); if (!/OSH-101 AIBEK TOKTOSUNOV/.test(x) || !/88号 OSH-101 AIBEK/.test(x) || !/138 0000 1234/.test(x)) throw new Error("адрес: " + x); await ev('document.querySelector(".cn-card").scrollIntoView({block:"center"})'); }, see: ".cn-card" },
  { id: "client-guide", name: "Клиент: как вставить адрес", go: async () => { await ev('(function(){var d=document.getElementById("gd");d.open=true;return true})()'); await click('[data-gd="pdd"]'); await waitFor('/个人中心/.test(document.getElementById("gd").innerText)', "Pinduoduo"); const x = await ev('document.querySelector(".gd-form").innerText'); if (!/OSH-101 AIBEK/.test(x) || !/广东省 广州市 白云区/.test(x)) throw new Error("форма: " + x); await ev('document.getElementById("gd").scrollIntoView({block:"start"})'); }, see: ".gd-form" },
  { id: "client-guide-form", name: "Клиент: форма адреса с его данными", go: async () => { await ev('document.querySelector(".gd-form").scrollIntoView({block:"center"})'); }, see: ".gd-form" },
  { id: "client-guide-ok", name: "Клиент: скриншот адреса — код на месте", go: async () => { await cgLabel("#gd-file", ["收货人 OSH-101 AIBEK", "手机号 13800001234", "详细地址 88号 OSH-101 AIBEK"], {}); await waitFor(visible("#gd-res .cs-st.ok"), "код найден", 60000); await ev('document.querySelector(".gd-check").scrollIntoView({block:"center"})'); }, see: "#gd-res .ok" },
  { id: "client-guide-other", name: "Клиент: на скриншоте чужой код", go: async () => { await cgLabel("#gd-file", ["收货人 JAL-777 AIBEK", "手机号 13800001234", "详细地址 88号 JAL-777"], {}); await waitFor('/не вижу/.test(document.getElementById("gd-res").innerText)', "чужой код", 60000); }, see: "#gd-res .warn" },
  { id: "client-many", name: "Клиент: вставил сразу несколько номеров", go: async () => { await ev('document.getElementById("cp-track").value="订单编号: 3315522887766554433 YT7599990000111, SF1599990000222 тел 13800001234 и 75999900003334"'); await ev('document.getElementById("cp-add").requestSubmit()'); await waitFor('/75999900003334/.test(document.getElementById("cargopub-content").innerText)', "посылки добавлены"); const x = await ev('document.getElementById("cargopub-content").innerText'); if (!/YT7599990000111/.test(x) || !/SF1599990000222/.test(x) || /3315522887766554433/.test(x)) throw new Error("номера"); await ev('document.getElementById("cp-add").scrollIntoView({block:"start"})'); }, see: "#cp-add" },
  { id: "client-3d", name: "3D: коробка клиента открывается", go: async () => { await open("?gl3=1&scn=client&k=" + "c".repeat(32)); await waitFor(visible("#cp-3d canvas"), "3D-коробка"); await ev('document.querySelector(".w3-box").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}))'); await waitFor('document.querySelector(".w3-box").getAttribute("aria-expanded")==="true"', "открылась"); const e = await ev('(function(){var v=ULA.scene3d.get().parcel.view;for(var i=0;i<12;i++)v.draw();return v.gl.getError()})()'); if (e) throw new Error("WebGL: " + e); await sleep(1200); }, see: ".w3-box canvas" },
  { id: "client-3d-road", name: "3D: остров с дорогой, камера летит к городу", go: async () => { await ev('document.getElementById("cp-road").scrollIntoView({block:"center"})'); await waitFor(visible("#cp-road canvas"), "3D-остров"); const n = await ev('document.querySelectorAll("#cp-road .rd-stop").length'); if (n !== 4) throw new Error("подписей: " + n); await ev('(function(){var b=document.querySelectorAll("#cp-road .rd-stop");b[3].click();return true})()'); await waitFor(visible("#cp-road .rd-back"), "кнопка «Весь путь»"); const e = await ev('ULA.scene3d.get().road.view.gl.getError()'); if (e) throw new Error("WebGL: " + e); await sleep(1500); }, see: "#cp-road canvas" },
  { id: "client-3d-none", name: "Без 3D на устройстве — прежняя картинка", go: async () => { await ev('ULA.gl3.ok=function(){return false};var e=document.getElementById("cp-road");ULA.road.parcels(e,{n:[1,0,1,1,2],trucks:[.5],names:["а",null,"б","в","г"],label:"путь"})'); await waitFor('[].some.call(document.querySelectorAll("#cp-road .rd-map"),function(i){return i.complete&&i.naturalWidth>0&&i.getBoundingClientRect().width>0})', "картинка дороги (дневная или ночная)"); }, see: "#cp-road .rd-cam" },
  { id: "client-home", name: "Клиент вошёл: его посылки", go: async () => { await open("?scn=client"); await waitFor(visible(".my-acc"), "кабинет клиента"); await waitFor(visible(".my-pass"), "посылка"); }, see: ".my-rate" },
  { id: "client-out", name: "Клиент вышел: посылок на устройстве нет", go: async () => {
      // Сайт после выхода сам перезагружается: ждём этого, иначе наш переход столкнётся с его перезагрузкой и Chrome не ответит.
      // Список проверяем в момент ухода со страницы: на стенде «клиент» после перезагрузки снова вошёл бы.
      await ev(`(function(){window.__beforeOut=true;sessionStorage.removeItem("__out");addEventListener("pagehide",function(){sessionStorage.setItem("__out",localStorage.getItem("ula_client_acc")===null&&!JSON.parse(localStorage.getItem("ula_my")||"[]").length?"clean":"dirty")});return true})()`);
      await click('[data-my="out"]');
      await waitFor("!window.__beforeOut&&document.readyState==='complete'&&!document.getElementById('boot')", "сайт перезагрузился после выхода", 15000);
      if (await ev('sessionStorage.getItem("__out")') !== "clean") throw new Error("после выхода посылки остались на устройстве");
      await open("?scn=loggedout#/login"); }, see: "#view-login" },
  { id: "admin-clients", name: "Админ: обычные клиенты отдельно", go: async () => { await open("?scn=admin"); await tab("buyers"); await waitFor(visible("#adm-clients summary"), "блок клиентов"); await click("#adm-clients summary"); }, see: "#adm-clients li" },
  { id: "admin-cargos", name: "Админ: раздел «Карго»", go: async () => { await open("?scn=admin&n=ak"); await tab("cargos"); await waitFor(visible("#ak-rows .ak-row"), "список карго"); }, see: "#ak-body .ak-road" },
  { id: "admin-cargos-3d", name: "3D: остров со всеми карго", go: async () => { await open("?gl3=1&scn=admin&n=ak4"); await tab("cargos"); await waitFor(visible("#ak-3d canvas"), "3D-остров"); const e = await ev('(function(){var v=ULA.scene3d.get().road.view;for(var i=0;i<12;i++)v.draw();return v.gl.getError()})()'); if (e) throw new Error("WebGL: " + e); await sleep(900); }, see: "#ak-3d canvas" },
  { id: "admin-cargo-card", name: "Админ: карточка карго", go: async () => { await click('[data-ak-open="kg1"]'); await waitFor(visible("#modal-akargo.open .ak-weeks"), "карточка карго"); }, see: "#modal-akargo.open .ak-todo" },
  { id: "admin-cargo-main", name: "Админ: главный склад", go: async () => { await open("?scn=admin&n=ak3"); await tab("cargos"); await waitFor(visible('[data-ak-open="kg2"]'), "склад"); await click('[data-ak-open="kg2"]'); await waitFor(visible('[data-ak="main"]'), "кнопка"); await ev('window.confirm=function(){return true}'); await click('[data-ak="main"]'); await waitFor('/Это главный склад/.test(document.getElementById("ak-card").innerText)', "отмечен"); await ev('document.querySelector("[data-ak=main]").scrollIntoView({block:"center"})'); }, see: '[data-ak="main"]' },
  { id: "admin-cargo-new", name: "Админ: карго, который не начал", go: async () => { await open("?scn=admin&n=ak2"); await tab("cargos"); await waitFor(visible('[data-ak-f="start"]'), "фильтр «Не начал»"); await click('[data-ak-f="start"]'); await waitFor('document.querySelectorAll("#ak-rows .ak-row").length === 1', "остался один карго"); await click('[data-ak-open="kg4"]'); await waitFor(visible("#modal-akargo.open .ak-weeks"), "карточка карго"); }, see: "#modal-akargo.open .ak-todo" },
  { id: "home-rate", name: "Главная: курс юаня", go: async () => { await open("?scn=loggedout#/"); }, see: "#lp-rate .lp-rate-big b" },
  { id: "home-nofx", name: "Главная без курса", go: async () => { await open("?scn=nofx#/"); }, see: "#view-home .lp-h1" },
  { id: "home-guestfx", name: "Главная: обмен без регистрации", go: async () => { await open("?scn=guestfx#/"); }, see: "#lp-rate .lp-rate-big b" },
  { id: "fx-guest-form", name: "Обмен гостя: с суммой — сразу шаг 2 (QR для получения)", go: async () => { await open("?fx=" + "e".repeat(32) + "&cny=12000"); }, see: ".fx-rv-form" },
  { id: "fx-status-new", name: "Заявка отправлена: статус и чат", go: async () => { await open("?xr=11111111-2222-4333-8444-555555555555&new=1"); }, see: ".xc-hello .xc-quick" },
  { id: "fx-buyer-chat", name: "Обменник: заявки с новыми сообщениями", go: async () => { await open("?scn=fxchat"); await tab("exchange"); await waitFor(visible(".xc-btn .xc-badge"), "кнопка «Чат» с числом новых"); }, see: ".xc-btn .xc-badge" },
  { id: "fx-status-chat", name: "Чат по заявке: переписка с обменником", go: async () => { await open("?xr=11111111-2222-4333-8444-555555555556"); }, see: ".xc-row.theirs .xc-text" },
  { id: "guest-home", name: "Гостевой кабинет: плашка «N из 5»", go: async () => { await open("?scn=anon"); await waitFor(visible("#guest-strip [data-guest-save]"), "плашка гостя"); }, see: "#guest-strip" },
  { id: "guest-save", name: "Гостевой кабинет: окно «Сохраните кабинет»", go: async () => { await click("#guest-strip [data-guest-save]"); await waitFor(visible("#modal-guest.open #guest-email"), "окно сохранения"); }, see: "#modal-guest.open #guest-go", after: closeModals },
  { id: "login", name: "Вход", go: async () => { await open("?scn=loggedout#/login"); }, see: "#view-login" },
  { id: "guest-start", name: "Байерам: «Попробовать без регистрации» → кабинет гостя", go: async () => { await open("?scn=loggedout&g=1#/business"); await click("#view-biz [data-guest-start]"); await waitFor(visible("#guest-strip"), "кабинет гостя открылся"); }, see: "#guest-strip" },
  { id: "today", name: "Сегодня", go: async () => { await open("?scn=veteran"); await tab("home"); }, see: "#tab-home" },
  { id: "orders", name: "Список заказов", go: async () => { await tab("orders"); await waitFor(visible("#orders [data-id]"), "карточки заказов"); }, see: "#orders [data-id]" },
  { id: "road", name: "Живая дорога: камера у склада", go: async () => { await open("?scn=veteran"); await tab("home"); await waitFor(visible("#home-route .rd-stop"), "дорога"); await click('#home-route [data-rd-stop="2"]'); await waitFor(visible("#home-route [data-rd-order]"), "посылки на полке"); await new Promise((r) => setTimeout(r, 1300)); }, see: "#home-route" },
  { id: "road-order", name: "Живая дорога: из полки в заказ", go: async () => { await click("#home-route [data-rd-order]"); await waitFor(visible("#modal-detail.open .rd-journey.on"), "путь посылки в заказе"); await waitFor(visible("#modal-detail.open .dt-next"), "главное действие"); }, see: "#modal-detail", after: async () => { await closeModals(); await tab("orders"); } },
  { id: "road-3d-menu", name: "3D под шторкой «Все разделы»", phoneOnly: true, go: async () => { await open("?gl3=1&scn=veteran"); await tab("home"); await waitFor(visible("#home-route canvas"), "3D-остров"); await waitFor(visible("#home-route .rd-stop"), "подписи"); await click("#bn-more"); await waitFor(visible("#section-menu"), "шторка"); await waitFor("document.getAnimations().filter(function(x){return x.playState==='running'&&isFinite(x.effect&&x.effect.getComputedTiming().endTime)}).length===0", "анимации закончились", 6000).catch(() => {}); }, see: "#section-menu #sheet-close", after: () => click("#sheet-close") },
  { id: "road-3d-jarvis", name: "3D под помощником ULA", go: async () => { await open("?gl3=1&scn=veteran"); await tab("home"); await waitFor(visible("#home-route .rd-stop"), "подписи 3D"); await click("#jv-btn"); await waitFor(visible("#modal-jarvis.open #jv-chips .jv-chip"), "окно помощника"); await waitFor("document.getAnimations().filter(function(x){return x.playState==='running'&&isFinite(x.effect&&x.effect.getComputedTiming().endTime)}).length===0", "анимации закончились", 6000).catch(() => {}); }, see: "#modal-jarvis", after: closeModals },
  { id: "road-3d", name: "3D: остров байера открывает полку заказов", go: async () => { await open("?gl3=1&scn=veteran"); await tab("home"); await waitFor(visible("#home-route canvas"), "3D-остров"); await ev('(function(){document.querySelectorAll("#home-route .rd-stop")[2].click();return true})()'); await waitFor(visible("#home-route [data-rd-order]"), "посылки на полке"); const e = await ev('(function(){var v=ULA.scene3d.get().road.view;for(var i=0;i<12;i++)v.draw();return v.gl.getError()})()'); if (e) throw new Error("WebGL: " + e); await sleep(900); }, see: "#home-route .rd-shelf" },
  { id: "order-card", name: "Карточка заказа", go: async () => { await click('#orders [data-id] [data-act="open"]'); await waitFor(visible("#modal-detail.open #detail-body .detail"), "карточка заказа"); }, see: "#modal-detail.open .detail", after: closeModals },
  { id: "order-new", name: "Новый заказ", go: async () => { await click("#new-order"); await waitFor(visible("#modal-order.open #order-form"), "форма заказа"); }, see: "#modal-order.open #f-client_name", after: closeModals },
  { id: "clients", name: "Клиенты", go: async () => {
      await tab("clients");
      await waitFor("!document.querySelector('#clients-loading:not(.hidden)')", "клиенты загрузились");
      // на стенде клиенты без адреса: показываем и их («Показать клиентов без адреса»)
      if (!(await ev(visible("#clients .client-row"))) && (await ev(visible("#clients-nocard-btn")))) await click("#clients-nocard-btn");
      await waitFor(visible("#clients .client-row"), "список клиентов");
    }, see: "#clients .client-row" },
  { id: "client-card", name: "Карточка клиента", go: async () => { await click("#clients [data-client-card]"); await waitFor(visible("#modal-clientcard.open .cc-head"), "карточка клиента"); }, see: "#modal-clientcard.open .cc-head", after: closeModals },
  { id: "debts", name: "Долги", go: async () => { await tab("orders"); await waitFor(`(function(){var n=document.getElementById("bottom-nav");if(getComputedStyle(n).display==="none")return true;var a=n.querySelector(".active");return n.classList.contains("glide")&&n.style.getPropertyValue("--gx")===a.offsetLeft+"px"})()`, "подложка меню под выбранным разделом"); await tab("debts"); await waitFor(`(function(){var p=document.querySelector(".bn-plus-c"),n=document.getElementById("bottom-nav");if(!p||!p.offsetParent&&getComputedStyle(n).display==="none")return true;return p.getBoundingClientRect().top>=n.getBoundingClientRect().top})()`, "«+» внутри нижнего меню, не поверх кнопок"); }, see: "#tab-debts" },
  { id: "import", name: "Импорт", go: async () => { await click("#import-btn"); await waitFor(visible("#modal-import.open #im-file"), "окно импорта"); }, see: "#modal-import.open #im-pick", after: closeModals },
  { id: "settings", name: "Настройки", go: async () => { await click("#settings-btn"); await waitFor(visible("#modal-settings.open"), "настройки"); }, see: "#modal-settings.open .modal-body", after: closeModals },
  { id: "more", name: "«Ещё»", phoneOnly: true, go: async () => { await click("#bn-more"); await waitFor(visible("#section-menu"), "шторка «Все разделы»"); }, see: "#section-menu #sheet-close",
    after: async () => { await click("#sheet-close"); await waitFor("!(" + visible("#section-menu") + ")", "шторка закрылась"); } },
  { id: "contacts", name: "Контакты WeChat: фильтры «Кто это» и «Чем занимается»", go: async () => { await open("?scn=contacts"); await tab("suppliers"); await waitFor(visible("#ct-kinds .chip"), "фильтр по типу"); await waitFor(visible("#suppliers .ct-copy"), "кнопка «Скопировать WeChat»"); }, see: "#suppliers .ct-row" },
  { id: "contacts-add", name: "Контакты WeChat: быстрое добавление", go: async () => { await open("?scn=contacts"); await tab("suppliers"); await click("#supplier-add"); await waitFor(visible("#modal-supplier.open #sp-kind .chip"), "форма контакта с типами"); await waitFor(visible("#modal-supplier.open #sp-photos .ct-ph-add"), "кнопка «+ Фото»"); }, see: "#modal-supplier.open #sp-wechat", after: closeModals },
  { id: "chats", name: "Чаты: список", go: async () => { await open("?scn=chats"); await tab("chats"); await waitFor(visible("#ch-list .ch-item"), "список чатов"); }, see: "#ch-list .ch-item" },
  { id: "chat-open", name: "Чаты: переписка с клиентом", go: async () => { await click('#ch-list [data-open="c-cl"]'); await waitFor(visible("#ch-log .ch-product"), "заявка «Найти товар»"); }, see: "#ch-log .ch-msg",
    after: async () => { await ev(`(function(){var b=document.querySelector('[data-ch="back"]');if(b&&b.offsetParent)b.click();return true})()`); } },
  { id: "chat-early", name: "Чаты: нажали до ответа базы — открылись чаты", go: async () => { await open("?scn=chats&n=early"); await waitFor("document.body.classList.contains('ch-on')", "меню"); await ev(`(function(){var c=ULA.chat;c.start(ULA.core.state.ws);document.querySelector('.tab[data-tab="chats"]').click();return true})()`); if (!(await ev(visible("#tab-chats")))) throw new Error("вместо чатов открылся другой раздел"); await waitFor(visible("#ch-list .ch-item"), "список чатов"); }, see: "#ch-list .ch-item" },
  { id: "chat-fast", name: "Чаты: сообщения подряд, обрыв связи, повтор, черновик", go: async () => {
    await open("?scn=chats"); await tab("chats"); await waitFor(visible('#ch-list [data-open="c-cl"]'), "список чатов");
    await click('#ch-list [data-open="c-cl"]'); await waitFor(visible("#ch-log .ch-msg"), "переписка");
    const r = await ev(`(async function(){
      var w=function(ms){return new Promise(function(r){setTimeout(r,ms)})}, q=function(s){return document.querySelector(s)}, all=function(s){return document.querySelectorAll(s)};
      var type=function(v){var i=q("#ch-input");i.value=v;i.dispatchEvent(new Event("input",{bubbles:true}));};
      var n=all("#ch-log .ch-msg.me").length;
      ["a1","a2","a3"].forEach(function(v){type(v);q('[data-ch="send"]').click();});
      if(all("#ch-log .ch-msg.me").length!==n+3) return "сообщения видны не сразу";
      for(var k=0;k<40&&q("#ch-log .ch-ticks.wait");k++) await w(100);
      if(q("#ch-log .ch-ticks.wait")||all("#ch-log .ch-msg.me").length!==n+3) return "после отправки лишние или зависшие сообщения";
      var rf=window.fetch; window.fetch=function(u,o){return /chat_send/.test(String(u)+String((o&&o.body)||""))?Promise.reject(new TypeError("Failed to fetch")):rf.apply(this,arguments)};
      type("a4");q('[data-ch="send"]').click(); await w(300);
      window.fetch=rf;
      if(!q("#ch-log .ch-msg.failed [data-ch-retry]")) return "неотправленное сообщение пропало";
      q("[data-ch-retry]").click();
      for(k=0;k<40&&(q("#ch-log .ch-ticks.wait")||q("#ch-log .ch-msg.failed"));k++) await w(100);
      if(all("#ch-log .ch-msg.me").length!==n+4) return "повтор отправил сообщение не один раз";
      type("draft"); q('#ch-list [data-open="c-gr"], #ch-list [data-open]:not([data-open="c-cl"])').click(); await w(200);
      if(!q('#ch-list [data-open="c-cl"] .ch-draft')) return "черновик не показан в списке";
      if(q("#ch-input").value==="draft") return "черновик попал в чужой чат";
      return "";
    })()`);
    if (r) throw new Error(r);
  }, see: "#ch-list .ch-draft, #ch-log .ch-msg", after: async () => { await ev(`(function(){var b=document.querySelector('[data-ch="back"]');if(b&&b.offsetParent)b.click();return true})()`); } },
  { id: "chat-new", name: "Чаты: новая группа", go: async () => { await click('[data-ch="new"]'); await waitFor(visible('#modal-chat.open [data-newtab="group"]'), "окно нового чата"); await click('#modal-chat [data-newtab="group"]'); await waitFor(visible("#ch-g-title"), "название группы"); }, see: "#modal-chat.open .ch-dept", after: closeModals },
  { id: "cab-chat", name: "Чат клиента на его странице", go: async () => { await open("?scn=cab&c=" + "1".repeat(32)); await waitFor(visible("#cc-btn"), "кнопка «Написать»"); await click("#cc-btn"); await waitFor(visible("#cc-log .ch-msg"), "переписка"); }, see: "#cc-panel .ch-compose",
    after: async () => { await ev(`(function(){var b=document.querySelector('#cc-panel [data-cc="close"]');if(b)b.click();return true})()`); } },
  { id: "wa-open", name: "WhatsApp: переписка", go: async () => { await open("?scn=wa"); await tab("inbox"); await waitFor(visible("[data-wa-thread]"), "список диалогов"); await click('[data-wa-thread="wt1"]'); await waitFor(visible("#wa-log .wa-message"), "сообщения"); }, see: "#wa-composer",
    after: async () => { await ev(`(function(){var b=document.querySelector("#wa-back");if(b&&b.offsetParent)b.click();return true})()`); } },
  { id: "track", name: "Путь доставки (байер)", go: async () => { await open("?scn=track"); await tab("orders"); await waitFor(visible("#orders [data-id]"), "заказы"); await click('#orders [data-id] [data-act="open"]'); await waitFor(visible("#modal-detail.open .detail"), "карточка заказа"); }, see: "#modal-detail.open .detail", after: closeModals },
  // раздел «Команда» (файлы 67–68): владелец — задачи, карточка задачи, сотрудники, роли; сотрудник — свои задачи
  { id: "cargo-new", name: "Карго: первый вход, шаги", go: async () => { await cargo("", "cargonew"); }, see: ".cg-steps" },
  { id: "cargo-scan", name: "Карго: сканер «Прибыло», этикетка с ячейкой", go: async () => { await cargo(); await cgMode("arrive"); await cgScan("YT7512345678998"); await waitFor(visible(".cg-label .cg-cell b"), "номер ячейки"); await waitFor(`innerWidth>767||document.querySelector(".cg-top").offsetHeight<=66`, "шапка карго в одну строку на телефоне"); }, see: ".cg-label .cg-cell b" },
  { id: "cargo-ula", name: "Карго: чат с поддержкой ULA", go: async () => { await cargo("", "cargo"); await click('[data-cg="ula"]'); await waitFor(visible("#modal-support.open"), "чат с ULA"); await click("#modal-support [data-close]"); await cargo(); }, see: "#cg-code" },
  { id: "cargo-unknown", name: "Карго: посылка без хозяина", go: async () => { await cgScan("SF1390001234567"); await waitFor(visible(".is-warn .cg-label [data-cg=owner]"), "кнопка «Указать клиента»"); }, see: ".is-warn .cg-label" },
  { id: "cargo-owner", name: "Карго: выбор клиента", go: async () => { await click(".cg-label [data-cg=owner]"); await waitFor(visible("#cg-pick-list .cg-item"), "список клиентов"); }, see: "#cg-pick-list .cg-item" },
  { id: "cargo-issue", name: "Карго: выдача клиенту", go: async () => { await cargo(); await cgMode("issue"); await cgScan("OSH-103"); await waitFor(visible(".cg-issue .cg-give"), "кнопка «Выдать»"); }, see: ".cg-issue .cg-give" },
  { id: "cargo-given", name: "Карго: выдано", go: async () => { await click(".cg-give"); await waitFor(visible(".cg-label .cg-cell-ic"), "этикетка «Выдано»"); }, see: ".cg-label .cg-cell-ic" },
  { id: "cargo-find", name: "Карго: найти на выдаче по имени", go: async () => { await cargo(); await cgMode("issue"); await ev('(function(){var i=document.getElementById("cg-code");i.value="гул";i.dispatchEvent(new Event("input",{bubbles:true}));return true})()'); await waitFor(visible("#cg-found button"), "подсказки с ячейкой"); }, see: "#cg-found button b" },
  { id: "cargo-pick", name: "Карго: карта стеллажа и «снял с полки»", go: async () => { await click("#cg-found button"); await waitFor(visible(".cg-map i.need"), "ячейка горит"); await click(".cg-pick-c"); await waitFor(visible(".cg-pick label.got"), "отмечено"); }, see: ".cg-map" },
  { id: "cargo-place", name: "Карго: не влезает в ячейку", go: async () => { await cargo(); await cgMode("arrive"); await cgScan("YT7512345678998"); await waitFor(visible(".cg-label [data-cg=place]"), "кнопка места"); await click(".cg-label [data-cg=place]"); await waitFor(visible(".cg-places .btn"), "места"); await click(".cg-places .btn"); await waitFor(visible(".cg-cell b.many"), "место на этикетке"); }, see: ".cg-cell b.many" },
  { id: "cargo-sticker", name: "Карго: хозяин по фото наклейки (код и имя)", go: async () => { await open("?scn=cargo&n=st"); await cgMode("arrive"); await cgScan("SF1390001234567"); await waitFor(visible(".cg-label [data-cg-stick]"), "кнопка «Фото наклейки»"); await cgLabel(".cg-label [data-cg-stick]", ["收货人", "OSH-101 AIBEK TOKTOSUNOV", "广东省广州市白云区石井街道 88号", "SF1390001234567"], { tilt: 2 }); await waitFor('/OSH-101/.test((document.querySelector(".cg-label .cg-sub")||{}).textContent||"")', "хозяин нашёлся сам", 40000); }, see: ".cg-label .cg-who" },
  { id: "cargo-sticker-maybe", name: "Карго: на наклейке только код, снято боком — спросить", go: async () => { await cgScan("SF1390001234999"); await waitFor(visible(".is-warn .cg-label [data-cg-stick]"), "кнопка"); await cgLabel(".cg-label [data-cg-stick]", ["收货人", "OSH-103", "广州市白云区 88号"], { turn: true }); await waitFor(visible('#modal-cargo.open [data-cg="owner-pick"]'), "предложен клиент", 40000); }, see: '#modal-cargo.open [data-cg="owner-pick"]' },
  { id: "cargo-sticker-none", name: "Карго: кода на фото нет", go: async () => { await cgLabel("#modal-cargo [data-cg-stick]", ["广州市白云区", "HELLO"]); await waitFor(visible("#modal-cargo.open .cg-read.off"), "подсказка", 40000); }, see: "#modal-cargo .cg-read.off" },
  { id: "cargo-scanner", name: "Карго: подключить сканер, провод", go: async () => { await open("?scn=cargo&n=scn"); await ev('localStorage.removeItem("cg_hw");localStorage.removeItem("cg_gap")'); await cgMode("cn"); await click('.cg-idle [data-cg="scanner"]'); await click('[data-cg="scanner-kind"][data-id="usb"]'); await waitFor(visible(".cs-code svg"), "коды для проверки"); }, see: ".cs-art" },
  { id: "cargo-scanner-noenter", name: "Карго: сканер не нажимает Enter — подсказка", go: async () => { await cgGun("YT7512345678998", 8, false); await waitFor(visible(".cs-st.warn"), "подсказка про Enter"); await ev('document.getElementById("cs-live").scrollIntoView()'); }, see: ".cs-st.warn" },
  { id: "cargo-scanner-slow", name: "Карго: медленный сканер — подстроились", go: async () => { await cgGun("ULA-TEST-1", 180, true); await waitFor('localStorage.getItem("cg_gap")==="500"', "запомнили"); await cgGun("ULA-TEST-1", 180, true); await waitFor(visible(".cs-st.ok"), "со второго раза принят"); if (!(await ev(visible("#modal-cargo.open .cs-code.ok")))) throw new Error("окно закрылось или нет отметки"); await ev('localStorage.removeItem("cg_gap");document.getElementById("cs-live").scrollIntoView()'); }, see: ".cs-st.ok" },
  { id: "cargo-scanner-bt", name: "Карго: подключить сканер, Bluetooth", go: async () => { await click('[data-cg="scanner-kind"][data-id="bt"]'); await ev('document.getElementById("cg-sheet-body").scrollTop=0'); }, see: ".cs-art .wv" },
  { id: "cargo-scanner-cam", name: "Карго: сканировать камерой", go: async () => { await click('[data-cg="scanner-kind"][data-id="cam"]'); await waitFor(visible('[data-cg="scanner-cam"]'), "кнопка камеры"); }, see: '[data-cg="scanner-cam"]' },
  { id: "cargo-scale", name: "Карго: вес с весов", go: async () => { await open("?scn=cargo&n=sc"); await cgMode("arrive"); await cgScan("SF1390007770001"); await waitFor(visible(".cg-label #cg-weight"), "поле веса"); await ev('(async function(){for(var i=0;i<6;i++){ULA.scale.feed(2.45);await new Promise(function(r){setTimeout(r,130)})}return true})()'); await waitFor('document.getElementById("cg-weight").value==="2.45"', "вес вписан сам"); await cgScan("SF1390007770002"); await waitFor('/7770002/.test(document.querySelector(".cg-label .cg-code-bar").textContent)', "вторая посылка"); await sleep(300); if (await ev('document.getElementById("cg-weight").value')) throw new Error("вес первой коробки записался во вторую"); }, see: ".cg-scale" },
  { id: "cargo-pay", name: "Карго: проверить оплаты клиентов", go: async () => { await open("?scn=cargo&n=py"); await waitFor(visible("#cg-pays .cdl-ban"), "строка оплаты"); await click("#cg-pays .cdl-ban"); await waitFor(visible(".cpy-row"), "заявки"); }, see: ".cpy-row" },
  { id: "cargo-pay-yes", name: "Карго: деньги пришли", go: async () => { await click('.cpy-row:last-child [data-cg="pay-yes"]'); await waitFor('document.querySelectorAll(".cpy-row").length===1', "одна осталась"); }, see: ".cpy-row" },
  { id: "cargo-pay-page", name: "Клиент карго: оплатить по QR", go: async () => { await open("?scn=cargo&n=py2&k=" + "c".repeat(32)); await waitFor(visible(".cp-pay-n"), "сумма"); await click('[data-cp="pay-done"]'); await waitFor(visible("#cp-pay-f"), "форма"); }, see: "#cp-pay-f" },
  { id: "cargo-pay-sent", name: "Клиент карго: оплата на проверке", go: async () => { await ev('document.getElementById("cp-pay-w").value="Айбек Т."'); await click("#cp-pay-f [type=submit]"); await waitFor(visible(".cp-pay.wait"), "ждём проверки"); await ev('document.querySelector(".cp-pay").scrollIntoView({block:"center"})'); }, see: ".cp-pay.wait" },
  { id: "hub", name: "Склад в Китае: города к отправке", go: async () => { await open("?scn=cargohub"); await waitFor(visible("#hb-side .hb-out li"), "города"); }, see: ".hb-ask" },
  { id: "hub-city", name: "Склад: «пик» → город", go: async () => { await cgScan("YT900000099"); await waitFor(visible("#hb-code"), "поле кода"); await ev('(function(){document.getElementById("hb-code").value="JAL-101";document.getElementById("hb-own").requestSubmit();return true})()'); await waitFor(visible(".is-ok .hb-city b"), "город"); }, see: ".hb-city b" },
  { id: "hub-choose", name: "Склад: номер есть в двух городах", go: async () => { await cgScan("YT900000098"); await waitFor(visible(".hb-q #hb-code, #hb-code"), "поле кода"); await ev('(function(){document.getElementById("hb-code").value="101";document.getElementById("hb-own").requestSubmit();return true})()'); await waitFor(visible(".hb-choose button"), "выбор города"); }, see: ".hb-choose" },
  { id: "hub-sticker", name: "Склад: город по фото наклейки", go: async () => { await cgScan("YT900000097"); await waitFor(visible(".hb-photo"), "кнопка фото"); await cgLabel("#hb-photo", ["收货人", "JAL-101 AIBEK TOKTOSUNOV", "广东省广州市白云区 88号"], { tilt: -2 }); await waitFor('/Джалал/.test((document.querySelector(".hb-city b")||{}).textContent||"")', "город", 40000); }, see: ".hb-city" },
  { id: "hub-send", name: "Склад: отправить город", go: async () => { await click('.hb-out [data-cg="hub-send"]'); await waitFor(visible("#hb-name"), "окно отправки"); }, see: "#hb-eta" },
  { id: "hub-all", name: "Склад: отправить все города разом", go: async () => { await ev('document.querySelector("#modal-cargo.open [data-close]").click()'); await click('[data-cg="hub-send"][data-id="*"]'); await waitFor('/каждого пункта/.test(document.getElementById("cg-sheet-body").innerText)', "окно"); await click('[data-cg="hub-go"]'); await waitFor('/Отправлено посылок/.test(document.body.innerText)', "отправлено"); }, see: ".hb-out" },
  { id: "hub-auto", name: "Склад: подключать новые пункты сразу", go: async () => { await click("[data-cg=settings]"); await waitFor(visible("#hb-auto"), "переключатель"); await click("#hb-auto"); await waitFor("document.getElementById('hb-auto').checked", "включено"); await ev('document.getElementById("hb-auto").scrollIntoView({block:"center"})'); }, see: "#hb-auto" },
  { id: "hub-set", name: "Карго: подключиться к складу", go: async () => { await cargo(); await click("[data-cg=settings]"); await waitFor(visible("#hb-hub"), "код склада"); await ev('document.getElementById("hb-hub").value="HUB777"'); await click('[data-cg="hub-join"]'); await waitFor(visible(".hb-mine"), "ждём подтверждения"); await ev('document.querySelector(".hb-mine").scrollIntoView({block:"center"})'); }, see: ".hb-mine" },
  { id: "cargo-shelf", name: "Карго: стеллаж", go: async () => { await cargo("shelf"); await waitFor(visible(".cg-rack .cg-c.ok"), "ячейки"); }, see: ".cg-rack" },
  { id: "cargo-shelf-3d", name: "3D: стеллаж пункта", go: async () => { await open("?gl3=1&scn=cargo"); await waitFor(visible("#cg-code"), "сканер"); await click('[data-cg-tab="shelf"]'); await waitFor(visible("#cg-3d canvas"), "3D-стеллаж"); const e = await ev('(function(){var v=ULA.scene3d.get().rack.view;for(var i=0;i<12;i++)v.draw();return v.gl.getError()})()'); if (e) throw new Error("WebGL: " + e); await sleep(900); }, see: "#cg-3d canvas" },
  { id: "cargo-arrive-3d", name: "3D: ячейка горит после скана", go: async () => { await click('[data-cg-tab="scan"]'); await waitFor(visible("#cg-code"), "сканер"); await cgMode("arrive"); await cgScan("YT7512345679005"); await waitFor('!!document.querySelector("#cg-3d .w3-cell")', "номер ячейки"); const e = await ev('(function(){var v=ULA.scene3d.get().rack.view;for(var i=0;i<12;i++)v.draw();return v.gl.getError()})()'); if (e) throw new Error("WebGL: " + e); await sleep(900); }, see: "#cg-3d .w3-cell" },
  { id: "hub-3d", name: "3D: склад в Китае, коробка едет к городу", go: async () => { await open("?gl3=1&scn=cargohub"); await waitFor(visible("#hb-3d canvas"), "3D-склад"); await cgScan("YT900000099"); await waitFor(visible("#hb-code"), "поле кода"); await ev('(function(){document.getElementById("hb-code").value="JAL-101";document.getElementById("hb-own").requestSubmit();return true})()'); await waitFor(visible(".is-ok .hb-city b"), "город"); const e = await ev('(function(){var v=ULA.scene3d.get().hub.view;for(var i=0;i<12;i++)v.draw();return v.gl.getError()})()'); if (e) throw new Error("WebGL: " + e); await sleep(900); }, see: "#hb-3d .rd-stop" },
  { id: "cargo-parcels", name: "Карго: посылки", go: async () => { await cargo("parcels"); await waitFor(visible("#cg-p-list .cg-item"), "список посылок"); }, see: "#cg-p-list .cg-item" },
  { id: "cargo-parcel", name: "Карго: карточка посылки", go: async () => { await click("#cg-p-list .cg-item"); await waitFor(visible("#modal-cargo.open .cg-line"), "путь посылки"); }, see: "#modal-cargo.open .cg-line" },
  { id: "cargo-list", name: "Карго: добавить список", go: async () => { await cargo("parcels"); await click("[data-cg=expect]"); await waitFor(visible("#cg-e-text"), "поле списка"); }, see: "#cg-e-text" },
  { id: "cargo-trips", name: "Карго: рейсы", go: async () => { await cargo("trips"); await waitFor(visible(".cg-trip"), "рейсы"); }, see: ".cg-trip" },
  { id: "cargo-clients", name: "Карго: клиенты", go: async () => { await cargo("clients"); await waitFor(visible("#cg-c-list .cg-item"), "клиенты"); }, see: "#cg-c-list .cg-item" },
  { id: "cargo-client", name: "Карго: карточка клиента", go: async () => { await click('#cg-c-list [data-id="cl2"]'); await waitFor(visible("#modal-cargo.open .cg-cl-code"), "карточка клиента"); }, see: "#modal-cargo.open .cg-debtbox" },
  { id: "cargo-tell", name: "Карго: кому сообщить", go: async () => { await cargo("clients"); await click('[data-cg-cf="tell"]'); await waitFor(visible(".cg-tell"), "список"); }, see: ".cg-tell" },
  { id: "cargo-remind", name: "Карго: кому напомнить", go: async () => { await cargo("", "cargo"); await click('[data-cg="need"][data-id="remind"]'); await waitFor(visible(".cg-tell [data-cg-war]"), "список «Напомнить»"); if (!/wa\.me\/\d+\?text=/.test(await ev('document.querySelector("[data-cg-war]").href'))) throw new Error("нет готового текста"); }, see: ".cg-tell" },
  { id: "cargo-lost", name: "Карго: не нашлась", go: async () => { await open("?scn=cargo&n=lost"); await waitFor(visible('[data-cg="need"][data-id="lost"]'), "сигнал «Не нашлись»"); await click('[data-cg="need"][data-id="lost"]'); await waitFor('document.querySelectorAll("#cg-p-list .cg-item").length === 1', "одна посылка"); await click("#cg-p-list .cg-item"); await waitFor(visible(".cg-lost [data-cg=lost-done]"), "кнопка «Разобрались»"); }, see: ".cg-lost" },
  { id: "cargo-store", name: "Карго: плата за хранение на выдаче", go: async () => { await open("?scn=cargo&n=store"); await waitFor(visible("#view-cargo .cg-route"), "карго"); await cgMode("issue"); await cgScan("OSH-107"); await waitFor(visible(".cg-issue .cg-store.on [data-cg=store-off]"), "«Не брать»"); await click(".cg-store [data-cg=store-off]"); await waitFor(visible(".cg-store [data-cg=store-on]"), "сняли"); await click(".cg-store [data-cg=store-on]"); await waitFor(visible(".cg-store.on"), "вернули"); }, see: ".cg-store.on" },
  { id: "cargo-money", name: "Карго: деньги, отчёт за месяц", go: async () => { await open("?scn=cargo&n=money"); await waitFor(visible("#view-cargo .cg-route"), "карго"); await click('.cg-top-act [data-cg="money"]'); await waitFor(visible("#cm-rep .cm-bars"), "отчёт"); }, see: ".cm-profit" },
  { id: "cargo-money-cost", name: "Карго: добавить расход", go: async () => { await click('#cm-rep [data-cg="cost"]:not([data-id])'); await waitFor(visible("#cm-c-n"), "форма расхода"); await click('.cm-kinds [data-id="salary"]'); await ev('document.getElementById("cm-c-n").value="700"'); await click('[data-cg="cost-save"]'); await waitFor('/700/.test(document.querySelector("#cm-rep").textContent) && !document.querySelector("#modal-cargo.open")', "расход в списке"); await click('[data-cg="rep-prev"]'); await waitFor(visible(".cm-month"), "месяц"); }, see: ".cm-month" },
  { id: "cargo-money-xlsx", name: "Карго: отчёт в Excel", go: async () => { await ev('(function(){window.__x=null;var o=URL.createObjectURL;URL.createObjectURL=function(b){window.__x=b.size;return o.call(URL,b)};HTMLAnchorElement.prototype.click=function(){window.__n=this.download};return true})()'); await click('[data-cg="rep-xlsx"]'); await waitFor('window.__x > 3000 && /^cargo-\\d{4}-\\d{2}\\.xlsx$/.test(window.__n || "")', "файл Excel"); }, see: ".cm-month" },
  { id: "cargo-money-close", name: "Карго: сдать кассу", go: async () => { await click('.cm-till [data-cg="cash-close"]'); await waitFor(visible("#cm-n"), "сколько насчитали"); await ev('(function(){var i=document.getElementById("cm-n");i.value="1000";i.dispatchEvent(new Event("input",{bubbles:true}));return true})()'); await waitFor(visible("#cm-diff.bad"), "не хватает"); }, see: "#cm-diff.bad" },
  { id: "cargo-money-trip", name: "Карго: прибыль рейса", go: async () => { await cargo("trips"); await waitFor(visible(".cg-trip"), "рейсы"); await click('.cg-trip [data-cg="trip-money"][data-id="tr2"]'); await waitFor(visible("#modal-cargo.open .cm-profit"), "прибыль рейса"); }, see: "#modal-cargo.open .cm-profit" },
  { id: "cargo-photo", name: "Карго: фото посылки у сканера", go: async () => { await open("?scn=cargo&n=ph"); await cgMode("arrive"); await cgScan("YT7512345678998"); await waitFor(visible(".cg-label .cg-snap"), "кнопка фото"); await ev(`(async function(){var i=document.querySelector(".cg-label [data-cg-snap]"),k=document.createElement("canvas");k.width=900;k.height=700;var g=k.getContext("2d");g.fillStyle="#c9a06a";g.fillRect(0,0,900,700);g.fillStyle="#8a5f30";g.fillRect(420,0,60,700);var b=await new Promise(function(r){k.toBlob(r,"image/png")});var d=new DataTransfer();d.items.add(new File([b],"a.png",{type:"image/png"}));i.files=d.files;i.dispatchEvent(new Event("change",{bubbles:true}));return true})()`); await waitFor('(function(){var i=document.querySelector(".cg-label .cg-photos img");return !!i && i.complete && i.naturalWidth > 0})()', "фото загрузилось"); }, see: ".cg-label .cg-photos" },
  { id: "cargo-photo-sheet", name: "Карго: фото в карточке посылки", go: async () => { await click(".cg-label [data-cg=parcel]"); await waitFor(visible("#modal-cargo .cg-photos img"), "фото"); }, see: "#modal-cargo .cg-photos" },
  { id: "cargo-delivery", name: "Карго: заявки на доставку", go: async () => { await open("?scn=cargo&n=dl"); await waitFor(visible("#cg-dl .cdl-ban"), "строка доставки"); await click("#cg-dl .cdl-ban"); await waitFor(visible(".cdl-card"), "заявки"); }, see: ".cdl-card" },
  { id: "cargo-delivery-give", name: "Карго: взять и вручить доставку", go: async () => { await click('[data-cg="dl-take"]'); await waitFor('document.querySelectorAll(".cdl-card.on").length === 2', "заявка у курьера"); await click('.cdl-card.on [data-cg="issue"]'); await waitFor(visible(".cdl-line"), "доставка в выдаче"); }, see: ".cdl-line" },
  { id: "cargo-delivery-ask", name: "Клиент карго: заказать доставку", go: async () => { await open("?scn=cargo&n=dl2&k=" + "c".repeat(32)); await waitFor(visible(".cp-dl"), "предложение"); await click('[data-cp="dl-edit"]'); await waitFor(visible("#cp-dl"), "форма"); }, see: "#cp-dl" },
  { id: "cargo-delivery-sent", name: "Клиент карго: заявка принята и отмена", go: async () => { await ev('document.getElementById("cp-dl-a").value="Ош, ул. Ленина, 5, кв. 12"'); await click("#cp-dl [type=submit]"); await waitFor('/Ленина, 5/.test((document.querySelector(".cp-dl")||{}).textContent||"")', "адрес в заявке"); }, see: ".cp-dl" },
  { id: "cargo-delivery-off", name: "Клиент карго: доставка отменена", go: async () => { await ev('(window.confirm=function(){return true},true)'); await click('[data-cp="dl-off"]'); await waitFor(visible('.my-go') + ' && !!document.querySelector(\'.cp-dl [data-cp="dl-edit"].btn-primary\')', "снова можно идти самому или заказать"); }, see: ".cp-dl" },
  { id: "cargo-push", name: "Клиент карго: включить уведомления на телефон", go: async () => { await open("?scn=cargo&n=pu&k=" + "c".repeat(32)); await waitFor(visible(".cp-pass"), "страница"); await ev(`(function(){var s=null,m={getSubscription:function(){return Promise.resolve(s)},subscribe:function(o){if(!o.applicationServerKey.length)throw new Error("key");s={endpoint:"https://fcm.googleapis.com/fcm/send/x",toJSON:function(){return{endpoint:this.endpoint,keys:{p256dh:"p",auth:"a"}}}};return Promise.resolve(s)}};Object.defineProperty(navigator,"serviceWorker",{configurable:true,value:{ready:Promise.resolve({pushManager:m})}});var N=function(){};N.permission="default";N.requestPermission=function(){N.permission="granted";return Promise.resolve("granted")};window.Notification=N;window.PushManager=window.PushManager||function(){};ULA.cargoPub.render();return true})()`); await waitFor(visible(".cp-push [data-cpush=on]"), "кнопка"); await click(".cp-push [data-cpush=on]"); await waitFor(visible(".cp-push.on"), "включены"); }, see: ".cp-push" },
  { id: "cargo-push-off", name: "Клиент карго: отключить уведомления", go: async () => { await click(".cp-push [data-cpush=off]"); await waitFor(visible(".cp-push [data-cpush=on]"), "снова выключены"); }, see: ".cp-push" },
  { id: "cargo-push-ios", name: "Клиент карго: уведомления на iPhone", go: async () => { await ev('(ULA.alerts.iosNoApp=function(){return true},ULA.cargoPub.render(),true)'); await waitFor('/экран Домой/.test((document.querySelector(".cp-push")||{}).innerText||"")', "подсказка для iPhone"); await ev('document.querySelector(".cp-push").scrollIntoView({block:"center"})'); const m = JSON.parse(await ev('fetch(document.querySelector("link[rel=manifest]").href).then(function(r){return r.text()})')); if (m.start_url || m.id || m.display !== "standalone") throw new Error("иконка откроет не ту страницу"); }, see: ".cp-push" },
  { id: "cargo-pin", name: "Карго: код получения при выдаче", go: async () => { await open("?scn=cargo&n=pin"); await waitFor(visible("#view-cargo .cg-route"), "карго"); await click("[data-cg=settings]"); await waitFor(visible("#cg-s-pin"), "настройка"); await click("#cg-s-pin"); await click("[data-cg=settings-save]"); await waitFor('!document.querySelector("#modal-cargo.open")', "сохранено"); await cgMode("issue"); await cgScan("OSH-107"); await waitFor(visible("#cg-pin"), "поле кода"); await ev('document.getElementById("cg-pin").value="1111"'); await click(".cg-give"); await waitFor('/не подходит/.test(document.body.textContent)', "чужой код не подошёл"); }, see: ".cg-pin" },
  { id: "cargo-pin-page", name: "Клиент карго: код получения", go: async () => { await open("?scn=cargo&n=pin2&k=" + "c".repeat(32)); await waitFor(visible(".cp-pin b"), "код"); }, see: ".cp-pin" },
  { id: "cargo-pin-my", name: "Мои посылки: код получения на весь экран", go: async () => { await open("?scn=cargo&n=pin4&k=" + "c".repeat(32)); await waitFor(visible(".cp-pin b"), "код"); await ev('(function(){var b=document.createElement("button");b.setAttribute("data-my","pass");b.setAttribute("data-id","c".repeat(32));document.querySelector(".cp-pass").appendChild(b);b.click();b.remove();return true})()'); await waitFor(visible("#my-full .cp-pin b"), "код на весь экран"); }, see: "#my-full .cp-pin" },
  { id: "cargo-pin-off", name: "Карго: выдать без кода выключено", go: async () => { await open("?scn=cargo&n=pin3"); await waitFor(visible("#view-cargo .cg-route"), "карго"); await click("[data-cg=settings]"); await waitFor(visible("#cg-s-pin"), "настройка"); await click("#cg-s-pin"); await click("[data-cg=settings-save]"); await waitFor('!document.querySelector("#modal-cargo.open")', "сохранено"); }, see: "#cg-code" },
  { id: "cargo-settings", name: "Карго: настройки", go: async () => { await cargo(); await click("[data-cg=settings]"); await waitFor(visible(".cg-staff-row"), "сотрудники"); }, see: "#cg-s-name" },
  { id: "cargo-settings-cn", name: "Карго: адрес склада так, как его увидит клиент", go: async () => { await ev('(function(){var i=document.getElementById("cg-s-prefix");i.value="kgz";i.dispatchEvent(new Event("input",{bubbles:true}))})()'); await waitFor('/KGZ-101 A/.test(document.getElementById("cg-cn-pv").innerText)', "код меняется сразу"); await ev('document.getElementById("cg-cn-pv").scrollIntoView({block:"center"})'); }, see: "#cg-cn-pv" },
  { id: "cargo-settings-pay", name: "Карго: реквизиты для оплаты и весы", go: async () => { await ev('document.getElementById("cg-s-paylink").scrollIntoView({block:"start"})'); await waitFor(visible("#cg-s-scale h3"), "весы"); }, see: "#cg-s-paylink" },
  { id: "cargo-share", name: "Карго: ссылка и QR для клиентов", go: async () => { await cargo("clients"); await click("[data-cg=share]"); await waitFor(visible("#cg-qr svg"), "QR"); }, see: "#cg-qr svg" },
  { id: "cargo-page", name: "Клиент карго: его страница", go: async () => { await open("?scn=cargo&k=" + "c".repeat(32)); await waitFor(visible(".cp-pass-r svg"), "QR клиента"); }, see: ".cp-pass.is-ready" },
  { id: "cargo-join", name: "Клиент карго: запись самому", go: async () => { await open("?scn=cargo&cargo=OSH724"); await waitFor(visible("#cp-join"), "форма"); }, see: "#cp-join" },
  { id: "cargo-buyer", name: "Байер: «Моё карго» в «Партиях»", go: async () => { await open("?scn=veteran"); await ev('window.ULA.core.switchTab("shipments")'); await waitFor(visible("#sh-mycargo .shc"), "карточка карго"); }, see: "#shc-code" },
  { id: "join-work2", name: "Регистрация байера: шаг 2, опечатка в почте", go: async () => { await open("?scn=loggedout&as=buyer&n=join-work2#/join"); await waitFor(visible("#join-kinds"), "выбор"); await ev('(function(){var g=function(i){return document.getElementById("join-"+i)};g("name").value="Айбек";g("phone").value="+996555000111";g("country").value="KG";g("form").requestSubmit()})()'); await waitFor(visible("#join-email"), "шаг 2"); await ev('(function(){var e=document.getElementById("join-email");e.value="aibek@gmial.com";e.dispatchEvent(new Event("blur"))})()'); await waitFor(visible("#join-typo [data-fix]"), "подсказка"); }, see: "#join-back" },
  { id: "cargo-reg", name: "Регистрация: байер или карго", go: async () => { await open("?scn=loggedout&as=buyer#/join"); await waitFor(visible("#join-kinds"), "выбор"); await click('#join-kinds [value="cargo"]'); await waitFor(visible("#join-city"), "город"); }, see: "#join-kinds" },
  { id: "cab-have", name: "Карго на занятой почте: обещаем второй кабинет, анкета не теряется", go: async () => { await open("?scn=loggedout&as=cargo&n=cab-have#/join"); await waitFor(visible("#join-city"), "город"); await ev('(function(){var g=function(i){return document.getElementById("join-"+i)};var v={name:"Айбек",phone:"+996555000111",ws:"Нарын Экспресс",city:"Нарын",address:"Ленина 5",country:"KG",email:"old@example.test",password:"stand-pass-1"};for(var k in v)g(k).value=v[k];g("form").requestSubmit();g("form").requestSubmit()})()'); await waitFor(visible("#join-have"), "кабинет уже есть"); await waitFor('window.ULA.cabinets.wanted().city === "Нарын" && document.querySelector("[data-have-h]").textContent === t("cb_have_h")', "анкета запомнена"); }, see: "#jh-login" },
  { id: "cab-offer", name: "Байер вошёл: окно «Кабинет карго» уже заполнено", go: async () => { await open("?scn=twocab"); await waitFor(visible("#modal-cabinet.open #cb-save"), "окно"); await waitFor('document.getElementById("cb-name").value === "Нарын Экспресс" && document.getElementById("cb-city").value === "Нарын"', "анкета"); }, see: "#cb-address" },
  { id: "cab-cargo", name: "Карго открыто на той же почте, в настройках — переход к байеру", go: async () => { await click("#cb-save"); await waitFor(visible("#view-cargo #cg-name"), "карго"); await waitFor('document.getElementById("cg-name").textContent === "Нарын Экспресс"', "название"); await open("?scn=twocab&n=cab-cargo"); await waitFor(visible("#view-cargo #cg-name"), "карго и после нового входа"); await click('[data-cg="settings"]'); await waitFor(visible('[data-cg="cabinet"]'), "кнопка"); }, see: ".cg-cab" },
  { id: "cab-buyer", name: "Обратно в кабинет байера: заказы на месте, в меню — карго", go: async () => { await click('[data-cg="cabinet"]'); await waitFor(visible("#view-admin"), "байер"); await waitFor('window.ULA.core.state.orders.length > 0 && !document.getElementById("cab-btn").classList.contains("hidden") && document.getElementById("cab-btn").textContent.trim() === t("cb_go_cargo")', "кнопка в меню"); await ev('localStorage.removeItem("ula_cabinet_u-owner")'); }, see: "#view-admin" },
  { id: "my-empty", name: "Мои посылки: первый вход", go: async () => { await open("?scn=cargo"); await ev('["ula_my","ula_my_data","ula_my_seen"].forEach(function(k){localStorage.removeItem(k)})'); await open("?scn=cargo&my=1"); await waitFor(visible("#my-form"), "форма"); }, see: ".my-first" },
  // пробная посылка: проходим обучение целиком; настоящий буфер обмена и база не тронуты
  { id: "try-1", name: "Пробная посылка: адрес", go: async () => { await ev('localStorage.removeItem("ula_try_done");window.__cp=0;(function(){var w=window.ULA.core.copyText;window.ULA.core.copyText=function(x){window.__cp++;return w(x)}})()'); await click(".ty-card [data-try=open]"); await waitFor(visible("#modal-try.open .ty-label"), "адрес"); await sleep(400); }, see: "#modal-try .ty-label mark" },
  { id: "try-2", name: "Пробная посылка: адрес вставлен в магазине", go: async () => { await click("#ty-go"); await click("#ty-go"); await waitFor(visible("#modal-try .ty-phone"), "форма магазина"); await click("#ty-go"); await waitFor(visible("#modal-try .ty-phone.full mark"), "код в адресе"); if (await ev("window.__cp")) throw new Error("учебный адрес попал в буфер обмена"); await sleep(700); }, see: ".ty-phone.full mark" },
  { id: "try-3", name: "Пробная посылка: трек-номер", go: async () => { await click("#ty-go"); await waitFor(visible("#modal-try .ty-msg"), "сообщение магазина"); await click("#ty-go"); await waitFor(visible(".ty-box.in"), "посылка в списке"); await sleep(500); }, see: ".ty-box.in" },
  { id: "try-4", name: "Пробная посылка: дорога", go: async () => { await click("#ty-go"); await waitFor("!!document.querySelector('#ty-road .rd-tour.ready')&&document.querySelector('#ty-road .rd-tour').clientHeight>200&&document.querySelector('#ty-road .rd-hint').getBoundingClientRect().bottom<=document.querySelector('#ty-road').getBoundingClientRect().bottom", "дорога и посылка видны"); await sleep(500); }, see: "#ty-road .rd-stop.now" },
  { id: "try-4end", name: "Пробная посылка: довели до города", go: async () => { await click("#ty-go"); await waitFor(visible(".ty-note.ok"), "приехала"); await waitFor('document.getElementById("ty-go").getAttribute("data-try")==="next"&&!document.getElementById("ty-go").disabled', "кнопка «Дальше»"); await sleep(900); }, see: ".ty-note.ok" },
  { id: "try-5", name: "Пробная посылка: выдача по коду", go: async () => { await click("#ty-go"); await waitFor(visible("#modal-try .ty-bar svg"), "штрих-код"); if (await ev('getComputedStyle(document.querySelector(".ty-bar")).color===getComputedStyle(document.querySelector(".ty-pass")).color')) throw new Error("штрих-код белый на белом"); await click("#ty-go"); await waitFor(visible(".ty-stamp"), "выдано"); await sleep(500); }, see: ".ty-stamp" },
  { id: "try-end", name: "Пробная посылка: итог", go: async () => { await click("#ty-go"); await waitFor(visible(".ty-sum"), "итог"); await sleep(400); }, see: ".ty-sum" },
  { id: "try-after", name: "Пробная посылка: обратно к своему карго", go: async () => { await click("#ty-go"); await waitFor('!document.querySelector("#modal-try.open")&&!document.querySelector(".ty-card")&&!!document.querySelector("#cargopub-content .ty-link")', "короткая ссылка вместо приглашения"); await waitFor('document.activeElement.id==="my-code"', "поле кода"); await sleep(600); }, see: "#my-code" },
  { id: "my-list", name: "Мои посылки: карго добавлено по ссылке", go: async () => { await ev('(function(){var i=document.getElementById("my-code");i.value="https://ulafactory.com/?k=' + "c".repeat(32) + '";document.getElementById("my-form").requestSubmit();return true})()'); await waitFor(visible(".my-pass.is-ready"), "код для выдачи"); await sleep(1300); }, see: ".my-road .rd-stop.ok" },
  { id: "my-go", name: "Мои посылки: «Я иду»", go: async () => { await click('.my-go [data-min="15"]'); await waitFor(visible(".my-go.on"), "вас ждут"); }, see: ".my-go.on" },
  { id: "my-pass", name: "Мои посылки: код на весь экран", go: async () => { await click("[data-my=pass]"); await waitFor(visible("#my-full .my-full-qr svg"), "QR"); }, see: "#my-full" },
  { id: "cargo-coming", name: "Карго: кто идёт за посылками", go: async () => { await cargo(); await waitFor(visible("#cg-coming .cg-co"), "кто идёт"); }, see: "#cg-coming .cg-co" },
  { id: "start", name: "Приложение, первый запуск: «Кто вы?»", go: async () => { await ev('["ula_role","ula_signed_in"].forEach(function(k){localStorage.removeItem(k)})'); await open("?scn=loggedout&app=1"); await waitFor(visible("#view-start .st-client"), "Кто вы?"); }, see: "#view-start .st-client" },
  { id: "start-client", name: "Приложение: клиент выбрал один раз — сразу его посылки", go: async () => { await ev('localStorage.setItem("ula_role","client")'); await open("?scn=loggedout&app=1"); await waitFor(visible("#cargopub-content.my"), "Мои посылки"); await ev('localStorage.removeItem("ula_role")'); }, see: "#cargopub-content.my" },
  { id: "team", name: "Команда: задачи", go: async () => { await open("?scn=team"); await waitFor("document.body.classList.contains('tw-on')", "раздел «Команда» включился"); await tab("team"); await waitFor(visible('[data-tw-group="tasks"]'), "вкладки раздела «Команда»"); await click('[data-tw-group="tasks"]'); await waitFor(visible('[data-tw-view="all"]'), "подвкладки задач"); await click('[data-tw-view="all"]'); await waitFor(visible("#tw-body .tw-task"), "задачи команды"); }, see: "#tw-body .tw-task" },
  { id: "team-task", name: "Команда: карточка задачи", go: async () => { await click("#tw-body .tw-task"); await waitFor(visible("#modal-tw-task.open .tw-meta"), "карточка задачи"); }, see: "#modal-tw-task.open .tw-meta", after: closeModals },
  { id: "team-new", name: "Команда: новая задача", go: async () => { await click("#tw-new-task"); await waitFor(visible("#modal-tw-form.open #tw-form-fields input"), "форма задачи"); }, see: "#modal-tw-form.open #tw-form-fields", after: closeModals },
  // доска по этапам и отбор по человеку; потом снова список
  { id: "team-board", name: "Команда: доска задач", go: async () => { await click('#tw-body [data-tw-board="1"]'); await waitFor(visible("#tw-body .tw-board .tw-col"), "доска задач"); }, see: "#tw-body .tw-board .tw-task",
    after: async () => { await click('#tw-body [data-tw-board="0"]'); await waitFor(visible("#tw-body .tw-group"), "снова список"); await click("#tw-body [data-tw-who]"); await waitFor(visible('#tw-body [data-tw-who][aria-pressed="true"]'), "отбор по человеку"); await click('#tw-body [data-tw-who][aria-pressed="true"]'); } },
  // быстрая строка ставит задачу одним нажатием
  { id: "team-quick", name: "Команда: быстрая задача", go: async () => {
      await ev(`(function(){var i=document.getElementById("tw-quick-in");i.value="Проверить упаковку";i.dispatchEvent(new Event("input",{bubbles:true}));i.form.requestSubmit();return true})()`);
      await waitFor(`Array.from(document.querySelectorAll("#tw-body .tw-task-title")).some(function(x){return x.textContent==="Проверить упаковку"})`, "новая задача в списке"); }, see: "#tw-body [data-tw-go]" },
  { id: "team-people", name: "Команда: сотрудники", go: async () => { await click('[data-tw-group="people"]'); await waitFor(visible("#tw-body .tw-row"), "сотрудники"); }, see: "#tw-body .tw-row" },
  { id: "team-roles", name: "Команда: роли", go: async () => { await click('[data-tw-view="roles"]'); await waitFor(visible("#tw-body .tw-perm-list"), "роли"); }, see: "#tw-body .tw-perm-list" },
  { id: "team-order", name: "Команда: заказ с задержкой", go: async () => { await click('[data-tw-group="orders"]'); await waitFor(visible('[data-tw-view="attention"]'), "вкладка «Требуют внимания»"); await click('[data-tw-view="attention"]'); await waitFor(visible("#tw-body .to-order"), "заказы с задержкой"); await click("#tw-body .to-order"); await waitFor(visible("#modal-tw-order.open .to-delay"), "карточка заказа для команды"); }, see: "#modal-tw-order.open .tw-meta", after: closeModals },
  { id: "ops-dash", name: "Обзор: сводка", go: async () => { await click('[data-tw-group="home"]'); await waitFor(visible("#tw-body .op-tiles"), "сводка"); }, see: "#tw-body .op-crew" },
  { id: "ops-incident", name: "Операции: инцидент", go: async () => { await click('[data-tw-group="ops"]'); await click('[data-tw-view="incidents"]'); await waitFor(visible("#tw-body [data-op-inc]"), "инциденты"); await click("#tw-body [data-op-inc]"); await waitFor(visible("#modal-tw-doc.open .tw-meta"), "карточка инцидента"); }, see: "#modal-tw-doc.open .op-events", after: closeModals },
  { id: "ops-calendar", name: "Операции: календарь", go: async () => { await click('[data-tw-view="calendar"]'); await waitFor(visible("#tw-body .op-cal"), "календарь"); }, see: "#tw-body .op-day" },
  { id: "ops-sop", name: "Операции: регламент", go: async () => { await click('[data-tw-view="sops"]'); await waitFor(visible("#tw-body [data-op-sop]"), "регламенты"); await click("#tw-body [data-op-sop]"); await waitFor(visible("#modal-tw-doc.open .op-sop-body"), "регламент"); }, see: "#modal-tw-doc.open .op-acks", after: closeModals },
  { id: "ops-analytics", name: "Обзор: отчёты", go: async () => { await click('[data-tw-group="home"]'); await click('[data-tw-view="analytics"]'); await waitFor(visible("#tw-body .rp-chart"), "аналитика"); }, see: "#tw-body .op-table" },
  { id: "team-staff", name: "Команда: сотрудник", go: async () => { await open("?scn=teamstaff"); await waitFor("document.body.classList.contains('tw-on')", "раздел «Команда» включился"); await tab("team"); await waitFor(visible("#tw-body .tw-task"), "мои задачи"); }, see: "#tw-head .tw-me" },
  { id: "team-staff-order", name: "Команда: заказ сотрудника", go: async () => { await click('[data-tw-group="orders"]'); await waitFor(visible("#tw-body .to-order"), "мои заказы"); await click("#tw-body .to-order"); await waitFor(visible("#modal-tw-order.open .tw-meta"), "заказ сотрудника"); }, see: "#modal-tw-order.open .to-ms", after: closeModals },
  { id: "ops-staff", name: "Операции: сотрудник", go: async () => { await click('[data-tw-group="ops"]'); await waitFor(visible("#tw-body [data-op-inc]"), "инциденты сотрудника"); }, see: "#tw-body [data-op-inc]" },
  // «Мои цели» (файлы 72, 79): доска как в Trello — цветной фон, метки, срок «с — по»; окно карточки с метками
  { id: "goals-board", name: "Мои цели: доска", go: async () => { await open("?scn=goalsboard"); await tab("goals"); await click('[data-gl="view"][data-v="boards"]'); await waitFor(visible('[data-gl="open-board"][data-id="gb1"]'), "плитка доски"); await click('[data-gl="open-board"][data-id="gb1"]'); await waitFor(visible(".gl-canvas .gl-lbl"), "метки на карточках"); }, see: ".gl-canvas .gl-lcol" },
  { id: "goals-card", name: "Мои цели: окно карточки", go: async () => { await click('.gl-card[data-id="gt2"]'); await waitFor(visible("#gl-dlg[open] #glf-lbls .gl-lbl"), "метки в окне карточки"); }, see: "#gl-dlg[open] #glf-pos",
    after: async () => { await ev(`(function(){var d=document.getElementById("gl-dlg");if(d&&d.open)d.close();return true})()`); } },
  // на телефоне: вкладка списка прокручивает доску, кнопка на карточке переносит её в следующий список, доска не прыгает к началу
  { id: "goals-move", name: "Мои цели: доска, второй список", go: async () => {
      if (!await ev(visible(".gl-lswitch button"))) return;
      await click('.gl-lswitch button:nth-child(2)');
      await waitFor(`document.querySelector(".gl-lrow").scrollLeft > 150 && document.querySelector('.gl-lswitch button:nth-child(2)').getAttribute("aria-pressed") === "true"`, "второй список");
      if (!await ev(`!!document.querySelector('.gl-card[data-id="gt2"] .gl-next')`)) return;
      // база стенда одна на все ширины: карточка могла уже переехать, поэтому ждём «следующий список от того, где она сейчас»
      const at = `Array.from(document.querySelectorAll(".gl-lcol")).indexOf(document.querySelector('.gl-card[data-id="gt2"]').closest(".gl-lcol"))`;
      const was = await ev(at);
      await ev(`(document.querySelector('.gl-card[data-id="gt2"] .gl-next').click(), true)`);
      await waitFor(`${at} === ${was + 1} && document.querySelector(".gl-lrow").scrollLeft > 150`, "карточка в следующем списке, доска на месте"); }, see: ".gl-card" },
  // отметка и список «Готово» связаны: отметили — карточка ушла в «Готово», сняли — вернулась
  { id: "goals-tick", name: "Мои цели: отметка переносит в «Готово»", go: async () => {
      const where = `document.querySelector('.gl-card[data-id="gt3"]').closest(".gl-lcol").getAttribute("data-list")`, tick = `(document.querySelector('.gl-card[data-id="gt3"] .gl-check').click(), true)`;
      const was = await ev(where); await ev(tick); await waitFor(`${where} === "gl4"`, "карточка в «Готово»"); await ev(tick); await waitFor(`${where} === "${was}"`, "карточка вернулась"); }, see: ".gl-prog" },
  // палец: подержать карточку и увести вправо — доска листается сама, карточка встаёт в соседний список
  { id: "goals-drag", name: "Мои цели: карточка пальцем", go: async () => {
      if (!await ev("innerWidth<700")) return;
      await click('.gl-lswitch button:nth-child(2)'); await sleep(700);
      const c = await ev(`(function(){var e=document.querySelectorAll(".gl-lcol")[1].querySelector(".gl-card .gl-ct");e.scrollIntoView({block:"center"});var r=e.getBoundingClientRect();return{x:r.left+40,y:r.top+8,id:e.closest(".gl-card").getAttribute("data-id")}})()`); await sleep(200);
      const at = `Array.from(document.querySelectorAll(".gl-lcol")).indexOf(document.querySelector('.gl-card[data-id="${c.id}"]').closest(".gl-lcol"))`, tp = (type, x, y) => cdp("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
      await tp("touchStart", c.x, c.y); await sleep(420); if (!await ev(`!!document.querySelector(".gl-ghost")`)) throw new Error("карточка не поднялась");
      const w = await ev("innerWidth"); for (let i = 1; i <= 6; i++) { await tp("touchMove", c.x + (w - 20 - c.x) * i / 6, c.y); await sleep(30); }
      await sleep(300); await tp("touchMove", w / 2, c.y); await sleep(700); await tp("touchMove", w / 2 - 4, c.y);
      await waitFor(`(function(){var k=document.querySelector(".gl-col.over");return k&&Array.from(document.querySelectorAll(".gl-lcol")).indexOf(k)>=2})()`, "под пальцем следующий список"); await tp("touchEnd");
      await waitFor(`${at} > 1 && !document.querySelector(".gl-ghost")`, "карточка в соседнем списке"); await sleep(300); if (await ev(`!!document.querySelector("#gl-dlg[open]")`)) throw new Error("после переноса открылось окно карточки"); }, see: ".gl-card" },
  { id: "goals-filter", name: "Мои цели: отбор по метке", go: async () => {
      await ev(`(Array.from(document.querySelectorAll(".gl-fb")).filter((b) => /Учёба/.test(b.textContent))[0].click(), true)`);
      await waitFor(`Array.from(document.querySelectorAll(".gl-canvas .gl-card")).length > 0 && Array.from(document.querySelectorAll(".gl-canvas .gl-card")).every((c) => /Учёба/.test(c.textContent))`, "только карточки с меткой"); }, see: ".gl-flt",
    after: async () => { await click('.gl-fb'); } },
  { id: "goals-paste", name: "Мои цели: много карточек сразу", go: async () => {
      await ev(`(document.querySelector('[data-gl="compose"]').click(), true)`); await waitFor(visible(".gl-addf textarea"), "поле карточки");
      const k = "Дело " + Date.now() % 100000; await ev(`(function(){var e=document.querySelector(".gl-addf textarea");e.value=${JSON.stringify(k + "а завтра\n" + k + "б #важное\n" + k + "в")};e.form.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));return true})()`);
      await waitFor(`Array.from(document.querySelectorAll(".gl-card .gl-ct")).filter((e) => e.textContent.indexOf(${JSON.stringify(k)}) === 0 && !/завтра|#/.test(e.textContent)).length === 3`, "три карточки"); }, see: ".gl-addf" },
  { id: "goals-plan", name: "Мои цели: доска из вставленного плана", go: async () => {
      await click('[data-gl="home"]'); await click('[data-gl="new-board"]'); await waitFor(visible("#glb-plan"), "поле плана");
      await ev(`(function(){var e=document.getElementById("glb-plan");e.value="Документы:\\n- Паспорт завтра\\n- Виза !\\n\\nПокупки:\\n- Чемодан";e.dispatchEvent(new Event("input",{bubbles:true}));document.getElementById("glb-title").value="План поездки";return true})()`);
      await waitFor(visible("#glb-got.ok"), "план понят"); await click('#gl-form [type="submit"]');
      await waitFor(`/План поездки/.test((document.querySelector(".gl-bname")||{}).textContent) && document.querySelectorAll(".gl-lcol").length === 3 && document.querySelectorAll(".gl-card").length === 3`, "доска собрана"); }, see: ".gl-card" },
  { id: "goals-boards", name: "Мои цели: все доски", go: async () => { await click('[data-gl="home"]'); await waitFor(visible(".gl-tpl .gl-cvc i"), "обложки досок"); }, see: ".gl-bnew" },
  { id: "goals-attn", name: "Мои цели: просроченное и план дня", go: async () => {
      if (await ev(visible('[data-gl="over-fix"]'))) { await click('[data-gl="over-fix"]'); await waitFor(`!document.querySelector('[data-gl="over-fix"]')`, "просроченного нет"); await click("#gl-undo button"); await waitFor(visible('[data-gl="over-fix"]'), "«Вернуть» вернуло сроки"); }
      await click('.gl-an:not([disabled])'); }, see: ".gl-attn-l li",
    after: async () => { await click('[data-gl="plan-day"]'); await waitFor(`document.querySelector('[data-gl="view"][data-v="today"]').getAttribute("aria-pressed") === "true"`, "открылся план дня"); } },
  { id: "goals-calendar", name: "Мои цели: календарь", go: async () => { await click('[data-gl="view"][data-v="calendar"]'); await waitFor(visible(".gl-day.is-today"), "сегодняшний день");
      await click('[data-gl="calnext"]'); await waitFor(visible('[data-gl="caltoday"]'), "кнопка «Сегодня»"); await click('[data-gl="caltoday"]'); await waitFor(visible(".gl-day.is-today.sel"), "снова сегодня"); }, see: ".gl-rem summary" },
  { id: "goals-newtask", name: "Мои цели: новая задача", go: async () => { await ev(`(document.querySelector('#gl-body [data-gl="new-task"][data-due]').click(), true)`); await waitFor(visible("#gl-dlg[open] .gl-qdb"), "быстрые сроки");
      await ev(`(document.querySelectorAll("#gl-dlg .gl-qdb")[3].click(), document.querySelectorAll("#gl-dlg .gl-qdb")[1].click(), true)`);
      await waitFor(`!!document.getElementById("glf-due").value && document.querySelectorAll("#gl-dlg .gl-qdb")[1].getAttribute("aria-pressed") === "true"`, "срок «Завтра»"); }, see: "#glf-title",
    after: async () => { await ev(`(function(){var d=document.getElementById("gl-dlg");if(d&&d.open)d.close();return true})()`); } },
  // «Квадрат» (js/goalsquare.js): правка клетки уходит в базу сразу при закрытии окна, даже если тут же открыть другую
  { id: "goals-square", name: "Мои цели: квадрат 9×9", go: async () => { await open("?scn=goalsquare"); await tab("goals"); await click('[data-gl="view"][data-v="square"]'); await waitFor(visible('.sq-c[data-c="m"]'), "квадрат");
      await ev(`(function(){var q=function(s){return document.querySelector(s)};q('.sq-c[data-c="a5-1"]').click();q("#sq-etext").value="Нанять помощника";q('#sq-ed [data-se="ok"]').click();q('.sq-c[data-c="a5-2"]').click();q('#sq-ed [data-se="ok"]').click();return true})()`);
      await waitFor(`document.querySelectorAll(".sq-c").length === 81 && document.querySelector('.sq-c[data-c="a5-1"] .sq-t').textContent === "Нанять помощника"`, "действие записано"); }, see: ".sq-c.sq-m" },
  { id: "goals-cell", name: "Мои цели: окно клетки", go: async () => { await click('.sq-c[data-c="d7"]'); await waitFor(visible("#sq-ed[open] .sq-idea"), "подсказки направлений"); }, see: "#sq-etext",
    after: async () => { await ev(`(function(){var d=document.getElementById("sq-ed");if(d&&d.open)d.querySelector('[data-se="ok"]').click();return true})()`); } },
  { id: "goals-goals", name: "Мои цели: цели", go: async () => { await click('[data-gl="view"][data-v="goals"]'); await waitFor(visible(".gl-goal .gl-sqb"), "карточка цели"); }, see: ".gl-goal" },
  { id: "goals-today", name: "Мои цели: сегодня", go: async () => { await click('[data-gl="view"][data-v="today"]'); await waitFor(visible(".sq-strip"), "полоска квадрата"); }, see: ".gl-slots" },
  { id: "goals-old", name: "Мои цели: доска на базе без файла 111", go: async () => {
      await open("?scn=goalsold"); await tab("goals"); await click('[data-gl="view"][data-v="boards"]'); await waitFor(visible('[data-gl="open-board"][data-id="gb1"]'), "плитка доски"); await click('[data-gl="open-board"][data-id="gb1"]'); await waitFor(visible('.gl-card[data-id="gt3"]'), "карточки");
      await ev(`(document.querySelector('.gl-card[data-id="gt3"] .gl-check').click(), document.querySelector('[data-gl="compose"]').click(), true)`); await waitFor(visible(".gl-addf textarea"), "поле карточки");
      await ev(`(function(){var e=document.querySelector(".gl-addf textarea");e.value="Старая база раз\\nСтарая база два каждый день";e.form.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));return true})()`);
      await waitFor(`Array.from(document.querySelectorAll(".gl-card .gl-ct")).filter((e) => /Старая база/.test(e.textContent)).length === 2 && document.querySelector('.gl-card[data-id="gt3"]').classList.contains("is-done")`, "карточки добавлены, отметка сохранилась");
      await click('.gl-card[data-id="gt2"]'); await waitFor(visible("#gl-dlg[open]"), "окно карточки"); if (await ev(`!!document.getElementById("glf-rep")`)) throw new Error("повтор виден без файла 111"); }, see: "#glf-title",
    after: async () => { await ev(`(function(){var d=document.getElementById("gl-dlg");if(d&&d.open)d.close();return true})()`); } },
  { id: "ship-load", name: "3D: погрузка, готовые заказы в машине", go: async () => { await open("?gl3=1&scn=load"); await tab("shipments"); await waitFor(visible("#sh-load canvas"), "3D-машина"); const e = await ev('(function(){var v=ULA.scene3d.get().load.view;for(var i=0;i<12;i++)v.draw();return v.gl.getError()})()'); if (e) throw new Error("WebGL: " + e); await sleep(900); }, see: "#sh-load canvas" },
  { id: "trip-3d", name: "3D: путь заказа в карточке", go: async () => { await open("?gl3=1&scn=peak"); await tab("orders"); await waitFor(visible('#orders [data-id] [data-act="open"]'), "заказы"); await click('#orders [data-id] [data-act="open"]'); await waitFor(visible("#modal-detail.open .w3-trip canvas"), "3D-путь"); const e = await ev('(function(){var v=ULA.scene3d.get().trip.view;for(var i=0;i<12;i++)v.draw();return v.gl.getError()})()'); if (e) throw new Error("WebGL: " + e); await sleep(900); await click(".w3-trip .rd-back"); await waitFor(visible(".w3-trip .w3-one"), "подпись остановки"); }, see: ".w3-trip canvas", after: async () => { await closeModals(); } },
  { id: "profit-3d", name: "3D: прибыль по месяцам, сравнение и убыточные заказы", go: async () => { await tab("analytics"); await waitFor(visible("#an-3d canvas"), "3D-столбы"); const e = await ev('(function(){var v=ULA.scene3d.get().bars.view;for(var i=0;i<12;i++)v.draw();return v.gl.getError()})()'); if (e) throw new Error("WebGL: " + e); await sleep(900); if (!await ev(visible("#an-readout .an-insights li"))) await ev(`(function(){var b=document.querySelectorAll(".an-cols [data-month]");b[b.length-2].click();return true})()`); await waitFor(visible("#an-readout .an-insights li"), "сравнение с прошлым месяцем"); await waitFor(visible("#an-readout .an-att"), "убыточные заказы"); }, see: "#an-3d canvas" },
  { id: "peak-3d", name: "3D: гора целей, цель считается по заказам", go: async () => { await tab("goals"); await click('[data-gl="view"][data-v="goals"]'); await waitFor(visible("#gl-peak3d canvas"), "3D-гора"); const e = await ev('(function(){var v=ULA.scene3d.get().peak.view;for(var i=0;i<12;i++)v.draw();return v.gl.getError()})()'); if (e) throw new Error("WebGL: " + e); await sleep(900); await click('[data-gl="peak"][data-id="pg1"]'); await waitFor("/KGS/.test(document.querySelector('.gl-peak-b p').textContent)", "сумма по заказам"); }, see: "#gl-peak3d canvas" },
  { id: "hero-flat", name: "Игра «Путь к цели»: без 3D", go: async () => { await open("?scn=hero"); await tab("goals"); await waitFor(visible(".hr-flat"), "картинка вместо 3D"); await waitFor("/Ответить клиентам/.test(document.querySelector('.hr-dock h2').textContent)", "дело дня"); }, see: ".hr-dock [data-gl=done]" },
  { id: "hero-3d", name: "Игра «Путь к цели»: герой и камень", go: async () => {
    await open("?gl3=1&scn=hero&n=1"); await tab("goals"); await waitFor(visible("#hr-3d canvas"), "сцена игры");
    // холст не пустой: по центру и внизу нарисована земля, а не прозрачный фон
    const r = await ev(`(function(){var v=ULA.scene3d.get().hero.view,g=v.gl,n=0,p=new Uint8Array(4);v.draw();for(var i=1;i<10;i++){g.readPixels(Math.round(v.el.width*i/10),Math.round(v.el.height*.3),1,1,g.RGBA,g.UNSIGNED_BYTE,p);if(p[3]>200)n++}return {n:n,e:g.getError(),rocks:ULA.scene3d.get().hero.state().rocks}})()`);
    if (r.e || r.n < 9 || r.rocks !== 3) throw new Error("Сцена игры: " + JSON.stringify(r));
    await waitFor("/Место 3/.test(document.querySelector('.hr-lv').textContent)", "шаги из сделанных дел");
  }, see: "#hr-3d canvas" },
  { id: "hero-hit", name: "Игра: дело сделано — камень разбит", go: async () => {
    await click('.hr-dock [data-gl="done"][data-id="ht1"]'); await waitFor(visible("#hr-res"), "вопрос об итоге");
    await ev(`(function(){var i=document.getElementById("hr-res");i.value="Три клиента ответили";i.closest("form").requestSubmit();return true})()`); await waitFor("/Три клиента ответили/.test(document.querySelector('.gr-diary').textContent)", "итог в дневнике перемен");
    await waitFor("/Позвонить на склад/.test(document.querySelector('.hr-dock h2').textContent)", "следующее дело"); if (!(await ev("ULA.scene3d.kit.still()"))) await waitFor("ULA.scene3d.get().hero.state().rocks===2", "герой разбил камень", 20000);
  }, see: ".hr-dock" },
  { id: "hero-grow", name: "Игра: рост по сферам и сравнение с собой", go: async () => { const r = await ev(`(function(){var l=[].map.call(document.querySelectorAll(".gr-sk li"),function(x){return x.textContent});document.querySelector(".gr").scrollIntoView();return {n:l.length,biz:/Уровень 3/.test(l[0]),st:/очки/.test(l[4]),fin:/Уровень 0/.test(l[1]),m:document.querySelectorAll(".gr-mir dl > div").length}})()`); if (r.n !== 6 || !r.biz || !r.st || !r.fin || r.m < 3) throw new Error("Рост по сферам: " + JSON.stringify(r)); }, see: ".gr-mir" },
  { id: "hero-ward", name: "Игра: гардероб", go: async () => { await click('[data-hr="ward"]'); await waitFor(visible(".hr-ward .hr-sw"), "гардероб"); await click('[data-hr="wear"][data-k="skin"][data-v="3"]'); await click('[data-hr="wear"][data-k="hat"][data-v="straw"]'); await waitFor(`JSON.parse(localStorage.getItem("ula_hero_u-owner")).look.hat==="straw"`, "вид сохранён"); await click('[data-hr="wear"][data-k="hat"][data-v="crown"]'); if (await ev(`JSON.parse(localStorage.getItem("ula_hero_u-owner")).look.hat`) !== "straw") throw new Error("Закрытую корону удалось надеть"); }, see: ".hr-ward" },
  { id: "hero-run", name: "Игра: забег", go: async () => { await click('.hr-ward [data-hr="ward"]'); await click('.hr-top [data-hr="play"]'); if (await ev("ULA.scene3d.kit.still()||!!ULA.scene3d.get().hero.view.weak")) return; await waitFor("ULA.scene3d.get().hero.state().run&&!!document.querySelector('.hr-life')", "забег начался"); }, see: "#hr-3d canvas" },
  { id: "hero-camp", name: "Игра: таймер — привал у костра", go: async () => { await ev(`(function(){var b=document.querySelector('[data-hr="stop"]');if(b)b.click();return true})()`); await click('.hr-dock [data-gl="timer-task"]'); await waitFor("ULA.scene3d.get().hero.state().st==='sit'&&!!document.querySelector('.hr-clock')", "герой у костра"); await ev(`(document.querySelector('.hr-dock [data-gl="timer"]').click(),true)`); await ev("(localStorage.removeItem('ula_goals_timer'),localStorage.removeItem('ula_hero_u-owner'),true)"); }, see: "#hr-3d canvas" },
  { id: "hero-step", name: "Игра: задание в жизни попадает в дела дня", go: async () => {
    await open("?gl3=1&scn=hero1&n=2"); await tab("goals"); await waitFor(visible(".gr-step"), "задание в жизни");
    const a = await ev("document.querySelector('.gr-step h3').textContent"); await click('[data-hr="other"]'); const b = await ev("document.querySelector('.gr-step h3').textContent"); if (a === b) throw new Error("«Другое» не меняет задание");
    await click('[data-hr="take"]'); await waitFor(`document.querySelector(".gr-step h3").textContent!==${JSON.stringify(b)}&&document.getElementById("hr-under").parentNode.parentNode.textContent.split(${JSON.stringify(b)}).length>1`, "дело добавлено в фокус дня");
  }, see: ".gr-step" },
  { id: "over-3d", name: "3D не вылезает поверх меню, помощника и других вкладок", go: async () => {
    await open("?gl3=1&scn=peak&n=over"); await ev("window.__w3=[];var cw=console.warn;console.warn=function(a){if(a==='3D')window.__w3.push(String(arguments[1]));cw.apply(console,arguments)};true");
    // всё, что видно по сетке точек внутри окна или меню, не должно принадлежать 3D-сцене
    const leak = (box) => ev(`(function(){var r=document.querySelector(${JSON.stringify(box)}).getBoundingClientRect(),n=0;for(var x=r.left+8;x<r.right-4;x+=16)for(var y=Math.max(4,r.top+8);y<Math.min(innerHeight-4,r.bottom-4);y+=16){var e=document.elementFromPoint(x,y);if(e&&e.closest(".w3"))n++}return n})()`);
    const calm = () => waitFor("document.getAnimations().filter(function(x){return x.playState==='running'&&isFinite(x.effect&&x.effect.getComputedTiming().endTime)}).length===0", "анимации закончились", 6000).catch(() => {});
    const phone = await ev("innerWidth<760");
    for (const [tb, sel] of [["shipments", "#sh-load"], ["analytics", "#an-3d"], ["goals", "#hr-3d"]]) {
      await tab(tb); await waitFor(visible(sel + " canvas"), "3D в разделе " + tb); await ev(`(document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:"center"}),true)`); await sleep(500);
      if (phone) { await click("#bn-more"); await waitFor(visible("#section-menu"), "шторка"); await calm(); const n = await leak("#section-menu"); if (n) throw new Error("3D поверх меню в разделе " + tb + ": " + n); await click("#sheet-close"); await calm(); }
      await click("#jv-btn"); await waitFor(visible("#modal-jarvis.open"), "помощник"); await calm(); const k = await leak("#modal-jarvis .modal, #modal-jarvis > *"); if (k) throw new Error("3D поверх помощника в разделе " + tb + ": " + k); await closeModals(); await calm();
    }
    await ev("(ULA.core.openDetail(ULA.core.state.orders[4].id),true)"); await waitFor(visible("#modal-detail.open .w3-trip canvas"), "3D-путь в заказе"); await closeModals(); await calm();
    for (let i = 0; i < 2; i++) for (const tb of ["home", "orders", "shipments", "clients", "analytics", "debts", "goals", "home"]) {
      await tab(tb); await sleep(350);
      const bad = await ev("[].filter.call(document.querySelectorAll('.w3'),function(e){var r=e.getBoundingClientRect(),s=e.closest('section[id^=tab-],[data-panel],.tab-panel');return r.width>0&&s&&s.classList.contains('hidden')}).length");
      if (bad) throw new Error("3D осталось от прошлой вкладки в разделе " + tb);
    }
    const w = await ev("window.__w3.join(' | ')"), lost = await ev("Object.keys(ULA.scene3d.get()).filter(function(k){var v=ULA.scene3d.get()[k];return v&&v.view.gl.isContextLost()}).join()");
    if (w || lost) throw new Error("ошибки 3D: " + w + " " + lost);
  }, see: "#home-route", after: closeModals },
  { id: "goal-number", name: "Мои цели: считать само по заказам", go: async () => { await tab("goals"); await click('[data-gl="view"][data-v="goals"]'); await click('.gl-goal [data-gl="edit-goal"][data-id="pg1"]'); await waitFor(visible("#gl-dlg[open] #glg-target"), "поле «Сколько нужно»"); }, see: "#glg-target" },
  { id: "fmap-form", name: "Карта фабрик: окно новой фабрики", go: async () => {
      await open("?scn=fmadmin"); await tab("fmap");
      // карта загрузилась целиком: списки городов заполнены, кнопка «+» видна (на медленной машине это не сразу)
      await waitFor(`${visible("fm:#addHere")} && ${one('fm:#factoryForm select[name="city"]')}.options.length > 1 && !!ULA.fmap.app().debug().map`, "карта загрузилась", 20000);
      await click("fm:#addHere");
      await waitFor(visible('fm:#factoryDialog[open] #smartText'), "окно новой фабрики");
      // вставили сообщение целиком — поля, город и район заполнились сами
      await ev(`(() => { const r = document.querySelector(".fmap-host").shadowRoot, t = r.querySelector("#smartText"); t.value = "东莞市恒达毛织有限公司 地址：广东省东莞市大朗镇富民路18号 联系人：王经理 138 0013 8000（微信同号）"; t.oninput({ target: t }); return true; })()`);
      await waitFor(visible("fm:#smartGot.ok"), "сообщение разобрано");
      const f = await ev(`(() => { const e = document.querySelector(".fmap-host").shadowRoot.querySelector("#factoryForm").elements; return [e.company_cn.value, e.address_cn.value, e.city.value, /13800138000/.test(e.contact.value), !!e.product.value].join("|"); })()`);
      if (f !== "东莞市恒达毛织有限公司|广东省东莞市大朗镇富民路18号|dongguan|true|true") throw new Error("поля заполнились неверно: " + f); },
    see: "fm:#factoryDialog[open] .form-actions",
    after: async () => { await ev("(ULA.fmap.back(),true)"); if (await ev(visible("fm:#factoryDialog[open]"))) throw new Error("«назад» не закрыл окно фабрики"); } },
  { id: "fmap-places", name: "Карта фабрик: полезные места", go: async () => {
      await click('fm:#tabbar [data-page="more"]'); await click('fm:#more [data-id="places"]');
      await waitFor(visible("fm:#places.active #placeKinds .kind-chip"), "вкладка «Места»"); },
    see: "fm:#places .empty-places" },
  { id: "fmap-place-form", name: "Карта фабрик: окно нового места", go: async () => {
      await click("fm:#addPlace");
      await waitFor(visible('fm:#placeDialog[open] #placeKindSeg input[value="hotel"]'), "окно нового места"); },
    see: "fm:#placeDialog[open] .add-photo",
    after: async () => { await ev("(ULA.fmap.back(),ULA.fmap.back(),true)"); if (!await ev(visible("fm:#mapScreen"))) throw new Error("«назад» не вернул на карту"); } },
  // объёмный Китай: фабрики стоят столбиками, поиск подводит камеру, город открывает улицы, «назад» возвращает; в другие разделы карта не лезет
  { id: "fmap-3d", name: "Карта фабрик: объёмный Китай", go: async () => {
      await open("?gl3=1&scn=fmfull"); await ev("window.__w3=[];var cw=console.warn;console.warn=function(a){if(a==='3D')window.__w3.push(String(arguments[1]));cw.apply(console,arguments)};true");
      await tab("fmap"); await waitFor(`${visible("fm:#scene3d canvas")} && ${one("fm:.m3-tag.hot:not(.off)")}`, "3D-карта с фабриками", 25000); }, see: "fm:.m3-tag.hot:not(.off)" },
  { id: "fmap-find", name: "Карта фабрик: поиск товара на 3D", go: async () => {
      await ev(`document.querySelector(".fmap-host").shadowRoot.querySelectorAll('[data-action="find"][data-id="shoes"]').forEach((b) => { if (b.offsetWidth && !window.__f) { window.__f = 1; b.click(); } }), true`);
      await waitFor(`${one("fm:.m3-tag.hot:not(.off)")} && ${one("fm:#globalSearch")}.value && ${one("fm:.m3-tags")}.querySelectorAll(".m3-tag:not(.prov)").length < 9`, "на карте только города с обувью"); }, see: "fm:#scene3d",
    after: async () => { await ev("(ULA.fmap.back(),true)"); await waitFor(`${one("fm:.m3-tags")}.querySelectorAll(".m3-tag:not(.prov)").length > 12`, "снова все города"); } },
  { id: "fmap-rail", name: "Карта фабрик: лента городов ведёт карту", go: async () => {
      if (await ev("innerWidth") > 800) return;   // лента — только на телефоне, на компьютере список сбоку
      await ev(`(() => { const l = document.querySelector(".fmap-host").shadowRoot.querySelector("#railList"); l.dispatchEvent(new Event("touchstart")); l.scrollLeft = 600; return true; })()`);
      await waitFor(`${one("fm:.rcard.on")} && ${one("fm:.m3-tag.sel:not(.off)")}`, "город из ленты загорелся на карте"); }, see: "fm:#tools" },
  { id: "fmap-trip", name: "Карта фабрик: поездка и маршрут", go: async () => {
      await click('fm:#tabbar [data-page="trips"]'); await click('fm:#tripAdd [data-id="guangzhou"]'); await waitFor(`${one('fm:[data-n="trips"]')}.textContent === "3"`, "три фабрики в поездке");
      await click('fm:#tripAdd [data-id="dongguan"]'); await waitFor(`${one('fm:[data-n="trips"]')}.textContent === "4"`, "четыре остановки"); }, see: "fm:#tripList .stop",
    after: async () => {
      await click("fm:#showVisits"); await waitFor(`${visible("fm:#leafletMap")} && ${one("fm:#leafletMap")}.querySelectorAll(".factory-pin").length === 4`, "маршрут из четырёх точек", 12000);
      await click('fm:#backBtn'); await waitFor("ULA.fmap.app().debug().shown3", "карта страны вернулась"); } },
  { id: "fmap-lang", name: "Карта фабрик: язык меняется сразу", go: async () => {
      await ev(`(setLang("en", () => ULA.fmap.onLang()), true)`);
      await waitFor(`${one('fm:#tabbar [data-page="trips"] [data-t]')}?.textContent === "Trip"`, "карта на английском"); }, see: "fm:#tools",
    after: async () => { await ev(`(setLang("ru", () => ULA.fmap.onLang()), true)`); await waitFor(`${one('fm:#tabbar [data-page="trips"] [data-t]')}?.textContent === "Поездка" && ULA.fmap.app()?.debug().shown3`, "карта снова на русском", 12000); } },
  { id: "fmap-bring", name: "Карта фабрик: поставщики на карту", go: async () => {
      const bring = (await ev("innerWidth")) > 800 ? 'fm:#contextPanel [data-action="bring"]' : 'fm:#railList [data-action="bring"]';
      await waitFor(visible(bring), "кнопка «Перенести поставщиков»"); await click(bring);
      await waitFor(`!${one(bring)} && ${one('fm:[data-n="factories"]')}.textContent === "7"`, "поставщик на карте"); }, see: "fm:#toast" },
  { id: "fmap-city", name: "Карта фабрик: улицы города", go: async () => {
      await ev("(ULA.fmap.app().debug().S3.view.wake(),true)"); await click('fm:.m3-tag.hot');
      await waitFor(`ULA.fmap.app().debug().nav.level === "city" && !ULA.fmap.app().debug().shown3 && ${visible("fm:#leafletMap")}`, "улицы города", 12000); }, see: "fm:#backText",
    after: async () => {
      await ev("(ULA.fmap.back(),true)"); await waitFor("ULA.fmap.app().debug().shown3", "объёмный Китай вернулся");
      await tab("orders"); if (await ev("document.querySelector('.fmap-host').getBoundingClientRect().width")) throw new Error("карта видна поверх «Заказов»");
      const t = Date.now(); await tab("fmap"); if (!await ev(visible("fm:#scene3d canvas")) || Date.now() - t > 3000) throw new Error("второй раз карта открывается не сразу");
      const w = await ev("window.__w3.join(' | ')"); if (w || await ev("ULA.fmap.app().debug().S3.view.gl.isContextLost()")) throw new Error("ошибки 3D на карте: " + w);
    } },
  { id: "fmap-early", name: "Карта фабрик: открыта до конца загрузки — не выкидывает на «Сегодня»", go: async () => {
      await open("?scn=fmfull"); await tab("fmap"); await waitFor("ULA.core.state.orders.length > 0 && !!ULA.fmap.app() && !!ULA.fmap.app().debug().map", "всё загрузилось", 20000); await sleep(1200);
      if (await ev("ULA.core.state.tab") !== "fmap") throw new Error("после загрузки выкинуло в другой раздел"); }, see: "fm:#tabbar" },
  { id: "fmap-old", name: "Карта фабрик: старый адрес ведёт в раздел", go: async () => {
      events.length = 0; await cdp("Page.navigate", { url: BASE.replace("/index.html", "/factory-map/index.html") + "?scn=veteran" });
      await waitFor(visible("fm:#globalSearch"), "раздел открылся со старого адреса", 20000); }, see: "fm:#tabbar" },
  // «Помощник ULA»: окно, ответ с действием (откроет «Долги»), страница клиента
  { id: "jv-open", name: "Помощник ULA: окно", go: async () => { await open("?scn=veteran"); await waitFor(visible("#jv-btn"), "кнопка помощника"); await click("#jv-btn"); await waitFor(visible("#modal-jarvis.open #jv-chips .jv-chip"), "окно помощника"); }, see: "#modal-jarvis" },
  { id: "jv-view", name: "Помощник ULA: ответ с панелью цифр", go: async () => { await click('#jv-chips [data-jv-ask]:nth-child(3)'); await waitFor(visible("#jv-view .jvv-tiles"), "панель прибыли"); }, see: "#jv-view" },
  { id: "jv-answer", name: "Помощник ULA: ответ и действие", go: async () => { await ev(`(function(){var i=document.getElementById("jv-input");i.value="Кто мне должен больше всех?";document.getElementById("jv-form").requestSubmit();return true})()`); await waitFor(visible("#jv-act .jv-act"), "ответ с действием"); }, see: "#modal-jarvis", after: async () => { await waitFor(visible("#tab-debts"), "помощник открыл «Долги»", 6000); } },
  // после команды окно сменяет живая линия; следующая команда выполняется прямо из раздела, экран помощнику известен
  { id: "jv-line", name: "Помощник ULA: живая линия в разделе", go: async () => { await tab("orders"); await waitFor(visible("#jv-line .jvl-text"), "живая линия"); }, see: "#jv-line" },
  { id: "jv-line-order", name: "Помощник ULA: вторая команда открывает заказ", go: async () => {
      await click("#jv-line .jvl-more"); await waitFor(visible("#modal-jarvis.open #jv-input"), "большое окно из линии");
      await ev(`(function(){var i=document.getElementById("jv-input");i.value="Открой первый заказ";document.getElementById("jv-form").requestSubmit();return true})()`);
      await waitFor(visible("#modal-detail.open #detail-body .detail"), "карточка заказа по второй команде", 6000);
      await waitFor(visible("#jv-line .jvl-text"), "линия поверх заказа"); },
    see: "#modal-detail", after: async () => { await click("#jv-line .jvl-x"); await closeModals(); } },
  // несколько дел из одной фразы: карточка, запись в «базу», отмена
  { id: "jv-steps", name: "Помощник ULA: список дел «было → станет»", go: async () => {
      await open("?scn=veteran"); await waitFor(visible("#jv-btn"), "кнопка помощника"); await click("#jv-btn"); await waitFor(visible("#modal-jarvis.open #jv-input"), "окно");
      await ev(`(function(){window.__o=function(){return ULA.core.state.orders.filter(function(o){return o.order_number==="CN-2"})[0]};window.__was=[__o().paid_amount,__o().weight_kg];var i=document.getElementById("jv-input");i.value="три дела";document.getElementById("jv-form").requestSubmit();return true})()`);
      await waitFor(visible("#jv-act .jv-do .jvd-main"), "карточка дел");
      if (await ev('document.querySelectorAll("#jv-act .jvd-row").length') !== 5) throw new Error("в карточке не пять дел");
      if (await ev("__o().paid_amount!==__was[0]")) throw new Error("записано без подтверждения");
    }, see: "#modal-jarvis" },
  { id: "jv-steps-done", name: "Помощник ULA: дела записаны одним нажатием", go: async () => {
      await click("#jv-act .jvd-pick .jv-act-btn"); await click("#jv-act .jvd-main");
      await waitFor('/записал дел: 4/.test(document.getElementById("jv-cap").textContent)', "все четыре записаны", 6000);
      if (await ev("Number(__o().paid_amount)!==Number(__was[0])+500||Number(__o().weight_kg)!==12.5")) throw new Error("в заказе не те числа: " + await ev("__o().paid_amount+' / '+__o().weight_kg"));
    }, see: "#modal-jarvis", after: async () => {
      await click("#jv-act .jvd-foot .jv-act-btn"); await waitFor('/Вернул как было/.test(document.getElementById("jv-cap").textContent)', "отмена", 6000);
      if (await ev("Number(__o().paid_amount)!==Number(__was[0])||Number(__o().weight_kg)!==Number(__was[1])")) throw new Error("«Вернуть как было» вернуло не всё");
      // «да» вместо нажатия
      await ev(`(function(){var i=document.getElementById("jv-input");i.value="принёс";document.getElementById("jv-form").requestSubmit();return true})()`); await waitFor(visible("#jv-act .jvd-main"), "одно дело карточкой");
      await ev(`(function(){var i=document.getElementById("jv-input");i.value="Да!";document.getElementById("jv-form").requestSubmit();return true})()`);
      await waitFor("Number(__o().paid_amount)===Number(__was[0])+500", "«да» записало оплату", 6000); await closeModals(); } },
  { id: "jv-mic-sleep", name: "Помощник ULA: микрофон уснул — просыпается, вопрос доходит", go: async () => {
      await open("?scn=veteran&mic=1"); await waitFor(visible("#jv-btn"), "кнопка помощника"); await click("#jv-btn"); await waitFor(visible("#modal-jarvis.open"), "окно");
      await click("#jv-wake"); await waitFor("ULA.ear.on()", "«Ула» включена");
      await ev("__mic.ok=false"); await sleep(1700);   // iPhone усыпил звук
      await ev("__mic.ok=true"); await click("#jv-mic"); await waitFor('document.getElementById("jv-stage").getAttribute("data-st")==="listen"', "слушает после пробуждения", 4000);
      if (await ev("__mic.live") !== 1) throw new Error("открыто микрофонов: " + await ev("__mic.live"));
      await ev("__mic.loud=1"); await sleep(900); await ev("__mic.loud=0");
      await waitFor('document.getElementById("jv-stage").getAttribute("data-st")==="think"||document.getElementById("jv-stage").getAttribute("data-st")==="speak"||document.querySelectorAll("#jv-log > *").length>0', "вопрос ушёл на сервер", 6000);
    }, see: "#modal-jarvis" },
  { id: "jv-mic-dead", name: "Помощник ULA: микрофон молчит — говорит об этом, а не ждёт вечно", go: async () => {
      await open("?scn=veteran&mic=1"); await waitFor(visible("#jv-btn"), "кнопка помощника"); await click("#jv-btn"); await waitFor(visible("#modal-jarvis.open"), "окно");
      await ev("ULA.ear.start();ULA.ear.stop();ULA.jarvis.setWakeFlag(false)"); await sleep(400); if (await ev("ULA.ear.on()||__mic.live>0")) throw new Error("«ухо» включилось после выключения"); await ev("__mic.ok=false"); await click("#jv-mic"); await sleep(400);
      if (await ev('document.getElementById("jv-stage").getAttribute("data-st")==="listen"')) throw new Error("пишет «Говорите», хотя звука нет");
      await waitFor('document.getElementById("jv-stage").getAttribute("data-st")==="idle"&&/молчит/.test(document.body.textContent)', "сообщение о микрофоне", 6000);
      await ev("__mic.ok=true;ULA.ear.start()"); await waitFor("ULA.ear.on()", "«Ула» включена"); await ev("__mic.ok=false"); await sleep(1700); await click("#jv-mic");
      await waitFor('document.getElementById("jv-stage").getAttribute("data-st")==="idle"&&!ULA.ear.on()', "«Ула» честно выключилась", 7000);
    }, see: "#modal-jarvis", after: closeModals },
  { id: "jv-voice", name: "Помощник ULA: ответ слышно — iPhone, уснувший канал, немой проигрыватель", go: async () => {
      const say = async (n, what) => { await ev(`(function(){var i=document.getElementById("jv-input");i.value="прибыль";document.getElementById("jv-form").requestSubmit();return true})()`); await waitFor(n, what, 7000); await sleep(950); };
      const start = async (q) => { await open("?scn=veteran&mic=1&voice=1" + q); await waitFor(visible("#jv-btn"), "кнопка помощника"); await click("#jv-btn"); await waitFor(visible("#modal-jarvis.open"), "окно"); await ev("localStorage.setItem('ula_jv_voice','1');ULA.ear.stop();ULA.jarvis.setWakeFlag(false)"); await sleep(300); };
      await start("&ios=1"); await say("__voice.out.length===1", "голос на iPhone");
      let v = await ev("__voice"); if (v.routed || v.out[0].mute) throw new Error("на iPhone голос идёт через канал, который микрофон усыпляет"); if (v.out[0].ses !== "playback") throw new Error("на iPhone не включён громкий режим: " + v.out[0].ses);
      await ev("ULA.jarvis.setWakeFlag(true);ULA.ear.start()"); await waitFor("ULA.ear.on()", "«Ула» включена"); await say("__voice.out.length===2", "голос при включённой «Ула»"); if (await ev("__voice.out[1].ses") !== "play-and-record" || await ev("__mic.live") !== 1) throw new Error("ответ при включённой «Ула» отключает микрофон"); await ev("ULA.ear.stop();ULA.jarvis.setWakeFlag(false)");
      await click("#jv-mic"); await sleep(300); if (await ev("__voice.ses.type") !== "auto") throw new Error("перед микрофоном режим звука не вернули");
      await start(""); await say("__voice.out.length===1", "голос на компьютере"); await ev("__mic.ok=false");
      await ev("(function(){AudioContext.prototype.resume=function(){this.state='suspended';return Promise.resolve()}})()"); await say("__voice.out.length===2", "второй ответ");
      v = await ev("__voice"); if (v.out[1].mute) throw new Error("канал уснул — второй ответ немой");
      await ev("__voice.stuck=true"); await say("__voice.said>0", "проигрыватель молчит — говорит голос браузера");
    }, see: "#modal-jarvis", after: closeModals },
  { id: "jv-client", name: "Помощник ULA: страница клиента", go: async () => { await open("?scn=cab&order=f" + "1".padStart(31, "0")); await waitFor(visible("#jv-fab"), "кнопка помощника у клиента"); await click("#jv-fab"); await waitFor(visible("#modal-jarvis.open #jv-chips .jv-chip"), "окно помощника у клиента"); }, see: "#modal-jarvis", after: closeModals },
  // Администратор платформы (сценарий admin): байеры, карточка байера, поддержка, аналитика, обмен, новости
  { id: "admin-buyers", name: "Админ: байеры", go: async () => { await open("?scn=admin"); await tab("buyers"); await waitFor(visible("#buyers .buyer-row2"), "список байеров"); }, see: "#tab-buyers" },
  { id: "admin-buyer-card", name: "Админ: карточка байера", go: async () => { await click("#buyers [data-bc-open]"); await waitFor(visible("#modal-buyer.open"), "карточка байера"); }, see: "#modal-buyer", after: closeModals },
  { id: "admin-support", name: "Админ: поддержка", go: async () => { await tab("support"); }, see: "#tab-support" },
  { id: "admin-business", name: "Админ: аналитика кабинетов", go: async () => { await tab("business"); }, see: "#tab-business" },
  { id: "admin-fx", name: "Админ: обмен валюты", go: async () => { await tab("exchange"); }, see: "#tab-exchange" },
  { id: "admin-home", name: "Админ: главная и новости", go: async () => { await tab("home"); }, see: "#tab-home" },
  { id: "public-order", name: "Страница клиента по ссылке", go: async () => { await open("?scn=cab&order=f" + "1".padStart(31, "0")); await waitFor(visible("#view-client"), "страница клиента"); }, see: "#view-client" },
  { id: "public-cabinet", name: "Кабинет клиента", go: async () => { await open("?scn=cab&c=" + "1".repeat(32)); await waitFor(visible("#view-client"), "кабинет клиента"); }, see: "#view-client" },
];

const problems = [], notes = [];
let checked = 0;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

for (const vp of VIEWPORTS) {
  await fetch("http://localhost:" + port + "/__reset?scn=*");   // каждый размер начинает с чистых данных: иначе посылки уже выданы на прошлом
  await cdp("Emulation.setDeviceMetricsOverride", { width: vp.w, height: vp.h, deviceScaleFactor: 1, mobile: vp.phone });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: vp.phone });
  let smallTotal = 0;
  for (const sc of SCREENS) {
    if (sc.phoneOnly && !vp.phone) continue;
    if (SCR && !SCR.split(",").some((x) => sc.id.startsWith(x))) continue;
    const where = vp.name + " · " + sc.name;
    try {
      await sc.go();
      await waitFor(visible(sc.see), "виден блок " + sc.see);
      await sleep(250);   // дорисовка и переходы
      await waitFor("document.getAnimations().filter(function(x){return x.playState==='running'&&x.constructor.name==='CSSTransition'}).length===0", "переходы закончились", 1200).catch(() => {});   // уезжающий экран ещё «виден» последние кадры
      const m = await ev(MEASURE);
      checked++;
      const errs = events.filter((e) => e.method === "Runtime.exceptionThrown").map((e) => (e.params.exceptionDetails.exception && e.params.exceptionDetails.exception.description || e.params.exceptionDetails.text).split("\n")[0])
        .concat(events.filter((e) => e.method === "Runtime.consoleAPICalled" && e.params.type === "error").map((e) => "console.error: " + e.params.args.map((a) => a.value || a.description || "").join(" ").slice(0, 160)))
        .concat(events.filter((e) => e.method === "Log.entryAdded" && e.params.entry.level === "error" && !/favicon/.test(e.params.entry.url || "")).map((e) => "ошибка загрузки: " + e.params.entry.text.slice(0, 120) + " " + (e.params.entry.url || "")));
      events.length = 0;
      [...new Set(errs)].forEach((x) => problems.push(where + " — " + x));
      if (m.overflow > 1) problems.push(where + " — страница шире экрана на " + m.overflow + " px" + (m.wide.length ? ": " + m.wide.join(", ") : ""));
      if (m.nameless.length) problems.push(where + " — кнопки без названия: " + [...new Set(m.nameless)].slice(0, 5).join(", "));
      if (m.keys.length) problems.push(where + " — вместо текста виден ключ фразы: " + [...new Set(m.keys)].slice(0, 5).join(", "));
      if (vp.phone && m.tiny.length) problems.push(where + " — кнопки меньше 24 px: " + [...new Set(m.tiny)].slice(0, 5).join(", "));
      if (vp.phone) { smallTotal += m.small; if (VERBOSE && m.small) notes.push(where + " — кнопок меньше 44 px: " + m.small + " (" + [...new Set(m.smallList)].slice(0, 12).join(", ") + ")"); }
      // замер — после того как окна и переходы доиграли, иначе полупрозрачный текст посчитается бледным
      if (AUDIT) await waitFor("document.getAnimations().filter(function(x){return x.playState==='running'&&isFinite(x.effect&&x.effect.getComputedTiming().endTime)}).length===0", "анимации закончились", 1500).catch(() => {});
      if (AUDIT) { const a = await ev(AUDIT_JS); a.screen = sc.id; a.name = sc.name; a.vp = vp.id; audit.push(a); }
      if (SHOTS) {
        let opt = { format: "png" };
        if (FULL) { const lm = await cdp("Page.getLayoutMetrics"); const h = Math.min(6000, Math.ceil(lm.cssContentSize.height)); opt = { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: vp.w, height: h, scale: 1 } }; }
        const shot = await cdp("Page.captureScreenshot", opt);
        fs.writeFileSync(path.join(SHOTS, vp.id + "-" + sc.id + ".png"), Buffer.from(shot.data, "base64"));
      }
      const lay = await ev(LAYERS);
      if (lay.length) problems.push(where + " — лежит поверх меню или окна: " + lay.join(", "));
    } catch (e) {
      problems.push(where + " — " + e.message.split("\n")[0]);
      events.length = 0;
    }
    try { if (sc.after) await sc.after(); } catch (e) { problems.push(where + " — не закрылось: " + e.message.split("\n")[0]); }
  }
  console.log("   " + (problems.some((p) => p.startsWith(vp.name)) ? "✗" : "✓") + " " + vp.name + (vp.phone ? " (кнопок меньше 44 px: " + smallTotal + ")" : ""));
}

try { ws.close(); } catch (e) { /* ignore */ }
if (AUDIT) { fs.writeFileSync(AUDIT, JSON.stringify(audit, null, 1)); console.log("   разбор интерфейса: " + AUDIT + " (" + audit.length + " экранов)"); }
if (notes.length) console.log(notes.map((n) => "   · " + n).join("\n"));
if (problems.length) {
  console.error("❌ Экраны: найдено проблем — " + problems.length + "\n  • " + problems.join("\n  • "));
  process.exit(1);
}
console.log("🎉 Экраны: проверено " + checked + " (" + VIEWPORTS.map((v) => v.id).join(", ") + " px) — ошибок нет" + (SHOTS ? ". Снимки: " + SHOTS : ""));
process.exit(0);
