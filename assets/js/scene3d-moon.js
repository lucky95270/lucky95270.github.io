/* MoonBase Alpha · 太空 → 月球 → 月面基地 → 基地内部 四级数字孪生场景
 * 真实浏览器使用 Three.js WebGL PBR；无头/不支持 WebGL 时使用 Canvas2D 回退。
 */
(function () {
  'use strict';
  var LEVELS = [
    { id: 'space', name: '太空轨道', sub: '近地空间 / 地月系统', desc: '太阳照明、地球与月球轨道全景，点击月球进入地月尺度。' },
    { id: 'moon', name: '月球轨道', sub: '月球全景 / 基地选址', desc: '高分辨率月面纹理、基地标记与地球背景。' },
    { id: 'surface', name: '月面基地', sub: '阿尔法月面基地 / 舱外设施', desc: '居住舱、光伏阵列、通信塔、巡检车与舱外航天员。可拖拽对象并点击居住舱进入内部。' },
    { id: 'interior', name: '基地内部', sub: '主控舱 / 生命保障舱', desc: '主控台、机柜、水培舱、乘员与照明环境；对象可移动，支持参数调节。' }
  ];
  var SURFACE_OBJECTS = [
    { id: 'hab_core', name: '主居住舱', kind: 'habitat', x: 0, z: -2.2, w: 4.4, h: 3.0, color: '#d7dee8', interior: true },
    { id: 'hab_airlock', name: '气闸舱', kind: 'airlock', x: 4.2, z: -0.5, w: 1.8, h: 1.9, color: '#aab6c6', interior: true },
    { id: 'hab_green', name: '生态温室舱', kind: 'habitat', x: -4.8, z: 0.3, w: 2.7, h: 2.2, color: '#9bd6b0' },
    { id: 'solar_1', name: '光伏阵列 A', kind: 'solar', x: -7.2, z: -5.0, w: 3.8, h: 1.8, color: '#2d5fa8' },
    { id: 'solar_2', name: '光伏阵列 B', kind: 'solar', x: -7.2, z: -2.2, w: 3.8, h: 1.8, color: '#2d5fa8' },
    { id: 'comm_tower', name: '深空通信塔', kind: 'comm', x: 6.5, z: -5.4, w: 1.0, h: 6.0, color: '#c9d3df' },
    { id: 'rover_1', name: '月面巡检车', kind: 'rover', x: 2.6, z: 4.2, w: 2.8, h: 1.4, color: '#d6a447' },
    { id: 'cargo_1', name: '补给货舱', kind: 'cargo', x: -2.6, z: 4.4, w: 1.9, h: 1.4, color: '#b8c2ce' },
    { id: 'astronaut_1', name: '舱外航天员 A', kind: 'human', x: 5.7, z: 2.6, w: 0.8, h: 1.8, color: '#f0f3f8' },
    { id: 'astronaut_2', name: '舱外航天员 B', kind: 'human', x: -1.4, z: 2.6, w: 0.8, h: 1.8, color: '#f0f3f8' },
    { id: 'landing_pad', name: '着陆区', kind: 'pad', x: 8.7, z: 4.8, w: 3.4, h: 0.25, color: '#8c98a8' }
  ];
  var INTERIOR_OBJECTS = [
    { id: 'console_main', name: '主控台', kind: 'console', x: 0, z: -3.4, w: 4.4, h: 1.5, color: '#2a78d6' },
    { id: 'rack_life', name: '生命保障机柜', kind: 'rack', x: -4.1, z: -2.6, w: 1.6, h: 3.0, color: '#6b7686' },
    { id: 'rack_power', name: '能源管理机柜', kind: 'rack', x: 4.1, z: -2.6, w: 1.6, h: 3.0, color: '#6b7686' },
    { id: 'hydro_bed', name: '水培种植床', kind: 'hydro', x: -3.5, z: 1.5, w: 2.6, h: 1.0, color: '#58c27d' },
    { id: 'crew_table', name: '乘员餐桌', kind: 'table', x: 2.7, z: 2.2, w: 2.2, h: 1.0, color: '#d8dee8' },
    { id: 'bed_crew', name: '睡眠舱', kind: 'bed', x: 4.2, z: -0.2, w: 1.4, h: 1.2, color: '#8ea0b8' },
    { id: 'astronaut_cmd', name: '值守航天员', kind: 'human', x: -0.6, z: -1.5, w: 0.8, h: 1.8, color: '#f0f3f8' },
    { id: 'astronaut_sci', name: '科研航天员', kind: 'human', x: 2.1, z: 0.4, w: 0.8, h: 1.8, color: '#f0f3f8' }
  ];
  var INTERIOR_ZONES = [
    { id: 'control', name: '主控舱', desc: '飞行控制 / 能源调度 / 值守乘员', x: 0, z: -3.2, color: 0x4fd8ff, objects: ['console_main', 'rack_power', 'astronaut_cmd'] },
    { id: 'life', name: '生态生命保障舱', desc: '水培农业 / 生命保障机柜', x: -3.6, z: 1.8, color: 0x56dc8c, objects: ['rack_life', 'hydro_bed'] },
    { id: 'living', name: '乘员生活舱', desc: '餐饮 / 睡眠 / 科研乘员', x: 3.2, z: 2.2, color: 0xffc76b, objects: ['crew_table', 'bed_crew', 'astronaut_sci'] }
  ];
  function objectZone(id) { var z = INTERIOR_ZONES.filter(function (zz) { return zz.objects.indexOf(id) >= 0; })[0]; return z ? z.id : 'control'; }
  var DEFAULT_PARAMS = { gravity: 1.62, power: 86, oxygen: 94, habitatTemp: 22, interiorLight: 78, quality: 100, sunAngle: 35, sunAzimuth: -35 };
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function mergeState(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var params = Object.assign({}, DEFAULT_PARAMS, raw.params || {});
    var objects = {};
    [].concat(SURFACE_OBJECTS, INTERIOR_OBJECTS).forEach(function (o) {
      var saved = raw.objects && raw.objects[o.id] ? raw.objects[o.id] : {};
      objects[o.id] = {
        x: Number.isFinite(Number(saved.x)) ? Number(saved.x) : o.x,
        z: Number.isFinite(Number(saved.z)) ? Number(saved.z) : o.z,
        rot: Number.isFinite(Number(saved.rot)) ? Number(saved.rot) : 0,
        scale: Number.isFinite(Number(saved.scale)) ? Math.max(0.4, Math.min(2.5, Number(saved.scale))) : 1,
        status: ['online', 'standby', 'warning'].indexOf(saved.status) >= 0 ? saved.status : 'online',
        efficiency: Number.isFinite(Number(saved.efficiency)) ? Math.max(0, Math.min(100, Number(saved.efficiency))) : 88
      };
    });
    return { level: ['space', 'moon', 'surface', 'interior'].indexOf(raw.level) >= 0 ? raw.level : 'surface', zone: INTERIOR_ZONES.some(function (z) { return z.id === raw.zone; }) ? raw.zone : 'control', selectedId: raw.selectedId || '', params: params, objects: objects };
  }
  function statusLabel(st) { return st === 'warning' ? '告警' : (st === 'standby' ? '待机' : '运行中'); }
  function statusColor(st) { return st === 'warning' ? '#ff9a45' : (st === 'standby' ? '#62b8ff' : '#45e59a'); }
  function el(tag, cls, html) { var n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
  function hex(c) { try { return new THREE.Color(c); } catch (e) { return new THREE.Color(0xffffff); } }

  window.MGSceneMoon = {
    mount: function (container, options) {
      options = options || {};
      var state = mergeState(options.state);
      var data = options.data || {};
      var isWebdriver = !!navigator.webdriver && !window.MG_FORCE_WEBGL;
      var allowSoftwareWebgl = false;
      var handle = null;
      var disposeFns = [];
      function emitState() {
        if (typeof options.onStateChange === 'function') {
          try { options.onStateChange(clone(state)); } catch (e) {}
        }
      }
      // ---------------- 公共 DOM 浮层 ----------------
      var root = el('div', 'moon-root');
      root.setAttribute('data-moon-root', '1');
      var canvasHost = el('div', 'moon-canvas-host');
      var hud = el('div', 'moon-hud');
      var crumb = el('div', 'moon-breadcrumb');
      crumb.setAttribute('role', 'tablist');
      crumb.setAttribute('aria-label', '场景尺度导航');
      LEVELS.forEach(function (lv, idx) {
        if (idx) crumb.appendChild(el('span', 'moon-crumb-sep', '›'));
        var b = el('button', 'moon-crumb-btn', lv.name);
        b.type = 'button'; b.setAttribute('data-moon-level', lv.id); b.setAttribute('role', 'tab');
        b.addEventListener('click', function () { stopTour(); setLevel(lv.id); });
        crumb.appendChild(b);
      });
      var levelTitle = el('div', 'moon-level-title');
      var levelSub = el('div', 'moon-level-sub');
      var levelDesc = el('div', 'moon-level-desc');
      var metrics = el('div', 'moon-metrics');
      var alertsEl = el('div', 'moon-alerts'); alertsEl.setAttribute('data-moon-alerts', '1');
      hud.appendChild(el('div', 'moon-brand', '<span class="moon-brand-dot"></span>MOONBASE ALPHA <em>数字孪生</em>'));
      hud.appendChild(crumb);
      hud.appendChild(levelTitle); hud.appendChild(levelSub); hud.appendChild(levelDesc); hud.appendChild(metrics); hud.appendChild(alertsEl);
      hud.appendChild(el('div', 'moon-credits', '纹理：Solar System Scope · CC BY 4.0'));
      var perfBadge = el('div', 'moon-perf', '初始化渲染…'); hud.appendChild(perfBadge);
      var focusViewBtn = el('button', 'moon-btn moon-hud-btn', '专注视图'); focusViewBtn.type = 'button'; focusViewBtn.setAttribute('data-moon-focus-view', '1'); focusViewBtn.setAttribute('aria-pressed', 'false');
      focusViewBtn.addEventListener('click', function () {
        var on = root.classList.toggle('moon-focus-mode'); focusViewBtn.textContent = on ? '退出专注' : '专注视图'; focusViewBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
        pushLog(on ? '进入专注视图' : '退出专注视图');
      });
      var hudActions = el('div', 'moon-hud-actions'); hudActions.appendChild(focusViewBtn); hud.appendChild(hudActions);
      var labelsVisible = true;
      var labelsBtn = el('button', 'moon-btn moon-hud-btn', '隐藏标签'); labelsBtn.type = 'button'; labelsBtn.setAttribute('data-moon-labels', '1'); labelsBtn.setAttribute('aria-pressed', 'true');
      labelsBtn.addEventListener('click', function () {
        labelsVisible = !labelsVisible; labelsBtn.textContent = labelsVisible ? '隐藏标签' : '显示标签'; labelsBtn.setAttribute('aria-pressed', labelsVisible ? 'true' : 'false');
        labelsBtn.classList.toggle('is-on', !labelsVisible);
        if (handle && handle.setLabelsVisible) handle.setLabelsVisible(labelsVisible);
        pushLog(labelsVisible ? '显示对象标签' : '隐藏对象标签');
      });
      hudActions.appendChild(labelsBtn);
      var tourBtn = el('button', 'moon-btn moon-hud-btn', '自动导览'); tourBtn.type = 'button'; tourBtn.setAttribute('data-moon-tour', '1'); tourBtn.setAttribute('aria-pressed', 'false');
      var tourTimer = null, tourIndex = 0;
      function stopTour(quiet) {
        if (tourTimer) { clearInterval(tourTimer); tourTimer = null; tourBtn.textContent = '自动导览'; tourBtn.classList.remove('is-on'); tourBtn.setAttribute('aria-pressed', 'false'); if (!quiet) pushLog('停止自动导览'); }
      }
      tourBtn.addEventListener('click', function () {
        if (tourTimer) { stopTour(); return; }
        tourIndex = Math.max(0, LEVELS.findIndex(function (l) { return l.id === state.level; })) + 1; if (tourIndex >= LEVELS.length) tourIndex = 0;
        tourBtn.textContent = '停止导览'; tourBtn.classList.add('is-on'); tourBtn.setAttribute('aria-pressed', 'true'); pushLog('开启自动导览（每 4 秒切换尺度）');
        setLevel(LEVELS[tourIndex].id);
        tourTimer = setInterval(function () {
          tourIndex = (tourIndex + 1) % LEVELS.length;
          setLevel(LEVELS[tourIndex].id);
        }, 4000);
      });
      hudActions.appendChild(tourBtn);

      var side = el('aside', 'moon-panel');
      side.appendChild(el('div', 'moon-panel-title', '场景检视与参数'));
      var objSelect = el('select', 'moon-select'); objSelect.setAttribute('data-moon-object-select', '1'); objSelect.setAttribute('aria-label', '场景对象选择');
      side.appendChild(el('label', 'moon-label', '场景对象')); side.appendChild(objSelect);
      var objInfo = el('div', 'moon-obj-info');
      var objControls = el('div', 'moon-obj-controls');
      var enterBtn = el('button', 'moon-btn moon-btn-accent', '进入基地内部 →'); enterBtn.type = 'button'; enterBtn.setAttribute('data-moon-enter', '1');
      side.appendChild(objInfo); side.appendChild(objControls); side.appendChild(enterBtn);
      side.appendChild(el('div', 'moon-divider'));
      side.appendChild(el('div', 'moon-panel-subtitle', '基地运行参数'));
      var paramsBox = el('div', 'moon-params');
      var paramDefs = [
        ['gravity', '月面重力', 0.5, 5, 0.01, 'm/s²'],
        ['power', '能源输出', 0, 100, 1, '%'],
        ['oxygen', '舱内氧浓度', 0, 100, 1, '%'],
        ['habitatTemp', '舱内温度', -40, 50, 1, '℃'],
        ['interiorLight', '内部照明', 0, 100, 1, '%'],
        ['quality', '渲染清晰度', 50, 200, 5, '%'],
        ['sunAngle', '太阳高度角', -80, 180, 1, '°'],
        ['sunAzimuth', '太阳方位角', -180, 180, 1, '°']
      ];
      var paramInputs = {};
      paramDefs.forEach(function (pd) {
        var wrap = el('label', 'moon-slider-row');
        wrap.innerHTML = '<span>' + pd[1] + '</span><input type="range" data-moon-param="' + pd[0] + '" min="' + pd[2] + '" max="' + pd[3] + '" step="' + pd[4] + '" aria-label="' + pd[1] + '"><output data-moon-out="' + pd[0] + '"></output>';
        var inp = wrap.querySelector('input'); paramInputs[pd[0]] = inp;
        inp.addEventListener('input', function () {
          state.params[pd[0]] = Number(inp.value);
          applyParams(); refreshHud(); emitState();
        });
        inp.addEventListener('change', function () {
          var out = wrap.querySelector('output'); pushLog('调整参数：' + pd[1] + ' = ' + (out ? out.textContent : inp.value));
        });
        paramsBox.appendChild(wrap);
      });
      side.appendChild(paramsBox);
      var presetDefs = [
        { id: 'nominal', name: '标准运行', params: { gravity: 1.62, power: 86, oxygen: 94, habitatTemp: 22, interiorLight: 78, quality: 100, sunAngle: 35, sunAzimuth: -35 } },
        { id: 'eco', name: '节能模式', params: { power: 60, oxygen: 88, habitatTemp: 19, interiorLight: 52 } },
        { id: 'emergency', name: '应急模式', params: { power: 25, oxygen: 50, habitatTemp: 5, interiorLight: 25 } }
      ];
      var presetsBox = el('div', 'moon-presets');
      presetDefs.forEach(function (pd) {
        var pb = el('button', 'moon-preset-btn', pd.name); pb.type = 'button'; pb.setAttribute('data-moon-preset', pd.id);
        pb.addEventListener('click', function () {
          state.params = Object.assign({}, DEFAULT_PARAMS, pd.params);
          Object.keys(paramInputs).forEach(function (k) { paramInputs[k].value = state.params[k]; });
          applyParams(); refreshHud(); emitState(); pushLog('应用运行预设：' + pd.name);
        });
        presetsBox.appendChild(pb);
      });
      side.appendChild(presetsBox);
      var sideActions = el('div', 'moon-panel-actions');
      var resetBtn = el('button', 'moon-btn', '重置移动'); resetBtn.type = 'button';
      resetBtn.addEventListener('click', function () {
        var defs = state.level === 'interior' ? INTERIOR_OBJECTS : SURFACE_OBJECTS;
        defs.forEach(function (o) { state.objects[o.id] = { x: o.x, z: o.z, rot: 0, scale: 1 }; });
        applyObjectTransforms(); renderControls(); emitState(); pushLog('重置当前尺度对象位置');
      });
      var resetAllBtn = el('button', 'moon-btn', '恢复默认参数'); resetAllBtn.type = 'button';
      resetAllBtn.addEventListener('click', function () {
        state.params = clone(DEFAULT_PARAMS);
        Object.keys(paramInputs).forEach(function (k) { paramInputs[k].value = state.params[k]; });
        applyParams(); refreshHud(); emitState(); pushLog('恢复全部默认参数');
      });
      var fullBtn = el('button', 'moon-btn', '全屏'); fullBtn.type = 'button'; fullBtn.setAttribute('data-moon-fullscreen', '1'); fullBtn.setAttribute('aria-pressed', 'false');
      var pseudoFullscreen = false;
      function updateFullscreenUi() {
        var active = !!(document.fullscreenElement === root || root.classList.contains('moon-pseudo-fullscreen'));
        fullBtn.textContent = active ? '退出全屏' : '全屏';
        fullBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
        fullBtn.classList.toggle('is-on', active);
      }
      function enterPseudoFullscreen() {
        pseudoFullscreen = true; root.classList.add('moon-pseudo-fullscreen'); document.body.classList.add('moon-pseudo-fullscreen-lock'); updateFullscreenUi(); pushLog('已进入全屏视图（兼容模式）');
      }
      function exitPseudoFullscreen() {
        pseudoFullscreen = false; root.classList.remove('moon-pseudo-fullscreen'); document.body.classList.remove('moon-pseudo-fullscreen-lock'); updateFullscreenUi(); pushLog('已退出全屏视图');
      }
      function onFullscreenChange() { updateFullscreenUi(); if (document.fullscreenElement === root) pushLog('已进入全屏视图'); else if (!pseudoFullscreen) pushLog('已退出全屏视图'); }
      function onFullscreenKey(ev) { if (ev.key === 'Escape' && root.classList.contains('moon-pseudo-fullscreen')) exitPseudoFullscreen(); }
      document.addEventListener('fullscreenchange', onFullscreenChange);
      document.addEventListener('keydown', onFullscreenKey);
      disposeFns.push(function () { document.removeEventListener('fullscreenchange', onFullscreenChange); document.removeEventListener('keydown', onFullscreenKey); root.classList.remove('moon-pseudo-fullscreen'); document.body.classList.remove('moon-pseudo-fullscreen-lock'); try { if (document.fullscreenElement === root && document.exitFullscreen) document.exitFullscreen(); } catch (e) {} });
      fullBtn.addEventListener('click', function () {
        if (document.fullscreenElement === root) { try { var ep = document.exitFullscreen && document.exitFullscreen(); if (ep && ep.catch) ep.catch(function () {}); } catch (e) {} return; }
        if (root.classList.contains('moon-pseudo-fullscreen')) { exitPseudoFullscreen(); return; }
        var fsPromise = null;
        try { if (root.requestFullscreen) fsPromise = root.requestFullscreen(); else { enterPseudoFullscreen(); return; } } catch (e) { enterPseudoFullscreen(); return; }
        if (fsPromise && fsPromise.then) {
          fsPromise.then(function () { updateFullscreenUi(); }).catch(function () { enterPseudoFullscreen(); });
        } else if (!root.requestFullscreen) enterPseudoFullscreen();
      });
      var focusBtn = el('button', 'moon-btn', '对焦所选'); focusBtn.type = 'button'; focusBtn.setAttribute('data-moon-focus', '1');
      focusBtn.addEventListener('click', function () {
        if (handle && handle.focusSelected) handle.focusSelected();
        else if (state.selectedId) { refreshSelection(); }
        pushLog('对焦所选对象');
      });
      var shotBtn = el('button', 'moon-btn', '保存截图'); shotBtn.type = 'button'; shotBtn.setAttribute('data-moon-shot', '1');
      shotBtn.addEventListener('click', function () { try { if (handle && handle.screenshot) handle.screenshot(); pushLog('保存场景截图'); } catch (e) {} });
      var walkBtn = el('button', 'moon-btn', '舱内漫游'); walkBtn.type = 'button'; walkBtn.setAttribute('data-moon-walk', '1'); walkBtn.title = 'WebGL 模式下在基地内部使用 WASD 移动，Shift 加速';
      var orbitBtn = el('button', 'moon-btn', '自动环绕'); orbitBtn.type = 'button'; orbitBtn.setAttribute('data-moon-orbit', '1'); orbitBtn.title = 'WebGL 模式下自动缓慢环绕当前场景';
      var walkMode = false, autoOrbit = false, measuring = false, measureFirst = '', gridVisible = false, inspectIndex = 0;
      function setWalkUi(on) {
        walkMode = !!on; root.classList.toggle('moon-walking', walkMode);
        walkBtn.textContent = walkMode ? '退出漫游' : '舱内漫游'; walkBtn.classList.toggle('is-on', walkMode);
        if (handle && handle.setWalkMode) handle.setWalkMode(walkMode);
        hint.textContent = walkMode ? '漫游中：W/A/S/D 移动 · Shift 加速 · 拖动转向 · 再次点击「退出漫游」' : '拖动旋转 · 滚轮/双指缩放 · 右键/Shift 拖动平移 · 点击对象选中 · 拖拽移动 · 清晰度≥150% 自动加载 8K 原画质';
      }
      walkBtn.addEventListener('click', function () {
        if (!handle || handle.engine !== 'three-webgl') { pushLog('舱内漫游仅在 WebGL 模式可用'); return; }
        stopTour(true);
        if (state.level !== 'interior') setLevel('interior');
        setWalkUi(!walkMode); pushLog(walkMode ? '开启舱内漫游（W/A/S/D 移动，Shift 加速）' : '退出舱内漫游');
      });
      orbitBtn.addEventListener('click', function () {
        if (!handle || handle.engine !== 'three-webgl') { pushLog('自动环绕仅在 WebGL 模式可用'); return; }
        autoOrbit = !autoOrbit; if (handle.setAutoRotate) handle.setAutoRotate(autoOrbit);
        orbitBtn.textContent = autoOrbit ? '停止环绕' : '自动环绕'; orbitBtn.classList.toggle('is-on', autoOrbit); pushLog(autoOrbit ? '开启自动环绕' : '停止自动环绕');
      });
      var exportCfgBtn = el('button', 'moon-btn', '导出配置'); exportCfgBtn.type = 'button'; exportCfgBtn.setAttribute('data-moon-export', '1');
      exportCfgBtn.addEventListener('click', function () {
        try {
          var camPayload = null; if (handle && handle.getCamera) { try { var cc = handle.getCamera(); camPayload = { yaw: cc.yaw, pitch: cc.pitch, dist: cc.dist, target: { x: cc.target.x, y: cc.target.y, z: cc.target.z } }; } catch (e) {} } var payload = { version: 1, exportedAt: new Date().toISOString(), site: 'moonbase-alpha', level: state.level, zone: state.zone, params: clone(state.params), objects: clone(state.objects), camera: camPayload };
          var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }); var url = URL.createObjectURL(blob);
          var a = document.createElement('a'); a.href = url; a.download = 'moonbase-twin-config-' + Date.now() + '.json'; document.body.appendChild(a); a.click();
          setTimeout(function () { try { URL.revokeObjectURL(url); a.remove(); } catch (e) {} }, 1200); pushLog('导出当前孪生配置 JSON');
        } catch (e) {}
      });
      var resetViewBtn = el('button', 'moon-btn', '重置视角'); resetViewBtn.type = 'button'; resetViewBtn.setAttribute('data-moon-view-reset', '1');
      resetViewBtn.addEventListener('click', function () { if (handle && handle.resetView) handle.resetView(); pushLog('重置当前尺度视角'); });
      var importInput = el('input'); importInput.type = 'file'; importInput.accept = '.json,application/json'; importInput.hidden = true; importInput.style.display = 'none'; importInput.setAttribute('data-moon-import-input', '1');
      var inspectBtn = el('button', 'moon-btn', '巡检告警'); inspectBtn.type = 'button'; inspectBtn.setAttribute('data-moon-inspect-alerts', '1');
      inspectBtn.addEventListener('click', function () {
        var defs = currentDefs(); var bad = defs.filter(function (o) { var st = state.objects[o.id]; return st && (st.status === 'warning' || Number(st.efficiency) < 60); });
        if (!bad.length) { pushLog('当前尺度没有告警或低效率对象'); return; }
        if (inspectIndex >= bad.length) inspectIndex = 0;
        var target = bad[inspectIndex % bad.length]; inspectIndex++;
        if (state.level === 'interior') { var zid = objectZone(target.id); if (zid && zid !== state.zone) setInteriorZone(zid); }
        selectObject(target.id);
        var st = state.objects[target.id];
        pushLog('巡检告警对象：' + target.name + '（' + statusLabel(st.status) + '，效率 ' + Math.round(st.efficiency) + '%）');
      });
      var repairBtn = el('button', 'moon-btn', '修复告警'); repairBtn.type = 'button'; repairBtn.setAttribute('data-moon-repair-alerts', '1');
      repairBtn.addEventListener('click', function () {
        var defs = currentDefs(); var fixed = 0;
        defs.forEach(function (o) { var st = state.objects[o.id]; if (!st) return; if (st.status === 'warning' || Number(st.efficiency) < 60) { st.status = 'online'; if (Number(st.efficiency) < 60) st.efficiency = 88; fixed++; } });
        if (!fixed) { pushLog('当前尺度没有需要修复的告警对象'); return; }
        applyObjectTransforms(); refreshHud(); renderControls(); emitState(); pushLog('已修复告警对象 ' + fixed + ' 个');
      });
      var retryWebglBtn = el('button', 'moon-btn', '重试 WebGL'); retryWebglBtn.type = 'button'; retryWebglBtn.setAttribute('data-moon-retry-webgl', '1'); retryWebglBtn.hidden = true;
      retryWebglBtn.addEventListener('click', function () {
        if (retryWebglBtn.disabled) return; retryWebglBtn.disabled = true;
        try {
          var prev = handle; allowSoftwareWebgl = true; var three = initThree();
          if (prev && prev.dispose) prev.dispose();
          handle = three; root.classList.remove('moon-fallback'); retryWebglBtn.hidden = true; if (fitBtn) fitBtn.hidden = true; root.classList.remove('moon-contain'); canvasContainMode = false;
          if (walkBtn) walkBtn.disabled = false; if (orbitBtn) orbitBtn.disabled = false;
          if (handle.setLabelsVisible) handle.setLabelsVisible(labelsVisible);
          if (handle.setGridVisible) handle.setGridVisible(gridVisible);
          if (handle.setAutoRotate) handle.setAutoRotate(autoOrbit);
          refreshHud(); renderControls(); emitState(); pushLog('已切换到 WebGL 渲染');
        } catch (e) {
          container.querySelectorAll('.moon-webgl-canvas').forEach(function (c) { if (c.parentNode) c.parentNode.removeChild(c); });
          pushLog('WebGL 仍不可用，继续使用高清 Canvas 2D');
        } finally { retryWebglBtn.disabled = false; }
      });
      var fitBtn = el('button', 'moon-btn', '适应画面'); fitBtn.type = 'button'; fitBtn.setAttribute('data-moon-fit', '1'); fitBtn.setAttribute('aria-pressed', 'false'); fitBtn.hidden = true;
      var canvasContainMode = false;
      fitBtn.addEventListener('click', function () {
        if (!handle || handle.engine !== 'canvas2d') return;
        canvasContainMode = !canvasContainMode;
        root.classList.toggle('moon-contain', canvasContainMode);
        if (handle.setFitMode) handle.setFitMode(canvasContainMode);
        fitBtn.textContent = canvasContainMode ? '覆盖画面' : '适应画面';
        fitBtn.setAttribute('aria-pressed', canvasContainMode ? 'true' : 'false');
        fitBtn.classList.toggle('is-on', canvasContainMode);
        pushLog(canvasContainMode ? 'Canvas 切换为适应画面（完整 16:9）' : 'Canvas 切换为覆盖画面');
      });
      var measureBtn = el('button', 'moon-btn', '测距模式'); measureBtn.type = 'button'; measureBtn.setAttribute('data-moon-measure', '1');
      measureBtn.addEventListener('click', function () {
        measuring = !measuring; measureFirst = ''; measureBtn.textContent = measuring ? '退出测距' : '测距模式'; measureBtn.classList.toggle('is-on', measuring);
        pushLog(measuring ? '测距模式：依次选择两个对象' : '退出测距模式');
      });
      var topViewBtn = el('button', 'moon-btn', '俯视全景'); topViewBtn.type = 'button'; topViewBtn.setAttribute('data-moon-top-view', '1');
      topViewBtn.addEventListener('click', function () {
        if (!handle || handle.engine !== 'three-webgl' || !handle.setCamera) { pushLog('俯视全景仅在 WebGL 模式可用'); return; }
        stopTour(true);
        if (state.level !== 'surface' && state.level !== 'interior') setLevel('surface');
        handle.setCamera({ yaw: 0, pitch: 1.18, dist: state.level === 'interior' ? 11 : 24, target: { x: 0, y: state.level === 'interior' ? 0.6 : 0.2, z: 0 } });
        pushLog('切换俯视全景视角');
      });
      var gridBtn = el('button', 'moon-btn', '显示网格'); gridBtn.type = 'button'; gridBtn.setAttribute('data-moon-grid', '1');
      gridBtn.addEventListener('click', function () {
        gridVisible = !gridVisible; if (handle && handle.setGridVisible) handle.setGridVisible(gridVisible);
        gridBtn.textContent = gridVisible ? '隐藏网格' : '显示网格'; gridBtn.classList.toggle('is-on', gridVisible); pushLog(gridVisible ? '显示场景网格' : '隐藏场景网格');
      });
      var allResetBtn = el('button', 'moon-btn', '全部复位'); allResetBtn.type = 'button'; allResetBtn.setAttribute('data-moon-reset-all-objs', '1');
      allResetBtn.addEventListener('click', function () {
        var defs = state.level === 'interior' ? INTERIOR_OBJECTS : SURFACE_OBJECTS;
        defs.forEach(function (o) { state.objects[o.id] = { x: o.x, z: o.z, rot: 0, scale: 1, status: 'online', efficiency: 88 }; });
        applyObjectTransforms(); renderControls(); refreshHud(); emitState(); pushLog('全部对象恢复初始位置与状态');
      });
      var importBtn = el('button', 'moon-btn', '导入配置'); importBtn.type = 'button'; importBtn.setAttribute('data-moon-import', '1');
      importBtn.addEventListener('click', function () { importInput.value = ''; importInput.click(); });
      importInput.addEventListener('change', function () {
        var file = importInput.files && importInput.files[0]; if (!file) return;
        file.text().then(function (txt) {
          var raw; try { raw = JSON.parse(txt); } catch (e) { pushLog('导入配置失败：JSON 格式错误'); importInput.value = ''; return; }
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { pushLog('导入配置失败：配置根节点必须为对象'); importInput.value = ''; return; }
          try { applyImportedState(raw); pushLog('导入配置成功：' + levelDef(state.level).name + ' / ' + state.zone); }
          catch (e) { pushLog('导入配置失败：字段内容无效'); }
          importInput.value = '';
        }).catch(function () { pushLog('导入配置失败：无法读取文件'); importInput.value = ''; });
      });
      sideActions.appendChild(focusBtn); sideActions.appendChild(shotBtn); sideActions.appendChild(retryWebglBtn); sideActions.appendChild(fitBtn); sideActions.appendChild(walkBtn); sideActions.appendChild(orbitBtn); sideActions.appendChild(inspectBtn); sideActions.appendChild(repairBtn); sideActions.appendChild(measureBtn); sideActions.appendChild(topViewBtn); sideActions.appendChild(gridBtn); sideActions.appendChild(allResetBtn); sideActions.appendChild(exportCfgBtn); sideActions.appendChild(importBtn); sideActions.appendChild(resetViewBtn); sideActions.appendChild(resetBtn); sideActions.appendChild(resetAllBtn);
      hudActions.appendChild(fullBtn);
      side.appendChild(importInput);
      side.appendChild(sideActions);
      var hint = el('div', 'moon-hint', '拖动旋转 · 滚轮/双指缩放 · 右键/Shift 拖动平移 · 点击对象选中 · 拖拽移动 · 清晰度≥150% 自动加载 8K 原画质');
      var logPanel = el('div', 'moon-log'); logPanel.setAttribute('aria-live', 'polite');
      logPanel.appendChild(el('div', 'moon-log-title', '操作记录'));
      var logList = el('div', 'moon-log-list'); logPanel.appendChild(logList);
      function pushLog(text) {
        try {
          var d = new Date(); var t = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0');
          var row = el('div', 'moon-log-row', '<span>' + t + '</span> ' + String(text)); logList.insertBefore(row, logList.firstChild);
          while (logList.children.length > 6) logList.removeChild(logList.lastChild);
        } catch (e) {}
      }
      var zoneBar = el('div', 'moon-zones');
      zoneBar.setAttribute('role', 'tablist'); zoneBar.setAttribute('aria-label', '基地内部舱室分区'); zoneBar.hidden = true;
      INTERIOR_ZONES.forEach(function (z) {
        var zb = el('button', 'moon-zone-btn', z.name);
        zb.type = 'button'; zb.setAttribute('data-moon-zone', z.id); zb.title = z.desc;
        zb.addEventListener('click', function () { stopTour(); setInteriorZone(z.id); });
        zoneBar.appendChild(zb);
      });
      var walkPad = el('div', 'moon-walk-pad'); walkPad.setAttribute('aria-label', '漫游方向控制');
      [['w', '↑', '前进'], ['a', '←', '左移'], ['s', '↓', '后退'], ['d', '→', '右移'], ['shift', '加速', '加速移动']].forEach(function (wd) {
        var wb = el('button', 'moon-walk-btn', wd[1]); wb.type = 'button'; wb.setAttribute('data-moon-walk-dir', wd[0]); wb.setAttribute('aria-label', wd[2]); wb.title = wd[2];
        var down = function (ev) { ev.preventDefault(); if (!walkMode) return; try { wb.setPointerCapture(ev.pointerId); } catch (e) {} if (handle && handle.setWalkKey) handle.setWalkKey(wd[0], true); };
        var up = function () { if (handle && handle.setWalkKey) handle.setWalkKey(wd[0], false); };
        wb.addEventListener('pointerdown', down);
        ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture'].forEach(function (evn) { wb.addEventListener(evn, up); });
        walkPad.appendChild(wb);
      });
      root.appendChild(walkPad);
      root.appendChild(canvasHost); root.appendChild(hud); root.appendChild(zoneBar); root.appendChild(side); root.appendChild(hint); root.appendChild(logPanel);
      container.innerHTML = ''; container.appendChild(root);

      function levelDef(id) { return LEVELS.filter(function (l) { return l.id === id; })[0] || LEVELS[2]; }
      function setInteriorZone(id) {
        if (!INTERIOR_ZONES.some(function (z) { return z.id === id; })) return;
        state.zone = id;
        if (state.level !== 'interior') { state.level = 'interior'; state.selectedId = ''; }
        if (handle) { if (handle.setLevel) handle.setLevel('interior'); if (handle.setInteriorZone) handle.setInteriorZone(id); }
        var zdef = INTERIOR_ZONES.filter(function (z) { return z.id === id; })[0];
        pushLog('进入舱室：' + (zdef ? zdef.name : id));
        refreshHud(); renderControls(); emitState();
      }
      function selectedStatusControls(o) {
        // 在 objControls 内追加运行状态与效率控件（由 renderControls 调用）
      }
      function applyImportedState(raw) {
        var next = mergeState(raw);
        var ranges = { gravity: [0.5, 5], power: [0, 100], oxygen: [0, 100], habitatTemp: [-40, 50], interiorLight: [0, 100], quality: [50, 200], sunAngle: [-80, 180], sunAzimuth: [-180, 180] };
        Object.keys(ranges).forEach(function (k) { var v = Number(next.params[k]); next.params[k] = Number.isFinite(v) ? Math.max(ranges[k][0], Math.min(ranges[k][1], v)) : DEFAULT_PARAMS[k]; });
        [].concat(SURFACE_OBJECTS, INTERIOR_OBJECTS).forEach(function (o) {
          var ob = next.objects[o.id];
          ob.x = Math.max(-12, Math.min(12, ob.x)); ob.z = Math.max(-10, Math.min(10, ob.z)); ob.rot = Math.max(-180, Math.min(180, ob.rot));
        });
        state.params = next.params; state.objects = next.objects; state.zone = next.zone; state.selectedId = '';
        Object.keys(paramInputs).forEach(function (k) { if (paramInputs[k]) paramInputs[k].value = state.params[k]; });
        if (next.level === 'interior') setInteriorZone(next.zone); else setLevel(next.level);
        if (raw.camera && typeof raw.camera === 'object' && handle && handle.setCamera) {
          try { handle.setCamera(raw.camera); } catch (e) {}
        }
        applyParams(); refreshHud(); renderControls(); applyObjectTransforms(); if (handle && handle.refreshSelection) handle.refreshSelection(); emitState();
      }
      function currentDefs() { return state.level === 'interior' ? INTERIOR_OBJECTS : (state.level === 'surface' ? SURFACE_OBJECTS : []); }
      function selectedDef() { return [].concat(SURFACE_OBJECTS, INTERIOR_OBJECTS).filter(function (o) { return o.id === state.selectedId; })[0] || null; }
      function isInteriorSelected() { var o = selectedDef(); return !!(o && o.interior); }
      function applyParams() {}
      function applyObjectTransforms() {}
      function setLevel(id) {
        if (['space', 'moon', 'surface', 'interior'].indexOf(id) < 0) return;
        state.level = id;
        if (!currentDefs().some(function (o) { return o.id === state.selectedId; })) state.selectedId = '';
        if (id !== 'interior' && walkMode) setWalkUi(false);
        if (measuring) { measuring = false; measureFirst = ''; if (measureBtn) { measureBtn.textContent = '测距模式'; measureBtn.classList.remove('is-on'); } }
        if (handle && handle.setLevel) handle.setLevel(id);
        pushLog('切换尺度：' + levelDef(id).name);
        refreshHud(); renderControls(); emitState();
      }
      function refreshHud() {
        var ld = levelDef(state.level);
        root.setAttribute('data-moon-level', state.level);
        levelTitle.textContent = ld.name; levelSub.textContent = ld.sub; levelDesc.textContent = ld.desc;
        Array.prototype.forEach.call(crumb.querySelectorAll('[data-moon-level]'), function (b) {
          var active = b.getAttribute('data-moon-level') === state.level;
          b.classList.toggle('active', active); b.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        var p = state.params;
        var devCount = data.assets ? data.assets.length : 0; var siteCount = data.sites ? data.sites.length : 0;
        metrics.innerHTML = '<div><b>' + Number(p.gravity).toFixed(2) + '</b><span>重力 m/s²</span></div><div><b>' + Math.round(p.power) + '%</b><span>能源</span></div><div><b>' + Math.round(p.oxygen) + '%</b><span>氧浓度</span></div><div><b>' + Math.round(p.habitatTemp) + '℃</b><span>舱温</span></div><div><b>' + Math.round(p.interiorLight) + '%</b><span>照明</span></div><div><b>' + devCount + '</b><span>联动设备</span></div>';
        Object.keys(paramInputs).forEach(function (k) {
          if (document.activeElement !== paramInputs[k]) paramInputs[k].value = p[k];
          var out = root.querySelector('[data-moon-out="' + k + '"]'); if (out) out.textContent = Number(p[k]).toFixed(k === 'gravity' ? 2 : 0) + (k === 'gravity' ? ' m/s²' : (k === 'habitatTemp' ? ' ℃' : ((k === 'sunAngle' || k === 'sunAzimuth') ? '°' : '%')));
        });
        enterBtn.textContent = state.level === 'interior' ? '← 返回月面基地' : (state.level === 'surface' ? '进入基地内部 →' : '前往月面基地 →');
        enterBtn.style.display = 'inline-flex';
        zoneBar.hidden = state.level !== 'interior';
        Array.prototype.forEach.call(zoneBar.querySelectorAll('[data-moon-zone]'), function (b) { var active = b.getAttribute('data-moon-zone') === state.zone; b.classList.toggle('active', active); b.setAttribute('aria-selected', active ? 'true' : 'false'); });
        if (state.level === 'interior') { var zdef = INTERIOR_ZONES.filter(function (z) { return z.id === state.zone; })[0]; if (zdef) levelSub.textContent = ld.sub + ' · ' + zdef.name + '（' + zdef.desc + '）'; }
        var alerts = [];
        if (Number(p.oxygen) < 60) alerts.push(['danger', '氧浓度低 ' + Math.round(p.oxygen) + '%']);
        if (Number(p.power) < 25) alerts.push(['warn', '能源不足 ' + Math.round(p.power) + '%']);
        if (Number(p.habitatTemp) < -20) alerts.push(['warn', '舱温过低 ' + Math.round(p.habitatTemp) + '℃']);
        if (Number(p.habitatTemp) > 40) alerts.push(['danger', '舱温过高 ' + Math.round(p.habitatTemp) + '℃']);
        var allAlertDefs = [].concat(SURFACE_OBJECTS, INTERIOR_OBJECTS); var warnObjCount = 0, lowEffCount = 0;
        allAlertDefs.forEach(function (o) { var st = state.objects[o.id]; if (!st) return; if (st.status === 'warning') warnObjCount++; else if (Number(st.efficiency) < 60) lowEffCount++; });
        if (warnObjCount) alerts.push(['danger', '设备告警 ' + warnObjCount + ' 个']);
        if (lowEffCount) alerts.push(['warn', '低效设备 ' + lowEffCount + ' 个']);
        alertsEl.innerHTML = alerts.length ? alerts.map(function (a) { return '<span class="moon-alert moon-alert-' + a[0] + '">' + a[1] + '</span>'; }).join('') : '<span class="moon-alert moon-alert-ok">系统状态正常</span>';
        var sel = selectedDef();
        objInfo.innerHTML = sel ? '<b>' + sel.name + '</b><span>类型：' + kindName(sel.kind) + (sel.interior ? ' · 可进入内部' : '') + ' · 状态：' + statusLabel(state.objects[sel.id].status) + ' · 效率 ' + Math.round(state.objects[sel.id].efficiency) + '%</span>' : '<span class="moon-muted">未选中对象。可从上方列表选择，或直接点击 3D 场景对象。</span>';
        var showControls = !!sel;
        objControls.style.display = showControls ? 'grid' : 'none';
        if (showControls) {
          var o = state.objects[sel.id];
          [['x', 'X 位置', -12, 12, 0.1], ['z', 'Z 位置', -10, 10, 0.1], ['rot', '旋转', -180, 180, 1], ['scale', '缩放', 0.4, 2.5, 0.05]].forEach(function (d) {
            var inp = objControls.querySelector('[data-moon-obj="' + d[0] + '"]'); if (inp && document.activeElement !== inp) inp.value = Number(o[d[0]]).toFixed(d[0] === 'scale' ? 2 : (d[0] === 'rot' ? 0 : 1));
          });
        }
      }
      function kindName(k) { return ({ habitat: '居住舱', airlock: '气闸舱', solar: '光伏阵列', comm: '通信设施', rover: '月面车辆', cargo: '仓储货舱', human: '航天员', pad: '着陆设施', console: '主控设备', rack: '保障机柜', hydro: '生态农业', table: '生活设施', bed: '睡眠设施' })[k] || k; }
      function populateSelect() {
        var defs = currentDefs(); objSelect.innerHTML = '<option value="">— 选择场景对象 —</option>' + defs.map(function (o) { return '<option value="' + o.id + '">' + o.name + '</option>'; }).join('');
        if (currentDefs().some(function (o) { return o.id === state.selectedId; })) objSelect.value = state.selectedId; else objSelect.value = '';
      }
      function renderControls() {
        populateSelect();
        objControls.innerHTML = '';
        [['x', 'X 位置', -12, 12, 0.1], ['z', 'Z 位置', -10, 10, 0.1], ['rot', '旋转°', -180, 180, 1], ['scale', '缩放', 0.4, 2.5, 0.05]].forEach(function (d) {
          var row = el('label', 'moon-obj-row');
          row.innerHTML = '<span>' + d[1] + '</span><input type="range" data-moon-obj="' + d[0] + '" min="' + d[2] + '" max="' + d[3] + '" step="' + d[4] + '"><output data-moon-obj-out="' + d[0] + '"></output>';
          var inp = row.querySelector('input');
          inp.addEventListener('input', function () {
            var o = selectedDef(); if (!o) return;
            state.objects[o.id][d[0]] = Number(inp.value);
            applyObjectTransforms(); updateObjOut(d[0]); refreshSelection(); emitState();
          });
          objControls.appendChild(row);
        });
        var quickRow = el('div', 'moon-status-quick');
        [['online', '运行'], ['standby', '待机'], ['warning', '告警']].forEach(function (qs) {
          var qb = el('button', 'moon-chip', qs[1]); qb.type = 'button'; qb.setAttribute('data-moon-quick-status', qs[0]);
          qb.addEventListener('click', function () { var o = selectedDef(); if (!o) return; state.objects[o.id].status = qs[0]; applyObjectTransforms(); refreshHud(); refreshSelection(); emitState(); pushLog('对象状态：' + o.name + ' → ' + qs[1]); });
          quickRow.appendChild(qb);
        });
        objControls.appendChild(quickRow);
        var statRow = el('label', 'moon-obj-row moon-obj-status-row');
        statRow.innerHTML = '<span>运行状态</span><select class="moon-select moon-mini-select" data-moon-obj-status><option value="online">运行中</option><option value="standby">待机</option><option value="warning">告警</option></select>';
        var statSel = statRow.querySelector('select');
        statSel.addEventListener('change', function () { var o = selectedDef(); if (!o) return; state.objects[o.id].status = statSel.value; applyObjectTransforms(); refreshHud(); emitState(); });
        objControls.appendChild(statRow);
        var effRow = el('label', 'moon-obj-row');
        effRow.innerHTML = '<span>运行效率</span><input type="range" data-moon-obj="efficiency" min="0" max="100" step="1"><output data-moon-obj-out="efficiency"></output>';
        var effInp = effRow.querySelector('input');
        effInp.addEventListener('input', function () { var o = selectedDef(); if (!o) return; state.objects[o.id].efficiency = Number(effInp.value); applyObjectTransforms(); updateObjOut('efficiency'); refreshHud(); emitState(); });
        objControls.appendChild(effRow);
        var objResetBtn = el('button', 'moon-btn', '恢复该对象默认'); objResetBtn.type = 'button'; objResetBtn.setAttribute('data-moon-obj-reset', '1');
        objResetBtn.addEventListener('click', function () {
          var o = selectedDef(); if (!o) return;
          state.objects[o.id] = { x: o.x, z: o.z, rot: 0, scale: 1, status: 'online', efficiency: 88 };
          applyObjectTransforms(); refreshHud(); refreshSelection(); emitState(); pushLog('恢复对象默认：' + o.name);
        });
        objControls.appendChild(objResetBtn);
        refreshHud(); refreshSelection();
      }
      function updateObjOut(k) {
        var sel = selectedDef(); if (!sel) return; var o = state.objects[sel.id]; var out = objControls.querySelector('[data-moon-obj-out="' + k + '"]');
        if (out) out.textContent = k === 'rot' ? Math.round(o[k]) + '°' : (k === 'scale' ? Number(o[k]).toFixed(2) + '×' : (k === 'efficiency' ? Math.round(o[k]) + '%' : Number(o[k]).toFixed(1)));
      }
      function refreshSelection() {
        var sel = selectedDef(); if (!sel) return;
        var o = state.objects[sel.id];
        objSelect.value = sel.id;
        ['x', 'z', 'rot', 'scale', 'efficiency'].forEach(function (k) { var inp = objControls.querySelector('[data-moon-obj="' + k + '"]'); if (inp) inp.value = o[k]; updateObjOut(k); });
        var stSel = objControls.querySelector('[data-moon-obj-status]'); if (stSel) stSel.value = o.status || 'online';
        Array.prototype.forEach.call(objControls.querySelectorAll('[data-moon-quick-status]'), function (b) { b.classList.toggle('active', b.getAttribute('data-moon-quick-status') === (o.status || 'online')); });
      }
      function selectObject(id) {
        var prev = state.selectedId;
        if (!id) { state.selectedId = ''; }
        else if (currentDefs().some(function (o) { return o.id === id; })) { state.selectedId = id; }
        refreshHud(); refreshSelection();
        if (handle && handle.refreshSelection) handle.refreshSelection();
        if (state.selectedId !== prev) {
          if (state.selectedId) { var sd = selectedDef(); pushLog('选中对象：' + (sd ? sd.name : state.selectedId)); }
          else if (prev) pushLog('取消选择对象');
        }
        if (measuring && state.selectedId) {
          if (!measureFirst) {
            measureFirst = state.selectedId; var m1 = selectedDef(); pushLog('测距起点：' + (m1 ? m1.name : measureFirst) + '，请选择终点对象');
          } else if (measureFirst !== state.selectedId) {
            var ma = state.objects[measureFirst], mb = state.objects[state.selectedId];
            var allObjDefs = [].concat(SURFACE_OBJECTS, INTERIOR_OBJECTS);
            var da = allObjDefs.filter(function (o) { return o.id === measureFirst; })[0]; var db2 = selectedDef();
            if (ma && mb) {
              var distM = Math.hypot(Number(mb.x || 0) - Number(ma.x || 0), Number(mb.z || 0) - Number(ma.z || 0));
              pushLog('测距结果：' + (da ? da.name : measureFirst) + ' ↔ ' + (db2 ? db2.name : state.selectedId) + ' = ' + distM.toFixed(2) + ' m');
            }
            measureFirst = ''; measuring = false; measureBtn.textContent = '测距模式'; measureBtn.classList.remove('is-on');
          }
        }
        emitState();
      }
      objSelect.addEventListener('change', function () { selectObject(objSelect.value); });
      enterBtn.addEventListener('click', function () {
        if (state.level === 'surface') setLevel('interior');
        else if (state.level === 'interior') setLevel('surface');
        else setLevel('surface');
      });

      function initThree() {
        if (typeof THREE === 'undefined') throw new Error('Three.js 未加载');
        var renderer;
        try {
          renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
        } catch (createErr) { throw new Error('WebGL 上下文不可用'); }
        renderer.setPixelRatio(Math.min(3, Math.min(window.devicePixelRatio || 1, 2) * Math.max(0.5, state.params.quality / 100)));
        renderer.outputEncoding = THREE.sRGBEncoding;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.12;
        var glInfoExt = renderer.getContext().getExtension('WEBGL_debug_renderer_info');
        var gpuRenderer = glInfoExt ? String(renderer.getContext().getParameter(glInfoExt.UNMASKED_RENDERER_WEBGL) || '') : '';
        var softwareGpu = /swiftshader|llvmpipe|software/i.test(gpuRenderer);
        if (softwareGpu && !window.MG_FORCE_WEBGL && !allowSoftwareWebgl) {
          try { renderer.dispose(); } catch (e) {}
          try { if (renderer.forceContextLoss) renderer.forceContextLoss(); } catch (e) {}
          throw new Error('检测到软件 WebGL 渲染器，使用高清 Canvas 2D');
        }
        renderer.shadowMap.enabled = !softwareGpu; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.domElement.className = 'moon-webgl-canvas';
        renderer.domElement.setAttribute('aria-label', '月面基地多尺度三维数字孪生场景');
        canvasHost.appendChild(renderer.domElement);
        var scene = new THREE.Scene(); scene.background = new THREE.Color(0x02040b);
        var camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.05, 400);
        var texLoaderAniso = renderer.capabilities.getMaxAnisotropy();
        var disposables = [];
        function addDisposable(x) { if (x) disposables.push(x); return x; }
        function makeRadialTexture(inner, outer, size) {
          var c = document.createElement('canvas'); c.width = c.height = size || 128; var ctx = c.getContext('2d');
          var g = ctx.createRadialGradient(c.width / 2, c.height / 2, 0, c.width / 2, c.height / 2, c.width / 2);
          g.addColorStop(0, inner); g.addColorStop(0.4, inner); g.addColorStop(1, outer);
          ctx.fillStyle = g; ctx.fillRect(0, 0, c.width, c.height);
          var t = new THREE.CanvasTexture(c); t.needsUpdate = true; addDisposable(t); return t;
        }
        function makeMoonTexture(size) {
          size = size || 1024; var c = document.createElement('canvas'); c.width = c.height = size; var ctx = c.getContext('2d');
          var g = ctx.createLinearGradient(0, 0, size, size); g.addColorStop(0, '#838892'); g.addColorStop(0.5, '#6c717a'); g.addColorStop(1, '#8f939b');
          ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
          var seed = 9271; function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
          for (var i = 0; i < 420; i++) {
            var x = rnd() * size, y = rnd() * size, r = (0.004 + rnd() * 0.035) * size;
            var gg = ctx.createRadialGradient(x - r * 0.15, y - r * 0.2, r * 0.1, x, y, r);
            var lum = 48 + Math.floor(rnd() * 55);
            gg.addColorStop(0, 'rgba(' + (lum + 35) + ',' + (lum + 36) + ',' + (lum + 42) + ',.55)');
            gg.addColorStop(0.62, 'rgba(' + lum + ',' + (lum + 2) + ',' + (lum + 7) + ',.45)');
            gg.addColorStop(0.82, 'rgba(' + (lum + 75) + ',' + (lum + 76) + ',' + (lum + 82) + ',.36)');
            gg.addColorStop(1, 'rgba(40,43,50,0)');
            ctx.fillStyle = gg; ctx.beginPath(); ctx.ellipse(x, y, r, r * (0.72 + rnd() * 0.28), 0, 0, Math.PI * 2); ctx.fill();
          }
          for (var j = 0; j < 18000; j++) {
            var px = rnd() * size, py = rnd() * size, a = rnd() * 0.1;
            ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,' + a + ')' : 'rgba(0,0,0,' + a + ')';
            ctx.fillRect(px, py, 1 + rnd() * 1.4, 1 + rnd() * 1.4);
          }
          var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = Math.min(16, texLoaderAniso); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; addDisposable(t); return t;
        }
        function makeEarthTexture(size) {
          size = size || 1024; var c = document.createElement('canvas'); c.width = size; c.height = size / 2; var ctx = c.getContext('2d');
          var g = ctx.createLinearGradient(0, 0, 0, c.height); g.addColorStop(0, '#0b2a6b'); g.addColorStop(0.5, '#1255a8'); g.addColorStop(1, '#0a2459');
          ctx.fillStyle = g; ctx.fillRect(0, 0, c.width, c.height);
          var seed = 3317; function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
          for (var i = 0; i < 90; i++) {
            var x = rnd() * size, y = c.height * (0.16 + rnd() * 0.68), r = 18 + rnd() * 80;
            ctx.fillStyle = rnd() > 0.45 ? 'rgba(62,138,74,.78)' : 'rgba(154,139,85,.68)';
            ctx.beginPath();
            for (var k = 0; k < 9; k++) { var ang = (k / 9) * Math.PI * 2; var rr = r * (0.45 + rnd() * 0.55); ctx.lineTo(x + Math.cos(ang) * rr * 1.8, y + Math.sin(ang) * rr * 0.7); }
            ctx.closePath(); ctx.fill();
          }
          for (var q = 0; q < 240; q++) {
            var cx = rnd() * size, cy = rnd() * c.height, cr = 8 + rnd() * 45;
            var cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, cr); cg.addColorStop(0, 'rgba(255,255,255,.42)'); cg.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.fill();
          }
          var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = Math.min(16, texLoaderAniso); t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true; addDisposable(t); return t;
        }
        function makeSolarTexture() {
          var c = document.createElement('canvas'); c.width = 256; c.height = 128; var ctx = c.getContext('2d');
          ctx.fillStyle = '#183b78'; ctx.fillRect(0, 0, 256, 128);
          ctx.strokeStyle = 'rgba(150,190,255,.55)'; ctx.lineWidth = 1;
          for (var x = 0; x <= 256; x += 16) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 128); ctx.stroke(); }
          for (var y = 0; y <= 128; y += 16) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke(); }
          ctx.fillStyle = 'rgba(120,200,255,.15)'; ctx.fillRect(0, 0, 256, 50);
          var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = Math.min(8, texLoaderAniso); t.needsUpdate = true; addDisposable(t); return t;
        }
        function makeLabelSprite(text, color) {
          var c = document.createElement('canvas'); c.width = 512; c.height = 116; var ctx = c.getContext('2d');
          ctx.fillStyle = 'rgba(4,12,26,.76)'; roundRect(ctx, 4, 12, 504, 82, 18); ctx.fill();
          ctx.strokeStyle = color || 'rgba(90,190,255,.65)'; ctx.lineWidth = 2; roundRect(ctx, 4, 12, 504, 82, 18); ctx.stroke();
          ctx.fillStyle = '#e8f4ff'; ctx.font = '600 34px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(text), 256, 54);
          var tex = new THREE.CanvasTexture(c); tex.needsUpdate = true; addDisposable(tex);
          var mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }); addDisposable(mat);
          var sp = new THREE.Sprite(mat); sp.scale.set(2.6, 0.6, 1); sp.renderOrder = 20; return sp;
        }
        function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

        // ---- 星空背景 ----
        var starGeo = new THREE.BufferGeometry(); var starPos = []; var seed = 773;
        function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
        for (var i = 0; i < 4200; i++) { var rr = 70 + rnd() * 90; var th = rnd() * Math.PI * 2, ph = Math.acos(2 * rnd() - 1); starPos.push(rr * Math.sin(ph) * Math.cos(th), rr * Math.cos(ph), rr * Math.sin(ph) * Math.sin(th)); }
        starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3)); addDisposable(starGeo);
        var starMat = new THREE.PointsMaterial({ color: 0xdfeaff, size: 0.34, sizeAttenuation: true, transparent: true, opacity: 0.95, depthWrite: false }); addDisposable(starMat);
        scene.add(new THREE.Points(starGeo, starMat));

        // ---- 光照 ----
        scene.add(new THREE.HemisphereLight(0xa8c4ff, 0x1a1d26, 0.55));
        var sun = new THREE.DirectionalLight(0xfff5e0, 2.4); sun.position.set(-22, 28, 18); sun.castShadow = !softwareGpu; if (!softwareGpu) sun.shadow.mapSize.set(2048, 2048); sun.shadow.camera.left = -24; sun.shadow.camera.right = 24; sun.shadow.camera.top = 24; sun.shadow.camera.bottom = -24; sun.shadow.camera.near = 1; sun.shadow.camera.far = 80; sun.shadow.bias = -0.0005; scene.add(sun);
        var fill = new THREE.DirectionalLight(0x8fb8ff, 0.45); fill.position.set(20, 8, -22); scene.add(fill);
        var point = new THREE.PointLight(0x66ccff, 0.8, 30); point.position.set(0, 8, 6); scene.add(point);

        // ---- 太空组 ----
        var spaceGroup = new THREE.Group(); scene.add(spaceGroup);
        function loadImageTexture(url, onLoad) {
          try {
            new THREE.TextureLoader().load(url, function (tex) {
              tex.encoding = THREE.sRGBEncoding; tex.anisotropy = Math.min(16, texLoaderAniso);
              try { tex.needsUpdate = true; } catch (e) {}
              addDisposable(tex); if (onLoad) onLoad(tex);
            }, undefined, function () { /* 加载失败保留程序化纹理 */ });
          } catch (e) {}
        }
        var skyDome = new THREE.Mesh(new THREE.SphereGeometry(170, 48, 32), new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide, depthWrite: false })); addDisposable(skyDome.geometry); addDisposable(skyDome.material); scene.add(skyDome);
        // 8K 星河纹理随高质量档位按需加载，避免默认档位占用大额显存/解码内存
        var earthTex = makeEarthTexture(1024);
        var earthMat = new THREE.MeshStandardMaterial({ map: earthTex, roughness: 0.85, metalness: 0.02 }); addDisposable(earthMat);
        var earthGeo = new THREE.SphereGeometry(3.2, 64, 48); addDisposable(earthGeo);
        var earthMesh = new THREE.Mesh(earthGeo, earthMat); earthMesh.position.set(6.5, 1.2, -6); spaceGroup.add(earthMesh);
        var atmoTex = makeRadialTexture('rgba(80,160,255,.75)', 'rgba(20,70,200,0)', 256);
        var atmoSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: atmoTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); atmoSprite.scale.set(9.4, 9.4, 1); atmoSprite.position.copy(earthMesh.position); spaceGroup.add(atmoSprite);
        var moonTex = makeMoonTexture(1024);
        var moonMat = new THREE.MeshStandardMaterial({ map: moonTex, bumpMap: moonTex, bumpScale: 0.045, roughness: 0.96, metalness: 0.02 }); addDisposable(moonMat);
        var moonGeo = new THREE.SphereGeometry(1.65, 64, 48); addDisposable(moonGeo);
        var spaceMoon = new THREE.Mesh(moonGeo, moonMat); spaceMoon.position.set(-5.4, -0.9, -5.5); spaceGroup.add(spaceMoon);
        var sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeRadialTexture('rgba(255,246,210,1)', 'rgba(255,170,60,0)', 256), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); sunSprite.scale.set(8, 8, 1); sunSprite.position.set(-20, 16, -26); spaceGroup.add(sunSprite);
        var baseMarker = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.34, 40), new THREE.MeshBasicMaterial({ color: 0x4be0ff, side: THREE.DoubleSide, transparent: true, opacity: 0.95 })); baseMarker.rotation.x = -Math.PI / 2; baseMarker.position.set(-5.4, -2.48, -4.02); spaceGroup.add(baseMarker);
        var orbitGeo = new THREE.RingGeometry(5.3, 5.34, 128); var orbitMat = new THREE.MeshBasicMaterial({ color: 0x4b78c8, transparent: true, opacity: 0.28, side: THREE.DoubleSide }); addDisposable(orbitGeo); addDisposable(orbitMat);
        var orbit = new THREE.Mesh(orbitGeo, orbitMat); orbit.rotation.x = Math.PI / 2.25; orbit.rotation.z = 0.3; spaceGroup.add(orbit);

        // ---- 月球组 ----
        var moonGroup = new THREE.Group(); scene.add(moonGroup); moonGroup.visible = false;
        var moonLarge = new THREE.Mesh(new THREE.SphereGeometry(5.0, 96, 64), moonMat); moonLarge.rotation.y = 1.2; moonGroup.add(moonLarge);
        var markerGroup = new THREE.Group(); markerGroup.position.set(2.3, 2.6, 3.8); moonGroup.add(markerGroup);
        var pin = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.9, 16), new THREE.MeshStandardMaterial({ color: 0x4be0ff, emissive: 0x1688cc, emissiveIntensity: 0.8 })); pin.position.y = 0.45; markerGroup.add(pin);
        var pinRing = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.62, 48), new THREE.MeshBasicMaterial({ color: 0x4be0ff, side: THREE.DoubleSide, transparent: true, opacity: 0.8 })); pinRing.rotation.x = -Math.PI / 2; markerGroup.add(pinRing);
        var moonEarth = new THREE.Mesh(new THREE.SphereGeometry(0.65, 32, 24), earthMat); moonEarth.position.set(-10, 6, -7); moonGroup.add(moonEarth);
        var spaceGroupSurfaceEarth = new THREE.Mesh(new THREE.SphereGeometry(1.1, 40, 28), earthMat); spaceGroupSurfaceEarth.position.set(-18, 11, -34); scene.add(spaceGroupSurfaceEarth);

        // ---- 月面基地组 ----
        var surfaceGroup = new THREE.Group(); scene.add(surfaceGroup); surfaceGroup.visible = false;
        var groundGeo = new THREE.PlaneGeometry(70, 70, 80, 80); addDisposable(groundGeo);
        groundGeo.rotateX(-Math.PI / 2);
        var pos = groundGeo.attributes.position;
        for (var gi = 0; gi < pos.count; gi++) { var gx = pos.getX(gi), gz = pos.getZ(gi); var h = Math.sin(gx * 0.42) * Math.cos(gz * 0.37) * 0.14 + Math.sin(gx * 0.9 + gz * 0.6) * 0.045; pos.setY(gi, h - 0.08); }
        groundGeo.computeVertexNormals();
        var groundTex = moonTex.clone(); groundTex.needsUpdate = true; groundTex.repeat.set(7, 7); addDisposable(groundTex);
        var groundMat = new THREE.MeshStandardMaterial({ map: groundTex, bumpMap: groundTex, bumpScale: 0.08, roughness: 1, metalness: 0.0, color: 0xa8adb7 }); addDisposable(groundMat);
        var ground = new THREE.Mesh(groundGeo, groundMat); ground.receiveShadow = true; surfaceGroup.add(ground);
        var gridHelper = new THREE.GridHelper(40, 40, 0x59c4ee, 0x2e5875);
        gridHelper.position.y = 0.06; gridHelper.material.transparent = true; gridHelper.material.opacity = 0.36; gridHelper.visible = false; surfaceGroup.add(gridHelper);
        var padRing = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.45, 48), new THREE.MeshBasicMaterial({ color: 0x63d8ff, side: THREE.DoubleSide, transparent: true, opacity: 0.55 })); padRing.rotation.x = -Math.PI / 2; padRing.position.y = 0.03; surfaceGroup.add(padRing);
        var selectionRing = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.8, 40), new THREE.MeshBasicMaterial({ color: 0x48e2ff, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false })); selectionRing.rotation.x = -Math.PI / 2; selectionRing.position.y = 0.12; selectionRing.visible = false; surfaceGroup.add(selectionRing);
        var interactive = [];
        var objectNodes = {};
        var statusLights = {};
        var solarPanels = [];
        var labelSprites = {};
        function mat(color, opts) { opts = opts || {}; var m = new THREE.MeshStandardMaterial({ color: hex(color), roughness: opts.roughness != null ? opts.roughness : 0.52, metalness: opts.metalness != null ? opts.metalness : 0.45, emissive: opts.emissive || 0x000000, emissiveIntensity: opts.emissiveIntensity || 0 }); addDisposable(m); return m; }
        function addPart(group, geo, material, x, y, z, rx, ry, rz) { var m = new THREE.Mesh(geo, material); m.position.set(x || 0, y || 0, z || 0); if (rx) m.rotation.x = rx; if (ry) m.rotation.y = ry; if (rz) m.rotation.z = rz; m.castShadow = true; m.receiveShadow = true; group.add(m); return m; }
        function buildSurfaceObject(o) {
          var g = new THREE.Group(); g.position.set(o.x, 0, o.z);
          var baseMat = mat(o.color, { roughness: 0.48, metalness: 0.55 });
          var darkMat = mat('#2e3846', { roughness: 0.5, metalness: 0.65 });
          var glowMat = mat('#173046', { emissive: 0x4cc9ff, emissiveIntensity: 0.75, roughness: 0.2, metalness: 0.2 });
          var accentMat = mat('#3b82c4', { roughness: 0.35, metalness: 0.55 });
          if (o.kind === 'habitat') {
            addPart(g, new THREE.CylinderGeometry(o.w * 0.38, o.w * 0.42, 0.55, 32), darkMat, 0, 0.28, 0);
            addPart(g, new THREE.SphereGeometry(o.w * 0.42, 36, 20, 0, Math.PI * 2, 0, Math.PI / 2), baseMat, 0, 0.5, 0);
            addPart(g, new THREE.CylinderGeometry(o.w * 0.43, o.w * 0.43, 0.16, 32), darkMat, 0, 0.5, 0);
            addPart(g, new THREE.TorusGeometry(o.w * 0.43, 0.045, 8, 48), accentMat, 0, 0.54, 0, Math.PI / 2);
            addPart(g, new THREE.BoxGeometry(o.w * 0.34, 0.35, 0.08), glowMat, 0, o.w * 0.36 + 0.95, o.w * 0.38);
            addPart(g, new THREE.BoxGeometry(0.6, 0.75, 0.08), glowMat, o.w * 0.25, o.w * 0.26 + 0.6, o.w * 0.37, 0, 0.45, 0);
          } else if (o.kind === 'airlock') {
            addPart(g, new THREE.CylinderGeometry(0.72, 0.78, 1.35, 24), baseMat, 0, 0.7, 0, 0, 0, Math.PI / 2);
            addPart(g, new THREE.CylinderGeometry(0.8, 0.8, 0.12, 24), darkMat, -0.72, 0.7, 0, 0, 0, Math.PI / 2);
            addPart(g, new THREE.CylinderGeometry(0.8, 0.8, 0.12, 24), darkMat, 0.72, 0.7, 0, 0, 0, Math.PI / 2);
            addPart(g, new THREE.BoxGeometry(0.75, 0.5, 0.08), glowMat, 0, 0.72, 0.72);
          } else if (o.kind === 'solar') {
            addPart(g, new THREE.CylinderGeometry(0.12, 0.16, 1.1, 12), darkMat, 0, 0.55, 0);
            var panelMat = new THREE.MeshStandardMaterial({ map: makeSolarTexture(), roughness: 0.3, metalness: 0.55 }); addDisposable(panelMat);
            var solarPanelMesh = addPart(g, new THREE.BoxGeometry(3.4, 0.08, 1.8), panelMat, 0, 1.15, 0, -0.28); solarPanels.push(solarPanelMesh);
            addPart(g, new THREE.BoxGeometry(3.4, 0.05, 1.8), darkMat, 0, 1.05, 0, -0.28);
            addPart(g, new THREE.BoxGeometry(0.16, 0.5, 0.16), darkMat, 0, 0.35, 0);
          } else if (o.kind === 'comm') {
            addPart(g, new THREE.CylinderGeometry(0.12, 0.24, 5.2, 16), baseMat, 0, 2.6, 0);
            addPart(g, new THREE.CylinderGeometry(0.36, 0.36, 0.28, 20), darkMat, 0, 0.16, 0);
            addPart(g, new THREE.SphereGeometry(1.08, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2.6), baseMat, 0.2, 5.35, 0.1, -0.7, 0.2);
            addPart(g, new THREE.CylinderGeometry(0.03, 0.03, 1.15, 8), accentMat, 0.28, 6.0, 0.38);
            addPart(g, new THREE.SphereGeometry(0.11, 16, 12), mat('#e6b95a', { emissive: 0xffb02e, emissiveIntensity: 1.1 }), 0.28, 6.62, 0.38);
            addPart(g, new THREE.TorusGeometry(0.62, 0.025, 6, 32), accentMat, 0, 3.7, 0, Math.PI / 2);
          } else if (o.kind === 'rover') {
            addPart(g, new THREE.BoxGeometry(2.2, 0.48, 1.3), baseMat, 0, 0.65, 0);
            addPart(g, new THREE.BoxGeometry(1.15, 0.45, 1.1), darkMat, -0.35, 1.08, 0);
            addPart(g, new THREE.BoxGeometry(0.55, 0.28, 1.0), glowMat, -0.5, 1.32, 0);
            addPart(g, new THREE.BoxGeometry(0.75, 0.08, 1.25), accentMat, 0.78, 1.08, 0, 0, 0, -0.16);
            [-0.8, 0.8].forEach(function (wx) { [-0.68, 0.68].forEach(function (wz) { addPart(g, new THREE.CylinderGeometry(0.36, 0.36, 0.24, 18), darkMat, wx, 0.36, wz, Math.PI / 2); }); });
            addPart(g, new THREE.CylinderGeometry(0.035, 0.035, 1.05, 8), accentMat, -0.85, 1.5, 0.25, 0, 0, -0.2);
          } else if (o.kind === 'cargo') {
            addPart(g, new THREE.BoxGeometry(1.75, 1.15, 1.55), baseMat, 0, 0.6, 0);
            addPart(g, new THREE.BoxGeometry(1.82, 0.12, 1.62), darkMat, 0, 1.16, 0);
            addPart(g, new THREE.BoxGeometry(0.12, 1.08, 1.62), accentMat, -0.45, 0.6, 0);
            addPart(g, new THREE.BoxGeometry(0.12, 1.08, 1.62), accentMat, 0.45, 0.6, 0);
          } else if (o.kind === 'human') {
            var suit = mat('#eef2f8', { roughness: 0.62, metalness: 0.18 });
            addPart(g, THREE.CapsuleGeometry ? new THREE.CapsuleGeometry(0.24, 0.52, 6, 12) : new THREE.CylinderGeometry(0.24, 0.28, 0.9, 16), suit, 0, 1.0, 0);
            addPart(g, new THREE.SphereGeometry(0.29, 24, 18), suit, 0, 1.58, 0);
            addPart(g, new THREE.BoxGeometry(0.42, 0.2, 0.2), glowMat, 0, 1.58, 0.24);
            addPart(g, new THREE.BoxGeometry(0.45, 0.55, 0.22), darkMat, 0, 1.04, -0.25);
            addPart(g, new THREE.CylinderGeometry(0.1, 0.12, 0.65, 10), suit, -0.2, 0.38, 0);
            addPart(g, new THREE.CylinderGeometry(0.1, 0.12, 0.65, 10), suit, 0.2, 0.38, 0);
            addPart(g, new THREE.CylinderGeometry(0.08, 0.1, 0.58, 10), suit, -0.39, 1.0, 0, 0, 0, 0.22);
            addPart(g, new THREE.CylinderGeometry(0.08, 0.1, 0.58, 10), suit, 0.39, 1.0, 0, 0, 0, -0.22);
          } else if (o.kind === 'pad') {
            addPart(g, new THREE.CylinderGeometry(1.75, 1.75, 0.12, 40), darkMat, 0, 0.06, 0);
            addPart(g, new THREE.TorusGeometry(1.32, 0.06, 8, 48), accentMat, 0, 0.14, 0, Math.PI / 2);
            addPart(g, new THREE.BoxGeometry(0.16, 0.1, 1.6), glowMat, -0.72, 0.14, 0);
            addPart(g, new THREE.BoxGeometry(0.16, 0.1, 1.6), glowMat, 0.72, 0.14, 0);
          }
          g.userData = { moonId: o.id, kind: o.kind, label: o.name };
          g.traverse(function (ch) { if (ch.isMesh) { ch.userData.moonId = o.id; interactive.push(ch); } });
          var labelY = Math.max(2.2, o.kind === 'comm' ? 7.4 : (o.kind === 'habitat' ? o.w * 0.42 + 1.5 : o.h + 0.7));
          var label = makeLabelSprite(o.name); label.position.set(0, labelY, 0); g.add(label); labelSprites[o.id] = label;
          label.userData = { moonId: o.id, moonLabel: true }; interactive.push(label);
          var slMat = new THREE.MeshBasicMaterial({ color: 0x45e59a }); addDisposable(slMat);
          var sl = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), slMat); sl.position.set(1.08, labelY + 0.02, 0); g.add(sl); statusLights[o.id] = sl;
          return g;
        }
        var surfaceIds = SURFACE_OBJECTS.map(function (o) { return o.id; });
        SURFACE_OBJECTS.forEach(function (o) { var node = buildSurfaceObject(o); objectNodes[o.id] = node; surfaceGroup.add(node); });
        // 月面背景远山与地球
        surfaceGroup.add(spaceGroupSurfaceEarth);
        var horizonRing = new THREE.Mesh(new THREE.CylinderGeometry(64, 64, 3, 96, 1, true), new THREE.MeshBasicMaterial({ color: 0x151a24, side: THREE.BackSide })); horizonRing.position.y = 1.2; surfaceGroup.add(horizonRing);

        // 地表岩石、尘埃粒子与航标灯，提高月面近景层次
        var rockMat = mat('#6b707a', { roughness: 1, metalness: 0 }); var rockGeo = new THREE.DodecahedronGeometry(0.35, 0); addDisposable(rockGeo);
        var rockSeed = 551; function rndRock() { rockSeed = (rockSeed * 16807) % 2147483647; return (rockSeed - 1) / 2147483646; }
        for (var ri = 0; ri < 54; ri++) {
          var ra = rndRock() * Math.PI * 2, rr = 4 + rndRock() * 22; var rx = Math.cos(ra) * rr, rz = Math.sin(ra) * rr;
          if (Math.abs(rx) < 8 && Math.abs(rz) < 7) rx += (rx >= 0 ? 1 : -1) * 8;
          var rock = new THREE.Mesh(rockGeo, rockMat); rock.position.set(rx, 0.05 + rndRock() * 0.22, rz);
          var rs = 0.35 + rndRock() * 1.15; rock.scale.set(rs, rs * (0.5 + rndRock() * 0.55), rs); rock.rotation.set(rndRock() * 3, rndRock() * 3, rndRock() * 3); rock.castShadow = true; rock.receiveShadow = true; surfaceGroup.add(rock);
        }
        var craterDiscGeo = new THREE.CircleGeometry(1, 32); addDisposable(craterDiscGeo);
        var craterRimGeo = new THREE.RingGeometry(0.84, 1, 32); addDisposable(craterRimGeo);
        var craterMat2 = mat('#545a65', { roughness: 1, metalness: 0 }); var rimMat2 = mat('#8c919b', { roughness: 1, metalness: 0 });
        [{ x: -15, z: 9, r: 2.8 }, { x: 16, z: 13, r: 3.4 }, { x: -18, z: -12, r: 2.3 }, { x: 17, z: -15, r: 3.0 }, { x: 3, z: 16, r: 2.0 }, { x: -9, z: 21, r: 3.6 }, { x: 22, z: 2, r: 2.4 }].forEach(function (cd) {
          var cdDisc = new THREE.Mesh(craterDiscGeo, craterMat2); cdDisc.rotation.x = -Math.PI / 2; cdDisc.position.set(cd.x, 0.032, cd.z); cdDisc.scale.set(cd.r, cd.r, 1); cdDisc.receiveShadow = true; surfaceGroup.add(cdDisc);
          var cdRim = new THREE.Mesh(craterRimGeo, rimMat2); cdRim.rotation.x = -Math.PI / 2; cdRim.position.set(cd.x, 0.042, cd.z); cdRim.scale.set(cd.r, cd.r, 1); cdRim.receiveShadow = true; surfaceGroup.add(cdRim);
        });
        var ridgeGeo2 = new THREE.ConeGeometry(1, 1, 6); addDisposable(ridgeGeo2);
        var ridgeMat2 = mat('#3f454f', { roughness: 1, metalness: 0 });
        for (var mi = 0; mi < 26; mi++) {
          var ma = (mi / 26) * Math.PI * 2 + rndRock() * 0.16; var mr = 27 + rndRock() * 4.5; var mh = 2.2 + rndRock() * 4.6;
          var mnt = new THREE.Mesh(ridgeGeo2, ridgeMat2); mnt.position.set(Math.cos(ma) * mr, mh * 0.34, Math.sin(ma) * mr); mnt.scale.set(3.4 + rndRock() * 2.4, mh, 3.4 + rndRock() * 2.4); mnt.rotation.y = rndRock() * 3; mnt.receiveShadow = true; surfaceGroup.add(mnt);
        }
        var dustGeo = new THREE.BufferGeometry(); var dustArr = [];
        for (var di = 0; di < 520; di++) { var da = rndRock() * Math.PI * 2, dr = 2 + rndRock() * 30; dustArr.push(Math.cos(da) * dr, 0.18 + rndRock() * 2.4, Math.sin(da) * dr); }
        dustGeo.setAttribute('position', new THREE.Float32BufferAttribute(dustArr, 3)); addDisposable(dustGeo);
        var dustMat = new THREE.PointsMaterial({ color: 0xbac6d6, size: 0.075, transparent: true, opacity: 0.42, depthWrite: false }); addDisposable(dustMat);
        var dustPoints = new THREE.Points(dustGeo, dustMat); surfaceGroup.add(dustPoints);
        var beaconMat = new THREE.MeshBasicMaterial({ color: 0xff5a4a }); addDisposable(beaconMat);
        var beacon = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), beaconMat); beacon.position.set(0, 6.35, 0); if (objectNodes['comm_tower']) objectNodes['comm_tower'].add(beacon);
        var beaconLight = new THREE.PointLight(0xff5a4a, 0.9, 9); beaconLight.position.set(0, 6.35, 0); if (objectNodes['comm_tower']) objectNodes['comm_tower'].add(beaconLight);
        var padLightMat = new THREE.MeshBasicMaterial({ color: 0x5ae2ff }); addDisposable(padLightMat);
        [[8.7, 4.8, 1.6, 0], [8.7, 4.8, -1.6, 0], [8.7, 4.8, 0, 1.6], [8.7, 4.8, 0, -1.6]].forEach(function (q) { var pl = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), padLightMat); pl.position.set(q[0] + q[2], 0.18, q[1] + q[3]); surfaceGroup.add(pl); });

        // ---- 基地内部组 ----
        var interiorGroup = new THREE.Group(); scene.add(interiorGroup); interiorGroup.visible = false;
        var roomMat = mat('#8994a5', { roughness: 0.72, metalness: 0.25 }); roomMat.side = THREE.BackSide;
        var roomGeo = new THREE.BoxGeometry(11.5, 4.2, 10.5); addDisposable(roomGeo);
        var room = new THREE.Mesh(roomGeo, roomMat); room.position.set(0, 2.1, 0); room.receiveShadow = true; interiorGroup.add(room);
        var floorMat = mat('#3c4655', { roughness: 0.62, metalness: 0.35 }); var floorGeo = new THREE.PlaneGeometry(11.3, 10.3); addDisposable(floorGeo);
        var floor = new THREE.Mesh(floorGeo, floorMat); floor.rotation.x = -Math.PI / 2; floor.position.y = 0.02; floor.receiveShadow = true; interiorGroup.add(floor);
        var ceilingLights = [];
        [-2.8, 0, 2.8].forEach(function (lx) {
          var lm = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xcfe6ff, emissiveIntensity: 1.2, roughness: 0.2 }); addDisposable(lm);
          var lp = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.06, 0.28), lm); lp.position.set(lx, 4.05, 0); interiorGroup.add(lp); ceilingLights.push(lp);
        });
        var interiorAmbient = new THREE.AmbientLight(0x9ec4ff, 0.45); interiorGroup.add(interiorAmbient);
        var interiorPoint = new THREE.PointLight(0xd8ecff, 1.4, 18); interiorPoint.position.set(0, 3.5, 0); interiorGroup.add(interiorPoint);
        // 观测窗
        var windowFrameMat = mat('#303a48', { roughness: 0.4, metalness: 0.8 });
        addPart(interiorGroup, new THREE.BoxGeometry(4.6, 0.18, 0.2), windowFrameMat, 0, 2.82, -5.12);
        addPart(interiorGroup, new THREE.BoxGeometry(4.6, 0.18, 0.2), windowFrameMat, 0, 1.18, -5.12);
        addPart(interiorGroup, new THREE.BoxGeometry(0.18, 1.8, 0.2), windowFrameMat, -2.25, 2.0, -5.12);
        addPart(interiorGroup, new THREE.BoxGeometry(0.18, 1.8, 0.2), windowFrameMat, 2.25, 2.0, -5.12);
        var winTex = makeMoonTexture(512);
        var winMat = new THREE.MeshBasicMaterial({ map: winTex, color: 0x7f8794 }); addDisposable(winMat);
        var windowPane = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.45), winMat); windowPane.position.set(0, 2.0, -5.13); interiorGroup.add(windowPane);
        var interiorSelRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 40), new THREE.MeshBasicMaterial({ color: 0x48e2ff, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false })); interiorSelRing.rotation.x = -Math.PI / 2; interiorSelRing.position.y = 0.08; interiorSelRing.visible = false; interiorGroup.add(interiorSelRing);
        function buildInteriorObject(o) {
          var g = new THREE.Group(); g.position.set(o.x, 0, o.z);
          var baseMat = mat(o.color || '#c9d3df', { roughness: 0.42, metalness: 0.6 });
          var darkMat = mat('#2c3543', { roughness: 0.5, metalness: 0.5 });
          var screenMat = mat('#0d2a45', { emissive: 0x3ec9ff, emissiveIntensity: 0.95, roughness: 0.2, metalness: 0.1 });
          var greenMat = mat('#164a2c', { emissive: 0x56d986, emissiveIntensity: 0.7, roughness: 0.6 });
          if (o.kind === 'console') {
            addPart(g, new THREE.BoxGeometry(4.2, 0.95, 1.1), darkMat, 0, 0.48, 0);
            addPart(g, new THREE.BoxGeometry(4.3, 0.1, 1.2), baseMat, 0, 0.98, 0);
            [-1.35, 0, 1.35].forEach(function (cx) { addPart(g, new THREE.BoxGeometry(1.1, 0.68, 0.08), screenMat, cx, 1.42, -0.15, -0.25); });
            addPart(g, new THREE.BoxGeometry(1.2, 0.08, 0.55), baseMat, 0, 1.07, 0.25);
            addPart(g, new THREE.BoxGeometry(1.18, 0.04, 0.32), mat('#263341', { roughness: 0.7, metalness: 0.3 }), 0, 1.05, 0.25);
            [-1.35, 0, 1.35].forEach(function (cx) { addPart(g, new THREE.BoxGeometry(1.2, 0.05, 0.06), baseMat, cx, 1.8, -0.12, -0.25); });
            for (var ci = 0; ci < 4; ci++) addPart(g, new THREE.BoxGeometry(0.09, 0.06, 0.06), mat(ci % 2 ? '#3ec9ff' : '#3cff9a', { emissive: ci % 2 ? 0x3ec9ff : 0x36ff9a, emissiveIntensity: 1.1, roughness: 0.3, metalness: 0.1 }), -0.45 + ci * 0.3, 1.02, -0.42);
          } else if (o.kind === 'rack') {
            addPart(g, new THREE.BoxGeometry(1.5, 2.8, 0.9), baseMat, 0, 1.4, 0);
            for (var r = 0; r < 5; r++) {
              addPart(g, new THREE.BoxGeometry(1.15, 0.26, 0.04), r % 2 ? greenMat : screenMat, 0, 0.55 + r * 0.46, 0.47);
              addPart(g, new THREE.BoxGeometry(0.07, 0.07, 0.06), mat(r % 2 ? '#3cff9a' : '#ffb347', { emissive: r % 2 ? 0x36ff9a : 0xffa23a, emissiveIntensity: 1.3, roughness: 0.3, metalness: 0.1 }), 0.58, 0.55 + r * 0.46, 0.49);
              addPart(g, new THREE.BoxGeometry(0.05, 0.18, 0.02), darkMat, -0.63, 0.55 + r * 0.46, 0.49);
            }
          } else if (o.kind === 'hydro') {
            addPart(g, new THREE.BoxGeometry(2.5, 0.72, 1.2), darkMat, 0, 0.38, 0);
            addPart(g, new THREE.BoxGeometry(2.35, 0.12, 1.08), greenMat, 0, 0.78, 0);
            addPart(g, new THREE.BoxGeometry(2.2, 0.055, 0.16), mat('#d7f3ff', { emissive: 0x86e4ff, emissiveIntensity: 1.1, roughness: 0.25, metalness: 0.1 }), 0, 1.42, -0.3);
            for (var h = 0; h < 5; h++) {
              addPart(g, new THREE.SphereGeometry(0.16, 10, 8), greenMat, -0.9 + h * 0.45, 0.94, 0);
              addPart(g, new THREE.CylinderGeometry(0.035, 0.04, 0.3, 8), mat('#2b7a48', { roughness: 0.7, metalness: 0.05 }), -0.9 + h * 0.45, 0.9, 0);
              addPart(g, new THREE.SphereGeometry(0.085, 8, 6), mat('#2f9c5d', { roughness: 0.7, metalness: 0.05 }), -0.9 + h * 0.45 - 0.12, 0.99, 0.08);
              addPart(g, new THREE.SphereGeometry(0.07, 8, 6), mat('#3cb86d', { roughness: 0.7, metalness: 0.05 }), -0.9 + h * 0.45 + 0.11, 0.95, -0.06);
            }
          } else if (o.kind === 'table') {
            addPart(g, new THREE.CylinderGeometry(1.0, 1.0, 0.1, 28), baseMat, 0, 1.0, 0);
            addPart(g, new THREE.CylinderGeometry(0.12, 0.18, 0.95, 14), darkMat, 0, 0.5, 0);
            for (var ti = 0; ti < 4; ti++) { var ta = ti * Math.PI / 2 + 0.4; addPart(g, new THREE.CylinderGeometry(0.25, 0.28, 0.1, 14), baseMat, Math.cos(ta) * 1.35, 0.6, Math.sin(ta) * 1.35); addPart(g, new THREE.CylinderGeometry(0.04, 0.06, 0.55, 8), darkMat, Math.cos(ta) * 1.35, 0.28, Math.sin(ta) * 1.35); }
            addPart(g, new THREE.BoxGeometry(0.5, 0.04, 0.34), mat('#13283d', { emissive: 0x3ec9ff, emissiveIntensity: 0.5, roughness: 0.3, metalness: 0.2 }), 0, 1.07, 0);
          } else if (o.kind === 'bed') {
            addPart(g, new THREE.BoxGeometry(1.25, 0.35, 2.0), baseMat, 0, 0.45, 0);
            addPart(g, new THREE.BoxGeometry(1.1, 0.18, 1.85), darkMat, 0, 0.68, 0);
            addPart(g, new THREE.BoxGeometry(1.1, 0.16, 0.45), mat('#b7c8df', { roughness: 0.8, metalness: 0.1 }), 0, 0.78, -0.65);
            addPart(g, new THREE.BoxGeometry(0.38, 0.72, 0.7), baseMat, 0.95, 0.4, 0.35);
            addPart(g, new THREE.BoxGeometry(0.26, 0.05, 0.08), mat('#3ec9ff', { emissive: 0x3ec9ff, emissiveIntensity: 0.7, roughness: 0.3, metalness: 0.1 }), 0.95, 0.7, 0.71);
          } else if (o.kind === 'human') {
            var suit = mat('#eef2f8', { roughness: 0.6, metalness: 0.15 });
            var tshirt = mat('#3a7bd5', { roughness: 0.7, metalness: 0.05 });
            addPart(g, new THREE.CylinderGeometry(0.24, 0.27, 0.8, 16), tshirt, 0, 1.05, 0);
            addPart(g, new THREE.SphereGeometry(0.25, 24, 18), mat('#e9c7ab', { roughness: 0.75, metalness: 0.02 }), 0, 1.63, 0);
            addPart(g, new THREE.CylinderGeometry(0.09, 0.11, 0.72, 10), darkMat, -0.16, 0.38, 0);
            addPart(g, new THREE.CylinderGeometry(0.09, 0.11, 0.72, 10), darkMat, 0.16, 0.38, 0);
            addPart(g, new THREE.CylinderGeometry(0.07, 0.09, 0.62, 10), tshirt, -0.35, 1.08, 0, 0, 0, 0.45);
            addPart(g, new THREE.CylinderGeometry(0.07, 0.09, 0.62, 10), tshirt, 0.35, 1.08, 0, 0, 0, -0.45);
          }
          g.userData = { moonId: o.id, kind: o.kind, label: o.name };
          g.traverse(function (ch) { if (ch.isMesh) { ch.userData.moonId = o.id; interactive.push(ch); } });
          var labelY2 = o.kind === 'rack' ? 3.25 : (o.kind === 'human' ? 2.25 : o.h + 0.65);
          var label = makeLabelSprite(o.name); label.position.set(0, labelY2, 0); label.scale.set(1.9, 0.44, 1); g.add(label); labelSprites[o.id] = label;
          label.userData = { moonId: o.id, moonLabel: true }; interactive.push(label);
          var slMat2 = new THREE.MeshBasicMaterial({ color: 0x45e59a }); addDisposable(slMat2);
          var sl2 = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), slMat2); sl2.position.set(0.8, labelY2 + 0.02, 0); g.add(sl2); statusLights[o.id] = sl2;
          return g;
        }
        INTERIOR_OBJECTS.forEach(function (o) { var node = buildInteriorObject(o); objectNodes[o.id] = node; interiorGroup.add(node); });

        // 真实高清纹理（Solar System Scope CC BY 4.0）：加载成功后替换程序化占位纹理，失败自动保留占位。
        var earthCloudsMesh = null;
        loadImageTexture('/assets/img/moon/2k_earth_daymap.jpg', function (tex) { earthMat.map = tex; earthMat.needsUpdate = true; });
        loadImageTexture('/assets/img/moon/2k_earth_clouds.jpg', function (tex) {
          var cloudMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false }); addDisposable(cloudMat);
          var cloudGeo = new THREE.SphereGeometry(3.245, 64, 48); addDisposable(cloudGeo);
          earthCloudsMesh = new THREE.Mesh(cloudGeo, cloudMat); earthCloudsMesh.position.copy(earthMesh.position); spaceGroup.add(earthCloudsMesh);
        });
        loadImageTexture('/assets/img/moon/2k_moon.jpg', function (tex) {
          moonMat.map = tex; moonMat.bumpMap = tex; moonMat.bumpScale = 0.035; moonMat.needsUpdate = true;
          var gt = tex.clone(); gt.wrapS = gt.wrapT = THREE.RepeatWrapping; gt.repeat.set(7, 7); gt.encoding = THREE.sRGBEncoding; gt.anisotropy = Math.min(16, texLoaderAniso); gt.needsUpdate = true; addDisposable(gt);
          groundMat.map = gt; groundMat.bumpMap = gt; groundMat.bumpScale = 0.07; groundMat.color.setHex(0xdfe2e8); groundMat.needsUpdate = true;
          winMat.map = tex; winMat.color.setHex(0xffffff); winMat.needsUpdate = true;
        });
        // 地球夜景灯光壳：仅在背光面显示城市灯光
        var blackTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat); blackTex.needsUpdate = true; addDisposable(blackTex);
        var earthNightMat = new THREE.ShaderMaterial({
          uniforms: { uMap: { value: blackTex }, uSunDir: { value: new THREE.Vector3(-0.6, 0.6, 0.55).normalize() }, uIntensity: { value: 1.15 } },
          vertexShader: 'varying vec2 vUv; varying vec3 vNormalW; void main(){ vUv=uv; vNormalW=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
          fragmentShader: 'uniform sampler2D uMap; uniform vec3 uSunDir; uniform float uIntensity; varying vec2 vUv; varying vec3 vNormalW; void main(){ float night=smoothstep(0.18,-0.25,dot(normalize(vNormalW), normalize(uSunDir))); vec3 c=texture2D(uMap,vUv).rgb*night*uIntensity; gl_FragColor=vec4(c, night); }',
          transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
        });
        addDisposable(earthNightMat);
        var earthNightGeo = new THREE.SphereGeometry(3.218, 64, 48); addDisposable(earthNightGeo);
        var earthNightMesh = new THREE.Mesh(earthNightGeo, earthNightMat); earthNightMesh.position.copy(earthMesh.position); spaceGroup.add(earthNightMesh);
        var highResLoaded = false, highResLoading = false;
        function ensureHighResTextures() {
          if (highResLoaded || highResLoading) return;
          highResLoading = true;
          loadImageTexture('/assets/img/moon/8k_stars_milky_way.jpg', function (tex) { skyDome.material.map = tex; skyDome.material.color.setHex(0x8fa4c4); skyDome.material.needsUpdate = true; });
          loadImageTexture('/assets/img/moon/8k_moon.jpg', function (tex) {
            moonMat.map = tex; moonMat.bumpMap = tex; moonMat.bumpScale = 0.03; moonMat.needsUpdate = true;
            var gt = tex.clone(); gt.wrapS = gt.wrapT = THREE.RepeatWrapping; gt.repeat.set(7, 7); gt.encoding = THREE.sRGBEncoding; gt.anisotropy = Math.min(16, texLoaderAniso); gt.needsUpdate = true; addDisposable(gt);
            groundMat.map = gt; groundMat.bumpMap = gt; groundMat.bumpScale = 0.06; groundMat.color.setHex(0xe8ebef); groundMat.needsUpdate = true;
            winMat.map = tex; winMat.color.setHex(0xffffff); winMat.needsUpdate = true;
            highResLoaded = true;
          });
          loadImageTexture('/assets/img/moon/8k_earth_daymap.jpg', function (tex) { earthMat.map = tex; earthMat.needsUpdate = true; });
          loadImageTexture('/assets/img/moon/8k_earth_nightmap.jpg', function (tex) { earthNightMat.uniforms.uMap.value = tex; });
        }
        // 内部舱室分区：半高隔断与地面舱室标记
        var partitionMat = mat('#414e5f', { roughness: 0.62, metalness: 0.35 });
        addPart(interiorGroup, new THREE.BoxGeometry(0.16, 2.35, 2.6), partitionMat, -2.45, 1.18, 3.7);
        addPart(interiorGroup, new THREE.BoxGeometry(0.16, 2.35, 2.6), partitionMat, 2.45, 1.18, 3.7);
        addPart(interiorGroup, new THREE.BoxGeometry(0.22, 0.1, 2.6), mat('#5ad8ff', { roughness: 0.25, metalness: 0.2, emissive: 0x1c7fa8, emissiveIntensity: 0.7 }), -2.45, 2.37, 3.7);
        addPart(interiorGroup, new THREE.BoxGeometry(0.22, 0.1, 2.6), mat('#ffc76b', { roughness: 0.25, metalness: 0.2, emissive: 0xa66d18, emissiveIntensity: 0.7 }), 2.45, 2.37, 3.7);
        INTERIOR_ZONES.forEach(function (z) {
          var padMat = new THREE.MeshBasicMaterial({ color: z.color, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }); addDisposable(padMat);
          var pad = new THREE.Mesh(new THREE.CircleGeometry(1.35, 32), padMat); pad.rotation.x = -Math.PI / 2; pad.position.set(z.x, 0.05, z.z); interiorGroup.add(pad);
          var zl = makeLabelSprite(z.name); zl.scale.set(1.75, 0.4, 1); zl.position.set(z.x, 0.42, z.z + 0.6); interiorGroup.add(zl);
        });
        // ---- 相机控制 ----
        var cam = { yaw: 0.55, pitch: 0.34, dist: 24, target: new THREE.Vector3(0, 1.5, 0) };
        var camAnim = null;
        function zonePreset(zoneId) {
          if (zoneId === 'life') return { yaw: -0.35, pitch: 0.22, dist: 9.2, target: new THREE.Vector3(-2.2, 1.2, 0.9) };
          if (zoneId === 'living') return { yaw: 0.42, pitch: 0.24, dist: 9.2, target: new THREE.Vector3(2.3, 1.2, 1.2) };
          return { yaw: 0, pitch: 0.14, dist: 11.6, target: new THREE.Vector3(0, 1.5, -2.2) };
        }
        function cameraPreset(id) {
          if (id === 'space') return { yaw: 0.65, pitch: 0.22, dist: 26, target: new THREE.Vector3(0, 0, 0) };
          if (id === 'moon') return { yaw: 0.3, pitch: 0.15, dist: 16, target: new THREE.Vector3(0, 0, 0) };
          if (id === 'interior') return zonePreset(state.zone);
          return { yaw: 0.55, pitch: 0.32, dist: 25, target: new THREE.Vector3(0, 1.8, 0) };
        }
        function setInteriorZone(zoneId) {
          if (state.level !== 'interior') return;
          var p = zonePreset(zoneId);
          camAnim = { t0: performance.now(), dur: 650, from: { yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, target: cam.target.clone() }, to: p };
        }
        function updateCamera() {
          var t = cam.target; var cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
          camera.position.set(t.x + Math.sin(cam.yaw) * cp * cam.dist, t.y + sp * cam.dist, t.z + Math.cos(cam.yaw) * cp * cam.dist);
          camera.lookAt(t);
        }
        function setLevel(id) {
          spaceGroup.visible = id === 'space'; moonGroup.visible = id === 'moon'; surfaceGroup.visible = id === 'surface'; interiorGroup.visible = id === 'interior';
          skyDome.visible = id !== 'interior';
          spaceGroupSurfaceEarth.visible = id === 'surface';
          if (id === 'surface') surfaceGroup.add(spaceGroupSurfaceEarth); else scene.add(spaceGroupSurfaceEarth);
          var p = cameraPreset(id); camAnim = { t0: performance.now(), dur: 850, from: { yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, target: cam.target.clone() }, to: p };
          updateSelectionRing(); applyObjectTransforms();
        }
        function applyObjectTransforms() {
          SURFACE_OBJECTS.concat(INTERIOR_OBJECTS).forEach(function (o) {
            var node = objectNodes[o.id]; var saved = state.objects[o.id] || { x: o.x, z: o.z, rot: 0, scale: 1 };
            if (!node) return;
            node.position.x = saved.x; node.position.z = saved.z; node.scale.setScalar(saved.scale || 1); node.rotation.y = (saved.rot || 0) * Math.PI / 180;
            var sl = statusLights[o.id];
            if (sl) { sl.material.color.setHex(saved.status === 'warning' ? 0xff9147 : (saved.status === 'standby' ? 0x5bb8ff : 0x45e59a)); sl.scale.setScalar(0.72 + (Number(saved.efficiency) || 0) / 110); }
          });
          updateSelectionRing();
        }
        function updateSelectionRing() {
          var o = selectedDef(); var ring = state.level === 'interior' ? interiorSelRing : selectionRing;
          if (state.level === 'surface') selectionRing.visible = false; else if (state.level === 'interior') interiorSelRing.visible = false;
          var defs = currentDefs();
          if (!o || !defs.some(function (d) { return d.id === o.id; })) return;
          var saved = state.objects[o.id]; var r = Math.max(0.65, (o.w || 1) * 0.48) * (saved.scale || 1);
          ring.scale.setScalar(r / 0.7); ring.position.x = saved.x; ring.position.z = saved.z; ring.visible = true;
        }
        // 参数应用
        var lampCold = new THREE.Color(0x86d8ff), lampWarm = new THREE.Color(0xffc27a), lampMix = new THREE.Color();
        function applySceneParams() {
          var p = state.params;
          renderer.setPixelRatio(Math.min(3, Math.min(window.devicePixelRatio || 1, 2) * Math.max(0.5, p.quality / 100)));
          renderer.setSize(canvasHost.clientWidth || 960, canvasHost.clientHeight || 540, false);
          interiorPoint.intensity = 0.3 + (p.interiorLight / 100) * 2.2;
          interiorAmbient.intensity = 0.15 + (p.interiorLight / 100) * 0.9;
          ceilingLights.forEach(function (lp) { lp.material.emissiveIntensity = 0.2 + (p.interiorLight / 100) * 1.6; });
          if (Number(p.quality) >= 150) ensureHighResTextures();
          var sunDeg = Number.isFinite(Number(p.sunAngle)) ? Number(p.sunAngle) : 35; var sunRad = sunDeg * Math.PI / 180; var sunH = Math.sin(sunRad), sunX = Math.cos(sunRad);
          var azDeg = Number.isFinite(Number(p.sunAzimuth)) ? Number(p.sunAzimuth) : -35; var azRad = azDeg * Math.PI / 180;
          var sunHoriz = Math.max(0.1, Math.abs(sunX));
          sun.position.set(Math.sin(azRad) * 26 * sunHoriz * 0.95, Math.max(2, Math.abs(sunH) * 26 + 2), -Math.cos(azRad) * 26 * sunHoriz * 0.95);
          sun.intensity = Math.max(0.16, Math.abs(sunH)) * (1.2 + (p.power / 100) * 1.7);
          fill.intensity = 0.25 + Math.max(0, 0.32 - sunH * 0.12);
          var tempC = Math.max(-40, Math.min(50, Number(p.habitatTemp))); var tempNorm = Math.max(0, Math.min(1, (tempC + 40) / 90));
          lampMix.copy(lampCold).lerp(lampWarm, tempNorm); interiorPoint.color.copy(lampMix); interiorAmbient.color.copy(lampMix);
          var o2base = 0.3 + (p.interiorLight / 100) * 2.2; interiorPoint.intensity = (Number(p.oxygen) < 60 ? o2base * 0.45 : o2base);
          try { earthNightMat.uniforms.uSunDir.value.copy(sun.position).sub(earthMesh.position).normalize(); } catch (e) {}
          solarPanels.forEach(function (panel) { panel.rotation.x = -0.28 + Math.max(-0.6, Math.min(0.65, sunDeg * 0.004)); });
          // 月面基地状态灯颜色随能源/氧浓度变化（可视化参数影响）
          var ok = p.power >= 25 && p.oxygen >= 60;
          padRing.material.color.setHex(ok ? 0x63d8ff : 0xff8a4c);
          baseMarker.material.color.setHex(ok ? 0x4be0ff : 0xff8a4c);
        }
        function panByPixels(dx, dy) {
          var k = cam.dist * 0.0015;
          var rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
          var ux = -Math.sin(cam.yaw) * Math.sin(cam.pitch), uy = Math.cos(cam.pitch), uz = -Math.cos(cam.yaw) * Math.sin(cam.pitch);
          cam.target.x = Math.max(-18, Math.min(18, cam.target.x + (-dx * rx + dy * ux) * k));
          cam.target.y = Math.max(0.2, Math.min(15, cam.target.y + dy * uy * k));
          cam.target.z = Math.max(-18, Math.min(18, cam.target.z + (-dx * rz + dy * uz) * k));
        }
        function focusSelected() {
          var o = selectedDef(); if (!o) return;
          if (state.level !== 'surface' && state.level !== 'interior') return;
          var saved = state.objects[o.id]; if (!saved) return;
          var tgt = new THREE.Vector3(saved.x, state.level === 'interior' ? Math.max(0.6, Math.min(2, (o.h || 1) * 0.55)) : Math.max(0.7, Math.min(2.8, (o.h || 1) * 0.45)), saved.z);
          camAnim = { t0: performance.now(), dur: 620, from: { yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, target: cam.target.clone() }, to: { yaw: cam.yaw, pitch: 0.3, dist: state.level === 'interior' ? Math.max(4.6, Math.min(8.5, (o.w || 2) * 1.8)) : Math.max(5.5, Math.min(10, (o.w || 2) * 2.1)), target: tgt } };
        }
        function resetView() {
          var p = cameraPreset(state.level);
          if (state.level === 'interior') { var zp = zonePreset(state.zone); if (zp) p = zp; }
          camAnim = { t0: performance.now(), dur: 650, from: { yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, target: cam.target.clone() }, to: p };
        }
        function screenshot() {
          try {
            renderer.render(scene, camera);
            var url = renderer.domElement.toDataURL('image/png');
            var a = document.createElement('a'); a.href = url; a.download = 'moonbase-' + state.level + '-' + Date.now() + '.png'; document.body.appendChild(a); a.click(); setTimeout(function () { try { a.remove(); } catch (e) {} }, 900);
          } catch (e) {}
        }
        // ---- 拾取与拖拽 ----
        var raycaster = new THREE.Raycaster(); var ndc = new THREE.Vector2(); var dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
        var pointer = { down: false, moved: false, x: 0, y: 0, hitId: '', dragId: '', orbitStart: null, dragStart: null, lastClick: 0, pointers: new Map(), pinch: null, panStart: null };
        function pointerNdc(ev) { var r = renderer.domElement.getBoundingClientRect(); ndc.x = ((ev.clientX - r.left) / r.width) * 2 - 1; ndc.y = -((ev.clientY - r.top) / r.height) * 2 + 1; return ndc; }
        function pickAt(ev) {
          if (!interactive.length) return '';
          raycaster.setFromCamera(pointerNdc(ev), camera);
          var hits = raycaster.intersectObjects(interactive, false);
          for (var i = 0; i < hits.length; i++) {
            var id = hits[i].object.userData.moonId;
            var def = [].concat(SURFACE_OBJECTS, INTERIOR_OBJECTS).filter(function (o) { return o.id === id; })[0];
            if (!def) continue;
            if (state.level === 'surface' && surfaceIds.indexOf(id) >= 0) return id;
            if (state.level === 'interior' && !surfaceIds.includes(id)) return id;
          }
          return '';
        }
        function onPointerDown(ev) {
          if (ev.button !== 0 && ev.button !== 2 && ev.pointerType !== 'touch') return;
          if (ev.button === 2 || (ev.shiftKey && ev.button === 0)) { pointer.panStart = { x: ev.clientX, y: ev.clientY, moved: false }; pointer.down = true; pointer.moved = false; pointer.dragId = ''; pointer.orbitStart = null; pointer.x = ev.clientX; pointer.y = ev.clientY; try { renderer.domElement.setPointerCapture(ev.pointerId); } catch (e) {} return; }
          pointer.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
          try { renderer.domElement.setPointerCapture(ev.pointerId); } catch (e) {}
          if (pointer.pointers.size >= 2) {
            var pts = Array.from(pointer.pointers.values());
            pointer.pinch = { dist: Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)), camDist: cam.dist, yaw: cam.yaw, pitch: cam.pitch, midX: (pts[0].x + pts[1].x) / 2, midY: (pts[0].y + pts[1].y) / 2 };
            pointer.down = false; pointer.dragId = ''; pointer.orbitStart = null; pointer.panStart = null; pointer.moved = true;
            return;
          }
          pointer.down = true; pointer.moved = false; pointer.x = ev.clientX; pointer.y = ev.clientY; pointer.panStart = null;
          var hit = pickAt(ev);
          if (hit && hit === state.selectedId) { pointer.dragId = hit; pointer.dragStart = { el: ev.currentTarget, pointerId: ev.pointerId }; }
          else { pointer.dragId = ''; pointer.orbitStart = { yaw: cam.yaw, pitch: cam.pitch }; }
        }
        function onPointerMove(ev) {
          if (pointer.pointers.has(ev.pointerId)) pointer.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
          if (pointer.pointers.size >= 2 && pointer.pinch) {
            var pts2 = Array.from(pointer.pointers.values());
            var d2 = Math.max(1, Math.hypot(pts2[0].x - pts2[1].x, pts2[0].y - pts2[1].y));
            var midX2 = (pts2[0].x + pts2[1].x) / 2, midY2 = (pts2[0].y + pts2[1].y) / 2;
            cam.dist = Math.max(state.level === 'interior' ? 4 : 6.5, Math.min(60, pointer.pinch.camDist * (pointer.pinch.dist / d2)));
            panByPixels(midX2 - pointer.pinch.midX, midY2 - pointer.pinch.midY);
            pointer.pinch.midX = midX2; pointer.pinch.midY = midY2;
            return;
          }
          if (!pointer.down) {
            try { renderer.domElement.style.cursor = pickAt(ev) ? 'pointer' : 'grab'; } catch (e) {}
            return;
          }
          if (pointer.panStart) {
            var pdx = ev.clientX - pointer.panStart.x, pdy = ev.clientY - pointer.panStart.y;
            if (Math.abs(pdx) + Math.abs(pdy) > 2) { pointer.panStart.moved = true; panByPixels(pdx, pdy); pointer.panStart.x = ev.clientX; pointer.panStart.y = ev.clientY; }
            return;
          }
          var dx = ev.clientX - pointer.x, dy = ev.clientY - pointer.y;
          if (Math.abs(dx) + Math.abs(dy) > 3) pointer.moved = true;
          if (pointer.dragId) {
            var rect = renderer.domElement.getBoundingClientRect();
            var n = new THREE.Vector2(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
            raycaster.setFromCamera(n, camera);
            var out = new THREE.Vector3(); if (raycaster.ray.intersectPlane(dragPlane, out)) {
              var o = selectedDef(); if (o) { state.objects[o.id].x = Math.max(-12, Math.min(12, Math.round(out.x * 10) / 10)); state.objects[o.id].z = Math.max(-10, Math.min(10, Math.round(out.z * 10) / 10)); applyObjectTransforms(); refreshSelection(); }
            }
            return;
          }
          if (pointer.orbitStart) {
            cam.yaw = pointer.orbitStart.yaw - dx * 0.006; cam.pitch = Math.max(state.level === 'interior' ? -0.05 : -0.1, Math.min(1.35, pointer.orbitStart.pitch + dy * 0.004));
          }
        }
        function onPointerUp(ev) {
          pointer.pointers.delete(ev.pointerId);
          if (pointer.panStart) { var pWasMoved = pointer.panStart.moved; pointer.panStart = null; pointer.down = false; try { renderer.domElement.releasePointerCapture(ev.pointerId); } catch (e) {} if (pWasMoved) { pointer.moved = true; return; } }
          if (pointer.pinch) {
            if (pointer.pointers.size < 2) pointer.pinch = null;
            pointer.down = false; pointer.dragId = ''; pointer.orbitStart = null; pointer.moved = true;
            try { renderer.domElement.releasePointerCapture(ev.pointerId); } catch (e) {}
            return;
          }
          if (!pointer.down) return;
          var wasDrag = !!pointer.dragId;
          pointer.down = false;
          if (wasDrag) { try { renderer.domElement.releasePointerCapture(ev.pointerId); } catch (e) {} pointer.dragId = ''; emitState(); renderControls(); return; }
          if (!pointer.moved) {
            var hit = pickAt(ev);
            if (hit) {
              var now = performance.now();
              if (now - pointer.lastClick < 340) {
                var def = [].concat(SURFACE_OBJECTS, INTERIOR_OBJECTS).filter(function (o) { return o.id === hit; })[0];
                if (def && def.interior && state.level === 'surface') { setLevel('interior'); pointer.lastClick = 0; return; }
              }
              pointer.lastClick = now; selectObject(hit);
            } else { selectObject(''); }
          }
          pointer.orbitStart = null;
        }
        function onWheel(ev) {
          ev.preventDefault();
          cam.dist = Math.max(state.level === 'interior' ? 4 : 7, Math.min(60, cam.dist * (1 + Math.sign(ev.deltaY) * 0.09)));
        }
        function onDblClick(ev) {
          var hit = pickAt(ev); var def = [].concat(SURFACE_OBJECTS, INTERIOR_OBJECTS).filter(function (o) { return o.id === hit; })[0];
          if (def && def.interior && state.level === 'surface') { selectObject(hit); setLevel('interior'); return; }
          if (def) { selectObject(hit); focusSelected(); }
        }
        renderer.domElement.addEventListener('pointerdown', onPointerDown);
        renderer.domElement.addEventListener('pointermove', onPointerMove);
        renderer.domElement.addEventListener('pointerup', onPointerUp);
        renderer.domElement.addEventListener('pointercancel', onPointerUp);
        renderer.domElement.addEventListener('wheel', onWheel, { passive: false });
        renderer.domElement.addEventListener('dblclick', onDblClick);
        var onContextMenu = function (e) { e.preventDefault(); };
        renderer.domElement.addEventListener('contextmenu', onContextMenu);
        disposeFns.push(function () { renderer.domElement.removeEventListener('pointerdown', onPointerDown); renderer.domElement.removeEventListener('pointermove', onPointerMove); renderer.domElement.removeEventListener('pointerup', onPointerUp); renderer.domElement.removeEventListener('pointercancel', onPointerUp); renderer.domElement.removeEventListener('wheel', onWheel); renderer.domElement.removeEventListener('dblclick', onDblClick); renderer.domElement.removeEventListener('contextmenu', onContextMenu); });
        var resizeObs = new ResizeObserver(function () { var w = canvasHost.clientWidth || 960, h = canvasHost.clientHeight || 540; camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h, false); });
        resizeObs.observe(canvasHost); disposeFns.push(function () { resizeObs.disconnect(); });
        var walkEnabled = false, autoRotate = false; var walkKeys = {};
        var walkKeyDown = function (ev) {
          if (!walkEnabled) return; if (ev.target && /INPUT|SELECT|TEXTAREA/.test(ev.target.tagName || '')) return;
          var k = String(ev.key || '').toLowerCase(); if (['w', 'a', 's', 'd', 'shift'].indexOf(k) < 0) return;
          ev.preventDefault(); walkKeys[k] = true;
        };
        var walkKeyUp = function (ev) { var k = String(ev.key || '').toLowerCase(); if (k === 'shift') walkKeys = {}; else delete walkKeys[k]; };
        var walkBlur = function () { walkKeys = {}; };
        window.addEventListener('keydown', walkKeyDown); window.addEventListener('keyup', walkKeyUp); window.addEventListener('blur', walkBlur);
        disposeFns.push(function () { window.removeEventListener('keydown', walkKeyDown); window.removeEventListener('keyup', walkKeyUp); window.removeEventListener('blur', walkBlur); });
        var ro = 0; var lastT = performance.now(); var fpsFrames = 0, fpsT0 = performance.now();
        var anim = function (now) { ro = requestAnimationFrame(anim); if (!renderer.domElement.isConnected) return; var dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
          fpsFrames++; if (now - fpsT0 >= 600) { var fps = Math.round(fpsFrames * 1000 / (now - fpsT0)); perfBadge.textContent = 'WebGL' + (softwareGpu ? ' 兼容' : '') + ' · ' + fps + ' FPS · 8K ' + (highResLoaded ? '就绪' : (highResLoading ? '加载中' : '按需')); fpsFrames = 0; fpsT0 = now; }
          if (camAnim) {
            var k = Math.min(1, (now - camAnim.t0) / camAnim.dur); var e = 1 - Math.pow(1 - k, 3);
            cam.yaw = camAnim.from.yaw + (camAnim.to.yaw - camAnim.from.yaw) * e; cam.pitch = camAnim.from.pitch + (camAnim.to.pitch - camAnim.from.pitch) * e; cam.dist = camAnim.from.dist + (camAnim.to.dist - camAnim.from.dist) * e; cam.target.lerpVectors(camAnim.from.target, camAnim.to.target, e);
            if (k >= 1) camAnim = null;
          }
          if (walkEnabled) {
            var wf = (walkKeys.w ? 1 : 0) - (walkKeys.s ? 1 : 0), ws = (walkKeys.d ? 1 : 0) - (walkKeys.a ? 1 : 0);
            if (wf || ws) {
              var wspd = (walkKeys.shift ? 4.2 : 2.4) * dt; var wfx = -Math.sin(cam.yaw), wfz = -Math.cos(cam.yaw); var wrx = Math.cos(cam.yaw), wrz = -Math.sin(cam.yaw);
              cam.target.x = Math.max(-5.4, Math.min(5.4, cam.target.x + (wfx * wf + wrx * ws) * wspd));
              cam.target.z = Math.max(-4.9, Math.min(4.9, cam.target.z + (wfz * wf + wrz * ws) * wspd));
              cam.target.y = Math.max(0.45, Math.min(2.6, cam.target.y));
            }
          }
          if (autoRotate && !pointer.down && (!pointer.pointers || pointer.pointers.size === 0) && !camAnim) cam.yaw += dt * 0.14;
          if (state.level === 'interior') {
            var o2baseAnim = 0.3 + (state.params.interiorLight / 100) * 2.2;
            interiorPoint.intensity = Number(state.params.oxygen) < 60 ? o2baseAnim * (0.5 + Math.abs(Math.sin(now * 0.006)) * 1.1) : o2baseAnim;
            interiorAmbient.intensity = Number(state.params.oxygen) < 60 ? 0.16 + Math.abs(Math.sin(now * 0.006)) * 0.18 : 0.15 + (state.params.interiorLight / 100) * 0.9;
          }
          updateCamera();
          earthMesh.rotation.y += dt * 0.06; moonLarge.rotation.y += dt * 0.025; spaceMoon.rotation.y += dt * 0.03; spaceGroupSurfaceEarth.rotation.y += dt * 0.04; moonEarth.rotation.y += dt * 0.05;
          if (earthCloudsMesh) earthCloudsMesh.rotation.y += dt * 0.075; earthNightMesh.rotation.y = earthMesh.rotation.y; skyDome.rotation.y += dt * 0.004; dustPoints.rotation.y += dt * 0.012; if (beacon) { beacon.scale.setScalar(1 + Math.sin(now * 0.006) * 0.35); beaconLight.intensity = 0.55 + Math.max(0, Math.sin(now * 0.006)) * 0.85; }
          pin.scale.setScalar(1 + Math.sin(now * 0.003) * 0.12); selectionRing.material.opacity = 0.65 + Math.sin(now * 0.005) * 0.25;
          Object.keys(statusLights).forEach(function (k) { var sl = statusLights[k]; var sv = state.objects[k]; if (!sl || !sv) return; var base = 0.72 + (Number(sv.efficiency) || 0) / 110; sl.scale.setScalar(base * (sv.status === 'warning' ? 0.95 + Math.abs(Math.sin(now * 0.006)) * 0.5 : 1)); });
          var rover = objectNodes['rover_1']; if (rover && state.level === 'surface' && state.selectedId !== 'rover_1') { var rv = state.objects['rover_1']; rover.position.x = rv.x + Math.sin(now * 0.00055) * 0.35; rover.rotation.y = (rv.rot || 0) * Math.PI / 180 + Math.sin(now * 0.00055) * 0.18; }
          var dish = objectNodes['comm_tower']; if (dish) dish.rotation.y = Math.sin(now * 0.0004) * 0.16;
          var h1 = objectNodes['astronaut_1']; if (h1) h1.position.y = Math.max(0, Math.sin(now * 0.0018) * 0.035);
          renderer.render(scene, camera);
        };
        applySceneParams(); updateCamera(); setLevel(state.level);
        if (state.selectedId && currentDefs().some(function (o) { return o.id === state.selectedId; })) applyObjectTransforms();
        anim(performance.now());
        var ctxLost = false;
        renderer.domElement.addEventListener('webglcontextlost', function (ev) { ev.preventDefault(); if (ctxLost) return; ctxLost = true; try { root.setAttribute('data-moon-webgl-lost', String((ev && ev.statusMessage) || 'context_lost')); } catch (e) {} try { throw new Error('WebGL 上下文丢失'); } catch (e) { showFatal(e); } });
        function showFatal(err) { try { root.classList.add('moon-fatal'); } catch (e) {} try { handle && handle.fallback && handle.fallback(err); } catch (e) {} }
        return {
          engine: 'three-webgl', scene: scene, camera: camera, renderer: renderer,
          setLevel: function (id) { setLevel(id); applySceneParams(); },
          setInteriorZone: setInteriorZone,
          focusSelected: focusSelected,
          resetView: resetView,
          screenshot: screenshot,
          setWalkMode: function (on) { walkEnabled = !!on; walkKeys = {}; if (walkEnabled) { camAnim = null; cam.dist = Math.max(3.8, Math.min(5.2, cam.dist || 4.4)); cam.pitch = Math.max(-0.02, Math.min(0.35, cam.pitch)); cam.target.y = Math.max(0.8, Math.min(2.0, cam.target.y)); } },
          setWalkKey: function (key, on) { var k = String(key || '').toLowerCase(); if (['w', 'a', 's', 'd', 'shift'].indexOf(k) < 0) return; if (on) walkKeys[k] = true; else delete walkKeys[k]; },
          setGridVisible: function (on) { gridHelper.visible = !!on; },
          setCamera: function (pose) {
            if (!pose || typeof pose !== 'object') return;
            var cv = function (v, lo, hi, fb) { var n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fb; };
            cam.yaw = cv(pose.yaw, -100, 100, cam.yaw);
            cam.pitch = cv(pose.pitch, state.level === 'interior' ? -0.05 : -0.1, 1.35, cam.pitch);
            cam.dist = cv(pose.dist, state.level === 'interior' ? 4 : 6.5, 60, cam.dist);
            var ct = pose.target && typeof pose.target === 'object' ? pose.target : {};
            cam.target.x = cv(ct.x, -18, 18, cam.target.x); cam.target.y = cv(ct.y, 0.2, 15, cam.target.y); cam.target.z = cv(ct.z, -18, 18, cam.target.z);
            camAnim = null; updateCamera();
          },
          setAutoRotate: function (on) { autoRotate = !!on; },
          setLabelsVisible: function (on) { labelsVisible = !!on; Object.keys(labelSprites).forEach(function (k) { if (labelSprites[k]) labelSprites[k].visible = labelsVisible; }); },
          applyParams: applySceneParams,
          applyObjectTransforms: function () { applyObjectTransforms(); },
          refreshSelection: function () { applyObjectTransforms(); },
          getCamera: function () { return cam; },
          dispose: function () { cancelAnimationFrame(ro); disposeFns.forEach(function (f) { try { f(); } catch (e) {} }); disposables.forEach(function (d) { try { d.dispose && d.dispose(); } catch (e) {} }); try { renderer.dispose(); } catch (e) {} if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement); },
          getDebug: function () { return { engine: 'three-webgl', level: state.level, selectedId: state.selectedId, objects: interactive.length, contextLost: ctxLost, softwareGpu: softwareGpu, gpuRenderer: gpuRenderer, shadowMaps: !softwareGpu, highResLoaded: highResLoaded }; }
        };
      }

      function initCanvas2D() {
        var canvas = document.createElement('canvas'); canvas.className = 'moon-2d-canvas'; canvas.width = 960; canvas.height = 540; canvas.setAttribute('aria-label', '月面基地多尺度数字孪生场景'); canvas.tabIndex = 0;
        canvasHost.appendChild(canvas);
        var ctx = canvas.getContext('2d', { willReadFrequently: true });
        var baseBackingDpr = Math.min(window.devicePixelRatio || 1, 2);
        function resizeBacking() {
          var qScale = Math.max(0.5, Math.min(2, (Number(state.params.quality) || 100) / 100));
          var effDpr = Math.min(2.5, baseBackingDpr * qScale);
          var w = Math.round(960 * effDpr), h = Math.round(540 * effDpr);
          if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        }
        var backingObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(function () { resizeBacking(); }) : null;
        if (backingObs) backingObs.observe(canvasHost);
        disposeFns.push(function () { if (backingObs) backingObs.disconnect(); });
        var hitBoxes = []; var raf = 0; var dragId = ''; var dragOffset = { x: 0, z: 0 }; var pointerDown = null; var lastClick = 0; var focusPulseId = ''; var focusPulseUntil = 0;
        var canvasTextures = { moon: null, earth: null, clouds: null, stars: null }; var canvasTextureMode = { moon: '', earth: '', clouds: '', stars: '' }; var canvasTextureSeq = { moon: 0, earth: 0, clouds: 0, stars: 0 }; var canvasHighResStarted = false; var canvasContain = false;
        function stars() { var arr = []; var s = 4711; function rnd() { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; } for (var i = 0; i < 360; i++) arr.push({ x: rnd() * 960, y: rnd() * 540, r: rnd() * 1.4 + 0.3, a: 0.35 + rnd() * 0.65, tw: rnd() * 6 }); return arr; }
        var starArr = stars();
        var starCache = document.createElement('canvas'); starCache.width = 960; starCache.height = 540;
        function renderStarCache() {
          var sc = starCache.getContext('2d'); sc.globalAlpha = 1; sc.fillStyle = '#02040b'; sc.fillRect(0, 0, 960, 540);
          if (canvasTextures.stars) sc.drawImage(canvasTextures.stars, 0, 0, 960, 540);
          else starArr.forEach(function (s, i) { sc.globalAlpha = Math.max(0.2, s.a); sc.fillStyle = i % 9 === 0 ? '#9bd6ff' : '#f1f6ff'; sc.beginPath(); sc.arc(s.x, s.y, s.r, 0, Math.PI * 2); sc.fill(); });
          sc.globalAlpha = 1;
        }
        function loadCanvasTexture(key, src) {
          var seq = (canvasTextureSeq[key] || 0) + 1; canvasTextureSeq[key] = seq;
          function applyTex(tex, mode) {
            if (canvasTextureSeq[key] !== seq) { try { if (tex && tex.close) tex.close(); } catch (e) {} return; }
            canvasTextures[key] = tex; canvasTextureMode[key] = mode; if (key === 'stars') renderStarCache();
          }
          function loadImgFallback() {
            var img = new Image(); img.decoding = 'async';
            img.onload = function () { applyTex(img, 'img'); };
            img.src = src;
          }
          var maxW = key === 'stars' ? 2048 : (src.indexOf('8k_') >= 0 ? 4096 : 0);
          if (maxW && window.createImageBitmap && window.fetch) {
            fetch(src, { credentials: 'same-origin' }).then(function (r) {
              if (!r.ok) throw new Error('http_' + r.status);
              return r.blob();
            }).then(function (blob) {
              var opts = { resizeWidth: maxW, resizeHeight: Math.round(maxW / 2), resizeQuality: 'high' };
              return createImageBitmap(blob, opts);
            }).then(function (bmp) { applyTex(bmp, 'bitmap'); }).catch(function () { loadImgFallback(); });
          } else loadImgFallback();
        }
        renderStarCache();
        loadCanvasTexture('moon', '/assets/img/moon/2k_moon.jpg');
        loadCanvasTexture('earth', '/assets/img/moon/2k_earth_daymap.jpg');
        loadCanvasTexture('clouds', '/assets/img/moon/2k_earth_clouds.jpg');
        loadCanvasTexture('stars', '/assets/img/moon/8k_stars_milky_way.jpg');
        function ensureCanvasHighResTextures() {
          if (canvasHighResStarted || Number(state.params.quality) < 150) return; canvasHighResStarted = true;
          loadCanvasTexture('moon', '/assets/img/moon/8k_moon.jpg');
          loadCanvasTexture('earth', '/assets/img/moon/8k_earth_daymap.jpg');
        }
        function drawStars(t) { ctx.drawImage(starCache, 0, 0); }
        function drawEarth(cx, cy, r, t) {
          if (canvasTextures.earth) {
            var eimg = canvasTextures.earth; var ecrop = Math.min(eimg.width, eimg.height);
            var esx = Math.max(0, (eimg.width - ecrop) * 0.72 + Math.sin(t * 0.00004) * ecrop * 0.04);
            ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
            ctx.drawImage(eimg, esx, (eimg.height - ecrop) / 2, ecrop, ecrop, cx - r, cy - r, r * 2, r * 2);
            if (canvasTextures.clouds) {
              var cimg = canvasTextures.clouds; var ccrop = Math.min(cimg.width, cimg.height);
              var csx = Math.max(0, (cimg.width - ccrop) * 0.68 + Math.sin(t * 0.00006) * ccrop * 0.045);
              ctx.globalAlpha = 0.5; ctx.drawImage(cimg, csx, (cimg.height - ccrop) / 2, ccrop, ccrop, cx - r, cy - r, r * 2, r * 2); ctx.globalAlpha = 1;
            }
            var es = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, r * 0.1, cx, cy, r * 1.05);
            es.addColorStop(0, 'rgba(255,255,255,.16)'); es.addColorStop(0.58, 'rgba(255,255,255,0)'); es.addColorStop(1, 'rgba(2,8,28,.82)');
            ctx.fillStyle = es; ctx.fillRect(cx - r, cy - r, r * 2, r * 2); ctx.restore();
            ctx.strokeStyle = 'rgba(110,190,255,.55)'; ctx.lineWidth = Math.max(2, r * 0.06); ctx.beginPath(); ctx.arc(cx, cy, r * 1.03, 0, Math.PI * 2); ctx.stroke();
            return;
          }
          var g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, r * 0.1, cx, cy, r); g.addColorStop(0, '#4aa8ff'); g.addColorStop(0.55, '#1359b5'); g.addColorStop(1, '#061a48');
          ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip(); ctx.fillStyle = g; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
          ctx.fillStyle = 'rgba(70,155,92,.78)';
          [[-0.4, -0.15, 0.34, 0.18], [0.12, -0.3, 0.3, 0.15], [0.34, 0.12, 0.2, 0.24], [-0.18, 0.3, 0.26, 0.15]].forEach(function (c, i) { ctx.beginPath(); ctx.ellipse(cx + (c[0] + Math.sin(t * 0.00007 + i) * 0.03) * r, cy + c[1] * r, c[2] * r, c[3] * r, i * 0.5, 0, Math.PI * 2); ctx.fill(); });
          ctx.fillStyle = 'rgba(255,255,255,.22)'; for (var k = 0; k < 7; k++) { ctx.beginPath(); ctx.ellipse(cx + Math.sin(k * 2.1 + t * 0.0001) * r * 0.55, cy + Math.cos(k * 1.7) * r * 0.55, r * 0.22, r * 0.05, k * 0.4, 0, Math.PI * 2); ctx.fill(); }
          ctx.restore();
          ctx.strokeStyle = 'rgba(110,190,255,.55)'; ctx.lineWidth = Math.max(2, r * 0.06); ctx.beginPath(); ctx.arc(cx, cy, r * 1.03, 0, Math.PI * 2); ctx.stroke();
        }
        function drawMoonCircle(cx, cy, r) {
          if (canvasTextures.moon) {
            var mimg = canvasTextures.moon; var mcrop = Math.min(mimg.width, mimg.height);
            var msx = Math.max(0, (mimg.width - mcrop) * 0.5), msy = Math.max(0, (mimg.height - mcrop) * 0.5);
            ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
            ctx.drawImage(mimg, msx, msy, mcrop, mcrop, cx - r, cy - r, r * 2, r * 2);
            var mshade = ctx.createRadialGradient(cx - r * 0.34, cy - r * 0.36, r * 0.12, cx, cy, r * 1.04);
            mshade.addColorStop(0, 'rgba(255,255,255,.14)'); mshade.addColorStop(0.58, 'rgba(0,0,0,0)'); mshade.addColorStop(1, 'rgba(2,5,12,.84)');
            ctx.fillStyle = mshade; ctx.fillRect(cx - r, cy - r, r * 2, r * 2); ctx.restore();
            ctx.strokeStyle = 'rgba(150,180,220,.32)'; ctx.lineWidth = Math.max(1.5, r * 0.02); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
            return;
          }
          var g = ctx.createRadialGradient(cx - r * 0.38, cy - r * 0.35, r * 0.05, cx, cy, r * 1.05); g.addColorStop(0, '#d2d5dc'); g.addColorStop(0.55, '#8b909a'); g.addColorStop(1, '#333843');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
          ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
          var s = 9923; function rnd() { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }
          for (var i = 0; i < 46; i++) { var a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * r, rr = r * (0.035 + rnd() * 0.12); var x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d; ctx.fillStyle = 'rgba(46,50,58,.3)'; ctx.beginPath(); ctx.ellipse(x, y, rr * 1.25, rr, a, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = 'rgba(225,228,234,.28)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.ellipse(x - rr * 0.1, y - rr * 0.1, rr * 1.1, rr * 0.85, a, 0, Math.PI * 2); ctx.stroke(); }
          ctx.restore();
        }
        function worldToScreen(x, z, level) {
          if (level === 'space') return { x: 480 + x * 24, y: 270 - z * 22 };
          if (level === 'moon') return { x: 480 + x * 24, y: 270 - z * 22 };
          return { x: 480 + x * 26, y: 320 + z * 16 + x * 2.6 };
        }
        function altitudePx(o, level) { return level === 'interior' ? o.h * 36 : o.h * 22; }
        function drawLabel(text, x, y, color, active) {
          if (!labelsVisible) return;
          ctx.font = '600 12px system-ui,sans-serif'; var w = ctx.measureText(text).width + 16;
          ctx.fillStyle = active ? 'rgba(16,82,128,.92)' : 'rgba(5,14,28,.78)'; ctx.strokeStyle = active ? '#67e8ff' : 'rgba(100,170,230,.55)'; ctx.lineWidth = 1;
          ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x - w / 2, y - 20, w, 19, 6); else ctx.rect(x - w / 2, y - 20, w, 19); ctx.fill(); ctx.stroke();
          ctx.fillStyle = active ? '#f0fbff' : '#d7e8f8'; ctx.textAlign = 'center'; ctx.fillText(text, x, y - 7);
        }
        function drawObject2D(o, saved, level, t) {
          var p = worldToScreen(saved.x, saved.z, level); var w = o.w * 26 * (saved.scale || 1); var h = altitudePx(o, level) * (saved.scale || 1);
          var selected = state.selectedId === o.id; var baseX = p.x, baseY = p.y;
          if (level === 'surface') {
            var sunElS = Number(state.params.sunAngle) || 0, sunAzS = Number(state.params.sunAzimuth) || 0;
            var sunDay = Math.max(0, Math.min(1, (sunElS + 5) / 55));
            if (sunDay > 0.02) {
              var azR = sunAzS * Math.PI / 180; var shX = baseX - Math.cos(azR) * h * 0.42, shY = baseY + 4 - Math.sin(azR) * h * 0.05;
              ctx.save(); ctx.fillStyle = 'rgba(12,16,24,' + (0.12 + 0.22 * sunDay) + ')'; ctx.beginPath(); ctx.ellipse(shX, shY, Math.max(10, w * 0.58), Math.max(4, h * 0.13), -Math.cos(azR) * 0.25, 0, Math.PI * 2); ctx.fill(); ctx.restore();
            }
          }
          ctx.save(); ctx.translate(baseX, baseY); if (saved.rot) ctx.rotate(saved.rot * Math.PI / 180);
          var col = o.color || '#d7dee8';
          if (level === 'interior') {
            // 透视地板上的简化室内物体
            if (o.kind === 'human') {
              var giNow = Math.max(0.5, Number(state.params.gravity) || 1.62); var ibob = Math.sin(t * 0.0026 * Math.sqrt(giNow / 1.62) + (o.id === 'astronaut_sci' ? 1.7 : 0)) * (2.4 / giNow);
              ctx.save(); ctx.translate(0, ibob);
              ctx.fillStyle = '#3a7bd5'; ctx.fillRect(-w * 0.12, -h * 0.58, w * 0.24, h * 0.38); ctx.fillStyle = '#e8c4a7'; ctx.beginPath(); ctx.arc(0, -h * 0.68, w * 0.16, 0, Math.PI * 2); ctx.fill();
              ctx.fillStyle = '#d8dee8'; ctx.fillRect(-w * 0.12, -h * 0.42, w * 0.1, h * 0.42); ctx.fillRect(w * 0.02, -h * 0.42, w * 0.1, h * 0.42);
              ctx.restore();
            } else if (o.kind === 'console') {
              ctx.fillStyle = '#26303d'; ctx.fillRect(-w / 2, -h, w, h * 0.72); ctx.fillStyle = '#1b6eb8'; [-0.3, 0, 0.3].forEach(function (d) { ctx.fillRect(d * w - w * 0.12, -h * 0.92, w * 0.24, h * 0.34); });
            } else if (o.kind === 'rack') { ctx.fillStyle = col; ctx.fillRect(-w / 2, -h, w, h); ctx.fillStyle = '#39d6ff'; for (var r = 0; r < 4; r++) ctx.fillRect(-w * 0.33, -h * 0.9 + r * h * 0.2, w * 0.66, h * 0.09); }
            else if (o.kind === 'hydro') { ctx.fillStyle = '#2b3b32'; ctx.fillRect(-w / 2, -h * 0.2, w, h * 0.2); ctx.fillStyle = '#4fd17d'; for (var k = 0; k < 7; k++) { ctx.beginPath(); ctx.arc(-w / 2 + (k + 0.5) * w / 7, -h * 0.28, w * 0.06, 0, Math.PI * 2); ctx.fill(); } }
            else if (o.kind === 'bed') { ctx.fillStyle = col; ctx.fillRect(-w / 2, -h * 0.35, w, h * 0.35); ctx.fillStyle = '#b8c9df'; ctx.fillRect(-w * 0.15, -h * 0.45, w * 0.65, h * 0.14); }
            else { ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(0, -h * 0.3, w / 2, h * 0.3, 0, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#2c3645'; ctx.fillRect(-w * 0.05, -h * 0.25, w * 0.1, h * 0.25); }
          } else {
            // 月面对象绘制
            if (o.kind === 'habitat') {
              var grad = ctx.createLinearGradient(-w / 2, -h, w / 2, 0); grad.addColorStop(0, '#f2f5fa'); grad.addColorStop(0.5, col); grad.addColorStop(1, '#5d6879');
              ctx.fillStyle = grad; ctx.beginPath(); ctx.ellipse(0, -h * 0.42, w * 0.42, h * 0.52, 0, Math.PI, 0); ctx.lineTo(w * 0.42, -h * 0.08); ctx.lineTo(-w * 0.42, -h * 0.08); ctx.closePath(); ctx.fill();
              ctx.fillStyle = '#2d3747'; ctx.fillRect(-w * 0.44, -h * 0.12, w * 0.88, h * 0.12);
              ctx.fillStyle = 'rgba(86,210,255,.85)'; ctx.fillRect(-w * 0.16, -h * 0.36, w * 0.32, h * 0.11);
              var nightGlow = Math.max(0, Math.min(1, (12 - (Number(state.params.sunAngle) || 0)) / 28));
              if (nightGlow > 0.05) {
                var wg = ctx.createRadialGradient(0, -h * 0.32, 1, 0, -h * 0.32, w * 0.34); wg.addColorStop(0, 'rgba(255,205,130,' + (0.28 + 0.42 * nightGlow) + ')'); wg.addColorStop(1, 'rgba(255,190,100,0)');
                ctx.fillStyle = wg; ctx.fillRect(-w * 0.35, -h * 0.56, w * 0.7, h * 0.42);
                ctx.fillStyle = 'rgba(255,214,145,' + (0.45 + 0.4 * nightGlow) + ')'; ctx.fillRect(-w * 0.1, -h * 0.35, w * 0.07, h * 0.08); ctx.fillRect(w * 0.03, -h * 0.35, w * 0.07, h * 0.08);
              }
              ctx.strokeStyle = 'rgba(100,210,255,.45)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(0, -h * 0.08, w * 0.46, h * 0.08, 0, 0, Math.PI * 2); ctx.stroke();
              // 拱形骨架
              ctx.strokeStyle = 'rgba(50,62,78,.3)'; for (var b = -2; b <= 2; b++) { ctx.beginPath(); ctx.ellipse(b * w * 0.08, -h * 0.42, w * 0.38, h * 0.5, 0, Math.PI, Math.PI * 1.5); ctx.stroke(); }
            } else if (o.kind === 'airlock') {
              ctx.fillStyle = col; ctx.fillRect(-w * 0.45, -h * 0.8, w * 0.9, h * 0.72); ctx.fillStyle = '#334050'; ctx.fillRect(-w * 0.36, -h * 0.68, w * 0.72, h * 0.58); ctx.fillStyle = 'rgba(80,200,255,.7)'; ctx.fillRect(-w * 0.1, -h * 0.58, w * 0.2, h * 0.24);
            } else if (o.kind === 'solar') {
              var sunEl2 = Number(state.params.sunAngle) || 0; var sunAz2 = Number(state.params.sunAzimuth) || 0;
              var solarSkew = -0.18 - Math.max(0, Math.min(1, (sunEl2 + 20) / 110)) * 0.34;
              var solarW = w * (0.72 + Math.abs(Math.cos(sunAz2 * Math.PI / 180)) * 0.28);
              var sunLit = 0.1 + 0.36 * Math.max(0, Math.min(1, (sunEl2 + 10) / 80));
              ctx.save(); ctx.transform(1, 0, solarSkew, 0.5, 0, 0);
              var panelGrad = ctx.createLinearGradient(-solarW / 2, -h, solarW / 2, -h * 0.38); panelGrad.addColorStop(0, 'rgba(27,74,141,1)'); panelGrad.addColorStop(0.55, 'rgba(30,92,168,1)'); panelGrad.addColorStop(1, 'rgba(24,66,126,1)');
              ctx.fillStyle = panelGrad; ctx.fillRect(-solarW / 2, -h, solarW, h * 0.62);
              ctx.fillStyle = 'rgba(170,225,255,' + sunLit + ')'; ctx.fillRect(-solarW / 2, -h, solarW, h * 0.12);
              ctx.strokeStyle = 'rgba(140,195,255,.65)'; ctx.lineWidth = 1; for (var gx = 0; gx <= 8; gx++) { ctx.beginPath(); ctx.moveTo(-solarW / 2 + gx * solarW / 8, -h); ctx.lineTo(-solarW / 2 + gx * solarW / 8, -h * 0.38); ctx.stroke(); } for (var gy = 0; gy <= 3; gy++) { ctx.beginPath(); ctx.moveTo(-solarW / 2, -h + gy * h * 0.2); ctx.lineTo(solarW / 2, -h + gy * h * 0.2); ctx.stroke(); } ctx.restore();
              ctx.fillStyle = '#313c4a'; ctx.fillRect(-w * 0.04, -h * 0.42, w * 0.08, h * 0.42);
            } else if (o.kind === 'comm') {
              ctx.strokeStyle = col; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -h); ctx.stroke();
              ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(0, -h * 0.9, w * 0.45, h * 0.15, -0.3, 0, Math.PI * 2); ctx.fill();
              ctx.fillStyle = '#66d9ff'; ctx.beginPath(); ctx.arc(0, -h * 1.04, 4, 0, Math.PI * 2); ctx.fill();
              ctx.strokeStyle = 'rgba(90,190,255,.35)'; ctx.beginPath(); ctx.arc(0, -h, w * 0.5 + Math.sin(t * 0.004) * 6, 0, Math.PI * 2); ctx.stroke();
            } else if (o.kind === 'rover') {
              ctx.fillStyle = col; ctx.fillRect(-w / 2, -h * 0.62, w, h * 0.34); ctx.fillStyle = '#303b49'; ctx.fillRect(-w * 0.25, -h * 0.82, w * 0.42, h * 0.28); ctx.fillStyle = '#62d8ff'; ctx.fillRect(-w * 0.2, -h * 0.76, w * 0.26, h * 0.13);
              ctx.fillStyle = '#1d242d'; [-0.32, 0.32].forEach(function (d) { [-0.28, 0.28].forEach(function (z) { ctx.beginPath(); ctx.arc(d * w, -h * 0.18 + z * h * 0.26, h * 0.18, 0, Math.PI * 2); ctx.fill(); }); });
            } else if (o.kind === 'cargo') {
              ctx.fillStyle = col; ctx.fillRect(-w / 2, -h, w, h); ctx.fillStyle = '#8e9cac'; ctx.fillRect(-w / 2, -h * 0.85, w, h * 0.1); ctx.fillStyle = '#3d83c4'; ctx.fillRect(-w * 0.28, -h * 0.78, w * 0.08, h * 0.72); ctx.fillRect(w * 0.2, -h * 0.78, w * 0.08, h * 0.72);
            } else if (o.kind === 'human') {
              var gNow = Math.max(0.5, Number(state.params.gravity) || 1.62);
              var bob = Math.sin(t * 0.003 * Math.sqrt(gNow / 1.62) + (o.id === 'astronaut_2' ? 2 : 0)) * (3.4 / gNow);
              ctx.fillStyle = '#eef3fa'; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-w * 0.28, -h * 0.76 + bob, w * 0.56, h * 0.42, 5) : ctx.rect(-w * 0.28, -h * 0.76 + bob, w * 0.56, h * 0.42); ctx.fill();
              ctx.beginPath(); ctx.arc(0, -h * 0.84 + bob, w * 0.3, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#193a59'; ctx.beginPath(); ctx.arc(0, -h * 0.84 + bob, w * 0.2, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#6fe2ff'; ctx.fillRect(-w * 0.14, -h * 0.89 + bob, w * 0.28, h * 0.08);
              ctx.fillStyle = '#dfe7f0'; ctx.fillRect(-w * 0.22, -h * 0.36 + bob, w * 0.16, h * 0.36); ctx.fillRect(w * 0.06, -h * 0.36 + bob, w * 0.16, h * 0.36);
            } else if (o.kind === 'pad') {
              ctx.strokeStyle = 'rgba(105,213,255,.8)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(0, -h * 0.2, w / 2, h * 0.35, 0, 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = 'rgba(60,80,100,.55)'; ctx.beginPath(); ctx.ellipse(0, -h * 0.2, w * 0.42, h * 0.28, 0, 0, Math.PI * 2); ctx.fill();
            }
          }
          ctx.restore();
          if ((saved.status === 'warning' || Number(saved.efficiency) < 60)) { var alertPulse = 0.45 + Math.abs(Math.sin(t * 0.006)) * 0.5; ctx.strokeStyle = 'rgba(255,145,69,' + alertPulse + ')'; ctx.lineWidth = 2; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.ellipse(baseX, baseY + 4, Math.max(26, w * 0.62), Math.max(10, h * 0.19), 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
          if (focusPulseId === o.id && t < focusPulseUntil) { var fp = 1 - (focusPulseUntil - t) / 1800; ctx.save(); ctx.strokeStyle = 'rgba(111,228,255,' + (1 - fp * 0.55) + ')'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.ellipse(baseX, baseY - h * 0.45, Math.max(28, w * 0.58) * (1 + fp * 0.35), Math.max(16, h * 0.46) * (1 + fp * 0.35), 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
          if (selected) { ctx.strokeStyle = '#5be4ff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.ellipse(baseX, baseY + 4, Math.max(22, w * 0.55), Math.max(8, h * 0.16), 0, 0, Math.PI * 2); ctx.stroke(); }
          drawLabel(o.name, baseX, baseY - h - 4, selected ? '#6fe4ff' : 'rgba(90,170,230,.55)', selected);
          var sDot = statusColor(saved.status || 'online'); ctx.fillStyle = sDot; ctx.beginPath(); ctx.arc(baseX + Math.max(18, w * 0.45), baseY - h - 14, 4.2 + (Number(saved.efficiency) || 0) / 160, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.lineWidth = 1; ctx.stroke();
          hitBoxes.push({ id: o.id, x: baseX - Math.max(w, 42) / 2, y: baseY - h - 24, w: Math.max(w, 42), h: h + 32 });
        }
        var canvasFpsFrames = 0, canvasFpsT0 = performance.now();
        function draw() {
          resizeBacking(); ensureCanvasHighResTextures(); var fpsNow = performance.now(); canvasFpsFrames++; if (fpsNow - canvasFpsT0 >= 600) { perfBadge.textContent = 'Canvas 2D · ' + Math.round(canvasFpsFrames * 1000 / (fpsNow - canvasFpsT0)) + ' FPS'; canvasFpsFrames = 0; canvasFpsT0 = fpsNow; }
          var sx = canvas.width / 960, sy = canvas.height / 540; ctx.setTransform(sx, 0, 0, sy, 0, 0);
          ctx.clearRect(0, 0, 960, 540); hitBoxes = [];
          var t = performance.now(); var p = state.params;
          if (state.level === 'space') {
            var bg = ctx.createLinearGradient(0, 0, 0, 540); bg.addColorStop(0, '#02040b'); bg.addColorStop(1, '#061021'); ctx.fillStyle = bg; ctx.fillRect(0, 0, 960, 540); drawStars(t);
            drawEarth(670, 220, 128, t); drawMoonCircle(246, 320, 62);
            ctx.fillStyle = 'rgba(255,240,200,.95)'; ctx.shadowColor = 'rgba(255,180,70,.8)'; ctx.shadowBlur = 40; ctx.beginPath(); ctx.arc(120, 130, 27, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
            ctx.strokeStyle = 'rgba(105,160,255,.28)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(480, 270, 330, 105, 0.18, 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = 'rgba(90,210,255,.9)'; ctx.beginPath(); ctx.arc(276, 286, 6 + Math.sin(t * 0.005) * 1.5, 0, Math.PI * 2); ctx.fill();
            drawLabel('地球 · Earth', 670, 84, '#6fd8ff', false); drawLabel('月球 · Moon', 246, 244, '#6fd8ff', false); drawLabel('太阳 · Solar', 120, 94, '#ffd27a', false);
            hitBoxes.push({ id: 'space_moon', x: 180, y: 250, w: 140, h: 140 }); hitBoxes.push({ id: 'space_earth', x: 535, y: 85, w: 270, h: 270 });
          } else if (state.level === 'moon') {
            var bg2 = ctx.createRadialGradient(480, 270, 40, 480, 270, 520); bg2.addColorStop(0, '#0a1730'); bg2.addColorStop(1, '#02040b'); ctx.fillStyle = bg2; ctx.fillRect(0, 0, 960, 540); drawStars(t);
            drawEarth(90, 110, 42, t); drawMoonCircle(480, 288, 196);
            ctx.fillStyle = '#f1f6ff'; ctx.fillText('', 0, 0);
            ctx.strokeStyle = '#5be4ff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(590, 228, 12, 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = '#5be4ff'; ctx.beginPath(); ctx.arc(590, 228, 4 + Math.sin(t * 0.005) * 1.5, 0, Math.PI * 2); ctx.fill();
            drawLabel('阿尔法基地 · 月面', 590, 194, '#6fe4ff', true); drawLabel('月球 · 高分辨率月面', 420, 500, '#c9dcf5', false);
            hitBoxes.push({ id: 'moon_surface', x: 300, y: 105, w: 360, h: 370 });
          } else if (state.level === 'surface') {
            var sky = ctx.createLinearGradient(0, 0, 0, 330); sky.addColorStop(0, '#02030a'); sky.addColorStop(0.7, '#0a1020'); sky.addColorStop(1, '#252a37'); ctx.fillStyle = sky; ctx.fillRect(0, 0, 960, 540); drawStars(t);
            var horizon = 246;
            var sunAzSky = Number(p.sunAzimuth) || 0, sunElSky = Number(p.sunAngle) || 0;
            if (sunElSky > -15 && sunElSky < 35) {
              var hg = ctx.createLinearGradient(0, horizon - 85, 0, horizon + 8); var hGa = Math.sin(Math.max(0, Math.min(1, (sunElSky + 15) / 50)) * Math.PI) * 0.24;
              hg.addColorStop(0, 'rgba(255,176,104,0)'); hg.addColorStop(0.72, 'rgba(255,176,104,' + hGa + ')'); hg.addColorStop(1, 'rgba(255,210,160,' + (hGa * 0.55) + ')');
              ctx.fillStyle = hg; ctx.fillRect(0, horizon - 88, 960, 100);
            }
            if (sunElSky > -6) {
              var sunX = 90 + (((sunAzSky + 180) % 360 + 360) % 360) / 360 * 780; var sunY = horizon - 24 - Math.max(0, sunElSky) * 1.7;
              var sg = ctx.createRadialGradient(sunX, sunY, 2, sunX, sunY, 96); sg.addColorStop(0, 'rgba(255,246,214,.95)'); sg.addColorStop(0.16, 'rgba(255,214,145,.55)'); sg.addColorStop(1, 'rgba(255,180,90,0)');
              ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sunX, sunY, 96, 0, Math.PI * 2); ctx.fill();
              ctx.fillStyle = sunElSky < 10 ? '#ffd49a' : '#fff4d0'; ctx.beginPath(); ctx.arc(sunX, sunY, 15 + Math.max(0, sunElSky) * 0.045, 0, Math.PI * 2); ctx.fill();
            }
            drawEarth(800, 95, 40, t);
            ctx.fillStyle = '#1a1e28'; ctx.beginPath(); ctx.moveTo(0, horizon); for (var x = 0; x <= 960; x += 40) ctx.lineTo(x, horizon - Math.sin(x * 0.017) * 16 - Math.cos(x * 0.008) * 10); ctx.lineTo(960, 540); ctx.lineTo(0, 540); ctx.fill();
            var groundGrad = ctx.createLinearGradient(0, horizon, 0, 540); groundGrad.addColorStop(0, '#8e939d'); groundGrad.addColorStop(0.5, '#6d727c'); groundGrad.addColorStop(1, '#474c57'); ctx.fillStyle = groundGrad; ctx.beginPath(); ctx.moveTo(0, horizon + 14); for (var x2 = 0; x2 <= 960; x2 += 30) ctx.lineTo(x2, horizon + 8 + Math.sin(x2 * 0.012) * 9); ctx.lineTo(960, 540); ctx.lineTo(0, 540); ctx.fill();
            if (canvasTextures.moon) {
              ctx.save(); ctx.beginPath(); ctx.moveTo(0, horizon + 14); for (var x3 = 0; x3 <= 960; x3 += 30) ctx.lineTo(x3, horizon + 8 + Math.sin(x3 * 0.012) * 9); ctx.lineTo(960, 540); ctx.lineTo(0, 540); ctx.closePath(); ctx.clip();
              var gm = canvasTextures.moon; var gmc = Math.min(gm.width, gm.height);
              ctx.globalAlpha = 0.55; ctx.drawImage(gm, gm.width * 0.25, gm.height * 0.35, gmc * 0.5, gmc * 0.5, 0, horizon, 960, 540 - horizon); ctx.globalAlpha = 1;
              var gfade = ctx.createLinearGradient(0, horizon, 0, 540); gfade.addColorStop(0, 'rgba(142,147,157,.52)'); gfade.addColorStop(1, 'rgba(35,38,45,.22)');
              ctx.fillStyle = gfade; ctx.fillRect(0, horizon, 960, 540 - horizon); ctx.restore();
            }
            // 月面陨石坑
            [[120, 410, 70, 16], [330, 480, 95, 20], [770, 440, 85, 18], [870, 360, 52, 12], [530, 510, 70, 14], [650, 380, 42, 9]].forEach(function (c, i) { var cg = ctx.createRadialGradient(c[0] - c[2] * 0.2, c[1] - c[3] * 0.4, 2, c[0], c[1], c[2]); cg.addColorStop(0, 'rgba(40,44,52,.5)'); cg.addColorStop(0.75, 'rgba(64,69,78,.36)'); cg.addColorStop(1, 'rgba(180,184,192,0)'); ctx.fillStyle = cg; ctx.beginPath(); ctx.ellipse(c[0], c[1], c[2], c[3], 0, 0, Math.PI * 2); ctx.fill(); });
            if (gridVisible) {
              ctx.save(); ctx.strokeStyle = 'rgba(95,190,235,.28)'; ctx.lineWidth = 1;
              for (var gy = horizon + 28; gy <= 528; gy += 28) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(960, gy); ctx.stroke(); }
              for (var gx = 0; gx <= 960; gx += 60) { ctx.beginPath(); ctx.moveTo(480 + (gx - 480) * 0.16, horizon + 14); ctx.lineTo(gx, 540); ctx.stroke(); }
              ctx.restore();
            }
            var list = SURFACE_OBJECTS.map(function (o) { return { o: o, saved: state.objects[o.id] || { x: o.x, z: o.z, rot: 0, scale: 1 } }; }).sort(function (a, b) { return a.saved.z - b.saved.z; });
            list.forEach(function (it) {
              if (it.o.id === 'rover_1' && state.selectedId !== 'rover_1') it.saved = Object.assign({}, it.saved, { x: it.saved.x + Math.sin(t * 0.00055) * 0.35 });
              drawObject2D(it.o, it.saved, 'surface', t);
            });
            var dustVis = Math.max(0, Math.min(1, (Number(p.sunAngle) || 0) + 18) / 60);
            if (dustVis > 0.02) {
              for (var di = 0; di < 42; di++) {
                var dx = ((di * 137.5 + t * 0.01 * (0.4 + (di % 5) * 0.15)) % 1080) - 60; var dy = horizon + 30 + ((di * 83.7) % 235) + Math.sin(t * 0.001 + di) * 8;
                var da = (0.06 + 0.14 * (0.5 + 0.5 * Math.sin(t * 0.002 + di * 1.3))) * dustVis; ctx.fillStyle = 'rgba(226,233,244,' + da + ')'; ctx.beginPath(); ctx.arc(dx, dy, 0.8 + (di % 3) * 0.45, 0, Math.PI * 2); ctx.fill();
              }
            }
            var sunElevDraw = Number(p.sunAngle) || 0;
            if (sunElevDraw < 25) { ctx.fillStyle = 'rgba(18,32,74,' + Math.min(0.5, Math.max(0, (25 - sunElevDraw) / 110)) + ')'; ctx.fillRect(0, 0, 960, 540); }
            else if (sunElevDraw > 65) { ctx.fillStyle = 'rgba(255,232,196,' + Math.min(0.07, (sunElevDraw - 65) / 500) + ')'; ctx.fillRect(0, 0, 960, 540); }
          } else {
            var bg3 = '#121a26'; ctx.fillStyle = bg3; ctx.fillRect(0, 0, 960, 540);
            var light = Math.max(0, Math.min(1, p.interiorLight / 100));
            var roomGrad = ctx.createRadialGradient(480, 240, 30, 480, 270, 560); roomGrad.addColorStop(0, 'rgba(88,128,162,' + (0.28 + light * 0.42) + ')'); roomGrad.addColorStop(1, 'rgba(10,16,26,1)'); ctx.fillStyle = roomGrad; ctx.fillRect(0, 0, 960, 540);
            var zoneTintMap = { control: '70,170,255', life: '70,220,150', living: '255,180,110' }; var zt = zoneTintMap[state.zone] || '90,170,220';
            var zoneGlow = ctx.createLinearGradient(0, 78, 0, 520); zoneGlow.addColorStop(0, 'rgba(' + zt + ',' + (0.07 + light * 0.10) + ')'); zoneGlow.addColorStop(1, 'rgba(' + zt + ',0)'); ctx.fillStyle = zoneGlow; ctx.fillRect(0, 70, 960, 450);
            ctx.strokeStyle = 'rgba(' + zt + ',.34)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(120, 370); ctx.lineTo(840, 370); ctx.stroke();
            var powerNow = Math.max(0, Math.min(100, Number(p.power) || 0));
            var tempC2 = Math.max(-40, Math.min(50, Number(p.habitatTemp))); var coldA = Math.max(0, Math.min(1, (10 - tempC2) / 50)), warmA = Math.max(0, Math.min(1, (tempC2 - 15) / 35));
            ctx.fillStyle = coldA > 0 ? 'rgba(80,170,255,' + (0.14 * coldA) + ')' : 'rgba(255,170,85,' + (0.13 * warmA) + ')'; ctx.fillRect(0, 0, 960, 540);
            // 舱壁与地板透视线
            ctx.strokeStyle = 'rgba(130,170,205,.32)'; ctx.lineWidth = 2; ctx.strokeRect(120, 70, 720, 300);
            ctx.beginPath(); ctx.moveTo(120, 70); ctx.lineTo(240, 140); ctx.lineTo(720, 140); ctx.lineTo(840, 70); ctx.moveTo(120, 370); ctx.lineTo(240, 320); ctx.lineTo(720, 320); ctx.lineTo(840, 370); ctx.stroke();
            ctx.fillStyle = 'rgba(5,11,20,.96)'; ctx.fillRect(370, 130, 220, 105); ctx.strokeStyle = 'rgba(110,155,195,.6)'; ctx.strokeRect(370, 130, 220, 105);
            drawEarth(440, 172, 22, t); ctx.fillStyle = 'rgba(180,192,206,.45)'; ctx.beginPath(); ctx.ellipse(520, 205, 62, 12, 0, 0, Math.PI * 2); ctx.fill();
            var lampFactor = powerNow < 25 ? (0.45 + powerNow / 25 * 0.55) : 1;
            ctx.fillStyle = powerNow < 25 ? 'rgba(255,186,96,' + ((0.3 + light * 0.7) * lampFactor) + ')' : 'rgba(190,225,255,' + ((0.3 + light * 0.7) * lampFactor) + ')';
            [220, 480, 740].forEach(function (lx) { ctx.fillRect(lx - 45, 82, 90, 9); });
            // 地板网格
            ctx.strokeStyle = 'rgba(130,165,195,.16)'; ctx.lineWidth = 1; for (var fl = 240; fl <= 720; fl += 40) { ctx.beginPath(); ctx.moveTo(fl, 320); ctx.lineTo(480 + (fl - 480) * 1.6, 520); ctx.stroke(); } for (var fy = 330; fy <= 520; fy += 38) { ctx.beginPath(); ctx.moveTo(260 - (fy - 320) * 0.4, fy); ctx.lineTo(700 + (fy - 320) * 0.4, fy); ctx.stroke(); }
            var zoneDef = INTERIOR_ZONES.filter(function (z) { return z.id === state.zone; })[0] || INTERIOR_ZONES[0];
            var ilist = INTERIOR_OBJECTS.map(function (o) { return { o: o, saved: state.objects[o.id] || { x: o.x, z: o.z, rot: 0, scale: 1, status: 'online', efficiency: 88 } }; }).sort(function (a, b) { return a.saved.z - b.saved.z; });
            ilist.forEach(function (it) { var inZone = objectZone(it.o.id) === state.zone; ctx.globalAlpha = inZone ? 1 : 0.36; drawObject2D(it.o, it.saved, 'interior', t); ctx.globalAlpha = 1; });
            if (light < 0.42) { ctx.fillStyle = 'rgba(3,8,18,' + Math.min(0.55, (0.42 - light) * 0.9) + ')'; ctx.fillRect(0, 0, 960, 540); }
            ctx.fillStyle = 'rgba(230,245,255,' + (0.32 + light * 0.45) + ')'; ctx.font = '600 13px system-ui,sans-serif'; ctx.textAlign = 'left'; ctx.fillText('O₂ ' + Math.round(p.oxygen) + '%   ·   ' + Math.round(p.habitatTemp) + '℃   ·   照明 ' + Math.round(p.interiorLight) + '%', 138, 102);
            ctx.textAlign = 'right'; ctx.fillStyle = '#9fe7ff'; ctx.font = '700 13px system-ui,sans-serif'; ctx.fillText('当前舱室 · ' + zoneDef.name, 822, 102);
            if (Number(p.oxygen) < 60) { var opA = 0.55 + Math.abs(Math.sin(t * 0.006)) * 0.4; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,94,78,' + opA + ')'; ctx.font = '700 14px system-ui,sans-serif'; ctx.fillText('氧浓度告警 · OXYGEN LOW', 480, 512); ctx.strokeStyle = 'rgba(255,86,70,' + (0.16 + Math.abs(Math.sin(t * 0.006)) * 0.26) + ')'; ctx.lineWidth = 8; ctx.strokeRect(4, 4, 952, 532); }
            if (tempC2 < -20 || tempC2 > 40) {
              var coldEdge = tempC2 < -20 ? Math.min(0.42, (-20 - tempC2) / 60) : 0, hotEdge = tempC2 > 40 ? Math.min(0.42, (tempC2 - 40) / 20) : 0;
              var edgeCol = coldEdge > 0 ? '90,175,255' : '255,120,70'; var edgeA = coldEdge > 0 ? coldEdge : hotEdge;
              var eg = ctx.createRadialGradient(480, 270, 170, 480, 270, 520); eg.addColorStop(0, 'rgba(' + edgeCol + ',0)'); eg.addColorStop(1, 'rgba(' + edgeCol + ',' + edgeA + ')'); ctx.fillStyle = eg; ctx.fillRect(0, 0, 960, 540);
              ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(' + edgeCol + ',.95)'; ctx.font = '700 13px system-ui,sans-serif'; ctx.fillText(tempC2 < -20 ? '低温告警 · TEMP LOW' : '高温告警 · TEMP HIGH', 138, 124);
            }
            if (powerNow < 25) { ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,186,96,' + (0.6 + Math.abs(Math.sin(t * 0.005)) * 0.35) + ')'; ctx.font = '700 13px system-ui,sans-serif'; ctx.fillText('能源不足 · POWER LOW', 138, 488); }
            ctx.strokeStyle = 'rgba(91,228,255,.5)'; ctx.strokeRect(128, 86, 704, 24);
          }
          raf = requestAnimationFrame(draw);
        }
        function coverMetrics() {
          var r = canvas.getBoundingClientRect();
          var scale = (canvasContain ? Math.min(r.width / 960, r.height / 540) : Math.max(r.width / 960, r.height / 540)) || 1;
          return { left: r.left + (r.width - 960 * scale) / 2, top: r.top + (r.height - 540 * scale) / 2, scale: scale };
        }
        function toLogical(clientX, clientY) { var m = coverMetrics(); return { x: (clientX - m.left) / m.scale, y: (clientY - m.top) / m.scale }; }
        function hitAt(clientX, clientY) {
          var pt = toLogical(clientX, clientY); var x = pt.x, y = pt.y;
          if (x < 0 || x > 960 || y < 0 || y > 540) return '';
          for (var i = hitBoxes.length - 1; i >= 0; i--) { var b = hitBoxes[i]; if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.id; }
          return '';
        }
        function onDown(ev) {
          if (ev.button !== 0) return;
          var id = hitAt(ev.clientX, ev.clientY);
          pointerDown = { id: id, x: ev.clientX, y: ev.clientY, moved: false, existing: id === state.selectedId };
          if (state.level === 'space' && id === 'space_moon') pointerDown.enterMoon = true;
          if (state.level === 'moon' && id === 'moon_surface') pointerDown.enterSurface = true;
          if (pointerDown.existing && id) { var o = selectedDef(); if (o) { var pt0 = toLogical(ev.clientX, ev.clientY); var wx0 = (pt0.x - 480) / 26, wz0 = (pt0.y - 320 - wx0 * 2.6) / 16; dragOffset = { x: wx0 - state.objects[o.id].x, z: wz0 - state.objects[o.id].z }; dragId = o.id; } }
          try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
        }
        function onMove(ev) {
          if (!pointerDown) { try { canvas.style.cursor = hitAt(ev.clientX, ev.clientY) ? 'pointer' : 'grab'; } catch (e) {} return; }
          if (Math.abs(ev.clientX - pointerDown.x) + Math.abs(ev.clientY - pointerDown.y) > 4) pointerDown.moved = true;
          if (dragId && pointerDown.moved) {
            var ptMove = toLogical(ev.clientX, ev.clientY); var wx = (ptMove.x - 480) / 26, wz = (ptMove.y - 320 - wx * 2.6) / 16;
            var o = selectedDef(); if (o) { state.objects[o.id].x = Math.max(-12, Math.min(12, Math.round((wx - dragOffset.x) * 10) / 10)); state.objects[o.id].z = Math.max(-10, Math.min(10, Math.round((wz - dragOffset.z) * 10) / 10)); refreshSelection(); refreshHud(); }
          }
        }
        function onUp(ev) {
          if (!pointerDown) return;
          var pd = pointerDown; pointerDown = null;
          if (dragId) { var didDrag = !!pd.moved; dragId = ''; if (didDrag) { emitState(); renderControls(); return; } }
          if (pd.moved) return;
          var id = pd.id;
          if (pd.enterMoon) { setLevel('moon'); return; }
          if (pd.enterSurface) { setLevel('surface'); return; }
          if (!id) { selectObject(''); return; }
          if (state.level === 'surface' && (id === 'hab_core' || id === 'hab_airlock')) {
            var now = performance.now();
            if (now - lastClick < 420) { selectObject(id); setLevel('interior'); lastClick = 0; return; }
            lastClick = now; selectObject(id); return;
          }
          selectObject(id);
        }
        function onCancel() { var pdCancel = pointerDown; var wasDrag = !!(dragId && pdCancel && pdCancel.moved); pointerDown = null; dragId = ''; try { canvas.style.cursor = 'grab'; } catch (e) {} if (wasDrag) { emitState(); renderControls(); } }
        function onLeave() { if (!pointerDown) { try { canvas.style.cursor = 'grab'; } catch (e) {} } }
        canvas.addEventListener('pointerdown', onDown); canvas.addEventListener('pointermove', onMove); canvas.addEventListener('pointerup', onUp); canvas.addEventListener('pointercancel', onCancel); canvas.addEventListener('pointerleave', onLeave);
        disposeFns.push(function () { canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('pointermove', onMove); canvas.removeEventListener('pointerup', onUp); canvas.removeEventListener('pointercancel', onCancel); canvas.removeEventListener('pointerleave', onLeave); });
        draw();
        return {
          engine: 'canvas2d', canvas: canvas,
          setLevel: function () {}, applyParams: function () {}, applyObjectTransforms: function () {}, refreshSelection: function () {},
          focusSelected: function () { refreshSelection(); refreshHud(); if (state.selectedId) { focusPulseId = state.selectedId; focusPulseUntil = performance.now() + 1800; } },
          resetView: function () {},
          setWalkMode: function () {}, setAutoRotate: function () {}, setLabelsVisible: function () {}, setWalkKey: function () {}, setCamera: function () {}, setGridVisible: function () {}, setFitMode: function (on) { canvasContain = !!on; },
          screenshot: function () { try { var a2 = document.createElement('a'); a2.href = canvas.toDataURL('image/png'); a2.download = 'moonbase-' + state.level + '-' + Date.now() + '.png'; document.body.appendChild(a2); a2.click(); setTimeout(function () { try { a2.remove(); } catch (e) {} }, 900); } catch (e) {} },
          dispose: function () { cancelAnimationFrame(raf); disposeFns.forEach(function (f) { try { f(); } catch (e) {} }); Object.keys(canvasTextures).forEach(function (k) { var tx = canvasTextures[k]; if (tx && tx.close) { try { tx.close(); } catch (e) {} } canvasTextures[k] = null; }); if (canvas.parentNode) canvas.parentNode.removeChild(canvas); },
          getDebug: function () { return { engine: 'canvas2d', level: state.level, selectedId: state.selectedId, objects: currentDefs().length, textures: { moon: !!canvasTextures.moon, earth: !!canvasTextures.earth, clouds: !!canvasTextures.clouds, stars: !!canvasTextures.stars }, textureMode: { moon: canvasTextureMode.moon, earth: canvasTextureMode.earth, clouds: canvasTextureMode.clouds, stars: canvasTextureMode.stars }, highResStarted: canvasHighResStarted }; }
        };
      }

      function startFallback(err) {
        if (handle && handle.engine === 'canvas2d' && root.classList.contains('moon-fallback')) return;
        try { if (handle && handle.dispose) handle.dispose(); } catch (e) {}
        container.querySelectorAll('.moon-webgl-canvas').forEach(function (c) { if (c.parentNode) c.parentNode.removeChild(c); });
        handle = initCanvas2D();
        root.classList.add('moon-fallback');
        var errMsg = err && err.message ? err.message : '';
        var softFallback = /软件 WebGL/.test(errMsg);
        try { root.setAttribute('data-moon-fallback-reason', softFallback ? 'software_webgl' : 'webgl_unavailable'); } catch (e) {}
        if (retryWebglBtn) retryWebglBtn.hidden = false;
        if (fitBtn) fitBtn.hidden = false;
        if (walkBtn) walkBtn.disabled = true; if (orbitBtn) orbitBtn.disabled = true;
        if (err) { console.warn('[MoonTwin] WebGL 不可用，已回退 Canvas2D：', errMsg); pushLog(softFallback ? '检测到软件 WebGL，已使用高清 Canvas 2D 渲染' : 'WebGL 不可用，已切换到高清 Canvas 2D 渲染'); }
        refreshHud(); renderControls();
      }
      try {
        if (isWebdriver) handle = initCanvas2D(); else handle = initThree();
      } catch (e) {
        startFallback(e);
      }
      // 参数/对象 transform 对当前后端的通用应用函数
      applyParams = function () {
        if (!handle || !handle.applyParams) return;
        // 3D 参数需要完整设置；Canvas2D 在 draw 中读取 state.params
        if (handle.engine === 'three-webgl') handle.applyParams();
      };
      applyObjectTransforms = function () {
        if (handle && handle.applyObjectTransforms) handle.applyObjectTransforms();
        if (handle && handle.engine === 'canvas2d') renderControls();
      };
      // 3D 自定义事件钩子：把 canvas 区域拖拽回写已经由模块处理
      var keyHandler = function (ev) {
        if (ev.target && /INPUT|SELECT|TEXTAREA/.test(ev.target.tagName || '')) return;
        var keyLevelMap = { '1': 'space', '2': 'moon', '3': 'surface', '4': 'interior' };
        if (keyLevelMap[ev.key]) { ev.preventDefault(); setLevel(keyLevelMap[ev.key]); return; }
        if (!state.selectedId) return;
        var o = selectedDef(); if (!o) return;
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'q', 'e', 'Q', 'E'].indexOf(ev.key) < 0) return;
        if (ev.target && /INPUT|SELECT|TEXTAREA/.test(ev.target.tagName || '')) return;
        ev.preventDefault();
        var s = state.objects[o.id]; var step = ev.shiftKey ? 0.5 : 0.2;
        if (ev.key === 'ArrowLeft') s.x -= step; else if (ev.key === 'ArrowRight') s.x += step; else if (ev.key === 'ArrowUp') s.z -= step; else if (ev.key === 'ArrowDown') s.z += step; else if (ev.key === 'q' || ev.key === 'Q') s.rot -= 10; else if (ev.key === 'e' || ev.key === 'E') s.rot += 10;
        s.x = Math.max(-12, Math.min(12, s.x)); s.z = Math.max(-10, Math.min(10, s.z)); s.rot = Math.max(-180, Math.min(180, s.rot));
        applyObjectTransforms(); refreshSelection(); emitState();
      };
      window.addEventListener('keydown', keyHandler); disposeFns.push(function () { window.removeEventListener('keydown', keyHandler); });
      if (handle && handle.engine !== 'three-webgl') { walkBtn.disabled = true; orbitBtn.disabled = true; if (fitBtn) fitBtn.hidden = false; }
      root.addEventListener('pointerdown', function () { root.focus && root.focus(); });
      refreshHud(); renderControls();
      handle.fallback = startFallback;
      window.MGSceneMoon._lastHandle = handle;
      return {
        engine: handle.engine,
        setLevel: setLevel,
        selectObject: selectObject,
        getState: function () { return clone(state); },
        getDebug: function () { return handle && handle.getDebug ? handle.getDebug() : {}; },
        dispose: function () {
          if (tourTimer) { clearInterval(tourTimer); tourTimer = null; }
          if (handle && handle.dispose) { try { handle.dispose(); } catch (e) {} }
          disposeFns.forEach(function (f) { try { f(); } catch (e) {} });
          if (root.parentNode) root.parentNode.removeChild(root);
        }
      };
    }
  };
})();
