/* ============================================================
   硅上微光 · 服务端用户配置
   - 主题、默认主题、语言、字号、粒子、分页底栏、书签、界面状态全部保存到 D1
   - 浏览器 localStorage / cookie 仅用于一次性迁移旧的本地设置，迁移成功后清理
   - 通过 /api/analytics/preferences 按访问 IP 哈希读取/保存（后续可切换账号体系）
   ============================================================ */
(function () {
  'use strict';

  var root = document.documentElement;
  var THEMES = ['snow', 'ivory', 'cream', 'paper', 'aurora', 'sky', 'sakura', 'mint', 'sunset', 'forest', 'midnight', 'graphite', 'lume', 'lume-dark', 'mono'];
  var LANGS = ['zh', 'en', 'ru', 'vi', 'es', 'pt', 'fr', 'de', 'ja', 'ko'];
  var FONTS = [15, 17, 19, 21];
  var PAGER_THEMES = ['auto', 'light', 'dark', 'accent'];
  var DENSITIES = ['compact', 'comfortable'];
  var VIEW_MODES = ['grid', 'list'];
  var MAX_BOOKMARKS = 200;
  var MAX_BOOKMARK_LEN = 300;
  var LEGACY_KEYS = [
    'mg-theme', 'mg-default-theme', 'mg-lang', 'mg-font', 'mg-particles',
    'mg-page_size_default', 'mg-bookmarks', 'mg-sidebar', 'mg-toc-hidden',
    'mg-view-posts', 'mg-view-projects', 'mg-visited', 'mg-reading', 'mg-default-theme'
  ];
  var LEGACY_COOKIES = ['mg_theme', 'mg_default_theme'];

  function defaults() {
    return {
      theme: null,
      defaultTheme: null,
      lang: null,
      font: 17,
      particles: { speed: 1, size: 1, count: 0, color: 'accent', mode: 'dots' },
      effects: { ambient: true, pointer: true, particles: true, staticImage: false },
      pager: {
        pageSize: 10,
        collapsed: false,
        autoHide: false,
        density: 'compact',
        fontSize: 1,
        buttonSize: 1,
        theme: 'auto'
      },
      bookmarks: [],
      tocHidden: false,
      viewModes: { posts: 'grid', projects: 'grid' }
    };
  }

  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function isObject(v) { return v && typeof v === 'object' && !Array.isArray(v); }
  function merge(base, patch) {
    var out = clone(base || {});
    if (!isObject(patch)) return out;
    Object.keys(patch).forEach(function (key) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') return;
      if (isObject(patch[key]) && isObject(out[key])) out[key] = merge(out[key], patch[key]);
      else if (patch[key] !== undefined) out[key] = clone(patch[key]);
    });
    return out;
  }
  function numberIn(value, min, max, fallback) {
    var n = Number(value);
    if (!isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n * 100) / 100));
  }
  function normalizeParticles(raw, base) {
    var out = clone(base || { speed: 1, size: 1, count: 0, color: 'accent', mode: 'dots' });
    if (!isObject(raw)) return out;
    if (raw.speed !== undefined) out.speed = Math.round(numberIn(raw.speed, 0.4, 2.5, out.speed) * 10) / 10;
    if (raw.size !== undefined) out.size = Math.round(numberIn(raw.size, 0.5, 2.2, out.size) * 10) / 10;
    if (raw.count !== undefined) {
      var c = Number(raw.count);
      if (isFinite(c)) out.count = c > 0 ? Math.max(1, Math.min(5000, Math.round(c))) : 0;
    }
    if (typeof raw.color === 'string' && /^(accent|rainbow|#[0-9a-fA-F]{6})$/.test(raw.color)) out.color = raw.color;
    if (raw.mode === 'dots' || raw.mode === 'lines' || raw.mode === 'feather' || raw.mode === 'ink') out.mode = raw.mode;
    return out;
  }
  function normalizeBookmarks(raw) {
    var out = [];
    if (!Array.isArray(raw)) return out;
    var seen = {};
    raw.forEach(function (item) {
      if (typeof item !== 'string') return;
      var v = item.trim();
      if (!v || v.length > MAX_BOOKMARK_LEN || v.charAt(0) !== '/' || v.charAt(1) === '/' || /[\\\s\u0000-\u001f\u007f]/.test(v) || /(^|\/)\.\.(\/|$)/.test(v) || seen[v]) return;
      seen[v] = 1;
      out.push(v);
    });
    return out.slice(0, MAX_BOOKMARKS);
  }
  function normalizeEffects(raw, base) {
    var out = clone(base || defaults().effects);
    if (!isObject(raw)) return out;
    ['ambient', 'pointer', 'particles', 'staticImage'].forEach(function (key) {
      if (typeof raw[key] === 'boolean') out[key] = raw[key];
    });
    return out;
  }
  function normalizePager(raw, base) {
    var out = clone(base || defaults().pager);
    if (!isObject(raw)) return out;
    if (raw.pageSize !== undefined) out.pageSize = Math.max(1, Math.min(10000, Math.floor(Number(raw.pageSize)) || out.pageSize));
    if (typeof raw.collapsed === 'boolean') out.collapsed = raw.collapsed;
    if (typeof raw.autoHide === 'boolean') out.autoHide = raw.autoHide;
    if (typeof raw.density === 'string' && DENSITIES.indexOf(raw.density) >= 0) out.density = raw.density;
    if (raw.fontSize !== undefined) out.fontSize = numberIn(raw.fontSize, 0.75, 1.35, out.fontSize);
    if (raw.buttonSize !== undefined) out.buttonSize = numberIn(raw.buttonSize, 0.75, 1.35, out.buttonSize);
    if (typeof raw.theme === 'string' && PAGER_THEMES.indexOf(raw.theme) >= 0) out.theme = raw.theme;
    return out;
  }
  function normalize(raw) {
    var out = defaults();
    if (!isObject(raw)) return out;
    if (raw.theme === null) out.theme = null;
    else if (typeof raw.theme === 'string' && THEMES.indexOf(raw.theme) >= 0) out.theme = raw.theme;
    if (raw.defaultTheme === null) out.defaultTheme = null;
    else if (typeof raw.defaultTheme === 'string' && THEMES.indexOf(raw.defaultTheme) >= 0) out.defaultTheme = raw.defaultTheme;
    if (raw.lang === null) out.lang = null;
    else if (typeof raw.lang === 'string' && LANGS.indexOf(raw.lang) >= 0) out.lang = raw.lang;
    if (FONTS.indexOf(Number(raw.font)) >= 0) out.font = Number(raw.font);
    out.particles = normalizeParticles(raw.particles, out.particles);
    out.effects = normalizeEffects(raw.effects, out.effects);
    out.pager = normalizePager(raw.pager, out.pager);
    out.bookmarks = normalizeBookmarks(raw.bookmarks);
    if (typeof raw.tocHidden === 'boolean') out.tocHidden = raw.tocHidden;
    if (isObject(raw.viewModes)) {
      if (VIEW_MODES.indexOf(raw.viewModes.posts) >= 0) out.viewModes.posts = raw.viewModes.posts;
      if (VIEW_MODES.indexOf(raw.viewModes.projects) >= 0) out.viewModes.projects = raw.viewModes.projects;
    }
    return out;
  }
  function has(obj, key) { return isObject(obj) && Object.prototype.hasOwnProperty.call(obj, key); }

  function apiBase() {
    var cfg = window.MG_ANALYTICS || {};
    if (typeof cfg.origin === 'string' && cfg.origin) return cfg.origin.replace(/\/$/, '');
    if (location.hostname === 'lucky95270.github.io') return 'https://lucky95270-blog.pages.dev';
    return '';
  }
  function prefsUrl() { return apiBase() + '/api/analytics/preferences'; }
  function prefsGetUrl() { return prefsUrl() + '?_=' + Date.now().toString(36); }

  function readCookie(name) {
    var m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }
  function removeCookie(name) {
    try { document.cookie = name + '=; path=/; max-age=0; SameSite=Lax'; } catch (e) {}
  }

  /* 同标签页切换时的未确认修改交接（window.name，仅内存，不写 localStorage/cookie）：
     mg-theme:<theme>|mg-pending:<encodeURIComponent(JSON)>
     主题提示用于首屏防闪；mg-pending 是尚未收到服务端确认的修改，切页后继续应用并重试保存。 */
  function readWindowName() { try { return String(window.name || ''); } catch (e) { return ''; } }
  function parseWindowName() {
    var out = { theme: '', pending: null };
    var parts = readWindowName().split('|');
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (part.indexOf('mg-theme:') === 0) {
        var th = part.slice(9);
        if (THEMES.indexOf(th) >= 0) out.theme = th;
      } else if (part.indexOf('mg-pending:') === 0) {
        try {
          var raw = decodeURIComponent(part.slice(11));
          var obj = JSON.parse(raw);
          if (isObject(obj)) out.pending = obj;
        } catch (e) {}
      }
    }
    return out;
  }
  var windowState = parseWindowName();
  var themeHint = windowState.theme;
  var handoffPending = windowState.pending;
  function writeWindowName(theme, pendingPatch) {
    var parts = [];
    if (themeHint) parts.push('mg-theme:' + themeHint);
    else if (theme) parts.push('mg-theme:' + theme);
    if (pendingPatch && isObject(pendingPatch) && Object.keys(pendingPatch).length) {
      try {
        var raw = JSON.stringify(pendingPatch);
        if (raw.length <= 6000) parts.push('mg-pending:' + encodeURIComponent(raw));
      } catch (e) {}
    }
    try { window.name = parts.join('|'); } catch (e) {}
  }
  function syncJournal() { writeWindowName(themeHint, merge(inflight || {}, pending || {})); }
  function setThemeHint(theme) {
    if (theme && THEMES.indexOf(theme) >= 0) themeHint = theme;
    syncJournal();
  }

  // 一次性读取旧版浏览器设置（迁移到服务端后清理；正常情况下不写回浏览器）
  function readLegacy() {
    var patch = {};
    function ls(key) {
      try { return localStorage.getItem(key); } catch (e) { return null; }
    }
    var v;
    v = ls('mg-theme') || readCookie('mg_theme');
    if (v && THEMES.indexOf(v) >= 0) patch.theme = v;
    v = ls('mg-default-theme') || readCookie('mg_default_theme');
    if (v && THEMES.indexOf(v) >= 0) patch.defaultTheme = v;
    v = ls('mg-lang');
    if (v && LANGS.indexOf(v) >= 0) patch.lang = v;
    v = Number(ls('mg-font'));
    if (FONTS.indexOf(v) >= 0) patch.font = v;
    v = ls('mg-particles');
    if (v) {
      try { patch.particles = normalizeParticles(JSON.parse(v)); } catch (e) {}
    }
    v = Number(ls('mg-page_size_default') || ls('studio_page_size_default'));
    if (isFinite(v) && v >= 1 && v <= 10000) patch.pager = { pageSize: Math.floor(v) };
    v = ls('mg-bookmarks');
    if (v) {
      try { patch.bookmarks = normalizeBookmarks(JSON.parse(v)); } catch (e) {}
    }
    v = ls('mg-toc-hidden');
    if (v === '1' || v === '0') patch.tocHidden = v === '1';
    var vp = ls('mg-view-posts'), vj = ls('mg-view-projects');
    if (vp || vj) {
      patch.viewModes = {};
      if (VIEW_MODES.indexOf(vp) >= 0) patch.viewModes.posts = vp;
      if (VIEW_MODES.indexOf(vj) >= 0) patch.viewModes.projects = vj;
    }
    // 清理旧阅读缓存（不属于新配置）
    try {
      Object.keys(localStorage).forEach(function (key) {
        if (/^mg-reading-|^mg-last-/.test(key)) localStorage.removeItem(key);
      });
    } catch (e) {}
    return patch;
  }
  function cleanupLegacy() {
    try { LEGACY_KEYS.forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {}
    LEGACY_COOKIES.forEach(removeCookie);
  }

  var current = defaults();
  var pending = null;
  var inflight = null;
  var earlyOverlay = null;
  var timer = null;
  var saving = false;
  var saveChain = Promise.resolve();
  var retryTimer = null;
  var retryDelay = 1500;
  var retryCount = 0;
  function resetRetry() {
    retryCount = 0; retryDelay = 1500;
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  }
  function retrySoon() {
    if (retryTimer || retryCount >= 4 || saving || !pending) return;
    if (navigator.onLine === false) return;
    retryTimer = setTimeout(function () {
      retryTimer = null;
      if (!saving && pending) flush(true);
    }, retryDelay);
    retryDelay = Math.min(30000, retryDelay * 2);
    retryCount++;
  }
  var readyResolve;
  var settled = false;
  var ready = new Promise(function (resolve) { readyResolve = resolve; });
  var legacy = readLegacy();

  function status(state) {
    try { window.dispatchEvent(new CustomEvent('mg-prefs-status', { detail: { state: state } })); } catch (e) {}
  }
  function changed() {
    try { window.dispatchEvent(new CustomEvent('mg-prefs-change', { detail: current })); } catch (e) {}
  }

  function flush(keepalive) {
    if (timer) { clearTimeout(timer); timer = null; }
    if (saving) {
      return saveChain.then(function () { return flush(keepalive); });
    }
    if (!pending) return Promise.resolve(true);
    var data = pending;
    pending = null;
    inflight = data;
    saving = true;
    status('saving');
    // 使用 text/plain 的简单跨域请求，避免 JSON 预检在页面跳转时被取消；
    // keepalive 让保存请求在用户点开侧栏链接后继续完成，服务端仍按 JSON 解析并做白名单校验。
    var opts = {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ prefs: data }),
      cache: 'no-store',
      keepalive: true,
      mode: 'cors'
    };
    if (keepalive) opts.keepalive = true;
    var saveController = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var saveTimer = null;
    if (saveController) {
      opts.signal = saveController.signal;
      saveTimer = setTimeout(function () { try { saveController.abort(); } catch (e) {} }, 15000);
    }
    saveChain = fetch(prefsUrl(), opts).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      saving = false;
      inflight = null;
      if (d && d.ok) { resetRetry(); syncJournal(); status('saved'); return true; }
      // 保存失败：保留本次差异，等待下一次用户修改或显式重试时再提交
      pending = merge(data, pending || {});
      syncJournal();
      status('error');
      retrySoon();
      return false;
    }).catch(function () {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      saving = false;
      inflight = null;
      pending = merge(data, pending || {});
      syncJournal();
      status('error');
      retrySoon();
      return false;
    });
    return saveChain;
  }
  function scheduleSave(patch, debounce) {
    retryCount = 0; retryDelay = 1500;
    pending = merge(pending || {}, patch);
    syncJournal();
    if (timer) { clearTimeout(timer); timer = null; }
    if (debounce) {
      timer = setTimeout(function () { timer = null; flush(true); }, 180);
    } else {
      // 主题、语言、字号、视图、分页等明确操作立即保存；滑块输入才做短去抖。
      flush(true);
    }
  }
  function set(patch, opts) {
    if (!isObject(patch)) return current;
    current = normalize(merge(current, patch));
    if (!settled) earlyOverlay = merge(earlyOverlay || {}, patch);
    scheduleSave(patch, !!(opts && opts.debounce));
    changed();
    return current;
  }

  function applyServerOrLegacy(serverPrefs, serverOk) {
    if (settled) return;
    settled = true;
    var migration = null;
    var patch = {};
    if (serverOk && isObject(serverPrefs)) {
      current = normalize(serverPrefs);
      // 补迁移服务端缺失的旧配置字段（例如老用户第一次使用服务端配置）
      ['theme', 'defaultTheme', 'lang', 'font', 'particles', 'bookmarks', 'tocHidden', 'viewModes'].forEach(function (k) {
        if (has(legacy, k) && !has(serverPrefs, k)) patch[k] = legacy[k];
      });
      if (legacy.pager && (!isObject(serverPrefs.pager) || !has(serverPrefs.pager, 'pageSize'))) patch.pager = legacy.pager;
    } else {
      // 服务端暂时不可用：本次页面沿用旧本地配置；不清除旧数据，等下次成功迁移
      current = normalize(merge(defaults(), legacy));
    }
    // 关键：上一页尚未得到服务端确认的修改优先于旧的服务端快照，避免切页时主题等设置回退。
    // 这些修改只存在于 window.name（标签页内存），会在本页继续重试保存，成功后清除。
    if (handoffPending && isObject(handoffPending)) {
      patch = merge(patch, handoffPending);
      handoffPending = null;
    }
    // 本页在服务端配置返回前已经做过的操作必须覆盖旧快照，避免首屏竞态把用户刚切换的主题/语言/字号改回去。
    if (earlyOverlay && isObject(earlyOverlay)) {
      patch = merge(patch, earlyOverlay);
      earlyOverlay = null;
    }
    // 服务端没有该访客的主题记录（例如首次写入丢失、网络切换导致 IP 变化、接口返回空或失败）时，
    // 用同标签页上一次主题兜底，避免切页后突然回到站点默认主题；服务端一旦有明确主题记录则以服务端为准。
    var serverHasThemeChoice = serverOk && isObject(serverPrefs) && (has(serverPrefs, 'theme') || has(serverPrefs, 'defaultTheme'));
    if (!has(patch, 'theme') && !serverHasThemeChoice && windowState.theme && THEMES.indexOf(windowState.theme) >= 0) {
      patch.theme = windowState.theme;
    }
    if (Object.keys(patch).length) {
      current = normalize(merge(current, patch));
      pending = merge(pending || {}, patch);
      syncJournal();
      migration = flush(false).then(function (ok) { if (ok && serverOk) cleanupLegacy(); syncJournal(); });
    } else if (serverOk) {
      cleanupLegacy();
    }
    readyResolve(current);
    changed();
    if (migration) migration.catch(function () {});
  }

  var timeout = setTimeout(function () {
    if (!settled) applyServerOrLegacy(null, false);
  }, 3000);
  var prefsFetch = (window.__MG_PREFS_FETCH__ && typeof window.__MG_PREFS_FETCH__.then === 'function')
    ? window.__MG_PREFS_FETCH__
    : fetch(prefsGetUrl(), { cache: 'no-store' }).then(function (r) {
        return r.ok ? r.json() : null;
      }).catch(function () { return null; });
  prefsFetch.then(function (data) {
    clearTimeout(timeout);
    if (data && data.ok && isObject(data.prefs)) applyServerOrLegacy(data.prefs, true);
    else applyServerOrLegacy(null, false);
  }).catch(function () {
    clearTimeout(timeout);
    applyServerOrLegacy(null, false);
  });

  function flushNow() { return flush(true); }
  window.addEventListener('pagehide', flushNow);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') flush(true);
  });
  window.addEventListener('online', function () {
    if (!pending || saving) return;
    resetRetry();
    flush(true);
  });

  window.MG_PREFS = {
    ready: ready,
    defaults: defaults,
    get: function () { return current; },
    set: set,
    flush: flush,
    normalize: normalize,
    setThemeHint: setThemeHint
  };
})();
