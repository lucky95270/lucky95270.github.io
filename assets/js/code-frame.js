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
  function ensureLineGutter(frame) {
    var body = frame.querySelector('pre.tm-code-body');
    if (!body) return null;
    var gutter = frame.querySelector('.tm-code-gutter');
    if (!gutter) {
      gutter = document.createElement('div'); gutter.className = 'tm-code-gutter'; gutter.setAttribute('aria-hidden', 'true');
      frame.insertBefore(gutter, body);
    }
    return { body: body, gutter: gutter };
  }
  function textNodes(root) {
    var out = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false), n;
    while ((n = w.nextNode())) out.push(n); return out;
  }
  function rangeFromOffsets(body, start, end) {
    var nodes = textNodes(body), pos = 0, a = null, b = null;
    for (var i = 0; i < nodes.length; i++) {
      var len = nodes[i].nodeValue.length;
      if (!a && start <= pos + len) a = { node: nodes[i], offset: Math.max(0, start - pos) };
      if (!b && end <= pos + len) { b = { node: nodes[i], offset: Math.max(0, end - pos) }; break; }
      pos += len;
    }
    if (!a) a = { node: body, offset: 0 };
    if (!b) b = { node: body, offset: body.childNodes.length };
    try { var r = document.createRange(); r.setStart(a.node, a.offset); r.setEnd(b.node, b.offset); return r; } catch (e) { return null; }
  }
  function renderLineNumbers(frame) {
    var parts = ensureLineGutter(frame); if (!parts) return;
    var gutter = parts.gutter, body = parts.body;
    if (frame.getAttribute('data-code-line-numbers') === '0') { gutter.hidden = true; frame.classList.remove('has-line-numbers'); return; }
    gutter.hidden = false; frame.classList.add('has-line-numbers');
    var text = (body.innerText != null ? body.innerText : body.textContent || '').replace(/\u00a0/g, ' ');
    var lines = text ? text.split('\n') : [''];
    var starts = [0]; for (var i = 1; i < lines.length; i++) starts.push(starts[i - 1] + lines[i - 1].length + 1);
    var bodyRect = body.getBoundingClientRect();
    var cs = getComputedStyle(body);
    var lh = parseFloat(cs.lineHeight) || 22;
    gutter.style.width = Math.max(2, String(lines.length).length) + 'ch';
    gutter.innerHTML = '';
    var prev = 0;
    lines.forEach(function (ln, i) {
      var top = prev, marker = null;
      try {
        var mr = rangeFromOffsets(body, starts[i], starts[i]);
        if (mr) {
          marker = document.createElement('span');
          marker.style.cssText = 'display:inline-block;width:0;height:0;overflow:hidden;vertical-align:top;';
          mr.insertNode(marker);
          top = marker.getBoundingClientRect().top - bodyRect.top;
          marker.parentNode.removeChild(marker);
        }
      } catch (e) { if (marker && marker.parentNode) marker.parentNode.removeChild(marker); top = i ? prev : 0; }
      if (!isFinite(top) || top < 0) top = i ? prev : 0;
      prev = top + lh;
      var n = document.createElement('span'); n.className = 'tm-code-ln'; n.textContent = String(i + 1); n.style.top = top + 'px'; gutter.appendChild(n);
    });
    gutter.style.height = Math.max(body.offsetHeight, lines.length * lh) + 'px';
    gutter.style.top = body.offsetTop + 'px';
    frame.style.setProperty('--tm-code-gutter-w', Math.max(2, String(lines.length).length) + 'ch');
    body.style.paddingLeft = 'calc(16px + ' + gutter.offsetWidth + 'px)';
  }
  function init(frame) {
    if (frame.dataset.copyReady) return;
    frame.dataset.copyReady = '1';
    renderLineNumbers(frame);
    var btn = frame.querySelector('.tm-code-copy-btn');
    var body = frame.querySelector('.tm-code-body');
    if (!btn || !body) return;
    if (frame.getAttribute('data-code-collapsed') === '1' && !frame.querySelector('.tm-code-expand-btn')) {
      var tools = frame.querySelector('.tm-code-tools');
      var exp = document.createElement('button');
      exp.type = 'button'; exp.className = 'tm-code-expand-btn'; exp.textContent = '展开';
      exp.title = '展开完整代码';
      exp.addEventListener('click', function () {
        frame.removeAttribute('data-code-collapsed');
        exp.remove();
      });
      if (tools) tools.appendChild(exp);
    }
    btn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      copyText(body.innerText || body.textContent || '', btn);
    });
    if (window.ResizeObserver) { try { new ResizeObserver(function () { renderLineNumbers(frame); }).observe(body); } catch (e) {} }
  }
  function boot() {
    Array.prototype.forEach.call(document.querySelectorAll('.tm-code-frame'), init);
    var timer = null;
    window.addEventListener('resize', function () { clearTimeout(timer); timer = setTimeout(function () { Array.prototype.forEach.call(document.querySelectorAll('.tm-code-frame'), renderLineNumbers); }, 150); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { Array.prototype.forEach.call(document.querySelectorAll('.tm-code-frame'), renderLineNumbers); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.addEventListener('mg:code-frames', boot);
  window.initCodeFrames = boot;
})();
