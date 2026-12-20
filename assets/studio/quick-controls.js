/* Studio 右上角常驻设置：单图标 + 可滚动气泡菜单（字号 / 动效 / 语言 / 主题） */
(function () {
  'use strict';
  var root = document.documentElement;
  var bar = document.getElementById('studio-quickbar');
  if (!bar) return;
  var app = document.getElementById('app');
  var SCALES = [0.9, 1, 1.1, 1.2];
  var LANG_META = [['zh', '中文'], ['en', 'English'], ['ja', '日本語'], ['ko', '한국어'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português'], ['ru', 'Русский'], ['vi', 'Tiếng Việt']];
  var LABELS = {
    zh: { settings: '设置', fontTitle: '字号', effectsTitle: '动效与氛围', ambient: '主题氛围光', pointer: '鼠标聚焦氛围光', dynamic: '动态背景', particles: '动态粒子', staticImage: '静态图片背景', langTitle: '界面语言', themeTitle: '主题与明暗', themeBase: '基础', themeBlog: '博客主题', workbenchSettings: '工作台设置' },
    en: { settings: 'Settings', fontTitle: 'Font size', effectsTitle: 'Motion & ambience', ambient: 'Theme ambient light', pointer: 'Pointer focus glow', dynamic: 'Dynamic background', particles: 'Dynamic particles', staticImage: 'Static image background', langTitle: 'Interface language', themeTitle: 'Theme & mode', themeBase: 'Base', themeBlog: 'Blog themes', workbenchSettings: 'Workbench settings' },
    ja: { settings: '設定', fontTitle: '文字サイズ', effectsTitle: '動きと雰囲気', ambient: 'テーマ環境光', pointer: 'ポインター光', dynamic: '動く背景', particles: 'パーティクル', staticImage: '静止画背景', langTitle: '表示言語', themeTitle: 'テーマと明暗', themeBase: '基本', themeBlog: 'ブログテーマ', workbenchSettings: 'ワークベンチ設定' },
    ko: { settings: '설정', fontTitle: '글자 크기', effectsTitle: '효과와 분위기', ambient: '테마 앰비언트', pointer: '포인터 포커스', dynamic: '동적 배경', particles: '파티클', staticImage: '정적 이미지 배경', langTitle: '인터페이스 언어', themeTitle: '테마와 명암', themeBase: '기본', themeBlog: '블로그 테마', workbenchSettings: '작업대 설정' },
    es: { settings: 'Ajustes', fontTitle: 'Fuente', effectsTitle: 'Movimiento y ambiente', ambient: 'Luz ambiental', pointer: 'Foco del puntero', dynamic: 'Fondo dinámico', particles: 'Partículas', staticImage: 'Fondo estático', langTitle: 'Idioma de interfaz', themeTitle: 'Tema y modo', themeBase: 'Básico', themeBlog: 'Temas del blog', workbenchSettings: 'Ajustes del espacio' },
    fr: { settings: 'Réglages', fontTitle: 'Police', effectsTitle: 'Mouvement et ambiance', ambient: 'Lumière d’ambiance', pointer: 'Halo du pointeur', dynamic: 'Fond animé', particles: 'Particules', staticImage: 'Fond statique', langTitle: 'Langue de l’interface', themeTitle: 'Thème et mode', themeBase: 'Base', themeBlog: 'Thèmes du blog', workbenchSettings: 'Réglages de l’espace' },
    de: { settings: 'Einstellungen', fontTitle: 'Schrift', effectsTitle: 'Bewegung & Atmosphäre', ambient: 'Umgebungslicht', pointer: 'Zeigerlicht', dynamic: 'Dynamischer Hintergrund', particles: 'Partikel', staticImage: 'Statischer Hintergrund', langTitle: 'Sprache der Oberfläche', themeTitle: 'Design & Modus', themeBase: 'Basis', themeBlog: 'Blog-Designs', workbenchSettings: 'Arbeitsbereich-Einstellungen' },
    pt: { settings: 'Configurações', fontTitle: 'Fonte', effectsTitle: 'Movimento e ambiente', ambient: 'Luz ambiente', pointer: 'Foco do ponteiro', dynamic: 'Fundo dinâmico', particles: 'Partículas', staticImage: 'Fundo estático', langTitle: 'Idioma da interface', themeTitle: 'Tema e modo', themeBase: 'Base', themeBlog: 'Temas do blog', workbenchSettings: 'Configurações do espaço' },
    ru: { settings: 'Настройки', fontTitle: 'Шрифт', effectsTitle: 'Движение и атмосфера', ambient: 'Фоновый свет', pointer: 'Свет указателя', dynamic: 'Динамический фон', particles: 'Частицы', staticImage: 'Статичный фон', langTitle: 'Язык интерфейса', themeTitle: 'Тема и режим', themeBase: 'Базовые', themeBlog: 'Темы блога', workbenchSettings: 'Настройки рабочего места' },
    vi: { settings: 'Cài đặt', fontTitle: 'Cỡ chữ', effectsTitle: 'Chuyển động & không khí', ambient: 'Ánh sáng nền', pointer: 'Vệt sáng con trỏ', dynamic: 'Nền chuyển động', particles: 'Hạt chuyển động', staticImage: 'Nền ảnh tĩnh', langTitle: 'Ngôn ngữ giao diện', themeTitle: 'Giao diện & sáng tối', themeBase: 'Cơ bản', themeBlog: 'Giao diện blog', workbenchSettings: 'Cài đặt không gian' }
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
    var safe = 84;
    try {
      var rect = bar.getBoundingClientRect();
      var rightGap = Math.max(0, window.innerWidth - rect.right);
      safe = Math.ceil((rect.width + rightGap + (window.innerWidth <= 960 ? 6 : 8)) / (scale || 1));
    } catch (e) { safe = scale !== 1 ? Math.ceil(84 / scale) : 84; }
    root.style.setProperty('--studio-quick-safe', safe + 'px');
    if (app) {
      if (scale === 1) { app.style.removeProperty('zoom'); app.style.removeProperty('width'); app.style.removeProperty('height'); }
      else {
        app.style.zoom = String(scale);
        app.style.width = Math.round(window.innerWidth / scale) + 'px';
        app.style.height = Math.round(window.innerHeight / scale) + 'px';
      }
    }
    bar.querySelectorAll('[data-sq-scale]').forEach(function (b) { b.classList.toggle('active', Number(b.getAttribute('data-sq-scale')) === scale); });
  }
  window.addEventListener('resize', function () { applyScale(); });
  function applyEffects() {
    root.classList.toggle('studio-fx-ambient', effects.ambient);
    root.classList.toggle('studio-fx-no-ambient', !effects.ambient);
    root.classList.toggle('studio-fx-no-pointer', !effects.pointer);
    root.classList.toggle('studio-fx-no-dynamic', !effects.dynamic);
    root.classList.toggle('studio-fx-no-particles', !effects.particles);
    root.classList.toggle('studio-fx-static-image', !!effects.staticImage);
    bar.querySelectorAll('[data-sq-fx]').forEach(function (b) { b.setAttribute('aria-pressed', effects[b.getAttribute('data-sq-fx')] ? 'true' : 'false'); });
    if (effects.dynamic && effects.ambient && !effects.staticImage) startParticles(); else stopParticles();
  }
  function applyLabels() {
    var L = LABELS[lang];
    bar.querySelectorAll('[data-sq-label]').forEach(function (el) {
      var k = el.getAttribute('data-sq-label');
      if (L[k]) el.textContent = L[k];
    });
    bar.setAttribute('aria-label', L.settings);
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
    setTimeout(syncTheme, 40);
  }
  function closePops() {
    var active = document.activeElement;
    var hadOpen = false;
    bar.querySelectorAll('[data-sq-pop]').forEach(function (p) { if (!p.hidden) hadOpen = true; p.hidden = true; });
    bar.querySelectorAll('[data-sq-popbtn]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
    if (hadOpen && active && active.closest && active.closest('[data-sq-pop]')) {
      try { trigger.focus({ preventScroll: true }); } catch (e) {}
    }
  }
  var trigger = bar.querySelector('[data-sq-popbtn="all"]');
  trigger.addEventListener('click', function (e) {
    e.stopPropagation();
    var pop = bar.querySelector('[data-sq-pop="all"]');
    var open = pop.hidden;
    pop.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (open) setTimeout(function () { try { pop.focus({ preventScroll: true }); } catch (err) {} }, 0);
  });
  document.addEventListener('click', function (e) { if (!e.target.closest('.studio-quickbar')) closePops(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePops(); });
  bar.querySelectorAll('[data-sq-scale]').forEach(function (b) {
    b.addEventListener('click', function () { scale = Number(b.getAttribute('data-sq-scale')) || 1; writeLS('studio_ui_scale_v1', scale); applyScale(); });
  });
  bar.querySelectorAll('[data-sq-fx]').forEach(function (b) {
    b.addEventListener('click', function () {
      var key = b.getAttribute('data-sq-fx');
      effects[key] = b.getAttribute('aria-pressed') !== 'true';
      if (key === 'staticImage' && effects.staticImage) effects.dynamic = false;
      writeLS('studio_effects_v1', effects); applyEffects();
    });
  });
  bar.querySelectorAll('[data-sq-lang]').forEach(function (b) {
    b.addEventListener('click', function () { lang = b.getAttribute('data-sq-lang'); if (!LABELS[lang]) lang = 'zh'; writeLS('studio_lang_v1', lang); applyLabels(); });
  });
  bar.querySelectorAll('[data-sq-theme]').forEach(function (b) {
    b.addEventListener('click', function () { chooseTheme(b.getAttribute('data-sq-theme')); });
  });
  window.addEventListener('pointermove', function (e) {
    if (e.pointerType === 'touch') return;
    root.style.setProperty('--sq-px', e.clientX + 'px');
    root.style.setProperty('--sq-py', e.clientY + 'px');
  }, { passive: true });

  /* 轻量动态粒子 */
  var canvas = document.getElementById('studio-particle-canvas');
  var ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
  var dots = [], raf = 0, W = 0, H = 0, dpr = 1;
  function resizeCanvas() {
    if (!canvas || !ctx) return;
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
    raf = requestAnimationFrame(drawParticles);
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
  new MutationObserver(syncTheme).observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-theme-id'] });

  (function populateStudioThemes() {
    var listEl = document.getElementById('sq-theme-list');
    if (!listEl || !window.StudioTheme || !Array.isArray(window.StudioTheme.list)) return;
    listEl.innerHTML = window.StudioTheme.list.map(function (t) {
      var id = String(t.id || '').replace(/[^a-z0-9_-]/gi, '');
      var label = String(t.label || id).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; });
      return '<button type="button" class="sq-theme" data-sq-theme="' + id + '"><span class="swatch swatch-' + id + '"></span><span>' + label + '</span><b>✓</b></button>';
    }).join('');
    listEl.querySelectorAll('[data-sq-theme]').forEach(function (b) {
      b.addEventListener('click', function () { chooseTheme(b.getAttribute('data-sq-theme')); });
    });
    syncTheme();
  })();

  applyScale(); applyEffects(); applyLabels(); syncTheme();
  if (ctx) { resizeCanvas(); seedDots(); }
  window.addEventListener('load', function () { if (ctx) { resizeCanvas(); seedDots(); } applyEffects(); });
})();
