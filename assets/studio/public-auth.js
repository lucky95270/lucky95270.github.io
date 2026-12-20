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
    network_error: '网络异常，请检查连接后重试。'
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
        cache: 'no-store'
      });
    } catch (e) {
      var networkError = new Error('network_error');
      networkError.code = 'network_error';
      throw networkError;
    }
    try {
      var csrf = response.headers.get('X-CSRF-Token') || '';
      if (csrf) state.csrf = csrf;
    } catch (e) {}
    var data = null;
    try { data = await response.json(); } catch (e) {}
    if (!response.ok) {
      var error = new Error((data && data.error) || 'request_failed');
      error.code = (data && data.error) || 'request_failed';
      error.status = response.status;
      error.data = data || {};
      error.retryAfter = Number(response.headers.get('Retry-After') || (data && data.retryAfter) || 0);
      throw error;
    }
    return data || {};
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
      return;
    }
    if (mode === 'account') {
      replacePublicUrl('account');
      await showAccount();
      return;
    }
    if (mode === 'login') {
      if (state.sessionPromise) await state.sessionPromise;
      if (state.signedIn) {
        replacePublicUrl('account');
        await showAccount();
        return;
      }
      replacePublicUrl('login');
      renderLogin(options.notice || '');
      return;
    }
    if (mode !== 'forgot' && mode !== 'register' && mode !== 'login') mode = 'login';
    replacePublicUrl(mode);
    renderMode(mode, options.notice || '');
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
    }
    if (restoreCard && card) card.hidden = false;
    if (clearUrl !== false) clearPublicUrl();
  }

  function panelShell(title, subtitle, body) {
    return '<div class="login-card public-auth-card" aria-label="公开读者账号">' +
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

  function renderAccount(notice) {
    var root = panel();
    if (!root) return;
    clearTurnstileWidgets();
    var user = state.user || {};
    var tenant = state.tenant || {};
    var displayName = user.nickname || user.username || String(user.email || '').split('@')[0] || '公开用户';
    var initial = Array.from(displayName)[0] || '读';
    var tenantLabel = tenant.name ? tenant.name + '（' + (tenant.id || '') + '）' : (user.tenantId || '—');
    var body = (notice ? '<div class="pa-notice" role="status">' + esc(notice) + '</div>' : '') +
      '<div class="pa-account">' +
        '<div class="pa-avatar" aria-hidden="true">' + esc(initial) + '</div>' +
        '<h3>' + esc(displayName) + '</h3>' +
        '<p class="pa-account-email">' + esc(user.email || '') + '</p>' +
        '<dl class="pa-meta">' +
          '<div><dt>账号名</dt><dd>' + esc(user.username || '未设置') + '</dd></div>' +
          '<div><dt>租户</dt><dd>' + esc(tenantLabel) + '</dd></div>' +
          '<div><dt>角色</dt><dd>' + esc(user.roleId || '—') + '</dd></div>' +
          '<div><dt>会话有效期至</dt><dd>' + esc(formatTime(state.expiresAt || (user.session && user.session.expiresAt))) + '</dd></div>' +
        '</dl>' +
        '<div class="pa-actions">' +
          '<button class="btn ghost" type="button" data-pa-refresh>刷新会话</button>' +
          '<button class="btn ghost" type="button" data-pa-switch>切换账号</button>' +
          '<button class="btn ghost pa-danger" type="button" data-pa-logout>退出登录</button>' +
        '</div>' +
        '<p class="pa-note">公开账号会话仅用于读者账号，不会获得 GitHub 仓库或后台管理权限。</p>' +
      '</div>';
    root.innerHTML = panelShell('我的公开账号', '登录状态由 HttpOnly Cookie 保存，页面脚本无法读取会话令牌。', body);
    bindCloseButton();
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
      button.addEventListener('click', function (event) {
        event.preventDefault();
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
    form.querySelectorAll('button, input').forEach(function (node) {
      if (node.tagName === 'BUTTON' || node.tagName === 'INPUT') node.disabled = !!busy;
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
