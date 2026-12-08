(function () {
  'use strict';
  var S = window.Shared, W = S.WEAPONS, ORDER = S.WEAPON_ORDER;
  var $ = function (id) { return document.getElementById(id); };
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };
  var clamp = S.clamp;
  var settings = { sound: true, volume: 0.8, shots: true, steps: true, hits: true, autorun: true, sens: 1,
    asens: 1, ysens: 1, tsens: 1, accel: 0.35, raw: true, gyro: false, gsens: 1, ginvx: false, ginvy: false, gfxm: '0', voice: true };
  (function loadSettings() {
    try {
      var raw = store.get('arena-settings', null);
      if (raw) {
        var sv = JSON.parse(raw);
        for (var k in settings) if (sv && k in sv && typeof sv[k] === typeof settings[k]) settings[k] = sv[k];
      } else {
        var old = parseFloat(store.get('arena-sens', ''));
        if (old) settings.sens = old;
      }
    } catch (e) {}
  })();
  function saveSettings() { store.set('arena-settings', JSON.stringify(settings)); }
  var BASE_FOV = 75;
  var pendX = 0, pendY = 0; // toxunma ilə baxış: yumşaldılmış növbə
  var IS_TOUCH = false;
  try { IS_TOUCH = (('ontouchstart' in window) || navigator.maxTouchPoints > 0) && !!window.matchMedia && window.matchMedia('(pointer: coarse)').matches; } catch (e) {}
  var MODE_NAMES = { ffa: 'Hamı hamıya qarşı', tdm: 'Komanda döyüşü', coop: 'Birgə: botlara qarşı', zombie: 'Zombi salqını', br: 'Battle Royale', ctf: 'Bayraq tutma' };
  var TEAM_NAMES = { red: 'Qırmızı', blue: 'Mavi' };

  if (typeof THREE === 'undefined') {
    $('err').textContent = '3D mühərriki (Three.js) yüklənmədi. İnternet bağlantısını yoxlayın.';
    return;
  }

  /* ======================= Renderer və səhnələr ======================= */
  // Rəng boru kəməri: hex rənglər xətti fəzaya çevrilir, çıxış sRGB + filmik ton xəritəsi (real kamera kimi kontrast)
  var REAL = store.get('arena-real', '1') !== '0';
  var BUMP = REAL && store.get('arena-bump', IS_TOUCH ? '0' : '1') !== '0';
  if (REAL) (function () {
    var sh = THREE.Color.prototype.setHex;
    THREE.Color.prototype.setHex = function (hex) { sh.call(this, hex); return this.convertSRGBToLinear(); };
    var CT = THREE.CanvasTexture;
    THREE.CanvasTexture = function () { var t = new (Function.prototype.bind.apply(CT, [null].concat([].slice.call(arguments))))(); t.encoding = THREE.sRGBEncoding; return t; };
    THREE.CanvasTexture.prototype = CT.prototype;
  })();
  var canvas = $('c');
  if (REAL) { canvas.style.filter = 'none'; document.body.classList.add('real'); }
  var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, IS_TOUCH ? 1.5 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false; // kölgə xəritəsi hər 2-ci kadrda və ya günəş qutusu hərəkət edəndə yenilənir
  renderer.autoClear = false; // iki keçid: dünya, sonra silah
  if (REAL) { renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = store.get('arena-tm', '1') !== '0' ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping; renderer.toneMappingExposure = 0.9; }
  var maxAniso = 4;
  try { maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy()); } catch (e) {}

  var HORIZON = 0xcfdde8;
  var scene = new THREE.Scene();
  scene.background = new THREE.Color(HORIZON);
  scene.fog = new THREE.Fog(HORIZON, 55, 200);

  var camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.05, 300);
  camera.rotation.order = 'YXZ';
  scene.add(camera);

  // silah üçün ayrıca səhnə və kamera: divara girmir, öz işığı var
  var vmScene = new THREE.Scene();
  var vmCamera = new THREE.PerspectiveCamera(60, 1, 0.01, 10);
  vmScene.add(new THREE.HemisphereLight(0xffffff, 0x6a6a6a, 0.75));
  var vmSun = new THREE.DirectionalLight(0xfff0d0, 1.0);
  vmSun.position.set(1, 1.4, 0.6);
  vmScene.add(vmSun);
  var vmFill = new THREE.DirectionalLight(0x9db8ff, 0.35);
  vmFill.position.set(-1, 0.2, 0.8);
  vmScene.add(vmFill);

  /* ---- işıq ---- */
  var hemi = new THREE.HemisphereLight(0xcfe0ff, 0x7a6a55, REAL ? 0.55 : 0.8);
  scene.add(hemi);
  var SUN_POS = new THREE.Vector3(-25, 40, 15);
  var sun = new THREE.DirectionalLight(0xffe8c4, REAL ? 1.55 : 0.95);
  sun.position.copy(SUN_POS);
  sun.castShadow = true;
  sun.shadow.mapSize.set(IS_TOUCH ? 1024 : 2048, IS_TOUCH ? 1024 : 2048);
  sun.shadow.camera.left = -40; sun.shadow.camera.right = 40;
  sun.shadow.camera.top = 40; sun.shadow.camera.bottom = -40;
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 120;
  sun.shadow.bias = -0.0004;
  scene.add(sun);
  scene.add(sun.target);
  // ağız alovu işığı: daimi, yalnız intensivliyi dəyişir (shader yenidən qurulmasın)
  var flashLight = new THREE.PointLight(0xffc870, 0, 14);
  scene.add(flashLight);
  var flashLightUntil = 0;

  /* ======================= Teksturlar ======================= */
  function rng(seed) { return function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }
  function canvasTex(size, draw, noRepeat) {
    var c = document.createElement('canvas');
    c.width = c.height = size;
    draw(c.getContext('2d'), size);
    var t = new THREE.CanvasTexture(c);
    if (!noRepeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = maxAniso;
    return t;
  }
  function dots(g, s, n, maxA, r, light) {
    for (var i = 0; i < n; i++) {
      g.fillStyle = (light ? 'rgba(255,255,255,' : 'rgba(0,0,0,') + (r() * maxA) + ')';
      g.fillRect(r() * s, r() * s, 1 + r() * 3, 1 + r() * 3);
    }
  }
  function stripes(g, x, y, w, h, step, thick) {
    g.save();
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.fillStyle = '#e8b81c'; g.fillRect(x, y, w, h);
    g.strokeStyle = '#1b1b1b'; g.lineWidth = thick;
    for (var k = -h; k < w + h; k += step) {
      g.beginPath(); g.moveTo(x + k, y + h); g.lineTo(x + k + h, y); g.stroke();
    }
    g.restore();
  }

  var tFloor = canvasTex(512, function (g, s) {
    var r = rng(11);
    for (var ty = 0; ty < 2; ty++) for (var tx = 0; tx < 2; tx++) {
      var l = (r() - 0.5) * 14;
      g.fillStyle = 'rgb(' + ((139 + l) | 0) + ',' + ((143 + l) | 0) + ',' + ((147 + l) | 0) + ')';
      g.fillRect(tx * 256, ty * 256, 256, 256);
    }
    dots(g, s, 2500, 0.10, r, false);
    dots(g, s, 1200, 0.08, r, true);
    for (var i = 0; i < 7; i++) {
      g.fillStyle = 'rgba(40,40,40,0.06)';
      g.beginPath(); g.ellipse(r() * s, r() * s, 20 + r() * 60, 10 + r() * 30, r() * 3, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = 'rgba(30,32,36,.55)'; g.lineWidth = 3;
    g.strokeRect(0, 0, s, s);
    g.beginPath(); g.moveTo(256, 0); g.lineTo(256, s); g.moveTo(0, 256); g.lineTo(s, 256); g.stroke();
  });
  tFloor.repeat.set(8, 8);

  var tGround = canvasTex(256, function (g, s) {
    var r = rng(5);
    g.fillStyle = '#6d7a52'; g.fillRect(0, 0, s, s);
    for (var i = 0; i < 40; i++) {
      g.fillStyle = 'rgba(' + (r() < 0.5 ? '130,140,95' : '90,95,60') + ',' + (0.1 + r() * 0.15) + ')';
      g.beginPath(); g.ellipse(r() * s, r() * s, 10 + r() * 30, 6 + r() * 18, r() * 3, 0, Math.PI * 2); g.fill();
    }
    dots(g, s, 1500, 0.2, r, false);
    dots(g, s, 700, 0.12, r, true);
  });
  tGround.repeat.set(70, 70);

  var tWood = canvasTex(256, function (g, s) {
    var r = rng(21);
    g.fillStyle = '#b88a52'; g.fillRect(0, 0, s, s);
    for (var i = 0; i < 4; i++) {
      var l = (r() - 0.5) * 30;
      g.fillStyle = 'rgb(' + ((184 + l) | 0) + ',' + ((138 + l) | 0) + ',' + ((82 + l) | 0) + ')';
      g.fillRect(i * 64 + 2, 0, 60, s);
      g.strokeStyle = 'rgba(60,35,10,.5)'; g.lineWidth = 2; g.strokeRect(i * 64 + 2, 0, 60, s);
      for (var j = 0; j < 14; j++) {
        g.strokeStyle = 'rgba(80,50,20,' + (0.08 + r() * 0.12) + ')';
        var x = i * 64 + 6 + r() * 52;
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (r() - 0.5) * 6, s); g.stroke();
      }
    }
    g.strokeStyle = '#6d4620'; g.lineWidth = 18; g.strokeRect(9, 9, s - 18, s - 18);
    g.lineWidth = 12; g.beginPath(); g.moveTo(14, 14); g.lineTo(s - 14, s - 14); g.moveTo(s - 14, 14); g.lineTo(14, s - 14); g.stroke();
    g.fillStyle = '#2a2a2a';
    [[16, 16], [s - 16, 16], [16, s - 16], [s - 16, s - 16]].forEach(function (p) { g.beginPath(); g.arc(p[0], p[1], 4, 0, 6.3); g.fill(); });
  });

  var tMil = canvasTex(256, function (g, s) {
    var r = rng(31);
    g.fillStyle = '#55633f'; g.fillRect(0, 0, s, s);
    dots(g, s, 1200, 0.18, r, false);
    g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 4;
    g.strokeRect(6, 6, s - 12, s - 12); g.strokeRect(24, 24, s - 48, s - 48);
    g.fillStyle = '#2b3220';
    [[34, 34], [s - 34, 34], [34, s - 34], [s - 34, s - 34]].forEach(function (p) { g.beginPath(); g.arc(p[0], p[1], 5, 0, 6.3); g.fill(); });
    g.fillStyle = 'rgba(235,230,200,.8)'; g.font = 'bold 40px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('AMMO', s / 2, s / 2 - 8);
    g.font = 'bold 20px sans-serif'; g.fillText('M-24 / 50', s / 2, s / 2 + 28);
    for (var i = 0; i < 8; i++) {
      g.strokeStyle = 'rgba(110,70,30,' + (0.1 + r() * 0.12) + ')'; g.lineWidth = 3;
      var x = 20 + r() * (s - 40); g.beginPath(); g.moveTo(x, 20); g.lineTo(x + (r() - 0.5) * 10, 40 + r() * 120); g.stroke();
    }
  });

  var tBunker = canvasTex(256, function (g, s) {
    var r = rng(41);
    g.fillStyle = '#8e9499'; g.fillRect(0, 0, s, s);
    dots(g, s, 2200, 0.12, r, false);
    dots(g, s, 1000, 0.09, r, true);
    g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 3;
    for (var y = 0; y <= s; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke(); }
    g.beginPath(); g.moveTo(128, 0); g.lineTo(128, s); g.stroke();
    g.fillStyle = 'rgba(0,0,0,.35)';
    for (var yy = 32; yy < s; yy += 64) for (var xx = 32; xx < s; xx += 96) { g.beginPath(); g.arc(xx, yy, 4, 0, 6.3); g.fill(); }
    for (var i = 0; i < 5; i++) { g.fillStyle = 'rgba(30,30,30,.07)'; g.fillRect(r() * s, 0, 8 + r() * 20, s); }
  });

  var tPillar = canvasTex(256, function (g, s) {
    var r = rng(51);
    g.fillStyle = '#8e9499'; g.fillRect(0, 0, s, s);
    dots(g, s, 1800, 0.12, r, false);
    stripes(g, 0, 0, s, 64, 40, 18);
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, 64, s, 3);
  });

  function drawContainer(base, seed) {
    return canvasTex(256, function (g, s) {
      var r = rng(seed);
      g.fillStyle = base; g.fillRect(0, 0, s, s);
      for (var x = 0; x < s; x += 16) {
        g.fillStyle = 'rgba(0,0,0,.20)'; g.fillRect(x, 0, 6, s);
        g.fillStyle = 'rgba(255,255,255,.10)'; g.fillRect(x + 8, 0, 4, s);
      }
      g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(0, 0, s, 14); g.fillRect(0, s - 14, s, 14);
      g.fillStyle = 'rgba(235,235,225,.8)'; g.font = 'bold 22px sans-serif'; g.textAlign = 'center';
      g.fillText('EL-' + (1000 + ((seed * 37) % 8000)), s / 2, s / 2);
      for (var i = 0; i < 10; i++) {
        g.strokeStyle = 'rgba(90,50,20,' + (0.08 + r() * 0.14) + ')'; g.lineWidth = 3 + r() * 4;
        var x2 = r() * s; g.beginPath(); g.moveTo(x2, 14); g.lineTo(x2 + (r() - 0.5) * 12, 40 + r() * 160); g.stroke();
      }
      dots(g, s, 900, 0.14, r, false);
    });
  }
  var tCont = [drawContainer('#a8402f', 61), drawContainer('#2f5f8a', 62), drawContainer('#4a7a4a', 63)];

  var tWall = canvasTex(256, function (g, s) {
    var r = rng(71);
    g.fillStyle = '#4b545c'; g.fillRect(0, 0, s, s);
    dots(g, s, 1800, 0.14, r, false);
    dots(g, s, 700, 0.08, r, true);
    g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(128, 0); g.lineTo(128, s); g.moveTo(0, 128); g.lineTo(s, 128); g.stroke();
    g.strokeRect(0, 0, s, s);
    stripes(g, 0, s - 22, s, 22, 26, 10);
  });

  var tWindows = canvasTex(128, function (g, s) {
    var r = rng(81);
    g.fillStyle = '#4f5a66'; g.fillRect(0, 0, s, s);
    for (var y = 0; y < 8; y++) for (var x = 0; x < 8; x++) {
      g.fillStyle = r() < 0.28 ? '#ffe9a8' : '#222b35';
      g.fillRect(x * 16 + 3, y * 16 + 3, 10, 10);
    }
  });

  // Tekstura rəngindən yüksəklik (bump) xəritəsi: çatlar, tikişlər, qrunt dənələri işığa reaksiya verir
  function bumpOf(tex) {
    var src = tex.image, c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    var g = c.getContext('2d');
    try { g.filter = 'grayscale(1) contrast(1.3) blur(0.8px)'; } catch (e) {}
    g.drawImage(src, 0, 0);
    var t = new THREE.CanvasTexture(c);
    t.encoding = THREE.LinearEncoding;
    t.wrapS = tex.wrapS; t.wrapT = tex.wrapT; t.anisotropy = tex.anisotropy;
    return t;
  }
  function grassMat(tex) { var m = lambert(tex, 0x0a0a0a, 3, 0.45); if (REAL) m.color.setRGB(0.52, 0.55, 0.42); return m; }
  function lambert(tex, spec, shin, bump) {
    if (!REAL) return new THREE.MeshLambertMaterial({ map: tex });
    var o = { map: tex, specular: spec == null ? 0x1c1c1c : spec, shininess: shin || 14 };
    if (BUMP) { o.bumpMap = bumpOf(tex); o.bumpScale = bump == null ? 0.6 : bump; }
    return new THREE.MeshPhongMaterial(o);
  }
  var matsByKind = {
    crate: lambert(tWood, 0x1a1208, 8, 0.9), mil: lambert(tMil, 0x242a1c, 20), bunker: lambert(tBunker, 0x202020, 10, 0.7), pillar: lambert(tPillar),
    cont0: lambert(tCont[0], 0x5a5a5a, 46, 0.7), cont1: lambert(tCont[1], 0x5a5a5a, 46, 0.7), cont2: lambert(tCont[2], 0x5a5a5a, 46, 0.7),
    wall: lambert(tWall, 0x202428, 14, 0.7), city: lambert(tWindows, 0x666c74, 60, 0.4)
  };

  // Uzaq şəhər üçün fasad teksturaları: mərtəbələr, şüşə, yanan pəncərələr
  var cityReal = null, cityRoof = null;
  function cityRoofMat() { return cityRoof || (cityRoof = new THREE.MeshLambertMaterial({ color: 0x4c5056 })); }
  function cityMats() {
    if (cityReal) return cityReal;
    cityReal = [['#8d949c', '#3c4f63', 301], ['#a39b8c', '#2f3d4a', 302], ['#6f7983', '#23394d', 303], ['#b4b6b8', '#47596b', 304]].map(function (v) {
      var t = canvasTex(256, function (g, s) {
        var r = rng(v[2]);
        g.fillStyle = v[0]; g.fillRect(0, 0, s, s);
        for (var y = 0; y < 8; y++) for (var x = 0; x < 8; x++) {
          var lit = r() < 0.2, wx = x * 32 + 4, wy = y * 32 + 6;
          var gr = g.createLinearGradient(wx, wy, wx, wy + 20);
          if (lit) { gr.addColorStop(0, '#ffe7a8'); gr.addColorStop(1, '#e9b866'); }
          else { gr.addColorStop(0, v[1]); gr.addColorStop(0.5, '#9db6c8'); gr.addColorStop(0.55, v[1]); gr.addColorStop(1, '#16212c'); }
          g.fillStyle = gr; g.fillRect(wx, wy, 24, 20);
        }
        g.fillStyle = 'rgba(0,0,0,.28)';
        for (var f = 0; f < 8; f++) g.fillRect(0, f * 32 + 27, s, 3);
        dots(g, s, 900, 0.1, r, false);
      });
      return lambert(t, 0x555b62, 40, 0.35);
    });
    return cityReal;
  }
  // Təpələr: kələ-kötür, qayalıq və qarlı zirvə
  function noiseMountain(rr, hh, seed) {
    var ge = new THREE.ConeGeometry(rr, hh, 14, 8), p = ge.attributes.position, cols = new Float32Array(p.count * 3), col = new THREE.Color(), rock = new THREE.Color(0x6d6f72), base = new THREE.Color(0x56664c), snow = new THREE.Color(0xf2f5f7);
    for (var i = 0; i < p.count; i++) {
      var y = p.getY(i), t = (y + hh / 2) / hh;
      var n = Math.sin(p.getX(i) * 0.31 + seed) * Math.cos(p.getZ(i) * 0.27 + seed * 1.7) + Math.sin(y * 0.4 + seed);
      var k = 1 + n * 0.11 * (1 - t * 0.5);
      p.setXYZ(i, p.getX(i) * k, y + n * 1.2, p.getZ(i) * k);
      if (t < 0.38) col.copy(base).lerp(rock, t / 0.38); else if (t < 0.72) col.copy(rock); else col.copy(rock).lerp(snow, Math.min(1, (t - 0.72) / 0.12));
      var sh = 0.88 + (n + 2) * 0.05; cols[i * 3] = col.r * sh; cols[i * 3 + 1] = col.g * sh; cols[i * 3 + 2] = col.b * sh;
    }
    ge.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    ge.computeVertexNormals();
    return ge;
  }
  // UV-ləri üzün real ölçüsünə uyğunlaşdırır, tekstura uzanmır
  function scaledBox(w, h, d, tile) {
    var g = new THREE.BoxGeometry(w, h, d);
    var uv = g.attributes.uv;
    var dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (var f = 0; f < 6; f++) {
      for (var v = 0; v < 4; v++) {
        var i = f * 4 + v;
        uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
      }
    }
    uv.needsUpdate = true;
    return g;
  }

  /* ======================= Səma ======================= */
  var skyGroup = new THREE.Group();
  scene.add(skyGroup);
  (function buildSky() {
    var R = 220;
    var geo = new THREE.SphereGeometry(R, 32, 20);
    var pos = geo.attributes.position;
    var cols = new Float32Array(pos.count * 3);
    var cTop = new THREE.Color(0x2f6fb5), cMid = new THREE.Color(0x8fc0e6), cHor = new THREE.Color(HORIZON), cLow = new THREE.Color(0xaab7bf);
    var c = new THREE.Color();
    for (var i = 0; i < pos.count; i++) {
      var y = pos.getY(i) / R;
      if (y < 0) c.copy(cHor).lerp(cLow, Math.min(1, -y * 2));
      else if (y < 0.25) c.copy(cHor).lerp(cMid, y / 0.25);
      else c.copy(cMid).lerp(cTop, Math.min(1, (y - 0.25) / 0.75));
      cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    var dome = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    dome.renderOrder = -10;
    skyGroup.add(dome);
  })();
  function softTex(inner, outer) {
    return canvasTex(128, function (g, s) {
      var gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0, inner); gr.addColorStop(1, outer);
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    }, true);
  }
  var sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: REAL ? canvasTex(128, function (g, s) {
      var gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0, 'rgba(255,252,240,1)'); gr.addColorStop(0.1, 'rgba(255,248,228,0.95)'); gr.addColorStop(0.28, 'rgba(255,232,176,0.22)'); gr.addColorStop(1, 'rgba(255,220,150,0)');
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    }, true) : softTex('rgba(255,246,220,1)', 'rgba(255,220,150,0)'), blending: THREE.AdditiveBlending,
    transparent: true, depthWrite: false, fog: false
  }));
  sunSprite.scale.set(REAL ? 70 : 110, REAL ? 70 : 110, 1);
  sunSprite.position.copy(SUN_POS).normalize().multiplyScalar(200);
  skyGroup.add(sunSprite);

  var cloudGroup = new THREE.Group();
  skyGroup.add(cloudGroup);
  (function buildClouds() {
    var tex = canvasTex(128, function (g, s) {
      var r = rng(91);
      for (var i = 0; i < 14; i++) {
        var x = 30 + r() * 68, y = 50 + r() * 28, rad = 14 + r() * 20;
        var gr = g.createRadialGradient(x, y, 0, x, y, rad);
        gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, 0, s, s);
      }
    }, true);
    var r = rng(92);
    for (var i = 0; i < 12; i++) {
      var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.9, depthWrite: false, fog: false }));
      var a = r() * Math.PI * 2, rad = 150 + r() * 40, y = 35 + r() * 55;
      sp.position.set(Math.cos(a) * rad, y, Math.sin(a) * rad);
      var sc = 60 + r() * 60;
      sp.scale.set(sc * 1.8, sc * 0.7, 1);
      cloudGroup.add(sp);
    }
  })();

  /* ======================= Dünya (xəritəyə görə qurulur) ======================= */
  var world = null, curMapId = '', curMap = null;
  var FOG = { arena: [55, 200], island: [70, 300], town: [14, 85] };
  var SUN_COL = 0xfff0d6;
  function setAtmos(id) {
    var town = id === 'town';
    var col = town ? (REAL ? 0x1a2436 : 0x1c2226) : HORIZON;
    scene.background.setHex(col);
    if (REAL) scene.background.convertLinearToSRGB(); // fon rəngi ton xəritəsindən keçmir: sRGB olaraq saxla
    scene.fog.color.setHex(col);
    skyGroup.visible = !town;
    hemi.color.setHex(town ? 0x6f86a0 : 0xdbeaff); hemi.groundColor.setHex(town ? 0x2a2824 : 0x8c7a62);
    hemi.intensity = town ? (REAL ? 1.35 : 0.55) : (REAL ? 0.6 : 0.8);
    sun.color.setHex(town ? 0x9fb4d8 : SUN_COL); sun.intensity = town ? (REAL ? 1.1 : 0.5) : (REAL ? 1.5 : 0.95);
  }
  var railMat = new THREE.MeshLambertMaterial({ color: 0x2c3138 });
  var marksTex = null;

  // eyni materialı paylaşan çoxlu qutunu bir mesh-ə birləşdirir (daha az çəkiliş çağırışı)
  function Merger(mat) { this.mat = mat; this.p = []; this.n = []; this.u = []; this.i = []; }
  Merger.prototype.add = function (geo, x, y, z) {
    geo.translate(x, y, z);
    var base = this.p.length / 3;
    if (!geo.index) { var cnt = geo.attributes.position.count, sq = new Array(cnt); for (var q = 0; q < cnt; q++) sq[q] = q; geo.setIndex(sq); }
    var pa = geo.attributes.position.array, na = geo.attributes.normal.array, ua = geo.attributes.uv.array, ia = geo.index.array, k;
    for (k = 0; k < pa.length; k++) this.p.push(pa[k]);
    for (k = 0; k < na.length; k++) this.n.push(na[k]);
    for (k = 0; k < ua.length; k++) this.u.push(ua[k]);
    for (k = 0; k < ia.length; k++) this.i.push(ia[k] + base);
    geo.dispose();
  };
  Merger.prototype.mesh = function (cast, recv) {
    if (!this.p.length) return null;
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setIndex(this.i);
    var m = new THREE.Mesh(g, this.mat);
    m.castShadow = cast; m.receiveShadow = recv;
    return m;
  };

  function wallBox(b, i, kind) {
    var hh = b.y1 - b.y0;
    var m = new THREE.Mesh(scaledBox(b.w, hh, b.d, b.wall ? 4 : 2), matsByKind[kind]);
    m.position.set(b.cx, b.y0 + hh / 2, b.cz);
    m.castShadow = !b.wall; m.receiveShadow = true;
    world.add(m);
    if (b.wall) {
      var rail = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.4, 0.35, b.d + 0.4), railMat);
      rail.position.set(b.cx, b.h + 0.17, b.cz);
      world.add(rail);
    } else if (kind === 'bunker') {
      var roof = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.3, 0.2, b.d + 0.3), railMat);
      roof.position.set(b.cx, b.h + 0.1, b.cz);
      roof.castShadow = true;
      world.add(roof);
    }
  }

  function kindOf(b, i) {
    if (b.wall) return 'wall';
    if (b.h === 2.5) return 'cont' + (i % 3);
    if (b.h === 4) return 'pillar';
    if (b.h === 3) return 'bunker';
    if (b.h === 2) return 'mil';
    return 'crate';
  }

  function makeMarksTex(map) {
    var size = map.half * 2 + 4, K = 1024 / size, hs = size / 2;
    function X(v) { return (v + hs) * K; }
    return canvasTex(1024, function (g, s) {
      g.lineWidth = 6; g.strokeStyle = 'rgba(240,236,220,.55)';
      g.beginPath(); g.arc(X(0), X(0), map.half * 0.33 * K, 0, Math.PI * 2); g.stroke();
      g.setLineDash([24, 18]); g.lineWidth = 4; g.strokeStyle = 'rgba(240,236,220,.35)';
      var e = map.half - 1;
      g.beginPath(); g.moveTo(X(-e), X(0)); g.lineTo(X(e), X(0)); g.moveTo(X(0), X(-e)); g.lineTo(X(0), X(e)); g.stroke();
      g.setLineDash([]);
      g.save();
      g.beginPath(); g.rect(X(-5.4), X(-5.4), 10.8 * K, 10.8 * K); g.rect(X(-4.4), X(-4.4), 8.8 * K, 8.8 * K);
      g.clip('evenodd');
      stripes(g, X(-5.4), X(-5.4), 10.8 * K, 10.8 * K, 36, 14);
      g.restore();
      g.strokeStyle = 'rgba(255,183,3,.85)'; g.lineWidth = 5;
      map.spawns.forEach(function (p) {
        var cx = X(p[0]), cz = X(p[1]), h = 2.2 * K, L = 0.9 * K;
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (c) {
          var px = cx + c[0] * h, pz = cz + c[1] * h;
          g.beginPath(); g.moveTo(px - c[0] * L, pz); g.lineTo(px, pz); g.lineTo(px, pz - c[1] * L); g.stroke();
        });
      });
    }, true);
  }

  function buildArena(map) {
    var size = map.half * 2 + 4;
    var outer = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), lambert(tGround, 0x0c0c0c, 4, 0.9));
    outer.rotation.x = -Math.PI / 2; outer.position.y = -0.06; outer.receiveShadow = true;
    world.add(outer);
    tFloor.repeat.set(size / 8, size / 8);
    var slab = new THREE.Mesh(new THREE.PlaneGeometry(size, size), lambert(tFloor, 0x2a2a2a, 22, 0.55));
    slab.rotation.x = -Math.PI / 2; slab.receiveShadow = true;
    world.add(slab);
    if (marksTex) marksTex.dispose();
    marksTex = makeMarksTex(map);
    var marks = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshLambertMaterial({
      map: marksTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    }));
    marks.rotation.x = -Math.PI / 2; marks.position.y = 0.01; marks.receiveShadow = true;
    world.add(marks);
    map.boxes.forEach(function (b, i) { wallBox(b, i, kindOf(b, i)); });

    // projektor qüllələri
    var pole = new THREE.MeshLambertMaterial({ color: 0x3a4047 });
    var lamp = new THREE.MeshBasicMaterial({ color: 0xfff2c4 });
    var tp = map.half + 7;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (c) {
      var x = c[0] * tp, z = c[1] * tp;
      var p = new THREE.Mesh(new THREE.BoxGeometry(0.7, 16, 0.7), pole);
      p.position.set(x, 8, z); world.add(p);
      var head = new THREE.Mesh(new THREE.BoxGeometry(3, 1, 1.4), pole);
      head.position.set(x, 16.4, z); head.rotation.y = Math.atan2(x, z); world.add(head);
      var l = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.7, 0.2), lamp);
      l.position.set(x - c[0] * 0.15, 16.4, z - c[1] * 0.8); l.rotation.y = Math.atan2(x, z); world.add(l);
    });

    // uzaq şəhər və dağlar
    var r = rng(101), n = 46;
    for (var i = 0; i < n; i++) {
      var a = (i / n) * Math.PI * 2 + (r() - 0.5) * 0.12;
      var rad = 100 + r() * 26;
      var w = 8 + r() * 9, d = 8 + r() * 9, h = 14 + r() * 40;
      var m = new THREE.Mesh(scaledBox(w, h, d, REAL ? 24 : 6), REAL ? cityMats()[i % 4] : matsByKind.city);
      m.position.set(Math.cos(a) * rad, h / 2 - 0.06, Math.sin(a) * rad);
      m.rotation.y = r() * 3;
      world.add(m);
      if (REAL) { // dam təfərrüatı: texniki qutu və antena
        var rb = new THREE.Mesh(new THREE.BoxGeometry(w * 0.35, 1.6, d * 0.3), cityRoofMat());
        rb.position.set(0, h / 2 + 0.8, 0); m.add(rb);
        if (i % 3 === 0) { var an = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 6, 5), cityRoofMat()); an.position.set(w * 0.15, h / 2 + 3, d * 0.1); m.add(an); }
      }
    }
    mountains(rng(102), 20, 150, 30, 40);
  }

  function mountains(r, count, baseRad, minR, minH) {
    var mtn = new THREE.MeshLambertMaterial({ color: 0x7e8fa1 });
    var mtnReal = new THREE.MeshLambertMaterial({ vertexColors: true });
    for (var j = 0; j < count; j++) {
      var a2 = (j / count) * Math.PI * 2 + (r() - 0.5) * 0.2;
      var rad2 = baseRad + r() * 30;
      var rr = minR + r() * 25, hh = minH + r() * 40;
      var c = new THREE.Mesh(REAL ? noiseMountain(rr, hh, j * 3.1) : new THREE.ConeGeometry(rr, hh, 6), REAL ? mtnReal : mtn);
      c.position.set(Math.cos(a2) * rad2, hh / 2 - 0.06, Math.sin(a2) * rad2);
      c.rotation.y = r() * 3;
      world.add(c);
    }
  }

  var islandT = null;
  function islandTex() {
    if (islandT) return islandT;
    function wallTex(base, kind, seed) {
      return canvasTex(256, function (g, s) {
        var r = rng(seed);
        g.fillStyle = base; g.fillRect(0, 0, s, s);
        if (kind === 'brick') {
          g.strokeStyle = 'rgba(40,20,10,.5)'; g.lineWidth = 3;
          for (var y = 0; y < s; y += 32) {
            g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke();
            for (var x = (y / 32) % 2 ? 0 : 32; x < s; x += 64) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 32); g.stroke(); }
          }
        } else if (kind === 'siding') {
          g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 3;
          for (var y2 = 0; y2 < s; y2 += 28) { g.beginPath(); g.moveTo(0, y2); g.lineTo(s, y2); g.stroke(); }
        }
        dots(g, s, 1500, 0.12, r, false);
        dots(g, s, 600, 0.08, r, true);
        g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(0, s - 14, s, 14);
      });
    }
    function roofTex(base, seed) {
      return canvasTex(256, function (g, s) {
        var r = rng(seed);
        g.fillStyle = base; g.fillRect(0, 0, s, s);
        g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 3;
        for (var y = 0; y < s; y += 24) {
          g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke();
          for (var x = (y / 24) % 2 ? 0 : 16; x < s; x += 32) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 24); g.stroke(); }
        }
        dots(g, s, 1400, 0.16, r, false);
      });
    }
    var T = {};
    T.plaster = [lambert(wallTex('#d9cfae', 'plaster', 301)), lambert(wallTex('#a8573f', 'brick', 302)), lambert(wallTex('#8497a8', 'siding', 303))];
    T.roof = [lambert(roofTex('#8a3b2e', 311)), lambert(roofTex('#4d4f57', 312)), lambert(roofTex('#6e4c2f', 313))];
    T.rock = lambert(canvasTex(256, function (g, s) {
      var r = rng(321);
      g.fillStyle = '#7d7b74'; g.fillRect(0, 0, s, s);
      for (var i = 0; i < 40; i++) {
        g.fillStyle = 'rgba(' + (r() < 0.5 ? '255,255,255' : '0,0,0') + ',' + (0.05 + r() * 0.1) + ')';
        g.beginPath(); g.ellipse(r() * s, r() * s, 10 + r() * 40, 8 + r() * 25, r() * 3, 0, 6.3); g.fill();
      }
      dots(g, s, 2000, 0.2, r, false);
    }));
    T.bark = lambert(canvasTex(128, function (g, s) {
      var r = rng(331);
      g.fillStyle = '#5b4231'; g.fillRect(0, 0, s, s);
      for (var i = 0; i < 24; i++) { g.fillStyle = 'rgba(0,0,0,' + (0.1 + r() * 0.2) + ')'; g.fillRect(r() * s, 0, 2 + r() * 4, s); }
    }));
    T.dirt = lambert(canvasTex(256, function (g, s) {
      var r = rng(341);
      g.fillStyle = '#8d7650'; g.fillRect(0, 0, s, s);
      dots(g, s, 2500, 0.2, r, false); dots(g, s, 1200, 0.12, r, true);
    }));
    T.grass = canvasTex(256, function (g, s) {
      var r = rng(351);
      g.fillStyle = '#5f7f3d'; g.fillRect(0, 0, s, s);
      for (var i = 0; i < 50; i++) {
        g.fillStyle = 'rgba(' + (r() < 0.5 ? '120,150,70' : '55,85,35') + ',' + (0.12 + r() * 0.16) + ')';
        g.beginPath(); g.ellipse(r() * s, r() * s, 10 + r() * 30, 6 + r() * 18, r() * 3, 0, 6.3); g.fill();
      }
      for (var d = 0; d < 7; d++) {
        g.fillStyle = 'rgba(' + (r() < 0.5 ? '120,100,62' : '150,135,80') + ',' + (0.1 + r() * 0.14) + ')';
        g.beginPath(); g.ellipse(r() * s, r() * s, 6 + r() * 16, 4 + r() * 9, r() * 3, 0, 6.3); g.fill();
      }
      var gcol = ['170,200,100', '40,70,30', '95,135,55', '120,150,60', '70,100,40', '190,190,110'];
      for (var j = 0; j < 2600; j++) {
        g.strokeStyle = 'rgba(' + gcol[(r() * 6) | 0] + ',' + (0.25 + r() * 0.4) + ')'; g.lineWidth = 0.7 + r() * 0.8;
        var x = r() * s, y = r() * s, bl = 3 + r() * 6; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + (r() - 0.5) * 3, y - bl * 0.5, x + (r() - 0.5) * 7, y - bl); g.stroke();
      }
      for (var f = 0; f < 14; f++) {
        g.fillStyle = r() < 0.5 ? 'rgba(240,235,200,.85)' : 'rgba(235,200,70,.8)';
        g.fillRect(r() * s, r() * s, 1.5, 1.5);
      }
    });
    T.leaf = [0x2f5d2a, 0x3b6b2c, 0x264f26].map(function (c) { return new THREE.MeshLambertMaterial({ color: c }); });
    T.leafD = new THREE.MeshLambertMaterial({ color: 0x4d7a2f });
    islandT = T;
    return T;
  }

  // Evlərə təfərrüat: çərçivə, şüşə, pillə, sökük, baca, dam kənarı (yalnız görünüş, toqquşma dəyişmir)
  var trimMat = null, glassMat = null, stoneMat = null, roofLipMat = null;
  function decorateHouses(map, mg, T) {
    if (!trimMat) {
      trimMat = new THREE.MeshPhongMaterial({ color: 0xe7e3d6, specular: 0x222222, shininess: 18 });
      stoneMat = new THREE.MeshPhongMaterial({ color: 0x8c8a84, specular: 0x151515, shininess: 8 });
      roofLipMat = new THREE.MeshPhongMaterial({ color: 0x4a4a4e, specular: 0x222222, shininess: 14 });
      glassMat = pbr(0x9cc2d6, 0.1, 0.04, { transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.5 });
    }
    var TH = 0.4, FT = 0.12;
    function bx(key, mat, ax, f, a0, a1, y0, y1, depth, cast) {
      var len = a1 - a0, mid = (a0 + a1) / 2, hh = y1 - y0;
      var gx = ax === 'x' ? mid : f, gz = ax === 'x' ? f : mid;
      mg(key, mat, gx, gz, !!cast, true).add(new THREE.BoxGeometry(ax === 'x' ? len : depth, hh, ax === 'x' ? depth : len), gx, (y0 + y1) / 2, gz);
    }
    (map.openings || []).forEach(function (o) {
      var a0 = o.at - o.w / 2, a1 = o.at + o.w / 2, dp = TH + 0.1, h = map.houses[o.hi];
      if (o.t === 'door') {
        bx('tr', trimMat, o.ax, o.f, a0 - FT, a0, 0, 2.2 + FT, dp);
        bx('tr', trimMat, o.ax, o.f, a1, a1 + FT, 0, 2.2 + FT, dp);
        bx('tr', trimMat, o.ax, o.f, a0 - FT, a1 + FT, 2.2, 2.2 + FT, dp);
        if (h) {
          var off = o.f - (o.ax === 'x' ? h.cz : h.cx);
          if (Math.abs(off) > 1) { // xarici qapı: pillə
            var sg = off > 0 ? 1 : -1, sf = o.f + sg * (TH / 2 + 0.3);
            bx('st', stoneMat, o.ax, sf, a0 - 0.35, a1 + 0.35, 0, 0.2, 0.6);
          }
        }
      } else {
        bx('tr', trimMat, o.ax, o.f, a0 - FT, a0, 1.0 - FT, 2.0 + FT, dp);
        bx('tr', trimMat, o.ax, o.f, a1, a1 + FT, 1.0 - FT, 2.0 + FT, dp);
        bx('tr', trimMat, o.ax, o.f, a0 - FT, a1 + FT, 2.0, 2.0 + FT, dp);
        bx('tr', trimMat, o.ax, o.f, a0 - FT - 0.06, a1 + FT + 0.06, 1.0 - FT, 1.0, dp + 0.16);
        bx('tr', trimMat, o.ax, o.f, o.at - 0.025, o.at + 0.025, 1.0, 2.0, 0.05);
        bx('tr', trimMat, o.ax, o.f, a0, a1, 1.5 - 0.025, 1.5 + 0.025, 0.05);
        bx('gl', glassMat, o.ax, o.f, a0, a1, 1.0, 2.0, 0.025);
      }
    });
    map.houses.forEach(function (h) {
      var xs0 = h.cx - h.w / 2 - TH / 2 - 0.07, xs1 = h.cx + h.w / 2 + TH / 2 + 0.07, zs0 = h.cz - h.d / 2 - TH / 2 - 0.07, zs1 = h.cz + h.d / 2 + TH / 2 + 0.07;
      // özül (sökük)
      bx('st', stoneMat, 'x', h.cz - h.d / 2, xs0, xs1, 0, 0.45, TH + 0.14);
      bx('st', stoneMat, 'x', h.cz + h.d / 2, xs0, xs1, 0, 0.45, TH + 0.14);
      bx('st', stoneMat, 'z', h.cx - h.w / 2, zs0, zs1, 0, 0.45, TH + 0.14);
      bx('st', stoneMat, 'z', h.cx + h.w / 2, zs0, zs1, 0, 0.45, TH + 0.14);
      // dam kənarı
      var rx0 = h.cx - (h.w + 0.8) / 2, rx1 = h.cx + (h.w + 0.8) / 2, rz0 = h.cz - (h.d + 0.8) / 2, rz1 = h.cz + (h.d + 0.8) / 2;
      bx('rl', roofLipMat, 'x', rz0 + 0.05, rx0, rx1, 3.25, 3.45, 0.12);
      bx('rl', roofLipMat, 'x', rz1 - 0.05, rx0, rx1, 3.25, 3.45, 0.12);
      bx('rl', roofLipMat, 'z', rx0 + 0.05, rz0, rz1, 3.25, 3.45, 0.12);
      bx('rl', roofLipMat, 'z', rx1 - 0.05, rz0, rz1, 3.25, 3.45, 0.12);
      // baca
      var cxx = h.cx + h.w * 0.28, czz = h.cz - h.d * 0.2;
      mg('st', stoneMat, cxx, czz, true, true).add(new THREE.BoxGeometry(0.8, 1.7, 0.8), cxx, 3.25 + 0.85, czz);
      mg('rl', roofLipMat, cxx, czz, true, true).add(new THREE.BoxGeometry(1.0, 0.14, 1.0), cxx, 3.25 + 1.77, czz);
    });
  }
  function buildIsland(map) {
    var T = islandTex();
    T.grass.repeat.set(150, 150);
    var gnd = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), grassMat(T.grass));
    gnd.rotation.x = -Math.PI / 2; gnd.receiveShadow = true;
    world.add(gnd);

    // eyni materialı paylaşan qutular 48 m-lik hissələrə birləşdirilir (görünməyən hissələr çəkilmir)
    var CH = {};
    function mg(key, mat, x, z, cast, recv) {
      var k = key + '@' + Math.floor(x / 48) + ',' + Math.floor(z / 48);
      var o = CH[k];
      if (!o) { o = CH[k] = new Merger(mat); o.cast = cast; o.recv = recv; }
      return o;
    }
    map.boxes.forEach(function (b, i) {
      var hh = b.y1 - b.y0, cy = (b.y0 + b.y1) / 2;
      if (b.wall) { wallBox(b, i, 'wall'); return; }
      if (b.kind === 'hwall') mg('hw' + b.c, T.plaster[b.c], b.cx, b.cz, true, true).add(scaledBox(b.w, hh, b.d, 3), b.cx, cy, b.cz);
      else if (b.kind === 'roof') mg('rf' + b.c, T.roof[b.c], b.cx, b.cz, true, true).add(scaledBox(b.w, hh, b.d, 3), b.cx, cy, b.cz);
      else if (b.kind === 'crate') mg('cr', matsByKind.crate, b.cx, b.cz, true, true).add(scaledBox(b.w, hh, b.d, 2), b.cx, cy, b.cz);
      else if (b.kind === 'rock') mg('rk', T.rock, b.cx, b.cz, true, true).add(scaledBox(b.w, hh, b.d, 3), b.cx, cy, b.cz);
      else if (b.kind === 'tree') {
        var s = 0.85 + b.c * 0.15, sd = Math.abs(Math.floor(b.cx * 13 + b.cz * 7));
        if (REAL) {
          var lean = ((sd % 7) - 3) * 0.012;
          mg('bk', T.bark, b.cx, b.cz, true, false).add(new THREE.CylinderGeometry(0.2 * s, 0.34 * s, 3.8 * s, 8), b.cx, 1.9 * s, b.cz);
          if (b.c === 1) {
            // yarpaqlı ağac: bir neçə yumru çətir
            var LD = mg('lfd', T.leafD, b.cx, b.cz, true, false);
            [[0, 5.0, 0, 1.9], [1.1, 4.5, 0.5, 1.4], [-1.0, 4.6, -0.6, 1.5], [0.2, 5.9, -0.3, 1.2], [-0.4, 4.4, 1.1, 1.2]].forEach(function (bl, bi) {
              var ge = new THREE.IcosahedronGeometry(bl[3] * s, 1), pp = ge.attributes.position;
              for (var vi = 0; vi < pp.count; vi++) { var jj = 1 + (Math.sin(vi * 12.9898 + sd + bi) * 43758.5453 % 1) * 0.12; pp.setXYZ(vi, pp.getX(vi) * jj, pp.getY(vi) * 0.88 * jj, pp.getZ(vi) * jj); }
              ge.computeVertexNormals();
              LD.add(ge, b.cx + bl[0] * s, bl[1] * s, b.cz + bl[2] * s);
            });
          } else {
            var L2 = mg('lf' + b.c, T.leaf[b.c], b.cx, b.cz, true, false);
            [[2.3, 2.5, 2.6], [1.85, 2.3, 3.7], [1.4, 2.1, 4.8], [0.95, 1.9, 5.8], [0.5, 1.5, 6.7]].forEach(function (t, ti) {
              var ge = new THREE.ConeGeometry(t[0] * s, t[1] * s, 9, 1);
              ge.rotateY(sd * 0.7 + ti * 0.9); ge.rotateZ(lean * (ti + 1));
              L2.add(ge, b.cx, t[2] * s + 0.6, b.cz);
            });
          }
        } else {
          mg('bk', T.bark, b.cx, b.cz, true, false).add(new THREE.BoxGeometry(0.5, 3.2, 0.5), b.cx, 1.6, b.cz);
          var L = mg('lf' + b.c, T.leaf[b.c], b.cx, b.cz, true, false);
          L.add(new THREE.ConeGeometry(2.1 * s, 2.8 * s, 7), b.cx, 3.6 * s, b.cz);
          L.add(new THREE.ConeGeometry(1.6 * s, 2.4 * s, 7), b.cx, 4.9 * s, b.cz);
          L.add(new THREE.ConeGeometry(1.05 * s, 2.2 * s, 7), b.cx, 6.1 * s, b.cz);
        }
      }
    });
    map.houses.forEach(function (h) {
      mg('fl', matsByKind.crate, h.cx, h.cz, false, true).add(scaledBox(h.w, 0.06, h.d, 2), h.cx, 0.03, h.cz);
      mg('pd', T.dirt, h.cx, h.cz, false, true).add(scaledBox(h.w + 4, 0.03, h.d + 4, 4), h.cx, 0.015, h.cz);
    });
    if (REAL) decorateHouses(map, mg, T);
    Object.keys(CH).forEach(function (k) {
      var o = CH[k], m = o.mesh(o.cast, o.recv);
      if (m) world.add(m);
    });
  }

  function buildWorld(id) {
    if (world) {
      scene.remove(world);
      world.traverse(function (o) { if (o.geometry) o.geometry.dispose(); });
    }
    var map = S.setMap(id);
    curMap = map;
    curMapId = id;
    world = new THREE.Group();
    scene.add(world);
    scene.fog.near = FOG[id] ? FOG[id][0] : 55;
    scene.fog.far = FOG[id] ? FOG[id][1] : 200;
    camera.far = id === 'island' ? 520 : id === 'town' ? 200 : 300;
    setAtmos(id);
    camera.updateProjectionMatrix();
    document.body.classList.toggle('lootmap', !!map.loot);
    document.body.classList.toggle('zmode', mode === 'zombie');
    if (id === 'island' || id === 'town') buildIsland(map); else buildArena(map);
    world.traverse(function (o) { o.matrixAutoUpdate = false; o.updateMatrix(); });
    if (typeof applyGfx === 'function' && typeof gfxLevel === 'number') setGfxMode(settings.gfxm);
  }
  buildWorld('arena');

  /* ======================= Vəziyyət ======================= */
  var ST = { shots: 0, hits: 0, heads: 0, dmg: 0, kills: 0, deaths: 0, wp: {}, t0: 0 };
  function stReset() { ST = { shots: 0, hits: 0, heads: 0, dmg: 0, kills: 0, deaths: 0, wp: {}, t0: performance.now() }; }
  function stShow() {
    var fav = '—', mx = 0, k;
    for (k in ST.wp) if (ST.wp[k] > mx) { mx = ST.wp[k]; fav = (W[k] && W[k].name) || k; }
    var acc = ST.shots ? Math.min(100, Math.round(ST.hits / ST.shots * 100)) : 0;
    var secs = Math.round((performance.now() - ST.t0) / 1000);
    var rows = [['Öldürmə', ST.kills], ['Ölüm', ST.deaths], ['Dəqiqlik', acc + '%'], ['Baş atışı', ST.heads], ['Vurulan zərər', Math.round(ST.dmg)], ['Ən çox silah', fav], ['Vaxt', Math.floor(secs / 60) + ':' + ('0' + (secs % 60)).slice(-2)]];
    $('stats').innerHTML = '<h3>Nəticən</h3>' + rows.map(function (r) { return '<div><span>' + r[0] + '</span><b>' + r[1] + '</b></div>'; }).join('');
    $('stats').hidden = false;
  }
  var sessTok = '', retryN = 0, retryT = 0, giveUp = false;
  var ws = null, joined = false, mode = 'ffa', myTeam = null, roomCode = '';
  var roster = new Map();
  var meta = { s: 'play', r: 0, b: 0, wv: 0, bots: 0 };
  var sens = settings.sens;
  var keys = {};
  var boardHeld = false, ended = false;
  var tc = { move: { x: 0, y: 0 }, jump: false, crouch: false, sprint: false };
  var auto = { fwdT: 0, on: false, blockT: 0 };
  var editMode = false;
  var me = {
    id: 0, alive: false, hp: 100, helmet: 0, armor: 0, hl: 0, al: 0, gr: 0, sm: 0, sc: false, su: false, lastThrow: -1e9, x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, yaw: 0, pitch: 0,
    onGround: true, seq: 0, wi: 1, own: ORDER.map(function () { return true; }), ammo: [], reloading: false, reloadStart: 0, reloadEnd: 0,
    lastFire: 0, switchEnd: 0, fireHeld: false, fireFresh: false, ads: false, kick: 0, shake: 0, deadT: 0,
    eye: S.EYE, crouch: false, sprint: false, stepAcc: 0
  };
  var RIFLE = ORDER.indexOf('rifle');
  // 3 slot: silah slotlara qeyd olunur, 1/2/3 düymələri slotu seçir
  me.slots = [-1, -1, -1];
  function syncSlots() {
    var i;
    for (i = 0; i < 3; i++) if (me.slots[i] >= 0 && !me.own[me.slots[i]]) me.slots[i] = -1;
    for (i = 0; i < me.own.length; i++) {
      if (me.own[i] && me.slots.indexOf(i) < 0) { var e = me.slots.indexOf(-1); if (e >= 0) me.slots[e] = i; }
    }
  }
  function switchSlot(n) { var idx = me.slots[n]; if (idx >= 0) switchWeapon(idx); }
  function cycleSlot(dir) {
    var cur = me.slots.indexOf(me.wi);
    for (var k = 1; k <= 3; k++) {
      var n = ((cur < 0 ? 0 : cur) + dir * k + 9) % 3;
      if (me.slots[n] >= 0 && me.slots[n] !== me.wi) { switchWeapon(me.slots[n]); return; }
    }
  }
  function anyOwn() { return me.own.some(function (v) { return v; }); }
  function applyInv(m) {
    if (m.own) { me.own = m.own; syncSlots(); }
    me.hl = m.hl | 0; me.helmet = m.hm || 0; me.al = m.al | 0; me.armor = m.am || 0;
    me.gr = m.gr | 0; me.sm = m.sm | 0; me.sc = !!m.sc; me.su = !!m.su;
    if (m.hp != null) me.hp = m.hp;
    if (m.pp) me.pap = m.pp;
  }
  me.perks = { dmg: 0, mag: 0, reload: 0, regen: 0 }; me.pts = 0; me.pap = {};
  function magOf(id) { return Math.round(W[id].mag * (1 + 0.4 * me.perks.mag) * (attOf() === 'mag' ? 1.4 : 1) * (me.pap && me.pap[id] ? 1.3 : 1)); }
  function refill() { me.ammo = ORDER.map(function (id) { return magOf(id); }); me.reloading = false; }
  refill();

  /* ======================= Səs ======================= */
  var actx = null, noiseBuf = null, master = null;
  function dest(a) {
    if (!master) { master = a.createGain(); master.connect(a.destination); }
    master.gain.value = settings.sound ? settings.volume : 0;
    return master;
  }
  function applyAudio() { if (master) master.gain.value = settings.sound ? settings.volume : 0; }
  function audio() {
    if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; } }
    if (actx && actx.state === 'suspended') actx.resume();
    return actx;
  }
  function noise(a) {
    if (!noiseBuf) {
      noiseBuf = a.createBuffer(1, a.sampleRate, a.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return noiseBuf;
  }
  var SHOT_SND = {
    pistol: { f: 2400, d: 0.16, low: 140 }, rifle: { f: 1900, d: 0.14, low: 110 },
    shotgun: { f: 1200, d: 0.38, low: 70 }, sniper: { f: 1500, d: 0.6, low: 55 },
    deagle: { f: 1800, d: 0.28, low: 90 }, uzi: { f: 2600, d: 0.1, low: 150 }, akm: { f: 1500, d: 0.17, low: 95 },
    dmr: { f: 1400, d: 0.3, low: 75 }, lmg: { f: 1300, d: 0.16, low: 85 }, awm: { f: 1300, d: 0.8, low: 48 },
    boom: { f: 700, d: 1.0, low: 42 }
  };
  function shotSound(wid, vol) {
    if (!settings.sound || !settings.shots) return;
    var a = audio(); if (!a || vol < 0.01) return;
    var c = SHOT_SND[wid] || SHOT_SND.rifle, t = a.currentTime;
    var n = a.createBufferSource(); n.buffer = noise(a); n.playbackRate.value = 0.8 + Math.random() * 0.4;
    var lp = a.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(c.f, t); lp.frequency.exponentialRampToValueAtTime(200, t + c.d);
    var g = a.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + c.d);
    n.connect(lp); lp.connect(g); g.connect(dest(a));
    var wb = wetBus(a);
    if (wb) { var wg = a.createGain(); wg.gain.value = wid === 'boom' ? 0.9 : Math.min(1, 0.35 + c.d); g.connect(wg); wg.connect(wb); }
    n.start(t, Math.random() * 0.5); n.stop(t + c.d + 0.05);
    var o = a.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(c.low * 2, t); o.frequency.exponentialRampToValueAtTime(c.low * 0.5, t + c.d);
    var og = a.createGain(); og.gain.setValueAtTime(vol * 0.8, t); og.gain.exponentialRampToValueAtTime(0.001, t + c.d);
    o.connect(og); og.connect(dest(a)); o.start(t); o.stop(t + c.d + 0.05);
  }
  function tone(freq, dur, vol, type) {
    if (!settings.sound || !settings.hits) return;
    var a = audio(); if (!a) return;
    var t = a.currentTime, o = a.createOscillator(), g = a.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(dest(a)); o.start(t); o.stop(t + dur + 0.02);
  }
  function stepSound(vol) {
    if (!settings.sound || !settings.steps) return;
    var a = audio(); if (!a) return;
    var t = a.currentTime;
    var n = a.createBufferSource(); n.buffer = noise(a);
    var lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500 + Math.random() * 300;
    var g = a.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    n.connect(lp); lp.connect(g); g.connect(dest(a));
    n.start(t, Math.random() * 0.6); n.stop(t + 0.09);
  }
  function clickSound() { tone(900, 0.04, 0.12, 'square'); }
  // yer səthinə görə addım səsi: otluq, beton, taxta
  function surfaceAt(x, z) {
    var m = S.map;
    if (!m || !m.houses || !m.houses.length) return 'concrete';
    for (var i = 0; i < m.houses.length; i++) {
      var h = m.houses[i];
      if (Math.abs(x - h.cx) < h.w / 2 && Math.abs(z - h.cz) < h.d / 2) return 'wood';
    }
    return me.y > 0.5 ? 'wood' : 'grass';
  }
  function stepSurf(vol, surf) {
    if (!settings.sound || !settings.steps) return;
    var a = audio(); if (!a) return;
    var t = a.currentTime, n = a.createBufferSource(); n.buffer = noise(a);
    var f = a.createBiquadFilter(), g = a.createGain(), dur = 0.07;
    if (surf === 'grass') { f.type = 'lowpass'; f.frequency.value = 380 + Math.random() * 120; vol *= 0.9; dur = 0.11; }
    else if (surf === 'wood') {
      f.type = 'lowpass'; f.frequency.value = 650 + Math.random() * 200; dur = 0.09;
      var o = a.createOscillator(), og = a.createGain();
      o.frequency.setValueAtTime(150 + Math.random() * 30, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.08);
      og.gain.setValueAtTime(vol * 1.3, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      o.connect(og); og.connect(dest(a)); o.start(t); o.stop(t + 0.1);
    } else { f.type = 'bandpass'; f.frequency.value = 1100 + Math.random() * 500; f.Q.value = 0.9; vol *= 1.2; dur = 0.06; }
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    n.connect(f); f.connect(g); g.connect(dest(a));
    n.start(t, Math.random() * 0.6); n.stop(t + dur + 0.02);
  }
  // əks-səda: yaradılmış impuls cavabı ilə reverb
  var wetIn = null;
  function wetBus(a) {
    if (wetIn) return wetIn;
    try {
      var len = Math.floor(a.sampleRate * 1.7), buf = a.createBuffer(2, len, a.sampleRate);
      for (var ch = 0; ch < 2; ch++) {
        var d = buf.getChannelData(ch);
        for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
      }
      var cv = a.createConvolver(); cv.buffer = buf;
      var lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
      var out = a.createGain(); out.gain.value = 0.55;
      wetIn = a.createGain(); wetIn.gain.value = 1;
      wetIn.connect(cv); cv.connect(lp); lp.connect(out); out.connect(dest(a));
    } catch (e) { wetIn = null; }
    return wetIn;
  }
  function zdie(dist, zt) {
    if (!settings.sound) return;
    var a = audio(); if (!a) return;
    var vol = clamp(1 - dist / 35, 0, 1) * (zt === 4 ? 0.5 : 0.25);
    if (vol < 0.01) return;
    var t = a.currentTime, base = zt === 4 ? 60 : zt === 2 ? 80 : zt === 1 ? 170 : 120;
    var o = a.createOscillator(), g = a.createGain(), f = a.createBiquadFilter();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(base * 1.3, t); o.frequency.exponentialRampToValueAtTime(base * 0.35, t + (zt === 4 ? 1.4 : 0.8));
    f.type = 'lowpass'; f.frequency.value = 500;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + (zt === 4 ? 1.5 : 0.9));
    o.connect(f); f.connect(g); g.connect(dest(a)); o.start(t); o.stop(t + 1.6);
  }
  // fon səsləri: külək, uzaq ulama (zombi şəhəri), quş səsləri (açıq dünya)
  var amb = { map: '', src: null, g: null, base: 0, next: 0 };
  function ambientUpdate(now) {
    if (!actx || actx.state !== 'running') return;
    var id = S.map ? S.map.id : '';
    if (id !== amb.map) {
      if (amb.src) { try { amb.src.stop(); } catch (e) {} amb.src = null; amb.g = null; }
      amb.map = id;
      if (id === 'arena' || !id) return;
      var town = id === 'town';
      var src = actx.createBufferSource(); src.buffer = noise(actx); src.loop = true;
      var bp = actx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = town ? 240 : 360; bp.Q.value = 0.6;
      var g = actx.createGain(); g.gain.value = 0;
      src.connect(bp); bp.connect(g); g.connect(dest(actx)); src.start();
      amb.src = src; amb.g = g; amb.base = town ? 0.09 : 0.04; amb.next = now + 3000;
    }
    if (!amb.g) return;
    amb.g.gain.setTargetAtTime(amb.base * (0.65 + 0.35 * Math.sin(now / 3300) + 0.2 * Math.sin(now / 1170)), actx.currentTime, 0.6);
    if (now > amb.next) {
      var town2 = amb.map === 'town', t = actx.currentTime;
      amb.next = now + (town2 ? 9000 + Math.random() * 15000 : 5000 + Math.random() * 9000);
      if (town2) {
        if (Math.random() < 0.6) {
          var o = actx.createOscillator(), og = actx.createGain(), lp = actx.createBiquadFilter();
          o.type = 'sawtooth'; o.frequency.setValueAtTime(160 + Math.random() * 60, t); o.frequency.linearRampToValueAtTime(240, t + 0.9); o.frequency.exponentialRampToValueAtTime(90, t + 2.4);
          lp.type = 'lowpass'; lp.frequency.value = 420;
          og.gain.setValueAtTime(0.0001, t); og.gain.linearRampToValueAtTime(0.06, t + 0.7); og.gain.exponentialRampToValueAtTime(0.0005, t + 2.5);
          o.connect(lp); lp.connect(og); og.connect(dest(actx)); o.start(t); o.stop(t + 2.6);
        } else {
          var nb = actx.createBufferSource(); nb.buffer = noise(actx);
          var bf = actx.createBiquadFilter(); bf.type = 'bandpass'; bf.frequency.value = 900 + Math.random() * 900; bf.Q.value = 6;
          var ng = actx.createGain(); ng.gain.setValueAtTime(0.05, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
          nb.connect(bf); bf.connect(ng); ng.connect(dest(actx)); nb.start(t, Math.random() * 0.5); nb.stop(t + 0.55);
        }
      } else {
        for (var k = 0; k < 2 + ((Math.random() * 3) | 0); k++) {
          var bo = actx.createOscillator(), bg = actx.createGain(), tt = t + k * 0.13, f0 = 2800 + Math.random() * 1400;
          bo.frequency.setValueAtTime(f0, tt); bo.frequency.exponentialRampToValueAtTime(f0 * 1.35, tt + 0.08);
          bg.gain.setValueAtTime(0.0001, tt); bg.gain.linearRampToValueAtTime(0.025, tt + 0.02); bg.gain.exponentialRampToValueAtTime(0.0005, tt + 0.1);
          bo.connect(bg); bg.connect(dest(actx)); bo.start(tt); bo.stop(tt + 0.12);
        }
      }
    }
  }

  /* ======================= Silah modelləri (birinci şəxs) ======================= */
  function ph(color, spec, shin, extra) {
    var o = { color: color, specular: spec, shininess: shin };
    if (extra) for (var k in extra) o[k] = extra[k];
    return new THREE.MeshPhongMaterial(o);
  }
  var tGrain = canvasTex(128, function (g, s) {
    var r = rng(91);
    g.fillStyle = '#7b4e2a'; g.fillRect(0, 0, s, s);
    for (var i = 0; i < 70; i++) {
      g.strokeStyle = 'rgba(' + (r() < 0.5 ? '40,22,8' : '150,100,55') + ',' + (0.12 + r() * 0.25) + ')'; g.lineWidth = 0.6 + r() * 1.6;
      var y = r() * s; g.beginPath(); g.moveTo(0, y);
      g.bezierCurveTo(s * 0.3, y + (r() - 0.5) * 8, s * 0.6, y + (r() - 0.5) * 8, s, y + (r() - 0.5) * 6); g.stroke();
    }
  });
  var tCamo = canvasTex(128, function (g, s) {
    var r = rng(92);
    g.fillStyle = '#3d4630'; g.fillRect(0, 0, s, s);
    var cols = ['#2b3322', '#566040', '#1f261a', '#6b6a45'];
    for (var i = 0; i < 46; i++) {
      g.fillStyle = cols[i % 4]; g.beginPath();
      g.ellipse(r() * s, r() * s, 6 + r() * 16, 4 + r() * 10, r() * 3, 0, Math.PI * 2); g.fill();
    }
    dots(g, s, 500, 0.12, r, false);
  });
  var tRail = canvasTex(32, function (g, s) {
    g.fillStyle = '#1d1f23'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#3a3e45'; g.fillRect(0, 0, s, s * 0.45);
    g.fillStyle = '#0c0d0f'; g.fillRect(0, s * 0.45, s, 2);
  });
  // Mühit əksi (PMREM): metal silahlar səmanı və günəşi əks etdirir
  var envTex = null;
  if (REAL) try {
    var envScene = new THREE.Scene(), eg = new THREE.SphereGeometry(50, 32, 20), ep = eg.attributes.position;
    var ecol = new Float32Array(ep.count * 3), etmp = new THREE.Color();
    var eTop = new THREE.Color(0x3f78bd), eHor = new THREE.Color(0xdfe9f0), eLow = new THREE.Color(0x5e594f);
    for (var ei = 0; ei < ep.count; ei++) {
      var ey = ep.getY(ei) / 50;
      if (ey > 0) etmp.copy(eHor).lerp(eTop, Math.pow(ey, 0.55)); else etmp.copy(eHor).lerp(eLow, Math.min(1, -ey * 3));
      ecol[ei * 3] = etmp.r; ecol[ei * 3 + 1] = etmp.g; ecol[ei * 3 + 2] = etmp.b;
    }
    eg.setAttribute('color', new THREE.BufferAttribute(ecol, 3));
    envScene.add(new THREE.Mesh(eg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    var esunMat = new THREE.MeshBasicMaterial(); esunMat.color.setRGB(16, 13, 9);
    var esun = new THREE.Mesh(new THREE.SphereGeometry(5, 10, 8), esunMat);
    esun.position.copy(SUN_POS).normalize().multiplyScalar(42);
    envScene.add(esun);
    var pmrem = new THREE.PMREMGenerator(renderer);
    envTex = pmrem.fromScene(envScene, 0.02).texture;
    pmrem.dispose();
  } catch (e) { envTex = null; }
  function pbr(color, metal, rough, extra) {
    var o = { color: color, metalness: metal, roughness: rough, envMap: envTex, envMapIntensity: 1.1 };
    if (extra) for (var k in extra) o[k] = extra[k];
    return new THREE.MeshStandardMaterial(o);
  }
  // ağız alovu: mərkəzi parlaq, kənarı narıncı, şüalı (düz kvadrat yox)
  function flashTex() {
    return canvasTex(128, function (g, s) {
      var c = s / 2, i;
      g.translate(c, c);
      for (i = 0; i < 9; i++) {
        var a = i / 9 * Math.PI * 2 + 0.3, len = c * (0.62 + ((i * 37) % 10) / 26);
        var gr = g.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
        gr.addColorStop(0, 'rgba(255,230,160,0.95)'); gr.addColorStop(0.6, 'rgba(255,140,40,0.55)'); gr.addColorStop(1, 'rgba(255,90,10,0)');
        g.strokeStyle = gr; g.lineWidth = 7; g.lineCap = 'round';
        g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * len, Math.sin(a) * len); g.stroke();
      }
      var rg = g.createRadialGradient(0, 0, 0, 0, 0, c * 0.5);
      rg.addColorStop(0, 'rgba(255,250,225,1)'); rg.addColorStop(0.35, 'rgba(255,200,110,0.8)'); rg.addColorStop(1, 'rgba(255,120,30,0)');
      g.fillStyle = rg; g.beginPath(); g.arc(0, 0, c * 0.5, 0, 6.3); g.fill();
    }, true);
  }
  var VM = REAL ? {
    metal: pbr(0x2d3137, 0.85, 0.36), dark: pbr(0x16181b, 0.55, 0.5), poly: pbr(0x23252a, 0.05, 0.55), steel: pbr(0x9aa0a8, 1, 0.2), olive: pbr(0x4d5b3b, 0.08, 0.62),
    wood: pbr(0xffffff, 0, 0.58, { map: tGrain }), rail: pbr(0xffffff, 0.8, 0.42, { map: tRail }), glove: pbr(0x1c1e20, 0, 0.85), skin: pbr(0xd9a97f, 0, 0.6), sleeve: pbr(0xffffff, 0, 0.95, { map: tCamo }),
    glass: pbr(0x3a7fc4, 0.1, 0.04, { transparent: true, opacity: 0.8, envMapIntensity: 1.6 }),
    dot: new THREE.MeshBasicMaterial({ color: 0xff2020 }),
    flash: new THREE.MeshBasicMaterial({ map: flashTex(), color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  } : {
    metal: ph(0x2d3137, 0x707880, 70),
    dark: ph(0x16181b, 0x3a3d42, 35),
    poly: ph(0x23252a, 0x2c2e33, 14),
    steel: ph(0x9aa0a8, 0xe0e4ea, 120),
    olive: ph(0x4d5b3b, 0x303828, 16),
    wood: ph(0xffffff, 0x4a3320, 22, { map: tGrain }),
    rail: ph(0xffffff, 0x555a62, 40, { map: tRail }),
    glove: ph(0x1c1e20, 0x2a2c2e, 12),
    skin: ph(0xd9a97f, 0x241810, 8),
    sleeve: ph(0xffffff, 0x0a0a0a, 4, { map: tCamo }),
    glass: new THREE.MeshPhongMaterial({ color: 0x3a7fc4, specular: 0xffffff, shininess: 160, transparent: true, opacity: 0.8 }),
    dot: new THREE.MeshBasicMaterial({ color: 0xff2020 }),
    flash: new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  };
  var geoCache = {}, ROUND_VM = false;
  // Yumrulanmış kənarlı qutu: kənarlar işığı tutur, hər şey "kublardan" düzəldilmiş kimi görünmür
  function roundedGeo(w, h, d, r) {
    var K = 4, g = new THREE.BoxGeometry(w, h, d, K, K, K), p = g.attributes.position, n = g.attributes.normal;
    var hx = w / 2, hy = h / 2, hz = d / 2;
    r = Math.min(r, hx * 0.9, hy * 0.9, hz * 0.9);
    var ix = hx - r, iy = hy - r, iz = hz - r;
    function rm(t, half) { var a = Math.abs(t) / half, s = t < 0 ? -1 : 1; return a > 0.99 ? s * half : a > 0.49 ? s * (half - r) : 0; }
    for (var i = 0; i < p.count; i++) {
      var x = rm(p.getX(i), hx), y = rm(p.getY(i), hy), z = rm(p.getZ(i), hz);
      var cx = Math.max(-ix, Math.min(ix, x)), cy = Math.max(-iy, Math.min(iy, y)), cz = Math.max(-iz, Math.min(iz, z));
      var dx = x - cx, dy = y - cy, dz = z - cz, l = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (l > 1e-9) { dx /= l; dy /= l; dz /= l; x = cx + dx * r; y = cy + dy * r; z = cz + dz * r; n.setXYZ(i, dx, dy, dz); }
      p.setXYZ(i, x, y, z);
    }
    return g;
  }
  function boxGeo(w, h, d) {
    var k = (ROUND_VM ? 'r' : '') + w + ',' + h + ',' + d;
    return geoCache[k] || (geoCache[k] = ROUND_VM ? roundedGeo(w, h, d, Math.min(w, h, d) * 0.3) : new THREE.BoxGeometry(w, h, d));
  }
  function part(grp, w, h, d, x, y, z, mat, rx) {
    var m = new THREE.Mesh(boxGeo(w, h, d), mat);
    m.position.set(x, y, z);
    if (rx) m.rotation.x = rx;
    grp.add(m);
    return m;
  }
  function cyl(grp, r, len, x, y, z, mat) {
    var k = 'c' + r + ',' + len;
    var geo = geoCache[k] || (geoCache[k] = new THREE.CylinderGeometry(r, r, len, 12));
    var m = new THREE.Mesh(geo, mat);
    m.rotation.x = Math.PI / 2;
    m.position.set(x, y, z);
    grp.add(m);
    return m;
  }
  // əl və qol: əlcək, barmaqlar, qolluq; qol kameradan kənara doğru uzanır
  function hand(grp, x, y, z, sx, big) {
    part(grp, 0.082, 0.05, 0.095, x, y + 0.005, z, VM.glove);
    part(grp, 0.084, 0.034, 0.06, x, y - 0.012, z - 0.07, VM.glove);
    part(grp, 0.078, 0.02, 0.04, x, y - 0.02, z - 0.1, VM.glove);
    part(grp, 0.026, 0.034, 0.07, x + sx * 0.05, y + 0.005, z - 0.02, VM.glove);
    part(grp, 0.07, 0.012, 0.03, x, y + 0.03, z + 0.01, VM.dark);
    var dx = sx * 0.3, dy = -0.5, dz = 1, l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    var s = part(grp, 0.098, 0.098, 0.56, x + dx / l * 0.31, y + dy / l * 0.31, z + dz / l * 0.31 + 0.05, VM.sleeve);
    s.rotation.order = 'YXZ';
    s.rotation.y = Math.atan2(dx, dz);
    s.rotation.x = -Math.asin(dy / l);
    var c = part(grp, 0.104, 0.104, 0.05, x + dx / l * 0.045, y + dy / l * 0.045, z + dz / l * 0.045 + 0.06, VM.dark);
    c.rotation.order = 'YXZ'; c.rotation.y = s.rotation.y; c.rotation.x = s.rotation.x;
  }
  // qabırğalı (rail / soyutma) hissə: tekstura uzanmır
  var ribGeo = {};
  function ribbed(grp, w, h, d, x, y, z, mat) {
    var k = w + ',' + h + ',' + d, g = ribGeo[k];
    if (!g) {
      g = ribGeo[k] = new THREE.BoxGeometry(w, h, d);
      var uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
      for (var f = 0; f < 6; f++) for (var v = 0; v < 4; v++) { var i = f * 4 + v; uv.setXY(i, uv.getX(i) * dims[f][0] / 0.03, uv.getY(i) * dims[f][1] / 0.03); }
      uv.needsUpdate = true;
    }
    var m = new THREE.Mesh(g, mat || VM.rail);
    m.position.set(x, y, z);
    grp.add(m);
    return m;
  }
  function cylR(grp, rt, rb, len, x, y, z, mat, seg) {
    var m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, len, seg || 14), mat);
    m.rotation.x = Math.PI / 2;
    m.position.set(x, y, z);
    grp.add(m);
    return m;
  }
  function cylV(grp, r, len, x, y, z, mat) {
    var m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), mat);
    m.position.set(x, y, z);
    grp.add(m);
    return m;
  }
  function redDot(g, x, y, z) {
    part(g, 0.04, 0.012, 0.07, x, y, z, VM.dark);
    part(g, 0.036, 0.04, 0.012, x, y + 0.03, z + 0.03, VM.dark);
    part(g, 0.036, 0.04, 0.012, x, y + 0.03, z - 0.03, VM.dark);
    part(g, 0.006, 0.03, 0.04, x - 0.017, y + 0.03, z, VM.dark);
    part(g, 0.006, 0.03, 0.04, x + 0.017, y + 0.03, z, VM.dark);
    part(g, 0.028, 0.03, 0.004, x, y + 0.03, z - 0.032, VM.glass);
    part(g, 0.004, 0.004, 0.004, x, y + 0.032, z - 0.036, VM.dot);
  }
  function scope(g, x, y, z, len, r) {
    cylR(g, r, r, len, x, y, z, VM.dark, 16);
    cylR(g, r * 1.5, r, len * 0.22, x, y, z - len * 0.5, VM.dark, 16);
    cylR(g, r * 1.35, r * 1.5, len * 0.01, x, y, z - len * 0.6, VM.glass, 16);
    cylR(g, r * 1.4, r * 1.2, len * 0.16, x, y, z + len * 0.5, VM.dark, 16);
    part(g, 0.02, 0.03, 0.03, x, y - r - 0.012, z - len * 0.25, VM.metal);
    part(g, 0.02, 0.03, 0.03, x, y - r - 0.012, z + len * 0.2, VM.metal);
    cylV(g, 0.012, 0.025, x, y + r + 0.008, z - len * 0.05, VM.metal);
  }
  function pgrip(g, x, y, z, mat) {
    part(g, 0.042, 0.115, 0.06, x, y, z, mat || VM.poly, 0.3);
    part(g, 0.044, 0.02, 0.07, x, y - 0.065, z + 0.03, VM.dark, 0.3);
  }
  function trigger(g, y, z) {
    part(g, 0.012, 0.012, 0.075, 0, y, z, VM.dark);
    part(g, 0.012, 0.045, 0.01, 0, y + 0.02, z - 0.035, VM.dark);
    part(g, 0.012, 0.045, 0.01, 0, y + 0.02, z + 0.035, VM.dark);
    part(g, 0.008, 0.03, 0.008, 0, y + 0.025, z, VM.steel, 0.3);
  }
  var VMZ = {};
  function buildVM(id) {
    var g = new THREE.Group(), mz = -0.78;
    if (id === 'pistol') {
      part(g, 0.034, 0.045, 0.24, 0, 0.034, -0.1, VM.metal);
      for (var i = 0; i < 5; i++) part(g, 0.036, 0.04, 0.006, 0, 0.034, 0.0 + i * 0.012, VM.dark);
      part(g, 0.032, 0.032, 0.2, 0, -0.005, -0.09, VM.poly);
      cyl(g, 0.011, 0.04, 0, 0.034, -0.235, VM.steel);
      part(g, 0.01, 0.014, 0.012, 0, 0.062, -0.21, VM.dark);
      part(g, 0.024, 0.012, 0.014, 0, 0.062, 0.015, VM.dark);
      pgrip(g, 0, -0.085, 0.03);
      trigger(g, -0.04, -0.03);
      part(g, 0.032, 0.012, 0.016, 0, 0.0, -0.205, VM.dark);
      hand(g, 0.0, -0.085, 0.045, 1);
      hand(g, -0.048, -0.08, 0.035, -1);
      mz = -0.27;
    } else if (id === 'deagle') {
      part(g, 0.044, 0.05, 0.3, 0, 0.034, -0.1, VM.steel);
      ribbed(g, 0.02, 0.012, 0.28, 0, 0.066, -0.1, VM.rail);
      part(g, 0.046, 0.04, 0.26, 0, -0.008, -0.1, VM.metal);
      cyl(g, 0.015, 0.05, 0, 0.034, -0.27, VM.dark);
      part(g, 0.011, 0.016, 0.012, 0, 0.078, -0.24, VM.dark);
      part(g, 0.026, 0.014, 0.016, 0, 0.078, 0.04, VM.dark);
      pgrip(g, 0, -0.09, 0.05, VM.wood);
      trigger(g, -0.045, -0.04);
      hand(g, 0.0, -0.09, 0.06, 1);
      hand(g, -0.055, -0.085, 0.05, -1);
      mz = -0.31;
    } else if (id === 'uzi') {
      part(g, 0.06, 0.078, 0.3, 0, 0, -0.04, VM.metal);
      ribbed(g, 0.062, 0.012, 0.3, 0, 0.044, -0.04, VM.rail);
      part(g, 0.058, 0.07, 0.07, 0, 0.0, -0.22, VM.dark);
      cyl(g, 0.011, 0.14, 0, 0.012, -0.3, VM.steel);
      part(g, 0.04, 0.2, 0.05, 0, -0.13, 0.0, VM.dark);
      part(g, 0.045, 0.02, 0.055, 0, -0.235, 0.0, VM.poly);
      part(g, 0.05, 0.05, 0.085, 0, -0.035, 0.0, VM.poly);
      part(g, 0.01, 0.01, 0.2, 0.02, 0.0, 0.25, VM.steel);
      part(g, 0.01, 0.01, 0.2, -0.02, 0.0, 0.25, VM.steel);
      part(g, 0.05, 0.05, 0.012, 0, 0.0, 0.35, VM.dark);
      part(g, 0.012, 0.03, 0.012, 0, 0.058, -0.25, VM.dark);
      part(g, 0.024, 0.016, 0.02, 0, 0.056, 0.07, VM.dark);
      trigger(g, -0.055, 0.075);
      hand(g, 0.0, -0.085, 0.04, 1);
      hand(g, 0.0, -0.065, -0.2, -1, true);
      mz = -0.4;
    } else if (id === 'rifle') {
      // M416
      part(g, 0.066, 0.092, 0.34, 0, 0, -0.02, VM.metal);
      ribbed(g, 0.032, 0.016, 0.52, 0, 0.054, -0.1, VM.rail);
      part(g, 0.074, 0.075, 0.3, 0, -0.004, -0.34, VM.poly);
      ribbed(g, 0.076, 0.014, 0.28, 0, 0.037, -0.34, VM.rail);
      ribbed(g, 0.014, 0.07, 0.26, 0.04, -0.004, -0.34, VM.rail);
      ribbed(g, 0.014, 0.07, 0.26, -0.04, -0.004, -0.34, VM.rail);
      cyl(g, 0.012, 0.16, 0, 0.012, -0.58, VM.steel);
      cylR(g, 0.021, 0.021, 0.075, 0, 0.012, -0.69, VM.dark, 12);
      cylR(g, 0.023, 0.023, 0.01, 0, 0.012, -0.73, VM.dark, 12);
      redDot(g, 0, 0.068, -0.02);
      part(g, 0.016, 0.034, 0.016, 0, 0.064, -0.6, VM.dark);
      part(g, 0.04, 0.15, 0.075, 0, -0.12, -0.04, VM.dark, -0.12);
      part(g, 0.042, 0.02, 0.08, 0, -0.2, -0.065, VM.poly, -0.12);
      cylV(g, 0.017, 0.1, 0, -0.07, -0.42, VM.poly);
      pgrip(g, 0, -0.1, 0.1);
      cylR(g, 0.02, 0.02, 0.1, 0, 0.01, 0.2, VM.dark, 10);
      part(g, 0.056, 0.12, 0.2, 0, -0.025, 0.34, VM.poly);
      part(g, 0.058, 0.13, 0.02, 0, -0.025, 0.45, VM.dark);
      part(g, 0.016, 0.014, 0.05, 0.036, 0.03, 0.0, VM.steel);
      trigger(g, -0.062, 0.03);
      hand(g, 0.0, -0.105, 0.1, 1);
      hand(g, 0.0, -0.075, -0.4, -1, true);
      mz = -0.78;
    } else if (id === 'akm') {
      part(g, 0.062, 0.082, 0.38, 0, 0, -0.05, VM.metal);
      part(g, 0.05, 0.03, 0.34, 0, 0.05, -0.04, VM.dark);
      part(g, 0.068, 0.036, 0.3, 0, -0.025, -0.4, VM.wood);
      part(g, 0.068, 0.04, 0.3, 0, 0.026, -0.4, VM.wood);
      cylR(g, 0.015, 0.015, 0.3, 0, 0.056, -0.4, VM.metal, 10);
      cyl(g, 0.012, 0.18, 0, 0.0, -0.66, VM.steel);
      part(g, 0.02, 0.05, 0.02, 0, 0.034, -0.68, VM.dark);
      part(g, 0.012, 0.03, 0.012, 0, 0.074, -0.68, VM.dark);
      cylR(g, 0.02, 0.016, 0.06, 0, 0.0, -0.77, VM.dark, 10);
      part(g, 0.02, 0.012, 0.06, 0, 0.056, 0.14, VM.dark);
      part(g, 0.042, 0.07, 0.075, 0, -0.1, -0.06, VM.dark, -0.25);
      part(g, 0.042, 0.07, 0.075, 0, -0.165, -0.015, VM.dark, -0.55);
      part(g, 0.042, 0.06, 0.075, 0, -0.215, 0.05, VM.dark, -0.85);
      pgrip(g, 0, -0.095, 0.11, VM.wood);
      part(g, 0.056, 0.115, 0.3, 0, -0.03, 0.36, VM.wood, 0.05);
      part(g, 0.058, 0.13, 0.02, 0, -0.03, 0.51, VM.dark);
      trigger(g, -0.055, 0.04);
      hand(g, 0.0, -0.105, 0.11, 1);
      hand(g, 0.0, -0.065, -0.4, -1, true);
      mz = -0.82;
    } else if (id === 'dmr') {
      // SKS
      part(g, 0.06, 0.07, 0.3, 0, 0.0, -0.05, VM.metal);
      part(g, 0.062, 0.11, 0.86, 0, -0.035, -0.1, VM.wood);
      part(g, 0.062, 0.05, 0.5, 0, 0.045, -0.5, VM.wood);
      cyl(g, 0.012, 0.5, 0, 0.026, -0.75, VM.steel);
      cylR(g, 0.012, 0.012, 0.3, 0, 0.052, -0.55, VM.metal, 8);
      cylR(g, 0.018, 0.018, 0.06, 0, 0.026, -0.99, VM.dark, 10);
      part(g, 0.016, 0.04, 0.016, 0, 0.058, -0.98, VM.dark);
      part(g, 0.044, 0.1, 0.09, 0, -0.1, -0.02, VM.dark);
      part(g, 0.056, 0.12, 0.26, 0, -0.04, 0.46, VM.wood, 0.1);
      part(g, 0.058, 0.13, 0.02, 0, -0.045, 0.6, VM.dark);
      scope(g, 0, 0.1, -0.06, 0.22, 0.018);
      trigger(g, -0.05, 0.08);
      hand(g, 0.0, -0.085, 0.14, 1);
      hand(g, 0.0, -0.045, -0.42, -1, true);
      mz = -1.03;
    } else if (id === 'lmg') {
      // M249
      part(g, 0.075, 0.1, 0.48, 0, 0, -0.02, VM.metal);
      part(g, 0.04, 0.03, 0.2, 0, 0.065, -0.1, VM.dark);
      part(g, 0.078, 0.06, 0.18, 0, -0.07, -0.02, VM.olive);
      part(g, 0.12, 0.13, 0.15, 0, -0.14, -0.02, VM.olive);
      part(g, 0.122, 0.02, 0.152, 0, -0.205, -0.02, VM.dark);
      part(g, 0.02, 0.03, 0.1, 0.045, -0.09, -0.08, VM.steel);
      cylR(g, 0.03, 0.03, 0.4, 0, 0.012, -0.5, VM.dark, 14);
      for (var j = 0; j < 7; j++) cylR(g, 0.033, 0.033, 0.012, 0, 0.012, -0.34 - j * 0.055, VM.metal, 14);
      cylR(g, 0.014, 0.014, 0.14, 0, 0.012, -0.78, VM.steel, 10);
      cylR(g, 0.024, 0.02, 0.07, 0, 0.012, -0.88, VM.dark, 12);
      part(g, 0.014, 0.1, 0.012, 0.03, -0.085, -0.62, VM.dark, 0.5);
      part(g, 0.014, 0.1, 0.012, -0.03, -0.085, -0.62, VM.dark, 0.5);
      part(g, 0.02, 0.06, 0.02, 0, 0.1, -0.1, VM.dark);
      part(g, 0.14, 0.02, 0.03, 0, 0.126, -0.1, VM.dark);
      part(g, 0.016, 0.04, 0.016, 0, 0.06, -0.86, VM.dark);
      pgrip(g, 0, -0.105, 0.12);
      part(g, 0.06, 0.14, 0.34, 0, -0.03, 0.36, VM.poly);
      part(g, 0.062, 0.15, 0.02, 0, -0.03, 0.54, VM.dark);
      trigger(g, -0.065, 0.06);
      hand(g, 0.0, -0.115, 0.12, 1);
      hand(g, 0.0, -0.065, -0.36, -1, true);
      mz = -0.92;
    } else if (id === 'shotgun') {
      // S12K
      part(g, 0.08, 0.09, 0.4, 0, 0.0, -0.04, VM.metal);
      ribbed(g, 0.034, 0.014, 0.42, 0, 0.052, -0.05, VM.rail);
      part(g, 0.1, 0.1, 0.25, 0, -0.09, -0.04, VM.dark);
      ribbed(g, 0.102, 0.03, 0.24, 0, -0.125, -0.04, VM.rail);
      part(g, 0.076, 0.07, 0.3, 0, 0.0, -0.4, VM.poly);
      cylR(g, 0.024, 0.024, 0.34, 0, 0.018, -0.56, VM.steel, 14);
      cylR(g, 0.03, 0.03, 0.08, 0, 0.018, -0.76, VM.dark, 14);
      for (var k = 0; k < 3; k++) cylR(g, 0.032, 0.032, 0.008, 0, 0.018, -0.73 - k * 0.025, VM.metal, 14);
      part(g, 0.016, 0.034, 0.016, 0, 0.056, -0.76, VM.dark);
      pgrip(g, 0, -0.1, 0.16);
      part(g, 0.058, 0.115, 0.28, 0, -0.025, 0.4, VM.poly);
      part(g, 0.06, 0.125, 0.02, 0, -0.025, 0.55, VM.dark);
      trigger(g, -0.06, 0.08);
      hand(g, 0.0, -0.115, 0.16, 1);
      hand(g, 0.0, -0.075, -0.38, -1, true);
      mz = -0.82;
    } else if (id === 'sniper') {
      // Kar98k
      part(g, 0.06, 0.07, 0.3, 0, 0.0, -0.02, VM.metal);
      part(g, 0.058, 0.07, 0.95, 0, -0.035, -0.18, VM.wood);
      part(g, 0.06, 0.048, 0.6, 0, 0.0, -0.58, VM.wood);
      cyl(g, 0.014, 0.8, 0, 0.026, -0.7, VM.steel);
      cylR(g, 0.017, 0.017, 0.03, 0, 0.026, -1.12, VM.dark, 10);
      part(g, 0.016, 0.04, 0.016, 0, 0.056, -1.1, VM.dark);
      part(g, 0.03, 0.03, 0.04, 0, 0.058, 0.08, VM.dark);
      part(g, 0.065, 0.014, 0.1, 0, -0.07, -0.06, VM.steel);
      part(g, 0.06, 0.02, 0.1, 0, -0.085, -0.1, VM.dark);
      part(g, 0.065, 0.12, 0.34, 0, -0.07, 0.5, VM.wood, 0.14);
      part(g, 0.067, 0.14, 0.02, 0, -0.08, 0.68, VM.dark);
      cyl(g, 0.007, 0.07, 0.065, 0.035, 0.07, VM.steel).rotation.set(0, 0, Math.PI / 2);
      var kb = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), VM.steel); kb.position.set(0.1, 0.035, 0.07); g.add(kb);
      trigger(g, -0.06, 0.1);
      hand(g, 0.0, -0.085, 0.14, 1);
      hand(g, 0.0, -0.045, -0.5, -1, true);
      mz = -1.16;
    } else {
      // AWM
      part(g, 0.066, 0.1, 0.5, 0, 0.0, -0.05, VM.olive);
      part(g, 0.07, 0.07, 0.58, 0, -0.03, -0.55, VM.olive);
      part(g, 0.06, 0.12, 0.42, 0, -0.04, 0.4, VM.olive, 0.05);
      part(g, 0.062, 0.03, 0.2, 0, 0.065, 0.5, VM.dark);
      part(g, 0.064, 0.14, 0.02, 0, -0.04, 0.62, VM.dark);
      cylR(g, 0.022, 0.022, 0.62, 0, 0.02, -0.82, VM.dark, 14);
      cylR(g, 0.034, 0.034, 0.14, 0, 0.02, -1.14, VM.metal, 14);
      for (var q = 0; q < 3; q++) part(g, 0.05, 0.05, 0.006, 0, 0.02, -1.1 - q * 0.04, VM.dark);
      part(g, 0.044, 0.15, 0.08, 0, -0.14, -0.02, VM.dark, -0.1);
      pgrip(g, 0, -0.105, 0.18, VM.olive);
      scope(g, 0, 0.108, -0.1, 0.4, 0.026);
      part(g, 0.014, 0.03, 0.2, 0, 0.06, -0.1, VM.dark);
      cyl(g, 0.008, 0.08, 0.075, 0.04, 0.08, VM.steel).rotation.set(0, 0, Math.PI / 2);
      var kb2 = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 6), VM.dark); kb2.position.set(0.12, 0.04, 0.08); g.add(kb2);
      part(g, 0.012, 0.16, 0.012, 0.035, -0.12, -0.62, VM.dark, 0.5);
      part(g, 0.012, 0.16, 0.012, -0.035, -0.12, -0.62, VM.dark, 0.5);
      trigger(g, -0.065, 0.12);
      hand(g, 0.0, -0.11, 0.18, 1);
      hand(g, 0.0, -0.06, -0.42, -1, true);
      mz = -1.22;
    }
    var flash = new THREE.Group();
    var f1 = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), VM.flash);
    var f2 = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), VM.flash);
    f2.rotation.z = Math.PI / 4;
    var f3 = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), VM.flash);
    f3.rotation.y = Math.PI / 2;
    flash.add(f1); flash.add(f2); flash.add(f3);
    flash.position.set(0, 0.02, mz - 0.06);
    flash.visible = false;
    g.add(flash);
    var muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0.02, mz);
    g.add(muzzle);
    // uzun silahlar ekrana sığsın deyə bir qədər kiçildilir
    var sc = id === 'sniper' || id === 'awm' || id === 'dmr' ? 0.8 : 1;
    g.scale.set(sc, sc, sc);
    g.visible = false;
    return { g: g, flash: flash, muzzle: muzzle };
  }
  var vmRoot = new THREE.Group();
  vmScene.add(vmRoot);
  ROUND_VM = REAL;
  var vms = ORDER.map(function (id) { var v = buildVM(id); vmRoot.add(v.g); return v; });
  ROUND_VM = false;
  var flashUntil = 0;

  /* ======================= Digər oyunçular (əsgər modeli) ======================= */
  var remotes = new Map(), bossHp = 0, bossMax = 1;
  var AV = REAL ? {
    leg: new THREE.CylinderGeometry(0.118, 0.088, 0.66, 12),
    boot: roundedGeo(0.26, 0.14, 0.36, 0.05),
    vest: roundedGeo(0.62, 0.5, 0.38, 0.1),
    shirt: roundedGeo(0.54, 0.62, 0.3, 0.09),
    belt: roundedGeo(0.58, 0.1, 0.34, 0.035),
    head: new THREE.SphereGeometry(0.14, 16, 12).scale(0.95, 1.12, 1.05),
    helmet: new THREE.SphereGeometry(0.19, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    visor: roundedGeo(0.28, 0.08, 0.06, 0.025),
    arm: new THREE.CylinderGeometry(0.07, 0.058, 0.5, 10).rotateX(Math.PI / 2),
    hand: new THREE.SphereGeometry(0.062, 8, 6),
    gunBody: roundedGeo(0.07, 0.1, 0.55, 0.022),
    gunBarrel: new THREE.CylinderGeometry(0.014, 0.014, 0.4, 8).rotateX(Math.PI / 2),
    neck: new THREE.CylinderGeometry(0.06, 0.07, 0.14, 8),
    pack: roundedGeo(0.4, 0.46, 0.2, 0.06), pouch: roundedGeo(0.1, 0.12, 0.06, 0.02), pad: roundedGeo(0.15, 0.1, 0.15, 0.04),
    strap: roundedGeo(0.28, 0.05, 0.28, 0.02), mag: roundedGeo(0.05, 0.14, 0.07, 0.015)
  } : {
    leg: new THREE.BoxGeometry(0.24, 0.66, 0.28),
    boot: new THREE.BoxGeometry(0.26, 0.14, 0.36),
    vest: new THREE.BoxGeometry(0.62, 0.5, 0.38),
    shirt: new THREE.BoxGeometry(0.54, 0.62, 0.3),
    belt: new THREE.BoxGeometry(0.58, 0.1, 0.34),
    head: new THREE.BoxGeometry(0.26, 0.28, 0.26),
    helmet: new THREE.SphereGeometry(0.19, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    visor: new THREE.BoxGeometry(0.28, 0.08, 0.06),
    arm: new THREE.BoxGeometry(0.13, 0.13, 0.5),
    hand: new THREE.BoxGeometry(0.1, 0.1, 0.1),
    gunBody: new THREE.BoxGeometry(0.07, 0.1, 0.55),
    gunBarrel: new THREE.BoxGeometry(0.03, 0.03, 0.4),
    pack: new THREE.BoxGeometry(0.4, 0.46, 0.2), pouch: new THREE.BoxGeometry(0.1, 0.12, 0.06), pad: new THREE.BoxGeometry(0.15, 0.1, 0.15),
    strap: new THREE.BoxGeometry(0.28, 0.05, 0.28), mag: new THREE.BoxGeometry(0.05, 0.14, 0.07)
  };
  var AVM = REAL ? {
    pants: lambert(tCamo, 0x0a0a0a, 4, 0.5), shirt: lambert(tCamo, 0x0a0a0a, 4, 0.5),
    boots: pbr(0x1b1b1d, 0.1, 0.55), gear: pbr(0x24262a, 0.2, 0.62),
    skin: pbr(0xe0b894, 0, 0.55), skinBot: pbr(0x4a1c1c, 0, 0.6),
    helmet: pbr(0x3b4632, 0.15, 0.45), helmetBot: pbr(0x2a2a2e, 0.25, 0.4),
    visor: new THREE.MeshBasicMaterial({ color: 0x0a0e12 }),
    visorBot: new THREE.MeshBasicMaterial({ color: 0xff2a2a })
  } : {
    pants: ph(0xffffff, 0x0a0a0a, 4, { map: tCamo }),
    boots: ph(0x1b1b1d, 0x333333, 30),
    shirt: ph(0xffffff, 0x0a0a0a, 4, { map: tCamo }),
    gear: ph(0x24262a, 0x3a3c40, 25),
    skin: ph(0xe0b894, 0x2a1d14, 10),
    skinBot: ph(0x4a1c1c, 0x201010, 10),
    helmet: ph(0x3b4632, 0x606a55, 45),
    helmetBot: ph(0x2a2a2e, 0x555555, 45),
    visor: new THREE.MeshBasicMaterial({ color: 0x0a0e12 }),
    visorBot: new THREE.MeshBasicMaterial({ color: 0xff2a2a })
  };
  function hueColor(id) { return new THREE.Color().setHSL((id * 0.137) % 1, 0.65, 0.5); }
  var VEST_BASE = new THREE.Color(0x3b4632);
  function entityColor(id, bot) {
    if (bot) return new THREE.Color(0x7a1f1f);
    if (mode === 'tdm' || mode === 'ctf') {
      var r = roster.get(id), t = r && r.team;
      return new THREE.Color(t === 'red' ? 0xd9434a : t === 'blue' ? 0x3f7be0 : 0x888888);
    }
    return hueColor(id);
  }
  function nameOf(id) {
    var r = roster.get(id);
    if (r) return r.name;
    return id >= 1000 ? (mode === 'zombie' ? 'Zombi' : 'Bot') : '?';
  }
  function makeTag(text, color) {
    var c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    var g = c.getContext('2d');
    g.font = '700 34px Rajdhani, Segoe UI, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.75)'; g.strokeText(text, 128, 34);
    g.fillStyle = color; g.fillText(text, 128, 34);
    var tex = new THREE.CanvasTexture(c);
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sp.scale.set(1.6, 0.4, 1);
    sp.position.y = 2.3;
    return sp;
  }
  function makeRemote(id, bot) {
    var g = new THREE.Group();
    var bodyMat = ph(entityColor(id, bot), 0x1a1a1a, 20);
    var cast = !bot;
    function add(geo, mat, x, y, z, parent) {
      var m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.castShadow = cast;
      (parent || g).add(m);
      return m;
    }
    // ayaqlar (omba nöqtəsindən yellənir)
    var legL = new THREE.Group(), legR = new THREE.Group();
    legL.position.set(-0.17, 0.78, 0); legR.position.set(0.17, 0.78, 0);
    add(AV.leg, AVM.pants, 0, -0.33, 0, legL);
    add(AV.leg, AVM.pants, 0, -0.33, 0, legR);
    if (!bot) { add(AV.boot, AVM.boots, 0, -0.7, -0.04, legL); add(AV.boot, AVM.boots, 0, -0.7, -0.04, legR); }
    g.add(legL); g.add(legR);
    // gövdə
    add(AV.vest, bodyMat, 0, 1.13, 0);
    if (!bot) {
      add(AV.pack, AVM.gear, 0, 1.12, 0.28);
      add(AV.pouch, AVM.gear, -0.15, 1.05, -0.2); add(AV.pouch, AVM.gear, 0.0, 1.05, -0.2); add(AV.pouch, AVM.gear, 0.15, 1.05, -0.2);
      add(AV.pad, AVM.gear, 0, -0.42, -0.1, legL); add(AV.pad, AVM.gear, 0, -0.42, -0.1, legR);
    }
    if (!bot) { add(AV.shirt, AVM.shirt, 0, 1.07, 0); add(AV.belt, AVM.gear, 0, 0.82, 0); }
    // baş və qollar (yuxarı-aşağı baxışla birgə fırlanır)
    var aim = new THREE.Group();
    aim.position.set(0, 1.4, 0);
    if (AV.neck) add(AV.neck, bot ? AVM.skinBot : AVM.skin, 0, 0.04, 0, aim);
    add(AV.head, bot ? AVM.skinBot : AVM.skin, 0, 0.2, 0, aim);
    var helmet = add(AV.helmet, bot ? AVM.helmetBot : AVM.helmet, 0, 0.3, 0, aim);
    helmet.scale.set(1.15, 1, 1.2);
    add(AV.visor, bot ? AVM.visorBot : AVM.visor, 0, 0.22, -0.13, aim);
    add(AV.arm, AVM.shirt, 0.2, -0.12, -0.25, aim);
    var lArm = add(AV.arm, AVM.shirt, -0.17, -0.15, -0.3, aim);
    lArm.rotation.y = -0.2;
    if (!bot) { add(AV.hand, AVM.skin, 0.2, -0.12, -0.52, aim); add(AV.hand, AVM.skin, -0.2, -0.15, -0.55, aim); }
    var gun = new THREE.Group();
    gun.position.set(0.12, -0.14, -0.42);
    var gunParts = [add(AV.gunBody, AVM.gear, 0, 0, 0, gun), add(AV.gunBarrel, AVM.gear, 0, 0.01, -0.42, gun)];
    aim.add(gun);
    g.add(aim);
    scene.add(g);
    var r = {
      id: id, bot: bot, group: g, bodyMat: bodyMat, aim: aim, legL: legL, legR: legR, gun: gun, gunParts: gunParts, helmet: helmet,
      tag: null, tagKey: '', buf: [], alive: true, diedAt: 0, dyingUntil: 0, seen: 0, walkT: 0, lx: 0, lz: 0, hp: 100,
      crouch: false, cr: 0, hm: 50, wi: RIFLE
    };
    refreshLook(r);
    return r;
  }
  /* ---- zombi modelləri ---- */
  var tZomb = canvasTex(128, function (g, s) {
    var r = rng(77);
    g.fillStyle = '#5c6f4c'; g.fillRect(0, 0, s, s);
    dots(g, s, 900, 0.22, r, false);
    for (var i = 0; i < 16; i++) {
      g.fillStyle = 'rgba(' + (90 + (r() * 40) | 0) + ',10,10,' + (0.3 + r() * 0.4) + ')';
      g.beginPath(); g.ellipse(r() * s, r() * s, 3 + r() * 10, 2 + r() * 8, r() * 3, 0, 6.3); g.fill();
    }
    g.strokeStyle = 'rgba(20,25,15,.5)'; g.lineWidth = 2;
    for (var j = 0; j < 6; j++) { g.beginPath(); g.moveTo(r() * s, r() * s); g.lineTo(r() * s, r() * s); g.stroke(); }
  });
  var tRags = canvasTex(128, function (g, s) {
    var r = rng(78);
    g.fillStyle = '#3b3a30'; g.fillRect(0, 0, s, s);
    dots(g, s, 700, 0.25, r, false);
    for (var i = 0; i < 10; i++) {
      g.fillStyle = 'rgba(' + (80 + (r() * 40) | 0) + ',8,8,' + (0.35 + r() * 0.4) + ')';
      g.beginPath(); g.ellipse(r() * s, r() * s, 4 + r() * 12, 3 + r() * 9, r() * 3, 0, 6.3); g.fill();
    }
    for (var k = 0; k < 7; k++) { g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(r() * s, r() * s, 2 + r() * 3, 8 + r() * 20); }
  });
  var ZM = {
    skin: ph(0xffffff, 0x151a10, 8, { map: tZomb }),
    rags: ph(0xffffff, 0x0a0a0a, 4, { map: tRags }),
    pants: ph(0x2c313b, 0x0a0a0a, 4),
    eye: new THREE.MeshBasicMaterial({ color: 0xffe93a }),
    eyeBoss: new THREE.MeshBasicMaterial({ color: 0xff2a1a }),
    sack: new THREE.MeshPhongMaterial({ color: 0x7bd62f, emissive: 0x2a5a10, specular: 0xffffff, shininess: 60 }),
    boss: ph(0x6b4a3a, 0x201510, 10, { map: tZomb }),
    bone: ph(0xd8d2bc, 0x444444, 20),
    bomb: ph(0xd96a2a, 0x331100, 18, { map: tZomb }),
    bombSack: new THREE.MeshPhongMaterial({ color: 0xff3a1a, emissive: 0xaa2200, specular: 0xffffff, shininess: 80 }),
    toxic: ph(0x9fd44a, 0x1a3a05, 10, { map: tZomb }),
    toxSack: new THREE.MeshPhongMaterial({ color: 0x66ff33, emissive: 0x1f8a0a, specular: 0xffffff, shininess: 90 })
  };
  var ZG = {
    leg: REAL ? new THREE.CylinderGeometry(0.115, 0.085, 0.7, 10) : new THREE.BoxGeometry(0.22, 0.7, 0.26),
    torso: REAL ? roundedGeo(0.5, 0.66, 0.3, 0.1) : new THREE.BoxGeometry(0.5, 0.66, 0.3),
    head: REAL ? new THREE.SphereGeometry(0.145, 14, 10).scale(0.95, 1.08, 1.0) : new THREE.BoxGeometry(0.27, 0.3, 0.28),
    jaw: REAL ? roundedGeo(0.2, 0.07, 0.18, 0.03) : new THREE.BoxGeometry(0.22, 0.07, 0.2),
    arm: REAL ? new THREE.CylinderGeometry(0.066, 0.05, 0.62, 8).rotateX(Math.PI / 2) : new THREE.BoxGeometry(0.12, 0.12, 0.62), eye: new THREE.BoxGeometry(0.05, 0.03, 0.02),
    sack: new THREE.SphereGeometry(0.2, 10, 8), spike: new THREE.ConeGeometry(0.06, 0.3, 6)
  };
  // type: 0 adi, 1 qaçan, 2 tank, 3 tüpürən, 4 boss
  function makeZombie(id, zt) {
    var g = new THREE.Group(), zi = new THREE.Group();
    g.add(zi);
    var scale = [1, 0.94, 1.3, 1, 1.75, 1.08, 1.12][zt] || 1;
    var wide = zt === 2 ? 1.35 : zt === 4 ? 1.25 : 1;
    zi.scale.set(scale * wide, scale, scale * wide);
    var skin = zt === 4 ? ZM.boss : zt === 5 ? ZM.bomb : zt === 6 ? ZM.toxic : ZM.skin;
    var cast = zt === 4;
    function add(geo, mat, x, y, z, parent) {
      var m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = cast; (parent || zi).add(m); return m;
    }
    var legL = new THREE.Group(), legR = new THREE.Group();
    legL.position.set(-0.15, 0.78, 0); legR.position.set(0.15, 0.78, 0);
    add(ZG.leg, ZM.pants, 0, -0.35, 0, legL); add(ZG.leg, ZM.pants, 0, -0.35, 0, legR);
    zi.add(legL); zi.add(legR);
    var torso = add(ZG.torso, ZM.rags, 0, 1.12, 0);
    if (zt === 1) torso.rotation.x = -0.22; // qaçan: irəli əyilib
    var aim = new THREE.Group(); aim.position.set(0, 1.42, 0); zi.add(aim);
    var head = new THREE.Group(); head.position.set(0, 0.2, -0.02); head.rotation.x = 0.18; aim.add(head);
    add(ZG.head, skin, 0, 0, 0, head);
    var jaw = add(ZG.jaw, skin, 0, -0.2, -0.02, head);
    var ey = zt === 4 ? ZM.eyeBoss : ZM.eye;
    add(ZG.eye, ey, -0.07, 0.03, -0.145, head); add(ZG.eye, ey, 0.07, 0.03, -0.145, head);
    var arms = new THREE.Group(); arms.position.set(0, -0.12, 0); aim.add(arms);
    var aL = add(ZG.arm, skin, -0.3, 0.0, -0.3, arms), aR = add(ZG.arm, skin, 0.3, 0.0, -0.3, arms);
    aL.rotation.x = 0.1; aR.rotation.x = 0.1;
    if (zt === 2) { add(ZG.torso, ZM.rags, 0, 1.18, 0.0).scale.set(1.15, 0.9, 1.2); }
    if (zt === 3) { var sk = add(ZG.sack, ZM.sack, 0, 1.12, -0.2); sk.scale.set(1, 1.2, 1); add(ZG.sack, ZM.sack, 0.1, 1.5, 0.05).scale.setScalar(0.5); }
    if (zt === 5) {
      for (var bk = 0; bk < 3; bk++) { var st = add(ZG.torso, ZM.bombSack, (bk - 1) * 0.16, 1.12, -0.19); st.scale.set(0.3, 0.55, 0.4); }
      var bs = add(ZG.sack, ZM.bombSack, 0, 1.4, -0.2); bs.scale.set(0.9, 0.9, 0.9);
    }
    if (zt === 6) {
      var ts = add(ZG.sack, ZM.toxSack, 0, 1.1, -0.22); ts.scale.set(1.5, 1.4, 1.3);
      add(ZG.sack, ZM.toxSack, 0.16, 1.55, 0.05).scale.setScalar(0.6);
      add(ZG.sack, ZM.toxSack, -0.15, 0.8, -0.2).scale.setScalar(0.55);
    }
    if (zt === 4) {
      for (var k = 0; k < 5; k++) { var sp = add(ZG.spike, ZM.bone, (k - 2) * 0.12, 1.5 + (k % 2) * 0.05, 0.2); sp.rotation.x = -0.5; }
      add(ZG.spike, ZM.bone, -0.2, 1.88, 0).rotation.z = 0.5; add(ZG.spike, ZM.bone, 0.2, 1.88, 0).rotation.z = -0.5;
    }
    scene.add(g);
    var r = {
      id: id, bot: true, zt: zt, group: g, bodyMat: { dispose: function () {}, color: { copy: function () {} } }, aim: aim, legL: legL, legR: legR, gun: new THREE.Group(), helmet: new THREE.Group(),
      arms: arms, head: head, jaw: jaw, zi: zi, hitAt: 0, tag: null, tagKey: '', buf: [], alive: true, diedAt: 0, dyingUntil: 0, seen: 0, walkT: Math.random() * 6, lx: 0, lz: 0, hp: 100,
      crouch: false, cr: 0, hm: 0, wi: RIFLE, biteAt: 0, nextGroan: performance.now() + 500 + Math.random() * 3000
    };
    return r;
  }
  var lastGroan = 0;
  function zombieAnim(r, now, speed) {
    var w = r.walkT;
    r.group.rotation.z = Math.sin(w * 0.5) * (r.zt === 1 ? 0.04 : 0.07);
    r.head.rotation.z = Math.sin(w * 0.37) * 0.16;
    var lunge = clamp(1 - (now - r.biteAt) / 280, 0, 1);
    r.arms.rotation.x = Math.sin(w * 0.6) * 0.07 - lunge * 0.45;
    r.arms.position.z = -lunge * 0.22;
    var fl = clamp(1 - (now - r.hitAt) / 220, 0, 1);
    r.zi.rotation.x = -fl * 0.2;
    r.jaw.position.y = -0.2 - lunge * 0.06 - Math.abs(Math.sin(w * 0.3)) * 0.015;
    if (r.alive && now > r.nextGroan) {
      var d = Math.hypot(r.group.position.x - camera.position.x, r.group.position.z - camera.position.z);
      r.nextGroan = now + 2500 + Math.random() * 4500;
      if (d < 28 && now - lastGroan > 350) {
        lastGroan = now;
        var base = r.zt === 4 ? 38 : r.zt === 2 ? 52 : r.zt === 1 ? 110 : r.zt === 5 ? 140 : r.zt === 6 ? 60 : 70 + Math.random() * 25;
        tone(base, r.zt === 4 ? 1.1 : 0.6, clamp(1 - d / 28, 0, 1) * (r.zt === 4 ? 0.4 : 0.2), 'sawtooth');
      }
    }
  }
  function refreshLook(r) {
    if (r.zt != null) return;
    r.bodyMat.color.copy(entityColor(r.id, r.bot));
    if (REAL) r.bodyMat.color.multiplyScalar(0.5).lerp(VEST_BASE, 0.3);
    if (!r.bot) { var rro = roster.get(r.id); applyRemoteSkin(r, (rro && rro.sk) || 'default'); }
    var name = r.bot ? 'Bot' : nameOf(r.id);
    var col = '#ffffff';
    if ((mode === 'tdm' || mode === 'ctf') && !r.bot) { var ro = roster.get(r.id); col = ro && ro.team === 'red' ? '#ff8d92' : '#8db5ff'; }
    var key = name + col;
    if (key === r.tagKey) return;
    if (r.tag) { r.group.remove(r.tag); r.tag.material.map.dispose(); r.tag.material.dispose(); }
    r.tag = makeTag(name, col);
    r.group.add(r.tag);
    r.tagKey = key;
  }
  function removeRemote(r) {
    scene.remove(r.group);
    if (r.tag) { r.tag.material.map.dispose(); r.tag.material.dispose(); }
    r.bodyMat.dispose();
    remotes.delete(r.id);
  }
  function angDiff(a, b) {
    var d = (b - a) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
  }
  function updateRemote(r, rt, dt, now) {
    var b = r.buf;
    if (!b.length) return;
    var i = 0;
    while (i < b.length && b[i].t < rt) i++;
    var a, c, f = 0;
    if (i === 0) { a = c = b[0]; }
    else if (i >= b.length) { a = c = b[b.length - 1]; }
    else { a = b[i - 1]; c = b[i]; f = (rt - a.t) / Math.max(1, c.t - a.t); }
    while (b.length > 2 && b[1].t < rt) b.shift();
    var x = a.x + (c.x - a.x) * f, y = a.y + (c.y - a.y) * f, z = a.z + (c.z - a.z) * f;
    var speed = Math.hypot(x - r.lx, z - r.lz) / Math.max(dt, 0.001);
    r.lx = x; r.lz = z;
    r.group.position.set(x, y, z);
    r.group.rotation.y = a.yaw + angDiff(a.yaw, c.yaw) * f;
    r.aim.rotation.x = a.pitch + (c.pitch - a.pitch) * f;
    r.walkT += speed * dt * 1.6;
    var amp = Math.min(0.9, speed * 0.15);
    r.legL.rotation.x = Math.sin(r.walkT) * amp;
    r.legR.rotation.x = -Math.sin(r.walkT) * amp;
    // əyilmə: gövdə alçalır
    r.cr += ((r.crouch ? 1 : 0) - r.cr) * Math.min(1, dt * 10);
    r.group.scale.y = 1 - r.cr * 0.3;
    r.gun.scale.z = (W[ORDER[r.wi]] || { len: 1 }).len;
    r.gun.visible = r.armed !== false;
    r.helmet.visible = r.bot || r.hm > 0;
    if (r.tag) r.tag.scale.set(1.6, 0.4 / r.group.scale.y, 1);
    if (r.zt != null) zombieAnim(r, now, speed);
    if (!r.alive) {
      var dd = now - r.diedAt, dur = r.zt === 4 ? 800 : r.zt != null ? 480 : 350;
      var p = clamp(dd / dur, 0, 1);
      r.group.rotation.x = (r.zt != null ? -1 : 1) * p * Math.PI / 2;
      if (r.zt != null && dd > 900) r.group.position.y -= clamp((dd - 900) / 700, 0, 1) * 0.45;
      if (r.tag) r.tag.visible = false;
      r.group.visible = now - r.diedAt < 1600;
    } else {
      r.group.rotation.x = 0;
      r.group.visible = !r.inCar;
      if (r.tag) r.tag.visible = !r.inCar;
    }
  }

  /* ======================= Effektlər ======================= */
  var fx = [];
  var gSpark = new THREE.SphereGeometry(0.09, 6, 5);
  var gTracer = new THREE.BoxGeometry(1, 1, 1);
  var mTracer = new THREE.MeshBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.9 });
  var mSpark = new THREE.MeshBasicMaterial({ color: 0xffb347 });
  var puffTex = softTex('rgba(210,200,185,.9)', 'rgba(210,200,185,0)');
  var mAcid = new THREE.MeshBasicMaterial({ color: 0x8cff3a, transparent: true, opacity: 0.9 });
  function tracer(a, b, now, acid) {
    var d = a.distanceTo(b);
    if (d < 0.5 || fx.length > 220) return;
    var m = new THREE.Mesh(gTracer, acid ? mAcid : mTracer);
    m.position.copy(a).lerp(b, 0.5);
    m.lookAt(b);
    m.scale.set(0.03, 0.03, d);
    scene.add(m);
    fx.push({ m: m, t0: now, life: 110, kind: 'tracer', s0: 0.03, len: d });
  }
  function spark(p, now, size) {
    if (fx.length > 220) return;
    var m = new THREE.Mesh(gSpark, mSpark);
    m.position.copy(p);
    m.scale.setScalar(size || 1);
    scene.add(m);
    fx.push({ m: m, t0: now, life: 140, kind: 'spark', s0: size || 1 });
  }
  function puff(p, now) {
    if (fx.length > 160) return;
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, opacity: 0.7, depthWrite: false }));
    sp.position.copy(p);
    sp.scale.set(0.3, 0.3, 1);
    scene.add(sp);
    fx.push({ m: sp, t0: now, life: 420, kind: 'puff', y0: p.y });
  }

  /* ---- gülləçıxartma, deşiklər, qan, zədə rəqəmləri ---- */
  var gShell = new THREE.CylinderGeometry(0.011, 0.011, 0.045, 6);
  var mShell = new THREE.MeshPhongMaterial({ color: 0xd8a83c, specular: 0xffffff, shininess: 90 });
  var mShellRed = new THREE.MeshPhongMaterial({ color: 0xb0301c, specular: 0x555555, shininess: 30 });
  var gBlood = new THREE.SphereGeometry(0.035, 5, 4);
  var mBloodH = new THREE.MeshBasicMaterial({ color: 0xaa1010 });
  var mBloodZ = new THREE.MeshBasicMaterial({ color: 0x3a4a14 });
  var puffRed = softTex('rgba(150,12,12,.85)', 'rgba(150,12,12,0)');
  var puffGreen = softTex('rgba(70,95,20,.85)', 'rgba(70,95,20,0)');
  var holeTex = canvasTex(64, function (g, s) {
    var gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(10,10,10,.95)'); gr.addColorStop(0.28, 'rgba(18,18,18,.9)');
    gr.addColorStop(0.5, 'rgba(60,55,50,.45)'); gr.addColorStop(1, 'rgba(60,55,50,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
    var r = rng(5);
    for (var i = 0; i < 9; i++) { g.strokeStyle = 'rgba(25,25,25,.5)'; g.lineWidth = 1; g.beginPath(); g.moveTo(s / 2, s / 2); var a = r() * 6.3, l = 14 + r() * 16; g.lineTo(s / 2 + Math.cos(a) * l, s / 2 + Math.sin(a) * l); g.stroke(); }
  }, true);
  var gHole = new THREE.PlaneGeometry(0.14, 0.14);
  var mHole = new THREE.MeshBasicMaterial({ map: holeTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  var decals = [], DECAL_MAX = 60;
  function decalAt(end, from) {
    var m = new THREE.Mesh(gHole, mHole);
    if (end.y < 0.06) { m.rotation.x = -Math.PI / 2; m.position.set(end.x, 0.02, end.z); }
    else {
      var d = from.clone().sub(end).normalize();
      m.position.copy(end).addScaledVector(d, 0.025);
      m.lookAt(from);
      m.rotateZ(Math.random() * 6.28);
    }
    scene.add(m);
    decals.push(m);
    if (decals.length > DECAL_MAX) scene.remove(decals.shift());
  }
  function bloodAt(end, from, zomb) {
    var now = performance.now();
    var dir = end.clone().sub(from).normalize();
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: zomb ? puffGreen : puffRed, transparent: true, opacity: 0.8, depthWrite: false }));
    sp.position.copy(end); sp.scale.set(0.2, 0.2, 1); scene.add(sp);
    fx.push({ m: sp, t0: now, life: 380, kind: 'puff', y0: end.y });
    if (fx.length > 200) return;
    for (var i = 0; i < 5; i++) {
      var m = new THREE.Mesh(gBlood, zomb ? mBloodZ : mBloodH);
      m.position.copy(end); scene.add(m);
      fx.push({ m: m, t0: now, last: now, life: 600 + Math.random() * 300, kind: 'blood', s0: 1,
        vx: dir.x * (1 + Math.random() * 2) + (Math.random() - 0.5) * 2, vy: 0.8 + Math.random() * 1.6, vz: dir.z * (1 + Math.random() * 2) + (Math.random() - 0.5) * 2 });
    }
  }
  function ejectShell(wid, pos, yaw, own) {
    if (fx.length > 190) return;
    var m = new THREE.Mesh(gShell, wid === 'shotgun' ? mShellRed : mShell);
    var rx = Math.cos(yaw), rz = -Math.sin(yaw), fxx = -Math.sin(yaw), fzz = -Math.cos(yaw);
    m.position.set(pos.x + rx * 0.22 + fxx * 0.3, pos.y - 0.1, pos.z + rz * 0.22 + fzz * 0.3);
    m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    if (wid === 'shotgun') m.scale.set(1.5, 1.2, 1.5);
    else if (wid === 'sniper' || wid === 'awm') m.scale.set(1.3, 1.8, 1.3);
    scene.add(m);
    var now = performance.now();
    fx.push({ m: m, t0: now, last: now, life: 2600, kind: 'shell', s0: 1, own: own, bounces: 0,
      vx: rx * (1.6 + Math.random()) + fxx * 0.3, vy: 1.6 + Math.random() * 1.2, vz: rz * (1.6 + Math.random()) + fzz * 0.3,
      sx: (Math.random() - 0.5) * 20, sz: (Math.random() - 0.5) * 20 });
  }
  var floatCount = 0;
  function floatText(r, text, color) {
    if (floatCount > 10) return;
    var zs = [1, 0.94, 1.3, 1, 1.75][r.zt != null ? r.zt : 0];
    var cv = document.createElement('canvas'); cv.width = 128; cv.height = 48;
    var g = cv.getContext('2d');
    g.font = '700 32px Rajdhani, Segoe UI, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(text, 64, 26);
    g.fillStyle = color; g.fillText(text, 64, 26);
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, depthTest: false }));
    sp.position.set(r.group.position.x + (Math.random() - 0.5) * 0.4, r.group.position.y + 1.9 * zs + 0.2, r.group.position.z);
    sp.scale.set(0.8, 0.3, 1);
    scene.add(sp);
    floatCount++;
    fx.push({ m: sp, t0: performance.now(), life: 850, kind: 'text', y0: sp.position.y });
  }
  function hitRemoteAt(end) {
    var found = null;
    remotes.forEach(function (r) {
      if (found || !r.alive) return;
      var zs = [1, 0.94, 1.3, 1, 1.75][r.zt != null ? r.zt : 0];
      var p = r.group.position;
      if (Math.abs(end.x - p.x) < 0.7 * zs && Math.abs(end.z - p.z) < 0.7 * zs && end.y > p.y - 0.1 && end.y < p.y + 2.1 * zs) found = r;
    });
    return found;
  }
  function updateFx(now) {
    for (var i = fx.length - 1; i >= 0; i--) {
      var e = fx[i], p = (now - e.t0) / e.life;
      if (p >= 1) {
        scene.remove(e.m);
        if (e.kind === 'puff') e.m.material.dispose();
        if (e.kind === 'text') { e.m.material.map.dispose(); e.m.material.dispose(); floatCount--; }
        fx.splice(i, 1);
        continue;
      }
      if (e.kind === 'blood' || e.kind === 'shell') {
        var fdt = Math.min(0.05, (now - e.last) / 1000); e.last = now;
        e.vy -= 9.8 * fdt;
        e.m.position.x += e.vx * fdt; e.m.position.y += e.vy * fdt; e.m.position.z += e.vz * fdt;
        if (e.kind === 'shell') {
          e.m.rotation.x += e.sx * fdt; e.m.rotation.z += e.sz * fdt;
          if (e.m.position.y < 0.02 && e.vy < 0) {
            e.m.position.y = 0.02;
            if (e.bounces < 2) { e.vy *= -0.35; e.vx *= 0.6; e.vz *= 0.6; e.sx *= 0.4; e.sz *= 0.4; e.bounces++; if (e.own) tone(3300 - e.bounces * 600, 0.03, 0.03, 'triangle'); }
            else { e.vx = e.vy = e.vz = 0; e.sx = e.sz = 0; }
          }
          if (p > 0.8) e.m.scale.setScalar(Math.max(0.01, (1 - (p - 0.8) / 0.2)));
        } else {
          if (e.m.position.y < 0.02) { e.m.position.y = 0.02; e.vx = e.vz = e.vy = 0; }
          e.m.scale.setScalar(Math.max(0.05, 1 - p * 0.6));
        }
        continue;
      }
      if (e.kind === 'text') {
        e.m.position.y = e.y0 + p * 0.8;
        e.m.material.opacity = p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4;
        continue;
      }
      if (e.kind === 'tracer') e.m.scale.set(e.s0 * (1 - p), e.s0 * (1 - p), e.len);
      else if (e.kind === 'puff') {
        var sc = 0.3 + p * 1.1;
        e.m.scale.set(sc, sc, 1);
        e.m.material.opacity = 0.7 * (1 - p);
        e.m.position.y = e.y0 + p * 0.5;
      } else e.m.scale.setScalar(e.s0 * (1 - p));
    }
    flashLight.intensity = now < flashLightUntil ? 2.4 : 0;
  }

  /* ======================= HUD ======================= */
  var cache = {};
  function setText(id, v) {
    if (cache[id] === v) return;
    cache[id] = v;
    $(id).textContent = v;
  }
  function setHTML(id, v) {
    if (cache['h' + id] === v) return;
    cache['h' + id] = v;
    $(id).innerHTML = v;
  }
  var feedEl = $('feed');
  function addFeed(text, cls) {
    var d = document.createElement('div');
    d.textContent = text;
    if (cls) d.className = cls;
    feedEl.appendChild(d);
    while (feedEl.children.length > 7) feedEl.removeChild(feedEl.firstChild);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 7000);
  }
  var msgTimer = 0;
  function showMsg(main, small, ms) {
    var el = $('msg');
    el.textContent = main;
    if (small) { var s = document.createElement('small'); s.textContent = small; el.appendChild(s); }
    clearTimeout(msgTimer);
    if (ms) msgTimer = setTimeout(function () { el.textContent = ''; }, ms);
  }
  function clearMsg() { clearTimeout(msgTimer); $('msg').textContent = ''; }

  var slotsEl = $('slots');
  for (var si = 0; si < 3; si++) slotsEl.appendChild(document.createElement('span'));
  var slotKey = ['', '', ''];


  /* ======================= Zombi rejimi: mağaza, fənər, dostu qaldırma ======================= */
  function esc(s) { return String(s).replace(/[&<>"]/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]; }); }
  var wsumT = 0, revBar = 0, revBarUntil = 0, reviveHold = false, nearGrave = 0, lastRev = 0;
  var SHOP_UI = [
    { k: 'dmg', name: 'Güclü güllə', desc: 'Zombilərə +15% zədə', prices: [250, 400, 600] },
    { k: 'mag', name: 'Böyük məqazin', desc: 'Məqazin +40%', prices: [200, 350] },
    { k: 'reload', name: 'Sürətli doldurma', desc: 'Doldurma 25% sürətli', prices: [150, 250] },
    { k: 'regen', name: 'Regenerasiya', desc: '5 san zədəsiz qalsan +2 can/san', prices: [200] },
    { k: 'mystery', name: 'Sirli qutu', desc: 'Təsadüfi silah (slot doludursa əlindəkini əvəz edir)', price: 950 },
    { k: 'pap', name: 'Silah təkmilləşdirmə ★', desc: 'Əlindəki silah: zədə +60%, məqazin +30%', price: 2500 },
    { k: 'grenade', name: 'Qumbara', desc: '+2 qumbara', price: 60 },
    { k: 'medkit', name: 'Tibbi çanta', desc: 'Canı 100-ə qaldırır', price: 120 },
    { k: 'helmet2', name: 'Kask 2', desc: '2-ci səviyyə kask', price: 250 },
    { k: 'armor2', name: 'Bədənlik 2', desc: '2-ci səviyyə bədənlik', price: 300 },
    { k: 'helmet3', name: 'Kask 3', desc: '3-cü səviyyə kask', price: 500 },
    { k: 'armor3', name: 'Bədənlik 3', desc: '3-cü səviyyə bədənlik', price: 600 }
  ];
  function shopOpen() { return !$('shop').hidden; }
  function renderShop() {
    var el = $('shop-list'); if (!el) return;
    $('shop-pts').textContent = 'XAL: ' + me.pts;
    var h = '';
    for (var i = 0; i < SHOP_UI.length; i++) {
      var it = SHOP_UI[i], price, lvl = '', maxed = false;
      if (it.prices) { var lv = me.perks[it.k] | 0; maxed = lv >= it.prices.length; price = maxed ? 0 : it.prices[lv]; lvl = ' <em>' + lv + '/' + it.prices.length + '</em>'; }
      else price = it.price;
      var dis = maxed || me.pts < price;
      h += '<button type="button" class="shopi' + (dis ? ' dis' : '') + '" data-k="' + it.k + '"><b>' + it.name + lvl + '</b><span>' + it.desc + '</span><i>' + (maxed ? 'MAKS' : price + ' xal') + '</i></button>';
    }
    el.innerHTML = h;
  }
  function openShop() {
    if (!joined || mode !== 'zombie') return;
    renderShop();
    $('shop').hidden = false;
    try { document.exitPointerLock(); } catch (e) {}
    updatePause();
  }
  function closeShop() { $('shop').hidden = true; updatePause(); }
  function toggleShop() { if (shopOpen()) closeShop(); else openShop(); }
  $('shop-list').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('.shopi') : null;
    if (!b || b.classList.contains('dis')) return;
    audio(); send({ t: 'buy', k: b.getAttribute('data-k') }); clickSound();
  });
  $('shop-close').addEventListener('click', function () { closeShop(); lockPointer(); });

  // fənər
  var flashL = new THREE.SpotLight(0xfff0d0, 0, 34, 0.5, 0.55, 1.3);
  scene.add(flashL); scene.add(flashL.target);
  var flOn = true, _fd = new THREE.Vector3();
  function updateFlashlight() {
    var on = mode === 'zombie' && flOn && joined && me.alive;
    flashL.intensity = on ? 2.1 * (0.94 + Math.random() * 0.06) : 0;
    if (!on) return;
    camera.getWorldDirection(_fd);
    flashL.position.copy(camera.position);
    flashL.target.position.set(camera.position.x + _fd.x * 8, camera.position.y + _fd.y * 8, camera.position.z + _fd.z * 8);
  }
  function toggleFlash() { if (mode !== 'zombie') return; flOn = !flOn; clickSound(); }

  // məzarlar (yıxılmış dostlar)
  var graves = new Map();
  var gBeam = new THREE.CylinderGeometry(0.22, 0.22, 9, 10, 1, true), gStone = new THREE.BoxGeometry(0.5, 0.9, 0.16);
  var mBeam = new THREE.MeshBasicMaterial({ color: 0xff3a2a, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  var mStone = new THREE.MeshLambertMaterial({ color: 0x777b80 });
  function addGrave(m) {
    removeGrave(m.id);
    if (m.id === me.id) return;
    var g = new THREE.Group();
    var b = new THREE.Mesh(gBeam, mBeam); b.position.y = 4.5; g.add(b);
    var s = new THREE.Mesh(gStone, mStone); s.position.y = 0.45; g.add(s);
    g.position.set(m.x, 0, m.z);
    scene.add(g);
    graves.set(m.id, { g: g, x: m.x, z: m.z, name: m.name });
  }
  function removeGrave(id) { var e = graves.get(id); if (e) { scene.remove(e.g); graves.delete(id); } }
  function clearGraves() { graves.forEach(function (e) { scene.remove(e.g); }); graves.clear(); }
  function updateRevive(now) {
    var best = 0, bd = 2.6, bname = '';
    if (mode === 'zombie' && me.alive && !car.id) {
      graves.forEach(function (e, id) {
        var d = Math.hypot(e.x - me.x, e.z - me.z);
        if (d < bd) { bd = d; best = id; bname = e.name; }
      });
    }
    nearGrave = best;
    var pr = $('revprompt');
    pr.hidden = !best;
    if (best) {
      pr.textContent = (IS_TOUCH ? 'MİN düyməsini basılı saxla' : 'E düyməsini basılı saxla') + ': ' + bname + ' adlı dostu qaldır';
      if (reviveHold && locked() && now - lastRev > 200) { lastRev = now; send({ t: 'revive', id: best }); }
    }
    var rb = $('revbar');
    rb.hidden = !(best && now < revBarUntil);
    if (!rb.hidden) $('revfill').style.width = Math.round(revBar * 100) + '%';
  }
  function updateHUD() {
    setText('pts', mode === 'zombie' ? 'XAL ' + me.pts + '  ·  B: mağaza' : '');
    var w = W[ORDER[me.wi]];
    var armed = !!me.own[me.wi];
    var isLoot = !!(S.map && S.map.loot), nOwn = me.own.filter(Boolean).length;
    setText('wname', armed ? w.name + (me.pap && me.pap[w.id] ? ' ★' : '') + (isLoot ? '  ·  ' + nOwn + '/' + S.MAX_SLOTS + '  ·  Q: at' : '') : 'SİLAHSIZ');
    var ammo = me.ammo[me.wi];
    setHTML('ammo', !armed ? '<small>Evlərdən silah tap</small>' : me.reloading ? 'DOLDURULUR' : ammo + '<small> / ' + magOf(w.id) + '</small>');
    $('ammo').classList.toggle('low', armed && !me.reloading && ammo <= Math.ceil(magOf(w.id) * 0.25));
    for (var i = 0; i < 3; i++) {
      var sidx = me.slots[i], el = slotsEl.children[i];
      var txt = (i + 1) + ' ' + (sidx >= 0 ? W[ORDER[sidx]].name : '—');
      if (slotKey[i] !== txt) { slotKey[i] = txt; el.textContent = txt; }
      el.classList.toggle('on', armed && sidx === me.wi);
      el.classList.toggle('off', sidx < 0);
    }
    var hp = Math.max(0, Math.round(me.hp));
    setHTML('hpnum', hp + '<small>CAN</small>');
    var fill = $('hpfill');
    fill.style.width = hp + '%';
    fill.style.background = hp > 60 ? 'var(--green)' : hp > 30 ? 'var(--amber)' : 'var(--red)';
    var hm = Math.max(0, Math.round(me.helmet));
    setText('helmtxt', hm > 0 ? 'KASK ' + me.hl + ' · ' + hm : 'KASK YOXDUR');
    $('helmfill').style.width = (hm / (S.HELMETS[me.hl || 1].hp) * 100) + '%';
    $('helmbar').classList.toggle('gone', hm <= 0);
    var am = Math.max(0, Math.round(me.armor));
    setText('armtxt', am > 0 ? 'BƏDƏNLİK ' + me.al + ' · ' + am : 'BƏDƏNLİK YOXDUR');
    $('armfill').style.width = (am / (S.ARMORS[me.al || 1].hp) * 100) + '%';
    $('armbar').classList.toggle('gone', am <= 0);
    var inv = [];
    inv.push('Bomba ' + me.gr);
    inv.push('Tüstü ' + me.sm);
    if (me.gr + me.sm > 0 && !IS_TOUCH) inv.push('F: at');
    if (me.sc) inv.push('Durbin');
    if (me.su) inv.push('Susdurucu');
    setText('inv', inv.join(' · '));
    if (IS_TOUCH) $('ta').classList.toggle('active', me.ads);
    setText('stance', !me.alive ? '' : me.crouch ? 'ƏYİLİB' : me.sprint ? (auto.on ? 'QAÇIR (AVTO)' : 'QAÇIR') : '');
  }

  function updateScoreline() {
    if (mode === 'ctf') {
      var ct = meta.ct | 0, cm = Math.floor(ct / 60), cs = ('0' + (ct % 60)).slice(-2);
      setHTML('scoreline', '<span class="r">QIRMIZI ' + (meta.r | 0) + '</span> &nbsp;·&nbsp; <span class="b">' + (meta.b | 0) + ' MAVİ</span>');
      var carrying = ctfCarrying();
      setText('subline', carrying ? '⚑ BAYRAĞI DAŞIYIRSAN! Öz bazana qaç (öz bayrağın yerində olmalıdır)' : 'Düşmən bayrağını götür və bazana apar · hədəf 3 · ' + cm + ':' + cs);
      return;
    }
    if (mode === 'tdm') {
      setHTML('scoreline', '<span class="r">QIRMIZI ' + (meta.r | 0) + '</span> &nbsp;·&nbsp; <span class="b">' + (meta.b | 0) + ' MAVİ</span>');
      setText('subline', 'Komandan: ' + (TEAM_NAMES[myTeam] || '') + ' · hədəf 30');
    } else if (mode === 'br') {
      var bm = meta.br;
      if (!bm) { setText('scoreline', 'BATTLE ROYALE'); setText('subline', ''); }
      else if (bm[0] === 0) { setText('scoreline', 'MATÇ ' + bm[1] + ' s-ə BAŞLAYIR'); setText('subline', 'Silah axtar · sağ qalan: ' + bm[8] + ' · bu müddətdə zərər yoxdur'); }
      else {
        var out = joined && me.alive && Math.hypot(me.x - bm[2], me.z - bm[3]) > bm[4];
        setText('scoreline', 'SAĞ QALAN: ' + bm[8] + ' · ZONA ' + bm[9]);
        setText('subline', out ? '⚠ ZONADAN KƏNARDASAN! İçəri qaç' : bm[0] === 1 ? 'Zona ' + bm[1] + ' s-dən sonra daralır' : 'Zona daralır… ' + bm[1] + ' s');
      }
    } else if (mode === 'zombie') {
      setText('scoreline', 'MƏRHƏLƏ ' + (meta.wv | 0) + ' / 10');
      setText('subline', meta.bots > 0 ? 'Qalan zombilər: ' + meta.bots : meta.wv >= 10 ? 'Son zombi!' : 'Növbəti mərhələ hazırlaşır, silah axtar');
    } else if (mode === 'coop') {
      setText('scoreline', 'DALĞA ' + meta.wv);
      setText('subline', meta.bots > 0 ? 'Qalan botlar: ' + meta.bots : 'Növbəti dalğa gəlir');
    } else {
      var best = null;
      roster.forEach(function (r) { if (!best || r.k > best.k) best = r; });
      setText('scoreline', best ? best.name + '  ' + best.k : '');
      var mine = roster.get(me.id);
      setText('subline', 'Sənin öldürmələrin: ' + (mine ? mine.k : 0) + ' · hədəf 20');
    }
  }

  function updateInfo() {
    setText('rcode', 'OTAQ ' + roomCode);
    setText('rmode', (MODE_NAMES[mode] || '') + ' · ' + (S.map ? S.map.name : '') + ' · dəvət üçün klik');
    setText('rcount', roster.size + ' oyunçu');
  }

  function renderBoard() {
    var rows = $('rows');
    while (rows.firstChild) rows.removeChild(rows.firstChild);
    var list = [];
    roster.forEach(function (r) { list.push(r); });
    list.sort(function (a, b) { return b.k - a.k || a.d - b.d; });
    $('boardtitle').textContent = (MODE_NAMES[mode] || '') + ' · otaq ' + roomCode;
    list.forEach(function (r) {
      var tr = document.createElement('tr');
      if (r.id === me.id) tr.className = 'me';
      var td = document.createElement('td');
      var dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = '#' + entityColor(r.id, false).getHexString();
      td.appendChild(dot);
      td.appendChild(document.createTextNode(r.name));
      var tt = document.createElement('td');
      tt.textContent = (mode === 'tdm' || mode === 'ctf') ? (TEAM_NAMES[r.team] || '') : '';
      var tk = document.createElement('td'); tk.textContent = r.k;
      var tdd = document.createElement('td'); tdd.textContent = r.d;
      tr.appendChild(td); tr.appendChild(tt); tr.appendChild(tk); tr.appendChild(tdd);
      rows.appendChild(tr);
    });
  }
  function updateBoardVisibility() {
    var show = boardHeld || ended;
    $('board').hidden = !show;
    if (show) renderBoard();
  }

  var vigTimer = 0, hitTimer = 0;
  function flashVig() {
    var v = $('vig');
    v.classList.add('on');
    clearTimeout(vigTimer);
    vigTimer = setTimeout(function () { v.classList.remove('on'); }, 120);
  }
  function showDir(ax, az) {
    var dx = ax - me.x, dz = az - me.z;
    var fx_ = -Math.sin(me.yaw), fz_ = -Math.cos(me.yaw);
    var rx = Math.cos(me.yaw), rz = -Math.sin(me.yaw);
    var ang = Math.atan2(rx * dx + rz * dz, fx_ * dx + fz_ * dz);
    var d = $('dir');
    d.style.transform = 'rotate(' + ang + 'rad)';
    d.classList.add('on');
    clearTimeout(d._t);
    d._t = setTimeout(function () { d.classList.remove('on'); }, 150);
  }
  function hitMarker(head, kill, helm) {
    var h = $('hitm');
    h.className = 'on' + (kill ? ' kill' : helm ? ' helm' : head ? ' head' : '');
    clearTimeout(hitTimer);
    hitTimer = setTimeout(function () { h.className = ''; }, 140);
  }


  /* ======================= Loot (yerdəki əşyalar) ======================= */
  var LOOT_COL = {
    pistol: 0xc9ced4, deagle: 0xe8d27a, uzi: 0xd0a060, rifle: 0x8fb35a, akm: 0xc58b4a, dmr: 0x66b8d8, lmg: 0xd96a5a,
    shotgun: 0xe0a255, sniper: 0x4fc3bd, awm: 0xc07cf0, helmet1: 0xa4c85a, helmet2: 0x4f9fe8, helmet3: 0xe8a23a,
    armor1: 0xa4c85a, armor2: 0x4f9fe8, armor3: 0xe8a23a, medkit: 0xff5a5a, bandage: 0xffd0d0, grenade: 0x7fbf5a,
    smoke: 0xcfd6dc, scope: 0x5ad0ff, supp: 0xb0b0ff
  };
  var LOOT_LABEL = { medkit: 'Tibbi çanta', bandage: 'Bandaj', grenade: 'Qumbara', smoke: 'Tüstü qumbarası', scope: 'Durbin', supp: 'Susdurucu' };
  function lootName(ty) {
    if (W[ty]) return W[ty].name;
    var m = /^(helmet|armor)([123])$/.exec(ty);
    if (m) return (m[1] === 'helmet' ? 'Kask' : 'Bədənlik') + ' ' + m[2] + '-ci səviyyə';
    return LOOT_LABEL[ty] || ty;
  }
  var lootGroup = new THREE.Group();
  scene.add(lootGroup);
  var lootItems = new Map();
  var LG = {
    disc: new THREE.CircleGeometry(0.6, 20),
    beam: new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6, 1, true),
    body: new THREE.BoxGeometry(0.1, 0.16, 0.7),
    barrel: new THREE.BoxGeometry(0.04, 0.04, 0.5),
    grip: new THREE.BoxGeometry(0.08, 0.2, 0.1),
    vest: new THREE.BoxGeometry(0.5, 0.56, 0.2),
    strap: new THREE.BoxGeometry(0.1, 0.58, 0.22),
    kit: new THREE.BoxGeometry(0.46, 0.3, 0.3),
    crossA: new THREE.BoxGeometry(0.28, 0.07, 0.31),
    crossB: new THREE.BoxGeometry(0.07, 0.28, 0.31),
    ball: new THREE.SphereGeometry(0.13, 10, 8),
    can: new THREE.CylinderGeometry(0.1, 0.1, 0.34, 10),
    tube: new THREE.CylinderGeometry(0.05, 0.05, 0.5, 8),
    lens: new THREE.CylinderGeometry(0.075, 0.075, 0.3, 10),
    roll: new THREE.CylinderGeometry(0.1, 0.1, 0.18, 10)
  };
  var LM = {};
  function lootMat(c) {
    if (!LM[c]) LM[c] = new THREE.MeshLambertMaterial({ color: c, emissive: c, emissiveIntensity: 0.4 });
    return LM[c];
  }
  var lootDark = new THREE.MeshLambertMaterial({ color: 0x2a2d31, emissive: 0x15171a });
  var lootGlow = {};
  function glowMat(c, o) {
    var k = c + '_' + o;
    if (!lootGlow[k]) lootGlow[k] = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    return lootGlow[k];
  }
  function makeLoot(ty, x, z) {
    var col = LOOT_COL[ty] || 0xffffff;
    var g = new THREE.Group();
    var item = new THREE.Group();
    var wi = ORDER.indexOf(ty);
    function part(geo, mat, px, py, pz) { var m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); item.add(m); return m; }
    var lv = 0, base = ty;
    var mm = /^(helmet|armor)([123])$/.exec(ty);
    if (mm) { base = mm[1]; lv = +mm[2]; }
    if (wi >= 0) {
      var len = W[ty].len;
      var body = part(LG.body, lootMat(col), 0, 0, 0); body.scale.z = len;
      part(LG.barrel, lootDark, 0, 0.02, -0.45 * len).scale.z = len;
      part(LG.grip, lootDark, 0, -0.14, 0.18 * len);
    } else if (base === 'helmet') {
      var hm = part(AV.helmet, lootMat(col), 0, -0.05, 0); hm.scale.set(1.9, 1.9, 1.9);
      for (var k = 0; k < lv; k++) part(LG.crossA, lootDark, 0, 0.18 + k * 0.04, 0).scale.set(0.35, 0.3, 0.8);
    } else if (base === 'armor') {
      part(LG.vest, lootMat(col), 0, 0, 0);
      part(LG.strap, lootDark, -0.17, 0, 0); part(LG.strap, lootDark, 0.17, 0, 0);
      for (var k2 = 0; k2 < lv; k2++) part(LG.crossA, lootDark, 0, 0.32 + k2 * 0.06, 0).scale.set(0.5, 0.4, 0.7);
    } else if (ty === 'medkit') {
      part(LG.kit, lootMat(0xf4f4f4), 0, 0, 0);
      part(LG.crossA, lootMat(0xff3b3b), 0, 0, 0); part(LG.crossB, lootMat(0xff3b3b), 0, 0, 0);
    } else if (ty === 'bandage') {
      part(LG.roll, lootMat(0xf4f4f4), 0, 0, 0).rotation.x = Math.PI / 2;
      part(LG.roll, lootMat(0xff3b3b), 0, 0, 0).scale.set(1.02, 0.35, 1.02);
    } else if (ty === 'grenade') {
      part(LG.ball, lootMat(0x4b5a36), 0, 0, 0);
      part(LG.grip, lootDark, 0, 0.14, 0).scale.set(0.5, 0.35, 0.8);
    } else if (ty === 'smoke') {
      part(LG.can, lootMat(0xb9c0c6), 0, 0, 0);
      part(LG.grip, lootDark, 0, 0.2, 0).scale.set(0.5, 0.3, 0.8);
    } else if (ty === 'scope') {
      part(LG.lens, lootDark, 0, 0, 0).rotation.x = Math.PI / 2;
      part(LG.lens, lootMat(0x5ad0ff), 0, 0, -0.16).scale.set(0.8, 0.05, 0.8);
    } else if (ty === 'supp') {
      part(LG.tube, lootDark, 0, 0, 0).rotation.x = Math.PI / 2;
      part(LG.tube, lootMat(0x8080c0), 0, 0, 0.1).scale.set(1.2, 0.15, 1.2);
    }
    item.scale.set(1.3, 1.3, 1.3);
    g.add(item);
    var disc = new THREE.Mesh(LG.disc, glowMat(col, 0.35));
    disc.rotation.x = -Math.PI / 2; disc.position.y = 0.06;
    g.add(disc);
    var beam = new THREE.Mesh(LG.beam, glowMat(col, 0.18));
    beam.position.y = 1.2;
    g.add(beam);
    g.position.set(x, 0, z);
    lootGroup.add(g);
    return { g: g, item: item, ty: ty, ph: Math.random() * 6 };
  }
  var lootData = new Map(), LOOT_VIS = 85, lootStreamT = 0;
  function lootNear(x, z, r) {
    var cx = joined ? me.x : 0, cz = joined ? me.z : 0;
    return (x - cx) * (x - cx) + (z - cz) * (z - cz) < r * r;
  }
  function removeLootMesh(id) {
    var it = lootItems.get(id);
    if (it) { lootGroup.remove(it.g); lootItems.delete(id); }
  }
  function addLoot(id, ty, x, z) {
    lootData.set(id, { ty: ty, x: x, z: z });
    removeLootMesh(id);
    if (lootNear(x, z, LOOT_VIS)) lootItems.set(id, makeLoot(ty, x, z));
  }
  function removeLoot(id) { lootData.delete(id); removeLootMesh(id); }
  function clearLoot() { lootItems.forEach(function (it) { lootGroup.remove(it.g); }); lootItems.clear(); lootData.clear(); }
  function streamLoot(now) {
    if (now - lootStreamT < 350) return;
    lootStreamT = now;
    lootData.forEach(function (d, id) {
      var vis = lootItems.has(id), near = lootNear(d.x, d.z, vis ? LOOT_VIS + 15 : LOOT_VIS);
      if (near && !vis) lootItems.set(id, makeLoot(d.ty, d.x, d.z));
      else if (!near && vis) removeLootMesh(id);
    });
  }
  function updateLoot(now, dt) {
    streamLoot(now);
    var t = now / 1000;
    lootItems.forEach(function (it) {
      it.item.rotation.y += dt * 1.6;
      it.item.position.y = 0.95 + Math.sin(t * 2.2 + it.ph) * 0.08;
    });
  }


  /* ======================= Qumbaralar, partlayış, tüstü ======================= */
  var nadeMeshes = new Map();
  var gNade = new THREE.SphereGeometry(0.1, 8, 6);
  var mFrag = new THREE.MeshLambertMaterial({ color: 0x4b5a36 });
  var mSmokeG = new THREE.MeshLambertMaterial({ color: 0xb9c0c6 });
  function syncNades(list) {
    var seen = {};
    for (var i = 0; i < list.length; i++) {
      var n = list[i], id = n[0];
      seen[id] = true;
      var o = nadeMeshes.get(id);
      if (!o) {
        var m = new THREE.Mesh(gNade, n[1] === 0 ? mFrag : mSmokeG);
        m.position.set(n[2], n[3], n[4]);
        m.castShadow = true;
        scene.add(m);
        o = { m: m, x: n[2], y: n[3], z: n[4] };
        nadeMeshes.set(id, o);
      }
      o.x = n[2]; o.y = n[3]; o.z = n[4];
    }
    nadeMeshes.forEach(function (o, id) {
      if (!seen[id]) { scene.remove(o.m); nadeMeshes.delete(id); }
    });
  }
  function updateNadeMeshes() {
    nadeMeshes.forEach(function (o) {
      o.m.position.x += (o.x - o.m.position.x) * 0.45;
      o.m.position.y += (o.y - o.m.position.y) * 0.45;
      o.m.position.z += (o.z - o.m.position.z) * 0.45;
    });
  }

  var booms = [], smokes = [], clouds = [];
  var cloudMat = new THREE.MeshBasicMaterial({ color: 0x66ff33, transparent: true, opacity: 0.22, depthWrite: false, fog: false });
  var cloudGeo = new THREE.SphereGeometry(1, 14, 10);
  function addCloud(x, z, r, ms) {
    var m = new THREE.Mesh(cloudGeo, cloudMat.clone());
    m.position.set(x, r * 0.35, z); m.scale.set(r, r * 0.7, r);
    scene.add(m);
    clouds.push({ m: m, r: r, t0: performance.now(), ms: ms, x: x, z: z });
  }
  function clearClouds() { clouds.forEach(function (c) { scene.remove(c.m); }); clouds.length = 0; }
  function updateClouds(now) {
    for (var i = clouds.length - 1; i >= 0; i--) {
      var c = clouds[i], p = (now - c.t0) / c.ms;
      if (p >= 1) { scene.remove(c.m); clouds.splice(i, 1); continue; }
      c.m.material.opacity = (0.12 + 0.1 * Math.sin(now * 0.006)) * (p > 0.8 ? (1 - p) / 0.2 : 1);
      var s = 1 + 0.05 * Math.sin(now * 0.004);
      c.m.scale.set(c.r * s, c.r * 0.7, c.r * s);
      if (joined && me.alive && Math.hypot(me.x - c.x, me.z - c.z) < c.r && now - (c.coughAt || 0) > 1000) { c.coughAt = now; tone(120, 0.12, 0.12, 'sawtooth'); }
    }
  }
  var gBoom = new THREE.SphereGeometry(1, 14, 10);
  var smokeTex = softTex('rgba(205,210,214,1)', 'rgba(205,210,214,0)');
  function throwNade(kind) {
    if (!joined || !me.alive || car.id || !locked() || chatting()) return;
    if (kind === 'frag' ? me.gr <= 0 : me.sm <= 0) return;
    var now = performance.now();
    if (now - me.lastThrow < 900) return;
    me.lastThrow = now;
    var cp = Math.cos(me.pitch);
    send({ t: 'throw', k: kind, dx: -Math.sin(me.yaw) * cp, dy: Math.sin(me.pitch), dz: -Math.cos(me.yaw) * cp });
    tone(260, 0.14, 0.15, 'sine');
  }
  // F / FIRLAT düyməsi: əlimizdə olan atılan əşyalardan (bomba, tüstü) təsadüfi birini atır
  function throwRandom() {
    if (!joined || !me.alive || car.id) return;
    var kinds = [];
    if (me.gr > 0) kinds.push('frag');
    if (me.sm > 0) kinds.push('smoke');
    if (!kinds.length) { tone(140, 0.12, 0.15, 'square'); addFeed('Atmaq üçün bomba və ya tüstü yoxdur'); return; }
    throwNade(kinds[(Math.random() * kinds.length) | 0]);
  }
  function addBoom(p, now) {
    var mat = new THREE.MeshBasicMaterial({ color: 0xffa640, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
    var m = new THREE.Mesh(gBoom, mat);
    m.position.set(p[0], p[1] + 0.4, p[2]);
    scene.add(m);
    booms.push({ m: m, mat: mat, t0: now });
    flashLight.position.set(p[0], p[1] + 1.2, p[2]);
    flashLightUntil = now + 160;
    for (var i = 0; i < 5; i++) puff(new THREE.Vector3(p[0] + (Math.random() - 0.5) * 3, p[1] + 0.3 + Math.random() * 1.5, p[2] + (Math.random() - 0.5) * 3), now);
    var d = Math.hypot(p[0] - me.x, p[2] - me.z);
    shotSound('boom', clamp(1 - d / 110, 0, 1) * 0.9);
    if (d < 14 && me.alive) me.shake = Math.max(me.shake, 0.5 * (1 - d / 14));
  }
  function addSmoke(p, ms, now) {
    var mat = new THREE.SpriteMaterial({ map: smokeTex, transparent: true, opacity: 0.93, depthWrite: false });
    var sprites = [];
    for (var i = 0; i < 16; i++) {
      var sp = new THREE.Sprite(mat);
      sp.position.set(p[0] + (Math.random() - 0.5) * 3.6, p[1] + 0.6 + Math.random() * 2.6, p[2] + (Math.random() - 0.5) * 3.6);
      sp.scale.set(0.5, 0.5, 1);
      scene.add(sp);
      sprites.push({ sp: sp, size: 4 + Math.random() * 3 });
    }
    smokes.push({ mat: mat, sprites: sprites, t0: now, ms: ms });
    shotSound('pistol', 0.12);
  }
  function updateEffects2(now) {
    updateClouds(now);
    updatePingMarks(now);
    guard('flags', function () { updateFlags(now); });
    for (var i = booms.length - 1; i >= 0; i--) {
      var b = booms[i], p = (now - b.t0) / 450;
      if (p >= 1) { scene.remove(b.m); b.mat.dispose(); booms.splice(i, 1); continue; }
      var sc = 1 + p * 6.5;
      b.m.scale.set(sc, sc, sc);
      b.mat.opacity = 0.9 * (1 - p);
    }
    for (var j = smokes.length - 1; j >= 0; j--) {
      var sm = smokes[j], age = now - sm.t0;
      if (age >= sm.ms) {
        sm.sprites.forEach(function (o) { scene.remove(o.sp); });
        sm.mat.dispose(); smokes.splice(j, 1); continue;
      }
      var grow = Math.min(1, age / 1800);
      sm.sprites.forEach(function (o) { var k = o.size * (0.2 + 0.8 * grow); o.sp.scale.set(k, k, 1); });
      sm.mat.opacity = 0.93 * Math.min(1, (sm.ms - age) / 3500);
    }
  }


  /* ======================= Maşın ======================= */
  var cars = new Map();
  var car = { id: 0, x: 0, z: 0, yaw: 0, sp: 0, camYaw: 0, hit: 0 };
  var nearCarId = 0, engine = null;
  var carMats = {
    body: REAL ? pbr(0xb3281d, 0.55, 0.32, { envMapIntensity: 1.3 }) : new THREE.MeshLambertMaterial({ color: 0xc0392b }),
    glass: new THREE.MeshLambertMaterial({ color: 0x24384c }),
    dark: new THREE.MeshLambertMaterial({ color: 0x1b1d20 }),
    head: new THREE.MeshBasicMaterial({ color: 0xfff1b0 }),
    tail: new THREE.MeshBasicMaterial({ color: 0xff3030 })
  };
  var carGeo = {
    body: new THREE.BoxGeometry(1.9, 0.55, 4.2), cabin: new THREE.BoxGeometry(1.6, 0.55, 2.1),
    bump: new THREE.BoxGeometry(1.95, 0.25, 0.2), wheel: new THREE.CylinderGeometry(0.38, 0.38, 0.3, 14),
    lamp: new THREE.BoxGeometry(0.4, 0.15, 0.06)
  };
  var carR = null;
  function taperCabin(ge) { // üst hissə daralır: yamaclı şüşələr
    var p = ge.attributes.position, hh = 0.62;
    for (var i = 0; i < p.count; i++) { var t = (p.getY(i) / hh) + 0.5; p.setX(i, p.getX(i) * (1 - 0.14 * t)); p.setZ(i, p.getZ(i) * (1 - 0.2 * t)); }
    ge.computeVertexNormals();
    return ge;
  }
  function makeCarMesh() {
    var g = new THREE.Group();
    function add(geo, mat, x, y, z, rz) {
      var m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      if (rz) m.rotation.z = rz;
      m.castShadow = true;
      g.add(m);
      return m;
    }
    if (REAL) {
      if (!carR) carR = {
        body: roundedGeo(1.9, 0.62, 4.3, 0.2), cabin: taperCabin(roundedGeo(1.62, 0.62, 2.3, 0.2)), roof: roundedGeo(1.3, 0.07, 1.6, 0.03), hood: roundedGeo(1.78, 0.12, 1.1, 0.05),
        bump: roundedGeo(1.96, 0.28, 0.24, 0.1), tire: new THREE.CylinderGeometry(0.38, 0.38, 0.3, 18), rim: new THREE.CylinderGeometry(0.22, 0.22, 0.32, 10),
        lamp: roundedGeo(0.42, 0.16, 0.08, 0.04), grill: roundedGeo(0.9, 0.16, 0.06, 0.02), mirror: roundedGeo(0.14, 0.1, 0.1, 0.03),
        mats: { tire: pbr(0x151515, 0, 0.85), rim: pbr(0xb8bcc2, 1, 0.25), glass: pbr(0x1a2733, 0.3, 0.06, { envMapIntensity: 1.7 }), trim: pbr(0x15171a, 0.4, 0.5) }
      };
      var K = carR;
      add(K.body, carMats.body, 0, 0.66, 0);
      add(K.cabin, K.mats.glass, 0, 1.23, 0.35);
      add(K.roof, carMats.body, 0, 1.56, 0.35);
      add(K.hood, carMats.body, 0, 0.99, -1.55);
      add(K.bump, K.mats.trim, 0, 0.42, -2.12); add(K.bump, K.mats.trim, 0, 0.42, 2.12);
      add(K.grill, K.mats.trim, 0, 0.7, -2.17);
      [[-1, -1.35], [1, -1.35], [-1, 1.35], [1, 1.35]].forEach(function (w) {
        add(K.tire, K.mats.tire, w[0] * 0.98, 0.38, w[1], Math.PI / 2);
        add(K.rim, K.mats.rim, w[0] * 1.0, 0.38, w[1], Math.PI / 2);
      });
      add(K.mirror, carMats.body, -1.0, 1.1, -0.45); add(K.mirror, carMats.body, 1.0, 1.1, -0.45);
      add(K.lamp, carMats.head, -0.62, 0.8, -2.15); add(K.lamp, carMats.head, 0.62, 0.8, -2.15);
      add(K.lamp, carMats.tail, -0.62, 0.8, 2.15); add(K.lamp, carMats.tail, 0.62, 0.8, 2.15);
      return g;
    }
    add(carGeo.body, carMats.body, 0, 0.65, 0);
    add(carGeo.cabin, carMats.glass, 0, 1.2, 0.35);
    add(carGeo.bump, carMats.dark, 0, 0.45, -2.1);
    add(carGeo.bump, carMats.dark, 0, 0.45, 2.1);
    [[-1, -1.35], [1, -1.35], [-1, 1.35], [1, 1.35]].forEach(function (w) { add(carGeo.wheel, carMats.dark, w[0] * 0.98, 0.38, w[1], Math.PI / 2); });
    add(carGeo.lamp, carMats.head, -0.6, 0.72, -2.12); add(carGeo.lamp, carMats.head, 0.6, 0.72, -2.12);
    add(carGeo.lamp, carMats.tail, -0.6, 0.72, 2.12); add(carGeo.lamp, carMats.tail, 0.6, 0.72, 2.12);
    return g;
  }
  function clearCars() { cars.forEach(function (o) { scene.remove(o.m); }); cars.clear(); car.id = 0; }
  function syncCars(list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i], o = cars.get(c[0]);
      if (!o) {
        o = { m: makeCarMesh(), x: c[1], z: c[2], yaw: c[3], tx: c[1], tz: c[2], tyaw: c[3], sp: 0, driver: 0 };
        o.m.position.set(o.x, 0, o.z); o.m.rotation.y = o.yaw;
        scene.add(o.m);
        cars.set(c[0], o);
      }
      o.tx = c[1]; o.tz = c[2]; o.tyaw = c[3]; o.sp = c[4]; o.driver = c[5];
    }
  }
  function updateCars(dt) {
    cars.forEach(function (o, id) {
      if (id === car.id) { o.x = car.x; o.z = car.z; o.yaw = car.yaw; }
      else {
        var k = Math.min(1, dt * 9);
        o.x += (o.tx - o.x) * k; o.z += (o.tz - o.z) * k;
        o.yaw += angDiff(o.yaw, o.tyaw) * k;
      }
      o.m.position.set(o.x, 0, o.z);
      o.m.rotation.y = o.yaw;
    });
    // yaxındakı boş maşın
    nearCarId = 0;
    if (joined && me.alive && !car.id) {
      var best = 4.2 * 4.2;
      cars.forEach(function (o, id) {
        if (o.driver) return;
        var d = (o.x - me.x) * (o.x - me.x) + (o.z - me.z) * (o.z - me.z);
        if (d < best) { best = d; nearCarId = id; }
      });
    }
    var showTip = !!(nearCarId || car.id);
    document.body.classList.toggle('cartip', showTip && joined && me.alive);
    setText('hint', !joined || !me.alive ? '' : car.id ? (IS_TOUCH ? '' : 'E: maşından düş') : nearCarId ? (IS_TOUCH ? '' : 'E: maşına min') : '');
    setText('te', car.id ? 'DÜŞ' : 'MİN');
    setText('spd', car.id ? Math.round(Math.abs(car.sp) * 3.6) + ' km/s' : '');
  }
  function interact() {
    if (!joined || !me.alive || !locked() || chatting()) return;
    if (car.id) send({ t: 'exit' });
    else if (nearCarId) send({ t: 'enter', car: nearCarId });
  }
  function driveCar(dt) {
    var active = joined && me.alive && locked() && !chatting();
    var thr = 0, steer = 0, brake = false;
    if (active) {
      if (keys.KeyW) thr++; if (keys.KeyS) thr--; if (keys.KeyD) steer++; if (keys.KeyA) steer--;
      if (keys.Space) brake = true;
      if (IS_TOUCH && Math.hypot(tc.move.x, tc.move.y) > 0.15) { steer += tc.move.x; thr -= tc.move.y; }
    }
    thr = clamp(thr, -1, 1); steer = clamp(steer, -1, 1);
    var sp = car.sp;
    if (thr > 0) sp += thr * 14 * Math.max(0.12, 1 - sp / 34) * dt;
    else if (thr < 0) { if (sp > 0.5) sp -= 28 * dt; else sp = Math.max(-9, sp - 8 * dt); }
    else sp -= Math.sign(sp) * Math.min(Math.abs(sp), 5 * dt);
    if (brake) sp *= Math.max(0, 1 - 3 * dt);
    var turn = steer * 1.9 * clamp(Math.abs(sp) / 6, 0, 1) / (1 + Math.abs(sp) / 22);
    car.yaw -= turn * (sp >= 0 ? 1 : -1) * dt;
    var fx = -Math.sin(car.yaw), fz = -Math.cos(car.yaw);
    car.x += fx * sp * dt; car.z += fz * sp * dt;
    // toqquşma: ön və arxa iki dairə
    var p1 = { x: car.x + fx * 1.2, y: 0, z: car.z + fz * 1.2 }, p2 = { x: car.x - fx * 1.2, y: 0, z: car.z - fz * 1.2 };
    var a1 = p1.x, b1 = p1.z, a2 = p2.x, b2 = p2.z;
    S.resolve(p1, undefined, 1.0); S.resolve(p2, undefined, 1.0);
    var sx = ((p1.x - a1) + (p2.x - a2)) / 2, sz = ((p1.z - b1) + (p2.z - b2)) / 2;
    if (Math.hypot(sx, sz) > 0.01) {
      car.x += sx; car.z += sz;
      if (Math.abs(sp) > 4) { me.shake = Math.max(me.shake, 0.25); tone(90, 0.15, 0.25, 'square'); }
      sp *= 0.6;
    }
    car.sp = sp;
    me.x = car.x; me.z = car.z; me.y = 0; me.vx = me.vz = 0;
    me.sprint = false;
  }
  function chaseCam(dt) {
    car.camYaw += angDiff(car.camYaw, car.yaw) * Math.min(1, dt * 4);
    var fx = -Math.sin(car.camYaw), fz = -Math.cos(car.camYaw);
    camera.position.set(car.x - fx * 7.2, 3.4, car.z - fz * 7.2);
    camera.lookAt(car.x + fx * 3, 1.3, car.z + fz * 3);
  }
  function engineUpdate() {
    var on = !!car.id && me.alive;
    if (!on && !engine) return;
    var a = audio();
    if (!a) return;
    if (on && !engine) {
      var o = a.createOscillator(), g = a.createGain();
      o.type = 'sawtooth'; o.frequency.value = 50; g.gain.value = 0;
      o.connect(g); g.connect(dest(a)); o.start();
      engine = { o: o, g: g };
    }
    if (engine) {
      engine.g.gain.value = on && settings.sound && settings.steps ? 0.035 + Math.min(1, Math.abs(car.sp) / 34) * 0.04 : 0;
      engine.o.frequency.value = 45 + Math.abs(car.sp) * 5.5;
    }
  }

  /* ======================= Şəbəkə ======================= */
  function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }

  var handlers = {
    welcome: function (m) {
      if (m.ver !== S.VERSION) showMsg('FAYL UYĞUNSUZLUĞU', 'Server və oyun faylları fərqli versiyadır. GitHub-da bütün 5 faylı yeniləyin, Render deploy bitəndən sonra Ctrl+F5 basın.', 60000);
      if (m.map && m.map !== curMapId) buildWorld(m.map);
      clearLoot();
      clearCars();
      (m.loot || []).forEach(function (l) { addLoot(l[0], l[1], l[2], l[3]); });
      joined = true;
      me.id = m.id; mode = m.mode; myTeam = m.team; roomCode = m.room; if (m.tok) sessTok = m.tok;
      if (!ST.t0) stReset(); retryN = 0; clearTimeout(retryT); $('dc').hidden = true; if (m.re) toast && toast('Yenidən qoşuldun');
      $('lobby').hidden = true;
      $('hud').hidden = false;
      document.body.classList.add('ingame');
      if (IS_TOUCH) { $('tc').hidden = false; applyLayout(); }
      document.body.classList.remove('ads', 'scoped');
      updateInfo();
      if (m.pick) openLoadout();
      updatePause();
      $('invlink').textContent = location.origin + '/?room=' + roomCode;
      try { history.replaceState(null, '', '?room=' + roomCode); } catch (e) {}
    },
    error: function (m) {
      if (m.gone) { giveUp = true; showDc('Sessiya bitdi', 'Otaqdan çıxarıldın. Menyuya qayıt.'); return; }
      $('err').textContent = m.text || 'Xəta';
      $('go').disabled = false;
      try { document.exitPointerLock(); } catch (e) {}
    },
    spawn: function (m) {
      me.x = m.x; me.y = m.y; me.z = m.z; me.yaw = m.yaw; me.pitch = 0;
      me.vx = me.vz = me.vy = 0; me.onGround = true;
      me.seq = m.seq; me.hp = m.hp || 100; me.alive = true;
      applyInv(m);
      closeLoadout();
      me.crouch = false; me.eye = S.EYE;
      tc.crouch = false; tc.sprint = false;
      auto.on = false; auto.fwdT = 0; auto.blockT = 0;
      if (IS_TOUCH) { $('tcr').classList.remove('active'); $('ts').classList.remove('active'); }
      refill();
      me.wi = me.own[RIFLE] ? RIFLE : Math.max(0, me.own.indexOf(true));
      me.switchEnd = 0;
      clearMsg();
      if (!ended) $('board').hidden = !boardHeld;
    },
    roster: function (m) {
      roster.clear();
      m.list.forEach(function (r) { roster.set(r.id, r); });
      remotes.forEach(refreshLook);
      updateInfo();
      updateScoreline();
      if (!$('board').hidden) renderBoard();
    },
    snap: function (m) {
      var now = performance.now();
      meta = m.m;
      if (meta.fl) flagState = meta.fl;
      updateZone();
      var seen = {}, bossSeen = false;
      for (var i = 0; i < m.p.length; i++) {
        var e = m.p[i], id = e[0];
        if (id === me.id) {
          if (e[8] & 1) { me.hp = e[6]; if (e[9] != null) me.helmet = e[9]; if (e[10] != null) me.armor = e[10]; }
          continue;
        }
        var bot = !!(e[8] & 2), alive = !!(e[8] & 1);
        seen[id] = true;
        var r = remotes.get(id);
        if (!r) { r = e[11] != null ? makeZombie(id, e[11]) : makeRemote(id, bot); remotes.set(id, r); }
        if (e[11] === 4 && alive) { bossHp = e[6]; bossMax = e[12] || 1; bossSeen = true; }
        r.seen = now;
        if (r.alive && !alive) r.diedAt = now;
        if (!r.alive && alive) r.diedAt = 0;
        r.alive = alive; r.hp = e[6];
        r.crouch = !!(e[8] & 4);
        r.wi = e[7] | 0;
        r.armed = !(e[8] & 8);
        r.inCar = !!(e[8] & 16);
        if (e[9] != null) r.hm = e[9];
        r.buf.push({ t: now, x: e[1], y: e[2], z: e[3], yaw: e[4], pitch: e[5] });
        if (r.buf.length > 12) r.buf.shift();
      }
      remotes.forEach(function (r) {
        if (!seen[r.id] && now > r.dyingUntil) removeRemote(r);
      });
      var bb = $('bossbar');
      if (bb) { bb.hidden = !bossSeen; if (bossSeen) $('bossfill').style.width = Math.max(0, Math.min(100, bossHp / bossMax * 100)) + '%'; }
      syncNades(m.g || []);
      if (m.c) syncCars(m.c);
      updateScoreline();
    },
    shot: function (m) {
      var now = performance.now();
      var o = new THREE.Vector3(m.o[0], m.o[1], m.o[2]);
      var start = o.clone();
      var wid = ORDER[m.w] || 'rifle';
      if (m.id === me.id) {
        vms[me.wi].muzzle.getWorldPosition(start);
        camera.localToWorld(start);
      } else {
        var r = remotes.get(m.id);
        if (r) {
          start.set(r.group.position.x - Math.sin(r.group.rotation.y) * 0.6, r.group.position.y + 1.3,
            r.group.position.z - Math.cos(r.group.rotation.y) * 0.6);
        }
        var dist = o.distanceTo(camera.position);
        if (m.acid) tone(300, 0.25, clamp(1 - dist / 40, 0, 1) * 0.15, 'sawtooth');
        else shotSound(wid, clamp(1 - dist / (m.s ? 25 : 70), 0, 1) * (m.s ? 0.2 : 0.5));
        if (!m.s && !m.acid) spark(start, now, 1.4);
        if (!m.acid && r && dist < 30 && !m.s) ejectShell(wid, start, r.group.rotation.y, false);
      }
      if (!m.s && !m.acid && !(m.id === me.id && me.su)) { flashLight.position.copy(start); flashLightUntil = now + 55; }
      for (var i = 0; i < m.e.length; i++) {
        var end = new THREE.Vector3(m.e[i][0], m.e[i][1], m.e[i][2]);
        tracer(start, end, now, m.acid);
        var hr = m.acid ? null : hitRemoteAt(end);
        if (hr) { bloodAt(end, o, hr.zt != null); hr.hitAt = now; continue; }
        spark(end, now, 0.8);
        var wr = (W[wid] || W.rifle).range;
        if (!m.acid && Math.abs(o.distanceTo(end) - wr) > 0.6 && end.distanceTo(camera.position) < 70) {
          decalAt(end, o);
          if (end.y < 3.5) puff(end, now);
        }
      }
    },
    hit: function (m) {
      ST.hits++; ST.dmg += m.dmg || 0; if (m.head) ST.heads++;
      hitMarker(m.head, m.kill, m.helm);
      if (m.kill) { tone(660, 0.12, 0.2, 'triangle'); setTimeout(function () { tone(990, 0.18, 0.2, 'triangle'); }, 90); }
      else if (m.helm) tone(2600, 0.07, 0.16, 'triangle');
      else if (m.head) { tone(2300, 0.1, 0.2, 'triangle'); setTimeout(function () { tone(3400, 0.14, 0.12, 'sine'); }, 30); }
      else tone(1200, 0.05, 0.18, 'square');
      var vr = remotes.get(m.v);
      if (vr && m.dmg) floatText(vr, '-' + m.dmg, m.kill ? '#ff5a4a' : m.head ? '#ffd23a' : '#ffffff');
    },
    hurt: function (m) {
      me.hp = m.hp;
      if (m.hm != null) me.helmet = m.hm;
      if (m.am != null) me.armor = m.am;
      if (m.quiet) return;
      me.shake = 0.25;
      flashVig();
      showDir(m.ax, m.az);
      tone(110, 0.18, 0.3, 'sawtooth');
    },
    kill: function (m) {
      var wname = (W[m.w] && W[m.w].name) || (m.w === 'grenade' ? 'Qumbara' : m.w === 'car' ? 'Maşın' : m.w === 'zombie' ? 'Dişlədi' : m.w === 'zone' ? 'Zona' : '');
      var text = nameOf(m.k) + '  [' + wname + (m.head ? ' ◎' : '') + ']  ' + nameOf(m.v);
      addFeed(text, (m.k === me.id || m.v === me.id) ? 'me' : '');
      var r = remotes.get(m.v);
      if (m.v === me.id) ST.deaths++;
      if (m.k === me.id && m.v !== me.id) {
        ST.kills++;
        if (r && r.zt != null) { progStat('zkills'); grantXP(r.zt === 4 ? 50 : 4, 'zombi'); }
        else { progStat('kills'); grantXP(10 + (m.head ? 5 : 0), m.head ? 'baş atışı' : 'öldürmə'); if (m.head) progStat('heads'); }
        if (r && r.zt != null && m.head) progStat('heads');
      }
      if (r) {
        if (r.zt != null && r.alive) zdie(Math.hypot(r.group.position.x - camera.position.x, r.group.position.z - camera.position.z), r.zt);
        var tn = performance.now();
        r.dyingUntil = tn + 1700;
        if (r.alive) { r.alive = false; r.diedAt = tn; }
      }
      if (m.v === me.id) {
        me.alive = false; me.hp = 0; me.deadT = performance.now();
        me.fireHeld = false; me.ads = false;
        document.body.classList.remove('ads', 'scoped');
        car.id = 0;
        if (!ended) showMsg('Öldün', mode === 'zombie' ? 'Dostun səni qaldıra bilər, yoxsa növbəti mərhələdə canlanacaqsan' : mode === 'coop' ? 'Növbəti dalğada canlanacaqsan' : mode === 'br' ? 'Eliminasiya olundun. Matç bitəndə yenisi başlayır' : 'Tezliklə canlanacaqsan');
        setTimeout(openLoadout, 1300);
      }
    },
    wave: function (m) {
      if (m.z) { progStat('wavemax', m.n); grantXP(10 + 5 * m.n, 'mərhələ ' + m.n); }
      if (m.z) {
        showMsg('MƏRHƏLƏ ' + m.n + ' / ' + (m.max || 10), m.boss ? 'DİQQƏT: BOSS gəlir! · ' + m.bots + ' zombi' : m.bots + ' zombi gəlir', 4000);
        tone(70, 1.0, 0.35, 'sawtooth'); setTimeout(function () { tone(55, 1.2, 0.3, 'sawtooth'); }, 400);
      } else {
        showMsg('Dalğa ' + m.n, m.bots + ' bot gəlir', 3000);
        tone(220, 0.4, 0.25, 'sawtooth');
      }
    },
    brdead: function (m) { if (m.place <= 3) progStat('brtop3'); grantXP(Math.max(0, 60 - m.place * 6), 'yer #' + m.place, true); showMsg('Eliminasiya: #' + m.place + ' yer', 'Öldürmələr: ' + (m.k | 0) + ' · matç bitəndə yenisi başlayır', 6000); },
    pts: function (m) { me.pts = m.v | 0; if (m.perks) me.perks = m.perks; renderShop(); },
    grave: function (m) { if (m.a) addGrave(m); else removeGrave(m.id); },
    rev: function (m) { revBar = m.p; revBarUntil = performance.now() + 600; },
    wavesum: function (m) {
      var h = '<h3>MƏRHƏLƏ ' + m.n + ' BİTDİ</h3><table><tr><th>Oyunçu</th><th>Zombi</th><th>Xal</th></tr>';
      for (var i = 0; i < m.rows.length; i++) h += '<tr><td>' + esc(m.rows[i][0]) + '</td><td>' + m.rows[i][1] + '</td><td>' + m.rows[i][2] + '</td></tr>';
      $('wsum').innerHTML = h + '</table><p>B: mağaza · L: fənər</p>';
      $('wsum').hidden = false;
      clearTimeout(wsumT); wsumT = setTimeout(function () { $('wsum').hidden = true; }, 9000);
    },
    zhit: function (m) { var r = remotes.get(m.id); if (r) r.biteAt = performance.now(); },
    loot: function (m) { if (m.a) addLoot(m.id, m.ty, m.x, m.z); else removeLoot(m.id); },
    lootall: function (m) { clearLoot(); m.loot.forEach(function (l) { addLoot(l[0], l[1], l[2], l[3]); }); },
    pick: function (m) {
      var wi = ORDER.indexOf(m.ty), wasArmed = anyOwn();
      applyInv(m);
      if (wi >= 0) {
        me.ammo[wi] = magOf(m.ty);
        if (!wasArmed) { me.wi = wi; me.reloading = false; me.switchEnd = performance.now() + 250; }
      }
      showMsg(lootName(m.ty) + ' götürüldü', '', 1400);
      tone(660, 0.08, 0.2, 'triangle');
      tone(990, 0.12, 0.2, 'triangle');
    },
    inv: function (m) {
      applyInv(m);
      if (!me.own[me.wi]) { var nx = me.own.indexOf(true); if (nx >= 0) { me.wi = nx; me.reloading = false; me.ads = false; document.body.classList.remove('ads', 'scoped'); } }
    },
    drive: function (m) {
      var o = cars.get(m.car);
      if (!o) return;
      car.id = m.car; car.x = o.x; car.z = o.z; car.yaw = o.yaw; car.camYaw = o.yaw; car.sp = 0;
      me.fireHeld = false; me.ads = false; auto.on = false; auto.fwdT = 0;
      document.body.classList.remove('ads', 'scoped');
      showMsg('Maşındasan', IS_TOUCH ? 'Joystik: sür, DÜŞ: çıx' : 'W/S/A/D sür, Space əl əyləci, E düş', 2200);
    },
    exited: function (m) {
      car.id = 0; car.sp = 0;
      me.x = m.x; me.z = m.z; me.y = 0; me.seq = m.seq; me.vx = me.vz = 0; me.yaw = car.yaw;
    },
    boom: function (m) { addBoom(m.p, performance.now()); },
    cloud: function (m) { addCloud(m.x, m.z, m.r, m.ms); },
    ping: function (m) { addPingMark(m); addFeed(nameOf(m.id) + ': ' + PINGS[m.k].t, 'chat'); pingSound(m.k, m.id !== me.id); },
    smoke: function (m) { addSmoke(m.p, m.ms, performance.now()); },
    msg: function (m) { showMsg(m.text, '', 3500); },
    end: function (m) {
      ended = true;
      progStat('matches'); grantXP(20, 'matç', true);
      var t = String(m.text || ''), nm = ($('name').value || '').trim();
      var won = false;
      if (mode === 'ffa' || mode === 'br') won = t.indexOf(': ' + nm) >= 0 && /qalib/i.test(t);
      else if (mode === 'tdm' || mode === 'ctf') won = (myTeam === 'red' && t.indexOf('Qırmızı') >= 0) || (myTeam === 'blue' && t.indexOf('Mavi') >= 0);
      else if (mode === 'zombie' || mode === 'coop') won = /^QALİB/.test(t);
      if (won) { progStat('wins'); grantXP(100, 'qələbə'); if (mode === 'br') progStat('brtop3'); }
      showMsg(m.text, 'Yeni oyun ' + Math.round(m.ms / 1000) + ' saniyəyə başlayır');
      stShow();
      updateBoardVisibility();
    },
    reset: function () {
      ended = false; stReset(); $('stats').hidden = true;
      me.pts = 0; me.pap = {}; me.perks = { dmg: 0, mag: 0, reload: 0, regen: 0 }; clearGraves(); clearClouds(); renderShop();
      clearMsg();
      updateBoardVisibility();
      addFeed('Yeni oyun başladı');
    },
    ctf: function (m) { ctfEvent(m); },
    chat: function (m) { if (MUTED[String(m.name).toLowerCase()]) return; addFeed(m.name + ': ' + m.text, 'chat'); },
    kicked: function (m) { giveUp = true; showDc('Otaqdan çıxarıldın', m.text || ''); }
  };

  var lastJoin = null;
  function showDc(h, p) {
    $('dc').hidden = false; $('pause').hidden = true;
    $('dc-h').textContent = h; $('dc-p').textContent = p;
    $('reload').hidden = !giveUp && retryN < 12;
    try { document.exitPointerLock(); } catch (e) {}
  }
  function openWs(resume) {
    var proto = location.protocol === 'https:' ? 'wss' : 'ws';
    var sock = new WebSocket(proto + '://' + location.host + '/ws');
    ws = sock;
    sock.onopen = function () {
      if (resume) send({ t: 'join', room: roomCode, rt: sessTok });
      else send({ t: 'join', name: lastJoin.name, room: lastJoin.room, mode: lastJoin.mode, map: lastJoin.map, sk: PROG ? PROG.skin : 'default', att: attOf(), at: ACCT ? ACCT.tok : '' });
    };
    sock.onmessage = function (e) {
      var m;
      try { m = JSON.parse(e.data); } catch (_) { return; }
      if (handlers[m.t]) handlers[m.t](m);
    };
    sock.onclose = function () {
      if (sock !== ws) return;
      if (joined && sessTok && !giveUp && retryN < 12) {
        retryN++;
        showDc('Bağlantı kəsildi', 'Yenidən qoşulur... (' + retryN + '/12)');
        $('reload').hidden = true;
        clearTimeout(retryT);
        retryT = setTimeout(function () { openWs(true); }, retryN === 1 ? 300 : 2000);
      } else if (joined) { if (!giveUp) showDc('Bağlantı kəsildi', 'Server ilə əlaqə yoxdur.'); $('reload').hidden = false; }
      else { $('err').textContent = $('err').textContent || 'Serverə qoşulmaq alınmadı.'; $('go').disabled = false; }
    };
  }
  function connect(name, room, modeSel, mapSel) {
    lastJoin = { name: name, room: room, mode: modeSel, map: mapSel };
    giveUp = false; retryN = 0; sessTok = '';
    openWs(false);
  }

  setInterval(function () {
    if (!joined || !me.alive) return;
    if (car.id) { send({ t: 'car', x: +car.x.toFixed(2), z: +car.z.toFixed(2), yaw: +car.yaw.toFixed(3), sp: +car.sp.toFixed(2) }); return; }
    send({ t: 'state', x: +me.x.toFixed(3), y: +me.y.toFixed(3), z: +me.z.toFixed(3),
      yaw: +me.yaw.toFixed(3), pitch: +me.pitch.toFixed(3), wi: me.wi, c: me.crouch ? 1 : 0, seq: me.seq });
  }, 50);

  $('mode').addEventListener('change', function () {
    var mv = $('mode').value, coop = mv === 'coop' || mv === 'zombie' || mv === 'ctf';
    if (mv === 'coop' || mv === 'ctf') $('map').value = 'arena';
    $('map').disabled = coop;
    var cards = document.querySelectorAll('#modes .mc');
    for (var i = 0; i < cards.length; i++) { var on = cards[i].getAttribute('data-m') === mv; cards[i].classList.toggle('on', on); cards[i].setAttribute('aria-checked', on ? 'true' : 'false'); }
    try { localStorage.setItem('arena-mode', mv); } catch (e) {}
    heroShow(mv);
  });
  var MODE_INFO = {
    ffa: ['Hamı hamıya', 'Hər kəs təkdir. 20 öldürməyə ilk çatan qalib gəlir. Öləndə bir neçə saniyədən sonra yenidən doğulursan.', ['Arena', '2-12 oyunçu', '20 öldürmə']],
    tdm: ['Komanda döyüşü', 'Qırmızı və Mavi komanda. Komandanın ümumi 30 öldürməyə çatması lazımdır. Komanda yoldaşına atəş getmir.', ['Arena', '2 komanda', '30 xal']],
    ctf: ['Bayraq tutma', 'Düşmən bayrağını götür və öz bazana apar. Öz bayrağın yerində olmalıdır. 3 bayraq gətirən komanda qalib gəlir.', ['Arena', '2 komanda', '3 bayraq · 10 dəq']],
    coop: ['Birgə: botlara qarşı', 'Dostlarınla birlikdə botların dalğalarına qarşı dur. Hər dalğa əvvəlkindən güclüdür.', ['Arena', 'Birgə', 'Dalğalar']],
    br: ['Battle Royale', 'Açıq dünyada silah tap, daralan zonadan qaç, sonuncu sağ qalan ol. Tək də oynaya bilərsən, botlar qoşulur.', ['Açıq ada', 'Daralan zona', 'Maşınlar']],
    zombie: ['Zombi salqını', 'Şəhərdə 10 mərhələ zombilərə qarşı sağ qal. Xalla silah və təkmilləşdirmə al, yıxılan dostunu qaldır.', ['Şəhər', '1-12 oyunçu', '10 mərhələ']]
  };
  function heroShow(mv) {
    var d = MODE_INFO[mv]; if (!d || !$('hero-t')) return;
    var im = $('hero-img');
    im.style.visibility = 'visible';
    if (im.getAttribute('src') !== 'mode-' + mv + '.jpg') im.setAttribute('src', 'mode-' + mv + '.jpg');
    $('hero-t').textContent = d[0]; $('hero-d').textContent = d[1];
    $('hero-c').innerHTML = d[2].map(function (c) { return '<span>' + c + '</span>'; }).join('');
    $('map-hint').textContent = (mv === 'br' || mv === 'zombie' || mv === 'coop' || mv === 'ctf') ? 'Bu rejimdə xəritə avtomatik seçilir.' : 'Xəritəni seçə bilərsən.';
  }
  (function () {
    var cards = document.querySelectorAll('#modes .mc');
    for (var i = 0; i < cards.length; i++) cards[i].addEventListener('click', function () {
      $('mode').value = this.getAttribute('data-m');
      $('mode').dispatchEvent(new Event('change'));
    });
    var sv = ''; try { sv = localStorage.getItem('arena-mode') || ''; } catch (e) {}
    if (!/^(ffa|tdm|ctf|coop|br|zombie)$/.test(sv)) sv = $('mode').value;
    $('mode').value = sv;
    $('mode').dispatchEvent(new Event('change'));
  })();


  /* ======================= Silah seçimi (arena) ======================= */
  var LO_KEY = 'arena-loadout';
  var SIDE_IDS = ['pistol', 'deagle'], MAIN_IDS = ['uzi', 'rifle', 'akm', 'dmr', 'lmg', 'shotgun', 'sniper', 'awm'];
  var WTYPE = { pistol: 'Tapança', deagle: 'Güclü tapança', uzi: 'Avtomat pistolet', rifle: 'Avtomat', akm: 'Avtomat', dmr: 'Yarımavtomat snayper', lmg: 'Pulemyot', shotgun: 'Pompalı', sniper: 'Snayper', awm: 'Ağır snayper' };
  var lo = { side: 'pistol', main: ['rifle', 'shotgun'] };
  try {
    var svl = JSON.parse(localStorage.getItem(LO_KEY) || 'null');
    if (svl && SIDE_IDS.indexOf(svl.side) >= 0 && svl.main && svl.main.length === 2 && MAIN_IDS.indexOf(svl.main[0]) >= 0 && MAIN_IDS.indexOf(svl.main[1]) >= 0 && svl.main[0] !== svl.main[1]) lo = svl;
  } catch (e) {}
  function statBar(label, v) {
    return '<div class="st"><em>' + label + '</em><i style="width:' + Math.round(clamp(v, 0.04, 1) * 100) + '%"></i></div>';
  }
  function buildLoadoutCards() {
    function mk(id, host) {
      var w = W[id], el = document.createElement('div');
      el.className = 'wc'; el.setAttribute('data-id', id);
      var dmg = w.dmg * (w.pellets > 1 ? w.pellets * 0.6 : 1);
      el.innerHTML = '<b>' + w.name + '</b><span class="wt">' + WTYPE[id] + '</span>' +
        statBar('Zədə', dmg / 110) + statBar('Sürət', 1000 / w.rate / 16) + statBar('Məsafə', w.range / 250) +
        '<small>Dolu: ' + w.mag + '</small>';
      el.addEventListener('click', function () { pickLo(id); });
      host.appendChild(el);
    }
    SIDE_IDS.forEach(function (id) { mk(id, $('lo-side')); });
    MAIN_IDS.forEach(function (id) { mk(id, $('lo-main')); });
  }
  function pickLo(id) {
    if (SIDE_IDS.indexOf(id) >= 0) lo.side = id;
    else {
      var i = lo.main.indexOf(id);
      if (i >= 0) lo.main.splice(i, 1);
      else { lo.main.push(id); if (lo.main.length > 2) lo.main.shift(); }
    }
    renderLoadout();
  }
  function renderLoadout() {
    var cards = document.querySelectorAll('#loadout .wc');
    for (var i = 0; i < cards.length; i++) {
      var id = cards[i].getAttribute('data-id');
      cards[i].classList.toggle('sel', id === lo.side || lo.main.indexOf(id) >= 0);
    }
    var ok = lo.main.length === 2;
    $('lo-go').disabled = !ok;
    setText('lo-note', ok ? W[lo.side].name + ' + ' + W[lo.main[0]].name + ' + ' + W[lo.main[1]].name : 'İki əsas silah seçin (' + lo.main.length + '/2)');
  }
  function openLoadout() {
    if (!joined || (S.map && S.map.loot)) return;
    renderLoadout();
    $('loadout').hidden = false;
    $('loadout').scrollTop = 0;
    try { document.exitPointerLock(); } catch (e) {}
    updatePause();
  }
  function closeLoadout() { $('loadout').hidden = true; }
  buildLoadoutCards();
  renderLoadout();
  $('lo-go').addEventListener('click', function () {
    if (lo.main.length !== 2) return;
    audio();
    send({ t: 'loadout', side: lo.side, p1: lo.main[0], p2: lo.main[1] });
    try { localStorage.setItem(LO_KEY, JSON.stringify(lo)); } catch (e) {}
    closeLoadout();
    lockPointer();
    goFullscreen();
    if (!me.alive) showMsg('Hazırsan', 'Doğulmaq üçün gözləyin...', 1500);
    updatePause();
  });

  /* ======================= Giriş ======================= */
  function locked() { return IS_TOUCH ? joined : document.pointerLockElement === canvas; }
  function chatting() { return document.activeElement === $('chat'); }
  function lockPointer() {
    if (IS_TOUCH) return;
    var plain = function () { try { var q = canvas.requestPointerLock(); if (q && q.catch) q.catch(function () {}); } catch (e2) {} };
    if (!settings.raw) return plain();
    try {
      var p = canvas.requestPointerLock({ unadjustedMovement: true });
      if (p && p.catch) p.catch(plain);
    } catch (e) { plain(); }
  }
  // tam ekran: Ctrl+W kimi brauzer qısayollarını klaviatura kilidi ilə tutmaq üçün
  function goFullscreen() {
    if (!$('fs').checked || document.fullscreenElement) return;
    try {
      var el = document.documentElement;
      var p = el.requestFullscreen && el.requestFullscreen();
      if (p && p.then) {
        p.then(function () {
          if (navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock().catch(function () {});
          if (IS_TOUCH && screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () {});
        }).catch(function () {});
      }
    } catch (e) {}
  }
  function toggleFullscreen() {
    try {
      if (document.fullscreenElement) { document.exitFullscreen(); return; }
      var el = document.documentElement;
      var p = el.requestFullscreen && el.requestFullscreen();
      if (p && p.then) {
        p.then(function () {
          if (navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock().catch(function () {});
          if (IS_TOUCH && screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () {});
        }).catch(function () {});
      }
    } catch (e) {}
  }
  if (!document.documentElement.requestFullscreen) $('fsbtn').hidden = true;
  $('fsbtn').addEventListener('click', function (e) { e.stopPropagation(); toggleFullscreen(); });
  document.addEventListener('fullscreenchange', function () {
    $('fsbtn').textContent = document.fullscreenElement ? '✕' : '⛶';
    $('fsbtn').title = document.fullscreenElement ? 'Tam ekrandan çıx' : 'Tam ekran';
  });
  function updatePause() {
    $('pause').hidden = IS_TOUCH || !(joined && !locked() && $('dc').hidden && !chatting() && $('loadout').hidden && $('shop').hidden);
  }
  document.addEventListener('pointerlockchange', updatePause);
  $('pause').addEventListener('click', function () { audio(); lockPointer(); goFullscreen(); });

  // baxış həssaslığı: görmə bucağına görə dəqiq miqyas, nişan (ADS) vurğusu, Y oxu nisbəti
  function lookScale() {
    var f = Math.tan(camera.fov * Math.PI / 360) / Math.tan(BASE_FOV * Math.PI / 360);
    return f * (me.ads ? settings.asens : 1);
  }
  function addLook(dyaw, dpitch) {
    me.yaw += dyaw;
    me.pitch = clamp(me.pitch + dpitch * settings.ysens, -1.5, 1.5);
  }
  document.addEventListener('mousemove', function (e) {
    if (!joined || !locked()) return;
    var mx = e.movementX, my = e.movementY;
    if (Math.abs(mx) > 600 || Math.abs(my) > 600) return; // brauzerin atlama xətası
    var k = 0.0022 * sens * lookScale();
    addLook(-mx * k, -my * k);
  });
  document.addEventListener('mousedown', function (e) {
    if (!joined || !locked()) return;
    audio();
    if (e.button === 0) { me.fireHeld = true; me.fireFresh = true; }
    else if (e.button === 2) { me.ads = true; document.body.classList.add('ads'); }
  });
  document.addEventListener('mouseup', function (e) {
    if (e.button === 0) me.fireHeld = false;
    else if (e.button === 2) { me.ads = false; document.body.classList.remove('ads'); }
  });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  document.addEventListener('wheel', function (e) {
    if (!joined || !locked()) return;
    cycleSlot(e.deltaY > 0 ? 1 : -1);
  }, { passive: true });

  document.addEventListener('keydown', function (e) {
    if (!joined) return;
    if (chatting()) {
      if (e.code === 'Enter' || e.key === 'Enter' || e.keyCode === 13) {
        sendChat();
        closeChat();
        e.preventDefault();
      } else if (e.code === 'Escape' || e.key === 'Escape') closeChat();
      return;
    }
    // Ctrl ilə birlikdə basılan düymələr brauzer əmri kimi işləməsin
    if (e.ctrlKey && (e.code.indexOf('Key') === 0 || e.code.indexOf('Digit') === 0)) e.preventDefault();
    if (e.repeat && e.code !== 'Space') return;
    if (pingOpen) {
      var pi = e.code.indexOf('Digit') === 0 ? parseInt(e.code.slice(5), 10) - 1 : -1;
      if (pi >= 0 && pi < PINGS.length) sendPing(pi); else if (e.code === 'KeyV' || e.code === 'Escape') closePingWheel();
      e.preventDefault(); return;
    }
    if (e.code === 'KeyV') { openPingWheel(); e.preventDefault(); return; }
    keys[e.code] = true;
    if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
    if (e.code === 'Tab') { boardHeld = true; updateBoardVisibility(); }
    else if (e.code === 'KeyR') startReload(performance.now());
    else if (e.code === 'Enter') { openChat(); e.preventDefault(); }
    else if (e.code === 'KeyF') throwRandom();
    else if (e.code === 'KeyE') { if (nearGrave && me.alive) reviveHold = true; else interact(); }
    else if (e.code === 'KeyB' && mode === 'zombie') toggleShop();
    else if (e.code === 'KeyL') toggleFlash();
    else if (e.code === 'KeyM' && (mode === 'zombie' || document.body.classList.contains('lootmap'))) toggleBigMap();
    else if (e.code === 'KeyQ') dropWeapon();
    else if (e.code === 'KeyG') throwNade('frag');
    else if (e.code === 'KeyH') throwNade('smoke');
    else if (/^Digit[1-3]$/.test(e.code)) switchSlot(+e.code.slice(5) - 1);
  });
  document.addEventListener('keyup', function (e) {
    keys[e.code] = false;
    if (e.code === 'KeyE') reviveHold = false;
    if (e.code === 'Tab') { boardHeld = false; updateBoardVisibility(); }
  });
  window.addEventListener('blur', function () { keys = {}; me.fireHeld = false; });

  function openChat() { var c = $('chat'); c.hidden = false; c.value = ''; c.focus(); keys = {}; me.fireHeld = false; }
  function closeChat() { var c = $('chat'); if (c.hidden) return; c.hidden = true; c.blur(); updatePause(); }
  // Esc göstəricinin kilidini açanda keydown gəlmir; çöldə kliklə/klaviatura bağlananda da çat bağlansın
  function sendChat() {
    var c = $('chat'), text = c.value.trim();
    c.value = '';
    if (text) send({ t: 'chat', text: text });
  }
  // telefonda klaviatura "Göndər/Bitdi" düyməsi və ya bağlanması blur verir: yazılan mesaj itməsin
  $('chat').addEventListener('blur', function () { if (IS_TOUCH) sendChat(); closeChat(); });
  document.addEventListener('pointerlockchange', function () { if (!locked()) closeChat(); });
  document.addEventListener('mousedown', function (e) { if (chatting() && e.target !== $('chat')) closeChat(); });

  function dropWeapon() {
    if (!joined || !me.alive || car.id || !S.map || !S.map.loot || !me.own[me.wi]) return;
    send({ t: 'drop' });
  }
  function switchWeapon(i) {
    if (!me.alive || i === me.wi || i < 0 || i >= ORDER.length || !me.own[i]) return;
    me.wi = i;
    me.reloading = false;
    me.switchEnd = performance.now() + 250;
    me.ads = false;
    document.body.classList.remove('ads', 'scoped');
  }
  function startReload(now) {
    var w = W[ORDER[me.wi]];
    if (!me.alive || !me.own[me.wi] || me.reloading || me.ammo[me.wi] >= magOf(w.id)) return;
    me.reloading = true;
    me.reloadStart = now;
    me.reloadEnd = now + w.reload * (1 - 0.25 * me.perks.reload);
    clickSound();
  }
  function tryFire(now) {
    if (!me.alive || car.id || !locked() || chatting() || !me.own[me.wi]) return;
    var w = W[ORDER[me.wi]];
    if (me.reloading || now < me.switchEnd || now < me.lastFire + w.rate) return;
    if (!w.auto && !me.fireFresh) return;
    if (me.ammo[me.wi] <= 0) { me.fireFresh = false; clickSound(); startReload(now); return; }
    me.fireFresh = false;
    me.lastFire = now;
    me.ammo[me.wi]--;
    var cp = Math.cos(me.pitch);
    ST.shots++; ST.wp[w.id] = (ST.wp[w.id] || 0) + 1;
    send({ t: 'shoot', w: w.id, ads: me.ads ? 1 : 0, lag: 110, dx: -Math.sin(me.yaw) * cp, dy: Math.sin(me.pitch), dz: -Math.cos(me.yaw) * cp });
    shotSound(w.id, me.su ? 0.12 : 0.45);
    ejectShell(w.id, camera.position, me.yaw, true);
    me.pitch = clamp(me.pitch + w.recoil * (me.ads ? 0.5 : 1) * (attOf() === "grip" ? 0.7 : 1), -1.5, 1.5);
    me.yaw += (Math.random() - 0.5) * w.recoil * 0.25;
    me.kick = Math.min(0.12, me.kick + (w.recoil > 0.05 ? 0.1 : 0.04));
    flashUntil = now + (me.su ? 0 : 50);
    if (me.ammo[me.wi] === 0) startReload(now);
  }

  /* ======================= Hərəkət ======================= */
  function move(dt) {
    var active = joined && me.alive && locked() && !chatting();
    var fw = 0, st = 0;
    if (active) {
      if (keys.KeyW) fw++; if (keys.KeyS) fw--; if (keys.KeyD) st++; if (keys.KeyA) st--;
      if (IS_TOUCH && Math.hypot(tc.move.x, tc.move.y) > 0.15) { st += tc.move.x; fw -= tc.move.y; }
    }
    // Shift: əyilmə, Ctrl: sürətli qaçış (əyilmə üstündür)
    me.crouch = active && (!!(keys.ShiftLeft || keys.ShiftRight) || tc.crouch);
    // avtomatik qaçış: 2 san. fasiləsiz irəli getdikdən sonra başlayır və düyməni buraxsan da davam edir.
    // Geri getmək, əyilmək və ya nişan almaq normal yerişə qaytarır.
    if (!active || !settings.autorun || me.crouch || me.ads || fw < -0.2) { auto.on = false; auto.fwdT = 0; auto.blockT = 0; }
    else if (!auto.on) {
      if (fw > 0.5) { auto.fwdT += dt; if (auto.fwdT >= 2) { auto.on = true; auto.blockT = 0; } }
      else auto.fwdT = 0;
    }
    if (auto.on && fw < 0.2) fw = 1; // əl boşdur, qaçış davam edir
    me.sprint = active && !me.crouch && (!!(keys.ControlLeft || keys.ControlRight) || tc.sprint || auto.on) && fw > 0.2 && !me.ads;
    var speed = me.sprint ? 8 : 5.2;
    if (me.crouch) speed = 2.6;
    if (me.ads) speed *= 0.55;
    var sy = Math.sin(me.yaw), cy = Math.cos(me.yaw);
    var wx = -sy * fw + cy * st, wz = -cy * fw - sy * st;
    var l = Math.hypot(wx, wz);
    var mag = Math.min(1, l);
    if (l > 0) { wx /= l; wz /= l; }
    var k = Math.min(1, dt * (me.onGround ? 14 : 3));
    me.vx += (wx * speed * mag - me.vx) * k;
    me.vz += (wz * speed * mag - me.vz) * k;
    if (active && (keys.Space || tc.jump) && me.onGround && !me.crouch) { me.vy = 7.2; me.onGround = false; }
    tc.jump = false;
    me.vy -= 20 * dt;
    me.x += me.vx * dt;
    me.z += me.vz * dt;
    S.resolve(me);
    me.y += me.vy * dt;
    var g = S.groundAt(me.x, me.z, me.y);
    if (me.y <= g + 1e-4 && me.vy <= 0) { me.y = g; me.vy = 0; me.onGround = true; }
    else me.onGround = false;
    // göz hündürlüyü hamar dəyişir
    var eyeT = me.crouch ? S.CROUCH_EYE : S.EYE;
    me.eye += (eyeT - me.eye) * Math.min(1, dt * 12);
    // addım səsi
    var sp = Math.hypot(me.vx, me.vz);
    if (auto.on) { auto.blockT = sp < 2 ? auto.blockT + dt : 0; if (auto.blockT > 0.4) { auto.on = false; auto.fwdT = 0; } }
    if (me.onGround && sp > 1.2 && me.alive) {
      me.stepAcc += sp * dt;
      var stride = me.sprint ? 2.6 : 2.0;
      if (me.stepAcc > stride) {
        me.stepAcc = 0;
        stepSurf(me.crouch ? 0.03 : me.sprint ? 0.16 : 0.1, surfaceAt(me.x, me.z));
      }
    }
  }

  /* ======================= Əsas dövr ======================= */
  var last = performance.now(), bobT = 0, curFov = BASE_FOV, errSeen = {};
  // bir alt-sistem xəta versə də oyun donmasın: xəta ekranda göstərilir, qalanı işləməyə davam edir

  /* ======================= Qrafika keyfiyyəti (avtomatik) ======================= */
  // 0 yüksək · 1 kölgəsiz · 2 + aşağı həll · 3 + qısa görünmə məsafəsi
  var gfxLevel = 0, gfxBasePR = Math.min(window.devicePixelRatio || 1, IS_TOUCH ? 1.5 : 2);
  var gfxAcc = 0, gfxN = 0, gfxCool = 0, gfxLabel = '';
  function applyGfx(level) {
    level = Math.max(0, Math.min(3, level));
    var shadowsWanted = level === 0;
    if (sun.castShadow !== shadowsWanted) sun.castShadow = shadowsWanted;
    var pr = level >= 3 ? Math.min(gfxBasePR, 0.7) : level >= 2 ? Math.min(gfxBasePR, 1) : gfxBasePR;
    if (renderer.getPixelRatio() !== pr) { renderer.setPixelRatio(pr); resize(); }
    var big = curMapId === 'island';
    var f = FOG[curMapId] || [55, 200];
    var cut = level >= 3 ? 0.6 : 1;
    scene.fog.near = f[0] * cut; scene.fog.far = f[1] * cut;
    camera.far = (curMapId === 'island' ? 520 : curMapId === 'town' ? 200 : 300) * (level >= 3 ? 0.65 : 1);
    camera.updateProjectionMatrix();
    gfxLevel = level;
    gfxLabel = ['Yüksək', 'Orta (kölgəsiz)', 'Aşağı', 'Ən aşağı'][level];
  }
  function setGfxMode(v) {
    settings.gfxm = v;
    if (v === 'auto') applyGfx(0);
    else applyGfx(parseInt(v, 10) || 0);
    saveSettings();
  }
  function gfxWatch(dt) {
    if (settings.gfxm !== 'auto' || !joined) { gfxAcc = 0; gfxN = 0; return; }
    if (document.hidden) { gfxAcc = 0; gfxN = 0; return; }
    gfxAcc += dt; gfxN++;
    if (gfxCool > 0) { gfxCool -= dt; gfxAcc = 0; gfxN = 0; return; }
    if (gfxAcc >= 2) {
      var avg = gfxAcc / gfxN; // saniyə / kadr
      gfxAcc = 0; gfxN = 0;
      if (avg > 0.034 && gfxLevel < 3) { applyGfx(gfxLevel + 1); gfxCool = 2.5; }
    }
  }
  function guard(name, fn) {
    try { fn(); } catch (e) {
      if (!errSeen[name]) { errSeen[name] = 1; try { console.error(name, e); if (window.__showErr) window.__showErr(name + ': ' + (e && e.message) + ' ' + String(e && e.stack || '').split('\n')[1]); } catch (e2) {} }
    }
  }
  var sunCX = 1e9, sunCZ = 1e9, shadowTick = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    gfxWatch(Math.min(0.25, dt < 0.001 ? 0.016 : dt * 1));
    var drawVM = false;

    if (joined) {
      if (me.alive) {
        guard('look', function () {
        if (pendX || pendY) {
          var a = 1 - Math.exp(-dt / 0.022), tx = pendX * a, ty = pendY * a;
          if (Math.abs(pendX) < 0.05) tx = pendX; if (Math.abs(pendY) < 0.05) ty = pendY;
          pendX -= tx; pendY -= ty;
          var k = 0.0042 * sens * settings.tsens * lookScale();
          addLook(-tx * k, -ty * k);
        }
      });
      guard('move', function () { if (car.id) driveCar(dt); else move(dt); });
        if (me.reloading && now >= me.reloadEnd) { me.reloading = false; me.ammo[me.wi] = magOf(ORDER[me.wi]); }
        if (me.fireHeld) guard('fire', function () { tryFire(now); });
      }
      var w = W[ORDER[me.wi]];
      if (me.ads && !me.own[me.wi]) { me.ads = false; document.body.classList.remove('ads'); }
      var targetFov = me.ads && me.alive ? (me.sc ? Math.max(10, w.zoom * 0.55) : w.zoom) : (me.sprint ? BASE_FOV + 6 : BASE_FOV);
      curFov += (targetFov - curFov) * Math.min(1, dt * 14);
      if (Math.abs(camera.fov - curFov) > 0.01) { camera.fov = curFov; camera.updateProjectionMatrix(); }
      var scoped = me.ads && me.alive && curFov < 24;
      document.body.classList.toggle('scoped', scoped);

      var speedNow = Math.hypot(me.vx, me.vz);
      bobT += speedNow * dt * (me.sprint ? 1.5 : 1.8);
      var bob = me.onGround && me.alive ? Math.sin(bobT) * (me.sprint ? 0.04 : 0.025) * Math.min(1, speedNow / 5) : 0;
      me.shake = Math.max(0, me.shake - dt);
      var sh = me.shake > 0 ? (Math.random() - 0.5) * me.shake * 0.05 : 0;
      if (me.alive && car.id) {
        chaseCam(dt);
      } else if (me.alive) {
        camera.position.set(me.x, me.y + me.eye + bob, me.z);
        camera.rotation.set(me.pitch + sh, me.yaw, sh, 'YXZ');
      } else if (specActive(now) && specCamera(now)) {
        if (!specShown) { specShown = true; $('specbar').hidden = false; }
      } else {
        var p = clamp((now - me.deadT) / 400, 0, 1);
        camera.position.set(me.x, me.y + S.EYE - p * 1.1, me.z);
        camera.rotation.set(me.pitch, me.yaw, p * 0.7, 'YXZ');
      }
      if (specShown && (me.alive || !specActive(now))) { specShown = false; $('specbar').hidden = true; }

      // birinci şəxs silahı
      me.kick = Math.max(0, me.kick - dt * 0.6);
      for (var i = 0; i < vms.length; i++) vms[i].g.visible = (i === me.wi);
      drawVM = me.alive && !scoped && !!me.own[me.wi] && !car.id;
      var adsK = me.ads ? 1 : 0;
      var px = 0.24 * (1 - adsK), py = -0.24 + 0.07 * adsK, pz = -0.5 + 0.1 * adsK;
      var sway = Math.min(1, speedNow / 5) * (me.onGround ? 1 : 0.3);
      vmRoot.position.set(px + Math.cos(bobT) * 0.008 * sway, py + Math.abs(Math.sin(bobT)) * 0.01 * sway, pz + me.kick);
      var rotX = me.kick * 1.5, rotY = 0, dropY = 0;
      if (me.sprint) { rotX += 0.25; rotY = 0.35; dropY -= 0.05; }
      if (me.reloading) {
        var rp = clamp((now - me.reloadStart) / (me.reloadEnd - me.reloadStart), 0, 1);
        var s = Math.sin(rp * Math.PI);
        rotX -= s * 0.9; dropY -= s * 0.12;
      }
      if (now < me.switchEnd) dropY -= ((me.switchEnd - now) / 250) * 0.25;
      vmRoot.position.y += dropY;
      vmRoot.rotation.x = rotX;
      vmRoot.rotation.y = rotY;
      vms[me.wi].flash.visible = now < flashUntil;

      // digər oyunçular
      var rt = now - 100;
      guard('remote', function () { remotes.forEach(function (r) { updateRemote(r, rt, dt, now); }); });
      guard('fx', function () { updateFx(now); });
      guard('loot', function () { updateLoot(now, dt); });
      guard('nade', updateNadeMeshes);
      guard('cars', function () { updateCars(dt); });
      guard('engine', engineUpdate);
      guard('fx2', function () { updateEffects2(now); });
      guard('hud', updateHUD);
      guard('amb', function () { ambientUpdate(now); });
      guard('flash', updateFlashlight);
      guard('rev', function () { updateRevive(now); });
    } else {
      // lobbi arxa planı: arenanın üstündə dönən kamera
      var a = now * 0.00007;
      camera.position.set(Math.cos(a) * 20, 8.5, Math.sin(a) * 20);
      camera.lookAt(0, 1.5, 0);
      for (var j = 0; j < vms.length; j++) vms[j].g.visible = false;
    }

    // günəşin kölgə qutusu oyunçunu izləyir (böyük xəritələr üçün)
    var sx = Math.round(camera.position.x / 2) * 2, sz = Math.round(camera.position.z / 2) * 2;
    var cellMoved = sx !== sunCX || sz !== sunCZ; sunCX = sx; sunCZ = sz;
    shadowTick++;
    if (cellMoved || (shadowTick & 1) === 0) renderer.shadowMap.needsUpdate = true;
    sun.target.position.set(sx, 0, sz);
    sun.position.set(sx + SUN_POS.x, SUN_POS.y, sz + SUN_POS.z);
    sun.target.updateMatrixWorld();

    // səma kameranı izləyir və buludlar yavaş sürüşür
    skyGroup.position.copy(camera.position);
    cloudGroup.rotation.y += dt * 0.002;

    guard('render', function () {
      renderer.clear();
      renderer.render(scene, camera);
      if (drawVM) {
        renderer.clearDepth();
        renderer.render(vmScene, vmCamera);
      }
    });
  }

  function resize() {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    var asp = window.innerWidth / Math.max(1, window.innerHeight);
    camera.aspect = asp;
    camera.updateProjectionMatrix();
    vmCamera.aspect = asp;
    vmCamera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();
  requestAnimationFrame(frame);

  /* ======================= Telefon idarəetməsi ======================= */
  function initTouch() {
    if (!IS_TOUCH) return;
    document.body.classList.add('touch');
    var js = $('js'), jk = $('jk'), look = $('look');
    var joyId = null, lookId = null, lx = 0, ly = 0;

    function joy(t) {
      var r = js.getBoundingClientRect();
      var R = r.width / 2;
      var dx = t.clientX - (r.left + R), dy = t.clientY - (r.top + R);
      var len = Math.hypot(dx, dy);
      if (len > R) { dx = dx / len * R; dy = dy / len * R; }
      tc.move.x = dx / R; tc.move.y = dy / R;
      jk.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    }
    function joyEnd() { joyId = null; tc.move.x = 0; tc.move.y = 0; jk.style.transform = 'translate(0,0)'; }
    var lastLt = 0;
    function findTouch(e, id) {
      for (var i = 0; i < e.changedTouches.length; i++) if (e.changedTouches[i].identifier === id) return e.changedTouches[i];
      return null;
    }
    js.addEventListener('touchstart', function (e) { e.preventDefault(); if (editMode) return; audio(); var t = e.changedTouches[0]; joyId = t.identifier; joy(t); }, { passive: false });
    js.addEventListener('touchmove', function (e) { e.preventDefault(); if (editMode) return; var t = findTouch(e, joyId); if (t) joy(t); }, { passive: false });
    js.addEventListener('touchend', function (e) { if (findTouch(e, joyId)) joyEnd(); });
    js.addEventListener('touchcancel', function (e) { if (findTouch(e, joyId)) joyEnd(); });

    look.addEventListener('touchstart', function (e) { e.preventDefault(); if (editMode) return; var t = e.changedTouches[0]; lookId = t.identifier; lx = t.clientX; ly = t.clientY; lastLt = e.timeStamp; }, { passive: false });
    look.addEventListener('touchmove', function (e) {
      e.preventDefault();
      var t = findTouch(e, lookId);
      if (editMode || !t || !me.alive) return;
      var dx = t.clientX - lx, dy = t.clientY - ly;
      var ev = Math.max(4, e.timeStamp - lastLt); lastLt = e.timeStamp;
      // yavaş hərəkət dəqiq, sürətli sürüşmə daha geniş (sürətlənmə)
      var v = Math.hypot(dx, dy) / ev;
      var mult = 1 + settings.accel * 1.5 * clamp((v - 0.25) / 1.5, 0, 1);
      pendX += dx * mult; pendY += dy * mult;
      lx = t.clientX; ly = t.clientY;
    }, { passive: false });
    look.addEventListener('touchend', function (e) { if (findTouch(e, lookId)) lookId = null; });
    look.addEventListener('touchcancel', function (e) { if (findTouch(e, lookId)) lookId = null; });

    function btn(id, down, up) {
      var el = $(id);
      el.addEventListener('touchstart', function (e) { e.preventDefault(); if (editMode) return; audio(); el.classList.add('on'); if (down) down(); }, { passive: false });
      var end = function (e) { e.preventDefault(); el.classList.remove('on'); if (!editMode && up) up(); };
      el.addEventListener('touchend', end, { passive: false });
      el.addEventListener('touchcancel', end, { passive: false });
    }
    btn('tf', function () { me.fireHeld = true; me.fireFresh = true; guard('fire', function () { tryFire(performance.now()); }); }, function () { me.fireHeld = false; });
    btn('tj', function () { tc.jump = true; });
    btn('te', function () { if (nearGrave && me.alive) reviveHold = true; else interact(); }, function () { reviveHold = false; });
    btn('tm', function () { toggleShop(); });
    btn('tl', function () { toggleFlash(); });
    btn('tq', function () { dropWeapon(); });
    btn('tw', function () { cycleSlot(1); });
    btn('tp', function () { if (pingOpen) closePingWheel(); else openPingWheel(); });
    btn('tg', function () { throwRandom(); });
    btn('tr', function () { startReload(performance.now()); });
    btn('tb', function () { boardHeld = true; updateBoardVisibility(); }, function () { boardHeld = false; updateBoardVisibility(); });
    function toggle(id, get, set) {
      btn(id, function () { var v = !get(); set(v); $(id).classList.toggle('active', v); });
    }
    toggle('tcr', function () { return tc.crouch; }, function (v) { tc.crouch = v; if (v) { tc.sprint = false; $('ts').classList.remove('active'); } });
    toggle('ts', function () { return tc.sprint; }, function (v) { tc.sprint = v; if (v) { tc.crouch = false; $('tcr').classList.remove('active'); } });
    toggle('ta', function () { return me.ads; }, function (v) {
      me.ads = v && me.alive;
      document.body.classList.toggle('ads', me.ads);
    });
    // silah sətirinə toxunaraq dəyişmək
    for (var i = 0; i < 3; i++) {
      (function (idx) {
        slotsEl.children[idx].addEventListener('touchstart', function (e) { e.preventDefault(); e.stopPropagation(); if (!editMode) switchSlot(idx); }, { passive: false });
        slotsEl.children[idx].addEventListener('click', function () { if (!editMode) switchSlot(idx); });
      })(i);
    }
    document.addEventListener('touchmove', function (e) {
      if (joined && !(e.target && e.target.closest && e.target.closest('.screen'))) e.preventDefault();
    }, { passive: false });
    document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
  }
  initTouch();

  /* ======================= Ayarlar və düymə düzənləyicisi ======================= */
  var CTL_IDS = ['js', 'tf', 'tj', 'ta', 'tr', 'tcr', 'ts', 'tb', 'tg', 'te', 'tq', 'tm', 'tl', 'tw', 'tp', 'tx', 'tu'];
  var CTL_NAMES = { js: 'Joystik', tf: 'Atəş', tj: 'Tullan', ta: 'Nişan', tr: 'Doldur', tcr: 'Əyil', ts: 'Qaç', tb: 'Cədvəl', tg: 'Fırlat', te: 'Maşın', tq: 'Silah at', tm: 'Mağaza', tl: 'Fənər', tw: 'Silah dəyiş', tp: 'Çat', tx: 'Yazı', tu: 'Oyunçular' };
  var layout = {};
  try {
    var lraw = JSON.parse(store.get('arena-layout', '{}'));
    CTL_IDS.forEach(function (id) {
      var v = lraw && lraw[id];
      if (v && isFinite(v.x) && isFinite(v.y) && isFinite(v.s)) layout[id] = { x: clamp(v.x, 0.04, 0.96), y: clamp(v.y, 0.04, 0.96), s: clamp(v.s, 0.6, 1.8) };
    });
  } catch (e) {}
  function saveLayout() { store.set('arena-layout', JSON.stringify(layout)); }
  function applyCtl(id) {
    var cfg = layout[id], el = $(id);
    if (!cfg || !el) return;
    el.style.setProperty('--s', cfg.s);
    el.style.right = 'auto'; el.style.bottom = 'auto';
    var w = el.offsetWidth, h = el.offsetHeight;
    if (!w) return; // gizlidir: görünəndə yenidən tətbiq olunur
    el.style.left = (cfg.x * window.innerWidth - w / 2) + 'px';
    el.style.top = (cfg.y * window.innerHeight - h / 2) + 'px';
  }
  function applyLayout() { CTL_IDS.forEach(applyCtl); }
  function resetLayout() {
    layout = {};
    saveLayout();
    CTL_IDS.forEach(function (id) {
      var el = $(id);
      ['left', 'top', 'right', 'bottom'].forEach(function (k) { el.style[k] = ''; });
      el.style.removeProperty('--s');
    });
    selCtl = null;
    $('edsize').disabled = true; $('edsize').value = 1;
    $('edname').textContent = 'Düyməni seçin';
    CTL_IDS.forEach(function (id) { $(id).classList.remove('sel'); });
  }
  window.addEventListener('resize', applyLayout);
  window.addEventListener('orientationchange', function () { setTimeout(applyLayout, 200); });

  var selCtl = null, drag = null;
  function ensureCtl(id) {
    if (!layout[id]) {
      var r = $(id).getBoundingClientRect();
      layout[id] = { x: (r.left + r.width / 2) / window.innerWidth, y: (r.top + r.height / 2) / window.innerHeight, s: 1 };
    }
    return layout[id];
  }
  function selectCtl(id) {
    selCtl = id;
    CTL_IDS.forEach(function (k) { $(k).classList.toggle('sel', k === id); });
    $('edname').textContent = CTL_NAMES[id];
    $('edsize').disabled = false;
    $('edsize').value = ensureCtl(id).s;
  }
  function setEdit(on) {
    editMode = on;
    document.body.classList.toggle('editing', on);
    $('editbar').hidden = !on;
    drag = null;
    if (on) { $('edsize').disabled = true; $('edname').textContent = 'Düyməni seçin'; }
    else { selCtl = null; CTL_IDS.forEach(function (id) { $(id).classList.remove('sel'); }); }
  }
  CTL_IDS.forEach(function (id) {
    var el = $(id);
    el.addEventListener('pointerdown', function (e) {
      if (!editMode) return;
      e.preventDefault();
      var cfg = ensureCtl(id);
      selectCtl(id);
      var r = el.getBoundingClientRect();
      drag = { id: id, dx: e.clientX - (r.left + r.width / 2), dy: e.clientY - (r.top + r.height / 2) };
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      void cfg;
    });
    el.addEventListener('pointermove', function (e) {
      if (!editMode || !drag || drag.id !== id) return;
      var cfg = layout[id];
      cfg.x = clamp((e.clientX - drag.dx) / window.innerWidth, 0.04, 0.96);
      cfg.y = clamp((e.clientY - drag.dy) / window.innerHeight, 0.04, 0.96);
      applyCtl(id);
    });
    var endDrag = function () { if (drag && drag.id === id) { drag = null; saveLayout(); } };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);
  });
  $('edsize').addEventListener('input', function () {
    if (!selCtl) return;
    ensureCtl(selCtl).s = parseFloat($('edsize').value) || 1;
    applyCtl(selCtl);
    saveLayout();
  });
  $('edreset').addEventListener('click', resetLayout);
  $('eddone').addEventListener('click', function () { setEdit(false); });

  /* ---- giroskop ---- */
  var gyro = { on: false, last: 0, events: 0, started: 0 };
  function gyroSupported() { return typeof DeviceMotionEvent !== 'undefined'; }
  var IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  function onMotion(e) {
    gyro.events++;
    if (gyro.oev > 5) return; // deviceorientation işləyir, rotationRate lazım deyil
    if (!settings.gyro || !joined || !me.alive || editMode || car.id || !IS_TOUCH) { gyro.last = 0; return; }
    if (!$('settings').hidden || shopOpen()) { gyro.last = 0; return; }
    var r = e.rotationRate; if (!r) return;
    var now = performance.now();
    var dt = gyro.last ? Math.min(0.05, (now - gyro.last) / 1000) : 0.016; gyro.last = now;
    var ang = (screen.orientation && screen.orientation.angle != null) ? screen.orientation.angle : (window.orientation || 0);
    ang = ((ang % 360) + 360) % 360;
    var b = r.beta || 0, g = r.gamma || 0, yr, pr;
    // Cihazın necə tutulmasından asılı olmayaraq: ağırlıq istiqaməti ilə "yuxarı" oxunu tapırıq.
    // yr = dünya şaquli oxu ətrafında fırlanma (sağ-sol), pr = baxış istiqamətinin sağ oxu ətrafında (yuxarı-aşağı).
    var ag = e.accelerationIncludingGravity, usedG = false;
    if (ag && ag.x != null && ag.y != null && ag.z != null) {
      var sgn = IS_IOS ? -1 : 1;
      var gx = ag.x * sgn, gy = ag.y * sgn, gz = ag.z * sgn, gl = Math.hypot(gx, gy, gz);
      if (gl > 3) {
        gx /= gl; gy /= gl; gz /= gl;
        gyro.ux = gyro.ux == null ? gx : gyro.ux * 0.85 + gx * 0.15;
        gyro.uy = gyro.uy == null ? gy : gyro.uy * 0.85 + gy * 0.15;
        gyro.uz = gyro.uz == null ? gz : gyro.uz * 0.85 + gz * 0.15;
        var ul = Math.hypot(gyro.ux, gyro.uy, gyro.uz) || 1, ux = gyro.ux / ul, uy = gyro.uy / ul, uz = gyro.uz / ul;
        var rl = Math.hypot(uy, ux);
        if (rl > 0.35) {
          var al = r.alpha || 0;
          yr = b * ux + g * uy + al * uz;
          pr = (b * uy - g * ux) / rl;
          usedG = true;
        }
      }
    }
    if (!usedG) { if (ang === 90) { yr = b; pr = -g; } else if (ang === 270) { yr = -b; pr = g; } else if (ang === 180) { yr = -g; pr = -b; } else { yr = g; pr = b; } }
    if (Math.abs(yr) < 0.35) yr = 0; if (Math.abs(pr) < 0.35) pr = 0;
    if (Math.abs(yr) > 1500 || Math.abs(pr) > 1500) return;
    var k = Math.PI / 180 * dt * settings.gsens * 1.6 * lookScale();
    addLook(yr * k * (settings.ginvx ? -1 : 1), pr * k * (settings.ginvy ? -1 : 1));
  }

  // Giroskop: deviceorientation-dan telefonun baxış istiqamətini (ekrandan içəri) hesablayıb dəyişikliyi tətbiq edirik.
  // Ekranın fırlanma bucağından asılı deyil: sola çevir → sola, yuxarı qaldır → yuxarı.
  var gOri = { has: false, yaw: 0, pitch: 0 };
  function onOrient(e) {
    if (e.alpha == null || e.beta == null || e.gamma == null) return;
    gyro.oev = (gyro.oev || 0) + 1;
    var D = Math.PI / 180, a = e.alpha * D, b = e.beta * D, g = e.gamma * D;
    var ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
    // cihazın z oxu (ekrandan çölə) dünya koordinatında: x=şərq, y=şimal, z=yuxarı
    var zx = ca * sg + sa * sb * cg, zy = sa * sg - ca * sb * cg, zz = cb * cg;
    // baxış = -z (ekrandan içəri)
    var fx = -zx, fy = -zy, fz = -zz;
    var hm = Math.hypot(fx, fy);
    if (!settings.gyro || !joined || !me.alive || editMode || car.id || !IS_TOUCH || !$('settings').hidden || shopOpen()) { gOri.has = false; return; }
    if (hm < 0.25) { gOri.has = false; return; }
    var yaw = -Math.atan2(fx, fy), pitch = Math.asin(clamp(fz, -1, 1));
    if (gOri.has) {
      var dy = yaw - gOri.yaw;
      while (dy > Math.PI) dy -= 2 * Math.PI;
      while (dy < -Math.PI) dy += 2 * Math.PI;
      var dp = pitch - gOri.pitch;
      if (Math.abs(dy) < 1.2 && Math.abs(dp) < 1.2 && (Math.abs(dy) > 0.0004 || Math.abs(dp) > 0.0004)) {
        var k = settings.gsens * 1.6 * lookScale();
        addLook(dy * k * (settings.ginvx ? -1 : 1), dp * k * (settings.ginvy ? -1 : 1));
      }
    }
    gOri.has = true; gOri.yaw = yaw; gOri.pitch = pitch;
  }
  function startGyro() {
    if (!gyroSupported()) { return false; }
    var go = function () {
      if (gyro.on) return;
      gyro.on = true; gyro.started = performance.now(); gyro.events = 0;
      window.addEventListener('devicemotion', onMotion);
      window.addEventListener('deviceorientation', onOrient);
    };
    try {
      if (typeof DeviceMotionEvent.requestPermission === 'function') {
        DeviceMotionEvent.requestPermission().then(function (s) {
          if (s === 'granted') { try { if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) DeviceOrientationEvent.requestPermission().catch(function () {}); } catch (e) {} go(); } else { settings.gyro = false; saveSettings(); syncSettingsUI(); }
        }).catch(function () { settings.gyro = false; saveSettings(); syncSettingsUI(); });
      } else go();
    } catch (e) { go(); }
    return true;
  }
  if (settings.gyro && gyroSupported() && typeof DeviceMotionEvent.requestPermission !== 'function') startGyro();

  /* ---- ayarlar pəncərəsi ---- */
  function syncSettingsUI() {
    $('s-sound').checked = settings.sound;
    $('s-vol').value = settings.volume;
    $('s-shots').checked = settings.shots;
    $('s-steps').checked = settings.steps;
    $('s-hits').checked = settings.hits;
    $('s-autorun').checked = settings.autorun;
    $('s-voice').checked = settings.voice !== false;
    $('s-sens').value = settings.sens;
    [['s-asens', 'asens'], ['s-ysens', 'ysens'], ['s-tsens', 'tsens'], ['s-accel', 'accel'], ['s-gsens', 'gsens']].forEach(function (p) { $(p[0]).value = settings[p[1]]; });
    [['s-raw', 'raw'], ['s-gyro', 'gyro'], ['s-ginvx', 'ginvx'], ['s-ginvy', 'ginvy']].forEach(function (p) { $(p[0]).checked = settings[p[1]]; });
    $('s-gyro').disabled = !gyroSupported();
    $('s-gyro-hint').textContent = !gyroSupported() ? 'Bu cihaz/brauzer giroskopu dəstəkləmir.' : settings.gyro ? (gyro.events + (gyro.oev || 0) > 3 ? 'Giroskop işləyir. Telefonu çevirərək nişan alın.' : 'Giroskop məlumatı gözlənilir... (iPhone-da icazə verin)') : 'Telefonu fiziki çevirərək nişan almaq üçün aç.';
    $('s-gfx').value = String(settings.gfxm);
    $('s-real').checked = REAL;
    $('s-gfx-hint').textContent = 'Hazırda: ' + gfxLabel + (settings.gfxm === 'auto' ? ' (oyun donarsa avtomatik aşağı düşür)' : '');
    $('s-edit').disabled = !joined;
    $('s-edit-hint').textContent = joined ? 'Düyməni sürüşdürüb yerini, sürgü ilə ölçüsünü dəyişin.' : 'Oyuna qoşulandan sonra mümkündür.';
  }
  function openSettings() { syncSettingsUI(); $('settings').hidden = false; }
  function closeSettings() { $('settings').hidden = true; }
  $('s-real').addEventListener('change', function () { store.set('arena-real', $('s-real').checked ? '1' : '0'); toast('Görünüş menyuya qayıdanda dəyişəcək'); });
  [['s-sound', 'sound'], ['s-shots', 'shots'], ['s-steps', 'steps'], ['s-hits', 'hits'], ['s-autorun', 'autorun'], ['s-voice', 'voice']].forEach(function (pair) {
    $(pair[0]).addEventListener('change', function () {
      settings[pair[1]] = $(pair[0]).checked;
      if (pair[1] === 'autorun' && !settings.autorun) { auto.on = false; auto.fwdT = 0; }
      applyAudio();
      saveSettings();
    });
  });
  [['s-asens', 'asens'], ['s-ysens', 'ysens'], ['s-tsens', 'tsens'], ['s-accel', 'accel'], ['s-gsens', 'gsens']].forEach(function (p) {
    $(p[0]).addEventListener('input', function () { settings[p[1]] = parseFloat($(p[0]).value) || 0; saveSettings(); });
  });
  [['s-raw', 'raw'], ['s-ginvx', 'ginvx'], ['s-ginvy', 'ginvy']].forEach(function (p) {
    $(p[0]).addEventListener('change', function () { settings[p[1]] = $(p[0]).checked; saveSettings(); });
  });
  $('s-gyro').addEventListener('change', function () {
    settings.gyro = $('s-gyro').checked; saveSettings();
    if (settings.gyro) { if (!startGyro()) { settings.gyro = false; $('s-gyro').checked = false; } }
    setTimeout(syncSettingsUI, 1200);
    syncSettingsUI();
  });
  $('s-vol').addEventListener('input', function () { settings.volume = parseFloat($('s-vol').value); applyAudio(); saveSettings(); });
  function setSens(v) {
    settings.sens = sens = v;
    $('s-sens').value = v; $('sens').value = v;
    saveSettings();
  }
  $('s-gfx').addEventListener('change', function () { setGfxMode($('s-gfx').value); syncSettingsUI(); });
  $('s-sens').addEventListener('input', function () { setSens(parseFloat($('s-sens').value) || 1); });
  $('s-test').addEventListener('click', function () { audio(); applyAudio(); shotSound('rifle', 0.45); setTimeout(function () { tone(1200, 0.05, 0.18, 'square'); }, 250); });
  $('s-edit').addEventListener('click', function () { if (!joined) return; closeSettings(); setEdit(true); });


  /* ======================= Battle Royale zonası ======================= */
  var zoneMesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 220, 72, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xff3030, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false, fog: false }));
  zoneMesh.position.y = 110; zoneMesh.frustumCulled = false; zoneMesh.visible = false;
  scene.add(zoneMesh);
  function updateZone() {
    var b = meta && meta.br;
    zoneMesh.visible = mode === 'br' && !!b;
    if (!b) return;
    zoneMesh.position.x = b[2]; zoneMesh.position.z = b[3];
    zoneMesh.scale.set(Math.max(1, b[4]), 1, Math.max(1, b[4]));
  }



  /* ======================= Səs çatı (ping) ======================= */
  var PINGS = [
    { t: 'Bura get', c: '#4ea3ff', f: [520, 700], say: 'Bura gəl' },
    { t: 'Diqqət, düşmən!', c: '#ff4a4a', f: [900, 620, 900], say: 'Diqqət, düşmən' },
    { t: 'Kömək lazım!', c: '#ffb703', f: [440, 440, 660], say: 'Kömək lazım' },
    { t: 'Silah burada', c: '#7ddc6a', f: [660, 880], say: 'Burada silah var' },
    { t: 'Təhlükə!', c: '#ff7a1a', f: [300, 300, 300], say: 'Təhlükə' },
    { t: 'Təşəkkürlər', c: '#d9a6ff', f: [700, 900], say: 'Təşəkkür' }
  ];
  var pingMarks = new Map(), pingOpen = false, pingLast = 0;
  function pingCamPoint() {
    var d = new THREE.Vector3(); camera.getWorldDirection(d);
    var ox = camera.position.x, oy = camera.position.y, oz = camera.position.z, maxd = 180;
    var wall = S.castWorld(ox, oy, oz, d.x, d.y, d.z, maxd, curMap || S.MAPS.arena);
    var t = Math.min(wall, maxd);
    if (wall >= maxd && d.y < -0.02) t = Math.min(maxd, -oy / d.y);
    else if (wall >= maxd) t = 40;
    return [ox + d.x * t, oy + d.y * t, oz + d.z * t];
  }
  function openPingWheel() {
    if (!joined || !me.alive) return;
    pingOpen = true;
    var h2 = '<h3>Çat / işarə</h3>';
    PINGS.forEach(function (p, i) { h2 += '<button type="button" data-i="' + i + '" style="border-color:' + p.c + '"><b>' + (i + 1) + '</b> ' + p.t + '</button>'; });
    $('pingw').innerHTML = h2 + '<small>Rəqəm düyməsi və ya toxun · V/Esc: bağla</small>';
    $('pingw').hidden = false;
  }
  function closePingWheel() { pingOpen = false; $('pingw').hidden = true; }
  function sendPing(i) {
    closePingWheel();
    var now = performance.now();
    if (now - pingLast < 1200 || !PINGS[i] || !joined || !me.alive) return;
    if (mode === 'ffa' || mode === 'br') { toast('Çat yalnız komanda və birgə rejimlərdədir'); return; }
    pingLast = now;
    var pt = i === 5 ? [me.x, me.y, me.z] : pingCamPoint();
    send({ t: 'ping', k: i, x: pt[0], y: pt[1], z: pt[2] });
  }
  function pingLabelTex(text, color) {
    var cv = document.createElement('canvas'); cv.width = 256; cv.height = 96;
    var g = cv.getContext('2d');
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '700 30px Rajdhani, Segoe UI, sans-serif';
    g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.8)'; g.fillStyle = color;
    g.strokeText(text, 128, 30); g.fillText(text, 128, 30);
    return new THREE.CanvasTexture(cv);
  }
  function addPingMark(m) {
    var def = PINGS[m.k]; if (!def) return;
    var old = pingMarks.get(m.id); if (old) removePingMark(m.id);
    var col = parseInt(def.c.slice(1), 16), by = nameOf(m.id);
    var grp = new THREE.Group();
    grp.position.set(m.x, m.y, m.z);
    var beam = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 14, 6, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, depthWrite: false, fog: false }));
    beam.position.y = 7; grp.add(beam);
    var ring = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.06, 20, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    ring.position.y = 0.05; grp.add(ring);
    var tex = pingLabelTex(by + ': ' + def.t, def.c);
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
    sp.scale.set(3.2, 1.2, 1); sp.position.y = 2.2; sp.renderOrder = 50;
    grp.add(sp);
    scene.add(grp);
    pingMarks.set(m.id, { g: grp, ring: ring, sp: sp, until: performance.now() + 9000, x: m.x, z: m.z, c: def.c, k: m.k });
  }
  function removePingMark(id) {
    var p = pingMarks.get(id); if (!p) return;
    scene.remove(p.g); p.sp.material.map.dispose(); p.sp.material.dispose();
    pingMarks.delete(id);
  }
  /* ---- bayraq tutma (CTF) ---- */
  var flagObjs = null, flagState = [[0, 0, 0, 1], [0, 0, 0, 1]], FLAG_HOME = [[0, -39], [0, 39]];
  var FLAG_COL = [0xd9434a, 0x3f7be0], FLAG_NAME = ['Qırmızı', 'Mavi'];
  function ctfCarrying() { return mode === 'ctf' && joined && (flagState[0][0] === me.id || flagState[1][0] === me.id); }
  function buildFlags() {
    flagObjs = [];
    for (var i = 0; i < 2; i++) {
      var g = new THREE.Group(), col = FLAG_COL[i];
      var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.2, 8), new THREE.MeshBasicMaterial({ color: 0xdddddd }));
      pole.position.y = 1.6; g.add(pole);
      var cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.9), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide }));
      cloth.position.set(0.7, 2.7, 0); g.add(cloth);
      var beam = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 40, 10, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, depthWrite: false, fog: false }));
      beam.position.y = 20; g.add(beam);
      var ring = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 0.08, 28, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
      ring.position.y = 0.06; g.add(ring);
      g.visible = false; scene.add(g);
      var el = document.createElement('div'); el.className = 'flagmk'; el.hidden = true;
      el.style.color = '#' + new THREE.Color(col).getHexString();
      $('hud').appendChild(el);
      flagObjs.push({ g: g, cloth: cloth, beam: beam, ring: ring, el: el });
    }
  }
  function updateFlags(now) {
    var on = mode === 'ctf' && joined && world;
    if (!on) { if (flagObjs) flagObjs.forEach(function (o) { o.g.visible = false; o.el.hidden = true; }); return; }
    if (!flagObjs) buildFlags();
    for (var i = 0; i < 2; i++) {
      var o = flagObjs[i], f = flagState[i], carried = f[0] !== 0, mine = f[0] === me.id;
      var x = f[1], z = f[2];
      if (!f[1] && !f[2] && f[3]) { x = FLAG_HOME[i][0]; z = FLAG_HOME[i][1]; }
      o.g.visible = !mine;
      o.g.position.set(x, carried ? 1.0 : 0, z);
      o.g.scale.set(carried ? 0.55 : 1, carried ? 0.55 : 1, carried ? 0.55 : 1);
      o.beam.visible = !carried;
      o.ring.visible = !carried;
      o.cloth.rotation.y = Math.sin(now * 0.004 + i) * 0.35;
      // ekran işarəsi
      var v = new THREE.Vector3(x, 3.4, z).project(camera);
      var behind = v.z > 1 || v.z < -1;
      var d = Math.round(Math.hypot(x - me.x, z - me.z));
      var lbl = (carried ? '⚑ daşınır ' : f[3] ? '⚑ ' : '⚑ yerdə ') + FLAG_NAME[i] + ' · ' + d + ' m';
      o.el.textContent = lbl;
      o.el.hidden = behind || mine;
      o.el.style.left = ((v.x * 0.5 + 0.5) * 100).toFixed(1) + '%';
      o.el.style.top = ((-v.y * 0.5 + 0.5) * 100).toFixed(1) + '%';
    }
  }
  function ctfEvent(m) {
    var fi = m.f === 'red' ? 0 : 1, fn = FLAG_NAME[fi], who = m.name || '?';
    if (m.ev === 'take') { addFeed('⚑ ' + who + ' ' + fn + ' bayrağını götürdü', 'chat'); if (m.id === me.id) showMsg('Bayrağı götürdün!', 'Öz bazana qaç', 2500); sfx(m.id === me.id); }
    else if (m.ev === 'drop') { addFeed('⚑ ' + fn + ' bayrağı düşdü (' + who + ')', 'chat'); }
    else if (m.ev === 'ret') { addFeed('⚑ ' + fn + ' bayrağı yerinə qayıtdı' + (m.name ? ' (' + who + ')' : ''), 'chat'); }
    else if (m.ev === 'cap') {
      var good = m.team === myTeam;
      addFeed('⚑ ' + who + ' bayraq apardı! ' + (m.team === 'red' ? 'Qırmızı' : 'Mavi') + ' xal qazandı', 'chat');
      showMsg(good ? 'Komandan xal qazandı!' : 'Düşmən xal qazandı', who, 3000);
      if (settings.sound && audio()) { tone(good ? 660 : 220, 0.15, 0.2, 'square'); setTimeout(function () { tone(good ? 880 : 180, 0.25, 0.2, 'square'); }, 150); }
    }
    function sfx(self) { if (settings.sound && audio()) tone(self ? 740 : 520, 0.12, 0.18, 'square'); }
    updateScoreline();
  }
  function updatePingMarks(now) {
    pingMarks.forEach(function (p, id) {
      if (now > p.until) { removePingMark(id); return; }
      var s = 1 + 0.25 * Math.sin(now * 0.008);
      p.ring.scale.set(s, 1, s);
      var d = Math.hypot(p.x - camera.position.x, p.z - camera.position.z), k = clamp(d / 18, 0.7, 3.2);
      p.sp.scale.set(3.2 * k, 1.2 * k, 1);
    });
  }
  function pingSound(k, loud) {
    if (!settings.sound) return;
    var a = audio(); if (!a) return;
    var f = PINGS[k].f;
    f.forEach(function (fr, i) { setTimeout(function () { tone(fr, 0.11, loud ? 0.22 : 0.12, 'square'); }, i * 120); });
    if (settings.voice && window.speechSynthesis && loud) {
      try {
        var u = new SpeechSynthesisUtterance(PINGS[k].say);
        u.lang = 'tr-TR'; u.rate = 1.1; u.volume = Math.min(1, settings.volume);
        window.speechSynthesis.cancel(); window.speechSynthesis.speak(u);
      } catch (e) {}
    }
  }
  $('pingw').addEventListener('click', function (e) { var b = e.target.closest ? e.target.closest('button') : null; if (b) sendPing(+b.dataset.i); e.stopPropagation(); });
  $('pingw').addEventListener('touchstart', function (e) { var b = e.target.closest ? e.target.closest('button') : null; if (b) { e.preventDefault(); sendPing(+b.dataset.i); } e.stopPropagation(); }, { passive: false });


  /* ======================= Sürətli oyun, otaq siyahısı, öyrədici, izləmə ======================= */
  var MODE_LABEL = { ffa: 'Hamı hamıya', tdm: 'Komanda', coop: 'Birgə', br: 'Battle Royale', zombie: 'Zombi', ctf: 'Bayraq' };
  function loadRooms(cb) {
    try {
      fetch('/rooms', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (l) { cb(Array.isArray(l) ? l : []); }, function () { cb(null); });
    } catch (e) { cb(null); }
  }
  function renderRoomList(list) {
    var el = $('roomlist');
    if (!el) return;
    if (list === null) { el.innerHTML = '<small>Siyahı yüklənmədi</small>'; return; }
    if (!list.length) { el.innerHTML = '<small>Açıq otaq yoxdur. "Sürətli oyun" yenisini açacaq.</small>'; return; }
    el.innerHTML = list.map(function (r) {
      return '<button type="button" data-c="' + r.c + '"' + (r.j ? '' : ' disabled') + '><b>' + r.c + '</b> ' + (MODE_LABEL[r.m] || r.m) + ' <em>' + r.n + '/' + r.mx + (r.j ? '' : ' · gedir') + '</em></button>';
    }).join('');
  }
  function refreshRooms() { if (!$('lobby').hidden) loadRooms(renderRoomList); }
  setInterval(refreshRooms, 6000);
  setTimeout(refreshRooms, 300);
  $('roomlist').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('button') : null;
    if (!b || b.disabled) return;
    $('room').value = b.dataset.c;
    $('go').click();
  });
  $('quick').addEventListener('click', function () {
    var want = $('mode').value;
    $('quick').disabled = true;
    loadRooms(function (list) {
      $('quick').disabled = false;
      var best = null;
      (list || []).forEach(function (r) { if (r.j && r.m === want && (!best || r.n > best.n)) best = r; });
      $('room').value = best ? best.c : '';
      $('go').click();
    });
  });
  /* öyrədici (ilk dəfə oyuna girəndə) */
  var TUT_TOUCH = [
    ['Hərəkət və baxış', 'Solda joystik ilə get. Sağda ekranı sürüşdürüb ətrafa bax. Telefonu üfüqi tut.'],
    ['Atəş', 'Sağ aşağıda böyük düymə ilə at. NİŞAN düyməsi dürbünə baxır, DOLDUR silahı doldurur. SİLAH DƏYİŞ sıradakı slotu seçir (3 slot).'],
    ['Silah və əşya', 'Evlərdən və yerdən silah, kask, bədənlik götür (üstünə get). FIRLAT təsadüfi qumbara atır. Zombi rejimində MAĞAZA xalla alış-veriş verir.'],
    ['Komanda', 'ÇAT düyməsi ilə işarə göndər. Yuxarı soldakı kodu basıb dəvət linkini kopyala və dostuna göndər.']
  ];
  var TUT_PC = [
    ['Hərəkət və baxış', 'W A S D ilə get, siçanla bax, Boşluq tullan, Ctrl sürətli qaç, C əyil.'],
    ['Atəş', 'Sol klik at, sağ klik nişan al, R doldur. 1/2/3 silah slotları, Q silahı at.'],
    ['Silah və əşya', 'Üstünə gedərək silah, kask, bədənlik götür. F təsadüfi qumbara atır, E maşın/canlandırma, B (zombi) mağaza, L fənər.'],
    ['Komanda', 'V ilə çat işarəsi göndər. Yuxarı soldakı kodu klikləyib dəvət linkini kopyala, dostuna göndər. M böyük xəritə.']
  ];
  var tutPage = 0, tutDone = null;
  function showTut(done) {
    tutDone = done; tutPage = 0; renderTut(); $('tut').hidden = false;
  }
  function renderTut() {
    var pages = IS_TOUCH ? TUT_TOUCH : TUT_PC, p = pages[tutPage];
    $('tut-title').textContent = p[0];
    $('tut-text').textContent = p[1];
    $('tut-step').textContent = (tutPage + 1) + ' / ' + pages.length;
    $('tut-next').textContent = tutPage === pages.length - 1 ? 'Başla' : 'Növbəti';
  }
  function endTut() {
    $('tut').hidden = true; store.set('arena-tut', '1');
    var f = tutDone; tutDone = null; if (f) f();
  }
  $('tut-next').addEventListener('click', function () { var n = (IS_TOUCH ? TUT_TOUCH : TUT_PC).length; if (tutPage < n - 1) { tutPage++; renderTut(); } else endTut(); });
  $('tut-skip').addEventListener('click', endTut);
  $('show-tut').addEventListener('click', function () { $('settings').hidden = true; showTut(null); });
  /* ölən oyunçu: sağ qalanı izlə */
  var specId = 0;
  function specList() {
    var a = [];
    remotes.forEach(function (r) { if (r.alive && r.zt == null && r.group) a.push(r); });
    a.sort(function (x, y) { return (x.bot ? 1 : 0) - (y.bot ? 1 : 0) || x.id - y.id; });
    return a;
  }
  function specActive(now) {
    return joined && !me.alive && (mode === 'br' || mode === 'zombie' || mode === 'coop') && now - me.deadT > 1200 && specList().length > 0;
  }
  function specTarget() {
    var l = specList(), i;
    for (i = 0; i < l.length; i++) if (l[i].id === specId) return l[i];
    specId = l[0] ? l[0].id : 0;
    return l[0] || null;
  }
  function specStep(d) {
    var l = specList(); if (!l.length) return;
    var i = 0; for (var k = 0; k < l.length; k++) if (l[k].id === specId) i = k;
    specId = l[(i + d + l.length) % l.length].id;
  }
  function specCamera(now) {
    var t = specTarget(); if (!t) return false;
    var g = t.group, yaw = g.rotation.y, back = 3.4;
    var tx = g.position.x, ty = g.position.y + 1.5, tz = g.position.z;
    var cx = tx + Math.sin(yaw) * back, cz = tz + Math.cos(yaw) * back, cy = ty + 0.6;
    camera.position.set(cx, cy, cz);
    camera.lookAt(tx, ty, tz);
    $('sp-name').textContent = 'İzləyirsən: ' + nameOf(t.id) + (t.bot ? ' (bot)' : '');
    return true;
  }
  $('sp-prev').addEventListener('click', function (e) { e.stopPropagation(); specStep(-1); });
  $('sp-next').addEventListener('click', function (e) { e.stopPropagation(); specStep(1); });
  document.addEventListener('keydown', function (e) {
    if (!specShown) return;
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') specStep(-1);
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') specStep(1);
  });
  var specShown = false;

  /* ======================= Rütbə, tapşırıqlar, dəri, aksesuar ======================= */
  var RANKS = [[1, 'Əsgər'], [4, 'Kiçik çavuş'], [8, 'Çavuş'], [12, 'Baş çavuş'], [16, 'Kiçik leytenant'], [20, 'Leytenant'], [25, 'Baş leytenant'], [30, 'Kapitan'], [36, 'Mayor'], [42, 'Polkovnik'], [50, 'General']];
  var MAX_LEVEL = 60;
  var SKINS = {
    default: { name: 'Standart', lvl: 1, m: 0x2d3137, p: 0x23252a, s: 0x9aa0a8, r: 0xffffff },
    camo: { name: 'Kamuflyaj', lvl: 2, m: 0x4d5b3b, p: 0x3a4630, s: 0x7a8566, r: 0x9aa97a },
    desert: { name: 'Səhra', lvl: 4, m: 0x9c8458, p: 0x7d6a45, s: 0xcdb98a, r: 0xe0cfa0 },
    neon: { name: 'Neon', lvl: 8, m: 0x0b1a2a, p: 0x00c8e0, s: 0xff2bd0, r: 0x66fff2 },
    ice: { name: 'Buz', lvl: 12, m: 0x6e8fb0, p: 0x9ec9ee, s: 0xe8f6ff, r: 0xcfe9ff },
    blood: { name: 'Qan', lvl: 16, m: 0x4a0b0b, p: 0x8a1010, s: 0xd9a0a0, r: 0xd05050 },
    gold: { name: 'Qızıl', lvl: 22, m: 0xb8860b, p: 0x8a6508, s: 0xffd24a, r: 0xffe27a },
    carbon: { name: 'Karbon', lvl: 30, m: 0x0d0d0f, p: 0x141416, s: 0x4a4c52, r: 0xff3a3a }
  };
  var ATTS = {
    none: { name: 'Yoxdur', lvl: 1, d: 'Aksesuarsız' },
    grip: { name: 'Tutacaq', lvl: 2, d: 'Geri təpmə −30%, sapma −15%' },
    mag: { name: 'Uzun maqazin', lvl: 5, d: 'Maqazin +40%' },
    laser: { name: 'Lazer', lvl: 9, d: 'Qucaqdan atəşdə sapma −25%' }
  };
  var QPOOL_D = [
    { id: 'd_kills', t: '10 oyunçu və ya bot öldür', s: 'kills', g: 10, xp: 150 },
    { id: 'd_head', t: '3 baş atışı et', s: 'heads', g: 3, xp: 150 },
    { id: 'd_zomb', t: '25 zombi öldür', s: 'zkills', g: 25, xp: 150 },
    { id: 'd_wave', t: 'Zombi rejimində 4-cü mərhələyə çat', s: 'wavemax', g: 4, xp: 200, max: 1 },
    { id: 'd_loot', t: '8 əşya topla', s: 'loot', g: 8, xp: 100 },
    { id: 'd_play', t: '3 matç tamamla', s: 'matches', g: 3, xp: 100 },
    { id: 'd_top3', t: 'Battle Royale-də ilk 3-ə düş', s: 'brtop3', g: 1, xp: 250 },
    { id: 'd_car', t: 'Maşına min (3 dəfə)', s: 'drive', g: 3, xp: 80 }
  ];
  var QPOOL_W = [
    { id: 'w_kills', t: '60 oyunçu və ya bot öldür', s: 'kills', g: 60, xp: 600 },
    { id: 'w_zomb', t: '150 zombi öldür', s: 'zkills', g: 150, xp: 600 },
    { id: 'w_win', t: '2 matç qazan', s: 'wins', g: 2, xp: 700 },
    { id: 'w_head', t: '20 baş atışı et', s: 'heads', g: 20, xp: 500 },
    { id: 'w_wave', t: 'Zombi rejimində 10-cu mərhələyə çat', s: 'wavemax', g: 10, xp: 800, max: 1 },
    { id: 'w_play', t: '15 matç tamamla', s: 'matches', g: 15, xp: 500 }
  ];
  var PROG = null;
  function hashStr(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function dayKey() { var d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function weekKey() { var d = new Date(); var t = new Date(d.getFullYear(), d.getMonth(), d.getDate()); t.setDate(t.getDate() + 4 - (t.getDay() || 7)); var y0 = new Date(t.getFullYear(), 0, 1); return t.getFullYear() + '-W' + Math.ceil(((t - y0) / 86400000 + 1) / 7); }
  function pickQuests(pool, key, n) {
    var h = hashStr(key), arr = pool.slice(), out = [];
    while (out.length < n && arr.length) { h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; out.push(arr.splice(h % arr.length, 1)[0]); }
    return out.map(function (q) { return { id: q.id, p: 0, done: false }; });
  }
  function qdef(id) { for (var i = 0; i < QPOOL_D.length; i++) if (QPOOL_D[i].id === id) return QPOOL_D[i]; for (var j = 0; j < QPOOL_W.length; j++) if (QPOOL_W[j].id === id) return QPOOL_W[j]; return null; }
  function progLoad() {
    var p = null;
    try { p = JSON.parse(store.get('arena-prog') || 'null'); } catch (e) {}
    if (!p || typeof p !== 'object') p = {};
    p.xp = Math.max(0, p.xp | 0);
    p.skin = SKINS[p.skin] ? p.skin : 'default';
    p.att = ATTS[p.att] ? p.att : 'none';
    var dk = dayKey(), wk = weekKey();
    if (!p.daily || p.daily.key !== dk) p.daily = { key: dk, q: pickQuests(QPOOL_D, 'D' + dk, 3) };
    if (!p.weekly || p.weekly.key !== wk) p.weekly = { key: wk, q: pickQuests(QPOOL_W, 'W' + wk, 3) };
    PROG = p;
  }
  function progSave() { try { store.set('arena-prog', JSON.stringify(PROG)); } catch (e) {} accPush(); }
  function levelOf(xp) {
    var L = 1, need = 120;
    while (L < MAX_LEVEL && xp >= need) { xp -= need; L++; need = 120 + 40 * (L - 1); }
    return { level: L, into: L >= MAX_LEVEL ? 1 : xp, need: L >= MAX_LEVEL ? 1 : need };
  }
  function rankName(level) { var n = RANKS[0][1]; for (var i = 0; i < RANKS.length; i++) if (level >= RANKS[i][0]) n = RANKS[i][1]; return n; }
  function toast(text, cls) {
    var box = $('toasts');
    if (!box) return;
    var d = document.createElement('div');
    d.className = 'toast ' + (cls || '');
    d.textContent = text;
    box.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 3600);
    while (box.children.length > 4) box.removeChild(box.firstChild);
  }
  var xpPending = 0, xpTimer = 0;
  function grantXP(n, why, silent) {
    if (!PROG || n <= 0) return;
    var before = levelOf(PROG.xp).level;
    PROG.xp += n;
    var after = levelOf(PROG.xp).level;
    progSave();
    if (!silent) {
      xpPending += n;
      clearTimeout(xpTimer);
      xpTimer = setTimeout(function () { toast('+' + xpPending + ' XP' + (why ? ' · ' + why : ''), 'xp'); xpPending = 0; }, 700);
    }
    if (after > before) {
      toast('SƏVİYYƏ ' + after + ' · ' + rankName(after), 'lvl');
      try { tone(660, 0.18, 0.2, 'triangle'); setTimeout(function () { tone(880, 0.25, 0.2, 'triangle'); }, 160); } catch (e) {}
      var un = [];
      Object.keys(SKINS).forEach(function (k) { if (SKINS[k].lvl > before && SKINS[k].lvl <= after) un.push('dəri: ' + SKINS[k].name); });
      Object.keys(ATTS).forEach(function (k) { if (ATTS[k].lvl > before && ATTS[k].lvl <= after) un.push('aksesuar: ' + ATTS[k].name); });
      if (un.length) toast('Yeni açıldı → ' + un.join(', '), 'lvl');
    }
    renderRankLine();
  }
  function progStat(name, n) {
    if (!PROG) return;
    n = n == null ? 1 : n;
    [PROG.daily, PROG.weekly].forEach(function (grp) {
      grp.q.forEach(function (q) {
        var d = qdef(q.id);
        if (!d || q.done || d.s !== name) return;
        q.p = d.max ? Math.max(q.p, n) : q.p + n;
        if (q.p >= d.g) { q.p = d.g; q.done = true; progSave(); toast('Tapşırıq tamamlandı: ' + d.t + ' (+' + d.xp + ' XP)', 'quest'); grantXP(d.xp, '', true); }
      });
    });
    progSave();
  }
  function renderRankLine() {
    if (!PROG) return;
    var lv = levelOf(PROG.xp), el = $('rankline');
    if (!el) return;
    el.innerHTML = '<b>' + rankName(lv.level) + '</b> · Səviyyə ' + lv.level + '<i><u style="width:' + Math.round(100 * lv.into / lv.need) + '%"></u></i><small>' + (lv.level >= MAX_LEVEL ? 'Maksimum səviyyə' : lv.into + ' / ' + lv.need + ' XP') + '</small>';
  }
  /* dəri: baxış modelinin materiallarını rənglə */
  function applySkin(id) {
    var s = SKINS[id] || SKINS.default;
    try { VM.metal.color.setHex(s.m); VM.poly.color.setHex(s.p); VM.steel.color.setHex(s.s); VM.rail.color.setHex(s.r); } catch (e) {}
  }
  var remoteSkinMats = {};
  function remoteSkinMat(id) {
    var s = SKINS[id];
    if (!s || id === 'default') return null;
    return remoteSkinMats[id] || (remoteSkinMats[id] = ph(s.p, s.s, 80));
  }
  function applyRemoteSkin(r, id) {
    if (r.skKey === id || !r.gunParts) return;
    r.skKey = id;
    var m = remoteSkinMat(id) || AVM.gear;
    r.gunParts.forEach(function (p) { p.material = m; });
  }
  function attOf() { return PROG ? PROG.att : 'none'; }
  function renderProg(tab) {
    var el = $('prog-body');
    if (!el || !PROG) return;
    tab = tab || 'q';
    var h = '', lv = levelOf(PROG.xp);
    ['q', 's'].forEach(function (t) { });
    h += '<div class="ptabs"><button type="button" data-t="q" class="' + (tab === 'q' ? 'on' : '') + '">Tapşırıqlar</button><button type="button" data-t="s" class="' + (tab === 's' ? 'on' : '') + '">Dəri və aksesuar</button></div>';
    if (tab === 'q') {
      var block = function (title, grp) {
        var s = '<h3>' + title + '</h3>';
        grp.q.forEach(function (q) {
          var d = qdef(q.id); if (!d) return;
          s += '<div class="q' + (q.done ? ' done' : '') + '"><span>' + esc(d.t) + '</span><em>' + (q.done ? '✓ ' : '') + q.p + ' / ' + d.g + ' · ' + d.xp + ' XP</em><i><u style="width:' + Math.round(100 * q.p / d.g) + '%"></u></i></div>';
        });
        return s;
      };
      h += block('Gündəlik (hər gün yenilənir)', PROG.daily) + block('Həftəlik (hər həftə yenilənir)', PROG.weekly);
      h += '<p class="hint">XP: öldürmə +10, baş atışı +5, zombi +4, boss +50, mərhələ +10…+60, matç sonu +20, qələbə +100. Tapşırıqlar bu cihazda saxlanılır.</p>';
    } else {
      h += '<h3>Silah dərisi</h3><div class="grid">';
      Object.keys(SKINS).forEach(function (k) {
        var s = SKINS[k], locked = lv.level < s.lvl;
        var sw = '#' + ('000000' + s.p.toString(16)).slice(-6), sw2 = '#' + ('000000' + s.s.toString(16)).slice(-6);
        h += '<button type="button" data-sk="' + k + '" class="opt' + (PROG.skin === k ? ' on' : '') + (locked ? ' lock' : '') + '"' + (locked ? ' disabled' : '') + '><b style="background:linear-gradient(90deg,' + sw + ' 50%,' + sw2 + ' 50%)"></b>' + s.name + '<small>' + (locked ? 'Səviyyə ' + s.lvl : 'Açıqdır') + '</small></button>';
      });
      h += '</div><h3>Aksesuar (bütün silahlara tətbiq olunur)</h3><div class="grid">';
      Object.keys(ATTS).forEach(function (k) {
        var a = ATTS[k], locked = lv.level < a.lvl;
        h += '<button type="button" data-at="' + k + '" class="opt' + (PROG.att === k ? ' on' : '') + (locked ? ' lock' : '') + '"' + (locked ? ' disabled' : '') + '>' + a.name + '<small>' + (locked ? 'Səviyyə ' + a.lvl : a.d) + '</small></button>';
      });
      h += '</div><p class="hint">Dəri və aksesuar oyuna girəndə tətbiq olunur. Dərini digər oyunçular da görür.</p>';
    }
    el.innerHTML = h;
    $('prog-rank').innerHTML = '<b>' + rankName(lv.level) + '</b> · Səviyyə ' + lv.level + '<i><u style="width:' + Math.round(100 * lv.into / lv.need) + '%"></u></i>';
  }
  function openProg() { $('prog').hidden = false; renderProg('q'); }
  progLoad();
  window.__prog = { stat: progStat, grant: grantXP, get: function () { return PROG; }, level: levelOf };
  applySkin(PROG.skin);
  setTimeout(renderRankLine, 0);
  $('open-prog').addEventListener('click', openProg);
  $('prog-close').addEventListener('click', function () { $('prog').hidden = true; });
  $('prog-body').addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('button') : e.target;
    if (!t) return;
    if (t.dataset.t) renderProg(t.dataset.t);
    else if (t.dataset.sk) { PROG.skin = t.dataset.sk; progSave(); applySkin(PROG.skin); renderProg('s'); }
    else if (t.dataset.at) { PROG.att = t.dataset.at; progSave(); renderProg('s'); }
  });


  /* ======================= Hesab, susdurma, şikayət ======================= */
  var ACCT = null;
  try { ACCT = JSON.parse(store.get('arena-acc', 'null')); } catch (e) {}
  if (!ACCT || !ACCT.tok) ACCT = null;
  var MUTED = {};
  try { (JSON.parse(store.get('arena-muted', '[]')) || []).forEach(function (n) { MUTED[n] = 1; }); } catch (e) {}
  function accApi(op, extra, cb) {
    var o = { op: op }, k;
    for (k in extra) o[k] = extra[k];
    try {
      fetch('/api/acc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) }).then(function (r) {
        return r.json().then(function (j) { cb(r.status, j); }, function () { cb(r.status, { err: 'Server xətası' }); });
      }, function () { cb(0, { err: 'Serverə qoşulmaq alınmadı' }); });
    } catch (e) { cb(0, { err: 'Serverə qoşulmaq alınmadı' }); }
  }
  function accMsg(t, cls) { var m = $('acc-msg'); m.textContent = t || ''; m.className = 'hint' + (cls ? ' ' + cls : ''); }
  function accUI() {
    $('acc-out').hidden = !!ACCT; $('acc-in').hidden = !ACCT;
    if (ACCT) { $('acc-who').textContent = ACCT.name; $('name').value = ACCT.name; $('name').readOnly = true; $('open-acc').textContent = 'Hesab: ' + ACCT.name; }
    else { $('name').readOnly = false; $('open-acc').textContent = 'Hesab · giriş'; }
  }
  function accSet(tok, name) { ACCT = { tok: tok, name: name }; store.set('arena-acc', JSON.stringify(ACCT)); accUI(); }
  function accDrop(why) { ACCT = null; store.set('arena-acc', 'null'); accUI(); if (why) toast(why); }
  function accMerge(sp) {
    if (sp && typeof sp.xp === 'number' && sp.xp > ((PROG && PROG.xp) || 0)) {
      PROG = sp; try { store.set('arena-prog', JSON.stringify(PROG)); } catch (e) {}
      if (typeof applySkin === 'function') applySkin(PROG.skin);
      if (typeof renderRankLine === 'function') renderRankLine();
      return true;
    }
    return false;
  }
  var accPushT = 0;
  function accPush() {
    if (!ACCT) return;
    clearTimeout(accPushT);
    accPushT = setTimeout(function () {
      if (!ACCT) return;
      var sentXp = PROG.xp;
      accApi('save', { tok: ACCT.tok, prog: PROG }, function (s, j) {
        if (j && j.gone) { accDrop('Sessiya bitdi. Hesaba yenidən daxil ol.'); return; }
        if (j && j.ok && typeof j.xp === 'number' && j.xp !== sentXp) { // server XP-ni yoxlayır və gerçək dəyəri qaytarır
          PROG.xp = j.xp + (PROG.xp - sentXp);
          try { store.set('arena-prog', JSON.stringify(PROG)); } catch (e) {}
          if (typeof renderRankLine === 'function') renderRankLine();
          if (j.xp < sentXp) toast('XP serverdə yoxlanıb və düzəldildi');
        }
      });
    }, 4000);
  }
  function accDone(s, j, fresh) {
    if (!j || !j.ok) { accMsg((j && j.err) || 'Xəta', 'bad'); $('acc-login').disabled = $('acc-reg').disabled = false; return; }
    accSet(j.tok, j.name);
    if (j.rc) showRc(j.rc);
    var took = accMerge(j.prog);
    accMsg(fresh ? 'Hesab açıldı. Mövcud irəliləyişin hesaba yazıldı.' : took ? 'Daxil oldun. Hesabdakı irəliləyiş yükləndi.' : 'Daxil oldun.', 'good');
    if (!took) accPush();
    $('acc-pass').value = '';
    $('acc-login').disabled = $('acc-reg').disabled = false;
  }
  function showRc(code) { $('acc-rc').hidden = false; $('acc-rc-code').textContent = code; }
  $('acc-rc-copy').addEventListener('click', function () {
    var code = $('acc-rc-code').textContent;
    try { navigator.clipboard.writeText(code).then(function () { accMsg('Bərpa kodu kopyalandı.', 'good'); }, function () { accMsg('Kodu əl ilə kopyala.', ''); }); } catch (e) { accMsg('Kodu əl ilə kopyala.', ''); }
  });
  $('acc-forgot').addEventListener('click', function () { $('acc-reset').hidden = !$('acc-reset').hidden; $('rs-name').value = $('acc-name').value; });
  $('rs-go').addEventListener('click', function () {
    accMsg('...');
    accApi('reset', { name: $('rs-name').value, rcode: $('rs-code').value, pass: $('rs-pass').value }, function (s, j) {
      $('rs-pass').value = ''; $('rs-code').value = '';
      accDone(s, j, false);
      if (j && j.ok) { $('acc-reset').hidden = true; accMsg('Parol dəyişdi. Yeni bərpa kodunu saxla!', 'good'); }
    });
  });
  $('acc-newrc').addEventListener('click', function () {
    if (!ACCT) return;
    accApi('newrc', { tok: ACCT.tok }, function (s, j) { if (j && j.ok) { showRc(j.rc); accMsg('Yeni bərpa kodu yaradıldı, köhnəsi etibarsızdır.', 'good'); } else accMsg((j && j.err) || 'Xəta', 'bad'); });
  });
  $('acc-login').addEventListener('click', function () {
    accMsg('...'); $('acc-login').disabled = $('acc-reg').disabled = true;
    accApi('login', { name: $('acc-name').value, pass: $('acc-pass').value }, function (s, j) { accDone(s, j, false); });
  });
  $('acc-reg').addEventListener('click', function () {
    accMsg('...'); $('acc-login').disabled = $('acc-reg').disabled = true;
    accApi('reg', { name: $('acc-name').value, pass: $('acc-pass').value }, function (s, j) { accDone(s, j, true); });
  });
  $('acc-logout').addEventListener('click', function () {
    var t = ACCT && ACCT.tok;
    if (t) accApi('logout', { tok: t }, function () {});
    accDrop(); accMsg('Çıxdın.', '');
  });
  $('open-acc').addEventListener('click', function () { accUI(); accMsg(''); $('acc-rc').hidden = true; $('acc').hidden = false; });
  $('acc-close').addEventListener('click', function () { $('acc').hidden = true; });
  $('acc-copy').addEventListener('click', function () {
    var code = 'ARENA1.' + btoa(unescape(encodeURIComponent(JSON.stringify(PROG))));
    $('acc-code').value = code;
    try { navigator.clipboard.writeText(code).then(function () { accMsg('Kod kopyalandı. Təhlükəsiz yerdə saxla.', 'good'); }, function () { accMsg('Kodu yuxarıdakı xanadan əl ilə kopyala.', ''); }); }
    catch (e) { accMsg('Kodu xanadan əl ilə kopyala.', ''); }
    $('acc-code').select();
  });
  $('acc-import').addEventListener('click', function () {
    var v = ($('acc-code').value || '').trim();
    try {
      if (v.indexOf('ARENA1.') !== 0) throw 0;
      var o = JSON.parse(decodeURIComponent(escape(atob(v.slice(7)))));
      if (!o || typeof o.xp !== 'number' || o.xp < 0) throw 0;
      PROG = o; progSave(); progLoad(); applySkin(PROG.skin); renderRankLine();
      accMsg('Kod yükləndi. Səviyyə: ' + levelOf(PROG.xp).level, 'good');
    } catch (e) { accMsg('Kod səhvdir.', 'bad'); }
  });
  if (ACCT) {
    accUI();
    accApi('load', { tok: ACCT.tok }, function (s, j) {
      if (j && j.ok) { accMerge(j.prog); if (!j.prog) accPush(); if (!j.hasRc) toast('Hesabın bərpa kodu yoxdur: Hesab bölməsində yarat'); }
      else if (j && j.gone) accDrop('Hesab serverdə tapılmadı (server sıfırlanmış ola bilər). Yenidən daxil ol və ya yeni hesab aç, irəliləyişin bu cihazda saxlanıb.');
    });
  }
  /* oyunçular siyahısı: sus / şikayət */
  function renderPlist() {
    var h = '';
    roster.forEach(function (r, id) {
      if (id === me.id) return;
      var nm = String(r.name || '?'), muted = MUTED[nm.toLowerCase()];
      h += '<div class="prow"><b>' + esc(nm) + '</b><span><button type="button" data-m="' + id + '">' + (muted ? 'Səsi aç' : 'Sus') + '</button><button type="button" class="rep" data-r="' + id + '">Şikayət</button></span></div>';
    });
    $('plist-body').innerHTML = h || '<p class="hint">Otaqda başqa oyunçu yoxdur.</p>';
  }
  function openPlist() { renderPlist(); $('plist').hidden = false; }
  $('plist-body').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('button') : null;
    if (!b) return;
    if (b.dataset.m) {
      var r = roster.get(+b.dataset.m); if (!r) return;
      var k = String(r.name).toLowerCase();
      if (MUTED[k]) delete MUTED[k]; else MUTED[k] = 1;
      store.set('arena-muted', JSON.stringify(Object.keys(MUTED)));
      renderPlist();
    } else if (b.dataset.r) {
      send({ t: 'report', id: +b.dataset.r });
      b.disabled = true; b.textContent = 'Göndərildi';
    }
  });
  $('plist-close').addEventListener('click', function (e) { e.stopPropagation(); $('plist').hidden = true; });
  $('pause-plist').addEventListener('click', function (e) { e.stopPropagation(); openPlist(); });
  function tapBtn(id, fn) {
    var el = $(id);
    el.addEventListener('touchstart', function (e) { if (document.body.classList.contains('editing')) return; e.preventDefault(); e.stopPropagation(); fn(); }, { passive: false });
    el.addEventListener('click', function (e) { if (document.body.classList.contains('editing')) return; e.stopPropagation(); fn(); });
  }
  tapBtn('tu', openPlist);
  tapBtn('tx', function () { if (joined) openChat(); });

  /* ======================= Xəritə (mini + böyük) ======================= */
  var miniEl = $('mini'), miniG = miniEl.getContext('2d'), miniBase = null, miniBaseId = '', bigMap = false;
  function miniBuild(map) {
    var N = 640, K = N / (map.half * 2), cv = document.createElement('canvas');
    cv.width = cv.height = N;
    var g = cv.getContext('2d');
    g.fillStyle = curMapId === 'island' ? '#6b8a4a' : curMapId === 'town' ? '#4a5148' : '#3d4a44';
    g.fillRect(0, 0, N, N);
    map.boxes.forEach(function (b) {
      g.fillStyle = b.wall ? '#c9c2b0' : b.h > 3.5 ? '#8a7d6a' : '#a89a80';
      g.fillRect((b.cx - b.w / 2 + map.half) * K, (b.cz - b.d / 2 + map.half) * K, Math.max(1.5, b.w * K), Math.max(1.5, b.d * K));
    });
    miniBase = cv; miniBaseId = curMapId;
  }
  function miniDraw() {
    var map = curMap;
    if (!joined || !map || !(map.loot || mode === 'zombie')) return;
    if (miniBaseId !== curMapId || !miniBase) miniBuild(map);
    var W2 = miniEl.width, g = miniG, half = map.half;
    g.clearRect(0, 0, W2, W2);
    g.save();
    if (!bigMap) {
      // kiçik radar: oyunçu mərkəzdə, baxış istiqaməti yuxarı
      var R = 60, sc = W2 / (R * 2);
      g.beginPath(); g.arc(W2 / 2, W2 / 2, W2 / 2, 0, Math.PI * 2); g.clip();
      g.translate(W2 / 2, W2 / 2); g.rotate(me.yaw); g.scale(sc, sc); g.translate(-me.x, -me.z);
    } else {
      var s2 = W2 / (half * 2);
      g.scale(s2, s2); g.translate(half, half);
    }
    var pxu = bigMap ? (half * 2) / W2 : 1 / (W2 / 120);
    g.drawImage(miniBase, -half, -half, half * 2, half * 2);
    var dot = function (x, z, col, r) { g.fillStyle = col; g.beginPath(); g.arc(x, z, r * pxu, 0, 7); g.fill(); };
    var zb = mode === 'br' && meta && meta.br;
    if (zb) {
      g.save();
      g.beginPath(); g.rect(-half * 3, -half * 3, half * 6, half * 6); g.arc(zb[2], zb[3], Math.max(0.5, zb[4]), 0, Math.PI * 2, true);
      g.fillStyle = 'rgba(255,40,40,0.32)'; g.fill('evenodd');
      g.lineWidth = 2 * pxu; g.strokeStyle = '#ff5050'; g.beginPath(); g.arc(zb[2], zb[3], Math.max(0.5, zb[4]), 0, Math.PI * 2); g.stroke();
      if (zb[7] < zb[4] - 1) { g.strokeStyle = '#ffffff'; g.lineWidth = 1.6 * pxu; g.beginPath(); g.arc(zb[5], zb[6], zb[7], 0, Math.PI * 2); g.stroke(); }
      g.restore();
    }
    cars.forEach(function (o) { if (o.m) dot(o.m.position.x, o.m.position.z, '#7ec8ff', 4); });
    remotes.forEach(function (r) {
      if (!r.alive || !r.group) return;
      var z = r.zt != null;
      if (mode === 'br' && !z) return;
      if (!z && mode !== 'coop' && mode !== 'zombie' && !bigMap) return;
      dot(r.group.position.x, r.group.position.z, z ? (r.zt === 4 ? '#ff2a2a' : '#8dff6b') : '#4ea3ff', z ? (r.zt === 4 ? 6 : 3.2) : 4);
    });
    g.restore();
    // oyunçu oxu
    g.save();
    if (bigMap) { var s3 = W2 / (half * 2); g.translate((me.x + half) * s3, (me.z + half) * s3); g.rotate(-me.yaw + Math.PI); }
    else g.translate(W2 / 2, W2 / 2);
    g.fillStyle = '#ffd23f'; g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -11); g.lineTo(8, 9); g.lineTo(0, 5); g.lineTo(-8, 9); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }
  var miniT = 0;
  setInterval(function () { if (!document.hidden) guard('mini', miniDraw); }, 150);
  function toggleBigMap() {
    bigMap = !bigMap;
    document.body.classList.toggle('bigmap', bigMap);
  }
  miniEl.addEventListener('click', function (e) { e.stopPropagation(); toggleBigMap(); });
  miniEl.addEventListener('touchstart', function (e) { e.preventDefault(); e.stopPropagation(); toggleBigMap(); }, { passive: false });
  function toMenu() { try { document.exitPointerLock(); } catch (e) {} try { if (document.exitFullscreen && document.fullscreenElement) document.exitFullscreen(); } catch (e) {} if (ws) { try { send({ t: 'bye' }); } catch (e) {} ws.onclose = null; try { ws.close(); } catch (e) {} } location.reload(); }
  ['pause-menu', 's-menu'].forEach(function (id) { $(id).addEventListener('click', function (e) { e.stopPropagation(); toMenu(); }); });
  $('s-close').addEventListener('click', closeSettings);
  $('open-settings').addEventListener('click', openSettings);
  $('pause-settings').addEventListener('click', function (e) { e.stopPropagation(); openSettings(); });
  $('gear').addEventListener('click', openSettings);
  $('gear').addEventListener('touchstart', function (e) { e.preventDefault(); e.stopPropagation(); openSettings(); }, { passive: false });
  document.addEventListener('keydown', function (e) { if (e.code === 'Escape' && !$('settings').hidden) closeSettings(); });

  /* ======================= Lobbi ======================= */
  $('name').value = store.get('arena-name', 'Oyunçu' + (100 + Math.floor(Math.random() * 900)));
  $('sens').value = sens;
  $('fs').checked = store.get('arena-fs', '1') === '1';
  $('fs').addEventListener('change', function () { store.set('arena-fs', $('fs').checked ? '1' : '0'); });
  $('sens').addEventListener('input', function () { setSens(parseFloat($('sens').value) || 1); });
  try {
    var q = new URLSearchParams(location.search).get('room');
    if (q) $('room').value = q.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  } catch (e) {}
  $('room').addEventListener('input', function () {
    this.value = this.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  });
  $('form').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('name').value.trim() || 'Oyunçu';
    store.set('arena-name', name);
    var start = function () {
      $('err').textContent = '';
      $('go').disabled = true;
      audio();
      goFullscreen();
      lockPointer();
      connect(name, $('room').value, $('mode').value, $('map').value);
    };
    if (store.get('arena-tut', '0') !== '1') showTut(start); else start();
  });
  $('reload').addEventListener('click', function () { location.reload(); });
  function copyInvite(e) {
    if (e) e.stopPropagation();
    var link = location.origin + '/?room=' + roomCode;
    var done = function () { addFeed('Dəvət linki kopyalandı'); $('invlink').textContent = 'Kopyalandı: ' + link; };
    var manual = function () { $('invlink').textContent = 'Linki əl ilə kopyalayın: ' + link; };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(done, manual);
    else manual();
  }
  $('info').addEventListener('click', copyInvite);
  $('invite').addEventListener('click', copyInvite);
})();
