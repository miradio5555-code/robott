// =====================================================
// Готовит границы провинций для «Карты фабрик» из data/geo/china-adm1.geojson (geoBoundaries, Public Domain):
//   data/china-3d.json     — для объёмной карты (factory-map/scene.js): упрощённые контуры и готовые треугольники;
//   data/china-adm1.json   — те же границы для карты улиц, но координаты до 3 знаков (≈100 м): файл в 2,5 раза легче.
//   node scripts/china3d.mjs        запускать, только если изменились исходные границы
// Соседние провинции делят одни и те же точки, поэтому линия между двумя узлами упрощается один раз — щелей нет.
// =====================================================
import fs from "node:fs";
const DIR = new URL("../factory-map/data/", import.meta.url), geo = JSON.parse(fs.readFileSync(new URL("geo/china-adm1.geojson", DIR), "utf8"));
const TOL = 0.09, MIN = 0.02;   // градусы: насколько линия может отойти; острова меньше MIN кв. градусов не рисуем
const key = (p) => p[0].toFixed(6) + "," + p[1].toFixed(6);
const polys = (f) => (f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [f.geometry.coordinates]);
const area = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };

// узлы: точки, где сходятся больше двух разных соседей
const near = new Map();
for (const f of geo.features) for (const p of polys(f)) for (const ring of p) {
  const r = ring.slice(0, -1);
  r.forEach((q, i) => { const k = key(q); if (!near.has(k)) near.set(k, new Set()); near.get(k).add(key(r[(i + 1) % r.length])).add(key(r[(i + r.length - 1) % r.length])); });
}
const node = (p) => near.get(key(p)).size > 2;
function dp(a) {   // Дуглас — Пекер
  if (a.length < 3) return a;
  const [x0, y0] = a[0], [x1, y1] = a[a.length - 1], L = Math.hypot(x1 - x0, y1 - y0); let m = 0, at = 0;
  for (let i = 1; i < a.length - 1; i++) { const d = L ? Math.abs((x1 - x0) * (y0 - a[i][1]) - (x0 - a[i][0]) * (y1 - y0)) / L : Math.hypot(a[i][0] - x0, a[i][1] - y0); if (d > m) { m = d; at = i; } }
  return m > TOL ? dp(a.slice(0, at + 1)).slice(0, -1).concat(dp(a.slice(at))) : [a[0], a[a.length - 1]];
}
function arc(a) { const k0 = key(a[0]), k1 = key(a[a.length - 1]), flip = k0 > k1 || (k0 === k1 && key(a[1]) > key(a[a.length - 2])); return flip ? dp(a.slice().reverse()).reverse() : dp(a); }
function simplify(ring) {
  let r = ring.slice(0, -1), i = r.findIndex(node);
  if (i < 0) i = r.reduce((m, p, j) => (key(p) < key(r[m]) ? j : m), 0);
  r = r.slice(i).concat(r.slice(0, i)); r.push(r[0]);
  const out = []; let from = 0;
  for (let j = 1; j < r.length; j++) if (j === r.length - 1 || node(r[j])) {
    let part = r.slice(from, j + 1);
    if (key(part[0]) === key(part[part.length - 1]) && part.length > 4) { const h = part.length >> 1; part = arc(part.slice(0, h + 1)).slice(0, -1).concat(arc(part.slice(h))); } else part = arc(part);
    out.push(...part.slice(0, -1)); from = j;
  }
  return out;
}
// отрезание «ушей»; дырку (Пекин внутри Хэбэя) присоединяем разрезом
function ears(pts) {
  const id = pts.map((_, i) => i), T = [], cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let guard = 0;
  while (id.length > 3 && guard++ < 9999) {
    let best = -1, q = -1;
    for (let i = 0; i < id.length; i++) {
      const a = pts[id[(i + id.length - 1) % id.length]], b = pts[id[i]], c = pts[id[(i + 1) % id.length]], s = cr(a, b, c);
      if (s <= 1e-9) continue;
      if (id.some((k) => { const p = pts[k]; return key(p) !== key(a) && key(p) !== key(b) && key(p) !== key(c) && cr(a, b, p) >= -1e-9 && cr(b, c, p) >= -1e-9 && cr(c, a, p) >= -1e-9; })) continue;
      const e = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(c[0] - b[0], c[1] - b[1]), Math.hypot(a[0] - c[0], a[1] - c[1])), v = s / (e * e);   // «пухлые» треугольники раньше
      if (v > best) { best = v; q = i; }
    }
    if (q < 0) { q = id.findIndex((_, i) => Math.abs(cr(pts[id[(i + id.length - 1) % id.length]], pts[id[i]], pts[id[(i + 1) % id.length]])) <= 1e-9); if (q < 0) throw new Error("не режется"); id.splice(q, 1); continue; }
    T.push(id[(q + id.length - 1) % id.length], id[q], id[(q + 1) % id.length]); id.splice(q, 1);
  }
  if (id.length === 3) T.push(...id);
  return T;
}
function bridge(o, h) {
  const m = h.reduce((a, p, i) => (p[0] > h[a][0] ? i : a), 0); let best = 1e9, at = 0;
  o.forEach((p, i) => { const d = Math.hypot(p[0] - h[m][0], p[1] - h[m][1]); if (d < best) { best = d; at = i; } });
  return o.slice(0, at + 1).concat(h.slice(m), h.slice(0, m + 1), o.slice(at));
}
const q = (r) => r.flatMap((p) => p.map((x) => Math.round(x * 100)));
const out = {}; let pts = 0, tris = 0, worst = 0;
for (const f of geo.features) {
  const list = [];
  for (const p of polys(f)) {
    if (Math.abs(area(p[0])) < MIN && polys(f).length > 1) continue;
    let rings = p.map(simplify).filter((r) => r.length >= 3); if (!rings.length) rings = [p[0].slice(0, -1)];
    rings = rings.map((r) => r.map((x) => x.map((v) => Math.round(v * 100) / 100)).filter((x, i, a) => key(x) !== key(a[(i + 1) % a.length])));
    if (area(rings[0]) < 0) rings[0].reverse();
    let face = rings[0].slice(); for (const h of rings.slice(1)) { if (area(h) > 0) h.reverse(); face = bridge(face, h); }
    const t = ears(face); let s = 0; for (let i = 0; i < t.length; i += 3) s += Math.abs(area([face[t[i]], face[t[i + 1]], face[t[i + 2]]]));
    const want = rings.reduce((a, r) => a + area(r), 0); worst = Math.max(worst, Math.abs(s - want) / want);
    list.push({ r: rings.map(q), f: rings.length > 1 ? q(face) : 0, t }); pts += face.length; tris += t.length / 3;
  }
  out[f.properties.shapeName] = list;
}
fs.writeFileSync(new URL("china-3d.json", DIR), JSON.stringify(out));
const r3 = (x) => (typeof x === "number" ? Math.round(x * 1000) / 1000 : x.map(r3));
fs.writeFileSync(new URL("china-adm1.json", DIR), JSON.stringify({ type: "FeatureCollection", features: geo.features.map((f) => ({ type: "Feature", properties: { shapeName: f.properties.shapeName }, geometry: { type: f.geometry.type, coordinates: r3(f.geometry.coordinates) } })) }));
console.log(`точек ${pts}, треугольников ${tris}, расхождение площади не больше ${(worst * 100).toFixed(3)}%`);
if (worst > .002) { console.error("❌ контур разрезан неверно"); process.exit(1); }
