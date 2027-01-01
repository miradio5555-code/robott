// =====================================================
// ULA FACTORY — помощник досок («Мои цели» → «Доски»). Здесь только правила, без экрана и базы:
//   parse(text, o)    — вставленный план → списки и карточки: сроки, метки, повтор, чек-лист. Всё на устройстве.
//   isDone(l)         — список «Готово»: отмечен в базе (файл 111) или узнан по названию
//   nextDue(due, r, d)— следующий срок повторяющейся задачи
//   bucket(x, d)      — over (просрочено) | today | week | ""
//   dayPlan(list, d)  — что важнее сделать сегодня
// Подключается перед goals.js. Тест: tests/boardkit_test.mjs
// =====================================================
(function (U) {
  "use strict";
  function pad(n) { return String(n).padStart(2, "0"); }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function day(s) { var p = String(s).split("-").map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function add(s, n) { var d = day(s); d.setDate(d.getDate() + n); return ymd(d); }
  function diff(a, b) { return Math.round((day(b) - day(a)) / 86400000); }

  var A = "(^|[\\s,(])", Z = "(?=$|[\\s,.;!)])";
  function rx(body) { return new RegExp(A + "(?:" + body + ")" + Z, "i"); }
  function zh(body) { return new RegExp("()(?:" + body + ")"); }   // в китайском слова не разделены пробелами

  // дни недели: 1 — понедельник … 7 — воскресенье
  var WD = [
    ["понедельник[ау]?", "monday", "一", "thứ (?:hai|2)"], ["вторник[ау]?", "tuesday", "二", "thứ (?:ba|3)"], ["сред[уыеа]", "wednesday", "三", "thứ (?:tư|4)"],
    ["четверг[ау]?", "thursday", "四", "thứ (?:năm|5)"], ["пятниц[уыеа]", "friday", "五", "thứ (?:sáu|6)"], ["суббот[уыеа]", "saturday", "六", "thứ (?:bảy|7)"], ["воскресень[еяю]", "sunday", "[日天]", "chủ nhật"]
  ];
  var WDP = ["понедельникам", "вторникам", "средам", "четвергам", "пятницам", "субботам", "воскресеньям"];
  var MON = ["январ[яь]", "феврал[яь]", "марта?", "апрел[яь]", "ма[яй]", "июн[яь]", "июл[яь]", "августа?", "сентябр[яь]", "октябр[яь]", "ноябр[яь]", "декабр[яь]"];
  var MEN = ["jan(?:uary)?", "feb(?:ruary)?", "mar(?:ch)?", "apr(?:il)?", "may", "june?", "july?", "aug(?:ust)?", "sep(?:tember)?", "oct(?:ober)?", "nov(?:ember)?", "dec(?:ember)?"];
  function toWd(today, n) { var k = (day(today).getDay() + 6) % 7 + 1; return add(today, (n - k + 7) % 7 || 7); }   // ближайший такой день, не сегодня
  function mk(y, m, d, today) {
    var dt = new Date(y || day(today).getFullYear(), m - 1, d); if (m < 1 || m > 12 || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    if (!y && ymd(dt) < today) dt = new Date(dt.getFullYear() + 1, m - 1, d);
    return ymd(dt);
  }
  var BY = "(?:до|к|by|due|before|trước)\\s+";

  // одна строка → карточка
  function line(src, o) {
    var s = " " + String(src).replace(/\s+/g, " ").trim() + " ", today = o.today, r = { due: null, repeat: null, labels: [] }, m;
    function cut(re, fn) { var x = re.exec(s); if (!x) return false; var v = fn(x); if (v === null) return false; s = s.slice(0, x.index) + (x[1] || "") + " " + s.slice(x.index + x[0].length); return true; }
    function due(v) { if (!v) return null; if (!r.due) r.due = v; }

    if (o.repeat) {
      WD.some(function (w, i) { return cut(rx("кажд(?:ый|ую|ое)\\s+" + w[0] + "|по\\s+" + WDP[i] + "|every\\s+" + w[1] + "|mỗi\\s+" + w[3]), function () { r.repeat = "week"; due(toWd(today, i + 1)); }) || cut(zh("每(?:周|星期)" + w[2]), function () { r.repeat = "week"; due(toWd(today, i + 1)); }); });
      [["day", "каждый день|ежедневно|every day|daily|mỗi ngày|hàng ngày", "每天"], ["work", "по будням|в будни|(?:on )?weekdays|ngày thường", "工作日"],
        ["week", "каждую неделю|еженедельно|every week|weekly|mỗi tuần|hàng tuần", "每周|每星期"], ["month", "каждый месяц|ежемесячно|every month|monthly|mỗi tháng|hàng tháng", "每月"]].some(function (q) {
        if (r.repeat) return true;
        return cut(rx(q[1]), function () { r.repeat = q[0]; }) || cut(zh(q[2]), function () { r.repeat = q[0]; });
      });
    }
    [["(?:послезавтра|day after tomorrow|ngày kia)", "后天", 2], ["(?:завтра|tomorrow|ngày mai)", "明天", 1], ["(?:сегодня|today|hôm nay)", "今天", 0], ["(?:через неделю|in a week|tuần sau)", "一周后", 7]].some(function (q) {
      return cut(rx("(?:" + BY + ")?" + q[0]), function () { due(add(today, q[2])); }) || cut(zh(q[1]), function () { due(add(today, q[2])); });
    });
    cut(rx("через\\s+(\\d{1,3})\\s+(?:день|дня|дней)|in\\s+(\\d{1,3})\\s+days?|(\\d{1,3})\\s+ngày nữa"), function (x) { due(add(today, Number(x[2] || x[3] || x[4]))); });
    cut(zh("(\\d{1,3})天后"), function (x) { due(add(today, Number(x[2]))); });
    WD.some(function (w, i) {
      return cut(rx("(?:до|к|ко|в|во)\\s+" + w[0] + "|(?:by|on)\\s+" + w[1] + "|(?:trước\\s+)?" + w[3]), function () { due(toWd(today, i + 1)); }) || cut(zh("(?:周|星期)" + w[2] + "(?:前|之前)?"), function () { due(toWd(today, i + 1)); });
    });
    // 15.03 и 15.03.2027: после «до» или в конце строки, чтобы не спутать с ценой «12.05 юаня»
    function dm(x) { var y = x[4] ? Number(x[4].length === 2 ? "20" + x[4] : x[4]) : 0, v = mk(y, Number(x[3]), Number(x[2]), today); return v ? due(v) : null; }
    cut(new RegExp(A + BY + "(\\d{1,2})[./](\\d{2})(?:[./](\\d{4}|\\d{2}))?" + Z, "i"), dm) || cut(new RegExp(A + "(\\d{1,2})[./](\\d{2})(?:[./](\\d{4}|\\d{2}))?(?=[\\s.!]*$)", "i"), dm);
    for (m = 0; m < 12; m++) {
      var k = m;
      if (cut(rx("(?:" + BY + ")?(\\d{1,2})\\s+(?:" + MON[k] + "|" + MEN[k] + ")"), function (x) { var v = mk(0, k + 1, Number(x[2]), today); return v ? due(v) : null; })) break;
      if (cut(rx("(?:" + BY + ")?(?:" + MEN[k] + ")\\s+(\\d{1,2})"), function (x) { var v = mk(0, k + 1, Number(x[2]), today); return v ? due(v) : null; })) break;
    }
    cut(zh("(\\d{1,2})月(\\d{1,2})[日号]"), function (x) { var v = mk(0, Number(x[2]), Number(x[3]), today); return v ? due(v) : null; });

    if (cut(/(^|\s)!{1,3}(?=\s)/, function () {}) | cut(rx("срочно|urgent|gấp"), function () {}) | cut(zh("紧急|加急"), function () {})) r.labels.push({ c: "red", n: o.urgent || "!" });
    while (r.labels.length < 6 && cut(/(^|\s)#([^\s#,.;!]{1,40})/, function (x) {
      var n = x[2].replace(/_/g, " "), known = (o.labels || []).filter(function (l) { return l.n.toLowerCase() === n.toLowerCase(); })[0], h = 0, i;
      for (i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) % 997;
      if (!r.labels.some(function (l) { return l.n === (known ? known.n : n); })) r.labels.push(known ? { c: known.c, n: known.n } : { c: ["green", "orange", "teal", "purple", "yellow", "pink"][h % 6], n: n });
    })) { /* следующая метка */ }
    if (r.repeat && !r.due) r.due = r.repeat === "work" ? work(today) : today;
    r.title = s.replace(/\s+/g, " ").replace(/\s+([,.;!])/g, "$1").replace(/^[\s,;.—–-]+|[\s,;—–-]+$/g, "").trim().slice(0, 200);
    if (!r.title) return Object.assign(r, { title: String(src).trim().slice(0, 200), due: null, repeat: null, labels: [] });   // в строке была только дата — это и есть название
    return r;
  }
  function work(d) { while (day(d).getDay() % 6 === 0) d = add(d, 1); return d; }

  var BUL = /^(?:[-*•–—●▪◦·✓✔☐]|\d{1,3}[.)、](?!\d))\s*/, BOX = /^(?:\[( |x|х|X)\]|([☑✅]))\s*/;
  // o: today, repeat (есть ли повтор в базе), urgent (название метки «Срочно»), labels (метки этой доски)
  function parse(text, o) {
    var lists = [], cur = null, last = null, n = 0;
    function list(title) { cur = { title: title, cards: [] }; lists.push(cur); last = null; }
    String(text || "").replace(/\r/g, "").split("\n").forEach(function (raw) {
      var ind = /^[\s　]*/.exec(raw)[0].replace(/\t/g, "    ").length, s = raw.trim(); if (!s || n >= 300) return;
      var head = /^#{1,4}\s+(.+)/.exec(s), b = BUL.test(s);
      if (!head && !b && ind === 0 && s.length <= 61 && /[:：]$/.test(s)) head = [0, s.replace(/[:：]$/, "")];
      if (head && head[1].trim()) { if (lists.length < 29) list(head[1].replace(/[:：]$/, "").trim().slice(0, 100)); return; }
      s = s.replace(BUL, ""); var box = BOX.exec(s), dn = !!box && box[1] !== " "; if (box) s = s.slice(box[0].length);
      s = s.trim(); if (!s) return;
      if (last && ind > last.ind) { if (last.c.checklist.length < 50) last.c.checklist.push({ t: s.slice(0, 300), d: dn }); return; }
      if (!cur) list(null);
      var c = line(s.replace(/[:：]$/, ""), o); c.checklist = []; c.done = dn; cur.cards.push(c); last = { ind: ind, c: c }; n++;
    });
    return { lists: lists, cards: n, heads: lists.filter(function (l) { return l.title; }).length };
  }

  var DONE = /^(?:готово|сделано|завершено|выполнено|внедрено|сдано|done|completed?|finished|完成|已完成|做完|xong|hoàn thành|đã xong)[.!✓✅\s]*$/i;
  function isDone(l) { return !!l && (l.is_done === true || (l.is_done !== false && DONE.test(String(l.title || "").trim()))); }

  function nextDue(due, rep, today) {
    var d = due || today, n = 0, from = day(d);
    if (rep === "month") { do { n++; var t = new Date(from.getFullYear(), from.getMonth() + n, 1), e = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate(); d = ymd(new Date(t.getFullYear(), t.getMonth(), Math.min(from.getDate(), e))); } while (d <= today); return d; }
    var step = rep === "week" ? 7 : 1, k = diff(d, today); d = add(d, k >= 0 ? (Math.floor(k / step) + 1) * step : step);
    return rep === "work" ? work(d) : d;
  }
  function bucket(x, today) { if (x.col === "done" || !x.due) return ""; return x.due < today ? "over" : x.due === today ? "today" : x.due <= add(today, 7) ? "week" : ""; }
  function score(x, today) {
    var b = bucket(x, today), s = b === "over" ? 100 + Math.min(20, diff(x.due, today)) : b === "today" ? 90 : 0;
    if (b === "week") s = 50 - diff(today, x.due) * 5;
    if (x.col === "doing") s += 30;
    if ((x.labels || []).some(function (l) { return l && l.c === "red"; })) s += 35;
    if (x.goal_id) s += 8;
    if (x.start_date && x.start_date > today) s -= 200;   // ещё рано
    return s;
  }
  function dayPlan(list, today) { return list.filter(function (x) { return x.col !== "done" && x.focus_date !== today && score(x, today) > -100; }).sort(function (a, b) { return score(b, today) - score(a, today) || String(a.due || "9").localeCompare(String(b.due || "9")) || (a.pos || 0) - (b.pos || 0); }); }

  U.boardkit = { parse: parse, line: line, isDone: isDone, nextDue: nextDue, bucket: bucket, dayPlan: dayPlan, add: add };
})(typeof window === "undefined" ? (globalThis.ULA = globalThis.ULA || {}) : window.ULA);
