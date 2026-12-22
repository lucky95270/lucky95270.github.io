/* Studio 公开读者账号面板
 * 独立于 GitHub 写作登录与后台管理员登录，不修改 app.js / admin.js 的认证状态。
 */
(function () {
  'use strict';

  var PAGES_ORIGIN = 'https://lucky95270-blog.pages.dev';
  var API_BASE = location.hostname === 'lucky95270.github.io' ? PAGES_ORIGIN : '';
  var state = {
    publicOpen: false,
    internalChange: false,
    signedIn: false,
    csrf: '',
    sessionPromise: null,
    user: null,
    tenant: null,
    expiresAt: 0,
    email: '',
    identifier: '',
    resetToken: '',
    remoteConfig: null,
    configPromise: null,
    turnstileWidgets: []
  };
  var observer = null;
  var turnstileLoader = null;

  var ERROR_TEXT = {
    invalid_credentials: '邮箱/账号名或密码错误。',
    access_denied: '当前网络已被限制访问，请联系站点管理员。',
    account_blacklisted: '账号已被限制访问，请联系站点管理员。',
    invalid_email: '请输入有效的邮箱地址。',
    invalid_username: '账号名需为 3-24 位字母、数字或下划线，且以字母或数字开头。',
    username_reserved: '该账号名为系统保留，请更换。',
    username_taken: '该账号名已被使用，请更换。',
    email_required: '请输入邮箱地址。',
    password_required: '请输入密码。',
    email_password_required: '请输入邮箱或账号名和密码。',
    weak_password: '密码强度不足，请调整后重试。',
    invalid_or_expired_token: '重置链接无效或已过期，请重新获取。',
    token_required: '缺少重置令牌，请从邮件中的链接进入。',
    forbidden_origin: '当前页面来源不被允许访问此服务。',
    public_auth_unconfigured: '公开账号服务尚未配置完成。',
    public_auth_not_initialized: '公开账号数据表尚未初始化。',
    verification_required: '请完成人机验证后重试。',
    verification_failed: '人机验证未通过，请刷新后重试。',
    verification_unconfigured: '人机验证尚未配置完成，请稍后重试。',
    verification_unavailable: '人机验证服务暂时不可用，请稍后重试。',
    database_unavailable: '账号服务暂时不可用，请稍后重试。',
    service_unavailable: '公开账号服务暂时不可用。',
    csrf_required: '请求校验已失效，请刷新后重试。',
    csrf_invalid: '请求校验失败，请刷新后重试。',
    unsupported_media_type: '请求格式不受支持。',
    network_error: '网络异常，请检查连接后重试。',
    request_timeout: '请求超时，请检查网络后重试。',
    invalid_response: '服务器返回了无法识别的响应，请稍后重试。',
    body_too_large: '请求内容过大，请精简后重试。',
    default_tenant_unavailable: '默认站点暂不可用，请联系管理员。',
    email_unavailable: '邮件服务暂时不可用，请稍后重试或联系管理员。',
    invalid_body: '提交的数据格式不正确。',
    invalid_json: '提交的数据格式不正确。',
    method_not_allowed: '请求方法不被允许。',
    not_found: '请求的资源不存在。',
    quota_exceeded: '当前站点注册人数已达上限，请稍后再试。',
    reader_role_unavailable: '当前站点暂不可注册，请联系管理员。',
    too_many_attempts: '请求过于频繁，请稍后重试。',
    unauthorized: '登录已过期，请重新登录。',
    old_password_required: '请输入当前密码。',
    old_password_invalid: '当前密码不正确。',
    password_reuse: '新密码不能与当前密码相同。'
  };

  var STORAGE_ERROR_TEXT = {
    storage_unconfigured: '私有文章存储尚未配置完成（storage_unconfigured），暂时无法读取或保存文章；账号资料与其它功能仍可正常使用。',
    unauthorized: '登录已过期，请重新登录后再管理文章。',
    access_denied: '当前网络已被限制访问，请联系站点管理员。',
    account_blacklisted: '账号已被限制访问，请联系站点管理员。',
    csrf_required: '请求校验已失效，请刷新页面后重试。',
    csrf_invalid: '请求校验失败，请刷新页面后重试。',
    forbidden_origin: '当前页面来源不被允许访问文章存储。',
    storage_repo_not_private: '私人文章仓库配置不安全，已拒绝访问。',
    storage_not_found: '文章不存在，可能已被删除。',
    storage_not_directory: '目标不是文章目录。',
    storage_conflict: '文章已存在或版本已变化，请刷新列表后重试。',
    storage_rate_limited: '文章存储请求过于频繁，请稍后重试。',
    too_many_attempts: '文章存储请求过于频繁，请稍后重试。',
    storage_auth_failed: '文章存储服务鉴权失败，请联系站点管理员检查配置。',
    storage_forbidden: '文章存储服务拒绝访问，请联系站点管理员检查配置。',
    storage_unavailable: '文章存储服务暂时不可用，请稍后重试。',
    storage_invalid_response: '文章存储服务返回了异常数据，请稍后重试。',
    storage_validation_failed: '文章内容未通过存储服务校验，请检查内容格式后重试。',
    storage_not_file: '目标是目录而不是文件，无法作为文章读取。',
    storage_invalid_json: '存储的 JSON 文件内容格式损坏。',
    storage_error: '文章存储操作失败，请稍后重试。',
    password_change_required: '首次登录请先修改密码后再使用文章存储。',
    invalid_path: '文章文件名或路径不合法，请检查后重试。',
    invalid_content: '文章内容格式不正确，请检查后重试。',
    invalid_encoding: '文章内容编码格式不正确。',
    invalid_base64: '文章内容编码格式不正确。',
    invalid_json: '提交的文章数据格式不正确。',
    invalid_body: '提交的文章数据格式不正确。',
    body_too_large: '文章内容过大，请精简后重试。',
    unsupported_media_type: '请求格式不受支持。',
    database_unavailable: '文章存储服务暂时不可用，请稍后重试。',
    public_auth_unconfigured: '公开账号服务尚未配置完成，暂时无法保存文章。',
    public_auth_not_initialized: '公开账号数据表尚未初始化。',
    network_error: '网络异常，请检查连接后重试。',
    request_timeout: '请求超时，请检查网络后重试。',
    invalid_response: '文章存储服务返回了无法识别的响应，请稍后重试。'
  };

  function byId(id) { return document.getElementById(id); }
  function staticCard() { return document.querySelector('#login-layer > .login-card'); }
  function panel() { return byId('studio-public-auth'); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }
  function applySessionPayload(payload) {
    payload = payload || {};
    // 只有服务端返回了真实用户对象才视为已登录；避免异常/降级空响应把面板误切成“我的账号”。
    var user = payload.user && (payload.user.id || payload.user.email) ? payload.user : null;
    state.signedIn = !!user;
    state.user = user;
    state.tenant = payload.tenant || null;
    state.expiresAt = payload.expiresAt || (payload.session && payload.session.expiresAt) || 0;
    if (!state.signedIn) { state.tenant = null; state.expiresAt = 0; }
    updateEntryLabel();
  }
  function clearSessionState() {
    state.signedIn = false;
    state.csrf = '';
    state.user = null;
    state.tenant = null;
    state.expiresAt = 0;
    try { window.__paWorkspaceDirty = null; } catch (e) {}
    updateEntryLabel();
  }
  function updateEntryLabel() {
    var button = byId('btn-public-auth-open');
    if (!button) return;
    button.textContent = state.signedIn ? '我的账号' : '登录 / 注册';
    button.setAttribute('aria-label', state.signedIn ? '打开我的公开账号' : '打开公开账号登录与注册');
  }
  function formatTime(value) {
    var ms = Number(value);
    if (!Number.isFinite(ms) || ms <= 0) return '—';
    try { return new Date(ms).toLocaleString('zh-CN', { hour12: false }); }
    catch (e) { return '—'; }
  }
  function paConfirm(title, message) {
    return new Promise(function (resolve) {
      var previousFocus = document.activeElement;
      var dlg = document.createElement('dialog'); dlg.className = 'dlg';
      var form = document.createElement('form'); form.className = 'dlg-form';
      var h = document.createElement('h2'); h.id = 'pa-confirm-title'; h.textContent = title || '确认';
      dlg.setAttribute('aria-labelledby', h.id);
      var p = document.createElement('p'); p.textContent = message || '';
      var actions = document.createElement('div'); actions.className = 'dlg-actions';
      var cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'btn ghost'; cancel.textContent = '取消';
      var ok = document.createElement('button'); ok.type = 'button'; ok.className = 'btn danger'; ok.textContent = '确定';
      actions.appendChild(cancel); actions.appendChild(ok); form.appendChild(h); form.appendChild(p); form.appendChild(actions); dlg.appendChild(form); document.body.appendChild(dlg);
      var settled = false;
      function close(v) {
        if (settled) return; settled = true;
        try { if (dlg.open) dlg.close(); } catch (e) {}
        dlg.remove();
        if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') { try { previousFocus.focus(); } catch (e) {} }
        resolve(v);
      }
      cancel.addEventListener('click', function () { close(false); });
      ok.addEventListener('click', function () { close(true); });
      dlg.addEventListener('cancel', function (e) { e.preventDefault(); close(false); });
      dlg.addEventListener('click', function (e) { if (e.target === dlg) close(false); });
      dlg.showModal();
      setTimeout(function () { try { cancel.focus(); } catch (e) {} }, 30);
    });
  }
  function errorMessage(error) {
    if (!error) return '请求失败，请稍后重试。';
    if (error.code === 'weak_password') {
      var requirements = error.data && Array.isArray(error.data.requirements) ? error.data.requirements : [];
      return requirements.length ? '密码强度不足：' + requirements.join('；') + '。' : ERROR_TEXT.weak_password;
    }
    if (error.code === 'too_many_attempts') {
      var retry = Number((error.data && error.data.retryAfter) || error.retryAfter || 0);
      return retry > 0 ? '请求过于频繁，请在 ' + retry + ' 秒后重试。' : '请求过于频繁，请稍后重试。';
    }
    if (error.data && typeof error.data.message === 'string' && error.data.message.trim()) return error.data.message;
    return ERROR_TEXT[error.code] || error.message || '请求失败，请稍后重试。';
  }

  async function api(path, options) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 20000);
    options = options || {};
    var headers = { Accept: 'application/json' };
    if (options.csrf) headers['X-CSRF-Token'] = options.csrf;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    var response;
    try {
      response = await fetch(API_BASE + '/api/public/auth' + path, {
        method: options.method || 'GET',
        headers: headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        credentials: 'include',
        cache: 'no-store',
        signal: controller.signal
      });
    } catch (e) {
      var networkError = new Error(e && e.name === 'AbortError' ? 'request_timeout' : 'network_error');
      networkError.code = e && e.name === 'AbortError' ? 'request_timeout' : 'network_error';
      clearTimeout(timer);
      throw networkError;
    }
    try {
      var csrf = response.headers.get('X-CSRF-Token') || '';
      if (csrf) state.csrf = csrf;
    } catch (e) {}
    var data = null;
    try { data = await response.json(); } catch (e) {}
    clearTimeout(timer);
    if (!response.ok) {
      var error = new Error((data && data.error) || 'request_failed');
      error.code = (data && data.error) || 'request_failed';
      error.status = response.status;
      error.data = data || {};
      error.retryAfter = Number(response.headers.get('Retry-After') || (data && data.retryAfter) || 0);
      throw error;
    }
    if (!data || typeof data !== 'object') {
      var bad = new Error('invalid_response'); bad.code = 'invalid_response';
      throw bad;
    }
    return data;
  }

  async function storageRequest(path, options) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 20000);
    options = options || {};
    var headers = { Accept: 'application/json' };
    if (options.csrf) headers['X-CSRF-Token'] = options.csrf;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    var response;
    try {
      response = await fetch(API_BASE + '/api/public/storage' + path, {
        method: options.method || 'GET',
        headers: headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        credentials: 'include',
        cache: 'no-store',
        signal: controller.signal
      });
    } catch (e) {
      var networkError = new Error(e && e.name === 'AbortError' ? 'request_timeout' : 'network_error');
      networkError.code = e && e.name === 'AbortError' ? 'request_timeout' : 'network_error';
      clearTimeout(timer);
      throw networkError;
    }
    var data = null;
    try { data = await response.json(); } catch (e) {}
    clearTimeout(timer);
    if (!response.ok) {
      var error = new Error((data && data.error) || 'request_failed');
      error.code = (data && data.error) || 'request_failed';
      error.status = response.status;
      error.data = data || {};
      error.retryAfter = Number(response.headers.get('Retry-After') || (data && data.retryAfter) || 0);
      throw error;
    }
    if (!data || typeof data !== 'object') {
      var bad = new Error('invalid_response'); bad.code = 'invalid_response';
      throw bad;
    }
    return data;
  }

  function storageErrorMessage(error) {
    if (!error) return '文章存储操作失败，请稍后重试。';
    if (error.code === 'storage_rate_limited' || error.code === 'too_many_attempts') {
      var retry = Number((error.data && error.data.retryAfter) || error.retryAfter || 0);
      if (retry > 0) return '文章存储请求过于频繁，请在 ' + retry + ' 秒后重试。';
    }
    if (error.code && STORAGE_ERROR_TEXT[error.code]) return STORAGE_ERROR_TEXT[error.code];
    if (error.status === 503) return '文章存储服务暂时不可用，请稍后重试。';
    if (error.data && typeof error.data.message === 'string' && /[\u4e00-\u9fff]/.test(error.data.message)) {
      return error.data.message;
    }
    return '文章存储操作失败，请稍后重试。';
  }

  async function ensureStorageCsrf() {
    if (state.csrf) return state.csrf;
    try { await api('/me'); } catch (e) {}
    return state.csrf;
  }

  function normalizeArticleSlug(value) {
    var slug = String(value == null ? '' : value).trim().toLowerCase();
    if (/\.md$/.test(slug)) slug = slug.slice(0, -3);
    try { slug = slug.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
    slug = slug.replace(/[^a-z0-9_-]+/g, '-').replace(/-+/g, '-').replace(/^[-_]+|[-_]+$/g, '');
    return slug.slice(0, 80).replace(/[-_]+$/g, '');
  }

  function safeArticleSlug(value, title) {
    var slug = normalizeArticleSlug(value) || normalizeArticleSlug(title);
    if (!slug) slug = 'article-' + Date.now().toString(36);
    return slug;
  }

  function articlePath(slug) {
    return 'articles/' + slug + '.md';
  }

  function parseArticleMarkdown(content, fallbackTitle) {
    var text = String(content == null ? '' : content).replace(/\r\n/g, '\n');
    var lines = text.split('\n');
    var title = String(fallbackTitle || '');
    var body = text;
    if (lines.length && /^#\s+/.test(lines[0])) {
      title = lines[0].replace(/^#\s+/, '').trim() || title;
      body = lines.slice(1).join('\n').replace(/^\n+/, '');
    }
    return { title: title, body: body.replace(/\s+$/, '') };
  }

  function buildArticleMarkdown(title, body) {
    var heading = String(title == null ? '' : title).trim();
    var text = String(body == null ? '' : body).replace(/^\n+/, '').replace(/\s+$/, '');
    return (heading ? '# ' + heading + '\n\n' : '') + text + '\n';
  }

  function formatBytes(value) {
    var size = Number(value);
    if (!Number.isFinite(size) || size < 0) return '';
    if (size < 1024) return size + ' B';
    if (size < 1024 * 1024) return (size / 1024).toFixed(1) + ' KB';
    return (size / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function downloadMarkdown(filename, content) {
    var name = String(filename || 'article.md').replace(/[\\/:*?"<>|]+/g, '-');
    if (!/\.md$/i.test(name)) name += '.md';
    var blob = new Blob([String(content == null ? '' : content)], { type: 'text/markdown;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 1000);
  }

  function ensureRemoteConfig() {
    if (state.remoteConfig) return Promise.resolve(state.remoteConfig);
    if (state.configPromise) return state.configPromise;
    state.configPromise = api('/config').then(function (config) {
      state.remoteConfig = config || {};
      return state.remoteConfig;
    }).catch(function () {
      state.configPromise = null;
      return {};
    });
    return state.configPromise;
  }

  function loadTurnstile() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (turnstileLoader) return turnstileLoader;
    turnstileLoader = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = function () {
        if (window.turnstile && typeof window.turnstile.render === 'function') resolve(window.turnstile);
        else reject(new Error('turnstile_unavailable'));
      };
      script.onerror = function () { reject(new Error('turnstile_unavailable')); };
      document.head.appendChild(script);
    }).catch(function (error) {
      turnstileLoader = null;
      throw error;
    });
    return turnstileLoader;
  }

  function clearTurnstileWidgets() {
    var turnstile = window.turnstile;
    if (turnstile && typeof turnstile.remove === 'function') {
      state.turnstileWidgets.forEach(function (id) {
        try { turnstile.remove(id); } catch (e) {}
      });
    }
    state.turnstileWidgets = [];
  }

  function turnstileToken(form) {
    var input = form && form.querySelector('input[name="cf-turnstile-response"]');
    return String((input && input.value) || (form && form.__paTurnstileToken) || '').trim();
  }

  function resetTurnstile(form) {
    var id = form && form.__paTurnstileWidget;
    if (id !== undefined && window.turnstile && typeof window.turnstile.reset === 'function') {
      try { window.turnstile.reset(id); } catch (e) {}
    }
    if (form) form.__paTurnstileToken = '';
  }

  function setVerificationHint(form, text) {
    var hint = form && form.querySelector('[data-pa-verification-hint]');
    if (!hint) return;
    hint.textContent = text || '';
    hint.hidden = !text;
  }

  function setupVerification(form, mode) {
    var slot = form && form.querySelector('[data-pa-turnstile]');
    var ready = ensureRemoteConfig().then(function (config) {
      if (!form.isConnected) return;
      var verification = config && config.verification ? config.verification : null;
      if (!verification) return;
      if (verification.misconfigured) {
        setVerificationHint(form, '人机验证尚未配置完成，当前提交会被服务端拒绝。');
        return;
      }
      if (verification.degraded) {
        setVerificationHint(form, '人机验证未配置，当前按服务端降级策略处理。');
        return;
      }
      if (!verification.enforced || !verification.siteKey) return;
      if (!slot) {
        setVerificationHint(form, '当前页面缺少人机验证容器，请刷新后重试。');
        return;
      }
      slot.hidden = false;
      return loadTurnstile().then(function (turnstile) {
        if (!form.isConnected) return;
        var widgetId = turnstile.render(slot, {
          sitekey: verification.siteKey,
          action: mode === 'register' ? 'public_register' : 'public_forgot',
          theme: 'auto',
          callback: function (token) { form.__paTurnstileToken = token || ''; },
          'expired-callback': function () { form.__paTurnstileToken = ''; },
          'error-callback': function () { form.__paTurnstileToken = ''; }
        });
        form.__paTurnstileWidget = widgetId;
        state.turnstileWidgets.push(widgetId);
      }).catch(function () {
        setVerificationHint(form, '人机验证组件加载失败，请检查网络后刷新页面。');
      });
    });
    form.__paTurnstileReady = ready;
  }

  function isAdminAuthRoute() {
    try {
      var query = new URLSearchParams(location.search);
      if (query.has('admin_invite') || query.has('admin_reset') || query.has('admin_forgot')) return true;
      return (location.hash || '').indexOf('admin-forgot') >= 0;
    } catch (e) { return false; }
  }

  function readPublicRoute() {
    try {
      var query = new URLSearchParams(location.search);
      var rawHash = String(location.hash || '');
      var hash = new URLSearchParams(rawHash.replace(/^#/, ''));
      var authMode = String(query.get('public_auth') || '').toLowerCase();
      var resetToken = query.get('public_reset') || hash.get('public_reset') || '';
      if (!resetToken && rawHash.indexOf('#public-reset=') === 0) {
        try { resetToken = decodeURIComponent(rawHash.slice('#public-reset='.length)); } catch (e) { resetToken = ''; }
      }
      if (resetToken) return { mode: 'reset', token: resetToken };
      if (query.has('public_forgot') || authMode === 'forgot' || rawHash.indexOf('public-forgot') >= 0) return { mode: 'forgot', token: '' };
      if (query.has('public_register') || authMode === 'register' || rawHash.indexOf('public-register') >= 0) return { mode: 'register', token: '' };
      if (query.has('public_login') || authMode === 'login' || rawHash.indexOf('public-login') >= 0) return { mode: 'login', token: '' };
    } catch (e) {}
    return null;
  }

  function replacePublicUrl(mode, token) {
    try {
      if (!window.history || typeof history.replaceState !== 'function') return;
      var url = new URL(location.href);
      ['public_reset', 'public_forgot', 'public_register', 'public_login', 'public_auth'].forEach(function (key) {
        url.searchParams.delete(key);
      });
      if (/^#public-/.test(url.hash || '')) url.hash = '';
      // 重置令牌只保存在内存中：读取后立即从地址栏/历史记录清除，绝不回写 URL。
      if (mode === 'forgot') url.searchParams.set('public_forgot', '1');
      else if (mode === 'register') url.searchParams.set('public_register', '1');
      else if (mode === 'login' || mode === 'account') url.searchParams.set('public_login', '1');
      history.replaceState(null, '', url.pathname + (url.search || '') + (url.hash || ''));
    } catch (e) {}
  }

  function clearPublicUrl() {
    try {
      if (!window.history || typeof history.replaceState !== 'function') return;
      var url = new URL(location.href);
      ['public_reset', 'public_forgot', 'public_register', 'public_login', 'public_auth'].forEach(function (key) {
        url.searchParams.delete(key);
      });
      if (/^#public-/.test(url.hash || '')) url.hash = '';
      history.replaceState(null, '', url.pathname + (url.search || '') + (url.hash || ''));
    } catch (e) {}
  }

  function ensureEntry() {
    var card = staticCard();
    if (!card || byId('btn-public-auth-open')) return;
    var wrap = document.createElement('div');
    wrap.className = 'public-auth-entry';
    wrap.innerHTML = '<div><b>读者账号</b><small>公开注册 · 找回密码</small></div><button class="public-auth-entry-btn" id="btn-public-auth-open" type="button">登录 / 注册</button>';
    card.appendChild(wrap);
    updateEntryLabel();
  }

  function observeLoginLayer() {
    if (observer || !window.MutationObserver) return;
    var layer = byId('login-layer');
    if (!layer) return;
    observer = new MutationObserver(function () {
      if (!state.publicOpen || state.internalChange) return;
      var adminPub = byId('studio-admin-public');
      var card = staticCard();
      if (layer.hidden || (adminPub && !adminPub.hidden)) {
        hidePanel(false, true);
        return;
      }
      if (card && !card.hidden) hidePanel(false, true);
    });
    observer.observe(layer, { attributes: true, attributeFilter: ['hidden'] });
    var adminPub = byId('studio-admin-public');
    if (adminPub) observer.observe(adminPub, { attributes: true, attributeFilter: ['hidden'] });
    var card = staticCard();
    if (card) observer.observe(card, { attributes: true, attributeFilter: ['hidden'] });
  }

  function setInternalChange(value) {
    state.internalChange = value;
    if (value) setTimeout(function () { state.internalChange = false; }, 0);
  }

  async function openPanel(mode, options) {
    options = options || {};
    var layer = byId('login-layer');
    var card = staticCard();
    var adminPub = byId('studio-admin-public');
    var root = panel();
    if (!layer || !root) return;
    if (!state.publicOpen) state.panelReturnFocus = document.activeElement;
    setInternalChange(true);
    layer.hidden = false;
    if (card) card.hidden = true;
    if (adminPub) adminPub.hidden = true;
    root.hidden = false;
    state.publicOpen = true;
    if (options.identifier) state.identifier = options.identifier;
    if (options.email) {
      state.email = options.email;
      if (!state.identifier) state.identifier = options.email;
    }
    if (mode === 'reset') {
      state.resetToken = options.token || '';
      replacePublicUrl('login');
      renderReset();
      focusPanel();
      return;
    }
    if (mode === 'account') {
      replacePublicUrl('account');
      await showAccount();
      focusPanel();
      return;
    }
    if (mode === 'login') {
      if (state.sessionPromise) await state.sessionPromise;
      if (state.signedIn) {
        replacePublicUrl('account');
        await showAccount();
        focusPanel();
        return;
      }
      replacePublicUrl('login');
      renderLogin(options.notice || '');
      focusPanel();
      return;
    }
    if (mode !== 'forgot' && mode !== 'register' && mode !== 'login') mode = 'login';
    replacePublicUrl(mode);
    renderMode(mode, options.notice || '');
    focusPanel();
  }

  function focusPanel() {
    setTimeout(function () {
      var root = panel(); if (!root || root.hidden) return;
      var target = root.querySelector('input:not([type="hidden"]):not([disabled]),select:not([disabled]),textarea:not([disabled]),button:not([disabled])');
      if (target) { try { target.focus({ preventScroll: true }); } catch (e) {} }
    }, 30);
  }

  function hidePanel(restoreCard, clearUrl) {
    var root = panel();
    var card = staticCard();
    setInternalChange(true);
    state.publicOpen = false;
    clearTurnstileWidgets();
    if (root) {
      root.hidden = true;
      root.innerHTML = '';
      if (root.classList) root.classList.remove('pa-wide');
    }
    try { window.__paWorkspaceDirty = null; } catch (e) {}
    if (restoreCard && card) card.hidden = false;
    if (clearUrl !== false) clearPublicUrl();
    var back = state.panelReturnFocus; state.panelReturnFocus = null;
    if (back && back.focus && document.contains(back)) { try { back.focus({ preventScroll: true }); } catch (e) {} }
  }

  function panelShell(title, subtitle, body) {
    return '<div class="login-card public-auth-card" role="dialog" aria-modal="true" aria-label="公开读者账号">' +
      '<div class="pa-head"><div class="login-brand"><span class="brand-mark">微</span><b>读者账号</b></div>' +
      '<button class="pa-close" type="button" data-pa-close aria-label="返回 Studio 登录">返回</button></div>' +
      '<h2 class="pa-title">' + esc(title) + '</h2>' +
      (subtitle ? '<p class="pa-subtitle">' + esc(subtitle) + '</p>' : '') +
      body + '</div>';
  }

  function tabs(mode) {
    return '<div class="pa-tabs" role="tablist" aria-label="公开账号操作">' +
      '<button type="button" role="tab" class="pa-tab' + (mode === 'login' ? ' active' : '') + '" aria-selected="' + (mode === 'login') + '" data-pa-go="login">登录</button>' +
      '<button type="button" role="tab" class="pa-tab' + (mode === 'register' ? ' active' : '') + '" aria-selected="' + (mode === 'register') + '" data-pa-go="register">注册</button>' +
      '</div>';
  }

  function policyMarkup() {
    return '<ul class="pa-policy" data-pa-rules>' +
      '<li data-rule="length">8-128 个字符</li>' +
      '<li data-rule="mix">大写、小写、数字、符号至少 3 类</li>' +
      '<li data-rule="safe">避免常见词、连续字符、邮箱前缀或昵称</li>' +
      '</ul>';
  }

  function renderLogin(notice) {
    var root = panel();
    if (!root) return;
    clearTurnstileWidgets();
    if (root.classList) root.classList.remove('pa-wide');
    var body = tabs('login') +
      (notice ? '<div class="pa-notice" role="status">' + esc(notice) + '</div>' : '') +
      '<form id="pa-login-form" class="pa-form" novalidate>' +
        '<label class="pa-field"><span>邮箱或账号名</span><input type="text" name="identifier" autocomplete="username" required value="' + esc(state.identifier || state.email) + '" placeholder="you@example.com 或 reader_01"></label>' +
        '<label class="pa-field"><span>密码</span><input type="password" name="password" autocomplete="current-password" required placeholder="输入密码"></label>' +
        '<div class="pa-error" data-pa-error hidden></div>' +
        '<button class="btn primary block pa-submit" type="submit">登录公开账号</button>' +
        '<div class="pa-links"><button type="button" class="pa-text-link" data-pa-go="forgot">忘记密码？</button><span>公开账号与 GitHub 写作权限相互独立</span></div>' +
      '</form>';
    root.innerHTML = panelShell('登录公开账号', '登录后可查看读者账号状态与公开账号资料。', body);
    bindGoButtons();
    bindCloseButton();
    var form = root.querySelector('#pa-login-form');
    if (!form) return;
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (isBusy(form)) return;
      var identifier = String(form.elements.identifier.value || '').trim();
      var password = String(form.elements.password.value || '');
      setFormError(form, '');
      if (!identifier || !password) { setFormError(form, '请输入邮箱或账号名和密码。'); return; }
      setBusy(form, true);
      try {
        var result = await api('/login', { method: 'POST', body: { identifier: identifier, password: password } });
        state.identifier = identifier;
        if (identifier.indexOf('@') >= 0) state.email = identifier;
        applySessionPayload(result);
        replacePublicUrl('account');
        await showAccount('', '登录状态未能保存，请检查浏览器是否允许跨站 Cookie。');
      } catch (error) {
        setFormError(form, errorMessage(error));
      } finally {
        setBusy(form, false);
      }
    });
  }

  function renderRegister(notice) {
    var root = panel();
    if (!root) return;
    clearTurnstileWidgets();
    if (root.classList) root.classList.remove('pa-wide');
    var body = tabs('register') +
      (notice ? '<div class="pa-notice" role="status">' + esc(notice) + '</div>' : '') +
      '<form id="pa-register-form" class="pa-form" novalidate>' +
        '<label class="pa-field"><span>账号名</span><input type="text" name="username" maxlength="24" autocomplete="username" required placeholder="3-24 位字母、数字或下划线"></label>' +
        '<p class="pa-hint">账号名不区分大小写，注册后不可修改，可用于替代邮箱登录。</p>' +
        '<label class="pa-field"><span>昵称（可选）</span><input type="text" name="nickname" maxlength="40" autocomplete="nickname" placeholder="用于展示的昵称"></label>' +
        '<label class="pa-field"><span>邮箱</span><input type="email" name="email" autocomplete="email" required value="' + esc(state.email) + '" placeholder="you@example.com"></label>' +
        '<label class="pa-field"><span>密码</span><input type="password" name="password" autocomplete="new-password" required placeholder="设置强密码"></label>' +
        '<label class="pa-field"><span>确认密码</span><input type="password" name="confirm" autocomplete="new-password" required placeholder="再次输入密码"></label>' +
        policyMarkup() +
        '<div class="pa-turnstile-slot" data-pa-turnstile hidden></div>' +
        '<p class="pa-hint pa-verification-hint" data-pa-verification-hint hidden></p>' +
        '<div class="pa-error" data-pa-error hidden></div>' +
        '<button class="btn primary block pa-submit" type="submit">创建公开账号</button>' +
        '<div class="pa-links"><span>已有账号？</span><button type="button" class="pa-text-link" data-pa-go="login">直接登录</button></div>' +
      '</form>';
    root.innerHTML = panelShell('注册公开账号', '账号默认归属站点公开租户，不授予后台管理权限。', body);
    bindGoButtons();
    bindCloseButton();
    var form = root.querySelector('#pa-register-form');
    if (!form) return;
    bindPasswordHint(form);
    setupVerification(form, 'register');
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (isBusy(form)) return;
      var username = String(form.elements.username.value || '').trim();
      var email = String(form.elements.email.value || '').trim();
      var nickname = String(form.elements.nickname.value || '').trim();
      var password = String(form.elements.password.value || '');
      var confirm = String(form.elements.confirm.value || '');
      setFormError(form, '');
      if (!username) { setFormError(form, '请输入账号名（3-24 位字母、数字或下划线）。'); return; }
      if (!/^[A-Za-z0-9][A-Za-z0-9_]{2,23}$/.test(username)) { setFormError(form, '账号名需为 3-24 位字母、数字或下划线，且以字母或数字开头。'); return; }
      if (!email) { setFormError(form, '请输入邮箱地址。'); return; }
      if (!password) { setFormError(form, '请输入密码。'); return; }
      if (password !== confirm) { setFormError(form, '两次输入的密码不一致。'); return; }
      setBusy(form, true);
      try {
        if (form.__paTurnstileReady) await form.__paTurnstileReady;
        var verification = (state.remoteConfig && state.remoteConfig.verification) || {};
        var token = turnstileToken(form);
        if (verification.enforced && !token) {
          setFormError(form, '请完成人机验证后重试。');
          return;
        }
        var body = { email: email, password: password, nickname: nickname };
        body.username = username;
        if (token) body.turnstileToken = token;
        var result = await api('/register', { method: 'POST', body: body });
        state.email = email;
        state.identifier = username || email;
        renderLogin(result.message || '注册请求已受理，请使用邮箱或账号名和密码登录。');
        replacePublicUrl('login');
      } catch (error) {
        resetTurnstile(form);
        setFormError(form, errorMessage(error));
      } finally {
        setBusy(form, false);
      }
    });
  }

  function renderForgot(notice, success) {
    var root = panel();
    if (!root) return;
    clearTurnstileWidgets();
    if (root.classList) root.classList.remove('pa-wide');
    var body = success
      ? '<div class="pa-success" role="status">' + esc(notice || '如果该邮箱已注册，重置请求已受理。') + '</div>' +
        '<button class="btn primary block pa-submit" type="button" data-pa-go="login">返回登录</button>'
      : '<form id="pa-forgot-form" class="pa-form" novalidate>' +
          '<label class="pa-field"><span>注册邮箱</span><input type="email" name="email" autocomplete="email" required value="' + esc(state.email || (state.identifier.indexOf('@') >= 0 ? state.identifier : '')) + '" placeholder="you@example.com"></label>' +
          '<p class="pa-hint">为避免泄露账号是否存在，无论邮箱是否注册都会返回相同提示。</p>' +
          '<div class="pa-turnstile-slot" data-pa-turnstile hidden></div>' +
          '<p class="pa-hint pa-verification-hint" data-pa-verification-hint hidden></p>' +
          '<div class="pa-error" data-pa-error hidden></div>' +
          '<button class="btn primary block pa-submit" type="submit">发送重置链接</button>' +
          '<div class="pa-links"><button type="button" class="pa-text-link" data-pa-go="login">← 返回登录</button><span>链接 30 分钟内有效</span></div>' +
        '</form>';
    root.innerHTML = panelShell('找回密码', '提交邮箱后，如账号存在将受理重置请求。', body);
    bindGoButtons();
    bindCloseButton();
    if (success) return;
    var form = root.querySelector('#pa-forgot-form');
    if (!form) return;
    setupVerification(form, 'forgot');
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (isBusy(form)) return;
      var email = String(form.elements.email.value || '').trim();
      setFormError(form, '');
      if (!email) { setFormError(form, '请输入邮箱地址。'); return; }
      setBusy(form, true);
      try {
        if (form.__paTurnstileReady) await form.__paTurnstileReady;
        var verification = (state.remoteConfig && state.remoteConfig.verification) || {};
        var token = turnstileToken(form);
        if (verification.enforced && !token) {
          setFormError(form, '请完成人机验证后重试。');
          return;
        }
        var body = { email: email };
        if (token) body.turnstileToken = token;
        var result = await api('/forgot-password', { method: 'POST', body: body });
        state.email = email;
        renderForgot(result.message || '如果该邮箱已注册，重置请求已受理。', true);
      } catch (error) {
        resetTurnstile(form);
        setFormError(form, errorMessage(error));
      } finally {
        setBusy(form, false);
      }
    });
  }

  function renderReset() {
    var root = panel();
    if (!root) return;
    clearTurnstileWidgets();
    if (root.classList) root.classList.remove('pa-wide');
    if (!state.resetToken) {
      root.innerHTML = panelShell('重置密码', '缺少有效的重置令牌。',
        '<div class="pa-error" role="alert">重置链接不完整或已失效，请重新申请。</div>' +
        '<button class="btn primary block pa-submit" type="button" data-pa-go="forgot">重新获取重置链接</button>' +
        '<div class="pa-links"><button type="button" class="pa-text-link" data-pa-go="login">← 返回登录</button></div>');
      bindGoButtons();
      bindCloseButton();
      return;
    }
    var body = '<form id="pa-reset-form" class="pa-form" novalidate>' +
      '<label class="pa-field"><span>新密码</span><input type="password" name="password" autocomplete="new-password" required placeholder="设置新的强密码"></label>' +
      '<label class="pa-field"><span>确认新密码</span><input type="password" name="confirm" autocomplete="new-password" required placeholder="再次输入新密码"></label>' +
      policyMarkup() +
      '<div class="pa-error" data-pa-error hidden></div>' +
      '<button class="btn primary block pa-submit" type="submit">重置密码</button>' +
      '<div class="pa-links"><span>重置后所有已有会话将退出</span><button type="button" class="pa-text-link" data-pa-go="login">返回登录</button></div>' +
      '</form>';
    root.innerHTML = panelShell('重置密码', '设置新密码后，原密码与公开账号会话会立即失效。', body);
    bindGoButtons();
    bindCloseButton();
    var form = root.querySelector('#pa-reset-form');
    if (!form) return;
    bindPasswordHint(form);
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (isBusy(form)) return;
      var password = String(form.elements.password.value || '');
      var confirm = String(form.elements.confirm.value || '');
      setFormError(form, '');
      if (!password) { setFormError(form, '请输入新密码。'); return; }
      if (password !== confirm) { setFormError(form, '两次输入的密码不一致。'); return; }
      setBusy(form, true);
      try {
        var result = await api('/reset-password', { method: 'POST', body: { token: state.resetToken, password: password } });
        state.resetToken = '';
        state.email = '';
        state.identifier = '';
        clearSessionState();
        replacePublicUrl('login');
        renderLogin(result.message || '密码已重置，请使用新密码登录。');
      } catch (error) {
        setFormError(form, errorMessage(error));
      } finally {
        setBusy(form, false);
      }
    });
  }

  function articleWorkspaceMarkup() {
    return '<section class="pa-workspace" data-pa-storage aria-label="私有文章工作区">' +
      '<div class="pa-workspace-head">' +
        '<div><h4>私有文章工作区</h4><p>文章保存在你的私有目录 articles/ 下，仅当前登录账号可见。</p></div>' +
        '<button class="btn ghost pa-mini-btn" type="button" data-pa-article-new>新建文章</button>' +
      '</div>' +
      '<div class="pa-banner" data-pa-storage-banner hidden role="status"></div>' +
      '<div class="pa-workspace-grid">' +
        '<div class="pa-article-list-panel">' +
          '<div class="pa-panel-label"><span>我的文章</span><button class="pa-text-link" type="button" data-pa-article-refresh>刷新</button></div>' +
          '<div class="pa-article-list" data-pa-article-list><div class="pa-loading">正在读取文章列表…</div></div>' +
        '</div>' +
        '<div class="pa-editor-panel">' +
          '<div class="pa-panel-label"><span data-pa-editor-label>新建文章</span><span class="pa-editor-mode" data-pa-editor-mode>新文件</span></div>' +
          '<form class="pa-form pa-article-form" data-pa-article-form novalidate>' +
            '<label class="pa-field"><span>标题</span><input name="title" type="text" maxlength="120" autocomplete="off" placeholder="文章标题"></label>' +
            '<label class="pa-field"><span>文件名（slug）</span><input name="slug" type="text" maxlength="80" autocomplete="off" spellcheck="false" placeholder="例如 my-first-post"><small class="pa-hint">保存到 articles/&lt;slug&gt;.md，仅支持小写字母、数字、连字符和下划线。</small></label>' +
            '<label class="pa-field"><span>正文（Markdown）</span><textarea name="body" rows="10" placeholder="在这里撰写 Markdown 正文…"></textarea></label>' +
            '<div class="pa-error" data-pa-article-error hidden role="alert"></div>' +
            '<div class="pa-success" data-pa-article-success hidden role="status"></div>' +
            '<div class="pa-editor-actions">' +
              '<button class="btn primary" type="submit" data-pa-article-save>保存文章</button>' +
              '<button class="btn ghost" type="button" data-pa-article-download>导出 .md</button>' +
              '<button class="btn ghost" type="button" data-pa-article-clear>清空编辑</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</div>' +
    '</section>';
  }

  function initArticleWorkspace() {
    var root = panel();
    if (!root) return;
    var workspace = root.querySelector('[data-pa-storage]');
    if (!workspace) return;
    var form = workspace.querySelector('[data-pa-article-form]');
    var list = workspace.querySelector('[data-pa-article-list]');
    var banner = workspace.querySelector('[data-pa-storage-banner]');
    var errorBox = workspace.querySelector('[data-pa-article-error]');
    var successBox = workspace.querySelector('[data-pa-article-success]');
    var editorLabel = workspace.querySelector('[data-pa-editor-label]');
    var editorMode = workspace.querySelector('[data-pa-editor-mode]');
    var newButton = workspace.querySelector('[data-pa-article-new]');
    var refreshButton = workspace.querySelector('[data-pa-article-refresh]');
    var titleInput = form && form.elements.title;
    var slugInput = form && form.elements.slug;
    var bodyInput = form && form.elements.body;
    if (!form || !list || !banner || !titleInput || !slugInput || !bodyInput) return;

    var articles = [];
    var current = null;
    var slugTouched = false;
    var storageUnavailable = false;
    var savingArticle = false;
    var baseline = { title: '', body: '', slug: '' };
    function draftDirty() {
      return String(titleInput.value || '') !== baseline.title || String(bodyInput.value || '') !== baseline.body ||
        (!current && String(slugInput.value || '') !== String(baseline.slug || ''));
    }
    function confirmDiscardDraft() {
      return !draftDirty() || paConfirm('未保存的修改', '当前文章有未保存的修改，确定放弃这些修改吗？');
    }
    window.__paWorkspaceDirty = draftDirty;
    if (!window.__paDirtyBeforeUnloadBound) {
      window.__paDirtyBeforeUnloadBound = true;
      window.addEventListener('beforeunload', function (e) {
        if (window.__paWorkspaceDirty && window.__paWorkspaceDirty()) { e.preventDefault(); e.returnValue = ''; }
      });
    }

    function setBanner(message, kind) {
      banner.hidden = !message;
      banner.textContent = message || '';
      banner.className = 'pa-banner' + (kind ? ' pa-banner-' + kind : '');
    }
    function setArticleError(message) {
      errorBox.hidden = !message;
      errorBox.textContent = message || '';
    }
    function setArticleSuccess(message) {
      successBox.hidden = !message;
      successBox.textContent = message || '';
    }
    function setWorkspaceDisabled(disabled) {
      workspace.querySelectorAll('button, input, textarea').forEach(function (node) {
        node.disabled = !!disabled;
      });
    }
    function showStorageUnavailable() {
      storageUnavailable = true;
      setBanner(STORAGE_ERROR_TEXT.storage_unconfigured, 'warn');
      setWorkspaceDisabled(true);
      list.innerHTML = '<div class="pa-empty">私有文章存储尚未配置，暂时无法加载文章。</div>';
    }
    function entryPath(entry) {
      return entry.path || ('articles/' + (entry.name || '').replace(/^articles\//, ''));
    }
    function findEntry(path) {
      for (var i = 0; i < articles.length; i += 1) {
        if (entryPath(articles[i]) === path) return articles[i];
      }
      return null;
    }
    function markActive() {
      list.querySelectorAll('[data-pa-article-row]').forEach(function (row) {
        row.classList.toggle('active', !!(current && row.getAttribute('data-path') === current.path));
      });
    }
    function renderArticleList() {
      if (!articles.length) {
        list.innerHTML = '<div class="pa-empty">还没有文章，写一篇 Markdown 保存到私有目录吧。</div>';
        return;
      }
      list.innerHTML = articles.map(function (entry) {
        var path = entryPath(entry);
        var name = entry.name || path.split('/').pop();
        var stem = String(name).replace(/\.md$/i, '');
        var sizeLabel = formatBytes(entry.size);
        return '<div class="pa-article-row" data-pa-article-row data-path="' + esc(path) + '">' +
          '<div class="pa-article-meta"><b>' + esc(stem) + '</b><small>' + esc(name) + (sizeLabel ? ' · ' + esc(sizeLabel) : '') + '</small></div>' +
          '<div class="pa-article-actions">' +
            '<button class="pa-row-btn" type="button" data-pa-article-edit>编辑</button>' +
            '<button class="pa-row-btn" type="button" data-pa-article-export>导出</button>' +
            '<button class="pa-row-btn pa-row-danger" type="button" data-pa-article-delete>删除</button>' +
          '</div>' +
        '</div>';
      }).join('');
      markActive();
    }
    function resetEditor() {
      current = null;
      form.reset();
      titleInput.value = '';
      slugInput.value = '';
      slugInput.readOnly = false;
      bodyInput.value = '';
      baseline = { title: '', body: '', slug: '' };
      slugTouched = false;
      editorLabel.textContent = '新建文章';
      editorMode.textContent = '新文件';
      setArticleError('');
      markActive();
    }
    async function loadArticles() {
      if (storageUnavailable) return;
      setBanner('', '');
      try {
        var data = await storageRequest('/list?path=articles');
        articles = (Array.isArray(data.entries) ? data.entries : []).filter(function (entry) {
          return entry && entry.type !== 'dir' && /\.md$/i.test(entry.name || entry.path || '');
        }).sort(function (a, b) {
          return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
        });
        renderArticleList();
      } catch (error) {
        if (error && error.code === 'storage_unconfigured') { showStorageUnavailable(); return; }
        articles = [];
        list.innerHTML = '<div class="pa-empty">文章列表加载失败，请稍后重试。</div>';
        setBanner(storageErrorMessage(error), 'error');
      }
    }
    async function openArticle(entry) {
      if (savingArticle) return;
      if (!(await confirmDiscardDraft())) return;
      setArticleError('');
      setArticleSuccess('');
      try {
        var path = entryPath(entry);
        var data = await storageRequest('/file?path=' + encodeURIComponent(path));
        var name = entry.name || path.split('/').pop();
        var stem = String(name).replace(/\.md$/i, '');
        var parsed = parseArticleMarkdown(data.content, stem);
        current = { path: data.path || path, name: name, sha: data.sha || '' };
        titleInput.value = parsed.title;
        slugInput.value = stem;
        slugInput.readOnly = true;
        bodyInput.value = parsed.body;
        baseline = { title: titleInput.value, body: bodyInput.value, slug: stem };
        slugTouched = true;
        editorLabel.textContent = '编辑文章';
        editorMode.textContent = current.path;
        markActive();
        titleInput.focus();
      } catch (error) {
        if (error && error.code === 'storage_unconfigured') { showStorageUnavailable(); return; }
        setArticleError(storageErrorMessage(error));
      }
    }
    async function saveArticle(event) {
      event.preventDefault();
      if (isBusy(form) || savingArticle) return;
      setArticleError('');
      setArticleSuccess('');
      var title = String(titleInput.value || '').trim();
      var body = String(bodyInput.value || '');
      if (!title) { setArticleError('请输入文章标题。'); titleInput.focus(); return; }
      var slug = safeArticleSlug(slugInput.value, title);
      if (!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(slug)) {
        setArticleError('文章文件名不合法，请仅使用小写字母、数字、连字符和下划线，且以字母或数字开头。');
        slugInput.focus();
        return;
      }
      slugInput.value = slug;
      var path = current ? current.path : articlePath(slug);
      var payload = { content: buildArticleMarkdown(title, body), encoding: 'text' };
      if (current) {
        if (current.sha) payload.sha = current.sha;
      } else {
        payload.createOnly = true;
      }
      setBusy(form, true);
      savingArticle = true;
      try {
        var csrf = await ensureStorageCsrf();
        if (!csrf) { setArticleError('请求校验信息缺失，请刷新账号会话后重试。'); return; }
        var result = await storageRequest('/file?path=' + encodeURIComponent(path), {
          method: 'PUT',
          csrf: csrf,
          body: payload
        });
        current = { path: result.path || path, name: (result.path || path).split('/').pop(), sha: result.sha || '' };
        slugInput.value = String(current.name || slug).replace(/\.md$/i, '');
        slugInput.readOnly = true;
        slugTouched = true;
        editorLabel.textContent = '编辑文章';
        editorMode.textContent = current.path;
        baseline = { title: titleInput.value, body: bodyInput.value, slug: slugInput.value };
        setArticleSuccess(result.created ? '文章已创建并保存。' : '文章已保存。');
        await loadArticles();
        markActive();
      } catch (error) {
        if (error && error.code === 'storage_unconfigured') { showStorageUnavailable(); return; }
        setArticleError(storageErrorMessage(error));
      } finally {
        savingArticle = false;
        if (storageUnavailable) form.setAttribute('data-busy', '0');
        else setBusy(form, false);
      }
    }
    async function deleteArticle(entry) {
      if (savingArticle) return;
      setArticleError('');
      setArticleSuccess('');
      var name = entry.name || entryPath(entry).split('/').pop();
      if (!(await paConfirm('删除文章', '确定要删除文章「' + name + '」吗？此操作不可撤销。'))) return;
      if (!(await paConfirm('再次确认删除', '请再次确认删除「' + name + '」。删除后文件将从私有存储中移除。'))) return;
      try {
        var csrf = await ensureStorageCsrf();
        if (!csrf) { setArticleError('请求校验信息缺失，请刷新账号会话后重试。'); return; }
        await storageRequest('/file?path=' + encodeURIComponent(entryPath(entry)), { method: 'DELETE', csrf: csrf, body: entry.sha ? { sha: entry.sha } : undefined });
        if (current && current.path === entryPath(entry)) resetEditor();
        setArticleSuccess('文章已删除。');
        await loadArticles();
      } catch (error) {
        if (error && error.code === 'storage_unconfigured') { showStorageUnavailable(); return; }
        setArticleError(storageErrorMessage(error));
      }
    }
    async function exportArticle(entry, button) {
      setArticleError('');
      setArticleSuccess('');
      if (button) button.disabled = true;
      try {
        var data = await storageRequest('/file?path=' + encodeURIComponent(entryPath(entry)));
        downloadMarkdown(entry.name || entryPath(entry).split('/').pop(), data.content || '');
        setArticleSuccess('已导出 Markdown 文件。');
      } catch (error) {
        if (error && error.code === 'storage_unconfigured') { showStorageUnavailable(); return; }
        setArticleError(storageErrorMessage(error));
      } finally {
        if (button && !storageUnavailable) button.disabled = false;
      }
    }

    form.addEventListener('submit', saveArticle);
    titleInput.addEventListener('input', function () {
      if (current || slugTouched) return;
      slugInput.value = normalizeArticleSlug(titleInput.value);
    });
    slugInput.addEventListener('input', function () { slugTouched = true; });
    slugInput.addEventListener('blur', function () {
      if (slugInput.value) slugInput.value = normalizeArticleSlug(slugInput.value);
    });
    workspace.querySelector('[data-pa-article-clear]').addEventListener('click', async function () {
      if (savingArticle) return;
      if (!(await confirmDiscardDraft())) return;
      resetEditor();
      setArticleSuccess('');
      titleInput.focus();
    });
    workspace.querySelector('[data-pa-article-download]').addEventListener('click', function () {
      var title = String(titleInput.value || '').trim();
      var slug = normalizeArticleSlug(slugInput.value) || normalizeArticleSlug(title) || 'article';
      downloadMarkdown(slug + '.md', buildArticleMarkdown(title, bodyInput.value));
      setArticleError('');
      setArticleSuccess('已导出当前编辑的 Markdown 文件。');
    });
    if (newButton) newButton.addEventListener('click', async function () {
      if (savingArticle) return;
      if (!(await confirmDiscardDraft())) return;
      resetEditor();
      setArticleSuccess('');
      titleInput.focus();
    });
    if (refreshButton) refreshButton.addEventListener('click', function () { if (savingArticle) return; loadArticles(); });
    list.addEventListener('click', function (event) {
      if (savingArticle) return;
      var button = event.target && event.target.closest ? event.target.closest('button') : null;
      if (!button) return;
      var row = button.closest('[data-pa-article-row]');
      if (!row) return;
      var entry = findEntry(row.getAttribute('data-path'));
      if (!entry) return;
      if (button.hasAttribute('data-pa-article-edit')) openArticle(entry);
      else if (button.hasAttribute('data-pa-article-export')) exportArticle(entry, button);
      else if (button.hasAttribute('data-pa-article-delete')) deleteArticle(entry);
    });

    resetEditor();
    loadArticles();
  }

  function renderAccount(notice) {
    var root = panel();
    if (!root) return;
    clearTurnstileWidgets();
    if (root.classList) root.classList.add('pa-wide');
    var user = state.user || {};
    var tenant = state.tenant || {};
    var displayName = user.nickname || user.username || String(user.email || '').split('@')[0] || '公开用户';
    var initial = Array.from(displayName)[0] || '读';
    var tenantLabel = tenant.name ? tenant.name + '（' + (tenant.id || '') + '）' : (user.tenantId || '—');
    var mustChange = !!user.mustChangePassword;
    var body = (notice ? '<div class="pa-notice" role="status">' + esc(notice) + '</div>' : '') +
      (mustChange ? '<div class="pa-notice" role="status">首次登录请先修改密码，修改完成后才能使用文章存储。</div>' : '') +
      '<div class="pa-account">' +
        '<div class="pa-avatar" aria-hidden="true">' + esc(initial) + '</div>' +
        '<h3>' + esc(displayName) + '</h3>' +
        '<p class="pa-account-email">' + esc(user.email || '') + '</p>' +
        '<dl class="pa-meta">' +
          '<div><dt>账号名</dt><dd>' + esc(user.username || '未设置') + '</dd></div>' +
          '<div><dt>租户</dt><dd>' + esc(tenantLabel) + '</dd></div>' +
          '<div><dt>角色</dt><dd>' + esc(user.roleName || (user.roleId ? '公开读者' : '—')) + '</dd></div>' +
          '<div><dt>会话有效期至</dt><dd>' + esc(formatTime(state.expiresAt || (user.session && user.session.expiresAt))) + '</dd></div>' +
        '</dl>' +
        '<div class="pa-actions">' +
          '<button class="btn ghost" type="button" data-pa-refresh>刷新会话</button>' +
          '<button class="btn ghost" type="button" data-pa-switch>切换账号</button>' +
          '<button class="btn ghost pa-danger" type="button" data-pa-logout>退出登录</button>' +
        '</div>' +
        '<p class="pa-note">公开账号会话仅用于读者账号，不会获得 GitHub 仓库或后台管理权限。</p>' +
        '<details class="pa-password-box"' + (mustChange ? ' open' : '') + '><summary>修改密码</summary>' +
          '<form id="pa-change-password-form" class="pa-form" novalidate>' +
            '<label class="pa-field"><span>当前密码</span><input type="password" name="oldPassword" autocomplete="current-password" required></label>' +
            '<label class="pa-field"><span>新密码</span><input type="password" name="newPassword" autocomplete="new-password" required placeholder="8-128 位，至少 3 类字符"></label>' +
            '<label class="pa-field"><span>确认新密码</span><input type="password" name="confirmPassword" autocomplete="new-password" required></label>' +
            '<div class="pa-error" data-pa-error hidden></div>' +
            '<button class="btn primary" type="submit">保存新密码</button>' +
            '<p class="pa-hint">修改成功后其他已登录设备会话将被撤销，当前会话保持登录。</p>' +
          '</form>' +
        '</details>' +
      '</div>' +
      (mustChange ? '' : articleWorkspaceMarkup());
    root.innerHTML = panelShell('我的公开账号', '登录状态由 HttpOnly Cookie 保存，页面脚本无法读取会话令牌。', body);
    bindCloseButton();
    initArticleWorkspace();
    var cpForm = root.querySelector('#pa-change-password-form');
    if (cpForm) cpForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (isBusy(cpForm)) return;
      var oldPassword = String(cpForm.elements.oldPassword.value || '');
      var newPassword = String(cpForm.elements.newPassword.value || '');
      var confirmPassword = String(cpForm.elements.confirmPassword.value || '');
      setFormError(cpForm, '');
      if (!oldPassword) { setFormError(cpForm, '请输入当前密码。'); return; }
      if (!newPassword) { setFormError(cpForm, '请输入新密码。'); return; }
      if (newPassword !== confirmPassword) { setFormError(cpForm, '两次输入的新密码不一致。'); return; }
      if (oldPassword === newPassword) { setFormError(cpForm, '新密码不能与当前密码相同。'); return; }
      setBusy(cpForm, true);
      try {
        var result = await api('/change-password', { method: 'POST', body: { oldPassword: oldPassword, newPassword: newPassword }, csrf: state.csrf });
        await showAccount(result && result.message ? result.message : '密码已修改，其他已登录会话已失效。');
      } catch (error) {
        setFormError(cpForm, errorMessage(error));
      } finally {
        setBusy(cpForm, false);
      }
    });
  }

  async function showAccount(notice, unauthorizedMessage) {
    var root = panel();
    if (!root) return;
    root.innerHTML = panelShell('我的公开账号', '正在校验会话…', '<div class="pa-loading">正在读取账号信息…</div>');
    bindCloseButton();
    try {
      var me = await api('/me');
      applySessionPayload(me);
      replacePublicUrl('account');
      renderAccount(notice || '');
    } catch (error) {
      if (error && error.status === 401) {
        var wasSignedIn = state.signedIn;
        clearSessionState();
        replacePublicUrl('login');
        renderLogin(unauthorizedMessage || (wasSignedIn ? '登录已过期，请重新登录。' : '请先登录公开账号。'));
      } else {
        root.innerHTML = panelShell('我的公开账号', '暂时无法校验公开账号会话。',
          '<div class="pa-error" role="alert">' + esc(errorMessage(error)) + '</div>' +
          '<button class="btn primary block pa-submit" type="button" data-pa-refresh>重试</button>' +
          '<div class="pa-links"><button type="button" class="pa-text-link" data-pa-logout>退出本地会话</button></div>');
        bindCloseButton();
      }
    }
  }

  function renderMode(mode, notice) {
    if (mode === 'register') return renderRegister(notice || '');
    if (mode === 'forgot') return renderForgot('', false);
    return renderLogin(notice || '');
  }

  function bindGoButtons() {
    var root = panel();
    if (!root) return;
    root.querySelectorAll('[data-pa-go]').forEach(function (button) {
      button.addEventListener('click', function (event) {
        event.preventDefault();
        var mode = button.getAttribute('data-pa-go');
        if (mode === 'login') {
          replacePublicUrl('login');
          if (state.signedIn) showAccount();
          else renderLogin('');
        } else if (mode === 'register') {
          replacePublicUrl('register');
          renderRegister('');
        } else if (mode === 'forgot') {
          replacePublicUrl('forgot');
          renderForgot('', false);
        }
      });
    });
  }

  function bindCloseButton() {
    var root = panel();
    if (!root) return;
    root.querySelectorAll('[data-pa-close]').forEach(function (button) {
      button.addEventListener('click', async function (event) {
        event.preventDefault();
        if (window.__paWorkspaceDirty && window.__paWorkspaceDirty() && !(await paConfirm('未保存的修改', '当前文章有未保存的修改，确定关闭并放弃这些修改吗？'))) return;
        hidePanel(true, true);
      });
    });
    root.querySelectorAll('[data-pa-refresh]').forEach(function (button) {
      button.addEventListener('click', function () { showAccount(); });
    });
    root.querySelectorAll('[data-pa-switch]').forEach(function (button) {
      button.addEventListener('click', function () { logoutAndRender('已退出当前账号，请登录其他账号。'); });
    });
    root.querySelectorAll('[data-pa-logout]').forEach(function (button) {
      button.addEventListener('click', function () { logoutAndRender('已退出公开账号。'); });
    });
  }

  async function logoutAndRender(notice) {
    if (window.__paWorkspaceDirty && window.__paWorkspaceDirty()) {
      if (!(await paConfirm('未保存的修改', '当前文章有未保存的修改，退出账号将放弃这些修改，确定继续吗？'))) return;
    }
    var csrf = state.csrf;
    if (!csrf) {
      try {
        await api('/me');
        csrf = state.csrf;
      } catch (e) {}
    }
    try { await api('/logout', { method: 'POST', csrf: csrf, body: {} }); } catch (e) {}
    clearSessionState();
    replacePublicUrl('login');
    renderLogin(notice || '');
  }

  function setFormError(form, message) {
    var box = form.querySelector('[data-pa-error]');
    if (!box) return;
    box.hidden = !message;
    box.textContent = message || '';
  }
  function isBusy(form) { return form.getAttribute('data-busy') === '1'; }
  function setBusy(form, busy) {
    form.setAttribute('data-busy', busy ? '1' : '0');
    form.querySelectorAll('button, input, textarea').forEach(function (node) {
      if (node.tagName === 'BUTTON' || node.tagName === 'INPUT' || node.tagName === 'TEXTAREA') node.disabled = !!busy;
    });
  }
  function bindPasswordHint(form) {
    var input = form.querySelector('input[name="password"]');
    var list = form.querySelector('[data-pa-rules]');
    if (!input || !list) return;
    function update() {
      var value = String(input.value || '');
      var classes = [/[a-z]/.test(value), /[A-Z]/.test(value), /\d/.test(value), /[^A-Za-z0-9\s]/.test(value)].filter(Boolean).length;
      var length = list.querySelector('[data-rule="length"]');
      var mix = list.querySelector('[data-rule="mix"]');
      if (length) length.classList.toggle('ok', value.length >= 8 && value.length <= 128);
      if (mix) mix.classList.toggle('ok', classes >= 3);
    }
    input.addEventListener('input', update);
    update();
  }

  function waitAndOpen(route, attempt) {
    if (isAdminAuthRoute()) return;
    var layer = byId('login-layer');
    var card = staticCard();
    var adminPub = byId('studio-admin-public');
    if (layer && !layer.hidden && card && !card.hidden && (!adminPub || adminPub.hidden)) {
      openPanel(route.mode, { token: route.token || '' });
      return;
    }
    if ((attempt || 0) < 100) setTimeout(function () { waitAndOpen(route, (attempt || 0) + 1); }, 60);
  }

  function boot() {
    ensureEntry();
    observeLoginLayer();
    var panelRoot = panel();
    if (panelRoot) {
      panelRoot.addEventListener('keydown', function (event) {
        if (panelRoot.hidden || !state.publicOpen) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          var closeBtn = panelRoot.querySelector('[data-pa-close]');
          if (closeBtn) closeBtn.click();
          else hidePanel(true, true);
          return;
        }
        if (event.key !== 'Tab') return;
        var nodes = Array.prototype.slice.call(panelRoot.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')).filter(function (el) { return !el.hidden && el.getClientRects().length > 0; });
        if (!nodes.length) return;
        var first = nodes[0], last = nodes[nodes.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      });
    }
    updateEntryLabel();
    var entry = byId('btn-public-auth-open');
    if (entry) {
      entry.addEventListener('click', function (event) {
        event.preventDefault();
        openPanel(state.signedIn ? 'account' : 'login');
      });
    }
    if (isAdminAuthRoute()) return;
    var route = readPublicRoute();
    if (!route || route.mode === 'login') {
      state.sessionPromise = restoreSession().then(function () {
        state.sessionPromise = null;
      });
    }
    if (route) waitAndOpen(route, 0);
  }

  async function restoreSession() {
    try {
      var me = await api('/me');
      applySessionPayload(me);
      return state.signedIn;
    } catch (error) {
      if (error && error.status === 401) clearSessionState();
      return false;
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
