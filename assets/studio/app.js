/* Studio v3 · 硅上微光写作台
   静态 GitHub 后端：Contents / Git Tree API + R2 媒体 Worker
   编辑器：Toast UI Editor（WYSIWYG + Markdown） */
(function () {
  'use strict';

  var REPO = 'lucky95270/lucky95270.github.io';
  var BRANCH = 'main';
  // 后端统一走 pages.dev 的 Pages Functions，避免 workers.dev 在部分网络无法解析
  var PAGES_ORIGIN = 'https://lucky95270-blog.pages.dev';
  var PROXY = PAGES_ORIGIN + '/api/github';
  // 走 Pages Functions 同源代理，避免 workers.dev 在部分网络无法解析
  var AI_API = PAGES_ORIGIN + '/api/ai';
  var SESSION_API = PAGES_ORIGIN + '/api/studio/session';
  var API = PROXY + '/repos/' + REPO;
  var OAUTH = 'https://blog-cms-oauth.gmyyds2022.workers.dev';
  var MEDIA = PAGES_ORIGIN + '/api/media';
  var LS = {
    theme: 'studio_theme_v2', mode: 'studio_mode', sidebar: 'studio_sidebar', name: 'studio_commit_name', email: 'studio_commit_email'
  };
  // 媒体上传令牌由 Pages Functions 服务端注入；浏览器不保存、不读取、不发送。
  function mediaAuthHeaders(extra) {
    return Object.assign({}, extra || {});
  }
  var DEFAULT_TYPO = { font: 'serif', size: 16, leading: 1.9, width: 760 };
  function scrollBehavior() { try { return (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'auto' : 'smooth'; } catch (e) { return 'smooth'; } }

  // Studio 主题：保留原有 dark / light，并增加博客前台 13 套主题。
  // data-theme 只表示明暗基色（light / dark）；data-theme-id 表示博客主题 id（dark / light 时为无）。
  var STUDIO_BLOG_THEMES = [
    { id: 'snow', label: '纯白', base: 'light' },
    { id: 'ivory', label: '象牙白', base: 'light' },
    { id: 'cream', label: '米白', base: 'light' },
    { id: 'paper', label: '暖纸', base: 'light' },
    { id: 'aurora', label: '极光', base: 'light' },
    { id: 'sky', label: '天空', base: 'light' },
    { id: 'sakura', label: '樱花', base: 'light' },
    { id: 'mint', label: '薄荷', base: 'light' },
    { id: 'sunset', label: '日落', base: 'light' },
    { id: 'forest', label: '森林', base: 'light' },
    { id: 'midnight', label: '午夜', base: 'dark' },
    { id: 'graphite', label: '石墨', base: 'dark' },
    { id: 'lume', label: 'Lume 玻璃', base: 'light' },
    { id: 'lume-dark', label: 'Lume 深色玻璃', base: 'dark' },
    { id: 'mono', label: '极简', base: 'light' }
  ];
  var STUDIO_THEME_BY_ID = {};
  STUDIO_BLOG_THEMES.forEach(function (t) { STUDIO_THEME_BY_ID[t.id] = t; });

  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };
  // 刷新必须拿服务器当前数据：GET 请求追加 _ts 时间戳，fetch 统一 cache:'no-store'。
  function noCacheUrl(url) {
    url = String(url);
    return url + (url.indexOf('?') >= 0 ? '&' : '?') + '_ts=' + Date.now();
  }
  var icon = function (n) { return ({ all: '▤', drafts: '◫', media: '▨', folder: '▸' })[n] || ''; };

  var state = {
    authenticated: false,
    sessionExpiresAt: 0,
    user: null,
    docs: [],
    folders: [],
    media: [],
    mediaLoaded: false,
    projects: null,
    aiConfig: null,
    aiEditingId: '',
    aiTestResult: null,
    aiProviderEditingId: '',
    aiProviderShowForm: false,
    aiModelProvider: undefined,
    aiProviderModal: null,
    aiProviderTests: {},
    aiAdminKey: '',
    aiSessions: null,
    aiSync: { ws: null, clientId: '', leases: {}, connecting: false, connected: false, applying: false, pendingLease: {}, lastBackup: 0 },
    aiStream: null,
    aiWrap: safeGet('studio_ai_wrap', '1') !== '0',
    aiSidebarOpen: false,
    aiSideExpanded: {},
    refresh: null,
    softRefreshActive: false,
    aiHistory: { qTitle: '', qUser: '', qBot: '', quick: '', match: 'and', sort: 'desc', dirId: '', categoryId: '', tag: '', createdFrom: '', createdTo: '', msgFrom: '', msgTo: '', conditions: [], selected: Object.create(null), filterOn: false, filterOpen: false, viewMode: 'list', sideTab: 'dir', page: 1, pageSize: 10, sorts: [{ key: 'updatedAt', dir: 'desc' }] },
    articleMoreOpen: false,
    libraryMoreOpen: false,
    pageDefault: Number(safeGet('studio_page_size_default', '10')) || 10,
    viewModes: (function () { try { return JSON.parse(localStorage.getItem('studio_view_modes_v1') || '{}') || {}; } catch (e) { return {}; } })(),
    paging: { doc: { page: 1, size: Number(safeGet('studio_page_size_default', '10')) || 10 }, media: { page: 1, size: Number(safeGet('studio_page_size_default', '10')) || 10 }, hist: { page: 1, size: Number(safeGet('studio_page_size_default', '10')) || 10 } },
    sorts: { doc: [{ key: 'date', dir: 'desc' }], media: [{ key: 'uploaded', dir: 'desc' }], hist: [{ key: 'updatedAt', dir: 'desc' }] },
    aiTrashSelected: Object.create(null),
    chatQuote: null,
    chatNavIndex: null,
    chatNavLock: false,
    libraryKind: 'all',
    libraryFolder: '',
    libraryQuery: '',
    librarySelected: new Set(),
    outlineOpen: window.innerWidth > 1440 ? safeGet('studio_outline', '1') !== '0' : false,
    sidebarCollapsed: safeGet('studio_sidebar_collapsed', '0') === '1',
    hideExcerpt: safeGet('studio_hide_excerpt', '0') === '1',
    favTab: 'article',
    searchField: 'all',
    dragPath: '',
    returnView: null,
    chartType: safeGet('studio_chart_type', 'bar') || 'bar',
    folderMode: 'article',
    current: null,
    view: 'home',
    adminRoute: '/platform/overview',
    adminQuery: '',
    adminOnly: false,
    adminMe: null,
    folder: 'all',
    tag: '',
    query: '',
    sort: 'updated',
    editor: null,
    mode: safeGet(LS.mode, 'wysiwyg') || 'wysiwyg',
    dirty: false,
    saving: false,
    loading: false,
    selecting: false,
    selected: new Set(),
    mobilePane: 'list',
    baseline: '',
    initializing: false,
    confirmResolve: null,
    mdPreview: window.innerWidth > 960,
    previewZoom: 1,
    mdSel: null,
    richSel: null,
    mdTokens: [],
    mdShowHtml: false,
    findIndex: 0
  };

  // ---------- utils ----------
  var pendingCopyText = '';
  document.addEventListener('copy', function (e) {
    if (!pendingCopyText) return;
    try {
      e.clipboardData.setData('text/plain', pendingCopyText);
      e.preventDefault();
    } catch (err) {}
    pendingCopyText = '';
  });
  function toast(msg, kind, action) {
    var el = $('#toast');
    el.innerHTML = esc(msg) + (action ? ' <button class="toast-action" type="button">' + esc(action.label) + '</button>' : '');
    el.className = 'toast show' + (kind ? ' ' + kind : '');
    if (action && action.fn) { var ab = el.querySelector('.toast-action'); if (ab) ab.onclick = function () { el.className = 'toast'; action.fn(); }; }
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.className = 'toast'; }, action ? 5000 : 2600);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function safeExternalUrl(u) {
    try {
      var url = new URL(String(u || ''), location.href);
      return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
    } catch (e) { return ''; }
  }
  function openExternalUrl(u) {
    var safe = safeExternalUrl(u);
    if (!safe) { toast('链接地址不安全或无效，已阻止打开', 'fail'); return false; }
    window.open(safe, '_blank', 'noopener,noreferrer');
    return true;
  }
  async function fetchWithTimeout(url, opts, ms) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, ms || 30000);
    var callerSignal = opts && opts.signal;
    var abortedByCaller = false;
    var onCallerAbort = function () { abortedByCaller = true; controller.abort(); };
    if (callerSignal) {
      if (callerSignal.aborted) { abortedByCaller = true; controller.abort(); }
      else if (callerSignal.addEventListener) callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
    try {
      return await fetch(url, Object.assign({}, opts || {}, { signal: controller.signal }));
    } catch (e) {
      if (e && e.name === 'AbortError') {
        if (abortedByCaller || (callerSignal && callerSignal.aborted)) throw Object.assign(new Error('请求已取消'), { code: 'request_aborted' });
        throw Object.assign(new Error('请求超时，请检查网络后重试'), { code: 'request_timeout' });
      }
      throw e;
    } finally {
      clearTimeout(timer);
      if (callerSignal && callerSignal.removeEventListener) callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }
  function localArray(key) {
    try { var a = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function safeGet(key, fallback) { try { var v = localStorage.getItem(key); return v === null || v === undefined ? fallback : v; } catch (e) { return fallback; } }
  function safeStore(key, value) { try { localStorage.setItem(key, value); return true; } catch (e) { return false; } }
  function b64encode(text) {
    var bytes = new TextEncoder().encode(text), bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function b64decode(content) {
    var bin = atob(String(content || '').replace(/\s/g, '')), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function slugify(text) {
    return String(text || '').trim().toLowerCase()
      .replace(/[\s_]+/g, '-').replace(/[^\w\u4e00-\u9fa5-]+/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'untitled';
  }
  function today() { return shanghaiText(new Date()).slice(0, 10); }
  function pad2(n) { return (Number(n) < 10 ? '0' : '') + Number(n); }
  function dateTimeText(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()); }
  // 文章 front matter 固定使用站点时区 Asia/Shanghai（UTC+8），避免海外浏览器把日期写到前一天或写入错误偏移。
  function shanghaiText(d) {
    var x = new Date(d.getTime() + 8 * 3600 * 1000);
    return x.getUTCFullYear() + '-' + pad2(x.getUTCMonth() + 1) + '-' + pad2(x.getUTCDate()) + ' ' + pad2(x.getUTCHours()) + ':' + pad2(x.getUTCMinutes()) + ':' + pad2(x.getUTCSeconds());
  }
  // 统一的可读时间：24 小时制、年-月-日 时:分:秒。文章 / 代码框 / 列表 / 历史记录都走这里。
  function fmtDateTime(v) {
    if (v == null || v === '') return '';
    if (v instanceof Date) return isNaN(v.getTime()) ? '' : shanghaiText(v);
    if (typeof v === 'number') { var dn = new Date(v); return isNaN(dn.getTime()) ? '' : shanghaiText(dn); }
    var s = String(v).trim();
    if (!s) return '';
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
    if (m && !/[zZ]$/.test(s)) return m[1] + '-' + m[2] + '-' + m[3] + ' ' + (m[4] || '00') + ':' + (m[5] || '00') + ':' + (m[6] || '00');
    var d = new Date(s);
    if (!isNaN(d.getTime())) return shanghaiText(d);
    return s;
  }
  function nowStamp() { return shanghaiText(new Date()) + ' +0800'; }
  function fmtDate(v) {
    if (!v) return '';
    if (v instanceof Date) return isNaN(v.getTime()) ? '' : shanghaiText(v).slice(0, 10);
    var m = String(v).match(/\d{4}-\d{2}-\d{2}/);
    return m ? m[0] : '';
  }
  var PAGE_SIZES = [10, 20, 50, 100, 200];
  function saveViewModes() { try { safeStore('studio_view_modes_v1', JSON.stringify(state.viewModes || {})); } catch (e) {} }
  function getViewMode(scope) { return (state.viewModes && state.viewModes[scope]) || 'list'; }
  function setViewMode(scope, mode) {
    state.viewModes[scope] = mode === 'card' ? 'card' : 'list';
    saveViewModes();
    if (scope === 'doc') renderList();
    else if (scope === 'media') renderMedia();
    else if (scope === 'hist') { state.aiHistory.viewMode = state.viewModes.hist; aiHistRefresh(); }
  }
  function viewToggleHtml(scope) {
    var mode = getViewMode(scope);
    return '<div class="view-toggle" role="group" aria-label="显示方式"><button class="view-toggle-btn' + (mode === 'list' ? ' active' : '') + '" data-view-mode="list" data-view-scope="' + scope + '" type="button" title="列表显示">☰ 列表</button><button class="view-toggle-btn' + (mode === 'card' ? ' active' : '') + '" data-view-mode="card" data-view-scope="' + scope + '" type="button" title="卡片显示">▦ 卡片</button></div>';
  }
  function pagerState(scope) {
    if (!state.paging[scope]) {
      var savedSize = 10;
      try { savedSize = Number(localStorage.getItem('studio_page_size_default') || 10) || 10; } catch (e) {}
      state.paging[scope] = { page: 1, size: Math.max(1, Math.min(500, savedSize)) };
    }
    return state.paging[scope];
  }
  function pageSlice(scope, arr) {
    var p = pagerState(scope), size = Math.max(1, Number(p.size) || 10), total = arr.length;
    var pages = Math.max(1, Math.ceil(total / size));
    if (p.page > pages) p.page = pages;
    if (p.page < 1) p.page = 1;
    var start = (p.page - 1) * size;
    return { total: total, pages: pages, page: p.page, size: size, start: start, rows: arr.slice(start, start + size) };
  }
  function pageSizeSelectHtml(scope) {
    var p = pagerState(scope), size = Number(p.size) || 10;
    var standard = PAGE_SIZES.indexOf(size) >= 0;
    var opts = PAGE_SIZES.map(function (n) { return '<option value="' + n + '"' + (n === size ? ' selected' : '') + '>' + n + ' 条/页</option>'; }).join('');
    if (!standard) opts += '<option value="' + size + '" selected>' + size + ' 条/页</option>';
    opts += '<option value="custom">自定义…</option>';
    return '<div class="pager-size-wrap"><select class="select pager-size-select" data-page-size="' + scope + '" aria-label="每页条数">' + opts + '</select><input class="input pager-custom" data-page-custom="' + scope + '" type="number" min="1" max="500" step="1" placeholder="条/页" hidden><button class="btn ghost pager-custom-ok" data-page-custom-ok="' + scope + '" type="button" hidden>确定</button></div>';
  }
  function pagerHtml(scope, total, page, pages, size, target) {
    target = target || '#doc-list';
    if (!total) return '<div class="pager-inner" data-pager-scope="' + scope + '" data-pager-total="0" data-pager-pages="1"><span class="pager-total">共 0 条</span>' + pageSizeSelectHtml(scope) + '</div>';
    var jump = '<label class="pager-jump">跳至<input class="input" type="number" min="1" max="' + pages + '" value="' + page + '" data-pager-jump="' + scope + '" aria-label="跳转页码">页</label>';
    var scroll = '<div class="pager-scroll-btns" data-scroll-target="' + target + '"><button data-pager-scroll="top" type="button" title="回到顶部">⇤ 到顶</button><button data-pager-scroll="up" type="button" title="向上一个屏幕">↑ 上一屏</button><button data-pager-scroll="down" type="button" title="向下一个屏幕">↓ 下一屏</button><button data-pager-scroll="bottom" type="button" title="跳到底部">⇥ 到底</button></div>';
    return '<div class="pager-inner" data-pager-scope="' + scope + '" data-pager-total="' + total + '" data-pager-pages="' + pages + '">' +
      '<span class="pager-total">共 <b>' + total + '</b> 条</span>' + pageSizeSelectHtml(scope) +
      '<div class="pager-nav"><button data-pager-action="first" type="button" title="第一页">«</button><button data-pager-action="prev" type="button" title="上一页">‹</button><span class="pager-page">第 <b>' + page + '</b> / ' + pages + ' 页</span><button data-pager-action="next" type="button" title="下一页">›</button><button data-pager-action="last" type="button" title="最后一页">»</button>' + jump + '</div>' + scroll + '</div>';
  }
  function resetPage(scope) { if (state.paging[scope]) state.paging[scope].page = 1; else pagerState(scope).page = 1; }
  function setPage(scope, page) {
    var p = pagerState(scope); var pages = Math.max(1, Number(page) || 1); p.page = pages;
    if (scope === 'doc') { renderList(); var db = $('#doc-list'); if (db) db.scrollTop = 0; }
    else if (scope === 'media') { renderMedia(); var mb = $('#doc-list'); if (mb) mb.scrollTop = 0; }
    else if (scope === 'hist') aiHistRefresh();
    else if (scope === 'trash') renderAITrashPage();
  }
  function setPageSize(scope, size) {
    var n = Math.max(1, Math.min(500, Number(size) || 10));
    pagerState(scope).size = n; pagerState(scope).page = 1;
    if (scope === 'doc') { renderList(); var db = $('#doc-list'); if (db) db.scrollTop = 0; }
    else if (scope === 'media') { renderMedia(); var mb = $('#doc-list'); if (mb) mb.scrollTop = 0; }
    else if (scope === 'hist') aiHistRefresh();
    else if (scope === 'trash') renderAITrashPage();
  }
  function pagerScroll(scope, dir) {
    var pager = document.querySelector('[data-pager-scope="' + scope + '"]');
    var targetEl = pager ? pager.querySelector('[data-scroll-target]') : null;
    var sel = targetEl ? targetEl.getAttribute('data-scroll-target') : (scope === 'media' ? '#doc-list' : scope === 'hist' ? '#hist-results-scroll' : scope === 'trash' ? '.ai-trash-list' : '#doc-list');
    var box = sel ? document.querySelector(sel) : null;
    if (!box) return;
    if (dir === 'top') { box.scrollTo({ top: 0, behavior: scrollBehavior() }); return; }
    if (dir === 'bottom') { box.scrollTo({ top: box.scrollHeight, behavior: scrollBehavior() }); return; }
    var rows = Array.prototype.slice.call(box.querySelectorAll('[data-page-row]'));
    if (!rows.length) return;
    var boxRect = box.getBoundingClientRect();
    var full = rows.filter(function (r) { var x = r.getBoundingClientRect(); return x.top >= boxRect.top - 2 && x.bottom <= boxRect.bottom + 2; });
    var first = full.length ? rows.indexOf(full[0]) : -1;
    if (first < 0) { first = rows.findIndex(function (r) { return r.getBoundingClientRect().top >= boxRect.top - 2; }); if (first < 0) first = 0; }
    var rowH = rows[0].getBoundingClientRect().height || 1;
    var capacity = full.length || Math.max(1, Math.floor(box.clientHeight / rowH));
    var target = dir === 'down' ? rows[Math.min(rows.length - 1, first + capacity)] : rows[Math.max(0, first - capacity)];
    if (!target) return;
    var targetTop = target.getBoundingClientRect().top - boxRect.top + box.scrollTop;
    var maxTop = Math.max(0, box.scrollHeight - box.clientHeight);
    box.scrollTo({ top: Math.max(0, Math.min(maxTop, targetTop)), behavior: scrollBehavior() });
  }
  function sortSpecs(scope) { if (!state.sorts[scope] || !state.sorts[scope].length) state.sorts[scope] = [{ key: scope === 'media' ? 'uploaded' : scope === 'hist' ? 'updatedAt' : 'date', dir: 'desc' }]; return state.sorts[scope]; }
  function sortValue(scope, key, item) {
    if (scope === 'hist') {
      if (key === 'title') return String(item.title || '').toLowerCase();
      if (key === 'messages') return (item.messages || []).length;
      if (key === 'updatedAt') return Number(item.updatedAt || 0);
      if (key === 'createdAt') return Number(item.createdAt || 0);
      if (key === 'dirPath') return aiDirPath(item.dirId || '').toLowerCase();
      if (key === 'categoryName') { var c = (chatLoadStore().categories || []).find(function (x) { return x.id === item.categoryId; }); return String(c ? aiCategoryPath(c.id) : '').toLowerCase(); }
      if (key === 'tags') return (item.tags || []).join(',').toLowerCase();
      return String(item.title || '');
    }
    if (scope === 'media') {
      if (key === 'name') return String(item.key || '').split('/').pop().toLowerCase();
      if (key === 'kind') return kindOf(item.key);
      if (key === 'folder') return resourceFolder(item.key).toLowerCase();
      if (key === 'size') return Number(item.size || 0);
      if (key === 'uploaded') return String(item.uploaded || '');
      return String(item.key || '');
    }
    if (key === 'title') return String(item.title || '').toLowerCase();
    if (key === 'date') return String(item.date || '');
    if (key === 'words') return Number(item.words || 0);
    if (key === 'folder') return folderName(item.folder).toLowerCase();
    if (key === 'draft') return item.draft ? 1 : 0;
    return String(item.title || '');
  }
  function sortArray(scope, arr) {
    var specs = sortSpecs(scope);
    return arr.map(function (v, i) { return { v: v, i: i }; }).sort(function (a, b) {
      for (var k = 0; k < specs.length; k++) {
        var s = specs[k], va = sortValue(scope, s.key, a.v), vb = sortValue(scope, s.key, b.v), r = 0;
        if (typeof va === 'number' && typeof vb === 'number') r = va - vb;
        else r = String(va == null ? '' : va).localeCompare(String(vb == null ? '' : vb), 'zh');
        if (r) return s.dir === 'asc' ? r : -r;
      }
      return a.i - b.i;
    }).map(function (x) { return x.v; });
  }
  function sortToggle(scope, key, defaultDir) {
    var specs = sortSpecs(scope), i = -1;
    specs.forEach(function (s, idx) { if (s.key === key) i = idx; });
    if (i < 0) specs.push({ key: key, dir: defaultDir || 'desc' });
    else if (specs[i].dir === 'desc') specs[i].dir = 'asc';
    else if (specs.length > 1) specs.splice(i, 1);
    else specs[i].dir = 'desc';
    resetPage(scope);
    if (scope === 'doc') renderList();
    else if (scope === 'media') renderMedia();
    else if (scope === 'hist') aiHistRefresh();
  }
  function sortChipsHtml(scope) {
    var specs = sortSpecs(scope);
    return '<div class="sort-chips"><span class="sort-chips-label">排序</span>' + specs.map(function (s, i) {
      var label = ({ title: '名称', messages: '消息数', updatedAt: '更新时间', createdAt: '创建时间', dirPath: '目录', categoryName: '分类', tags: '标签', date: '日期', words: '字数', folder: '目录', draft: '状态', name: '名称', kind: '类型', size: '大小', uploaded: '上传时间' })[s.key] || s.key;
      return '<button class="sort-chip" data-sort-clear="' + esc(s.key) + '" data-sort-scope="' + scope + '" type="button" title="点击移除">' + (i + 1) + '. ' + esc(label) + ' ' + (s.dir === 'asc' ? '↑' : '↓') + ' ×</button>';
    }).join('') + '<button class="sort-chip clear" data-sort-reset="' + scope + '" type="button">重置</button></div>';
  }
  function sortHeaderHtml(scope, cols, lead) {
    var specs = sortSpecs(scope);
    return '<div class="data-head" data-head-scope="' + scope + '">' + (lead || '') + cols.map(function (c) {
      var idx = -1; specs.forEach(function (s, i) { if (s.key === c.key) idx = i; });
      return '<button class="data-th' + (idx >= 0 ? ' active' : '') + '" data-col="' + c.key + '" data-sort-scope="' + scope + '" data-sort-key="' + c.key + '" data-sort-dir="' + (c.dir || 'desc') + '" type="button" title="点击排序；再次点击切换升/降序；点其他列可组合排序">' + esc(c.label) + (idx >= 0 ? '<b class="sort-idx">' + (idx + 1) + (specs[idx].dir === 'asc' ? '↑' : '↓') + '</b>' : '') + '</button>';
    }).join('') + '</div>';
  }

  function fmtAgo(iso) {
    if (!iso) return '';
    var t = new Date(iso).getTime(); if (isNaN(t)) return '';
    var diff = (Date.now() - t) / 1000;
    if (diff < 60) return '刚刚';
    if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
    if (diff < 86400) return Math.floor(diff / 3600) + ' 小时前';
    if (diff < 86400 * 7) return Math.floor(diff / 86400) + ' 天前';
    return fmtDateTime(iso);
  }
  function debounce(fn, ms) { var t; return function () { var a = arguments, c = this; clearTimeout(t); t = setTimeout(function () { fn.apply(c, a); }, ms); }; }
  function splitList(v) { return String(v || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean); }
  function stripMd(s) {
    return String(s || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/`{1,3}[^`]*`{1,3}/g, '').replace(/[#>*_~\-]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function wordCount(md) {
    // 中文字数：去掉 HTML 标签、链接地址和 Markdown 标记后再数，避免 data-chart 等属性把字数撑大。
    var s = String(md || '');
    s = s.replace(/<figure\b[^>]*class\s*=\s*"[^"]*tm-ed-chart[^"]*"[^>]*>[\s\S]*?<\/figure>/gi, ' ');
    s = s.replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ');
    s = s.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
    s = s.replace(/<[^>]*>/g, ' ');
    s = s.replace(/!\[[^\]]*\]\([^)]+\)/g, ' ').replace(/\[([^\]]*)\]\([^)]+\)/g, '$1');
    s = s.replace(/https?:\/\/\S+/gi, ' ');
    s = s.replace(/```[\s\S]*?```/g, function (m) { return m.replace(/```\w*/g, ' '); });
    s = s.replace(/[#>*_`~|]/g, ' ');
    return s.replace(/\s/g, '').length;
  }

  // ---------- GitHub API ----------
  async function gh(path, opts) {
    opts = opts || {};
    var method = String(opts.method || 'GET').toUpperCase();
    var headers = Object.assign({ 'Accept': 'application/vnd.github+json' }, opts.headers || {});
    if (opts.body && typeof opts.body !== 'string') { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(opts.body); }
    var url = /^\/user/.test(path) ? PROXY + path : API + path;
    if (method === 'GET') url = noCacheUrl(url);
    var res = await fetchWithTimeout(url, Object.assign({}, opts, { headers: headers, cache: 'no-store', credentials: 'include' }), 30000);
    if (res.status === 401) { clearLocalSession(); throw new Error('登录已失效'); }
    if (!res.ok) {
      var msg = '';
      try { msg = (await res.json()).message || ''; } catch (e) {}
      throw new Error(msg || ('GitHub ' + res.status));
    }
    if (res.status === 204) return null;
    return res.json();
  }
  async function getFile(path, ref) {
    var data = await gh('/contents/' + encodeURIComponent(path).replace(/%2F/g, '/') + '?ref=' + (ref || BRANCH));
    return { path: path, sha: data.sha, text: b64decode(data.content) };
  }
  async function putFile(path, content, sha, message) {
    var body = { message: message || 'studio: 保存', content: b64encode(content), branch: BRANCH };
    if (sha) body.sha = sha;
    return gh('/contents/' + encodeURIComponent(path).replace(/%2F/g, '/'), { method: 'PUT', body: body });
  }
  async function deleteFile(path, sha, message) {
    return gh('/contents/' + encodeURIComponent(path).replace(/%2F/g, '/'), { method: 'DELETE', body: { message: message || 'studio: 删除', sha: sha, branch: BRANCH } });
  }
  async function commitAtomic(adds, deletes, message) {
    var ref = await gh('/git/ref/heads/' + BRANCH);
    var baseSha = ref.object.sha;
    var baseCommit = await gh('/git/commits/' + baseSha);
    var baseTree = baseCommit.tree.sha;
    var entries = [];
    for (var i = 0; i < (adds || []).length; i++) {
      var a = adds[i];
      var blob = await gh('/git/blobs', { method: 'POST', body: { content: b64encode(a.content), encoding: 'base64' } });
      entries.push({ path: a.path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    (deletes || []).forEach(function (p) { entries.push({ path: p, mode: '100644', type: 'blob', sha: null }); });
    var tree = await gh('/git/trees', { method: 'POST', body: { base_tree: baseTree, tree: entries } });
    var commit = await gh('/git/commits', { method: 'POST', body: { message: message, tree: tree.sha, parents: [baseSha] } });
    await gh('/git/refs/heads/' + BRANCH, { method: 'PATCH', body: { sha: commit.sha } });
    return commit.sha;
  }
  async function listCommits(path) {
    return gh('/commits?path=' + encodeURIComponent(path) + '&per_page=30&sha=' + BRANCH);
  }

  // ---------- doc parsing ----------
  function parseDoc(text, path) {
    var m = String(text || '').match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
    var fm = {}, body = text || '', yamlError = '', rawFront = '';
    if (m) {
      rawFront = m[1];
      try {
        fm = jsyaml.load(m[1]) || {};
        if (!fm || typeof fm !== 'object' || Array.isArray(fm)) throw new Error('front matter 必须是键值对象');
      } catch (e) {
        fm = {};
        yamlError = String((e && e.message) || e || 'YAML 解析失败');
      }
      body = String(text).slice(m[0].length);
    }
    return { fm: fm, body: body, yamlError: yamlError, rawFront: rawFront };
  }
  function stringifyDoc(fm, body) {
    var y = '';
    try { y = jsyaml.dump(fm, { lineWidth: -1, noRefs: true, quotingType: '"' }); } catch (e) { y = ''; }
    return '---\n' + y + '---\n\n' + String(body || '').replace(/^\n+/, '');
  }
  function docFromFile(path, text, sha) {
    var parsed = parseDoc(text, path);
    var fm = parsed.fm || {};
    var draft = path.indexOf('_drafts/') === 0;
    var rel = path.replace(/^_posts\//, '').replace(/^_drafts\//, '');
    var parts = rel.split('/');
    var folder = parts.length > 1 ? parts.slice(0, -1).join('/') : 'root';
    var body = parsed.body;
    return {
      path: path, sha: sha, fm: fm, body: body, draft: draft, folder: folder,
      fmError: parsed.yamlError || '',
      title: String(fm.title || parts[parts.length - 1].replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/\.md$/, '') || '无标题'),
      date: fmtDateTime(fm.date) || fmtDateTime(new Date()),
      categories: Array.isArray(fm.categories) ? fm.categories : (fm.categories ? [fm.categories] : []),
      tags: Array.isArray(fm.tags) ? fm.tags : (fm.tags ? [fm.tags] : []),
      words: wordCount(body),
      excerpt: String(fm.description || stripMd(body).slice(0, 120) || '')
    };
  }

  // ---------- auth ----------
  function endStudioLoading() {
    try { document.documentElement.classList.remove('studio-loading'); if (window.__studioBootTimer) { clearTimeout(window.__studioBootTimer); window.__studioBootTimer = 0; } } catch (e) {}
  }
  function applyStudioUser(user) {
    state.user = user || null;
    var who = $('#who');
    if (who && state.user && state.user.login) who.textContent = '@' + state.user.login;
  }
  function clearLocalSession() {
    state.authenticated = false; state.sessionExpiresAt = 0; state.user = null;
    state.adminOnly = false; state.adminMe = null;
    // 退出登录时停止 AI 实时同步与所有后台定时任务，避免旧会话在后台继续收发或泄漏到下一个账号。
    try {
      var sync = state.aiSync || {};
      clearTimeout(sync.reconnect); clearTimeout(sync.timer); clearTimeout(sync.httpTimer);
      clearTimeout(sync.persistTimer); clearTimeout(sync.backupTimer); clearTimeout(sync.leaseTimer);
      if (sync.ws) {
        sync.ws.onopen = null; sync.ws.onmessage = null; sync.ws.onclose = null; sync.ws.onerror = null;
        try { sync.ws.close(); } catch (e) {}
        sync.ws = null;
      }
      sync.connected = false; sync.connecting = false;
      try {
        Object.keys(sync.pendingLease || {}).forEach(function (sid) {
          var pl = sync.pendingLease[sid];
          if (pl) { clearTimeout(pl.timer); try { pl.resolve(false); } catch (err) {} }
        });
      } catch (e) {}
      sync.pendingLease = {}; sync.leases = {}; sync.clientId = ''; sync.applying = false;
    } catch (e) {}
    state.aiSessions = null;
    try { if (state.aiStream) abortChatStream(); } catch (e) {}
    state.chatQuote = null;
    state.chatNavIndex = null;
    try {
      localStorage.removeItem('studio_ai_sessions_v2');
      localStorage.removeItem('studio_ai_sessions_v2_corrupt_backup');
      localStorage.removeItem('studio_upload_token');
      Object.keys(localStorage).forEach(function (k) {
        if (k.indexOf('studio_auto_') === 0 || ['studio_fav_projects', 'studio_fav_resources', 'studio_library_folders', 'studio_projects_custom', 'studio_folder_collapsed'].indexOf(k) >= 0) {
          try { localStorage.removeItem(k); } catch (e) {}
        }
      });
      sessionStorage.removeItem('studio_ai_client_id');
    } catch (e) {}
    if (state.aiSync) { state.aiSync.repos = []; state.aiSync.backupRepo = ''; state.aiSync.backupEnabled = false; state.aiSync.loadError = ''; state.aiSync.lastBackup = 0; state.aiSync.connected = false; state.aiSync.connecting = false; }
    state.aiConfig = null; state.aiEditingId = ''; state.aiProviderModal = null;
    var app = $('#app'); if (app) app.classList.remove('admin-only');
    if (window.StudioAdmin) { try { StudioAdmin.logout(); } catch (e) {} }
    state.docs = []; state.current = null;
    state.dirty = false; state.baseline = '';
    try { setDirty(false); } catch (e) {}
    clearInterval(state.chatControlsTimer); state.chatControlsTimer = 0;
    if (state.selected && state.selected.clear) state.selected.clear();
    state.selecting = false;
    var docList = $('#doc-list'); if (docList) docList.innerHTML = '';
    // 清理编辑区/预览/页面容器，避免退出后在共享设备上残留上一篇文档或页面 DOM。
    state.view = 'home';
    ['#md-input', '#ed-title', '#ed-path'].forEach(function (sel) { var el = $(sel); if (el) el.value = ''; });
    try { if (state.tinymce) state.tinymce.setContent(''); } catch (e) {}
    var pagePane = $('#pagePane');
    if (pagePane) { pagePane.innerHTML = ''; pagePane.classList.remove('chat-page'); }
    try {
      var appRoot = $('#app'); if (appRoot) appRoot.classList.remove('focus-mode');
      document.body.classList.remove('studio-focus-mode', 'chat-fullscreen', 'chat-page');
    } catch (e) {}
    var previewBody = $('#preview-body'); if (previewBody) previewBody.innerHTML = '';
    var previewTitle = $('#preview-title'); if (previewTitle) previewTitle.textContent = '';
    try { document.querySelectorAll('dialog[open]').forEach(function (d) { try { d.close(); } catch (e) {} }); } catch (e) {}
    var dropZone = $('#drop-zone'); if (dropZone) { dropZone.hidden = true; dropZone.setAttribute('aria-hidden', 'true'); }
    try { closeSidebar(); } catch (e) {}
    try { document.querySelectorAll('.menu-pop, .code-more-pop, .code-dd-menu').forEach(function (el) { el.remove(); }); } catch (e) {}
    try { document.querySelectorAll('.ed-sheet-layer, .sheet-layer').forEach(function (el) { el.hidden = true; }); } catch (e) {}
  }
  function sessionRequest(path, opts) {
    opts = opts || {};
    var headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});
    var init = Object.assign({}, opts, { headers: headers, credentials: 'include', cache: 'no-store' });
    if (opts.body !== undefined) {
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
      init.body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    }
    return fetchWithTimeout(SESSION_API + path, init, 20000);
  }
  async function sessionJson(path, opts) {
    var res = await sessionRequest(path, opts);
    var data = null; try { data = await res.json(); } catch (e) {}
    if (!res.ok || !data || data.ok === false) {
      var err = new Error((data && (data.error || data.message)) || ('http_' + res.status));
      err.code = data && data.error; err.status = res.status; err.data = data && typeof data === 'object' ? data : null;
      throw err;
    }
    return data;
  }
  function showLogin() {
    var card = $('.login-card'); if (card) card.hidden = false;
    var pub = $('#studio-admin-public'); if (pub) pub.hidden = true;
    var layer = $('#login-layer');
    if (layer) {
      var wasHidden = layer.hidden;
      layer.hidden = false;
      if (wasHidden) {
        var first = layer.querySelector('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled])');
        if (!first || first.offsetParent === null) {
          first = Array.prototype.filter.call(layer.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled])'), function (el) { return el.offsetParent !== null; })[0] || null;
        }
        if (first) setTimeout(function () { try { first.focus({ preventScroll: true }); } catch (e) {} }, 0);
      }
    }
    $('#app').setAttribute('data-state', 'login');
    endStudioLoading();
  }
  function hideLogin() { $('#login-layer').hidden = true; $('#app').setAttribute('data-state', 'ready'); endStudioLoading(); }
  function firstAdminPath(me) {
    var paths = [];
    (function walk(list) { (list || []).forEach(function (m) { if (m.path) paths.push(m.path); if (m.children) walk(m.children); }); })((me && me.menus) || []);
    if (paths.length) return paths[0];
    // 没有任何管理菜单权限的账号（如被邀请为普通用户）显示友好提示，不进入会返回 permission_denied 的页面
    return '/tenant/no-access';
  }
  function enterAdminOnly(me) {
    state.adminOnly = true; state.adminMe = me || null;
    var app = $('#app'); if (app) app.classList.add('admin-only');
    var who = $('#who'); if (who) who.textContent = (me && me.user && (me.user.name || me.user.nickname)) || '管理员';
    hideLogin(); endStudioLoading();
    openAdminRoute(firstAdminPath(me));
  }
  function showAdminPublicAuth(mode, params) {
    $('#login-layer').hidden = false; $('#app').setAttribute('data-state', 'login');
    var card = $('.login-card'); if (card) card.hidden = true;
    var pub = $('#studio-admin-public'); if (!pub) return;
    pub.hidden = false;
    if (window.StudioAdmin) StudioAdmin.publicAuth(mode, params || {}, pub);
    else pub.innerHTML = '<div class="login-card"><p>管理模块尚未加载，请刷新页面。</p></div>';
  }
  function bindAdminLogin() {
    var form = $('#studio-admin-login-form'); if (!form || form.__bound) return; form.__bound = true;
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var err = $('#studio-admin-login-error'); if (err) { err.hidden = true; err.textContent = ''; }
      if (!window.StudioAdmin) { if (err) { err.hidden = false; err.textContent = '管理模块尚未加载'; } return; }
      try {
        var me = await StudioAdmin.loginEmail($('#studio-admin-email').value.trim(), $('#studio-admin-password').value);
        enterAdminOnly(me);
      } catch (ex) {
        if (err) { err.hidden = false; err.textContent = StudioAdmin.errMsg ? StudioAdmin.errMsg(ex) : (ex.message || '登录失败'); }
      }
    });
  }
  function detectAdminPublicAuth() {
    try {
      var q = new URLSearchParams(location.search);
      if (q.get('admin_invite')) return { mode: 'accept-invite', params: { token: q.get('admin_invite') } };
      if (q.get('admin_reset')) return { mode: 'reset-password', params: { token: q.get('admin_reset') } };
      if (q.get('admin_forgot')) return { mode: 'forgot-password', params: {} };
      if ((location.hash || '').indexOf('admin-forgot') >= 0) return { mode: 'forgot-password', params: {} };
    } catch (e) {}
    return null;
  }
  async function logout(show) {
    try { await sessionRequest('/logout', { method: 'POST' }); } catch (e) {}
    clearLocalSession();
    if (show !== false) showLogin();
  }
  async function verifySession() {
    try {
      var data = await sessionJson('/me');
      state.authenticated = true;
      state.sessionExpiresAt = Number(data.session && data.session.expiresAt) || 0;
      applyStudioUser(data.user);
      var u = await gh('/user');
      applyStudioUser(u);
      return true;
    } catch (e) {
      state.authenticated = false; state.sessionExpiresAt = 0; state.user = null;
      return false;
    }
  }
  async function importGithubToken(token) {
    var data = await sessionJson('/token', { method: 'POST', body: { token: token } });
    state.authenticated = true;
    state.sessionExpiresAt = Number(data.session && data.session.expiresAt) || 0;
    applyStudioUser(data.user);
    return data;
  }
  async function consumeLoginTicket() {
    var url;
    try { url = new URL(location.href); } catch (e) { return false; }
    var ticket = url.searchParams.get('studio_ticket');
    if (!ticket) return false;
    url.searchParams.delete('studio_ticket');
    try {
      var clean = url.pathname + (url.searchParams.toString() ? '?' + url.searchParams.toString() : '') + url.hash;
      history.replaceState(null, '', clean);
    } catch (e) {}
    try {
      var data = await sessionJson('/exchange', { method: 'POST', body: { ticket: ticket } });
      state.authenticated = true;
      state.sessionExpiresAt = Number(data.session && data.session.expiresAt) || 0;
      applyStudioUser(data.user);
      return true;
    } catch (e) {
      toast(e && e.code === 'ticket_replayed' ? '登录票据已使用，请重新登录' : '登录票据无效或已过期，请重新登录', 'fail');
      return false;
    }
  }
  async function tokenLogin() {
    var v = await openInputDialog('GitHub 访问令牌', '粘贴 GitHub Personal Access Token（需 repo 权限；提交后由服务端加密保存，浏览器不保存）', '', 'ghp_... 或 github_pat_...');
    if (!v) return;
    var trimmed = v.trim();
    // 只接受 GitHub token 格式，防止把其它凭据/密码误粘进页面或请求
    if (!/^(gh[pousr]_[A-Za-z0-9_]{10,}|github_pat_[A-Za-z0-9_]{20,})$/.test(trimmed)) {
      toast('Token 格式不正确（需要 ghp_ / gho_ / github_pat_ 等 GitHub Token）', 'fail');
      return;
    }
    try {
      await importGithubToken(trimmed);
      if (await verifySession()) {
        hideLogin(); setView('home'); loadAll();
      } else {
        toast('登录 Cookie 未保存，请允许第三方 Cookie 或改用 pages.dev 域名登录', 'fail');
      }
    } catch (e) {
      state.authenticated = false; state.sessionExpiresAt = 0; state.user = null;
      var loginMsg = 'Token 无效或没有仓库权限';
      if (e && e.code === 'too_many_attempts') { var retry = Number(e.data && e.data.retryAfter) || 0; loginMsg = '登录尝试过于频繁，请稍后再试' + (retry > 0 ? '（约 ' + Math.ceil(retry / 60) + ' 分钟）' : ''); }
      else if (e && e.code === 'github_token_invalid') loginMsg = 'GitHub 令牌无效或已过期';
      else if (e && e.code === 'forbidden_origin') loginMsg = '当前域名不允许登录，请从博客站点打开 Studio';
      else if (e && e.code === 'github_token_lookup_failed') loginMsg = '暂时无法验证 GitHub 令牌，请稍后重试';
      toast(loginMsg, 'fail');
    }
  }

  // ---------- load ----------
  async function loadFoldersFromManifest() {
    var set = { root: '未分类' };
    try {
      var f = await getFile('_data/studio.json');
      var data = jsyaml.load(f.text) || {};
      (data.folders || []).forEach(function (x) {
        if (typeof x === 'string') set[x] = x;
        else if (x && x.id) set[x.id] = x.name || x.id;
      });
    } catch (e) {}
    state.folders = Object.keys(set).map(function (id) { return { id: id, name: set[id] }; });
  }
  async function loadAll() {
    if (state.loading) { state.reloadQueued = true; return; }
    state.loading = true;
    $('#list-sub').textContent = '正在读取仓库…';
    try {
      await loadFoldersFromManifest();
      var tree = await gh('/git/trees/' + BRANCH + '?recursive=1');
      var paths = (tree.tree || []).map(function (x) { return x.path; })
        .filter(function (p) { return /\.(md|markdown)$/i.test(p) && /^(_posts|_drafts)\//.test(p); });
      var docs = new Array(paths.length);
      var readFailures = [];
      var cursor = 0;
      var workers = Math.min(8, Math.max(1, paths.length));
      await Promise.all(Array.from({ length: workers }, async function () {
        while (cursor < paths.length) {
          var idx = cursor++;
          var p = paths[idx];
          var ok = false;
          for (var attempt = 0; attempt < 2 && !ok; attempt++) {
            try { var f = await getFile(p); docs[idx] = docFromFile(p, f.text, f.sha); ok = true; }
            catch (e) { if (attempt === 1) { docs[idx] = null; readFailures.push(p); } }
          }
        }
      }));
      docs = docs.filter(Boolean);
      state.docs = docs;
      // 远端删除/移动了当前打开的文章时，关闭陈旧编辑器，避免继续编辑后把已删除文件重新写回。
      if (state.current && !docs.some(function (d) { return d.path === state.current.path; })) {
        clearTimeout(autosaveTimer);
        state.current = null; state.dirty = false;
        $('#editorPane').hidden = true; $('#landing').hidden = false; setPane('list');
        toast('当前文章已在远端被移动或删除，已关闭编辑器', 'fail');
      } else if (state.current) {
        // 保持当前打开文档与 state.docs 使用同一对象引用，避免后续保存只更新 state.current 导致侧栏显示旧标题/日期。
        var curDocIdx = docs.findIndex(function (d) { return d.path === state.current.path; });
        if (curDocIdx >= 0) docs[curDocIdx] = state.current;
      }
      var ids = {};
      state.folders.forEach(function (f) { ids[f.id] = 1; });
      docs.forEach(function (d) { if (d.folder && !ids[d.folder]) { ids[d.folder] = 1; state.folders.push({ id: d.folder, name: d.folder }); } });
      renderSidebar();
      // 后台管理页面由 StudioAdmin 自己负责渲染；并发/初始化加载完成时不要覆盖它
      if (state.view !== 'admin') {
        if (isPageView(state.view)) renderPage(state.view); else renderList();
      }
      renderLandingRecent();
      if (readFailures.length) toast('有 ' + readFailures.length + ' 篇文章读取失败（已重试），列表可能不完整：' + readFailures.slice(0, 2).join('、'), 'fail');
      if (tree.truncated) toast('仓库文件数量超过 GitHub 树接口上限，文件列表被截断，未列出的文章不会被删除', 'fail');
    } catch (e) {
      toast('加载失败：' + e.message, 'fail');
      $('#list-sub').textContent = '加载失败';
    } finally {
      state.loading = false;
      if (state.reloadQueued) { state.reloadQueued = false; setTimeout(function () { loadAll(); }, 0); }
    }
  }

  // ---------- page views ----------
  var PAGE_VIEWS = { home: 1, favorites: 1, projects: 1, 'projects-github': 1, 'projects-gitcode': 1, 'projects-gitee': 1, categories: 1, tags: 1, transfer: 1, backup: 1, 'time-tasks': 1, 'ai-config': 1, 'ai-chat': 1, 'ai-history': 1, 'ai-trash': 1, 'menu-admin': 1, permissions: 1, tenants: 1, users: 1, announcements: 1, profile: 1, admin: 1 };
  function isPageView(v) { return !!PAGE_VIEWS[v]; }

  // ---------- sidebar / list ----------
  function folderName(id) {
    var f = state.folders.filter(function (x) { return x.id === id; })[0];
    return f ? f.name : (id === 'root' ? '未分类' : id.split('/').pop());
  }
  function allTags() {
    var map = {};
    state.docs.forEach(function (d) { if (d.draft) return; (d.tags || []).forEach(function (t) { map[t] = (map[t] || 0) + 1; }); });
    return Object.keys(map).sort(function (a, b) { return map[b] - map[a]; }).slice(0, 24).map(function (t) { return { name: t, count: map[t] }; });
  }
  function buildFolderTree() {
    var root = { id: 'root', name: '未分类', children: [] };
    var map = { root: root };
    var roots = [root];
    function ensure(id, name) {
      if (map[id]) return map[id];
      var parts = id.split('/');
      var node = { id: id, name: name || folderName(id), children: [] };
      map[id] = node;
      if (parts.length === 1) {
        roots.push(node);
      } else {
        var parent = ensure(parts.slice(0, -1).join('/'), folderName(parts.slice(0, -1).join('/')));
        if (!parent.children.some(function (c) { return c.id === id; })) parent.children.push(node);
      }
      return node;
    }
    state.folders.forEach(function (f) { if (f.id !== 'root') ensure(f.id, f.name); });
    state.docs.forEach(function (d) { if (d.folder && d.folder !== 'root') ensure(d.folder, folderName(d.folder)); });
    function countFor(node) {
      return state.docs.filter(function (d) { return !d.draft && (d.folder === node.id || String(d.folder).startsWith(node.id + '/')); }).length;
    }
    Object.keys(map).forEach(function (id) { map[id].count = countFor(map[id]); });
    function sortNode(node) { node.children.sort(function (a, b) { return a.name.localeCompare(b.name, 'zh'); }); node.children.forEach(sortNode); }
    root.children = [];
    roots.forEach(sortNode);
    roots.sort(function (a, b) { return (b.count || 0) - (a.count || 0) || (a.id === 'root' ? -1 : b.id === 'root' ? 1 : a.name.localeCompare(b.name, 'zh')); });
    return { nodes: map, roots: roots };
  }
  function renderFolderTree(node, depth, collapsed) {
    var kids = node.children || [];
    var has = kids.length > 0;
    var isCollapsed = !!collapsed[node.id];
    var html = '<div class="folder-node" data-level="' + depth + '">' +
      '<button class="folder-item' + (state.folder === node.id && state.view === 'all' ? ' active' : '') + '" data-folder="' + esc(node.id) + '" type="button" style="--fdepth:' + depth + '">' +
      '<span class="f-arrow" data-toggle-folder="' + esc(node.id) + '">' + (has ? (isCollapsed ? '▸' : '▾') : '·') + '</span>' +
      '<span class="f-name">' + esc(node.name) + '</span><em>' + (node.count || 0) + '</em></button>';
    if (has && !isCollapsed) html += kids.map(function (k) { return renderFolderTree(k, depth + 1, collapsed); }).join('');
    // 已发布文章：按当前主题目录直接列出标题，点击标题进入文章（可预览、放大、再次编辑）。
    var docs = state.docs.filter(function (d) { return !d.draft && (d.folder || 'root') === node.id; })
      .sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
    if (docs.length && !isCollapsed) html += docs.map(function (d) {
      var active = state.current && state.current.path === d.path;
      return '<button class="article-tree-title' + (active ? ' active' : '') + '" type="button" data-path="' + esc(d.path) + '" style="--fdepth:' + (depth + 1) + '" title="' + esc(d.title) + '">' +
        '<span class="at-dot">•</span><span class="at-title">' + esc(d.title) + '</span></button>';
    }).join('');
    return html + '</div>';
  }
  function updateSideScrollThumb() {
    var sc = $('.sidebar-scroll'); var track = $('#side-thumb'); if (!sc || !track) return;
    var scrollable = sc.scrollHeight > sc.clientHeight + 4;
    track.parentNode.style.display = scrollable ? 'block' : 'none';
    if (!scrollable) return;
    var h = Math.max(24, Math.round(sc.clientHeight / sc.scrollHeight * sc.clientHeight));
    var top = Math.round(sc.scrollTop / (sc.scrollHeight - sc.clientHeight) * (sc.clientHeight - h));
    track.style.height = h + 'px'; track.style.transform = 'translateY(' + top + 'px)';
  }
  function renderSidebar() {
    var publishedCount = state.docs.filter(function (d) { return !d.draft; }).length;
    $('#count-all').textContent = publishedCount;
    $('#count-published').textContent = publishedCount;
    $('#count-drafts').textContent = state.docs.filter(function (d) { return d.draft; }).length;
    $('#count-starred').textContent = state.docs.filter(function (d) { return d.fm && d.fm.starred; }).length;
    $$('#side-nav .nav-item').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-view') === state.view); });
    var tree = buildFolderTree();
    var collapsed = {};
    try { collapsed = JSON.parse(localStorage.getItem('studio_folder_collapsed') || '{}'); } catch (e) {}
    var rootOpen = !collapsed['__tree__'];
    var total = state.docs.filter(function (d) { return !d.draft; }).length;
    $('#folders').innerHTML = '<div class="folder-tree">' +
      '<button class="folder-root-row" type="button" data-toggle-folder="__tree__"><span class="f-arrow">' + (rootOpen ? '▾' : '▸') + '</span><span>全部目录</span><em>' + total + '</em></button>' +
      (rootOpen ? '<div class="folder-root-children">' + tree.roots.map(function (r) { return renderFolderTree(r, 0, collapsed); }).join('') + '</div>' : '') +
      '</div>';
    updateSideScrollThumb();
    var tags = allTags();
    $('#tag-cloud').innerHTML = tags.length ? tags.map(function (t) {
      return '<button class="tag" data-tag="' + esc(t.name) + '" type="button">' + esc(t.name) + ' ' + t.count + '</button>';
    }).join('') : '<span class="hint">暂无标签</span>';
  }
  function filteredDocs() {
    var qs = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    var list = state.docs.filter(function (d) {
      if (state.view === 'drafts' && !d.draft) return false;
      if (state.view === 'starred' && !(d.fm && d.fm.starred)) return false;
      if ((state.view === 'all' || state.view === 'starred') && d.draft) return false;
      if (state.view === 'all' && state.folder !== 'all' && d.folder !== state.folder && !String(d.folder).startsWith(state.folder + '/')) return false;
      if (state.tag && (d.tags || []).indexOf(state.tag) < 0) return false;
      if (qs.length) {
        var hay = (state.searchField === 'title' ? d.title : state.searchField === 'body' ? d.body : (d.title + ' ' + d.body + ' ' + (d.tags || []).join(' ') + ' ' + (d.categories || []).join(' '))).toLowerCase();
        if (!qs.every(function (w) { return hay.indexOf(w) >= 0; })) return false;
      }
      return true;
    });
    return sortArray('doc', list);
  }
  function currentListTitle() {
    if (state.view === 'drafts') return '草稿';
    if (state.view === 'starred') return '收藏';
    if (state.view === 'media') return '资源库';
    if (state.tag) return '#' + state.tag;
    if (state.folder !== 'all') return String(state.folder).split('/').map(folderName).join(' / ');
    return '全部文章';
  }
  function renderArticleChrome() {
    var show = state.view === 'all';
    var filters = $('#article-filters'), treeBox = $('#article-dir-tree');
    if (filters) filters.style.display = show && state.articleMoreOpen ? 'flex' : 'none';
    if (treeBox) treeBox.style.display = show && state.articleMoreOpen ? 'block' : 'none';
    if (!show) return;
    var fs = $('#filter-folder');
    if (fs) {
      var opts = ['<option value="all">全部目录</option>'];
      state.folders.forEach(function (f) { var depth = String(f.id).split('/').length - 1; opts.push('<option value="' + esc(f.id) + '">' + esc('　'.repeat(depth) + f.name) + '</option>'); });
      fs.innerHTML = opts.join(''); fs.value = state.folder || 'all';
    }
    var ff = $('#filter-field'); if (ff) ff.value = state.searchField || 'all';
    var btn = $('#btn-select-all'); if (btn) btn.textContent = state.selecting ? '全选筛选结果' : '筛选并选择';
    if (treeBox) {
      var tree = buildFolderTree();
      var collapsed = {}; try { collapsed = JSON.parse(localStorage.getItem('studio_folder_collapsed') || '{}'); } catch (e) {}
      treeBox.innerHTML = tree.roots.map(function (r) { return renderFolderTree(r, 0, collapsed); }).join('');
    }
  }
  function docListHeaderHtml() {
    var cols = [{ key: 'title', label: '文章标题', dir: 'asc' }, { key: 'folder', label: '目录' }, { key: 'date', label: '日期' }, { key: 'words', label: '字数' }, { key: 'draft', label: '状态' }];
    return '<div class="listview-bar">' + sortHeaderHtml('doc', cols, '<span></span>') + '<div class="listview-tools">' + viewToggleHtml('doc') + '</div></div>' + sortChipsHtml('doc');
  }
  function docRowHtml(d) {
    var active = state.current && state.current.path === d.path;
    var checked = state.selected.has(d.path) ? ' checked' : '';
    var mode = getViewMode('doc');
    var folder = d.draft ? '草稿' : folderName(d.folder);
    if (mode === 'card') {
      return '<div class="doc-card' + (active ? ' active' : '') + '" draggable="true" data-drag-path="' + esc(d.path) + '" data-path="' + esc(d.path) + '" tabindex="0" data-page-row title="' + esc(d.title) + ' · ' + esc(folder) + ' · ' + esc(d.date) + ' · ' + d.words + ' 字">' +
        '<div class="doc-card-top"><input class="doc-check" type="checkbox" data-check="' + esc(d.path) + '"' + checked + ' aria-label="选择">' + (d.fm && d.fm.image ? '<img class="doc-cover" src="' + esc(d.fm.image) + '" alt="" loading="lazy">' : '') + '<div class="doc-card-body"><h3 class="truncate" title="' + esc(d.title) + '">' + esc(d.title) + '</h3>' +
        '<p class="doc-excerpt" title="' + esc(d.excerpt || '空白文档') + '">' + esc(d.excerpt || '空白文档') + '</p>' +
        '<div class="doc-meta"><span>' + (d.fm && d.fm.starred ? '★ ' : '') + '</span><span class="truncate">' + esc(folder) + '</span><span class="dot"></span><span>' + esc(d.date) + '</span><span class="dot"></span><span>' + d.words + ' 字</span></div></div></div></div>';
    }
    return '<div class="doc-card doc-row' + (active ? ' active' : '') + '" draggable="true" data-drag-path="' + esc(d.path) + '" data-path="' + esc(d.path) + '" tabindex="0" data-page-row title="' + esc(d.title) + ' · ' + esc(folder) + ' · ' + esc(d.date) + ' · ' + d.words + ' 字">' +
      '<input class="doc-check" type="checkbox" data-check="' + esc(d.path) + '"' + checked + ' aria-label="选择">' +
      '<div class="doc-row-main"><h3 class="truncate" title="' + esc(d.title) + '">' + esc(d.title) + '</h3><p class="truncate" title="' + esc(d.excerpt || '空白文档') + '">' + esc(d.excerpt || '空白文档') + '</p></div>' +
      '<div class="doc-row-folder truncate" title="' + esc(folder) + '">' + esc(folder) + '</div><div class="doc-row-date">' + (function (v) { var a = String(v || '').split(' '); return esc(a[0] || '') + (a[1] ? '<br>' + esc(a.slice(1).join(' ')) : ''); })(d.date) + '</div><div class="doc-row-words">' + d.words + ' 字</div><div class="doc-row-state">' + (d.draft ? '草稿' : '已发布') + '</div></div>';
  }
  function renderList() {
    if (state.view === 'media') { renderMedia(); return; }
    var all = filteredDocs();
    var pg = pageSlice('doc', all);
    renderArticleChrome();
    var title = currentListTitle();
    $('#list-title').textContent = title;
    $('#list-sub').textContent = '共 ' + pg.total + ' 篇 · ' + (state.query ? '搜索 “' + state.query + '”' : '第 ' + pg.page + '/' + pg.pages + ' 页');
    $('#crumb').textContent = title;
    $('#doc-list').classList.toggle('selecting', state.selecting);
    $('#doc-list').className = 'list-scroll view-' + getViewMode('doc') + (state.selecting ? ' selecting' : '');
    var extra = $('#list-extra');
    if (extra) extra.innerHTML = docListHeaderHtml();
    if (!pg.total) {
      $('#doc-list').innerHTML = '<div class="doc-empty"><b>' + (state.query ? '没有匹配的文章' : '这里还没有文章') + '</b>' + (state.query ? '换个关键词，或清空搜索' : '点击「新建文档」开始写作') + '</div>';
    } else {
      $('#doc-list').innerHTML = pg.rows.map(docRowHtml).join('');
    }
    var pager = $('#list-pager'); if (pager) { pager.innerHTML = pagerHtml('doc', pg.total, pg.page, pg.pages, pg.size, '#doc-list'); pager.hidden = false; }
    renderSidebar();
    renderLandingRecent();
    updateSelectBar();
    var more = $('#btn-article-more'); if (more) more.textContent = state.articleMoreOpen ? '收起筛选' : '展开更多';
  }
  function renderLandingStats() {
    var el = $('#landing-stats');
    if (!el) return;
    var pub = state.docs.filter(function (d) { return !d.draft; });
    var words = pub.reduce(function (n, d) { return n + (d.words || 0); }, 0);
    el.innerHTML = '<span><b>' + pub.length + '</b> 篇文章</span><span><b>' + Math.round(words / 1000) + 'k</b> 字</span><span><b>' + (state.folders.length - 1) + '</b> 个目录</span><span><b>' + state.docs.filter(function (d) { return d.draft; }).length + '</b> 篇草稿</span>';
  }
  function renderLandingRecent() {
    renderLandingStats();
    var recent = state.docs.filter(function (d) { return !d.draft; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }).slice(0, 5);
    var el = $('#landing-recent');
    if (!el) return;
    el.innerHTML = recent.length ? '<h4>最近文章</h4>' + recent.map(function (d) {
      return '<button class="recent-item" data-path="' + esc(d.path) + '" type="button"><span class="rt">' + esc(d.title) + '</span><time>' + esc(d.date) + '</time></button>';
    }).join('') : '';
  }
  function updateSelectBar() {
    $('#select-bar').hidden = !state.selecting;
    $('#select-count').textContent = '已选 ' + state.selected.size + ' 篇';
    $('#btn-select').textContent = state.selecting ? '完成' : '选择';
  }
  function setView(view) {
    var legacyAdmin = { 'menu-admin': '/tenant/menus', permissions: '/tenant/permissions', tenants: '/platform/tenants', users: '/tenant/users', announcements: '/platform/announcements' };
    if (legacyAdmin[view]) { state.adminRoute = legacyAdmin[view]; view = 'admin'; }
    if (view !== 'ai-config') { state.aiProviderModal = null; document.body.classList.remove('ai-modal-open'); }
    state.view = view; state.folder = 'all'; state.tag = '';
    state.returnView = null;
    state.selecting = false;
    if (view !== 'transfer') state.selected.clear();
    closeSidebar();
    if ($('#app').classList.contains('focus-mode')) toggleFocus(false);
    $('#app').setAttribute('data-view', view);
    var label = view === 'home' ? '首页' : view === 'media' ? '资源库' : view === 'drafts' ? '草稿' : view === 'favorites' ? '我的收藏' : view === 'starred' ? '我的收藏' : view === 'time-tasks' ? '定时任务' : view === 'admin' ? (function () { var b = $$('#side-nav [data-admin-route]').filter(function (x) { return x.getAttribute('data-admin-route') === state.adminRoute; })[0]; return b ? b.textContent.replace(/^·\s*/, '').trim() : '管理后台'; })() : '全部文章';
    $('#crumb').textContent = label;
    if (isPageView(view)) {
      $('#app').setAttribute('data-page', '1');
      $('#pagePane').hidden = false;
      if (view !== 'ai-chat') { $('#pagePane').classList.remove('chat-page'); document.body.classList.remove('chat-fullscreen'); }
      else { $('#pagePane').classList.add('chat-page'); }
      $$('#side-nav .nav-item').forEach(function (b) {
        var isAdminItem = b.hasAttribute('data-admin-route');
        var active = view === 'admin' ? (isAdminItem && b.getAttribute('data-admin-route') === state.adminRoute) : (!isAdminItem && b.getAttribute('data-view') === view);
        b.classList.toggle('active', active);
      });
      openActiveGroups();
      syncNavAria();
      ensureActiveNavVisible();
      renderPage(view);
      refreshSchedule();
      return;
    }
    $('#app').setAttribute('data-page', '0');
    $('#pagePane').hidden = true;
    $('#pagePane').classList.remove('chat-page');
    if (window.innerWidth <= 960) setPane('list');
    if (view === 'media') { loadMedia(); }
    else renderList();
    refreshSchedule();
  }
  function syncNavAria() {
    $$('#side-nav .nav-group').forEach(function (g) {
      var toggle = g.querySelector(':scope > .nav-group-toggle');
      var items = g.querySelector(':scope > .nav-group-items');
      if (toggle) {
        if (!toggle.id) toggle.id = 'nav-group-toggle-' + (g.getAttribute('data-nav-group') || Math.random().toString(36).slice(2, 7));
        if (items) {
          if (!items.id) items.id = 'nav-group-items-' + (g.getAttribute('data-nav-group') || Math.random().toString(36).slice(2, 7));
          toggle.setAttribute('aria-controls', items.id);
        }
        toggle.setAttribute('aria-expanded', String(!g.classList.contains('collapsed')));
      }
    });
    $$('#side-nav .nav-subgroup').forEach(function (sg) {
      var toggle = sg.querySelector(':scope > .nav-subgroup-toggle');
      var items = sg.querySelector(':scope > .nav-subgroup-items');
      if (toggle) {
        if (!toggle.id) toggle.id = 'nav-subgroup-toggle-' + Math.random().toString(36).slice(2, 7);
        if (items) {
          if (!items.id) items.id = 'nav-subgroup-items-' + Math.random().toString(36).slice(2, 7);
          toggle.setAttribute('aria-controls', items.id);
        }
        toggle.setAttribute('aria-expanded', String(!sg.classList.contains('collapsed')));
      }
    });
    $$('#side-nav .nav-item').forEach(function (b) {
      if (b.classList.contains('active')) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
  }
  function ensureActiveNavVisible() {
    var item = $('#side-nav .nav-item.active');
    if (!item) return;
    var scroll = item.closest('.sidebar-scroll');
    if (!scroll) return;
    var sr = scroll.getBoundingClientRect(), ir = item.getBoundingClientRect();
    if (ir.top < sr.top + 8 || ir.bottom > sr.bottom - 8) {
      try { item.scrollIntoView({ block: 'nearest' }); } catch (e) {}
    }
  }
  function openActiveGroups() {
    $$('.nav-subgroup').forEach(function (sg) {
      var items = sg.querySelectorAll('[data-view]');
      var active = Array.prototype.some.call(items, function (b) {
        if (state.view === 'admin' && b.hasAttribute('data-admin-route')) return b.getAttribute('data-admin-route') === state.adminRoute;
        return state.view !== 'admin' && !b.hasAttribute('data-admin-route') && b.getAttribute('data-view') === state.view;
      });
      if (active) sg.classList.remove('collapsed');
    });
    $$('.nav-group').forEach(function (g) {
      var items = g.querySelectorAll('[data-view]');
      var active = Array.prototype.some.call(items, function (b) {
        if (state.view === 'admin' && b.hasAttribute('data-admin-route')) return b.getAttribute('data-admin-route') === state.adminRoute;
        return state.view !== 'admin' && !b.hasAttribute('data-admin-route') && b.getAttribute('data-view') === state.view;
      });
      if (active) g.classList.remove('collapsed');
    });
    syncNavAria();
  }
  function renderPage(view) {
    var legacyAdmin = { 'menu-admin': '/tenant/menus', permissions: '/tenant/permissions', tenants: '/platform/tenants', users: '/tenant/users', announcements: '/platform/announcements' };
    if (legacyAdmin[view]) { state.adminRoute = legacyAdmin[view]; setView('admin'); return; }
    var fn = { home: renderHome, favorites: renderFavoritesPage, projects: function () { renderProjects('all'); }, 'projects-github': function () { renderProjects('github'); }, 'projects-gitcode': function () { renderProjects('gitcode'); }, 'projects-gitee': function () { renderProjects('gitee'); }, categories: renderCategoriesPage, tags: renderTagsPage, transfer: renderTransferPage, backup: renderBackupPage, 'time-tasks': renderTimeTasksPage, 'ai-config': renderAIConfigPage, 'ai-chat': renderAIChatPage, 'ai-history': renderAIHistoryPage, 'ai-trash': renderAITrashPage, profile: renderProfilePage, admin: renderAdminPage }[view];
    if (fn) fn();
  }
  function openAdminRoute(path) {
    path = String(path || '/platform/overview');
    if (path.charAt(0) !== '/') path = '/' + path;
    state.adminRoute = path.split('?')[0];
    state.adminQuery = path.split('?')[1] || '';
    if (state.view === 'admin') {
      $('#crumb').textContent = (function () { var b = $$('#side-nav [data-admin-route]').filter(function (x) { return x.getAttribute('data-admin-route') === state.adminRoute; })[0]; return b ? b.textContent.replace(/^·\s*/, '').trim() : '管理后台'; })();
      $$('#side-nav .nav-item').forEach(function (b) { b.classList.toggle('active', b.hasAttribute('data-admin-route') && b.getAttribute('data-admin-route') === state.adminRoute); });
      openActiveGroups();
      syncNavAria();
      ensureActiveNavVisible();
      renderPage('admin');
    } else {
      setView('admin');
    }
    closeSidebar();
  }
  function renderAdminPage() {
    var pane = $('#pagePane');
    if (!window.StudioAdmin) { pane.innerHTML = pageHead('管理平台', '管理模块未加载') + '<div class="home-card"><div class="home-empty">请刷新页面重试。</div></div>'; return; }
    StudioAdmin.setNavigate(openAdminRoute);
    StudioAdmin.setOnMeChange(syncAdminNav);
    StudioAdmin.render((state.adminRoute || (state.adminOnly ? '/tenant/dashboard' : '/platform/overview')) + (state.adminQuery ? '?' + state.adminQuery : ''), pane);
  }
  function syncAdminNav(me) {
    state.adminMe = me || null;
    var adminSearch = document.querySelector('[data-admin-nav-search]');
    if (adminSearch) adminSearch.hidden = !me;
    if (!me) { var ar = document.getElementById('admin-nav-results'); if (ar) { ar.hidden = true; ar.innerHTML = ''; } var aq = document.getElementById('admin-nav-q'); if (aq) { aq.value = ''; aq.setAttribute('aria-expanded', 'false'); } return; }
    var allowed = {};
    (function walk(list) { (list || []).forEach(function (m) { if (m.path) allowed[m.path] = true; if (m.children) walk(m.children); }); })(me.menus || []);
    var canPlatformOverview = me.effectiveScope === 'platform' && !me.supportMode && !!(me.permissions && (me.permissions['*'] === 'platform' || me.permissions['platform.ops.view']));
    $$('#side-nav [data-admin-route]').forEach(function (b) {
      var route = b.getAttribute('data-admin-route');
      var ok = !!allowed[route] || (route === '/platform/overview' && canPlatformOverview);
      b.classList.toggle('admin-hidden', !ok);
      if (ok) b.removeAttribute('aria-hidden'); else b.setAttribute('aria-hidden', 'true');
    });
    $$('.admin-nav-group').forEach(function (g) {
      $$('.nav-subgroup', g).forEach(function (sg) {
        var subItems = Array.prototype.slice.call(sg.querySelectorAll('[data-admin-route]'));
        var subAny = subItems.some(function (b) { return !b.classList.contains('admin-hidden'); });
        sg.classList.toggle('admin-hidden', !subAny);
      });
      var items = Array.prototype.slice.call(g.querySelectorAll('[data-admin-route]'));
      var any = items.some(function (b) { return !b.classList.contains('admin-hidden'); });
      g.classList.toggle('admin-hidden', !any);
    });
    if (state.view === 'admin') openActiveGroups();
  }
  function setPane(pane) {
    state.mobilePane = pane;
    $('#app').setAttribute('data-pane', pane);
  }
  function syncSidebarA11y() {
    var btn = $('#btn-menu'), app = $('#app'), sb = $('#sidebar');
    if (!btn || !app || !sb) return;
    var mobile = window.innerWidth <= 960;
    var collapsed = app.classList.contains('sidebar-collapsed');
    var open = sb.classList.contains('open');
    var label = mobile ? (open ? '关闭菜单' : '打开菜单') : (collapsed ? '展开侧栏' : '收起侧栏');
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
    btn.setAttribute('aria-controls', 'sidebar');
    btn.setAttribute('aria-expanded', String(mobile ? open : !collapsed));
    if (mobile && !open) { sb.setAttribute('inert', ''); sb.setAttribute('aria-hidden', 'true'); }
    else { sb.removeAttribute('inert'); sb.removeAttribute('aria-hidden'); }
  }
  function openSidebar() {
    $('#sidebar').classList.add('open'); $('#scrim').classList.add('show'); setTimeout(updateSideScrollThumb, 30);
    safeStore(LS.sidebar, 'open');
    syncSidebarA11y();
    ensureActiveNavVisible();
    var first = $('#side-nav .nav-item.active') || $('#side-nav button, #side-nav a');
    if (first && window.innerWidth <= 960) setTimeout(function () { try { first.focus({ preventScroll: true }); } catch (e) {} }, 30);
  }
  function closeSidebar() {
    var wasOpen = $('#sidebar').classList.contains('open');
    $('#sidebar').classList.remove('open'); $('#scrim').classList.remove('show');
    syncSidebarA11y();
    if (wasOpen && window.innerWidth <= 960) {
      var mb = $('#btn-menu');
      if (mb) { try { mb.focus({ preventScroll: true }); } catch (e) {} }
    }
  }

  // ---------- editor ----------
  function defaultTypoSetting() {
    var t = Object.assign({}, DEFAULT_TYPO);
    try {
      var s = Number(localStorage.getItem('studio_default_size'));
      var l = Number(localStorage.getItem('studio_default_leading'));
      var w = Number(localStorage.getItem('studio_default_width'));
      if (isFinite(s) && s >= 10 && s <= 40) t.size = Math.round(s);
      if (isFinite(l) && l >= 1.2 && l <= 3) t.leading = Math.round(l * 100) / 100;
      if (isFinite(w) && w >= 480 && w <= 1400) t.width = Math.round(w);
    } catch (e) {}
    return t;
  }
  function typoOf(fm) {
    fm = fm || {};
    var d = defaultTypoSetting();
    return {
      font: fm.font === 'sans' ? 'sans' : 'serif',
      size: parseInt(fm.font_size, 10) || d.size,
      leading: parseFloat(fm.line_height) || d.leading,
      width: parseInt(fm.content_width, 10) || d.width
    };
  }
  function normalizeColor(value, fallback) {
    var s = String(value || '').trim(); if (!s) return fallback;
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(s)) return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
    try {
      var ctx = document.createElement('canvas').getContext('2d');
      ctx.fillStyle = '#000000'; ctx.fillStyle = s;
      var out = String(ctx.fillStyle || '').toLowerCase();
      if (/^#[0-9a-f]{6}$/.test(out)) return out;
    } catch (e) {}
    return fallback;
  }
  function themeColorDefaults() {
    var rootCs = getComputedStyle(document.documentElement), bodyCs = getComputedStyle(document.body);
    var text = normalizeColor(rootCs.getPropertyValue('--text'), normalizeColor(bodyCs.color, '#e7edf4'));
    var bg = normalizeColor(rootCs.getPropertyValue('--panel'), normalizeColor(rootCs.getPropertyValue('--bg'), normalizeColor(bodyCs.backgroundColor, '#0b0f14')));
    return { text: text, bg: bg };
  }
  function applyTypo(fm) {
    var t = typoOf(fm);
    var host = $('#editor-host');
    host.style.setProperty('--editor-font', t.font === 'sans' ? 'var(--font)' : 'var(--serif)');
    host.style.setProperty('--editor-size', t.size + 'px');
    host.style.setProperty('--editor-leading', t.leading);
    host.style.setProperty('--editor-width', t.width + 'px');
    host.style.setProperty('--editor-color', fm.text_color || 'var(--text)');
    host.style.setProperty('--editor-bg', fm.bg_color || 'var(--panel)');
    host.setAttribute('data-code-theme', fm.code_theme || 'dark');
    host.classList.toggle('code-wrap', fm.code_wrap === 'wrap');
    if (state.tinymce) {
      try {
        var body = state.tinymce.getBody();
        var light = document.documentElement.getAttribute('data-theme') === 'light';
        body.style.fontFamily = t.font === 'sans' ? '-apple-system,BlinkMacSystemFont,Segoe UI,PingFang SC,Noto Sans SC,sans-serif' : 'Georgia,Noto Serif SC,Songti SC,serif';
        body.style.fontSize = t.size + 'px';
        body.style.lineHeight = String(t.leading);
        body.style.color = fm.text_color || (light ? '#20252b' : '#e7edf4');
        body.style.background = fm.bg_color || (light ? '#ffffff' : '#11161d');
        body.style.maxWidth = t.width + 'px';
        body.style.margin = '0 auto';
        body.style.padding = '0 4px 70px';
        body.setAttribute('data-code-theme', fm.code_theme || 'dark');
        body.classList.toggle('code-wrap', fm.code_wrap !== 'nowrap');
      } catch (e) {}
    }
  }
  function editorThemeCss(isLight) {
    var bg = isLight ? '#ffffff' : '#11161d';
    var text = isLight ? '#20252b' : '#e7edf4';
    var preBg = isLight ? '#f6f8fa' : '#161c25';
    var preLine = isLight ? '#e4ded3' : '#232b36';
    var thBg = isLight ? '#faf8f4' : '#1b2230';
    var quoteColor = isLight ? '#66707c' : '#93a0b0';
    var accent = isLight ? '#12876e' : '#4fd1b0';
    var thumb = isLight ? '#cfc7ba' : '#3a4656';
    return 'html{overflow-y:auto!important;height:auto;scrollbar-width:thin;background:' + bg + '} body::-webkit-scrollbar{width:8px} body::-webkit-scrollbar-thumb{background:' + thumb + ';border-radius:4px} body{overflow-y:auto!important;min-height:100%;padding-bottom:110px!important;-webkit-overflow-scrolling:touch;touch-action:pan-y;background:' + bg + ';color:' + text + ';font-family:Georgia,"Noto Serif SC",serif;font-size:16px;line-height:1.9;padding:0 4px 70px;max-width:760px;margin:0 auto} pre{white-space:nowrap;word-break:break-word;background:' + preBg + ';border:1px solid ' + preLine + ';border-radius:10px;padding:12px 14px;overflow:auto} body.code-wrap pre,body.code-wrap pre code{white-space:pre-wrap;word-break:break-word} code{font-family:ui-monospace,monospace} table{border-collapse:collapse;width:100%} th,td{border:1px solid ' + preLine + ';padding:6px 9px} th{background:' + thBg + '} blockquote{border-left:3px solid ' + accent + ';margin:1em 0;padding:.4em 1em;background:' + preBg + ';color:' + quoteColor + '} a{color:' + accent + '} .callout{border:1px solid ' + preLine + ';border-left:4px solid ' + accent + ';border-radius:10px;padding:10px 14px;margin:1em 0;background:' + preBg + '} .callout.warn{border-left-color:#b7791f} .subtitle{font-size:1.1em;color:' + quoteColor + ';font-weight:500} img{max-width:100%;max-height:70vh;object-fit:contain;border-radius:10px;display:block;margin:1em auto} .tm-code-gutter{pointer-events:auto!important;touch-action:manipulation} .tm-code-gutter .tm-code-ln{pointer-events:auto!important;cursor:pointer;padding:0 7px;margin-right:-7px;border-radius:4px} .tm-code-gutter .tm-code-ln:active{background:color-mix(in srgb,var(--tm-code-accent) 20%,transparent)} @media(max-width:640px){.tm-code-body{font-size:max(16px,var(--tm-code-size))!important}.tm-code-gutter{font-size:max(16px,var(--tm-code-size))!important}.tm-code-gutter .tm-code-ln{padding:0 10px;margin-right:-10px}.tm-code-tools select,.tm-code-tools button{min-height:36px!important;height:36px!important;font-size:12px!important}.tm-code-gutter .tm-code-ln.is-current{font-weight:750}.tm-code-head{flex-direction:row!important;align-items:center!important;gap:6px!important;padding:8px 9px!important}.tm-code-meta{display:flex!important;flex:1 1 auto!important;min-width:0;overflow-x:auto;gap:10px!important;scrollbar-width:none}.tm-code-meta::-webkit-scrollbar{display:none}.tm-code-meta-line{flex:0 0 auto;white-space:nowrap;font-size:10px!important}.tm-code-meta-value{max-width:110px}.tm-code-tools{flex-wrap:nowrap!important;justify-content:flex-start!important;max-width:54%;overflow-x:auto;scrollbar-width:none}.tm-code-tools::-webkit-scrollbar{display:none}.tm-code-tools select,.tm-code-tools button{flex:0 0 auto}}';
  }
  function refreshEditorThemeCss() {
    if (!state.tinymce) return;
    try {
      var doc = state.tinymce.getDoc();
      if (!doc || !doc.head) return;
      var style = doc.getElementById('studio-editor-theme');
      if (!style) { style = doc.createElement('style'); style.id = 'studio-editor-theme'; doc.head.appendChild(style); }
      style.textContent = editorThemeCss(document.documentElement.getAttribute('data-theme') === 'light');
    } catch (e) {}
  }
  function editorHostHeight() { return Math.max(320, ($('#editor-host').clientHeight || 520)); }
  function updateWordCount() {
    var n = 0;
    if (state.mode === 'markdown') n = wordCount(expandMediaTokens($('#md-input').value));
    else if (state.tinymce) {
      var clone = state.tinymce.getBody().cloneNode(true);
      Array.prototype.forEach.call(clone.querySelectorAll('.tm-ed-chart'), function (el) { el.remove(); });
      n = wordCount(clone.innerText || '');
    }
    else n = wordCount($('#md-input').value);
    $('#chip-words').textContent = n + ' 字 · 约 ' + Math.max(1, Math.round(n / 400)) + ' 分钟';
    return n;
  }
  function setDirty(v) {
    state.dirty = v;
    var el = $('#save-state');
    if (!el) return;
    el.className = 'save-state' + (v ? ' dirty' : '');
    el.textContent = v ? '未保存' : '已保存';
  }
  function htmlToMarkdown(html) {
    if (!html) return '';
    try {
      var richFrameParts = [];
      try {
        var holder = document.createElement('div');
        holder.innerHTML = String(html);
        Array.prototype.forEach.call(holder.querySelectorAll('.tm-code-frame'), function (frame) {
          var token = '@@TMFRAME' + richFrameParts.length + '@@';
          var clean = frame.cloneNode(true);
          Array.prototype.forEach.call(clean.querySelectorAll('.tm-code-gutter'), function (n) { n.remove(); });
          Array.prototype.forEach.call(clean.querySelectorAll('.tm-code-tools .tm-code-theme-btn, .tm-code-tools .tm-code-lang-btn, .tm-code-tools .tm-code-style-btn, .tm-code-tools .tm-code-more-btn, .tm-code-tools .tm-code-sel-btn, .tm-code-tools .tm-code-before-btn, .tm-code-tools .tm-code-expand-btn'), function (n) { n.remove(); });
          Array.prototype.forEach.call(clean.querySelectorAll('[contenteditable]'), function (n) { n.setAttribute('contenteditable', 'false'); });
          clean.removeAttribute('contenteditable');
          clean.style.removeProperty('--tm-code-gutter-w');
          Array.prototype.forEach.call(clean.querySelectorAll('.is-current, .is-selected'), function (n) { n.classList.remove('is-current', 'is-selected'); });
          richFrameParts.push(clean.outerHTML);
          frame.parentNode.replaceChild(document.createTextNode('\n\n' + token + '\n\n'), frame);
        });
        html = holder.innerHTML;
      } catch (e0) {}
      var richCodeParts = [];
      html = String(html).replace(/<pre\b[^>]*class="[^"]*\btm-code\b[^"]*"[^>]*>[\s\S]*?<\/pre>/gi, function (m) {
        var token = '@@TMCODE' + richCodeParts.length + '@@';
        richCodeParts.push(m);
        return '\n\n' + token + '\n\n';
      });
      var td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*', strongDelimiter: '**' });
      if (window.turndownPluginGfm) td.use(turndownPluginGfm.gfm);
      td.addRule('techHtmlBlock', {
        filter: function (node) {
          if (!node || node.nodeType !== 1) return false;
          if (node.hasAttribute && node.hasAttribute('data-tm')) return true;
          var cls = String((node.getAttribute && node.getAttribute('class')) || '');
          return /(^|\s)(tm-|tech-)/.test(cls);
        },
        replacement: function (content, node) { return '\n\n' + node.outerHTML + '\n\n'; }
      });
      td.addRule('styledSpan', {
        filter: function (node) { return node.nodeName === 'SPAN' && node.getAttribute('style'); },
        replacement: function (content, node) { return '<span style="' + node.getAttribute('style') + '">' + content + '</span>'; }
      });
      td.addRule('preLanguage', {
        filter: function (node) { return node.nodeName === 'PRE'; },
        replacement: function (content, node) {
          var cls = node.getAttribute('class') || '';
          if (/(^|\s)tm-code(\s|$)/.test(cls)) return '\n\n' + node.outerHTML + '\n\n';
          var m = cls.match(/language-([\w-]+)/); var lang = m ? m[1] : '';
          var code = node.querySelector('code'); var text = code ? code.textContent : node.textContent;
          return '\n\n```' + lang + '\n' + text.replace(/\n$/, '') + '\n```\n\n';
        }
      });
      td.addRule('callout', {
        filter: function (node) { return node.nodeType === 1 && node.classList && node.classList.contains('callout'); },
        replacement: function (content, node) { return '<div class="callout ' + (node.classList.contains('warn') ? 'warn' : 'info') + '">' + content + '</div>'; }
      });
      td.addRule('subtitle', {
        filter: function (node) { return node.nodeName === 'P' && node.classList && node.classList.contains('subtitle'); },
        replacement: function (content) { return '<p class="subtitle">' + content + '</p>'; }
      });
      td.addRule('alignment', {
        filter: function (node) {
          return node.nodeName === 'P' && node.style && (node.style.textAlign === 'center' || node.style.textAlign === 'right');
        },
        replacement: function (content, node) { return '<p style="text-align:' + node.style.textAlign + '">' + content + '</p>'; }
      });
      var out = td.turndown(html).replace(/&nbsp;/g, ' ');
      out = out.replace(/@@TMFRAME(\d+)@@/g, function (_, i) { return richFrameParts[Number(i)] || ''; });
      out = out.replace(/@@TMCODE(\d+)@@/g, function (_, i) { return richCodeParts[Number(i)] || ''; });
      return out.replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').trim();
    } catch (e) { return ''; }
  }
  function markdownToHtml(md) {
    try { return marked.parse(md || '', { gfm: true, breaks: false }); } catch (e) { return '<p></p>'; }
  }
  function serializeEditor() {
    if (state.mode === 'markdown' || !state.tinymce) {
      var raw = $('#md-input').value;
      return state.mdShowHtml ? raw : expandMediaTokens(raw);
    }
    var editableBackup = [];
    try {
      clearCodeDeleteWarning();
      codeFrames().forEach(function (f) {
        try { f.classList.remove('is-delete-warning'); f.classList.remove('is-selected'); } catch (e) {}
        [f, f.querySelector('.tm-code-head'), f.querySelector('.tm-code-body')].forEach(function (el) {
          if (el && el.hasAttribute('contenteditable')) {
            editableBackup.push([el, el.getAttribute('contenteditable')]);
            el.removeAttribute('contenteditable');
          }
        });
        highlightCodeFrame(f, false);
      });
    } catch (e) {}
    var richHtml = state.tinymce.getContent();
    editableBackup.forEach(function (pair) { try { pair[0].setAttribute('contenteditable', pair[1]); } catch (e) {} });
    return htmlToMarkdown(richHtml);
  }
  function renderMdPreview() {
    var md = expandMediaTokens($('#md-input').value || '');
    try { $('#md-preview').innerHTML = DOMPurify.sanitize(marked.parse(md, { gfm: true, breaks: false }), { ADD_ATTR: ['target'] }); }
    catch (e) { $('#md-preview').innerHTML = '<p class="hint">预览生成失败：' + esc((e && e.message) || 'Markdown 解析异常') + '</p>'; }
    $('#md-preview').style.fontFamily = ($('#ty-font') && $('#ty-font').value === 'sans') ? 'var(--font)' : 'var(--serif)';
  }
  function fallbackToMarkdown(md, keepDirty) {
    state.tinymce = null;
    state.tinymceLoading = false;
    state.mode = 'markdown';
    $('#editor-loading').hidden = true;
    $('#rich-wrap').hidden = true;
    $('#md-editor').hidden = false;
    state.mdShowHtml = false;
    var folded = foldMediaBlocks(md || '');
    $('#md-input').value = folded;
    mdResetHistory(folded);
    var box = $('#md-editor'); if (box) box.classList.toggle('preview-off', !state.mdPreview);
    renderMediaStrip();
    renderMdPreview();
    setDirty(!!keepDirty && !!state.dirty);
    syncEditorQuickbar();
    toast('富文本编辑器不可用，已切换为 Markdown 模式', 'fail');
  }
  function ensureTinyMCE(cb) {
    if (window.tinymce) { cb(); return; }
    state._tinyQueue = state._tinyQueue || [];
    state._tinyQueue.push(cb);
    if (state._tinyLoading) return;
    state._tinyLoading = true;
    var s = document.createElement('script');
    s.src = '/assets/studio/vendor/tinymce/tinymce.min.js';
    s.onload = function () {
      state._tinyLoading = false;
      var q = state._tinyQueue || []; state._tinyQueue = [];
      q.forEach(function (f) { try { f(); } catch (e) { fallbackToMarkdown($('#md-input').value || ''); } });
    };
    s.onerror = function () { state._tinyLoading = false; fallbackToMarkdown($('#md-input').value || ''); };
    document.head.appendChild(s);
  }
  function initRich(md, keepDirty) {
    var wrap = $('#rich-wrap');
    wrap.hidden = false;
    $('#md-editor').hidden = true;
    if (state.tinymce) {
      state.tinymce.setContent(markdownToHtml(md));
      applyTypo(state.current.fm);
      bindCodeFrameEvents(state.tinymce);
      decorateCodeFrames();
      updateWordCount(); renderOutline();
      return;
    }
    if (state.tinymceLoading) return;
    if (!window.tinymce) {
      $('#editor-loading').hidden = false;
      ensureTinyMCE(function () {
        // 异步加载期间可能已切换文档或切回 Markdown：必须采用当前内容与当前模式，不能使用旧快照。
        if (state.mode !== 'wysiwyg' || !state.current) {
          state.tinymceLoading = false;
          $('#editor-loading').hidden = true;
          return;
        }
        initRich(expandMediaTokens($('#md-input').value || ''), keepDirty);
      });
      return;
    }
    state.tinymceLoading = true;
    $('#editor-loading').hidden = false;
    clearTimeout(window.__editorFallbackTimer);
    window.__editorFallbackTimer = setTimeout(function () {
      if (!state.tinymce && state.tinymceLoading && state.mode === 'wysiwyg' && state.current) fallbackToMarkdown(expandMediaTokens($('#md-input').value || ''), keepDirty);
    }, 12000);
    if (!document.getElementById('rich-input')) wrap.innerHTML = '<textarea id="rich-input"></textarea>';
    state.initializing = true;
    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    var editorStyle = isLight
      ? 'html{overflow-y:auto!important;height:auto;scrollbar-width:thin} body::-webkit-scrollbar{width:8px} body::-webkit-scrollbar-thumb{background:#cfc7ba;border-radius:4px} body{overflow-y:auto!important;min-height:100%;padding-bottom:110px!important;-webkit-overflow-scrolling:touch;touch-action:pan-y;background:#ffffff;color:#20252b;font-family:Georgia,"Noto Serif SC",serif;font-size:16px;line-height:1.9;padding:0 4px 70px;max-width:760px;margin:0 auto} pre{white-space:nowrap;word-break:break-word;background:#f6f8fa;border:1px solid #e4ded3;border-radius:10px;padding:12px 14px;overflow:auto} body.code-wrap pre,body.code-wrap pre code{white-space:pre-wrap;word-break:break-word} code{font-family:ui-monospace,monospace} table{border-collapse:collapse;width:100%} th,td{border:1px solid #e4ded3;padding:6px 9px} th{background:#faf8f4} blockquote{border-left:3px solid #12876e;margin:1em 0;padding:.4em 1em;background:#faf8f4;color:#66707c} a{color:#12876e} .callout{border:1px solid #e4ded3;border-left:4px solid #12876e;border-radius:10px;padding:10px 14px;margin:1em 0;background:#faf8f4} .callout.warn{border-left-color:#b7791f} .subtitle{font-size:1.1em;color:#66707c;font-weight:500} img{max-width:100%;max-height:70vh;object-fit:contain;border-radius:10px;display:block;margin:1em auto}'
      : 'html{overflow-y:auto!important;height:auto;scrollbar-width:thin} body::-webkit-scrollbar{width:8px} body::-webkit-scrollbar-thumb{background:#3a4656;border-radius:4px} body{overflow-y:auto!important;min-height:100%;padding-bottom:110px!important;-webkit-overflow-scrolling:touch;touch-action:pan-y;background:#11161d;color:#e7edf4;font-family:Georgia,"Noto Serif SC",serif;font-size:16px;line-height:1.9;padding:0 4px 70px;max-width:760px;margin:0 auto} pre{white-space:nowrap;word-break:break-word;background:#161c25;border:1px solid #232b36;border-radius:10px;padding:12px 14px;overflow:auto} body.code-wrap pre,body.code-wrap pre code{white-space:pre-wrap;word-break:break-word} code{font-family:ui-monospace,monospace} table{border-collapse:collapse;width:100%} th,td{border:1px solid #232b36;padding:6px 9px} th{background:#1b2230} blockquote{border-left:3px solid #4fd1b0;margin:1em 0;padding:.4em 1em;background:#161c25;color:#93a0b0} a{color:#4fd1b0} .callout{border:1px solid #232b36;border-left:4px solid #4fd1b0;border-radius:10px;padding:10px 14px;margin:1em 0;background:#161c25} .callout.warn{border-left-color:#e8b45a} .subtitle{font-size:1.1em;color:#93a0b0;font-weight:500} img{max-width:100%;max-height:70vh;object-fit:contain;border-radius:10px;display:block;margin:1em auto}';

    editorStyle += ' .tm-code-gutter{pointer-events:auto!important;touch-action:manipulation} .tm-code-gutter .tm-code-ln{pointer-events:auto!important;cursor:pointer;padding:0 7px;margin-right:-7px;border-radius:4px} .tm-code-gutter .tm-code-ln:active{background:color-mix(in srgb,var(--tm-code-accent) 20%,transparent)} @media(max-width:640px){.tm-code-body{font-size:max(16px,var(--tm-code-size))!important}.tm-code-gutter{font-size:max(16px,var(--tm-code-size))!important}.tm-code-gutter .tm-code-ln{padding:0 10px;margin-right:-10px}.tm-code-tools select,.tm-code-tools button{min-height:36px!important;height:36px!important;font-size:12px!important}.tm-code-gutter .tm-code-ln.is-current{font-weight:750}.tm-code-head{flex-direction:row!important;align-items:center!important;gap:6px!important;padding:8px 9px!important}.tm-code-meta{display:flex!important;flex:1 1 auto!important;min-width:0;overflow-x:auto;gap:10px!important;scrollbar-width:none}.tm-code-meta::-webkit-scrollbar{display:none}.tm-code-meta-line{flex:0 0 auto;white-space:nowrap;font-size:10px!important}.tm-code-meta-value{max-width:110px}.tm-code-tools{flex-wrap:nowrap!important;justify-content:flex-start!important;max-width:54%;overflow-x:auto;scrollbar-width:none}.tm-code-tools::-webkit-scrollbar{display:none}.tm-code-tools select,.tm-code-tools button{flex:0 0 auto}}';
    try {
    tinymce.init({
      selector: '#rich-input',
      license_key: 'gpl',
      base_url: '/assets/studio/vendor/tinymce',
      suffix: '.min',
      skin: document.documentElement.getAttribute('data-theme') === 'light' ? 'oxide' : 'oxide-dark',
      content_css: [document.documentElement.getAttribute('data-theme') === 'light' ? 'default' : 'dark', '/assets/css/tech-media.css'],
      formats: {
        wavy: { inline: 'span', styles: { 'text-decoration': 'underline wavy #d69e2e', 'text-underline-offset': '3px' } },
        h7: { block: 'p', classes: 'tm-h7' },
        customheading: { block: 'p', classes: 'tm-custom-heading' }
      },
      extended_valid_elements: 'figure[class|style|data-*],figcaption[class],div[class|style|data-*|contenteditable],pre[class|style|data-*|contenteditable],code[class|style],span[class|style|title],video[class|style|src|poster|controls|autoplay|muted|loop|playsinline],audio[class|style|src|controls|autoplay|muted|loop],svg[class|viewBox|viewbox|role|aria-label|width|height|xmlns],g[class],line[x1|y1|x2|y2],polyline[points|fill|stroke|stroke-width|stroke-linecap|stroke-linejoin],polygon[points|fill|fill-opacity],circle[cx|cy|r|fill],text[x|y|text-anchor|class|fill|font-size],title',
      height: editorHostHeight(),
      min_height: 300,
      initialValue: markdownToHtml(md),
      menubar: false,
      branding: false,
      promotion: false,
      statusbar: false,
      elementpath: false,
      resize: false,
      toolbar_mode: window.innerWidth <= 1280 ? 'sliding' : 'wrap',
      plugins: 'autolink lists table code image link autoresize wordcount fullscreen advlist',
      toolbar: 'undo redo | blocks | bold italic strikethrough | forecolor backcolor | fontsize | bullist numlist | table image link | alignleft aligncenter alignright | removeformat | fullscreen',
      block_formats: '正文=p; 标题 2=h2; 标题 3=h3; 标题 4=h4',
      font_size_formats: '12px 14px 16px 18px 20px 24px 28px 32px',
      automatic_uploads: true,
      paste_data_images: true,
      content_style: editorStyle + ' h1{font-size:2.55em;line-height:1.22;margin:.8em 0 .55em;letter-spacing:-.03em} h2{font-size:2.05em;line-height:1.28;margin:1.35em 0 .55em} h3{font-size:1.67em;line-height:1.32;margin:1.25em 0 .5em} h4{font-size:1.38em;line-height:1.38;margin:1.15em 0 .45em} h5{font-size:1.16em;line-height:1.45;margin:1.05em 0 .4em} h6{font-size:1.02em;line-height:1.5;margin:1em 0 .35em} .tm-h7{font-size:.9em;line-height:1.5;margin:1em 0 .35em;opacity:.86} .tm-custom-heading{line-height:1.5;margin:1em 0 .35em;font-weight:750} .callout .callout-icon{float:left;margin:0 10px 4px 0;font-size:1.3em;line-height:1.15} .callout .callout-title{display:block;margin:0 0 4px;font-weight:700} .callout .callout-content{margin:0} .callout::after{content:"";display:block;clear:both} .tm-scene3d{display:block!important;position:relative;min-height:190px;margin:1em 0;border:1px dashed rgba(56,189,248,.45);border-radius:12px;overflow:hidden;background:#08111f;cursor:pointer} .tm-scene3d:hover{border-color:#38bdf8} .tm-scene3d img{display:block;width:100%;height:auto;min-height:190px;max-height:420px;object-fit:cover;margin:0;border-radius:0} .tm-scene3d::before{content:"3D 场景 / 点击编辑数字孪生";position:absolute;left:8px;top:8px;z-index:2;padding:2px 7px;border-radius:6px;background:rgba(5,9,20,.72);color:#dbeafe;font-size:11px;pointer-events:none}',
      images_upload_handler: function (blobInfo) {
        return uploadBlob(blobInfo.blob(), blobInfo.filename()).then(function (url) { return url; });
      },
      init_instance_callback: function (ed) {
        state.tinymce = ed;
        state.tinymceLoading = false;
        clearTimeout(window.__editorFallbackTimer);
        $('#editor-loading').hidden = true;
        if (window.innerWidth <= 960) { try { var hdr = ed.getContainer().querySelector('.tox-editor-header'); if (hdr) hdr.style.display = 'none'; } catch (e) {} }
        try { ed.setContent(markdownToHtml(md)); } catch (e) {}
        state.initializing = false;
        applyTypo(state.current ? state.current.fm : {});
        bindCodeFrameEvents(ed);
        decorateCodeFrames();
        setDirty(!!keepDirty && !!state.dirty);
        updateWordCount();
        renderOutline();
        syncEditorQuickbar();
        setTimeout(function () { try { ed.theme.resizeTo(null, editorHostHeight()); } catch (e) {} }, 80);
        try {
          ed.getBody().style.overflowY = 'auto';
          ed.getDoc().documentElement.style.overflowY = 'auto';
          ed.getWin().addEventListener('scroll', function () { $('#btn-back-top').classList.toggle('show', ed.getWin().scrollY > 160); });
        } catch (e) {}
      },
      setup: function (ed) {
        // 在代码框内按回车必须插入换行而不是拆分/退出代码框。
        ed.on('BeforeExecCommand', function (e) {
          if (e.command !== 'InsertNewline' && e.command !== 'InsertParagraph') return;
          var body = ed.dom.getParent(ed.selection.getNode(), 'pre.tm-code-body');
          if (!body) return;
          e.preventDefault();
          try {
            var doc = ed.getDoc(), s = doc.getSelection(), r = s && s.rangeCount ? s.getRangeAt(0) : ed.selection.getRng();
            var nativeBefore = codeNativeSelection(body);
            var beforePos = nativeBefore ? nativeBefore.start : (codeTextOffset(body) || 0);
            var afterPos = beforePos + 1;
            var node = doc.createTextNode('\n');
            r.deleteContents(); r.insertNode(node);
            r.setStartAfter(node); r.collapse(true);
            s.removeAllRanges(); s.addRange(r);
            ed.selection.setRng(r);
            var frame = ed.dom.getParent(body, '.tm-code-frame');
            if (frame) {
              frame.__caretTarget = null;
              frame.__lastCaret = afterPos;
              // TinyMCE 会在回车后合并文本节点并把光标放到换行之前；在归一化后多次重新定位到换行之后。
              var pinEnterCaret = function () {
                if (!frame.isConnected) return;
                try {
                  var rr = codeRangeFromOffsets(body, afterPos, afterPos);
                  if (!rr) return;
                  ed.selection.setRng(rr);
                  setCodeNativeCaret(body, afterPos, afterPos);
                } catch (e) {}
              };
              setTimeout(pinEnterCaret, 0); setTimeout(pinEnterCaret, 80); setTimeout(pinEnterCaret, 180);
              markCodeModified(frame); setDirty(true); scheduleCodeGutter(frame); requestAnimationFrame(function () { try { updateCodeCaretLine(frame); } catch (e) {} });
            }
          } catch (err) {}
        });
        ed.on('input change undo redo', onEditorChange);
        ed.on('NodeChange', function () { syncEditorQuickbar(); });
        ed.on('keydown', function (e) {
          var mod = e.metaKey || e.ctrlKey;
          if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); e.stopPropagation(); openLinkDialog(); }
          else if (mod && e.shiftKey && e.key.toLowerCase() === 'p') { e.preventDefault(); openPreview(); }
          else if (mod && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); e.stopPropagation(); openFindBar(); }
        });
        ed.on('click', function (e) {
          var t = e.target;
          var callout = ed.dom.getParent(t, '.callout');
          if (callout && !ed.dom.getParent(t, 'a')) { openCalloutPanel(callout); return; }
          var scene3dEl = ed.dom.getParent(t, '.tm-scene3d');
          if (scene3dEl) { e.preventDefault && e.preventDefault(); openScene3d(scene3dEl); return; }
          var img = ed.dom.getParent(t, 'figure.tm-ed-img');
          if (img) { openImagePanel(img); return; }
          var media = ed.dom.getParent(t, 'figure.tm-ed-media');
          if (media) { openMediaPanel(media); return; }
          var chart = ed.dom.getParent(t, 'figure.tm-ed-chart');
          if (chart) { openChartBuilder(chart); return; }
          if (t && t.nodeName === 'IMG') { state.replaceImg = t; openMediaPicker('replace'); }
        });
      }
    }).catch(function (e) {
      state.tinymceLoading = false;
      clearTimeout(window.__editorFallbackTimer);
      $('#editor-loading').hidden = true;
      console.warn('TinyMCE init failed', e);
      toast('富文本加载失败，已切换为 Markdown 模式', 'fail');
      state.mode = 'markdown';
      $('#rich-wrap').hidden = true;
      $('#md-editor').hidden = false;
      $('#md-input').value = md || '';
      renderMdPreview();
    });
    } catch (e) { fallbackToMarkdown(md); }
  }
  function applyEditorMode(mode) {
    var wasDirty = state.dirty;
    state.autoMarkdown = false;
    state.mode = mode === 'markdown' ? 'markdown' : 'wysiwyg';
    safeStore(LS.mode, state.mode);
    $$('#mode-switch button').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-mode') === state.mode); });
    if (state.mode === 'markdown') {
      state.mdShowHtml = false;
      var rawMd = state.tinymce ? htmlToMarkdown(state.tinymce.getContent()) : $('#md-input').value;
      var foldedMd = foldMediaBlocks(rawMd);
      $('#md-input').value = foldedMd;
      $('#rich-wrap').hidden = true;
      $('#md-editor').hidden = false;
      mdResetHistory($('#md-input').value || '');
      var mdBox = $('#md-editor'); if (mdBox) mdBox.classList.toggle('preview-off', !state.mdPreview);
      renderMediaStrip();
      renderMdPreview();
      updateWordCount();
      renderOutline();
      setTimeout(function () { mdFocus(); mdRememberSelection(); }, 30);
    } else {
      initRich(expandMediaTokens($('#md-input').value), wasDirty);
    }
    syncEditorQuickbar();
    setDirty(wasDirty);
  }
  function onEditorChange() {
    if (state.initializing) return;
    setDirty(true);
    updateWordCount();
    syncEditorQuickbar();
    refreshCodeMeta();
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(function () { autosave(serializeEditor()); }, 1800);
    scheduleOutline();
  }
  var autosaveTimer = null;
  var outlineTimer = null;

  // ---------- Markdown-first editing helpers ----------
  var mdHist = { stack: [], index: -1, timer: null, applying: false };
  function mdEl() { return $('#md-input'); }

  // 把 Markdown 中的 data-tm 媒体 HTML 折叠成短标记，保存时再原样展开。
  function findHtmlBlockEnd(src, start) {
    var m = /^<(figure|div|pre)\b/i.exec(src.slice(start));
    if (!m) return -1;
    var tag = m[1].toLowerCase();
    var re = new RegExp('</?' + tag + '\\b[^>]*>', 'gi');
    re.lastIndex = start;
    var depth = 0, t;
    while ((t = re.exec(src))) {
      if (/^<\//.test(t[0])) depth -= 1; else if (!/\/>\s*$/.test(t[0])) depth += 1;
      if (depth === 0) return t.index + t[0].length;
      if (t.index >= src.length) break;
    }
    return -1;
  }
  function mediaTypeLabel(type) {
    return ({ image: '图片', chart: '动态图表', audio: '音频', video: '视频', timeline: '时间线', note: '提示块', code: '代码框' })[String(type || '').toLowerCase()] || '内容块';
  }
  function foldMediaBlocks(md) {
    var text = String(md || '');
    state.mdTokens = [];
    if (state.mdShowHtml) return text;
    var re = /<(figure|div|pre)\b[^>]*(?:\bdata-tm\s*=\s*["']([^"']+)["']|class\s*=\s*["']([^"']*(?:tm-|tech-)[^"']*)["'])[^>]*>/gi;
    var out = [], cursor = 0, m;
    while ((m = re.exec(text))) {
      var start = m.index;
      if (start < cursor) continue;
      var end = findHtmlBlockEnd(text, start);
      if (end < 0) continue;
      var before = text.slice(cursor, start);
      if (before && !/\n\s*$/.test(before)) before += '\n';
      out.push(before);
      var id = state.mdTokens.length + 1;
      var tagOpen = text.slice(start, text.indexOf('>', start) + 1);
      var tmMatch = tagOpen.match(/data-tm\s*=\s*["']([^"']+)["']/i);
      var type = tmMatch ? tmMatch[1] : '';
      if (!type) {
        if (/tm-timeline/i.test(tagOpen)) type = 'timeline';
        else if (/tech-note/i.test(tagOpen)) type = 'note';
        else if (/tm-code/i.test(tagOpen)) type = 'code';
      }
      var label = mediaTypeLabel(type);
      state.mdTokens.push({ id: id, type: type, label: label, html: text.slice(start, end) });
      out.push('\n⟦块 ' + id + ' · ' + label + '⟧\n\n');
      cursor = end;
      re.lastIndex = end;
    }
    out.push(text.slice(cursor));
    return out.join('');
  }
  function expandMediaTokens(md) {
    var text = String(md == null ? '' : md);
    if (!state.mdTokens || !state.mdTokens.length) return text;
    var map = {};
    state.mdTokens.forEach(function (t) { map[t.id] = t; });
    return text.replace(/⟦块\s*(\d+)\s*·\s*[^⟧]+⟧/g, function (all, id) {
      var t = map[id];
      return t ? '\n\n' + t.html + '\n\n' : all;
    });
  }
  function renderMediaStrip() {
    var el = $('#ed-media-strip'); if (!el) return;
    if (state.mode !== 'markdown' || state.mdShowHtml || !state.mdTokens.length) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = '<span>源码中的媒体/内容块</span>' + state.mdTokens.map(function (t) {
      var icon = t.type === 'image' ? '🖼' : t.type === 'chart' ? '📊' : t.type === 'audio' ? '♪' : t.type === 'video' ? '▶' : t.type === 'timeline' ? '⏱' : '◆';
      return '<button class="md-media-chip" type="button" data-media-token="' + t.id + '" title="点击定位源码标记；保存时会展开为完整 HTML">' + icon + ' 媒体 ' + t.id + ' · ' + t.label + '</button>';
    }).join('');
  }
  function scrollMdToToken(id) {
    var ta = mdEl(); if (!ta) return;
    var token = '⟦块 ' + id + ' · ';
    var idx = ta.value.indexOf(token);
    if (idx < 0) return;
    mdSetSelection(idx, idx + token.length + 8);
    var line = ta.value.slice(0, idx).split('\n').length;
    var lh = parseFloat(getComputedStyle(ta).lineHeight) || 22;
    ta.scrollTop = Math.max(0, (line - 4) * lh);
  }
  function toggleMediaHtml() {
    if (state.mode !== 'markdown') { toast('媒体 HTML 折叠只在 Markdown 模式下使用', 'fail'); return; }
    var ta = mdEl(); if (!ta) return;
    if (state.mdShowHtml) {
      state.mdShowHtml = false;
      ta.value = foldMediaBlocks(ta.value);
      renderMediaStrip();
    } else {
      ta.value = expandMediaTokens(ta.value);
      state.mdShowHtml = true;
      renderMediaStrip();
    }
    mdResetHistory(ta.value);
    updateWordCount(); renderMdPreview(); renderMediaStrip(); syncEditorQuickbar();
  }

  function openFindBar() {
    var bar = $('#md-findbar'); if (!bar) return;
    bar.hidden = false;
    var selected = '';
    if (state.mode === 'markdown') {
      var ta = mdEl(); selected = ta ? ta.value.slice(ta.selectionStart, ta.selectionEnd) : '';
    } else if (state.tinymce) {
      try { selected = state.tinymce.selection.getContent({format:'text'}) || ''; } catch (e) {}
    }
    if (selected && selected.indexOf('\n') < 0 && selected.length < 40) $('#md-find-input').value = selected;
    setTimeout(function () { $('#md-find-input').focus(); $('#md-find-input').select(); }, 30);
    syncEditorQuickbar();
  }
  function closeFindBar() {
    var bar = $('#md-findbar'); if (bar) bar.hidden = true;
    if (state.mode === 'markdown') mdFocus(); else if (state.tinymce) state.tinymce.focus();
    syncEditorQuickbar();
  }
  function richTextMap() {
    if (!state.tinymce) return null;
    var doc = state.tinymce.getDoc();
    var walker = doc.createTreeWalker(state.tinymce.getBody(), NodeFilter.SHOW_TEXT, null);
    var nodes = [], map = [], full = '', n;
    while ((n = walker.nextNode())) {
      if (!n.nodeValue) continue;
      var start = full.length;
      nodes.push({ node: n, start: start });
      full += n.nodeValue;
      map.push({ node: n, start: start, end: start + n.nodeValue.length });
    }
    return { nodes: nodes, map: map, text: full };
  }
  function richSelectAt(m) {
    if (!state.tinymce || !m) return;
    try {
      var doc = state.tinymce.getDoc(), range = doc.createRange();
      range.setStart(m.node, m.start); range.setEnd(m.node, m.end);
      state.tinymce.selection.setRng(range); state.tinymce.focus();
    } catch (e) {}
  }
  function richFindNext(dir) {
    var needle = $('#md-find-input').value;
    if (!needle) { $('#md-find-input').focus(); return; }
    var data = richTextMap(); if (!data) return;
    var n = needle.toLowerCase(), hay = data.text.toLowerCase();
    var offset = 0;
    try {
      var rng = state.tinymce.selection.getRng();
      if (!rng.collapsed) offset = data.map.reduce(function (acc, m) { return m.node === rng.endContainer ? m.start + rng.endOffset : acc; }, 0) || (rng.collapsed ? 0 : 0);
      else {
        var c = state.tinymce.selection.getNode();
        for (var i=0;i<data.map.length;i++) { if (data.map[i].node === c || data.map[i].node.parentNode === c) { offset = data.map[i].start + (state.tinymce.selection.getRng().startOffset || 0); break; } }
      }
    } catch (e) {}
    var idx = dir < 0 ? hay.lastIndexOf(n, Math.max(0, offset - 1)) : hay.indexOf(n, offset);
    if (idx < 0) idx = dir < 0 ? hay.lastIndexOf(n) : hay.indexOf(n);
    if (idx < 0) { toast('没有找到：' + needle, 'fail'); return; }
    for (var j=0;j<data.map.length;j++) {
      var m = data.map[j];
      if (idx >= m.start && idx + needle.length <= m.end) { richSelectAt({ node: m.node, start: idx - m.start, end: idx - m.start + needle.length }); return; }
    }
  }
  function findNext(dir) {
    if (state.mode === 'wysiwyg' && state.tinymce) { richFindNext(dir); return; }
    var ta = mdEl(); if (!ta) return;
    var needle = $('#md-find-input').value;
    if (!needle) { $('#md-find-input').focus(); return; }
    var hay = ta.value.toLowerCase(), n = needle.toLowerCase();
    var from = dir < 0 ? Math.max(0, ta.selectionStart - 1) : ta.selectionEnd;
    var idx = dir < 0 ? hay.lastIndexOf(n, from) : hay.indexOf(n, from);
    if (idx < 0) idx = dir < 0 ? hay.lastIndexOf(n) : hay.indexOf(n);
    if (idx < 0) { toast('没有找到：' + needle, 'fail'); return; }
    mdSetSelection(idx, idx + needle.length);
    ta.focus();
  }
  function replaceOne() {
    var needle = $('#md-find-input').value, repl = $('#md-replace-input').value;
    if (!needle) { $('#md-find-input').focus(); return; }
    if (state.mode === 'wysiwyg' && state.tinymce) {
      var selText = '';
      try { selText = state.tinymce.selection.getContent({format:'text'}) || ''; } catch (e) {}
      if (selText.toLowerCase() !== needle.toLowerCase()) { richFindNext(1); return; }
      try { state.tinymce.selection.setContent(repl); setDirty(true); } catch (e) {}
      richFindNext(1); return;
    }
    var ta = mdEl(); if (!ta) return;
    if (ta.value.slice(ta.selectionStart, ta.selectionEnd).toLowerCase() !== needle.toLowerCase()) { findNext(1); return; }
    var start = ta.selectionStart;
    mdReplaceRange(start, ta.selectionEnd, repl, start + repl.length, start + repl.length);
    findNext(1);
  }
  function replaceAll() {
    var needle = $('#md-find-input').value, repl = $('#md-replace-input').value;
    if (!needle) { $('#md-find-input').focus(); return; }
    var escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var rx = new RegExp(escaped, 'gi');
    if (state.mode === 'wysiwyg' && state.tinymce) {
      var data = richTextMap(); if (!data) return;
      var count = 0;
      data.map.forEach(function (m) {
        var v = m.node.nodeValue; if (!v) return;
        var c = (v.match(rx) || []).length;
        if (!c) return;
        m.node.nodeValue = v.replace(rx, function () { return repl; });
        count += c;
      });
      setDirty(true); updateWordCount(); refreshCodeMeta(); scheduleOutline();
      toast(count ? '已替换 ' + count + ' 处' : '没有找到：' + needle, count ? 'ok' : 'fail'); return;
    }
    var ta = mdEl(); if (!ta) return;
    var count2 = (ta.value.match(rx) || []).length;
    if (!count2) { toast('没有找到：' + needle, 'fail'); return; }
    var next = ta.value.replace(rx, function () { return repl; });
    mdReplaceRange(0, ta.value.length, next, 0, 0);
    toast('已替换 ' + count2 + ' 处');
  }
  function autosizeTitle() {
    var el = $('#ed-title'); if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 96) + 'px';
  }

  function mdFocus() { var ta = mdEl(); if (ta) { try { ta.focus({ preventScroll: true }); } catch (e) { ta.focus(); } } return ta; }
  function mdRememberSelection() {
    var ta = mdEl(); if (!ta) return null;
    state.mdSel = { start: ta.selectionStart, end: ta.selectionEnd };
    return state.mdSel;
  }
  function mdRange() {
    var ta = mdEl(); if (!ta) return null;
    var start = ta.selectionStart, end = ta.selectionEnd;
    if (document.activeElement !== ta && state.mdSel) { start = state.mdSel.start; end = state.mdSel.end; }
    start = Math.max(0, Math.min(start, ta.value.length));
    end = Math.max(start, Math.min(end, ta.value.length));
    return { ta: ta, start: start, end: end, text: ta.value.slice(start, end) };
  }
  function mdSetSelection(start, end) {
    var ta = mdEl(); if (!ta) return;
    state.mdSel = { start: start, end: end };
    try { ta.focus({ preventScroll: true }); ta.setSelectionRange(start, end); } catch (e) {}
  }
  function mdResetHistory(value) {
    mdHist.stack = [String(value == null ? '' : value)];
    mdHist.index = 0;
    clearTimeout(mdHist.timer); mdHist.timer = null;
  }
  function mdPushHistoryNow() {
    if (mdHist.applying) return;
    var ta = mdEl(); if (!ta) return;
    var val = ta.value;
    if (mdHist.stack[mdHist.index] === val) return;
    mdHist.stack = mdHist.stack.slice(0, mdHist.index + 1);
    mdHist.stack.push(val);
    if (mdHist.stack.length > 120) mdHist.stack.shift();
    mdHist.index = mdHist.stack.length - 1;
  }
  function mdAfterChange() {
    setDirty(true); updateWordCount(); renderMdPreview(); scheduleOutline(); syncEditorQuickbar();
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(function () { autosave(serializeEditor()); }, 1800);
  }

  function mdContinueLine() {
    var ta = mdEl(); if (!ta || ta.selectionStart !== ta.selectionEnd) return false;
    var pos = ta.selectionStart, value = ta.value;
    var lineStart = value.lastIndexOf('\n', pos - 1) + 1;
    var line = value.slice(lineStart, pos);
    if (/^\s*(```|~~~)/.test(line)) return false;
    var task = line.match(/^(\s*)([-*+])\s+\[[ xX]\]\s*(.*)$/);
    if (task) {
      if (!task[3].trim()) { mdReplaceRange(lineStart, pos, '', lineStart, lineStart); return true; }
      mdReplaceRange(pos, pos, '\n' + task[1] + task[2] + ' [ ] ', pos + task[1].length + task[2].length + 7, pos + task[1].length + task[2].length + 7);
      return true;
    }
    var item = line.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
    if (item) {
      if (!item[3].trim()) { mdReplaceRange(lineStart, pos, '', lineStart, lineStart); return true; }
      var mark = item[2];
      if (/^\d+\.$/.test(mark)) mark = (parseInt(mark, 10) + 1) + '.';
      var ins = '\n' + item[1] + mark + ' ';
      mdReplaceRange(pos, pos, ins, pos + ins.length, pos + ins.length);
      return true;
    }
    var quote = line.match(/^(\s*)>\s?(.*)$/);
    if (quote) {
      if (!quote[2].trim()) { mdReplaceRange(lineStart, pos, '', lineStart, lineStart); return true; }
      var qins = '\n' + quote[1] + '> ';
      mdReplaceRange(pos, pos, qins, pos + qins.length, pos + qins.length);
      return true;
    }
    return false;
  }
  function mdUnindent() {
    var ta = mdEl(); if (!ta) return;
    var start = ta.selectionStart, end = ta.selectionEnd;
    var value = ta.value;
    var lineStart = value.lastIndexOf('\n', start - 1) + 1;
    var lineEnd = value.indexOf('\n', end);
    if (lineEnd < 0) lineEnd = value.length;
    var chunk = value.slice(lineStart, lineEnd).split('\n').map(function (l) {
      return /^\s{1,2}/.test(l) ? l.replace(/^\s{1,2}/, '') : l.replace(/^\t/, '');
    }).join('\n');
    mdReplaceRange(lineStart, lineEnd, chunk, lineStart, lineStart + chunk.length);
  }
  function mdOnInput() {
    if (state.initializing) return;
    mdAfterChange();
    clearTimeout(mdHist.timer);
    mdHist.timer = setTimeout(mdPushHistoryNow, 450);
  }
  function mdApplyHistoryValue(value) {
    var ta = mdEl(); if (!ta) return;
    mdHist.applying = true;
    ta.value = value;
    mdHist.applying = false;
    mdAfterChange();
  }
  function mdUndo() {
    mdPushHistoryNow();
    if (mdHist.index <= 0) { toast('没有可撤销的操作', 'fail'); return; }
    mdHist.index -= 1;
    mdApplyHistoryValue(mdHist.stack[mdHist.index]);
    mdSetSelection(Math.min(state.mdSel ? state.mdSel.start : 0, mdHist.stack[mdHist.index].length), Math.min(state.mdSel ? state.mdSel.end : 0, mdHist.stack[mdHist.index].length));
  }
  function mdRedo() {
    if (!mdHist || mdHist.index >= mdHist.stack.length - 1) { toast('没有可重做的操作', 'fail'); return; }
    mdHist.index += 1;
    mdApplyHistoryValue(mdHist.stack[mdHist.index]);
  }
  function mdReplaceRange(start, end, text, selectStart, selectEnd) {
    var ta = mdEl(); if (!ta) return;
    var before = ta.value.slice(0, start), after = ta.value.slice(end);
    ta.value = before + text + after;
    state.mdSel = { start: selectStart == null ? start + text.length : selectStart, end: selectEnd == null ? start + text.length : selectEnd };
    mdAfterChange();
    mdPushHistoryNow();
    mdSetSelection(state.mdSel.start, state.mdSel.end);
  }
  function mdWrap(before, after, placeholder) {
    var r = mdRange(); if (!r) return;
    var selected = r.text || placeholder || '文字';
    var replacement = before + selected + after;
    var innerStart = r.start + before.length;
    mdReplaceRange(r.start, r.end, replacement, innerStart, innerStart + selected.length);
  }
  function mdPrefixLines(prefix) {
    var r = mdRange(); if (!r) return;
    var ta = r.ta, value = ta.value;
    var lineStart = value.lastIndexOf('\n', r.start - 1) + 1;
    var lineEnd = value.indexOf('\n', r.end);
    if (lineEnd < 0) lineEnd = value.length;
    var chunk = value.slice(lineStart, lineEnd);
    var lines = chunk.split('\n').map(function (line) {
      if (String(line).indexOf(prefix) === 0) return line;
      return prefix + line;
    });
    var replacement = lines.join('\n');
    mdReplaceRange(lineStart, lineEnd, replacement, lineStart, lineStart + replacement.length);
  }
  function mdHeading(level) {
    var r = mdRange(); if (!r) return;
    var ta = r.ta, value = ta.value;
    var lineStart = value.lastIndexOf('\n', r.start - 1) + 1;
    var lineEnd = value.indexOf('\n', r.end);
    if (lineEnd < 0) lineEnd = value.length;
    var chunk = value.slice(lineStart, lineEnd).split('\n').map(function (line) {
      line = String(line).replace(/^\s*#{1,6}\s+/, '');
      return level ? (new Array(level + 1).join('#') + ' ' + line) : line;
    }).join('\n');
    mdReplaceRange(lineStart, lineEnd, chunk, lineStart, lineStart + chunk.length);
  }
  function mdParagraph() {
    var r = mdRange(); if (!r) return;
    var ta = r.ta, value = ta.value;
    var lineStart = value.lastIndexOf('\n', r.start - 1) + 1;
    var lineEnd = value.indexOf('\n', r.end);
    if (lineEnd < 0) lineEnd = value.length;
    var chunk = value.slice(lineStart, lineEnd).split('\n').map(function (line) { return String(line).replace(/^\s*#{1,6}\s+/, '').replace(/^\s*>\s?/, ''); }).join('\n');
    mdReplaceRange(lineStart, lineEnd, chunk, lineStart, lineStart + chunk.length);
  }
  function mdCodeBlock() {
    var r = mdRange(); if (!r) return;
    var selected = r.text || '代码';
    var replacement = '\n```\n' + selected + '\n```\n';
    mdReplaceRange(r.start, r.end, replacement, r.start + 4, r.start + 4 + selected.length);
  }
  function mdInsert(text) {
    var r = mdRange(); if (!r) return;
    mdReplaceRange(r.start, r.end, text, r.start + text.length, r.start + text.length);
  }
  function mdClearFormat() {
    var r = mdRange(); if (!r || !r.text) { toast('先选中要清除格式的文字', 'fail'); return; }
    var clean = r.text.replace(/\*\*|__|\*|_|~~|`/g, '').replace(/^\s*#{1,6}\s+/gm, '').replace(/^\s*>\s?/gm, '').replace(/^\s*[-*+]\s+/gm, '').replace(/^\s*\d+\.\s+/gm, '');
    mdReplaceRange(r.start, r.end, clean, r.start, r.start + clean.length);
  }
  function mdBlockAction(value) {
    if (value === 'p') { mdParagraph(); return; }
    if (value === 'pre') { mdCodeBlock(); return; }
    if (value === 'blockquote') { mdPrefixLines('> '); return; }
    var m = String(value).match(/^h([1-6])$/);
    if (m) mdHeading(Number(m[1]));
  }
  function mdRememberAndFocus() {
    mdRememberSelection();
    return mdEl();
  }
  function toggleMdPreview() {
    state.mdPreview = !state.mdPreview;
    var box = $('#md-editor'); if (box) box.classList.toggle('preview-off', !state.mdPreview);
    var btn = $('[data-eq="preview"]'); if (btn) { btn.classList.toggle('active', state.mdPreview); btn.textContent = state.mdPreview ? '隐藏预览' : '预览'; }
    renderMdPreview();
  }
  function rememberRichSelection() {
    if (state.tinymce) {
      try { state.richSel = state.tinymce.selection.getBookmark(2, true); } catch (e) { state.richSel = null; }
    }
  }
  function restoreRichSelection() {
    if (!state.tinymce) return;
    try { state.tinymce.focus(); if (state.richSel) state.tinymce.selection.moveToBookmark(state.richSel); } catch (e) {}
  }

  function richSmartInline(name, cmd) {
    var ed = state.tinymce; if (!ed) return;
    restoreRichSelection(); ed.focus();
    var sel = ed.selection;
    if (sel.isCollapsed()) {
      var node = sel.getNode();
      var special = ed.dom.getParent(node, 'td,th,pre');
      var block = special || ed.dom.getParent(node, 'p,li,h1,h2,h3,h4,h5,h6,blockquote,.tm-h7,.tm-custom-heading');
      if (block && String(block.textContent || '').trim()) {
        try { if (block.nodeName === 'PRE') sel.select(block.querySelector('code') || block, true); else sel.select(block, true); } catch (e) {}
      }
    }
    try {
      if (name === 'wavy') ed.formatter.apply('wavy');
      else ed.execCommand(cmd);
    } catch (e) {}
    setDirty(true); updateWordCount();
  }
  function openCustomHeadingPanel() {
    if (!state.tinymce) return;
    restoreRichSelection();
    var sel = state.tinymce.selection;
    var block = state.tinymce.dom.getParent(sel.getNode(), 'p,h1,h2,h3,h4,h5,h6,.tm-h7,.tm-custom-heading');
    var current = block ? parseInt(String(block.style.fontSize || ''), 10) || 22 : 22;
    var html = '<div class="field-row"><label>字号</label><input type="range" id="custom-heading-size" min="14" max="52" value="' + current + '"><span class="hint" id="custom-heading-size-v">' + current + 'px</span></div>' +
      '<div class="field-row"><label>字重</label><select id="custom-heading-weight"><option value="600">半粗</option><option value="700" selected>粗体</option><option value="800">特粗</option></select></div>' +
      '<div class="field-row"><label>颜色</label><input type="color" id="custom-heading-color" value="#1f2937"></div>' +
      '<div class="panel-actions"><button class="btn primary" id="custom-heading-apply" type="button">应用自定义标题</button></div>';
    openEdSheet('自定义标题', html);
    $('#custom-heading-size').addEventListener('input', function () { $('#custom-heading-size-v').textContent = this.value + 'px'; });
    $('#custom-heading-apply').addEventListener('click', function () {
      var size = $('#custom-heading-size').value + 'px', weight = $('#custom-heading-weight').value, color = $('#custom-heading-color').value;
      restoreRichSelection();
      var ed = state.tinymce;
      if (!block || !block.textContent.trim()) {
        ed.insertContent('<p class="tm-custom-heading" style="font-size:' + size + ';font-weight:' + weight + ';color:' + color + '">自定义标题</p><p><br></p>');
      } else {
        try { ed.formatter.apply('customheading'); } catch (e) {}
        ed.dom.setStyle(block, 'font-size', size); ed.dom.setStyle(block, 'font-weight', weight); ed.dom.setStyle(block, 'color', color);
        ed.dom.addClass(block, 'tm-custom-heading');
      }
      setDirty(true); closeEdSheet();
    });
  }
  function richAction(name) {
    var ed = state.tinymce; if (!ed) return;
    restoreRichSelection();
    ed.focus();
    try {
      if (name === 'bold') richSmartInline('bold', 'Bold');
      else if (name === 'italic') richSmartInline('italic', 'Italic');
      else if (name === 'strike') richSmartInline('strike', 'StrikeThrough');
      else if (name === 'underline') richSmartInline('underline', 'Underline');
      else if (name === 'wavy') richSmartInline('wavy', '');
      else if (name === 'quote') ed.execCommand('FormatBlock', false, 'blockquote');
      else if (name === 'ul') ed.execCommand('InsertUnorderedList');
      else if (name === 'ol') ed.execCommand('InsertOrderedList');
      else if (name === 'task') ed.insertContent('<ul><li>☐ 待办事项</li></ul><p><br></p>');
      else if (name === 'inlinecode') {
        var html = ed.selection.getContent({ format: 'html' }) || '代码';
        ed.insertContent('<code>' + html + '</code>');
      }
      else if (name === 'clear') ed.execCommand('RemoveFormat');
      else if (name === 'hr') ed.execCommand('InsertHorizontalRule');
      else if (name === 'undo') ed.undoManager.undo();
      else if (name === 'redo') ed.undoManager.redo();
    } catch (e) { toast('操作失败：' + e.message, 'fail'); }
  }

  function mdWrapSmart(before, after) {
    var r = mdRange(); if (!r) return;
    if (!r.text) {
      var ta = r.ta, value = ta.value;
      var lineStart = value.lastIndexOf('\n', r.start - 1) + 1;
      var lineEnd = value.indexOf('\n', r.end); if (lineEnd < 0) lineEnd = value.length;
      var line = value.slice(lineStart, lineEnd);
      var lead = (line.match(/^\s*(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+\.\s+|- \[[ xX]\]\s+)?/) || [''])[0].length;
      var textStart = lineStart + lead, textEnd = lineEnd;
      while (textEnd > textStart && /\s/.test(value.charAt(textEnd - 1))) textEnd--;
      if (textEnd <= textStart) { mdWrap(before, after, ''); return; }
      mdSetSelection(textStart, textEnd);
    }
    mdWrap(before, after, '');
  }
  function mdAction(name) {
    if (name === 'undo') { mdUndo(); return; }
    if (name === 'redo') { mdRedo(); return; }
    if (name === 'bold') { mdWrapSmart('**', '**'); return; }
    if (name === 'italic') { mdWrapSmart('*', '*'); return; }
    if (name === 'strike') { mdWrapSmart('~~', '~~'); return; }
    if (name === 'underline') { mdWrapSmart('<u>', '</u>'); return; }
    if (name === 'wavy') { mdWrapSmart('<u style="text-decoration:underline wavy #d69e2e">', '</u>'); return; }
    if (name === 'inlinecode') { mdWrap('`', '`', '行内代码'); return; }
    if (name === 'quote') { mdPrefixLines('> '); return; }
    if (name === 'ul') { mdPrefixLines('- '); return; }
    if (name === 'ol') { mdPrefixLines('1. '); return; }
    if (name === 'task') { mdPrefixLines('- [ ] '); return; }
    if (name === 'hr') { mdInsert('\n---\n'); return; }
    if (name === 'clear') { mdClearFormat(); return; }
  }
  function openLinkDialog() {
    if (!state.current) return;
    if (state.mode !== 'markdown' && state.tinymce) {
      rememberRichSelection();
      var text = ''; try { text = state.tinymce.selection.getContent({ format: 'text' }); } catch (e) {}
      $('#link-text').value = text || '';
    } else {
      var r = mdRange();
      $('#link-text').value = r ? r.text : '';
      state.linkMdRange = r ? { start: r.start, end: r.end } : null;
    }
    state.linkRichSel = state.richSel || null;
    $('#link-url').value = '';
    $('#dlg-link').showModal();
    setTimeout(function () { $('#link-url').focus(); }, 80);
  }
  function insertLinkFromDialog() {
    var text = $('#link-text').value.trim();
    var url = $('#link-url').value.trim();
    if (!url) { toast('请填写链接地址', 'fail'); return; }
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url) && url.charAt(0) !== '/' && url.charAt(0) !== '#' && url.charAt(0) !== '.') url = 'https://' + url;
    // 只允许安全协议或站内相对地址，禁止 javascript:/data:/vbscript: 等危险链接写入文章。
    var schemeMatch = url.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
    if (schemeMatch && ['http', 'https', 'mailto', 'tel'].indexOf(schemeMatch[1].toLowerCase()) < 0) {
      toast('不支持该链接协议，请使用 http/https/mailto/tel 或站内链接', 'fail');
      return;
    }
    if (!text) text = url;
    if (state.mode !== 'markdown' && state.tinymce) {
      state.tinymce.focus();
      try { if (state.linkRichSel) state.tinymce.selection.moveToBookmark(state.linkRichSel); } catch (e) {}
      state.tinymce.insertContent('<a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(text) + '</a>');
      setDirty(true); updateWordCount(); renderOutline();
    } else {
      var start = state.linkMdRange ? state.linkMdRange.start : mdEl().selectionStart;
      var end = state.linkMdRange ? state.linkMdRange.end : mdEl().selectionEnd;
      var safeText = text.replace(/\r?\n/g, ' ').replace(/([\\\[\]])/g, '\\$1');
      var safeUrl = url.replace(/[()<>]/g, function (c) { return c === '(' ? '%28' : c === ')' ? '%29' : c === '<' ? '%3C' : '%3E'; }).replace(/\s/g, '%20');
      var md = '[' + safeText + '](' + safeUrl + ')';
      mdReplaceRange(start, end, md, start + md.length, start + md.length);
    }
    $('#dlg-link').close();
    toast('链接已插入');
  }
  function openTableTools() {
    if (!state.tinymce || state.mode === 'markdown') { toast('表格行列编辑仅在富文本模式可用', 'fail'); return; }
    var ed = state.tinymce;
    var node = ed.selection.getNode();
    var table = ed.dom.getParent(node, 'table');
    if (!table && state.richSel) {
      try { restoreRichSelection(); node = ed.selection.getNode(); table = ed.dom.getParent(node, 'table'); } catch (e) {}
    }
    if (!table) { toast('请先将光标放在表格内，再打开表格行列编辑', 'fail'); return; }
    var cell = ed.dom.getParent(node, 'td,th') || table.querySelector('td,th');
    var row = cell ? ed.dom.getParent(cell, 'tr') : (table.rows[0] || null);
    var colIdx = (row && cell) ? Array.prototype.indexOf.call(row.cells, cell) : 0;
    if (colIdx < 0) colIdx = 0;
    var doc = table.ownerDocument;
    function blankCell(tag) { var c = doc.createElement(tag || 'td'); c.innerHTML = '<br>'; return c; }
    function finish(msg) { try { ed.undoManager.add(); ed.nodeChanged(); ed.focus(); } catch (e) {} setDirty(true); updateWordCount(); closeEdSheet(); toast(msg); }
    function addRow(where) {
      var refRow = (row && row.parentNode === table || (row && table.contains(row))) ? row : table.rows[table.rows.length - 1];
      if (!refRow) return;
      var nr = doc.createElement('tr'); var count = refRow.cells.length || 1;
      for (var i = 0; i < count; i++) nr.appendChild(blankCell('td'));
      if (where === 'above') refRow.parentNode.insertBefore(nr, refRow); else refRow.parentNode.insertBefore(nr, refRow.nextSibling);
      finish('已插入行');
    }
    function addCol(where) {
      var rows = Array.prototype.slice.call(table.rows);
      if (!rows.length) return;
      rows.forEach(function (r) {
        var ref = r.cells[colIdx] || r.cells[r.cells.length - 1];
        var nc = blankCell(ref && ref.tagName === 'TH' ? 'th' : 'td');
        if (!ref) r.appendChild(nc);
        else if (where === 'left') r.insertBefore(nc, ref);
        else r.insertBefore(nc, ref.nextSibling);
      });
      finish('已插入列');
    }
    var html = '<p class="hint">当前表格：' + table.rows.length + ' 行 × ' + (table.rows[0] ? table.rows[0].cells.length : 0) + ' 列。操作以光标所在单元格为基准。</p>' +
      '<div class="swatches" style="gap:7px">' +
      '<button class="btn ghost" data-table-tool="row-above" type="button">上方插入行</button>' +
      '<button class="btn ghost" data-table-tool="row-below" type="button">下方插入行</button>' +
      '<button class="btn ghost" data-table-tool="col-left" type="button">左侧插入列</button>' +
      '<button class="btn ghost" data-table-tool="col-right" type="button">右侧插入列</button>' +
      '<button class="btn ghost" data-table-tool="row-del" type="button">删除当前行</button>' +
      '<button class="btn ghost" data-table-tool="col-del" type="button">删除当前列</button>' +
      '<button class="btn ghost danger" data-table-tool="table-del" type="button">删除整个表格</button>' +
      '</div><p class="hint">插入列会同步扩展所有行；删除最后一列/最后一行会被阻止。</p>';
    openEdSheet('表格行列编辑', html);
    $('#ed-sheet-body').addEventListener('click', function (e) {
      var b = e.target.closest('[data-table-tool]'); if (!b) return;
      var tool = b.getAttribute('data-table-tool');
      if (tool === 'row-above' || tool === 'row-below') { if (table.rows.length >= 500) { toast('表格行数过多', 'fail'); return; } addRow(tool === 'row-above' ? 'above' : 'below'); }
      else if (tool === 'col-left' || tool === 'col-right') { var cols = table.rows[0] ? table.rows[0].cells.length : 0; if (cols >= 100) { toast('表格列数过多', 'fail'); return; } addCol(tool === 'col-left' ? 'left' : 'right'); }
      else if (tool === 'row-del') {
        if (table.rows.length <= 1) { toast('至少保留一行', 'fail'); return; }
        var r = row && table.contains(row) ? row : table.rows[table.rows.length - 1]; if (r) r.remove(); finish('已删除行');
      } else if (tool === 'col-del') {
        var rows = Array.prototype.slice.call(table.rows); var totalCols = rows[0] ? rows[0].cells.length : 0;
        if (totalCols <= 1) { toast('至少保留一列', 'fail'); return; }
        rows.forEach(function (rr) { if (rr.cells[colIdx]) rr.cells[colIdx].remove(); }); finish('已删除列');
      } else if (tool === 'table-del') {
        table.remove(); finish('已删除表格');
      }
    });
  }
  function openInsertTable() {
    if (!state.current) return;
    mdRememberSelection();
    rememberRichSelection();
    if ($('#table-data')) $('#table-data').value = '';
    $('#dlg-table').showModal();
  }
  function openEditorFocus() {
    var on = $('#app').classList.toggle('editor-focus');
    var btn = $('[data-eq="full"]');
    if (btn) btn.classList.toggle('active', on);
    if (!on && state.tinymce) setTimeout(function () { try { state.tinymce.theme.resizeTo(null, editorHostHeight()); } catch (e) {} }, 60);
  }
  function syncEditorQuickbar() {
    var modeBtn = $('[data-eq="mode"]');
    if (modeBtn) modeBtn.textContent = state.mode === 'markdown' ? 'Markdown' : '富文本';
    var prevBtn = $('[data-eq="preview"]');
    if (prevBtn) { prevBtn.classList.toggle('active', !!state.mdPreview); prevBtn.textContent = state.mdPreview ? '隐藏预览' : '预览'; }
    var htmlBtn = $('[data-eq="mediahtml"]');
    if (htmlBtn) { htmlBtn.classList.toggle('active', !!state.mdShowHtml); htmlBtn.textContent = state.mdShowHtml ? '折叠HTML' : '媒体HTML'; }
    var findBtn = $('[data-eq="find"]');
    if (findBtn && $('#md-findbar')) findBtn.classList.toggle('active', !$('#md-findbar').hidden);
    renderMediaStrip();
    var sel = $('#eq-block');
    if (sel) {
      if (state.mode !== 'markdown' && state.tinymce) {
        try { var b = String(state.tinymce.queryCommandValue('FormatBlock') || 'p').toLowerCase(); if (b === 'p' || b === 'div') b = 'p'; if (!sel.querySelector('option[value="' + b + '"]')) b = 'p'; sel.value = b; } catch (e) {}
      } else {
        var ta = mdEl();
        if (ta) {
          var line = (ta.value.slice(0, ta.selectionStart).split('\n').pop() || '');
          var m = line.match(/^\s*(#{1,6})\s/);
          sel.value = m ? ('h' + m[1].length) : (line.match(/^\s*>\s?/) ? 'blockquote' : 'p');
        }
      }
    }
  }

  // ---------- advanced rich-editor panels ----------
  // ---------- 代码框 v2：信息边框、主题、语法高亮、原位编辑 ----------
  var CODE_LANGS = [
    ['plaintext','纯文本'],['javascript','JavaScript'],['typescript','TypeScript'],['jsx','JSX'],['tsx','TSX'],['html','HTML'],['css','CSS'],['scss','SCSS'],['json','JSON'],['yaml','YAML'],['markdown','Markdown'],['bash','Bash'],['shell','Shell'],['python','Python'],['java','Java'],['kotlin','Kotlin'],['go','Go'],['rust','Rust'],['c','C'],['cpp','C++'],['csharp','C#'],['php','PHP'],['ruby','Ruby'],['swift','Swift'],['dart','Dart'],['sql','SQL'],['graphql','GraphQL'],['dockerfile','Dockerfile'],['nginx','Nginx'],['ini','INI'],['toml','TOML'],['xml','XML'],['powershell','PowerShell'],['objectivec','Objective-C'],['scala','Scala'],['r','R'],['lua','Lua'],['matlab','MATLAB'],['haskell','Haskell'],['elixir','Elixir'],['clojure','Clojure']
  ];
  var CODE_THEMES = [
    ['paper','白纸','浅色'],['ivory','象牙','浅色'],['mist','雾蓝','浅色'],['sakura','樱花','浅色'],['mint','薄荷','浅色'],['lavender','薰衣草','浅色'],['sand','沙丘','浅色'],
    ['slate','石板','深色'],['navy','海夜','深色'],['forest','森夜','深色'],['plum','梅影','深色'],['ocean','深海','深色'],['ember','暖炭','深色'],['graphite','石墨','深色'],['rosewood','檀木','深色'],['aurora','极光','深色']
  ];
  var CODE_PRISM = { javascript:'javascript', python:'python', haskell:'haskell', elixir:'elixir', clojure:'clojure', typescript:'typescript', jsx:'jsx', tsx:'tsx', html:'markup', xml:'markup', css:'css', scss:'css', json:'json', yaml:'yaml', markdown:'markdown', bash:'bash', shell:'bash', c:'c', cpp:'cpp', java:'java', go:'go', sql:'sql', ini:'ini', dockerfile:'docker', toml:'toml', rust:'rust', php:'php', ruby:'ruby', swift:'swift', kotlin:'kotlin', csharp:'csharp', dart:'dart', r:'r', lua:'lua', scala:'scala', graphql:'graphql', powershell:'powershell', nginx:'nginx', objectivec:'objectivec', matlab:'matlab' };
  var CODE_THEME_SWATCH = {
    paper:['#ffffff','#24303f','#f6f8fb'], ivory:['#fffdf8','#3b3428','#f8f3e8'],
    mist:['#f4f8fb','#23313f','#e8f0f7'], sakura:['#fff8fa','#4a2934','#fdeef3'],
    mint:['#f4fcf8','#1f3a33','#e5f7ef'], lavender:['#faf8ff','#352d47','#f1ecfc'],
    sand:['#fbf7ee','#3f372b','#f4ead8'], slate:['#282c34','#abb2bf','#21252b'],
    navy:['#22272e','#adbac7','#1c2128'], forest:['#2e3440','#d8dee9','#272c36'],
    plum:['#1a1b26','#c0caf5','#16161e'], ocean:['#282a36','#d6d6de','#21222c'],
    ember:['#282828','#ebdbb2','#1d2021'], graphite:['#0d1117','#b6bec9','#010409'],
    rosewood:['#1e1e2e','#cdd6f4','#181825'], aurora:['#011627','#c3d0e8','#01111d']
  };
  var CODE_THEME_BASE = {
    slate:'One Dark Pro', navy:'GitHub Dark Dimmed', forest:'Nord', plum:'Tokyo Night',
    ocean:'Dracula', ember:'Gruvbox Dark', graphite:'GitHub Dark', rosewood:'Catppuccin Mocha', aurora:'Night Owl'
  };
  var CODE_DEFAULT_META = [
    { label:'标题', value:'{name}' }, { label:'分类', value:'{category}' },
    { label:'创建', value:'{created}' }, { label:'创建人', value:'{creator}' },
    { label:'修改', value:'{modified}' }, { label:'修改人', value:'{modifier}' },
    { label:'行数', value:'{lines}' }, { label:'字符', value:'{chars}' }
  ];
  var CODE_FONTS = [
    ['mono','等宽 Mono', 'ui-monospace, "Roboto Mono", "Noto Sans Mono", "SFMono-Regular", Menlo, Consolas, monospace'],
    ['sans','无衬线 Sans', 'ui-sans-serif, system-ui, -apple-system, "Noto Sans SC", sans-serif'],
    ['serif','衬线 Serif', 'Georgia, "Noto Serif SC", serif'],
    ['dengxian','等线', '"DengXian", "DengXian Light", "Microsoft YaHei", sans-serif'],
    ['dengxian-light','等线 Light', '"DengXian Light", "DengXian", "Microsoft YaHei", sans-serif'],
    ['simsun','宋体', '"SimSun", "Songti SC", "STSong", serif'],
    ['fangsong','仿宋', '"FangSong", "STFangsong", "FangSong_GB2312", serif'],
    ['fzfangsong','方正仿宋_GB2312', '"FZFangSong-Z02S", "方正仿宋_GB2312", "FangSong", "STFangsong", serif'],
    ['simhei','黑体', '"SimHei", "Heiti SC", "STHeiti", sans-serif'],
    ['yahei','微软雅黑', '"Microsoft YaHei", "微软雅黑", "Noto Sans SC", sans-serif'],
    ['kaiti','楷体', '"KaiTi", "Kaiti SC", "STKaiti", serif'],
    ['huawei-kaiti','华为楷体', '"Huawei Kaiti", "华为楷体", "KaiTi", "Kaiti SC", serif']
  ];
  var CODE_FONT_SIZES = [
    ['42pt','初号'], ['36pt','小初'], ['26pt','一号'], ['24pt','小一'],
    ['22pt','二号'], ['18pt','小二'], ['16pt','三号'], ['15pt','小三'],
    ['14pt','四号'], ['12pt','小四'], ['10.5pt','五号'], ['9pt','小五'],
    ['7.5pt','六号'], ['6.5pt','小六'], ['5.5pt','七号'], ['5pt','八号']
  ];
  for (var _fs = 8; _fs <= 72; _fs++) CODE_FONT_SIZES.push([_fs + 'px', _fs + ' px']);
  function codePanelFontSizeOptions(selected) {
    return CODE_FONT_SIZES.map(function (x) {
      return '<option value="' + x[0] + '"' + (x[0] === selected ? ' selected' : '') + '>' + esc(x[1]) + '</option>';
    }).join('');
  }
  function codePanelFontOptions(selected) {
    return CODE_FONTS.map(function (f) { return '<option value="' + f[0] + '"' + (f[0] === selected ? ' selected' : '') + '>' + esc(f[1]) + '</option>'; }).join('');
  }
  function codeFontCss(id) {
    var hit = CODE_FONTS.filter(function (f) { return f[0] === id; })[0];
    return hit ? hit[2] : CODE_FONTS[0][2];
  }
  function codeStyleFont(name) { return String(name || '').trim() || 'mono'; }

  var codeGutterObserver = null;
  function codeDoc() { return state.tinymce ? state.tinymce.getDoc() : null; }
  function codeBodyWrap(frame) { return frame ? frame.querySelector('.tm-code-body-wrap') : null; }
  function codeGutterEl(frame) { return frame ? frame.querySelector('.tm-code-gutter') : null; }
  function ensureCodeBodyWrap(frame) { return null; }
  function ensureCodeGutter(frame) {
    if (!frame) return null;
    var body = ensureCodeBody(frame);
    if (!body) return null;
    var gutter = frame.querySelector('.tm-code-gutter');
    if (!gutter) {
      var doc = body.ownerDocument;
      gutter = doc.createElement('div');
      gutter.className = 'tm-code-gutter';
      gutter.setAttribute('contenteditable', 'false');
      gutter.setAttribute('aria-hidden', 'true');
      gutter.innerHTML = '<span class="tm-code-gutter-empty"></span>';
      frame.insertBefore(gutter, body);
    }
    gutter.style.minWidth = '0';
    gutter.style.maxWidth = 'none';
    gutter.style.boxSizing = 'border-box';
    return gutter;
  }
  function codeTextNodes(body, out) {
    out = out || [];
    if (!body) return out;
    var walker = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT, null, false), n;
    while ((n = walker.nextNode())) out.push(n);
    return out;
  }
  /* 代码框统一文本模型：文本节点、<br> 以及块级元素边界都映射为字符偏移。
     旧实现只统计文本节点长度，遇到 <br>/块级换行时偏移会错位，导致行号、选区、
     自动缩进与格式应用全部窜行。这里让“原始文本 ↔ DOM 位置”共用同一模型。 */
  function codeModel(body) {
    if (!body) return { text: '', segs: [] };
    var text = '', segs = [];
    function pushText(node) {
      var v = String(node.nodeValue || '').replace(/\u00a0/g, ' ').replace(/\r/g, '');
      if (!v) return;
      segs.push({ type: 'text', node: node, start: text.length, len: v.length });
      text += v;
    }
    function pushVirtual(node, side) {
      segs.push({ type: 'virtual', node: node, side: side, start: text.length, len: 1 });
      text += '\n';
    }
    function walk(node) {
      for (var c = node.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) { pushText(c); continue; }
        if (c.nodeType !== 1) continue;
        var tag = c.tagName;
        if (tag === 'BR') { segs.push({ type: 'br', node: c, start: text.length, len: 1 }); text += '\n'; continue; }
        if (tag === 'DIV' || tag === 'P') {
          if (text && text.charAt(text.length - 1) !== '\n') pushVirtual(c, 'before');
          walk(c);
          if (c.nextSibling && text && text.charAt(text.length - 1) !== '\n') pushVirtual(c, 'after');
          continue;
        }
        walk(c);
      }
    }
    walk(body);
    // 空代码框通常只有一个占位 <br>，它不代表一条空行；通过程序插入的真实换行 <br> 带 data-code-newline 标记。
    if (text === '\n' && segs.length === 1 && segs[0].type === 'br' && !(segs[0].node.getAttribute && segs[0].node.getAttribute('data-code-newline') === '1')) return { text: '', segs: [] };
    return { text: text, segs: segs };
  }
  function codeSegmentStart(model, seg) {
    if (!seg) return null;
    return model.segs.indexOf(seg);
  }
  function codeSegmentBoundary(seg, side) {
    if (!seg) return null;
    if (seg.type === 'text') return { node: seg.node, offset: side === 'end' ? seg.node.nodeValue.length : 0 };
    var node = seg.node, parent = node.parentNode;
    if (!parent) return null;
    var idx = Array.prototype.indexOf.call(parent.childNodes, node);
    var after = seg.type === 'br' ? side === 'end' : seg.side === 'after';
    return { node: parent, offset: idx + (after ? 1 : 0) };
  }
  function codeModelBoundary(model, offset, bias) {
    var segs = model.segs;
    if (!segs.length) return null;
    offset = Math.max(0, Math.min(model.text.length, Number(offset) || 0));
    if (offset <= 0) return codeSegmentBoundary(segs[0], 'start');
    if (offset >= model.text.length) return codeSegmentBoundary(segs[segs.length - 1], 'end');
    for (var i = 0; i < segs.length; i++) {
      var seg = segs[i], end = seg.start + seg.len;
      if (offset > seg.start && offset < end) {
        if (seg.type === 'text') return { node: seg.node, offset: offset - seg.start };
        continue;
      }
      if (offset === seg.start) {
        if (bias === 'end' && i > 0) return codeSegmentBoundary(segs[i - 1], 'end');
        return codeSegmentBoundary(seg, 'start');
      }
      if (offset === end) {
        if (bias === 'start' && i < segs.length - 1) return codeSegmentBoundary(segs[i + 1], 'start');
        return codeSegmentBoundary(seg, 'end');
      }
    }
    return codeSegmentBoundary(segs[segs.length - 1], 'end');
  }
  function codeOffsetToNode(body, offset) {
    var model = codeModel(body), b = codeModelBoundary(model, offset, 'start');
    return b || { node: body, offset: body.childNodes.length };
  }
  function codeRangeFromOffsets(body, start, end) {
    if (!body) return null;
    try {
      var doc = body.ownerDocument;
      var model = codeModel(body);
      start = Math.max(0, Math.min(model.text.length, Number(start) || 0));
      end = Math.max(0, Math.min(model.text.length, Number(end == null ? start : end) || 0));
      if (end < start) { var sw = start; start = end; end = sw; }
      var a = codeModelBoundary(model, start, 'start');
      var b = start === end ? a : codeModelBoundary(model, end, 'end');
      if (!a || !b) return null;
      var r = doc.createRange();
      r.setStart(a.node, a.offset);
      if (start === end) r.collapse(true); else r.setEnd(b.node, b.offset);
      return r;
    } catch (e) { return null; }
  }
  function codeOffsetAtDomPoint(body, model, container, offset) {
    if (!body || !container) return 0;
    var doc = body.ownerDocument;
    if (container.nodeType === 3) {
      for (var i = 0; i < model.segs.length; i++) {
        var ts = model.segs[i];
        if (ts.type === 'text' && ts.node === container) return ts.start + Math.max(0, Math.min(ts.node.nodeValue.length, Number(offset) || 0));
      }
    }
    var point = doc.createRange();
    point.setStart(container, Math.min(Number(offset) || 0, container.nodeType === 3 ? container.nodeValue.length : container.childNodes.length));
    point.collapse(true);
    if (!model.segs.length) return 0;
    function compare(boundary) {
      if (!boundary) return 0;
      var r = doc.createRange();
      r.setStart(boundary.node, boundary.offset);
      r.collapse(true);
      try { return point.compareBoundaryPoints(0, r); } catch (e) { return 0; }
    }
    for (var j = 0; j < model.segs.length; j++) {
      var seg = model.segs[j];
      var sb = codeSegmentBoundary(seg, 'start');
      if (compare(sb) <= 0) return seg.start;
      var eb = codeSegmentBoundary(seg, 'end');
      if (compare(eb) < 0) return seg.start;
    }
    return model.text.length;
  }
  function codeRangeOffsets(body, range) {
    if (!body || !range) return null;
    try {
      var model = codeModel(body);
      var start = codeOffsetAtDomPoint(body, model, range.startContainer, range.startOffset);
      var end = codeOffsetAtDomPoint(body, model, range.endContainer, range.endOffset);
      if (end < start) { var sw = start; start = end; end = sw; }
      return { start: start, end: end };
    } catch (e) { return null; }
  }
  function codeLineBounds(text, offset) {
    text = String(text || '');
    offset = Math.max(0, Math.min(text.length, Number(offset) || 0));
    var start = text.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
    if (offset === 0) start = 0;
    var end = text.indexOf('\n', offset);
    if (end < 0) end = text.length;
    return { start: start, end: end };
  }
  function codeLineIndex(text, offset) { return String(text || '').slice(0, Math.max(0, offset)).split('\n').length - 1; }
  function codeSelectionLines(ranges) {
    var n = 0;
    (ranges || []).forEach(function (r) { n += Math.max(1, String(r.text || '').split('\n').length); });
    return n;
  }
  function codeFrameSelectionOffsets(frame) {
    if (!frame || !state.tinymce) return null;
    var body = codeBody(frame); if (!body) return null;
    var text = codeRawText(frame);
    var offs = [];
    if (state.codeMultiSel && state.codeMultiSel.frame === frame && state.codeMultiSel.ranges.length) {
      state.codeMultiSel.ranges.forEach(function (r) { offs.push({ start: r.start, end: r.end }); });
    } else {
      var sel = state.tinymce.selection.getRng();
      if (sel && !sel.collapsed && body.contains(sel.startContainer) && body.contains(sel.endContainer)) {
        var o = codeRangeOffsets(body, sel); if (o) offs.push(o);
      } else {
        var off = codeTextOffset(body) || 0;
        var b = codeLineBounds(text, off);
        offs.push(b);
      }
    }
    if (!offs.length) return null;
    return offs.map(function (r) { return { start: Math.max(0, Math.min(text.length, r.start)), end: Math.max(0, Math.min(text.length, r.end)) }; }).filter(function (r) { return r.end >= r.start; });
  }
  function setCodeHighlight(frame, name, ranges) {
    var doc = codeDoc(); if (!doc) return false;
    var win = doc.defaultView || window;
    if (!win.CSS || !win.CSS.highlights || !win.Highlight) return false;
    try {
      if (!ranges || !ranges.length) { win.CSS.highlights.delete(name); return true; }
      var h = new win.Highlight();
      ranges.forEach(function (r) { if (r) h.add(r); });
      win.CSS.highlights.set(name, h);
      return true;
    } catch (e) { return false; }
  }
  function codeHighlightRanges(frame, offs) {
    var body = codeBody(frame); if (!body) return [];
    return (offs || []).map(function (o) { return codeRangeFromOffsets(body, o.start, o.end); }).filter(Boolean);
  }
  function updateCodeCaretLine(frame) {
    if (!state.tinymce || !frame) return;
    var body = codeBody(frame); if (!body) return;
    var doc = codeDoc(), sel = state.tinymce.selection.getRng();
    if (!sel || !body.contains(sel.startContainer)) { setCodeHighlight(frame, 'tm-code-caret', []); return; }
    var off = codeTextOffset(body) || 0;
    var b = codeLineBounds(codeRawText(frame), off);
    setCodeHighlight(frame, 'tm-code-caret', [codeRangeFromOffsets(body, b.start, b.end)]);
    var idx = codeLineIndex(codeRawText(frame), b.start);
    Array.prototype.forEach.call((codeGutterEl(frame) || {}).children || [], function (n) { n.classList.toggle('is-current', Number(n.getAttribute('data-line')) === idx + 1); });
    updateCodeSelectionButton(frame);
  }
  function updateCodeMultiHighlight(frame) {
    if (!frame) return;
    if (!state.codeMultiSel || state.codeMultiSel.frame !== frame) { setCodeHighlight(frame, 'tm-code-multi', []); return; }
    setCodeHighlight(frame, 'tm-code-multi', codeHighlightRanges(frame, state.codeMultiSel.ranges));
    Array.prototype.forEach.call((codeGutterEl(frame) || {}).children || [], function (n) {
      var idx = Number(n.getAttribute('data-line'));
      var hit = state.codeMultiSel.ranges.some(function (r) {
        var text = codeRawText(frame);
        var ls = codeLineIndex(text, r.start), le = codeLineIndex(text, Math.max(r.start, r.end - 0.01));
        return idx >= ls + 1 && idx <= le + 1;
      });
      n.classList.toggle('is-selected', hit);
    });
    updateCodeSelectionButton(frame);
  }
  function clearCodeMultiSelection(exceptFrame) {
    if (state.codeMultiSel && state.codeMultiSel.frame && state.codeMultiSel.frame !== exceptFrame) {
      try { setCodeHighlight(state.codeMultiSel.frame, 'tm-code-multi', []); } catch (e) {}
    }
    if (exceptFrame) return;
    state.codeMultiSel = null;
    codeFrames().forEach(function (f) { try { setCodeHighlight(f, 'tm-code-multi', []); } catch (e) {} });
  }
  function addCodeMultiLine(frame, offset) {
    if (!frame) return;
    var text = codeRawText(frame), b = codeLineBounds(text, offset);
    if (!state.codeMultiSel || state.codeMultiSel.frame !== frame) state.codeMultiSel = { frame: frame, ranges: [] };
    var exists = state.codeMultiSel.ranges.some(function (r) { return r.start === b.start && r.end === b.end; });
    if (exists) state.codeMultiSel.ranges = state.codeMultiSel.ranges.filter(function (r) { return !(r.start === b.start && r.end === b.end); });
    else state.codeMultiSel.ranges.push({ start: b.start, end: b.end });
    state.codeMultiSel.ranges.sort(function (x, y) { return x.start - y.start; });
    updateCodeMultiHighlight(frame);
    toast(exists ? '已取消该行多选' : '已加入多行选择（Ctrl/⌘ + 点击继续添加）');
  }
  function addCodeMultiRange(frame, start, end) {
    if (!frame) return;
    var text = codeRawText(frame);
    start = Math.max(0, Math.min(text.length, start));
    end = Math.max(start + 1, Math.min(text.length, end));
    if (!state.codeMultiSel || state.codeMultiSel.frame !== frame) state.codeMultiSel = { frame: frame, ranges: [] };
    var exists = state.codeMultiSel.ranges.some(function (r) { return r.start === start && r.end === end; });
    if (exists) state.codeMultiSel.ranges = state.codeMultiSel.ranges.filter(function (r) { return !(r.start === start && r.end === end); });
    else state.codeMultiSel.ranges.push({ start: start, end: end });
    state.codeMultiSel.ranges.sort(function (x, y) { return x.start - y.start; });
    updateCodeMultiHighlight(frame);
    toast(exists ? '已取消该字符多选' : '已加入字符多选（Ctrl/⌘ + 点击继续，行号上点击整行）');
  }
  function updateCodeSelectionButton(frame) {
    if (!frame) return;
    var btn = frame.querySelector('.tm-code-sel-btn'); if (!btn) return;
    var offs = codeFrameSelectionOffsets(frame);
    var has = !!(offs && offs.length);
    var multi = state.codeMultiSel && state.codeMultiSel.frame === frame && state.codeMultiSel.ranges.length;
    btn.hidden = false;
    if (multi) {
      var n = state.codeMultiSel.ranges.length;
      btn.textContent = '选区 ' + n + '处';
    } else if (has) {
      var text = codeRawText(frame);
      var lines = 0;
      offs.forEach(function (r) { lines += Math.max(1, text.slice(r.start, r.end).split('\n').length); });
      btn.textContent = '选区 ' + Math.max(1, lines) + '行';
    } else btn.textContent = '选区';
  }

  function codeStyleToCss(style) {
    var out = {};
    if (!style) return out;
    if (style.color) out.color = style.color;
    if (style.background) out.background = style.background;
    if (style.backgroundColor) out['background-color'] = style.backgroundColor;
    if (style.fontFamily) out['font-family'] = style.fontFamily;
    if (style.fontSize) out['font-size'] = style.fontSize;
    if (style.fontWeight) out['font-weight'] = style.fontWeight;
    if (style.fontStyle) out['font-style'] = style.fontStyle;
    if (style.textDecorationLine) out['text-decoration-line'] = style.textDecorationLine;
    if (style.textDecorationStyle) out['text-decoration-style'] = style.textDecorationStyle;
    if (style.textDecorationColor) out['text-decoration-color'] = style.textDecorationColor;
    if (style.textDecoration) out['text-decoration'] = style.textDecoration;
    if (style.textShadow) out['text-shadow'] = style.textShadow;
    if (style.webkitTextFillColor) out['-webkit-text-fill-color'] = style.webkitTextFillColor;
    if (style.backgroundClip) out['background-clip'] = style.backgroundClip;
    if (style.webkitBackgroundClip) out['-webkit-background-clip'] = style.webkitBackgroundClip;
    if (style.border) out.border = style.border;
    if (style.borderRadius) out['border-radius'] = style.borderRadius;
    if (style.padding) out.padding = style.padding;
    return out;
  }
  function parseCodeStyles(frame) {
    try { var a = JSON.parse(frame.getAttribute('data-code-styles') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function saveCodeStyles(frame, styles) {
    try { frame.setAttribute('data-code-styles', JSON.stringify(styles || [])); } catch (e) {}
    applyCodeStyles(frame);
    markCodeModified(frame); setDirty(true); updateCodeGutter(frame);
  }
  function applyCodeStyles(frame) {
    if (!frame) return;
    var body = codeBody(frame); if (!body) return;
    var entries = parseCodeStyles(frame).filter(function (x) { return x && x.style && Array.isArray(x.ranges) && x.ranges.length; });
    if (!entries.length) {
      // 清除全部选区格式时，旧版渲染留下的 .tm-code-fmt 节点也必须拆回纯文本，
      // 否则界面与保存后的文章仍显示过期格式，且只读端会误判为已渲染。
      var oldFmt = body.querySelectorAll('.tm-code-fmt');
      if (oldFmt.length) {
        Array.prototype.forEach.call(oldFmt, function (sp) {
          if (sp.parentNode) sp.parentNode.replaceChild(body.ownerDocument.createTextNode(sp.textContent || ''), sp);
        });
        if (body.normalize) body.normalize();
      }
      return;
    }
    var segStarts = new Map();
    codeModel(body).segs.forEach(function (sg) { if (sg.type === 'text') segStarts.set(sg.node, sg.start); });
    var nodes = codeTextNodes(body);
    var pos = 0;
    nodes.forEach(function (node) {
      var text = node.nodeValue, start = segStarts.has(node) ? segStarts.get(node) : pos, end = start + text.length;
      pos = end;
      var boundaries = [0, text.length];
      entries.forEach(function (e) {
        e.ranges.forEach(function (r) {
          var a = Math.max(start, r.start) - start, b = Math.min(end, r.end) - start;
          if (a > 0 && a < text.length) boundaries.push(a);
          if (b > 0 && b < text.length) boundaries.push(b);
        });
      });
      boundaries = Array.from(new Set(boundaries)).sort(function (a, b) { return a - b; });
      if (boundaries.length <= 2 && !entries.some(function (e) { return e.ranges.some(function (r) { return r.start <= start && r.end >= end; }); })) return;
      var frag = node.ownerDocument.createDocumentFragment();
      for (var i = 0; i < boundaries.length - 1; i++) {
        var a = start + boundaries[i], b = start + boundaries[i + 1];
        if (b <= a) continue;
        var merged = {};
        entries.forEach(function (e) {
          e.ranges.forEach(function (r) {
            if (r.start <= a && r.end >= b) { for (var k in e.style) if (Object.prototype.hasOwnProperty.call(e.style, k)) merged[k] = e.style[k]; }
          });
        });
        var t = text.slice(boundaries[i], boundaries[i + 1]);
        if (!Object.keys(merged).length) frag.appendChild(node.ownerDocument.createTextNode(t));
        else {
          var sp = node.ownerDocument.createElement('span');
          sp.className = 'tm-code-fmt';
          var css = codeStyleToCss(merged);
          Object.keys(css).forEach(function (k) { try { sp.style.setProperty(k, css[k]); } catch (e) {} });
          sp.textContent = t; frag.appendChild(sp);
        }
      }
      node.parentNode.replaceChild(frag, node);
    });
  }
  function mapCodeOffset(offset, oldText, newText) {
    if (!oldText || oldText === newText) return Math.max(0, Math.min(newText.length, offset));
    var start = 0, oldEnd = oldText.length, newEnd = newText.length;
    while (start < oldText.length && start < newText.length && oldText[start] === newText[start]) start++;
    while (oldEnd > start && newEnd > start && oldText[oldEnd - 1] === newText[newEnd - 1]) { oldEnd--; newEnd--; }
    if (offset <= start) return offset;
    if (offset >= oldEnd) return Math.max(start, Math.min(newText.length, offset + (newEnd - oldEnd)));
    return start;
  }
  function updateCodeStylesForInput(frame) {
    if (!frame) return;
    var newText = codeRawText(frame);
    var oldText = frame.__lastCodeText;
    if (oldText == null) { frame.__lastCodeText = newText; return; }
    if (oldText === newText) return;
    var styles = parseCodeStyles(frame).map(function (e) {
      return { style: e.style, ranges: e.ranges.map(function (r) {
        var a = mapCodeOffset(r.start, oldText, newText), b = mapCodeOffset(r.end, oldText, newText);
        return { start: Math.min(a, b), end: Math.max(a, b) };
      }).filter(function (r) { return r.end > r.start; }) };
    }).filter(function (e) { return e.ranges.length; });
    try { frame.setAttribute('data-code-styles', JSON.stringify(styles)); } catch (e) {}
    if (state.codeMultiSel && state.codeMultiSel.frame === frame) {
      state.codeMultiSel.ranges = state.codeMultiSel.ranges.map(function (r) {
        var a = mapCodeOffset(r.start, oldText, newText), b = mapCodeOffset(r.end, oldText, newText);
        return { start: Math.min(a, b), end: Math.max(a, b) };
      });
    }
  }
  function addCodeStyle(frame, ranges, style) {
    var styles = parseCodeStyles(frame);
    styles.push({ ranges: ranges, style: style });
    saveCodeStyles(frame, styles);
  }
  function clearCodeFormatAt(frame, ranges) {
    var styles = parseCodeStyles(frame);
    var out = [];
    styles.forEach(function (e) {
      e.ranges.forEach(function (er) {
        var pieces = [{ start: er.start, end: er.end }];
        ranges.forEach(function (rr) {
          var next = [];
          pieces.forEach(function (p) {
            if (rr.end <= p.start || rr.start >= p.end) { next.push(p); return; }
            if (rr.start > p.start) next.push({ start: p.start, end: rr.start });
            if (rr.end < p.end) next.push({ start: rr.end, end: p.end });
          });
          pieces = next;
        });
        pieces.forEach(function (p) { out.push({ ranges: [{ start: p.start, end: p.end }], style: e.style }); });
      });
    });
    saveCodeStyles(frame, out); toast('已清除选区格式');
  }
  function clearCodeContentAt(frame, ranges) {
    var body = codeBody(frame); if (!body) return;
    var sorted = ranges.slice().sort(function (a, b) { return b.start - a.start; });
    sorted.forEach(function (r) {
      var rg = codeRangeFromOffsets(body, r.start, r.end); if (!rg) return;
      try { rg.deleteContents(); } catch (e) {}
    });
    updateCodeStylesForInput(frame);
    highlightCodeFrame(frame); updateCodeGutter(frame); updateCodeSelectionButton(frame);
    setDirty(true); toast('已清除选区内容');
  }
  function codeComputedStyleAt(frame) {
    var body = codeBody(frame); if (!body) return null;
    var offs = codeFrameSelectionOffsets(frame); if (!offs || !offs.length) return null;
    var r = codeRangeFromOffsets(body, offs[0].start, Math.min(offs[0].end, offs[0].start + 1)); if (!r) return null;
    var node = r.startContainer; var el = node.nodeType === 1 ? node : node.parentElement;
    if (!el) return null;
    var cs = (el.ownerDocument.defaultView || window).getComputedStyle(el);
    return {
      color: cs.color, background: cs.backgroundColor, fontFamily: cs.fontFamily, fontSize: cs.fontSize,
      textDecorationLine: cs.textDecorationLine, textDecorationStyle: cs.textDecorationStyle,
      textDecorationColor: cs.textDecorationColor, border: cs.border, fontWeight: cs.fontWeight, fontStyle: cs.fontStyle
    };
  }
  function updateCodeGutter(frame) {
    if (!frame) return;
    var gutter = ensureCodeGutter(frame), body = codeBody(frame);
    if (!gutter || !body) return;
    bindCodeGutterObservers(frame, body);
    if (frame.getAttribute('data-code-line-numbers') === '0') {
      gutter.hidden = true; frame.classList.remove('has-line-numbers');
      frame.style.setProperty('--tm-code-gutter-w', '0px');
      body.style.removeProperty('padding-left');
      return;
    }
    gutter.hidden = false; frame.classList.add('has-line-numbers');
    var text = codeRawText(frame);
    var lines = text ? text.split('\n') : [''];
    var digits = String(lines.length).length;
    var numCh = Math.max(2, digits);
    gutter.style.minWidth = '0';
    gutter.style.maxWidth = 'none';
    gutter.style.boxSizing = 'border-box';
    gutter.style.width = 'calc(' + numCh + 'ch + 18px)';
    var doc = body.ownerDocument;
    var win = doc.defaultView || window;
    var cs = win.getComputedStyle(body);
    var bodyRect = body.getBoundingClientRect();
    var lineHeight = parseFloat(cs.lineHeight) || 22;
    var padTop = parseFloat(cs.paddingTop) || 0;
    var padBottom = parseFloat(cs.paddingBottom) || 0;
    var scrollTop = body.scrollTop || 0;
    var starts = [0]; for (var i = 1; i < lines.length; i++) starts.push(starts[i - 1] + lines[i - 1].length + 1);
    var model = codeModel(body), segs = model.segs;
    var tops = new Array(lines.length);
    var segIdx = 0;
    function rectToLineTop(rc) {
      if (!rc || !isFinite(rc.top) || rc.height <= 0) return null;
      return rc.top - bodyRect.top + scrollTop - Math.max(0, (lineHeight - rc.height) / 2);
    }
    for (var li = 0; li < lines.length; li++) {
      var off = starts[li];
      if (off >= text.length) continue; // 尾随空行稍后按内容底部精确回推
      while (segIdx < segs.length && off >= segs[segIdx].start + segs[segIdx].len) segIdx++;
      var seg = segs[segIdx];
      if (!seg || off < seg.start || off >= seg.start + seg.len) continue;
      if (seg.type === 'text') {
        var local = off - seg.start;
        var rr = doc.createRange();
        rr.setStart(seg.node, local);
        if (local < seg.node.nodeValue.length) rr.setEnd(seg.node, local + 1); else rr.collapse(true);
        var rc0 = rr.getBoundingClientRect();
        tops[li] = rectToLineTop(rc0);
      } else if (seg.type === 'br') {
        tops[li] = rectToLineTop(seg.node.getBoundingClientRect());
      }
    }
    // 空行没有可测量字符时，用相邻已知行与内容底部回推；不向 contenteditable 插入任何节点。
    for (var mi = 0; mi < lines.length; mi++) {
      if (tops[mi] != null) continue;
      var p = mi - 1; while (p >= 0 && tops[p] == null) p--;
      var q = mi + 1; while (q < lines.length && tops[q] == null) q++;
      if (p >= 0 && q < lines.length) tops[mi] = tops[p] + (tops[q] - tops[p]) * (mi - p) / (q - p);
      else if (p >= 0) {
        var trailing = lines.length - 1 - p;
        var contentBottom = Math.max(body.scrollHeight, body.offsetHeight) - padBottom;
        for (var tk = 1; tk <= trailing; tk++) tops[p + tk] = contentBottom - (trailing - tk + 1) * lineHeight;
        break;
      } else if (q < lines.length) tops[mi] = tops[q] - lineHeight * (q - mi);
      else tops[mi] = padTop + mi * lineHeight;
    }
    gutter.innerHTML = '';
    var frag = doc.createDocumentFragment();
    for (var gi = 0; gi < lines.length; gi++) {
      var top = tops[gi];
      if (top == null || !isFinite(top)) top = padTop + gi * lineHeight;
      var n = doc.createElement('span');
      n.className = 'tm-code-ln';
      n.setAttribute('data-line', String(gi + 1));
      n.textContent = String(gi + 1);
      n.style.top = top + 'px';
      frag.appendChild(n);
    }
    gutter.appendChild(frag);
    syncCodeGutterPosition(frame);
    var gutterWidth = Math.ceil(gutter.getBoundingClientRect().width) || 32;
    frame.style.setProperty('--tm-code-gutter-w', gutterWidth + 'px');
    body.style.removeProperty('padding-left');
    var currentLine = codeLineIndex(text, codeTextOffset(body) || 0) + 1;
    Array.prototype.forEach.call(gutter.children, function (n) { n.classList.toggle('is-current', Number(n.getAttribute('data-line')) === currentLine); });
    updateCodeCaretLine(frame);
    updateCodeMultiHighlight(frame);
  }
  function syncCodeGutterPosition(frame) {
    if (!frame) return;
    var gutter = codeGutterEl(frame), body = codeBody(frame);
    if (!gutter || !body) return;
    var scrollable = body.scrollHeight > body.clientHeight + 1;
    gutter.style.top = (body.offsetTop - (scrollable ? (body.scrollTop || 0) : 0)) + 'px';
    gutter.style.height = (scrollable ? body.clientHeight : body.offsetHeight) + 'px';
  }
  function bindCodeGutterObservers(frame, body) {
    if (!frame || !body) return;
    if (!body.__codeScrollBound) {
      body.__codeScrollBound = true;
      body.addEventListener('scroll', function () { syncCodeGutterPosition(frame); }, { passive: true });
    }
    if (window.ResizeObserver && !body.__codeResizeBound) {
      body.__codeResizeBound = true;
      try {
        var ro = new ResizeObserver(function () { scheduleCodeGutter(frame); });
        ro.observe(body);
        body.__codeResizeObserver = ro;
      } catch (e) {}
    }
  }
  function scheduleCodeGutter(frame) {
    if (!frame) return;
    if (codeComposing) { frame.__codeGutterPending = true; return; }
    if (frame.__codeGutterRaf) return;
    var raf = (frame.ownerDocument && frame.ownerDocument.defaultView && frame.ownerDocument.defaultView.requestAnimationFrame) || window.requestAnimationFrame || function (cb) { return setTimeout(cb, 16); };
    frame.__codeGutterRaf = raf(function () {
      frame.__codeGutterRaf = 0;
      if (!frame.isConnected) return;
      try { updateCodeGutter(frame); } catch (e) {}
    });
  }
  function openEdSheet(title, html) {
    $('#ed-sheet-title').textContent = title;
    var old = document.getElementById('ed-sheet-body');
    if (old) { var fresh = old.cloneNode(false); old.parentNode.replaceChild(fresh, old); fresh.innerHTML = html; }
    else { $('#ed-sheet-body').innerHTML = html; }
    var layer = $('#ed-sheet-layer');
    if (layer.hidden) state.sheetLastFocus = document.activeElement;
    if (!layer._trapBound) {
      layer._trapBound = true;
      layer.addEventListener('keydown', function (e) {
        if (e.key !== 'Tab') return;
        var sheet = layer.querySelector('.ed-sheet'); if (!sheet) return;
        var items = Array.prototype.filter.call(sheet.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'), function (el) {
          return el.offsetParent !== null && !el.hidden && !el.hasAttribute('inert');
        });
        if (!items.length) return;
        var first = items[0], last = items[items.length - 1];
        if (!sheet.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      });
    }
    layer.hidden = false;
    setTimeout(function () {
      var body = layer.querySelector('#ed-sheet-body');
      var target = body && body.querySelector('input:not([type="hidden"]):not([disabled]),select:not([disabled]),textarea:not([disabled]),button:not([disabled])');
      if (!target) target = layer.querySelector('#ed-sheet-close');
      if (target) { try { target.focus({ preventScroll: true }); } catch (e) {} }
    }, 20);
  }
  function closeEdSheet() {
    var layer = $('#ed-sheet-layer');
    if (!layer || layer.hidden) return;
    layer.hidden = true;
    var back = state.sheetLastFocus; state.sheetLastFocus = null;
    if (back && back.focus && document.contains(back)) { try { back.focus({ preventScroll: true }); } catch (e) {} }
  }
  var codeHighlightTimer = null, codeComposing = false, codeDeleteWarning = null, codeDeleteWarningTimer = null;
  function clearCodeFrameSelection() { if (state.selectedCodeFrame) { try { state.selectedCodeFrame.classList.remove('is-selected'); } catch (e) {} } state.selectedCodeFrame = null; try { clearCodeDeleteWarning(); } catch (e) {} }
  function codeLangLabel(id) { if (id === 'auto') return '自动识别'; for (var i=0;i<CODE_LANGS.length;i++) if (CODE_LANGS[i][0]===id) return CODE_LANGS[i][1]; return id || '自动识别'; }
  function codeLangDisplay(frame) {
    if (!frame) return '自动识别';
    var chosen = frame.getAttribute('data-code-lang') || 'auto';
    if (chosen !== 'auto') return codeLangLabel(chosen);
    var detected = frame.getAttribute('data-code-detected') || '';
    if (detected && detected !== 'plaintext') return codeLangLabel(detected);
    return '自动识别';
  }
  function updateCodeLangLabel(frame) {
    if (!frame) return;
    var lb = frame.querySelector('.tm-code-lang-btn .tm-code-btn-label');
    var btn = frame.querySelector('.tm-code-lang-btn');
    var text = codeLangDisplay(frame);
    if (lb) lb.textContent = text;
    if (btn) {
      var chosen = frame.getAttribute('data-code-lang') || 'auto';
      btn.title = chosen === 'auto' ? ('自动识别为 ' + text + '，点击选择格式') : ('选择代码格式（当前 ' + text + '）');
      btn.setAttribute('aria-label', '选择代码格式，当前 ' + text);
    }
  }
  function codeThemeLabel(id) { for (var i=0;i<CODE_THEMES.length;i++) if (CODE_THEMES[i][0]===id) return CODE_THEMES[i][1]; return id || '白纸'; }
  function codeLangOrder() {
    var out = [];
    try { out = JSON.parse(localStorage.getItem('studio_code_lang_order') || '[]'); } catch (e) {}
    var seen = {}, ordered = [];
    out.forEach(function (id) { if (CODE_LANGS.some(function (x) { return x[0]===id; }) && !seen[id]) { seen[id]=1; ordered.push(id); } });
    CODE_LANGS.forEach(function (x) { if (!seen[x[0]]) ordered.push(x[0]); });
    return ordered;
  }
  function saveCodeLangOrder(arr) { try { safeStore('studio_code_lang_order', JSON.stringify(arr)); } catch (e) {} }
  function codeFrames() { return state.tinymce ? state.tinymce.dom.select('.tm-code-frame') : []; }
  function codeNativeBody(ed) {
    try {
      var doc = (ed || state.tinymce) && (ed || state.tinymce).getDoc && (ed || state.tinymce).getDoc();
      if (!doc) return null;
      var ns = doc.getSelection();
      if (!ns || !ns.rangeCount) return null;
      var n = ns.anchorNode; var el = n && n.nodeType === 3 ? n.parentElement : n;
      return el && el.closest ? el.closest('.tm-code-body') : null;
    } catch (e) { return null; }
  }
  function codeBody(frame) {
    if (!frame) return null;
    var b = frame.querySelector('.tm-code-body');
    if (!b && state.tinymce) {
      b = state.tinymce.getDoc().createElement('pre');
      b.className = 'tm-code-body'; b.setAttribute('spellcheck', 'false'); b.innerHTML = '<br>';
      frame.appendChild(b);
    }
    return b;
  }
  function ensureCodeFrameStructure(frame) {
    if (!frame) return;
    try { frame.setAttribute('contenteditable', 'false'); } catch (e) {}
    var head = frame.querySelector('.tm-code-head');
    if (head) { try { head.setAttribute('contenteditable', 'false'); } catch (e) {} }
    var body = ensureCodeBody(frame);
    if (body) { try { body.setAttribute('contenteditable', 'true'); } catch (e) {} }
    ensureCodeGutter(frame);
  }
  function ensureCodeNeighbors(frame) {
    if (!frame || !state.tinymce) return;
    var doc = state.tinymce.getDoc();
    // 保险：代码框不能被塞进段落里，否则在框前换行会把边框连同段落一起撕开。
    if (frame.parentNode && /^P$/i.test(frame.parentNode.tagName)) {
      var para = frame.parentNode;
      para.parentNode.insertBefore(frame, para.nextSibling);
      if (!para.textContent.trim()) para.parentNode.removeChild(para);
    }
    var parent = frame.parentNode;
    if (!parent) return;
    function isBlock(el) {
      return !!el && /^(P|DIV|LI|H[1-6]|BLOCKQUOTE|UL|OL|TABLE)$/i.test(el.tagName) && !el.classList.contains('tm-code-frame');
    }
    var prev = frame.previousElementSibling;
    if (!isBlock(prev)) {
      var before = doc.createElement('p');
      before.innerHTML = '<br>';
      parent.insertBefore(before, frame);
    }
    var next = frame.nextElementSibling;
    if (!isBlock(next)) {
      var after = doc.createElement('p');
      after.innerHTML = '<br>';
      parent.insertBefore(after, frame.nextSibling);
    }
  }
  function prepareCodeFrame(frame) {
    if (!frame) return;
    ensureCodeFrameStructure(frame);
    ensureCodeNeighbors(frame);
  }
  function ensureCodeBody(frame) {
    if (!frame) return null;
    var b = frame.querySelector('.tm-code-body');
    if (!b) {
      b = state.tinymce.getDoc().createElement('pre'); b.className = 'tm-code-body'; b.setAttribute('spellcheck', 'false'); b.innerHTML = '<br>'; frame.appendChild(b);
    }
    if (!b.innerHTML.trim()) b.innerHTML = '<br>';
    return b;
  }
  function codeRawText(frame) { var b = codeBody(frame); if (!b) return ''; return codeModel(b).text; }
  function setCodeBodyLang(frame, lang) {
    var b = codeBody(frame); if (!b) return;
    b.className = String(b.className || '').replace(/\blanguage-[\w-]+/g, '').replace(/\s+/g, ' ').trim();
    b.classList.add('tm-code-body');
    if (lang) b.classList.add('language-' + lang);
  }
  function codeDefaultMeta() { return CODE_DEFAULT_META.map(function (x) { return { label:x.label, value:x.value }; }); }
  function parseCodeMeta(frame) {
    var raw = frame && frame.getAttribute('data-code-meta');
    if (!raw) return codeDefaultMeta();
    try { var a = JSON.parse(raw); if (Array.isArray(a) && a.length) return a; } catch (e) {}
    return codeDefaultMeta();
  }
  function nowCodeTime() { return dateTimeText(new Date()); }
  function normalizeCodeTime(v) {
    var s = String(v || '').trim();
    if (!s) return '';
    var ym = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
    if (ym) return ym[1] + '-' + ym[2] + '-' + ym[3] + ' ' + (ym[4] || '00') + ':' + (ym[5] || '00') + ':' + (ym[6] || '00');
    var old = s.match(/^(\d{2})\/(\d{2}) (\d{2}):(\d{2})$/);
    if (old) return new Date().getFullYear() + '-' + old[1] + '-' + old[2] + ' ' + old[3] + ':' + old[4] + ':00';
    return s;
  }
  function themeOptionsHtml(sel) {
    return CODE_THEMES.map(function (t) { return '<option value="' + t[0] + '"' + (t[0]===sel?' selected':'') + '>' + esc(t[1]) + (t[2]==='浅色'?' ☀':' ☾') + '</option>'; }).join('');
  }
  function langOptionsHtml(sel) {
    return '<option value="auto"' + (sel==='auto'?' selected':'') + '>自动识别</option>' + codeLangOrder().map(function (id) { return '<option value="' + id + '"' + (id===sel?' selected':'') + '>' + esc(codeLangLabel(id)) + '</option>'; }).join('');
  }
  function ensureCodeFrameAttrs(frame) {
    if (!frame.getAttribute('data-code-theme')) frame.setAttribute('data-code-theme', getCodeDefaultTheme());
    if (!frame.getAttribute('data-code-lang')) frame.setAttribute('data-code-lang', 'auto');
    if (!frame.getAttribute('data-code-name')) frame.setAttribute('data-code-name', '代码框');
    if (!frame.getAttribute('data-code-category')) frame.setAttribute('data-code-category', '代码');
    if (!frame.getAttribute('data-code-created')) frame.setAttribute('data-code-created', nowCodeTime());
    if (!frame.getAttribute('data-code-font')) frame.setAttribute('data-code-font', 'mono');
    if (!frame.getAttribute('data-code-size')) frame.setAttribute('data-code-size', '14');
    if (!frame.getAttribute('data-code-meta')) frame.setAttribute('data-code-meta', JSON.stringify(codeDefaultMeta()));
    if (!frame.getAttribute('data-code-wrap')) frame.setAttribute('data-code-wrap', 'wrap');
    if (!frame.getAttribute('data-code-line-numbers')) frame.setAttribute('data-code-line-numbers', '1');
    if (!frame.getAttribute('data-code-auto-indent')) frame.setAttribute('data-code-auto-indent', '1');
    if (!frame.getAttribute('data-code-indent')) frame.setAttribute('data-code-indent', 'space');
    if (!frame.getAttribute('data-code-indent-width')) frame.setAttribute('data-code-indent-width', '2');
    if (!frame.getAttribute('data-code-cols')) frame.setAttribute('data-code-cols', '2');
    if (!frame.getAttribute('data-code-density')) frame.setAttribute('data-code-density', 'normal');
    if (!frame.getAttribute('data-code-title')) frame.setAttribute('data-code-title', '1');
    ['data-code-created','data-code-modified'].forEach(function (key) {
      var v = frame.getAttribute(key);
      if (v) { var n = normalizeCodeTime(v); if (n && n !== v) frame.setAttribute(key, n); }
    });
    if (!frame.getAttribute('data-code-picker-mode')) frame.setAttribute('data-code-picker-mode', getCodePickerMode());
  }
  function getCodePickerMode() {
    try { return localStorage.getItem('studio_code_picker_mode') === 'sheet' ? 'sheet' : 'select'; } catch (e) { return 'select'; }
  }
  function getCodeDefaultTheme() {
    try {
      var t = localStorage.getItem('studio_code_default_theme') || 'paper';
      return CODE_THEMES.some(function (x) { return x[0] === t; }) ? t : 'paper';
    } catch (e) { return 'paper'; }
  }
  function setCodePickerMode(mode) {
    mode = mode === 'sheet' ? 'sheet' : 'select';
    try { safeStore('studio_code_picker_mode', mode); } catch (e) {}
    codeFrames().forEach(function (f) {
      f.setAttribute('data-code-picker-mode', mode);
      renderCodeFrame(f);
    });
  }
  var codeDropdownEl = null, codeDropdownCleanup = null, codeDropdownBtn = null;
  function closeCodeDropdown() {
    if (codeDropdownCleanup) { try { codeDropdownCleanup(); } catch (e) {} codeDropdownCleanup = null; }
    if (codeDropdownEl && codeDropdownEl.parentNode) codeDropdownEl.parentNode.removeChild(codeDropdownEl);
    codeDropdownEl = null;
    if (codeDropdownBtn && codeDropdownBtn.setAttribute) codeDropdownBtn.setAttribute('aria-expanded', 'false');
    codeDropdownBtn = null;
  }
  function codeDropdownThemeHtml(active) {
    return CODE_THEMES.map(function (t) {
      var c = CODE_THEME_SWATCH[t[0]] || CODE_THEME_SWATCH.paper;
      return '<button type="button" role="option" class="code-dd-option' + (t[0] === active ? ' is-active' : '') + '" data-code-dd-theme="' + t[0] + '" aria-selected="' + (t[0] === active ? 'true' : 'false') + '">' +
        '<span class="code-dd-swatch" style="background:' + c[0] + ';color:' + c[1] + '"><i style="background:' + c[2] + '"></i></span>' +
        '<span class="code-dd-label"><b>' + esc(t[1]) + '</b><small>' + esc(t[2]) + '</small></span><span class="code-dd-check">✓</span></button>';
    }).join('');
  }
  function codeDropdownLangHtml(active) {
    var auto = '<button type="button" role="option" class="code-dd-option' + (active === 'auto' ? ' is-active' : '') + '" data-code-dd-lang="auto" aria-selected="' + (active === 'auto' ? 'true' : 'false') + '">' +
      '<span class="code-dd-label"><b>自动识别</b><small>按代码内容判断</small></span><span class="code-dd-check">✓</span></button>';
    return auto + codeLangOrder().map(function (id) {
      return '<button type="button" role="option" class="code-dd-option' + (id === active ? ' is-active' : '') + '" data-code-dd-lang="' + id + '" aria-selected="' + (id === active ? 'true' : 'false') + '">' +
        '<span class="code-dd-label"><b>' + esc(codeLangLabel(id)) + '</b></span><span class="code-dd-check">✓</span></button>';
    }).join('');
  }
  function openCodeDropdown(btn, frame, kind) {
    closeCodeDropdown();
    if (!btn || !frame || !state.tinymce) return;
    var active = kind === 'theme' ? (frame.getAttribute('data-code-theme') || getCodeDefaultTheme()) : (frame.getAttribute('data-code-lang') || 'auto');
    codeDropdownBtn = btn;
    btn.setAttribute('aria-expanded', 'true');
    var menu = document.createElement('div');
    menu.className = 'code-dd-menu';
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', kind === 'theme' ? '代码框主题' : '代码框格式');
    menu.tabIndex = -1;
    menu.innerHTML = '<div class="code-dd-head"><b>' + (kind === 'theme' ? '代码框主题' : '代码框格式') + '</b><span>' + (kind === 'theme' ? '点击直接切换' : '搜索或滚动选择') + '</span></div>' +
      (kind === 'lang' ? '<input class="code-dd-search" type="search" placeholder="搜索格式，如 Python、SQL…" autocomplete="off">' : '') +
      '<div class="code-dd-list' + (kind === 'theme' ? ' code-dd-theme-grid' : '') + '">' + (kind === 'theme' ? codeDropdownThemeHtml(active) : codeDropdownLangHtml(active)) + '</div>';
    document.body.appendChild(menu);
    var iframe = state.tinymce.getContainer().querySelector('iframe');
    var ir = iframe ? iframe.getBoundingClientRect() : { left: 0, top: 0 };
    var br = btn.getBoundingClientRect();
    var width = Math.min(kind === 'theme' ? 238 : 250, Math.max(196, window.innerWidth - 24));
    var left = Math.max(8, Math.min(ir.left + br.left, window.innerWidth - width - 8));
    var top = ir.top + br.bottom + 6;
    var maxH = Math.min(kind === 'theme' ? 286 : 330, Math.floor(window.innerHeight * 0.58));
    menu.style.width = width + 'px';
    menu.style.maxHeight = maxH + 'px';
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    var mh = menu.offsetHeight;
    if (top + mh > window.innerHeight - 8) top = Math.max(8, ir.top + br.top - 6 - mh);
    menu.style.top = top + 'px';
    function outside(e) { if (!menu.contains(e.target) && e.target !== btn) closeCodeDropdown(); }
    function onKey(e) { if (e.key === 'Escape') { closeCodeDropdown(); try { state.tinymce.focus(); } catch (err) {} } }
    var iframeDoc = null, iframeWin = null;
    try {
      iframeDoc = state.tinymce.getDoc();
      iframeWin = state.tinymce.getWin();
      iframeDoc.addEventListener('pointerdown', closeCodeDropdown, true);
      iframeWin.addEventListener('scroll', closeCodeDropdown, true);
    } catch (e) {}
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', onKey, true);
    function onWindowScroll(e) { if (menu.contains(e.target)) return; closeCodeDropdown(); }
    window.addEventListener('scroll', onWindowScroll, true);
    window.addEventListener('resize', closeCodeDropdown);
    codeDropdownCleanup = function () {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onWindowScroll, true);
      window.removeEventListener('resize', closeCodeDropdown);
      try { if (iframeDoc) iframeDoc.removeEventListener('pointerdown', closeCodeDropdown, true); } catch (e) {}
      try { if (iframeWin) iframeWin.removeEventListener('scroll', closeCodeDropdown, true); } catch (e) {}
    };
    codeDropdownEl = menu;
    menu.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    menu.addEventListener('click', function (e) {
      var t = e.target.closest('[data-code-dd-theme]');
      if (t) { applyCodeTheme(frame, t.getAttribute('data-code-dd-theme')); closeCodeDropdown(); try { state.tinymce.focus(); } catch (err) {} return; }
      var l = e.target.closest('[data-code-dd-lang]');
      if (l) { applyCodeLanguage(frame, l.getAttribute('data-code-dd-lang')); closeCodeDropdown(); try { state.tinymce.focus(); } catch (err) {} return; }
    });
    var search = menu.querySelector('.code-dd-search');
    function ddOptions() { return Array.prototype.slice.call(menu.querySelectorAll('[role="option"]:not([hidden])')); }
    if (search) {
      setTimeout(function () { try { search.focus(); } catch (e) {} }, 30);
      search.addEventListener('input', function () {
        var q = String(this.value || '').trim().toLowerCase();
        Array.prototype.forEach.call(menu.querySelectorAll('[data-code-dd-lang]'), function (b) {
          b.hidden = !!q && b.textContent.toLowerCase().indexOf(q) < 0;
        });
      });
    } else {
      setTimeout(function () {
        var cur = menu.querySelector('[role="option"][aria-selected="true"]') || ddOptions()[0];
        if (cur) { try { cur.focus({ preventScroll: true }); } catch (e) {} }
      }, 30);
    }
    menu.addEventListener('keydown', function (e) {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      var opts = ddOptions(); if (!opts.length) return;
      var cur = opts.indexOf(document.activeElement);
      if (cur < 0 && document.activeElement === search) cur = -1;
      if (e.key === 'Home') cur = 0;
      else if (e.key === 'End') cur = opts.length - 1;
      else if (e.key === 'ArrowDown') cur = cur + 1 >= opts.length ? 0 : cur + 1;
      else cur = cur <= 0 ? opts.length - 1 : cur - 1;
      e.preventDefault();
      try { opts[cur].focus({ preventScroll: true }); } catch (err) {}
    });
  }
  function codeToolsHtml(frame) {
    var theme = frame.getAttribute('data-code-theme') || getCodeDefaultTheme();
    var lang = frame.getAttribute('data-code-lang') || 'auto';
    return '<button class="tm-code-theme-btn tm-code-dd" type="button" title="选择代码框主题" aria-label="选择代码框主题" aria-haspopup="listbox" aria-expanded="false"><span class="tm-code-btn-label">' + esc(codeThemeLabel(theme)) + '</span><span class="tm-code-caret">▾</span></button>' +
      '<button class="tm-code-lang-btn tm-code-dd" type="button" title="选择代码格式" aria-label="选择代码格式" aria-haspopup="listbox" aria-expanded="false"><span class="tm-code-btn-label">' + esc(codeLangLabel(lang)) + '</span><span class="tm-code-caret">▾</span></button>' +
      '<button class="tm-code-copy-btn" type="button" title="复制代码">复制</button>' +
      '<button class="tm-code-style-btn" type="button" title="字体、字号与代码框设置">Aa</button>' +
      '<button class="tm-code-sel-btn" type="button" title="设置选中代码的字体、颜色、边框">选区</button>' +
      '<button class="tm-code-more-btn" type="button" title="更多代码框操作">⋯</button>';
  }
  function codeHeadHtml(frame) {
    return '<div class="tm-code-head" contenteditable="false"><div class="tm-code-meta"></div><div class="tm-code-tools">' + codeToolsHtml(frame) + '</div></div>';
  }
  function applyCodeFrameStyle(frame) {
    var font = frame.getAttribute('data-code-font') || 'mono';
    var rawSize = String(frame.getAttribute('data-code-size') || '14');
    var size = /^[0-9.]+$/.test(rawSize) ? rawSize + 'px' : rawSize;
    frame.style.setProperty('--tm-code-font', codeFontCss(font));
    frame.style.setProperty('--tm-code-size', size);
    var headFont = frame.getAttribute('data-code-head-font') || font;
    var headSize = frame.getAttribute('data-code-head-size') || '10.5px';
    frame.style.setProperty('--tm-code-head-font', codeFontCss(headFont));
    frame.style.setProperty('--tm-code-head-size', headSize);
    var hc = frame.getAttribute('data-code-head-color'), hb = frame.getAttribute('data-code-head-bg'), hbd = frame.getAttribute('data-code-head-border');
    if (hc) frame.style.setProperty('--tm-code-head-color', hc); else frame.style.removeProperty('--tm-code-head-color');
    if (hb) frame.style.setProperty('--tm-code-head-bg', hb); else frame.style.removeProperty('--tm-code-head-bg');
    if (hbd) frame.style.setProperty('--tm-code-head-border-custom', hbd); else frame.style.removeProperty('--tm-code-head-border-custom');
    var color = frame.getAttribute('data-code-color');
    var bg = frame.getAttribute('data-code-bg');
    if (color) frame.style.setProperty('--tm-code-text', color); else frame.style.removeProperty('--tm-code-text');
    if (bg) frame.style.setProperty('--tm-code-bg', bg); else frame.style.removeProperty('--tm-code-bg');
  }
  function metaValue(frame, token) {
    var text = codeRawText(frame);
    var lines = text ? text.split('\n').length : 0;
    var chars = text.length;
    var lang = resolveCodeLang(frame, text);
    var map = {
      '{created}': frame.getAttribute('data-code-created') || '-',
      '{modified}': frame.getAttribute('data-code-modified') || '-',
      '{category}': frame.getAttribute('data-code-category') || '代码',
      '{name}': frame.getAttribute('data-code-name') || '代码框',
      '{creator}': frame.getAttribute('data-code-creator') || '-',
      '{modifier}': frame.getAttribute('data-code-modifier') || '-',
      '{lines}': String(lines), '{chars}': String(chars),
      '{lang}': codeLangDisplay(frame) + (frame.getAttribute('data-code-lang') === 'auto' ? ' · 自动' : ''),
      '{theme}': codeThemeLabel(frame.getAttribute('data-code-theme'))
    };
    return map[String(token || '').trim()] != null ? map[String(token || '').trim()] : token;
  }
  function renderCodeFrame(frame) {
    if (!frame) return;
    ensureCodeFrameAttrs(frame);
    var body = codeBody(frame);
    if (body && !body.innerHTML.trim()) body.innerHTML = '<br>';
    var text = codeRawText(frame);
    var lines = text ? text.split('\n').length : 0;
    frame.setAttribute('data-code-lines', String(lines));
    frame.setAttribute('data-code-chars', String(text.length));
    var metaBox = frame.querySelector('.tm-code-meta');
    if (metaBox) {
      var rows = parseCodeMeta(frame);
      metaBox.innerHTML = rows.map(function (row) {
        var label = String(row.label || '').replace(/[<>&"]/g, '');
        var val = metaValue(frame, row.value);
        return '<div class="tm-code-meta-line"><span class="tm-code-meta-label">' + esc(label) + '</span><span class="tm-code-meta-value" title="' + esc(String(val)) + '">' + esc(String(val)) + '</span></div>';
      }).join('');
    }
    var theme = frame.getAttribute('data-code-theme') || 'paper';
    var lang = frame.getAttribute('data-code-lang') || 'auto';
    frame.setAttribute('data-code-picker-mode', getCodePickerMode());
    var ts = frame.querySelector('.tm-code-theme-sel'); if (ts) ts.value = theme;
    var ls = frame.querySelector('.tm-code-lang-sel'); if (ls) ls.value = lang;
    var tb = frame.querySelector('.tm-code-theme-btn .tm-code-btn-label'); if (tb) tb.textContent = codeThemeLabel(theme);
    updateCodeLangLabel(frame);
    applyCodeFrameStyle(frame);
    ensureCodeGutter(frame);
    requestAnimationFrame(function () { try { updateCodeGutter(frame); } catch (e) {} });
  }
  function refreshCodeMeta() { if (!state.tinymce) return; codeFrames().forEach(renderCodeFrame); }
  function resolveCodeLang(frame, text) {
    var chosen = (frame && frame.getAttribute('data-code-lang')) || 'auto';
    if (chosen && chosen !== 'auto') return chosen;
    return detectCodeLang(text || '');
  }
  function detectCodeLang(text) {
    var t = String(text || '').trim();
    if (!t) return 'plaintext';
    if (/^#!\s*\/?(usr\/)?bin\/(bash|sh)/.test(t) || /^\s*(\$|sudo)\s+\w+/m.test(t)) return 'bash';
    if (/^[\[{]/.test(t)) { try { JSON.parse(t); return 'json'; } catch (e) {} }
    if (/<([a-z][\w-]*)(\s[^>]*)?>/i.test(t) && /<\/[a-z][\w-]*>/i.test(t)) return 'html';
    if (/^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\b/im.test(t)) return 'sql';
    if (/^\s*([.#][\w-]+|[\w-]+\s*\{)[\s\S]*\{/m.test(t) && /:\s*[^;]+;/m.test(t)) return 'css';
    if (/(^|\n)\s*(def\s+\w+\s*\(|class\s+\w+[^\n]*:)/m.test(t) || /^\s*from\s+[\w.]+\s+import\s+/m.test(t) || /(^|\n)\s*print\s*\(/m.test(t) || /\b(None|True|False)\b/.test(t) || /(^|\n)\s*(elif|else)\s*:/m.test(t) || /(^|\n)\s*for\s+\w+\s+in\s+[^\n]+:/m.test(t) || /^#!.*\bpython\b/.test(t)) return 'python';
    if (/(^|\n)\s*(public|private|protected)\s+(static\s+)?(class|void|int|String)\b/.test(t) || /System\.out\.println/.test(t)) return 'java';
    if (/(^|\n)\s*package\s+main\b/.test(t) || /func\s+\w+\s*\(/.test(t)) return 'go';
    if (/(^|\n)\s*fn\s+\w+\s*\(/.test(t) || /println!\(/.test(t)) return 'rust';
    if (/#include\s*<|(^|\n)\s*(int|void)\s+main\s*\(/.test(t)) return 'cpp';
    if (/(^|\n)\s*class\s+\w+\s*[:{]/m.test(t) && /def\s+\w+/.test(t)) return 'ruby';
    if (/^\s*<\?php/.test(t)) return 'php';
    if (/^\s*import\s+.*\bfrom\b/m.test(t) && /(interface|type|:)/.test(t)) return 'typescript';
    if (/^\s*[-\w]+\s*:\s*.+$/m.test(t) && !/[;{}]/.test(t)) return 'yaml';
    if (/^\s*(const|let|var|function|class)\b/m.test(t) || /=>|console\.(log|error)/.test(t) || /^\s*\/\//m.test(t)) return 'javascript';
    if (/^\s*#\s+/m.test(t)) return 'markdown';
    if (/^\s*FROM\s+\w+/im.test(t) && /RUN\s+/m.test(t)) return 'dockerfile';
    return 'plaintext';
  }
  function codeNativeSelection(body) {
    if (!body) return null;
    try {
      var doc = body.ownerDocument, s = doc.getSelection();
      if (!s || !s.rangeCount) return null;
      var r = s.getRangeAt(0);
      if (!body.contains(r.startContainer)) return null;
      var o = codeRangeOffsets(body, r);
      return o ? { range: r, start: o.start, end: o.end, collapsed: r.collapsed } : null;
    } catch (e) { return null; }
  }
  function setCodeNativeCaret(body, start, end, selectAll) {
    if (!body) return;
    try {
      var doc = body.ownerDocument, r = codeRangeFromOffsets(body, start, end || start);
      if (!r) return;
      if (selectAll) { r.selectNodeContents(body); }
      var s = doc.getSelection(); s.removeAllRanges(); s.addRange(r);
    } catch (e) {}
  }
  function codeTextOffset(code) {
    if (!state.tinymce || !code) return null;
    var sel = state.tinymce.selection.getRng();
    if (!code.contains(sel.startContainer)) return null;
    try { return codeOffsetAtDomPoint(code, codeModel(code), sel.startContainer, sel.startOffset); } catch (e) { return null; }
  }
  function setCodeCaret(code, offset) {
    if (!state.tinymce || !code) return;
    var r = codeRangeFromOffsets(code, offset, offset);
    if (r) { try { r.collapse(true); } catch (e) {} state.tinymce.selection.setRng(r); }
    else { var rr = state.tinymce.getDoc().createRange(); rr.selectNodeContents(code); rr.collapse(false); state.tinymce.selection.setRng(rr); }
  }
  function highlightCodeFrame(frame, keepCaret) {
    if (!frame || !window.Prism) return;
    var code = codeBody(frame); if (!code) return;
    var active = false, offset = null, fullSelect = false;
    var selectedText = '';
    var nativeSel = codeNativeSelection(code);
    try {
      var selRng = state.tinymce.selection.getRng();
      active = !!(state.tinymce && selRng.startContainer && code.contains(selRng.startContainer));
      if (active) selectedText = state.tinymce.selection.getContent({format:'text'}) || '';
      if (nativeSel) { active = true; selectedText = nativeSel.range.toString(); }
    } catch (e) {}
    var text = codeRawText(frame);
    if (!text) {
      code.innerHTML = '<br>';
      frame.setAttribute('data-code-detected', 'plaintext');
      setCodeBodyLang(frame, 'plaintext');
      updateCodeLangLabel(frame);
      frame.__lastCodeText = '';
      applyCodeStyles(frame);
      updateCodeGutter(frame);
      if (keepCaret && active) {
        try { var er = state.tinymce.getDoc().createRange(); er.setStart(code, 0); er.collapse(true); state.tinymce.selection.setRng(er); setCodeNativeCaret(code, 0, 0); } catch (e) {}
      }
      return;
    }
    if (keepCaret && active) {
      var _ct = frame.__caretTarget;
      offset = (_ct != null) ? Number(_ct) : (nativeSel ? nativeSel.start : codeTextOffset(code));
      frame.__caretTarget = null;
      fullSelect = !!(nativeSel ? (!nativeSel.collapsed && selectedText === text && text.length > 0) : (!state.tinymce.selection.getRng().collapsed && selectedText === text && text.length > 0));
    }
    var lang = resolveCodeLang(frame, text);
    frame.setAttribute('data-code-detected', lang);
    updateCodeLangLabel(frame);
    var alias = CODE_PRISM[lang] || '';
    var grammar = alias && window.Prism.languages ? window.Prism.languages[alias] : null;
    if (!grammar) { code.textContent = text; setCodeBodyLang(frame, lang || 'plaintext'); frame.__lastCodeText = text; applyCodeStyles(frame); updateCodeGutter(frame); return; }
    var html = window.Prism.highlight(text, grammar, alias);
    code.innerHTML = html || '';
    setCodeBodyLang(frame, alias);
    frame.__lastCodeText = text;
    applyCodeStyles(frame);
    updateCodeGutter(frame);
    if (keepCaret && active) {
      try {
        if (fullSelect) { var rr = state.tinymce.getDoc().createRange(); rr.selectNodeContents(code); state.tinymce.selection.setRng(rr); setCodeNativeCaret(code, 0, text.length, true); }
        else if (offset != null) { setCodeCaret(code, offset); setCodeNativeCaret(code, offset, offset); }
      } catch (e) {}
    }
  }
  function frameFromSelection() {
    if (!state.tinymce) return null;
    try { return state.tinymce.dom.getParent(state.tinymce.selection.getNode(), '.tm-code-frame'); } catch (e) { return null; }
  }
  function scheduleCodeHighlight() {
    clearTimeout(codeHighlightTimer);
    codeHighlightTimer = setTimeout(function () {
      if (!state.tinymce || codeComposing) return;
      var frame = frameFromSelection();
      if (frame) highlightCodeFrame(frame, true);
    }, 180);
  }
  function markCodeModified(frame) { if (frame) { frame.setAttribute('data-code-modified', nowCodeTime()); if (state.user && state.user.login) frame.setAttribute('data-code-modifier', state.user.login); } }
  function studioPreLang(pre) {
    var code = pre.querySelector('code');
    var classes = [String((code && code.className) || ''), String(pre.className || '')];
    var parent = pre.parentElement;
    while (parent && classes.length < 5) {
      classes.push(String(parent.className || ''));
      parent = parent.parentElement;
    }
    for (var i = 0; i < classes.length; i++) {
      var m = classes[i].match(/(?:^|\s)language-([a-z0-9+#._-]+)/i);
      if (m) {
        var lang = m[1].toLowerCase();
        if (lang === 'sh') lang = 'bash';
        if (lang === 'text') lang = 'plaintext';
        if (CODE_PRISM[lang] || lang === 'plaintext') return lang;
        return lang;
      }
    }
    return 'plaintext';
  }
  function upgradeLegacyCodeBlocks() {
    if (!state.tinymce) return;
    var map = { ink:'slate', sunset:'ember', night:'navy', paper:'paper', ocean:'ocean', forest:'forest', sakura:'sakura', mint:'mint', sand:'sand', graphite:'graphite' };
    var index = 0;
    state.tinymce.dom.select('pre').forEach(function (pre) {
      if (pre.closest('.tm-code-frame')) return;
      index++;
      var legacy = pre.classList.contains('tm-code');
      var text = pre.innerText || pre.textContent || '';
      var theme = legacy ? (map[pre.getAttribute('data-theme')] || getCodeDefaultTheme()) : getCodeDefaultTheme();
      var name = legacy ? (pre.getAttribute('data-name') || '代码框') : ('代码框 ' + index);
      var created = legacy ? (pre.getAttribute('data-created') || nowCodeTime()) : nowCodeTime();
      var lang = legacy ? (pre.getAttribute('data-lang') || 'auto') : studioPreLang(pre);
      var frame = state.tinymce.getDoc().createElement('div');
      frame.className = 'tm-code-frame';
      frame.setAttribute('data-code-theme', theme);
      frame.setAttribute('data-code-lang', lang);
      frame.setAttribute('data-code-name', name);
      frame.setAttribute('data-code-category', '代码');
      frame.setAttribute('data-code-created', created);
      frame.setAttribute('data-code-meta', JSON.stringify(codeDefaultMeta()));
      frame.innerHTML = codeHeadHtml(frame) + '<pre class="tm-code-body" spellcheck="false"><br></pre>';
      var bodyEl = frame.querySelector('.tm-code-body'); if (bodyEl) { bodyEl.textContent = text.replace(/\n+$/, ''); if (!text) bodyEl.innerHTML = '<br>'; }
      pre.parentNode.replaceChild(frame, pre);
      prepareCodeFrame(frame);
    });
  }

  function decorateCodeFrames() {
    if (!state.tinymce) return;
    upgradeLegacyCodeBlocks();
    codeFrames().forEach(function (frame) {
      ensureCodeFrameAttrs(frame);
      if (!frame.querySelector('.tm-code-head')) frame.insertAdjacentHTML('afterbegin', codeHeadHtml(frame));
      else if (!frame.querySelector('.tm-code-dd')) { var oldTools = frame.querySelector('.tm-code-tools'); if (oldTools) oldTools.innerHTML = codeToolsHtml(frame); }
      ensureCodeBody(frame);
      prepareCodeFrame(frame);
      var legacyCode = frame.querySelector('pre.tm-code-body code');
      if (legacyCode) { var bodyEl = frame.querySelector('pre.tm-code-body'); bodyEl.textContent = legacyCode.innerText || legacyCode.textContent || ''; }
      renderCodeFrame(frame);
      highlightCodeFrame(frame);
    });
  }
  function selectCodeFrame(frame) {
    if (!state.tinymce || !frame) return;
    clearCodeFrameSelection();
    state.selectedCodeFrame = frame;
    try { frame.classList.add('is-selected'); } catch (e) {}
    try { var r = state.tinymce.getDoc().createRange(); r.selectNode(frame); state.tinymce.selection.setRng(r); state.tinymce.focus(); } catch (e) {
      try { state.tinymce.selection.select(frame, true); state.tinymce.focus(); } catch (e2) {}
    }
  }
  function applyCodeTheme(frame, id) { if (!frame) return; frame.setAttribute('data-code-theme', id || 'paper'); renderCodeFrame(frame); markCodeModified(frame); setDirty(true); }
  function applyCodeLanguage(frame, id) { if (!frame) return; frame.setAttribute('data-code-lang', id || 'auto'); setCodeBodyLang(frame, CODE_PRISM[id] || 'plaintext'); highlightCodeFrame(frame); renderCodeFrame(frame); markCodeModified(frame); setDirty(true); }
  function copyCodeFrame(frame) {
    var text = codeRawText(frame);
    copyText(text, frame.querySelector('.tm-code-copy-btn'), null);
    var btn = frame.querySelector('.tm-code-copy-btn');
    if (btn) { btn.textContent = '已复制'; btn.classList.add('is-copied'); setTimeout(function(){ btn.textContent='复制'; btn.classList.remove('is-copied'); }, 1400); }
  }
  function codeThemeSwatchHtml(id) {
    var c = CODE_THEME_SWATCH[id] || CODE_THEME_SWATCH.paper;
    return '<span class="tm-code-theme-preview" style="background:' + c[0] + ';color:' + c[1] + '"><span class="tm-code-theme-bar" style="background:' + c[2] + '"></span><b>Aa</b><i>def</i></span>';
  }
  function syncThemePicker(active) {
    Array.prototype.forEach.call(document.querySelectorAll('[data-code-theme-pick]'), function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-code-theme-pick') === active);
    });
  }
  function openCodeThemePicker(frame) {
    if (!frame) return;
    var active = frame.getAttribute('data-code-theme') || 'paper';
    var html = '<p class="code-picker-lead">深色调色板按 One Dark Pro、GitHub Dark、Nord、Tokyo Night、Dracula、Gruvbox、Catppuccin、Night Owl 校准，并用 WCAG AA 对比度检查。点选立即预览。</p>';
    ['浅色','深色'].forEach(function (kind) {
      html += '<div class="code-picker-group"><h4>' + kind + '主题</h4><div class="code-theme-grid">';
      CODE_THEMES.forEach(function (t) {
        if (t[2] !== kind) return;
        var base = CODE_THEME_BASE[t[0]] || '';
        html += '<button type="button" class="code-theme-card' + (t[0] === active ? ' is-active' : '') + '" data-code-theme-pick="' + t[0] + '">' + codeThemeSwatchHtml(t[0]) + '<span class="code-theme-name"><b>' + esc(t[1]) + '</b><small>' + esc(kind + (base ? ' · ' + base : '')) + '</small></span><span class="code-pick-check">✓</span></button>';
      });
      html += '</div></div>';
    });
    html += '<div class="panel-actions"><button class="btn ghost" id="code-theme-all" type="button">应用到全部代码框</button><button class="btn primary" id="code-picker-done" type="button">完成</button></div>';
    openEdSheet('代码框主题', html);
    var body = $('#ed-sheet-body');
    body.addEventListener('click', function (e) {
      var pick = e.target.closest('[data-code-theme-pick]');
      if (pick) { var id = pick.getAttribute('data-code-theme-pick'); applyCodeTheme(frame, id); syncThemePicker(id); return; }
      if (e.target.closest('#code-theme-all')) { codeFrames().forEach(function (f) { f.setAttribute('data-code-theme', active); renderCodeFrame(f); }); setDirty(true); toast('主题已应用到全部代码框'); return; }
      if (e.target.closest('#code-picker-done')) closeEdSheet();
    });
  }
  function getRecentCodeLangs() {
    try { var a = JSON.parse(localStorage.getItem('studio_code_recent_langs') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function pushRecentCodeLang(id) {
    if (!id || id === 'auto') return;
    var a = getRecentCodeLangs().filter(function (x) { return x !== id; });
    a.unshift(id); a = a.slice(0, 6);
    try { safeStore('studio_code_recent_langs', JSON.stringify(a)); } catch (e) {}
  }
  function openCodeLangPicker(frame) {
    if (!frame) return;
    var active = frame.getAttribute('data-code-lang') || 'auto';
    var order = codeLangOrder();
    var recent = getRecentCodeLangs();
    var html = '<p class="code-picker-lead">按名称搜索，或直接点选。自动识别会读取代码内容判断语言。</p>' +
      '<input id="code-lang-search" class="code-picker-search" type="search" placeholder="搜索语言，例如 Python、Go、SQL…" autocomplete="off">' +
      '<div class="code-lang-list" id="code-lang-list">';
    html += '<button type="button" class="code-lang-option' + (active === 'auto' ? ' is-active' : '') + '" data-code-lang-pick="auto" data-code-lang-label="自动识别"><b>自动识别</b><small>根据代码内容判断</small><span class="code-pick-check">✓</span></button>';
    if (recent.length) {
      html += '<div class="code-lang-group">最近使用</div>';
      recent.forEach(function (id) {
        var lab = codeLangLabel(id);
        html += '<button type="button" class="code-lang-option' + (active === id ? ' is-active' : '') + '" data-code-lang-pick="' + id + '" data-code-lang-label="' + esc(lab) + '"><b>' + esc(lab) + '</b><small>' + id + '</small><span class="code-pick-check">✓</span></button>';
      });
    }
    html += '<div class="code-lang-group">全部语言</div>';
    var seen = {};
    order.forEach(function (id) {
      if (seen[id]) return; seen[id] = 1;
      var lab = codeLangLabel(id);
      html += '<button type="button" class="code-lang-option' + (active === id ? ' is-active' : '') + '" data-code-lang-pick="' + id + '" data-code-lang-label="' + esc(lab) + '"><b>' + esc(lab) + '</b><small>' + id + '</small><span class="code-pick-check">✓</span></button>';
    });
    html += '</div></div><div class="panel-actions"><button class="btn ghost" id="code-lang-all" type="button">应用到全部代码框</button><button class="btn primary" id="code-picker-done" type="button">完成</button></div>';
    openEdSheet('代码框格式', html);
    var body = $('#ed-sheet-body');
    var search = $('#code-lang-search');
    if (search) search.addEventListener('input', function () {
      var q = String(this.value || '').trim().toLowerCase();
      Array.prototype.forEach.call(body.querySelectorAll('[data-code-lang-pick]'), function (b) {
        var hit = !q || String(b.getAttribute('data-code-lang-label') || '').toLowerCase().indexOf(q) >= 0 || String(b.getAttribute('data-code-lang-pick') || '').toLowerCase().indexOf(q) >= 0;
        b.hidden = !hit;
      });
      Array.prototype.forEach.call(body.querySelectorAll('.code-lang-group'), function (g) { g.hidden = !!q; });
    });
    function sync() { Array.prototype.forEach.call(body.querySelectorAll('[data-code-lang-pick]'), function (b) { b.classList.toggle('is-active', b.getAttribute('data-code-lang-pick') === active); }); }
    body.addEventListener('click', function (e) {
      var pick = e.target.closest('[data-code-lang-pick]');
      if (pick) {
        active = pick.getAttribute('data-code-lang-pick');
        applyCodeLanguage(frame, active); pushRecentCodeLang(active); sync();
        toast('代码格式：' + codeLangLabel(active));
        return;
      }
      if (e.target.closest('#code-lang-all')) { codeFrames().forEach(function (f) { f.setAttribute('data-code-lang', active); renderCodeFrame(f); highlightCodeFrame(f); }); setDirty(true); toast('格式已应用到全部代码框'); return; }
      if (e.target.closest('#code-picker-done')) closeEdSheet();
    });
  }
  function codePrefaceEl(frame) {
    var prev = frame ? frame.previousElementSibling : null;
    return prev && prev.classList && prev.classList.contains('tm-code-preface') ? prev : null;
  }
  function getCodePreface(frame) { var p = codePrefaceEl(frame); return p ? (p.innerText || p.textContent || '') : ''; }
  function setCodePreface(frame, text) {
    if (!frame || !state.tinymce) return;
    text = String(text == null ? '' : text).trim();
    var prev = codePrefaceEl(frame);
    if (!text) { if (prev) prev.parentNode.removeChild(prev); return; }
    if (!prev) {
      prev = state.tinymce.getDoc().createElement('p');
      prev.className = 'tm-code-preface';
      frame.parentNode.insertBefore(prev, frame);
    }
    prev.textContent = text;
  }
  function focusParagraphBeforeCode(frame) {
    if (!frame || !state.tinymce) return;
    var ed = state.tinymce, doc = ed.getDoc(), prev = frame.previousElementSibling;
    if (!prev || !/^(P|DIV)$/i.test(prev.tagName) || prev.classList.contains('tm-code-frame')) {
      prev = doc.createElement('p'); prev.className = 'tm-code-preface'; prev.innerHTML = '<br>';
      frame.parentNode.insertBefore(prev, frame);
    }
    var r = doc.createRange(); r.selectNodeContents(prev); r.collapse(false); ed.selection.setRng(r); ed.focus();
  }
  function focusParagraphAfterCode(frame) {
    if (!frame || !state.tinymce) return;
    var ed = state.tinymce, doc = ed.getDoc(), next = frame.nextElementSibling;
    if (!next || !/^(P|DIV)$/i.test(next.tagName) || next.classList.contains('tm-code-frame')) {
      next = doc.createElement('p'); next.innerHTML = '<br>'; frame.parentNode.insertBefore(next, frame.nextSibling);
    }
    var r = doc.createRange(); r.setStart(next, 0); r.collapse(true); ed.selection.setRng(r); ed.focus();
  }
  function downloadCodeFrame(frame) {
    if (!frame) return;
    var text = codeRawText(frame);
    var lang = resolveCodeLang(frame, text);
    var extMap = { python:'py', javascript:'js', typescript:'ts', jsx:'jsx', tsx:'tsx', html:'html', css:'css', scss:'scss', json:'json', yaml:'yaml', markdown:'md', bash:'sh', shell:'sh', sql:'sql', java:'java', kotlin:'kt', go:'go', rust:'rs', c:'c', cpp:'cpp', csharp:'cs', php:'php', ruby:'rb', swift:'swift', dart:'dart', graphql:'graphql', dockerfile:'Dockerfile', nginx:'nginx.conf', ini:'ini', toml:'toml', xml:'xml', powershell:'ps1', objectivec:'m', scala:'scala', r:'r', lua:'lua', matlab:'m' };
    var ext = extMap[lang] || 'txt';
    var name = String(frame.getAttribute('data-code-name') || '代码框').replace(/[\\/:*?"<>|]+/g, '-');
    downloadBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), name + '.' + ext);
    toast('代码已下载');
  }
  function duplicateCodeFrame(frame) {
    if (!frame || !state.tinymce) return;
    var clone = frame.cloneNode(true);
    clone.classList.remove('is-selected');
    clone.setAttribute('data-code-name', (frame.getAttribute('data-code-name') || '代码框') + ' 副本');
    clone.setAttribute('data-code-created', nowCodeTime());
    clone.setAttribute('data-code-modified', '');
    frame.parentNode.insertBefore(clone, frame.nextSibling);
    decorateCodeFrames();
    prepareCodeFrame(clone);
    setDirty(true);
    toast('已复制代码框');
  }
  function moveCodeFrame(frame, dir) {
    if (!frame) return;
    var p = frame.parentNode;
    if (dir < 0) {
      var prev = frame.previousElementSibling;
      if (prev) { p.insertBefore(frame, prev); setDirty(true); refreshCodeMeta(); }
    } else {
      var next = frame.nextElementSibling;
      if (next) { p.insertBefore(next, frame); setDirty(true); refreshCodeMeta(); }
    }
  }
  function resetCodeFrame(frame) {
    if (!frame) return;
    frame.setAttribute('data-code-theme', getCodeDefaultTheme());
    frame.setAttribute('data-code-lang', 'auto');
    frame.setAttribute('data-code-font', 'mono');
    frame.setAttribute('data-code-size', '14');
    frame.setAttribute('data-code-wrap', 'wrap');
    frame.setAttribute('data-code-line-numbers', '1');
    frame.setAttribute('data-code-auto-indent', '1');
    frame.setAttribute('data-code-indent', 'space');
    frame.setAttribute('data-code-indent-width', '2');
    frame.setAttribute('data-code-cols', '2');
    frame.setAttribute('data-code-density', 'normal');
    frame.removeAttribute('data-code-styles');
    frame.removeAttribute('data-code-collapsed');
    frame.removeAttribute('data-code-compact');
    frame.removeAttribute('data-code-color');
    frame.removeAttribute('data-code-bg');
    frame.setAttribute('data-code-meta', JSON.stringify(codeDefaultMeta()));
    markCodeModified(frame);
    renderCodeFrame(frame); highlightCodeFrame(frame); setDirty(true);
  }
  var codeMorePopEl = null, codeMoreCleanup = null;
  function closeCodeMorePopover() {
    if (codeMoreCleanup) { try { codeMoreCleanup(); } catch (e) {} codeMoreCleanup = null; }
    if (codeMorePopEl && codeMorePopEl.parentNode) codeMorePopEl.parentNode.removeChild(codeMorePopEl);
    codeMorePopEl = null;
  }
  function codeSelectionSummary(frame) {
    var offs = (state.codeSavedSelection && state.codeSavedSelection.frame === frame) ? state.codeSavedSelection.ranges : codeFrameSelectionOffsets(frame);
    if (!offs || !offs.length) return null;
    var text = codeRawText(frame), lines = 0;
    offs.forEach(function (r) { lines += Math.max(1, text.slice(r.start, r.end).split('\n').length); });
    return { ranges: offs, lines: lines };
  }
  function openCodeMorePopover(btn, frame) {
    closeCodeMorePopover();
    if (!btn || !frame) return;
    rememberCodeSelection(frame);
    var sel = codeSelectionSummary(frame);
    var wrap = frame.getAttribute('data-code-wrap') !== 'nowrap';
    var collapsed = frame.getAttribute('data-code-collapsed') === '1';
    var ln = frame.getAttribute('data-code-line-numbers') !== '0';
    var title = frame.getAttribute('data-code-title') !== '0';
    var pop = document.createElement('div');
    pop.className = 'code-more-pop';
    pop.setAttribute('role', 'menu');
    pop.innerHTML = '<div class="cmp-head"><b>更多代码框功能</b><small>点按立即执行</small></div>' +
      '<div class="cmp-grid">' +
      (sel ? '<button type="button" class="cmp-item cmp-wide" data-cmp="selection"><b>✦ 格式选区</b><small>已选 ' + sel.lines + ' 行，可设字体/颜色/背景/边框/中划线等</small></button>' : '') +
      '<button type="button" class="cmp-item" data-cmp="layout"><b>▦ 标题与布局</b><small>字段、列数、宽窄、画布</small></button>' +
      '<button type="button" class="cmp-item" data-cmp="style"><b>Aa 字体与颜色</b><small>整块字体、字号、配色</small></button>' +
      '<button type="button" class="cmp-item" data-cmp="after"><b>＋ 后加段落</b><small>继续写说明</small></button>' +
      '<button type="button" class="cmp-item" data-cmp="duplicate"><b>⧉ 复制代码框</b><small>保留全部样式</small></button>' +
      '<button type="button" class="cmp-item" data-cmp="download"><b>↓ 下载代码</b><small>按语言导出</small></button>' +
      '<button type="button" class="cmp-item' + (title ? ' is-on' : '') + '" data-cmp="title"><b>☰ 标题信息：' + (title ? '显示' : '隐藏') + '</b><small>只留代码与工具</small></button>' +
      '<button type="button" class="cmp-item' + (ln ? ' is-on' : '') + '" data-cmp="lines"><b># 行号：' + (ln ? '开启' : '关闭') + '</b><small>随字号自动对齐</small></button>' +
      '<button type="button" class="cmp-item' + (wrap ? ' is-on' : '') + '" data-cmp="wrap"><b>↔ 自动换行：' + (wrap ? '开启' : '关闭') + '</b><small>关闭后横向滚动</small></button>' +
      '<button type="button" class="cmp-item' + (collapsed ? ' is-on' : '') + '" data-cmp="collapse"><b>⌃ 折叠代码：' + (collapsed ? '已折叠' : '未折叠') + '</b><small>限制高度</small></button>' +
      '<button type="button" class="cmp-item" data-cmp="sync"><b>⇄ 样式同步全文</b><small>不改变格式</small></button>' +
      '<button type="button" class="cmp-item" data-cmp="sync-lang"><b>⇄ 样式+格式同步全文</b><small>统一整篇文章</small></button>' +
      '<button type="button" class="cmp-item" data-cmp="hide-heads"><b>▭ 隐藏全文标题栏</b><small>只展示代码</small></button>' +
      '<button type="button" class="cmp-item" data-cmp="up"><b>↑ 上移</b><small>交换位置</small></button>' +
      '<button type="button" class="cmp-item" data-cmp="down"><b>↓ 下移</b><small>交换位置</small></button>' +
      '<button type="button" class="cmp-item" data-cmp="manager"><b>☰ 批量选择</b><small>统一设置</small></button>' +
      '<button type="button" class="cmp-item cmp-danger" data-cmp="reset"><b>↺ 重置样式</b><small>恢复默认</small></button>' +
      '</div>';
    document.body.appendChild(pop);
    var iframe = state.tinymce && state.tinymce.getContainer().querySelector('iframe');
    var ir = iframe ? iframe.getBoundingClientRect() : { left: 0, top: 0 };
    var br = btn.getBoundingClientRect();
    var w = Math.min(300, Math.max(220, window.innerWidth - 20));
    pop.style.width = w + 'px';
    var left = Math.max(8, Math.min(ir.left + br.right - w, window.innerWidth - w - 8));
    var top = ir.top + br.bottom + 6;
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
    var maxH = Math.min(520, Math.floor(window.innerHeight * 0.7));
    pop.style.maxHeight = maxH + 'px';
    var mh = pop.offsetHeight;
    if (top + mh > window.innerHeight - 8) top = Math.max(8, ir.top + br.top - 6 - mh);
    pop.style.top = top + 'px';
    function outside(e) { if (!pop.contains(e.target) && e.target !== btn) closeCodeMorePopover(); }
    function onKey(e) { if (e.key === 'Escape') { closeCodeMorePopover(); try { state.tinymce.focus(); } catch (err) {} } }
    var iframeDoc = null, iframeWin = null;
    try { iframeDoc = state.tinymce.getDoc(); iframeWin = state.tinymce.getWin(); iframeDoc.addEventListener('pointerdown', closeCodeMorePopover, true); iframeWin.addEventListener('scroll', closeCodeMorePopover, true); } catch (e) {}
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', onKey, true);
    function onWindowScroll(e) { if (pop.contains(e.target)) return; closeCodeMorePopover(); }
    window.addEventListener('scroll', onWindowScroll, true);
    window.addEventListener('resize', closeCodeMorePopover);
    codeMoreCleanup = function () {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onWindowScroll, true);
      window.removeEventListener('resize', closeCodeMorePopover);
      try { if (iframeDoc) iframeDoc.removeEventListener('pointerdown', closeCodeMorePopover, true); } catch (e) {}
      try { if (iframeWin) iframeWin.removeEventListener('scroll', closeCodeMorePopover, true); } catch (e) {}
    };
    codeMorePopEl = pop;
    pop.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    pop.addEventListener('click', function (e) {
      var b = e.target.closest('[data-cmp]'); if (!b) return;
      var act = b.getAttribute('data-cmp');
      closeCodeMorePopover();
      if (act === 'selection') { openCodeSelectionPanel(frame); return; }
      if (act === 'layout') { openCodeLayoutPanel(frame); return; }
      if (act === 'style') { openCodePanel(frame); return; }
      if (act === 'after') { focusParagraphAfterCode(frame); return; }
      if (act === 'duplicate') { duplicateCodeFrame(frame); return; }
      if (act === 'download') { downloadCodeFrame(frame); return; }
      if (act === 'title') { toggleCodeTitle(frame); return; }
      if (act === 'lines') { frame.setAttribute('data-code-line-numbers', ln ? '0' : '1'); updateCodeGutter(frame); setDirty(true); return; }
      if (act === 'wrap') { frame.setAttribute('data-code-wrap', wrap ? 'nowrap' : 'wrap'); updateCodeGutter(frame); setDirty(true); return; }
      if (act === 'collapse') { if (collapsed) frame.removeAttribute('data-code-collapsed'); else frame.setAttribute('data-code-collapsed', '1'); updateCodeGutter(frame); setDirty(true); return; }
      if (act === 'up') { moveCodeFrame(frame, -1); return; }
      if (act === 'down') { moveCodeFrame(frame, 1); return; }
      if (act === 'manager') { openCodeManager(); return; }
      if (act === 'sync') { syncCodeStyle(frame, false); return; }
      if (act === 'sync-lang') { syncCodeStyle(frame, true); return; }
      if (act === 'hide-heads') { codeFrames().forEach(function (f) { f.setAttribute('data-code-title', '0'); renderCodeFrame(f); }); setDirty(true); toast('已隐藏全文代码块标题栏'); return; }
      if (act === 'reset') { resetCodeFrame(frame); toast('代码框样式已重置'); return; }
    });
  }
  function toggleCodeTitle(frame) {
    if (!frame) return;
    frame.setAttribute('data-code-title', frame.getAttribute('data-code-title') === '0' ? '1' : '0');
    renderCodeFrame(frame); markCodeModified(frame); setDirty(true);
  }
  function syncCodeStyle(frame, withLang) {
    if (!frame) return;
    var keys = ['data-code-theme','data-code-font','data-code-size','data-code-color','data-code-bg','data-code-wrap','data-code-line-numbers','data-code-auto-indent','data-code-indent','data-code-indent-width','data-code-cols','data-code-density','data-code-head-font','data-code-head-size','data-code-head-color','data-code-head-bg','data-code-head-border'];
    if (withLang) keys.push('data-code-lang');
    codeFrames().forEach(function (f) {
      keys.forEach(function (k) { if (frame.hasAttribute(k)) f.setAttribute(k, frame.getAttribute(k)); else f.removeAttribute(k); });
      renderCodeFrame(f); highlightCodeFrame(f);
    });
    setDirty(true); toast(withLang ? '样式与格式已同步到全文' : '样式已同步到全文');
  }
  function openCodeMoreSheet(frame) {
    if (!frame) return;
    var wrap = frame.getAttribute('data-code-wrap') !== 'nowrap';
    var collapsed = frame.getAttribute('data-code-collapsed') === '1';
    var pickMode = getCodePickerMode();
    var defaultTheme = getCodeDefaultTheme();
    var themeOpts = CODE_THEMES.map(function (t) { return '<option value="' + t[0] + '"' + (t[0] === defaultTheme ? ' selected' : '') + '>' + esc(t[1]) + ' · ' + esc(t[2]) + '</option>'; }).join('');
    var html = '<div class="code-picker-mode-config"><div><b>主题 / 格式选择方式</b><small>默认直接下拉；需要大面板预览时切换弹窗</small></div><div class="code-picker-mode-btns"><button type="button" class="' + (pickMode === 'select' ? 'is-active' : '') + '" data-code-picker-choice="select">直接下拉</button><button type="button" class="' + (pickMode === 'sheet' ? 'is-active' : '') + '" data-code-picker-choice="sheet">弹出面板</button></div></div>' +
      '<div class="code-default-theme-config"><label for="code-default-theme">新建代码框默认主题</label><select id="code-default-theme">' + themeOpts + '</select></div>' +
      '<div class="code-more-grid">' +
      '<button type="button" class="code-more-item" data-code-more="after"><b>＋ 在代码框后添加段落</b><small>继续写解释或结论</small></button>' +
      '<button type="button" class="code-more-item" data-code-more="duplicate"><b>⧉ 复制代码框</b><small>保留主题、格式、信息行</small></button>' +
      '<button type="button" class="code-more-item" data-code-more="download"><b>↓ 下载代码</b><small>按语言导出源文件</small></button>' +
      '<button type="button" class="code-more-item' + (frame.getAttribute('data-code-compact') === '1' ? ' is-on' : '') + '" data-code-more="compact"><b>▤ 信息行：' + (frame.getAttribute('data-code-compact') === '1' ? '已隐藏' : '已显示') + '</b><small>桌面端可隐藏信息头，只留代码和工具</small></button>' +
      '<button type="button" class="code-more-item' + (wrap ? ' is-on' : '') + '" data-code-more="wrap"><b>↔ 自动换行：' + (wrap ? '已开' : '已关') + '</b><small>关闭后长代码横向滚动</small></button>' +
      '<button type="button" class="code-more-item' + (collapsed ? ' is-on' : '') + '" data-code-more="collapse"><b>⌃ 折叠长代码：' + (collapsed ? '已折叠' : '未折叠') + '</b><small>限制高度，适合长片段</small></button>' +
      '<button type="button" class="code-more-item" data-code-more="up"><b>↑ 上移代码框</b><small>与上一块交换位置</small></button>' +
      '<button type="button" class="code-more-item" data-code-more="down"><b>↓ 下移代码框</b><small>与下一块交换位置</small></button>' +
      '<button type="button" class="code-more-item" data-code-more="all"><b>✦ 主题/格式应用到全部</b><small>统一本文代码框</small></button>' +
      '<button type="button" class="code-more-item" data-code-more="manager"><b>☰ 批量选择代码框</b><small>勾选后统一设置</small></button>' +
      '<button type="button" class="code-more-item" data-code-more="panel"><b>Aa 字体、颜色与信息行</b><small>打开完整设置</small></button>' +
      '<button type="button" class="code-more-item" data-code-more="reset"><b>↺ 重置代码框样式</b><small>主题/格式/字体/颜色恢复默认</small></button>' +
      '</div><div class="panel-actions"><button class="btn ghost" id="code-more-done" type="button">完成</button></div>';
    openEdSheet('代码框工具', html);
    var defaultThemeSel = $('#code-default-theme');
    if (defaultThemeSel) {
      defaultThemeSel.value = getCodeDefaultTheme();
      defaultThemeSel.addEventListener('change', function () {
        var v = this.value;
        if (!CODE_THEMES.some(function (t) { return t[0] === v; })) v = 'paper';
        try { safeStore('studio_code_default_theme', v); } catch (e) {}
        toast('新建代码框默认主题：' + codeThemeLabel(v));
      });
    }
    var body = $('#ed-sheet-body');
    body.addEventListener('click', function (e) {
      if (e.target.closest('#code-more-done')) { closeEdSheet(); return; }
      var pickChoice = e.target.closest('[data-code-picker-choice]');
      if (pickChoice) {
        var nextMode = pickChoice.getAttribute('data-code-picker-choice');
        setCodePickerMode(nextMode);
        openCodeMoreSheet(frame);
        toast(nextMode === 'select' ? '已切换为直接下拉' : '已切换为弹出面板');
        return;
      }
      var b = e.target.closest('[data-code-more]'); if (!b) return;
      var act = b.getAttribute('data-code-more');
      if (act === 'after') { closeEdSheet(); focusParagraphAfterCode(frame); return; }
      if (act === 'duplicate') { closeEdSheet(); duplicateCodeFrame(frame); return; }
      if (act === 'download') { closeEdSheet(); downloadCodeFrame(frame); return; }
      if (act === 'compact') { if (frame.getAttribute('data-code-compact') === '1') frame.removeAttribute('data-code-compact'); else frame.setAttribute('data-code-compact', '1'); setDirty(true); openCodeMoreSheet(frame); return; }
      if (act === 'wrap') { frame.setAttribute('data-code-wrap', wrap ? 'nowrap' : 'wrap'); setDirty(true); openCodeMoreSheet(frame); return; }
      if (act === 'collapse') { if (collapsed) frame.removeAttribute('data-code-collapsed'); else frame.setAttribute('data-code-collapsed', '1'); setDirty(true); openCodeMoreSheet(frame); return; }
      if (act === 'up') { moveCodeFrame(frame, -1); closeEdSheet(); return; }
      if (act === 'down') { moveCodeFrame(frame, 1); closeEdSheet(); return; }
      if (act === 'all') { var th = frame.getAttribute('data-code-theme'); var lg = frame.getAttribute('data-code-lang'); codeFrames().forEach(function (f) { f.setAttribute('data-code-theme', th); f.setAttribute('data-code-lang', lg); renderCodeFrame(f); highlightCodeFrame(f); }); setDirty(true); closeEdSheet(); toast('已应用到全部代码框'); return; }
      if (act === 'manager') { closeEdSheet(); openCodeManager(); return; }
      if (act === 'panel') { closeEdSheet(); openCodePanel(frame); return; }
      if (act === 'reset') { resetCodeFrame(frame); closeEdSheet(); toast('代码框样式已重置'); return; }
    });
  }
  function bindCodeFrameEvents(ed) {
    if (!ed || ed.__codeEvents) return;
    ed.__codeEvents = true;
    var doc = ed.getDoc();
    if (!window.__studioCodeGutterResizeBound) {
      window.__studioCodeGutterResizeBound = true;
      window.addEventListener('resize', function () {
        if (!state.tinymce) return;
        try { codeFrames().forEach(scheduleCodeGutter); } catch (e) {}
      });
    }
    if (window.ResizeObserver && !ed.__codeGutterResizeObserver) {
      try {
        var codeGutterRO = new ResizeObserver(function () {
          if (!state.tinymce || !ed.getContainer) return;
          try { codeFrames().forEach(function (f) { syncCodeGutterPosition(f); scheduleCodeGutter(f); }); } catch (e) {}
        });
        codeGutterRO.observe(ed.getContainer());
        ed.__codeGutterResizeObserver = codeGutterRO;
      } catch (e) {}
    }
    // 代码框只接受纯文本粘贴，避免网页/IDE 的富文本标签把代码变成 div/span 造成行号错乱。
    doc.addEventListener('paste', function (e) {
      var body = e.target && e.target.closest && e.target.closest('pre.tm-code-body');
      if (!body) return;
      var frame = e.target.closest('.tm-code-frame'); if (!frame) return;
      var text = e.clipboardData && e.clipboardData.getData ? e.clipboardData.getData('text/plain') : '';
      e.preventDefault(); e.stopPropagation();
      if (!text) return;
      text = String(text).replace(/\r\n?/g, '\n');
      if (insertCodePlainText(text)) {
        updateCodeStylesForInput(frame);
        afterCodeTextInsert(frame);
        setTimeout(function () { try { updateCodeGutter(frame); updateCodeCaretLine(frame); } catch (err) {} }, 0);
      }
    }, true);
    function codeToolAction(target) {
      if (!target || !target.closest) return false;
      var copy = target.closest('.tm-code-copy-btn');
      if (copy) { clearCodeFrameSelection(); copyCodeFrame(ed.dom.getParent(copy, '.tm-code-frame')); return true; }
      var style = target.closest('.tm-code-style-btn');
      if (style) { clearCodeFrameSelection(); openCodePanel(ed.dom.getParent(style, '.tm-code-frame')); return true; }
      var themeBtn = target.closest('.tm-code-theme-btn');
      if (themeBtn) {
        clearCodeFrameSelection();
        var themeFrame = ed.dom.getParent(themeBtn, '.tm-code-frame');
        if (getCodePickerMode() === 'select') openCodeDropdown(themeBtn, themeFrame, 'theme');
        else openCodeThemePicker(themeFrame);
        return true;
      }
      var langBtn = target.closest('.tm-code-lang-btn');
      if (langBtn) {
        clearCodeFrameSelection();
        var langFrame = ed.dom.getParent(langBtn, '.tm-code-frame');
        if (getCodePickerMode() === 'select') openCodeDropdown(langBtn, langFrame, 'lang');
        else openCodeLangPicker(langFrame);
        return true;
      }
      var selBtn = target.closest('.tm-code-sel-btn');
      if (selBtn) {
        var selFrame = ed.dom.getParent(selBtn, '.tm-code-frame');
        rememberCodeSelection(selFrame);
        clearCodeFrameSelection();
        openCodeSelectionPanel(selFrame);
        return true;
      }
      var moreBtn = target.closest('.tm-code-more-btn');
      if (moreBtn) { clearCodeFrameSelection(); openCodeMorePopover(moreBtn, ed.dom.getParent(moreBtn, '.tm-code-frame')); return true; }
      return false;
    }
    doc.addEventListener('touchstart', function (e) {
      if (codeToolAction(e.target)) { e.preventDefault(); e.stopPropagation(); }
    }, {capture:true, passive:false});
    doc.addEventListener('click', function (e) {
      if (codeToolAction(e.target)) { e.preventDefault(); e.stopPropagation(); return; }
      var frame = e.target.closest && e.target.closest('.tm-code-frame');
      if (!frame) { clearCodeFrameSelection(); return; }
      if (e.target.closest('.tm-code-tools')) return;
      if (e.target.closest('.tm-code-body')) { clearCodeFrameSelection(); return; }
      if (e.target.closest('.tm-code-head')) { e.preventDefault(); e.stopPropagation(); if (e.detail === 2) openCodePanel(frame); else selectCodeFrame(frame); return; }
      selectCodeFrame(frame);
    }, true);
    doc.addEventListener('input', function (e) {
      var themeSel = e.target.closest && e.target.closest('.tm-code-theme-sel');
      if (themeSel) { clearCodeFrameSelection(); var f1 = ed.dom.getParent(themeSel, '.tm-code-frame'); if (f1 && f1.getAttribute('data-code-theme') !== themeSel.value) applyCodeTheme(f1, themeSel.value); return; }
      var langSel = e.target.closest && e.target.closest('.tm-code-lang-sel');
      if (langSel) { clearCodeFrameSelection(); var f2 = ed.dom.getParent(langSel, '.tm-code-frame'); if (f2 && f2.getAttribute('data-code-lang') !== langSel.value) applyCodeLanguage(f2, langSel.value); return; }
    }, true);
    doc.addEventListener('change', function (e) {
      var themeSel = e.target.closest && e.target.closest('.tm-code-theme-sel');
      if (themeSel) { clearCodeFrameSelection(); var f1 = ed.dom.getParent(themeSel, '.tm-code-frame'); applyCodeTheme(f1, themeSel.value); return; }
      var langSel = e.target.closest && e.target.closest('.tm-code-lang-sel');
      if (langSel) { clearCodeFrameSelection(); var f2 = ed.dom.getParent(langSel, '.tm-code-frame'); applyCodeLanguage(f2, langSel.value); return; }
    }, true);
    function headerSelectFromEvent(e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('.tm-code-tools')) return;
      var f = t.closest('.tm-code-frame');
      if (!f) return;
      if (!t.closest('.tm-code-head')) return;
      e.preventDefault(); e.stopPropagation();
      selectCodeFrame(f);
    }
    function clearSelectionFromPointer(e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('.tm-code-head') || t.closest('.tm-code-tools')) return;
      clearCodeFrameSelection();
    }
    doc.addEventListener('mousedown', function (e) { clearSelectionFromPointer(e); headerSelectFromEvent(e); }, true);
    try { doc.addEventListener('touchstart', function (e) { clearSelectionFromPointer(e); headerSelectFromEvent(e); }, {capture:true, passive:false}); } catch (e) { doc.addEventListener('touchstart', function (e) { clearSelectionFromPointer(e); headerSelectFromEvent(e); }, true); }
    doc.addEventListener('dblclick', function (e) {
      var t = e.target;
      if (!t || !t.closest || !t.closest('.tm-code-head') || t.closest('.tm-code-tools')) return;
      var f = t.closest('.tm-code-frame'); if (f) { e.preventDefault(); openCodePanel(f); }
    }, true);
    doc.addEventListener('keydown', function (e) { codeFrameKeydown(e); }, true);
    ed.on('input', function () {
      clearCodeDeleteWarning();
      var f = frameFromSelection();
      if (f) {
        if (codeComposing) { f.__codeGutterPending = true; return; }
        var newText0 = codeRawText(f);
        if (f.__caretBefore != null) {
          var delta0 = newText0.length - String(f.__textBefore || '').length;
          f.__caretTarget = Math.max(0, Math.min(newText0.length, f.__caretBefore + delta0));
          f.__caretBefore = null;
        }
        restoreCodeCaretTarget(f);
        setTimeout(function () { restoreCodeCaretTarget(f); }, 0);
        setTimeout(function () { restoreCodeCaretTarget(f); }, 80);
        updateCodeStylesForInput(f);
        markCodeModified(f);
        // 行号只读取几何、不改写代码 DOM；每帧同步，空行/换行/自动折行都能实时对齐。
        scheduleCodeGutter(f);
      }
    });
    ed.on('compositionstart', function () { if (state.selectedCodeFrame) clearCodeFrameSelection(); codeComposing = true; });
    ed.on('compositionend', function () {
      codeComposing = false;
      var cf = frameFromSelection() || state.activeCode;
      if (cf && cf.isConnected) {
        updateCodeStylesForInput(cf);
        markCodeModified(cf);
        scheduleCodeGutter(cf);
      }
    });
    ed.on('blur', function () { /* 不在失焦时重写 HTML，避免输入后光标被重置 */ });
    function refreshCodeSelectionState() {
      var f = frameFromSelection();
      if (f) { updateCodeCaretLine(f); updateCodeSelectionButton(f); }
      else codeFrames().forEach(function (fr) { setCodeHighlight(fr, 'tm-code-caret', []); });
    }
    try { ed.on('SelectionChange', refreshCodeSelectionState); } catch (e) {}
    try { doc.addEventListener('selectionchange', function () { requestAnimationFrame(refreshCodeSelectionState); }); } catch (e) {}
    doc.addEventListener('beforeinput', function (e) {
      var body = e.target && e.target.closest && e.target.closest('.tm-code-body');
      if (!body) return;
      var frame = e.target.closest('.tm-code-frame');
      if (!frame) return;
      var nativeSel = codeNativeSelection(body);
      frame.__caretBefore = nativeSel ? nativeSel.start : (codeTextOffset(body) || 0);
      frame.__textBefore = codeRawText(frame);
      frame.__caretTarget = null;
    }, true);
    doc.addEventListener('input', function (e) {
      var body = e.target && e.target.closest && e.target.closest('pre.tm-code-body');
      if (!body) return;
      var frame = e.target.closest('.tm-code-frame');
      if (!frame || frame.__caretBefore == null) return;
      if (codeComposing || e.isComposing) { frame.__caretBefore = null; frame.__codeGutterPending = true; return; }
      var newText = codeRawText(frame);
      var delta = newText.length - String(frame.__textBefore || '').length;
      frame.__caretTarget = Math.max(0, Math.min(newText.length, frame.__caretBefore + delta));
      frame.__lastCaret = frame.__caretTarget;
      frame.__lastInputAt = Date.now();
      frame.__caretBefore = null;
      setTimeout(function () { restoreCodeCaretTarget(frame); }, 0);
      setTimeout(function () { restoreCodeCaretTarget(frame); }, 80);
      scheduleCodeGutter(frame);
    }, true);
    doc.addEventListener('focusout', function (e) {
      var body = e.target && e.target.closest && e.target.closest('.tm-code-body');
      if (!body) return;
      var frame = e.target.closest('.tm-code-frame');
      if (!frame || !frame.__lastInputAt || Date.now() - frame.__lastInputAt > 900) return;
      setTimeout(function () {
        try {
          if (doc.activeElement === doc.body) {
            if (frame.__lastCaret == null) return;
            body.focus();
            frame.__caretTarget = frame.__lastCaret;
            restoreCodeCaretTarget(frame);
          }
        } catch (err) {}
      }, 0);
    }, true);
    doc.addEventListener('keyup', function (e) { if (e.key === 'Escape') { clearCodeMultiSelection(); refreshCodeSelectionState(); } else refreshCodeSelectionState(); }, true);
    doc.addEventListener('mouseup', function () { requestAnimationFrame(refreshCodeSelectionState); }, true);
    // 光标行背景 + Ctrl/⌘ 点击多选整行（非相邻多行）
    doc.addEventListener('click', function (e) {
      var ln = e.target && e.target.closest && e.target.closest('.tm-code-ln');
      if (ln) {
        e.preventDefault(); e.stopPropagation();
        var lf = e.target.closest('.tm-code-frame');
        if (!lf) return;
        var text = codeRawText(lf);
        var idx = Number(ln.getAttribute('data-line')) - 1;
        var start = 0; for (var i = 0; i < idx; i++) { var j = text.indexOf('\n', start); if (j < 0) break; start = j + 1; }
        if (e.ctrlKey || e.metaKey) { addCodeMultiLine(lf, start); return; }
        // 普通点击（包括触屏轻点）选中整行；桌面端仍可用 Ctrl/⌘ 多选非连续行。
        try {
          var lb = codeLineBounds(text, start);
          var lbBody = codeBody(lf);
          var lr = codeRangeFromOffsets(lbBody, lb.start, lb.end);
          if (lr) {
            state.tinymce.selection.setRng(lr);
            setCodeNativeCaret(lbBody, lb.start, lb.end);
            state.tinymce.focus();
            scheduleCodeGutter(lf);
          }
        } catch (err) {}
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      var cb = e.target && e.target.closest && e.target.closest('.tm-code-body');
      if (!cb) return;
      e.preventDefault(); e.stopPropagation();
      var f = e.target.closest('.tm-code-frame');
      if (e.shiftKey) { addCodeMultiLine(f, codeOffsetFromPointer(e, cb)); return; }
      var t = codeRawText(f), off = codeOffsetFromPointer(e, cb);
      var isWord = /[A-Za-z0-9_$]/.test(t.charAt(off)) || /[A-Za-z0-9_$]/.test(t.charAt(off - 1));
      var a = off, b = off + 1;
      if (isWord) {
        while (a > 0 && /[A-Za-z0-9_$]/.test(t.charAt(a - 1))) a--;
        while (b < t.length && /[A-Za-z0-9_$]/.test(t.charAt(b))) b++;
      }
      addCodeMultiRange(f, a, b);
    }, true);
    doc.addEventListener('mousedown', function (e) {
      var body = e.target && e.target.closest && e.target.closest('pre.tm-code-body');
      if (!body) return;
      var frame = e.target.closest('.tm-code-frame');
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault(); e.stopPropagation();
        var off = codeOffsetFromPointer(e, body);
        addCodeMultiLine(frame, off);
        try { state.tinymce.focus(); } catch (err) {}
        requestAnimationFrame(refreshCodeSelectionState);
      } else {
        clearCodeMultiSelection();
      }
    }, true);
    codeFrames().forEach(function (frame) {
      var body = codeBody(frame);
      if (body && !body.__codeScrollBound) {
        body.__codeScrollBound = true;
        body.addEventListener('scroll', function () {
          syncCodeGutterPosition(frame);
        });
        if (window.ResizeObserver && !body.__codeResizeBound) {
          body.__codeResizeBound = true;
          try {
            var ro = new ResizeObserver(function () { scheduleCodeGutter(frame); });
            ro.observe(body);
            body.__codeResizeObserver = ro;
          } catch (e) {}
        }
      }
    });
  }
  function replaceSelectedCodeFrames(frames, text) {
    if (!frames || !frames.length) return false;
    var ed = state.tinymce, doc = ed.getDoc();
    var first = frames[0], parent = first.parentNode, marker = doc.createComment('code-replace');
    parent.insertBefore(marker, first);
    frames.forEach(function (f) { if (f.parentNode) f.parentNode.removeChild(f); });
    clearCodeFrameSelection();
    if (text) {
      var textNode = doc.createTextNode(text);
      marker.parentNode.replaceChild(textNode, marker);
      var r = doc.createRange(); r.setStartAfter(textNode); r.collapse(true); ed.selection.setRng(r);
    } else {
      if (marker.parentNode) marker.parentNode.removeChild(marker);
    }
    ed.focus(); setDirty(true); refreshCodeMeta(); scheduleCodeHighlight();
    return true;
  }
  function rangeCoversNode(range, node) {
    if (!range || range.collapsed || !node) return false;
    try { var nr = state.tinymce.getDoc().createRange(); nr.selectNode(node); return range.compareBoundaryPoints(Range.START_TO_START, nr) <= 0 && range.compareBoundaryPoints(Range.END_TO_END, nr) >= 0; } catch (e) { return false; }
  }
  function caretAtStartOf(node) {
    try { var r = state.tinymce.selection.getRng(); var nr = state.tinymce.getDoc().createRange(); nr.selectNodeContents(node); return r.compareBoundaryPoints(Range.START_TO_START, nr) <= 0 && r.collapsed; } catch (e) { return false; }
  }
  function caretAtEndOf(node) {
    try { var r = state.tinymce.selection.getRng(); var nr = state.tinymce.getDoc().createRange(); nr.selectNodeContents(node); return r.compareBoundaryPoints(Range.END_TO_END, nr) >= 0 && r.collapsed; } catch (e) { return false; }
  }
  function clearCodeDeleteWarning() {
    if (codeDeleteWarningTimer) { clearTimeout(codeDeleteWarningTimer); codeDeleteWarningTimer = null; }
    if (codeDeleteWarning && codeDeleteWarning.frame) {
      try { codeDeleteWarning.frame.classList.remove('is-delete-warning'); } catch (e) {}
    }
    codeDeleteWarning = null;
  }
  function armCodeFrameDelete(frame, keyLabel) {
    if (!frame) return true;
    var now = Date.now();
    if (codeDeleteWarning && codeDeleteWarning.frame === frame && codeDeleteWarning.until > now) {
      clearCodeDeleteWarning();
      return true;
    }
    clearCodeDeleteWarning();
    codeDeleteWarning = { frame: frame, until: now + 3200 };
    try { frame.classList.add('is-delete-warning'); } catch (e) {}
    try { frame.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {}
    toast('再按一次' + keyLabel + '删除代码框');
    codeDeleteWarningTimer = setTimeout(clearCodeDeleteWarning, 3200);
    return false;
  }
  function codeFrameIndentText(frame) {
    var mode = frame.getAttribute('data-code-indent') === 'tab' ? 'tab' : 'space';
    var width = Number(frame.getAttribute('data-code-indent-width') || 2) || 2;
    return mode === 'tab' ? '\t' : new Array(width + 1).join(' ');
  }
  function insertCodePlainText(text) {
    if (!state.tinymce) return false;
    try {
      var body = codeNativeBody(state.tinymce) || state.tinymce.dom.getParent(state.tinymce.selection.getNode(), '.tm-code-body');
      if (!body) return false;
      var doc = state.tinymce.getDoc();
      var frame = state.tinymce.dom.getParent(body, '.tm-code-frame');
      var nativeSel = codeNativeSelection(body);
      var emptyBefore = codeRawText(frame) === '';
      var startOff = emptyBefore ? 0 : (nativeSel ? nativeSel.start : (codeTextOffset(body) || 0));
      var target = startOff + String(text || '').length;
      var rng;
      if (emptyBefore) {
        body.innerHTML = '';
        rng = doc.createRange(); rng.selectNodeContents(body); rng.collapse(true);
      } else {
        rng = nativeSel ? nativeSel.range.cloneRange() : state.tinymce.selection.getRng();
      }
      var frag = doc.createDocumentFragment(), lastNode = null;
      String(text || '').split('\n').forEach(function (part, i) {
        if (i > 0) {
          var br = doc.createElement('br'); br.setAttribute('data-code-newline', '1');
          frag.appendChild(br); lastNode = br;
        }
        if (part !== '') { var tn = doc.createTextNode(part); frag.appendChild(tn); lastNode = tn; }
      });
      rng.deleteContents();
      if (lastNode) { rng.insertNode(frag); rng.setStartAfter(lastNode); } else { rng.collapse(true); }
      rng.collapse(true);
      try { body.focus(); state.tinymce.focus(); } catch (e) {}
      function applyCaret() {
        if (!body.isConnected) return;
        try {
          if (doc.activeElement && doc.activeElement !== body && !body.contains(doc.activeElement)) return;
          var rr = codeRangeFromOffsets(body, target, target);
          if (!rr) return;
          state.tinymce.selection.setRng(rr);
          setCodeNativeCaret(body, target, target);
        } catch (err) {}
      }
      // TinyMCE 在 focus/归一化后会合并文本节点，直接把选区从换行后移到换行前；重新按目标偏移定位。
      applyCaret();
      setTimeout(applyCaret, 0); setTimeout(applyCaret, 60); setTimeout(applyCaret, 160);
      if (frame) { frame.__caretTarget = null; frame.__lastCaret = target; }
      return true;
    } catch (e) { return false; }
  }
  function afterCodeTextInsert(frame) {
    if (!frame) return;
    markCodeModified(frame); setDirty(true);
    // 自动缩进回车是程序化插入，不触发浏览器 input；必须主动在下一帧刷新行号。
    scheduleCodeGutter(frame);
    requestAnimationFrame(function () { if (frame.isConnected) { try { updateCodeCaretLine(frame); } catch (e) {} } });
  }
  function restoreCodeCaretTarget(frame) {
    if (!frame || frame.__caretTarget == null) return;
    var body = codeBody(frame); if (!body) return;
    var target = Math.max(0, Number(frame.__caretTarget) || 0);
    try {
      // 浏览器输入后原生光标通常已经在正确位置：不要在每次 input 都强制 focus + 重设选区，
      // 否则连续输入时 TinyMCE/iframe 的 focus 同步会把光标打回首行。
      var native = codeNativeSelection(body);
      // 原生光标已匹配时保留目标，让 80ms 后的兜底恢复仍能把被 TinyMCE 归一化移动过的光标拉回目标位置；
      // 下一次 beforeinput 会清除旧目标，避免历史位置反噬。
      if (native && native.collapsed && native.start === target) return;
      if (document.activeElement !== body) body.focus();
      var r = codeRangeFromOffsets(body, target, target);
      if (!r) { frame.__caretTarget = null; return; }
      state.tinymce.selection.setRng(r);
      setCodeNativeCaret(body, target, target);
      // 已应用的目标必须清除，否则下一次回车/输入触发的 input 事件会把光标拉回上一次的旧位置。
      frame.__caretTarget = null;
    } catch (e) { frame.__caretTarget = null; }
  }
  function codeIndentLines(frame, outdent) {
    var body = codeBody(frame); if (!body) return;
    var offs = codeFrameSelectionOffsets(frame) || [];
    var text = codeRawText(frame);
    var starts = {};
    offs.forEach(function (r) {
      var s = codeLineBounds(text, r.start).start, e = codeLineBounds(text, r.end).end;
      var lineStart = s;
      while (lineStart <= e) {
        starts[codeLineBounds(text, lineStart).start] = 1;
        var b = codeLineBounds(text, lineStart);
        if (b.end >= text.length) break;
        lineStart = b.end + 1;
      }
    });
    var arr = Object.keys(starts).map(Number).sort(function (a, b) { return b - a; });
    if (!arr.length) return;
    var doc = codeDoc(), sel = state.tinymce.selection, saved = state.codeMultiSel;
    arr.forEach(function (start) {
      var b = codeLineBounds(text, start);
      var line = text.slice(b.start, b.end);
      if (outdent) {
        var m = line.match(/^(\t| {1,8})/); if (!m) return;
        var rg = codeRangeFromOffsets(body, b.start, b.start + m[1].length);
        if (rg) { rg.deleteContents(); }
      } else {
        var rg2 = codeRangeFromOffsets(body, b.start, b.start);
        if (rg2) { var tn = doc.createTextNode(codeFrameIndentText(frame)); rg2.insertNode(tn); }
      }
    });
    updateCodeStylesForInput(frame); highlightCodeFrame(frame); updateCodeGutter(frame);
    setDirty(true);
  }
  function codeHandleTab(e) {
    var ed = state.tinymce; if (!ed) return false;
    var body = codeNativeBody(ed) || ed.dom.getParent(ed.selection.getNode(), '.tm-code-body'); if (!body) return false;
    var frame = ed.dom.getParent(body, '.tm-code-frame'); if (!frame) return false;
    e.preventDefault(); e.stopPropagation();
    if (e.shiftKey) { codeIndentLines(frame, true); return true; }
    var ns = codeNativeSelection(body); var sel = ns ? ns.range : ed.selection.getRng();
    var multi = state.codeMultiSel && state.codeMultiSel.ranges.length;
    if ((sel && !sel.collapsed) || multi) { codeIndentLines(frame, false); return true; }
    insertCodePlainText(codeFrameIndentText(frame));
    afterCodeTextInsert(frame);
    return true;
  }
  function codeHandleEnter(e) {
    var ed = state.tinymce; if (!ed) return false;
    var body = codeNativeBody(ed) || ed.dom.getParent(ed.selection.getNode(), '.tm-code-body'); if (!body) return false;
    var frame = ed.dom.getParent(body, '.tm-code-frame'); if (!frame) return false;
    if (frame.getAttribute('data-code-auto-indent') === '0') return false;
    var ns = codeNativeSelection(body);
    var text = codeRawText(frame), off = ns ? ns.start : (codeTextOffset(body) || 0);
    var b = codeLineBounds(text, off);
    var line = text.slice(b.start, off);
    var lead = (line.match(/^[\t ]*/) || [''])[0];
    var extra = /[\{\[\(:>\-]\s*$/.test(line.trim()) ? codeFrameIndentText(frame) : '';
    e.preventDefault(); e.stopPropagation();
    try { e.stopImmediatePropagation(); } catch (err) {}
    insertCodePlainText('\n' + lead + extra);
    try { body.focus(); state.tinymce.focus(); } catch (err) {}
    afterCodeTextInsert(frame);
    return true;
  }
  function rememberCodeSelection(frame) {
    if (!frame) return;
    var offs = codeFrameSelectionOffsets(frame);
    if (offs && offs.length) state.codeSavedSelection = { frame: frame, ranges: offs };
  }
  function codeOffsetFromPointer(e, body) {
    var doc = codeDoc(); if (!doc || !body) return 0;
    try {
      var r = null;
      if (doc.caretRangeFromPoint) r = doc.caretRangeFromPoint(e.clientX, e.clientY);
      else if (doc.caretPositionFromPoint) { var p = doc.caretPositionFromPoint(e.clientX, e.clientY); if (p) { r = doc.createRange(); r.setStart(p.offsetNode, p.offset); r.collapse(true); } }
      if (r && body.contains(r.startContainer)) { var o = codeRangeOffsets(body, r); if (o) return o.start; }
    } catch (err) {}
    return codeTextOffset(body) || 0;
  }
  function scheduleCodeEnterCaret(frame, body) {
    if (!frame || !body) return;
    var nativeSel = codeNativeSelection(body);
    var before = nativeSel ? nativeSel.start : (codeTextOffset(body) || 0);
    var oldText = codeRawText(frame);
    var lineStart = oldText.lastIndexOf('\n', Math.max(0, before - 1)) + 1;
    var line = oldText.slice(lineStart, before);
    var lead = (line.match(/^[\t ]*/) || [''])[0];
    var extra = /[\{\[\(:>\-]\s*$/.test(line.trim()) ? codeFrameIndentText(frame) : '';
    var fixed = false;
    // Enter 在 pre 内会让 iframe 失焦；用目标位置兜底，避免后续输入回到行首。
    frame.__lastCaret = Math.min(oldText.length, before + 2);
    frame.__lastInputAt = Date.now();
    function restore() {
      if (!frame.isConnected) return;
      try { body.focus(); state.tinymce.getWin().focus(); state.tinymce.focus(); } catch (errFocus) {}
      var newText = codeRawText(frame);
      var target = Math.max(0, Math.min(newText.length, before + (newText.length - oldText.length)));
      if (!fixed) {
        fixed = true;
        try {
          // TinyMCE/浏览器在 pre 里回车通常会插入两个换行；规范化成一个，并补自动缩进。
          if (target >= 2 && newText.slice(target - 2, target) === '\n\n') {
            var del = codeRangeFromOffsets(body, target - 1, target);
            if (del) { del.deleteContents(); target--; newText = codeRawText(frame); }
          }
          var indent = lead + extra;
          if (indent) {
            var ins = codeRangeFromOffsets(body, target, target);
            if (ins) { ins.insertNode(body.ownerDocument.createTextNode(indent)); target += indent.length; newText = codeRawText(frame); }
          }
        } catch (err) {}
      }
      var r = codeRangeFromOffsets(body, target, target);
      if (!r) return;
      try {
        state.tinymce.selection.setRng(r);
        setCodeNativeCaret(body, target, target);
        frame.__lastCaret = target;
        frame.__lastInputAt = Date.now();
      } catch (err) {}
      try { updateCodeGutter(frame); updateCodeCaretLine(frame); } catch (err) {}
    }
    setTimeout(restore, 0);
    setTimeout(restore, 40);
    setTimeout(restore, 140);
    setTimeout(restore, 500);
  }
  function codeFrameKeydown(e) {
    if (!state.tinymce) return;
    if (e.key !== 'Backspace' && e.key !== 'Delete') clearCodeDeleteWarning();
    var ed = state.tinymce, sel = ed.selection, rng = sel.getRng();
    var nativeBody = codeNativeBody(ed);
    var codeForSelect = nativeBody || ed.dom.getParent(sel.getNode(), '.tm-code-body');
    if (nativeBody) {
      if (e.key === 'Tab') { if (codeHandleTab(e)) return; }
      if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) { if (codeHandleEnter(e)) return; }
    }
    if (codeForSelect && (e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'a') {
      e.preventDefault(); e.stopPropagation();
      var selectAllCode = ed.getDoc().createRange(); selectAllCode.selectNodeContents(codeForSelect); sel.setRng(selectAllCode);
      return;
    }
    var activeFrame = ed.dom.getParent(sel.getNode(), '.tm-code-frame');
    var activeBody = nativeBody || ed.dom.getParent(sel.getNode(), '.tm-code-body');
    if (activeBody) {
      if (e.key === 'Tab') { if (codeHandleTab(e)) return; }
      if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) { if (codeHandleEnter(e)) return; }
    }
    if (activeFrame && !activeBody && !state.selectedCodeFrame) {
      var blockKey = e.key === 'Enter' || e.key === 'Backspace' || e.key === 'Delete' || (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey);
      if (blockKey) {
        e.preventDefault(); e.stopPropagation();
        if (e.key === 'Enter' || e.key === 'ArrowUp') focusParagraphBeforeCode(activeFrame);
        else if (e.key === 'ArrowDown') focusParagraphAfterCode(activeFrame);
        return;
      }
    }
    var frames = codeFrames();
    var selectedFrames = frames.filter(function (f) { return rangeCoversNode(rng, f); });
    var picked = state.selectedCodeFrame;
    if (picked && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); clearCodeFrameSelection(); return; }
    if (picked && /^(Arrow|Home|End|Page)/.test(String(e.key || ''))) { clearCodeFrameSelection(); return; }
    if (picked && picked.isConnected) selectedFrames = [picked];
    var isChar = e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (selectedFrames.length && (isChar || e.key === 'Backspace' || e.key === 'Delete' || e.key === 'Enter')) {
      e.preventDefault(); e.stopPropagation();
      if (isChar) replaceSelectedCodeFrames(selectedFrames, e.key);
      else if (e.key === 'Enter') {
        replaceSelectedCodeFrames(selectedFrames, '');
        ed.insertContent('<p><br></p><p><br></p>');
      } else replaceSelectedCodeFrames(selectedFrames, '');
      return;
    }
    var code = ed.dom.getParent(sel.getNode(), '.tm-code-body');
    if (code && rng.collapsed && (e.key === 'ArrowUp' || e.key === 'Backspace')) {
      var bridgeText = code.innerText != null ? code.innerText : code.textContent || '';
      var bridgeOff = codeTextOffset(code);
      var bridgeBefore = '';
      try {
        var br = ed.getDoc().createRange();
        br.selectNodeContents(code);
        br.setEnd(rng.startContainer, rng.startOffset);
        bridgeBefore = br.toString();
      } catch (e) {}
      var onFirstLine = bridgeBefore.indexOf('\n') === -1;
      if ((e.key === 'ArrowUp' && onFirstLine) || (e.key === 'Backspace' && bridgeOff === 0 && String(bridgeText || '').trim().length)) {
        e.preventDefault(); e.stopPropagation();
        focusParagraphBeforeCode(frameFromSelection());
        return;
      }
    }
    if (code && (e.key === 'Backspace' || e.key === 'Delete') && rng.collapsed) {
      var text = code.innerText != null ? code.innerText : code.textContent || '';
      var off = codeTextOffset(code);
      if (!String(text || '').trim().length) { e.preventDefault(); e.stopPropagation(); return; }
      if (e.key === 'Backspace' && off === 0) { e.preventDefault(); e.stopPropagation(); return; }
      if (e.key === 'Delete' && off === text.length) { e.preventDefault(); e.stopPropagation(); return; }
      return;
    }
    if (!rng.collapsed || (e.key !== 'Backspace' && e.key !== 'Delete')) return;
    var block = ed.dom.getParent(sel.getNode(), 'p,div,li,h1,h2,h3,h4,h5,h6');
    if (!block || block.closest('.tm-code-frame')) return;
    var prev = block.previousElementSibling;
    if (e.key === 'Backspace' && prev && prev.classList && prev.classList.contains('tm-code-frame') && caretAtStartOf(block)) {
      e.preventDefault(); e.stopPropagation();
      if (!armCodeFrameDelete(prev, '退格')) return;
      prev.parentNode.removeChild(prev); clearCodeDeleteWarning(); setDirty(true); refreshCodeMeta(); return;
    }
    var next = block.nextElementSibling;
    if (e.key === 'Delete' && next && next.classList && next.classList.contains('tm-code-frame') && caretAtEndOf(block)) {
      e.preventDefault(); e.stopPropagation();
      if (!armCodeFrameDelete(next, '删除')) return;
      next.parentNode.removeChild(next); clearCodeDeleteWarning(); setDirty(true); refreshCodeMeta(); return;
    }
  }
  function openCodePanel(frame) {
    if (!frame) return;
    clearCodeFrameSelection();
    state.activeCode = frame;
    renderCodeFrame(frame);
    var name = frame.getAttribute('data-code-name') || '代码框';
    var category = frame.getAttribute('data-code-category') || '代码';
    var theme = frame.getAttribute('data-code-theme') || 'paper';
    var lang = frame.getAttribute('data-code-lang') || 'auto';
    var font = frame.getAttribute('data-code-font') || 'mono';
    var sizeRaw = String(frame.getAttribute('data-code-size') || '14');
    var size = /^[0-9.]+$/.test(sizeRaw) ? sizeRaw + 'px' : sizeRaw;
    var cs = window.getComputedStyle(frame);
    function hexify(v) {
      v = String(v || '').trim();
      if (/^#[0-9a-f]{6}$/i.test(v)) return v;
      var m = v.match(/rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/);
      if (!m) return '';
      function h(n){ return ('0'+Number(n).toString(16)).slice(-2); }
      return '#'+h(m[1])+h(m[2])+h(m[3]);
    }
    var defaultColor = hexify(cs.getPropertyValue('--tm-code-text')) || '#24303f';
    var defaultBg = hexify(cs.getPropertyValue('--tm-code-bg')) || '#ffffff';
    var color = frame.getAttribute('data-code-color') || defaultColor;
    var bg = frame.getAttribute('data-code-bg') || defaultBg;
    var rows = parseCodeMeta(frame);
    var rowHtml = rows.map(function (row, i) {
      return '<div class="code-meta-row" data-row="' + i + '" style="display:flex;gap:4px;align-items:center;margin:5px 0"><input type="text" class="code-meta-label" value="' + esc(row.label || '') + '" placeholder="名称" style="flex:0 0 70px"><input type="text" class="code-meta-value" value="' + esc(row.value || '') + '" placeholder="值或 {lines}" style="flex:1;min-width:0"><button type="button" class="eq-btn" data-meta-move="up" title="上移">↑</button><button type="button" class="eq-btn" data-meta-move="down" title="下移">↓</button><button type="button" class="eq-btn" data-meta-del="' + i + '" title="删除">×</button></div>';
    }).join('');
    var html = '<div class="field-row"><label>名称</label><input type="text" id="code-name" value="' + esc(name) + '"></div>' +
      '<div class="field-row"><label>分类</label><input type="text" id="code-category" value="' + esc(category) + '"></div>' +
      '<div class="field-row" style="align-items:flex-start"><label>前置信息</label><textarea id="code-preface" rows="2" placeholder="显示在代码框前的一句说明、标题或背景，可留空">' + esc(getCodePreface(frame)) + '</textarea></div>' +
      '<div class="field-row"><label>主题</label><select id="code-theme">' + themeOptionsHtml(theme).replace(/ selected/g, '') + '</select><select id="code-lang">' + langOptionsHtml(lang).replace(/ selected/g, '') + '</select></div>' +
      '<div class="field-row"><label>字体</label><select id="code-font">' + codePanelFontOptions(font) + '</select><select id="code-size" style="max-width:120px">' + codePanelFontSizeOptions(size) + '</select><span class="hint" id="code-size-v">' + esc(size) + '</span></div>' +
      '<div class="field-row"><label>文字色</label><input type="color" id="code-color" value="' + (color || defaultColor) + '"><button class="btn ghost" data-code-clear="color" type="button">跟随主题</button></div>' +
      '<div class="field-row"><label>背景色</label><input type="color" id="code-bg" value="' + (bg || defaultBg) + '"><button class="btn ghost" data-code-clear="bg" type="button">跟随主题</button></div>' +
      '<div class="field-row" style="align-items:flex-start"><label>信息行</label><div style="flex:1;min-width:0"><div id="code-meta-rows">' + rowHtml + '</div><button class="btn ghost" id="code-meta-add" type="button">＋ 添加信息行</button><div class="code-meta-presets" id="code-meta-presets"><button class="eq-btn" data-meta-preset="作者" type="button">+ 作者</button><button class="eq-btn" data-meta-preset="版本" type="button">+ 版本</button><button class="eq-btn" data-meta-preset="文件" type="button">+ 文件</button><button class="eq-btn" data-meta-preset="许可" type="button">+ 许可</button><button class="eq-btn" data-meta-preset="说明" type="button">+ 说明</button></div><p class="hint">支持 {created} {modified} {category} {name} {lines} {chars} {lang} {theme}；行数可自由增删。</p></div></div>' +
      '<div class="panel-actions"><button class="btn ghost" id="code-apply-all" type="button">主题/格式应用到全部</button><button class="btn ghost" id="code-manager" type="button">批量选择代码框</button><button class="btn ghost" id="code-lang-order" type="button">语言排序</button><button class="btn primary" id="code-apply" type="button">应用</button></div>';
    openEdSheet('代码框设置', html);
    var defaultThemeSel = $('#code-default-theme');
    if (defaultThemeSel) {
      defaultThemeSel.value = getCodeDefaultTheme();
      defaultThemeSel.addEventListener('change', function () {
        var v = this.value;
        if (!CODE_THEMES.some(function (t) { return t[0] === v; })) v = 'paper';
        try { safeStore('studio_code_default_theme', v); } catch (e) {}
        toast('新建代码框默认主题：' + codeThemeLabel(v));
      });
    }
    $('#code-theme').value = theme; $('#code-lang').value = lang; $('#code-font').value = font;
    function appendMetaRow(label, value) {
      var i = $('#code-meta-rows').children.length;
      var div = document.createElement('div'); div.className = 'code-meta-row'; div.setAttribute('data-row', String(i)); div.style.cssText = 'display:flex;gap:4px;align-items:center;margin:5px 0';
      div.innerHTML = '<input type="text" class="code-meta-label" placeholder="名称" style="flex:0 0 70px"><input type="text" class="code-meta-value" placeholder="值或 {lines}" style="flex:1;min-width:0"><button type="button" class="eq-btn" data-meta-move="up" title="上移">↑</button><button type="button" class="eq-btn" data-meta-move="down" title="下移">↓</button><button type="button" class="eq-btn" data-meta-del="' + i + '" title="删除">×</button>';
      if (label) div.querySelector('.code-meta-label').value = label;
      if (value) div.querySelector('.code-meta-value').value = value;
      $('#code-meta-rows').appendChild(div);
    }
    function bindRowDel() {
      $('#ed-sheet-body').addEventListener('click', function (e) {
        var del = e.target.closest('[data-meta-del]');
        if (del) { del.closest('.code-meta-row').remove(); return; }
        var move = e.target.closest('[data-meta-move]');
        if (move) {
          var row = move.closest('.code-meta-row');
          if (move.getAttribute('data-meta-move') === 'up' && row.previousElementSibling) row.parentNode.insertBefore(row, row.previousElementSibling);
          else if (move.getAttribute('data-meta-move') === 'down' && row.nextElementSibling) row.parentNode.insertBefore(row.nextElementSibling, row);
        }
      });
    }
    bindRowDel();
    $('#code-meta-add').addEventListener('click', function () { appendMetaRow('', ''); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-meta-preset]'), function (b) {
      b.addEventListener('click', function () { appendMetaRow(b.getAttribute('data-meta-preset'), ''); });
    });
    $('#code-size').addEventListener('change', function () { $('#code-size-v').textContent = this.value; });
    $('#ed-sheet-body').addEventListener('click', function (e) { var b = e.target.closest('[data-code-clear]'); if (!b) return; var id = b.getAttribute('data-code-clear'); if (id === 'color') $('#code-color').value = defaultColor; else $('#code-bg').value = defaultBg; });
    function collectRows() {
      return Array.prototype.map.call($('#code-meta-rows').querySelectorAll('.code-meta-row'), function (r) {
        var label = r.querySelector('.code-meta-label').value.trim();
        var value = r.querySelector('.code-meta-value').value.trim();
        return label ? { label: label, value: value } : null;
      }).filter(Boolean);
    }
    function applyPanel() {
      frame.setAttribute('data-code-name', $('#code-name').value.trim() || '代码框');
      frame.setAttribute('data-code-category', $('#code-category').value.trim() || '代码');
      frame.setAttribute('data-code-theme', $('#code-theme').value);
      frame.setAttribute('data-code-lang', $('#code-lang').value);
      frame.setAttribute('data-code-font', $('#code-font').value);
      frame.setAttribute('data-code-size', String($('#code-size').value || '14'));
      var c = $('#code-color').value, b = $('#code-bg').value;
      if (c && c !== defaultColor) frame.setAttribute('data-code-color', c); else frame.removeAttribute('data-code-color');
      if (b && b !== defaultBg) frame.setAttribute('data-code-bg', b); else frame.removeAttribute('data-code-bg');
      var rows2 = collectRows(); frame.setAttribute('data-code-meta', JSON.stringify(rows2.length ? rows2 : codeDefaultMeta()));
      setCodePreface(frame, $('#code-preface') ? $('#code-preface').value : '');
      markCodeModified(frame); renderCodeFrame(frame); highlightCodeFrame(frame); setDirty(true);
    }
    $('#code-apply').addEventListener('click', function () { applyPanel(); closeEdSheet(); toast('代码框设置已应用'); });
    $('#code-apply-all').addEventListener('click', function () {
      var th = $('#code-theme').value, lg = $('#code-lang').value;
      codeFrames().forEach(function (f) { f.setAttribute('data-code-theme', th); f.setAttribute('data-code-lang', lg); renderCodeFrame(f); highlightCodeFrame(f); });
      setDirty(true); toast('已应用到本文全部代码框');
    });
    $('#code-manager').addEventListener('click', openCodeManager);
    $('#code-lang-order').addEventListener('click', openLangOrderPanel);
    var done = '<button class="btn ghost" id="code-done" type="button">完成</button>';
    // 兼容旧测试的完成按钮
    if (!document.querySelector('#code-done')) { var actions = $('#ed-sheet-body .panel-actions'); if (actions) actions.insertAdjacentHTML('beforeend', done); }
    var doneBtn = document.getElementById('code-done'); if (doneBtn) doneBtn.addEventListener('click', closeEdSheet);
  }
  function pickStudioColor(title, current, kind, cb) {
    if (window.StudioColorStudio && typeof window.StudioColorStudio.open === 'function') {
      try {
        window.StudioColorStudio.open({ title: title, value: current, kind: kind, onPick: function (v) {
          cb(v || { css: current, color: current, mode: 'solid' });
        } });
        return;
      } catch (e) {}
    }
    // fallback: 原生颜色输入；不伪装高级取色
    var input = document.createElement('input');
    input.type = 'color';
    input.value = /^#[0-9a-f]{6}$/i.test(current || '') ? current : '#4fd1b0';
    input.style.cssText = 'position:fixed;left:50%;bottom:30px;z-index:9999;width:60px;height:40px;transform:translateX(-50%)';
    document.body.appendChild(input);
    try { input.click(); } catch (e) {}
    input.addEventListener('change', function () { cb({ css: input.value, color: input.value, mode: 'solid' }); input.remove(); }, { once: true });
    setTimeout(function () { if (input.parentNode) input.remove(); }, 60000);
  }
  function codeColorButtonHtml(id, label, value) {
    return '<div class="code-sel-field"><label>' + esc(label) + '</label><button type="button" class="code-color-btn" data-code-pick-color="' + id + '"><i style="background:' + esc(value || 'transparent') + '"></i><span>' + esc(value || '未设置') + '</span></button></div>';
  }
  function openCodeSelectionPanel(frame) {
    if (!frame) return;
    if (!state.codeSavedSelection || state.codeSavedSelection.frame !== frame) rememberCodeSelection(frame);
    var sel = codeSelectionSummary(frame);
    if (!sel) { toast('先在代码框里选中字符或整行（Ctrl/⌘ + 点击可多选不相邻行）', 'fail'); return; }
    state.codeSavedSelection = { frame: frame, ranges: sel.ranges };
    var text = codeRawText(frame), preview = '';
    sel.ranges.slice(0, 3).forEach(function (r) { preview += (preview ? '  /  ' : '') + text.slice(r.start, Math.min(r.end, r.start + 40)); });
    var allStyle = codeComputedStyleAt(frame) || {};
    var curSize = String(frame.getAttribute('data-code-size') || '').indexOf('pt') >= 0 ? frame.getAttribute('data-code-size') : (Number(frame.getAttribute('data-code-size')) || 14) + 'px';
    var startStyle = state.codePainter || {};
    var html = '<div class="code-sel-preview"><b>已选 ' + sel.lines + ' 行</b><span>' + esc(preview.slice(0, 80)) + (preview.length > 80 ? '…' : '') + '</span></div>' +
      '<div class="code-sel-grid">' +
      '<div class="code-sel-field"><label>字体</label><select id="cs-font"><option value="">跟随代码框</option>' + codePanelFontOptions(frame.getAttribute('data-code-font') || 'mono') + '</select></div>' +
      '<div class="code-sel-field"><label>字号</label><select id="cs-size"><option value="">跟随代码框</option>' + codePanelFontSizeOptions(curSize) + '</select></div>' +
      codeColorButtonHtml('color', '文字颜色', '') + codeColorButtonHtml('background', '文字背景', '') + codeColorButtonHtml('border', '字符边框色', '') +
      '<div class="code-sel-field"><label>边框粗细 / 线型</label><select id="cs-border-width"><option value="">不设边框</option><option value="1px">1px</option><option value="2px">2px</option><option value="3px">3px</option></select><select id="cs-border-style" style="margin-top:4px"><option value="solid">实线</option><option value="dashed">虚线</option><option value="dotted">点线</option><option value="double">双线</option></select></div>' +
      '</div>' +
      '<div class="code-sel-checks"><label class="code-sel-check"><input type="checkbox" id="cs-strike"> 中划线</label><label class="code-sel-check"><input type="checkbox" id="cs-underline"> 下划线</label><label class="code-sel-check"><input type="checkbox" id="cs-wavy"> 波浪线</label><label class="code-sel-check"><input type="checkbox" id="cs-bold"> 加粗</label><label class="code-sel-check"><input type="checkbox" id="cs-italic"> 斜体</label></div>' +
      '<div class="code-sync-actions"><button type="button" class="btn ghost" id="cs-clear-content">清除内容</button><button type="button" class="btn ghost" id="cs-clear-format">清除格式</button><button type="button" class="btn ghost" id="cs-copy-format">复制当前格式</button>' + (state.codePainter ? '<button type="button" class="btn ghost" id="cs-apply-painter">应用格式刷</button>' : '') + '</div>' +
      '<div class="panel-actions"><button type="button" class="btn primary" id="cs-apply">应用到选区</button><button type="button" class="btn ghost" id="cs-cancel">取消</button></div>';
    openEdSheet('选区格式', html);
    var draft = { color: '', background: '', borderColor: '', borderWidth: '', borderStyle: 'solid', fontSize: '', fontFamily: '', strike: false, underline: false, wavy: false, bold: false, italic: false };
    var colors = { color: null, background: null, border: null };
    var body = $('#ed-sheet-body');
    body.addEventListener('click', function (e) {
      var b = e.target.closest('[data-code-pick-color]');
      if (b) {
        var kind = b.getAttribute('data-code-pick-color');
        var initial = kind === 'border' ? (colors.border && (colors.border.color || colors.border.css) || '#4fd1b0') : (kind === 'background' ? (colors.background && (colors.background.css || colors.background.color) || '#ffffff') : (colors.color && (colors.color.color || colors.color.css) || '#4fd1b0'));
        pickStudioColor(kind === 'color' ? '文字颜色' : kind === 'background' ? '文字背景色' : '字符边框色', initial, kind === 'background' ? 'background' : 'color', function (v) {
          colors[kind] = v;
          var show = v.css || v.color || '';
          b.querySelector('i').style.background = show; b.querySelector('span').textContent = show;
        });
      }
    });
    $('#cs-clear-content').addEventListener('click', function () {
      confirmAction('清除选区内容', '将删除选中的代码字符，且不能自动恢复。确定继续？').then(function (ok) {
        if (!ok) return;
        clearCodeContentAt(frame, sel.ranges); closeEdSheet();
      });
    });
    $('#cs-clear-format').addEventListener('click', function () { clearCodeFormatAt(frame, sel.ranges); closeEdSheet(); });
    $('#cs-copy-format').addEventListener('click', function () {
      var st = codeComputedStyleAt(frame); if (!st) { toast('没有可复制的格式', 'fail'); return; }
      state.codePainter = st; closeEdSheet(); toast('已复制格式；选中另一处后打开选区格式，点“应用格式刷”');
    });
    var applyPainter = $('#cs-apply-painter');
    if (applyPainter) applyPainter.addEventListener('click', function () {
      if (!state.codePainter) return;
      addCodeStyle(frame, sel.ranges, state.codePainter); state.codePainter = null; closeEdSheet(); toast('格式刷已应用');
    });
    $('#cs-cancel').addEventListener('click', closeEdSheet);
    $('#cs-apply').addEventListener('click', function () {
      var st = {};
      var ff = $('#cs-font').value; if (ff) st.fontFamily = codeFontCss(ff);
      var fs = $('#cs-size').value; if (fs) st.fontSize = fs;
      if (colors.color) {
        if (colors.color.mode === 'solid' || /^#[0-9a-f]{3,8}$/i.test(colors.color.css || '')) st.color = colors.color.color || colors.color.css;
        else { st.background = colors.color.css; st.backgroundClip = 'text'; st.webkitBackgroundClip = 'text'; st.webkitTextFillColor = 'transparent'; }
      }
      if (colors.background) st.background = colors.background.css || colors.background.color;
      var bw = $('#cs-border-width').value, bs = $('#cs-border-style').value || 'solid';
      var borderColor = colors.border ? (colors.border.color || colors.border.css || 'currentColor') : '';
      if (bw || colors.border) st.border = (bw || '1px') + ' ' + bs + ' ' + (borderColor || 'currentColor');
      if ($('#cs-strike').checked) { st.textDecorationLine = 'line-through'; st.textDecorationColor = colors.color ? (colors.color.color || '') : ''; }
      if ($('#cs-underline').checked || $('#cs-wavy').checked) {
        st.textDecorationLine = (st.textDecorationLine ? st.textDecorationLine + ' ' : '') + 'underline';
        st.textDecorationStyle = $('#cs-wavy').checked ? 'wavy' : 'solid';
        st.textDecorationColor = colors.color ? (colors.color.color || '') : '';
      }
      if ($('#cs-bold').checked) st.fontWeight = '700';
      if ($('#cs-italic').checked) st.fontStyle = 'italic';
      if (!Object.keys(st).length) { toast('没有选择要应用的格式', 'fail'); return; }
      addCodeStyle(frame, sel.ranges, st);
      closeEdSheet(); toast('已应用到 ' + sel.lines + ' 行');
      try { state.tinymce.focus(); } catch (e) {}
    });
  }

  function getCodeDefaults() {
    try { return JSON.parse(localStorage.getItem('studio_code_defaults') || '{}') || {}; } catch (e) { return {}; }
  }
  function saveCodeDefaults(attrs) {
    try { safeStore('studio_code_defaults', JSON.stringify(attrs || {})); } catch (e) {}
  }
  function codeFieldsFromFrame(frame) {
    var rows = parseCodeMeta(frame);
    var ids = { '{name}':'标题', '{category}':'分类', '{created}':'创建', '{creator}':'创建人', '{modified}':'修改', '{modifier}':'修改人', '{lines}':'行数', '{chars}':'字符' };
    var have = {}; rows.forEach(function (r) { have[r.value] = 1; });
    Object.keys(ids).forEach(function (token) { if (!have[token]) rows.push({ label: ids[token], value: token }); });
    return rows;
  }
  function openCodeLayoutPanel(frame) {
    if (!frame) return;
    var rows = codeFieldsFromFrame(frame);
    var titleOn = frame.getAttribute('data-code-title') !== '0';
    var cols = frame.getAttribute('data-code-cols') || '2';
    var metaRows = frame.getAttribute('data-code-rows') || 'auto';
    var density = frame.getAttribute('data-code-density') || 'normal';
    var headFont = frame.getAttribute('data-code-head-font') || frame.getAttribute('data-code-font') || 'mono';
    var headSize = frame.getAttribute('data-code-head-size') || '10.5px';
    var hColor = frame.getAttribute('data-code-head-color') || '';
    var hBg = frame.getAttribute('data-code-head-bg') || '';
    var hBorder = frame.getAttribute('data-code-head-border') || '';
    var lineNos = frame.getAttribute('data-code-line-numbers') !== '0';
    var autoIndent = frame.getAttribute('data-code-auto-indent') !== '0';
    var autoWrap = frame.getAttribute('data-code-wrap') !== 'nowrap';
    var folded = frame.getAttribute('data-code-collapsed') === '1';
    var indent = frame.getAttribute('data-code-indent') || 'space';
    var indentWidth = frame.getAttribute('data-code-indent-width') || '2';
    function fieldRowHtml(row, i) {
      return '<div class="code-field-row" draggable="true" data-layout-field="' + i + '"><input type="checkbox" checked title="显示"><span class="cf-label">' + esc(row.label || '字段') + '</span><span class="cf-token">' + esc(row.value || '') + '</span><button type="button" data-field-up="' + i + '" title="上移">↑</button><button type="button" data-field-down="' + i + '" title="下移">↓</button></div>';
    }
    function canvasHtml() {
      return '<div class="code-canvas"><div class="cc-top"><b>画布</b><span>拖动字段调整顺序 / 布局；下方控件同步调整</span></div><div class="cc-fields" id="cc-fields">' +
        rows.map(function (r, i) { return '<div class="cc-chip" draggable="true" data-canvas-field="' + i + '"><i></i><span>' + esc(r.label || r.value || '字段') + '</span></div>'; }).join('') +
        '</div><div class="cc-quick"><select id="cc-cols">' + [['1','1 列'],['2','2 列'],['3','3 列'],['auto','自适应']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === cols ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
        '<select id="cc-density"><option value="compact"' + (density === 'compact' ? ' selected' : '') + '>紧凑</option><option value="normal"' + (density === 'normal' ? ' selected' : '') + '>标准</option><option value="loose"' + (density === 'loose' ? ' selected' : '') + '>松散</option></select>' +
        '<select id="cc-size">' + codePanelFontSizeOptions(frame.getAttribute('data-code-size') || '14') + '</select>' +
        '<select id="cc-theme">' + CODE_THEMES.map(function (t) { return '<option value="' + t[0] + '"' + (t[0] === frame.getAttribute('data-code-theme') ? ' selected' : '') + '>' + esc(t[1]) + '</option>'; }).join('') + '</select>' +
        '<button type="button" class="btn ghost" id="cc-color">文字色</button><button type="button" class="btn ghost" id="cc-bg">背景色</button></div><div class="cc-footer"><button type="button" class="btn ghost" id="cc-apply-quick">应用画布快速设置</button></div></div>';
    }
    var html = '<div class="code-cfg-section"><h3>标题设置 <small>代码框顶栏信息</small></h3>' +
      '<label class="code-sel-check" style="display:inline-flex;margin-bottom:8px"><input type="checkbox" id="cl-title"' + (titleOn ? ' checked' : '') + '> 显示标题 / 信息栏</label>' +
      '<div class="code-layout-grid"><label>创建人<input id="cl-creator" value="' + esc(frame.getAttribute('data-code-creator') || '') + '"></label><label>修改人<input id="cl-modifier" value="' + esc(frame.getAttribute('data-code-modifier') || '') + '"></label></div>' +
      '<div class="code-field-list" id="code-field-list">' + rows.map(fieldRowHtml).join('') + '</div><div class="cc-footer"><button type="button" class="btn ghost" id="cl-add-field">＋ 添加字段</button><button type="button" class="btn ghost" id="cl-reset-fields">恢复 8 个默认字段</button></div></div>' +
      '<div class="code-cfg-section"><h3>布局与宽窄</h3><div class="code-layout-grid">' +
      '<label>行数<select id="cl-rows">' + [['1','1 行'],['2','2 行'],['3','3 行'],['auto','自适应']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === metaRows ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
      '<label>列数<select id="cl-cols">' + [['1','1 列'],['2','2 列'],['3','3 列'],['auto','自适应']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === cols ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
      '<label>宽窄度<select id="cl-density">' + [['compact','紧凑'],['normal','标准'],['loose','松散']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === density ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label></div></div>' +
      '<div class="code-cfg-section"><h3>标题字体与配色 <small>顶栏字符</small></h3><div class="code-layout-grid">' +
      '<label>字体<select id="cl-head-font">' + codePanelFontOptions(headFont) + '</select></label>' +
      '<label>字号<select id="cl-head-size">' + ['9px','10px','10.5px','11px','12px','14px','16px','18px','20px'].map(function (v) { return '<option value="' + v + '"' + (v === headSize ? ' selected' : '') + '>' + v + '</option>'; }).join('') + '</select></label>' +
      '<label>文字色<button type="button" class="code-color-btn" id="cl-head-color"><i style="background:' + esc(hColor || '#888888') + '"></i><span>' + esc(hColor || '跟随主题') + '</span></button></label>' +
      '<label>背景色<button type="button" class="code-color-btn" id="cl-head-bg"><i style="background:' + esc(hBg || '#f6f8fb') + '"></i><span>' + esc(hBg || '跟随主题') + '</span></button></label>' +
      '<label class="wide">边框色<button type="button" class="code-color-btn" id="cl-head-border"><i style="background:' + esc(hBorder || '#e3e8ef') + '"></i><span>' + esc(hBorder || '跟随主题') + '</span></button></label></div></div>' +
      '<div class="code-cfg-section"><h3>代码行为</h3><div class="code-layout-grid">' +
      '<label>缩进模式<select id="cl-indent"><option value="space"' + (indent === 'space' ? ' selected' : '') + '>Space 空格</option><option value="tab"' + (indent === 'tab' ? ' selected' : '') + '>Tab 制表符</option></select></label>' +
      '<label>缩进宽度<select id="cl-indent-width">' + ['2','4','8'].map(function (v) { return '<option value="' + v + '"' + (v === indentWidth ? ' selected' : '') + '>' + v + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="code-sel-checks"><label class="code-sel-check"><input type="checkbox" id="cl-line-numbers"' + (lineNos ? ' checked' : '') + '> 显示行号</label><label class="code-sel-check"><input type="checkbox" id="cl-auto-indent"' + (autoIndent ? ' checked' : '') + '> 自动缩进</label><label class="code-sel-check"><input type="checkbox" id="cl-wrap"' + (autoWrap ? ' checked' : '') + '> 自动换行</label><label class="code-sel-check"><input type="checkbox" id="cl-fold"' + (folded ? ' checked' : '') + '> 折叠代码块</label></div></div>' +
      '<div class="code-cfg-section"><h3>画布自定义 <small>拖动即可排版</small></h3>' + canvasHtml() + '</div>' +
      '<div class="code-cfg-section"><h3>全文同步</h3><div class="code-sync-actions"><button type="button" class="btn ghost" id="cl-sync">同步样式到全文</button><button type="button" class="btn ghost" id="cl-sync-lang">同步样式与语言到全文</button><button type="button" class="btn ghost" id="cl-hide-heads">隐藏全文标题栏</button></div></div>' +
      '<div class="panel-actions"><button type="button" class="btn ghost" id="cl-save-default">设为新代码框默认</button><button type="button" class="btn ghost" id="cl-cancel">取消</button><button type="button" class="btn primary" id="cl-apply">应用</button></div>';
    openEdSheet('代码框标题与布局', html);
    var body = $('#ed-sheet-body');
    var dragCanvas = null;
    function currentRows() { return rows; }
    function rerenderFields() {
      var list = $('#code-field-list'); if (!list) return;
      list.innerHTML = currentRows().map(fieldRowHtml).join('');
      var cc = $('#cc-fields');
      if (cc) cc.innerHTML = currentRows().map(function (r, i) { return '<div class="cc-chip" draggable="true" data-canvas-field="' + i + '"><i></i><span>' + esc(r.label || r.value || '字段') + '</span></div>'; }).join('');
    }
    function bindDragSort() {
      Array.prototype.forEach.call(body.querySelectorAll('[data-layout-field],[data-canvas-field]'), function (el) {
        el.addEventListener('dragstart', function (e) { el.classList.add('dragging'); e.dataTransfer.setData('text/plain', el.getAttribute('data-layout-field') || el.getAttribute('data-canvas-field')); });
        el.addEventListener('dragend', function () { el.classList.remove('dragging'); Array.prototype.forEach.call(body.querySelectorAll('.drag-over'), function (x) { x.classList.remove('drag-over'); }); });
        el.addEventListener('dragover', function (e) { e.preventDefault(); el.classList.add('drag-over'); });
        el.addEventListener('dragleave', function () { el.classList.remove('drag-over'); });
        el.addEventListener('drop', function (e) {
          e.preventDefault(); el.classList.remove('drag-over');
          var from = Number(e.dataTransfer.getData('text/plain')), to = Number(el.getAttribute('data-layout-field') || el.getAttribute('data-canvas-field'));
          if (!isFinite(from) || !isFinite(to) || from === to) return;
          var moved = rows.splice(from, 1)[0]; if (!moved) return; rows.splice(to, 0, moved);
          rerenderFields(); bindDragSort();
        });
      });
    }
    bindDragSort();
    body.addEventListener('click', function (e) {
      var up = e.target.closest('[data-field-up]'), down = e.target.closest('[data-field-down]');
      if (up || down) {
        var i = Number((up || down).getAttribute(up ? 'data-field-up' : 'data-field-down'));
        var j = i + (up ? -1 : 1); if (j < 0 || j >= rows.length) return;
        var t = rows[i]; rows[i] = rows[j]; rows[j] = t; rerenderFields(); bindDragSort(); return;
      }
      if (e.target.closest('#cl-add-field')) { rows.push({ label: '自定义', value: '' }); rerenderFields(); bindDragSort(); return; }
      if (e.target.closest('#cl-reset-fields')) { rows = codeDefaultMeta(); rerenderFields(); bindDragSort(); return; }
      if (e.target.closest('#cc-color')) { pickStudioColor('代码文字色', frame.getAttribute('data-code-color') || '#24303f', 'color', function (v) { frame.setAttribute('data-code-color', v.color || v.css || '#24303f'); renderCodeFrame(frame); }); return; }
      if (e.target.closest('#cc-bg')) { pickStudioColor('代码背景色', frame.getAttribute('data-code-bg') || '#ffffff', 'background', function (v) { frame.setAttribute('data-code-bg', v.css || v.color || '#ffffff'); renderCodeFrame(frame); }); return; }
      if (e.target.closest('#cl-head-color')) { pickStudioColor('标题文字色', hColor || '#24303f', 'color', function (v) { hColor = v.color || v.css; var b = $('#cl-head-color'); b.querySelector('i').style.background = hColor; b.querySelector('span').textContent = hColor; }); return; }
      if (e.target.closest('#cl-head-bg')) { pickStudioColor('标题背景色', hBg || '#f6f8fb', 'background', function (v) { hBg = v.css || v.color; var b = $('#cl-head-bg'); b.querySelector('i').style.background = hBg; b.querySelector('span').textContent = hBg; }); return; }
      if (e.target.closest('#cl-head-border')) { pickStudioColor('标题边框色', hBorder || '#e3e8ef', 'color', function (v) { hBorder = v.color || v.css; var b = $('#cl-head-border'); b.querySelector('i').style.background = hBorder; b.querySelector('span').textContent = hBorder; }); return; }
      if (e.target.closest('#cc-apply-quick')) {
        cols = $('#cc-cols').value; density = $('#cc-density').value;
        frame.setAttribute('data-code-cols', cols);
        frame.setAttribute('data-code-density', density);
        frame.setAttribute('data-code-size', $('#cc-size').value);
        frame.setAttribute('data-code-theme', $('#cc-theme').value);
        var clSel = $('#cl-cols'), clDen = $('#cl-density'); if (clSel) clSel.value = cols; if (clDen) clDen.value = density;
        renderCodeFrame(frame); highlightCodeFrame(frame); toast('画布快速设置已应用'); return;
      }
      if (e.target.closest('#cl-sync')) { syncCodeStyle(frame, false); return; }
      if (e.target.closest('#cl-sync-lang')) { syncCodeStyle(frame, true); return; }
      if (e.target.closest('#cl-hide-heads')) { codeFrames().forEach(function (f) { f.setAttribute('data-code-title', '0'); renderCodeFrame(f); }); setDirty(true); toast('已隐藏全文标题栏'); return; }
      if (e.target.closest('#cl-save-default')) {
        saveCodeDefaults({ lineNumbers: $('#cl-line-numbers').checked, autoIndent: $('#cl-auto-indent').checked, wrap: $('#cl-wrap').checked, indent: $('#cl-indent').value, indentWidth: $('#cl-indent-width').value, cols: $('#cl-cols').value, rows: $('#cl-rows').value, density: $('#cl-density').value, meta: rows });
        toast('已保存为新代码框默认配置'); return;
      }
      if (e.target.closest('#cl-cancel')) { closeEdSheet(); return; }
      if (e.target.closest('#cl-apply')) {
        frame.setAttribute('data-code-title', $('#cl-title').checked ? '1' : '0');
        frame.setAttribute('data-code-creator', $('#cl-creator').value.trim());
        frame.setAttribute('data-code-modifier', $('#cl-modifier').value.trim());
        frame.setAttribute('data-code-cols', $('#cl-cols').value);
        frame.setAttribute('data-code-rows', $('#cl-rows').value);
        frame.setAttribute('data-code-density', $('#cl-density').value);
        frame.setAttribute('data-code-head-font', $('#cl-head-font').value);
        frame.setAttribute('data-code-head-size', $('#cl-head-size').value);
        if (hColor) frame.setAttribute('data-code-head-color', hColor); else frame.removeAttribute('data-code-head-color');
        if (hBg) frame.setAttribute('data-code-head-bg', hBg); else frame.removeAttribute('data-code-head-bg');
        if (hBorder) frame.setAttribute('data-code-head-border', hBorder); else frame.removeAttribute('data-code-head-border');
        frame.setAttribute('data-code-line-numbers', $('#cl-line-numbers').checked ? '1' : '0');
        frame.setAttribute('data-code-auto-indent', $('#cl-auto-indent').checked ? '1' : '0');
        frame.setAttribute('data-code-wrap', $('#cl-wrap').checked ? 'wrap' : 'nowrap');
        if ($('#cl-fold').checked) frame.setAttribute('data-code-collapsed', '1'); else frame.removeAttribute('data-code-collapsed');
        frame.setAttribute('data-code-indent', $('#cl-indent').value);
        frame.setAttribute('data-code-indent-width', $('#cl-indent-width').value);
        var kept = rows.filter(function (r, i) { var cb = body.querySelector('[data-layout-field="' + i + '"] input[type=checkbox]'); return cb ? cb.checked : true; });
        frame.setAttribute('data-code-meta', JSON.stringify(kept.length ? kept : codeDefaultMeta()));
        markCodeModified(frame); renderCodeFrame(frame); highlightCodeFrame(frame); updateCodeGutter(frame); setDirty(true); closeEdSheet(); toast('标题与布局已应用');
      }
    });
  }
  function openCodeManager() {
    if (!state.tinymce) return;
    var frames = codeFrames();
    if (!frames.length) { toast('本文还没有代码框', 'fail'); return; }
    var html = '<div class="code-list">' + frames.map(function (f, i) {
      return '<label><input type="checkbox" data-code-pick="' + i + '"> <b>' + esc(f.getAttribute('data-code-name') || ('代码框 ' + (i+1))) + '</b> <span class="hint">' + esc((f.getAttribute('data-code-lines') || '0') + ' 行 · ' + (f.getAttribute('data-code-chars') || '0') + ' 字') + '</span></label>';
    }).join('') + '</div>' +
      '<div class="field-row"><label>主题</label><select id="bulk-code-theme">' + CODE_THEMES.map(function (t) { return '<option value="' + t[0] + '">' + esc(t[1]) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field-row"><label>格式</label><select id="bulk-code-lang"><option value="">保持不变</option>' + langOptionsHtml('').replace(' selected','') + '</select></div>' +
      '<div class="panel-actions"><button class="btn ghost" id="bulk-code-checkall" type="button">全选</button><button class="btn primary" id="bulk-code-apply" type="button">应用到选中</button></div>';
    openEdSheet('批量代码框', html);
    $('#bulk-code-checkall').addEventListener('click', function () { Array.prototype.forEach.call(document.querySelectorAll('[data-code-pick]'), function (x) { x.checked = true; }); });
    $('#bulk-code-apply').addEventListener('click', function () {
      var theme = $('#bulk-code-theme').value, lang = $('#bulk-code-lang').value, n = 0;
      codeFrames().forEach(function (f, i) { var cb = document.querySelector('[data-code-pick="' + i + '"]'); if (!cb || !cb.checked) return; f.setAttribute('data-code-theme', theme); if (lang) f.setAttribute('data-code-lang', lang); renderCodeFrame(f); highlightCodeFrame(f); n++; });
      setDirty(true); closeEdSheet(); toast('已更新 ' + n + ' 个代码框');
    });
  }
  function openLangOrderPanel() {
    var order = codeLangOrder();
    function render(arr) {
      var h = '<p class="hint">上下移动调整语言下拉顺序，保存后记住当前设备。</p><div class="code-list">' + arr.map(function (id, i) {
        return '<div style="display:flex;align-items:center;gap:6px;border:1px solid var(--line);border-radius:7px;padding:5px 7px"><span style="flex:1;font-size:11px">' + esc(codeLangLabel(id)) + '</span><button class="eq-btn" data-lang-up="' + i + '" type="button">↑</button><button class="eq-btn" data-lang-down="' + i + '" type="button">↓</button></div>';
      }).join('') + '</div><div class="panel-actions"><button class="btn primary" id="lang-order-save" type="button">保存排序</button></div>';
      openEdSheet('代码语言排序', h);
      $('#ed-sheet-body').addEventListener('click', function (e) {
        var up = e.target.closest('[data-lang-up]'), down = e.target.closest('[data-lang-down]');
        if (!up && !down) return;
        var i = Number((up || down).getAttribute(up ? 'data-lang-up' : 'data-lang-down'));
        var j = i + (up ? -1 : 1); if (j < 0 || j >= arr.length) return;
        var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp; render(arr);
      });
      $('#lang-order-save').addEventListener('click', function () { saveCodeLangOrder(arr); closeEdSheet(); toast('代码语言排序已保存'); });
    }
    render(order);
  }
  function ensureBlockInsertionPoint() {
    if (!state.tinymce) return;
    var frame = frameFromSelection();
    if (!frame) return;
    var doc = state.tinymce.getDoc();
    var next = frame.nextElementSibling;
    if (!next) {
      next = doc.createElement('p'); next.innerHTML = '<br>';
      frame.parentNode.insertBefore(next, frame.nextSibling);
    }
    var r = doc.createRange(); r.setStart(next, 0); r.collapse(true);
    state.tinymce.selection.setRng(r);
    state.richSel = null;
  }
  function insertRichCode() {
    if (state.mode === 'markdown') { insertMarkdownAtCursor('\n```javascript\n\n```\n'); return; }
    if (!state.tinymce) return;
    restoreRichSelection();
    ensureBlockInsertionPoint();
    var count = codeFrames().length + 1;
    var created = nowCodeTime();
    var name = '代码框 ' + count;
    var defaults = getCodeDefaults();
    var frame = state.tinymce.getDoc().createElement('div');
    frame.className = 'tm-code-frame';
    frame.setAttribute('data-code-theme', getCodeDefaultTheme());
    frame.setAttribute('data-code-lang', 'auto');
    frame.setAttribute('data-code-name', name);
    frame.setAttribute('data-code-category', '代码');
    frame.setAttribute('data-code-created', created);
    frame.setAttribute('data-code-modified', '');
    frame.setAttribute('data-code-font', 'mono');
    frame.setAttribute('data-code-size', '14');
    frame.setAttribute('data-code-line-numbers', defaults.lineNumbers === false ? '0' : '1');
    frame.setAttribute('data-code-auto-indent', defaults.autoIndent === false ? '0' : '1');
    frame.setAttribute('data-code-indent', defaults.indent === 'tab' ? 'tab' : 'space');
    frame.setAttribute('data-code-indent-width', String(defaults.indentWidth || '2'));
    frame.setAttribute('data-code-cols', defaults.cols || '2');
    frame.setAttribute('data-code-rows', defaults.rows || 'auto');
    frame.setAttribute('data-code-density', defaults.density || 'normal');
    frame.setAttribute('data-code-wrap', defaults.wrap === false ? 'nowrap' : 'wrap');
    if (Array.isArray(defaults.meta) && defaults.meta.length) frame.setAttribute('data-code-meta', JSON.stringify(defaults.meta));
    frame.setAttribute('data-code-creator', (state.user && state.user.login) || '');
    frame.setAttribute('data-code-modified', '');
    if (!frame.getAttribute('data-code-meta')) frame.setAttribute('data-code-meta', JSON.stringify(codeDefaultMeta()));
    frame.setAttribute('contenteditable', 'false');
    frame.innerHTML = codeHeadHtml(frame) + '<pre class="tm-code-body" contenteditable="true" spellcheck="false"><br></pre>';
    state.tinymce.insertContent('<p><br></p>' + frame.outerHTML + '<p><br></p>');
    refreshCodeMeta();
    setDirty(true);
    var frames = codeFrames(); var target = frames[frames.length - 1];
    setTimeout(function () {
      try {
        if (target) {
          var bodyEl = target.querySelector('.tm-code-body') || target;
          state.tinymce.focus();
          var r = state.tinymce.getDoc().createRange();
          r.selectNodeContents(bodyEl); r.collapse(true);
          state.tinymce.selection.setRng(r);
        }
      } catch (e) {}
    }, 80);
    toast('代码框已插入，直接输入即可；顶栏可切换主题和格式');
  }
  function makeImageFigure(url, alt, name) {
    var caption = esc(name || alt || '图片');
    var fig = '<figure class="tm-ed-img" data-width="100" data-opacity="1" data-fit="cover" data-posx="50" data-posy="50" data-border="0" data-border-color="#dfe3e8" data-bg="transparent"><div class="tm-img-crop" style="aspect-ratio:auto"><img src="' + esc(url) + '" alt="' + esc(alt || '') + '"></div><figcaption>' + caption + '</figcaption></figure><p><br></p>';
    return fig;
  }
  function insertRichImage(url, name, alt) {
    if (!state.tinymce || state.mode === 'markdown') { insertMarkdownAtCursor('![' + (alt || name || '图片') + '](' + url + ')'); return; }
    restoreRichSelection();
    ensureBlockInsertionPoint();
    state.tinymce.insertContent(makeImageFigure(url, alt || name, name));
    setDirty(true);
    var figs = state.tinymce.dom.select('figure.tm-ed-img');
    var fig = figs[figs.length - 1];
    setTimeout(function () { if (fig) openImagePanel(fig); }, 60);
  }
  function openImagePanel(fig) {
    if (!fig) return;
    state.activeImage = fig;
    var img = fig.querySelector('img'); if (!img) return;
    var crop = fig.querySelector('.tm-img-crop') || fig;
    var width = parseInt(String(fig.style.width || fig.getAttribute('data-width') || '100'), 10) || 100;
    var opacity = parseFloat(fig.style.opacity || fig.getAttribute('data-opacity') || '1') || 1;
    var border = parseInt(String(fig.style.borderWidth || fig.getAttribute('data-border') || '0'), 10) || 0;
    var borderColor = (fig.getAttribute('data-border-color') || '#dfe3e8');
    var bg = (fig.getAttribute('data-bg') || 'transparent');
    var bgTransparent = bg === 'transparent';
    var borderTransparent = borderColor === 'transparent';
    var aspect = (fig.getAttribute('data-aspect') || 'auto');
    var posx = parseInt(fig.getAttribute('data-posx') || '50', 10);
    var posy = parseInt(fig.getAttribute('data-posy') || '50', 10);
    var caption = fig.querySelector('figcaption') ? fig.querySelector('figcaption').textContent : '';
    var altText = img.getAttribute('alt') || '';
    var rotate = parseInt(fig.getAttribute('data-rotate') || '0', 10) || 0;
    var flipX = fig.getAttribute('data-flipx') === '1'; var flipY = fig.getAttribute('data-flipy') === '1';
    function colorInputs(id, val, label) { return '<input type="color" id="' + id + '" aria-label="' + label + '" value="' + (val === 'transparent' ? '#ffffff' : val) + '"><button class="btn ghost" data-img-clear="' + id + '" type="button" aria-label="将' + label + '设为透明">透明</button>'; }
    var html = '<div class="field-row"><label>宽度</label><input type="range" id="img-width" aria-label="图片宽度百分比" min="20" max="100" value="' + width + '"><span id="img-width-v" class="hint">' + width + '%</span></div>' +
      '<div class="field-row"><label>透明度</label><input type="range" id="img-opacity" aria-label="图片透明度百分比" min="10" max="100" value="' + Math.round(opacity*100) + '"><span id="img-opacity-v" class="hint">' + Math.round(opacity*100) + '%</span></div>' +
      '<div class="field-row"><label>边框宽度</label><input type="range" id="img-border" aria-label="图片边框宽度" min="0" max="16" value="' + border + '"><span id="img-border-v" class="hint">' + border + 'px</span></div>' +
      '<div class="field-row"><label>边框色</label>' + colorInputs('img-border-color', borderColor, '图片边框色') + '</div>' +
      '<div class="field-row"><label>背景色</label>' + colorInputs('img-bg', bg, '图片背景色') + '</div>' +
      '<div class="field-row"><label>裁剪比例</label><select id="img-aspect" aria-label="图片裁剪比例"><option value="auto">原始比例</option><option value="1/1">1:1 方形</option><option value="4/3">4:3</option><option value="16/9">16:9</option><option value="3/4">3:4 竖版</option><option value="9/16">9:16 竖屏</option></select></div>' +
      '<div class="field-row"><label>裁剪位置</label><input type="range" id="img-posx" aria-label="图片水平裁剪位置" min="0" max="100" value="' + posx + '"><span class="hint" id="img-posx-v">左右 ' + posx + '%</span></div>' +
      '<div class="field-row"><label>上下位置</label><input type="range" id="img-posy" aria-label="图片垂直裁剪位置" min="0" max="100" value="' + posy + '"><span class="hint" id="img-posy-v">上下 ' + posy + '%</span></div>' +
      '<div class="field-row"><label>替代文字（alt）</label><input type="text" id="img-alt" aria-label="图片替代文字" value="' + esc(altText) + '" placeholder="图片内容描述，便于无障碍与 SEO"></div>' +
      '<div class="field-row"><label>旋转角度</label><select id="img-rotate" aria-label="图片旋转角度"><option value="0">0°</option><option value="90">90°</option><option value="180">180°</option><option value="270">270°</option></select></div>' +
      '<div class="field-row"><label>翻转</label><div class="swatches"><label class="check"><input type="checkbox" id="img-flipx"> 水平翻转</label><label class="check"><input type="checkbox" id="img-flipy"> 垂直翻转</label></div></div>' +
      '<div class="field-row"><label>图片说明</label><input type="text" id="img-caption" aria-label="图片说明" value="' + esc(caption) + '"></div>' +
      '<div class="panel-actions"><button class="btn ghost" id="img-reset" type="button">恢复默认</button><button class="btn primary" id="img-done" type="button">完成</button></div>';
    openEdSheet('图片设置', html);
    $('#img-aspect').value = aspect;
    $('#img-rotate').value = [0, 90, 180, 270].indexOf(rotate) >= 0 ? String(rotate) : '0';
    $('#img-flipx').checked = flipX; $('#img-flipy').checked = flipY;
    function apply() {
      var w = $('#img-width').value + '%';
      fig.style.width = w; fig.setAttribute('data-width', $('#img-width').value);
      fig.style.opacity = $('#img-opacity').value / 100; fig.setAttribute('data-opacity', $('#img-opacity').value / 100);
      fig.style.borderWidth = $('#img-border').value + 'px'; fig.style.borderStyle = 'solid';
      fig.style.borderColor = borderTransparent ? 'transparent' : $('#img-border-color').value;
      fig.setAttribute('data-border', $('#img-border').value); fig.setAttribute('data-border-color', borderTransparent ? 'transparent' : $('#img-border-color').value);
      fig.style.backgroundColor = bgTransparent ? 'transparent' : $('#img-bg').value;
      fig.setAttribute('data-bg', bgTransparent ? 'transparent' : $('#img-bg').value);
      var a = $('#img-aspect').value; crop.style.aspectRatio = a === 'auto' ? '' : a; fig.setAttribute('data-aspect', a);
      img.style.objectFit = a === 'auto' ? 'contain' : 'cover'; img.style.objectPosition = $('#img-posx').value + '% ' + $('#img-posy').value + '%';
      var rot = parseInt($('#img-rotate').value, 10) || 0;
      var sx = $('#img-flipx').checked ? -1 : 1, sy = $('#img-flipy').checked ? -1 : 1;
      var tf = []; if (rot) tf.push('rotate(' + rot + 'deg)'); if (sx !== 1 || sy !== 1) tf.push('scale(' + sx + ',' + sy + ')');
      img.style.transform = tf.join(' '); fig.setAttribute('data-rotate', String(rot));
      fig.setAttribute('data-flipx', sx === -1 ? '1' : '0'); fig.setAttribute('data-flipy', sy === -1 ? '1' : '0');
      var alt = $('#img-alt').value; img.setAttribute('alt', alt); fig.setAttribute('data-alt', alt);
      fig.setAttribute('data-posx', $('#img-posx').value); fig.setAttribute('data-posy', $('#img-posy').value);
      var cap = $('#img-caption').value; var fc = fig.querySelector('figcaption');
      if (cap) {
        if (!fc) { fc = document.createElement('figcaption'); fig.appendChild(fc); }
        fc.textContent = cap;
      } else if (fc && fc.parentNode) {
        fc.parentNode.removeChild(fc);
      }
      setDirty(true);
    }
    ['img-width','img-opacity','img-border','img-border-color','img-bg','img-aspect','img-posx','img-posy','img-alt','img-rotate','img-flipx','img-flipy','img-caption'].forEach(function (id) {
      var el = $('#' + id); if (el) el.addEventListener('input', apply); if (el) el.addEventListener('change', apply);
    });
    $('#img-width').addEventListener('input', function () { $('#img-width-v').textContent = this.value + '%'; });
    $('#img-opacity').addEventListener('input', function () { $('#img-opacity-v').textContent = this.value + '%'; });
    $('#img-border').addEventListener('input', function () { $('#img-border-v').textContent = this.value + 'px'; });
    $('#img-posx').addEventListener('input', function () { if ($('#img-posx-v')) $('#img-posx-v').textContent = '左右 ' + this.value + '%'; });
    $('#img-posy').addEventListener('input', function () { if ($('#img-posy-v')) $('#img-posy-v').textContent = '上下 ' + this.value + '%'; });
    $('#img-border-color').addEventListener('input', function () { borderTransparent = false; apply(); });
    $('#img-bg').addEventListener('input', function () { bgTransparent = false; apply(); });
    $('#ed-sheet-body').addEventListener('click', function (e) {
      var clear = e.target.closest('[data-img-clear]'); if (clear) {
        var cid = clear.getAttribute('data-img-clear');
        var c = $('#' + cid); if (c) c.value = '#ffffff';
        if (cid === 'img-bg') bgTransparent = true; else if (cid === 'img-border-color') borderTransparent = true;
        apply();
      }
    });
    $('#img-reset').addEventListener('click', function () {
      $('#img-width').value = 100; $('#img-width-v').textContent = '100%';
      $('#img-opacity').value = 100; $('#img-opacity-v').textContent = '100%';
      $('#img-border').value = 0; $('#img-border-v').textContent = '0px';
      $('#img-border-color').value = '#dfe3e8'; borderTransparent = false;
      $('#img-bg').value = '#ffffff'; bgTransparent = true;
      $('#img-aspect').value = 'auto';
      $('#img-rotate').value = '0'; $('#img-flipx').checked = false; $('#img-flipy').checked = false;
      $('#img-posx').value = 50; $('#img-posx-v').textContent = '左右 50%';
      $('#img-posy').value = 50; $('#img-posy-v').textContent = '上下 50%';
      fig.removeAttribute('style'); ['data-width','data-opacity','data-aspect','data-posx','data-posy','data-border','data-border-color','data-bg','data-rotate','data-flipx','data-flipy'].forEach(function (a) { fig.removeAttribute(a); });
      crop.style.aspectRatio=''; img.style.objectFit=''; img.style.objectPosition=''; img.style.transform='';
      apply();
    });
    $('#img-done').addEventListener('click', function () { apply(); closeEdSheet(); });
  }
  function openFormatPanel() {
    var colors = ['#111827','#374151','#6b7280','#dc2626','#ea580c','#ca8a04','#16a34a','#0891b2','#2563eb','#7c3aed'];
    var bgs = ['#ffffff','#f8fafc','#fef3c7','#dcfce7','#dbeafe','#fce7f3','#ede9fe','#e5e7eb','#111827','#fef2f2'];
    var html = '<div class="field-row"><label>对齐</label><div class="swatches"><button class="btn ghost" data-fmt="alignleft" type="button">左</button><button class="btn ghost" data-fmt="aligncenter" type="button">中</button><button class="btn ghost" data-fmt="alignright" type="button">右</button><button class="btn ghost" data-fmt="justify" type="button">两端</button></div></div>' +
      '<div class="field-row"><label>缩进</label><div class="swatches"><button class="btn ghost" data-fmt="indent" type="button">增加缩进</button><button class="btn ghost" data-fmt="outdent" type="button">减少缩进</button></div></div>' +
      '<div class="field-row"><label>字号</label><select id="fmt-fontsize" aria-label="字号"><option value="">选择字号</option><option value="12px">12px</option><option value="14px">14px</option><option value="16px">16px</option><option value="18px">18px</option><option value="20px">20px</option><option value="24px">24px</option><option value="28px">28px</option><option value="32px">32px</option></select></div>' +
      '<div class="field-row" style="align-items:flex-start"><label>文字色</label><div class="swatches">' + colors.map(function (c) { return '<button class="swatch" data-fmt-color="' + c + '" aria-label="文字色 ' + c + '" style="background:' + c + '" type="button"></button>'; }).join('') + '</div></div>' +
      '<div class="field-row" style="align-items:flex-start"><label>背景色</label><div class="swatches">' + bgs.map(function (c) { return '<button class="swatch" data-fmt-bg="' + c + '" aria-label="背景色 ' + c + '" style="background:' + c + '" type="button"></button>'; }).join('') + '</div></div>' +
      '<div class="field-row"><label>样式</label><div class="swatches"><button class="btn ghost" data-fmt="bold" type="button">加粗</button><button class="btn ghost" data-fmt="italic" type="button">斜体</button><button class="btn ghost" data-fmt="underline" type="button">下划线</button><button class="btn ghost" data-fmt="strike" type="button">中划线</button><button class="btn ghost" data-fmt="clear" type="button">清除格式</button></div></div>' +
      '<div class="panel-actions"><button class="btn primary" id="fmt-close" type="button">完成</button></div>';
    openEdSheet('批量格式', html);
    $('#ed-sheet-body').addEventListener('click', function (e) {
      var f = e.target.closest('[data-fmt]'); var c = e.target.closest('[data-fmt-color]'); var b = e.target.closest('[data-fmt-bg]');
      if (f) { applyRichFormat(f.getAttribute('data-fmt')); }
      else if (c) { applyRichColor('foreColor', c.getAttribute('data-fmt-color')); }
      else if (b) { applyRichColor('hiliteColor', b.getAttribute('data-fmt-bg')); }
    });
    var fs = $('#fmt-fontsize'); fs.addEventListener('change', function () { if (this.value) applyRichFontSize(this.value); });
    $('#fmt-close').addEventListener('click', closeEdSheet);
  }
  function openInsertPanel() {
    var groups = [
      { id: 'visual', title: '数据与可视化', desc: '3D 数字孪生、图表、画板与表格', open: true, items: [
        ['scene3d', '🌐 3D 场景 / 数字孪生', '3D 场景 数字孪生 月球 太阳系 交通 twin'],
        ['chart', '📈 动态图表', '图表 chart 数据 折线 柱状'],
        ['board', '🎨 画板 / 手绘', '画板 手绘 白板 board'],
        ['table', '▦ 插入表格', '表格 table 行列'],
        ['tabledit', '✎ 表格行列编辑', '表格 编辑 行列 合并']
      ]},
      { id: 'media', title: '媒体与附件', desc: '图片、视频、音频和文件附件', open: true, items: [
        ['image', '🖼 图片', '图片 媒体 图片库 image'],
        ['video', '▶ 视频', '视频 媒体 播放 video'],
        ['audio', '♪ 音频', '音频 媒体 播放 audio'],
        ['file', '📎 文件附件', '文件 附件 下载 file']
      ]},
      { id: 'content', title: '内容块', desc: '代码、提示框、引用、批注与链接', open: false, items: [
        ['callout', '💡 提示框', '提示框 callout 提示 警告 信息 样式'],
        ['codeblock', '⌘ 代码框', '代码 语法高亮 code'],
        ['quote', '❝ 引用', '引用 quote 引用块'],
        ['annotation', '✎ 批注', '批注 annotation 标注'],
        ['link', '🔗 软链接', '链接 link 跳转'],
        ['hr', '— 分割线', '分割线 hr']
      ]}
    ];
    var html = '<div class="insert-panel-head"><input type="search" id="ed-insert-search" class="insert-search" placeholder="搜索功能：3D、提示框、图表、代码…" aria-label="搜索插入功能" autocomplete="off"><span class="hint">点击已有提示框或 3D 场景可直接再次编辑</span></div>' +
      '<div class="ed-insert-groups" id="ed-insert-groups">' + groups.map(function (g) {
        return '<details class="ed-insert-group" data-insert-group="' + g.id + '"' + (g.open ? ' open' : '') + '><summary><span>' + esc(g.title) + '</span><small>' + esc(g.desc) + '</small></summary><div class="swatches insert-grid">' + g.items.map(function (it) {
          return '<button class="btn ghost insert-item" data-insert="' + it[0] + '" data-insert-search="' + esc((it[1] + ' ' + it[2]).toLowerCase()) + '" type="button">' + esc(it[1]) + '</button>';
        }).join('') + '</div></details>';
      }).join('') + '<div class="hint insert-empty" id="ed-insert-empty" hidden>没有匹配的功能，试试“3D”“提示框”“图表”。</div></div>';
    openEdSheet('插入内容', html);
    var search = $('#ed-insert-search');
    if (search) search.addEventListener('input', function () {
      var q = String(this.value || '').trim().toLowerCase(); var any = false;
      $$('.ed-insert-group').forEach(function (g) {
        var visible = 0;
        $$('.insert-item', g).forEach(function (b) { var hit = !q || (b.getAttribute('data-insert-search') || '').indexOf(q) >= 0; b.hidden = !hit; if (hit) visible++; });
        g.hidden = !!q && visible === 0; if (q && visible) g.open = true; if (visible) any = true;
      });
      var empty = $('#ed-insert-empty'); if (empty) empty.hidden = any;
    });
    // 使用 onclick 覆盖而非重复 addEventListener，避免反复打开面板时同一点击触发多次。
    $('#ed-sheet-body').onclick = function (e) {
      var b = e.target.closest('[data-insert]'); if (!b) return;
      var kind = b.getAttribute('data-insert');
      if (kind === 'image') { closeEdSheet(); rememberRichSelection(); openMediaPicker('insert', 'image'); }
      else if (kind === 'video') { closeEdSheet(); rememberRichSelection(); openMediaPicker('insert', 'video'); }
      else if (kind === 'audio') { closeEdSheet(); rememberRichSelection(); openMediaPicker('insert', 'audio'); }
      else if (kind === 'codeblock') { closeEdSheet(); insertRichCode(); }
      else if (kind === 'table') { closeEdSheet(); openInsertTable(); }
      else if (kind === 'tabledit') { closeEdSheet(); openTableTools(); }
      else if (kind === 'link') { closeEdSheet(); openLinkDialog(); }
      else if (kind === 'quote') { closeEdSheet(); applyRichFormat('quote'); }
      else if (kind === 'hr') { closeEdSheet(); richAction('hr'); }
      else if (kind === 'file') { closeEdSheet(); $('#file-attach').click(); }
      else if (kind === 'annotation') { closeEdSheet(); openAnnotationPanel(); }
      else if (kind === 'callout') { closeEdSheet(); openCalloutPanel(); }
      else if (kind === 'chart') { closeEdSheet(); openChartBuilder(); }
      else if (kind === 'board') { closeEdSheet(); rememberRichSelection(); openWhiteboard(); }
      else if (kind === 'scene3d') { closeEdSheet(); rememberRichSelection(); openScene3d(); }
    };
  }
  function openCalloutPanel(existing) {
    var kindColors = { info: '#0ea5a4', tip: '#38bdf8', warn: '#f59e0b', success: '#22c55e', danger: '#ef4444', note: '#8b5cf6' };
    var kinds = [['info', '信息 / 提示'], ['tip', '技巧 / 小贴士'], ['warn', '注意 / 警告'], ['success', '成功 / 完成'], ['danger', '危险 / 错误'], ['note', '笔记 / 引用']];
    var existingKind = 'info', title = '', text = '', icon = '', accent = kindColors.info, bg = '#ffffff', bgTransparent = true, textColor = '#1f2937', textTheme = true, size = '', font = 'inherit', radius = '10', align = 'left';
    if (existing) {
      var cls = ' ' + (existing.className || '') + ' ';
      kinds.forEach(function (k) { if (cls.indexOf(' ' + k[0] + ' ') >= 0) existingKind = k[0]; });
      if (cls.indexOf(' warn ') >= 0) existingKind = 'warn';
      title = existing.getAttribute('data-callout-title') || '';
      if (!title) { var st = existing.querySelector('strong'); if (st) title = st.textContent || ''; }
      text = existing.getAttribute('data-callout-text') || '';
      if (!text) { var ps = existing.querySelectorAll('p'); if (ps.length) text = Array.prototype.map.call(ps, function (p) { return p.textContent || ''; }).join('\n'); else if (!existing.querySelector('strong')) text = existing.textContent || ''; }
      icon = existing.getAttribute('data-callout-icon') || '';
      accent = existing.getAttribute('data-callout-accent') || existing.style.borderLeftColor || kindColors[existingKind];
      if (!/^#[0-9a-f]{6}$/i.test(accent)) accent = kindColors[existingKind];
      var bgAttr = existing.getAttribute('data-callout-bg');
      if (bgAttr === 'transparent' || (!bgAttr && !existing.style.backgroundColor)) bgTransparent = true;
      else { var b = normalizeColor(bgAttr || existing.style.backgroundColor, '#ffffff'); if (b) { bg = b; bgTransparent = false; } }
      var tcAttr = existing.getAttribute('data-callout-text-color');
      if (tcAttr && /^#[0-9a-f]{6}$/i.test(tcAttr)) { textColor = tcAttr; textTheme = false; }
      size = existing.getAttribute('data-callout-size') || '';
      font = existing.getAttribute('data-callout-font') || 'inherit';
      radius = existing.getAttribute('data-callout-radius') || '10';
      align = existing.getAttribute('data-callout-align') || 'left';
    }
    function options(list, val) { return list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(val) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); }
    var html = '<div class="callout-editor-grid">' +
      '<label class="field-row"><span>类型</span><select id="callout-kind" aria-label="提示框类型">' + options(kinds, existingKind) + '</select></label>' +
      '<label class="field-row"><span>图标</span><select id="callout-icon" aria-label="提示框图标">' + options([['', '无'], ['💡', '💡 提示'], ['📌', '📌 重点'], ['⚠️', '⚠️ 警告'], ['✅', '✅ 完成'], ['❌', '❌ 错误'], ['🧭', '🧭 指南'], ['🔔', '🔔 通知'], ['🧩', '🧩 模块']], icon) + '</select></label>' +
      '</div>' +
      '<div class="field-row"><label>标题</label><input type="text" id="callout-title" aria-label="提示框标题" value="' + esc(title) + '" placeholder="可留空"></div>' +
      '<div class="field-row" style="align-items:flex-start"><label>内容</label><textarea id="callout-text" aria-label="提示框内容" rows="4" placeholder="写一段提示、注意事项或结论…">' + esc(text) + '</textarea></div>' +
      '<div class="callout-editor-grid">' +
      '<label class="field-row"><span>强调色 / 左侧边条</span><input type="color" id="callout-accent" aria-label="提示框强调色" value="' + esc(accent) + '"></label>' +
      '<label class="field-row"><span>背景色</span><input type="color" id="callout-bg" aria-label="提示框背景色" value="' + esc(bg) + '"></label>' +
      '</div>' +
      '<div class="callout-editor-checks"><label class="check"><input type="checkbox" id="callout-bg-transparent"' + (bgTransparent ? ' checked' : '') + '> 背景跟随主题</label>' +
      '<label class="field-row"><span>文字色</span><input type="color" id="callout-text-color" aria-label="提示框文字色" value="' + esc(textColor) + '"></label>' +
      '<label class="check"><input type="checkbox" id="callout-text-theme"' + (textTheme ? ' checked' : '') + '> 文字色跟随主题</label></div>' +
      '<div class="callout-editor-grid">' +
      '<label class="field-row"><span>字号</span><select id="callout-size" aria-label="提示框字号">' + options([['', '默认'], ['13px', '13 px 小'], ['14px', '14 px'], ['16px', '16 px'], ['18px', '18 px 大'], ['20px', '20 px 更大'], ['24px', '24 px 标题级']], size) + '</select></label>' +
      '<label class="field-row"><span>文字类型</span><select id="callout-font" aria-label="提示框文字类型">' + options([['inherit', '跟随主题'], ['sans', '无衬线 Sans'], ['serif', '衬线 Serif'], ['mono', '等宽 Mono']], font) + '</select></label>' +
      '</div>' +
      '<div class="callout-editor-grid">' +
      '<label class="field-row"><span>圆角</span><select id="callout-radius" aria-label="提示框圆角">' + options([['0', '直角'], ['6', '6 px'], ['10', '10 px'], ['14', '14 px'], ['20', '20 px'], ['999', '胶囊']], radius) + '</select></label>' +
      '<label class="field-row"><span>对齐</span><select id="callout-align" aria-label="提示框对齐">' + options([['left', '左对齐'], ['center', '居中'], ['right', '右对齐']], align) + '</select></label>' +
      '</div>' +
      '<p class="hint">点击文章中已有提示框可再次打开此面板编辑全部样式。</p>' +
      '<div class="panel-actions"><button class="btn ghost" id="callout-cancel" type="button">取消</button><button class="btn primary" id="callout-insert" type="button">' + (existing ? '保存修改' : '插入提示框') + '</button></div>';
    openEdSheet('提示框', html);
    var kindSel = $('#callout-kind'); var accentEl = $('#callout-accent');
    if (kindSel) kindSel.addEventListener('change', function () { if (!existing && kindSel.value && kindColors[kindSel.value]) accentEl.value = kindColors[kindSel.value]; });
    var cancel = $('#callout-cancel'); if (cancel) cancel.addEventListener('click', closeEdSheet);
    $('#callout-insert').addEventListener('click', function () {
      var kind = $('#callout-kind').value; if (!kindColors[kind]) kind = 'info';
      var titleVal = $('#callout-title').value.trim();
      var textVal = $('#callout-text').value.trim();
      if (!titleVal && !textVal) { toast('请填写标题或内容', 'fail'); return; }
      var iconVal = $('#callout-icon').value || '';
      var accentVal = /^#[0-9a-f]{6}$/i.test($('#callout-accent').value) ? $('#callout-accent').value : kindColors[kind];
      var bgVal = /^#[0-9a-f]{6}$/i.test($('#callout-bg').value) ? $('#callout-bg').value : '#ffffff';
      var bgTrans = $('#callout-bg-transparent').checked;
      var textValColor = /^#[0-9a-f]{6}$/i.test($('#callout-text-color').value) ? $('#callout-text-color').value : '#1f2937';
      var textThemeVal = $('#callout-text-theme').checked;
      var sizeVal = $('#callout-size').value;
      var fontVal = $('#callout-font').value;
      var radiusVal = $('#callout-radius').value;
      var alignVal = $('#callout-align').value;
      var fontCss = { sans: 'ui-sans-serif, system-ui, -apple-system, "Noto Sans SC", sans-serif', serif: 'Georgia, "Noto Serif SC", serif', mono: 'ui-monospace, SFMono-Regular, Menlo, monospace' }[fontVal] || '';
      var styles = ['border-left-color:' + accentVal];
      styles.push('--callout-accent:' + accentVal);
      if (!bgTrans) styles.push('background:' + bgVal);
      styles.push('--callout-bg:' + (bgTrans ? 'transparent' : bgVal));
      if (!textThemeVal) styles.push('color:' + textValColor);
      styles.push('--callout-text:' + (textThemeVal ? 'inherit' : textValColor));
      if (sizeVal) styles.push('font-size:' + sizeVal);
      if (fontCss) styles.push('font-family:' + fontCss);
      if (radiusVal !== '') styles.push('border-radius:' + String(Number(radiusVal) || 0) + 'px');
      if (alignVal) styles.push('text-align:' + alignVal);
      var content = (iconVal ? '<span class="callout-icon" aria-hidden="true">' + esc(iconVal) + '</span>' : '') +
        (titleVal ? '<strong class="callout-title">' + esc(titleVal) + '</strong>' : '') +
        (textVal ? '<p class="callout-content">' + esc(textVal).replace(/\n/g, '<br>') + '</p>' : '');
      var htmlStr = '<div class="callout ' + kind + ' callout-editable" style="' + esc(styles.join(';')) + '"' +
        ' data-callout-kind="' + esc(kind) + '" data-callout-title="' + esc(titleVal) + '" data-callout-text="' + esc(textVal) + '"' +
        ' data-callout-icon="' + esc(iconVal) + '" data-callout-accent="' + esc(accentVal) + '" data-callout-bg="' + (bgTrans ? 'transparent' : esc(bgVal)) + '"' +
        ' data-callout-text-color="' + (textThemeVal ? '' : esc(textValColor)) + '" data-callout-size="' + esc(sizeVal) + '" data-callout-font="' + esc(fontVal) + '"' +
        ' data-callout-radius="' + esc(radiusVal) + '" data-callout-align="' + esc(alignVal) + '">' + content + '</div>';
      if (existing && existing.isConnected) {
        var ed = state.tinymce;
        var styleStr = styles.join(';');
        existing.setAttribute('class', 'callout ' + kind + ' callout-editable');
        existing.setAttribute('style', styleStr);
        // TinyMCE 在编辑器中以 data-mce-style 作为样式缓存；只改 style 会被旧缓存覆盖导致字号/背景不生效。
        existing.setAttribute('data-mce-style', styleStr);
        existing.setAttribute('data-callout-kind', kind);
        existing.setAttribute('data-callout-title', titleVal);
        existing.setAttribute('data-callout-text', textVal);
        existing.setAttribute('data-callout-icon', iconVal);
        existing.setAttribute('data-callout-accent', accentVal);
        existing.setAttribute('data-callout-bg', bgTrans ? 'transparent' : bgVal);
        existing.setAttribute('data-callout-text-color', textThemeVal ? '' : textValColor);
        existing.setAttribute('data-callout-size', sizeVal);
        existing.setAttribute('data-callout-font', fontVal);
        existing.setAttribute('data-callout-radius', radiusVal);
        existing.setAttribute('data-callout-align', alignVal);
        existing.innerHTML = content;
        try {
          if (ed && ed.dom) {
            ed.dom.setAttrib(existing, 'style', styleStr);
            ed.dom.setAttrib(existing, 'data-mce-style', styleStr);
            ed.dom.setAttrib(existing, 'class', 'callout ' + kind + ' callout-editable');
          }
          if (ed && ed.undoManager) ed.undoManager.add();
          if (ed && ed.nodeChanged) ed.nodeChanged();
        } catch (e) {}
        setDirty(true); updateWordCount(); renderOutline(); closeEdSheet(); toast('提示框已更新');
        return;
      }
      if (state.mode !== 'markdown' && state.tinymce) {
        restoreRichSelection(); ensureBlockInsertionPoint(); state.tinymce.insertContent(htmlStr + '<p><br></p>'); setDirty(true); updateWordCount(); renderOutline();
      } else {
        insertMarkdownAtCursor('\n\n' + htmlStr + '\n\n');
      }
      closeEdSheet(); toast('提示框已插入');
    });
  }
  function openAnnotationPanel() {
    var selText = ''; if (state.tinymce) { try { selText = state.tinymce.selection.getContent({format:'text'}); } catch (e) {} }
    var html = '<div class="field-row"><label>批注内容</label><textarea id="annotation-text" aria-label="批注内容" rows="4" placeholder="写给未来的自己或读者…">' + esc(selText) + '</textarea></div><div class="panel-actions"><button class="btn primary" id="annotation-apply" type="button">插入批注</button></div>';
    openEdSheet('批注', html);
    $('#annotation-apply').addEventListener('click', function () {
      var note = $('#annotation-text').value.trim();
      if (!note) { toast('请填写批注内容', 'fail'); return; }
      if (!state.tinymce) return;
      restoreRichSelection();
      var text = state.tinymce.selection.getContent({format:'html'}) || '批注';
      state.tinymce.insertContent('<span class="tm-annotation" title="' + esc(note) + '">' + text + '</span>');
      setDirty(true); closeEdSheet(); toast('批注已插入');
    });
  }
  function chartSafeColor(v, fallback) {
    var c = normalizeColor(v, fallback || '#0ea5a4');
    return c || fallback || '#0ea5a4';
  }
  function chartSeriesRowsHtml(series) {
    return series.map(function (s, i) {
      var color = chartSafeColor(s.color, ['#0ea5a4', '#f59e0b', '#8b5cf6', '#ef4444', '#2563eb'][i % 5]);
      return '<div class="chart-series-row" data-chart-series-row>' +
        '<input type="text" class="chart-series-name" value="' + esc(s.name || '系列 ' + (i + 1)) + '" placeholder="系列名称" aria-label="系列名称">' +
        '<input type="color" class="chart-series-color" value="' + color + '" aria-label="系列颜色">' +
        '<input type="text" class="chart-series-values" value="' + esc((s.values || []).join(', ')) + '" placeholder="数值用逗号分隔" aria-label="系列数值">' +
        '<button type="button" class="eq-btn" data-chart-series-remove title="删除该系列" aria-label="删除该系列">×</button>' +
        '</div>';
    }).join('');
  }
  function readChartSeries() {
    return Array.prototype.map.call(document.querySelectorAll('#chart-series-list [data-chart-series-row]'), function (row, i) {
      return {
        name: String((row.querySelector('.chart-series-name') || {}).value || ('系列 ' + (i + 1))).trim() || ('系列 ' + (i + 1)),
        color: chartSafeColor((row.querySelector('.chart-series-color') || {}).value, '#0ea5a4'),
        values: String((row.querySelector('.chart-series-values') || {}).value || '').split(',').map(function (s) { return Number(String(s).trim()); }).filter(function (n) { return Number.isFinite(n); })
      };
    });
  }
  function openChartBuilder(existingFig) {
    var oldData = {};
    var wasEditing = !!existingFig;
    if (existingFig) {
      try { oldData = JSON.parse(existingFig.getAttribute('data-chart') || '{}') || {}; } catch (e) { oldData = {}; }
    }
    var defaultSeries = (Array.isArray(oldData.series) && oldData.series.length) ? oldData.series : [{ name: '系列 1', color: '#0ea5a4', values: [20, 45, 70, 92] }];
    var inferredType = oldData.type || (existingFig && existingFig.querySelector('.tm-chart-bars.is-line, .tm-chart-svg') ? 'line' : 'bar');
    if (inferredType === 'bar' && existingFig && existingFig.querySelector('.tm-chart-bars.is-line')) inferredType = 'line';
    var labels = Array.isArray(oldData.labels) && oldData.labels.length ? oldData.labels : ['2020', '2022', '2024', '2026'];
    var type = ['line', 'bar', 'area'].indexOf(inferredType) >= 0 ? inferredType : 'bar';
    var html = '<div class="field-row"><label>标题</label><input type="text" id="chart-title" aria-label="图表标题" value="' + esc(oldData.title || '趋势示意图') + '"></div>' +
      '<div class="field-row"><label>类型</label><select id="chart-type" aria-label="图表类型"><option value="bar"' + (type === 'bar' ? ' selected' : '') + '>柱状图</option><option value="line"' + (type === 'line' ? ' selected' : '') + '>折线图</option><option value="area"' + (type === 'area' ? ' selected' : '') + '>面积图</option></select></div>' +
      '<div class="field-row"><label>标签</label><input type="text" id="chart-labels" aria-label="图表标签" value="' + esc(labels.join(', ')) + '" placeholder="用逗号分隔"></div>' +
      '<div class="field-row chart-series-head"><label>数据系列</label><button class="btn ghost" id="chart-add-series" type="button">＋ 添加系列</button></div>' +
      '<div id="chart-series-list">' + chartSeriesRowsHtml(defaultSeries) + '</div>' +
      '<p class="hint">每个系列的数值数量必须与标签数量一致；支持多系列、自定义颜色、折线/面积/柱状图。' + (wasEditing ? '点击图表即可修改。' : '') + '</p>' +
      '<div class="panel-actions"><button class="btn primary" id="chart-insert" type="button">' + (wasEditing ? '更新图表' : '插入动态图表') + '</button></div>';
    openEdSheet(wasEditing ? '编辑动态图表' : '动态图表', html);
    var colors = ['#0ea5a4', '#f59e0b', '#8b5cf6', '#ef4444', '#2563eb'];
    var list = $('#chart-series-list');
    if ($('#chart-add-series')) $('#chart-add-series').addEventListener('click', function () {
      var row = document.createElement('div');
      row.innerHTML = chartSeriesRowsHtml([{ name: '系列 ' + (list.children.length + 1), color: colors[list.children.length % colors.length], values: [] }]);
      list.appendChild(row.firstElementChild);
      var nameInput = list.lastElementChild && list.lastElementChild.querySelector('.chart-series-name'); if (nameInput) { nameInput.focus(); nameInput.select(); }
    });
    list.addEventListener('click', function (e) {
      var rm = e.target.closest('[data-chart-series-remove]'); if (!rm) return;
      if (list.children.length <= 1) { toast('至少保留一个数据系列', 'fail'); return; }
      var row = rm.closest('[data-chart-series-row]'); if (row) row.remove();
    });
    $('#chart-insert').addEventListener('click', function () {
      var labelsNow = $('#chart-labels').value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      if (!labelsNow.length) { toast('请填写标签', 'fail'); return; }
      var series = readChartSeries();
      if (!series.length) { toast('至少需要一个数据系列', 'fail'); return; }
      if (series.some(function (s) { return s.values.length !== labelsNow.length; })) { toast('每个系列的数值数量必须与标签数量一致', 'fail'); return; }
      var data = { type: $('#chart-type').value, title: $('#chart-title').value.trim() || '趋势示意图', labels: labelsNow, series: series };
      var chartHtml = richChartHtml(data, data.type) + '<figcaption>' + esc(data.title) + '</figcaption>';
      if (wasEditing && existingFig) {
        existingFig.setAttribute('data-chart', JSON.stringify(data));
        existingFig.setAttribute('data-tm', 'chart');
        existingFig.innerHTML = chartHtml;
        try { if (state.tinymce) { state.tinymce.undoManager.add(); state.tinymce.nodeChanged(); } } catch (e) {}
        setDirty(true);
        closeEdSheet(); toast('图表已更新');
        return;
      }
      var chart = '<figure class="tm-ed-chart" data-tm="chart" data-chart="' + esc(JSON.stringify(data)) + '">' + chartHtml + '</figure><p><br></p>';
      if (state.tinymce) { restoreRichSelection(); ensureBlockInsertionPoint(); state.tinymce.insertContent(chart); setDirty(true); }
      else { insertMarkdownAtCursor('\n\n' + chart + '\n\n'); }
      closeEdSheet(); toast('图表已插入');
    });
  }
  function richChartHtml(data, type) {
    var labels = (Array.isArray(data.labels) ? data.labels : []).map(function (x) { return String(x); });
    var series = (Array.isArray(data.series) ? data.series : []).filter(function (s) { return s && Array.isArray(s.values); }).map(function (s, i) {
      return { name: String(s.name || ('系列 ' + (i + 1))), color: chartSafeColor(s.color, ['#0ea5a4', '#f59e0b', '#8b5cf6', '#ef4444', '#2563eb'][i % 5]), values: s.values.map(function (v) { return Number(v) || 0; }) };
    });
    if (!series.length) series = [{ name: '系列 1', color: '#0ea5a4', values: labels.map(function () { return 0; }) }];
    var safeType = type === 'line' || type === 'area' ? type : 'bar';
    var allVals = [];
    series.forEach(function (s) { allVals = allVals.concat(s.values); });
    var max = Math.max.apply(null, allVals.concat([1])); var min = Math.min.apply(null, allVals.concat([0]));
    var keys = series.length > 1 ? '<div class="tm-chart-keys">' + series.map(function (s) { return '<span><i style="background:' + s.color + '"></i>' + esc(s.name) + '</span>'; }).join('') + '</div>' : '';
    if (safeType === 'bar') {
      var groups = labels.map(function (label, i) {
        var bars = series.map(function (s) {
          var v = Number(s.values[i] || 0);
          var pct = max > 0 ? Math.max(2, Math.round(v / max * 100)) : 2;
          return '<div class="tm-chart-bar" title="' + esc(s.name + ': ' + v) + '" style="height:' + pct + '%;background:' + s.color + '"></div>';
        }).join('');
        return '<div class="tm-chart-col"><div class="tm-chart-group-bars">' + bars + '</div><div class="tm-chart-label">' + esc(label) + '</div></div>';
      }).join('');
      return keys + '<div class="tm-chart-bars is-bar" role="img" aria-label="' + esc(data.title || '柱状图') + '">' + groups + '</div>';
    }
    var W = 640, H = 220, pL = 42, pR = 14, pT = 18, pB = 34;
    var n = Math.max(labels.length, 1), range = (max - min) || 1;
    function cx(i) { return pL + (n <= 1 ? (W - pL - pR) / 2 : (i * (W - pL - pR) / (n - 1))); }
    function cy(v) { return pT + (1 - (v - min) / range) * (H - pT - pB); }
    var grid = [min, (min + max) / 2, max].map(function (v) {
      var y = cy(v).toFixed(1);
      return '<g class="tm-chart-grid"><line x1="' + pL + '" y1="' + y + '" x2="' + (W - pR) + '" y2="' + y + '"></line><text x="' + (pL - 6) + '" y="' + (Number(y) + 3) + '" text-anchor="end">' + Number(v).toFixed(0) + '</text></g>';
    }).join('');
    var xLabels = labels.map(function (l, i) { return '<text class="tm-chart-axis-label" x="' + cx(i).toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle">' + esc(l.slice(0, 12)) + '</text>'; }).join('');
    var plots = series.map(function (s) {
      var pts = s.values.map(function (v, i) { return [cx(i), cy(Number(v) || 0)]; });
      var poly = pts.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ');
      var area = safeType === 'area' ? '<polygon points="' + cx(0).toFixed(1) + ',' + cy(min).toFixed(1) + ' ' + poly + ' ' + cx(n - 1).toFixed(1) + ',' + cy(min).toFixed(1) + '" fill="' + s.color + '" fill-opacity=".18"></polygon>' : '';
      var dots = pts.map(function (p, i) { return '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3.2" fill="' + s.color + '"><title>' + esc(s.name + ' · ' + (labels[i] || '') + ': ' + (s.values[i] || 0)) + '</title></circle>'; }).join('');
      return area + '<polyline points="' + poly + '" fill="none" stroke="' + s.color + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"></polyline>' + dots;
    }).join('');
    return keys + '<svg class="tm-chart-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(data.title || '图表') + '">' + grid + xLabels + plots + '</svg>';
  }
  function applyRichFormat(name) {
    if (!state.tinymce) return;
    restoreRichSelection();
    var ed = state.tinymce;
    try {
      if (name === 'bold' || name === 'italic' || name === 'strike' || name === 'underline' || name === 'wavy' || name === 'quote') richAction(name);
      else if (name === 'clear') ed.execCommand('RemoveFormat');
      else if (name === 'indent') ed.execCommand('Indent');
      else if (name === 'outdent') ed.execCommand('Outdent');
      else if (name === 'alignleft') ed.execCommand('JustifyLeft');
      else if (name === 'aligncenter') ed.execCommand('JustifyCenter');
      else if (name === 'alignright') ed.execCommand('JustifyRight');
      else if (name === 'justify') ed.execCommand('JustifyFull');
    } catch (e) { toast('格式操作失败', 'fail'); }
    setDirty(true); updateWordCount(); refreshCodeMeta();
  }
  function applyRichColor(cmd, color) {
    if (!state.tinymce) return;
    restoreRichSelection();
    var ed = state.tinymce; ed.focus();
    try {
      var sel = ed.selection;
      if (sel.isCollapsed()) {
        var block = ed.dom.getParent(sel.getNode(), 'p,li,td,th,pre,h1,h2,h3,h4,h5,h6,blockquote,.tm-h7,.tm-custom-heading');
        if (block && String(block.textContent || '').trim()) { if (block.nodeName === 'PRE') sel.select(block.querySelector('code') || block, true); else sel.select(block, true); }
      }
      ed.execCommand(cmd, false, color); setDirty(true);
    } catch (e) {}
  }
  function applyRichFontSize(size) {
    if (!state.tinymce) return;
    restoreRichSelection();
    var ed = state.tinymce;
    try {
      var sel = ed.selection;
      if (sel.isCollapsed()) {
        var block = ed.dom.getParent(sel.getNode(), 'p,li,td,th,pre,h1,h2,h3,h4,h5,h6,blockquote,.tm-h7,.tm-custom-heading');
        if (block && String(block.textContent || '').trim()) sel.select(block, true);
      }
      var html = '<span style="font-size:' + size + '">' + (sel.getContent({format:'html'}) || '文字') + '</span>';
      sel.setContent(html); setDirty(true);
    } catch (e) {}
  }
  function quickAction(name) {
    if (!state.current) return;
    if (name === 'preview') {
      if (state.mode === 'markdown') toggleMdPreview(); else openPreview();
      return;
    }
    if (name === 'full') { openEditorFocus(); return; }
    if (name === 'mode') { applyEditorMode(state.mode === 'markdown' ? 'wysiwyg' : 'markdown'); return; }
    if (name === 'more') { openFormatSheet(); return; }
    if (name === 'link') { openLinkDialog(); return; }
    if (name === 'find') { openFindBar(); return; }
    if (name === 'mediahtml') { toggleMediaHtml(); return; }
    if (name === 'codeblock') { insertRichCode(); return; }
    if (name === 'insert') { rememberRichSelection(); openInsertPanel(); return; }
    if (name === 'format') { rememberRichSelection(); openFormatPanel(); return; }
    if (name === 'image') { mdRememberSelection(); rememberRichSelection(); openMediaPicker('insert', 'image'); return; }
    if (name === 'table') { openInsertTable(); return; }
    if (state.mode === 'markdown' || !state.tinymce) {
      mdRememberSelection();
      mdAction(name);
    } else {
      richAction(name);
      setDirty(true); updateWordCount(); scheduleOutline();
    }
  }

  function scheduleOutline() { clearTimeout(outlineTimer); outlineTimer = setTimeout(renderOutline, 350); }
  var autosaveWarned = false;
  function autosave(md) {
    if (!state.current) return false;
    try {
      localStorage.setItem('studio_auto_' + state.current.path, JSON.stringify({ body: md, title: $('#ed-title').value, at: Date.now() }));
      autosaveWarned = false;
      return true;
    } catch (e) {
      if (!autosaveWarned) {
        autosaveWarned = true;
        toast('本机自动恢复点保存失败：浏览器存储空间不足，请及时手动保存', 'fail');
      }
      return false;
    }
  }
  function clearAutosave(path) { try { localStorage.removeItem('studio_auto_' + path); } catch (e) {} }
  function pruneAutosaves() {
    try {
      var now = Date.now(), alive = {};
      (state.docs || []).forEach(function (d) { if (d && d.path) alive['studio_auto_' + d.path] = 1; });
      if (state.current && state.current.path) alive['studio_auto_' + state.current.path] = 1;
      var items = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf('studio_auto_') !== 0) continue;
        var at = 0; try { var v = JSON.parse(localStorage.getItem(k) || 'null'); at = v && Number(v.at) || 0; } catch (e) {}
        if (!alive[k] || (at && now - at > 30 * 86400000)) { try { localStorage.removeItem(k); } catch (e) {} continue; }
        items.push({ key: k, at: at });
      }
      items.sort(function (a, b) { return b.at - a.at; });
      items.slice(40).forEach(function (it) { try { localStorage.removeItem(it.key); } catch (e) {} });
    } catch (e) {}
  }
  function hasAutosave(path) {
    try {
      var v = JSON.parse(localStorage.getItem('studio_auto_' + path) || 'null');
      return v && (typeof v.body === 'string' || typeof v.title === 'string') ? v : null;
    } catch (e) { return null; }
  }
  function renderOutline() {
    var md = serializeEditor();
    var items = [];
    var re = /^(#{1,4})\s+(.+)$/gm, m;
    while ((m = re.exec(md))) {
      var text = m[2].replace(/[*_`~\[\]]/g, '').trim();
      if (text) items.push({ level: m[1].length, text: text, index: items.length });
    }
    state.outlineItems = items;
    var el = $('#outline-list');
    if (!items.length) { el.innerHTML = '<div class="outline-empty">添加标题后自动生成大纲</div>'; return; }
    var root = { level: 0, children: [] };
    var stack = [root];
    items.forEach(function (it) {
      while (stack.length > 1 && stack[stack.length - 1].level >= it.level) stack.pop();
      var node = { level: it.level, text: it.text, index: it.index, children: [] };
      stack[stack.length - 1].children.push(node);
      stack.push(node);
    });
    function renderNodes(nodes) {
      return nodes.map(function (n) {
        var child = n.children.length ? '<div class="outline-children lv' + Math.min(n.level + 1, 4) + '">' + renderNodes(n.children) + '</div>' : '';
        return '<div class="outline-branch"><button class="outline-item lv' + n.level + '" data-h="' + n.index + '" type="button">' + esc(n.text) + '</button>' + child + '</div>';
      }).join('');
    }
    el.innerHTML = '<div class="outline-tree">' + renderNodes(root.children) + '</div>';
  }
  function scrollToHeading(index) {
    var item = (state.outlineItems || [])[index];
    if (!item) return;
    if (state.tinymce) {
      var target = $$('h1,h2,h3,h4', state.tinymce.getBody()).filter(function (n) { return (n.textContent || '').trim().indexOf(item.text) === 0; })[0];
      if (target) target.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    }
  }
  async function initEditor(doc) {
    if (state.tinymce) { try { tinymce.remove(); } catch (e) {} state.tinymce = null; }
    $('#rich-wrap').innerHTML = '<textarea id="rich-input"></textarea>';
    var rawBody = doc.body || '';
    state.mdShowHtml = false;
    var foldedBody = foldMediaBlocks(rawBody);
    $('#md-input').value = foldedBody;
    state.baseline = rawBody;
    state.mdSel = null; state.richSel = null;
    mdResetHistory(foldedBody);
    renderMediaStrip();
    state.initializing = true;
    if (state.mode === 'markdown') {
      $('#editor-loading').hidden = true;
      $('#rich-wrap').hidden = true;
      $('#md-editor').hidden = false;
      var mdBox = $('#md-editor'); if (mdBox) mdBox.classList.toggle('preview-off', !state.mdPreview);
      renderMdPreview();
      state.initializing = false;
      setDirty(false);
      updateWordCount();
      renderOutline();
      syncEditorQuickbar();
    } else {
      $('#md-editor').hidden = true;
      initRich(doc.body || '');
    }
  }
  function setEditorMarkdown(md) {
    state.mdShowHtml = false;
    var folded = foldMediaBlocks(md || '');
    $('#md-input').value = folded;
    mdResetHistory(folded);
    if (state.mode === 'markdown' || !state.tinymce) {
      if (state.mode === 'markdown') { renderMediaStrip(); renderMdPreview(); updateWordCount(); renderOutline(); }
    } else {
      state.tinymce.setContent(markdownToHtml(expandMediaTokens(folded)));
    }
    setDirty(true);
    syncEditorQuickbar();
  }
  function getEditorMarkdown() { return serializeEditor(); }

  async function openDoc(path) {
    var doc = state.docs.filter(function (d) { return d.path === path; })[0];
    if (!doc) return;
    if (state.current && state.current.path === path) {
      if ($('#editorPane').hidden || !$('#pagePane').hidden) {
        state.returnView = isPageView(state.view) ? state.view : null;
        $('#app').setAttribute('data-page', '0');
        $('#pagePane').hidden = true;
        $('#pagePane').classList.remove('chat-page');
        $('#editorPane').hidden = false;
        $('#landing').hidden = true;
        setPane('editor');
      }
      return;
    }
    clearTimeout(autosaveTimer);
    var historyDlg = $('#dlg-history'); if (historyDlg && historyDlg.open) historyDlg.close();
    state.returnView = isPageView(state.view) ? state.view : null;
    if (state.current && state.current.path !== path && state.dirty) {
      // 切换文档时只写本机恢复点，绝不静默提交到 GitHub。
      var savedDraft = false;
      try { savedDraft = autosave(serializeEditor()); } catch (e) { savedDraft = false; }
      if (!savedDraft) {
        var discard = await confirmAction('本机恢复点保存失败', '当前浏览器无法保存本机恢复点（可能存储空间不足或已禁用）。继续切换将丢失未保存修改，是否仍要切换？');
        if (!discard) return;
      }
    }
    state.current = doc;
    setDirty(false);
    // 大文章（数百个代码块/表格）不默认进富文本，避免 TinyMCE 卡死；自动使用 Markdown 深度编辑模式，
    // 用户仍可手动切到富文本，关闭该文章后恢复原来的模式偏好。
    var largeDoc = String(doc.body || '').length > 15000;
    if (largeDoc) {
      if (state.mode !== 'markdown') { state.autoMarkdown = true; state.mode = 'markdown'; }
    } else if (state.autoMarkdown) {
      state.autoMarkdown = false;
      state.mode = safeGet(LS.mode, 'wysiwyg') || 'wysiwyg';
    }
    $$('#mode-switch button').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-mode') === state.mode); });
    state.selected.clear();
    state.selecting = false;
    $('#app').setAttribute('data-page', '0');
    $('#pagePane').hidden = true;
    $('#pagePane').classList.remove('chat-page');
    $('#editorPane').hidden = false;
    $('#landing').hidden = true;
    $('#ed-title').value = doc.title;
    $('#chip-folder').textContent = doc.draft ? '草稿' : folderName(doc.folder);
    $('#chip-date').textContent = doc.date;
    $('#ed-path').textContent = doc.path.replace(/^_posts\//, '').replace(/^_drafts\//, '草稿 · ');
    $('#btn-publish').textContent = doc.draft ? '发布' : '发布';
    setPane('editor');
    autosizeTitle();
    setTimeout(autosizeTitle, 60);
    $('#outline').classList.toggle('show', state.outlineOpen);
    $('#btn-back-top').classList.add('show');
    $('#btn-scroll-down').classList.add('show');
    initEditor(doc);
    if (doc.fmError) toast('文档 front matter 解析失败：已阻止保存以避免覆盖原元数据，请先修复 YAML 格式', 'fail');
    if (largeDoc && state.autoMarkdown) toast('文章较大，已自动切换到 Markdown 模式以保持流畅');
    autosizeTitle();
    syncEditorQuickbar();
    renderList();
    var auto = hasAutosave(doc.path);
    if (auto && ((typeof auto.body === 'string' && auto.body !== doc.body) || (String(auto.title || '') !== String(doc.title || '')))) {
      $('#chip-restore') && ($('#chip-restore').hidden = false);
    } else {
      $('#chip-restore') && ($('#chip-restore').hidden = true);
      if (auto) clearAutosave(doc.path);
    }
  }
  async function closeEditor() {
    clearTimeout(autosaveTimer);
    if (state.dirty) {
      var savedClose = false;
      try { savedClose = autosave(serializeEditor()); } catch (e) { savedClose = false; }
      if (!savedClose) {
        var discardClose = await confirmAction('本机恢复点保存失败', '当前浏览器无法保存本机恢复点，关闭编辑器将丢失未保存修改。是否仍要关闭？');
        if (!discardClose) return;
      }
      setDirty(true);
      toast('未保存内容已存入本机恢复点；需要提交请点保存', 'fail');
    }
    state.current = null;
    setDirty(false);
    $('#editorPane').hidden = true;
    $('#btn-back-top').classList.remove('show');
    $('#btn-scroll-down').classList.remove('show');
    if (state.returnView) { var rv = state.returnView; state.returnView = null; setView(rv); return; }
    $('#landing').hidden = false;
    try { renderLandingRecent(); } catch (e) {}
    setPane('list');
    renderList();
  }

  // ---------- save / publish ----------
  function collectFm() {
    var fm = Object.assign({}, state.current.fm || {});
    fm.layout = fm.layout || 'post';
    fm.title = ($('#ed-title').value || '').trim() || '无标题文档';
    if (!fm.date) fm.date = nowStamp();
    var t = typoOf(fm);
    fm.font = t.font === 'sans' ? 'sans' : undefined;
    fm.font_size = t.size !== 16 ? t.size : undefined;
    fm.line_height = t.leading !== 1.9 ? t.leading : undefined;
    fm.content_width = t.width !== 760 ? t.width : undefined;
    ['font', 'font_size', 'line_height', 'content_width', 'text_color', 'bg_color'].forEach(function (k) { if (fm[k] === undefined) delete fm[k]; });
    return fm;
  }
  async function saveDoc(publish) {
    if (!state.current || state.saving) return false;
    if (publish && state.current.draft) return publishDoc();
    var doc = state.current;
    if (doc.fmError) {
      toast('文档 front matter 解析失败，已阻止保存以避免覆盖原元数据，请先修复 YAML 格式', 'fail');
      var errEl = $('#save-state'); if (errEl) { errEl.className = 'save-state dirty'; errEl.textContent = '格式错误'; }
      return false;
    }
    state.saving = true;
    var el = $('#save-state'); el.className = 'save-state saving'; el.textContent = '保存中…';
    try {
      var md = serializeEditor();
      var fm = collectFm();
      var content = stringifyDoc(fm, md);
      var res = await putFile(doc.path, content, doc.sha, 'studio: 保存《' + fm.title + '》');
      doc.sha = res.content.sha;
      doc.fm = fm;
      doc.body = md;
      doc.title = fm.title;
      doc.words = wordCount(md);
      doc.excerpt = String(fm.description || stripMd(md).slice(0, 120) || '');
      if (state.current === doc) {
        state.baseline = md;
        clearAutosave(doc.path);
        var restoreChip = $('#chip-restore'); if (restoreChip) restoreChip.hidden = true;
        // 保存请求期间用户可能继续编辑；只有当前编辑器内容仍与已保存快照一致时才清除 dirty。
        var currentMd = '';
        try { currentMd = serializeEditor(); } catch (e) { currentMd = ''; }
        var currentTitle = ($('#ed-title').value || '').trim() || '无标题文档';
        var stillSame = currentMd === md && currentTitle === fm.title;
        setDirty(!stillSame);
        if (!stillSame) { try { autosave(currentMd); } catch (e) {} }
        renderList();
      }
      if (publish) toast('已保存并发布'); else toast('已保存');
      return true;
    } catch (e) {
      toast('保存失败：' + e.message, 'fail');
      el.className = 'save-state dirty'; el.textContent = '保存失败';
      return false;
    } finally { state.saving = false; }
  }
  async function publishDoc() {
    if (!state.current) return;
    if (state.saving) { toast('正在保存，请稍候再发布', 'fail'); return; }
    if (state.current.fmError) {
      toast('文档 front matter 解析失败，已阻止发布以避免覆盖原元数据，请先修复 YAML 格式', 'fail');
      var errEl = $('#save-state'); if (errEl) { errEl.className = 'save-state dirty'; errEl.textContent = '格式错误'; }
      return;
    }
    if (!state.current.draft) return saveDoc(true);
    var doc = state.current;
    state.saving = true;
    try {
      var md = serializeEditor();
      var fm = collectFm();
      fm.date = fm.date || nowStamp();
      fm.home = fm.home !== false;
      var folder = doc.folder === 'root' ? '' : doc.folder + '/';
      var target = '_posts/' + folder + (fmtDate(fm.date) || today()) + '-' + slugify(fm.title) + '.md';
      var n = 1;
      while (state.docs.some(function (d) { return d.path === target; })) { target = target.replace(/(-\d+)?\.md$/, '-' + (++n) + '.md'); }
      var content = stringifyDoc(fm, md);
      await commitAtomic([{ path: target, content: content }], [doc.path], 'studio: 发布《' + fm.title + '》');
      clearAutosave(doc.path);
      var stillCurrent = state.current === doc;
      if (stillCurrent) state.dirty = false;
      toast('已发布');
      var f = await getFile(target);
      var fresh = docFromFile(target, f.text, f.sha);
      state.docs = state.docs.filter(function (d) { return d.path !== doc.path; });
      state.docs.push(fresh);
      if (state.current === doc) await openDoc(target);
      renderList();
      await loadAll();
      return true;
    } catch (e) {
      toast('发布失败：' + e.message, 'fail');
    } finally { state.saving = false; }
  }
  var createDocBusy = false;
  async function createDoc(title, folder, template, draft, opts) {
    opts = opts || {};
    if (createDocBusy) { toast('正在创建文档，请稍候', 'fail'); return; }
    createDocBusy = true;
    try {
    toast('创建中…');
    var date = today();
    var slug = slugify(title);
    var dir = draft ? '_drafts/' : ('_posts/' + (folder === 'root' ? '' : folder + '/'));
    var path = dir + date + '-' + slug + '.md';
    var n = 1;
    while (state.docs.some(function (d) { return d.path === path; })) { path = dir + date + '-' + slug + '-' + (++n) + '.md'; }
    var body = templateBody(template, title);
    var cats = String(opts.categories || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    var tags = String(opts.tags || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    var fm = { layout: 'post', title: title, date: nowStamp(), categories: cats.length ? cats : ['notes'], home: true, toc: true };
    if (folder && folder !== 'root') fm.categories = [folder].concat(cats);
    if (tags.length) fm.tags = tags;
    var content = stringifyDoc(fm, body);
    var res = await putFile(path, content, null, 'studio: 新建《' + title + '》');
    var fresh = docFromFile(path, content, res.content.sha);
    state.docs.push(fresh);
    if (opts.mode) {
      state.mode = opts.mode === 'markdown' ? 'markdown' : 'wysiwyg';
      try { safeStore(LS.mode, state.mode); } catch (e) {}
    }
    renderSidebar();
    renderList();
    await openDoc(path);
    loadAll();
    toast('已创建，直接开始写');
    } finally { createDocBusy = false; }
  }
  function templateBody(name, title) {
    var t = String(title || '');
    var tpl = {
      blank: '',
      essay: '## ' + t + '\n\n',
      tutorial: '## 目标\n\n\n## 前置条件\n\n\n## 步骤\n\n1. \n\n## 验证\n\n',
      engineering: '## 背景\n\n## 方案\n\n## 实现\n\n```\n\n```\n\n## 取舍\n\n',
      weekly: '## 本周完成\n\n- \n\n## 问题与风险\n\n- \n\n## 下周计划\n\n- \n',
      checklist: '## 清单\n\n- [ ] \n- [ ] \n- [ ] \n'
    };
    return tpl[name] || '';
  }
  function clearEditorInputs() {
    ['#md-input', '#ed-title', '#ed-path'].forEach(function (sel) { var el = $(sel); if (el) el.value = ''; });
    try { if (state.tinymce) state.tinymce.setContent(''); } catch (e) {}
    var previewBody = $('#preview-body'); if (previewBody) previewBody.innerHTML = '';
    var previewTitle = $('#preview-title'); if (previewTitle) previewTitle.textContent = '';
  }
  async function moveDocs(paths, folder) {
    if (!paths.length) return;
    if (state.saving) { toast('正在保存，请稍候再移动文档', 'fail'); return false; }
    var adds = [], deletes = [];
    var movedCurrentFrom = '', movedCurrentTo = '', movedCurrentDoc = null;
    for (var i = 0; i < paths.length; i++) {
      var doc = state.docs.filter(function (x) { return x.path === paths[i]; })[0];
      if (!doc) continue;
      if (doc.fmError) { toast('包含 front matter 解析失败的文档，已取消移动以避免覆盖原元数据', 'fail'); return false; }
      var base = doc.path.split('/').pop();
      var target = (doc.draft ? '_drafts/' : '_posts/' + (folder === 'root' ? '' : folder + '/')) + base;
      if (target === doc.path) continue;
      var k = 1;
      while (state.docs.some(function (d) { return d.path === target; }) || adds.some(function (a) { return a.path === target; })) { target = target.replace(/(-\d+)?\.md$/, '-' + (++k) + '.md'); }
      var content = stringifyDoc(doc.fm, doc.body);
      if (state.current === doc) {
        content = stringifyDoc(collectFm(), serializeEditor());
        movedCurrentFrom = doc.path; movedCurrentTo = target; movedCurrentDoc = doc;
      }
      adds.push({ path: target, content: content });
      deletes.push(doc.path);
    }
    if (!adds.length) { toast('位置没有变化'); return false; }
    state.saving = true;
    try { await commitAtomic(adds, deletes, 'studio: 移动 ' + adds.length + ' 篇文章'); }
    catch (e) { state.saving = false; toast('移动失败：' + ((e && e.message) || '未知错误'), 'fail'); return false; }
    toast('已移动 ' + adds.length + ' 篇');
    deletes.forEach(function (p) { clearAutosave(p); });
    var movedCurrentStillOpen = false;
    if (movedCurrentFrom && state.current === movedCurrentDoc) {
      movedCurrentStillOpen = true;
      try { localStorage.removeItem('studio_auto_' + movedCurrentFrom); } catch (e) {}
      state.current = null; state.dirty = false; state.baseline = '';
      clearEditorInputs();
      $('#editorPane').hidden = true; $('#landing').hidden = false;
      setPane('list');
    }
    try { await loadAll(); } finally { state.saving = false; }
    if (movedCurrentStillOpen) await openDoc(movedCurrentTo);
    return true;
  }
  async function deleteDocs(paths) {
    if (!paths.length) return;
    if (state.saving) { toast('正在保存，请稍候再删除文档', 'fail'); return; }
    var ok = await confirmAction('删除文档', '将删除 ' + paths.length + ' 篇文章，操作会提交到 GitHub，是否继续？');
    if (!ok) return;
    var adds = []; // atomic delete only
    var entries = paths.slice();
    state.saving = true;
    try {
      if (entries.length === 1) {
        var d = state.docs.filter(function (x) { return x.path === entries[0]; })[0];
        if (!d) { toast('文章列表已变化，请刷新后重试删除', 'fail'); return; }
        await deleteFile(d.path, d.sha, 'studio: 删除《' + d.title + '》');
      } else {
        await commitAtomic([], entries, 'studio: 批量删除 ' + entries.length + ' 篇文章');
      }
      toast('已删除');
      state.selected.clear(); state.selecting = false;
      paths.forEach(function (p) { clearAutosave(p); });
      if (state.current && paths.indexOf(state.current.path) >= 0) {
        state.current = null; state.dirty = false; state.baseline = ''; setDirty(false);
        clearEditorInputs();
        $('#editorPane').hidden = true; $('#landing').hidden = false; setPane('list');
      }
      await loadAll();
    } catch (e) { toast('删除失败：' + e.message, 'fail'); }
    finally { state.saving = false; }
  }

  // ---------- media ----------
  async function compressImage(blob, name) {
    try {
      // 仅压缩不透明 JPEG；GIF 动图、SVG 矢量、透明 PNG/WebP 一律原样上传，避免动画/透明通道被 JPEG 白底破坏。
      if (blob.type !== 'image/jpeg' || blob.size < 1.6 * 1024 * 1024) return blob;
      var bmp = await createImageBitmap(blob);
      var max = 2400, w = bmp.width, h = bmp.height;
      if (w > max || h > max) { var k = Math.min(max / w, max / h); w = Math.round(w * k); h = Math.round(h * k); }
      var canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
      var ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(bmp, 0, 0, w, h);
      var out = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/jpeg', 0.9); });
      try { if (bmp.close) bmp.close(); } catch (e) {}
      if (!out || out.size >= blob.size) return blob;
      var fname = (name || 'image').replace(/\.[^.]+$/, '') + '.jpg';
      toast('图片已压缩 ' + Math.round(blob.size / 1024) + 'KB → ' + Math.round(out.size / 1024) + 'KB');
      return new File([out], fname, { type: 'image/jpeg' });
    } catch (e) { return blob; }
  }
  async function uploadBlob(blob, name, opts) {
    opts = opts || {};
    if (!opts.raw) blob = await compressImage(blob, name);
    var fd = new FormData();
    fd.append('file', blob, (blob && blob.name) || name || ('file-' + Date.now()));
    fd.append('folder', opts.folder || '');
    fd.append('kind', opts.kind || '');
    var res = await fetchWithTimeout(MEDIA + '/upload', { method: 'POST', headers: mediaAuthHeaders(), body: fd }, 120000);
    if (!res.ok) throw new Error('上传失败（HTTP ' + res.status + '）');
    var data = await res.json();
    if (!data || (data.ok === false) || !data.url) throw new Error((data && data.error) || '上传响应无效');
    return opts.raw ? data : data.url;
  }
  function kindOf(key) {
    var ext = (String(key || '').split('.').pop() || '').toLowerCase();
    if (['png','jpg','jpeg','gif','webp','avif','svg','bmp'].indexOf(ext) >= 0) return 'image';
    if (['mp4','webm','mov','mkv','avi'].indexOf(ext) >= 0) return 'video';
    if (['mp3','wav','ogg','flac','aac','m4a'].indexOf(ext) >= 0) return 'audio';
    if (['md','markdown','txt','pdf','doc','docx','xls','xlsx','ppt','pptx','zip','rar','7z'].indexOf(ext) >= 0) return 'document';
    return 'file';
  }
  function libraryFolders() {
    var saved = [];
    try { saved = JSON.parse(localStorage.getItem('studio_library_folders') || '[]'); } catch (e) {}
    var map = {};
    saved.forEach(function (f) { map[f] = 1; });
    state.media.forEach(function (o) {
      var k = String(o.key || '');
      if (k && !/^blog\/library\//.test(k)) map['未分类'] = 1;
      var m = k.match(/^blog\/library\/[^/]+\/(.+?)\/\d{4}-\d{2}-\d{2}\//);
      if (m) map[m[1]] = 1;
    });
    return Object.keys(map).sort();
  }
  function resourceFolder(key) {
    var m = String(key || '').match(/^blog\/library\/[^/]+\/(.+?)\/\d{4}-\d{2}-\d{2}\//);
    return m ? m[1] : '未分类';
  }
  async function aiResourceSearch() {
    var q = await openInputDialog('AI 搜索资源', '描述你要找的资源（例如：蓝色科技感封面、蝴蝶照片、PDF 文档）', '', '输入资源描述');
    if (!q) return;
    var out = '';
    try {
      if (state.authenticated) {
        if (!state.aiConfig || !aiModels().length) await loadAIConfig();
        var usable = aiModels().filter(function (m) { return m.hasKey && !m.disabled; });
        var active = usable.find(function (m) { return m.id === state.aiConfig.activeId; }) || usable[0];
        if (active) {
          var res = await aiFetch('/chat', { method: 'POST', body: JSON.stringify({ modelId: active.id, messages: [{ role: 'system', content: '把用户的资源描述转成 2-5 个用于文件名搜索的关键词，只输出空格分隔关键词，不要解释。' }, { role: 'user', content: q }], temperature: 0.2, stream: false }) });
          var data = await res.json();
          if (data && data.ok && data.content) out = String(data.content).trim();
          else if (data && data.error) throw new Error(data.error);
        }
      }
    } catch (e) { toast('AI 不可用，改用关键词搜索', 'fail'); }
    if (out) q = out;
    state.libraryQuery = q;
    renderMedia();
    toast('搜索：' + q);
  }
  async function loadMedia() {
    var lx = $('#list-extra'); if (lx) lx.innerHTML = ''; var lp = $('#list-pager'); if (lp) lp.hidden = true;
    $('#list-title').textContent = '资源库';
    $('#list-sub').textContent = '文档 / 文件 / 视频 / 音频 / 图片';
    $('#doc-list').innerHTML = '<div class="doc-empty">加载中…</div>';
    try {
      var res = await fetchWithTimeout(noCacheUrl(MEDIA + '/list?limit=1000'), { headers: mediaAuthHeaders(), cache: 'no-store' }, 30000);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var data = await res.json();
      state.media = data.objects || [];
      state.mediaLoaded = true; state.mediaLoadError = false;
      renderMedia();
    } catch (e) {
      $('#doc-list').innerHTML = '<div class="doc-empty"><b>资源库读取失败</b>' + esc(e.message) + '<div class="home-actions-row home-actions-lead"><button class="btn ghost" data-retry-load-media type="button">重试</button></div></div>';
    }
  }
  function mediaItemHtml(o) {
    var name = String(o.key || '').split('/').pop();
    var k = kindOf(o.key);
    var folder = resourceFolder(o.key);
    var checked = state.librarySelected.has(o.key) ? ' checked' : '';
    var preview = k === 'image' ? '<img src="' + esc(o.url) + '" loading="lazy" alt="">' : '<div class="res-icon">' + (k === 'video' ? '▶' : k === 'audio' ? '♪' : k === 'document' ? '▤' : '▧') + '</div>';
    var fav = localArray('studio_fav_resources').indexOf(o.key) >= 0 ? '★' : '☆';
    if (getViewMode('media') === 'card') {
      return '<div class="resource-card" data-page-row data-res-key="' + esc(o.key) + '" data-res-url="' + esc(o.url) + '" data-res-kind="' + k + '" title="' + esc(name + ' · ' + folder + ' · ' + k + ' · ' + Math.round((o.size || 0) / 1024) + 'KB') + '"><label class="res-check"><input type="checkbox" data-lib-check="' + esc(o.key) + '"' + checked + '></label>' + preview + '<div class="res-name" title="' + esc(name) + '">' + esc(name) + '</div><div class="res-meta truncate" title="' + esc(folder + ' · ' + k + ' · ' + Math.round((o.size || 0) / 1024) + 'KB') + '">' + esc(folder) + ' · ' + esc(k) + ' · ' + Math.round((o.size || 0) / 1024) + 'KB</div><div class="res-actions"><button data-res-preview="' + esc(o.key) + '" data-res-url="' + esc(o.url) + '" data-res-kind="' + k + '" type="button">预览</button><button class="" data-res-fav="' + esc(o.key) + '" type="button">' + fav + '</button><button class="" data-res-copy="' + esc(o.url) + '" type="button">复制</button><button class="danger" data-res-del="' + esc(o.key) + '" type="button">删除</button></div></div>';
    }
    return '<div class="resource-row" data-page-row data-res-key="' + esc(o.key) + '" data-res-url="' + esc(o.url) + '" data-res-kind="' + k + '" title="' + esc(name + ' · ' + folder + ' · ' + k + ' · ' + Math.round((o.size || 0) / 1024) + 'KB') + '"><label class="res-check"><input type="checkbox" data-lib-check="' + esc(o.key) + '"' + checked + '></label><div class="res-row-icon">' + (k === 'video' ? '▶' : k === 'audio' ? '♪' : k === 'document' ? '▤' : k === 'image' ? '▧' : '▧') + '</div><div class="res-row-main"><b class="truncate" title="' + esc(name) + '">' + esc(name) + '</b><small class="truncate" title="' + esc(folder) + '">' + esc(folder) + '</small></div><span class="res-row-kind">' + esc(k) + '</span><span class="res-row-size">' + Math.round((o.size || 0) / 1024) + 'KB</span><span class="res-row-time">' + esc(fmtDateTime(o.uploaded)) + '</span><div class="res-row-actions"><button data-res-preview="' + esc(o.key) + '" data-res-url="' + esc(o.url) + '" data-res-kind="' + k + '" type="button">预览</button><button class="" data-res-fav="' + esc(o.key) + '" type="button">' + fav + '</button><button class="" data-res-copy="' + esc(o.url) + '" type="button">复制</button><button class="danger" data-res-del="' + esc(o.key) + '" type="button">删除</button></div></div>';
  }
  function resourceTextExt(ext) { return ['md', 'markdown', 'txt', 'text', 'json', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'css', 'scss', 'less', 'html', 'htm', 'xml', 'yml', 'yaml', 'csv', 'tsv', 'log', 'py', 'sh', 'bash', 'sql', 'ini', 'toml', 'env', 'gitignore', 'conf', 'config', 'vue', 'svelte'].indexOf(String(ext || '').toLowerCase()) >= 0; }
  function resourceMdHtml(text) {
    try {
      if (window.marked && window.DOMPurify) return window.DOMPurify.sanitize(window.marked.parse(String(text || '')));
    } catch (e) {}
    var pre = document.createElement('pre'); pre.textContent = String(text || ''); return pre.outerHTML;
  }
  async function resourceFetchBlob(key, url) {
    var err = null;
    try {
      var res = await fetchWithTimeout(MEDIA + '/object?key=' + encodeURIComponent(key), { cache: 'no-store' }, 45000);
      if (res.ok) return await res.blob();
      err = new Error('HTTP ' + res.status);
    } catch (e) { err = e; }
    if (url) {
      try {
        var res2 = await fetchWithTimeout(url, { cache: 'no-store' }, 45000);
        if (res2.ok) return await res2.blob();
      } catch (e2) { err = e2; }
    }
    throw err || new Error('读取资源失败');
  }
  async function openResourcePreview(key, url, kindHint) {
    var item = state.media.filter(function (o) { return o.key === key; })[0] || { key: key, url: url, size: 0 };
    var name = String(key || '').split('/').pop() || '资源';
    var ext = (name.split('.').pop() || '').toLowerCase();
    var k = kindHint || kindOf(key);
    var dlg = document.createElement('dialog');
    dlg.className = 'dlg wide resource-preview-dlg';
    dlg.setAttribute('aria-label', '资源预览：' + name);
    var headHtml = '<div class="preview-head"><h2 class="res-preview-title">' + esc(name) + '</h2><div class="preview-head-actions">' +
      '<button class="btn ghost" type="button" data-res-open-new>新窗口打开</button>' +
      '<button class="btn ghost" type="button" data-res-download>下载</button>' +
      '<button class="btn ghost" type="button" data-res-preview-close>关闭</button></div></div>';
    var bodyHtml = '';
    var editable = resourceTextExt(ext) && k !== 'image' && k !== 'video' && k !== 'audio';
    var isOffice = ['docx', 'xlsx', 'pptx'].indexOf(ext) >= 0;
    if (k === 'image') {
      bodyHtml = '<div class="res-preview-media"><img class="res-preview-img" src="' + esc(url) + '" alt="' + esc(name) + '"></div><p class="hint">点击图片可在新窗口放大查看；支持下载原图。</p>';
    } else if (k === 'video') {
      bodyHtml = '<div class="res-preview-media"><video class="res-preview-video" controls playsinline preload="metadata" src="' + esc(url) + '"></video></div>';
    } else if (k === 'audio') {
      bodyHtml = '<div class="res-preview-audio"><div class="res-preview-audio-icon" aria-hidden="true">♪</div><audio controls preload="metadata" src="' + esc(url) + '"></audio></div>';
    } else if (ext === 'pdf') {
      bodyHtml = '<div class="res-preview-frame-wrap"><iframe class="res-preview-frame" src="' + esc(url) + '" title="' + esc(name) + '"></iframe></div>';
    } else if (editable) {
      bodyHtml = '<div class="res-preview-tabs"><button type="button" class="res-preview-tab is-active" data-res-tab="preview">预览</button><button type="button" class="res-preview-tab" data-res-tab="edit">编辑</button><span class="res-preview-save-state" data-res-save-state></span></div>' +
        '<div class="res-preview-text-preview" data-res-preview-pane><div class="hint">正在读取文件…</div></div>' +
        '<textarea class="res-preview-editor" data-res-editor hidden spellcheck="false" aria-label="文件内容编辑"></textarea>' +
        '<div class="panel-actions res-preview-actions" hidden><button class="btn ghost" type="button" data-res-revert>重置修改</button><button class="btn primary" type="button" data-res-save>保存为新版本</button></div>';
    } else if (isOffice) {
      bodyHtml = '<div class="res-preview-text-preview" data-res-office-preview><div class="hint">正在解析 Office 文档…</div></div><p class="hint">Office 文档可预览转换文本，原文件可下载；编辑可在导入文章后继续。</p>';
    } else {
      bodyHtml = '<div class="res-preview-generic"><div class="res-preview-generic-icon" aria-hidden="true">▧</div><p>该文件类型暂不支持内嵌预览，可下载后使用本地应用打开。</p></div>';
    }
    dlg.innerHTML = '<div class="dlg-form res-preview-form">' + headHtml + bodyHtml + '</div>';
    document.body.appendChild(dlg);
    ensureDialogRemovedOnClose(dlg);
    var originalText = '';
    function close() { try { dlg.close(); } catch (e) {} }
    dlg.querySelector('[data-res-preview-close]').addEventListener('click', close);
    dlg.querySelector('[data-res-open-new]').addEventListener('click', function () { window.open(url, '_blank', 'noopener'); });
    dlg.querySelector('[data-res-download]').addEventListener('click', async function () {
      var btn = this; if (btn.disabled) return; btn.disabled = true;
      try { var blob = await resourceFetchBlob(key, url); downloadBlob(blob, name); toast('已开始下载'); }
      catch (e) { try { window.open(url, '_blank', 'noopener'); } catch (e2) {} toast('下载失败：' + ((e && e.message) || '网络异常'), 'fail'); }
      finally { btn.disabled = false; }
    });
    if (dlg.querySelector('.res-preview-img')) {
      dlg.querySelector('.res-preview-img').addEventListener('click', function () { window.open(url, '_blank', 'noopener'); });
    }
    dlg.addEventListener('click', function (e) { if (e.target === dlg) close(); });
    try { dlg.showModal(); } catch (e) {}
    if (editable) {
      var previewPane = dlg.querySelector('[data-res-preview-pane]');
      var editor = dlg.querySelector('[data-res-editor]');
      var actions = dlg.querySelector('.res-preview-actions');
      var saveState = dlg.querySelector('[data-res-save-state]');
      var saveBtn = dlg.querySelector('[data-res-save]');
      var revertBtn = dlg.querySelector('[data-res-revert]');
      (key ? resourceFetchBlob(key, url) : Promise.reject(new Error('缺少资源键'))).then(function (blob) {
        if (blob.size > 4 * 1024 * 1024) throw new Error('文件超过 4MB，暂不支持在线编辑');
        return blob.text();
      }).then(function (text) {
        originalText = text; editor.value = text; previewPane.innerHTML = resourceMdHtml(text); saveState.textContent = '已加载 · ' + text.length + ' 字符';
      }).catch(function (e) { previewPane.innerHTML = '<div class="hint">读取失败：' + esc((e && e.message) || '未知错误') + '</div>'; saveState.textContent = '只读'; editor.disabled = true; saveBtn.disabled = true; });
      dlg.querySelectorAll('[data-res-tab]').forEach(function (tab) {
        tab.addEventListener('click', function () {
          var mode = tab.getAttribute('data-res-tab');
          dlg.querySelectorAll('[data-res-tab]').forEach(function (t) { t.classList.toggle('is-active', t === tab); });
          previewPane.hidden = mode !== 'preview'; editor.hidden = mode !== 'edit'; actions.hidden = mode !== 'edit';
          if (mode === 'preview') previewPane.innerHTML = resourceMdHtml(editor.value);
        });
      });
      editor.addEventListener('input', function () { saveState.textContent = editor.value === originalText ? '未修改' : '已修改，未保存'; });
      revertBtn.addEventListener('click', function () { editor.value = originalText; previewPane.innerHTML = resourceMdHtml(originalText); saveState.textContent = '已重置'; });
      saveBtn.addEventListener('click', async function () {
        if (editor.value === originalText) { toast('内容未修改', 'fail'); return; }
        if (saveBtn.disabled) return; saveBtn.disabled = true; var oldLabel = saveBtn.textContent; saveBtn.textContent = '保存中…';
        try {
          var base = name.replace(/\.[^.]+$/, ''), suffix = name.indexOf('.') >= 0 ? name.slice(name.lastIndexOf('.')) : '';
          var newName = base + '-edited-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + suffix;
          var folderMatch = String(key).match(/^blog\/library\/[^/]+\/(.+?)\/\d{4}-\d{2}-\d{2}\//);
          var folder = folderMatch ? folderMatch[1] : '';
          var file = new File([editor.value], newName, { type: 'text/plain;charset=utf-8' });
          var uploaded = await uploadBlob(file, newName, { raw: true, folder: folder, kind: kindHint || 'document' });
          originalText = editor.value; saveState.textContent = '已保存为新版本';
          toast('已保存为新版本：' + newName);
          await loadMedia();
          if (uploaded && uploaded.url) {
            var found = (state.media || []).filter(function (m) { return m.url === uploaded.url || String(m.key || '').split('/').pop() === newName; })[0];
            close();
            openResourcePreview((found && found.key) || uploaded.key || newName, (found && found.url) || uploaded.url, kindHint || 'document');
          }
        } catch (e) { toast('保存失败：' + ((e && e.message) || '网络异常'), 'fail'); }
        finally { saveBtn.disabled = false; saveBtn.textContent = oldLabel || '保存为新版本'; }
      });
    }
    if (isOffice) {
      var officeBox = dlg.querySelector('[data-res-office-preview]');
      resourceFetchBlob(key, url).then(function (blob) {
        var file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
        if (ext === 'docx') return parseDocxToMarkdown(file);
        if (ext === 'xlsx') return parseXlsxToMarkdown(file);
        return parsePptxToMarkdown(file);
      }).then(function (md) { officeBox.innerHTML = resourceMdHtml(md || '（空文档）'); })
        .catch(function (e) { officeBox.innerHTML = '<div class="hint">Office 预览失败：' + esc((e && e.message) || '未知错误') + '；请下载后使用本地应用打开。</div>'; });
    }
  }
  function renderMedia(keepChrome) {
    var kinds = { all: '全部', document: '文档库', image: '图片库', video: '视频库', audio: '音频库', file: '文件库' };
    var folders = libraryFolders();
    var q = String(state.libraryQuery || '').toLowerCase().split(/\s+/).filter(Boolean);
    var list = state.media.filter(function (o) {
      var k = kindOf(o.key);
      if (state.libraryKind !== 'all' && k !== state.libraryKind) return false;
      if (state.libraryFolder && resourceFolder(o.key) !== state.libraryFolder) return false;
      if (q.length) { var hay = (o.key + ' ' + (o.url || '')).toLowerCase(); return q.every(function (w) { return hay.indexOf(w) >= 0; }); }
      return true;
    });
    list = sortArray('media', list);
    var pg = pageSlice('media', list);
    $('#list-title').textContent = '资源库';
    $('#list-sub').textContent = '共 ' + pg.total + ' 个资源 · 第 ' + pg.page + '/' + pg.pages + ' 页';
    $('#crumb').textContent = '资源库';
    if (!keepChrome) {
    var toolbar = '<div class="library-head"><div class="lib-search-row"><input id="lib-q" class="lib-search" placeholder="多关键词搜索资源…" value="' + esc(state.libraryQuery || '') + '"><button class="btn ghost" data-lib-more type="button">' + (state.libraryMoreOpen ? '收起更多' : '展开更多') + '</button><button class="btn primary" id="btn-lib-upload" type="button">上传</button><button class="btn ghost" id="btn-lib-ai" type="button">AI 搜</button>' + (state.libraryFolder ? '<button class="btn ghost" id="btn-lib-rename" type="button">重命名目录</button>' : '') + '</div>' +
      '<div class="lib-advanced"' + (state.libraryMoreOpen ? '' : ' hidden') + '><div class="lib-tabs">' + Object.keys(kinds).map(function (k) { return '<button class="lib-tab' + (state.libraryKind === k ? ' active' : '') + '" data-lib-kind="' + k + '" type="button">' + kinds[k] + '</button>'; }).join('') + '</div><div class="lib-folderbar"><button class="lib-folder-chip' + (!state.libraryFolder ? ' active' : '') + '" data-lib-folder="" type="button">全部</button>' + folders.map(function (f) { var depth = f.split('/').length - 1; return '<button class="lib-folder-chip' + (state.libraryFolder === f ? ' active' : '') + '" data-lib-folder="' + esc(f) + '" type="button" style="padding-left:' + (8 + depth * 9) + 'px">' + esc(f) + '</button>'; }).join('') + '<button class="lib-folder-chip add" id="btn-lib-folder" type="button">＋ 新目录</button></div></div></div>';
    var cols = [{ key: 'name', label: '资源名称', dir: 'asc' }, { key: 'kind', label: '类型' }, { key: 'folder', label: '目录' }, { key: 'size', label: '大小' }, { key: 'uploaded', label: '上传时间' }];
    var extra = $('#list-extra');
    if (extra) extra.innerHTML = toolbar + '<div class="listview-bar">' + sortHeaderHtml('media', cols, '<span></span><span></span>') + '<div class="listview-tools">' + viewToggleHtml('media') + '</div></div>' + sortChipsHtml('media');
    }
    $('#doc-list').className = 'list-scroll view-' + getViewMode('media');
    if (!pg.total) $('#doc-list').innerHTML = '<div class="doc-empty"><b>这个分类还没有资源</b>点击上传，或切换分类/目录</div>';
    else $('#doc-list').innerHTML = pg.rows.map(mediaItemHtml).join('');
    var batch = '';
    if (state.librarySelected.size) batch = '<div class="res-batch"><span>已选 ' + state.librarySelected.size + ' 个</span><button class="btn ghost" id="btn-lib-move" type="button">迁移到目录</button><button class="btn danger" id="btn-lib-delete" type="button">删除</button><button class="btn ghost" id="btn-lib-clear" type="button">取消</button></div>';
    var pager = $('#list-pager'); if (pager) { pager.innerHTML = batch + pagerHtml('media', pg.total, pg.page, pg.pages, pg.size, '#doc-list'); pager.hidden = false; }
  }
  async function resourceUpload(files) {
    if (!files || !files.length) return;
    var done = 0;
    var failed = [];
    for (var i = 0; i < files.length; i++) {
      try {
        var kindHint = files[i].type.indexOf('video/') === 0 ? 'video' : files[i].type.indexOf('audio/') === 0 ? 'audio' : files[i].type.indexOf('image/') === 0 ? 'image' : 'file';
        await uploadBlob(files[i], files[i].name, { folder: state.libraryFolder || '', kind: kindHint, raw: true });
        done++;
      } catch (e) { failed.push(files[i].name + '：' + ((e && e.message) || '上传失败')); }
    }
    if (failed.length) toast('已上传 ' + done + ' 个，失败 ' + failed.length + ' 个（' + failed[0] + '）', 'fail');
    else toast('已上传 ' + done + ' 个资源');
    loadMedia();
  }
  function openResourceMove() {
    if (!state.librarySelected.size) { toast('请先勾选资源', 'fail'); return; }
    var folders = libraryFolders();
    var opts = ['<option value="">（根目录）</option>'];
    folders.forEach(function (f) { opts.push('<option value="' + esc(f) + '">' + esc(f) + '</option>'); });
    $('#resource-move-folder').innerHTML = opts.join('');
    state.moveResourceKeys = Array.from(state.librarySelected);
    $('#dlg-resource-move').showModal();
  }
  async function renameResourceFolder() {
    if (!state.libraryFolder || state.libraryFolder === '未分类') { toast('请先选择一个目录', 'fail'); return; }
    var nn = await openInputDialog('重命名资源目录', '目录新名称（可含 /）', state.libraryFolder, '例如：文章配图/封面');
    if (!nn) return;
    nn = folderSlug(nn);
    if (!nn || nn === state.libraryFolder) return;
    var keys = state.media.filter(function (o) { return resourceFolder(o.key) === state.libraryFolder; }).map(function (o) { return o.key; });
    if (keys.length) {
      var moved = await moveResources(keys, nn);
      if (!moved) return;
    }
    var arr = []; try { arr = JSON.parse(localStorage.getItem('studio_library_folders') || '[]'); } catch (e) {}
    arr = arr.filter(function (f) { return f !== state.libraryFolder; });
    if (arr.indexOf(nn) < 0) arr.push(nn);
    safeStore('studio_library_folders', JSON.stringify(arr));
    state.libraryFolder = nn;
    toast('目录已重命名'); renderMedia();
  }
  async function moveResources(keys, folder) {
    var res;
    try {
      res = await fetchWithTimeout(MEDIA + '/move', { method: 'POST', headers: mediaAuthHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ keys: keys, folder: folder || '' }) }, 30000);
    } catch (e) { toast('迁移失败：' + ((e && e.message) || '网络异常'), 'fail'); return false; }
    if (!res.ok) { toast('迁移失败（HTTP ' + res.status + '）', 'fail'); return false; }
    toast('已迁移 ' + keys.length + ' 个资源');
    state.librarySelected.clear(); await loadMedia();
    return true;
  }
  async function deleteResources(keys) {
    var ok = await confirmAction('删除资源', '确定删除 ' + keys.length + ' 个资源？');
    if (!ok) return;
    var failed = [];
    for (var i = 0; i < keys.length; i++) {
      try {
        var res = await fetch(MEDIA + '/object?key=' + encodeURIComponent(keys[i]), { method: 'DELETE', headers: mediaAuthHeaders() });
        if (!res.ok) failed.push(keys[i]);
      } catch (e) { failed.push(keys[i]); }
    }
    if (failed.length) {
      state.librarySelected = new Set(failed);
      toast('删除失败 ' + failed.length + ' 个（已跳过成功项）', 'fail');
    } else {
      state.librarySelected.clear(); toast('已删除 ' + keys.length + ' 个资源');
    }
    loadMedia();
  }
  async function deleteMedia(key) {
    var ok = await confirmAction('删除图片', '确定删除 ' + key + '？该操作不可恢复。');
    if (!ok) return;
    try {
      var res = await fetchWithTimeout(MEDIA + '/object?key=' + encodeURIComponent(key), { method: 'DELETE', headers: mediaAuthHeaders() }, 30000);
      if (res.ok) { toast('已删除'); loadMedia(); } else toast('删除失败（HTTP ' + res.status + '）', 'fail');
    } catch (e) { toast('删除失败：' + ((e && e.message) || '网络异常'), 'fail'); }
  }

  async function parsePptxToMarkdown(file) {
    if (!window.JSZip) throw new Error('PPTX 解析组件未加载');
    if (!file || file.size > 30 * 1024 * 1024) throw new Error('PPTX 文件超过 30MB 限制');
    var zip = await JSZip.loadAsync(await file.arrayBuffer());
    function ln(el) { return String((el && (el.localName || el.nodeName)) || '').split(':').pop(); }
    function parseXml(text, label) {
      var d = new DOMParser().parseFromString(text, 'application/xml');
      if (d.getElementsByTagName('parsererror').length) throw new Error(label + ' XML 解析失败');
      return d;
    }
    var slideNames = Object.keys(zip.files).filter(function (n) { return /^ppt\/slides\/slide\d+\.xml$/i.test(n); });
    slideNames.sort(function (a, b) { return Number((a.match(/slide(\d+)\.xml$/i) || [])[1] || 0) - Number((b.match(/slide(\d+)\.xml$/i) || [])[1] || 0); });
    if (!slideNames.length) throw new Error('PPTX 中没有幻灯片');
    var sections = [];
    for (var i = 0; i < slideNames.length && i < 200; i++) {
      var entry = zip.file(slideNames[i]); if (!entry) continue;
      var doc = parseXml(await entry.async('string'), 'PPTX slide');
      var ps = Array.from(doc.getElementsByTagName('*')).filter(function (el) { return ln(el) === 'p'; });
      var items = ps.map(function (p) {
        var text = Array.from(p.getElementsByTagName('*')).filter(function (n) { return ln(n) === 't'; }).map(function (n) { return n.textContent || ''; }).join('').replace(/\s+/g, ' ').trim();
        var title = false;
        var up = p.parentNode;
        while (up && up.nodeType === 1 && ln(up) !== 'sp') up = up.parentNode;
        if (up && up.nodeType === 1) {
          var ph = Array.from(up.getElementsByTagName('*')).filter(function (n) { return ln(n) === 'ph'; })[0];
          if (ph && /title/i.test(String(ph.getAttribute('type') || ''))) title = true;
        }
        text = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return { text: text, title: title };
      }).filter(function (x) { return x.text; });
      if (!items.length) continue;
      var titleItem = items.filter(function (x) { return x.title; })[0];
      var rest = items.filter(function (x) { return x !== titleItem; });
      var md = '## ' + (titleItem ? titleItem.text : ('幻灯片 ' + (i + 1)));
      if (rest.length) md += '\n\n' + rest.map(function (x) { return '- ' + x.text; }).join('\n');
      sections.push(md);
    }
    if (!sections.length) throw new Error('PPTX 中没有可提取的文本内容');
    var title = '';
    var coreEntry = zip.file('docProps/core.xml');
    if (coreEntry) {
      try {
        var coreDoc = parseXml(await coreEntry.async('string'), 'PPTX core');
        var coreAll = coreDoc.getElementsByTagName('*');
        for (var ci = 0; ci < coreAll.length; ci++) if (ln(coreAll[ci]) === 'title') { title = String(coreAll[ci].textContent || '').trim(); break; }
      } catch (e) {}
    }
    return { title: title, body: sections.join('\n\n') };
  }
  async function parseXlsxToMarkdown(file) {
    if (!window.JSZip) throw new Error('XLSX 解析组件未加载');
    if (!file || file.size > 25 * 1024 * 1024) throw new Error('XLSX 文件超过 25MB 限制');
    var zip = await JSZip.loadAsync(await file.arrayBuffer());
    function ln(el) { return String((el && (el.localName || el.nodeName)) || '').split(':').pop(); }
    function parseXml(text, label) {
      var d = new DOMParser().parseFromString(text, 'application/xml');
      if (d.getElementsByTagName('parsererror').length) throw new Error(label + ' XML 解析失败');
      return d;
    }
    function attr(el, name, ns) {
      var v = el.getAttribute(name); if (v != null) return v;
      try { if (ns) { var n = el.getAttributeNS(ns, name); if (n != null) return n; } } catch (e) {}
      return '';
    }
    var shared = [];
    var sharedEntry = zip.file('xl/sharedStrings.xml');
    if (sharedEntry) {
      var sdoc = parseXml(await sharedEntry.async('string'), 'XLSX sharedStrings');
      Array.from(sdoc.getElementsByTagName('*')).forEach(function (el) {
        if (ln(el) !== 'si') return;
        var text = Array.from(el.getElementsByTagName('*')).filter(function (n) { return ln(n) === 't'; }).map(function (n) { return n.textContent || ''; }).join('');
        shared.push(text);
      });
    }
    var sheetList = [];
    var wbEntry = zip.file('xl/workbook.xml');
    var rels = {};
    var relsEntry = zip.file('xl/_rels/workbook.xml.rels');
    if (relsEntry) {
      var rdoc = parseXml(await relsEntry.async('string'), 'XLSX rels');
      Array.from(rdoc.getElementsByTagName('*')).forEach(function (el) { if (ln(el) === 'Relationship') rels[attr(el, 'Id')] = attr(el, 'Target'); });
    }
    if (wbEntry) {
      var wbDoc = parseXml(await wbEntry.async('string'), 'XLSX workbook');
      Array.from(wbDoc.getElementsByTagName('*')).forEach(function (el) {
        if (ln(el) !== 'sheet') return;
        var rid = el.getAttribute('r:id') || '';
        try { if (!rid) rid = el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || ''; } catch (e) {}
        var target = rels[rid] || ('worksheets/sheet' + (sheetList.length + 1) + '.xml');
        target = String(target).replace(/^\/+/, ''); if (!/^xl\//i.test(target)) target = 'xl/' + target.replace(/^\.\//, '');
        sheetList.push({ name: attr(el, 'name') || ('Sheet' + (sheetList.length + 1)), path: target });
      });
    }
    if (!sheetList.length) {
      var names = Object.keys(zip.files).filter(function (n) { return /^xl\/worksheets\/sheet\d+\.xml$/i.test(n); }).sort(function (a, b) { return Number((a.match(/(\d+)\.xml$/i) || [])[1] || 0) - Number((b.match(/(\d+)\.xml$/i) || [])[1] || 0); });
      sheetList = names.map(function (n, i) { return { name: 'Sheet' + (i + 1), path: n }; });
    }
    if (!sheetList.length) throw new Error('XLSX 中没有工作表');
    function colIndex(ref) { var m = String(ref || '').match(/^([A-Za-z]+)/); if (!m) return 0; var s = m[1].toUpperCase(), n = 0; for (var i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64); return Math.max(0, n - 1); }
    function cellText(c) {
      var t = attr(c, 't');
      if (t === 'inlineStr') return Array.from(c.getElementsByTagName('*')).filter(function (n) { return ln(n) === 't'; }).map(function (n) { return n.textContent || ''; }).join('');
      var vEl = null; Array.from(c.children || []).forEach(function (n) { if (ln(n) === 'v') vEl = n; });
      var v = vEl ? String(vEl.textContent || '') : '';
      if (t === 's') return shared[Number(v)] || '';
      if (t === 'b') return v === '1' ? 'TRUE' : 'FALSE';
      if (t === 'e') return '#ERROR';
      return v;
    }
    var parts = [];
    for (var si = 0; si < sheetList.length; si++) {
      var sheet = sheetList[si]; var entry = zip.file(sheet.path); if (!entry) continue;
      var sdoc2 = parseXml(await entry.async('string'), 'XLSX ' + sheet.name);
      var rowEls = Array.from(sdoc2.getElementsByTagName('*')).filter(function (el) { return ln(el) === 'row'; }).slice(0, 500);
      var matrix = []; var maxCols = 0;
      rowEls.forEach(function (rowEl) {
        var arr = [];
        Array.from(rowEl.children || []).forEach(function (c) {
          if (ln(c) !== 'c') return;
          var idx = colIndex(attr(c, 'r')); if (idx >= 100) return;
          arr[idx] = cellText(c); if (idx + 1 > maxCols) maxCols = idx + 1;
        });
        matrix.push(arr);
      });
      matrix = matrix.map(function (r) { return Array.from({ length: Math.min(maxCols, 100) }, function (_, i) { return r[i] == null ? '' : String(r[i]); }); });
      matrix = matrix.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
      if (!matrix.length) continue;
      var cols = matrix.reduce(function (n, r) { return Math.max(n, r.length); }, 1);
      var head = matrix[0].concat(Array.from({ length: cols - matrix[0].length }, function () { return ''; }));
      var html = '<div class="tm-data-table" data-tm="datatable"><table><thead><tr>' + head.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>';
      matrix.slice(1).forEach(function (r) {
        var cells = r.concat(Array.from({ length: cols - r.length }, function () { return ''; }));
        html += '<tr>' + cells.map(function (c) { return '<td>' + (esc(c) || '<br>') + '</td>'; }).join('') + '</tr>';
      });
      html += '</tbody></table></div>';
      var safeSheetName = String(sheet.name || ('Sheet' + (si + 1))).replace(/[#\[\]]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      parts.push('## ' + safeSheetName + '\n\n' + html);
    }
    if (!parts.length) throw new Error('XLSX 中没有可读取的数据');
    return { body: parts.join('\n\n') };
  }
  async function parseDocxToMarkdown(file) {
    if (!window.JSZip) throw new Error('DOCX 解析组件未加载');
    if (!file || file.size > 25 * 1024 * 1024) throw new Error('DOCX 文件超过 25MB 限制');
    var zip = await JSZip.loadAsync(await file.arrayBuffer());
    var docEntry = zip.file('word/document.xml');
    if (!docEntry) throw new Error('DOCX 缺少 word/document.xml');
    var xml = await docEntry.async('string');
    var xmlDoc = new DOMParser().parseFromString(xml, 'application/xml');
    if (xmlDoc.getElementsByTagName('parsererror').length) throw new Error('DOCX XML 解析失败');
    function ln(el) { return String((el && (el.localName || el.nodeName)) || '').split(':').pop(); }
    function childByName(el, name) { var kids = el && el.children ? Array.from(el.children) : []; for (var i = 0; i < kids.length; i++) if (ln(kids[i]) === name) return kids[i]; return null; }
    function runsOf(p) { return Array.from(p.getElementsByTagName('w:r')); }
    function flagOn(rPr, tag) {
      if (!rPr) return false;
      var nodes = Array.from(rPr.getElementsByTagName('w:' + tag));
      if (!nodes.length) nodes = Array.from(rPr.children).filter(function (n) { return ln(n) === tag; });
      return nodes.some(function (n) { var v = String(n.getAttribute('w:val') || '').toLowerCase(); return v !== '0' && v !== 'false'; });
    }
    function runMd(run) {
      var text = '';
      Array.prototype.forEach.call(run.children || [], function (ch) {
        var n = ln(ch);
        if (n === 't') text += ch.textContent || '';
        else if (n === 'tab') text += '\t';
        else if (n === 'br' || n === 'cr') text += '\n';
        else if (n === 'noBreakHyphen') text += '-';
      });
      if (!text) return '';
      text = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      if (text.indexOf('\n') >= 0) return text;
      var rPr = childByName(run, 'rPr');
      var bold = flagOn(rPr, 'b'), italic = flagOn(rPr, 'i');
      var escaped = text.replace(/([*_`\\])/g, '\\$1');
      if (bold && italic) return '***' + escaped + '***';
      if (bold) return '**' + escaped + '**';
      if (italic) return '*' + escaped + '*';
      return escaped;
    }
    var firstHeading = '';
    function paraMd(p) {
      var text = runsOf(p).map(runMd).join('');
      if (!text.trim()) return '';
      var pPr = childByName(p, 'pPr');
      var pStyle = pPr ? childByName(pPr, 'pStyle') : null;
      var style = pStyle ? String(pStyle.getAttribute('w:val') || '') : '';
      var hm = style.match(/(?:Heading|标题)\s*([1-6])/i) || style.match(/^([1-6])$/);
      var isList = !!(pPr && (childByName(pPr, 'numPr') || p.getElementsByTagName('w:numPr').length));
      if (hm) {
        var level = parseInt(hm[1], 10);
        var plain = text.replace(/[*_`]/g, '').trim();
        if (plain && !firstHeading) firstHeading = plain;
        return '#'.repeat(level) + ' ' + plain;
      }
      if (/^Title$/i.test(style) || /^标题$/i.test(style)) {
        var tplain = text.replace(/[*_`]/g, '').trim();
        if (tplain && !firstHeading) firstHeading = tplain;
        return '# ' + tplain;
      }
      if (isList) return '- ' + text.replace(/\n/g, ' ');
      return text;
    }
    function tableMd(tbl) {
      var rowEls = Array.from(tbl.children || []).filter(function (el) { return ln(el) === 'tr'; });
      var rows = rowEls.map(function (tr) {
        var cells = Array.from(tr.children || []).filter(function (el) { return ln(el) === 'tc'; });
        return cells.map(function (tc) {
          var ps = Array.from(tc.getElementsByTagName('w:p')).map(paraMd).filter(Boolean);
          return (ps.join('<br>') || ' ').replace(/\|/g, '\\|').replace(/\n/g, '<br>');
        });
      }).filter(function (r) { return r.length; });
      if (!rows.length) return '';
      var cols = rows.reduce(function (n, r) { return Math.max(n, r.length); }, 0);
      rows = rows.map(function (r) { return r.concat(Array.from({ length: cols - r.length }, function () { return ' '; })); });
      var out = ['| ' + rows[0].join(' | ') + ' |', '| ' + Array.from({ length: cols }, function () { return '---'; }).join(' | ') + ' |'];
      rows.slice(1).forEach(function (r) { out.push('| ' + r.join(' | ') + ' |'); });
      return out.join('\n');
    }
    var blocks = [];
    function walk(container) {
      Array.from(container.children || []).forEach(function (el) {
        var n = ln(el);
        if (n === 'p') { var md = paraMd(el); if (md) blocks.push(md); }
        else if (n === 'tbl') { var t = tableMd(el); if (t) blocks.push(t); }
        else if (n === 'sdt' || n === 'sdtContent' || n === 'ins' || n === 'smartTag') walk(el);
      });
    }
    var bodyEl = null;
    var bodies = xmlDoc.getElementsByTagName('w:body');
    if (bodies.length) bodyEl = bodies[0];
    if (!bodyEl) { var all = xmlDoc.getElementsByTagName('*'); for (var bi = 0; bi < all.length; bi++) if (ln(all[bi]) === 'body') { bodyEl = all[bi]; break; } }
    if (!bodyEl) throw new Error('DOCX 缺少文档正文');
    walk(bodyEl);
    var body = blocks.join('\n\n').trim();
    if (!body) throw new Error('DOCX 中没有可提取的文本内容');
    var title = '';
    var coreEntry = zip.file('docProps/core.xml');
    if (coreEntry) {
      try {
        var coreDoc = new DOMParser().parseFromString(await coreEntry.async('string'), 'application/xml');
        var coreAll = coreDoc.getElementsByTagName('*');
        for (var ci = 0; ci < coreAll.length; ci++) if (ln(coreAll[ci]) === 'title') { title = String(coreAll[ci].textContent || '').trim(); break; }
      } catch (e) {}
    }
    return { title: title || firstHeading || '', body: body };
  }
  // ---------- import / export ----------
  async function importFiles(files) {
    if (!files || !files.length) return;
    var zip = Array.prototype.filter.call(files, function (f) { return /\.zip$/i.test(f.name); })[0];
    if (zip && window.JSZip) {
      try {
        var z = await JSZip.loadAsync(zip);
        var mdFiles = [];
        var names = Object.keys(z.files).filter(function (n) { return !z.files[n].dir && /\.(md|markdown|txt|html|htm|docx|xlsx|pptx)$/i.test(n); });
        if (names.length > 500) throw new Error('ZIP 内可导入文档数量超过 500 上限');
        var totalExtracted = 0;
        for (var i = 0; i < names.length; i++) {
          var name = names[i];
          var zf;
          if (/\.(docx|xlsx|pptx)$/i.test(name)) {
            var bytes = await z.files[name].async('uint8array');
            totalExtracted += bytes.byteLength;
            if (totalExtracted > 50 * 1024 * 1024) throw new Error('ZIP 解压内容超过 50MB 上限');
            zf = new File([bytes], name.split('/').pop(), { type: /\.pptx$/i.test(name) ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation' : /\.xlsx$/i.test(name) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
          } else {
            var text = await z.files[name].async('string');
            totalExtracted += text.length * 2;
            if (totalExtracted > 50 * 1024 * 1024) throw new Error('ZIP 解压内容超过 50MB 上限');
            var extType = /\.txt$/i.test(name) ? 'text/plain' : /\.html?$/i.test(name) ? 'text/html' : 'text/markdown';
            zf = new File([text], name.split('/').pop(), { type: extType });
          }
          zf.__path = name;
          mdFiles.push(zf);
        }
        if (mdFiles.length) { await importFiles(mdFiles); toast('ZIP 内导入 ' + mdFiles.length + ' 篇'); return; }
        toast('ZIP 内没有找到 Markdown / TXT / HTML / DOCX / XLSX / PPTX 文档', 'fail'); return;
      } catch (e) { toast('ZIP 解析失败：' + e.message, 'fail'); return; }
    }
    var folder = (state.folder && state.folder !== 'all') ? state.folder : 'root';
    var draft = state.view === 'drafts';
    var ok = 0;
    var failedCount = 0;
    var usedPaths = {};
    state.docs.forEach(function (d) { usedPaths[d.path] = 1; });
    toast('准备导入 ' + files.length + ' 个文件…');
    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      if (!/\.(md|markdown|txt|html|htm|docx|xlsx|pptx)$/i.test(file.name)) continue;
      var importMax = /\.pptx$/i.test(file.name) ? 30 * 1024 * 1024 : 25 * 1024 * 1024;
      if (Number(file.size) > importMax) { failedCount++; continue; }
      try {
        var ext = (file.name.match(/\.([^.]+)$/) || ['', ''])[1].toLowerCase();
        var baseTitle = file.name.replace(/\.[^.]+$/, '').replace(/^\d{4}-\d{2}-\d{2}-/, '') || '导入文档';
        var parsed, fm, title, body;
        if (ext === 'docx') {
          var docx = await parseDocxToMarkdown(file);
          title = String(docx.title || baseTitle);
          fm = { title: title };
          body = docx.body;
        } else if (ext === 'xlsx') {
          var xlsx = await parseXlsxToMarkdown(file);
          title = baseTitle; fm = { title: title }; body = xlsx.body;
        } else if (ext === 'pptx') {
          var pptx = await parsePptxToMarkdown(file);
          title = String(pptx.title || baseTitle); fm = { title: title }; body = pptx.body;
        } else if (ext === 'txt') {
          var textTxt = await file.text();
          fm = { title: baseTitle }; title = baseTitle; body = textTxt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        } else if (ext === 'html' || ext === 'htm') {
          if (!window.TurndownService) throw new Error('HTML 转换组件未加载');
          var cleanHtml = DOMPurify.sanitize(await file.text(), { WHOLE_DOCUMENT: true, ADD_ATTR: ['target'] });
          var dom = new DOMParser().parseFromString(cleanHtml, 'text/html');
          var domTitle = ((dom.querySelector('title') && dom.querySelector('title').textContent) || (dom.querySelector('h1') && dom.querySelector('h1').textContent) || baseTitle).trim();
          var td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*', strongDelimiter: '**' });
          if (window.turndownPluginGfm) td.use(turndownPluginGfm.gfm);
          td.remove(['script', 'style', 'noscript', 'iframe']);
          title = domTitle || baseTitle;
          body = td.turndown(dom.body ? dom.body.innerHTML : cleanHtml);
          fm = { title: title };
        } else {
          parsed = parseDoc(await file.text(), file.name);
          if (parsed.yamlError) throw new Error('front matter 解析失败：' + parsed.yamlError);
          fm = parsed.fm || {};
          title = String(fm.title || baseTitle);
          body = parsed.body || '';
        }
        if (!title) title = baseTitle;
        var nameDate = (file.name.match(/^(\d{4}-\d{2}-\d{2})/) || [])[1];
        if (nameDate && !fm.date) fm.date = nameDate;
        var date = fmtDate(fm.date) || today();
        var relPath = file.__path || '';
        var targetFolder = relPath ? relPath.split('/').slice(0, -1)
          .filter(function (seg) { return seg && seg !== '.' && seg !== '..' && !/[\\:]/.test(seg); })
          .map(function (seg) { return seg.replace(/[^\w\u4e00-\u9fa5-]+/g, '-').replace(/^-+|-+$/g, ''); })
          .filter(Boolean).join('/') : folder;
        if (targetFolder === 'root') targetFolder = '';
        var dir = draft ? '_drafts/' : ('_posts/' + (targetFolder ? targetFolder + '/' : ''));
        var path = dir + date + '-' + slugify(title) + '.md';
        var n = 1;
        while (usedPaths[path]) { path = dir + date + '-' + slugify(title) + '-' + (++n) + '.md'; }
        usedPaths[path] = 1;
        if (!fm.layout) fm.layout = 'post';
        if (!fm.date) fm.date = nowStamp();
        if (!fm.categories || !fm.categories.length) fm.categories = ['notes'];
        if (fm.home === undefined) fm.home = true;
        if (fm.toc === undefined) fm.toc = true;
        await putFile(path, stringifyDoc(fm, body), null, 'studio: 导入《' + title + '》');
        ok++;
      } catch (e) { failedCount++; console.warn('import failed', file.name, e); }
    }
    await loadAll();
    if (failedCount) toast('已导入 ' + ok + ' 个文档，失败 ' + failedCount + ' 个', 'fail');
    else toast('已导入 ' + ok + ' 个 Markdown / TXT / HTML / DOCX / XLSX / PPTX 文档');
  }
  function bindDropImport() {
    var depth = 0;
    function hasFiles(e) { return !!(e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0); }
    function show(on) { var zone = $('#drop-zone'); if (zone) { zone.hidden = !on; zone.setAttribute('aria-hidden', String(!on)); } }
    document.addEventListener('dragenter', function (e) {
      if (!hasFiles(e)) return;
      if (state.authenticated) e.preventDefault();
      depth++;
      if (state.authenticated) show(true);
    });
    document.addEventListener('dragover', function (e) {
      if (!hasFiles(e) || !state.authenticated) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    });
    document.addEventListener('dragleave', function (e) {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) show(false);
    });
    document.addEventListener('drop', function (e) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0; show(false);
      if (!state.authenticated) { toast('请先登录后再导入文档', 'fail'); return; }
      var files = Array.prototype.slice.call((e.dataTransfer && e.dataTransfer.files) || []);
      if (files.length) importFiles(files);
    });
  }
  function downloadBlob(blob, name) {
    var safeName = String(name || 'download').replace(/[\/:*?"<>|\r\n\u0000-\u001f]+/g, '-').replace(/^\.+/, '').replace(/^[\s-]+|[\s-]+$/g, '').slice(0, 180) || 'download';
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = safeName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  }
  async function exportDocs(paths, filename) {
    var docs = state.docs.filter(function (d) { return paths.indexOf(d.path) >= 0; });
    if (!docs.length) { toast('没有可导出的文档', 'fail'); return; }
    if (!window.JSZip) { toast('导出组件未加载', 'fail'); return; }
    var badFm = docs.filter(function (d) { return (state.current && state.current.path === d.path ? state.current.fmError : d.fmError); });
    if (badFm.length) { toast('以下文档 front matter 解析失败，已取消导出以避免丢失原元数据：' + badFm.map(function (d) { return d.title || d.path; }).join('、'), 'fail'); return; }
    var zip = new JSZip();
    docs.forEach(function (d) {
      var rel = d.path.replace(/^_posts\//, '').replace(/^_drafts\//, 'drafts/');
      var fm = d.fm || {}, body = d.body || '';
      if (state.current && state.current.path === d.path) {
        try { fm = collectFm(); body = serializeEditor(); } catch (e) {}
      }
      zip.file(rel, stringifyDoc(fm, body));
    });
    var blob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(blob, filename || 'blog-markdown.zip');
    toast('已导出 ' + docs.length + ' 篇');
  }
  function downloadCurrent() {
    if (!state.current) return;
    if (state.current.fmError) { toast('文档 front matter 解析失败，已阻止导出以避免丢失原始元数据，请先修复 YAML 格式', 'fail'); return; }
    var md = serializeEditor();
    var fm = collectFm();
    downloadBlob(new Blob([stringifyDoc(fm, md)], { type: 'text/markdown;charset=utf-8' }), slugify(fm.title || state.current.title) + '.md');
  }
  function copyCurrentMarkdown() {
    if (!state.current) return;
    copyText(serializeEditor());
    toast('当前文章 Markdown 已复制');
  }
  function exportCurrentHtml() {
    if (!state.current) return;
    var title = String($('#ed-title').value || state.current.title || '文章').trim() || '文章';
    var htmlBody = markdownToHtml(serializeEditor());
    if (!window.DOMPurify) { toast('导出失败：安全净化组件未加载，已取消导出', 'fail'); return; }
    try { htmlBody = DOMPurify.sanitize(htmlBody, { ADD_ATTR: ['target'] }); }
    catch (e) { toast('导出失败：HTML 安全净化失败，已取消导出', 'fail'); return; }
    var css = [
      ':root{color-scheme:light}*{box-sizing:border-box}',
      'body{margin:0;background:#fff;color:#20252b;font-family:Georgia,"Noto Serif SC","Songti SC",serif;line-height:1.9}',
      'article{max-width:860px;margin:0 auto;padding:44px 22px 72px}',
      'h1,h2,h3,h4,h5,h6{line-height:1.35;font-family:system-ui,-apple-system,"Noto Sans SC",sans-serif}',
      'a{color:#175cd3}img,video,audio,svg{max-width:100%;height:auto}figure{margin:1.2em 0;text-align:center}figcaption{color:#6b7280;font-size:.86em;margin-top:6px}',
      'pre{background:#f6f8fb;border:1px solid #e3e8ef;border-radius:10px;padding:12px 14px;overflow:auto;font:13px/1.65 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}',
      'blockquote{margin:1em 0;padding:.5em 1em;border-left:4px solid #2563eb;background:#f7f8fa;color:#4b5563}',
      'table{border-collapse:collapse;width:100%;margin:1em 0}th,td{border:1px solid #d8dee8;padding:7px 9px;text-align:left}th{background:#f4f6f9}',
      '.tm-code-frame{border:1px solid #d8dee8;border-radius:10px;margin:1em 0;overflow:auto}.tm-code-head,.tm-code-gutter,.tm-code-tools{display:none!important}.tm-code-body{margin:0;padding:12px 14px;white-space:pre;overflow:auto}',
      '.tm-chart-bars{display:flex;align-items:flex-end;gap:8px;height:200px}.tm-chart-col{flex:1;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:3px}.tm-chart-group-bars{height:calc(100% - 18px);width:100%;display:flex;align-items:flex-end;justify-content:center;gap:2px}.tm-chart-bar{flex:1;max-width:18px;min-height:2px;border-radius:4px 4px 1px 1px}.tm-chart-label{font-size:10px;color:#6b7280}.tm-chart-keys{display:flex;gap:12px;font-size:11px;color:#6b7280}.tm-chart-keys i{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:4px}',
      '@media(max-width:600px){article{padding:22px 14px 48px}pre{font-size:12px}}'
    ].join('\n');
    var html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + '</title><style>' + css + '</style></head><body><article class="prose">' + htmlBody + '</article></body></html>';
    downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), (slugify(title) || 'article') + '.html');
    toast('单文件 HTML 已导出');
  }

  function ensureDialogRemovedOnClose(dlg) {
    if (!dlg || dlg.__autoRemovedOnClose) return;
    dlg.__autoRemovedOnClose = true;
    dlg.addEventListener('cancel', function (e) {
      if (e.defaultPrevented) return;
      e.preventDefault();
      try { dlg.close(); } catch (err) { if (dlg.parentNode) dlg.parentNode.removeChild(dlg); }
    });
    dlg.addEventListener('close', function () { if (dlg.parentNode) dlg.parentNode.removeChild(dlg); });
  }
  // ---------- dialogs ----------
  function confirmAction(title, text) {
    return new Promise(function (resolve) {
      $('#confirm-title').textContent = title;
      $('#confirm-text').textContent = text;
      var dlg = $('#dlg-confirm');
      var f = $('#form-confirm');
      var settled = false;
      function cleanup() {
        f.removeEventListener('submit', done);
        dlg.removeEventListener('cancel', onCancel);
        dlg.removeEventListener('close', onClose);
      }
      function finish(value) {
        if (settled) return;
        settled = true;
        cleanup();
        try { if (dlg.open) dlg.close(); } catch (e) {}
        resolve(value);
      }
      function done(e) {
        e.preventDefault();
        var action = e.submitter ? e.submitter.value : 'cancel';
        finish(action === 'ok');
      }
      function onCancel(e) { e.preventDefault(); finish(false); }
      function onClose() { if (!settled) { settled = true; cleanup(); resolve(false); } }
      f.addEventListener('submit', done);
      dlg.addEventListener('cancel', onCancel);
      dlg.addEventListener('close', onClose);
      dlg.showModal();
    });
  }
  function openInputDialog(title, label, value, placeholder) {
    return new Promise(function (resolve) {
      var dlg = document.createElement('dialog');
      dlg.className = 'dlg studio-input-dialog';
      var form = document.createElement('form'); form.className = 'dlg-form';
      var h = document.createElement('h2'); h.textContent = title || '输入';
      form.appendChild(h);
      var lab = document.createElement('label'); lab.textContent = label || '内容';
      var input = document.createElement('input'); input.className = 'input'; input.type = 'text';
      input.value = value || ''; input.placeholder = placeholder || ''; input.autocomplete = 'off';
      lab.appendChild(input); form.appendChild(lab);
      var error = document.createElement('div'); error.className = 'hint'; error.hidden = true; form.appendChild(error);
      var actions = document.createElement('div'); actions.className = 'dlg-actions';
      var cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'btn ghost'; cancel.textContent = '取消';
      var ok = document.createElement('button'); ok.type = 'submit'; ok.className = 'btn primary'; ok.textContent = '确定';
      actions.appendChild(cancel); actions.appendChild(ok); form.appendChild(actions);
      dlg.appendChild(form); document.body.appendChild(dlg);
      ensureDialogRemovedOnClose(dlg);
      var settled = false;
      function close(v) {
        if (settled) return;
        settled = true;
        try { if (dlg.open) dlg.close(); } catch (e) {}
        dlg.remove();
        resolve(v);
      }
      cancel.addEventListener('click', function () { close(null); });
      dlg.addEventListener('cancel', function (e) { e.preventDefault(); close(null); });
      dlg.addEventListener('click', function (e) { if (e.target === dlg) close(null); });
      form.addEventListener('submit', function (e) { e.preventDefault(); close(input.value.trim()); });
      dlg.showModal();
      setTimeout(function () { try { input.focus(); input.select(); } catch (e) {} }, 30);
    });
  }
  function fillFolderSelect(sel, value, includeAll) {
    var html = includeAll ? '<option value="all">全部目录</option>' : '';
    html += state.folders.map(function (f) { var depth = String(f.id).split('/').length - 1; var lab = '　'.repeat(depth) + f.name; return '<option value="' + esc(f.id) + '">' + esc(lab) + '</option>'; }).join('');
    sel.innerHTML = html;
    sel.value = value || (includeAll ? 'all' : 'root');
  }
  function updateNewPath() {
    var title = ($('#new-title') && $('#new-title').value || '').trim() || '未命名';
    var folder = ($('#new-folder') && $('#new-folder').value) || 'root';
    var draft = !!($('#new-draft') && $('#new-draft').checked);
    var dir = draft ? '_drafts/' : ('_posts/' + (folder === 'root' ? '' : folder + '/'));
    var path = dir + today() + '-' + slugify(title) + '.md';
    var el = $('#new-path'); if (el) el.textContent = '将创建：' + path;
  }
  function openNew() {
    $('#new-title').value = '';
    $('#new-categories').value = '';
    $('#new-tags').value = '';
    $('#new-mode').value = 'wysiwyg';
    fillFolderSelect($('#new-folder'), state.folder !== 'all' ? state.folder : 'root', false);
    $('#new-draft').checked = state.view === 'drafts';
    updateNewPath();
    $('#dlg-new').showModal();
    setTimeout(function () { $('#new-title').focus(); }, 50);
  }
  function openMeta() {
    if (!state.current) return;
    var fm = state.current.fm || {};
    var t = typoOf(fm);
    renderDatalists();
    $('#meta-title').value = state.current.title || fm.title || '';
    $('#meta-date').value = fmtDate(fm.date) || today();
    fillFolderSelect($('#meta-folder'), state.current.folder, false);
    $('#meta-categories').value = (state.current.categories || []).join(', ');
    $('#meta-tags').value = (state.current.tags || []).join(', ');
    $('#meta-description').value = fm.description || '';
    $('#meta-image').value = fm.image || '';
    $('#meta-featured').checked = !!fm.featured;
    $('#meta-home').checked = fm.home !== false;
    $('#meta-toc').checked = fm.toc !== false;
    $('#meta-series').value = fm.series || '';
    $('#ty-font').value = t.font;
    $('#ty-size').value = t.size;
    $('#ty-leading').value = t.leading;
    $('#ty-width').value = t.width;
    var colorDefs = themeColorDefaults();
    $('#ty-color').value = normalizeColor(fm.text_color, colorDefs.text);
    $('#ty-title-size').value = fm.title_size || 32;
    $('#ty-title-color').value = normalizeColor(fm.title_color, colorDefs.text);
    $('#ty-bg').value = normalizeColor(fm.bg_color, colorDefs.bg);
    $('#dlg-meta').showModal();
  }
  function applyMetaForm() {
    if (!state.current) return;
    var fm = state.current.fm || {};
    fm.title = ($('#meta-title').value || '').trim() || state.current.title;
    state.current.title = fm.title; $('#ed-title').value = fm.title; autosizeTitle();
    var mdInput = $('#meta-date').value || today();
    var oldDate = String(fm.date || '');
    var oldTime = (oldDate.match(/\b(\d{2}:\d{2}:\d{2})\b/) || [])[1] || '09:00:00';
    fm.date = oldDate.indexOf(mdInput) === 0 ? oldDate : mdInput + ' ' + oldTime + ' +0800';
    fm.categories = splitList($('#meta-categories').value);
    fm.tags = splitList($('#meta-tags').value);
    fm.description = $('#meta-description').value.trim() || undefined;
    fm.image = $('#meta-image').value.trim() || undefined;
    fm.featured = $('#meta-featured').checked ? true : undefined;
    fm.home = $('#meta-home').checked;
    fm.toc = $('#meta-toc').checked;
    fm.series = $('#meta-series').value.trim() || undefined;
    fm.font = $('#ty-font').value === 'sans' ? 'sans' : undefined;
    fm.font_size = parseInt($('#ty-size').value, 10) || undefined;
    fm.line_height = parseFloat($('#ty-leading').value) || undefined;
    fm.content_width = parseInt($('#ty-width').value, 10) || undefined;
    var tc = $('#ty-color').value, bc = $('#ty-bg').value, tsz = parseInt($('#ty-title-size').value, 10), tcl = $('#ty-title-color').value;
    var metaDefaults = themeColorDefaults();
    fm.text_color = tc && tc.toLowerCase() !== metaDefaults.text ? tc : undefined;
    fm.bg_color = bc && bc.toLowerCase() !== metaDefaults.bg ? bc : undefined;
    fm.title_size = tsz && tsz !== 32 ? tsz : undefined;
    fm.title_color = tcl && tcl.toLowerCase() !== metaDefaults.text ? tcl : undefined;
    ['description', 'image', 'featured', 'series', 'font', 'font_size', 'line_height', 'content_width', 'text_color', 'bg_color', 'title_size', 'title_color'].forEach(function (k) { if (fm[k] === undefined) delete fm[k]; });
    state.current.fm = fm;
    state.current.categories = fm.categories;
    state.current.tags = fm.tags;
    state.current.folder = $('#meta-folder').value;
    state.current.date = fmtDateTime(fm.date);
    applyTypo(fm);
    setDirty(true);
  }
  function openMove(paths) {
    fillFolderSelect($('#move-folder'), state.folder !== 'all' ? state.folder : 'root', false);
    $('#dlg-move').showModal();
    state.movePaths = paths;
  }
  function openPreview() {
    if (!state.current) return;
    closeEdSheet();
    try { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); } catch (e) {}
    $('#preview-title').textContent = $('#ed-title').value || state.current.title;
    var html = '';
    try {
      if (state.tinymce && state.mode !== 'markdown') {
        html = state.tinymce.getContent();
      } else {
        // 以编辑器当前内容为准（包括空文档），不能回退到打开时的旧正文，否则预览会显示过期内容。
        html = marked.parse(expandMediaTokens($('#md-input').value || ''), { gfm: true, breaks: false });
      }
      $('#preview-body').innerHTML = DOMPurify.sanitize(html);
      // 预览里的代码框只保留只读外观和复制按钮，必须移除绑定到编辑器的失效控件与可编辑属性。
      Array.prototype.forEach.call($('#preview-body').querySelectorAll('.tm-code-tools .tm-code-theme-btn, .tm-code-tools .tm-code-lang-btn, .tm-code-tools .tm-code-style-btn, .tm-code-tools .tm-code-more-btn, .tm-code-tools .tm-code-sel-btn, .tm-code-tools .tm-code-expand-btn'), function (b) { b.remove(); });
      Array.prototype.forEach.call($('#preview-body').querySelectorAll('[contenteditable]'), function (el) { el.setAttribute('contenteditable', 'false'); });
    } catch (e) {
      toast('预览生成失败：' + ((e && e.message) || '内容解析异常'), 'fail');
      return;
    }
    state.previewZoom = 1;
    $('#preview-body').style.fontSize = '';
    var pvDlg = $('#dlg-preview');
    pvDlg.classList.remove('preview-fullscreen');
    var pvFull = $('#btn-preview-full'); if (pvFull) { pvFull.textContent = '全屏'; pvFull.setAttribute('aria-pressed', 'false'); }
    pvDlg.showModal();
    requestAnimationFrame(function () {
      try { if (window.initCodeFrames) window.initCodeFrames(); } catch (e) {}
      try { if (window.StudioDataTable) window.StudioDataTable.enhance($('#preview-body')); } catch (e) {}
    });
  }
  function setPreviewZoom(z) {
    state.previewZoom = Math.max(0.8, Math.min(1.8, Math.round((Number(z) || 1) * 10) / 10));
    var body = $('#preview-body'); if (body) body.style.fontSize = (16 * state.previewZoom) + 'px';
  }
  function togglePreviewFullscreen(force) {
    var dlg = $('#dlg-preview'); if (!dlg) return;
    var on = typeof force === 'boolean' ? force : !dlg.classList.contains('preview-fullscreen');
    dlg.classList.toggle('preview-fullscreen', on);
    var btn = $('#btn-preview-full'); if (btn) { btn.textContent = on ? '退出全屏' : '全屏'; btn.setAttribute('aria-pressed', String(on)); }
  }
  var boardStrokes = [], boardDrawing = false, boardCurrent = null, boardBound = false, boardDocPath = '';
  function boardCanvas() { return $('#board-canvas'); }
  function boardRedraw() {
    var c = boardCanvas(); if (!c) return;
    var ctx = c.getContext('2d'); if (!ctx) return;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
    boardStrokes.forEach(function (s) {
      ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineWidth = s.size;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (s.points.length === 1) {
        var p0 = s.points[0]; ctx.beginPath(); ctx.arc(p0.x, p0.y, Math.max(0.5, s.size / 2), 0, Math.PI * 2); ctx.fill();
        return;
      }
      ctx.beginPath(); ctx.moveTo(s.points[0].x, s.points[0].y);
      for (var i = 1; i < s.points.length; i++) ctx.lineTo(s.points[i].x, s.points[i].y);
      ctx.stroke();
    });
  }
  function boardPoint(c, e) {
    var r = c.getBoundingClientRect();
    return { x: (e.clientX - r.left) * c.width / Math.max(1, r.width), y: (e.clientY - r.top) * c.height / Math.max(1, r.height) };
  }
  function boardEnsureBound() {
    if (boardBound) return; boardBound = true;
    var c = boardCanvas(); if (!c) return;
    c.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      try { c.setPointerCapture(e.pointerId); } catch (err) {}
      boardDrawing = true;
      var eraser = $('#board-eraser') && $('#board-eraser').checked;
      var color = eraser ? '#ffffff' : (($('#board-color') && $('#board-color').value) || '#0a84ff');
      var size = Number(($('#board-size') && $('#board-size').value) || 4);
      var p = boardPoint(c, e);
      boardCurrent = { color: color, size: Math.max(1, Math.min(30, size)), points: [p] };
      boardStrokes.push(boardCurrent);
      boardRedraw();
    });
    c.addEventListener('pointermove', function (e) {
      if (!boardDrawing || !boardCurrent) return;
      e.preventDefault();
      var ctx = c.getContext('2d'); var p = boardPoint(c, e);
      var last = boardCurrent.points[boardCurrent.points.length - 1];
      ctx.strokeStyle = boardCurrent.color; ctx.lineWidth = boardCurrent.size; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      boardCurrent.points.push(p);
    });
    function endStroke(e) { if (!boardDrawing) return; boardDrawing = false; boardCurrent = null; try { if (e && c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId); } catch (err) {} }
    c.addEventListener('pointerup', endStroke);
    c.addEventListener('pointercancel', endStroke);
    c.addEventListener('lostpointercapture', function () { boardDrawing = false; boardCurrent = null; });
    $('#board-undo').addEventListener('click', function () { boardStrokes.pop(); boardRedraw(); });
    $('#board-clear').addEventListener('click', function () { boardStrokes = []; boardRedraw(); });
    $('#board-size').addEventListener('input', function () { var out = $('#board-size-label'); if (out) out.textContent = this.value; });
    $('#board-eraser').addEventListener('change', function () { var col = $('#board-color'); if (col) col.disabled = this.checked; });
    $('#board-close').addEventListener('click', function () { $('#dlg-board').close(); });
    $('#board-download').addEventListener('click', function () {
      var cc = boardCanvas(); if (!cc) return;
      cc.toBlob(function (blob) {
        if (!blob) { toast('导出失败', 'fail'); return; }
        var url = URL.createObjectURL(blob); var a = document.createElement('a');
        a.href = url; a.download = 'whiteboard-' + Date.now() + '.png'; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { try { URL.revokeObjectURL(url); } catch (err) {} }, 1500);
      }, 'image/png');
    });
    $('#board-insert').addEventListener('click', async function () {
      var btn = this;
      if (!state.current) { toast('请先打开一篇文章', 'fail'); return; }
      if (!boardStrokes.length) { toast('先画点什么再插入', 'fail'); return; }
      if (btn.disabled) return;
      btn.disabled = true; btn.textContent = '上传中…';
      try {
        var cc = boardCanvas();
        var blob = await new Promise(function (resolve) { cc.toBlob(resolve, 'image/png'); });
        if (!blob) throw new Error('画板导出失败');
        var filename = 'whiteboard-' + Date.now() + '.png';
        var url = await uploadBlob(new File([blob], filename, { type: 'image/png' }), filename);
        $('#dlg-board').close();
        insertImageUrl(url, '画板');
        toast('画板已插入文章');
      } catch (err) { toast('插入画板失败：' + ((err && err.message) || '未知错误'), 'fail'); }
      finally { btn.disabled = false; btn.textContent = '插入到文章'; }
    });
    $('#dlg-board').addEventListener('close', function () { boardDrawing = false; boardCurrent = null; });
  }
  function openWhiteboard() {
    if (!state.current) { toast('请先打开一篇文章再使用画板', 'fail'); return; }
    boardEnsureBound();
    if (boardDocPath !== state.current.path) { boardDocPath = state.current.path; boardStrokes = []; }
    boardRedraw();
    var dlg = $('#dlg-board'); if (!dlg) return;
    try { dlg.showModal(); } catch (e) {}
  }
  var scene3dState = { scene: null, cam: null, selectedId: '', editingEl: null, bound: false, dragging: false, dragMoved: false, lastX: 0, lastY: 0, showLabels: true, tab: 'objects', raf: 0, lastFrame: 0, time: 0 };
  function scene3dEngine() { return window.MGScene3D || null; }
  function scene3dEnsure() {
    var eng = scene3dEngine();
    if (!eng) { toast('3D 引擎未加载', 'fail'); return null; }
    if (!scene3dState.scene) scene3dState.scene = eng.getPreset('lunar-base');
    if (!scene3dState.cam) scene3dState.cam = eng.defaultCamera(scene3dState.scene);
    return eng;
  }
  function scene3dFitCanvas(c) {
    if (!c) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var cssW = c.clientWidth || 960;
    var targetW = Math.min(2560, Math.max(1600, Math.round(cssW * dpr * 1.5)));
    var targetH = Math.round(targetW * 9 / 16);
    if (c.width !== targetW || c.height !== targetH) { c.width = targetW; c.height = targetH; }
  }
  function scene3dDraw() {
    var eng = scene3dEngine(); if (!eng || !scene3dState.scene) return;
    var c = $('#scene3d-canvas'); if (!c) return;
    scene3dFitCanvas(c);
    eng.render(c, scene3dState.scene, scene3dState.cam, scene3dState.time, { selectedId: scene3dState.selectedId, showLabels: scene3dState.showLabels });
  }
  function scene3dSelected() {
    if (!scene3dState.scene || !scene3dState.selectedId) return null;
    return (scene3dState.scene.objects || []).filter(function (o) { return o.id === scene3dState.selectedId; })[0] || null;
  }
  function scene3dStatusColor(status) {
    var eng = scene3dEngine(); return (eng && eng.STATUS_COLORS[status]) || 'transparent';
  }
  function scene3dRenderObjectList() {
    var box = $('#scene3d-object-list'); if (!box || !scene3dState.scene) return;
    var objects = scene3dState.scene.objects || [];
    var count = $('#scene3d-object-count'); if (count) count.textContent = String(objects.length);
    box.innerHTML = '';
    if (!objects.length) { var empty = document.createElement('div'); empty.className = 'hint'; empty.textContent = '暂无对象，从下方添加。'; box.appendChild(empty); }
    objects.forEach(function (o) {
      var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'scene3d-obj' + (o.id === scene3dState.selectedId ? ' is-selected' : ''); btn.setAttribute('data-scene3d-obj', o.id);
      var dot = document.createElement('span'); dot.className = 'scene3d-obj-dot'; dot.style.background = o.status ? scene3dStatusColor(o.status) : o.color;
      var name = document.createElement('span'); name.className = 'scene3d-obj-name'; name.textContent = o.name;
      var type = document.createElement('span'); type.className = 'scene3d-obj-type'; var s3eng = scene3dEngine(); type.textContent = (s3eng && o.model && s3eng.MODEL_LABELS && s3eng.MODEL_LABELS[o.model]) || (s3eng && s3eng.TYPE_LABELS[o.type]) || o.type;
      btn.appendChild(dot); btn.appendChild(name); btn.appendChild(type);
      btn.addEventListener('click', function () { scene3dState.selectedId = o.id; scene3dState.tab = 'objects'; scene3dRenderTabs(); scene3dRenderObjectList(); scene3dRenderInspector(); scene3dDraw(); });
      box.appendChild(btn);
    });
  }
  function scene3dRenderTabs() {
    var a = $('#scene3d-tab-objects'), b = $('#scene3d-tab-meta');
    if (a) a.classList.toggle('is-active', scene3dState.tab === 'objects');
    if (b) b.classList.toggle('is-active', scene3dState.tab === 'meta');
  }
  function scene3dMetricText(metrics) {
    if (!metrics || typeof metrics !== 'object') return '';
    return Object.keys(metrics).map(function (k) { return k + '=' + String(metrics[k]); }).join('\n');
  }
  function scene3dParseMetrics(text) {
    var out = {};
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var idx = line.indexOf('='); if (idx < 1) return;
      var k = line.slice(0, idx).trim().slice(0, 40), v = line.slice(idx + 1).trim().slice(0, 80);
      if (k) out[k] = v;
    });
    return out;
  }
  function scene3dRouteText(route) { return (route || []).map(function (p) { return p[0] + ',' + p[1]; }).join('; '); }
  function scene3dParseRoute(text) {
    var out = [];
    String(text || '').split(/[;\n]+/).forEach(function (chunk) {
      var parts = chunk.split(','); if (parts.length < 2) return;
      var x = Number(parts[0]), z = Number(parts[1]); if (!isFinite(x) || !isFinite(z)) return;
      if (out.length < 80) out.push([x, z]);
    });
    return out;
  }
  function scene3dStatsText(stats) { return (stats || []).map(function (s) { return s.label + '=' + s.value + (s.status ? '|' + s.status : ''); }).join('\n'); }
  function scene3dParseStats(text) {
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var idx = line.indexOf('='); if (idx < 1) return;
      var label = line.slice(0, idx).trim().slice(0, 40), rest = line.slice(idx + 1).trim(); var parts = rest.split('|');
      if (out.length < 12) out.push({ label: label, value: (parts[0] || '').trim().slice(0, 40), status: (parts[1] || '').trim() });
    });
    return out;
  }
  function scene3dTasksText(tasks) { return (tasks || []).map(function (t) { return [t.name, t.status, t.owner, t.progress].join(' | '); }).join('\n'); }
  function scene3dParseTasks(text) {
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (line) {
      if (!line.trim()) return; var parts = line.split('|').map(function (x) { return x.trim(); });
      if (out.length < 30) out.push({ name: (parts[0] || '').slice(0, 80), status: (parts[1] || '').slice(0, 20), owner: (parts[2] || '').slice(0, 40), progress: Math.max(0, Math.min(100, Number(parts[3]) || 0)) });
    });
    return out;
  }
  function scene3dInsText(items) { return (items || []).map(function (x) { return x.name + '=' + x.value + (x.status ? '|' + x.status : ''); }).join('\n'); }
  function scene3dParseIns(text) {
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var idx = line.indexOf('='); if (idx < 1) return; var parts = line.slice(idx + 1).split('|');
      if (out.length < 40) out.push({ name: line.slice(0, idx).trim().slice(0, 80), value: (parts[0] || '').trim().slice(0, 40), status: (parts[1] || '').trim() });
    });
    return out;
  }
  function scene3dFieldRow(labelText, inputHtml, extraClass) {
    return '<label class="' + (extraClass || '') + '"><span>' + esc(labelText) + '</span>' + inputHtml + '</label>';
  }
  function scene3dInput(name, value, opts) {
    opts = opts || {};
    return '<input type="' + (opts.type || 'text') + '" data-scene3d-field="' + name + '" value="' + esc(value == null ? '' : String(value)) + '"' + (opts.min != null ? ' min="' + opts.min + '"' : '') + (opts.max != null ? ' max="' + opts.max + '"' : '') + (opts.step != null ? ' step="' + opts.step + '"' : '') + (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : '') + '>';
  }
  function scene3dRenderInspector() {
    var box = $('#scene3d-inspector'); if (!box || !scene3dState.scene) return;
    var eng = scene3dEngine(), scene = scene3dState.scene;
    if (scene3dState.tab === 'meta' || !scene3dSelected()) {
      var metaOpen = scene3dState.tab === 'meta';
      var html = '<div class="scene3d-meta-fields' + (metaOpen ? ' is-active' : '') + '"><h3>场景元数据</h3>' +
        scene3dFieldRow('标题', scene3dInput('scene.title', scene.title)) +
        scene3dFieldRow('副标题', scene3dInput('scene.subtitle', scene.subtitle)) +
        '<div class="scene3d-inspector-grid">' + scene3dFieldRow('主题', '<select data-scene3d-field="scene.theme">' + ['cosmic', 'lunar', 'city', 'studio'].map(function (k) { return '<option value="' + k + '"' + (scene.theme === k ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select>') +
        scene3dFieldRow('镜头距离', scene3dInput('scene.distance', scene.distance, { type: 'number', min: 5, max: 400, step: 1 })) + '</div>' +
        '<div class="scene3d-inspector-grid-3">' + scene3dFieldRow('中心 X', scene3dInput('scene.centerX', scene.center[0], { type: 'number', step: 0.5 })) + scene3dFieldRow('中心 Y', scene3dInput('scene.centerY', scene.center[1], { type: 'number', step: 0.5 })) + scene3dFieldRow('中心 Z', scene3dInput('scene.centerZ', scene.center[2], { type: 'number', step: 0.5 })) + '</div>' +
        '<label class="check"><input type="checkbox" data-scene3d-field="scene.grid"' + (scene.grid ? ' checked' : '') + '> 显示地面网格</label>' +
        scene3dFieldRow('统计指标（每行：名称=值|状态）', '<textarea data-scene3d-field="scene.stats" rows="4">' + esc(scene3dStatsText(scene.stats)) + '</textarea>') +
        scene3dFieldRow('仪器设备（每行：名称=值|状态）', '<textarea data-scene3d-field="scene.instruments" rows="4">' + esc(scene3dInsText(scene.instruments)) + '</textarea>') +
        scene3dFieldRow('任务（每行：任务名|状态|负责人|进度%）', '<textarea data-scene3d-field="scene.tasks" rows="4">' + esc(scene3dTasksText(scene.tasks)) + '</textarea>') +
        '</div>';
      if (!metaOpen) html += '<div class="hint">点击画布或左侧对象，编辑名称、位置、颜色、尺寸、状态、指标、路线/轨道等属性。</div>';
      box.innerHTML = html;
      return;
    }
    var o = scene3dSelected();
    if (!o) return;
    var typeLabel = (eng && o.model && eng.MODEL_LABELS && eng.MODEL_LABELS[o.model]) || (eng && eng.TYPE_LABELS[o.type]) || o.type;
    var modelKeys = eng && eng.MODEL_LABELS ? Object.keys(eng.MODEL_LABELS) : [];
    var modelSelect = '<select data-scene3d-field="model"><option value="">自动识别（按名称/类型）</option>' + modelKeys.map(function (k) { return '<option value="' + k + '"' + (o.model === k ? ' selected' : '') + '>' + esc(eng.MODEL_LABELS[k]) + ' · ' + k + '</option>'; }).join('') + '</select>';
    var html2 = '<div class="scene3d-object-fields is-active"><h3>' + esc(o.name) + '</h3><div class="hint" style="margin-bottom:6px">' + esc(typeLabel) + ' · ' + esc(o.id) + '</div>' +
      scene3dFieldRow('名称', scene3dInput('name', o.name)) +
      (o.type === 'box' || o.type === 'cylinder' || o.type === 'sphere' ? scene3dFieldRow('真实设备模型', modelSelect) : '') +
      '<div class="scene3d-inspector-grid">' + scene3dFieldRow('状态', '<select data-scene3d-field="status">' + ['', 'online', 'active', 'warning', 'alert', 'offline'].map(function (k) { return '<option value="' + k + '"' + (o.status === k ? ' selected' : '') + '>' + (k ? ((eng.STATUS_LABELS[k] || k) + ' · ' + k) : '无') + '</option>'; }).join('') + '</select>') +
      scene3dFieldRow('颜色', '<div class="scene3d-color-row"><input type="color" data-scene3d-field="color" value="' + esc(o.color) + '">' + scene3dInput('colorHex', o.color) + '</div>') + '</div>' +
      '<div class="scene3d-inspector-grid-3">' + scene3dFieldRow('X', scene3dInput('x', o.x, { type: 'number', step: 0.5 })) + scene3dFieldRow('Y', scene3dInput('y', o.y, { type: 'number', step: 0.5 })) + scene3dFieldRow('Z', scene3dInput('z', o.z, { type: 'number', step: 0.5 })) + '</div>';
    if (o.type === 'box') html2 += '<div class="scene3d-inspector-grid-3">' + scene3dFieldRow('宽 W', scene3dInput('w', o.w, { type: 'number', min: 0.05, step: 0.1 })) + scene3dFieldRow('高 H', scene3dInput('h', o.h, { type: 'number', min: 0.05, step: 0.1 })) + scene3dFieldRow('深 D', scene3dInput('d', o.d, { type: 'number', min: 0.05, step: 0.1 })) + '</div>';
    if (o.type === 'cylinder') html2 += '<div class="scene3d-inspector-grid">' + scene3dFieldRow('半径', scene3dInput('radius', o.radius, { type: 'number', min: 0.05, step: 0.1 })) + scene3dFieldRow('高度', scene3dInput('height', o.height, { type: 'number', min: 0.05, step: 0.1 })) + '</div>';
    if (o.type === 'sphere') html2 += scene3dFieldRow('半径', scene3dInput('radius', o.radius, { type: 'number', min: 0.05, step: 0.1 }));
    if (o.type === 'ring') html2 += '<div class="scene3d-inspector-grid">' + scene3dFieldRow('半径', scene3dInput('radius', o.radius, { type: 'number', min: 0.1, step: 0.5 })) + scene3dFieldRow('内径比例', scene3dInput('inner', o.inner, { type: 'number', min: 0.05, max: 0.95, step: 0.05 })) + scene3dFieldRow('环宽', scene3dInput('ringWidth', o.ringWidth, { type: 'number', min: 0.2, step: 0.2 })) + scene3dFieldRow('竖直环形', '<input type="checkbox" data-scene3d-field="vertical"' + (o.vertical ? ' checked' : '') + '>') + '</div>';
    if (o.type === 'path') html2 += '<div class="scene3d-inspector-grid">' + scene3dFieldRow('路宽', scene3dInput('width', o.width, { type: 'number', min: 0.2, step: 0.2 })) + scene3dFieldRow('流动速度', scene3dInput('flowSpeed', o.flowSpeed, { type: 'number', min: 0.1, max: 10, step: 0.1 })) + scene3dFieldRow('虚线', '<input type="checkbox" data-scene3d-field="dashed"' + (o.dashed ? ' checked' : '') + '>') + scene3dFieldRow('闭合路径', '<input type="checkbox" data-scene3d-field="closed"' + (o.closed ? ' checked' : '') + '>') + scene3dFieldRow('流动动画', '<input type="checkbox" data-scene3d-field="flow"' + (o.flow ? ' checked' : '') + '>') + '</div>' + scene3dFieldRow('路径点（x,z; x,z）', '<textarea data-scene3d-field="points" rows="3">' + esc(scene3dRouteText(o.points)) + '</textarea>');
    if (o.type === 'label') html2 += scene3dFieldRow('显示文本', scene3dInput('text', o.text));
    html2 += '<div class="scene3d-inspector-grid">' + scene3dFieldRow('旋转角度', scene3dInput('rot', o.rot, { type: 'number', step: 5 })) + scene3dFieldRow('自转速度', scene3dInput('spin', o.spin, { type: 'number', step: 1 })) + scene3dFieldRow('透明度', scene3dInput('opacity', o.opacity, { type: 'number', min: 0.05, max: 1, step: 0.05 })) + scene3dFieldRow('发光', scene3dInput('glow', o.glow, { type: 'number', min: 0, max: 1, step: 0.1 })) + '</div>';
    html2 += '<div class="scene3d-inspector-grid">' + scene3dFieldRow('脉冲', '<input type="checkbox" data-scene3d-field="pulse"' + (o.pulse ? ' checked' : '') + '>') + scene3dFieldRow('闪烁', '<input type="checkbox" data-scene3d-field="blink"' + (o.blink ? ' checked' : '') + '>') + scene3dFieldRow('显示标注', '<input type="checkbox" data-scene3d-field="showLabel"' + (o.showLabel ? ' checked' : '') + '>') + scene3dFieldRow('名称标签', '<input type="checkbox" data-scene3d-field="label"' + (o.label ? ' checked' : '') + '>') + '</div>';
    html2 += scene3dFieldRow('指标（每行：名称=值）', '<textarea data-scene3d-field="metrics" rows="3">' + esc(scene3dMetricText(o.metrics)) + '</textarea>') +
      scene3dFieldRow('描述', '<textarea data-scene3d-field="description" rows="2">' + esc(o.description) + '</textarea>');
    if (o.type !== 'label' && o.type !== 'ring') html2 += scene3dFieldRow('移动路线（x,z; x,z）', '<textarea data-scene3d-field="route" rows="2">' + esc(scene3dRouteText(o.route)) + '</textarea>') + '<div class="scene3d-inspector-grid">' + scene3dFieldRow('路线速度', scene3dInput('routeSpeed', o.routeSpeed, { type: 'number', step: 0.2 })) + scene3dFieldRow('路线相位', scene3dInput('routePhase', o.routePhase, { type: 'number', min: 0, max: 1, step: 0.05 })) + '</div>';
    var orbitOn = !!o.orbit;
    html2 += '<label class="check"><input type="checkbox" data-scene3d-field="orbitOn"' + (orbitOn ? ' checked' : '') + '> 轨道运动（绕中心公转）</label>';
    if (orbitOn) html2 += '<div class="scene3d-inspector-grid">' + scene3dFieldRow('轨道半径', scene3dInput('orbit.radius', o.orbit.radius, { type: 'number', min: 0.1, step: 0.5 })) + scene3dFieldRow('公转速度', scene3dInput('orbit.speed', o.orbit.speed, { type: 'number', step: 0.05 })) + scene3dFieldRow('相位', scene3dInput('orbit.phase', o.orbit.phase, { type: 'number', step: 0.1 })) + scene3dFieldRow('轨道高度 Y', scene3dInput('orbit.y', o.orbit.y, { type: 'number', step: 0.5 })) + '</div>';
    html2 += '<div class="scene3d-obj-actions"><button type="button" class="btn ghost" data-scene3d-action="duplicate">复制对象</button><button type="button" class="btn danger" data-scene3d-action="delete">删除对象</button></div></div>';
    box.innerHTML = html2;
  }
  function scene3dSyncMetaUI() {
    if (!scene3dState.scene) return;
    var title = $('#scene3d-title'); if (title && document.activeElement !== title) title.value = scene3dState.scene.title;
    var preset = $('#scene3d-scene'); if (preset) { var val = scene3dState.scene.preset || 'custom'; if ([].some.call(preset.options, function (o) { return o.value === val; })) preset.value = val; else preset.value = 'custom'; }
  }
  function scene3dRenderAll() {
    scene3dEnsure();
    scene3dSyncMetaUI();
    scene3dRenderTabs();
    scene3dRenderObjectList();
    scene3dRenderInspector();
    scene3dDraw();
  }
  function scene3dUpdateField(field, value, checked, inputEl) {
    var eng = scene3dEngine(), scene = scene3dState.scene; if (!eng || !scene) return;
    if (field.indexOf('scene.') === 0) {
      var key = field.slice(6);
      if (key === 'title') scene.title = String(value || '').slice(0, 100);
      else if (key === 'subtitle') scene.subtitle = String(value || '').slice(0, 240);
      else if (key === 'theme') scene.theme = eng.THEMES[value] ? value : 'studio';
      else if (key === 'distance') scene.distance = Math.max(5, Math.min(400, Number(value) || 32));
      else if (key === 'centerX') scene.center[0] = Number(value) || 0;
      else if (key === 'centerY') scene.center[1] = Number(value) || 0;
      else if (key === 'centerZ') scene.center[2] = Number(value) || 0;
      else if (key === 'grid') scene.grid = !!checked;
      else if (key === 'stats') scene.stats = scene3dParseStats(value);
      else if (key === 'tasks') scene.tasks = scene3dParseTasks(value);
      else if (key === 'instruments') scene.instruments = scene3dParseIns(value);
      scene3dState.scene = eng.normalizeScene(scene);
      if (key === 'title') { var ti = $('#scene3d-title'); if (ti && ti !== document.activeElement) ti.value = scene.title; }
      if (key === 'distance' || key === 'theme' || key === 'grid') scene3dState.cam = scene3dState.cam || eng.defaultCamera(scene);
      return;
    }
    var o = scene3dSelected(); if (!o) return;
    var raw = field.indexOf('orbit.') === 0 ? field.slice(6) : field;
    if (field === 'orbitOn') { o.orbit = checked ? { cx: 0, cz: 0, radius: Math.max(5, Math.hypot(o.x, o.z) || 10), speed: 0.4, phase: Math.atan2(o.z, o.x) || 0, y: o.y } : null; }
    else if (field === 'color') { o.color = /^#[0-9a-f]{6}$/i.test(value) ? value : o.color; }
    else if (field === 'colorHex') { if (/^#[0-9a-f]{6}$/i.test(value)) { o.color = value; var ci = document.querySelector('[data-scene3d-field="color"]'); if (ci) ci.value = value; } }
    else if (field === 'metrics') o.metrics = scene3dParseMetrics(value);
    else if (field === 'points') o.points = scene3dParseRoute(value);
    else if (field === 'route') o.route = scene3dParseRoute(value);
    else if (field === 'description') o.description = String(value || '').slice(0, 500);
    else if (field === 'text') o.text = String(value || '').slice(0, 60);
    else if (field === 'name') { o.name = String(value || '').slice(0, 80) || o.name; }
    else if (field === 'status') o.status = eng.STATUS_COLORS[value] ? value : '';
    else if (field === 'model') o.model = (eng.MODEL_LABELS && eng.MODEL_LABELS[value]) ? value : '';
    else if (field === 'type') { /* type immutable */ }
    else if (['pulse', 'blink', 'label', 'showLabel', 'vertical', 'dashed', 'closed', 'flow'].indexOf(field) >= 0) o[field] = !!checked;
    else if (field === 'rot' || field === 'spin' || field === 'routeSpeed' || field === 'routePhase' || field === 'opacity' || field === 'glow' || field === 'w' || field === 'h' || field === 'd' || field === 'radius' || field === 'height' || field === 'width' || field === 'inner' || field === 'ringWidth' || field === 'flowSpeed' || field === 'x' || field === 'y' || field === 'z') o[field] = Number(value);
    else if (raw === 'radius' || raw === 'speed' || raw === 'phase' || raw === 'y') { if (o.orbit) o.orbit[raw] = Number(value); }
    if (field === 'name' || field === 'color' || field === 'status' || field === 'type' || field === 'model') scene3dRenderObjectList();
    if (field === 'orbitOn' || field === 'model') scene3dRenderInspector();
  }
  function scene3dBind() {
    if (scene3dState.bound) return; scene3dState.bound = true;
    var c = $('#scene3d-canvas'); if (!c) return;
    window.addEventListener('resize', function () { if (scene3dState.scene) scene3dDraw(); });
    if (window.ResizeObserver) { try { new ResizeObserver(function () { if (scene3dState.scene) scene3dDraw(); }).observe(c); } catch (e) {} }
    c.addEventListener('pointerdown', function (e) { if (e.pointerType === 'mouse' && e.button !== 0) return; e.preventDefault(); try { c.setPointerCapture(e.pointerId); } catch (err) {} scene3dState.dragging = true; scene3dState.dragMoved = false; scene3dState.lastX = e.clientX; scene3dState.lastY = e.clientY; });
    c.addEventListener('pointermove', function (e) {
      if (!scene3dState.dragging) return; e.preventDefault();
      var dx = e.clientX - scene3dState.lastX, dy = e.clientY - scene3dState.lastY; scene3dState.lastX = e.clientX; scene3dState.lastY = e.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 2) scene3dState.dragMoved = true;
      if (!scene3dState.cam) return;
      scene3dState.cam.rotY += dx * 0.008; scene3dState.cam.rotX = Math.max(0.08, Math.min(1.35, scene3dState.cam.rotX + dy * 0.006)); scene3dDraw();
    });
    function endDrag(e) { scene3dState.dragging = false; try { if (e && c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId); } catch (err) {} }
    c.addEventListener('pointerup', function (e) {
      var moved = scene3dState.dragMoved; endDrag(e);
      if (moved || !scene3dState.scene) return;
      var rect = c.getBoundingClientRect();
      var x = (e.clientX - rect.left) / rect.width * c.width, y = (e.clientY - rect.top) / rect.height * c.height;
      var obj = scene3dEngine().pick(scene3dState.scene, scene3dState.cam, c, x, y, scene3dState.time);
      scene3dState.selectedId = obj ? obj.id : '';
      scene3dState.tab = 'objects';
      scene3dRenderTabs(); scene3dRenderObjectList(); scene3dRenderInspector(); scene3dDraw();
    });
    c.addEventListener('pointercancel', endDrag);
    c.addEventListener('wheel', function (e) {
      e.preventDefault(); if (!scene3dState.cam) return;
      scene3dState.cam.zoom = Math.max(0.5, Math.min(2.2, scene3dState.cam.zoom * (e.deltaY < 0 ? 1.08 : 0.92)));
      var z = $('#scene3d-zoom'); if (z) z.value = String(scene3dState.cam.zoom);
      var lab = $('#scene3d-zoom-label'); if (lab) lab.textContent = Math.round(scene3dState.cam.zoom * 100) + '%';
      scene3dDraw();
    }, { passive: false });
    $('#scene3d-zoom').addEventListener('input', function () { if (scene3dState.cam) scene3dState.cam.zoom = Number(this.value) || 1; var lab = $('#scene3d-zoom-label'); if (lab) lab.textContent = Math.round((scene3dState.cam ? scene3dState.cam.zoom : 1) * 100) + '%'; scene3dDraw(); });
    $('#scene3d-labels').addEventListener('change', function () { scene3dState.showLabels = !!this.checked; scene3dDraw(); });
    $('#scene3d-title').addEventListener('input', function () { if (scene3dState.scene) scene3dState.scene.title = String(this.value || '').slice(0, 100); scene3dDraw(); });
    $('#scene3d-scene').addEventListener('change', function () {
      if (!scene3dEngine() || !scene3dState.scene) return;
      var preset = this.value;
      var next = scene3dEngine().getPreset(preset);
      scene3dState.scene = next; scene3dState.cam = scene3dEngine().defaultCamera(next); scene3dState.selectedId = ''; scene3dState.tab = 'objects';
      scene3dRenderAll();
    });
    $('#scene3d-reset').addEventListener('click', function () {
      if (!scene3dState.scene || !scene3dEngine()) return;
      scene3dState.cam = scene3dEngine().defaultCamera(scene3dState.scene); scene3dState.selectedId = ''; var z = $('#scene3d-zoom'); if (z) z.value = '1'; var lab = $('#scene3d-zoom-label'); if (lab) lab.textContent = '100%'; scene3dRenderAll();
    });
    $('#scene3d-view').addEventListener('click', function () {
      if (!scene3dState.cam) return;
      var views = [{ rotX: 0.55, rotY: -0.62 }, { rotX: 0.25, rotY: 0 }, { rotX: 1.15, rotY: -0.62 }, { rotX: 0.5, rotY: 2.35 }];
      var cur = views.reduce(function (best, v, i) { var d = Math.abs(v.rotX - scene3dState.cam.rotX) + Math.abs(v.rotY - scene3dState.cam.rotY); return d < best.d ? { i: i, d: d } : best; }, { i: 0, d: Infinity }).i;
      var nv = views[(cur + 1) % views.length]; scene3dState.cam.rotX = nv.rotX; scene3dState.cam.rotY = nv.rotY; scene3dDraw();
    });
    $('#scene3d-tab-objects').addEventListener('click', function () { scene3dState.tab = 'objects'; scene3dRenderTabs(); scene3dRenderInspector(); });
    $('#scene3d-tab-meta').addEventListener('click', function () { scene3dState.tab = 'meta'; scene3dRenderTabs(); scene3dRenderInspector(); });
    $('#scene3d-add').addEventListener('click', function () {
      var eng = scene3dEngine(); if (!eng || !scene3dState.scene) return;
      if (scene3dState.scene.objects.length >= eng.MAX_OBJECTS) { toast('对象数量已达上限', 'fail'); return; }
      var typeEl = $('#scene3d-add-type'); var rawType = typeEl ? typeEl.value : 'box'; var typeParts = String(rawType).split(':'); var type = typeParts[0] || 'box'; var model = (typeParts[1] && eng.MODEL_LABELS && eng.MODEL_LABELS[typeParts[1]]) ? typeParts[1] : '';
      var prefix = model || type;
      var used = {}; scene3dState.scene.objects.forEach(function (o) { used[o.id] = 1; });
      var n = 1; while (used[prefix + '-' + n]) n++;
      var base = { id: prefix + '-' + n, name: ((model && eng.MODEL_LABELS[model]) || eng.TYPE_LABELS[type] || type) + ' ' + n, type: type, model: model, x: 0, y: type === 'path' ? 0.05 : (type === 'ring' ? 0 : 1.2), z: 0, color: ['#38bdf8', '#0ea5a4', '#f59e0b', '#8b5cf6', '#ef4444'][n % 5], status: 'online', label: true, showLabel: true, description: '', metrics: {} };
      if (type === 'box') { base.w = 1.4; base.h = 1.8; base.d = 1.4; }
      else if (type === 'cylinder') { base.radius = 0.6; base.height = 2.2; base.y = 1.1; }
      else if (type === 'sphere') { base.radius = 0.8; base.y = 1.0; }
      else if (type === 'ring') { base.radius = 2.4; base.inner = 0.55; base.ringWidth = 1.2; base.y = 0.05; }
      else if (type === 'path') { base.points = [[-4, 0], [4, 0]]; base.width = 2; base.y = 0.05; }
      else if (type === 'label') { base.y = 2.2; base.text = '新标注'; }
      if (model === 'habitat' || model === 'lab') { base.w = 2.8; base.h = 2.6; base.d = 2.8; base.y = 1.3; }
      else if (model === 'airlock') { base.type = 'cylinder'; base.radius = 0.85; base.height = 2.0; base.y = 1.0; }
      else if (model === 'building') { base.w = 3.2; base.h = 4.0; base.d = 3.0; base.y = 2.0; }
      else if (model === 'warehouse') { base.w = 4.0; base.h = 2.4; base.d = 3.0; base.y = 1.2; }
      else if (model === 'rack') { base.w = 1.2; base.h = 2.2; base.d = 1.2; base.y = 1.1; }
      else if (model === 'solar') { base.w = 3.6; base.h = 0.24; base.d = 2.0; base.y = 1.4; base.rot = -24; }
      else if (model === 'tank') { base.type = 'cylinder'; base.radius = 1.2; base.height = 3.0; base.y = 1.5; }
      else if (model === 'antenna') { base.type = 'cylinder'; base.radius = 0.32; base.height = 5.0; base.y = 2.5; }
      else if (model === 'pump') { base.type = 'cylinder'; base.radius = 0.72; base.height = 1.6; base.y = 0.8; }
      else if (model === 'robotArm') { base.w = 1.2; base.h = 2.6; base.d = 1.2; base.y = 1.3; }
      else if (model === 'rover') { base.w = 1.6; base.h = 1.3; base.d = 2.6; base.y = 0.65; }
      else if (model === 'drone') { base.w = 1.5; base.h = 0.7; base.d = 1.5; base.y = 2.2; }
      else if (model === 'human') { base.w = 0.8; base.h = 1.8; base.d = 0.8; base.y = 0.9; }
      else if (model === 'console') { base.w = 2.4; base.h = 1.3; base.d = 1.3; base.y = 0.65; }
      else if (model === 'conveyor') { base.w = 4.2; base.h = 0.8; base.d = 1.2; base.y = 0.4; }
      var obj = eng.normalizeObject(base, scene3dState.scene.objects.length);
      scene3dState.scene.objects.push(obj); scene3dState.selectedId = obj.id; scene3dState.tab = 'objects';
      scene3dRenderAll(); toast('已添加对象：' + obj.name);
    });
    $('#scene3d-reset-data').addEventListener('click', function () {
      var eng = scene3dEngine(); if (!eng || !scene3dState.scene) return;
      var preset = scene3dState.scene.preset || 'custom';
      confirmAction('重置当前场景', '将当前场景数据重置为预设「' + preset + '」，你的自定义对象修改会被替换，是否继续？').then(function (ok) {
        if (!ok) return;
        var next = eng.getPreset(preset); scene3dState.scene = next; scene3dState.cam = eng.defaultCamera(next); scene3dState.selectedId = ''; scene3dState.tab = 'objects'; scene3dRenderAll();
      });
    });
    $('#scene3d-inspector').addEventListener('input', function (e) {
      var t = e.target; if (!t || !t.getAttribute) return; var field = t.getAttribute('data-scene3d-field'); if (!field) return;
      scene3dUpdateField(field, t.type === 'checkbox' ? t.value : t.value, t.checked, t); scene3dDraw();
    });
    $('#scene3d-inspector').addEventListener('change', function (e) {
      var t = e.target; if (!t || !t.getAttribute) return; var field = t.getAttribute('data-scene3d-field'); if (!field) return;
      scene3dUpdateField(field, t.value, t.checked, t); scene3dDraw();
    });
    $('#scene3d-inspector').addEventListener('click', function (e) {
      var act = e.target.closest && e.target.closest('[data-scene3d-action]'); if (!act) return;
      var a = act.getAttribute('data-scene3d-action'); var eng = scene3dEngine(); var o = scene3dSelected(); if (!eng || !o || !scene3dState.scene) return;
      if (a === 'delete') {
        scene3dState.scene.objects = scene3dState.scene.objects.filter(function (x) { return x.id !== o.id; });
        scene3dState.selectedId = ''; scene3dRenderAll(); toast('已删除对象');
      } else if (a === 'duplicate') {
        if (scene3dState.scene.objects.length >= eng.MAX_OBJECTS) { toast('对象数量已达上限', 'fail'); return; }
        var copy = JSON.parse(JSON.stringify(o)); var used = {}; scene3dState.scene.objects.forEach(function (x) { used[x.id] = 1; });
        var base = o.id + '-copy', n = 1, id = base; while (used[id]) { n++; id = base + n; }
        copy.id = id; copy.name = o.name + ' 副本'; copy.x += 1.5; copy.z += 1.5;
        scene3dState.scene.objects.push(eng.normalizeObject(copy, scene3dState.scene.objects.length)); scene3dState.selectedId = id; scene3dRenderAll();
      }
    });
    $('#scene3d-close').addEventListener('click', function () { try { $('#dlg-scene3d').close(); } catch (e) {} });
    function scene3dBlob() { return new Promise(function (resolve) { var c = $('#scene3d-canvas'); var eng = scene3dEngine(); if (!c) return resolve(null); scene3dFitCanvas(c); if (eng && scene3dState.scene) eng.render(c, scene3dState.scene, scene3dState.cam, scene3dState.time, {}); else scene3dDraw(); c.toBlob(resolve, 'image/png'); }); }
    $('#scene3d-export').addEventListener('click', async function () {
      var blob = await scene3dBlob(); if (!blob) { toast('导出失败', 'fail'); return; }
      var url = URL.createObjectURL(blob); var a = document.createElement('a'); a.href = url; a.download = 'scene3d-' + Date.now() + '.png'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { try { URL.revokeObjectURL(url); } catch (err) {} }, 1500);
    });
    $('#scene3d-insert').addEventListener('click', async function () {
      var btn = this; if (!state.current) { toast('请先打开一篇文章', 'fail'); return; }
      if (btn.disabled) return; btn.disabled = true; var oldText = btn.textContent; btn.textContent = '处理中…';
      try {
        if (!scene3dState.scene) throw new Error('场景未初始化');
        var eng = scene3dEngine(); if (!eng) throw new Error('3D 引擎未加载');
        var blob = await scene3dBlob(); if (!blob) throw new Error('场景导出失败');
        var filename = 'scene3d-' + Date.now() + '.png';
        var url = await uploadBlob(new File([blob], filename, { type: 'image/png' }), filename);
        var sceneJson = JSON.stringify(scene3dState.scene);
        if (sceneJson.length > 220000) throw new Error('场景数据过大，请减少对象或精简文本');
        var html = '<div class="tm-scene3d" data-scene3d="' + esc(sceneJson) + '" contenteditable="false"><img src="' + esc(url) + '" alt="' + esc(scene3dState.scene.title) + '"></div>';
        var editingEl = scene3dState.editingEl;
        if (state.mode !== 'markdown' && state.tinymce) {
          if (editingEl && editingEl.isConnected) {
            state.tinymce.dom.setOuterHTML(editingEl, html);
            state.tinymce.nodeChanged();
          } else {
            restoreRichSelection();
            state.tinymce.insertContent(html + '<p><br></p>');
          }
          setDirty(true); updateWordCount(); renderOutline();
        } else {
          insertMarkdownAtCursor('\n\n' + html + '\n\n');
        }
        try { $('#dlg-scene3d').close(); } catch (e) {}
        scene3dState.editingEl = null;
        toast(editingEl ? '3D 场景已更新' : '3D 场景已插入文章');
      } catch (err) { toast('插入 3D 场景失败：' + ((err && err.message) || '未知错误'), 'fail'); }
      finally { btn.disabled = false; btn.textContent = oldText || '插入到文章'; }
    });
    $('#dlg-scene3d').addEventListener('close', function () {
      scene3dState.dragging = false;
      if (scene3dState.raf) { cancelAnimationFrame(scene3dState.raf); scene3dState.raf = 0; }
    });
    window.addEventListener('resize', function () {
      var dlg = $('#dlg-scene3d'); if (!dlg || !dlg.open) return;
      scene3dDraw();
    });
  }
  function scene3dAnimate() {
    var dlg = $('#dlg-scene3d');
    if (!dlg || !dlg.open || !scene3dState.scene) { scene3dState.raf = 0; return; }
    function tick(ts) {
      if (!dlg.open) { scene3dState.raf = 0; return; }
      if (!document.hidden && scene3dState.scene && scene3dState.scene.animated) {
        if (ts - scene3dState.lastFrame >= 90) { scene3dState.lastFrame = ts; scene3dState.time = ts; scene3dDraw(); }
      }
      scene3dState.raf = requestAnimationFrame(tick);
    }
    if (!scene3dState.raf) scene3dState.raf = requestAnimationFrame(tick);
  }
  function openScene3d(existingEl) {
    if (!state.current) { toast('请先打开一篇文章再使用 3D 场景', 'fail'); return; }
    var eng = scene3dEnsure(); if (!eng) return;
    scene3dBind();
    scene3dState.editingEl = existingEl && existingEl.isConnected ? existingEl : null;
    var loaded = null;
    if (scene3dState.editingEl) {
      try { loaded = JSON.parse(scene3dState.editingEl.getAttribute('data-scene3d') || 'null'); } catch (e) { loaded = null; }
    }
    if (loaded) scene3dState.scene = eng.normalizeScene(loaded);
    else {
      var presetSel = $('#scene3d-scene');
      var preset = presetSel ? presetSel.value : 'lunar-base';
      scene3dState.scene = eng.getPreset(preset || 'lunar-base');
    }
    scene3dState.cam = eng.defaultCamera(scene3dState.scene);
    scene3dState.selectedId = '';
    scene3dState.tab = 'objects';
    scene3dState.showLabels = true;
    var lab = $('#scene3d-labels'); if (lab) lab.checked = true;
    var z = $('#scene3d-zoom'); if (z) z.value = '1';
    var zl = $('#scene3d-zoom-label'); if (zl) zl.textContent = '100%';
    $('#scene3d-insert').textContent = scene3dState.editingEl ? '更新到文章' : '插入到文章';
    scene3dRenderAll();
    var dlg = $('#dlg-scene3d'); try { dlg.showModal(); } catch (e) {}
    scene3dState.time = performance.now();
    scene3dDraw();
    scene3dAnimate();
  }
  async function openHistory() {
    if (!state.current) return;
    var historyPath = state.current.path;
    $('#history-list').innerHTML = '<div class="hint">加载中…</div>';
    $('#dlg-history').showModal();
    try {
      var commits = await listCommits(historyPath);
      if (!state.current || state.current.path !== historyPath) return;
      if (!commits.length) { $('#history-list').innerHTML = '<div class="hint">暂无历史版本</div>'; return; }
      $('#history-list').innerHTML = commits.map(function (c) {
        return '<button class="history-item" data-sha="' + esc(c.sha) + '" type="button"><span class="hmsg">' + esc(c.commit.message.split('\n')[0]) + '</span><time>' + fmtDateTime(c.commit.author.date) + '</time></button>';
      }).join('');
    } catch (e) { if (state.current && state.current.path === historyPath) $('#history-list').innerHTML = '<div class="hint">读取失败：' + esc(e.message) + '</div>'; }
  }
  async function restoreVersion(sha) {
    if (!state.current) return;
    var restorePath = state.current.path;
    if (state.dirty) {
      var okRestore = await confirmAction('恢复历史版本', '当前有未保存修改。恢复历史版本会覆盖编辑器内容（当前修改会先存入本机恢复点），是否继续？');
      if (!okRestore) return;
      try { autosave(serializeEditor()); } catch (e) {}
    }
    try {
      var f = await getFile(restorePath, sha);
      if (!state.current || state.current.path !== restorePath) return;
      var parsed = parseDoc(f.text, restorePath);
      if (parsed.yamlError) { toast('该历史版本 front matter 解析失败，已取消恢复：' + parsed.yamlError, 'fail'); return; }
      var fresh = docFromFile(state.current.path, f.text, state.current.sha);
      Object.assign(state.current, fresh);
      $('#ed-title').value = String(state.current.title || ''); autosizeTitle();
      $('#chip-date').textContent = state.current.date || '';
      $('#chip-folder').textContent = state.current.draft ? '草稿' : folderName(state.current.folder);
      $('#ed-path').textContent = state.current.path.replace(/^_posts\//, '').replace(/^_drafts\//, '草稿 · ');
      setEditorMarkdown(parsed.body || '');
      applyTypo(state.current.fm);
      setDirty(true);
      renderList();
      try { updateWordCount(); } catch (e) {}
      $('#dlg-history').close();
      toast('已载入历史版本，保存后生效');
    } catch (e) { toast('读取版本失败：' + e.message, 'fail'); }
  }
  function loadSiteThemeSetting() {
    var sel = $('#set-blog-theme');
    if (!sel) return;
    state.siteDefaultTheme = null;
    sel.value = 'ivory';
    state.siteThemePromise = getFile('_data/site_theme.yml').then(function (f) {
      var d = {};
      try { d = jsyaml.load(f.text) || {}; } catch (e) {}
      var id = d.default_theme || 'ivory';
      state.siteDefaultTheme = id;
      if ($('#set-blog-theme')) $('#set-blog-theme').value = id;
    }).catch(function () { state.siteDefaultTheme = 'ivory'; });
  }
  function saveBlogDefaultTheme(theme) {
    if (!state.authenticated) return;
    getFile('_data/site_theme.yml').then(function (f) {
      var text = '# 站点默认主题（Studio → 设置可修改；新访客优先使用该主题）\ndefault_theme: ' + theme + '\n';
      return putFile('_data/site_theme.yml', text, f.sha, 'studio: 设置博客默认主题为 ' + theme);
    }).then(function () {
      state.siteDefaultTheme = theme;
      toast('博客默认主题已保存，部署后生效');
    }).catch(function (e) {
      toast('保存博客默认主题失败：' + e.message, 'fail');
    });
  }
  function openSettings() {
    // 不把 Token 预填进对话框 DOM：GitHub Token 只由服务端加密保存，对话框留空表示保持当前登录。
    if ($('#set-gh-token')) $('#set-gh-token').value = '';
    if ($('#set-upload-token')) $('#set-upload-token').value = '';
    $('#set-theme').value = safeGet(LS.theme, 'light') || 'light';
    $('#set-default-size').value = safeGet('studio_default_size', '16') || 16;
    $('#set-default-leading').value = safeGet('studio_default_leading', '1.9') || 1.9;
    $('#set-default-width').value = safeGet('studio_default_width', '760') || 760;
    loadSiteThemeSetting();
    $('#dlg-settings').showModal();
  }
  async function openPreflight() {
    if (!state.current) return;
    var md = serializeEditor();
    var html = state.tinymce && state.mode !== 'markdown' ? state.tinymce.getContent() : markdownToHtml(md);
    var title = ($('#ed-title').value || '').trim();
    var desc = ((state.current.fm || {}).description || $('#meta-description').value || '').trim();
    var cats = state.current.categories || [];
    var tags = state.current.tags || [];
    var checks = [];
    checks.push({ ok: !!title, label: '标题', hint: title ? title : '标题为空' });
    checks.push({ ok: title.length <= 60, label: '标题长度', hint: title.length + ' 字符（建议 ≤60）' });
    checks.push({ ok: !!desc, label: '摘要', hint: desc ? desc.slice(0, 50) : '建议补充 description，利于 SEO 与列表展示' });
    checks.push({ ok: !!(state.current.fm && state.current.fm.image), label: '封面图', hint: (state.current.fm && state.current.fm.image) ? '已设置' : '未设置封面' });
    checks.push({ ok: cats.length > 0, label: '分类', hint: cats.length ? cats.join(' / ') : '至少添加一个分类' });
    checks.push({ ok: tags.length > 0, label: '标签', hint: tags.length ? tags.join(' / ') : '建议添加标签' });
    var words = wordCount(md);
    checks.push({ ok: words >= 300, label: '正文长度', hint: words + ' 字' });
    var h1 = (html.match(/<h1[\s>]/gi) || []).length;
    checks.push({ ok: h1 <= 1, label: '标题层级', hint: h1 > 1 ? '文章内出现多个 H1' : '层级正常' });
    var imgs = [];
    try { var doc = new DOMParser().parseFromString(html, 'text/html'); imgs = Array.prototype.slice.call(doc.querySelectorAll('img')); } catch (e) {}
    var noAlt = imgs.filter(function (i) { return !i.getAttribute('alt'); }).length;
    checks.push({ ok: noAlt === 0, label: '图片替代文本', hint: imgs.length ? (imgs.length - noAlt) + '/' + imgs.length + ' 张有 alt' : '无图片' });
    $('#check-list').innerHTML = checks.map(function (c) {
      return '<div class="check-row ' + (c.ok ? 'ok' : 'warn') + '"><span class="check-icon">' + (c.ok ? '✓' : '⚠') + '</span><div><b>' + esc(c.label) + '</b><small>' + esc(c.hint) + '</small></div></div>';
    }).join('');
    $('#dlg-check').showModal();
  }
  var activeMenuCleanup = null;
  function showMenu(anchor, items) {
    if (activeMenuCleanup) { try { activeMenuCleanup(false); } catch (e) {} }
    var old = $('.menu-pop'); if (old) old.remove();
    var el = document.createElement('div');
    el.className = 'menu-pop';
    el.setAttribute('role', 'menu');
    el.setAttribute('aria-label', '操作菜单');
    el.innerHTML = items.map(function (it, i) {
      if (it.sep) return '<div class="menu-sep"></div>';
      return '<button type="button" role="menuitem" tabindex="-1" data-mi="' + i + '" class="' + (it.danger ? 'danger' : '') + '">' + esc(it.label) + '</button>';
    }).join('');
    document.body.appendChild(el);
    var r = anchor.getBoundingClientRect();
    function place() {
      if (!el.isConnected) return;
      var vw = window.innerWidth, vh = window.innerHeight;
      var mw = el.offsetWidth, mh = el.offsetHeight;
      var left = Math.max(8, Math.min(vw - mw - 8, r.right - mw));
      var top = r.bottom + 6;
      if (top + mh > vh - 8) top = r.top - mh - 6;
      top = Math.max(8, Math.min(vh - mh - 8, top));
      el.style.left = left + 'px'; el.style.top = top + 'px';
    }
    place();
    requestAnimationFrame(place);
    function close(restoreFocus) {
      document.removeEventListener('click', onDocClick, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
      if (el.isConnected) el.remove();
      if (activeMenuCleanup === close) activeMenuCleanup = null;
      if (restoreFocus !== false) {
        try { if (anchor && anchor.focus) anchor.focus({ preventScroll: true }); } catch (e) {}
      }
    }
    activeMenuCleanup = close;
    function onDocClick(e) { if (!el.contains(e.target) && e.target !== anchor) close(); }
    function onScroll(e) { if (e.target === el || el.contains(e.target)) return; close(); }
    function onResize() { close(); }
    function menuItems() { return $$('[role="menuitem"]:not([disabled])', el); }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      var list = menuItems(); if (!list.length) return;
      var idx = list.indexOf(document.activeElement);
      if (e.key === 'Home') idx = 0;
      else if (e.key === 'End') idx = list.length - 1;
      else if (e.key === 'ArrowDown') idx = (idx + 1) % list.length;
      else idx = (idx <= 0 ? list.length - 1 : idx - 1);
      e.preventDefault();
      try { list[idx].focus({ preventScroll: true }); } catch (err) {}
    }
    document.addEventListener('click', onDocClick, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-mi]'); if (!b) return;
      var it = items[+b.getAttribute('data-mi')];
      close(false);
      if (it && it.action) it.action();
    });
    var firstItem = el.querySelector('[role="menuitem"]:not([disabled])');
    if (firstItem) setTimeout(function () { try { firstItem.focus({ preventScroll: true }); } catch (e) {} }, 0);
  }

  // ---------- bind ----------
  function ensureStudioThemeOptions() {
    ['#set-theme', '#set-blog-theme'].forEach(function (selector) {
      var sel = $(selector);
      if (!sel) return;
      STUDIO_BLOG_THEMES.forEach(function (theme) {
        var found = false;
        for (var i = 0; i < sel.options.length; i++) {
          if (sel.options[i].value === theme.id) { found = true; break; }
        }
        if (found) return;
        var opt = document.createElement('option');
        opt.value = theme.id;
        opt.textContent = theme.label;
        var groups = sel.querySelectorAll('optgroup');
        var target = groups[groups.length - 1] || sel;
        target.appendChild(opt);
      });
    });
  }
  function applyTheme(theme) {
    var meta = STUDIO_THEME_BY_ID[theme] || null;
    var base;
    if (theme === 'dark' || theme === 'light') base = theme;
    else if (meta) base = meta.base;
    else { theme = 'light'; base = 'light'; meta = null; }
    try { safeStore(LS.theme, theme); } catch (e) {}
    var root = document.documentElement;
    root.setAttribute('data-theme', base);
    if (meta) root.setAttribute('data-theme-id', meta.id);
    else root.removeAttribute('data-theme-id');
    // 移动端浏览器地址栏颜色跟随主题背景
    try {
      var tc = document.querySelector('meta[name="theme-color"]');
      if (tc) {
        var bg = getComputedStyle(root).getPropertyValue('--bg').trim();
        if (bg) tc.setAttribute('content', bg);
      }
    } catch (e) {}
    var btn = $('#btn-theme');
    if (btn) {
      btn.textContent = base === 'light' ? '☾' : '☀';
      btn.title = base === 'light' ? '切换到深色' : '切换到浅色';
      btn.setAttribute('aria-label', base === 'light' ? '切换到深色主题' : '切换到浅色主题');
    }
    var sel = $('#set-theme');
    if (sel) {
      var has = false;
      for (var i = 0; i < sel.options.length; i++) { if (sel.options[i].value === theme) { has = true; break; } }
      if (has) sel.value = theme;
    }
    // 已打开的编辑器需要同步主题明暗下的正文颜色/背景，避免切主题后深色正文落在浅色界面上不可读。
    if (state.current) { try { applyTypo(state.current.fm); } catch (e) {} }
    refreshEditorThemeCss();
  }
  // 供右上角常驻主题快捷菜单复用同一套主题应用与持久化逻辑。
  window.StudioTheme = { apply: applyTheme, list: STUDIO_BLOG_THEMES.slice() };
  function copyText(text, sourceEl, hideSelectors) {
    text = String(text == null ? '' : text);
    var notified = false;
    function success() { if (notified) return; notified = true; toast('已复制'); }
    function textFallback() {
      if (notified) return;
      pendingCopyText = text;
      var ok = execCopyTextarea(text) || execCopyEditable(text);
      pendingCopyText = '';
      if (ok) success(); else toast('复制失败，请长按内容选择复制', 'fail');
    }
    var selOk = false;
    if (sourceEl) {
      var hidden = [];
      try {
        (hideSelectors || []).forEach(function (sel) {
          sourceEl.querySelectorAll(sel).forEach(function (n) { hidden.push([n, n.style.display]); n.style.display = 'none'; });
        });
        pendingCopyText = text;
        selOk = execCopySelection(sourceEl);
        pendingCopyText = '';
      } finally {
        hidden.forEach(function (h) { h[0].style.display = h[1]; });
      }
      if (selOk) { success(); return; }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      var settled = false;
      var finish = function (ok) {
        if (settled) return;
        settled = true; clearTimeout(timer);
        if (ok) success(); else textFallback();
      };
      var timer = setTimeout(function () { finish(false); }, 1300);
      try {
        navigator.clipboard.writeText(text).then(function () { finish(true); }, function () { finish(false); });
      } catch (e) { finish(false); }
    } else if (!selOk) textFallback();
  }
  function execCopySelection(el) {
    var sel = window.getSelection(), old = null;
    try {
      if (!sel) return false;
      old = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      var range = document.createRange(); range.selectNodeContents(el);
      sel.removeAllRanges(); sel.addRange(range);
      return !!document.execCommand('copy');
    } catch (e) { return false; }
    finally {
      if (sel) {
        try {
          sel.removeAllRanges();
          if (old && old.startContainer && old.startContainer.isConnected) sel.addRange(old);
        } catch (e) {}
      }
    }
  }
  function execCopyTextarea(text) {
    var host = document.querySelector('dialog[open]') || document.body;
    var prev = document.activeElement;
    var ta = null;
    try {
      ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'readonly');
      ta.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;padding:0;border:0;outline:none;opacity:0.01;font-size:16px;background:transparent;color:transparent;z-index:2147483647;';
      host.appendChild(ta);
      ta.focus(); ta.select();
      if (ta.setSelectionRange) ta.setSelectionRange(0, text.length);
      return !!document.execCommand('copy');
    } catch (e) { return false; }
    finally {
      if (ta && ta.parentNode) ta.parentNode.removeChild(ta);
      if (prev && prev.focus && prev.isConnected && prev !== document.body) { try { prev.focus({ preventScroll: true }); } catch (e) {} }
    }
  }
  function execCopyEditable(text) {
    var host = document.querySelector('dialog[open]') || document.body;
    var div = null, sel = window.getSelection(), old = null;
    try {
      if (sel && sel.rangeCount) old = sel.getRangeAt(0).cloneRange();
      div = document.createElement('div');
      div.contentEditable = 'true';
      div.setAttribute('aria-hidden', 'true');
      div.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;padding:0;border:0;outline:none;opacity:0.01;overflow:hidden;z-index:2147483647;';
      div.textContent = text;
      host.appendChild(div);
      var range = document.createRange(); range.selectNodeContents(div);
      if (sel) { sel.removeAllRanges(); sel.addRange(range); }
      return !!document.execCommand('copy');
    } catch (e) { return false; }
    finally {
      if (div && div.parentNode) div.parentNode.removeChild(div);
      if (sel) {
        try {
          sel.removeAllRanges();
          if (old && old.startContainer && old.startContainer.isConnected) sel.addRange(old);
        } catch (e) {}
      }
    }
  }
  function articleUrl(doc) {
    var slug = (doc.path || '').split('/').pop().replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/\.md$/, '');
    var d = fmtDate(doc.date) || today();
    return 'https://lucky95270.github.io/' + d.replace(/-/g, '/') + '/' + slug + '/';
  }
  async function toggleDraft() {
    if (!state.current) return;
    if (state.saving) { toast('正在保存，请稍候再切换草稿状态', 'fail'); return; }
    var doc = state.current;
    if (doc.fmError) { toast('文档 front matter 解析失败，已阻止切换草稿状态以避免覆盖原元数据，请先修复 YAML 格式', 'fail'); return; }
    var base = doc.path.split('/').pop();
    var dir = doc.draft ? ('_posts/' + (doc.folder === 'root' ? '' : doc.folder + '/')) : '_drafts/';
    var target = dir + base;
    var n = 1;
    while (state.docs.some(function (d) { return d.path === target && d !== doc; })) {
      target = target.replace(/(-\d+)?\.md$/, '-' + (++n) + '.md');
    }
    var content = stringifyDoc(collectFm(), serializeEditor());
    state.saving = true;
    try {
      await commitAtomic([{ path: target, content: content }], [doc.path], doc.draft ? 'studio: 发布《' + doc.title + '》' : 'studio: 转为草稿《' + doc.title + '》');
      clearAutosave(doc.path);
      if (state.current === doc) state.dirty = false;
      var f = await getFile(target);
      var fresh = docFromFile(target, f.text, f.sha);
      state.docs = state.docs.filter(function (d) { return d.path !== doc.path; });
      state.docs.push(fresh);
      if (state.current === doc) await openDoc(target);
      renderList();
      await loadAll();
      toast(doc.draft ? '已发布' : '已转为草稿');
    } catch (e) { toast('操作失败：' + e.message, 'fail'); }
    finally { state.saving = false; }
  }
  async function toggleStar() {
    if (!state.current) return;
    if (state.saving) { toast('正在保存，请稍候再切换星标', 'fail'); return; }
    var oldFm = Object.assign({}, state.current.fm || {});
    var fm = Object.assign({}, oldFm);
    if (fm.starred) delete fm.starred; else fm.starred = true;
    state.current.fm = fm;
    setDirty(true);
    var ok = await saveDoc(false);
    if (!ok && state.current) { state.current.fm = oldFm; setDirty(true); }
    renderList();
  }
  function toggleFocus(force) {
    var app = $('#app');
    var on = typeof force === 'boolean' ? force : !app.classList.contains('focus-mode');
    app.classList.toggle('focus-mode', on);
    try { document.body.classList.toggle('studio-focus-mode', on); } catch (e) {}
    var exitBtn = $('#btn-focus-exit');
    if (exitBtn) exitBtn.hidden = !on;
    var focusToggle = $('#btn-focus-editor');
    if (focusToggle) { focusToggle.setAttribute('aria-pressed', String(on)); focusToggle.classList.toggle('active', on); }
    if (on) toast('专注模式：点左上角「退出专注」或按 Esc 退出'); else toast('已退出专注模式');
  }
  function printDoc() {
    openPreview();
    var pv = $('#dlg-preview');
    if (!pv || !pv.open) return;
    setTimeout(function () { try { if (pv.open) window.print(); } catch (e) {} }, 450);
  }
  async function runAI() {
    var action = $('#ai-action').value;
    var prompt = $('#ai-prompt').value.trim();
    if (!state.current) { toast('先打开一篇文章', 'fail'); return; }
    var usable = [];
    try {
      if (!state.aiConfig) await loadAIConfig();
      usable = aiModels().filter(function (m) { return m.hasKey && !m.disabled; });
    } catch (e) {}
    var active = usable.find(function (m) { return m.id === state.aiConfig.activeId; }) || usable[0];
    if (!active) { toast('请先在「AI 助手 → 配置管理」配置模型', 'fail'); return; }
    var md = serializeEditor();
    var sel = '';
    try { if (state.tinymce) sel = state.tinymce.selection.getContent({ format: 'text' }); } catch (e) {}
    var map = {
      summary: '请用中文总结以下文章的核心观点，输出 Markdown，控制在 300 字以内：\n\n',
      polish: '请润色以下 Markdown 文本，保留事实、标题层级与代码块，只输出润色后的 Markdown：\n\n',
      continue: '请基于以下文章继续写 2-3 段，保持原有语气、事实与 Markdown 结构，只输出续写内容：\n\n',
      'translate-en': 'Translate the following Markdown into natural English, keep headings/code blocks/images, output Markdown only:\n\n',
      'translate-zh': '把下面的 Markdown 翻译成自然中文，保留标题层级、代码块和图片，只输出 Markdown：\n\n',
      custom: (prompt || '请处理以下 Markdown：') + '\n\n'
    };
    var input = (action === 'polish' && sel) ? sel : md;
    $('#btn-ai-run').disabled = true; $('#ai-result').value = '生成中…';
    try {
      var res = await aiFetch('/chat', {
        method: 'POST',
        body: JSON.stringify({ modelId: active.id, temperature: 0.6, stream: false, messages: [
          { role: 'system', content: '你是中文技术博客写作助手，输出干净、可发布的 Markdown。' },
          { role: 'user', content: (map[action] || map.custom) + input }
        ] })
      });
      var data = await res.json();
      if (!res.ok || !data || data.ok === false) throw new Error((data && data.error) || ('HTTP ' + res.status));
      var text = data.content || '';
      $('#ai-result').value = text || '（空结果）';
      $('#btn-ai-insert').disabled = !text;
    } catch (e) {
      $('#ai-result').value = '生成失败：' + e.message + '\n（请在「AI 助手 → 配置管理」检查模型与供应商）';
    } finally { $('#btn-ai-run').disabled = false; }
  }
  function insertAIResult() {
    var text = $('#ai-result').value.trim();
    if (!text) return;
    var md = serializeEditor();
    setEditorMarkdown(md.replace(/\s*$/, '') + '\n\n' + text + '\n');
    setDirty(true);
    $('#dlg-ai').close();
    toast('已插入到文末');
  }

  // ---------- 移动端格式面板 / 媒体插入 ----------
  function tuiClick(name) {
    if (!state.tinymce) {
      var ta = $('#md-input'); var a = ta.selectionStart, b = ta.selectionEnd; var sel = ta.value.slice(a, b);
      var wrap = { bold: '**', italic: '*', strike: '~~' }[name];
      if (wrap) ta.setRangeText(wrap + sel + wrap, a, b, 'end');
      else if (name === 'bullet-list') ta.setRangeText('- ' + sel, a, b, 'end');
      else if (name === 'ordered-list') ta.setRangeText('1. ' + sel, a, b, 'end');
      else if (name === 'heading') ta.setRangeText('## ' + sel, a, b, 'end');
      else if (name === 'quote') ta.setRangeText('> ' + sel, a, b, 'end');
      else if (name === 'table') { $('#dlg-table').showModal(); return true; }
      else if (name === 'image') { $('#file-image').click(); return true; }
      else if (name === 'link') { openLinkDialog(); return true; }
      ta.focus(); renderMdPreview(); setDirty(true); updateWordCount(); return true;
    }
    var ed = state.tinymce;
    try {
      if (name === 'heading') ed.execCommand('FormatBlock', false, 'h2');
      else if (name === 'bold') ed.execCommand('Bold');
      else if (name === 'italic') ed.execCommand('Italic');
      else if (name === 'strike') ed.execCommand('StrikeThrough');
      else if (name === 'bullet-list') ed.execCommand('InsertUnorderedList');
      else if (name === 'ordered-list') ed.execCommand('InsertOrderedList');
      else if (name === 'task-list') ed.insertContent('<ul><li>☐ 待办事项</li></ul>');
      else if (name === 'quote') ed.execCommand('mceBlockQuote');
      else if (name === 'image') { openMediaPicker('insert'); return true; }
      else if (name === 'table') ed.execCommand('mceInsertTable');
      else if (name === 'link') ed.execCommand('mceLink');
      else if (name === 'codeblock') ed.insertContent('<pre><code>console.log("hello")</code></pre>');
      else if (name === 'hr') ed.execCommand('InsertHorizontalRule');
    } catch (e) { toast('操作失败：' + e.message, 'fail'); }
    setDirty(true);
    return true;
  }
  function advClick(name) {
    if (!state.tinymce || state.mode === 'markdown') {
      var ta = $('#md-input'); var a = ta.selectionStart, b = ta.selectionEnd; var sel = ta.value.slice(a, b) || '内容';
      var wrap = { underline: ['<u>', '</u>'], sup: ['<sup>', '</sup>'], sub: ['<sub>', '</sub>'], math: ['$', '$'] }[name];
      var ins = wrap ? wrap[0] + sel + wrap[1] : name === 'task' ? '- [ ] ' + sel : name === 'details' ? '<details><summary>展开</summary>\n\n' + sel + '\n\n</details>' : name === 'footnote' ? sel + '[^1]' : sel;
      ta.setRangeText(ins, a, b, 'end'); renderMdPreview(); setDirty(true); return;
    }
    var ed = state.tinymce;
    try {
      if (name === 'align-left') ed.execCommand('JustifyLeft');
      else if (name === 'align-center') ed.execCommand('JustifyCenter');
      else if (name === 'align-right') ed.execCommand('JustifyRight');
      else if (name === 'underline') ed.execCommand('Underline');
      else if (name === 'sup') ed.execCommand('superscript');
      else if (name === 'sub') ed.execCommand('subscript');
      else if (name === 'task') ed.insertContent('<ul><li>☐ 待办事项</li></ul>');
      else if (name === 'details') ed.insertContent('<details><summary>展开</summary><p>内容</p></details>');
      else if (name === 'footnote') ed.insertContent('<sup>[1]</sup>');
      else if (name === 'math') ed.insertContent('<span class="math">E = mc²</span>');
    } catch (e) { toast('操作失败：' + e.message, 'fail'); }
    setDirty(true);
  }
  function applyBlockType(value) {
    if (state.mode === 'markdown' || !state.tinymce) {
      mdBlockAction(value);
      closeFormatSheet();
      toast('块类型已应用');
      return;
    }
    var ed = state.tinymce;
    try { if (state.richSel) ed.selection.moveToBookmark(state.richSel); } catch (e) {}
    ed.focus();
    var htmlSel = ed.selection.getContent({ format: 'html' }) || '<p>新段落</p>';
    if (value === 'quote') { ed.execCommand('FormatBlock', false, 'blockquote'); }
    else if (value === 'code') { ed.execCommand('FormatBlock', false, 'pre'); }
    else if (value === 'callout-info' || value === 'callout-warn') { ed.insertContent('<div class="callout ' + (value === 'callout-info' ? 'info' : 'warn') + '">' + htmlSel + '</div>'); }
    else if (value === 'subtitle') { ed.insertContent('<p class="subtitle">' + htmlSel + '</p>'); }
    else if (String(value).indexOf('custom:') === 0) { ed.insertContent('<div class="' + String(value).slice(7) + '">' + htmlSel + '</div>'); }
    else { ed.execCommand('FormatBlock', false, value); }
    setDirty(true); toast('块类型已应用');
  }
  function addBlockType() {
    openInputDialog('新建块类型', '显示名称', '我的样式', '例如：提示卡片').then(function (name) {
      if (!name) return null;
      return openInputDialog('新建块类型', 'CSS 类名（字母/数字/连字符）', 'custom-' + Date.now().toString(36).slice(-4), 'custom-card').then(function (cls) {
        if (!cls) return;
        cls = cls.replace(/[^a-zA-Z0-9_-]/g, '-');
        if (!cls) { toast('CSS 类名不合法', 'fail'); return; }
        var types = []; try { types = JSON.parse(localStorage.getItem('studio_block_types') || '[]'); } catch (e) {}
        types.push({ name: name, cls: cls });
        safeStore('studio_block_types', JSON.stringify(types));
        var opt = document.createElement('option'); opt.value = 'custom:' + cls; opt.textContent = name;
        $('#fmt-block').appendChild(opt); $('#fmt-block').value = opt.value;
        toast('已添加块类型，应用后用 CSS 类 ' + cls + ' 美化');
      });
    });
  }
  function insertCodeBlock() {
    var lang = $('#fmt-code-lang').value || 'text';
    if (state.mode === 'markdown' || !state.tinymce) { insertMarkdownAtCursor('\n```' + lang + '\n\n```\n'); }
    else { state.tinymce.insertContent('<pre class="language-' + lang + '"><code>// ' + lang + ' code</code></pre><p><br></p>'); setDirty(true); }
    closeFormatSheet();
  }
  function openFormatSheet() {
    if (!state.current) return;
    state.formatSheetLastFocus = document.activeElement;
    mdRememberSelection(); rememberRichSelection();
    var fm = state.current.fm || {};
    var types = []; try { types = JSON.parse(localStorage.getItem('studio_block_types') || '[]'); } catch (e) {}
    $$('#fmt-block option[data-custom]').forEach(function (o) { o.remove(); });
    types.forEach(function (t) { var o = document.createElement('option'); o.value = 'custom:' + t.cls; o.textContent = t.name; o.setAttribute('data-custom', '1'); $('#fmt-block').appendChild(o); });
    $('#fmt-code-theme').value = fm.code_theme || 'dark';
    $('#fmt-code-wrap').value = fm.code_wrap === 'wrap' ? 'wrap' : 'nowrap';
    $('#fmt-color').value = fm.text_color || (document.documentElement.getAttribute('data-theme') === 'light' ? '#20252b' : '#e7edf4');
    $('#fmt-bg').value = '#ffee00';
    $('#sheet-layer').hidden = false;
    document.body.style.overflow = 'hidden';
    setTimeout(function () {
      var sheet = $('#sheet-format'); if (!sheet) return;
      try { sheet.focus({ preventScroll: true }); } catch (e) {}
    }, 20);
  }
  function closeFormatSheet() {
    var layer = $('#sheet-layer'); if (!layer || layer.hidden) return;
    layer.hidden = true;
    document.body.style.overflow = '';
    var back = state.formatSheetLastFocus; state.formatSheetLastFocus = null;
    if (back && back.focus && document.contains(back)) { try { back.focus({ preventScroll: true }); } catch (e) {} }
  }
  function applyTextStyle(kind, value) {
    if (state.mode === 'markdown' || !state.tinymce) {
      var ta = $('#md-input'); var a = ta.selectionStart, b = ta.selectionEnd;
      if (a === b) { toast('先选中文字', 'fail'); return; }
      var sel = ta.value.slice(a, b);
      var style = kind === 'color' ? 'color:' + value : kind === 'bg' ? 'background-color:' + value : 'font-size:' + value + 'px';
      ta.setRangeText('<span style="' + style + '">' + sel + '</span>', a, b, 'end');
      renderMdPreview(); setDirty(true); return;
    }
    var ed = state.tinymce;
    ed.focus();
    if (ed.selection.isCollapsed()) { toast('先选中文字，再点颜色/高亮/字号', 'fail'); return; }
    try {
      if (kind === 'color') ed.formatter.apply('forecolor', { value: value });
      else if (kind === 'bg') ed.formatter.apply('hilitecolor', { value: value });
      else if (kind === 'size') ed.formatter.apply('fontsize', { value: value + 'px' });
      setDirty(true);
    } catch (e) { toast('设置失败：' + e.message, 'fail'); }
  }
  function insertMarkdownAtCursor(text) {
    if (state.mode === 'markdown' || !state.tinymce) {
      var r = mdRange(); if (!r) return;
      var start = r.start, end = r.end;
      mdReplaceRange(start, end, text, start + text.length, start + text.length);
      return;
    }
    restoreRichSelection();
    state.tinymce.insertContent(text);
    setDirty(true);
  }
  function insertImageUrl(url, name) {
    if (state.mode === 'markdown' || !state.tinymce) { insertMarkdownAtCursor('![' + (name || '图片') + '](' + url + ')'); return; }
    insertRichImage(url, name || '图片', name || '图片');
  }
  function insertRichMedia(url, kind, name) {
    var label = kind === 'audio' ? '音频' : '视频';
    if (state.mode === 'markdown' || !state.tinymce) {
      insertMarkdownAtCursor('<figure class="tm-ed-media" data-kind="' + kind + '"><' + kind + ' src="' + esc(url) + '" controls></' + kind + '><figcaption>' + esc(name || label) + '</figcaption></figure>');
      return;
    }
    restoreRichSelection();
    ensureBlockInsertionPoint();
    var tag = kind === 'audio' ? 'audio' : 'video';
    var html = '<figure class="tm-ed-media" data-kind="' + kind + '" data-autoplay="0" data-loop="0" data-speed="1" data-volume="1"><' + tag + ' src="' + esc(url) + '" controls preload="metadata"></' + tag + '><figcaption>' + esc(name || label) + '</figcaption></figure><p><br></p>';
    state.tinymce.insertContent(html);
    setDirty(true);
    var figs = state.tinymce.dom.select('figure.tm-ed-media');
    var fig = figs[figs.length - 1];
    setTimeout(function () { if (fig) openMediaPanel(fig); }, 60);
  }
  function openMediaPanel(fig) {
    if (!fig) return;
    state.activeMedia = fig;
    var media = fig.querySelector('video,audio'); if (!media) return;
    var kind = fig.getAttribute('data-kind') || media.tagName.toLowerCase();
    var html = '<div class="field-row"><label>类型</label><span class="hint">' + (kind === 'audio' ? '音频' : '视频') + '</span></div>' +
      '<div class="field-row"><label>默认速度</label><select id="media-speed"><option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1" selected>1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="2">2×</option></select></div>' +
      '<div class="field-row"><label>音量</label><input type="range" id="media-volume" min="0" max="100" value="100"></div>' +
      '<div class="field-row"><label>自动播放</label><input type="checkbox" id="media-autoplay"></div>' +
      '<div class="field-row"><label>循环</label><input type="checkbox" id="media-loop"></div>' +
      '<p class="hint">发布页会保留原生播放/拖动进度/音量/全屏控件；自动播放受浏览器静音策略限制，默认静音。</p>' +
      '<div class="panel-actions"><button class="btn primary" id="media-done" type="button">完成</button></div>';
    openEdSheet('媒体设置', html);
    var speed = fig.getAttribute('data-speed') || '1'; $('#media-speed').value = speed;
    $('#media-volume').value = Math.round(Number(fig.getAttribute('data-volume') || '1') * 100);
    $('#media-autoplay').checked = fig.getAttribute('data-autoplay') === '1';
    $('#media-loop').checked = fig.getAttribute('data-loop') === '1';
    function apply() {
      var sp = Number($('#media-speed').value) || 1, vol = Number($('#media-volume').value) / 100;
      fig.setAttribute('data-speed', sp); fig.setAttribute('data-volume', vol);
      fig.setAttribute('data-autoplay', $('#media-autoplay').checked ? '1' : '0');
      fig.setAttribute('data-loop', $('#media-loop').checked ? '1' : '0');
      try { media.playbackRate = sp; media.volume = vol; media.loop = $('#media-loop').checked; media.muted = false; } catch (e) {}
      setDirty(true);
    }
    ['media-speed','media-volume','media-autoplay','media-loop'].forEach(function (id) { var el = $('#' + id); if (el) el.addEventListener('input', apply); if (el) el.addEventListener('change', apply); });
    $('#media-done').addEventListener('click', function () { apply(); closeEdSheet(); });
  }
  function insertFileLink(url, name) {
    if (state.mode === 'markdown' || !state.tinymce) { insertMarkdownAtCursor('[' + (name || '附件') + '](' + url + ')'); return; }
    restoreRichSelection();
    state.tinymce.insertContent('<a href="' + esc(url) + '">' + esc(name || '附件') + '</a>');
    setDirty(true); updateWordCount(); scheduleOutline();
  }
  async function fetchMediaObjects() {
    var res = await fetch(noCacheUrl(MEDIA + '/list?limit=1000'), { headers: mediaAuthHeaders(), cache: 'no-store' });
    if (!res.ok) throw new Error('读取媒体库失败');
    var data = await res.json();
    return data.objects || [];
  }
  function applyPickedImage(url, name) {
    if (state.mediaPickerMode === 'cover') $('#meta-image').value = url;
    else if (state.mediaPickerMode === 'replace' && state.replaceImg) state.replaceImg.setAttribute('src', url);
    else insertImageUrl(url, name || '图片');
    setDirty(true);
    $('#dlg-media-picker').close();
    toast('图片已应用');
  }
  async function openMediaPicker(mode, mediaKind) {
    if (mode !== 'cover') { mdRememberSelection(); rememberRichSelection(); }
    state.mediaPickerMode = mode || 'insert';
    state.mediaPickerKind = mediaKind || (mode === 'cover' || mode === 'replace' ? 'image' : 'image');
    var kind = state.mediaPickerKind;
    var labels = { image: '图片', video: '视频', audio: '音频' };
    $('#media-picker-title').textContent = mode === 'cover' ? '选择封面图' : mode === 'replace' ? '替换图片' : '选择' + labels[kind];
    $('#media-picker-hint').textContent = mode === 'cover' ? '点击图片设为封面' : mode === 'replace' ? '点击图片替换当前图片' : '点击' + labels[kind] + '插入到光标位置';
    $('#btn-picker-upload').style.display = '';
    $('#btn-picker-camera').style.display = kind === 'image' ? '' : 'none';
    $('#file-picker-upload').setAttribute('accept', kind === 'image' ? 'image/*' : kind + '/*');
    $('#media-picker-grid').innerHTML = '<div class="hint">加载中…</div>';
    $('#dlg-media-picker').showModal();
    try {
      var objs = await fetchMediaObjects();
      var re = kind === 'image' ? /\.(png|jpe?g|gif|webp|avif|svg)(\?|$)/i : kind === 'video' ? /\.(mp4|webm|mov|mkv)(\?|$)/i : /\.(mp3|wav|ogg|flac|m4a|aac)(\?|$)/i;
      objs = objs.filter(function (o) { return re.test(o.key || ''); });
      $('#media-picker-grid').innerHTML = objs.length ? objs.map(function (o) {
        var name = (o.key || '').split('/').pop();
        var preview = kind === 'image' ? '<img src="' + esc(o.url) + '" loading="lazy" alt="">' : kind === 'video' ? '<video src="' + esc(o.url) + '" muted preload="metadata"></video>' : '<div class="res-icon" style="font-size:34px;text-align:center;padding:24px 0">♪</div>';
        return '<div class="media-card pick" data-url="' + esc(o.url) + '" data-name="' + esc(name) + '">' + preview + '<div class="media-name">' + esc(name) + '</div></div>';
      }).join('') : '<div class="hint">媒体库没有' + labels[kind] + '</div>';
    } catch (e) { $('#media-picker-grid').innerHTML = '<div class="hint">' + esc(e.message) + '</div>'; }
  }
  function pickMediaCard(card) {
    var url = card.getAttribute('data-url'), name = card.getAttribute('data-name');
    var kind = state.mediaPickerKind || 'image';
    if (state.mediaPickerMode === 'cover') { $('#meta-image').value = url; setDirty(true); }
    else if (state.mediaPickerMode === 'replace' && state.replaceImg) { state.replaceImg.setAttribute('src', url); setDirty(true); }
    else if (kind === 'video' || kind === 'audio') { insertRichMedia(url, kind, name); }
    else if (/\.(png|jpe?g|gif|webp|avif|svg)(\?|$)/i.test(url)) { insertImageUrl(url, name); }
    else { insertFileLink(url, name); }
    $('#dlg-media-picker').close();
  }
  function parseTableData(text) {
    var raw = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (!raw.trim()) return [];
    var firstLine = raw.split('\n')[0] || '';
    var delim = firstLine.indexOf('\t') >= 0 ? '\t' : ',';
    var rows = [], row = [], cur = '', quoted = false;
    for (var i = 0; i < raw.length; i++) {
      var ch = raw[i];
      if (quoted) {
        if (ch === '"' && raw[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"' && cur === '') quoted = true;
      else if (ch === delim) { row.push(cur.trim()); cur = ''; }
      else if (ch === '\n') {
        row.push(cur.trim()); cur = '';
        if (row.some(function (c) { return c !== ''; })) rows.push(row);
        row = [];
      } else cur += ch;
    }
    row.push(cur.trim());
    if (row.some(function (c) { return c !== ''; })) rows.push(row);
    return rows;
  }
  function insertTable(rows, cols, header, matrix) {
    var data = Array.isArray(matrix) && matrix.length ? matrix : null;
    if (data) {
      var maxLen = 0; data.forEach(function (r) { if (r.length > maxLen) maxLen = r.length; });
      data = data.map(function (r) { return r.concat(Array.from({ length: maxLen - r.length }, function () { return ''; })); });
      rows = data.length; cols = maxLen;
    }
    if (!rows || !cols) { toast('表格至少需要 1 行 1 列', 'fail'); return; }
    var headerRow = data ? (header ? data[0] : null) : null;
    var bodyRows = data ? (header ? data.slice(1) : data) : null;
    if (state.mode === 'markdown' || !state.tinymce) {
      if (data) {
        var head = headerRow || Array.from({ length: cols }, function (_, i) { return '列 ' + (i + 1); });
        var mdTable = '<table><thead><tr>' + head.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>';
        (bodyRows || []).forEach(function (r) { mdTable += '<tr>' + r.map(function (c) { return '<td>' + (esc(c) || '<br>').replace(/\n/g, '<br>') + '</td>'; }).join('') + '</tr>'; });
        mdTable += '</tbody></table>';
        insertMarkdownAtCursor('\n\n<div class="tm-data-table" data-tm="datatable">' + mdTable + '</div>\n\n');
      } else {
        var lines = [];
        lines.push('| ' + Array.from({ length: cols }, function (_, i) { return '列 ' + (i + 1); }).join(' | ') + ' |');
        lines.push('| ' + Array.from({ length: cols }, function () { return '---'; }).join(' | ') + ' |');
        for (var r = 1; r < rows; r++) lines.push('| ' + Array.from({ length: cols }, function () { return ' '; }).join(' | ') + ' |');
        insertMarkdownAtCursor('\n' + lines.join('\n') + '\n');
      }
      return;
    }
    var h = '';
    if (data) {
      var headCells = (headerRow || Array.from({ length: cols }, function (_, i) { return '列 ' + (i + 1); })).map(function (c) { return '<th>' + (esc(c) || '<br>').replace(/\n/g, '<br>') + '</th>'; }).join('');
      h = '<div class="tm-data-table" data-tm="datatable"><table><thead><tr>' + headCells + '</tr></thead><tbody>';
      (bodyRows || []).forEach(function (row) {
        h += '<tr>' + row.map(function (c) { return '<td>' + (esc(c) || '<br>').replace(/\n/g, '<br>') + '</td>'; }).join('') + '</tr>';
      });
      h += '</tbody></table></div><p><br></p>';
    } else {
      h = '<table><thead><tr>' + Array.from({ length: cols }, function (_, i) { return '<th>列 ' + (i + 1) + '</th>'; }).join('') + '</tr></thead><tbody>';
      for (var i = 1; i < rows; i++) h += '<tr>' + Array.from({ length: cols }, function () { return '<td><br></td>'; }).join('') + '</tr>';
      h += '</tbody></table><p><br></p>';
    }
    restoreRichSelection();
    ensureBlockInsertionPoint();
    state.tinymce.insertContent(h);
    setDirty(true);
  }
  function applyCodeSettings(key, value) {
    if (!state.current) return;
    var fm = state.current.fm || {};
    fm[key] = value || undefined;
    state.current.fm = fm;
    applyTypo(fm);
    setDirty(true);
    toast('代码样式已应用，保存后同步到文章');
  }
  function renderDatalists() {
    var cats = Object.create(null), tags = Object.create(null);
    state.docs.forEach(function (d) {
      (d.categories || []).forEach(function (c) { cats[c] = 1; });
      (d.tags || []).forEach(function (t) { tags[t] = 1; });
    });
    $('#cat-list').innerHTML = Object.keys(cats).map(function (c) { return '<option value="' + esc(c) + '">'; }).join('');
    $('#tag-list').innerHTML = Object.keys(tags).map(function (t) { return '<option value="' + esc(t) + '">'; }).join('');
  }

  async function duplicateDoc() {
    if (!state.current) return;
    if (state.saving) { toast('正在保存，请稍候再创建副本', 'fail'); return; }
    var doc = state.current;
    if (doc.fmError) { toast('文档 front matter 解析失败，已阻止创建副本以避免丢失原元数据，请先修复 YAML 格式', 'fail'); return; }
    var base = doc.path.split('/').pop().replace(/\.md$/, '') + '-copy.md';
    var dir = (doc.draft ? '_drafts/' : ('_posts/' + (doc.folder === 'root' ? '' : doc.folder + '/')));
    var target = dir + base;
    var n = 1;
    while (state.docs.some(function (d) { return d.path === target; })) { target = dir + base.replace(/\.md$/, '-' + (++n) + '.md'); }
    try {
      state.saving = true;
      var md = serializeEditor();
      var fm = collectFm();
      fm.title = (fm.title || doc.title) + '（副本）';
      var res = await putFile(target, stringifyDoc(fm, md), null, 'studio: 创建副本《' + fm.title + '》');
      toast('副本已创建');
      await loadAll();
      var copyDoc = state.docs.filter(function (d) { return d.path === target; })[0];
      if (!copyDoc) {
        // 并发 loadAll 时可能尚未包含新文件，直接读取目标文件后补入，确保副本能立即打开。
        var ff = await getFile(target);
        copyDoc = docFromFile(target, ff.text, ff.sha || res.content.sha);
        state.docs.push(copyDoc);
      }
      await openDoc(target);
      renderSidebar(); renderList();
    } catch (e) { toast('创建副本失败：' + e.message, 'fail'); }
    finally { state.saving = false; }
  }

  function folderSlug(name) {
    return String(name || '').trim().split('/').map(function (p) {
      return p.trim().replace(/\s+/g, '-').replace(/[^\w\u4e00-\u9fa5-]/g, '').replace(/^-+|-+$/g, '');
    }).filter(Boolean).join('/');
  }
  function openFolderDialog(mode) {
    state.folderMode = mode || 'article';
    var dlg = $('#dlg-folder');
    $('#folder-dialog-title').textContent = state.folderMode === 'resource' ? '新建资源目录' : '新建文章目录';
    var opts = ['<option value="">（顶级目录）</option>'];
    if (state.folderMode === 'resource') {
      libraryFolders().forEach(function (f) { if (f !== '未分类') opts.push('<option value="' + esc(f) + '">' + esc(f) + '</option>'); });
    } else {
      state.folders.forEach(function (f) { if (f.id !== 'root') opts.push('<option value="' + esc(f.id) + '">' + esc(f.name) + ' (' + esc(f.id) + ')</option>'); });
    }
    $('#folder-parent').innerHTML = opts.join('');
    $('#folder-name').value = '';
    $('#folder-hint').textContent = (state.folderMode === 'article' && state.selected.size) ? '当前选中的 ' + state.selected.size + ' 篇文章会在创建后移动到新目录。' : '支持多级：在名称里用 / 分隔；也可先选上级目录。';
    dlg.showModal();
    setTimeout(function () { $('#folder-name').focus(); }, 60);
  }
  async function createFolderFromDialog() {
    var raw = $('#folder-name').value.trim();
    var parent = $('#folder-parent').value || '';
    if (!raw) { toast('请填写目录名称', 'fail'); return; }
    var rel = folderSlug(raw);
    if (!rel) { toast('目录名只能包含文字、字母、数字、-、_', 'fail'); return; }
    var path = parent ? parent + '/' + rel : rel;
    if (state.folderMode === 'resource') {
      var arr = []; try { arr = JSON.parse(localStorage.getItem('studio_library_folders') || '[]'); } catch (e) {}
      if (arr.indexOf(path) < 0) arr.push(path);
      safeStore('studio_library_folders', JSON.stringify(arr));
      state.libraryFolder = path;
      $('#dlg-folder').close();
      setView('media');
      renderMedia();
      toast('资源目录已创建：' + path);
      return;
    }
    if (state.folders.some(function (f) { return f.id === path; })) { toast('目录已存在', 'fail'); return; }
    var name = raw.split('/').filter(Boolean).pop() || rel;
    var selected = Array.from(state.selected || []);
    try {
      var f = await getFile('_data/studio.json');
      var data = jsyaml.load(f.text) || {};
      data.folders = data.folders || [];
      data.folders.push({ id: path, name: name });
      await putFile('_data/studio.json', JSON.stringify(data, null, 2) + '\n', f.sha, 'studio: 新建目录 ' + name);
      state.folders.push({ id: path, name: name });
      state.folder = path;
      state.view = 'all';
      state.selecting = false;
      state.tag = '';
      $('#dlg-folder').close();
      closeSidebar();
      if (selected.length) {
        var movedOk = await moveDocs(selected, path);
        if (movedOk) toast('目录已创建并打开：' + name);
      } else {
        renderSidebar(); renderList();
        toast('目录已创建并打开：' + name);
      }
    } catch (e) { toast('创建目录失败：' + e.message, 'fail'); }
  }
  function rerenderScope(scope) {
    if (scope === 'doc') { renderList(); var db = $('#doc-list'); if (db) db.scrollTop = 0; }
    else if (scope === 'media') { renderMedia(); var mb = $('#doc-list'); if (mb) mb.scrollTop = 0; }
    else if (scope === 'hist') aiHistRefresh();
    else if (scope === 'trash') renderAITrashPage();
  }
  function pagerBoxFrom(el) { return el.closest ? el.closest('[data-pager-scope]') : null; }
  function handleDataUiClick(e) {
    var t = e.target, el;
    if ((el = t.closest('[data-hist-search]'))) { resetPage('hist'); aiHistRefresh(); return true; }
    if ((el = t.closest('[data-hist-toggle-filter]'))) {
      var f = state.aiHistory; f.filterOpen = !f.filterOpen;
      var adv = $('#hist-filter-advanced'); if (adv) adv.hidden = !f.filterOpen;
      var btn = $('[data-hist-toggle-filter]'); if (btn) btn.textContent = f.filterOpen ? '收起筛选' : '展开更多';
      return true;
    }
    if ((el = t.closest('[data-sort-key]'))) { sortToggle(el.getAttribute('data-sort-scope'), el.getAttribute('data-sort-key'), el.getAttribute('data-sort-dir')); return true; }
    if ((el = t.closest('[data-sort-clear]'))) {
      var sc = el.getAttribute('data-sort-scope'), key = el.getAttribute('data-sort-clear');
      var specs = sortSpecs(sc).filter(function (x) { return x.key !== key; });
      if (!specs.length) specs = [{ key: sc === 'media' ? 'uploaded' : sc === 'hist' ? 'updatedAt' : 'date', dir: 'desc' }];
      state.sorts[sc] = specs; resetPage(sc); rerenderScope(sc); return true;
    }
    if ((el = t.closest('[data-sort-reset]'))) { var s2 = el.getAttribute('data-sort-reset'); state.sorts[s2] = [{ key: s2 === 'media' ? 'uploaded' : s2 === 'hist' ? 'updatedAt' : 'date', dir: 'desc' }]; resetPage(s2); rerenderScope(s2); return true; }
    if ((el = t.closest('[data-view-mode]'))) { setViewMode(el.getAttribute('data-view-scope'), el.getAttribute('data-view-mode')); return true; }
    if ((el = t.closest('[data-pager-action]'))) {
      var box = pagerBoxFrom(el); if (!box) return false;
      var scope = box.getAttribute('data-pager-scope'), pages = Math.max(1, Number(box.getAttribute('data-pager-pages')) || 1), cur = pagerState(scope).page, target = cur;
      var act = el.getAttribute('data-pager-action');
      if (act === 'first') target = 1; else if (act === 'prev') target = cur - 1; else if (act === 'next') target = cur + 1; else if (act === 'last') target = pages;
      setPage(scope, Math.max(1, Math.min(pages, target))); return true;
    }
    if ((el = t.closest('[data-pager-scroll]'))) { var pb = pagerBoxFrom(el); if (pb) pagerScroll(pb.getAttribute('data-pager-scope'), el.getAttribute('data-pager-scroll')); return true; }
    if ((el = t.closest('[data-page-custom-ok]'))) { var cscope = el.getAttribute('data-page-custom-ok'); var input = document.querySelector('[data-page-custom="' + cscope + '"]'); setPageSize(cscope, input ? Number(input.value) : 10); return true; }
    if ((el = t.closest('[data-page-size-default]'))) { /* reserved */ return true; }
    return false;
  }
  function handleDataUiChange(e) {
    var t = e.target, el;
    if (t.matches && t.matches('[data-page-size]')) {
      var scope = t.getAttribute('data-page-size'), v = t.value;
      var wrap = t.closest('.pager-size-wrap');
      if (v === 'custom') {
        var inp = wrap && wrap.querySelector('[data-page-custom="' + scope + '"]'), ok = wrap && wrap.querySelector('[data-page-custom-ok="' + scope + '"]');
        if (inp) { inp.hidden = false; inp.value = String(pagerState(scope).size); inp.focus(); }
        if (ok) ok.hidden = false;
        return true;
      }
      setPageSize(scope, Number(v)); return true;
    }
    return false;
  }
  function handleDataUiKey(e) {
    if (e.key !== 'Enter') return false;
    var t = e.target;
    if (t.matches && t.matches('[data-pager-jump]')) {
      var box = t.closest('[data-pager-scope]'); if (!box) return false;
      var scope = box.getAttribute('data-pager-scope'), pages = Math.max(1, Number(box.getAttribute('data-pager-pages')) || 1);
      setPage(scope, Math.max(1, Math.min(pages, Number(t.value) || 1))); return true;
    }
    if (t.matches && t.matches('[data-page-custom]')) {
      setPageSize(t.getAttribute('data-page-custom'), Number(t.value) || 10); return true;
    }
    if (t.id && (t.id === 'hist-quick' || t.id.indexOf('hist-') === 0)) { resetPage('hist'); aiHistRefresh(); return true; }
    return false;
  }
  function onPageClick(e) {
    var h;
    if (handleDataUiClick(e)) { e.preventDefault(); return; }
    var mpc = e.target.closest('[data-ai-model-popover]');
    if (mpc) {
      var wrap = mpc.closest('.ai-model-picker-wrap'); var panel = wrap && wrap.querySelector('[data-ai-model-panel]');
      if (panel) { var opening = panel.hidden; closeChatModelPickers(); panel.hidden = !opening; mpc.setAttribute('aria-expanded', opening ? 'true' : 'false'); if (opening) { positionChatModelPopover(mpc, panel); var q = panel.querySelector('[data-ai-model-search]'); if (q) { q.value = ''; $$('.ai-model-pick', panel).forEach(function (b) { b.style.display = ''; }); q.focus(); } } }
      return;
    }
    var mpp = e.target.closest('[data-ai-model-pick]');
    if (mpp) { selectChatModel(mpp.getAttribute('data-ai-model-pick')); return; }
    if (!e.target.closest('.ai-model-picker-wrap')) closeChatModelPickers();
    if (e.target.closest('[data-refresh-now]') || e.target.closest('[data-tt-refresh-now]')) { refreshNow(false); return; }
    if (e.target.closest('[data-tt-add]')) { var ti = $('#tt-new'); var tv = Number(ti && ti.value); if (!(tv >= 1 && tv <= 86400)) { toast('周期需在 1–86400 秒之间', 'fail'); return; } if ((state.refresh.intervals || []).indexOf(tv) < 0) state.refresh.intervals.push(tv); state.refresh.intervals.sort(function (a, b) { return a - b; }); refreshSaveConfig(); refreshSchedule(); renderTimeTasksPage(); toast('已添加周期'); return; }
    if ((h = e.target.closest('[data-tt-remove]'))) { var rv = Number(h.getAttribute('data-tt-remove')); if ((state.refresh.intervals || []).length <= 1) { toast('至少保留一个周期', 'fail'); return; } state.refresh.intervals = state.refresh.intervals.filter(function (x) { return Number(x) !== rv; }); if (Number(state.refresh.defaultSec) === rv) state.refresh.defaultSec = state.refresh.intervals[0]; refreshSaveConfig(); refreshSchedule(); renderTimeTasksPage(); return; }
    if (e.target.closest('[data-tt-page-save]')) { var pi = $('#tt-page-custom'); var pv = Number(pi && pi.value); if (!(pv >= 1 && pv <= 500)) { toast('每页条数需在 1–500 之间', 'fail'); return; } state.pageDefault = pv; try { safeStore('studio_page_size_default', String(pv)); } catch (err) {} Object.keys(state.paging).forEach(function (k) { state.paging[k].size = pv; state.paging[k].page = 1; }); renderTimeTasksPage(); toast('默认每页条数已保存'); return; }
    if (e.target.closest('[data-private-new]')) {
      var pn = ($('#private-new-name') || {}).value || '', pd = ($('#private-new-desc') || {}).value || '';
      if (!/^[A-Za-z0-9._-]{1,90}$/.test(pn.trim())) { toast('仓库名只能包含字母、数字、点、横线和下划线', 'fail'); return; }
      e.target.disabled = true;
      aiFetch('/private/repos', { method: 'POST', body: JSON.stringify({ name: pn.trim(), description: pd.trim() }) }).then(function (r) { return r.json(); }).then(function (d) { if (!d.ok) throw new Error(d.error || '创建失败'); state.aiSync.repos = d.repos; return chatLoadBackupConfig().then(function () { renderAIConfigPage(); toast('私有仓库已创建'); }); }).catch(function (err) { toast('创建失败：' + err.message, 'fail'); e.target.disabled = false; });
      return;
    }
    if (e.target.closest('[data-private-sync-now]')) { e.target.disabled = true; chatBackupNow(true).then(function (ok) { toast(ok ? '已同步到私有仓库' : '同步失败，检查私有仓库配置', ok ? 'ok' : 'fail'); e.target.disabled = false; renderAIConfigPage(); }); return; }
    if ((h = e.target.closest('[data-private-sync]'))) { e.target.disabled = true; var rn = h.getAttribute('data-private-sync'); chatBackupTo(rn).then(function (ok) { toast(ok ? '已同步到 ' + rn : '同步失败', ok ? 'ok' : 'fail'); e.target.disabled = false; renderAIConfigPage(); }); return; }
    if (e.target.closest('[data-private-refresh]')) {
      var rb = e.target.closest('[data-private-refresh]'); rb.disabled = true;
      chatLoadBackupConfig().then(function () {
        if (state.view === 'ai-config') renderAIConfigPage();
        if (state.aiSync.loadError) toast('私有仓库列表加载失败：' + state.aiSync.loadError, 'fail');
        else toast('私有仓库列表已刷新');
      });
      return;
    }
    if ((h = e.target.closest('[data-private-primary]'))) {
      var prn = h.getAttribute('data-private-primary'); h.disabled = true;
      aiFetch('/private/repos/' + encodeURIComponent(prn), { method: 'PATCH', body: JSON.stringify({ primary: true }) })
        .then(function (r) { return r.json(); })
        .then(function (d) { if (!d.ok) throw new Error(d.error || '设置失败'); state.aiSync.repos = d.repos; var p = d.repos.find(function (x) { return x.primary; }); state.aiSync.backupRepo = p ? p.name : ''; state.aiSync.backupEnabled = !!p; renderAIConfigPage(); toast('已设为默认存储'); })
        .catch(function (err) { h.disabled = false; toast('设置失败：' + err.message, 'fail'); });
      return;
    }
    if ((h = e.target.closest('[data-private-remove]'))) {
      var rmn = h.getAttribute('data-private-remove');
      confirmAction('移除私有仓库', '从 Studio 配置中移除「' + rmn + '」？GitHub 仓库本身不会删除，但你将不再自动同步到该仓库。').then(function (ok) {
        if (!ok) return;
        h.disabled = true;
        aiFetch('/private/repos/' + encodeURIComponent(rmn), { method: 'DELETE' }).then(function (r) { return r.json(); }).then(function (d) { if (!d.ok) throw new Error(d.error || '移除失败'); state.aiSync.repos = d.repos; return chatLoadBackupConfig().then(function () { renderAIConfigPage(); toast('已移除'); }); }).catch(function (err) { h.disabled = false; toast('移除失败：' + err.message, 'fail'); });
      });
      return;
    }
    if ((h = e.target.closest('[data-private-restore]'))) {
      var rrn = h.getAttribute('data-private-restore');
      confirmAction('从私有仓库恢复', '将用「' + rrn + '」中保存的聊天数据覆盖当前本机会话（建议先同步或导出当前状态，避免丢失未备份的聊天）。确定继续？').then(function (ok) {
        if (!ok) return;
        h.disabled = true;
        aiFetch('/private/repos/' + encodeURIComponent(rrn) + '/data')
          .then(function (r) { return r.json(); })
          .then(function (d) { if (!d.ok) throw new Error(d.error || '读取失败'); var st = d.data && d.data.state; if (!st) throw new Error('仓库里没有聊天数据'); aiHistImportData({ type: 'studio-ai-history', dirs: st.dirs || [], categories: st.categories || [], sessions: st.sessions || [] }); h.disabled = false; if (state.view === 'ai-config') renderAIConfigPage(); toast('已从私有仓库恢复聊天数据'); })
          .catch(function (err) { h.disabled = false; toast('恢复失败：' + (err.message || '未知错误'), 'fail'); });
      });
      return;
    }
    if ((h = e.target.closest('[data-hist-dir]'))) { e.preventDefault(); e.stopPropagation(); state.aiHistory.dirId = h.getAttribute('data-hist-dir') || ''; state.aiHistory.page = 1; renderAIHistoryPage(); return; }
    if ((h = e.target.closest('[data-hist-cat]'))) { e.preventDefault(); e.stopPropagation(); state.aiHistory.categoryId = h.getAttribute('data-hist-cat') || ''; state.aiHistory.page = 1; renderAIHistoryPage(); return; }
    if ((h = e.target.closest('[data-hist-tag]'))) { state.aiHistory.tag = h.getAttribute('data-hist-tag') || ''; state.aiHistory.page = 1; renderAIHistoryPage(); return; }
    if (e.target.closest('[data-hist-continue]') || e.target.closest('[data-hist-open]')) { var hid = (e.target.closest('[data-hist-continue]') || e.target.closest('[data-hist-open]')).getAttribute('data-hist-continue') || (e.target.closest('[data-hist-open]') && e.target.closest('[data-hist-open]').getAttribute('data-hist-open')); if (hid) switchChatSession(hid); return; }
    if ((h = e.target.closest('[data-hist-trash]'))) { var hts = chatLoadStore().sessions.find(function (x) { return x.id === h.getAttribute('data-hist-trash'); }); if (hts) { confirmAction('删除会话', '把「' + hts.title + '」移入回收站？').then(function (ok) { if (!ok) return; chatTrashSession(hts); renderAIHistoryPage(); toast('已移入回收站'); }); } return; }
    if ((h = e.target.closest('[data-hist-side-tab]'))) { state.aiHistory.sideTab = h.getAttribute('data-hist-side-tab'); renderAIHistoryPage(); return; }
    if (e.target.closest('[data-hist-select-all]')) { var arr = aiHistFilteredSessions(); state.aiHistory.selected = Object.create(null); arr.forEach(function (s) { state.aiHistory.selected[s.id] = true; }); renderAIHistoryPage(); return; }
    if (e.target.closest('[data-hist-select-none]')) { state.aiHistory.selected = Object.create(null); renderAIHistoryPage(); return; }
    if (e.target.closest('[data-hist-add-dir]')) { openAIHistCreateDir(); return; }
    if (e.target.closest('[data-hist-rename-dir]')) {
      var st2 = chatLoadStore(), did = state.aiHistory.dirId; if (!did) { toast('先选中一个目录'); return; }
      var d = st2.dirs.find(function (x) { return x.id === did; }); if (!d) return;
      openInputDialog('重命名目录', '目录新名称', d.name, '例如：工作').then(function (nn) {
        if (!nn) return;
        d.name = nn.slice(0, 120); d.updatedAt = Date.now(); chatPersist(); renderAIHistoryPage();
      });
      return;
    }
    if (e.target.closest('[data-hist-del-dir]')) {
      var st3 = chatLoadStore(), dd = state.aiHistory.dirId; if (!dd) { toast('先选中一个目录'); return; }
      var d3 = st3.dirs.find(function (x) { return x.id === dd; }); if (!d3) return;
      confirmAction('删除目录', '删除目录「' + d3.name + '」？其中会话和子目录会移到上一级。').then(function (ok) {
        if (!ok) return; var parent = d3.parentId || '';
        st3.sessions.forEach(function (s) { if (s.dirId === dd) s.dirId = parent; });
        st3.dirs.forEach(function (x) { if (x.parentId === dd) x.parentId = parent; });
        st3.dirs = st3.dirs.filter(function (x) { return x.id !== dd; });
        state.aiHistory.dirId = parent; chatPersist(); renderAIHistoryPage();
      }); return;
    }
    if (e.target.closest('[data-hist-add-cat]')) { openAIHistCreateCategory(); return; }
    if (e.target.closest('[data-hist-rename-cat]')) {
      var s4 = chatLoadStore(), cid = state.aiHistory.categoryId; if (!cid) { toast('先选中一个分类'); return; }
      var c4 = s4.categories.find(function (x) { return x.id === cid; }); if (!c4) return;
      openInputDialog('重命名分类', '分类新名称', c4.name, '例如：灵感').then(function (cnn) {
        if (!cnn) return;
        c4.name = cnn.slice(0, 120); c4.updatedAt = Date.now(); chatPersist(); renderAIHistoryPage();
      });
      return;
    }
    if (e.target.closest('[data-hist-del-cat]')) {
      var s5 = chatLoadStore(), cd = state.aiHistory.categoryId; if (!cd) { toast('先选中一个分类'); return; }
      var c5 = s5.categories.find(function (x) { return x.id === cd; }); if (!c5) return;
      confirmAction('删除分类', '删除分类「' + c5.name + '」？子分类会移到上一级，会话不会删除，分类关联会移到父级分类。').then(function (ok) { if (!ok) return; var cparent = c5.parentId || ''; s5.sessions.forEach(function (s) { if (s.categoryId === cd) s.categoryId = cparent; }); s5.categories.forEach(function (x) { if ((x.parentId || '') === cd) x.parentId = cparent; }); s5.categories = s5.categories.filter(function (x) { return x.id !== cd; }); state.aiHistory.categoryId = cparent; chatPersist(); renderAIHistoryPage(); }); return;
    }
    if (e.target.closest('[data-hist-add-cond]')) { state.aiHistory.conditions.push({ id: 'h' + Date.now().toString(36), field: 'title', op: 'contains', value: '' }); renderAIHistoryPage(); return; }
    if ((h = e.target.closest('[data-hist-del-cond]'))) { state.aiHistory.conditions = state.aiHistory.conditions.filter(function (c) { return c.id !== h.getAttribute('data-hist-del-cond'); }); renderAIHistoryPage(); return; }
    if (e.target.closest('[data-hist-move]')) { openAIHistPick('移动到目录', 'dir'); return; }
    if (e.target.closest('[data-hist-category]')) { openAIHistPick('设置分类', 'category'); return; }
    if (e.target.closest('[data-hist-tags]')) { openAIHistPick('设置标签', 'tags'); return; }
    if (e.target.closest('[data-hist-export]')) { aiHistExport(); return; }
    if (e.target.closest('[data-hist-import]')) { var fi = $('#hist-import-file'); if (fi) fi.click(); return; }
    if (e.target.closest('[data-hist-delete]')) {
      var ids = aiHistSelectedIds(); if (!ids.length) { toast('先勾选会话'); return; }
      confirmAction('批量删除', '把选中的 ' + ids.length + ' 个会话移入回收站？').then(function (ok) { if (!ok) return; var stx = chatLoadStore(); ids.forEach(function (id) { var ss = stx.sessions.find(function (x) { return x.id === id; }); if (ss) chatTrashSession(ss); }); state.aiHistory.selected = Object.create(null); renderAIHistoryPage(); toast('已移入回收站'); });
      return;
    }
    if (e.target.closest('[data-trash-select-all]')) { var tids = (chatLoadStore().trash || []).map(function (x) { return x.id; }); state.aiTrashSelected = Object.create(null); tids.forEach(function (id) { state.aiTrashSelected[id] = true; }); renderAITrashPage(); return; }
    if (e.target.closest('[data-trash-restore]')) { var rids = Object.keys(state.aiTrashSelected || {}).filter(function (k) { return state.aiTrashSelected[k]; }); if (!rids.length) { toast('先勾选'); return; } confirmAction('恢复回收站项', '恢复选中的 ' + rids.length + ' 项？如原会话仍存在或名称被占用，会自动恢复为副本并改名；原目录/分类不存在时会自动重建。').then(function (ok) { if (!ok) return; var stt = chatLoadStore(); var results = []; rids.forEach(function (id) { var it = stt.trash.find(function (x) { return x.id === id; }); if (it) results.push(chatRestoreTrash(it)); }); state.aiTrashSelected = Object.create(null); renderAITrashPage(); var copied = results.filter(function (r) { return r && r.copied; }).length; var created = results.filter(function (r) { return r && r.sessionCreated; }).length; toast('已恢复 ' + results.length + ' 项' + (copied ? '（' + copied + ' 项因冲突存为副本）' : '') + (created ? '（' + created + ' 条消息新建了会话）' : '')); }); return; }
    if (e.target.closest('[data-trash-purge]') || e.target.closest('[data-trash-empty]') || e.target.closest('[data-trash-one-purge]')) {
      var isOne = e.target.closest('[data-trash-one-purge]'); var purgeIds = isOne ? [isOne.getAttribute('data-trash-one-purge')] : (e.target.closest('[data-trash-empty]') ? (chatLoadStore().trash || []).map(function (x) { return x.id; }) : Object.keys(state.aiTrashSelected || {}).filter(function (k) { return state.aiTrashSelected[k]; }));
      if (!purgeIds.length) { toast('先勾选'); return; }
      confirmDangerText('彻底删除', '将永久删除 ' + purgeIds.length + ' 项，无法恢复。', '确认彻底删除').then(function (ok) { if (!ok) return; chatPurgeTrash(purgeIds); state.aiTrashSelected = Object.create(null); renderAITrashPage(); toast('已彻底删除'); }); return;
    }
    if ((h = e.target.closest('[data-trash-one-restore]'))) { var oid = h.getAttribute('data-trash-one-restore'); var oit = chatLoadStore().trash.find(function (x) { return x.id === oid; }); if (oit) { var oinfo = aiTrashPreviewInfo(oit); confirmAction('恢复回收站项', oinfo.join(' ')).then(function (ok) { if (!ok) return; var ores = chatRestoreTrash(oit); if (state.aiTrashSelected) delete state.aiTrashSelected[oid]; renderAITrashPage(); toast(aiRestoreToast(ores), ores && ores.ok ? 'ok' : 'fail'); }); } return; }
    if ((h = e.target.closest('[data-trash-preview]'))) { openTrashPreview(h.getAttribute('data-trash-preview')); return; }
    if (e.target.closest('[data-ai-new]')) { state.aiEditingId = ''; state.aiTestResult = null; state.aiModelProvider = ''; renderAIConfigPage(); return; }
    if (e.target.closest('[data-ai-provider-new]')) { openAIProviderModal(''); return; }
    if (e.target.closest('[data-ai-provider-close]')) { closeAIProviderModal(); return; }
    if (e.target.closest('[data-ai-provider-backdrop]') && e.target.matches && e.target.matches('[data-ai-provider-backdrop]')) { closeAIProviderModal(); return; }
    if (e.target.closest('[data-ai-provider-save]')) { saveAIProviderModal(); return; }
    if (e.target.closest('[data-ai-provider-test-draft]')) { testAIProviderDraft(); return; }
    if (e.target.closest('[data-ai-provider-fetch]')) { fetchAIProviderModels('manual'); return; }
    var pe = e.target.closest('[data-ai-provider-edit]');
    if (pe) { openAIProviderModal(pe.getAttribute('data-ai-provider-edit')); return; }
    var pd = e.target.closest('[data-ai-provider-delete]'); if (pd) { deleteAIProvider(pd.getAttribute('data-ai-provider-delete')); return; }
    var pt = e.target.closest('[data-ai-provider-test]'); if (pt) { testAIProvider(pt.getAttribute('data-ai-provider-test')); return; }
    var psw = e.target.closest('[data-ai-provider-toggle]'); if (psw) { toggleAIProvider(psw.getAttribute('data-ai-provider-toggle')); return; }
    var ppr = e.target.closest('[data-ai-provider-protocol]');
    if (ppr) { var mm = state.aiProviderModal; if (mm) { aiProviderModalFieldsFromDom(); mm.fields.protocol = ppr.getAttribute('data-ai-provider-protocol') || 'chat'; renderAIConfigPage(); } return; }
    if (e.target.closest('[data-ai-provider-key-toggle]')) { var mk = state.aiProviderModal; if (mk) { aiProviderModalFieldsFromDom(); mk.keyVisible = !mk.keyVisible; renderAIConfigPage(); } return; }
    var prm = e.target.closest('[data-ai-provider-remove-model]');
    if (prm) { var mr = state.aiProviderModal; if (mr) { syncAIProviderModalFields(); mr.models = mr.models.filter(function (x) { return x !== prm.getAttribute('data-ai-provider-remove-model'); }); renderAIConfigPage(); } return; }
    var pma = e.target.closest('[data-ai-provider-add-manual]');
    if (pma) { aiProviderAddManualModel(); return; }
    var pal = e.target.closest('[data-ai-picker-all]');
    if (pal) { var ml = state.aiProviderModal; if (ml && ml.picker) { syncAIProviderModalFields(); var rows = aiPickerVisibleRows(ml.picker); rows.forEach(function (r) { if (ml.picker.selected.indexOf(r.model) < 0) ml.picker.selected.push(r.model); }); renderAIConfigPage(); } return; }
    var pno = e.target.closest('[data-ai-picker-none]');
    if (pno) { var mn = state.aiProviderModal; if (mn && mn.picker) { syncAIProviderModalFields(); var visible = aiPickerVisibleRows(mn.picker).map(function (r) { return r.model; }); mn.picker.selected = mn.picker.selected.filter(function (x) { return visible.indexOf(x) < 0; }); renderAIConfigPage(); } return; }
    if (e.target.closest('[data-ai-picker-cancel]')) { var mc = state.aiProviderModal; if (mc) { mc.picker = null; renderAIConfigPage(); } return; }
    if (e.target.closest('[data-ai-picker-apply]')) { aiProviderApplyPicker(); return; }
    if (e.target.closest('[data-ai-save-model]')) { saveAIModel(); return; }
    if (e.target.closest('[data-ai-fetch-models]')) { fetchAIModelList(); return; }
    var fillModel = e.target.closest('[data-ai-model-fill]');
    if (fillModel) { var mn = $('#ai-model-name'); if (mn) { mn.value = fillModel.getAttribute('data-ai-model-fill') || ''; mn.focus(); } toast('已填入模型名'); return; }
    if (e.target.closest('[data-ai-test-current]')) {
      if (!state.aiEditingId) { saveAIModel().then(function () { if (state.aiEditingId) testAIModel(state.aiEditingId, $('#ai-key') ? $('#ai-key').value : ''); }); }
      else { testAIModel(state.aiEditingId, $('#ai-key') ? $('#ai-key').value : ''); }
      return;
    }
    var useD = e.target.closest('[data-use-detect]');
    if (useD) {
      var r = state.aiTestResult || {}; var d = r.detected || {};
      var vv = $('#ai-vendor'), nn = $('#ai-model-name');
      if (vv && d.vendor) vv.value = d.vendor;
      if (nn && d.model) nn.value = d.model;
      toast('已填充识别的' + (useD.getAttribute('data-use-detect') === 'vendor' ? '厂商' : '模型'));
      return;
    }
    var useM = e.target.closest('[data-ai-use]');
    if (useM) {
      var mid = useM.getAttribute('data-ai-use'); var mm = aiModels().find(function (x) { return x.id === mid; });
      saveAIModels(aiModels().map(aiModelSafeItem), mid).then(function () { fillAIForm(mm || null); renderAIConfigPage(); toast('已切换当前模型'); }).catch(function (err) { toast('切换失败：' + err.message, 'fail'); });
      return;
    }
    var ts = e.target.closest('[data-ai-test-saved]'); if (ts) { testAIModel(ts.getAttribute('data-ai-test-saved')); return; }
    var cp = e.target.closest('[data-ai-copy]'); if (cp) { toast('出于安全考虑，API Key 不再返回浏览器；请在「修改」中填写新值替换', 'fail'); return; }
    var vw = e.target.closest('[data-ai-view]'); if (vw) { toast('出于安全考虑，API Key 不会在浏览器中显示', 'fail'); return; }
    var ed = e.target.closest('[data-ai-edit]');
    if (ed) { var em = aiModels().find(function (x) { return x.id === ed.getAttribute('data-ai-edit'); }); fillAIForm(em || null); renderAIConfigPage(); return; }
    var rp = e.target.closest('[data-ai-replace]');
    if (rp) { var rm = aiModels().find(function (x) { return x.id === rp.getAttribute('data-ai-replace'); }); fillAIForm(rm || null); renderAIConfigPage(); var kk = $('#ai-key'); if (kk) { kk.placeholder = '输入新的 AppKey 替换'; kk.focus(); } return; }
    var dl = e.target.closest('[data-ai-delete]'); if (dl) { deleteAIModel(dl.getAttribute('data-ai-delete')); return; }
    var pv = e.target.closest('[data-page-view]'); if (pv) { setView(pv.getAttribute('data-page-view')); return; }
    var ad = e.target.closest('[data-admin-route]'); if (ad) { openAdminRoute(ad.getAttribute('data-admin-route')); return; }
    var ct = e.target.closest('[data-chart-type]'); if (ct) { state.chartType = ct.getAttribute('data-chart-type'); safeStore('studio_chart_type', state.chartType); renderHome(); return; }
    var ft = e.target.closest('[data-fav-tab]'); if (ft) { state.favTab = ft.getAttribute('data-fav-tab'); renderFavoritesPage(); return; }
    var rf = e.target.closest('[data-res-fav]');
    if (rf) {
      var k = rf.getAttribute('data-res-fav');
      var arr = []; try { arr = JSON.parse(localStorage.getItem('studio_fav_resources') || '[]'); } catch (er) {}
      var ix = arr.indexOf(k); if (ix >= 0) arr.splice(ix, 1); else arr.push(k);
      safeStore('studio_fav_resources', JSON.stringify(arr)); toast(ix >= 0 ? '已取消收藏' : '已收藏资源'); renderMedia(); return;
    }
    var mu = e.target.closest('[data-media-url]'); if (mu) { openExternalUrl(mu.getAttribute('data-media-url')); return; }
    var doc = e.target.closest('[data-path]'); if (doc) { openDoc(doc.getAttribute('data-path')); return; }
    if (e.target.closest('[data-home-new]')) { openNew(); return; }
    if (e.target.closest('[data-home-import]')) { $('#file-import').click(); return; }
    if (e.target.closest('[data-home-media]')) { setView('media'); return; }
    if (e.target.closest('[data-home-ai]')) { setView('ai-chat'); return; }
    if (e.target.closest('[data-new-folder]')) { openFolderDialog('article'); return; }
    var cat = e.target.closest('[data-cat]'); if (cat) { setView('all'); state.folder = cat.getAttribute('data-cat'); renderSidebar(); renderList(); return; }
    var tag = e.target.closest('[data-tag-filter]'); if (tag) { setView('all'); state.tag = tag.getAttribute('data-tag-filter'); renderSidebar(); renderList(); return; }
    var pf = e.target.closest('[data-project-fav]'); if (pf) {
      var name = pf.getAttribute('data-project-fav');
      var fav = []; try { fav = JSON.parse(localStorage.getItem('studio_fav_projects') || '[]'); } catch (er) {}
      var i = fav.indexOf(name); if (i >= 0) fav.splice(i, 1); else fav.push(name);
      safeStore('studio_fav_projects', JSON.stringify(fav));
      toast(i >= 0 ? '已取消收藏' : '已收藏项目');
      rerenderProjects(); return;
    }
    var prm = e.target.closest('[data-project-remove]'); if (prm) {
      e.preventDefault(); e.stopPropagation();
      var removeUrl = prm.getAttribute('data-project-remove');
      var allCustom = []; try { allCustom = JSON.parse(localStorage.getItem('studio_projects_custom') || '[]'); } catch (er) {}
      allCustom = Array.isArray(allCustom) ? allCustom.filter(function (p) { return p && (safeExternalUrl(p.html_url) || p.html_url) !== removeUrl; }) : [];
      safeStore('studio_projects_custom', JSON.stringify(allCustom));
      state.projects = mergeProjects((state.projects || []).filter(function (p) { return (safeExternalUrl(p.html_url) || p.html_url) !== removeUrl || !p.custom; }));
      rerenderProjects(); toast('已移除本机项目'); return;
    }
    var proj = e.target.closest('[data-project-url]'); if (proj) { openExternalUrl(proj.getAttribute('data-project-url')); return; }
    if (e.target.closest('[data-retry-media]')) { state.mediaLoaded = false; state.mediaLoadError = false; state.media = []; renderPage(state.view); return; }
    if (e.target.closest('[data-retry-projects]')) { state.projects = null; state.projectsLoadError = false; renderPage(state.view); return; }
    if (e.target.closest('[data-add-project]')) {
      openInputDialog('添加项目', '项目名称', '', '例如：我的开源项目').then(function (n) {
        if (!n) return null;
        return openInputDialog('添加项目', '项目链接', 'https://', 'https://github.com/...').then(function (url) {
          if (!url) return;
          var safeUrl = safeExternalUrl(url);
          if (!safeUrl) { toast('项目链接必须是 http 或 https 地址', 'fail'); return; }
          var arr = []; try { arr = JSON.parse(localStorage.getItem('studio_projects_custom') || '[]'); } catch (er) {}
          if (!Array.isArray(arr)) arr = [];
          if (arr.some(function (p) { return p && (safeExternalUrl(p.html_url) || p.html_url) === safeUrl; })) { toast('这个项目链接已经添加过了', 'fail'); return; }
          arr.push({ name: n, full_name: n, html_url: safeUrl, language: '项目' }); safeStore('studio_projects_custom', JSON.stringify(arr));
          state.projects = mergeProjects(state.projects || []); rerenderProjects(); toast('项目已添加到本机列表');
        });
      });
      return;
    }
    if (e.target.closest('[data-export-all]')) { exportDocs(state.docs.map(function (d) { return d.path; }), 'blog-all-markdown.zip'); return; }
    if (e.target.closest('[data-export-sel]')) { exportDocs(Array.from(state.selected), 'blog-selected-markdown.zip'); return; }
    if (e.target.closest('[data-open-github]')) { openExternalUrl((state.user && state.user.html_url) || 'https://github.com/lucky95270'); return; }
    if (e.target.closest('[data-announcement-save]')) { safeStore('studio_announcement', $('#announcement-text').value); toast('公告已保存到本机'); return; }
    var mt = e.target.closest('[data-menu-toggle]');
    if (mt) {
      var key = mt.getAttribute('data-menu-toggle');
      var hidden = []; try { hidden = JSON.parse(localStorage.getItem('studio_menu_hidden') || '[]'); } catch (er) {}
      hidden = hidden.filter(function (x) { return x !== key; }); if (!mt.checked) hidden.push(key);
      safeStore('studio_menu_hidden', JSON.stringify(hidden)); applyMenuVisibility(); return;
    }
    if (e.target.closest('[data-ai-side-toggle]')) { toggleChatSide(); return; }
    if (e.target.closest('[data-ai-side-close]')) { toggleChatSide(false); return; }
    if (e.target.closest('[data-ai-side-jump]')) { var sj = e.target.closest('[data-ai-side-jump]').getAttribute('data-ai-side-jump'); toggleChatSide(false); setTimeout(function () { scrollToChatMessage(sj); }, 60); return; }
    if (e.target.closest('[data-ai-side-row]')) {
      var sr = e.target.closest('[data-ai-side-row]'); var smid = sr.getAttribute('data-ai-side-row'); var skey = chatActive().id + ':' + smid;
      if (state.aiSideExpanded[skey]) { toggleChatSide(false); setTimeout(function () { scrollToChatMessage(smid); }, 60); }
      else { state.aiSideExpanded[skey] = true; renderChatSidebar(); }
      return;
    }
    if (e.target.id === 'chat-side-scrim') { toggleChatSide(false); return; }
    if (e.target.closest('[data-chat-nav]')) { chatNav(e.target.closest('[data-chat-nav]').getAttribute('data-chat-nav')); return; }
    var qb = e.target.closest('#chat-quote-bar, .ai-quote-in-msg');
    if (qb && !e.target.closest('button')) {
      var qid = qb.id === 'chat-quote-bar' ? (state.chatQuote && state.chatQuote.mid) : qb.getAttribute('data-quote-mid');
      if (qid) {
        var qnow = Date.now();
        if (chatQuoteTap.id === qid && qnow - chatQuoteTap.t < 430) { chatQuoteTap = { id: '', t: 0 }; scrollToChatMessage(qid); }
        else chatQuoteTap = { id: qid, t: qnow };
      }
      return;
    }
    if (e.target.closest('[data-quote-msg]')) { setChatQuote(e.target.closest('[data-quote-msg]').getAttribute('data-quote-msg')); return; }
    if (e.target.closest('[data-ai-quote-close]')) { state.chatQuote = null; renderChatQuote(); return; }
    if (e.target.closest('[data-ai-chat-send]')) { sendPageAIChat(); return; }
    if (e.target.closest('[data-ai-chat-stop]')) { stopChatReply(); return; }
    if (e.target.closest('[data-ai-chat-top]')) { var ctl=$('#page-chat-log'); if (ctl) ctl.scrollTo({ top: 0, behavior: scrollBehavior() }); return; }
    if (e.target.closest('[data-ai-chat-jump]')) { openChatJump(); return; }
    if (e.target.closest('[data-ai-chat-search]')) { openChatSearch(); return; }
    if (e.target.closest('[data-code-copy]')) { var cb = e.target.closest('.ai-codeblock'); if (cb) copyChatCode(cb.getAttribute('data-code-id')); return; }
    if (e.target.closest('[data-code-top]')) { var ctb = e.target.closest('.ai-codeblock'); if (ctb) scrollToChatCode(ctb.getAttribute('data-code-id')); return; }
    if (e.target.closest('[data-code-collapse]')) {
      var cbl = e.target.closest('.ai-codeblock'); if (!cbl) return;
      cbl.classList.toggle('collapsed');
      var cbtn = e.target.closest('[data-code-collapse]'); if (cbtn) cbtn.textContent = cbl.classList.contains('collapsed') ? '展开' : '折叠';
      return;
    }
    if (e.target.closest('[data-code-full]')) { var cfb = e.target.closest('.ai-codeblock'); if (cfb) openCodeFullscreen(cfb); return; }
    if (e.target.closest('[data-msg-full]')) { openMsgFullscreen(e.target.closest('[data-msg-full]').getAttribute('data-msg-full')); return; }
    if (e.target.closest('[data-ai-chat-fullscreen]')) { var fmore = e.target.closest('details.ai-more'); if (fmore) fmore.open = false; toggleChatFullscreen(); return; }
    if (e.target.closest('[data-msg-top]')) { scrollToChatMessage(e.target.closest('[data-msg-top]').getAttribute('data-msg-top')); return; }
    if (e.target.closest('[data-msg-fold]')) {
      var fmsg = e.target.closest('.ai-msg'); if (!fmsg) return;
      fmsg.classList.toggle('folded');
      var fbtn = e.target.closest('[data-msg-fold]'); if (fbtn) fbtn.textContent = fmsg.classList.contains('folded') ? '展开' : '折叠';
      return;
    }
    if (e.target.closest('[data-msg-format]')) { openChatMsgFormat(e.target.closest('[data-msg-format]').getAttribute('data-msg-format')); return; }
    if (e.target.closest('[data-copy-msg]')) {
      var cmid = e.target.closest('[data-copy-msg]').getAttribute('data-copy-msg'), cs = chatActive();
      var cm = cs.messages.find(function (m) { return m.id === cmid; }); if (cm) { var cmEl = e.target.closest('.ai-msg'); var cmBody = cmEl ? cmEl.querySelector('.ai-msg-body') : null; copyText(cm.content, cmBody, ['.ai-code-head', '.ai-code-gutter']); } return;
    }
    if (e.target.closest('[data-del-msg]')) { deleteChatMessage(e.target.closest('[data-del-msg]').getAttribute('data-del-msg')); return; }
    if (e.target.closest('[data-ai-code-panel]')) { var mm1 = e.target.closest('details.ai-more'); if (mm1) mm1.open = false; openChatCodePanel(); return; }
    if (e.target.closest('[data-ai-chat-copy]')) { var mm2 = e.target.closest('details.ai-more'); if (mm2) mm2.open = false; copyText(chatToMarkdown(chatActive()), $('#page-chat-log'), ['.ai-msg-meta', '.ai-msg-actions', '.ai-code-head', '.ai-code-gutter']); return; }
    if (e.target.closest('[data-ai-session-delete]')) { var mm3 = e.target.closest('details.ai-more'); if (mm3) mm3.open = false; deleteCurrentChatSession(); return; }
    if (e.target.closest('[data-ai-chat-save]')) { saveChatFile(); var m1=e.target.closest('details.ai-more'); if(m1)m1.open=false; return; }
    if (e.target.closest('[data-ai-wrap-toggle]')) {
      state.aiWrap = !state.aiWrap; safeStore('studio_ai_wrap', state.aiWrap ? '1' : '0');
      var lg = $('#page-chat-log'); if (lg) lg.classList.toggle('wrap-off', !state.aiWrap);
      $$('[data-ai-wrap-toggle]').forEach(function (wb) { wb.innerHTML = '自动换行：<b>' + (state.aiWrap ? '开' : '关') + '</b>'; });
      var more = e.target.closest('details.ai-more'); if (more) more.open = false;
      return;
    }
    if (e.target.closest('[data-ai-chat-clear]')) { var m0=e.target.closest('details.ai-more'); if(m0)m0.open=false; }
    if (e.target.closest('[data-ai-sessions-open]')) { openChatSessions(); return; }
    if (e.target.closest('[data-ai-session-new]')) { abortChatStream(); state.chatQuote = null; var st = chatLoadStore(), ns = chatMakeSession(); st.sessions.unshift(ns); st.active = ns.id; chatPersist(); renderAIChatPage(); return; }
    if (e.target.closest('[data-ai-chat-clear]')) {
      var clearSid = chatLoadStore().active;
      confirmAction('清空对话', '清空当前对话中的全部消息？此操作只影响本机保存。').then(function (ok) {
        if (!ok) return;
        var stClear = chatLoadStore();
        var liveClear = stClear.sessions.find(function (x) { return x.id === clearSid; });
        if (!liveClear) { toast('目标会话已不存在', 'fail'); renderAIChatPage(); return; }
        if (liveClear.id !== stClear.active) { stClear.active = liveClear.id; chatPersist(); }
        if (state.aiStream && state.aiStream.sessionId === liveClear.id) abortChatStream();
        liveClear.messages = []; liveClear.title = '新对话'; liveClear.updatedAt = Date.now();
        chatPersist(); renderAIChatPage();
      });
      return;
    }
  }
  function onPageInput(e) {
    var t = e.target, id = t.id || '';
    if (t.matches && t.matches('[data-ai-model-search]')) {
      var panel = t.closest('[data-ai-model-panel]'); if (!panel) return;
      filterChatModelPicks(panel, t.value);
      return;
    }
    if (state.aiProviderModal) {
      if (id === 'ai-provider-name' || id === 'ai-provider-base' || id === 'ai-provider-key' || id === 'ai-provider-headers' || id === 'ai-provider-query' || id === 'ai-provider-body') {
        aiProviderModalFieldsFromDom();
        updateAIProviderModalValidation();
        if (id === 'ai-provider-key' || id === 'ai-provider-base') scheduleAIProviderAutoFetch();
        return;
      }
      if (id === 'ai-provider-model-search' && state.aiProviderModal.picker) {
        var picker = state.aiProviderModal.picker; picker.query = t.value;
        var q = String(t.value || '').trim().toLowerCase();
        var labels = document.querySelectorAll('.ai-pf-picker-list label');
        for (var li = 0; li < labels.length; li++) {
          var model = labels[li].getAttribute('data-model') || '';
          labels[li].hidden = !!q && model.toLowerCase().indexOf(q) < 0;
        }
        return;
      }
    }
    if (!state.aiHistory) return;
    var f = state.aiHistory, changed = false;
    if (id === 'hist-quick') { f.quick = t.value; changed = true; }
    else if (id === 'hist-q-title') { f.qTitle = t.value; changed = true; }
    else if (id === 'hist-q-user') { f.qUser = t.value; changed = true; }
    else if (id === 'hist-q-bot') { f.qBot = t.value; changed = true; }
    else if (id === 'hist-tag') { f.tag = t.value; changed = true; }
    else if (id === 'hist-created-from') { f.createdFrom = t.value; changed = true; }
    else if (id === 'hist-created-to') { f.createdTo = t.value; changed = true; }
    else if (id === 'hist-msg-from') { f.msgFrom = t.value; changed = true; }
    else if (id === 'hist-msg-to') { f.msgTo = t.value; changed = true; }
    if (t.hasAttribute && t.hasAttribute('data-hc-val')) { var c = (f.conditions || []).find(function (x) { return x.id === t.getAttribute('data-hc-val'); }); if (c) { c.value = t.value; changed = true; } }
    if (changed) aiHistRefresh();
  }
  function onPageChange(e) {
    var t = e.target;
    if (state.aiProviderModal && t.matches && t.matches('[data-ai-picker-tag]')) {
      var pm = state.aiProviderModal;
      if (pm.picker) {
        var modelName = t.getAttribute('data-ai-picker-tag') || '';
        var sel = pm.picker.selected;
        var ix = sel.indexOf(modelName);
        if (t.checked && ix < 0) sel.push(modelName);
        else if (!t.checked && ix >= 0) sel.splice(ix, 1);
        syncAIProviderModalFields();
        renderAIConfigPage();
      }
      return;
    }
    if (t.matches && t.matches('[data-refresh-select]')) { var rv = Number(t.value) || 0; state.refresh.pageSecs[state.view] = rv; refreshSaveConfig(); refreshSchedule(); return; }
    if (t.matches && t.matches('[data-private-desc]')) {
      var pdn = t.getAttribute('data-private-desc'), pdv = t.value.trim();
      var rep = (state.aiSync.repos || []).find(function (x) { return x.name === pdn; });
      var originalDesc = rep ? String(rep.description || '') : '';
      aiFetch('/private/repos/' + encodeURIComponent(pdn), { method: 'PATCH', body: JSON.stringify({ description: pdv }) })
        .then(function (r) { return r.json(); })
        .then(function (d) { if (!d.ok) throw new Error(d.error || '保存失败'); state.aiSync.repos = d.repos; if (rep) rep.description = pdv; })
        .catch(function (err) { t.value = originalDesc; toast('保存仓库说明失败，已恢复原内容：' + ((err && err.message) || '网络异常'), 'fail'); });
      return;
    }
    if (t.matches && t.matches('[data-hist-check]')) { state.aiHistory.selected[t.getAttribute('data-hist-check')] = !!t.checked; var selEl = $('#ai-hist-selected'); if (selEl) selEl.textContent = aiHistSelectedIds().length; return; }
    if (t.matches && t.matches('[data-trash-check]')) { state.aiTrashSelected[t.getAttribute('data-trash-check')] = !!t.checked; renderAITrashPage(); return; }
    if (t.id === 'hist-match') { state.aiHistory.match = t.value; resetPage('hist'); aiHistRefresh(); return; }
    if (t.hasAttribute && t.hasAttribute('data-hc-field')) { var c = state.aiHistory.conditions.find(function (x) { return x.id === t.getAttribute('data-hc-field'); }); if (c) { c.field = t.value; c.op = (t.value === 'sessionCreated' || t.value === 'messageAt') ? 'after' : (t.value === 'dir' || t.value === 'category' || t.value === 'tag') ? 'is' : 'contains'; c.value = ''; renderAIHistoryPage(); } return; }
    if (t.hasAttribute && t.hasAttribute('data-hc-op')) { var c2 = state.aiHistory.conditions.find(function (x) { return x.id === t.getAttribute('data-hc-op'); }); if (c2) { c2.op = t.value; aiHistRefresh(); } return; }
    if (t.hasAttribute && t.hasAttribute('data-hc-val')) { var c3 = state.aiHistory.conditions.find(function (x) { return x.id === t.getAttribute('data-hc-val'); }); if (c3) { c3.value = t.value; aiHistRefresh(); } return; }
    if (e.target.id === 'ai-model-provider') {
      state.aiModelProvider = e.target.value || '';
      state.aiEditingId = '';
      renderAIConfigPage();
      return;
    }
    if (e.target.id === 'chat-relay' && state.aiConfig) {
      var relayModels2 = aiModels().filter(function (m) { return m.hasKey && !m.disabled && aiModelRelay(m) === e.target.value; });
      var ms = $('#chat-model'); if (ms) ms.innerHTML = chatModelOptions(relayModels2, relayModels2[0] ? relayModels2[0].id : '');
      var sess = chatActive();
      if (relayModels2[0]) {
        sess.modelId = relayModels2[0].id; sess.reasoning = relayModels2[0].reasoning || 'auto'; chatPersist();
        var rr = $('#chat-reasoning'); if (rr) rr.value = sess.reasoning;
      }
      paintChatModelPicker();
    }
    if (e.target.id === 'chat-model') {
      var s2 = chatActive(); s2.modelId = e.target.value;
      var mm = aiModels().find(function (m) { return m.id === e.target.value; });
      s2.reasoning = mm ? (mm.reasoning || 'auto') : 'auto'; chatPersist();
      var rsel = $('#chat-reasoning'); if (rsel) rsel.value = s2.reasoning;
      paintChatModelPicker();
    }
    if (e.target.id === 'chat-reasoning') { var sr = chatActive(); sr.reasoning = e.target.value; chatPersist(); }
    if (e.target.id === 'chat-session-select') { switchChatSession(e.target.value); return; }
  }
  function applyMenuVisibility() {
    var hidden = []; try { hidden = JSON.parse(localStorage.getItem('studio_menu_hidden') || '[]'); } catch (e) {}
    $$('#side-nav [data-view]').forEach(function (b) { b.style.display = hidden.indexOf(b.getAttribute('data-view')) >= 0 ? 'none' : ''; });
  }
  async function sendPageAIChat() {
    if (state.aiSendPending) return;
    var input = $('#page-chat-input'); if (!input) return;
    var q = input.value.trim(); if (!q) return;
    var models = aiModels().filter(function (m) { return m.hasKey && !m.disabled; });
    if (!models.length) { toast('还没有可用模型，先去 AI 配置'); return; }
    var modelId = ($('#chat-model') && $('#chat-model').value) || (chatActive() && chatActive().modelId) || '';
    if (!modelId) { toast('请选择模型'); return; }
    var session = chatActive();
    var sendSessionId = session.id;
    state.aiSendPending = true;
    var leaseOk = false;
    try { leaseOk = await chatAcquireLease(sendSessionId); } finally { state.aiSendPending = false; }
    if (!leaseOk) { toast('另一个终端正在这个会话发送消息，请等它完成后再发', 'fail'); return; }
    // 申请租约期间可能应用了远端状态，必须重新取当前会话对象，避免写入已被替换的旧对象
    session = chatLoadStore().sessions.find(function (x) { return x.id === sendSessionId; }) || null;
    if (!session) { chatReleaseLease(sendSessionId); toast('会话已不存在，请重新打开', 'fail'); return; }
    var hadStream = abortChatStream();
    var now = Date.now();
    var userMsg = { id: 'm' + now.toString(36) + Math.random().toString(36).slice(2, 5), role: 'user', content: q, at: now, updatedAt: now };
    if (state.chatQuote && state.chatQuote.sid === session.id) { userMsg.quote = { role: state.chatQuote.role, content: state.chatQuote.content, at: state.chatQuote.at, mid: state.chatQuote.mid }; state.chatQuote = null; renderChatQuote(); }
    session.messages.push(userMsg);
    if (!session.title || session.title === '新对话') session.title = chatTitleFrom(q);
    session.modelId = modelId; session.updatedAt = now;
    var reasoning = ($('#chat-reasoning') && $('#chat-reasoning').value) || session.reasoning || 'auto';
    session.reasoning = reasoning;
    var sessSel = $('#chat-session-select'); if (sessSel) { var opt = sessSel.options[sessSel.selectedIndex]; if (opt) opt.textContent = session.title; }
    var placeholder = { id: 'm' + (now + 1).toString(36) + Math.random().toString(36).slice(2, 5), role: 'assistant', content: '', at: now, duration: 0 };
    session.messages.push(placeholder);
    renderChatLog();
    chatPersist();
    input.value = ''; growChatInput(input);
    var history = session.messages.filter(function (m) { return m.id !== placeholder.id; }).map(function (m) { return { role: m.role, content: chatModelMessage(m) }; });
    var controller = new AbortController();
    var stream = { controller: controller, sessionId: session.id, msgId: placeholder.id, stopped: false };
    state.aiStream = stream;
    var startedAt = Date.now();
    var bubbleRenderQueued = false;
    var scheduleBubbleRender = function () {
      if (bubbleRenderQueued) return;
      bubbleRenderQueued = true;
      var raf = window.requestAnimationFrame || function (cb) { return setTimeout(cb, 16); };
      raf(function () { bubbleRenderQueued = false; updateChatBubble(session, placeholder); });
    };
    updateChatControls();
    try {
      var chatBody = { modelId: modelId, messages: history, stream: true, reasoning: reasoning };
      if (state.aiSync.connected) { chatBody.sessionId = session.id; chatBody.clientId = state.aiSync.clientId; }
      var res = await aiFetch('/chat', { method: 'POST', body: JSON.stringify(chatBody), signal: controller.signal });
      var ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.indexOf('text/event-stream') < 0) {
        var data = await res.json();
        if (!data.ok) throw new Error(data.error || '调用失败');
        placeholder.content = data.content || '（没有返回内容）';
        updateChatBubble(session, placeholder);
        return;
      }
      var reader = res.body.getReader();
      var decoder = new TextDecoder();
      var buf = '';
      while (true) {
        var rr = await reader.read();
        if (rr.done) break;
        buf += decoder.decode(rr.value, { stream: true });
        var parts = buf.split('\n\n');
        buf = parts.pop();
        for (var i = 0; i < parts.length; i++) {
          var lines = parts[i].split('\n');
          for (var j = 0; j < lines.length; j++) {
            var line = lines[j].trim();
            if (line.indexOf('data:') !== 0) continue;
            var payload = line.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            var jd; try { jd = JSON.parse(payload); } catch (e) { continue; }
            if (jd.error) throw new Error((jd.error && (jd.error.message || jd.error)) || 'provider_error');
            var delta = jd.choices && jd.choices[0] && jd.choices[0].delta;
            var piece = delta && delta.content;
            if (piece) { placeholder.content += piece; scheduleBubbleRender(); }
          }
        }
      }
      if (!placeholder.content) placeholder.content = '（没有返回内容）';
    } catch (err) {
      if (err.name === 'AbortError' || stream.stopped) {
        placeholder.content = placeholder.content ? placeholder.content + '\n\n（已停止）' : '（已停止）';
      } else {
        placeholder.content = (placeholder.content ? placeholder.content + '\n\n' : '') + '调用失败：' + err.message;
      }
      updateChatBubble(session, placeholder);
    } finally {
      var newerStreamActive = !!(state.aiStream && state.aiStream !== stream);
      if (state.aiStream === stream) state.aiStream = null;
      placeholder.duration = Date.now() - startedAt;
      session.updatedAt = Date.now();
      chatPersist();
      if (state.view === 'ai-chat') updateChatControls();
      updateChatBubble(session, placeholder);
      if (hadStream) toast('已插话');
      if (!newerStreamActive) chatReleaseLease(session.id);
    }
  }

  function bindUI() {
    $$('#side-nav .nav-item').forEach(function (b) { b.addEventListener('click', function () {
      var ar = b.getAttribute('data-admin-route');
      if (ar) { openAdminRoute(ar); return; }
      var view = b.getAttribute('data-view');
      if (view) setView(view);
    }); });
    var groupState = {}; try { groupState = JSON.parse(localStorage.getItem('studio_nav_groups_v2') || '{}'); } catch (e) {}
    $$('[data-group-toggle]').forEach(function (b) {
      var key = b.getAttribute('data-group-toggle');
      var g = b.closest('.nav-group');
      var defaultCollapsed = !g.hasAttribute('data-open');
      var collapsed = groupState[key] === undefined ? defaultCollapsed : (groupState[key] !== false);
      if (collapsed) g.classList.add('collapsed');
      b.addEventListener('click', function () {
        g.classList.toggle('collapsed');
        groupState[key] = g.classList.contains('collapsed');
        safeStore('studio_nav_groups_v2', JSON.stringify(groupState));
        b.setAttribute('aria-expanded', String(!g.classList.contains('collapsed')));
      });
    });
    var subState = {}; try { subState = JSON.parse(localStorage.getItem('studio_admin_subgroups_v1') || '{}'); } catch (e) {}
    (function bindAdminNavSearch() {
      var q = $('#admin-nav-q'); var out = $('#admin-nav-results'); if (!q || !out) return;
      q.setAttribute('aria-controls', 'admin-nav-results');
      q.setAttribute('aria-expanded', 'false');
      q.setAttribute('role', 'combobox');
      q.setAttribute('aria-autocomplete', 'list');
      out.setAttribute('role', 'listbox');
      out.setAttribute('aria-label', '管理菜单搜索结果');
      function groupLabel(b) {
        var sg = b.closest('.nav-subgroup');
        var g = b.closest('.nav-group');
        var sub = sg && sg.querySelector('.nav-subgroup-toggle') ? sg.querySelector('.nav-subgroup-toggle').textContent.replace(/▾/g, '').trim() : '';
        var grp = g && g.querySelector('.nav-group-toggle') ? g.querySelector('.nav-group-toggle').textContent.replace(/[▾▦▥]/g, '').trim() : '';
        return [grp, sub].filter(Boolean).join(' / ');
      }
      function closeResults() { out.hidden = true; out.innerHTML = ''; q.setAttribute('aria-expanded', 'false'); }
      function run() {
        var term = q.value.trim().toLowerCase();
        if (!term) { closeResults(); return; }
        var items = $$('#side-nav [data-admin-route]').filter(function (b) { return !b.classList.contains('admin-hidden'); });
        var hits = items.filter(function (b) {
          var hay = (b.textContent + ' ' + (b.getAttribute('data-admin-route') || '') + ' ' + groupLabel(b)).toLowerCase();
          return hay.indexOf(term) >= 0;
        }).slice(0, 12);
        out.innerHTML = hits.length ? hits.map(function (b) {
          var route = b.getAttribute('data-admin-route');
          return '<button type="button" role="option" class="admin-nav-result" data-admin-search-go="' + esc(route) + '"><span>' + esc(b.textContent.replace(/^·\s*/, '').trim()) + '</span><small>' + esc(groupLabel(b)) + '</small></button>';
        }).join('') : '<div class="admin-nav-empty" role="presentation">没有匹配的管理菜单</div>';
        out.hidden = false;
        q.setAttribute('aria-expanded', 'true');
        $$('[data-admin-search-go]', out).forEach(function (b) { b.addEventListener('click', function () { q.value = ''; closeResults(); openAdminRoute(b.getAttribute('data-admin-search-go')); }); });
      }
      q.addEventListener('input', run);
      q.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { q.value = ''; closeResults(); return; }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          var opts = $$('[data-admin-search-go]', out); if (!opts.length) return;
          e.preventDefault();
          var ix = opts.indexOf(document.activeElement);
          if (ix < 0) opts[0].focus();
          else opts[(ix + (e.key === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length].focus();
          return;
        }
        if (e.key === 'Enter') { var first = out.querySelector('[data-admin-search-go]'); if (first) { e.preventDefault(); first.click(); } }
      });
      out.addEventListener('keydown', function (e) {
        var opts = $$('[data-admin-search-go]', out); if (!opts.length) return;
        if (e.key === 'Escape') { e.preventDefault(); q.value = ''; closeResults(); try { q.focus(); } catch (err) {} return; }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          var ix = opts.indexOf(document.activeElement);
          var next = ix < 0 ? (e.key === 'ArrowDown' ? 0 : opts.length - 1) : (ix + (e.key === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length;
          opts[next].focus();
        } else if (e.key === 'Home' || e.key === 'End') {
          e.preventDefault();
          opts[e.key === 'Home' ? 0 : opts.length - 1].focus();
        }
      });
    })();
    $$('[data-admin-subtoggle]').forEach(function (b) {
      var sg = b.closest('.nav-subgroup');
      var label = b.textContent.trim();
      var key = (b.closest('.nav-group') && b.closest('.nav-group').getAttribute('data-nav-group') || 'admin') + ':' + label;
      var collapsed = subState[key] === undefined ? true : subState[key] !== false;
      if (collapsed) sg.classList.add('collapsed');
      b.addEventListener('click', function () {
        sg.classList.toggle('collapsed');
        subState[key] = sg.classList.contains('collapsed');
        try { safeStore('studio_admin_subgroups_v1', JSON.stringify(subState)); } catch (e) {}
        b.setAttribute('aria-expanded', String(!sg.classList.contains('collapsed')));
      });
    });
    syncNavAria();
    (function bindSideNavKeyboard() {
      var nav = $('#side-nav'); if (!nav) return;
      function visibleControls() {
        return $$('.nav-item, .nav-group-toggle, .nav-subgroup-toggle', nav).filter(function (el) {
          if (el.classList.contains('admin-hidden')) return false;
          var group = el.closest('.nav-group');
          if (group && group.classList.contains('collapsed') && !el.classList.contains('nav-group-toggle')) return false;
          var subgroup = el.closest('.nav-subgroup');
          if (subgroup && subgroup.classList.contains('collapsed') && el.classList.contains('nav-item')) return false;
          var r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
      }
      nav.addEventListener('keydown', function (e) {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        var cur = document.activeElement;
        if (!cur || !nav.contains(cur)) return;
        var keys = ['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowRight', 'ArrowLeft'];
        if (keys.indexOf(e.key) < 0) return;
        var controls = visibleControls();
        var ix = controls.indexOf(cur);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          if (ix < 0) return;
          e.preventDefault();
          var next = controls[(ix + (e.key === 'ArrowDown' ? 1 : controls.length - 1)) % controls.length];
          if (next) next.focus();
        } else if (e.key === 'Home' || e.key === 'End') {
          if (ix < 0) return;
          e.preventDefault();
          var target = controls[e.key === 'Home' ? 0 : controls.length - 1];
          if (target) target.focus();
        } else if (e.key === 'ArrowRight') {
          if (cur.matches('.nav-group-toggle, .nav-subgroup-toggle')) {
            var container = cur.closest('.nav-group, .nav-subgroup');
            if (container && container.classList.contains('collapsed')) { e.preventDefault(); cur.click(); }
          }
        } else if (e.key === 'ArrowLeft') {
          if (cur.matches('.nav-group-toggle, .nav-subgroup-toggle')) {
            var container = cur.closest('.nav-group, .nav-subgroup');
            if (container && !container.classList.contains('collapsed')) { e.preventDefault(); cur.click(); }
          } else {
            var parentToggle = cur.closest('.nav-subgroup') ? cur.closest('.nav-subgroup').querySelector('.nav-subgroup-toggle') : null;
            if (parentToggle) { e.preventDefault(); parentToggle.focus(); }
          }
        }
      });
      nav.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && window.innerWidth <= 960 && $('#sidebar').classList.contains('open')) {
          e.preventDefault(); closeSidebar();
        }
      });
    })();
    (function ensureSkipLink() {
      var main = $('.main');
      if (main && !main.id) main.id = 'main-content';
      if (!main || !main.id || document.querySelector('.skip-link')) return;
      if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
      var a = document.createElement('a');
      a.className = 'skip-link';
      a.href = '#' + main.id;
      a.textContent = '跳到主要内容';
      a.addEventListener('click', function (e) {
        e.preventDefault();
        try { main.focus({ preventScroll: true }); } catch (err) { main.focus(); }
        if (main.scrollIntoView) main.scrollIntoView({ block: 'start' });
      });
      document.body.insertBefore(a, document.body.firstChild);
    })();
    (function bindTip() {
      var tip = document.getElementById('ui-tip'); if (!tip) return;
      var timer = null, current = null, lastX = 0, lastY = 0;
      function hide() { clearTimeout(timer); timer = null; if (current) { current.removeAttribute('aria-describedby'); current = null; } tip.hidden = true; }
      function show(el, x, y) {
        var txt = el.getAttribute('title') || el.getAttribute('data-tip'); if (!txt) return;
        current = el; tip.textContent = txt; tip.hidden = false;
        var w = tip.getBoundingClientRect().width, h = tip.getBoundingClientRect().height;
        var left = Math.max(8, Math.min(window.innerWidth - w - 8, x - 10));
        var top = y - h - 10; if (top < 8) top = y + 16;
        tip.style.left = left + 'px'; tip.style.top = top + 'px';
      }
      document.addEventListener('pointerover', function (e) {
        if (e.pointerType === 'touch') return;
        var el = e.target.closest('[title],[data-tip]'); if (!el || el.closest('.ui-tip')) return;
        lastX = e.clientX; lastY = e.clientY; clearTimeout(timer);
        timer = setTimeout(function () { show(el, lastX, lastY); }, 420);
      });
      document.addEventListener('pointerout', function (e) { if (e.pointerType !== 'touch') hide(); });
      document.addEventListener('focusin', function (e) { var el = e.target.closest('[title],[data-tip]'); if (el) { var r = el.getBoundingClientRect(); show(el, r.left + 8, r.top); } });
      document.addEventListener('focusout', hide);
      document.addEventListener('scroll', hide, true);
      document.addEventListener('touchstart', function (e) {
        var el = e.target.closest('[title],[data-tip]'); if (!el) return;
        var t = e.touches && e.touches[0]; if (!t) return; lastX = t.clientX; lastY = t.clientY; clearTimeout(timer);
        timer = setTimeout(function () { show(el, lastX, lastY); }, 500);
      }, { passive: true });
      document.addEventListener('touchmove', hide, { passive: true });
      document.addEventListener('touchend', function () { setTimeout(hide, 1200); }, { passive: true });
    })();
    $('#pagePane').addEventListener('click', onPageClick);
    document.addEventListener('click', function (e) { if (handleDataUiClick(e)) { e.preventDefault(); e.stopPropagation(); } }, true);
    document.addEventListener('change', function (e) { if (handleDataUiChange(e)) { e.stopPropagation(); } }, true);
    document.addEventListener('keydown', function (e) { if (handleDataUiKey(e)) { e.preventDefault(); e.stopPropagation(); } }, true);
    $('#pagePane').addEventListener('change', onPageChange);
    $('#pagePane').addEventListener('input', onPageInput);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && document.querySelector('.ai-model-popover:not([hidden])')) { closeChatModelPickers(); return; }
      if (document.querySelector('.ai-model-popover:not([hidden])') && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        var panel = document.querySelector('.ai-model-popover:not([hidden])'); var picks = $$('.ai-model-pick', panel).filter(function (b) { return b.style.display !== 'none'; });
        if (picks.length) {
          e.preventDefault();
          var cur = picks.findIndex(function (b) { return b === document.activeElement; });
          var nxt = cur < 0 ? (e.key === 'ArrowDown' ? 0 : picks.length - 1) : (cur + (e.key === 'ArrowDown' ? 1 : -1) + picks.length) % picks.length;
          picks[nxt].focus();
        }
        return;
      }
      if (document.querySelector('.ai-model-popover:not([hidden])') && e.key === 'Enter') {
        var activePick = document.activeElement && document.activeElement.closest ? document.activeElement.closest('.ai-model-pick') : null;
        if (activePick) { e.preventDefault(); e.stopPropagation(); selectChatModel(activePick.getAttribute('data-ai-model-pick')); return; }
      }
      if (!state.aiProviderModal || e.key !== 'Escape') return;
      if (state.aiProviderModal.picker) { state.aiProviderModal.picker = null; renderAIConfigPage(); e.preventDefault(); e.stopPropagation(); }
      else { closeAIProviderModal(); e.preventDefault(); e.stopPropagation(); }
    }, true);
    $('#pagePane').addEventListener('keydown', function (e) {
      if (!state.aiProviderModal) return;
      var id = e.target && e.target.id;
      if (id === 'ai-provider-model-input' && (e.key === 'Enter' || e.key === ',')) { e.preventDefault(); aiProviderAddManualModel(); return; }
      if (id === 'ai-provider-model-search' && e.key === 'Enter') { e.preventDefault(); }
    });
    if ($('#btn-refresh')) $('#btn-refresh').addEventListener('click', function () { refreshNow(false); });
    if ($('#btn-focus-exit')) $('#btn-focus-exit').addEventListener('click', function () { toggleFocus(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
      var escTag = (e.target && e.target.tagName || '').toLowerCase();
      if (/input|textarea|select/.test(escTag) || (e.target && e.target.isContentEditable)) return;
      if ($('#app') && $('#app').classList.contains('focus-mode') && !document.querySelector('.menu-pop, .code-more-pop, .ai-pf-backdrop')) {
        e.preventDefault(); toggleFocus(false);
      }
    });
    var scEl = document.querySelector('.sidebar-scroll'); if (scEl) scEl.addEventListener('scroll', updateSideScrollThumb);
    $('#article-dir-tree').addEventListener('click', function (e) {
      var t = e.target.closest('[data-toggle-folder]');
      if (t) { e.stopPropagation(); var id = t.getAttribute('data-toggle-folder'); var collapsed = {}; try { collapsed = JSON.parse(localStorage.getItem('studio_folder_collapsed') || '{}'); } catch (err) {} collapsed[id] = !collapsed[id]; safeStore('studio_folder_collapsed', JSON.stringify(collapsed)); renderList(); return; }
      var b = e.target.closest('[data-folder]'); if (!b) return; state.folder = b.getAttribute('data-folder'); state.tag = ''; state.view = 'all'; renderList();
    });
    $('#folders').addEventListener('click', function (e) {
      var titleBtn = e.target.closest('.article-tree-title[data-path]');
      if (titleBtn) {
        e.preventDefault(); e.stopPropagation();
        closeSidebar();
        openDoc(titleBtn.getAttribute('data-path'));
        return;
      }
      var t = e.target.closest('[data-toggle-folder]');
      if (t) {
        e.stopPropagation();
        var id = t.getAttribute('data-toggle-folder');
        var collapsed = {}; try { collapsed = JSON.parse(localStorage.getItem('studio_folder_collapsed') || '{}'); } catch (err) {}
        collapsed[id] = !collapsed[id]; safeStore('studio_folder_collapsed', JSON.stringify(collapsed));
        renderSidebar(); return;
      }
      var b = e.target.closest('[data-folder]'); if (!b) return;
      state.folder = b.getAttribute('data-folder'); state.tag = ''; state.view = 'all'; closeSidebar(); renderList();
    });
    $('#tag-cloud').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tag]'); if (!b) return;
      state.tag = b.getAttribute('data-tag') === state.tag ? '' : b.getAttribute('data-tag');
      state.view = 'all'; state.folder = 'all'; closeSidebar(); renderList();
    });
    function setSidebarCollapsed(collapsed) {
      var app = $('#app'); if (!app) return;
      state.sidebarCollapsed = !!collapsed;
      try { safeStore('studio_sidebar_collapsed', state.sidebarCollapsed ? '1' : '0'); } catch (e) {}
      app.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
      // 折叠后主区域必须始终占用完整列宽；即使别的布局类改写了 grid 模板也不会白屏。
      var main = app.querySelector('.main');
      if (main) {
        if (state.sidebarCollapsed) {
          main.style.gridColumn = '1 / -1';
          main.style.minWidth = '0';
        } else {
          main.style.removeProperty('grid-column');
          main.style.removeProperty('min-width');
        }
      }
      // 延迟一帧核对：极窄桌面视口折叠后不能让主区宽度归零，自动回退展开态。
      if (window.requestAnimationFrame) window.requestAnimationFrame(function () {
        if (!state.sidebarCollapsed || window.innerWidth <= 960 || !main) return;
        if (main.getBoundingClientRect().width < 240) setSidebarCollapsed(false);
      });
      syncSidebarA11y();
    }
    $('#btn-menu').addEventListener('click', function () {
      if (window.innerWidth <= 960) {
        if ($('#sidebar').classList.contains('open')) closeSidebar(); else openSidebar();
        return;
      }
      setSidebarCollapsed(!state.sidebarCollapsed);
    });
    $('#scrim').addEventListener('click', closeSidebar);
    document.addEventListener('keydown', function (e) {
      if (window.innerWidth > 960 || !$('#sidebar').classList.contains('open') || document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') { closeSidebar(); return; }
      if (e.key !== 'Tab') return;
      var sb = $('#sidebar');
      var items = Array.prototype.filter.call(sb.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'), function (el) {
        return el.offsetParent !== null && !el.hasAttribute('inert');
      });
      if (!items.length) return;
      var first = items[0], last = items[items.length - 1];
      if (!sb.contains(document.activeElement)) { e.preventDefault(); try { first.focus({ preventScroll: true }); } catch (err) { first.focus(); } }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    $('#btn-side-close').addEventListener('click', function () {
      if (window.innerWidth <= 960) { closeSidebar(); return; }
      setSidebarCollapsed(true);
    });
    window.addEventListener('resize', debounce(syncSidebarA11y, 100));
    syncSidebarA11y();
    $('#btn-new').addEventListener('click', openNew);
    $('#landing-new').addEventListener('click', openNew);
    $('#landing-import').addEventListener('click', function () { $('#file-import').click(); });
    if ($('#btn-import')) $('#btn-import').addEventListener('click', function () { $('#file-import').click(); });
    if ($('#btn-side-import')) $('#btn-side-import').addEventListener('click', function () { $('#file-import').click(); });
    if ($('#btn-side-export')) $('#btn-side-export').addEventListener('click', function () { exportDocs(state.docs.map(function (d) { return d.path; }), 'blog-all-markdown.zip'); });
    if ($('#btn-export-all')) $('#btn-export-all').addEventListener('click', function () { exportDocs(state.docs.map(function (d) { return d.path; }), 'blog-all-markdown.zip'); });
    $('#file-import').addEventListener('change', function () { importFiles(Array.prototype.slice.call(this.files || [])); this.value = ''; });
    bindDropImport();
    $('#file-resource').addEventListener('change', function () { resourceUpload(Array.prototype.slice.call(this.files || [])); this.value = ''; });
    $('#filter-folder').addEventListener('change', function () { state.folder = this.value || 'all'; resetPage('doc'); renderList(); });
    $('#filter-field').addEventListener('change', function () { state.searchField = this.value; renderList(); });
    $('#btn-select-all').addEventListener('click', function () {
      var allDocs = filteredDocs();
      if (!allDocs.length) { toast('当前筛选没有可选择的文章', 'fail'); return; }
      state.selecting = true;
      state.selected.clear();
      allDocs.forEach(function (d) { state.selected.add(d.path); });
      renderList();
    });
    ['#folders', '#article-dir-tree'].forEach(function (sel) {
      var root = $(sel); if (!root) return;
      root.addEventListener('dragover', function (e) {
        var f = e.target.closest('[data-folder]'); if (!f || !state.dragPath) return;
        e.preventDefault(); $$('.folder-item.drag-over').forEach(function (x) { x.classList.remove('drag-over'); }); f.classList.add('drag-over');
      });
      root.addEventListener('dragleave', function (e) { var f = e.target.closest('[data-folder]'); if (f) f.classList.remove('drag-over'); });
      root.addEventListener('drop', function (e) {
        var f = e.target.closest('[data-folder]'); if (!f || !state.dragPath) return;
        e.preventDefault(); var path = state.dragPath; state.dragPath = ''; var target = f.getAttribute('data-folder');
        $$('.folder-item.drag-over').forEach(function (x) { x.classList.remove('drag-over'); });
        if (target) moveDocs([path], target);
      });
    });
    $('#doc-list').addEventListener('dragstart', function (e) {
      var c = e.target.closest('[data-drag-path]'); if (!c) return;
      state.dragPath = c.getAttribute('data-drag-path'); c.classList.add('dragging'); try { e.dataTransfer.setData('text/plain', state.dragPath); } catch (er) {}
    });
    $('#doc-list').addEventListener('dragend', function (e) { var c = e.target.closest('[data-drag-path]'); if (c) c.classList.remove('dragging'); });
    ['dragenter', 'dragover'].forEach(function (ev) {
      $('#doc-list').addEventListener(ev, function (e) { if (e.dataTransfer && Array.prototype.some.call(e.dataTransfer.types || [], function (t) { return t === 'Files'; })) { e.preventDefault(); this.classList.add('drag-over'); } });
    });
    $('#doc-list').addEventListener('dragleave', function () { this.classList.remove('drag-over'); });
    $('#doc-list').addEventListener('drop', function (e) {
      this.classList.remove('drag-over');
      if (!e.dataTransfer || !e.dataTransfer.files) return;
      e.preventDefault();
      importFiles(Array.prototype.slice.call(e.dataTransfer.files));
    });
    $('#q').addEventListener('input', debounce(function () { state.query = this.value; resetPage('doc'); renderList(); }, 120));
    $('#sort').addEventListener('change', function () { state.sort = this.value; state.sorts.doc = [{ key: this.value === 'title' ? 'title' : this.value === 'date' ? 'date' : 'updatedAt', dir: 'desc' }]; resetPage('doc'); renderList(); });
    $('#btn-select').addEventListener('click', function () {
      state.selecting = !state.selecting; state.selected.clear(); renderList();
    });
    $('#btn-cancel-sel').addEventListener('click', function () { state.selecting = false; state.selected.clear(); renderList(); });
    $('#btn-export-sel').addEventListener('click', function () { exportDocs(Array.from(state.selected), 'blog-selected-markdown.zip'); });
    $('#btn-move-sel').addEventListener('click', function () { if (state.selected.size) openMove(Array.from(state.selected)); });
    $('#btn-delete-sel').addEventListener('click', function () { if (state.selected.size) deleteDocs(Array.from(state.selected)); });
    $('#listPane').addEventListener('input', function (e) {
      if (state.view === 'media' && e.target && e.target.id === 'lib-q') { state.libraryQuery = e.target.value; resetPage('media'); renderMedia(true); }
    });
    $('#listPane').addEventListener('click', function (e) {
      if (state.view !== 'media') return;
      if (e.target.closest('[data-lib-more]')) { state.libraryMoreOpen = !state.libraryMoreOpen; renderMedia(); return; }
      var tab = e.target.closest('[data-lib-kind]'); if (tab) { state.libraryKind = tab.getAttribute('data-lib-kind'); resetPage('media'); renderMedia(); return; }
      var lf = e.target.closest('[data-lib-folder]'); if (lf) { state.libraryFolder = lf.getAttribute('data-lib-folder'); resetPage('media'); renderMedia(); return; }
      if (e.target.closest('#btn-lib-upload')) { $('#file-resource').click(); return; }
      if (e.target.closest('#btn-lib-ai')) { aiResourceSearch(); return; }
      if (e.target.closest('#btn-lib-rename')) { renameResourceFolder(); return; }
      if (e.target.closest('#btn-lib-folder')) { openFolderDialog('resource'); return; }
      if (e.target.closest('#btn-lib-move')) { openResourceMove(); return; }
      if (e.target.closest('#btn-lib-delete')) { deleteResources(Array.from(state.librarySelected)); return; }
      if (e.target.closest('#btn-lib-clear')) { state.librarySelected.clear(); renderMedia(); return; }
    });
    $('#doc-list').addEventListener('input', function (e) {
      if (e.target && e.target.id === 'lib-q') { state.libraryQuery = e.target.value; resetPage('media'); renderMedia(true); }
    });
    $('#doc-list').addEventListener('change', function (e) {
      if (e.target && e.target.id === 'lib-folder') { state.libraryFolder = e.target.value; renderMedia(); }
    });
    $('#doc-list').addEventListener('click', function (e) {
      if (state.view === 'media') {
        if (e.target.closest('[data-retry-load-media]')) { loadMedia(); return; }
        var tab = e.target.closest('[data-lib-kind]');
        if (tab) { state.libraryKind = tab.getAttribute('data-lib-kind'); renderMedia(); return; }
        var lf = e.target.closest('[data-lib-folder]');
        if (lf) { state.libraryFolder = lf.getAttribute('data-lib-folder'); renderMedia(); return; }
        if (e.target.closest('#btn-lib-upload')) { $('#file-resource').click(); return; }
        if (e.target.closest('#btn-lib-ai')) { aiResourceSearch(); return; }
        if (e.target.closest('#btn-lib-rename')) { renameResourceFolder(); return; }
        if (e.target.closest('#btn-lib-folder')) { openFolderDialog('resource'); return; }
        var rprevBtn = e.target.closest('[data-res-preview]');
        if (rprevBtn) { openResourcePreview(rprevBtn.getAttribute('data-res-preview'), rprevBtn.getAttribute('data-res-url'), rprevBtn.getAttribute('data-res-kind')); return; }
        var rcopy = e.target.closest('[data-res-copy]');
        if (rcopy) { copyText(rcopy.getAttribute('data-res-copy')); return; }
        var rdel = e.target.closest('[data-res-del]');
        if (rdel) { deleteResources([rdel.getAttribute('data-res-del')]); return; }
        var rcheck = e.target.closest('[data-lib-check]');
        if (rcheck) {
          var rk = rcheck.getAttribute('data-lib-check');
          if (rcheck.checked) state.librarySelected.add(rk); else state.librarySelected.delete(rk);
          renderMedia(); return;
        }
        if (e.target.closest('#btn-lib-move')) { openResourceMove(); return; }
        if (e.target.closest('#btn-lib-delete')) { deleteResources(Array.from(state.librarySelected)); return; }
        if (e.target.closest('#btn-lib-clear')) { state.librarySelected.clear(); renderMedia(); return; }
        if (e.target.closest('.res-check')) return;
        if (e.target.closest('button, input, label')) return;
        var rcard = e.target.closest('.resource-card, .resource-row');
        if (rcard) { openResourcePreview(rcard.getAttribute('data-res-key'), rcard.getAttribute('data-res-url'), rcard.getAttribute('data-res-kind')); return; }
        return;
      }
      var del = e.target.closest('[data-del]');
      if (del) { deleteMedia(del.getAttribute('data-del')); return; }
      var up = e.target.closest('#btn-media-upload');
      if (up) { $('#file-image').click(); return; }
      var card = e.target.closest('.media-card');
      if (card) { copyText(card.getAttribute('data-url')); return; }
      var check = e.target.closest('[data-check]');
      if (check) {
        var p = check.getAttribute('data-check');
        if (check.checked) state.selected.add(p); else state.selected.delete(p);
        updateSelectBar(); return;
      }
      var doc = e.target.closest('[data-path]');
      if (!doc) return;
      var path = doc.getAttribute('data-path');
      if (state.selecting) {
        if (state.selected.has(path)) state.selected.delete(path); else state.selected.add(path);
        renderList(); return;
      }
      openDoc(path);
    });
    $('#landing-recent').addEventListener('click', function (e) {
      var b = e.target.closest('[data-path]'); if (b) openDoc(b.getAttribute('data-path'));
    });
    $('#btn-back').addEventListener('click', closeEditor);
    $('#ed-title').addEventListener('input', function () {
      autosizeTitle();
      if (!state.current) return;
      state.current.title = this.value;
      setDirty(true);
    });
    $('#ed-title').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (state.mode === 'markdown' || !state.tinymce) mdFocus(); else { try { state.tinymce.focus(); } catch (err) {} } }
    });
    $$('#mode-switch button').forEach(function (b) { b.addEventListener('click', function () { applyEditorMode(b.getAttribute('data-mode')); }); });
    $('#btn-save').addEventListener('click', function () { saveDoc(false); });
    $('#btn-preview').addEventListener('click', openPreview);
    $('#btn-check-close').addEventListener('click', function () { $('#dlg-check').close(); });
    $('#btn-check-cancel').addEventListener('click', function () { $('#dlg-check').close(); });
    $('#btn-check-publish').addEventListener('click', function () { $('#dlg-check').close(); saveDoc(true); });
    $('#btn-publish').addEventListener('click', function () { saveDoc(true); });
    $('#btn-meta').addEventListener('click', openMeta);
    $('#chip-folder').addEventListener('click', openMeta);
    $('#chip-date').addEventListener('click', openMeta);
    $('#btn-more').addEventListener('click', function () {
      if (!state.current) return;
      showMenu(this, [
        { label: '保存  Ctrl/⌘+S', action: function () { saveDoc(false); } },
        { label: '格式与插入面板', action: openFormatSheet },
        { label: '画板 / 手绘', action: function () { rememberRichSelection(); openWhiteboard(); } },
        { label: '3D 场景 / 数字孪生', action: function () { rememberRichSelection(); openScene3d(); } },
        { label: '表格行列编辑', action: function () { openTableTools(); } },
        { label: '发布前检查', action: openPreflight },
        { label: state.mode === 'markdown' ? '切换到富文本' : '切换到 Markdown', action: function () { applyEditorMode(state.mode === 'markdown' ? 'wysiwyg' : 'markdown'); } },
        { label: '下载 Markdown', action: downloadCurrent },
        { label: '复制 Markdown', action: copyCurrentMarkdown },
        { label: '导出单文件 HTML', action: exportCurrentHtml },
        { label: '创建副本', action: duplicateDoc },
        { label: '历史版本', action: openHistory },
        { label: state.current.draft ? '发布到博客' : '转为草稿', action: toggleDraft },
        { label: (state.current.fm && state.current.fm.starred) ? '取消收藏' : '收藏文章', action: toggleStar },
        { label: $('#app').classList.contains('focus-mode') ? '退出专注模式' : '专注模式', action: function () { toggleFocus(); } },
        { label: '打印 / 导出 PDF', action: printDoc },
        { label: '在站点打开', action: function () { window.open(articleUrl(state.current), '_blank', 'noopener'); } },
        { label: '复制文章链接', action: function () { copyText(articleUrl(state.current)); } },
        { sep: true },
        { label: '删除文章', danger: true, action: function () { deleteDocs([state.current.path]); } }
      ]);
    });
    if ($('#btn-focus-editor')) $('#btn-focus-editor').addEventListener('click', function () { toggleFocus(); });
    $('#btn-scroll-down').addEventListener('click', function () {
      if (state.tinymce) { try { state.tinymce.getWin().scrollBy({ top: Math.round(state.tinymce.getWin().innerHeight * 0.8), behavior: scrollBehavior() }); } catch (e) {} }
      var md = $('#md-input'); if (md) md.scrollTop += 500;
    });
    $('#btn-back-top').addEventListener('click', function () {
      if (state.tinymce) { try { state.tinymce.getWin().scrollTo({ top: 0, behavior: scrollBehavior() }); } catch (e) {} }
      if ($('#md-input')) $('#md-input').scrollTop = 0;
      window.scrollTo({ top: 0, behavior: scrollBehavior() });
    });
    $('#btn-outline-toggle').addEventListener('click', function () {
      state.outlineOpen = !state.outlineOpen;
      safeStore('studio_outline', state.outlineOpen ? '1' : '0');
      $('#outline').classList.toggle('show', state.outlineOpen);
    });
    $('#btn-outline-close').addEventListener('click', function () { state.outlineOpen = false; safeStore('studio_outline', '0'); $('#outline').classList.remove('show'); });
    $('#outline-list').addEventListener('click', function (e) {
      var b = e.target.closest('[data-h]'); if (b) scrollToHeading(+b.getAttribute('data-h'));
    });
    if ($('#btn-settings')) $('#btn-settings').addEventListener('click', openSettings);
    var quickSettings = $('[data-sq-open-settings]');
    if (quickSettings) quickSettings.addEventListener('click', function () {
      var pop = document.querySelector('[data-sq-pop="all"]');
      var btn = document.querySelector('[data-sq-popbtn="all"]');
      if (pop) pop.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
      openSettings();
    });
    if ($('#btn-article-more')) $('#btn-article-more').addEventListener('click', function () { state.articleMoreOpen = !state.articleMoreOpen; renderList(); });
    $('#btn-excerpt').addEventListener('click', function () {
      state.hideExcerpt = !state.hideExcerpt;
      safeStore('studio_hide_excerpt', state.hideExcerpt ? '1' : '0');
      $('#app').classList.toggle('hide-excerpt', state.hideExcerpt);
      this.classList.toggle('active', state.hideExcerpt);
    });
    $('#btn-logout').addEventListener('click', function () { logout(true); });
    $('#btn-token-login').addEventListener('click', tokenLogin);
    if ($('#btn-ai')) $('#btn-ai').addEventListener('click', function () { $('#dlg-ai').showModal(); });
    $('#btn-ai-close').addEventListener('click', function () { $('#dlg-ai').close(); });
    $('#btn-ai-run').addEventListener('click', runAI);
    $('#btn-ai-insert').addEventListener('click', insertAIResult);
    $('#btn-cover-upload').addEventListener('click', function () { $('#file-cover').click(); });
    $('#file-cover').addEventListener('change', async function () {
      var f = this.files && this.files[0]; this.value = '';
      if (!f) return;
      try { var url = await uploadBlob(f, f.name); $('#meta-image').value = url; toast('封面上传成功'); }
      catch (e) { toast('封面上传失败：' + e.message, 'fail'); }
    });
    $('#file-image').addEventListener('change', async function () {
      var f = this.files && this.files[0]; this.value = '';
      if (!f) return;
      try {
        var url = await uploadBlob(f, f.name);
        insertImageUrl(url, f.name);
        toast('图片已上传并插入');
        if (state.view === 'media') loadMedia();
      } catch (e) { toast('上传失败：' + e.message, 'fail'); }
    });

    // 常驻编辑工具栏
    var qb = $('#ed-quickbar');
    if (qb) {
      qb.addEventListener('mousedown', function (e) {
        mdRememberSelection(); rememberRichSelection();
        if (e.target.closest('button[data-eq]')) e.preventDefault();
      });
      qb.addEventListener('touchstart', function () {
        mdRememberSelection(); rememberRichSelection();
      }, { passive: true });
      qb.addEventListener('click', function (e) {
        var b = e.target.closest('[data-eq]'); if (!b) return;
        quickAction(b.getAttribute('data-eq'));
      });
    }
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('#btn-preview-close');
      if (b) { var d = b.closest('dialog'); if (d) d.close(); }
    }, true);
    var sheetLayer = $('#ed-sheet-layer');
    if (sheetLayer) {
      sheetLayer.addEventListener('click', function (e) { if (e.target === sheetLayer) closeEdSheet(); });
      sheetLayer.addEventListener('keydown', function (e) {
        if (e.key !== 'Tab') return;
        var nodes = $$('a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])', sheetLayer).filter(function (el) { return !el.hidden && el.getClientRects().length > 0; });
        if (!nodes.length) return;
        var first = nodes[0], last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      });
      $('#ed-sheet-close').addEventListener('click', closeEdSheet);
    }
    var mediaStrip = $('#ed-media-strip');
    if (mediaStrip) mediaStrip.addEventListener('click', function (e) {
      var b = e.target.closest('[data-media-token]'); if (b) scrollMdToToken(Number(b.getAttribute('data-media-token')));
    });
    var findInputs = ['#md-find-input', '#md-replace-input'];
    findInputs.forEach(function (sel) {
      var el = $(sel); if (!el) return;
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); if (e.shiftKey) findNext(-1); else findNext(1); }
        else if (e.key === 'Escape') { e.preventDefault(); closeFindBar(); }
      });
    });
    if ($('#md-find-next')) $('#md-find-next').addEventListener('click', function () { findNext(1); });
    if ($('#md-find-prev')) $('#md-find-prev').addEventListener('click', function () { findNext(-1); });
    if ($('#md-replace-one')) $('#md-replace-one').addEventListener('click', replaceOne);
    if ($('#md-replace-all')) $('#md-replace-all').addEventListener('click', replaceAll);
    if ($('#md-find-close')) $('#md-find-close').addEventListener('click', closeFindBar);
    var eqBlock = $('#eq-block');
    if (eqBlock) {
      eqBlock.addEventListener('mousedown', function () { mdRememberSelection(); rememberRichSelection(); });
      eqBlock.addEventListener('change', function () {
        var value = this.value;
        if (state.mode === 'markdown' || !state.tinymce) {
          if (value === 'h7' || value === 'custom') { toast('7 级标题和自定义标题请切到富文本模式', 'fail'); return; }
          if (state.mdSel) mdSetSelection(state.mdSel.start, state.mdSel.end);
          mdBlockAction(value);
        } else {
          restoreRichSelection();
          if (value === 'custom') { openCustomHeadingPanel(); return; }
          if (value === 'h7') { try { state.tinymce.formatter.apply('h7'); } catch (e) {} }
          else if (value === 'pre') { insertRichCode(); return; }
          else { try { state.tinymce.execCommand('FormatBlock', false, value); } catch (e) {} }
          setDirty(true); updateWordCount(); scheduleOutline();
        }
        syncEditorQuickbar();
      });
    }
    var mdTa = $('#md-input');
    if (mdTa) {
      mdTa.addEventListener('input', mdOnInput);
      mdTa.addEventListener('select', mdRememberSelection);
      mdTa.addEventListener('click', mdRememberSelection);
      mdTa.addEventListener('keyup', mdRememberSelection);
      mdTa.addEventListener('paste', async function (e) {
        var items = Array.prototype.slice.call((e.clipboardData && e.clipboardData.items) || []);
        var img = items.filter(function (it) { return it.type && it.type.indexOf('image/') === 0; })[0];
        if (img) {
          var f = img.getAsFile(); if (!f) return;
          e.preventDefault(); mdRememberSelection();
          try { var url = await uploadBlob(f, f.name || 'paste.png'); insertImageUrl(url, '粘贴图片'); toast('图片已插入'); }
          catch (err) { toast('粘贴图片失败：' + err.message, 'fail'); }
          return;
        }
        // 从网页/富文本编辑器复制的 HTML：先净化并转换为 Markdown，避免把整段 HTML 当纯文本粘贴。
        var clipHtml = '';
        try { clipHtml = (e.clipboardData && e.clipboardData.getData) ? e.clipboardData.getData('text/html') : ''; } catch (err) {}
        if (!clipHtml || !window.TurndownService) return;
        try {
          var cleanPaste = DOMPurify.sanitize(clipHtml);
          var pasteTd = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*', strongDelimiter: '**' });
          if (window.turndownPluginGfm) pasteTd.use(turndownPluginGfm.gfm);
          pasteTd.remove(['script', 'style', 'noscript', 'iframe']);
          var converted = String(pasteTd.turndown(cleanPaste) || '').trim();
          if (!converted) return;
          e.preventDefault(); mdRememberSelection();
          var pasteRange = mdRange();
          if (pasteRange) mdReplaceRange(pasteRange.start, pasteRange.end, converted, pasteRange.start + converted.length, pasteRange.start + converted.length);
          else insertMarkdownAtCursor(converted);
          toast('已粘贴并转换为 Markdown');
        } catch (err) { /* 转换失败时保留浏览器默认粘贴行为 */ }
      });
      mdTa.addEventListener('keydown', function (e) {
        var mod = e.metaKey || e.ctrlKey;
        if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); quickAction('bold'); }
        else if (mod && e.key.toLowerCase() === 'i') { e.preventDefault(); quickAction('italic'); }
        else if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); e.stopPropagation(); openLinkDialog(); }
        else if (mod && e.shiftKey && e.key.toLowerCase() === 'p') { e.preventDefault(); toggleMdPreview(); }
        else if (mod && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); e.stopPropagation(); openFindBar(); }
        else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { if (mdContinueLine()) e.preventDefault(); }
        else if (e.key === 'Tab' && !e.isComposing) {
          e.preventDefault();
          if (e.shiftKey) { mdUnindent(); return; }
          var r = mdRange(); if (r) mdReplaceRange(r.start, r.end, '  ', r.start + 2, r.start + 2);
        }
      });
    }
    var linkForm = $('#form-link');
    if (linkForm) {
      linkForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var action = e.submitter ? e.submitter.value : 'cancel';
        if (action !== 'ok') { $('#dlg-link').close(); return; }
        insertLinkFromDialog();
      });
    }
    $$('.mobile-bar [data-tui]').forEach(function (b) { b.addEventListener('click', function () { tuiClick(b.getAttribute('data-tui')); }); });
    $$('#sheet-format [data-tui]').forEach(function (b) {
      b.addEventListener('click', function () { closeFormatSheet(); tuiClick(b.getAttribute('data-tui')); });
    });
    $('#btn-mobile-format').addEventListener('click', openFormatSheet);
    $('#sheet-close').addEventListener('click', closeFormatSheet);
    $('#btn-sheet-mode').addEventListener('click', function () { closeFormatSheet(); applyEditorMode(state.mode === 'markdown' ? 'wysiwyg' : 'markdown'); });
    $('#sheet-layer').addEventListener('click', function (e) { if (e.target === this) closeFormatSheet(); });
    var fmtSheet = $('#sheet-format');
    if (fmtSheet) fmtSheet.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      var nodes = $$('a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])', fmtSheet).filter(function (el) { return !el.hidden && el.getClientRects().length > 0; });
      if (!nodes.length) { e.preventDefault(); try { fmtSheet.focus(); } catch (err) {} return; }
      var first = nodes[0], last = nodes[nodes.length - 1];
      if (e.shiftKey && (document.activeElement === first || !fmtSheet.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !fmtSheet.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
      var fl = $('#sheet-layer');
      if (fl && !fl.hidden) { e.preventDefault(); closeFormatSheet(); return; }
      var sl = $('#ed-sheet-layer');
      if (sl && !sl.hidden) { e.preventDefault(); closeEdSheet(); }
    });
    $('#fmt-color').addEventListener('change', function () { applyTextStyle('color', this.value); });
    $('#fmt-bg').addEventListener('change', function () { applyTextStyle('bg', this.value); });
    $('#fmt-size').addEventListener('change', function () { if (this.value) applyTextStyle('size', this.value); });
    $('#btn-media-insert').addEventListener('click', function () { closeFormatSheet(); openMediaPicker('insert'); });
    $('#btn-mobile-image').addEventListener('click', function () { openMediaPicker('insert'); });
    $('#btn-file-insert').addEventListener('click', function () { closeFormatSheet(); $('#file-attach').click(); });
    $('#btn-code-insert').addEventListener('click', insertCodeBlock);
    $('#btn-apply-block').addEventListener('click', function () { applyBlockType($('#fmt-block').value); closeFormatSheet(); });
    $('#btn-add-block').addEventListener('click', addBlockType);
    $$('#sheet-format [data-adv]').forEach(function (b) { b.addEventListener('click', function () { closeFormatSheet(); advClick(b.getAttribute('data-adv')); }); });
    $$('#sheet-format [data-table-cmd]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!state.tinymce) { toast('切到富文本模式后再编辑表格', 'fail'); return; }
        try { state.tinymce.execCommand(b.getAttribute('data-table-cmd')); } catch (e) { toast('表格操作失败', 'fail'); }
        closeFormatSheet(); setDirty(true);
      });
    });
    $('#fmt-code-theme').addEventListener('change', function () { applyCodeSettings('code_theme', this.value); });
    $('#fmt-code-wrap').addEventListener('change', function () { applyCodeSettings('code_wrap', this.value); });
    $('#btn-sheet-meta').addEventListener('click', function () { closeFormatSheet(); openMeta(); });
    $('#btn-cover-media').addEventListener('click', function () { openMediaPicker('cover'); });
    $('#media-picker-grid').addEventListener('click', function (e) {
      var card = e.target.closest('.media-card.pick'); if (card) pickMediaCard(card);
    });
    $('#btn-media-picker-close').addEventListener('click', function () { $('#dlg-media-picker').close(); });
    $('#btn-picker-upload').addEventListener('click', function () { $('#file-picker-upload').click(); });
    $('#btn-picker-camera').addEventListener('click', function () { $('#file-camera').click(); });
    $('#file-picker-upload').addEventListener('change', async function () {
      var f = this.files && this.files[0]; this.value = '';
      if (!f) return;
      try {
        var url = await uploadBlob(f, f.name);
        if (state.mediaPickerKind === 'video' || state.mediaPickerKind === 'audio') { insertRichMedia(url, state.mediaPickerKind, f.name); $('#dlg-media-picker').close(); }
        else applyPickedImage(url, f.name);
      } catch (e) { toast('上传失败：' + e.message, 'fail'); }
    });
    $('#file-camera').addEventListener('change', async function () {
      var f = this.files && this.files[0]; this.value = '';
      if (!f) return;
      try { var url = await uploadBlob(f, f.name); applyPickedImage(url, f.name); } catch (e) { toast('上传失败：' + e.message, 'fail'); }
    });
    $('#file-attach').addEventListener('change', async function () {
      var f = this.files && this.files[0]; this.value = '';
      if (!f) return;
      try {
        var url = await uploadBlob(f, f.name);
        if (f.type.indexOf('image/') === 0) insertImageUrl(url, f.name); else insertFileLink(url, f.name);
        toast('已插入');
      } catch (e) { toast('上传失败：' + e.message, 'fail'); }
    });
    $('#form-table').addEventListener('submit', function (e) {
      e.preventDefault();
      var action = e.submitter ? e.submitter.value : 'cancel';
      $('#dlg-table').close();
      if (action === 'ok') {
        var matrix = parseTableData($('#table-data') ? $('#table-data').value : '');
        if (matrix.length) insertTable(matrix.length, matrix[0].length, $('#table-header').checked, matrix);
        else insertTable(parseInt($('#table-rows').value, 10) || 2, parseInt($('#table-cols').value, 10) || 2, $('#table-header').checked);
        if ($('#table-data')) $('#table-data').value = '';
      }
    });
    $('#btn-table-custom').addEventListener('click', function () { closeFormatSheet(); openInsertTable(); });

    $('#chip-restore').addEventListener('click', function () {
      if (!state.current) return;
      var auto = hasAutosave(state.current.path);
      if (auto) { setEditorMarkdown(auto.body || ''); $('#ed-title').value = auto.title || state.current.title; toast('已恢复未保存内容'); this.hidden = true; }
      else { this.hidden = true; toast('本机恢复点已不存在', 'fail'); }
    });

    // dialogs
    ['#new-title', '#new-folder', '#new-draft'].forEach(function (sel) {
      var el = $(sel); if (!el) return;
      el.addEventListener(sel === '#new-title' ? 'input' : 'change', updateNewPath);
    });
    $('#form-new').addEventListener('submit', async function (e) {
      e.preventDefault();
      var action = e.submitter ? e.submitter.value : 'cancel';
      if (action !== 'create') { $('#dlg-new').close(); return; }
      if (this.getAttribute('data-busy') === '1') return;
      var title = $('#new-title').value.trim();
      if (!title) { toast('请填写标题', 'fail'); return; }
      var folder = $('#new-folder').value, tpl = $('#new-template').value, draft = $('#new-draft').checked;
      var opts = { categories: $('#new-categories').value, tags: $('#new-tags').value, mode: $('#new-mode').value };
      this.setAttribute('data-busy', '1');
      var submitButtons = this.querySelectorAll('button[type="submit"]');
      submitButtons.forEach(function (b) { b.disabled = true; });
      try {
        await createDoc(title, folder, tpl, draft, opts);
        $('#dlg-new').close();
      } catch (err) { toast('创建失败：' + err.message, 'fail'); }
      finally {
        this.setAttribute('data-busy', '0');
        submitButtons.forEach(function (b) { b.disabled = false; });
      }
    });
    document.addEventListener('error', function (e) {
      var img = e.target;
      if (!img || img.tagName !== 'IMG') return;
      if (!img.closest || !img.closest('.resource-card, .media-card, .media-grid, #media-picker-grid')) return;
      img.style.display = 'none';
      if (img.parentNode && img.parentNode.classList) img.parentNode.classList.add('no-preview');
    }, true);
    $('#form-meta').addEventListener('submit', async function (e) {
      e.preventDefault();
      var action = e.submitter ? e.submitter.value : 'cancel';
      var targetFolder = $('#meta-folder').value;
      $('#dlg-meta').close();
      if (action !== 'save') return;
      if (state.current && state.current.fmError) {
        toast('文档 front matter 解析失败，已阻止修改元数据以避免覆盖原 YAML，请先修复格式', 'fail');
        return;
      }
      var oldFolder = state.current ? state.current.folder : 'root';
      applyMetaForm();
      var saved = await saveDoc(false);
      if (!saved) return;
      if (state.current && targetFolder !== oldFolder) {
        var moveResult = await moveDocs([state.current.path], targetFolder);
        if (moveResult === false && state.current) state.current.folder = oldFolder;
      }
    });
    $('#form-move').addEventListener('submit', function (e) {
      e.preventDefault();
      var action = e.submitter ? e.submitter.value : 'cancel';
      $('#dlg-move').close();
      if (action === 'move') moveDocs(state.movePaths || [], $('#move-folder').value).catch(function (err) { toast('移动失败：' + err.message, 'fail'); });
    });
    $('#form-settings').addEventListener('submit', async function (e) {
      e.preventDefault();
      var form = this;
      if (form.getAttribute('data-busy') === '1') return;
      if (!e.submitter || e.submitter.value !== 'save') {
        $('#dlg-settings').close();
        return;
      }
      var settingBtns = form.querySelectorAll('button[type="submit"]');
      form.setAttribute('data-busy', '1');
      Array.prototype.forEach.call(settingBtns, function (b) { b.disabled = true; });
      try {
        var gh = $('#set-gh-token').value.trim();
        if (gh) {
          if (!/^(gh[pousr]_[A-Za-z0-9_]{10,}|github_pat_[A-Za-z0-9_]{20,})$/.test(gh)) {
            toast('Token 格式不正确（需要 ghp_ / gho_ / github_pat_ 等 GitHub Token）', 'fail');
            return;
          }
          try {
            await importGithubToken(gh);
            if (!(await verifySession())) { toast('登录 Cookie 未保存，请允许第三方 Cookie 或改用 pages.dev 域名', 'fail'); return; }
            $('#set-gh-token').value = '';
            toast('GitHub Token 已由服务端加密保存');
          } catch (err) {
            toast('Token 无效或没有仓库权限', 'fail');
            return;
          }
        }
        // 留空表示保持当前登录（不把 Token 写回页面/本地存储）；退出登录仍使用侧栏「退出」按钮。
        applyTheme($('#set-theme').value);
        var ds = Number($('#set-default-size').value), dl = Number($('#set-default-leading').value), dw = Number($('#set-default-width').value);
        if (!(ds >= 10 && ds <= 40) || !(dl >= 1.2 && dl <= 3) || !(dw >= 480 && dw <= 1400)) {
          toast('默认排版范围：字号 10–40、行距 1.2–3、宽度 480–1400', 'fail');
          return;
        }
        safeStore('studio_default_size', String(Math.round(ds)));
        safeStore('studio_default_leading', String(Math.round(dl * 100) / 100));
        safeStore('studio_default_width', String(Math.round(dw)));
        if (state.current) { try { applyTypo(state.current.fm); } catch (e) {} }
        var bt = $('#set-blog-theme') ? $('#set-blog-theme').value : '';
        Promise.resolve(state.siteThemePromise || null).then(function () {
          if (bt && state.siteDefaultTheme && bt !== state.siteDefaultTheme) saveBlogDefaultTheme(bt);
        });
        $('#dlg-settings').close();
      } finally {
        form.setAttribute('data-busy', '0');
        Array.prototype.forEach.call(settingBtns, function (b) { b.disabled = false; });
      }
    });
    $('#btn-preview-close').addEventListener('click', function () { $('#dlg-preview').close(); });
    if ($('#btn-preview-zoom-in')) $('#btn-preview-zoom-in').addEventListener('click', function () { setPreviewZoom(state.previewZoom + 0.1); });
    if ($('#btn-preview-zoom-out')) $('#btn-preview-zoom-out').addEventListener('click', function () { setPreviewZoom(state.previewZoom - 0.1); });
    if ($('#btn-preview-full')) $('#btn-preview-full').addEventListener('click', function () { togglePreviewFullscreen(); });
    if ($('#btn-preview-edit')) $('#btn-preview-edit').addEventListener('click', function () {
      $('#dlg-preview').close();
      if (state.mode === 'markdown' || !state.tinymce) mdFocus(); else { try { state.tinymce.focus(); } catch (e) {} }
    });
    $('#dlg-preview').addEventListener('close', function () {
      this.classList.remove('preview-fullscreen');
      var b = $('#btn-preview-full'); if (b) { b.textContent = '全屏'; b.setAttribute('aria-pressed', 'false'); }
    });
    $('#btn-history-close').addEventListener('click', function () { $('#dlg-history').close(); });
    $('#history-list').addEventListener('click', function (e) {
      var b = e.target.closest('[data-sha]'); if (b) restoreVersion(b.getAttribute('data-sha'));
    });
    $('#btn-folder').addEventListener('click', function () { openFolderDialog('article'); });
    $('#btn-folder-create').addEventListener('click', createFolderFromDialog);
    $('#btn-resource-move').addEventListener('click', function () { var target = $('#resource-move-folder').value; var keys = state.moveResourceKeys || []; $('#dlg-resource-move').close(); if (keys.length) moveResources(keys, target); });
    $('#folder-name').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); createFolderFromDialog(); } });
    $('#btn-new-mobile').addEventListener('click', function () { openNew(); });
    window.addEventListener('resize', debounce(function () {
      positionChatNav();
      if (state.tinymce && $('#editorPane').offsetParent) {
        try { state.tinymce.theme.resizeTo(null, editorHostHeight()); } catch (e) {}
      }
    }, 200));
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.ai-more')) $$('.ai-more[open]').forEach(function (d) { d.open = false; });
    });
    document.addEventListener('keydown', function (e) {
      var mod = e.metaKey || e.ctrlKey;
      var tag = (e.target && e.target.tagName || '').toLowerCase();
      var typing = /input|textarea|select/.test(tag) || (e.target && e.target.isContentEditable);
      if (mod && e.key.toLowerCase() === 's') {
        if (state.current && $('#editorPane').offsetParent && !document.querySelector('dialog[open]')) { e.preventDefault(); saveDoc(false); }
      }
      else if (mod && e.key.toLowerCase() === 'k') {
        if (state.current && $('#app').getAttribute('data-pane') === 'editor' && !document.querySelector('dialog[open]')) { e.preventDefault(); openLinkDialog(); }
        else { e.preventDefault(); $('#q').focus(); }
      }
      else if (mod && e.shiftKey && e.key.toLowerCase() === 'p') {
        if (state.current && $('#editorPane').offsetParent && !document.querySelector('dialog[open]')) { e.preventDefault(); openPreview(); }
      }
      else if (mod && e.shiftKey && e.key.toLowerCase() === 'f') {
        if (state.current && $('#editorPane').offsetParent && !document.querySelector('dialog[open]')) { e.preventDefault(); openFindBar(); }
      }
      else if (e.key === 'Escape') {
        var sheet = $('#ed-sheet-layer');
        if (sheet && !sheet.hidden) { e.preventDefault(); closeEdSheet(); return; }
        if (document.querySelector('dialog[open]')) return; // 原生 dialog 自己处理 Esc
        var findBar = $('#md-findbar');
        if (findBar && !findBar.hidden) { e.preventDefault(); closeFindBar(); return; }
        if (document.body.classList.contains('chat-fullscreen')) { e.preventDefault(); toggleChatFullscreen(false); return; }
        if ($('#app').classList.contains('focus-mode')) { e.preventDefault(); toggleFocus(false); return; }
        if (typing) return; // 输入框/可编辑区内的 Esc 不改变全局布局状态
        closeSidebar();
      }
      else if (!mod && !typing && !document.querySelector('dialog[open]') && e.key.toLowerCase() === 'n') { e.preventDefault(); openNew(); }
    });
  }


  // ---------- page views: home / projects / management ----------
  function tagStats() {
    var map = Object.create(null);
    state.docs.forEach(function (d) { if (d.draft) return; (d.tags || []).forEach(function (t) { map[t] = (map[t] || 0) + 1; }); });
    return Object.keys(map).sort(function (a, b) { return map[b] - map[a]; }).map(function (t) { return { name: t, count: map[t] }; });
  }
  var REFRESH_KEY = 'studio_refresh_config_v1';
  function refreshInit() {
    var cfg = null;
    try { cfg = JSON.parse(localStorage.getItem(REFRESH_KEY) || 'null'); } catch (e) {}
    var intervals = cfg && Array.isArray(cfg.intervals) ? cfg.intervals.map(Number).filter(function (x) { return x >= 1 && x <= 86400; }) : [];
    intervals = Array.from(new Set(intervals.length ? intervals : [10, 30, 60, 300])).sort(function (a, b) { return a - b; });
    var def = cfg && Number(cfg.defaultSec) > 0 && intervals.indexOf(Number(cfg.defaultSec)) >= 0 ? Number(cfg.defaultSec) : intervals[Math.min(1, intervals.length - 1)];
    state.refresh = {
      intervals: intervals, defaultSec: def,
      enabled: cfg ? cfg.enabled !== false : true,
      pageSecs: cfg && cfg.pageSecs && typeof cfg.pageSecs === 'object' ? cfg.pageSecs : {},
      timer: null, lastAt: 0, busy: false
    };
    refreshSchedule();
  }
  function refreshSaveConfig() { try { safeStore(REFRESH_KEY, JSON.stringify({ intervals: state.refresh.intervals, defaultSec: state.refresh.defaultSec, enabled: state.refresh.enabled, pageSecs: state.refresh.pageSecs })); } catch (e) {} }
  function refreshPageSec(view) {
    if (!state.refresh || !state.refresh.enabled) return 0;
    var pageSecs = state.refresh.pageSecs || {};
    if (Object.prototype.hasOwnProperty.call(pageSecs, view)) return Number(pageSecs[view]) || 0;
    return Number(state.refresh.defaultSec) || 0;
  }
  function refreshSchedule() {
    if (!state.refresh) return;
    clearInterval(state.refresh.timer);
    state.refresh.timer = null;
    var sec = refreshPageSec(state.view);
    if (sec > 0) state.refresh.timer = setInterval(function () { refreshNow(true); }, sec * 1000);
    refreshUpdateUi();
  }
  function refreshUpdateUi() {
    if (!state.refresh) return;
    var sec = refreshPageSec(state.view);
    var top = $('#btn-refresh'); if (top) top.title = '刷新当前页面' + (sec ? ' · 自动 ' + sec + ' 秒' : '');
    $$('[data-refresh-status]').forEach(function (el) { el.textContent = sec > 0 ? '自动 ' + sec + 's' : '自动刷新关闭'; });
  }
  function refreshCapture() {
    var cap = { scrolls: {}, forms: [], focusId: '', selStart: 0, selEnd: 0, details: [], winY: 0 };
    try { cap.winY = window.scrollY || 0; } catch (e) {}
    var sels = ['#pagePane', '#page-chat-log', '#chat-side .ai-side-list', '#hist-results-scroll', '.ai-hist-results', '.ai-hist-side', '.ai-hist-side-panel', '.ai-trash-list', '#doc-list', '.media-grid', '#article-dir-tree', '.sidebar-scroll'];
    sels.forEach(function (sel) { var el = document.querySelector(sel); if (el) cap.scrolls[sel] = el.scrollTop; });
    var pane = $('#pagePane');
    if (pane) {
      pane.querySelectorAll('input,textarea,select').forEach(function (el) {
        if (!el.id) return;
        cap.forms.push({ id: el.id, value: el.value, checked: !!el.checked });
      });
      pane.querySelectorAll('details').forEach(function (d, i) { if (d.open) cap.details.push(i); });
    }
    var a = document.activeElement;
    if (a && a.id && pane && pane.contains(a)) {
      cap.focusId = a.id;
      try { cap.selStart = a.selectionStart || 0; cap.selEnd = a.selectionEnd || 0; } catch (e) {}
    }
    return cap;
  }
  function refreshRestore(cap) {
    if (!cap) return;
    setTimeout(function () {
      Object.keys(cap.scrolls || {}).forEach(function (sel) { var el = document.querySelector(sel); if (el) el.scrollTop = cap.scrolls[sel]; });
      (cap.forms || []).forEach(function (f) { var el = document.getElementById(f.id); if (!el) return; if (el.type === 'checkbox' || el.type === 'radio') el.checked = f.checked; else if (el.tagName === 'SELECT') { var ok = Array.prototype.some.call(el.options, function (o) { return o.value === f.value; }); if (ok) el.value = f.value; } else if (el.value !== f.value) el.value = f.value; });
      var pane = $('#pagePane');
      if (pane) pane.querySelectorAll('details').forEach(function (d, i) { if (cap.details.indexOf(i) >= 0) d.open = true; });
      if (cap.focusId) { var f = document.getElementById(cap.focusId); if (f && f.focus) { try { f.focus({ preventScroll: true }); if (f.setSelectionRange && cap.selStart != null) f.setSelectionRange(cap.selStart, cap.selEnd); } catch (e) {} } }
      try { if (cap.winY) window.scrollTo(0, cap.winY); } catch (e) {}
      refreshUpdateUi();
    }, 80);
  }
  function refreshShouldSkip() {
    if (document.hidden) return true;
    if (document.querySelector('dialog[open]')) return true;
    if (document.querySelector('.a-modal-back, .ai-pf-backdrop, .ed-sheet-layer:not([hidden]), .sheet-layer:not([hidden]), .code-more-pop, .code-dd-menu, .menu-pop')) return true;
    var a = document.activeElement;
    if (a && (a.matches && a.matches('input,textarea,select') || a.isContentEditable)) return true;
    if (state.view === 'ai-chat') {
      if (state.aiStream) return true;
      var inp = $('#page-chat-input'); if (inp && String(inp.value || '').trim()) return true;
    }
    return false;
  }
  function refreshFetchLatest() {
    var view = state.view;
    if (view === 'ai-chat' || view === 'ai-history' || view === 'ai-trash') {
      return aiFetch('/sync/state').then(function (r) { return r.json(); }).then(function (d) { if (d.ok && d.state) { state.softRefreshActive = true; try { chatApplyRemote(d.state); } finally { state.softRefreshActive = false; } } }).catch(function () {});
    }
    if (view === 'ai-config') {
      return Promise.all([loadAIConfig().catch(function () {}), chatLoadBackupConfig().catch(function () {})]);
    }
    return Promise.resolve();
  }
  function refreshRenderCurrent() {
    var view = state.view;
    if (isPageView(view)) renderPage(view);
    else if (view === 'media') renderMedia();
    else renderList();
  }
  var refreshProgressValue = 0;
  var refreshCreepTimer = null;
  function refreshStopCreep() {
    if (refreshCreepTimer) { clearInterval(refreshCreepTimer); refreshCreepTimer = null; }
  }
  function refreshSetProgress(p) {
    p = Math.max(0, Math.min(100, Math.round(p)));
    if (p === 0) { refreshProgressValue = 0; refreshStopCreep(); }
    else {
      if (p < refreshProgressValue) p = refreshProgressValue;
      refreshProgressValue = p;
      if (p >= 100) refreshStopCreep();
    }
    var top = $('#btn-refresh');
    if (top) top.style.setProperty('--refresh-progress', String(p));
  }
  function refreshSetBusy(busy) {
    var top = $('#btn-refresh');
    if (!top) return;
    top.classList.toggle('is-refreshing', !!busy);
    if (busy) top.setAttribute('aria-busy', 'true');
    else top.removeAttribute('aria-busy');
    if (busy) {
      refreshSetProgress(6);
      refreshStopCreep();
      refreshCreepTimer = setInterval(function () {
        if (!top.classList.contains('is-refreshing') || refreshProgressValue >= 82) return;
        refreshSetProgress(refreshProgressValue + Math.max(0.8, (82 - refreshProgressValue) * 0.1));
      }, 110);
    } else {
      refreshStopCreep();
      refreshSetProgress(0);
    }
  }
  function refreshNow(auto) {
    if (!state.refresh || (!state.authenticated && state.view !== 'admin')) return;
    if (state.refresh.busy) return; // 防重入：上一次刷新还没结束
    if (document.querySelector('dialog[open], .a-modal-back, .ai-pf-backdrop, .ed-sheet-layer:not([hidden]), .sheet-layer:not([hidden])')) {
      if (!auto) toast('请先关闭当前弹窗或面板再刷新');
      return;
    }
    var editor = $('#editorPane');
    if (editor && !editor.hidden) { if (!auto) toast('编辑器打开时不执行后台刷新，避免丢失未保存内容'); return; }
    if (auto && refreshShouldSkip()) return;
    if (auto && state.loading) return; // 自动刷新不与正在进行的加载抢状态
    var view = state.view, cap = refreshCapture();
    var startedAt = Date.now();
    var minVisible = 360; // 转圈至少可见约 360ms，避免请求太快时闪一下就消失
    state.refresh.busy = true;
    state.refresh.lastAt = startedAt;
    refreshSetBusy(true);
    refreshUpdateUi();
    var extra = Promise.resolve();
    var ai = view.indexOf('ai-') === 0;
    // 自动与手动刷新都重取当前视图数据；自动刷新遇到编辑器打开/正在输入/弹窗/聊天流式时由 refreshShouldSkip 跳过。
    if (!ai && view !== 'admin') {
      if (view === 'media') extra = loadMedia();
      else extra = loadAll();
    } else if (view === 'admin' && window.StudioAdmin && typeof StudioAdmin.refresh === 'function') {
      // 后台页面刷新时重新拉取当前管理视图数据，保持路由/筛选/分页不变
      extra = StudioAdmin.refresh();
    }
    var firstStage = refreshFetchLatest().then(function () {
      refreshSetProgress(56);
      if (ai) refreshSetProgress(84);
    });
    var secondStage = extra.then(function () { if (!ai) refreshSetProgress(84); });
    if (view === 'admin') refreshSetProgress(56);
    var finish = function () {
      state.refresh.busy = false;
      refreshSetBusy(false);
      refreshUpdateUi();
    };
    var done = function () {
      var remain = minVisible - (Date.now() - startedAt);
      if (remain > 0) setTimeout(finish, remain);
      else finish();
    };
    Promise.all([firstStage, secondStage]).then(function () {
      refreshSetProgress(92);
      if (state.view !== view) return;
      if (view !== 'admin') refreshRenderCurrent();
      refreshRestore(cap);
      refreshSetProgress(100);
    }, function () {
      if (state.view === view) { if (view !== 'admin') refreshRenderCurrent(); refreshRestore(cap); }
    }).then(done, done);
  }
  function pageHead(title, sub) {
    return '<div class="home-hero"><div><h1>' + esc(title) + '</h1><p>' + esc(sub || '') + '</p></div><div class="home-actions" id="page-actions"></div></div>';
  }
  function ensureMediaForPage(cb) {
    // 防重入：cb 会再次 renderHome，若媒体为空/无上传令牌时仍允许进入会无限递归（栈溢出）。
    if (state.mediaLoaded) return;
    if (state.mediaPromise) { state.mediaPromise.then(function () { cb && cb(); }); return; }
    state.mediaLoaded = true;
    state.mediaLoadError = false;
    state.mediaPromise = fetch(noCacheUrl(MEDIA + '/list?limit=1000'), { headers: mediaAuthHeaders(), cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('http_' + r.status);
      return r.json();
    }).then(function (d) {
      state.media = d.objects || []; state.mediaPromise = null; cb && cb();
    }).catch(function () {
      state.mediaLoadError = true; state.mediaPromise = null; cb && cb();
    });
  }
  function readCustomProjects() {
    try {
      var arr = JSON.parse(localStorage.getItem('studio_projects_custom') || '[]');
      if (!Array.isArray(arr)) return [];
      return arr.map(function (p) {
        if (!p || typeof p !== 'object') return null;
        var name = String(p.name || p.full_name || '').trim(); var url = safeExternalUrl(p.html_url);
        if (!name || !url) return null;
        return { name: name, full_name: p.full_name || name, html_url: url, language: String(p.language || '项目'), description: String(p.description || ''), custom: true };
      }).filter(Boolean);
    } catch (e) { return []; }
  }
  function mergeProjects(list) {
    var out = Array.isArray(list) ? list.map(function (p) { return Object.assign({}, p, { custom: false }); }) : [];
    var seen = {}; out.forEach(function (p) { if (p && p.html_url) seen[safeExternalUrl(p.html_url) || p.html_url] = true; });
    readCustomProjects().forEach(function (p) { if (!seen[p.html_url]) { seen[p.html_url] = true; out.push(p); } });
    return out;
  }
  function ensureProjects(cb) {
    if (state.projects) return;
    if (state.projectsPromise) { state.projectsPromise.then(function () { cb && cb(); }); return; }
    state.projectsPromise = getFile('_data/projects.json').then(function (f) {
      try { state.projects = mergeProjects(JSON.parse(f.text) || []); } catch (e) { state.projects = mergeProjects([]); }
      state.projectsLoadError = false; state.projectsPromise = null;
      cb && cb();
    }).catch(function () { state.projects = mergeProjects([]); state.projectsLoadError = true; state.projectsPromise = null; cb && cb(); });
  }
  function creationMap() {
    var map = {};
    function add(day, n) { if (!day) return; map[day] = (map[day] || 0) + (n || 1); }
    state.docs.forEach(function (d) { add(String(d.date || '').slice(0, 10)); });
    state.media.forEach(function (o) {
      if (!o.uploaded) return;
      var dt = new Date(o.uploaded);
      add(isNaN(dt.getTime()) ? String(o.uploaded).slice(0, 10) : fmtDate(dt));
    });
    return map;
  }
  function heatmapHtml(map) {
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var start = new Date(today); start.setDate(start.getDate() - 364);
    var cells = [], max = 1;
    for (var i = 0; i < 365; i++) {
      var d = new Date(start); d.setDate(start.getDate() + i);
      var key = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
      var n = map[key] || 0; max = Math.max(max, n);
      var lv = n === 0 ? '' : n <= max * .25 ? 'l1' : n <= max * .5 ? 'l2' : n <= max * .75 ? 'l3' : 'l4';
      cells.push('<i class="' + lv + '" title="' + key + ' · ' + n + ' 次"></i>');
    }
    var months = ['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月'];
    return '<div class="home-heat">' + cells.join('') + '</div><div class="home-months">' + months.map(function (m) { return '<span style="flex:1">' + m + '</span>'; }).join('') + '</div>';
  }
  function monthlyCounts() {
    var map = {};
    state.docs.forEach(function (d) { var m = String(d.date || '').slice(0, 7); if (m) map[m] = (map[m] || 0) + 1; });
    var out = [], now = new Date();
    for (var i = 11; i >= 0; i--) { var d = new Date(now.getFullYear(), now.getMonth() - i, 1); var key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); out.push({ label: (d.getMonth() + 1) + '月', count: map[key] || 0 }); }
    return out;
  }
  function chartHtml(months, type) {
    if (type === 'line') {
      var max = Math.max.apply(null, months.map(function (m) { return m.count; }).concat([1]));
      var pts = months.map(function (m, i) { var x = 24 + i * (552 / 11); var y = 120 - (m.count / max) * 96; return x.toFixed(1) + ',' + y.toFixed(1); }).join(' ');
      return '<svg viewBox="0 0 600 145" style="width:100%;height:120px"><polyline fill="none" style="stroke:var(--accent)" stroke-width="2.5" points="' + pts + '"/><line x1="20" y1="120" x2="580" y2="120" style="stroke:var(--line)"/>' + months.map(function (m, i) { var x = 24 + i * (552 / 11); var y = 120 - (m.count / max) * 96; return '<circle cx="' + x + '" cy="' + y + '" r="3" style="fill:var(--accent)"/><text x="' + x + '" y="140" font-size="9" style="fill:var(--faint)" text-anchor="middle">' + m.label + '</text>'; }).join('') + '</svg>';
    }
    var maxM = Math.max.apply(null, months.map(function (x) { return x.count; }).concat([1]));
    return '<div class="home-bars">' + months.map(function (m) { return '<div class="home-bar" title="' + m.count + ' 篇"><i style="height:' + Math.max(3, Math.round(m.count / maxM * 100)) + '%"></i><span>' + m.label + '</span></div>'; }).join('') + '</div>';
  }
  function renderHome() {
    var pane = $('#pagePane');
    var pub = state.docs.filter(function (d) { return !d.draft; });
    var drafts = state.docs.filter(function (d) { return d.draft; });
    var words = pub.reduce(function (n, d) { return n + (d.words || 0); }, 0);
    var favs = state.docs.filter(function (d) { return d.fm && d.fm.starred; });
    var map = creationMap();
    var totalCreate = Object.keys(map).reduce(function (n, k) { return n + map[k]; }, 0);
    var months = monthlyCounts(); var maxM = Math.max.apply(null, months.map(function (x) { return x.count; }).concat([1]));
    var recent = pub.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }).slice(0, 6);
    var imgs = state.media.filter(function (o) { return /\.(png|jpe?g|gif|webp|avif|svg)(\?|$)/i.test(o.key || ''); }).slice(0, 8);
    var projects = (state.projects || []).slice(0, 4);
    var html = '<div class="home">' + pageHead('创作中枢', '文章、项目、资源与创作指数的集中呈现') +
      '<div class="home-actions home-actions-lead"><button class="btn primary" data-home-new type="button">＋ 新建文章</button><button class="btn ghost" data-home-media type="button">上传资源</button><button class="btn ghost" data-home-import type="button">导入 Markdown</button><button class="btn ghost" data-home-ai type="button">AI 助手</button></div>' +
      '<div class="home-stats"><div class="home-stat"><b>' + pub.length + '</b><span>文章作品</span></div><div class="home-stat"><b>' + Math.round(words / 1000) + 'k</b><span>累计字数</span></div><div class="home-stat"><b>' + state.media.length + '</b><span>媒体资源</span></div><div class="home-stat"><b>' + totalCreate + '</b><span>过去一年创作</span></div></div>' +
      '<div class="home-grid">' +
      '<div class="home-card home-card-full"><h2>创作指数</h2><div class="sub">过去 365 天文章与资源上传记录 · 当前 ' + totalCreate + ' 次</div>' + heatmapHtml(map) + '</div>' +
      '<div class="home-card"><h2>最近文章</h2><div class="sub">按发布时间</div><div class="home-list">' + (recent.length ? recent.map(function (d) { return '<button class="home-row" type="button" data-path="' + esc(d.path) + '"><span class="dot"></span><b>' + esc(d.title) + '</b><small>' + esc(d.date) + '</small></button>'; }).join('') : '<div class="home-empty">还没有文章</div>') + '</div></div>' +
      '<div class="home-card"><div class="home-card-head"><div><h2>月度创作</h2><div class="sub">最近 12 个月</div></div><div class="home-actions"><button class="btn ghost' + (state.chartType === 'bar' ? ' active' : '') + '" data-chart-type="bar" type="button">柱状</button><button class="btn ghost' + (state.chartType === 'line' ? ' active' : '') + '" data-chart-type="line" type="button">折线</button></div></div>' + chartHtml(months, state.chartType) + '</div>' +
      '<div class="home-card"><h2>最近资源</h2><div class="sub">图片与文件</div><div class="home-media">' + (imgs.length ? imgs.map(function (o) { return '<img src="' + esc(o.url) + '" loading="lazy" alt="">'; }).join('') : '<div class="home-empty">' + (state.mediaLoadError ? '媒体列表加载失败 <button class="btn ghost" data-retry-media type="button">重试</button>' : '还没有资源') + '</div>') + '</div></div>' +
      '<div class="home-card"><h2>项目</h2><div class="sub">GitHub / GitCode / Gitee</div><div class="home-projects">' + (projects.length ? projects.map(function (p) { return '<div class="home-project" role="button" tabindex="0" data-project-url="' + esc(p.html_url || '') + '"><b>' + esc(p.name || p.full_name) + '</b><span>' + esc(p.language || '项目') + ' · ★' + (p.stargazers_count || 0) + '</span></div>'; }).join('') : '<div class="home-empty">' + (state.projectsLoadError ? '项目加载失败 <button class="btn ghost" data-retry-projects type="button">重试</button>' : '尚未加载项目') + '</div>') + '</div></div>' +
      '<div class="home-card"><h2>我的收藏</h2><div class="sub">文章 ' + favs.length + ' 篇</div><div class="home-list">' + (favs.length ? favs.slice(0, 5).map(function (d) { return '<button class="home-row" type="button" data-path="' + esc(d.path) + '"><b>' + esc(d.title) + '</b><small>★</small></button>'; }).join('') : '<div class="home-empty">还没有收藏</div>') + '</div><div class="home-actions-row home-card-action"><button class="btn ghost" data-page-view="starred" type="button">打开收藏</button></div></div>' +
      '</div></div>';
    pane.innerHTML = html;
    ensureMediaForPage(function () { if (state.view === 'home') renderHome(); });
    ensureProjects(function () { if (state.view === 'home') renderHome(); });
  }
  function renderFavoritesPage() {
    var tab = state.favTab || 'article';
    var html = pageHead('我的收藏', '按目录归类收藏的文章、资源与项目') +
      '<div class="home-fav-tabs"><button class="btn ' + (tab === 'article' ? 'primary' : 'ghost') + '" data-fav-tab="article" type="button">文章</button><button class="btn ' + (tab === 'resource' ? 'primary' : 'ghost') + '" data-fav-tab="resource" type="button">资源</button><button class="btn ' + (tab === 'project' ? 'primary' : 'ghost') + '" data-fav-tab="project" type="button">项目</button></div>';
    if (tab === 'article') {
      var favs = state.docs.filter(function (d) { return d.fm && d.fm.starred; });
      var groups = {};
      favs.forEach(function (d) { var f = d.folder || 'root'; (groups[f] = groups[f] || []).push(d); });
      html += '<div class="home-card"><div class="home-list">';
      var keys = Object.keys(groups);
      html += keys.length ? keys.map(function (f) {
        return '<div class="home-row" style="cursor:default"><b style="color:var(--accent)">' + esc(String(f).split('/').map(folderName).join(' / ')) + '</b><small>' + groups[f].length + ' 篇</small></div>' + groups[f].map(function (d) { return '<button class="home-row" type="button" data-path="' + esc(d.path) + '"><span class="dot"></span><b>' + esc(d.title) + '</b><small>' + esc(d.date) + '</small></button>'; }).join('');
      }).join('') : '<div class="home-empty">还没有收藏文章；在文章「更多」里点收藏。</div>';
      html += '</div></div>';
    } else if (tab === 'resource') {
      var rf = []; try { rf = JSON.parse(localStorage.getItem('studio_fav_resources') || '[]'); } catch (e) {}
      var objs = state.media.filter(function (o) { return rf.indexOf(o.key) >= 0; });
      html += '<div class="home-card"><div class="home-media">' + (objs.length ? objs.map(function (o) { return '<img src="' + esc(o.url) + '" loading="lazy" alt="" role="button" tabindex="0" data-media-url="' + esc(o.url) + '" style="cursor:pointer">'; }).join('') : '<div class="home-empty">' + (state.mediaLoadError ? '媒体列表加载失败 <button class="btn ghost" data-retry-media type="button">重试</button>' : '还没有收藏资源；在资源库点 ☆ 收藏。') + '</div>') + '</div></div>';
    } else {
      var pf = []; try { pf = JSON.parse(localStorage.getItem('studio_fav_projects') || '[]'); } catch (e) {}
      var ps = (state.projects || []).filter(function (p) { return pf.indexOf(p.full_name || p.name) >= 0; });
      html += '<div class="home-projects">' + (ps.length ? ps.map(function (p) { return '<div class="home-project" role="button" tabindex="0" data-project-url="' + esc(p.html_url || '') + '"><b>' + esc(p.name || p.full_name) + '</b><span>' + esc(p.language || '') + '</span></div>'; }).join('') : '<div class="home-empty">' + (state.projectsLoadError ? '项目加载失败 <button class="btn ghost" data-retry-projects type="button">重试</button>' : '还没有收藏项目；在项目页点 ☆ 收藏。') + '</div>') + '</div>';
    }
    $('#pagePane').innerHTML = html;
    if (tab === 'resource') ensureMediaForPage(function () { if (state.view === 'favorites') renderFavoritesPage(); });
    if (tab === 'project') ensureProjects(function () { if (state.view === 'favorites') renderFavoritesPage(); });
  }
  function renderProjects(kind) {
    var pane = $('#pagePane');
    var map = { github: 'GitHub 项目', gitcode: 'GitCode 项目', gitee: 'Gitee 项目', all: '全部项目' };
    var viewName = kind === 'all' ? 'projects' : 'projects-' + kind;
    var html = pageHead(map[kind] || '项目', '从 GitHub / GitCode / Gitee 汇总项目；可在本机收藏常用项目') +
      '<div class="home-actions home-actions-lead"><button class="btn primary" data-add-project type="button">＋ 添加项目</button><button class="btn ghost" data-page-view="home" type="button">返回首页</button></div>';
    if (kind === 'gitcode' || kind === 'gitee') {
      html += '<div class="home-card"><h2>' + (kind === 'gitcode' ? 'GitCode' : 'Gitee') + ' 项目</h2><div class="sub">尚未绑定 ' + (kind === 'gitcode' ? 'GitCode' : 'Gitee') + ' 账号；可以先在本机添加项目链接。</div><div class="home-empty">没有已同步项目</div></div>';
    } else {
      var list = mergeProjects(state.projects || []);
      var fav = []; try { fav = JSON.parse(localStorage.getItem('studio_fav_projects') || '[]'); } catch (e) {}
      html += '<div class="home-projects">' + (list.length ? list.map(function (p) {
        var name = p.full_name || p.name;
        return '<div class="project-card" role="button" tabindex="0" data-project-url="' + esc(p.html_url || '') + '"><div class="pc-head"><b>' + esc(p.name || name) + '</b><span class="pc-actions"><button class="pc-star" data-project-fav="' + esc(name) + '" type="button" aria-label="收藏项目">' + (fav.indexOf(name) >= 0 ? '★' : '☆') + '</button>' + (p.custom ? '<button class="pc-star pc-remove" data-project-remove="' + esc(p.html_url || '') + '" type="button" title="移除本机添加的项目" aria-label="移除本机项目">×</button>' : '') + '</span></div><p class="pc-desc">' + esc(p.description || '') + '</p><div class="pc-meta">★ ' + (p.stargazers_count || 0) + ' · ' + esc(p.language || '') + '</div></div>';
      }).join('') : '<div class="home-empty">' + (state.projectsLoadError ? '项目加载失败 <button class="btn ghost" data-retry-projects type="button">重试</button>' : '项目加载中…') + '</div>') + '</div>';
    }
    pane.innerHTML = html;
    ensureProjects(function () { if (state.view === viewName) renderProjects(kind); });
  }
  function rerenderProjects() {
    var k = state.view === 'projects-github' ? 'github' : state.view === 'projects-gitcode' ? 'gitcode' : state.view === 'projects-gitee' ? 'gitee' : 'all';
    renderProjects(k);
  }
  function renderCategoriesPage() {
    var tree = buildFolderTree();
    var html = pageHead('分类管理', '文章目录层级、数量与快速筛选') + '<div class="home-actions-row page-actions-row"><button class="btn primary" data-new-folder type="button">＋ 新建目录</button></div><div class="home-card"><div class="home-list">';
    function walk(node, depth) {
      html += '<button class="home-row" type="button" data-cat="' + esc(node.id) + '" style="padding-left:' + (4 + depth * 16) + 'px"><span class="dot"></span><b>' + esc(node.name) + '</b><small>' + (node.count || 0) + ' 篇</small></button>';
      (node.children || []).forEach(function (c) { walk(c, depth + 1); });
    }
    tree.roots.forEach(function (r) { walk(r, 0); });
    html += '</div></div>';
    $('#pagePane').innerHTML = html;
  }
  function renderTagsPage() {
    var tags = tagStats();
    var html = pageHead('标签管理', '全部标签与文章数量') + '<div class="home-card"><div style="display:flex;flex-wrap:wrap;gap:8px">' +
      (tags.length ? tags.map(function (t) { return '<button class="tag tag-pill" data-tag-filter="' + esc(t.name) + '" type="button">' + esc(t.name) + ' · ' + t.count + '</button>'; }).join('') : '<div class="home-empty">暂无标签</div>') + '</div></div>';
    $('#pagePane').innerHTML = html;
  }
  function renderTransferPage() {
    var selectedCount = state.selected ? state.selected.size : 0;
    $('#pagePane').innerHTML = pageHead('导入导出', 'Markdown / ZIP / 目录层级迁移') +
      '<div class="home-grid"><div class="home-card"><h2>导入</h2><div class="sub">支持 Markdown、ZIP（保留原目录层级）</div><div class="home-actions-row"><button class="btn primary" data-home-import type="button">选择文件导入</button></div></div>' +
      '<div class="home-card"><h2>导出</h2><div class="sub">导出全部文章或当前选中的文章</div><div class="home-actions-row"><button class="btn ghost" data-export-all type="button">导出全部 ZIP</button><button class="btn ghost" data-export-sel type="button"' + (selectedCount ? '' : ' disabled title="请先在文章列表中勾选要导出的文章"') + '>导出选中（' + selectedCount + '）</button></div></div>' +
      '<div class="home-card"><h2>目录迁移</h2><div class="sub">在「文章作品」里选择文章 → 移动，可迁移到任意层级目录</div><button class="btn ghost" data-page-view="all" type="button">打开文章作品</button></div></div>';
  }
  function renderTimeTasksPage() {
    var r = state.refresh || { intervals: [10, 30, 60, 300], defaultSec: 30, enabled: true };
    var defaultSize = Number(state.pageDefault) || 10;
    var sizeOpts = PAGE_SIZES.map(function (n) { return '<option value="' + n + '"' + (n === defaultSize ? ' selected' : '') + '>' + n + ' 条/页</option>'; }).join('');
    if (PAGE_SIZES.indexOf(defaultSize) < 0) sizeOpts += '<option value="' + defaultSize + '" selected>' + defaultSize + ' 条/页</option>';
    $('#pagePane').innerHTML = pageHead('定时任务', '自动刷新与列表默认显示设置；配置保存在本机') +
      '<div class="tt-grid">' +
        '<section class="tt-card"><div class="tt-card-head"><div><h2>自动刷新</h2><p>只刷新当前页面的数据，不重建侧栏菜单、不打断输入和滚动位置。</p></div><label class="tt-switch"><input type="checkbox" id="tt-enabled"' + (r.enabled ? ' checked' : '') + '><span></span></label></div>' +
          '<div class="tt-row"><div><b>默认周期</b><small>所有页面使用这个周期；可在下方添加更多可选周期。</small></div><select class="select" id="tt-default">' + r.intervals.map(function (x) { return '<option value="' + x + '"' + (Number(x) === Number(r.defaultSec) ? ' selected' : '') + '>' + x + ' 秒</option>'; }).join('') + '</select></div>' +
          '<div class="tt-hint">当前状态：' + (r.enabled ? '自动刷新已开启，每 ' + esc(String(r.defaultSec)) + ' 秒刷新一次' : '自动刷新已关闭，只使用顶栏 ↻ 手动刷新') + '</div>' +
        '</section>' +
        '<section class="tt-card"><div class="tt-card-head"><div><h2>周期选项</h2><p>选项默认折叠，需要时展开管理；不会在界面上铺开一整列。</p></div><details class="tt-manage"><summary>管理选项（' + r.intervals.length + '）</summary><div class="tt-option-chips">' + r.intervals.map(function (x) { return '<span class="tt-option-chip">' + esc(String(x)) + ' 秒<button type="button" data-tt-remove="' + esc(String(x)) + '" title="移除">×</button></span>'; }).join('') + '</div><div class="tt-add-row"><input class="input" id="tt-new" type="number" min="1" max="86400" placeholder="新增秒数，例如 15"><button class="btn ghost" data-tt-add type="button">添加</button></div><div class="tt-hint">最少保留一个周期；默认周期被移除时会自动切换到第一个可用周期。</div></details></section>' +
        '<section class="tt-card"><div class="tt-card-head"><div><h2>默认每页条数</h2><p>列表、卡片、文章、媒体和历史记录默认每页显示的数量。</p></div></div><div class="tt-row"><div><b>默认每页</b><small>超过该数量会出现分页；可在列表下方的「条/页」中临时调整。</small></div><select class="select" id="tt-page-default">' + sizeOpts + '<option value="custom">自定义…</option></select></div><div class="tt-add-row" id="tt-page-custom-row" hidden><input class="input" id="tt-page-custom" type="number" min="1" max="500" placeholder="自定义每页条数"><button class="btn ghost" data-tt-page-save type="button">保存</button></div></section>' +
      '</div>';
    var en = $('#tt-enabled'), def = $('#tt-default'), ps = $('#tt-page-default');
    if (en) en.onchange = function () { state.refresh.enabled = !!en.checked; refreshSaveConfig(); refreshSchedule(); renderTimeTasksPage(); };
    if (def) def.onchange = function () { state.refresh.defaultSec = Number(def.value) || 30; refreshSaveConfig(); refreshSchedule(); renderTimeTasksPage(); toast('默认刷新周期已更新'); };
    if (ps) ps.onchange = function () {
      var customRow = $('#tt-page-custom-row');
      if (ps.value === 'custom') { if (customRow) customRow.hidden = false; var ci = $('#tt-page-custom'); if (ci) { ci.value = String(state.pageDefault); ci.focus(); } return; }
      if (customRow) customRow.hidden = true;
      state.pageDefault = Number(ps.value) || 10; try { safeStore('studio_page_size_default', String(state.pageDefault)); } catch (e) {}
      Object.keys(state.paging).forEach(function (k) { state.paging[k].size = state.pageDefault; state.paging[k].page = 1; });
      toast('默认每页条数已更新');
    };
  }
  function renderBackupPage() {
    $('#pagePane').innerHTML = pageHead('备份管理', 'GitHub 提交即备份；可导出本地包') +
      '<div class="home-grid"><div class="home-card"><h2>仓库备份</h2><div class="sub">所有保存都会提交到 GitHub，可在提交历史恢复</div><div class="home-actions-row"><button class="btn ghost" data-page-view="all" type="button">查看文章</button></div></div>' +
      '<div class="home-card"><h2>本地导出</h2><div class="sub">导出 Markdown ZIP 作为离线备份</div><div class="home-actions-row"><button class="btn primary" data-export-all type="button">导出全部</button></div></div>' +
      '<div class="home-card"><h2>资源备份</h2><div class="sub">媒体资源存储在 Cloudflare R2，可单独导出链接清单</div><button class="btn ghost" data-page-view="media" type="button">打开资源库</button></div></div>';
  }
  function aiFetch(path, opts) {
    opts = opts || {};
    var method = String(opts.method || 'GET').toUpperCase();
    var headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
    var url = AI_API + path;
    if (method === 'GET') url = noCacheUrl(url);
    return fetch(url, Object.assign({}, opts, { headers: headers, cache: 'no-store', credentials: 'include' }));
  }
  function aiModels() { return (state.aiConfig && state.aiConfig.models) || []; }
  function aiVendors() { return Array.from(new Set(aiModels().map(function (m) { return m.vendor; }).filter(Boolean))); }
  function aiModelLabel(m) { return m.vendor + ' · ' + m.model; }
  function aiModelRelay(m) { return (m && (m.relay || m.vendor)) || '未分组'; }
  function chatReasoningOptions(sel) {
    return [['auto', '推理强调：自动'], ['low', '推理强调：低'], ['medium', '推理强调：中'], ['high', '推理强调：高']].map(function (it) {
      return '<option value="' + it[0] + '"' + (it[0] === sel ? ' selected' : '') + '>' + it[1] + '</option>';
    }).join('');
  }
  function aiFormValues() {
    return {
      providerId: ($('#ai-model-provider') || {}).value || '',
      vendor: ($('#ai-vendor') || {}).value || '', model: ($('#ai-model-name') || {}).value || '',
      base: ($('#ai-base') || {}).value || '', key: ($('#ai-key') || {}).value || '',
      protocol: ($('#ai-protocol') || {}).value || 'chat', relay: ($('#ai-relay') || {}).value || '',
      reasoning: ($('#ai-reasoning') || {}).value || 'auto', requestBody: ($('#ai-request-body') || {}).value || ''
    };
  }
  function fillAIForm(m) {
    state.aiEditingId = m ? m.id : '';
    state.aiModelProvider = m ? (m.providerId || '') : (aiProviders().length ? aiProviders()[0].id : '');
    var v = $('#ai-vendor'), n = $('#ai-model-name'), b = $('#ai-base'), k = $('#ai-key');
    if (v) v.value = m ? m.vendor : '';
    if (n) n.value = m ? m.model : '';
    if (b) b.value = m ? m.base : '';
    var relay = $('#ai-relay'); if (relay) relay.value = m ? (m.relay || '') : '';
    var protocol = $('#ai-protocol'); if (protocol) protocol.value = m ? (m.protocol || 'chat') : 'chat';
    var reasoning = $('#ai-reasoning'); if (reasoning) reasoning.value = m ? (m.reasoning || 'auto') : 'auto';
    var rb = $('#ai-request-body'); if (rb) rb.value = m ? (m.requestBody || '') : '';
    var opts = $('#ai-model-options'); if (opts) { opts.hidden = true; opts.innerHTML = ''; }
    if (k) { k.value = ''; k.placeholder = m && m.hasKey ? '已保存 ' + m.keyHint + '，留空保持不变' : '粘贴 AppKey'; }
    var title = $('#ai-form-title'); if (title) title.textContent = m ? '修改模型' : '新增模型';
  }
  function aiProtocolOptions(sel) {
    return [['chat', 'Chat Completions（OpenAI 兼容）'], ['responses', 'Responses'], ['anthropic', 'Messages（Anthropic 兼容）'], ['gemini', 'Gemini generateContent']].map(function (it) {
      return '<option value="' + it[0] + '"' + (it[0] === sel ? ' selected' : '') + '>' + it[1] + '</option>';
    }).join('');
  }
  function aiReasoningOptions(sel) {
    return [['auto', '自动（不发送推理参数）'], ['low', '低'], ['medium', '中'], ['high', '高']].map(function (it) {
      return '<option value="' + it[0] + '"' + (it[0] === sel ? ' selected' : '') + '>' + it[1] + '</option>';
    }).join('');
  }
  function renderAIDetect() {
    var box = $('#ai-detect'); if (!box) return;
    var r = state.aiTestResult;
    if (!r) { box.innerHTML = '<div class="home-empty">填写厂商、模型名、AppKey 后点击「测试模型」，会发送一句身份问题并解析厂商与模型。</div>'; return; }
    if (!r.ok) { box.innerHTML = '<div class="ai-test-fail">测试失败：' + esc(r.error || '未知错误') + '</div>'; return; }
    var d = r.detected || {};
    function row(label, value, key, usable) {
      var bad = !value;
      var canUse = !bad && usable !== false;
      return '<div class="ai-detect-row"><span class="ai-detect-label">' + label + '</span><input class="input" readonly value="' + esc(bad ? '获取失败' : value) + '">' + (canUse ? '<button class="btn use-btn" data-use-detect="' + key + '" type="button">使用</button>' : '<span class="ai-detect-miss">' + (bad ? '获取失败' : '仅展示') + '</span>') + '</div>';
    }
    box.innerHTML = '<div class="ai-detect-title">模型识别结果 <span class="ai-badge ' + (d.complete ? 'ok' : 'warn') + '">' + (d.complete ? '识别成功' : '未完整识别') + '</span><small>耗时 ' + (r.latency || 0) + 'ms</small></div>' +
      row('厂商', d.vendor, 'vendor') + row('模型', d.model, 'model') + row('版本', d.version, 'version', false) +
      '<details class="ai-raw"><summary>模型原始回复</summary><pre>' + esc(r.sample || '') + '</pre></details>';
  }
  function aiProviders() { return (state.aiConfig && state.aiConfig.providers) || []; }
  function aiProviderById(id) { return aiProviders().find(function (p) { return p.id === id; }) || null; }
  function aiProviderName(m) {
    if (m && m.providerId) { var p = aiProviderById(m.providerId); return p ? p.name : '提供商已删除'; }
    return '';
  }
  function aiProviderSafeItem(p) {
    return {
      id: p.id, name: p.name, baseUrl: p.baseUrl, protocol: p.protocol || 'chat', key: '',
      headers: p.headers || {}, query: p.query || {}, requestBody: p.requestBody || '',
      enabled: p.enabled !== false
    };
  }
  function aiModelSafeItem(m) {
    return {
      id: m.id, providerId: m.providerId || '', vendor: m.vendor || '', model: m.model, base: m.base || '',
      key: '', protocol: m.protocol || 'chat', relay: m.relay || '', reasoning: m.reasoning || 'auto',
      requestBody: m.requestBody || '', hasKey: m.hasKey
    };
  }
  function aiProviderModels(providerId) {
    return aiModels().filter(function (m) { return m.providerId === providerId; });
  }
  function aiParseObjectText(text, label) {
    var raw = String(text || '').trim();
    if (!raw) return {};
    var obj;
    try { obj = JSON.parse(raw); } catch (err) { throw new Error(label + '必须是合法 JSON 对象'); }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error(label + '必须是 JSON 对象');
    return obj;
  }
  function aiProviderProtocolLabel(v) {
    return ({ chat: 'Chat', responses: 'Responses', anthropic: 'Anthropic', gemini: 'Gemini' })[v] || 'Chat';
  }
  function aiProviderProtocolButtons(selected) {
    return [['chat', 'Chat'], ['responses', 'Responses'], ['anthropic', 'Anthropic'], ['gemini', 'Gemini']].map(function (it) {
      return '<button type="button" role="radio" aria-checked="' + (selected === it[0] ? 'true' : 'false') + '" data-active="' + (selected === it[0] ? 'true' : 'false') + '" data-ai-provider-protocol="' + it[0] + '">' + it[1] + '</button>';
    }).join('');
  }
  function aiProviderInitial(name) {
    var s = String(name || '?').trim();
    return s ? s.slice(0, 1).toUpperCase() : '?';
  }
  function aiProviderModalFieldsFromDom() {
    var m = state.aiProviderModal;
    if (!m) return null;
    var f = m.fields;
    var el;
    if ((el = $('#ai-provider-name'))) f.name = el.value;
    if ((el = $('#ai-provider-base'))) f.baseUrl = el.value;
    if ((el = $('#ai-provider-key'))) f.key = el.value;
    if ((el = $('#ai-provider-headers'))) f.headersText = el.value;
    if ((el = $('#ai-provider-query'))) f.queryText = el.value;
    if ((el = $('#ai-provider-body'))) f.bodyText = el.value;
    return f;
  }
  function syncAIProviderModalFields() { aiProviderModalFieldsFromDom(); }
  function openAIProviderModal(providerId) {
    var p = providerId ? aiProviderById(providerId) : null;
    document.body.classList.add('ai-modal-open');
    state.aiProviderModal = {
      id: p ? p.id : '',
      fields: {
        name: p ? p.name : '',
        baseUrl: p ? p.baseUrl : '',
        protocol: p ? (p.protocol || 'chat') : 'chat',
        key: '',
        headersText: p && p.headers && Object.keys(p.headers).length ? JSON.stringify(p.headers, null, 2) : '',
        queryText: p && p.query && Object.keys(p.query).length ? JSON.stringify(p.query, null, 2) : '',
        bodyText: p ? (p.requestBody || '') : '',
        hasKey: !!(p && p.hasKey), keyHint: p ? p.keyHint || '' : ''
      },
      models: p ? aiProviderModels(p.id).map(function (m) { return m.model; }) : [],
      picker: null,
      loading: false,
      note: null,
      test: null,
      fetchSeq: 0,
      originalName: p ? p.name : '',
      originalId: p ? p.id : '',
      keyVisible: false
    };
    renderAIConfigPage();
    setTimeout(function () {
      var el = document.getElementById(p ? 'ai-provider-base' : 'ai-provider-name');
      if (el) el.focus();
    }, 30);
  }
  function closeAIProviderModal() {
    if (state.aiProviderAutoTimer) { clearTimeout(state.aiProviderAutoTimer); state.aiProviderAutoTimer = 0; }
    state.aiProviderModal = null;
    document.body.classList.remove('ai-modal-open');
    renderAIConfigPage();
  }
  function scheduleAIProviderAutoFetch() {
    if (!state.aiProviderModal) return;
    if (state.aiProviderAutoTimer) clearTimeout(state.aiProviderAutoTimer);
    state.aiProviderAutoTimer = setTimeout(function () {
      state.aiProviderAutoTimer = 0;
      if (!state.aiProviderModal) return;
      var m = state.aiProviderModal;
      var f = m.fields;
      if (!f.baseUrl.trim() || !f.key.trim()) return;
      if (m.picker || m.loading) return;
      var sig = (f.protocol || 'chat') + '\0' + f.baseUrl.trim() + '\0' + f.key.trim();
      if (m.lastAutoFetch === sig) return;
      m.lastAutoFetch = sig;
      fetchAIProviderModels('auto');
    }, 700);
  }
  async function fetchAIProviderModels(source) {
    var m = state.aiProviderModal; if (!m) return;
    syncAIProviderModalFields();
    var f = m.fields;
    if (source === 'manual') { m.note = null; }
    if (!f.baseUrl.trim()) { m.note = { tone: 'error', text: '请先填写供应商地址' }; renderAIConfigPage(); return; }
    if (!f.key.trim() && !m.id) { m.note = { tone: 'error', text: '请先输入 API Key' }; renderAIConfigPage(); return; }
    var headers, query, requestBody;
    try {
      headers = aiParseObjectText(f.headersText, '附加 HTTP 请求头');
      query = aiParseObjectText(f.queryText, '查询参数');
      requestBody = f.bodyText.trim() ? JSON.stringify(aiParseObjectText(f.bodyText, '默认请求体')) : '';
    } catch (e) { m.note = { tone: 'error', text: e.message }; renderAIConfigPage(); return; }
    var seq = (m.fetchSeq || 0) + 1; m.fetchSeq = seq; m.loading = true; m.note = source === 'auto' ? null : m.note;
    renderAIConfigPage();
    try {
      var payload = { base: f.baseUrl.trim(), protocol: f.protocol || 'chat', key: f.key.trim(), headers: headers, query: query };
      if (m.id) payload.providerId = m.id;
      var res = await aiFetch('/models', { method: 'POST', body: JSON.stringify(payload) });
      var data = await res.json();
      var latest = state.aiProviderModal;
      if (!latest || latest !== m || latest.fetchSeq !== seq) return;
      latest.loading = false;
      if (!data.ok) {
        var msg = data.error || '获取失败';
        latest.note = source === 'auto' ? { tone: 'muted', text: '未自动获取到模型：' + msg + '（可手动添加或点右上角重试）' } : { tone: 'error', text: msg };
        renderAIConfigPage(); return;
      }
      var fetched = (data.models || []).map(function (x) { return String(x.id || x).trim(); }).filter(Boolean);
      if (!fetched.length) {
        latest.note = { tone: source === 'auto' ? 'muted' : 'error', text: '上游没有返回可用模型，可以手动填写模型名或重试' };
        renderAIConfigPage(); return;
      }
      var existing = latest.models.slice();
      var rows = fetched.map(function (id) { return { model: id, inList: existing.indexOf(id) >= 0, upstream: true }; });
      existing.forEach(function (id) { if (fetched.indexOf(id) < 0) rows.push({ model: id, inList: true, upstream: false }); });
      latest.picker = { rows: rows, selected: existing.slice(), query: '', fetched: fetched.length };
      latest.note = { tone: 'ok', text: '从上游获取到 ' + fetched.length + ' 个模型，请勾选后使用选中的全部' };
      renderAIConfigPage();
    } catch (e) {
      var latest2 = state.aiProviderModal;
      if (!latest2 || latest2 !== m || latest2.fetchSeq !== seq) return;
      latest2.loading = false;
      latest2.note = { tone: source === 'auto' ? 'muted' : 'error', text: (source === 'auto' ? '未自动获取到模型：' : '获取失败：') + (e.message || e) };
      renderAIConfigPage();
    }
  }
  function aiPickerVisibleRows(picker) {
    var q = String(picker.query || '').trim().toLowerCase();
    return picker.rows.filter(function (r) { return !q || String(r.model).toLowerCase().indexOf(q) >= 0; });
  }
  function aiPickerTag(r, selected) {
    var on = selected.indexOf(r.model) >= 0;
    if (r.inList && !on) return { text: '将移除', tone: 'remove' };
    if (r.inList && !r.upstream) return { text: '上游没有', tone: 'gone' };
    if (r.inList) return { text: '已在列表', tone: '' };
    return on ? { text: '将加入', tone: 'add' } : null;
  }
  function renderAIProviderPicker(m) {
    var p = m.picker; if (!p) return '';
    var visible = aiPickerVisibleRows(p);
    var limit = 500;
    var rowsHtml = visible.slice(0, limit).map(function (r) {
      var tag = aiPickerTag(r, p.selected);
      return '<label data-model="' + esc(r.model) + '"><input type="checkbox" data-ai-picker-tag="' + esc(r.model) + '"' + (p.selected.indexOf(r.model) >= 0 ? ' checked' : '') + '><span class="ai-pf-picker-model">' + esc(r.model) + '</span>' + (tag ? '<span class="ai-pf-picker-tag" data-tone="' + esc(tag.tone) + '">' + esc(tag.text) + '</span>' : '') + '</label>';
    }).join('');
    if (!visible.length) rowsHtml = '<span class="ai-pf-picker-empty">没有匹配的模型</span>';
    if (visible.length > limit) rowsHtml += '<span class="ai-pf-picker-empty">只显示前 ' + limit + ' 个，共 ' + visible.length + ' 个；用搜索缩小范围。</span>';
    return '<div class="ai-pf-picker">' +
      '<div class="ai-pf-picker-head"><span class="ai-pf-picker-search-icon">⌕</span><input id="ai-provider-model-search" type="search" placeholder="上游有 ' + p.fetched + ' 个模型，搜索后勾选" value="' + esc(p.query || '') + '" autocomplete="off"><button type="button" class="ai-pf-link" data-ai-picker-all>全选</button><button type="button" class="ai-pf-link" data-ai-picker-none>取消全选</button></div>' +
      '<div class="ai-pf-picker-list">' + rowsHtml + '</div>' +
      '<div class="ai-pf-picker-foot"><span class="ai-pf-picker-count">已选 ' + p.selected.length + ' 个</span><button type="button" class="ai-pf-link" data-ai-picker-cancel>取消</button><button type="button" class="ai-pf-primary" data-ai-picker-apply>使用选中的全部（' + p.selected.length + '）</button></div>' +
      '</div>';
  }
  function aiProviderAddManualModel() {
    var m = state.aiProviderModal; if (!m) return;
    syncAIProviderModalFields();
    var input = document.getElementById('ai-provider-model-input');
    var vals = String(input ? input.value : '').split(/[,\n]/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (!vals.length) return;
    vals.forEach(function (v) { if (m.models.indexOf(v) < 0) m.models.push(v); });
    renderAIConfigPage();
    setTimeout(function () { var el = document.getElementById('ai-provider-model-input'); if (el) el.focus(); }, 20);
  }
  function aiProviderApplyPicker() {
    var m = state.aiProviderModal; if (!m || !m.picker) return;
    var p = m.picker;
    var chosen = p.rows.filter(function (r) { return p.selected.indexOf(r.model) >= 0; }).map(function (r) { return r.model; });
    var added = chosen.filter(function (x) { return m.models.indexOf(x) < 0; }).length;
    var removed = m.models.filter(function (x) { return chosen.indexOf(x) < 0; }).length;
    m.models = chosen;
    m.picker = null;
    m.note = { tone: 'ok', text: '已选 ' + chosen.length + ' 个模型（新增 ' + added + '，移除 ' + removed + '）' };
    renderAIConfigPage();
  }
  function aiProviderModalInvalid(m) {
    if (!m) return '';
    var f = m.fields || {};
    if (!String(f.name || '').trim()) return '名称不能为空';
    if (!/^https?:\/\/\S+$/i.test(String(f.baseUrl || '').trim())) return '地址需以 http:// 或 https:// 开头';
    var saved = m.id && aiProviderById(m.id) && aiProviderById(m.id).hasKey;
    if (!String(f.key || '').trim() && !saved) return '请填写 API Key';
    if (!m.models || !m.models.length) return '请至少添加或选择一个模型';
    return '';
  }
  function updateAIProviderModalValidation() {
    var m = state.aiProviderModal; if (!m) return;
    var invalid = aiProviderModalInvalid(m);
    var err = document.querySelector('.ai-pf-error');
    if (err) err.innerHTML = invalid ? esc(invalid) : '<span class="ai-pf-ok-hint">输入 API Key 后会自动获取模型</span>';
    var btn = document.querySelector('[data-ai-provider-save]');
    if (btn) btn.disabled = !!invalid;
  }
  function renderAIProviderModal() {
    var m = state.aiProviderModal; if (!m) return '';
    var p = m.id ? aiProviderById(m.id) : null;
    var f = m.fields;
    var title = p ? ('编辑 ' + p.name) : '添加自定义供应商';
    var subtitle = p ? ('现有 ' + m.models.length + ' 个模型' + (p.hasKey ? ' · 已保存 Key ' + p.keyHint : ' · 未配置 Key')) : '任意 OpenAI / Anthropic / Gemini 兼容接口';
    var invalid = aiProviderModalInvalid(m);
    var noteHtml = m.note ? '<p class="ai-pf-note" data-tone="' + esc(m.note.tone) + '">' + esc(m.note.text) + '</p>' : '';
    var chips = m.models.map(function (model) {
      return '<span class="ai-pf-chip"><span>' + esc(model) + '</span><button type="button" aria-label="移除 ' + esc(model) + '" title="移除" data-ai-provider-remove-model="' + esc(model) + '">×</button></span>';
    }).join('');
    var testHtml = m.test ? (m.test.loading ? '<div class="ai-pf-test is-loading">正在测试连接…</div>' : '<div class="ai-pf-test ' + (m.test.ok ? 'is-ok' : 'is-fail') + '">' + (m.test.ok ? '测试成功 · 耗时 ' + esc(String(m.test.latency || 0)) + ' ms' + (m.test.sample ? ' · ' + esc(String(m.test.sample).slice(0, 160)) : '') : '测试失败：' + esc(m.test.error || '未知错误')) + '</div>') : '';
    var modal = '<div class="ai-pf-backdrop" data-ai-provider-backdrop><form class="ai-pf-modal" onsubmit="return false">' +
      '<header class="ai-pf-head"><span class="ai-pf-avatar">' + (p ? esc(aiProviderInitial(p.name)) : '＋') + '</span><div><strong>' + esc(title) + '</strong><small>' + esc(subtitle) + '</small></div><button type="button" class="ai-pf-icon" data-ai-provider-close aria-label="关闭">×</button></header>' +
      '<div class="ai-pf-body">' +
        '<section class="ai-pf-section"><h4>连接</h4>' +
          '<div class="ai-pf-grid"><label class="ai-pf-field"><span>名称</span><input id="ai-provider-name" class="input ai-pf-input" value="' + esc(f.name) + '" placeholder="例如 DeepSeek / 火山引擎 Ark / 自建中转"></label>' +
          '<div class="ai-pf-field"><span>协议</span><div class="ai-pf-seg" role="radiogroup" aria-label="协议">' + aiProviderProtocolButtons(f.protocol || 'chat') + '</div></div></div>' +
          '<label class="ai-pf-field"><span>地址</span><input id="ai-provider-base" class="input ai-pf-input ai-pf-mono" value="' + esc(f.baseUrl) + '" placeholder="https://ark.cn-beijing.volces.com/api/coding/v3"></label>' +
          '<div class="ai-pf-field"><div class="ai-pf-field-head"><span>API Key <small>' + (p && p.hasKey ? '已保存 ' + esc(p.keyHint) + '，留空保持不变；新 Key 会自动获取模型' : '输入后自动获取模型') + '</small></span></div>' +
            '<div class="ai-pf-key"><input id="ai-provider-key" class="input ai-pf-input ai-pf-mono" type="' + (m.keyVisible ? 'text' : 'password') + '" value="' + esc(f.key || '') + '" autocomplete="off" placeholder="' + (p && p.hasKey ? '已保存 Key，留空保持不变' : '粘贴 API Key') + '"><button type="button" class="ai-pf-icon" data-ai-provider-key-toggle title="' + (m.keyVisible ? '隐藏 API Key' : '显示 API Key') + '">' + (m.keyVisible ? '隐藏' : '显示') + '</button></div></div>' +
          '<details class="ai-pf-fold"' + (f.headersText || f.queryText || f.bodyText ? ' open' : '') + '><summary><span>高级选项</span><small>自定义 HTTP 请求头、查询参数与默认请求体</small></summary><div class="ai-pf-fold-body">' +
            '<label class="ai-pf-field"><span>附加 HTTP 请求头（JSON 对象，可选）</span><textarea id="ai-provider-headers" class="input ai-pf-input ai-pf-textarea" rows="2" placeholder=\'{"X-Organization":"..."}\'>' + esc(f.headersText) + '</textarea></label>' +
            '<label class="ai-pf-field"><span>查询参数（JSON 对象，可选）</span><textarea id="ai-provider-query" class="input ai-pf-input ai-pf-textarea" rows="2" placeholder=\'{"api-version":"2025-01-01"}\'>' + esc(f.queryText) + '</textarea></label>' +
            '<label class="ai-pf-field"><span>默认附加请求体（JSON 对象，可选）</span><textarea id="ai-provider-body" class="input ai-pf-input ai-pf-textarea" rows="2" placeholder=\'{"temperature":0.2}\'>' + esc(f.bodyText) + '</textarea></label>' +
          '</div></details>' +
        '</section>' +
        '<section class="ai-pf-section"><h4><span>模型</span><em>' + m.models.length + '</em><button type="button" class="ai-pf-action" data-ai-provider-fetch' + (m.loading ? ' disabled' : '') + '><span class="ai-pf-spin">' + (m.loading ? '↻' : '↻') + '</span>' + (m.loading ? '获取中…' : '从上游获取') + '</button></h4>' +
          noteHtml + renderAIProviderPicker(m) +
          '<div class="ai-pf-chips">' + (chips || '<span class="ai-pf-chips-empty">还没有模型；点右上角「从上游获取」并勾选，或手动添加</span>') + '</div>' +
          '<div class="ai-pf-add-model"><input id="ai-provider-model-input" class="input ai-pf-input ai-pf-mono" placeholder="添加模型名，回车添加" autocomplete="off"><button type="button" class="ai-pf-link" data-ai-provider-add-manual>添加</button></div>' +
          '<p class="ai-pf-hint">保存后可在聊天页选择该供应商下的任意模型；请求这些模型名时路由到这个供应商。</p>' +
        '</section>' +
        testHtml +
      '</div>' +
      '<footer class="ai-pf-foot"><span class="ai-pf-error">' + (invalid ? esc(invalid) : '<span class="ai-pf-ok-hint">输入 API Key 后会自动获取模型</span>') + '</span><button type="button" class="btn ghost" data-ai-provider-test-draft' + (m.loading ? ' disabled' : '') + '>测试</button><button type="button" class="btn ghost" data-ai-provider-close>取消</button><button type="button" class="btn primary" data-ai-provider-save' + (invalid ? ' disabled' : '') + '>保存</button></footer>' +
      '</form></div>';
    return modal;
  }
  function renderAIProviderList() {
    var list = aiProviders();
    if (!list.length) return '<div class="ai-provider-empty"><b>还没有模型提供商</b><span>添加供应商后，它下面的模型会组成资源池；每个模型都可以在聊天页单独选择。</span></div>';
    return '<div class="ai-provider-list">' + list.map(function (p) {
      var models = aiProviderModels(p.id).map(function (m) { return m.model; });
      var enabled = p.enabled !== false;
      var test = (state.aiProviderTests || {})[p.id];
      var chips = models.slice(0, 8).map(function (m) { return '<code class="ai-provider-model-chip">' + esc(m) + '</code>'; }).join('');
      if (models.length > 8) chips += '<span class="ai-provider-more">+' + (models.length - 8) + '</span>';
      if (!models.length) chips = '<span class="ai-provider-no-model">未配置模型</span>';
      var testLine = test ? '<div class="ai-provider-test ' + (test.loading ? 'is-loading' : (test.ok ? 'is-ok' : 'is-fail')) + '">' + (test.loading ? '正在测试连接…' : (test.ok ? '测试成功 · ' + esc(String(test.latency || 0)) + ' ms' : '测试失败：' + esc(test.error || '未知错误'))) + '</div>' : '';
      return '<article class="ai-provider-item' + (enabled ? '' : ' is-off') + '" data-ai-provider-row="' + esc(p.id) + '">' +
        '<div class="ai-provider-row-main"><div class="ai-provider-id"><span class="ai-provider-avatar">' + esc(aiProviderInitial(p.name)) + '</span><div class="ai-provider-title"><b>' + esc(p.name) + '</b><small><code>' + esc(p.protocol || 'chat') + '</code><span>' + esc(p.baseUrl) + '</span></small></div></div>' +
        '<span class="ai-provider-status ' + (enabled ? 'is-on' : 'is-off') + '"><i></i>' + (enabled ? '启用中' : '已停用') + '</span></div>' +
        '<div class="ai-provider-row-meta"><span>模型 <b>' + models.length + '</b></span><span>Key ' + (p.hasKey ? esc(p.keyHint || '已保存') : '未配置') + '</span></div>' +
        '<div class="ai-provider-models">' + chips + '</div>' + testLine +
        '<div class="ai-provider-actions">' +
          '<button type="button" class="ai-provider-link" data-ai-provider-test="' + esc(p.id) + '"' + (test && test.loading ? ' disabled' : '') + '>' + (test && test.loading ? '测试中…' : '测试') + '</button>' +
          '<button type="button" class="ai-provider-link" data-ai-provider-edit="' + esc(p.id) + '">编辑</button>' +
          '<button type="button" class="ai-provider-link" data-ai-provider-toggle="' + esc(p.id) + '">' + (enabled ? '停用' : '启用') + '</button>' +
          '<button type="button" class="ai-provider-link ai-provider-danger" data-ai-provider-delete="' + esc(p.id) + '">删除</button>' +
        '</div></article>';
    }).join('') + '</div>';
  }
  function renderAIModelList() {
    var list = aiModels().filter(function (m) { return !m.providerId; });
    if (!list.length) return '<div class="ai-provider-empty"><b>没有独立模型</b><span>旧版独立模型会列在这里；新模型建议在供应商下管理。</span></div>';
    return '<div class="ai-model-list">' + list.map(function (m) {
      var active = state.aiConfig.activeId === m.id;
      var meta = (m.hasKey ? 'AppKey ' + esc(m.keyHint) : '未配置 AppKey');
      return '<div class="ai-model-row' + (active ? ' active' : '') + '" data-ai-row="' + esc(m.id) + '"><div class="ai-model-main"><b>' + esc(m.vendor || '') + '</b><span>' + esc(m.model) + '</span><small>' + meta + '</small></div>' +
        '<div class="ai-model-actions"><button class="btn use-btn" data-ai-use="' + esc(m.id) + '" type="button">使用</button><button class="btn ghost" data-ai-test-saved="' + esc(m.id) + '" type="button">测试</button><button class="btn ghost" data-ai-replace="' + esc(m.id) + '" type="button">替换</button><button class="btn ghost" data-ai-edit="' + esc(m.id) + '" type="button">修改</button><button class="btn danger" data-ai-delete="' + esc(m.id) + '" type="button">删除</button></div></div>';
    }).join('') + '</div>';
  }
  function renderPrivateRepoCard() {
    var list = state.aiSync.repos || [];
    var primary = state.aiSync.backupRepo || '';
    var rows = list.map(function (r) {
      return '<div class="private-repo-row"><div class="private-repo-main"><b>' + esc(r.name) + (r.name === primary ? ' <span class="ai-badge ok">默认存储</span>' : '') + '</b>' +
        '<input class="input private-desc" data-private-desc="' + esc(r.name) + '" value="' + esc(r.description || '') + '" placeholder="仓库说明">' +
        '<small>私有仓库 · ' + esc(r.lastSync ? ('上次同步 ' + chatFormatDateTime(new Date(r.lastSync).getTime())) : '尚未同步') + '</small></div>' +
        '<div class="private-repo-actions"><button class="btn ghost" data-private-sync="' + esc(r.name) + '" type="button">立即同步</button>' +
        (r.name === primary ? '' : '<button class="btn ghost" data-private-primary="' + esc(r.name) + '" type="button">设为默认</button>') +
        '<button class="btn ghost" data-private-restore="' + esc(r.name) + '" type="button">从仓库恢复</button><button class="btn ghost danger" data-private-remove="' + esc(r.name) + '" type="button">移除</button></div></div>';
    }).join('');
    return '<div class="home-card private-repo-card"><h2>私有数据仓库</h2><div class="sub">聊天记录不会写入公开仓库。每个会话一个 JSON 文件，目录结构同步为仓库里的 chats/ 子目录；删除会话/彻底删除会删除对应文件。这里可管理多个 GitHub 私有仓库，仓库始终强制 private。</div>' +
      '<div class="private-sync-line"><span id="private-sync-state" class="private-sync-state">' + (state.aiSync.connected ? '实时同步已连接' : '实时同步连接中') + '</span><span class="private-sync-actions"><button class="btn ghost" data-private-refresh type="button">刷新列表</button><button class="btn ghost" data-private-sync-now type="button">同步当前状态</button></span></div>' +
      (state.aiSync.loadError ? '<div class="ai-sync-lock">私有仓库列表加载失败：' + esc(state.aiSync.loadError) + '</div>' : '') +
      (rows || '<div class="home-empty">还没有私有仓库</div>') +
      '<div class="private-repo-new"><input id="private-new-name" class="input" aria-label="新私有仓库名" placeholder="新私有仓库名，例如 studio-data-2"><input id="private-new-desc" class="input" aria-label="仓库说明" placeholder="仓库说明"><button class="btn primary" data-private-new type="button">创建私有仓库</button></div></div>';
  }
  function renderAIConfigPage() {
    var pane = $('#pagePane');
    if (!state.authenticated) {
      pane.innerHTML = pageHead('AI 配置管理', '请先登录 GitHub 账号') + '<div class="home-card"><button class="btn primary" data-page-view="home" type="button">返回首页</button></div>';
      return;
    }
    if (!state.aiConfig) {
      pane.innerHTML = pageHead('AI 配置管理', '企业级多模型控制台') + '<div class="home-card"><div class="home-empty">正在读取私有配置…</div></div>';
      loadAIConfig().then(function () { if (state.view === 'ai-config') { state.aiEditingId = aiModels().filter(function (m) { return !m.providerId; })[0] ? aiModels().filter(function (m) { return !m.providerId; })[0].id : ''; state.aiModelProvider = undefined; renderAIConfigPage(); } }).catch(function (e) {
        pane.innerHTML = pageHead('AI 配置管理', '企业级多模型控制台') + '<div class="home-card"><div class="home-empty">' + esc(e.message) + '</div><button class="btn ghost" data-page-view="ai-config" type="button">重试</button></div>';
      });
      return;
    }
    var editing = aiModels().find(function (m) { return m.id === state.aiEditingId && !m.providerId; });
    var form = editing || { vendor: '', model: '', base: 'https://api.deepseek.com/v1', hasKey: false };
    var modelNameField = '<label class="ai-form-full">模型名（可直接填写，也可从模型列表选择）<span class="ai-model-picker"><input id="ai-model-name" class="input" value="' + esc(form.model) + '" placeholder="deepseek-chat / gpt-4o / claude-sonnet-4-5 / gemini-2.5-pro"><button class="btn ghost" data-ai-fetch-models type="button">获取模型列表</button></span><div id="ai-model-options" class="ai-model-options" hidden></div></label>';
    var requestBodyField = '<label class="ai-form-full">附加请求体（JSON 对象，可选）<textarea id="ai-request-body" class="input ai-request-body" rows="3" placeholder=\'例如 {"temperature":0.2,"max_tokens":2048,"thinking":{"type":"enabled"}}\'>' + esc(form.requestBody || '') + '</textarea></label>';
    var legacyFields = '<label>厂商<input id="ai-vendor" class="input" value="' + esc(form.vendor) + '" placeholder="DeepSeek / OpenAI / Kimi / 火山方舟"></label>' +
      '<label>中转站（可选）<input id="ai-relay" class="input" value="' + esc(form.relay || '') + '" placeholder="例如：火山方舟 / 官方 API；聊天时按它分组"></label>' +
      '<label>协议<select id="ai-protocol" class="input">' + aiProtocolOptions(form.protocol || 'chat') + '</select></label>' +
      '<label>推理强调<select id="ai-reasoning" class="input">' + aiReasoningOptions(form.reasoning || 'auto') + '</select></label>' +
      modelNameField +
      '<label>Base URL（建议 API 根地址）<input id="ai-base" class="input" value="' + esc(form.base) + '" placeholder="https://api.openai.com/v1 / https://ark.cn-beijing.volces.com/api/v3"></label>' +
      '<label>AppKey<input id="ai-key" class="input" type="password" placeholder="' + (form.hasKey ? '已保存 ' + esc(form.keyHint) + '，留空保持不变' : '粘贴 AppKey') + '"></label>' +
      requestBodyField;
    var _focusId = document.activeElement && document.activeElement.id;
    var _focusSel = null;
    try { if (_focusId && document.activeElement.setSelectionRange) _focusSel = [document.activeElement.selectionStart, document.activeElement.selectionEnd]; } catch (e) {}
    pane.innerHTML = pageHead('AI 配置管理', '模型提供商 · 密钥池 · 上游模型') +
      '<div class="ai-toolbar"><span class="ai-badge ok">GitHub 账号鉴权 · 私有 KV</span><button class="btn primary" data-ai-provider-new type="button">＋ 添加供应商</button><button class="btn ghost" data-ai-new type="button">＋ 新增独立模型</button></div>' +
      '<div class="home-card ai-provider-card"><div class="ai-provider-card-head"><div><h2>模型提供商</h2><div class="sub">参考 Codex 的 model provider：一个供应商提供一个模型资源池；Base URL、协议、API Key 与上游模型分开管理。</div></div></div>' + renderAIProviderList() + '</div>' +
      '<div class="home-card ai-legacy-card"><h2>独立模型（旧版兼容）</h2><div class="sub">旧模型仍可编辑、测试、使用与删除；新模型建议在供应商下管理。</div><div class="home-grid"><div class="home-card ai-legacy-form"><h3 id="ai-form-title">' + (editing ? '修改独立模型' : '新增独立模型') + '</h3><div class="ai-form-grid">' + legacyFields + '</div>' +
      '<div class="ai-form-actions"><button class="btn primary" data-ai-test-current type="button">测试模型</button><button class="btn" data-ai-save-model type="button">保存模型</button><button class="btn ghost" data-ai-new type="button">清空表单</button></div>' +
      '<div id="ai-detect" class="ai-detect"></div></div>' +
      '<div class="home-card"><h3>独立模型</h3>' + renderAIModelList() + '</div></div></div>' +
      renderPrivateRepoCard() + (state.aiProviderModal ? renderAIProviderModal() : '');
    if (_focusId) {
      var _fe = document.getElementById(_focusId);
      if (_fe) { try { _fe.focus(); if (_focusSel && _fe.setSelectionRange && _fe.type !== 'checkbox') _fe.setSelectionRange(_focusSel[0], _focusSel[1]); } catch (e) {} }
    }
    renderAIDetect();
  }
  async function loadAIConfig() {
    if (!state.authenticated) return null;
    var res = await aiFetch('/config');
    if (!res.ok) throw new Error(res.status === 401 ? '管理密钥无效' : '读取配置失败');
    var data = await res.json(); state.aiConfig = data.config; return state.aiConfig;
  }
  function aiFormModel(def) {
    var v = aiFormValues(); var id = state.aiEditingId || (folderSlug(v.vendor + '-' + v.model) || 'model') + '-' + Date.now().toString(36).slice(-5);
    return {
      id: id, vendor: v.vendor.trim(), model: v.model.trim(), base: v.base.trim(), key: v.key.trim(),
      protocol: v.protocol, relay: v.relay.trim(), reasoning: v.reasoning, requestBody: v.requestBody.trim(),
      hasKey: def && def.hasKey, keyHint: def && def.keyHint
    };
  }
  function aiModelSaveItem(x, def) {
    return { id: x.id, vendor: x.vendor, model: x.model, base: x.base, key: def ? def.key : '', protocol: x.protocol, relay: x.relay, reasoning: x.reasoning, requestBody: x.requestBody, hasKey: x.hasKey };
  }
  async function fetchAIModelList() {
    var v = aiFormValues(); var box = $('#ai-model-options'); if (!box) return;
    var pid = v.providerId || '';
    if (pid) {
      if (!aiProviderById(pid)) { toast('提供商不存在，请重新选择', 'fail'); return; }
    } else if (!v.base.trim()) { toast('请先填写 Base URL', 'fail'); return; }
    box.hidden = false; box.innerHTML = '<div class="home-empty">正在获取模型列表…</div>';
    try {
      var payload = pid ? { providerId: pid } : { id: state.aiEditingId || '', base: v.base.trim(), protocol: v.protocol, key: v.key.trim() };
      var res = await aiFetch('/models', { method: 'POST', body: JSON.stringify(payload) });
      var data = await res.json();
      if (!data.ok) throw new Error(data.error || '获取失败');
      state.aiModelList = data.models || [];
      box.innerHTML = state.aiModelList.length ? state.aiModelList.map(function (m) {
        return '<div class="ai-model-option"><span title="' + esc(m.id) + '">' + esc(m.id) + '</span><button class="btn use-btn" data-ai-model-fill="' + esc(m.id) + '" type="button">填入</button></div>';
      }).join('') : '<div class="home-empty">模型列表为空</div>';
    } catch (e) {
      box.innerHTML = '<div class="ai-test-fail">获取失败：' + esc(e.message || e) + '</div>';
    }
  }
  async function saveAIConfig(payload) {
    var res = await aiFetch('/config', { method: 'POST', body: JSON.stringify(payload) });
    var data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || '保存失败');
    state.aiConfig = data.config;
    return data.config;
  }
  async function saveAIModels(models, activeId) {
    return saveAIConfig({ models: models, activeId: activeId || (state.aiConfig && state.aiConfig.activeId) || '' });
  }
  async function saveAIProviderModal() {
    var m = state.aiProviderModal; if (!m) return;
    syncAIProviderModalFields();
    var f = m.fields;
    var name = String(f.name || '').trim(), base = String(f.baseUrl || '').trim();
    var existing = m.id ? aiProviderById(m.id) : null;
    if (!name) { toast('供应商名称必填', 'fail'); return; }
    if (!/^https?:\/\/\S+$/i.test(base)) { toast('地址需以 http:// 或 https:// 开头', 'fail'); return; }
    if (!String(f.key || '').trim() && !(existing && existing.hasKey)) { toast('请填写 API Key', 'fail'); return; }
    if (!m.models.length) { toast('请至少添加或选择一个模型', 'fail'); return; }
    var headers, query, requestBody;
    try {
      headers = aiParseObjectText(f.headersText, '附加 HTTP 请求头');
      query = aiParseObjectText(f.queryText, '查询参数');
      requestBody = String(f.bodyText || '').trim() ? JSON.stringify(aiParseObjectText(f.bodyText, '默认请求体')) : '';
    } catch (e) { toast(e.message || 'JSON 配置格式错误', 'fail'); return; }
    var id = existing ? existing.id : ('p-' + (folderSlug(name) || 'provider') + '-' + Date.now().toString(36).slice(-6));
    var next = { id: id, name: name, baseUrl: base, protocol: f.protocol || 'chat', key: String(f.key || '').trim(), headers: headers, query: query, requestBody: requestBody, enabled: existing ? existing.enabled !== false : true };
    var providers = aiProviders().map(aiProviderSafeItem);
    var idx = providers.findIndex(function (p) { return p.id === id; });
    if (idx >= 0) providers[idx] = next; else providers.push(next);
    var oldModels = aiProviderModels(id);
    var oldMap = {}; oldModels.forEach(function (x) { oldMap[x.model] = x; });
    var newModels = m.models.map(function (model, i) {
      var old = oldMap[model];
      var newId = (folderSlug(id + '-' + model) || 'model').slice(0, 70) + '-' + Date.now().toString(36).slice(-5) + i;
      return { id: old ? old.id : newId, providerId: id, model: model, reasoning: old ? (old.reasoning || 'auto') : 'auto', requestBody: old ? (old.requestBody || '') : '', lastTest: old ? (old.lastTest || null) : null };
    });
    var models = aiModels().filter(function (x) { return x.providerId !== id; }).map(aiModelSafeItem).concat(newModels);
    var activeId = state.aiConfig.activeId || '';
    if (!models.some(function (x) { return x.id === activeId; })) activeId = newModels[0] ? newModels[0].id : (models[0] ? models[0].id : '');
    try {
      await saveAIConfig({ providers: providers, models: models, activeId: activeId });
      if (state.aiProviderAutoTimer) { clearTimeout(state.aiProviderAutoTimer); state.aiProviderAutoTimer = 0; }
      state.aiProviderModal = null;
      document.body.classList.remove('ai-modal-open');
      toast('供应商已保存'); renderAIConfigPage();
    } catch (e) { toast('保存供应商失败：' + e.message, 'fail'); }
  }
  async function deleteAIProvider(id) {
    var p = aiProviderById(id); if (!p) return;
    var count = aiProviderModels(id).length;
    var ok = await confirmAction('删除供应商', '确定删除供应商「' + p.name + '」及其下 ' + count + ' 个模型？该操作不可撤销，API Key 也会一并删除。');
    if (!ok) return;
    var providers = aiProviders().filter(function (x) { return x.id !== id; }).map(aiProviderSafeItem);
    var models = aiModels().filter(function (m) { return m.providerId !== id; }).map(aiModelSafeItem);
    var activeId = state.aiConfig.activeId || '';
    if (!models.some(function (x) { return x.id === activeId; })) activeId = models[0] ? models[0].id : '';
    try {
      await saveAIConfig({ providers: providers, models: models, activeId: activeId });
      if (state.aiProviderModal && state.aiProviderModal.id === id) { state.aiProviderModal = null; document.body.classList.remove('ai-modal-open'); }
      if (state.aiModelProvider === id) state.aiModelProvider = '';
      toast('供应商已删除'); renderAIConfigPage();
    } catch (e) { toast('删除供应商失败：' + e.message, 'fail'); }
  }
  async function toggleAIProvider(id) {
    var p = aiProviderById(id); if (!p) return;
    var enabling = p.enabled === false;
    if (!enabling) {
      var ok = await confirmAction('停用供应商', '停用「' + p.name + '」后，其下 ' + aiProviderModels(id).length + ' 个模型不会再出现在聊天模型中；可随时重新启用。确定停用？');
      if (!ok) return;
    }
    var providers = aiProviders().map(function (x) { var item = aiProviderSafeItem(x); if (x.id === id) item.enabled = enabling; return item; });
    try {
      await saveAIConfig({ providers: providers, models: aiModels().map(aiModelSafeItem), activeId: state.aiConfig.activeId || '' });
      toast(enabling ? '供应商已启用' : '供应商已停用'); renderAIConfigPage();
    } catch (e) { toast((enabling ? '启用' : '停用') + '失败：' + e.message, 'fail'); }
  }
  async function testAIProvider(id) {
    var p = aiProviderById(id); if (!p) return;
    var models = aiProviderModels(id);
    if (!models.length) { toast('这个供应商还没有模型，无法测试', 'fail'); return; }
    state.aiProviderTests = state.aiProviderTests || {};
    state.aiProviderTests[id] = { loading: true };
    renderAIConfigPage();
    try {
      var res = await aiFetch('/test', { method: 'POST', body: JSON.stringify({ id: models[0].id }) });
      var data = await res.json();
      state.aiProviderTests[id] = { loading: false, ok: !!data.ok, latency: data.latency || 0, error: data.error || '' };
      toast(data.ok ? '测试成功 · ' + (data.latency || 0) + ' ms' : '测试失败：' + (data.error || '未知错误'), data.ok ? 'ok' : 'fail');
    } catch (e) {
      state.aiProviderTests[id] = { loading: false, ok: false, error: e.message || String(e) };
      toast('测试失败：' + (e.message || e), 'fail');
    }
    if (state.view === 'ai-config') renderAIConfigPage();
  }
  async function testAIProviderDraft() {
    var m = state.aiProviderModal; if (!m) return;
    syncAIProviderModalFields();
    var f = m.fields;
    if (!/^https?:\/\/\S+$/i.test(f.baseUrl.trim())) { m.test = { ok: false, error: '地址需以 http:// 或 https:// 开头' }; renderAIConfigPage(); return; }
    if (!f.key.trim() && !(m.id && aiProviderById(m.id) && aiProviderById(m.id).hasKey)) { m.test = { ok: false, error: '请先填写 API Key' }; renderAIConfigPage(); return; }
    if (!m.models.length) { m.test = { ok: false, error: '请先添加至少一个模型' }; renderAIConfigPage(); return; }
    var headers, query, requestBody;
    try {
      headers = aiParseObjectText(f.headersText, '附加 HTTP 请求头');
      query = aiParseObjectText(f.queryText, '查询参数');
      requestBody = f.bodyText.trim() ? JSON.stringify(aiParseObjectText(f.bodyText, '默认请求体')) : '';
    } catch (e) { m.test = { ok: false, error: e.message }; renderAIConfigPage(); return; }
    m.test = { ok: false, loading: true };
    renderAIConfigPage();
    try {
      var payload = { base: f.baseUrl.trim(), protocol: f.protocol || 'chat', key: f.key.trim(), model: m.models[0], headers: headers, query: query, requestBody: requestBody };
      if (m.id) payload.providerId = m.id;
      var res = await aiFetch('/test', { method: 'POST', body: JSON.stringify(payload) });
      var data = await res.json();
      if (!state.aiProviderModal || state.aiProviderModal !== m) return;
      m.test = data.ok ? { ok: true, latency: data.latency || 0, sample: data.sample || '' } : { ok: false, error: data.error || '未知错误' };
    } catch (e) { if (state.aiProviderModal === m) m.test = { ok: false, error: e.message || String(e) }; }
    if (state.view === 'ai-config') renderAIConfigPage();
  }
  async function saveAIModel() {
    var cur = aiModels().find(function (m) { return m.id === state.aiEditingId; });
    var v = aiFormValues();
    var providerId = v.providerId || '';
    var provider = providerId ? aiProviderById(providerId) : null;
    if (providerId && !provider) { toast('请选择有效的提供商', 'fail'); return; }
    var modelName = String(v.model || '').trim();
    if (!modelName) { toast('模型名必填', 'fail'); return; }
    var requestBody = '';
    if (v.requestBody) {
      try {
        var rb = JSON.parse(v.requestBody);
        if (!rb || typeof rb !== 'object' || Array.isArray(rb)) throw new Error('not object');
        requestBody = JSON.stringify(rb);
      } catch (e) { toast('附加请求体必须是 JSON 对象', 'fail'); return; }
    }
    var id = state.aiEditingId || (folderSlug((provider ? provider.name : v.vendor) + '-' + modelName) || 'model') + '-' + Date.now().toString(36).slice(-5);
    var m;
    if (providerId) {
      m = { id: id, providerId: providerId, model: modelName, reasoning: v.reasoning || 'auto', requestBody: requestBody, key: '', hasKey: true };
      if (!cur || cur.providerId !== providerId) { m.vendor = ''; m.base = ''; m.protocol = 'chat'; m.relay = ''; }
    } else {
      if (!v.vendor.trim() || !v.base.trim()) { toast('厂商、模型名、Base URL 必填', 'fail'); return; }
      if (!v.key.trim() && !(cur && cur.hasKey)) { toast('请填写 AppKey', 'fail'); return; }
      m = { id: id, providerId: '', vendor: v.vendor.trim(), model: modelName, base: v.base.trim(), key: v.key.trim(), protocol: v.protocol, relay: v.relay.trim(), reasoning: v.reasoning || 'auto', requestBody: requestBody, hasKey: cur && cur.hasKey };
    }
    var models = aiModels().map(function (x) { return aiModelSafeItem(x); });
    var ix = models.findIndex(function (x) { return x.id === m.id; });
    if (ix >= 0) models[ix] = m; else models.push(m);
    try {
      await saveAIModels(models, m.id);
      state.aiEditingId = m.id; state.aiModelProvider = providerId;
      toast('模型已保存'); renderAIConfigPage();
    } catch (e) { toast('保存失败：' + e.message, 'fail'); }
  }
  async function testAIModel(id, key) {
    var m = aiModels().find(function (x) { return x.id === id; });
    if (!m && !state.aiEditingId) { toast('请先保存模型', 'fail'); return; }
    var target = m ? m.id : state.aiEditingId;
    state.aiTestResult = null; renderAIDetect();
    var box = $('#ai-detect'); if (box) box.innerHTML = '<div class="home-empty">测试中，正在询问模型身份…</div>';
    try {
      var res = await aiFetch('/test', { method: 'POST', body: JSON.stringify({ id: target, key: key || '' }) });
      var data = await res.json(); state.aiTestResult = data; renderAIDetect();
      if (data.ok) {
        var models = aiModels().map(aiModelSafeItem);
        var ix = models.findIndex(function (x) { return x.id === target; });
        if (ix >= 0) { models[ix].lastTest = { ok: true, vendor: data.detected && data.detected.vendor, model: data.detected && data.detected.model, at: new Date().toISOString() }; await saveAIModels(models).catch(function () {}); }
      }
    } catch (e) { state.aiTestResult = { ok: false, error: e.message }; renderAIDetect(); }
  }
  async function revealAIKey(id) { toast('出于安全考虑，API Key 不会在浏览器中显示；请在「修改」中填写新值替换', 'fail'); }
  async function copyAIKey(id) { toast('出于安全考虑，API Key 不再返回浏览器', 'fail'); }
  async function deleteAIModel(id) { var ok = await confirmAction('删除模型', '确定删除该模型配置？提供商模型的 API Key 由提供商管理，不会被删除。独立模型的 AppKey 会随模型删除。'); if (!ok) return; try { await saveAIModels(aiModels().filter(function (m) { return m.id !== id; }).map(aiModelSafeItem), state.aiConfig.activeId === id ? '' : state.aiConfig.activeId); if (state.aiEditingId === id) state.aiEditingId = ''; toast('已删除'); renderAIConfigPage(); } catch (e) { toast('删除失败：' + e.message, 'fail'); } }
  var AI_CHAT_KEY = 'studio_ai_sessions_v2';
  function chatMakeSession() {
    return { id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title: '新对话', messages: [], modelId: '', reasoning: '', dirId: '', categoryId: '', tags: [], createdAt: Date.now(), updatedAt: Date.now() };
  }
  function chatStoreDefaults(store) {
    store = store && typeof store === 'object' ? store : {};
    store.sessions = Array.isArray(store.sessions) ? store.sessions : [];
    store.dirs = Array.isArray(store.dirs) ? store.dirs : [];
    store.categories = Array.isArray(store.categories) ? store.categories.filter(function (c) { return c && c.id; }).map(function (c) { return { id: String(c.id), name: String(c.name || '分类'), parentId: String(c.parentId || ''), createdAt: Number(c.createdAt) || Date.now(), updatedAt: Number(c.updatedAt) || Date.now() }; }) : [];
    store.trash = Array.isArray(store.trash) ? store.trash : [];
    store.tombstones = Array.isArray(store.tombstones) ? store.tombstones : [];
    store.trashTombstones = Array.isArray(store.trashTombstones) ? store.trashTombstones : [];
    store.active = String(store.active || '');
    return store;
  }
  function chatNormalizeSession(s, mi) {
    var seenMsg = Object.create(null);
    function freshMsgId() {
      var id;
      do { id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); } while (seenMsg[id]);
      return id;
    }
    var msgs = Array.isArray(s.messages) ? s.messages.filter(function (m) { return m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string'; }).map(function (m, i) {
      var mid = String(m.id || freshMsgId());
      if (seenMsg[mid]) mid = freshMsgId();
      seenMsg[mid] = true;
      return { id: mid, role: m.role, content: m.content, at: Number(m.at) || ((Number(s.createdAt) || Date.now()) + i * 1000), duration: Number(m.duration) || 0, updatedAt: Number(m.updatedAt) || Number(m.at) || Date.now(), quote: m.quote && typeof m.quote === 'object' ? { role: m.quote.role, content: String(m.quote.content || ''), at: Number(m.quote.at) || 0, mid: m.quote.mid || '' } : null };
    }) : [];
    return {
      id: String(s.id), title: s.title || '新对话', messages: msgs, modelId: s.modelId || '', reasoning: s.reasoning || '',
      dirId: String(s.dirId || ''), categoryId: String(s.categoryId || ''), tags: Array.isArray(s.tags) ? s.tags.map(String) : [],
      deletedMessages: Array.isArray(s.deletedMessages) ? s.deletedMessages.map(String) : [],
      createdAt: Number(s.createdAt) || Date.now(), updatedAt: Number(s.updatedAt) || Date.now()
    };
  }
  function chatLoadStore() {
    if (state.aiSessions) return state.aiSessions;
    var store = null;
    try {
      var rawStore = localStorage.getItem(AI_CHAT_KEY);
      if (rawStore) store = JSON.parse(rawStore);
    } catch (e) {
      try { var badRaw = localStorage.getItem(AI_CHAT_KEY); if (badRaw) localStorage.setItem(AI_CHAT_KEY + '_corrupt_backup', badRaw); } catch (err) {}
      try { toast('本机 AI 聊天记录解析失败，已保留损坏数据备份并使用空会话', 'fail'); } catch (err) {}
      store = null;
    }
    store = chatStoreDefaults(store);
    store.sessions = store.sessions.filter(function (s) { return s && s.id; }).map(chatNormalizeSession);
    if (!store.sessions.length) { var ns = chatMakeSession(); store.sessions.push(ns); store.active = ns.id; }
    if (!store.sessions.some(function (x) { return x.id === store.active; })) store.active = store.sessions[0].id;
    state.aiSessions = store;
    return store;
  }
  var chatWriteWarned = false;
  function chatWriteLocal() {
    if (!state.aiSessions) return false;
    var ok = false;
    try { ok = safeStore(AI_CHAT_KEY, JSON.stringify(state.aiSessions)); } catch (e) { ok = false; }
    if (!ok && !chatWriteWarned) {
      chatWriteWarned = true;
      try { toast('本机聊天存储写入失败（可能空间不足或处于隐私模式），请尽快同步到私有仓库', 'fail'); } catch (e) {}
    }
    return ok;
  }
  function chatPersistSoon() { clearTimeout(state.aiSync.persistTimer); state.aiSync.persistTimer = setTimeout(chatPersist, 600); }
  function chatPersist() {
    if (!state.authenticated && !state.aiSessions) return;
    chatWriteLocal();
    scheduleChatSync();
    scheduleChatBackup();
  }
  function chatWorkspacePayload() {
    var st = chatLoadStore();
    return { sessions: st.sessions.filter(function (s) { return (s.messages || []).length > 0 || (s.deletedMessages || []).length > 0; }), dirs: st.dirs, categories: st.categories, trash: st.trash, tombstones: st.tombstones, trashTombstones: st.trashTombstones };
  }
  function chatClientId() {
    var id = '';
    try { id = sessionStorage.getItem('studio_ai_client_id') || ''; if (!id) { id = 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); sessionStorage.setItem('studio_ai_client_id', id); } } catch (e) { id = 'w' + Math.random().toString(36).slice(2, 10); }
    return id;
  }
  function chatSyncStatus() {
    var el = $('#chat-sync-status'); if (!el) return;
    var st = state.aiSync || {};
    el.classList.toggle('on', !!st.connected);
    el.title = st.connected ? '已连接实时同步' : '正在连接实时同步';
    el.textContent = st.connected ? '已同步' : '同步中';
    var ps = $('#private-sync-state');
    if (ps) ps.textContent = st.connected ? '实时同步已连接 · 私有仓库自动备份' : '实时同步连接中';
  }
  function chatSyncSend(obj) {
    var ws = state.aiSync.ws;
    if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(obj)); return true; } catch (e) {} }
    return false;
  }
  function scheduleChatSync() {
    if (!state.authenticated || state.aiSync.applying) return;
    clearTimeout(state.aiSync.timer);
    state.aiSync.timer = setTimeout(chatPushSync, 320);
  }
  function chatPushSync() {
    if (!state.aiSessions) { try { chatLoadStore(); } catch (e) {} }
    if (!state.aiSessions) return;
    var payload = chatWorkspacePayload();
    var op = { type: 'sync', clientId: state.aiSync.clientId, state: payload };
    if (chatSyncSend(op)) { chatSyncStatus(); return; }
    clearTimeout(state.aiSync.httpTimer);
    state.aiSync.httpTimer = setTimeout(function () {
      aiFetch('/sync/op', { method: 'POST', body: JSON.stringify(op) }).then(function (r) { return r.json(); }).then(function (d) { if (d.ok && d.state) chatApplyRemote(d.state); }).catch(function () {});
    }, 200);
  }
  function chatMergeMessage(a, b) {
    var map = new Map();
    [].concat(a || [], b || []).forEach(function (m) { if (!m || !m.id) return; var o = map.get(m.id); if (!o || Number(m.updatedAt || m.at || 0) >= Number(o.updatedAt || o.at || 0)) map.set(m.id, m); });
    return Array.from(map.values()).sort(function (x, y) { return Number(x.at || 0) - Number(y.at || 0); });
  }
  function chatMergeSession(a, b) {
    if (!a) return chatNormalizeSession(b);
    if (!b) return a;
    var delSource = Number(b.updatedAt || 0) >= Number(a.updatedAt || 0) ? b : a;
    var dels = new Set([].concat(delSource.deletedMessages || []).map(String));
    var messages = chatMergeMessage(a.messages, b.messages).filter(function (m) { return !dels.has(String(m.id)); });
    var newer = Number(b.updatedAt || 0) >= Number(a.updatedAt || 0) ? b : a;
    var out = Object.assign({}, a, newer, { id: String(a.id || b.id), messages: messages, deletedMessages: Array.from(dels), updatedAt: Math.max(Number(a.updatedAt || 0), Number(b.updatedAt || 0)) });
    return chatNormalizeSession(out);
  }
  function chatMergeList(a, b) {
    var m = new Map((a || []).map(function (x) { return [x.id, x]; }));
    (b || []).forEach(function (x) { if (!x || !x.id) return; var old = m.get(x.id); if (!old || Number(x.updatedAt || 0) >= Number(old.updatedAt || 0)) m.set(x.id, x); });
    return Array.from(m.values());
  }
  function chatMergeWorkspace(local, remote) {
    var out = chatStoreDefaults({});
    var smap = new Map();
    (local.sessions || []).forEach(function (s) { smap.set(s.id, chatNormalizeSession(s)); });
    (remote.sessions || []).forEach(function (s) { smap.set(s.id, chatMergeSession(smap.get(s.id), chatNormalizeSession(s))); });
    var tomb = new Set([].concat(local.tombstones || [], remote.tombstones || []).map(String));
    var trashTomb = new Set([].concat(local.trashTombstones || [], remote.trashTombstones || []).map(String));
    out.sessions = Array.from(smap.values()).filter(function (s) { return !tomb.has(String(s.id)); });
    out.dirs = chatMergeList(local.dirs, remote.dirs);
    out.categories = chatMergeList(local.categories, remote.categories);
    out.trash = chatMergeList(local.trash, remote.trash).filter(function (x) { return !trashTomb.has(String(x.id)); });
    out.tombstones = Array.from(tomb);
    out.trashTombstones = Array.from(trashTomb);
    out.active = local.active && out.sessions.some(function (s) { return s.id === local.active; }) ? local.active : ((out.sessions[0] && out.sessions[0].id) || '');
    out.sessions = out.sessions.filter(function (s) { return (s.messages || []).length > 0 || s.id === out.active; });
    if (!out.sessions.length) { var ns = chatMakeSession(); out.sessions.push(ns); out.active = ns.id; }
    return out;
  }
  function chatApplyRemote(remote) {
    if (!remote || !Array.isArray(remote.sessions)) return;
    state.aiSync.leases = remote.leases && typeof remote.leases === 'object' ? remote.leases : {};
    Object.keys(state.aiSync.pendingLease || {}).forEach(function (sid) {
      var p = state.aiSync.pendingLease[sid], l = state.aiSync.leases[sid];
      if (!p) return;
      if (l && l.clientId === state.aiSync.clientId) { clearTimeout(p.timer); delete state.aiSync.pendingLease[sid]; p.resolve(true); }
      else if (l && l.until > Date.now() && l.clientId !== state.aiSync.clientId) { clearTimeout(p.timer); delete state.aiSync.pendingLease[sid]; p.resolve(false); }
    });
    if (state.aiStream) { chatSyncStatus(); return; }
    state.aiSync.applying = true;
    try {
      var local = chatLoadStore();
      var merged = chatMergeWorkspace(local, remote);
      state.aiSessions = merged;
      chatWriteLocal();
      if (!state.aiSync.backupScheduledOnce && merged.sessions.some(function (s) { return (s.messages || []).length; })) { state.aiSync.backupScheduledOnce = true; scheduleChatBackup(); }
    } finally { state.aiSync.applying = false; }
    var input = document.activeElement;
    if (state.softRefreshActive) { chatSyncStatus(); return; }
    var typing = !!(input && /^(INPUT|TEXTAREA|SELECT)$/.test(input.tagName || ''));
    if (state.view === 'ai-chat' && !typing && !state.aiStream) renderAIChatPage();
    else if (state.view === 'ai-history' && !typing) renderAIHistoryPage();
    else if (state.view === 'ai-trash' && !typing) renderAITrashPage();
    else { updateChatControls(); chatSyncStatus(); }
  }
  function chatAcquireLease(sid) {
    if (!state.aiSync.connected) return Promise.resolve(true);
    var l = state.aiSync.leases[sid];
    if (l && l.clientId === state.aiSync.clientId) return Promise.resolve(true);
    if (l && Number(l.until) > Date.now() && l.clientId !== state.aiSync.clientId) return Promise.resolve(false);
    if (state.aiSync.pendingLease[sid]) return state.aiSync.pendingLease[sid].promise;
    var resolveFn;
    var promise = new Promise(function (res) { resolveFn = res; });
    var timer = setTimeout(function () { var p = state.aiSync.pendingLease[sid]; if (p) { delete state.aiSync.pendingLease[sid]; p.resolve(false); } }, 2500);
    state.aiSync.pendingLease[sid] = { resolve: resolveFn, timer: timer, promise: promise };
    chatSyncSend({ type: 'lease', action: 'acquire', sessionId: sid, clientId: state.aiSync.clientId });
    return promise;
  }
  function chatReleaseLease(sid) {
    if (!sid) return;
    delete state.aiSync.leases[sid];
    chatSyncSend({ type: 'lease', action: 'release', sessionId: sid, clientId: state.aiSync.clientId });
  }
  function chatLeaseFor(sid) { return state.aiSync.leases[sid] || null; }
  function chatLockedByOther(sid) {
    var l = chatLeaseFor(sid);
    return !!(l && l.clientId !== state.aiSync.clientId && Number(l.until) > Date.now());
  }
  function scheduleChatBackup() {
    if (!state.authenticated || !state.aiSync.backupEnabled) return;
    clearTimeout(state.aiSync.backupTimer);
    state.aiSync.backupTimer = setTimeout(chatBackupNow, 20000);
  }
  function chatBackupNow(force) {
    if (!state.authenticated || !state.aiSync.backupEnabled) return Promise.resolve(false);
    if (!force && !state.aiSync.connected) return Promise.resolve(false);
    var repo = state.aiSync.backupRepo;
    if (!repo) return Promise.resolve(false);
    return aiFetch('/private/repos/' + encodeURIComponent(repo) + '/sync', { method: 'POST', body: JSON.stringify({ state: chatWorkspacePayload(), force: !!force }) })
      .then(function (r) { return r.json(); }).then(function (d) { if (d.ok) { state.aiSync.lastBackup = Date.now(); } return !!d.ok; }).catch(function () { return false; });
  }
  function chatBackupTo(name, force) {
    if (!name || !state.authenticated) return Promise.resolve(false);
    return aiFetch('/private/repos/' + encodeURIComponent(name) + '/sync', { method: 'POST', body: JSON.stringify({ state: chatWorkspacePayload(), force: !!force }) })
      .then(function (r) { return r.json(); }).then(function (d) { if (d.ok) { state.aiSync.repos = d.repos || state.aiSync.repos; state.aiSync.lastBackup = Date.now(); } return !!d.ok; }).catch(function () { return false; });
  }
  function chatConnectSync() {
    if (!state.authenticated || state.aiSync.connecting) return;
    state.aiSync.clientId = chatClientId();
    state.aiSync.connecting = true;
    chatSyncStatus();
    aiFetch('/sync/ticket', { method: 'POST' }).then(function (r) { return r.json(); }).then(function (d) {
      if (!d.ok || !d.ticket) throw new Error(d.error || 'ticket failed');
      var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      var ws = new WebSocket(proto + '//studio-ai.gmyyds2022.workers.dev/sync/ws?ticket=' + encodeURIComponent(d.ticket));
      state.aiSync.ws = ws;
      ws.onopen = function () { state.aiSync.connected = true; state.aiSync.connecting = false; chatSyncStatus(); try { chatLoadStore(); } catch (e) {} chatPushSync(); };
      ws.onmessage = function (e) { var d; try { d = JSON.parse(e.data); } catch (err) { return; } if (d.type === 'state') chatApplyRemote(d.state); };
      ws.onclose = function () { state.aiSync.connected = false; state.aiSync.ws = null; state.aiSync.connecting = false; chatSyncStatus(); clearTimeout(state.aiSync.reconnect); state.aiSync.reconnect = setTimeout(chatConnectSync, 4000); };
      ws.onerror = function () { try { ws.close(); } catch (e) {} };
    }).catch(function () { state.aiSync.connecting = false; clearTimeout(state.aiSync.reconnect); state.aiSync.reconnect = setTimeout(chatConnectSync, 5000); });
  }
  function chatLoadBackupConfig() {
    if (!state.authenticated) return Promise.resolve();
    return aiFetch('/private/repos').then(function (r) { return r.json(); }).then(function (d) {
      if (!d || d.ok === false) throw new Error((d && d.error) || 'load_repos_failed');
      state.aiSync.loadError = '';
      var list = Array.isArray(d.repos) ? d.repos : [];
      var primary = list.find(function (x) { return x.primary; }) || list[0];
      state.aiSync.repos = list;
      state.aiSync.backupRepo = primary ? primary.name : '';
      state.aiSync.backupEnabled = !!primary;
      if (primary && state.aiSessions && state.aiSessions.sessions.some(function (x) { return (x.messages || []).length; })) scheduleChatBackup();
      return list;
    }).catch(function (err) { state.aiSync.loadError = (err && err.message) || 'load_repos_failed'; return []; });
  }
  function chatActive() { var st = chatLoadStore(); var s = st.sessions.find(function (x) { return x.id === st.active; }); if (!s) { s = st.sessions[0]; st.active = s.id; } return s; }
  function chatTitleFrom(text) { var t = String(text || '').replace(/\s+/g, ' ').trim(); if (t.length > 24) t = t.slice(0, 24) + '…'; return t || '新对话'; }
  var CHAT_LANG_ALIASES = {
    js: 'JavaScript', javascript: 'JavaScript', jsx: 'JSX', ts: 'TypeScript', typescript: 'TypeScript', tsx: 'TSX',
    py: 'Python', python: 'Python', sh: 'Bash', bash: 'Bash', shell: 'Bash', zsh: 'Bash',
    yml: 'YAML', yaml: 'YAML', json: 'JSON', jsonc: 'JSON', html: 'HTML', htm: 'HTML', xml: 'XML',
    css: 'CSS', scss: 'SCSS', less: 'LESS', sql: 'SQL', md: 'Markdown', markdown: 'Markdown',
    dockerfile: 'Dockerfile', docker: 'Dockerfile', go: 'Go', golang: 'Go', java: 'Java', c: 'C', cpp: 'C++',
    'c++': 'C++', rust: 'Rust', rs: 'Rust', php: 'PHP', ruby: 'Ruby', rb: 'Ruby', kotlin: 'Kotlin', kt: 'Kotlin',
    swift: 'Swift', lua: 'Lua', nginx: 'Nginx', toml: 'TOML', ini: 'INI', powershell: 'PowerShell', ps1: 'PowerShell',
    vue: 'Vue', graphql: 'GraphQL', prisma: 'Prisma', text: 'TEXT', plaintext: 'TEXT', txt: 'TEXT'
  };
  function chatLangLabel(hint, code) {
    var h = String(hint || '').trim().toLowerCase().replace(/^language-/, '').split(/[\s,;]+/)[0];
    if (h && CHAT_LANG_ALIASES[h]) return { key: h, label: CHAT_LANG_ALIASES[h] };
    if (h && h !== 'text' && h !== 'plaintext') return { key: h, label: h.toUpperCase() };
    var c = String(code || '').trim();
    if (!c) return { key: 'text', label: 'TEXT' };
    if (/^[\[{]/.test(c)) { try { JSON.parse(c); return { key: 'json', label: 'JSON' }; } catch (e) {} }
    if (/^\s*FROM\s+\S+/im.test(c) && /^\s*(RUN|CMD|COPY|ADD|ENV|WORKDIR|ENTRYPOINT)\s/im.test(c)) return { key: 'dockerfile', label: 'Dockerfile' };
    if (/^\s*#!.*\b(bash|sh)\b/im.test(c) || /^\s*(set\s+-[a-z]*e|echo\s+|export\s+\w+=|if\s+\[|fi\s*$|then\s*$)/m.test(c)) return { key: 'bash', label: 'Bash' };
    if (/^\s*(def\s+\w+\s*\(|class\s+\w+.*:|import\s+\w+|from\s+\S+\s+import\s+)/m.test(c)) return { key: 'python', label: 'Python' };
    if (/^\s*(package\s+\w+|func\s+\w+\s*\()/m.test(c)) return { key: 'go', label: 'Go' };
    if (/^\s*(public\s+class|private\s+\w+\s+\w+\s*\(|import\s+java\.)/m.test(c)) return { key: 'java', label: 'Java' };
    if (/#include\s*[<"]/.test(c)) return { key: 'cpp', label: 'C++' };
    if (/^\s*(SELECT|INSERT\s+INTO|UPDATE\s+\w+\s+SET|CREATE\s+TABLE|ALTER\s+TABLE)\b/im.test(c)) return { key: 'sql', label: 'SQL' };
    if (/^\s*<(!doctype|html|[a-z][a-z0-9-]*)[\s>]/i.test(c)) return { key: 'html', label: 'HTML' };
    if (/^\s*(interface\s+\w+|type\s+\w+\s*=|enum\s+\w+)/m.test(c)) return { key: 'ts', label: 'TypeScript' };
    if (/^\s*(const|let|var|function|export|import)\b/m.test(c) && /[=;(){}]/.test(c)) return { key: 'js', label: 'JavaScript' };
    if (/^\s*[.#]?[\w-]+\s*\{[^}]*:[^}]*;?/m.test(c)) return { key: 'css', label: 'CSS' };
    if (/^\s*[\w.-]+\s*:\s*.+/m.test(c) && !/[{}]/.test(c)) return { key: 'yaml', label: 'YAML' };
    if (/^\s*#{1,4}\s+\S/m.test(c)) return { key: 'markdown', label: 'Markdown' };
    return { key: 'text', label: 'TEXT' };
  }
  function chatParseBlocks(text) {
    var raw = String(text || ''), out = [], last = 0, m;
    var re = /```([^\n`]*)\n([\s\S]*?)```/g;
    while ((m = re.exec(raw))) {
      var before = raw.slice(last, m.index);
      if (before.trim()) out.push({ type: 'text', text: before });
      out.push({ type: 'code', code: String(m[2] || '').replace(/\n$/, ''), lang: chatLangLabel(m[1], m[2]) });
      last = re.lastIndex;
    }
    var tail = raw.slice(last);
    if (tail.trim() || !out.length) out.push({ type: 'text', text: tail || ' ' });
    return out;
  }
  function chatCodeLineCount(code) { var c = String(code || '').replace(/\n$/, ''); return c ? c.split('\n').length : 0; }
  function chatPrismLang(key) {
    var map = { js: 'javascript', ts: 'typescript', html: 'markup', htm: 'markup', xml: 'markup', dockerfile: 'docker', docker: 'docker', sh: 'bash', shell: 'bash', zsh: 'bash', yml: 'yaml', md: 'markdown', 'c++': 'cpp', cxx: 'cpp', plaintext: 'text', txt: 'text' };
    var k = map[String(key || '').toLowerCase()] || String(key || '').toLowerCase();
    if (window.Prism && Prism.languages && Prism.languages[k]) return k;
    return 'text';
  }
  function chatCodeHtml(block, codeId) {
    var code = String(block.code || '').replace(/\n$/, '');
    var lines = chatCodeLineCount(code);
    var gutter = '';
    for (var i = 1; i <= lines; i++) gutter += '<span>' + i + '</span>';
    var plang = chatPrismLang(block.lang.key);
    return '<div class="ai-codeblock" data-code-id="' + esc(codeId) + '">' +
      '<div class="ai-code-head"><span class="ai-code-lines">' + lines + ' 行</span>' +
      '<span class="ai-code-tools"><button data-code-copy type="button">复制</button><button data-code-top type="button">行首</button><button data-code-collapse type="button">折叠</button><button data-code-full type="button">全屏</button></span>' +
      '<span class="ai-code-lang">' + esc(block.lang.label) + '</span></div>' +
      '<div class="ai-code-scroll"><div class="ai-code-body"><div class="ai-code-gutter" aria-hidden="true">' + gutter + '</div>' +
      '<pre class="ai-code"><code class="language-' + plang + '" data-lang="' + esc(block.lang.key) + '">' + esc(code) + '</code></pre></div></div></div>';
  }
  function chatFormatDateTime(ts) {
    var d = new Date(Number(ts) || Date.now());
    function p(n) { return n < 10 ? '0' + n : String(n); }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function chatFormatDuration(ms) {
    ms = Number(ms) || 0; if (!ms) return '';
    if (ms < 1000) return (ms / 1000).toFixed(1) + 's';
    if (ms < 60000) return (ms / 1000).toFixed(1) + 's';
    return Math.floor(ms / 60000) + 'm ' + Math.round((ms % 60000) / 1000) + 's';
  }
  function chatMsgFormat(content) {
    var c = String(content || '');
    if (/```/.test(c)) return '含代码块';
    if (/(^|\n)\s*(#{1,4}\s|[-*+]\s|\d+\.\s|>\s)/.test(c)) return 'Markdown';
    return '纯文本';
  }
  function chatMsgStats(content) {
    var c = String(content || '');
    return { lines: c.split('\n').length, chars: c.length };
  }
  function chatContentHtml(text, mid) {
    var blocks = chatParseBlocks(text), out = '', ci = 0;
    blocks.forEach(function (b) {
      if (b.type === 'code') out += chatCodeHtml(b, (mid || 'm') + '-' + ci++);
      else out += '<div class="ai-text">' + esc(b.text) + '</div>';
    });
    return out || '<div class="ai-text"> </div>';
  }
  function chatMsgHtml(m) {
    var role = m.role === 'user' ? 'user' : 'assistant';
    var st = chatMsgStats(m.content), fmt = chatMsgFormat(m.content);
    var actions = '<div class="ai-msg-meta"><span class="ai-msg-time">' + esc(chatFormatDateTime(m.at)) + '</span><span class="ai-msg-stats">' + st.lines + ' 行 · ' + st.chars + ' 字符</span><span class="ai-msg-format">' + esc(fmt) + '</span>' + (m.role === 'assistant' ? '<span class="ai-msg-duration">' + (m.duration ? '耗时 ' + chatFormatDuration(m.duration) : '') + '</span>' : '') + '<span class="ai-msg-actions">' +
      '<button data-copy-msg="' + esc(m.id || '') + '" type="button">复制</button>' +
      '<button data-quote-msg="' + esc(m.id || '') + '" type="button">引用</button>' +
      '<button data-msg-top="' + esc(m.id || '') + '" type="button">行首</button>' +
      '<button data-msg-fold="' + esc(m.id || '') + '" type="button">折叠</button>' +
      '<button data-msg-format="' + esc(m.id || '') + '" type="button">格式</button>' +
      '<button data-msg-full="' + esc(m.id || '') + '" type="button">全屏</button>' +
      '<button class="danger" data-del-msg="' + esc(m.id || '') + '" type="button">删除</button></span></div>';
    return '<div class="ai-msg ' + role + '" data-mid="' + esc(m.id || '') + '"><div class="ai-msg-stack"><div class="ai-msg-body">' + chatQuoteInMsg(m) + chatContentHtml(m.content, m.id) + '</div>' + actions + '</div></div>';
  }
  function openChatMsgFormat(mid) {
    var s = chatActive();
    var m = s.messages.find(function (x) { return x.id === mid; });
    if (!m) return;
    var st = chatMsgStats(m.content), fmt = chatMsgFormat(m.content);
    var dlg = document.createElement('dialog');
    dlg.setAttribute('aria-label', '消息格式');
    dlg.className = 'dlg ai-chat-dialog';
    dlg.innerHTML = '<div class="dlg-form"><div class="ai-chat-dlg-head"><h2>消息格式</h2><button class="btn ghost" data-chat-dlg-close type="button">关闭</button></div>' +
      '<div class="ai-chat-dlg-sub">' + esc(fmt) + ' · ' + st.lines + ' 行 · ' + st.chars + ' 字符</div>' +
      '<textarea class="input chat-format-raw" readonly></textarea>' +
      '<div class="dlg-actions"><button class="btn ghost" data-chat-dlg-close type="button">关闭</button><button class="btn primary" data-chat-format-copy type="button">复制全文</button></div></div>';
    document.body.appendChild(dlg);
      ensureDialogRemovedOnClose(dlg);
    var ta = dlg.querySelector('.chat-format-raw'); ta.value = m.content;
    dlg.querySelectorAll('[data-chat-dlg-close]').forEach(function (b) { b.onclick = function () { closeChatDialog(dlg); }; });
    dlg.querySelector('[data-chat-format-copy]').onclick = function () { copyText(m.content); };
    dlg.addEventListener('click', function (e) { if (e.target === dlg) closeChatDialog(dlg); });
    dlg.showModal();
  }
  function highlightChatCodeBlocks(root) {
    if (!window.Prism || !root) return;
    if (!Prism.languages.text) Prism.languages.text = {};
    var nodes = root.querySelectorAll ? root.querySelectorAll('pre.ai-code code') : [];
    nodes.forEach(function (code) {
      if (code.getAttribute('data-highlighted') === '1') return;
      var lang = code.getAttribute('data-lang') || 'text';
      if (!Prism.languages[lang]) lang = 'text';
      code.className = 'language-' + lang;
      try { Prism.highlightElement(code); code.setAttribute('data-highlighted', '1'); } catch (e) {}
    });
  }
  function chatCollectCode(session) {
    var out = [];
    (session.messages || []).forEach(function (m) {
      var ci = 0;
      chatParseBlocks(m.content).forEach(function (b) {
        if (b.type !== 'code') return;
        out.push({ id: m.id + '-' + ci, mid: m.id, index: ci, role: m.role, code: b.code, lang: b.lang });
        ci++;
      });
    });
    return out;
  }
  function chatMessageExportBody(m) {
    var out = '';
    if (m.quote) {
      var quoteLines = String(m.quote.content || '').split('\n').map(function (line) { return '> ' + line; }).join('\n');
      out += '> 引用' + (m.quote.role === 'user' ? '我的消息' : '机器人回复') + (m.quote.at ? ' · ' + chatFormatDateTime(m.quote.at) : '') + '：\n' + quoteLines + '\n\n';
    }
    return out + String(m.content || '') + '\n\n';
  }
  function chatToMarkdown(session) {
    var out = '# ' + (session.title || '对话') + '\n\n';
    (session.messages || []).forEach(function (m) {
      out += '## ' + (m.role === 'user' ? '我' : 'AI') + ' · ' + chatFormatDateTime(m.at) + '\n\n' + chatMessageExportBody(m);
    });
    return out;
  }
  function chatCodesToMarkdown(list) {
    return list.map(function (c) { return '### ' + c.lang.label + '\n\n```' + c.lang.key + '\n' + c.code + '\n```'; }).join('\n\n');
  }
  function findChatCodeBlock(id) {
    var all = document.querySelectorAll('[data-code-id]');
    for (var i = 0; i < all.length; i++) if (all[i].getAttribute('data-code-id') === id) return all[i];
    return null;
  }
  function scrollToChatCode(id) {
    var el = findChatCodeBlock(id); if (!el) return;
    el.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
    var sc = el.querySelector('.ai-code-scroll'); if (sc) { sc.scrollTop = 0; sc.scrollLeft = 0; }
    el.classList.remove('jump-flash'); void el.offsetWidth; el.classList.add('jump-flash');
    setTimeout(function () { el.classList.remove('jump-flash'); }, 1800);
  }
  function copyChatCode(id) {
    var el = findChatCodeBlock(id); if (!el) return;
    var code = el.querySelector('code'); if (!code) return;
    copyText(code.textContent, code);
  }
  function aiDirChain(id) {
    var st = chatLoadStore(), chain = [], guard = 0, cur = st.dirs.find(function (x) { return x.id === id; });
    while (cur && guard++ < 40) { chain.unshift({ id: cur.id, name: cur.name, parentId: cur.parentId || '' }); cur = st.dirs.find(function (x) { return x.id === cur.parentId; }); }
    return chain;
  }
  function aiUniqueSessionId(st) {
    var id;
    do { id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); } while (st.sessions.some(function (s) { return s.id === id; }));
    return id;
  }
  function aiUniqueMessageId(session) {
    var id;
    do { id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); } while ((session.messages || []).some(function (m) { return m.id === id; }));
    return id;
  }
  function aiUniqueSessionTitle(base, st) {
    var root = String(base || '新对话').replace(/（恢复(?: \d+)?）\s*$/, '').trim() || '新对话';
    var titles = new Set((st.sessions || []).map(function (s) { return String(s.title || ''); }));
    if (!titles.has(root)) return root;
    if (!titles.has(root + '（恢复）')) return root + '（恢复）';
    var n = 2;
    while (titles.has(root + '（恢复 ' + n + '）')) n++;
    return root + '（恢复 ' + n + '）';
  }
  function aiEnsureDirectoryChain(chain) {
    var st = chatLoadStore(), parent = '', created = 0;
    (chain || []).forEach(function (node) {
      if (!node || !node.name) return;
      var found = st.dirs.find(function (d) { return (d.parentId || '') === parent && d.name === node.name; });
      if (found) { parent = found.id; return; }
      var id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      st.dirs.push({ id: id, name: String(node.name), parentId: parent, createdAt: Date.now(), updatedAt: Date.now() });
      parent = id; created++;
    });
    return { id: parent, created: created };
  }
  function aiResolveDirectoryForItem(item) {
    var st = chatLoadStore();
    if (item.dirId && st.dirs.some(function (d) { return d.id === item.dirId; })) return { id: item.dirId, created: 0, reason: 'existing_id' };
    if (item.dirPath) {
      var byPath = st.dirs.find(function (d) { return aiDirPath(d.id) === item.dirPath; });
      if (byPath) return { id: byPath.id, created: 0, reason: 'existing_path' };
    }
    if (Array.isArray(item.dirChain) && item.dirChain.length) {
      var r = aiEnsureDirectoryChain(item.dirChain);
      if (r.id) return { id: r.id, created: r.created, reason: 'recreated_chain' };
    }
    return { id: '', created: 0, reason: 'root' };
  }
  function aiEnsureCategoryChain(chain) {
    var st = chatLoadStore(), parent = '', created = 0;
    (chain || []).forEach(function (node) {
      if (!node || !node.name) return;
      var found = st.categories.find(function (c) { return (c.parentId || '') === parent && c.name === node.name; });
      if (found) { parent = found.id; return; }
      var id = 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      st.categories.push({ id: id, name: String(node.name), parentId: parent, createdAt: Date.now(), updatedAt: Date.now() });
      parent = id; created++;
    });
    return { id: parent, created: created };
  }
  function aiResolveCategoryForItem(item) {
    var st = chatLoadStore();
    if (item.categoryId && st.categories.some(function (c) { return c.id === item.categoryId; })) return { id: item.categoryId, created: 0 };
    if (item.categoryParentId && !st.categories.some(function (c) { return c.id === item.categoryParentId; })) item.categoryParentId = '';
    if (item.categoryName) {
      var byName = st.categories.find(function (c) { return c.name === item.categoryName && (c.parentId || '') === (item.categoryParentId || ''); }) || st.categories.find(function (c) { return c.name === item.categoryName; });
      if (byName) return { id: byName.id, created: 0 };
      if (Array.isArray(item.categoryChain) && item.categoryChain.length) {
        var rc = aiEnsureCategoryChain(item.categoryChain);
        if (rc.id) return { id: rc.id, created: rc.created };
      }
      var id = 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      st.categories.push({ id: id, name: String(item.categoryName), parentId: item.categoryParentId || '', createdAt: Date.now(), updatedAt: Date.now() });
      return { id: id, created: 1 };
    }
    return { id: '', created: 0 };
  }
  function chatTrashAdd(item) {
    var st = chatLoadStore();
    if (!item || !item.id) return;
    if (!st.trash.some(function (x) { return x.id === item.id; })) st.trash.push(item);
  }
  function chatTrashSession(s) {
    if (!s) return;
    var st = chatLoadStore();
    chatTrashAdd({
      id: 'ts_' + s.id + '_' + Date.now().toString(36), type: 'session', sessionId: s.id,
      title: s.title || '新对话', session: JSON.parse(JSON.stringify(s)), deletedAt: Date.now(),
      dirId: s.dirId || '', dirPath: aiDirPath(s.dirId), dirChain: aiDirChain(s.dirId),
      categoryId: s.categoryId || '', categoryName: ((st.categories.find(function (c) { return c.id === s.categoryId; }) || {}).name) || '', categoryChain: aiCategoryChain(s.categoryId), categoryParentId: ((st.categories.find(function (c) { return c.id === s.categoryId; }) || {}).parentId) || '',
      tags: s.tags || []
    });
    st.sessions = st.sessions.filter(function (x) { return x.id !== s.id; });
    if (st.tombstones.indexOf(s.id) < 0) st.tombstones.push(s.id);
    if (!st.sessions.length) { var ns = chatMakeSession(); st.sessions.push(ns); st.active = ns.id; }
    else if (st.active === s.id) st.active = st.sessions[0].id;
    if (state.aiStream && state.aiStream.sessionId === s.id) abortChatStream();
    chatReleaseLease(s.id);
    chatPersist();
  }
  function chatTrashMessage(s, m) {
    if (!s || !m) return;
    var st = chatLoadStore();
    chatTrashAdd({
      id: 'tm_' + s.id + '_' + m.id + '_' + Date.now().toString(36), type: 'message', sessionId: s.id,
      sessionTitle: s.title || '新对话', message: JSON.parse(JSON.stringify(m)), deletedAt: Date.now(),
      sessionSnapshot: { id: s.id, title: s.title, dirId: s.dirId || '', categoryId: s.categoryId || '', tags: s.tags || [], createdAt: s.createdAt, modelId: s.modelId || '' },
      dirId: s.dirId || '', dirPath: aiDirPath(s.dirId), dirChain: aiDirChain(s.dirId),
      categoryId: s.categoryId || '', categoryName: ((st.categories.find(function (c) { return c.id === s.categoryId; }) || {}).name) || '', categoryChain: aiCategoryChain(s.categoryId), categoryParentId: ((st.categories.find(function (c) { return c.id === s.categoryId; }) || {}).parentId) || ''
    });
    if (s.deletedMessages.indexOf(m.id) < 0) s.deletedMessages.push(m.id);
    s.messages = s.messages.filter(function (x) { return x.id !== m.id; });
    s.updatedAt = Date.now();
    chatPersist();
  }
  function aiRestoreSessionItem(item) {
    var st = chatLoadStore();
    var snap = chatNormalizeSession(item.session || { id: item.sessionId, title: item.title, messages: [] });
    var originalId = snap.id;
    var existing = st.sessions.find(function (s) { return s.id === originalId; });
    var copied = !!existing;
    if (copied) snap.id = aiUniqueSessionId(st);
    var dirInfo = aiResolveDirectoryForItem(item);
    var catInfo = aiResolveCategoryForItem(item);
    snap.dirId = dirInfo.id;
    snap.categoryId = catInfo.id;
    snap.tags = (item.tags && item.tags.length ? item.tags : snap.tags) || [];
    snap.title = aiUniqueSessionTitle(snap.title, st);
    snap.updatedAt = Date.now();
    st.sessions.unshift(snap);
    st.tombstones = st.tombstones.filter(function (id) { return id !== snap.id; });
    st.trash = st.trash.filter(function (x) { return x.id !== item.id; });
    st.trashTombstones = Array.from(new Set([].concat(st.trashTombstones || [], [item.id])));
    st.active = snap.id;
    chatSyncSend({ type: 'restore', ids: [snap.id], clientId: state.aiSync.clientId });
    chatSyncSend({ type: 'purge', ids: [item.id], clientId: state.aiSync.clientId });
    chatPersist();
    return { ok: true, type: 'session', id: snap.id, title: snap.title, copied: copied, dirCreated: dirInfo.created, categoryCreated: catInfo.created, dirReason: dirInfo.reason };
  }
  function aiRestoreMessageItem(item) {
    var st = chatLoadStore();
    var msg = JSON.parse(JSON.stringify(item.message || {}));
    msg.id = String(msg.id || 'msg' + Date.now().toString(36));
    var s = st.sessions.find(function (x) { return x.id === item.sessionId; });
    var sessionCreated = false;
    if (!s) {
      var snap = item.sessionSnapshot || {};
      var dirInfo = aiResolveDirectoryForItem(item);
      var catInfo = aiResolveCategoryForItem(item);
      var title = aiUniqueSessionTitle(snap.title || item.sessionTitle || '恢复的消息', st);
      s = {
        id: aiUniqueSessionId(st), title: title, messages: [], modelId: snap.modelId || '',
        dirId: dirInfo.id, categoryId: catInfo.id, tags: (snap.tags || []), deletedMessages: [],
        createdAt: Number(snap.createdAt) || Date.now(), updatedAt: Date.now()
      };
      st.sessions.unshift(s);
      sessionCreated = true;
      st.tombstones = st.tombstones.filter(function (id) { return id !== item.sessionId; });
    }
    s.deletedMessages = (s.deletedMessages || []).filter(function (id) { return id !== msg.id; });
    if ((s.messages || []).some(function (m) { return m.id === msg.id; })) msg.id = aiUniqueMessageId(s);
    msg.at = Number(msg.at) || Date.now();
    msg.updatedAt = Date.now();
    s.messages.push(msg);
    s.messages.sort(function (a, b) { return Number(a.at || 0) - Number(b.at || 0); });
    s.updatedAt = Date.now();
    st.trash = st.trash.filter(function (x) { return x.id !== item.id; });
    st.trashTombstones = Array.from(new Set([].concat(st.trashTombstones || [], [item.id])));
    st.active = s.id;
    chatSyncSend({ type: 'purge', ids: [item.id], clientId: state.aiSync.clientId });
    chatPersist();
    return { ok: true, type: 'message', id: s.id, title: s.title, messageId: msg.id, sessionCreated: sessionCreated };
  }
  function chatRestoreTrash(item) {
    if (!item) return { ok: false, error: 'missing' };
    if (item.type === 'session' && item.session) return aiRestoreSessionItem(item);
    if (item.type === 'message' && item.message) return aiRestoreMessageItem(item);
    return { ok: false, error: 'invalid_type' };
  }
  function chatPurgeTrash(ids) {
    var st = chatLoadStore();
    var set = new Set((ids || []).map(String));
    st.trash = st.trash.filter(function (x) { return !set.has(String(x.id)); });
    st.trashTombstones = Array.from(new Set([].concat(st.trashTombstones || [], Array.from(set))));
    chatSyncSend({ type: 'purge', ids: Array.from(set), clientId: state.aiSync.clientId });
    chatPersist();
    setTimeout(function () { chatBackupNow(true); }, 700);
  }
  function deleteChatMessage(mid) {
    var s = chatActive();
    var m = s.messages.find(function (x) { return x.id === mid; });
    if (!m) return;
    var sid = s.id;
    confirmAction('删除这条记录', '确定删除这条对话记录？删除后会进入回收站，可恢复。').then(function (ok) {
      if (!ok) return;
      var live = chatLoadStore().sessions.find(function (x) { return x.id === sid; });
      var liveMsg = live && (live.messages || []).find(function (x) { return x.id === mid; });
      if (!live || !liveMsg) { toast('目标消息已不存在', 'fail'); renderChatLog(); updateChatControls(); return; }
      if (state.aiStream && state.aiStream.msgId === mid) abortChatStream();
      chatTrashMessage(live, liveMsg);
      renderChatLog(); updateChatControls(); toast('已移入回收站');
    });
  }
  function deleteCurrentChatSession() {
    var s = chatActive();
    var sid = s.id;
    confirmAction('删除当前对话', '确定删除「' + (s.title || '新对话') + '」及其全部消息？删除后会进入回收站，可恢复。').then(function (ok) {
      if (!ok) return;
      var live = chatLoadStore().sessions.find(function (x) { return x.id === sid; });
      if (!live) { toast('目标会话已不存在', 'fail'); renderAIChatPage(); updateChatControls(); return; }
      chatTrashSession(live);
      renderAIChatPage(); updateChatControls(); toast('已移入回收站');
    });
  }
  function confirmDangerText(title, message, phrase) {
    return new Promise(function (resolve) {
      var dlg = document.createElement('dialog');
      dlg.className = 'dlg';
      dlg.innerHTML = '<div class="dlg-form"><h2>' + esc(title) + '</h2><p class="dlg-sub">' + esc(message) + '</p>' +
        '<label>请输入「' + esc(phrase) + '」确认<input class="input" id="danger-phrase" autocomplete="off"></label>' +
        '<div class="dlg-actions"><button class="btn ghost" data-danger-cancel type="button">取消</button><button class="btn danger" data-danger-ok type="button" disabled>彻底删除</button></div></div>';
      document.body.appendChild(dlg);
      ensureDialogRemovedOnClose(dlg);
      var input = dlg.querySelector('#danger-phrase'), ok = dlg.querySelector('[data-danger-ok]');
      function close(v) { try { dlg.close(); } catch (e) {} dlg.remove(); resolve(v); }
      input.addEventListener('input', function () { ok.disabled = input.value.trim() !== phrase; });
      ok.onclick = function () { if (input.value.trim() === phrase) close(true); };
      dlg.querySelector('[data-danger-cancel]').onclick = function () { close(false); };
      dlg.addEventListener('cancel', function () { close(false); });
      dlg.addEventListener('click', function (e) { if (e.target === dlg) close(false); });
      dlg.showModal(); setTimeout(function () { input.focus(); }, 40);
    });
  }
  function renderChatLog() {
    var log = $('#page-chat-log'); if (!log) return;
    var s = chatActive();
    if (!s.messages.length) {
      log.innerHTML = '<div class="ai-chat-empty"><b>开始新的对话</b><span>可以问写作、代码、资料整理，也可以直接粘贴文章让我改。</span>' + (aiModels().filter(function (m) { return m.hasKey && !m.disabled; }).length ? '' : '<button class="btn primary" data-page-view="ai-config" type="button">去配置模型</button>') + '</div>';
      return;
    }
    log.innerHTML = s.messages.map(chatMsgHtml).join('');
    highlightChatCodeBlocks(log);
    requestAnimationFrame(function () { log.scrollTop = log.scrollHeight; });
    if ($('#chat-side')) renderChatSidebar();
  }
  function chatNearBottom(log) { if (!log) return true; return (log.scrollHeight - log.scrollTop - log.clientHeight) < 90; }
  function updateChatBubble(session, msg) {
    var targetId = String(msg.id);
    var wrap = null;
    var all = document.querySelectorAll('.ai-msg[data-mid]');
    for (var wi = 0; wi < all.length; wi++) {
      if (all[wi].getAttribute('data-mid') === targetId) { wrap = all[wi]; break; }
    }
    var el = wrap ? wrap.querySelector('.ai-msg-body') : null;
    if (!el) return;
    if (state.view !== 'ai-chat' || chatActive().id !== session.id) return;
    msg.updatedAt = Date.now();
    chatPersistSoon();
    var log = $('#page-chat-log'), near = chatNearBottom(log);
    el.innerHTML = chatContentHtml(msg.content, msg.id);
    highlightChatCodeBlocks(el);
    if (wrap) {
      var stats = chatMsgStats(msg.content), stEl = wrap.querySelector('.ai-msg-stats'), fmtEl = wrap.querySelector('.ai-msg-format');
      if (stEl) stEl.textContent = stats.lines + ' 行 · ' + stats.chars + ' 字符';
      if (fmtEl) fmtEl.textContent = chatMsgFormat(msg.content);
      var timeEl = wrap.querySelector('.ai-msg-time'), durEl = wrap.querySelector('.ai-msg-duration');
      if (timeEl) timeEl.textContent = chatFormatDateTime(msg.at);
      if (durEl && msg.duration) durEl.textContent = '耗时 ' + chatFormatDuration(msg.duration);
    }
    if (near && log) log.scrollTop = log.scrollHeight;
  }
  function updateChatControls() {
    var busy = !!state.aiStream;
    var send = document.querySelector('[data-ai-chat-send]');
    var stop = document.querySelector('[data-ai-chat-stop]');
    var input = $('#page-chat-input');
    var locked = state.view === 'ai-chat' && chatLockedByOther(chatActive().id);
    if (send) { send.textContent = busy ? '插话' : (locked ? '其他终端发送中' : '发送'); send.classList.toggle('busy', busy); send.disabled = locked; }
    if (stop) stop.hidden = !busy;
    if (input) { input.placeholder = locked ? '另一个终端正在此会话发送消息…' : (busy ? '正在回复，输入后可插话…' : '给 AI 发消息…'); input.disabled = locked; }
    var lock = $('#chat-sync-lock');
    if (lock) { lock.hidden = !locked; lock.textContent = locked ? '另一个终端正在此会话发送消息，本窗口暂时只读' : ''; }
    chatSyncStatus();
    var sessBtnTitle = document.querySelector('[data-ai-sessions-open] b'); if (sessBtnTitle) sessBtnTitle.textContent = chatActive().title;
    var codeBtn = document.querySelector('[data-ai-code-panel]');
    if (codeBtn) codeBtn.textContent = '代码块（' + chatCollectCode(chatActive()).length + '）';
  }
  function growChatInput(ta) { if (!ta) return; ta.style.height = 'auto'; ta.style.height = Math.min(132, Math.max(46, ta.scrollHeight)) + 'px'; }
  function abortChatStream() { var st = state.aiStream; if (!st) return false; st.stopped = true; try { st.controller.abort(); } catch (e) {} state.aiStream = null; return true; }
  function stopChatReply() { if (abortChatStream()) { updateChatControls(); toast('已停止回复'); } }
  function saveChatFile() {
    var s = chatActive();
    if (!s.messages.length) { toast('当前对话还是空的'); return; }
    var md = '# ' + s.title + '\n\n';
    s.messages.forEach(function (m) { md += '**' + (m.role === 'user' ? '我' : 'AI') + ' · ' + chatFormatDateTime(m.at) + '**\n\n' + chatMessageExportBody(m) + '---\n\n'; });
    downloadBlob(new Blob([md], { type: 'text/markdown;charset=utf-8' }), 'ai-chat-' + slugify(s.title || '对话') + '.md');
    toast('对话已导出');
  }
  function chatModelOptions(models, selectedId) {
    return models.map(function (m) { return '<option value="' + esc(m.id) + '"' + (m.id === selectedId ? ' selected' : '') + '>' + esc(m.model) + '</option>'; }).join('');
  }
  function chatModelPickerLabel(m) {
    if (!m) return '尚未选择模型';
    return (m.vendor ? m.vendor + ' · ' : '') + m.model;
  }
  function chatModelPickerHtml(allModels, currentId) {
    var groups = {};
    allModels.forEach(function (m) { var r = aiModelRelay(m); (groups[r] = groups[r] || []).push(m); });
    var body = '';
    Object.keys(groups).forEach(function (relayName) {
      body += '<div class="ai-model-group" data-ai-model-group>' + esc(relayName) + '</div>';
      groups[relayName].forEach(function (m) {
        var active = m.id === currentId;
        body += '<button type="button" class="ai-model-pick' + (active ? ' active' : '') + '" data-ai-model-pick="' + esc(m.id) + '" data-ai-model-search-text="' + esc((relayName + ' ' + (m.vendor || '') + ' ' + m.model + ' ' + (m.protocol || '')).toLowerCase()) + '" aria-selected="' + (active ? 'true' : 'false') + '">' +
          '<span class="ai-model-pick-dot"></span><span class="ai-model-pick-main"><b>' + esc(m.model) + '</b><small>' + esc((m.vendor || relayName) + ' · ' + (m.protocol || 'chat') + (m.reasoning && m.reasoning !== 'auto' ? ' · 推理 ' + m.reasoning : '')) + '</small></span>' +
          '<span class="ai-model-pick-check">✓</span></button>';
      });
    });
    return '<div class="ai-model-picker-wrap">' +
      '<button type="button" class="ai-model-picker-btn" data-ai-model-popover aria-haspopup="listbox" aria-expanded="false" title="切换模型">' +
        '<span class="amp-dot"></span><span class="amp-name" data-ai-model-current>' + esc(chatModelPickerLabel(allModels.find(function (m) { return m.id === currentId; }))) + '</span><span class="amp-caret">▾</span>' +
      '</button>' +
      '<div class="ai-model-popover" data-ai-model-panel role="listbox" aria-label="选择模型" hidden>' +
        '<input class="ai-model-search" data-ai-model-search type="search" placeholder="搜索模型 / 厂商 / 中转站…" autocomplete="off" spellcheck="false">' +
        '<div class="ai-model-picks">' + (body || '<div class="ai-model-empty">暂无可用模型</div>') + '</div>' +
        '<div class="ai-model-popover-foot"><span>' + allModels.length + ' 个可用模型</span><span>↑↓ 选择 · Esc 关闭</span></div>' +
      '</div></div>';
  }
  function positionChatModelPopover(btn, panel) {
    if (!btn || !panel || window.innerWidth <= 700) return;
    var r = btn.getBoundingClientRect();
    var pw = panel.offsetWidth || 380;
    var ph = panel.offsetHeight || 300;
    var left = Math.min(window.innerWidth - pw - 12, Math.max(12, r.left));
    var top = r.top - ph - 10;
    if (top < 12) top = Math.min(window.innerHeight - ph - 12, r.bottom + 10);
    panel.style.left = Math.round(left) + 'px';
    panel.style.top = Math.round(Math.max(12, top)) + 'px';
  }
  function closeChatModelPickers() {
    $$('.ai-model-popover').forEach(function (p) { p.hidden = true; });
    $$('[data-ai-model-popover]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  function paintChatModelPicker() {
    var btn = document.querySelector('[data-ai-model-popover]'); if (!btn) return;
    var sel = document.getElementById('chat-model');
    var m = aiModels().find(function (x) { return x.id === (sel && sel.value); });
    var cur = btn.querySelector('[data-ai-model-current]'); if (cur) cur.textContent = chatModelPickerLabel(m);
    btn.title = '切换模型 · ' + chatModelPickerLabel(m);
    btn.setAttribute('aria-label', '切换模型 · ' + chatModelPickerLabel(m));
    $$('.ai-model-pick').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-ai-model-pick') === (sel && sel.value)); });
    var panel = document.querySelector('.ai-model-popover:not([hidden])');
    if (panel) { var act = panel.querySelector('.ai-model-pick.active'); if (act) act.setAttribute('aria-selected', 'true'); }
  }
  function selectChatModel(id) {
    var sel = document.getElementById('chat-model'); if (!sel) return;
    if (sel.value === id) { closeChatModelPickers(); return; }
    sel.value = id;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    paintChatModelPicker();
    closeChatModelPickers();
    var m = aiModels().find(function (x) { return x.id === id; });
    if (m) {
      try { toast('已切换模型：' + chatModelPickerLabel(m)); } catch (e) {}
      try {
        var live = document.getElementById('chat-model-live');
        if (!live) { live = document.createElement('span'); live.id = 'chat-model-live'; live.className = 'visually-hidden'; live.setAttribute('aria-live', 'polite'); document.body.appendChild(live); }
        live.textContent = '已切换模型：' + chatModelPickerLabel(m);
      } catch (e) {}
    }
  }
  function filterChatModelPicks(panel, query) {
    if (!panel) return;
    var term = String(query || '').trim().toLowerCase();
    $$('.ai-model-pick', panel).forEach(function (b) { b.style.display = (!term || (b.getAttribute('data-ai-model-search-text') || '').indexOf(term) >= 0) ? '' : 'none'; });
    $$('.ai-model-group', panel).forEach(function (g) { var n = g.nextElementSibling, any = false; while (n && n.classList.contains('ai-model-pick')) { if (n.style.display !== 'none') any = true; n = n.nextElementSibling; } g.style.display = any ? '' : 'none'; });
  }

  function chatSessionById(id) { var st = chatLoadStore(); return st.sessions.find(function (s) { return s.id === id; }) || null; }
  function switchChatSession(id) {
    var st = chatLoadStore();
    if (!st.sessions.some(function (s) { return s.id === id; })) return;
    abortChatStream();
    state.chatQuote = null;
    st.active = id; chatPersist();
    if (state.view === 'ai-chat') renderAIChatPage(); else setView('ai-chat');
    updateChatControls();
  }
  function closeChatDialog(dlg) { try { dlg.close(); } catch (e) {} dlg.remove(); }
  function scrollToChatMessage(mid, instant, keepNav) {
    if (!keepNav) state.chatNavIndex = null;
    var log = $('#page-chat-log'); if (!log) return;
    var el = null, targetId = String(mid);
    var all = log.querySelectorAll('.ai-msg[data-mid]');
    for (var si = 0; si < all.length; si++) { if (all[si].getAttribute('data-mid') === targetId) { el = all[si]; break; } }
    if (!el) return;
    var body = el.querySelector('.ai-msg-body'); if (body) { body.scrollTop = 0; body.scrollLeft = 0; }
    el.querySelectorAll('.ai-code-scroll').forEach(function (sc) { sc.scrollTop = 0; sc.scrollLeft = 0; });
    if (log) { var top = el.getBoundingClientRect().top - log.getBoundingClientRect().top + log.scrollTop; log.scrollTo({ top: Math.max(0, top - 2), behavior: (instant || scrollBehavior() === 'auto') ? 'auto' : 'smooth' }); }
    el.classList.remove('jump-flash'); void el.offsetWidth; el.classList.add('jump-flash');
    setTimeout(function () { el.classList.remove('jump-flash'); }, 1800);
  }
  function chatSnippet(text, q) {
    var raw = String(text || ''), low = raw.toLowerCase(), ix = low.indexOf(q.toLowerCase());
    if (ix < 0) return esc(raw.slice(0, 100));
    var start = Math.max(0, ix - 34), end = Math.min(raw.length, ix + q.length + 50);
    var piece = raw.slice(start, end), pLow = piece.toLowerCase(), pi = pLow.indexOf(q.toLowerCase());
    return esc(piece.slice(0, pi)) + '<mark>' + esc(piece.slice(pi, pi + q.length)) + '</mark>' + esc(piece.slice(pi + q.length));
  }
  function openChatJump() {
    var s = chatActive();
    var rounds = [], lastUser = null;
    s.messages.forEach(function (m) {
      if (m.role === 'user') { lastUser = { id: m.id, text: m.content, answer: '' }; rounds.push(lastUser); }
      else if (lastUser && !lastUser.answer) lastUser.answer = m.content;
    });
    var dlg = document.createElement('dialog');
    dlg.setAttribute('aria-label', '对话跳转');
    dlg.className = 'dlg ai-chat-dialog';
    dlg.innerHTML = '<div class="dlg-form"><div class="ai-chat-dlg-head"><h2>对话跳转</h2><button class="btn ghost" data-chat-dlg-close type="button">关闭</button></div>' +
      '<div class="ai-chat-dlg-sub">当前会话共 ' + rounds.length + ' 轮，点击任意一轮直接跳过去</div>' +
      (rounds.length ? '<div class="ai-jump-list">' + rounds.map(function (r, i) {
        return '<button class="ai-jump-item" data-chat-jump-mid="' + esc(r.id) + '" type="button"><span class="ai-jump-index">' + (i + 1) + '</span><span class="ai-jump-main"><b>' + esc(String(r.text).replace(/\s+/g, ' ').slice(0, 52)) + '</b><small>' + esc(String(r.answer || '（未回复）').replace(/\s+/g, ' ').slice(0, 68)) + '</small></span></button>';
      }).join('') + '</div>' : '<div class="home-empty">当前会话还没有提问</div>') +
      '<div class="dlg-actions"><button class="btn ghost" data-chat-jump-latest type="button">回到最新</button><button class="btn primary" data-chat-dlg-close type="button">关闭</button></div></div>';
    document.body.appendChild(dlg);
      ensureDialogRemovedOnClose(dlg);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) closeChatDialog(dlg); });
    dlg.querySelectorAll('[data-chat-dlg-close]').forEach(function (b) { b.onclick = function () { closeChatDialog(dlg); }; });
    var jumpSid = s.id;
    function ensureJumpSession() {
      var live = chatLoadStore().sessions.find(function (x) { return x.id === jumpSid; });
      if (!live) { closeChatDialog(dlg); toast('目标会话已不存在', 'fail'); renderAIChatPage(); return null; }
      if (chatActive().id !== jumpSid) switchChatSession(jumpSid);
      return live;
    }
    dlg.querySelectorAll('[data-chat-jump-mid]').forEach(function (b) {
      b.onclick = function () {
        var mid = b.getAttribute('data-chat-jump-mid');
        var live = chatLoadStore().sessions.find(function (x) { return x.id === jumpSid; });
        if (!live || !(live.messages || []).some(function (x) { return x.id === mid; })) {
          closeChatDialog(dlg); toast('目标消息已不存在', 'fail'); renderAIChatPage(); return;
        }
        closeChatDialog(dlg);
        if (ensureJumpSession()) setTimeout(function () { scrollToChatMessage(mid); }, 50);
      };
    });
    dlg.querySelector('[data-chat-jump-latest]').onclick = function () {
      closeChatDialog(dlg);
      if (ensureJumpSession()) setTimeout(function () { var log = $('#page-chat-log'); if (log) log.scrollTop = log.scrollHeight; }, 50);
    };
    dlg.showModal();
  }
  function chatSearchResults(q, mode, from, to, dir) {
    var store = chatLoadStore(), low = String(q || '').toLowerCase(), out = [];
    var terms = low.split(/\s+/).filter(Boolean);
    store.sessions.forEach(function (s) {
      var round = 0;
      s.messages.forEach(function (m) {
        if (m.role === 'user') round++;
        var at = Number(m.at || 0);
        if (from && at < from) return;
        if (to && at > to) return;
        var text = String(m.content || ''), hay = text.toLowerCase();
        if (low) {
          if (mode === 'exact') { if (hay.indexOf(low) < 0) return; }
          else if (!terms.every(function (t) { return hay.indexOf(t) >= 0; })) return;
        }
        out.push({ sid: s.id, title: s.title, mid: m.id, role: m.role, round: round, content: text, at: at });
      });
    });
    out.sort(function (a, b) { return dir === 'asc' ? a.at - b.at : b.at - a.at; });
    return out;
  }
  function chatDateTimeBoundary(value, isEnd) {
    var s = String(value || '');
    if (!s) return 0;
    var t = new Date(s).getTime();
    if (!isFinite(t)) return 0;
    // datetime-local 默认精确到分钟：结束时间应包含整分钟（:00~:59.999），而不是只到 :00.000。
    if (isEnd && !/T\\d{2}:\\d{2}:\\d{2}/.test(s)) t += 59999;
    return t;
  }
  function openChatSearch() {
    var dlg = document.createElement('dialog');
    dlg.setAttribute('aria-label', '搜索聊天');
    dlg.className = 'dlg wide ai-chat-dialog';
    dlg.innerHTML = '<div class="dlg-form"><div class="ai-chat-dlg-head"><h2>搜索聊天</h2><button class="btn ghost" data-chat-dlg-close type="button">关闭</button></div>' +
      '<label>关键词<input id="chat-search-q" class="input" placeholder="输入关键词，可逐词模糊或整句精准" autocomplete="off"></label>' +
      '<div class="cs-search-row"><select id="chat-search-mode" class="select" aria-label="搜索模式"><option value="fuzzy">模糊搜索</option><option value="exact">精准搜索</option></select><select id="chat-search-dir" class="select" aria-label="排序方向"><option value="desc">正向 · 最新在前</option><option value="asc">反向 · 最早在前</option></select></div>' +
      '<div class="cs-search-row"><label>从<input id="chat-search-from" class="input" type="datetime-local"></label><label>到<input id="chat-search-to" class="input" type="datetime-local"></label></div>' +
      '<div class="ai-chat-dlg-sub" id="chat-search-meta">输入关键词或时间开始搜索</div>' +
      '<div class="ai-search-results" id="chat-search-results"></div></div>';
    document.body.appendChild(dlg);
      ensureDialogRemovedOnClose(dlg);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) closeChatDialog(dlg); });
    dlg.querySelectorAll('[data-chat-dlg-close]').forEach(function (b) { b.onclick = function () { closeChatDialog(dlg); }; });
    var input = dlg.querySelector('#chat-search-q'), mode = dlg.querySelector('#chat-search-mode'), dir = dlg.querySelector('#chat-search-dir'), fromEl = dlg.querySelector('#chat-search-from'), toEl = dlg.querySelector('#chat-search-to'), results = dlg.querySelector('#chat-search-results'), meta = dlg.querySelector('#chat-search-meta');
    var runTimer = null;
    function scheduleRun() {
      clearTimeout(runTimer);
      runTimer = setTimeout(function () { runTimer = null; if (!dlg.isConnected) return; run(); }, 120);
    }
    dlg.addEventListener('close', function () { clearTimeout(runTimer); runTimer = null; });
    var totalMsgs = 0;
    chatLoadStore().sessions.forEach(function (s) { totalMsgs += s.messages.length; });
    function run() {
      if (!dlg.isConnected) return;
      var q = input.value.trim();
      var from = chatDateTimeBoundary(fromEl.value, false);
      var to = chatDateTimeBoundary(toEl.value, true);
      if (!q && !from && !to) {
        meta.textContent = '输入关键词或时间开始搜索';
        results.innerHTML = '<div class="home-empty">可搜索全部会话中的提问和回复；支持模糊/精准、正向/反向和时间范围组合。</div>';
        return;
      }
      var hits = chatSearchResults(q, mode.value, from, to, dir.value);
      meta.textContent = hits.length ? ('找到 ' + hits.length + ' 条匹配 / 共 ' + totalMsgs + ' 条消息' + (hits.length > 150 ? '（仅显示前 150 条）' : '')) : ('没有找到匹配内容 / 共 ' + totalMsgs + ' 条消息');
      results.innerHTML = hits.length ? hits.slice(0, 150).map(function (h) {
        var snippet = q ? chatSnippet(h.content, q.split(/\s+/)[0]) : esc(String(h.content).replace(/\s+/g, ' ').slice(0, 120));
        return '<button class="ai-search-item" data-chat-search-sid="' + esc(h.sid) + '" data-chat-search-mid="' + esc(h.mid) + '" type="button"><div class="ai-search-item-top"><span>' + esc(h.title) + '</span><small>' + esc(chatFormatDateTime(h.at)) + '</small></div><div class="ai-search-item-text">' + snippet + '</div><div class="ai-search-item-top"><span>' + (h.role === 'user' ? '我' : 'AI') + ' · 第 ' + h.round + ' 轮</span><small></small></div></button>';
      }).join('') : '<div class="home-empty">换个关键词或时间范围试试</div>';
      results.querySelectorAll('[data-chat-search-mid]').forEach(function (b) {
        b.onclick = function () {
          var sid = b.getAttribute('data-chat-search-sid'), mid = b.getAttribute('data-chat-search-mid');
          var targetSession = chatLoadStore().sessions.find(function (ss) { return ss.id === sid; });
          var targetMsg = targetSession && (targetSession.messages || []).some(function (mm) { return mm.id === mid; });
          if (!targetSession || !targetMsg) { closeChatDialog(dlg); toast('目标会话或消息已不存在', 'fail'); return; }
          closeChatDialog(dlg);
          if (chatActive().id !== sid) switchChatSession(sid);
          setTimeout(function () { scrollToChatMessage(mid); }, 80);
        };
      });
    }
    input.addEventListener('input', scheduleRun);
    [mode, dir, fromEl, toEl].forEach(function (el) { el.addEventListener('change', run); if (el === fromEl || el === toEl) el.addEventListener('input', scheduleRun); });
    dlg.showModal(); setTimeout(function () { input.focus(); }, 60);
    run();
  }

  function openChatCodePanel() {
    var s = chatActive(), codes = chatCollectCode(s);
    var codeSid = s.id;
    if (!codes.length) { toast('当前会话没有代码块'); return; }
    var dlg = document.createElement('dialog');
    dlg.setAttribute('aria-label', '代码块');
    dlg.className = 'dlg ai-chat-dialog';
    dlg.innerHTML = '<div class="dlg-form"><div class="ai-chat-dlg-head"><h2>代码块</h2><button class="btn ghost" data-chat-dlg-close type="button">关闭</button></div>' +
      '<div class="ai-chat-dlg-sub">共 ' + codes.length + ' 个代码块，可勾选后批量复制，或跳到某个代码块的行首</div>' +
      '<div class="ai-code-panel-list">' + codes.map(function (c, i) {
        var first = String(c.code || '').split('\n')[0].slice(0, 64);
        return '<div class="ai-code-pick-row"><input type="checkbox" data-code-pick="' + esc(c.id) + '" aria-label="选择第 ' + (i + 1) + ' 个代码块"><div class="ai-code-pick-main"><div class="ai-code-pick-top"><b>' + esc(c.lang.label) + '</b><small>第 ' + (i + 1) + ' 个 · ' + chatCodeLineCount(c.code) + ' 行</small></div><code>' + esc(first || '（空代码块）') + '</code></div><div class="ai-code-pick-actions"><button data-code-row-copy="' + esc(c.id) + '" type="button">复制</button><button data-code-row-jump="' + esc(c.id) + '" type="button">行首</button></div></div>';
      }).join('') + '</div>' +
      '<div class="dlg-actions ai-code-panel-actions"><button class="btn ghost" data-code-pick-all type="button">全选</button><button class="btn ghost" data-code-copy-selected type="button">复制选中 <b id="ai-code-picked-count">0</b></button><button class="btn primary" data-code-copy-all type="button">复制全部</button></div></div>';
    document.body.appendChild(dlg);
      ensureDialogRemovedOnClose(dlg);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) closeChatDialog(dlg); });
    dlg.querySelectorAll('[data-chat-dlg-close]').forEach(function (b) { b.onclick = function () { closeChatDialog(dlg); }; });
    var picks = dlg.querySelectorAll('[data-code-pick]');
    function picked() { return Array.prototype.filter.call(picks, function (x) { return x.checked; }).map(function (x) { return x.getAttribute('data-code-pick'); }); }
    function updateCount() {
      var ids = picked(), n = dlg.querySelector('#ai-code-picked-count'); if (n) n.textContent = ids.length;
      var allBtn = dlg.querySelector('[data-code-pick-all]');
      if (allBtn) {
        var allPicked = picks.length > 0 && ids.length === picks.length;
        allBtn.setAttribute('data-code-pick-all', allPicked ? '1' : '');
        allBtn.textContent = allPicked ? '取消全选' : '全选';
      }
    }
    picks.forEach(function (x) { x.addEventListener('change', updateCount); });
    dlg.querySelectorAll('[data-code-pick-all]').forEach(function (b) { b.onclick = function () { var all = b.getAttribute('data-code-pick-all') === '1'; picks.forEach(function (x) { x.checked = !all; }); updateCount(); }; });
    dlg.querySelectorAll('[data-code-row-copy]').forEach(function (b) { b.onclick = function () { var c = codes.find(function (x) { return x.id === b.getAttribute('data-code-row-copy'); }); if (c) copyText(c.code); }; });
    dlg.querySelectorAll('[data-code-row-jump]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-code-row-jump');
        var live = chatLoadStore().sessions.find(function (x) { return x.id === codeSid; });
        var still = live && chatCollectCode(live).some(function (c) { return c.id === id; });
        if (!still) { closeChatDialog(dlg); toast(live ? '目标代码块已不存在' : '原会话已不存在', 'fail'); renderAIChatPage(); return; }
        closeChatDialog(dlg);
        if (chatActive().id !== codeSid) switchChatSession(codeSid);
        setTimeout(function () { scrollToChatCode(id); }, 50);
      };
    });
    dlg.querySelectorAll('[data-code-copy-selected]').forEach(function (b) { b.onclick = function () { var ids = picked(); if (!ids.length) { toast('先勾选代码块'); return; } copyText(chatCodesToMarkdown(codes.filter(function (c) { return ids.indexOf(c.id) >= 0; }))); toast('已复制 ' + ids.length + ' 个代码块'); }; });
    dlg.querySelectorAll('[data-code-copy-all]').forEach(function (b) { b.onclick = function () { copyText(chatCodesToMarkdown(codes)); toast('已复制 ' + codes.length + ' 个代码块'); }; });
    dlg.showModal();
  }

  function chatDateTimeValue(ts) {
    var d = new Date(Number(ts) || Date.now());
    function p(n) { return n < 10 ? '0' + n : String(n); }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function chatSessionHaystack(s) {
    return ((s.title || '') + ' ' + (s.messages || []).map(function (m) { return m.content; }).join(' ')).toLowerCase();
  }
  function openChatSessions() {
    var dlg = document.createElement('dialog');
    dlg.setAttribute('aria-label', '会话窗口');
    dlg.className = 'dlg wide ai-chat-dialog chat-sessions-dlg';
    dlg.innerHTML = '<div class="dlg-form"><div class="ai-chat-dlg-head"><h2>会话窗口</h2><button class="btn ghost" data-cs-close type="button">关闭</button></div>' +
      '<div class="cs-headline"><span>共 <b id="cs-total">0</b> 个会话</span><span id="cs-result">显示 0 / 0</span></div>' +
      '<div class="cs-search">' +
        '<input id="cs-q" class="input" aria-label="搜索会话标题或消息内容" placeholder="搜索标题或消息内容" autocomplete="off">' +
        '<div class="cs-search-row"><select id="cs-mode" class="select" aria-label="搜索模式"><option value="fuzzy">模糊搜索</option><option value="exact">精准搜索</option></select><select id="cs-dir" class="select" aria-label="排序方向"><option value="desc">正向 · 最新在前</option><option value="asc">反向 · 最早在前</option></select></div>' +
        '<div class="cs-search-row"><label>从<input id="cs-from" class="input" type="datetime-local"></label><label>到<input id="cs-to" class="input" type="datetime-local"></label></div>' +
        '<div class="cs-search-foot"><span>时间按会话更新时间筛选</span><button class="btn ghost" data-cs-clear type="button">清除筛选</button></div>' +
      '</div>' +
      '<div class="cs-list" id="cs-list"></div></div>';
    document.body.appendChild(dlg);
      ensureDialogRemovedOnClose(dlg);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) closeChatDialog(dlg); });
    dlg.querySelectorAll('[data-cs-close]').forEach(function (b) { b.onclick = function () { closeChatDialog(dlg); }; });
    var q = dlg.querySelector('#cs-q'), mode = dlg.querySelector('#cs-mode'), dir = dlg.querySelector('#cs-dir'), from = dlg.querySelector('#cs-from'), to = dlg.querySelector('#cs-to');
    var list = dlg.querySelector('#cs-list'), meta = dlg.querySelector('#cs-result'), totalEl = dlg.querySelector('#cs-total');
    var renderTimer = null;
    function scheduleRender() {
      clearTimeout(renderTimer);
      renderTimer = setTimeout(function () { renderTimer = null; if (!dlg.isConnected) return; render(); }, 160);
    }
    dlg.addEventListener('close', function () { clearTimeout(renderTimer); renderTimer = null; });
    function filters() {
      var f = chatDateTimeBoundary(from.value, false);
      var t = chatDateTimeBoundary(to.value, true);
      return { q: q.value.trim().toLowerCase(), mode: mode.value, dir: dir.value, from: f || 0, to: t || 0 };
    }
    function matches(s, a) {
      var time = Number(s.updatedAt || s.createdAt || 0);
      if (a.from && time < a.from) return false;
      if (a.to && time > a.to) return false;
      if (!a.q) return true;
      var hay = chatSessionHaystack(s);
      if (a.mode === 'exact') return hay.indexOf(a.q) >= 0;
      var terms = a.q.split(/\s+/).filter(Boolean);
      return terms.every(function (t) { return hay.indexOf(t) >= 0; });
    }
    function preview(s, a) {
      var msgs = s.messages || [];
      if (a.q) {
        var hit = msgs.find(function (m) { return String(m.content).toLowerCase().indexOf(a.q) >= 0; }) || msgs.find(function (m) { return String(m.content).toLowerCase().indexOf(a.q.split(/\s+/)[0]) >= 0; });
        if (hit) return chatSnippet(hit.content, a.q.split(/\s+/)[0]);
      }
      if (!msgs.length) return '（空会话）';
      return esc(String(msgs[msgs.length - 1].content).replace(/\s+/g, ' ').slice(0, 160));
    }
    function render() {
      if (!dlg.isConnected) return;
      var store = chatLoadStore(), a = filters();
      totalEl.textContent = store.sessions.length;
      var arr = store.sessions.filter(function (s) { return matches(s, a); }).sort(function (x, y) { return a.dir === 'asc' ? (x.updatedAt || 0) - (y.updatedAt || 0) : (y.updatedAt || 0) - (x.updatedAt || 0); });
      var maxRender = 300;
      meta.textContent = '显示 ' + arr.length + ' / ' + store.sessions.length + (arr.length > maxRender ? '（仅渲染前 ' + maxRender + ' 个）' : '');
      if (!arr.length) { list.innerHTML = '<div class="home-empty">没有匹配的会话，换个条件试试</div>'; return; }
      list.innerHTML = arr.slice(0, maxRender).map(function (s, i) {
        return '<div class="cs-item' + (s.id === store.active ? ' active' : '') + '" data-cs-id="' + esc(s.id) + '"><div class="cs-num">' + (i + 1 < 10 ? '0' : '') + (i + 1) + '</div><div class="cs-main"><div class="cs-title"><b>' + esc(s.title || '新对话') + '</b><span class="cs-date">' + esc(chatFormatDateTime(s.updatedAt)) + '</span></div><div class="cs-preview">' + preview(s, a) + '</div><div class="cs-meta">' + (s.messages || []).length + ' 条消息 · 创建 ' + esc(chatFormatDateTime(s.createdAt)) + '</div></div><div class="cs-actions"><button class="cs-toggle" data-cs-toggle type="button">展开</button><button class="cs-open" data-cs-open type="button">打开</button><button class="cs-del" data-cs-del type="button">删除</button></div></div>';
      }).join('');
      list.querySelectorAll('.cs-item').forEach(function (row) {
        var id = row.getAttribute('data-cs-id');
        var toggle = row.querySelector('[data-cs-toggle]');
        if (toggle) toggle.onclick = function (e) { e.stopPropagation(); row.classList.toggle('expanded'); toggle.textContent = row.classList.contains('expanded') ? '收起' : '展开'; };
        function openTarget(e) {
          if (e) e.stopPropagation();
          if (!chatLoadStore().sessions.some(function (ss) { return ss.id === id; })) { toast('该会话已不存在', 'fail'); render(); return; }
          closeChatDialog(dlg); switchChatSession(id);
        }
        var open = row.querySelector('[data-cs-open]');
        if (open) open.onclick = openTarget;
        var del = row.querySelector('[data-cs-del]');
        if (del) del.onclick = function (e) {
          e.stopPropagation();
          confirmAction('删除会话', '确定删除「' + (row.querySelector('.cs-title b').textContent || '该会话') + '」？').then(function (ok) {
            if (!ok) return;
            var storeNow = chatLoadStore();
            var sdel = storeNow.sessions.find(function (x) { return x.id === id; });
            if (!sdel) { toast('该会话已不存在', 'fail'); render(); return; }
            var wasActive = storeNow.active === id;
            chatTrashSession(sdel);
            if (wasActive) { renderAIChatPage(); updateChatControls(); }
            render();
          });
        };
        row.onclick = function (e) { if (e.target.closest('button')) return; openTarget(e); };
      });
    }
    q.addEventListener('input', scheduleRender);
    [mode, dir, from, to].forEach(function (el) { el.addEventListener('change', render); if (el === from || el === to) el.addEventListener('input', scheduleRender); });
    dlg.querySelector('[data-cs-clear]').onclick = function () { q.value = ''; mode.value = 'fuzzy'; dir.value = 'desc'; from.value = ''; to.value = ''; render(); };
    dlg.showModal(); render();
  }

  function toggleChatFullscreen(force) {
    var on = (typeof force === 'boolean') ? force : !document.body.classList.contains('chat-fullscreen');
    document.body.classList.toggle('chat-fullscreen', on);
    var b = document.querySelector('[data-ai-chat-fullscreen]');
    if (b) b.textContent = on ? '退出全屏' : '全屏查看';
    toast(on ? '已进入全屏' : '已退出全屏');
  }
  function bindFullscreenCodeActions(root) {
    if (!root) return;
    root.querySelectorAll('[data-code-copy]').forEach(function (b) {
      b.onclick = function () { var blk = b.closest('.ai-codeblock'); var c = blk && blk.querySelector('code'); if (c) copyText(c.textContent); };
    });
    root.querySelectorAll('[data-code-top]').forEach(function (b) {
      b.onclick = function () { var blk = b.closest('.ai-codeblock'); var sc = blk && blk.querySelector('.ai-code-scroll'); if (sc) { sc.scrollTop = 0; sc.scrollLeft = 0; } };
    });
    root.querySelectorAll('[data-code-collapse]').forEach(function (b) {
      b.onclick = function () { var blk = b.closest('.ai-codeblock'); if (!blk) return; blk.classList.toggle('collapsed'); b.textContent = blk.classList.contains('collapsed') ? '展开' : '折叠'; };
    });
    root.querySelectorAll('[data-code-full]').forEach(function (b) {
      b.onclick = function () { var blk = b.closest('.ai-codeblock'); if (blk) openCodeFullscreen(blk); };
    });
  }
  function openCodeFullscreen(block) {
    var codeEl = block.querySelector('code'); if (!codeEl) return;
    var code = codeEl.textContent, langEl = block.querySelector('.ai-code-lang'), linesEl = block.querySelector('.ai-code-lines');
    var dlg = document.createElement('dialog');
    dlg.setAttribute('aria-label', '代码全屏');
    dlg.className = 'dlg ai-fullscreen-dlg';
    dlg.innerHTML = '<div class="fullscreen-shell"><div class="fullscreen-head"><div class="fullscreen-title"><b>代码</b><small>' + esc(langEl ? langEl.textContent : '') + (linesEl ? ' · ' + esc(linesEl.textContent) : '') + '</small></div><div class="fullscreen-tools"><button class="btn ghost" data-fs-copy type="button">复制代码</button><button class="btn primary" data-fs-close type="button">退出全屏</button></div></div><div class="fullscreen-content"></div></div>';
    document.body.appendChild(dlg);
      ensureDialogRemovedOnClose(dlg);
    var clone = block.cloneNode(true);
    clone.classList.add('fullscreen-codeblock');
    clone.querySelectorAll('[data-code-full]').forEach(function (b) { b.remove(); });
    dlg.querySelector('.fullscreen-content').appendChild(clone);
    bindFullscreenCodeActions(clone);
    dlg.querySelector('[data-fs-copy]').onclick = function () { var c = dlg.querySelector('code'); copyText(code, c); };
    dlg.querySelector('[data-fs-close]').onclick = function () { dlg.close(); dlg.remove(); };
    dlg.addEventListener('close', function () { if (dlg.parentNode) dlg.remove(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) { dlg.close(); dlg.remove(); } });
    dlg.showModal();
  }
  function openMsgFullscreen(mid) {
    var s = chatActive(), m = s.messages.find(function (x) { return x.id === mid; }); if (!m) return;
    var dlg = document.createElement('dialog');
    dlg.setAttribute('aria-label', '消息全屏');
    dlg.className = 'dlg ai-fullscreen-dlg';
    var fmt = chatMsgFormat(m.content), st = chatMsgStats(m.content);
    dlg.innerHTML = '<div class="fullscreen-shell"><div class="fullscreen-head"><div class="fullscreen-title"><b>' + (m.role === 'user' ? '我的输入' : 'AI 回复') + '</b><small>' + esc(chatFormatDateTime(m.at)) + ' · ' + fmt + ' · ' + st.lines + ' 行 · ' + st.chars + ' 字符</small></div><div class="fullscreen-tools"><button class="btn ghost" data-fs-copy type="button">复制全文</button><button class="btn primary" data-fs-close type="button">退出全屏</button></div></div><div class="fullscreen-content fullscreen-msg-body"></div></div>';
    document.body.appendChild(dlg);
      ensureDialogRemovedOnClose(dlg);
    var body = dlg.querySelector('.fullscreen-msg-body');
    body.innerHTML = chatQuoteInMsg(m) + chatContentHtml(m.content, m.id);
    highlightChatCodeBlocks(body);
    bindFullscreenCodeActions(body);
    dlg.querySelector('[data-fs-copy]').onclick = function () { copyText(m.content, dlg.querySelector('.fullscreen-msg-body'), ['.ai-code-head', '.ai-code-gutter']); };
    dlg.querySelector('[data-fs-close]').onclick = function () { dlg.close(); dlg.remove(); };
    dlg.addEventListener('close', function () { if (dlg.parentNode) dlg.remove(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) { dlg.close(); dlg.remove(); } });
    dlg.showModal();
  }

  var chatQuoteTap = { id: '', t: 0 };
  var chatNavTimer = null;
  function resetChatNavIdle() {
    var dock = document.querySelector('.ai-nav-dock'); if (!dock) return;
    dock.classList.remove('retracted');
    clearTimeout(chatNavTimer);
    chatNavTimer = setTimeout(function () { dock.classList.add('retracted'); }, 3000);
  }
  function positionChatNav() {
    var tab = document.querySelector('.ai-side-tab'), dock = document.querySelector('.ai-nav-dock');
    if (!tab || !dock) return;
    var r = tab.getBoundingClientRect();
    dock.style.top = Math.max(8, r.bottom + 20) + 'px';
    dock.style.right = '0px';
  }
  function chatNav(dir) {
    var log = $('#page-chat-log'); if (!log) return;
    if (dir === 'toggle') {
      var dock = document.querySelector('.ai-nav-dock');
      if (!dock) return;
      if (dock.classList.contains('retracted')) { dock.classList.remove('retracted'); resetChatNavIdle(); }
      else { dock.classList.add('retracted'); clearTimeout(chatNavTimer); }
      return;
    }
    resetChatNavIdle();
    if (dir === 'top') { state.chatNavIndex = 0; log.scrollTo({ top: 0, behavior: scrollBehavior() }); return; }
    if (dir === 'bottom') { state.chatNavIndex = null; log.scrollTo({ top: log.scrollHeight, behavior: scrollBehavior() }); return; }
    var msgs = Array.prototype.slice.call(log.querySelectorAll('.ai-msg'));
    if (!msgs.length) return;
    if (state.chatNavIndex == null || state.chatNavIndex < 0 || state.chatNavIndex >= msgs.length) {
      var top = log.getBoundingClientRect().top + 6;
      var idx = msgs.length - 1;
      for (var i = 0; i < msgs.length; i++) {
        if (msgs[i].getBoundingClientRect().bottom > top) { idx = i; break; }
      }
      state.chatNavIndex = idx;
    }
    var target = dir === 'prev' ? Math.max(0, state.chatNavIndex - 1) : Math.min(msgs.length - 1, state.chatNavIndex + 1);
    state.chatNavIndex = target;
    state.chatNavLock = true;
    setTimeout(function () { state.chatNavLock = false; }, 120);
    var mid = msgs[target].getAttribute('data-mid'); if (mid) scrollToChatMessage(mid, true, true);
  }
  function renderChatSidebar() {
    var side = $('#chat-side'); if (!side) return;
    var s = chatActive();
    var users = s.messages.filter(function (m) { return m.role === 'user'; });
    var rows = users.map(function (m, i) {
      var key = s.id + ':' + m.id, open = !!state.aiSideExpanded[key];
      return '<div class="ai-side-item' + (open ? ' expanded' : '') + '" data-ai-side-row="' + esc(m.id) + '"><div class="ai-side-top"><span class="ai-side-num">#' + (i + 1) + '</span><span class="ai-side-time">' + esc(chatFormatDateTime(m.at)) + '</span><button class="ai-side-jump" data-ai-side-jump="' + esc(m.id) + '" type="button">跳转</button></div><div class="ai-side-preview">' + esc(String(m.content || '').replace(/\s+/g, ' ').slice(0, 180)) + '</div><div class="ai-side-full">' + esc(m.content || '') + '</div></div>';
    }).join('');
    side.innerHTML = '<div class="ai-side-head"><b>我的消息</b><span>' + users.length + ' 条</span><button class="ai-side-close" data-ai-side-close type="button">×</button></div><div class="ai-side-list">' + (rows || '<div class="home-empty">还没有发送过消息</div>') + '</div>';
  }
  function toggleChatSide(force) {
    var open = (typeof force === 'boolean') ? force : !state.aiSidebarOpen;
    state.aiSidebarOpen = open;
    var side = $('#chat-side'), scrim = $('#chat-side-scrim'), tab = $('.ai-side-tab');
    if (side) side.classList.toggle('open', open);
    if (scrim) scrim.hidden = !open;
    if (tab) tab.style.display = open ? 'none' : '';
    if (open) { renderChatSidebar(); var list = $('#chat-side .ai-side-list'); if (list) setTimeout(function () { list.scrollTop = list.scrollHeight; }, 50); }
  }
  function renderChatQuote() {
    var bar = $('#chat-quote-bar'); if (!bar) return;
    var q = state.chatQuote, s = chatActive();
    if (!q || q.sid !== s.id) { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.hidden = false;
    bar.innerHTML = '<div class="ai-quote-label">引用 ' + (q.role === 'user' ? '我的消息' : '机器人回复') + ' · ' + esc(chatFormatDateTime(q.at)) + '<button data-ai-quote-close type="button">×</button></div><div class="ai-quote-text">' + esc(String(q.content || '').replace(/\s+/g, ' ').slice(0, 260)) + '</div>';
  }
  function setChatQuote(mid) {
    var s = chatActive(), m = s.messages.find(function (x) { return x.id === mid; }); if (!m) return;
    state.chatQuote = { sid: s.id, mid: m.id, role: m.role, content: m.content, at: m.at || Date.now() };
    renderChatQuote();
    var input = $('#page-chat-input'); if (input) input.focus();
    toggleChatSide(false);
  }
  function chatModelMessage(m) {
    if (!m.quote) return m.content;
    return '【引用' + (m.quote.role === 'user' ? '我的消息' : '机器人回复') + '，' + chatFormatDateTime(m.quote.at) + '】\n' + m.quote.content + '\n【引用结束】\n\n' + m.content;
  }
  function chatQuoteInMsg(m) {
    if (!m.quote) return '';
    return '<div class="ai-quote-in-msg" data-quote-mid="' + esc(m.quote.mid || '') + '" title="双击跳转到原消息"><div class="ai-quote-in-label">引用 ' + (m.quote.role === 'user' ? '我的消息' : '机器人回复') + ' · ' + esc(chatFormatDateTime(m.quote.at)) + '</div><div class="ai-quote-in-text">' + esc(m.quote.content) + '</div></div>';
  }

  // ---------- AI history / trash ----------
  function aiDirPath(id) {
    var st = chatLoadStore(), d = st.dirs.find(function (x) { return x.id === id; });
    if (!d) return '';
    var names = [], guard = 0, cur = d;
    while (cur && guard++ < 30) { names.unshift(cur.name); cur = st.dirs.find(function (x) { return x.id === cur.parentId; }); }
    return names.join(' / ');
  }
  function aiDirIds(id) {
    var st = chatLoadStore(), out = Object.create(null);
    if (!id) return out;
    out[id] = true;
    var changed = true;
    while (changed) {
      changed = false;
      st.dirs.forEach(function (d) { if (!out[d.id] && out[d.parentId]) { out[d.id] = true; changed = true; } });
    }
    return out;
  }
  function aiDirOptions(selected, includeRoot) {
    var st = chatLoadStore();
    var rows = [];
    function walk(parent, depth) {
      st.dirs.filter(function (d) { return (d.parentId || '') === parent; }).forEach(function (d) {
        rows.push({ id: d.id, name: ('　'.repeat(depth)) + (depth ? '└ ' : '') + d.name, depth: depth });
        walk(d.id, depth + 1);
      });
    }
    walk('', 0);
    var html = includeRoot ? '<option value="">（根目录）</option>' : '';
    return html + rows.map(function (r) { return '<option value="' + esc(r.id) + '"' + (r.id === selected ? ' selected' : '') + '>' + esc(r.name) + '</option>'; }).join('');
  }
  function aiCategoryChain(id) {
    var st = chatLoadStore(), chain = [], guard = 0, cur = st.categories.find(function (c) { return c.id === id; });
    while (cur && guard++ < 40) { chain.unshift({ id: cur.id, name: cur.name, parentId: cur.parentId || '' }); cur = st.categories.find(function (c) { return c.id === cur.parentId; }); }
    return chain;
  }
  function aiCategoryPath(id) { return aiCategoryChain(id).map(function (x) { return x.name; }).join(' / '); }
  function aiCategoryIds(id) { var st = chatLoadStore(), out = Object.create(null); if (!id) return out; out[id] = true; var changed = true; while (changed) { changed = false; st.categories.forEach(function (c) { if (!out[c.id] && out[c.parentId]) { out[c.id] = true; changed = true; } }); } return out; }
  function aiCategoryOptions(selected, includeRoot, excludeId) {
    var st = chatLoadStore(), rows = [];
    function walk(parent, depth, seen) {
      if (depth > 30) return;
      st.categories.filter(function (c) { return (c.parentId || '') === parent && c.id !== excludeId && !seen[c.id]; }).forEach(function (c) {
        var next = Object.assign(Object.create(null), seen); next[c.id] = true;
        rows.push({ id: c.id, name: ('　'.repeat(depth)) + (depth ? '└ ' : '') + c.name, depth: depth });
        walk(c.id, depth + 1, next);
      });
    }
    walk('', 0, Object.create(null));
    var html = includeRoot ? '<option value="">（顶级分类）</option>' : '';
    return html + rows.map(function (r) { return '<option value="' + esc(r.id) + '"' + (r.id === selected ? ' selected' : '') + '>' + esc(r.name) + '</option>'; }).join('');
  }
  function aiCategoryChildren(parentId) {
    var st = chatLoadStore();
    return st.categories.filter(function (c) { return (c.parentId || '') === parentId; });
  }
  function aiCategorySessionCount(id) {
    var st = chatLoadStore(), ids = Object.create(null);
    (function mark(x) { ids[x] = true; st.categories.forEach(function (c) { if ((c.parentId || '') === x && !ids[c.id]) mark(c.id); }); })(id);
    return st.sessions.filter(function (s) { return ids[s.categoryId]; }).length;
  }
  function aiDirSessions(id) {
    var st = chatLoadStore();
    return st.sessions.filter(function (s) { return (s.dirId || '') === id; }).sort(function (a, b) { return Number(b.updatedAt || 0) - Number(a.updatedAt || 0); });
  }
  function aiDirArticleRow(s, depth) {
    return '<button class="ai-tree-session' + (chatActive() && chatActive().id === s.id ? ' active' : '') + '" data-hist-open="' + esc(s.id) + '" type="button" style="--level:' + depth + '" title="' + esc(s.title || '新对话') + '"><span class="ai-tree-session-title">' + esc(s.title || '新对话') + '</span><small>' + (s.messages || []).length + '</small></button>';
  }
  function aiTreeSelected(id, type) { return type === 'dir' ? state.aiHistory.dirId === id : state.aiHistory.categoryId === id; }
  function aiTreeAncestorSelected(id, type) {
    var chain = type === 'dir' ? aiDirChain(state.aiHistory.dirId) : aiCategoryChain(state.aiHistory.categoryId);
    return chain.some(function (x) { return x.id === id; });
  }
  function aiDirTreeHtml(parent, depth) {
    var st = chatLoadStore();
    var dirs = st.dirs.filter(function (d) { return (d.parentId || '') === parent; }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'zh'); });
    var html = dirs.map(function (d) {
      var childDirs = aiDirTreeHtml(d.id, depth + 1);
      var articles = aiDirSessions(d.id).map(function (s) { return aiDirArticleRow(s, depth + 1); }).join('');
      var ids = aiDirIds(d.id);
      var count = st.sessions.filter(function (s) { return ids[s.dirId]; }).length;
      var open = aiTreeSelected(d.id, 'dir') || aiTreeAncestorSelected(d.id, 'dir');
      var inner = childDirs + articles;
      var head = '<span class="ai-tree-caret">▸</span><span class="ai-tree-name" data-hist-dir="' + esc(d.id) + '" title="' + esc(d.name) + '" style="--level:' + depth + '">' + esc(d.name) + '</span><em>' + count + '</em>';
      if (!inner) return '<div class="ai-tree-leaf"><button class="ai-hist-dir' + (aiTreeSelected(d.id, 'dir') ? ' active' : '') + '" data-hist-dir="' + esc(d.id) + '" type="button" style="--level:' + depth + '"><span class="ai-tree-caret">·</span><span class="ai-tree-name">' + esc(d.name) + '</span><em>' + count + '</em></button></div>';
      return '<details class="ai-tree-group"' + (open ? ' open' : '') + ' data-tree-dir="' + esc(d.id) + '"><summary class="ai-tree-summary' + (aiTreeSelected(d.id, 'dir') ? ' active' : '') + '" style="--level:' + depth + '">' + head + '</summary><div class="ai-tree-children">' + inner + '</div></details>';
    }).join('');
    if (!parent) {
      var rootSessions = aiDirSessions('').map(function (s) { return aiDirArticleRow(s, 0); }).join('');
      var rootOpen = !!state.aiHistory.dirId && false;
      if (rootSessions) html += '<details class="ai-tree-group ai-tree-unclassified"' + (rootOpen ? ' open' : '') + '><summary class="ai-tree-summary"><span class="ai-tree-caret">▸</span><span class="ai-tree-name">未分类</span><em>' + aiDirSessions('').length + '</em></summary><div class="ai-tree-children">' + rootSessions + '</div></details>';
    }
    return html;
  }
  function aiCategoryTreeHtml(parent, depth) {
    return aiCategoryChildren(parent).sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'zh'); }).map(function (c) {
      var child = aiCategoryTreeHtml(c.id, depth + 1);
      var count = aiCategorySessionCount(c.id);
      var open = aiTreeSelected(c.id, 'cat') || aiTreeAncestorSelected(c.id, 'cat');
      if (!child) return '<div class="ai-cat-leaf"><button class="ai-hist-dir" data-hist-cat="' + esc(c.id) + '" type="button" style="--level:' + depth + '"><span class="ai-tree-caret">·</span><span>' + esc(c.name) + '</span><em>' + count + '</em></button></div>';
      return '<details class="ai-cat-tree-group"' + (open ? ' open' : '') + '><summary class="ai-tree-summary ai-cat-summary' + (aiTreeSelected(c.id, 'cat') ? ' active' : '') + '" style="--level:' + depth + '"><span class="ai-tree-caret">▸</span><span class="ai-tree-name" data-hist-cat="' + esc(c.id) + '">' + esc(c.name) + '</span><em>' + count + '</em></summary><div class="ai-tree-children">' + child + '</div></details>';
    }).join('');
  }
  function aiHistHasText(hay, val, op) {
    var h = String(hay || '').toLowerCase(), v = String(val || '').trim().toLowerCase();
    if (!v) return true;
    if (op === 'not_contains') return h.indexOf(v) < 0;
    if (op === 'equals') return h === v;
    return String(hay || '').toLowerCase().indexOf(v) >= 0;
  }
  function aiHistMsgTimes(s, from, to) {
    return (s.messages || []).some(function (m) { var t = Number(m.at || 0); return (!from || t >= from) && (!to || t <= to); });
  }
  function aiHistSessionTexts(s) {
    var users = [], bots = [];
    (s.messages || []).forEach(function (m) { if (m.role === 'user') users.push(m.content); else bots.push(m.content); });
    return { users: users.join('\n'), bots: bots.join('\n') };
  }
  function aiHistConditionMatch(s, c) {
    var f = c.field, op = c.op || 'contains', val = c.value || '';
    var texts = aiHistSessionTexts(s);
    if (f === 'title') return aiHistHasText(s.title, val, op);
    if (f === 'user') return aiHistHasText(texts.users, val, op);
    if (f === 'assistant') return aiHistHasText(texts.bots, val, op);
    if (f === 'tag') { var has = (s.tags || []).some(function (t) { return String(t).toLowerCase() === String(val).toLowerCase(); }); return op === 'is_not' ? !has : has; }
    if (f === 'dir') { var want = aiDirIds(val); var hasDir = !!want[s.dirId]; return op === 'is_not' ? !hasDir : hasDir; }
    if (f === 'category') { var eq = !!val && s.categoryId === val; return op === 'is_not' ? !eq : eq; }
    if (f === 'sessionCreated') {
      if (!val) return true;
      var ct = Number(s.createdAt) || 0, cv = new Date(val).getTime();
      if (!isFinite(cv)) return true;
      if (op === 'before') return ct <= cv;
      if (op === 'after') return ct >= cv;
      var cd = new Date(val), cds = new Date(cd.getFullYear(), cd.getMonth(), cd.getDate()).getTime(), cde = cds + 86399999;
      if (op === 'is_not') return ct < cds || ct > cde;
      return ct >= cds && ct <= cde;
    }
    if (f === 'messageAt') {
      if (!val) return true;
      var mv = new Date(val).getTime(); if (!isFinite(mv)) return true;
      var msgs = s.messages || [];
      if (op === 'before') return msgs.some(function (m) { return Number(m.at || 0) <= mv; });
      if (op === 'after') return msgs.some(function (m) { return Number(m.at || 0) >= mv; });
      var md = new Date(val), mds = new Date(md.getFullYear(), md.getMonth(), md.getDate()).getTime(), mde = mds + 86399999;
      var hasInDay = msgs.some(function (m) { var at = Number(m.at || 0); return at >= mds && at <= mde; });
      return op === 'is_not' ? !hasInDay : hasInDay;
    }
    return true;
  }
  function aiHistMatches(s) {
    var f = state.aiHistory;
    var quick = [];
    var texts = aiHistSessionTexts(s);
    if (f.quick && f.quick.trim()) { var allText = (s.title || '') + '\n' + texts.users + '\n' + texts.bots; if (!aiHistHasText(allText, f.quick)) return false; }
    if (f.qTitle && f.qTitle.trim()) quick.push(aiHistHasText(s.title, f.qTitle));
    if (f.qUser && f.qUser.trim()) quick.push(aiHistHasText(texts.users, f.qUser));
    if (f.qBot && f.qBot.trim()) quick.push(aiHistHasText(texts.bots, f.qBot));
    if (f.dirId && !aiDirIds(f.dirId)[s.dirId]) return false;
    if (f.categoryId && !aiCategoryIds(f.categoryId)[s.categoryId]) return false;
    if (f.tag && !(s.tags || []).some(function (t) { return String(t).toLowerCase() === f.tag.toLowerCase(); })) return false;
    var cf = f.createdFrom ? new Date(f.createdFrom + 'T00:00').getTime() : 0, ct = f.createdTo ? new Date(f.createdTo + 'T23:59:59.999').getTime() : 0;
    if (cf && Number(s.createdAt || 0) < cf) return false;
    if (ct && Number(s.createdAt || 0) > ct) return false;
    var mf = f.msgFrom ? new Date(f.msgFrom + 'T00:00').getTime() : 0, mt = f.msgTo ? new Date(f.msgTo + 'T23:59:59.999').getTime() : 0;
    if ((mf || mt) && !aiHistMsgTimes(s, mf, mt)) return false;
    var conds = (f.conditions || []).filter(function (c) { return c.field && c.value !== '' && c.value != null; });
    var vals = quick.concat(conds.map(function (c) { return aiHistConditionMatch(s, c); }));
    if (!vals.length) return true;
    return f.match === 'or' ? vals.some(Boolean) : vals.every(Boolean);
  }
  function aiHistFilteredSessions() {
    var st = chatLoadStore();
    return sortArray('hist', st.sessions.filter(aiHistMatches));
  }
  function aiHistSnippet(s) {
    var f = state.aiHistory, q = f.qUser || f.qBot || f.qTitle || f.quick;
    var msgs = s.messages || [];
    var hit = q ? msgs.find(function (m) { return String(m.content).toLowerCase().indexOf(String(q).toLowerCase()) >= 0; }) : null;
    return hit ? chatSnippet(hit.content, String(q).split(/\s+/)[0]) : esc(String((msgs[msgs.length - 1] || {}).content || '（空会话）').replace(/\s+/g, ' ').slice(0, 140));
  }
  function aiHistRowHtml(s) {
    var st = chatLoadStore(), sel = state.aiHistory.selected || {};
    var cat = st.categories.find(function (x) { return x.id === s.categoryId; });
    var dirPath = aiDirPath(s.dirId || '');
    var fullMeta = (s.messages || []).length + ' 条 · 创建 ' + chatFormatDateTime(s.createdAt) + (dirPath ? ' · 📁 ' + dirPath : ' · 根目录') + (cat ? ' · 🏷 ' + aiCategoryPath(cat.id) : '') + ((s.tags || []).length ? ' · #' + s.tags.join(' #') : '');
    return '<div class="ai-hist-row" data-page-row data-hist-row="' + esc(s.id) + '">' +
      '<label class="ai-hist-check"><input type="checkbox" data-hist-check="' + esc(s.id) + '"' + (sel[s.id] ? ' checked' : '') + ' aria-label="选择会话"></label>' +
      '<div class="ai-hist-row-main" data-hist-open="' + esc(s.id) + '">' +
        '<div class="ai-hist-row-top"><b class="truncate" title="' + esc(s.title || '新对话') + '">' + esc(s.title || '新对话') + '</b><span class="ai-hist-date" title="' + esc(chatFormatDateTime(s.updatedAt)) + '">' + esc(chatFormatDateTime(s.updatedAt)) + '</span></div>' +
        '<div class="ai-hist-snippet" title="' + esc(String((s.messages || []).slice(-1)[0] && (s.messages || []).slice(-1)[0].content || '')) + '">' + aiHistSnippet(s) + '</div>' +
        '<div class="ai-hist-meta" title="' + esc(fullMeta) + '">' + esc(fullMeta) + '</div>' +
      '</div>' +
      '<div class="ai-hist-actions"><button class="btn ghost" data-hist-continue="' + esc(s.id) + '" type="button">继续对话</button><button class="btn ghost danger" data-hist-trash="' + esc(s.id) + '" type="button">删除</button></div></div>';
  }
  function aiHistHeadHtml() {
    var cols = [{ key: 'title', label: '会话主题', dir: 'asc' }, { key: 'messages', label: '消息数' }, { key: 'updatedAt', label: '更新时间' }, { key: 'createdAt', label: '创建时间' }, { key: 'dirPath', label: '目录' }, { key: 'categoryName', label: '分类' }];
    return '<div class="ai-hist-listhead">' + sortHeaderHtml('hist', cols) + '<div class="hist-head-tools">' + viewToggleHtml('hist') + '</div></div>' + sortChipsHtml('hist');
  }
  function aiHistResultHtml() {
    var pg = pageSlice('hist', aiHistFilteredSessions());
    if (!pg.total) return '<div class="home-empty">没有匹配的历史会话，调整筛选条件试试</div>';
    return pg.rows.map(aiHistRowHtml).join('');
  }
  function aiHistPagerHtml() {
    var pg = pageSlice('hist', aiHistFilteredSessions());
    return pagerHtml('hist', pg.total, pg.page, pg.pages, pg.size, '#hist-results-scroll');
  }
  function aiHistRefresh() {
    var pg = pageSlice('hist', aiHistFilteredSessions());
    var box = $('#ai-hist-results');
    if (box) {
      box.className = 'ai-hist-results hist-view-' + getViewMode('hist');
      box.innerHTML = aiHistResultHtml();
      var sc = $('#hist-results-scroll'); if (sc) sc.scrollTop = 0;
    }
    var head = $('#hist-tablehead'); if (head) head.innerHTML = aiHistHeadHtml();
    var pager = $('#hist-pager'); if (pager) { pager.innerHTML = aiHistPagerHtml(); pager.hidden = !pg.total; }
    var meta = $('#ai-hist-count'); if (meta) meta.textContent = pg.total + ' / ' + chatLoadStore().sessions.length;
    var selectedIds = aiHistSelectedIds();
    var selectedMap = state.aiHistory.selected || Object.create(null);
    Object.keys(selectedMap).forEach(function (k) { if (!selectedMap[k] || selectedIds.indexOf(k) < 0) delete selectedMap[k]; });
    var sel = $('#ai-hist-selected'); if (sel) sel.textContent = selectedIds.length;
    var badge = $('#hist-filter-badge'); if (badge) { var f = state.aiHistory; var n = [f.quick, f.qTitle, f.qUser, f.qBot, f.createdFrom, f.createdTo, f.msgFrom, f.msgTo, f.tag, f.dirId, f.categoryId].filter(Boolean).length + (f.conditions || []).filter(function (c) { return c.value !== '' && c.value != null; }).length; badge.hidden = !n; badge.textContent = n ? ('已启用 ' + n + ' 项筛选') : ''; }
  }
  function aiHistConditionHtml(c) {
    var st = chatLoadStore();
    var fields = [['title','会话主题'],['user','我的内容'],['assistant','机器人内容'],['tag','标签'],['dir','目录'],['category','分类'],['sessionCreated','会话创建时间'],['messageAt','对话时间']];
    var isTime = c.field === 'sessionCreated' || c.field === 'messageAt';
    var isLookup = c.field === 'tag' || c.field === 'dir' || c.field === 'category';
    var ops = isTime ? [['before','早于'],['after','晚于'],['is','是'],['is_not','不是']]
      : isLookup ? [['is','是'],['is_not','不是']]
      : [['contains','包含'],['not_contains','不包含'],['equals','等于']];
    if (!ops.some(function (x) { return x[0] === c.op; })) c.op = ops[0][0];
    return '<div class="ai-hist-cond" data-hc-row="' + esc(c.id) + '"><select class="select" data-hc-field="' + esc(c.id) + '">' + fields.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === c.field ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select>' +
      '<select class="select" data-hc-op="' + esc(c.id) + '">' + ops.map(function (x) { return '<option value="' + x[0] + '"' + (x[1] === c.op || x[0] === c.op ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select>' +
      (c.field === 'dir' ? '<select class="select" data-hc-val="' + esc(c.id) + '">' + aiDirOptions(c.value, true) + '</select>' : c.field === 'category' ? '<select class="select" data-hc-val="' + esc(c.id) + '"><option value="">（选择分类）</option>' + st.categories.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === c.value ? ' selected' : '') + '>' + esc(aiCategoryPath(x.id)) + '</option>'; }).join('') + '</select>' : c.field === 'tag' ? '<input class="input" data-hc-val="' + esc(c.id) + '" value="' + esc(c.value || '') + '" placeholder="标签名">' : (c.field === 'sessionCreated' || c.field === 'messageAt') ? '<input class="input" type="datetime-local" data-hc-val="' + esc(c.id) + '" value="' + esc(c.value || '') + '">' : '<input class="input" data-hc-val="' + esc(c.id) + '" value="' + esc(c.value || '') + '" placeholder="内容">') +
      '<button class="btn ghost" data-hist-del-cond="' + esc(c.id) + '" type="button">移除</button></div>';
  }
  function aiHistFilterHtml(f, st, tags) {
    var advanced = [
      '<div class="ai-hist-filter-row"><label>会话主题<input class="input" id="hist-q-title" value="' + esc(f.qTitle) + '" placeholder="标题关键词"></label><label>我的内容<input class="input" id="hist-q-user" value="' + esc(f.qUser) + '" placeholder="我发过的内容"></label><label>机器人内容<input class="input" id="hist-q-bot" value="' + esc(f.qBot) + '" placeholder="机器人回复内容"></label><label>组合<select class="select" id="hist-match"><option value="and"' + (f.match === 'and' ? ' selected' : '') + '>同时满足（与）</option><option value="or"' + (f.match === 'or' ? ' selected' : '') + '>任一满足（或）</option></select></label></div>',
      '<div class="ai-hist-filter-row"><label>会话创建从<input class="input" type="date" id="hist-created-from" value="' + esc(f.createdFrom) + '"></label><label>到<input class="input" type="date" id="hist-created-to" value="' + esc(f.createdTo) + '"></label><label>对话时间从<input class="input" type="date" id="hist-msg-from" value="' + esc(f.msgFrom) + '"></label><label>到<input class="input" type="date" id="hist-msg-to" value="' + esc(f.msgTo) + '"></label><label>标签<input class="input" id="hist-tag" value="' + esc(f.tag) + '" placeholder="精确标签"></label></div>',
      '<div class="ai-hist-conds"><div class="ai-hist-conds-head"><b>高级组合条件</b><span>同一指标可多次添加</span><button class="btn ghost" data-hist-add-cond type="button">添加条件</button></div>' + ((f.conditions || []).map(aiHistConditionHtml).join('') || '<div class="home-empty">还没有高级条件</div>') + '</div>'
    ].join('');
    return '<div class="ai-hist-filter"><div class="hist-search-row"><input class="input hist-quick" id="hist-quick" value="' + esc(f.quick) + '" placeholder="搜索标题、我的内容、机器人内容…"><button class="btn primary" data-hist-search type="button">搜索</button><button class="btn ghost" data-hist-toggle-filter type="button">' + (f.filterOpen ? '收起筛选' : '展开更多') + '</button><span class="hist-filter-badge" id="hist-filter-badge" hidden></span></div><div class="ai-hist-filter-advanced" id="hist-filter-advanced"' + (f.filterOpen ? '' : ' hidden') + '>' + advanced + '</div></div>';
  }
  function renderAIHistoryPage() {
    var st = chatLoadStore(), f = state.aiHistory;
    if (!f.sorts || !f.sorts.length) f.sorts = state.sorts.hist || [{ key: 'updatedAt', dir: 'desc' }];
    var tags = Array.from(new Set(st.sessions.reduce(function (a, s) { return a.concat(s.tags || []); }, []))).sort();
    var pg = pageSlice('hist', aiHistFilteredSessions());
    $('#pagePane').innerHTML = pageHead('历史记录', '目录、分类、标签、组合筛选、批量迁移与导入导出') +
      '<div class="ai-hist-page"><aside class="ai-hist-side"><div class="ai-hist-side-tabs">' +
        [['dir','目录'],['cat','分类'],['tag','标签']].map(function (x) { return '<button class="ai-hist-side-tab' + (f.sideTab === x[0] ? ' active' : '') + '" data-hist-side-tab="' + x[0] + '" type="button">' + x[1] + (x[0] === 'dir' && f.dirId ? ' ·1' : x[0] === 'cat' && f.categoryId ? ' ·1' : x[0] === 'tag' && f.tag ? ' ·1' : '') + '</button>'; }).join('') + '</div>' +
        '<div class="ai-hist-side-panel"' + (f.sideTab === 'dir' ? '' : ' hidden') + '><button class="ai-hist-dir' + (!f.dirId ? ' active' : '') + '" data-hist-dir="" type="button"><span>全部会话</span><em>' + st.sessions.length + '</em></button>' + aiDirTreeHtml('', 0) +
        '<div class="ai-hist-side-actions"><button class="btn ghost" data-hist-add-dir type="button">新建子目录</button><button class="btn ghost" data-hist-rename-dir type="button">重命名</button><button class="btn ghost danger" data-hist-del-dir type="button">删除</button></div></div>' +
        '<div class="ai-hist-side-panel"' + (f.sideTab === 'cat' ? '' : ' hidden') + '><div class="ai-cat-tree"><button class="ai-hist-dir' + (!f.categoryId ? ' active' : '') + '" data-hist-cat="" type="button"><span>全部分类</span><em>' + st.sessions.length + '</em></button>' + aiCategoryTreeHtml('', 0) + '</div>' +
        '<div class="ai-hist-side-actions"><button class="btn ghost" data-hist-add-cat type="button">新建子分类</button><button class="btn ghost" data-hist-rename-cat type="button">重命名</button><button class="btn ghost danger" data-hist-del-cat type="button">删除</button></div></div>' +
        '<div class="ai-hist-side-panel"' + (f.sideTab === 'tag' ? '' : ' hidden') + '><div class="ai-hist-chips"><button class="ai-chip' + (!f.tag ? ' active' : '') + '" data-hist-tag="" type="button">全部</button>' + tags.map(function (t) { return '<button class="ai-chip' + (f.tag === t ? ' active' : '') + '" data-hist-tag="' + esc(t) + '" type="button">#' + esc(t) + '</button>'; }).join('') + '</div></div></aside>' +
      '<main class="ai-hist-main">' + aiHistFilterHtml(f, st, tags) +
      '<div class="ai-hist-toolbar"><span>匹配 <b id="ai-hist-count">' + pg.total + '</b> / ' + st.sessions.length + ' 个会话 · 已选 <b id="ai-hist-selected">' + aiHistSelectedIds().length + '</b></span><details class="hist-batch-menu"><summary class="btn ghost">批量操作</summary><div class="hist-batch-actions"><button class="btn ghost" data-hist-select-all type="button">全选筛选结果</button><button class="btn ghost" data-hist-select-none type="button">清空选择</button><button class="btn ghost" data-hist-move type="button">移动到目录</button><button class="btn ghost" data-hist-category type="button">设置分类</button><button class="btn ghost" data-hist-tags type="button">设置标签</button><button class="btn ghost" data-hist-export type="button">导出选中</button><button class="btn ghost" data-hist-import type="button">导入</button><button class="btn ghost danger" data-hist-delete type="button">批量删除</button></div></details></div>' +
      '<div class="ai-hist-listhead" id="hist-tablehead">' + aiHistHeadHtml() + '</div>' +
      '<div class="hist-scroll" id="hist-results-scroll"><div class="ai-hist-results hist-view-' + getViewMode('hist') + '" id="ai-hist-results">' + aiHistResultHtml() + '</div></div>' +
      '<div class="pager" id="hist-pager"' + (pg.total ? '' : ' hidden') + '>' + aiHistPagerHtml() + '</div>' +
      '<input type="file" id="hist-import-file" accept="application/json,.json" hidden></main></div>';
    var file = $('#hist-import-file'); if (file) file.onchange = function () { var ff = file.files && file.files[0]; if (ff) aiHistImportFile(ff); file.value = ''; };
    aiHistRefresh();
  }

  function aiHistSelectedIds() {
    var st = chatLoadStore(), sel = state.aiHistory.selected || {};
    var alive = new Set(st.sessions.map(function (x) { return x.id; }));
    return Object.keys(sel).filter(function (k) { return sel[k] && alive.has(k); });
  }
  function aiHistApply(patch, opts) {
    var ids = aiHistSelectedIds();
    if (!ids.length) { toast('先勾选会话'); return false; }
    var st = chatLoadStore();
    ids.forEach(function (id) {
      var s = st.sessions.find(function (x) { return x.id === id; }); if (!s) return;
      if (patch.dirId !== undefined) s.dirId = patch.dirId;
      if (patch.categoryId !== undefined) s.categoryId = patch.categoryId;
      if (patch.tags) { patch.tags.forEach(function (t) { if (t && s.tags.indexOf(t) < 0) s.tags.push(t); }); }
      s.updatedAt = Date.now();
    });
    chatPersist();
    if (patch.dirId !== undefined || patch.categoryId !== undefined) renderAIHistoryPage(); else aiHistRefresh();
    toast((opts && opts.msg) || '已更新 ' + ids.length + ' 个会话');
    return true;
  }
  function aiHistExport() {
    var ids = aiHistSelectedIds();
    var st = chatLoadStore();
    var sessions = ids.length ? st.sessions.filter(function (s) { return ids.indexOf(s.id) >= 0; }) : aiHistFilteredSessions();
    if (!sessions.length) { toast('没有可导出的会话'); return; }
    var payload = { type: 'studio-ai-history', version: 1, exportedAt: new Date().toISOString(), dirs: st.dirs, categories: st.categories, sessions: sessions };
    downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }), 'ai-history-' + new Date().toISOString().slice(0, 10) + '.json');
    toast('已导出 ' + sessions.length + ' 个会话');
  }
  async function aiHistImportFile(file) {
    if (!file) return;
    if (Number(file.size) > 10 * 1024 * 1024) { toast('导入文件超过 10MB 上限，请拆分后重试', 'fail'); return; }
    var text = '';
    try { text = await file.text(); } catch (e) { toast('读取导入文件失败', 'fail'); return; }
    var data; try { data = JSON.parse(text); } catch (e) { toast('不是有效的 JSON 文件', 'fail'); return; }
    aiHistImportData(data);
  }
  function aiHistImportData(data) {
    if (!data || data.type !== 'studio-ai-history' || !Array.isArray(data.sessions)) { toast('文件格式不是 Studio 历史记录', 'fail'); return; }
    if (data.sessions.length > 5000) { toast('导入的会话数量超过 5000 条上限', 'fail'); return; }
    var st = chatLoadStore(), dirMap = Object.create(null), catMap = Object.create(null);
    (Array.isArray(data.dirs) ? data.dirs : []).slice(0, 1000).forEach(function (d) { if (!d || !d.id) return; var did = String(d.id).slice(0, 100); if (!st.dirs.some(function (x) { return x.id === did; })) st.dirs.push({ id: did, name: String(d.name || '目录').slice(0, 120), parentId: String(d.parentId || '').slice(0, 100), createdAt: Number(d.createdAt) || Date.now(), updatedAt: Number(d.updatedAt) || Date.now() }); dirMap[d.id] = did; });
    (Array.isArray(data.categories) ? data.categories : []).slice(0, 2000).forEach(function (c) { if (!c || !c.id) return; var cid = String(c.id).slice(0, 100); if (!st.categories.some(function (x) { return x.id === cid; })) st.categories.push({ id: cid, name: String(c.name || '分类').slice(0, 120), parentId: String(c.parentId || '').slice(0, 100), createdAt: Number(c.createdAt) || Date.now(), updatedAt: Number(c.updatedAt) || Date.now() }); catMap[c.id] = cid; });
    // 清理导入数据中自引用/成环的父子关系，避免目录树渲染时出现循环或丢节点。
    [st.dirs, st.categories].forEach(function (list) {
      var byId = Object.create(null); list.forEach(function (x) { byId[x.id] = x; });
      list.forEach(function (x) {
        var seen = {}; seen[x.id] = true; var cur = x.parentId || '';
        while (cur) {
          if (seen[cur] || !byId[cur]) { x.parentId = ''; break; }
          seen[cur] = true; cur = byId[cur].parentId || '';
        }
      });
    });
    var added = 0;
    data.sessions.slice(0, 5000).forEach(function (raw) {
      if (!raw || !raw.id) return; var s = chatNormalizeSession(raw);
      if (raw.dirId && dirMap[raw.dirId]) s.dirId = dirMap[raw.dirId];
      if (raw.categoryId && catMap[raw.categoryId]) s.categoryId = catMap[raw.categoryId];
      var old = st.sessions.find(function (x) { return x.id === s.id; });
      if (old) Object.assign(old, chatMergeSession(old, s)); else { st.sessions.unshift(s); added++; }
      st.tombstones = st.tombstones.filter(function (id) { return id !== s.id; });
      chatSyncSend({ type: 'restore', ids: [s.id], clientId: state.aiSync.clientId });
    });
    chatPersist(); if (state.view === 'ai-history') renderAIHistoryPage(); toast('导入完成：新增 ' + added + ' 个会话');
  }
  function aiHistAllDirs() {
    var st = chatLoadStore();
    return st.dirs.map(function (d) { return { id: d.id, name: d.name, path: aiDirPath(d.id), parentId: d.parentId || '' }; });
  }
  function aiHistDirCreatePath(parentId, raw) {
    var st = chatLoadStore();
    var parentChain = aiDirChain(parentId || '');
    var pieces = String(raw || '').split('/').map(function (x) { return x.trim(); }).filter(Boolean);
    if (!pieces.length) return { id: parentId || '', created: 0, path: parentId ? aiDirPath(parentId) : '' };
    var chain = parentChain.concat(pieces.map(function (name) { return { name: name }; }));
    var r = aiEnsureDirectoryChain(chain);
    return { id: r.id, created: r.created, path: aiDirPath(r.id) };
  }
  function aiHistCategoryEnsure(name, parentId) {
    var st = chatLoadStore(), q = String(name || '').trim(), pid = String(parentId || '');
    if (pid && !st.categories.some(function (c) { return c.id === pid; })) pid = '';
    if (!q) return null;
    var found = st.categories.find(function (c) { return c.name === q && (c.parentId || '') === pid; });
    if (found) return { id: found.id, created: 0, name: found.name, parentId: found.parentId || '' };
    var id = 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    st.categories.push({ id: id, name: q, parentId: pid, createdAt: Date.now(), updatedAt: Date.now() });
    return { id: id, created: 1, name: q, parentId: pid };
  }
  function aiHistSuggestionHtml(list, kind, limit) {
    list = list.slice(0, limit || 12);
    if (!list.length) return '<div class="hist-pick-empty">没有匹配项，直接保存会在当前父级下新建</div>';
    return list.map(function (x) {
      var label = x.path || x.name;
      return '<button class="hist-pick-item" type="button" data-pick-kind="' + kind + '" data-pick-id="' + esc(x.id) + '" data-pick-label="' + esc(label) + '"><span>' + esc(label) + '</span>' + (kind === 'dir' ? '<small>目录</small>' : '<small>分类</small>') + '</button>';
    }).join('');
  }
  function openAIHistPick(title, mode) {
    var st = chatLoadStore();
    if (!aiHistSelectedIds().length) { toast('先勾选会话'); return; }
    var dlg = document.createElement('dialog');
    dlg.className = 'dlg wide hist-pick-dlg';
    dlg.setAttribute('aria-label', title || '选择目录或分类');
    var isDir = mode === 'dir', isCat = mode === 'category';
    var parentSelect = isDir ? '<label class="hist-pick-field">新建目录的父级<select class="select" id="hist-pick-parent">' + aiDirOptions(state.aiHistory.dirId, true) + '</select></label>' : (isCat ? '<label class="hist-pick-field">新建分类的父级<select class="select" id="hist-pick-parent">' + aiCategoryOptions(state.aiHistory.categoryId, true) + '</select></label>' : '');
    dlg.innerHTML = '<div class="dlg-form"><div class="ai-chat-dlg-head"><h2>' + esc(title) + '</h2><button class="btn ghost" data-hist-pick-cancel type="button">关闭</button></div>' +
      '<div class="dlg-sub">将应用到已选中的 ' + aiHistSelectedIds().length + ' 个会话；输入文字会实时列出已有选项，没有匹配时保存会新建并立即应用。</div>' +
      parentSelect +
      '<label class="hist-pick-field">搜索或输入新名称<input class="input" id="hist-pick-input" autocomplete="off" placeholder="' + (isDir ? '例如：工作/项目' : isCat ? '例如：灵感' : '例如：重要, 工作') + '"></label>' +
      '<div class="hist-pick-suggest" id="hist-pick-suggest"></div>' +
      '<div class="hist-pick-hint" id="hist-pick-hint">输入名称搜索已有项，或直接保存新建</div>' +
      '<div class="dlg-actions"><button class="btn ghost" data-hist-pick-cancel type="button">取消</button><button class="btn primary" data-hist-pick-ok type="button">保存并应用</button></div></div>';
    document.body.appendChild(dlg);
      ensureDialogRemovedOnClose(dlg);
    var input = dlg.querySelector('#hist-pick-input'), suggest = dlg.querySelector('#hist-pick-suggest'), hint = dlg.querySelector('#hist-pick-hint'), okBtn = dlg.querySelector('[data-hist-pick-ok]');
    var parentSel = dlg.querySelector('#hist-pick-parent');
    var pickedId = '', pickedLabel = '';
    function close() { try { dlg.close(); } catch (e) {} dlg.remove(); }
    function allOptions() {
      if (isDir) return aiHistAllDirs();
      if (isCat) return st.categories.map(function (c) { return { id: c.id, name: c.name, path: aiCategoryPath(c.id) || c.name, parentId: c.parentId || '' }; });
      var set = Object.create(null);
      st.sessions.forEach(function (s) { (s.tags || []).forEach(function (t) { set[t] = 1; }); });
      return Object.keys(set).sort().map(function (t) { return { id: t, name: t, path: t }; });
    }
    function renderSuggest() {
      var q = input.value.trim().toLowerCase();
      var list = allOptions().filter(function (x) { return !q || String(x.path).toLowerCase().indexOf(q) >= 0 || String(x.name).toLowerCase().indexOf(q) >= 0; });
      suggest.innerHTML = aiHistSuggestionHtml(list, isDir ? 'dir' : isCat ? 'cat' : 'tag', 14);
      suggest.querySelectorAll('[data-pick-id]').forEach(function (b) {
        b.onclick = function () {
          pickedId = b.getAttribute('data-pick-id'); pickedLabel = b.getAttribute('data-pick-label');
          input.value = pickedLabel;
          updateHint();
        };
      });
      updateHint();
    }
    function updateHint() {
      var v = input.value.trim();
      if (!v && !pickedId) { hint.textContent = isDir ? '留空则移动到根目录' : '请输入名称或选择已有项'; okBtn.textContent = '保存并应用'; return; }
      if (pickedId) { hint.textContent = (isDir ? '将移动到已有目录：' : '将使用已有分类：') + pickedLabel; okBtn.textContent = isDir ? '移动' : '设置分类'; return; }
      if (isDir) {
        var match = aiHistAllDirs().find(function (x) { return x.path === v || x.name === v; });
        if (match) { hint.textContent = '将移动到已有目录：' + match.path; okBtn.textContent = '移动'; }
        else { hint.textContent = '没有匹配目录：保存后会在所选父级下新建「' + v + '」并移动'; okBtn.textContent = '新建并移动'; }
      } else if (isCat) {
        var cm = st.categories.find(function (c) { return c.name === v; });
        if (cm) { hint.textContent = '将使用已有分类：' + cm.name; okBtn.textContent = '设置分类'; }
        else { hint.textContent = '没有匹配分类：保存后新建「' + v + '」并应用到会话'; okBtn.textContent = '新建并设置'; }
      } else {
        hint.textContent = '多个标签用逗号或空格分隔，会追加到会话';
        okBtn.textContent = '添加标签';
      }
    }
    input.addEventListener('input', function () { pickedId = ''; pickedLabel = ''; renderSuggest(); });
    if (parentSel) parentSel.addEventListener('change', function () { pickedId = ''; renderSuggest(); });
    renderSuggest();
    dlg.querySelectorAll('[data-hist-pick-cancel]').forEach(function (b) { b.onclick = close; });
    okBtn.onclick = function () {
      var v = input.value.trim();
      if (mode === 'tags') {
        var tags = String(v || '').split(/[,，;；\s]+/).map(function (x) { return x.trim(); }).filter(Boolean);
        if (!tags.length) { toast('请输入标签'); return; }
        aiHistApply({ tags: tags }, { msg: '已添加标签' }); close(); return;
      }
      if (isCat) {
        var c = pickedId ? { id: pickedId, name: pickedLabel, created: 0 } : aiHistCategoryEnsure(v, parentSel ? parentSel.value : '');
        if (!c) { toast('请输入分类名称或选择已有分类'); return; }
        aiHistApply({ categoryId: c.id }, { msg: c.created ? '已新建分类并应用' : '已设置分类' }); close(); return;
      }
      if (isDir) {
        var targetId = pickedId;
        var created = 0;
        if (!targetId) {
          if (!v) targetId = '';
          else {
            var match = aiHistAllDirs().find(function (x) { return x.path === v || x.name === v; });
            if (match) targetId = match.id;
            else { var r = aiHistDirCreatePath(parentSel.value, v); targetId = r.id; created = r.created; }
          }
        }
        aiHistApply({ dirId: targetId }, { msg: created ? '已新建目录并移动 ' + aiHistSelectedIds().length + ' 个会话' : '已移动到目录' }); close(); return;
      }
    };
    dlg.addEventListener('click', function (e) { if (e.target === dlg) close(); });
    dlg.showModal();
    setTimeout(function () { input.focus(); }, 50);
  }
  function openAIHistCreateDir() {
    var st = chatLoadStore();
    var parent = state.aiHistory.dirId || '';
    var dlg = document.createElement('dialog');
    dlg.className = 'dlg';
    dlg.setAttribute('aria-label', '新建目录');
    dlg.innerHTML = '<div class="dlg-form"><h2>新建目录</h2><div class="dlg-sub">支持输入多级路径，例如「工作/项目」；父级为当前选中的目录。</div>' +
      '<label>父级<select class="select" id="hist-create-parent">' + aiDirOptions(parent, true) + '</select></label>' +
      '<label>目录名/路径<input class="input" id="hist-create-input" placeholder="工作/项目" autocomplete="off"></label>' +
      '<div class="hist-pick-suggest" id="hist-create-suggest"></div>' +
      '<div class="dlg-actions"><button class="btn ghost" data-hist-create-cancel type="button">取消</button><button class="btn primary" data-hist-create-ok type="button">保存</button></div></div>';
    document.body.appendChild(dlg);
      ensureDialogRemovedOnClose(dlg);
    function close() { try { dlg.close(); } catch (e) {} dlg.remove(); }
    function render() {
      var q = dlg.querySelector('#hist-create-input').value.trim().toLowerCase();
      var list = aiHistAllDirs().filter(function (x) { return !q || x.path.toLowerCase().indexOf(q) >= 0 || x.name.toLowerCase().indexOf(q) >= 0; });
      var box = dlg.querySelector('#hist-create-suggest');
      box.innerHTML = list.slice(0, 10).map(function (x) { return '<button class="hist-pick-item" type="button" data-create-dir="' + esc(x.id) + '"><span>' + esc(x.path) + '</span><small>已存在</small></button>'; }).join('') || '<div class="hist-pick-empty">没有匹配目录，保存会新建</div>';
      box.querySelectorAll('[data-create-dir]').forEach(function (b) { b.onclick = function () { state.aiHistory.dirId = b.getAttribute('data-create-dir'); close(); renderAIHistoryPage(); toast('已定位到已有目录'); }; });
    }
    dlg.querySelector('#hist-create-input').addEventListener('input', render);
    dlg.querySelector('[data-hist-create-cancel]').onclick = close;
    dlg.querySelector('[data-hist-create-ok]').onclick = function () {
      var parentId = dlg.querySelector('#hist-create-parent').value;
      var raw = dlg.querySelector('#hist-create-input').value.trim();
      if (!raw) { toast('请输入目录名'); return; }
      var existing = aiHistAllDirs().find(function (x) { return x.path === raw || x.name === raw; });
      if (existing) { state.aiHistory.dirId = existing.id; close(); renderAIHistoryPage(); toast('目录已存在，已定位'); return; }
      var r = aiHistDirCreatePath(parentId, raw);
      if (!r.id) { toast('创建失败', 'fail'); return; }
      state.aiHistory.dirId = r.id; close(); chatPersist(); renderAIHistoryPage(); toast('目录已创建');
    };
    dlg.addEventListener('click', function (e) { if (e.target === dlg) close(); });
    render(); dlg.showModal(); setTimeout(function () { dlg.querySelector('#hist-create-input').focus(); }, 50);
  }
  function openAIHistCreateCategory() {
    var st = chatLoadStore();
    var dlg = document.createElement('dialog');
    dlg.className = 'dlg';
    dlg.setAttribute('aria-label', '新建分类');
    dlg.innerHTML = '<div class="dlg-form"><h2>新建分类</h2><div class="dlg-sub">输入文字会实时列出已有分类；没有匹配时保存会新建。支持父级分类，形成多级层级。</div>' +
      '<label>父级分类<select class="select" id="hist-cat-parent">' + aiCategoryOptions(state.aiHistory.categoryId, true) + '</select></label>' +
      '<label>分类名<input class="input" id="hist-cat-input" autocomplete="off" placeholder="例如：灵感"></label>' +
      '<div class="hist-pick-suggest" id="hist-cat-suggest"></div>' +
      '<div class="dlg-actions"><button class="btn ghost" data-hist-cat-cancel type="button">取消</button><button class="btn primary" data-hist-cat-ok type="button">保存</button></div></div>';
    document.body.appendChild(dlg);
      ensureDialogRemovedOnClose(dlg);
    function close() { try { dlg.close(); } catch (e) {} dlg.remove(); }
    function render() {
      var q = dlg.querySelector('#hist-cat-input').value.trim().toLowerCase();
      var list = st.categories.filter(function (c) { var p = aiCategoryPath(c.id) || c.name; return !q || p.toLowerCase().indexOf(q) >= 0 || c.name.toLowerCase().indexOf(q) >= 0; }).map(function (c) { return { id: c.id, name: c.name, path: aiCategoryPath(c.id) || c.name, parentId: c.parentId || '' }; });
      var box = dlg.querySelector('#hist-cat-suggest');
      box.innerHTML = list.slice(0, 10).map(function (c) { return '<button class="hist-pick-item" type="button" data-create-cat="' + esc(c.id) + '"><span>' + esc(c.path) + '</span><small>已存在</small></button>'; }).join('') || '<div class="hist-pick-empty">没有匹配分类，保存会新建</div>';
      box.querySelectorAll('[data-create-cat]').forEach(function (b) { b.onclick = function () { state.aiHistory.categoryId = b.getAttribute('data-create-cat'); close(); renderAIHistoryPage(); toast('已定位到已有分类'); }; });
    }
    dlg.querySelector('#hist-cat-input').addEventListener('input', render);
    dlg.querySelector('[data-hist-cat-cancel]').onclick = close;
    dlg.querySelector('[data-hist-cat-ok]').onclick = function () {
      var v = dlg.querySelector('#hist-cat-input').value.trim();
      if (!v) { toast('请输入分类名'); return; }
      var c = aiHistCategoryEnsure(v, dlg.querySelector('#hist-cat-parent') ? dlg.querySelector('#hist-cat-parent').value : '');
      state.aiHistory.categoryId = c.id; close(); chatPersist(); renderAIHistoryPage(); toast(c.created ? '分类已创建' : '分类已存在，已定位');
    };
    dlg.addEventListener('click', function (e) { if (e.target === dlg) close(); });
    render(); dlg.showModal(); setTimeout(function () { dlg.querySelector('#hist-cat-input').focus(); }, 50);
  }
  function aiTrashItemTitle(it) {
    return it.type === 'session' ? (it.title || '会话') : (it.sessionTitle || '会话') + ' · 单条消息';
  }
  function aiTrashPreviewInfo(it) {
    var st = chatLoadStore();
    var lines = [];
    if (it.type === 'session') {
      var sid = it.sessionId || (it.session && it.session.id) || '';
      var exists = st.sessions.find(function (s) { return s.id === sid; });
      var title = (it.session && it.session.title) || it.title || '会话';
      var finalTitle = aiUniqueSessionTitle(title, st);
      if (exists) lines.push('原会话 ID 仍存在：恢复时会创建副本，使用新 ID，标题改为「' + finalTitle + '」。');
      else if (finalTitle !== title) lines.push('已有同名会话：恢复标题会自动改为「' + finalTitle + '」。');
      else lines.push('恢复为原会话，标题「' + finalTitle + '」。');
      if (it.dirId && !st.dirs.some(function (d) { return d.id === it.dirId; })) {
        lines.push(it.dirChain && it.dirChain.length ? ('原目录已不存在：将按原路径重建「' + (it.dirPath || '') + '」。') : '原目录已不存在：将恢复到根目录。');
      } else if (!it.dirId) lines.push('原会话在根目录。');
      if (it.categoryId && !st.categories.some(function (c) { return c.id === it.categoryId; })) lines.push(it.categoryName ? ('原分类已不存在：将重建「' + it.categoryName + '」。') : '原分类已不存在：将恢复为未分类。');
    } else {
      var s = st.sessions.find(function (x) { return x.id === it.sessionId; });
      if (s) lines.push('原会话「' + s.title + '」仍在：消息会恢复到该会话。');
      else {
        var base = (it.sessionSnapshot && it.sessionSnapshot.title) || it.sessionTitle || '恢复的消息';
        lines.push('原会话已删除：恢复时会新建会话「' + aiUniqueSessionTitle(base, st) + '」，并把这条消息放进去。');
        if (it.dirId && !st.dirs.some(function (d) { return d.id === it.dirId; })) lines.push(it.dirPath ? ('原目录已不存在：将重建「' + it.dirPath + '」。') : '原目录已不存在：新会话会放在根目录。');
      }
    }
    return lines;
  }
  function aiTrashMsgPreviewHtml(m) {
    if (!m) return '';
    var stats = chatMsgStats(m.content || '');
    return '<div class="trash-preview-msg ' + (m.role === 'user' ? 'user' : 'assistant') + '"><div class="trash-preview-msg-head"><b>' + (m.role === 'user' ? '我' : 'AI') + '</b><span>' + esc(chatFormatDateTime(m.at)) + ' · ' + stats.lines + ' 行 · ' + stats.chars + ' 字符' + (m.duration ? ' · 耗时 ' + esc(chatFormatDuration(m.duration)) : '') + '</span></div><pre class="trash-preview-text">' + esc(String(m.content || '')) + '</pre></div>';
  }
  function openTrashPreview(itemId) {
    var it = (chatLoadStore().trash || []).find(function (x) { return x.id === itemId; });
    if (!it) { toast('回收站项不存在', 'fail'); return; }
    var info = aiTrashPreviewInfo(it);
    var isSession = it.type === 'session';
    var msgs = isSession ? ((it.session && it.session.messages) || []) : (it.message ? [it.message] : []);
    var meta = [];
    meta.push((isSession ? '整个会话' : '单条消息') + ' · 删除于 ' + esc(chatFormatDateTime(it.deletedAt)));
    if (it.dirPath) meta.push('原目录：' + esc(it.dirPath));
    if (it.categoryName) meta.push('原分类：' + esc(it.categoryName));
    if (it.tags && it.tags.length) meta.push('标签：#' + esc(it.tags.join(' #')));
    var dlg = document.createElement('dialog');
    dlg.className = 'dlg wide trash-preview-dlg';
    dlg.innerHTML = '<div class="dlg-form"><div class="ai-chat-dlg-head"><h2>回收站预览</h2><button class="btn ghost" data-trash-preview-close type="button">关闭</button></div>' +
      '<div class="trash-preview-title">' + esc(aiTrashItemTitle(it)) + '</div>' +
      '<div class="trash-preview-meta">' + meta.join(' · ') + '</div>' +
      '<div class="trash-preview-conflict"><b>恢复说明</b>' + info.map(function (x) { return '<div>· ' + esc(x) + '</div>'; }).join('') + '</div>' +
      '<div class="trash-preview-list">' + (msgs.length ? msgs.map(aiTrashMsgPreviewHtml).join('') : '<div class="home-empty">没有可预览的消息</div>') + '</div>' +
      '<div class="dlg-actions"><button class="btn ghost" data-trash-preview-close type="button">关闭</button><button class="btn primary" data-trash-preview-restore="' + esc(it.id) + '" type="button">恢复</button></div></div>';
    document.body.appendChild(dlg);
      ensureDialogRemovedOnClose(dlg);
    function close() { try { dlg.close(); } catch (e) {} dlg.remove(); }
    dlg.querySelectorAll('[data-trash-preview-close]').forEach(function (b) { b.onclick = close; });
    dlg.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
    dlg.querySelector('[data-trash-preview-restore]').onclick = function () {
      close();
      confirmAction('恢复回收站项', info.join(' ')).then(function (ok) {
        if (!ok) return;
        var res = chatRestoreTrash(it);
        if (state.aiTrashSelected) delete state.aiTrashSelected[it.id];
        renderAITrashPage();
        toast(aiRestoreToast(res), res && res.ok ? 'ok' : 'fail');
      });
    };
    dlg.addEventListener('click', function (e) { if (e.target === dlg) close(); });
    dlg.showModal();
  }
  function aiRestoreToast(res) {
    if (!res || !res.ok) return '恢复失败';
    if (res.copied) return '原会话仍存在，已恢复为副本「' + res.title + '」';
    if (res.sessionCreated) return '原会话已删除，已新建会话「' + res.title + '」并恢复消息';
    return '已恢复「' + res.title + '」';
  }
  function renderAITrashPage() {
    var st = chatLoadStore(), items = (st.trash || []).slice().sort(function (a, b) { return Number(b.deletedAt || 0) - Number(a.deletedAt || 0); });
    var selected = state.aiTrashSelected || Object.create(null);
    var validIds = Object.create(null); items.forEach(function (x) { validIds[x.id] = true; });
    Object.keys(selected).forEach(function (id) { if (!validIds[id]) delete selected[id]; });
    state.aiTrashSelected = selected;
    $('#pagePane').innerHTML = pageHead('回收站', '删除的会话和单条消息会先进入这里，可恢复或彻底删除') +
      '<div class="home-card"><div class="ai-trash-toolbar"><span>共 <b>' + items.length + '</b> 项 · 已选 <b>' + Object.keys(selected).filter(function (k) { return selected[k]; }).length + '</b></span><div><button class="btn ghost" data-trash-select-all type="button">全选</button><button class="btn ghost" data-trash-restore type="button">恢复选中</button><button class="btn ghost danger" data-trash-purge type="button">彻底删除选中</button><button class="btn ghost danger" data-trash-empty type="button">清空回收站</button></div></div>' +
      (items.length ? '<div class="ai-trash-list">' + items.map(function (it) {
        var isSession = it.type === 'session';
        var title = isSession ? (it.title || '会话') : (it.sessionTitle || '会话') + ' · 单条消息';
        var preview = isSession ? ((it.session && it.session.messages || []).slice(-1)[0] || {}).content : (it.message && it.message.content);
        return '<div class="ai-trash-row"><label class="ai-hist-check"><input type="checkbox" data-trash-check="' + esc(it.id) + '"' + (selected[it.id] ? ' checked' : '') + '></label><div class="ai-trash-main" data-trash-preview="' + esc(it.id) + '"><b>' + esc(title) + '</b><div class="ai-trash-preview">' + esc(String(preview || '（无内容）').replace(/\s+/g, ' ').slice(0, 160)) + '</div><small>' + esc(chatFormatDateTime(it.deletedAt)) + ' · ' + (isSession ? '整个会话' : '单条消息') + '</small></div><button class="btn ghost" data-trash-preview="' + esc(it.id) + '" type="button">预览</button><button class="btn ghost" data-trash-one-restore="' + esc(it.id) + '" type="button">恢复</button><button class="btn ghost danger" data-trash-one-purge="' + esc(it.id) + '" type="button">彻底删除</button></div>';
      }).join('') + '</div>' : '<div class="home-empty">回收站是空的</div>') + '</div>';
  }
  function renderAIChatPage() {
    var pane = $('#pagePane');
    if (!state.authenticated) { pane.classList.remove('chat-page'); pane.innerHTML = pageHead('AI 聊天', '') + '<div class="home-card"><button class="btn primary" data-page-view="home" type="button">返回首页</button></div>'; return; }
    if (!state.aiConfig) {
      pane.innerHTML = pageHead('AI 聊天', '加载模型…') + '<div class="home-card"><div class="home-empty">正在读取模型配置…</div></div>';
      loadAIConfig().then(function () { if (state.view === 'ai-chat') renderAIChatPage(); }).catch(function (e) {
        if (state.view !== 'ai-chat') return;
        pane.innerHTML = pageHead('AI 聊天', '') + '<div class="home-card"><div class="home-empty">读取模型配置失败：' + esc((e && e.message) || '网络异常') + '</div><div class="home-actions-row"><button class="btn ghost" data-page-view="ai-chat" type="button">重试</button><button class="btn ghost" data-page-view="ai-config" type="button">前往配置</button></div></div>';
      });
      return;
    }
    pane.classList.add('chat-page');
    var models = aiModels().filter(function (m) { return m.hasKey && !m.disabled; });
    var session = chatActive();
    var active = models.find(function (m) { return m.id === session.modelId; }) || models.find(function (m) { return m.id === state.aiConfig.activeId; }) || models[0];
    var relays = Array.from(new Set(models.map(aiModelRelay)));
    var relay = active ? aiModelRelay(active) : (relays[0] || '');
    var relayModels = models.filter(function (m) { return aiModelRelay(m) === relay; });
    var modelId = active && relayModels.some(function (m) { return m.id === active.id; }) ? active.id : (relayModels[0] && relayModels[0].id) || '';
    var modelNow = relayModels.find(function (m) { return m.id === modelId; }) || relayModels[0];
    var chatReasoning = session.reasoning || (modelNow && modelNow.reasoning) || 'auto';
    if (modelId && (!session.modelId || !models.some(function (m) { return m.id === session.modelId; }))) { session.modelId = modelId; chatPersist(); }
    var sessions = chatLoadStore().sessions;
    var codeCount = chatCollectCode(session).length;
    var wrap = state.aiWrap;
    pane.innerHTML = pageHead('AI 聊天', '') +
      '<div class="ai-chat-shell">' +
        '<div class="ai-chat-bar">' +
          '<button class="ai-session-btn" data-ai-sessions-open type="button" title="打开会话窗口"><span>会话</span><b>' + esc(session.title) + '</b></button>' +
          '<button class="ai-icon-btn" data-ai-session-new type="button" title="新对话">＋</button>' +
          '<span id="chat-sync-status" class="ai-sync-status" title="实时同步">连接中</span>' +
          '<button class="ai-tool-btn" data-ai-chat-search type="button" title="搜索聊天内容">搜索</button>' +
          '<button class="ai-tool-btn" data-ai-chat-jump type="button" title="跳到某一轮对话">跳转</button>' +
          '<button class="ai-tool-btn" data-ai-chat-top type="button" title="跳到会话第一行">行首</button>' +
          '<span class="ai-chat-spacer"></span>' +
          '<details class="ai-more">' +
            '<summary class="ai-icon-btn" title="更多操作">⋯</summary>' +
            '<div class="ai-more-menu">' +
              '<button data-ai-wrap-toggle type="button">自动换行：<b>' + (wrap ? '开' : '关') + '</b></button>' +
              '<button data-ai-chat-save type="button">保存对话</button>' +
              '<button data-ai-chat-copy type="button">复制整个对话</button>' +
              '<button data-ai-code-panel type="button">代码块（' + codeCount + '）</button>' +
              '<button data-ai-chat-fullscreen type="button">' + (document.body.classList.contains('chat-fullscreen') ? '退出全屏' : '全屏查看') + '</button>' +
              '<button data-ai-chat-clear type="button">清空当前对话</button>' +
              '<button data-ai-session-delete type="button" class="danger">删除当前对话</button>' +
            '</div>' +
          '</details>' +
        '</div>' +
        '<div id="page-chat-log" class="ai-chat-log' + (wrap ? '' : ' wrap-off') + '"></div>' +
        '<div class="ai-composer">' +
          '<div id="chat-sync-lock" class="ai-sync-lock" hidden></div>' +
          '<div id="chat-quote-bar" class="ai-quote-bar" hidden></div>' +
          '<div class="ai-composer-opts">' +
            '<select id="chat-relay" class="ai-mini-select" title="中转站">' + relays.map(function (r) { return '<option value="' + esc(r) + '"' + (r === relay ? ' selected' : '') + '>' + esc(r) + '</option>'; }).join('') + '</select>' +
            chatModelPickerHtml(models, modelId) +
            '<select id="chat-model" class="ai-mini-select" title="模型" style="display:none">' + chatModelOptions(relayModels, modelId) + '</select>' +
            '<select id="chat-reasoning" class="ai-mini-select" title="推理强调">' + chatReasoningOptions(chatReasoning) + '</select>' +
            '<button class="ai-stop-btn" data-ai-chat-stop type="button" hidden>停止</button>' +
          '</div>' +
          '<div class="ai-composer-main">' +
            '<textarea id="page-chat-input" class="ai-chat-input" rows="1" placeholder="' + (models.length ? '给 AI 发消息…' : '请先在 AI 配置添加模型') + '"' + (models.length ? '' : ' disabled') + '></textarea>' +
            '<button class="ai-send-btn" data-ai-chat-send type="button"' + (models.length ? '' : ' disabled') + '>发送</button>' +
          '</div>' +
          '<div class="ai-composer-hint">Enter 发送 · Shift+Enter 换行' + (models.length ? '' : ' · 暂无可用模型') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="ai-side-scrim" id="chat-side-scrim"' + (state.aiSidebarOpen ? '' : ' hidden') + '></div>' +
      '<aside class="ai-chat-side' + (state.aiSidebarOpen ? ' open' : '') + '" id="chat-side"></aside>' +
      '<button class="ai-side-tab" data-ai-side-toggle type="button" title="我的消息记录">消息</button>' +
      '<div class="ai-nav-dock">' +
        '<button class="ai-nav-btn ai-nav-handle" data-chat-nav="toggle" type="button" title="展开/收起导航" aria-label="展开或收起导航"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 6l-6 6 6 6"/></svg></button>' +
        '<button class="ai-nav-btn" data-chat-nav="top" type="button" title="回到顶部" aria-label="回到顶部"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12l6-6 6 6M6 18l6-6 6 6"/></svg></button>' +
        '<button class="ai-nav-btn" data-chat-nav="prev" type="button" title="上一个对话" aria-label="上一个对话"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg></button>' +
        '<button class="ai-nav-btn" data-chat-nav="next" type="button" title="下一个对话" aria-label="下一个对话"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>' +
        '<button class="ai-nav-btn" data-chat-nav="bottom" type="button" title="回到底部" aria-label="回到底部"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l6 6 6-6M6 12l6 6 6-6"/></svg></button>' +
      '</div>';
    state.chatNavIndex = null;
    renderChatLog();
    renderChatSidebar();
    renderChatQuote();
    setTimeout(function () { positionChatNav(); resetChatNavIdle(); }, 30);
    var navLog = $('#page-chat-log');
    if (navLog && !navLog.__navBound) {
      navLog.__navBound = true;
      ['touchmove', 'wheel'].forEach(function (ev) { navLog.addEventListener(ev, function () { state.chatNavIndex = null; }, { passive: true }); });
    }
    updateChatControls();
    var ta = $('#page-chat-input');
    if (ta) {
      ta.addEventListener('input', function () { growChatInput(ta); });
      ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendPageAIChat(); } });
      growChatInput(ta);
    }
  }
  function renderProfilePage() {
    var u = state.user || {};
    var favs = state.docs.filter(function (d) { return d.fm && d.fm.starred; }).length;
    $('#pagePane').innerHTML = pageHead('个人中心', '账号与创作概况') + '<div class="home-grid"><div class="home-card"><h2>@' + esc(u.login || '未绑定') + '</h2><div class="sub">' + esc(u.bio || 'AI 创作者 · 硅上微光') + '</div><div class="home-list"><div class="home-row"><b>文章</b><small>' + state.docs.length + ' 篇</small></div><div class="home-row"><b>收藏</b><small>' + favs + ' 篇</small></div><div class="home-row"><b>GitHub</b><small>' + esc(u.public_repos || '') + ' 仓库</small></div></div></div><div class="home-card"><h2>账号</h2><div class="home-actions-row"><button class="btn ghost" data-admin-route="/platform/admins" type="button">平台管理员</button><button class="btn ghost" data-open-github type="button">打开 GitHub</button></div></div></div>';
  }
  // ---------- init ----------
  async function init() {
    refreshInit();
    setTimeout(endStudioLoading, 0);
    // 旧版本曾把媒体上传令牌存在 localStorage；现在已改为服务端注入，启动时清理残留。
    try { localStorage.removeItem('studio_upload_token'); } catch (e) {}
    ensureStudioThemeOptions();
    applyTheme(localStorage.getItem(LS.theme) || 'light');
    $('#app').classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
    $('#app').classList.toggle('hide-excerpt', state.hideExcerpt);
    $('#btn-excerpt').classList.toggle('active', state.hideExcerpt);
    bindUI();
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var t = e.target;
      if (!t || !t.matches) return;
      if (t.matches('.doc-card[data-path], .project-card[role="button"], .home-project[role="button"], [data-media-url][role="button"]')) {
        e.preventDefault();
        t.click();
      }
    });
    setPane('list');
    $('#btn-login').href = OAUTH + '/auth?redirect=' + encodeURIComponent(location.origin + location.pathname);
    if (window.StudioAdmin) {
      StudioAdmin.setNavigate(openAdminRoute);
      StudioAdmin.setOnMeChange(syncAdminNav);
      StudioAdmin.setOnAdminLogin(function (me) { enterAdminOnly(me); });
    }
    bindAdminLogin();
    var publicAuth = detectAdminPublicAuth();
    if (publicAuth) { showAdminPublicAuth(publicAuth.mode, publicAuth.params); endStudioLoading(); return; }
    await consumeLoginTicket();
    var ok = await verifySession();
    if (!ok) {
      if (window.StudioAdmin && StudioAdmin.resume) {
        try { var am = await StudioAdmin.resume(); if (am) { enterAdminOnly(am); return; } } catch (e) {}
      }
      showLogin(); return;
    }
    hideLogin();
    endStudioLoading();
    // 认证后立即渲染首页骨架，数据随后填充；不先显示「全部文章」。
    setView('home');
    chatConnectSync();
    clearInterval(state.chatControlsTimer);
    state.chatControlsTimer = setInterval(function () { if (state.view === 'ai-chat') updateChatControls(); }, 5000);
    chatLoadBackupConfig();
    await loadAll();
    if (state.docs.length) pruneAutosaves();
    applyMenuVisibility();
    // 初始化完成后仅当用户仍停留在首页时重绘首页；用户已切到 AI 配置/聊天时不能把视图重置回首页
    if (state.view === 'home') renderHome();
  }
  function flushPendingAutoSave() {
    if (!state.current || !state.dirty) return;
    try { autosave(serializeEditor()); } catch (e) {}
  }
  window.addEventListener('pagehide', flushPendingAutoSave);
  document.addEventListener('visibilitychange', function () { if (document.hidden) flushPendingAutoSave(); });
  window.addEventListener('beforeunload', function (e) { if (state.dirty) { flushPendingAutoSave(); e.preventDefault(); e.returnValue = ''; } });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
