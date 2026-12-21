/* 站点 · 交互脚本：主题 / 语言 / 菜单 / 搜索 / 阅读进度 / 文章统计 */
(function () {
  'use strict';
  var root = document.documentElement;
  var D = window.MG_I18N || {};
  var t = function (key) {
    var lang = root.getAttribute('data-lang') || 'zh';
    var table = D[lang] || D.zh || {};
    return table[key] || (D.zh && D.zh[key]) || key;
  };
  var $ = function (sel, ctx) { return (ctx || document).querySelector(sel); };
  var $$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); };
  var overviewPromise = null;
  function prefGet() { try { return (window.MG_PREFS && window.MG_PREFS.get && window.MG_PREFS.get()) || {}; } catch (e) { return {}; } }
  function prefSet(patch, opts) { try { if (window.MG_PREFS && window.MG_PREFS.set) window.MG_PREFS.set(patch, opts); } catch (e) {} }
  function prefSetFlush() { try { if (window.MG_PREFS && window.MG_PREFS.flush) window.MG_PREFS.flush(true); } catch (e) {} }
  window.addEventListener('mg-i18n-extra', function (e) {
    var lang = e && e.detail && e.detail.lang;
    if (!lang || (root.getAttribute('data-lang') || 'zh') !== lang) return;
    applyLang(lang, { persist: false });
  });
  function scrollBehavior() { try { return (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'auto' : 'smooth'; } catch (e) { return 'smooth'; } }

  /* ---------- 语言 ---------- */
  var LANG_META = {
    zh: { flag: '🇨🇳' }, en: { flag: '🇺🇸' }, ru: { flag: '🇷🇺' }, vi: { flag: '🇻🇳' }, es: { flag: '🇪🇸' },
    pt: { flag: '🇵🇹' }, fr: { flag: '🇫🇷' }, de: { flag: '🇩🇪' }, ja: { flag: '🇯🇵' }, ko: { flag: '🇰🇷' }
  };
  function langHas(lang) { return !!(lang && D[lang] && Object.keys(D[lang]).length); }
  function applyLang(lang, opts) {
    if (!langHas(lang)) {
      // 目标语言包尚未加载：保留原语言，避免把界面清空成键名
      lang = root.getAttribute('data-lang') || 'zh';
    }
    root.setAttribute('data-lang', lang);
    root.setAttribute('lang', lang === 'zh' ? 'zh-CN' : lang);
    if (!opts || opts.persist !== false) prefSet({ lang: lang });
    $$('[data-i18n]').forEach(function (el) {
      var key = el.getAttribute('data-i18n');
      if (key) el.textContent = t(key);
    });
    $$('[data-i18n-aria]').forEach(function (el) {
      var key = el.getAttribute('data-i18n-aria');
      if (key) el.setAttribute('aria-label', t(key));
    });
    $$('[data-i18n-title]').forEach(function (el) {
      var key = el.getAttribute('data-i18n-title');
      if (key) el.setAttribute('title', t(key));
    });
    var short = { zh: '中', en: 'EN', ru: 'RU', vi: 'VI', es: 'ES', pt: 'PT', fr: 'FR', de: 'DE', ja: '日', ko: '한' }[lang] || '中';
    $$('[data-lang-label]').forEach(function (el) { el.textContent = short; });
    $$('.menu-lang [data-lang]').forEach(function (el) {
      var active = el.getAttribute('data-lang') === lang;
      el.classList.toggle('active', active);
      el.setAttribute('aria-checked', String(active));
    });
    var input = $('[data-search-input]');
    if (input) input.setAttribute('placeholder', t('search.placeholder'));
    var hint = $('.search-hint');
    if (hint) hint.innerHTML = t('search.hint').replace(/↑ ↓|Enter|Esc/g, function (k) { return '<kbd>' + k + '</kbd>'; });
    $$('.stat-tip[data-tip-key]').forEach(function (el) {
      el.textContent = t(el.getAttribute('data-tip-key'));
    });
    updateReadingLabels();
    var navToggle = $('[data-nav-toggle]');
    if (navToggle) {
      var navLabel = sidebarToggleLabel(document.body.classList.contains('sidebar-collapsed') && window.innerWidth > 1024);
      navToggle.setAttribute('aria-label', navLabel);
      navToggle.setAttribute('title', navLabel);
    }
    var sidebarCollapseBtn = $('[data-sidebar-collapse]');
    if (sidebarCollapseBtn) sidebarCollapseBtn.textContent = document.body.classList.contains('sidebar-collapsed') ? (t('nav.expandSidebar') + ' →') : (t('nav.closeSidebar') + ' ←');
    try { window.dispatchEvent(new CustomEvent('mg-lang')); } catch (e) {}
  }

  /* ---------- 主题 ---------- */
  var THEME_NAMES = { snow: '纯白', ivory: '象牙白', cream: '米白', paper: '暖纸', aurora: '极光', sky: '天空', sakura: '樱花', mint: '薄荷', sunset: '日落', forest: '森林', midnight: '午夜', graphite: '石墨', lume: 'Lume 玻璃', 'lume-dark': 'Lume 深色玻璃', mono: '极简' };
  var THEME_COLORS = { snow: '#ffffff', ivory: '#faf6ec', cream: '#fdf8f0', paper: '#f5efe4', aurora: '#f6f7fb', sky: '#f2f8ff', sakura: '#fff5f8', mint: '#f1fbf7', sunset: '#fff7f0', forest: '#f2f7f2', midnight: '#0b0f1a', graphite: '#17181b', lume: '#f5f5f7', 'lume-dark': '#101114', mono: '#ffffff' };
  function isDarkTheme(theme) { return theme === 'midnight' || theme === 'graphite' || theme === 'lume-dark'; }
  var themeSwitchTimer = null;
  var DEFAULT_SITE_THEME = root.getAttribute('data-site-default-theme') || 'ivory';
  function readSavedTheme() {
    var theme = prefGet().theme || '';
    return THEME_NAMES[theme] ? theme : '';
  }
  function readDefaultTheme() {
    var theme = prefGet().defaultTheme || '';
    return THEME_NAMES[theme] ? theme : DEFAULT_SITE_THEME;
  }
  function saveTheme(theme) { prefSet({ theme: theme }); }
  function clearSavedTheme() { prefSet({ theme: null }); }
  function saveDefaultTheme(theme) { prefSet({ defaultTheme: theme }); }
  function clearDefaultTheme() { prefSet({ defaultTheme: null }); }
  function updateDefaultLabels() {
    var def = readDefaultTheme();
    $$('[data-default-theme-name]').forEach(function (el) { el.textContent = THEME_NAMES[def] || def; });
  }
  function applyTheme(theme, opts) {
    if (!THEME_NAMES[theme]) theme = readDefaultTheme();
    // 切换瞬间禁用全站过渡，避免主题色/玻璃背景逐层过渡造成闪烁；下一帧后恢复。
    if (!root.classList.contains('mg-prefs-loading')) {
      root.classList.add('mg-theme-switching');
      if (themeSwitchTimer) clearTimeout(themeSwitchTimer);
      themeSwitchTimer = setTimeout(function () {
        themeSwitchTimer = null;
        root.classList.remove('mg-theme-switching');
      }, 180);
    }
    root.setAttribute('data-theme', theme);
    // 同标签页内存提示，用于下一次页面加载时避免主题闪白；保留尚未确认保存的 mg-pending 交接。
    try {
      if (window.MG_PREFS && typeof window.MG_PREFS.setThemeHint === 'function') window.MG_PREFS.setThemeHint(theme);
      else window.name = 'mg-theme:' + theme;
    } catch (e) {}
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && THEME_COLORS[theme]) meta.setAttribute('content', THEME_COLORS[theme]);
    $$('[data-theme-name]').forEach(function (el) { el.textContent = THEME_NAMES[theme] || theme; });
    if (!opts || opts.persist !== false) saveTheme(theme);
    try { window.dispatchEvent(new Event('mg-theme')); } catch (e) {}
    var icons = { snow: '⬜', ivory: '🟨', cream: '🟡', paper: '📜', aurora: '🌅', sky: '🌤️', sakura: '🌸', mint: '🌿', sunset: '🌇', forest: '🌲', midnight: '🌙', graphite: '🌑', lume: '🫧', 'lume-dark': '🌌', mono: '◻️' };
    $$('[data-theme-icon]').forEach(function (el) { el.textContent = icons[theme] || '🎨'; });
    $$('[data-theme-set]').forEach(function (el) { el.classList.toggle('active', el.getAttribute('data-theme-set') === theme); });
    updateDefaultLabels();
    var frame = $('iframe.giscus-frame');
    if (frame) frame.contentWindow.postMessage({ giscus: { setConfig: { theme: isDarkTheme(theme) ? 'dark' : 'light' } } }, 'https://giscus.app');
  }

  /* ---------- 下拉菜单 ---------- */
  function placeDropdownMenu(dd) {
    var menu = dd && dd.querySelector('.menu');
    if (!menu) return;
    menu.classList.remove('menu-up');
    if (!dd.classList.contains('open')) return;
    var trigger = dd.querySelector('[aria-haspopup]');
    if (!trigger) return;
    var tr = trigger.getBoundingClientRect();
    var mh = menu.getBoundingClientRect().height || menu.scrollHeight || 0;
    var spaceBelow = window.innerHeight - tr.bottom - 14;
    if (mh > spaceBelow && tr.top - 14 > spaceBelow) menu.classList.add('menu-up');
    // 侧栏设置菜单是内联展开的，靠下时只滚动侧栏自身，避免 scrollIntoView 带动页面跳动。
    try {
      if (getComputedStyle(menu).position === 'static') {
        setTimeout(function () {
          if (!dd.classList.contains('open')) return;
          var sidebar = menu.closest('.v2-sidebar');
          if (!sidebar) {
            try { menu.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() }); } catch (err) { menu.scrollIntoView(false); }
            return;
          }
          var sr = sidebar.getBoundingClientRect();
          var mr = menu.getBoundingClientRect();
          var pad = 14;
          var top = sidebar.scrollTop;
          if (mr.bottom > sr.bottom - pad) top += mr.bottom - sr.bottom + pad;
          else if (mr.top < sr.top + pad) top -= sr.top - mr.top + pad;
          top = Math.max(0, Math.min(top, sidebar.scrollHeight - sidebar.clientHeight));
          if (Math.abs(top - sidebar.scrollTop) > 1) {
            try { sidebar.scrollTo({ top: top, behavior: scrollBehavior() }); } catch (err) { sidebar.scrollTop = top; }
          }
        }, 40);
      }
    } catch (err) {}
  }
  function closeAllDropdowns(except) {
    $$('.dropdown.open').forEach(function (d) {
      if (d === except) return;
      d.classList.remove('open');
      var b = $('[aria-haspopup]', d); if (b) b.setAttribute('aria-expanded', 'false');
    });
    $$('.nav-item.open').forEach(function (i) {
      if (i === except) return;
      i.classList.remove('open');
      var b = $('.nav-trigger', i); if (b) b.setAttribute('aria-expanded', 'false');
    });
  }
  function initDropdowns() {
    $$('.dropdown [aria-haspopup]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var dd = btn.closest('.dropdown');
        var open = dd.classList.contains('open');
        closeAllDropdowns(dd);
        dd.classList.toggle('open', !open);
        btn.setAttribute('aria-expanded', String(!open));
        placeDropdownMenu(dd);
      });
    });
    $$('.nav-trigger').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var item = btn.closest('.nav-item');
        var open = item.classList.contains('open');
        closeAllDropdowns(item);
        item.classList.toggle('open', !open);
        btn.setAttribute('aria-expanded', String(!open));
      });
    });
    document.addEventListener('click', function (e) {
      if (e.target && e.target.closest && e.target.closest('.dropdown')) return;
      closeAllDropdowns();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        var hadLayer = $$('.dropdown.open, .nav-item.open').length > 0 || !searchOverlay.hidden;
        closeAllDropdowns();
        if (!searchOverlay.hidden) closeSearch();
        if (hadLayer) { e.preventDefault(); e.stopImmediatePropagation(); }
      }
    });
  }

  /* ---------- 侧栏开关（手机抽屉 / 桌面折叠后的展开） ---------- */
  var sidebarReturnFocus = null;
  function setSidebarOpen(open) {
    var sidebar = $('[data-sidebar]') || $('[data-nav]');
    var overlay = $('[data-sidebar-overlay]');
    var toggle = $('[data-nav-toggle]');
    if (!sidebar) return;
    var wasOpen = sidebar.classList.contains('open');
    if (open && !wasOpen) {
      sidebarReturnFocus = document.activeElement && document.activeElement !== document.body && !sidebar.contains(document.activeElement) ? document.activeElement : null;
    }
    sidebar.classList.toggle('open', open);
    document.body.classList.toggle('sidebar-open', open);
    if (overlay) { overlay.hidden = !open; overlay.classList.toggle('show', open); }
    if (toggle) {
      toggle.setAttribute('aria-expanded', String(open));
      var collapsedDesktop = document.body.classList.contains('sidebar-collapsed') && window.innerWidth > 1024;
      var label = open ? t('nav.closeSidebar') : (collapsedDesktop ? t('nav.expandSidebar') : t('nav.openMenu'));
      toggle.setAttribute('aria-label', label);
      toggle.setAttribute('title', label);
    }
    syncSidebarInteractive();
    if (open && !wasOpen) {
      var first = sidebar.querySelector('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])');
      if (first && first.offsetParent !== null) { try { first.focus(); } catch (e) {} }
    } else if (!open && wasOpen) {
      var back = sidebarReturnFocus || toggle;
      sidebarReturnFocus = null;
      if (back && typeof back.focus === 'function') { try { back.focus(); } catch (e) {} }
    }
  }
  function syncSidebarInteractive() {
    var sidebar = $('[data-sidebar]') || $('[data-nav]');
    if (!sidebar) return;
    var desktop = window.innerWidth > 1024;
    var hidden = desktop ? document.body.classList.contains('sidebar-collapsed') : !sidebar.classList.contains('open');
    if (hidden) {
      sidebar.setAttribute('inert', '');
      sidebar.setAttribute('aria-hidden', 'true');
    } else {
      sidebar.removeAttribute('inert');
      sidebar.removeAttribute('aria-hidden');
    }
  }
  function sidebarToggleLabel(collapsed) {
    return collapsed ? t('nav.expandSidebar') : t('nav.openMenu');
  }
  function setSidebarCollapsed(v) {
    v = !!v;
    document.body.classList.toggle('sidebar-collapsed', v);
    var btn = $('[data-sidebar-collapse]');
    if (btn) btn.textContent = v ? (t('nav.expandSidebar') + ' →') : (t('nav.closeSidebar') + ' ←');
    if (v) setSidebarOpen(false);
    syncSidebarInteractive();
    var toggle = $('[data-nav-toggle]');
    var hadFocus = document.activeElement && (document.activeElement === btn || (btn && btn.contains && btn.contains(document.activeElement)));
    if (v && hadFocus && toggle) toggle.focus();
    if (toggle) {
      var label = sidebarToggleLabel(v && window.innerWidth > 1024);
      toggle.setAttribute('aria-label', label);
      toggle.setAttribute('title', label);
      if (v && window.innerWidth > 1024) toggle.setAttribute('aria-expanded', 'false');
      if (!v && window.innerWidth > 1024) toggle.setAttribute('aria-expanded', 'true');
    }
  }
  function initNav() {
    var toggle = $('[data-nav-toggle]');
    var sidebar = $('[data-sidebar]') || $('[data-nav]');
    var overlay = $('[data-sidebar-overlay]');
    if (!toggle || !sidebar) return;
    $$('[data-sidebar-close]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setSidebarOpen(false);
        if (toggle) toggle.focus();
      });
    });
    toggle.addEventListener('click', function () {
      // 桌面端：折叠后的顶栏按钮直接恢复侧栏（推回内容区），不是覆盖式抽屉
      if (window.innerWidth > 1024 && document.body.classList.contains('sidebar-collapsed')) {
        setSidebarCollapsed(false);
        setSidebarOpen(false);
        return;
      }
      setSidebarOpen(!sidebar.classList.contains('open'));
    });
    if (overlay) overlay.addEventListener('click', function () { setSidebarOpen(false); if (toggle) toggle.focus(); });
    $$('.v2-nav a').forEach(function (a) {
      a.addEventListener('click', function () {
        if (window.innerWidth <= 1024 || document.body.classList.contains('sidebar-collapsed')) setSidebarOpen(false);
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && sidebar.classList.contains('open')) { setSidebarOpen(false); return; }
      if (e.key !== 'Tab' || window.innerWidth > 1024 || !sidebar.classList.contains('open')) return;
      var items = Array.prototype.filter.call(sidebar.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'), function (el) {
        return el.offsetParent !== null && !el.hasAttribute('inert');
      });
      if (!items.length) return;
      var first = items[0], last = items[items.length - 1];
      if (!sidebar.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth > 1024 && !document.body.classList.contains('sidebar-collapsed')) setSidebarOpen(false);
      syncSidebarInteractive();
    });
  }

  /* ---------- 搜索 ---------- */
  var searchOverlay = $('[data-search]');
  var searchData = null;
  var searchIndex = -1;
  var searchLoading = null;
  var searchReturnFocus = null;
  function searchInput() { return $('[data-search-input]'); }
  function searchUrl() {
    return (searchOverlay && searchOverlay.getAttribute('data-search-url')) || '/search.json';
  }
  function searchQueryParam() {
    try { return new URLSearchParams(location.search).get('q') || ''; } catch (e) { return ''; }
  }
  function setSearchExpanded(open) {
    $$('[data-search-open]').forEach(function (btn) {
      btn.setAttribute('aria-expanded', String(!!open));
      if (searchOverlay && searchOverlay.id) btn.setAttribute('aria-controls', searchOverlay.id);
    });
  }
  function openSearch(initialQuery) {
    if (!searchOverlay) return;
    if (searchOverlay.hidden) searchReturnFocus = document.activeElement || null;
    searchOverlay.hidden = false;
    setSearchExpanded(true);
    var input = searchInput();
    var q = typeof initialQuery === 'string' ? initialQuery : searchQueryParam();
    if (input) input.value = q;
    loadSearch().then(function (data) {
      if (!data) { renderSearchError(); return; }
      var el = searchInput();
      if (el && el.value.trim()) filterSearch(); else renderResults([]);
    });
    if (input) {
      input.focus();
      if (q) { try { input.setSelectionRange(q.length, q.length); } catch (e) {} }
    }
  }
  function closeSearch() {
    if (!searchOverlay || searchOverlay.hidden) return;
    searchOverlay.hidden = true;
    setSearchExpanded(false);
    var target = searchReturnFocus;
    searchReturnFocus = null;
    if (target && typeof target.focus === 'function') { try { target.focus(); } catch (e) {} }
  }
  function loadSearch() {
    if (searchData) return Promise.resolve(searchData);
    if (searchLoading) return searchLoading;
    var controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = null;
    var opts = { cache: 'no-cache' };
    if (controller) {
      opts.signal = controller.signal;
      timer = setTimeout(function () { try { controller.abort(); } catch (e) {} }, 10000);
    }
    searchLoading = fetch(searchUrl(), opts).then(function (r) {
      if (!r.ok) throw new Error('search_http_' + r.status);
      return r.json();
    }).then(function (data) {
      if (timer) { clearTimeout(timer); timer = null; }
      if (!Array.isArray(data)) throw new Error('search_invalid');
      searchData = data;
      searchLoading = null;
      return searchData;
    }).catch(function () {
      if (timer) { clearTimeout(timer); timer = null; }
      searchData = null;
      searchLoading = null;
      return null;
    });
    return searchLoading;
  }
  function renderSearchError() {
    var box = $('[data-search-results]'); if (!box) return;
    box.innerHTML = '';
    var p = document.createElement('div');
    p.className = 'search-result';
    p.textContent = t('search.error');
    box.appendChild(p);
    searchIndex = -1;
  }
  function filterSearch() {
    var input = searchInput();
    if (!input) return;
    var q = input.value.trim().toLowerCase();
    if (!q) { renderResults([]); return; }
    if (!searchData) {
      loadSearch().then(function (data) { if (data) filterSearch(); else renderSearchError(); });
      return;
    }
    var terms = q.split(/\s+/).filter(Boolean);
    var ranked = [];
    searchData.forEach(function (p) {
      var title = (p.title || '').toLowerCase();
      var tags = (p.tags || []).join(' ').toLowerCase();
      var cats = (p.categories || []).join(' ').toLowerCase();
      var desc = (p.description || '').toLowerCase();
      var hay = title + ' ' + tags + ' ' + cats + ' ' + desc;
      var ok = true;
      var score = 0;
      for (var i = 0; i < terms.length; i++) {
        var term = terms[i];
        if (hay.indexOf(term) < 0) { ok = false; break; }
        if (title.indexOf(term) >= 0) score += 10 + (title.indexOf(term) === 0 ? 4 : 0);
        if (tags.indexOf(term) >= 0) score += 5;
        if (cats.indexOf(term) >= 0) score += 3;
        if (desc.indexOf(term) >= 0) score += 1;
      }
      if (ok) ranked.push({ item: p, score: score, order: ranked.length });
    });
    ranked.sort(function (a, b) { return b.score - a.score || a.order - b.order; });
    renderResults(ranked.slice(0, 12).map(function (x) { return x.item; }), true);
  }
  function renderResults(items, showEmpty) {
    var box = $('[data-search-results]');
    if (!box) return;
    box.innerHTML = '';
    searchIndex = items.length ? 0 : -1;
    items.forEach(function (item, i) {
      var a = document.createElement('a');
      a.className = 'search-result' + (i === 0 ? ' active' : '');
      a.href = item.url;
      a.innerHTML = '<span>' + escapeHtml(item.title) + '</span>' +
        '<small>' + escapeHtml((item.tags || []).join(' · ')) + '</small>' +
        (item.description ? '<small class="search-result-desc">' + escapeHtml(item.description) + '</small>' : '');
      box.appendChild(a);
    });
    if (!items.length && showEmpty) {
      var p = document.createElement('div');
      p.className = 'search-result';
      p.textContent = t('search.empty');
      box.appendChild(p);
    }
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function initFont() {
    var saved = String(prefGet().font || '17');
    applyFont(saved, { persist: false });
    $$('[data-font]').forEach(function (el) {
      el.addEventListener('click', function () { applyFont(el.getAttribute('data-font')); closeMenus(); });
    });
  }
  function applyFont(size, opts) {
    if (!/^1[5-9]$|^2[0-1]$/.test(size)) size = '17';
    document.documentElement.style.fontSize = size + 'px';
    root.style.setProperty('--ui-font-scale', (Number(size) / 17).toFixed(4));
    if (!opts || opts.persist !== false) prefSet({ font: Number(size) });
    $$('[data-font]').forEach(function (el) {
      var active = el.getAttribute('data-font') === size;
      el.classList.toggle('active', active);
      el.setAttribute('aria-checked', String(active));
    });
    try { window.dispatchEvent(new CustomEvent('mg-font', { detail: size })); } catch (e) {}
  }

  /* ---------- 背景粒子设置（全站） ---------- */
  function normalizeParticleSettings(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var speed = Number(raw.speed); if (!isFinite(speed)) speed = 1;
    var size = Number(raw.size); if (!isFinite(size)) size = 1;
    var count = Number(raw.count); if (!isFinite(count)) count = 0;
    speed = Math.max(0.4, Math.min(2.5, Math.round(speed * 10) / 10));
    size = Math.max(0.5, Math.min(2.2, Math.round(size * 10) / 10));
    count = count > 0 ? Math.max(1, Math.min(5000, Math.round(count))) : 0;
    var color = typeof raw.color === 'string' && /^(accent|rainbow|#[0-9a-fA-F]{6})$/.test(raw.color) ? raw.color : 'accent';
    var mode = { dots: 1, lines: 1, feather: 1, ink: 1 }[raw.mode] ? raw.mode : 'dots';
    return { speed: speed, size: size, count: count, color: color, mode: mode };
  }
  function readParticleSettings() {
    var raw = (prefGet().particles) || null;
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
        if (k === 'count') el.textContent = current.count > 0 ? String(current.count) : t('particles.auto');
      });
      $$('[data-particle-color]').forEach(function (el) {
        el.classList.toggle('active', (el.getAttribute('data-particle-color') || '').toLowerCase() === current.color.toLowerCase());
      });
      $$('[data-particle-mode]').forEach(function (el) {
        var active = (el.getAttribute('data-particle-mode') || 'dots') === current.mode;
        el.classList.toggle('active', active);
        el.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      var picker = $('[data-particle-color-picker]');
      if (picker && /^#[0-9a-fA-F]{6}$/.test(current.color)) picker.value = current.color;
      $$('[data-particle-summary]').forEach(function (el) {
        var isDefault = current.speed === 1 && current.size === 1 && current.count === 0 && current.color === 'accent' && current.mode === 'dots';
        if (isDefault) { el.textContent = t('particles.defaultLabel'); return; }
        var modeLabel = { dots: t('particles.dots'), lines: t('particles.lines'), feather: t('particles.feather'), ink: t('particles.ink') }[current.mode] || t('particles.dots');
        el.textContent = modeLabel + ' · ' + current.speed.toFixed(1) + '×';
      });
    }
    function commit(next, debounce) {
      current = normalizeParticleSettings(next);
      prefSet({ particles: current }, debounce ? { debounce: true } : null);
      paint();
      try { window.dispatchEvent(new CustomEvent('mg-particles-change', { detail: current })); } catch (e) {}
    }
    function update(key, value, debounce) {
      var next = { speed: current.speed, size: current.size, count: current.count, color: current.color, mode: current.mode };
      next[key] = value;
      commit(next, debounce);
    }
    $$('[data-particle-speed]').forEach(function (el) {
      el.addEventListener('input', function () { update('speed', el.value, true); });
      el.addEventListener('change', function () { prefSetFlush(); });
    });
    $$('[data-particle-size]').forEach(function (el) {
      el.addEventListener('input', function () { update('size', el.value, true); });
      el.addEventListener('change', function () { prefSetFlush(); });
    });
    $$('[data-particle-count]').forEach(function (el) {
      el.addEventListener('input', function () { update('count', el.value, true); });
      el.addEventListener('change', function () { prefSetFlush(); });
    });
    $$('[data-particle-color]').forEach(function (el) {
      el.addEventListener('click', function () { update('color', el.getAttribute('data-particle-color') || 'accent'); });
    });
    $$('[data-particle-color-picker]').forEach(function (el) {
      el.addEventListener('input', function () { update('color', el.value); });
    });
    $$('[data-particle-mode]').forEach(function (el) {
      el.addEventListener('click', function () { update('mode', el.getAttribute('data-particle-mode') || 'dots'); });
    });
    $$('[data-particle-reset]').forEach(function (el) {
      el.addEventListener('click', function () { commit({ speed: 1, size: 1, count: 0, color: 'accent', mode: 'dots' }); });
    });
    window.addEventListener('mg-lang', paint);
    paint();
  }

  function initSidebarCollapse() {
    var btn = $('[data-sidebar-collapse]');
    // 侧栏始终以展开状态进入每个页面；折叠只是当前页面的手动操作，不自动折叠、不跨页持久化
    setSidebarCollapsed(false);
    if (!btn) return;
    btn.addEventListener('click', function () {
      setSidebarCollapsed(true);
    });
  }

  function initBackTop() {
    var btn = $('[data-back-top]');
    if (!btn) return;
    var toggle = function () { btn.classList.toggle('show', window.scrollY > 500); };
    window.addEventListener('scroll', toggle, { passive: true });
    toggle();
  }

  function shareCopyLabels() {
    var lang = String((root.getAttribute('data-lang') || document.documentElement.lang || 'zh')).toLowerCase().split('-')[0];
    var map = {
      zh: { share: '分享', copied: '已复制', copiedToast: '链接已复制', failed: '复制失败，请手动复制地址栏链接' },
      en: { share: 'Share', copied: 'Copied', copiedToast: 'Link copied', failed: 'Copy failed, please copy the address bar link manually' },
      ru: { share: 'Поделиться', copied: 'Скопировано', copiedToast: 'Ссылка скопирована', failed: 'Не удалось скопировать; скопируйте ссылку из адресной строки вручную' },
      vi: { share: 'Chia sẻ', copied: 'Đã sao chép', copiedToast: 'Đã sao chép liên kết', failed: 'Sao chép thất bại; vui lòng sao chép thủ công liên kết trên thanh địa chỉ' },
      es: { share: 'Compartir', copied: 'Copiado', copiedToast: 'Enlace copiado', failed: 'Error al copiar; copia manualmente el enlace de la barra de direcciones' },
      pt: { share: 'Compartilhar', copied: 'Copiado', copiedToast: 'Link copiado', failed: 'Falha ao copiar; copie manualmente o link da barra de endereço' },
      fr: { share: 'Partager', copied: 'Copié', copiedToast: 'Lien copié', failed: 'Échec de la copie ; copiez manuellement le lien de la barre d’adresse' },
      de: { share: 'Teilen', copied: 'Kopiert', copiedToast: 'Link kopiert', failed: 'Kopieren fehlgeschlagen; bitte den Link aus der Adressleiste manuell kopieren' },
      ja: { share: '共有', copied: 'コピー済み', copiedToast: 'リンクをコピーしました', failed: 'コピーに失敗しました。アドレスバーのリンクを手動でコピーしてください' },
      ko: { share: '공유', copied: '복사됨', copiedToast: '링크가 복사되었습니다', failed: '복사에 실패했습니다. 주소 표시줄의 링크를 직접 복사하세요' }
    };
    return map[lang] || map.en;
  }
  function initShare() {
    var btn = $('[data-share]');
    if (!btn) return;
    function applyIdleShareLabel() {
      var L = shareCopyLabels();
      btn.textContent = L.share;
      btn.setAttribute('aria-label', L.share);
    }
    applyIdleShareLabel();
    function markCopied() {
      var L = shareCopyLabels();
      btn.setAttribute('data-share-copied', '1');
      btn.textContent = L.copied;
      btn.setAttribute('aria-label', L.copied);
      toast(L.copiedToast);
      if (btn._shareResetTimer) clearTimeout(btn._shareResetTimer);
      btn._shareResetTimer = setTimeout(function () {
        btn._shareResetTimer = null;
        btn.removeAttribute('data-share-copied');
        applyIdleShareLabel();
      }, 1500);
    }
    function fallbackCopy() {
      var ta = document.createElement('textarea');
      ta.value = location.href; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      var ok = false;
      try { ta.select(); ta.setSelectionRange(0, ta.value.length); ok = document.execCommand('copy'); } catch (e) { ok = false; }
      if (ta.parentNode) ta.parentNode.removeChild(ta);
      return ok;
    }
    function copyLink() {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        return navigator.clipboard.writeText(location.href).then(function () { markCopied(); }).catch(function () {
          if (fallbackCopy()) markCopied(); else toast(shareCopyLabels().failed, 'fail');
        });
      }
      if (fallbackCopy()) markCopied(); else toast(shareCopyLabels().failed, 'fail');
    }
    window.addEventListener('mg-lang', function () {
      if (btn.getAttribute('data-share-copied') !== '1') applyIdleShareLabel();
    });
    btn.addEventListener('click', function () {
      var data = { title: btn.getAttribute('data-title') || document.title, url: location.href };
      if (navigator.share) {
        navigator.share(data).catch(function (err) {
          if (err && err.name === 'AbortError') return;
          copyLink();
        });
      } else copyLink();
    });
  }

  function initReadingFullscreen() {
    var btn = document.querySelector('[data-reading-fullscreen]');
    var exitBtn = document.querySelector('[data-reading-fullscreen-exit]');
    var article = document.querySelector('[data-reading-target]');
    var zoomIn = document.querySelector('[data-reading-zoom-in]');
    var zoomOut = document.querySelector('[data-reading-zoom-out]');
    if (!btn && !exitBtn) return;
    var baseSize = 16, zoom = 1;
    if (article) {
      var parsed = parseFloat(article.style.getPropertyValue('--post-size'));
      if (isFinite(parsed) && parsed >= 10 && parsed <= 40) baseSize = parsed;
    }
    function applyZoom() {
      if (!article) return;
      article.style.setProperty('--post-size', (baseSize * zoom).toFixed(1) + 'px');
      if (zoomOut) zoomOut.disabled = zoom <= 0.86;
      if (zoomIn) zoomIn.disabled = zoom >= 1.59;
    }
    function applyZoomLabels() {
      if (zoomIn) { var zin = t('ui.zoomInReading'); zoomIn.setAttribute('aria-label', zin); zoomIn.setAttribute('title', zin); }
      if (zoomOut) { var zout = t('ui.zoomOutReading'); zoomOut.setAttribute('aria-label', zout); zoomOut.setAttribute('title', zout); }
    }
    function setFullscreen(on) {
      on = !!on;
      document.body.classList.toggle('post-fullscreen', on);
      if (btn) {
        btn.setAttribute('aria-pressed', String(on));
        btn.textContent = on ? t('ui.exitFullscreen') : t('ui.fullscreenRead');
      }
      if (exitBtn) { exitBtn.setAttribute('aria-hidden', String(!on)); exitBtn.textContent = t('ui.exitFullscreen'); }
      if (!on) { zoom = 1; applyZoom(); }
    }
    if (btn) btn.addEventListener('click', function () { setFullscreen(!document.body.classList.contains('post-fullscreen')); });
    if (exitBtn) exitBtn.addEventListener('click', function () { setFullscreen(false); });
    if (zoomIn) zoomIn.addEventListener('click', function () { zoom = Math.min(1.6, Math.round((zoom + 0.1) * 10) / 10); applyZoom(); });
    if (zoomOut) zoomOut.addEventListener('click', function () { zoom = Math.max(0.9, Math.round((zoom - 0.1) * 10) / 10); applyZoom(); });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !document.body.classList.contains('post-fullscreen')) return;
      if (document.querySelector('.lightbox.show, .mg-qpop:not([hidden]), .mg-qpop:not([hidden])')) return;
      setFullscreen(false);
    });
    window.addEventListener('mg-lang', function () {
      var on = document.body.classList.contains('post-fullscreen');
      if (btn) btn.textContent = on ? t('ui.exitFullscreen') : t('ui.fullscreenRead');
      if (exitBtn) exitBtn.textContent = t('ui.exitFullscreen');
      applyZoomLabels();
    });
    applyZoomLabels();
    setFullscreen(false);
    applyZoom();
  }

  function initLightbox() {
    // 被链接包裹的图片保留链接跳转语义，不强行拦截为灯箱，避免点击时同时跳转和打开遮罩。
    var imgs = $$('.post-content img').filter(function (img) { return !img.closest('a'); });
    if (!imgs.length) return;
    var overlay = document.createElement('div');
    overlay.className = 'lightbox';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', t('ui.imagePreview'));
    overlay.setAttribute('aria-hidden', 'true');
    overlay.innerHTML = '<img alt="" data-lb-img><button type="button" class="lightbox-close" aria-label="' + escapeHtml(t('ui.closeImagePreview')) + '">×</button>';
    document.body.appendChild(overlay);
    var lbImg = overlay.querySelector('[data-lb-img]');
    var closeBtn = overlay.querySelector('.lightbox-close');
    var lastFocus = null;
    function closeLightbox() {
      if (!overlay.classList.contains('show')) return;
      overlay.classList.remove('show');
      overlay.setAttribute('aria-hidden', 'true');
      if (lastFocus && typeof lastFocus.focus === 'function' && document.contains(lastFocus)) { try { lastFocus.focus(); } catch (e) {} }
      lastFocus = null;
    }
    var lightboxIndex = -1;
    function showLightboxIndex(index) {
      if (!imgs.length) return;
      lightboxIndex = (index + imgs.length) % imgs.length;
      var current = imgs[lightboxIndex];
      lbImg.src = current.currentSrc || current.src || '';
      lbImg.alt = current.alt || '';
    }
    function openLightbox(img) {
      showLightboxIndex(imgs.indexOf(img));
      lastFocus = document.activeElement;
      overlay.classList.add('show');
      overlay.setAttribute('aria-hidden', 'false');
      try { closeBtn.focus(); } catch (e) {}
    }
    function imageZoomLabel(img) { return t('ui.zoomImage') + (img.alt ? ': ' + img.alt : ''); }
    function refreshLightboxLabels() {
      overlay.setAttribute('aria-label', t('ui.imagePreview'));
      if (closeBtn) closeBtn.setAttribute('aria-label', t('ui.closeImagePreview'));
      imgs.forEach(function (img) { img.setAttribute('aria-label', imageZoomLabel(img)); });
    }
    imgs.forEach(function (img) {
      img.addEventListener('click', function () { openLightbox(img); });
      img.tabIndex = 0;
      img.setAttribute('role', 'button');
      img.setAttribute('aria-label', imageZoomLabel(img));
      img.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLightbox(img); }
      });
    });
    window.addEventListener('mg-lang', refreshLightboxLabels);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || e.target.classList.contains('lightbox-close')) closeLightbox();
    });
    document.addEventListener('keydown', function (e) {
      if (!overlay.classList.contains('show')) return;
      if (e.key === 'Escape') { closeLightbox(); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); showLightboxIndex(lightboxIndex - 1); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); showLightboxIndex(lightboxIndex + 1); return; }
      if (e.key === 'Tab') { e.preventDefault(); try { closeBtn.focus(); } catch (err) {} }
    });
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
    setSearchExpanded(!searchOverlay.hidden);
    $$('[data-search-open]').forEach(function (btn) { btn.addEventListener('click', function () { openSearch(''); }); });
    $$('[data-search-close]', searchOverlay).forEach(function (btn) { btn.addEventListener('click', closeSearch); });
    var input = searchInput();
    if (input) {
      input.addEventListener('input', filterSearch);
      input.addEventListener('keydown', function (e) {
        var results = $$('a.search-result[href]', $('[data-search-results]'));
        if (!results.length) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          searchIndex = (searchIndex + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
          results.forEach(function (r, i) { r.classList.toggle('active', i === searchIndex); });
          if (results[searchIndex]) results[searchIndex].scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'Enter' && searchIndex >= 0) {
          e.preventDefault();
          if (results[searchIndex] && results[searchIndex].href) window.location.href = results[searchIndex].href;
        }
      });
    }
    searchOverlay.addEventListener('click', function (e) { if (e.target === searchOverlay) closeSearch(); });
    searchOverlay.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      var items = $$('input, a[href], button', searchOverlay).filter(function (el) { return !el.disabled && el.offsetParent !== null; });
      if (!items.length) return;
      var first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
        var ae = document.activeElement;
        if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable)) return;
        e.preventDefault();
        openSearch('');
      }
    });
    window.addEventListener('mg-lang', function () {
      if (!searchOverlay || searchOverlay.hidden) return;
      var q = searchInput() ? searchInput().value.trim() : '';
      if (q) filterSearch(); else renderResults([]);
    });
    var q = searchQueryParam();
    if (q) setTimeout(function () { openSearch(q); }, 0);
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
      var pct = max > 0 ? Math.max(0, Math.min(100, (h.scrollTop / max) * 100)) : 0;
      bar.style.width = pct + '%';
      var tocPct = $('[data-toc-percentage]');
      if (tocPct) tocPct.textContent = Math.round(pct) + '%';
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
      if (!h.id) h.id = h.textContent.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^\w\u4e00-\u9fa5-]/g, '') || 'section';
      var baseId = h.id;
      var uniqueId = baseId;
      var suffix = 2;
      while (document.getElementById(uniqueId) && document.getElementById(uniqueId) !== h) {
        uniqueId = baseId + '-' + suffix;
        suffix++;
      }
      if (uniqueId !== h.id) h.id = uniqueId;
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
    var activeId = '';
    function centerTocLink(link) {
      if (!link || !toc.clientHeight || toc.scrollHeight <= toc.clientHeight + 1) return;
      var tr = toc.getBoundingClientRect();
      var lr = link.getBoundingClientRect();
      var wanted = toc.scrollTop + (lr.top - tr.top) - (toc.clientHeight - lr.height) / 2;
      wanted = Math.max(0, Math.min(wanted, toc.scrollHeight - toc.clientHeight));
      if (Math.abs(wanted - toc.scrollTop) < 1) return;
      // 直接定位，保证快速滚动时当前激活项也始终保持在目录容器中央。
      toc.scrollTop = wanted;
    }
    function setActive(id) {
      if (!id || id === activeId) return;
      activeId = id;
      var activeLink = null;
      links.forEach(function (l) {
        var on = l.getAttribute('href') === '#' + id;
        l.classList.toggle('active', on);
        if (on) {
          activeLink = l;
          l.setAttribute('aria-current', 'location');
        } else {
          l.removeAttribute('aria-current');
        }
      });
      centerTocLink(activeLink);
    }
    var ticking = false;
    function spy() {
      ticking = false;
      if (!headings.length) return;
      // 与点击目录后的标题落点保持一致：标题进入视野中部（约 38% + 顶栏高度）即视为当前章节，
      // 避免点击后标题停在目标位置、滚动监听却仍高亮上一章节。
      var threshold = Math.max(120, window.innerHeight * 0.45, window.innerHeight * 0.38 + topbarHeight() + 8);
      var current = headings[0];
      for (var i = 0; i < headings.length; i++) {
        if (headings[i].getBoundingClientRect().top <= threshold) current = headings[i];
        else break;
      }
      var doc = document.documentElement;
      if (window.innerHeight + window.scrollY >= doc.scrollHeight - 4) current = headings[headings.length - 1];
      setActive(current.id);
    }
    function schedule() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(spy);
    }
    function topbarHeight() {
      var tb = document.querySelector('.v2-topbar');
      if (!tb) return 0;
      var cs = window.getComputedStyle ? getComputedStyle(tb) : null;
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return 0;
      var r = tb.getBoundingClientRect();
      return r && r.height > 0 ? r.height : 0;
    }
    function moveScroll(top, allowSmooth) {
      var maxTop = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      top = Math.max(0, Math.min(top, maxTop));
      var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      var distance = Math.abs(top - window.scrollY);
      // 长文跨章节跳转距离很大，原生 smooth 在 Chromium 中可能持续数秒；短距离保留平滑，长距离直接定位。
      if (allowSmooth && !reduce && distance > 0 && distance < 1400) {
        try { window.scrollTo({ top: top, behavior: scrollBehavior() }); return; }
        catch (err) {}
      }
      var rootEl = document.documentElement;
      var prevBehavior = rootEl.style.scrollBehavior;
      rootEl.style.scrollBehavior = 'auto';
      try { window.scrollTo({ top: top, behavior: 'auto' }); }
      catch (err) { window.scrollTo(0, top); }
      rootEl.style.scrollBehavior = prevBehavior;
      schedule();
    }
    function scrollHeadingToCenter(heading) {
      var rect = heading.getBoundingClientRect();
      var absTop = window.scrollY + rect.top;
      // 标题 top 落在视口约 38% 高度处，再让出移动端/折叠态顶栏高度。
      var top = absTop - window.innerHeight * 0.38 - topbarHeight();
      moveScroll(top, true);
    }
    function hashTarget() {
      var hash = location.hash || '';
      if (hash.charAt(0) !== '#') return null;
      var id = hash.slice(1);
      try { id = decodeURIComponent(id); } catch (err) {}
      if (!id) return null;
      var target = document.getElementById(id);
      if (!target) return null;
      if (headings.indexOf(target) === -1) return null;
      return { id: id, target: target };
    }
    function followHash() {
      var found = hashTarget();
      if (!found) {
        if (!location.hash) {
          var st = history.state;
          if (st && typeof st.__mgTocScroll === 'number') {
            moveScroll(st.__mgTocScroll, false);
            schedule();
          }
        }
        return;
      }
      scrollHeadingToCenter(found.target);
      setActive(found.id);
      schedule();
    }
    function onPopState(e) {
      var found = hashTarget();
      if (found) {
        scrollHeadingToCenter(found.target);
        setActive(found.id);
        schedule();
        return;
      }
      var st = e && e.state;
      if (st && typeof st.__mgTocScroll === 'number') {
        moveScroll(st.__mgTocScroll, false);
        schedule();
      }
    }
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    window.addEventListener('hashchange', followHash);
    window.addEventListener('popstate', onPopState);
    // 点击目录：把对应正文章节标题滚到视野中部附近（约 38% 高度，并减去顶栏高度），而不是只贴到页面顶部。
    // 保留 href/hash 更新；按住修饰键或 JS 未接管时仍按原生锚点回退。
    toc.addEventListener('click', function (e) {
      var link = e.target.closest ? e.target.closest('a[href^="#"]') : null;
      if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (e.button && e.button !== 0)) return;
      var href = link.getAttribute('href');
      var id = href.slice(1);
      try { id = decodeURIComponent(id); } catch (err) {}
      var target = document.getElementById(id);
      if (!target) return;
      e.preventDefault();
      var currentId = (location.hash || '').slice(1);
      try { currentId = decodeURIComponent(currentId); } catch (err) {}
      // 先写入历史记录再滚动：记录当前位置以便浏览器返回时恢复，同时避免原生锚点瞬间跳顶。
      if (currentId !== id) {
        try {
          var prevState = history.state && typeof history.state === 'object' ? history.state : {};
          prevState.__mgTocScroll = window.scrollY;
          history.replaceState(prevState, '', location.href);
          history.pushState({ __mgTocNav: id }, '', '#' + id);
        } catch (err) { location.hash = id; }
      }
      scrollHeadingToCenter(target);
      setActive(id);
      schedule();
    });
    if (location.hash) followHash();
    spy();
  }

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

  /* ---------- 真实访问统计（Cloudflare Pages Functions + D1） ---------- */
  function analyticsOrigin() {
    var cfg = window.MG_ANALYTICS || {};
    if (typeof cfg.origin === 'string' && cfg.origin) return cfg.origin.replace(/\/$/, '');
    if (location.hostname === 'lucky95270.github.io') return 'https://lucky95270-blog.pages.dev';
    return '';
  }
  function analyticsUrl(path) { return analyticsOrigin() + path; }
  function normalizeAnalyticsPath(input) {
    var path = input || location.pathname || '/';
    try { path = new URL(path, location.origin).pathname; } catch (e) {}
    if (!path || path.charAt(0) !== '/') path = '/' + path;
    path = path.replace(/\/index\.html$/, '/');
    if (path.length > 1) path = path.replace(/\/+$/, '/');
    return path;
  }
  function analyticsNumber(value) {
    if (typeof value !== 'number' || !isFinite(value)) return '—';
    return new Intl.NumberFormat().format(value);
  }
  function formatAnalyticsDateTime(value) {
    if (value === null || value === undefined || value === '') return '—';
    var d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return String(value);
    var tz = (window.MG_ANALYTICS && window.MG_ANALYTICS.timezone) || 'Asia/Shanghai';
    try {
      var parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
      }).formatToParts(d);
      var out = {};
      parts.forEach(function (p) { if (p.type !== 'literal') out[p.type] = p.value; });
      if (out.hour === '24') out.hour = '00';
      return out.year + '-' + out.month + '-' + out.day + ' ' + out.hour + ':' + out.minute + ':' + out.second;
    } catch (e) {
      function p(n) { return (n < 10 ? '0' : '') + n; }
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
    }
  }
  function formatDuration(value) {
    var seconds = Math.max(0, Math.floor(Number(value) || 0));
    var units = [
      ['time.y', 31536000], ['time.mo', 2592000], ['time.d', 86400],
      ['time.h', 3600], ['time.mi', 60], ['time.s', 1]
    ];
    return units.map(function (unit) {
      var amount = Math.floor(seconds / unit[1]);
      seconds %= unit[1];
      return amount + t(unit[0]);
    }).join('');
  }
  function postAnalytics(path, body, keepalive) {
    var opts = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store'
    };
    if (keepalive) opts.keepalive = true;
    return fetch(analyticsUrl(path), opts).then(function (r) {
      return r.ok ? r.json() : null;
    }).catch(function () { return null; });
  }
  function getAnalyticsOverview() {
    if (overviewPromise) return overviewPromise;
    var cfg = window.MG_ANALYTICS || {};
    if (cfg.enabled === false) { overviewPromise = Promise.resolve(null); return overviewPromise; }
    var overviewController = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var overviewTimer = null;
    var overviewOpts = { cache: 'no-store' };
    if (overviewController) {
      overviewOpts.signal = overviewController.signal;
      overviewTimer = setTimeout(function () { try { overviewController.abort(); } catch (e) {} }, 10000);
    }
    overviewPromise = fetch(analyticsUrl('/api/analytics/overview'), overviewOpts)
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (res) {
        if (overviewTimer) { clearTimeout(overviewTimer); overviewTimer = null; }
        return res;
      });
    return overviewPromise;
  }
  function initCategories() {
    var widget = $('[data-cat-widget]');
    if (!widget) return;
    var list = $('[data-cat-list]', widget);
    var toggle = $('[data-cat-toggle]', widget);
    if (!list || !toggle) return;
    var items = $$('.v2-cat', list);
    if (!items.length) return;
    var expanded = false;
    var order = items.slice().sort(function (a, b) {
      return (parseInt(b.getAttribute('data-cat-count'), 10) || 0) - (parseInt(a.getAttribute('data-cat-count'), 10) || 0) ||
        (a.getAttribute('data-cat-name') || '').localeCompare(b.getAttribute('data-cat-name') || '');
    });
    function paintOrder() {
      var total = order.length;
      order.forEach(function (el, i) {
        list.appendChild(el);
        el.hidden = i >= (expanded ? total : Math.min(5, total));
      });
      if (total > 5) {
        toggle.hidden = false;
        var remaining = total - 5;
        var more = t('cat.more');
        toggle.textContent = expanded ? t('cat.collapse') : more + (root.getAttribute('data-lang') === 'zh' ? '（' + remaining + '）' : ' (' + remaining + ')');
        toggle.setAttribute('aria-expanded', String(expanded));
      } else {
        toggle.hidden = true;
      }
      list.classList.toggle('is-scroll', expanded && total > 10);
    }
    paintOrder();
    toggle.addEventListener('click', function () {
      expanded = !expanded;
      paintOrder();
    });
    getAnalyticsOverview().then(function (data) {
      if (!data || !data.ok) return;
      var posts = data.posts || {};
      items.forEach(function (el) {
        var sum = 0;
        (el.getAttribute('data-cat-posts') || '').split(/\s+/).filter(Boolean).forEach(function (p) {
          var v = posts[normalizeAnalyticsPath(p)];
          if (typeof v === 'number' && isFinite(v)) sum += v;
        });
        el._mgViews = sum;
      });
      order = items.slice().sort(function (a, b) {
        var bv = b._mgViews || 0, av = a._mgViews || 0;
        if (bv !== av) return bv - av;
        var bc = parseInt(b.getAttribute('data-cat-count'), 10) || 0;
        var ac = parseInt(a.getAttribute('data-cat-count'), 10) || 0;
        if (bc !== ac) return bc - ac;
        return (a.getAttribute('data-cat-name') || '').localeCompare(b.getAttribute('data-cat-name') || '');
      });
      paintOrder();
    });
    window.addEventListener('mg-lang', paintOrder);
  }
  function initStatsHelp() {
    var rows = $$('.stat-row');
    if (!rows.length) return;
    function closeAll(except) {
      rows.forEach(function (row) {
        if (row === except) return;
        row.classList.remove('is-open');
        var b = $('.stat-help', row);
        if (b) b.setAttribute('aria-expanded', 'false');
        var t = $('.stat-tip', row);
        if (t) t.setAttribute('aria-hidden', 'true');
      });
    }
    rows.forEach(function (row, i) {
      var btn = $('.stat-help', row);
      var tip = $('.stat-tip', row);
      if (!btn || !tip) return;
      if (!tip.id) tip.id = 'stat-tip-' + i;
      btn.setAttribute('aria-describedby', tip.id);
      btn.setAttribute('aria-expanded', String(row.classList.contains('is-open')));
      tip.setAttribute('aria-hidden', String(!row.classList.contains('is-open')));
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var open = !row.classList.contains('is-open');
        closeAll(row);
        row.classList.toggle('is-open', open);
        btn.setAttribute('aria-expanded', String(open));
        tip.setAttribute('aria-hidden', String(!open));
      });
    });
    document.addEventListener('click', function (e) {
      if (!e.target || !e.target.closest || !e.target.closest('.stat-row')) closeAll(null);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeAll(null);
    });
  }
  function initAnalytics() {
    var cfg = window.MG_ANALYTICS || {};
    var box = $('[data-post-stats]');
    var enabled = cfg.enabled !== false && (!box || box.getAttribute('data-enabled') !== 'false');
    var pagePath = normalizeAnalyticsPath(location.pathname);
    var articlePath = box ? normalizeAnalyticsPath(box.getAttribute('data-slug') || location.pathname) : null;
    var state = {
      current: 0, avg: null, site: null, posts: null, article: null, sent: 0, ack: 0,
      sessionId: (window.crypto && crypto.randomUUID) ? crypto.randomUUID() :
        'r-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12)
    };
    function setStat(name, value) {
      if (!box) return;
      var el = $('[data-stat="' + name + '"]', box);
      if (el) el.textContent = value;
    }
    function paintSite() {
      if (!state.site) return;
      $$('[data-site-stat="visits"]').forEach(function (el) { el.textContent = analyticsNumber(state.site.visits); });
      $$('[data-site-stat="duration"]').forEach(function (el) {
        el.textContent = typeof state.site.readingSeconds === 'number' ? formatDuration(state.site.readingSeconds) : '—';
      });
      $$('[data-site-stat="last"]').forEach(function (el) {
        el.textContent = state.site.lastVisitAt ? formatAnalyticsDateTime(state.site.lastVisitAt) : '—';
      });
      $$('[data-site-stat="todayVisitors"]').forEach(function (el) { el.textContent = analyticsNumber(state.site.todayVisitors); });
      $$('[data-site-stat="todayVisits"]').forEach(function (el) { el.textContent = analyticsNumber(state.site.todayVisits); });
      var totalViews = null;
      var visitedArticles = null;
      if (state.posts && typeof state.posts === 'object') {
        totalViews = 0;
        visitedArticles = 0;
        Object.keys(state.posts).forEach(function (key) {
          var n = Number(state.posts[key]);
          if (!isFinite(n)) return;
          totalViews += n;
          if (n > 0) visitedArticles += 1;
        });
      }
      $$('[data-site-stat="totalViews"]').forEach(function (el) { el.textContent = totalViews === null ? '—' : analyticsNumber(totalViews); });
      $$('[data-site-stat="visitedArticles"]').forEach(function (el) { el.textContent = visitedArticles === null ? '—' : analyticsNumber(visitedArticles); });
    }
    function paintArticle() {
      if (!box || !state.article) return;
      var a = state.article;
      setStat('todayVisitors', analyticsNumber(a.todayVisitors));
      setStat('todayVisits', analyticsNumber(a.todayVisits));
      setStat('totalViews', analyticsNumber(a.totalViews));
      setStat('totalVisitors', analyticsNumber(a.totalVisitors));
      setStat('last', a.lastVisitAt ? formatAnalyticsDateTime(a.lastVisitAt) : '—');
      if (typeof a.averageReadingSeconds === 'number') {
        state.avg = a.averageReadingSeconds;
        setStat('avgReading', formatDuration(state.avg));
      }
    }
    function paintReading() {
      if (box) setStat('currentReading', formatDuration(state.current));
      if (box && state.avg !== null) setStat('avgReading', formatDuration(state.avg));
    }
    if (enabled) {
      paintReading();
      postAnalytics('/api/analytics/visit', { path: pagePath }).then(function (data) {
        if (!data || !data.ok) return;
        if (data.site) { state.site = data.site; paintSite(); }
        if (box && data.article) { state.article = data.article; paintArticle(); }
      });
      getAnalyticsOverview().then(function (data) {
        if (!data || !data.ok) return;
        if (data.posts) state.posts = data.posts;
        if (data.site && !state.site) state.site = data.site;
        paintSite();
      });
      setInterval(function () {
        if (document.visibilityState !== 'visible') return;
        state.current += 1;
        paintReading();
        if (state.current - state.sent >= 10) sendRead(false);
      }, 1000);
      function sendRead(force) {
        if (state.current <= 0 || state.current === state.sent) return;
        var payload = { path: pagePath, sessionId: state.sessionId, seconds: state.current };
        state.sent = state.current;
        postAnalytics('/api/analytics/read', payload, force).then(function (data) {
          if (!data || !data.ok) return;
          if (typeof data.averageReadingSeconds === 'number') {
            state.avg = data.averageReadingSeconds;
            if (box) setStat('avgReading', formatDuration(state.avg));
          }
          if (data.site) { state.site = data.site; paintSite(); }
        });
      }
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden') sendRead(true);
      });
      window.addEventListener('pagehide', function () { sendRead(true); });
      window.addEventListener('mg-lang', function () {
        paintReading();
        paintSite();
        $$('[data-tip-key]', box || document).forEach(function (el) {
          if (el.classList.contains('stat-tip')) el.textContent = t(el.getAttribute('data-tip-key'));
        });
      });

      /* ---------- 手动刷新：只更新数据，不重排界面 ---------- */
      var refreshButtons = $$('[data-data-refresh]');
      var refreshStatus = $('[data-refresh-status]');
      var refreshing = false;
      var refreshProgressValue = 0;
      var refreshCreepTimer = null;
      function stopRefreshCreep() {
        if (refreshCreepTimer) { clearInterval(refreshCreepTimer); refreshCreepTimer = null; }
      }
      function startRefreshCreep() {
        stopRefreshCreep();
        // 等待响应期间平滑推进到 80%，但不提前完成；响应的读取/解析/应用阶段再推进到 100%
        refreshCreepTimer = setInterval(function () {
          if (!refreshing || refreshProgressValue >= 82) return;
          setRefreshProgress(refreshProgressValue + Math.max(0.8, (82 - refreshProgressValue) * 0.1));
        }, 100);
      }
      function setRefreshProgress(p) {
        p = Math.max(0, Math.min(100, Math.round(p)));
        if (p === 0) {
          refreshProgressValue = 0;
          stopRefreshCreep();
        } else {
          if (p < refreshProgressValue) p = refreshProgressValue; // 单调递增，避免回退
          refreshProgressValue = p;
          if (p >= 100) stopRefreshCreep();
        }
        refreshButtons.forEach(function (btn) {
          btn.style.setProperty('--refresh-progress', String(p));
          btn.setAttribute('data-refresh-progress', String(p));
        });
      }
      function setRefreshBusy(busy) {
        refreshButtons.forEach(function (btn) {
          btn.classList.toggle('is-refreshing', busy);
          btn.setAttribute('aria-busy', busy ? 'true' : 'false');
        });
        if (busy) {
          setRefreshProgress(4);
          startRefreshCreep();
        } else {
          stopRefreshCreep();
          setRefreshProgress(0);
        }
      }
      function refreshData(event) {
        if (event) {
          event.preventDefault();
          event.stopPropagation();
        }
        if (refreshing) return;
        refreshing = true;
        var startedAt = Date.now();
        setRefreshBusy(true);
        if (refreshStatus) refreshStatus.textContent = t('refresh.loading');
        var url = '/api/analytics/overview?refresh=1&_=' + Date.now().toString(36);
        if (articlePath) url += '&article=' + encodeURIComponent(articlePath);
        var refreshController = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        var refreshTimer = null;
        var refreshOpts = { cache: 'no-store' };
        if (refreshController) {
          refreshOpts.signal = refreshController.signal;
          refreshTimer = setTimeout(function () { try { refreshController.abort(); } catch (e) {} }, 30000);
        }
        fetch(analyticsUrl(url), refreshOpts).then(function (r) {
          if (!r || !r.ok) return null;
          setRefreshProgress(52);
          if (!r.body || !r.body.getReader) {
            return r.json().then(function (d) { setRefreshProgress(86); return d; });
          }
          var reader = r.body.getReader();
          var chunks = [];
          var loaded = 0;
          var total = Number(r.headers.get('content-length')) || 0;
          function readChunk() {
            return reader.read().then(function (res) {
              if (res.done) {
                setRefreshProgress(86);
                var text = '';
                chunks.forEach(function (c) { text += new TextDecoder().decode(c); });
                if (!text) return null;
                try { return JSON.parse(text); } catch (e) { return null; }
              }
              loaded += res.value.length;
              if (total > 0) setRefreshProgress(52 + Math.min(32, (loaded / total) * 32));
              else setRefreshProgress(Math.min(84, 58 + chunks.length * 8));
              chunks.push(res.value);
              return readChunk();
            });
          }
          return readChunk();
        }).then(function (data) {
          if (!data || !data.ok) {
            if (refreshStatus) refreshStatus.textContent = t('refresh.failed');
            return;
          }
          setRefreshProgress(91);
          if (data.site) state.site = data.site;
          if (data.posts) state.posts = data.posts;
          if (state.site) paintSite();
          if (box && data.article) {
            state.article = data.article;
            paintArticle();
          }
          setRefreshProgress(100);
          if (refreshStatus) refreshStatus.textContent = t('refresh.done');
        }).catch(function () {
          if (refreshStatus) refreshStatus.textContent = t('refresh.failed');
        }).then(function () {
          if (refreshTimer) { clearTimeout(refreshTimer); refreshTimer = null; }
          var wait = Math.max(0, 360 - (Date.now() - startedAt));
          setTimeout(function () {
            // 完成时让进度环走满并短暂停留，避免数据到达瞬间进度直接消失
            if (refreshProgressValue > 0) setRefreshProgress(100);
            setTimeout(function () {
              refreshing = false;
              setRefreshBusy(false);
            }, 140);
          }, wait);
        });
      }
      refreshButtons.forEach(function (btn) { btn.addEventListener('click', refreshData); });
    }
    if (!enabled) {
      $$('[data-data-refresh]').forEach(function (btn) { btn.disabled = true; });
    }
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

  var CODE_LANG_LABELS = {
    plaintext: '纯文本', text: '纯文本', shell: 'Shell', bash: 'Bash', sh: 'Bash', zsh: 'Zsh',
    javascript: 'JavaScript', js: 'JavaScript', typescript: 'TypeScript', ts: 'TypeScript', jsx: 'JSX', tsx: 'TSX',
    html: 'HTML', css: 'CSS', scss: 'SCSS', json: 'JSON', yaml: 'YAML', yml: 'YAML', markdown: 'Markdown', md: 'Markdown',
    python: 'Python', py: 'Python', java: 'Java', kotlin: 'Kotlin', go: 'Go', golang: 'Go', rust: 'Rust',
    c: 'C', cpp: 'C++', 'c++': 'C++', csharp: 'C#', 'c#': 'C#', php: 'PHP', ruby: 'Ruby', swift: 'Swift', dart: 'Dart',
    sql: 'SQL', graphql: 'GraphQL', dockerfile: 'Dockerfile', nginx: 'Nginx', ini: 'INI', toml: 'TOML', xml: 'XML',
    powershell: 'PowerShell', objectivec: 'Objective-C', 'objective-c': 'Objective-C', scala: 'Scala', r: 'R', lua: 'Lua',
    matlab: 'MATLAB', haskell: 'Haskell', elixir: 'Elixir', clojure: 'Clojure'
  };
  function codeLangLabel(lang) {
    var key = String(lang || 'plaintext').toLowerCase();
    if (key === 'plaintext' || key === 'text') return t('code.plainText');
    return CODE_LANG_LABELS[key] || String(lang || t('code.plainText'));
  }
  function detectCodeLang(pre) {
    var code = pre.querySelector('code');
    var nodes = [code, pre];
    var p = pre.parentElement;
    while (p && p !== document.body) {
      nodes.push(p);
      if (p.classList && p.classList.contains('post-content')) break;
      p = p.parentElement;
    }
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (!node || !node.className) continue;
      var m = String(node.className).match(/(?:^|\s)language-([a-z0-9+#._-]+)/i);
      if (m) {
        var lang = m[1].toLowerCase().replace(/^sh$/,'bash').replace(/^shell$/,'shell');
        if (lang === 'text') lang = 'plaintext';
        return lang;
      }
    }
    return 'plaintext';
  }
  var codeFrameTheme = function () {
    var t = root.getAttribute('data-theme') || '';
    return isDarkTheme(t) ? 'graphite' : 'paper';
  };

  function trimCodeTrailingNewlines(el) {
    var node = el.lastChild;
    while (node) {
      if (node.nodeType === 3) {
        node.nodeValue = node.nodeValue.replace(/\n+$/, '');
        if (node.nodeValue.length) return;
        var prevText = node.previousSibling;
        el.removeChild(node);
        node = prevText;
      } else if (node.nodeType === 1) {
        trimCodeTrailingNewlines(node);
        if ((node.textContent || '').length) return;
        var prevEl = node.previousSibling;
        el.removeChild(node);
        node = prevEl;
      } else {
        node = node.previousSibling;
      }
    }
  }
  function upgradeCodePre(pre, index) {
    var code = pre.querySelector('code') || pre;
    var lang = detectCodeLang(pre);
    var raw = String(code.textContent || '').replace(/\r\n/g, '\n');
    var clean = raw.replace(/\n+$/, '');
    var frame = document.createElement('div');
    frame.className = 'tm-code-frame';
    frame.setAttribute('data-code-auto', '1');
    frame.setAttribute('data-code-theme', codeFrameTheme());
    frame.setAttribute('data-code-lang', lang);
    frame.setAttribute('data-code-name', '代码框 ' + index);
    frame.setAttribute('data-code-category', '代码');
    frame.setAttribute('data-code-font', 'mono');
    frame.setAttribute('data-code-size', '14');
    frame.setAttribute('data-code-wrap', 'wrap');
    frame.setAttribute('data-code-line-numbers', '1');
    frame.setAttribute('data-code-index', String(index));
    frame.setAttribute('data-code-cols', '2');
    frame.setAttribute('data-code-density', 'normal');
    frame.setAttribute('data-code-title', '1');
    var meta = [
      { label: t('code.metaLanguage'), value: codeLangLabel(lang) },
      { label: t('code.metaName'), value: t('code.metaNameValue').replace('{n}', String(index)) },
      { label: t('code.metaLines'), value: String(lines) },
      { label: t('code.metaChars'), value: String(chars) }
    ];
    frame.setAttribute('data-code-meta', JSON.stringify(meta));
    var head = document.createElement('div');
    head.className = 'tm-code-head';
    var metaBox = document.createElement('div');
    metaBox.className = 'tm-code-meta';
    meta.forEach(function (row) {
      var line = document.createElement('div');
      line.className = 'tm-code-meta-line';
      var label = document.createElement('span');
      label.className = 'tm-code-meta-label';
      label.textContent = row.label;
      var value = document.createElement('span');
      value.className = 'tm-code-meta-value';
      value.textContent = row.value;
      value.setAttribute('title', row.value);
      line.appendChild(label); line.appendChild(value); metaBox.appendChild(line);
    });
    var tools = document.createElement('div');
    tools.className = 'tm-code-tools';
    var copy = document.createElement('button');
    copy.type = 'button'; copy.className = 'tm-code-copy-btn'; copy.title = t('code.copyTitle'); copy.textContent = t('code.copy');
    tools.appendChild(copy);
    head.appendChild(metaBox); head.appendChild(tools);
    var body = document.createElement('pre');
    body.className = 'tm-code-body language-' + lang;
    body.setAttribute('spellcheck', 'false');
    body.innerHTML = code.innerHTML;
    // 去掉 Kramdown 结尾换行，避免多出一行空白行号
    trimCodeTrailingNewlines(body);
    var bodyText = String(body.textContent || '').replace(/\u00a0/g, ' ').replace(/\n+$/, '');
    var lines = bodyText ? bodyText.split('\n').length : 1;
    var chars = bodyText.length;
    // 重新刷新 meta（行数/字符以实际显示文本为准）
    meta[2].value = String(lines); meta[3].value = String(chars);
    frame.setAttribute('data-code-meta', JSON.stringify(meta));
    metaBox.innerHTML = '';
    meta.forEach(function (row) {
      var line = document.createElement('div');
      line.className = 'tm-code-meta-line';
      var label = document.createElement('span');
      label.className = 'tm-code-meta-label';
      label.textContent = row.label;
      var value = document.createElement('span');
      value.className = 'tm-code-meta-value';
      value.textContent = row.value;
      value.setAttribute('title', row.value);
      line.appendChild(label); line.appendChild(value); metaBox.appendChild(line);
    });
    frame.appendChild(head); frame.appendChild(body);
    pre.parentNode.replaceChild(frame, pre);
    return frame;
  }
  function initCodeBlocks() {
    var list = $$('.post-content pre');
    var n = 0;
    list.forEach(function (pre) {
      if (pre.closest('.tm-code-frame')) return;
      n++;
      upgradeCodePre(pre, n);
    });
    window.addEventListener('mg-theme', function () {
      $$('.tm-code-frame[data-code-auto="1"]').forEach(function (frame) {
        frame.setAttribute('data-code-theme', codeFrameTheme());
      });
    });
    window.addEventListener('mg-lang', function () {
      var labels = [t('code.metaLanguage'), t('code.metaName'), t('code.metaLines'), t('code.metaChars')];
      $$('.tm-code-frame').forEach(function (frame) {
        var labelEls = $$('.tm-code-meta-label', frame);
        labelEls.forEach(function (el, i) { if (labels[i]) el.textContent = labels[i]; });
        var valueEls = $$('.tm-code-meta-value', frame);
        if (valueEls[0]) {
          var langValue = codeLangLabel(frame.getAttribute('data-code-lang') || 'plaintext');
          valueEls[0].textContent = langValue;
          valueEls[0].setAttribute('title', langValue);
        }
        var idx = frame.getAttribute('data-code-index');
        if (valueEls[1] && idx) {
          var nameValue = t('code.metaNameValue').replace('{n}', String(idx));
          valueEls[1].textContent = nameValue;
          valueEls[1].setAttribute('title', nameValue);
        }
      });
    });
    try { window.dispatchEvent(new CustomEvent('mg:code-frames')); } catch (e) {}
    if (window.initCodeFrames) { try { window.initCodeFrames(); } catch (e) {} }
  }

  function initExternalLinks() {
    var host = location.hostname;
    $$('.post-content a[href]').forEach(function (a) {
      var raw = a.getAttribute('href') || '';
      if (!raw || raw.charAt(0) === '#') return;
      try {
        var u = new URL(a.href, location.href);
        if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.hostname === host) return;
        a.target = '_blank';
        var rels = String(a.getAttribute('rel') || '').split(/\s+/).filter(Boolean);
        ['noopener', 'noreferrer'].forEach(function (token) { if (rels.indexOf(token) < 0) rels.push(token); });
        a.setAttribute('rel', rels.join(' '));
      } catch (e) {}
    });
  }

  function initLazyImages() {
    $$('.post-content img, .featured-card img').forEach(function (img) {
      img.loading = 'lazy';
      img.decoding = 'async';
    });
  }

  /* ---------- 初始化 ---------- */
  function initViewToggles() {
    $$('[data-view-for]').forEach(function (group) {
      var name = group.getAttribute('data-view-for');
      var target = document.querySelector('[data-view-target="' + name + '"]');
      if (!target) return;
      var saved = (prefGet().viewModes && prefGet().viewModes[name]) || 'grid';
      apply(saved, false);
      group.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-view]');
        if (!btn) return;
        apply(btn.getAttribute('data-view'));
      });
      function apply(v, persist) {
        target.classList.toggle('view-list', v === 'list');
        $$('[data-view]', group).forEach(function (b) {
          var active = b.getAttribute('data-view') === v;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        if (persist !== false) {
          var patch = { viewModes: {} };
          patch.viewModes[name] = v === 'list' ? 'list' : 'grid';
          prefSet(patch);
        }
      }
    });
  }

  function initTocToggle() {
    var btn = document.querySelector('[data-toc-toggle]');
    var body = document.querySelector('.post-body');
    if (!btn || !body) return;
    var apply = function (hidden, persist) {
      body.classList.toggle('toc-hidden', hidden);
      btn.textContent = hidden ? t('ui.tocShow') : t('ui.toc');
      btn.classList.toggle('active', !hidden);
      btn.setAttribute('aria-expanded', String(!hidden));
      if (persist !== false) prefSet({ tocHidden: !!hidden });
    };
    var saved = prefGet().tocHidden === true;
    apply(saved, false);
    btn.addEventListener('click', function () { apply(!body.classList.contains('toc-hidden')); });
    window.addEventListener('mg-lang', function () { apply(body.classList.contains('toc-hidden'), false); });
  }

  function initProjectFilter() {
    var bar = document.querySelector('[data-project-filters]');
    var grid = document.querySelector('[data-project-grid]');
    if (!bar || !grid) return;
    var cards = $$('.project-card', grid);
    $$('.filter-btn', bar).forEach(function (b) { b.setAttribute('aria-pressed', String(b.classList.contains('active'))); });
    bar.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-filter]');
      if (!btn) return;
      var f = btn.getAttribute('data-filter');
      $$('.filter-btn', bar).forEach(function (b) {
        b.classList.toggle('active', b === btn);
        b.setAttribute('aria-pressed', String(b === btn));
      });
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

  var langSwitchSeq = 0;
  function switchLang(lang) {
    var seq = ++langSwitchSeq;
    var run = function (table) {
      if (seq !== langSwitchSeq) return;
      if (table && Object.keys(table).length && !langHas(lang)) { D[lang] = table; }
      applyLang(lang);
      closeMenus();
    };
    if (window.MG_I18N_LOAD) window.MG_I18N_LOAD(lang).then(run, function () { run(null); });
    else run(null);
  }
  function boot() {
    var prefs = prefGet();
    var lang = prefs.lang || root.getAttribute('data-lang') || 'zh';
    var start = function () { bootReady(prefs, lang); };
    // 首屏必须解除 mg-prefs-loading，否则 body 一直 visibility:hidden（白屏）。
    // 语言包加载限制在 1200ms 内等待；超时先用基础文案启动，随后语言包到达再刷新。
    var waited = false;
    var finish = function () { if (waited) return; waited = true; start(); };
    if (window.MG_I18N_LOAD) {
      try {
        window.MG_I18N_LOAD(lang).then(function () {
          var alreadyStarted = waited;
          finish();
          if (alreadyStarted && root.getAttribute('data-lang') === lang) {
            try { applyLang(lang, { persist: false }); } catch (e) {}
          }
        }, finish);
        setTimeout(finish, 1200);
      } catch (e) { finish(); }
    } else finish();
  }
  function bootReady(prefs, lang) {
    try {
      bootReadyInner(prefs, lang);
    } catch (e) {
      // 任何初始化异常都不能让首屏永久隐藏；确保解除加载并继续提供可用页面
      try { console.error('[blog] init error', e); } catch (err) {}
      root.classList.remove('mg-prefs-loading', 'mg-theme-hint');
    }
  }
  function bootReadyInner(prefs, lang) {
    applyLang(lang, { persist: false });
    $$('.menu-lang [data-lang]').forEach(function (el) {
      el.addEventListener('click', function () { switchLang(el.getAttribute('data-lang')); });
    });
    var initialTheme = readSavedTheme() || readDefaultTheme();
    applyTheme(initialTheme, { persist: false });
    updateDefaultLabels();
    $$('[data-theme-set]').forEach(function (el) {
      // 主题选择后保留设置菜单展开，避免收起菜单造成侧栏滚动位置跳动；点击空白/Esc 仍会关闭。
      el.addEventListener('click', function () { applyTheme(el.getAttribute('data-theme-set')); });
    });
    $$('[data-theme-default]').forEach(function (el) {
      el.addEventListener('click', function () {
        var current = root.getAttribute('data-theme') || DEFAULT_SITE_THEME;
        saveDefaultTheme(current);
        clearSavedTheme();
        applyTheme(current, { persist: false });
      });
    });
    $$('[data-theme-reset-default]').forEach(function (el) {
      el.addEventListener('click', function () {
        clearDefaultTheme();
        clearSavedTheme();
        applyTheme(DEFAULT_SITE_THEME, { persist: false });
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
    initReadingFullscreen();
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
    initAnalytics();
    initCategories();
    initStatsHelp();
    updateReadingLabels();
    root.classList.remove('mg-prefs-loading', 'mg-theme-hint');
  }
  function closeMenus() { closeAllDropdowns(); }

  // 右上角常驻快捷设置复用同一套主题/语言/字号逻辑。
  window.MG_UI = { applyTheme: applyTheme, switchLang: switchLang, applyFont: applyFont, t: t };

  function init() {
    if (window.MG_PREFS && window.MG_PREFS.ready && window.MG_PREFS.ready.then) {
      window.MG_PREFS.ready.then(function () { boot(); }, function () { boot(); });
    } else {
      boot();
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
