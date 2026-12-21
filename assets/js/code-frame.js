/* 文章页代码框：复制；信息边框保持；主题切换在文章页只读。 */
(function () {
  'use strict';

  function uiText(key, fallback) {
    try {
      var value = window.MG_UI && window.MG_UI.t ? window.MG_UI.t(key) : '';
      return value && value !== key ? value : fallback;
    } catch (e) { return fallback; }
  }
  function refreshCodeUiLabels() {
    var copyLabel = uiText('code.copy', '复制');
    var copyTitle = uiText('code.copyTitle', '复制代码');
    var copiedLabel = uiText('code.copied', '已复制');
    var expandLabel = uiText('code.expand', '展开');
    var expandTitle = uiText('code.expandTitle', '展开完整代码');
    Array.prototype.forEach.call(document.querySelectorAll('.tm-code-copy-btn'), function (btn) {
      btn.title = copyTitle;
      btn.textContent = btn.classList.contains('is-copied') ? copiedLabel : copyLabel;
    });
    Array.prototype.forEach.call(document.querySelectorAll('.tm-code-expand-btn'), function (btn) {
      btn.textContent = expandLabel; btn.title = expandTitle;
    });
  }
  /* 文章页只读复现 Studio 代码框外观；不修改正文、元数据或任何文章信息。 */
  var CODE_FONTS = {
    mono: 'ui-monospace, "Roboto Mono", "Noto Sans Mono", "SFMono-Regular", Menlo, Consolas, monospace',
    sans: 'ui-sans-serif, system-ui, -apple-system, "Noto Sans SC", sans-serif',
    serif: 'Georgia, "Noto Serif SC", serif',
    dengxian: '"DengXian", "DengXian Light", "Microsoft YaHei", sans-serif',
    'dengxian-light': '"DengXian Light", "DengXian", "Microsoft YaHei", sans-serif',
    simsun: '"SimSun", "Songti SC", "STSong", serif',
    fangsong: '"FangSong", "STFangsong", "FangSong_GB2312", serif',
    fzfangsong: '"FZFangSong-Z02S", "方正仿宋_GB2312", "FangSong", "STFangsong", serif',
    simhei: '"SimHei", "Heiti SC", "STHeiti", sans-serif',
    yahei: '"Microsoft YaHei", "微软雅黑", "Noto Sans SC", sans-serif',
    kaiti: '"KaiTi", "Kaiti SC", "STKaiti", serif',
    'huawei-kaiti': '"Huawei Kaiti", "华为楷体", "KaiTi", "Kaiti SC", serif'
  };
  var STYLE_KEYS = {
    color: 'color', background: 'background', backgroundColor: 'background-color',
    fontFamily: 'font-family', fontSize: 'font-size', fontWeight: 'font-weight',
    fontStyle: 'font-style', textDecorationLine: 'text-decoration-line',
    textDecorationStyle: 'text-decoration-style', textDecorationColor: 'text-decoration-color',
    textDecoration: 'text-decoration', textShadow: 'text-shadow', border: 'border',
    borderRadius: 'border-radius', padding: 'padding',
    webkitTextFillColor: '-webkit-text-fill-color', backgroundClip: 'background-clip',
    webkitBackgroundClip: '-webkit-background-clip'
  };
  function codeFontCss(id) {
    return CODE_FONTS[String(id || 'mono').trim()] || CODE_FONTS.mono;
  }
  function normalizeCodeSize(raw) {
    var s = String(raw || '14').trim();
    return /^[0-9.]+$/.test(s) ? s + 'px' : s;
  }
  function applyDisplayStyles(frame) {
    var font = frame.getAttribute('data-code-font') || 'mono';
    frame.style.setProperty('--tm-code-font', codeFontCss(font));
    frame.style.setProperty('--tm-code-size', normalizeCodeSize(frame.getAttribute('data-code-size')));
    frame.style.setProperty('--tm-code-head-font', codeFontCss(frame.getAttribute('data-code-head-font') || font));
    frame.style.setProperty('--tm-code-head-size', frame.getAttribute('data-code-head-size') || '10.5px');
    [['data-code-head-color', '--tm-code-head-color'],
     ['data-code-head-bg', '--tm-code-head-bg'],
     ['data-code-head-border', '--tm-code-head-border-custom'],
     ['data-code-color', '--tm-code-text'],
     ['data-code-bg', '--tm-code-bg']].forEach(function (pair) {
      var v = frame.getAttribute(pair[0]);
      if (v) frame.style.setProperty(pair[1], v);
      else frame.style.removeProperty(pair[1]);
    });
  }
  function applyInlineStyles(frame) {
    var body = frame.querySelector('pre.tm-code-body');
    if (!body || frame.getAttribute('data-cf-styled') === '1' || body.querySelector('.tm-code-fmt')) return;
    var entries = [];
    try { entries = JSON.parse(frame.getAttribute('data-code-styles') || '[]'); } catch (e) {}
    if (!Array.isArray(entries)) return;
    entries = entries.filter(function (x) { return x && x.style && Array.isArray(x.ranges) && x.ranges.length; });
    if (!entries.length) return;
    var pos = 0;
    textNodes(body).forEach(function (node) {
      var text = node.nodeValue, start = pos, end = pos + text.length;
      pos = end;
      var boundaries = [0, text.length];
      entries.forEach(function (e) {
        e.ranges.forEach(function (r) {
          if (!r || !isFinite(r.start) || !isFinite(r.end)) return;
          var a = Math.max(start, r.start) - start, b = Math.min(end, r.end) - start;
          if (a > 0 && a < text.length) boundaries.push(a);
          if (b > 0 && b < text.length) boundaries.push(b);
        });
      });
      boundaries = boundaries.filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
      if (boundaries.length <= 2 && !entries.some(function (e) { return e.ranges.some(function (r) { return r && r.start <= start && r.end >= end; }); })) return;
      var frag = document.createDocumentFragment();
      for (var i = 0; i < boundaries.length - 1; i++) {
        var a2 = start + boundaries[i], b2 = start + boundaries[i + 1];
        if (b2 <= a2) continue;
        var merged = {};
        entries.forEach(function (e) {
          e.ranges.forEach(function (r) {
            if (r && r.start <= a2 && r.end >= b2) {
              for (var k in e.style) if (Object.prototype.hasOwnProperty.call(e.style, k) && STYLE_KEYS[k]) merged[k] = e.style[k];
            }
          });
        });
        var t = text.slice(boundaries[i], boundaries[i + 1]);
        if (!Object.keys(merged).length) frag.appendChild(document.createTextNode(t));
        else {
          var sp = document.createElement('span');
          sp.className = 'tm-code-fmt';
          Object.keys(merged).forEach(function (k) {
            try { sp.style.setProperty(STYLE_KEYS[k], merged[k]); } catch (e) {}
          });
          sp.textContent = t;
          frag.appendChild(sp);
        }
      }
      node.parentNode.replaceChild(frag, node);
    });
    frame.setAttribute('data-cf-styled', '1');
  }
  function copyText(text, btn) {
    var restore = function (label, copied) {
      if (!btn) return;
      var old = uiText('code.copy', '复制');
      btn.textContent = label; btn.classList.toggle('is-copied', copied);
      clearTimeout(btn._copyResetTimer);
      btn._copyResetTimer = setTimeout(function () { btn.textContent = uiText('code.copy', '复制'); btn.classList.remove('is-copied'); }, 1400);
    };
    var done = function () { restore(uiText('code.copied', '已复制'), true); };
    var failed = function () { restore(uiText('code.copyFailed', '复制失败'), false); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true; fallback(text, done, failed);
      }, 1200);
      var fail = function () {
        if (settled) return;
        settled = true; clearTimeout(timer); fallback(text, done, failed);
      };
      try {
        navigator.clipboard.writeText(text).then(function () {
          if (settled) return;
          settled = true; clearTimeout(timer); done();
        }, fail);
      } catch (e) { fail(); }
    } else fallback(text, done, failed);
  }
  function fallback(text, done, failed) {
    var ta = null;
    try {
      ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, ta.value.length);
      var ok = !!document.execCommand('copy');
      if (ok) done(); else if (failed) failed();
    } catch (e) { if (failed) failed(); }
    finally { if (ta && ta.parentNode) ta.parentNode.removeChild(ta); }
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
  function syncGutterScroll(gutter, body) {
    var inner = gutter.querySelector('.tm-code-ln-inner');
    if (inner) inner.style.transform = 'translateY(' + (-(body.scrollTop || 0)) + 'px)';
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
    if (frame.getAttribute('data-code-line-numbers') === '0') {
      gutter.hidden = true; frame.classList.remove('has-line-numbers');
      frame.style.setProperty('--tm-code-gutter-w', '0px');
      body.style.removeProperty('padding-left');
      return;
    }
    gutter.hidden = false; frame.classList.add('has-line-numbers');
    var text = (body.innerText != null ? body.innerText : body.textContent || '').replace(/\u00a0/g, ' ');
    var lines = text ? text.split('\n') : [''];
    var starts = [0]; for (var i = 1; i < lines.length; i++) starts.push(starts[i - 1] + lines[i - 1].length + 1);
    var bodyRect = body.getBoundingClientRect();
    var cs = getComputedStyle(body);
    var lh = parseFloat(cs.lineHeight) || 22;
    // 行号栏为 border-box：宽度须包含左右 padding（15px）并留余量，否则两位/三位数行号会被裁切。
    var numCh = Math.max(2, String(lines.length).length);
    gutter.style.boxSizing = 'border-box';
    gutter.style.minWidth = '0';
    gutter.style.maxWidth = 'none';
    gutter.style.width = 'calc(' + numCh + 'ch + 18px)';
    gutter.innerHTML = '';
    var inner = document.createElement('div');
    inner.className = 'tm-code-ln-inner';
    inner.style.cssText = 'position:absolute;left:0;top:0;width:100%;';
    gutter.appendChild(inner);
    var prev = 0;
    lines.forEach(function (ln, i) {
      var top = prev, marker = null;
      try {
        var mr = rangeFromOffsets(body, starts[i], starts[i]);
        if (mr) {
          marker = document.createElement('span');
          marker.style.cssText = 'display:inline-block;width:0;height:0;overflow:hidden;vertical-align:top;';
          mr.insertNode(marker);
          // 使用滚动内容坐标：折叠代码框滚动后重新测量时也要保持行号与正文行对齐。
          top = marker.getBoundingClientRect().top - bodyRect.top + (body.scrollTop || 0);
          marker.parentNode.removeChild(marker);
        }
      } catch (e) { if (marker && marker.parentNode) marker.parentNode.removeChild(marker); top = i ? prev : 0; }
      if (!isFinite(top) || top < 0) top = i ? prev : 0;
      prev = top + lh;
      var n = document.createElement('span'); n.className = 'tm-code-ln'; n.textContent = String(i + 1); n.style.top = top + 'px'; inner.appendChild(n);
    });
    // 折叠长代码时 body 自身纵向滚动；行号层只覆盖可视高度，并随 scrollTop 平移。
    var visibleHeight = body.scrollHeight > body.clientHeight + 1 ? body.clientHeight : body.offsetHeight;
    gutter.style.height = Math.max(visibleHeight, body.clientHeight) + 'px';
    gutter.style.top = body.offsetTop + 'px';
    syncGutterScroll(gutter, body);
    var gutterWidth = Math.ceil(gutter.getBoundingClientRect().width) || (numCh * 8 + 18);
    frame.style.setProperty('--tm-code-gutter-w', gutterWidth + 'px');
    body.style.removeProperty('padding-left');
  }
  function init(frame) {
    if (frame.dataset.copyReady) return;
    frame.dataset.copyReady = '1';
    applyDisplayStyles(frame);
    applyInlineStyles(frame);
    renderLineNumbers(frame);
    var btn = frame.querySelector('.tm-code-copy-btn');
    var body = frame.querySelector('.tm-code-body');
    var gutter = frame.querySelector('.tm-code-gutter');
    if (body && gutter) {
      body.addEventListener('scroll', function () { syncGutterScroll(gutter, body); }, { passive: true });
    }
    if (!btn || !body) return;
    btn.textContent = uiText('code.copy', '复制');
    btn.title = uiText('code.copyTitle', '复制代码');
    if (frame.getAttribute('data-code-collapsed') === '1' && !frame.querySelector('.tm-code-expand-btn')) {
      var tools = frame.querySelector('.tm-code-tools');
      var exp = document.createElement('button');
      exp.type = 'button'; exp.className = 'tm-code-expand-btn'; exp.textContent = uiText('code.expand', '展开');
      exp.title = uiText('code.expandTitle', '展开完整代码');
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
  var globalListenersBound = false;
  var resizeTimer = null;
  function bindGlobalListeners() {
    if (globalListenersBound) return;
    globalListenersBound = true;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () { Array.prototype.forEach.call(document.querySelectorAll('.tm-code-frame'), renderLineNumbers); }, 150);
    });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { Array.prototype.forEach.call(document.querySelectorAll('.tm-code-frame'), renderLineNumbers); });
  }
  function boot() {
    bindGlobalListeners();
    Array.prototype.forEach.call(document.querySelectorAll('.tm-code-frame'), init);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.addEventListener('mg:code-frames', boot);
  window.initCodeFrames = boot;

  window.addEventListener('mg-lang', function () {
    refreshCodeUiLabels();
  });
})();
