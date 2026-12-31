// =====================================================
// ULA FACTORY — игра «Путь к цели» (раздел «Мои цели» → «Сегодня»): правила, экран управления, гардероб, звуки.
//
// Двигают героя настоящие дела, отдельно ничего отмечать не надо:
//   сделанное дело = 10 шагов, минута в фокусе = 1 шаг, достигнутая цель = 50 шагов.
//   Дела дня (до трёх) — каменные лентяи на дороге; отметили дело — герой разбивает камень. Все три — сундук.
//   Идёт таймер — герой сидит у костра. Шаги открывают новые места, а места — одежду и спутников.
//   Забег открывается, когда сегодня сделано хотя бы одно дело.
// Рост человека (шесть сфер, задание дня, итог дела, сравнение с собой) — js/growth.js. Чем больше настоящих дел, тем взрослее герой.
// Шаги считаются из дел в базе. На устройстве лежат только вид героя, рекорд забега и звук (ula_hero_<кто>).
// U.hero.html() → разметка, U.hero.view(d) → нарисовать, U.hero.click(кнопка) — нажатие data-hr. Мир — js/heroworld.js.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core, esc = c.esc, HK = U.heroKit;
  var NEED = [0, 60, 160, 320, 560, 900, 1400], LAP = 600;   // сколько шагов до каждого места; дальше — новый круг
  var OPEN = { hat: { none: 0, cap: 0, straw: 1, beanie: 2, phones: 4, crown: 6 }, coat: { red: 0, green: 0, white: 3, black: 5 }, pet: { "": 0, panda: 1, leopard: 3, dragon: 5 } };
  var DOT = { red: "#D2233C", green: "#2F9468", white: "#F6F0E8", black: "#454043" };
  var D = null, L = null, uid = null, F = { ward: false, ban: null, banT: 0, race: null, over: null, ask: null, shift: 0, diary: false }, timer = 0;

  // ---------- память устройства ----------
  function load(id) {
    uid = id; try { L = JSON.parse(localStorage.getItem("ula_hero_" + id)); } catch (e) { L = null; }
    if (!L || typeof L !== "object") L = {};
    L.look = Object.assign({ hat: "cap", coat: "red", skin: 1, hair: 0, girl: false, pet: "" }, L.look); L.max = Number(L.max) || 0; L.best = Number(L.best) || 0;
  }
  function save() { try { localStorage.setItem("ula_hero_" + uid, JSON.stringify(L)); } catch (e) { /* память устройства закрыта */ } }

  // ---------- шаги и места ----------
  function level(n) { var i = 0; while (i < 6 && n >= NEED[i + 1]) i++; return i < 6 ? i : 6 + Math.floor((n - NEED[6]) / LAP); }
  function need(l) { return l < 7 ? NEED[l] : NEED[6] + (l - 6) * LAP; }
  function place(l) { return t("hg_p" + (l % 7)); }
  function gifts(l) { var out = []; ["hat", "coat", "pet"].forEach(function (k) { Object.keys(OPEN[k]).forEach(function (n) { if (OPEN[k][n] === l && l) out.push(t("hg_" + k + "_" + n)); }); }); return out; }
  function look() { var o = Object.assign({}, L.look); ["hat", "coat", "pet"].forEach(function (k) { if (!(o[k] in OPEN[k]) || OPEN[k][o[k]] > D.level) o[k] = k === "hat" ? "cap" : k === "coat" ? "red" : ""; }); o.grow = D.g.grow; o.traits = U.growth.traits(D.g); return o; }

  // ---------- звуки: всё синтезом, без файлов ----------
  var A = null;
  function tone(f, at, len, vol, type, to) { var o = A.createOscillator(), g = A.createGain(), s = A.currentTime + at; o.type = type || "sine"; o.frequency.setValueAtTime(f, s); if (to) o.frequency.exponentialRampToValueAtTime(to, s + len); g.gain.setValueAtTime(.0001, s); g.gain.exponentialRampToValueAtTime(vol, s + .012); g.gain.exponentialRampToValueAtTime(.0001, s + len); o.connect(g); g.connect(A.destination); o.start(s); o.stop(s + len + .02); }
  function noise(at, len, vol, f) { var n = Math.floor(A.sampleRate * len), b = A.createBuffer(1, n, A.sampleRate), d = b.getChannelData(0), s = A.createBufferSource(), q = A.createBiquadFilter(), g = A.createGain(); for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2); s.buffer = b; q.type = "lowpass"; q.frequency.value = f; g.gain.value = vol; s.connect(q); q.connect(g); g.connect(A.destination); s.start(A.currentTime + at); }
  function sound(k) {
    if (L.mute || !A || A.state !== "running") return;
    try {
      if (k === "hit") { noise(0, .34, .5, 900); tone(130, 0, .22, .3, "triangle", 46); [784, 1047, 1319].forEach(function (f, i) { tone(f, .12 + i * .07, .2, .09); }); }
      else if (k === "coin") { tone(1175, 0, .07, .07, "square"); tone(1568, .06, .16, .06, "square"); }
      else if (k === "jump") tone(330, 0, .16, .09, "triangle", 720);
      else if (k === "bump") { noise(0, .2, .45, 500); tone(190, 0, .24, .16, "sawtooth", 70); }
      else if (k === "win") [523, 659, 784, 1047, 1319].forEach(function (f, i) { tone(f, i * .1, .42, .1, "triangle"); });
      else tone(620, 0, .1, .06, "triangle", 880);
    } catch (e) { /* звук занят */ }
  }
  function ears() { try { A = A || new (window.AudioContext || window.webkitAudioContext)(); U.wakeSound(A, function () { A = null; }); } catch (e) { A = null; } }

  // ---------- экран ----------
  function scene() { var m = U.scene3d && U.scene3d.get().hero; return m && document.getElementById("hr-3d") && document.getElementById("hr-3d").contains(m.el) ? m : null; }
  function html() { return '<section class="hr" id="hr" aria-label="' + esc(t("hg_name")) + '"><div class="hr-stage"><div id="hr-3d"></div><div id="hr-hud"></div></div><div id="hr-under"></div></section>'; }
  function btn(k, icon, label, cls, extra) { return '<button type="button" class="hr-ic' + (cls ? " " + cls : "") + '" data-hr="' + k + '" aria-label="' + esc(label) + '" title="' + esc(label) + '"' + (extra || "") + ">" + U.icon(icon, 22) + "</button>"; }
  function banner(h, p, ms) { F.ban = { h: h, p: p }; clearTimeout(F.banT); F.banT = setTimeout(function () { F.ban = null; paint(); }, ms || 5200); paint(); }
  function pop(s) { var b = document.querySelector("#hr .hr-stage"); if (!b) return; var e = document.createElement("span"); e.className = "hr-pop"; e.setAttribute("aria-hidden", "true"); e.textContent = s; b.appendChild(e); setTimeout(function () { e.remove(); }, 1500); }

  function hud() {
    var l = D.level, a = need(l), b = need(l + 1), k = Math.max(0, Math.min(100, Math.round((D.xp - a) / (b - a) * 100)));
    if (F.race) {
      var h = ""; for (var i = 0; i < 3; i++) h += '<i class="' + (i < F.race.life ? "on" : "") + '">♥</i>';
      return '<div class="hr-top"><div class="hr-chip hr-life" role="img" aria-label="' + esc(t("hg_life", { n: F.race.life })) + '">' + h + '</div><span class="hr-sp"></span><div class="hr-chip hr-coins"><u></u><b>' + F.race.coins + "</b></div>" + btn("stop", "x", t("hg_stop")) + "</div>" + (F.race.tip ? '<p class="hr-tip">' + esc(t(D.touch ? "hg_tip_t" : "hg_tip_k")) + "</p>" : "");
    }
    var top = '<div class="hr-top"><div class="hr-chip hr-lv"><small>' + esc(t("hg_place", { n: l + 1 })) + "</small><b>" + esc(place(l)) + '</b><span class="hr-bar" role="img" aria-label="' + esc(t("hg_to", { n: b - D.xp, p: place(l + 1) })) + '"><i style="width:' + k + '%"></i></span><small>' + esc(t("hg_to", { n: b - D.xp, p: place(l + 1) })) + '</small></div><span class="hr-sp"></span>' +
      '<div class="hr-side">' + (D.streak ? '<div class="hr-chip hr-streak" title="' + esc(t("hg_streak", { n: D.streak })) + '"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-4 2-7 2 1 3 2 3 4 1-2 2-5 1-9z" fill="#E8472B"/><path d="M12 12c.4 2 3 3 3 5.4a3 3 0 0 1-6 0c0-2 2-3 3-5.4z" fill="#FFC94D"/></svg><b>' + D.streak + '</b><span class="sr-only">' + esc(t("hg_streak", { n: D.streak })) + "</span></div>" : "") +
      (D.flat ? "" : (D.camp || D.still ? "" : btn("play", D.doneToday ? "play" : "lock", t("hg_run"), D.doneToday ? "go" : "", D.doneToday ? "" : ' aria-disabled="true"')) + btn("ward", "edit", t("hg_ward"), F.ward ? "on" : "", ' aria-pressed="' + F.ward + '"') + btn("mute", L.mute ? "mute" : "volume", t(L.mute ? "hg_snd_on" : "hg_snd_off"))) + "</div></div>";
    if (F.ban) top += '<div class="hr-ban" role="status"><b>' + esc(F.ban.h) + "</b>" + (F.ban.p ? "<span>" + esc(F.ban.p) + "</span>" : "") + "</div>";
    return top + dock();
  }
  function dock() {
    var q = D.quests.filter(function (x) { return !x.done; }), n = D.quests.length, run = D.flat || D.still ? "" : '<button type="button" class="btn hr-run" data-hr="play"' + (D.doneToday ? "" : ' aria-disabled="true"') + ">" + U.icon(D.doneToday ? "play" : "lock", 18) + esc(t("hg_run")) + "</button>";
    if (F.over) return card(t(F.over.rec ? "hg_rec" : "hg_over"), t("hg_res", { c: F.over.coins, m: F.over.far, b: L.best }), '<button type="button" class="btn btn-primary" data-hr="play">' + esc(t("hg_again")) + '</button><button type="button" class="btn" data-hr="close">' + esc(t("hg_back")) + "</button>");
    if (F.ward) return "";
    if (F.ask && !D.camp) return '<form class="hr-dock hr-ask" data-hr-form="ask"><div class="hr-dt"><h2>' + esc(t("gr_ask")) + "</h2><p>" + esc(F.ask.title) + '</p></div><input id="hr-res" class="input" maxlength="200" autocomplete="off" value="' + esc(F.ask.v || "") + '" placeholder="' + esc(t("gr_ask_ph")) + '" aria-label="' + esc(t("gr_ask")) + '"><div class="hr-acts"><button type="submit" class="btn btn-primary">' + esc(t("gr_ask_b")) + '</button><button type="button" class="btn" data-hr="skip">' + esc(t("gr_skip")) + "</button></div></form>";
    if (D.camp) return card(t("hg_camp"), D.campTask || t("hg_camp_d"), '<button type="button" class="btn btn-primary" data-gl="timer">' + esc(t("gl_t_pause")) + "</button>", '<span class="hr-clock" data-hr-clock>' + esc(D.clock) + "</span>");
    if (q.length) return card(q[0].title, t("hg_rock", { n: n - q.length + 1, m: n }), '<button type="button" class="btn btn-primary" data-gl="done" data-id="' + q[0].id + '">' + U.icon("check", 18) + esc(t("hg_done")) + '</button><button type="button" class="btn" data-gl="timer-task" data-id="' + q[0].id + '">' + U.icon("clock", 18) + esc(t("hg_focus", { n: D.dur })) + "</button>");
    if (n) return card(t("hg_all"), t("hg_all_d"), run + (n < 3 ? '<button type="button" class="btn" data-gl="pick">' + esc(t("hg_more")) + "</button>" : ""));
    return card(t("hg_pick"), t("hg_pick_d"), '<button type="button" class="btn btn-primary" data-gl="pick">' + esc(t("hg_pick_b")) + "</button>");
  }
  function card(h, p, acts, side) { return '<div class="hr-dock"><div class="hr-dt"><h2>' + esc(h) + "</h2><p>" + esc(p) + "</p></div>" + (side || "") + '<div class="hr-acts">' + acts + "</div></div>"; }

  function under() {
    if (F.race) return "";
    if (F.ward) return ward();
    return (D.quests.length < 3 ? U.growth.step(D.g, F.shift) : "") + '<ol class="hr-map" aria-label="' + esc(t("hg_map")) + '">' + [0, 1, 2, 3, 4, 5, 6].map(function (i) {
      var lap = Math.floor(D.level / 7) * 7, l = lap + i, on = l === D.level, past = l < D.level, g = gifts(l);
      return '<li class="' + (on ? "on" : past ? "past" : "") + '"' + (on ? ' aria-current="step"' : "") + '><i data-p="' + i + '">' + (past ? U.icon("check", 18) : on ? "" : U.icon("lock", 16)) + "</i><b>" + esc(place(l)) + "</b><small>" + esc(past || on ? (on ? t("hg_here") : t("hg_past")) : t("hg_need", { n: need(l) - D.xp })) + "</small>" + (g.length && !past && !on ? "<small>" + esc(t("hg_gift", { s: g.join(", ") })) + "</small>" : "") + "</li>";
    }).join("") + '</ol><p class="hr-how">' + esc(t("hg_how")) + "</p>" + U.growth.panel(D.g, F.diary);
  }
  function ward() {
    var o = look();
    function row(name, body) { return '<fieldset class="hr-row"><legend>' + esc(t("hg_w_" + name)) + "</legend><div>" + body + "</div></fieldset>"; }
    function sw(k, i, col, lab) { return '<button type="button" class="hr-sw" data-hr="wear" data-k="' + k + '" data-v="' + i + '" aria-pressed="' + (String(o[k]) === String(i)) + '" aria-label="' + esc(lab) + '" title="' + esc(lab) + '"><i style="background:' + col + '"></i></button>'; }
    function chips(k) { return Object.keys(OPEN[k]).map(function (n) { var no = OPEN[k][n] > D.level; return '<button type="button" class="hr-op" data-hr="wear" data-k="' + k + '" data-v="' + n + '" aria-pressed="' + (o[k] === n) + '"' + (no ? ' aria-disabled="true"' : "") + ">" + (no ? U.icon("lock", 16) : k === "coat" ? '<i style="background:' + DOT[n] + '"></i>' : "") + "<span>" + esc(t("hg_" + k + "_" + n)) + (no ? "<small>" + esc(place(OPEN[k][n])) + "</small>" : "") + "</span></button>"; }).join(""); }
    return '<div class="hr-ward"><div class="gl-ph"><h2>' + esc(t("hg_ward")) + '</h2><button type="button" class="btn btn-primary" data-hr="ward">' + esc(t("hg_ready")) + "</button></div>" +
      row("skin", HK.SKINS.map(function (x, i) { return sw("skin", i, x, t("hg_tone", { n: i + 1 })); }).join("")) +
      row("hair", HK.HAIRS.map(function (x, i) { return sw("hair", i, x, t("hg_h" + i)); }).join("") + '<button type="button" class="hr-op" data-hr="wear" data-k="girl" data-v="0" aria-pressed="' + !o.girl + '"><span>' + esc(t("hg_short")) + '</span></button><button type="button" class="hr-op" data-hr="wear" data-k="girl" data-v="1" aria-pressed="' + !!o.girl + '"><span>' + esc(t("hg_braid")) + "</span></button>") +
      row("hat", chips("hat")) + row("coat", chips("coat")) + row("pet", chips("pet")) + "</div>";
  }

  function paint() {
    var h = document.getElementById("hr-hud"), u = document.getElementById("hr-under"), inp = document.getElementById("hr-res"); if (!h || !u || !D) return;
    if (inp && F.ask) F.ask.v = inp.value;
    var ae = document.activeElement, key = ae && (h.contains(ae) || u.contains(ae)) ? ["data-hr", "data-gl", "data-k", "data-v"].map(function (a) { return ae.hasAttribute(a) ? "[" + a + '="' + ae.getAttribute(a) + '"]' : ""; }).join("") || (ae.id ? "#" + ae.id : "") : "";
    var map = u.querySelector(".hr-map"), x = map ? map.scrollLeft : null;
    h.innerHTML = hud(); u.innerHTML = under();
    document.getElementById("hr").classList.toggle("is-race", !!F.race); document.getElementById("hr").classList.toggle("is-ward", F.ward);
    map = u.querySelector(".hr-map"); if (map) { if (x != null) map.scrollLeft = x; else { var on = map.querySelector(".on"); if (on) map.scrollLeft = on.offsetLeft - map.offsetLeft - 20; } }
    if (key) { var b = document.querySelector("#hr " + key); if (b) b.focus({ preventScroll: true }); }
  }
  function on(e, x) {
    if (e === "hit") { sound("hit"); pop("+10"); }
    else if (e === "chest") { sound("win"); banner(t("hg_chest"), t("hg_chest_d")); }
    else if (e === "tap") sound("tap");
    else if (F.race) {
      if (e === "coin") { sound("coin"); F.race.coins = x; var b = document.querySelector("#hr .hr-coins b"); if (b) b.textContent = x; }
      else if (e === "bump") { sound("bump"); F.race.life = x; paint(); }
      else if (e === "over") { F.race = null; F.over = { coins: x.coins, far: x.far, rec: x.coins > L.best }; if (F.over.rec) { L.best = x.coins; save(); } sound("win"); paint(); }
    }
  }
  function push() {
    var el = document.getElementById("hr-3d"); if (!el) return;
    function flat() { D.flat = true; el.innerHTML = '<svg class="hr-flat" viewBox="0 0 400 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><path d="M0 140Q100 96 200 128T400 112V200H0z" fill="#A9C98D"/><path d="M0 178Q120 142 230 160T400 146v18Q300 172 220 178T0 200z" fill="#E3D2C2"/>' + D.quests.map(function (q, i) { return '<circle cx="' + (170 + i * 80) + '" cy="150" r="18" fill="' + (q.done ? "#2F9468" : "#A3978F") + '"/>'; }).join("") + '<circle cx="80" cy="112" r="15" fill="#EDBE95"/><path d="M64 110a16 16 0 0 1 32 0h10v5H64z" fill="#D2233C"/><rect x="66" y="128" width="28" height="34" rx="10" fill="#D2233C"/></svg>'; document.getElementById("hr").classList.add("is-flat"); paint(); }
    var ok = U.scene3d && U.scene3d.mount("hero", el, { uid: uid, region: D.level % 7, look: look(), quests: D.quests, camp: D.camp && !F.race, show: F.ward, label: t("hg_scene", { p: place(D.level) }), on: on }, flat);
    if (!ok) flat();
  }

  function view(d) {
    if (d.uid !== uid) { load(d.uid); F = { ward: false, ban: null, banT: 0, race: null, over: null, ask: null, shift: 0, diary: false }; }
    var xp = Math.max(L.max, d.steps), l; if (xp > L.max) { L.max = xp; save(); }
    var old = D && D.uid === d.uid ? D : null, keep = document.getElementById("hr-res"); if (keep && F.ask) F.ask.v = keep.value;
    l = level(xp); D = Object.assign({}, d, { xp: xp, level: l, g: U.growth.read(Object.assign({ steps: xp }, d.life)) });
    // только что сделали дело дня — спросим, что изменилось; сняли отметку — вопрос уходит
    if (old) d.quests.forEach(function (q) { var was = old.quests.filter(function (o) { return o.id === q.id; })[0]; if (was && !was.done && q.done) F.ask = { id: q.id, title: q.title, v: "" }; else if (F.ask && F.ask.id === q.id && !q.done) F.ask = null; });
    var sk = D.g.skills.map(function (s) { return s.lvl; });
    if (!L.sk) { L.sk = sk; save(); }
    else sk.forEach(function (n, i) { if (n > L.sk[i]) { L.sk[i] = n; save(); setTimeout(function () { sound("win"); banner(t("gr_up", { a: U.growth.areaName(i), n: n }), n === 2 ? t("gr_got", { t: t("gr_t_" + D.g.skills[i].trait) }) : "", 6500); }, 1500); } });
    if (L.seen == null) { L.seen = l; save(); }
    else if (l > L.seen) { var g = []; for (var i = L.seen + 1; i <= l; i++) g = g.concat(gifts(i)); L.seen = l; save(); setTimeout(function () { sound("win"); banner(t("hg_new", { p: place(l) }), g.length ? t("hg_got", { s: g.join(", ") }) : "", 7000); }, 1500); }
    if (d.camp) { F.ward = false; F.over = null; if (F.race) { var s = scene(); if (s) s.stop(); F.race = null; } }
    push(); paint();
    clearInterval(timer); if (d.camp) timer = setInterval(function () { var a = document.getElementById("gl-clock"), b = document.querySelector("[data-hr-clock]"); if (!b) clearInterval(timer); else if (a) b.textContent = a.textContent; }, 500);
  }
  function click(b) {
    var a = b.getAttribute("data-hr"), s = scene(); ears();
    if (a === "ward") { F.ward = !F.ward; F.over = null; push(); paint(); }
    else if (a === "mute") { L.mute = !L.mute; save(); paint(); sound("tap"); }
    else if (a === "wear") {
      var k = b.getAttribute("data-k"), v = b.getAttribute("data-v");
      if (OPEN[k] && OPEN[k][v] > D.level) { c.toast(t("hg_locked", { p: place(OPEN[k][v]) })); return; }
      L.look[k] = k === "girl" ? v === "1" : k === "skin" || k === "hair" ? Number(v) : v; save(); sound("tap"); push(); paint();
    }
    else if (a === "play") {
      if (!D.doneToday) { c.toast(t("hg_run_no")); return; }
      if (!s || !s.play()) { c.toast(t("hg_run_slow")); return; }
      F.over = null; F.ward = false; F.ban = null; F.race = { life: 3, coins: 0, tip: true }; push(); paint(); sound("tap");
      var r = F.race; setTimeout(function () { r.tip = false; if (F.race === r) paint(); }, 4200);
      document.getElementById("hr").scrollIntoView({ block: "start", behavior: "smooth" });
    }
    else if (a === "stop") { if (s) s.stop(); F.race = null; paint(); }
    else if (a === "close") { F.over = null; paint(); }
    else if (a === "skip") { F.ask = null; paint(); }
    else if (a === "other") { F.shift++; paint(); }
    else if (a === "diary") { F.diary = true; paint(); }
    else if (a === "take") { var q = U.growth.challenge(D.g, F.shift); b.disabled = true; D.take(q.text, q.label).then(function (r) { if (r) F.shift++; else b.disabled = false; paint(); }); }
  }
  function submit(f) { var i = f.querySelector("input"), v = i.value.trim(), q = F.ask; if (!q) return; if (!v) { i.focus(); return; } q.v = v; f.querySelector('[type="submit"]').disabled = true; D.result(q.id, v).then(function (r) { if (r) { F.ask = null; c.toast(t("gr_saved")); } paint(); }); }
  // ушли с вкладки во время забега — заканчиваем, чтобы герой не бежал сам
  document.addEventListener("visibilitychange", function () { if (document.hidden && F.race) { var s = scene(); if (s) s.stop(); F.race = null; paint(); } });
  document.addEventListener("pointerdown", function (e) { if (e.target.closest && e.target.closest("#hr, #gl-body")) ears(); }, { passive: true });

  U.hero = { html: html, view: view, click: click, submit: submit, level: level, need: need };
})(window.ULA);
