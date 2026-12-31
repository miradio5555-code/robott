// =====================================================
// Склейка скриптов сайта для выкладки: 80+ маленьких файлов → несколько пакетов js/pack-….js.
// На телефоне с медленной сетью каждый отдельный файл — ожидание ответа сервера, и кнопки «оживали» через 10–20 секунд.
//
//   node scripts/pack_site.mjs dist        (вызывает scripts/build_site.sh после сжатия)
//
//   • Исходники и index.html в проекте не меняются: порядок файлов берётся из index.html внутри dist.
//   • Каждый модуль js/*.js обёрнут в try: ошибка в одном разделе не останавливает остальные (как было с отдельными файлами),
//     а сама ошибка доходит до js/errors.js.
//   • В имени пакета — отпечаток содержимого, одинаковый пакет не скачивается дважды (срок хранения — см. _headers).
//     ?v=… остаётся: по нему sw.js понимает, что файл устарел.
//   • supabase.js остаётся отдельным: он без версии и меняется очень редко.
// =====================================================
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const dir = path.resolve(process.argv[2] || "dist"), page = path.join(dir, "index.html");
const PART = 260 * 1024;                                   // размер пакета до сжатия сети: несколько пакетов грузятся одновременно
let html = fs.readFileSync(page, "utf8");
const from = html.indexOf('<script src="config.js?v=');
const end = html.indexOf("</body>", from);
if (from < 0 || end < 0) throw new Error("index.html: не найдены скрипты в конце страницы");
const block = html.slice(from, end), ver = /\?v=([0-9A-Za-z]+)/.exec(block)[1];
const list = [...block.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
const rest = block.replace(/<script src="[^"]+"><\/script>/g, "").replace(/<!--[\s\S]*?-->/g, "").trim();
if (rest) throw new Error("index.html: между скриптами есть что-то ещё: " + rest.slice(0, 80));

const out = []; let part = [], size = 0;
function flush() {
  if (!part.length) return;
  const body = part.join("\n"), name = "js/pack-" + createHash("sha256").update(body).digest("hex").slice(0, 10) + ".js";
  fs.writeFileSync(path.join(dir, name), body);
  out.push(name + "?v=" + ver); part = []; size = 0;
}
for (const src of list) {
  if (!src.includes("?v=")) { flush(); out.push(src); continue; }
  let code = fs.readFileSync(path.join(dir, src.split("?")[0]), "utf8").trim();
  if (src.startsWith("js/") && /^[;!]?\((function|\(\)|\w+ ?=>|async)/.test(code)) code = "try{" + code + "\n}catch(e){setTimeout(function(){throw e})}";
  if (size && size + code.length > PART) flush();
  part.push(";" + code); size += code.length;
}
flush();
html = html.slice(0, from) + out.map((s) => `<script src="${s}"></script>`).join("\n  ") + "\n" + html.slice(end);
// Пакеты не предзагружаем (<link rel="preload">): на медленной сети они отнимали скорость у style.css, и первый экран появлялся
// на 2 секунды позже. Их список — в data-packs: js/boot.js начинает качать все сразу, как только пришли стили.

// Главная для гостя видна сразу, до скриптов: вписываем в неё русский текст (показывает js/head.js, класс pre-home).
const ru = new Function("var I18N = {};" + fs.readFileSync(path.join(dir, "i18n.ru.js"), "utf8") + ";return I18N.ru;")();
const h0 = html.indexOf('<main id="view-home"'), h1 = html.indexOf("</main>", h0);
if (h0 < 0 || h1 < 0) throw new Error("index.html: не найдена главная #view-home");
const safe = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const text = (k) => { if (!ru[k]) throw new Error("главная: нет перевода " + k); return safe(ru[k]); };
const home = html.slice(h0, h1).replace(/data-i18n="(\w+)"([^>]*)></g, (m, k, r) => `data-i18n="${k}"${r}>${text(k)}<`)
  .replace(/data-i18n-placeholder="(\w+)"/g, (m, k) => `${m} placeholder="${text(k)}"`);
html = html.slice(0, h0) + home + html.slice(h1);
html = html.replace("<html ", `<html data-pre data-packs="${out.join(" ")}" `);
fs.writeFileSync(page, html);
console.log(`Склеено: ${list.length} скриптов → ${out.length}`);
