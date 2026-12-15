/* ============================================================
   硅上微光 · 前台数据分页
   - /archive/：按文章卡片分页，保留 天 → 主分类 分组
   - /categories/、/tags/、/series/：按分类/标签/系列块分页
   - /projects/：按项目卡片分页（兼容项目语言筛选）
   固定数据模块在右下角，页条数选择保存为默认；首页不启用。
   ============================================================ */
(function () {
  'use strict';

  var root = document.documentElement;
  var SIZE_KEY = 'mg_page_size_default';
  var PRESETS = [10, 20, 50, 100, 200, 500];
  var MIN_SIZE = 1;
  var MAX_SIZE = 10000;

  function t(key) {
    try {
      if (typeof window.mgT === 'function') return window.mgT(root.getAttribute('data-lang') || 'zh', key);
    } catch (e) {}
    return key;
  }
  function fmt(tpl, data) {
    return String(tpl || '').replace(/\{(\w+)\}/g, function (m, k) {
      return data && data[k] != null ? data[k] : m;
    });
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function all(sel, ctx) {
    return Array.prototype.slice.call((ctx || document).querySelectorAll(sel));
  }
  function normalizeSize(n) {
    n = Math.floor(Number(n));
    if (!isFinite(n) || n < 1) return 10;
    return Math.max(MIN_SIZE, Math.min(MAX_SIZE, n));
  }
  function readDefaultSize() {
    try {
      var n = Number(localStorage.getItem(SIZE_KEY));
      if (isFinite(n) && n >= MIN_SIZE && n <= MAX_SIZE) return Math.floor(n);
      var studio = Number(localStorage.getItem('studio_page_size_default'));
      if (isFinite(studio) && studio >= MIN_SIZE && studio <= MAX_SIZE) return Math.floor(studio);
    } catch (e) {}
    return 10;
  }
  function writeDefaultSize(n) {
    try { localStorage.setItem(SIZE_KEY, String(n)); } catch (e) {}
  }

  function detectConfig() {
    var archive = document.querySelector('.archive-v2');
    if (archive) {
      return {
        kind: 'archive',
        root: archive,
        scrollTarget: archive,
        items: all('.post-card', archive)
      };
    }
    var projects = document.querySelector('.project-grid-all');
    if (projects) {
      return {
        kind: 'projects',
        root: projects,
        scrollTarget: projects,
        items: all('.project-card', projects),
        filterBar: document.querySelector('[data-project-filters]')
      };
    }
    var ci = document.querySelector('.category-index');
    if (ci) {
      return {
        kind: 'cards',
        root: ci,
        scrollTarget: ci,
        items: all('.post-card', ci),
        groups: all('.category-block', ci)
      };
    }
    var tagCloud = document.querySelector('.tag-cloud');
    if (tagCloud) {
      var main = document.querySelector('#main') || document.body;
      var tagCards = all('.post-card', main);
      if (tagCards.length) {
        return {
          kind: 'cards',
          root: main,
          scrollTarget: tagCloud,
          items: tagCards,
          groups: all('.category-block', main)
        };
      }
    }
    return null;
  }

  var cfg = detectConfig();
  if (!cfg) return;

  cfg.items.forEach(function (item) {
    item.setAttribute('data-mg-pager-item', '');
  });
  if (cfg.kind === 'archive') {
    all('.archive-day', cfg.root).forEach(function (el) { el.setAttribute('data-mg-pager-group', ''); });
    all('.archive-cat', cfg.root).forEach(function (el) { el.setAttribute('data-mg-pager-group', ''); });
  }
  if (cfg.kind === 'cards' && cfg.groups) {
    cfg.groups.forEach(function (el) { el.setAttribute('data-mg-pager-group', ''); });
  }

  var page = 1;
  var pageSize = readDefaultSize();
  var dock, totalEl, pageInfoEl, sizeLabelEl, sizeToggleEl, sizeMenuEl;

  function buildDock() {
    dock = document.createElement('div');
    dock.className = 'mg-pager-dock';
    dock.setAttribute('role', 'region');
    dock.setAttribute('aria-label', t('pager.label'));

    var options = PRESETS.map(function (n) {
      return '<button type="button" class="mg-pager-size-option" role="option" data-pager-size="' + n + '">' +
        '<span>' + n + '</span><span class="mg-pager-check" aria-hidden="true">✓</span></button>';
    }).join('');
    options += '<button type="button" class="mg-pager-size-option" role="option" data-pager-size="custom">' +
      '<span>' + esc(t('pager.custom')) + '</span><span class="mg-pager-check" aria-hidden="true">✓</span></button>';

    dock.innerHTML =
      '<div class="mg-pager-head">' +
        '<span class="mg-pager-total"><span data-pager-i18n="pager.total">' + esc(t('pager.total')) + '</span> <b data-pager-total>0</b> <span data-pager-i18n="pager.items">' + esc(t('pager.items')) + '</span></span>' +
        '<div class="mg-pager-size">' +
          '<button type="button" class="mg-pager-size-toggle" data-pager-size-toggle aria-haspopup="listbox" aria-expanded="false">' +
            '<span data-pager-i18n="pager.perPage">' + esc(t('pager.perPage')) + '</span> <b data-pager-size-label>' + pageSize + '</b><span class="mg-pager-caret" aria-hidden="true">▾</span>' +
          '</button>' +
          '<div class="mg-pager-size-menu" data-pager-size-menu role="listbox" hidden>' +
            '<div class="mg-pager-size-head">' + esc(t('pager.menuHint')) + '</div>' +
            options +
            '<div class="mg-pager-custom" data-pager-custom hidden>' +
              '<input type="number" min="' + MIN_SIZE + '" max="' + MAX_SIZE + '" step="1" inputmode="numeric" data-pager-custom-input aria-label="' + esc(t('pager.customPlaceholder')) + '" placeholder="' + esc(t('pager.customPlaceholder')) + '">' +
              '<button type="button" data-pager-custom-apply>' + esc(t('pager.apply')) + '</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<span class="mg-pager-pageinfo" data-pager-pageinfo aria-live="polite"></span>' +
      '</div>' +
      '<div class="mg-pager-nav">' +
        '<button type="button" class="mg-pager-btn" data-pager-go-page="first" data-pager-i18n="pager.first">' + esc(t('pager.first')) + '</button>' +
        '<button type="button" class="mg-pager-btn" data-pager-go-page="prev" data-pager-i18n="pager.prev">' + esc(t('pager.prev')) + '</button>' +
        '<button type="button" class="mg-pager-btn" data-pager-go-page="next" data-pager-i18n="pager.next">' + esc(t('pager.next')) + '</button>' +
        '<button type="button" class="mg-pager-btn" data-pager-go-page="last" data-pager-i18n="pager.last">' + esc(t('pager.last')) + '</button>' +
        '<label class="mg-pager-jump"><span data-pager-i18n="pager.jump">' + esc(t('pager.jump')) + '</span>' +
          '<input type="number" min="1" step="1" inputmode="numeric" data-pager-jump-input aria-label="' + esc(t('pager.jump')) + '">' +
          '<button type="button" class="mg-pager-btn" data-pager-jump-go data-pager-i18n="pager.go">' + esc(t('pager.go')) + '</button>' +
        '</label>' +
      '</div>';

    document.body.appendChild(dock);
    document.body.classList.add('mg-has-pager');
    totalEl = dock.querySelector('[data-pager-total]');
    pageInfoEl = dock.querySelector('[data-pager-pageinfo]');
    sizeLabelEl = dock.querySelector('[data-pager-size-label]');
    sizeToggleEl = dock.querySelector('[data-pager-size-toggle]');
    sizeMenuEl = dock.querySelector('[data-pager-size-menu]');
  }

  function closeSizeMenu() {
    if (!sizeMenuEl) return;
    sizeMenuEl.hidden = true;
    sizeToggleEl.setAttribute('aria-expanded', 'false');
  }

  function paintSizeMenu(customOpen) {
    if (!sizeMenuEl) return;
    var customInPreset = PRESETS.indexOf(pageSize) >= 0;
    all('.mg-pager-size-option', sizeMenuEl).forEach(function (btn) {
      var v = btn.getAttribute('data-pager-size');
      var active = v === 'custom' ? !customInPreset : Number(v) === pageSize;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    var customRow = dock.querySelector('[data-pager-custom]');
    var customInput = dock.querySelector('[data-pager-custom-input]');
    if (customRow) customRow.hidden = !(customOpen || !customInPreset);
    if (customInput && customInput !== document.activeElement) customInput.value = customInPreset ? '' : String(pageSize);
  }

  function openSizeMenu() {
    paintSizeMenu(false);
    sizeMenuEl.hidden = false;
    sizeToggleEl.setAttribute('aria-expanded', 'true');
  }

  function getPool() {
    if (cfg.kind === 'projects') {
      return cfg.items.filter(function (item) { return item.style.display !== 'none'; });
    }
    return cfg.items.slice();
  }

  var state = { total: 0, pages: 1 };

  function paintArchiveGroups() {
    if (cfg.kind !== 'archive') return;
    all('.archive-day', cfg.root).forEach(function (day) {
      var cards = all('.post-card', day);
      var cats = all('.archive-cat', day);
      cats.forEach(function (cat) {
        var catCards = all('.post-card', cat);
        var catVisible = catCards.filter(function (c) { return !c.hidden; }).length;
        cat.hidden = catVisible === 0;
        var countEl = cat.querySelector('.archive-cat-name .count');
        if (countEl) {
          if (!cat.hasAttribute('data-mg-total-count')) cat.setAttribute('data-mg-total-count', String(catCards.length));
          var totalCat = Number(cat.getAttribute('data-mg-total-count')) || catCards.length;
          countEl.textContent = catVisible === totalCat ? String(totalCat) : (catVisible + ' / ' + totalCat);
        }
      });
      var visible = cards.filter(function (c) { return !c.hidden; }).length;
      day.hidden = visible === 0;
      var dayCount = day.querySelector('.archive-day-count');
      if (dayCount) {
        if (!day.hasAttribute('data-mg-total-count')) day.setAttribute('data-mg-total-count', String(cards.length));
        var totalDay = Number(day.getAttribute('data-mg-total-count')) || cards.length;
        dayCount.textContent = visible === totalDay ? (totalDay + ' 篇') : (visible + ' / ' + totalDay + ' 篇');
      }
      var dayCats = day.querySelector('.archive-day-cats');
      if (dayCats) {
        if (!day.hasAttribute('data-mg-total-cats')) day.setAttribute('data-mg-total-cats', String(cats.length));
        var totalCats = Number(day.getAttribute('data-mg-total-cats')) || cats.length;
        var visibleCats = cats.filter(function (c) { return !c.hidden; }).length;
        dayCats.textContent = visibleCats === totalCats ? (totalCats + ' 个分类') : (visibleCats + ' / ' + totalCats + ' 个分类');
      }
    });
  }

  function paintCardGroups() {
    if (cfg.kind !== 'cards') return;
    (cfg.groups || []).forEach(function (block) {
      var cards = all('.post-card', block);
      var visible = cards.filter(function (c) { return !c.hidden; }).length;
      block.hidden = visible === 0;
      var countEl = block.querySelector('.category-name .count');
      if (countEl) {
        if (!block.hasAttribute('data-mg-total-count')) block.setAttribute('data-mg-total-count', String(cards.length));
        var totalCount = Number(block.getAttribute('data-mg-total-count')) || cards.length;
        countEl.textContent = visible === totalCount ? String(totalCount) : (visible + ' / ' + totalCount);
      }
    });
  }

  function paint() {
    var total = state.total;
    var pages = state.pages;
    if (totalEl) totalEl.textContent = String(total);
    if (sizeLabelEl) sizeLabelEl.textContent = String(pageSize);
    if (pageInfoEl) pageInfoEl.textContent = fmt(t('pager.pageInfo'), { p: page, n: pages });
    if (sizeToggleEl) sizeToggleEl.setAttribute('aria-label', t('pager.perPage') + ' ' + pageSize);

    var first = dock.querySelector('[data-pager-go-page="first"]');
    var prev = dock.querySelector('[data-pager-go-page="prev"]');
    var next = dock.querySelector('[data-pager-go-page="next"]');
    var last = dock.querySelector('[data-pager-go-page="last"]');
    if (first) first.disabled = page <= 1;
    if (prev) prev.disabled = page <= 1;
    if (next) next.disabled = page >= pages;
    if (last) last.disabled = page >= pages;

    var jump = dock.querySelector('[data-pager-jump-input]');
    if (jump) {
      jump.max = String(pages);
      if (document.activeElement !== jump) jump.value = String(page);
    }
    paintSizeMenu(false);
  }

  function apply() {
    var pool = getPool();
    state.total = pool.length;
    state.pages = Math.max(1, Math.ceil(pool.length / pageSize));
    page = Math.max(1, Math.min(state.pages, page));
    var start = (page - 1) * pageSize;
    var end = start + pageSize;

    if (cfg.kind === 'projects') {
      cfg.items.forEach(function (item) { item.hidden = true; });
      pool.slice(start, end).forEach(function (item) { item.hidden = false; });
    } else {
      cfg.items.forEach(function (item, i) { item.hidden = !(i >= start && i < end); });
    }
    paintArchiveGroups();
    paintCardGroups();
    paint();
    try { document.dispatchEvent(new CustomEvent('mg:pager-change')); } catch (e) {}
  }

  function scrollTop() {
    var target = cfg.scrollTarget || cfg.root;
    if (!target) return;
    var top = target.getBoundingClientRect().top + (window.pageYOffset || 0) - 12;
    try { window.scrollTo({ top: Math.max(0, top), behavior: 'auto' }); } catch (e) { window.scrollTo(0, Math.max(0, top)); }
  }

  function goPage(n, shouldScroll) {
    var nextPage = Math.max(1, Math.min(state.pages, Math.floor(Number(n)) || 1));
    if (nextPage === page && !shouldScroll) return;
    page = nextPage;
    apply();
    if (shouldScroll) scrollTop();
  }

  function setPageSize(n) {
    var next = normalizeSize(n);
    if (next === pageSize) return;
    pageSize = next;
    writeDefaultSize(pageSize);
    page = 1;
    apply();
    scrollTop();
  }

  function handleJump() {
    var input = dock.querySelector('[data-pager-jump-input]');
    if (!input) return;
    var n = Math.floor(Number(input.value));
    if (!isFinite(n) || n < 1) { input.value = String(page); return; }
    goPage(n, true);
  }

  function targetForHash(hash) {
    if (!hash || hash === '#') return null;
    var id = hash.slice(1);
    try { id = decodeURIComponent(id); } catch (e) {}
    var el = document.getElementById(id);
    if (!el) return null;
    if (cfg.kind === 'archive') {
      var card = el.classList.contains('post-card') ? el : el.querySelector('.post-card');
      if (!card) return null;
      var idx = cfg.items.indexOf(card);
      return idx >= 0 ? { el: el, idx: idx } : null;
    }
    if (cfg.kind === 'cards') {
      var c = el.classList.contains('post-card') ? el : el.querySelector('.post-card');
      if (!c) return null;
      var i = cfg.items.indexOf(c);
      return i >= 0 ? { el: el, idx: i } : null;
    }
    return null;
  }

  function revealHashTarget(shouldScroll) {
    var target = targetForHash(location.hash);
    if (!target) return;
    var targetPage = Math.floor(target.idx / pageSize) + 1;
    if (target.el.tagName === 'DETAILS') target.el.open = true;
    if (targetPage !== page) {
      page = targetPage;
      apply();
    }
    if (shouldScroll) {
      setTimeout(function () {
        try { target.el.scrollIntoView({ block: 'start', behavior: 'auto' }); } catch (e) { target.el.scrollIntoView(); }
      }, 60);
    }
  }

  function updateDockHeight() {
    if (!dock) return;
    var h = Math.ceil(dock.getBoundingClientRect().height || 0);
    root.style.setProperty('--mg-pager-h', h + 'px');
  }

  function relabel() {
    if (!dock) return;
    dock.setAttribute('aria-label', t('pager.label'));
    all('[data-pager-i18n]', dock).forEach(function (el) {
      el.textContent = t(el.getAttribute('data-pager-i18n'));
    });
    var head = dock.querySelector('.mg-pager-size-head');
    if (head) head.textContent = t('pager.menuHint');
    var customInput = dock.querySelector('[data-pager-custom-input]');
    if (customInput) {
      customInput.setAttribute('aria-label', t('pager.customPlaceholder'));
      customInput.setAttribute('placeholder', t('pager.customPlaceholder'));
    }
    var customBtn = dock.querySelector('[data-pager-custom-apply]');
    if (customBtn) customBtn.textContent = t('pager.apply');
    var customOption = dock.querySelector('[data-pager-size="custom"] span:first-child');
    if (customOption) customOption.textContent = t('pager.custom');
    var jump = dock.querySelector('[data-pager-jump-input]');
    if (jump) jump.setAttribute('aria-label', t('pager.jump'));
    paint();
  }

  function bind() {
    /* Dock 内的点击不向上冒泡：刷新/分页时不会关闭已打开的侧栏菜单。 */
    dock.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!e.target || !e.target.closest || !e.target.closest('.mg-pager-size')) closeSizeMenu();
    });

    var toggle = dock.querySelector('[data-pager-size-toggle]');
    if (toggle) {
      toggle.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (sizeMenuEl.hidden) openSizeMenu(); else closeSizeMenu();
      });
    }
    all('.mg-pager-size-option', dock).forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var value = btn.getAttribute('data-pager-size');
        if (value === 'custom') {
          paintSizeMenu(true);
          var input = dock.querySelector('[data-pager-custom-input]');
          if (input) { input.focus(); input.select && input.select(); }
          return;
        }
        setPageSize(Number(value));
        closeSizeMenu();
      });
    });
    var customApply = dock.querySelector('[data-pager-custom-apply]');
    if (customApply) {
      customApply.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var input = dock.querySelector('[data-pager-custom-input]');
        if (!input) return;
        var n = normalizeSize(input.value);
        input.value = String(n);
        setPageSize(n);
        closeSizeMenu();
      });
    }
    var customInput = dock.querySelector('[data-pager-custom-input]');
    if (customInput) {
      customInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (customApply) customApply.click();
        }
      });
    }
    all('[data-pager-go-page]', dock).forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var action = btn.getAttribute('data-pager-go-page');
        if (action === 'first') goPage(1, true);
        else if (action === 'prev') goPage(page - 1, true);
        else if (action === 'next') goPage(page + 1, true);
        else if (action === 'last') goPage(state.pages, true);
      });
    });
    var jumpGo = dock.querySelector('[data-pager-jump-go]');
    if (jumpGo) {
      jumpGo.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        handleJump();
      });
    }
    var jumpInput = dock.querySelector('[data-pager-jump-input]');
    if (jumpInput) {
      jumpInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleJump();
        }
      });
    }
  }

  function init() {
    buildDock();
    bind();
    apply();
    updateDockHeight();
    if (typeof ResizeObserver !== 'undefined') {
      var ro = new ResizeObserver(function () { updateDockHeight(); });
      ro.observe(dock);
    }
    window.addEventListener('resize', updateDockHeight, { passive: true });

    if (cfg.kind === 'projects' && cfg.filterBar) {
      cfg.filterBar.addEventListener('click', function () {
        setTimeout(function () {
          page = 1;
          apply();
          updateDockHeight();
        }, 0);
      });
    }

    document.addEventListener('click', function (e) {
      if (!e.target || !e.target.closest || !e.target.closest('.mg-pager-size')) closeSizeMenu();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeSizeMenu();
    });
    window.addEventListener('mg-lang', function () {
      relabel();
      updateDockHeight();
    });

    /* 年份/标签/分类锚点：目标可能在其它页，先切页再滚到目标。 */
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
      if (!a) return;
      var href = a.getAttribute('href');
      var target = targetForHash(href);
      if (!target) return;
      e.preventDefault();
      var targetPage = Math.floor(target.idx / pageSize) + 1;
      if (target.el.tagName === 'DETAILS') target.el.open = true;
      if (targetPage !== page) {
        page = targetPage;
        apply();
      }
      try { history.replaceState(null, '', href); } catch (err) { location.hash = href; }
      setTimeout(function () {
        try { target.el.scrollIntoView({ block: 'start', behavior: 'auto' }); } catch (err2) { target.el.scrollIntoView(); }
      }, 60);
    });
    window.addEventListener('hashchange', function () {
      setTimeout(function () { revealHashTarget(true); }, 60);
    });
    setTimeout(function () { revealHashTarget(true); }, 120);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
