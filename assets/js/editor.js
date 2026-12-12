/* 微光集 · 文章管理（通过 GitHub API 批量修改并提交）
   Token 仅保存在本机浏览器 localStorage，只发送给 api.github.com。 */
(function () {
  'use strict';
  var API = 'https://api.github.com';
  var $ = function (s) { return document.querySelector(s); };
  var state = { token: '', repo: '', branch: 'main', posts: [], selected: new Set() };

  function status(el, msg, cls) {
    if (!el) return;
    el.textContent = msg;
    el.className = 'editor-status' + (cls ? ' ' + cls : '');
  }
  function api(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + state.token,
      'User-Agent': 'weiguang-editor'
    }, opts.headers || {});
    return fetch(API + path, opts).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok) throw new Error((data && data.message) || ('HTTP ' + r.status));
        return data;
      });
    });
  }
  function b64decode(s) { return decodeURIComponent(escape(atob(s.replace(/\n/g, '')))); }
  function b64encode(s) { return btoa(unescape(encodeURIComponent(s))); }

  function splitFrontMatter(text) {
    var m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
    if (!m) return { front: '', body: text, fields: {} };
    var front = m[1];
    var body = text.slice(m[0].length);
    var fields = {};
    front.split(/\r?\n/).forEach(function (line) {
      var mm = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
      if (mm) fields[mm[1]] = mm[2].replace(/^["']|["']$/g, '');
    });
    return { front: front, body: body, fields: fields };
  }
  function parseList(v) {
    if (v == null || v === '') return [];
    v = String(v).trim();
    if (v[0] === '[') return v.replace(/^\[|\]$/g, '').split(',').map(function (s) { return s.trim().replace(/^["']|["']$/g, ''); }).filter(Boolean);
    return v.split(',').map(function (s) { return s.trim().replace(/^["']|["']$/g, ''); }).filter(Boolean);
  }
  function setList(front, key, list) {
    var re = new RegExp('^' + key + ':\\s*.*$', 'm');
    var val = '[' + list.map(function (x) { return JSON.stringify(x); }).join(', ') + ']';
    if (re.test(front)) return front.replace(re, key + ': ' + val);
    return front + '\n' + key + ': ' + val;
  }
  function setScalar(front, key, value) {
    var re = new RegExp('^' + key + ':\\s*.*$', 'm');
    var val = value === '' ? '""' : JSON.stringify(value);
    if (re.test(front)) return front.replace(re, key + ': ' + val);
    return front + '\n' + key + ': ' + val;
  }

  function loadPosts() {
    var st = $('#ed-status');
    state.token = $('#ed-token').value.trim();
    state.repo = $('#ed-repo').value.trim();
    state.branch = $('#ed-branch').value.trim() || 'main';
    if (!state.token) return status(st, '请先填写 GitHub Token', 'err');
    if (!/^[^/]+\/[^/]+$/.test(state.repo)) return status(st, '仓库格式应为 owner/repo', 'err');
    status(st, '加载中…');
    api('/user').then(function (me) {
      if (!me || me.login !== 'lucky95270') throw new Error('仅站主账号 lucky95270 可编辑');
      return api('/repos/' + state.repo + '/git/trees/' + encodeURIComponent(state.branch) + '?recursive=1');
    }).then(function (tree) {
      var files = (tree.tree || []).filter(function (n) { return n.path.indexOf('_posts/') === 0 && /\.md$/.test(n.path); });
      return Promise.all(files.map(function (f) {
        return api('/repos/' + state.repo + '/git/blobs/' + f.sha).then(function (b) {
          var text = b64decode(b.content);
          var fm = splitFrontMatter(text);
          return { path: f.path, sha: f.sha, text: text, front: fm.front, body: fm.body, fields: fm.fields };
        });
      }));
    }).then(function (posts) {
      state.posts = posts.sort(function (a, b) { return String(b.fields.date || '').localeCompare(String(a.fields.date || '')); });
      state.selected.clear();
      renderList();
      $('#ed-list-panel').hidden = false;
      $('#ed-edit-panel').hidden = false;
      $('#ed-new-panel').hidden = false;
      status(st, '已加载 ' + posts.length + ' 篇文章', 'ok');
      loadShowcase().catch(function () {});
    }).catch(function (err) { status(st, '加载失败：' + err.message, 'err'); });
  }

  function renderList() {
    var list = $('#ed-list');
    list.innerHTML = '';
    state.posts.forEach(function (p) {
      var row = document.createElement('label');
      row.className = 'editor-item';
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = state.selected.has(p.path);
      cb.addEventListener('change', function () {
        if (cb.checked) state.selected.add(p.path); else state.selected.delete(p.path);
        $('#ed-count').textContent = state.selected.size + ' 篇已选';
      });
      var title = document.createElement('span');
      title.className = 'ed-title';
      title.textContent = p.fields.title || p.path.split('/').pop();
      var meta = document.createElement('span');
      meta.className = 'ed-meta';
      meta.textContent = (p.fields.date || '').slice(0, 10) + ' · ' + (p.fields.categories || '未分类');
      row.appendChild(cb); row.appendChild(title); row.appendChild(meta);
      list.appendChild(row);
    });
    $('#ed-count').textContent = state.selected.size + ' 篇已选';
  }

  function updateFront(p) {
    var front = p.front;
    var cats = $('#ed-cats').value.trim();
    var add = $('#ed-cats-add').value.trim();
    var del = $('#ed-cats-del').value.trim();
    var tags = $('#ed-tags').value.trim();
    var desc = $('#ed-desc').value.trim();
    var cover = $('#ed-cover').value;
    var list = parseList(p.fields.categories);
    if (cats !== '') list = parseList(cats);
    if (add) list = list.concat(parseList(add).filter(function (x) { return list.indexOf(x) < 0; }));
    if (del) { var d = parseList(del); list = list.filter(function (x) { return d.indexOf(x) < 0; }); }
    if (cats !== '' || add || del) front = setList(front, 'categories', list);
    if (tags !== '') front = setList(front, 'tags', parseList(tags));
    if (desc !== '') front = setScalar(front, 'description', desc);
    if (cover !== '') front = setScalar(front, 'cover', cover);
    return '---\n' + front + '\n---\n' + p.body;
  }

  function save() {
    var st = $('#ed-save-status');
    if (!state.selected.size) return status(st, '请先选择文章', 'err');
    if (!state.token) return status(st, '请先填写 Token 并加载文章', 'err');
    status(st, '提交中…');
    var changes = state.posts.filter(function (p) { return state.selected.has(p.path); }).map(function (p) {
      return { post: p, content: updateFront(p) };
    }).filter(function (c) { return c.content !== c.post.text; });
    if (!changes.length) return status(st, '没有需要保存的改动', 'err');

    var branchRef;
    api('/repos/' + state.repo + '/git/ref/heads/' + encodeURIComponent(state.branch)).then(function (ref) {
      branchRef = ref;
      return api('/repos/' + state.repo + '/git/commits/' + ref.object.sha);
    }).then(function (commit) {
      var baseTree = commit.tree.sha;
      return Promise.all(changes.map(function (c) {
        return api('/repos/' + state.repo + '/git/blobs', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: b64encode(c.content), encoding: 'base64' })
        }).then(function (blob) { return { path: c.post.path, sha: blob.sha, post: c.post, content: c.content }; });
      })).then(function (blobs) {
        var tree = blobs.map(function (b) { return { path: b.path, mode: '100644', type: 'blob', sha: b.sha }; });
        return api('/repos/' + state.repo + '/git/trees', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ base_tree: baseTree, tree: tree })
        }).then(function (t) { return { tree: t, blobs: blobs }; });
      });
    }).then(function (res) {
      return api('/repos/' + state.repo + '/git/commits', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'editor: 批量更新文章分类/标签/简介/封面（' + changes.length + ' 篇）', tree: res.tree.sha, parents: [branchRef.object.sha] })
      }).then(function (commit) { return { commit: commit, blobs: res.blobs }; });
    }).then(function (res) {
      return api('/repos/' + state.repo + '/git/refs/heads/' + encodeURIComponent(state.branch), {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sha: res.commit.sha })
      }).then(function () { return res; });
    }).then(function (res) {
      res.blobs.forEach(function (b) {
        b.post.text = b.content;
        var fm = splitFrontMatter(b.content);
        b.post.front = fm.front; b.post.body = fm.body; b.post.fields = fm.fields;
      });
      renderList();
      status(st, '已保存并提交 ' + res.blobs.length + ' 篇（' + res.commit.sha.slice(0, 7) + '）', 'ok');
    }).catch(function (err) { status(st, '保存失败：' + err.message, 'err'); });
  }

  function sha256Hex(text) {
    var enc = new TextEncoder().encode(text);
    return crypto.subtle.digest('SHA-256', enc).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
    });
  }
  function authorize() {
    var el = document.getElementById('editor');
    if (!el) return;
    var want = el.getAttribute('data-secret') || '';
    var key = '';
    try {
      var m = location.hash.match(/[#&]k=([a-f0-9]+)/i);
      if (m) key = m[1];
      if (!key) key = localStorage.getItem('mg-edit-key') || '';
    } catch (e) {}
    var fail = function () { try { location.replace('/'); } catch (e) {} };
    if (!want || !key) return fail();
    sha256Hex(key).then(function (hex) {
      if (hex !== want) return fail();
      try { localStorage.setItem('mg-edit-key', key); localStorage.setItem('mg-owner', '1'); } catch (e) {}
      if (location.hash) { try { history.replaceState(null, '', location.pathname); } catch (e) {} }
      el.hidden = false;
      init();
    }).catch(fail);
  }
  function commitChanges(changes, message) {
    var branchRef;
    return api('/repos/' + state.repo + '/git/ref/heads/' + encodeURIComponent(state.branch)).then(function (ref) {
      branchRef = ref;
      return api('/repos/' + state.repo + '/git/commits/' + ref.object.sha);
    }).then(function (commit) {
      return Promise.all(changes.map(function (c) {
        return api('/repos/' + state.repo + '/git/blobs', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: b64encode(c.content), encoding: 'base64' })
        }).then(function (blob) { return { c: c, sha: blob.sha }; });
      })).then(function (blobs) {
        var tree = blobs.map(function (b) { return { path: b.c.path, mode: '100644', type: 'blob', sha: b.sha }; });
        return api('/repos/' + state.repo + '/git/trees', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ base_tree: commit.tree.sha, tree: tree })
        }).then(function (t) { return { tree: t, blobs: blobs }; });
      });
    }).then(function (res) {
      return api('/repos/' + state.repo + '/git/commits', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: message, tree: res.tree.sha, parents: [branchRef.object.sha] })
      }).then(function (commit) { return { commit: commit, blobs: res.blobs }; });
    }).then(function (res) {
      return api('/repos/' + state.repo + '/git/refs/heads/' + encodeURIComponent(state.branch), {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sha: res.commit.sha })
      }).then(function () { return res; });
    });
  }

  function slugify(text) {
    return text.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'post-' + Date.now();
  }

  function createPost() {
    var st = $('#ed-new-status');
    var title = $('#ed-new-title').value.trim();
    var date = $('#ed-new-date').value || new Date().toISOString().slice(0, 10);
    var cats = $('#ed-new-cats').value.trim();
    var desc = $('#ed-new-desc').value.trim();
    if (!title) return status(st, '请填写标题', 'err');
    if (!state.token) return status(st, '请先填写 Token 并加载文章', 'err');
    var slug = slugify(title);
    var path = '_posts/' + date + '-' + slug + '.md';
    var front = '---\nlayout: post\ntitle: ' + JSON.stringify(title) + '\ndate: ' + date + ' 10:00:00 +0800\ndescription: ' + JSON.stringify(desc) + '\n';
    if (cats) front += 'categories: [' + parseList(cats).map(function (c) { return JSON.stringify(c); }).join(', ') + ']\n';
    front += 'tags: []\ntoc: true\n---\n\n在这里开始写正文。\n';
    status(st, '创建中…');
    commitChanges([{ path: path, content: front }], 'editor: 新建文章《' + title + '》').then(function () {
      status(st, '已创建并提交，正在刷新…', 'ok');
      setTimeout(loadPosts, 1200);
    }).catch(function (err) { status(st, '创建失败：' + err.message, 'err'); });
  }

  function deletePosts() {
    var st = $('#ed-save-status');
    if (!state.selected.size) return status(st, '请先选择文章', 'err');
    if (!confirm('确定删除选中的 ' + state.selected.size + ' 篇文章？')) return;
    var paths = state.posts.filter(function (p) { return state.selected.has(p.path); }).map(function (p) { return p.path; });
    status(st, '删除中…');
    var branchRef;
    api('/repos/' + state.repo + '/git/ref/heads/' + encodeURIComponent(state.branch)).then(function (ref) {
      branchRef = ref;
      return api('/repos/' + state.repo + '/git/commits/' + ref.object.sha);
    }).then(function (commit) {
      var tree = paths.map(function (p) { return { path: p, mode: '100644', type: 'blob', sha: null }; });
      return api('/repos/' + state.repo + '/git/trees', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base_tree: commit.tree.sha, tree: tree })
      });
    }).then(function (t) {
      return api('/repos/' + state.repo + '/git/commits', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'editor: 删除文章（' + paths.length + ' 篇）', tree: t.sha, parents: [branchRef.object.sha] })
      });
    }).then(function (commit) {
      return api('/repos/' + state.repo + '/git/refs/heads/' + encodeURIComponent(state.branch), {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sha: commit.sha })
      });
    }).then(function () {
      state.posts = state.posts.filter(function (p) { return paths.indexOf(p.path) < 0; });
      state.selected.clear();
      renderList();
      status(st, '已删除 ' + paths.length + ' 篇', 'ok');
    }).catch(function (err) { status(st, '删除失败：' + err.message, 'err'); });
  }

  function loadShowcase() {
    return Promise.all([
      api('/repos/' + state.repo + '/contents/_data/projects.json?ref=' + encodeURIComponent(state.branch)),
      api('/repos/' + state.repo + '/contents/_data/showcase.yml?ref=' + encodeURIComponent(state.branch)).catch(function () { return null; })
    ]).then(function (res) {
      var projects = JSON.parse(b64decode(res[0].content));
      var checked = {};
      if (res[1]) {
        var yml = b64decode(res[1].content);
        yml.split(/\r?\n/).forEach(function (line) {
          var m = line.match(/^\s*-\s*(.+?)\s*$/);
          if (m) checked[m[1].replace(/^["']|["']$/g, '')] = true;
        });
      }
      var list = $('#ed-showcase-list');
      list.innerHTML = '';
      projects.forEach(function (p) {
        var row = document.createElement('label');
        row.className = 'editor-item';
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = p.full_name;
        cb.checked = !!checked[p.full_name];
        var name = document.createElement('span');
        name.className = 'ed-title';
        name.textContent = p.full_name;
        var meta = document.createElement('span');
        meta.className = 'ed-meta';
        meta.textContent = p.language || '';
        row.appendChild(cb); row.appendChild(name); row.appendChild(meta);
        list.appendChild(row);
      });
      $('#ed-showcase-panel').hidden = false;
    });
  }

  function saveShowcase() {
    var st = $('#ed-showcase-status');
    var names = [];
    $$('#ed-showcase-list input[type="checkbox"]').forEach(function (cb) { if (cb.checked) names.push(cb.value); });
    var yml = '# 博客要展示的仓库（在这里增删即可）\nrepos:\n' + names.map(function (n) { return '  - ' + n; }).join('\n') + '\n';
    status(st, '保存中…');
    commitChanges([{ path: '_data/showcase.yml', content: yml }], 'editor: 更新博客展示的项目（' + names.length + ' 个）')
      .then(function () { status(st, '已保存 ' + names.length + ' 个仓库，等待 Pages 构建', 'ok'); })
      .catch(function (err) { status(st, '保存失败：' + err.message, 'err'); });
  }

  function init() {
    var load = $('#ed-load');
    if (!load) return;
    load.addEventListener('click', loadPosts);
    $('#ed-select-all').addEventListener('click', function () {
      state.posts.forEach(function (p) { state.selected.add(p.path); });
      $$('#ed-list input[type="checkbox"]').forEach(function (cb) { cb.checked = true; });
      $('#ed-count').textContent = state.selected.size + ' 篇已选';
    });
    $('#ed-select-none').addEventListener('click', function () {
      state.selected.clear();
      $$('#ed-list input[type="checkbox"]').forEach(function (cb) { cb.checked = false; });
      $('#ed-count').textContent = '0 篇已选';
    });
    $('#ed-save').addEventListener('click', save);
    $('#ed-create').addEventListener('click', createPost);
    $('#ed-delete').addEventListener('click', deletePosts);
    $('#ed-showcase-save').addEventListener('click', saveShowcase);
    try {
      var saved = localStorage.getItem('mg-editor-token');
      if (saved) $('#ed-token').value = saved;
    } catch (e) {}
    $('#ed-token').addEventListener('change', function () {
      try { localStorage.setItem('mg-editor-token', $('#ed-token').value.trim()); } catch (e) {}
    });
  }
  function $$(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', authorize);
  else authorize();
})();
