/* 背景粒子 / 线条 / 羽毛 / 水墨
   - 所有页面统一显示，设置来自服务端用户配置 MG_PREFS.particles
   - 自动随机漫游；支持 粒子(dots) / 线条(lines) / 羽毛(feather) / 水墨(ink)
   - 颜色：跟随主题 / 单色 / 彩色（rainbow）
   - 数量上限 5000；高数量按设备与模式自适应帧率，使用预渲染精灵降低每帧开销
   - 按住鼠标左键或手指：向指针汇聚；松开：随机散开；点击：溅射
*/
(function () {
  'use strict';
  var canvas = document.getElementById('particle-canvas');
  if (!canvas) return;
  var reduceMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var reduce = !!(reduceMq && reduceMq.matches);
  var initialized = false;
  var ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx) return;
  function applyReduceMotion() { canvas.style.display = reduce ? 'none' : ''; }
  applyReduceMotion();
  if (reduceMq) {
    var onReduceChange = function () {
      reduce = !!reduceMq.matches;
      applyReduceMotion();
      if (reduce) {
        try { release(); } catch (e) {}
        if (rafId) { try { cancelAnimationFrame(rafId); } catch (e) {} rafId = 0; }
      }
      else if (!initialized) { try { window.location.reload(); } catch (e) {} }
      else {
        lastFrameAt = 0;
        if (!rafId && !document.hidden) rafId = requestAnimationFrame(step);
      }
    };
    if (reduceMq.addEventListener) reduceMq.addEventListener('change', onReduceChange);
    else if (reduceMq.addListener) reduceMq.addListener(onReduceChange);
  }
  if (reduce) return;

  var TAU = Math.PI * 2;
  var PALETTE = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#4dabf7', '#9775fa', '#f783ac'];
  var MODES = { dots: 1, lines: 1, feather: 1, ink: 1 };
  var MAX_COUNT = 5000;
  var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  var W = 0, H = 0;
  var particles = [];
  var splashes = [];
  var pointer = { x: 0, y: 0, down: false };
  var scatter = 0;
  var activeTimer = 0;
  var settings = normalizeSettings(null);
  var lastFrameAt = 0;
  var drawCount = 0;
  var rafId = 0;
  var spriteCache = {};
  var colors = { base: '#c08a5a', rainbow: false };

  function nowMs() {
    return (window.performance && window.performance.now) ? window.performance.now() : Date.now();
  }
  function normalizeSettings(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var speed = Number(raw.speed); if (!isFinite(speed)) speed = 1;
    var size = Number(raw.size); if (!isFinite(size)) size = 1;
    var count = Number(raw.count); if (!isFinite(count)) count = 0;
    speed = Math.max(0.4, Math.min(2.5, Math.round(speed * 10) / 10));
    size = Math.max(0.5, Math.min(2.2, Math.round(size * 10) / 10));
    count = count > 0 ? Math.max(1, Math.min(MAX_COUNT, Math.round(count))) : 0;
    var color = typeof raw.color === 'string' && /^(accent|rainbow|#[0-9a-fA-F]{6})$/.test(raw.color) ? raw.color : 'accent';
    var mode = MODES[raw.mode] ? raw.mode : 'dots';
    return { speed: speed, size: size, count: count, color: color, mode: mode };
  }
  function loadSettings() {
    var raw = null;
    try {
      if (window.MG_PREFS && typeof window.MG_PREFS.get === 'function') raw = window.MG_PREFS.get().particles || null;
    } catch (e) {}
    settings = normalizeSettings(raw);
    return settings;
  }
  function autoCount() { return W < 640 ? 70 : 140; }
  function targetCount() { return settings.count > 0 ? Math.min(MAX_COUNT, settings.count) : autoCount(); }

  function hexToRgba(hex, a) {
    hex = String(hex || '').replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(function (c) { return c + c; }).join('');
    if (!/^[0-9a-fA-F]{6}$/.test(hex)) hex = '9a6b3f';
    var n = parseInt(hex, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function readColors() {
    var accent = '';
    if (settings.color === 'accent') {
      try { accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(); } catch (e) {}
      if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(accent)) accent = '#c08a5a';
      colors.base = accent;
      colors.rainbow = false;
    } else if (settings.color === 'rainbow') {
      colors.base = PALETTE[0];
      colors.rainbow = true;
    } else {
      colors.base = settings.color;
      colors.rainbow = false;
    }
    spriteCache = {};
  }
  function colorFor(i) { return colors.rainbow ? PALETTE[i % PALETTE.length] : colors.base; }

  function makeSprite(kind, color) {
    var size = kind === 'ink' ? 96 : (kind === 'feather' ? 64 : 48);
    var c = document.createElement('canvas');
    c.width = size; c.height = size;
    var g = c.getContext('2d');
    var cx = size / 2, cy = size / 2, r = size / 2;
    if (kind === 'dot') {
      var grd = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      grd.addColorStop(0, hexToRgba(color, 1));
      grd.addColorStop(0.38, hexToRgba(color, 0.9));
      grd.addColorStop(0.72, hexToRgba(color, 0.28));
      grd.addColorStop(1, hexToRgba(color, 0));
      g.fillStyle = grd;
      g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fill();
    } else if (kind === 'feather') {
      g.save();
      g.translate(cx, cy);
      g.rotate(-0.45);
      g.fillStyle = hexToRgba(color, 0.5);
      g.beginPath();
      g.moveTo(0, -26);
      g.bezierCurveTo(14, -20, 18, -4, 13, 10);
      g.bezierCurveTo(9, 20, 3, 25, 0, 27);
      g.bezierCurveTo(-7, 22, -14, 12, -15, -2);
      g.bezierCurveTo(-16, -14, -10, -23, 0, -26);
      g.fill();
      g.fillStyle = hexToRgba(color, 0.22);
      g.beginPath();
      g.moveTo(0, -26);
      g.bezierCurveTo(8, -18, 11, -6, 9, 6);
      g.bezierCurveTo(5, 16, 1, 22, 0, 25);
      g.fill();
      g.strokeStyle = hexToRgba(color, 0.8);
      g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(0, 27); g.quadraticCurveTo(-4, 4, 0, -26); g.stroke();
      g.strokeStyle = hexToRgba(color, 0.45);
      g.lineWidth = 0.8;
      for (var y = -19; y <= 19; y += 5) {
        var w = 10 * (1 - Math.abs(y) / 30);
        g.beginPath(); g.moveTo(0, y); g.lineTo(w, y - 5);
        g.moveTo(0, y); g.lineTo(-w, y - 5);
        g.stroke();
      }
      g.restore();
    } else if (kind === 'ink') {
      function blob(bx, by, br, alpha) {
        var lg = g.createRadialGradient(bx, by, 0, bx, by, br);
        lg.addColorStop(0, hexToRgba(color, alpha));
        lg.addColorStop(0.55, hexToRgba(color, alpha * 0.55));
        lg.addColorStop(1, hexToRgba(color, 0));
        g.fillStyle = lg;
        g.beginPath(); g.arc(bx, by, br, 0, TAU); g.fill();
      }
      blob(cx, cy, 44, 0.52);
      blob(cx - 18, cy - 11, 25, 0.38);
      blob(cx + 18, cy + 10, 28, 0.34);
      blob(cx + 9, cy - 21, 18, 0.28);
    } else {
      var ng = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      ng.addColorStop(0, hexToRgba(color, 1));
      ng.addColorStop(0.5, hexToRgba(color, 0.75));
      ng.addColorStop(1, hexToRgba(color, 0));
      g.fillStyle = ng;
      g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fill();
    }
    return c;
  }
  function spriteFor(kind, color) {
    var key = kind + '|' + color;
    if (!spriteCache[key]) spriteCache[key] = makeSprite(kind, color);
    return spriteCache[key];
  }

  function makeParticle() {
    var baseR = 0.78 + Math.random() * 1.7;
    var dir = Math.random() * TAU;
    var mag = 0.9 + Math.random() * 1.5;
    return {
      x: Math.random() * W,
      y: Math.random() * H,
      dir: dir,
      mag: mag,
      turnAt: nowMs() + 1400 + Math.random() * 3200,
      vx: Math.cos(dir) * mag * settings.speed,
      vy: Math.sin(dir) * mag * settings.speed,
      baseR: baseR,
      r: baseR * settings.size,
      a: 0.22 + Math.random() * 0.5,
      rot: Math.random() * TAU,
      sway: Math.random() * TAU,
      ci: Math.floor(Math.random() * PALETTE.length)
    };
  }
  function syncCount() {
    var n = targetCount();
    while (particles.length < n) particles.push(makeParticle());
    if (particles.length > n) particles.length = n;
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      if (p.x < 0 || p.x > W) p.x = Math.random() * W;
      if (p.y < 0 || p.y > H) p.y = Math.random() * H;
    }
  }
  var resizeRafId = 0;
  function applyResize() {
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    syncCount();
  }
  function resize() {
    if (resizeRafId) return;
    var raf = window.requestAnimationFrame || function (cb) { return setTimeout(cb, 16); };
    resizeRafId = raf(function () {
      resizeRafId = 0;
      applyResize();
    });
  }
  function applySettings(raw) {
    settings = normalizeSettings(raw);
    for (var i = 0; i < particles.length; i++) particles[i].r = particles[i].baseR * settings.size;
    syncCount();
    readColors();
  }

  function addSplash(x, y) {
    var c = colorFor(Math.floor(Math.random() * PALETTE.length));
    var rgba = hexToRgba(c, 1);
    var sparks = [];
    var count = settings.mode === 'ink' ? 8 : 12;
    for (var i = 0; i < count; i++) {
      var angle = Math.random() * TAU;
      var vel = (1.1 + Math.random() * 3.0) * settings.speed;
      sparks.push({ x: x, y: y, vx: Math.cos(angle) * vel, vy: Math.sin(angle) * vel, r: (0.8 + Math.random() * 1.6) * settings.size, life: 1 });
    }
    splashes.push({ x: x, y: y, r: 4, maxR: 42 + Math.random() * 30, life: 1, sparks: sparks, rgba: rgba, mode: settings.mode });
    if (splashes.length > 24) splashes.shift();
  }
  function drawSplashes() {
    for (var i = splashes.length - 1; i >= 0; i--) {
      var sp = splashes[i];
      sp.life -= 0.026;
      if (sp.life <= 0) { splashes.splice(i, 1); continue; }
      sp.r += (sp.maxR - sp.r) * 0.16;
      var alpha = Math.max(0, sp.life);
      ctx.globalAlpha = alpha * 0.5;
      ctx.strokeStyle = sp.rgba;
      ctx.lineWidth = sp.mode === 'ink' ? 2.2 : 1.4;
      ctx.beginPath(); ctx.arc(sp.x, sp.y, sp.r, 0, TAU); ctx.stroke();
      ctx.globalAlpha = alpha * 0.22;
      ctx.fillStyle = sp.rgba;
      ctx.beginPath(); ctx.arc(sp.x, sp.y, sp.r * 0.42, 0, TAU); ctx.fill();
      for (var j = 0; j < sp.sparks.length; j++) {
        var s = sp.sparks[j];
        s.x += s.vx; s.y += s.vy;
        s.vx *= 0.97; s.vy *= 0.97;
        s.life -= 0.04;
        if (s.life <= 0) continue;
        ctx.globalAlpha = s.life * 0.8;
        ctx.fillStyle = sp.rgba;
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r * s.life, 0, TAU); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawDots() {
    var modeKind = 'dot';
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      var sp = spriteFor(modeKind, colorFor(p.ci));
      var d = p.r * 6.2;
      ctx.globalAlpha = p.a;
      ctx.drawImage(sp, p.x - d / 2, p.y - d / 2, d, d);
    }
    ctx.globalAlpha = 1;
  }
  function drawFeathers() {
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      var sp = spriteFor('feather', colorFor(p.ci));
      var s = Math.max(7, p.r * 9.5);
      ctx.globalAlpha = 0.7 * p.a + 0.12;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot + Math.sin(p.sway) * 0.35);
      ctx.drawImage(sp, -s / 2, -s / 2, s, s);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  function drawInk() {
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      var sp = spriteFor('ink', colorFor(p.ci));
      var s = Math.max(12, p.r * 15);
      ctx.globalAlpha = 0.2 + p.a * 0.32;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot * 0.12 + Math.sin(p.sway) * 0.12);
      ctx.drawImage(sp, -s / 2, -s / 2, s, s);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  function drawLines() {
    var n = particles.length;
    var linkDist = n > 2500 ? 55 : (n > 1000 ? 75 : (n > 400 ? 95 : 112));
    var maxD2 = linkDist * linkDist;
    var maxLinks = n > 2500 ? 1 : (n > 1000 ? 2 : 3);
    var grid = {};
    var i, p, key;
    for (i = 0; i < n; i++) {
      p = particles[i];
      key = Math.floor(p.x / linkDist) + ',' + Math.floor(p.y / linkDist);
      if (!grid[key]) grid[key] = [];
      grid[key].push(i);
    }
    for (i = 0; i < n; i++) {
      p = particles[i];
      var gx = Math.floor(p.x / linkDist), gy = Math.floor(p.y / linkDist);
      var links = 0;
      var stroke = colorFor(p.ci);
      for (var oy = -1; oy <= 1 && links < maxLinks; oy++) {
        for (var ox = -1; ox <= 1 && links < maxLinks; ox++) {
          var arr = grid[(gx + ox) + ',' + (gy + oy)];
          if (!arr) continue;
          for (var k = 0; k < arr.length; k++) {
            var j = arr[k];
            if (j <= i) continue;
            var q = particles[j];
            var lx = p.x - q.x, ly = p.y - q.y;
            var d2 = lx * lx + ly * ly;
            if (d2 < maxD2) {
              var d = Math.sqrt(d2);
              ctx.globalAlpha = (1 - d / linkDist) * 0.6;
              ctx.strokeStyle = stroke;
              ctx.lineWidth = 1;
              ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
              links++;
              if (links >= maxLinks) break;
            }
          }
        }
      }
    }
    for (i = 0; i < n; i++) {
      p = particles[i];
      var sp = spriteFor('dot', colorFor(p.ci));
      var d = Math.max(2.4, p.r * 4.4);
      ctx.globalAlpha = p.a * 0.85;
      ctx.drawImage(sp, p.x - d / 2, p.y - d / 2, d, d);
    }
    ctx.globalAlpha = 1;
  }

  function step(ts) {
    if (document.hidden || reduce) { rafId = 0; return; }
    rafId = requestAnimationFrame(step);
    var frameNow = (typeof ts === 'number') ? ts : nowMs();
    var n = particles.length;
    var mode = settings.mode;
    var minGap = 0;
    if (mode === 'lines') minGap = n > 2000 ? 60 : (n > 1000 ? 40 : (n > 400 ? 25 : 0));
    else if (mode === 'ink' || mode === 'feather') minGap = n > 2500 ? 50 : (n > 1200 ? 33 : 0);
    else minGap = n > 3000 ? 50 : (n > 1500 ? 33 : 0);
    var elapsedMs = lastFrameAt ? frameNow - lastFrameAt : 16.67;
    if (lastFrameAt && minGap && elapsedMs < minGap) return;
    var dt = lastFrameAt ? Math.max(0.5, Math.min(2.5, elapsedMs / 16.6667)) : 1;
    lastFrameAt = frameNow;
    drawCount++;

    ctx.clearRect(0, 0, W, H);
    var speed = settings.speed;
    var now = nowMs();
    if (!pointer.down) scatter *= Math.pow(0.985, dt);
    for (var i = 0; i < n; i++) {
      var p = particles[i];
      if (pointer.down) {
        var dx = pointer.x - p.x, dy = pointer.y - p.y;
        var dist = Math.hypot(dx, dy) || 1;
        var force = 0.58 * speed;
        var fx = (dx / dist) * force - (dy / dist) * force * 0.18;
        var fy = (dy / dist) * force + (dx / dist) * force * 0.18;
        p.vx += fx * dt;
        p.vy += fy * dt;
        if (dist < 54) { p.vx *= Math.pow(0.80, dt); p.vy *= Math.pow(0.80, dt); }
        p.vx *= Math.pow(0.965, dt); p.vy *= Math.pow(0.965, dt);
      } else if (scatter > 0.04) {
        p.vx *= Math.pow(0.985, dt); p.vy *= Math.pow(0.985, dt);
      } else {
        if (now > p.turnAt) {
          p.dir = Math.random() * TAU;
          p.mag = 0.9 + Math.random() * 1.5;
          p.turnAt = now + 1400 + Math.random() * 3200;
        }
        var tvx = Math.cos(p.dir) * p.mag * speed;
        var tvy = Math.sin(p.dir) * p.mag * speed;
        var ease = 0.03 * dt;
        p.vx += (tvx - p.vx) * ease;
        p.vy += (tvy - p.vy) * ease;
      }
      var sp = Math.hypot(p.vx, p.vy);
      var maxSpeed = (pointer.down ? 8.0 : (scatter > 0.04 ? 6.5 : 3.2)) * speed;
      if (sp > maxSpeed) { p.vx = p.vx / sp * maxSpeed; p.vy = p.vy / sp * maxSpeed; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.x < -20) p.x = W + 20; if (p.x > W + 20) p.x = -20;
      if (p.y < -20) p.y = H + 20; if (p.y > H + 20) p.y = -20;
      p.rot = Math.atan2(p.vy, p.vx);
      p.sway += dt * 0.05;
    }

    if (mode === 'lines') drawLines();
    else if (mode === 'feather') drawFeathers();
    else if (mode === 'ink') drawInk();
    else drawDots();
    drawSplashes();
    ctx.globalAlpha = 1;
  }

  function isPrimary(e) {
    if (e.pointerType === 'mouse') return e.button === 0;
    return true;
  }
  function onDown(e) {
    if (!isPrimary(e)) return;
    pointer.down = true;
    scatter = 0;
    pointer.x = e.clientX; pointer.y = e.clientY;
    if (activeTimer) { clearTimeout(activeTimer); activeTimer = 0; }
    canvas.classList.add('is-active');
    addSplash(e.clientX, e.clientY);
  }
  function onMove(e) {
    if (pointer.down) { pointer.x = e.clientX; pointer.y = e.clientY; }
  }
  function disperse() {
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      var dx = p.x - pointer.x, dy = p.y - pointer.y;
      var d = Math.hypot(dx, dy) || 1;
      var angle = Math.random() * TAU;
      var randomImpulse = (2.2 + Math.random() * 4.0) * settings.speed;
      var radial = Math.min(5.0, 100 / d) * settings.speed;
      p.vx = Math.cos(angle) * randomImpulse + (dx / d) * radial;
      p.vy = Math.sin(angle) * randomImpulse + (dy / d) * radial;
    }
  }
  function release() {
    if (!pointer.down) return;
    pointer.down = false;
    scatter = 1;
    disperse();
    if (activeTimer) clearTimeout(activeTimer);
    activeTimer = setTimeout(function () {
      canvas.classList.remove('is-active');
      activeTimer = 0;
    }, 700);
  }
  function onUp(e) {
    if (e && e.pointerType === 'mouse' && e.button !== 0) return;
    release();
  }

  function init() {
    initialized = true;
    loadSettings();
    readColors();
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('pointercancel', release, { passive: true });
    window.addEventListener('blur', release);
    document.documentElement.addEventListener('mouseleave', release);
    document.addEventListener('mouseleave', release);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        release();
        if (rafId) { try { cancelAnimationFrame(rafId); } catch (e) {} rafId = 0; }
      } else if (!rafId && !reduce) {
        lastFrameAt = 0;
        rafId = requestAnimationFrame(step);
      }
    });
    window.addEventListener('mg-theme', readColors);
    window.addEventListener('mg-particles-change', function (e) { applySettings(e.detail || loadSettings()); });
    rafId = requestAnimationFrame(step);
  }
  function bootParticles() { init(); }
  if (window.MG_PREFS && window.MG_PREFS.ready && window.MG_PREFS.ready.then) window.MG_PREFS.ready.then(bootParticles, bootParticles);
  else bootParticles();
  window.MGParticles = {
    getState: function () {
      var avg = 0;
      for (var i = 0; i < particles.length; i++) avg += Math.hypot(particles[i].vx, particles[i].vy);
      return {
        active: pointer.down,
        count: particles.length,
        speed: settings.speed,
        size: settings.size,
        countSetting: settings.count,
        drawCount: drawCount,
        color: settings.color,
        mode: settings.mode,
        rainbow: colors.rainbow,
        splashes: splashes.length,
        avgSpeed: particles.length ? avg / particles.length : 0,
        avgDist: (function () {
          var sum = 0;
          for (var j = 0; j < particles.length; j++) sum += Math.hypot(particles[j].x - pointer.x, particles[j].y - pointer.y);
          return particles.length ? sum / particles.length : 0;
        })(),
        near: (function () {
          var n = 0;
          for (var j = 0; j < particles.length; j++) if (Math.hypot(particles[j].x - pointer.x, particles[j].y - pointer.y) < 130) n++;
          return n;
        })()
      };
    }
  };
})();
