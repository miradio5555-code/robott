// =====================================================
// ULA FACTORY — свой маленький 3D-движок (WebGL2, без библиотек и картинок со стороны).
// Всё, что видно в 3D, собрано из кода: коробки с фасками, цилиндры, шары, сетки. Свет — солнце с мягкой тенью и небо.
//
// U.gl3.ok() — умеет ли устройство 3D;  new U.gl3.Mesh() — сборщик фигур;  U.gl3.view(o) — холст: рисует, только пока его видно,
// на слабом телефоне сам снижает чёткость. Сцены — js/scene3d.js.
// =====================================================
(function (U) {
  "use strict";
  var PI = Math.PI, sin = Math.sin, cos = Math.cos;

  // ---------- матрицы (по столбцам) ----------
  var M = {
    id: function () { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; },
    mul: function (a, b) {
      var o = new Array(16);
      for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      return o;
    },
    all: function () { return Array.prototype.reduce.call(arguments, M.mul); },
    move: function (x, y, z) { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]; },
    size: function (x, y, z) { return [x, 0, 0, 0, 0, y == null ? x : y, 0, 0, 0, 0, z == null ? x : z, 0, 0, 0, 0, 1]; },
    rx: function (a) { var s = sin(a), c = cos(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; },
    ry: function (a) { var s = sin(a), c = cos(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; },
    rz: function (a) { var s = sin(a), c = cos(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; },
    persp: function (fov, asp, n, f) { var k = 1 / Math.tan(fov / 2); return [k / asp, 0, 0, 0, 0, k, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]; },
    ortho: function (r, n, f) { return [1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1]; },
    look: function (e, t) {
      var z = norm([e[0] - t[0], e[1] - t[1], e[2] - t[2]]), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
      return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1];
    }
  };
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function norm(a) { var l = Math.sqrt(dot(a, a)) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function put(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]; }
  function dir(m, p) { return norm([m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]]); }
  function rgb(h) { return typeof h === "string" ? [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)] : h; }
  function mix(a, b, k) { a = rgb(a); b = rgb(b); k = Math.max(0, Math.min(1, k)); return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }

  // ---------- сборщик фигур: каждая точка — место, нормаль, цвет, свечение (окна вечером) ----------
  function Mesh() { this.p = []; this.n = []; this.c = []; this.m = M.id(); }
  Mesh.prototype = {
    at: function (m, fn) { var was = this.m; this.m = M.mul(was, m); fn(this); this.m = was; return this; },
    v: function (p, n, col, glow) { p = put(this.m, p); n = dir(this.m, n); this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.c.push(col[0], col[1], col[2], glow || 0); },
    tri: function (a, b, d, col, glow, n) { n = n || norm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - a[0], d[1] - a[1], d[2] - a[2]])); var f = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - a[0], d[1] - a[1], d[2] - a[2]]), z; if (dot(f, n) < 0) { z = b; b = d; d = z; } col = rgb(col); this.v(a, n, col, glow); this.v(b, n, col, glow); this.v(d, n, col, glow); },
    quad: function (a, b, d, e, col, glow, n) { this.tri(a, b, d, col, glow, n); this.tri(a, d, e, col, glow, n); },
    // коробка: (x, z) — середина, y — низ. bev — фаска, она ловит блик и убирает «компьютерную» остроту
    box: function (x, y, z, w, h, d, col, bev, glow) {
      var self = this, H = [w / 2, h / 2, d / 2], C = [x, y + h / 2, z], b = Math.min(bev == null ? .02 : bev, w / 3, h / 3, d / 3);
      function P(s, i, inset) { return [0, 1, 2].map(function (k) { return C[k] + s[k] * (H[k] - (k === i || !inset ? 0 : b)); }); }
      [0, 1, 2].forEach(function (i) {
        var j = (i + 1) % 3, k = (i + 2) % 3;
        [-1, 1].forEach(function (s) {
          function q(u, v) { var o = [0, 0, 0]; o[i] = s; o[j] = u; o[k] = v; return P(o, i, b); }
          var n = [0, 0, 0]; n[i] = s;
          if (s > 0) self.quad(q(-1, -1), q(1, -1), q(1, 1), q(-1, 1), col, glow, n); else self.quad(q(-1, -1), q(-1, 1), q(1, 1), q(1, -1), col, glow, n);
          if (!b) return;
          [-1, 1].forEach(function (u) {   // рёбра между гранями i и j
            function e(f, v) { var o = [0, 0, 0]; o[i] = s; o[j] = u; o[k] = v; return P(o, f, 1); }
            var m = [0, 0, 0]; m[i] = s; m[j] = u; m = norm(m);
            if (s * u > 0) self.quad(e(i, -1), e(j, -1), e(j, 1), e(i, 1), col, glow, m); else self.quad(e(i, -1), e(i, 1), e(j, 1), e(j, -1), col, glow, m);
          });
        });
      });
      if (b) [-1, 1].forEach(function (sx) { [-1, 1].forEach(function (sy) { [-1, 1].forEach(function (sz) {
        var s = [sx, sy, sz], a = P(s, 0, 1), e = P(s, 1, 1), g = P(s, 2, 1), n = norm(s);
        if (sx * sy * sz > 0) self.tri(a, e, g, col, glow, n); else self.tri(a, g, e, col, glow, n);
      }); }); });
      return this;
    },
    // цилиндр или конус вдоль y; smooth — круглый, иначе гранёный
    cyl: function (x, y, z, r0, r1, h, seg, col, smooth, glow) {
      col = rgb(col);
      var k = (r0 - r1) / h;
      for (var i = 0; i < seg; i++) {
        var a = i / seg * 2 * PI, b = (i + 1) / seg * 2 * PI, m = (a + b) / 2;
        var A = [x + cos(a) * r0, y, z + sin(a) * r0], B = [x + cos(b) * r0, y, z + sin(b) * r0], D = [x + cos(b) * r1, y + h, z + sin(b) * r1], E = [x + cos(a) * r1, y + h, z + sin(a) * r1];
        var na = norm([cos(smooth ? a : m), k, sin(smooth ? a : m)]), nb = norm([cos(smooth ? b : m), k, sin(smooth ? b : m)]);
        this.v(A, na, col, glow); this.v(D, nb, col, glow); this.v(B, nb, col, glow);
        if (r1 > 0) { this.v(A, na, col, glow); this.v(E, na, col, glow); this.v(D, nb, col, glow); this.tri([x, y + h, z], D, E, col, glow, [0, 1, 0]); }
        if (r0 > 0) this.tri([x, y, z], A, B, col, glow, [0, -1, 0]);
      }
      return this;
    },
    ball: function (x, y, z, r, col, ky, seg, flat) {
      seg = seg || 10; ky = ky || 1; col = rgb(col);
      var rows = Math.ceil(seg / 2), self = this;
      function P(i, j) { var a = i / rows * PI, b = j / seg * 2 * PI; return [sin(a) * cos(b), cos(a), sin(a) * sin(b)]; }
      function W(q) { return [x + q[0] * r, y + q[1] * r * ky, z + q[2] * r]; }
      for (var i = 0; i < rows; i++) for (var j = 0; j < seg; j++) {
        var a = P(i, j), b = P(i, j + 1), d = P(i + 1, j + 1), e = P(i + 1, j);
        [[a, b, d], [a, d, e]].forEach(function (t) {
          var f = flat ? norm([t[0][0] + t[1][0] + t[2][0], t[0][1] + t[1][1] + t[2][1], t[0][2] + t[1][2] + t[2][2]]) : null;
          var k = cross([t[1][0] - t[0][0], t[1][1] - t[0][1], t[1][2] - t[0][2]], [t[2][0] - t[0][0], t[2][1] - t[0][1], t[2][2] - t[0][2]]);
          if (dot(k, t[0]) + dot(k, t[2]) < 0) t.reverse();
          t.forEach(function (q) { self.v(W(q), f || q, col); });
        });
      }
      return this;
    },
    // двускатная крыша: конёк вдоль x
    roof: function (x, y, z, w, h, d, col, over) {
      over = over || 0; w += over * 2; d += over * 2;
      var a = [x - w / 2, y, z + d / 2], b = [x + w / 2, y, z + d / 2], e = [x + w / 2, y, z - d / 2], f = [x - w / 2, y, z - d / 2], g = [x - w / 2, y + h, z], k = [x + w / 2, y + h, z];
      this.quad(a, b, k, g, col); this.quad(e, f, g, k, col); this.tri(b, e, k, col); this.tri(f, a, g, col); this.quad(f, e, b, a, col);
      return this;
    }
  };

  // ---------- шейдеры ----------
  var VS = "#version 300 es\nprecision highp float;layout(location=0)in vec3 p;layout(location=1)in vec3 n;layout(location=2)in vec4 c;layout(location=3)in vec2 u;" +
    "uniform vec3 bend;uniform mat4 VP,W,L;out vec3 N,P;out vec4 C,S;out vec2 T;void main(){vec4 w=W*vec4(p,1.);P=w.xyz;N=mat3(W)*n;C=c;T=u;S=L*vec4(w.xyz+normalize(N)*.03,1.);w.y-=bend.x*dot(w.xz,w.xz);gl_Position=VP*w;}";
  var FS = "#version 300 es\nprecision highp float;precision highp sampler2DShadow;in vec3 N,P;in vec4 C,S;in vec2 T;uniform sampler2DShadow sh;uniform sampler2D tx;uniform vec3 sun,sunC,sky,gnd,eye,bend;uniform float night,time,alpha,texel;uniform int mode;out vec4 o;" +
    "float shade(){vec3 q=S.xyz/S.w*.5+.5;if(q.x<0.||q.y<0.||q.x>1.||q.y>1.||q.z>1.)return 1.;q.z-=.0012;float s=0.;for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)s+=texture(sh,vec3(q.xy+vec2(i,j)*texel*1.35,q.z));return s/9.;}" +
    "void main(){float s=shade();if(mode==3){float a=(1.-s)*.30*alpha*(1.-smoothstep(.5,1.,length(T)));o=vec4(vec3(.20,.06,.05)*a,a);return;}" +
    "vec3 n=normalize(N),v=normalize(eye-P);vec4 b=C;if(mode==1){b=texture(tx,T);if(b.a<.02)discard;b.a=0.;}vec3 k=pow(b.rgb,vec3(2.2));float gl=mode==1?0.:b.a;" +
    "if(mode==2){float w=sin(P.x*5.+time*1.1)*.5+sin(P.z*7.-time*1.4+P.x*3.)*.5;n=normalize(vec3(w*.07,1.,cos(P.x*4.+P.z*5.+time)*.07));}" +
    "float d=max(dot(n,sun),0.)*s,h=n.y*.5+.5;vec3 r=reflect(-sun,n);float sp=pow(max(dot(r,v),0.),mode==2?90.:22.)*s;" +
    "vec3 l=sunC*d+mix(gnd,sky,h);vec3 x=k*l+sunC*sp*(mode==2?.9:.07);x+=sky*pow(1.-max(dot(n,v),0.),4.)*(mode==2?.35:.05);" +
    "x=mix(x,k*2.1,gl*night);x=x/(1.+max(max(x.r,x.g),x.b)*.12);float a=alpha;if(bend.z>0.)a*=1.-smoothstep(bend.y,bend.z,length(P.xz));o=vec4(pow(x,vec3(1./2.2))*a,a);}";
  var DV = "#version 300 es\nprecision highp float;layout(location=0)in vec3 p;uniform mat4 VP,W;void main(){gl_Position=VP*W*vec4(p,1.);}", DF = "#version 300 es\nprecision mediump float;void main(){}";

  function prog(g, v, f) {
    var p = g.createProgram();
    [[g.VERTEX_SHADER, v], [g.FRAGMENT_SHADER, f]].forEach(function (x) { var s = g.createShader(x[0]); g.shaderSource(s, x[1]); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS) && !g.isContextLost()) throw new Error(g.getShaderInfoLog(s)); g.attachShader(p, s); });
    g.linkProgram(p);
    var u = {}, n = g.getProgramParameter(p, g.ACTIVE_UNIFORMS) || 0;
    for (var i = 0; i < n; i++) { var a = g.getActiveUniform(p, i).name; u[a] = g.getUniformLocation(p, a); }
    return { p: p, u: u };
  }
  var can = null;
  // Видеокарты нет, 3D рисует процессор: браузер не всегда об этом предупреждает, а страница потом тормозит — показываем обычную картинку
  function soft(g) {
    var d = g.getExtension("WEBGL_debug_renderer_info");
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(String(g.getParameter(d ? d.UNMASKED_RENDERER_WEBGL : g.RENDERER) || ""));
  }
  function ok() {
    if (can !== null) return can;
    can = false;
    try {
      if (navigator.connection && navigator.connection.saveData) return can;
      var g = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: !window.__gl3force });
      if (g) { can = !!window.__gl3force || !soft(g); var x = g.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); }
    } catch (e) { can = false; }
    return can;
  }

  // ---------- холст ----------
  // o: { build(v) → один раз, frame(v, время, шаг) → список для рисования, radius — что накрывает тень, lost() }
  // предмет: { g: v.geo(mesh), m: матрица, mode: 0 цвет | 1 рисунок | 2 вода | 3 только тень, tex, alpha, noShadow }
  function view(o) {
    var cv = document.createElement("canvas"), g = cv.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: "low-power" });
    if (!g) return null;
    var main = prog(g, VS, FS), depth = prog(g, DV, DF), SZ = 2048, raf = 0, last = 0, seen = true, slow = 0, cnt = 0, q = Math.min(2, window.devicePixelRatio || 1), dirty = true, t0 = performance.now(), dead = false, drawn = false;
    var tex = g.createTexture(), fb = g.createFramebuffer(), white = g.createTexture();
    g.bindTexture(g.TEXTURE_2D, tex); g.texStorage2D(g.TEXTURE_2D, 1, g.DEPTH_COMPONENT24, SZ, SZ);
    [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE], [g.TEXTURE_COMPARE_MODE, g.COMPARE_REF_TO_TEXTURE], [g.TEXTURE_COMPARE_FUNC, g.LEQUAL]].forEach(function (x) { g.texParameteri(g.TEXTURE_2D, x[0], x[1]); });
    g.bindFramebuffer(g.FRAMEBUFFER, fb); g.framebufferTexture2D(g.FRAMEBUFFER, g.DEPTH_ATTACHMENT, g.TEXTURE_2D, tex, 0); g.drawBuffers([g.NONE]); g.readBuffer(g.NONE); g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.bindTexture(g.TEXTURE_2D, white); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, 1, 1, 0, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));

    var v = {
      el: cv, gl: g, night: 0, eye: [0, 8, 16], to: [0, 0, 0], fov: .5, sun: norm([-.55, .78, .5]), live: true, bend: [0, 0, 0],   // bend: изгиб земли, с какого и до какого расстояния даль тает
      geo: function (m, uv) {
        var a = g.createVertexArray(), n = m.p.length / 3, bs = []; g.bindVertexArray(a);
        [[0, new Float32Array(m.p), 3, g.FLOAT, false], [1, new Float32Array(m.n), 3, g.FLOAT, false], [2, new Uint8Array(m.c.map(function (x, i) { return Math.max(0, Math.min(255, i % 4 === 3 ? x * 255 : x)); })), 4, g.UNSIGNED_BYTE, true]].concat(uv ? [[3, new Float32Array(uv), 2, g.FLOAT, false]] : []).forEach(function (x) {
          bs.push(g.createBuffer()); g.bindBuffer(g.ARRAY_BUFFER, bs[bs.length - 1]); g.bufferData(g.ARRAY_BUFFER, x[1], g.STATIC_DRAW); g.enableVertexAttribArray(x[0]); g.vertexAttribPointer(x[0], x[2], x[3], x[4], 0, 0);
        });
        g.bindVertexArray(null);
        return { a: a, n: n, b: bs };
      },
      free: function (x) { if (x) { g.deleteVertexArray(x.a); x.b.forEach(function (b) { g.deleteBuffer(b); }); } },   // сцена меняется весь день — память не копим
      tex: function (canvas, old) {
        var x = old || g.createTexture(); g.bindTexture(g.TEXTURE_2D, x); g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, true); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, canvas); g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);
        g.generateMipmap(g.TEXTURE_2D); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
        var an = g.getExtension("EXT_texture_filter_anisotropic"); if (an) g.texParameterf(g.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 4);
        return x;
      },
      // точка мира → точка на экране холста
      spot: function (p) { p = [p[0], p[1] - v.bend[0] * (p[0] * p[0] + p[2] * p[2]), p[2]]; var m = v.vp, w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; return [((m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w * .5 + .5) * cv.clientWidth, (.5 - (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w * .5) * cv.clientHeight, w]; },
      wake: function () { dirty = true; if (!raf && !dead) { last = 0; raf = requestAnimationFrame(step); } },
      draw: function (now) { render(now || performance.now(), 0); }
    };
    function render(now, dt) {
      var w = cv.clientWidth, h = cv.clientHeight; if (!w || !h || g.isContextLost()) return;
      var W = Math.round(w * q), H = Math.round(h * q); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      v.asp = w / h;
      var list = o.frame(v, (now - t0) / 1000, dt), R = o.radius || 12, s = v.sun, L = M.mul(M.ortho(R, 1, R * 4), M.look([s[0] * R * 2, s[1] * R * 2, s[2] * R * 2], [0, 0, 0]));
      v.vp = M.mul(M.persp(v.fov, v.asp, .5, 90), M.look(v.eye, v.to));
      if (o.after) o.after(v);
      g.enable(g.DEPTH_TEST); g.enable(g.CULL_FACE); g.cullFace(g.BACK); g.disable(g.BLEND); g.depthMask(true);
      g.bindFramebuffer(g.FRAMEBUFFER, fb); g.viewport(0, 0, SZ, SZ); g.clear(g.DEPTH_BUFFER_BIT); g.useProgram(depth.p); g.uniformMatrix4fv(depth.u.VP, false, L); g.enable(g.POLYGON_OFFSET_FILL); g.polygonOffset(1.5, 3);
      list.forEach(function (x) { if (x.mode > 1 || x.noShadow) return; g.uniformMatrix4fv(depth.u.W, false, x.m || M.id()); g.bindVertexArray(x.g.a); g.drawArrays(g.TRIANGLES, 0, x.g.n); });
      g.disable(g.POLYGON_OFFSET_FILL); g.bindFramebuffer(g.FRAMEBUFFER, null); g.viewport(0, 0, W, H); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
      var N = v.night, u = main.u; g.useProgram(main.p);
      function c3(a, b) { return [a[0] + (b[0] - a[0]) * N, a[1] + (b[1] - a[1]) * N, a[2] + (b[2] - a[2]) * N]; }
      g.uniformMatrix4fv(u.VP, false, v.vp); g.uniformMatrix4fv(u.L, false, L); g.uniform3fv(u.sun, s); g.uniform3fv(u.eye, v.eye); g.uniform3fv(u.sunC, c3([1.22, 1.10, .94], [.36, .27, .27])); g.uniform3fv(u.sky, c3([.58, .60, .65], [.19, .16, .19])); g.uniform3fv(u.gnd, c3([.30, .25, .22], [.10, .07, .08]));
      g.uniform3fv(u.bend, v.bend); g.uniform1f(u.night, N); g.uniform1f(u.time, (now - t0) / 1000); g.uniform1f(u.texel, 1 / SZ);
      g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, tex); g.uniform1i(u.sh, 0); g.uniform1i(u.tx, 1); g.activeTexture(g.TEXTURE1);
      list.forEach(function (x) {
        var md = x.mode || 0, bl = md > 0 || x.alpha < 1;
        if (bl) { g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); } else g.disable(g.BLEND);
        g.depthMask(!(md === 3 || x.alpha < 1)); g.bindTexture(g.TEXTURE_2D, x.tex || white);
        g.uniform1i(u.mode, md); g.uniform1f(u.alpha, x.alpha == null ? 1 : x.alpha); g.uniformMatrix4fv(u.W, false, x.m || M.id()); g.bindVertexArray(x.g.a); g.drawArrays(g.TRIANGLES, 0, x.g.n);
      });
      g.depthMask(true); g.bindVertexArray(null);
    }
    function under() { return document.body.classList.contains("no-scroll") && !cv.closest(".modal.open"); }   // поверх открыто окно или помощник — сцену не рисуем, бережём батарею
    function step(now) {
      raf = 0;
      if (dead || !cv.isConnected || document.hidden || !seen || (drawn && under())) return;
      var dt = last ? now - last : 16;
      if (last && dt < 600) { slow += dt; if (++cnt === 40 || (cnt > 7 && slow > 2000)) { if (slow / cnt > 24 && q > 1) q = Math.max(1, q * .75); else if (slow / cnt > 45) v.live = v.live && !v.weak && (v.weak = true); slow = cnt = 0; } }   // не успевает — снижаем чёткость, потом движение
      last = now; dirty = false; drawn = true;
      render(now, Math.min(50, dt) / 1000);
      if (v.live || v.busy || dirty) raf = requestAnimationFrame(step);
    }
    if (window.IntersectionObserver) new IntersectionObserver(function (e) { seen = e[e.length - 1].isIntersecting; if (seen) v.wake(); }).observe(cv);
    if (window.ResizeObserver) new ResizeObserver(function () { v.wake(); }).observe(cv);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) v.wake(); });
    new MutationObserver(function () { if (!under()) v.wake(); }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    cv.addEventListener("webglcontextlost", function () { dead = true; if (o.lost) o.lost(); });
    o.build(v);
    return v;
  }

  U.gl3 = { ok: ok, view: view, Mesh: Mesh, M: M, norm: norm, mix: mix, rgb: rgb };
})(window.ULA);
