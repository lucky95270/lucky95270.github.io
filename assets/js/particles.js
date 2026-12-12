/* 硅上微光 · 首页粒子流
   随机漂移；按下时缓慢汇聚，拖动时跟随，松开后缓慢散开。 */
(function () {
  'use strict';
  var canvas = document.getElementById('particle-canvas');
  if (!canvas) return;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx) return;
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var W = 0, H = 0;
  var particles = [];
  var pointer = { x: 0, y: 0, down: false, active: false };
  var scatter = 0;
  var colors = { dot: 'rgba(154,107,63,0.55)', line: 'rgba(154,107,63,0.12)' };

  function readColors() {
    var cs = getComputedStyle(document.documentElement);
    var accent = cs.getPropertyValue('--accent').trim() || '#9a6b3f';
    colors.dot = accent;
    colors.line = accent;
  }
  function hexToRgba(hex, a) {
    hex = hex.replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(function (c) { return c + c; }).join('');
    var n = parseInt(hex, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function resize() {
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.floor(W * dpr); canvas.height = Math.floor(H * dpr);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var count = W < 640 ? 55 : 110;
    while (particles.length < count) particles.push(makeParticle());
    if (particles.length > count) particles.length = count;
  }
  function makeParticle() {
    return {
      x: Math.random() * W, y: Math.random() * H,
      vx: (Math.random() - 0.5) * 0.35, vy: (Math.random() - 0.5) * 0.35,
      r: 0.8 + Math.random() * 1.6, a: 0.25 + Math.random() * 0.45
    };
  }
  function step() {
    ctx.clearRect(0, 0, W, H);
    scatter *= 0.985;
    var lineColor = hexToRgba(colors.line, 0.10);
    var dotColor = hexToRgba(colors.dot, 1);
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      if (pointer.down) {
        var dx = pointer.x - p.x, dy = pointer.y - p.y;
        var dist = Math.hypot(dx, dy) || 1;
        var force = 0.06;
        p.vx += (dx / dist) * force; p.vy += (dy / dist) * force;
        if (dist < 90) { p.vx *= 0.9; p.vy *= 0.9; }
      } else {
        p.vx += (Math.random() - 0.5) * 0.012; p.vy += (Math.random() - 0.5) * 0.012;
      }
      p.vx *= 0.965; p.vy *= 0.965;
      var speed = Math.hypot(p.vx, p.vy);
      var maxSpeed = pointer.down ? 3.2 : 0.9;
      if (speed > maxSpeed) { p.vx = p.vx / speed * maxSpeed; p.vy = p.vy / speed * maxSpeed; }
      p.x += p.vx; p.y += p.vy;
      if (p.x < -20) p.x = W + 20; if (p.x > W + 20) p.x = -20;
      if (p.y < -20) p.y = H + 20; if (p.y > H + 20) p.y = -20;
      // 连线
      for (var j = i + 1; j < particles.length; j++) {
        var q = particles[j];
        var d = Math.hypot(p.x - q.x, p.y - q.y);
        if (d < 92) {
          ctx.strokeStyle = lineColor;
          ctx.globalAlpha = (1 - d / 92) * 0.5;
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
        }
      }
      ctx.globalAlpha = p.a;
      ctx.fillStyle = dotColor;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(step);
  }
  function onDown(e) {
    pointer.down = true;
    pointer.x = e.clientX; pointer.y = e.clientY;
  }
  function onMove(e) {
    pointer.x = e.clientX; pointer.y = e.clientY;
  }
  function onUp() {
    if (!pointer.down) return;
    pointer.down = false;
    // 散开：施加一个向外的缓慢冲量
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      var dx = p.x - pointer.x, dy = p.y - pointer.y;
      var d = Math.hypot(dx, dy) || 1;
      var f = Math.min(2.2, 40 / d);
      p.vx += (dx / d) * f; p.vy += (dy / d) * f;
    }
  }
  function init() {
    if (reduce) { canvas.style.display = 'none'; return; }
    readColors();
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('pointercancel', onUp, { passive: true });
    window.addEventListener('mg-theme', readColors);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) requestAnimationFrame(step);
    });
    requestAnimationFrame(step);
  }
  init();
})();
