/* 公开用户认证 API（Cloudflare Pages Functions + D1）
 *
 * 路由入口：functions/api/public-auth/[[path]].js 与 functions/api/public/auth/[[path]].js
 * 端点：
 *   POST /api/public/auth/register
 *   POST /api/public/auth/login
 *   POST /api/public/auth/forgot-password
 *   POST /api/public/auth/reset-password
 *   GET  /api/public/auth/me
 *   POST /api/public/auth/logout
 *   GET  /api/public/auth/config
 *
 * 安全要点：
 *   - 注册、登录、找回与重置统一归属服务端默认租户，不接受客户端 tenant_id；
 *   - 密码使用 PBKDF2-SHA256（100000 迭代 + 16 字节随机盐）存储；
 *   - 注册支持可选的唯一账号名（大小写不敏感），登录同时支持邮箱或账号名；
 *   - 注册/找回/登录对未知账号与错误凭据返回一致响应，并执行等长密码哈希以降低枚举风险；
 *   - 公开会话与后台 mt_sessions 物理隔离，使用 HttpOnly + SameSite=None; Secure Cookie；
 *     public_sessions / public_password_resets 只保存令牌哈希；原始重置链接只在内存中交给邮件服务；
 *   - GitHub Pages 跨域调用 Pages 域名时返回精确 CORS 来源与 credentials，并通过会话绑定的 X-CSRF-Token 防护 CSRF；
 *   - 登录失败锁定 + IP/邮箱/账号名固定窗口限流，429 返回 Retry-After；
 *   - 注册/找回支持可选 Cloudflare Turnstile；未配置时按环境显式降级或失败关闭；
 *   - 找回密码通过 Resend 实际投递；未配置邮件服务时明确返回 email_unavailable，不把重置链接写入通知表；
 *   - 仅允许站点来源与本地调试来源，响应统一 no-store / nosniff / no-referrer。
 */
const ALLOWED_ORIGINS_DEFAULT = ['https://lucky95270.github.io', 'https://lucky95270-blog.pages.dev'];
const DEFAULT_TENANT_ID = 'tenant_default';
const DEFAULT_TENANT_SLUG = 'default';
const DEFAULT_TENANT_NAME = '硅上微光';
const DEFAULT_TENANT_CONTACT = '';
const MAX_BODY_BYTES = 64 * 1024;
const PBKDF2_ITERATIONS = 100000;
const MIN_SALT_LENGTH = 16;
const TURNSTILE_VERIFY_URL_DEFAULT = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const RESEND_API_BASE_DEFAULT = 'https://api.resend.com';
const SESSION_COOKIE_NAME = '__Host-public_auth_session';
const CSRF_HEADER_NAME = 'X-CSRF-Token';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const USERNAME_RE = /^[A-Za-z0-9][A-Za-z0-9_]{2,23}$/;
const USERNAME_FORMAT_MESSAGE = '账号名需为 3-24 位字母、数字或下划线，且以字母或数字开头。';
const USERNAME_RESERVED_MESSAGE = '该账号名为系统保留，请更换。';
const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'root', 'system', 'sysadmin', 'moderator', 'official', 'staff',
  'support', 'help', 'helpdesk', 'contact', 'security', 'owner', 'webmaster', 'postmaster',
  'noreply', 'no_reply', 'mail', 'api', 'bot', 'guest', 'blog', 'studio', 'pages', 'github',
  'githubpages', 'lucky95270', 'lucky95270blog', 'weiguang', 'guishangweiguang', 'siliconlight'
]);
const COMMON_PASSWORDS = new Set([
  '12345678', '123456789', '1234567890', 'password', 'password1', 'password12', 'password123',
  'qwerty', 'qwerty12', 'qwerty123', 'qwertyuiop', 'abc12345', 'abcdefgh', 'letmein1', 'welcome1',
  'admin123', 'iloveyou1', 'changeme', 'dragon123', 'football1', 'baseball1', 'sunshine1',
  'monkey123', 'asdfghjkl', 'zxcvbnm123', '1q2w3e4r', '1qaz2wsx', 'passw0rd', 'p@ssw0rd'
]);
const PASSWORD_REQUIREMENTS = [
  { code: 'length', label: '长度需为 8-128 个字符' },
  { code: 'blank', label: '不能为空白字符' },
  { code: 'character_mix', label: '至少包含大写字母、小写字母、数字、符号中的 3 类' },
  { code: 'common', label: '不能是常见密码或连续/重复字符' },
  { code: 'account_info', label: '不能包含邮箱前缀、账号名或昵称' }
];
const DUMMY_SALT = new Uint8Array([0x73, 0x69, 0x6c, 0x69, 0x63, 0x6f, 0x6e, 0x2d, 0x70, 0x75, 0x62, 0x6c, 0x69, 0x63, 0x2d, 0x31]);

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
function uuid() { return crypto.randomUUID(); }
function str(value, max = 500) { return String(value == null ? '' : value).trim().slice(0, max); }
function envInt(env, key, fallback, min = 1, max = 1000000) {
  const raw = env && env[key];
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/* ---------------- HTTP / CORS ---------------- */
function originOf(request) { return request.headers.get('Origin') || ''; }
function configuredOrigins(env) {
  const extra = String((env && env.PUBLIC_AUTH_ALLOWED_ORIGINS) || '').split(',').map((x) => x.trim()).filter(Boolean);
  return [...new Set([...ALLOWED_ORIGINS_DEFAULT, ...extra])];
}
function isLocalOrigin(origin) { return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin); }
function requestOrigin(request) {
  try { return new URL(request.url).origin; } catch (e) { return ''; }
}
function allowOrigin(request, env) {
  const origin = originOf(request);
  if (!origin) return '';
  if (origin === requestOrigin(request) || configuredOrigins(env).includes(origin) || (isLocalOrigin(origin) && String((env && env.PUBLIC_AUTH_ALLOW_LOCAL_ORIGINS) || '') === '1')) return origin;
  return '';
}
function isOriginAllowed(request, env) {
  const origin = originOf(request);
  if (!origin) return ['GET', 'HEAD', 'OPTIONS'].includes(request.method);
  return !!allowOrigin(request, env);
}
function corsHeaders(request, env, methods) {
  const headers = {
    Vary: 'Origin',
    'Access-Control-Allow-Methods': methods + ', OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept, ' + CSRF_HEADER_NAME,
    'Access-Control-Expose-Headers': 'Retry-After, X-Public-Auth-Verification, ' + CSRF_HEADER_NAME,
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
function respond(request, env, methods, body, status = 200, extra = {}) {
  const headers = Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; sandbox"
  }, corsHeaders(request, env, methods), extra);
  return new Response(JSON.stringify(body), { status, headers });
}
function preflight(request, env, methods) {
  if (!isOriginAllowed(request, env)) {
    return new Response(null, { status: 403, headers: { Vary: 'Origin', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
  }
  return new Response(null, { status: 204, headers: Object.assign(corsHeaders(request, env, methods), { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; sandbox" }) });
}
function errorResponse(request, env, methods, err) {
  const status = err instanceof HttpError ? err.status : 500;
  const code = err instanceof HttpError ? err.code : 'internal_error';
  if (!(err instanceof HttpError)) console.error('[public-auth]', err && err.stack ? err.stack : err);
  const extra = Object.assign({ ok: false, error: code }, err instanceof HttpError ? (err.extra || {}) : {});
  const headers = err instanceof HttpError ? (err.headers || {}) : {};
  return respond(request, env, methods, extra, status, headers);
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
    fail(415, 'unsupported_media_type', { message: '请求体必须使用 application/json。' });
  }
  const text = await readTextLimited(request, MAX_BODY_BYTES);
  let body;
  try { body = text ? JSON.parse(text) : {}; } catch (e) { fail(400, 'invalid_json'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'invalid_body');
  return body;
}
function isUninitializedError(err) {
  return /no such table|no such column|no such index/i.test(String((err && err.message) || ''));
}

/* ---------------- crypto / password / tokens ---------------- */
async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(String(value)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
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
function randomToken(bytes = 32) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return b64urlEncode(arr);
}
async function derivePasswordBits(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(String(password).slice(0, 512)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}
function constantTimeEqual(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array) || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}
async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const bits = await derivePasswordBits(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${b64urlEncode(salt)}$${b64urlEncode(bits)}`;
}
async function dummyPasswordWork(password) {
  await derivePasswordBits(String(password || ''), DUMMY_SALT, PBKDF2_ITERATIONS);
}
async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') {
    await dummyPasswordWork(password);
    return false;
  }
  const iterations = Math.max(1000, Math.min(300000, Number.parseInt(parts[1], 10) || PBKDF2_ITERATIONS));
  let salt;
  let expected;
  try {
    salt = b64urlDecode(parts[2]);
    expected = b64urlDecode(parts[3]);
  } catch (e) {
    await dummyPasswordWork(password);
    return false;
  }
  const actual = await derivePasswordBits(password, salt, iterations);
  return constantTimeEqual(actual, expected);
}
function clientIp(request) {
  const cf = request.headers.get('CF-Connecting-IP');
  const forwarded = (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim();
  const real = request.headers.get('X-Real-IP');
  return str(cf || forwarded || real || 'unknown', 128) || 'unknown';
}
function authSalt(env) {
  const salt = String((env && (env.PUBLIC_AUTH_SALT || env.ADMIN_SALT || env.ANALYTICS_SALT)) || '');
  if (salt.length < MIN_SALT_LENGTH) fail(503, 'public_auth_unconfigured');
  return salt;
}
async function ipHash(request, env) {
  return sha256Hex('public-auth:ip:v1:' + authSalt(env) + ':' + clientIp(request));
}
async function blacklistMatch(db, tenantId, userId, ip) {
  try {
    const ts = now();
    if (userId) {
      const u = await first(db, "SELECT id FROM mt_blacklists WHERE tenant_id=? AND kind='user' AND value=? AND (expires_at IS NULL OR expires_at>?) LIMIT 1", tenantId, userId, ts);
      if (u) return 'user';
    }
    if (ip) {
      const i = await first(db, "SELECT id FROM mt_blacklists WHERE tenant_id=? AND kind='ip' AND lower(value)=lower(?) AND (expires_at IS NULL OR expires_at>?) LIMIT 1", tenantId, ip, ts);
      if (i) return 'ip';
    }
  } catch (e) {}
  return '';
}
async function hashPublicSessionToken(token) { return sha256Hex('public-session:' + String(token)); }
async function hashResetToken(token) { return sha256Hex('public-reset:' + String(token)); }
async function csrfTokenForSession(sessionToken, env) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(authSalt(env)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode('public-csrf:v1:' + String(sessionToken)));
  return b64urlEncode(new Uint8Array(signature));
}

/* ---------------- validation ---------------- */
function normalizeEmail(value) {
  const email = String(value == null ? '' : value).trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return '';
  const at = email.lastIndexOf('@');
  const local = email.slice(0, at);
  if (!local || local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return '';
  return email;
}
function sanitizeNickname(value, email) {
  const local = String(email || '').split('@')[0] || '用户';
  const fallback = local.replace(/[^\p{L}\p{N}_-]+/gu, '').slice(0, 40) || '用户';
  if (typeof value !== 'string' && value != null) return fallback;
  const cleaned = String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  return Array.from(cleaned).slice(0, 40).join('');
}
function normalizeUsername(value) {
  if (typeof value !== 'string') return '';
  const normalized = value.trim();
  return USERNAME_RE.test(normalized) ? normalized : '';
}
function isReservedUsername(value) {
  const lower = String(value == null ? '' : value).trim().toLowerCase();
  return RESERVED_USERNAMES.has(lower) || RESERVED_USERNAMES.has(lower.replace(/_/g, ''));
}
function validateUsername(value) {
  if (value != null && typeof value !== 'string') {
    return { ok: false, optional: false, username: '', usernameLower: '', failures: ['format'] };
  }
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return { ok: true, optional: true, username: '', usernameLower: '', failures: [] };
  const failures = [];
  if (!USERNAME_RE.test(raw)) failures.push('format');
  if (isReservedUsername(raw)) failures.push('reserved');
  return {
    ok: failures.length === 0,
    optional: false,
    username: raw,
    usernameLower: raw.toLowerCase(),
    failures
  };
}
function hasSequentialRun(value) {
  const sequences = ['0123456789', 'abcdefghijklmnopqrstuvwxyz'];
  for (const seq of sequences) {
    for (let i = 0; i <= seq.length - 6; i += 1) {
      const chunk = seq.slice(i, i + 6);
      const reversed = [...chunk].reverse().join('');
      if (value.includes(chunk) || value.includes(reversed)) return true;
    }
  }
  return false;
}
export function validatePassword(password, context = {}) {
  const raw = String(password == null ? '' : password);
  const length = Array.from(raw).length;
  const failures = [];
  if (length < 8 || length > 128) failures.push('length');
  if (!raw || raw.trim().length === 0) failures.push('blank');
  const classes = [
    /[a-z]/.test(raw),
    /[A-Z]/.test(raw),
    /\d/.test(raw),
    /[^A-Za-z0-9\s]/.test(raw)
  ].filter(Boolean).length;
  if (classes < 3) failures.push('character_mix');
  const lower = raw.toLowerCase();
  const compact = lower.replace(/[^a-z0-9]/g, '');
  const repeated = /^(.)\1{7,}$/u.test(raw);
  if (COMMON_PASSWORDS.has(lower) || COMMON_PASSWORDS.has(compact) || repeated || hasSequentialRun(compact)) failures.push('common');
  const email = String(context.email || '').toLowerCase();
  const local = email ? email.split('@')[0] : '';
  const nickname = String(context.nickname || '').trim().toLowerCase();
  const username = String(context.username || '').trim().toLowerCase();
  if ((local.length >= 4 && lower.includes(local)) || (nickname.length >= 4 && lower.includes(nickname)) || (username.length >= 4 && lower.includes(username))) failures.push('account_info');
  const uniqueFailures = [...new Set(failures)];
  let score = 0;
  if (length >= 8) score += 1;
  if (length >= 12) score += 1;
  if (classes >= 3) score += 1;
  if (!uniqueFailures.includes('common') && !uniqueFailures.includes('account_info')) score += 1;
  return {
    ok: uniqueFailures.length === 0,
    score,
    failures: uniqueFailures,
    requirements: PASSWORD_REQUIREMENTS.filter((item) => uniqueFailures.includes(item.code)).map((item) => item.label)
  };
}
function weakPasswordError(result) {
  return new HttpError(400, 'weak_password', {
    failures: result.failures,
    requirements: result.requirements,
    score: result.score
  });
}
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
function clearSessionCookieHeader() {
  return sessionCookieHeader('', 0);
}
function csrfTokenFromRequest(request) {
  return str(request.headers.get(CSRF_HEADER_NAME) || request.headers.get('X-Public-Auth-CSRF') || '', 512);
}
function constantTimeEqualText(left, right) {
  return constantTimeEqual(encoder.encode(String(left || '')), encoder.encode(String(right || '')));
}
async function requireCsrf(request, sessionToken, env) {
  const provided = csrfTokenFromRequest(request);
  if (!provided) fail(403, 'csrf_required', { message: '缺少 CSRF 校验信息，请刷新页面后重试。' });
  const expected = await csrfTokenForSession(sessionToken, env);
  if (!constantTimeEqualText(provided, expected)) {
    fail(403, 'csrf_invalid', { message: 'CSRF 校验失败，请刷新页面后重试。' });
  }
}

/* ---------------- DB / rate limit ---------------- */
async function all(db, sql, ...args) {
  const res = await db.prepare(sql).bind(...args).all();
  return res.results || [];
}
async function first(db, sql, ...args) {
  return (await db.prepare(sql).bind(...args).first()) || null;
}
async function run(db, sql, ...args) {
  return db.prepare(sql).bind(...args).run();
}
function changesOf(result) {
  return Number((result && result.meta && result.meta.changes) || 0);
}
async function consumeRateLimit(db, bucket, limit, windowSec) {
  const ts = now();
  const windowStart = ts;
  const expires = ts + windowSec * 1000;
  await run(db, 'INSERT OR IGNORE INTO public_auth_rate_limits (bucket, count, window_start, expires_at, updated_at) VALUES (?,0,?,?,?)', bucket, windowStart, expires, ts);
  await run(db, 'UPDATE public_auth_rate_limits SET count=0, window_start=?, expires_at=?, updated_at=? WHERE bucket=? AND expires_at<=?', windowStart, expires, ts, bucket, ts);
  const updated = await run(db, 'UPDATE public_auth_rate_limits SET count=count+1, updated_at=? WHERE bucket=? AND count<?', ts, bucket, limit);
  if (changesOf(updated) === 1) return { allowed: true, retryAfter: 0 };
  const row = await first(db, 'SELECT expires_at FROM public_auth_rate_limits WHERE bucket=?', bucket);
  const expiry = row ? Number(row.expires_at) : expires;
  return { allowed: false, retryAfter: Math.max(1, Math.ceil((expiry - ts) / 1000)) };
}
async function rateBucket(env, scope, ...parts) {
  return sha256Hex('public-auth:rate:v1:' + authSalt(env) + ':' + scope + ':' + parts.join(':'));
}
async function enforceRateLimit(db, env, scope, parts, limitKey, fallbackLimit, windowKey, fallbackWindow) {
  const limit = envInt(env, limitKey, fallbackLimit, 1, 1000000);
  const windowSec = envInt(env, windowKey, fallbackWindow, 1, 86400 * 30);
  const bucket = await rateBucket(env, scope, ...parts);
  const out = await consumeRateLimit(db, bucket, limit, windowSec);
  if (!out.allowed) {
    fail(429, 'too_many_attempts', { retryAfter: out.retryAfter }, { 'Retry-After': String(out.retryAfter) });
  }
  return out;
}
async function recordLoginFailure(db, bucket, maxFailures, lockMs) {
  const ts = now();
  const lockUntil = ts + lockMs;
  // 原子 UPSERT：并发失败登录不能因先查后插触发主键冲突 500，也不能漏记次数绕过锁定。
  await run(db, "INSERT INTO mt_login_attempts (bucket, failures, first_at, locked_until, updated_at) VALUES (?,1,?,NULL,?) ON CONFLICT(bucket) DO UPDATE SET failures=CASE WHEN mt_login_attempts.locked_until IS NOT NULL AND mt_login_attempts.locked_until <= ? THEN 1 ELSE mt_login_attempts.failures + 1 END, first_at=CASE WHEN mt_login_attempts.locked_until IS NOT NULL AND mt_login_attempts.locked_until <= ? THEN ? ELSE mt_login_attempts.first_at END, locked_until=CASE WHEN (CASE WHEN mt_login_attempts.locked_until IS NOT NULL AND mt_login_attempts.locked_until <= ? THEN 1 ELSE mt_login_attempts.failures + 1 END) >= ? THEN ? ELSE NULL END, updated_at=?",
    bucket, ts, ts, ts, ts, ts, ts, maxFailures, lockUntil, ts);
}
async function reserveLoginAttempt(db, bucket, maxFailures, lockMs) {
  const ts = now(); const lockUntil = ts + lockMs;
  try { await run(db, 'DELETE FROM mt_login_attempts WHERE updated_at<?', ts - 7 * 86400000); } catch (e) {}
  await run(db, 'INSERT OR IGNORE INTO mt_login_attempts (bucket, failures, first_at, locked_until, updated_at) VALUES (?,0,?,NULL,?)', bucket, ts, ts);
  const res = await run(db, "UPDATE mt_login_attempts SET failures=CASE WHEN locked_until IS NOT NULL AND locked_until<=? THEN 1 ELSE failures+1 END, first_at=CASE WHEN locked_until IS NOT NULL AND locked_until<=? THEN ? ELSE first_at END, locked_until=CASE WHEN (CASE WHEN locked_until IS NOT NULL AND locked_until<=? THEN 1 ELSE failures+1 END)>=? THEN ? ELSE NULL END, updated_at=? WHERE bucket=? AND (locked_until IS NULL OR locked_until<=?)", ts, ts, ts, ts, maxFailures, lockUntil, ts, bucket, ts);
  if (!res || !res.meta || Number(res.meta.changes) !== 1) {
    const row = await first(db, 'SELECT locked_until FROM mt_login_attempts WHERE bucket=?', bucket);
    const retryAfter = Math.max(1, Math.ceil((Number(row && row.locked_until || 0) - now()) / 1000));
    fail(429, 'too_many_attempts', { retryAfter }, { 'Retry-After': String(retryAfter) });
  }
}
async function clearLoginFailures(db, bucket) {
  try { await run(db, 'DELETE FROM mt_login_attempts WHERE bucket=?', bucket); } catch (e) {}
}

/* ---------------- default tenant / users ---------------- */
function tenantUsable(tenant) {
  return !!tenant && !['suspended', 'trashed', 'destroyed', 'expired'].includes(tenant.status) && !(tenant.expires_at && Number(tenant.expires_at) <= Date.now());
}
function publicUserQuotaLimit(tenant) {
  let quotas = {};
  try { quotas = JSON.parse(String((tenant && tenant.quotas_json) || '{}')) || {}; } catch (e) { quotas = {}; }
  const n = Number(quotas.users);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(1000000000, Math.floor(n));
}
function assertTenantUsable(tenant) {
  if (!tenantUsable(tenant)) fail(503, 'service_unavailable', { message: '公开账号服务暂不可用' });
}
async function resolveDefaultTenant(db, env) {
  const explicitId = str(env && env.PUBLIC_TENANT_ID, 100);
  if (explicitId) {
    const tenant = await first(db, 'SELECT * FROM mt_tenants WHERE id=?', explicitId);
    if (!tenant) fail(503, 'default_tenant_unavailable');
    return tenant;
  }
  const slug = str((env && env.PUBLIC_TENANT_SLUG) || DEFAULT_TENANT_SLUG, 100) || DEFAULT_TENANT_SLUG;
  let tenant = await first(db, 'SELECT * FROM mt_tenants WHERE slug=?', slug);
  if (!tenant && slug === DEFAULT_TENANT_SLUG) tenant = await first(db, 'SELECT * FROM mt_tenants WHERE id=?', DEFAULT_TENANT_ID);
  if (!tenant && slug === DEFAULT_TENANT_SLUG) {
    const ts = now();
    await run(db, `INSERT OR IGNORE INTO mt_tenants (
      id, name, slug, contact_name, contact_email, contact_phone, domain, plan_id, status,
      trial_ends_at, expires_at, quotas_json, settings_json, cancel_at_period_end, created_by, created_at, updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      DEFAULT_TENANT_ID, DEFAULT_TENANT_NAME, DEFAULT_TENANT_SLUG, '', DEFAULT_TENANT_CONTACT, '', '', 'plan_free', 'active',
      null, null, '{"users":100,"storageMb":1024,"articles":100,"apiCalls":10000,"domains":1}',
      '{"publicRegistration":true,"defaultReaderRole":"tenant_reader"}', 0, 'public-auth', ts, ts);
    tenant = await first(db, 'SELECT * FROM mt_tenants WHERE id=? OR slug=? ORDER BY CASE WHEN id=? THEN 0 ELSE 1 END LIMIT 1', DEFAULT_TENANT_ID, DEFAULT_TENANT_SLUG, DEFAULT_TENANT_ID);
  }
  if (!tenant) fail(503, 'default_tenant_unavailable');
  return tenant;
}
async function ensureReaderRole(db, tenantId) {
  let role = await first(db, "SELECT * FROM mt_roles WHERE scope='tenant' AND tenant_id=? AND role_key='tenant_reader' ORDER BY builtin DESC, created_at ASC LIMIT 1", tenantId);
  if (!role) {
    const id = uuid();
    const ts = now();
    try {
      await run(db, "INSERT INTO mt_roles (id, scope, tenant_id, name, role_key, builtin, parent_id, status, description, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        id, 'tenant', tenantId, '普通用户', 'tenant_reader', 1, '', 'active', '公开注册用户默认角色', ts, ts);
    } catch (e) {
      if (!/unique|constraint/i.test(String(e))) throw e;
    }
    role = await first(db, "SELECT * FROM mt_roles WHERE scope='tenant' AND tenant_id=? AND role_key='tenant_reader' ORDER BY builtin DESC, created_at ASC LIMIT 1", tenantId);
  }
  if (!role || role.status !== 'active') fail(503, 'reader_role_unavailable');
  return role;
}
async function findPublicUserByIdentifier(db, tenantId, identifier) {
  if (identifier.type === 'email') {
    return first(db, `SELECT u.*, n.username
      FROM mt_tenant_users u
      LEFT JOIN public_account_names n ON n.tenant_id=u.tenant_id AND n.user_id=u.id
      WHERE u.tenant_id=? AND lower(u.email)=? AND u.deleted_at IS NULL`, tenantId, identifier.email);
  }
  return first(db, `SELECT u.*, n.username
    FROM public_account_names n
    JOIN mt_tenant_users u ON u.id=n.user_id AND u.tenant_id=n.tenant_id
    WHERE n.tenant_id=? AND n.username_lower=? AND u.deleted_at IS NULL`, tenantId, identifier.usernameLower);
}
function serializePublicUser(user) {
  return {
    id: user.id,
    tenantId: user.tenant_id,
    nickname: user.nickname,
    username: user.username || null,
    email: user.email,
    roleId: user.role_id,
    userType: user.user_type,
    status: user.status,
    mustChangePassword: !!user.must_change_password,
    lastLoginAt: user.last_login_at || null,
    createdAt: user.created_at
  };
}
function serializeTenant(tenant) {
  return { id: tenant.id, name: tenant.name, slug: tenant.slug, status: tenant.status };
}
function sessionTtlMs(env) { return envInt(env, 'PUBLIC_SESSION_TTL_HOURS', 168, 1, 720) * 3600 * 1000; }
function resetTtlMs(env) { return envInt(env, 'PUBLIC_RESET_TTL_MINUTES', 30, 1, 1440) * 60 * 1000; }
function resetLinkBase(env) {
  const raw = str(env && (env.PUBLIC_RESET_LINK_BASE || env.PUBLIC_SITE_ORIGIN), 300) || 'https://lucky95270-blog.pages.dev';
  try {
    const url = new URL(raw);
    const local = url.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(url.hostname);
    if (url.protocol !== 'https:' && !local) return 'https://lucky95270-blog.pages.dev';
    return url.origin + url.pathname.replace(/\/+$/, '');
  } catch (e) {
    return 'https://lucky95270-blog.pages.dev';
  }
}
async function writeAudit(db, { tenantId, userId, email, nickname, action, ipHashValue, after }) {
  try {
    await run(db, `INSERT INTO mt_audit_logs (
      id, scope, tenant_id, actor_type, actor_id, actor_name, action, object_type, object_id, object_label,
      reason, reason_code, before_json, after_json, ip_hash, created_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      uuid(), 'tenant', tenantId, 'public', userId || '', nickname || email || '', action, 'public_account', userId || '', email || '',
      '', '', '', after ? JSON.stringify(after) : '', ipHashValue || '', now());
  } catch (e) {
    console.warn('[public-auth audit]', e && e.message ? e.message : e);
  }
}

/* ---------------- public config / verification / email ---------------- */
function safeHttpsUrl(raw, fallback) {
  try {
    const url = new URL(String(raw || ''));
    const local = url.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(url.hostname);
    if (url.protocol !== 'https:' && !local) return fallback;
    return url.toString();
  } catch (e) {
    return fallback;
  }
}
function verificationConfig(env) {
  const rawMode = str(env && env.PUBLIC_AUTH_VERIFICATION_MODE, 32).toLowerCase();
  const mode = rawMode ? (['auto', 'required', 'off'].includes(rawMode) ? rawMode : 'required') : 'auto';
  const secret = str(env && env.PUBLIC_AUTH_TURNSTILE_SECRET, 4096);
  const siteKey = str(env && env.PUBLIC_AUTH_TURNSTILE_SITE_KEY, 256);
  const configured = !!(secret && siteKey);
  let state = 'degraded';
  if (mode === 'off') state = 'disabled';
  else if (configured) state = 'enforced';
  else if (mode === 'required') state = 'misconfigured';
  return {
    provider: 'turnstile',
    mode,
    state,
    configured,
    enforced: state === 'enforced',
    degraded: state === 'degraded',
    misconfigured: state === 'misconfigured',
    siteKey: state === 'disabled' ? '' : siteKey,
    secret,
    endpoints: ['register', 'forgot-password']
  };
}
function publicVerificationConfig(env) {
  const cfg = verificationConfig(env);
  return {
    provider: cfg.provider,
    mode: cfg.mode,
    state: cfg.state,
    configured: cfg.configured,
    enforced: cfg.enforced,
    degraded: cfg.degraded,
    misconfigured: cfg.misconfigured,
    siteKey: cfg.siteKey,
    endpoints: cfg.endpoints
  };
}
function emailDeliveryConfig(env) {
  const rawMode = str(env && env.PUBLIC_AUTH_EMAIL_PROVIDER, 32).toLowerCase();
  const mode = rawMode ? (['auto', 'resend', 'none'].includes(rawMode) ? rawMode : 'resend') : 'auto';
  const apiKey = str(env && env.PUBLIC_AUTH_RESEND_API_KEY, 4096);
  const from = str(env && env.PUBLIC_AUTH_EMAIL_FROM, 320);
  const configured = !!(apiKey && from);
  let state = 'degraded';
  if (mode === 'none') state = 'disabled';
  else if (configured) state = 'enabled';
  else if (mode === 'resend') state = 'misconfigured';
  return {
    mode,
    provider: configured && mode !== 'none' ? 'resend' : 'none',
    configured,
    enabled: state === 'enabled',
    state,
    degraded: state === 'degraded',
    misconfigured: state === 'misconfigured',
    apiKey,
    from
  };
}
function publicEmailDeliveryConfig(env) {
  const cfg = emailDeliveryConfig(env);
  return {
    provider: cfg.provider,
    mode: cfg.mode,
    state: cfg.state,
    configured: cfg.configured,
    enabled: cfg.enabled,
    degraded: cfg.degraded,
    misconfigured: cfg.misconfigured,
    // 原始重置链接不再写入通知/队列表；未配置邮件服务时不能把链接“排队”等待后续投递。
    queuedFallback: false
  };
}
function publicConfig(env) {
  return {
    ok: true,
    verification: publicVerificationConfig(env),
    emailDelivery: publicEmailDeliveryConfig(env)
  };
}
function verificationHeader(config) {
  return { 'X-Public-Auth-Verification': config.state };
}
function requestVerificationToken(body) {
  const raw = body && (body.turnstileToken || body.captchaToken || body.verificationToken || body['cf-turnstile-response']);
  return typeof raw === 'string' ? raw.trim() : '';
}
async function verifyTurnstile(request, env, body, expectedAction) {
  const cfg = verificationConfig(env);
  if (cfg.state === 'disabled' || cfg.state === 'degraded') return cfg;
  if (cfg.state === 'misconfigured') {
    fail(503, 'verification_unconfigured', { message: '人机验证尚未配置完成，请稍后重试。' });
  }
  const token = requestVerificationToken(body);
  if (!token) fail(400, 'verification_required', { message: '请完成人机验证后重试。' });
  if (token.length > 4096) fail(400, 'verification_failed', { message: '人机验证未通过，请刷新后重试。' });

  const url = safeHttpsUrl(env && env.PUBLIC_AUTH_TURNSTILE_VERIFY_URL, TURNSTILE_VERIFY_URL_DEFAULT);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), envInt(env, 'PUBLIC_AUTH_VERIFICATION_TIMEOUT_MS', 5000, 1000, 30000));
  try {
    const form = new URLSearchParams();
    form.set('secret', cfg.secret);
    form.set('response', token);
    const ip = clientIp(request);
    if (ip && ip !== 'unknown') form.set('remoteip', ip);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: form.toString(),
      signal: controller.signal
    });
    let data = null;
    try { data = await res.json(); } catch (e) {}
    if (!res.ok || !data) {
      console.warn('[public-auth turnstile]', res.ok ? 'invalid_response' : 'http_' + res.status);
      fail(503, 'verification_unavailable', { message: '人机验证服务暂时不可用，请稍后重试。' });
    }
    if (data.success !== true) {
      const codes = Array.isArray(data['error-codes']) ? data['error-codes'] : [];
      const reason = codes.length ? String(codes[0]).replace(/[^a-z0-9_-]/gi, '').slice(0, 80) : 'rejected';
      console.warn('[public-auth turnstile]', reason || 'rejected');
      fail(400, 'verification_failed', { message: '人机验证未通过，请刷新后重试。' });
    }
    const actualAction = typeof data.action === 'string' ? data.action : '';
    if (expectedAction && actualAction && actualAction !== expectedAction) {
      console.warn('[public-auth turnstile]', 'action_mismatch');
      fail(400, 'verification_failed', { message: '人机验证未通过，请刷新后重试。' });
    }
    return cfg;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    console.warn('[public-auth turnstile]', err && err.name === 'AbortError' ? 'timeout' : 'network_error');
    fail(503, 'verification_unavailable', { message: '人机验证服务暂时不可用，请稍后重试。' });
  } finally {
    clearTimeout(timer);
  }
}
async function recordDelivery(db, { tenantId, userId, email, purpose, provider, status, errorCode }) {
  try {
    await run(db, `INSERT INTO public_auth_deliveries (
      id, tenant_id, user_id, recipient_email, purpose, provider, status, error_code, created_at, completed_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      uuid(), tenantId, userId || '', email, purpose, provider || '', status, errorCode || '', now(), status === 'sent' ? now() : null);
  } catch (e) {
    console.warn('[public-auth delivery]', e && e.message ? e.message : e);
  }
}
async function deliverResetEmail(env, { email, link, ttlMinutes }) {
  const cfg = emailDeliveryConfig(env);
  if (!cfg.enabled) {
    return {
      status: 'queued',
      provider: 'none',
      errorCode: cfg.state === 'misconfigured' ? 'provider_unconfigured' : (cfg.state === 'disabled' ? 'provider_disabled' : 'provider_not_configured')
    };
  }
  const base = safeHttpsUrl(env && env.PUBLIC_AUTH_RESEND_API_BASE, RESEND_API_BASE_DEFAULT).replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), envInt(env, 'PUBLIC_AUTH_EMAIL_TIMEOUT_MS', 5000, 1000, 30000));
  try {
    const payload = {
      from: cfg.from,
      to: [email],
      subject: '重置「硅上微光」公开账号密码',
      text: `你好，\n\n我们收到了重置公开账号密码的请求。请在 ${ttlMinutes} 分钟内打开以下链接完成重置：\n\n${link}\n\n如果这不是你本人的操作，请忽略本邮件。\n`
    };
    const replyTo = str(env && env.PUBLIC_AUTH_EMAIL_REPLY_TO, 320);
    if (replyTo) payload.reply_to = replyTo;
    const res = await fetch(base + '/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + cfg.apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (!res.ok) {
      console.warn('[public-auth email]', 'http_' + res.status);
      return { status: 'failed', provider: 'resend', errorCode: 'http_' + res.status };
    }
    return { status: 'sent', provider: 'resend', errorCode: '' };
  } catch (err) {
    const code = err && err.name === 'AbortError' ? 'timeout' : 'network_error';
    console.warn('[public-auth email]', code);
    return { status: 'failed', provider: 'resend', errorCode: code };
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------- handlers ---------------- */
const REGISTER_MESSAGE = '注册请求已受理；如该邮箱可用，请使用邮箱或账号名和密码登录。';
const FORGOT_MESSAGE = '如果该邮箱已注册，重置请求已受理。';
const INVALID_CREDENTIALS_MESSAGE = '邮箱/账号名或密码错误';

async function handleRegister(request, env, db) {
  const body = await readJson(request);
  const rawEmail = str(body.email, 300);
  if (!rawEmail) fail(400, 'email_required');
  const email = normalizeEmail(rawEmail);
  if (!email) fail(400, 'invalid_email');
  const password = String(body.password == null ? '' : body.password).slice(0, 512);
  if (!password) fail(400, 'password_required');
  const nickname = sanitizeNickname(body.nickname, email);
  const usernamePolicy = validateUsername(body.username);
  if (!usernamePolicy.ok) {
    if (usernamePolicy.failures.includes('format')) fail(400, 'invalid_username', { message: USERNAME_FORMAT_MESSAGE });
    fail(400, 'username_reserved', { message: USERNAME_RESERVED_MESSAGE });
  }
  const username = usernamePolicy.username;
  const usernameLower = usernamePolicy.usernameLower;
  const policy = validatePassword(password, { email, nickname, username });
  if (!policy.ok) throw weakPasswordError(policy);

  const ip = await ipHash(request, env);
  await enforceRateLimit(db, env, 'register:ip', [ip], 'PUBLIC_AUTH_REGISTER_IP_LIMIT', 5, 'PUBLIC_AUTH_REGISTER_WINDOW_SEC', 3600);
  const verification = await verifyTurnstile(request, env, body, 'public_register');
  const tenant = await resolveDefaultTenant(db, env);
  assertTenantUsable(tenant);
  if (await blacklistMatch(db, tenant.id, '', clientIp(request))) fail(403, 'access_denied', { message: '当前网络已被限制访问，请联系站点管理员。' });
  const role = await ensureReaderRole(db, tenant.id);
  const passwordHash = await hashPassword(password);

  if (usernameLower) {
    const claimed = await first(db, 'SELECT user_id FROM public_account_names WHERE tenant_id=? AND username_lower=?', tenant.id, usernameLower);
    if (claimed) fail(409, 'username_taken', { message: '该账号名已被使用，请更换。' });
  }
  const existing = await first(db, 'SELECT id FROM mt_tenant_users WHERE tenant_id=? AND lower(email)=? AND deleted_at IS NULL', tenant.id, email);
  if (!existing) {
    const id = uuid();
    const ts = now();
    const userLimit = publicUserQuotaLimit(tenant);
    if (userLimit !== null) {
      const usedUsers = Number((await first(db, 'SELECT COUNT(*) AS c FROM mt_tenant_users WHERE tenant_id=? AND deleted_at IS NULL', tenant.id))?.c || 0);
      if (usedUsers >= userLimit) fail(409, 'quota_exceeded', { resource: 'users', limit: userLimit, message: '当前站点注册人数已达上限，请稍后再试。' });
    }
    try {
      const userInsertStmt = userLimit !== null
        ? db.prepare(`INSERT INTO mt_tenant_users (
          id, tenant_id, nickname, email, password_hash, role_id, user_type, status, must_change_password,
          tags_json, level_id, growth_value, remark, invited_by, created_at, updated_at
        ) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM mt_tenant_users WHERE tenant_id=? AND deleted_at IS NULL) < ?`)
          .bind(id, tenant.id, nickname, email, passwordHash, role.id, 'reader', 'active', 0, '[]', '', 0, '', '', ts, ts, tenant.id, userLimit)
        : db.prepare(`INSERT INTO mt_tenant_users (
          id, tenant_id, nickname, email, password_hash, role_id, user_type, status, must_change_password,
          tags_json, level_id, growth_value, remark, invited_by, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .bind(id, tenant.id, nickname, email, passwordHash, role.id, 'reader', 'active', 0, '[]', '', 0, '', '', ts, ts);
      const roleLinkStmt = userLimit !== null
        ? db.prepare('INSERT OR IGNORE INTO mt_tenant_user_roles (user_id, role_id, created_at) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=?)').bind(id, role.id, ts, id)
        : db.prepare('INSERT OR IGNORE INTO mt_tenant_user_roles (user_id, role_id, created_at) VALUES (?,?,?)').bind(id, role.id, ts);
      const statements = [
        userInsertStmt,
        roleLinkStmt
      ];
      if (usernameLower) {
        statements.push(userLimit !== null
          ? db.prepare('INSERT INTO public_account_names (tenant_id, user_id, username, username_lower, created_at, updated_at) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=?)').bind(tenant.id, id, username, usernameLower, ts, ts, id)
          : db.prepare('INSERT INTO public_account_names (tenant_id, user_id, username, username_lower, created_at, updated_at) VALUES (?,?,?,?,?,?)').bind(tenant.id, id, username, usernameLower, ts, ts));
      }
      const batchResults = await db.batch(statements);
      if (userLimit !== null) {
        const created = Number(batchResults && batchResults[0] && batchResults[0].meta && batchResults[0].meta.changes || 0);
        if (created !== 1) fail(409, 'quota_exceeded', { resource: 'users', limit: userLimit, message: '当前站点注册人数已达上限，请稍后再试。' });
      }
      await writeAudit(db, { tenantId: tenant.id, userId: id, email, nickname, action: 'auth.public_register', ipHashValue: ip, after: { roleKey: 'tenant_reader', username: username || null } });
    } catch (e) {
      if (e instanceof HttpError) throw e;
      const message = String(e && e.message ? e.message : e);
      if (/public_account_names/i.test(message)) fail(409, 'username_taken', { message: '该账号名已被使用，请更换。' });
      if (!/unique|constraint/i.test(message)) throw e;
      const existingAfter = await first(db, 'SELECT id FROM mt_tenant_users WHERE tenant_id=? AND lower(email)=? AND deleted_at IS NULL', tenant.id, email);
      if (!existingAfter) fail(409, 'username_taken', { message: '该账号名已被使用，请更换。' });
    }
  }
  return respond(request, env, 'POST', { ok: true, message: REGISTER_MESSAGE }, 200, verificationHeader(verification));
}

async function handleLogin(request, env, db) {
  const body = await readJson(request);
  const rawIdentifier = str(
    body.identifier != null ? body.identifier :
      body.emailOrUsername != null ? body.emailOrUsername :
        body.email != null ? body.email : body.username,
    300
  );
  const password = String(body.password == null ? '' : body.password).slice(0, 512);
  if (!rawIdentifier || !password) fail(400, 'email_password_required');
  let identifier;
  if (rawIdentifier.includes('@')) {
    const email = normalizeEmail(rawIdentifier);
    if (!email) fail(400, 'invalid_email');
    identifier = { type: 'email', email, rateKey: email };
  } else {
    if (!USERNAME_RE.test(rawIdentifier)) fail(400, 'invalid_username', { message: '请输入有效的邮箱地址或 3-24 位账号名。' });
    const usernameLower = rawIdentifier.toLowerCase();
    identifier = { type: 'username', usernameLower, rateKey: 'username:' + usernameLower };
  }

  const ip = await ipHash(request, env);
  await enforceRateLimit(db, env, 'login:ip', [ip], 'PUBLIC_AUTH_LOGIN_IP_LIMIT', 30, 'PUBLIC_AUTH_LOGIN_WINDOW_SEC', 900);
  await enforceRateLimit(db, env, 'login:identifier', [await sha256Hex(identifier.rateKey)], 'PUBLIC_AUTH_LOGIN_EMAIL_LIMIT', 20, 'PUBLIC_AUTH_LOGIN_WINDOW_SEC', 900);

  const attemptBucket = 'pub-login:' + await sha256Hex('public-login:v1:' + ip + ':' + identifier.rateKey);
  const maxFailures = envInt(env, 'PUBLIC_AUTH_LOGIN_FAIL_MAX', 5, 1, 100);
  const lockSec = envInt(env, 'PUBLIC_AUTH_LOGIN_LOCK_SEC', 300, 1, 86400);
  await reserveLoginAttempt(db, attemptBucket, maxFailures, lockSec * 1000);

  const tenant = await resolveDefaultTenant(db, env);
  assertTenantUsable(tenant);
  if (await blacklistMatch(db, tenant.id, '', clientIp(request))) fail(403, 'access_denied', { message: '当前网络已被限制访问，请联系站点管理员。' });
  const user = await findPublicUserByIdentifier(db, tenant.id, identifier);
  let passwordOk = false;
  if (user && user.password_hash) passwordOk = await verifyPassword(password, user.password_hash);
  else await dummyPasswordWork(password);

  if (!user || !passwordOk || user.status !== 'active') {
    fail(401, 'invalid_credentials', { message: INVALID_CREDENTIALS_MESSAGE });
  }
  if (await blacklistMatch(db, tenant.id, user.id, '')) fail(403, 'account_blacklisted', { message: '账号已被限制访问，请联系站点管理员。' });

  await clearLoginFailures(db, attemptBucket);
  const token = randomToken(32);
  const tokenHash = await hashPublicSessionToken(token);
  const ts = now();
  const expiresAt = ts + sessionTtlMs(env);
  try { const cutoff = ts - 7 * 86400000; await run(db, 'DELETE FROM public_sessions WHERE expires_at<=? OR (revoked_at IS NOT NULL AND revoked_at<=?)', ts, cutoff); } catch (e) {}
  await run(db, 'INSERT INTO public_sessions (token_hash, tenant_id, user_id, expires_at, created_at, last_seen_at, ip_hash, user_agent) VALUES (?,?,?,?,?,?,?,?)',
    tokenHash, tenant.id, user.id, expiresAt, ts, ts, ip, str(request.headers.get('User-Agent'), 300));
  await run(db, 'UPDATE mt_tenant_users SET last_login_at=?, last_active_at=? WHERE id=? AND tenant_id=?', ts, ts, user.id, tenant.id);
  await writeAudit(db, { tenantId: tenant.id, userId: user.id, email: user.email, nickname: user.nickname, action: 'auth.public_login', ipHashValue: ip });
  const csrfToken = await csrfTokenForSession(token, env);
  const maxAge = Math.max(1, Math.floor((expiresAt - ts) / 1000));
  return respond(request, env, 'POST', {
    ok: true,
    expiresAt,
    user: serializePublicUser(Object.assign({}, user, { last_login_at: ts })),
    tenant: serializeTenant(tenant)
  }, 200, {
    'Set-Cookie': sessionCookieHeader(token, maxAge),
    [CSRF_HEADER_NAME]: csrfToken
  });
}

async function handleForgot(request, env, db, runtime) {
  const body = await readJson(request);
  const rawEmail = str(body.email, 300);
  if (!rawEmail) fail(400, 'email_required');
  const email = normalizeEmail(rawEmail);
  if (!email) fail(400, 'invalid_email');

  const ip = await ipHash(request, env);
  await enforceRateLimit(db, env, 'forgot:ip', [ip], 'PUBLIC_AUTH_FORGOT_IP_LIMIT', 5, 'PUBLIC_AUTH_FORGOT_WINDOW_SEC', 900);
  // 先完成人机验证，再消耗按邮箱的配额，避免无效验证码请求耗尽受害邮箱额度。
  const verification = await verifyTurnstile(request, env, body, 'public_forgot');
  const captureResetLink = runtime && typeof runtime.captureResetLink === 'function' ? runtime.captureResetLink : null;
  const emailConfig = emailDeliveryConfig(env);
  if (!captureResetLink && !emailConfig.enabled) {
    fail(503, 'email_unavailable', { message: '邮件服务暂不可用，暂时无法发送重置密码邮件，请稍后重试。' });
  }
  const tenant = await resolveDefaultTenant(db, env);
  if (!tenantUsable(tenant)) {
    return respond(request, env, 'POST', { ok: true, message: FORGOT_MESSAGE }, 200, verificationHeader(verification));
  }
  if (await blacklistMatch(db, tenant.id, '', clientIp(request))) {
    return respond(request, env, 'POST', { ok: true, message: FORGOT_MESSAGE }, 200, verificationHeader(verification));
  }
  const emailLimit = await consumeRateLimit(
    db,
    await rateBucket(env, 'forgot:email', email),
    envInt(env, 'PUBLIC_AUTH_FORGOT_EMAIL_LIMIT', 3, 1, 1000),
    envInt(env, 'PUBLIC_AUTH_FORGOT_EMAIL_WINDOW_SEC', 3600, 1, 86400 * 30)
  );
  const user = await first(db, "SELECT * FROM mt_tenant_users WHERE tenant_id=? AND lower(email)=? AND deleted_at IS NULL AND status='active'", tenant.id, email);
  const rawToken = randomToken(32);
  const tokenHash = await hashResetToken(rawToken);

  if (user && emailLimit.allowed) {
    const ts = now();
    const ttlMinutes = envInt(env, 'PUBLIC_RESET_TTL_MINUTES', 30, 1, 1440);
    const expiresAt = ts + resetTtlMs(env);
    const id = uuid();
    // 原子批处理：先废除此用户所有未使用重置令牌再插入新令牌；并发找回时事务串行化，最终仅最新令牌有效。
    await db.batch([
      db.prepare('DELETE FROM public_password_resets WHERE expires_at<=? OR (used_at IS NOT NULL AND used_at<=?)').bind(ts, ts - 7 * 86400000),
      db.prepare('UPDATE public_password_resets SET used_at=? WHERE tenant_id=? AND user_id=? AND used_at IS NULL').bind(ts, tenant.id, user.id),
      db.prepare('INSERT INTO public_password_resets (id, tenant_id, user_id, token_hash, expires_at, created_at, requested_ip_hash) VALUES (?,?,?,?,?,?,?)')
        .bind(id, tenant.id, user.id, tokenHash, expiresAt, ts, ip)
    ]);
    const link = resetLinkBase(env) + '/studio/?public_reset=' + encodeURIComponent(rawToken);
    // 原始重置链接只在内存中交给邮件投递（或测试 runtime 钩子），绝不写入
    // mt_notifications / public_auth_deliveries 等可被后台 API 读取的表。
    const deliver = async () => {
      let delivery;
      if (captureResetLink) {
        try {
          await captureResetLink(link);
          delivery = { status: 'sent', provider: 'runtime', errorCode: '' };
        } catch (e) {
          delivery = { status: 'failed', provider: 'runtime', errorCode: 'runtime_failed' };
        }
      } else {
        delivery = await deliverResetEmail(env, { email, link, ttlMinutes });
      }
      await recordDelivery(db, {
        tenantId: tenant.id,
        userId: user.id,
        email,
        purpose: 'public_password_reset',
        provider: delivery.provider,
        status: delivery.status,
        errorCode: delivery.errorCode
      });
    };
    const deliveryTask = Promise.resolve().then(deliver).catch((e) => {
      console.warn('[public-auth email]', e && e.name ? e.name : 'task_failed');
    });
    if (runtime && typeof runtime.waitUntil === 'function') runtime.waitUntil(deliveryTask);
    else await deliveryTask;
    await writeAudit(db, { tenantId: tenant.id, userId: user.id, email, nickname: user.nickname, action: 'auth.public_forgot_password', ipHashValue: ip });
  }
  return respond(request, env, 'POST', { ok: true, message: FORGOT_MESSAGE }, 200, verificationHeader(verification));
}

async function handleReset(request, env, db) {
  const body = await readJson(request);
  const rawToken = str(body.token, 500);
  const password = String(body.password != null ? body.password : (body.newPassword != null ? body.newPassword : '')).slice(0, 512);
  if (!rawToken) fail(400, 'token_required');
  if (!password) fail(400, 'password_required');
  const basePolicy = validatePassword(password);
  if (!basePolicy.ok) throw weakPasswordError(basePolicy);

  const ip = await ipHash(request, env);
  await enforceRateLimit(db, env, 'reset:ip', [ip], 'PUBLIC_AUTH_RESET_IP_LIMIT', 10, 'PUBLIC_AUTH_RESET_WINDOW_SEC', 900);

  const tokenHash = await hashResetToken(rawToken);
  const ts = now();
  const row = await first(db, `SELECT r.*, u.email, u.nickname, u.password_hash, u.updated_at AS user_updated_at, n.username, u.status AS user_status, u.deleted_at,
      t.status AS tenant_status, t.expires_at AS tenant_expires_at
    FROM public_password_resets r
    JOIN mt_tenant_users u ON u.id=r.user_id AND u.tenant_id=r.tenant_id
    LEFT JOIN public_account_names n ON n.tenant_id=u.tenant_id AND n.user_id=u.id
    JOIN mt_tenants t ON t.id=r.tenant_id
    WHERE r.token_hash=? AND r.used_at IS NULL AND r.expires_at>?`, tokenHash, ts);
  if (!row) fail(400, 'invalid_or_expired_token', { message: '重置链接无效或已过期' });
  if (row.user_status !== 'active' || row.deleted_at || ['suspended', 'trashed', 'destroyed', 'expired'].includes(row.tenant_status) || (row.tenant_expires_at && Number(row.tenant_expires_at) <= ts)) {
    fail(400, 'invalid_or_expired_token', { message: '重置链接无效或已过期' });
  }
  const policy = validatePassword(password, { email: row.email, nickname: row.nickname, username: row.username });
  if (!policy.ok) throw weakPasswordError(policy);
  if (row.password_hash && await verifyPassword(password, row.password_hash)) fail(400, 'password_reuse', { message: '新密码不能与当前密码相同' });

  const passwordHash = await hashPassword(password);
  const resetUserTs = Math.max(ts, Number(row.user_updated_at || 0) + 1);
  // 令牌消费、改密与撤销会话必须同批原子完成：条件更新保证并发重放最多成功一次，
  // 任一步失败时整批回滚，不会出现“令牌已废但密码未改”的中间态。
  const resetResults = await db.batch([
    db.prepare("UPDATE public_password_resets SET used_at=? WHERE id=? AND used_at IS NULL AND expires_at>? AND EXISTS (SELECT 1 FROM mt_tenant_users u JOIN mt_tenants t ON t.id=u.tenant_id WHERE u.id=public_password_resets.user_id AND u.tenant_id=public_password_resets.tenant_id AND u.status='active' AND u.deleted_at IS NULL AND t.status NOT IN ('suspended','trashed','destroyed','expired') AND (t.expires_at IS NULL OR t.expires_at>?))").bind(ts, row.id, ts, ts),
    db.prepare('UPDATE public_password_resets SET used_at=? WHERE tenant_id=? AND user_id=? AND used_at IS NULL AND EXISTS (SELECT 1 FROM public_password_resets r2 WHERE r2.id=? AND r2.used_at=?)').bind(ts, row.tenant_id, row.user_id, row.id, ts),
    db.prepare("UPDATE mt_password_resets SET used_at=? WHERE scope='tenant' AND user_id=? AND used_at IS NULL AND EXISTS (SELECT 1 FROM public_password_resets WHERE id=? AND used_at=?)").bind(ts, row.user_id, row.id, ts),
    db.prepare('UPDATE mt_tenant_users SET password_hash=?, must_change_password=0, updated_at=? WHERE id=? AND tenant_id=? AND EXISTS (SELECT 1 FROM public_password_resets WHERE id=? AND used_at=?)').bind(passwordHash, resetUserTs, row.user_id, row.tenant_id, row.id, ts),
    db.prepare('UPDATE public_sessions SET revoked_at=? WHERE tenant_id=? AND user_id=? AND revoked_at IS NULL AND EXISTS (SELECT 1 FROM public_password_resets WHERE id=? AND used_at=?)').bind(ts, row.tenant_id, row.user_id, row.id, ts),
    db.prepare("UPDATE mt_sessions SET revoked_at=? WHERE user_type='tenant' AND tenant_id=? AND user_id=? AND revoked_at IS NULL AND EXISTS (SELECT 1 FROM public_password_resets WHERE id=? AND used_at=?)").bind(ts, row.tenant_id, row.user_id, row.id, ts)
  ]);
  if (changesOf(resetResults && resetResults[0]) !== 1) fail(400, 'invalid_or_expired_token', { message: '重置链接无效或已过期' });
  await writeAudit(db, { tenantId: row.tenant_id, userId: row.user_id, email: row.email, nickname: row.nickname, action: 'auth.public_reset_password', ipHashValue: ip });
  return respond(request, env, 'POST', { ok: true, message: '密码已重置，请使用新密码登录。' }, 200, {
    'Set-Cookie': clearSessionCookieHeader()
  });
}

async function findPublicSessionByToken(db, token) {
  if (!token) return null;
  const tokenHash = await hashPublicSessionToken(token);
  const row = await first(db, `SELECT s.token_hash, s.tenant_id, s.user_id, s.expires_at, s.revoked_at, s.last_seen_at,
      u.nickname, u.email, n.username, u.role_id, r.name AS role_name, u.user_type, u.status AS user_status, u.must_change_password,
      u.last_login_at, u.created_at AS user_created_at, u.deleted_at,
      t.name AS tenant_name, t.slug AS tenant_slug, t.status AS tenant_status, t.expires_at AS tenant_expires_at
    FROM public_sessions s
    JOIN mt_tenant_users u ON u.id=s.user_id AND u.tenant_id=s.tenant_id
    LEFT JOIN mt_roles r ON r.id=u.role_id AND r.scope='tenant' AND r.tenant_id=u.tenant_id
    LEFT JOIN public_account_names n ON n.tenant_id=u.tenant_id AND n.user_id=u.id
    JOIN mt_tenants t ON t.id=s.tenant_id
    WHERE s.token_hash=?`, tokenHash);
  if (!row || row.revoked_at || Number(row.expires_at) <= now() || row.user_status !== 'active' || row.deleted_at) return null;
  if (['suspended', 'trashed', 'destroyed', 'expired'].includes(row.tenant_status) || (row.tenant_expires_at && Number(row.tenant_expires_at) <= now())) return null;
  return { row, token, tokenHash };
}

async function loadPublicSession(db, request) {
  const token = sessionCookieToken(request);
  const session = await findPublicSessionByToken(db, token);
  if (!session) return null;
  const { row, tokenHash } = session;
  if (await blacklistMatch(db, row.tenant_id, row.user_id, clientIp(request))) return null;
  if (!row.last_seen_at || now() - Number(row.last_seen_at) > 5 * 60 * 1000) {
    try {
      await run(db, 'UPDATE public_sessions SET last_seen_at=? WHERE token_hash=?', now(), tokenHash);
      await run(db, 'UPDATE mt_tenant_users SET last_active_at=? WHERE id=? AND tenant_id=?', now(), row.user_id, row.tenant_id);
    } catch (e) {}
  }
  return session;
}

async function handleMe(request, env, db) {
  const session = await loadPublicSession(db, request);
  if (!session) fail(401, 'unauthorized');
  const { row, token } = session;
  const csrfToken = await csrfTokenForSession(token, env);
  const maxAge = Math.max(1, Math.floor((Number(row.expires_at) - now()) / 1000));
  return respond(request, env, 'GET', {
    ok: true,
    user: {
      id: row.user_id,
      tenantId: row.tenant_id,
      nickname: row.nickname,
      username: row.username || null,
      email: row.email,
      roleId: row.role_id,
      roleName: row.role_name || '',
      userType: row.user_type,
      status: row.user_status,
      mustChangePassword: !!row.must_change_password,
      lastLoginAt: row.last_login_at || null,
      createdAt: row.user_created_at
    },
    tenant: { id: row.tenant_id, name: row.tenant_name, slug: row.tenant_slug, status: row.tenant_status },
    session: { expiresAt: row.expires_at }
  }, 200, {
    'Set-Cookie': sessionCookieHeader(token, maxAge),
    [CSRF_HEADER_NAME]: csrfToken
  });
}

async function handleLogout(request, env, db) {
  const token = sessionCookieToken(request);
  if (token) {
    const session = await findPublicSessionByToken(db, token);
    if (session) {
      await requireCsrf(request, token, env);
      await run(db, 'UPDATE public_sessions SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL', now(), session.tokenHash);
    }
  }
  return respond(request, env, 'POST', { ok: true }, 200, { 'Set-Cookie': clearSessionCookieHeader() });
}

async function handleChangePassword(request, env, db) {
  const session = await loadPublicSession(db, request);
  if (!session) fail(401, 'unauthorized');
  const { row, token } = session;
  await requireCsrf(request, token, env);
  const body = await readJson(request);
  const oldPassword = String(body.oldPassword != null ? body.oldPassword : (body.currentPassword != null ? body.currentPassword : ''));
  const newPassword = String(body.newPassword != null ? body.newPassword : (body.password != null ? body.password : '')).slice(0, 512);
  if (!oldPassword) fail(400, 'old_password_required');
  if (!newPassword) fail(400, 'password_required');
  const user = await first(db, 'SELECT * FROM mt_tenant_users WHERE id=? AND tenant_id=? AND deleted_at IS NULL', row.user_id, row.tenant_id);
  if (!user || user.status !== 'active') fail(401, 'unauthorized');
  const pwdUserUpdatedAt = user.updated_at;
  await enforceRateLimit(db, env, 'change-password:user', [row.user_id], 'PUBLIC_AUTH_CHANGE_PASSWORD_LIMIT', 10, 'PUBLIC_AUTH_CHANGE_PASSWORD_WINDOW_SEC', 900);
  if (!(await verifyPassword(oldPassword, user.password_hash))) fail(400, 'old_password_invalid');
  if (await verifyPassword(newPassword, user.password_hash)) fail(400, 'password_reuse');
  const basePolicy = validatePassword(newPassword);
  if (!basePolicy.ok) throw weakPasswordError(basePolicy);
  const policy = validatePassword(newPassword, { email: user.email, nickname: user.nickname, username: row.username });
  if (!policy.ok) throw weakPasswordError(policy);
  const passwordHash = await hashPassword(newPassword);
  const ts = Math.max(now(), Number(pwdUserUpdatedAt || 0) + 1);
  const results = await db.batch([
    db.prepare('UPDATE mt_tenant_users SET password_hash=?, must_change_password=0, updated_at=? WHERE id=? AND tenant_id=? AND status=?').bind(passwordHash, ts, row.user_id, row.tenant_id, 'active'),
    db.prepare('UPDATE public_sessions SET revoked_at=? WHERE tenant_id=? AND user_id=? AND token_hash<>? AND revoked_at IS NULL').bind(ts, row.tenant_id, row.user_id, session.tokenHash),
    db.prepare("UPDATE mt_sessions SET revoked_at=? WHERE user_type='tenant' AND tenant_id=? AND user_id=? AND revoked_at IS NULL").bind(ts, row.tenant_id, row.user_id),
    db.prepare('UPDATE public_password_resets SET used_at=? WHERE tenant_id=? AND user_id=? AND used_at IS NULL').bind(ts, row.tenant_id, row.user_id),
    db.prepare("UPDATE mt_password_resets SET used_at=? WHERE scope='tenant' AND user_id=? AND used_at IS NULL").bind(ts, row.user_id)
  ]);
  if (Number(results && results[0] && results[0].meta && results[0].meta.changes || 0) !== 1) fail(401, 'unauthorized');
  await writeAudit(db, { tenantId: row.tenant_id, userId: row.user_id, email: row.email, nickname: row.nickname, action: 'auth.public_change_password', ipHashValue: await ipHash(request, env) });
  const maxAge = Math.max(1, Math.floor((Number(row.expires_at) - now()) / 1000));
  return respond(request, env, 'POST', { ok: true, message: '密码已修改，其他已登录会话已失效。' }, 200, {
    'Set-Cookie': sessionCookieHeader(token, maxAge),
    [CSRF_HEADER_NAME]: await csrfTokenForSession(token, env)
  });
}

/* ---------------- router ---------------- */
function actionFromPath(pathname) {
  return String(pathname || '')
    .replace(/^\/api\/(?:public-auth|public\/auth)(?:\/|$)/, '')
    .replace(/^\/+|\/+$/g, '');
}
const METHOD_BY_ACTION = {
  register: 'POST',
  login: 'POST',
  'forgot-password': 'POST',
  'reset-password': 'POST',
  'change-password': 'POST',
  me: 'GET',
  logout: 'POST',
  config: 'GET'
};

export async function handlePublicAuth(request, env, runtime) {
  const methods = 'GET, POST';
  if (request.method === 'OPTIONS') return preflight(request, env, methods);
  if (!isOriginAllowed(request, env)) return errorResponse(request, env, methods, new HttpError(403, 'forbidden_origin'));
  try {
    const action = actionFromPath(new URL(request.url).pathname);
    if (action === 'health') {
      if (request.method !== 'GET') fail(405, 'method_not_allowed', {}, { Allow: 'GET, OPTIONS' });
      return respond(request, env, 'GET', { ok: true, service: 'public-auth' });
    }
    if (!action) {
      if (request.method !== 'GET') fail(405, 'method_not_allowed', {}, { Allow: 'GET, OPTIONS' });
      return respond(request, env, 'GET', {
        ok: true,
        service: 'public-auth',
        endpoints: {
          register: 'POST /api/public/auth/register',
          login: 'POST /api/public/auth/login',
          forgotPassword: 'POST /api/public/auth/forgot-password',
          resetPassword: 'POST /api/public/auth/reset-password',
          me: 'GET /api/public/auth/me',
          logout: 'POST /api/public/auth/logout',
          config: 'GET /api/public/auth/config'
        }
      });
    }
    const expected = METHOD_BY_ACTION[action];
    if (!expected) fail(404, 'not_found');
    if (request.method !== expected) fail(405, 'method_not_allowed', {}, { Allow: expected + ', OPTIONS' });
    if (action === 'config') return respond(request, env, 'GET', publicConfig(env));

    const db = env && env.ANALYTICS_DB;
    if (!db) fail(503, 'database_unavailable');
    if (action === 'register') return await handleRegister(request, env, db);
    if (action === 'login') return await handleLogin(request, env, db);
    if (action === 'forgot-password') return await handleForgot(request, env, db, runtime);
    if (action === 'reset-password') return await handleReset(request, env, db);
    if (action === 'change-password') return await handleChangePassword(request, env, db);
    if (action === 'me') return await handleMe(request, env, db);
    if (action === 'logout') return await handleLogout(request, env, db);
    fail(404, 'not_found');
  } catch (err) {
    if (err instanceof HttpError) return errorResponse(request, env, methods, err);
    if (isUninitializedError(err)) return errorResponse(request, env, methods, new HttpError(503, 'public_auth_not_initialized'));
    return errorResponse(request, env, methods, err);
  }
}

export {
  hashPassword,
  verifyPassword,
  normalizeEmail,
  normalizeUsername,
  isReservedUsername,
  validateUsername,
  serializePublicUser,
  DEFAULT_TENANT_ID,
  DEFAULT_TENANT_SLUG,
  PASSWORD_REQUIREMENTS,
  SESSION_COOKIE_NAME,
  CSRF_HEADER_NAME
};
