// =====================================================
// ULA FACTORY — кадрирование фото перед загрузкой (фото профиля).
//
// Выбрали фото — открывается окно: фото в круге, его можно двигать пальцем или мышью и приближать ползунком
// (или колёсиком). «Готово» — получается квадрат size×size (по умолчанию 512 px), лёгкий JPEG/WebP.
// Так фото в профиле и у клиентов всегда ровное: лицо по центру, без растяжения и обрезанной головы.
//
// ULA.crop.open(file, { size }) → Promise<Blob | null> (null — нажали «Отмена»)
// Подключается после app.js.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var esc = c.esc;
  var VIEW = 280;   // размер окна кадрирования на экране, px

  function loadImage(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { res({ img: img, url: url }); };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error("bad_image")); };
      img.src = url;
    });
  }

  function toBlob(canvas) {
    return new Promise(function (res) {
      canvas.toBlob(function (b) {
        if (b && b.type === "image/webp") return res(b);
        canvas.toBlob(function (j) { res(j); }, "image/jpeg", 0.88);
      }, "image/webp", 0.86);
    });
  }

  function open(file, opts) {
    var size = (opts && opts.size) || 512;
    return loadImage(file).then(function (li) {
      return new Promise(function (resolve) {
        var img = li.img, iw = img.naturalWidth, ih = img.naturalHeight;
        var base = VIEW / Math.min(iw, ih);   // при zoom = 1 фото целиком закрывает круг
        var st = { zoom: 1, x: 0, y: 0 };     // x, y — сдвиг центра фото относительно центра окна, px экрана
        var prevFocus = document.activeElement;

        var box = document.createElement("div");
        box.className = "crop-modal";
        box.setAttribute("role", "dialog");
        box.setAttribute("aria-modal", "true");
        box.setAttribute("aria-labelledby", "crop-title");
        box.innerHTML = '<div class="crop-sheet">' +
          '<h2 id="crop-title">' + esc(t("crop_title")) + "</h2>" +
          '<p class="muted">' + esc(t("crop_hint")) + "</p>" +
          '<div class="crop-view" style="width:' + VIEW + "px;height:" + VIEW + 'px"><img alt="" draggable="false"><span class="crop-ring" aria-hidden="true"></span></div>' +
          '<label class="crop-zoom"><span>' + esc(t("crop_zoom")) + '</span><input type="range" min="1" max="4" step="0.01" value="1"></label>' +
          '<div class="crop-actions"><button type="button" class="btn btn-ghost" data-crop="cancel">' + esc(t("pf_cancel")) + "</button>" +
          '<button type="button" class="btn btn-primary" data-crop="ok">' + esc(t("crop_ok")) + "</button></div></div>";
        document.body.appendChild(box);
        var view = box.querySelector(".crop-view"), pic = view.querySelector("img"), range = box.querySelector("input[type=range]");
        pic.src = li.url;

        function clamp() {
          var s = base * st.zoom, maxX = Math.max(0, (iw * s - VIEW) / 2), maxY = Math.max(0, (ih * s - VIEW) / 2);
          st.x = Math.max(-maxX, Math.min(maxX, st.x));
          st.y = Math.max(-maxY, Math.min(maxY, st.y));
        }
        function draw() {
          clamp();
          var s = base * st.zoom;
          pic.style.width = iw * s + "px";
          pic.style.height = ih * s + "px";
          pic.style.transform = "translate(" + (VIEW / 2 - iw * s / 2 + st.x) + "px," + (VIEW / 2 - ih * s / 2 + st.y) + "px)";
        }
        function setZoom(z) { st.zoom = Math.max(1, Math.min(4, z)); range.value = String(st.zoom); draw(); }

        // перетаскивание (палец или мышь)
        var drag = null;
        view.addEventListener("pointerdown", function (e) {
          drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: st.x, sy: st.y };
          try { view.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
          e.preventDefault();
        });
        view.addEventListener("pointermove", function (e) {
          if (!drag || drag.id !== e.pointerId) return;
          st.x = drag.sx + (e.clientX - drag.x);
          st.y = drag.sy + (e.clientY - drag.y);
          draw();
        });
        function endDrag(e) { if (drag && drag.id === e.pointerId) drag = null; }
        view.addEventListener("pointerup", endDrag);
        view.addEventListener("pointercancel", endDrag);
        view.addEventListener("wheel", function (e) { e.preventDefault(); setZoom(st.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); }, { passive: false });
        range.addEventListener("input", function () { setZoom(Number(range.value) || 1); });

        function close(result) {
          document.removeEventListener("keydown", onKey, true);
          box.remove();
          URL.revokeObjectURL(li.url);
          if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (x) { /* ignore */ }
          resolve(result);
        }
        function onKey(e) {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(null); }
          else if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
            if (e.target === range) return;
            e.preventDefault();
            if (e.key === "ArrowLeft") st.x += 10; else if (e.key === "ArrowRight") st.x -= 10;
            else if (e.key === "ArrowUp") st.y += 10; else st.y -= 10;
            draw();
          }
        }
        document.addEventListener("keydown", onKey, true);

        box.addEventListener("click", function (e) {
          var b = e.target.closest("[data-crop]");
          if (!b) { if (e.target === box) close(null); return; }
          if (b.getAttribute("data-crop") === "cancel") { close(null); return; }
          // вырезаем видимый квадрат из исходного фото в полном качестве
          var s = base * st.zoom;
          var sw = VIEW / s, sx = iw / 2 - (VIEW / 2 + st.x) / s, sy = ih / 2 - (VIEW / 2 + st.y) / s;
          var out = Math.min(size, Math.round(sw));   // маленькое фото не растягиваем
          out = Math.max(out, 64);
          var cv = document.createElement("canvas");
          cv.width = cv.height = out;
          var cx = cv.getContext("2d");
          cx.imageSmoothingQuality = "high";
          cx.fillStyle = "#fff";
          cx.fillRect(0, 0, out, out);
          cx.drawImage(img, sx, sy, sw, sw, 0, 0, out, out);
          b.disabled = true;
          toBlob(cv).then(function (blob) { close(blob); });
        });

        draw();
        box.querySelector("[data-crop=ok]").focus();
      });
    });
  }

  U.crop = { open: open };
})(window.ULA);
