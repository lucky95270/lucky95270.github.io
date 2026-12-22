/* 公开账号私有存储 API 的会话 / CSRF 校验辅助（自包含，不依赖 public-auth 核心文件）
 *
 * 安全边界：
 *   - 只从 __Host-public_auth_session Cookie 读取会话令牌，不接受 Bearer / 查询参数；
 *   - public_sessions 只保存 sha256('public-session:' + token)，查询时联表复核
 *     用户状态、删除标记、租户状态、过期时间与撤销标记；
 *   - tenantId / userId 只取服务端会话行，调用方无法通过查询参数或请求体覆盖；
 *   - 写/删操作校验 X-CSRF-Token：HMAC-SHA256(authSalt, 'public-csrf:v1:' + sessionToken)
 *     的 base64url（无填充），与 functions/api/public-auth/_core.js 的算法保持一致。
 */
const SESSION_COOKIE_NAME = '__Host-public_auth_session';
const CSRF_HEADER_NAME = 'X-CSRF-Token';
const CSRF_HEADER_FALLBACK = 'X-Public-Auth-CSRF';
const MIN_SALT_LENGTH = 16;
const encoder = new TextEncoder();

export class HttpError extends Error {
  constructor(status, code, extra = {}, headers = {}) {
    super(code);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.extra = extra || {};
    this.headers = headers || {};
  }
}

export function fail(status, code, extra, headers) {
  throw new HttpError(status, code, extra, headers);
}

function str(value, max = 500) {
  return String(value == null ? '' : value).trim().slice(0, max);
}

function now() {
  return Date.now();
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(String(value)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function b64urlEncode(bytes) {
  let binary = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) binary += String.fromCharCode(arr[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function constantTimeEqualText(left, right) {
  const a = encoder.encode(String(left || ''));
  const b = encoder.encode(String(right || ''));
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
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

export function sessionCookieToken(request) {
  const token = cookieValue(request, SESSION_COOKIE_NAME);
  return /^[A-Za-z0-9_-]{32,128}$/.test(token) ? token : '';
}

export function authSalt(env) {
  const salt = String((env && (env.PUBLIC_AUTH_SALT || env.ADMIN_SALT || env.ANALYTICS_SALT)) || '');
  if (salt.length < MIN_SALT_LENGTH) fail(503, 'public_auth_unconfigured');
  return salt;
}

export async function hashPublicSessionToken(token) {
  return sha256Hex('public-session:' + String(token));
}

export async function csrfTokenForSession(sessionToken, env) {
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

function csrfTokenFromRequest(request) {
  return str(request.headers.get(CSRF_HEADER_NAME) || request.headers.get(CSRF_HEADER_FALLBACK) || '', 512);
}

export async function requireCsrf(request, sessionToken, env) {
  const provided = csrfTokenFromRequest(request);
  if (!provided) fail(403, 'csrf_required', { message: '缺少 CSRF 校验信息，请刷新页面后重试。' });
  const expected = await csrfTokenForSession(sessionToken, env);
  if (!constantTimeEqualText(provided, expected)) {
    fail(403, 'csrf_invalid', { message: 'CSRF 校验失败，请刷新页面后重试。' });
  }
}

async function first(db, sql, ...args) {
  return (await db.prepare(sql).bind(...args).first()) || null;
}

async function run(db, sql, ...args) {
  return db.prepare(sql).bind(...args).run();
}

export async function requirePublicStorageSession(db, request) {
  const token = sessionCookieToken(request);
  if (!token) fail(401, 'unauthorized');
  const tokenHash = await hashPublicSessionToken(token);
  const row = await first(db, `SELECT s.token_hash, s.tenant_id, s.user_id, s.expires_at, s.revoked_at, s.last_seen_at,
      u.status AS user_status, u.must_change_password, u.deleted_at,
      t.status AS tenant_status, t.expires_at AS tenant_expires_at
    FROM public_sessions s
    JOIN mt_tenant_users u ON u.id=s.user_id AND u.tenant_id=s.tenant_id
    JOIN mt_tenants t ON t.id=s.tenant_id
    WHERE s.token_hash=?`, tokenHash);
  if (!row) fail(401, 'unauthorized');
  if (row.revoked_at || Number(row.expires_at) <= now()) fail(401, 'unauthorized');
  if (row.user_status !== 'active' || row.deleted_at) fail(401, 'unauthorized');
  if (Number(row.must_change_password)) fail(403, 'password_change_required', { message: '首次登录请先修改密码后再使用文章存储。' });
  if (['suspended', 'trashed', 'destroyed', 'expired'].includes(row.tenant_status) || (row.tenant_expires_at && Number(row.tenant_expires_at) <= now())) fail(401, 'unauthorized');
  try {
    const blTs = now();
    const blUser = await first(db, "SELECT id FROM mt_blacklists WHERE tenant_id=? AND kind='user' AND value=? AND (expires_at IS NULL OR expires_at>?) LIMIT 1", row.tenant_id, row.user_id, blTs);
    if (blUser) fail(403, 'account_blacklisted', { message: '账号已被限制访问，请联系站点管理员。' });
    const ip = str((request.headers.get('CF-Connecting-IP') || (request.headers.get('X-Forwarded-For') || '').split(',')[0] || request.headers.get('X-Real-IP') || ''), 128);
    if (ip) {
      const blIp = await first(db, "SELECT id FROM mt_blacklists WHERE tenant_id=? AND kind='ip' AND lower(value)=lower(?) AND (expires_at IS NULL OR expires_at>?) LIMIT 1", row.tenant_id, ip, blTs);
      if (blIp) fail(403, 'access_denied', { message: '当前网络已被限制访问，请联系站点管理员。' });
    }
  } catch (e) {
    if (e instanceof HttpError) throw e;
    fail(503, 'storage_unavailable', { message: '黑名单校验暂时不可用，请稍后重试。' });
  }
  if (!row.last_seen_at || now() - Number(row.last_seen_at) > 5 * 60 * 1000) {
    try {
      await run(db, 'UPDATE public_sessions SET last_seen_at=? WHERE token_hash=?', now(), tokenHash);
      await run(db, 'UPDATE mt_tenant_users SET last_active_at=? WHERE id=? AND tenant_id=?', now(), row.user_id, row.tenant_id);
    } catch (e) {}
  }
  return {
    token,
    tokenHash,
    tenantId: String(row.tenant_id),
    userId: String(row.user_id),
    expiresAt: Number(row.expires_at),
    row
  };
}

export { SESSION_COOKIE_NAME, CSRF_HEADER_NAME };
