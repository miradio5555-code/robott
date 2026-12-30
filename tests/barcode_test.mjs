// Проверка js/barcode.js: код рисуется и читается обратно — ровно, под шумом, размытый, боком, вверх ногами.
//   node tests/barcode_test.mjs     (входит в npm run check)
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const ctx = { window: {} }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL("../js/barcode.js", import.meta.url), "utf8"), ctx);
const B = ctx.window.ULA.barcode;
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function draw(text, { scale = 2.4, noise = 0, blur = 0, side = false, flip = false, shade = 0 } = {}) {
  const m = B.modules(text); assert.ok(m, text);
  const total = [...m].reduce((a, x) => a + +x, 0), w = Math.ceil((total + 24) * scale), h = 90;
  let row = new Float32Array(w).fill(235), pos = 12 * scale;
  [...m].forEach((x, i) => { const e = pos + x * scale; if (i % 2 === 0) for (let p = Math.floor(pos); p < e; p++) { const c = Math.min(e, p + 1) - Math.max(pos, p); if (c > 0) row[p] -= 205 * c; } pos = e; });
  for (let b = 0; b < blur; b++) row = row.map((v, i) => (row[Math.max(0, i - 1)] + v * 2 + row[Math.min(w - 1, i + 1)]) / 4);
  if (flip) row = row.reverse();
  const W = side ? h : w, H = side ? w : h, data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = row[side ? y : x] * (1 - shade * (side ? y / H : x / W)) + (rnd() - .5) * noise, p = (y * W + x) * 4;
    data[p] = data[p + 1] = data[p + 2] = v; data[p + 3] = 255;
  }
  return { width: W, height: H, data };
}
const codes = ["YT7512345678901", "SF1390001234567", "JDVB12345678901-1-1-", "78912345678", "773300001112223", "ULA-101", "LP00512345678901CN", "9876", "a1b2"];
let n = 0;
for (const c of codes) for (const o of [{}, { noise: 30 }, { blur: 2, noise: 14 }, { side: true }, { flip: true }, { shade: .5, noise: 14 }, { scale: 2 }, { scale: 3.3, blur: 3 }]) {
  if (process.env.V && B.decode(draw(c, o)) !== c) { console.log(c, JSON.stringify(o), B.decode(draw(c, o))); continue; }
  assert.equal(B.decode(draw(c, o)), c, c + " " + JSON.stringify(o)); n++;
}
// пустой кадр и шум не дают ложных кодов
for (let i = 0; i < 40; i++) {
  const d = new Uint8ClampedArray(320 * 120 * 4).map(() => rnd() * 255);
  assert.equal(B.decode({ width: 320, height: 120, data: d }), null); n++;
}
assert.equal(B.svg("Ключ"), "", "кириллицу Code 128 не кодирует"); n++;
console.log("Штрих-код: проверок пройдено — " + n);
