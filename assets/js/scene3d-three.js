/* 硅上微光 · 3D 场景 / 数字孪生 Three.js PBR 渲染层
 * 保留 scene3d.js 的数据模型与 Canvas2D 回退，把渲染升级为：
 * - WebGL 透视相机 / 深度测试 / PCF 软阴影 / ACES 色调映射
 * - PBR 材质、程序化窗格立面、发光体、状态光环、三维标注 Sprite
 * - Orbit-like 相机旋转、缩放、平移、拾取与选中高亮
 * - 画布仍为 2D（离屏 WebGL 渲染后合成），兼容导出 PNG、无 WebGL 自动回退
 */
(function () {
  'use strict';
  var eng = window.MGScene3D;
  if (!eng) return;
  var oldRender = eng.render;
  var oldPick = eng.pick;
  if (!window.THREE || typeof WeakMap === 'undefined') {
    eng.ENGINE = 'canvas2d';
    return;
  }
  // 自动化/无头环境可能缺少可用 GPU 着色器（WebGL 上下文丢失会连带清空页面画布）；
  // 默认在 webdriver 环境使用 Canvas2D，真实浏览器仍启用 WebGL；可用 MG_FORCE_WEBGL=true 强制开启。
  if (navigator && navigator.webdriver && window.MG_FORCE_WEBGL !== true) {
    eng.ENGINE = 'canvas2d';
    return;
  }
  var THREE = window.THREE;
  var STATES = new WeakMap();
  var facadeCache = null;
  var glowCache = {};
  var STATUS_COLORS = eng.STATUS_COLORS;
  var STATUS_LABELS = eng.STATUS_LABELS;
  var TYPE_LABELS = eng.TYPE_LABELS;

  function num(v, d) { var n = Number(v); return isFinite(n) ? n : (Number(d) || 0); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function parseColor(c, fallback) { try { return new THREE.Color(/^#[0-9a-fA-F]{6}$/.test(String(c || '')) ? c : (fallback || '#64748b')); } catch (e) { return new THREE.Color(fallback || '#64748b'); } }
  function gradientTexture(top, bottom) {
    var c = document.createElement('canvas'); c.width = 16; c.height = 256;
    var ctx = c.getContext('2d'); var g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, top); g.addColorStop(0.55, bottom); g.addColorStop(1, '#030712');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 16, 256);
    var t = new THREE.CanvasTexture(c); if ('encoding' in t) t.encoding = THREE.sRGBEncoding; return t;
  }
  function glowTexture(color) {
    var key = String(color || '#38bdf8');
    if (glowCache[key]) return glowCache[key];
    var c = document.createElement('canvas'); c.width = 128; c.height = 128; var ctx = c.getContext('2d');
    var g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.22, key); g.addColorStop(0.55, key); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    var t = new THREE.CanvasTexture(c); glowCache[key] = t; return t;
  }
  function facadeTexture() {
    if (facadeCache) return facadeCache;
    var c = document.createElement('canvas'); c.width = 256; c.height = 512; var ctx = c.getContext('2d'); ctx.scale(2, 2);
    ctx.fillStyle = '#8796ad'; ctx.fillRect(0, 0, 128, 256);
    var g = ctx.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, 'rgba(255,255,255,.18)'); g.addColorStop(1, 'rgba(0,0,0,.28)'); ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 256);
    for (var row = 0; row < 11; row++) {
      var y = 14 + row * 22;
      ctx.fillStyle = 'rgba(10,20,35,.35)'; ctx.fillRect(0, y + 15, 128, 2);
      for (var col = 0; col < 7; col++) {
        var lit = ((row * 13 + col * 7) % 9) < 3;
        ctx.fillStyle = lit ? 'rgba(255,225,140,.92)' : 'rgba(26,48,78,.72)';
        ctx.fillRect(6 + col * 18, y, 12, 12);
        ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(6 + col * 18, y, 12, 2);
      }
    }
    ctx.strokeStyle = 'rgba(220,235,255,.22)'; ctx.lineWidth = 2; ctx.strokeRect(1, 1, 126, 254);
    var t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; if ('encoding' in t) t.encoding = THREE.sRGBEncoding;
    facadeCache = t; return t;
  }
  function labelTexture(o) {
    var c = document.createElement('canvas'); c.width = 768; c.height = 208; var ctx = c.getContext('2d'); ctx.scale(2, 2);
    var text = String((o.type === 'label' ? (o.text || o.name) : o.name) || '').slice(0, 26);
    var keys = o.metrics && typeof o.metrics === 'object' ? Object.keys(o.metrics) : [];
    var sub = keys.length ? (keys.slice(0, 2).map(function (k) { return k + ' ' + String(o.metrics[k]); }).join(' · ')) : (STATUS_LABELS[o.status] || '');
    ctx.clearRect(0, 0, 384, 104);
    ctx.fillStyle = 'rgba(6,14,28,.86)';
    ctx.strokeStyle = o.id && o.status ? (STATUS_COLORS[o.status] || 'rgba(125,211,252,.8)') : 'rgba(125,211,252,.55)';
    ctx.lineWidth = 3;
    roundRect(ctx, 8, 8, 368, 88, 16); ctx.fill(); ctx.stroke();
    if (STATUS_COLORS[o.status]) {
      ctx.fillStyle = STATUS_COLORS[o.status]; ctx.beginPath(); ctx.arc(34, 36, 8, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#f1f8ff'; ctx.font = '600 26px system-ui,-apple-system,"Noto Sans SC",sans-serif'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 52, 38, 308);
    if (sub) { ctx.fillStyle = 'rgba(164,204,246,.92)'; ctx.font = '20px system-ui,sans-serif'; ctx.fillText(sub.slice(0, 28), 52, 74, 308); }
    var t = new THREE.CanvasTexture(c); if ('encoding' in t) t.encoding = THREE.sRGBEncoding; t.needsUpdate = true; return t;
  }
  function roundRect(ctx, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

  function createState(canvas) {
    try {
      var W = canvas.width || 960, H = canvas.height || 540;
      var off = document.createElement('canvas'); off.width = W; off.height = H;
      var renderer = new THREE.WebGLRenderer({ canvas: off, antialias: true, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
      renderer.setPixelRatio(1); renderer.setSize(W, H, false);
      renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      if ('outputEncoding' in renderer) renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.06;
      var scene = new THREE.Scene();
      var camera = new THREE.PerspectiveCamera(42, W / H, 0.2, 3000);
      var st = { off: off, renderer: renderer, scene: scene, camera: camera, W: W, H: H, nodes: [], pickables: [], builtSig: '', disposal: [], labelSprites: [], contextLost: false, shaderError: false, canvas: null, lastScene: null, lastCamera: null, lastTime: 0, lastOpts: null };
      try { renderer.debug.checkShaderErrors = true; renderer.debug.onShaderError = function () { st.shaderError = true; }; } catch (e) {}
      st.events = [];
      off.addEventListener('webglcontextlost', function (ev) {
        try { ev.preventDefault(); } catch (e) {}
        if (st.disposed) return;
        st.contextLost = true; st.events.push('lost');
        try { if (st.canvas && st.lastScene) { oldRender(st.canvas, st.lastScene, st.lastCamera, st.lastTime, st.lastOpts); st.events.push('fallback-drawn'); } } catch (e) { st.events.push('fallback-err:' + String(e && e.message)); }
      }, false);
      return st;
    } catch (e) { return null; }
  }
  function getState(canvas) {
    if (!canvas) return null;
    if (STATES.has(canvas)) return STATES.get(canvas);
    var st = createState(canvas); STATES.set(canvas, st); return st;
  }
  function disposeState(st) {
    for (var i = 0; i < st.disposal.length; i++) { try { st.disposal[i].dispose(); } catch (e) {} }
    st.disposal = []; st.nodes = []; st.pickables = []; st.labelSprites = [];
  }
  function track(st, item) { if (item && item.dispose) st.disposal.push(item); return item; }

  function buildSceneSignature(scene) {
    return JSON.stringify({ theme: scene.theme, center: scene.center, distance: scene.distance, floor: scene.floor, grid: scene.grid, objects: scene.objects, animated: scene.animated });
  }
  function makeLights(st, scene) {
    var theme = eng.THEMES[scene.theme] || eng.THEMES.studio;
    var hemi = new THREE.HemisphereLight(parseColor(theme.top, '#cfe4ff'), parseColor(theme.bottom, '#0b1424'), scene.theme === 'cosmic' ? 0.7 : 0.95);
    st.scene.add(hemi);
    var dir = new THREE.DirectionalLight(0xfff6ea, scene.theme === 'cosmic' ? 1.65 : 1.9);
    var c = scene.center || [0, 0, 0];
    dir.position.set(c[0] + 26, c[1] + 42, c[2] + 22);
    dir.castShadow = true;
    var maxObj = 12;
    (scene.objects || []).forEach(function (o) { maxObj = Math.max(maxObj, Math.abs(num(o.x, 0) * 2), Math.abs(num(o.z, 0) * 2), num(o.radius, 0) * 2); });
    dir.shadow.mapSize.set(2048, 2048);
    var d = Math.min(160, Math.max(24, maxObj * 1.35));
    dir.shadow.camera.left = -d; dir.shadow.camera.right = d; dir.shadow.camera.top = d; dir.shadow.camera.bottom = -d;
    dir.shadow.camera.near = 1; dir.shadow.camera.far = 260; dir.shadow.bias = -0.0006;
    st.scene.add(dir);
    var fill = new THREE.DirectionalLight(0x5aa7ff, 0.55);
    fill.position.set(c[0] - 28, c[1] + 16, c[2] - 30);
    st.scene.add(fill);
    if (scene.theme === 'cosmic' || scene.theme === 'lunar') {
      var rim = new THREE.PointLight(0x7dd3fc, 0.55, 220); rim.position.set(c[0] - 30, c[1] + 12, c[2] + 26); st.scene.add(rim);
    }
    return { hemi: hemi, dir: dir, fill: fill };
  }
  function addStars(st, scene) {
    var count = scene.theme === 'cosmic' ? 700 : 360;
    var geo = new THREE.BufferGeometry(); var arr = new Float32Array(count * 3);
    for (var i = 0; i < count; i++) {
      var a = (Math.sin(i * 12.9898 + 3.1) * 43758.5453) % 1; var b = (Math.sin(i * 78.233 + 1.7) * 12543.125) % 1; var c = (Math.sin(i * 4.77 + 2.3) * 9917.13) % 1;
      var r = 160 + Math.abs(a) * 280; var theta = Math.abs(b) * Math.PI * 2; var phi = Math.acos(1 - 2 * Math.abs(c));
      arr[i * 3] = r * Math.sin(phi) * Math.cos(theta); arr[i * 3 + 1] = r * Math.cos(phi) * 0.8 + 20; arr[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    var mat = new THREE.PointsMaterial({ color: 0xdcecff, size: 1.6, sizeAttenuation: true, transparent: true, opacity: 0.82, depthWrite: false });
    track(st, geo); track(st, mat);
    st.scene.add(new THREE.Points(geo, mat));
  }
  function addGround(st, scene) {
    var theme = eng.THEMES[scene.theme] || eng.THEMES.studio;
    var maxExtent = Math.max(num(scene.floor, 0), 10);
    if (scene.theme !== 'cosmic') {
      (scene.objects || []).forEach(function (o) {
        if (o.type === 'path' || o.type === 'label') return;
        maxExtent = Math.max(maxExtent, Math.abs(num(o.x, 0)) + Math.max(num(o.w, 0), num(o.radius, 0), num(o.d, 0)) * 0.6 + 4, Math.abs(num(o.z, 0)) + Math.max(num(o.d, 0), num(o.radius, 0), num(o.w, 0)) * 0.6 + 4);
      });
      var radius = clamp(maxExtent * 1.35, 12, 120);
      var groundGeo = track(st, new THREE.CircleGeometry(radius, 72));
      var groundMat = track(st, new THREE.MeshStandardMaterial({ color: parseColor(theme.bottom, '#0b1424'), roughness: 0.82, metalness: 0.25 }));
      var ground = new THREE.Mesh(groundGeo, groundMat);
      ground.rotation.x = -Math.PI / 2; ground.position.y = num(scene.floor, 0) > 0 ? 0 : -0.02; ground.receiveShadow = true;
      st.scene.add(ground);
      var ringGeo = track(st, new THREE.RingGeometry(radius * 0.93, radius, 96));
      var ringMat = track(st, new THREE.MeshBasicMaterial({ color: parseColor('#38bdf8'), transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
      var ring = new THREE.Mesh(ringGeo, ringMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.015; st.scene.add(ring);
      // 内圈装饰光影，增强数字孪生空间层次
      var innerMat = track(st, new THREE.MeshBasicMaterial({ color: parseColor('#0ea5e9'), transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false }));
      var inner = new THREE.Mesh(track(st, new THREE.CircleGeometry(radius * 0.62, 64)), innerMat); inner.rotation.x = -Math.PI / 2; inner.position.y = 0.012; st.scene.add(inner);
    }
    if (scene.grid && num(scene.floor, 0) >= 0) {
      var size = clamp(maxExtent * 2, 16, 180);
      var grid = new THREE.GridHelper(size, Math.min(48, Math.max(8, Math.round(size / 2))), parseColor('#38bdf8'), parseColor(theme.grid, '#23405e'));
      grid.position.y = 0.025; grid.material.transparent = true; grid.material.opacity = 0.24; grid.material.depthWrite = false;
      track(st, grid.geometry); track(st, grid.material); st.scene.add(grid);
    }
  }
  function makeGlowSprite(st, color, scale, opacity) {
    var mat = track(st, new THREE.SpriteMaterial({ map: glowTexture(color), color: 0xffffff, transparent: true, opacity: opacity == null ? 0.75 : opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
    var s = new THREE.Sprite(mat); s.scale.set(scale, scale, 1); return s;
  }
  function addBox(st, o) {
    var geo = track(st, new THREE.BoxGeometry(o.w, o.h, o.d));
    var mat;
    var isBuilding = o.w >= 1.1 && o.d >= 1.1 && o.h >= 1.8;
    if (isBuilding) {
      var map = facadeTexture().clone(); map.needsUpdate = true; track(st, map);
      mat = track(st, new THREE.MeshStandardMaterial({ color: parseColor(o.color), map: map, roughness: 0.48, metalness: 0.34, emissive: parseColor(o.color, '#334155'), emissiveIntensity: 0.10, transparent: o.opacity < 1, opacity: o.opacity }));
      map.repeat.set(Math.max(1, Math.round(o.w / 2.1)), Math.max(1, Math.round(o.h / 2.5)));
    } else {
      mat = track(st, new THREE.MeshStandardMaterial({ color: parseColor(o.color), roughness: 0.42, metalness: 0.28, transparent: o.opacity < 1, opacity: o.opacity }));
    }
    var mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.objectId = o.id;
    var edgeMat = track(st, new THREE.LineBasicMaterial({ color: 0xdceeff, transparent: true, opacity: 0.16 }));
    var edges = new THREE.LineSegments(track(st, new THREE.EdgesGeometry(geo)), edgeMat); mesh.add(edges);
    return { mesh: mesh, material: mat, main: mesh };
  }
  function addCylinder(st, o) {
    var geo = track(st, new THREE.CylinderGeometry(o.radius, o.radius, o.height, 28, 1));
    var mat = track(st, new THREE.MeshStandardMaterial({ color: parseColor(o.color), roughness: 0.35, metalness: 0.46, transparent: o.opacity < 1, opacity: o.opacity }));
    var mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.objectId = o.id;
    var edges = new THREE.LineSegments(track(st, new THREE.EdgesGeometry(geo, 30)), track(st, new THREE.LineBasicMaterial({ color: 0xe6f3ff, transparent: true, opacity: 0.14 }))); mesh.add(edges);
    return { mesh: mesh, material: mat, main: mesh };
  }
  function addSphere(st, o) {
    var geo = track(st, new THREE.SphereGeometry(o.radius, 36, 24));
    var mat = track(st, new THREE.MeshStandardMaterial({ color: parseColor(o.color), roughness: 0.42, metalness: 0.28, emissive: parseColor(o.color, '#334155'), emissiveIntensity: 0.08 + num(o.glow, 0) * 0.55, transparent: o.opacity < 1, opacity: o.opacity }));
    var mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.objectId = o.id;
    var group = new THREE.Group(); group.add(mesh);
    if (num(o.glow, 0) > 0) { var glow = makeGlowSprite(st, o.color, o.radius * 7.5, 0.7); group.add(glow); var light = new THREE.PointLight(parseColor(o.color), 1.4, o.radius * 24); group.add(light); }
    return { mesh: group, material: mat, main: mesh };
  }
  function addRing(st, o) {
    var inner = clamp(num(o.inner, 0.55), 0.05, 0.95);
    var geo = track(st, new THREE.RingGeometry(o.radius * inner, o.radius, 80));
    var mat = track(st, new THREE.MeshBasicMaterial({ color: parseColor(o.color), transparent: true, opacity: clamp(num(o.opacity, 0.6), 0.05, 1), side: THREE.DoubleSide, depthWrite: false }));
    var mesh = new THREE.Mesh(geo, mat); mesh.rotation.x = o.vertical ? 0 : -Math.PI / 2; mesh.userData.objectId = o.id;
    return { mesh: mesh, material: mat, main: mesh };
  }
  function addPath(st, o) {
    var pts = (o.points && o.points.length ? o.points : o.route) || [];
    if (pts.length < 2) return null;
    var group = new THREE.Group(); var material;
    if (num(o.width, 0.2) <= 0.35) {
      var p3 = pts.map(function (p) { return new THREE.Vector3(num(p[0], 0) - num(o.x, 0), 0, num(p[1], 0) - num(o.z, 0)); });
      var lineGeo = track(st, new THREE.BufferGeometry().setFromPoints(p3));
      material = o.dashed ? track(st, new THREE.LineDashedMaterial({ color: parseColor(o.color), dashSize: 0.9, gapSize: 0.7, transparent: true, opacity: o.opacity })) : track(st, new THREE.LineBasicMaterial({ color: parseColor(o.color), transparent: true, opacity: o.opacity }));
      var line = new THREE.Line(lineGeo, material); if (o.dashed) line.computeLineDistances(); line.userData.objectId = o.id; group.add(line);
    } else {
      var half = num(o.width, 1) / 2, pos = [], idx = [];
      for (var i = 0; i < pts.length; i++) {
        var prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
        var tx = num(next[0], 0) - num(prev[0], 0), tz = num(next[1], 0) - num(prev[1], 0), len = Math.hypot(tx, tz) || 1;
        var nx = -tz / len * half, nz = tx / len * half;
        var cx = num(pts[i][0], 0) - num(o.x, 0), cz = num(pts[i][1], 0) - num(o.z, 0), y = 0;
        pos.push(cx + nx, y, cz + nz, cx - nx, y, cz - nz);
        if (i < pts.length - 1) { var b = i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
      }
      var geo = track(st, new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
      material = track(st, new THREE.MeshStandardMaterial({ color: parseColor(o.color), roughness: 0.8, metalness: 0.18, transparent: o.opacity < 1, opacity: o.opacity, side: THREE.DoubleSide }));
      var ribbon = new THREE.Mesh(geo, material); ribbon.receiveShadow = true; ribbon.userData.objectId = o.id; group.add(ribbon);
    }
    var localPts = pts.map(function (p) { return [num(p[0], 0) - num(o.x, 0), num(p[1], 0) - num(o.z, 0)]; });
    var flow = null;
    if (o.flow && localPts.length >= 2) {
      var dotMat = track(st, new THREE.MeshBasicMaterial({ color: parseColor(o.color || '#38bdf8'), transparent: true, opacity: 0.95 }));
      var dots = [];
      for (var fi = 0; fi < 4; fi++) {
        var dot = part(st, group, new THREE.SphereGeometry(Math.max(0.07, Math.min(0.16, num(o.width, 1) * 0.26)), 10, 8), dotMat, 0, 0.14, 0);
        dot.castShadow = false; dot.receiveShadow = false; dots.push(dot);
      }
      flow = { pts: localPts, dots: dots, speed: clamp(num(o.flowSpeed, 1), 0.1, 10) };
    }
    return { mesh: group, material: material, main: group, flow: flow };
  }

  // ---------------- 真实设备模型库（程序化组合几何，替代单一立方体/圆柱） ----------------
  function matStd(st, o, color, rough, metal, emissive) {
    var m = new THREE.MeshStandardMaterial({ color: parseColor(color, '#64748b'), roughness: rough == null ? 0.5 : rough, metalness: metal == null ? 0.35 : metal, transparent: num(o.opacity, 1) < 1, opacity: num(o.opacity, 1) });
    if (emissive) { m.emissive = parseColor(emissive, '#38bdf8'); m.emissiveIntensity = 0.72; }
    return track(st, m);
  }
  function part(st, parent, geo, mat, x, y, z, rx, ry, rz) {
    var mesh = new THREE.Mesh(track(st, geo), mat);
    if (x != null) mesh.position.set(x, y || 0, z || 0);
    if (rx || ry || rz) mesh.rotation.set(rx || 0, ry || 0, rz || 0);
    mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
  }
  function palette(st, o) {
    var base = o.color || '#7c8ea6';
    return {
      main: matStd(st, o, base, 0.42, 0.38),
      light: matStd(st, o, '#cbd5e1', 0.4, 0.45),
      dark: matStd(st, o, '#2c3747', 0.58, 0.48),
      metal: matStd(st, o, '#9fb0c4', 0.28, 0.8),
      glass: matStd(st, o, '#7dd3fc', 0.12, 0.15, '#38bdf8'),
      accent: matStd(st, o, o.color || '#38bdf8', 0.35, 0.25, o.color || '#38bdf8'),
      warn: matStd(st, o, '#f59e0b', 0.42, 0.3, '#f59e0b'),
      green: matStd(st, o, '#34d399', 0.35, 0.2, '#34d399'),
      red: matStd(st, o, '#ef4444', 0.35, 0.2, '#ef4444')
    };
  }
  function resolveModel(o) {
    if (o.model && MODEL_KEYS.indexOf(o.model) >= 0 && o.model !== 'generic') return o.model;
    var n = String(o.name || '') + ' ' + String(o.text || '');
    if (o.type === 'sphere') return '';
    if (o.type === 'box' && (/地板|墙体|后墙|背景屏|屏幕|舞台|平台|底座|地面|floor|wall|screen|stage/i.test(n) || num(o.h, 1.8) <= 0.35)) return '';
    if (/实验舱|实验模块|lab/i.test(n)) return 'lab';
    if (/气闸|airlock/i.test(n)) return 'airlock';
    if (/居住舱|栖息|habitat|舱体/i.test(n)) return 'habitat';
    if (/太阳能|光伏|solar|阵列/i.test(n)) return 'solar';
    if (/通信塔|天线|深空|antenna|信号塔/i.test(n)) return 'antenna';
    if (/月球车|巡检车|agv|rover|无人车|运输车/i.test(n)) return 'rover';
    if (/公交|出租车|应急车|车辆|汽车|卡车|car|bus|truck|sedan/i.test(n)) return 'vehicle';
    if (/无人机|drone|uav/i.test(n)) return 'drone';
    if (/机械臂|机械手|robot.?arm|robotarm/i.test(n)) return 'robotArm';
    if (/制氧|储罐|反应釜|储气|tank|压力罐|罐体/i.test(n)) return 'tank';
    if (/物资仓库|仓库|warehouse|库房/i.test(n)) return 'warehouse';
    if (/机柜|服务器|计算柜|存储柜|网络柜|设备柜|rack|机架/i.test(n)) return 'rack';
    if (/泵|阀|pump|valve/i.test(n)) return 'pump';
    if (/航天员|宇航员|操作员|巡检员|工人|员工|人员|human|astronaut|worker/i.test(n)) return 'human';
    if (/控制台|操作台|console|工位/i.test(n)) return 'console';
    if (/传送带|产线|流水线|conveyor/i.test(n)) return 'conveyor';
    if (/发电机组|发电机|电站|generator/i.test(n)) return 'generator';
    if (/建筑|大楼|楼宇|楼|厂房|building/i.test(n)) return 'building';
    if (o.type === 'box') { if (num(o.w, 1.6) >= 1.8 && num(o.d, 1.6) >= 1.8 && num(o.h, 1.8) >= 2.4) return 'building'; return 'generic'; }
    if (o.type === 'cylinder') { if (num(o.height, 2) < Math.max(0.8, num(o.radius, 1) * 0.35)) return 'platform'; return 'genericCyl'; }
    return '';
  }
  function proxyBox(st, group, o, w, h, d, y) {
    var pm = track(st, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    var geo = track(st, new THREE.BoxGeometry(Math.max(0.2, w), Math.max(0.2, h), Math.max(0.2, d)));
    var mesh = new THREE.Mesh(geo, pm); mesh.position.y = y || 0; mesh.castShadow = false; mesh.receiveShadow = false;
    mesh.userData.objectId = o.id; mesh.userData.proxy = true; group.add(mesh); return mesh;
  }
  function buildHabitat(st, o, group, by, d, kind) {
    var w = d.w, h = d.h, dep = d.d, P = palette(st, o), anim = {};
    part(st, group, new THREE.BoxGeometry(w * 1.06, h * 0.10, dep * 1.06), P.dark, 0, by + h * 0.05, 0);
    var rr = Math.min(h * 0.36, dep * 0.38), len = w * 0.68, cy = by + h * 0.50;
    part(st, group, new THREE.CylinderGeometry(rr, rr, len, 28, 1, false), P.main, 0, cy, 0, 0, 0, Math.PI / 2);
    part(st, group, new THREE.SphereGeometry(rr, 24, 16), P.light, -len / 2, cy, 0);
    part(st, group, new THREE.SphereGeometry(rr, 24, 16), P.light, len / 2, cy, 0);
    [-0.3, 0, 0.3].forEach(function (t) { part(st, group, new THREE.TorusGeometry(rr * 1.01, 0.045, 8, 28), P.metal, t * len, cy, 0, 0, Math.PI / 2, 0); });
    // 观察窗与舱门
    for (var wi = -2; wi <= 2; wi++) {
      part(st, group, new THREE.BoxGeometry(w * 0.09, h * 0.10, 0.06), P.glass, wi * w * 0.13, cy + h * 0.02, dep * 0.33);
    }
    part(st, group, new THREE.CylinderGeometry(h * 0.12, h * 0.12, 0.13, 20), P.dark, 0, by + h * 0.22, dep * 0.34, Math.PI / 2, 0, 0);
    part(st, group, new THREE.TorusGeometry(h * 0.12, 0.025, 8, 20), P.metal, 0, by + h * 0.22, dep * 0.4);
    // 支撑腿与顶部设备
    [-1, 1].forEach(function (sx) { [-1, 1].forEach(function (sz) {
      part(st, group, new THREE.BoxGeometry(0.12, h * 0.28, 0.12), P.dark, sx * w * 0.34, by + h * 0.20, sz * dep * 0.3);
      part(st, group, new THREE.CylinderGeometry(0.14, 0.16, 0.06, 16), P.metal, sx * w * 0.34, by + h * 0.03, sz * dep * 0.3);
    }); });
    part(st, group, new THREE.BoxGeometry(w * 0.26, h * 0.12, dep * 0.22), P.light, -w * 0.12, cy + rr * 0.95, 0);
    part(st, group, new THREE.CylinderGeometry(0.035, 0.035, h * 0.42, 8), P.metal, w * 0.30, cy + rr * 1.05, -dep * 0.1);
    part(st, group, new THREE.SphereGeometry(0.07, 10, 8), P.accent, w * 0.30, cy + rr * 1.25, -dep * 0.1);
    if (kind === 'lab') {
      part(st, group, new THREE.BoxGeometry(w * 0.22, h * 0.28, dep * 0.5), P.glass, -w * 0.15, cy + h * 0.04, dep * 0.18);
      [-0.05, 0.05].forEach(function (gx) { part(st, group, new THREE.BoxGeometry(w * 0.018, h * 0.30, dep * 0.54), P.metal, -w * 0.15 + gx * w, cy + h * 0.04, dep * 0.18); });
    }
    if (kind === 'airlock') {
      part(st, group, new THREE.CylinderGeometry(h * 0.3, h * 0.3, dep * 0.6, 24), P.main, 0, cy, 0, Math.PI / 2, 0, 0);
    }
    return { anim: anim, mainMat: P.main };
  }
  function buildBuilding(st, o, group, by, d, kind) {
    var w = d.w, h = d.h, dep = d.d, P = palette(st, o), anim = {};
    var bodyH = h * (kind === 'warehouse' ? 0.68 : 0.82);
    part(st, group, new THREE.BoxGeometry(w * 1.05, h * 0.045, dep * 1.05), P.dark, 0, by + h * 0.022, 0);
    part(st, group, new THREE.BoxGeometry(w * 0.92, bodyH, dep * 0.90), P.main, 0, by + h * 0.045 + bodyH / 2, 0);
    // 立面窗带
    var rows = Math.max(2, Math.min(5, Math.round(bodyH / 1.2)));
    for (var r = 0; r < rows; r++) {
      var yy = by + h * 0.045 + bodyH * (r + 0.55) / rows;
      [-1, 1].forEach(function (sz) {
        part(st, group, new THREE.BoxGeometry(w * 0.72, bodyH / (rows * 2.6), 0.05), r % 2 === 0 ? P.glass : P.light, 0, yy, sz * dep * 0.455);
        part(st, group, new THREE.BoxGeometry(w * 0.74, bodyH / (rows * 7.5), 0.06), P.dark, 0, yy + bodyH / (rows * 3.2), sz * dep * 0.458);
      });
    }
    part(st, group, new THREE.BoxGeometry(w * 0.98, h * 0.05, dep * 0.98), P.light, 0, by + h * 0.045 + bodyH + h * 0.02, 0);
    // 屋顶机组/管道
    part(st, group, new THREE.BoxGeometry(w * 0.28, h * 0.12, dep * 0.30), P.metal, -w * 0.18, by + h * 0.045 + bodyH + h * 0.09, dep * 0.1);
    part(st, group, new THREE.CylinderGeometry(0.09, 0.09, h * 0.16, 14), P.dark, w * 0.2, by + h * 0.045 + bodyH + h * 0.11, -dep * 0.12);
    part(st, group, new THREE.BoxGeometry(w * 0.16, h * 0.10, dep * 0.18), P.metal, w * 0.18, by + h * 0.045 + bodyH + h * 0.075, dep * 0.14);
    if (kind === 'warehouse') {
      part(st, group, new THREE.BoxGeometry(w * 0.34, bodyH * 0.72, 0.08), P.dark, 0, by + h * 0.045 + bodyH * 0.36, dep * 0.46);
      for (var sh = 0; sh < 6; sh++) part(st, group, new THREE.BoxGeometry(w * 0.32, 0.035, 0.04), P.metal, 0, by + h * 0.045 + bodyH * 0.12 + sh * bodyH * 0.1, dep * 0.475);
      // 坡屋顶
      part(st, group, new THREE.BoxGeometry(w * 0.96, h * 0.12, dep * 0.94), P.light, 0, by + h * 0.045 + bodyH + h * 0.08, 0, 0, 0, 0);
      part(st, group, new THREE.CylinderGeometry(dep * 0.51, dep * 0.51, w * 0.95, 24, 1, false, 0, Math.PI), P.main, 0, by + h * 0.045 + bodyH + h * 0.06, 0, 0, 0, Math.PI / 2);
    } else {
      part(st, group, new THREE.BoxGeometry(w * 0.14, bodyH * 0.22, 0.08), P.dark, 0, by + h * 0.045 + bodyH * 0.11, dep * 0.465);
    }
    part(st, group, new THREE.BoxGeometry(w * 0.12, h * 0.035, 0.04), P.accent, 0, by + h * 0.045 + bodyH * 0.88, dep * 0.47);
    return { anim: anim, mainMat: P.main };
  }
  function buildRack(st, o, group, by, d) {
    var w = d.w, h = d.h, dep = d.d, P = palette(st, o), anim = {};
    part(st, group, new THREE.BoxGeometry(w * 0.94, h * 0.96, dep * 0.94), P.dark, 0, by + h * 0.5, 0);
    // 机柜边框
    [-1, 1].forEach(function (sx) { part(st, group, new THREE.BoxGeometry(w * 0.055, h * 0.96, dep * 0.98), P.metal, sx * w * 0.44, by + h * 0.5, 0); });
    part(st, group, new THREE.BoxGeometry(w * 0.88, h * 0.04, dep * 0.98), P.metal, 0, by + h * 0.97, 0);
    part(st, group, new THREE.BoxGeometry(w * 0.88, h * 0.04, dep * 0.98), P.metal, 0, by + h * 0.035, 0);
    // 服务器托盘与状态灯（合并为每层 3 个绘制部件，控制多机柜场景 draw call）
    var n = 5;
    for (var i = 0; i < n; i++) {
      var yy = by + h * 0.15 + i * (h * 0.75 / n);
      part(st, group, new THREE.BoxGeometry(w * 0.78, h * 0.11, 0.05), P.main, 0, yy, dep * 0.48);
      part(st, group, new THREE.BoxGeometry(w * 0.36, h * 0.04, 0.02), P.glass, -w * 0.15, yy + h * 0.015, dep * 0.51);
      part(st, group, new THREE.BoxGeometry(w * 0.05, h * 0.05, 0.02), (i % 2 === 0) ? P.warn : P.green, w * 0.28, yy, dep * 0.515);
    }
    part(st, group, new THREE.BoxGeometry(w * 0.86, h * 0.055, dep * 0.5), P.light, 0, by + h * 0.99, 0);
    part(st, group, new THREE.CylinderGeometry(w * 0.16, w * 0.16, 0.04, 18), P.dark, 0, by + h * 1.005, 0);
    [-1, 1].forEach(function (sx) { part(st, group, new THREE.BoxGeometry(w * 0.12, h * 0.025, dep * 0.9), P.dark, sx * w * 0.35, by + 0.01, 0); });
    return { anim: anim, mainMat: P.main };
  }
  function buildTank(st, o, group, by, d) {
    var r = Math.min(d.w, d.d) / 2, H = d.h, P = palette(st, o), anim = {};
    var bodyR = r * 0.88, bodyH = H * 0.72, cy = by + H * 0.48;
    part(st, group, new THREE.CylinderGeometry(bodyR, bodyR, bodyH, 30, 1, false), P.main, 0, cy, 0);
    part(st, group, new THREE.SphereGeometry(bodyR, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), P.light, 0, cy + bodyH / 2, 0);
    part(st, group, new THREE.SphereGeometry(bodyR, 28, 14, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), P.light, 0, cy - bodyH / 2, 0);
    [-0.28, 0.28].forEach(function (t) { part(st, group, new THREE.TorusGeometry(bodyR * 1.015, 0.045, 8, 30), P.metal, 0, cy + t * bodyH, 0, Math.PI / 2, 0, 0); });
    // 支腿
    [0, Math.PI / 2, Math.PI, Math.PI * 1.5].forEach(function (a) {
      part(st, group, new THREE.BoxGeometry(r * 0.13, H * 0.32, r * 0.13), P.dark, Math.cos(a) * r * 0.62, by + H * 0.16, Math.sin(a) * r * 0.62);
      part(st, group, new THREE.CylinderGeometry(r * 0.18, r * 0.2, 0.05, 12), P.metal, Math.cos(a) * r * 0.62, by + 0.025, Math.sin(a) * r * 0.62);
    });
    // 侧面管口、阀门、仪表
    part(st, group, new THREE.CylinderGeometry(r * 0.16, r * 0.16, r * 0.5, 16), P.metal, bodyR * 0.92, cy, 0, 0, 0, Math.PI / 2);
    part(st, group, new THREE.CylinderGeometry(r * 0.22, r * 0.22, 0.06, 16), P.dark, bodyR * 1.15, cy, 0, 0, 0, Math.PI / 2);
    part(st, group, new THREE.TorusGeometry(r * 0.13, 0.028, 8, 20), P.warn, bodyR * 1.2, cy + r * 0.3, 0, 0, 0, Math.PI / 2);
    part(st, group, new THREE.CylinderGeometry(r * 0.12, r * 0.12, r * 0.8, 14), P.metal, 0, by + H * 0.91, 0);
    part(st, group, new THREE.SphereGeometry(r * 0.20, 16, 12), P.glass, 0, cy, bodyR * 0.87);
    part(st, group, new THREE.TorusGeometry(r * 0.21, 0.025, 8, 18), P.metal, 0, cy, bodyR * 0.89);
    // 爬梯
    [-1, 1].forEach(function (sx) { part(st, group, new THREE.CylinderGeometry(0.025, 0.025, bodyH * 0.9, 8), P.metal, sx * r * 0.22, cy, -bodyR * 1.02); });
    for (var l = 0; l < 7; l++) part(st, group, new THREE.CylinderGeometry(0.02, 0.02, r * 0.44, 8), P.metal, 0, cy - bodyH * 0.4 + l * bodyH * 0.13, -bodyR * 1.02, 0, 0, Math.PI / 2);
    return { anim: anim, mainMat: P.main };
  }
  function buildSolar(st, o, group, by, d) {
    var w = d.w, h = d.h, dep = d.d, P = palette(st, o), anim = {};
    var groundY = -Math.max(0.1, num(o.y, 1.2));
    var topY = by + Math.max(0.25, h * 0.5);
    var legLen = Math.max(0.2, topY - groundY);
    [-1, 1].forEach(function (sx) { [-1, 1].forEach(function (sz) {
      part(st, group, new THREE.CylinderGeometry(0.055, 0.065, legLen, 10), P.metal, sx * w * 0.36, groundY + legLen / 2, sz * dep * 0.28);
      part(st, group, new THREE.BoxGeometry(0.22, 0.05, 0.22), P.dark, sx * w * 0.36, groundY + 0.025, sz * dep * 0.28);
    }); });
    var pg = new THREE.Group(); pg.position.set(0, topY, 0); pg.rotation.z = -0.30; group.add(pg);
    part(st, pg, new THREE.BoxGeometry(w, 0.09, dep * 0.86), P.dark, 0, 0, 0);
    part(st, pg, new THREE.BoxGeometry(w * 0.94, 0.035, dep * 0.78), matStd(st, o, '#1d4ed8', 0.25, 0.4), 0, 0.065, 0);
    for (var gx = -3; gx <= 3; gx++) part(st, pg, new THREE.BoxGeometry(0.025, 0.05, dep * 0.78), P.metal, gx * w * 0.13, 0.09, 0);
    for (var gz = -2; gz <= 2; gz++) part(st, pg, new THREE.BoxGeometry(w * 0.94, 0.028, 0.022), P.metal, 0, 0.095, gz * dep * 0.15);
    part(st, pg, new THREE.BoxGeometry(w * 0.16, 0.05, 0.16), P.metal, w * 0.28, -0.09, 0);
    part(st, pg, new THREE.BoxGeometry(w * 0.16, 0.05, 0.16), P.metal, -w * 0.28, -0.09, 0);
    return { anim: anim, mainMat: P.main };
  }
  function buildAntenna(st, o, group, by, d) {
    var r = Math.min(d.w, d.d) / 2, H = d.h, P = palette(st, o), anim = {};
    var mastH = H * 0.7;
    part(st, group, new THREE.CylinderGeometry(r * 0.36, r * 0.55, mastH, 16), P.main, 0, by + mastH / 2, 0);
    for (var i = 0; i < 3; i++) part(st, group, new THREE.TorusGeometry(r * 0.5, r * 0.07, 8, 18), P.metal, 0, by + mastH * (0.22 + i * 0.25), 0, Math.PI / 2, 0, 0);
    [0, 2.094, 4.188].forEach(function (a) {
      part(st, group, new THREE.BoxGeometry(r * 0.13, H * 0.2, r * 0.13), P.dark, Math.cos(a) * r * 0.75, by + H * 0.1, Math.sin(a) * r * 0.75, 0, -a, 0.38);
      part(st, group, new THREE.CylinderGeometry(r * 0.2, r * 0.24, 0.06, 12), P.metal, Math.cos(a) * r * 1.0, by + 0.03, Math.sin(a) * r * 1.0);
    });
    var dish = new THREE.Group(); dish.position.set(0, by + H * 0.80, 0); dish.rotation.x = -0.65; dish.rotation.z = 0.25; group.add(dish);
    part(st, dish, new THREE.CylinderGeometry(r * 0.18, r * 0.18, r * 0.25, 14), P.dark, 0, 0, 0);
    var bowl = part(st, dish, new THREE.SphereGeometry(r * 1.75, 26, 14, 0, Math.PI * 2, 0, Math.PI * 0.36), P.light, 0, r * 0.15, 0);
    bowl.material = track(st, new THREE.MeshStandardMaterial({ color: parseColor('#dbe7f5'), roughness: 0.3, metalness: 0.55, side: THREE.DoubleSide, transparent: num(o.opacity, 1) < 1, opacity: num(o.opacity, 1) }));
    part(st, dish, new THREE.CylinderGeometry(0.025, 0.025, r * 1.15, 8), P.metal, 0, r * 0.55, 0);
    part(st, dish, new THREE.SphereGeometry(0.07, 12, 8), P.accent, 0, r * 1.12, 0);
    part(st, group, new THREE.CylinderGeometry(0.02, 0.02, H * 0.3, 8), P.metal, 0, by + H * 0.95, 0);
    part(st, group, new THREE.SphereGeometry(0.075, 12, 8), P.red, 0, by + H * 1.11, 0);
    anim.dish = dish;
    return { anim: anim, mainMat: P.main };
  }
  function buildRover(st, o, group, by, d) {
    var w = d.w, h = d.h, dep = d.d, P = palette(st, o), anim = { wheels: [] };
    var wr = Math.min(h * 0.25, w * 0.19), chassisY = by + wr * 1.6;
    part(st, group, new THREE.BoxGeometry(w * 0.72, h * 0.30, dep * 0.82), P.main, 0, chassisY, 0);
    part(st, group, new THREE.BoxGeometry(w * 0.56, h * 0.34, dep * 0.34), P.light, 0, chassisY + h * 0.30, -dep * 0.08);
    part(st, group, new THREE.BoxGeometry(w * 0.48, h * 0.16, 0.045), P.glass, 0, chassisY + h * 0.35, dep * 0.085);
    part(st, group, new THREE.BoxGeometry(w * 0.64, 0.08, dep * 0.4), matStd(st, o, '#1d4ed8', 0.28, 0.4), 0, chassisY + h * 0.48, -dep * 0.18);
    part(st, group, new THREE.CylinderGeometry(0.035, 0.035, h * 0.6, 8), P.metal, w * 0.18, chassisY + h * 0.72, dep * 0.1);
    part(st, group, new THREE.BoxGeometry(w * 0.23, h * 0.16, dep * 0.12), P.dark, w * 0.18, chassisY + h * 0.95, dep * 0.1);
    part(st, group, new THREE.SphereGeometry(0.06, 12, 8), P.accent, w * 0.18, chassisY + h * 0.78, dep * 0.18);
    [-1, 1].forEach(function (sx) {
      [-1, 0, 1].forEach(function (wz) {
        var pivot = new THREE.Group(); pivot.position.set(sx * w * 0.42, by + wr, wz * dep * 0.31); pivot.rotation.z = Math.PI / 2; group.add(pivot);
        var wheel = part(st, pivot, new THREE.CylinderGeometry(wr, wr, w * 0.16, 20), P.dark, 0, 0, 0);
        part(st, pivot, new THREE.CylinderGeometry(wr * 0.45, wr * 0.45, w * 0.17, 12), P.metal, 0, 0, 0);
        anim.wheels.push(wheel);
      });
    });
    [-1, 1].forEach(function (sx) { part(st, group, new THREE.SphereGeometry(0.06, 10, 8), P.glass, sx * w * 0.22, chassisY + h * 0.05, dep * 0.42); });
    part(st, group, new THREE.BoxGeometry(w * 0.5, 0.08, 0.08), P.metal, 0, chassisY - h * 0.17, dep * 0.40);
    return { anim: anim, mainMat: P.main };
  }
  function buildDrone(st, o, group, by, d) {
    var w = d.w, h = d.h, dep = d.d, P = palette(st, o), anim = { rotors: [] };
    var cy = by + Math.max(0.35, h * 0.45);
    part(st, group, new THREE.BoxGeometry(w * 0.28, h * 0.22, dep * 0.4), P.dark, 0, cy, 0);
    part(st, group, new THREE.SphereGeometry(w * 0.13, 14, 10), P.main, 0, cy + h * 0.11, dep * 0.06);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (q) {
      part(st, group, new THREE.BoxGeometry(w * 0.42, 0.045, 0.055), P.metal, q[0] * w * 0.30, cy + h * 0.06, q[1] * dep * 0.24, 0, Math.atan2(q[1], q[0]) * 0.75, 0);
      var rh = cy + h * 0.12;
      part(st, group, new THREE.CylinderGeometry(0.055, 0.065, 0.12, 12), P.dark, q[0] * w * 0.42, rh - 0.05, q[1] * dep * 0.30);
      var rotor = new THREE.Group(); rotor.position.set(q[0] * w * 0.42, rh + 0.02, q[1] * dep * 0.30); group.add(rotor);
      for (var b = 0; b < 2; b++) part(st, rotor, new THREE.BoxGeometry(w * 0.27, 0.014, 0.045), P.metal, 0, 0, 0, 0, b * Math.PI / 2, 0);
      part(st, rotor, new THREE.CylinderGeometry(0.025, 0.025, 0.05, 8), P.accent, 0, 0, 0);
      anim.rotors.push(rotor);
    });
    part(st, group, new THREE.SphereGeometry(w * 0.09, 14, 12), P.glass, 0, cy - h * 0.22, dep * 0.18);
    part(st, group, new THREE.BoxGeometry(w * 0.36, 0.035, 0.035), P.metal, 0, cy - h * 0.34, 0);
    [-1, 1].forEach(function (sx) {
      part(st, group, new THREE.BoxGeometry(0.045, h * 0.35, 0.045), P.metal, sx * w * 0.18, cy - h * 0.2, dep * 0.18);
      part(st, group, new THREE.SphereGeometry(0.045, 8, 6), P.red, sx * w * 0.42, cy + h * 0.05, dep * 0.30);
    });
    return { anim: anim, mainMat: P.main };
  }
  function buildHuman(st, o, group, by, d) {
    var w = d.w, h = d.h, dep = d.d, P = palette(st, o), anim = {};
    var s = h / 1.8;
    part(st, group, new THREE.CylinderGeometry(0.21 * s, 0.27 * s, 0.58 * s, 18), P.main, 0, by + 1.04 * s, 0);
    part(st, group, new THREE.SphereGeometry(0.245 * s, 18, 12), P.light, 0, by + 1.43 * s, 0);
    part(st, group, new THREE.SphereGeometry(0.255 * s, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), P.light, 0, by + 1.45 * s, 0);
    // 头盔面罩
    part(st, group, new THREE.SphereGeometry(0.19 * s, 16, 12), P.glass, 0, by + 1.45 * s, 0.09 * s);
    // 背包
    part(st, group, new THREE.BoxGeometry(0.32 * s, 0.42 * s, 0.16 * s), P.dark, 0, by + 1.1 * s, -0.21 * s);
    part(st, group, new THREE.BoxGeometry(0.18 * s, 0.08 * s, 0.02 * s), P.accent, 0, by + 1.04 * s, 0.235 * s);
    // 手臂
    [-1, 1].forEach(function (sx) {
      part(st, group, new THREE.CylinderGeometry(0.07 * s, 0.08 * s, 0.5 * s, 12), P.main, sx * 0.29 * s, by + 1.0 * s, 0, 0, 0, sx * 0.18);
      part(st, group, new THREE.CylinderGeometry(0.06 * s, 0.065 * s, 0.32 * s, 12), P.light, sx * 0.34 * s, by + 0.64 * s, 0.02 * s, 0, 0, sx * 0.08);
      part(st, group, new THREE.SphereGeometry(0.065 * s, 10, 8), P.dark, sx * 0.36 * s, by + 0.47 * s, 0.02 * s);
    });
    // 腿
    [-1, 1].forEach(function (sx) {
      part(st, group, new THREE.CylinderGeometry(0.085 * s, 0.1 * s, 0.55 * s, 12), P.light, sx * 0.12 * s, by + 0.47 * s, 0);
      part(st, group, new THREE.BoxGeometry(0.17 * s, 0.13 * s, 0.28 * s), P.dark, sx * 0.12 * s, by + 0.07 * s, 0.05 * s);
    });
    part(st, group, new THREE.BoxGeometry(0.48 * s, 0.09 * s, 0.26 * s), P.dark, 0, by + 0.75 * s, 0);
    return { anim: anim, mainMat: P.main };
  }
  function buildConsole(st, o, group, by, d) {
    var w = d.w, h = d.h, dep = d.d, P = palette(st, o), anim = {};
    part(st, group, new THREE.BoxGeometry(w * 0.9, h * 0.3, dep * 0.82), P.dark, 0, by + h * 0.17, 0);
    [-1, 1].forEach(function (sx) { part(st, group, new THREE.BoxGeometry(0.1, h * 0.34, dep * 0.74), P.metal, sx * w * 0.39, by + h * 0.17, 0); });
    var desk = part(st, group, new THREE.BoxGeometry(w * 0.94, 0.08, dep * 0.96), P.light, 0, by + h * 0.62, 0, -0.18, 0, 0);
    part(st, group, new THREE.BoxGeometry(w * 0.34, h * 0.045, dep * 0.34), P.dark, -w * 0.2, by + h * 0.66, dep * 0.22);
    for (var r = 0; r < 3; r++) part(st, group, new THREE.BoxGeometry(w * 0.30, 0.02, 0.03), P.metal, -w * 0.2, by + h * 0.69 + r * 0.01, dep * 0.2 - r * 0.06);
    // 显示器群
    [[-0.26, 1.22, 0.2], [0.06, 1.22, 0.34], [0.32, 1.16, 0.16]].forEach(function (m) {
      part(st, group, new THREE.BoxGeometry(w * m[2], h * 0.40, 0.06), P.dark, w * m[0], by + h * m[1], -dep * 0.16, -0.08, 0, 0);
      part(st, group, new THREE.BoxGeometry(w * m[2] * 0.88, h * 0.33, 0.025), P.glass, w * m[0], by + h * m[1], -dep * 0.16 + 0.045, -0.08, 0, 0);
      part(st, group, new THREE.BoxGeometry(w * 0.06, h * 0.12, 0.05), P.metal, w * m[0], by + h * 0.85, -dep * 0.16);
    });
    part(st, group, new THREE.BoxGeometry(w * 0.9, 0.07, dep * 0.6), P.main, 0, by + h * 0.08, 0);
    part(st, group, new THREE.BoxGeometry(w * 0.18, 0.04, 0.04), P.accent, w * 0.33, by + h * 0.78, dep * 0.26);
    return { anim: anim, mainMat: P.main };
  }
  function buildPump(st, o, group, by, d) {
    var r = Math.min(d.w, d.d) / 2, H = d.h, P = palette(st, o), anim = {};
    var cy = by + H * 0.52;
    part(st, group, new THREE.BoxGeometry(r * 1.9, 0.12, r * 1.7), P.dark, 0, by + 0.06, 0);
    part(st, group, new THREE.CylinderGeometry(r * 0.55, r * 0.55, r * 1.35, 22), P.main, -r * 0.2, cy, 0, 0, 0, Math.PI / 2);
    part(st, group, new THREE.CylinderGeometry(r * 0.42, r * 0.42, r * 0.22, 18), P.metal, -r * 0.78, cy, 0, 0, 0, Math.PI / 2);
    part(st, group, new THREE.CylinderGeometry(r * 0.48, r * 0.48, r * 0.28, 20), P.light, r * 0.62, cy, 0, 0, 0, Math.PI / 2);
    part(st, group, new THREE.TorusGeometry(r * 0.28, r * 0.09, 10, 24), P.accent, r * 0.88, cy, 0, 0, 0, Math.PI / 2);
    part(st, group, new THREE.CylinderGeometry(r * 0.16, r * 0.16, r * 1.4, 14), P.metal, r * 0.5, cy + r * 0.75, 0);
    part(st, group, new THREE.CylinderGeometry(r * 0.25, r * 0.25, 0.06, 16), P.metal, r * 0.5, cy + r * 1.43, 0);
    part(st, group, new THREE.CylinderGeometry(r * 0.13, r * 0.13, r * 0.9, 12), P.metal, r * 0.5, cy - r * 0.5, 0, 0, 0, Math.PI / 2);
    part(st, group, new THREE.TorusGeometry(r * 0.25, 0.035, 8, 20), P.warn, r * 0.5, cy + r * 0.42, r * 0.2, Math.PI / 2, 0, 0);
    var gauge = part(st, group, new THREE.SphereGeometry(r * 0.18, 14, 10), P.glass, -r * 0.1, cy + r * 0.55, r * 0.45);
    part(st, group, new THREE.TorusGeometry(r * 0.19, 0.022, 6, 18), P.metal, -r * 0.1, cy + r * 0.55, r * 0.47);
    return { anim: anim, mainMat: P.main };
  }
  function buildRobotArm(st, o, group, by, d) {
    var w = d.w, h = d.h, dep = d.d, P = palette(st, o), anim = { arm: null };
    part(st, group, new THREE.CylinderGeometry(w * 0.38, w * 0.45, 0.16, 24), P.dark, 0, by + 0.08, 0);
    part(st, group, new THREE.CylinderGeometry(w * 0.3, w * 0.3, 0.22, 22), P.metal, 0, by + 0.26, 0);
    var arm = new THREE.Group(); arm.position.set(0, by + 0.38, 0); group.add(arm);
    part(st, arm, new THREE.BoxGeometry(w * 0.5, h * 0.26, dep * 0.42), P.main, 0, 0.02, 0);
    part(st, arm, new THREE.SphereGeometry(w * 0.22, 18, 12), P.dark, 0, h * 0.26, 0);
    part(st, arm, new THREE.CylinderGeometry(w * 0.14, w * 0.18, h * 0.42, 16), P.light, 0, h * 0.48, 0, 0, 0, 0.28);
    part(st, arm, new THREE.SphereGeometry(w * 0.17, 16, 12), P.accent, w * 0.16, h * 0.66, 0);
    part(st, arm, new THREE.CylinderGeometry(w * 0.10, w * 0.13, h * 0.34, 16), P.main, w * 0.42, h * 0.78, 0, 0, 0, -1.05);
    part(st, arm, new THREE.CylinderGeometry(w * 0.1, w * 0.1, 0.18, 14), P.metal, w * 0.62, h * 0.85, 0, 0, 0, Math.PI / 2);
    part(st, arm, new THREE.BoxGeometry(0.06, 0.18, w * 0.08), P.dark, w * 0.74, h * 0.86, 0.09);
    part(st, arm, new THREE.BoxGeometry(0.06, 0.18, w * 0.08), P.dark, w * 0.74, h * 0.86, -0.09);
    part(st, arm, new THREE.BoxGeometry(0.035, 0.04, 0.35), P.red, -w * 0.12, h * 0.32, 0.22, 0.5, 0, 0);
    anim.arm = arm;
    return { anim: anim, mainMat: P.main };
  }
  function buildConveyor(st, o, group, by, d) {
    var w = d.w, h = d.h, dep = d.d, P = palette(st, o), anim = { rollers: [] };
    var topY = by + h * 0.75;
    [-1, 1].forEach(function (sz) {
      part(st, group, new THREE.BoxGeometry(w, h * 0.14, dep * 0.08), P.metal, 0, topY, sz * dep * 0.38);
      part(st, group, new THREE.BoxGeometry(w * 0.92, h * 0.06, dep * 0.72), P.dark, 0, topY - h * 0.12, 0);
    });
    [0, 0.5].forEach(function (t) {
      [-1, 1].forEach(function (sz) {
        part(st, group, new THREE.BoxGeometry(w * 0.06, topY - by, dep * 0.08), P.dark, (t - 0.25) * w, by + (topY - by) / 2, sz * dep * 0.34);
        part(st, group, new THREE.BoxGeometry(w * 0.16, 0.05, dep * 0.16), P.metal, (t - 0.25) * w, by + 0.025, sz * dep * 0.34);
      });
    });
    var nr = 10;
    for (var i = 0; i < nr; i++) {
      var pivot = new THREE.Group(); pivot.position.set(-w * 0.42 + i * w * 0.84 / (nr - 1), topY + h * 0.03, 0); pivot.rotation.x = Math.PI / 2; group.add(pivot);
      var roller = part(st, pivot, new THREE.CylinderGeometry(dep * 0.29, dep * 0.29, w * 0.035, 16), P.light, 0, 0, 0);
      anim.rollers.push(roller);
    }
    // 货箱与护栏指示灯
    part(st, group, new THREE.BoxGeometry(w * 0.16, h * 0.3, dep * 0.40), P.warn, -w * 0.18, topY + h * 0.25, 0);
    part(st, group, new THREE.BoxGeometry(w * 0.13, h * 0.24, dep * 0.34), P.light, w * 0.22, topY + h * 0.22, 0);
    part(st, group, new THREE.BoxGeometry(w * 0.16, h * 0.34, dep * 0.5), P.dark, w * 0.43, by + h * 0.32, dep * 0.54);
    part(st, group, new THREE.BoxGeometry(w * 0.1, h * 0.12, 0.03), P.glass, w * 0.43, by + h * 0.42, dep * 0.80);
    part(st, group, new THREE.SphereGeometry(0.045, 8, 6), P.green, w * 0.4, by + h * 0.2, dep * 0.80);
    return { anim: anim, mainMat: P.main };
  }
  function buildVehicle(st, o, group, by, d) {
    var w = d.w, h = d.h, dep = d.d, P = palette(st, o), anim = { wheels: [] };
    var wr = Math.min(h * 0.26, w * 0.18), floor = by + wr * 0.85;
    var isBus = /公交|巴士|bus/i.test(String(o.name || ''));
    var bodyH = h * (isBus ? 0.58 : 0.42);
    part(st, group, new THREE.BoxGeometry(w * 0.92, bodyH, dep * 0.94), P.main, 0, floor + bodyH * 0.75, 0);
    if (isBus) {
      part(st, group, new THREE.BoxGeometry(w * 0.94, h * 0.26, dep * 0.95), P.main, 0, floor + h * 0.64, 0);
      [-1, 1].forEach(function (sx) {
        part(st, group, new THREE.BoxGeometry(0.045, h * 0.22, dep * 0.72), P.glass, sx * w * 0.465, floor + h * 0.64, 0);
      });
      part(st, group, new THREE.BoxGeometry(w * 0.84, h * 0.20, 0.045), P.glass, 0, floor + h * 0.62, -dep * 0.475);
      part(st, group, new THREE.BoxGeometry(w * 0.84, h * 0.20, 0.045), P.glass, 0, floor + h * 0.62, dep * 0.475);
    } else {
      part(st, group, new THREE.BoxGeometry(w * 0.72, h * 0.26, dep * 0.48), P.light, 0, floor + bodyH * 1.40, -dep * 0.05);
      part(st, group, new THREE.BoxGeometry(w * 0.68, h * 0.19, 0.045), P.glass, 0, floor + bodyH * 1.42, dep * 0.2);
      part(st, group, new THREE.BoxGeometry(w * 0.68, h * 0.19, 0.045), P.glass, 0, floor + bodyH * 1.42, -dep * 0.3);
      [-1, 1].forEach(function (sx) { part(st, group, new THREE.BoxGeometry(0.035, h * 0.17, dep * 0.34), P.glass, sx * w * 0.365, floor + bodyH * 1.42, -dep * 0.05); });
    }
    [-1, 1].forEach(function (sx) { [-1, 1].forEach(function (sz) {
      var px = sx * w * 0.42, pz = sz * dep * 0.31;
      var pivot = new THREE.Group(); pivot.position.set(px, by + wr, pz); pivot.rotation.z = Math.PI / 2; group.add(pivot);
      var wh = part(st, pivot, new THREE.CylinderGeometry(wr, wr, w * 0.12, 18), P.dark, 0, 0, 0);
      part(st, pivot, new THREE.CylinderGeometry(wr * 0.45, wr * 0.45, w * 0.13, 12), P.metal, 0, 0, 0);
      anim.wheels.push(wh);
    }); });
    [-1, 1].forEach(function (sx) {
      part(st, group, new THREE.BoxGeometry(w * 0.18, 0.055, 0.05), P.glass, sx * w * 0.30, floor + bodyH * 0.55, dep * 0.48);
      part(st, group, new THREE.BoxGeometry(w * 0.16, 0.05, 0.045), P.red, sx * w * 0.30, floor + bodyH * 0.55, -dep * 0.48);
    });
    if (/应急|警|119|120/i.test(String(o.name || ''))) {
      part(st, group, new THREE.BoxGeometry(w * 0.5, 0.06, 0.12), P.red, 0, floor + bodyH * 1.9, -dep * 0.02);
      part(st, group, new THREE.BoxGeometry(w * 0.45, 0.04, 0.12), P.glass, 0, floor + bodyH * 2.0, -dep * 0.02);
    }
    return { anim: anim, mainMat: P.main };
  }
  function buildGenerator(st, o, group, by, d) {
    var w = d.w, h = d.h, dep = d.d, P = palette(st, o), anim = {};
    part(st, group, new THREE.BoxGeometry(w * 0.96, h * 0.16, dep * 0.9), P.dark, 0, by + h * 0.08, 0);
    part(st, group, new THREE.BoxGeometry(w * 0.62, h * 0.62, dep * 0.72), P.main, -w * 0.12, by + h * 0.52, 0);
    part(st, group, new THREE.CylinderGeometry(h * 0.22, h * 0.22, w * 0.28, 20), P.light, w * 0.32, by + h * 0.46, 0, 0, 0, Math.PI / 2);
    part(st, group, new THREE.TorusGeometry(h * 0.23, 0.04, 8, 22), P.metal, w * 0.45, by + h * 0.46, 0, 0, Math.PI / 2, 0);
    part(st, group, new THREE.BoxGeometry(w * 0.18, h * 0.38, dep * 0.64), P.metal, -w * 0.35, by + h * 0.52, 0);
    for (var i = 0; i < 5; i++) part(st, group, new THREE.BoxGeometry(w * 0.014, h * 0.30, dep * 0.70), P.dark, -w * 0.42 + i * w * 0.035, by + h * 0.52, 0);
    part(st, group, new THREE.CylinderGeometry(0.07, 0.07, h * 0.45, 12), P.metal, -w * 0.15, by + h * 0.95, -dep * 0.25);
    part(st, group, new THREE.CylinderGeometry(0.11, 0.11, 0.16, 14), P.dark, -w * 0.15, by + h * 1.18, -dep * 0.25);
    part(st, group, new THREE.BoxGeometry(w * 0.22, h * 0.26, 0.07), P.dark, w * 0.22, by + h * 0.38, dep * 0.5);
    part(st, group, new THREE.BoxGeometry(w * 0.15, h * 0.16, 0.03), P.glass, w * 0.22, by + h * 0.4, dep * 0.54);
    part(st, group, new THREE.SphereGeometry(0.05, 8, 6), P.warn, w * 0.34, by + h * 0.24, dep * 0.5);
    return { anim: anim, mainMat: P.main };
  }
  function buildGenericBox(st, o, group, by, d) {
    var w = d.w, h = d.h, dep = d.d, P = palette(st, o), anim = {};
    part(st, group, new THREE.BoxGeometry(w * 0.88, h * 0.86, dep * 0.88), P.main, 0, by + h * 0.52, 0);
    part(st, group, new THREE.BoxGeometry(w * 0.94, h * 0.08, dep * 0.94), P.metal, 0, by + h * 0.07, 0);
    part(st, group, new THREE.BoxGeometry(w * 0.90, h * 0.06, dep * 0.90), P.dark, 0, by + h * 0.96, 0);
    part(st, group, new THREE.BoxGeometry(w * 0.74, h * 0.64, 0.045), P.dark, 0, by + h * 0.52, dep * 0.445);
    part(st, group, new THREE.BoxGeometry(w * 0.52, h * 0.18, 0.03), P.glass, -w * 0.03, by + h * 0.74, dep * 0.472);
    for (var i = 0; i < 5; i++) part(st, group, new THREE.BoxGeometry(w * 0.5, h * 0.03, 0.035), P.metal, 0, by + h * 0.30 + i * h * 0.055, dep * 0.47);
    [-1, 1].forEach(function (sx) {
      part(st, group, new THREE.BoxGeometry(w * 0.05, h * 0.22, 0.05), P.metal, sx * w * 0.38, by + h * 0.55, dep * 0.47);
      part(st, group, new THREE.SphereGeometry(0.055, 10, 8), (sx > 0 ? P.green : P.warn), sx * w * 0.3, by + h * 0.17, dep * 0.47);
    });
    part(st, group, new THREE.BoxGeometry(w * 0.2, h * 0.12, dep * 0.22), P.metal, w * 0.08, by + h * 1.05, 0);
    part(st, group, new THREE.CylinderGeometry(0.035, 0.035, h * 0.3, 8), P.metal, -w * 0.22, by + h * 1.12, -dep * 0.15);
    part(st, group, new THREE.SphereGeometry(0.07, 10, 8), P.accent, -w * 0.22, by + h * 1.28, -dep * 0.15);
    return { anim: anim, mainMat: P.main };
  }
  function buildGenericCylinder(st, o, group, by, d) {
    var r = Math.min(d.w, d.d) / 2, H = d.h, P = palette(st, o), anim = {};
    part(st, group, new THREE.CylinderGeometry(r * 0.86, r * 0.92, H * 0.82, 26), P.main, 0, by + H * 0.5, 0);
    [-1, 1].forEach(function (s) { part(st, group, new THREE.CylinderGeometry(r * 0.98, r * 0.98, H * 0.06, 26), P.metal, 0, by + H * (s > 0 ? 0.94 : 0.06), 0); });
    [-0.28, 0, 0.28].forEach(function (t) { part(st, group, new THREE.TorusGeometry(r * 0.89, 0.035, 8, 26), P.dark, 0, by + H * (0.5 + t), 0, Math.PI / 2, 0, 0); });
    part(st, group, new THREE.CylinderGeometry(r * 0.24, r * 0.24, 0.08, 16), P.glass, r * 0.62, by + H * 0.62, r * 0.64);
    part(st, group, new THREE.BoxGeometry(r * 0.4, H * 0.22, 0.035), P.glass, 0, by + H * 0.58, r * 0.90);
    return { anim: anim, mainMat: P.main };
  }
  function buildPlatform(st, o, group, by, d) {
    var r = Math.min(d.w, d.d) / 2, H = d.h, P = palette(st, o), anim = {};
    part(st, group, new THREE.CylinderGeometry(r, r * 1.03, H, 48), P.main, 0, by + H / 2, 0);
    part(st, group, new THREE.TorusGeometry(r * 0.96, Math.max(0.04, H * 0.12), 8, 48), P.metal, 0, by + H * 0.72, 0, Math.PI / 2, 0, 0);
    part(st, group, new THREE.TorusGeometry(r * 0.62, 0.05, 8, 40), P.accent, 0, by + H * 0.78, 0, Math.PI / 2, 0, 0);
    for (var i = 0; i < 6; i++) { var a = i * Math.PI / 3; part(st, group, new THREE.BoxGeometry(r * 0.2, H * 1.25, r * 0.12), P.dark, Math.cos(a) * r * 0.42, by + H * 0.42, Math.sin(a) * r * 0.42); }
    return { anim: anim, mainMat: P.main };
  }
  var MODEL_KEYS = Object.keys(eng.MODEL_LABELS || {});
  var MODEL_BUILDERS = {
    habitat: function (st, o, g, by, d) { return buildHabitat(st, o, g, by, d, 'habitat'); },
    lab: function (st, o, g, by, d) { return buildHabitat(st, o, g, by, d, 'lab'); },
    airlock: function (st, o, g, by, d) { return buildHabitat(st, o, g, by, d, 'airlock'); },
    building: function (st, o, g, by, d) { return buildBuilding(st, o, g, by, d, 'building'); },
    warehouse: function (st, o, g, by, d) { return buildBuilding(st, o, g, by, d, 'warehouse'); },
    rack: buildRack, tank: buildTank, solar: buildSolar, antenna: buildAntenna, rover: buildRover,
    drone: buildDrone, human: buildHuman, console: buildConsole, pump: buildPump,
    robotArm: buildRobotArm, conveyor: buildConveyor, generator: buildGenerator, vehicle: buildVehicle,
    generic: buildGenericBox, genericCyl: buildGenericCylinder, platform: buildPlatform
  };

  function addObjectNode(st, o) {
    var group = new THREE.Group();
    var node = { o: o, group: group, material: null, main: null, label: null, halo: null, proxy: null, baseY: 0, mats: [], anim: null };
    var autoModel = (o.type === 'box' || o.type === 'cylinder') ? resolveModel(o) : '';
    var builder = autoModel && MODEL_BUILDERS[autoModel] ? MODEL_BUILDERS[autoModel] : null;
    if (builder) {
      var baseY = o.type === 'box' ? o.h / 2 : o.height / 2;
      var dims = { w: o.type === 'cylinder' ? num(o.radius, 1) * 2 : num(o.w, 1.6), h: o.type === 'cylinder' ? num(o.height, 2) : num(o.h, 1.8), d: o.type === 'cylinder' ? num(o.radius, 1) * 2 : num(o.d, 1.6) };
      node.baseY = baseY;
      var res = builder(st, o, group, -baseY, dims) || {}; node.anim = res.anim || null;
      var pH = autoModel === 'solar' ? Math.max(2.4, num(o.y, 1.2)) : Math.max(dims.h, dims.h * 1.12); var proxy = proxyBox(st, group, o, dims.w, pH, dims.d, autoModel === 'solar' ? -pH * 0.35 : 0);
      node.proxy = proxy; node.main = group; node.material = res.mainMat || st.disposal[st.disposal.length - 1] || null;
    }
    else if (o.type === 'box') { var b = addBox(st, o); group.add(b.mesh); node.material = b.material; node.main = b.main; node.baseY = o.h / 2; }
    else if (o.type === 'cylinder') { var c = addCylinder(st, o); group.add(c.mesh); node.material = c.material; node.main = c.main; node.baseY = o.height / 2; }
    else if (o.type === 'sphere') { var s = addSphere(st, o); group.add(s.mesh); node.material = s.material; node.main = s.main; node.baseY = o.radius; }
    else if (o.type === 'ring') { var r = addRing(st, o); group.add(r.mesh); node.material = r.material; node.main = r.main; node.baseY = 0; }
    else if (o.type === 'path') { var p = addPath(st, o); if (p) { group.add(p.mesh); node.material = p.material; node.main = p.main; if (p.flow) node.anim = { flow: p.flow }; } node.baseY = 0; }
    else if (o.type === 'label') { var beacon = new THREE.Mesh(track(st, new THREE.SphereGeometry(0.16, 12, 8)), track(st, new THREE.MeshBasicMaterial({ color: parseColor(o.color, '#38bdf8') }))); group.add(beacon); node.main = beacon; node.baseY = 0; }
    // 可拾取代理（透明的包围几何体）
    if (o.type === 'label' || o.type === 'ring' || o.type === 'path') {
      var size = o.type === 'ring' ? Math.max(1, o.radius) : (o.type === 'label' ? 0.8 : Math.max(1.5, num(o.width, 1) * 2));
      var proxyMat = track(st, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      var proxy = new THREE.Mesh(track(st, new THREE.SphereGeometry(size, 10, 8)), proxyMat);
      proxy.userData.objectId = o.id; proxy.userData.proxy = true; group.add(proxy); node.proxy = proxy;
      if (o.type === 'path' && node.main) node.main.userData.objectId = o.id;
    } else if (node.main) { node.main.userData.objectId = o.id; node.proxy = node.main; }
    if (node.proxy) st.pickables.push(node.proxy);
    if (node.main) { try { node.main.userData.objectId = o.id; } catch (e) {} }
    var matSeen = [];
    group.traverse(function (ch) {
      if (!ch.isMesh || (ch.userData && ch.userData.proxy)) return;
      var mm = ch.material; if (!mm) return;
      (Array.isArray(mm) ? mm : [mm]).forEach(function (m) { if (m && matSeen.indexOf(m) < 0) { matSeen.push(m); if (m.userData) m.userData = m.userData || {}; } });
    });
    node.mats = matSeen;
    // 状态光环
    var haloColor = STATUS_COLORS[o.status];
    if (haloColor) {
      var halo = new THREE.Mesh(track(st, new THREE.RingGeometry(0.62, 1, 48)), track(st, new THREE.MeshBasicMaterial({ color: parseColor(haloColor), transparent: true, opacity: 0.58, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })));
      halo.rotation.x = -Math.PI / 2; halo.position.y = -node.baseY + 0.06; group.add(halo); node.halo = halo;
    }
    // 三维标注
    if (o.showLabel !== false && (o.type === 'label' || o.label !== false)) {
      var tex = track(st, labelTexture(o));
      var lmat = track(st, new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, opacity: 0.96 }));
      var label = new THREE.Sprite(lmat); label.renderOrder = 20; label.scale.set(3.4, 0.92, 1);
      var top = node.baseY + 0.55 + (o.type === 'sphere' ? o.radius * 0.2 : 0);
      label.position.set(0, top, 0); group.add(label); node.label = label; st.labelSprites.push(label);
    }
    group.position.set(num(o.x, 0), num(o.y, 0), num(o.z, 0));
    st.scene.add(group); st.nodes.push(node);
  }
  function buildScene(st, scene) {
    disposeState(st);
    var theme = eng.THEMES[scene.theme] || eng.THEMES.studio;
    st.scene = new THREE.Scene();
    st.scene.background = track(st, gradientTexture(theme.top, theme.bottom));
    st.scene.fog = new THREE.Fog(parseColor(theme.bottom, '#0b1424'), num(scene.distance, 32) * 1.6, num(scene.distance, 32) * 6.5);
    makeLights(st, scene);
    addStars(st, scene);
    addGround(st, scene);
    (scene.objects || []).forEach(function (o) { addObjectNode(st, o); });
    var selGeo = track(st, new THREE.TorusGeometry(1, 0.035, 8, 64));
    var selMat = track(st, new THREE.MeshBasicMaterial({ color: parseColor('#38bdf8'), transparent: true, opacity: 0.95 }));
    st.selection = new THREE.Mesh(selGeo, selMat); st.selection.rotation.x = -Math.PI / 2; st.selection.visible = false; st.scene.add(st.selection);
    st.builtSig = buildSceneSignature(scene);
  }
  function updateCamera(st, scene, cameraState) {
    var cam = eng.defaultCamera(scene);
    if (cameraState) { cam.rotX = num(cameraState.rotX, cam.rotX); cam.rotY = num(cameraState.rotY, cam.rotY); cam.zoom = clamp(num(cameraState.zoom, 1), 0.2, 8); cam.panX = num(cameraState.panX, 0); cam.panY = num(cameraState.panY, 0); }
    var center = (cameraState && Array.isArray(cameraState.target) && cameraState.target.length === 3) ? cameraState.target : (scene.center || [0, 0, 0]);
    var radius = clamp(num(scene.distance, 32) / cam.zoom, 4, 900);
    var rx = cam.rotX, ry = cam.rotY;
    var target = new THREE.Vector3(num(center[0], 0), num(center[1], 0), num(center[2], 0));
    var pos = new THREE.Vector3(target.x + Math.sin(ry) * Math.cos(rx) * radius, target.y + Math.sin(rx) * radius, target.z + Math.cos(ry) * Math.cos(rx) * radius);
    st.camera.fov = 42; st.camera.aspect = st.W / st.H; st.camera.near = 0.2; st.camera.far = 3000;
    st.camera.up.set(0, 1, 0); st.camera.position.copy(pos); st.camera.lookAt(target); st.camera.updateProjectionMatrix(); st.camera.updateMatrixWorld();
    if (cam.panX || cam.panY) {
      var worldPerPx = 2 * radius * Math.tan(st.camera.fov * Math.PI / 360) / st.H;
      var right = new THREE.Vector3().setFromMatrixColumn(st.camera.matrixWorld, 0);
      var up = new THREE.Vector3().setFromMatrixColumn(st.camera.matrixWorld, 1);
      var shift = right.multiplyScalar(-cam.panX * worldPerPx).add(up.multiplyScalar(cam.panY * worldPerPx));
      st.camera.position.add(shift); st.camera.updateMatrixWorld();
    }
    return st.camera;
  }
  function drawOverlay(canvas, scene, st, opts) {
    var ctx = canvas.getContext('2d'); if (!ctx) return;
    var W = canvas.width || 960, H = canvas.height || 540;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(st.off, 0, 0, W, H);
    var theme = eng.THEMES[scene.theme] || eng.THEMES.studio;
    var scale = Math.max(1, Math.min(3, W / 960));
    ctx.save(); ctx.scale(scale, scale); ctx.fillStyle = theme.text || '#e2e8f0'; ctx.globalAlpha = 0.9;
    ctx.font = '600 17px system-ui,-apple-system,"Noto Sans SC",sans-serif'; ctx.textBaseline = 'top';
    ctx.fillText(scene.title || '', 20, 16);
    if (scene.subtitle) { ctx.font = '11px system-ui,-apple-system,"Noto Sans SC",sans-serif'; ctx.globalAlpha = 0.68; ctx.fillText(String(scene.subtitle).slice(0, 88), 20, 41); }
    ctx.globalAlpha = 0.4; ctx.font = '10px ui-monospace,monospace'; ctx.textAlign = 'right'; ctx.fillText('MG · 3D DIGITAL TWIN · WEBGL', 960 - 16, 540 - 20); ctx.restore();
  }
  function frameLooksBlank(st) {
    try {
      if (!st.probe) { st.probe = document.createElement('canvas'); st.probe.width = 24; st.probe.height = 14; st.probeCtx = st.probe.getContext('2d', { willReadFrequently: true }); }
      var pc = st.probeCtx; pc.clearRect(0, 0, 24, 14); pc.drawImage(st.off, 0, 0, 24, 14);
      var d = pc.getImageData(0, 0, 24, 14).data, lit = 0;
      for (var i = 0; i < d.length; i += 4) { if (d[i] + d[i + 1] + d[i + 2] > 12) lit++; }
      return lit < 6;
    } catch (e) { return true; }
  }
  function render(canvas, rawScene, camera, timeMs, opts) {
    if (!canvas || !canvas.getContext) return;
    var st = getState(canvas);
    if (!st) { oldRender(canvas, rawScene, camera, timeMs, opts); return; }
    try {
      var scene = rawScene && rawScene.version ? rawScene : eng.normalizeScene(rawScene);
      var W = canvas.width || 960, H = canvas.height || 540;
      st.canvas = canvas; st.lastScene = scene; st.lastCamera = camera; st.lastTime = timeMs; st.lastOpts = opts;
      if (st.contextLost || !st.renderer || !st.renderer.getContext || st.renderer.getContext().isContextLost()) {
        st.contextLost = true; oldRender(canvas, rawScene, camera, timeMs, opts); return;
      }
      if (st.W !== W || st.H !== H) {
        st.W = W; st.H = H; st.off.width = W; st.off.height = H; st.renderer.setSize(W, H, false); st.camera.aspect = W / H; st.camera.updateProjectionMatrix();
      }
      var sig = buildSceneSignature(scene);
      if (st.builtSig !== sig) buildScene(st, scene);
      var cam = updateCamera(st, scene, camera || scene.camera);
      var cc = scene.center || [0, 0, 0];
      var camDist = Math.max(5, Math.hypot(cam.position.x - num(cc[0], 0), cam.position.y - num(cc[1], 0), cam.position.z - num(cc[2], 0)));
      var labelW = clamp(camDist * 0.105, 1.4, 16), labelH = labelW * (104 / 384);
      var time = num(timeMs, 0), tsec = time / 1000;
      var selectedId = opts && opts.selectedId ? opts.selectedId : '';
      var showLabels = !opts || opts.showLabels !== false;
      var labelCandidates = [];
      st.nodes.forEach(function (node) {
        var o = node.o; var eff = eng.effectiveObject(o, time);
        node.group.position.set(num(eff.x, 0), num(eff.y, 0), num(eff.z, 0));
        node.group.rotation.y = num(eff.rot, 0) * Math.PI / 180;
        var pulse = o.pulse ? 1 + 0.045 * Math.sin(tsec * 3.2 + num(o.x, 0)) : 1;
        node.group.scale.setScalar(pulse);
        if (node.label) { node.label.visible = showLabels; node.label.scale.set(labelW, labelH, 1); node.label.material.opacity = o.id === selectedId ? 1 : 0.94; if (showLabels) labelCandidates.push(node); }
        var nMatList = node.mats && node.mats.length ? node.mats : (node.material ? [node.material] : []);
        nMatList.forEach(function (nm) {
          if (!nm) return;
          if (nm.emissiveIntensity !== undefined) nm.emissiveIntensity = 0.12 + (o.blink ? 0.3 + 0.3 * Math.abs(Math.sin(tsec * 4)) : 0) + (o.id === selectedId ? 0.25 : 0) + num(o.glow, 0) * 0.6;
          if (nm.opacity !== undefined && nm.transparent) nm.opacity = o.blink ? Math.max(0.35, num(o.opacity, 1) * (0.65 + 0.35 * Math.abs(Math.sin(tsec * 4)))) : num(o.opacity, 1);
        });
        if (node.anim) {
          if (node.anim.rotors) node.anim.rotors.forEach(function (rt, ri) { rt.rotation.y = tsec * (18 + ri * 1.3); });
          if (node.anim.wheels) node.anim.wheels.forEach(function (wh) { wh.rotation.y = tsec * (num(o.routeSpeed, 2) * 1.8); });
          if (node.anim.rollers) node.anim.rollers.forEach(function (rl) { rl.rotation.y = tsec * 3.2; });
          if (node.anim.dish) node.anim.dish.rotation.y = Math.sin(tsec * 0.35) * 0.28;
          if (node.anim.arm) node.anim.arm.rotation.y = Math.sin(tsec * 0.5) * 0.22;
          if (node.anim.flow) {
            var fl = node.anim.flow, fp = fl.pts, segLen = [], total = 0;
            for (var fi2 = 1; fi2 < fp.length; fi2++) { var dl = Math.hypot(fp[fi2][0] - fp[fi2 - 1][0], fp[fi2][1] - fp[fi2 - 1][1]); segLen.push(dl); total += dl; }
            if (total > 0.01) fl.dots.forEach(function (dot, di) {
              var tt = ((tsec * 0.16 * fl.speed) + di / fl.dots.length) % 1; var target = tt * total, acc = 0;
              for (var si = 0; si < segLen.length; si++) {
                if (target <= acc + segLen[si] || si === segLen.length - 1) {
                  var lt = segLen[si] > 0 ? (target - acc) / segLen[si] : 0; lt = Math.max(0, Math.min(1, lt));
                  dot.position.set(fp[si][0] + (fp[si + 1][0] - fp[si][0]) * lt, 0.14, fp[si][1] + (fp[si + 1][1] - fp[si][1]) * lt); break;
                }
                acc += segLen[si];
              }
              dot.visible = true;
            });
          }
        }
        if (node.halo) { node.halo.rotation.z = tsec * 0.35; node.halo.material.opacity = 0.42 + 0.18 * Math.sin(tsec * 2.5); }
      });
      // 标签去重叠：选中/告警优先，其余按距离由近到远占位，避免设备密集时文字糊成一片
      if (showLabels && labelCandidates.length) {
        labelCandidates.forEach(function (node) {
          var o = node.o, gp = node.group.position, sy = node.group.scale.y || 1;
          var wy = gp.y + (node.label.position.y || 0) * sy;
          var proj3 = new THREE.Vector3(gp.x, wy, gp.z).project(cam);
          var sx = (proj3.x * 0.5 + 0.5) * st.W, syPx = (-proj3.y * 0.5 + 0.5) * st.H;
          var dist = Math.max(1, cam.position.distanceTo(new THREE.Vector3(gp.x, wy, gp.z)));
          var pxPerWorld = st.H / (2 * Math.tan(cam.fov * Math.PI / 360) * dist);
          var wpx = labelW * pxPerWorld, hpx = labelH * pxPerWorld;
          var priority = o.id === selectedId ? 0 : (o.type === 'label' ? 1 : ((o.status === 'warning' || o.status === 'alert') ? 2 : 3));
          node.__lbl = { node: node, x: sx, y: syPx, w: Math.max(26, wpx), h: Math.max(14, hpx), dist: dist, priority: priority, visible: !(sx < -wpx || sx > st.W + wpx || syPx < -hpx || syPx > st.H + hpx) };
        });
        labelCandidates.sort(function (a, b) { var A = a.__lbl, B = b.__lbl; return A.priority !== B.priority ? A.priority - B.priority : A.dist - B.dist; });
        var occ = [];
        labelCandidates.forEach(function (node) {
          var L = node.__lbl; if (!L || !L.visible) { node.label.visible = false; return; }
          var rect = { x: L.x - L.w / 2 - 3, y: L.y - L.h / 2 - 3, w: L.w + 6, h: L.h + 6 };
          if (L.priority > 0) {
            for (var oi = 0; oi < occ.length; oi++) { var R = occ[oi]; if (rect.x < R.x + R.w && rect.x + rect.w > R.x && rect.y < R.y + R.h && rect.y + rect.h > R.y) { node.label.visible = false; return; } }
          }
          occ.push(rect); node.label.visible = true;
        });
      }
      if (st.selection) {
        var sel = selectedId ? st.nodes.filter(function (n) { return n.o.id === selectedId; })[0] : null;
        if (sel) {
          var effS = eng.effectiveObject(sel.o, time);
          var rad = Math.max(0.6, sel.o.radius || Math.max(sel.o.w || 0, sel.o.d || 0) * 0.62 || 1);
          st.selection.position.set(num(effS.x, 0), num(effS.y, 0) - sel.baseY + 0.08, num(effS.z, 0));
          st.selection.scale.set(rad * 1.15, rad * 1.15, 1);
          st.selection.visible = true;
        } else st.selection.visible = false;
      }
      st.shaderError = false;
      st.renderer.render(st.scene, st.camera);
      if (st.shaderError || st.contextLost || st.renderer.getContext().isContextLost() || frameLooksBlank(st)) {
        st.contextLost = true; st.events.push('render-fallback');
        try { oldRender(canvas, rawScene, camera, timeMs, opts); } catch (e) {}
        return;
      }
      drawOverlay(canvas, scene, st, opts);
    } catch (e) {
      // WebGL 初始化或渲染失败时自动回退到 Canvas2D，保证文章和编辑器不白屏
      try { oldRender(canvas, rawScene, camera, timeMs, opts); } catch (e2) {}
    }
  }
  function pick(rawScene, camera, canvas, x, y, timeMs, showLabels) {
    var st = canvas ? STATES.get(canvas) : null;
    if (!st) return oldPick(rawScene, camera, canvas, x, y, timeMs, showLabels);
    try {
      var scene = rawScene && rawScene.version ? rawScene : eng.normalizeScene(rawScene);
      if (st.builtSig !== buildSceneSignature(scene)) return oldPick(rawScene, camera, canvas, x, y, timeMs, showLabels);
      var cam = updateCamera(st, scene, camera || scene.camera);
      var W = canvas.width || 960, H = canvas.height || 540;
      var ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2((x / W) * 2 - 1, -(y / H) * 2 + 1), cam);
      var hits = ray.intersectObjects(st.pickables, false).filter(function (h) { return h.object && h.object.userData && h.object.userData.objectId; });
      if (hits.length) {
        var id = hits[0].object.userData.objectId;
        return (scene.objects || []).filter(function (o) { return o.id === id; })[0] || null;
      }
      // 对路径 / 环形 / 标注做屏幕空间容差补偿
      var best = null, bestD = Infinity, v = new THREE.Vector3();
      (scene.objects || []).forEach(function (o) {
        var eff = eng.effectiveObject(o, timeMs || 0);
        v.set(num(eff.x, 0), num(eff.y, 0), num(eff.z, 0)).project(cam);
        var sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
        var r = o.type === 'label' ? 26 : (o.type === 'path' ? 30 : Math.max(18, (o.radius || Math.max(o.w || 0, o.h || 0, o.d || 0) / 2 || 1) * 18));
        var d = Math.hypot(x - sx, y - sy);
        if (d <= r && d < bestD) { bestD = d; best = o; }
      });
      return best;
    } catch (e) { return oldPick(rawScene, camera, canvas, x, y, timeMs, showLabels); }
  }
  eng.dispose = function (canvas) {
    if (!canvas) return;
    var st = STATES.get(canvas); if (!st) return;
    st.disposed = true; STATES.delete(canvas);
    try { disposeState(st); } catch (e) {}
    try { st.renderer.dispose(); } catch (e) {}
    try { if (st.renderer.forceContextLoss) st.renderer.forceContextLoss(); } catch (e) {}
  };
  eng.render = render;
  eng.pick = pick;
  eng.__debug = function (canvas) {
    var st = canvas ? STATES.get(canvas) : null; if (!st) return null;
    var meshes = 0; try { st.scene.traverse(function (o) { if (o.isMesh) meshes++; }); } catch (e) {}
    var info = st.renderer && st.renderer.info ? st.renderer.info.render : {};
    return { contextLost: !!st.contextLost, events: st.events, shaderError: !!st.shaderError, nodes: st.nodes ? st.nodes.length : 0, meshes: meshes, pickables: st.pickables ? st.pickables.length : 0, calls: info.calls || 0, triangles: info.triangles || 0, width: st.W || 0, height: st.H || 0 };
  };
  eng.ENGINE = 'three-webgl';
  eng.VERSION = 2;
  eng.STATUS_LABELS = STATUS_LABELS;
  eng.TYPE_LABELS = TYPE_LABELS;
})();
