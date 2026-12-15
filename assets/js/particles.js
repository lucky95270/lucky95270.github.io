/* 背景粒子 / 线条
   - 所有页面统一显示，设置来自服务端用户配置 MG_PREFS.particles
   - 自动随机漫游：方向与速度随机变化；支持 粒子 / 线条 两种样式
   - 颜色：跟随主题 / 单色 / 彩色（rainbow）
   - 按住鼠标左键或手指：向指针汇聚；松开：随机散开；点击：溅射
*/
(function () {
  'use strict';
  var canvas = document.getElementById('particle-canvas');
  if (!canvas) return;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx) return;
  if (reduce) { canvas.style.display = 'none'; return; }

  var TAU = Math.PI * 2;
  var PALETTE = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#4dabf7', '#9775fa', '#f783ac'];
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
  var colors = {
    dot: '#c08a5a', line: '#c08a5a', rainbow: false,
    dotRgba: 'rgba(192,138,90,1)', lineRgba: 'rgba(192,138,90,0.10)',
    paletteRgba: [], paletteLineRgba: []
  };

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
    count = count > 0 ? Math.max(20, Math.min(240, Math.round(count / 10) * 10)) : 0;
    var color = typeof raw.color === 'string' && /^(accent|rainbow|#[0-9a-fA-F]{6})$/.test(raw.color) ? raw.color : 'accent';
    var mode = raw.mode === 'lines' ? 'lines' : 'dots';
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
  function autoCount() { return W < 640 ? 55 : 110; }
  function targetCount() {
    // 高数量在窄屏/线条模式下按分辨率自适应收敛，避免低端设备掉帧；桌面端仍按用户设置显示
    var desired = settings.count > 0 ? settings.count : autoCount();
    var cap = 240;
    if (W < 700) cap = settings.mode === 'lines' ? 110 : 150;
    return Math.min(desired, cap);
  }

  function hexToRgba(hex, a) {
    hex = String(hex || '').replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(function (c) { return c + c; }).join('');
    if (!/^[0-9a-fA-F]{6}$/.test(hex)) hex = '9a6b3f';
    var n = parseInt(hex, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function setPalette() {
    colors.paletteRgba = PALETTE.map(function (c) { return hexToRgba(c, 1); });
    colors.paletteLineRgba = PALETTE.map(function (c) { return hexToRgba(c, 0.16); });
  }
  function readColors() {
    var accent = '';
    if (settings.color === 'accent') {
      try { accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(); } catch (e) {}
      if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(accent)) accent = '#c08a5a';
      colors.dot = accent;
      colors.line = accent;
      colors.rainbow = false;
    } else if (settings.color === 'rainbow') {
      colors.rainbow = true;
      colors.dot = PALETTE[0];
      colors.line = PALETTE[0];
    } else {
      colors.dot = settings.color;
      colors.line = settings.color;
      colors.rainbow = false;
    }
    colors.dotRgba = hexToRgba(colors.dot, 1);
    colors.lineRgba = hexToRgba(colors.line, 0.10);
    if (!colors.paletteRgba.length) setPalette();
  }
  function dotColor(i) { return colors.rainbow ? colors.paletteRgba[i % colors.paletteRgba.length] : colors.dotRgba; }
  function lineColor(i) { return colors.rainbow ? colors.paletteLineRgba[i % colors.paletteLineRgba.length] : colors.lineRgba; }

  function makeParticle() {
    var baseR = 0.8 + Math.random() * 1.6;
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
      a: 0.25 + Math.random() * 0.45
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
  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    syncCount();
  }
  function applySettings(raw) {
    settings = normalizeSettings(raw);
    for (var i = 0; i < particles.length; i++) {
      particles[i].r = particles[i].baseR * settings.size;
    }
    syncCount();
    readColors();
  }

  function addSplash(x, y) {
    var c = settings.color === 'rainbow' ? PALETTE[Math.floor(Math.random() * PALETTE.length)] : colors.dot;
    var rgba = hexToRgba(c, 1);
    var sparks = [];
    for (var i = 0; i < 12; i++) {
      var angle = Math.random() * TAU;
      var vel = (1.1 + Math.random() * 3.0) * settings.speed;
      sparks.push({
        x: x, y: y,
        vx: Math.cos(angle) * vel,
        vy: Math.sin(angle) * vel,
        r: (0.8 + Math.random() * 1.6) * settings.size,
        life: 1
      });
    }
    splashes.push({ x: x, y: y, r: 4, maxR: 42 + Math.random() * 30, life: 1, sparks: sparks, rgba: rgba });
  }
  function drawSplashes() {
    for (var i = splashes.length - 1; i >= 0; i--) {
      var sp = splashes[i];
      sp.life -= 0.028;
      if (sp.life <= 0) { splashes.splice(i, 1); continue; }
      sp.r += (sp.maxR - sp.r) * 0.16;
      var alpha = Math.max(0, sp.life);
      ctx.globalAlpha = alpha * 0.55;
      ctx.strokeStyle = sp.rgba;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.r, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = alpha * 0.26;
      ctx.fillStyle = sp.rgba;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.r * 0.42, 0, TAU);
      ctx.fill();
      for (var j = 0; j < sp.sparks.length; j++) {
        var s = sp.sparks[j];
        s.x += s.vx; s.y += s.vy;
        s.vx *= 0.97; s.vy *= 0.97;
        s.life -= 0.04;
        if (s.life <= 0) continue;
        ctx.globalAlpha = s.life * 0.8;
        ctx.fillStyle = sp.rgba;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r * s.life, 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
  function step(ts) {
    requestAnimationFrame(step);
    if (document.hidden) return;
    var frameNow = (typeof ts === 'number') ? ts : nowMs();
    var heavy = particles.length > 120 || settings.mode === 'lines';
    var minGap = heavy ? 32 : 0; // 高粒子数/线条模式按约 30fps 绘制，桌面与手机都保持流畅
    var elapsed = lastFrameAt ? frameNow - lastFrameAt : 16.67;
    if (lastFrameAt && minGap && elapsed < minGap) return;
    var dt = lastFrameAt ? Math.max(0.5, Math.min(2.5, elapsed / 16.6667)) : 1;
    lastFrameAt = frameNow;
    drawCount++;

    ctx.clearRect(0, 0, W, H);
    var speed = settings.speed;
    var now = nowMs();
    if (!pointer.down) scatter *= Math.pow(0.985, dt);
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      if (pointer.down) {
        var dx = pointer.x - p.x, dy = pointer.y - p.y;
        var dist = Math.hypot(dx, dy) || 1;
        var force = 0.58 * speed;
        p.vx += ((dx / dist) * force + (-dy / dist) * force * 0.10) * dt;
        p.vy += ((dy / dist) * force + (dx / dist) * force * 0.10) * dt;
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
    }

    if (settings.mode === 'lines') {
      var TH = 112;
      var maxD2 = TH * TH;
      for (var a = 0; a < particles.length; a++) {
        var pa = particles[a];
        var stroke = lineColor(a);
        for (var b = a + 1; b < particles.length; b++) {
          var pb = particles[b];
          var lx = pa.x - pb.x, ly = pa.y - pb.y;
          var d2 = lx * lx + ly * ly;
          if (d2 < maxD2) {
            var d = Math.sqrt(d2);
            ctx.globalAlpha = (1 - d / TH) * 0.62;
            ctx.strokeStyle = stroke;
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
          }
        }
      }
      for (var n = 0; n < particles.length; n++) {
        var pn = particles[n];
        ctx.globalAlpha = pn.a * 0.7;
        ctx.fillStyle = dotColor(n);
        ctx.beginPath(); ctx.arc(pn.x, pn.y, Math.max(0.6, pn.r * 0.55), 0, TAU); ctx.fill();
      }
    } else {
      for (var m = 0; m < particles.length; m++) {
        var pm = particles[m];
        ctx.globalAlpha = pm.a;
        ctx.fillStyle = dotColor(m);
        ctx.beginPath(); ctx.arc(pm.x, pm.y, pm.r, 0, TAU); ctx.fill();
      }
    }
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
    document.addEventListener('visibilitychange', function () { if (document.hidden) release(); });
    window.addEventListener('mg-theme', readColors);
    window.addEventListener('mg-particles-change', function (e) { applySettings(e.detail || loadSettings()); });
    requestAnimationFrame(step);
  }
  function bootParticles() { init(); }
  if (window.MG_PREFS && window.MG_PREFS.ready && window.MG_PREFS.ready.then) window.MG_PREFS.ready.then(bootParticles, bootParticles);
  else bootParticles();
  window.MGParticles = {
    getState: function () {
      var avg = 0;
      for (var i = 0; i < particles.length; i++) {
        avg += Math.hypot(particles[i].vx, particles[i].vy);
      }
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
          for (var j = 0; j < particles.length; j++) {
            sum += Math.hypot(particles[j].x - pointer.x, particles[j].y - pointer.y);
          }
          return particles.length ? sum / particles.length : 0;
        })(),
        near: (function () {
          var n = 0;
          for (var j = 0; j < particles.length; j++) {
            if (Math.hypot(particles[j].x - pointer.x, particles[j].y - pointer.y) < 130) n++;
          }
          return n;
        })()
      };
    }
  };
})();
