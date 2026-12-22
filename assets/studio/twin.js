/* 硅上微光 · 后台数据孪生工作台：多维表格 + 多字段关系联动 + 多维视图 + 3D 数字孪生 */
(function () {
  'use strict';
  var C = null, S = null, ROOT = null, MODAL = null, RAF = 0, RESIZE = null;
  var STATUS_MAP = { online: 'online', active: 'active', warning: 'warning', alert: 'alert', offline: 'offline', '在线': 'online', '运行中': 'active', '预警': 'warning', '告警': 'alert', '离线': 'offline' };
  var STATUS_LABEL = { online: '在线', active: '运行中', warning: '预警', alert: '告警', offline: '离线' };
  var TYPE_LABEL = { text: '文本', longtext: '长文本', number: '数字', date: '日期', select: '单选', multi_select: '多选', checkbox: '勾选', url: '链接', email: '邮箱', relation: '关联', formula: '公式/汇总' };
  var VIEW_LABEL = { grid: '多维表格', board: '看板', gallery: '画廊', relation: '关系联动表', calendar: '日历', twin3d: '3D 孪生联动' };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function uid(prefix) { return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6); }
  function toast(msg, type) { try { C.toast(msg, type); } catch (e) {} }
  function errMsg(e) { try { return C.errMsg(e); } catch (err) { return (e && e.message) || '请求失败'; } }
  function safeTime(v) { try { if (!v) return '—'; var d = new Date(Number(v)); if (!isFinite(d.getTime())) return String(v); return d.toLocaleString('zh-CN', { hour12: false }); } catch (e) { return '—'; } }
  function fieldOf(table, key) { return (table && table.fields || []).filter(function (f) { return f.key === key; })[0] || null; }
  function rowOf(table, id) { return (table && table.rows || []).filter(function (r) { return r.id === id; })[0] || null; }
  function tableOf(id) { return (S.ws.tables || []).filter(function (t) { return t.id === id; })[0] || null; }
  function viewOf(id) { return (S.ws.views || []).filter(function (v) { return v.id === id; })[0] || null; }
  function relationOf(id) { return (S.ws.relations || []).filter(function (r) { return r.id === id; })[0] || null; }
  function sceneOf(id) { return (S.ws.scenes || []).filter(function (s) { return s.id === id; })[0] || null; }
  function fieldOptions(table, selected) { return (table && table.fields || []).map(function (f) { return '<option value="' + esc(f.key) + '"' + (String(selected || '') === String(f.key) ? ' selected' : '') + '>' + esc(f.label || f.key) + '</option>'; }).join(''); }
  function selectOptions(list, selected, emptyLabel) {
    var html = emptyLabel !== undefined ? '<option value="">' + esc(emptyLabel) + '</option>' : '';
    (list || []).forEach(function (item) {
      var v = Array.isArray(item) ? item[0] : item; var l = Array.isArray(item) ? item[1] : item;
      html += '<option value="' + esc(v) + '"' + (String(selected == null ? '' : selected) === String(v) ? ' selected' : '') + '>' + esc(l) + '</option>';
    });
    return html;
  }
  function optionList(field) { return (field && field.options || []).map(function (o) { return typeof o === 'string' ? [o, STATUS_LABEL[o] || ({ open: '待处理', in_progress: '进行中', done: '已完成', blocked: '受阻', P0: 'P0 紧急', P1: 'P1 高', P2: 'P2 普通', server: '服务器', storage: '存储', network: '网络', power: '能源', sensor: '传感器', building: '建筑' }[o] || o)] : [o.value, o.label || o.value]; }); }
  function compareVal(a, b) { if (typeof a === 'number' && typeof b === 'number') return a - b; return String(a == null ? '' : a).localeCompare(String(b == null ? '' : b), 'zh-CN'); }
  function normVal(v) { if (v === undefined || v === null) return ''; if (Array.isArray(v)) return v.map(String).join('|').trim(); return String(v).trim(); }
  function relMatchRows(ws, rel, tableId, sourceRow) {
    var isLeft = rel.leftTableId === tableId;
    var target = tableOf(isLeft ? rel.rightTableId : rel.leftTableId);
    if (!target) return { target: null, rows: [] };
    for (var i = 0; i < (rel.mappings || []).length; i++) {
      var m = rel.mappings[i]; var sf = isLeft ? m.leftField : m.rightField;
      if (!normVal(sourceRow[sf])) return { target: target, rows: [] };
    }
    var rows = (target.rows || []).filter(function (row) {
      return (rel.mappings || []).every(function (m) {
        var sf = isLeft ? m.leftField : m.rightField; var tf = isLeft ? m.rightField : m.leftField;
        return normVal(row[tf]) === normVal(sourceRow[sf]);
      });
    });
    return { target: target, rows: rows };
  }
  function formatCell(field, value) {
    if (!field) return String(value == null ? '' : value);
    if (field.type === 'checkbox') return value ? '✓' : '—';
    if (field.type === 'date') return value ? String(value).slice(0, 10) : '—';
    if (Array.isArray(value)) return value.join('、');
    if (value === undefined || value === null || value === '') return '—';
    if (field.type === 'select') { var hit = optionList(field).filter(function (o) { return String(o[0]) === String(value); })[0]; return hit ? hit[1] : String(value); }
    return String(value);
  }

  function formulaTargetTable(table, rel) {
    if (!table || !rel) return null;
    if (rel.leftTableId === table.id) return tableOf(rel.rightTableId);
    if (rel.rightTableId === table.id) return tableOf(rel.leftTableId);
    return null;
  }
  function formulaValue(table, row, field) {
    if (!field || field.type !== 'formula') return '';
    var cfg = field.formula || {}; var rel = relationOf(cfg.relationId);
    if (!rel || ![rel.leftTableId, rel.rightTableId].includes(table.id)) return '—';
    var target = formulaTargetTable(table, rel); if (!target) return '—';
    var match = relMatchRows(S.ws, rel, table.id, row).rows;
    var agg = cfg.aggregate || 'count';
    if (agg === 'count' || (cfg.type === 'count')) return String(match.length);
    var targetField = fieldOf(target, cfg.fieldId);
    if (!targetField) return '—';
    if (agg === 'lookup' || cfg.type === 'lookup') {
      var vals = [];
      match.forEach(function (r) { var v = r[targetField.key]; if (Array.isArray(v)) v.forEach(function (x) { vals.push(String(x)); }); else if (v !== '' && v !== null && v !== undefined) vals.push(String(v)); });
      var uniq = vals.filter(function (v, i) { return vals.indexOf(v) === i; });
      return uniq.length ? uniq.slice(0, 8).join('、') + (uniq.length > 8 ? ' 等 ' + uniq.length + ' 项' : '') : '—';
    }
    var nums = match.map(function (r) { return Number(r[targetField.key]); }).filter(function (n) { return Number.isFinite(n); });
    if (!nums.length) return '—';
    if (agg === 'avg') return String(Math.round(nums.reduce(function (a, b) { return a + b; }, 0) / nums.length * 100) / 100);
    if (agg === 'min') return String(Math.min.apply(null, nums));
    if (agg === 'max') return String(Math.max.apply(null, nums));
    return String(Math.round(nums.reduce(function (a, b) { return a + b; }, 0) * 100) / 100);
  }
  function valueOfField(table, row, field) { return field.type === 'formula' ? formulaValue(table, row, field) : row[field.key]; }
  function formulaConfigHtml(table, cfg) {
    cfg = cfg || {};
    var rels = (S.ws.relations || []).filter(function (r) { return r.leftTableId === table.id || r.rightTableId === table.id; });
    if (!rels.length) return '<p class="a-muted">当前数据表没有表关系；请先创建表关系，再配置公式/汇总字段。</p>';
    var agg = cfg.aggregate || (cfg.type === 'lookup' ? 'lookup' : (cfg.type === 'count' ? 'count' : 'sum'));
    var relId = cfg.relationId && rels.some(function (r) { return r.id === cfg.relationId; }) ? cfg.relationId : rels[0].id;
    var rel = relations(relId); var target = formulaTargetTable(table, rel);
    var aggs = [['count', '计数（关联记录数）'], ['sum', '求和'], ['avg', '平均值'], ['min', '最小值'], ['max', '最大值'], ['lookup', '查找拼接']];
    return '<div class="tw-form-grid"><label class="tw-field"><span>汇总方式</span><select class="a-select" data-f-agg>' + selectOptions(aggs, agg) + '</select></label><label class="tw-field"><span>关联关系</span><select class="a-select" data-f-rel>' + selectOptions(rels.map(function (r) { return [r.id, r.name]; }), relId) + '</select></label></div><label class="tw-field"><span>目标字段（计数无需选择）</span><select class="a-select" data-f-field>' + fieldOptions(target, cfg.fieldId || '') + '</select></label>';
  }
  function relations(relId) { return (S.ws.relations || []).filter(function (r) { return r.id === relId; })[0] || null; }
  function wireFormulaConfig(m, table) {
    var relSel = m.q('[data-f-rel]'), fieldSel = m.q('[data-f-field]');
    if (!relSel || !fieldSel) return;
    relSel.addEventListener('change', function () { var target = formulaTargetTable(table, relations(relSel.value)); fieldSel.innerHTML = fieldOptions(target, ''); });
  }
  function collectFormulaConfig(m) {
    var relSel = m.q('[data-f-rel]'); if (!relSel) return null;
    var agg = (m.q('[data-f-agg]') && m.q('[data-f-agg]').value) || 'count';
    var relationId = relSel.value; var fieldId = (m.q('[data-f-field]') && m.q('[data-f-field]').value) || '';
    var type = agg === 'count' ? 'count' : (agg === 'lookup' ? 'lookup' : 'rollup');
    return { type: type, relationId: relationId, fieldId: fieldId, aggregate: agg };
  }

  /* ---------------- API ---------------- */
  function saveWorkspace(reason, rerender) {
    return C.api('/twin', { method: 'PUT', body: { workspace: S.ws, expectedUpdatedAt: S.updatedAt, reason: reason || '保存数据孪生工作区' } }).then(function (r) {
      S.ws = r.workspace; S.updatedAt = r.updatedAt;
      if (rerender !== false) renderAll();
      return r;
    });
  }
  function reloadWorkspace(notice) {
    return C.api('/twin').then(function (r) {
      initState(r.workspace, r.updatedAt);
      renderAll();
      if (notice) toast(notice);
    }).catch(function (e) { toast(errMsg(e), 'fail'); });
  }
  function runOp(payload) {
    return C.api('/twin/ops', { method: 'POST', body: Object.assign({ reason: '数据孪生联动操作' }, payload) }).then(function (r) {
      S.ws = r.workspace; S.updatedAt = r.updatedAt; S.lastChanges = r.changes || [];
      return r;
    });
  }

  function initState(ws, updatedAt) {
    var previousScene = S && S.sceneId;
    var previousGis = S && ['three', 'navara', 'moon'].includes(S.gisMode) ? S.gisMode : 'three';
    S = {
      ws: ws || { title: '', tables: [], relations: [], views: [], scenes: [] }, updatedAt: Number(updatedAt) || 0,
      activeViewId: '', activeTableId: '', selectedRowId: '', selectedObjectId: '', search: '', sortField: '', sortDir: 'asc',
      sceneId: previousScene || '', camera: S && S.camera ? S.camera : { rotX: 0.52, rotY: -0.62, zoom: 1, panX: 0, panY: 0 }, showLabels: true, lastChanges: [], toastMsg: '',
      gisMode: previousGis, navaraHandle: null, navaraToken: 0, moonHandle: null, moonToken: 0, moonSaveTimer: 0
    };
    var views = S.ws.views || [];
    var twinView = views.filter(function (v) { return v.type === 'twin3d'; })[0];
    var firstView = twinView || views[0];
    S.activeViewId = firstView ? firstView.id : '';
    S.activeTableId = firstView ? firstView.tableId : (S.ws.tables[0] ? S.ws.tables[0].id : '');
    S.sortField = firstView ? (firstView.sortField || '') : '';
    S.sortDir = firstView && firstView.sortDir === 'desc' ? 'desc' : 'asc';
    if (firstView && firstView.type === 'twin3d') S.sceneId = firstView.sceneId || (S.ws.scenes[0] ? S.ws.scenes[0].id : '');
    if (!S.sceneId) S.sceneId = S.ws.scenes[0] ? S.ws.scenes[0].id : '';
    S.selectedRowId = '';
    S.selectedObjectId = '';
  }

  /* ---------------- modal ---------------- */
  function closeModal() { if (MODAL) { try { MODAL.remove(); } catch (e) {} MODAL = null; } }
  function openModal(title, bodyHtml, footerHtml, onMount, width) {
    closeModal();
    var wrap = document.createElement('div'); wrap.className = 'tw-modal-back'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true');
    wrap.innerHTML = '<div class="tw-modal' + (width ? ' wide' : '') + '" role="document"><div class="tw-modal-head"><h2>' + esc(title) + '</h2><button type="button" class="a-icon tw-modal-x" aria-label="关闭">×</button></div><div class="tw-modal-body">' + bodyHtml + '</div><div class="tw-modal-foot">' + (footerHtml || '') + '</div></div>';
    document.body.appendChild(wrap); MODAL = wrap;
    wrap.addEventListener('click', function (e) { if (e.target === wrap) closeModal(); });
    wrap.querySelector('.tw-modal-x').addEventListener('click', closeModal);
    document.addEventListener('keydown', function onEsc(ev) { if (ev.key === 'Escape' && MODAL === wrap) { closeModal(); document.removeEventListener('keydown', onEsc); } });
    function q(sel) { return wrap.querySelector(sel); }
    function qa(sel) { return Array.prototype.slice.call(wrap.querySelectorAll(sel)); }
    if (onMount) onMount({ wrap: wrap, q: q, qa: qa, close: closeModal });
    return { wrap: wrap, q: q, qa: qa, close: closeModal };
  }
  function fieldInput(key, label, value, type, placeholder, options) {
    var html = '<label class="tw-field"><span>' + esc(label) + '</span>';
    if (type === 'textarea') html += '<textarea class="a-textarea" data-tw-field="' + esc(key) + '" rows="3" placeholder="' + esc(placeholder || '') + '">' + esc(value || '') + '</textarea>';
    else if (type === 'select') html += '<select class="a-select" data-tw-field="' + esc(key) + '">' + (options || '') + '</select>';
    else html += '<input class="a-input" data-tw-field="' + esc(key) + '" type="' + esc(type || 'text') + '" value="' + esc(value == null ? '' : value) + '" placeholder="' + esc(placeholder || '') + '">';
    return html + '</label>';
  }
  function readField(wrap, key) { var el = wrap.querySelector('[data-tw-field="' + key + '"]'); return el ? el.value.trim() : ''; }

  /* ---------------- create / edit structures ---------------- */
  function openAddTable() {
    var body = '<div class="tw-form-grid">' + fieldInput('name', '数据表名称', '', 'text', '例如：设备资产') + fieldInput('icon', '图标', '▦', 'text', '▦ / ◈ / ◆') + fieldInput('description', '说明', '', 'text', '一句话描述') + '</div><p class="a-muted">新表会自动创建“记录ID”和“名称”两个基础字段，随后可添加任意字段。</p>';
    var footer = '<button type="button" class="a-btn" data-tw-cancel>取消</button><button type="button" class="a-btn a-btn-primary" data-tw-save>创建数据表</button>';
    openModal('新建数据表', body, footer, function (m) {
      m.q('[data-tw-cancel]').addEventListener('click', closeModal);
      m.q('[data-tw-save]').addEventListener('click', function () {
        var name = readField(m.wrap, 'name'); if (!name) { toast('请填写数据表名称', 'fail'); return; }
        var tbl = { id: uid('tbl'), name: name, icon: readField(m.wrap, 'icon') || '▦', description: readField(m.wrap, 'description'), fields: [{ id: uid('fld'), key: 'id', label: '记录ID', type: 'text', required: true }, { id: uid('fld'), key: 'name', label: '名称', type: 'text' }], rows: [] };
        S.ws.tables.push(tbl);
        var v = { id: uid('view'), name: name + '视图', tableId: tbl.id, type: 'grid' }; S.ws.views.push(v); S.activeViewId = v.id; S.activeTableId = tbl.id;
        closeModal(); saveWorkspace('新建多维数据表').then(function () { toast('数据表已创建'); }).catch(function (e) { toast(errMsg(e), 'fail'); });
      });
    });
  }
  function openAddField(tableId) {
    var table = tableOf(tableId); if (!table) return;
    var body = '<div class="tw-form-grid">' + fieldInput('label', '字段名称', '', 'text', '例如：负责人') + fieldInput('key', '字段标识（英文）', '', 'text', '例如：owner') + fieldInput('type', '字段类型', 'text', 'select', '', Object.keys(TYPE_LABEL).map(function (k) { return '<option value="' + k + '">' + esc(TYPE_LABEL[k]) + '</option>'; }).join('')) + fieldInput('options', '选项（逗号分隔，单选/多选时填写）', '', 'text', '例如：online,warning,alert') + '</div><div data-add-formula hidden></div>';
    var footer = '<button type="button" class="a-btn" data-tw-cancel>取消</button><button type="button" class="a-btn a-btn-primary" data-tw-save>添加字段</button>';
    openModal('添加字段 · ' + table.name, body, footer, function (m) {
      var typeSel = m.q('[data-tw-field="type"]'), fbox = m.q('[data-add-formula]');
      function syncFormulaBox() { if (typeSel.value === 'formula') { fbox.hidden = false; fbox.innerHTML = formulaConfigHtml(table, {}); wireFormulaConfig(m, table); } else { fbox.hidden = true; fbox.innerHTML = ''; } }
      typeSel.addEventListener('change', syncFormulaBox); syncFormulaBox();
      m.q('[data-tw-cancel]').addEventListener('click', closeModal);
      m.q('[data-tw-save]').addEventListener('click', function () {
        var label = readField(m.wrap, 'label'); if (!label) { toast('请填写字段名称', 'fail'); return; }
        var key = readField(m.wrap, 'key') || ('field_' + ((table.fields || []).length + 1));
        key = key.replace(/[^a-zA-Z0-9_]/g, '_'); if (fieldOf(table, key)) { toast('字段标识已存在', 'fail'); return; }
        var type = readField(m.wrap, 'type') || 'text';
        var f = { id: uid('fld'), key: key, label: label, type: type };
        if (type === 'select' || type === 'multi_select') { var opts = readField(m.wrap, 'options'); f.options = opts ? opts.split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean) : []; }
        if (type === 'formula') { var fc = collectFormulaConfig(m); if (!fc || !fc.relationId) { toast('请先选择关联关系', 'fail'); return; } f.formula = fc; }
        table.fields.push(f);
        (table.rows || []).forEach(function (r) { if (r[key] === undefined) r[key] = type === 'checkbox' ? false : (type === 'number' ? 0 : (type === 'multi_select' ? [] : '')); });
        closeModal(); saveWorkspace('添加字段').then(function () { toast('字段已添加'); }).catch(function (e) { toast(errMsg(e), 'fail'); });
      });
    });
  }
  function refreshRelationModal(leftSel, rightSel, mapBox, syncBox) {
    function tableFrom(sel) { return tableOf(sel.value); }
    function renderPairRow(container, pair) {
      var left = tableFrom(leftSel), right = tableFrom(rightSel);
      var row = document.createElement('div'); row.className = 'tw-map-row';
      row.innerHTML = '<select class="a-select" data-left-field>' + fieldOptions(left, pair && pair.leftField || '') + '</select><span class="tw-map-arrow">↔</span><select class="a-select" data-right-field>' + fieldOptions(right, pair && pair.rightField || '') + '</select><button type="button" class="a-icon tw-map-del" aria-label="删除映射">×</button>';
      row.querySelector('.tw-map-del').addEventListener('click', function () { row.remove(); });
      container.appendChild(row);
    }
    function rebuild(maps, syncs) {
      mapBox.innerHTML = ''; syncBox.innerHTML = '';
      (Array.isArray(maps) ? maps : []).forEach(function (m) { renderPairRow(mapBox, m); });
      (Array.isArray(syncs) ? syncs : []).forEach(function (m) { renderPairRow(syncBox, m); });
    }
    leftSel.addEventListener('change', function () { rebuild([{}], []); });
    rightSel.addEventListener('change', function () { rebuild([{}], []); });
    return { rebuild: rebuild, renderPairRow: renderPairRow };
  }
  function openAddRelation() {
    var tables = S.ws.tables || []; if (tables.length < 2) { toast('至少需要两个数据表才能创建关系', 'fail'); return; }
    var leftId = S.activeTableId || tables[0].id; var rightId = (tables.filter(function (t) { return t.id !== leftId; })[0] || tables[0]).id;
    var body = '<div class="tw-form-grid">' + fieldInput('name', '关系名称', '', 'text', '例如：设备所属站点') +
      fieldInput('leftTableId', '左表（主表）', leftId, 'select', '', selectOptions(tables.map(function (t) { return [t.id, t.name]; }), leftId)) +
      fieldInput('rightTableId', '右表（关联表）', rightId, 'select', '', selectOptions(tables.map(function (t) { return [t.id, t.name]; }), rightId)) +
      '</div><div class="tw-map-section"><div class="tw-map-head"><b>多字段关联键（全部字段同时匹配）</b><button type="button" class="a-btn a-btn-sm" data-add-map>＋ 添加字段映射</button></div><div class="tw-map-list" data-map-box></div><p class="a-muted">支持多个字段组合匹配（AND）；任一字段为空时不建立关联。</p></div>' +
      '<div class="tw-map-section"><div class="tw-map-head"><b>联动同步字段（任一表修改后自动同步到关联表）</b><button type="button" class="a-btn a-btn-sm" data-add-sync>＋ 添加同步映射</button></div><div class="tw-map-list" data-sync-box></div></div>';
    var footer = '<button type="button" class="a-btn" data-tw-cancel>取消</button><button type="button" class="a-btn a-btn-primary" data-tw-save>创建表关系</button>';
    openModal('新建表关系 · 多字段关联', body, footer, function (m) {
      var leftSel = m.q('[data-tw-field="leftTableId"]'), rightSel = m.q('[data-tw-field="rightTableId"]');
      var mapBox = m.q('[data-map-box]'), syncBox = m.q('[data-sync-box]');
      var ctl = refreshRelationModal(leftSel, rightSel, mapBox, syncBox);
      ctl.rebuild([{}], []);
      m.q('[data-add-map]').addEventListener('click', function () { ctl.renderPairRow(mapBox, null); });
      m.q('[data-add-sync]').addEventListener('click', function () { ctl.renderPairRow(syncBox, null); });
      function collect(box) { return Array.prototype.slice.call(box.children).map(function (r) { return { leftField: r.querySelector('[data-left-field]').value, rightField: r.querySelector('[data-right-field]').value }; }).filter(function (x) { return x.leftField && x.rightField; }); }
      m.q('[data-tw-cancel]').addEventListener('click', closeModal);
      m.q('[data-tw-save]').addEventListener('click', function () {
        var name = readField(m.wrap, 'name') || '表关系'; var mappings = collect(mapBox); if (!mappings.length) { toast('至少需要一个关联字段映射', 'fail'); return; }
        S.ws.relations.push({ id: uid('rel'), name: name, leftTableId: leftSel.value, rightTableId: rightSel.value, mappings: mappings, sync: collect(syncBox), mode: 'many_to_many' });
        closeModal(); saveWorkspace('新建表关系').then(function () { toast('表关系已创建'); }).catch(function (e) { toast(errMsg(e), 'fail'); });
      });
    });
  }
  function cleanupFormulasForRelation(rel) {
    (S.ws.tables || []).forEach(function (t) { (t.fields || []).forEach(function (f) {
      if (f.type !== 'formula' || !f.formula || f.formula.relationId !== rel.id) return;
      if (![rel.leftTableId, rel.rightTableId].includes(t.id)) { f.type = 'text'; delete f.formula; return; }
      var target = formulaTargetTable(t, rel); var agg = f.formula.aggregate || 'sum';
      if (agg !== 'count' && f.formula.type !== 'count' && (!target || !fieldOf(target, f.formula.fieldId))) { f.type = 'text'; delete f.formula; }
    }); });
  }
  function openEditRelation(rel) {
    if (!rel) return;
    var tables = S.ws.tables || [];
    var body = '<div class="tw-form-grid">' + fieldInput('name', '关系名称', rel.name, 'text') +
      fieldInput('leftTableId', '左表（主表）', rel.leftTableId, 'select', '', selectOptions(tables.map(function (t) { return [t.id, t.name]; }), rel.leftTableId)) +
      fieldInput('rightTableId', '右表（关联表）', rel.rightTableId, 'select', '', selectOptions(tables.map(function (t) { return [t.id, t.name]; }), rel.rightTableId)) +
      '</div><div class="tw-map-section"><div class="tw-map-head"><b>多字段关联键（全部字段同时匹配）</b><button type="button" class="a-btn a-btn-sm" data-add-map>＋ 添加字段映射</button></div><div class="tw-map-list" data-map-box></div></div>' +
      '<div class="tw-map-section"><div class="tw-map-head"><b>联动同步字段（任一表修改后自动同步到关联表）</b><button type="button" class="a-btn a-btn-sm" data-add-sync>＋ 添加同步映射</button></div><div class="tw-map-list" data-sync-box></div></div><p class="a-muted">修改关联表或字段后，旧的无效应配置将不再显示；请确认映射字段正确。</p>';
    var footer = '<button type="button" class="a-btn" data-tw-cancel>取消</button><button type="button" class="a-btn a-btn-primary" data-tw-save>保存表关系</button>';
    openModal('编辑表关系 · ' + rel.name, body, footer, function (m) {
      var leftSel = m.q('[data-tw-field="leftTableId"]'), rightSel = m.q('[data-tw-field="rightTableId"]');
      var mapBox = m.q('[data-map-box]'), syncBox = m.q('[data-sync-box]');
      var ctl = refreshRelationModal(leftSel, rightSel, mapBox, syncBox);
      ctl.rebuild(rel.mappings && rel.mappings.length ? rel.mappings : [{}], rel.sync || []);
      m.q('[data-add-map]').addEventListener('click', function () { ctl.renderPairRow(mapBox, null); });
      m.q('[data-add-sync]').addEventListener('click', function () { ctl.renderPairRow(syncBox, null); });
      function collect(box) { return Array.prototype.slice.call(box.children).map(function (r) { return { leftField: r.querySelector('[data-left-field]').value, rightField: r.querySelector('[data-right-field]').value }; }).filter(function (x) { return x.leftField && x.rightField; }); }
      m.q('[data-tw-cancel]').addEventListener('click', closeModal);
      m.q('[data-tw-save]').addEventListener('click', function () {
        var name = readField(m.wrap, 'name') || rel.name; var mappings = collect(mapBox); if (!mappings.length) { toast('至少需要一个关联字段映射', 'fail'); return; }
        rel.name = name; rel.leftTableId = leftSel.value; rel.rightTableId = rightSel.value; rel.mappings = mappings; rel.sync = collect(syncBox);
        cleanupFormulasForRelation(rel);
        closeModal(); saveWorkspace('编辑表关系', false).then(function () { toast('表关系已更新'); renderAll(); }).catch(function (e) { toast(errMsg(e), 'fail'); });
      });
    });
  }
  function openAddView() {
    var tables = S.ws.tables || []; if (!tables.length) return;
    var tableId = S.activeTableId || tables[0].id;
    var body = '<div class="tw-form-grid">' + fieldInput('name', '视图名称', '', 'text', '例如：资产状态看板') + fieldInput('tableId', '数据表', tableId, 'select', '', selectOptions(tables.map(function (t) { return [t.id, t.name]; }), tableId)) + fieldInput('type', '视图类型', 'grid', 'select', '', selectOptions(Object.keys(VIEW_LABEL).map(function (k) { return [k, VIEW_LABEL[k]]; }), 'grid')) + '</div><div data-view-extra></div>';
    var footer = '<button type="button" class="a-btn" data-tw-cancel>取消</button><button type="button" class="a-btn a-btn-primary" data-tw-save>创建视图</button>';
    openModal('新建多维视图', body, footer, function (m) {
      var typeSel = m.q('[data-tw-field="type"]'), tableSel = m.q('[data-tw-field="tableId"]'), extra = m.q('[data-view-extra]');
      function syncExtra() {
        var t = typeSel.value; var tb = tableOf(tableSel.value); var html = '';
        if (t === 'board' || t === 'gallery' || t === 'calendar') html += fieldInput('groupField', '分组字段', '', 'select', '', selectOptions(tb.fields.map(function (f) { return [f.key, f.label]; }), 'status'));
        if (t === 'relation') html += fieldInput('relationId', '关系', '', 'select', '', selectOptions((S.ws.relations || []).map(function (r) { return [r.id, r.name]; }), ''));
        if (t === 'twin3d') { html += fieldInput('sceneId', '3D 场景', '', 'select', '', selectOptions((S.ws.scenes || []).map(function (s) { return [s.id, s.name]; }), '')); html += fieldInput('relationId', '关联关系（可选）', '', 'select', '', selectOptions((S.ws.relations || []).map(function (r) { return [r.id, r.name]; }), '', '无')); }
        extra.innerHTML = html;
      }
      typeSel.addEventListener('change', syncExtra); tableSel.addEventListener('change', syncExtra); syncExtra();
      m.q('[data-tw-cancel]').addEventListener('click', closeModal);
      m.q('[data-tw-save]').addEventListener('click', function () {
        var name = readField(m.wrap, 'name'); if (!name) { toast('请填写视图名称', 'fail'); return; }
        var v = { id: uid('view'), name: name, tableId: tableSel.value, type: typeSel.value, sortField: '', sortDir: 'asc', filters: [], hiddenFields: [] };
        if (['board', 'gallery', 'calendar'].includes(v.type)) v.groupField = readField(m.wrap, 'groupField');
        if (v.type === 'relation' || v.type === 'twin3d') v.relationId = readField(m.wrap, 'relationId');
        if (v.type === 'twin3d') v.sceneId = readField(m.wrap, 'sceneId') || (S.ws.scenes[0] ? S.ws.scenes[0].id : '');
        S.ws.views.push(v); S.activeViewId = v.id; S.activeTableId = v.tableId; if (v.sceneId) S.sceneId = v.sceneId;
        closeModal(); saveWorkspace('新建多维视图').then(function () { toast('视图已创建'); }).catch(function (e) { toast(errMsg(e), 'fail'); });
      });
    });
  }
  function openLinkOperation(preset) {
    var relations = S.ws.relations || []; if (!relations.length) { toast('请先创建表关系', 'fail'); return; }
    var relId = (preset && preset.relationId) || (relations[0] && relations[0].id);
    var body = '<div class="tw-form-grid">' + fieldInput('relationId', '关系', relId, 'select', '', selectOptions(relations.map(function (r) { return [r.id, r.name]; }), relId)) +
      '<div class="tw-field"><span>源记录</span><div data-source-row></div></div></div>' +
      '<div class="tw-map-section"><div class="tw-map-head"><b>联动修改目标表字段</b><button type="button" class="a-btn a-btn-sm" data-add-change>＋ 添加字段</button></div><div data-change-list></div></div>' +
      '<label class="tw-field"><span>操作原因（写入审计）</span><input class="a-input" data-tw-field="reason" value="多维表格关系联动操作"></label>';
    var footer = '<button type="button" class="a-btn" data-tw-cancel>取消</button><button type="button" class="a-btn a-btn-primary" data-tw-save>执行联动操作</button>';
    openModal('关系联动操作', body, footer, function (m) {
      var relSel = m.q('[data-tw-field="relationId"]'), sourceBox = m.q('[data-source-row]'), changeList = m.q('[data-change-list]');
      var leftId = S.activeTableId;
      function current() {
        var rel = relationOf(relSel.value); var sourceTableId = (rel.leftTableId === leftId || rel.rightTableId === leftId) ? leftId : rel.leftTableId;
        var srcTable = tableOf(sourceTableId), tgtTable = tableOf(sourceTableId === rel.leftTableId ? rel.rightTableId : rel.leftTableId);
        return { rel: rel, sourceTableId: sourceTableId, srcTable: srcTable, tgtTable: tgtTable };
      }
      function renderSource() {
        var c = current(); var selected = preset && preset.sourceRowId ? preset.sourceRowId : S.selectedRowId;
        if (S.activeTableId !== c.sourceTableId && !selected) selected = c.srcTable.rows[0] && c.srcTable.rows[0].id;
        sourceBox.innerHTML = '<select class="a-select" data-source-row-sel>' + c.srcTable.rows.map(function (r) { return '<option value="' + esc(r.id) + '"' + (r.id === selected ? ' selected' : '') + '>' + esc(r.name || r.title || r.id) + ' · ' + esc(r.id) + '</option>'; }).join('') + '</select>';
      }
      function addChange(fieldKey, value) {
        var c = current(); var row = document.createElement('div'); row.className = 'tw-map-row';
        row.innerHTML = '<select class="a-select" data-change-field>' + fieldOptions(c.tgtTable, fieldKey || '') + '</select><input class="a-input" data-change-value value="' + esc(value || '') + '" placeholder="新值"><button type="button" class="a-icon tw-map-del" aria-label="删除字段">×</button>';
        row.querySelector('.tw-map-del').addEventListener('click', function () { row.remove(); });
        changeList.appendChild(row);
      }
      function rebuildChanges() { changeList.innerHTML = ''; var c = current(); var fields = c.tgtTable.fields.filter(function (f) { return f.key !== 'id'; }); addChange(fields[0] ? fields[0].key : '', ''); }
      relSel.addEventListener('change', function () { renderSource(); rebuildChanges(); });
      m.q('[data-add-change]').addEventListener('click', function () { addChange('', ''); });
      renderSource(); rebuildChanges();
      m.q('[data-tw-cancel]').addEventListener('click', closeModal);
      m.q('[data-tw-save]').addEventListener('click', function () {
        var c = current(); var sourceRowId = m.q('[data-source-row-sel]').value; var changes = {};
        Array.prototype.slice.call(changeList.children).forEach(function (row) { var k = row.querySelector('[data-change-field]').value; var v = row.querySelector('[data-change-value]').value; if (k) changes[k] = v; });
        if (!Object.keys(changes).length) { toast('请至少配置一个字段更新', 'fail'); return; }
        var reason = readField(m.wrap, 'reason') || '数据孪生关系联动操作';
        closeModal();
        runOp({ action: 'linkOperation', relationId: relSel.value, sourceTableId: c.sourceTableId, sourceRowId: sourceRowId, changes: changes, reason: reason }).then(function (r) {
          var unique = {}; (r.changes || []).forEach(function (ch) { unique[ch.tableId + '|' + ch.rowId] = 1; });
          toast('联动操作完成，影响 ' + Object.keys(unique).length + ' 条记录'); if (c.tgtTable && S.activeTableId === c.sourceTableId) S.selectedRowId = sourceRowId;
          renderAll();
        }).catch(function (e) { toast(errMsg(e), 'fail'); });
      });
    });
  }

  /* ---------------- cell edit / rows ---------------- */
  function cellInputHtml(table, row, field) {
    var v = row[field.key] === undefined ? '' : row[field.key];
    if (field.key === 'id') return '<input class="tw-cell-input tw-cell-readonly" value="' + esc(v) + '" readonly title="记录ID为主键，不可修改" aria-label="记录ID，不可修改">';
    if (field.type === 'formula') return '<span class="tw-formula-cell" title="由关联记录自动计算，不可直接修改">' + esc(formulaValue(table, row, field)) + '</span>';
    var attrs = ' data-row-id="' + esc(row.id) + '" data-field-key="' + esc(field.key) + '" data-table-id="' + esc(table.id) + '"';
    if (field.type === 'select') return '<select class="tw-cell-select"' + attrs + '>' + selectOptions(optionList(field), v, '—') + '</select>';
    if (field.type === 'checkbox') return '<input type="checkbox" class="tw-cell-check"' + attrs + (v ? ' checked' : '') + '>';
    if (field.type === 'multi_select') return '<input class="tw-cell-input"' + attrs + ' value="' + esc(Array.isArray(v) ? v.join(',') : v) + '" placeholder="逗号分隔">';
    if (field.type === 'longtext') return '<textarea class="tw-cell-area" rows="1"' + attrs + '>' + esc(v) + '</textarea>';
    return '<input class="tw-cell-input"' + attrs + ' type="' + (field.type === 'number' ? 'number' : (field.type === 'date' ? 'date' : 'text')) + '" value="' + esc(v) + '">';
  }
  function bindCellEvents(container) {
    container.querySelectorAll('[data-table-id][data-row-id][data-field-key]').forEach(function (el) {
      var apply = function () {
        var tableId = el.getAttribute('data-table-id'), rowId = el.getAttribute('data-row-id'), key = el.getAttribute('data-field-key');
        var table = tableOf(tableId); var field = fieldOf(table, key); if (!field) return;
        var val = el.type === 'checkbox' ? !!el.checked : el.value;
        if (field.type === 'number') { if (val === '') val = 0; else if (!isFinite(Number(val))) { toast('请输入合法数字', 'fail'); return; } else val = Number(val); }
        if (field.type === 'multi_select') val = String(val || '').split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean);
        runOp({ action: 'updateCell', tableId: tableId, rowId: rowId, fieldId: field.key, value: val }).then(function (r) {
          S.selectedRowId = rowId; var n = (r.changes || []).length;
          if (n > 1) toast('已更新并联动 ' + (n - 1) + ' 个关联单元格');
          renderAll();
        }).catch(function (e) { toast(errMsg(e), 'fail'); reloadWorkspace(); });
      };
      el.addEventListener('change', apply);
      if (el.tagName === 'INPUT' && el.type === 'text') el.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); el.blur(); } });
    });
  }
  function addRow(tableId) {
    var table = tableOf(tableId); if (!table) return;
    var row = { id: uid('rec') };
    table.fields.forEach(function (f) { row[f.key] = f.defaultValue !== undefined ? f.defaultValue : (f.type === 'checkbox' ? false : (f.type === 'number' ? 0 : (f.type === 'multi_select' ? [] : ''))); });
    if (!row.name && fieldOf(table, 'name')) row.name = '新记录';
    table.rows.push(row); S.selectedRowId = row.id;
    saveWorkspace('新增记录').then(function () { toast('记录已添加'); }).catch(function (e) { toast(errMsg(e), 'fail'); reloadWorkspace(); });
  }
  function deleteRow(tableId, rowId) {
    var table = tableOf(tableId); if (!table) return;
    var doDelete = function () {
      table.rows = table.rows.filter(function (r) { return r.id !== rowId; });
      (S.ws.scenes || []).forEach(function (sc) { sc.bindings = (sc.bindings || []).filter(function (b) { return !(b.tableId === tableId && b.rowId === rowId); }); });
      if (S.selectedRowId === rowId) S.selectedRowId = '';
      saveWorkspace('删除记录').then(function () { toast('记录已删除'); renderAll(); }).catch(function (e) { toast(errMsg(e), 'fail'); reloadWorkspace(); });
    };
    if (C.promptAction) { C.promptAction('删除记录', '删除后与该记录的关系联动将失效，是否继续？', { danger: true, submitLabel: '删除', onConfirm: function (x) { return doDelete(); } }).catch(function () {}); }
    else if (window.confirm('删除该记录？')) doDelete();
  }

  function duplicateRow(tableId, rowId) {
    var table = tableOf(tableId); if (!table) return;
    var row = rowOf(table, rowId); if (!row) return;
    var copy = JSON.parse(JSON.stringify(row)); copy.id = uid('rec');
    var nameField = fieldOf(table, 'name') ? 'name' : (fieldOf(table, 'title') ? 'title' : '');
    if (nameField && copy[nameField]) copy[nameField] = String(copy[nameField]) + ' 副本';
    var idx = (table.rows || []).findIndex(function (r) { return r.id === rowId; });
    if (idx < 0) table.rows.push(copy); else table.rows.splice(idx + 1, 0, copy);
    S.selectedRowId = copy.id;
    saveWorkspace('复制记录').then(function () { toast('记录已复制'); renderAll(); }).catch(function (e) { toast(errMsg(e), 'fail'); reloadWorkspace(); });
  }

  /* ---------------- rendering ---------------- */
  function renderAll() {
    if (!ROOT) return;
    if (RAF) { cancelAnimationFrame(RAF); RAF = 0; }
    var prev3d = ROOT.querySelector('#tw-3d-canvas');
    if (prev3d && window.MGScene3D && typeof window.MGScene3D.dispose === 'function') { try { window.MGScene3D.dispose(prev3d); } catch (e) {} }
    if (S.navaraHandle) { try { S.navaraHandle.dispose(); } catch (e) {} S.navaraHandle = null; }
    S.navaraToken = (S.navaraToken || 0) + 1;
    if (S.moonHandle) { try { S.moonHandle.dispose(); } catch (e) {} S.moonHandle = null; }
    S.moonToken = (S.moonToken || 0) + 1;
    var ws = S.ws;
    var view = viewOf(S.activeViewId) || (ws.views || [])[0] || null;
    if (view) { S.activeViewId = view.id; S.activeTableId = view.tableId; }
    var canManage = C.can ? C.can('tenant.twin.manage') : true;
    var body = '<div class="tw-shell"><div class="tw-top">' +
      '<div class="tw-top-left"><h1 class="tw-title">' + esc(ws.title || '数据孪生工作台') + ' <span class="tw-engine-badge">' + (window.MGScene3D && window.MGScene3D.ENGINE === 'three-webgl' ? 'WebGL 2 · PBR' : 'Canvas 3D') + '</span></h1><p class="tw-desc">' + esc(ws.description || '多维表格 / 多字段关系联动 / 多维视图 / 3D 数字孪生一体化工作台') + '</p></div>' +
      '<div class="tw-top-actions">' + (canManage ? '<button class="a-btn" type="button" data-tw-op="link">⇄ 关系联动</button><button class="a-btn" type="button" data-tw-op="export">导出 JSON</button><button class="a-btn" type="button" data-tw-op="import">导入 JSON</button><input type="file" id="tw-import-file" accept=".json,application/json" hidden><button class="a-btn" type="button" data-tw-op="reload">刷新</button><button class="a-btn" type="button" data-tw-op="save">保存工作区</button>' : '') + '</div></div>' +
      '<div class="tw-workspace"><aside class="tw-side">' + renderSideNav(canManage) + '</aside><section class="tw-main">' + renderMain(canManage, view) + '</section></div></div>';
    ROOT.innerHTML = body;
    bindShellEvents(canManage);
    if (view && view.type === 'twin3d') mountTwin3D(view, canManage);
  }
  function renderSideNav(canManage) {
    var ws = S.ws;
    var html = '<div class="tw-side-section"><div class="tw-side-title"><span>数据表</span>' + (canManage ? '<button type="button" class="tw-mini-btn" data-tw-create="table" title="新建数据表">＋</button>' : '') + '</div><div class="tw-list">';
    (ws.tables || []).forEach(function (t) {
      var firstView = (ws.views || []).filter(function (v) { return v.tableId === t.id && v.type !== 'twin3d'; })[0];
      var active = S.activeTableId === t.id && !(viewOf(S.activeViewId) && viewOf(S.activeViewId).type === 'twin3d' && false);
      html += '<button type="button" class="tw-list-item' + (active ? ' active' : '') + '" data-tw-table="' + esc(t.id) + '" data-tw-open-view="' + esc(firstView ? firstView.id : '') + '"><span class="tw-li-icon">' + esc(t.icon || '▦') + '</span><span class="tw-li-main"><b>' + esc(t.name) + '</b><small>' + (t.fields || []).length + ' 字段 · ' + (t.rows || []).length + ' 条记录</small></span>' + (canManage ? '<span class="tw-li-add" data-tw-add-field="' + esc(t.id) + '" title="添加字段">＋字段</span>' : '') + (canManage ? '<span class="tw-li-edit" role="button" tabindex="0" data-tw-table-edit="' + esc(t.id) + '" title="编辑数据表" aria-label="编辑数据表">✎</span>' : '') + (canManage && (ws.tables || []).length > 1 ? '<span class="tw-li-del" role="button" tabindex="0" data-tw-table-del="' + esc(t.id) + '" title="删除数据表" aria-label="删除数据表">×</span>' : '') + '</button>';
    });
    html += '</div></div>';
    html += '<div class="tw-side-section"><div class="tw-side-title"><span>多维视图</span>' + (canManage ? '<button type="button" class="tw-mini-btn" data-tw-create="view" title="新建视图">＋</button>' : '') + '</div><div class="tw-list">';
    (ws.views || []).forEach(function (v) {
      var active = S.activeViewId === v.id;
      var icon = ({ grid: '▦', board: '▤', gallery: '▧', relation: '⇄', calendar: '◫', twin3d: '◆' }[v.type] || '▦');
      html += '<div class="tw-list-item' + (active ? ' active' : '') + '" role="button" tabindex="0" data-tw-view="' + esc(v.id) + '"><span class="tw-li-icon">' + icon + '</span><span class="tw-li-main"><b>' + esc(v.name) + '</b><small>' + esc(VIEW_LABEL[v.type] || v.type) + ' · ' + esc((tableOf(v.tableId) || {}).name || '') + '</small></span>' + (canManage ? '<span class="tw-li-edit" role="button" tabindex="0" data-tw-view-edit="' + esc(v.id) + '" title="编辑视图" aria-label="编辑视图">✎</span>' : '') + (canManage && (ws.views || []).length > 1 ? '<span class="tw-li-del" role="button" tabindex="0" data-tw-view-del="' + esc(v.id) + '" title="删除视图" aria-label="删除视图">×</span>' : '') + '</div>';
    });
    html += '</div></div>';
    html += '<div class="tw-side-section"><div class="tw-side-title"><span>表关系</span>' + (canManage ? '<button type="button" class="tw-mini-btn" data-tw-create="relation" title="新建表关系">＋</button>' : '') + '</div>';
    (ws.relations || []).forEach(function (r) {
      var lt = tableOf(r.leftTableId), rt = tableOf(r.rightTableId);
      html += '<div class="tw-rel-item" role="button" tabindex="0" data-tw-rel="' + esc(r.id) + '"><b>⇄ ' + esc(r.name) + '</b><small>' + esc(lt ? lt.name : '?') + ' ↔ ' + esc(rt ? rt.name : '?') + ' · ' + (r.mappings || []).length + ' 字段键' + ((r.sync || []).length ? ' · ' + r.sync.length + ' 同步' : '') + '</small>' + (canManage ? '<span class="tw-rel-edit" role="button" tabindex="0" data-tw-rel-edit="' + esc(r.id) + '" title="编辑关系" aria-label="编辑关系">✎</span>' : '') + (canManage ? '<span class="tw-del-x" role="button" tabindex="0" data-tw-rel-del="' + esc(r.id) + '" title="删除关系" aria-label="删除关系">×</span>' : '') + '</div>';
    });
    if (!(ws.relations || []).length) html += '<div class="tw-empty-mini">暂无表关系</div>';
    html += '</div>';
    html += '<div class="tw-side-section"><div class="tw-side-title"><span>3D 孪生场景</span></div>';
    (ws.scenes || []).forEach(function (sc) {
      var active = S.sceneId === sc.id && viewOf(S.activeViewId) && viewOf(S.activeViewId).type === 'twin3d';
      html += '<button type="button" class="tw-list-item' + (active ? ' active' : '') + '" data-tw-scene="' + esc(sc.id) + '"><span class="tw-li-icon">◆</span><span class="tw-li-main"><b>' + esc(sc.name) + '</b><small>' + ((sc.scene && sc.scene.objects || []).length) + ' 对象 · ' + (sc.bindings || []).length + ' 绑定</small></span></button>';
    });
    html += '</div>';
    return html;
  }
  function renderMain(canManage, view) {
    if (!view) return '<div class="tw-empty"><h2>还没有多维视图</h2><p>创建数据表和视图后即可开始管理关系与 3D 数字孪生。</p>' + (canManage ? '<button class="a-btn a-btn-primary" data-tw-create="table">新建数据表</button>' : '') + '</div>';
    if (view.type === 'twin3d') return renderTwin3DPanel(view, canManage);
    var table = tableOf(view.tableId);
    if (!table) return '<div class="tw-empty"><h2>数据表不存在</h2></div>';
    var toolbar = '<div class="tw-view-head"><div><h2>' + esc(view.name) + ' <span class="tw-view-type">' + esc(VIEW_LABEL[view.type] || view.type) + '</span></h2><p>' + esc(table.name) + ' · ' + (table.rows || []).length + ' 条记录 · ' + (table.fields || []).length + ' 个字段</p></div>' +
      '<div class="tw-view-actions"><input class="a-input tw-search" data-tw-search type="search" placeholder="搜索当前视图…" value="' + esc(S.search) + '" aria-label="搜索当前视图"><select class="a-select tw-limit-select" data-tw-view-limit aria-label="视图显示行数">' + selectOptions([['20', '20 条'], ['50', '50 条'], ['100', '100 条'], ['200', '200 条'], ['500', '500 条']], String(view.limit || 50)) + '</select>' +
      (canManage ? '<button class="a-btn" type="button" data-tw-op="filters">筛选' + ((view.filters || []).length ? ' (' + (view.filters || []).length + ')' : '') + '</button><button class="a-btn" type="button" data-tw-op="columns">列设置</button><button class="a-btn" type="button" data-tw-op="add-row">＋ 记录</button><button class="a-btn" type="button" data-tw-op="link">⇄ 联动操作</button>' : '') + '</div></div>';
    var content = '';
    if (view.type === 'board') content = renderBoard(view, table, canManage);
    else if (view.type === 'gallery') content = renderGallery(view, table, canManage);
    else if (view.type === 'relation') content = renderRelationView(view, table, canManage);
    else content = renderGrid(view, table, canManage);
    return toolbar + content;
  }
  function filterMatches(field, value, filter) {
    var target = filter.value;
    var sVal = String(value == null ? '' : value).toLowerCase(), sTarget = String(target == null ? '' : target).toLowerCase();
    if (filter.op === 'not_empty') return sVal !== '';
    if (filter.op === 'contains') return sVal.indexOf(sTarget) >= 0;
    if (filter.op === 'eq') return String(value == null ? '' : value) === String(target == null ? '' : target);
    if (filter.op === 'neq') return String(value == null ? '' : value) !== String(target == null ? '' : target);
    if (filter.op === 'gt') { var ng = Number(value), tg = Number(target); return isFinite(ng) && isFinite(tg) && ng > tg; }
    if (filter.op === 'lt') { var nl = Number(value), tl = Number(target); return isFinite(nl) && isFinite(tl) && nl < tl; }
    return true;
  }
  function visibleRows(table, view) {
    var rows = (table.rows || []).slice();
    if (view && view.tableId === table.id && Array.isArray(view.filters) && view.filters.length) {
      rows = rows.filter(function (r) {
        return view.filters.every(function (f) { var fld = fieldOf(table, f.field); if (!fld) return true; return filterMatches(fld, r[f.field], f); });
      });
    }
    var q = String(S.search || '').trim().toLowerCase();
    if (q) rows = rows.filter(function (r) { return table.fields.some(function (f) { return String(formatCell(f, r[f.key])).toLowerCase().indexOf(q) >= 0; }); });
    if (S.sortField) rows.sort(function (a, b) { var r = compareVal(a[S.sortField], b[S.sortField]); return S.sortDir === 'desc' ? -r : r; });
    if (view && view.tableId === table.id && Number(view.limit) > 0) rows = rows.slice(0, Math.min(500, Number(view.limit)));
    return rows;
  }
  function renderGrid(view, table, canManage) {
    var rows = visibleRows(table, view);
    var fields = (table.fields || []).filter(function (f) { return !(view.hiddenFields || []).includes(f.key); });
    var html = '<div class="tw-grid-wrap a-card"><table class="tw-grid"><thead><tr><th class="tw-th-idx">#</th>';
    fields.forEach(function (f) {
      var sorted = S.sortField === f.key ? (S.sortDir === 'desc' ? ' ↓' : ' ↑') : '';
      html += '<th data-tw-sort="' + esc(f.key) + '" title="点击排序"><span class="tw-th-label">' + esc(f.label || f.key) + '</span><span class="tw-th-type">' + esc(TYPE_LABEL[f.type] || f.type) + '</span>' + sorted + (canManage ? '<span class="tw-th-edit" role="button" tabindex="0" data-tw-field-edit="' + esc(f.key) + '" data-table-id="' + esc(table.id) + '" title="编辑字段" aria-label="编辑字段">✎</span>' : '') + (canManage && f.key !== 'id' ? '<span class="tw-th-del" role="button" tabindex="0" data-tw-field-del="' + esc(f.key) + '" data-table-id="' + esc(table.id) + '" title="删除字段" aria-label="删除字段">×</span>' : '') + '</th>';
    });
    if (canManage) html += '<th class="tw-th-ops">操作</th>';
    html += '</tr></thead><tbody>';
    if (!rows.length) html += '<tr><td colspan="' + (fields.length + (canManage ? 2 : 1)) + '" class="tw-empty-cell">暂无记录，点击“＋ 记录”开始录入</td></tr>';
    rows.forEach(function (row, idx) {
      html += '<tr data-tw-row="' + esc(row.id) + '" class="' + (S.selectedRowId === row.id ? 'is-selected' : '') + '"><td class="tw-td-idx"><button type="button" class="tw-row-handle" data-tw-select-row="' + esc(row.id) + '" title="选择该记录">' + (idx + 1) + '</button></td>';
      fields.forEach(function (f) {
        html += '<td data-field="' + esc(f.key) + '">' + (canManage ? cellInputHtml(table, row, f) : '<span class="tw-cell-text">' + esc(formatCell(f, row[f.key])) + '</span>') + '</td>';
      });
      if (canManage) html += '<td class="tw-td-ops"><button type="button" class="tw-mini-btn" data-tw-dup-row="' + esc(row.id) + '" data-table-id="' + esc(table.id) + '" title="复制记录" aria-label="复制记录">⧉</button><button type="button" class="tw-mini-btn danger" data-tw-del-row="' + esc(row.id) + '" data-table-id="' + esc(table.id) + '" title="删除记录">×</button></td>';
      html += '</tr>';
    });
    html += '</tbody></table></div>';
    if (view.type === 'grid' || !view.type) html += '<p class="tw-tip">提示：直接编辑单元格会即时保存，并按“表关系”中的同步字段自动联动关联表；点击表头可排序，点击行号可选中用于联动操作。</p>';
    return html;
  }
  function renderBoard(view, table, canManage) {
    var rows = visibleRows(table, view); var groupField = fieldOf(table, view.groupField) || (table.fields || []).filter(function (f) { return f.type === 'select'; })[0];
    var groups = {}; var order = [];
    var opts = groupField ? optionList(groupField) : [];
    opts.forEach(function (o) { groups[o[0]] = { label: o[1], rows: [] }; order.push(o[0]); });
    rows.forEach(function (r) {
      var k = groupField ? String(r[groupField.key] == null ? '' : r[groupField.key]) : 'all';
      if (!groups[k]) { groups[k] = { label: groupField ? formatCell(groupField, k) : '全部', rows: [] }; order.push(k); }
      groups[k].rows.push(r);
    });
    var displayFields = (table.fields || []).filter(function (f) { return f.key !== 'id' && (!groupField || f.key !== groupField.key); }).slice(0, 6);
    var html = '<div class="tw-board">';
    order.forEach(function (k) {
      var g = groups[k]; var tones = k === 'alert' || k === 'blocked' ? ' danger' : (k === 'warning' || k === 'in_progress' ? ' warn' : (k === 'online' || k === 'active' || k === 'done' ? ' ok' : ''));
      html += '<section class="tw-board-col"><header class="tw-board-head' + tones + '"><b>' + esc(g.label) + '</b><span>' + g.rows.length + '</span></header><div class="tw-board-cards">';
      if (!g.rows.length) html += '<div class="tw-board-empty">暂无记录</div>';
      g.rows.forEach(function (r) {
        html += '<article class="tw-card' + (S.selectedRowId === r.id ? ' is-selected' : '') + '" data-tw-card-row="' + esc(r.id) + '"><div class="tw-card-title">' + esc(r.name || r.title || r.id) + '</div><div class="tw-card-meta">';
        displayFields.slice(0, 4).forEach(function (f) { var val = formatCell(f, valueOfField(table, r, f)); if (val !== '—') html += '<span><small>' + esc(f.label) + '</small>' + esc(val) + '</span>'; });
        html += '</div></article>';
      });
      html += '</div></section>';
    });
    html += '</div>';
    return html;
  }
  function renderGallery(view, table, canManage) {
    var rows = visibleRows(table, view);
    var displayFields = (table.fields || []).filter(function (f) { return f.key !== 'id' && f.key !== 'name' && f.key !== 'title'; }).slice(0, 8);
    var html = '<div class="tw-gallery">';
    rows.forEach(function (r) {
      var status = r.status; var statusColor = window.MGScene3D && window.MGScene3D.STATUS_COLORS[status];
      html += '<article class="tw-gallery-card' + (S.selectedRowId === r.id ? ' is-selected' : '') + '" data-tw-card-row="' + esc(r.id) + '">' +
        '<div class="tw-gallery-cover" style="--tw-status:' + esc(statusColor || 'var(--a-accent)') + '"><span>' + esc(String(r.name || r.title || '◆').slice(0, 2)) + '</span></div>' +
        '<div class="tw-gallery-body"><h3>' + esc(r.name || r.title || r.id) + '</h3>' + (status ? '<span class="tw-badge status-' + esc(status) + '">' + esc(STATUS_LABEL[status] || status) + '</span>' : '') +
        '<dl>' + displayFields.map(function (f) { var val = formatCell(f, valueOfField(table, r, f)); return val === '—' ? '' : '<div><dt>' + esc(f.label) + '</dt><dd>' + esc(val) + '</dd></div>'; }).join('') + '</dl></div></article>';
    });
    html += '</div>'; if (!rows.length) html = '<div class="tw-empty">暂无记录</div>';
    return html;
  }
  function renderRelationView(view, table, canManage) {
    var rel = relationOf(view.relationId) || (S.ws.relations || [])[0];
    if (!rel) return '<div class="tw-empty"><h2>尚未配置表关系</h2><p>请先在左侧“表关系”中创建至少一条多字段关联关系。</p></div>';
    var sourceTableId = table.id;
    if (![rel.leftTableId, rel.rightTableId].includes(sourceTableId)) sourceTableId = rel.leftTableId;
    var srcTable = tableOf(sourceTableId); if (!srcTable) return '<div class="tw-empty">关系源表不存在</div>';
    var rows = visibleRows(srcTable, view.tableId === srcTable.id ? view : null);
    var baseFields = (srcTable.fields || []).filter(function (f) { return f.key !== 'id'; }).slice(0, 7);
    var html = '<div class="tw-relation-banner"><div><b>关系：' + esc(rel.name) + '</b><span class="tw-rel-path">' + esc((tableOf(rel.leftTableId) || {}).name || '') + ' ↔ ' + esc((tableOf(rel.rightTableId) || {}).name || '') + '</span></div><div class="tw-rel-keys">' + (rel.mappings || []).map(function (m) { return '<span class="tw-chip">' + esc(m.leftField) + ' = ' + esc(m.rightField) + '</span>'; }).join('') + ((rel.sync || []).length ? '<span class="tw-chip sync">同步 ' + rel.sync.length + ' 字段</span>' : '') + '</div></div>';
    html += '<div class="tw-grid-wrap a-card"><table class="tw-grid tw-rel-grid"><thead><tr><th>源记录</th>';
    baseFields.slice(1, 5).forEach(function (f) { html += '<th>' + esc(f.label) + '</th>'; });
    html += '<th>关联记录（' + esc((tableOf(sourceTableId === rel.leftTableId ? rel.rightTableId : rel.leftTableId) || {}).name || '') + '）</th><th>操作</th></tr></thead><tbody>';
    rows.forEach(function (row) {
      var match = relMatchRows(S.ws, rel, sourceTableId, row);
      html += '<tr data-tw-row="' + esc(row.id) + '" class="' + (S.selectedRowId === row.id ? 'is-selected' : '') + '"><td><button type="button" class="tw-link-btn" data-tw-select-row="' + esc(row.id) + '">' + esc(row.name || row.title || row.id) + '</button></td>';
      baseFields.slice(1, 5).forEach(function (f) { html += '<td>' + esc(formatCell(f, valueOfField(srcTable, row, f))) + '</td>'; });
      html += '<td><div class="tw-linked-list">' + (match.rows.length ? match.rows.map(function (lr) { return '<span class="tw-linked-chip"><i></i>' + esc(lr.name || lr.title || lr.id) + '</span>'; }).join('') : '<span class="a-faint">未关联</span>') + '</div></td>';
      html += '<td>' + (canManage ? '<button type="button" class="a-btn a-btn-sm" data-tw-link-row="' + esc(row.id) + '" data-rel-id="' + esc(rel.id) + '" data-table-id="' + esc(sourceTableId) + '">联动操作</button>' : '—') + '</td></tr>';
    });
    html += '</tbody></table></div>';
    return html;
  }

  /* ---------------- 3D twin view ---------------- */
  function normalizeStatusValue(v) { var s = String(v == null ? '' : v).trim(); return STATUS_MAP[s] || (window.MGScene3D && window.MGScene3D.STATUS_COLORS[s] ? s : ''); }
  function buildBoundScene(sceneDef) {
    var base = sceneDef && sceneDef.scene && typeof sceneDef.scene === 'object' ? JSON.parse(JSON.stringify(sceneDef.scene)) : {};
    var engine = window.MGScene3D;
    var normalized = engine ? engine.normalizeScene(base) : base;
    normalized.title = sceneDef.title || normalized.title;
    var objMap = {}; (normalized.objects || []).forEach(function (o) { objMap[o.id] = o; });
    (sceneDef.bindings || []).forEach(function (b) {
      var o = objMap[b.objectId]; var table = tableOf(b.tableId); var row = table ? rowOf(table, b.rowId) : null;
      if (!o || !row) return;
      var lf = fieldOf(table, b.labelField || 'name');
      var label = lf ? row[lf.key] : (row.name || row.title || row.id);
      if (label) { o.name = String(label).slice(0, 80); if (o.type === 'label') o.text = String(label).slice(0, 60); }
      var sf = fieldOf(table, b.statusField || 'status'); var st = sf ? normalizeStatusValue(row[sf.key]) : '';
      if (st) { o.status = st; if (b.colorByStatus !== false && engine && engine.STATUS_COLORS[st]) o.color = engine.STATUS_COLORS[st]; }
      var metrics = {};
      (b.metricFields || []).forEach(function (key) { var mf = fieldOf(table, key); if (!mf) return; var mv = valueOfField(table, row, mf); if (mv !== undefined && mv !== '') metrics[mf.label || mf.key] = String(mv); });
      if (Object.keys(metrics).length) o.metrics = metrics;
      if (lf || sf) o.description = (lf ? lf.label + '：' + (label || '—') : '') + (sf ? ' · ' + sf.label + '：' + formatCell(sf, row[sf.key]) : '');
    });
    return normalized;
  }
  function twinViewRows(view, table) { return visibleRows(table, view); }
  function renderTwin3DPanel(view, canManage) {
    var table = tableOf(view.tableId); if (!table) return '<div class="tw-empty">数据表不存在</div>';
    var scenes = S.ws.scenes || []; if (!scenes.length) return '<div class="tw-empty"><h2>暂无 3D 场景</h2><p>请先绑定或创建 3D 场景。</p></div>';
    var sceneDef = sceneOf(view.sceneId) || sceneOf(S.sceneId) || scenes[0]; S.sceneId = sceneDef.id; view.sceneId = sceneDef.id;
    var rows = twinViewRows(view, table);
    var fields = (table.fields || []).filter(function (f) { return f.key !== 'id'; }).slice(0, 5);
    var boundCount = (sceneDef.bindings || []).filter(function (b) { return b.tableId === table.id; }).length;
    var html = '<div class="tw-twin-head"><div><h2>' + esc(view.name) + ' <span class="tw-view-type">3D 孪生联动</span></h2><p>' + esc(table.name) + ' · ' + rows.length + ' 条记录 · 已绑定 ' + boundCount + ' 个 3D 对象</p></div>' +
      '<div class="tw-view-actions"><div class="tw-stage-modes" role="tablist" aria-label="3D 引擎模式"><button type="button" class="tw-mode-btn' + (S.gisMode === 'three' ? ' active' : '') + '" data-tw-op="mode-three">WebGL 3D 孪生</button><button type="button" class="tw-mode-btn' + (S.gisMode === 'navara' ? ' active' : '') + '" data-tw-op="mode-navara">Navara GIS 地球</button><button type="button" class="tw-mode-btn' + (S.gisMode === 'moon' ? ' active' : '') + '" data-tw-op="mode-moon">Moon 月面基地</button></div><select class="a-select tw-scene-select" data-tw-scene-select>' + selectOptions(scenes.map(function (s) { return [s.id, s.name]; }), sceneDef.id) + '</select>' +
      '<button class="a-btn" type="button" data-tw-op="toggle-labels">' + (S.showLabels ? '隐藏标注' : '显示标注') + '</button>' +
      (canManage ? '<button class="a-btn" type="button" data-tw-op="auto-bind">自动绑定当前表</button><button class="a-btn" type="button" data-tw-op="bind-object">绑定对象</button><button class="a-btn" type="button" data-tw-op="link">⇄ 联动操作</button>' : '') + '</div></div>';
    html += '<div class="tw-twin-layout"><div class="tw-twin-table"><div class="tw-twin-table-head"><span>记录联动</span><input class="a-input tw-mini-search" data-tw-search type="search" placeholder="搜索…" value="' + esc(S.search) + '"></div><div class="tw-twin-rows">';
    rows.forEach(function (row) {
      var binding = (sceneDef.bindings || []).filter(function (b) { return b.tableId === table.id && b.rowId === row.id; })[0];
      var sf = binding ? fieldOf(table, binding.statusField || 'status') : fieldOf(table, 'status');
      var st = sf ? normalizeStatusValue(row[sf.key]) : '';
      html += '<button type="button" class="tw-twin-row' + (S.selectedRowId === row.id ? ' is-selected' : '') + '" data-tw-select-row="' + esc(row.id) + '"><span class="tw-twin-dot' + (st ? ' status-' + st : '') + '"></span><span class="tw-twin-row-main"><b>' + esc(row.name || row.title || row.id) + '</b><small>' + esc(fields.slice(0, 3).map(function (f) { return formatCell(f, row[f.key]); }).join(' · ')) + '</small></span>' + (binding ? '<span class="tw-bound-dot" title="已绑定 3D 对象">◆</span>' : '') + '</button>';
    });
    if (!rows.length) html += '<div class="tw-empty-mini">暂无记录</div>';
    html += '</div>' + (canManage ? '<div class="tw-binding-list"><div class="tw-binding-title">3D 绑定 <button type="button" class="tw-mini-btn" data-tw-op="bind-object">＋</button></div>' + ((sceneDef.bindings || []).length ? sceneDef.bindings.slice(0, 30).map(function (b) { var tb = tableOf(b.tableId), r = tb ? rowOf(tb, b.rowId) : null; return '<div class="tw-binding-row' + (S.selectedObjectId === b.objectId ? ' is-selected' : '') + '"><button type="button" data-tw-bind-pick="' + esc(b.objectId) + '">◆ ' + esc(b.objectId) + '</button>' + (canManage ? '<span class="tw-bind-del" role="button" tabindex="0" data-tw-bind-del="' + esc(b.objectId) + '" title="解除绑定" aria-label="解除绑定">×</span>' : '') + '<small>' + esc((tb ? tb.name : '?') + ' · ' + (r ? (r.name || r.title || r.id) : '—')) + '</small></div>'; }).join('') : '<div class="tw-empty-mini">尚未绑定</div>') + '</div>' : '') + '</div>';
    var engineLabel = S.gisMode === 'navara' ? 'MapLibre Navara · 真实地形 / 卫星影像 / GeoJSON 站点' : (S.gisMode === 'moon' ? 'MoonBase Alpha · 太空 / 月球 / 月面基地 / 基地内部 四级尺度' : (window.MGScene3D && window.MGScene3D.ENGINE === 'three-webgl' ? 'Three.js WebGL 2 · PBR 光照 / 阴影 / 标注 / 拾取' : 'Canvas 3D 渲染'));
    var stageInner = S.gisMode === 'navara'
      ? '<div class="tw-canvas-wrap tw-navara-wrap"><div id="tw-navara-container" class="tw-navara-container"></div><div id="tw-navara-msg" class="tw-navara-msg">正在按需加载 MapLibre Navara 3D 地球引擎（首次约数十 MB，失败会自动回退本地 3D 孪生）…</div></div>'
      : (S.gisMode === 'moon'
        ? '<div class="tw-canvas-wrap tw-moon-wrap"><div id="tw-moon-container" class="tw-moon-container"></div><div id="tw-moon-msg" class="tw-navara-msg">正在加载月面基地多尺度数字孪生场景…</div></div>'
        : '<div class="tw-canvas-wrap"><canvas id="tw-3d-canvas" class="tw-3d-canvas" width="960" height="540" aria-label="3D 数字孪生场景，可拖动旋转、滚轮缩放、点击对象定位记录"></canvas></div>');
    html += '<div class="tw-twin-stage"><div class="tw-stage-toolbar"><span class="tw-stage-engine">' + esc(engineLabel) + '</span><span class="tw-stage-hint">' + (S.gisMode === 'navara' ? '拖动浏览地球 · 点击左侧记录飞往站点 · 地理坐标来自「站点与机房」lng/lat' : (S.gisMode === 'moon' ? '太空→月球→月面基地→基地内部 · 点击对象进入/选中 · 拖拽移动 · 面板调参' : '拖动旋转 · 滚轮缩放 · 点击对象定位记录')) + '</span></div>' + stageInner + '<div class="tw-stage-foot"><div class="tw-stage-stat"><b>' + esc(sceneDef.scene && sceneDef.scene.title || sceneDef.title) + '</b><span>' + esc((sceneDef.scene && sceneDef.scene.subtitle) || '') + '</span></div><div class="tw-stage-actions"><button type="button" class="a-btn a-btn-sm" data-tw-op="reset-cam">重置视角</button><button type="button" class="a-btn a-btn-sm" data-tw-op="zoom-in">＋</button><button type="button" class="a-btn a-btn-sm" data-tw-op="zoom-out">−</button></div></div></div></div>';
    return html;
  }
  function openBindObject(sceneDef) {
    if (!sceneDef) return;
    var tables = S.ws.tables || []; if (!tables.length) { toast('请先创建数据表', 'fail'); return; }
    var objects = (sceneDef.scene && sceneDef.scene.objects || []).filter(function (o) { return o.type !== 'path' && o.type !== 'pointer'; });
    if (!objects.length) { toast('当前场景没有可绑定对象', 'fail'); return; }
    var firstBinding = S.selectedObjectId ? (sceneDef.bindings || []).filter(function (b) { return b.objectId === S.selectedObjectId; })[0] : null;
    var objId = firstBinding ? firstBinding.objectId : objects[0].id;
    var tableId = firstBinding ? firstBinding.tableId : (S.activeTableId || tables[0].id);
    var table = tableOf(tableId) || tables[0];
    var rowId = firstBinding ? firstBinding.rowId : (S.selectedRowId || (table.rows[0] && table.rows[0].id) || '');
    var body = '<div class="tw-form-grid">' +
      '<label class="tw-field"><span>3D 对象</span><select class="a-select" data-tw-field="objectId">' + selectOptions(objects.map(function (o) { return [o.id, o.name + '（' + o.id + '）']; }), objId) + '</select></label>' +
      '<label class="tw-field"><span>数据表</span><select class="a-select" data-tw-field="tableId">' + selectOptions(tables.map(function (t) { return [t.id, t.name]; }), tableId) + '</select></label>' +
      '<label class="tw-field"><span>记录</span><div data-tw-row-wrap></div></label>' +
      '</div><div class="tw-form-grid">' +
      '<label class="tw-field"><span>标签字段</span><div data-tw-label-wrap></div></label>' +
      '<label class="tw-field"><span>状态字段（决定颜色/告警光环）</span><div data-tw-status-wrap></div></label>' +
      '<label class="tw-field"><span>数值指标字段（最多 6 个）</span><div data-tw-metric-wrap></div></label>' +
      '</div><label class="tw-field tw-check"><input type="checkbox" data-tw-color checked> 按状态自动着色</label>';
    var footer = '<button type="button" class="a-btn" data-tw-cancel>取消</button><button type="button" class="a-btn a-btn-primary" data-tw-save>保存绑定</button>';
    openModal('3D 对象 ↔ 数据表记录绑定', body, footer, function (m) {
      var objSel = m.q('[data-tw-field="objectId"]'), tblSel = m.q('[data-tw-field="tableId"]');
      function syncTable() {
        var tb = tableOf(tblSel.value) || tables[0];
        var selRow = firstBinding && firstBinding.tableId === tb.id ? firstBinding.rowId : (S.selectedRowId || (tb.rows[0] && tb.rows[0].id) || '');
        m.q('[data-tw-row-wrap]').innerHTML = '<select class="a-select" data-tw-row-sel>' + (tb.rows || []).map(function (r) { return '<option value="' + esc(r.id) + '"' + (r.id === selRow ? ' selected' : '') + '>' + esc(r.name || r.title || r.id) + ' · ' + esc(r.id) + '</option>'; }).join('') + '</select>';
        m.q('[data-tw-label-wrap]').innerHTML = '<select class="a-select" data-tw-label-sel>' + fieldOptions(tb, firstBinding && firstBinding.tableId === tb.id ? firstBinding.labelField : 'name') + '</select>';
        m.q('[data-tw-status-wrap]').innerHTML = '<select class="a-select" data-tw-status-sel>' + dialogEmptyOption() + fieldOptions(tb, firstBinding && firstBinding.tableId === tb.id ? firstBinding.statusField : 'status') + '</select>';
        var chosen = firstBinding && firstBinding.tableId === tb.id ? (firstBinding.metricFields || []) : [];
        m.q('[data-tw-metric-wrap]').innerHTML = '<div class="tw-check-grid">' + (tb.fields || []).filter(function (f) { return f.key !== 'id'; }).map(function (f) { return '<label class="tw-check"><input type="checkbox" value="' + esc(f.key) + '"' + (chosen.includes(f.key) ? ' checked' : '') + '>' + esc(f.label) + '</label>'; }).join('') + '</div>';
      }
      function dialogEmptyOption() { return '<option value="">不绑定状态</option>'; }
      tblSel.addEventListener('change', syncTable); syncTable();
      m.q('[data-tw-cancel]').addEventListener('click', closeModal);
      m.q('[data-tw-save]').addEventListener('click', function () {
        var b = { objectId: objSel.value, tableId: tblSel.value, rowId: m.q('[data-tw-row-sel]').value, labelField: m.q('[data-tw-label-sel]').value, statusField: m.q('[data-tw-status-sel]').value, metricFields: m.qa('[data-tw-metric-wrap] input:checked').map(function (c) { return c.value; }), colorByStatus: m.q('[data-tw-color]').checked };
        var list = (sceneDef.bindings || []).filter(function (x) { return x.objectId !== b.objectId; }); list.push(b); sceneDef.bindings = list;
        S.sceneId = sceneDef.id; S.selectedObjectId = b.objectId; S.selectedRowId = b.rowId;
        closeModal(); saveWorkspace('绑定 3D 对象与数据记录').then(function () { toast('3D 绑定已保存'); renderAll(); }).catch(function (e) { toast(errMsg(e), 'fail'); });
      });
    });
  }
  function autoBindTable(sceneDef, table) {
    if (!sceneDef || !table) return;
    var rows = table.rows || []; if (!rows.length) { toast('当前数据表暂无记录', 'fail'); return; }
    if (!sceneDef.scene || typeof sceneDef.scene !== 'object') sceneDef.scene = {};
    if (!Array.isArray(sceneDef.scene.objects)) sceneDef.scene.objects = [];
    var existing = {}; (sceneDef.bindings || []).forEach(function (b) { existing[b.tableId + '|' + b.rowId] = b.objectId; });
    var objIds = {}; sceneDef.scene.objects.forEach(function (o) { objIds[o.id] = o; });
    var added = 0; var cols = Math.min(6, Math.max(2, Math.ceil(Math.sqrt(rows.length)))); var totalRows = Math.min(rows.length, 48);
    if (!sceneDef.scene.objects.some(function (o) { return o.id === 'tw-ground'; })) {
      sceneDef.scene.objects.push({ id: 'tw-ground', name: '孪生底板', type: 'box', x: 0, y: -0.12, z: 0, w: Math.max(12, cols * 3.2), h: 0.24, d: Math.max(10, Math.ceil(totalRows / cols) * 3.2), color: '#18263b', status: 'online', label: false, showLabel: false });
      sceneDef.scene.floor = Math.max(10, cols * 3.2); sceneDef.scene.grid = true; sceneDef.scene.theme = sceneDef.scene.theme || 'studio';
    }
    var statusField = fieldOf(table, 'status') ? 'status' : ''; var nameField = fieldOf(table, 'name') ? 'name' : 'id';
    var metricFields = (table.fields || []).filter(function (f) { return f.type === 'number'; }).slice(0, 2).map(function (f) { return f.key; });
    var colorList = ['#38bdf8', '#22c55e', '#f59e0b', '#a78bfa', '#f472b6', '#14b8a6'];
    for (var i = 0; i < totalRows; i++) {
      var row = rows[i]; var key = table.id + '|' + row.id;
      if (existing[key]) continue;
      var oid = 'tw-' + table.id + '-' + row.id; if (objIds[oid]) continue;
      var col = i % cols, line = Math.floor(i / cols), x = (col - (cols - 1) / 2) * 3.0, z = (line - (Math.ceil(totalRows / cols) - 1) / 2) * 3.0;
      var ftype = fieldOf(table, 'type') ? String(row.type || '') : '';
      var shape = /sensor|传感/.test(ftype) ? 'sphere' : (/power|能源|储能/.test(ftype) ? 'cylinder' : 'box');
      var obj = { id: oid, name: String(row[nameField] || row.id), type: shape, x: x, y: shape === 'sphere' ? 0.7 : (shape === 'cylinder' ? 1.1 : 1.35), z: z, color: colorList[i % colorList.length], status: normalizeStatusValue(statusField ? row[statusField] : '') || 'online', label: true, showLabel: true, metrics: {} };
      if (shape === 'sphere') { obj.radius = 0.55; } else if (shape === 'cylinder') { obj.radius = 0.8; obj.height = 2.2; } else { obj.w = 1.8; obj.h = 2.5; obj.d = 1.8; }
      sceneDef.scene.objects.push(obj); objIds[oid] = obj;
      sceneDef.bindings.push({ objectId: oid, tableId: table.id, rowId: row.id, labelField: nameField, statusField: statusField, metricFields: metricFields, colorByStatus: true });
      added++;
    }
    if (!added) { toast('当前表记录已全部绑定', 'fail'); return; }
    S.sceneId = sceneDef.id; saveWorkspace('从数据表自动生成 3D 对象绑定').then(function () { toast('已自动生成并绑定 ' + added + ' 个 3D 对象'); renderAll(); }).catch(function (e) { toast(errMsg(e), 'fail'); });
  }
  var GIS_FALLBACK = { s1: [121.922, 30.886], s2: [120.62, 31.31], s3: [120.08, 30.19], s4: [104.07, 30.67] };
  function siteRecords() {
    var table = tableOf('sites') || (S.ws.tables || []).filter(function (t) { return (t.fields || []).some(function (f) { return f.key === 'lng'; }) && (t.fields || []).some(function (f) { return f.key === 'lat'; }); })[0];
    if (!table) return [];
    return (table.rows || []).map(function (r) {
      var lng = Number(r.lng), lat = Number(r.lat);
      if (!isFinite(lng) || !isFinite(lat)) { var fb = GIS_FALLBACK[r.id]; if (fb) { lng = fb[0]; lat = fb[1]; } }
      return Object.assign({}, r, { lng: lng, lat: lat });
    }).filter(function (r) { return isFinite(r.lng) && isFinite(r.lat); });
  }
  function loadNavaraScript() {
    if (window.AdminTwinNavara) return Promise.resolve(window.AdminTwinNavara);
    return new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[data-tw-navara]');
      if (existing) { existing.addEventListener('load', function () { window.AdminTwinNavara ? resolve(window.AdminTwinNavara) : reject(new Error('Navara 脚本未就绪')); }); existing.addEventListener('error', function () { reject(new Error('Navara 脚本加载失败')); }); return; }
      var sc = document.createElement('script'); sc.src = '/assets/studio/navara-gis.js'; sc.setAttribute('data-tw-navara', '1'); sc.onload = function () { window.AdminTwinNavara ? resolve(window.AdminTwinNavara) : reject(new Error('Navara 脚本未就绪')); }; sc.onerror = function () { reject(new Error('Navara 脚本加载失败')); }; document.head.appendChild(sc);
    });
  }
  function mountNavara(view) {
    var token = S.navaraToken; var container = ROOT.querySelector('#tw-navara-container'); var msg = ROOT.querySelector('#tw-navara-msg');
    if (!container) return;
    loadNavaraScript().then(function (nav) { return nav.mount(container, { sites: siteRecords(), lng: 118.5, lat: 30.5, height: 2600000 }); }).then(function (handle) {
      if (token !== S.navaraToken || !container.isConnected) { try { handle.dispose(); } catch (e) {} return; }
      S.navaraHandle = handle;
      if (msg) { msg.hidden = true; }
      if (S.selectedRowId) { var site = siteRecords().filter(function (s) { return s.id === S.selectedRowId; })[0]; if (site) handle.focusSite(site); }
    }).catch(function (e) {
      if (token !== S.navaraToken) return;
      if (msg) { var rawErr = String((e && e.message) || ''); var friendly = /fetch|import|network|module/i.test(rawErr) ? '无法从 CDN 加载 Navara 模块，请检查网络连接后重试' : (/webgl|gpu|context|shader/i.test(rawErr) ? '当前浏览器 WebGL/GPU 初始化失败，无法运行 GIS 地球' : (rawErr || '初始化失败')); msg.hidden = false; msg.innerHTML = '<b>Navara GIS 引擎加载失败</b><span>' + esc(friendly) + '</span><button type="button" class="a-btn a-btn-sm" data-tw-op="mode-three">返回本地 3D 孪生</button>'; var rb = msg.querySelector('[data-tw-op="mode-three"]'); if (rb) rb.addEventListener('click', function () { S.gisMode = 'three'; renderAll(); }); }
    });
  }
  function loadMoonScript() {
    if (window.MGSceneMoon) return Promise.resolve(window.MGSceneMoon);
    return new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[data-tw-moon]');
      if (existing) { existing.addEventListener('load', function () { window.MGSceneMoon ? resolve(window.MGSceneMoon) : reject(new Error('月面场景脚本未就绪')); }); existing.addEventListener('error', function () { reject(new Error('月面场景脚本加载失败')); }); return; }
      var sc = document.createElement('script'); sc.src = '/assets/js/scene3d-moon.js'; sc.setAttribute('data-tw-moon', '1');
      sc.onload = function () { window.MGSceneMoon ? resolve(window.MGSceneMoon) : reject(new Error('月面场景脚本未就绪')); };
      sc.onerror = function () { reject(new Error('月面场景脚本加载失败')); };
      document.head.appendChild(sc);
    });
  }
  function tableRowsOrEmpty(id) { var t = tableOf(id); return t ? (t.rows || []) : []; }
  function mountMoon(view) {
    var token = S.moonToken; var container = ROOT.querySelector('#tw-moon-container'); var msg = ROOT.querySelector('#tw-moon-msg');
    if (!container) return;
    loadMoonScript().then(function (moon) {
      if (token !== S.moonToken || !container.isConnected) return;
      var sceneDef = sceneOf(S.sceneId) || {}; sceneDef.scene = sceneDef.scene || {};
      var handle = moon.mount(container, {
        state: sceneDef.scene.moonState || null,
        data: { assets: tableRowsOrEmpty('assets'), sites: tableRowsOrEmpty('sites'), tasks: tableRowsOrEmpty('tasks') },
        onStateChange: function (st) {
          var liveScene = sceneOf(S.sceneId) || sceneDef;
          liveScene.scene = liveScene.scene || {};
          liveScene.scene.moonState = st;
          if (S.moonSaveTimer) clearTimeout(S.moonSaveTimer);
          S.moonSaveTimer = setTimeout(function () {
            S.moonSaveTimer = 0;
            if (S.gisMode !== 'moon' || !ROOT) return;
            saveWorkspace('更新月面基地场景状态', false).catch(function (e) { toast(errMsg(e), 'fail'); });
          }, 700);
        },
        onSelectRecord: function (tableId, rowId) {
          S.selectedRowId = rowId || S.selectedRowId;
          ROOT.querySelectorAll('.tw-twin-row').forEach(function (row) { row.classList.toggle('is-selected', row.getAttribute('data-tw-select-row') === rowId); });
        }
      });
      if (token !== S.moonToken || !container.isConnected) { try { handle.dispose(); } catch (e) {} return; }
      S.moonHandle = handle;
      if (msg) msg.hidden = true;
    }).catch(function (e) {
      if (token !== S.moonToken) return;
      if (msg) {
        msg.hidden = false;
        msg.innerHTML = '<b>月面基地场景加载失败</b><span>' + esc((e && e.message) || '脚本加载失败') + '</span><button type="button" class="a-btn a-btn-sm" data-tw-op="mode-three">返回本地 3D 孪生</button>';
        var rb = msg.querySelector('[data-tw-op="mode-three"]');
        if (rb) rb.addEventListener('click', function () { S.gisMode = 'three'; renderAll(); });
      }
    });
  }

  function mountTwin3D(view, canManage) {
    if (S.gisMode === 'navara') { mountNavara(view); return; }
    if (S.gisMode === 'moon') { mountMoon(view); return; }
    var canvas = ROOT.querySelector('#tw-3d-canvas'); if (!canvas || !window.MGScene3D) return;
    var sceneDef = sceneOf(S.sceneId); if (!sceneDef) return;
    var token = (S.sceneToken || 0) + 1; S.sceneToken = token;
    var sc = S.camera || (S.camera = { rotX: 0.52, rotY: -0.62, zoom: 1, panX: 0, panY: 0 });
    var dragging = false, moved = false, lx = 0, ly = 0, start = performance.now();
    function draw() {
      if (!canvas.isConnected || S.sceneToken !== token) return;
      var bound = buildBoundScene(sceneDef);
      window.MGScene3D.render(canvas, bound, sc, performance.now() - start, { selectedId: S.selectedObjectId, showLabels: S.showLabels });
    }
    draw();
    // 动画使用定时器节流，避免后台标签页和移动端高负载
    if (sceneDef.scene && sceneDef.scene.animated !== false) {
      var animTimer = setInterval(function () { if (!canvas.isConnected || S.sceneToken !== token) { clearInterval(animTimer); return; } if (!document.hidden) draw(); }, 180);
    }
    canvas.addEventListener('pointerdown', function (ev) { if (ev.button && ev.pointerType === 'mouse') return; dragging = true; moved = false; lx = ev.clientX; ly = ev.clientY; try { canvas.setPointerCapture(ev.pointerId); } catch (e) {} });
    canvas.addEventListener('pointermove', function (ev) { if (!dragging) return; var dx = ev.clientX - lx, dy = ev.clientY - ly; if (Math.abs(dx) + Math.abs(dy) > 3) moved = true; lx = ev.clientX; ly = ev.clientY; sc.rotY += dx * 0.008; sc.rotX = Math.max(0.08, Math.min(1.35, sc.rotX + dy * 0.006)); draw(); });
    function endDrag(ev) { if (!dragging) return; dragging = false; try { if (ev && canvas.hasPointerCapture(ev.pointerId)) canvas.releasePointerCapture(ev.pointerId); } catch (e) {} }
    canvas.addEventListener('pointerup', function (ev) {
      var wasMoved = moved; endDrag(ev);
      if (wasMoved) return;
      var rect = canvas.getBoundingClientRect(); var x = (ev.clientX - rect.left) / rect.width * canvas.width; var y = (ev.clientY - rect.top) / rect.height * canvas.height;
      var bound = buildBoundScene(sceneDef);
      var obj = window.MGScene3D.pick(bound, sc, canvas, x, y, performance.now() - start, S.showLabels);
      var binding = obj ? (sceneDef.bindings || []).filter(function (b) { return b.objectId === obj.id; })[0] : null;
      if (binding) { S.selectedObjectId = binding.objectId; S.selectedRowId = binding.rowId; if (view.tableId !== binding.tableId) { var v = (S.ws.views || []).filter(function (vv) { return vv.type === 'twin3d' && vv.tableId === binding.tableId; })[0]; if (v) { S.activeViewId = v.id; S.activeTableId = v.tableId; } } toast('已定位：' + (binding.tableId) + ' / ' + binding.rowId); renderAll(); }
      else if (obj) { S.selectedObjectId = obj.id; renderAll(); }
    });
    canvas.addEventListener('wheel', function (ev) { ev.preventDefault(); sc.zoom = Math.max(0.35, Math.min(4, sc.zoom * (ev.deltaY < 0 ? 1.1 : 0.9))); draw(); }, { passive: false });
  }

  function exportWorkspace() {
    try {
      var blob = new Blob([JSON.stringify(S.ws, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob); var a = document.createElement('a'); a.href = url; a.download = 'twin-workspace-' + new Date().toISOString().slice(0, 10) + '.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      toast('工作区 JSON 已导出');
    } catch (e) { toast('导出失败：' + ((e && e.message) || '未知错误'), 'fail'); }
  }
  function importWorkspace(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var parsed; try { parsed = JSON.parse(String(reader.result || '')); } catch (e) { toast('JSON 解析失败，请检查文件格式', 'fail'); return; }
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tables)) { toast('工作区 JSON 缺少 tables 数组', 'fail'); return; }
      C.api('/twin', { method: 'PUT', body: { workspace: parsed, expectedUpdatedAt: S.updatedAt, reason: '导入数据孪生工作区' } }).then(function (r) {
        initState(r.workspace, r.updatedAt); renderAll(); toast('工作区已导入');
      }).catch(function (e) { toast(errMsg(e), 'fail'); });
    };
    reader.onerror = function () { toast('读取文件失败', 'fail'); };
    reader.readAsText(file);
  }
  function deleteTwinView(viewId) {
    if ((S.ws.views || []).length <= 1) { toast('至少保留一个视图', 'fail'); return; }
    var v = viewOf(viewId); if (!v) return;
    var run = function (reason) {
      S.ws.views = S.ws.views.filter(function (x) { return x.id !== viewId; });
      if (S.activeViewId === viewId) { var nv = S.ws.views[0]; if (nv) { S.activeViewId = nv.id; S.activeTableId = nv.tableId; if (nv.sceneId) S.sceneId = nv.sceneId; } }
      S.selectedRowId = ''; S.selectedObjectId = '';
      return saveWorkspace(reason || '删除视图', false);
    };
    if (C.promptAction) C.promptAction('删除视图 · ' + v.name, '仅删除视图配置，不会删除数据表记录；是否继续？', { danger: true, submitLabel: '删除', onConfirm: function (x) { return run(x.reason); } }).then(function (r) { if (r) { toast('视图已删除'); renderAll(); } }).catch(function (e) { toast(errMsg(e), 'fail'); });
    else if (window.confirm('删除视图 ' + v.name + '？')) run('删除视图');
  }
  function deleteTwinRelation(relId) {
    var rel = relationOf(relId); if (!rel) return;
    var run = function (reason) {
      S.ws.relations = S.ws.relations.filter(function (x) { return x.id !== relId; });
      (S.ws.tables || []).forEach(function (t) { (t.fields || []).forEach(function (f) { if (f.type === 'formula' && f.formula && f.formula.relationId === relId) { f.type = 'text'; delete f.formula; } }); });
      var removedActive = false;
      S.ws.views = (S.ws.views || []).filter(function (v) {
        if (v.type === 'relation' && v.relationId === relId) { if (v.id === S.activeViewId) removedActive = true; return false; }
        if (v.relationId === relId) v.relationId = '';
        return true;
      });
      if (!S.ws.views.length) { var nv = { id: uid('view'), name: '数据视图', tableId: S.activeTableId || (S.ws.tables[0] && S.ws.tables[0].id), type: 'grid' }; S.ws.views.push(nv); }
      if (removedActive) { var v = S.ws.views[0]; S.activeViewId = v.id; S.activeTableId = v.tableId; }
      return saveWorkspace(reason || '删除表关系', false);
    };
    if (C.promptAction) C.promptAction('删除表关系 · ' + rel.name, '删除关系会同时移除引用它的关系联动视图，3D 视图将保留但解除该关系引用；是否继续？', { danger: true, submitLabel: '删除', onConfirm: function (x) { return run(x.reason); } }).then(function (r) { if (r) { toast('表关系已删除'); renderAll(); } }).catch(function (e) { toast(errMsg(e), 'fail'); });
    else if (window.confirm('删除表关系 ' + rel.name + '？')) run('删除表关系');
  }
  function deleteTwinBinding(sceneDef, objectId) {
    if (!sceneDef || !objectId) return;
    var run = function (reason) {
      sceneDef.bindings = (sceneDef.bindings || []).filter(function (b) { return b.objectId !== objectId; });
      if (S.selectedObjectId === objectId) S.selectedObjectId = '';
      return saveWorkspace(reason || '解除 3D 对象绑定', false);
    };
    if (C.promptAction) C.promptAction('解除 3D 绑定', '解除后该 3D 对象不再随数据表记录变化，是否继续？', { danger: true, submitLabel: '解除绑定', onConfirm: function (x) { return run(x.reason); } }).then(function (r) { if (r) { toast('绑定已解除'); renderAll(); } }).catch(function (e) { toast(errMsg(e), 'fail'); });
    else if (window.confirm('解除绑定 ' + objectId + '？')) run('解除 3D 对象绑定');
  }

  function openFilters(view, table) {
    if (!view || !table) return;
    var ops = [['eq', '等于'], ['neq', '不等于'], ['contains', '包含'], ['gt', '大于'], ['lt', '小于'], ['not_empty', '非空']];
    var body = '<div class="tw-map-section"><div class="tw-map-head"><b>视图筛选条件（全部满足 AND）</b><button type="button" class="a-btn a-btn-sm" data-tw-add-filter>＋ 添加条件</button></div><div data-tw-filter-list class="tw-map-list"></div><p class="a-muted">筛选仅影响当前视图显示，不会删除或修改表格数据。</p></div>';
    var footer = '<button type="button" class="a-btn" data-tw-cancel>取消</button><button type="button" class="a-btn a-btn-primary" data-tw-save-filter>保存筛选</button>';
    openModal('视图筛选 · ' + view.name, body, footer, function (m) {
      var list = m.q('[data-tw-filter-list]');
      function addRow(f) {
        var row = document.createElement('div'); row.className = 'tw-map-row';
        row.innerHTML = '<select class="a-select" data-filter-field>' + fieldOptions(table, f && f.field || '') + '</select><select class="a-select" data-filter-op>' + selectOptions(ops, f && f.op || 'eq') + '</select><span class="tw-filter-val" data-filter-val-wrap></span><button type="button" class="a-icon tw-map-del" aria-label="删除条件">×</button>';
        row.querySelector('.tw-map-del').addEventListener('click', function () { row.remove(); });
        var fieldSel = row.querySelector('[data-filter-field]'), opSel = row.querySelector('[data-filter-op]'), valWrap = row.querySelector('[data-filter-val-wrap]');
        var currentVal = f && f.value !== undefined && f.value !== null ? String(f.value) : '';
        function renderValue() {
          var fld = fieldOf(table, fieldSel.value); var op = opSel.value;
          if (op === 'not_empty') { valWrap.innerHTML = '<input class="a-input" data-filter-value disabled placeholder="无需填写">'; return; }
          if (fld && (fld.type === 'select' || fld.type === 'multi_select')) {
            valWrap.innerHTML = '<select class="a-select" data-filter-value>' + selectOptions(optionList(fld), currentVal, '请选择') + '</select>';
          } else if (fld && fld.type === 'checkbox') {
            valWrap.innerHTML = '<select class="a-select" data-filter-value>' + selectOptions([['true', '✓ 已勾选'], ['false', '未勾选']], currentVal || 'true') + '</select>';
          } else {
            var inp = document.createElement('input'); inp.className = 'a-input'; inp.setAttribute('data-filter-value', ''); inp.placeholder = '筛选值';
            inp.type = fld && fld.type === 'number' ? 'number' : (fld && fld.type === 'date' ? 'date' : 'text'); inp.value = currentVal; valWrap.innerHTML = ''; valWrap.appendChild(inp);
          }
          var ctl = valWrap.querySelector('[data-filter-value]'); if (ctl) ctl.addEventListener(ctl.tagName === 'SELECT' ? 'change' : 'input', function () { currentVal = ctl.value; });
        }
        fieldSel.addEventListener('change', function () { currentVal = ''; renderValue(); });
        opSel.addEventListener('change', renderValue);
        renderValue();
        list.appendChild(row);
      }
      var existing = Array.isArray(view.filters) ? view.filters : [];
      existing.forEach(addRow);
      if (!existing.length) addRow(null);
      m.q('[data-tw-add-filter]').addEventListener('click', function () { addRow(null); });
      m.q('[data-tw-cancel]').addEventListener('click', closeModal);
      m.q('[data-tw-save-filter]').addEventListener('click', function () {
        var filters = Array.prototype.slice.call(list.children).map(function (row) {
          return { field: row.querySelector('[data-filter-field]').value, op: row.querySelector('[data-filter-op]').value, value: row.querySelector('[data-filter-value]').value };
        }).filter(function (f) { return f.field && (f.op === 'not_empty' || f.value !== ''); });
        view.filters = filters;
        closeModal(); saveWorkspace('更新视图筛选条件', false).then(function () { toast('筛选条件已更新'); renderAll(); }).catch(function (e) { toast(errMsg(e), 'fail'); });
      });
    });
  }
  function openEditTable(table) {
    if (!table) return;
    var body = '<div class="tw-form-grid">' + fieldInput('name', '数据表名称', table.name, 'text') + fieldInput('icon', '图标', table.icon || '▦', 'text') + fieldInput('description', '说明', table.description || '', 'text') + '</div>';
    var footer = '<button type="button" class="a-btn" data-tw-cancel>取消</button><button type="button" class="a-btn a-btn-primary" data-tw-save>保存数据表</button>';
    openModal('编辑数据表 · ' + table.name, body, footer, function (m) {
      m.q('[data-tw-cancel]').addEventListener('click', closeModal);
      m.q('[data-tw-save]').addEventListener('click', function () {
        var name = readField(m.wrap, 'name'); if (!name) { toast('数据表名称不能为空', 'fail'); return; }
        table.name = name; table.icon = readField(m.wrap, 'icon') || '▦'; table.description = readField(m.wrap, 'description');
        closeModal(); saveWorkspace('编辑数据表', false).then(function () { toast('数据表已更新'); renderAll(); }).catch(function (e) { toast(errMsg(e), 'fail'); });
      });
    });
  }
  function openEditField(table, field) {
    if (!field) return;
    var optsText = (field.options || []).map(function (o) { return typeof o === 'string' ? o : o.value; }).join(', ');
    var isSelect = field.type === 'select' || field.type === 'multi_select';
    var body = '<div class="tw-form-grid">' + fieldInput('label', '字段名称', field.label || field.key, 'text') + '</div><div class="tw-form-grid"><label class="tw-field"><span>字段类型</span><input class="a-input" value="' + esc(TYPE_LABEL[field.type] || field.type) + '" disabled></label><div class="tw-field"><span>字段标识</span><code class="tw-code">' + esc(field.key) + '</code></div></div>' + (isSelect ? fieldInput('options', '选项（逗号分隔）', optsText, 'text', '例如：online,warning,alert,offline') : '') + (field.type === 'formula' ? '<div class="tw-map-section"><div class="tw-map-head"><b>公式 / 汇总配置</b></div><div data-edit-formula>' + formulaConfigHtml(table, field.formula || {}) + '</div></div>' : '') + '<label class="tw-field tw-check"><input type="checkbox" data-tw-field="required"' + (field.required ? ' checked' : '') + '> 必填字段</label><p class="a-muted">字段标识与类型创建后不可变更，避免破坏已有记录；名称、选项与必填约束可随时调整。公式字段的值由关联记录实时计算，无法直接编辑。</p>';
    var footer = '<button type="button" class="a-btn" data-tw-cancel>取消</button><button type="button" class="a-btn a-btn-primary" data-tw-save>保存字段</button>';
    openModal('编辑字段 · ' + (field.label || field.key), body, footer, function (m) {
      if (field.type === 'formula') wireFormulaConfig(m, table);
      m.q('[data-tw-cancel]').addEventListener('click', closeModal);
      m.q('[data-tw-save]').addEventListener('click', function () {
        var label = readField(m.wrap, 'label'); if (!label) { toast('字段名称不能为空', 'fail'); return; }
        field.label = label;
        if (field.key !== 'id') {
          var req = m.q('[data-tw-field="required"]').checked;
          field.required = req;
          if (isSelect) { var raw = readField(m.wrap, 'options'); field.options = raw ? Array.from(new Set(raw.split(/[,，]/).map(function (x) { return x.trim(); }).filter(Boolean))) : []; }
          if (field.type === 'formula') { var fc = collectFormulaConfig(m); if (fc && fc.relationId) field.formula = fc; }
        }
        closeModal(); saveWorkspace('编辑字段', false).then(function () { toast('字段已更新'); renderAll(); }).catch(function (e) { toast(errMsg(e), 'fail'); });
      });
    });
  }
  function openEditView(view) {
    if (!view) return;
    var tables = S.ws.tables || []; var table = tableOf(view.tableId);
    var body = '<div class="tw-form-grid">' + fieldInput('name', '视图名称', view.name, 'text') + fieldInput('type', '视图类型', view.type, 'select', '', selectOptions(Object.keys(VIEW_LABEL).map(function (k) { return [k, VIEW_LABEL[k]]; }), view.type)) + '</div><div data-edit-view-extra></div>';
    var footer = '<button type="button" class="a-btn" data-tw-cancel>取消</button><button type="button" class="a-btn a-btn-primary" data-tw-save>保存视图</button>';
    openModal('编辑视图 · ' + view.name, body, footer, function (m) {
      var typeSel = m.q('[data-tw-field="type"]'), extra = m.q('[data-edit-view-extra]');
      function syncExtra() {
        var t = typeSel.value; var tb = table || tables[0]; var html = '';
        if (t === 'board' || t === 'gallery' || t === 'calendar') html += fieldInput('groupField', '分组字段', view.groupField || '', 'select', '', fieldOptions(tb, view.groupField || 'status'));
        if (t === 'relation') html += fieldInput('relationId', '表关系', view.relationId || '', 'select', '', selectOptions((S.ws.relations || []).map(function (r) { return [r.id, r.name]; }), view.relationId || ''));
        if (t === 'twin3d') { html += fieldInput('sceneId', '3D 场景', view.sceneId || S.sceneId || '', 'select', '', selectOptions((S.ws.scenes || []).map(function (sc) { return [sc.id, sc.name]; }), view.sceneId || '')); html += fieldInput('relationId', '关联关系（可选）', view.relationId || '', 'select', '', selectOptions((S.ws.relations || []).map(function (r) { return [r.id, r.name]; }), view.relationId || '', '无')); }
        extra.innerHTML = html;
      }
      typeSel.addEventListener('change', syncExtra); syncExtra();
      m.q('[data-tw-cancel]').addEventListener('click', closeModal);
      m.q('[data-tw-save]').addEventListener('click', function () {
        var name = readField(m.wrap, 'name'); if (!name) { toast('视图名称不能为空', 'fail'); return; }
        view.name = name; view.type = typeSel.value;
        if (['board', 'gallery', 'calendar'].includes(view.type)) view.groupField = readField(m.wrap, 'groupField');
        if (view.type === 'relation') view.relationId = readField(m.wrap, 'relationId');
        if (view.type === 'twin3d') { view.sceneId = readField(m.wrap, 'sceneId') || (S.ws.scenes[0] ? S.ws.scenes[0].id : ''); view.relationId = readField(m.wrap, 'relationId'); S.sceneId = view.sceneId || S.sceneId; }
        closeModal(); saveWorkspace('编辑视图', false).then(function () { toast('视图已更新'); renderAll(); }).catch(function (e) { toast(errMsg(e), 'fail'); });
      });
    });
  }
  function deleteTwinField(tableId, fieldKey) {
    var table = tableOf(tableId); if (!table) return;
    var field = fieldOf(table, fieldKey); if (!field) return;
    if (fieldKey === 'id') { toast('记录ID为主键，不可删除', 'fail'); return; }
    var run = function (reason) {
      table.fields = (table.fields || []).filter(function (f) { return f.key !== fieldKey; });
      (table.rows || []).forEach(function (r) { delete r[fieldKey]; });
      (S.ws.views || []).forEach(function (v) {
        if (v.tableId === tableId) {
          if (v.sortField === fieldKey) v.sortField = '';
          if (v.groupField === fieldKey) v.groupField = '';
          if (Array.isArray(v.filters)) v.filters = v.filters.filter(function (fl) { return fl.field !== fieldKey; });
          if (Array.isArray(v.hiddenFields)) v.hiddenFields = v.hiddenFields.filter(function (k) { return k !== fieldKey; });
        }
      });
      var removedRel = {};
      S.ws.relations = (S.ws.relations || []).filter(function (rel) {
        if (rel.leftTableId === tableId) { rel.mappings = (rel.mappings || []).filter(function (m) { return m.leftField !== fieldKey; }); rel.sync = (rel.sync || []).filter(function (m) { return m.leftField !== fieldKey; }); }
        if (rel.rightTableId === tableId) { rel.mappings = (rel.mappings || []).filter(function (m) { return m.rightField !== fieldKey; }); rel.sync = (rel.sync || []).filter(function (m) { return m.rightField !== fieldKey; }); }
        if (!(rel.mappings || []).length) { removedRel[rel.id] = 1; return false; }
        return true;
      });
      (S.ws.tables || []).forEach(function (t) { (t.fields || []).forEach(function (f) {
        if (f.type !== 'formula' || !f.formula) return;
        var frel = relationOf(f.formula.relationId); var ftarget = frel ? formulaTargetTable(t, frel) : null;
        if (removedRel[f.formula.relationId] || (ftarget && ftarget.id === tableId && f.formula.fieldId === fieldKey)) { f.type = 'text'; delete f.formula; }
      }); });
      S.ws.views = (S.ws.views || []).filter(function (v) {
        if (v.type === 'relation' && removedRel[v.relationId]) return false;
        if (removedRel[v.relationId]) v.relationId = '';
        return true;
      });
      if (!S.ws.views.length) S.ws.views.push({ id: uid('view'), name: '数据视图', tableId: tableId, type: 'grid' });
      if (!viewOf(S.activeViewId)) { S.activeViewId = S.ws.views[0].id; S.activeTableId = S.ws.views[0].tableId; }
      (S.ws.scenes || []).forEach(function (sc) { (sc.bindings || []).forEach(function (b) { if (b.tableId !== tableId) return; if (b.statusField === fieldKey) b.statusField = ''; if (b.labelField === fieldKey) b.labelField = fieldOf(table, 'name') ? 'name' : 'id'; if (Array.isArray(b.metricFields)) b.metricFields = b.metricFields.filter(function (k) { return k !== fieldKey; }); }); });
      return saveWorkspace(reason || '删除字段', false);
    };
    if (C.promptAction) C.promptAction('删除字段 · ' + (field.label || fieldKey), '删除字段会同时清理所有记录中的该列、关联映射/同步引用和 3D 绑定引用；是否继续？', { danger: true, submitLabel: '删除字段', onConfirm: function (x) { return run(x.reason); } }).then(function (r) { if (r) { toast('字段已删除'); renderAll(); } }).catch(function (e) { toast(errMsg(e), 'fail'); });
    else if (window.confirm('删除字段 ' + (field.label || fieldKey) + '？')) run('删除字段');
  }
  function deleteTwinTable(tableId) {
    if ((S.ws.tables || []).length <= 1) { toast('至少保留一张数据表', 'fail'); return; }
    var table = tableOf(tableId); if (!table) return;
    var run = function (reason) {
      var removedRel = {};
      S.ws.relations = (S.ws.relations || []).filter(function (rel) { if (rel.leftTableId === tableId || rel.rightTableId === tableId) { removedRel[rel.id] = 1; return false; } return true; });
      (S.ws.tables || []).forEach(function (t) { (t.fields || []).forEach(function (f) { if (f.type === 'formula' && f.formula && removedRel[f.formula.relationId]) { f.type = 'text'; delete f.formula; } }); });
      S.ws.views = (S.ws.views || []).filter(function (v) { if (v.tableId === tableId) return false; if (v.type === 'relation' && removedRel[v.relationId]) return false; if (removedRel[v.relationId]) v.relationId = ''; return true; });
      (S.ws.scenes || []).forEach(function (sc) { sc.bindings = (sc.bindings || []).filter(function (b) { return b.tableId !== tableId; }); });
      S.ws.tables = (S.ws.tables || []).filter(function (t) { return t.id !== tableId; });
      if (!S.ws.views.length) S.ws.views.push({ id: uid('view'), name: S.ws.tables[0].name + '视图', tableId: S.ws.tables[0].id, type: 'grid' });
      if (!viewOf(S.activeViewId)) { var nv = S.ws.views[0]; S.activeViewId = nv.id; S.activeTableId = nv.tableId; if (nv.sceneId) S.sceneId = nv.sceneId; }
      S.selectedRowId = ''; S.selectedObjectId = '';
      return saveWorkspace(reason || '删除数据表', false);
    };
    if (C.promptAction) C.promptAction('删除数据表 · ' + table.name, '删除数据表会同时删除其全部记录、引用它的表关系与视图配置及 3D 绑定；是否继续？', { danger: true, submitLabel: '删除数据表', onConfirm: function (x) { return run(x.reason); } }).then(function (r) { if (r) { toast('数据表已删除'); renderAll(); } }).catch(function (e) { toast(errMsg(e), 'fail'); });
    else if (window.confirm('删除数据表 ' + table.name + '？')) run('删除数据表');
  }
  function openColumnSettings(view, table) {
    var hidden = view.hiddenFields || [];
    var body = '<p class="a-muted">勾选要在当前视图显示的字段；取消勾选只隐藏列，不会删除任何数据。</p><div class="tw-check-grid tw-col-grid">' + (table.fields || []).map(function (f) { return '<label class="tw-check"><input type="checkbox" data-tw-col value="' + esc(f.key) + '"' + (hidden.indexOf(f.key) < 0 ? ' checked' : '') + '>' + esc(f.label || f.key) + '</label>'; }).join('') + '</div>';
    var footer = '<button type="button" class="a-btn" data-tw-cancel>取消</button><button type="button" class="a-btn a-btn-primary" data-tw-save-col>保存列设置</button>';
    openModal('视图列设置 · ' + view.name, body, footer, function (m) {
      m.q('[data-tw-cancel]').addEventListener('click', closeModal);
      m.q('[data-tw-save-col]').addEventListener('click', function () {
        var visible = m.qa('[data-tw-col]:checked').map(function (c) { return c.value; });
        view.hiddenFields = (table.fields || []).map(function (f) { return f.key; }).filter(function (k) { return visible.indexOf(k) < 0; });
        closeModal(); saveWorkspace('更新视图列显示', false).then(function () { toast('列显示已更新'); renderAll(); }).catch(function (e) { toast(errMsg(e), 'fail'); });
      });
    });
  }

  /* ---------------- event binding ---------------- */
  function bindShellEvents(canManage) {
    var root = ROOT;
    root.querySelectorAll('[data-tw-view]').forEach(function (b) { b.addEventListener('click', function (ev) { if (ev.target.closest('[data-tw-view-del]') || ev.target.closest('[data-tw-view-edit]')) return; var v = viewOf(b.getAttribute('data-tw-view')); if (!v) return; S.activeViewId = v.id; S.activeTableId = v.tableId; S.selectedRowId = ''; S.selectedObjectId = ''; if (v.sceneId) S.sceneId = v.sceneId; S.search = ''; S.sortField = v.sortField || ''; S.sortDir = v.sortDir === 'desc' ? 'desc' : 'asc'; renderAll(); }); b.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); b.click(); } }); });
    root.querySelectorAll('[data-tw-table-edit]').forEach(function (el) { el.addEventListener('click', function (ev) { ev.stopPropagation(); openEditTable(tableOf(el.getAttribute('data-tw-table-edit'))); }); el.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); openEditTable(tableOf(el.getAttribute('data-tw-table-edit'))); } }); });
    root.querySelectorAll('[data-tw-view-edit]').forEach(function (el) { el.addEventListener('click', function (ev) { ev.stopPropagation(); openEditView(viewOf(el.getAttribute('data-tw-view-edit'))); }); el.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); openEditView(viewOf(el.getAttribute('data-tw-view-edit'))); } }); });
    root.querySelectorAll('[data-tw-field-edit]').forEach(function (el) { el.addEventListener('click', function (ev) { ev.stopPropagation(); var tb = tableOf(el.getAttribute('data-table-id')); if (tb) openEditField(tb, fieldOf(tb, el.getAttribute('data-tw-field-edit'))); }); el.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); var tb = tableOf(el.getAttribute('data-table-id')); if (tb) openEditField(tb, fieldOf(tb, el.getAttribute('data-tw-field-edit'))); } }); });
    root.querySelectorAll('[data-tw-view-del]').forEach(function (el) { el.addEventListener('click', function (ev) { ev.stopPropagation(); deleteTwinView(el.getAttribute('data-tw-view-del')); }); el.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); deleteTwinView(el.getAttribute('data-tw-view-del')); } }); });
    root.querySelectorAll('[data-tw-rel-edit]').forEach(function (el) { el.addEventListener('click', function (ev) { ev.stopPropagation(); openEditRelation(relationOf(el.getAttribute('data-tw-rel-edit'))); }); el.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); openEditRelation(relationOf(el.getAttribute('data-tw-rel-edit'))); } }); });
    root.querySelectorAll('[data-tw-rel-del]').forEach(function (el) { el.addEventListener('click', function (ev) { ev.stopPropagation(); deleteTwinRelation(el.getAttribute('data-tw-rel-del')); }); el.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); deleteTwinRelation(el.getAttribute('data-tw-rel-del')); } }); });
    root.querySelectorAll('[data-tw-bind-del]').forEach(function (el) { el.addEventListener('click', function (ev) { ev.stopPropagation(); deleteTwinBinding(sceneOf(S.sceneId), el.getAttribute('data-tw-bind-del')); }); el.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); deleteTwinBinding(sceneOf(S.sceneId), el.getAttribute('data-tw-bind-del')); } }); });
    var importFile = root.querySelector('#tw-import-file'); if (importFile) importFile.addEventListener('change', function () { if (this.files && this.files[0]) importWorkspace(this.files[0]); this.value = ''; });
    root.querySelectorAll('[data-tw-table]').forEach(function (b) {
      b.addEventListener('click', function (ev) {
        if (ev.target.closest('[data-tw-add-field]')) { ev.stopPropagation(); openAddField(ev.target.closest('[data-tw-add-field]').getAttribute('data-tw-add-field')); return; }
        if (ev.target.closest('[data-tw-table-del]')) return;
        if (ev.target.closest('[data-tw-table-edit]')) return;
        var t = tableOf(b.getAttribute('data-tw-table')); if (!t) return; var vid = b.getAttribute('data-tw-open-view'); var v = viewOf(vid);
        if (v) { S.activeViewId = v.id; S.activeTableId = t.id; } else { var nv = { id: uid('view'), name: t.name + '视图', tableId: t.id, type: 'grid' }; S.ws.views.push(nv); S.activeViewId = nv.id; S.activeTableId = t.id; }
        S.selectedRowId = ''; S.search = ''; renderAll();
      });
    });
    root.querySelectorAll('[data-tw-rel]').forEach(function (b) { b.addEventListener('click', function (ev) { if (ev.target.closest('[data-tw-rel-del]') || ev.target.closest('[data-tw-rel-edit]')) return; var rel = relationOf(b.getAttribute('data-tw-rel')); if (!rel) return; var v = (S.ws.views || []).filter(function (vv) { return vv.type === 'relation' && vv.relationId === rel.id; })[0]; if (!v) { v = { id: uid('view'), name: rel.name + '联动视图', tableId: rel.leftTableId, type: 'relation', relationId: rel.id, filters: [], hiddenFields: [] }; S.ws.views.push(v); } S.activeViewId = v.id; S.activeTableId = v.tableId; S.selectedRowId = ''; renderAll(); }); b.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); b.click(); } }); });
    root.querySelectorAll('[data-tw-scene]').forEach(function (b) { b.addEventListener('click', function () { var sid = b.getAttribute('data-tw-scene'); S.sceneId = sid; var v = (S.ws.views || []).filter(function (vv) { return vv.type === 'twin3d' && vv.sceneId === sid; })[0]; if (!v) { v = { id: uid('view'), name: (sceneOf(sid) || {}).name || '3D 孪生联动', tableId: S.activeTableId || (S.ws.tables[0] && S.ws.tables[0].id), type: 'twin3d', sceneId: sid, filters: [], hiddenFields: [] }; S.ws.views.push(v); } S.activeViewId = v.id; S.activeTableId = v.tableId; S.selectedObjectId = ''; renderAll(); }); });
    root.querySelectorAll('[data-tw-create]').forEach(function (b) { b.addEventListener('click', function () { var t = b.getAttribute('data-tw-create'); if (t === 'table') openAddTable(); else if (t === 'relation') openAddRelation(); else if (t === 'view') openAddView(); }); });
    root.querySelectorAll('[data-tw-op]').forEach(function (b) {
      b.addEventListener('click', function () {
        var op = b.getAttribute('data-tw-op');
        if (op === 'link') { var v = viewOf(S.activeViewId); openLinkOperation({ relationId: v && v.relationId, sourceRowId: S.selectedRowId }); }
        else if (op === 'reload') reloadWorkspace('已刷新工作区');
        else if (op === 'export') exportWorkspace();
        else if (op === 'import') { var fi = root.querySelector('#tw-import-file'); if (fi) fi.click(); }
        else if (op === 'save') saveWorkspace('手动保存数据孪生工作区').then(function () { toast('工作区已保存'); }).catch(function (e) { toast(errMsg(e), 'fail'); });
        else if (op === 'add-row') addRow(S.activeTableId);
        else if (op === 'columns') { var cv = viewOf(S.activeViewId), ct = tableOf(S.activeTableId); if (cv && ct) openColumnSettings(cv, ct); }
        else if (op === 'filters') { var fv = viewOf(S.activeViewId), ft = tableOf(S.activeTableId); if (fv && ft) openFilters(fv, ft); }
        else if (op === 'mode-three') { if (S.gisMode !== 'three') { S.gisMode = 'three'; renderAll(); } }
        else if (op === 'mode-navara') { if (S.gisMode !== 'navara') { S.gisMode = 'navara'; renderAll(); } }
        else if (op === 'mode-moon') { if (S.gisMode !== 'moon') { S.gisMode = 'moon'; renderAll(); } }
        else if (op === 'toggle-labels') { S.showLabels = !S.showLabels; renderAll(); }
        else if (op === 'auto-bind') { var sd = sceneOf(S.sceneId); var tb = tableOf(S.activeTableId); autoBindTable(sd, tb); }
        else if (op === 'bind-object') openBindObject(sceneOf(S.sceneId));
        else if (op === 'reset-cam') { if (S.gisMode === 'navara' && S.navaraHandle) S.navaraHandle.reset(); else if (S.gisMode === 'moon' && S.moonHandle) { var mst = S.moonHandle.getState ? S.moonHandle.getState() : null; S.moonHandle.setLevel(mst ? mst.level : 'surface'); } else { S.camera = { rotX: 0.52, rotY: -0.62, zoom: 1, panX: 0, panY: 0 }; renderAll(); } }
        else if (op === 'zoom-in') { if (S.gisMode !== 'navara' && S.gisMode !== 'moon') { if (S.camera) S.camera.zoom = Math.min(4, (S.camera.zoom || 1) * 1.15); renderAll(); } }
        else if (op === 'zoom-out') { if (S.gisMode !== 'navara' && S.gisMode !== 'moon') { if (S.camera) S.camera.zoom = Math.max(0.35, (S.camera.zoom || 1) * 0.87); renderAll(); } }
      });
    });
    var sceneSel = root.querySelector('[data-tw-scene-select]'); if (sceneSel) sceneSel.addEventListener('change', function () { S.sceneId = sceneSel.value; var v = viewOf(S.activeViewId); if (v) { v.sceneId = S.sceneId; saveWorkspace('切换 3D 场景').catch(function (e) { toast(errMsg(e), 'fail'); }); } else renderAll(); });
    root.querySelectorAll('[data-tw-sort]').forEach(function (th) { th.addEventListener('click', function (ev) { if (ev.target.closest('[data-tw-field-del]') || ev.target.closest('[data-tw-field-edit]')) return; var k = th.getAttribute('data-tw-sort'); if (S.sortField === k) S.sortDir = S.sortDir === 'asc' ? 'desc' : 'asc'; else { S.sortField = k; S.sortDir = 'asc'; } var sv = viewOf(S.activeViewId); if (sv) { sv.sortField = S.sortField; sv.sortDir = S.sortDir; saveWorkspace('更新视图排序', false).then(function () { renderAll(); }).catch(function (e) { toast(errMsg(e), 'fail'); renderAll(); }); } else renderAll(); }); });
    root.querySelectorAll('[data-tw-table-del]').forEach(function (el) { el.addEventListener('click', function (ev) { ev.stopPropagation(); deleteTwinTable(el.getAttribute('data-tw-table-del')); }); el.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); deleteTwinTable(el.getAttribute('data-tw-table-del')); } }); });
    root.querySelectorAll('[data-tw-field-del]').forEach(function (el) { el.addEventListener('click', function (ev) { ev.stopPropagation(); deleteTwinField(el.getAttribute('data-table-id'), el.getAttribute('data-tw-field-del')); }); el.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); deleteTwinField(el.getAttribute('data-table-id'), el.getAttribute('data-tw-field-del')); } }); });
    root.querySelectorAll('[data-tw-select-row]').forEach(function (b) { b.addEventListener('click', function (ev) { ev.stopPropagation(); var rid = b.getAttribute('data-tw-select-row'); S.selectedRowId = rid; var sd = sceneOf(S.sceneId); var bind = sd ? (sd.bindings || []).filter(function (x) { return x.rowId === rid; })[0] : null; S.selectedObjectId = bind ? bind.objectId : '';
      if (S.gisMode === 'moon') {
        root.querySelectorAll('.tw-twin-row').forEach(function (row) { row.classList.toggle('is-selected', row.getAttribute('data-tw-select-row') === rid); });
        root.querySelectorAll('[data-tw-row]').forEach(function (tr) { tr.classList.toggle('is-selected', tr.getAttribute('data-tw-row') === rid); });
        if (S.moonHandle && S.moonHandle.selectObject) { var mapped = { a1: 'hab_core', a2: 'solar_1', a3: 'comm_tower', a4: 'rover_1', a5: 'cargo_1', a6: 'hab_green', a7: 'astronaut_1', a8: 'astronaut_2' }; if (mapped[rid]) S.moonHandle.selectObject(mapped[rid]); }
        return;
      }
      if (S.gisMode === 'navara') {
        root.querySelectorAll('.tw-twin-row').forEach(function (row) { row.classList.toggle('is-selected', row.getAttribute('data-tw-select-row') === rid); });
        root.querySelectorAll('[data-tw-row]').forEach(function (tr) { tr.classList.toggle('is-selected', tr.getAttribute('data-tw-row') === rid); });
        if (S.navaraHandle) { var table = tableOf(S.activeTableId); var row = table ? rowOf(table, rid) : null; var sites = siteRecords(); var site = null; if (row && row.lng !== undefined && row.lat !== undefined) site = row; else if (row && row.siteId) site = sites.filter(function (x) { return x.id === row.siteId; })[0]; else site = sites.filter(function (x) { return x.id === rid; })[0]; if (site) S.navaraHandle.focusSite(site); var msg = root.querySelector('#tw-navara-msg'); if (msg && site) { msg.hidden = false; msg.innerHTML = '已定位：' + esc(site.name || site.id) + ' · ' + esc(site.lng) + ', ' + esc(site.lat); } }
        return;
      }
      renderAll(); }); });
    root.querySelectorAll('[data-tw-row]').forEach(function (tr) { tr.addEventListener('click', function (ev) { if (ev.target.closest('input,select,textarea,button')) return; S.selectedRowId = tr.getAttribute('data-tw-row'); renderAll(); }); });
    root.querySelectorAll('[data-tw-card-row]').forEach(function (card) { card.addEventListener('click', function () { S.selectedRowId = card.getAttribute('data-tw-card-row'); renderAll(); }); });
    root.querySelectorAll('[data-tw-del-row]').forEach(function (b) { b.addEventListener('click', function (ev) { ev.stopPropagation(); deleteRow(b.getAttribute('data-table-id'), b.getAttribute('data-tw-del-row')); }); });
    root.querySelectorAll('[data-tw-dup-row]').forEach(function (b) { b.addEventListener('click', function (ev) { ev.stopPropagation(); duplicateRow(b.getAttribute('data-table-id'), b.getAttribute('data-tw-dup-row')); }); });
    root.querySelectorAll('[data-tw-link-row]').forEach(function (b) { b.addEventListener('click', function () { S.selectedRowId = b.getAttribute('data-tw-link-row'); S.activeTableId = b.getAttribute('data-table-id'); openLinkOperation({ relationId: b.getAttribute('data-rel-id'), sourceRowId: S.selectedRowId }); }); });
    root.querySelectorAll('[data-tw-bind-pick]').forEach(function (b) { b.addEventListener('click', function () { S.selectedObjectId = b.getAttribute('data-tw-bind-pick'); var sd = sceneOf(S.sceneId); var bind = sd ? (sd.bindings || []).filter(function (x) { return x.objectId === S.selectedObjectId; })[0] : null; if (bind) S.selectedRowId = bind.rowId; renderAll(); }); });
    root.querySelectorAll('[data-tw-search]').forEach(function (inp) { var t = null; inp.addEventListener('input', function () { clearTimeout(t); var val = inp.value; t = setTimeout(function () { S.search = val; var pos = inp.selectionStart; renderAll(); var next = ROOT.querySelector('[data-tw-search]'); if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch (e) {} } }, 220); }); });
    root.querySelectorAll('[data-tw-view-limit]').forEach(function (sel) { sel.addEventListener('change', function () { var v = viewOf(S.activeViewId); if (!v) return; v.limit = Number(sel.value) || 50; saveWorkspace('更新视图显示数量', false).then(function () { renderAll(); }).catch(function (e) { toast(errMsg(e), 'fail'); }); }); });
    bindCellEvents(root);
  }

  /* ---------------- entry ---------------- */
  function render(root, helpers) {
    C = helpers || {}; ROOT = root;
    if (!C.api) { root.innerHTML = '<div class="a-card a-empty">数据孪生工作台初始化失败：缺少 API 上下文。</div>'; return Promise.resolve(); }
    root.innerHTML = '<div class="tw-loading"><span class="tw-loader"></span><div><b>正在载入数据孪生工作区…</b><small>多维表格 · 多字段关系 · 3D 场景</small></div></div>';
    return C.api('/twin').then(function (r) {
      initState(r.workspace, r.updatedAt);
      renderAll();
    }).catch(function (e) {
      root.innerHTML = '<div class="a-card a-empty"><h2>无法加载数据孪生工作区</h2><p class="a-muted">' + esc(errMsg(e)) + '</p><button type="button" class="a-btn a-btn-primary" id="tw-retry">重新加载</button></div>';
      var b = root.querySelector('#tw-retry'); if (b) b.addEventListener('click', function () { render(root, helpers); });
    });
  }
  window.AdminTwin = { render: render, _state: function () { return S; } };
})();
