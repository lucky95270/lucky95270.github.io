#!/usr/bin/env node
/* Studio GitHub 服务端 HttpOnly 会话回归（node:sqlite 模拟 D1，不触达线上） */
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { readFile, readdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import cmsOAuth, { createStudioTicket } from '../workers/cms-oauth/src/index.js';
import {
  SESSION_COOKIE_NAME,
  decryptStudioTicket,
  encryptStudioTicket,
  handleStudioSession,
  loadStudioSession
} from '../functions/api/studio/_core.js';
import { onRequest as githubProxy, githubPathAllowed } from '../functions/api/github/[[path]].js';
import { onRequestGet as legacyOAuthCallback } from '../functions/api/callback.js';
import { onRequest as aiProxy, aiPathAllowed, aiMethodAllowed } from '../functions/api/ai/[[path]].js';
import { onRequest as mediaProxy, mediaPathAllowed, mediaMethodAllowed, mediaForwardRequestHeaders, mediaCopyResponseHeaders, mediaLimitBodyStream } from '../functions/api/media/[[path]].js';
import { handleAdmin } from '../functions/api/admin/_core.js';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const PAGES_ORIGIN = 'https://lucky95270-blog.pages.dev';
const GITHUB_ORIGIN = 'https://lucky95270.github.io';
const OAUTH_ORIGIN = 'https://blog-cms-oauth.gmyyds2022.workers.dev';
const TEST_SECRET = 'studio-auth-test-secret-0123456789';
const OWNER_TOKEN = 'gho_owner_test_token_abcdefghijklmnop';
const OTHER_TOKEN = 'gho_other_test_token_abcdefghijklmnop';
const PAT_TOKEN = 'ghp_importedPersonalToken1234567890';
const BAD_PAT_TOKEN = 'ghp_revokedPersonalToken1234567890';
const OWNER_USER = {
  id: 1001,
  login: 'lucky95270',
  name: '站长',
  email: 'owner@example.test',
  avatar_url: 'https://avatars.example.test/owner.png',
  html_url: 'https://github.com/lucky95270'
};
const OTHER_USER = {
  id: 2002,
  login: 'someone-else',
  name: '其他用户',
  email: 'other@example.test',
  avatar_url: 'https://avatars.example.test/other.png',
  html_url: 'https://github.com/someone-else'
};

const tmp = await mkdtemp(path.join(os.tmpdir(), 'studio-auth-test-'));
const sqlite = new DatabaseSync(':memory:');
for (const file of (await readdir(path.join(ROOT, 'migrations'))).filter((name) => name.endsWith('.sql')).sort()) {
  sqlite.exec(await readFile(path.join(ROOT, 'migrations', file), 'utf8'));
}
sqlite.exec(await readFile(path.join(ROOT, 'migrations', '0006_studio_sessions.sql'), 'utf8'));

const isRead = (sql) => /^\s*(SELECT|WITH|PRAGMA|EXPLAIN)\b/i.test(sql);
function exec(sql, params = []) {
  if (isRead(sql)) return { success: true, results: sqlite.prepare(sql).all(...params), meta: {} };
  const info = sqlite.prepare(sql).run(...params);
  return { success: true, results: [], meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
}
function stmt(sql, params) {
  return {
    _sql: sql,
    _params: params,
    bind(...args) { return stmt(sql, args); },
    async first(col) {
      const row = sqlite.prepare(sql).get(...params);
      return row === undefined ? null : (col ? row[col] : row);
    },
    async all() { return exec(sql, params); },
    async run() { return exec(sql, params); }
  };
}
const db = {
  prepare(sql) { return stmt(sql, []); },
  async batch(list) {
    sqlite.exec('BEGIN');
    try {
      const results = list.map((item) => exec(item._sql, item._params));
      sqlite.exec('COMMIT');
      return results;
    } catch (error) {
      try { sqlite.exec('ROLLBACK'); } catch {}
      throw error;
    }
  },
  async exec(sql) { sqlite.exec(sql); return { count: 1 }; }
};

const env = {
  ANALYTICS_DB: db,
  ANALYTICS_SALT: 'studio-auth-test-analytics-salt-0123456789',
  GITHUB_CLIENT_SECRET: TEST_SECRET,
  GITHUB_OWNER: 'lucky95270',
  STUDIO_ALLOWED_ORIGINS: ''
};

const usersByToken = new Map([
  [OWNER_TOKEN, OWNER_USER],
  [PAT_TOKEN, OWNER_USER],
  [OTHER_TOKEN, OTHER_USER]
]);
const originalFetch = globalThis.fetch;
let fetchHandler = async (url) => { throw new Error('unexpected fetch ' + url); };
function resetFetch() {
  fetchHandler = async (url, init = {}) => {
    if (url === 'https://api.github.com/user') {
      const auth = headerValue(init.headers, 'Authorization');
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      const user = usersByToken.get(token);
      if (!user) return jsonResponse({ message: 'Bad credentials' }, 401);
      return jsonResponse(user, 200);
    }
    throw new Error('unexpected fetch ' + url);
  };
}
resetFetch();
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input.url;
  return fetchHandler(url, init || {});
};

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
  resetFetch();
  try {
    await fn();
    pass += 1;
    console.log('  ✓ ' + name);
  } catch (error) {
    fail += 1;
    failures.push({ name, error });
    console.log('  ✗ ' + name);
    console.log(String(error.stack || error).split('\n').slice(0, 5).join('\n'));
  }
}

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers }
  });
}
function headerValue(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') return headers.get(name) || '';
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === wanted) return String(value);
  }
  return '';
}
function setCookies(response) {
  if (typeof response.headers.getSetCookie === 'function') return response.headers.getSetCookie();
  const raw = response.headers.get('set-cookie') || '';
  return raw ? raw.split(/,(?=\s*[^;,]+=)/) : [];
}
function parseSetCookie(raw) {
  const parts = String(raw || '').split(';').map((part) => part.trim()).filter(Boolean);
  const first = parts.shift() || '';
  const eq = first.indexOf('=');
  const name = eq >= 0 ? first.slice(0, eq) : '';
  const value = eq >= 0 ? first.slice(eq + 1) : '';
  const attrs = {};
  for (const part of parts) {
    const index = part.indexOf('=');
    if (index >= 0) attrs[part.slice(0, index).toLowerCase()] = part.slice(index + 1);
    else attrs[part.toLowerCase()] = true;
  }
  return { raw: String(raw || ''), name, value, attrs, maxAge: Number(attrs['max-age']) };
}
function findSetCookie(response, name) {
  const raw = setCookies(response).find((item) => String(item).startsWith(name + '='));
  return raw ? parseSetCookie(raw) : null;
}
function sessionCookieHeader(response) {
  const cookie = findSetCookie(response, SESSION_COOKIE_NAME);
  assert(cookie && cookie.value, 'missing studio session cookie');
  return cookie.name + '=' + cookie.value;
}
function sha256(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}
function jsonRequest(url, body, headers = {}) {
  return new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

async function makeTicket(token, { audience = GITHUB_ORIGIN, now, ttlMs, secret = TEST_SECRET } = {}) {
  return createStudioTicket({ token, audience, secret, now, ttlMs });
}
async function exchange(ticket, { origin = GITHUB_ORIGIN, cookie = '', extraHeaders = {} } = {}) {
  const headers = { Origin: origin, 'User-Agent': 'studio-auth-test', ...extraHeaders };
  if (cookie) headers.Cookie = cookie;
  const req = jsonRequest(PAGES_ORIGIN + '/api/studio/session/exchange', { ticket }, headers);
  return handleStudioSession(req, env);
}
async function createStudioSession(token = OWNER_TOKEN, options = {}) {
  const ticket = await makeTicket(token, options);
  const response = await exchange(ticket, options);
  assertEqual(response.status, 200, 'create studio session status');
  return { ticket, response, cookie: sessionCookieHeader(response) };
}
function studioRequest(pathname, { method = 'GET', origin = GITHUB_ORIGIN, cookie = '', headers = {}, body } = {}) {
  const allHeaders = { Accept: 'application/json', ...headers };
  if (origin) allHeaders.Origin = origin;
  if (cookie) allHeaders.Cookie = cookie;
  if (body !== undefined) allHeaders['Content-Type'] = allHeaders['Content-Type'] || 'application/json';
  return new Request(PAGES_ORIGIN + pathname, {
    method,
    headers: allHeaders,
    body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body))
  });
}
function adminRequest(pathname, { method = 'POST', origin = GITHUB_ORIGIN, cookie = '', headers = {}, body } = {}) {
  return studioRequest('/api/admin' + pathname, { method, origin, cookie, headers, body });
}
function noSecretLeak(value, secret, label) {
  assert(!String(value).includes(secret), (label || 'response') + ' leaked GitHub token');
}

console.log('Studio GitHub 服务端会话自测');
console.log('============================================================');

await test('迁移 0006 可重复执行，会话表与票据表存在', async () => {
  const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((row) => row.name);
  assert(tables.includes('studio_sessions'), 'studio_sessions missing');
  assert(tables.includes('studio_oauth_tickets'), 'studio_oauth_tickets missing');
});

await test('OAuth Worker /auth 仅接受 Studio 允许来源并设置 OAuth Cookie', async () => {
  const oauthEnv = { GITHUB_CLIENT_ID: 'github-client-id', GITHUB_CLIENT_SECRET: TEST_SECRET };
  const good = await cmsOAuth.fetch(new Request(OAUTH_ORIGIN + '/auth?redirect=' + encodeURIComponent(GITHUB_ORIGIN + '/studio/')), oauthEnv);
  assertEqual(good.status, 302, 'auth status');
  assert(String(good.headers.get('location')).startsWith('https://github.com/login/oauth/authorize?'), 'auth location');
  const goodCookies = setCookies(good).map(parseSetCookie);
  assert(goodCookies.some((cookie) => cookie.name === 'cms_oauth_state'), 'missing state cookie');
  assert(goodCookies.some((cookie) => cookie.name === 'cms_oauth_return'), 'missing return cookie');
  const pages = await cmsOAuth.fetch(new Request(OAUTH_ORIGIN + '/auth?redirect=' + encodeURIComponent(PAGES_ORIGIN + '/studio/index.html')), oauthEnv);
  assert(setCookies(pages).some((raw) => raw.startsWith('cms_oauth_return=')), 'pages.dev return cookie');
  const bad = await cmsOAuth.fetch(new Request(OAUTH_ORIGIN + '/auth?redirect=' + encodeURIComponent('https://evil.example/studio/')), oauthEnv);
  assert(!setCookies(bad).some((raw) => raw.startsWith('cms_oauth_return=')), 'evil redirect must be dropped');
});

await test('OAuth Worker /callback 返回 AES-GCM 短期票据，URL 无 hash/明文 token', async () => {
  const oauthEnv = { GITHUB_CLIENT_ID: 'github-client-id', GITHUB_CLIENT_SECRET: TEST_SECRET };
  let tokenExchangeCalled = false;
  fetchHandler = async (url, init = {}) => {
    if (url === 'https://github.com/login/oauth/access_token') {
      tokenExchangeCalled = true;
      assertEqual(init.method, 'POST', 'token exchange method');
      return jsonResponse({ access_token: OWNER_TOKEN, token_type: 'bearer' });
    }
    throw new Error('unexpected fetch ' + url);
  };
  const authRes = await cmsOAuth.fetch(new Request(OAUTH_ORIGIN + '/auth?redirect=' + encodeURIComponent(GITHUB_ORIGIN + '/studio/')), oauthEnv);
  const cookies = setCookies(authRes).map(parseSetCookie);
  const state = cookies.find((cookie) => cookie.name === 'cms_oauth_state').value;
  const cookie = cookies.map((item) => item.name + '=' + item.value).join('; ');
  const callback = await cmsOAuth.fetch(new Request(OAUTH_ORIGIN + '/callback?code=oauth-code&state=' + encodeURIComponent(state), {
    headers: { Cookie: cookie }
  }), oauthEnv);
  assert(tokenExchangeCalled, 'GitHub token exchange not called');
  assertEqual(callback.status, 302, 'callback status');
  const location = callback.headers.get('location') || '';
  assert(!location.includes('#' + 'studio_token='), 'hash token still present');
  assert(!location.includes('#' + OWNER_TOKEN), 'raw token in hash');
  assert(!location.includes(OWNER_TOKEN), 'raw token in location');
  assert(!(await callback.text()).includes(OWNER_TOKEN), 'raw token in callback response');
  const target = new URL(location);
  assertEqual(target.origin, GITHUB_ORIGIN, 'return origin');
  assertEqual(target.pathname, '/studio/', 'return path');
  assertEqual(target.hash, '', 'return hash');
  const ticket = target.searchParams.get('studio_ticket');
  assert(ticket && ticket.startsWith('v1.'), 'missing encrypted ticket');
  const payload = await decryptStudioTicket(ticket, TEST_SECRET);
  assertEqual(payload.token, OWNER_TOKEN, 'decrypted token');
  assertEqual(payload.aud, GITHUB_ORIGIN, 'ticket audience');
  assert(Number(payload.exp) > Date.now(), 'ticket expired');
  assert(Number(payload.exp) - Number(payload.iat) <= 10 * 60 * 1000, 'ticket lifetime too long');
  assert(payload.jti, 'ticket jti missing');
});

await test('OAuth Worker /callback 状态校验失败时不换取 token', async () => {
  const oauthEnv = { GITHUB_CLIENT_ID: 'github-client-id', GITHUB_CLIENT_SECRET: TEST_SECRET };
  let called = false;
  fetchHandler = async () => { called = true; return jsonResponse({ access_token: OWNER_TOKEN }); };
  const response = await cmsOAuth.fetch(new Request(OAUTH_ORIGIN + '/callback?code=bad&state=bad', {
    headers: { Cookie: 'cms_oauth_state=expected' }
  }), oauthEnv);
  assertEqual(response.status, 400, 'invalid state status');
  assert(!called, 'token endpoint must not be called');
});

await test('OAuth Worker 旧弹窗回退仅允许受信任来源接收 token', async () => {
  const oauthEnv = { GITHUB_CLIENT_ID: 'github-client-id', GITHUB_CLIENT_SECRET: TEST_SECRET };
  fetchHandler = async (url) => {
    if (url === 'https://github.com/login/oauth/access_token') return jsonResponse({ access_token: OWNER_TOKEN, token_type: 'bearer' });
    throw new Error('unexpected fetch ' + url);
  };
  const authRes = await cmsOAuth.fetch(new Request(OAUTH_ORIGIN + '/auth'), oauthEnv);
  const cookies = setCookies(authRes).map(parseSetCookie);
  const state = cookies.find((cookie) => cookie.name === 'cms_oauth_state').value;
  const cookie = cookies.map((item) => item.name + '=' + item.value).join('; ');
  const callback = await cmsOAuth.fetch(new Request(OAUTH_ORIGIN + '/callback?code=oauth-code&state=' + encodeURIComponent(state), { headers: { Cookie: cookie } }), oauthEnv);
  assertEqual(callback.status, 200, 'legacy callback status');
  const html = await callback.text();
  assert(html.includes('allowedOrigins.indexOf(e.origin) < 0'), 'legacy callback must validate opener origin');
  assert(!html.includes("e.origin || '*'"), 'legacy callback must not post token to arbitrary origin');
  assert(html.includes('https://lucky95270.github.io') && html.includes('https://lucky95270-blog.pages.dev'), 'legacy callback must embed allowed origins');
});

await test('旧 Pages OAuth 回调仅允许受信任来源接收 token', async () => {
  const oauthEnv = { GITHUB_CLIENT_ID: 'github-client-id', GITHUB_CLIENT_SECRET: TEST_SECRET };
  fetchHandler = async (url) => {
    if (url === 'https://github.com/login/oauth/access_token') return jsonResponse({ access_token: OWNER_TOKEN, token_type: 'bearer' });
    throw new Error('unexpected fetch ' + url);
  };
  const response = await legacyOAuthCallback({
    request: new Request(PAGES_ORIGIN + '/api/callback?code=oauth-code&state=state-1', { headers: { Cookie: 'decap_oauth_state=state-1' } }),
    env: oauthEnv
  });
  assertEqual(response.status, 200, 'legacy Pages callback status');
  const html = await response.text();
  assert(html.includes('allowedOrigins.indexOf(e.origin) < 0'), 'legacy Pages callback must validate opener origin');
  assert(!html.includes("e.origin || '*'"), 'legacy Pages callback must not post token to arbitrary origin');
  assert(html.includes(GITHUB_ORIGIN) && html.includes(PAGES_ORIGIN), 'legacy Pages callback must embed allowed origins');
  const badResponse = await legacyOAuthCallback({
    request: new Request(PAGES_ORIGIN + '/api/callback?code=oauth-code&state=bad', { headers: { Cookie: 'decap_oauth_state=state-1' } }),
    env: oauthEnv
  });
  const badHtml = await badResponse.text();
  assert(badHtml.includes("getElementById('msg')"), 'legacy Pages callback failure page must render safely');
});

await test('GitHub Pages 与 pages.dev 两个 Studio 域均完成 OAuth 票据与会话交换', async () => {
  const oauthEnv = { GITHUB_CLIENT_ID: 'github-client-id', GITHUB_CLIENT_SECRET: TEST_SECRET };
  fetchHandler = async (url, init = {}) => {
    if (url === 'https://github.com/login/oauth/access_token') return jsonResponse({ access_token: OWNER_TOKEN, token_type: 'bearer' });
    if (url === 'https://api.github.com/user') return jsonResponse(OWNER_USER, 200);
    throw new Error('unexpected fetch ' + url);
  };
  for (const studioOrigin of [GITHUB_ORIGIN, PAGES_ORIGIN]) {
    const authRes = await cmsOAuth.fetch(new Request(OAUTH_ORIGIN + '/auth?redirect=' + encodeURIComponent(studioOrigin + '/studio/')), oauthEnv);
    const cookies = setCookies(authRes).map(parseSetCookie);
    const state = cookies.find((cookie) => cookie.name === 'cms_oauth_state').value;
    const cookie = cookies.map((item) => item.name + '=' + item.value).join('; ');
    const callback = await cmsOAuth.fetch(new Request(OAUTH_ORIGIN + '/callback?code=oauth-code&state=' + encodeURIComponent(state), {
      headers: { Cookie: cookie }
    }), oauthEnv);
    assertEqual(callback.status, 302, studioOrigin + ' callback status');
    const location = callback.headers.get('location') || '';
    assert(!location.includes(OWNER_TOKEN), studioOrigin + ' callback leaked token');
    const target = new URL(location);
    assertEqual(target.origin, studioOrigin, studioOrigin + ' return origin');
    const ticket = target.searchParams.get('studio_ticket');
    assert(ticket, studioOrigin + ' missing ticket');
    const exchanged = await exchange(ticket, { origin: studioOrigin });
    assertEqual(exchanged.status, 200, studioOrigin + ' exchange status');
    assertEqual(exchanged.headers.get('access-control-allow-origin'), studioOrigin, studioOrigin + ' ACAO');
    assertEqual(exchanged.headers.get('access-control-allow-credentials'), 'true', studioOrigin + ' ACAC');
    assert(findSetCookie(exchanged, SESSION_COOKIE_NAME), studioOrigin + ' session cookie missing');
    noSecretLeak(await exchanged.text(), OWNER_TOKEN, studioOrigin + ' exchange response');
  }
});

await test('票据交换签发 HttpOnly Secure SameSite=None Cookie，数据库不存明文 token', async () => {
  const ticket = await makeTicket(OWNER_TOKEN);
  const response = await exchange(ticket);
  assertEqual(response.status, 200, 'exchange status');
  assertEqual(response.headers.get('access-control-allow-origin'), GITHUB_ORIGIN, 'ACAO');
  assertEqual(response.headers.get('access-control-allow-credentials'), 'true', 'ACAC');
  const raw = await response.text();
  noSecretLeak(raw, OWNER_TOKEN, 'exchange response');
  assert(!raw.includes('githubToken') && !raw.includes('access_token'), 'exchange response must not carry token field');
  const cookie = findSetCookie(response, SESSION_COOKIE_NAME);
  assert(cookie, 'session cookie missing');
  assert(SESSION_COOKIE_NAME.startsWith('__Host-'), 'cookie must use __Host- prefix');
  assertEqual(cookie.attrs.path, '/', 'cookie path');
  assertEqual(cookie.attrs.httponly, true, 'cookie HttpOnly');
  assertEqual(cookie.attrs.secure, true, 'cookie Secure');
  assertEqual(String(cookie.attrs.samesite).toLowerCase(), 'none', 'cookie SameSite=None');
  assert(cookie.attrs.domain === undefined, 'cookie must not set Domain');
  assert(cookie.maxAge > 0, 'cookie Max-Age');
  const sessionHash = sha256('studio-session:' + cookie.value);
  const row = sqlite.prepare('SELECT * FROM studio_sessions WHERE token_hash=?').get(sessionHash);
  assert(row, 'session row missing');
  assertEqual(row.github_login, 'lucky95270', 'github login');
  assertEqual(row.token_hash, sessionHash, 'session token hash');
  assert(row.token_hash !== cookie.value, 'session token stored raw');
  assert(row.github_token_enc.startsWith('v1.'), 'GitHub token not encrypted');
  for (const [key, value] of Object.entries(row)) {
    assert(!String(value).includes(OWNER_TOKEN), `DB column ${key} leaked GitHub token`);
  }
  const loaded = await loadStudioSession(db, new Request(PAGES_ORIGIN + '/api/github/user', {
    headers: { Cookie: cookie.name + '=' + cookie.value }
  }), env);
  assert(loaded && loaded.githubToken === OWNER_TOKEN, 'encrypted token did not decrypt');
});

await test('会话 /me 读取 Cookie 并刷新；无 Cookie 返回 401，CORS credentials 保留', async () => {
  const { cookie } = await createStudioSession(OWNER_TOKEN);
  const meReq = studioRequest('/api/studio/session/me', { cookie });
  const meRes = await handleStudioSession(meReq, env);
  assertEqual(meRes.status, 200, 'me status');
  assertEqual(meRes.headers.get('access-control-allow-origin'), GITHUB_ORIGIN, 'me ACAO');
  assertEqual(meRes.headers.get('access-control-allow-credentials'), 'true', 'me ACAC');
  const raw = await meRes.text();
  noSecretLeak(raw, OWNER_TOKEN, 'me response');
  const me = JSON.parse(raw);
  assert(me.authenticated && me.user && me.user.login === 'lucky95270', 'me user');
  assert(findSetCookie(meRes, SESSION_COOKIE_NAME), 'me did not refresh cookie');
  const missing = await handleStudioSession(studioRequest('/api/studio/session/me'), env);
  assertEqual(missing.status, 401, 'me without cookie');
  assertEqual((await missing.json()).error, 'studio_session_required', 'me without cookie code');
  const options = await handleStudioSession(new Request(PAGES_ORIGIN + '/api/studio/session/exchange', {
    method: 'OPTIONS',
    headers: { Origin: GITHUB_ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' }
  }), env);
  assertEqual(options.status, 204, 'session preflight');
  assertEqual(options.headers.get('access-control-allow-origin'), GITHUB_ORIGIN, 'preflight ACAO');
  assertEqual(options.headers.get('access-control-allow-credentials'), 'true', 'preflight ACAC');
  assert(!String(options.headers.get('access-control-allow-headers')).toLowerCase().includes('x-github-token'), 'preflight allows X-GitHub-Token');
});

await test('篡改票据、错误密钥、缺失/过长参数均被拒绝', async () => {
  const valid = await makeTicket(OWNER_TOKEN);
  const parts = valid.split('.');
  parts[2] = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1);
  const tampered = await exchange(parts.join('.'));
  assertEqual(tampered.status, 401, 'tampered status');
  assertEqual((await tampered.json()).error, 'invalid_ticket', 'tampered code');

  const wrongSecret = await exchange(await makeTicket(OWNER_TOKEN, { secret: 'different-secret-0123456789' }));
  assertEqual(wrongSecret.status, 401, 'wrong secret status');

  const missing = await exchange('');
  assertEqual(missing.status, 400, 'missing ticket status');
  assertEqual((await missing.json()).error, 'ticket_required', 'missing ticket code');

  const now = Date.now();
  const tooLong = await encryptStudioTicket({
    v: 1, token: OWNER_TOKEN, jti: crypto.randomUUID(), iat: now, exp: now + 11 * 60 * 1000, aud: GITHUB_ORIGIN
  }, TEST_SECRET);
  const tooLongRes = await exchange(tooLong);
  assertEqual(tooLongRes.status, 401, 'too long ticket status');
  assertEqual((await tooLongRes.json()).error, 'invalid_ticket', 'too long ticket code');

  const reversedTimes = await encryptStudioTicket({
    v: 1, token: OWNER_TOKEN, jti: crypto.randomUUID(), iat: now + 30000, exp: now + 10000, aud: GITHUB_ORIGIN
  }, TEST_SECRET);
  const reversedRes = await exchange(reversedTimes);
  assertEqual(reversedRes.status, 401, 'reversed lifetime status');
  const nonString = await encryptStudioTicket({
    v: 1, token: { value: OWNER_TOKEN }, jti: crypto.randomUUID(), iat: now, exp: now + 60000, aud: GITHUB_ORIGIN
  }, TEST_SECRET);
  const nonStringRes = await exchange(nonString);
  assertEqual(nonStringRes.status, 401, 'non-string token status');
});

await test('票据过期、audience 不匹配与非法来源分别拒绝', async () => {
  const expiredTicket = await makeTicket(OWNER_TOKEN, { now: Date.now() - 120000, ttlMs: 30000 });
  const expired = await exchange(expiredTicket);
  assertEqual(expired.status, 401, 'expired status');
  assertEqual((await expired.json()).error, 'ticket_expired', 'expired code');

  const mismatchTicket = await makeTicket(OWNER_TOKEN, { audience: GITHUB_ORIGIN });
  const mismatch = await exchange(mismatchTicket, { origin: PAGES_ORIGIN });
  assertEqual(mismatch.status, 403, 'audience mismatch status');
  assertEqual((await mismatch.json()).error, 'ticket_audience_mismatch', 'audience mismatch code');

  const forbidden = await exchange(await makeTicket(OWNER_TOKEN, { audience: 'https://evil.example' }), { origin: 'https://evil.example' });
  assertEqual(forbidden.status, 403, 'forbidden origin status');
  assertEqual((await forbidden.json()).error, 'forbidden_origin', 'forbidden origin code');
});

await test('票据只能使用一次，重放返回 409 且不会再次访问 GitHub', async () => {
  const ticket = await makeTicket(OWNER_TOKEN);
  let userCalls = 0;
  fetchHandler = async (url, init = {}) => {
    if (url === 'https://api.github.com/user') {
      userCalls += 1;
      return jsonResponse(OWNER_USER, 200);
    }
    throw new Error('unexpected fetch ' + url);
  };
  const first = await exchange(ticket);
  assertEqual(first.status, 200, 'first exchange');
  const second = await exchange(ticket);
  assertEqual(second.status, 409, 'replay status');
  assertEqual((await second.json()).error, 'ticket_replayed', 'replay code');
  assertEqual(userCalls, 1, 'replay should not fetch GitHub user again');
});

await test('PAT 导入仅在服务端加密保存；非法格式与失效 token 均失败', async () => {
  const before = sqlite.prepare('SELECT COUNT(*) AS c FROM studio_sessions').get().c;
  let githubCalls = 0;
  fetchHandler = async (url, init = {}) => {
    if (url === 'https://api.github.com/user') {
      githubCalls += 1;
      const auth = headerValue(init.headers, 'Authorization');
      const token = auth.replace(/^Bearer\s+/, '');
      if (token === PAT_TOKEN) return jsonResponse(OWNER_USER, 200);
      return jsonResponse({ message: 'Bad credentials' }, 401);
    }
    throw new Error('unexpected fetch ' + url);
  };
  const request = studioRequest('/api/studio/session/token', { method: 'POST', body: { token: PAT_TOKEN } });
  const response = await handleStudioSession(request, env);
  assertEqual(response.status, 200, 'PAT import status');
  const raw = await response.text();
  noSecretLeak(raw, PAT_TOKEN, 'PAT import response');
  assert(findSetCookie(response, SESSION_COOKIE_NAME), 'PAT session cookie missing');
  const row = sqlite.prepare('SELECT * FROM studio_sessions ORDER BY created_at DESC LIMIT 1').get();
  for (const [key, value] of Object.entries(row)) {
    assert(!String(value).includes(PAT_TOKEN), `PAT DB column ${key} leaked token`);
  }

  const callsBeforeInvalid = githubCalls;
  const invalid = await handleStudioSession(studioRequest('/api/studio/session/token', { method: 'POST', body: { token: 'not-a-token' } }), env);
  assertEqual(invalid.status, 400, 'invalid PAT format status');
  assertEqual((await invalid.json()).error, 'invalid_token_format', 'invalid PAT format code');
  assertEqual(githubCalls, callsBeforeInvalid, 'invalid format must not call GitHub');

  const bad = await handleStudioSession(studioRequest('/api/studio/session/token', { method: 'POST', body: { token: BAD_PAT_TOKEN } }), env);
  assertEqual(bad.status, 401, 'revoked PAT status');
  assertEqual((await bad.json()).error, 'github_token_invalid', 'revoked PAT code');
  const after = sqlite.prepare('SELECT COUNT(*) AS c FROM studio_sessions').get().c;
  assertEqual(after, before + 1, 'failed PAT import created session');
});

await test('PAT 导入按 IP 限流并支持环境变量配置', async () => {
  fetchHandler = async (url) => {
    if (url === 'https://api.github.com/user') return jsonResponse(OWNER_USER, 200);
    throw new Error('unexpected fetch ' + url);
  };
  const limitedEnv = { ...env, STUDIO_TOKEN_RATE_LIMIT: '1', STUDIO_TOKEN_RATE_WINDOW_SEC: '60' };
  const first = await handleStudioSession(studioRequest('/api/studio/session/token', { method: 'POST', body: { token: PAT_TOKEN }, headers: { 'CF-Connecting-IP': '203.0.113.9' } }), limitedEnv);
  assertEqual(first.status, 200, 'first PAT import under limit');
  const second = await handleStudioSession(studioRequest('/api/studio/session/token', { method: 'POST', body: { token: PAT_TOKEN }, headers: { 'CF-Connecting-IP': '203.0.113.9' } }), limitedEnv);
  assertEqual(second.status, 429, 'second PAT import limited');
  assertEqual((await second.json()).error, 'too_many_attempts', 'PAT rate limit error code');
  assert(Number(second.headers.get('Retry-After')) >= 1, 'PAT rate limit Retry-After');
  const otherIp = await handleStudioSession(studioRequest('/api/studio/session/token', { method: 'POST', body: { token: PAT_TOKEN }, headers: { 'CF-Connecting-IP': '203.0.113.10' } }), limitedEnv);
  assertEqual(otherIp.status, 200, 'other IP not limited');
});

await test('GitHub 代理拒绝上游重定向以避免令牌转发', async () => {
  const { cookie } = await createStudioSession(OWNER_TOKEN);
  fetchHandler = async () => new Response(null, { status: 302, headers: { Location: 'https://evil.example/redirect' } });
  const response = await githubProxy({ request: studioRequest('/api/github/user', { cookie }), env, params: { path: ['user'] } });
  assertEqual(response.status, 502, 'redirect status');
  assertEqual((await response.json()).message, 'github_unexpected_redirect', 'redirect error code');
});

await test('未配置 GITHUB_CLIENT_SECRET 时明确返回 503，不误用默认密钥', async () => {
  const ticket = await makeTicket(OWNER_TOKEN);
  const response = await exchange(ticket);
  assertEqual(response.status, 200, 'sanity exchange');
  const brokenEnv = { ...env, GITHUB_CLIENT_SECRET: '' };
  const unconfigured = await handleStudioSession(studioRequest('/api/studio/session/exchange', { method: 'POST', body: { ticket } }), brokenEnv);
  assertEqual(unconfigured.status, 503, 'unconfigured status');
  assertEqual((await unconfigured.json()).error, 'studio_auth_unconfigured', 'unconfigured code');
});

await test('GitHub 代理只从 Cookie 会话取 token，忽略伪造 X-GitHub-Token，保留 CORS credentials', async () => {
  const { cookie } = await createStudioSession(OWNER_TOKEN);
  const calls = [];
  fetchHandler = async (url, init = {}) => {
    calls.push({ url, init });
    return jsonResponse({ login: 'lucky95270', proxied: true }, 200);
  };
  const request = studioRequest('/api/github/user?per_page=1', {
    cookie,
    headers: { 'X-GitHub-Token': 'ghp_forgedBrowserToken1234567890', Authorization: 'Bearer gh_forged' }
  });
  const response = await githubProxy({ request, env, params: { path: ['user'] } });
  assertEqual(response.status, 200, 'proxy status');
  assertEqual(calls.length, 1, 'upstream call count');
  assertEqual(calls[0].url, 'https://api.github.com/user?per_page=1', 'upstream URL');
  assertEqual(headerValue(calls[0].init.headers, 'Authorization'), 'Bearer ' + OWNER_TOKEN, 'upstream auth');
  assertEqual(headerValue(calls[0].init.headers, 'X-GitHub-Token'), '', 'X-GitHub-Token forwarded');
  assertEqual(response.headers.get('access-control-allow-origin'), GITHUB_ORIGIN, 'proxy ACAO');
  assertEqual(response.headers.get('access-control-allow-credentials'), 'true', 'proxy ACAC');
  noSecretLeak(await response.text(), OWNER_TOKEN, 'proxy response');
});

await test('GitHub 代理拒绝无 Cookie、过期会话与非法来源；OPTIONS 不放开 X-GitHub-Token', async () => {
  const expired = await createStudioSession(OWNER_TOKEN);
  let upstreamCalls = 0;
  fetchHandler = async () => { upstreamCalls += 1; return jsonResponse({ ok: true }, 200); };
  const unauthorized = await githubProxy({
    request: studioRequest('/api/github/user', { headers: { 'X-GitHub-Token': OWNER_TOKEN } }),
    env,
    params: { path: ['user'] }
  });
  assertEqual(unauthorized.status, 401, 'proxy without cookie status');
  assertEqual(upstreamCalls, 0, 'proxy called upstream without session');

  const cookieToken = expired.cookie.slice(expired.cookie.indexOf('=') + 1);
  sqlite.prepare('UPDATE studio_sessions SET expires_at=? WHERE token_hash=?').run(Date.now() - 1000, sha256('studio-session:' + cookieToken));
  const expiredRes = await githubProxy({
    request: studioRequest('/api/github/user', { cookie: expired.cookie }),
    env,
    params: { path: ['user'] }
  });
  assertEqual(expiredRes.status, 401, 'expired studio session proxy status');

  const forbidden = await githubProxy({
    request: studioRequest('/api/github/user', { origin: 'https://evil.example' }),
    env,
    params: { path: ['user'] }
  });
  assertEqual(forbidden.status, 403, 'proxy forbidden origin status');

  const options = await githubProxy({
    request: new Request(PAGES_ORIGIN + '/api/github/user', {
      method: 'OPTIONS',
      headers: { Origin: GITHUB_ORIGIN, 'Access-Control-Request-Headers': 'content-type' }
    }),
    env,
    params: { path: ['user'] }
  });
  assertEqual(options.status, 204, 'proxy OPTIONS status');
  assertEqual(options.headers.get('access-control-allow-origin'), GITHUB_ORIGIN, 'proxy OPTIONS ACAO');
  assertEqual(options.headers.get('access-control-allow-credentials'), 'true', 'proxy OPTIONS ACAC');
  assert(!String(options.headers.get('access-control-allow-headers')).toLowerCase().includes('x-github-token'), 'proxy OPTIONS allows X-GitHub-Token');
});

await test('AI 代理从会话注入 GitHub token，忽略浏览器 Authorization，保留 CORS credentials', async () => {
  const { cookie } = await createStudioSession(OWNER_TOKEN);
  const calls = [];
  fetchHandler = async (url, init = {}) => {
    calls.push({ url, init });
    return jsonResponse({ ok: true, content: 'pong' }, 200);
  };
  const request = studioRequest('/api/ai/chat?stream=0', {
    method: 'POST',
    cookie,
    headers: { Authorization: 'Bearer gh_forged_browser_token', 'X-GitHub-Token': 'gh_forged' },
    body: { hello: 'world' }
  });
  const response = await aiProxy({ request, env, params: { path: ['chat'] } });
  assertEqual(response.status, 200, 'AI proxy status');
  assertEqual(calls.length, 1, 'AI upstream call count');
  assertEqual(calls[0].url, 'https://studio-ai.gmyyds2022.workers.dev/chat?stream=0', 'AI upstream URL');
  assertEqual(headerValue(calls[0].init.headers, 'Authorization'), 'Bearer ' + OWNER_TOKEN, 'AI upstream auth');
  assertEqual(headerValue(calls[0].init.headers, 'X-GitHub-Token'), '', 'AI forwarded X-GitHub-Token');
  assertEqual(response.headers.get('access-control-allow-origin'), GITHUB_ORIGIN, 'AI proxy ACAO');
  assertEqual(response.headers.get('access-control-allow-credentials'), 'true', 'AI proxy ACAC');

  const noSession = await aiProxy({
    request: studioRequest('/api/ai/chat', { method: 'POST', headers: { Authorization: 'Bearer ' + OWNER_TOKEN }, body: {} }),
    env,
    params: { path: ['chat'] }
  });
  assertEqual(noSession.status, 401, 'AI proxy without cookie');
  assertEqual(calls.length, 1, 'AI upstream called without session');

  const options = await aiProxy({
    request: new Request(PAGES_ORIGIN + '/api/ai/chat', {
      method: 'OPTIONS',
      headers: { Origin: GITHUB_ORIGIN, 'Access-Control-Request-Headers': 'content-type' }
    }),
    env,
    params: { path: ['chat'] }
  });
  assertEqual(options.status, 204, 'AI OPTIONS status');
  assertEqual(options.headers.get('access-control-allow-credentials'), 'true', 'AI OPTIONS ACAC');
  const allowHeaders = String(options.headers.get('access-control-allow-headers')).toLowerCase();
  assert(!allowHeaders.includes('authorization') && !allowHeaders.includes('x-github-token'), 'AI OPTIONS allows credential headers');
});

await test('AI 代理限制上游路径并拒绝重定向', async () => {
  const { cookie } = await createStudioSession(OWNER_TOKEN);
  assert(aiPathAllowed('/chat') && aiPathAllowed('/private/repos/acme/vault'), 'allowed AI paths');
  assert(!aiPathAllowed('/admin') && !aiPathAllowed('/private/repos/../secret') && !aiPathAllowed('/chat//x'), 'blocked AI paths');
  assert(aiMethodAllowed('/chat', 'POST') && !aiMethodAllowed('/chat', 'DELETE') && !aiMethodAllowed('/chat', 'GET'), 'chat method allowlist');
  assert(aiMethodAllowed('/config', 'GET') && aiMethodAllowed('/config', 'POST') && !aiMethodAllowed('/config', 'DELETE'), 'config method allowlist');
  assert(aiMethodAllowed('/private/repos', 'GET') && aiMethodAllowed('/private/repos', 'POST') && !aiMethodAllowed('/private/repos', 'DELETE'), 'private repos collection methods');
  assert(aiMethodAllowed('/private/repos/foo', 'PATCH') && aiMethodAllowed('/private/repos/foo', 'DELETE') && !aiMethodAllowed('/private/repos/foo', 'POST'), 'private repo item methods');
  assert(aiMethodAllowed('/private/repos/foo/sync', 'POST') && !aiMethodAllowed('/private/repos/foo/sync', 'GET') && aiMethodAllowed('/private/repos/foo/data', 'GET') && !aiMethodAllowed('/private/repos/foo/data', 'POST'), 'private repo sync/data methods');
  fetchHandler = async () => new Response(null, { status: 302, headers: { Location: 'https://evil.example/steal' } });
  const redirectRes = await aiProxy({ request: studioRequest('/api/ai/chat', { method: 'POST', cookie, body: {} }), env, params: { path: ['chat'] } });
  assertEqual(redirectRes.status, 502, 'AI redirect status');
  assertEqual((await redirectRes.json()).error, 'ai_unexpected_redirect', 'AI redirect code');
  let called = false;
  fetchHandler = async () => { called = true; throw new Error('unexpected'); };
  const blocked = await aiProxy({ request: studioRequest('/api/ai/not-allowed', { method: 'POST', cookie, body: {} }), env, params: { path: ['not-allowed'] } });
  assertEqual(blocked.status, 403, 'AI blocked path status');
  assertEqual((await blocked.json()).error, 'ai_path_not_allowed', 'AI blocked path code');
  assert(!called, 'blocked AI path must not call upstream');
});

await test('Admin github-session 用同一 Studio 会话签发站长后台会话与 CORS credentials', async () => {
  const { cookie } = await createStudioSession(OWNER_TOKEN);
  const request = await adminRequest('/auth/github-session', {
    cookie,
    headers: { Authorization: 'Bearer gh_forged', 'X-GitHub-Token': 'gh_forged' }
  });
  const response = await handleAdmin(request, env);
  assertEqual(response.status, 200, 'admin github-session status');
  assertEqual(response.headers.get('access-control-allow-origin'), GITHUB_ORIGIN, 'admin ACAO');
  assertEqual(response.headers.get('access-control-allow-credentials'), 'true', 'admin ACAC');
  const raw = await response.text();
  noSecretLeak(raw, OWNER_TOKEN, 'admin github-session response');
  const data = JSON.parse(raw);
  assert(data.ok && data.token && data.userType === 'platform', 'admin session payload');
  const platformUser = sqlite.prepare('SELECT * FROM mt_platform_users WHERE lower(email)=?').get('owner@example.test');
  assert(platformUser && platformUser.status === 'active', 'platform owner not created');
  const me = await handleAdmin(adminRequest('/auth/me', {
    method: 'GET',
    origin: '',
    headers: { Authorization: 'Bearer ' + data.token }
  }), env);
  assertEqual(me.status, 200, 'admin me status');
  const meData = await me.json();
  assert(meData.ok && meData.effectiveScope === 'platform' && meData.isSuper === true, 'admin me not platform super');
});

await test('Admin github-session 拒绝非站长会话、仅伪造令牌与无 Cookie', async () => {
  const ownerCountBefore = sqlite.prepare('SELECT COUNT(*) AS c FROM mt_platform_users').get().c;
  const other = await createStudioSession(OTHER_TOKEN);
  const nonOwner = await handleAdmin(await adminRequest('/auth/github-session', { cookie: other.cookie }), env);
  assertEqual(nonOwner.status, 403, 'non-owner status');
  assertEqual((await nonOwner.json()).error, 'github_owner_only', 'non-owner code');

  const forged = await handleAdmin(await adminRequest('/auth/github-session', {
    headers: { Authorization: 'Bearer ' + OWNER_TOKEN, 'X-GitHub-Token': OWNER_TOKEN },
    body: { token: OWNER_TOKEN }
  }), env);
  assertEqual(forged.status, 401, 'forged admin session status');
  assertEqual((await forged.json()).error, 'studio_session_required', 'forged admin session code');

  const forbidden = await handleAdmin(await adminRequest('/auth/github-session', {
    origin: 'https://evil.example',
    cookie: other.cookie
  }), env);
  assertEqual(forbidden.status, 403, 'admin forbidden origin status');
  assertEqual((await forbidden.json()).error, 'forbidden_origin', 'admin forbidden origin code');
  const ownerCountAfter = sqlite.prepare('SELECT COUNT(*) AS c FROM mt_platform_users').get().c;
  assertEqual(ownerCountAfter, ownerCountBefore, 'failed admin auth created platform user');
});

await test('Logout 撤销服务端会话并清 Cookie，后续 me/代理/admin 均 401', async () => {
  const { cookie } = await createStudioSession(OWNER_TOKEN);
  const tokenValue = cookie.slice(cookie.indexOf('=') + 1);
  const logoutRes = await handleStudioSession(studioRequest('/api/studio/session/logout', { method: 'POST', cookie }), env);
  assertEqual(logoutRes.status, 200, 'logout status');
  const cleared = findSetCookie(logoutRes, SESSION_COOKIE_NAME);
  assert(cleared && cleared.maxAge === 0, 'logout must clear cookie');
  assertEqual(cleared.attrs.httponly, true, 'logout cookie HttpOnly');
  assertEqual(cleared.attrs.secure, true, 'logout cookie Secure');
  assertEqual(String(cleared.attrs.samesite).toLowerCase(), 'none', 'logout cookie SameSite=None');
  const row = sqlite.prepare('SELECT * FROM studio_sessions WHERE token_hash=?').get(sha256('studio-session:' + tokenValue));
  assert(row && row.revoked_at, 'session not revoked in DB');

  const me = await handleStudioSession(studioRequest('/api/studio/session/me', { cookie }), env);
  assertEqual(me.status, 401, 'revoked me status');
  const github = await githubProxy({ request: studioRequest('/api/github/user', { cookie }), env, params: { path: ['user'] } });
  assertEqual(github.status, 401, 'revoked github proxy status');
  const admin = await handleAdmin(await adminRequest('/auth/github-session', { cookie }), env);
  assertEqual(admin.status, 401, 'revoked admin github-session status');
});

await test('GitHub 代理仓库路径边界：拒绝同前缀其他仓库与父级路径', async () => {
  assertEqual(githubPathAllowed('/user'), true, '/user allowed');
  assertEqual(githubPathAllowed('/repos/lucky95270/lucky95270.github.io'), true, 'repo root allowed');
  assertEqual(githubPathAllowed('/repos/lucky95270/lucky95270.github.io/contents/_posts/a.md'), true, 'repo child allowed');
  assertEqual(githubPathAllowed('/repos/lucky95270/lucky95270.github.io', 'DELETE'), false, 'repo root delete denied');
  assertEqual(githubPathAllowed('/repos/lucky95270/lucky95270.github.io', 'PATCH'), false, 'repo root patch denied');
  assertEqual(githubPathAllowed('/repos/lucky95270/lucky95270.github.io', 'GET'), true, 'repo root GET allowed');
  assertEqual(githubPathAllowed('/user', 'GET'), true, '/user GET allowed');
  assertEqual(githubPathAllowed('/user', 'DELETE'), false, '/user DELETE denied');
  assertEqual(githubPathAllowed('/user', 'PATCH'), false, '/user PATCH denied');
  assertEqual(githubPathAllowed('/repos/lucky95270/lucky95270.github.io/contents/a.md', 'PUT'), true, 'repo child PUT allowed');
  assertEqual(githubPathAllowed('/repos/lucky95270/lucky95270.github.io-evil/contents'), false, 'same-prefix repo rejected');
  assertEqual(githubPathAllowed('/repos/lucky95270/lucky95270.github.io/../secret'), false, 'parent traversal rejected');
  assertEqual(githubPathAllowed(''), false, 'empty path rejected');
});

await test('媒体代理路径白名单：只允许 Studio 使用的四个端点', async () => {
  assertEqual(mediaPathAllowed('/list'), true, '/list allowed');
  assertEqual(mediaPathAllowed('/upload'), true, '/upload allowed');
  assertEqual(mediaPathAllowed('/move'), true, '/move allowed');
  assertEqual(mediaPathAllowed('/object'), true, '/object allowed');
  assertEqual(mediaPathAllowed('/admin'), false, 'unknown media endpoint rejected');
  assertEqual(mediaPathAllowed('/../upload'), false, 'media parent traversal rejected');
  assertEqual(mediaPathAllowed(''), false, 'empty media path rejected');
  assert(mediaMethodAllowed('/list', 'GET') && mediaMethodAllowed('/list', 'HEAD') && !mediaMethodAllowed('/list', 'POST'), 'media list methods');
  assert(mediaMethodAllowed('/upload', 'POST') && !mediaMethodAllowed('/upload', 'GET') && mediaMethodAllowed('/move', 'POST') && !mediaMethodAllowed('/move', 'DELETE'), 'media upload/move methods');
  assert(mediaMethodAllowed('/object', 'GET') && mediaMethodAllowed('/object', 'HEAD') && mediaMethodAllowed('/object', 'DELETE') && !mediaMethodAllowed('/object', 'POST'), 'media object methods');
  const okSrc = new ReadableStream({ start(c) { c.enqueue(new Uint8Array([1, 2])); c.enqueue(new Uint8Array([3, 4])); c.close(); } });
  const okReader = mediaLimitBodyStream(okSrc, 4).getReader(); let okBytes = 0; while (true) { const r = await okReader.read(); if (r.done) break; okBytes += r.value.byteLength; }
  assertEqual(okBytes, 4, 'media stream within limit passes through');
  const bigSrc = new ReadableStream({ start(c) { c.enqueue(new Uint8Array([1, 2, 3])); c.enqueue(new Uint8Array([4, 5, 6])); c.close(); } });
  let streamErr = null; try { const rr = mediaLimitBodyStream(bigSrc, 5).getReader(); while (!(await rr.read()).done) {} } catch (e) { streamErr = e; }
  assert(streamErr && /media_body_too_large/.test(String(streamErr.code || streamErr.message || '')), 'media stream over limit must fail with media_body_too_large');
});

await test('媒体代理转发 Range 请求并保留 206 响应头', async () => {
  const getReq = new Request('https://lucky95270-blog.pages.dev/api/media/object?key=a.mp4', {
    method: 'GET',
    headers: { Range: 'bytes=100-199', 'If-Range': '"etag1"' }
  });
  const forwarded = mediaForwardRequestHeaders({ Authorization: 'Bearer server', 'User-Agent': 'x' }, getReq);
  assertEqual(forwarded.Range, 'bytes=100-199', 'Range forwarded');
  assertEqual(forwarded['If-Range'], '"etag1"', 'If-Range forwarded');
  assertEqual(forwarded.Authorization, 'Bearer server', 'server auth preserved');
  const postReq = new Request('https://lucky95270-blog.pages.dev/api/media/upload', { method: 'POST', headers: { Range: 'bytes=0-1' } });
  const postHeaders = mediaForwardRequestHeaders({}, postReq);
  assert(!('Range' in postHeaders), 'Range must not be forwarded for POST');
  const upstream = new Response('abcd', {
    status: 206,
    headers: {
      'Content-Type': 'video/mp4',
      'Content-Length': '4',
      'Content-Range': 'bytes 100-199/1000',
      'Accept-Ranges': 'bytes',
      ETag: '"etag1"',
      'Last-Modified': 'Wed, 21 Oct 2015 07:28:00 GMT'
    }
  });
  const out = new Headers();
  mediaCopyResponseHeaders(out, upstream);
  assertEqual(out.get('Content-Length'), '4', 'Content-Length preserved');
  assertEqual(out.get('Content-Range'), 'bytes 100-199/1000', 'Content-Range preserved');
  assertEqual(out.get('Accept-Ranges'), 'bytes', 'Accept-Ranges preserved');
  assertEqual(out.get('ETag'), '"etag1"', 'ETag preserved');
  assertEqual(out.get('Last-Modified'), 'Wed, 21 Oct 2015 07:28:00 GMT', 'Last-Modified preserved');
});

await test('GitHub/AI/Media 代理拒绝缺少 Origin 的写请求', async () => {
  const ghReq = studioRequest('/api/github/repos/lucky95270/lucky95270.github.io/contents/a.md', { method: 'PUT', origin: null, cookie: '__Host-studio_github_session=x', body: {} });
  const ghRes = await githubProxy({ request: ghReq, env, params: { path: ['repos', 'lucky95270', 'lucky95270.github.io', 'contents', 'a.md'] } });
  assertEqual(ghRes.status, 403, 'github missing origin write status');
  assertEqual((await ghRes.json()).message, 'forbidden origin', 'github missing origin message');
  const aiRes = await aiProxy({ request: studioRequest('/api/ai/chat', { method: 'POST', origin: null, body: {} }), env, params: { path: ['chat'] } });
  assertEqual(aiRes.status, 403, 'ai missing origin write status');
  assertEqual((await aiRes.json()).error, 'forbidden_origin', 'ai missing origin error');
  const mediaRes = await mediaProxy({ request: new Request('https://lucky95270-blog.pages.dev/api/media/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' } }), env, params: { path: ['upload'] } });
  assertEqual(mediaRes.status, 403, 'media missing origin write status');
  assertEqual((await mediaRes.json()).error, 'forbidden_origin', 'media missing origin error');
  const ghGet = await githubProxy({ request: studioRequest('/api/github/user', { origin: null, cookie: 'bad' }), env, params: { path: ['user'] } });
  assertEqual(ghGet.status, 401, 'GET without Origin remains allowed before session check');
});

await test('生产接口默认拒绝 localhost 来源，显式配置后才允许', async () => {
  const blocked = await handleStudioSession(studioRequest('/api/studio/session/health', { method: 'GET', origin: 'http://localhost:5173' }), env);
  assertEqual(blocked.status, 403, 'localhost origin blocked by default');
  const allowed = await handleStudioSession(studioRequest('/api/studio/session/health', { method: 'GET', origin: 'http://localhost:5173' }), { ...env, STUDIO_ALLOW_LOCAL_ORIGINS: '1' });
  assertEqual(allowed.status, 200, 'localhost origin allowed with flag');
});

await test('Studio 会话端点拒绝缺少 Origin 的 POST 写请求', async () => {
  const logout = await handleStudioSession(studioRequest('/api/studio/session/logout', { method: 'POST', origin: null, cookie: '__Host-studio_github_session=x' }), env);
  assertEqual(logout.status, 403, 'studio logout missing origin status');
  assertEqual((await logout.json()).error, 'forbidden_origin', 'studio logout missing origin error');
  const tokenImport = await handleStudioSession(studioRequest('/api/studio/session/token', { method: 'POST', origin: null, body: { token: 'x' } }), env);
  assertEqual(tokenImport.status, 403, 'studio token import missing origin status');
  const me = await handleStudioSession(studioRequest('/api/studio/session/me', { origin: null }), env);
  assertEqual(me.status, 401, 'GET me without Origin remains allowed before session check');
});

await test('前端静态断言：app.js/admin.js 无浏览器 GitHub Token 存储、请求头与 hash 解析', async () => {
  const app = await readFile(path.join(ROOT, 'assets/studio/app.js'), 'utf8');
  const admin = await readFile(path.join(ROOT, 'assets/studio/admin.js'), 'utf8');
  const githubFn = await readFile(path.join(ROOT, 'functions/api/github/[[path]].js'), 'utf8');
  const aiFn = await readFile(path.join(ROOT, 'functions/api/ai/[[path]].js'), 'utf8');
  const worker = await readFile(path.join(ROOT, 'workers/cms-oauth/src/index.js'), 'utf8');
  const studioHtml = await readFile(path.join(ROOT, 'studio/index.html'), 'utf8');
  const twinJs = await readFile(path.join(ROOT, 'assets/studio/twin.js'), 'utf8');
  const twinCss = await readFile(path.join(ROOT, 'assets/studio/twin.css'), 'utf8');
  const scenePython = null;
  const sceneThree = await readFile(path.join(ROOT, 'assets/js/scene3d-three.js'), 'utf8');
  const sceneViewer = await readFile(path.join(ROOT, 'assets/js/scene3d-viewer.js'), 'utf8');
  const sceneCore = await readFile(path.join(ROOT, 'assets/js/scene3d.js'), 'utf8');
  const postLayout = await readFile(path.join(ROOT, '_layouts/post.html'), 'utf8');
  assert(studioHtml.includes('assets/js/vendor/three.min.js') && studioHtml.includes('assets/studio/twin.js') && studioHtml.includes('assets/js/scene3d-three.js'), 'Studio must load Three renderer and twin workspace');
  assert(studioHtml.includes('data-admin-route="/tenant/twin"'), 'Studio sidebar must expose twin workspace entry');
  assert(postLayout.includes('assets/js/vendor/three.min.js') && postLayout.includes('assets/js/scene3d-three.js'), 'article page must load Three renderer before scene3d');
  assert(admin.includes("route === '/tenant/twin'") && admin.includes('window.AdminTwin.render'), 'admin router must mount twin workspace');
  assert(twinJs.includes('linkOperation') && twinJs.includes('buildBoundScene') && twinJs.includes('autoBindTable') && twinJs.includes('mappings'), 'twin UI must support relation sync, linked ops and 3D bindings');
  const navaraJs = await readFile(path.join(ROOT, 'assets/studio/navara-gis.js'), 'utf8');
  assert(twinJs.includes('mode-navara') && twinJs.includes('AdminTwinNavara'), 'twin UI must expose optional Navara GIS mode');
  assert(navaraJs.includes('@navaramap/three') && navaraJs.includes('ThreeView') && navaraJs.includes('geojson') && navaraJs.includes('flyTo'), 'Navara GIS adapter must load ThreeView and render site GeoJSON');
  assert(sceneThree.includes('THREE.WebGLRenderer') && sceneThree.includes('PCFSoftShadowMap') && sceneThree.includes('Raycaster') && sceneThree.includes('labelTexture'), '3D engine must use Three WebGL PBR renderer');
  assert(sceneThree.includes('MODEL_BUILDERS') && sceneThree.includes('buildHabitat') && sceneThree.includes('buildRack') && sceneThree.includes('buildTank') && sceneThree.includes('buildRobotArm') && sceneThree.includes('buildDrone') && sceneThree.includes('buildHuman') && sceneThree.includes('buildSolar') && sceneThree.includes('buildAntenna') && sceneThree.includes('buildRover') && sceneThree.includes('buildVehicle') && sceneThree.includes('node.anim.rotors') && app.includes('scene3dFitCanvas') && app.includes("field === 'model'") && studioHtml.includes('box:habitat') && studioHtml.includes('box:vehicle') && sceneViewer.includes('fitCanvas') && sceneThree.includes('ctx.scale(scale, scale)') && sceneThree.includes('c.width = 768; c.height = 208') && sceneThree.includes('dir.shadow.mapSize.set(2048, 2048)'), '3D digital twin must provide realistic device models, model editor, animations and high-DPI rendering');
  assert(sceneViewer.includes('设备导航') && sceneViewer.includes('视角预设') && sceneViewer.includes('自动旋转') && sceneViewer.includes('focusObject') && sceneViewer.includes('pointers.size >= 2') && sceneViewer.includes('Math.max(1600') && sceneThree.includes('labelCandidates') && sceneThree.includes('cameraState.target') && sceneThree.includes('node.anim.flow') && sceneCore.includes('setTransform(rawW / W') && sceneCore.includes('flowSpeed') && sceneCore.includes("model: 'habitat'") && sceneCore.includes("model: 'rack'") && app.includes('flowSpeed'), '3D twin must support high-res supersampling, device navigation/focus, view presets, auto rotate, pinch zoom, label declutter, camera target and animated flow paths');
  assert(sceneThree.includes('webglcontextlost') && sceneThree.includes('oldRender(canvas') && sceneThree.includes('navigator.webdriver'), '3D engine must fall back to Canvas2D when WebGL is unavailable/lost');
  assert(sceneViewer.includes('showLabels: showLabels'), '3D viewer must pass showLabels toggle');
  assert(twinCss.includes('.tw-twin-layout') && twinCss.includes('@media (max-width: 860px)'), 'twin workspace responsive styles');
  assert((studioHtml.match(/id="scene3d-zoom"/g) || []).length === 1, '3D zoom control id must be unique');
  assert(admin.includes("can('tenant.articles.edit') && s !== 'trash'"), 'trashed articles must not expose edit button');
  assert(app.includes('登录尝试过于频繁') && app.includes("e.code === 'github_token_invalid'"), 'studio token login errors must be localized');
  assert(admin.includes('assignableRoleOptions') && admin.includes('recordStatusLabel'), 'role options and record status labels UI policies');
  assert(admin.includes("'twin.workspace.save'") && admin.includes("'twin.workspace.operate'"), 'twin audit actions must be localized');
  assert(admin.includes('tailLabel') && admin.includes("assign_role: '分配角色'") && admin.includes("article.batch."), 'audit action dynamic suffixes must be localized');
  assert(twinJs.includes('exportWorkspace') && twinJs.includes("data-tw-op=\"export\"") && twinJs.includes('importWorkspace'), 'twin workspace import/export UI');
  assert(twinJs.includes('deleteTwinView') && twinJs.includes('deleteTwinRelation') && twinJs.includes('deleteTwinBinding') && twinJs.includes('data-tw-view-del'), 'twin view/relation/binding deletion UI');
  assert(twinJs.includes('deleteTwinField') && twinJs.includes('deleteTwinTable') && twinJs.includes('openColumnSettings') && twinJs.includes('data-tw-field-del'), 'twin field/table deletion and column settings UI');
  assert(twinJs.includes('openEditTable') && twinJs.includes('openEditField') && twinJs.includes('openEditView') && twinJs.includes('data-tw-field-edit'), 'twin table/field/view editing UI');
  assert(twinJs.includes('openFilters') && twinJs.includes('filterMatches') && twinJs.includes('view.filters') && twinJs.includes('saveWorkspace(\'更新视图排序\''), 'twin view filters and persistent sorting UI');
  assert(twinJs.includes('formulaValue') && twinJs.includes('formulaConfigHtml') && twinJs.includes('valueOfField') && twinJs.includes('data-tw-view-limit'), 'twin formula/rollup fields and view limit UI');
  assert(twinJs.includes('无法从 CDN 加载 Navara 模块') && sceneThree.includes('slice(0, 2)'), 'Navara friendly errors and 3D dual-metric labels');
  assert(twinJs.includes('ftarget.id === tableId') && twinJs.includes('delete f.formula') && twinJs.includes('data-filter-val-wrap') && twinJs.includes('valWrap'), 'formula cleanup and typed filter value UI');
  assert(twinJs.includes('b.rowId === rowId') && twinJs.includes('v.sortField === fieldKey') && twinJs.includes('cleanupFormulasForRelation'), 'row deletion binding cleanup, field view reference cleanup, relation formula cleanup');
  const moonJs = await readFile(path.join(ROOT, 'assets/js/scene3d-moon.js'), 'utf8');
  assert(twinJs.includes('mode-moon') && twinJs.includes('mountMoon') && twinJs.includes('MGSceneMoon'), 'twin UI must integrate MoonBase multi-scale mode');
  assert(twinJs.includes('var liveScene = sceneOf(S.sceneId) || sceneDef') && twinJs.includes('liveScene.scene.moonState = st'), 'moon state persistence must resolve latest workspace scene after saves');
  assert(moonJs.includes('太空轨道') && moonJs.includes('月球轨道') && moonJs.includes('月面基地') && moonJs.includes('基地内部') && moonJs.includes('scene3d-moon') === false, 'moon scene must define four scale levels');
  assert(moonJs.includes('initThree') && moonJs.includes('initCanvas2D') && moonJs.includes('ACESFilmicToneMapping') && moonJs.includes('getMaxAnisotropy') && moonJs.includes('setPixelRatio'), 'moon scene must support high quality WebGL and Canvas fallback');
  assert(moonJs.includes('hab_core') && moonJs.includes('console_main') && moonJs.includes('astronaut_1') && moonJs.includes('buildSurfaceObject') && moonJs.includes('buildInteriorObject'), 'moon scene must contain surface and interior equipment/crew');
  assert(moonJs.includes('pointerdown') && moonJs.includes('dragPlane') && moonJs.includes('data-moon-param') && moonJs.includes('data-moon-enter') && moonJs.includes('intersectObjects'), 'moon scene must support click, drag, parameter and interior interaction');
  assert(moonJs.includes('/assets/img/moon/2k_moon.jpg') && moonJs.includes('/assets/img/moon/2k_earth_daymap.jpg') && moonJs.includes('/assets/img/moon/2k_earth_clouds.jpg') && moonJs.includes('/assets/img/moon/8k_stars_milky_way.jpg') && moonJs.includes('Solar System Scope'), 'moon scene must load real high-resolution textures with attribution');
  assert(moonJs.includes('sun.castShadow = !softwareGpu') && moonJs.includes('shadow.mapSize.set(2048, 2048)') && moonJs.includes('setInteriorZone') && moonJs.includes('data-moon-obj-status') && moonJs.includes('efficiency') && moonJs.includes('baseBackingDpr'), 'moon scene must support shadows, interior zones, object status/efficiency and high-DPI canvas');
  assert(moonJs.includes('sunAngle') && moonJs.includes('solarPanels') && moonJs.includes('DodecahedronGeometry') && moonJs.includes('beaconLight') && moonJs.includes('dustPoints'), 'moon scene must support sun angle, solar tracking, rocks, beacon and dust');
  assert(moonJs.includes('/assets/img/moon/8k_moon.jpg') && moonJs.includes('/assets/img/moon/8k_earth_daymap.jpg') && moonJs.includes('/assets/img/moon/8k_earth_nightmap.jpg') && moonJs.includes('ensureHighResTextures') && moonJs.includes('ShaderMaterial') && moonJs.includes('earthNightMesh'), 'moon scene must support lazy 8K tier and earth night lights');
  assert(moonJs.includes('panByPixels') && moonJs.includes('pointer.panStart') && moonJs.includes('moon-perf') && moonJs.includes('FPS'), 'moon scene must support camera pan, FPS HUD and hover feedback');
  assert(moonJs.includes('data-moon-walk') && moonJs.includes('data-moon-orbit') && moonJs.includes('data-moon-focus-view') && moonJs.includes('moon-log') && moonJs.includes('walkEnabled') && moonJs.includes('setWalkMode') && moonJs.includes('setAutoRotate'), 'moon scene must support walkthrough, auto orbit, operation log and focus view');
  assert(moonJs.includes('sunAzimuth') && moonJs.includes('data-moon-labels') && moonJs.includes('data-moon-tour') && moonJs.includes('data-moon-export') && moonJs.includes('OXYGEN LOW') && moonJs.includes('lampCold'), 'moon scene must support sun azimuth, labels toggle, tour, config export and temperature/oxygen lighting');
  assert(moonJs.includes('data-moon-import') && moonJs.includes('applyImportedState') && moonJs.includes('data-moon-preset') && moonJs.includes('data-moon-view-reset') && moonJs.includes('craterDiscGeo') && moonJs.includes('ridgeGeo2') && moonJs.includes('resetView'), 'moon scene must support config import, presets, view reset and crater/ridge terrain');
  assert(moonJs.includes('data-moon-walk-dir') && moonJs.includes('data-moon-quick-status') && moonJs.includes('data-moon-obj-reset') && moonJs.includes('setWalkKey') && moonJs.includes('setCamera') && moonJs.includes('moon-hud-actions') && moonJs.includes('camPayload'), 'moon scene must support mobile walk pad, camera export/import, quick object status and single-object reset');
  assert(moonJs.includes('data-moon-measure') && moonJs.includes('measureFirst') && moonJs.includes('data-moon-top-view') && moonJs.includes('data-moon-grid') && moonJs.includes('GridHelper') && moonJs.includes('setGridVisible') && moonJs.includes('moonLabel') && moonJs.includes('data-moon-reset-all-objs'), 'moon scene must support measuring, top view, clickable labels, grid toggle and full object reset');
  assert(moonJs.includes('data-moon-alerts') && moonJs.includes('data-moon-inspect-alerts') && moonJs.includes('data-moon-repair-alerts') && moonJs.includes('巡检告警对象') && moonJs.includes('已修复告警对象') && moonJs.includes('alertPulse'), 'moon scene must support alert center, alert inspection, repair and warning pulse');
  assert(moonJs.includes('WebGL 上下文不可用') && moonJs.includes('data-moon-retry-webgl') && moonJs.includes('starCache') && moonJs.includes('已切换到高清 Canvas 2D') && moonJs.includes('moon-fallback'), 'moon scene must preflight WebGL, cache stars, log fallback and retry WebGL');
  assert(moonJs.includes('canvasTextures') && moonJs.includes('ensureCanvasHighResTextures') && moonJs.includes('renderStarCache') && moonJs.includes("loadCanvasTexture('moon', '/assets/img/moon/2k_moon.jpg')") && moonJs.includes("loadCanvasTexture('stars', '/assets/img/moon/8k_stars_milky_way.jpg')") && moonJs.includes("loadCanvasTexture('moon', '/assets/img/moon/8k_moon.jpg')"), 'moon Canvas fallback must load real 2K/8K moon, earth, clouds and stars textures');
  assert(moonJs.includes('coverMetrics') && moonJs.includes('toLogical') && moonJs.includes('Math.round(960 * effDpr)') && moonJs.includes('画布') === false && moonJs.includes('gfade') && twinCss.includes('object-fit: cover') && twinCss.includes('grid-template-columns:repeat(3,minmax(0,1fr))'), 'moon Canvas must keep 16:9 aspect with cover mapping, ground texture overlay and compact mobile HUD');
  assert(moonJs.includes('didDrag') && moonJs.includes('function onCancel') && moonJs.includes('solarSkew') && moonJs.includes('sunElevDraw') && moonJs.includes('focusPulseUntil') && moonJs.includes('focusPulseId'), 'moon Canvas must fix double-click, cancel pointer, link solar/sun params and show focus pulse');
  assert(moonJs.includes('baseBackingDpr') && moonJs.includes('qScale') && moonJs.includes('ibob') && moonJs.includes('wasDrag') && moonJs.includes('pointerleave') && moonJs.includes('0.42 - light'), 'moon Canvas must scale backing by quality, animate gravity, preserve canceled drag, dim low-light interior and reset hover cursor');
  assert(moonJs.includes('data-moon-fit') && moonJs.includes('setFitMode') && moonJs.includes('canvasContain') && moonJs.includes('Math.min(r.width / 960, r.height / 540)') && twinCss.includes('.moon-root.moon-contain .moon-canvas-host canvas'), 'moon Canvas must support contain/cover fit toggle with accurate pointer mapping');
  assert(moonJs.includes('sunAzSky') && moonJs.includes('sunElSky') && moonJs.includes('sunDay') && moonJs.includes('nightGlow') && moonJs.includes('dustVis') && moonJs.includes('hGa'), 'moon Canvas must render sun sky/horizon glow, cast shadows, night window glow and dust linked to sun params');
  assert(moonJs.includes('zoneTintMap') && moonJs.includes('lampFactor') && moonJs.includes('TEMP LOW') && moonJs.includes('POWER LOW') && moonJs.includes('strokeRect(4, 4, 952, 532)'), 'moon Canvas interior must show zone tint, power-dimmed lamps and O2/temperature/power warning feedback');
  assert(moonJs.includes('allowSoftwareWebgl') && moonJs.includes('检测到软件 WebGL 渲染器') && moonJs.includes('data-moon-fallback-reason') && moonJs.includes('检测到软件 WebGL，已使用高清 Canvas 2D 渲染'), 'moon scene must auto-fallback to Canvas on software WebGL and allow manual retry');
  assert(moonJs.includes('data-moon-fullscreen') && moonJs.includes('moon-pseudo-fullscreen') && moonJs.includes('onFullscreenChange') && moonJs.includes('退出全屏') && moonJs.includes('hudActions.appendChild(fullBtn)') && twinCss.includes('moon-root.moon-pseudo-fullscreen'), 'moon scene must support robust fullscreen with pseudo fallback, state sync, Esc exit and HUD action placement');
  assert(moonJs.includes('moon-pseudo-fullscreen-lock') && twinCss.includes('body.moon-pseudo-fullscreen-lock'), 'moon pseudo-fullscreen must lock background scroll and restore on exit/dispose');
  assert(moonJs.includes('createImageBitmap') && moonJs.includes('resizeWidth: maxW') && moonJs.includes('canvasTextureSeq') && moonJs.includes('textureMode') && moonJs.includes('tex.close()') && moonJs.includes('key === \'stars\' ? 2048'), 'moon Canvas must downscale 8K textures with createImageBitmap, prevent load races and release bitmaps');
  assert(moonJs.includes('new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference:') && moonJs.includes('softwareGpu') && moonJs.includes('data-moon-webgl-lost') && moonJs.includes('WebGL 兼容') === false && moonJs.includes('shadowMaps: !softwareGpu') && moonJs.indexOf('function ensureHighResTextures') >= 0 && moonJs.indexOf('function ensureHighResTextures') < moonJs.indexOf("loadImageTexture('/assets/img/moon/8k_stars_milky_way.jpg'") && twinJs.includes('MGScene3D.dispose(prev3d)') && sceneThree.includes('eng.dispose = function') && sceneThree.includes('forceContextLoss') && sceneThree.includes('if (st.disposed) return;'), 'moon WebGL must use standard single renderer, lazy-load 8K stars, detect software GPU, dispose previous 3D context and record context loss reason');
  assert(twinCss.includes('.moon-focus-mode') && twinCss.includes('.moon-log') && twinCss.includes('.moon-btn.is-on') && twinCss.includes('.moon-hud-btn') && twinCss.includes('.moon-alert-danger') && twinCss.includes('.moon-alerts'), 'moon CSS must style focus mode, operation log, active buttons and alert center');
  assert(twinCss.includes('.moon-presets') && twinCss.includes('.moon-preset-btn'), 'moon CSS must style preset buttons');
  assert(twinCss.includes('.moon-walk-pad') && twinCss.includes('.moon-chip') && twinCss.includes('.moon-hud-actions'), 'moon CSS must style walk pad, quick status chips and HUD action group');
  assert(moonJs.includes('pointer.pinch') && moonJs.includes('keyLevelMap') && moonJs.includes('focusSelected') && moonJs.includes('screenshot') && moonJs.includes('data-moon-shot'), 'moon scene must support touch pinch, keyboard level shortcuts, focus and screenshot');
  for (const [name, minSize] of [['2k_moon.jpg', 800000], ['2k_earth_daymap.jpg', 350000], ['2k_earth_clouds.jpg', 700000], ['8k_stars_milky_way.jpg', 1500000], ['8k_moon.jpg', 10000000], ['8k_earth_daymap.jpg', 3000000], ['8k_earth_nightmap.jpg', 2000000]]) {
    const buf = await readFile(path.join(ROOT, 'assets/img/moon', name));
    assert(buf.length >= minSize, 'moon texture asset missing or too small: ' + name);
  }
  assert(twinJs.includes('openEditRelation') && twinJs.includes('data-tw-rel-edit') && twinJs.includes('duplicateRow') && twinJs.includes('data-tw-dup-row'), 'twin relation editing and row duplication UI');
  assert(admin.includes("site: '站点设置'") && admin.includes("integrations: '第三方服务'"), 'settings audit labels must be localized');
  assert(admin.includes('adoptSessionToken') && admin.includes('cannot_force_logout_self') && admin.includes("unban: '解封'"), 'self edit token adoption, self force logout error and audit unban labels');
  assert(admin.includes('cannot_reset_own_password') && admin.includes('var isSelf = r.id === selfId') && admin.includes('!isSelf && can(\'platform.admins.reset_password\')'), 'platform admin UI must hide self reset/force logout/toggle buttons');
  assert(twinJs.includes('tw-cell-readonly') && twinJs.includes('记录ID为主键'), 'twin grid record id cell must be readonly');
  assert(admin.includes('if (keepId && r.id === keepId) return true;'), 'assignable role options must retain current role even if non-assignable');
  assert(admin.includes('notificationTypeLabel') && admin.includes('NOTIFICATION_TYPE_LABELS'), 'notification types must be localized');
  const mediaFn = await readFile(path.join(ROOT, 'functions/api/media/[[path]].js'), 'utf8');
  assert(mediaFn.includes('STUDIO_ALLOWED_ORIGINS') && mediaFn.includes('media_unexpected_redirect'), 'media proxy must honor extra origins and reject upstream redirects');
  const publicAuthFn = await readFile(path.join(ROOT, 'functions/api/public-auth/_core.js'), 'utf8');
  assert(publicAuthFn.includes('PUBLIC_AUTH_ALLOW_LOCAL_ORIGINS'), 'public auth local origins must be opt-in');
  assert(admin.includes("options: f.options.map(function (s)"), 'record form status options must be localized');

  assert(!app.includes('X-GitHub-Token'), 'app.js still sends X-GitHub-Token');
  assert(!app.includes('studio_gh_token'), 'app.js still references GitHub token storage');
  assert(!app.includes('studio_token='), 'app.js still parses hash token');
  assert(!app.includes('state.token'), 'app.js still keeps state.token');
  assert(!app.includes('Authorization'), 'app.js still sends Authorization token');
  assert(app.includes("credentials: 'include'"), 'app.js missing credentials include');
  assert(app.includes('studio_ticket') && app.includes('/exchange'), 'app.js missing ticket exchange');

  assert(!admin.includes('X-GitHub-Token'), 'admin.js still sends X-GitHub-Token');
  assert(!admin.includes('githubToken'), 'admin.js still stores githubToken');
  assert(!admin.includes("'/auth/github'"), 'admin.js still calls legacy auth/github');
  assert(admin.includes("'/auth/github-session'"), 'admin.js missing github-session login');
  assert(admin.includes("credentials: 'include'"), 'admin.js missing credentials include');
  assert(admin.includes('r.mutedUntil && Number(r.mutedUntil) > Date.now()'), 'admin.js must not show expired timed mute as active');
  assert(admin.includes("r.status !== 'banned'"), 'admin.js must hide toggle disable for banned users');
  assert(admin.includes('render(state.route, ctx.root || root)'), 'forced password change must rerender from outer admin root');
  assert(!admin.includes('账号所有内容默认隐藏'), 'ban prompt must not claim content is hidden when backend does not hide it');
  assert(admin.includes('data-invite-revoke'), 'admin.js missing invite revoke action');
  assert(admin.includes('或直接输入用户邮箱'), 'temp grant form must allow selecting users beyond first 100 by email');
  assert(admin.includes("if (can('platform.plans.view'))"), 'tenants page must guard plans fetch by permission');
  assert(admin.includes("if (can('platform.roles.view'))"), 'admins page must guard roles fetch by permission');
  assert(admin.includes("state.me.isSuper && can('platform.tenants.trash')"), 'trash/restore buttons must require super admin');
  assert(admin.includes("if (can('tenant.roles.view'))"), 'users page must guard roles fetch by permission');
  assert(admin.includes("if (can('platform.plans.view')) { try { plans = (await api('/platform/plans')).plans || []; } catch (e) {} }"), 'quotas page must guard plans fetch by permission');
  assert(admin.includes("m.status === 'disabled'"), 'tenant menu UI must visibly mark disabled menus');
  assert(admin.includes("if (route === '/platform/ops') return { any: ['platform.ops.view'] };"), 'platform ops route must match overview view permission');
  assert(admin.includes('r.isPrimary ?'), 'role members UI must mark primary role members');
  assert(admin.includes("primary_role_locked: '主角色成员请通过用户编辑调整角色'"), 'error map must translate primary role lock');
  assert(admin.includes("invalid_setting_key: '设置键不合法'"), 'error map must translate invalid setting key');
  assert(admin.includes("canResetPwd = can('tenant.users.reset_password')"), 'user form password field must respect reset password permission');
  assert(admin.includes("if (!isRenew) body.planId = x.planId;") && admin.includes("if (route === '/tenant/subscription') return { any: ['tenant.subscription.view'] };"), 'subscription route and renew form plan guard');
  assert(admin.includes("if (route === '/platform/risk') return { any: ['platform.risk.view'] };") && admin.includes("if (route === '/tenant/blacklists') return { any: ['tenant.blacklists.view'] };"), 'record route permissions must match view API');
  assert(admin.includes('isPlatformAudit') && admin.includes('data-appeal-view'), 'audit scope filter and appeal evidence viewer');
  assert(admin.includes('function roleOptions(roles, activeOnly, keepId)') && admin.includes("assignableRoleOptions(roles, true, user ? user.roleId : '')"), 'admin forms must filter inactive roles while keeping current role');
  assert(admin.includes("plans.filter(function (p) { return p.status === 'active'; })"), 'tenant create/upgrade forms must filter inactive plans');
  assert(admin.includes("[['', '无（不继承）']]"), 'role create form must default to no parent role');
  assert(admin.includes('a-perm-reason') && admin.includes('id="au-from"') && admin.includes('id="au-to"'), 'role permission reason and audit date filters');
  assert(admin.includes('tempGrants') && admin.includes('roleNames.indexOf(r.name) < 0'), 'user detail must dedupe roles and show temp grants');
  assert(admin.includes("['lume-dark', '流光暗色']") && admin.includes("['aurora', '极光']"), 'site settings must expose all supported themes');
  assert(admin.includes("perm: 'tenant.subscription.view'") && admin.includes("route: '/tenant/audit'") && admin.includes("route: '/tenant/backups'"), 'system hub cards must match routes and expose audit/backups');
  assert(admin.includes("adminFields.push({ key: 'reason', label: '操作原因'") && admin.includes("hint: '留空自动生成，首次登录强制修改' }, { key: 'reason'") && admin.includes("{ key: 'features', label: '功能权限集（JSON 数组）', type: 'textarea' }, { key: 'benefits', label: '购买权益说明（JSON 数组）', type: 'textarea' }, { key: 'reason'"), 'tenant/plan/admin forms must collect audit reason');
  assert(admin.includes('descendants[x.id]'), 'role edit parent select must exclude descendants');
  assert(admin.includes('data-user-action="unmute"') && admin.includes("action === 'unmute'"), 'user list must expose unmute action');
  assert(admin.includes('data-record-action="schedule"') && admin.includes('定时发布 · '), 'article UI must expose schedule action');
  assert(admin.includes('function currentStatus()') && admin.includes('当前视图固定状态：'), 'fixed status pages must lock status filter');
  assert(admin.includes("download('/tenant/users/export?' + qs.toString()") && admin.includes("var eq = new URLSearchParams(); if (q.q) eq.set('q', q.q);"), 'user and tenant exports must carry active filters');
  assert(admin.includes('id="u-muted"') && admin.includes('仅禁言中') && !admin.includes("['pending', '待接受']"), 'user filters must expose muted filter without invalid pending option');
  assert(admin.includes('id="a-sg-create"') && admin.includes('data-sg-revoke') && admin.includes('platformEmail'), 'tenant security page must manage support grants');
  assert(admin.includes('Object.keys(articleCounts).reduce'), 'dashboard article quota usage must include all non-deleted article statuses');
  assert(admin.includes("api('/platform/announcements?' + aqs.toString()") && admin.includes('id="ann-page-size"'), 'announcements must use server pagination');
  assert(admin.includes("startsAt', label: '生效时间', type: 'datetime' }, { key: 'endsAt', label: '过期时间', type: 'datetime' }, { key: 'reason', label: '操作原因'"), 'announcement form must collect audit reason');
  assert(admin.includes('p <= quotaPages && p <= 100') && admin.includes('quotaHint'), 'quota center must load all tenant pages with cap hint');
  assert(admin.includes('var quotaActions =') && admin.includes("data-go-route=\"/tenant/subscription\""), 'tenant quota actions must respect permissions');
  assert(admin.includes('me.notices') && admin.includes('a-notices'), 'admin bar must render tenant/platform announcements');
  assert(admin.includes('var artCounts = d.recordCounts.articles || {}') && admin.includes('Object.keys(artCounts).reduce'), 'topbar article quota must count all non-deleted statuses');
  assert(admin.includes('status: d.status, reason: d.reason') && admin.includes('privileges: d.privileges, reason: d.reason'), 'tag/level forms must send audit reason');
  assert(admin.includes('id="admin-notifications"') && admin.includes('data-notif-read') && admin.includes('a-notif-readall'), 'dashboard must show notification center with mark read');
  assert(admin.includes('id="a-new-rn"') && admin.includes('id="a-new-appeal"'), 'realname and appeals pages must expose admin create entries');
  assert(admin.includes("api('/tenant/invites?page=' + invitePage") && admin.includes('id="inv-page-size"'), 'invite records must use server pagination');
  assert(admin.includes("route === '/tenant/articles'") && admin.includes("route === '/tenant/backups'"), 'record routes must have route permission metadata');
  assert(admin.includes("canAny(['tenant.users.view', 'tenant.dashboard.view', 'tenant.stats.view'])"), 'notification center visibility must match backend permission');
  assert(admin.includes("hint: '用户超过100人时使用；填写后优先按邮箱匹配活跃用户'") && admin.includes('{ userEmail: String(d.userEmail).trim() }'), 'realname/appeals create must support email fallback');
  assert(admin.includes('id="rn-page-size"') && admin.includes('id="ap-page-size"'), 'realname and appeals lists must use server pagination');
  assert(admin.includes('var muteText =') && admin.includes('<span>禁言状态</span>'), 'user detail must show accurate muted state');
  assert(admin.includes('id="notif-page-size"') && admin.includes('id="tg-page-size"') && admin.includes('id="bl-page-size"') && admin.includes('id="sg-page-size"'), 'notification/temp-grant/blacklist/support-grant lists must use server pagination');
  assert(admin.includes('data-plan-del') && admin.includes('data-admin-delete'), 'plan and platform admin pages must expose delete actions');
  assert(admin.includes("var labels = { active: '启用'") && admin.includes('function actionLabel'), 'admin badges and audit actions must be localized');
  assert(admin.includes('data-record-check') && admin.includes('record-batch-go') && admin.includes('actionLabel(r.action)'), 'article batch UI and audit action labels must be wired');
  assert(admin.includes('r.isTemporary') && admin.includes('userBatchActions.push([\'assign_role\'') , 'role temp members and batch role options UI');
  assert(admin.includes('existingMemberIds') && admin.includes('roleInactive'), 'role member dialog must exclude existing/inactive users and disable add for inactive roles');
  assert(admin.includes("label: '处理结果'"), 'appeal table must display resolution');
  assert(admin.includes('未统计实际用量'), 'tenant quota page must not fabricate zero usage for untracked metrics');
  assert(admin.includes("if (r.status === 'trashed')") && admin.includes("data-ts aria-label=\"按状态筛选租户\">' + selectOpts(trash ?"), 'tenant trash filter and restore affordance');
  assert(admin.includes('id="a-menu-reason"') && admin.includes("body: { items: items, reason: reason }"), 'tenant menu management must require audit reason');

  assert(!githubFn.includes("request.headers.get('X-GitHub-Token')"), 'GitHub proxy reads browser token header');
  assert(!aiFn.includes("request.headers.get('Authorization')"), 'AI proxy reads browser Authorization');
  assert(!worker.includes('target.hash = "studio_token='), 'Worker still writes raw token to hash');
});

globalThis.fetch = originalFetch;
await rm(tmp, { recursive: true, force: true });

console.log('============================================================');
console.log(`PASS studio-auth: ${pass} passed, ${fail} failed`);
if (fail) {
  for (const failure of failures) console.error('\n' + failure.name + '\n' + String(failure.error.stack || failure.error));
  process.exit(1);
}
