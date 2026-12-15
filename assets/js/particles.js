/* 首页粒子流
   - 按住鼠标左键 / 手指按住页面：粒子向指针汇聚
   - 松开、触摸结束、指针离开页面或窗口失焦：粒子随机散开
   - 点击页面：扩散圆环 + 火花溅射
   - 设置来自服务端用户配置 MG_PREFS.particles：速度、大小、数量、颜色
*/
(function () {
  'use strict';
  var canvas = document.getElementById('particle-canvas');
  if (!canvas) return;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx) return;
  if (reduce) { canvas.style.display = 'none'; return; }

  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var W = 0, H = 0;
  var particles = [];
  var splashes = [];
  var pointer = { x: 0, y: 0, down: false };
  var scatter = 0;
  var activeTimer = 0;
  var settings = normalizeSettings(null);
  var colors = { dot: '#c08a5a', line: '#c08a5a' };

  function normalizeSettings(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var speed = Number(raw.speed); if (!isFinite(speed)) speed = 1;
    var size = Number(raw.size); if (!isFinite(size)) size = 1;
    var count = Number(raw.count); if (!isFinite(count)) count = 0;
    speed = Math.max(0.4, Math.min(2.5, Math.round(speed * 10) / 10));
    size = Math.max(0.5, Math.min(2.2, Math.round(size * 10) / 10));
    count = count > 0 ? Math.max(20, Math.min(240, Math.round(count / 10) * 10)) : 0;
    var color = typeof raw.color === 'string' && /^(accent|#[0-9a-fA-F]{6})$/.test(raw.color) ? raw.color : 'accent';
    return { speed: speed, size: size, count: count, color: color };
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
  function targetCount() { return settings.count > 0 ? settings.count : autoCount(); }

  function readColors() {
    var accent = '';
    if (settings.color === 'accent') {
      try { accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(); } catch (e) {}
      if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(accent)) accent = '#c08a5a';
      colors.dot = accent;
      colors.line = accent;
    } else {
      colors.dot = settings.color;
      colors.line = settings.color;
    }
  }
  function hexToRgba(hex, a) {
    hex = String(hex || '').replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(function (c) { return c + c; }).join('');
    if (!/^[0-9a-fA-F]{6}$/.test(hex)) hex = '9a6b3f';
    var n = parseInt(hex, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function makeParticle() {
    var baseR = 0.8 + Math.random() * 1.6;
    return {
      x: Math.random() * W,
      y: Math.random() * H,
      vx: (Math.random() - 0.5) * 0.35 * settings.speed,
      vy: (Math.random() - 0.5) * 0.35 * settings.speed,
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
    var sparks = [];
    for (var i = 0; i < 12; i++) {
      var angle = Math.random() * Math.PI * 2;
      var vel = (1.1 + Math.random() * 3.0) * settings.speed;
      sparks.push({
        x: x, y: y,
        vx: Math.cos(angle) * vel,
        vy: Math.sin(angle) * vel,
        r: (0.8 + Math.random() * 1.6) * settings.size,
        life: 1
      });
    }
    splashes.push({ x: x, y: y, r: 4, maxR: 42 + Math.random() * 30, life: 1, sparks: sparks });
  }
  function drawSplashes() {
    var dot = colors.dot;
    for (var i = splashes.length - 1; i >= 0; i--) {
      var sp = splashes[i];
      sp.life -= 0.028;
      if (sp.life <= 0) { splashes.splice(i, 1); continue; }
      sp.r += (sp.maxR - sp.r) * 0.16;
      var alpha = Math.max(0, sp.life);
      ctx.globalAlpha = alpha * 0.55;
      ctx.strokeStyle = hexToRgba(dot, 1);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = alpha * 0.26;
      ctx.fillStyle = hexToRgba(dot, 1);
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.r * 0.42, 0, Math.PI * 2);
      ctx.fill();
      for (var j = 0; j < sp.sparks.length; j++) {
        var s = sp.sparks[j];
        s.x += s.vx; s.y += s.vy;
        s.vx *= 0.97; s.vy *= 0.97;
        s.life -= 0.04;
        if (s.life <= 0) continue;
        ctx.globalAlpha = s.life * 0.8;
        ctx.fillStyle = hexToRgba(dot, 1);
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r * s.life, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
  function step() {
    if (!document.hidden) {
      ctx.clearRect(0, 0, W, H);
      var speed = settings.speed;
      var lineColor = hexToRgba(colors.line, 0.10);
      var dotColor = hexToRgba(colors.dot, 1);
      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        if (pointer.down) {
          var dx = pointer.x - p.x, dy = pointer.y - p.y;
          var dist = Math.hypot(dx, dy) || 1;
          var force = 0.58 * speed;
          p.vx += (dx / dist) * force + (-dy / dist) * force * 0.10;
          p.vy += (dy / dist) * force + (dx / dist) * force * 0.10;
          if (dist < 54) { p.vx *= 0.80; p.vy *= 0.80; }
        } else {
          p.vx += (Math.random() - 0.5) * 0.012 * speed;
          p.vy += (Math.random() - 0.5) * 0.012 * speed;
        }
        p.vx *= 0.965; p.vy *= 0.965;
        var sp = Math.hypot(p.vx, p.vy);
        var maxSpeed = (pointer.down ? 8.0 : (scatter > 0.03 ? 6.5 : 1.1)) * speed;
        if (!pointer.down) scatter *= 0.985;
        if (sp > maxSpeed) { p.vx = p.vx / sp * maxSpeed; p.vy = p.vy / sp * maxSpeed; }
        p.x += p.vx; p.y += p.vy;
        if (p.x < -20) p.x = W + 20; if (p.x > W + 20) p.x = -20;
        if (p.y < -20) p.y = H + 20; if (p.y > H + 20) p.y = -20;
        for (var j = i + 1; j < particles.length; j++) {
          var q = particles[j];
          var d = Math.hypot(p.x - q.x, p.y - q.y);
          if (d < 92) {
            ctx.strokeStyle = lineColor;
            ctx.lineWidth = 1;
            ctx.globalAlpha = (1 - d / 92) * 0.5;
            ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
          }
        }
        ctx.globalAlpha = p.a;
        ctx.fillStyle = dotColor;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }
      drawSplashes();
      ctx.globalAlpha = 1;
    }
    requestAnimationFrame(step);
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
      var angle = Math.random() * Math.PI * 2;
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
  function bootParticles() {
    init();
  }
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
        color: settings.color,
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
