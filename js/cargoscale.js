// =====================================================
// ULA FACTORY — КАРГО: ВЕСЫ. Вес сам попадает в посылку.
//   • провод (USB или COM через переходник) — Web Serial: Chrome и Edge на компьютере;
//   • Bluetooth — Web Bluetooth: Chrome на Android и компьютере (стандартные весы и модули «последовательный порт»);
//   • весы, которые «печатают» как клавиатура, работают без подключения: js/cargo.js узнаёт вес сам.
// На iPhone и iPad браузер к весам не подпускает.
// Правило: одно взвешивание — одна посылка. Вес отдаём, когда он замер; следующий — только после того, как коробку сняли.
// U.scale = { can, start, on, state, connect, off, take, parse, feed, typed }
// =====================================================
(function (U) {
  "use strict";
  var S = { on: false, kind: "", kg: null, same: 0, since: 0, stable: null, used: null, buf: "", bytes: 0, got: 0, port: null, dev: null, stop: false }, onWeight = null, onView = null;
  var BAUD = [9600, 4800, 2400, 19200, 1200], UART = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
  function can() { return { usb: !!navigator.serial, bt: !!navigator.bluetooth }; }
  function view(bad) { if (onView) onView(bad); }

  // ---------- разбор ----------
  // Возвращает { list: [{ kg, moving }], rest }. Понимает «ST,GS,+  2.450kg», «wn02.45kg», «2450 g»,
  // кадр Yaohua (STX, знак, 6 цифр, место точки, контроль, ETX) и «=054.200» — цифры задом наперёд.
  function parse(buf) {
    var out = [], last = 0, m, re = /\x02([+-])(\d{6})([0-4])[0-9A-F]{2}\x03|=(\d[\d.]{5,7})(-?)(?=[=\r\n])|([^\r\n\x02\x03=]+)[\r\n\x03]/g;
    while ((m = re.exec(buf))) {
      last = re.lastIndex;
      if (m[2]) out.push({ kg: (m[1] === "-" ? -1 : 1) * m[2] / Math.pow(10, +m[3]) });
      else if (m[4]) { var r = m[4].split("").reverse().join(""); if (/^\d*\.?\d*$/.test(r)) out.push({ kg: (m[5] ? -1 : 1) * r }); }
      else {
        var q = /([+-]?)\s*(\d{1,5}(?:[.,]\d{1,4})?)\s*(kg|кг|g|г)?(?![\d.])/i.exec(m[6]);
        if (!q || (!q[3] && !/[.,]/.test(q[2])) || /\bOL\b|over/i.test(m[6])) continue;
        out.push({ kg: (q[1] === "-" ? -1 : 1) * q[2].replace(",", ".") / (/^(g|г)$/i.test(q[3] || "") ? 1000 : 1), moving: /\bUS\b|\?|~/.test(m[6]) });
      }
    }
    return { list: out.filter(function (x) { return isFinite(x.kg) && Math.abs(x.kg) <= 5000; }), rest: buf.slice(last).slice(-64) };
  }
  // вес, напечатанный весами-клавиатурой: «2.450», «2,45 kg» (в трек-номерах точек и запятых не бывает)
  function typed(s) { var m = /^\s*\+?\s*(\d{1,4}[.,]\d{1,3})\s*(kg|кг)?\s*$/i.exec(s); return m ? +m[1].replace(",", ".") : null; }

  // ---------- один новый показ ----------
  function feed(kg, moving, final) {
    var now = Date.now();
    S.got++;
    if (moving || S.kg == null || Math.abs(kg - S.kg) > .0101) { S.same = 0; S.since = now; if (!final) S.stable = null; }
    S.same++; S.kg = kg;
    if (S.used != null && kg < Math.max(.03, S.used * .3)) S.used = null;   // коробку сняли
    if (kg > .02 && S.used == null && S.stable == null && (final || (S.same >= 4 && now - S.since >= 400))) { S.stable = Math.round(kg * 1000) / 1000; offer(); }
    if (kg <= .02) S.stable = null;
    view();
  }
  // отдать вес посылке; onWeight(кг) → true, если посылка его взяла
  function offer() { if (S.stable != null && S.used == null && onWeight && onWeight(S.stable)) S.used = S.stable; }
  function text(s) { S.bytes += s.length; var r = parse(S.buf + s); S.buf = r.rest; r.list.forEach(function (x) { feed(x.kg, x.moving); }); }

  // ---------- провод ----------
  async function serial(port) {
    var i = 0;
    try { i = Math.max(0, BAUD.indexOf(+localStorage.getItem("cg_scale_baud"))); } catch (e) { /* память закрыта */ }
    S.stop = false; S.port = port; S.kind = "usb"; S.on = true; view();
    for (var n = 0; !S.stop; n++, i = (i + 1) % BAUD.length) {
      await port.open({ baudRate: BAUD[i] });
      S.bytes = S.got = 0; S.buf = "";
      var rd = S.reader = port.readable.getReader(), wrong = false, dec = new TextDecoder("latin1");
      // данные идут, а веса в них нет — не та скорость: пробуем следующую
      var guard = setInterval(function () { if (S.got) clearInterval(guard); else if (S.bytes > 40) { wrong = true; rd.cancel().catch(function () { /* уже закрыт */ }); } }, 1500);
      try { for (;;) { var r = await rd.read(); if (r.done) break; text(dec.decode(r.value, { stream: true })); if (S.got === 1) try { localStorage.setItem("cg_scale_baud", BAUD[i]); } catch (e) { /* ignore */ } } }
      finally { clearInterval(guard); try { rd.releaseLock(); } catch (e) { /* ignore */ } await port.close().catch(function () { /* выдернули провод */ }); }
      if (!wrong) break;
    }
    gone();
  }
  // ---------- Bluetooth ----------
  async function ble(dev) {
    var srv = await dev.gatt.connect(), list = await srv.getPrimaryServices(), n = 0;
    S.stop = false; S.dev = dev; S.kind = "bt"; S.buf = "";
    dev.addEventListener("gattserverdisconnected", gone, { once: true });
    for (var i = 0; i < list.length; i++) {
      var chars = await list[i].getCharacteristics().catch(function () { return []; });
      for (var j = 0; j < chars.length; j++) {
        var ch = chars[j], std = /^00002a9d/.test(ch.uuid);
        if (!ch.properties.notify && !ch.properties.indicate) continue;
        ch.addEventListener("characteristicvaluechanged", function (e) {
          var v = e.target.value;
          if (/^00002a9d/.test(e.target.uuid)) { if (v.byteLength >= 3) { var x = v.getUint16(1, true), lb = v.getUint8(0) & 1; feed(lb ? x * .01 * .45359237 : x * .005, false, true); } }   // стандартные весы: сразу готовый вес
          else text(new TextDecoder("latin1").decode(v));
        });
        await ch.startNotifications().then(function () { n++; }, function () { /* этот канал не наш */ });
        if (std) break;
      }
    }
    if (!n) { dev.gatt.disconnect(); throw new Error("scale_none"); }
    S.on = true; view();
  }
  function gone() { S.on = false; S.kg = S.stable = S.used = null; S.port = S.dev = S.reader = null; S.buf = ""; view(); }

  async function connect(kind) {
    if (S.on) await off();
    if (kind === "usb") { var p = await navigator.serial.requestPort(); serial(p).catch(function (e) { console.warn("scale", e); gone(); view(true); }); }
    else await ble(await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [0x181d, 0xffe0, 0xfff0, 0xffb0, UART] }));
  }
  async function off() {
    S.stop = true;
    if (S.dev) S.dev.gatt.disconnect();
    if (S.reader) await S.reader.cancel().catch(function () { /* уже закрыт */ });
  }
  // при открытии приложения весы по проводу находятся сами: разрешение уже дано
  function start(take, draw) {
    onWeight = take; onView = draw;
    if (S.on || !navigator.serial) return;
    navigator.serial.getPorts().then(function (l) { if (l[0] && !S.on) serial(l[0]).catch(gone); }, function () { /* нет доступа */ });
  }
  U.scale = { can: can, start: start, connect: connect, off: off, parse: parse, feed: feed, typed: typed, take: offer,
    on: function () { return S.on || S.kg != null; }, state: function () { return { kg: S.kg, stable: S.stable != null, kind: S.kind }; } };
})(window.ULA);
