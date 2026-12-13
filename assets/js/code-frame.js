/* 文章页代码框：复制；信息边框保持；主题切换在文章页只读。 */
(function () {
  'use strict';
  function copyText(text, btn) {
    var done = function () { if (btn) { var old = btn.textContent; btn.textContent = '已复制'; btn.classList.add('is-copied'); setTimeout(function(){ btn.textContent = old || '复制'; btn.classList.remove('is-copied'); }, 1400); } };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallback(text, done); });
    } else fallback(text, done);
  }
  function fallback(text, done) {
    try {
      var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta); done();
    } catch (e) {}
  }
  function init(frame) {
    if (frame.dataset.copyReady) return;
    frame.dataset.copyReady = '1';
    var btn = frame.querySelector('.tm-code-copy-btn');
    var body = frame.querySelector('.tm-code-body');
    if (!btn || !body) return;
    btn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      copyText(body.innerText || body.textContent || '', btn);
    });
  }
  function boot() { Array.prototype.forEach.call(document.querySelectorAll('.tm-code-frame'), init); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.initCodeFrames = boot;
})();
