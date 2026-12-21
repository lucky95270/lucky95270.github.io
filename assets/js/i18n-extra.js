/* 站点 · 界面文案补充：按语言按需加载（assets/i18n/<lang>.json）
   基础文案在 i18n.js；首屏只加载当前语言，切换语言时再按需加载对应语言。 */
(function () {
  'use strict';
  var D = window.MG_I18N || (window.MG_I18N = {});
  var base = window.MG_I18N_EXTRA_BASE || '/assets/i18n/';
  var loaded = {};
  var pending = {};
  // 把已内联加载的语言键也视为已加载：决策树/侧栏先用 i18n.js 立即渲染，
  // 之后调用 MG_I18N_LOAD(lang) 时不用等一个可能失败的额外请求，避免旧语言/键名闪现或永不更新。
  var mergedFromBase = {};
  function markBase(lang) {
    lang = String(lang || 'zh').toLowerCase();
    if (mergedFromBase[lang] || loaded[lang] || !D[lang]) return false;
    mergedFromBase[lang] = true;
    return true;
  }
  load.get = function (lang) {
    lang = String(lang || 'zh').toLowerCase();
    return (loaded[lang] || D[lang] || {});
  };
  function load(lang) {
    lang = String(lang || 'zh').toLowerCase();
    if (loaded[lang]) return Promise.resolve(D[lang] || {});
    if (typeof D[lang] === 'object' && D[lang] && Object.keys(D[lang]).length > 0) {
      // 基础 i18n 已提供该语言；先返回并尝试补充 JSON（失败也不影响界面）
      markBase(lang);
      if (pending[lang]) return Promise.resolve(D[lang]);
      var done = Promise.resolve(D[lang]);
      var url = base.replace(/\/?$/, '/') + encodeURIComponent(lang) + '.json';
      var extraCtrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var extraTimer = extraCtrl ? setTimeout(function () { try { extraCtrl.abort(); } catch (e) {} }, 2800) : null;
      var extraOpts = { cache: 'no-cache' };
      if (extraCtrl) extraOpts.signal = extraCtrl.signal;
      var extra = fetch(url, extraOpts).then(function (r) { return r.ok ? r.json() : {}; }).then(function (data) {
        if (extraTimer) clearTimeout(extraTimer);
        Object.keys(data || {}).forEach(function (k) { if (D[lang][k] === undefined) D[lang][k] = data[k]; });
        loaded[lang] = true;
        delete pending[lang];
        try { window.dispatchEvent(new CustomEvent('mg-i18n-extra', { detail: { lang: lang } })); } catch (e) {}
        return D[lang];
      }).catch(function () {
        if (extraTimer) clearTimeout(extraTimer);
        delete pending[lang];
        return D[lang];
      });
      pending[lang] = extra;
      return done;
    }
    if (pending[lang]) return pending[lang];
    var url = base.replace(/\/?$/, '/') + encodeURIComponent(lang) + '.json';
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 2800) : null;
    var opts = { cache: 'no-cache' };
    if (ctrl) opts.signal = ctrl.signal;
    var p = fetch(url, opts).then(function (r) {
      return r.ok ? r.json() : {};
    }).then(function (data) {
      if (timer) clearTimeout(timer);
      if (!D[lang]) D[lang] = {};
      Object.keys(data || {}).forEach(function (k) {
        if (D[lang][k] === undefined) D[lang][k] = data[k];
      });
      loaded[lang] = true;
      return D[lang];
    }).catch(function () {
      if (timer) clearTimeout(timer);
      delete pending[lang];
      return D[lang] || {};
    });
    pending[lang] = p;
    return p;
  }
  window.MG_I18N_LOAD = load;
  window.MG_I18N_EXTRA_LOADED = loaded;
  window.MG_I18N_READY = load(document.documentElement.getAttribute('data-lang') || 'zh');
})();
