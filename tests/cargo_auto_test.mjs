// Карго: разбор весов и кодов с наклейки (js/cargoscale.js, js/cargosticker.js).   node tests/cargo_auto_test.mjs
import fs from "fs"; import vm from "vm"; import assert from "assert";
const U = { core: { esc: String } }, w = { ULA: U };
let now = 1000; const D = class extends Date { static now() { return now; } };
const ctx = vm.createContext({ window: w, ULA: U, navigator: {}, document: { addEventListener() {} }, console, setTimeout, clearTimeout, Date: D, t: String });
for (const f of ["cargoaddr", "cargosticker", "cargoscale", "cargoguide"]) vm.runInContext(fs.readFileSync(new URL("../js/" + f + ".js", import.meta.url), "utf8"), ctx);
const kg = (s) => Array.from(U.scale.parse(s).list, (x) => Math.round(x.kg * 1000) / 1000), codes = (s) => Array.from(U.sticker.codes(s));
// весы
assert.deepEqual(kg("ST,GS,+  2.450kg\r\nUS,GS,+  2.4"), [2.45], "обычная строка, хвост ждёт продолжения");
assert.deepEqual(kg("wn0012.45kg\r\n"), [12.45]); assert.deepEqual(kg("  2450 g\r\n"), [2.45], "граммы");
assert.deepEqual(kg("\x02+0024503" + "1B\x03"), [2.45], "кадр Yaohua"); assert.deepEqual(kg("=054.200=054.200\r\n"), [2.45, 2.45], "цифры задом наперёд");
assert.deepEqual(kg("OL\r\n12\r\nHELLO\r\n"), [], "перегрузка и мусор"); assert.equal(U.scale.parse("US,GS, 1.00kg\r\n").list[0].moving, true);
assert.equal(U.scale.typed("2.450"), 2.45); assert.equal(U.scale.typed(" 2,4 kg"), 2.4); assert.equal(U.scale.typed("YT7512345"), null); assert.equal(U.scale.typed("12345"), null);
// одно взвешивание — одна посылка
const got = []; let want = true; U.scale.start((x) => (want ? (got.push(x), true) : false), null);
const put = (v, n = 6) => { for (let i = 0; i < n; i++) { now += 150; U.scale.feed(v); } };
put(0); put(1.2, 2); put(2.45); U.scale.take(); U.scale.take(); assert.deepEqual(got, [2.45], "вес один раз");
put(2.46); assert.deepEqual(got, [2.45], "коробку не снимали"); put(0); put(2.45); assert.deepEqual(got, [2.45, 2.45], "сняли, поставили другую такую же");
put(0); want = false; put(5); assert.equal(got.length, 2); want = true; U.scale.take(); assert.deepEqual(got[2], 5, "сначала поставили, потом «пик»");
put(0); U.scale.take(); assert.equal(got.length, 3, "пустые весы ничего не пишут");
// провод: первая скорость не та (идёт мусор) — пробуем следующую; потом отключаем
{
  const opened = [], enc = new TextEncoder(); let shut = 0;
  const port = { open: async (o) => { opened.push(o.baudRate); let dead = false, wake; port.readable = { getReader: () => ({ read: async () => { if (dead) return { done: true }; await new Promise((r) => { wake = r; setTimeout(r, 40); }); return dead ? { done: true } : { value: enc.encode(o.baudRate === 4800 ? "ST,GS,+  3.100kg\r\n" : "~~#~~#~~#~~#\r\n") }; }, cancel: async () => { dead = true; wake && wake(); }, releaseLock() {} }) }; }, close: async () => { shut++; } };
  ctx.navigator.serial = { requestPort: async () => port }; ctx.localStorage = { getItem: () => null, setItem() {} }; ctx.setInterval = setInterval; ctx.clearInterval = clearInterval; ctx.TextDecoder = TextDecoder;
  await U.scale.connect("usb"); await new Promise((r) => setTimeout(r, 3400));
  assert.deepEqual(opened, [9600, 4800], "скорость подобрана: " + opened); assert.equal(U.scale.state().kg, 3.1);
  await U.scale.off(); await new Promise((r) => setTimeout(r, 100)); assert.equal(shut, 2); assert.equal(U.scale.on(), false, "отключили");
}
// наклейка
assert.deepEqual(codes("OSH-101 AIBEK"), ["OSH-101"]); assert.ok(codes("收货人 0SH 1O1 X").length <= 1); assert.ok(codes("0SH-1O1").includes("0SH-101")); assert.ok(codes("OSH101").includes("OSH-101"));
assert.deepEqual(codes("YT7512345678998\nSF1390001234567\n13800001234"), [], "трек-номера и телефоны — не коды");
assert.equal(U.sticker.sure("OSH-101 A1BEK T0KTOSUNOV", { name: "Айбек Токтосунов" }), true); assert.equal(U.sticker.sure("OSH-101 NURLAN", { name: "Айбек Токтосунов" }), false); assert.equal(U.sticker.sure("OSH-101 ALI", { name: "Али" }), false, "короткое имя — спросить");
// инструкция: регион адреса и номера из вставленного текста
const tr = (x) => Array.from(U.cnGuide.tracks(x)), rg = U.cnGuide.region;
assert.equal(rg("广东省广州市白云区石井街道 88号"), "广东省 广州市 白云区"); assert.equal(rg("浙江省 金华市 义乌市 稠城街道5号"), "浙江省 金华市 义乌市"); assert.equal(rg("Guangzhou 88"), ""); assert.equal(rg("88号仓库"), "");
assert.deepEqual(tr("YT7512345678998\nSF1234567890123, 773123456789012"), ["YT7512345678998", "SF1234567890123", "773123456789012"]);
assert.deepEqual(tr("快递单号：JDVA12345678901 订单编号: 3315522887766554433"), ["JDVA12345678901"], "номер заказа не берём");
assert.deepEqual(tr("ORDER NO. 1234567890123 тел 13800001234, 2026-12-30"), []); assert.deepEqual(tr("yt7512345678998 YT7512345678998"), ["YT7512345678998"], "повтор"); assert.deepEqual(tr("привет"), []);
console.log("✅ Карго: весы и наклейки");
