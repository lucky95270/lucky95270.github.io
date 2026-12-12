/* ============================================================
   微光集 · main.js
   主题切换 / 阅读进度 / 代码复制 / 搜索浮层 / 目录高亮 / 返回顶部
   无第三方依赖，全部渐进增强。
   ============================================================ */
(function () {
  'use strict';

  var root = document.documentElement;
  var reduceMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function scrollBehavior() {
    return reduceMotion ? 'auto' : 'smooth';
  }

  /* ---------- 1. 主题切换 ---------- */
  var THEME_KEY = 'blog-theme';
  var mediaDark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var themeToggle = document.getElementById('theme-toggle');

  function readStoredTheme() {
    try {
      var value = window.localStorage.getItem(THEME_KEY);
      return value === 'light' || value === 'dark' ? value : null;
    } catch (e) {
      return null;
    }
  }

  function applyTheme(theme, persist) {
    root.setAttribute('data-theme', theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#0d1117' : '#ffffff');
    }
    if (themeToggle) {
      var toDark = theme !== 'dark';
      themeToggle.setAttribute('aria-label', toDark ? '切换到深色模式' : '切换到浅色模式');
      themeToggle.setAttribute('title', toDark ? '切换到深色模式' : '切换到浅色模式');
      themeToggle.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
    }
    if (persist) {
      try {
        window.localStorage.setItem(THEME_KEY, theme);
      } catch (e) {
        /* 隐私模式下不可写，忽略 */
      }
    }
  }

  if (themeToggle) {
    var current = root.getAttribute('data-theme');
    applyTheme(current === 'dark' ? 'dark' : 'light', false);

    themeToggle.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next, true);
    });

    if (mediaDark && mediaDark.addEventListener) {
      mediaDark.addEventListener('change', function (event) {
        if (!readStoredTheme()) {
          applyTheme(event.matches ? 'dark' : 'light', false);
        }
      });
    }
  }

  /* ---------- 2. 移动端菜单 ---------- */
  var menuToggle = document.getElementById('menu-toggle');
  var siteNav = document.getElementById('site-nav');

  function closeMenu() {
    document.body.classList.remove('nav-open');
    if (menuToggle) {
      menuToggle.setAttribute('aria-expanded', 'false');
      menuToggle.setAttribute('aria-label', '打开菜单');
    }
  }

  if (menuToggle && siteNav) {
    menuToggle.addEventListener('click', function () {
      var open = document.body.classList.toggle('nav-open');
      menuToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      menuToggle.setAttribute('aria-label', open ? '关闭菜单' : '打开菜单');
    });

    siteNav.addEventListener('click', function (event) {
      if (event.target.closest && event.target.closest('a')) {
        closeMenu();
      }
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        closeMenu();
      }
    });
  }

  /* ---------- 3. 页头阴影 + 返回顶部 + 阅读进度 ---------- */
  var header = document.getElementById('site-header');
  var toTop = document.getElementById('to-top');
  var progress = document.getElementById('reading-progress');
  var article = document.querySelector('.post-content');
  var ticking = false;

  function onScrollFrame() {
    ticking = false;
    var y = window.scrollY || window.pageYOffset || 0;

    if (header) {
      header.classList.toggle('is-scrolled', y > 8);
    }

    if (toTop) {
      toTop.hidden = y < 600;
    }

    if (progress && article) {
      var rect = article.getBoundingClientRect();
      var articleTop = rect.top + y;
      var articleHeight = article.offsetHeight;
      var viewport = window.innerHeight;
      var scrolled = y - articleTop + viewport * 0.35;
      var ratio = articleHeight > 0 ? scrolled / (articleHeight + viewport * 0.35) : 0;
      ratio = Math.min(1, Math.max(0, ratio));
      progress.style.width = (ratio * 100).toFixed(2) + '%';
      progress.hidden = false;
    }
  }

  function requestScrollFrame() {
    if (!ticking) {
      ticking = true;
      window.requestAnimationFrame(onScrollFrame);
    }
  }

  window.addEventListener('scroll', requestScrollFrame, { passive: true });
  window.addEventListener('resize', requestScrollFrame, { passive: true });
  onScrollFrame();

  if (toTop) {
    toTop.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: scrollBehavior() });
      var brand = document.querySelector('.brand');
      if (brand) {
        brand.focus({ preventScroll: true });
      }
    });
  }

  /* ---------- 4. 代码复制按钮 ---------- */
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand('copy') ? resolve() : reject(new Error('copy failed'));
      } catch (error) {
        reject(error);
      } finally {
        document.body.removeChild(area);
      }
    });
  }

  document.querySelectorAll('.prose pre').forEach(function (pre) {
    if (pre.closest('.search')) {
      return;
    }
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'copy-btn';
    button.textContent = '复制';
    button.setAttribute('aria-label', '复制这段代码');

    button.addEventListener('click', function () {
      var code = pre.querySelector('code');
      var text = (code || pre).textContent;
      copyText(text).then(
        function () {
          button.textContent = '已复制';
          button.classList.add('is-copied');
          window.setTimeout(function () {
            button.textContent = '复制';
            button.classList.remove('is-copied');
          }, 1600);
        },
        function () {
          button.textContent = '复制失败';
          window.setTimeout(function () {
            button.textContent = '复制';
          }, 1600);
        }
      );
    });

    pre.appendChild(button);
  });

  /* ---------- 5. 正文外链：新窗口打开并加 noopener ---------- */
  document.querySelectorAll('.prose a[href^="http"]').forEach(function (link) {
    try {
      var target = new URL(link.getAttribute('href'), window.location.href);
      if (target.hostname && target.hostname !== window.location.hostname) {
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener noreferrer');
      }
    } catch (e) {
      /* 非法 URL 保持原样 */
    }
  });

  /* ---------- 6. 目录：宽屏展开、窄屏折叠、滚动高亮 ---------- */
  var tocBox = document.querySelector('.toc-box');
  var tocLinks = Array.prototype.slice.call(document.querySelectorAll('#toc-nav a'));
  var wideViewport = window.matchMedia ? window.matchMedia('(min-width: 1041px)') : null;

  if (tocBox) {
    var syncTocOpen = function () {
      tocBox.open = wideViewport ? wideViewport.matches : true;
    };
    syncTocOpen();
    if (wideViewport && wideViewport.addEventListener) {
      wideViewport.addEventListener('change', syncTocOpen);
    }
    tocBox.addEventListener('click', function (event) {
      if (event.target.closest && event.target.closest('a') && wideViewport && !wideViewport.matches) {
        tocBox.open = false;
      }
    });
  }

  if (tocLinks.length) {
    var headings = tocLinks
      .map(function (link) {
        var raw = (link.getAttribute('href') || '').replace(/^#/, '');
        var id = raw;
        try {
          id = decodeURIComponent(raw);
        } catch (e) {
          id = raw;
        }
        var heading = id ? document.getElementById(id) : null;
        return heading ? { link: link, heading: heading } : null;
      })
      .filter(Boolean);

    var setActive = function (activeLink) {
      tocLinks.forEach(function (link) {
        link.classList.toggle('is-active', link === activeLink);
      });
    };

    if ('IntersectionObserver' in window && headings.length) {
      var visible = new Map();
      var observer = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              visible.set(entry.target, entry.boundingClientRect.top);
            } else {
              visible.delete(entry.target);
            }
          });

          var bestLink = null;
          var bestTop = Infinity;
          headings.forEach(function (item) {
            if (visible.has(item.heading)) {
              var top = visible.get(item.heading);
              if (top < bestTop) {
                bestTop = top;
                bestLink = item.link;
              }
            }
          });

          if (bestLink) {
            setActive(bestLink);
          }
        },
        { rootMargin: '-15% 0px -65% 0px', threshold: [0, 1] }
      );

      headings.forEach(function (item) {
        observer.observe(item.heading);
      });

      /* 顶部或底部的兜底：滚到边界时高亮首/末条 */
      window.addEventListener(
        'scroll',
        function () {
          var y = window.scrollY || 0;
          if (y < 80) {
            setActive(tocLinks[0]);
          } else if (y + window.innerHeight >= document.documentElement.scrollHeight - 4) {
            setActive(tocLinks[tocLinks.length - 1]);
          }
        },
        { passive: true }
      );
    }
  }

  /* ---------- 7. 站内搜索 ---------- */
  var overlay = document.getElementById('search');
  var searchOpenBtn = document.getElementById('search-open');
  var searchCloseBtn = document.getElementById('search-close');
  var searchInput = document.getElementById('search-input');
  var searchResults = document.getElementById('search-results');
  var searchStatus = document.getElementById('search-status');
  var searchDataUrl = document.body.getAttribute('data-search-url') || '/search.json';
  var searchItems = null;
  var searchPromise = null;
  var activeIndex = -1;
  var lastFocused = null;

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function loadIndex() {
    if (searchPromise) {
      return searchPromise;
    }
    searchPromise = fetch(searchDataUrl, { credentials: 'same-origin' })
      .then(function (response) {
        if (!response.ok) {
          throw new Error('HTTP ' + response.status);
        }
        return response.json();
      })
      .then(function (data) {
        searchItems = Array.isArray(data) ? data : [];
        return searchItems;
      })
      .catch(function () {
        searchItems = [];
        return searchItems;
      });
    return searchPromise;
  }

  function scoreItem(item, query) {
    var title = (item.title || '').toLowerCase();
    var tags = (item.tags || []).join(' ').toLowerCase();
    var desc = (item.description || '').toLowerCase();
    var score = 0;
    if (title.indexOf(query) !== -1) {
      score += 6;
      if (title.indexOf(query) === 0) {
        score += 4;
      }
    }
    if (tags.indexOf(query) !== -1) {
      score += 3;
    }
    if (desc.indexOf(query) !== -1) {
      score += 1;
    }
    return score;
  }

  function markText(text, query) {
    var safe = escapeHtml(text);
    if (!query) {
      return safe;
    }
    var escapedQuery = escapeHtml(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try {
      return safe.replace(new RegExp('(' + escapedQuery + ')', 'gi'), '<mark>$1</mark>');
    } catch (e) {
      return safe;
    }
  }

  function setStatus(text) {
    if (searchStatus) {
      searchStatus.textContent = text || '';
    }
  }

  function renderResults(items, query) {
    if (!searchResults) {
      return;
    }
    searchResults.innerHTML = '';
    activeIndex = -1;

    if (!items.length) {
      var empty = document.createElement('li');
      empty.className = 'search-empty';
      empty.textContent = query
        ? '没有找到与「' + query + '」相关的文章，换个关键词试试。'
        : '还没有可搜索的文章。';
      searchResults.appendChild(empty);
      setStatus('');
      return;
    }

    items.forEach(function (item) {
      var li = document.createElement('li');
      li.className = 'search-result';
      li.setAttribute('role', 'option');

      var link = document.createElement('a');
      link.href = item.url || '#';
      link.innerHTML =
        '<span class="search-result-title">' + markText(item.title, query) + '</span>' +
        '<span class="search-result-meta">' +
        escapeHtml(item.date || '') +
        (item.tags && item.tags.length ? ' · #' + item.tags.map(escapeHtml).join(' #') : '') +
        '</span>' +
        (item.description
          ? '<span class="search-result-desc">' + markText(item.description, query) + '</span>'
          : '');

      li.appendChild(link);
      searchResults.appendChild(li);
    });
  }

  function filterItems(query) {
    var list = searchItems || [];
    var q = query.trim().toLowerCase();
    if (!q) {
      return list.slice(0, 6);
    }
    return list
      .map(function (item) {
        return { item: item, score: scoreItem(item, q) };
      })
      .filter(function (entry) {
        return entry.score > 0;
      })
      .sort(function (a, b) {
        return b.score - a.score;
      })
      .map(function (entry) {
        return entry.item;
      });
  }

  function moveActive(delta) {
    var rows = searchResults ? searchResults.querySelectorAll('.search-result') : [];
    if (!rows.length) {
      return;
    }
    if (activeIndex >= 0 && rows[activeIndex]) {
      rows[activeIndex].classList.remove('is-active');
      rows[activeIndex].setAttribute('aria-selected', 'false');
    }
    activeIndex = (activeIndex + delta + rows.length) % rows.length;
    var row = rows[activeIndex];
    row.classList.add('is-active');
    row.setAttribute('aria-selected', 'true');
    var link = row.querySelector('a');
    if (link) {
      link.scrollIntoView({ block: 'nearest' });
    }
  }

  function isTypingTarget(target) {
    if (!target) {
      return false;
    }
    var tag = (target.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
  }

  function openSearch() {
    if (!overlay) {
      return;
    }
    lastFocused = document.activeElement;
    overlay.hidden = false;
    document.body.classList.add('search-open');
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }
    if (searchResults) {
      searchResults.innerHTML = '';
      activeIndex = -1;
    }
    setStatus('正在加载文章索引…');

    loadIndex().then(function () {
      if (document.body.classList.contains('search-open') && searchInput && !searchInput.value.trim()) {
        var latest = filterItems('');
        renderResults(latest, '');
        setStatus(
          searchItems && searchItems.length
            ? '共 ' + searchItems.length + ' 篇文章，输入关键词筛选'
            : '暂时没有可搜索的文章'
        );
      }
    });
  }

  function closeSearch() {
    if (!overlay || overlay.hidden) {
      return;
    }
    overlay.hidden = true;
    document.body.classList.remove('search-open');
    if (lastFocused && typeof lastFocused.focus === 'function') {
      lastFocused.focus({ preventScroll: true });
    }
  }

  if (overlay) {
    if (searchOpenBtn) {
      searchOpenBtn.addEventListener('click', openSearch);
    }
    if (searchCloseBtn) {
      searchCloseBtn.addEventListener('click', closeSearch);
    }

    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) {
        closeSearch();
      }
    });

    if (searchInput) {
      searchInput.addEventListener('input', function () {
        var query = searchInput.value;
        loadIndex().then(function () {
          var items = filterItems(query);
          renderResults(items, query.trim());
          setStatus(
            query.trim()
              ? items.length + ' 条结果'
              : '共 ' + (searchItems ? searchItems.length : 0) + ' 篇文章，输入关键词筛选'
          );
        });
      });

      searchInput.addEventListener('keydown', function (event) {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          moveActive(1);
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          moveActive(-1);
        } else if (event.key === 'Enter') {
          var rows = searchResults ? searchResults.querySelectorAll('.search-result a') : [];
          var target = activeIndex >= 0 ? rows[activeIndex] : rows[0];
          if (target) {
            event.preventDefault();
            window.location.href = target.getAttribute('href');
          }
        }
      });
    }

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !overlay.hidden) {
        closeSearch();
        return;
      }

      var isSlash = event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey;
      var isCmdK = (event.metaKey || event.ctrlKey) && (event.key === 'k' || event.key === 'K');

      if ((isSlash || isCmdK) && !isTypingTarget(event.target)) {
        event.preventDefault();
        openSearch();
      }
    });
  }
})();

/* 站点访问计数（abacus.jasoncameron.dev，按会话去重，不写 cookie） */
(function () {
  var el = document.getElementById('site-visits')
  if (!el) return
  var API = 'https://abacus.jasoncameron.dev'
  var KEY = 'lucky95270/blog'
  function render(n) { el.textContent = new Intl.NumberFormat('zh-CN').format(n) }
  try {
    var seen = sessionStorage.getItem('site-visited') === '1'
    fetch(API + '/' + (seen ? 'get' : 'hit') + '/' + KEY, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(r.status) })
      .then(function (d) {
        if (typeof d.value === 'number') {
          if (!seen) sessionStorage.setItem('site-visited', '1')
          render(d.value)
        }
      })
      .catch(function () { el.textContent = '—' })
  } catch (e) { el.textContent = '—' }
})()
