/* 硅上微光 · 3D 场景 / 数字孪生引擎（纯 Canvas 2D，多端共用）
 * 对象模型：box / cylinder / sphere / ring / path / label，支持轨道、路线、旋转、脉冲、告警等动态属性。
 * Studio 用于自定义编辑与插入；文章前台 viewer 用于交互查看、放大与对象数据面板。 */
(function () {
  'use strict';
  var MAX_OBJECTS = 180;
  var STATUS_COLORS = { online: '#22c55e', active: '#38bdf8', warning: '#f59e0b', alert: '#ef4444', offline: '#94a3b8' };
  var STATUS_LABELS = { online: '在线', active: '运行中', warning: '预警', alert: '告警', offline: '离线' };
  var TYPE_LABELS = { box: '箱体 / 模块', cylinder: '圆柱 / 罐体', sphere: '球体 / 星体', ring: '环形 / 轨道', path: '路径 / 管线', label: '标注 / 点位' };
  var MODEL_LABELS = { habitat: '居住舱 / 舱体', lab: '实验舱', airlock: '气闸舱', building: '建筑 / 厂房', warehouse: '仓库 / 物资库', solar: '光伏阵列 / 能源', antenna: '通信天线 / 塔', rover: '巡检车 / AGV', drone: '巡检无人机', rack: '服务器 / 设备机柜', tank: '储罐 / 反应釜', pump: '泵 / 阀组', robotArm: '工业机械臂', human: '航天员 / 操作员', console: '控制台 / 工位', conveyor: '传送带 / 产线', generator: '发电机组', vehicle: '车辆 / 巴士', generic: '设备模块' };
  var THEMES = {
    cosmic: { top: '#050914', bottom: '#0b1430', grid: 'rgba(120,160,255,.12)', star: true, text: '#dbeafe' },
    lunar: { top: '#070b13', bottom: '#1b2230', grid: 'rgba(190,205,230,.12)', star: true, text: '#e5edf8' },
    city: { top: '#08111f', bottom: '#13243d', grid: 'rgba(120,200,255,.14)', star: false, text: '#e2f0ff' },
    studio: { top: '#0b1526', bottom: '#121d31', grid: 'rgba(160,190,230,.12)', star: false, text: '#e2e8f0' }
  };

  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function num(v, fallback) { var n = Number(v); return isFinite(n) ? n : (Number(fallback) || 0); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function safeColor(c, fallback) { return /^#[0-9a-fA-F]{6}$/.test(String(c || '')) ? String(c) : (fallback || '#64748b'); }
  function uniqueId(prefix, used) {
    var n = 1, id = prefix + '-' + n;
    while (used && used[id]) { n++; id = prefix + '-' + n; }
    return id;
  }
  function defaultCamera(scene) { return { rotX: num(scene && scene.camera && scene.camera.rotX, 0.55), rotY: num(scene && scene.camera && scene.camera.rotY, -0.62), zoom: 1, panX: 0, panY: 0 }; }
  function normalizeObject(raw, index) {
    var o = raw && typeof raw === 'object' ? raw : {};
    var type = ['box', 'cylinder', 'sphere', 'ring', 'path', 'label'].indexOf(o.type) >= 0 ? o.type : 'box';
    var model = MODEL_LABELS[o.model] ? o.model : '';
    var out = {
      id: String(o.id || ('obj-' + (index + 1))).slice(0, 80),
      name: String(o.name || ('对象 ' + (index + 1))).slice(0, 80),
      type: type,
      model: model,
      x: num(o.x, 0), y: num(o.y, 0), z: num(o.z, 0),
      w: clamp(num(o.w, 1.6), 0.05, 400), h: clamp(num(o.h, 1.2), 0.05, 400), d: clamp(num(o.d, 1.6), 0.05, 400),
      radius: clamp(num(o.radius, 1), 0.05, 400), height: clamp(num(o.height, 2), 0.05, 400),
      color: safeColor(o.color, '#64748b'), opacity: clamp(num(o.opacity, 1), 0.05, 1),
      rot: num(o.rot, 0), width: clamp(num(o.width, 2), 0.2, 30), glow: clamp(num(o.glow, 0), 0, 1),
      label: o.label === undefined ? true : !!o.label, showLabel: o.showLabel === undefined ? true : !!o.showLabel,
      text: String(o.text || o.name || '').slice(0, 60),
      status: STATUS_COLORS[o.status] ? o.status : '',
      metrics: o.metrics && typeof o.metrics === 'object' && !Array.isArray(o.metrics) ? o.metrics : {},
      description: String(o.description || '').slice(0, 500),
      route: Array.isArray(o.route) ? o.route.slice(0, 80).map(function (p) { return [num(p[0], 0), num(p[1], 0)]; }) : [],
      routeSpeed: clamp(num(o.routeSpeed, 2), 0, 60), routePhase: clamp(num(o.routePhase, 0), 0, 1),
      orbit: o.orbit && typeof o.orbit === 'object' ? { cx: num(o.orbit.cx, 0), cz: num(o.orbit.cz, 0), radius: clamp(num(o.orbit.radius, 10), 0.1, 400), speed: num(o.orbit.speed, 0.4), phase: num(o.orbit.phase, 0), y: o.orbit.y === undefined ? undefined : num(o.orbit.y, 0) } : null,
      spin: num(o.spin, 0), pulse: !!o.pulse, blink: !!o.blink,
      points: Array.isArray(o.points) ? o.points.slice(0, 120).map(function (p) { return [num(p[0], 0), num(p[1], 0)]; }) : [],
      closed: !!o.closed, dashed: !!o.dashed, flow: !!o.flow, flowSpeed: clamp(num(o.flowSpeed, 1), 0.1, 10),
      vertical: !!o.vertical, ringWidth: clamp(num(o.ringWidth, 1.6), 0.2, 20),
      inner: clamp(num(o.inner, 0.55), 0.05, 0.95), tilt: num(o.tilt, 0)
    };
    if (!out.id) out.id = 'obj-' + (index + 1);
    if (out.orbit && out.orbit.y === undefined) out.orbit.y = out.y;
    return out;
  }
  function normalizeScene(raw) {
    var s = raw && typeof raw === 'object' ? raw : {};
    var src = Array.isArray(s.objects) ? s.objects.slice(0, MAX_OBJECTS) : [];
    var used = Object.create(null), objects = [];
    src.forEach(function (o, i) {
      var item = normalizeObject(o, i);
      var base = item.id, n = 2;
      while (used[item.id]) { item.id = base + '-' + n; n++; }
      used[item.id] = 1; objects.push(item);
    });
    return {
      version: 1,
      preset: String(s.preset || 'custom').slice(0, 40),
      title: String(s.title || '3D 场景 / 数字孪生').slice(0, 100),
      subtitle: String(s.subtitle || '').slice(0, 240),
      theme: THEMES[s.theme] ? s.theme : 'studio',
      distance: clamp(num(s.distance, 32), 5, 400),
      center: Array.isArray(s.center) && s.center.length === 3 ? [num(s.center[0], 0), num(s.center[1], 0), num(s.center[2], 0)] : [0, 0, 0],
      grid: !!s.grid,
      floor: s.floor === undefined ? 0.4 : clamp(num(s.floor, 0.4), 0, 80),
      camera: s.camera && typeof s.camera === 'object' ? { rotX: num(s.camera.rotX, 0.55), rotY: num(s.camera.rotY, -0.62) } : { rotX: 0.55, rotY: -0.62 },
      stats: Array.isArray(s.stats) ? s.stats.slice(0, 12).map(function (x) { return { label: String(x && x.label || '').slice(0, 40), value: String(x && x.value != null ? x.value : '').slice(0, 40), status: STATUS_COLORS[x && x.status] ? x.status : '' }; }) : [],
      tasks: Array.isArray(s.tasks) ? s.tasks.slice(0, 30).map(function (x) { return { name: String(x && x.name || '').slice(0, 80), status: String(x && x.status || 'planned').slice(0, 20), owner: String(x && x.owner || '').slice(0, 40), progress: clamp(num(x && x.progress, 0), 0, 100) }; }) : [],
      instruments: Array.isArray(s.instruments) ? s.instruments.slice(0, 40).map(function (x) { return { name: String(x && x.name || '').slice(0, 80), value: String(x && x.value != null ? x.value : '').slice(0, 40), status: STATUS_COLORS[x && x.status] ? x.status : '' }; }) : [],
      objects: objects,
      animated: s.animated !== false
    };
  }

  function gm(a, b) { return [[a, b], [b, a]]; }
  function presetLunarBase() {
    var o = [];
    function add(x) { o.push(x); }
    add({ id: 'lunar-ground', name: '月面基地平台', type: 'cylinder', x: 0, y: -0.7, z: 0, radius: 13, height: 0.6, color: '#7c8798', status: 'online', description: '月面平整化基地平台，承载居住舱、能源阵列与起降区。', metrics: { 面积: '530㎡', 温度: '-38℃' }, label: false });
    add({ id: 'habitat-a', name: '居住舱 A', type: 'box', model: 'habitat', x: -3.6, y: 1.4, z: -1.4, w: 4.6, h: 2.8, d: 4.2, radius: 2.6, color: '#8fb4d9', status: 'active', description: '主居住与生命维持舱。', metrics: { 氧气: '96%', 气压: '101kPa', 人员: '6 人' }, pulse: true });
    add({ id: 'habitat-b', name: '实验舱 B', type: 'box', model: 'lab', x: 0.2, y: 1.5, z: -3.2, w: 3.8, h: 2.8, d: 2.4, color: '#5b7fa6', status: 'online', description: '材料与生物实验舱。', metrics: { 温度: '22℃', 实验: '4 项' } });
    add({ id: 'airlock', name: '气闸通道', type: 'cylinder', model: 'airlock', x: -3.2, y: 1.3, z: 2.4, radius: 0.9, height: 2.2, color: '#94a3b8', status: 'online', description: '人员进入月面的气闸连接通道。' });
    add({ id: 'solar-1', name: '太阳能阵列 1', type: 'box', model: 'solar', x: 5.4, y: 1.5, z: -2.2, w: 3.4, h: 0.18, d: 1.8, color: '#2563eb', rot: -28, status: 'online', description: '跟踪太阳的薄膜光伏阵列。', metrics: { 发电: '18.4 kW', 效率: '31%' } });
    add({ id: 'solar-2', name: '太阳能阵列 2', type: 'box', model: 'solar', x: 6.1, y: 1.5, z: 0.4, w: 3.4, h: 0.18, d: 1.8, color: '#2563eb', rot: -28, status: 'warning', description: '阵列 2 局部遮挡，输出下降。', metrics: { 发电: '11.2 kW', 遮挡: '14%' } });
    add({ id: 'antenna', name: '通信塔', type: 'cylinder', model: 'antenna', x: 2.2, y: 3.1, z: 2.0, radius: 0.28, height: 6.2, color: '#cbd5e1', status: 'online', description: '深空通信中继天线，连接地球与轨道卫星。', metrics: { 延迟: '1.2 s', 信号: '稳定' }, spin: 24 });
    add({ id: 'beacon', name: '信标灯', type: 'sphere', x: 2.2, y: 6.4, z: 2.0, radius: 0.28, color: '#ef4444', status: 'active', pulse: true, label: true, metrics: { 状态: '闪烁' } });
    add({ id: 'rover', name: '月球车 R-01', type: 'box', model: 'rover', x: 1, y: 0.65, z: 5.4, w: 1.4, h: 0.8, d: 2.2, color: '#f59e0b', status: 'active', description: '自主月面巡视与采样车辆。', metrics: { 电量: '78%', 速度: '0.4 m/s', 采样: '3 份' }, route: [[-8, 4], [-1, 4], [4, 7], [9, 4], [4, 1], [-4, -4], [-8, 4]], routeSpeed: 2.2, routePhase: 0.12 });
    add({ id: 'rover-lamp', name: '巡视灯', type: 'label', x: 1, y: 1.5, z: 5.4, color: '#fbbf24', status: 'active', blink: true, text: 'ROVER-01', metrics: {} });
    add({ id: 'pad', name: '起降区', type: 'ring', x: 8.6, y: 0.02, z: 7.2, radius: 3.1, color: '#38bdf8', status: 'online', ringWidth: 1.4, inner: 0.82, description: '月面着陆器与补给舱起降区。', metrics: { 状态: '空闲', 日照: '92%' } });
    add({ id: 'o2-plant', name: '制氧站', type: 'cylinder', model: 'tank', x: -7.2, y: 1.7, z: 4.2, radius: 1.25, height: 3.2, color: '#0ea5a4', status: 'online', description: '月壤电解制氧与储气装置。', metrics: { 产氧: '4.8 kg/h', 储罐: '81%' } });
    add({ id: 'storage', name: '物资仓库', type: 'box', model: 'warehouse', x: -6.6, y: 1.0, z: -4.2, w: 3.0, h: 2.0, d: 2.2, color: '#7c3aed', status: 'online', description: '食品、备件与科学样本存储区。' });
    add({ id: 'shelter', name: '地下避险舱', type: 'ring', x: -2.0, y: -0.1, z: 1.2, radius: 2.0, color: '#a78bfa', status: 'online', ringWidth: 1, inner: 0.55 });
    add({ id: 'o2-line', name: '供氧管线', type: 'path', x: 0, y: 0.12, z: 0, points: [[-7.2, 4.2], [-5.2, 2.2], [-3.6, 0.4]], width: 0.26, color: '#38bdf8', status: 'active', flow: true, dashed: true, flowSpeed: 1.3, label: false, description: '制氧站到居住舱的供氧管线。' });
    add({ id: 'power-line', name: '供电母线', type: 'path', x: 0, y: 0.12, z: 0, points: [[5.4, -2.2], [6.1, 0.4], [2.2, 2.0], [-3.4, -1.0]], width: 0.22, color: '#fbbf24', status: 'online', flow: true, dashed: true, flowSpeed: 1.1, label: false, description: '光伏阵列到基地的供电母线。' });
    return {
      preset: 'lunar-base', title: '月球基地 · 数字孪生', subtitle: '月面栖息地 / 能源 / 生命保障 / 巡视任务实时孪生',
      theme: 'lunar', distance: 33, center: [0, 1.3, 0], floor: 0.2, grid: false,
      camera: { rotX: 0.48, rotY: -0.66 }, objects: o,
      stats: [{ label: '氧气', value: '96%', status: 'online' }, { label: '能源', value: '82%', status: 'warning' }, { label: '水循环', value: '91%', status: 'online' }, { label: '通信延迟', value: '1.2 s', status: 'online' }, { label: '舱内温度', value: '22℃', status: 'online' }, { label: '基地人员', value: '6 人', status: 'active' }],
      tasks: [{ name: '月壤样本采集', status: '进行中', owner: 'R-01', progress: 68 }, { name: '太阳能阵列巡检', status: '进行中', owner: '运维组', progress: 42 }, { name: '制氧站压力校准', status: '待执行', owner: '生命保障组', progress: 0 }, { name: '地月通信窗口', status: '已排程', owner: '通信组', progress: 75 }],
      instruments: [{ name: '生命维持控制器', value: 'LC-01', status: 'online' }, { name: '深空天线', value: 'ANT-2.4', status: 'online' }, { name: '月震仪', value: 'SEIS-3', status: 'active' }, { name: '辐射传感器', value: 'RAD-7', status: 'warning' }]
    };
  }
  function presetSolarSystem() {
    var o = [];
    function orbitPlanet(id, name, radius, dist, speed, phase, color, size, extra) {
      var obj = Object.assign({ id: id, name: name, type: 'sphere', x: Math.cos(phase) * dist, y: 0, z: Math.sin(phase) * dist, radius: size, color: color, status: 'active', orbit: { cx: 0, cz: 0, radius: dist, speed: speed, phase: phase, y: 0 }, description: name + ' 轨道与体征监测。', metrics: { 轨道半径: dist + ' AU', 公转周期: speed ? (6.28 / speed).toFixed(1) + ' 年' : '—' } }, extra || {});
      o.push(obj);
      return obj;
    }
    o.push({ id: 'sun', name: '太阳', type: 'sphere', x: 0, y: 0, z: 0, radius: 5.4, color: '#fbbf24', glow: 1, status: 'active', description: '恒星太阳，提供整个太阳系的能量。', metrics: { 表面温度: '5,500℃', 核心温度: '1,500 万℃' }, pulse: true });
    [[5, 10, 1.1, 0.2, '#94a3b8', 0.65, '水星'], [8, 15, 0.8, 1.1, '#f59e0b', 1.0, '金星'], [11, 21, 0.62, 2.0, '#3b82f6', 1.1, '地球'], [14, 27, 0.5, 0.6, '#ef4444', 0.8, '火星'], [19, 34, 0.32, 1.8, '#d97706', 2.2, '木星'], [24, 41, 0.24, 2.6, '#eab308', 1.9, '土星'], [30, 48, 0.17, 0.9, '#38bdf8', 1.6, '天王星'], [34, 55, 0.12, 2.2, '#6366f1', 1.5, '海王星']].forEach(function (p, i) {
      orbitPlanet('planet-' + (i + 1), p[6], p[0], p[1], p[2], p[3], p[4], p[5]);
      o.push({ id: 'orbit-' + (i + 1), name: p[6] + ' 轨道', type: 'ring', x: 0, y: 0, z: 0, radius: p[1], color: p[4], opacity: 0.32, ringWidth: 0.6, label: false, status: '' });
    });
    o.push({ id: 'earth-moon', name: '月球', type: 'sphere', x: 21, y: 0, z: 21, radius: 0.32, color: '#cbd5e1', status: 'active', orbit: { cx: 0, cz: 0, radius: 21, speed: 0.62, phase: 2.0, y: 0 }, description: '地球卫星。', metrics: { 周期: '27.3 天' } });
    o.push({ id: 'saturn-ring', name: '土星光环', type: 'ring', x: 0, y: 0, z: 0, radius: 43.4, color: '#fde68a', opacity: 0.62, ringWidth: 1.2, inner: 0.9, label: false, status: '', orbit: { cx: 0, cz: 0, radius: 41, speed: 0.24, phase: 2.6, y: 0 } });
    o.push({ id: 'asteroid-belt', name: '小行星带', type: 'ring', x: 0, y: 0, z: 0, radius: 37, color: '#94a3b8', opacity: 0.25, ringWidth: 2.2, inner: 0.85, label: false, status: '' });
    o.push({ id: 'probe', name: '深空探测器', type: 'box', x: 0, y: 4, z: 28, w: 1.2, h: 0.6, d: 1.2, color: '#22d3ee', status: 'active', orbit: { cx: 0, cz: 0, radius: 28, speed: -0.35, phase: 0.5, y: 4 }, description: '星际探测中继器。', metrics: { 速度: '17.2 km/s', 信号: '稳定' }, pulse: true });
    o.push({ id: 'probe-label', name: '探测器标注', type: 'label', x: 0, y: 4.9, z: 28, color: '#22d3ee', text: 'PROBE-01', status: 'active', blink: true, orbit: { cx: 0, cz: 0, radius: 28, speed: -0.35, phase: 0.5, y: 4.9 } });
    o.push({ id: 'station', name: '轨道空间站', type: 'cylinder', x: 0, y: 0, z: 22, radius: 0.7, height: 2.6, color: '#e2e8f0', status: 'online', orbit: { cx: 0, cz: 0, radius: 22, speed: 0.35, phase: 1.5, y: 1.2 }, description: '近地轨道观测空间站。', metrics: { 高度: '420 km', 驻留: '7 人' } });
    return {
      preset: 'solar-system', title: '太阳系 · 数字孪生', subtitle: '恒星 / 行星轨道 / 探测器 / 空间站动态任务孪生',
      theme: 'cosmic', distance: 122, center: [0, 0, 0], floor: 0, grid: false,
      camera: { rotX: 0.62, rotY: -0.5 }, objects: o,
      stats: [{ label: '恒星质量', value: '1.989×10³⁰ kg', status: 'active' }, { label: '行星', value: '8', status: 'online' }, { label: '探测任务', value: '2', status: 'online' }, { label: '小行星带', value: '活跃', status: 'warning' }],
      tasks: [{ name: '行星连珠观测', status: '进行中', owner: '观测组', progress: 54 }, { name: '深空探测器通信', status: '进行中', owner: '测控组', progress: 72 }, { name: '太阳风暴预警', status: '监测中', owner: '空间天气组', progress: 36 }],
      instruments: [{ name: '光学望远镜', value: 'OTA-1', status: 'online' }, { name: '深空天线', value: 'DSN-3', status: 'online' }, { name: '粒子探测器', value: 'PAD-2', status: 'active' }]
    };
  }
  function presetCityTraffic() {
    var o = [];
    function add(x) { o.push(x); }
    var buildings = [
      [-9, -7, 3.2, 5.5, 2.8, '#1d4ed8'], [-5.5, -7.5, 2.6, 8.2, 2.4, '#0f766e'], [-1.8, -8.2, 3.6, 6.5, 2.6, '#334155'], [2.4, -7.6, 2.8, 9.0, 2.4, '#7c3aed'], [6.5, -8.0, 3.0, 7.2, 2.8, '#0369a1'], [10.0, -6.8, 2.5, 4.8, 2.2, '#b45309'], [-8.5, 1.2, 2.8, 4.2, 2.8, '#334155'], [8.6, 1.4, 3.0, 6.0, 2.6, '#1e40af'], [-2.0, 6.2, 3.1, 5.0, 2.5, '#0f766e'], [3.0, 6.6, 2.8, 7.6, 2.4, '#4c1d95']
    ];
    buildings.forEach(function (b, i) { add({ id: 'bld-' + (i + 1), name: '楼宇 ' + (i + 1), type: 'box', model: 'building', x: b[0], y: b[3] / 2, z: b[1], w: b[2], h: b[3], d: b[4], color: b[5], status: i === 3 ? 'warning' : 'online', description: '城市建筑与能耗节点。', metrics: { 高度: b[3].toFixed(1) + ' m', 能耗: (42 + i * 7) + '%' } }); });
    add({ id: 'road-main', name: '主干道', type: 'path', x: 0, y: 0.03, z: 0, points: [[-14, 0], [14, 0]], y: 0.03, width: 4.2, color: '#475569', status: 'online', description: '城市东西向主干道。' });
    add({ id: 'road-left', name: '南北路 A', type: 'path', x: 0, y: 0.03, z: 0, points: [[-4.5, -14], [-4.5, 14]], y: 0.03, width: 3.2, color: '#475569', status: 'online' });
    add({ id: 'road-right', name: '南北路 B', type: 'path', x: 0, y: 0.03, z: 0, points: [[4.5, -14], [4.5, 14]], y: 0.03, width: 3.2, color: '#475569', status: 'online' });
    add({ id: 'lane-line', name: '车道标线', type: 'path', x: 0, y: 0.08, z: 0, points: [[-14, 0], [14, 0]], y: 0.08, width: 0.22, color: '#f8fafc', dashed: true, flow: true, flowSpeed: 1.6, label: false });
    add({ id: 'bridge', name: '高架桥', type: 'path', x: 0, y: 2.4, z: 0, points: [[-12, 7], [-3, 7], [3, 5], [12, 5]], y: 2.4, width: 1.2, color: '#94a3b8', status: 'online', description: '高架快速路与应急通道。' });
    add({ id: 'traffic-1', name: '信号灯 A', type: 'cylinder', x: -4.5, y: 1.4, z: 1.2, radius: 0.25, height: 2.8, color: '#22c55e', status: 'online', description: '路口信号灯。', metrics: { 相位: '绿波', 车流: '畅通' }, blink: true });
    add({ id: 'traffic-2', name: '信号灯 B', type: 'cylinder', x: 4.5, y: 1.4, z: -1.2, radius: 0.25, height: 2.8, color: '#f59e0b', status: 'warning', description: '路口信号灯，等待周期。', metrics: { 相位: '黄灯', 车流: '缓行' } });
    add({ id: 'car-1', name: '公交 12 路', type: 'box', model: 'vehicle', x: -9, y: 0.42, z: 0.9, w: 0.8, h: 0.65, d: 2.0, color: '#38bdf8', status: 'active', route: [[-14, 0.9], [14, 0.9]], routeSpeed: 3.0, routePhase: 0.1, description: '城市公交车辆。', metrics: { 乘客: '28', 速度: '32 km/h' } });
    add({ id: 'car-2', name: '出租车 07', type: 'box', model: 'vehicle', x: 6, y: 0.4, z: -0.9, w: 0.75, h: 0.55, d: 1.8, color: '#facc15', status: 'active', route: [[14, -0.9], [-14, -0.9]], routeSpeed: 3.6, routePhase: 0.55, description: '城市出租车。', metrics: { 乘客: '2', 速度: '41 km/h' } });
    add({ id: 'car-3', name: '应急车 119', type: 'box', model: 'vehicle', x: -4.5, y: 0.45, z: -6, w: 0.85, h: 0.7, d: 2.1, color: '#ef4444', status: 'alert', route: [[-4.5, -14], [-4.5, 14]], routeSpeed: 4.2, routePhase: 0.3, description: '应急车辆优先通行。', metrics: { 任务: '救援', 速度: '58 km/h' }, pulse: true });
    add({ id: 'cross-1', name: '十字路口 A', type: 'label', x: 0, y: 1.5, z: 1.0, color: '#38bdf8', text: 'CAM-A · 车流 128', status: 'online', metrics: { 车流: '128 辆/h', 平均速度: '34 km/h' } });
    add({ id: 'park', name: '中央绿地', type: 'ring', x: 0, y: 0.02, z: 0, radius: 2.1, color: '#22c55e', opacity: 0.7, ringWidth: 1, inner: 0.35, status: 'online' });
    return {
      preset: 'city-traffic', title: '城市交通 · 数字孪生', subtitle: '路网 / 车流 / 信号灯 / 应急调度 / 楼宇能耗一体化孪生',
      theme: 'city', distance: 42, center: [0, 2.3, 0], floor: 0, grid: true,
      camera: { rotX: 0.56, rotY: -0.58 }, objects: o,
      stats: [{ label: '路网在线', value: '98%', status: 'online' }, { label: '平均车速', value: '34 km/h', status: 'online' }, { label: '拥堵指数', value: '1.6', status: 'warning' }, { label: '应急车辆', value: '1', status: 'alert' }, { label: '信号灯', value: '2 / 2', status: 'online' }],
      tasks: [{ name: '主干道绿波优化', status: '进行中', owner: '交通控制中心', progress: 64 }, { name: '应急车 119 护航', status: '告警', owner: '调度中心', progress: 35 }, { name: '楼宇能耗巡检', status: '已排程', owner: '能源组', progress: 20 }, { name: '晚高峰预案演练', status: '待执行', owner: '运行组', progress: 0 }],
      instruments: [{ name: '路口摄像机', value: 'CAM-A', status: 'online' }, { name: '雷达测速', value: 'RAD-6', status: 'online' }, { name: '信号控制器', value: 'SIG-02', status: 'warning' }, { name: '空气质量站', value: 'AQ-1', status: 'active' }]
    };
  }
  function presetRoom() {
    return normalizeScene({
      preset: 'digital-room', title: '数字机房 · 数字孪生', subtitle: '机柜 / 温湿度 / 电力 / 网络设备实时监控', theme: 'studio', distance: 17, center: [0, 1.2, 0], floor: 0.2, grid: false, camera: { rotX: 0.5, rotY: -0.6 },
      objects: [{ id: 'floor', name: '机房地板', type: 'box', x: 0, y: -0.1, z: 0, w: 7, h: 0.2, d: 5, color: '#263248', label: false }, { id: 'wall', name: '后墙', type: 'box', x: 0, y: 1.35, z: -2.42, w: 7, h: 2.7, d: 0.16, color: '#334a6b', label: false }, { id: 'rack-a', name: '计算柜 A', type: 'box', model: 'rack', x: -1.65, y: 0.65, z: -0.1, w: 1.25, h: 1.5, d: 1.8, color: '#2563eb', status: 'online', metrics: { 温度: '24℃', 功率: '5.2 kW' } }, { id: 'rack-b', name: '存储柜 B', type: 'box', model: 'rack', x: 0.35, y: 0.8, z: 0.2, w: 1.4, h: 1.8, d: 1.5, color: '#0ea5a4', status: 'online', metrics: { 容量: '82%', IOPS: '120k' } }, { id: 'rack-c', name: '网络柜 C', type: 'box', model: 'rack', x: 2.05, y: 0.55, z: -0.3, w: 1.0, h: 1.3, d: 1.7, color: '#f59e0b', status: 'warning', metrics: { 上行: '8.4 Gbps', 丢包: '0.2%' } }, { id: 'cool-loop', name: '冷媒循环管路', type: 'path', x: 0, y: 0.08, z: 0, points: [[-2.8, 1.35], [-0.6, 1.5], [1.4, 1.15], [2.7, 0.6]], width: 0.3, color: '#38bdf8', status: 'active', flow: true, flowSpeed: 1.3, label: false, description: '机房冷媒循环回路，流向机柜冷通道。' }, { id: 'network-link', name: 'MES 数据链路', type: 'path', x: 0, y: 0.1, z: 0, points: [[-1.65, -1.0], [0.35, -0.4], [2.05, -0.9]], width: 0.22, color: '#a78bfa', status: 'active', flow: true, dashed: true, flowSpeed: 1.6, label: false, description: '机柜之间的 MES 数据汇聚链路。' }],
      stats: [{ label: '机柜在线', value: '3 / 3', status: 'online' }, { label: 'PUE', value: '1.32', status: 'online' }, { label: '室温', value: '23.5℃', status: 'online' }], tasks: [{ name: '机柜巡检', status: '进行中', owner: '运维组', progress: 50 }], instruments: [{ name: '动环监控', value: 'DCIM-1', status: 'online' }]
    });
  }
  function presetRack() {
    var o = [{ id: 'floor', name: '机房地板', type: 'box', x: 0, y: -0.08, z: 0, w: 7.2, h: 0.16, d: 5, color: '#263248', label: false }];
    var cols = ['#2563eb', '#0ea5a4', '#7c3aed', '#f59e0b', '#ef4444'];
    for (var r = 0; r < 3; r++) for (var c = 0; c < 5; c++) o.push({ id: 'rack-' + r + '-' + c, name: '机柜 ' + String.fromCharCode(65 + r) + (c + 1), type: 'box', model: 'rack', x: -2.6 + c * 1.3, y: 0.75, z: -1.5 + r * 1.35, w: 0.95, h: 1.5, d: 1.0, color: cols[c], status: (r === 2 && c === 3) ? 'alert' : 'online', metrics: { 温度: (22 + c) + '℃', 负载: (45 + c * 8) + '%' } });
    o.push({ id: 'cold-aisle-1', name: '冷通道气流 A', type: 'path', x: 0, y: 0.05, z: 0, points: [[-3.6, -0.825], [3.4, -0.825]], width: 0.56, color: '#38bdf8', opacity: 0.6, flow: true, flowSpeed: 1.2, label: false, description: '第一排机柜前的冷通道送风。' });
    o.push({ id: 'cold-aisle-2', name: '冷通道气流 B', type: 'path', x: 0, y: 0.05, z: 0, points: [[-3.6, 0.525], [3.4, 0.525]], width: 0.56, color: '#38bdf8', opacity: 0.6, flow: true, flowSpeed: 1.2, label: false, description: '第二排机柜前的冷通道送风。' });
    o.push({ id: 'hot-aisle', name: '热通道回流', type: 'path', x: 0, y: 0.05, z: 0, points: [[-3.4, 1.875], [3.4, 1.875]], width: 0.5, color: '#f59e0b', opacity: 0.5, flow: true, flowSpeed: 0.9, label: false, description: '机柜背部热通道回流。' });
    return { preset: 'rack', title: '机柜阵列 · 数字孪生', subtitle: '15 个机柜 / 温度 / 负载 / 告警状态', theme: 'studio', distance: 15, center: [0, 0.9, 0], floor: 0, grid: false, camera: { rotX: 0.48, rotY: -0.62 }, objects: o, stats: [{ label: '在线机柜', value: '15', status: 'online' }, { label: '告警', value: '1', status: 'alert' }, { label: '平均负载', value: '61%', status: 'online' }], tasks: [{ name: '告警机柜排查', status: '进行中', owner: '运维组', progress: 30 }], instruments: [{ name: '温度传感器', value: 'TEMP-15', status: 'online' }] };
  }
  function presetStage() {
    return normalizeScene({ preset: 'stage', title: '孪生舞台', subtitle: '舞台 / 灯光 / 设备 / 演出任务数字孪生', theme: 'studio', distance: 17, center: [0, 0.9, 0], floor: 0, grid: false, camera: { rotX: 0.5, rotY: -0.6 },
      objects: [{ id: 'stage-base', name: '舞台', type: 'box', x: 0, y: -0.1, z: 0, w: 7.2, h: 0.2, d: 4.8, color: '#263248', label: false }, { id: 'backdrop', name: '背景屏', type: 'box', x: 0, y: 0.75, z: -2.1, w: 6.8, h: 1.5, d: 0.16, color: '#3b4d72', status: 'online' }, { id: 'performer', name: '主唱点位', type: 'box', model: 'human', x: 0, y: 0.9, z: -0.6, w: 0.9, h: 1.8, d: 0.8, color: '#0ea5a4', status: 'active', pulse: true }, { id: 'left-light', name: '左灯架', type: 'cylinder', x: -2.8, y: 1.1, z: 1.3, radius: 0.15, height: 2.2, color: '#ef4444', status: 'online' }, { id: 'right-light', name: '右灯架', type: 'cylinder', x: 2.8, y: 1.1, z: 1.3, radius: 0.15, height: 2.2, color: '#22c55e', status: 'online' }, { id: 'mix-console', name: '调音台', type: 'box', model: 'console', x: 2.2, y: 0.65, z: 1.8, w: 1.8, h: 1.3, d: 0.9, color: '#38bdf8', status: 'active', metrics: { 通道: '24', 主输出: '98 dB' } }, { id: 'light-console', name: '灯光控台', type: 'box', model: 'console', x: -2.2, y: 0.65, z: 1.8, w: 1.6, h: 1.2, d: 0.9, color: '#8b5cf6', status: 'online', metrics: { 灯组: '18', 场景: '主舞台' } }],
      stats: [{ label: '灯光', value: '98%', status: 'online' }, { label: '音响', value: '正常', status: 'online' }], tasks: [{ name: '彩排', status: '进行中', owner: '导演组', progress: 60 }], instruments: [{ name: '调光台', value: 'DMX-1', status: 'online' }] });
  }
  function customScene() {
    return normalizeScene({
      preset: 'custom', title: '自定义数字孪生场景', subtitle: '从零添加对象、数据、任务与仪器，打造属于你的动态 3D 场景', theme: 'studio', distance: 28, center: [0, 1, 0], floor: 6, grid: true, camera: { rotX: 0.55, rotY: -0.62 },
      objects: [{ id: 'ground', name: '基础平台', type: 'cylinder', x: 0, y: -0.15, z: 0, radius: 4.5, height: 0.3, color: '#334155', status: 'online', label: false, description: '自定义场景底台，可自由替换。' }, { id: 'main-node', name: '核心节点', type: 'box', model: 'generic', x: 0, y: 0.9, z: 0, w: 1.6, h: 1.8, d: 1.6, color: '#0ea5a4', status: 'active', description: '示例对象，点击后可编辑属性与指标。', metrics: { 状态: '运行中', 负载: '42%' }, pulse: true }],
      stats: [{ label: '节点', value: '1', status: 'online' }], tasks: [{ name: '示例任务', status: '待执行', owner: '你', progress: 0 }], instruments: [{ name: '示例仪器', value: 'DEV-01', status: 'online' }]
    });
  }
  function getPreset(name) {
    var data;
    if (name === 'lunar-base' || name === 'lunarBase') data = presetLunarBase();
    else if (name === 'solar-system' || name === 'solarSystem') data = presetSolarSystem();
    else if (name === 'city-traffic' || name === 'cityTraffic') data = presetCityTraffic();
    else if (name === 'rack') data = presetRack();
    else if (name === 'stage') data = presetStage();
    else if (name === 'room' || name === 'digital-room') data = presetRoom();
    else data = customScene();
    return normalizeScene(data);
  }

  var PRESETS = [
    ['lunar-base', '月球基地（大型）'], ['solar-system', '太阳系（大型）'], ['city-traffic', '城市交通（大型）'],
    ['digital-room', '数字机房'], ['rack', '机柜阵列'], ['stage', '孪生舞台'], ['custom', '自定义场景']
  ];
  function sceneById(s) { return normalizeScene(s); }
  function effectiveObject(o, time) {
    var copy = o, x = o.x, y = o.y, z = o.z, rot = num(o.rot, 0);
    var t = num(time, 0) / 1000;
    if (o.orbit) {
      var a = num(o.orbit.phase, 0) + t * num(o.orbit.speed, 0);
      x = num(o.orbit.cx, 0) + Math.cos(a) * num(o.orbit.radius, 10);
      z = num(o.orbit.cz, 0) + Math.sin(a) * num(o.orbit.radius, 10);
      y = o.orbit.y !== undefined ? num(o.orbit.y, o.y) : o.y;
    } else if (o.route && o.route.length) {
      var pts = o.route, len = 0, segs = [];
      for (var i = 0; i < pts.length - 1; i++) { var dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1]; var l = Math.hypot(dx, dz); segs.push({ a: pts[i], b: pts[i + 1], len: l }); len += l; }
      if (len > 0) {
        var d = ((num(o.routePhase, 0) + t * num(o.routeSpeed, 0) / Math.max(1, len)) % 1 + 1) % 1 * len;
        for (var j = 0; j < segs.length; j++) {
          if (d <= segs[j].len) { var k = segs[j].len ? d / segs[j].len : 0; x = segs[j].a[0] + (segs[j].b[0] - segs[j].a[0]) * k; z = segs[j].a[1] + (segs[j].b[1] - segs[j].a[1]) * k; break; }
          d -= segs[j].len;
        }
      }
    }
    if (o.spin) rot += t * num(o.spin, 0);
    return { x: x, y: y, z: z, rot: rot };
  }
  function cameraValue(camera) { return { rotX: camera && isFinite(camera.rotX) ? camera.rotX : 0.55, rotY: camera && isFinite(camera.rotY) ? camera.rotY : -0.62, zoom: camera && isFinite(camera.zoom) ? camera.zoom : 1, panX: camera ? num(camera.panX, 0) : 0, panY: camera ? num(camera.panY, 0) : 0 }; }
  function projectionFor(scene, camera, W, H) {
    var cam = cameraValue(camera); var center = (camera && Array.isArray(camera.target) && camera.target.length === 3) ? camera.target : (scene.center || [0, 0, 0]);
    var dist = num(scene.distance, 32);
    var focal = Math.min(W, H) * 1.35;
    var cy = Math.cos(cam.rotY), sy = Math.sin(cam.rotY), cx = Math.cos(cam.rotX), sx = Math.sin(cam.rotX);
    function project(x, y, z) {
      var dx = x - center[0], dy = y - center[1], dz = z - center[2];
      var x1 = dx * cy + dz * sy, z1 = -dx * sy + dz * cy;
      var y2 = dy * cx - z1 * sx, z2 = dy * sx + z1 * cx;
      var depth = Math.max(0.8, dist - z2);
      var scale = focal * cam.zoom / depth;
      return { x: W / 2 + x1 * scale + cam.panX, y: H * 0.56 - y2 * scale + cam.panY, depth: depth, scale: scale, z2: z2 };
    }
    return { project: project, center: center, cam: cam, W: W, H: H };
  }
  function shade(hex, factor) {
    var m = String(hex || '#64748b').match(/^#?([0-9a-f]{6})$/i), n = m ? parseInt(m[1], 16) : 0x64748b;
    var r = clamp(Math.round(((n >> 16) & 255) * factor), 0, 255), g = clamp(Math.round(((n >> 8) & 255) * factor), 0, 255), b = clamp(Math.round((n & 255) * factor), 0, 255);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function hexRgba(hex, a) { var m = String(hex || '#64748b').match(/^#?([0-9a-f]{6})$/i), n = m ? parseInt(m[1], 16) : 0x64748b; return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }
  function rotateY(x, z, deg) { var a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; }
  function drawBox(ctx, pr, o, eff, time) {
    var hw = o.w / 2, hh = o.h / 2, hd = o.d / 2, faces = [];
    var base = [[-hw, -hh, -hd], [hw, -hh, -hd], [hw, hh, -hd], [-hw, hh, -hd], [-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]];
    var shadePulse = o.pulse ? 0.94 + 0.08 * Math.sin(num(time, 0) / 1000 * 3 + o.x) : 1;
    var pts3 = base.map(function (p) { var rz = rotateY(p[0], p[2], eff.rot); return pr.project(eff.x + rz[0], eff.y + p[1], eff.z + rz[1]); });
    [[[0, 1, 2, 3], 0.62], [[4, 7, 6, 5], 0.84], [[0, 3, 7, 4], 0.72], [[1, 5, 6, 2], 1.02], [[3, 2, 6, 7], 0.94], [[0, 4, 5, 1], 0.48]].forEach(function (def) {
      var pts = def[0].map(function (i) { return pts3[i]; });
      var depth = pts.reduce(function (n, p) { return n + p.depth; }, 0) / pts.length;
      faces.push({ pts: pts, depth: depth, shade: def[1] * shadePulse });
    });
    return faces.map(function (f) { return { depth: f.depth, draw: function () { ctx.beginPath(); ctx.moveTo(f.pts[0].x, f.pts[0].y); for (var i = 1; i < f.pts.length; i++) ctx.lineTo(f.pts[i].x, f.pts[i].y); ctx.closePath(); ctx.fillStyle = shade(o.color, f.shade); ctx.globalAlpha = o.opacity; ctx.fill(); ctx.strokeStyle = hexRgba('#ffffff', 0.18); ctx.lineWidth = 1; ctx.stroke(); ctx.globalAlpha = 1; } }; });
  }
  function drawCylinder(ctx, pr, o, eff, time) {
    var segs = 12, faces = [], r = o.radius, h = o.height, half = h / 2;
    var topPts = [], bottomPts = [];
    for (var i = 0; i < segs; i++) {
      var a = i / segs * Math.PI * 2, cx = Math.cos(a) * r, cz = Math.sin(a) * r;
      var rt = rotateY(cx, cz, eff.rot);
      topPts.push(pr.project(eff.x + rt[0], eff.y + half, eff.z + rt[1]));
      bottomPts.push(pr.project(eff.x + rt[0], eff.y - half, eff.z + rt[1]));
    }
    var tc = pr.project(eff.x, eff.y + half, eff.z), bc = pr.project(eff.x, eff.y - half, eff.z);
    var pulse = o.pulse ? 0.94 + 0.08 * Math.sin(num(time, 0) / 1000 * 3 + o.x) : 1;
    var topFace = { pts: topPts, depth: tc.depth - 0.01, shade: 1.18 * pulse }, bottomFace = { pts: bottomPts, depth: bc.depth, shade: 0.55 };
    faces.push(topFace, bottomFace);
    for (var j = 0; j < segs; j++) {
      var k = (j + 1) % segs, pts = [topPts[j], topPts[k], bottomPts[k], bottomPts[j]];
      var avg = (topPts[j].depth + topPts[k].depth + bottomPts[j].depth + bottomPts[k].depth) / 4;
      faces.push({ pts: pts, depth: avg, shade: (0.68 + 0.25 * Math.abs(Math.sin((j + 0.5) / segs * Math.PI * 2 + eff.rot * Math.PI / 180))) * pulse });
    }
    return faces.map(function (f) { return { depth: f.depth, draw: function () { ctx.beginPath(); ctx.moveTo(f.pts[0].x, f.pts[0].y); for (var i = 1; i < f.pts.length; i++) ctx.lineTo(f.pts[i].x, f.pts[i].y); ctx.closePath(); ctx.fillStyle = shade(o.color, f.shade); ctx.globalAlpha = o.opacity; ctx.fill(); ctx.strokeStyle = hexRgba('#ffffff', 0.16); ctx.lineWidth = 0.8; ctx.stroke(); ctx.globalAlpha = 1; } }; });
  }
  function drawSphere(ctx, pr, o, eff, time) {
    var c = pr.project(eff.x, eff.y, eff.z), radius = Math.max(2, o.radius * c.scale);
    var pulse = o.pulse ? 1 + 0.05 * Math.sin(num(time, 0) / 1000 * 3 + o.x) : 1;
    var blink = o.blink ? 0.55 + 0.45 * Math.abs(Math.sin(num(time, 0) / 1000 * 4)) : 1;
    var drawable = { depth: c.depth, draw: function () {
      if (o.glow > 0) { var gl = ctx.createRadialGradient(c.x, c.y, radius * 0.4, c.x, c.y, radius * (2.2 + o.glow)); gl.addColorStop(0, hexRgba(o.color, 0.42 * o.glow * blink)); gl.addColorStop(1, hexRgba(o.color, 0)); ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(c.x, c.y, radius * (2.2 + o.glow), 0, Math.PI * 2); ctx.fill(); }
      var g = ctx.createRadialGradient(c.x - radius * 0.35, c.y - radius * 0.35, radius * 0.1, c.x, c.y, radius * 1.05);
      g.addColorStop(0, shade(o.color, 1.35)); g.addColorStop(0.55, shade(o.color, 0.92 * pulse)); g.addColorStop(1, shade(o.color, 0.42));
      ctx.globalAlpha = o.opacity * blink; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c.x, c.y, radius * pulse, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    } };
    var extras = [];
    if (o.id === 'earth-moon' || (o.name && o.name.indexOf('地球') === 0)) {
      extras.push({ depth: c.depth + 0.002, draw: function () { ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(eff.rot * Math.PI / 180); ctx.strokeStyle = hexRgba('#fde68a', 0.7); ctx.lineWidth = Math.max(1, radius * 0.18); ctx.beginPath(); ctx.ellipse(0, 0, radius * 1.75, radius * 0.48, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); } });
    }
    return [drawable].concat(extras);
  }
  function drawRing(ctx, pr, o, eff, time) {
    var pts = [], r = o.radius, inner = clamp(o.inner, 0.05, 0.95), count = 64;
    for (var i = 0; i <= count; i++) {
      var a = i / count * Math.PI * 2;
      var p = o.vertical ? [Math.cos(a) * r, Math.sin(a) * r, 0] : [Math.cos(a) * r, 0, Math.sin(a) * r];
      var rr = rotateY(p[0], p[2], eff.rot);
      pts.push(pr.project(eff.x + rr[0], eff.y + p[1], eff.z + rr[1]));
    }
    var c = pr.project(eff.x, eff.y, eff.z);
    var depth = c.depth + 0.02;
    var dash = o.dashed ? [6, 5] : [];
    return [{ depth: depth, draw: function () {
      ctx.save(); ctx.globalAlpha = o.opacity; ctx.strokeStyle = o.color; ctx.lineWidth = Math.max(1, o.ringWidth * Math.min(3, c.scale * 0.35)); if (dash.length) { ctx.setLineDash(dash); if (o.flow) ctx.lineDashOffset = -num(time, 0) / 40; }
      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y); ctx.stroke();
      if (o.inner < 0.9) { var r2 = r * inner; var pts2 = []; for (var j = 0; j <= count; j++) { var a = j / count * Math.PI * 2; var q = o.vertical ? [Math.cos(a) * r2, Math.sin(a) * r2, 0] : [Math.cos(a) * r2, 0, Math.sin(a) * r2]; var rr2 = rotateY(q[0], q[2], eff.rot); pts2.push(pr.project(eff.x + rr2[0], eff.y + q[1], eff.z + rr2[1])); } ctx.beginPath(); ctx.moveTo(pts2[0].x, pts2[0].y); for (var k = 1; k < pts2.length; k++) ctx.lineTo(pts2[k].x, pts2[k].y); ctx.stroke(); }
      ctx.restore();
    } }];
  }
  function drawPath(ctx, pr, o, eff, time) {
    var pts = o.points && o.points.length ? o.points : o.route;
    if (!pts || pts.length < 2) return [];
    var proj = pts.map(function (p) { return pr.project(p[0], o.y, p[1]); });
    var avg = proj.reduce(function (n, p) { return n + p.depth; }, 0) / proj.length;
    return [{ depth: avg + 0.05, draw: function () {
      ctx.save(); ctx.globalAlpha = o.opacity; ctx.strokeStyle = o.color; ctx.lineWidth = Math.max(1, o.width * Math.min(8, pr.project(o.x, eff.y, o.z).scale * 0.2)); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (o.dashed || o.flow) { ctx.setLineDash(o.flow ? [10, 8] : [8, 7]); if (o.flow) ctx.lineDashOffset = -num(time, 0) / (42 / Math.max(0.1, num(o.flowSpeed, 1))); }
      ctx.beginPath(); ctx.moveTo(proj[0].x, proj[0].y); for (var i = 1; i < proj.length; i++) ctx.lineTo(proj[i].x, proj[i].y); if (o.closed) ctx.closePath(); ctx.stroke(); ctx.restore();
    } }];
  }
  function statusColor(o) { return STATUS_COLORS[o.status] || (o.status ? safeColor(o.color, '#38bdf8') : ''); }
  function drawLabels(ctx, pr, scene, objects, time, selectedId, showLabels) {
    if (showLabels === false) return;
    ctx.save(); ctx.font = '12px system-ui,-apple-system,"Noto Sans SC",sans-serif'; ctx.textBaseline = 'middle';
    objects.forEach(function (o) {
      if (!o.showLabel) return;
      var eff = effectiveObject(o, time), c = pr.project(eff.x, eff.y + (o.type === 'box' ? o.h / 2 : (o.type === 'cylinder' ? o.height / 2 : o.radius || 0.3)) + 0.25, eff.z);
      if (c.depth < 1) return;
      var text = o.type === 'label' ? (o.text || o.name) : (o.label ? o.name : '');
      if (!text) return;
      var metric = o.metrics && Object.keys(o.metrics)[0] ? String(o.metrics[Object.keys(o.metrics)[0]]) : '';
      var title = String(text || '').slice(0, 28), sub = metric ? String(metric).slice(0, 22) : '';
      var w1 = ctx.measureText(title).width, w2 = ctx.measureText(sub).width;
      var w = Math.max(w1, w2) + 26, h = sub ? 38 : 24;
      var x = clamp(c.x + 8, 8, pr.W - w - 8), y = clamp(c.y - h - 4, 8, pr.H - h - 8);
      var sc = statusColor(o);
      ctx.fillStyle = o.id === selectedId ? 'rgba(56,189,248,.85)' : 'rgba(8,15,28,.78)';
      ctx.strokeStyle = o.id === selectedId ? '#7dd3fc' : 'rgba(148,163,184,.35)';
      ctx.lineWidth = 1;
      roundRect(ctx, x, y, w, h, 7); ctx.fill(); ctx.stroke();
      if (sc) { ctx.fillStyle = sc; ctx.beginPath(); ctx.arc(x + 10, y + 12, 3.5, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#e8f2ff'; ctx.fillText(title, x + 18, y + 12);
      if (sub) { ctx.fillStyle = 'rgba(190,210,235,.85)'; ctx.font = '10px system-ui,sans-serif'; ctx.fillText(sub, x + 18, y + 27); ctx.font = '12px system-ui,sans-serif'; }
    });
    ctx.restore();
  }
  function roundRect(ctx, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function render(canvas, rawScene, camera, timeMs, opts) {
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext('2d', { willReadFrequently: true }); if (!ctx) return;
    var scene = rawScene && rawScene.version ? rawScene : normalizeScene(rawScene);
    var rawW = canvas.width || 960, rawH = canvas.height || 540;
    // Canvas 回退以 960×540 为逻辑坐标渲染，再整体缩放到高 DPI backing，保证字体/线宽/模型比例清晰一致
    var W = 960, H = 540;
    ctx.setTransform(rawW / W, 0, 0, rawH / H, 0, 0);
    var theme = THEMES[scene.theme] || THEMES.studio;
    var bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, theme.top); bg.addColorStop(1, theme.bottom);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // 星空 / 氛围粒子（确定性随机，不依赖 Math.random 以免画面闪烁）
    if (theme.star) {
      ctx.save();
      for (var i = 0; i < 110; i++) {
        var sx = (Math.sin(i * 12.9898 + 3.1) * 43758.5453) % 1; sx = Math.abs(sx) * W;
        var sy = (Math.sin(i * 78.233 + 1.7) * 12543.125) % 1; sy = Math.abs(sy) * H * 0.82;
        var tw = 0.35 + 0.35 * Math.abs(Math.sin(i + num(timeMs, 0) / 1600));
        ctx.fillStyle = 'rgba(210,230,255,' + tw.toFixed(3) + ')'; ctx.fillRect(sx, sy, i % 7 === 0 ? 2 : 1, i % 7 === 0 ? 2 : 1);
      }
      ctx.restore();
    }
    var pr = projectionFor(scene, camera || scene.camera, W, H);
    // 地面网格
    if (scene.grid && scene.floor > 0) {
      ctx.save(); ctx.strokeStyle = theme.grid; ctx.lineWidth = 1;
      var half = scene.floor, y = 0, step = Math.max(1, half / 6);
      for (var g = -half; g <= half + 0.001; g += step) {
        var a = pr.project(g, y, -half), b = pr.project(g, y, half); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        var c = pr.project(-half, y, g), d = pr.project(half, y, g); ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.stroke();
      }
      ctx.restore();
    }
    var drawables = [];
    var objects = scene.objects || [];
    objects.forEach(function (o) {
      var eff = effectiveObject(o, timeMs);
      if (o.type === 'box') drawables = drawables.concat(drawBox(ctx, pr, o, eff, timeMs));
      else if (o.type === 'cylinder') drawables = drawables.concat(drawCylinder(ctx, pr, o, eff, timeMs));
      else if (o.type === 'sphere') drawables = drawables.concat(drawSphere(ctx, pr, o, eff, timeMs));
      else if (o.type === 'ring') drawables = drawables.concat(drawRing(ctx, pr, o, eff, timeMs));
      else if (o.type === 'path') drawables = drawables.concat(drawPath(ctx, pr, o, eff, timeMs));
      // label 类型对象在标注层统一绘制
    });
    drawables.sort(function (a, b) { return b.depth - a.depth; });
    drawables.forEach(function (d) { try { d.draw(); } catch (e) {} });
    // 选中对象高亮框
    if (opts && opts.selectedId) {
      var sel = objects.filter(function (o) { return o.id === opts.selectedId; })[0];
      if (sel) {
        var effS = effectiveObject(sel, timeMs), cs = pr.project(effS.x, effS.y, effS.z);
        var rr = Math.max(18, (sel.radius || Math.max(sel.w || 0, sel.h || 0, sel.d || 0) / 2 || 1) * cs.scale + 8);
        ctx.save(); ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.arc(cs.x, cs.y, Math.min(rr, Math.max(W, H)), 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      }
    }
    drawLabels(ctx, pr, scene, objects, timeMs, opts && opts.selectedId, opts && opts.showLabels);
    // 标题水印
    ctx.save(); ctx.fillStyle = theme.text; ctx.globalAlpha = 0.92; ctx.font = '600 18px system-ui,-apple-system,"Noto Sans SC",sans-serif'; ctx.textBaseline = 'top'; ctx.fillText(scene.title, 20, 16);
    if (scene.subtitle) { ctx.font = '11px system-ui,-apple-system,"Noto Sans SC",sans-serif'; ctx.fillStyle = hexRgba(theme.text, 0.72); ctx.fillText(scene.subtitle.slice(0, 80), 20, 42); }
    ctx.font = '10px ui-monospace,monospace'; ctx.fillStyle = hexRgba(theme.text, 0.45); var tag = 'MG · 3D DIGITAL TWIN'; ctx.textAlign = 'right'; ctx.fillText(tag, W - 16, H - 20); ctx.textAlign = 'left'; ctx.restore();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  function pick(rawScene, camera, canvas, x, y, timeMs, showLabels) {
    if (!canvas) return null;
    var scene = rawScene && rawScene.version ? rawScene : normalizeScene(rawScene);
    var rawW = canvas.width || 960, rawH = canvas.height || 540;
    x = x * 960 / rawW; y = y * 540 / rawH;
    var W = 960, H = 540;
    var pr = projectionFor(scene, camera || scene.camera, W, H), best = null, bestD = Infinity;
    (scene.objects || []).forEach(function (o) {
      if (o.type === 'ring' || o.type === 'path') {
        // 对 ring/path 使用中心点做宽松点击
      }
      var eff = effectiveObject(o, timeMs), c = pr.project(eff.x, eff.y, eff.z);
      var r = o.type === 'label' ? 24 : Math.max(14, (o.radius || Math.max(o.w || 0, o.h || 0, o.d || 0) / 2 || 1) * c.scale + 8);
      var d = Math.hypot(x - c.x, y - c.y);
      if (d <= r && d < bestD) { bestD = d; best = o; }
    });
    return best;
  }

  window.MGScene3D = {
    VERSION: 1,
    PRESETS: PRESETS,
    STATUS_COLORS: STATUS_COLORS,
    STATUS_LABELS: STATUS_LABELS,
    TYPE_LABELS: TYPE_LABELS,
    MODEL_LABELS: MODEL_LABELS,
    THEMES: THEMES,
    MAX_OBJECTS: MAX_OBJECTS,
    getPreset: getPreset,
    normalizeScene: normalizeScene,
    normalizeObject: normalizeObject,
    defaultCamera: defaultCamera,
    effectiveObject: effectiveObject,
    render: render,
    pick: pick,
    hexRgba: hexRgba,
    shade: shade
  };
})();
