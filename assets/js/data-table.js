/* 数据表增强：为文章中的 .tm-data-table 提供客户端搜索、列排序和无障碍状态。
   静态 HTML 表格是唯一数据源，因此无 JavaScript 时仍可正常阅读，编辑端也保存同一份单元格内容。 */
(function () {
  'use strict';
  function enhance(root) {
    var scope = root && root.querySelectorAll ? root : document;
    var tables = [];
    if (scope.matches && scope.matches('.tm-data-table')) tables.push(scope);
    Array.prototype.forEach.call(scope.querySelectorAll ? scope.querySelectorAll('.tm-data-table') : [], function (box) { tables.push(box); });
    tables.forEach(function (box) {
      if (box.dataset.dtReady === '1') return;
      var table = box.querySelector('table'); if (!table) return;
      var head = table.tHead && table.tHead.rows[0]; var body = table.tBodies && table.tBodies[0];
      if (!head || !body) return;
      box.dataset.dtReady = '1';
      var ths = Array.prototype.slice.call(head.cells);
      var toolbar = document.createElement('div'); toolbar.className = 'tm-dt-tools';
      var search = document.createElement('input'); search.type = 'search'; search.className = 'tm-dt-search';
      search.placeholder = '搜索表格…'; search.setAttribute('aria-label', '搜索数据表');
      var status = document.createElement('span'); status.className = 'tm-dt-status'; status.setAttribute('aria-live', 'polite');
      var exportBtn = document.createElement('button'); exportBtn.type = 'button'; exportBtn.className = 'tm-dt-export'; exportBtn.textContent = '导出 CSV'; exportBtn.title = '导出完整数据表为 CSV';
      toolbar.appendChild(search); toolbar.appendChild(status); toolbar.appendChild(exportBtn);
      box.insertBefore(toolbar, table);
      function allRows() { return Array.prototype.slice.call(body.rows); }
      function filterRows() {
        var q = String(search.value || '').trim().toLowerCase();
        var rows = allRows(); var shown = 0;
        rows.forEach(function (tr) { var hit = !q || String(tr.textContent || '').toLowerCase().indexOf(q) >= 0; tr.hidden = !hit; if (hit) shown++; });
        status.textContent = '显示 ' + shown + ' / ' + rows.length + ' 行' + (q ? ' · 匹配“' + search.value.trim() + '”' : '');
      }
      function sortBy(th, idx) {
        var dir = th.getAttribute('data-sort-dir') === 'asc' ? 'desc' : 'asc';
        ths.forEach(function (h) { h.removeAttribute('data-sort-dir'); h.removeAttribute('aria-sort'); });
        th.setAttribute('data-sort-dir', dir); th.setAttribute('aria-sort', dir === 'asc' ? 'ascending' : 'descending');
        var rows = allRows();
        rows.sort(function (a, b) {
          var av = String((a.cells[idx] && a.cells[idx].textContent) || '').trim();
          var bv = String((b.cells[idx] && b.cells[idx].textContent) || '').trim();
          var an = av === '' ? NaN : Number(av.replace(/[,，\s]/g, ''));
          var bn = bv === '' ? NaN : Number(bv.replace(/[,，\s]/g, ''));
          var cmp;
          if (isFinite(an) && isFinite(bn)) cmp = an - bn;
          else cmp = av.localeCompare(bv, 'zh-CN', { numeric: true, sensitivity: 'base' });
          return dir === 'asc' ? cmp : -cmp;
        });
        rows.forEach(function (r) { body.appendChild(r); });
        filterRows();
      }
      ths.forEach(function (th, idx) {
        th.classList.add('dt-sortable'); th.tabIndex = 0; th.title = '点击排序';
        th.addEventListener('click', function () { sortBy(th, idx); });
        th.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sortBy(th, idx); } });
      });
      search.addEventListener('input', filterRows);
      exportBtn.addEventListener('click', function () {
        function csvCell(v) { var s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s.replace(/^\s+/, ''))) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
        var out = [];
        var headRow = Array.prototype.map.call(head.cells, function (c) { return csvCell(c.textContent); }).join(',');
        out.push(headRow);
        allRows().forEach(function (tr) { out.push(Array.prototype.map.call(tr.cells, function (c) { return csvCell(c.textContent); }).join(',')); });
        var blob = new Blob(['\ufeff' + out.join('\r\n')], { type: 'text/csv;charset=utf-8' });
        var url = URL.createObjectURL(blob); var a = document.createElement('a'); a.href = url; a.download = 'data-table.csv';
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 1500);
      });
      filterRows();
    });
  }
  window.StudioDataTable = { enhance: enhance };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { enhance(document.querySelector('.post-content') || document.body); });
  else enhance(document.querySelector('.post-content') || document.body);
})();
