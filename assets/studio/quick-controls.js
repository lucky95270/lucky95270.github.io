/* Studio 右上角常驻快捷控制：字号缩放、动效氛围、语言、主题 */
(function () {
  'use strict';
  var root = document.documentElement;
  var bar = document.getElementById('studio-quickbar');
  if (!bar) return;
  var app = document.getElementById('app');
  var SCALES = [0.9, 1, 1.1, 1.2];
  var LANG_META = [
    ['zh', '中文'], ['en', 'English'], ['ja', '日本語'], ['ko', '한국어'], ['es', 'Español'],
    ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português'], ['ru', 'Русский'], ['vi', 'Tiếng Việt']
  ];
  var LABELS = {
    zh: { font: '字号', effects: '动效', lang: '语言', theme: '主题', effectsTitle: '动效与氛围', ambient: '主题氛围光', pointer: '鼠标聚焦氛围光', dynamic: '动态背景', particles: '动态粒子', staticImage: '静态图片背景', langTitle: '界面语言', themeTitle: '主题与明暗' },
    en: { font: 'Font', effects: 'Effects', lang: 'Language', theme: 'Theme', effectsTitle: 'Motion & ambience', ambient: 'Theme ambient light', pointer: 'Pointer focus glow', dynamic: 'Dynamic background', particles: 'Dynamic particles', staticImage: 'Static image background', langTitle: 'Interface language', themeTitle: 'Theme & mode' },
    ja: { font: '文字サイズ', effects: 'エフェクト', lang: '言語', theme: 'テーマ', effectsTitle: '動きと雰囲気', ambient: 'テーマ環境光', pointer: 'ポインター光', dynamic: '動く背景', particles: 'パーティクル', staticImage: '静止画背景', langTitle: '表示言語', themeTitle: 'テーマと明暗' },
    ko: { font: '글자 크기', effects: '효과', lang: '언어', theme: '테마', effectsTitle: '효과와 분위기', ambient: '테마 앰비언트', pointer: '포인터 포커스', dynamic: '동적 배경', particles: '파티클', staticImage: '정적 이미지 배경', langTitle: '인터페이스 언어', themeTitle: '테마와 명암' },
    es: { font: 'Fuente', effects: 'Efectos', lang: 'Idioma', theme: 'Tema', effectsTitle: 'Movimiento y ambiente', ambient: 'Luz ambiental', pointer: 'Foco del puntero', dynamic: 'Fondo dinámico', particles: 'Partículas', staticImage: 'Fondo estático', langTitle: 'Idioma de interfaz', themeTitle: 'Tema y modo' },
    fr: { font: 'Police', effects: 'Effets', lang: 'Langue', theme: 'Thème', effectsTitle: 'Mouvement et ambiance', ambient: 'Lumière d’ambiance', pointer: 'Halo du pointeur', dynamic: 'Fond animé', particles: 'Particules', staticImage: 'Fond statique', langTitle: 'Langue de l’interface', themeTitle: 'Thème et mode' },
    de: { font: 'Schrift', effects: 'Effekte', lang: 'Sprache', theme: 'Design', effectsTitle: 'Bewegung & Atmosphäre', ambient: 'Umgebungslicht', pointer: 'Zeigerlicht', dynamic: 'Dynamischer Hintergrund', particles: 'Partikel', staticImage: 'Statischer Hintergrund', langTitle: 'Sprache der Oberfläche', themeTitle: 'Design & Modus' },
    pt: { font: 'Fonte', effects: 'Efeitos', lang: 'Idioma', theme: 'Tema', effectsTitle: 'Movimento e ambiente', ambient: 'Luz ambiente', pointer: 'Foco do ponteiro', dynamic: 'Fundo dinâmico', particles: 'Partículas', staticImage: 'Fundo estático', langTitle: 'Idioma da interface', themeTitle: 'Tema e modo' },
    ru: { font: 'Шрифт', effects: 'Эффекты', lang: 'Язык', theme: 'Тема', effectsTitle: 'Движение и атмосфера', ambient: 'Фоновый свет', pointer: 'Свет указателя', dynamic: 'Динамический фон', particles: 'Частицы', staticImage: 'Статичный фон', langTitle: 'Язык интерфейса', themeTitle: 'Тема и режим' },
    vi: { font: 'Cỡ chữ', effects: 'Hiệu ứng', lang: 'Ngôn ngữ', theme: 'Giao diện', effectsTitle: 'Chuyển động & không khí', ambient: 'Ánh sáng nền', pointer: 'Vệt sáng con trỏ', dynamic: 'Nền chuyển động', particles: 'Hạt chuyển động', staticImage: 'Nền ảnh tĩnh', langTitle: 'Ngôn ngữ giao diện', themeTitle: 'Giao diện & sáng tối' }
  };
  function readLS(key, fallback) { try { var raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; } }
  function writeLS(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }
  var scale = Number(readLS('studio_ui_scale_v1', 1)) || 1;
  if (SCALES.indexOf(scale) < 0) scale = 1;
  var lang = String(readLS('studio_lang_v1', 'zh') || 'zh');
  if (!LABELS[lang]) lang = 'zh';
  var effects = readLS('studio_effects_v1', {});
  effects = {
    ambient: effects && typeof effects.ambient === 'boolean' ? effects.ambient : true,
    pointer: effects && typeof effects.pointer === 'boolean' ? effects.pointer : true,
    particles: effects && typeof effects.particles === 'boolean' ? effects.particles : true,
    dynamic: effects && typeof effects.dynamic === 'boolean' ? effects.dynamic : true,
    staticImage: effects && typeof effects.staticImage === 'boolean' ? effects.staticImage : false
  };

  function applyScale() {
    if (!app) return;
    if (scale === 1) {
      app.style.removeProperty('zoom');
      app.style.removeProperty('width');
      app.style.removeProperty('height');
    } else {
      app.style.zoom = String(scale);
      app.style.width = Math.round(window.innerWidth / scale) + 'px';
      app.style.height = Math.round(window.innerHeight / scale) + 'px';
    }
    bar.querySelector('[data-sq-label="font"]').textContent = LABELS[lang].font + ' ' + Math.round(scale * 100) + '%';
  }
  window.addEventListener('resize', function () { if (scale !== 1) applyScale(); });
  function applyEffects() {
    root.classList.toggle('studio-fx-ambient', effects.ambient);
    root.classList.toggle('studio-fx-no-ambient', !effects.ambient);
    root.classList.toggle('studio-fx-no-pointer', !effects.pointer);
    root.classList.toggle('studio-fx-no-dynamic', !effects.dynamic);
    root.classList.toggle('studio-fx-no-particles', !effects.particles);
    root.classList.toggle('studio-fx-static-image', !!effects.staticImage);
    bar.querySelectorAll('[data-sq-fx]').forEach(function (b) {
      b.setAttribute('aria-pressed', effects[b.getAttribute('data-sq-fx')] ? 'true' : 'false');
    });
    if (effects.dynamic && effects.ambient && !effects.staticImage) startParticles(); else stopParticles();
  }
  function applyLabels() {
    var L = LABELS[lang];
    bar.querySelectorAll('[data-sq-label]').forEach(function (el) {
      var k = el.getAttribute('data-sq-label');
      if (k === 'font') el.textContent = L.font + ' ' + Math.round(scale * 100) + '%';
      else if (L[k]) el.textContent = L[k];
    });
    var current = LANG_META.filter(function (x) { return x[0] === lang; })[0];
    var langBtn = bar.querySelector('[data-sq-popbtn="lang"] .sq-lbl');
    if (langBtn) langBtn.textContent = L.lang + (current && lang !== 'zh' ? ' · ' + current[0].toUpperCase() : '');
    bar.setAttribute('aria-label', L.effectsTitle);
    root.setAttribute('lang', lang === 'zh' ? 'zh-CN' : lang);
    root.setAttribute('data-studio-lang', lang);
    bar.querySelectorAll('[data-sq-lang]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-sq-lang') === lang); });
  }
  function syncTheme() {
    var th = root.getAttribute('data-theme-id') || root.getAttribute('data-theme') || 'light';
    bar.querySelectorAll('[data-sq-theme]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-sq-theme') === th); });
  }
  function chooseTheme(id) {
    if (window.StudioTheme && typeof window.StudioTheme.apply === 'function') window.StudioTheme.apply(id);
    else { var legacy = document.getElementById('set-theme'); if (legacy) { legacy.value = id; } var btn = document.getElementById('btn-theme'); if (btn && (id === 'dark' || id === 'light')) btn.click(); }
    setTimeout(syncTheme, 40);
  }
  function closePops(except) {
    bar.querySelectorAll('[data-sq-pop]').forEach(function (p) { if (except && p === except) return; p.hidden = true; });
    bar.querySelectorAll('[data-sq-popbtn]').forEach(function (b) {
      var pop = bar.querySelector('[data-sq-pop="' + b.getAttribute('data-sq-popbtn') + '"]');
      b.setAttribute('aria-expanded', String(!!(pop && !pop.hidden)));
    });
  }
  bar.querySelectorAll('[data-sq-popbtn]').forEach(function (b) {
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      var pop = bar.querySelector('[data-sq-pop="' + b.getAttribute('data-sq-popbtn') + '"]');
      if (!pop) return;
      var open = pop.hidden;
      closePops(pop); pop.hidden = !open;
      b.setAttribute('aria-expanded', String(open));
    });
  });
  document.addEventListener('click', function (e) { if (!e.target.closest('.studio-quickbar')) closePops(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePops(); });
  bar.querySelector('[data-sq="font"]').addEventListener('click', function () {
    var i = SCALES.indexOf(scale); scale = SCALES[(i + 1) % SCALES.length];
    writeLS('studio_ui_scale_v1', scale); applyScale();
  });
  bar.querySelectorAll('[data-sq-fx]').forEach(function (b) {
    b.addEventListener('click', function () {
      var key = b.getAttribute('data-sq-fx');
      effects[key] = b.getAttribute('aria-pressed') !== 'true';
      if (key === 'staticImage' && effects.staticImage) effects.dynamic = false;
      writeLS('studio_effects_v1', effects); applyEffects(); applyLabels();
    });
  });
  bar.querySelectorAll('[data-sq-lang]').forEach(function (b) {
    b.addEventListener('click', function () { lang = b.getAttribute('data-sq-lang'); if (!LABELS[lang]) lang = 'zh'; writeLS('studio_lang_v1', lang); applyLabels(); closePops(); });
  });
  bar.querySelector('[data-sq-theme-toggle]').addEventListener('click', function () {
    var th = root.getAttribute('data-theme-id') || root.getAttribute('data-theme');
    var dark = root.getAttribute('data-theme') === 'dark';
    chooseTheme(dark ? (th === 'lume-dark' ? 'lume' : 'light') : (th === 'lume' ? 'lume-dark' : 'dark'));
  });
  bar.querySelectorAll('[data-sq-theme]').forEach(function (b) {
    b.addEventListener('click', function () { chooseTheme(b.getAttribute('data-sq-theme')); closePops(); });
  });
  var glow = document.getElementById('studio-pointer-glow');
  window.addEventListener('pointermove', function (e) {
    if (e.pointerType === 'touch') return;
    root.style.setProperty('--sq-px', e.clientX + 'px');
    root.style.setProperty('--sq-py', e.clientY + 'px');
  }, { passive: true });

  /* 轻量动态粒子（低数量、低透明度，性能友好） */
  var canvas = document.getElementById('studio-particle-canvas');
  var ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
  var dots = [], raf = 0, W = 0, H = 0, dpr = 1;
  function resizeCanvas() {
    if (!canvas) return;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.floor(W * dpr); canvas.height = Math.floor(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function seedDots() {
    dots = [];
    var count = W < 700 ? 14 : 26;
    for (var i = 0; i < count; i++) dots.push({ x: Math.random() * W, y: Math.random() * H, r: 1 + Math.random() * 2.2, vx: (Math.random() - .5) * .18, vy: (Math.random() - .5) * .18, a: .15 + Math.random() * .3 });
  }
  function drawParticles() {
    if (!ctx) return;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!effects.particles || !effects.dynamic || !effects.ambient || effects.staticImage || document.hidden) { raf = 0; return; }
    ctx.clearRect(0, 0, W, H);
    var accent = getComputedStyle(root).getPropertyValue('--accent').trim() || '#0a84ff';
    dots.forEach(function (d) {
      d.x += d.vx; d.y += d.vy;
      if (d.x < -10) d.x = W + 10; if (d.x > W + 10) d.x = -10;
      if (d.y < -10) d.y = H + 10; if (d.y > H + 10) d.y = -10;
      ctx.globalAlpha = d.a; ctx.fillStyle = accent;
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
    if (!reduce) raf = requestAnimationFrame(drawParticles);
  }
  function startParticles() {
    if (!ctx || raf) return;
    if (!W || !H) { resizeCanvas(); seedDots(); }
    raf = requestAnimationFrame(drawParticles);
  }
  function stopParticles() {
    if (raf) cancelAnimationFrame(raf); raf = 0;
    if (ctx && W && H) ctx.clearRect(0, 0, W, H);
  }
  window.addEventListener('resize', function () { resizeCanvas(); seedDots(); if (effects.dynamic) startParticles(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && effects.dynamic) startParticles(); });
  new MutationObserver(function () { syncTheme(); }).observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-theme-id'] });

  (function populateStudioThemes() {
    var listEl = document.getElementById('sq-theme-list');
    if (!listEl || !window.StudioTheme || !Array.isArray(window.StudioTheme.list)) return;
    listEl.innerHTML = window.StudioTheme.list.map(function (t) {
      var id = String(t.id || '').replace(/[^a-z0-9_-]/gi, '');
      var label = String(t.label || id).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; });
      return '<button type="button" class="sq-theme" data-sq-theme="' + id + '"><span class="swatch swatch-' + id + '"></span><span>' + label + '</span><b>✓</b></button>';
    }).join('');
    listEl.querySelectorAll('[data-sq-theme]').forEach(function (b) {
      b.addEventListener('click', function () { chooseTheme(b.getAttribute('data-sq-theme')); closePops(); });
    });
  })();
  applyScale(); applyEffects(); applyLabels(); syncTheme();
  if (ctx) { resizeCanvas(); seedDots(); }
  window.addEventListener('load', function () { if (ctx) { resizeCanvas(); seedDots(); } applyEffects(); });
})();
