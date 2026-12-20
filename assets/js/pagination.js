/* ============================================================
   硅上微光 · 前台固定数据分页（小图标 / 可折叠 / 可自动隐藏 / 服务端默认配置）
   页面：/archive/、/categories/、/tags/、/series/、/projects/
   配置保存到 /api/analytics/preferences，不使用 localStorage。
   ============================================================ */
(function () {
  'use strict';

  var root = document.documentElement;
  var PRESETS = [10, 20, 50, 100, 200, 500];
  var MIN_SIZE = 1;
  var MAX_SIZE = 10000;
  var DEFAULTS = { pageSize: 10, collapsed: false, autoHide: false, density: 'compact', fontSize: 1, buttonSize: 1, theme: 'auto' };
  var IDLE_MS = 4200;
  var ICONS = {
    first: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M5 6v12M18 6l-7 6 7 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    prev: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    next: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    last: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M18 6v12M6 6l7 6-7 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    go: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M5 12h13M12 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    sliders: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M4 7h9M17 7h3M4 17h3M11 17h9M8 5v4M16 15v4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    down: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    up: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };

  function t(key) {
    try {
      if (typeof window.mgT === 'function') return window.mgT(root.getAttribute('data-lang') || 'zh', key);
    } catch (e) {}
    return key;
  }
  function fmt(tpl, data) {
    return String(tpl || '').replace(/\{(\w+)\}/g, function (m, k) {
      return data && data[k] != null ? data[k] : m;
    });
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function all(sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); }
  function num(v, min, max, fallback) {
    var n = Number(v);
    if (!isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n * 100) / 100));
  }
  function normalizeSize(n) {
    n = Math.floor(Number(n));
    if (!isFinite(n) || n < 1) return 10;
    return Math.max(MIN_SIZE, Math.min(MAX_SIZE, n));
  }
  function normalizeSettings(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    return {
      pageSize: normalizeSize(raw.pageSize !== undefined ? raw.pageSize : DEFAULTS.pageSize),
      collapsed: raw.collapsed === true,
      autoHide: raw.autoHide === true,
      density: raw.density === 'comfortable' ? 'comfortable' : 'compact',
      fontSize: num(raw.fontSize, 0.75, 1.35, 1),
      buttonSize: num(raw.buttonSize, 0.75, 1.35, 1),
      theme: ['auto', 'light', 'dark', 'accent'].indexOf(raw.theme) >= 0 ? raw.theme : 'auto'
    };
  }

  function detectConfig() {
    var archive = document.querySelector('.archive-v2');
    if (archive) {
      return { kind: 'archive', root: archive, scrollTarget: archive, items: all('.post-card', archive) };
    }
    var projects = document.querySelector('.project-grid-all');
    if (projects) {
      return { kind: 'projects', root: projects, scrollTarget: projects, items: all('.project-card', projects), filterBar: document.querySelector('[data-project-filters]') };
    }
    var ci = document.querySelector('.category-index');
    if (ci) {
      return { kind: 'cards', root: ci, scrollTarget: ci, items: all('.post-card', ci), groups: all('.category-block', ci) };
    }
    var tagCloud = document.querySelector('.tag-cloud');
    if (tagCloud) {
      var main = document.querySelector('#main') || document.body;
      var tagCards = all('.post-card', main);
      if (tagCards.length) {
        return { kind: 'cards', root: main, scrollTarget: tagCloud, items: tagCards, groups: all('.category-block', main) };
      }
    }
    return null;
  }

  var cfg = detectConfig();
  if (!cfg) return;
  cfg.items.forEach(function (item) { item.setAttribute('data-mg-pager-item', ''); });
  if (cfg.kind === 'archive') {
    all('.archive-day', cfg.root).forEach(function (el) { el.setAttribute('data-mg-pager-group', ''); });
    all('.archive-cat', cfg.root).forEach(function (el) { el.setAttribute('data-mg-pager-group', ''); });
  }
  if (cfg.kind === 'cards' && cfg.groups) {
    cfg.groups.forEach(function (el) { el.setAttribute('data-mg-pager-group', ''); });
  }

  var settings = null;
  var page = 1;
  var state = { total: 0, pages: 1 };
  var dock, totalEl, pageInfoEl, sizeLabelEl, sizeToggleEl, sizeMenuEl, miniPageEl;
  var settingsPanel, settingsToggle, collapseBtn, saveStateEl, idleTimer = null;
  var settingsOpen = false;
  var saveState = 'saved';

  function buildDock() {
    dock = document.createElement('div');
    dock.className = 'mg-pager-dock';
    dock.setAttribute('role', 'region');
    dock.setAttribute('aria-label', t('pager.label'));
    dock.setAttribute('data-pager-theme', settings.theme);

    var options = PRESETS.map(function (n) {
      return '<button type="button" class="mg-pager-size-option" role="option" data-pager-size="' + n + '">' +
        '<span>' + n + '</span><span class="mg-pager-check" aria-hidden="true">✓</span></button>';
    }).join('');
    options += '<button type="button" class="mg-pager-size-option" role="option" data-pager-size="custom">' +
      '<span>' + esc(t('pager.custom')) + '</span><span class="mg-pager-check" aria-hidden="true">✓</span></button>';

    function seg(key, labelKey, values) {
      return '<div class="mg-pager-setting-row"><span data-pager-i18n="' + labelKey + '">' + esc(t(labelKey)) + '</span><div class="mg-pager-seg">' +
        values.map(function (v) {
          return '<button type="button" data-pager-setting="' + key + '" data-value="' + esc(v[0]) + '" data-pager-i18n="' + esc(v[1]) + '">' + esc(t(v[1])) + '</button>';
        }).join('') + '</div></div>';
    }

    var head =
      '<span class="mg-pager-total"><span data-pager-i18n="pager.total">' + esc(t('pager.total')) + '</span> <b data-pager-total>0</b> <span data-pager-i18n="pager.items">' + esc(t('pager.items')) + '</span></span>' +
      '<div class="mg-pager-size">' +
        '<button type="button" class="mg-pager-size-toggle" data-pager-size-toggle aria-haspopup="listbox" aria-expanded="false">' +
          '<span data-pager-i18n="pager.perPage">' + esc(t('pager.perPage')) + '</span> <b data-pager-size-label>' + settings.pageSize + '</b><span class="mg-pager-caret" aria-hidden="true">▾</span>' +
        '</button>' +
        '<div class="mg-pager-size-menu" data-pager-size-menu role="listbox" hidden>' +
          '<div class="mg-pager-size-head">' + esc(t('pager.menuHint')) + '</div>' + options +
          '<div class="mg-pager-custom" data-pager-custom hidden>' +
            '<input type="number" min="' + MIN_SIZE + '" max="' + MAX_SIZE + '" step="1" inputmode="numeric" data-pager-custom-input aria-label="' + esc(t('pager.customPlaceholder')) + '" placeholder="' + esc(t('pager.customPlaceholder')) + '">' +
            '<button type="button" data-pager-custom-apply>' + esc(t('pager.apply')) + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    var pageInfo = '<span class="mg-pager-pageinfo" data-pager-pageinfo aria-live="polite"></span>';

    var nav =
      '<div class="mg-pager-nav">' +
        '<button type="button" class="mg-pager-btn mg-pager-icon-btn" data-pager-go-page="first" aria-label="' + esc(t('pager.first')) + '" title="' + esc(t('pager.first')) + '">' + ICONS.first + '</button>' +
        '<button type="button" class="mg-pager-btn mg-pager-icon-btn" data-pager-go-page="prev" aria-label="' + esc(t('pager.prev')) + '" title="' + esc(t('pager.prev')) + '">' + ICONS.prev + '</button>' +
        '<button type="button" class="mg-pager-btn mg-pager-icon-btn" data-pager-go-page="next" aria-label="' + esc(t('pager.next')) + '" title="' + esc(t('pager.next')) + '">' + ICONS.next + '</button>' +
        '<button type="button" class="mg-pager-btn mg-pager-icon-btn" data-pager-go-page="last" aria-label="' + esc(t('pager.last')) + '" title="' + esc(t('pager.last')) + '">' + ICONS.last + '</button>' +
      '</div>';

    var jumpWrap =
      '<div class="mg-pager-jump-wrap">' +
        '<label class="mg-pager-jump"><span data-pager-i18n="pager.jump">' + esc(t('pager.jump')) + '</span>' +
          '<input type="number" min="1" step="1" inputmode="numeric" data-pager-jump-input aria-label="' + esc(t('pager.jump')) + '">' +
          '<button type="button" class="mg-pager-btn mg-pager-icon-btn" data-pager-jump-go aria-label="' + esc(t('pager.go')) + '" title="' + esc(t('pager.go')) + '">' + ICONS.go + '</button>' +
        '</label>' +
      '</div>';

    var actions =
      '<div class="mg-pager-actions">' +
        '<button type="button" class="mg-pager-icon-btn" data-pager-settings-toggle aria-label="' + esc(t('pager.settings')) + '" title="' + esc(t('pager.settings')) + '" aria-expanded="false">' + ICONS.sliders + '</button>' +
        '<button type="button" class="mg-pager-icon-btn" data-pager-collapse aria-label="' + esc(t('pager.collapse')) + '" title="' + esc(t('pager.collapse')) + '">' + ICONS.down + '</button>' +
      '</div>';

    var settingsHtml =
      '<div class="mg-pager-settings" data-pager-settings hidden>' +
        '<div class="mg-pager-settings-head"><b data-pager-i18n="pager.settingsTitle">' + esc(t('pager.settingsTitle')) + '</b><span class="mg-pager-save-state" data-pager-save-state>' + esc(t('pager.saved')) + '</span></div>' +
        '<p class="mg-pager-settings-hint" data-pager-i18n="pager.settingsHint">' + esc(t('pager.settingsHint')) + '</p>' +
        seg('collapsed', 'pager.collapsed', [['false', 'pager.notCollapsed'], ['true', 'pager.collapsed']]) +
        seg('autoHide', 'pager.autoHide', [['false', 'pager.off'], ['true', 'pager.on']]) +
        seg('density', 'pager.density', [['compact', 'pager.compact'], ['comfortable', 'pager.comfortable']]) +
        '<label class="mg-pager-setting-row mg-pager-slider-row"><span data-pager-i18n="pager.fontSize">' + esc(t('pager.fontSize')) + '</span><input type="range" data-pager-range="fontSize" min="0.75" max="1.35" step="0.05" aria-label="' + esc(t('pager.fontSize')) + '"><output data-pager-out="fontSize">1.00×</output></label>' +
        '<label class="mg-pager-setting-row mg-pager-slider-row"><span data-pager-i18n="pager.buttonSize">' + esc(t('pager.buttonSize')) + '</span><input type="range" data-pager-range="buttonSize" min="0.75" max="1.35" step="0.05" aria-label="' + esc(t('pager.buttonSize')) + '"><output data-pager-out="buttonSize">1.00×</output></label>' +
        '<span class="mg-pager-wheel-hint" data-pager-i18n="pager.wheelHint">' + esc(t('pager.wheelHint')) + '</span>' +
        seg('theme', 'pager.theme', [['auto', 'pager.themeAuto'], ['light', 'pager.themeLight'], ['dark', 'pager.themeDark'], ['accent', 'pager.themeAccent']]) +
        '<button type="button" class="mg-pager-btn mg-pager-reset" data-pager-reset data-pager-i18n="pager.reset">' + esc(t('pager.reset')) + '</button>' +
      '</div>';

    dock.innerHTML =
      '<div class="mg-pager-mini">' +
        '<button type="button" class="mg-pager-icon-btn" data-pager-expand aria-label="' + esc(t('pager.expand')) + '" title="' + esc(t('pager.expand')) + '">' + ICONS.up + '</button>' +
        '<span class="mg-pager-mini-page" data-pager-mini-page></span>' +
      '</div>' +
      '<div class="mg-pager-full">' +
        '<div class="mg-pager-bar">' + head + pageInfo + nav + jumpWrap + actions + '</div>' +
        settingsHtml +
      '</div>';

    document.body.appendChild(dock);
    document.body.classList.add('mg-has-pager');
    totalEl = dock.querySelector('[data-pager-total]');
    pageInfoEl = dock.querySelector('[data-pager-pageinfo]');
    sizeLabelEl = dock.querySelector('[data-pager-size-label]');
    sizeToggleEl = dock.querySelector('[data-pager-size-toggle]');
    sizeMenuEl = dock.querySelector('[data-pager-size-menu]');
    miniPageEl = dock.querySelector('[data-pager-mini-page]');
    settingsPanel = dock.querySelector('[data-pager-settings]');
    settingsToggle = dock.querySelector('[data-pager-settings-toggle]');
    collapseBtn = dock.querySelector('[data-pager-collapse]');
    saveStateEl = dock.querySelector('[data-pager-save-state]');
  }

  function setSaveState(s) {
    saveState = s;
    if (!saveStateEl) return;
    saveStateEl.textContent = s === 'saving' ? t('pager.saving') : s === 'error' ? t('pager.saveError') : t('pager.saved');
    saveStateEl.classList.toggle('is-error', s === 'error');
    saveStateEl.classList.toggle('is-saving', s === 'saving');
  }
  function persist(patch, debounce) {
    try { if (window.MG_PREFS && window.MG_PREFS.set) window.MG_PREFS.set({ pager: patch }, debounce ? { debounce: true } : null); } catch (e) {}
    setSaveState('saving');
  }
  function closeSizeMenu() {
    if (!sizeMenuEl) return;
    sizeMenuEl.hidden = true;
    sizeToggleEl.setAttribute('aria-expanded', 'false');
  }
  function paintSizeMenu(customOpen) {
    if (!sizeMenuEl) return;
    var preset = PRESETS.indexOf(settings.pageSize) >= 0;
    all('.mg-pager-size-option', sizeMenuEl).forEach(function (btn) {
      var v = btn.getAttribute('data-pager-size');
      var active = v === 'custom' ? !preset : Number(v) === settings.pageSize;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    var customRow = dock.querySelector('[data-pager-custom]');
    var customInput = dock.querySelector('[data-pager-custom-input]');
    if (customRow) customRow.hidden = !(customOpen || !preset);
    if (customInput && customInput !== document.activeElement) customInput.value = preset ? '' : String(settings.pageSize);
  }
  function openSizeMenu() { paintSizeMenu(false); sizeMenuEl.hidden = false; sizeToggleEl.setAttribute('aria-expanded', 'true'); }
  function closeSettings() {
    if (!settingsPanel) return;
    settingsOpen = false;
    settingsPanel.hidden = true;
    if (settingsToggle) settingsToggle.setAttribute('aria-expanded', 'false');
    wake();
  }
  function openSettings() {
    settingsOpen = true;
    settingsPanel.hidden = false;
    if (settingsToggle) settingsToggle.setAttribute('aria-expanded', 'true');
    closeSizeMenu();
    wake();
  }
  function scheduleIdle() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    if (!settings || !settings.autoHide || !dock) return;
    idleTimer = setTimeout(function () {
      if (settingsOpen) { scheduleIdle(); return; }
      if (dock) dock.classList.add('is-idle');
    }, IDLE_MS);
  }
  function wake() {
    if (!dock) return;
    dock.classList.remove('is-idle');
    scheduleIdle();
  }

  function applySettingsToDock() {
    if (!dock || !settings) return;
    dock.classList.toggle('is-collapsed', !!settings.collapsed);
    dock.classList.toggle('is-compact', settings.density === 'compact');
    dock.classList.toggle('is-comfortable', settings.density === 'comfortable');
    dock.classList.toggle('is-autohide', !!settings.autoHide);
    dock.setAttribute('data-pager-theme', settings.theme);
    dock.style.setProperty('--mg-pager-font-scale', String(settings.fontSize));
    dock.style.setProperty('--mg-pager-btn-scale', String(settings.buttonSize));
    if (settings.collapsed) {
      closeSettings();
      closeSizeMenu();
    }
    all('[data-pager-setting]', dock).forEach(function (btn) {
      var key = btn.getAttribute('data-pager-setting');
      var val = btn.getAttribute('data-value');
      var active;
      if (key === 'collapsed' || key === 'autoHide') active = String(!!settings[key]) === val;
      else active = String(settings[key]) === val;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    all('[data-pager-range]', dock).forEach(function (input) {
      var key = input.getAttribute('data-pager-range');
      if (document.activeElement !== input) input.value = String(settings[key]);
    });
    all('[data-pager-out]', dock).forEach(function (out) {
      var key = out.getAttribute('data-pager-out');
      out.textContent = Number(settings[key]).toFixed(2) + '×';
    });
    if (settings.autoHide) wake(); else { if (idleTimer) clearTimeout(idleTimer); idleTimer = null; dock.classList.remove('is-idle'); }
    updateDockHeight();
  }

  function getPool() {
    if (cfg.kind === 'projects') return cfg.items.filter(function (item) { return item.style.display !== 'none'; });
    return cfg.items.slice();
  }
  function paintArchiveGroups() {
    if (cfg.kind !== 'archive') return;
    all('.archive-day', cfg.root).forEach(function (day) {
      var cards = all('.post-card', day);
      var cats = all('.archive-cat', day);
      cats.forEach(function (cat) {
        var catCards = all('.post-card', cat);
        var catVisible = catCards.filter(function (c) { return !c.hidden; }).length;
        cat.hidden = catVisible === 0;
        var countEl = cat.querySelector('.archive-cat-name .count');
        if (countEl) {
          if (!cat.hasAttribute('data-mg-total-count')) cat.setAttribute('data-mg-total-count', String(catCards.length));
          var totalCat = Number(cat.getAttribute('data-mg-total-count')) || catCards.length;
          countEl.textContent = catVisible === totalCat ? String(totalCat) : (catVisible + ' / ' + totalCat);
        }
      });
      var visible = cards.filter(function (c) { return !c.hidden; }).length;
      day.hidden = visible === 0;
      var dayCount = day.querySelector('.archive-day-count');
      if (dayCount) {
        if (!day.hasAttribute('data-mg-total-count')) day.setAttribute('data-mg-total-count', String(cards.length));
        var totalDay = Number(day.getAttribute('data-mg-total-count')) || cards.length;
        dayCount.textContent = visible === totalDay ? (totalDay + ' 篇') : (visible + ' / ' + totalDay + ' 篇');
      }
      var dayCats = day.querySelector('.archive-day-cats');
      if (dayCats) {
        if (!day.hasAttribute('data-mg-total-cats')) day.setAttribute('data-mg-total-cats', String(cats.length));
        var totalCats = Number(day.getAttribute('data-mg-total-cats')) || cats.length;
        var visibleCats = cats.filter(function (c) { return !c.hidden; }).length;
        dayCats.textContent = visibleCats === totalCats ? (totalCats + ' 个分类') : (visibleCats + ' / ' + totalCats + ' 个分类');
      }
    });
  }
  function paintCardGroups() {
    if (cfg.kind !== 'cards') return;
    (cfg.groups || []).forEach(function (block) {
      var cards = all('.post-card', block);
      var visible = cards.filter(function (c) { return !c.hidden; }).length;
      block.hidden = visible === 0;
      var countEl = block.querySelector('.category-name .count');
      if (countEl) {
        if (!block.hasAttribute('data-mg-total-count')) block.setAttribute('data-mg-total-count', String(cards.length));
        var totalCount = Number(block.getAttribute('data-mg-total-count')) || cards.length;
        countEl.textContent = visible === totalCount ? String(totalCount) : (visible + ' / ' + totalCount);
      }
    });
  }
  function paint() {
    if (!settings) return;
    var total = state.total;
    var pages = state.pages;
    if (totalEl) totalEl.textContent = String(total);
    if (sizeLabelEl) sizeLabelEl.textContent = String(settings.pageSize);
    if (pageInfoEl) pageInfoEl.textContent = fmt(t('pager.pageInfo'), { p: page, n: pages });
    if (miniPageEl) miniPageEl.textContent = page + '/' + pages;
    if (sizeToggleEl) sizeToggleEl.setAttribute('aria-label', t('pager.perPage') + ' ' + settings.pageSize);
    var first = dock.querySelector('[data-pager-go-page="first"]');
    var prev = dock.querySelector('[data-pager-go-page="prev"]');
    var next = dock.querySelector('[data-pager-go-page="next"]');
    var last = dock.querySelector('[data-pager-go-page="last"]');
    if (first) first.disabled = page <= 1;
    if (prev) prev.disabled = page <= 1;
    if (next) next.disabled = page >= pages;
    if (last) last.disabled = page >= pages;
    var jump = dock.querySelector('[data-pager-jump-input]');
    if (jump) {
      jump.max = String(pages);
      if (document.activeElement !== jump) jump.value = String(page);
    }
    paintSizeMenu(false);
  }
  function apply() {
    var pool = getPool();
    state.total = pool.length;
    state.pages = Math.max(1, Math.ceil(pool.length / settings.pageSize));
    page = Math.max(1, Math.min(state.pages, page));
    var start = (page - 1) * settings.pageSize;
    var end = start + settings.pageSize;
    if (cfg.kind === 'projects') {
      cfg.items.forEach(function (item) { item.hidden = true; });
      pool.slice(start, end).forEach(function (item) { item.hidden = false; });
    } else {
      cfg.items.forEach(function (item, i) { item.hidden = !(i >= start && i < end); });
    }
    paintArchiveGroups();
    paintCardGroups();
    paint();
    try { document.dispatchEvent(new CustomEvent('mg:pager-change')); } catch (e) {}
  }
  function scrollTop() {
    var target = cfg.scrollTarget || cfg.root;
    if (!target) return;
    var top = target.getBoundingClientRect().top + (window.pageYOffset || 0) - 12;
    try { window.scrollTo({ top: Math.max(0, top), behavior: 'auto' }); } catch (e) { window.scrollTo(0, Math.max(0, top)); }
  }
  function goPage(n, shouldScroll) {
    var nextPage = Math.max(1, Math.min(state.pages, Math.floor(Number(n)) || 1));
    if (nextPage === page && !shouldScroll) return;
    page = nextPage;
    apply();
    if (shouldScroll) scrollTop();
  }
  function setPageSize(n) {
    var next = normalizeSize(n);
    if (next === settings.pageSize) return;
    settings = normalizeSettings(Object.assign({}, settings, { pageSize: next }));
    persist({ pageSize: settings.pageSize });
    page = 1;
    apply();
    applySettingsToDock();
    scrollTop();
  }
  function setSetting(key, value) {
    if (!settings) return;
    var next = Object.assign({}, settings);
    if (key === 'collapsed' || key === 'autoHide') next[key] = value === true || value === 'true';
    else if (key === 'density' || key === 'theme') next[key] = String(value);
    else next[key] = value;
    settings = normalizeSettings(next);
    persist({ [key]: settings[key] });
    applySettingsToDock();
  }
  function handleJump() {
    var input = dock.querySelector('[data-pager-jump-input]');
    if (!input) return;
    var n = Math.floor(Number(input.value));
    if (!isFinite(n) || n < 1) { input.value = String(page); return; }
    goPage(n, true);
  }
  function targetForHash(hash) {
    if (!hash || hash === '#') return null;
    var id = hash.slice(1);
    try { id = decodeURIComponent(id); } catch (e) {}
    var el = document.getElementById(id);
    if (!el) return null;
    if (cfg.kind === 'archive') {
      var card = el.classList.contains('post-card') ? el : el.querySelector('.post-card');
      if (!card) return null;
      var idx = cfg.items.indexOf(card);
      return idx >= 0 ? { el: el, idx: idx } : null;
    }
    if (cfg.kind === 'cards') {
      var c = el.classList.contains('post-card') ? el : el.querySelector('.post-card');
      if (!c) return null;
      var i = cfg.items.indexOf(c);
      return i >= 0 ? { el: el, idx: i } : null;
    }
    return null;
  }
  function revealHashTarget(shouldScroll) {
    var target = targetForHash(location.hash);
    if (!target) return;
    if (target.el.tagName === 'DETAILS') target.el.open = true;
    var targetPage = Math.floor(target.idx / settings.pageSize) + 1;
    if (targetPage !== page) { page = targetPage; apply(); }
    if (shouldScroll) setTimeout(function () { try { target.el.scrollIntoView({ block: 'start', behavior: 'auto' }); } catch (e) { target.el.scrollIntoView(); } }, 60);
  }
  function updateDockHeight() {
    if (!dock) return;
    var h = Math.ceil(dock.getBoundingClientRect().height || 0);
    root.style.setProperty('--mg-pager-h', h + 'px');
  }
  function relabel() {
    if (!dock) return;
    dock.setAttribute('aria-label', t('pager.label'));
    all('[data-pager-i18n]', dock).forEach(function (el) { el.textContent = t(el.getAttribute('data-pager-i18n')); });
    all('[data-pager-i18n-aria]', dock).forEach(function (el) { el.setAttribute('aria-label', t(el.getAttribute('data-pager-i18n-aria'))); });
    var head = dock.querySelector('.mg-pager-size-head'); if (head) head.textContent = t('pager.menuHint');
    var customInput = dock.querySelector('[data-pager-custom-input]'); if (customInput) { customInput.setAttribute('aria-label', t('pager.customPlaceholder')); customInput.setAttribute('placeholder', t('pager.customPlaceholder')); }
    var customBtn = dock.querySelector('[data-pager-custom-apply]'); if (customBtn) customBtn.textContent = t('pager.apply');
    var customOption = dock.querySelector('[data-pager-size="custom"] span:first-child'); if (customOption) customOption.textContent = t('pager.custom');
    var jump = dock.querySelector('[data-pager-jump-input]'); if (jump) jump.setAttribute('aria-label', t('pager.jump'));
    var collapseBtn = dock.querySelector('[data-pager-collapse]'); if (collapseBtn) { collapseBtn.setAttribute('aria-label', t('pager.collapse')); collapseBtn.setAttribute('title', t('pager.collapse')); }
    var expandBtn = dock.querySelector('[data-pager-expand]'); if (expandBtn) { expandBtn.setAttribute('aria-label', t('pager.expand')); expandBtn.setAttribute('title', t('pager.expand')); }
    var settingsToggle = dock.querySelector('[data-pager-settings-toggle]'); if (settingsToggle) { settingsToggle.setAttribute('aria-label', t('pager.settings')); settingsToggle.setAttribute('title', t('pager.settings')); }
    settingsPanel.setAttribute('aria-label', t('pager.settingsTitle'));
    [
      ['[data-pager-go-page="first"]', 'pager.first'],
      ['[data-pager-go-page="prev"]', 'pager.prev'],
      ['[data-pager-go-page="next"]', 'pager.next'],
      ['[data-pager-go-page="last"]', 'pager.last'],
      ['[data-pager-jump-go]', 'pager.go']
    ].forEach(function (item) {
      var el = dock.querySelector(item[0]);
      if (!el) return;
      el.setAttribute('aria-label', t(item[1]));
      el.setAttribute('title', t(item[1]));
    });
    setSaveState(saveState);
    paint();
  }

  function bind() {
    dock.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!e.target || !e.target.closest || !e.target.closest('.mg-pager-size')) closeSizeMenu();
      if (!e.target || !e.target.closest || (!e.target.closest('.mg-pager-settings') && !e.target.closest('[data-pager-settings-toggle]'))) closeSettings();
    });
    sizeToggleEl.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); if (sizeMenuEl.hidden) openSizeMenu(); else closeSizeMenu(); });
    all('.mg-pager-size-option', dock).forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var value = btn.getAttribute('data-pager-size');
        if (value === 'custom') {
          paintSizeMenu(true);
          var input = dock.querySelector('[data-pager-custom-input]');
          if (input) { input.focus(); input.select && input.select(); }
          return;
        }
        setPageSize(Number(value));
        closeSizeMenu();
      });
    });
    var customApply = dock.querySelector('[data-pager-custom-apply]');
    if (customApply) {
      customApply.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var input = dock.querySelector('[data-pager-custom-input]');
        if (!input) return;
        var n = normalizeSize(input.value);
        input.value = String(n);
        setPageSize(n);
        closeSizeMenu();
      });
    }
    var customInput = dock.querySelector('[data-pager-custom-input]');
    if (customInput) customInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (customApply) customApply.click(); } });
    all('[data-pager-go-page]', dock).forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var action = btn.getAttribute('data-pager-go-page');
        if (action === 'first') goPage(1, true);
        else if (action === 'prev') goPage(page - 1, true);
        else if (action === 'next') goPage(page + 1, true);
        else if (action === 'last') goPage(state.pages, true);
      });
    });
    var jumpGo = dock.querySelector('[data-pager-jump-go]');
    if (jumpGo) jumpGo.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); handleJump(); });
    var jumpInput = dock.querySelector('[data-pager-jump-input]');
    if (jumpInput) jumpInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); handleJump(); } });

    if (settingsToggle) {
      settingsToggle.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        if (settingsOpen) closeSettings(); else openSettings();
      });
    }
    if (collapseBtn) collapseBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); setSetting('collapsed', true); });
    var expandBtn = dock.querySelector('[data-pager-expand]');
    if (expandBtn) expandBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); setSetting('collapsed', false); });
    all('[data-pager-setting]', dock).forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var key = btn.getAttribute('data-pager-setting');
        var val = btn.getAttribute('data-value');
        setSetting(key, val);
      });
    });
    all('[data-pager-range]', dock).forEach(function (input) {
      var key = input.getAttribute('data-pager-range');
      input.addEventListener('input', function () {
        settings = normalizeSettings(Object.assign({}, settings, key === 'fontSize' || key === 'buttonSize' ? { [key]: input.value } : {}));
        persist({ [key]: settings[key] }, true);
        applySettingsToDock();
      });
      input.addEventListener('change', function () {
        try { if (window.MG_PREFS && window.MG_PREFS.flush) window.MG_PREFS.flush(true); } catch (e) {}
      });
      if (key === 'buttonSize') {
        input.addEventListener('wheel', function (e) {
          e.preventDefault();
          var dir = e.deltaY < 0 ? 1 : -1;
          var next = num(Number(input.value) + dir * 0.05, 0.75, 1.35, settings.buttonSize);
          input.value = String(next);
          settings = normalizeSettings(Object.assign({}, settings, { buttonSize: next }));
          persist({ buttonSize: settings.buttonSize });
          applySettingsToDock();
        }, { passive: false });
      }
    });
    var resetBtn = dock.querySelector('[data-pager-reset]');
    if (resetBtn) {
      resetBtn.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        settings = normalizeSettings(DEFAULTS);
        persist(DEFAULTS);
        page = 1;
        apply();
        applySettingsToDock();
        wake();
      });
    }
    ['pointerenter', 'pointerdown', 'touchstart', 'focusin', 'wheel'].forEach(function (evt) {
      dock.addEventListener(evt, wake, { passive: evt !== 'focusin' });
    });
    document.addEventListener('click', function (e) {
      if (!e.target || !e.target.closest || !e.target.closest('.mg-pager-dock')) { closeSizeMenu(); closeSettings(); }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeSizeMenu(); closeSettings(); }
    });
    window.addEventListener('mg-prefs-status', function (e) {
      var st = e.detail && e.detail.state;
      if (st) setSaveState(st);
    });
    window.addEventListener('mg-lang', function () { relabel(); updateDockHeight(); });
    window.addEventListener('resize', updateDockHeight, { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      var ro = new ResizeObserver(function () { updateDockHeight(); });
      ro.observe(dock);
    }
    if (cfg.kind === 'projects' && cfg.filterBar) {
      cfg.filterBar.addEventListener('click', function () {
        setTimeout(function () { page = 1; apply(); updateDockHeight(); }, 0);
      });
    }
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
      if (!a) return;
      var href = a.getAttribute('href');
      var target = targetForHash(href);
      if (!target) return;
      e.preventDefault();
      if (target.el.tagName === 'DETAILS') target.el.open = true;
      var targetPage = Math.floor(target.idx / settings.pageSize) + 1;
      if (targetPage !== page) { page = targetPage; apply(); }
      try { history.replaceState(null, '', href); } catch (err) { location.hash = href; }
      setTimeout(function () { try { target.el.scrollIntoView({ block: 'start', behavior: 'auto' }); } catch (err2) { target.el.scrollIntoView(); } }, 60);
    });
    window.addEventListener('hashchange', function () { setTimeout(function () { revealHashTarget(true); }, 60); });
    setTimeout(function () { revealHashTarget(true); }, 120);
  }

  function init() {
    var prefs = {};
    try { if (window.MG_PREFS && typeof window.MG_PREFS.get === 'function') prefs = window.MG_PREFS.get() || {}; } catch (e) {}
    settings = normalizeSettings(prefs.pager || {});
    page = 1;
    buildDock();
    bind();
    apply();
    applySettingsToDock();
    updateDockHeight();
  }
  function start() {
    // 分页底栏文案位于语言包（assets/i18n/<lang>.json）中：先等语言包加载完成再构建底部栏，
    // 避免 i18n 懒加载较慢时底栏先渲染出 pager.* 键名，之后也不重绘。
    var lang = root.getAttribute('data-lang') || 'zh';
    var prefsReady = (window.MG_PREFS && window.MG_PREFS.ready && window.MG_PREFS.ready.then) ? window.MG_PREFS.ready : Promise.resolve();
    var i18nReady = (window.MG_I18N_LOAD) ? window.MG_I18N_LOAD(lang).catch(function () {}) : Promise.resolve();
    Promise.all([prefsReady, i18nReady]).then(init, init);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
