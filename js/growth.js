// =====================================================
// ULA FACTORY — рост человека и героя (раздел «Мои цели» → «Сегодня», часть игры «Путь к цели»).
//
// Шесть сфер жизни = шесть сторон героя, те же, что у целей: бизнес, финансы, здоровье, семья, учёба, личное.
//   Сфера дела — метка с её названием, иначе сфера цели (или цели выше). Дело +10, минута фокуса +1, достигнутая цель +50.
//   Очки берутся только из настоящих дел в базе. Со 2-го уровня сферы у героя появляется её черта (очки, повязка, сердце…).
// Задание дня — одно дело в жизни для самой забытой сферы; «Беру» кладёт его в фокус дня.
// Итог — одна строка «что изменилось», хранится в заметках дела строкой со звёздочкой: «★ …».
// U.growth.read(данные) → { skills, grow, mirror, diary }; .html(g, вид); .challenge(g, сдвиг). Подключается до js/hero.js.
// =====================================================
(function (U) {
  "use strict";
  var esc = U.core.esc, N = 6;
  var NAMES = ["Бизнес|Финансы|Здоровье|Семья|Учёба|Личное", "Business|Finance|Health|Family|Study|Personal", "事业|财务|健康|家庭|学习|个人", "Kinh doanh|Tài chính|Sức khỏe|Gia đình|Học tập|Cá nhân"].map(function (s) { return s.toLowerCase().split("|"); });
  var COLOR = ["red", "yellow", "green", "pink", "blue", "purple"], TRAIT = ["flag", "pouch", "band", "heart", "glasses", "cape"], ICON = ["store", "wallet", "sun", "users", "file", "target"], MARK = "★ ";
  function index(name) { var s = String(name || "").trim().toLowerCase(), r = -1; if (s) NAMES.forEach(function (a) { var i = a.indexOf(s); if (i >= 0) r = i; }); return r; }
  function areaName(i) { return t("gl_areas").split("|")[i]; }
  function need(l) { return 30 * l * (l + 1) / 2; }   // очков до уровня l: 30, 90, 180, 300…
  function lvl(p) { var l = 0; while (p >= need(l + 1)) l++; return l; }
  function result(x) { var m = String(x.notes || "").split("\n").filter(function (s) { return s.indexOf(MARK) === 0; }); return m.length ? m[m.length - 1].slice(MARK.length) : ""; }
  function day(ts) { var d = new Date(ts); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function back(n) { var d = new Date(); d.setDate(d.getDate() - n); return day(d); }

  // d: { tasks (все известные дела), goals, days {день: минуты}, orders, steps }
  function read(d) {
    var gs = {}, pts = [0, 0, 0, 0, 0, 0], last = ["", "", "", "", "", ""], A = [0, 0], B = [0, 0], days = [{}, {}], from = back(29), prev = back(59);
    d.goals.forEach(function (g) { gs[g.id] = g; });
    function ofGoal(id) { var n = 0, g = gs[id], i; while (g && n++ < 6) { i = index(g.area); if (i >= 0) return i; g = gs[g.parent_id]; } return -1; }
    function area(x) { var i = -1; (Array.isArray(x.labels) ? x.labels : []).forEach(function (l) { var k = index(l && l.n); if (k >= 0 && i < 0) i = k; }); return i >= 0 ? i : ofGoal(x.goal_id); }
    d.tasks.forEach(function (x) {
      var a = area(x), dn = x.col === "done", at = dn && x.done_at ? day(x.done_at) : "";
      if (a >= 0) { pts[a] += (dn ? 10 : 0) + (x.focus_min || 0); if (at > last[a]) last[a] = at; }
      if (at >= from) { A[0]++; days[0][at] = 1; } else if (at && at >= prev) { B[0]++; days[1][at] = 1; }
    });
    d.goals.forEach(function (g) { var a = index(g.area); if (a >= 0 && g.status === "done") pts[a] += 50; });
    Object.keys(d.days).forEach(function (k) { if (!d.days[k]) return; if (k >= from) { A[1] += d.days[k]; days[0][k] = 1; } else if (k >= prev) { B[1] += d.days[k]; days[1][k] = 1; } });
    var m = [["tasks", A[0], B[0]], ["focus", Math.round(A[1] / 6) / 10, Math.round(B[1] / 6) / 10], ["days", Object.keys(days[0]).length, Object.keys(days[1]).length]];
    if (d.orders && d.orders.length) { var o = [0, 0]; d.orders.forEach(function (x) { var k = String(x.order_date || "").slice(0, 10); if (x.status === "cancelled" || !k) return; if (k >= from) o[0]++; else if (k >= prev) o[1]++; }); m.push(["orders", o[0], o[1]]); }
    return {
      skills: pts.map(function (p, i) { var l = lvl(p); return { i: i, pts: p, lvl: l, pct: Math.round((p - need(l)) / (need(l + 1) - need(l)) * 100), left: need(l + 1) - p, last: last[i], trait: TRAIT[i] }; }),
      grow: 1 - Math.exp(-d.steps / 520), mirror: m,
      diary: d.tasks.filter(function (x) { return x.col === "done" && x.done_at && result(x); }).sort(function (a, b) { return a.done_at < b.done_at ? 1 : -1; }).slice(0, 12).map(function (x) { return { id: x.id, title: x.title, text: result(x), at: x.done_at, area: area(x) }; })
    };
  }
  // самая забытая сфера: давно не было дел, потом — меньше очков. Задание меняется каждый день и по кнопке «Другое»
  function challenge(g, shift) {
    var s = g.skills.slice().sort(function (a, b) { return a.last < b.last ? -1 : a.last > b.last ? 1 : a.pts - b.pts || a.i - b.i; }), k = shift % N, i = s[k].i, xs = t("gr_c" + i).split("|"), n = Math.floor(Date.now() / 864e5) + Math.floor(shift / N);
    return { area: i, text: xs[n % xs.length], last: s[k].last, label: { c: COLOR[i], n: areaName(i) } };
  }
  function ago(k) { if (!k) return t("gr_never"); var n = Math.round((new Date(back(0)) - new Date(k)) / 864e5); return n < 1 ? t("gr_today") : t("gr_ago", { n: n }); }

  function step(g, shift) {
    var q = challenge(g, shift);
    return '<section class="gr-step"><i class="gr-i gr-a' + q.area + '">' + U.icon(ICON[q.area], 26) + '</i><div class="gr-st"><small>' + esc(t("gr_step", { a: areaName(q.area) })) + "</small><h3>" + esc(q.text) + "</h3><p>" + esc(ago(q.last)) + '</p></div><div class="hr-acts"><button type="button" class="btn btn-primary" data-hr="take">' + esc(t("gr_take")) + '</button><button type="button" class="btn" data-hr="other">' + esc(t("gr_other")) + "</button></div></section>";
  }
  function age(k) { return t("gr_age" + (k < .12 ? 0 : k < .4 ? 1 : k < .7 ? 2 : k < .92 ? 3 : 4)); }
  function panel(g, all) {
    var fmt = function (n) { return String(n).replace(".", t("gr_comma")); };
    return '<section class="gr"><div class="gl-ph"><h2>' + esc(t("gr_title")) + '</h2><span class="gl-meta">' + esc(age(g.grow)) + '</span></div><p class="gr-lede">' + esc(t("gr_lede")) + '</p><div class="gr-cols"><ul class="gr-sk">' + g.skills.map(function (s) {
      var tr = t("gr_t_" + s.trait);
      return '<li><i class="gr-i gr-a' + s.i + '">' + U.icon(ICON[s.i], 22) + '</i><div><b>' + esc(areaName(s.i)) + "</b><span>" + esc(t("gr_lvl", { n: s.lvl })) + '</span><em class="gr-bar" role="img" aria-label="' + esc(t("gr_left", { n: s.left })) + '"><u class="gr-a' + s.i + '" style="width:' + Math.max(3, s.pct) + '%"></u></em><small>' + esc(s.lvl >= 2 ? t("gr_has", { t: tr }) : t("gr_will", { t: tr })) + "</small></div></li>";
    }).join("") + '</ul><div class="gr-mir"><h3>' + esc(t("gr_mirror")) + "</h3><p>" + esc(t("gr_mirror_d")) + "</p><dl>" + g.mirror.map(function (m) {
      var d = Math.round((m[1] - m[2]) * 10) / 10, c = !m[2] ? "" : d > 0 ? "up" : d < 0 ? "down" : "";
      return "<div><dt>" + esc(t("gr_m_" + m[0])) + "</dt><dd><b>" + fmt(m[1]) + '</b><span class="' + c + '">' + esc(!m[2] ? t("gr_first") : d > 0 ? t("gr_more", { n: fmt(d) }) : d < 0 ? t("gr_less", { n: fmt(-d) }) : t("gr_same")) + "</span></dd></div>";
    }).join("") + "</dl></div></div>" +
      '<div class="gr-diary"><h3>' + esc(t("gr_diary")) + "</h3>" + (g.diary.length ? "<ol>" + g.diary.slice(0, all ? 12 : 3).map(function (x) { return '<li><time>' + esc(new Date(x.at).toLocaleDateString(U.core.locale(), { day: "numeric", month: "short" })) + "</time><div><b>" + esc(x.text) + "</b><span>" + esc(x.title) + "</span></div></li>"; }).join("") + "</ol>" + (g.diary.length > 3 && !all ? '<button type="button" class="btn btn-sm" data-hr="diary">' + esc(t("gr_all")) + "</button>" : "") : "<p>" + esc(t("gr_diary0")) + "</p>") + "</div></section>";
  }
  // строка итога в заметках: старая заменяется, остальные заметки не трогаем
  function note(notes, text) { var r = String(notes || "").split("\n").filter(function (s) { return s.indexOf(MARK) !== 0; }).join("\n").trim(); return ((r ? r.slice(0, 3700) + "\n" : "") + MARK + text.replace(/\s+/g, " ").trim().slice(0, 200)); }
  function traits(g) { return g.skills.filter(function (s) { return s.lvl >= 2; }).map(function (s) { return s.trait; }); }
  U.growth = { read: read, challenge: challenge, step: step, panel: panel, note: note, result: result, traits: traits, areaName: areaName };
})(window.ULA);
