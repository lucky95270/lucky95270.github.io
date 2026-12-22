/* Studio GitHub 服务端会话（Cloudflare Pages Functions + D1）
 *
 * 路由入口：functions/api/studio/session/[[path]].js
 * 端点：
 *   POST /api/studio/session/exchange  一次性加密票据 -> HttpOnly Cookie 会话
 *   POST /api/studio/session/token     校验并导入 PAT（服务端加密保存）
 *   GET  /api/studio/session/me        读取当前会话与 GitHub 基础资料
 *   POST /api/studio/session/logout    撤销当前 Cookie 会话
 *
 * 安全要点：
 *   - OAuth 票据由 cms-oauth Worker 使用 GITHUB_CLIENT_SECRET 派生的 AES-256-GCM
 *     密钥加密；票据短时有效，jti 哈希写入 D1 防止重放。
 *   - 浏览器只保存 __Host-studio_github_session 随机令牌，Cookie 为
 *     HttpOnly; Secure; SameSite=None; Path=/，GitHub Token 永不返回浏览器。
 *   - studio_sessions 只保存会话令牌哈希与加密后的 GitHub Token，不保存明文。
 */
const ALLOWED_ORIGINS_DEFAULT = ['https://lucky95270.github.io', 'https://lucky95270-blog.pages.dev'];
const SESSION_COOKIE_NAME = '__Host-studio_github_session';
const TICKET_PREFIX = 'v1';
const TICKET_KEY_PURPOSE = 'studio-oauth-ticket:v1';
const SESSION_TOKEN_PURPOSE = 'studio-github-token:v1';
const MAX_BODY_BYTES = 16 * 1024;
const MAX_TICKET_LENGTH = 8192;
const MAX_TICKET_LIFETIME_MS = 10 * 60 * 1000;
const STUDIO_SECURITY_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; sandbox" };
const encoder = new TextEncoder();
const decoder = new TextDecoder();

class HttpError extends Error {
  constructor(status, code, extra = {}, headers = {}) {
    super(code);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.extra = extra || {};
    this.headers = headers || {};
  }
}

function fail(status, code, extra, headers) { throw new HttpError(status, code, extra, headers); }
function now() { return Date.now(); }
function str(value, max = 500) { return String(value == null ? '' : value).trim().slice(0, max); }
function envInt(env, key, fallback, min = 1, max = 1000000) {
  const raw = env && env[key];
  if (raw === undefined || raw === null || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}
function safeJson(text, fallback) {
  try { const parsed = JSON.parse(String(text || '')); return parsed && typeof parsed === 'object' ? parsed : fallback; } catch (e) { return fallback; }
}
function isUninitializedError(err) {
  return /no such table|no such column|no such index/i.test(String((err && err.message) || ''));
}

/* ---------------- HTTP / CORS ---------------- */
function originOf(request) { return request.headers.get('Origin') || ''; }
function configuredOrigins(env) {
  const extra = String((env && env.STUDIO_ALLOWED_ORIGINS) || '').split(',').map((item) => item.trim()).filter(Boolean);
  return [...new Set([...ALLOWED_ORIGINS_DEFAULT, ...extra])];
}
function requestOrigin(request) {
  try { return new URL(request.url).origin; } catch (e) { return ''; }
}
function isLocalOrigin(origin) { return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin); }
function allowOrigin(request, env) {
  const origin = originOf(request);
  if (!origin) return '';
  if (origin === requestOrigin(request) || configuredOrigins(env).includes(origin) || (isLocalOrigin(origin) && String((env && env.STUDIO_ALLOW_LOCAL_ORIGINS) || '') === '1')) return origin;
  return '';
}
function isOriginAllowed(request, env) {
  const origin = originOf(request);
  if (!origin) return ['GET', 'HEAD', 'OPTIONS'].includes(request.method);
  return !!allowOrigin(request, env);
}
function corsHeaders(request, env, methods = 'GET, POST') {
  const headers = {
    Vary: 'Origin',
    'Access-Control-Allow-Methods': methods + ', OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Access-Control-Max-Age': '600',
    'X-Content-Type-Options': 'nosniff'
  };
  const origin = allowOrigin(request, env);
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return headers;
}
function respond(request, env, body, status = 200, extra = {}) {
  const headers = Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...STUDIO_SECURITY_HEADERS
  }, corsHeaders(request, env), extra);
  return new Response(JSON.stringify(body), { status, headers });
}
function preflight(request, env) {
  if (!isOriginAllowed(request, env)) {
    return new Response(null, { status: 403, headers: Object.assign({ Vary: 'Origin', 'Cache-Control': 'no-store' }, STUDIO_SECURITY_HEADERS) });
  }
  return new Response(null, { status: 204, headers: Object.assign(corsHeaders(request, env), STUDIO_SECURITY_HEADERS, { 'Cache-Control': 'no-store' }) });
}
function errorResponse(request, env, err) {
  const status = err instanceof HttpError ? err.status : 500;
  const code = err instanceof HttpError ? err.code : 'internal_error';
  if (!(err instanceof HttpError)) console.error('[studio-session]', err && err.stack ? err.stack : err);
  const extra = Object.assign({ ok: false, error: code }, err instanceof HttpError ? (err.extra || {}) : {});
  const headers = err instanceof HttpError ? (err.headers || {}) : {};
  return respond(request, env, extra, status, headers);
}
async function readTextLimited(request, maxBytes) {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = []; let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      if (!part.value) continue;
      total += part.value.byteLength;
      if (total > maxBytes) { try { await reader.cancel(); } catch (e) {} fail(413, 'body_too_large'); }
      chunks.push(part.value);
    }
  } finally { try { reader.releaseLock(); } catch (e) {} }
  const out = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(out);
}
async function readJson(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || '')) {
    fail(415, 'unsupported_media_type');
  }
  const text = await readTextLimited(request, MAX_BODY_BYTES);
  let body;
  try { body = text ? JSON.parse(text) : {}; } catch (e) { fail(400, 'invalid_json'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'invalid_body');
  return body;
}

/* ---------------- crypto ---------------- */
function b64urlEncode(bytes) {
  let binary = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) binary += String.fromCharCode(arr[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function b64urlDecode(text) {
  const value = String(text || '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = value + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}
async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(String(value)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
function requireSecret(env) {
  // 优先使用 Pages 与 OAuth Worker 共享的 STUDIO_SESSION_SECRET；未配置时回退到
  // GitHub OAuth Client Secret（便于与既有 Worker 保持一致）。
  const secret = String((env && (env.STUDIO_SESSION_SECRET || env.GITHUB_CLIENT_SECRET)) || '');
  if (secret.length < 16) fail(503, 'studio_auth_unconfigured');
  return secret;
}
async function deriveAesKey(secret, purpose) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(purpose + ':' + String(secret)));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
async function encryptText(plaintext, purpose, secret) {
  const key = await deriveAesKey(secret, purpose);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(purpose) },
    key,
    encoder.encode(String(plaintext))
  );
  return TICKET_PREFIX + '.' + b64urlEncode(iv) + '.' + b64urlEncode(new Uint8Array(ciphertext));
}
async function decryptText(token, purpose, secret) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || parts[0] !== TICKET_PREFIX || !parts[1] || !parts[2]) fail(401, 'invalid_ticket');
  let iv;
  let ciphertext;
  try { iv = b64urlDecode(parts[1]); ciphertext = b64urlDecode(parts[2]); } catch (e) { fail(401, 'invalid_ticket'); }
  if (iv.length !== 12 || !ciphertext.length) fail(401, 'invalid_ticket');
  const key = await deriveAesKey(secret, purpose);
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: encoder.encode(purpose) },
      key,
      ciphertext
    );
    return decoder.decode(plain);
  } catch (e) {
    fail(401, 'invalid_ticket');
  }
}
export async function encryptStudioTicket(payload, secret) {
  if (String(secret || '').length < 16) fail(503, 'studio_auth_unconfigured');
  return encryptText(JSON.stringify(payload), TICKET_KEY_PURPOSE, secret);
}
export async function decryptStudioTicket(ticket, secret) {
  if (String(secret || '').length < 16) fail(503, 'studio_auth_unconfigured');
  const text = await decryptText(ticket, TICKET_KEY_PURPOSE, secret);
  let payload;
  try { payload = JSON.parse(text); } catch (e) { fail(401, 'invalid_ticket'); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.v !== 1) fail(401, 'invalid_ticket');
  return payload;
}
function randomToken(bytes = 32) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return b64urlEncode(arr);
}
async function hashSessionToken(token) { return sha256Hex('studio-session:' + String(token)); }
async function hashTicketId(jti) { return sha256Hex('studio-ticket:' + String(jti)); }

/* ---------------- cookies ---------------- */
function cookieValue(request, name) {
  const raw = request.headers.get('Cookie') || '';
  if (!raw) return '';
  const parts = raw.split(';');
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i].trim();
    const eq = part.indexOf('=');
    if (eq <= 0 || part.slice(0, eq).trim() !== name) continue;
    const value = part.slice(eq + 1).trim();
    try { return decodeURIComponent(value); } catch (e) { return ''; }
  }
  return '';
}
function sessionCookieToken(request) {
  const token = cookieValue(request, SESSION_COOKIE_NAME);
  return /^[A-Za-z0-9_-]{32,128}$/.test(token) ? token : '';
}
function sessionCookieHeader(token, maxAgeSeconds) {
  const maxAge = Math.max(0, Math.floor(Number(maxAgeSeconds) || 0));
  const parts = [
    SESSION_COOKIE_NAME + '=' + encodeURIComponent(String(token || '')),
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Max-Age=' + maxAge
  ];
  if (maxAge === 0) parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  return parts.join('; ');
}
function clearSessionCookieHeader() { return sessionCookieHeader('', 0); }
function sessionTtlMs(env) { return envInt(env, 'STUDIO_SESSION_TTL_HOURS', 12, 1, 168) * 3600 * 1000; }

/* ---------------- DB / GitHub ---------------- */
async function all(db, sql, ...args) {
  const res = await db.prepare(sql).bind(...args).all();
  return res.results || [];
}
async function first(db, sql, ...args) { return (await db.prepare(sql).bind(...args).first()) || null; }
async function run(db, sql, ...args) { return db.prepare(sql).bind(...args).run(); }
function changesOf(result) { return Number((result && result.meta && result.meta.changes) || 0); }
function clientIp(request) {
  return str(request.headers.get('CF-Connecting-IP') || (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() || 'unknown', 128) || 'unknown';
}
async function consumeStudioRateLimit(db, env, scope, value) {
  const limit = envInt(env, 'STUDIO_TOKEN_RATE_LIMIT', 10, 1, 10000);
  const windowSec = envInt(env, 'STUDIO_TOKEN_RATE_WINDOW_SEC', 900, 10, 86400);
  const bucket = await sha256Hex('studio-rate:v1:' + scope + ':' + value);
  const ts = now();
  const expires = ts + windowSec * 1000;
  await run(db, 'INSERT OR IGNORE INTO public_auth_rate_limits (bucket, count, window_start, expires_at, updated_at) VALUES (?,0,?,?,?)', bucket, ts, expires, ts);
  await run(db, 'UPDATE public_auth_rate_limits SET count=0, window_start=?, expires_at=?, updated_at=? WHERE bucket=? AND expires_at<=?', ts, expires, ts, bucket, ts);
  const updated = await run(db, 'UPDATE public_auth_rate_limits SET count=count+1, updated_at=? WHERE bucket=? AND count<?', ts, bucket, limit);
  if (changesOf(updated) === 1) return;
  const row = await first(db, 'SELECT expires_at FROM public_auth_rate_limits WHERE bucket=?', bucket);
  const retryAfter = Math.max(1, Math.ceil(((row ? Number(row.expires_at) : expires) - ts) / 1000));
  fail(429, 'too_many_attempts', { retryAfter }, { 'Retry-After': String(retryAfter) });
}

function normalizeGithubUser(gh) {
  const source = gh && typeof gh === 'object' ? gh : {};
  return {
    id: source.id || null,
    login: str(source.login, 100),
    name: str(source.name, 160),
    email: str(source.email, 200),
    avatarUrl: str(source.avatar_url, 500),
    htmlUrl: str(source.html_url, 500) || (source.login ? 'https://github.com/' + str(source.login, 100) : '')
  };
}
async function fetchGithubUser(token) {
  let response;
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, 10000);
  try {
    response = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: 'Bearer ' + token,
        'User-Agent': 'blog-studio-session',
        Accept: 'application/vnd.github+json'
      },
      signal: controller.signal
    });
  } catch (e) { fail(502, 'github_unavailable'); }
  finally { clearTimeout(timer); }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) fail(401, 'github_token_invalid');
    fail(502, 'github_unavailable');
  }
  let data;
  try { data = await response.json(); } catch (e) { fail(502, 'github_unavailable'); }
  if (!data || !data.login) fail(401, 'github_token_invalid');
  return normalizeGithubUser(data);
}

export async function loadStudioSession(db, request, env) {
  if (!db) return null;
  const token = sessionCookieToken(request);
  if (!token) return null;
  const tokenHash = await hashSessionToken(token);
  const row = await first(db, 'SELECT * FROM studio_sessions WHERE token_hash=?', tokenHash);
  if (!row || row.revoked_at || Number(row.expires_at) <= now()) return null;
  const secret = requireSecret(env);
  let githubToken;
  try { githubToken = await decryptText(row.github_token_enc, SESSION_TOKEN_PURPOSE, secret); } catch (e) { return null; }
  if (!githubToken) return null;
  const user = safeJson(row.github_user_json, { login: row.github_login || '' });
  if (!user.login && row.github_login) user.login = row.github_login;
  if (!row.last_seen_at || now() - Number(row.last_seen_at) > 5 * 60 * 1000) {
    try { await run(db, 'UPDATE studio_sessions SET last_seen_at=? WHERE token_hash=?', now(), tokenHash); } catch (e) {}
  }
  return { row, token, tokenHash, githubToken, user };
}

async function revokeSessionByToken(db, token) {
  if (!token) return;
  try {
    await run(db, 'UPDATE studio_sessions SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL', now(), await hashSessionToken(token));
  } catch (e) {}
}

async function issueStudioSession(db, request, env, githubToken, user) {
  const token = randomToken(32);
  const tokenHash = await hashSessionToken(token);
  const secret = requireSecret(env);
  const encryptedToken = await encryptText(githubToken, SESSION_TOKEN_PURPOSE, secret);
  const ts = now();
  const expiresAt = ts + sessionTtlMs(env);
  const ipHash = await sha256Hex('studio-ip:v1:' + secret + ':' + clientIp(request));
  try { const cutoff = ts - 7 * 86400000; await run(db, 'DELETE FROM studio_sessions WHERE expires_at<=? OR (revoked_at IS NOT NULL AND revoked_at<=?)', cutoff, cutoff); } catch (e) {}
  await run(db,
    'INSERT INTO studio_sessions (token_hash, github_token_enc, github_login, github_user_json, expires_at, revoked_at, created_at, last_seen_at, ip_hash, user_agent) VALUES (?,?,?,?,?,?,?,?,?,?)',
    tokenHash, encryptedToken, str(user.login, 100), JSON.stringify(user), expiresAt, null, ts, 0, ipHash, str(request.headers.get('User-Agent'), 300));
  return { token, expiresAt, maxAge: Math.max(1, Math.floor((expiresAt - ts) / 1000)) };
}

async function consumeTicket(db, payload) {
  const ts = now();
  const ticketHash = await hashTicketId(payload.jti);
  try { await run(db, 'DELETE FROM studio_oauth_tickets WHERE expires_at<=?', ts); } catch (e) {}
  await run(db, 'INSERT OR IGNORE INTO studio_oauth_tickets (ticket_hash, expires_at, consumed_at, created_at) VALUES (?,?,?,?)', ticketHash, Number(payload.exp), null, ts);
  const claimed = await run(db, 'UPDATE studio_oauth_tickets SET consumed_at=? WHERE ticket_hash=? AND consumed_at IS NULL AND expires_at>?', ts, ticketHash, ts);
  if (changesOf(claimed) !== 1) fail(409, 'ticket_replayed');
  return ts;
}

function validateTicketPayload(payload, request, env) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.v !== 1) {
    fail(401, 'invalid_ticket');
  }
  if (typeof payload.jti !== 'string' || typeof payload.token !== 'string' || typeof payload.aud !== 'string') {
    fail(401, 'invalid_ticket');
  }
  if (!payload.jti || payload.jti.length > 128 || !payload.token || payload.token.length > 1024 || !payload.aud || payload.aud.length > 500) {
    fail(401, 'invalid_ticket');
  }
  const ts = now();
  const exp = Number(payload.exp);
  const iat = Number(payload.iat);
  if (!Number.isFinite(exp)) fail(401, 'invalid_ticket');
  if (exp <= ts) fail(401, 'ticket_expired');
  if (!Number.isFinite(iat) || exp <= iat || iat > ts + 60 * 1000 || exp - iat > MAX_TICKET_LIFETIME_MS) fail(401, 'invalid_ticket');
  const effectiveOrigin = originOf(request) || requestOrigin(request);
  if (!configuredOrigins(env).includes(payload.aud) && payload.aud !== requestOrigin(request)) fail(401, 'invalid_ticket');
  if (effectiveOrigin !== payload.aud) fail(403, 'ticket_audience_mismatch');
  return payload;
}

/* ---------------- handlers ---------------- */
async function handleExchange(request, env, db) {
  const body = await readJson(request);
  const ticket = str(body.ticket, MAX_TICKET_LENGTH);
  if (!ticket) fail(400, 'ticket_required');
  const secret = requireSecret(env);
  const payload = await decryptStudioTicket(ticket, secret);
  validateTicketPayload(payload, request, env);
  const consumedAt = await consumeTicket(db, payload);
  let user;
  try { user = await fetchGithubUser(payload.token); }
  catch (e) {
    // GitHub 临时故障（502）时回滚本次票据消费，允许用户重试；重放请求仍然在消费阶段被拒绝。
    if (e && e.status === 502) {
      try { await run(db, 'UPDATE studio_oauth_tickets SET consumed_at=NULL WHERE ticket_hash=? AND consumed_at=?', await hashTicketId(payload.jti), consumedAt); } catch (rollbackError) {}
    }
    throw e;
  }
  const oldToken = sessionCookieToken(request);
  const session = await issueStudioSession(db, request, env, payload.token, user);
  await revokeSessionByToken(db, oldToken);
  return respond(request, env, {
    ok: true,
    authenticated: true,
    user,
    session: { expiresAt: session.expiresAt }
  }, 200, { 'Set-Cookie': sessionCookieHeader(session.token, session.maxAge) });
}

async function handleTokenImport(request, env, db) {
  await consumeStudioRateLimit(db, env, 'token', clientIp(request));
  const body = await readJson(request);
  const token = str(body.token, 512);
  if (!/^(gh[pousr]_[A-Za-z0-9_]{10,}|github_pat_[A-Za-z0-9_]{20,})$/.test(token)) fail(400, 'invalid_token_format');
  const user = await fetchGithubUser(token);
  const oldToken = sessionCookieToken(request);
  const session = await issueStudioSession(db, request, env, token, user);
  await revokeSessionByToken(db, oldToken);
  return respond(request, env, {
    ok: true,
    authenticated: true,
    user,
    session: { expiresAt: session.expiresAt }
  }, 200, { 'Set-Cookie': sessionCookieHeader(session.token, session.maxAge) });
}

async function handleMe(request, env, db) {
  const session = await loadStudioSession(db, request, env);
  if (!session) fail(401, 'studio_session_required');
  const maxAge = Math.max(1, Math.floor((Number(session.row.expires_at) - now()) / 1000));
  return respond(request, env, {
    ok: true,
    authenticated: true,
    user: session.user,
    session: { expiresAt: Number(session.row.expires_at) }
  }, 200, { 'Set-Cookie': sessionCookieHeader(session.token, maxAge) });
}

async function handleLogout(request, env, db) {
  const token = sessionCookieToken(request);
  if (token) await revokeSessionByToken(db, token);
  return respond(request, env, { ok: true }, 200, { 'Set-Cookie': clearSessionCookieHeader() });
}

/* ---------------- router ---------------- */
function actionFromPath(pathname) {
  return String(pathname || '')
    .replace(/^\/api\/studio\/session(?:\/|$)/, '')
    .replace(/^\/+|\/+$/g, '');
}
const METHOD_BY_ACTION = {
  exchange: 'POST',
  token: 'POST',
  me: 'GET',
  logout: 'POST',
  health: 'GET'
};

export async function handleStudioSession(request, env) {
  if (request.method === 'OPTIONS') return preflight(request, env);
  if (!isOriginAllowed(request, env)) return errorResponse(request, env, new HttpError(403, 'forbidden_origin'));
  try {
    const action = actionFromPath(new URL(request.url).pathname);
    if (!action) {
      if (request.method !== 'GET') fail(405, 'method_not_allowed', {}, { Allow: 'GET, OPTIONS' });
      return respond(request, env, {
        ok: true,
        service: 'studio-session',
        endpoints: {
          exchange: 'POST /api/studio/session/exchange',
          token: 'POST /api/studio/session/token',
          me: 'GET /api/studio/session/me',
          logout: 'POST /api/studio/session/logout'
        }
      });
    }
    const expected = METHOD_BY_ACTION[action];
    if (!expected) fail(404, 'not_found');
    if (request.method !== expected) fail(405, 'method_not_allowed', {}, { Allow: expected + ', OPTIONS' });
    if (action === 'health') return respond(request, env, { ok: true, service: 'studio-session' });
    const db = env && env.ANALYTICS_DB;
    if (!db) fail(503, 'database_unavailable');
    if (action === 'exchange') return await handleExchange(request, env, db);
    if (action === 'token') return await handleTokenImport(request, env, db);
    if (action === 'me') return await handleMe(request, env, db);
    if (action === 'logout') return await handleLogout(request, env, db);
    fail(404, 'not_found');
  } catch (err) {
    if (err instanceof HttpError) return errorResponse(request, env, err);
    if (isUninitializedError(err)) return errorResponse(request, env, new HttpError(503, 'studio_auth_not_initialized'));
    return errorResponse(request, env, err);
  }
}

export {
  SESSION_COOKIE_NAME,
  TICKET_PREFIX
};
