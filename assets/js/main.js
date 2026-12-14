/* 站点 · 交互脚本：主题 / 语言 / 菜单 / 搜索 / 阅读进度 / 文章统计 */
(function () {
  'use strict';
  var root = document.documentElement;
  var D = window.MG_I18N || {};
  var t = function (key) { return (D[root.getAttribute('data-lang') || 'zh'] || D.zh || {})[key] || key; };
  var $ = function (sel, ctx) { return (ctx || document).querySelector(sel); };
  var $$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); };

  /* ---------- 语言 ---------- */
  var LANG_META = {
    zh: { flag: '🇨🇳' }, en: { flag: '🇺🇸' }, ru: { flag: '🇷🇺' }, vi: { flag: '🇻🇳' }, es: { flag: '🇪🇸' },
    pt: { flag: '🇵🇹' }, fr: { flag: '🇫🇷' }, de: { flag: '🇩🇪' }, ja: { flag: '🇯🇵' }, ko: { flag: '🇰🇷' }
  };
  function applyLang(lang) {
    lang = D[lang] ? lang : 'zh';
    root.setAttribute('data-lang', lang);
    root.setAttribute('lang', lang === 'zh' ? 'zh-CN' : lang);
    try { localStorage.setItem('mg-lang', lang); } catch (e) {}
    $$('[data-i18n]').forEach(function (el) {
      var key = el.getAttribute('data-i18n');
      if (key) el.textContent = t(key);
    });
    var short = { zh: '中', en: 'EN', ru: 'RU', vi: 'VI', es: 'ES', pt: 'PT', fr: 'FR', de: 'DE', ja: '日', ko: '한' }[lang] || '中';
    $$('[data-lang-label]').forEach(function (el) { el.textContent = short; });
    $$('.menu-lang [data-lang]').forEach(function (el) { el.classList.toggle('active', el.getAttribute('data-lang') === lang); });
    var input = $('[data-search-input]');
    if (input) input.setAttribute('placeholder', t('search.placeholder'));
    var hint = $('.search-hint');
    if (hint) hint.innerHTML = t('search.hint').replace(/↑ ↓|Enter|Esc/g, function (k) { return '<kbd>' + k + '</kbd>'; });
    updateReadingLabels();
  }

  /* ---------- 主题 ---------- */
  var THEME_NAMES = { snow: '纯白', ivory: '象牙白', cream: '米白', paper: '暖纸', aurora: '极光', sky: '天空', sakura: '樱花', mint: '薄荷', sunset: '日落', forest: '森林', midnight: '午夜', graphite: '石墨', mono: '极简' };
  var THEME_COLORS = { snow: '#ffffff', ivory: '#faf6ec', cream: '#fdf8f0', paper: '#f5efe4', aurora: '#f6f7fb', sky: '#f2f8ff', sakura: '#fff5f8', mint: '#f1fbf7', sunset: '#fff7f0', forest: '#f2f7f2', midnight: '#0b0f1a', graphite: '#17181b', mono: '#ffffff' };
  var DEFAULT_SITE_THEME = root.getAttribute('data-site-default-theme') || 'ivory';
  function readCookie(name) {
    var m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }
  function writeCookie(name, value) {
    try { document.cookie = name + '=' + encodeURIComponent(value) + '; path=/; max-age=31536000; SameSite=Lax'; } catch (e) {}
  }
  function removeCookie(name) {
    try { document.cookie = name + '=; path=/; max-age=0; SameSite=Lax'; } catch (e) {}
  }
  function readSavedTheme() {
    var theme = '';
    try { theme = localStorage.getItem('mg-theme') || ''; } catch (e) {}
    theme = theme || readCookie('mg_theme');
    return THEME_NAMES[theme] ? theme : '';
  }
  function readDefaultTheme() {
    var theme = '';
    try { theme = localStorage.getItem('mg-default-theme') || ''; } catch (e) {}
    theme = theme || readCookie('mg_default_theme');
    return THEME_NAMES[theme] ? theme : DEFAULT_SITE_THEME;
  }
  function saveTheme(theme) {
    try { localStorage.setItem('mg-theme', theme); } catch (e) {}
    writeCookie('mg_theme', theme);
  }
  function clearSavedTheme() {
    try { localStorage.removeItem('mg-theme'); } catch (e) {}
    removeCookie('mg_theme');
  }
  function saveDefaultTheme(theme) {
    try { localStorage.setItem('mg-default-theme', theme); } catch (e) {}
    writeCookie('mg_default_theme', theme);
  }
  function clearDefaultTheme() {
    try { localStorage.removeItem('mg-default-theme'); } catch (e) {}
    removeCookie('mg_default_theme');
  }
  function updateDefaultLabels() {
    var def = readDefaultTheme();
    $$('[data-default-theme-name]').forEach(function (el) { el.textContent = THEME_NAMES[def] || def; });
  }
  function applyTheme(theme, opts) {
    if (!THEME_NAMES[theme]) theme = readDefaultTheme();
    root.setAttribute('data-theme', theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && THEME_COLORS[theme]) meta.setAttribute('content', THEME_COLORS[theme]);
    $$('[data-theme-name]').forEach(function (el) { el.textContent = THEME_NAMES[theme] || theme; });
    if (!opts || opts.persist !== false) saveTheme(theme);
    try { window.dispatchEvent(new Event('mg-theme')); } catch (e) {}
    var icons = { snow: '⬜', ivory: '🟨', cream: '🟡', paper: '📜', aurora: '🌅', sky: '🌤️', sakura: '🌸', mint: '🌿', sunset: '🌇', forest: '🌲', midnight: '🌙', graphite: '🌑', mono: '◻️' };
    $$('[data-theme-icon]').forEach(function (el) { el.textContent = icons[theme] || '🎨'; });
    $$('[data-theme-set]').forEach(function (el) { el.classList.toggle('active', el.getAttribute('data-theme-set') === theme); });
    updateDefaultLabels();
    var frame = $('iframe.giscus-frame');
    if (frame) frame.contentWindow.postMessage({ giscus: { setConfig: { theme: theme === 'midnight' ? 'dark' : 'light' } } }, 'https://giscus.app');
  }

  /* ---------- 下拉菜单 ---------- */
  function initDropdowns() {
    $$('.dropdown [aria-haspopup]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var dd = btn.closest('.dropdown');
        var open = dd.classList.contains('open');
        $$('.dropdown.open').forEach(function (d) { if (d !== dd) { d.classList.remove('open'); $('[aria-haspopup]', d).setAttribute('aria-expanded', 'false'); } });
        dd.classList.toggle('open', !open);
        btn.setAttribute('aria-expanded', String(!open));
      });
    });
    $$('.nav-trigger').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var item = btn.closest('.nav-item');
        var open = item.classList.contains('open');
        $$('.nav-item.open').forEach(function (i) { i.classList.remove('open'); });
        item.classList.toggle('open', !open);
        btn.setAttribute('aria-expanded', String(!open));
      });
    });
    document.addEventListener('click', function (e) {
      if (e.target && e.target.closest && e.target.closest('.dropdown')) return;
      $$('.dropdown.open').forEach(function (d) { d.classList.remove('open'); $('[aria-haspopup]', d).setAttribute('aria-expanded', 'false'); });
      $$('.nav-item.open').forEach(function (i) { i.classList.remove('open'); });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        $$('.dropdown.open, .nav-item.open').forEach(function (d) { d.classList.remove('open'); });
        if (!searchOverlay.hidden) closeSearch();
      }
    });
  }

  /* ---------- 侧栏开关（手机抽屉 / 桌面折叠后的展开） ---------- */
  function setSidebarOpen(open) {
    var sidebar = $('[data-sidebar]') || $('[data-nav]');
    var overlay = $('[data-sidebar-overlay]');
    var toggle = $('[data-nav-toggle]');
    if (!sidebar) return;
    sidebar.classList.toggle('open', open);
    document.body.classList.toggle('sidebar-open', open);
    if (overlay) { overlay.hidden = !open; overlay.classList.toggle('show', open); }
    if (toggle) toggle.setAttribute('aria-expanded', String(open));
  }
  function initNav() {
    var toggle = $('[data-nav-toggle]');
    var sidebar = $('[data-sidebar]') || $('[data-nav]');
    var overlay = $('[data-sidebar-overlay]');
    if (!toggle || !sidebar) return;
    toggle.addEventListener('click', function () { setSidebarOpen(!sidebar.classList.contains('open')); });
    if (overlay) overlay.addEventListener('click', function () { setSidebarOpen(false); });
    $$('.v2-nav a').forEach(function (a) {
      a.addEventListener('click', function () {
        if (window.innerWidth <= 1024 || document.body.classList.contains('sidebar-collapsed')) setSidebarOpen(false);
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && sidebar.classList.contains('open')) setSidebarOpen(false);
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth > 1024 && !document.body.classList.contains('sidebar-collapsed')) setSidebarOpen(false);
    });
  }

  /* ---------- 搜索 ---------- */
  var searchOverlay = $('[data-search]');
  var searchData = null;
  var searchIndex = -1;
  function openSearch() {
    if (!searchOverlay) return;
    searchOverlay.hidden = false;
    var input = $('[data-search-input]');
    if (input) { input.value = ''; input.focus(); }
    if (!searchData) loadSearch();
    renderResults([]);
  }
  function closeSearch() { if (searchOverlay) searchOverlay.hidden = true; }
  function loadSearch() {
    fetch('/search.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (data) { searchData = data; }).catch(function () { searchData = []; });
  }
  function renderResults(items) {
    var box = $('[data-search-results]');
    if (!box) return;
    box.innerHTML = '';
    searchIndex = items.length ? 0 : -1;
    items.forEach(function (item, i) {
      var a = document.createElement('a');
      a.className = 'search-result' + (i === 0 ? ' active' : '');
      a.href = item.url;
      a.innerHTML = '<span>' + escapeHtml(item.title) + '</span><small>' + escapeHtml((item.tags || []).join(' · ')) + '</small>';
      box.appendChild(a);
    });
    if (!items.length && searchData) {
      var p = document.createElement('div');
      p.className = 'search-result';
      p.textContent = '没有找到相关文章';
      box.appendChild(p);
    }
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function initFont() {
    var saved = '17';
    try { saved = localStorage.getItem('mg-font') || '17'; } catch (e) {}
    applyFont(saved);
    $$('[data-font]').forEach(function (el) {
      el.addEventListener('click', function () { applyFont(el.getAttribute('data-font')); closeMenus(); });
    });
  }
  function applyFont(size) {
    if (!/^1[5-9]$|^2[0-1]$/.test(size)) size = '17';
    document.documentElement.style.fontSize = size + 'px';
    try { localStorage.setItem('mg-font', size); } catch (e) {}
    $$('[data-font]').forEach(function (el) { el.classList.toggle('active', el.getAttribute('data-font') === size); });
  }

  /* ---------- 首页粒子设置 ---------- */
  function normalizeParticleSettings(raw) {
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
  function readParticleSettings() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem('mg-particles') || 'null'); } catch (e) {}
    return normalizeParticleSettings(raw);
  }
  function initParticleSettings() {
    var panel = $('[data-particle-panel]');
    if (!panel) return;
    var current = readParticleSettings();
    function paint() {
      var speed = $('[data-particle-speed]'), size = $('[data-particle-size]'), count = $('[data-particle-count]');
      if (speed) speed.value = current.speed;
      if (size) size.value = current.size;
      if (count) count.value = current.count || 110;
      $$('[data-particle-out]').forEach(function (el) {
        var k = el.getAttribute('data-particle-out');
        if (k === 'speed') el.textContent = current.speed.toFixed(1) + '×';
        if (k === 'size') el.textContent = current.size.toFixed(1) + '×';
        if (k === 'count') el.textContent = current.count > 0 ? String(current.count) : '自动';
      });
      $$('[data-particle-color]').forEach(function (el) {
        el.classList.toggle('active', (el.getAttribute('data-particle-color') || '').toLowerCase() === current.color.toLowerCase());
      });
      var picker = $('[data-particle-color-picker]');
      if (picker && /^#[0-9a-fA-F]{6}$/.test(current.color)) picker.value = current.color;
      $$('[data-particle-summary]').forEach(function (el) {
        var isDefault = current.speed === 1 && current.size === 1 && current.count === 0 && current.color === 'accent';
        if (isDefault) { el.textContent = '默认'; return; }
        el.textContent = current.speed.toFixed(1) + '× · ' + current.size.toFixed(1) + '× · ' + (current.count > 0 ? current.count : '自动');
      });
    }
    function commit(next) {
      current = normalizeParticleSettings(next);
      try { localStorage.setItem('mg-particles', JSON.stringify(current)); } catch (e) {}
      paint();
      try { window.dispatchEvent(new CustomEvent('mg-particles-change', { detail: current })); } catch (e) {}
    }
    function update(key, value) {
      var next = { speed: current.speed, size: current.size, count: current.count, color: current.color };
      next[key] = value;
      commit(next);
    }
    $$('[data-particle-speed]').forEach(function (el) { el.addEventListener('input', function () { update('speed', el.value); }); });
    $$('[data-particle-size]').forEach(function (el) { el.addEventListener('input', function () { update('size', el.value); }); });
    $$('[data-particle-count]').forEach(function (el) { el.addEventListener('input', function () { update('count', el.value); }); });
    $$('[data-particle-color]').forEach(function (el) {
      el.addEventListener('click', function () { update('color', el.getAttribute('data-particle-color') || 'accent'); });
    });
    $$('[data-particle-color-picker]').forEach(function (el) {
      el.addEventListener('input', function () { update('color', el.value); });
    });
    $$('[data-particle-reset]').forEach(function (el) {
      el.addEventListener('click', function () { commit({ speed: 1, size: 1, count: 0, color: 'accent' }); });
    });
    paint();
  }

  function initSidebarCollapse() {
    var btn = $('[data-sidebar-collapse]');
    if (!btn) return;
    var collapsed = false;
    try { collapsed = localStorage.getItem('mg-sidebar') === 'collapsed'; } catch (e) {}
    var apply = function (v) {
      document.body.classList.toggle('sidebar-collapsed', v);
      btn.textContent = '收起侧栏 ←';
      if (v) setSidebarOpen(false);
      try { localStorage.setItem('mg-sidebar', v ? 'collapsed' : 'open'); } catch (e) {}
    };
    apply(collapsed);
    btn.addEventListener('click', function () {
      if (document.body.classList.contains('sidebar-collapsed')) {
        setSidebarOpen(false);
      } else {
        apply(true);
      }
    });
  }

  function initBackTop() {
    var btn = $('[data-back-top]');
    if (!btn) return;
    var toggle = function () { btn.classList.toggle('show', window.scrollY > 500); };
    window.addEventListener('scroll', toggle, { passive: true });
    toggle();
  }

  function initShare() {
    var btn = $('[data-share]');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var data = { title: btn.getAttribute('data-title') || document.title, url: location.href };
      if (navigator.share) {
        navigator.share(data).catch(function () {});
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(location.href).then(function () {
          btn.textContent = '已复制'; toast('链接已复制'); setTimeout(function () { btn.textContent = '分享'; }, 1500);
        });
      }
    });
  }

  function initLightbox() {
    var imgs = $$('.post-content img');
    if (!imgs.length) return;
    var overlay = document.createElement('div');
    overlay.className = 'lightbox';
    overlay.innerHTML = '<img alt="" data-lb-img><button type="button" class="lightbox-close" aria-label="关闭">×</button>';
    document.body.appendChild(overlay);
    var lbImg = overlay.querySelector('[data-lb-img]');
    imgs.forEach(function (img) {
      img.addEventListener('click', function () {
        lbImg.src = img.src;
        lbImg.alt = img.alt || '';
        overlay.classList.add('show');
      });
    });
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || e.target.classList.contains('lightbox-close')) overlay.classList.remove('show');
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') overlay.classList.remove('show'); });
  }

  var toastTimer = null;
  function toast(msg) {
    var el = document.querySelector('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1800);
  }

  function initSearch() {
    if (!searchOverlay) return;
    $$('[data-search-open]').forEach(function (btn) { btn.addEventListener('click', openSearch); });
    var input = $('[data-search-input]');
    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase();
      if (!searchData) return;
      if (!q) { renderResults([]); return; }
      var items = searchData.filter(function (p) {
        var hay = (p.title + ' ' + (p.tags || []).join(' ') + ' ' + (p.description || '') + ' ' + (p.categories || []).join(' ')).toLowerCase();
        return hay.indexOf(q) >= 0;
      }).slice(0, 12);
      renderResults(items);
    });
    input.addEventListener('keydown', function (e) {
      var results = $$('.search-result', $('[data-search-results]'));
      if (!results.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        searchIndex = (searchIndex + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
        results.forEach(function (r, i) { r.classList.toggle('active', i === searchIndex); });
        results[searchIndex].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter' && searchIndex >= 0) {
        window.location.href = results[searchIndex].href;
      }
    });
    searchOverlay.addEventListener('click', function (e) { if (e.target === searchOverlay) closeSearch(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
        e.preventDefault(); openSearch();
      }
    });
  }

  /* ---------- 阅读时长 ---------- */
  function readingMinutes(textLength) { return Math.max(1, Math.round(textLength / 400)); }
  function updateReadingLabels() {
    $$('[data-reading-time]').forEach(function (el) {
      var article = el.closest('[data-reading-target]') || document.body;
      var len = (article.textContent || '').replace(/\s+/g, '').length;
      el.textContent = readingMinutes(len) + ' ' + t('time.min');
    });
    $$('[data-word-count]').forEach(function (el) {
      el.textContent = new Intl.NumberFormat().format(parseInt(el.getAttribute('data-word-count'), 10) || 0);
    });
    $$('[data-reading-for]').forEach(function (el) {
      var n = parseInt(el.getAttribute('data-reading-for'), 10) || 0;
      el.textContent = readingMinutes(n) + ' ' + t('time.min');
    });
  }

  /* ---------- 阅读进度 ---------- */
  function initProgress() {
    var bar = $('[data-reading-progress]');
    if (!bar) return;
    var ticking = false;
    function update() {
      var h = document.documentElement;
      var max = h.scrollHeight - h.clientHeight;
      bar.style.width = (max > 0 ? (h.scrollTop / max) * 100 : 0) + '%';
      ticking = false;
    }
    window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
    update();
  }

  /* ---------- 目录 ---------- */
  function initToc() {
    var toc = $('[data-toc]');
    if (!toc) return;
    var headings = $$('.post-content h2, .post-content h3');
    if (!headings.length) { var card = toc.closest('.toc-card'); if (card) card.style.display = 'none'; return; }
    headings.forEach(function (h) {
      if (!h.id) h.id = h.textContent.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^\w\u4e00-\u9fa5-]/g, '');
      var clone = h.cloneNode(true);
      var anchor = clone.querySelector('.heading-anchor');
      if (anchor) anchor.remove();
      var a = document.createElement('a');
      a.href = '#' + h.id;
      a.textContent = clone.textContent.trim();
      if (h.tagName === 'H3') a.className = 'toc-h3';
      toc.appendChild(a);
    });
    var links = $$('a', toc);
    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          var id = en.target.id;
          links.forEach(function (l) { l.classList.toggle('active', l.getAttribute('href') === '#' + id); });
        }
      });
    }, { rootMargin: '-20% 0px -70% 0px' });
    headings.forEach(function (h) { obs.observe(h); });
  }

  /* ---------- 文章统计（abacus 计数服务） ---------- */
  function initTocFab() {
    var fab = document.querySelector('[data-toc-fab]');
    var aside = document.querySelector('.post-aside');
    if (!fab || !aside) return;
    fab.addEventListener('click', function () {
      var body = aside.closest('.post-body');
      if (body) body.classList.remove('toc-hidden');
      aside.classList.toggle('mobile-open');
    });
    aside.addEventListener('click', function (e) { if (e.target.tagName === 'A') aside.classList.remove('mobile-open'); });
  }

  function initStats() {
    var box = $('[data-post-stats]');
    if (!box) return;
    var slug = box.getAttribute('data-slug') || location.pathname;
    var ns = box.getAttribute('data-namespace') || 'lucky95270';
    var enabled = box.getAttribute('data-enabled') !== 'false';
    var key = slug.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '');
    var today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    function setStat(name, val) { var el = $('[data-stat="' + name + '"]', box); if (el) el.textContent = val; }
    function fmtDateTime(v) {
      if (!v) return '';
      var d = v instanceof Date ? v : new Date(v);
      if (isNaN(d.getTime())) return String(v);
      function p(n) { return (n < 10 ? '0' : '') + n; }
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
    }
    var last = null;
    try { last = localStorage.getItem('mg-last-' + key); } catch (e) {}
    setStat('last', last ? fmtDateTime(last) : '—');
    try { localStorage.setItem('mg-last-' + key, fmtDateTime(new Date())); } catch (e) {}
    if (!enabled) return;
    var base = 'https://abacus.jasoncameron.dev';
    function hit(path) {
      return fetch(base + '/hit/' + ns + '/' + path, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    }
    hit('post-' + key).then(function (d) { if (d) setStat('total', d.value); });
    hit('post-' + key + '-' + today).then(function (d) { if (d) setStat('today', d.value); });
    /* 阅读时长：本机累计 + 本次计时 */
    var base = 0;
    try { base = parseInt(localStorage.getItem('mg-reading-' + key) || '0', 10) || 0; } catch (e) {}
    var seconds = 0;
    var readingEl = $('[data-stat="reading"]', box);
    function renderReading() {
      if (!readingEl) return;
      var total = base + seconds;
      var m = Math.floor(total / 60);
      var s = total % 60;
      readingEl.textContent = m > 0 ? (m + ' ' + t('time.min') + ' ' + s + ' ' + t('time.sec')) : (s + ' ' + t('time.sec'));
    }
    setInterval(function () {
      if (document.visibilityState === 'visible') { seconds++; renderReading(); }
    }, 1000);
    window.addEventListener('beforeunload', function () {
      try {
        var total = (parseInt(localStorage.getItem('mg-reading-' + key) || '0', 10) || 0) + seconds;
        localStorage.setItem('mg-reading-' + key, String(total));
      } catch (e) {}
    });
  }

  /* ---------- 正文增强：标题锚点 / 代码块 / 外链 / 图片 ---------- */
  function initHeadingAnchors() {
    $$('.post-content h2[id], .post-content h3[id]').forEach(function (h) {
      var a = document.createElement('a');
      a.className = 'heading-anchor';
      a.href = '#' + h.id;
      a.textContent = '#';
      a.setAttribute('aria-hidden', 'true');
      h.appendChild(a);
    });
  }

  function initCodeBlocks() {
    $$('.post-content pre').forEach(function (pre) {
      if (pre.closest('.tm-code-frame')) return;
      var code = pre.querySelector('code') || pre;
      var cls = (code.className || '') + ' ' + (pre.className || '');
      var m = cls.match(/language-([a-z0-9+#]+)/i);
      if (m) {
        var lang = document.createElement('span');
        lang.className = 'code-lang';
        lang.textContent = m[1];
        pre.appendChild(lang);
      }
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'copy-btn';
      btn.textContent = '复制';
      btn.addEventListener('click', function () {
        if (navigator.clipboard) {
          navigator.clipboard.writeText(code.textContent).then(function () {
            btn.textContent = '已复制';
            toast('代码已复制');
            setTimeout(function () { btn.textContent = '复制'; }, 1500);
          });
        }
      });
      pre.appendChild(btn);
    });
  }

  function initExternalLinks() {
    var host = location.hostname;
    $$('.post-content a[href^="http"]').forEach(function (a) {
      try {
        if (new URL(a.href).hostname !== host) {
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
        }
      } catch (e) {}
    });
  }

  function initLazyImages() {
    $$('.post-content img, .featured-card img').forEach(function (img) {
      img.loading = 'lazy';
      img.decoding = 'async';
    });
  }

  /* ---------- 页脚访问数 ---------- */
  function initSiteVisits() {
    var el = $('#site-visits');
    if (!el) return;
    var seen = false;
    try { seen = sessionStorage.getItem('mg-visited') === '1'; } catch (e) {}
    fetch('https://abacus.jasoncameron.dev/' + (seen ? 'get' : 'hit') + '/lucky95270/blog', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (d && typeof d.value === 'number') {
          if (!seen) { try { sessionStorage.setItem('mg-visited', '1'); } catch (e) {} }
          el.textContent = new Intl.NumberFormat().format(d.value);
        }
      })
      .catch(function () { el.textContent = '—'; });
  }

  /* ---------- 初始化 ---------- */
  function initViewToggles() {
    $$('[data-view-for]').forEach(function (group) {
      var name = group.getAttribute('data-view-for');
      var target = document.querySelector('[data-view-target="' + name + '"]');
      if (!target) return;
      var saved = 'grid';
      try { saved = localStorage.getItem('mg-view-' + name) || 'grid'; } catch (e) {}
      apply(saved);
      group.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-view]');
        if (!btn) return;
        apply(btn.getAttribute('data-view'));
      });
      function apply(v) {
        target.classList.toggle('view-list', v === 'list');
        $$('[data-view]', group).forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-view') === v); });
        try { localStorage.setItem('mg-view-' + name, v); } catch (e) {}
      }
    });
  }

  function initTocToggle() {
    var btn = document.querySelector('[data-toc-toggle]');
    var body = document.querySelector('.post-body');
    if (!btn || !body) return;
    var apply = function (hidden) {
      body.classList.toggle('toc-hidden', hidden);
      btn.textContent = hidden ? '显示目录' : '目录';
      btn.classList.toggle('active', !hidden);
      try { localStorage.setItem('mg-toc-hidden', hidden ? '1' : '0'); } catch (e) {}
    };
    var saved = false;
    try { saved = localStorage.getItem('mg-toc-hidden') === '1'; } catch (e) {}
    apply(saved);
    btn.addEventListener('click', function () { apply(!body.classList.contains('toc-hidden')); });
  }

  function initProjectFilter() {
    var bar = document.querySelector('[data-project-filters]');
    var grid = document.querySelector('[data-project-grid]');
    if (!bar || !grid) return;
    var cards = $$('.project-card', grid);
    bar.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-filter]');
      if (!btn) return;
      var f = btn.getAttribute('data-filter');
      $$('.filter-btn', bar).forEach(function (b) { b.classList.toggle('active', b === btn); });
      cards.forEach(function (c) {
        c.style.display = (f === 'all' || c.getAttribute('data-lang') === f) ? '' : 'none';
      });
    });
  }

  function initOwnerLink() {
    var owner = false;
    try { owner = localStorage.getItem('mg-owner') === '1'; } catch (e) {}
    if (!owner) return;
    var nav = $('.v2-nav') || $('[data-nav]');
    if (!nav || $('.nav-admin')) return;
    var a = document.createElement('a');
    a.className = 'v2-nav-link nav-admin';
    a.href = '/edit/';
    a.textContent = '编辑';
    nav.appendChild(a);
  }

  function init() {
    var lang = root.getAttribute('data-lang') || 'zh';
    applyLang(lang);
    $$('.menu-lang [data-lang]').forEach(function (el) {
      el.addEventListener('click', function () { applyLang(el.getAttribute('data-lang')); closeMenus(); });
    });
    var initialTheme = readSavedTheme() || root.getAttribute('data-theme') || DEFAULT_SITE_THEME;
    applyTheme(initialTheme, { persist: false });
    updateDefaultLabels();
    $$('[data-theme-set]').forEach(function (el) {
      el.addEventListener('click', function () { applyTheme(el.getAttribute('data-theme-set')); closeMenus(); });
    });
    $$('[data-theme-default]').forEach(function (el) {
      el.addEventListener('click', function () {
        var current = root.getAttribute('data-theme') || DEFAULT_SITE_THEME;
        saveDefaultTheme(current);
        clearSavedTheme();
        applyTheme(current, { persist: false });
        closeMenus();
      });
    });
    $$('[data-theme-reset-default]').forEach(function (el) {
      el.addEventListener('click', function () {
        clearDefaultTheme();
        clearSavedTheme();
        applyTheme(DEFAULT_SITE_THEME, { persist: false });
        closeMenus();
      });
    });
    initDropdowns();
    initNav();
    initSearch();
    initFont();
    initParticleSettings();
    initSidebarCollapse();
    initBackTop();
    initShare();
    initOwnerLink();
    initProjectFilter();
    initViewToggles();
    initTocToggle();
    initHeadingAnchors();
    initCodeBlocks();
    initExternalLinks();
    initLazyImages();
    initLightbox();
    initTocFab();
    initProgress();
    initToc();
    initStats();
    initSiteVisits();
    updateReadingLabels();
  }
  function closeMenus() { $$('.dropdown.open, .nav-item.open').forEach(function (d) { d.classList.remove('open'); }); }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
