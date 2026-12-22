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
    var zoomRange = document.createElement('input'); zoomRange.type = 'range'; zoomRange.min = '0.5'; zoomRange.max = '6'; zoomRange.step = '0.05'; zoomRange.value = '1'; zoomRange.setAttribute('aria-label', '场景缩放');
    var zoomLabel = el('output', 'scene3d-zoom-label', '100%');
    var zoomIn = el('button', 'scene3d-mini-btn', '＋'); zoomIn.type = 'button'; zoomIn.setAttribute('aria-label', '放大场景');
    var resetBtn = el('button', 'scene3d-mini-btn', '重置视角'); resetBtn.type = 'button';
    var viewSel = document.createElement('select'); viewSel.className = 'scene3d-mini-select'; viewSel.setAttribute('aria-label', '视角预设');
    [['default', '默认视角'], ['iso', '等距视角'], ['front', '正面'], ['top', '俯视'], ['side', '侧面'], ['back', '背面']].forEach(function (v) { var op = document.createElement('option'); op.value = v[0]; op.textContent = v[1]; viewSel.appendChild(op); });
    var deviceNav = document.createElement('select'); deviceNav.className = 'scene3d-mini-select scene3d-device-nav'; deviceNav.setAttribute('aria-label', '设备导航');
    var ph = document.createElement('option'); ph.value = ''; ph.textContent = '设备导航…'; deviceNav.appendChild(ph);
    (scene.objects || []).forEach(function (o) { if (o.type === 'path') return; var op = document.createElement('option'); op.value = o.id; op.textContent = o.name; deviceNav.appendChild(op); });
    var autoBtn = el('button', 'scene3d-mini-btn', '自动旋转'); autoBtn.type = 'button'; autoBtn.setAttribute('aria-pressed', 'false');
    var labelBtn = el('button', 'scene3d-mini-btn', '隐藏标注'); labelBtn.type = 'button'; labelBtn.setAttribute('aria-pressed', 'true');
    controls.appendChild(zoomOut); controls.appendChild(zoomRange); controls.appendChild(zoomLabel); controls.appendChild(zoomIn);
    controls.appendChild(resetBtn); controls.appendChild(viewSel); controls.appendChild(deviceNav); controls.appendChild(autoBtn); controls.appendChild(labelBtn);
    var hint = el('span', 'scene3d-hint', '拖动旋转 · 双指缩放 · 点击设备查看数据 / 双击聚焦');
    controls.appendChild(hint);
    shell.appendChild(controls);
    box.appendChild(shell);

    var camera = window.MGScene3D.defaultCamera(scene);
    var selectedId = '';
    var showLabels = true, autoRotate = false, paused = false;
    var dragging = false, dragX = 0, dragY = 0, dragMoved = false;
    var pointers = new Map(), pinch = null;
    var startedAt = performance.now();
    function fitCanvas() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var rect = canvas.getBoundingClientRect();
      var cssW = rect.width || 960;
      // 至少 1600×900 超采样，桌面 1x 屏也清晰，最高 2560×1440
      var tw = Math.min(2560, Math.max(1600, Math.round(cssW * dpr * 1.5)));
      var th = Math.round(tw * 9 / 16);
      if (canvas.width !== tw || canvas.height !== th) { canvas.width = tw; canvas.height = th; }
    }
    function draw(time) {
      fitCanvas();
      window.MGScene3D.render(canvas, scene, camera, time, { selectedId: selectedId, showLabels: showLabels });
    }
    function setZoom(z) {
      camera.zoom = Math.max(0.5, Math.min(6, Number(z) || 1));
      zoomRange.value = String(camera.zoom);
      zoomLabel.textContent = Math.round(camera.zoom * 100) + '%';
    }
    function focusObject(o) {
      if (!o) return;
      selectedId = o.id; deviceNav.value = o.id;
      camera.target = [Number(o.x) || 0, Number(o.y) || 0, Number(o.z) || 0];
      var size = Math.max(Number(o.w) || 0, Number(o.h) || 0, Number(o.d) || 0, (Number(o.radius) || 0) * 2, 1.6);
      var desired = Math.max(4.5, size * 3.4);
      var z = Math.max(1.15, Math.min(6, (Number(scene.distance) || 32) / desired));
      setZoom(z); showInfo(o); draw(performance.now());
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
      var focus = el('button', 'scene3d-info-focus', '聚焦'); focus.type = 'button'; focus.setAttribute('aria-label', '聚焦该设备'); focus.addEventListener('click', function () { focusObject(o); });
      head.appendChild(focus);
      var close = el('button', 'scene3d-info-close', '×'); close.type = 'button'; close.setAttribute('aria-label', '关闭对象信息'); close.addEventListener('click', function () { selectedId = ''; deviceNav.value = ''; info.hidden = true; draw(performance.now()); });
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
    function canvasPoint(ev) {
      var r = canvas.getBoundingClientRect();
      var scale = Math.min(r.width / canvas.width, r.height / canvas.height) || 1;
      var dw = canvas.width * scale, dh = canvas.height * scale;
      var left = r.left + (r.width - dw) / 2, top = r.top + (r.height - dh) / 2;
      return { x: (ev.clientX - left) / scale, y: (ev.clientY - top) / scale };
    }
    function pickAt(ev, focus) {
      var pt = canvasPoint(ev);
      var obj = window.MGScene3D.pick(scene, camera, canvas, pt.x, pt.y, performance.now() - startedAt, showLabels);
      selectedId = obj ? obj.id : ''; deviceNav.value = obj ? obj.id : '';
      showInfo(obj || null);
      if (focus && obj) { focusObject(obj); return; }
      draw(performance.now());
    }
    canvas.addEventListener('pointerdown', function (ev) {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
      if (pointers.size === 2) {
        var arr = Array.from(pointers.values());
        pinch = { dist: Math.max(10, Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y)), cx: (arr[0].x + arr[1].x) / 2, cy: (arr[0].y + arr[1].y) / 2, zoom: camera.zoom, panX: camera.panX || 0, panY: camera.panY || 0 };
        dragging = false; dragMoved = true; return;
      }
      if (pointers.size === 1) { dragging = true; dragMoved = false; dragX = ev.clientX; dragY = ev.clientY; }
    });
    canvas.addEventListener('pointermove', function (ev) {
      if (pointers.has(ev.pointerId)) pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pointers.size >= 2 && pinch) {
        var arr = Array.from(pointers.values()).slice(0, 2);
        var nd = Math.max(10, Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y));
        var ncx = (arr[0].x + arr[1].x) / 2, ncy = (arr[0].y + arr[1].y) / 2;
        camera.zoom = Math.max(0.5, Math.min(6, pinch.zoom * nd / pinch.dist));
        zoomRange.value = String(camera.zoom); zoomLabel.textContent = Math.round(camera.zoom * 100) + '%';
        camera.panX = pinch.panX - (ncx - pinch.cx) * 1.6; camera.panY = pinch.panY + (ncy - pinch.cy) * 1.6;
        draw(performance.now()); return;
      }
      if (!dragging) return;
      var dx = ev.clientX - dragX, dy = ev.clientY - dragY;
      if (Math.abs(dx) + Math.abs(dy) > 3) dragMoved = true;
      dragX = ev.clientX; dragY = ev.clientY;
      camera.rotY += dx * 0.008;
      camera.rotX = Math.max(0.08, Math.min(1.35, camera.rotX + dy * 0.006));
      draw(performance.now());
    });
    function endDrag(ev, allowClick) {
      pointers.delete(ev.pointerId);
      if (pointers.size < 2) pinch = null;
      try { if (ev && canvas.hasPointerCapture(ev.pointerId)) canvas.releasePointerCapture(ev.pointerId); } catch (e) {}
      if (pointers.size === 0) {
        var wasClick = allowClick && dragging && !dragMoved;
        dragging = false;
        if (wasClick) pickAt(ev, false);
      } else if (pointers.size === 1) {
        var rest = pointers.values().next().value; dragging = true; dragMoved = true; dragX = rest.x; dragY = rest.y;
      }
    }
    canvas.addEventListener('pointerup', function (ev) { endDrag(ev, true); });
    canvas.addEventListener('pointercancel', function (ev) { endDrag(ev, false); });
    canvas.addEventListener('dblclick', function (ev) { ev.preventDefault(); pickAt(ev, true); });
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
    zoomOut.addEventListener('click', function () { setZoom(camera.zoom - 0.15); draw(performance.now()); });
    zoomIn.addEventListener('click', function () { setZoom(camera.zoom + 0.15); draw(performance.now()); });
    zoomRange.addEventListener('input', function () { setZoom(zoomRange.value); draw(performance.now()); });
    resetBtn.addEventListener('click', function () { camera.rotX = scene.camera.rotX; camera.rotY = scene.camera.rotY; camera.panX = 0; camera.panY = 0; camera.zoom = 1; camera.target = null; setZoom(1); selectedId = ''; deviceNav.value = ''; viewSel.value = 'default'; info.hidden = true; draw(performance.now()); });
    var viewPresets = { default: null, iso: { rotX: 0.55, rotY: -0.62 }, front: { rotX: 0.14, rotY: 0 }, top: { rotX: 1.35, rotY: -0.62 }, side: { rotX: 0.35, rotY: Math.PI / 2 }, back: { rotX: 0.42, rotY: 2.42 } };
    viewSel.addEventListener('change', function () {
      var pv = viewPresets[viewSel.value];
      if (!pv) { pv = { rotX: scene.camera.rotX, rotY: scene.camera.rotY }; }
      camera.rotX = pv.rotX; camera.rotY = pv.rotY; camera.panX = 0; camera.panY = 0; camera.target = null; draw(performance.now());
    });
    deviceNav.addEventListener('change', function () {
      var id = deviceNav.value; var obj = (scene.objects || []).filter(function (o) { return o.id === id; })[0];
      if (obj) focusObject(obj); else { selectedId = ''; camera.target = null; showInfo(null); draw(performance.now()); }
    });
    autoBtn.addEventListener('click', function () {
      autoRotate = !autoRotate; autoBtn.setAttribute('aria-pressed', String(autoRotate)); autoBtn.textContent = autoRotate ? '停止旋转' : '自动旋转';
      ensureLoop(); draw(performance.now());
    });
    labelBtn.addEventListener('click', function () { showLabels = !showLabels; labelBtn.setAttribute('aria-pressed', String(showLabels)); labelBtn.textContent = showLabels ? '隐藏标注' : '显示标注'; draw(performance.now()); });
    function toggleFullscreen(on) {
      var isOn = on === undefined ? !shell.classList.contains('is-fullscreen') : !!on;
      shell.classList.toggle('is-fullscreen', isOn);
      fsBtn.setAttribute('aria-pressed', String(isOn));
      fsBtn.textContent = isOn ? '退出全屏' : '全屏查看';
      document.body.classList.toggle('scene3d-fullscreen-open', isOn);
      if (isOn) canvas.focus(); else fsBtn.focus();
      setTimeout(function () { draw(performance.now()); }, 60);
    }
    fsBtn.addEventListener('click', function () { toggleFullscreen(); });
    function onKey(ev) { if (ev.key === 'Escape' && shell.classList.contains('is-fullscreen')) { ev.preventDefault(); toggleFullscreen(false); } }
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', function () { draw(performance.now()); });
    if (window.ResizeObserver) { try { new ResizeObserver(function () { draw(performance.now()); }).observe(viewport); } catch (e) {} }
    // 动态渲染：低帧率合并，尊重减少动态偏好与页面可见性；支持自动旋转。
    var last = 0, raf = 0, inView = true;
    function activeAnim() { return !paused && inView && !document.hidden && ((scene.animated && !(reduceMq && reduceMq.matches)) || autoRotate); }
    function tick(ts) {
      raf = 0;
      if (!activeAnim()) return;
      if (!last) last = ts;
      var dt = ts - last;
      if (dt >= 90) {
        if (autoRotate) camera.rotY += Math.min(0.06, dt / 1000 * 0.32);
        last = ts;
        draw(startedAt + (ts - startedAt));
      }
      raf = requestAnimationFrame(tick);
    }
    function ensureLoop() { if (!raf && activeAnim()) { last = 0; raf = requestAnimationFrame(tick); } }
    draw(startedAt); ensureLoop();
    document.addEventListener('visibilitychange', ensureLoop);
    if (window.IntersectionObserver) {
      try {
        var io = new IntersectionObserver(function (entries) {
          entries.forEach(function (en) { inView = en.isIntersecting; if (!inView) { if (raf) { cancelAnimationFrame(raf); raf = 0; } } else { last = 0; ensureLoop(); } });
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
