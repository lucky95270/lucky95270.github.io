/* 文章内 3D 场景 / 数字孪生交互查看器
 * 将编辑器保存的 .tm-scene3d[data-scene3d] 增强为可旋转、缩放、全屏、点击查看对象数据的动态场景。
 * 无 JS 时保留 div 内的 fallback 图片，不影响文章阅读。 */
(function () {
  'use strict';
  if (!window.MGScene3D) return;
  var reduceMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function safeParse(raw) {
    if (!raw || raw.length > 260000) return null;
    try {
      var data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return null;
      return window.MGScene3D.normalizeScene(data);
    } catch (e) { return null; }
  }
  function enhance(box) {
    if (!box || box.getAttribute('data-scene3d-ready') === '1') return;
    var raw = box.getAttribute('data-scene3d') || '';
    var scene = safeParse(raw);
    if (!scene) return;
    box.setAttribute('data-scene3d-ready', '1');
    box.classList.add('is-enhanced');
    var fallback = box.querySelector('img');
    if (fallback) { fallback.classList.add('scene3d-fallback-img'); fallback.setAttribute('aria-hidden', 'true'); }

    var shell = el('div', 'scene3d-shell'); shell.setAttribute('data-scene3d-theme', scene.theme);
    var top = el('div', 'scene3d-overlay-head');
    var titleWrap = el('div', 'scene3d-title-wrap');
    titleWrap.appendChild(el('strong', '', scene.title));
    if (scene.subtitle) titleWrap.appendChild(el('small', '', scene.subtitle));
    top.appendChild(titleWrap);
    var topActions = el('div', 'scene3d-top-actions');
    var fsBtn = el('button', 'scene3d-mini-btn', '全屏查看'); fsBtn.type = 'button'; fsBtn.setAttribute('aria-pressed', 'false');
    topActions.appendChild(fsBtn);
    top.appendChild(topActions);
    shell.appendChild(top);

    var viewport = el('div', 'scene3d-viewport');
    var canvas = document.createElement('canvas'); canvas.width = 960; canvas.height = 540;
    canvas.className = 'scene3d-canvas'; canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', scene.title + ' 3D 场景，可拖动旋转、滚轮或按钮缩放，点击对象查看数据');
    viewport.appendChild(canvas);
    var info = el('div', 'scene3d-info'); info.hidden = true; info.setAttribute('role', 'status'); info.setAttribute('aria-live', 'polite');
    viewport.appendChild(info);
    // 场景数据面板（统计 / 仪器 / 任务），使用 details 可在移动端折叠。
    var dataPanel = document.createElement('details'); dataPanel.className = 'scene3d-data-panel';
    var summary = document.createElement('summary', '', '数据与任务面板');
    dataPanel.appendChild(summary);
    var panelBody = el('div', 'scene3d-panel-body');
    if (scene.stats.length) {
      var stats = el('div', 'scene3d-stat-grid');
      scene.stats.forEach(function (s) { var item = el('div', 'scene3d-stat'); var lab = el('span', '', s.label); var val = el('b', '', s.value); if (s.status) { val.style.color = window.MGScene3D.STATUS_COLORS[s.status] || ''; } item.appendChild(lab); item.appendChild(val); stats.appendChild(item); });
      panelBody.appendChild(stats);
    }
    if (scene.instruments.length) {
      panelBody.appendChild(el('div', 'scene3d-panel-title', '仪器与设备'));
      var ins = el('div', 'scene3d-chip-grid');
      scene.instruments.forEach(function (x) { var chip = el('span', 'scene3d-chip'); var dot = el('i', 'scene3d-dot'); if (x.status) dot.style.background = window.MGScene3D.STATUS_COLORS[x.status] || '#38bdf8'; chip.appendChild(dot); chip.appendChild(document.createTextNode(x.name + (x.value ? ' · ' + x.value : ''))); ins.appendChild(chip); });
      panelBody.appendChild(ins);
    }
    if (scene.tasks.length) {
      panelBody.appendChild(el('div', 'scene3d-panel-title', '任务与进度'));
      var taskList = el('div', 'scene3d-task-list');
      scene.tasks.forEach(function (t) {
        var row = el('div', 'scene3d-task');
        var head = el('div', 'scene3d-task-head');
        head.appendChild(el('span', '', t.name));
        var meta = el('small', '', [t.status, t.owner].filter(Boolean).join(' · '));
        head.appendChild(meta);
        row.appendChild(head);
        var bar = el('div', 'scene3d-progress'); var fill = el('i'); fill.style.width = Math.max(0, Math.min(100, Number(t.progress) || 0)) + '%'; bar.appendChild(fill); row.appendChild(bar);
        taskList.appendChild(row);
      });
      panelBody.appendChild(taskList);
    }
    dataPanel.appendChild(panelBody);
    viewport.appendChild(dataPanel);
    shell.appendChild(viewport);

    var controls = el('div', 'scene3d-controls');
    var zoomOut = el('button', 'scene3d-mini-btn', '−'); zoomOut.type = 'button'; zoomOut.setAttribute('aria-label', '缩小场景');
    var zoomRange = document.createElement('input'); zoomRange.type = 'range'; zoomRange.min = '0.5'; zoomRange.max = '2.4'; zoomRange.step = '0.05'; zoomRange.value = '1'; zoomRange.setAttribute('aria-label', '场景缩放');
    var zoomLabel = el('output', 'scene3d-zoom-label', '100%');
    var zoomIn = el('button', 'scene3d-mini-btn', '＋'); zoomIn.type = 'button'; zoomIn.setAttribute('aria-label', '放大场景');
    var resetBtn = el('button', 'scene3d-mini-btn', '重置视角'); resetBtn.type = 'button';
    var labelBtn = el('button', 'scene3d-mini-btn', '隐藏标注'); labelBtn.type = 'button'; labelBtn.setAttribute('aria-pressed', 'true');
    controls.appendChild(zoomOut); controls.appendChild(zoomRange); controls.appendChild(zoomLabel); controls.appendChild(zoomIn);
    controls.appendChild(resetBtn); controls.appendChild(labelBtn);
    var hint = el('span', 'scene3d-hint', '拖动旋转 · 滚轮缩放 · 点击对象查看数据');
    controls.appendChild(hint);
    shell.appendChild(controls);
    box.appendChild(shell);

    var camera = window.MGScene3D.defaultCamera(scene);
    var selectedId = '';
    var showLabels = true;
    var dragging = false, dragX = 0, dragY = 0, dragMoved = false;
    var startedAt = performance.now();
    function fitCanvas() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var rect = canvas.getBoundingClientRect();
      var cssW = rect.width || 960;
      var tw = Math.min(2560, Math.max(960, Math.round(cssW * dpr)));
      var th = Math.round(tw * 9 / 16);
      if (canvas.width !== tw || canvas.height !== th) { canvas.width = tw; canvas.height = th; }
    }
    function draw(time) {
      fitCanvas();
      window.MGScene3D.render(canvas, scene, camera, time, { selectedId: selectedId, showLabels: showLabels });
    }
    function setZoom(z) {
      camera.zoom = Math.max(0.5, Math.min(2.4, Number(z) || 1));
      zoomRange.value = String(camera.zoom);
      zoomLabel.textContent = Math.round(camera.zoom * 100) + '%';
    }
    function showInfo(o) {
      info.innerHTML = '';
      if (!o) { info.hidden = true; return; }
      info.hidden = false;
      var head = el('div', 'scene3d-info-head');
      head.appendChild(el('strong', '', o.name));
      var status = el('span', 'scene3d-info-status', window.MGScene3D.STATUS_LABELS[o.status] || (o.status || ''));
      if (o.status) status.style.color = window.MGScene3D.STATUS_COLORS[o.status] || '';
      head.appendChild(status);
      var close = el('button', 'scene3d-info-close', '×'); close.type = 'button'; close.setAttribute('aria-label', '关闭对象信息'); close.addEventListener('click', function () { selectedId = ''; info.hidden = true; draw(performance.now()); });
      head.appendChild(close);
      info.appendChild(head);
      if (o.description) info.appendChild(el('p', 'scene3d-info-desc', o.description));
      var metrics = o.metrics && typeof o.metrics === 'object' ? Object.keys(o.metrics) : [];
      if (metrics.length) {
        var grid = el('div', 'scene3d-info-metrics');
        metrics.forEach(function (k) { var item = el('div'); item.appendChild(el('span', '', k)); item.appendChild(el('b', '', String(o.metrics[k]))); grid.appendChild(item); });
        info.appendChild(grid);
      }
      var extra = el('small', 'scene3d-info-type', (o.model && window.MGScene3D.MODEL_LABELS && window.MGScene3D.MODEL_LABELS[o.model]) || window.MGScene3D.TYPE_LABELS[o.type] || o.type);
      info.appendChild(extra);
    }
    function pickAt(ev) {
      var rect = canvas.getBoundingClientRect();
      var x = (ev.clientX - rect.left) / rect.width * canvas.width;
      var y = (ev.clientY - rect.top) / rect.height * canvas.height;
      var obj = window.MGScene3D.pick(scene, camera, canvas, x, y, performance.now() - startedAt, showLabels);
      selectedId = obj ? obj.id : '';
      showInfo(obj || null);
      draw(performance.now());
    }
    canvas.addEventListener('pointerdown', function (ev) {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      dragging = true; dragMoved = false; dragX = ev.clientX; dragY = ev.clientY;
      try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
    });
    canvas.addEventListener('pointermove', function (ev) {
      if (!dragging) return;
      var dx = ev.clientX - dragX, dy = ev.clientY - dragY;
      if (Math.abs(dx) + Math.abs(dy) > 3) dragMoved = true;
      dragX = ev.clientX; dragY = ev.clientY;
      camera.rotY += dx * 0.008;
      camera.rotX = Math.max(0.08, Math.min(1.35, camera.rotX + dy * 0.006));
      draw(performance.now());
    });
    function endDrag(ev) {
      if (!dragging) return;
      dragging = false;
      try { if (ev && canvas.hasPointerCapture(ev.pointerId)) canvas.releasePointerCapture(ev.pointerId); } catch (e) {}
    }
    canvas.addEventListener('pointerup', function (ev) { var moved = dragMoved; endDrag(ev); if (!moved) pickAt(ev); });
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('wheel', function (ev) { ev.preventDefault(); setZoom(camera.zoom * (ev.deltaY < 0 ? 1.08 : 0.92)); draw(performance.now()); }, { passive: false });
    canvas.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); camera.rotY -= 0.08; draw(performance.now()); }
      else if (ev.key === 'ArrowRight') { ev.preventDefault(); camera.rotY += 0.08; draw(performance.now()); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); camera.rotX = Math.max(0.08, camera.rotX - 0.06); draw(performance.now()); }
      else if (ev.key === 'ArrowDown') { ev.preventDefault(); camera.rotX = Math.min(1.35, camera.rotX + 0.06); draw(performance.now()); }
      else if (ev.key === '+' || ev.key === '=') { ev.preventDefault(); setZoom(camera.zoom * 1.1); draw(performance.now()); }
      else if (ev.key === '-' || ev.key === '_') { ev.preventDefault(); setZoom(camera.zoom * 0.9); draw(performance.now()); }
      else if (ev.key === 'Escape' && shell.classList.contains('is-fullscreen')) { toggleFullscreen(false); }
    });
    zoomOut.addEventListener('click', function () { setZoom(camera.zoom - 0.12); draw(performance.now()); });
    zoomIn.addEventListener('click', function () { setZoom(camera.zoom + 0.12); draw(performance.now()); });
    zoomRange.addEventListener('input', function () { setZoom(zoomRange.value); draw(performance.now()); });
    resetBtn.addEventListener('click', function () { camera.rotX = scene.camera.rotX; camera.rotY = scene.camera.rotY; camera.panX = 0; camera.panY = 0; camera.zoom = 1; setZoom(1); selectedId = ''; info.hidden = true; draw(performance.now()); });
    labelBtn.addEventListener('click', function () { showLabels = !showLabels; labelBtn.setAttribute('aria-pressed', String(showLabels)); labelBtn.textContent = showLabels ? '隐藏标注' : '显示标注'; draw(performance.now()); });
    function toggleFullscreen(on) {
      var isOn = on === undefined ? !shell.classList.contains('is-fullscreen') : !!on;
      shell.classList.toggle('is-fullscreen', isOn);
      fsBtn.setAttribute('aria-pressed', String(isOn));
      fsBtn.textContent = isOn ? '退出全屏' : '全屏查看';
      document.body.classList.toggle('scene3d-fullscreen-open', isOn);
      if (isOn) canvas.focus(); else fsBtn.focus();
    }
    fsBtn.addEventListener('click', function () { toggleFullscreen(); });
    function onKey(ev) { if (ev.key === 'Escape' && shell.classList.contains('is-fullscreen')) { ev.preventDefault(); toggleFullscreen(false); } }
    document.addEventListener('keydown', onKey);
    // 动态渲染：低帧率合并，尊重减少动态偏好与页面可见性。
    var last = 0, raf = 0;
    function tick(ts) {
      raf = 0;
      if (document.hidden || !scene.animated || (reduceMq && reduceMq.matches)) return;
      if (ts - last >= 100) { last = ts; draw(startedAt + (ts - startedAt)); }
      raf = requestAnimationFrame(tick);
    }
    draw(startedAt);
    if (scene.animated && !(reduceMq && reduceMq.matches)) raf = requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && scene.animated && !(reduceMq && reduceMq.matches) && !raf) { last = 0; raf = requestAnimationFrame(tick); }
    });
    if (window.IntersectionObserver) {
      try {
        var io = new IntersectionObserver(function (entries) {
          entries.forEach(function (en) { if (!en.isIntersecting) { if (raf) { cancelAnimationFrame(raf); raf = 0; } } else if (!raf && scene.animated && !(reduceMq && reduceMq.matches) && !document.hidden) { last = 0; raf = requestAnimationFrame(tick); } });
        }, { threshold: 0 });
        io.observe(box);
      } catch (e) {}
    }
  }
  function init(root) {
    var scope = root && root.querySelectorAll ? root : document;
    var boxes = [];
    if (scope.matches && scope.matches('.tm-scene3d[data-scene3d]')) boxes.push(scope);
    Array.prototype.forEach.call(scope.querySelectorAll ? scope.querySelectorAll('.tm-scene3d[data-scene3d]') : [], function (b) { boxes.push(b); });
    boxes.forEach(enhance);
  }
  window.MGScene3DViewer = { init: init };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { init(document.querySelector('.post-content') || document.body); });
  else init(document.querySelector('.post-content') || document.body);
})();
