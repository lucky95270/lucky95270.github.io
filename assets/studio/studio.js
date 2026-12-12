/* Studio · 博客写作台
   纯静态：GitHub Contents API 读写 Markdown，R2 Worker 上传图片 */
(function () {
  'use strict';

  var REPO = 'lucky95270/lucky95270.github.io';
  var BRANCH = 'main';
  var PROXY = 'https://blog-github-proxy.gmyyds2022.workers.dev';
  var API = PROXY + '/repos/' + REPO;
  var OAUTH = 'https://blog-cms-oauth.gmyyds2022.workers.dev';
  var MEDIA = 'https://blog-media-upload.gmyyds2022.workers.dev';
  var LS = {
    token: 'studio_gh_token',
    upload: 'studio_upload_token',
    theme: 'studio_theme',
    name: 'studio_commit_name',
    email: 'studio_commit_email',
    view: 'studio_list_view',
    mode: 'studio_mode',
    sidebar: 'studio_sidebar'
  };

  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };
  var root = $('#studio');

  var state = {
    token: localStorage.getItem(LS.token) || '',
    user: null,
    docs: [],
    manifest: { folders: [], assignments: {} },
    manifestSha: null,
    current: null,
    view: 'dashboard',
    folder: 'all',
    query: '',
    selected: {},
    dirty: false,
    viewMode: 'rich',
    mediaObjects: [],
    pendingImageMode: 'body',
    loading: false
  };

  // ---------- 基础工具 ----------
  function toast(msg, kind) {
    var el = $('#toast');
    el.textContent = msg;
    el.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.className = 'toast'; }, 2400);
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function b64encode(text) {
    var bytes = new TextEncoder().encode(text);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function b64decode(content) {
    var bin = atob(String(content || '').replace(/\s/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function slugify(text) {
    return String(text || '')
      .trim()
      .toLowerCase()
      .replace(/[\s_]+/g, '-')
      .replace(/[^\w\u4e00-\u9fa5-]+/g, '')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'doc-' + Date.now().toString(36);
  }

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function fmtDate(v) {
    if (!v) return '未定日期';
    if (Object.prototype.toString.call(v) === '[object Date]') return v.toISOString().slice(0, 10);
    return String(v).slice(0, 10);
  }

  function parseDocText(text, path) {
    var m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text || '');
    var fm = {};
    var body = text || '';
    if (m) {
      try { fm = jsyaml.load(m[1]) || {}; } catch (e) { fm = {}; }
      body = body.slice(m[0].length);
    }
    return { fm: fm, body: body.replace(/^\n+/, '') };
  }

  function stringifyDoc(fm, body) {
    var clean = {};
    Object.keys(fm).forEach(function (k) {
      var v = fm[k];
      if (v === '' || v == null) return;
      if (Array.isArray(v) && v.length === 0) return;
      clean[k] = v;
    });
    var yaml = jsyaml.dump(clean, { lineWidth: -1, noRefs: true, sortKeys: false, quotingType: '"', forceQuotes: false });
    return '---\n' + yaml + '---\n\n' + String(body || '').replace(/^\s+/, '');
  }

  function commitMeta() {
    var name = localStorage.getItem(LS.name) || 'lucky95270';
    var email = localStorage.getItem(LS.email) || 'actions@github.com';
    return { name: name, email: email, date: new Date().toISOString() };
  }

  function commitMessage(action, title) {
    return 'studio: ' + action + '《' + (title || '未命名') + '》';
  }

  // ---------- GitHub API ----------
  async function gh(path, opts) {
    opts = opts || {};
    var headers = Object.assign({ 'Accept': 'application/vnd.github+json' }, opts.headers || {});
    if (state.token) headers['X-GitHub-Token'] = state.token;
    var url = path.indexOf('/user') === 0 ? PROXY + path : API + path;
    var res = await fetch(url, Object.assign({}, opts, { headers: headers }));
    if (res.status === 401) {
      logout();
      throw new Error('登录已过期，请重新登录');
    }
    if (res.status === 404) {
      var err = new Error('not_found');
      err.status = 404;
      throw err;
    }
    if (!res.ok) {
      var text = '';
      try { text = await res.text(); } catch (e) {}
      throw new Error('GitHub API ' + res.status + ': ' + text.slice(0, 180));
    }
    return res;
  }

  async function ghJson(path, opts) {
    var res = await gh(path, opts);
    return res.json();
  }

  function encodePath(path) {
    return String(path).split('/').map(encodeURIComponent).join('/');
  }

  async function getFile(path) {
    try {
      var data = await ghJson('/contents/' + encodePath(path) + '?ref=' + BRANCH + '&t=' + Date.now());
      if (!data || !data.content) return null;
      return { path: path, sha: data.sha, text: b64decode(data.content) };
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }

  async function putFile(path, text, sha, message) {
    var body = { message: message, content: b64encode(text), branch: BRANCH };
    if (sha) body.sha = sha;
    body.committer = commitMeta();
    body.author = commitMeta();
    var data = await ghJson('/contents/' + encodePath(path), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return data.content ? data.content.sha : null;
  }

  async function deleteFile(path, sha, message) {
    await gh('/contents/' + encodePath(path), {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: message, sha: sha, branch: BRANCH, committer: commitMeta(), author: commitMeta() })
    });
  }

  async function movePaths(moves) {
    var ref = await ghJson('/git/ref/heads/' + BRANCH);
    var commit = await ghJson('/git/commits/' + ref.object.sha);
    var tree = await ghJson('/git/trees/' + commit.tree.sha + '?recursive=1');
    var map = {};
    (tree.tree || []).forEach(function (e) { if (e.type === 'blob') map[e.path] = e; });
    var entries = [];
    moves.forEach(function (m) {
      var e = map[m.from];
      if (!e) throw new Error('找不到文件：' + m.from);
      entries.push({ path: m.to, mode: e.mode || '100644', type: 'blob', sha: e.sha });
      entries.push({ path: m.from, mode: e.mode || '100644', type: 'blob', sha: null });
    });
    var newTree = await ghJson('/git/trees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base_tree: commit.tree.sha, tree: entries })
    });
    var meta = commitMeta();
    var newCommit = await ghJson('/git/commits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'studio: 移动 ' + moves.length + ' 篇文档',
        tree: newTree.sha,
        parents: [ref.object.sha],
        author: meta,
        committer: meta
      })
    });
    await ghJson('/git/refs/heads/' + BRANCH, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sha: newCommit.sha })
    });
  }

  // ---------- 工作区 ----------
  async function loadWorkspace() {
    if (!state.token) { showLogin(); return; }
    setBusy(true);
    try {
      state.user = await ghJson('/user');
      state.manifest = await loadManifest();
      var tree = await ghJson('/git/trees/' + BRANCH + '?recursive=1&t=' + Date.now());
      var files = (tree.tree || []).filter(function (t) {
        return t.type === 'blob' && /^(_posts|_drafts)\/.+\.md$/.test(t.path);
      }).map(function (t) { return t.path; });
      var docs = [];
      var limit = 6;
      var idx = 0;
      async function worker() {
        while (idx < files.length) {
          var path = files[idx++];
          try {
            var f = await getFile(path);
            if (!f) continue;
            var parsed = parseDocText(f.text, path);
            docs.push({
              path: path,
              draft: path.indexOf('_drafts/') === 0,
              fm: parsed.fm,
              body: parsed.body,
              sha: f.sha,
              title: parsed.fm.title || path.split('/').pop().replace(/\.md$/, '')
            });
          } catch (e) {
            console.warn('读取失败', path, e);
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(limit, files.length || 1) }, worker));
      docs.sort(function (a, b) {
        var da = String(a.fm.date || '') + a.title;
        var db = String(b.fm.date || '') + b.title;
        return db.localeCompare(da, 'zh');
      });
      state.docs = docs;
      renderAll();
      setBusy(false);
      if (!state.current) showDashboard();
    } catch (e) {
      setBusy(false);
      toast(e.message || '加载失败', 'fail');
      showLogin();
    }
  }

  function defaultManifest() {
    return { folders: [] };
  }

  async function loadManifest() {
    var f = await getFile('_data/studio.json');
    if (!f) { state.manifestSha = null; return defaultManifest(); }
    state.manifestSha = f.sha;
    try {
      var m = JSON.parse(f.text);
      if (!m.folders) m.folders = [];
      return { folders: m.folders };
    } catch (e) {
      return defaultManifest();
    }
  }

  async function persistManifest(message) {
    var text = JSON.stringify(state.manifest, null, 2) + '\n';
    state.manifestSha = await putFile('_data/studio.json', text, state.manifestSha, message || 'studio: 更新目录');
  }

  function folderOf(path) {
    if (path.indexOf('_drafts/') === 0) return 'drafts';
    if (path.indexOf('_posts/') === 0) {
      var parts = path.slice(7).split('/');
      parts.pop();
      return parts.length ? parts.join('/') : 'unfiled';
    }
    return 'unfiled';
  }

  function allFolders() {
    var map = {};
    state.manifest.folders.forEach(function (f) { map[f.id] = f.name; });
    state.docs.forEach(function (d) {
      if (d.draft) return;
      var id = folderOf(d.path);
      if (id !== 'unfiled' && !map[id]) map[id] = id;
    });
    return Object.keys(map).map(function (id) { return { id: id, name: map[id] }; });
  }

  function folderName(id) {
    if (id === 'unfiled') return '未分类';
    if (id === 'drafts') return '草稿';
    var all = allFolders();
    var f = all.filter(function (x) { return x.id === id; })[0];
    return f ? f.name : id;
  }

  function docsForView() {
    var list = state.docs.slice();
    if (state.view === 'drafts') list = list.filter(function (d) { return d.draft; });
    if (state.view === 'all') { /* all */ }
    if (state.folder && state.folder !== 'all') {
      list = list.filter(function (d) { return folderOf(d.path) === state.folder; });
    }
    if (state.query) {
      var q = state.query.toLowerCase();
      list = list.filter(function (d) {
        return (d.title + ' ' + d.body + ' ' + (d.fm.tags || []).join(' ') + ' ' + (d.fm.categories || []).join(' ')).toLowerCase().indexOf(q) >= 0;
      });
    }
    return list;
  }

  // ---------- 渲染 ----------
  function renderAll() {
    renderFolders();
    renderList();
    renderDashboard();
    updateCounts();
    renderWho();
  }

  function updateCounts() {
    $('#count-all').textContent = state.docs.length;
    $('#count-drafts').textContent = state.docs.filter(function (d) { return d.draft; }).length;
  }

  function renderWho() {
    $('#who').textContent = state.user ? ('@' + state.user.login) : (state.token ? '已登录' : '未登录');
  }

  function renderFolders() {
    var html = '';
    var all = state.docs.length;
    html += '<div class="folder-item' + (state.folder === 'all' ? ' active' : '') + '" data-folder="all"><span class="dot" style="background:var(--muted)"></span>全部<em>' + all + '</em></div>';
    var unfiled = state.docs.filter(function (d) { return folderOf(d.path) === 'unfiled'; }).length;
    html += '<div class="folder-item' + (state.folder === 'unfiled' ? ' active' : '') + '" data-folder="unfiled"><span class="dot" style="background:var(--faint)"></span>未分类<em>' + unfiled + '</em></div>';
    allFolders().forEach(function (f) {
      var n = state.docs.filter(function (d) { return folderOf(d.path) === f.id; }).length;
      html += '<div class="folder-item' + (state.folder === f.id ? ' active' : '') + '" data-folder="' + escapeHtml(f.id) + '"><span class="dot"></span>' + escapeHtml(f.name) + '<em>' + n + '</em><button class="f-del" data-del-folder="' + escapeHtml(f.id) + '" title="删除目录">×</button></div>';
    });
    $('#folders').innerHTML = html;
    $$('#folders [data-folder]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        if (e.target.closest('[data-del-folder]')) return;
        state.folder = el.getAttribute('data-folder');
        if (state.view === 'dashboard' || state.view === 'media') state.view = 'all';
        syncNav();
        renderFolders();
        renderList();
        if (window.innerWidth <= 860) $('#studio').setAttribute('data-mobile', 'list');
      });
    });
    $$('#folders [data-del-folder]').forEach(function (btn) {
      btn.addEventListener('click', async function (e) {
        e.stopPropagation();
        var id = btn.getAttribute('data-del-folder');
        var used = state.docs.some(function (d) { return folderOf(d.path) === id; });
        if (used) { toast('目录里还有文档，先移走再删除', 'fail'); return; }
        if (!confirm('删除目录「' + folderName(id) + '」？')) return;
        state.manifest.folders = state.manifest.folders.filter(function (f) { return f.id !== id; });
        await persistManifest('studio: 删除目录 ' + folderName(id));
        renderFolders();
        toast('目录已删除');
      });
    });
  }

  function docRow(d) {
    var selected = !!state.selected[d.path];
    var badges = '';
    if (d.draft) badges += '<span class="badge draft">草稿</span>';
    if (d.fm.featured) badges += '<span class="badge featured">精选</span>';
    var folder = folderName(folderOf(d.path));
    var desc = d.fm.description || d.body.replace(/\s+/g, ' ').slice(0, 70);
    return '<div class="doc-item' + (state.current && state.current.path === d.path ? ' active' : '') + '" data-path="' + escapeHtml(d.path) + '">' +
      '<input type="checkbox" data-check="' + escapeHtml(d.path) + '"' + (selected ? ' checked' : '') + '>' +
      '<div><div class="doc-title">' + escapeHtml(d.title) + '</div>' +
      '<div class="doc-meta"><span>' + escapeHtml(fmtDate(d.fm.date)) + '</span><span>·</span><span>' + escapeHtml(folder) + '</span>' + badges + '</div>' +
      '<div class="doc-meta" style="opacity:.65;margin-top:2px">' + escapeHtml(desc) + '</div></div></div>';
  }

  function renderList() {
    if (state.view === 'media') { renderMediaList(); return; }
    var list = docsForView();
    var title = state.view === 'drafts' ? '草稿' : (state.folder !== 'all' ? folderName(state.folder) : '全部文章');
    $('#list-title').textContent = title + ' · ' + list.length;
    $('#doc-list').innerHTML = list.length ? list.map(docRow).join('') : '<div class="list-empty">还没有文档<br>点击「新建文档」开始</div>';
    $$('#doc-list .doc-item').forEach(function (el) {
      el.addEventListener('click', function (e) {
        if (e.target.matches('input[type=checkbox]')) return;
        openDoc(el.getAttribute('data-path'));
      });
    });
    $$('#doc-list [data-check]').forEach(function (box) {
      box.addEventListener('change', function () {
        var path = box.getAttribute('data-check');
        if (box.checked) state.selected[path] = true; else delete state.selected[path];
        renderBulk();
      });
    });
    renderBulk();
  }

  function renderBulk() {
    var n = Object.keys(state.selected).length;
    $('#bulk-bar').hidden = !n;
    $('#sel-count').textContent = n + ' 项';
    $('#select-all').checked = n > 0 && n === docsForView().length;
  }

  function renderDashboard() {
    var total = state.docs.length;
    var drafts = state.docs.filter(function (d) { return d.draft; }).length;
    var words = state.docs.reduce(function (n, d) { return n + d.body.replace(/\s/g, '').length; }, 0);
    var latest = state.docs.slice(0, 5);
    $('#dash-stats').innerHTML =
      '<div class="dash-stat"><b>' + total + '</b><span>全部文章</span></div>' +
      '<div class="dash-stat"><b>' + drafts + '</b><span>草稿</span></div>' +
      '<div class="dash-stat"><b>' + allFolders().length + '</b><span>目录</span></div>' +
      '<div class="dash-stat"><b>' + Math.round(words / 1000) + 'k</b><span>总字数</span></div>';
    $('#dash-recent').innerHTML = latest.length ? latest.map(function (d) {
      return '<div class="recent-row" data-path="' + escapeHtml(d.path) + '"><span style="color:var(--text);font-family:var(--font);font-size:12px">' + escapeHtml(d.title) + '</span><span>' + escapeHtml(fmtDate(d.fm.date)) + '</span></div>';
    }).join('') : '<div class="list-empty">暂无文档</div>';
    $$('#dash-recent [data-path]').forEach(function (el) {
      el.addEventListener('click', function () { openDoc(el.getAttribute('data-path')); });
    });
    $('#empty-stats').textContent = total + ' 篇文档 · ' + drafts + ' 篇草稿';
  }

  function showDashboard() {
    state.view = 'dashboard';
    state.folder = 'all';
    syncNav();
    $('#empty').hidden = true;
    $('#editor').hidden = true;
    $('#dashboard').hidden = false;
    renderDashboard();
    $('#list-title').textContent = '工作台';
    renderList();
    if (window.innerWidth <= 860) $('#studio').setAttribute('data-mobile', 'dashboard');
  }

  function showAllList() {
    state.view = 'all';
    state.folder = 'all';
    $('#dashboard').hidden = true;
    $('#empty').hidden = true;
    $('#editor').hidden = true;
    $('#list-title').textContent = '全部文章';
    syncNav();
    renderList();
    if (window.innerWidth <= 860) $('#studio').setAttribute('data-mobile', 'list');
  }

  function showLogin() {
    $('#empty h1').textContent = '登录 Studio';
    if (window.innerWidth <= 860) $('#studio').setAttribute('data-mobile', 'dashboard');
    $('#editor').hidden = true;
    $('#dashboard').hidden = true;
    $('#empty').hidden = false;
    $('#empty-stats').textContent = '需要 GitHub 登录或 Token';
    $('#doc-list').innerHTML = '<div class="list-empty">登录后加载文章列表</div>';
    $('#list-title').textContent = '未登录';
    $('#empty h1').textContent = '登录 Studio';
    $('#btn-empty-login').hidden = false;
  }

  function syncNav() {
    $$('#nav [data-view]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-view') === state.view);
    });
  }

  // ---------- 目录 / 文档 ----------
  async function openDoc(path) {
    if (state.dirty && !confirm('当前文档有未保存修改，仍要打开其他文档吗？')) return;
    setBusy(true);
    try {
      var doc = state.docs.filter(function (d) { return d.path === path; })[0];
      if (doc && doc.body != null && doc.sha) {
        state.current = doc;
      } else {
        var f = await getFile(path);
        if (!f) throw new Error('文件不存在');
        var parsed = parseDocText(f.text, path);
        state.current = {
          path: path, draft: path.indexOf('_drafts/') === 0, fm: parsed.fm, body: parsed.body,
          sha: f.sha, title: parsed.fm.title || path.split('/').pop()
        };
        state.docs.push(state.current);
      }
      renderEditor();
      $('#empty').hidden = true;
      $('#dashboard').hidden = true;
      $('#editor').hidden = false;
      state.view = 'all';
      state.folder = 'all';
      if (window.innerWidth <= 860) $('#studio').setAttribute('data-mobile', 'editor');
      renderList();
      syncNav();
    } catch (e) {
      toast(e.message || '打开失败', 'fail');
    }
    setBusy(false);
  }

  function renderEditor() {
    var c = state.current;
    if (!c) return;
    $('#ed-title').value = c.fm.title || '';
    $('#ed-date').value = fmtDate(c.fm.date);
    $('#ed-categories').value = (c.fm.categories || []).join(', ');
    $('#ed-tags').value = (c.fm.tags || []).join(', ');
    $('#ed-folder').innerHTML = folderOptions(folderOf(c.path));
    $('#ed-featured').checked = !!c.fm.featured;
    $('#ed-home').checked = c.fm.home !== false;
    $('#ed-toc').checked = c.fm.toc !== false;
    $('#ed-description').value = c.fm.description || '';
    $('#ed-image').value = c.fm.image || '';
    $('#ed-series').value = c.fm.series || '';
    $('#ed-updated').value = fmtDate(c.fm.updated);
    $('#ed-canonical').value = c.fm.canonical || '';
    $('#ty-font').value = c.fm.font || 'serif';
    $('#ty-size').value = parseInt(c.fm.font_size, 10) || 16;
    $('#ty-leading').value = parseFloat(c.fm.line_height) || 1.95;
    $('#ty-width').value = String(c.fm.content_width || 760);
    $('#md-input').value = c.body || '';
    updateTypoOutputs();
    applyPreviewStyle();
    renderPreview();
    setDirty(false);
    $('#save-state').textContent = c.draft ? '草稿' : '已保存';
    setViewMode(localStorage.getItem(LS.mode) || 'rich');
  }

  function folderOptions(selected) {
    var html = '<option value="unfiled"' + (selected === 'unfiled' ? ' selected' : '') + '>未分类</option>';
    allFolders().forEach(function (f) {
      html += '<option value="' + escapeHtml(f.id) + '"' + (selected === f.id ? ' selected' : '') + '>' + escapeHtml(f.name) + '</option>';
    });
    return html;
  }

  function setDirty(v) {
    state.dirty = !!v;
    var el = $('#save-state');
    el.textContent = v ? '未保存' : (state.current && state.current.draft ? '草稿' : '已保存');
    el.className = 'save-state' + (v ? ' dirty' : ' ok');
  }

  function updateTypoOutputs() {
    $('#ty-size-out').textContent = $('#ty-size').value + 'px';
    $('#ty-leading-out').textContent = parseFloat($('#ty-leading').value).toFixed(2);
  }

  function applyPreviewStyle() {
    var p = $('#preview');
    p.style.fontFamily = $('#ty-font').value === 'sans' ? 'var(--font)' : 'var(--serif)';
    p.style.fontSize = $('#ty-size').value + 'px';
    p.style.lineHeight = $('#ty-leading').value;
    p.style.maxWidth = $('#ty-width').value + 'px';
    var re = $('#rich-editor');
    if (re) {
      re.style.fontFamily = $('#ty-font').value === 'sans' ? 'var(--font)' : 'var(--serif)';
      re.style.fontSize = $('#ty-size').value + 'px';
      re.style.lineHeight = $('#ty-leading').value;
    }
  }

  // ---------- Markdown / 富文本 ----------
  function renderPreview() {
    var body = $('#md-input').value;
    try {
      var html = marked.parse(body, { gfm: true, breaks: false });
      $('#preview').innerHTML = DOMPurify.sanitize(html, { ADD_ATTR: ['target'] });
    } catch (e) {
      $('#preview').innerHTML = '<p style="color:var(--danger)">Markdown 渲染失败：' + escapeHtml(e.message) + '</p>';
    }
    var n = body.replace(/\s/g, '').length;
    $('#ed-count').textContent = n + ' 字 · 约 ' + Math.max(1, Math.round(n / 400)) + ' 分钟';
    applyPreviewStyle();
  }

  function isRich() { return state.viewMode === 'rich'; }

  function turndownService() {
    var td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*', strongDelimiter: '**' });
    try { if (window.turndownPluginGfm) td.use(turndownPluginGfm.gfm); } catch (e) {}
    return td;
  }

  function richFromMarkdown() {
    var body = $('#md-input').value;
    var html = marked.parse(body || '', { gfm: true, breaks: false });
    $('#rich-editor').innerHTML = DOMPurify.sanitize(html);
    applyPreviewStyle();
  }

  function markdownFromRich() {
    var html = $('#rich-editor').innerHTML || '';
    var md;
    try { md = turndownService().turndown(html); } catch (e) { md = $('#md-input').value; }
    $('#md-input').value = md.replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '');
    renderPreview();
  }

  function setViewMode(mode) {
    if (mode !== 'rich' && state.viewMode === 'rich') markdownFromRich();
    state.viewMode = mode;
    localStorage.setItem(LS.mode || 'studio_mode', mode);
    var ws = $('#ed-workspace');
    ws.classList.toggle('split', mode === 'split');
    ws.classList.toggle('preview-only', mode === 'preview');
    ws.classList.toggle('rich', mode === 'rich');
    $('#rich-editor').hidden = mode !== 'rich';
    $('#md-input').hidden = mode === 'rich' || mode === 'preview';
    $('#preview-wrap').hidden = mode !== 'split' && mode !== 'preview';
    if (mode === 'rich') richFromMarkdown();
    var mb = $('#btn-mode');
    if (mb) mb.textContent = mode === 'rich' ? 'Markdown' : '富文本';
    var pb = $('#btn-preview-toggle');
    if (pb) pb.textContent = mode === 'preview' ? '编辑' : mode === 'split' ? '分屏' : '预览';
  }

  function richInsert(html) {
    var ed = $('#rich-editor');
    ed.focus();
    document.execCommand('insertHTML', false, html);
    setDirty(true);
  }

  function richCommand(cmd) {
    var ed = $('#rich-editor');
    ed.focus();
    try { document.execCommand('styleWithCSS', false, false); } catch (e) {}
    switch (cmd) {
      case 'h2': document.execCommand('formatBlock', false, 'h2'); break;
      case 'h3': document.execCommand('formatBlock', false, 'h3'); break;
      case 'bold': document.execCommand('bold'); break;
      case 'italic': document.execCommand('italic'); break;
      case 'strike': document.execCommand('strikeThrough'); break;
      case 'ul': document.execCommand('insertUnorderedList'); break;
      case 'ol': document.execCommand('insertOrderedList'); break;
      case 'task': document.execCommand('insertHTML', false, '<ul><li>☐ 待办事项</li></ul>'); break;
      case 'quote': document.execCommand('formatBlock', false, 'blockquote'); break;
      case 'code': {
        var sel = window.getSelection ? window.getSelection().toString() : '';
        document.execCommand('insertHTML', false, '<code>' + escapeHtml(sel || 'code') + '</code>');
        break;
      }
      case 'codeblock': document.execCommand('insertHTML', false, '<pre><code>console.log("hello")</code></pre>'); break;
      case 'link': {
        var url = prompt('链接地址', 'https://');
        if (url) document.execCommand('createLink', false, url);
        break;
      }
      case 'image': state.pendingImageMode = 'body'; $('#file-image').click(); break;
      case 'media': openMediaDialog(); break;
      case 'table': document.execCommand('insertHTML', false, '<table><thead><tr><th>列 1</th><th>列 2</th></tr></thead><tbody><tr><td>内容</td><td>内容</td></tr></tbody></table><p><br></p>'); break;
      case 'hr': document.execCommand('insertHorizontalRule'); break;
      case 'template': document.execCommand('insertHTML', false, '<h2>小节</h2><p>写点什么…</p>'); break;
    }
    setDirty(true);
  }

  function wrapSelection(before, after, placeholder) {
    var ta = $('#md-input');
    var s = ta.selectionStart, e = ta.selectionEnd;
    var sel = ta.value.slice(s, e) || placeholder || '';
    ta.setRangeText(before + sel + after, s, e, 'end');
    ta.focus();
    renderPreview();
    setDirty(true);
  }

  function prefixLines(prefix) {
    var ta = $('#md-input');
    var s = ta.selectionStart, e = ta.selectionEnd;
    var start = ta.value.lastIndexOf('\n', s - 1) + 1;
    var end = ta.value.indexOf('\n', e);
    if (end === -1) end = ta.value.length;
    var block = ta.value.slice(start, end);
    var out = block.split('\n').map(function (l) { return prefix + l.replace(/^(\s*)([-*+]|\d+\.)\s+/, '$1'); }).join('\n');
    ta.setRangeText(out, start, end, 'end');
    ta.focus();
    renderPreview();
    setDirty(true);
  }

  function insertText(text) {
    if (isRich()) {
      try { richInsert(marked.parse(text)); } catch (e) { richInsert('<p>' + escapeHtml(text) + '</p>'); }
      return;
    }
    var ta = $('#md-input');
    var s = ta.selectionStart;
    ta.setRangeText(text, s, ta.selectionEnd, 'end');
    ta.focus();
    renderPreview();
    setDirty(true);
  }

  function insertAtCursor(text) {
    insertText(text);
  }

  function applyCommand(cmd) {
    if (cmd === 'typography') { var tp = $('#typo-panel'); tp.hidden = !tp.hidden; return; }
    if (cmd === 'meta') { var mx = $('#ed-extra'); mx.hidden = !mx.hidden; return; }
    if (isRich()) { richCommand(cmd); return; }
    switch (cmd) {
      case 'h2': prefixLines('## '); break;
      case 'h3': prefixLines('### '); break;
      case 'bold': wrapSelection('**', '**', '加粗文字'); break;
      case 'italic': wrapSelection('*', '*', '斜体文字'); break;
      case 'strike': wrapSelection('~~', '~~', '删除线'); break;
      case 'code': wrapSelection('`', '`', 'code'); break;
      case 'ul': prefixLines('- '); break;
      case 'ol': prefixLines('1. '); break;
      case 'task': prefixLines('- [ ] '); break;
      case 'quote': prefixLines('> '); break;
      case 'link': {
        var url = prompt('链接地址', 'https://');
        if (url) wrapSelection('[', '](' + url + ')', '链接文字');
        break;
      }
      case 'image': state.pendingImageMode = 'body'; $('#file-image').click(); break;
      case 'media': openMediaDialog(); break;
      case 'codeblock': insertText('\n```\n\n```\n'); break;
      case 'table': insertText('\n| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |\n'); break;
      case 'hr': insertText('\n---\n'); break;
      case 'template': insertText('\n## 小节\n\n写点什么…\n'); break;
    }
  }

  // ---------- 保存 ----------
  function collectFrontmatter() {
    var old = state.current.fm || {};
    var fm = Object.assign({}, old);
    var title = $('#ed-title').value.trim();
    var dateInput = $('#ed-date').value;
    fm.layout = fm.layout || 'post';
    fm.title = title || '未命名文档';
    if (dateInput) {
      var oldDate = String(old.date || '');
      fm.date = oldDate.indexOf(dateInput) === 0 ? oldDate : dateInput + ' 09:00:00 +0800';
    }
    fm.categories = splitList($('#ed-categories').value);
    fm.tags = splitList($('#ed-tags').value);
    fm.featured = $('#ed-featured').checked ? true : undefined;
    fm.home = $('#ed-home').checked;
    fm.toc = $('#ed-toc').checked;
    fm.description = $('#ed-description').value.trim() || undefined;
    fm.image = $('#ed-image').value.trim() || undefined;
    fm.series = $('#ed-series').value.trim() || undefined;
    fm.updated = $('#ed-updated').value || undefined;
    fm.canonical = $('#ed-canonical').value.trim() || undefined;
    fm.font = $('#ty-font').value === 'sans' ? 'sans' : undefined;
    fm.font_size = parseInt($('#ty-size').value, 10) || undefined;
    fm.line_height = parseFloat($('#ty-leading').value) || undefined;
    fm.content_width = parseInt($('#ty-width').value, 10) || undefined;
    ['featured', 'description', 'image', 'series', 'updated', 'canonical', 'font', 'font_size', 'line_height', 'content_width'].forEach(function (k) {
      if (fm[k] === undefined || fm[k] === '') delete fm[k];
    });
    return fm;
  }

  function splitList(v) {
    return String(v || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  }

  async function saveCurrent(action) {
    if (!state.current) return;
    if (isRich()) markdownFromRich();
    var fm = collectFrontmatter();
    var body = $('#md-input').value;
    var path = state.current.path;
    var msg = commitMessage(action || '保存', fm.title);
    setBusy(true);
    try {
      var sha = await putFile(path, stringifyDoc(fm, body), state.current.sha, msg);
      state.current.sha = sha;
      state.current.fm = fm;
      state.current.body = body;
      state.current.title = fm.title;
      var idx = state.docs.findIndex(function (d) { return d.path === path; });
      if (idx >= 0) state.docs[idx] = state.current; else state.docs.push(state.current);
      setDirty(false);
      $('#save-state').textContent = '已保存';
      renderList();
      renderDashboard();
      toast('已保存并提交');
    } catch (e) {
      toast(e.message || '保存失败', 'fail');
    }
    setBusy(false);
  }

  async function saveAsDraft() {
    if (!state.current) return;
    if (!state.current.draft) return saveCurrent('保存');
    await saveCurrent('保存草稿');
  }

  async function publishCurrent() {
    if (!state.current) return;
    if (!state.current.draft) return saveCurrent('发布');
    // 草稿 → _posts
    var fm = collectFrontmatter();
    var body = $('#md-input').value;
    var date = (fm.date || today()).slice(0, 10);
    var slug = slugify(fm.title);
    var newPath = '_posts/' + date + '-' + slug + '.md';
    setBusy(true);
    try {
      var exists = await getFile(newPath);
      if (exists) newPath = '_posts/' + date + '-' + slug + '-' + Date.now().toString(36).slice(-4) + '.md';
      await putFile(newPath, stringifyDoc(fm, body), null, commitMessage('发布', fm.title));
      await deleteFile(state.current.path, state.current.sha, commitMessage('发布并移除草稿', fm.title));
      toast('已发布');
      state.current = null;
      await loadWorkspace();
      openDoc(newPath);
    } catch (e) {
      toast(e.message || '发布失败', 'fail');
    }
    setBusy(false);
  }

  // ---------- 媒体 ----------
  function getUploadToken() {
    var t = localStorage.getItem(LS.upload) || '';
    if (!t) {
      var v = prompt('请输入媒体上传令牌（见 ~/.dsh/blog-media/upload-token）');
      if (v) { localStorage.setItem(LS.upload, v.trim()); t = v.trim(); }
    }
    return t;
  }

  async function uploadImage(file, mode) {
    if (!file || !file.type || file.type.indexOf('image/') !== 0) { toast('请选择图片文件', 'fail'); return null; }
    if (file.size > 10 * 1024 * 1024) { toast('图片不能超过 10MB', 'fail'); return null; }
    var token = getUploadToken();
    if (!token) { toast('缺少上传令牌', 'fail'); return null; }
    toast('上传中…');
    var fd = new FormData();
    fd.append('file', file);
    var res = await fetch(MEDIA + '/upload', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: fd });
    if (!res.ok) {
      var err = '';
      try { err = (await res.json()).error; } catch (e) {}
      toast('上传失败：' + (err || res.status), 'fail');
      return null;
    }
    var data = await res.json();
    toast('图片已上传');
    if (mode === 'cover') {
      $('#ed-image').value = data.url;
      setDirty(true);
    } else {
      insertAtCursor('![' + (file.name || '图片').replace(/[[\]]/g, '') + '](' + data.url + ')');
    }
    return data;
  }

  async function listMedia() {
    var token = getUploadToken();
    if (!token) return [];
    var res = await fetch(MEDIA + '/list?limit=200', { headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) { toast('读取媒体库失败', 'fail'); return []; }
    var data = await res.json();
    state.mediaObjects = data.objects || [];
    return state.mediaObjects;
  }

  function mediaCell(o) {
    var name = o.key.split('/').pop();
    return '<div class="media-cell" data-url="' + escapeHtml(o.url) + '" data-key="' + escapeHtml(o.key) + '"><img src="' + escapeHtml(o.url) + '" loading="lazy" alt=""><span>' + escapeHtml(name) + '</span><button class="m-del" data-del-media="' + escapeHtml(o.key) + '" title="删除">×</button></div>';
  }

  async function renderMediaList() {
    $('#list-title').textContent = '媒体库';
    $('#doc-list').innerHTML = '<div class="list-empty">加载中…</div>';
    var objects = await listMedia();
    $('#doc-list').innerHTML = objects.length ? '<div class="tray-grid" style="padding:6px">' + objects.map(mediaCell).join('') + '</div>' : '<div class="list-empty">还没有上传图片</div>';
    bindMediaCells($('#doc-list'));
  }

  function bindMediaCells(container) {
    $$(container, '.media-cell').forEach(function (cell) {
      cell.addEventListener('click', function (e) {
        if (e.target.closest('[data-del-media]')) return;
        var url = cell.getAttribute('data-url');
        if (state.current) insertAtCursor('![' + (url.split('/').pop() || '图片') + '](' + url + ')');
        else if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { toast('链接已复制'); });
      });
    });
    $$(container, '[data-del-media]').forEach(function (btn) {
      btn.addEventListener('click', async function (e) {
        e.stopPropagation();
        if (!confirm('删除这张图片？')) return;
        var token = getUploadToken();
        var key = btn.getAttribute('data-del-media');
        var res = await fetch(MEDIA + '/object?key=' + encodeURIComponent(key), { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } });
        if (res.ok) { toast('已删除'); renderMediaList(); }
        else toast('删除失败', 'fail');
      });
    });
  }

  async function openMediaDialog() {
    var dlg = $('#dlg-media');
    dlg.showModal();
    $('#media-grid').innerHTML = '<div class="list-empty">加载中…</div>';
    var objects = await listMedia();
    $('#media-grid').innerHTML = objects.length ? objects.map(mediaCell).join('') : '<div class="list-empty">还没有上传图片</div>';
    bindMediaCells($('#media-grid'));
  }

  // ---------- 目录操作 ----------
  async function addFolder() {
    var name = prompt('新目录名称');
    if (!name) return;
    var id = slugify(name);
    if (allFolders().some(function (f) { return f.id === id; })) { toast('目录已存在', 'fail'); return; }
    state.manifest.folders.push({ id: id, name: name.trim() });
    await persistManifest('studio: 新建目录 ' + name);
    renderFolders();
    toast('目录已创建');
  }

  async function moveDocs(paths, target) {
    if (target === 'drafts') { toast('不能直接移动到草稿，请先在文档里转草稿', 'fail'); return; }
    if (state.current && paths.indexOf(state.current.path) >= 0 && state.dirty) {
      await saveCurrent('保存');
    }
    var moves = [];
    paths.forEach(function (p) {
      if (p.indexOf('_drafts/') === 0) { toast('草稿请先发布后再移动', 'fail'); return; }
      var base = p.split('/').pop();
      var to = target === 'unfiled' ? '_posts/' + base : '_posts/' + target + '/' + base;
      if (to !== p) moves.push({ from: p, to: to });
    });
    if (!moves.length) return;
    setBusy(true);
    try {
      await movePaths(moves);
      var movedCurrent = state.current && moves.filter(function (m) { return m.from === state.current.path; })[0];
      Object.keys(state.selected).forEach(function (k) { delete state.selected[k]; });
      await loadWorkspace();
      if (movedCurrent) await openDoc(movedCurrent.to);
      else { renderFolders(); renderList(); renderBulk(); }
      toast('已移动 ' + moves.length + ' 篇文档');
    } catch (e) {
      toast(e.message || '移动失败', 'fail');
    }
    setBusy(false);
  }

  async function deleteDocs(paths) {
    setBusy(true);
    try {
      for (var i = 0; i < paths.length; i++) {
        var p = paths[i];
        var doc = state.docs.filter(function (d) { return d.path === p; })[0];
        if (!doc) continue;
        await deleteFile(p, doc.sha, commitMessage('删除', doc.title));
      }
      Object.keys(state.selected).forEach(function (k) { delete state.selected[k]; });
      if (state.current && paths.indexOf(state.current.path) >= 0) {
        state.current = null;
        $('#editor').hidden = true;
        showDashboard();
      }
      await loadWorkspace();
      toast('已删除');
    } catch (e) {
      toast(e.message || '删除失败', 'fail');
    }
    setBusy(false);
  }

  // ---------- 新建 ----------
  var TEMPLATES = {
    blank: '',
    note: '## 背景\n\n为什么写这篇笔记？\n\n## 过程\n\n1. \n2. \n\n## 结论\n\n',
    tutorial: '## 目标\n\n读完你能做什么。\n\n## 准备\n\n- \n\n## 步骤\n\n### 1. \n\n```bash\n\n```\n\n## 验收\n\n- [ ] \n',
    weekly: '## 本周完成\n\n- \n\n## 遇到的问题\n\n- \n\n## 下周计划\n\n- \n'
  };

  function openNewDialog(template) {
    if (!state.token) { openSettings(); return; }
    var dlg = $('#dlg-new');
    $('#new-form').reset();
    $('#new-form [name=date]').value = today();
    $('#new-folder').innerHTML = folderOptions(state.folder !== 'all' && state.folder !== 'drafts' ? state.folder : 'unfiled');
    $('#new-form [name=template]').value = template || 'blank';
    dlg.showModal();
    setTimeout(function () { $('#new-form [name=title]').focus(); }, 30);
  }

  async function createDoc(form) {
    var title = form.title.value.trim();
    var date = form.date.value || today();
    var folder = form.folder.value;
    var cats = splitList(form.categories.value);
    var template = form.template.value || 'blank';
    var draft = form.draft.checked;
    var slug = slugify(title);
    var dir = (!draft && folder && folder !== 'unfiled') ? folder + '/' : '';
    var path = draft ? '_drafts/' + slug + '.md' : '_posts/' + dir + date + '-' + slug + '.md';
    var fm = {
      layout: 'post',
      title: title,
      date: date + ' 09:00:00 +0800',
      categories: cats.length ? cats : ['notes'],
      tags: [],
      home: true,
      toc: true
    };
    setBusy(true);
    try {
      var existing = await getFile(path);
      if (existing) path = path.replace(/\.md$/, '-' + Date.now().toString(36).slice(-4) + '.md');
      await putFile(path, stringifyDoc(fm, TEMPLATES[template] || ''), null, 'studio: 新建《' + title + '》');
      toast('已创建');
      await loadWorkspace();
      await openDoc(path);
    } catch (e) {
      toast(e.message || '创建失败', 'fail');
    }
    setBusy(false);
  }

  // ---------- 设置 / 登录 ----------
  function openSettings() {
    $('#set-token').value = localStorage.getItem(LS.token) || '';
    $('#set-upload-token').value = localStorage.getItem(LS.upload) || '';
    $('#set-name').value = localStorage.getItem(LS.name) || 'lucky95270';
    $('#set-email').value = localStorage.getItem(LS.email) || 'actions@github.com';
    $('#dlg-settings').showModal();
  }

  function saveSettings() {
    localStorage.setItem(LS.token, $('#set-token').value.trim());
    localStorage.setItem(LS.upload, $('#set-upload-token').value.trim());
    localStorage.setItem(LS.name, $('#set-name').value.trim());
    localStorage.setItem(LS.email, $('#set-email').value.trim());
    state.token = $('#set-token').value.trim();
    $('#dlg-settings').close();
    toast('设置已保存');
    if (state.token) loadWorkspace(); else showLogin();
  }

  function oauthLogin() {
    var url = OAUTH + '/auth?redirect=' + encodeURIComponent(location.origin + '/studio/');
    if (window.innerWidth <= 860) { location.href = url; return; }
    var w = window.open(url, 'studio-oauth', 'width=620,height=760');
    if (!w) { location.href = url; return; }
    window.addEventListener('message', function onMsg(e) {
      if (typeof e.data !== 'string') return;
      var prefix = 'authorization:github:success:';
      if (e.data.indexOf(prefix) !== 0) return;
      try {
        var payload = JSON.parse(e.data.slice(prefix.length));
        if (payload && payload.token) {
          localStorage.setItem(LS.token, payload.token);
          state.token = payload.token;
          window.removeEventListener('message', onMsg);
          toast('登录成功');
          $('#dlg-settings').close();
          loadWorkspace();
        }
      } catch (err) { console.warn(err); }
    });
  }

  function logout() {
    localStorage.removeItem(LS.token);
    state.token = '';
    state.user = null;
    state.docs = [];
    state.current = null;
    localStorage.removeItem(LS.view);
    showLogin();
    toast('已退出');
  }

  // ---------- 其他 ----------
  function setBusy(v) {
    state.loading = v;
    document.body.style.cursor = v ? 'progress' : '';
  }

  function toggleTheme() {
    var cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    var next = cur === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem(LS.theme, next);
    $('#btn-theme').textContent = next === 'light' ? '☀' : '◐';
  }

  // ---------- 侧栏抽屉 ----------
  function openSidebar() {
    $('#studio').classList.remove('sb-collapsed');
    if (window.innerWidth <= 900) { openNavSheet(); return; }
    localStorage.setItem(LS.sidebar, 'open');
  }

  function openList(view) {
    state.view = view;
    state.folder = 'all';
    $('#dashboard').hidden = true;
    $('#empty').hidden = true;
    $('#editor').hidden = true;
    $('#list-title').textContent = view === 'drafts' ? '草稿' : view === 'media' ? '媒体库' : '全部文章';
    syncNav();
    renderList();
    if (window.innerWidth <= 900) $('#studio').setAttribute('data-mobile', 'list');
  }

  function openNavSheet() {
    var html = '';
    html += '<button class="ns-item" data-nav="dashboard" type="button">▦ 工作台</button>';
    html += '<button class="ns-item" data-nav="all" type="button">▤ 全部文章 <em>' + state.docs.length + '</em></button>';
    html += '<button class="ns-item" data-nav="drafts" type="button">◫ 草稿 <em>' + state.docs.filter(function (d) { return d.draft; }).length + '</em></button>';
    html += '<button class="ns-item" data-nav="media" type="button">▨ 媒体库</button>';
    html += '<div class="ns-sep"></div>';
    allFolders().forEach(function (f) {
      var n = state.docs.filter(function (d) { return folderOf(d.path) === f.id; }).length;
      html += '<button class="ns-item" data-nav-folder="' + escapeHtml(f.id) + '" type="button">▸ ' + escapeHtml(f.name) + ' <em>' + n + '</em></button>';
    });
    html += '<div class="ns-sep"></div>';
    html += '<button class="ns-item" data-nav="new" type="button">＋ 新建文档</button>';
    html += '<button class="ns-item" data-nav="import" type="button">⇧ 导入 Markdown</button>';
    html += '<button class="ns-item" data-nav="settings" type="button">⚙ 设置</button>';
    html += '<button class="ns-item" data-nav="logout" type="button">⏻ 退出</button>';
    $('#nav-sheet').innerHTML = html;
    $$('#nav-sheet [data-nav]').forEach(function (b) {
      b.addEventListener('click', function () {
        var act = b.getAttribute('data-nav');
        $('#dlg-nav').close();
        if (act === 'dashboard') showDashboard();
        else if (act === 'all') openList('all');
        else if (act === 'drafts') openList('drafts');
        else if (act === 'media') openList('media');
        else if (act === 'new') openNewDialog();
        else if (act === 'import') $('#file-import').click();
        else if (act === 'settings') openSettings();
        else if (act === 'logout') logout();
      });
    });
    $$('#nav-sheet [data-nav-folder]').forEach(function (b) {
      b.addEventListener('click', function () {
        var fid = b.getAttribute('data-nav-folder');
        $('#dlg-nav').close();
        openList('all');
        state.folder = fid;
        $('#list-title').textContent = folderName(fid);
        renderFolders();
        renderList();
      });
    });
    $('#dlg-nav').showModal();
  }

  function closeSidebar() {
    if (window.innerWidth <= 900) {
      $('.sb').classList.remove('open');
      $('.sb').style.cssText = '';
      var ov = $('#sb-overlay');
      ov.classList.remove('show');
      ov.hidden = true;
    } else {
      $('#studio').classList.add('sb-collapsed');
      localStorage.setItem(LS.sidebar, 'collapsed');
    }
  }

  function toggleSidebar() {
    if (window.innerWidth <= 900) openNavSheet();
    else if ($('#studio').classList.contains('sb-collapsed')) openSidebar();
    else closeSidebar();
  }

  // ---------- 导入 / 导出 ----------
  async function importFiles(files) {
    if (!files || !files.length) return;
    var folder = (state.folder && state.folder !== 'all' && state.folder !== 'drafts') ? state.folder : 'unfiled';
    var ok = 0;
    setBusy(true);
    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      if (!/\.(md|markdown)$/i.test(file.name)) continue;
      try {
        var text = await file.text();
        var parsed = parseDocText(text, file.name);
        var fm = parsed.fm || {};
        var title = fm.title || file.name.replace(/\.(md|markdown)$/i, '').replace(/^\d{4}-\d{2}-\d{2}-/, '');
        var date = fm.date ? String(fm.date).slice(0, 10) : today();
        if (Object.prototype.toString.call(fm.date) === '[object Date]') date = fm.date.toISOString().slice(0, 10);
        var slug = slugify(title);
        var path = '_posts/' + (folder === 'unfiled' ? '' : folder + '/') + date + '-' + slug + '.md';
        var exists = await getFile(path);
        if (exists) path = path.replace(/\.md$/, '-' + Date.now().toString(36).slice(-4) + '.md');
        if (!fm.layout) fm.layout = 'post';
        if (!fm.date) fm.date = date + ' 09:00:00 +0800';
        if (!fm.categories || !fm.categories.length) fm.categories = ['notes'];
        if (fm.home === undefined) fm.home = true;
        if (fm.toc === undefined) fm.toc = true;
        await putFile(path, stringifyDoc(fm, parsed.body), null, 'studio: 导入《' + title + '》');
        ok++;
      } catch (e) {
        console.warn('导入失败', file.name, e);
      }
    }
    await loadWorkspace();
    setBusy(false);
    toast('已导入 ' + ok + ' 个 Markdown 文件');
  }

  async function exportZip(paths, filename) {
    if (!window.JSZip) { toast('导出组件未加载', 'fail'); return; }
    var docs = state.docs.filter(function (d) { return paths.indexOf(d.path) >= 0; });
    if (!docs.length) { toast('没有可导出的文档', 'fail'); return; }
    var zip = new JSZip();
    docs.forEach(function (d) { zip.file(d.path.replace(/^_posts\//, '').replace(/^_drafts\//, 'drafts/'), stringifyDoc(d.fm || {}, d.body || '')); });
    var blob = await zip.generateAsync({ type: 'blob' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename || 'blog-markdown.zip';
    a.click();
    URL.revokeObjectURL(a.href);
    toast('已导出 ' + docs.length + ' 篇 Markdown');
  }

  function syncMobileView() {
    if (window.innerWidth > 900) {
      $('#studio').removeAttribute('data-mobile');
      $('.sb').classList.remove('open');
      $('.sb').style.cssText = '';
      var ov = $('#sb-overlay');
      ov.classList.remove('show');
      ov.hidden = true;
    } else {
      $('#studio').setAttribute('data-mobile', $('#studio').getAttribute('data-mobile') || 'list');
    }
  }

  // ---------- 事件绑定 ----------
  function bindUI() {
    $('#btn-new').addEventListener('click', function () { openNewDialog(); });
    $('#btn-empty-new').addEventListener('click', function () { openNewDialog(); });
    $('#btn-empty-login').addEventListener('click', function () { oauthLogin(); });
    $('#btn-menu').addEventListener('click', toggleSidebar);
    $('#btn-dash-menu').addEventListener('click', toggleSidebar);
    $('#fab-menu').addEventListener('click', openSidebar);
    $('#btn-sb-close').addEventListener('click', closeSidebar);
    $('#sb-overlay').addEventListener('click', closeSidebar);
    $('#btn-back').addEventListener('click', function () { $('#studio').setAttribute('data-mobile', 'list'); });
    $('#btn-logout').addEventListener('click', function () { if (confirm('退出当前登录？')) logout(); });
    $('#btn-settings').addEventListener('click', openSettings);
    $('#btn-save-settings').addEventListener('click', saveSettings);
    $('#btn-oauth').addEventListener('click', oauthLogin);
    $('#btn-theme').addEventListener('click', toggleTheme);
    $('#btn-folder').addEventListener('click', addFolder);
    $('#btn-new-folder') && $('#btn-new-folder').addEventListener('click', addFolder);
    $('#btn-save').addEventListener('click', function () { saveCurrent('保存'); });
    $('#btn-publish').addEventListener('click', publishCurrent);
    $('#btn-refresh') && $('#btn-refresh').addEventListener('click', loadWorkspace);
    $('#btn-list-refresh').addEventListener('click', loadWorkspace);
    $('#btn-meta-more').addEventListener('click', function () {
      var el = $('#ed-extra'); el.hidden = !el.hidden;
    });
    $('#btn-typography').addEventListener('click', function () {
      var el = $('#typo-panel'); el.hidden = !el.hidden;
    });
    $('#btn-preview-toggle').addEventListener('click', function () {
      var next = state.viewMode === 'split' ? 'preview' : state.viewMode === 'preview' ? 'edit' : 'split';
      setViewMode(next);
    });
    $('#btn-mode').addEventListener('click', function () {
      setViewMode(state.viewMode === 'rich' ? 'edit' : 'rich');
    });
    $('#btn-more').addEventListener('click', moreMenu);

    $('#nav').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-view]');
      if (!btn) return;
      var view = btn.getAttribute('data-view');
      state.view = view;
      state.folder = 'all';
      if (view === 'dashboard') { showDashboard(); return; }
      $('#empty').hidden = true;
      $('#dashboard').hidden = true;
      if (view === 'media') {
        $('#editor').hidden = true;
        $('#dashboard').hidden = true;
      }
      syncNav();
      renderList();
      $('#list-title').textContent = view === 'drafts' ? '草稿' : view === 'media' ? '媒体库' : '全部文章';
      if (window.innerWidth <= 860) $('#studio').setAttribute('data-mobile', 'list');
    });

    $('#search').addEventListener('input', function () {
      state.query = this.value.trim();
      renderList();
    });

    $('#select-all').addEventListener('change', function () {
      var list = docsForView();
      if (this.checked) list.forEach(function (d) { state.selected[d.path] = true; });
      else list.forEach(function (d) { delete state.selected[d.path]; });
      renderList();
    });

    $('#btn-bulk-move').addEventListener('click', function () {
      var paths = Object.keys(state.selected);
      if (!paths.length) return;
      $('#move-hint').textContent = '把 ' + paths.length + ' 篇文档移动到：';
      $('#move-folder').innerHTML = folderOptions(state.folder !== 'all' ? state.folder : 'unfiled');
      $('#dlg-move').showModal();
    });

    $('#btn-bulk-delete').addEventListener('click', function () {
      var paths = Object.keys(state.selected);
      if (!paths.length) return;
      if (confirm('删除选中的 ' + paths.length + ' 篇文档？')) deleteDocs(paths);
    });

    $('#move-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var target = $('#move-folder').value;
      var paths = Object.keys(state.selected);
      $('#dlg-move').close();
      moveDocs(paths, target);
    });

    $('#new-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var form = e.target;
      $('#dlg-new').close();
      createDoc(form);
    });

    $$('[data-close]').forEach(function (b) {
      b.addEventListener('click', function () { b.closest('dialog').close(); });
    });

    $('#btn-dash-media') && $('#btn-dash-media').addEventListener('click', openMediaDialog);
    $('#dash-all') && $('#dash-all').addEventListener('click', showAllList);
    $('#dash-import') && $('#dash-import').addEventListener('click', function () { $('#file-import').click(); });
    $('#dash-export-all') && $('#dash-export-all').addEventListener('click', function () { exportZip(state.docs.map(function (d) { return d.path; }), 'blog-all-markdown.zip'); });
    $('#file-import').addEventListener('change', function () { importFiles(Array.prototype.slice.call(this.files || [])); this.value = ''; });
    $('#btn-bulk-export').addEventListener('click', function () {
      var paths = Object.keys(state.selected);
      if (!paths.length) { toast('先选择文档', 'fail'); return; }
      exportZip(paths, 'blog-selected-markdown.zip');
    });
    $$('.dash-action[data-template]').forEach(function (b) {
      b.addEventListener('click', function () { openNewDialog(b.getAttribute('data-template')); });
    });

    // 编辑器输入
    $('#rich-editor').addEventListener('input', function () {
      setDirty(true);
      var n = this.textContent.replace(/\s/g, '').length;
      $('#ed-count').textContent = n + ' 字 · 约 ' + Math.max(1, Math.round(n / 400)) + ' 分钟';
    });
    $('#md-input').addEventListener('input', function () {
      renderPreview();
      setDirty(true);
      if (state.current) localStorage.setItem('studio_draft:' + state.current.path, JSON.stringify({ title: $('#ed-title').value, body: this.value, at: Date.now() }));
    });
    $('#ed-title').addEventListener('input', function () { setDirty(true); });
    ['ed-date', 'ed-categories', 'ed-tags', 'ed-featured', 'ed-home', 'ed-toc', 'ed-description', 'ed-image', 'ed-series', 'ed-updated', 'ed-canonical'].forEach(function (id) {
      $('#' + id).addEventListener('input', function () { setDirty(true); });
      $('#' + id).addEventListener('change', function () { setDirty(true); });
    });
    $('#ed-folder').addEventListener('change', async function () {
      if (!state.current) return;
      var target = this.value;
      await moveDocs([state.current.path], target);
      setDirty(true);
    });
    ['ty-font', 'ty-size', 'ty-leading', 'ty-width'].forEach(function (id) {
      $('#' + id).addEventListener('input', function () {
        updateTypoOutputs();
        applyPreviewStyle();
        setDirty(true);
      });
    });

    // 工具栏
    $('#toolbar').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-cmd]');
      if (btn) applyCommand(btn.getAttribute('data-cmd'));
    });

    // 图片
    $('#file-image').addEventListener('change', async function () {
      if (this.files && this.files[0]) {
        await uploadImage(this.files[0], state.pendingImageMode);
        this.value = '';
      }
    });
    $('#btn-cover-upload').addEventListener('click', function () {
      state.pendingImageMode = 'cover';
      $('#file-image').click();
    });
    $('#media-upload-btn').addEventListener('click', function () {
      state.pendingImageMode = 'body';
      $('#file-image').click();
    });
    $('#tray-close').addEventListener('click', function () { $('#media-tray').hidden = true; });

    // 拖拽 / 粘贴图片
    $('#md-input').addEventListener('paste', function (e) {
      var item = Array.prototype.slice.call(e.clipboardData ? e.clipboardData.items : []).filter(function (i) { return i.type.indexOf('image/') === 0; })[0];
      if (item) {
        e.preventDefault();
        uploadImage(item.getAsFile(), 'body');
      }
    });
    $('#md-input').addEventListener('dragover', function (e) { e.preventDefault(); });
    $('#md-input').addEventListener('drop', function (e) {
      e.preventDefault();
      var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file && file.type.indexOf('image/') === 0) uploadImage(file, 'body');
    });

    // 快捷键
    document.addEventListener('keydown', function (e) {
      var mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      if (e.key === 's') { e.preventDefault(); if (state.current) saveCurrent('保存'); }
      if (e.key === 'k') { e.preventDefault(); $('#search').focus(); }
      if (e.key === 'b' && document.activeElement === $('#md-input')) { e.preventDefault(); applyCommand('bold'); }
      if (e.key === 'i' && document.activeElement === $('#md-input')) { e.preventDefault(); applyCommand('italic'); }
    });

    window.addEventListener('resize', syncMobileView);
    window.addEventListener('beforeunload', function (e) {
      if (state.dirty) { e.preventDefault(); e.returnValue = ''; }
    });
    document.addEventListener('click', function (e) {
      if (window.innerWidth <= 860 && $('.sb').classList.contains('open') && !e.target.closest('.sb') && !e.target.closest('#btn-menu')) {
        $('.sb').classList.remove('open');
      }
    });
  }

  function moreMenu() {
    if (!state.current) return;
    var action = prompt('输入操作：download（下载）/ history（历史）/ duplicate（复制）/ delete（删除）', 'download');
    if (!action) return;
    action = action.trim().toLowerCase();
    if (action === 'download') {
      var blob = new Blob([stringifyDoc(collectFrontmatter(), $('#md-input').value)], { type: 'text/markdown' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = state.current.path.split('/').pop();
      a.click();
      URL.revokeObjectURL(a.href);
    } else if (action === 'history') {
      window.open('https://github.com/' + REPO + '/commits/' + BRANCH + '/' + encodeURI(state.current.path), '_blank');
    } else if (action === 'duplicate') {
      clipboardDup();
    } else if (action === 'delete') {
      if (confirm('删除《' + (state.current.fm.title || state.current.path) + '》？')) deleteDocs([state.current.path]);
    }
  }

  async function clipboardDup() {
    var fm = collectFrontmatter();
    fm.title = (fm.title || '文档') + ' 副本';
    var body = $('#md-input').value;
    var dir = state.current.path.indexOf('_posts/') === 0 ? state.current.path.split('/').slice(1, -1).join('/') : '';
    var path = state.current.draft ? '_drafts/' + slugify(fm.title) + '.md' : '_posts/' + (dir ? dir + '/' : '') + today() + '-' + slugify(fm.title) + '.md';
    try {
      await putFile(path, stringifyDoc(fm, body), null, 'studio: 复制《' + fm.title + '》');
      await loadWorkspace();
      openDoc(path);
      toast('已复制');
    } catch (e) { toast(e.message || '复制失败', 'fail'); }
  }

  // ---------- 启动 ----------
  function applyTheme() {
    var t = localStorage.getItem(LS.theme) || 'dark';
    document.documentElement.setAttribute('data-theme', t);
    $('#btn-theme').textContent = t === 'light' ? '☀' : '◐';
  }

  async function init() {
    try {
      var m = location.hash.match(/studio_token=([^&]+)/);
      if (m) {
        localStorage.setItem(LS.token, decodeURIComponent(m[1]));
        state.token = decodeURIComponent(m[1]);
        history.replaceState(null, '', location.pathname);
      }
    } catch (e) {}
    applyTheme();
    bindUI();
    syncMobileView();
    if (window.innerWidth > 900 && localStorage.getItem(LS.sidebar) === 'collapsed') $('#studio').classList.add('sb-collapsed');
    if (!state.token) { showLogin(); return; }
    await loadWorkspace();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
