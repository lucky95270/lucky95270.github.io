#!/usr/bin/env node
/* 受保护私有用户存储 HTTP API 回归（node:sqlite 模拟 D1，mock GitHub Contents API，不触达线上） */
import { DatabaseSync } from 'node:sqlite';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handlePublicStorage } from '../functions/api/public/storage/[[path]].js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TEST_ORIGIN = 'https://lucky95270-blog.pages.dev';
const TEST_SALT = 'public-storage-test-salt-0123456789';
const COOKIE_NAME = '__Host-public_auth_session';
const STORAGE_TOKEN = 'test-secret-token';

function exec(sqlite, sql, params = []) {
  const s = String(sql).trim();
  const info = sqlite.prepare(sql).run(...params);
  const isSelect = /^(?:SELECT|PRAGMA|WITH|EXPLAIN)\b/i.test(s);
  if (!isSelect) return { success: true, results: [], meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
  return { success: true, results: sqlite.prepare(sql).all(...params), meta: { changes: 0, last_row_id: 0 } };
}

function makeDb() {
  const sqlite = new DatabaseSync(':memory:');
  const wrap = (sql, params) => ({
    _sql: sql,
    _params: params,
    bind(...args) { return wrap(sql, args); },
    async first(col) {
      const row = sqlite.prepare(sql).get(...params);
      return row === undefined ? null : (col ? row[col] : row);
    },
    async all() { return exec(sqlite, sql, params); },
    async run() { return exec(sqlite, sql, params); }
  });
  return {
    sqlite,
    prepare(sql) { return wrap(sql, []); },
    async batch(list) {
      sqlite.exec('BEGIN');
      try {
        const out = list.map((item) => exec(sqlite, item._sql, item._params));
        sqlite.exec('COMMIT');
        return out;
      } catch (error) {
        try { sqlite.exec('ROLLBACK'); } catch (e) {}
        throw error;
      }
    },
    async exec(sql) { sqlite.exec(sql); return { count: 1 }; }
  };
}

const db = makeDb();
for (const name of readdirSync(path.join(ROOT, 'migrations')).filter((n) => /^\d{4}_.*\.sql$/.test(n)).sort()) {
  db.sqlite.exec(readFileSync(path.join(ROOT, 'migrations', name), 'utf8'));
}

function makeEnv(extra = {}) {
  return {
    ANALYTICS_DB: db,
    PUBLIC_AUTH_SALT: TEST_SALT,
    USER_STORAGE_REPO: 'acme/private-vault',
    USER_STORAGE_TOKEN: STORAGE_TOKEN,
    USER_STORAGE_BRANCH: 'main',
    USER_STORAGE_ROOT: 'tenants',
    ...extra
  };
}

const seedNow = Date.now();
db.sqlite.prepare(`INSERT OR IGNORE INTO mt_tenants (
  id, name, slug, contact_name, contact_email, contact_phone, domain, plan_id, status,
  quotas_json, settings_json, cancel_at_period_end, created_by, created_at, updated_at
) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
  .run('tenant_b', '第二租户', 'tenant-b', '', 'b@example.test', '', '', 'plan_free', 'active', '{}', '{}', 0, 'test', seedNow, seedNow);

function addUser(tenantId, id, email) {
  db.sqlite.prepare(`INSERT INTO mt_tenant_users (
    id, tenant_id, nickname, email, password_hash, role_id, user_type, status, must_change_password,
    tags_json, level_id, growth_value, remark, invited_by, created_at, updated_at
  ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, tenantId, id, email, '', 'role_tenant_default_reader', 'reader', 'active', 0, '[]', '', 0, '', '', seedNow, seedNow);
}
addUser('tenant_default', 'user_alice', 'alice@example.test');
addUser('tenant_default', 'user_bob', 'bob@example.test');
addUser('tenant_b', 'user_carol', 'carol@example.test');

function hashSessionToken(token) {
  return createHash('sha256').update('public-session:' + token).digest('hex');
}
function csrfFor(token) {
  return createHmac('sha256', TEST_SALT).update('public-csrf:v1:' + token).digest('base64url');
}
function makeSession(tenantId, userId) {
  const token = randomBytes(32).toString('base64url');
  const ts = Date.now();
  db.sqlite.prepare(`INSERT INTO public_sessions (
    token_hash, tenant_id, user_id, expires_at, revoked_at, created_at, last_seen_at, ip_hash, user_agent
  ) VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(hashSessionToken(token), tenantId, userId, ts + 3600 * 1000, null, ts, ts, '', 'public-storage-test');
  return { token, cookie: COOKIE_NAME + '=' + token, csrf: csrfFor(token), tenantId, userId };
}

const alice = makeSession('tenant_default', 'user_alice');
const bob = makeSession('tenant_default', 'user_bob');
const carol = makeSession('tenant_b', 'user_carol');

function createFakeGitHub(options = {}) {
  const state = {
    isPrivate: options.private !== false,
    branch: options.branch || 'main',
    files: new Map(),
    calls: [],
    sequence: 0,
    token: options.token || STORAGE_TOKEN
  };
  function json(status, payload, headers = {}) {
    return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  }
  function decodePath(encoded) {
    return encoded.split('/').map((part) => decodeURIComponent(part)).join('/');
  }
  async function fetchImpl(url, init = {}) {
    const parsed = new URL(url);
    const method = String(init.method || 'GET').toUpperCase();
    const headers = init.headers || {};
    const body = init.body ? JSON.parse(init.body) : null;
    state.calls.push({ method, url: String(url), path: parsed.pathname, headers, body });
    if (headers.Authorization !== 'Bearer ' + state.token) return json(401, { message: 'Bad credentials' });
    const repoBase = '/repos/acme/private-vault';
    if (parsed.pathname === repoBase && method === 'GET') {
      return json(200, { full_name: 'acme/private-vault', private: state.isPrivate });
    }
    if (parsed.pathname.startsWith(repoBase + '/git/blobs/') && method === 'GET') {
      const sha = decodeURIComponent(parsed.pathname.slice((repoBase + '/git/blobs/').length));
      const entry = [...state.files.values()].find((item) => item.sha === sha);
      if (!entry) return json(404, { message: 'Not Found' });
      return json(200, { sha, encoding: 'base64', content: Buffer.from(entry.bytes).toString('base64') });
    }
    const contentsPrefix = repoBase + '/contents/';
    if (parsed.pathname.startsWith(contentsPrefix)) {
      const filePath = decodePath(parsed.pathname.slice(contentsPrefix.length));
      if (method === 'GET') {
        const entry = state.files.get(filePath);
        if (entry) {
          return json(200, {
            type: 'file',
            name: filePath.split('/').pop(),
            path: filePath,
            sha: entry.sha,
            size: entry.bytes.length,
            encoding: 'base64',
            content: Buffer.from(entry.bytes).toString('base64')
          });
        }
        const prefix = filePath + '/';
        const items = [];
        const dirs = new Set();
        for (const [storedPath, stored] of state.files.entries()) {
          if (!storedPath.startsWith(prefix)) continue;
          const rest = storedPath.slice(prefix.length);
          const slash = rest.indexOf('/');
          if (slash < 0) {
            items.push({ type: 'file', name: rest, path: storedPath, sha: stored.sha, size: stored.bytes.length });
          } else {
            const dir = rest.slice(0, slash);
            if (!dirs.has(dir)) {
              dirs.add(dir);
              items.push({ type: 'dir', name: dir, path: prefix + dir, sha: '', size: 0 });
            }
          }
        }
        if (!items.length) return json(404, { message: 'Not Found' });
        return json(200, items);
      }
      if (method === 'PUT') {
        if (!body || body.branch !== state.branch) return json(422, { message: 'branch is invalid' });
        const existing = state.files.get(filePath);
        if (existing && !body.sha) return json(422, { message: 'sha is required for updates' });
        if (existing && body.sha !== existing.sha) return json(409, { message: 'sha does not match' });
        if (!existing && body.sha) return json(409, { message: 'file does not exist' });
        const bytes = Buffer.from(String(body.content || ''), 'base64');
        const sha = 'blob-' + (++state.sequence);
        state.files.set(filePath, { bytes: new Uint8Array(bytes), sha });
        return json(existing ? 200 : 201, { content: { path: filePath, sha }, commit: { sha: 'commit-' + state.sequence } });
      }
      if (method === 'DELETE') {
        if (!body || body.branch !== state.branch) return json(422, { message: 'branch is invalid' });
        const existing = state.files.get(filePath);
        if (!existing) return json(404, { message: 'Not Found' });
        if (body.sha !== existing.sha) return json(409, { message: 'sha does not match' });
        state.files.delete(filePath);
        return json(200, { commit: { sha: 'delete-commit-' + (++state.sequence) }, content: null });
      }
    }
    return json(404, { message: 'Not Found' });
  }
  return { state, fetchImpl };
}

async function withGlobalFetch(mock, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = mock;
  try { return await fn(); } finally { globalThis.fetch = original; }
}

async function callStorage(fake, method, endpoint, body, session, options = {}) {
  const url = (options.baseUrl || TEST_ORIGIN) + '/api/public/storage' + endpoint;
  const headers = {
    'User-Agent': 'public-storage-test',
    Origin: TEST_ORIGIN
  };
  if (body !== undefined && !options.noContentType) headers['Content-Type'] = 'application/json';
  if (session && session.cookie) headers.Cookie = session.cookie;
  if (session && session.csrf && method !== 'GET' && options.sendCsrf !== false) {
    headers['X-CSRF-Token'] = Object.prototype.hasOwnProperty.call(options, 'csrf') ? options.csrf : session.csrf;
  }
  Object.assign(headers, options.headers || {});
  if (Object.prototype.hasOwnProperty.call(options, 'origin')) {
    if (options.origin === null) delete headers.Origin;
    else headers.Origin = options.origin;
  }
  let payload;
  if (body !== undefined) payload = options.rawBody ? String(body) : JSON.stringify(body);
  const request = new Request(url, { method, headers, body: payload });
  const run = async () => {
    const response = await handlePublicStorage(request, options.env || makeEnv());
    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await response.json() : await response.text();
    return { status: response.status, data, headers: response.headers, response };
  };
  return fake ? withGlobalFetch(fake.fetchImpl, run) : run();
}

let pass = 0;
let fail = 0;
const failures = [];
function assert(condition, message) {
  if (!condition) throw new Error(message || 'assertion failed');
}
function assertEqual(actual, expected, message) {
  if (actual !== expected) throw new Error(`${message || 'not equal'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
async function test(name, fn) {
  try {
    await fn();
    pass += 1;
    console.log('  ✓ ' + name);
  } catch (error) {
    fail += 1;
    failures.push({ name, error });
    console.log('  ✗ ' + name);
    console.log(String(error.stack || error).split('\n').slice(0, 6).join('\n'));
  }
}

await test('健康检查与 CORS credentials / OPTIONS 预检', async () => {
  const fake = createFakeGitHub();
  const health = await callStorage(fake, 'GET', '/health', undefined, undefined);
  assertEqual(health.status, 200, 'health status');
  assertEqual(health.data.service, 'public-storage', 'health service');
  const info = await callStorage(fake, 'GET', '', undefined, undefined);
  assertEqual(info.status, 200, 'root info status');

  const preflight = await callStorage(fake, 'OPTIONS', '/file?path=notes/a.txt', undefined, undefined);
  assertEqual(preflight.status, 204, 'preflight status');
  assertEqual(preflight.headers.get('access-control-allow-origin'), TEST_ORIGIN, 'preflight ACAO');
  assertEqual(preflight.headers.get('access-control-allow-credentials'), 'true', 'preflight credentials');
  assert(preflight.headers.get('access-control-allow-methods').includes('PUT'), 'preflight methods');
  assert(preflight.headers.get('access-control-allow-methods').includes('DELETE'), 'preflight delete');
  assert((preflight.headers.get('access-control-allow-headers') || '').toLowerCase().includes('x-csrf-token'), 'preflight CSRF header allowed');
  assertEqual(preflight.headers.get('cache-control'), 'no-store', 'preflight no-store');

  const deniedPreflight = await callStorage(fake, 'OPTIONS', '/list', undefined, undefined, { origin: 'https://evil.example' });
  assertEqual(deniedPreflight.status, 403, 'denied preflight status');
  assertEqual(deniedPreflight.headers.get('access-control-allow-origin'), null, 'denied preflight must not echo ACAO');
  const localPreflight = await callStorage(fake, 'OPTIONS', '/list', undefined, undefined, { origin: 'http://localhost:5173' });
  assertEqual(localPreflight.status, 403, 'localhost origin denied on production host');
  assertEqual(localPreflight.headers.get('access-control-allow-origin'), null, 'localhost preflight must not echo ACAO');

  const list = await callStorage(fake, 'GET', '/list', undefined, alice, { headers: { Origin: TEST_ORIGIN } });
  assertEqual(list.status, 200, 'list with allowed origin');
  assertEqual(list.headers.get('access-control-allow-origin'), TEST_ORIGIN, 'response ACAO');
  assertEqual(list.headers.get('access-control-allow-credentials'), 'true', 'response credentials');
  assertEqual(list.headers.get('cache-control'), 'no-store', 'response no-store');
  assertEqual(list.headers.get('x-content-type-options'), 'nosniff', 'response nosniff');
  assertEqual(list.headers.get('referrer-policy'), 'no-referrer', 'response referrer-policy');
  assertEqual(list.headers.get('vary'), 'Origin', 'response Vary');

  const evil = await callStorage(fake, 'GET', '/list', undefined, alice, { origin: 'https://evil.example' });
  assertEqual(evil.status, 403, 'denied origin request');
  assertEqual(evil.data.error, 'forbidden_origin', 'denied origin code');
  assertEqual(evil.headers.get('access-control-allow-origin'), null, 'denied origin no ACAO');

  const customOrigin = 'https://preview.example.test';
  const customEnv = makeEnv({ PUBLIC_AUTH_ALLOWED_ORIGINS: customOrigin });
  const custom = await callStorage(fake, 'GET', '/list', undefined, alice, { env: customEnv, origin: customOrigin });
  assertEqual(custom.status, 200, 'configured extra origin');
  assertEqual(custom.headers.get('access-control-allow-origin'), customOrigin, 'configured extra origin ACAO');

  const sameOrigin = await callStorage(fake, 'GET', '/list', undefined, alice, {
    baseUrl: 'https://blog.custom.test',
    origin: 'https://blog.custom.test'
  });
  assertEqual(sameOrigin.status, 200, 'same-origin custom host');
});

await test('缺少/无效/过期/撤销/封禁会话与 Bearer 均被拒绝', async () => {
  const fake = createFakeGitHub();
  assertEqual((await callStorage(fake, 'GET', '/list')).status, 401, 'missing cookie');
  const bad = { cookie: COOKIE_NAME + '=not-a-valid-token-000000000000000000000000000', csrf: '' };
  assertEqual((await callStorage(fake, 'GET', '/list', undefined, bad)).status, 401, 'invalid cookie');
  const bearer = await callStorage(fake, 'GET', '/list', undefined, undefined, { headers: { Authorization: 'Bearer ' + alice.token } });
  assertEqual(bearer.status, 401, 'bearer token must not authenticate');

  const expiring = makeSession('tenant_default', 'user_alice');
  db.sqlite.prepare('UPDATE public_sessions SET expires_at=? WHERE token_hash=?').run(Date.now() - 1000, hashSessionToken(expiring.token));
  assertEqual((await callStorage(fake, 'GET', '/list', undefined, expiring)).status, 401, 'expired session');

  const revoked = makeSession('tenant_default', 'user_alice');
  db.sqlite.prepare('UPDATE public_sessions SET revoked_at=? WHERE token_hash=?').run(Date.now(), hashSessionToken(revoked.token));
  assertEqual((await callStorage(fake, 'GET', '/list', undefined, revoked)).status, 401, 'revoked session');

  db.sqlite.prepare("UPDATE mt_tenant_users SET status='banned' WHERE id='user_bob'").run();
  assertEqual((await callStorage(fake, 'GET', '/list', undefined, bob)).status, 401, 'banned user');
  db.sqlite.prepare("UPDATE mt_tenant_users SET status='active' WHERE id='user_bob'").run();

  db.sqlite.prepare("UPDATE mt_tenant_users SET deleted_at=? WHERE id='user_bob'").run(Date.now());
  assertEqual((await callStorage(fake, 'GET', '/list', undefined, bob)).status, 401, 'deleted user');
  db.sqlite.prepare("UPDATE mt_tenant_users SET deleted_at=NULL WHERE id='user_bob'").run();

  db.sqlite.prepare("UPDATE mt_tenants SET status='suspended' WHERE id='tenant_b'").run();
  assertEqual((await callStorage(fake, 'GET', '/list', undefined, carol)).status, 401, 'suspended tenant');
  db.sqlite.prepare("UPDATE mt_tenants SET status='expired' WHERE id='tenant_b'").run();
  assertEqual((await callStorage(fake, 'GET', '/list', undefined, carol)).status, 401, 'expired tenant');
  db.sqlite.prepare("UPDATE mt_tenants SET status='active' WHERE id='tenant_b'").run();
});

await test('写/删 CSRF 校验（缺失、错误、正确）与算法一致性', async () => {
  const fake = createFakeGitHub();
  const missing = await callStorage(fake, 'PUT', '/file?path=csrf/a.txt', { content: 'x' }, alice, { sendCsrf: false });
  assertEqual(missing.status, 403, 'missing CSRF status');
  assertEqual(missing.data.error, 'csrf_required', 'missing CSRF code');
  assertEqual(fake.state.files.size, 0, 'missing CSRF must not write');

  const wrong = await callStorage(fake, 'PUT', '/file?path=csrf/a.txt', { content: 'x' }, alice, { csrf: 'wrong-csrf-token' });
  assertEqual(wrong.status, 403, 'wrong CSRF status');
  assertEqual(wrong.data.error, 'csrf_invalid', 'wrong CSRF code');
  assertEqual(fake.state.files.size, 0, 'wrong CSRF must not write');

  const forged = await callStorage(fake, 'PUT', '/file?path=csrf/a.txt', { content: 'x' }, alice, { csrf: alice.token });
  assertEqual(forged.status, 403, 'session token is not a valid CSRF token');

  const ok = await callStorage(fake, 'PUT', '/file?path=csrf/a.txt', { content: 'x' }, alice);
  assertEqual(ok.status, 200, 'valid CSRF write');
  assert(fake.state.files.has('tenants/tenant_default/users/user_alice/csrf/a.txt'), 'written under session user path');

  const noDeleteCsrf = await callStorage(fake, 'DELETE', '/file?path=csrf/a.txt', undefined, alice, { sendCsrf: false });
  assertEqual(noDeleteCsrf.status, 403, 'delete without CSRF');
  assert(fake.state.files.has('tenants/tenant_default/users/user_alice/csrf/a.txt'), 'delete without CSRF must not remove');
  const del = await callStorage(fake, 'DELETE', '/file?path=csrf/a.txt', undefined, alice);
  assertEqual(del.status, 200, 'delete with CSRF');
  assertEqual(del.data.deleted, true, 'delete result');
});

await test('写删操作按用户限流并保护上游 GitHub 配额', async () => {
  addUser('tenant_default', 'user_rate_limit', 'rate.limit@example.test');
  const rateUser = makeSession('tenant_default', 'user_rate_limit');
  const fake = createFakeGitHub();
  const limitedEnv = makeEnv({ PUBLIC_STORAGE_WRITE_RATE_LIMIT: '2', PUBLIC_STORAGE_WRITE_RATE_WINDOW_SEC: '60' });
  const r1 = await callStorage(fake, 'PUT', '/file?path=rate/1.txt', { content: 'a' }, rateUser, { env: limitedEnv });
  assertEqual(r1.status, 200, 'rate write 1');
  const r2 = await callStorage(fake, 'PUT', '/file?path=rate/2.txt', { content: 'b' }, rateUser, { env: limitedEnv });
  assertEqual(r2.status, 200, 'rate write 2');
  const r3 = await callStorage(fake, 'PUT', '/file?path=rate/3.txt', { content: 'c' }, rateUser, { env: limitedEnv });
  assertEqual(r3.status, 429, 'rate write 3 limited');
  assertEqual(r3.data.error, 'too_many_attempts', 'rate write error code');
  assert(Number(r3.headers.get('retry-after')) >= 1, 'rate write Retry-After');
  assert(!fake.state.files.has('tenants/tenant_default/users/user_rate_limit/rate/3.txt'), 'rate-limited write must not reach GitHub');
  const del = await callStorage(fake, 'DELETE', '/file?path=rate/1.txt', undefined, rateUser, { env: limitedEnv });
  assertEqual(del.status, 429, 'rate-limited delete');
  assert(fake.state.files.has('tenants/tenant_default/users/user_rate_limit/rate/1.txt'), 'rate-limited delete must keep file');
  const readEnv = makeEnv({ PUBLIC_STORAGE_READ_RATE_LIMIT: '2', PUBLIC_STORAGE_READ_RATE_WINDOW_SEC: '60' });
  assertEqual((await callStorage(fake, 'GET', '/list', undefined, rateUser, { env: readEnv })).status, 200, 'read rate 1');
  assertEqual((await callStorage(fake, 'GET', '/list', undefined, rateUser, { env: readEnv })).status, 200, 'read rate 2');
  const readLimited = await callStorage(fake, 'GET', '/file?path=rate/1.txt', undefined, rateUser, { env: readEnv });
  assertEqual(readLimited.status, 429, 'read rate 3 limited');
  assertEqual(readLimited.data.error, 'too_many_attempts', 'read rate error code');
  assert(Number(readLimited.headers.get('retry-after')) >= 1, 'read rate Retry-After');
});

await test('文本/base64 文件增删改查、目录列表与冲突/大小/格式错误', async () => {
  const fake = createFakeGitHub();
  const body = {
    content: '你好，私有存储\n',
    encoding: 'text',
    tenantId: 'tenant_b',
    userId: 'user_carol'
  };
  const created = await callStorage(fake, 'PUT', '/file?path=notes/hello.txt', body, alice);
  assertEqual(created.status, 200, 'create text status: ' + JSON.stringify(created.data));
  assertEqual(created.data.created, true, 'created flag');
  assertEqual(created.data.path, 'notes/hello.txt', 'relative response path');
  assert(fake.state.files.has('tenants/tenant_default/users/user_alice/notes/hello.txt'), 'client tenant/user must be ignored');
  assert(!fake.state.files.has('tenants/tenant_b/users/user_carol/notes/hello.txt'), 'forged tenant/user path must not be used');

  const readText = await callStorage(fake, 'GET', '/file?path=notes/hello.txt', undefined, alice);
  assertEqual(readText.status, 200, 'read text');
  assertEqual(readText.data.encoding, 'text', 'read text encoding');
  assertEqual(readText.data.content, body.content, 'read text content');
  assertEqual(readText.data.text, body.content, 'read text field');
  assertEqual(readText.data.sha, created.data.sha, 'read sha');
  assertEqual(readText.data.name, 'hello.txt', 'read name');

  const readBase64 = await callStorage(fake, 'GET', '/file?path=notes/hello.txt&encoding=base64', undefined, alice);
  assertEqual(readBase64.status, 200, 'read text as base64');
  assertEqual(readBase64.data.encoding, 'base64', 'encoding base64');
  assertEqual(readBase64.data.content, Buffer.from(body.content, 'utf8').toString('base64'), 'base64 content');
  assertEqual(readBase64.data.base64, readBase64.data.content, 'base64 field');

  const direct = await callStorage(fake, 'GET', '/notes/hello.txt', undefined, alice);
  assertEqual(direct.status, 200, 'direct route read');
  assertEqual(direct.data.content, body.content, 'direct route content');

  assertEqual((await callStorage(fake, 'GET', '/file?path=notes/hello.txt&encoding=hex', undefined, alice)).status, 400, 'invalid encoding');

  const badConflict = await callStorage(fake, 'PUT', '/file?path=notes/hello.txt', { content: '更新', sha: 'wrong-sha' }, alice);
  assertEqual(badConflict.status, 409, 'stale sha conflict');
  assertEqual(badConflict.data.error, 'storage_conflict', 'conflict code');

  const updated = await callStorage(fake, 'POST', '/write?path=notes/hello.txt', { content: '更新内容' }, alice);
  assertEqual(updated.status, 200, 'overwrite status');
  assertEqual(updated.data.created, false, 'overwrite created flag');
  assertEqual((await callStorage(fake, 'GET', '/file?path=notes/hello.txt', undefined, alice)).data.content, '更新内容', 'overwrite content');

  const binary = Buffer.from([0, 1, 2, 127, 128, 253, 254, 255]);
  const binPut = await callStorage(fake, 'PUT', '/file?path=media/pixel.bin', {
    content: binary.toString('base64'),
    encoding: 'base64'
  }, alice);
  assertEqual(binPut.status, 200, 'base64 write');
  assertEqual(binPut.data.size, binary.length, 'base64 write size');
  const binGet = await callStorage(fake, 'GET', '/file?path=media/pixel.bin&encoding=base64', undefined, alice);
  assertEqual(binGet.status, 200, 'base64 read');
  assertEqual(binGet.data.content, binary.toString('base64'), 'binary exact round-trip');
  assert(Buffer.from(fake.state.files.get('tenants/tenant_default/users/user_alice/media/pixel.bin').bytes).equals(binary), 'stored bytes exact');

  assertEqual((await callStorage(fake, 'PUT', '/file?path=bad.bin', { content: '%%%', encoding: 'base64' }, alice)).status, 400, 'invalid base64');
  assertEqual((await callStorage(fake, 'PUT', '/file?path=bad.txt', { encoding: 'text' }, alice)).status, 400, 'missing content');
  assertEqual((await callStorage(fake, 'PUT', '/file?path=bad.txt', { content: 123 }, alice)).status, 400, 'non-string text content');

  const rootList = await callStorage(fake, 'GET', '/list', undefined, alice);
  assertEqual(rootList.status, 200, 'root list');
  assertEqual(rootList.data.entries.map((e) => e.name).join(','), 'media,notes', 'root list sorted with dirs');
  assertEqual(rootList.data.entries.find((e) => e.name === 'notes').type, 'dir', 'dir type');
  assert(rootList.data.entries.every((e) => !e.path.startsWith('tenants/')), 'list must expose relative paths only');
  const notesList = await callStorage(fake, 'GET', '/list?path=notes', undefined, alice);
  assertEqual(notesList.status, 200, 'subdir list');
  assertEqual(notesList.data.path, 'notes', 'subdir path');
  assert(notesList.data.entries.some((e) => e.path === 'notes/hello.txt' && e.type === 'file'), 'subdir entry relative path');
  assert(!JSON.stringify(notesList.data).includes('tenants/tenant_default'), 'internal path leaked in list');

  const missing = await callStorage(fake, 'GET', '/file?path=notes/missing.txt', undefined, alice);
  assertEqual(missing.status, 404, 'missing file status');
  assertEqual(missing.data.error, 'storage_not_found', 'missing file code');

  const del = await callStorage(fake, 'DELETE', '/file?path=notes/hello.txt', undefined, alice);
  assertEqual(del.status, 200, 'delete status');
  assertEqual(del.data.deleted, true, 'delete true');
  assertEqual((await callStorage(fake, 'GET', '/file?path=notes/hello.txt', undefined, alice)).status, 404, 'deleted file gone');
  const delAgain = await callStorage(fake, 'DELETE', '/file?path=notes/hello.txt', undefined, alice);
  assertEqual(delAgain.status, 200, 'idempotent delete status');
  assertEqual(delAgain.data.deleted, false, 'delete missing false');

  const tooLarge = await callStorage(fake, 'PUT', '/file?path=big.txt', { content: 'a'.repeat(1024 * 1024 + 32) }, alice);
  assertEqual(tooLarge.status, 413, 'oversized body status');
  assertEqual(tooLarge.data.error, 'body_too_large', 'oversized body code');

  const wrongType = await callStorage(fake, 'PUT', '/file?path=x.txt', 'plain', alice, { rawBody: true, noContentType: true });
  assertEqual(wrongType.status, 415, 'non-JSON content type');
  const badJson = await callStorage(fake, 'PUT', '/file?path=x.txt', '{bad-json', alice, { rawBody: true });
  assertEqual(badJson.status, 400, 'invalid JSON status');
  assertEqual((await callStorage(fake, 'PUT', '/file?path=x.txt', [], alice)).status, 400, 'array body');
  assertEqual((await callStorage(fake, 'GET', '/write?path=x.txt', undefined, alice)).status, 405, 'method not allowed');
});

await test('路径穿越与非法路径全部拒绝，不产生越界文件', async () => {
  const fake = createFakeGitHub();
  const invalid = [
    '../escape.txt',
    'a/../../escape.txt',
    '/absolute.txt',
    'a\\b.txt',
    'a//b.txt',
    '.hidden',
    'trail/',
    'bad%2e%2e/escape.txt',
    'a/\u0000b.txt',
    'a'.repeat(250) + '.txt'
  ];
  for (const p of invalid) {
    const q = encodeURIComponent(p);
    const put = await callStorage(fake, 'PUT', '/file?path=' + q, { content: 'x' }, alice);
    assertEqual(put.status, 400, 'invalid path put ' + JSON.stringify(p));
    assertEqual(put.data.error, 'invalid_path', 'invalid path code ' + JSON.stringify(p));
    const get = await callStorage(fake, 'GET', '/file?path=' + q, undefined, alice);
    assertEqual(get.status, 400, 'invalid path get ' + JSON.stringify(p));
    const list = await callStorage(fake, 'GET', '/list?path=' + q, undefined, alice);
    assertEqual(list.status, 400, 'invalid path list ' + JSON.stringify(p));
  }
  const encodedTraversal = await callStorage(fake, 'GET', '/..%2Fescape.txt', undefined, alice);
  assertEqual(encodedTraversal.status, 400, 'encoded traversal route path');
  assertEqual(encodedTraversal.data.error, 'invalid_path', 'encoded traversal route code');
  assertEqual(fake.state.files.size, 0, 'no files should be written for invalid paths');
});

await test('tenant/user 严格隔离：同租户不同用户与跨租户互不可见', async () => {
  const fake = createFakeGitHub();
  const putAlice = await callStorage(fake, 'PUT', '/file?path=shared/secret.txt', { content: 'alice-only' }, alice);
  assertEqual(putAlice.status, 200, 'alice write');

  const bobRead = await callStorage(fake, 'GET', '/file?path=shared/secret.txt', undefined, bob);
  assertEqual(bobRead.status, 404, 'bob cannot read alice file');
  const bobList = await callStorage(fake, 'GET', '/list', undefined, bob);
  assertEqual(bobList.status, 200, 'bob list');
  assertEqual(bobList.data.entries.length, 0, 'bob root empty');
  const bobDelete = await callStorage(fake, 'DELETE', '/file?path=shared/secret.txt', undefined, bob);
  assertEqual(bobDelete.status, 200, 'bob delete status');
  assertEqual(bobDelete.data.deleted, false, 'bob cannot delete alice file');
  assertEqual((await callStorage(fake, 'GET', '/file?path=shared/secret.txt', undefined, alice)).data.content, 'alice-only', 'alice file intact');

  const bobWrite = await callStorage(fake, 'PUT', '/file?path=shared/secret.txt&tenantId=tenant_default&userId=user_alice', {
    content: 'bob-only',
    tenantId: 'tenant_default',
    userId: 'user_alice'
  }, bob);
  assertEqual(bobWrite.status, 200, 'bob write with forged overrides');
  assert(fake.state.files.has('tenants/tenant_default/users/user_bob/shared/secret.txt'), 'bob write under bob path');
  assertEqual(fake.state.files.get('tenants/tenant_default/users/user_alice/shared/secret.txt').bytes.length, 'alice-only'.length, 'alice file not overwritten');
  assertEqual((await callStorage(fake, 'GET', '/file?path=shared/secret.txt', undefined, alice)).data.content, 'alice-only', 'alice still sees own content');
  assertEqual((await callStorage(fake, 'GET', '/file?path=shared/secret.txt', undefined, bob)).data.content, 'bob-only', 'bob sees own content');

  const carolRead = await callStorage(fake, 'GET', '/file?path=shared/secret.txt', undefined, carol);
  assertEqual(carolRead.status, 404, 'other tenant cannot read');
  const carolWrite = await callStorage(fake, 'PUT', '/file?path=shared/secret.txt', { content: 'carol' }, carol);
  assertEqual(carolWrite.status, 200, 'carol write');
  assert(fake.state.files.has('tenants/tenant_b/users/user_carol/shared/secret.txt'), 'carol path tenant_b');
  assert(fake.state.calls.every((call) => !call.url.includes(STORAGE_TOKEN)), 'token must never appear in URL');
  assert(fake.state.calls.every((call) => call.headers.Authorization === 'Bearer ' + STORAGE_TOKEN), 'token only in Authorization header');
});

await test('未配置存储、缺失数据库/盐与公开仓库失败关闭', async () => {
  const fake = createFakeGitHub();
  const noStorage = makeEnv({ USER_STORAGE_REPO: '', USER_STORAGE_TOKEN: '' });
  const unconfigured = await callStorage(fake, 'GET', '/list', undefined, alice, { env: noStorage });
  assertEqual(unconfigured.status, 503, 'unconfigured storage status');
  assertEqual(unconfigured.data.error, 'storage_unconfigured', 'unconfigured storage code');

  const noToken = makeEnv({ USER_STORAGE_TOKEN: '' });
  const unconfiguredWrite = await callStorage(fake, 'PUT', '/file?path=x.txt', { content: 'x' }, alice, { env: noToken });
  assertEqual(unconfiguredWrite.status, 503, 'missing token write status');
  assertEqual(unconfiguredWrite.data.error, 'storage_unconfigured', 'missing token code');

  const noDb = makeEnv({ ANALYTICS_DB: null });
  const dbMissing = await callStorage(fake, 'GET', '/list', undefined, alice, { env: noDb });
  assertEqual(dbMissing.status, 503, 'missing database status');
  assertEqual(dbMissing.data.error, 'database_unavailable', 'missing database code');

  const noSalt = makeEnv({ PUBLIC_AUTH_SALT: '' });
  const saltMissing = await callStorage(fake, 'PUT', '/file?path=x.txt', { content: 'x' }, alice, { env: noSalt });
  assertEqual(saltMissing.status, 503, 'missing salt write status');
  assertEqual(saltMissing.data.error, 'public_auth_unconfigured', 'missing salt code');

  const publicFake = createFakeGitHub({ private: false });
  const publicRepo = await callStorage(publicFake, 'GET', '/list', undefined, alice);
  assertEqual(publicRepo.status, 403, 'public repo refused status');
  assertEqual(publicRepo.data.error, 'storage_repo_not_private', 'public repo refused code');
  assert(!JSON.stringify(publicRepo.data).includes(STORAGE_TOKEN), 'error response must not leak token');
});

await test('公开存储访问更新用户最近活跃时间', async () => {
  addUser('tenant_default', 'user_last_active', 'last.active@example.test');
  const session = makeSession('tenant_default', 'user_last_active');
  const fake = createFakeGitHub();
  db.sqlite.prepare('UPDATE mt_tenant_users SET last_active_at=0, updated_at=0 WHERE id=?').run('user_last_active');
  db.sqlite.prepare('UPDATE public_sessions SET last_seen_at=0 WHERE token_hash=?').run(hashSessionToken(session.token));
  const res = await callStorage(fake, 'GET', '/list', undefined, session);
  assertEqual(res.status, 200, 'storage list session status');
  const user = db.sqlite.prepare('SELECT last_active_at, updated_at FROM mt_tenant_users WHERE id=?').get('user_last_active');
  assert(Number(user.last_active_at) > 0 && Number(user.updated_at) === 0, 'storage access must update last_active_at without bumping CAS updated_at');
});

await test('租户 expires_at 到期后公开存储实时拒绝', async () => {
  const fake = createFakeGitHub();
  db.sqlite.prepare("UPDATE mt_tenants SET expires_at=? WHERE id='tenant_default'").run(Date.now() - 1000);
  try {
    assertEqual((await callStorage(fake, 'GET', '/list', undefined, alice)).status, 401, 'expired tenant timestamp storage');
  } finally {
    db.sqlite.prepare("UPDATE mt_tenants SET expires_at=NULL WHERE id='tenant_default'").run();
  }
});

await test('公开存储写请求缺少 Origin 被拒绝，GET 仍兼容', async () => {
  const fake = createFakeGitHub();
  const noOrigin = await callStorage(fake, 'PUT', '/file?path=origin/a.txt', { content: 'x' }, alice, { origin: null });
  assertEqual(noOrigin.status, 403, 'PUT missing Origin status');
  assertEqual(noOrigin.data.error, 'forbidden_origin', 'PUT missing Origin error');
  assertEqual(fake.state.files.size, 0, 'missing Origin write must not reach GitHub');
  const get = await callStorage(fake, 'GET', '/list', undefined, alice, { origin: null });
  assertEqual(get.status, 200, 'GET without Origin remains allowed');
});

await test('首次登录强制改密完成前拒绝访问文章存储', async () => {
  const fake = createFakeGitHub();
  const session = makeSession('tenant_default', 'user_alice');
  db.sqlite.prepare('UPDATE mt_tenant_users SET must_change_password=1 WHERE id=?').run('user_alice');
  const blocked = await callStorage(fake, 'GET', '/list?path=articles', undefined, session);
  assertEqual(blocked.status, 403, 'must-change session storage status');
  assertEqual(blocked.data.error, 'password_change_required', 'must-change storage error code');
  db.sqlite.prepare('UPDATE mt_tenant_users SET must_change_password=0 WHERE id=?').run('user_alice');
  const allowed = await callStorage(fake, 'GET', '/list?path=articles', undefined, session);
  assertEqual(allowed.status, 200, 'storage must work after password change');
});

await test('Studio 账号面板静态断言：storage 端点、CSRF、无 token 存储', () => {
  const source = readFileSync(path.join(ROOT, 'assets/studio/public-auth.js'), 'utf8');
  const css = readFileSync(path.join(ROOT, 'assets/studio/public-auth.css'), 'utf8');
  const doc = readFileSync(path.join(ROOT, 'docs/user-storage-api.md'), 'utf8');

  assert(source.includes("'/api/public/storage'"), 'panel calls private storage endpoint');
  assert(source.includes('credentials: \'include\''), 'panel sends cookie credentials');
  assert(source.includes("'X-CSRF-Token'"), 'panel sends CSRF header');
  assert(source.includes('state.csrf'), 'panel uses in-memory session CSRF');
  assert(source.includes('ensureStorageCsrf'), 'panel refreshes CSRF from /me when needed');
  assert(source.includes("'/list?path=articles'"), 'panel lists articles directory');
  assert(source.includes('articles/'), 'panel targets articles/ directory');
  assert(source.includes("method: 'PUT'"), 'panel writes markdown with PUT');
  assert(source.includes("method: 'DELETE'"), 'panel deletes articles');
  assert(source.includes("paConfirm('删除文章'"), 'panel asks themed confirmation before delete');
  assert(source.includes('pa-confirm-title') && source.includes('previousFocus.focus()'), 'themed confirmation must label dialog and restore focus');
  assert(source.includes("paConfirm('再次确认删除'"), 'delete requires two themed confirmations');
  assert(source.includes('downloadMarkdown'), 'panel supports .md export');
  assert(source.includes('new Blob('), 'export uses browser blob download');
  assert(source.includes('storage_unconfigured'), 'panel handles unconfigured storage');
  assert(source.includes('文章存储尚未配置'), 'unconfigured message is explicit Chinese');
  assert(!source.includes('localStorage'), 'panel must not write localStorage');
  assert(!source.includes('sessionStorage'), 'panel must not write sessionStorage');
  assert(!source.includes('tenantId:'), 'panel must not send client tenantId');
  assert(!source.includes('userId:'), 'panel must not send client userId');
  const payloadStart = source.indexOf('var payload = { content:');
  const payloadEnd = source.indexOf('setBusy(form, true);', payloadStart);
  const payloadSource = payloadStart >= 0 && payloadEnd > payloadStart ? source.slice(payloadStart, payloadEnd) : '';
  assert(payloadSource.length > 0, 'storage write payload found');
  assert(!/token|tenantId|userId/i.test(payloadSource), 'storage payload sends no token/tenant/user fields');
  assert(!source.includes('Authorization'), 'panel never builds an Authorization header');
  assert(css.includes('#studio-public-auth.pa-wide'), 'account panel has wide desktop layout');
  assert(css.includes('.pa-workspace-grid'), 'article workspace styles exist');
  assert(css.includes('@media (max-width: 640px)'), 'article workspace has narrow-screen stacking');
  assert(css.includes('@media (max-width: 520px)'), 'article workspace has mobile controls');
  assert(doc.includes('## 8. Studio 账号面板'), 'docs include Studio workspace section');
  assert(doc.includes('state.csrf') && doc.includes('二次确认'), 'docs describe CSRF and double-confirm delete contract');
});

console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'} public-storage: ${pass} passed, ${fail} failed`);
if (fail) {
  for (const item of failures) console.error('\n[' + item.name + ']\n' + (item.error.stack || item.error));
  process.exitCode = 1;
}
