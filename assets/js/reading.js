/* ============================================================
   硅上微光 · reading.js
   文章卡片增强：
   - 书签：服务端用户配置 MG_PREFS.bookmarks（存文章 href 数组），aria-pressed + 视觉状态
   - 概览：默认两行，超出的可展开 / 收起（点击概览或「展开」按钮）
   - 分类：默认两个，其余收进「…」，悬停 title / 点击展开
   - /archive/ 锚点位于折叠的 details 内时自动展开并滚动到位
   无外部依赖；无 JS 时卡片仍可阅读（交互按钮默认 hidden）。
   ============================================================ */
(function () {
  'use strict';

  var root = document.documentElement;
  root.classList.add('mg-js');


  /* ---------- 界面文案（跟随站点语言切换） ---------- */
  var COPY = {
    zh: {
      bookmarkAdd: '收藏文章：{title}',
      bookmarkRemove: '取消收藏：{title}',
      expand: '展开',
      collapse: '收起',
      moreCats: '还有 {n} 个分类：{list}',
      moreCatsLabel: '展开其余分类',
      collapseCats: '收起分类'
    },
    en: {
      bookmarkAdd: 'Bookmark: {title}',
      bookmarkRemove: 'Remove bookmark: {title}',
      expand: 'Show more',
      collapse: 'Show less',
      moreCats: '{n} more categories: {list}',
      moreCatsLabel: 'Show remaining categories',
      collapseCats: 'Collapse categories'
    },
    ru: {
      bookmarkAdd: 'В закладки: {title}',
      bookmarkRemove: 'Убрать из закладок: {title}',
      expand: 'Показать ещё',
      collapse: 'Свернуть',
      moreCats: 'Ещё категорий: {n} — {list}',
      moreCatsLabel: 'Показать остальные категории',
      collapseCats: 'Свернуть категории'
    },
    vi: {
      bookmarkAdd: 'Lưu bài viết: {title}',
      bookmarkRemove: 'Bỏ lưu: {title}',
      expand: 'Xem thêm',
      collapse: 'Thu gọn',
      moreCats: 'Còn {n} danh mục: {list}',
      moreCatsLabel: 'Xem các danh mục còn lại',
      collapseCats: 'Thu gọn danh mục'
    },
    es: {
      bookmarkAdd: 'Guardar artículo: {title}',
      bookmarkRemove: 'Quitar de guardados: {title}',
      expand: 'Ver más',
      collapse: 'Ver menos',
      moreCats: '{n} categorías más: {list}',
      moreCatsLabel: 'Ver las categorías restantes',
      collapseCats: 'Contraer categorías'
    },
    pt: {
      bookmarkAdd: 'Salvar artigo: {title}',
      bookmarkRemove: 'Remover dos salvos: {title}',
      expand: 'Ver mais',
      collapse: 'Ver menos',
      moreCats: 'Mais {n} categorias: {list}',
      moreCatsLabel: 'Ver as categorias restantes',
      collapseCats: 'Recolher categorias'
    },
    fr: {
      bookmarkAdd: 'Enregistrer l’article : {title}',
      bookmarkRemove: 'Retirer des favoris : {title}',
      expand: 'Afficher plus',
      collapse: 'Réduire',
      moreCats: 'Autres catégories ({n}) : {list}',
      moreCatsLabel: 'Afficher les autres catégories',
      collapseCats: 'Réduire les catégories'
    },
    de: {
      bookmarkAdd: 'Artikel merken: {title}',
      bookmarkRemove: 'Nicht mehr merken: {title}',
      expand: 'Mehr anzeigen',
      collapse: 'Weniger anzeigen',
      moreCats: 'Weitere Kategorien ({n}): {list}',
      moreCatsLabel: 'Restliche Kategorien anzeigen',
      collapseCats: 'Kategorien einklappen'
    },
    ja: {
      bookmarkAdd: '記事を保存：{title}',
      bookmarkRemove: '保存を解除：{title}',
      expand: 'もっと見る',
      collapse: '折りたたむ',
      moreCats: '他のカテゴリ（{n}）：{list}',
      moreCatsLabel: '残りのカテゴリを表示',
      collapseCats: 'カテゴリを折りたたむ'
    },
    ko: {
      bookmarkAdd: '글 저장: {title}',
      bookmarkRemove: '저장 취소: {title}',
      expand: '더 보기',
      collapse: '접기',
      moreCats: '나머지 카테고리({n}): {list}',
      moreCatsLabel: '나머지 카테고리 보기',
      collapseCats: '카테고리 접기'
    }
  };

  function copy() {
    var lang = root.getAttribute('data-lang') || 'zh';
    return COPY[lang] || COPY.zh;
  }
  function fmt(tpl, data) {
    return String(tpl).replace(/\{(\w+)\}/g, function (m, k) {
      return data && data[k] != null ? data[k] : m;
    });
  }
  function all(sel, ctx) {
    return Array.prototype.slice.call((ctx || document).querySelectorAll(sel));
  }

  /* ============================================================
     1. 书签（mg-bookmarks）
     ============================================================ */
  function readBookmarks() {
    try {
      var prefs = window.MG_PREFS && window.MG_PREFS.get ? window.MG_PREFS.get() : {};
      var arr = prefs && Array.isArray(prefs.bookmarks) ? prefs.bookmarks : [];
      return arr.filter(function (v) { return typeof v === 'string' && v; });
    } catch (e) {
      return [];
    }
  }
  var bookmarks = [];

  function saveBookmarks() {
    try {
      if (window.MG_PREFS && window.MG_PREFS.set) window.MG_PREFS.set({ bookmarks: bookmarks.slice() });
    } catch (e) {}
  }
  function hasBookmark(key) { return bookmarks.indexOf(key) !== -1; }
  function setBookmark(key, on) {
    var i = bookmarks.indexOf(key);
    if (on && i === -1) bookmarks.push(key);
    else if (!on && i !== -1) bookmarks.splice(i, 1);
    saveBookmarks();
  }
  function paintBookmark(btn) {
    var key = btn.getAttribute('data-bookmark-key') || '';
    var title = btn.getAttribute('data-bookmark-title') || '';
    var on = hasBookmark(key);
    var label = fmt(on ? copy().bookmarkRemove : copy().bookmarkAdd, { title: title });
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
  }
  function refreshBookmarks() {
    all('[data-mg-bookmark]').forEach(paintBookmark);
  }

  /* ============================================================
     2. 概览两行 + 展开 / 收起
     ============================================================ */
  function toggleDesc(card) {
    if (!card) return;
    var btn = card.querySelector('[data-mg-desc-toggle]');
    if (!btn) return;
    var open = !card.classList.contains('is-desc-open');
    card.classList.toggle('is-desc-open', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.textContent = open ? copy().collapse : copy().expand;
    if (!open) {
      requestAnimationFrame(function () { updateDesc(card); });
    }
  }

  function updateDesc(card) {
    var desc = card.querySelector('[data-mg-desc]');
    var btn = card.querySelector('[data-mg-desc-toggle]');
    if (!desc || !btn) return;
    // 分页/筛选隐藏的卡片不参与截断测量，等重新显示后再计算，避免误把展开按钮隐藏。
    if (card.hidden || card.offsetParent === null) return;
    if (card.classList.contains('is-desc-open')) return;
    var display = '';
    try { display = window.getComputedStyle(desc).display; } catch (e) {}
    if (display === 'none') {
      card.classList.remove('is-desc-clamped');
      btn.hidden = true;
      return;
    }
    // 无 js 截断规则（.mg-js）已生效，此时比较真实高度即可
    var clamped = desc.scrollHeight > desc.clientHeight + 1;
    card.classList.toggle('is-desc-clamped', clamped);
    btn.hidden = !clamped;
    btn.setAttribute('aria-expanded', card.classList.contains('is-desc-open') ? 'true' : 'false');
    if (!btn.hidden) btn.textContent = copy().expand;
  }

  /* ============================================================
     3. 分类「…」展开 / 收起
     ============================================================ */
  function paintCats(card) {
    var btn = card.querySelector('[data-mg-cats-toggle]');
    var cats = card.querySelector('[data-mg-cats]');
    if (!btn || !cats) return;
    var open = cats.classList.contains('is-open');
    var n = btn.getAttribute('data-more-count') || '';
    var list = btn.getAttribute('data-more-list') || '';
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.textContent = open ? copy().collapseCats : '…';
    btn.setAttribute('aria-label', open ? copy().collapseCats : copy().moreCatsLabel);
    btn.setAttribute('title', open ? copy().collapseCats : fmt(copy().moreCats, { n: n, list: list }));
  }

  function toggleCats(card) {
    if (!card) return;
    var cats = card.querySelector('[data-mg-cats]');
    if (!cats) return;
    cats.classList.toggle('is-open');
    paintCats(card);
  }

  /* ============================================================
     4. 事件委托
     ============================================================ */
  document.addEventListener('click', function (e) {
    var target = e.target;
    if (!target || typeof target.closest !== 'function') return;

    var bookmark = target.closest('[data-mg-bookmark]');
    if (bookmark) {
      e.preventDefault();
      var key = bookmark.getAttribute('data-bookmark-key') || '';
      if (!key) return;
      var next = !hasBookmark(key);
      setBookmark(key, next);
      refreshBookmarks();
      try {
        document.dispatchEvent(new CustomEvent('mg:bookmark', { detail: { key: key, on: next } }));
      } catch (err) {}
      return;
    }

    var catsBtn = target.closest('[data-mg-cats-toggle]');
    if (catsBtn) {
      e.preventDefault();
      toggleCats(catsBtn.closest('[data-mg-card]'));
      return;
    }

    var descBtn = target.closest('[data-mg-desc-toggle]');
    if (descBtn) {
      e.preventDefault();
      toggleDesc(descBtn.closest('[data-mg-card]'));
      return;
    }

    var desc = target.closest('[data-mg-desc]');
    if (desc) {
      var card = desc.closest('[data-mg-card]');
      if (card && card.classList.contains('is-desc-clamped')) {
        var sel = '';
        try { sel = window.getSelection ? String(window.getSelection()) : ''; } catch (err2) {}
        if (sel) return; // 用户正在划选文字时不要触发展开
        e.preventDefault();
        toggleDesc(card);
      }
    }
  });

  /* ============================================================
     5. /archive/ 深链：目标在折叠的 details 里时先展开
     ============================================================ */
  function revealHashTarget() {
    var raw = location.hash ? location.hash.slice(1) : '';
    if (!raw) return;
    var el = null;
    try { el = document.getElementById(decodeURIComponent(raw)); } catch (e) { el = document.getElementById(raw); }
    if (!el) return;
    var node = el;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      if (node.tagName === 'DETAILS' && !node.open) node.open = true;
      node = node.parentElement;
    }
    if (el.tagName === 'DETAILS' || (el.closest && el.closest('details'))) {
      try { el.scrollIntoView({ block: 'start', behavior: 'auto' }); } catch (e) { el.scrollIntoView(); }
    }
  }
  window.addEventListener('hashchange', function () {
    requestAnimationFrame(revealHashTarget);
  });

  /* ============================================================
     6. 初始化 / 布局变化 / 语言切换
     ============================================================ */
  function refreshAllDesc() {
    all('[data-mg-card]').forEach(function (card) {
      if (!card.classList.contains('is-desc-open')) updateDesc(card);
    });
  }

  var raf = 0;
  function scheduleRefresh() {
    if (raf) return;
    raf = requestAnimationFrame(function () {
      raf = 0;
      refreshAllDesc();
    });
  }

  function relabel() {
    all('[data-mg-card]').forEach(function (card) {
      var b = card.querySelector('[data-mg-bookmark]');
      if (b) paintBookmark(b);
      var d = card.querySelector('[data-mg-desc-toggle]');
      if (d) d.textContent = card.classList.contains('is-desc-open') ? copy().collapse : copy().expand;
      paintCats(card);
    });
  }

  function init() {
    bookmarks = readBookmarks();
    all('[data-mg-bookmark]').forEach(function (b) { b.hidden = false; });
    refreshBookmarks();
    all('[data-mg-card]').forEach(function (card) {
      updateDesc(card);
      paintCats(card);
    });
    try { revealHashTarget(); } catch (e) {}
  }

  function startInit() {
    if (window.MG_PREFS && window.MG_PREFS.ready && window.MG_PREFS.ready.then) {
      window.MG_PREFS.ready.then(init, init);
    } else {
      init();
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startInit);
  } else {
    startInit();
  }

  // 切换语言后刷新书签/概览展开/分类“…”等按钮的本地化文案与 aria-label
  window.addEventListener('mg-lang', relabel);
  // 分页脚本切换显示项后重新判断当前可见卡片的描述截断状态
  document.addEventListener('mg:pager-change', scheduleRefresh);
  // 视口 / 栏宽变化后重新判断是否仍被截断
  window.addEventListener('resize', scheduleRefresh, { passive: true });
  if (typeof ResizeObserver !== 'undefined') {
    var ro = new ResizeObserver(scheduleRefresh);
    all('.post-list').forEach(function (list) { ro.observe(list); });
  }
  if (typeof MutationObserver !== 'undefined') {
    var listObserver = new MutationObserver(scheduleRefresh);
    all('.post-list').forEach(function (list) {
      listObserver.observe(list, { attributes: true, attributeFilter: ['class'] });
    });
    if (document.body) {
      var bodyObserver = new MutationObserver(scheduleRefresh);
      bodyObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
    var langObserver = new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        if (records[i].attributeName === 'data-lang') { relabel(); break; }
      }
    });
    langObserver.observe(root, { attributes: true, attributeFilter: ['data-lang'] });
  }
})();
