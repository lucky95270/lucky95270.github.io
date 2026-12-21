/* 数据表增强：为文章中的 .tm-data-table 提供客户端搜索、列排序和无障碍状态。
   静态 HTML 表格是唯一数据源，因此无 JavaScript 时仍可正常阅读，编辑端也保存同一份单元格内容。 */
(function () {
  'use strict';
  var LABELS = {
    zh: { searchPlaceholder: '搜索表格…', searchLabel: '搜索数据表', export: '导出 CSV', exportTitle: '导出完整数据表为 CSV', status: '显示 {shown} / {total} 行', match: ' · 匹配“{q}”', sortHint: '点击排序' },
    en: { searchPlaceholder: 'Search table…', searchLabel: 'Search data table', export: 'Export CSV', exportTitle: 'Export full table as CSV', status: 'Showing {shown} / {total} rows', match: ' · matching “{q}”', sortHint: 'Click to sort' },
    ru: { searchPlaceholder: 'Поиск по таблице…', searchLabel: 'Поиск по таблице', export: 'Экспорт CSV', exportTitle: 'Экспортировать таблицу в CSV', status: 'Показано {shown} / {total} строк', match: ' · соответствует «{q}»', sortHint: 'Нажмите для сортировки' },
    vi: { searchPlaceholder: 'Tìm trong bảng…', searchLabel: 'Tìm bảng dữ liệu', export: 'Xuất CSV', exportTitle: 'Xuất toàn bộ bảng ra CSV', status: 'Hiển thị {shown} / {total} hàng', match: ' · khớp “{q}”', sortHint: 'Nhấn để sắp xếp' },
    es: { searchPlaceholder: 'Buscar en la tabla…', searchLabel: 'Buscar tabla', export: 'Exportar CSV', exportTitle: 'Exportar tabla completa a CSV', status: 'Mostrando {shown} / {total} filas', match: ' · coincide con “{q}”', sortHint: 'Clic para ordenar' },
    pt: { searchPlaceholder: 'Pesquisar na tabela…', searchLabel: 'Pesquisar tabela', export: 'Exportar CSV', exportTitle: 'Exportar tabela completa para CSV', status: 'Exibindo {shown} / {total} linhas', match: ' · corresponde a “{q}”', sortHint: 'Clique para ordenar' },
    fr: { searchPlaceholder: 'Rechercher dans le tableau…', searchLabel: 'Rechercher le tableau', export: 'Exporter CSV', exportTitle: 'Exporter tout le tableau en CSV', status: 'Affichage {shown} / {total} lignes', match: ' · correspond à « {q} »', sortHint: 'Cliquer pour trier' },
    de: { searchPlaceholder: 'Tabelle durchsuchen…', searchLabel: 'Tabelle durchsuchen', export: 'CSV exportieren', exportTitle: 'Gesamte Tabelle als CSV exportieren', status: 'Zeige {shown} / {total} Zeilen', match: ' · Treffer für „{q}“', sortHint: 'Klicken zum Sortieren' },
    ja: { searchPlaceholder: 'テーブルを検索…', searchLabel: 'テーブルを検索', export: 'CSV エクスポート', exportTitle: 'テーブル全体を CSV でエクスポート', status: '{shown} / {total} 行を表示', match: ' · 「{q}」に一致', sortHint: 'クリックで並び替え' },
    ko: { searchPlaceholder: '표 검색…', searchLabel: '표 검색', export: 'CSV 내보내기', exportTitle: '전체 표를 CSV로 내보내기', status: '{shown} / {total}행 표시', match: ' · “{q}” 일치', sortHint: '클릭하여 정렬' }
  };
  var LOCALES = { zh: 'zh-CN', en: 'en', ru: 'ru', vi: 'vi', es: 'es', pt: 'pt', fr: 'fr', de: 'de', ja: 'ja', ko: 'ko' };
  function currentLang() {
    var root = document.documentElement;
    var raw = (root.getAttribute('data-lang') || root.lang || 'zh').toLowerCase();
    return raw.split('-')[0];
  }
  function labels() { return LABELS[currentLang()] || LABELS.en; }
  function fill(tpl, shown, total, q) {
    return String(tpl).replace('{shown}', String(shown)).replace('{total}', String(total)).replace('{q}', q || '');
  }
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
      var status = document.createElement('span'); status.className = 'tm-dt-status'; status.setAttribute('aria-live', 'polite');
      var exportBtn = document.createElement('button'); exportBtn.type = 'button'; exportBtn.className = 'tm-dt-export';
      toolbar.appendChild(search); toolbar.appendChild(status); toolbar.appendChild(exportBtn);
      box.insertBefore(toolbar, table);
      function applyLabels() {
        var l = labels();
        search.placeholder = l.searchPlaceholder;
        search.setAttribute('aria-label', l.searchLabel);
        exportBtn.textContent = l.export;
        exportBtn.title = l.exportTitle;
        ths.forEach(function (th) { th.title = l.sortHint; });
        filterRows();
      }
      function allRows() { return Array.prototype.slice.call(body.rows); }
      function filterRows() {
        var l = labels();
        var q = String(search.value || '').trim().toLowerCase();
        var rows = allRows(); var shown = 0;
        rows.forEach(function (tr) { var hit = !q || String(tr.textContent || '').toLowerCase().indexOf(q) >= 0; tr.hidden = !hit; if (hit) shown++; });
        status.textContent = fill(l.status, shown, rows.length, '') + (q ? fill(l.match, shown, rows.length, search.value.trim()) : '');
      }
      function sortBy(th, idx) {
        var dir = th.getAttribute('data-sort-dir') === 'asc' ? 'desc' : 'asc';
        ths.forEach(function (h) { h.removeAttribute('data-sort-dir'); h.removeAttribute('aria-sort'); });
        th.setAttribute('data-sort-dir', dir); th.setAttribute('aria-sort', dir === 'asc' ? 'ascending' : 'descending');
        var rows = allRows();
        var locale = LOCALES[currentLang()] || 'en';
        rows.sort(function (a, b) {
          var av = String((a.cells[idx] && a.cells[idx].textContent) || '').trim();
          var bv = String((b.cells[idx] && b.cells[idx].textContent) || '').trim();
          var an = av === '' ? NaN : Number(av.replace(/[,，\s]/g, ''));
          var bn = bv === '' ? NaN : Number(bv.replace(/[,，\s]/g, ''));
          var cmp;
          if (isFinite(an) && isFinite(bn)) cmp = an - bn;
          else cmp = av.localeCompare(bv, locale, { numeric: true, sensitivity: 'base' });
          return dir === 'asc' ? cmp : -cmp;
        });
        rows.forEach(function (r) { body.appendChild(r); });
        filterRows();
      }
      ths.forEach(function (th, idx) {
        th.classList.add('dt-sortable'); th.tabIndex = 0;
        th.addEventListener('click', function () { sortBy(th, idx); });
        th.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sortBy(th, idx); } });
      });
      search.addEventListener('input', filterRows);
      window.addEventListener('mg-lang', applyLabels);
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
      applyLabels();
    });
  }
  window.StudioDataTable = { enhance: enhance };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { enhance(document.querySelector('.post-content') || document.body); });
  else enhance(document.querySelector('.post-content') || document.body);
})();
