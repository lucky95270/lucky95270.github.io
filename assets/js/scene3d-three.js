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
    var c = document.createElement('canvas'); c.width = 128; c.height = 256; var ctx = c.getContext('2d');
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
    var c = document.createElement('canvas'); c.width = 384; c.height = 104; var ctx = c.getContext('2d');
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
    dir.shadow.mapSize.set(1024, 1024);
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
    return { mesh: group, material: material, main: group };
  }
  function addObjectNode(st, o) {
    var group = new THREE.Group();
    var node = { o: o, group: group, material: null, main: null, label: null, halo: null, proxy: null, baseY: 0 };
    if (o.type === 'box') { var b = addBox(st, o); group.add(b.mesh); node.material = b.material; node.main = b.main; node.baseY = o.h / 2; }
    else if (o.type === 'cylinder') { var c = addCylinder(st, o); group.add(c.mesh); node.material = c.material; node.main = c.main; node.baseY = o.height / 2; }
    else if (o.type === 'sphere') { var s = addSphere(st, o); group.add(s.mesh); node.material = s.material; node.main = s.main; node.baseY = o.radius; }
    else if (o.type === 'ring') { var r = addRing(st, o); group.add(r.mesh); node.material = r.material; node.main = r.main; node.baseY = 0; }
    else if (o.type === 'path') { var p = addPath(st, o); if (p) { group.add(p.mesh); node.material = p.material; node.main = p.main; } node.baseY = 0; }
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
    var center = scene.center || [0, 0, 0];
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
    ctx.save(); ctx.fillStyle = theme.text || '#e2e8f0'; ctx.globalAlpha = 0.9;
    ctx.font = '600 17px system-ui,-apple-system,"Noto Sans SC",sans-serif'; ctx.textBaseline = 'top';
    ctx.fillText(scene.title || '', 20, 16);
    if (scene.subtitle) { ctx.font = '11px system-ui,-apple-system,"Noto Sans SC",sans-serif'; ctx.globalAlpha = 0.68; ctx.fillText(String(scene.subtitle).slice(0, 88), 20, 41); }
    ctx.globalAlpha = 0.4; ctx.font = '10px ui-monospace,monospace'; ctx.textAlign = 'right'; ctx.fillText('MG · 3D DIGITAL TWIN · WEBGL', W - 16, H - 20); ctx.restore();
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
      st.nodes.forEach(function (node) {
        var o = node.o; var eff = eng.effectiveObject(o, time);
        node.group.position.set(num(eff.x, 0), num(eff.y, 0), num(eff.z, 0));
        node.group.rotation.y = num(eff.rot, 0) * Math.PI / 180;
        var pulse = o.pulse ? 1 + 0.045 * Math.sin(tsec * 3.2 + num(o.x, 0)) : 1;
        node.group.scale.setScalar(pulse);
        if (node.label) { node.label.visible = showLabels; node.label.scale.set(labelW, labelH, 1); node.label.material.opacity = o.id === selectedId ? 1 : 0.94; }
        if (node.material) {
          if (node.material.emissiveIntensity !== undefined) node.material.emissiveIntensity = 0.08 + (o.blink ? 0.3 + 0.3 * Math.abs(Math.sin(tsec * 4)) : 0) + (o.id === selectedId ? 0.35 : 0) + num(o.glow, 0) * 0.5;
          if (o.blink && node.material.opacity !== undefined) node.material.opacity = Math.max(0.35, num(o.opacity, 1) * (0.65 + 0.35 * Math.abs(Math.sin(tsec * 4))));
          if (node.material.opacity !== undefined && node.material.transparent) node.material.opacity = o.blink ? Math.max(0.35, num(o.opacity, 1) * (0.65 + 0.35 * Math.abs(Math.sin(tsec * 4)))) : num(o.opacity, 1);
        }
        if (node.halo) { node.halo.rotation.z = tsec * 0.35; node.halo.material.opacity = 0.42 + 0.18 * Math.sin(tsec * 2.5); }
      });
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
  eng.__debug = function (canvas) { var st = canvas ? STATES.get(canvas) : null; return st ? { contextLost: !!st.contextLost, events: st.events, shaderError: !!st.shaderError } : null; };
  eng.ENGINE = 'three-webgl';
  eng.VERSION = 2;
  eng.STATUS_LABELS = STATUS_LABELS;
  eng.TYPE_LABELS = TYPE_LABELS;
})();
