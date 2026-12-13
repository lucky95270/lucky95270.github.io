// Studio AI 私有模型配置与对话代理
// AppKey 仅保存在 Cloudflare 私有 KV，不进入公开仓库；默认不返回给浏览器。
const TEST_PROMPT = '你是什么厂商的大模型？具体型号和版本是什么？回答必须简短精准，只回复一句话，格式：我是「厂商」的「模型名 版本」。';
const KNOWN_VENDORS = [
  ['DeepSeek', /deepseek|深度求索/i], ['OpenAI', /openai|open ai|gpt-|chatgpt/i], ['Kimi / Moonshot', /kimi|moonshot|月之暗面/i],
  ['Anthropic', /anthropic|claude/i], ['Google', /google|gemini|bard/i], ['阿里云', /通义|qwen|aliyun|阿里/i],
  ['百度', /文心|ernie|baidu|百度/i], ['智谱', /智谱|glm|chatglm/i], ['腾讯', /混元|hunyuan|腾讯/i],
  ['字节跳动', /豆包|doubao|字节/i], ['xAI', /grok|xai/i], ['Mistral', /mistral/i], ['Meta', /llama|meta/i]
];
function cors(origin, env) {
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const ok = origin && allowed.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin : (allowed[0] || '*'),
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}
function json(body, status, origin, env) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(origin, env) } });
}
async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function isOwnerToken(token, env) {
  if (!token || !/^(gh[pousr]_|github_pat_)/i.test(token)) return false;
  const key = 'ghtoken:' + await sha256(token);
  const cached = await env.STUDIO_AI_CONFIG.get(key);
  if (cached === '1') return true;
  const res = await fetch('https://api.github.com/user', {
    headers: { Authorization: 'Bearer ' + token, 'User-Agent': 'studio-ai', Accept: 'application/vnd.github+json' }
  });
  if (!res.ok) return false;
  const user = await res.json();
  const ok = user.login === (env.OWNER_LOGIN || 'lucky95270');
  if (ok) await env.STUDIO_AI_CONFIG.put(key, '1', { expirationTtl: 600 });
  return ok;
}
async function auth(request, env) {
  const h = request.headers.get('Authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!token) return false;
  if (env.STUDIO_ADMIN_KEY && token === env.STUDIO_ADMIN_KEY) return true;
  return isOwnerToken(token, env);
}
function safeConfig(cfg) {
  return {
    models: (cfg.models || []).map(m => ({
      id: m.id, vendor: m.vendor, model: m.model, base: m.base,
      hasKey: !!m.key, keyHint: m.key ? '••••' + String(m.key).slice(-4) : '',
      lastTest: m.lastTest || null, createdAt: m.createdAt || null, updatedAt: m.updatedAt || null
    })),
    activeId: cfg.activeId || ''
  };
}
function migrate(raw) {
  if (raw && Array.isArray(raw.models)) return raw;
  const models = [];
  if (raw && Array.isArray(raw.providers)) {
    for (const p of raw.providers) {
      for (const model of (p.models || [])) {
        models.push({ id: (p.id + '-' + String(model).replace(/[^a-z0-9_-]/gi, '-')).slice(0, 80), vendor: p.name || p.id, model, base: p.base, key: p.key || '', createdAt: new Date().toISOString() });
      }
    }
  }
  return { models, activeId: models[0] ? models[0].id : '' };
}
async function readConfig(env) {
  const raw = await env.STUDIO_AI_CONFIG.get('config');
  if (!raw) return { models: [], activeId: '' };
  try { return migrate(JSON.parse(raw)); } catch { return { models: [], activeId: '' }; }
}
function detectVendor(sample) {
  for (const [name, re] of KNOWN_VENDORS) if (re.test(sample)) return name;
  return '';
}
function detectModel(sample, fallback) {
  const quoted = [];
  const qre = /[「"“']([^」"”']+)[」"”']/g;
  let qm;
  while ((qm = qre.exec(sample))) if (qm[1] && quoted.indexOf(qm[1].trim()) < 0) quoted.push(qm[1].trim());
  if (quoted.length >= 2) return quoted[1].slice(0, 80);
  const modelRe = /(?:gpt|deepseek|kimi|moonshot|claude|gemini|qwen|glm|llama|mistral|grok|ernie|hunyuan|doubao|chatgpt)/i;
  const found = quoted.find(q => modelRe.test(q));
  if (found) return found.slice(0, 80);
  const patterns = [
    /[「"“']([^」"”']*(?:gpt|deepseek|kimi|claude|gemini|qwen|glm|llama|mistral|grok|ernie|hunyuan|doubao|chatgpt)[^」"”']*)[」"”']/i,
    /(?:model|模型)[:：]\s*([A-Za-z0-9][A-Za-z0-9._ -]{1,60})/i
  ];
  for (const re of patterns) {
    const m = sample.match(re);
    if (m && m[1]) return m[1].trim().slice(0, 80);
  }
  return fallback ? String(fallback).slice(0, 80) : '';
}
function detectVersion(sample) {
  const m = sample.match(/(?:v|version|版本)\s*([0-9]+(?:\.[0-9A-Za-z-]+){0,4})/i) || sample.match(/\b([0-9]+\.[0-9]+(?:\.[0-9]+)?(?:[-.][A-Za-z0-9]+)?)\b/);
  return m ? m[1] : '';
}
async function callProvider(entry, messages, env, extra) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Number(env.MODEL_TIMEOUT_MS || 60000));
  try {
    const res = await fetch(entry.base.replace(/\/$/, '') + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + entry.key },
      body: JSON.stringify(Object.assign({ model: entry.model, messages, stream: false }, extra || {})),
      signal: ctrl.signal
    });
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
    return { res, data };
  } finally { clearTimeout(timer); }
}

// ---------- sync room helpers ----------
function emptyRoom() {
  return { rev: 0, sessions: [], dirs: [], categories: [], trash: [], tombstones: [], trashTombstones: [], leases: {}, updatedAt: Date.now() };
}
function roomTicket(env, login) {
  const ticket = 't_' + [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
  return env.STUDIO_AI_CONFIG.put('ticket:' + ticket, JSON.stringify({ login, exp: Date.now() + 120000 }), { expirationTtl: 180 }).then(() => ticket);
}
async function roomTicketLogin(env, ticket) {
  if (!ticket || !/^t_[a-f0-9]{48}$/.test(ticket)) return '';
  const raw = await env.STUDIO_AI_CONFIG.get('ticket:' + ticket);
  if (!raw) return '';
  await env.STUDIO_AI_CONFIG.delete('ticket:' + ticket);
  try { const t = JSON.parse(raw); return t.exp > Date.now() ? t.login : ''; } catch { return ''; }
}
function ghHeaders(token) {
  return { Authorization: 'Bearer ' + token, 'User-Agent': 'studio-ai', Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' };
}
async function ghApi(token, path, opts) {
  const res = await fetch('https://api.github.com' + path, Object.assign({ headers: ghHeaders(token) }, opts || {}));
  const text = await res.text();
  let data; try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  return { res, data };
}
function repoConfig(env) {
  return env.STUDIO_AI_CONFIG.get('privateRepos', { type: 'json' }).then(v => Array.isArray(v) ? v : [{ name: 'studio-private-data', description: 'Studio AI 私人聊天数据仓库（仅本人可见）', primary: true, createdAt: new Date().toISOString() }]);
}
async function saveRepoConfig(env, list) { await env.STUDIO_AI_CONFIG.put('privateRepos', JSON.stringify(list)); }
async function ensurePrivateRepo(token, owner, item) {
  const repo = item.name.replace(/^[^/]+\//, '');
  const r = await ghApi(token, '/repos/' + owner + '/' + repo);
  if (r.res.ok) return r.data;
  if (r.res.status !== 404) throw new Error(r.data.message || ('GitHub ' + r.res.status));
  const c = await ghApi(token, '/user/repos', { method: 'POST', body: JSON.stringify({ name: repo, private: true, description: item.description || 'Studio AI 私人聊天数据', auto_init: true }) });
  if (!c.res.ok) throw new Error(c.data.message || ('GitHub ' + c.res.status));
  return c.data;
}
function b64encode(str) { const bytes = new TextEncoder().encode(str); let bin = ''; for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]); return btoa(bin); }
function b64decode(str) { const bin = atob(str.replace(/\s+/g, '')); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new TextDecoder().decode(bytes); }


// ---------- per-session private repo layout ----------
const REPO_LAYOUT = 'chats/<目录路径>/<会话ID>.json';
function safeRepoName(name, fallback) {
  const s = String(name == null ? '' : name).replace(/[\u0000-\u001f]/g, '').replace(/[\\/:*?"<>|#%{}^~\[\]]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 48).replace(/^\.+$/, '');
  return s || fallback || '未命名';
}
function buildDirPathMap(dirs) {
  const list = Array.isArray(dirs) ? dirs : [];
  const byParent = new Map();
  list.forEach(d => {
    if (!d || !d.id) return;
    const key = String(d.parentId || '');
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(d);
  });
  const paths = {};
  const visited = new Set();
  function walk(parent, prefix) {
    const arr = byParent.get(parent) || [];
    const used = new Set();
    arr.forEach(d => {
      if (visited.has(d.id)) return;
      visited.add(d.id);
      const base = safeRepoName(d.name, '目录');
      let seg = base, n = 2;
      while (used.has(seg)) { seg = base + '-' + String(d.id).slice(-4) + (n > 2 ? '-' + n : ''); n++; }
      used.add(seg);
      const path = prefix ? (prefix + '/' + seg) : seg;
      paths[d.id] = path;
      walk(d.id, path);
    });
  }
  walk('', '');
  return paths;
}
function repoSessionPath(dirPath, sessionId) {
  const id = safeRepoName(sessionId, 'session');
  return dirPath ? ('chats/' + dirPath + '/' + id + '.json') : ('chats/' + id + '.json');
}
async function textHash(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function readRepoBlob(token, owner, name, sha) {
  const r = await ghApi(token, '/repos/' + owner + '/' + name + '/git/blobs/' + sha);
  if (!r.res.ok) throw new Error(r.data.message || ('GitHub ' + r.res.status));
  return b64decode(r.data.content || '');
}
async function repoTreeInfo(token, owner, name) {
  const repo = await ghApi(token, '/repos/' + owner + '/' + name);
  if (!repo.res.ok) throw new Error(repo.data.message || ('GitHub ' + repo.res.status));
  if (!repo.data.private) throw new Error('repo_not_private');
  const branch = repo.data.default_branch || 'main';
  const ref = await ghApi(token, '/repos/' + owner + '/' + name + '/git/ref/heads/' + encodeURIComponent(branch));
  if (!ref.res.ok) throw new Error(ref.data.message || ('GitHub ' + ref.res.status));
  const commit = await ghApi(token, '/repos/' + owner + '/' + name + '/git/commits/' + ref.data.object.sha);
  if (!commit.res.ok) throw new Error(commit.data.message || ('GitHub ' + commit.res.status));
  const tree = await ghApi(token, '/repos/' + owner + '/' + name + '/git/trees/' + commit.data.tree.sha + '?recursive=1');
  if (!tree.res.ok) throw new Error(tree.data.message || ('GitHub ' + tree.res.status));
  return { repo: repo.data, branch, head: ref.data.object.sha, treeSha: commit.data.tree.sha, entries: tree.data.tree || [] };
}
async function syncRepoFiles(env, token, owner, name, state, force) {
  state = state && typeof state === 'object' ? state : {};
  const sessions = Array.isArray(state.sessions) ? state.sessions.filter(s => s && s.id) : [];
  const dirs = Array.isArray(state.dirs) ? state.dirs.filter(d => d && d.id) : [];
  const categories = Array.isArray(state.categories) ? state.categories.filter(c => c && c.id) : [];
  const trash = Array.isArray(state.trash) ? state.trash.filter(x => x && x.id) : [];
  const tombstones = Array.isArray(state.tombstones) ? state.tombstones : [];
  const info = await repoTreeInfo(token, owner, name);
  const existing = new Map((info.entries || []).filter(x => x.type === 'blob').map(x => [x.path, x.sha]));
  const managedExisting = [...existing.keys()].filter(p => p.startsWith('chats/') || p.startsWith('trash/') || p === 'studio-index.json' || p === 'studio-data.json');
  const existingChats = managedExisting.filter(p => p.startsWith('chats/')).length;
  if (!sessions.length && !trash.length && !tombstones.length && existingChats > 0 && !force) {
    return { refused: true, reason: 'refuse_empty_sync', existingChats };
  }
  const dirPaths = buildDirPathMap(dirs);
  const files = new Map();
  const index = {
    version: 2,
    layout: REPO_LAYOUT,
    updatedAt: new Date().toISOString(),
    dirs: dirs,
    categories: categories,
    dirPaths: dirPaths,
    trashSummary: trash.map(t => ({ id: t.id, type: t.type, deletedAt: t.deletedAt || 0, sessionId: t.sessionId || '' })),
    tombstones: tombstones
  };
  sessions.forEach(s => {
    const dirPath = dirPaths[s.dirId] || '';
    const file = Object.assign({}, s, { directoryPath: dirPath, savedAt: new Date().toISOString() });
    files.set(repoSessionPath(dirPath, s.id), JSON.stringify(file, null, 2));
  });
  trash.forEach(t => {
    const path = (t.type === 'session' ? 'trash/sessions/' : 'trash/messages/') + safeRepoName(t.id, 'trash') + '.json';
    files.set(path, JSON.stringify(t, null, 2));
  });
  const stateHash = await textHash(JSON.stringify({ sessions, dirs, categories, trash, tombstones, layout: 2 }));
  index.stateHash = stateHash;
  files.set('studio-index.json', JSON.stringify(index, null, 2));
  // unchanged shortcut (also preserves deliberate manual deletion of individual session files)
  if (!force && existing.has('studio-index.json') && !existing.has('studio-data.json')) {
    try {
      const oldIndex = JSON.parse(await readRepoBlob(token, owner, name, existing.get('studio-index.json')));
      if (oldIndex && oldIndex.stateHash === stateHash) {
        return { unchanged: true, sessions: sessions.length, files: files.size, existingChats };
      }
    } catch (e) {}
  }
  const treeEntries = [];
  files.forEach((content, path) => treeEntries.push({ path, mode: '100644', type: 'blob', content }));
  managedExisting.forEach(path => { if (!files.has(path)) treeEntries.push({ path, mode: '100644', type: 'blob', sha: null }); });
  if (!treeEntries.length) return { unchanged: true, sessions: sessions.length, files: files.size };
  const treeRes = await ghApi(token, '/repos/' + owner + '/' + name + '/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: info.treeSha, tree: treeEntries }) });
  if (!treeRes.res.ok) throw new Error(treeRes.data.message || ('GitHub tree ' + treeRes.res.status));
  const commitRes = await ghApi(token, '/repos/' + owner + '/' + name + '/git/commits', { method: 'POST', body: JSON.stringify({ message: 'studio: 同步聊天数据（' + sessions.length + ' 个会话 / ' + trash.length + ' 个回收站项）', tree: treeRes.data.sha, parents: [info.head] }) });
  if (!commitRes.res.ok) throw new Error(commitRes.data.message || ('GitHub commit ' + commitRes.res.status));
  const upd = await ghApi(token, '/repos/' + owner + '/' + name + '/git/refs/heads/' + encodeURIComponent(info.branch), { method: 'PATCH', body: JSON.stringify({ sha: commitRes.data.sha, force: false }) });
  if (!upd.res.ok) throw new Error(upd.data.message || ('GitHub ref ' + upd.res.status));
  return { commit: commitRes.data.sha, sessions: sessions.length, files: files.size, trash: trash.length, migrated: existing.has('studio-data.json') };
}
async function readRepoFiles(token, owner, name) {
  const info = await repoTreeInfo(token, owner, name);
  const entries = info.entries || [];
  const byPath = new Map(entries.filter(x => x.type === 'blob').map(x => [x.path, x.sha]));
  let index = null;
  if (byPath.has('studio-index.json')) {
    try { index = JSON.parse(await readRepoBlob(token, owner, name, byPath.get('studio-index.json'))); } catch (e) {}
  }
  if (!index && byPath.has('studio-data.json')) {
    try {
      const old = JSON.parse(await readRepoBlob(token, owner, name, byPath.get('studio-data.json')));
      return old.state || old;
    } catch (e) {}
  }
  const sessions = [];
  for (const [path, sha] of byPath) {
    if (!path.startsWith('chats/') || !path.endsWith('.json')) continue;
    try { const obj = JSON.parse(await readRepoBlob(token, owner, name, sha)); if (obj && obj.id && Array.isArray(obj.messages)) sessions.push(obj); } catch (e) {}
  }
  const trash = [];
  for (const [path, sha] of byPath) {
    if (!path.startsWith('trash/') || !path.endsWith('.json')) continue;
    try { const obj = JSON.parse(await readRepoBlob(token, owner, name, sha)); if (obj && obj.id) trash.push(obj); } catch (e) {}
  }
  return { version: 2, savedAt: index && index.updatedAt, dirs: (index && index.dirs) || [], categories: (index && index.categories) || [], sessions, trash, tombstones: (index && index.tombstones) || [] };
}

export class ChatRoom {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }
  async load() {
    let st = await this.ctx.storage.get('state');
    if (!st || typeof st !== 'object') st = emptyRoom();
    st.sessions = Array.isArray(st.sessions) ? st.sessions : [];
    st.dirs = Array.isArray(st.dirs) ? st.dirs : [];
    st.categories = Array.isArray(st.categories) ? st.categories : [];
    st.trash = Array.isArray(st.trash) ? st.trash : [];
    st.tombstones = Array.isArray(st.tombstones) ? st.tombstones : [];
    st.trashTombstones = Array.isArray(st.trashTombstones) ? st.trashTombstones : [];
    st.leases = st.leases && typeof st.leases === 'object' ? st.leases : {};
    const now = Date.now();
    Object.keys(st.leases).forEach(k => { if (!st.leases[k] || st.leases[k].until < now) delete st.leases[k]; });
    return st;
  }
  async save(st) { st.updatedAt = Date.now(); await this.ctx.storage.put('state', st); }
  broadcast(obj) {
    const data = JSON.stringify(obj);
    this.ctx.getWebSockets().forEach(ws => { try { ws.send(data); } catch (e) {} });
  }
  async handleWs(request) {
    const pair = new WebSocketPair();
    const client = pair[0], server = pair[1];
    this.ctx.acceptWebSocket(server);
    try { server.send(JSON.stringify({ type: 'state', state: await this.load() })); } catch (e) {}
    return new Response(null, { status: 101, webSocket: client });
  }
  async applyOp(op) {
    if (!op || typeof op !== 'object') return null;
    const st = await this.load();
    const now = Date.now();
    if (op.type === 'reset') {
      const fresh = emptyRoom();
      await this.save(fresh);
      this.broadcast({ type: 'state', state: fresh });
      return fresh;
    }
    if (op.type === 'lease') {
      const sid = String(op.sessionId || '');
      if (!sid) return null;
      const cur = st.leases[sid];
      if (op.action === 'release') {
        if (!cur || cur.clientId === op.clientId) delete st.leases[sid];
      } else if (!cur || cur.clientId === op.clientId || cur.until < now) {
        st.leases[sid] = { clientId: String(op.clientId || ''), until: now + 45000, at: now };
      }
      await this.save(st);
      this.broadcast({ type: 'state', state: st });
      return st;
    }
    if (op.type === 'sync') {
      const incoming = op.state && typeof op.state === 'object' ? op.state : {};
      // tombstones
      (incoming.tombstones || []).forEach(id => {
        id = String(id || ''); if (!id) return;
        st.sessions = st.sessions.filter(s => s.id !== id);
        if (!st.tombstones.includes(id)) st.tombstones.push(id);
      });
      (incoming.restored || []).forEach(id => { id = String(id || ''); if (id) st.tombstones = st.tombstones.filter(x => x !== id); });
      // sessions
      const map = new Map(st.sessions.map(s => [s.id, s]));
      (incoming.sessions || []).forEach(s => {
        if (!s || !s.id) return;
        map.set(s.id, mergeSession(map.get(s.id), s));
      });
      st.sessions = Array.from(map.values()).filter(s => !st.tombstones.includes(s.id));
      // dirs/categories/trash: union by id, newer wins
      function mergeList(a, b) {
        const m = new Map((a || []).map(x => [x.id, x]));
        (b || []).forEach(x => { if (!x || !x.id) return; const old = m.get(x.id); if (!old || (x.updatedAt || 0) >= (old.updatedAt || 0)) m.set(x.id, x); });
        return Array.from(m.values());
      }
      st.dirs = mergeList(st.dirs, incoming.dirs);
      st.categories = mergeList(st.categories, incoming.categories);
      st.trashTombstones = Array.from(new Set([].concat(st.trashTombstones || [], incoming.trashTombstones || []).map(String)));
      st.trash = mergeList(st.trash, incoming.trash).filter(x => !st.trashTombstones.includes(String(x.id)));
      // leases preserved
      st.rev = Number(st.rev || 0) + 1;
      await this.save(st);
      this.broadcast({ type: 'state', state: st });
      return st;
    }
    if (op.type === 'restore') {
      const ids = new Set((op.ids || []).map(String));
      st.tombstones = st.tombstones.filter(x => !ids.has(String(x)));
      st.rev = Number(st.rev || 0) + 1;
      await this.save(st);
      this.broadcast({ type: 'state', state: st });
      return st;
    }
    if (op.type === 'purge') {
      // remove trash item permanently (client also does locally)
      const ids = new Set((op.ids || []).map(String));
      st.trash = st.trash.filter(x => !ids.has(String(x.id)));
      st.trashTombstones = Array.from(new Set([].concat(st.trashTombstones || [], Array.from(ids))));
      st.rev = Number(st.rev || 0) + 1;
      await this.save(st);
      this.broadcast({ type: 'state', state: st });
      return st;
    }
    return null;
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/ws' || url.pathname === '/sync/ws') {
      if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return new Response('upgrade required', { status: 426 });
      return this.handleWs(request);
    }
    if (url.pathname === '/state') {
      const st = await this.load();
      return new Response(JSON.stringify({ ok: true, state: st }), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    }
    if (url.pathname === '/lease/check') {
      let body; try { body = await request.json(); } catch { body = {}; }
      const st = await this.load();
      const lease = st.leases[String(body.sessionId || '')];
      const ok = !!(lease && lease.clientId === String(body.clientId || '') && Number(lease.until) > Date.now());
      return new Response(JSON.stringify({ ok, lease: lease || null }), { status: ok ? 200 : 409, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    }
    if (url.pathname === '/op') {
      let body; try { body = await request.json(); } catch { return new Response(JSON.stringify({ ok: false, error: 'invalid_json' }), { status: 400, headers: { 'Content-Type': 'application/json' } }); }
      const st = await this.applyOp(body);
      return new Response(JSON.stringify({ ok: true, state: st }), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    }
    return new Response('not found', { status: 404 });
  }
  async webSocketMessage(ws, message) {
    let op; try { op = JSON.parse(typeof message === 'string' ? message : new TextDecoder().decode(message)); } catch { return; }
    await this.applyOp(op);
  }
  async webSocketClose(ws, code, reason) { try { ws.close(code, reason); } catch (e) {} }
}
function mergeSession(a, b) {
  if (!a) return normalizeSession(b);
  const delSource = Number(b.updatedAt || 0) >= Number(a.updatedAt || 0) ? b : a;
  const dels = new Set((delSource.deletedMessages || []).map(String));
  const map = new Map();
  [...(a.messages || []), ...(b.messages || [])].forEach(m => {
    if (!m || !m.id || dels.has(String(m.id))) return;
    const old = map.get(m.id);
    if (!old || (Number(m.updatedAt || m.at || 0) >= Number(old.updatedAt || old.at || 0))) map.set(m.id, m);
  });
  const newer = (Number(b.updatedAt || 0) >= Number(a.updatedAt || 0)) ? b : a;
  const merged = normaliseMeta(a, newer);
  merged.messages = Array.from(map.values()).sort((x, y) => Number(x.at || 0) - Number(y.at || 0));
  merged.deletedMessages = Array.from(dels);
  merged.updatedAt = Math.max(Number(a.updatedAt || 0), Number(b.updatedAt || 0));
  return normalizeSession(merged);
}
function normaliseMeta(a, b) {
  return Object.assign({}, a, b, { id: String(b.id || a.id) });
}
function normalizeSession(s) {
  if (!s || !s.id) return s;
  const out = Object.assign({}, s);
  out.id = String(s.id);
  out.title = String(s.title || '新对话');
  out.messages = Array.isArray(s.messages) ? s.messages.filter(m => m && m.id).map(m => Object.assign({}, m, { id: String(m.id), at: Number(m.at) || Date.now(), content: String(m.content == null ? '' : m.content) })) : [];
  out.createdAt = Number(s.createdAt) || Date.now();
  out.updatedAt = Number(s.updatedAt) || out.createdAt;
  out.dirId = s.dirId || '';
  out.categoryId = s.categoryId || '';
  out.tags = Array.isArray(s.tags) ? s.tags.map(String) : [];
  out.deletedMessages = Array.isArray(s.deletedMessages) ? s.deletedMessages.map(String) : [];
  return out;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin, env) });
    const url = new URL(request.url);
    if (url.pathname === '/health') return json({ ok: true, service: 'studio-ai' }, 200, origin, env);
    if (request.method === 'GET' && url.pathname === '/sync/ws') {
      const login = await roomTicketLogin(env, url.searchParams.get('ticket') || '');
      if (!login) return json({ ok: false, error: 'invalid_ticket' }, 401, origin, env);
      const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName('owner:' + login));
      return stub.fetch(request);
    }
    if (!(await auth(request, env))) return json({ ok: false, error: 'unauthorized' }, 401, origin, env);
    if (request.method === 'POST' && url.pathname === '/sync/ticket') {
      const login = env.OWNER_LOGIN || 'lucky95270';
      return json({ ok: true, ticket: await roomTicket(env, login), expiresIn: 120 }, 200, origin, env);
    }
    if (request.method === 'GET' && url.pathname === '/sync/state') {
      const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName('owner:' + (env.OWNER_LOGIN || 'lucky95270')));
      const r = await stub.fetch(new Request('https://room/state'));
      const d = await r.json();
      return json({ ok: true, state: d.state }, 200, origin, env);
    }
    if (request.method === 'POST' && url.pathname === '/sync/op') {
      let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
      const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName('owner:' + (env.OWNER_LOGIN || 'lucky95270')));
      const r = await stub.fetch(new Request('https://room/op', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }));
      const d = await r.json();
      return json({ ok: true, state: d.state }, 200, origin, env);
    }
    if (request.method === 'GET' && url.pathname === '/private/repos') {
      const list = await repoConfig(env);
      return json({ ok: true, repos: list }, 200, origin, env);
    }
    if (request.method === 'POST' && url.pathname === '/private/repos') {
      let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
      const name = String(body.name || '').trim();
      if (!/^[A-Za-z0-9._-]{1,90}$/.test(name)) return json({ ok: false, error: 'invalid_name' }, 400, origin, env);
      const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
      try {
        const repo = await ensurePrivateRepo(token, env.OWNER_LOGIN || 'lucky95270', { name, description: body.description || '' });
        if (!repo.private) return json({ ok: false, error: 'repo_not_private' }, 400, origin, env);
        const list = await repoConfig(env);
        if (!list.some(x => x.name === name)) list.push({ name, description: repo.description || body.description || '', primary: list.length === 0, createdAt: new Date().toISOString(), url: repo.html_url });
        await saveRepoConfig(env, list);
        return json({ ok: true, repo, repos: list }, 200, origin, env);
      } catch (e) { return json({ ok: false, error: String(e.message || e) }, 400, origin, env); }
    }
    if (url.pathname.startsWith('/private/repos/')) {
      const name = decodeURIComponent(url.pathname.split('/')[3] || '');
      const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
      const list = await repoConfig(env);
      const item = list.find(x => x.name === name);
      if (!item) return json({ ok: false, error: 'repo_not_configured' }, 404, origin, env);
      if (request.method === 'PATCH') {
        let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
        try {
          const r = await ghApi(token, '/repos/' + (env.OWNER_LOGIN || 'lucky95270') + '/' + name, { method: 'PATCH', body: JSON.stringify({ description: String(body.description || ''), private: true }) });
          if (!r.res.ok) throw new Error(r.data.message || ('GitHub ' + r.res.status));
          if (body.description !== undefined) item.description = String(body.description || '');
          if (body.primary === true) { list.forEach(x => { x.primary = x.name === name; }); }
          await saveRepoConfig(env, list);
          return json({ ok: true, repos: list }, 200, origin, env);
        } catch (e) { return json({ ok: false, error: String(e.message || e) }, 400, origin, env); }
      }
      if (request.method === 'DELETE') {
        const next = list.filter(x => x.name !== name);
        if (item.primary && next[0]) next[0].primary = true;
        await saveRepoConfig(env, next);
        return json({ ok: true, repos: next }, 200, origin, env);
      }
      if (request.method === 'POST' && url.pathname.endsWith('/sync')) {
        let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
        try {
          const owner = env.OWNER_LOGIN || 'lucky95270';
          const result = await syncRepoFiles(env, token, owner, name, body.state || {}, !!body.force);
          if (result.refused) return json({ ok: false, error: result.reason, message: '仓库里已有会话文件，但本次状态为空；已拒绝用空数据覆盖私有仓库' }, 409, origin, env);
          if (result.commit) {
            item.lastSync = new Date().toISOString(); item.lastCommit = result.commit; await saveRepoConfig(env, list);
          }
          return json(Object.assign({ ok: true, repos: list }, result), 200, origin, env);
        } catch (e) { return json({ ok: false, error: String(e.message || e) }, 400, origin, env); }
      }
      if (request.method === 'GET' && url.pathname.endsWith('/data')) {
        try {
          const owner = env.OWNER_LOGIN || 'lucky95270';
          const state = await readRepoFiles(token, owner, name);
          return json({ ok: true, data: { version: 2, state: state } }, 200, origin, env);
        } catch (e) { return json({ ok: false, error: String(e.message || e) }, 400, origin, env); }
      }
    }

    if (request.method === 'GET' && url.pathname === '/config') {
      return json({ ok: true, config: safeConfig(await readConfig(env)) }, 200, origin, env);
    }
    if (request.method === 'GET' && url.pathname === '/key') {
      const cfg = await readConfig(env);
      const m = (cfg.models || []).find(x => x.id === url.searchParams.get('id'));
      if (!m || !m.key) return json({ ok: false, error: 'missing_key' }, 404, origin, env);
      return json({ ok: true, key: m.key }, 200, origin, env);
    }
    if (request.method === 'POST' && url.pathname === '/config') {
      let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
      const current = await readConfig(env);
      const oldMap = {}; (current.models || []).forEach(m => oldMap[m.id] = m);
      const incoming = Array.isArray(body.models) ? body.models : [];
      const now = new Date().toISOString();
      const models = incoming.map(m => {
        const old = oldMap[m.id] || {};
        let key = old.key || '';
        if (typeof m.key === 'string') key = m.key === '__DELETE__' ? '' : (m.key.trim() ? m.key.trim() : key);
        return { id: String(m.id || old.id || '').slice(0, 80), vendor: String(m.vendor || old.vendor || '').slice(0, 80), model: String(m.model || old.model || '').slice(0, 140), base: String(m.base || old.base || '').slice(0, 300), key, lastTest: m.lastTest || old.lastTest || null, createdAt: old.createdAt || now, updatedAt: now };
      }).filter(m => m.id && m.vendor && m.model && m.base);
      const cfg = { models, activeId: body.activeId || current.activeId || (models[0] && models[0].id) || '' };
      await env.STUDIO_AI_CONFIG.put('config', JSON.stringify(cfg));
      return json({ ok: true, config: safeConfig(cfg) }, 200, origin, env);
    }
    if (request.method === 'POST' && url.pathname === '/test') {
      let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
      const cfg = await readConfig(env);
      const m = (cfg.models || []).find(x => x.id === body.id);
      if (!m) return json({ ok: false, error: 'model_not_found' }, 404, origin, env);
      const key = typeof body.key === 'string' && body.key.trim() ? body.key.trim() : m.key;
      if (!key) return json({ ok: false, error: 'missing_key' }, 400, origin, env);
      const started = Date.now();
      try {
        const { res, data } = await callProvider({ base: m.base, model: m.model, key }, [{ role: 'user', content: TEST_PROMPT }], env, { max_tokens: 200, temperature: 0 });
        if (!res.ok) return json({ ok: false, status: res.status, error: (data && data.error && (data.error.message || data.error)) || 'provider_error' }, 200, origin, env);
        const sample = (data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
        const vendor = detectVendor(sample), modelName = detectModel(sample, ''), version = detectVersion(sample);
        return json({ ok: true, latency: Date.now() - started, sample, detected: { vendor, model: modelName, version, complete: !!(vendor && modelName) }, configured: { vendor: m.vendor, model: m.model } }, 200, origin, env);
      } catch (e) { return json({ ok: false, error: e.name === 'AbortError' ? 'timeout' : String(e.message || e) }, 200, origin, env); }
    }
    if (request.method === 'POST' && url.pathname === '/chat') {
      let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
      if (body.sessionId) {
        const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName('owner:' + (env.OWNER_LOGIN || 'lucky95270')));
        const lr = await stub.fetch(new Request('https://room/lease/check', { method: 'POST', body: JSON.stringify({ sessionId: body.sessionId, clientId: body.clientId || '' }), headers: { 'Content-Type': 'application/json' } }));
        if (!lr.ok) return json({ ok: false, error: 'session_locked', message: 'another terminal is sending in this session' }, 409, origin, env);
      }
      const cfg = await readConfig(env);
      const m = (cfg.models || []).find(x => x.id === body.modelId);
      if (!m) return json({ ok: false, error: 'model_not_found' }, 404, origin, env);
      if (!m.key) return json({ ok: false, error: 'missing_key' }, 400, origin, env);
      if (body.stream) {
        const ctrl = new AbortController();
        const onAbort = () => ctrl.abort();
        request.signal.addEventListener('abort', onAbort);
        const timer = setTimeout(() => ctrl.abort(), Math.max(30000, Number(env.MODEL_TIMEOUT_MS || 60000) * 2));
        try {
          const upstream = await fetch(m.base.replace(/\/$/, '') + '/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + m.key },
            body: JSON.stringify({ model: m.model, messages: body.messages || [], stream: true, temperature: body.temperature ?? 0.7 }),
            signal: ctrl.signal
          });
          if (!upstream.ok) {
            clearTimeout(timer); request.signal.removeEventListener('abort', onAbort);
            const text = await upstream.text();
            let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
            return json({ ok: false, status: upstream.status, error: (data && data.error && (data.error.message || data.error)) || 'provider_error' }, 200, origin, env);
          }
          return new Response(upstream.body, {
            status: 200,
            headers: {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache, no-transform',
              ...cors(origin, env)
            }
          });
        } catch (e) {
          clearTimeout(timer); request.signal.removeEventListener('abort', onAbort);
          return json({ ok: false, error: e.name === 'AbortError' ? 'timeout' : String(e.message || e) }, 200, origin, env);
        }
      }
      try {
        const { res, data } = await callProvider(m, body.messages || [], env, { temperature: body.temperature ?? 0.7 });
        if (!res.ok) return json({ ok: false, status: res.status, error: (data && data.error && (data.error.message || data.error)) || 'provider_error' }, 200, origin, env);
        return json({ ok: true, modelId: m.id, vendor: m.vendor, model: m.model, content: data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content || '', usage: data && data.usage || null }, 200, origin, env);
      } catch (e) { return json({ ok: false, error: e.name === 'AbortError' ? 'timeout' : String(e.message || e) }, 200, origin, env); }
    }
    return json({ ok: false, error: 'not_found' }, 404, origin, env);
  }
};
