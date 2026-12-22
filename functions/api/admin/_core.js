/* 多租户后台：权限 / 用户 / 租户 / 菜单 / 审计 API（Cloudflare Pages Functions + D1）
   路由入口：functions/api/admin/[[path]].js
   所有业务表均以 tenant_id 做行级隔离；平台级数据 tenant_id = ''。
*/
import { PERMISSIONS, MENUS, PLATFORM_ROLE_TEMPLATES, TENANT_ROLE_TEMPLATES, expandPermissionPatterns } from './_catalog.js';
import { RECORD_RESOURCES, resourceConfig, validateRecordFields } from './_resources.js';
import { loadStudioSession } from '../studio/_core.js';
import { validatePassword } from '../public-auth/_core.js';

const ALLOWED_ORIGINS = ['https://lucky95270.github.io', 'https://lucky95270-blog.pages.dev'];
const ADMIN_SECURITY_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; sandbox" };
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SUPPORT_TTL_MS = 30 * 60 * 1000;
const MAX_BODY = 256 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

class HttpError extends Error {
  constructor(status, code, extra = {}) { super(code); this.status = status; this.code = code; this.extra = extra; }
}
function fail(status, code, extra) { throw new HttpError(status, code, extra); }

function now() { return Date.now(); }
function uuid() { return crypto.randomUUID(); }
function safeJson(text, fallback) { try { const v = JSON.parse(text); return v == null ? fallback : v; } catch (e) { return fallback; } }
function str(v, max = 500) { return String(v == null ? '' : v).trim().slice(0, max); }
function int(v, def = 0) {
  if (v === null || v === undefined || v === '') return def;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : def;
}
function bool(v) { return v === true || v === 'true' || v === 1 || v === '1'; }
const TENANT_BLOCKED_STATUSES = ['trashed', 'destroyed', 'suspended', 'expired'];
function isTenantBlocked(tenant) { return !!(tenant && (TENANT_BLOCKED_STATUSES.includes(tenant.status) || (tenant.expires_at && Number(tenant.expires_at) <= Date.now()))); }
function sanitizeQuotas(input) {
  if (input === undefined) return undefined;
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400, 'invalid_quotas');
  if (Object.keys(input).length > 30) fail(400, 'quotas_too_large');
  const clean = {};
  for (const k of Object.keys(input)) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(k)) continue;
    const n = Number(input[k]);
    if (Number.isFinite(n) && n >= 0) clean[k] = Math.min(1000000000, Math.floor(n));
  }
  const json = JSON.stringify(clean);
  if (json.length > 10000) fail(400, 'quotas_too_large');
  return clean;
}
function quotaLimitOf(quotas, key) {
  const raw = quotas && typeof quotas === 'object' ? quotas[key] : undefined;
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(1000000000, Math.floor(n));
}
async function tenantQuotaLimit(db, tenantId, key) {
  const row = await first(db, 'SELECT quotas_json FROM mt_tenants WHERE id=?', tenantId);
  return quotaLimitOf(safeJson(row && row.quotas_json, {}), key);
}
function csvCell(v) {
  let s = String(v == null ? '' : v);
  // 防止 Excel/WPS 将 = + - @ 开头的内容当作公式执行（CSV 公式注入）。
  if (/^[=+\-@\t\r]/.test(s.replace(/^\s+/, ''))) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function likePattern(q) { return '%' + String(q == null ? '' : q).replace(/[\\%_]/g, '\\$&') + '%'; }
function csv(rows, headers) { return [headers.join(',')].concat(rows.map((r) => headers.map((h) => csvCell(r[h])).join(','))).join('\n'); }

/* ---------------- HTTP / CORS ---------------- */
function originOf(request) { return request.headers.get('Origin') || ''; }
function allowOrigin(request) { const o = originOf(request); if (ALLOWED_ORIGINS.includes(o)) return o; if (!o || !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o)) return ''; try { const h = new URL(request.url).hostname; return (h === '127.0.0.1' || h === 'localhost') ? o : ''; } catch (e) { return ''; } }
function corsHeaders(request, methods) {
  const h = { Vary: 'Origin', 'Access-Control-Allow-Methods': methods + ', OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept', 'Access-Control-Max-Age': '600', 'X-Content-Type-Options': 'nosniff' };
  const o = allowOrigin(request);
  if (o) {
    h['Access-Control-Allow-Origin'] = o;
    h['Access-Control-Allow-Credentials'] = 'true';
  }
  return h;
}
function respond(request, methods, body, status = 200, extra = {}) {
  const headers = Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...ADMIN_SECURITY_HEADERS }, corsHeaders(request, methods), extra);
  return new Response(JSON.stringify(body), { status, headers });
}
function textResponse(request, methods, text, contentType, filename) {
  const headers = Object.assign({ 'Content-Type': contentType, 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="' + filename + '"', ...ADMIN_SECURITY_HEADERS }, corsHeaders(request, methods));
  return new Response(text, { status: 200, headers });
}
function errorResponse(request, methods, err) {
  const status = err instanceof HttpError ? err.status : 500;
  const code = err instanceof HttpError ? err.code : 'internal_error';
  if (!(err instanceof HttpError)) console.error('[admin]', err && err.stack ? err.stack : err);
  const extra = Object.assign({}, err.extra || {});
  const headers = status === 429 ? { 'Retry-After': String(Math.max(1, Number(extra.retryAfter) || 300)) } : {};
  return respond(request, methods, Object.assign({ ok: false, error: code }, extra), status, headers);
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
  const declared = Number(request.headers.get('Content-Length') || 0);
  if (Number.isFinite(declared) && declared > MAX_BODY) fail(413, 'body_too_large');
  const text = await readTextLimited(request, MAX_BODY);
  let body; try { body = text ? JSON.parse(text) : {}; } catch (e) { fail(400, 'invalid_json'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'invalid_body');
  return body;
}

/* ---------------- crypto / password / tokens ---------------- */
async function sha256Hex(s) {
  const d = await crypto.subtle.digest('SHA-256', encoder.encode(String(s)));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function b64url(bytes) {
  let bin = ''; const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function randomToken(bytes = 32) { const arr = new Uint8Array(bytes); crypto.getRandomValues(arr); return b64url(arr); }
async function hashPassword(password) {
  const salt = new Uint8Array(16); crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey('raw', encoder.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
  return 'pbkdf2$100000$' + b64url(salt) + '$' + b64url(new Uint8Array(bits));
}
async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$'); if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iter = Math.max(1000, Math.min(300000, int(parts[1], 100000)));
  const salt = new Uint8Array(atob(parts[2].replace(/-/g, '+').replace(/_/g, '/')).split('').map((c) => c.charCodeAt(0)));
  const key = await crypto.subtle.importKey('raw', encoder.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
  const expected = b64url(new Uint8Array(bits)); const actual = String(parts[3] || '');
  if (actual.length !== expected.length) return false;
  let diff = 0; for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
  return diff === 0;
}
async function dummyPasswordWork(password) {
  try { await hashPassword(password); } catch (e) {}
}
function clientIp(request) { return request.headers.get('CF-Connecting-IP') || (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() || 'unknown'; }
async function ipHash(request, env) {
  const salt = env.ADMIN_SALT || env.ANALYTICS_SALT || 'admin-ip-fallback';
  return sha256Hex('admin:' + salt + ':' + clientIp(request));
}
async function hashToken(token) { return sha256Hex('admin-session:' + token); }
function strongPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  let out = ''; const arr = new Uint8Array(16); crypto.getRandomValues(arr);
  for (let i = 0; i < arr.length; i++) out += chars[arr[i] % chars.length];
  return out + '2aA!';
}

/* ---------------- DB helpers ---------------- */
async function all(db, sql, ...args) { const r = await db.prepare(sql).bind(...args).all(); return r.results || []; }
async function first(db, sql, ...args) { return (await db.prepare(sql).bind(...args).first()) || null; }
async function run(db, sql, ...args) { return db.prepare(sql).bind(...args).run(); }
function tenantIdOf(auth) { return auth && auth.tenantId ? auth.tenantId : ''; }
function requireTenant(auth) { if (!auth || !auth.tenantId) fail(403, 'tenant_required'); return auth.tenantId; }
function hasPerm(auth, key) { return !!(auth && auth.permissions && (auth.permissions['*'] || auth.permissions[key])); }
function requirePerm(auth, key) { if (!hasPerm(auth, key)) fail(403, 'permission_denied', { permission: key }); }
function permissionScopeRank(scope) { return ({ self: 0, group: 1, category: 2, tenant: 3, platform: 4 })[scope] ?? 3; }
function assertCanGrantPermission(auth, key, dataScope) {
  const k = String(key || ''); if (!k) return;
  const unrestricted = !!(auth && auth.permissions && auth.permissions['*']);
  if (k === '*') { if (!unrestricted) fail(403, 'permission_denied', { permission: k }); return; }
  if (!hasPerm(auth, k)) fail(403, 'permission_denied', { permission: k });
  if (!unrestricted && permissionScopeRank(dataScope) > permissionScopeRank(auth.permissions[k])) fail(403, 'permission_scope_denied', { permission: k });
}
function requireReason(body, code = 'reason_required') {
  const raw = body && body.reason;
  if (raw !== undefined && raw !== null && typeof raw !== 'string') fail(400, 'invalid_value', { fields: ['reason'] });
  const r = str(raw, 500); if (!r) fail(400, code); return r;
}
function ensureStringFields(body, keys) { if (!body || typeof body !== 'object') return; for (const k of keys) { if (body[k] !== undefined && body[k] !== null && typeof body[k] !== 'string') fail(400, 'invalid_value', { fields: [k] }); } }
const ADMIN_EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
function validAdminEmail(v) {
  const email = str(v, 200).toLowerCase();
  if (!email || email.length > 254 || !ADMIN_EMAIL_RE.test(email)) return '';
  return email;
}
function normalizeTags(v) {
  const arr = Array.isArray(v) ? v : String(v == null ? '' : v).split(',');
  return Array.from(new Set(arr.map((x) => (typeof x === 'string' || typeof x === 'number') ? str(x, 80) : '').filter(Boolean))).slice(0, 100);
}
const TENANT_USER_TYPES = ['reader', 'author', 'editor', 'admin', 'moderator', 'operator'];
function normalizeUserType(v, fallback = 'reader') {
  const s = str(v, 20).toLowerCase();
  if (!s) return fallback;
  if (!TENANT_USER_TYPES.includes(s)) fail(400, 'invalid_user_type');
  return s;
}
async function isTenantAdminMember(db, tenantId, userId) {
  const row = await first(db, "SELECT 1 AS ok FROM mt_tenant_users u WHERE u.id=? AND u.tenant_id=? AND (u.role_id IN (SELECT id FROM mt_roles WHERE scope='tenant' AND tenant_id=u.tenant_id AND role_key='tenant_admin') OR EXISTS (SELECT 1 FROM mt_tenant_user_roles ur JOIN mt_roles rr ON rr.id=ur.role_id AND rr.scope='tenant' AND rr.tenant_id=u.tenant_id WHERE ur.user_id=u.id AND rr.role_key='tenant_admin'))", userId, tenantId);
  return !!row;
}
async function tenantAdminCount(db, tenantId) {
  const row = await first(db, "SELECT COUNT(*) AS c FROM mt_tenant_users u WHERE u.tenant_id=? AND u.status='active' AND u.deleted_at IS NULL AND (u.role_id IN (SELECT id FROM mt_roles WHERE scope='tenant' AND tenant_id=u.tenant_id AND role_key='tenant_admin') OR EXISTS (SELECT 1 FROM mt_tenant_user_roles ur JOIN mt_roles rr ON rr.id=ur.role_id AND rr.scope='tenant' AND rr.tenant_id=u.tenant_id WHERE ur.user_id=u.id AND rr.role_key='tenant_admin'))", tenantId);
  return Number(row && row.c || 0);
}
async function assertTenantLevel(db, tenantId, levelId) {
  if (!levelId) return '';
  const lv = await first(db, 'SELECT id FROM mt_levels WHERE id=? AND tenant_id=?', levelId, tenantId);
  if (!lv) fail(400, 'level_invalid');
  return levelId;
}
function assertPasswordPolicy(password, context = {}) {
  const r = validatePassword(String(password == null ? '' : password), context || {});
  if (!r.ok) fail(400, 'weak_password', { failures: r.failures, requirements: r.requirements, message: '密码强度不足：' + (r.requirements || []).join('；') });
}

/* ---------------- seed ---------------- */
let seedCache = null;
export async function ensureSeed(db, env, force = false) {
  // cache per isolate; lightweight and idempotent
  if (seedCache && !force) return;
  try {
    // 权限与菜单目录增量补全：已部署数据库不会因已有数据而跳过新增目录项（INSERT OR IGNORE 不覆盖人工修改）。
    const permStmts = PERMISSIONS.map((x) => db.prepare('INSERT OR IGNORE INTO mt_permissions (permission_key, scope, module, label, description, http_method, api_path, is_high_risk, sort_order) VALUES (?,?,?,?,?,?,?,?,?)').bind(x.key, x.scope, x.module, x.label, x.description, x.httpMethod, x.apiPath, x.highRisk ? 1 : 0, x.sort));
    for (let i = 0; i < permStmts.length; i += 40) await db.batch(permStmts.slice(i, i + 40));
    const menuStmts = MENUS.map((m) => db.prepare('INSERT OR IGNORE INTO mt_menus (id, parent_id, scope, menu_key, label, icon, path, permission_key, sort_order, visible, status) VALUES (?,?,?,?,?,?,?,?,?,1,\'active\')').bind('menu_' + m.key, m.parent ? 'menu_' + m.parent : '', m.scope, m.key, m.label, m.icon, m.path, m.permission, m.sort));
    for (let i = 0; i < menuStmts.length; i += 40) await db.batch(menuStmts.slice(i, i + 40));
    // platform built-in roles
    for (const t of PLATFORM_ROLE_TEMPLATES) {
      let role = await first(db, "SELECT * FROM mt_roles WHERE scope='platform' AND tenant_id='' AND role_key=?", t.key);
      if (!role) {
        const id = 'role_platform_' + t.key; const ts = now();
        await run(db, "INSERT INTO mt_roles (id, scope, tenant_id, name, role_key, builtin, parent_id, status, description, created_at, updated_at) VALUES (?, 'platform', '', ?, ?, 1, '', 'active', ?, ?, ?)", id, t.name, t.key, t.description, ts, ts);
        const keys = t.perms.includes('*') ? ['*'] : expandPermissionPatterns(t.perms);
        const stmts = keys.map((k) => db.prepare('INSERT OR IGNORE INTO mt_role_permissions (role_id, permission_key, data_scope) VALUES (?,?,?)').bind(id, k, 'platform'));
        for (let i = 0; i < stmts.length; i += 40) await db.batch(stmts.slice(i, i + 40));
      }
    }
    // default plans (platform plan catalog; real config can be edited in 套餐管理)
    const planCount = Number((await first(db, 'SELECT COUNT(*) AS c FROM mt_plans'))?.c || 0);
    if (!planCount) {
      const ts = now();
      const plans = [
        ['plan_free', '免费版', 'free', '基础博客功能，适合个人创作者', 0, 0, '{"users":100,"storageMb":1024,"articles":100,"apiCalls":10000,"domains":1}', 3, 1],
        ['plan_pro', '专业版', 'pro', '团队博客与社区运营', 9900, 99000, '{"users":5000,"storageMb":51200,"articles":5000,"apiCalls":500000,"domains":3}', 3, 0],
        ['plan_enterprise', '企业版', 'enterprise', '多团队与商业化管理', 49900, 499000, '{"users":100000,"storageMb":524288,"articles":100000,"apiCalls":5000000,"domains":10}', 3, 0]
      ];
      for (const [id, name, key, desc, m, y, quotas, trial, isDefault] of plans) {
        await run(db, "INSERT OR IGNORE INTO mt_plans (id, name, version_key, description, price_month_cents, price_year_cents, features_json, quotas_json, benefits_json, trial_days, is_default_trial, status, created_at, updated_at) VALUES (?,?,?,?,?,?,'[]',?,'[]',?,?, 'active', ?, ?)", id, name, key, desc, m, y, quotas, trial, isDefault, ts, ts);
      }
    }
    seedCache = true;
  } catch (e) { console.error('[admin seed]', e); seedCache = null; throw e; }
}

/* ---------------- audit / notifications ---------------- */
export async function audit(db, auth, action, objectType, objectId, label, reason, before, after, extra = {}) {
  const ts = now(); const id = uuid();
  const scope = extra.scope || (auth && auth.effectiveScope) || (auth && auth.userType === 'platform' ? 'platform' : 'tenant');
  const tenantId = extra.tenantId != null ? extra.tenantId : (auth && auth.tenantId ? auth.tenantId : '');
  // 审计日志也不能明文保存密码/令牌/密钥等敏感字段；统一递归脱敏并限制单条体积。
  function sanitize(v, depth = 0) {
    if (depth > 6) return '[truncated]';
    if (Array.isArray(v)) return v.slice(0, 100).map((x) => sanitize(x, depth + 1));
    if (v && typeof v === 'object') {
      const out = {};
      for (const k of Object.keys(v)) { out[k] = /pass(word)?|token|secret|api[_-]?key|private|cookie|authorization|credential/i.test(k) ? '[redacted]' : sanitize(v[k], depth + 1); }
      return out;
    }
    if (typeof v === 'string' && v.length > 2000) return v.slice(0, 2000) + '…';
    return v;
  }
  const bounded = (v) => { if (v === undefined) return ''; let s = ''; try { s = JSON.stringify(sanitize(v)); } catch (e) { s = JSON.stringify(String(v)); } return s.length > 12000 ? JSON.stringify({ truncated: true, preview: s.slice(0, 11000) }) : s; };
  const beforeJson = bounded(before); const afterJson = bounded(after);
  await run(db, 'INSERT INTO mt_audit_logs (id, scope, tenant_id, actor_type, actor_id, actor_name, action, object_type, object_id, object_label, reason, reason_code, before_json, after_json, ip_hash, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    id, scope, tenantId, auth ? (auth.userType || '') : 'system', auth ? (auth.userId || '') : 'system', auth ? (auth.user && (auth.user.name || auth.user.nickname) || '') : 'system', action, objectType || '', objectId || '', label || '', reason || '', (extra.reasonCode || ''), beforeJson, afterJson, extra.ipHash || '', ts);
  return id;
}
async function queueNotification(db, { scope, tenantId = '', userId = '', email = '', channel = 'in_app', type = 'system', title, body = '', link = '' }) {
  const id = uuid();
  await run(db, 'INSERT INTO mt_notifications (id, scope, tenant_id, user_id, recipient_email, channel, type, title, body, link, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', id, scope, tenantId, userId, email, channel, type, title, body, link, 'unread', now());
  return id;
}

/* ---------------- roles & permissions ---------------- */
async function collectRolePerms(db, roleIds, scope, out = {}) {
  const seen = new Set();
  const queue = [...roleIds];
  while (queue.length) {
    const id = queue.shift(); if (!id || seen.has(id)) continue; seen.add(id);
    const role = await first(db, 'SELECT * FROM mt_roles WHERE id=?', id);
    if (!role || role.status !== 'active') continue;
    if (role.role_key === 'super_admin' || role.role_key === 'tenant_admin') out['*'] = role.scope === 'platform' ? 'platform' : 'tenant';
    if (role.parent_id) queue.push(role.parent_id);
    const rows = await all(db, 'SELECT permission_key, data_scope FROM mt_role_permissions WHERE role_id=?', id);
    for (const r of rows) {
      if (r.permission_key === '*') { out['*'] = role.scope === 'platform' ? 'platform' : 'tenant'; continue; }
      const key = r.permission_key;
      if (!out[key] || scopeRank(r.data_scope) > scopeRank(out[key])) out[key] = r.data_scope || (role.scope === 'platform' ? 'platform' : 'tenant');
    }
  }
  return out;
}
function scopeRank(s) { return ({ self: 1, group: 2, category: 3, tenant: 4, platform: 5 })[s] || 0; }

async function loadAuthPermissions(db, userType, user, tenantId) {
  let roleIds = [];
  if (userType === 'platform') {
    roleIds = user.role_id ? [user.role_id] : [];
  } else {
    if (user.role_id) roleIds.push(user.role_id);
    const extra = await all(db, 'SELECT role_id FROM mt_tenant_user_roles WHERE user_id=?', user.id);
    extra.forEach((r) => roleIds.push(r.role_id));
    const grants = await all(db, 'SELECT * FROM mt_temp_grants WHERE tenant_id=? AND user_id=? AND revoked_at IS NULL AND expires_at > ?', tenantId, user.id, now());
    for (const g of grants) {
      if (g.role_id) roleIds.push(g.role_id);
      if (g.permission_key) roleIds.push('__perm__' + g.permission_key);
    }
    const roleRows = await all(db, 'SELECT id FROM mt_roles WHERE scope=? AND tenant_id=?', 'tenant', tenantId);
    const validRoleIds = new Set(roleRows.map((r) => r.id));
    roleIds = roleIds.filter((id) => !id.startsWith('__perm__') ? validRoleIds.has(id) : true);
  }
  const perms = {};
  const realRoleIds = roleIds.filter((id) => !id.startsWith('__perm__'));
  await collectRolePerms(db, realRoleIds, userType === 'platform' ? 'platform' : 'tenant', perms);
  for (const id of roleIds.filter((x) => x.startsWith('__perm__'))) { const k = id.slice(8); if (k) perms[k] = 'tenant'; }
  return { roleIds: realRoleIds, permissions: perms };
}

/* ---------------- auth / sessions ---------------- */
async function loadAuth(db, request, env) {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim(); if (!token) return null;
  const tokenHash = await hashToken(token);
  const session = await first(db, 'SELECT * FROM mt_sessions WHERE token_hash=?', tokenHash);
  if (!session || Number(session.expires_at) < now() || session.revoked_at) return null;
  let user = null, tenant = null, userType = session.user_type, tenantId = session.tenant_id || '';
  let effectiveScope = 'tenant';
  if (userType === 'platform') {
    user = await first(db, 'SELECT * FROM mt_platform_users WHERE id=?', session.user_id);
    if (!user || user.status !== 'active') return null;
    effectiveScope = 'platform';
    if (session.support_mode && session.support_tenant_id) {
      // 平台支持模式：会话进入租户上下文，但仍记录平台操作者
      tenantId = session.support_tenant_id; effectiveScope = 'tenant';
      tenant = await first(db, 'SELECT * FROM mt_tenants WHERE id=?', tenantId);
      if (!tenant || isTenantBlocked(tenant)) return null;
      // 支持授权可能已过期/被撤销；非超管的完整支持会话必须每次请求重新确认有效授权。
      const supportRole = await first(db, 'SELECT role_key FROM mt_roles WHERE id=?', user.role_id);
      const platformSuper = !!(supportRole && supportRole.role_key === 'super_admin');
      if (!platformSuper && !session.support_limited) {
        const supportGrant = await first(db, 'SELECT id FROM mt_support_grants WHERE tenant_id=? AND platform_user_id=? AND revoked_at IS NULL AND expires_at>?', tenantId, user.id, now());
        if (!supportGrant) return null;
      }
    }
  } else {
    user = await first(db, 'SELECT * FROM mt_tenant_users WHERE id=?', session.user_id);
    if (!user || user.status !== 'active' || user.user_type === 'reader') return null;
    tenantId = user.tenant_id;
    if (!tenantId) return null;
    tenant = await first(db, 'SELECT * FROM mt_tenants WHERE id=?', tenantId);
    if (!tenant || isTenantBlocked(tenant)) return null;
  }
  const permData = await loadAuthPermissions(db, session.user_type === 'platform' && !session.support_mode ? 'platform' : 'tenant', user, tenantId);
  let permissions = permData.permissions;
  // support mode: use tenant admin permissions unless limited support; platform super admin gets tenant admin
  if (session.support_mode && session.support_tenant_id) {
    if (session.support_limited) {
      permissions = { 'tenant.site.view': 'tenant', 'tenant.dashboard.view': 'tenant' };
    } else {
      const adminRole = await first(db, "SELECT id FROM mt_roles WHERE scope='tenant' AND tenant_id=? AND role_key='tenant_admin' LIMIT 1", tenantId);
      if (adminRole) {
        const tp = await collectRolePerms(db, [adminRole.id], 'tenant', {});
        permissions = Object.assign({}, permissions, tp);
      }
    }
  }
  if (!tenant && effectiveScope === 'tenant' && tenantId) tenant = await first(db, 'SELECT * FROM mt_tenants WHERE id=?', tenantId);
  const auth = {
    tokenHash, session, userType: session.user_type, userId: user.id, tenantId, tenant, user,
    actualScope: session.support_mode ? 'platform' : effectiveScope,
    effectiveScope, supportMode: !!session.support_mode, supportLimited: !!session.support_limited,
    roleIds: permData.roleIds, permissions, isSuper: !!(permissions['*'])
  };
  // update last seen at most every 5 minutes
  if (!session.last_seen_at || now() - Number(session.last_seen_at) > 5 * 60 * 1000) {
    try { await run(db, 'UPDATE mt_sessions SET last_seen_at=? WHERE token_hash=?', now(), tokenHash); } catch (e) {}
  }
  return auth;
}
async function requireAuth(db, request, env, perm) {
  const auth = await loadAuth(db, request, env);
  if (!auth) fail(401, 'unauthorized');
  if (auth.user && auth.user.must_change_password) fail(403, 'password_change_required');
  if (perm) requirePerm(auth, perm);
  return auth;
}
async function issueSession(db, { userType, userId, tenantId = '', supportMode = false, supportTenantId = '', supportLimited = false, request, env }) {
  const token = randomToken(32);
  const tokenHash = await hashToken(token);
  const ts = now();
  const ip = await ipHash(request, env);
  try { const cutoff = ts - 7 * 86400000; await run(db, 'DELETE FROM mt_sessions WHERE expires_at<=? OR (revoked_at IS NOT NULL AND revoked_at<=?)', ts, cutoff); } catch (e) {}
  await run(db, 'INSERT INTO mt_sessions (token_hash, user_type, user_id, tenant_id, expires_at, created_at, last_seen_at, ip_hash, user_agent, support_mode, support_tenant_id, support_limited) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    tokenHash, userType, userId, tenantId, ts + SESSION_TTL_MS, ts, ts, ip, str(request.headers.get('User-Agent'), 300), supportMode ? 1 : 0, supportTenantId, supportLimited ? 1 : 0);
  return token;
}
async function revokeSessions(db, userType, userId, revokeTs) {
  const ts = Number.isFinite(Number(revokeTs)) && Number(revokeTs) > 0 ? Number(revokeTs) : now();
  await run(db, 'UPDATE mt_sessions SET revoked_at=? WHERE user_type=? AND user_id=? AND revoked_at IS NULL', ts, userType, userId);
  if (userType === 'tenant') {
    // 同一租户用户也可能拥有公开账号会话；封禁/停用/改密/角色变更时必须一并吊销，避免恢复后旧会话复活。
    await run(db, 'UPDATE public_sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL', ts, userId);
  }
}
async function invalidatePublicPasswordResets(db, tenantId, userId) {
  const ts = now();
  await run(db, 'UPDATE public_password_resets SET used_at=? WHERE tenant_id=? AND user_id=? AND used_at IS NULL', ts, tenantId, userId);
  await run(db, 'UPDATE mt_password_resets SET used_at=? WHERE scope=? AND user_id=? AND used_at IS NULL', ts, 'tenant', userId);
}
async function invalidatePlatformPasswordResets(db, userId) {
  await run(db, 'UPDATE mt_password_resets SET used_at=? WHERE scope=? AND user_id=? AND used_at IS NULL', now(), 'platform', userId);
}

/* ---------------- users / tenants ---------------- */
async function createTenantRoles(db, tenantId) {
  const map = {};
  for (const t of TENANT_ROLE_TEMPLATES) {
    const id = uuid(); const ts = now();
    await run(db, "INSERT INTO mt_roles (id, scope, tenant_id, name, role_key, builtin, parent_id, status, description, created_at, updated_at) VALUES (?, 'tenant', ?, ?, ?, 1, '', 'active', ?, ?, ?)", id, tenantId, t.name, t.key, t.description, ts, ts);
    const keys = t.perms.includes('*') ? ['*'] : expandPermissionPatterns(t.perms);
    const stmts = keys.map((k) => db.prepare('INSERT OR IGNORE INTO mt_role_permissions (role_id, permission_key, data_scope) VALUES (?,?,?)').bind(id, k, 'tenant'));
    for (let i = 0; i < stmts.length; i += 40) await db.batch(stmts.slice(i, i + 40));
    map[t.key] = id;
  }
  return map;
}
async function createTenant(db, input, actor, request, env) {
  ensureStringFields(input, ['name', 'slug', 'domain', 'contactEmail', 'contactName', 'contactPhone', 'adminName', 'adminEmail', 'adminPassword', 'planId', 'reason']);
  const name = str(input.name, 80); if (!name) fail(400, 'name_required');
  let slug = str(input.slug, 60).toLowerCase() || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || ('tenant-' + randomToken(4).toLowerCase());
  if (!/^[a-z0-9][a-z0-9-]{1,59}$/.test(slug)) fail(400, 'invalid_slug');
  const domain = str(input.domain, 200).toLowerCase();
  if (domain && !/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) fail(400, 'invalid_domain');
  const contactEmail = validAdminEmail(input.contactEmail);
  if (!contactEmail) fail(400, 'contact_email_required');
  if (domain && await first(db, 'SELECT id FROM mt_tenants WHERE lower(domain)=?', domain)) fail(409, 'domain_exists');
  if (await first(db, 'SELECT id FROM mt_tenants WHERE slug=?', slug)) fail(409, 'slug_exists');
  let plan = null;
  if (input.planId) {
    plan = await first(db, 'SELECT * FROM mt_plans WHERE id=?', input.planId);
    if (!plan || plan.status !== 'active') fail(400, 'plan_unavailable');
  } else {
    plan = await first(db, "SELECT * FROM mt_plans WHERE status='active' AND is_default_trial=1 LIMIT 1") || await first(db, "SELECT * FROM mt_plans WHERE status='active' ORDER BY created_at LIMIT 1");
    if (!plan) fail(400, 'plan_required');
  }
  const adminEmail = input.adminEmail ? validAdminEmail(input.adminEmail) : contactEmail;
  if (!adminEmail) fail(400, 'invalid_email');
  if (await first(db, 'SELECT id FROM mt_platform_users WHERE lower(email)=?', adminEmail)) fail(409, 'email_exists', { message: '该邮箱已是平台管理员账号，请为租户管理员使用其他邮箱' });
  const adminName = str(input.adminName, 80) || (str(input.contactName, 80) || name + ' 管理员');
  const adminPassword = str(input.adminPassword, 200) || strongPassword();
  if (input.adminPassword) assertPasswordPolicy(adminPassword, { email: adminEmail, nickname: adminName });
  const ts = now(); const tenantId = uuid();
  const months = Math.max(0, Math.min(120, int(input.months, plan.trial_days ? Math.ceil(plan.trial_days / 30) || 1 : 1)));
  const trialDays = Math.max(0, Math.min(3650, int(input.trialDays, plan.trial_days || 0)));
  const isTrial = bool(input.trial);
  if (isTrial && trialDays <= 0) fail(400, 'trial_days_required');
  const trialEnds = trialDays > 0 ? ts + trialDays * 86400000 : null;
  const expiresAt = isTrial ? trialEnds : ts + Math.max(1, months) * 30 * 86400000;
  const quotas = Object.assign({}, sanitizeQuotas(safeJson(plan.quotas_json, {})) || {}, input.quotas !== undefined ? sanitizeQuotas(input.quotas) : {});
  try {
    await run(db, 'INSERT INTO mt_tenants (id, name, slug, contact_name, contact_email, contact_phone, domain, plan_id, status, trial_ends_at, expires_at, quotas_json, settings_json, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      tenantId, name, slug, str(input.contactName, 80), contactEmail, str(input.contactPhone, 40), domain, plan.id, isTrial ? 'trial' : 'active', trialEnds, expiresAt, JSON.stringify(quotas), '{}', actor ? actor.userId : '', ts, ts);
  } catch (e) {
    const msg = String(e && e.message ? e.message : e);
    if (/domain/i.test(msg)) fail(409, 'domain_exists');
    if (/slug/i.test(msg)) fail(409, 'slug_exists');
    if (/unique|constraint/i.test(msg)) fail(409, 'slug_exists');
    throw e;
  }
  let roles; let userId;
  try {
    roles = await createTenantRoles(db, tenantId);
    userId = uuid();
    await run(db, 'INSERT INTO mt_tenant_users (id, tenant_id, nickname, email, password_hash, role_id, user_type, status, must_change_password, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      userId, tenantId, adminName, adminEmail, await hashPassword(adminPassword), roles.tenant_admin, 'admin', 'active', 1, ts, ts);
    await run(db, 'INSERT OR IGNORE INTO mt_tenant_user_roles (user_id, role_id, created_at) VALUES (?,?,?)', userId, roles.tenant_admin, ts);
    // default tenant menus all visible; settings defaults
    await run(db, 'INSERT OR REPLACE INTO mt_settings (scope, tenant_id, key, value_json, updated_by, updated_at) VALUES (?,?,?,?,?,?)', 'tenant', tenantId, 'site', JSON.stringify({ name, domain, timezone: 'Asia/Shanghai' }), actor ? actor.userId : '', ts);
    await run(db, 'INSERT OR REPLACE INTO mt_settings (scope, tenant_id, key, value_json, updated_by, updated_at) VALUES (?,?,?,?,?,?)', 'tenant', tenantId, 'security', JSON.stringify({ requireAudit: true, passwordMin: 8, loginFailLock: 5, sessionHours: 168 }), actor ? actor.userId : '', ts);
    await audit(db, actor, 'tenant.create', 'tenant', tenantId, name, str(input.reason, 300), null, { id: tenantId, name, slug, planId: plan.id }, { ipHash: await ipHash(request, env) });
    await queueNotification(db, { scope: 'platform', tenantId, type: 'tenant_created', title: '租户已创建', body: name + ' 已创建，管理员 ' + adminEmail + ' 的初始密码已生成', link: '/platform/tenants' });
    return { tenantId, adminEmail, adminUserId: userId, adminPassword, roles };
  } catch (e) {
    // 任一步失败都清理本次已写入的租户关联数据，避免留下无管理员/半套角色的不可用租户。
    try {
      await db.batch([
        db.prepare('DELETE FROM mt_tenant_user_roles WHERE user_id IN (SELECT id FROM mt_tenant_users WHERE tenant_id=?)').bind(tenantId),
        db.prepare('DELETE FROM mt_role_permissions WHERE role_id IN (SELECT id FROM mt_roles WHERE tenant_id=?)').bind(tenantId),
        db.prepare('DELETE FROM mt_tenant_users WHERE tenant_id=?').bind(tenantId),
        db.prepare('DELETE FROM mt_roles WHERE tenant_id=?').bind(tenantId),
        db.prepare('DELETE FROM mt_settings WHERE tenant_id=?').bind(tenantId),
        db.prepare('DELETE FROM mt_notifications WHERE tenant_id=?').bind(tenantId),
        db.prepare('DELETE FROM mt_tenants WHERE id=?').bind(tenantId)
      ]);
    } catch (e2) {}
    throw e;
  }
}

/* ---------------- menus ---------------- */
async function menuTreeForAuth(db, auth) {
  const scope = auth.effectiveScope === 'platform' ? 'platform' : 'tenant';
  const rows = await all(db, "SELECT * FROM mt_menus WHERE scope=? AND status='active' AND visible=1 ORDER BY sort_order ASC", scope);
  const hidden = {};
  if (scope === 'tenant' && auth.tenantId) {
    const ov = await all(db, 'SELECT menu_key, visible FROM mt_tenant_menus WHERE tenant_id=?', auth.tenantId);
    ov.forEach((x) => { hidden[x.menu_key] = Number(x.visible) === 0; });
  }
  const allowed = rows.filter((m) => m.path === '' || !m.permission_key || hasPerm(auth, m.permission_key) || auth.isSuper);
  const byParent = {};
  allowed.forEach((m) => { (byParent[m.parent_id || ''] = byParent[m.parent_id || ''] || []).push(m); });
  function build(parent) {
    return (byParent[parent] || []).filter((m) => !hidden[m.menu_key]).map((m) => ({ key: m.menu_key, label: m.label, icon: m.icon, path: m.path, permission: m.permission_key, children: build('menu_' + m.menu_key) })).filter((m) => m.path || m.children.length);
  }
  return build('');
}

/* ---------------- role/permission CRUD helpers ---------------- */
async function getRole(db, id) { return first(db, 'SELECT * FROM mt_roles WHERE id=?', id); }
async function resolveRoleScope(auth, role) {
  if (role.scope === 'platform') { requirePerm(auth, 'platform.roles.view'); return; }
  if (auth.tenantId !== role.tenant_id) fail(403, 'cross_tenant_forbidden');
  requirePerm(auth, 'tenant.roles.view');
}

async function loginLimitCheck(db, key) {
  const row = await first(db, 'SELECT * FROM mt_login_attempts WHERE bucket=?', key);
  if (row && row.locked_until && Number(row.locked_until) > now()) fail(429, 'too_many_attempts');
  return row || null;
}
async function loginLimitFail(db, key) {
  const ts = now(); const lockUntil = ts + 5 * 60 * 1000;
  // 原子 UPSERT：并发失败登录不会再出现“先查后插”主键冲突（500），也不会因读改写竞态漏记次数。
  await run(db, "INSERT INTO mt_login_attempts (bucket, failures, first_at, locked_until, updated_at) VALUES (?,1,?,NULL,?) ON CONFLICT(bucket) DO UPDATE SET failures=CASE WHEN mt_login_attempts.locked_until IS NOT NULL AND mt_login_attempts.locked_until <= ? THEN 1 ELSE mt_login_attempts.failures + 1 END, first_at=CASE WHEN mt_login_attempts.locked_until IS NOT NULL AND mt_login_attempts.locked_until <= ? THEN ? ELSE mt_login_attempts.first_at END, locked_until=CASE WHEN (CASE WHEN mt_login_attempts.locked_until IS NOT NULL AND mt_login_attempts.locked_until <= ? THEN 1 ELSE mt_login_attempts.failures + 1 END) >= 5 THEN ? ELSE NULL END, updated_at=?",
    key, ts, ts, ts, ts, ts, ts, lockUntil, ts);
}
async function loginLimitReserve(db, key) {
  const ts = now(); const lockUntil = ts + 5 * 60 * 1000;
  try { await run(db, 'DELETE FROM mt_login_attempts WHERE updated_at<?', ts - 7 * 86400000); } catch (e) {}
  await run(db, 'INSERT OR IGNORE INTO mt_login_attempts (bucket, failures, first_at, locked_until, updated_at) VALUES (?,0,?,NULL,?)', key, ts, ts);
  const res = await run(db, "UPDATE mt_login_attempts SET failures=CASE WHEN locked_until IS NOT NULL AND locked_until<=? THEN 1 ELSE failures+1 END, first_at=CASE WHEN locked_until IS NOT NULL AND locked_until<=? THEN ? ELSE first_at END, locked_until=CASE WHEN (CASE WHEN locked_until IS NOT NULL AND locked_until<=? THEN 1 ELSE failures+1 END)>=5 THEN ? ELSE NULL END, updated_at=? WHERE bucket=? AND (locked_until IS NULL OR locked_until<=?)", ts, ts, ts, ts, lockUntil, ts, key, ts);
  if (!res || !res.meta || Number(res.meta.changes) !== 1) {
    const row = await first(db, 'SELECT locked_until FROM mt_login_attempts WHERE bucket=?', key);
    const retryAfter = Math.max(1, Math.ceil((Number(row && row.locked_until || 0) - now()) / 1000));
    fail(429, 'too_many_attempts', { retryAfter });
  }
}
async function loginLimitClear(db, key) { try { await run(db, 'DELETE FROM mt_login_attempts WHERE bucket=?', key); } catch (e) {} }
async function loginLimitReservePair(db, key1, key2) {
  await loginLimitReserve(db, key1);
  try { await loginLimitReserve(db, key2); }
  catch (e) {
    try { await run(db, "UPDATE mt_login_attempts SET failures=CASE WHEN failures>0 THEN failures-1 ELSE 0 END, locked_until=CASE WHEN failures<=5 THEN NULL ELSE locked_until END WHERE bucket=?", key1); } catch (ignore) {}
    throw e;
  }
}

/* ============================================================
   Handler: auth
   ============================================================ */
async function ensureGithubPlatformUser(db, gh, createdBy) {
  const owner = String(gh.login || '');
  const email = str(gh.email || (owner + '@users.noreply.github.com'), 200).toLowerCase();
  let p = await first(db, 'SELECT * FROM mt_platform_users WHERE lower(email)=?', email);
  if (p) return p;
  const role = await first(db, "SELECT id FROM mt_roles WHERE scope='platform' AND role_key='super_admin' LIMIT 1");
  if (!role) fail(503, 'super_admin_role_missing');
  const id = uuid(); const ts = now();
  try {
    await run(db, 'INSERT INTO mt_platform_users (id, name, email, phone, password_hash, role_id, status, must_change_password, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      id, str(gh.name || owner, 80), email, '', '', role.id, 'active', 0, createdBy, ts, ts);
  } catch (e) {
    if (!/unique|constraint/i.test(String(e && e.message ? e.message : e))) throw e;
  }
  p = await first(db, 'SELECT * FROM mt_platform_users WHERE lower(email)=?', email);
  if (!p) fail(503, 'github_user_unavailable');
  return p;
}
async function handleAuth(request, env, db, seg, method) {
  const action = seg[1] || '';
  if (action === 'login' && method === 'POST') {
    const body = await readJson(request);
    const email = str(body.email, 200).toLowerCase(); const password = str(body.password, 300);
    if (!email || !password) fail(400, 'email_password_required');
    const limiterKey = await sha256Hex('login:' + (await ipHash(request, env)) + ':' + email);
    const emailLimiterKey = await sha256Hex('login-email:' + email);
    await loginLimitReservePair(db, limiterKey, emailLimiterKey);
    const p = await first(db, 'SELECT * FROM mt_platform_users WHERE lower(email)=?', email);
    if (p) {
      if (!(await verifyPassword(password, p.password_hash))) fail(401, 'invalid_credentials');
      if (p.status !== 'active') fail(403, 'account_disabled');
      await loginLimitClear(db, limiterKey);
      await loginLimitClear(db, emailLimiterKey);
      const token = await issueSession(db, { userType: 'platform', userId: p.id, request, env });
      await run(db, 'UPDATE mt_platform_users SET last_login_at=? WHERE id=?', now(), p.id);
      await audit(db, { userType: 'platform', userId: p.id, user: p, effectiveScope: 'platform' }, 'auth.login', 'platform_user', p.id, p.name, '', null, { method: 'password' }, { ipHash: await ipHash(request, env) });
      return respond(request, 'POST', { ok: true, token, userType: 'platform' });
    }
    // 同一邮箱可能存在于不同租户（数据库中唯一约束是 tenant_id+email）；逐个匹配合格的非读者管理员，
    // 避免首条记录密码不匹配或属于其它租户时误拒绝/误登录。
    const tenantCandidates = await all(db, "SELECT u.*, r.role_key AS _role_key FROM mt_tenant_users u LEFT JOIN mt_roles r ON r.id=u.role_id AND r.scope='tenant' WHERE lower(u.email)=? AND u.deleted_at IS NULL ORDER BY CASE WHEN u.status='active' THEN 0 ELSE 1 END, u.created_at ASC", email);
    let u = null;
    let verifiedAny = false;
    for (const cand of tenantCandidates) {
      // 公开注册的读者账号只用于读者端，不具备后台管理会话；即使角色配置被误改也不允许从后台登录。
      if (cand.user_type === 'reader' || cand._role_key === 'tenant_reader') continue;
      verifiedAny = true;
      if (await verifyPassword(password, cand.password_hash)) { u = cand; break; }
    }
    if (!u) {
      if (!verifiedAny) await dummyPasswordWork(password);
      fail(401, 'invalid_credentials');
    }
    if (u.status !== 'active') {
      if (u.status === 'banned') fail(403, 'account_banned');
      if (u.status === 'disabled') fail(403, 'account_disabled');
      fail(403, 'account_not_active');
    }
    const t = await first(db, 'SELECT * FROM mt_tenants WHERE id=?', u.tenant_id);
    if (!t || t.status === 'trashed' || t.status === 'destroyed') fail(403, 'tenant_unavailable');
    if (t.status === 'suspended') fail(403, 'tenant_suspended');
    if (t.status === 'expired' || (t.expires_at && Number(t.expires_at) <= now())) fail(403, 'tenant_expired');
    await loginLimitClear(db, limiterKey);
    await loginLimitClear(db, emailLimiterKey);
    const token = await issueSession(db, { userType: 'tenant', userId: u.id, tenantId: t.id, request, env });
    await run(db, 'UPDATE mt_tenant_users SET last_login_at=?, last_active_at=? WHERE id=?', now(), now(), u.id);
    await audit(db, { userType: 'tenant', userId: u.id, user: u, tenantId: t.id, tenant: t, effectiveScope: 'tenant' }, 'auth.login', 'tenant_user', u.id, u.nickname, '', null, { method: 'password' }, { ipHash: await ipHash(request, env), tenantId: t.id });
    return respond(request, 'POST', { ok: true, token, userType: 'tenant' });
  }

  if (action === 'github' && method === 'POST') {
    const body = await readJson(request);
    const ghToken = str(body.token, 500); if (!ghToken) fail(400, 'token_required');
    let gh;
    const ghController = new AbortController();
    const ghTimer = setTimeout(() => ghController.abort(), 15000);
    try {
      const r = await fetch('https://api.github.com/user', { headers: { Authorization: 'Bearer ' + ghToken, 'User-Agent': 'lucky95270-admin', Accept: 'application/vnd.github+json' }, signal: ghController.signal });
      if (!r.ok) fail(401, 'github_token_invalid');
      gh = await r.json();
    } catch (e) {
      if (e instanceof HttpError) throw e;
      if (e && e.name === 'AbortError') fail(504, 'github_timeout');
      fail(502, 'github_unavailable');
    } finally { clearTimeout(ghTimer); }
    const owner = env.GITHUB_OWNER || 'lucky95270';
    if (!gh || gh.login !== owner) fail(403, 'github_owner_only');
    const p = await ensureGithubPlatformUser(db, gh, 'github_owner');
    if (p.status !== 'active') fail(403, 'account_disabled');
    const token = await issueSession(db, { userType: 'platform', userId: p.id, request, env });
    await run(db, 'UPDATE mt_platform_users SET last_login_at=? WHERE id=?', now(), p.id);
    await audit(db, { userType: 'platform', userId: p.id, user: p, effectiveScope: 'platform' }, 'auth.login', 'platform_user', p.id, p.name, '', null, { method: 'github' }, { ipHash: await ipHash(request, env) });
    return respond(request, 'POST', { ok: true, token, userType: 'platform' });
  }

  if (action === 'github-session' && method === 'POST') {
    if (!allowOrigin(request)) fail(403, 'forbidden_origin');
    let studio;
    try {
      studio = await loadStudioSession(db, request, env);
    } catch (e) {
      if (e && e.code === 'studio_auth_unconfigured') fail(503, 'studio_auth_unconfigured');
      if (/no such table|no such column|no such index/i.test(String((e && e.message) || ''))) fail(503, 'studio_auth_not_initialized');
      throw e;
    }
    if (!studio || !studio.user || !studio.user.login) fail(401, 'studio_session_required');
    const gh = studio.user;
    const owner = env.GITHUB_OWNER || 'lucky95270';
    if (gh.login !== owner) fail(403, 'github_owner_only');
    const p = await ensureGithubPlatformUser(db, gh, 'github_session');
    if (p.status !== 'active') fail(403, 'account_disabled');
    const token = await issueSession(db, { userType: 'platform', userId: p.id, request, env });
    await run(db, 'UPDATE mt_platform_users SET last_login_at=? WHERE id=?', now(), p.id);
    await audit(db, { userType: 'platform', userId: p.id, user: p, effectiveScope: 'platform' }, 'auth.login', 'platform_user', p.id, p.name, '', null, { method: 'github-session' }, { ipHash: await ipHash(request, env) });
    return respond(request, 'POST', { ok: true, token, userType: 'platform' });
  }

  if (action === 'logout' && method === 'POST') {
    const authHeader = request.headers.get('Authorization') || '';
    if (authHeader.startsWith('Bearer ')) {
      const th = await hashToken(authHeader.slice(7).trim());
      const sess = await first(db, 'SELECT * FROM mt_sessions WHERE token_hash=? AND revoked_at IS NULL', th);
      await run(db, 'UPDATE mt_sessions SET revoked_at=? WHERE token_hash=?', now(), th);
      if (sess) {
        const ut = sess.user_type === 'platform' ? 'platform' : 'tenant';
        const u = ut === 'platform' ? await first(db, 'SELECT * FROM mt_platform_users WHERE id=?', sess.user_id) : await first(db, 'SELECT * FROM mt_tenant_users WHERE id=?', sess.user_id);
        await audit(db, { userType: ut, userId: sess.user_id, user: u || {}, tenantId: sess.tenant_id || '', effectiveScope: ut }, 'auth.logout', ut + '_user', sess.user_id, (u && (u.name || u.nickname)) || '', '', null, null, { ipHash: await ipHash(request, env), scope: ut, tenantId: sess.tenant_id || '' });
      }
    }
    return respond(request, 'POST', { ok: true });
  }

  if (action === 'forgot-password' && method === 'POST') {
    const body = await readJson(request);
    const email = str(body.email, 200).toLowerCase();
    if (!email) fail(400, 'email_required');
    const forgotKey = await sha256Hex('forgot:' + (await ipHash(request, env)) + ':' + email);
    const forgotEmailKey = await sha256Hex('forgot-email:' + email);
    await loginLimitReservePair(db, forgotKey, forgotEmailKey);
    const p = await first(db, 'SELECT * FROM mt_platform_users WHERE lower(email)=?', email);
    const u = p ? null : await first(db, 'SELECT * FROM mt_tenant_users WHERE lower(email)=? AND deleted_at IS NULL', email);
    const userType = p ? 'platform' : 'tenant'; const userId = p ? p.id : u && u.id;
    let eligible = false; let queueTenantId = '';
    if (p && p.status === 'active') eligible = true;
    else if (u && u.status === 'active') {
      const t = await first(db, 'SELECT status, expires_at FROM mt_tenants WHERE id=?', u.tenant_id);
      if (t && !['suspended', 'trashed', 'destroyed', 'expired'].includes(t.status) && (!t.expires_at || Number(t.expires_at) > now())) { eligible = true; queueTenantId = u.tenant_id; }
    }
    if (userId && eligible) {
      // 不再把原始重置令牌写入通知表或任何后台可读接口。
      // 管理员密码需由平台管理员在「平台管理员」中重置；邮件投递接入前此处只记录请求。
      await queueNotification(db, { scope: userType === 'platform' ? 'platform' : 'tenant', tenantId: queueTenantId, userId, email, channel: 'email', type: 'password_reset', title: '密码重置请求', body: '已受理管理员密码重置请求，请联系平台管理员重置密码。', link: '' });
    }
    return respond(request, 'POST', { ok: true, message: '如果该邮箱存在，重置请求已受理' });
  }

  if (action === 'reset-password' && method === 'POST') {
    const body = await readJson(request); ensureStringFields(body, ['token', 'password']);
    const raw = str(body.token, 400); const password = str(body.password, 300);
    if (!raw || password.length < 8) fail(400, 'invalid_reset_request');
    const hash = await sha256Hex('reset:' + raw);
    const row = await first(db, 'SELECT * FROM mt_password_resets WHERE token_hash=? AND used_at IS NULL AND expires_at > ?', hash, now());
    if (!row) fail(400, 'invalid_or_expired_token');
    const ts = now();
    let targetUserId = row.user_id;
    let pwdContext = {}; let currentHash = '';
    let resetTargetUpdatedAt = 0;
    if (row.scope === 'platform') {
      const targetPlatform = await first(db, 'SELECT id, email, name, password_hash, updated_at FROM mt_platform_users WHERE id=? AND status=?', row.user_id, 'active');
      if (!targetPlatform) fail(400, 'invalid_or_expired_token');
      currentHash = targetPlatform.password_hash || '';
      pwdContext = { email: targetPlatform.email, nickname: targetPlatform.name || '' };
      resetTargetUpdatedAt = targetPlatform.updated_at;
    } else if (row.scope === 'tenant') {
      const targetTenantUser = await first(db, "SELECT u.id, u.tenant_id, u.email, u.nickname, u.login_name, u.password_hash, u.updated_at FROM mt_tenant_users u JOIN mt_tenants t ON t.id=u.tenant_id WHERE u.id=? AND u.status='active' AND u.deleted_at IS NULL AND t.status NOT IN ('suspended','trashed','destroyed','expired') AND (t.expires_at IS NULL OR t.expires_at>?)", row.user_id, ts);
      if (!targetTenantUser) fail(400, 'invalid_or_expired_token');
      targetUserId = targetTenantUser.id;
      currentHash = targetTenantUser.password_hash || '';
      pwdContext = { email: targetTenantUser.email, nickname: targetTenantUser.nickname || '', username: targetTenantUser.login_name || '' };
      resetTargetUpdatedAt = targetTenantUser.updated_at;
    } else fail(400, 'invalid_or_expired_token');
    assertPasswordPolicy(password, pwdContext);
    if (currentHash && await verifyPassword(password, currentHash)) fail(400, 'password_reuse', { message: '新密码不能与当前密码相同' });
    const newHash = await hashPassword(password);
    const resetTargetTs = Math.max(ts, Number(resetTargetUpdatedAt || 0) + 1);
    // 令牌消费、改密与撤销会话同批原子完成，保证一次性令牌不可重放。
    const resetStmts = [
      db.prepare('UPDATE mt_password_resets SET used_at=? WHERE id=? AND used_at IS NULL AND expires_at>? AND (EXISTS (SELECT 1 FROM mt_platform_users WHERE id=? AND status=\'active\') OR EXISTS (SELECT 1 FROM mt_tenant_users u JOIN mt_tenants t ON t.id=u.tenant_id WHERE u.id=? AND u.status=\'active\' AND u.deleted_at IS NULL AND t.status NOT IN (\'suspended\',\'trashed\',\'destroyed\',\'expired\') AND (t.expires_at IS NULL OR t.expires_at>?)))').bind(ts, row.id, ts, targetUserId, targetUserId, ts),
      db.prepare("UPDATE mt_password_resets SET used_at=? WHERE scope=? AND user_id=? AND used_at IS NULL AND EXISTS (SELECT 1 FROM mt_password_resets WHERE id=? AND used_at=?)").bind(ts, row.scope, row.user_id, row.id, ts),
      row.scope === 'platform'
        ? db.prepare("UPDATE mt_platform_users SET password_hash=?, must_change_password=0, updated_at=? WHERE id=? AND status='active' AND EXISTS (SELECT 1 FROM mt_password_resets WHERE id=? AND used_at=? AND scope='platform')").bind(newHash, resetTargetTs, row.user_id, row.id, ts)
        : db.prepare("UPDATE mt_tenant_users SET password_hash=?, must_change_password=0, updated_at=? WHERE id=? AND status='active' AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM mt_password_resets WHERE id=? AND used_at=? AND scope='tenant')").bind(newHash, resetTargetTs, row.user_id, row.id, ts),
      db.prepare("UPDATE mt_sessions SET revoked_at=? WHERE user_type=? AND user_id=? AND revoked_at IS NULL AND (user_type<>'tenant' OR tenant_id=(SELECT tenant_id FROM mt_tenant_users WHERE id=?)) AND EXISTS (SELECT 1 FROM mt_password_resets WHERE id=? AND used_at=?)").bind(ts, row.scope, row.user_id, row.user_id, row.id, ts)
    ];
    if (row.scope === 'tenant') {
      resetStmts.push(db.prepare('UPDATE public_sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL AND EXISTS (SELECT 1 FROM mt_password_resets WHERE id=? AND used_at=?)').bind(ts, row.user_id, row.id, ts));
      resetStmts.push(db.prepare('UPDATE public_password_resets SET used_at=? WHERE user_id=? AND used_at IS NULL AND EXISTS (SELECT 1 FROM mt_password_resets WHERE id=? AND used_at=?)').bind(ts, row.user_id, row.id, ts));
    }
    const rs = await db.batch(resetStmts);
    if (!rs || !rs[0] || !rs[0].meta || Number(rs[0].meta.changes) !== 1) fail(400, 'invalid_or_expired_token');
    await audit(db, { userType: row.scope, userId: row.user_id, user: {}, tenantId: row.tenant_id || '', effectiveScope: row.scope }, 'auth.password_reset', row.scope + '_user', row.user_id, '', 'reset token', null, { method: 'reset_token' }, { ipHash: await ipHash(request, env), scope: row.scope, tenantId: row.tenant_id || '' });
    return respond(request, 'POST', { ok: true });
  }

  if (action === 'accept-invite' && method === 'POST') {
    const body = await readJson(request); ensureStringFields(body, ['token', 'password', 'nickname']);
    const raw = str(body.token, 400); const password = str(body.password, 300); const nickname = str(body.nickname, 80);
    if (!raw || password.length < 8) fail(400, 'invalid_invite_request');
    const hash = await sha256Hex('invite:' + raw);
    const inv = await first(db, 'SELECT * FROM mt_invites WHERE token_hash=? AND status=? AND expires_at > ?', hash, 'pending', now());
    if (!inv) fail(400, 'invalid_or_expired_invite');
    const tenant = await first(db, 'SELECT * FROM mt_tenants WHERE id=?', inv.tenant_id);
    if (!tenant || ['trashed', 'destroyed', 'suspended'].includes(tenant.status)) fail(403, 'tenant_unavailable');
    if (tenant.status === 'expired' || (tenant.expires_at && Number(tenant.expires_at) <= now())) fail(403, 'tenant_expired');
    assertPasswordPolicy(password, { email: inv.email, nickname: nickname || inv.email.split('@')[0] });
    const invitedRoleId = inv.role_id || '';
    let invitedUserType = 'reader';
    let invitedRoleKey = '';
    if (invitedRoleId) {
      const invitedRole = await first(db, 'SELECT id, role_key FROM mt_roles WHERE id=? AND scope=? AND tenant_id=? AND status=?', invitedRoleId, 'tenant', inv.tenant_id, 'active');
      if (!invitedRole) fail(400, 'invite_role_invalid');
      invitedRoleKey = invitedRole.role_key || '';
      invitedUserType = userTypeForRoleKey(invitedRole.role_key);
    }
    const existingInviteUser = await first(db, 'SELECT * FROM mt_tenant_users WHERE tenant_id=? AND lower(email)=? AND deleted_at IS NULL', inv.tenant_id, inv.email.toLowerCase());
    if (existingInviteUser && existingInviteUser.status !== 'active') fail(403, 'account_unavailable');
    if (existingInviteUser && invitedRoleId) {
      const existingInviteIsAdmin = await isTenantAdminMember(db, inv.tenant_id, existingInviteUser.id);
      if (existingInviteIsAdmin && invitedRoleKey !== 'tenant_admin') {
        const adminCount = await tenantAdminCount(db, inv.tenant_id);
        if (adminCount <= 1) fail(409, 'cannot_demote_last_admin');
      }
    }
    const inviteQuotaLimit = existingInviteUser ? null : await tenantQuotaLimit(db, inv.tenant_id, 'users');
    if (inviteQuotaLimit !== null) {
      const usedNow = Number((await first(db, 'SELECT COUNT(*) AS c FROM mt_tenant_users WHERE tenant_id=? AND deleted_at IS NULL', inv.tenant_id))?.c || 0);
      if (usedNow >= inviteQuotaLimit) fail(409, 'quota_exceeded', { resource: 'users', limit: inviteQuotaLimit });
    }
    const claimedTs = now();
    const claimed = await run(db, 'UPDATE mt_invites SET status=?, accepted_at=? WHERE id=? AND status=? AND expires_at>?', 'accepted', claimedTs, inv.id, 'pending', claimedTs);
    if (!claimed || !claimed.meta || Number(claimed.meta.changes) !== 1) fail(400, 'invalid_or_expired_invite');
    let u = existingInviteUser;
    let ts = claimedTs; const ph = await hashPassword(password);
    if (!u) {
      const id = uuid();
      const inviteInsertSql = 'INSERT INTO mt_tenant_users (id, tenant_id, nickname, email, password_hash, role_id, user_type, status, must_change_password, invited_by, created_at, updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?' + (inviteQuotaLimit !== null ? ' WHERE (SELECT COUNT(*) FROM mt_tenant_users WHERE tenant_id=? AND deleted_at IS NULL) < ?' : '');
      const inviteInsertArgs = [id, inv.tenant_id, nickname || inv.email.split('@')[0], inv.email.toLowerCase(), ph, invitedRoleId, invitedUserType, 'active', 0, inv.invited_by, ts, ts];
      if (inviteQuotaLimit !== null) inviteInsertArgs.push(inv.tenant_id, inviteQuotaLimit);
      try {
        const inviteStmts = [db.prepare(inviteInsertSql).bind(...inviteInsertArgs)];
        if (invitedRoleId) inviteStmts.push(db.prepare('INSERT OR IGNORE INTO mt_tenant_user_roles (user_id, role_id, created_at) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=?)').bind(id, invitedRoleId, ts, id));
        const inviteResults = await db.batch(inviteStmts);
        const inviteIns = inviteResults[0];
        if (inviteQuotaLimit !== null && (!inviteIns || !inviteIns.meta || Number(inviteIns.meta.changes) !== 1)) {
          await run(db, 'UPDATE mt_invites SET status=?, accepted_at=NULL WHERE id=? AND status=?', 'pending', inv.id, 'accepted');
          fail(409, 'quota_exceeded', { resource: 'users', limit: inviteQuotaLimit });
        }
      } catch (e) {
        if (e instanceof HttpError) throw e;
        await run(db, 'UPDATE mt_invites SET status=?, accepted_at=NULL WHERE id=? AND status=?', 'pending', inv.id, 'accepted').catch(() => {});
        if (/unique|constraint/i.test(String(e && e.message ? e.message : e))) fail(409, 'email_exists');
        throw e;
      }
      u = await first(db, 'SELECT * FROM mt_tenant_users WHERE id=?', id);
    } else {
      const nextInviteRoleId = invitedRoleId || u.role_id;
      ts = Math.max(now(), Number(u.updated_at || 0) + 1);
      const inviteStmts = [
        db.prepare('UPDATE mt_tenant_users SET nickname=?, password_hash=?, role_id=?, user_type=?, status=?, must_change_password=0, updated_at=? WHERE id=? AND tenant_id=? AND deleted_at IS NULL AND updated_at=?').bind(nickname || u.nickname, ph, nextInviteRoleId, invitedRoleId ? invitedUserType : (u.user_type || 'reader'), 'active', ts, u.id, inv.tenant_id, u.updated_at)
      ];
      if (invitedRoleId && invitedRoleId !== u.role_id) {
        inviteStmts.push(db.prepare('DELETE FROM mt_tenant_user_roles WHERE user_id=? AND role_id=? AND EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=? AND tenant_id=? AND role_id=? AND updated_at=?)').bind(u.id, u.role_id, u.id, inv.tenant_id, invitedRoleId, ts));
        inviteStmts.push(db.prepare('INSERT OR IGNORE INTO mt_tenant_user_roles (user_id, role_id, created_at) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=? AND tenant_id=? AND role_id=? AND updated_at=?)').bind(u.id, invitedRoleId, ts, u.id, inv.tenant_id, invitedRoleId, ts));
      }
      const inviteResults = await db.batch(inviteStmts);
      const inviteUserUpd = inviteResults[0];
      if (!inviteUserUpd || !inviteUserUpd.meta || Number(inviteUserUpd.meta.changes) !== 1) {
        await run(db, 'UPDATE mt_invites SET status=?, accepted_at=NULL WHERE id=? AND status=?', 'pending', inv.id, 'accepted').catch(() => {});
        fail(409, 'user_state_changed');
      }
      u = await first(db, 'SELECT * FROM mt_tenant_users WHERE id=?', u.id);
    }
    // 同一邮箱若因并发创建仍存在其他待处理邀请，首个邀请成功接受后一并吊销，避免兄弟邀请再次重置账号密码。
    await run(db, 'UPDATE mt_invites SET status=? WHERE tenant_id=? AND lower(email)=? AND status=? AND id<>?', 'revoked', inv.tenant_id, String(inv.email || '').toLowerCase(), 'pending', inv.id);
    if (invitedRoleId) {
      await run(db, 'INSERT OR IGNORE INTO mt_tenant_user_roles (user_id, role_id, created_at) VALUES (?,?,?)', u.id, invitedRoleId, ts);
    }
    // 邀请接受会重设密码并可能变更角色/用户类型，必须吊销该账号此前所有会话，避免旧会话继续有效。
    await revokeSessions(db, 'tenant', u.id);
    await invalidatePublicPasswordResets(db, inv.tenant_id, u.id);
    const token = await issueSession(db, { userType: 'tenant', userId: u.id, tenantId: inv.tenant_id, request, env });
    await audit(db, { userType: 'tenant', userId: u.id, user: u, tenantId: inv.tenant_id, tenant, effectiveScope: 'tenant' }, 'auth.accept_invite', 'tenant_user', u.id, u.nickname, '', null, null, { ipHash: await ipHash(request, env), tenantId: inv.tenant_id });
    return respond(request, 'POST', { ok: true, token, userType: 'tenant' });
  }

  // authenticated routes (allow forced password change endpoints to inspect/change)
  const auth = await loadAuth(db, request, env);
  if (!auth) fail(401, 'unauthorized');
  if (action === 'me' && method === 'GET') {
    const menus = await menuTreeForAuth(db, auth);
    const roleRows = auth.roleIds.length ? await all(db, 'SELECT id, name, role_key, scope, tenant_id, status FROM mt_roles WHERE id IN (' + auth.roleIds.map(() => '?').join(',') + ')', ...auth.roleIds) : [];
    const roles = roleRows.filter((r) => r.status === 'active' && (auth.effectiveScope === 'tenant' ? (r.scope === 'tenant' && r.tenant_id === auth.tenantId) : r.scope === 'platform')).map((r) => ({ id: r.id, name: r.name, role_key: r.role_key, scope: r.scope }));
    const noticeRows = await all(db, "SELECT id, title, content AS body, scope, target_type, target_ids_json, starts_at, ends_at FROM mt_announcements WHERE status='active' AND (scope='platform' OR tenant_id=?) AND (starts_at IS NULL OR starts_at<=?) AND (ends_at IS NULL OR ends_at>=?) ORDER BY created_at DESC LIMIT 100", auth.tenantId || '', now(), now());
    let noticeRoleIds = new Set(Array.isArray(auth.roleIds) ? auth.roleIds : []);
    if (auth.userType === 'tenant' && auth.tenantId) {
      const activeRoles = await all(db, "SELECT id FROM mt_roles WHERE scope='tenant' AND tenant_id=? AND status='active'", auth.tenantId);
      const activeSet = new Set(activeRoles.map((r) => r.id));
      noticeRoleIds = new Set(Array.from(noticeRoleIds).filter((rid) => activeSet.has(rid)));
    }
    const notices = noticeRows.filter((n) => {
      if (n.scope !== 'platform' || (auth.effectiveScope === 'platform' && !auth.supportMode)) return true;
      if (n.target_type === 'all') return true;
      const ids = safeJson(n.target_ids_json, []);
      if (!Array.isArray(ids) || !ids.length) return false;
      if (n.target_type === 'tenant') return !!(auth.tenantId && ids.includes(auth.tenantId));
      if (n.target_type === 'role') return ids.some((rid) => noticeRoleIds.has(rid));
      return false;
    }).slice(0, 5).map((n) => ({ id: n.id, title: n.title, body: n.body, startsAt: n.starts_at, endsAt: n.ends_at }));
    let tenant = auth.tenant;
    let user = auth.user;
    // 权限目录快照只用于前端菜单/按钮的提前禁用（接口仍会二次校验）：
    // 每个权限 key 附带该用户当前是否拥有；不包含密码、Token 或任何用户凭据。
    // 只下发给当前账号实际拥有（或拥有通配权限）的权限目录项；前端只需要用它判断按钮/操作可见性。
    const permissionCatalog = PERMISSIONS.filter((x) => auth.isSuper || hasPerm(auth, x.key)).map((x) => ({ key: x.key, scope: x.scope, module: x.module, label: x.label, description: x.description, highRisk: x.highRisk, sort: x.sort }));
    const permissionList = Object.keys(auth.permissions || {});
    return respond(request, 'GET', {
      ok: true, userType: auth.userType, effectiveScope: auth.effectiveScope, supportMode: auth.supportMode, supportLimited: auth.supportLimited,
      userId: auth.userId, tenantId: auth.tenantId || '', tenant: tenant ? { id: tenant.id, name: tenant.name, slug: tenant.slug, domain: tenant.domain, status: tenant.status, planId: tenant.plan_id, expiresAt: tenant.expires_at, trialEndsAt: tenant.trial_ends_at, cancelAtPeriodEnd: !!tenant.cancel_at_period_end, quotas: safeJson(tenant.quotas_json, {}) } : null,
      user: user ? { id: user.id, name: user.name || user.nickname, nickname: user.nickname || user.name, email: user.email, status: user.status, mustChangePassword: !!user.must_change_password, roleId: user.role_id, userType: user.user_type || '' } : null,
      roles, permissions: auth.permissions, permissionList, isSuper: auth.isSuper, menus, notices, permissionCatalog
    });
  }
  if (action === 'change-password' && method === 'POST') {
    const body = await readJson(request);
    const oldP = str(body.oldPassword, 300); const newP = str(body.newPassword, 300);
    if (newP.length < 8) fail(400, 'password_too_short');
    const pwdContext = auth.userType === 'platform'
      ? { email: auth.user.email, nickname: auth.user.name || auth.user.nickname || '' }
      : { email: auth.user.email, nickname: auth.user.nickname || auth.user.name || '', username: auth.user.login_name || '' };
    assertPasswordPolicy(newP, pwdContext);
    if (!(await verifyPassword(oldP, auth.user.password_hash))) fail(401, 'old_password_invalid');
    if (await verifyPassword(newP, auth.user.password_hash)) fail(400, 'password_reuse', { message: '新密码不能与当前密码相同' });
    const nextPwdHash = await hashPassword(newP);
    const cpTs = Math.max(now(), Number(auth.user.updated_at || 0) + 1);
    let pwdUpd;
    if (auth.userType === 'platform') {
      pwdUpd = await run(db, 'UPDATE mt_platform_users SET password_hash=?, must_change_password=0, updated_at=? WHERE id=? AND status=? AND password_hash=?', nextPwdHash, cpTs, auth.userId, 'active', auth.user.password_hash);
    } else {
      pwdUpd = await run(db, 'UPDATE mt_tenant_users SET password_hash=?, must_change_password=0, updated_at=? WHERE id=? AND tenant_id=? AND deleted_at IS NULL AND status=? AND password_hash=?', nextPwdHash, cpTs, auth.userId, auth.tenantId, 'active', auth.user.password_hash);
    }
    if (!pwdUpd || !pwdUpd.meta || Number(pwdUpd.meta.changes) !== 1) fail(409, 'password_changed');
    // 修改密码后撤销其它会话，仅保留当前会话；避免旧会话继续有效。
    await run(db, 'UPDATE mt_sessions SET revoked_at=? WHERE user_type=? AND user_id=? AND token_hash<>? AND revoked_at IS NULL', cpTs, auth.userType, auth.userId, auth.tokenHash || '');
    if (auth.userType === 'platform') {
      await run(db, 'UPDATE mt_password_resets SET used_at=? WHERE scope=? AND user_id=? AND used_at IS NULL', cpTs, 'platform', auth.userId);
    } else {
      // 租户用户可能同时拥有读者端公开会话；后台改密后必须一并撤销，避免改密前泄露的公开会话继续访问私有存储。
      await run(db, 'UPDATE public_sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL', cpTs, auth.userId);
      await invalidatePublicPasswordResets(db, auth.tenantId, auth.userId);
    }
    await audit(db, auth, 'auth.change_password', auth.userType + '_user', auth.userId, auth.user.name || auth.user.nickname, '', null, null);
    return respond(request, 'POST', { ok: true });
  }
  fail(404, 'not_found');
}

/* ============================================================
   Platform handlers
   ============================================================ */
function requirePlatform(auth) {
  if (auth.supportMode || auth.actualScope !== 'platform') fail(403, 'platform_scope_required');
}
function pageParams(url, defaultSize = 20) {
  const page = Math.max(1, int(url.searchParams.get('page'), 1));
  const pageSize = Math.max(1, Math.min(100, int(url.searchParams.get('pageSize'), defaultSize)));
  return { page, pageSize, offset: (page - 1) * pageSize };
}
function serializeTenant(t) {
  return { id: t.id, name: t.name, slug: t.slug, contactName: t.contact_name, contactEmail: t.contact_email, contactPhone: t.contact_phone, domain: t.domain, planId: t.plan_id, planName: t.plan_name || '', status: t.status, trialEndsAt: t.trial_ends_at, expiresAt: t.expires_at, graceUntil: t.grace_until, quotas: safeJson(t.quotas_json, {}), userCount: Number(t.user_count || 0), articleCount: Number(t.article_count || 0), createdAt: t.created_at, updatedAt: t.updated_at, deletedAt: t.deleted_at };
}
function serializePlan(p) { return { id: p.id, name: p.name, versionKey: p.version_key, description: p.description, priceMonthCents: p.price_month_cents, priceYearCents: p.price_year_cents, features: safeJson(p.features_json, []), quotas: safeJson(p.quotas_json, {}), benefits: safeJson(p.benefits_json, []), trialDays: p.trial_days, isDefaultTrial: !!p.is_default_trial, status: p.status, tenantCount: Number(p.tenant_count || 0), createdAt: p.created_at, updatedAt: p.updated_at }; }
function serializePlatformAdmin(p) { return { id: p.id, name: p.name, email: p.email, phone: p.phone, roleId: p.role_id, roleName: p.role_name || '', status: p.status, mustChangePassword: !!p.must_change_password, lastLoginAt: p.last_login_at, createdAt: p.created_at, updatedAt: p.updated_at }; }

async function listTenants(db, url, auth, forceTrash = false, exportAll = false) {
  const { page, pageSize, offset } = exportAll ? { page: 1, pageSize: 10000, offset: 0 } : pageParams(url, 20);
  const where = []; const args = [];
  const status = str(url.searchParams.get('status'), 40);
  if (forceTrash) { where.push("t.status='trashed'"); }
  else if (status === 'trashed') where.push("t.status='trashed'");
  else if (status) { where.push('t.status=?'); args.push(status); }
  else where.push("t.status!='trashed' AND t.status!='destroyed'");
  const q = str(url.searchParams.get('q'), 100);
  if (q) { where.push("(t.name LIKE ? ESCAPE '\\' OR t.slug LIKE ? ESCAPE '\\' OR t.contact_email LIKE ? ESCAPE '\\' OR t.contact_name LIKE ? ESCAPE '\\' OR t.domain LIKE ? ESCAPE '\\')"); const like = likePattern(q); args.push(like, like, like, like, like); }
  const planId = str(url.searchParams.get('planId'), 80); if (planId) { where.push('t.plan_id=?'); args.push(planId); }
  const fromRaw = url.searchParams.get('from'); const toRaw = url.searchParams.get('to');
  const from = fromRaw && fromRaw.trim() !== '' ? Number(fromRaw) : 0; const to = toRaw && toRaw.trim() !== '' ? Number(toRaw) : 0;
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to < 0 || (from && to && from > to)) fail(400, 'invalid_time_range');
  if (from) { where.push('t.created_at>=?'); args.push(from); }
  if (to) { where.push('t.created_at<=?'); args.push(to); }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = Number((await first(db, 'SELECT COUNT(*) AS c FROM mt_tenants t ' + whereSql, ...args))?.c || 0);
  if (exportAll && total > 10000) fail(413, 'export_too_large', { total, limit: 10000 });
  const rows = await all(db, 'SELECT t.*, p.name AS plan_name, (SELECT COUNT(*) FROM mt_tenant_users u WHERE u.tenant_id=t.id AND u.deleted_at IS NULL) AS user_count, (SELECT COUNT(*) FROM mt_records r WHERE r.scope=\'tenant\' AND r.tenant_id=t.id AND r.resource=\'articles\' AND r.deleted_at IS NULL) AS article_count FROM mt_tenants t LEFT JOIN mt_plans p ON p.id=t.plan_id ' + whereSql + ' ORDER BY t.created_at DESC LIMIT ? OFFSET ?', ...args, pageSize, offset);
  return { tenants: rows.map(serializeTenant), rows: rows.map(serializeTenant), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

async function handlePlatformTenants(request, env, db, seg, method, url) {
  const auth = await requireAuth(db, request, env);
  requirePlatform(auth);
  if (seg[2] === 'export' && method === 'GET') {
    requirePerm(auth, 'platform.tenants.export');
    const reason = str(url.searchParams.get('reason'), 300); if (!reason) fail(400, 'reason_required');
    const data = await listTenants(db, url, auth, url.searchParams.get('trash') === '1', true);
    const rows = data.rows.map((t) => ({ 租户ID: t.id, 名称: t.name, 联系人: t.contactName, 邮箱: t.contactEmail, 套餐: t.planName, 状态: t.status, 到期时间: t.expiresAt ? new Date(t.expiresAt).toISOString() : '', 创建时间: new Date(t.createdAt).toISOString() }));
    await audit(db, auth, 'tenant.export', 'tenant', '', '租户列表导出', reason, null, { count: rows.length }, { ipHash: await ipHash(request, env) });
    return textResponse(request, 'GET', '\ufeff' + csv(rows, ['租户ID', '名称', '联系人', '邮箱', '套餐', '状态', '到期时间', '创建时间']), 'text/csv; charset=utf-8', 'tenants.csv');
  }
  if (seg[2] === 'plans') return handlePlatformPlans(request, env, db, seg.slice(3), method, url, auth);
  if (seg[2] === 'admins') return handlePlatformAdmins(request, env, db, seg.slice(3), method, url, auth);
  if (seg[2] === 'announcements') return handleAnnouncements(request, env, db, seg.slice(3), method, url, auth, 'platform');
  if (!seg[2]) {
    if (method === 'GET') {
      requirePerm(auth, 'platform.tenants.view');
      return respond(request, 'GET', Object.assign({ ok: true }, await listTenants(db, url, auth, false)));
    }
    if (method === 'POST') {
      requirePerm(auth, 'platform.tenants.create');
      if (!auth.isSuper) fail(403, 'super_admin_required');
      const body = await readJson(request); const out = await createTenant(db, body, auth, request, env);
      return respond(request, 'POST', { ok: true, tenantId: out.tenantId, adminEmail: out.adminEmail, adminPassword: out.adminPassword, adminUserId: out.adminUserId, initialPassword: out.adminPassword });
    }
    fail(405, 'method_not_allowed');
  }
  const id = seg[2];
  const tenant = await first(db, 'SELECT *, (SELECT name FROM mt_plans WHERE id=mt_tenants.plan_id) AS plan_name FROM mt_tenants WHERE id=?', id);
  if (!tenant) fail(404, 'tenant_not_found');
  if (!seg[3] && method === 'GET') {
    requirePerm(auth, 'platform.tenants.view');
    const admins = await all(db, `SELECT DISTINCT u.id, u.nickname, u.email, u.status, u.last_login_at, r.name AS role_name
      FROM mt_tenant_users u
      LEFT JOIN mt_roles r ON r.id=u.role_id AND r.scope='tenant' AND r.tenant_id=u.tenant_id
      WHERE u.tenant_id=? AND u.deleted_at IS NULL AND (
        u.role_id IN (SELECT id FROM mt_roles WHERE tenant_id=? AND role_key='tenant_admin' AND status='active')
        OR EXISTS (SELECT 1 FROM mt_tenant_user_roles ur JOIN mt_roles rr ON rr.id=ur.role_id WHERE ur.user_id=u.id AND rr.scope='tenant' AND rr.tenant_id=? AND rr.role_key='tenant_admin' AND rr.status='active')
        OR EXISTS (SELECT 1 FROM mt_temp_grants g JOIN mt_roles gr ON gr.id=g.role_id WHERE g.tenant_id=? AND g.user_id=u.id AND g.revoked_at IS NULL AND g.expires_at>? AND gr.scope='tenant' AND gr.tenant_id=? AND gr.role_key='tenant_admin' AND gr.status='active')
      )`, id, id, id, id, now(), id);
    const logs = await all(db, "SELECT id, actor_name, action, object_label, reason, created_at FROM mt_audit_logs WHERE tenant_id=? ORDER BY created_at DESC LIMIT 20", id);
    const settings = await all(db, 'SELECT key, value_json, updated_at FROM mt_settings WHERE scope=? AND tenant_id=?', 'tenant', id);
    const sensitiveSettingKeys = new Set(['integrations', 'service', 'security']);
    const visibleSettings = auth.isSuper ? settings : settings.filter((s) => !sensitiveSettingKeys.has(String(s.key || '').toLowerCase()));
    const plan = tenant.plan_id ? await first(db, 'SELECT * FROM mt_plans WHERE id=?', tenant.plan_id) : null;
    return respond(request, 'GET', { ok: true, tenant: serializeTenant(tenant), plan: plan ? serializePlan(plan) : null, admins: admins.map((a) => ({ id: a.id, nickname: a.nickname, email: a.email, status: a.status, roleName: a.role_name, lastLoginAt: a.last_login_at })), logs, settings: visibleSettings.map((s) => ({ key: s.key, value: safeJson(s.value_json, {}), updatedAt: s.updated_at })), settingsFiltered: !auth.isSuper });
  }
  if (!seg[3] && method === 'PATCH') {
    requirePerm(auth, 'platform.tenants.edit');
    if (['trashed', 'destroyed'].includes(tenant.status)) fail(409, 'tenant_trashed');
    const body = await readJson(request); const before = serializeTenant(tenant);
    ensureStringFields(body, ['name', 'domain', 'contactEmail', 'contactName', 'contactPhone', 'reason']);
    const name = body.name !== undefined ? str(body.name, 80) : tenant.name; if (!name) fail(400, 'name_required');
    const domain = body.domain !== undefined ? str(body.domain, 200).toLowerCase() : tenant.domain;
    if (body.domain !== undefined && domain && !/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) fail(400, 'invalid_domain');
    if (domain && domain !== tenant.domain && await first(db, 'SELECT id FROM mt_tenants WHERE lower(domain)=? AND id<>?', domain, id)) fail(409, 'domain_exists');
    const contactEmail = body.contactEmail !== undefined ? str(body.contactEmail, 200).toLowerCase() : tenant.contact_email;
    if (body.contactEmail !== undefined && contactEmail && !validAdminEmail(contactEmail)) fail(400, 'invalid_email');
    let nextQuotas = tenant.quotas_json;
    if (body.quotas !== undefined) nextQuotas = JSON.stringify(sanitizeQuotas(body.quotas));
    let tenantEditUpd;
    try {
      const tenantEditTs = Math.max(now(), Number(tenant.updated_at || 0) + 1);
      tenantEditUpd = await run(db, 'UPDATE mt_tenants SET name=?, contact_name=?, contact_email=?, contact_phone=?, domain=?, quotas_json=?, updated_at=? WHERE id=? AND status=? AND updated_at=?', name, body.contactName !== undefined ? str(body.contactName, 80) : tenant.contact_name, contactEmail, body.contactPhone !== undefined ? str(body.contactPhone, 40) : tenant.contact_phone, domain, nextQuotas, tenantEditTs, id, tenant.status, tenant.updated_at);
    } catch (e) {
      if (/unique|constraint/i.test(String(e && e.message ? e.message : e))) fail(409, 'domain_exists');
      throw e;
    }
    if (!tenantEditUpd || !tenantEditUpd.meta || Number(tenantEditUpd.meta.changes) !== 1) fail(409, 'tenant_changed');
    const after = await first(db, 'SELECT * FROM mt_tenants WHERE id=?', id);
    await audit(db, auth, 'tenant.edit', 'tenant', id, name, str(body.reason, 300), before, serializeTenant(after), { ipHash: await ipHash(request, env) });
    return respond(request, 'PATCH', { ok: true, tenant: serializeTenant(after) });
  }
  if (seg[3] === 'actions' && method === 'POST') {
    const body = await readJson(request); const action = str(body.action, 40); const reason = requireReason(body);
    if (['renew', 'upgrade', 'reset_admin_password'].includes(action) && ['trashed', 'destroyed'].includes(tenant.status)) fail(409, 'tenant_trashed');
    const ip = await ipHash(request, env);
    const tenantActionTs = Math.max(now(), Number(tenant.updated_at || 0) + 1);
    if (action === 'suspend' || action === 'enable') {
      requirePerm(auth, 'platform.tenants.status');
      if (['trashed', 'destroyed'].includes(tenant.status)) fail(409, 'tenant_trashed');
      if (action === 'enable' && tenant.status === 'expired') fail(409, 'tenant_expired');
      if (action === 'enable' && tenant.status === 'trial') fail(409, 'tenant_trial');
      if (action === 'enable' && tenant.expires_at && Number(tenant.expires_at) <= now()) fail(409, 'tenant_expired');
      const next = action === 'suspend' ? 'suspended' : 'active';
      if (tenant.status !== next) {
        const statusUpd = await run(db, 'UPDATE mt_tenants SET status=?, updated_at=? WHERE id=? AND status=?', next, tenantActionTs, id, tenant.status);
        if (!statusUpd || !statusUpd.meta || Number(statusUpd.meta.changes) !== 1) fail(409, 'tenant_state_changed');
      }
      if (next === 'suspended') {
        await run(db, 'UPDATE mt_sessions SET revoked_at=? WHERE user_type=? AND user_id IN (SELECT id FROM mt_tenant_users WHERE tenant_id=?) AND revoked_at IS NULL', tenantActionTs, 'tenant', id);
        await run(db, "UPDATE mt_sessions SET revoked_at=? WHERE user_type='platform' AND support_mode=1 AND support_tenant_id=? AND revoked_at IS NULL", tenantActionTs, id);
        await run(db, 'UPDATE public_sessions SET revoked_at=? WHERE tenant_id=? AND revoked_at IS NULL', tenantActionTs, id);
        await run(db, 'UPDATE public_password_resets SET used_at=? WHERE tenant_id=? AND used_at IS NULL', tenantActionTs, id);
        await run(db, "UPDATE mt_password_resets SET used_at=? WHERE scope='tenant' AND used_at IS NULL AND user_id IN (SELECT id FROM mt_tenant_users WHERE tenant_id=?)", tenantActionTs, id);
      }
      await audit(db, auth, 'tenant.' + action, 'tenant', id, tenant.name, reason, { status: tenant.status }, { status: next }, { ipHash: ip });
      await queueNotification(db, { scope: 'platform', tenantId: id, type: 'tenant_status', title: '租户状态变更', body: tenant.name + '：' + (action === 'suspend' ? '已停用' : '已启用') + '，原因：' + reason });
      return respond(request, 'POST', { ok: true, status: next });
    }
    if (action === 'trash') {
      if (!auth.isSuper) fail(403, 'super_admin_required');
      requirePerm(auth, 'platform.tenants.trash');
      if (tenant.status === 'destroyed') fail(409, 'tenant_destroyed');
      if (tenant.status === 'trashed') fail(409, 'tenant_already_trashed');
      const trashSettings = safeJson(tenant.settings_json, {});
      trashSettings.__status_before_trash = tenant.status;
      const trashTs = tenantActionTs;
      const trashUpd = await run(db, 'UPDATE mt_tenants SET status=?, deleted_at=?, settings_json=?, updated_at=? WHERE id=? AND status=?', 'trashed', trashTs, JSON.stringify(trashSettings), trashTs, id, tenant.status);
      if (!trashUpd || !trashUpd.meta || Number(trashUpd.meta.changes) !== 1) fail(409, 'tenant_state_changed');
      await run(db, 'UPDATE mt_sessions SET revoked_at=? WHERE user_type=? AND user_id IN (SELECT id FROM mt_tenant_users WHERE tenant_id=?) AND revoked_at IS NULL', tenantActionTs, 'tenant', id);
      await run(db, "UPDATE mt_sessions SET revoked_at=? WHERE user_type='platform' AND support_mode=1 AND support_tenant_id=? AND revoked_at IS NULL", tenantActionTs, id);
      await run(db, 'UPDATE public_sessions SET revoked_at=? WHERE tenant_id=? AND revoked_at IS NULL', tenantActionTs, id);
      await run(db, 'UPDATE public_password_resets SET used_at=? WHERE tenant_id=? AND used_at IS NULL', tenantActionTs, id);
      await run(db, "UPDATE mt_password_resets SET used_at=? WHERE scope='tenant' AND used_at IS NULL AND user_id IN (SELECT id FROM mt_tenant_users WHERE tenant_id=?)", tenantActionTs, id);
      await audit(db, auth, 'tenant.trash', 'tenant', id, tenant.name, reason, { status: tenant.status }, { status: 'trashed' }, { ipHash: ip });
      return respond(request, 'POST', { ok: true, status: 'trashed', retainUntil: now() + 30 * 86400000 });
    }
    if (action === 'restore') {
      if (!auth.isSuper) fail(403, 'super_admin_required');
      requirePerm(auth, 'platform.tenants.trash');
      if (tenant.status !== 'trashed') fail(409, 'tenant_not_trashed');
      const restoreSettings = safeJson(tenant.settings_json, {});
      const prevStatus = str(restoreSettings.__status_before_trash, 20);
      delete restoreSettings.__status_before_trash;
      let restoredStatus = 'active';
      if (tenant.expires_at && Number(tenant.expires_at) <= now()) restoredStatus = 'expired';
      else if (prevStatus === 'suspended') restoredStatus = 'suspended';
      else if (prevStatus === 'trial') restoredStatus = 'trial';
      const restoreUpd = await run(db, 'UPDATE mt_tenants SET status=?, deleted_at=NULL, settings_json=?, updated_at=? WHERE id=? AND status=?', restoredStatus, JSON.stringify(restoreSettings), tenantActionTs, id, 'trashed');
      if (!restoreUpd || !restoreUpd.meta || Number(restoreUpd.meta.changes) !== 1) fail(409, 'tenant_not_trashed');
      await audit(db, auth, 'tenant.restore', 'tenant', id, tenant.name, reason, { status: 'trashed' }, { status: restoredStatus }, { ipHash: ip });
      return respond(request, 'POST', { ok: true, status: restoredStatus });
    }
    if (action === 'destroy') {
      if (!auth.isSuper) fail(403, 'super_admin_required');
      requirePerm(auth, 'platform.tenants.destroy');
      if (str(body.confirmName, 100) !== tenant.name) fail(400, 'confirm_name_mismatch');
      // 所有关联数据在同一个 D1 batch 中清理，避免中途失败留下半销毁租户。
      await ensureNotificationReads(db);
      const destroyStmts = [db.prepare('DELETE FROM mt_tenant_user_roles WHERE user_id IN (SELECT id FROM mt_tenant_users WHERE tenant_id=?)').bind(id)];
      for (const table of ['mt_temp_grants', 'mt_invites', 'mt_user_tag_links', 'mt_user_tags', 'mt_levels', 'mt_blacklists', 'mt_realname_requests', 'mt_appeals', 'mt_tenant_menus', 'mt_records', 'mt_notifications', 'mt_notification_reads', 'mt_support_grants', 'mt_announcements', 'mt_settings', 'public_sessions', 'public_password_resets', 'public_auth_deliveries', 'public_account_names']) {
        destroyStmts.push(db.prepare('DELETE FROM ' + table + ' WHERE tenant_id=?').bind(id));
      }
      destroyStmts.push(db.prepare("DELETE FROM mt_password_resets WHERE scope='tenant' AND user_id IN (SELECT id FROM mt_tenant_users WHERE tenant_id=?)").bind(id));
      destroyStmts.push(db.prepare('DELETE FROM mt_sessions WHERE user_type=? AND user_id IN (SELECT id FROM mt_tenant_users WHERE tenant_id=?)').bind('tenant', id));
      destroyStmts.push(db.prepare("DELETE FROM mt_sessions WHERE user_type='platform' AND support_mode=1 AND support_tenant_id=?").bind(id));
      destroyStmts.push(db.prepare('DELETE FROM mt_role_permissions WHERE role_id IN (SELECT id FROM mt_roles WHERE tenant_id=?)').bind(id));
      destroyStmts.push(db.prepare('DELETE FROM mt_tenant_users WHERE tenant_id=?').bind(id));
      destroyStmts.push(db.prepare('DELETE FROM mt_roles WHERE tenant_id=?').bind(id));
      destroyStmts.push(db.prepare('DELETE FROM mt_tenants WHERE id=?').bind(id));
      await db.batch(destroyStmts);
      await audit(db, auth, 'tenant.destroy', 'tenant', id, tenant.name, reason, { id: tenant.id, name: tenant.name }, null, { ipHash: ip, tenantId: id });
      return respond(request, 'POST', { ok: true, destroyed: true });
    }
    if (action === 'renew' || action === 'upgrade') {
      requirePerm(auth, 'platform.tenants.renew');
      if (body.planId !== undefined && body.planId !== null && body.planId !== '' && typeof body.planId !== 'string') fail(400, 'invalid_option', { fields: ['planId'] });
      let months = 1;
      if (body.months !== undefined && body.months !== null && body.months !== '') {
        if (typeof body.months === 'boolean' || !Number.isFinite(Number(body.months))) fail(400, 'invalid_number', { fields: ['months'] });
        months = Math.max(1, Math.min(120, Math.floor(Number(body.months))));
      }
      const plan = body.planId ? await first(db, 'SELECT * FROM mt_plans WHERE id=?', body.planId) : await first(db, 'SELECT * FROM mt_plans WHERE id=?', tenant.plan_id);
      if (!plan || plan.status !== 'active') fail(400, 'plan_unavailable');
      const addMs = months * 30 * 86400000;
      const nextStatus = tenant.status === 'suspended' ? 'suspended' : 'active';
      const renewUpd = await run(db, 'UPDATE mt_tenants SET plan_id=?, status=?, expires_at=MAX(?, COALESCE(expires_at,0))+?, quotas_json=?, updated_at=? WHERE id=? AND status=?', plan.id, nextStatus, tenantActionTs, addMs, JSON.stringify(safeJson(plan.quotas_json, {})), tenantActionTs, id, tenant.status);
      if (!renewUpd || !renewUpd.meta || Number(renewUpd.meta.changes) !== 1) fail(409, 'tenant_state_changed');
      const renewed = await first(db, 'SELECT expires_at FROM mt_tenants WHERE id=?', id);
      const expires = Number(renewed && renewed.expires_at) || (Math.max(now(), Number(tenant.expires_at) || 0) + addMs);
      await audit(db, auth, 'tenant.' + action, 'tenant', id, tenant.name, reason, { planId: tenant.plan_id, expiresAt: tenant.expires_at }, { planId: plan.id, expiresAt: expires }, { ipHash: ip });
      await queueNotification(db, { scope: 'platform', tenantId: id, email: tenant.contact_email, channel: 'email', type: 'tenant_renew', title: '套餐已更新', body: tenant.name + ' 套餐变更为 ' + plan.name + '，到期时间：' + new Date(expires).toISOString() });
      return respond(request, 'POST', { ok: true, planId: plan.id, expiresAt: expires });
    }
    if (action === 'reset_admin_password') {
      requirePerm(auth, 'platform.tenants.reset_password');
      const admin = await first(db, "SELECT u.* FROM mt_tenant_users u WHERE u.tenant_id=? AND u.deleted_at IS NULL AND (u.role_id IN (SELECT id FROM mt_roles WHERE scope='tenant' AND tenant_id=u.tenant_id AND role_key='tenant_admin') OR EXISTS (SELECT 1 FROM mt_tenant_user_roles ur JOIN mt_roles rr ON rr.id=ur.role_id AND rr.scope='tenant' AND rr.tenant_id=u.tenant_id WHERE ur.user_id=u.id AND rr.role_key='tenant_admin')) ORDER BY CASE WHEN u.status='active' THEN 0 ELSE 1 END, u.created_at ASC LIMIT 1", id);
      if (!admin || admin.status !== 'active') fail(404, 'tenant_admin_not_found');
      const pwd = strongPassword();
      const adminPwd = await hashPassword(pwd);
      const adminPwdTs = Math.max(now(), Number(admin.updated_at || 0) + 1);
      const adminPwdUpd = await run(db, 'UPDATE mt_tenant_users SET password_hash=?, must_change_password=1, updated_at=? WHERE id=? AND tenant_id=? AND deleted_at IS NULL AND status=?', adminPwd, adminPwdTs, admin.id, id, 'active');
      if (!adminPwdUpd || !adminPwdUpd.meta || Number(adminPwdUpd.meta.changes) !== 1) fail(409, 'tenant_admin_state_changed');
      await revokeSessions(db, 'tenant', admin.id, adminPwdTs);
      await invalidatePublicPasswordResets(db, id, admin.id);
      await queueNotification(db, { scope: 'tenant', tenantId: id, userId: admin.id, email: admin.email, channel: 'email', type: 'password_reset', title: '管理员密码已重置', body: '您的租户管理员密码已被平台重置，首次登录必须修改密码' });
      await audit(db, auth, 'tenant.reset_admin_password', 'tenant_user', admin.id, admin.nickname, reason, null, { userId: admin.id }, { ipHash: ip });
      return respond(request, 'POST', { ok: true, temporaryPassword: pwd, adminEmail: admin.email });
    }
    if (action === 'enter') {
      requirePerm(auth, 'platform.tenants.enter');
      if (isTenantBlocked(tenant)) fail(409, 'tenant_unavailable');
      const actorRole = await first(db, 'SELECT role_key FROM mt_roles WHERE id=?', (auth.user && auth.user.role_id) || '');
      let full = !!(actorRole && actorRole.role_key === 'super_admin');
      if (!full) {
        const grant = await first(db, 'SELECT id FROM mt_support_grants WHERE tenant_id=? AND platform_user_id=? AND revoked_at IS NULL AND expires_at>?', id, auth.userId, now());
        full = !!grant;
      }
      await run(db, "UPDATE mt_sessions SET revoked_at=? WHERE user_type='platform' AND support_mode=1 AND support_tenant_id=? AND user_id=? AND revoked_at IS NULL", now(), id, auth.userId);
      const supportToken = await issueSession(db, { userType: 'platform', userId: auth.userId, tenantId: '', supportMode: true, supportTenantId: id, supportLimited: !full, request, env });
      await audit(db, auth, 'tenant.support_enter', 'tenant', id, tenant.name, reason, null, { supportLimited: !full }, { ipHash: ip, tenantId: id, scope: 'platform' });
      if (!full) {
        // 未授权支持模式：为租户管理员生成一条授权请求通知（租户可在消息/公告中看到），平台仅可查看系统配置
        await queueNotification(db, { scope: 'tenant', tenantId: id, type: 'support_request', title: '平台支持模式访问', body: '平台管理员申请进入租户后台排查问题，原因：' + reason });
      }
      return respond(request, 'POST', { ok: true, token: supportToken, supportMode: true, supportLimited: !full, tenantId: id });
    }
    fail(400, 'unknown_action');
  }
  if (!seg[3] && method === 'DELETE') {
    // deletion is explicit via trash/destroy actions
    fail(405, 'use_actions');
  }
  fail(404, 'not_found');
}

async function planHasPendingOrders(db, planId) {
  const pendingOrders = await all(db, "SELECT data_json FROM mt_records WHERE resource='orders' AND status='pending'");
  for (const orow of pendingOrders) {
    let od = {}; try { od = JSON.parse(orow.data_json) || {}; } catch (e) { od = {}; }
    if (String(od.planId || '') === planId) return true;
  }
  return false;
}
async function handlePlatformPlans(request, env, db, seg, method, url, auth) {
  requirePlatform(auth);
  if (!seg.length) {
    if (method === 'GET') {
      requirePerm(auth, 'platform.plans.view');
      const rows = await all(db, 'SELECT p.*, (SELECT COUNT(*) FROM mt_tenants t WHERE t.plan_id=p.id AND t.status NOT IN (\'trashed\',\'destroyed\')) AS tenant_count FROM mt_plans p ORDER BY p.created_at ASC');
      return respond(request, 'GET', { ok: true, plans: rows.map(serializePlan) });
    }
    if (method === 'POST') {
      requirePerm(auth, 'platform.plans.create');
      const body = await readJson(request); ensureStringFields(body, ['id', 'name', 'versionKey', 'description', 'reason']); const name = str(body.name, 80); if (!name) fail(400, 'name_required');
      const id = body.id ? str(body.id, 80) : 'plan_' + randomToken(5).toLowerCase();
      if (body.id && !/^[a-z0-9][a-z0-9_-]{1,79}$/.test(id)) fail(400, 'invalid_plan_id');
      if (await first(db, 'SELECT id FROM mt_plans WHERE id=?', id)) fail(409, 'plan_exists');
      const ts = now();
      if (body.features !== undefined && !Array.isArray(body.features)) fail(400, 'invalid_option', { fields: ['features'] });
      if (body.benefits !== undefined && !Array.isArray(body.benefits)) fail(400, 'invalid_option', { fields: ['benefits'] });
      if (body.isDefaultTrial !== undefined && typeof body.isDefaultTrial !== 'boolean') fail(400, 'invalid_option', { fields: ['isDefaultTrial'] });
      for (const nf of ['priceMonthCents', 'priceYearCents', 'trialDays']) {
        if (body[nf] !== undefined && (body[nf] === null || body[nf] === '' || typeof body[nf] === 'boolean' || !Number.isFinite(Number(body[nf])))) fail(400, 'invalid_number', { fields: [nf] });
      }
      const planStatus = body.status !== undefined ? str(body.status, 20) : 'active';
      if (!['active', 'inactive'].includes(planStatus)) fail(400, 'status_invalid');
      const trialDays = Math.max(0, Math.min(3650, int(body.trialDays, 3)));
      const makeDefault = bool(body.isDefaultTrial);
      if (makeDefault && planStatus !== 'active') fail(400, 'default_plan_must_be_active');
      const createQuotas = sanitizeQuotas(body.quotas !== undefined ? body.quotas : {}) || {};
      const createPlanStmt = db.prepare('INSERT INTO mt_plans (id, name, version_key, description, price_month_cents, price_year_cents, features_json, quotas_json, benefits_json, trial_days, is_default_trial, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(
        id, name, str(body.versionKey, 40), str(body.description, 500), Math.max(0, int(body.priceMonthCents, 0)), Math.max(0, int(body.priceYearCents, 0)), planListJson(Array.isArray(body.features) ? body.features : safeJson(body.features, []), 'features'), JSON.stringify(createQuotas), planListJson(body.benefits === undefined ? [] : body.benefits, 'benefits'), trialDays, bool(body.isDefaultTrial) ? 1 : 0, planStatus, ts, ts);
      try {
        if (makeDefault) await db.batch([createPlanStmt, db.prepare('UPDATE mt_plans SET is_default_trial=0 WHERE id<>?').bind(id)]);
        else await run(db, 'INSERT INTO mt_plans (id, name, version_key, description, price_month_cents, price_year_cents, features_json, quotas_json, benefits_json, trial_days, is_default_trial, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          id, name, str(body.versionKey, 40), str(body.description, 500), Math.max(0, int(body.priceMonthCents, 0)), Math.max(0, int(body.priceYearCents, 0)), planListJson(Array.isArray(body.features) ? body.features : safeJson(body.features, []), 'features'), JSON.stringify(createQuotas), planListJson(body.benefits === undefined ? [] : body.benefits, 'benefits'), trialDays, 0, planStatus, ts, ts);
      } catch (e) {
        if (/unique|constraint/i.test(String(e && e.message ? e.message : e))) fail(409, 'plan_exists');
        throw e;
      }
      await audit(db, auth, 'plan.create', 'plan', id, name, str(body.reason, 300), null, { id, name }, { ipHash: await ipHash(request, env) });
      return respond(request, 'POST', { ok: true, plan: serializePlan(await first(db, 'SELECT * FROM mt_plans WHERE id=?', id)) });
    }
    fail(405, 'method_not_allowed');
  }
  const id = seg[0]; const plan = await first(db, 'SELECT * FROM mt_plans WHERE id=?', id); if (!plan) fail(404, 'plan_not_found');
  if (seg[1] === 'actions' && method === 'POST') {
    const body = await readJson(request); const action = str(body.action, 30); const reason = requireReason(body);
    if (action === 'default') {
      requirePerm(auth, 'platform.plans.default');
      if (plan.status !== 'active') fail(400, 'default_plan_must_be_active');
      const defaultTs = Math.max(now(), Number(plan.updated_at || 0) + 1);
      const defaultBatch = await db.batch([
        db.prepare('UPDATE mt_plans SET is_default_trial=1, updated_at=? WHERE id=? AND status=? AND updated_at=?').bind(defaultTs, id, 'active', plan.updated_at),
        db.prepare('UPDATE mt_plans SET is_default_trial=0 WHERE id<>? AND EXISTS (SELECT 1 FROM mt_plans WHERE id=? AND is_default_trial=1 AND updated_at=?)').bind(id, id, defaultTs)
      ]);
      if (!defaultBatch || !defaultBatch[0] || !defaultBatch[0].meta || Number(defaultBatch[0].meta.changes) !== 1) fail(409, 'plan_state_changed');
      const defaultNow = await first(db, 'SELECT is_default_trial, updated_at FROM mt_plans WHERE id=?', id);
      if (!defaultNow || !Number(defaultNow.is_default_trial) || Number(defaultNow.updated_at) !== defaultTs) fail(409, 'plan_state_changed');
    } else if (action === 'toggle') {
      requirePerm(auth, 'platform.plans.toggle');
      if (plan.status === 'active') {
        const pendingOrders = await all(db, "SELECT id, data_json FROM mt_records WHERE resource='orders' AND status='pending'");
        const pending = pendingOrders.find(function (orow) {
          let od = {}; try { od = JSON.parse(orow.data_json) || {}; } catch (e) { od = {}; }
          return String(od.planId || '') === id;
        });
        if (pending) fail(409, 'pending_orders_exist');
        if (Number(plan.is_default_trial)) {
          const otherDefault = await first(db, "SELECT id FROM mt_plans WHERE id<>? AND is_default_trial=1 AND status='active'", id);
          if (!otherDefault) fail(409, 'default_plan_required');
        }
      }
      const planToggleTs = Math.max(now(), Number(plan.updated_at || 0) + 1);
      const nextPlanStatus = plan.status === 'active' ? 'inactive' : 'active';
      const planToggleUpd = await run(db, 'UPDATE mt_plans SET status=?, updated_at=? WHERE id=? AND status=? AND updated_at=?', nextPlanStatus, planToggleTs, id, plan.status, plan.updated_at);
      if (!planToggleUpd || !planToggleUpd.meta || Number(planToggleUpd.meta.changes) !== 1) fail(409, 'plan_state_changed');
    } else fail(400, 'unknown_action');
    await audit(db, auth, 'plan.' + action, 'plan', id, plan.name, reason, { status: plan.status }, { status: (await first(db, 'SELECT status FROM mt_plans WHERE id=?', id)).status }, { ipHash: await ipHash(request, env) });
    return respond(request, 'POST', { ok: true, plan: serializePlan(await first(db, 'SELECT * FROM mt_plans WHERE id=?', id)) });
  }
  if (method === 'PATCH') {
    requirePerm(auth, 'platform.plans.edit');
    const body = await readJson(request); const before = serializePlan(plan);
    ensureStringFields(body, ['name', 'versionKey', 'description', 'status', 'reason']);
    const name = body.name !== undefined ? str(body.name, 80) : plan.name; if (!name) fail(400, 'name_required');
    if (body.status !== undefined && !['active', 'inactive'].includes(body.status)) fail(400, 'status_invalid');
    if (body.features !== undefined && !Array.isArray(body.features)) fail(400, 'invalid_option', { fields: ['features'] });
    if (body.benefits !== undefined && !Array.isArray(body.benefits)) fail(400, 'invalid_option', { fields: ['benefits'] });
    if (body.isDefaultTrial !== undefined && typeof body.isDefaultTrial !== 'boolean') fail(400, 'invalid_option', { fields: ['isDefaultTrial'] });
    for (const nf of ['priceMonthCents', 'priceYearCents', 'trialDays']) {
      if (body[nf] !== undefined && (body[nf] === null || body[nf] === '' || typeof body[nf] === 'boolean' || !Number.isFinite(Number(body[nf])))) fail(400, 'invalid_number', { fields: [nf] });
    }
    const isDefault = body.isDefaultTrial !== undefined ? (bool(body.isDefaultTrial) ? 1 : 0) : plan.is_default_trial;
    const nextStatus = body.status !== undefined ? body.status : plan.status;
    if (plan.status === 'active' && nextStatus === 'inactive' && await planHasPendingOrders(db, id)) fail(409, 'pending_orders_exist');
    if (isDefault && nextStatus !== 'active') fail(400, 'default_plan_must_be_active');
    const wasDefault = !!Number(plan.is_default_trial);
    if (wasDefault && (!isDefault || nextStatus !== 'active')) {
      const otherDefault = await first(db, "SELECT id FROM mt_plans WHERE id<>? AND is_default_trial=1 AND status='active'", id);
      if (!otherDefault) fail(409, 'default_plan_required');
    }
    const nextFeatures = body.features !== undefined ? planListJson(Array.isArray(body.features) ? body.features : safeJson(body.features, []), 'features') : plan.features_json;
    const nextQuotas = body.quotas !== undefined ? JSON.stringify(sanitizeQuotas(body.quotas)) : plan.quotas_json;
    const nextBenefits = body.benefits !== undefined ? planListJson(body.benefits, 'benefits') : plan.benefits_json;
    const nextTrialDays = body.trialDays !== undefined ? Math.max(0, Math.min(3650, int(body.trialDays, plan.trial_days))) : plan.trial_days;
    const planTs = Math.max(now(), Number(plan.updated_at || 0) + 1);
    const planStmts = [db.prepare('UPDATE mt_plans SET name=?, version_key=?, description=?, price_month_cents=?, price_year_cents=?, features_json=?, quotas_json=?, benefits_json=?, trial_days=?, is_default_trial=?, status=?, updated_at=? WHERE id=? AND updated_at=?').bind(
      name, body.versionKey !== undefined ? str(body.versionKey, 40) : plan.version_key, body.description !== undefined ? str(body.description, 500) : plan.description,
      body.priceMonthCents !== undefined ? Math.max(0, int(body.priceMonthCents, 0)) : plan.price_month_cents, body.priceYearCents !== undefined ? Math.max(0, int(body.priceYearCents, 0)) : plan.price_year_cents,
      nextFeatures, nextQuotas, nextBenefits, nextTrialDays, isDefault, nextStatus, planTs, id, plan.updated_at)];
    if (isDefault) planStmts.push(db.prepare('UPDATE mt_plans SET is_default_trial=0 WHERE id<>? AND EXISTS (SELECT 1 FROM mt_plans WHERE id=? AND updated_at=? AND is_default_trial=1)').bind(id, id, planTs));
    const planBatch = await db.batch(planStmts);
    const planAfter = await first(db, 'SELECT updated_at, is_default_trial FROM mt_plans WHERE id=?', id);
    if (!planBatch || !planBatch[0] || !planBatch[0].meta || Number(planBatch[0].meta.changes) !== 1 || !planAfter || Number(planAfter.updated_at) !== planTs) fail(409, 'plan_changed');
    await audit(db, auth, 'plan.edit', 'plan', id, name, str(body.reason, 300), before, serializePlan(await first(db, 'SELECT * FROM mt_plans WHERE id=?', id)), { ipHash: await ipHash(request, env) });
    return respond(request, 'PATCH', { ok: true, plan: serializePlan(await first(db, 'SELECT * FROM mt_plans WHERE id=?', id)) });
  }
  if (method === 'DELETE') {
    requirePerm(auth, 'platform.plans.edit');
    const planDelBody = await readJson(request).catch(() => ({}));
    const planDelReason = requireReason(planDelBody);
    if (await planHasPendingOrders(db, id)) fail(409, 'pending_orders_exist');
    if (Number(plan.is_default_trial)) {
      const otherDefault = await first(db, "SELECT id FROM mt_plans WHERE id<>? AND is_default_trial=1 AND status='active'", id);
      if (!otherDefault) fail(409, 'default_plan_required');
    }
    const used = await first(db, 'SELECT id FROM mt_tenants WHERE plan_id=? LIMIT 1', id); if (used) fail(409, 'plan_in_use');
    const planDel = await run(db, "DELETE FROM mt_plans WHERE id=? AND NOT EXISTS (SELECT 1 FROM mt_tenants WHERE plan_id=?) AND (?=0 OR EXISTS (SELECT 1 FROM mt_plans p WHERE p.id<>? AND p.is_default_trial=1 AND p.status='active'))", id, id, Number(plan.is_default_trial) ? 1 : 0, id);
    if (!planDel || !planDel.meta || Number(planDel.meta.changes) !== 1) {
      const stillUsed = await first(db, 'SELECT id FROM mt_tenants WHERE plan_id=? LIMIT 1', id);
      if (stillUsed) fail(409, 'plan_in_use');
      const stillDefault = await first(db, "SELECT id FROM mt_plans WHERE id=? AND is_default_trial=1 AND status='active'", id);
      if (stillDefault) fail(409, 'default_plan_required');
      fail(404, 'plan_not_found');
    }
    await audit(db, auth, 'plan.delete', 'plan', id, plan.name, planDelReason, null, null, { ipHash: await ipHash(request, env) });
    return respond(request, 'DELETE', { ok: true });
  }
  fail(405, 'method_not_allowed');
}

async function handlePlatformAdmins(request, env, db, seg, method, url, auth) {
  requirePlatform(auth);
  if (!seg.length) {
    if (method === 'GET') {
      requirePerm(auth, 'platform.admins.view');
      const rows = await all(db, "SELECT p.*, r.name AS role_name FROM mt_platform_users p LEFT JOIN mt_roles r ON r.id=p.role_id AND r.scope='platform' ORDER BY p.created_at ASC");
      return respond(request, 'GET', { ok: true, admins: rows.map(serializePlatformAdmin) });
    }
    if (method === 'POST') {
      if (!auth.isSuper) fail(403, 'super_admin_required');
      requirePerm(auth, 'platform.admins.create');
      const body = await readJson(request); ensureStringFields(body, ['email', 'name', 'phone', 'roleId', 'reason', 'password']); const email = str(body.email, 200).toLowerCase(); const name = str(body.name, 80);
      if (!email || !name) fail(400, 'name_email_required');
      if (!validAdminEmail(email)) fail(400, 'invalid_email');
      if (await first(db, 'SELECT id FROM mt_platform_users WHERE lower(email)=?', email)) fail(409, 'email_exists');
      const role = await first(db, 'SELECT * FROM mt_roles WHERE id=? AND scope=? AND status=?', str(body.roleId, 80), 'platform', 'active'); if (!role) fail(400, 'role_invalid');
      const pwd = str(body.password, 200) || strongPassword(); const id = uuid(); const ts = now();
      if (body.password) assertPasswordPolicy(pwd, { email, nickname: name, username: name });
      try {
        await run(db, 'INSERT INTO mt_platform_users (id, name, email, phone, password_hash, role_id, status, must_change_password, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, name, email, str(body.phone, 40), await hashPassword(pwd), role.id, 'active', 1, auth.userId, ts, ts);
      } catch (e) {
        if (/unique|constraint/i.test(String(e && e.message ? e.message : e))) fail(409, 'email_exists');
        throw e;
      }
      await audit(db, auth, 'platform_admin.create', 'platform_user', id, name, str(body.reason, 300), null, { email, roleId: role.id }, { ipHash: await ipHash(request, env) });
      await queueNotification(db, { scope: 'platform', userId: id, email, channel: 'email', type: 'admin_created', title: '平台管理员账号已创建', body: '初始密码已生成，请首次登录后修改' });
      return respond(request, 'POST', { ok: true, admin: serializePlatformAdmin(await first(db, "SELECT p.*, r.name AS role_name FROM mt_platform_users p LEFT JOIN mt_roles r ON r.id=p.role_id AND r.scope='platform' WHERE p.id=?", id)), temporaryPassword: pwd });
    }
    fail(405, 'method_not_allowed');
  }
  const id = seg[0]; const row = await first(db, 'SELECT * FROM mt_platform_users WHERE id=?', id); if (!row) fail(404, 'admin_not_found');
  const superCount = Number((await first(db, "SELECT COUNT(*) AS c FROM mt_platform_users p JOIN mt_roles r ON r.id=p.role_id WHERE r.role_key='super_admin' AND p.status='active'"))?.c || 0);
  if (seg[1] === 'actions' && method === 'POST') {
    const targetRole = await first(db, 'SELECT * FROM mt_roles WHERE id=?', row.role_id);
    if (targetRole && targetRole.role_key === 'super_admin' && !auth.isSuper) fail(403, 'super_admin_required');
    const body = await readJson(request); const action = str(body.action, 30); const reason = requireReason(body);
    if (action === 'reset_password') {
      requirePerm(auth, 'platform.admins.reset_password');
      if (targetRole) await assertCanGrantRole(db, auth, targetRole);
      if (id === auth.userId) fail(400, 'cannot_reset_own_password', { message: '请使用修改密码，避免重置自己后当前会话立即失效' });
      const pwd = strongPassword(); const resetTs = Math.max(now(), Number(row.updated_at || 0) + 1);
      const pwdUpd = await run(db, 'UPDATE mt_platform_users SET password_hash=?, must_change_password=1, updated_at=? WHERE id=? AND status=?', await hashPassword(pwd), resetTs, id, 'active');
      if (!pwdUpd || !pwdUpd.meta || Number(pwdUpd.meta.changes) !== 1) fail(409, 'admin_not_active');
      await revokeSessions(db, 'platform', id, resetTs);
      await invalidatePlatformPasswordResets(db, id);
      await audit(db, auth, 'platform_admin.reset_password', 'platform_user', id, row.name, reason, null, { id }, { ipHash: await ipHash(request, env) });
      return respond(request, 'POST', { ok: true, temporaryPassword: pwd });
    }
    if (action === 'toggle') {
      requirePerm(auth, 'platform.admins.toggle');
      if (targetRole) await assertCanGrantRole(db, auth, targetRole);
      const role = await first(db, 'SELECT * FROM mt_roles WHERE id=?', row.role_id);
      const disabling = row.status === 'active';
      if (disabling && id === auth.userId) fail(400, 'cannot_disable_self');
      if (disabling && role && role.role_key === 'super_admin' && superCount <= 1) fail(400, 'cannot_disable_last_super_admin');
      const next = disabling ? 'disabled' : 'active'; const toggleTs = Math.max(now(), Number(row.updated_at || 0) + 1);
      const toggleUpd = (disabling && role && role.role_key === 'super_admin')
        ? await run(db, "UPDATE mt_platform_users SET status=?, updated_at=? WHERE id=? AND status=? AND (SELECT COUNT(*) FROM mt_platform_users p JOIN mt_roles r ON r.id=p.role_id WHERE r.role_key='super_admin' AND p.status='active') > 1", next, toggleTs, id, row.status)
        : await run(db, 'UPDATE mt_platform_users SET status=?, updated_at=? WHERE id=? AND status=?', next, toggleTs, id, row.status);
      if (!toggleUpd || !toggleUpd.meta || Number(toggleUpd.meta.changes) !== 1) fail(409, disabling && role && role.role_key === 'super_admin' ? 'cannot_disable_last_super_admin' : 'admin_state_changed');
      await revokeSessions(db, 'platform', id, toggleTs);
      if (disabling) await invalidatePlatformPasswordResets(db, id);
      await audit(db, auth, 'platform_admin.toggle', 'platform_user', id, row.name, reason, { status: row.status }, { status: next }, { ipHash: await ipHash(request, env) });
      return respond(request, 'POST', { ok: true, status: next });
    }
    if (action === 'force_logout') {
      requirePerm(auth, 'platform.admins.force_logout');
      if (targetRole) await assertCanGrantRole(db, auth, targetRole);
      if (id === auth.userId) fail(400, 'cannot_force_logout_self', { message: '不能强制下线自己，请使用退出登录' });
      await revokeSessions(db, 'platform', id);
      await audit(db, auth, 'platform_admin.force_logout', 'platform_user', id, row.name, reason, null, null, { ipHash: await ipHash(request, env) });
      return respond(request, 'POST', { ok: true });
    }
    fail(400, 'unknown_action');
  }
  if (method === 'PATCH') {
    requirePerm(auth, 'platform.admins.edit');
    const body = await readJson(request); ensureStringFields(body, ['name', 'email', 'phone', 'roleId', 'reason']); const role = body.roleId !== undefined ? await first(db, 'SELECT * FROM mt_roles WHERE id=? AND scope=? AND status=?', str(body.roleId, 80), 'platform', 'active') : null;
    if (body.roleId !== undefined && !role) fail(400, 'role_invalid');
    const currentRole = await first(db, 'SELECT * FROM mt_roles WHERE id=? AND scope=?', row.role_id, 'platform');
    if (currentRole && currentRole.role_key === 'super_admin' && !auth.isSuper) fail(403, 'super_admin_required');
    if (role && (role.role_key === 'super_admin' || (currentRole && currentRole.role_key === 'super_admin')) && !auth.isSuper) fail(403, 'super_admin_required');
    // 非超管编辑其他管理员前必须能“授予”目标当前角色，避免低权限管理员改坏或降级更高权限账号。
    if (currentRole) await assertCanGrantRole(db, auth, currentRole);
    if (role) await assertCanGrantRole(db, auth, role);
    if (role && role.role_key !== 'super_admin' && row.id === auth.userId && (await first(db, 'SELECT role_key FROM mt_roles WHERE id=?', row.role_id))?.role_key === 'super_admin') {
      if (superCount <= 1) fail(400, 'cannot_demote_last_super_admin');
    }
    const nextName = body.name !== undefined ? str(body.name, 80) : row.name;
    if (!nextName) fail(400, 'name_required');
    const nextPhone = body.phone !== undefined ? str(body.phone, 40) : row.phone;
    const nextEmail = body.email !== undefined ? str(body.email, 200).toLowerCase() : row.email;
    if (body.email !== undefined && !validAdminEmail(nextEmail)) fail(400, 'invalid_email');
    if (nextEmail !== row.email && await first(db, 'SELECT id FROM mt_platform_users WHERE lower(email)=? AND id<>?', nextEmail, id)) fail(409, 'email_exists');
    const demotingSuper = !!(role && currentRole && currentRole.role_key === 'super_admin' && role.role_key !== 'super_admin');
    const adminEditTs = Math.max(now(), Number(row.updated_at || 0) + 1);
    let adminEditUpd;
    try {
      if (demotingSuper) {
        adminEditUpd = await run(db, "UPDATE mt_platform_users SET name=?, email=?, phone=?, role_id=?, updated_at=? WHERE id=? AND role_id=? AND updated_at=? AND (SELECT COUNT(*) FROM mt_platform_users p JOIN mt_roles r ON r.id=p.role_id WHERE r.role_key='super_admin' AND p.status='active') > 1", nextName, nextEmail, nextPhone, role.id, adminEditTs, id, row.role_id, row.updated_at);
        if (!adminEditUpd || !adminEditUpd.meta || Number(adminEditUpd.meta.changes) !== 1) fail(400, 'cannot_demote_last_super_admin');
      } else {
        adminEditUpd = await run(db, 'UPDATE mt_platform_users SET name=?, email=?, phone=?, role_id=?, updated_at=? WHERE id=? AND role_id=? AND updated_at=?', nextName, nextEmail, nextPhone, role ? role.id : row.role_id, adminEditTs, id, row.role_id, row.updated_at);
        if (!adminEditUpd || !adminEditUpd.meta || Number(adminEditUpd.meta.changes) !== 1) fail(409, 'admin_role_changed');
      }
    } catch (e) {
      if (e instanceof HttpError) throw e;
      if (/unique|constraint/i.test(String(e && e.message ? e.message : e))) fail(409, 'email_exists');
      throw e;
    }
    let replacementToken = '';
    if ((role && role.id !== row.role_id) || nextEmail !== row.email) {
      await revokeSessions(db, 'platform', id);
      if (nextEmail !== row.email) await invalidatePlatformPasswordResets(db, id);
      if (id === auth.userId) replacementToken = await issueSession(db, { userType: 'platform', userId: id, request, env });
    }
    await audit(db, auth, 'platform_admin.edit', 'platform_user', id, row.name, str(body.reason, 300), { name: row.name, email: row.email, roleId: row.role_id }, { email: nextEmail, roleId: role ? role.id : row.role_id }, { ipHash: await ipHash(request, env) });
    return respond(request, 'PATCH', { ok: true, token: replacementToken || undefined, admin: serializePlatformAdmin(await first(db, "SELECT p.*, r.name AS role_name FROM mt_platform_users p LEFT JOIN mt_roles r ON r.id=p.role_id AND r.scope='platform' WHERE p.id=?", id)) });
  }
  if (method === 'DELETE') {
    if (!auth.isSuper) fail(403, 'super_admin_required');
    const adminDelBody = await readJson(request).catch(() => ({}));
    const role = await first(db, 'SELECT role_key FROM mt_roles WHERE id=?', row.role_id);
    if (role && role.role_key === 'super_admin') fail(400, 'cannot_delete_super_admin');
    if (id === auth.userId) fail(400, 'cannot_delete_self');
    const adminDelReason = requireReason(adminDelBody);
    await ensureNotificationReads(db);
    const adminDelTs = now();
    const adminDelResults = await db.batch([
      db.prepare('DELETE FROM mt_platform_users WHERE id=? AND role_id=?').bind(id, row.role_id),
      db.prepare("DELETE FROM mt_password_resets WHERE scope='platform' AND user_id=? AND NOT EXISTS (SELECT 1 FROM mt_platform_users WHERE id=?)").bind(id, id),
      db.prepare("DELETE FROM mt_notification_reads WHERE scope='platform' AND user_id=? AND NOT EXISTS (SELECT 1 FROM mt_platform_users WHERE id=?)").bind(id, id),
      db.prepare("UPDATE mt_sessions SET revoked_at=? WHERE user_type='platform' AND user_id=? AND revoked_at IS NULL AND NOT EXISTS (SELECT 1 FROM mt_platform_users WHERE id=?)").bind(adminDelTs, id, id),
      db.prepare('DELETE FROM mt_support_grants WHERE platform_user_id=? AND NOT EXISTS (SELECT 1 FROM mt_platform_users WHERE id=?)').bind(id, id),
      db.prepare("DELETE FROM mt_notifications WHERE scope='platform' AND user_id=? AND NOT EXISTS (SELECT 1 FROM mt_platform_users WHERE id=?)").bind(id, id)
    ]);
    const adminDel = adminDelResults[0];
    if (!adminDel || !adminDel.meta || Number(adminDel.meta.changes) !== 1) fail(409, 'admin_state_changed');
    await audit(db, auth, 'platform_admin.delete', 'platform_user', id, row.name, adminDelReason, { email: row.email }, null, { ipHash: await ipHash(request, env) });
    return respond(request, 'DELETE', { ok: true });
  }
  fail(405, 'method_not_allowed');
}

/* ============================================================
   Roles / permissions / menus
   ============================================================ */
function rolePermView(perms) { return Object.keys(perms || {}).filter((k) => k !== '*').map((k) => ({ key: k, dataScope: perms[k] })); }
async function roleList(db, scope, tenantId, auth) {
  const nowMs = now();
  const rows = await all(db, "SELECT r.*, (SELECT COUNT(*) FROM mt_role_permissions rp WHERE rp.role_id=r.id) AS perm_count, CASE WHEN r.scope='platform' THEN (SELECT COUNT(*) FROM mt_platform_users pu WHERE pu.role_id=r.id) ELSE (SELECT COUNT(*) FROM mt_tenant_users u WHERE u.tenant_id=r.tenant_id AND u.deleted_at IS NULL AND (u.role_id=r.id OR EXISTS (SELECT 1 FROM mt_tenant_user_roles ur WHERE ur.user_id=u.id AND ur.role_id=r.id) OR EXISTS (SELECT 1 FROM mt_temp_grants g WHERE g.tenant_id=u.tenant_id AND g.user_id=u.id AND g.role_id=r.id AND g.revoked_at IS NULL AND g.expires_at>?))) END AS member_count FROM mt_roles r WHERE r.scope=? AND r.tenant_id=? ORDER BY r.builtin DESC, r.created_at ASC", nowMs, scope, tenantId);
  return rows.map((r) => ({ id: r.id, scope: r.scope, tenantId: r.tenant_id, name: r.name, roleKey: r.role_key, builtin: !!r.builtin, parentId: r.parent_id, status: r.status, description: r.description, permCount: Number(r.perm_count || 0), memberCount: Number(r.member_count || 0), createdAt: r.created_at, updatedAt: r.updated_at }));
}
async function handleRoles(request, env, db, seg, method, url, auth) {

  if (!seg.length) {
    if (method === 'GET') {
      const scope = url.searchParams.get('scope') || auth.effectiveScope;
      if (scope === 'platform') { requirePlatform(auth); requirePerm(auth, 'platform.roles.view'); return respond(request, 'GET', { ok: true, scope, roles: await roleList(db, 'platform', '', auth) }); }
      requirePerm(auth, 'tenant.roles.view'); requireTenant(auth); return respond(request, 'GET', { ok: true, scope: 'tenant', roles: await roleList(db, 'tenant', auth.tenantId, auth) });
    }
    if (method === 'POST') {
      const body = await readJson(request); ensureStringFields(body, ['scope', 'name', 'description', 'reason', 'parentId']); const scope = str(body.scope, 20) || auth.effectiveScope;
      if (!['platform', 'tenant'].includes(scope)) fail(400, 'scope_invalid');
      const targetTenant = scope === 'platform' ? '' : requireTenant(auth);
      if (scope === 'platform') { requirePlatform(auth); requirePerm(auth, 'platform.roles.create'); } else requirePerm(auth, 'tenant.roles.create');
      const name = str(body.name, 80); if (!name) fail(400, 'name_required');
      if (await first(db, 'SELECT id FROM mt_roles WHERE scope=? AND tenant_id=? AND name=?', scope, targetTenant, name)) fail(409, 'role_exists');
      let parent = ''; if (body.parentId) {
        const p = await first(db, 'SELECT * FROM mt_roles WHERE id=? AND scope=? AND tenant_id=?', body.parentId, scope, targetTenant); if (!p || p.status !== 'active') fail(400, 'parent_invalid');
        await assertCanGrantRole(db, auth, p);
        parent = p.id;
      }
      if (body.permissions !== undefined && !Array.isArray(body.permissions)) fail(400, 'invalid_option', { fields: ['permissions'] });
      const permList = Array.isArray(body.permissions) ? body.permissions : [];
      if (permList.length > 500) fail(400, 'too_many_items', { field: 'permissions', limit: 500 });
      const plannedPerms = [];
      for (const item of permList) {
        if (!item || typeof item !== 'object') continue;
        const key = str(item.key || item.permissionKey, 120); const allowed = await first(db, 'SELECT scope FROM mt_permissions WHERE permission_key=?', key);
        if (!allowed || allowed.scope !== scope) continue;
        const ds = ['self', 'group', 'category', 'tenant', 'platform'].includes(item.dataScope) ? item.dataScope : (scope === 'platform' ? 'platform' : 'tenant');
        if ((scope === 'platform' && ds !== 'platform') || (scope === 'tenant' && ds === 'platform')) fail(400, 'permission_scope_invalid');
        assertCanGrantPermission(auth, key, ds);
        plannedPerms.push({ key, ds });
      }
      const id = uuid(); const ts = now();
      const roleCreateStmts = [db.prepare('INSERT INTO mt_roles (id, scope, tenant_id, name, role_key, builtin, parent_id, status, description, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(id, scope, targetTenant, name, '', 0, parent, 'active', str(body.description, 500), ts, ts)];
      for (const p of plannedPerms) roleCreateStmts.push(db.prepare('INSERT OR IGNORE INTO mt_role_permissions (role_id, permission_key, data_scope) VALUES (?,?,?)').bind(id, p.key, p.ds));
      try { await db.batch(roleCreateStmts); } catch (e) {
        if (/unique|constraint/i.test(String(e && e.message ? e.message : e))) fail(409, 'role_exists');
        throw e;
      }
      await audit(db, auth, 'role.create', 'role', id, name, str(body.reason, 300), null, { scope, name }, { ipHash: await ipHash(request, env) });
      return respond(request, 'POST', { ok: true, role: (await roleList(db, scope, targetTenant, auth)).find((r) => r.id === id) });
    }
    fail(405, 'method_not_allowed');
  }
  const id = seg[0]; const role = await getRole(db, id); if (!role) fail(404, 'role_not_found');
  if (role.scope === 'platform') { requirePlatform(auth); requirePerm(auth, 'platform.roles.view'); }
  else { if (role.tenant_id !== auth.tenantId) fail(403, 'cross_tenant_forbidden'); requirePerm(auth, 'tenant.roles.view'); }
  if (seg[1] === 'permissions') {
    if (method === 'GET') {
      const rows = await all(db, 'SELECT permission_key, data_scope FROM mt_role_permissions WHERE role_id=?', id);
      return respond(request, 'GET', { ok: true, roleId: id, scope: role.scope, permissions: rows.map((r) => ({ key: r.permission_key, dataScope: r.data_scope })) });
    }
    if (method === 'PUT') {
      requirePerm(auth, role.scope === 'platform' ? 'platform.roles.permissions' : 'tenant.roles.permissions');
      if (['super_admin', 'tenant_admin'].includes(role.role_key)) fail(409, 'builtin_admin_role_locked');
      await assertCanGrantRole(db, auth, role);
      const body = await readJson(request); ensureStringFields(body, ['reason']);
      if (!Array.isArray(body.permissions)) fail(400, 'invalid_option', { fields: ['permissions'] });
      if (body.permissions.length > 500) fail(400, 'too_many_items', { field: 'permissions', limit: 500 });
      const items = body.permissions;
      const valid = await all(db, 'SELECT permission_key FROM mt_permissions WHERE scope=?', role.scope); const validKeys = new Set(valid.map((x) => x.permission_key));
      const before = rolePermView(await collectRolePerms(db, [id], role.scope, {}));
      const plannedPerms = [];
      for (const it of items) {
        if (!it || typeof it !== 'object') continue;
        const key = str(it.key || it.permissionKey, 120); if (!validKeys.has(key)) continue;
        const ds = ['self', 'group', 'category', 'tenant', 'platform'].includes(it.dataScope) ? it.dataScope : (role.scope === 'platform' ? 'platform' : 'tenant');
        if ((role.scope === 'platform' && ds !== 'platform') || (role.scope === 'tenant' && ds === 'platform')) fail(400, 'permission_scope_invalid');
        assertCanGrantPermission(auth, key, ds);
        plannedPerms.push({ key, ds });
      }
      const hasExpected = body.expectedUpdatedAt !== undefined && body.expectedUpdatedAt !== null && body.expectedUpdatedAt !== '';
      const expected = hasExpected ? Number(body.expectedUpdatedAt) : NaN;
      if (!hasExpected) fail(428, 'expected_updated_at_required', { updatedAt: role.updated_at });
      if (!Number.isFinite(expected) || expected < 0) fail(400, 'expected_updated_at_invalid');
      if (Math.floor(expected) !== Number(role.updated_at)) fail(409, 'role_changed', { updatedAt: role.updated_at });
      const nextTs = Math.max(now(), Number(role.updated_at || 0) + 1);
      const stmts = [db.prepare('DELETE FROM mt_role_permissions WHERE role_id=? AND EXISTS (SELECT 1 FROM mt_roles WHERE id=? AND scope=? AND tenant_id=? AND updated_at=?)').bind(id, id, role.scope, role.tenant_id, role.updated_at)];
      for (const p of plannedPerms) stmts.push(db.prepare('INSERT OR IGNORE INTO mt_role_permissions (role_id, permission_key, data_scope) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM mt_roles WHERE id=? AND scope=? AND tenant_id=? AND updated_at=?)').bind(id, p.key, p.ds, id, role.scope, role.tenant_id, role.updated_at));
      stmts.push(db.prepare('UPDATE mt_roles SET updated_at=? WHERE id=? AND scope=? AND tenant_id=? AND updated_at=?').bind(nextTs, id, role.scope, role.tenant_id, role.updated_at));
      let permBatch;
      try { permBatch = await db.batch(stmts); } catch (e) { throw e; }
      const versionUpd = permBatch && permBatch[permBatch.length - 1];
      if (!versionUpd || !versionUpd.meta || Number(versionUpd.meta.changes) !== 1) fail(409, 'role_changed', { updatedAt: role.updated_at });
      const roleAfter = await first(db, 'SELECT updated_at FROM mt_roles WHERE id=?', id);
      if (!roleAfter || Number(roleAfter.updated_at) !== nextTs) fail(409, 'role_changed', { updatedAt: roleAfter ? roleAfter.updated_at : 0 });
      await audit(db, auth, 'role.permissions', 'role', id, role.name, str(body.reason, 300), before, rolePermView(await collectRolePerms(db, [id], role.scope, {})), { ipHash: await ipHash(request, env) });
      return respond(request, 'PUT', { ok: true });
    }
    fail(405, 'method_not_allowed');
  }
  if (seg[1] === 'members') {
    if (role.scope !== 'tenant') fail(400, 'tenant_role_required');
    if (method === 'GET') {
      const tsNow = now();
      const rows = await all(db, `SELECT u.id, u.nickname, u.email, u.status, u.user_type,
        CASE WHEN u.role_id=? THEN 1 ELSE 0 END AS is_primary,
        CASE WHEN EXISTS (SELECT 1 FROM mt_tenant_user_roles ur WHERE ur.user_id=u.id AND ur.role_id=?) THEN 1 ELSE 0 END AS has_link,
        CASE WHEN EXISTS (SELECT 1 FROM mt_temp_grants g WHERE g.tenant_id=u.tenant_id AND g.user_id=u.id AND g.role_id=? AND g.revoked_at IS NULL AND g.expires_at>?) THEN 1 ELSE 0 END AS has_temp
        FROM mt_tenant_users u WHERE u.tenant_id=? AND u.deleted_at IS NULL AND (
          u.role_id=? OR EXISTS (SELECT 1 FROM mt_tenant_user_roles ur2 WHERE ur2.user_id=u.id AND ur2.role_id=?)
          OR EXISTS (SELECT 1 FROM mt_temp_grants g2 WHERE g2.tenant_id=u.tenant_id AND g2.user_id=u.id AND g2.role_id=? AND g2.revoked_at IS NULL AND g2.expires_at>?)
        ) ORDER BY u.nickname ASC`, id, id, id, tsNow, role.tenant_id, id, id, id, tsNow);
      return respond(request, 'GET', { ok: true, members: rows.map((m) => Object.assign({}, m, { isPrimary: !!Number(m.is_primary), isTemporary: !Number(m.has_link) && !!Number(m.has_temp), hasLink: !!Number(m.has_link) })) });
    }
    if (method === 'POST') {
      requirePerm(auth, 'tenant.roles.members');
      if (role.builtin && role.role_key === 'tenant_admin') fail(409, 'builtin_admin_role_locked');
      const body = await readJson(request); const uid = str(body.userId, 80); const action = str(body.action, 20) || 'add';
      if (action !== 'add' && action !== 'remove') fail(400, 'unknown_action');
      const memberReason = requireReason(body);
      await assertCanGrantRole(db, auth, role);
      const u = await first(db, 'SELECT * FROM mt_tenant_users WHERE id=? AND tenant_id=? AND deleted_at IS NULL', uid, role.tenant_id); if (!u) fail(400, 'user_invalid');
      if (action === 'remove') {
        if (u.role_id === role.id) fail(409, 'primary_role_locked');
        await run(db, 'DELETE FROM mt_tenant_user_roles WHERE user_id=? AND role_id=?', uid, id);
      }
      else {
        if (role.status !== 'active') fail(409, 'role_state_changed');
        if (u.status !== 'active') fail(409, 'account_unavailable');
        const addRes = await run(db, 'INSERT OR IGNORE INTO mt_tenant_user_roles (user_id, role_id, created_at) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM mt_roles WHERE id=? AND scope=? AND tenant_id=? AND status=?)', uid, id, now(), id, 'tenant', role.tenant_id, 'active');
        if (!addRes || !addRes.meta || Number(addRes.meta.changes) !== 1) {
          const stillActive = await first(db, 'SELECT id FROM mt_roles WHERE id=? AND scope=? AND tenant_id=? AND status=?', id, 'tenant', role.tenant_id, 'active');
          if (!stillActive) fail(409, 'role_state_changed');
          const already = await first(db, 'SELECT 1 AS ok FROM mt_tenant_user_roles WHERE user_id=? AND role_id=?', uid, id);
          if (!already) fail(409, 'role_state_changed');
        }
        const roleStill = await first(db, 'SELECT id FROM mt_roles WHERE id=? AND scope=? AND tenant_id=?', id, 'tenant', role.tenant_id);
        if (!roleStill) fail(404, 'role_not_found');
      }
      await audit(db, auth, 'role.members.' + action, 'role', id, role.name, memberReason, null, { userId: uid }, { ipHash: await ipHash(request, env) });
      return respond(request, 'POST', { ok: true });
    }
    fail(405, 'method_not_allowed');
  }
  if (seg[1] === 'actions' && method === 'POST') {
    requirePerm(auth, role.scope === 'platform' ? 'platform.roles.edit' : 'tenant.roles.toggle');
    if (['super_admin', 'tenant_admin'].includes(role.role_key)) fail(409, 'builtin_admin_role_locked');
    await assertCanGrantRole(db, auth, role);
    const body = await readJson(request); const reason = requireReason(body); const next = role.status === 'active' ? 'disabled' : 'active';
    const roleToggleTs = Math.max(now(), Number(role.updated_at || 0) + 1);
    const roleUpd = await run(db, 'UPDATE mt_roles SET status=?, updated_at=? WHERE id=? AND status=?', next, roleToggleTs, id, role.status);
    if (!roleUpd || !roleUpd.meta || Number(roleUpd.meta.changes) !== 1) fail(409, 'role_state_changed');
    if (next === 'disabled') {
      if (role.scope === 'tenant') await run(db, 'UPDATE mt_invites SET status=? WHERE tenant_id=? AND role_id=? AND status=?', 'revoked', role.tenant_id, id, 'pending');
      if (role.scope === 'platform') {
        await run(db, "UPDATE mt_sessions SET revoked_at=? WHERE user_type='platform' AND revoked_at IS NULL AND user_id IN (SELECT id FROM mt_platform_users WHERE role_id=?)", roleToggleTs, id);
      } else {
        await run(db, "UPDATE mt_sessions SET revoked_at=? WHERE user_type='tenant' AND revoked_at IS NULL AND user_id IN (SELECT id FROM mt_tenant_users WHERE role_id=? UNION SELECT user_id FROM mt_tenant_user_roles WHERE role_id=?)", roleToggleTs, id, id);
        await run(db, 'UPDATE public_sessions SET revoked_at=? WHERE revoked_at IS NULL AND user_id IN (SELECT id FROM mt_tenant_users WHERE role_id=? UNION SELECT user_id FROM mt_tenant_user_roles WHERE role_id=?)', roleToggleTs, id, id);
      }
    }
    await audit(db, auth, 'role.toggle', 'role', id, role.name, reason, { status: role.status }, { status: next }, { ipHash: await ipHash(request, env) });
    return respond(request, 'POST', { ok: true, status: next });
  }
  if (!seg[1] && method === 'PATCH') {
    requirePerm(auth, role.scope === 'platform' ? 'platform.roles.edit' : 'tenant.roles.edit');
    await assertCanGrantRole(db, auth, role);
    const body = await readJson(request); ensureStringFields(body, ['name', 'description', 'reason', 'parentId']); if (role.builtin && body.name !== undefined && str(body.name, 80) !== role.name) fail(409, 'builtin_name_locked');
    const name = body.name !== undefined ? str(body.name, 80) : role.name; if (!name) fail(400, 'name_required');
    if (name !== role.name && await first(db, 'SELECT id FROM mt_roles WHERE scope=? AND tenant_id=? AND name=? AND id<>?', role.scope, role.tenant_id, name, id)) fail(409, 'role_exists');
    let parent = body.parentId !== undefined ? str(body.parentId, 80) : role.parent_id;
    if (parent) {
      if (parent === id) fail(400, 'parent_cycle');
      const p = await first(db, 'SELECT * FROM mt_roles WHERE id=? AND scope=? AND tenant_id=?', parent, role.scope, role.tenant_id);
      if (!p || (p.status !== 'active' && parent !== (role.parent_id || ''))) fail(400, 'parent_invalid');
      if (parent !== (role.parent_id || '')) await assertCanGrantRole(db, auth, p);
      let cur = p; const seenParents = new Set();
      while (cur && cur.parent_id) {
        if (cur.parent_id === id || seenParents.has(cur.id)) fail(400, 'parent_cycle');
        seenParents.add(cur.id);
        cur = await first(db, 'SELECT * FROM mt_roles WHERE id=?', cur.parent_id);
      }
    }
    const roleTs = Math.max(now(), Number(role.updated_at || 0) + 1);
    let roleEditUpd;
    try {
      roleEditUpd = await run(db, 'UPDATE mt_roles SET name=?, parent_id=?, description=?, updated_at=? WHERE id=? AND scope=? AND tenant_id=? AND updated_at=?', name, parent, body.description !== undefined ? str(body.description, 500) : role.description, roleTs, id, role.scope, role.tenant_id, role.updated_at);
    } catch (e) {
      if (/unique|constraint/i.test(String(e && e.message ? e.message : e))) fail(409, 'role_exists');
      throw e;
    }
    if (!roleEditUpd || !roleEditUpd.meta || Number(roleEditUpd.meta.changes) !== 1) fail(409, 'role_changed');
    await audit(db, auth, 'role.edit', 'role', id, name, str(body.reason, 300), { name: role.name, parentId: role.parent_id }, { name, parentId: parent }, { ipHash: await ipHash(request, env) });
    return respond(request, 'PATCH', { ok: true });
  }
  if (!seg[1] && method === 'DELETE') {
    requirePerm(auth, role.scope === 'platform' ? 'platform.roles.delete' : 'tenant.roles.delete');
    const delBody = await readJson(request).catch(() => ({}));
    if (role.builtin) fail(409, 'builtin_role_cannot_delete');
    const delReason = requireReason(delBody);
    await assertCanGrantRole(db, auth, role);
    if (role.scope === 'tenant') {
      const members = await first(db, "SELECT COUNT(*) AS c FROM mt_tenant_users u WHERE u.tenant_id=? AND u.deleted_at IS NULL AND (u.role_id=? OR EXISTS (SELECT 1 FROM mt_tenant_user_roles ur WHERE ur.user_id=u.id AND ur.role_id=?) OR EXISTS (SELECT 1 FROM mt_temp_grants g WHERE g.tenant_id=u.tenant_id AND g.user_id=u.id AND g.role_id=? AND g.revoked_at IS NULL AND g.expires_at>?))", role.tenant_id, id, id, id, now());
      if (Number(members?.c || 0) > 0) fail(409, 'role_has_members');
    } else {
      const members = await first(db, 'SELECT COUNT(*) AS c FROM mt_platform_users WHERE role_id=?', id);
      if (Number(members?.c || 0) > 0) fail(409, 'role_has_members');
    }
    const kids = await first(db, 'SELECT COUNT(*) AS c FROM mt_roles WHERE parent_id=?', id); if (Number(kids?.c || 0) > 0) fail(409, 'role_has_children');
    const roleDelSql = role.scope === 'tenant'
      ? "DELETE FROM mt_roles WHERE id=? AND builtin=0 AND NOT EXISTS (SELECT 1 FROM mt_roles WHERE parent_id=?) AND NOT EXISTS (SELECT 1 FROM mt_tenant_users u WHERE u.tenant_id=? AND u.deleted_at IS NULL AND (u.role_id=? OR EXISTS (SELECT 1 FROM mt_tenant_user_roles ur WHERE ur.user_id=u.id AND ur.role_id=?) OR EXISTS (SELECT 1 FROM mt_temp_grants g WHERE g.tenant_id=u.tenant_id AND g.user_id=u.id AND g.role_id=? AND g.revoked_at IS NULL AND g.expires_at>?)))"
      : 'DELETE FROM mt_roles WHERE id=? AND builtin=0 AND NOT EXISTS (SELECT 1 FROM mt_roles WHERE parent_id=?) AND NOT EXISTS (SELECT 1 FROM mt_platform_users WHERE role_id=?)';
    const roleDelArgs = role.scope === 'tenant' ? [id, id, role.tenant_id, id, id, id, now()] : [id, id, id];
    const roleDelBatch = [db.prepare(roleDelSql).bind(...roleDelArgs)];
    roleDelBatch.push(db.prepare('DELETE FROM mt_role_permissions WHERE role_id=? AND NOT EXISTS (SELECT 1 FROM mt_roles WHERE id=?)').bind(id, id));
    if (role.scope === 'tenant') {
      roleDelBatch.push(db.prepare('DELETE FROM mt_temp_grants WHERE tenant_id=? AND role_id=? AND NOT EXISTS (SELECT 1 FROM mt_roles WHERE id=?)').bind(role.tenant_id, id, id));
      roleDelBatch.push(db.prepare("UPDATE mt_invites SET status=? WHERE tenant_id=? AND role_id=? AND status=? AND NOT EXISTS (SELECT 1 FROM mt_roles WHERE id=?)").bind('revoked', role.tenant_id, id, 'pending', id));
    }
    const roleDelResults = await db.batch(roleDelBatch);
    const roleDel = roleDelResults && roleDelResults[0];
    if (!roleDel || !roleDel.meta || Number(roleDel.meta.changes) !== 1) {
      const roleStill = await first(db, 'SELECT id FROM mt_roles WHERE id=?', id); if (!roleStill) fail(404, 'role_not_found');
      const kidsNow = await first(db, 'SELECT COUNT(*) AS c FROM mt_roles WHERE parent_id=?', id); if (Number(kidsNow?.c || 0) > 0) fail(409, 'role_has_children');
      fail(409, 'role_has_members');
    }
    await audit(db, auth, 'role.delete', 'role', id, role.name, delReason, null, null, { ipHash: await ipHash(request, env) });
    return respond(request, 'DELETE', { ok: true });
  }
  fail(405, 'method_not_allowed');
}

async function handlePermissions(request, env, db, url, auth) {

  const scope = url.searchParams.get('scope') || auth.effectiveScope;
  if (scope === 'platform') { requirePlatform(auth); requirePerm(auth, 'platform.roles.view'); }
  else requirePerm(auth, 'tenant.roles.view');
  const rows = await all(db, 'SELECT * FROM mt_permissions WHERE scope=? ORDER BY sort_order ASC', scope);
  return respond(request, 'GET', { ok: true, permissions: rows.map((p) => ({ key: p.permission_key, scope: p.scope, module: p.module, label: p.label, description: p.description, method: p.http_method, apiPath: p.api_path, highRisk: !!p.is_high_risk, sort: p.sort_order })) });
}

async function handleMenus(request, env, db, seg, method, url, auth) {

  if (!seg.length && method === 'GET') {
    const scope = url.searchParams.get('scope') || auth.effectiveScope;
    if (!['platform', 'tenant'].includes(scope)) fail(400, 'scope_invalid');
    if (scope === 'platform') { requirePlatform(auth); requirePerm(auth, 'platform.roles.view'); }
    else { requireTenant(auth); requirePerm(auth, 'tenant.menus.view'); }
    const rows = await all(db, "SELECT * FROM mt_menus WHERE scope=? ORDER BY sort_order ASC", scope);
    let overrides = [];
    if (scope === 'tenant' && auth.tenantId) overrides = await all(db, 'SELECT menu_key, visible, sort_order FROM mt_tenant_menus WHERE tenant_id=?', auth.tenantId);
    const om = {}; overrides.forEach((o) => { om[o.menu_key] = o; });
    return respond(request, 'GET', { ok: true, scope, menus: rows.map((m) => { var defVis = !!Number(m.visible) && m.status === 'active'; return { id: m.id, parentId: m.parent_id, key: m.menu_key, scope: m.scope, label: m.label, icon: m.icon, path: m.path, permission: m.permission_key, sortOrder: m.sort_order, visible: defVis ? (om[m.menu_key] ? !!Number(om[m.menu_key].visible) : true) : false, status: m.status, override: !!om[m.menu_key] }; }) });
  }
  if (seg.length === 1 && method === 'PATCH') {
    requirePlatform(auth); requirePerm(auth, 'platform.roles.edit');
    const menu = await first(db, 'SELECT * FROM mt_menus WHERE id=?', seg[0]); if (!menu) fail(404, 'menu_not_found');
    const body = await readJson(request); ensureStringFields(body, ['label', 'icon', 'path', 'permission', 'status', 'reason']);
    const menuReason = requireReason(body);
    const nextLabel = body.label !== undefined ? str(body.label, 80) : menu.label; if (!nextLabel) fail(400, 'label_required');
    const nextPath = body.path !== undefined ? str(body.path, 200) : menu.path;
    if (nextPath && (!/^\/[A-Za-z0-9_\-./?=&%#]*$/.test(nextPath) || nextPath.includes('..') || nextPath.includes('//'))) fail(400, 'path_invalid');
    const nextPermission = body.permission !== undefined ? str(body.permission, 120) : menu.permission_key;
    if (nextPermission && !PERMISSIONS.some((p) => p.scope === menu.scope && p.key === nextPermission)) fail(400, 'permission_invalid');
    if (body.status !== undefined && !['active', 'disabled'].includes(body.status)) fail(400, 'status_invalid');
    if (body.visible !== undefined && typeof body.visible !== 'boolean') fail(400, 'invalid_option', { fields: ['visible'] });
    if (body.sortOrder !== undefined && (body.sortOrder === '' || body.sortOrder === null || !Number.isFinite(Number(body.sortOrder)))) fail(400, 'invalid_number', { fields: ['sortOrder'] });
    const nextIcon = body.icon !== undefined ? str(body.icon, 20) : menu.icon;
    const nextSort = body.sortOrder !== undefined ? int(body.sortOrder, menu.sort_order) : menu.sort_order;
    const nextVisible = body.visible !== undefined ? (body.visible ? 1 : 0) : menu.visible;
    const nextStatus = body.status !== undefined ? body.status : menu.status;
    const beforeMenu = { label: menu.label, icon: menu.icon, path: menu.path, permission: menu.permission_key, sortOrder: menu.sort_order, visible: !!Number(menu.visible), status: menu.status };
    await run(db, 'UPDATE mt_menus SET label=?, icon=?, path=?, permission_key=?, sort_order=?, visible=?, status=? WHERE id=?', nextLabel, nextIcon, nextPath, nextPermission, nextSort, nextVisible, nextStatus, menu.id);
    await audit(db, auth, 'menu.edit', 'menu', menu.id, nextLabel, menuReason, beforeMenu, { label: nextLabel, icon: nextIcon, path: nextPath, permission: nextPermission, sortOrder: nextSort, visible: !!nextVisible, status: nextStatus }, { ipHash: await ipHash(request, env) });
    return respond(request, 'PATCH', { ok: true });
  }
  fail(405, 'method_not_allowed');
}

async function handleTenantMenus(request, env, db, method, url, auth) {
   requireTenant(auth);
  if (method === 'GET') {
    requirePerm(auth, 'tenant.menus.view');
    const rows = await all(db, "SELECT * FROM mt_menus WHERE scope='tenant' ORDER BY sort_order ASC");
    const ov = await all(db, 'SELECT menu_key, visible FROM mt_tenant_menus WHERE tenant_id=?', auth.tenantId); const om = {}; ov.forEach((o) => { om[o.menu_key] = o; });
    return respond(request, 'GET', { ok: true, menus: rows.map((m) => { var defVis = !!Number(m.visible) && m.status === 'active'; return { id: m.id, parentId: m.parent_id, key: m.menu_key, label: m.label, icon: m.icon, path: m.path, permission: m.permission_key, sortOrder: m.sort_order, status: m.status, defaultVisible: !!Number(m.visible), visible: defVis ? (om[m.menu_key] ? !!Number(om[m.menu_key].visible) : true) : false }; }) });
  }
  if (method === 'PATCH') {
    requirePerm(auth, 'tenant.menus.manage');
    const body = await readJson(request); const menuReason = requireReason(body); const items = Array.isArray(body.items) ? body.items : [{ menuKey: body.menuKey, visible: body.visible }];
    if (!items.length) fail(400, 'menus_required');
    if (items.length > 200) fail(400, 'too_many_items');
    const deduped = new Map();
    for (const it of items) {
      if (!it || typeof it !== 'object') fail(400, 'menu_invalid');
      if (it.visible !== undefined && typeof it.visible !== 'boolean') fail(400, 'invalid_option', { fields: ['visible'] });
      const key = str(it.menuKey, 80); const menu = await first(db, 'SELECT * FROM mt_menus WHERE scope=? AND menu_key=?', 'tenant', key); if (!menu) fail(400, 'menu_invalid');
      const canShow = !!Number(menu.visible) && menu.status === 'active';
      deduped.set(key, { key, visible: canShow && it.visible === true ? 1 : 0 });
    }
    const normalized = Array.from(deduped.values());
    const stmts = normalized.map((it) => db.prepare('INSERT INTO mt_tenant_menus (tenant_id, menu_key, visible) VALUES (?,?,?) ON CONFLICT(tenant_id, menu_key) DO UPDATE SET visible=excluded.visible').bind(auth.tenantId, it.key, it.visible));
    if (stmts.length) await db.batch(stmts);
    await audit(db, auth, 'tenant.menus.update', 'menu', '', '租户菜单可见性', menuReason, null, { items: normalized.map((it) => ({ menuKey: it.key, visible: !!it.visible })) }, { ipHash: await ipHash(request, env) });
    return respond(request, 'PATCH', { ok: true });
  }
  fail(405, 'method_not_allowed');
}

function parseAnnouncementTime(value) {
  if (value === undefined || value === null || value === '') return 0;
  if (typeof value === 'object' || typeof value === 'boolean') fail(400, 'invalid_time_range');
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) fail(400, 'invalid_time_range');
  return Math.floor(n);
}
function normalizeAnnouncementTargetIds(value) {
  var arr = Array.isArray(value) ? value : [];
  var seen = Object.create(null), out = [];
  for (var i = 0; i < arr.length && out.length < 200; i++) {
    var id = str(arr[i], 80);
    if (!id || seen[id]) continue;
    seen[id] = 1; out.push(id);
  }
  return out;
}
async function validateAnnouncementTargets(db, targetType, targetIds) {
  const ids = normalizeAnnouncementTargetIds(targetIds);
  if (targetType === 'all') return [];
  if (!ids.length) fail(400, 'target_ids_required');
  for (const id of ids) {
    if (targetType === 'tenant') {
      const row = await first(db, "SELECT id FROM mt_tenants WHERE id=? AND status<>'destroyed'", id);
      if (!row) fail(400, 'target_invalid', { targetId: id });
    } else if (targetType === 'role') {
      const row = await first(db, "SELECT id FROM mt_roles WHERE id=? AND scope='tenant'", id);
      if (!row) fail(400, 'target_invalid', { targetId: id });
    }
  }
  return ids;
}
async function handleAnnouncements(request, env, db, seg, method, url, auth, scope) {
  requirePlatform(auth);
  if (!seg.length) {
    if (method === 'GET') {
      requirePerm(auth, 'platform.announcements.view');
      const annScope = scope || 'platform';
      const { page, pageSize, offset } = pageParams(url, 20);
      const total = Number((await first(db, "SELECT COUNT(*) AS c FROM mt_announcements WHERE scope=? AND tenant_id=''", annScope))?.c || 0);
      const rows = await all(db, "SELECT * FROM mt_announcements WHERE scope=? AND tenant_id='' ORDER BY created_at DESC LIMIT ? OFFSET ?", annScope, pageSize, offset);
      return respond(request, 'GET', { ok: true, announcements: rows.map((a) => ({ id: a.id, scope: a.scope, tenantId: a.tenant_id, title: a.title, content: a.content, targetType: a.target_type, targetIds: safeJson(a.target_ids_json, []), status: a.status, startsAt: a.starts_at, endsAt: a.ends_at, createdBy: a.created_by, createdAt: a.created_at, updatedAt: a.updated_at })), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) });
    }
    if (method === 'POST') {
      requirePerm(auth, 'platform.announcements.publish');
      const body = await readJson(request); ensureStringFields(body, ['title', 'content', 'targetType', 'status', 'reason']); const annReason = requireReason(body); const title = str(body.title, 160); if (!title) fail(400, 'title_required');
      const targetType = str(body.targetType, 20) || 'all';
      if (!['all', 'tenant', 'role'].includes(targetType)) fail(400, 'target_type_invalid');
      if (body.targetIds !== undefined && body.targetIds !== null && !Array.isArray(body.targetIds)) fail(400, 'invalid_option', { fields: ['targetIds'] });
      const startsAtRaw = parseAnnouncementTime(body.startsAt); const endsAtRaw = parseAnnouncementTime(body.endsAt);
      const startsAt = startsAtRaw || null; const endsAt = endsAtRaw || null;
      if (startsAt && endsAt && endsAt <= startsAt) fail(400, 'invalid_time_range');
      const annStatus = body.status !== undefined ? str(body.status, 20) : 'draft';
      if (!['draft', 'active', 'expired', 'archived'].includes(annStatus)) fail(400, 'status_invalid');
      const id = uuid(); const ts = now();
      const effectiveTargetIds = await validateAnnouncementTargets(db, targetType, body.targetIds);
      await run(db, 'INSERT INTO mt_announcements (id, scope, tenant_id, title, content, target_type, target_ids_json, status, starts_at, ends_at, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', id, scope === 'platform' ? 'platform' : 'platform', '', title, str(body.content, 10000), targetType, JSON.stringify(effectiveTargetIds), annStatus, startsAt, endsAt, auth.userId, ts, ts);
      await audit(db, auth, 'announcement.create', 'announcement', id, title, annReason, null, { title }, { ipHash: await ipHash(request, env) });
      return respond(request, 'POST', { ok: true, id });
    }
    fail(405, 'method_not_allowed');
  }
  const id = seg[0]; const row = await first(db, 'SELECT * FROM mt_announcements WHERE id=?', id); if (!row) fail(404, 'announcement_not_found');
  if (seg[1] && seg[1] !== 'publish') fail(404, 'not_found');
  if (seg[1] === 'publish' && method !== 'POST') fail(405, 'method_not_allowed');
  if (seg[1] === 'publish' && method === 'POST') {
    requirePerm(auth, 'platform.announcements.publish');
    const body = await readJson(request); ensureStringFields(body, ['status', 'reason']); const reason = requireReason(body);
    const status = body.status !== undefined ? str(body.status, 20) : 'active';
    if (!['draft', 'active', 'expired', 'archived'].includes(status)) fail(400, 'status_invalid');
    const pStartsRaw = body.startsAt !== undefined ? parseAnnouncementTime(body.startsAt) : 0; const pEndsRaw = body.endsAt !== undefined ? parseAnnouncementTime(body.endsAt) : 0;
    const startsAt = body.startsAt !== undefined ? (pStartsRaw || null) : row.starts_at;
    const endsAt = body.endsAt !== undefined ? (pEndsRaw || null) : row.ends_at;
    if (startsAt && endsAt && endsAt <= startsAt) fail(400, 'invalid_time_range');
    const annPubTs = Math.max(now(), Number(row.updated_at || 0) + 1);
    const published = await run(db, 'UPDATE mt_announcements SET status=?, starts_at=?, ends_at=?, updated_at=? WHERE id=? AND updated_at=?', status, startsAt, endsAt, annPubTs, id, row.updated_at);
    if (!published || !published.meta || Number(published.meta.changes) !== 1) fail(409, 'announcement_changed');
    await audit(db, auth, 'announcement.publish', 'announcement', id, row.title, reason, { status: row.status, startsAt: row.starts_at, endsAt: row.ends_at }, { status, startsAt, endsAt }, { ipHash: await ipHash(request, env) });
    return respond(request, 'POST', { ok: true, status });
  }
  if (method === 'PATCH') {
    requirePerm(auth, 'platform.announcements.publish');
    const body = await readJson(request); ensureStringFields(body, ['title', 'content', 'status', 'targetType', 'reason']);
    const annEditReason = requireReason(body);
    const nextTitle = body.title !== undefined ? str(body.title, 160) : row.title;
    if (!nextTitle) fail(400, 'title_required');
    let nextStatus = row.status;
    if (body.status !== undefined) {
      nextStatus = str(body.status, 20);
      if (!['draft', 'active', 'expired', 'archived'].includes(nextStatus)) fail(400, 'status_invalid');
    }
    const nextTargetType = body.targetType !== undefined ? str(body.targetType, 20) : row.target_type;
    if (!['all', 'tenant', 'role'].includes(nextTargetType)) fail(400, 'target_type_invalid');
    if (body.targetIds !== undefined && body.targetIds !== null && !Array.isArray(body.targetIds)) fail(400, 'invalid_option', { fields: ['targetIds'] });
    const nextStartsRaw = body.startsAt !== undefined ? parseAnnouncementTime(body.startsAt) : 0; const nextEndsRaw = body.endsAt !== undefined ? parseAnnouncementTime(body.endsAt) : 0;
    const nextStarts = body.startsAt !== undefined ? (nextStartsRaw || null) : row.starts_at;
    const nextEnds = body.endsAt !== undefined ? (nextEndsRaw || null) : row.ends_at;
    if (nextStarts && nextEnds && nextEnds <= nextStarts) fail(400, 'invalid_time_range');
    const rawNextTargetIds = body.targetIds !== undefined ? body.targetIds : safeJson(row.target_ids_json, []);
    let effectiveNextTargetIds = nextTargetType === 'all' ? [] : normalizeAnnouncementTargetIds(rawNextTargetIds);
    if (body.targetType !== undefined || body.targetIds !== undefined) {
      effectiveNextTargetIds = await validateAnnouncementTargets(db, nextTargetType, rawNextTargetIds);
    } else if (nextTargetType !== 'all' && !effectiveNextTargetIds.length) {
      fail(400, 'target_ids_required');
    }
    const nextTargetIds = JSON.stringify(effectiveNextTargetIds);
    const annEditTs = Math.max(now(), Number(row.updated_at || 0) + 1);
    const annUpd = await run(db, 'UPDATE mt_announcements SET title=?, content=?, target_type=?, target_ids_json=?, status=?, starts_at=?, ends_at=?, updated_at=? WHERE id=? AND updated_at=?', nextTitle, body.content !== undefined ? str(body.content, 10000) : row.content, nextTargetType, nextTargetIds, nextStatus, nextStarts, nextEnds, annEditTs, id, row.updated_at);
    if (!annUpd || !annUpd.meta || Number(annUpd.meta.changes) !== 1) fail(409, 'announcement_changed');
    await audit(db, auth, 'announcement.edit', 'announcement', id, row.title, annEditReason, { title: row.title }, body, { ipHash: await ipHash(request, env) });
    return respond(request, 'PATCH', { ok: true });
  }
  if (method === 'DELETE') {
    requirePerm(auth, 'platform.announcements.publish');
    const delBody = await readJson(request).catch(() => ({}));
    const annDelReason = requireReason(delBody);
    const annDel = await run(db, 'DELETE FROM mt_announcements WHERE id=?', id);
    if (!annDel || !annDel.meta || Number(annDel.meta.changes) !== 1) fail(404, 'announcement_not_found');
    await audit(db, auth, 'announcement.delete', 'announcement', id, row.title, annDelReason, null, null, { ipHash: await ipHash(request, env) });
    return respond(request, 'DELETE', { ok: true });
  }
  fail(405, 'method_not_allowed');
}

/* ============================================================
   Tenant users / invites / tags / levels / blacklists / realname / appeals
   ============================================================ */
function serializeTenantUser(u) {
  return { id: u.id, tenantId: u.tenant_id, nickname: u.nickname, email: u.email, phone: u.phone || '', loginName: u.login_name || '', roleId: u.role_id, roleName: u.role_name || '', userType: u.user_type, status: u.status, mustChangePassword: !!u.must_change_password, mutedUntil: u.muted_until, muteReason: u.mute_reason, banReason: u.ban_reason, tags: safeJson(u.tags_json, []), levelId: u.level_id, growthValue: u.growth_value, remark: u.remark, lastLoginAt: u.last_login_at, lastActiveAt: u.last_active_at, createdAt: u.created_at, updatedAt: u.updated_at, deletedAt: u.deleted_at };
}
async function tenantRoleById(db, tenantId, roleId) { return first(db, "SELECT * FROM mt_roles WHERE id=? AND scope='tenant' AND tenant_id=? AND status='active'", roleId, tenantId); }
function parseMuteDurationDays(v) {
  const n = int(v, 7);
  if (![1, 7, 30, 0].includes(n)) fail(400, 'invalid_option', { fields: ['durationDays'] });
  return n;
}
function userTypeForRoleKey(roleKey) {
  const rk = String(roleKey || '');
  if (rk === 'tenant_reader') return 'reader';
  if (rk === 'tenant_admin') return 'admin';
  return 'author';
}
async function assertCanGrantRole(db, auth, role) {
  if (!role) return;
  var perms = await collectRolePerms(db, [role.id], role.scope || 'tenant', {});
  var unrestricted = !!(auth && auth.permissions && auth.permissions['*']);
  var keys = Object.keys(perms);
  for (var i = 0; i < keys.length; i++) {
    var key = keys[i];
    if (key === '*') { if (!unrestricted) fail(403, 'permission_denied'); }
    else if (!hasPerm(auth, key)) fail(403, 'permission_denied', { permission: key });
    else if (!unrestricted && permissionScopeRank(perms[key]) > permissionScopeRank(auth.permissions[key])) fail(403, 'permission_scope_denied', { permission: key });
  }
}
async function assertCanGrantUserRoles(db, auth, tenantId, userId, primaryRoleId) {
  const ids = new Set();
  if (primaryRoleId) ids.add(primaryRoleId);
  const extra = await all(db, 'SELECT role_id FROM mt_tenant_user_roles WHERE user_id=?', userId);
  extra.forEach((r) => { if (r.role_id) ids.add(r.role_id); });
  const tempRoleIds = await all(db, "SELECT DISTINCT role_id FROM mt_temp_grants WHERE tenant_id=? AND user_id=? AND revoked_at IS NULL AND expires_at>? AND role_id<>''", tenantId, userId, now());
  tempRoleIds.forEach((r) => { if (r.role_id) ids.add(r.role_id); });
  for (const rid of ids) {
    const role = await first(db, "SELECT * FROM mt_roles WHERE id=? AND scope='tenant' AND tenant_id=?", rid, tenantId);
    if (role) await assertCanGrantRole(db, auth, role);
  }
}
async function defaultReaderRole(db, tenantId) {
  return (await first(db, "SELECT * FROM mt_roles WHERE scope='tenant' AND tenant_id=? AND role_key='tenant_reader' AND status='active' LIMIT 1", tenantId)) || (await first(db, "SELECT * FROM mt_roles WHERE scope='tenant' AND tenant_id=? AND role_key='tenant_ops' AND status='active' LIMIT 1", tenantId)) || (await first(db, "SELECT * FROM mt_roles WHERE scope='tenant' AND tenant_id=? AND status='active' ORDER BY builtin DESC LIMIT 1", tenantId));
}
async function syncUserTags(db, tenantId, userId, tags) {
  const list = Array.isArray(tags) ? Array.from(new Set(tags.map((x) => str(x, 60)).filter(Boolean))).slice(0, 100) : [];
  const ts = now();
  for (const name of list) {
    // 并发创建同名新标签时，先查后插会发生 UNIQUE(tenant_id,name) 冲突并返回 500；使用 INSERT OR IGNORE 后重查保证幂等。
    await run(db, 'INSERT OR IGNORE INTO mt_user_tags (id, tenant_id, name, kind, rule_json, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', uuid(), tenantId, name, 'manual', '{}', 'active', ts, ts);
  }
  const tagRows = list.length ? await all(db, 'SELECT id FROM mt_user_tags WHERE tenant_id=? AND name IN (' + list.map(() => '?').join(',') + ')', tenantId, ...list) : [];
  const linkStmts = [db.prepare('DELETE FROM mt_user_tag_links WHERE tenant_id=? AND user_id=?').bind(tenantId, userId)];
  for (const tag of tagRows) linkStmts.push(db.prepare('INSERT OR IGNORE INTO mt_user_tag_links (tenant_id, user_id, tag_id, created_at) VALUES (?,?,?,?)').bind(tenantId, userId, tag.id, ts));
  await db.batch(linkStmts);
  return list;
}
const _tenantUserProfileReady = new WeakMap();
async function ensureTenantUserProfileColumns(db) {
  if (_tenantUserProfileReady.has(db)) return;
  const cols = await all(db, 'PRAGMA table_info(mt_tenant_users)');
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('phone')) {
    try { await run(db, "ALTER TABLE mt_tenant_users ADD COLUMN phone TEXT NOT NULL DEFAULT ''"); }
    catch (e) { if (!/duplicate column/i.test(String(e && e.message || e))) throw e; }
  }
  if (!names.has('login_name')) {
    try { await run(db, "ALTER TABLE mt_tenant_users ADD COLUMN login_name TEXT NOT NULL DEFAULT ''"); }
    catch (e) { if (!/duplicate column/i.test(String(e && e.message || e))) throw e; }
  }
  _tenantUserProfileReady.set(db, 1);
}
function buildTenantUserWhere(url, tenantId) {
  const where = ['u.tenant_id=?', 'u.deleted_at IS NULL']; const args = [tenantId];
  const q = str(url.searchParams.get('q'), 100); if (q) { where.push("(u.nickname LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\' OR u.id LIKE ? ESCAPE '\\' OR COALESCE(u.phone,'') LIKE ? ESCAPE '\\' OR COALESCE(u.login_name,'') LIKE ? ESCAPE '\\')"); const l = likePattern(q); args.push(l, l, l, l, l); }
  const status = str(url.searchParams.get('status'), 30); if (status) { where.push('u.status=?'); args.push(status); }
  const roleId = str(url.searchParams.get('roleId'), 80); if (roleId) { where.push('(u.role_id=? OR EXISTS (SELECT 1 FROM mt_tenant_user_roles ur WHERE ur.user_id=u.id AND ur.role_id=?) OR EXISTS (SELECT 1 FROM mt_temp_grants g WHERE g.tenant_id=u.tenant_id AND g.user_id=u.id AND g.role_id=? AND g.revoked_at IS NULL AND g.expires_at>?))'); args.push(roleId, roleId, roleId, now()); }
  const userType = str(url.searchParams.get('userType'), 30); if (userType) { where.push('u.user_type=?'); args.push(userType); }
  const tag = str(url.searchParams.get('tag'), 60); if (tag) { where.push('EXISTS (SELECT 1 FROM mt_user_tag_links l JOIN mt_user_tags t ON t.id=l.tag_id WHERE l.tenant_id=u.tenant_id AND l.user_id=u.id AND t.name=?)'); args.push(tag); }
  const fromRaw = url.searchParams.get('from'); const toRaw = url.searchParams.get('to');
  const from = fromRaw && fromRaw.trim() !== '' ? Number(fromRaw) : 0; const to = toRaw && toRaw.trim() !== '' ? Number(toRaw) : 0;
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to < 0 || (from && to && from > to)) fail(400, 'invalid_time_range');
  if (from) { where.push('u.created_at>=?'); args.push(from); }
  if (to) { where.push('u.created_at<=?'); args.push(to); }
  const muted = url.searchParams.get('muted'); if (muted === '1') { where.push('(u.muted_until IS NULL AND u.mute_reason<>\'\' OR u.muted_until>?)'); args.push(now()); }
  return { whereSql: 'WHERE ' + where.join(' AND '), args };
}
async function handleTenantUsers(request, env, db, seg, method, url, auth) {
  await ensureTenantUserProfileColumns(db);
  const tenantId = requireTenant(auth);
  if (seg[0] === 'export' && method === 'GET') {
    requirePerm(auth, 'tenant.users.export'); const reason = str(url.searchParams.get('reason'), 300); if (!reason) fail(400, 'reason_required');
    const { whereSql, args } = buildTenantUserWhere(url, tenantId);
    const users = await all(db, "SELECT u.*, r.name AS role_name, l.name AS level_name FROM mt_tenant_users u LEFT JOIN mt_roles r ON r.id=u.role_id AND r.scope='tenant' AND r.tenant_id=u.tenant_id LEFT JOIN mt_levels l ON l.id=u.level_id AND l.tenant_id=u.tenant_id " + whereSql + ' ORDER BY u.created_at DESC LIMIT 10001', ...args);
    if (users.length > 10000) fail(413, 'export_too_large', { limit: 10000 });
    const rows = users.map((u) => ({ 用户ID: u.id, 昵称: u.nickname, 邮箱: u.email, 手机号: u.phone || '', 登录账号: u.login_name || '', 角色: u.role_name || '', 等级: u.level_name || '', 类型: u.user_type, 状态: u.status, 标签: safeJson(u.tags_json, []).join(' '), 成长值: u.growth_value == null ? 0 : u.growth_value, 禁言至: u.muted_until ? new Date(u.muted_until).toISOString() : '', 禁言原因: u.mute_reason || '', 封禁原因: u.ban_reason || '', 最近登录: u.last_login_at ? new Date(u.last_login_at).toISOString() : '', 最近活跃: u.last_active_at ? new Date(u.last_active_at).toISOString() : '', 备注: u.remark || '', 注册时间: new Date(u.created_at).toISOString() }));
    await audit(db, auth, 'user.export', 'tenant_user', '', '用户列表导出', reason, null, { count: rows.length }, { ipHash: await ipHash(request, env) });
    return textResponse(request, 'GET', '\ufeff' + csv(rows, ['用户ID', '昵称', '邮箱', '手机号', '登录账号', '角色', '等级', '类型', '状态', '标签', '成长值', '禁言至', '禁言原因', '封禁原因', '最近登录', '最近活跃', '备注', '注册时间']), 'text/csv; charset=utf-8', 'tenant-users.csv');
  }
  if (seg[0] === 'batch' && method === 'POST') {
    requirePerm(auth, 'tenant.users.batch'); const body = await readJson(request);
    if (Array.isArray(body.ids) && body.ids.length > 500) fail(400, 'too_many_items', { field: 'ids', limit: 500 });
    const ids = Array.isArray(body.ids) ? Array.from(new Set(body.ids.map((x) => str(x, 80)).filter(Boolean))).slice(0, 500) : []; if (!ids.length) fail(400, 'ids_required');
    const action = str(body.action, 30); const reason = requireReason(body); const ts = now(); let changed = 0; const errors = [];
    if (!['disable', 'enable', 'mute', 'assign_role', 'tag'].includes(action)) fail(400, 'unknown_action');
    if (action === 'assign_role') { const batchRole = await tenantRoleById(db, tenantId, str(body.roleId, 80)); if (!batchRole) fail(400, 'role_invalid'); }
    const batchMuteDays = action === 'mute' ? parseMuteDurationDays(body.durationDays) : null;
    if (action === 'tag' && Array.isArray(body.tags) && body.tags.some((x) => typeof x !== 'string' && typeof x !== 'number')) fail(400, 'invalid_value', { fields: ['tags'] });
    if (action === 'tag' && (Array.isArray(body.tags) ? body.tags.length : String(body.tags == null ? '' : body.tags).split(',').length) > 100) fail(400, 'too_many_items', { field: 'tags', limit: 100 });
    if (action === 'tag' && !normalizeTags(body.tags).length) fail(400, 'tags_required', { message: '批量打标签至少需要一个标签' });
    for (const id of ids) {
      const u = await first(db, 'SELECT * FROM mt_tenant_users WHERE id=? AND tenant_id=? AND deleted_at IS NULL', id, tenantId); if (!u) { errors.push({ id, error: 'not_found' }); continue; }
      const ts = Math.max(now(), Number(u.updated_at || 0) + 1);
      try {
        await assertCanGrantUserRoles(db, auth, tenantId, u.id, u.role_id);
        if (action === 'disable') {
          if (id === auth.userId) throw new Error('cannot_disable_self');
          if (u.status === 'banned') throw new Error('use_unban_action');
          if (u.status === 'disabled') continue;
          const targetIsAdmin = await isTenantAdminMember(db, tenantId, id);
          let disUpd;
          if (targetIsAdmin) {
            disUpd = await run(db, "UPDATE mt_tenant_users SET status=?, updated_at=? WHERE id=? AND tenant_id=? AND deleted_at IS NULL AND status=? AND (SELECT COUNT(*) FROM mt_tenant_users u WHERE u.tenant_id=? AND u.status='active' AND u.deleted_at IS NULL AND (u.role_id IN (SELECT id FROM mt_roles WHERE scope='tenant' AND tenant_id=u.tenant_id AND role_key='tenant_admin') OR EXISTS (SELECT 1 FROM mt_tenant_user_roles ur JOIN mt_roles rr ON rr.id=ur.role_id AND rr.scope='tenant' AND rr.tenant_id=u.tenant_id WHERE ur.user_id=u.id AND rr.role_key='tenant_admin'))) > 1", 'disabled', ts, id, tenantId, u.status, tenantId);
            if (!disUpd || !disUpd.meta || Number(disUpd.meta.changes) !== 1) throw new Error('cannot_disable_last_admin');
          } else {
            disUpd = await run(db, 'UPDATE mt_tenant_users SET status=?, updated_at=? WHERE id=? AND tenant_id=? AND deleted_at IS NULL AND status=?', 'disabled', ts, id, tenantId, u.status);
            if (!disUpd || !disUpd.meta || Number(disUpd.meta.changes) !== 1) throw new Error('user_state_changed');
          }
          await revokeSessions(db, 'tenant', id);
          await invalidatePublicPasswordResets(db, tenantId, id);
        }
        else if (action === 'enable') {
          if (u.status === 'banned') throw new Error('use_unban_action');
          if (u.status === 'active') continue;
          const enUpd = await run(db, 'UPDATE mt_tenant_users SET status=?, updated_at=? WHERE id=? AND tenant_id=? AND deleted_at IS NULL AND status=?', 'active', ts, id, tenantId, u.status);
          if (!enUpd || !enUpd.meta || Number(enUpd.meta.changes) !== 1) throw new Error('user_state_changed');
        }
        else if (action === 'mute') { if (id === auth.userId) throw new Error('cannot_mute_self'); const days = batchMuteDays; const muteUpd = await run(db, 'UPDATE mt_tenant_users SET muted_until=?, mute_reason=?, updated_at=? WHERE id=? AND tenant_id=? AND deleted_at IS NULL', days === 0 ? null : ts + days * 86400000, reason, ts, id, tenantId); if (!muteUpd || !muteUpd.meta || Number(muteUpd.meta.changes) !== 1) throw new Error('user_state_changed'); await queueNotification(db, { scope: 'tenant', tenantId, userId: id, type: 'muted', title: '您已被禁言', body: '原因：' + reason + (days === 0 ? '（永久）' : '（' + days + ' 天）') }); }
        else if (action === 'assign_role') {
          const role = await tenantRoleById(db, tenantId, body.roleId); if (!role) throw new Error('role_invalid');
          if (id === auth.userId && role.id !== u.role_id) throw new Error('cannot_change_own_role');
          const oldRole = await first(db, 'SELECT role_key FROM mt_roles WHERE id=? AND scope=?', u.role_id || '', 'tenant');
          const callerAdmin = !!(auth.isSuper || (auth.permissions && auth.permissions['*']));
          if ((role.role_key === 'tenant_admin' || (oldRole && oldRole.role_key === 'tenant_admin')) && role.role_key !== (oldRole && oldRole.role_key) && !callerAdmin) throw new Error('tenant_admin_required');
          await assertCanGrantRole(db, auth, role);
          const demoting = !!(oldRole && oldRole.role_key === 'tenant_admin' && role.role_key !== 'tenant_admin' && u.status === 'active');
          let nextType = u.user_type || 'reader';
          if (role.role_key === 'tenant_admin') nextType = 'admin';
          else if (role.role_key === 'tenant_reader') nextType = 'reader';
          else if (!u.user_type || nextType === 'reader' || nextType === 'author') nextType = userTypeForRoleKey(role.role_key);
          if (u.role_id === role.id && (u.user_type || 'reader') === nextType) continue;
          const roleSql = demoting
            ? "UPDATE mt_tenant_users SET role_id=?, user_type=?, updated_at=? WHERE id=? AND tenant_id=? AND deleted_at IS NULL AND role_id=? AND status=? AND (SELECT COUNT(*) FROM mt_tenant_users u WHERE u.tenant_id=? AND u.status='active' AND u.deleted_at IS NULL AND (u.role_id IN (SELECT id FROM mt_roles WHERE scope='tenant' AND tenant_id=u.tenant_id AND role_key='tenant_admin') OR EXISTS (SELECT 1 FROM mt_tenant_user_roles ur JOIN mt_roles rr ON rr.id=ur.role_id AND rr.scope='tenant' AND rr.tenant_id=u.tenant_id WHERE ur.user_id=u.id AND rr.role_key='tenant_admin'))) > 1"
            : 'UPDATE mt_tenant_users SET role_id=?, user_type=?, updated_at=? WHERE id=? AND tenant_id=? AND deleted_at IS NULL AND role_id=? AND status=?';
          const roleArgs = demoting ? [role.id, nextType, ts, id, tenantId, u.role_id, u.status, tenantId] : [role.id, nextType, ts, id, tenantId, u.role_id || '', u.status];
          const roleResults = await db.batch([
            db.prepare(roleSql).bind(...roleArgs),
            db.prepare('DELETE FROM mt_tenant_user_roles WHERE user_id=? AND role_id=? AND EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=? AND tenant_id=? AND role_id=?)').bind(id, u.role_id || '', id, tenantId, role.id),
            db.prepare('INSERT OR IGNORE INTO mt_tenant_user_roles (user_id, role_id, created_at) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=? AND tenant_id=? AND role_id=?)').bind(id, role.id, ts, id, tenantId, role.id)
          ]);
          const roleUpd = roleResults[0];
          if (!roleUpd || !roleUpd.meta || Number(roleUpd.meta.changes) !== 1) throw new Error(demoting ? 'cannot_demote_last_admin' : 'user_state_changed');
          if (u.role_id !== role.id || nextType !== u.user_type) await revokeSessions(db, 'tenant', id);
        }
        else if (action === 'tag') {
          if (Array.isArray(body.tags) && body.tags.some((x) => typeof x !== 'string' && typeof x !== 'number')) throw new Error('invalid_value');
          const tags = normalizeTags(body.tags); const cur = normalizeTags(safeJson(u.tags_json, [])); const next = normalizeTags(cur.concat(tags));
          if (JSON.stringify(next) === JSON.stringify(cur)) { continue; }
          const tagTs = Math.max(now(), Number(u.updated_at || 0) + 1);
          const tagStmts = [db.prepare('UPDATE mt_tenant_users SET tags_json=?, updated_at=? WHERE id=? AND tenant_id=? AND deleted_at IS NULL').bind(JSON.stringify(next), tagTs, id, tenantId)];
          const tagIds = [];
          for (const name of next) {
            const existingTag = await first(db, 'SELECT id FROM mt_user_tags WHERE tenant_id=? AND name=?', tenantId, name);
            const tid = existingTag ? existingTag.id : ('tag_' + (await sha256Hex(tenantId + ':tag:' + name)).slice(0, 24));
            tagIds.push(tid);
            tagStmts.push(db.prepare('INSERT OR IGNORE INTO mt_user_tags (id, tenant_id, name, kind, rule_json, status, created_at, updated_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=? AND tenant_id=? AND deleted_at IS NULL AND updated_at=?)').bind(tid, tenantId, name, 'manual', '{}', 'active', tagTs, tagTs, id, tenantId, tagTs));
          }
          tagStmts.push(db.prepare('DELETE FROM mt_user_tag_links WHERE tenant_id=? AND user_id=? AND EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=? AND tenant_id=? AND deleted_at IS NULL AND updated_at=?)').bind(tenantId, id, id, tenantId, tagTs));
          for (const tid of tagIds) tagStmts.push(db.prepare('INSERT OR IGNORE INTO mt_user_tag_links (tenant_id, user_id, tag_id, created_at) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=? AND tenant_id=? AND deleted_at IS NULL AND updated_at=?)').bind(tenantId, id, tid, tagTs, id, tenantId, tagTs));
          const tagResults = await db.batch(tagStmts);
          if (!tagResults[0] || !tagResults[0].meta || Number(tagResults[0].meta.changes) !== 1) throw new Error('user_state_changed');
        }
        else throw new Error('unknown_action');
        changed++;
      } catch (e) { errors.push({ id, error: e.message }); }
    }
    await audit(db, auth, 'user.batch.' + action, 'tenant_user', '', '批量操作用户', reason, null, { ids, changed, errors }, { ipHash: await ipHash(request, env) });
    return respond(request, 'POST', { ok: true, changed, errors });
  }
  if (!seg.length) {
    if (method === 'GET') {
      requirePerm(auth, 'tenant.users.view'); const { page, pageSize, offset } = pageParams(url, 20);
      const { whereSql, args } = buildTenantUserWhere(url, tenantId);
      const total = Number((await first(db, 'SELECT COUNT(*) AS c FROM mt_tenant_users u ' + whereSql, ...args))?.c || 0);
      const rows = await all(db, "SELECT u.*, r.name AS role_name FROM mt_tenant_users u LEFT JOIN mt_roles r ON r.id=u.role_id AND r.scope='tenant' AND r.tenant_id=u.tenant_id " + whereSql + ' ORDER BY COALESCE(u.last_active_at, u.created_at) DESC LIMIT ? OFFSET ?', ...args, pageSize, offset);
      return respond(request, 'GET', { ok: true, users: rows.map(serializeTenantUser), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) });
    }
    if (method === 'POST') {
      requirePerm(auth, 'tenant.users.create'); const body = await readJson(request); ensureStringFields(body, ['reason']);
      if (typeof body.email !== 'string' || typeof body.nickname !== 'string') fail(400, 'email_nickname_required');
      const email = str(body.email, 200).toLowerCase(); const nickname = str(body.nickname, 80); if (!email || !nickname) fail(400, 'email_nickname_required');
      if (!validAdminEmail(email)) fail(400, 'invalid_email');
      if (await first(db, 'SELECT id FROM mt_tenant_users WHERE tenant_id=? AND lower(email)=?', tenantId, email)) fail(409, 'email_exists');
      let role = body.roleId ? await tenantRoleById(db, tenantId, body.roleId) : await defaultReaderRole(db, tenantId); if (!role) fail(400, 'role_required');
      const callerAdmin = !!(auth.isSuper || (auth.permissions && auth.permissions['*']));
      if (role.role_key === 'tenant_admin' && !callerAdmin) fail(403, 'tenant_admin_required');
      await assertCanGrantRole(db, auth, role);
      const loginName = str(body.loginName !== undefined ? body.loginName : body.login, 80);
      if (loginName && !/^[A-Za-z0-9_.-]{3,32}$/.test(loginName)) fail(400, 'login_name_invalid', { message: '登录账号需为 3-32 位字母、数字、点、下划线或连字符' });
      const pwd = str(body.password, 200) || strongPassword(); const id = uuid(); const ts = now();
      if (body.password) assertPasswordPolicy(pwd, { email, nickname, username: loginName });
      if (Array.isArray(body.tags) && body.tags.some((x) => typeof x !== 'string' && typeof x !== 'number')) fail(400, 'invalid_value', { fields: ['tags'] });
      if ((Array.isArray(body.tags) ? body.tags.length : String(body.tags == null ? '' : body.tags).split(',').length) > 100) fail(400, 'too_many_items', { field: 'tags', limit: 100 });
      const tags = normalizeTags(body.tags);
      if (body.phone !== undefined && typeof body.phone !== 'string') fail(400, 'invalid_value', { fields: ['phone'] });
      if (body.remark !== undefined && typeof body.remark !== 'string') fail(400, 'invalid_value', { fields: ['remark'] });
      const phone = str(body.phone, 40);
      if (loginName && await first(db, 'SELECT id FROM mt_tenant_users WHERE tenant_id=? AND lower(COALESCE(login_name,\'\'))=lower(?) AND deleted_at IS NULL', tenantId, loginName)) fail(409, 'login_name_exists');
      let userType = normalizeUserType(body.userType, '');
      if (role.role_key === 'tenant_admin') userType = 'admin';
      else if (role.role_key === 'tenant_reader') userType = 'reader';
      else if (!userType || userType === 'reader') userType = userTypeForRoleKey(role.role_key);
      if (body.growthValue !== undefined && (body.growthValue === null || body.growthValue === '' || typeof body.growthValue === 'boolean' || !Number.isFinite(Number(body.growthValue)))) fail(400, 'invalid_number', { fields: ['growthValue'] });
      const levelId = await assertTenantLevel(db, tenantId, str(body.levelId, 80));
      const userQuotaLimit = await tenantQuotaLimit(db, tenantId, 'users');
      const userPwdHash = await hashPassword(pwd);
      const userWhere = []; const userExtraArgs = [];
      if (userQuotaLimit !== null) { userWhere.push('(SELECT COUNT(*) FROM mt_tenant_users WHERE tenant_id=? AND deleted_at IS NULL) < ?'); userExtraArgs.push(tenantId, userQuotaLimit); }
      if (loginName) { userWhere.push("NOT EXISTS (SELECT 1 FROM mt_tenant_users WHERE tenant_id=? AND lower(COALESCE(login_name,''))=lower(?) AND deleted_at IS NULL)"); userExtraArgs.push(tenantId, loginName); }
      const userInsertSql = 'INSERT INTO mt_tenant_users (id, tenant_id, nickname, email, phone, login_name, password_hash, role_id, user_type, status, must_change_password, tags_json, level_id, growth_value, remark, invited_by, created_at, updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?' + (userWhere.length ? ' WHERE ' + userWhere.join(' AND ') : '');
      const userInsertArgs = [id, tenantId, nickname, email, phone, loginName, userPwdHash, role.id, userType, 'active', 1, JSON.stringify(tags), levelId, Math.max(0, int(body.growthValue, 0)), str(body.remark, 500), auth.userId, ts, ts];
      userInsertArgs.push(...userExtraArgs);
      try {
        const createStmts = [
          db.prepare(userInsertSql).bind(...userInsertArgs),
          db.prepare('INSERT OR IGNORE INTO mt_tenant_user_roles (user_id, role_id, created_at) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=?)').bind(id, role.id, ts, id)
        ];
        for (const name of Array.from(new Set(tags)).slice(0, 100)) {
          const existingTag = await first(db, 'SELECT id FROM mt_user_tags WHERE tenant_id=? AND name=?', tenantId, name);
          const tid = existingTag ? existingTag.id : ('tag_' + (await sha256Hex(tenantId + ':tag:' + name)).slice(0, 24));
          createStmts.push(db.prepare('INSERT OR IGNORE INTO mt_user_tags (id, tenant_id, name, kind, rule_json, status, created_at, updated_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=?)').bind(tid, tenantId, name, 'manual', '{}', 'active', ts, ts, id));
          createStmts.push(db.prepare('INSERT OR IGNORE INTO mt_user_tag_links (tenant_id, user_id, tag_id, created_at) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=?)').bind(tenantId, id, tid, ts, id));
        }
        const createResults = await db.batch(createStmts);
        const userIns = createResults[0];
        if ((userQuotaLimit !== null || loginName) && (!userIns || !userIns.meta || Number(userIns.meta.changes) !== 1)) {
          if (loginName && await first(db, 'SELECT id FROM mt_tenant_users WHERE tenant_id=? AND lower(COALESCE(login_name,\'\'))=lower(?) AND deleted_at IS NULL', tenantId, loginName)) fail(409, 'login_name_exists');
          if (userQuotaLimit !== null) fail(409, 'quota_exceeded', { resource: 'users', limit: userQuotaLimit });
          fail(409, 'user_state_changed');
        }
      } catch (e) {
        if (e instanceof HttpError) throw e;
        if (/unique|constraint/i.test(String(e && e.message ? e.message : e))) fail(409, 'email_exists');
        throw e;
      }
      await audit(db, auth, 'user.create', 'tenant_user', id, nickname, str(body.reason, 300), null, { email, roleId: role.id }, { ipHash: await ipHash(request, env) });
      await queueNotification(db, { scope: 'tenant', tenantId, userId: id, email, channel: 'email', type: 'user_created', title: '账号已创建', body: '管理员已为您创建账号，首次登录必须修改密码' });
      return respond(request, 'POST', { ok: true, user: serializeTenantUser(await first(db, "SELECT u.*, r.name AS role_name FROM mt_tenant_users u LEFT JOIN mt_roles r ON r.id=u.role_id AND r.scope='tenant' AND r.tenant_id=u.tenant_id WHERE u.id=?", id)), temporaryPassword: pwd });
    }
    fail(405, 'method_not_allowed');
  }
  const id = seg[0]; const row = await first(db, 'SELECT * FROM mt_tenant_users WHERE id=? AND tenant_id=? AND deleted_at IS NULL', id, tenantId); if (!row) fail(404, 'user_not_found');
  if (!seg[1] && method === 'GET') {
    requirePerm(auth, 'tenant.users.view');
    const roles = await all(db, `SELECT DISTINCT r.id, r.name, r.role_key FROM (
      SELECT ur.role_id AS rid FROM mt_tenant_user_roles ur WHERE ur.user_id=?
      UNION
      SELECT ? AS rid
      UNION
      SELECT g.role_id AS rid FROM mt_temp_grants g WHERE g.tenant_id=? AND g.user_id=? AND g.revoked_at IS NULL AND g.expires_at>? AND g.role_id<>''
    ) x JOIN mt_roles r ON r.id=x.rid AND r.scope='tenant' AND r.tenant_id=? AND r.status='active'`, id, row.role_id || '', tenantId, id, now(), tenantId);
    const tempGrants = await all(db, `SELECT g.id, g.role_id, g.permission_key, g.reason, g.expires_at, r.name AS role_name
      FROM mt_temp_grants g LEFT JOIN mt_roles r ON r.id=g.role_id AND r.scope='tenant' AND r.tenant_id=?
      WHERE g.tenant_id=? AND g.user_id=? AND g.revoked_at IS NULL AND g.expires_at>? AND (g.permission_key<>'' OR r.status='active') ORDER BY g.created_at DESC`, tenantId, tenantId, id, now());
    const logs = await all(db, "SELECT id, actor_name, action, object_label, reason, created_at FROM mt_audit_logs WHERE tenant_id=? AND object_id=? ORDER BY created_at DESC LIMIT 20", tenantId, id);
    return respond(request, 'GET', { ok: true, user: serializeTenantUser(Object.assign({}, row, { role_name: (await first(db, "SELECT name FROM mt_roles WHERE id=? AND scope='tenant' AND tenant_id=?", row.role_id, tenantId))?.name || '' })), roles, tempGrants: tempGrants.map((g) => ({ id: g.id, roleId: g.role_id, roleName: g.role_name || '', permissionKey: g.permission_key || '', reason: g.reason || '', expiresAt: g.expires_at })), logs });
  }
  if (seg[1] === 'actions' && method === 'POST') {
    const body = await readJson(request); const action = str(body.action, 30); const reason = requireReason(body); const ts = Math.max(now(), Number(row.updated_at || 0) + 1); const ip = await ipHash(request, env);
    await assertCanGrantUserRoles(db, auth, tenantId, id, row.role_id);
    const before = { status: row.status, mutedUntil: row.muted_until, banReason: row.ban_reason };
    if (action === 'set_password') {
      requirePerm(auth, 'tenant.users.reset_password');
      if (id === auth.userId) fail(400, 'cannot_reset_own_password', { message: '请使用编辑表单或修改密码，避免重置自己后当前会话立即失效' });
      const pwd = strongPassword(); const userPwd = await hashPassword(pwd);
      const userPwdUpd = await run(db, 'UPDATE mt_tenant_users SET password_hash=?, must_change_password=1, updated_at=? WHERE id=? AND tenant_id=? AND deleted_at IS NULL', userPwd, ts, id, tenantId);
      if (!userPwdUpd || !userPwdUpd.meta || Number(userPwdUpd.meta.changes) !== 1) fail(404, 'user_not_found');
      await revokeSessions(db, 'tenant', id);
      await invalidatePublicPasswordResets(db, tenantId, id);
      await audit(db, auth, 'user.reset_password', 'tenant_user', id, row.nickname, reason, null, { userId: id }, { ipHash: ip });
      await queueNotification(db, { scope: 'tenant', tenantId, userId: id, email: row.email, channel: 'email', type: 'password_reset', title: '密码已重置', body: '管理员已重置您的密码，首次登录必须修改' });
      return respond(request, 'POST', { ok: true, temporaryPassword: pwd });
    }
    if (action === 'disable' || action === 'enable') {
      requirePerm(auth, 'tenant.users.toggle');
      if (action === 'disable' && id === auth.userId) fail(400, 'cannot_disable_self');
      if (action === 'disable' && row.status === 'banned') fail(409, 'use_unban_action');
      if (action === 'enable' && row.status === 'banned') fail(409, 'use_unban_action');
      if (action === 'disable' && row.status === 'disabled') fail(409, 'state_not_allowed');
      if (action === 'enable' && row.status === 'active') fail(409, 'state_not_allowed');
      const next = action === 'disable' ? 'disabled' : 'active';
      let userUpd;
      if (action === 'disable') {
        const targetIsAdmin = await isTenantAdminMember(db, tenantId, id);
        if (targetIsAdmin) {
          userUpd = await run(db, "UPDATE mt_tenant_users SET status=?, updated_at=? WHERE id=? AND status=? AND (SELECT COUNT(*) FROM mt_tenant_users u WHERE u.tenant_id=? AND u.status='active' AND u.deleted_at IS NULL AND (u.role_id IN (SELECT id FROM mt_roles WHERE scope='tenant' AND tenant_id=u.tenant_id AND role_key='tenant_admin') OR EXISTS (SELECT 1 FROM mt_tenant_user_roles ur JOIN mt_roles rr ON rr.id=ur.role_id AND rr.scope='tenant' AND rr.tenant_id=u.tenant_id WHERE ur.user_id=u.id AND rr.role_key='tenant_admin'))) > 1", next, ts, id, row.status, tenantId);
          if (!userUpd || !userUpd.meta || Number(userUpd.meta.changes) !== 1) fail(409, 'cannot_disable_last_admin');
        } else {
          userUpd = await run(db, 'UPDATE mt_tenant_users SET status=?, updated_at=? WHERE id=? AND tenant_id=? AND status=? AND deleted_at IS NULL', next, ts, id, tenantId, row.status);
          if (!userUpd || !userUpd.meta || Number(userUpd.meta.changes) !== 1) fail(409, 'user_state_changed');
        }
      } else {
        userUpd = await run(db, 'UPDATE mt_tenant_users SET status=?, updated_at=? WHERE id=? AND tenant_id=? AND status=? AND deleted_at IS NULL', next, ts, id, tenantId, row.status);
        if (!userUpd || !userUpd.meta || Number(userUpd.meta.changes) !== 1) fail(409, 'user_state_changed');
      }
      if (next !== 'active') {
        await revokeSessions(db, 'tenant', id);
        await invalidatePublicPasswordResets(db, tenantId, id);
      }
      await audit(db, auth, 'user.' + (action === 'unban' ? 'unban' : action), 'tenant_user', id, row.nickname, reason, before, { status: next }, { ipHash: ip });
      return respond(request, 'POST', { ok: true, status: next });
    }
    if (action === 'mute' || action === 'unmute') {
      requirePerm(auth, 'tenant.users.mute');
      if (action === 'mute' && id === auth.userId) fail(400, 'cannot_mute_self');
      if (action === 'unmute') {
        const unmuteUpd = await run(db, 'UPDATE mt_tenant_users SET muted_until=NULL, mute_reason=?, updated_at=? WHERE id=? AND tenant_id=? AND deleted_at IS NULL', '', ts, id, tenantId);
        if (!unmuteUpd || !unmuteUpd.meta || Number(unmuteUpd.meta.changes) !== 1) fail(404, 'user_not_found');
        await audit(db, auth, 'user.unmute', 'tenant_user', id, row.nickname, reason, before, { mutedUntil: null }, { ipHash: ip });
        return respond(request, 'POST', { ok: true });
      }
      const days = parseMuteDurationDays(body.durationDays);
      const until = days === 0 ? null : ts + days * 86400000;
      const muteUpd = await run(db, 'UPDATE mt_tenant_users SET muted_until=?, mute_reason=?, updated_at=? WHERE id=? AND tenant_id=? AND deleted_at IS NULL', until, reason, ts, id, tenantId);
      if (!muteUpd || !muteUpd.meta || Number(muteUpd.meta.changes) !== 1) fail(404, 'user_not_found');
      await queueNotification(db, { scope: 'tenant', tenantId, userId: id, type: 'muted', title: '您已被禁言', body: '原因：' + reason + (days === 0 ? '（永久）' : '（' + days + ' 天）') });
      await audit(db, auth, 'user.mute', 'tenant_user', id, row.nickname, reason, before, { mutedUntil: until }, { ipHash: ip });
      return respond(request, 'POST', { ok: true, mutedUntil: until });
    }
  if (action === 'ban' || action === 'unban') {
      requirePerm(auth, 'tenant.users.ban');
      if (action === 'ban' && id === auth.userId) fail(400, 'cannot_ban_self');
      const next = action === 'ban' ? 'banned' : 'active';
      let banUpd;
      if (action === 'ban') {
        const targetIsAdmin = await isTenantAdminMember(db, tenantId, id);
        if (targetIsAdmin) {
          banUpd = await run(db, "UPDATE mt_tenant_users SET status=?, ban_reason=?, updated_at=? WHERE id=? AND status=? AND (SELECT COUNT(*) FROM mt_tenant_users u WHERE u.tenant_id=? AND u.status='active' AND u.deleted_at IS NULL AND (u.role_id IN (SELECT id FROM mt_roles WHERE scope='tenant' AND tenant_id=u.tenant_id AND role_key='tenant_admin') OR EXISTS (SELECT 1 FROM mt_tenant_user_roles ur JOIN mt_roles rr ON rr.id=ur.role_id AND rr.scope='tenant' AND rr.tenant_id=u.tenant_id WHERE ur.user_id=u.id AND rr.role_key='tenant_admin'))) > 1", next, reason, ts, id, row.status, tenantId);
          if (!banUpd || !banUpd.meta || Number(banUpd.meta.changes) !== 1) fail(409, 'cannot_ban_last_admin');
        } else {
          banUpd = await run(db, 'UPDATE mt_tenant_users SET status=?, ban_reason=?, updated_at=? WHERE id=? AND tenant_id=? AND status=? AND deleted_at IS NULL', next, reason, ts, id, tenantId, row.status);
          if (!banUpd || !banUpd.meta || Number(banUpd.meta.changes) !== 1) fail(409, 'user_state_changed');
        }
        await revokeSessions(db, 'tenant', id);
        await invalidatePublicPasswordResets(db, tenantId, id);
      } else {
        if (row.status !== 'banned') fail(409, 'state_not_allowed');
        banUpd = await run(db, 'UPDATE mt_tenant_users SET status=?, ban_reason=?, updated_at=? WHERE id=? AND tenant_id=? AND status=? AND deleted_at IS NULL', next, '', ts, id, tenantId, row.status);
        if (!banUpd || !banUpd.meta || Number(banUpd.meta.changes) !== 1) fail(409, 'user_state_changed');
      }
      await queueNotification(db, { scope: 'tenant', tenantId, userId: id, type: 'account_' + action, title: action === 'ban' ? '账号已被封禁' : '账号已解封', body: action === 'ban' ? '原因：' + reason : '您的账号已恢复' });
      await audit(db, auth, 'user.' + action, 'tenant_user', id, row.nickname, reason, before, { status: next, banReason: action === 'ban' ? reason : '' }, { ipHash: ip });
      return respond(request, 'POST', { ok: true, status: next });
    }
    fail(400, 'unknown_action');
  }
  if (!seg[1] && method === 'PATCH') {
    requirePerm(auth, 'tenant.users.edit'); const body = await readJson(request); ensureStringFields(body, ['reason']);
    await assertCanGrantUserRoles(db, auth, tenantId, id, row.role_id);
    const email = body.email !== undefined ? str(body.email, 200).toLowerCase() : row.email;
    if (body.email !== undefined && !validAdminEmail(email)) fail(400, 'invalid_email');
    if (email !== row.email && await first(db, 'SELECT id FROM mt_tenant_users WHERE tenant_id=? AND lower(email)=? AND id<>?', tenantId, email, id)) fail(409, 'email_exists');
    let roleId = row.role_id;
    let demoteLastGuard = false;
    if (body.roleId !== undefined && body.roleId !== row.role_id) {
      if (id === auth.userId) fail(400, 'cannot_change_own_role');
      const role = await tenantRoleById(db, tenantId, body.roleId); if (!role) fail(400, 'role_invalid');
      const oldRole = await first(db, 'SELECT role_key FROM mt_roles WHERE id=? AND scope=?', row.role_id || '', 'tenant');
      const callerAdmin = !!(auth.isSuper || (auth.permissions && auth.permissions['*']));
      if ((role.role_key === 'tenant_admin' || (oldRole && oldRole.role_key === 'tenant_admin')) && role.role_key !== (oldRole && oldRole.role_key) && !callerAdmin) fail(403, 'tenant_admin_required');
      await assertCanGrantRole(db, auth, role);
      if (oldRole && oldRole.role_key === 'tenant_admin' && role.role_key !== 'tenant_admin' && row.status === 'active' && !row.deleted_at) {
        const count = await tenantAdminCount(db, tenantId);
        if (count <= 1) fail(400, 'cannot_demote_last_admin');
        demoteLastGuard = true;
      }
      roleId = role.id;
    }
    if (body.tags !== undefined && Array.isArray(body.tags) && body.tags.some((x) => typeof x !== 'string' && typeof x !== 'number')) fail(400, 'invalid_value', { fields: ['tags'] });
    if (body.tags !== undefined && (Array.isArray(body.tags) ? body.tags.length : String(body.tags == null ? '' : body.tags).split(',').length) > 100) fail(400, 'too_many_items', { field: 'tags', limit: 100 });
    const tags = body.tags !== undefined ? normalizeTags(body.tags) : safeJson(row.tags_json, []);
    const roleChanged = body.roleId !== undefined && roleId !== row.role_id;
    let nextUserType = body.userType !== undefined ? normalizeUserType(body.userType, row.user_type || 'reader') : (row.user_type || 'reader');
    const roleForType = await first(db, 'SELECT role_key FROM mt_roles WHERE id=? AND scope=? AND tenant_id=?', roleId || '', 'tenant', tenantId);
    const roleKeyNow = roleForType ? String(roleForType.role_key || '') : '';
    if (roleKeyNow === 'tenant_admin') nextUserType = 'admin';
    else if (roleKeyNow === 'tenant_reader') nextUserType = 'reader';
    else if (!body.userType || nextUserType === 'reader' || (roleChanged && nextUserType === 'author')) nextUserType = userTypeForRoleKey(roleKeyNow);
    const nextLevelId = body.levelId !== undefined ? await assertTenantLevel(db, tenantId, str(body.levelId, 80)) : row.level_id;
    if (body.nickname !== undefined && (typeof body.nickname !== 'string' || !str(body.nickname, 80))) fail(400, 'nickname_required');
    if (body.phone !== undefined && typeof body.phone !== 'string') fail(400, 'invalid_value', { fields: ['phone'] });
    if (body.remark !== undefined && typeof body.remark !== 'string') fail(400, 'invalid_value', { fields: ['remark'] });
    if (body.growthValue !== undefined && (body.growthValue === null || body.growthValue === '' || typeof body.growthValue === 'boolean' || !Number.isFinite(Number(body.growthValue)))) fail(400, 'invalid_number', { fields: ['growthValue'] });
    const nextLoginName = body.loginName !== undefined || body.login !== undefined ? str(body.loginName !== undefined ? body.loginName : body.login, 80) : (row.login_name || '');
    if ((body.loginName !== undefined || body.login !== undefined) && nextLoginName && nextLoginName !== (row.login_name || '') && !/^[A-Za-z0-9_.-]{3,32}$/.test(nextLoginName)) fail(400, 'login_name_invalid', { message: '登录账号需为 3-32 位字母、数字、点、下划线或连字符' });
    if (body.password) {
      requirePerm(auth, 'tenant.users.reset_password');
      assertPasswordPolicy(str(body.password, 200), { email, nickname: body.nickname !== undefined ? str(body.nickname, 80) : row.nickname, username: nextLoginName });
    }
    const nextPasswordHash = body.password ? await hashPassword(str(body.password, 200)) : null;
    const nextPhone = body.phone !== undefined ? str(body.phone, 40) : (row.phone || '');
    if (nextLoginName && await first(db, 'SELECT id FROM mt_tenant_users WHERE tenant_id=? AND id<>? AND lower(COALESCE(login_name,\'\'))=lower(?) AND deleted_at IS NULL', tenantId, id, nextLoginName)) fail(409, 'login_name_exists');
    const patchTs = Math.max(now(), Number(row.updated_at || 0) + 1);
    let patchSql = 'UPDATE mt_tenant_users SET nickname=?, email=?, phone=?, login_name=?, role_id=?, user_type=?, level_id=?, growth_value=?, remark=?, tags_json=?, updated_at=?' + (nextPasswordHash ? ', password_hash=?, must_change_password=' + (id === auth.userId ? '0' : '1') : '') + ' WHERE id=? AND COALESCE(role_id,\'\')=? AND status=? AND tenant_id=? AND deleted_at IS NULL AND updated_at=?';
    const patchArgs = [body.nickname !== undefined ? str(body.nickname, 80) : row.nickname, email, nextPhone, nextLoginName, roleId, nextUserType, nextLevelId, body.growthValue !== undefined ? Math.max(0, int(body.growthValue, row.growth_value)) : row.growth_value, body.remark !== undefined ? str(body.remark, 500) : row.remark, JSON.stringify(tags), patchTs];
    if (nextPasswordHash) patchArgs.push(nextPasswordHash);
    patchArgs.push(id, row.role_id || '', row.status, tenantId, row.updated_at);
    if (demoteLastGuard) {
      patchSql += " AND (SELECT COUNT(*) FROM mt_tenant_users u WHERE u.tenant_id=? AND u.status='active' AND u.deleted_at IS NULL AND (u.role_id IN (SELECT id FROM mt_roles WHERE scope='tenant' AND tenant_id=u.tenant_id AND role_key='tenant_admin') OR EXISTS (SELECT 1 FROM mt_tenant_user_roles ur JOIN mt_roles rr ON rr.id=ur.role_id AND rr.scope='tenant' AND rr.tenant_id=u.tenant_id WHERE ur.user_id=u.id AND rr.role_key='tenant_admin'))) > 1";
      patchArgs.push(tenantId);
    }
    if (nextLoginName) {
      patchSql += " AND NOT EXISTS (SELECT 1 FROM mt_tenant_users WHERE tenant_id=? AND id<>? AND lower(COALESCE(login_name,''))=lower(?) AND deleted_at IS NULL)";
      patchArgs.push(tenantId, id, nextLoginName);
    }
    const roleLinkChanged = body.roleId !== undefined && roleId !== row.role_id;
    const tagsChanged = body.tags !== undefined;
    let patchUpd;
    const patchBatch = [];
    try {
      if (roleLinkChanged || tagsChanged) {
        patchBatch.push(db.prepare(patchSql).bind(...patchArgs));
        if (tagsChanged) {
          const tagIds = [];
          for (const name of Array.from(new Set(tags)).slice(0, 100)) {
            const existingTag = await first(db, 'SELECT id FROM mt_user_tags WHERE tenant_id=? AND name=?', tenantId, name);
            const tid = existingTag ? existingTag.id : ('tag_' + (await sha256Hex(tenantId + ':tag:' + name)).slice(0, 24));
            tagIds.push(tid);
            patchBatch.push(db.prepare('INSERT OR IGNORE INTO mt_user_tags (id, tenant_id, name, kind, rule_json, status, created_at, updated_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=? AND tenant_id=? AND updated_at=?)').bind(tid, tenantId, name, 'manual', '{}', 'active', patchTs, patchTs, id, tenantId, patchTs));
          }
          patchBatch.push(db.prepare('DELETE FROM mt_user_tag_links WHERE tenant_id=? AND user_id=? AND EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=? AND tenant_id=? AND updated_at=?)').bind(tenantId, id, id, tenantId, patchTs));
          for (const tid of tagIds) patchBatch.push(db.prepare('INSERT OR IGNORE INTO mt_user_tag_links (tenant_id, user_id, tag_id, created_at) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=? AND tenant_id=? AND updated_at=?)').bind(tenantId, id, tid, patchTs, id, tenantId, patchTs));
        }
        if (roleLinkChanged) {
          patchBatch.push(db.prepare('DELETE FROM mt_tenant_user_roles WHERE user_id=? AND role_id=? AND EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=? AND tenant_id=? AND role_id=?)').bind(id, row.role_id, id, tenantId, roleId));
          patchBatch.push(db.prepare('INSERT OR IGNORE INTO mt_tenant_user_roles (user_id, role_id, created_at) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=? AND tenant_id=? AND role_id=?)').bind(id, roleId, patchTs, id, tenantId, roleId));
        }
        const patchResults = await db.batch(patchBatch);
        patchUpd = patchResults[0];
      } else {
        patchUpd = await run(db, patchSql, ...patchArgs);
      }
    }
    catch (e) {
      if (/unique|constraint/i.test(String(e && e.message ? e.message : e))) fail(409, 'email_exists');
      throw e;
    }
    if (!patchUpd || !patchUpd.meta || Number(patchUpd.meta.changes) !== 1) {
      if (nextLoginName && await first(db, 'SELECT id FROM mt_tenant_users WHERE tenant_id=? AND id<>? AND lower(COALESCE(login_name,\'\'))=lower(?) AND deleted_at IS NULL', tenantId, id, nextLoginName)) fail(409, 'login_name_exists');
      fail(409, demoteLastGuard ? 'cannot_demote_last_admin' : 'user_state_changed');
    }
    const selfSessionRevoked = roleId !== row.role_id || nextUserType !== row.user_type || !!nextPasswordHash || (body.email !== undefined && email !== row.email);
    let selfReplacementToken = '';
    if (selfSessionRevoked) {
      await revokeSessions(db, 'tenant', id);
      if (id === auth.userId) selfReplacementToken = await issueSession(db, { userType: 'tenant', userId: id, tenantId, request, env });
    }
    if (nextPasswordHash || (body.email !== undefined && email !== row.email)) await invalidatePublicPasswordResets(db, tenantId, id);
    await audit(db, auth, 'user.edit', 'tenant_user', id, body.nickname !== undefined ? str(body.nickname, 80) : row.nickname, str(body.reason, 300), { nickname: row.nickname, email: row.email, roleId: row.role_id, tags: safeJson(row.tags_json, []) }, { email, roleId, tags }, { ipHash: await ipHash(request, env) });
    return respond(request, 'PATCH', { ok: true, token: selfReplacementToken || undefined, user: serializeTenantUser(await first(db, "SELECT u.*, r.name AS role_name FROM mt_tenant_users u LEFT JOIN mt_roles r ON r.id=u.role_id AND r.scope='tenant' AND r.tenant_id=u.tenant_id WHERE u.id=?", id)) });
  }
  if (!seg[1] && method === 'DELETE') {
    requirePerm(auth, 'tenant.users.delete'); if (id === auth.userId) fail(400, 'cannot_delete_self');
    await assertCanGrantUserRoles(db, auth, tenantId, id, row.role_id);
    const body = await readJson(request); const reason = requireReason(body);
    const artCandidates = await all(db, "SELECT id, created_by, data_json FROM mt_records WHERE scope='tenant' AND tenant_id=? AND resource='articles' AND deleted_at IS NULL AND (created_by=? OR data_json LIKE ? ESCAPE '\\')", tenantId, id, likePattern(id));
    let ownedArticles = 0;
    for (const ar of artCandidates) {
      if (ar.created_by === id) { ownedArticles++; continue; }
      let ad = {}; try { ad = JSON.parse(ar.data_json) || {}; } catch (e) { ad = {}; }
      if (String(ad.authorId || '') === id || (Array.isArray(ad.authorIds) && ad.authorIds.map(String).includes(id))) ownedArticles++;
    }
    if (ownedArticles > 0) fail(409, 'user_has_articles', { count: ownedArticles });
    const delTs = now();
    const deletedEmail = 'deleted.' + id + '.' + row.email;
    const isAdminRole = await isTenantAdminMember(db, tenantId, id);
    const delSql = isAdminRole
      ? "UPDATE mt_tenant_users SET deleted_at=?, status=?, email=?, password_hash=?, updated_at=? WHERE id=? AND deleted_at IS NULL AND status=? AND (SELECT COUNT(*) FROM mt_tenant_users u WHERE u.tenant_id=? AND u.status='active' AND u.deleted_at IS NULL AND (u.role_id IN (SELECT id FROM mt_roles WHERE scope='tenant' AND tenant_id=u.tenant_id AND role_key='tenant_admin') OR EXISTS (SELECT 1 FROM mt_tenant_user_roles ur JOIN mt_roles rr ON rr.id=ur.role_id AND rr.scope='tenant' AND rr.tenant_id=u.tenant_id WHERE ur.user_id=u.id AND rr.role_key='tenant_admin'))) > 1"
      : 'UPDATE mt_tenant_users SET deleted_at=?, status=?, email=?, password_hash=?, updated_at=? WHERE id=? AND tenant_id=? AND deleted_at IS NULL AND status=?';
    const delArgs = isAdminRole
      ? [delTs, 'deleted', deletedEmail, '', delTs, id, row.status, tenantId]
      : [delTs, 'deleted', deletedEmail, '', delTs, id, tenantId, row.status];
    const cond = 'EXISTS (SELECT 1 FROM mt_tenant_users WHERE id=? AND tenant_id=? AND deleted_at=? AND status=\'deleted\')';
    const cArgs = [id, tenantId, delTs];
    const lowerEmail = String(row.email || '').toLowerCase();
    await ensureNotificationReads(db);
    const delStmts = [
      db.prepare(delSql).bind(...delArgs),
      db.prepare('UPDATE mt_sessions SET revoked_at=? WHERE user_type=? AND user_id=? AND revoked_at IS NULL AND ' + cond).bind(delTs, 'tenant', id, ...cArgs),
      db.prepare('DELETE FROM mt_tenant_user_roles WHERE user_id=? AND ' + cond).bind(id, ...cArgs),
      db.prepare('DELETE FROM mt_user_tag_links WHERE tenant_id=? AND user_id=? AND ' + cond).bind(tenantId, id, ...cArgs),
      db.prepare('DELETE FROM mt_temp_grants WHERE tenant_id=? AND user_id=? AND ' + cond).bind(tenantId, id, ...cArgs),
      db.prepare('DELETE FROM public_sessions WHERE tenant_id=? AND user_id=? AND ' + cond).bind(tenantId, id, ...cArgs),
      db.prepare('DELETE FROM public_password_resets WHERE tenant_id=? AND user_id=? AND ' + cond).bind(tenantId, id, ...cArgs),
      db.prepare('DELETE FROM public_account_names WHERE tenant_id=? AND user_id=? AND ' + cond).bind(tenantId, id, ...cArgs),
      db.prepare('DELETE FROM public_auth_deliveries WHERE tenant_id=? AND user_id=? AND ' + cond).bind(tenantId, id, ...cArgs),
      db.prepare('DELETE FROM mt_notifications WHERE tenant_id=? AND (user_id=? OR lower(recipient_email)=?) AND ' + cond).bind(tenantId, id, lowerEmail, ...cArgs),
      db.prepare('DELETE FROM mt_notification_reads WHERE tenant_id=? AND user_id=? AND ' + cond).bind(tenantId, id, ...cArgs),
      db.prepare('DELETE FROM mt_realname_requests WHERE tenant_id=? AND user_id=? AND ' + cond).bind(tenantId, id, ...cArgs),
      db.prepare('DELETE FROM mt_appeals WHERE tenant_id=? AND user_id=? AND ' + cond).bind(tenantId, id, ...cArgs),
      db.prepare('DELETE FROM mt_blacklists WHERE tenant_id=? AND kind=? AND value=? AND ' + cond).bind(tenantId, 'user', id, ...cArgs),
      db.prepare('DELETE FROM mt_password_resets WHERE scope=? AND user_id=? AND ' + cond).bind('tenant', id, ...cArgs),
      db.prepare('UPDATE mt_invites SET status=? WHERE tenant_id=? AND lower(email)=? AND status=? AND ' + cond).bind('revoked', tenantId, lowerEmail, 'pending', ...cArgs)
    ];
    const delResults = await db.batch(delStmts);
    const delUpd = delResults[0];
    if (!delUpd || !delUpd.meta || Number(delUpd.meta.changes) !== 1) fail(409, isAdminRole ? 'cannot_delete_last_admin' : 'user_state_changed');
    await audit(db, auth, 'user.delete', 'tenant_user', id, row.nickname, reason, { email: row.email }, { deleted: true }, { ipHash: await ipHash(request, env) });
    return respond(request, 'DELETE', { ok: true });
  }
  fail(405, 'method_not_allowed');
}

async function handleTenantInvites(request, env, db, seg, method, url, auth) {
   const tenantId = requireTenant(auth);
  if (!seg.length && method === 'GET') {
    requirePerm(auth, 'tenant.users.view');
    const { page, pageSize, offset } = pageParams(url, 100);
    const total = Number((await first(db, 'SELECT COUNT(*) AS c FROM mt_invites WHERE tenant_id=?', tenantId))?.c || 0);
    const rows = await all(db, "SELECT i.*, r.name AS role_name FROM mt_invites i LEFT JOIN mt_roles r ON r.id=i.role_id AND r.scope='tenant' AND r.tenant_id=i.tenant_id WHERE i.tenant_id=? ORDER BY i.created_at DESC LIMIT ? OFFSET ?", tenantId, pageSize, offset);
    return respond(request, 'GET', { ok: true, invites: rows.map((i) => ({ id: i.id, email: i.email, roleId: i.role_id, roleName: i.role_name || '', status: i.status === 'pending' && Number(i.expires_at) <= Date.now() ? 'expired' : i.status, expiresAt: i.expires_at, createdAt: i.created_at, acceptedAt: i.accepted_at })), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) });
  }
  if (method === 'POST') {
    requirePerm(auth, 'tenant.users.invite'); const body = await readJson(request);
    ensureStringFields(body, ['reason']);
    const emails = Array.isArray(body.emails) ? body.emails : (body.email !== undefined ? [body.email] : []);
    if (!emails.length) fail(400, 'emails_required');
    if (emails.length > 100) fail(400, 'too_many_items', { field: 'emails', limit: 100 }); const roleId = body.roleId ? str(body.roleId, 80) : '';
    let role = roleId ? await tenantRoleById(db, tenantId, roleId) : await defaultReaderRole(db, tenantId); if (!role) fail(400, 'role_required');
    const callerAdmin = !!(auth.isSuper || (auth.permissions && auth.permissions['*']));
    if (role.role_key === 'tenant_admin' && !callerAdmin) fail(403, 'tenant_admin_required');
    await assertCanGrantRole(db, auth, role);
    const out = []; const ts = now();
    const inviteQuotaLimit = await tenantQuotaLimit(db, tenantId, 'users');
    for (const rawEmail of emails.slice(0, 100)) {
      const email = validAdminEmail(rawEmail); if (!email) { out.push({ email: str(rawEmail, 200), error: 'invalid_email' }); continue; }
      if (await first(db, 'SELECT id FROM mt_tenant_users WHERE tenant_id=? AND lower(email)=? AND deleted_at IS NULL', tenantId, email)) { out.push({ email, error: 'email_exists' }); continue; }
      if (out.some((x) => x.email === email)) { out.push({ email, error: 'duplicate_email' }); continue; }
      const raw = randomToken(24); const hash = await sha256Hex('invite:' + raw); const id = uuid();
      const inviteExpiresAt = ts + 72 * 3600 * 1000;
      const inviteSql = 'INSERT INTO mt_invites (id, tenant_id, email, role_id, token_hash, status, invited_by, expires_at, created_at) SELECT ?,?,?,?,?,?,?,?,?' + (inviteQuotaLimit !== null ? " WHERE (SELECT COUNT(*) FROM mt_tenant_users WHERE tenant_id=? AND deleted_at IS NULL) + (SELECT COUNT(*) FROM mt_invites WHERE tenant_id=? AND status='pending' AND expires_at>? AND lower(email)<>?) < ?" : '');
      const inviteArgs = [id, tenantId, email, role.id, hash, 'pending', auth.userId, inviteExpiresAt, ts];
      if (inviteQuotaLimit !== null) inviteArgs.push(tenantId, tenantId, ts, email, inviteQuotaLimit);
      const inviteIns = await run(db, inviteSql, ...inviteArgs);
      if (inviteQuotaLimit !== null && (!inviteIns || !inviteIns.meta || Number(inviteIns.meta.changes) !== 1)) { out.push({ email, error: 'quota_exceeded' }); continue; }
      // 新邀请成功后撤销同邮箱旧的待处理邀请，避免多个有效邀请同时存在；配额不足时保留旧邀请不误伤。
      await run(db, 'UPDATE mt_invites SET status=? WHERE tenant_id=? AND lower(email)=? AND status=? AND id<>?', 'revoked', tenantId, email, 'pending', id);
      await queueNotification(db, { scope: 'tenant', tenantId, email, channel: 'email', type: 'invite', title: '租户邀请', body: '您被邀请加入，链接 72 小时内有效：/studio/?admin_invite=' + raw, link: '/studio/?admin_invite=' + raw });
      out.push({ id, email, token: raw, url: '/studio/?admin_invite=' + raw, expiresAt: ts + 72 * 3600 * 1000 });
    }
    await audit(db, auth, 'user.invite', 'invite', '', '邀请用户', str(body.reason, 300), null, { emails: out.map((x) => x.email), roleId: role.id }, { ipHash: await ipHash(request, env) });
    return respond(request, 'POST', { ok: true, invites: out });
  }
  if (seg.length === 1 && method === 'DELETE') {
    requirePerm(auth, 'tenant.users.invite'); const inv = await first(db, 'SELECT * FROM mt_invites WHERE id=? AND tenant_id=?', seg[0], tenantId); if (!inv) fail(404, 'invite_not_found');
    const invBody = await readJson(request).catch(() => ({})); const invReason = requireReason(invBody);
    if (inv.status !== 'pending') fail(409, 'invite_not_pending');
    const invUpd = await run(db, 'UPDATE mt_invites SET status=? WHERE id=? AND tenant_id=? AND status=?', 'revoked', inv.id, tenantId, 'pending');
    if (!invUpd || !invUpd.meta || Number(invUpd.meta.changes) !== 1) fail(409, 'invite_not_pending');
    await audit(db, auth, 'user.invite.revoke', 'invite', inv.id, inv.email, invReason, null, null, { ipHash: await ipHash(request, env) });
    return respond(request, 'DELETE', { ok: true });
  }
  fail(405, 'method_not_allowed');
}

async function handleTenantTags(request, env, db, seg, method, url, auth) {
   const tenantId = requireTenant(auth);
  if (!seg.length && method === 'GET') {
    requirePerm(auth, 'tenant.user_tags.view');
    const tags = await all(db, 'SELECT * FROM mt_user_tags WHERE tenant_id=? ORDER BY created_at ASC', tenantId);
    const levels = await all(db, 'SELECT * FROM mt_levels WHERE tenant_id=? ORDER BY min_growth ASC', tenantId);
    return respond(request, 'GET', { ok: true, tags: tags.map((t) => ({ id: t.id, name: t.name, kind: t.kind, rule: safeJson(t.rule_json, {}), status: t.status, createdAt: t.created_at })), levels: levels.map((l) => ({ id: l.id, name: l.name, minGrowth: l.min_growth, privileges: safeJson(l.privileges_json, []), createdAt: l.created_at })) });
  }
  if (method === 'POST') {
    requirePerm(auth, 'tenant.user_tags.manage'); const body = await readJson(request); ensureStringFields(body, ['reason']); const type = body.type === undefined ? 'tag' : str(body.type, 20); if (!['tag', 'level'].includes(type)) fail(400, 'invalid_option', { fields: ['type'] }); if (typeof body.name !== 'string') fail(400, 'name_required'); const name = str(body.name, 60); if (!name) fail(400, 'name_required'); const id = uuid(); const ts = now();
    if (type === 'level') {
      if (body.minGrowth !== undefined && (body.minGrowth === null || body.minGrowth === '' || typeof body.minGrowth === 'boolean' || !Number.isFinite(Number(body.minGrowth)))) fail(400, 'invalid_number', { fields: ['minGrowth'] });
      if (body.privileges !== undefined && !Array.isArray(body.privileges)) fail(400, 'invalid_privileges', { fields: ['privileges'] });
      if (await first(db, 'SELECT id FROM mt_levels WHERE tenant_id=? AND name=?', tenantId, name)) fail(409, 'level_exists');
      const levelPrivileges = Array.isArray(body.privileges) ? body.privileges.map((x) => str(x, 120)).filter(Boolean).slice(0, 50) : [];
      try {
        await run(db, 'INSERT INTO mt_levels (id, tenant_id, name, min_growth, privileges_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', id, tenantId, name, Math.max(0, int(body.minGrowth, 0)), JSON.stringify(levelPrivileges), ts, ts);
      } catch (e) {
        if (/unique|constraint/i.test(String(e && e.message ? e.message : e))) fail(409, 'level_exists');
        throw e;
      }
      await audit(db, auth, 'level.create', 'level', id, name, str(body.reason, 300), null, { name }, { ipHash: await ipHash(request, env) });
      return respond(request, 'POST', { ok: true, id, type: 'level' });
    }
    if (await first(db, 'SELECT id FROM mt_user_tags WHERE tenant_id=? AND name=?', tenantId, name)) fail(409, 'tag_exists');
    if (body.kind !== undefined && !['manual', 'auto'].includes(body.kind)) fail(400, 'invalid_option', { fields: ['kind'] });
    if (body.rule !== undefined && body.rule !== null && body.rule !== '' && (typeof body.rule !== 'object' || Array.isArray(body.rule))) fail(400, 'invalid_json', { fields: ['rule'] });
    const tagKind = body.kind === undefined ? 'manual' : body.kind;
    const tagRule = body.rule && typeof body.rule === 'object' && !Array.isArray(body.rule) ? body.rule : {};
    const tagRuleJson = JSON.stringify(tagRule); if (tagRuleJson.length > 10000) fail(413, 'rule_too_large', { limit: 10000 });
    const tagStatus = body.status !== undefined ? str(body.status, 20) : 'active';
    if (!['active', 'disabled'].includes(tagStatus)) fail(400, 'status_invalid');
    try {
      await run(db, 'INSERT INTO mt_user_tags (id, tenant_id, name, kind, rule_json, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', id, tenantId, name, tagKind, tagRuleJson, tagStatus, ts, ts);
    } catch (e) {
      if (/unique|constraint/i.test(String(e && e.message ? e.message : e))) fail(409, 'tag_exists');
      throw e;
    }
    await audit(db, auth, 'tag.create', 'tag', id, name, str(body.reason, 300), null, { name }, { ipHash: await ipHash(request, env) });
    return respond(request, 'POST', { ok: true, id, type: 'tag' });
  }
  if (seg.length === 1 && method === 'DELETE') {
    requirePerm(auth, 'tenant.user_tags.manage');
    const delBody = await readJson(request).catch(() => ({})); const delReason = requireReason(delBody);
    const id = seg[0];
    const tag = await first(db, 'SELECT * FROM mt_user_tags WHERE id=? AND tenant_id=?', id, tenantId);
    if (tag) {
      const linked = await all(db, 'SELECT u.id, u.tags_json, u.updated_at FROM mt_tenant_users u JOIN mt_user_tag_links l ON l.user_id=u.id AND l.tenant_id=u.tenant_id WHERE l.tenant_id=? AND l.tag_id=? AND u.deleted_at IS NULL', tenantId, id);
      const delStmts = [db.prepare('DELETE FROM mt_user_tags WHERE id=? AND tenant_id=?').bind(id, tenantId), db.prepare('DELETE FROM mt_user_tag_links WHERE tenant_id=? AND tag_id=? AND NOT EXISTS (SELECT 1 FROM mt_user_tags WHERE id=?)').bind(tenantId, id, id)];
      const delTargets = [];
      for (const lu of linked) {
        const cur = normalizeTags(safeJson(lu.tags_json, [])); const next = cur.filter(function (t) { return t !== tag.name; });
        if (next.length === cur.length) continue;
        const delTs = Math.max(now(), Number(lu.updated_at || 0) + 1);
        const idx = delStmts.length;
        delStmts.push(db.prepare('UPDATE mt_tenant_users SET tags_json=?, updated_at=? WHERE id=? AND tenant_id=? AND updated_at=? AND NOT EXISTS (SELECT 1 FROM mt_user_tags WHERE id=?)').bind(JSON.stringify(next), delTs, lu.id, tenantId, lu.updated_at, id));
        delTargets.push({ id: lu.id, idx: idx });
      }
      const delResults = await db.batch(delStmts);
      if (!delResults[0] || !delResults[0].meta || Number(delResults[0].meta.changes) !== 1) fail(404, 'tag_not_found');
      for (const target of delTargets) {
        const res = delResults[target.idx];
        if (res && res.meta && Number(res.meta.changes) === 1) continue;
        for (let attempt = 0; attempt < 3; attempt++) {
          const fresh = await first(db, 'SELECT id, tags_json, updated_at FROM mt_tenant_users WHERE id=? AND tenant_id=? AND deleted_at IS NULL', target.id, tenantId);
          if (!fresh) break;
          const freshTags = normalizeTags(safeJson(fresh.tags_json, [])); const freshNext = freshTags.filter(function (t) { return t !== tag.name; });
          if (freshNext.length === freshTags.length) break;
          const freshTs = Math.max(now(), Number(fresh.updated_at || 0) + 1);
          const retried = await run(db, 'UPDATE mt_tenant_users SET tags_json=?, updated_at=? WHERE id=? AND tenant_id=? AND updated_at=?', JSON.stringify(freshNext), freshTs, fresh.id, tenantId, fresh.updated_at);
          if (retried && retried.meta && Number(retried.meta.changes) === 1) break;
        }
      }
      await audit(db, auth, 'tag.delete', 'tag', id, tag.name, delReason, { name: tag.name }, null, { ipHash: await ipHash(request, env) });
      return respond(request, 'DELETE', { ok: true });
    }
    const delLevel = await first(db, 'SELECT * FROM mt_levels WHERE id=? AND tenant_id=?', id, tenantId); if (!delLevel) fail(404, 'tag_not_found');
    const delLevelTs = Math.max(now(), Number(delLevel.updated_at || 0) + 1);
    const delLevelResults = await db.batch([
      db.prepare('DELETE FROM mt_levels WHERE id=? AND tenant_id=?').bind(id, tenantId),
      db.prepare("UPDATE mt_tenant_users SET level_id='', updated_at=CASE WHEN updated_at>=? THEN updated_at+1 ELSE ? END WHERE tenant_id=? AND level_id=? AND NOT EXISTS (SELECT 1 FROM mt_levels WHERE id=?)").bind(delLevelTs, delLevelTs, tenantId, id, id)
    ]);
    if (!delLevelResults[0] || !delLevelResults[0].meta || Number(delLevelResults[0].meta.changes) !== 1) fail(404, 'tag_not_found');
    await audit(db, auth, 'level.delete', 'level', id, delLevel.name, delReason, { name: delLevel.name }, null, { ipHash: await ipHash(request, env) });
    return respond(request, 'DELETE', { ok: true });
  }
  if (seg.length === 1 && method === 'PATCH') {
    requirePerm(auth, 'tenant.user_tags.manage'); const body = await readJson(request); ensureStringFields(body, ['reason']); const id = seg[0];
    const tag = await first(db, 'SELECT * FROM mt_user_tags WHERE id=? AND tenant_id=?', id, tenantId);
    if (tag) {
      if (body.name !== undefined && typeof body.name !== 'string') fail(400, 'name_required');
      const nextName = body.name !== undefined ? str(body.name, 60) : tag.name; if (!nextName) fail(400, 'name_required');
      if (nextName !== tag.name && await first(db, 'SELECT id FROM mt_user_tags WHERE tenant_id=? AND name=? AND id<>?', tenantId, nextName, id)) fail(409, 'tag_exists');
      let nextKind = tag.kind;
      if (body.kind !== undefined) { if (!['manual', 'auto'].includes(body.kind)) fail(400, 'invalid_option'); nextKind = body.kind; }
      let nextStatus = tag.status;
      if (body.status !== undefined) { if (!['active', 'disabled'].includes(body.status)) fail(400, 'status_invalid'); nextStatus = body.status; }
      let nextRule = tag.rule_json;
      if (body.rule !== undefined) {
        if (body.rule === null || body.rule === '') nextRule = '{}';
        else if (typeof body.rule !== 'object' || Array.isArray(body.rule)) fail(400, 'invalid_json');
        else { nextRule = JSON.stringify(body.rule); if (nextRule.length > 10000) fail(413, 'rule_too_large', { limit: 10000 }); }
      }
      const tagTs = Math.max(now(), Number(tag.updated_at || 0) + 1);
      const tagStmts = [db.prepare('UPDATE mt_user_tags SET name=?, kind=?, rule_json=?, status=?, updated_at=? WHERE id=? AND tenant_id=? AND updated_at=?').bind(nextName, nextKind, nextRule, nextStatus, tagTs, id, tenantId, tag.updated_at)];
      const tagUserTargets = [];
      if (nextName !== tag.name) {
        const linkedUsers = await all(db, 'SELECT u.id, u.tags_json, u.updated_at FROM mt_tenant_users u JOIN mt_user_tag_links l ON l.user_id=u.id AND l.tenant_id=u.tenant_id WHERE l.tenant_id=? AND l.tag_id=? AND u.deleted_at IS NULL', tenantId, id);
        for (const lu of linkedUsers) {
          const currentTags = normalizeTags(safeJson(lu.tags_json, []));
          const renamed = normalizeTags(currentTags.map((t) => (t === tag.name ? nextName : t)));
          if (JSON.stringify(renamed) !== JSON.stringify(currentTags)) {
            const userTagTs = Math.max(tagTs, Number(lu.updated_at || 0) + 1);
            const idx = tagStmts.length;
            tagStmts.push(db.prepare('UPDATE mt_tenant_users SET tags_json=?, updated_at=? WHERE id=? AND tenant_id=? AND updated_at=? AND EXISTS (SELECT 1 FROM mt_user_tags WHERE id=? AND tenant_id=? AND name=? AND updated_at=?)').bind(JSON.stringify(renamed), userTagTs, lu.id, tenantId, lu.updated_at, id, tenantId, nextName, tagTs));
            tagUserTargets.push({ id: lu.id, idx });
          }
        }
      }
      let tagResults;
      try { tagResults = await db.batch(tagStmts); }
      catch (e) {
        if (/unique|constraint/i.test(String(e && e.message ? e.message : e))) fail(409, 'tag_exists');
        throw e;
      }
      const tagUpd = tagResults[0];
      if (!tagUpd || !tagUpd.meta || Number(tagUpd.meta.changes) !== 1) fail(409, 'tag_changed');
      for (const target of tagUserTargets) {
        const res = tagResults[target.idx];
        if (res && res.meta && Number(res.meta.changes) === 1) continue;
        for (let attempt = 0; attempt < 3; attempt++) {
          const fresh = await first(db, 'SELECT id, tags_json, updated_at FROM mt_tenant_users WHERE id=? AND tenant_id=? AND deleted_at IS NULL', target.id, tenantId);
          if (!fresh) break;
          const freshTags = normalizeTags(safeJson(fresh.tags_json, []));
          const freshRenamed = normalizeTags(freshTags.map((t) => (t === tag.name ? nextName : t)));
          if (JSON.stringify(freshRenamed) === JSON.stringify(freshTags)) break;
          const freshTs = Math.max(tagTs, Number(fresh.updated_at || 0) + 1);
          const retried = await run(db, 'UPDATE mt_tenant_users SET tags_json=?, updated_at=? WHERE id=? AND tenant_id=? AND updated_at=?', JSON.stringify(freshRenamed), freshTs, fresh.id, tenantId, fresh.updated_at);
          if (retried && retried.meta && Number(retried.meta.changes) === 1) break;
        }
      }
      await audit(db, auth, 'tag.edit', 'tag', id, tag.name, str(body.reason, 300), { name: tag.name }, { name: nextName }, { ipHash: await ipHash(request, env) }); return respond(request, 'PATCH', { ok: true });
    }
    const level = await first(db, 'SELECT * FROM mt_levels WHERE id=? AND tenant_id=?', id, tenantId); if (!level) fail(404, 'tag_not_found');
    if (body.name !== undefined && typeof body.name !== 'string') fail(400, 'name_required');
    const levelName = body.name !== undefined ? str(body.name, 60) : level.name; if (!levelName) fail(400, 'name_required');
    if (body.minGrowth !== undefined && (body.minGrowth === null || body.minGrowth === '' || typeof body.minGrowth === 'boolean' || !Number.isFinite(Number(body.minGrowth)))) fail(400, 'invalid_number', { fields: ['minGrowth'] });
    if (levelName !== level.name && await first(db, 'SELECT id FROM mt_levels WHERE tenant_id=? AND name=? AND id<>?', tenantId, levelName, id)) fail(409, 'level_exists');
    let levelPrivileges = level.privileges_json;
    if (body.privileges !== undefined) { if (!Array.isArray(body.privileges)) fail(400, 'invalid_privileges'); levelPrivileges = JSON.stringify(body.privileges.map((x) => str(x, 120)).filter(Boolean).slice(0, 50)); }
    const levelTs = Math.max(now(), Number(level.updated_at || 0) + 1);
    let levelUpd;
    try { levelUpd = await run(db, 'UPDATE mt_levels SET name=?, min_growth=?, privileges_json=?, updated_at=? WHERE id=? AND tenant_id=? AND updated_at=?', levelName, body.minGrowth !== undefined ? Math.max(0, int(body.minGrowth, level.min_growth)) : level.min_growth, levelPrivileges, levelTs, id, tenantId, level.updated_at); }
    catch (e) {
      if (/unique|constraint/i.test(String(e && e.message ? e.message : e))) fail(409, 'level_exists');
      throw e;
    }
    if (!levelUpd || !levelUpd.meta || Number(levelUpd.meta.changes) !== 1) fail(409, 'level_changed');
    await audit(db, auth, 'level.edit', 'level', id, level.name, str(body.reason, 300), { name: level.name }, { name: body.name || level.name }, { ipHash: await ipHash(request, env) });
    return respond(request, 'PATCH', { ok: true });
  }
  if (seg.length === 1 && method === 'DELETE') {
    requirePerm(auth, 'tenant.user_tags.manage'); const id = seg[0]; const body = await readJson(request).catch(() => ({})); const reason = str(body.reason, 300) || str(url.searchParams.get('reason'), 300); if (!reason) fail(400, 'reason_required');
    const tag = await first(db, 'SELECT * FROM mt_user_tags WHERE id=? AND tenant_id=?', id, tenantId);
    if (tag) {
      const linkedUsers = await all(db, 'SELECT u.id, u.tags_json FROM mt_tenant_users u JOIN mt_user_tag_links l ON l.user_id=u.id AND l.tenant_id=u.tenant_id WHERE l.tenant_id=? AND l.tag_id=? AND u.deleted_at IS NULL', tenantId, id);
      const tagStatements = [];
      for (const lu of linkedUsers) {
        const currentTags = normalizeTags(safeJson(lu.tags_json, []));
        const remaining = normalizeTags(currentTags.filter((t) => t !== tag.name));
        if (JSON.stringify(remaining) !== JSON.stringify(currentTags)) {
          tagStatements.push(db.prepare('UPDATE mt_tenant_users SET tags_json=?, updated_at=? WHERE id=? AND tenant_id=? AND EXISTS (SELECT 1 FROM mt_user_tags WHERE id=? AND tenant_id=?)').bind(JSON.stringify(remaining), now(), lu.id, tenantId, id, tenantId));
        }
      }
      tagStatements.push(db.prepare('DELETE FROM mt_user_tag_links WHERE tenant_id=? AND tag_id=? AND EXISTS (SELECT 1 FROM mt_user_tags WHERE id=? AND tenant_id=?)').bind(tenantId, id, id, tenantId));
      tagStatements.push(db.prepare('DELETE FROM mt_user_tags WHERE id=? AND tenant_id=?').bind(id, tenantId));
      const tagResults = await db.batch(tagStatements);
      const tagDel = tagResults[tagResults.length - 1];
      if (!tagDel || !tagDel.meta || Number(tagDel.meta.changes) !== 1) fail(404, 'tag_not_found');
      await audit(db, auth, 'tag.delete', 'tag', id, tag.name, reason, { name: tag.name }, null, { ipHash: await ipHash(request, env) });
      return respond(request, 'DELETE', { ok: true });
    }
    const level = await first(db, 'SELECT * FROM mt_levels WHERE id=? AND tenant_id=?', id, tenantId); if (!level) fail(404, 'tag_not_found');
    const levelTs = now();
    const levelResults = await db.batch([
      db.prepare('UPDATE mt_tenant_users SET level_id=?, updated_at=? WHERE tenant_id=? AND level_id=?').bind('', levelTs, tenantId, id),
      db.prepare('DELETE FROM mt_levels WHERE id=? AND tenant_id=?').bind(id, tenantId)
    ]);
    const levelDel = levelResults[1];
    if (!levelDel || !levelDel.meta || Number(levelDel.meta.changes) !== 1) fail(404, 'tag_not_found');
    await audit(db, auth, 'level.delete', 'level', id, level.name, reason, { name: level.name }, null, { ipHash: await ipHash(request, env) });
    return respond(request, 'DELETE', { ok: true });
  }
  fail(405, 'method_not_allowed');
}

async function handleTenantBlacklists(request, env, db, seg, method, url, auth) {
   const tenantId = requireTenant(auth);
  if (!seg.length && method === 'GET') {
    requirePerm(auth, 'tenant.blacklists.view');
    const { page, pageSize, offset } = pageParams(url, 20);
    const blNow = now();
    const total = Number((await first(db, 'SELECT COUNT(*) AS c FROM mt_blacklists WHERE tenant_id=? AND (expires_at IS NULL OR expires_at>?)', tenantId, blNow))?.c || 0);
    const rows = await all(db, 'SELECT * FROM mt_blacklists WHERE tenant_id=? AND (expires_at IS NULL OR expires_at>?) ORDER BY created_at DESC LIMIT ? OFFSET ?', tenantId, blNow, pageSize, offset);
    return respond(request, 'GET', { ok: true, blacklists: rows.map((r) => ({ id: r.id, kind: r.kind, value: r.value, reason: r.reason, expiresAt: r.expires_at, createdAt: r.created_at, createdBy: r.created_by })), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) });
  }
  if (method === 'POST') {
    requirePerm(auth, 'tenant.blacklists.manage'); const body = await readJson(request); const rawKind = body.kind === undefined ? 'ip' : str(body.kind, 20); if (!['ip', 'user'].includes(rawKind)) fail(400, 'invalid_option', { fields: ['kind'] }); const kind = rawKind; let value = str(body.value, 200); if (!value) fail(400, 'value_required'); const reason = requireReason(body);
    if (kind === 'user') { const targetUser = await first(db, 'SELECT id FROM mt_tenant_users WHERE id=? AND tenant_id=? AND deleted_at IS NULL', value, tenantId); if (!targetUser) fail(400, 'user_invalid'); }
    else {
      const ipv4 = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(value) && value.split('.').every((n) => Number(n) >= 0 && Number(n) <= 255);
      let ipv6 = false;
      try {
        const parts = value.split('::');
        if (value.includes(':') && parts.length <= 2 && /^[0-9a-fA-F:.]+$/.test(value)) {
          const parseGroups = (seg, allowV4Tail) => {
            if (!seg) return [];
            const tokens = seg.split(':'), out = [];
            for (let i = 0; i < tokens.length; i++) {
              const tok = tokens[i];
              if (tok.includes('.')) {
                if (!allowV4Tail || i !== tokens.length - 1) return null;
                const ok = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(tok) && tok.split('.').every((n) => Number(n) >= 0 && Number(n) <= 255);
                if (!ok) return null;
                out.push('v4a', 'v4b');
              } else if (/^[0-9a-fA-F]{1,4}$/.test(tok)) out.push(tok);
              else return null;
            }
            return out;
          };
          const left = parseGroups(parts[0], parts.length === 1), right = parts.length === 2 ? parseGroups(parts[1], true) : [];
          if (left && right) ipv6 = parts.length === 2 ? (left.length + right.length < 8) : left.length === 8;
        }
      } catch (e) { ipv6 = false; }
      if (!ipv4 && !ipv6) fail(400, 'ip_invalid');
      if (ipv4) value = value.split('.').map(function (n) { return String(Number(n)); }).join('.');
    }
    let expiresAt = null;
    if (body.expiresAt !== undefined && body.expiresAt !== null && body.expiresAt !== '') {
      const expN = Number(body.expiresAt);
      if (!Number.isFinite(expN) || expN <= now()) fail(400, 'expires_invalid');
      expiresAt = Math.floor(expN);
    }
    const id = uuid(); const blNow = now();
    await run(db, 'DELETE FROM mt_blacklists WHERE tenant_id=? AND expires_at IS NOT NULL AND expires_at<=?', tenantId, blNow);
    const blIns = await run(db, "INSERT INTO mt_blacklists (id, tenant_id, kind, value, reason, expires_at, created_by, created_at) SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM mt_blacklists WHERE tenant_id=? AND kind=? AND lower(value)=lower(?) AND (expires_at IS NULL OR expires_at>?))", id, tenantId, kind, value, reason, expiresAt, auth.userId, blNow, tenantId, kind, value, blNow);
    if (!blIns || !blIns.meta || Number(blIns.meta.changes) !== 1) fail(409, 'blacklist_exists');
    await audit(db, auth, 'blacklist.create', 'blacklist', id, value, reason, null, { kind, value }, { ipHash: await ipHash(request, env) });
    return respond(request, 'POST', { ok: true, id });
  }
  if (seg.length === 1 && method === 'DELETE') {
    requirePerm(auth, 'tenant.blacklists.manage'); const row = await first(db, 'SELECT * FROM mt_blacklists WHERE id=? AND tenant_id=?', seg[0], tenantId); if (!row) fail(404, 'blacklist_not_found');
    const body = await readJson(request).catch(() => ({}));
    const blReason = requireReason(body);
    const blDel = await run(db, 'DELETE FROM mt_blacklists WHERE id=? AND tenant_id=?', row.id, tenantId);
    if (!blDel || !blDel.meta || Number(blDel.meta.changes) !== 1) fail(404, 'blacklist_not_found');
    await audit(db, auth, 'blacklist.delete', 'blacklist', row.id, row.value, blReason, null, null, { ipHash: await ipHash(request, env) });
    return respond(request, 'DELETE', { ok: true });
  }
  fail(405, 'method_not_allowed');
}

async function handleTenantRealname(request, env, db, seg, method, url, auth) {
   const tenantId = requireTenant(auth);
  if (!seg.length && method === 'GET') {
    requirePerm(auth, 'tenant.realname.view');
    const { page, pageSize, offset } = pageParams(url, 20);
    const total = Number((await first(db, 'SELECT COUNT(*) AS c FROM mt_realname_requests WHERE tenant_id=?', tenantId))?.c || 0);
    const rows = await all(db, 'SELECT r.*, u.nickname, u.email FROM mt_realname_requests r LEFT JOIN mt_tenant_users u ON u.id=r.user_id AND u.tenant_id=r.tenant_id WHERE r.tenant_id=? ORDER BY r.submitted_at DESC LIMIT ? OFFSET ?', tenantId, pageSize, offset);
    return respond(request, 'GET', { ok: true, requests: rows.map((r) => ({ id: r.id, userId: r.user_id, user: r.nickname || '', email: r.email || '', realName: r.real_name, idType: r.id_type, idMasked: r.id_number_masked, faceResult: r.face_result, status: r.status, reason: r.reason, submittedAt: r.submitted_at, reviewedAt: r.reviewed_at })), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) });
  }
  if (method === 'POST') {
    const body = await readJson(request); const id = str(body.id, 80);
    if (body.reason !== undefined && body.reason !== null && typeof body.reason !== 'string') fail(400, 'invalid_value', { fields: ['reason'] });
    if (body.action === 'create' || body.userId || body.userEmail) {
      if (!hasPerm(auth, 'tenant.users.edit')) fail(403, 'permission_denied', { permission: 'tenant.users.edit' });
      const rnEmail = str(body.userEmail, 200).toLowerCase();
      const rnUserId = str(body.userId, 80);
      const u = rnEmail
        ? await first(db, "SELECT id FROM mt_tenant_users WHERE tenant_id=? AND lower(email)=? AND status='active' AND deleted_at IS NULL", tenantId, rnEmail)
        : await first(db, "SELECT id FROM mt_tenant_users WHERE id=? AND tenant_id=? AND deleted_at IS NULL AND status='active'", rnUserId, tenantId);
      if (!u) fail(400, 'user_invalid');
      const userId = u.id;
      if (typeof body.realName !== 'string' || !str(body.realName, 80)) fail(400, 'realname_required', { message: '真实姓名必须为文本' });
      if (typeof body.idNumber !== 'string' || !str(body.idNumber, 200)) fail(400, 'id_number_required', { message: '证件号码必须为非空文本' });
      if (body.idType !== undefined && typeof body.idType !== 'string') fail(400, 'invalid_option', { fields: ['idType'] });
      const newId = uuid(); const num = str(body.idNumber, 200); const rnNow = now();
      const rnSalt = String(env.ADMIN_SALT || env.PUBLIC_AUTH_SALT || env.ANALYTICS_SALT || '');
      const idNumberHash = num && rnSalt.length >= 16 ? await sha256Hex('realname:v2:' + rnSalt + ':' + num) : '';
      const faceResult = str(body.faceResult, 60) || 'pending';
      if (!['pending', 'passed', 'failed'].includes(faceResult)) fail(400, 'invalid_face_result');
      const rnIns = await run(db, "INSERT INTO mt_realname_requests (id, tenant_id, user_id, real_name, id_type, id_number_masked, id_number_hash, face_result, status, submitted_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM mt_realname_requests WHERE tenant_id=? AND user_id=? AND status='pending')", newId, tenantId, userId, str(body.realName, 80), str(body.idType, 30) || 'id_card', num ? '****' + num.slice(-4) : '', idNumberHash, faceResult, 'pending', rnNow, tenantId, userId);
      if (!rnIns || !rnIns.meta || Number(rnIns.meta.changes) !== 1) fail(409, 'realname_pending_exists');
      await audit(db, auth, 'realname.submit', 'realname', newId, body.realName || userId, str(body.reason, 300), null, { userId }, { ipHash: await ipHash(request, env) }); return respond(request, 'POST', { ok: true, id: newId });
    }
    requirePerm(auth, 'tenant.realname.manage'); const reason = requireReason(body); const row = await first(db, 'SELECT * FROM mt_realname_requests WHERE id=? AND tenant_id=?', id, tenantId); if (!row) fail(404, 'request_not_found');
    if (row.status !== 'pending') fail(409, 'request_not_pending');
    const next = body.action === 'approve' ? 'approved' : 'rejected'; if (!['approve', 'reject'].includes(str(body.action, 20))) fail(400, 'unknown_action');
    const rnUpdate = await run(db, 'UPDATE mt_realname_requests SET status=?, reason=?, reviewed_by=?, reviewed_at=? WHERE id=? AND status=?', next, reason, auth.userId, now(), row.id, 'pending');
    if (!rnUpdate || !rnUpdate.meta || Number(rnUpdate.meta.changes) !== 1) fail(409, 'request_not_pending');
    await queueNotification(db, { scope: 'tenant', tenantId, userId: row.user_id, type: 'realname_' + next, title: '实名认证' + (next === 'approved' ? '已通过' : '被驳回'), body: reason });
    await audit(db, auth, 'realname.' + next, 'realname', row.id, row.real_name, reason, { status: row.status }, { status: next }, { ipHash: await ipHash(request, env) });
    return respond(request, 'POST', { ok: true, status: next });
  }
  fail(405, 'method_not_allowed');
}

async function handleTenantAppeals(request, env, db, seg, method, url, auth) {
   const tenantId = requireTenant(auth);
  if (!seg.length && method === 'GET') {
    requirePerm(auth, 'tenant.appeals.view');
    const { page, pageSize, offset } = pageParams(url, 20);
    const total = Number((await first(db, 'SELECT COUNT(*) AS c FROM mt_appeals WHERE tenant_id=?', tenantId))?.c || 0);
    const rows = await all(db, 'SELECT a.*, u.nickname, u.email FROM mt_appeals a LEFT JOIN mt_tenant_users u ON u.id=a.user_id AND u.tenant_id=a.tenant_id WHERE a.tenant_id=? ORDER BY a.created_at DESC LIMIT ? OFFSET ?', tenantId, pageSize, offset);
    return respond(request, 'GET', { ok: true, appeals: rows.map((a) => ({ id: a.id, userId: a.user_id, user: a.nickname || '', email: a.email || '', kind: a.kind, targetId: a.target_id, reason: a.reason, evidence: safeJson(a.evidence_json, []), status: a.status, resolution: a.resolution, createdAt: a.created_at, resolvedAt: a.resolved_at })), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) });
  }
  if (method === 'POST') {
    const body = await readJson(request);
    if (body.reason !== undefined && body.reason !== null && typeof body.reason !== 'string') fail(400, 'invalid_value', { fields: ['reason'] });
    if (body.action === 'create' || body.userId || body.userEmail) {
      if (!hasPerm(auth, 'tenant.users.edit')) fail(403, 'permission_denied', { permission: 'tenant.users.edit' });
      const apEmail = str(body.userEmail, 200).toLowerCase();
      const apUserId = str(body.userId, 80);
      const u = apEmail
        ? await first(db, "SELECT id FROM mt_tenant_users WHERE tenant_id=? AND lower(email)=? AND deleted_at IS NULL", tenantId, apEmail)
        : await first(db, 'SELECT id FROM mt_tenant_users WHERE id=? AND tenant_id=? AND deleted_at IS NULL', apUserId, tenantId);
      if (!u) fail(400, 'user_invalid');
      const userId = u.id;
      if (!str(body.reason, 2000)) fail(400, 'reason_required');
      const appealKind = body.kind === undefined ? 'account' : str(body.kind, 30);
      if (!['account', 'content', 'other'].includes(appealKind)) fail(400, 'invalid_option', { fields: ['kind'] });
      const appealTarget = str(body.targetId, 100);
      const appealEvidence = Array.isArray(body.evidence) ? body.evidence.slice(0, 20).map((x) => (typeof x === 'string' ? str(x, 500) : (x && typeof x === 'object' ? JSON.stringify(x).slice(0, 500) : ''))).filter(Boolean) : [];
      const id = uuid(); const apNow = now();
      const apIns = await run(db, "INSERT INTO mt_appeals (id, tenant_id, user_id, kind, target_id, reason, evidence_json, status, created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM mt_appeals WHERE tenant_id=? AND user_id=? AND kind=? AND target_id=? AND status='pending')", id, tenantId, userId, appealKind, appealTarget, str(body.reason, 2000), JSON.stringify(appealEvidence), 'pending', apNow, tenantId, userId, appealKind, appealTarget);
      if (!apIns || !apIns.meta || Number(apIns.meta.changes) !== 1) fail(409, 'appeal_pending_exists');
      await audit(db, auth, 'appeal.submit', 'appeal', id, userId, str(body.reason, 300), null, { userId }, { ipHash: await ipHash(request, env) }); return respond(request, 'POST', { ok: true, id });
    }
    requirePerm(auth, 'tenant.appeals.manage'); const id = str(body.id, 80); const row = await first(db, 'SELECT * FROM mt_appeals WHERE id=? AND tenant_id=?', id, tenantId); if (!row) fail(404, 'appeal_not_found');
    if (row.status !== 'pending') fail(409, 'appeal_not_pending');
    const action = str(body.action, 20); if (!['maintain', 'uphold', 'overturn', 'accept', 'reject'].includes(action)) fail(400, 'unknown_action'); const next = ['overturn', 'accept'].includes(action) ? 'approved' : 'rejected'; const reason = requireReason(body);
    const resolvedAt = now();
    const apStmts = [db.prepare('UPDATE mt_appeals SET status=?, resolution=?, handled_by=?, resolved_at=? WHERE id=? AND tenant_id=? AND status=?').bind(next, reason, auth.userId, resolvedAt, row.id, tenantId, 'pending')];
    if (next === 'approved' && row.kind === 'account') {
      apStmts.push(db.prepare("UPDATE mt_tenant_users SET status='active', ban_reason='', updated_at=? WHERE id=? AND tenant_id=? AND status='banned' AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM mt_appeals WHERE id=? AND status='approved' AND handled_by=? AND resolved_at=?)").bind(resolvedAt, row.user_id, tenantId, row.id, auth.userId, resolvedAt));
      apStmts.push(db.prepare("DELETE FROM mt_blacklists WHERE tenant_id=? AND kind='user' AND value=? AND EXISTS (SELECT 1 FROM mt_appeals WHERE id=? AND status='approved' AND handled_by=? AND resolved_at=?)").bind(tenantId, row.user_id, row.id, auth.userId, resolvedAt));
    }
    const apBatch = await db.batch(apStmts);
    if (!apBatch || !apBatch[0] || !apBatch[0].meta || Number(apBatch[0].meta.changes) !== 1) fail(409, 'appeal_not_pending');
    if (next === 'approved' && row.kind === 'account') await invalidatePublicPasswordResets(db, tenantId, row.user_id);
    await queueNotification(db, { scope: 'tenant', tenantId, userId: row.user_id, type: 'appeal_' + next, title: '申诉处理结果', body: reason });
    await audit(db, auth, 'appeal.' + next, 'appeal', row.id, row.user_id, reason, { status: row.status }, { status: next }, { ipHash: await ipHash(request, env) });
    return respond(request, 'POST', { ok: true, status: next });
  }
  fail(405, 'method_not_allowed');
}

async function handleTenantTempGrants(request, env, db, seg, method, url, auth) {
   const tenantId = requireTenant(auth);
  if (!seg.length && method === 'GET') {
    requirePerm(auth, 'tenant.temp_grants.view');
    const { page, pageSize, offset } = pageParams(url, 20);
    const total = Number((await first(db, 'SELECT COUNT(*) AS c FROM mt_temp_grants WHERE tenant_id=?', tenantId))?.c || 0);
    const rows = await all(db, "SELECT g.*, u.nickname, u.email, r.name AS role_name FROM mt_temp_grants g LEFT JOIN mt_tenant_users u ON u.id=g.user_id AND u.tenant_id=g.tenant_id LEFT JOIN mt_roles r ON r.id=g.role_id AND r.scope='tenant' AND r.tenant_id=g.tenant_id WHERE g.tenant_id=? ORDER BY g.created_at DESC LIMIT ? OFFSET ?", tenantId, pageSize, offset);
    return respond(request, 'GET', { ok: true, grants: rows.map((g) => ({ id: g.id, userId: g.user_id, user: g.nickname || '', email: g.email || '', roleId: g.role_id, roleName: g.role_name || '', permissionKey: g.permission_key, reason: g.reason, expiresAt: g.expires_at, revokedAt: g.revoked_at, createdAt: g.created_at })), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) });
  }
  if (method === 'POST') {
    requirePerm(auth, 'tenant.temp_grants.manage'); const body = await readJson(request); const userEmail = str(body.userEmail !== undefined ? body.userEmail : body.email, 200).toLowerCase(); let userId = str(body.userId, 80); let u; if (userEmail) u = await first(db, 'SELECT id FROM mt_tenant_users WHERE tenant_id=? AND lower(email)=? AND deleted_at IS NULL AND status=?', tenantId, userEmail, 'active'); else u = await first(db, 'SELECT id FROM mt_tenant_users WHERE id=? AND tenant_id=? AND deleted_at IS NULL AND status=?', userId, tenantId, 'active'); if (!u) fail(400, 'user_invalid'); userId = u.id; const reason = requireReason(body); const days = Math.max(1, Math.min(365, int(body.days, 7))); const grantNow = now(); const maxExpires = grantNow + 365 * 86400000; let requestedExpires = 0; if (body.expiresAt !== undefined && body.expiresAt !== null && body.expiresAt !== '') { const gExp = Number(body.expiresAt); if (!Number.isFinite(gExp) || gExp <= 0) fail(400, 'expires_invalid'); requestedExpires = Math.floor(gExp); } const expiresAt = requestedExpires > 0 ? Math.min(requestedExpires, maxExpires) : grantNow + days * 86400000; if (expiresAt <= grantNow) fail(400, 'expires_invalid');
    let roleId = ''; let permissionKey = '';
    if (body.roleId) { const role = await tenantRoleById(db, tenantId, body.roleId); if (!role) fail(400, 'role_invalid'); await assertCanGrantRole(db, auth, role); roleId = role.id; }
    if (body.permissionKey) {
      const p = await first(db, "SELECT permission_key FROM mt_permissions WHERE permission_key=? AND scope='tenant'", str(body.permissionKey, 120));
      if (!p) fail(400, 'permission_invalid');
      assertCanGrantPermission(auth, p.permission_key, 'tenant');
      permissionKey = p.permission_key;
    }
    if (!roleId && !permissionKey) fail(400, 'role_or_permission_required');
    const id = uuid();
    // 条件 INSERT 在同一条 SQL 中完成“无有效同授权才插入”，并发重复授权只会有一个成功，避免叠加多条有效授权。
    const grantIns = await run(db, "INSERT INTO mt_temp_grants (id, tenant_id, user_id, role_id, permission_key, reason, granted_by, expires_at, created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM mt_temp_grants WHERE tenant_id=? AND user_id=? AND COALESCE(role_id,'')=? AND COALESCE(permission_key,'')=? AND revoked_at IS NULL AND expires_at>?)", id, tenantId, userId, roleId, permissionKey, reason, auth.userId, expiresAt, grantNow, tenantId, userId, roleId, permissionKey, grantNow);
    if (!grantIns || !grantIns.meta || Number(grantIns.meta.changes) !== 1) fail(409, 'grant_exists');
    await audit(db, auth, 'temp_grant.create', 'temp_grant', id, userId, reason, null, { roleId, permissionKey, expiresAt }, { ipHash: await ipHash(request, env) });
    return respond(request, 'POST', { ok: true, id, expiresAt });
  }
  if (seg.length === 1 && method === 'DELETE') {
    requirePerm(auth, 'tenant.temp_grants.manage'); const row = await first(db, 'SELECT * FROM mt_temp_grants WHERE id=? AND tenant_id=?', seg[0], tenantId); if (!row) fail(404, 'grant_not_found');
    if (row.revoked_at) fail(409, 'grant_already_revoked');
    const body = await readJson(request).catch(() => ({}));
    const tempReason = requireReason(body);
    const tempUpd = await run(db, 'UPDATE mt_temp_grants SET revoked_at=? WHERE id=? AND tenant_id=? AND revoked_at IS NULL', now(), row.id, tenantId);
    if (!tempUpd || !tempUpd.meta || Number(tempUpd.meta.changes) !== 1) fail(409, 'grant_already_revoked');
    await audit(db, auth, 'temp_grant.revoke', 'temp_grant', row.id, row.user_id, tempReason, null, null, { ipHash: await ipHash(request, env) });
    return respond(request, 'DELETE', { ok: true });
  }
  fail(405, 'method_not_allowed');
}

async function handleTenantSupportGrants(request, env, db, seg, method, url, auth) {
   const tenantId = requireTenant(auth);
  if (!seg.length && method === 'GET') {
    if (!hasPerm(auth, 'tenant.security.view') && !hasPerm(auth, 'tenant.security.manage')) fail(403, 'permission_denied', { permission: 'tenant.security.view' });
    const { page, pageSize, offset } = pageParams(url, 20);
    const total = Number((await first(db, 'SELECT COUNT(*) AS c FROM mt_support_grants WHERE tenant_id=?', tenantId))?.c || 0);
    const rows = await all(db, 'SELECT g.*, p.name AS platform_name, p.email AS platform_email FROM mt_support_grants g LEFT JOIN mt_platform_users p ON p.id=g.platform_user_id WHERE g.tenant_id=? ORDER BY g.created_at DESC LIMIT ? OFFSET ?', tenantId, pageSize, offset);
    return respond(request, 'GET', { ok: true, grants: rows.map((g) => ({ id: g.id, platformUserId: g.platform_user_id, platformName: g.platform_name || '', platformEmail: g.platform_email || '', reason: g.reason, expiresAt: g.expires_at, revokedAt: g.revoked_at, createdAt: g.created_at })), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) });
  }
  if (method === 'POST') {
    requirePerm(auth, 'tenant.security.manage'); const body = await readJson(request);
    const platformEmail = str(body.platformEmail, 200).toLowerCase();
    const p = platformEmail
      ? await first(db, 'SELECT id FROM mt_platform_users WHERE lower(email)=? AND status=?', platformEmail, 'active')
      : await first(db, 'SELECT id FROM mt_platform_users WHERE id=? AND status=?', str(body.platformUserId, 80), 'active');
    if (!p) fail(400, 'platform_user_invalid'); const reason = requireReason(body); let hours = 1;
    if (body.hours !== undefined && body.hours !== null && body.hours !== '') {
      const hN = Number(body.hours); if (!Number.isFinite(hN) || hN <= 0) fail(400, 'invalid_option', { fields: ['hours'] });
      hours = Math.max(1, Math.min(72, Math.floor(hN)));
    }
    const ts = now(); const expiresAt = ts + hours * 3600000;
    const id = uuid();
    const sgIns = await run(db, "INSERT INTO mt_support_grants (id, tenant_id, platform_user_id, reason, granted_by, expires_at, created_at) SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM mt_support_grants WHERE tenant_id=? AND platform_user_id=? AND revoked_at IS NULL AND expires_at>?)", id, tenantId, p.id, reason, auth.userId, expiresAt, ts, tenantId, p.id, ts);
    if (!sgIns || !sgIns.meta || Number(sgIns.meta.changes) !== 1) fail(409, 'grant_exists');
    await audit(db, auth, 'support_grant.create', 'support_grant', id, p.id, reason, null, { expiresAt }, { ipHash: await ipHash(request, env) });
    return respond(request, 'POST', { ok: true, id });
  }
  if (seg.length === 1 && method === 'DELETE') {
    requirePerm(auth, 'tenant.security.manage'); const row = await first(db, 'SELECT * FROM mt_support_grants WHERE id=? AND tenant_id=?', seg[0], tenantId); if (!row) fail(404, 'grant_not_found'); if (row.revoked_at) fail(409, 'grant_already_revoked');
    const supportBody = await readJson(request).catch(() => ({}));
    const supportReason = requireReason(supportBody);
    const supportUpd = await run(db, 'UPDATE mt_support_grants SET revoked_at=? WHERE id=? AND tenant_id=? AND revoked_at IS NULL', now(), row.id, tenantId);
    if (!supportUpd || !supportUpd.meta || Number(supportUpd.meta.changes) !== 1) fail(409, 'grant_already_revoked');
    await run(db, "UPDATE mt_sessions SET revoked_at=? WHERE user_type='platform' AND support_mode=1 AND support_tenant_id=? AND user_id=? AND revoked_at IS NULL", now(), tenantId, row.platform_user_id);
    await audit(db, auth, 'support_grant.revoke', 'support_grant', row.id, row.platform_user_id, supportReason, null, null, { ipHash: await ipHash(request, env) });
    return respond(request, 'DELETE', { ok: true });
  }
  fail(405, 'method_not_allowed');
}

/* ============================================================
   多维表格 / 多字段关系 / 联动操作 / 3D 数字孪生工作区
   ------------------------------------------------------------
   工作区保存在 mt_records(resource='twin_workspace') 的单行 JSON 中，
   不新增表结构；读取和保存都按租户隔离，并做字段/关系/视图结构校验。
   ============================================================ */
const TWIN_MAX_BYTES = 180000;
const TWIN_FIELD_TYPES = ['text', 'longtext', 'number', 'date', 'select', 'multi_select', 'checkbox', 'url', 'email', 'relation', 'formula'];
function twinFieldValue(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'boolean') return v;
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => str(x, 200));
  if (v && typeof v === 'object') return {};
  return str(v, 2000);
}
function twinSafeKey(k) { return /^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(String(k || '')) && !['__proto__', 'prototype', 'constructor'].includes(String(k)); }
function twinSafeId(k) { return /^[A-Za-z0-9_-]{1,60}$/.test(String(k || '')); }
function planListJson(value, field) {
  if (!Array.isArray(value)) fail(400, 'invalid_plan_payload', { field });
  if (value.length > 100) fail(400, 'invalid_plan_payload', { field, message: '最多 100 项' });
  const out = value.map((x) => {
    if (typeof x === 'string') return str(x, 500);
    if (x && typeof x === 'object' && !Array.isArray(x)) {
      try { const j = JSON.stringify(x); if (j.length > 2000) fail(400, 'invalid_plan_payload', { field, message: '单项内容过长' }); return JSON.parse(j); } catch (e) { if (e instanceof HttpError) throw e; return null; }
    }
    return null;
  }).filter((x) => x !== null && x !== '');
  const json = JSON.stringify(out);
  if (json.length > 20000) fail(400, 'invalid_plan_payload', { field, message: '内容总长度过大' });
  return json;
}
function normalTwinField(raw, idx) {
  const f = raw && typeof raw === 'object' ? raw : {};
  const type = TWIN_FIELD_TYPES.includes(f.type) ? f.type : 'text';
  let safeKey = str(f.key, 60) || ('field_' + (idx + 1)); if (!twinSafeKey(safeKey)) safeKey = 'field_' + (idx + 1);
  const out = { id: str(f.id, 80) || ('fld-' + idx), key: safeKey, label: str(f.label, 80) || str(f.key, 60) || ('字段 ' + (idx + 1)), type: type };
  if (type === 'select' || type === 'multi_select') {
    const seenOpts = new Set();
    out.options = Array.isArray(f.options) ? f.options.slice(0, 80).map((x) => (x && typeof x === 'object' ? { value: str(x.value, 80), label: str(x.label || x.value, 80) } : str(x, 80))).filter((x) => { const v = typeof x === 'string' ? x : x.value; if (!v || seenOpts.has(v)) return false; seenOpts.add(v); return true; }) : [];
  }
  out.required = !!f.required;
  if (type === 'formula' && f.formula && typeof f.formula === 'object') {
    out.formula = { type: str(f.formula.type, 20) || 'rollup', relationId: str(f.formula.relationId, 80), fieldId: str(f.formula.fieldId, 80), aggregate: str(f.formula.aggregate, 20) || 'sum' };
  }
  if (f.defaultValue !== undefined) out.defaultValue = twinFieldValue(f.defaultValue);
  if (f.width !== undefined) out.width = Math.max(60, Math.min(480, int(f.width, 160)));
  return out;
}
function twinClampNumber(v, min, max, def) { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def; }
function sanitizeMcMoonState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const level = ['space', 'moon', 'surface', 'interior'].includes(raw.level) ? raw.level : 'surface';
  const zone = ['control', 'life', 'living'].includes(raw.zone) ? raw.zone : 'control';
  const p = raw.params && typeof raw.params === 'object' ? raw.params : {};
  const params = {
    gravity: Math.round(twinClampNumber(p.gravity, 0.5, 5, 1.62) * 100) / 100,
    power: Math.round(twinClampNumber(p.power, 0, 100, 86)),
    oxygen: Math.round(twinClampNumber(p.oxygen, 0, 100, 94)),
    habitatTemp: Math.round(twinClampNumber(p.habitatTemp, -40, 50, 22)),
    interiorLight: Math.round(twinClampNumber(p.interiorLight, 0, 100, 78)),
    quality: Math.round(twinClampNumber(p.quality, 50, 200, 100)),
    sunAngle: Math.round(twinClampNumber(p.sunAngle, -80, 180, 35)),
    sunAzimuth: Math.round(twinClampNumber(p.sunAzimuth, -180, 180, -35))
  };
  const objects = {}; const src = raw.objects && typeof raw.objects === 'object' && !Array.isArray(raw.objects) ? raw.objects : {};
  Object.keys(src).slice(0, 100).forEach((id) => {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return;
    const o = src[id] && typeof src[id] === 'object' && !Array.isArray(src[id]) ? src[id] : {};
    objects[id] = {
      x: Math.round(twinClampNumber(o.x, -50, 50, 0) * 10) / 10,
      z: Math.round(twinClampNumber(o.z, -50, 50, 0) * 10) / 10,
      rot: Math.round(twinClampNumber(o.rot, -360, 360, 0)),
      scale: twinClampNumber(o.scale, 0.4, 2.5, 1),
      status: ['online', 'standby', 'warning'].includes(o.status) ? o.status : 'online',
      efficiency: Math.round(twinClampNumber(o.efficiency, 0, 100, 88))
    };
  });
  return { level, zone, selectedId: str(raw.selectedId, 80), params, objects };
}
function normalizeTwinWorkspace(raw, strict = false) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = { version: 2, title: str(src.title, 120) || '多维表格 · 3D 数字孪生工作区', description: str(src.description, 400) || '', tables: [], relations: [], views: [], scenes: [] };
  const tableById = {};
  const tables = Array.isArray(src.tables) ? src.tables.slice(0, 30) : [];
  tables.forEach((tRaw, ti) => {
    const t = tRaw && typeof tRaw === 'object' ? tRaw : {};
    const rawTableId = str(t.id, 80);
    if (strict && rawTableId && !twinSafeId(rawTableId)) fail(400, 'twin_id_invalid', { entity: 'table', id: rawTableId });
    const id = rawTableId && twinSafeId(rawTableId) ? rawTableId : ('tbl-' + (ti + 1));
    if (tableById[id]) return;
    const fields = [];
    const fieldKeys = new Set();
    (Array.isArray(t.fields) ? t.fields.slice(0, 80) : []).forEach((fRaw, fi) => {
      const rawFieldKey = fRaw && typeof fRaw === 'object' ? str(fRaw.key, 60) : '';
      if (strict && rawFieldKey && !twinSafeKey(rawFieldKey)) fail(400, 'twin_field_key_invalid', { tableId: id, fieldKey: rawFieldKey, message: '字段标识只允许字母/数字/下划线且不能使用保留名称' });
      const f = normalTwinField(fRaw, fi);
      while (fieldKeys.has(f.key)) f.key = f.key + '_' + (fi + 1);
      fieldKeys.add(f.key); fields.push(f);
    });
    if (!fields.some((f) => f.key === 'id')) fields.unshift({ id: 'fld-id', key: 'id', label: '记录ID', type: 'text', required: true });
    const rows = [];
    const rowIds = new Set();
    (Array.isArray(t.rows) ? t.rows.slice(0, 5000) : []).forEach((rRaw, ri) => {
      const r = rRaw && typeof rRaw === 'object' ? rRaw : {};
      let rid = str(r.id, 80) || ('row-' + (ri + 1));
      while (rowIds.has(rid)) rid = rid + '-' + (ri + 1);
      rowIds.add(rid);
      const row = { id: rid };
      fields.forEach((f) => { row[f.key] = r[f.key] === undefined ? (f.type === 'checkbox' ? false : (f.type === 'number' ? 0 : '')) : twinFieldValue(r[f.key]); });
      row.id = rid;
      rows.push(row);
    });
    const table = { id, name: str(t.name, 80) || ('数据表 ' + (ti + 1)), icon: str(t.icon, 8) || '▦', description: str(t.description, 200) || '', fields, rows };
    tableById[id] = table; out.tables.push(table);
  });
  const relationIds = new Set();
  (Array.isArray(src.relations) ? src.relations.slice(0, 40) : []).forEach((rRaw, ri) => {
    const r = rRaw && typeof rRaw === 'object' ? rRaw : {};
    const left = tableById[str(r.leftTableId, 80)], right = tableById[str(r.rightTableId, 80)];
    if (!left || !right) { if (strict) fail(400, 'twin_relation_invalid', { relationId: str(r.id, 80), message: '表关系引用了不存在的数据表' }); return; }
    const leftKeys = new Set(left.fields.map((f) => f.key)), rightKeys = new Set(right.fields.map((f) => f.key));
    const mappings = (Array.isArray(r.mappings) ? r.mappings : []).slice(0, 10).map((m) => ({ leftField: str(m && m.leftField, 60), rightField: str(m && m.rightField, 60) })).filter((m) => leftKeys.has(m.leftField) && rightKeys.has(m.rightField));
    if (!mappings.length) { if (strict) fail(400, 'twin_relation_invalid', { relationId: str(r.id, 80), message: '表关系至少需要一个有效字段映射' }); return; }
    const sync = (Array.isArray(r.sync) ? r.sync : []).slice(0, 10).map((m) => ({ leftField: str(m && m.leftField, 60), rightField: str(m && m.rightField, 60) })).filter((m) => leftKeys.has(m.leftField) && rightKeys.has(m.rightField));
    const rawRelId = str(r.id, 80);
    if (strict && rawRelId && !twinSafeId(rawRelId)) fail(400, 'twin_id_invalid', { entity: 'relation', id: rawRelId });
    let id = rawRelId && twinSafeId(rawRelId) ? rawRelId : ('rel-' + (ri + 1));
    while (relationIds.has(id)) id = id + '-' + (ri + 1);
    relationIds.add(id);
    out.relations.push({ id, name: str(r.name, 100) || (left.name + ' ↔ ' + right.name), leftTableId: left.id, rightTableId: right.id, mappings, sync, mode: r.mode === 'one_to_many' ? 'one_to_many' : 'many_to_many' });
  });
  const relationSet = new Set(out.relations.map((r) => r.id));
  const sceneIds = new Set();
  (Array.isArray(src.scenes) ? src.scenes.slice(0, 30) : []).forEach((sRaw, si) => {
    const s = sRaw && typeof sRaw === 'object' ? sRaw : {};
    const rawSceneId = str(s.id, 80);
    if (strict && rawSceneId && !twinSafeId(rawSceneId)) fail(400, 'twin_id_invalid', { entity: 'scene', id: rawSceneId });
    let id = rawSceneId && twinSafeId(rawSceneId) ? rawSceneId : ('scene-' + (si + 1));
    while (sceneIds.has(id)) id = id + '-' + (si + 1);
    sceneIds.add(id);
    const bindings = [];
    const objectIds = new Set((s.scene && Array.isArray(s.scene.objects) ? s.scene.objects : []).map((o) => str(o && o.id, 80)).filter(Boolean));
    (Array.isArray(s.bindings) ? s.bindings.slice(0, 300) : []).forEach((bRaw) => {
      const b = bRaw && typeof bRaw === 'object' ? bRaw : {};
      const tb = tableById[str(b.tableId, 80)];
      if (!tb) { if (strict) fail(400, 'twin_binding_invalid', { sceneId: id, message: '3D 绑定引用了不存在的数据表' }); return; }
      const rowId = str(b.rowId, 80);
      if (rowId && !tb.rows.some((row) => row.id === rowId)) { if (strict) fail(400, 'twin_binding_invalid', { sceneId: id, message: '3D 绑定引用了不存在的记录' }); return; }
      if (!objectIds.has(str(b.objectId, 80))) { if (strict) fail(400, 'twin_binding_invalid', { sceneId: id, message: '3D 绑定引用了不存在的场景对象' }); return; }
      const labelField = str(b.labelField, 60) || 'name'; const statusField = str(b.statusField, 60) || 'status';
      const metricFields = Array.isArray(b.metricFields) ? b.metricFields.slice(0, 6).map((x) => str(x, 60)) : [];
      if (strict) {
        const fkeys = new Set(tb.fields.map((f) => f.key));
        if (b.labelField !== undefined && !fkeys.has(labelField)) fail(400, 'twin_binding_invalid', { sceneId: id, message: '3D 绑定标签字段不存在' });
        if (b.statusField !== undefined && !fkeys.has(statusField)) fail(400, 'twin_binding_invalid', { sceneId: id, message: '3D 绑定状态字段不存在' });
        if (metricFields.some((k) => !fkeys.has(k))) fail(400, 'twin_binding_invalid', { sceneId: id, message: '3D 绑定指标字段不存在' });
      }
      bindings.push({ objectId: str(b.objectId, 80), tableId: tb.id, rowId, labelField, statusField, metricFields, colorByStatus: b.colorByStatus !== false });
    });
    let sceneData = s.scene && typeof s.scene === 'object' && !Array.isArray(s.scene) ? s.scene : {};
    if (Object.prototype.hasOwnProperty.call(sceneData, 'moonState')) {
      const safeMoonState = sanitizeMcMoonState(sceneData.moonState);
      sceneData = Object.assign({}, sceneData);
      if (safeMoonState) sceneData.moonState = safeMoonState; else delete sceneData.moonState;
    }
    out.scenes.push({ id, name: str(s.name, 100) || ('3D 场景 ' + (si + 1)), title: str(s.title, 120) || (str(s.name, 100) || '3D 数字孪生场景'), scene: sceneData, bindings });
  });
  if (strict) {
    for (const table of out.tables) {
      for (const f of table.fields) {
        if (f.type !== 'formula') continue;
        const cfg = f.formula;
        if (!cfg || !cfg.relationId || !relationSet.has(cfg.relationId)) fail(400, 'twin_formula_invalid', { fieldId: f.id, field: f.key, message: '公式字段引用了不存在的表关系' });
        const rel = out.relations.find((r) => r.id === cfg.relationId);
        if (!rel || ![rel.leftTableId, rel.rightTableId].includes(table.id)) fail(400, 'twin_formula_invalid', { fieldId: f.id, field: f.key, message: '公式字段的关系未关联当前数据表' });
        const agg = cfg.aggregate || 'sum';
        if (!['sum', 'avg', 'min', 'max', 'lookup', 'count'].includes(agg)) fail(400, 'twin_formula_invalid', { fieldId: f.id, field: f.key, message: '公式字段汇总方式不合法' });
        const targetId = rel.leftTableId === table.id ? rel.rightTableId : rel.leftTableId;
        const target = tableById[targetId];
        if (agg !== 'count' && cfg.type !== 'count' && (!target || !cfg.fieldId || !target.fields.some((tf) => tf.key === cfg.fieldId))) fail(400, 'twin_formula_invalid', { fieldId: f.id, field: f.key, message: '公式字段目标字段不存在' });
      }
    }
  }
  (Array.isArray(src.views) ? src.views.slice(0, 60) : []).forEach((vRaw, vi) => {
    const v = vRaw && typeof vRaw === 'object' ? vRaw : {};
    const table = tableById[str(v.tableId, 80)];
    if (!table) { if (strict) fail(400, 'twin_view_invalid', { viewId: str(v.id, 80), message: '视图引用了不存在的数据表' }); return; }
    const type = ['grid', 'board', 'gallery', 'relation', 'calendar', 'twin3d'].includes(v.type) ? v.type : 'grid';
    const rawViewId = str(v.id, 80);
    if (strict && rawViewId && !twinSafeId(rawViewId)) fail(400, 'twin_id_invalid', { entity: 'view', id: rawViewId });
    if (strict) {
      if (type === 'relation' && str(v.relationId, 80) && !relationSet.has(str(v.relationId, 80))) fail(400, 'twin_view_invalid', { viewId: str(v.id, 80), message: '关系视图引用了不存在的表关系' });
      if (type === 'twin3d' && str(v.sceneId, 80) && !sceneIds.has(str(v.sceneId, 80))) fail(400, 'twin_view_invalid', { viewId: str(v.id, 80), message: '3D 视图引用了不存在的场景' });
      if (['board', 'gallery', 'calendar'].includes(type) && str(v.groupField, 60) && !table.fields.some((f) => f.key === str(v.groupField, 60))) fail(400, 'twin_view_invalid', { viewId: str(v.id, 80), message: '分组视图引用了不存在的字段' });
    }
    const view = { id: (rawViewId && twinSafeId(rawViewId) ? rawViewId : ('view-' + (vi + 1))), name: str(v.name, 100) || (table.name + '视图'), tableId: table.id, type: type };
    if (type === 'board' || type === 'calendar' || type === 'gallery') view.groupField = str(v.groupField, 60) || '';
    if (type === 'relation') view.relationId = relationSet.has(str(v.relationId, 80)) ? str(v.relationId, 80) : (out.relations[0] ? out.relations[0].id : '');
    if (strict) {
      const rawFilters = Array.isArray(v.filters) ? v.filters : [];
      for (const rf of rawFilters) {
        const ff = str(rf && rf.field, 60);
        if (!table.fields.some((tf) => tf.key === ff)) fail(400, 'twin_view_invalid', { viewId: str(v.id, 80), message: '视图筛选条件引用了不存在的字段' });
        if (!['eq', 'neq', 'contains', 'gt', 'lt', 'not_empty'].includes(rf && rf.op)) fail(400, 'twin_view_invalid', { viewId: str(v.id, 80), message: '视图筛选操作符不合法' });
      }
      if (str(v.sortField, 60) && !table.fields.some((tf) => tf.key === str(v.sortField, 60))) fail(400, 'twin_view_invalid', { viewId: str(v.id, 80), message: '视图排序字段不存在' });
    }
    if (type === 'twin3d') {
      view.sceneId = sceneIds.has(str(v.sceneId, 80)) ? str(v.sceneId, 80) : (out.scenes[0] ? out.scenes[0].id : '');
      view.relationId = relationSet.has(str(v.relationId, 80)) ? str(v.relationId, 80) : '';
    }
    view.sortField = str(v.sortField, 60) || ''; view.sortDir = v.sortDir === 'desc' ? 'desc' : 'asc';
    view.filters = Array.isArray(v.filters) ? v.filters.slice(0, 12).map((f) => ({ field: str(f && f.field, 60), op: ['eq', 'neq', 'contains', 'gt', 'lt', 'not_empty'].includes(f && f.op) ? f.op : 'eq', value: twinFieldValue(f && f.value) })).filter((f) => table.fields.some((x) => x.key === f.field)) : [];
    view.hiddenFields = Array.isArray(v.hiddenFields) ? v.hiddenFields.slice(0, 80).map((x) => str(x, 60)).filter((k) => table.fields.some((f) => f.key === k)) : [];
    view.limit = Math.max(5, Math.min(500, int(v.limit, 50)));
    out.views.push(view);
  });
  if (JSON.stringify(out).length > TWIN_MAX_BYTES) fail(413, 'twin_workspace_too_large', { limit: TWIN_MAX_BYTES });
  return out;
}
function defaultTwinWorkspace() {
  return {
    title: '智算基础设施数字孪生', description: '多维表格、多字段关系联动与 3D 数字孪生一体化工作台（示例数据，可直接编辑）',
    tables: [
      { id: 'sites', name: '站点与机房', icon: '⌂', fields: [
        { id: 'f_id', key: 'id', label: '站点ID', type: 'text', required: true },
        { id: 'f_name', key: 'name', label: '站点名称', type: 'text', required: true },
        { id: 'f_loc', key: 'location', label: '位置', type: 'text' },
        { id: 'f_tier', key: 'tier', label: '保障等级', type: 'select', options: ['A', 'B', 'C'] },
        { id: 'f_cap', key: 'capacity', label: '机柜容量', type: 'number' },
        { id: 'f_status', key: 'status', label: '运行状态', type: 'select', options: ['online', 'active', 'warning', 'alert', 'offline'] },
        { id: 'f_lng', key: 'lng', label: '经度', type: 'number' },
        { id: 'f_lat', key: 'lat', label: '纬度', type: 'number' },
        { id: 'f_mgr', key: 'manager', label: '负责人', type: 'text' }
      ], rows: [
        { id: 's1', name: '上海临港智算中心', location: '上海市浦东新区 · 临港新片区', tier: 'A', capacity: 1200, status: 'warning', lng: 121.922, lat: 30.886, manager: '陈工' },
        { id: 's2', name: '苏州工业园边缘节点', location: '江苏省苏州市 · 工业园区', tier: 'B', capacity: 600, status: 'online', lng: 120.62, lat: 31.31, manager: '林工' },
        { id: 's3', name: '杭州云栖灾备中心', location: '浙江省杭州市 · 云栖小镇', tier: 'A', capacity: 900, status: 'online', lng: 120.08, lat: 30.19, manager: '周工' },
        { id: 's4', name: '成都天府算力站', location: '四川省成都市 · 天府新区', tier: 'B', capacity: 480, status: 'alert', lng: 104.07, lat: 30.67, manager: '王工' }
      ] },
      { id: 'assets', name: '设备资产台账', icon: '▣', fields: [
        { id: 'f_id', key: 'id', label: '资产ID', type: 'text', required: true },
        { id: 'f_name', key: 'name', label: '资产名称', type: 'text', required: true },
        { id: 'f_type', key: 'type', label: '设备类型', type: 'select', options: ['server', 'storage', 'network', 'power', 'sensor', 'building'] },
        { id: 'f_status', key: 'status', label: '状态', type: 'select', options: ['online', 'active', 'warning', 'alert', 'offline'] },
        { id: 'f_site', key: 'siteId', label: '所属站点ID', type: 'text' },
        { id: 'f_sitename', key: 'siteName', label: '所属站点', type: 'text' },
        { id: 'f_zone', key: 'zone', label: '区域', type: 'text' },
        { id: 'f_owner', key: 'owner', label: '责任人', type: 'text' },
        { id: 'f_temp', key: 'temperature', label: '温度℃', type: 'number' },
        { id: 'f_load', key: 'load', label: '负载%', type: 'number' },
        { id: 'f_power', key: 'power', label: '功率kW', type: 'number' }
      ], rows: [
        { id: 'a1', name: '液冷计算节点 A-01', type: 'server', status: 'warning', siteId: 's1', siteName: '上海临港智算中心', zone: 'A 区', owner: '陈工', temperature: 47, load: 82, power: 18.4 },
        { id: 'a2', name: '全闪存储阵列 S-02', type: 'storage', status: 'online', siteId: 's1', siteName: '上海临港智算中心', zone: 'B 区', owner: '陈工', temperature: 24, load: 61, power: 7.8 },
        { id: 'a3', name: '骨干网络核心 N-01', type: 'network', status: 'online', siteId: 's1', siteName: '上海临港智算中心', zone: 'A 区', owner: '周工', temperature: 31, load: 54, power: 4.2 },
        { id: 'a4', name: '边缘 AI 网关 E-07', type: 'network', status: 'active', siteId: 's2', siteName: '苏州工业园边缘节点', zone: '机房 1', owner: '林工', temperature: 29, load: 68, power: 2.1 },
        { id: 'a5', name: '储能电池柜 P-03', type: 'power', status: 'alert', siteId: 's2', siteName: '苏州工业园边缘节点', zone: '能源区', owner: '林工', temperature: 41, load: 91, power: 28.5 },
        { id: 'a6', name: '灾备对象存储 S-09', type: 'storage', status: 'online', siteId: 's3', siteName: '杭州云栖灾备中心', zone: 'C 区', owner: '周工', temperature: 25, load: 58, power: 8.4 },
        { id: 'a7', name: '环境传感阵列 T-12', type: 'sensor', status: 'online', siteId: 's3', siteName: '杭州云栖灾备中心', zone: '机房', owner: '周工', temperature: 22, load: 20, power: 0.6 },
        { id: 'a8', name: 'AI 推理服务器 G-05', type: 'server', status: 'warning', siteId: 's4', siteName: '成都天府算力站', zone: '核心区', owner: '王工', temperature: 52, load: 88, power: 14.7 }
      ] },
      { id: 'tasks', name: '运维任务', icon: '✓', fields: [
        { id: 'f_id', key: 'id', label: '任务ID', type: 'text', required: true },
        { id: 'f_title', key: 'title', label: '任务', type: 'text', required: true },
        { id: 'f_assetid', key: 'assetId', label: '关联资产ID', type: 'text' },
        { id: 'f_assetname', key: 'assetName', label: '关联资产', type: 'text' },
        { id: 'f_status', key: 'status', label: '状态', type: 'select', options: ['open', 'in_progress', 'done', 'blocked'] },
        { id: 'f_prio', key: 'priority', label: '优先级', type: 'select', options: ['P0', 'P1', 'P2'] },
        { id: 'f_prog', key: 'progress', label: '进度%', type: 'number' },
        { id: 'f_owner', key: 'owner', label: '负责人', type: 'text' },
        { id: 'f_due', key: 'due', label: '截止日期', type: 'date' }
      ], rows: [
        { id: 't1', title: 'A-01 液冷回路压差异常排查', assetId: 'a1', assetName: '液冷计算节点 A-01', status: 'in_progress', priority: 'P1', progress: 62, owner: '陈工', due: '2026-12-24' },
        { id: 't2', title: 'P-03 储能柜 BMS 告警处置', assetId: 'a5', assetName: '储能电池柜 P-03', status: 'open', priority: 'P0', progress: 15, owner: '林工', due: '2026-12-22' },
        { id: 't3', title: 'E-07 边缘网关固件升级', assetId: 'a4', assetName: '边缘 AI 网关 E-07', status: 'in_progress', priority: 'P2', progress: 78, owner: '林工', due: '2026-12-26' },
        { id: 't4', title: 'G-05 推理卡温度治理', assetId: 'a8', assetName: 'AI 推理服务器 G-05', status: 'open', priority: 'P1', progress: 8, owner: '王工', due: '2026-12-25' }
      ] }
    ],
    relations: [
      { id: 'rel_asset_site', name: '设备所属站点', leftTableId: 'assets', rightTableId: 'sites', mappings: [{ leftField: 'siteId', rightField: 'id' }], sync: [{ leftField: 'siteName', rightField: 'name' }], mode: 'many_to_many' },
      { id: 'rel_asset_task', name: '设备运维任务', leftTableId: 'assets', rightTableId: 'tasks', mappings: [{ leftField: 'id', rightField: 'assetId' }], sync: [{ leftField: 'name', rightField: 'assetName' }], mode: 'many_to_many' }
    ],
    views: [
      { id: 'v_assets_grid', name: '设备资产台账', tableId: 'assets', type: 'grid', sortField: 'id', sortDir: 'asc' },
      { id: 'v_assets_board', name: '资产状态看板', tableId: 'assets', type: 'board', groupField: 'status' },
      { id: 'v_assets_relation', name: '设备 ↔ 站点联动', tableId: 'assets', type: 'relation', relationId: 'rel_asset_site' },
      { id: 'v_sites_grid', name: '站点与机房', tableId: 'sites', type: 'grid' },
      { id: 'v_tasks_grid', name: '运维任务', tableId: 'tasks', type: 'grid' },
      { id: 'v_twin3d', name: '3D 孪生联动视图', tableId: 'assets', type: 'twin3d', sceneId: 'scene_dc', relationId: 'rel_asset_site' }
    ],
    scenes: [{ id: 'scene_dc', name: '智算中心 3D 孪生', title: '智算中心 · 设备数字孪生', scene: exampleTwinScene(), bindings: [
      { objectId: 'asset-a1', tableId: 'assets', rowId: 'a1', labelField: 'name', statusField: 'status', metricFields: ['temperature', 'load'], colorByStatus: true },
      { objectId: 'asset-a2', tableId: 'assets', rowId: 'a2', labelField: 'name', statusField: 'status', metricFields: ['temperature', 'load'], colorByStatus: true },
      { objectId: 'asset-a3', tableId: 'assets', rowId: 'a3', labelField: 'name', statusField: 'status', metricFields: ['temperature', 'load'], colorByStatus: true },
      { objectId: 'asset-a4', tableId: 'assets', rowId: 'a4', labelField: 'name', statusField: 'status', metricFields: ['temperature', 'load'], colorByStatus: true },
      { objectId: 'asset-a5', tableId: 'assets', rowId: 'a5', labelField: 'name', statusField: 'status', metricFields: ['temperature', 'load'], colorByStatus: true },
      { objectId: 'asset-a6', tableId: 'assets', rowId: 'a6', labelField: 'name', statusField: 'status', metricFields: ['temperature', 'load'], colorByStatus: true },
      { objectId: 'asset-a7', tableId: 'assets', rowId: 'a7', labelField: 'name', statusField: 'status', metricFields: ['temperature', 'load'], colorByStatus: true },
      { objectId: 'asset-a8', tableId: 'assets', rowId: 'a8', labelField: 'name', statusField: 'status', metricFields: ['temperature', 'load'], colorByStatus: true }
    ] }]
  };
}
function exampleTwinScene() {
  return {
    preset: 'custom', title: '智算中心 · 设备数字孪生', subtitle: '设备台账 / 站点关系 / 实时状态与 3D 场景双向联动',
    theme: 'studio', distance: 26, center: [0, 1.2, 0], floor: 12, grid: true, camera: { rotX: 0.52, rotY: -0.62 }, animated: true,
    objects: [
      { id: 'ground', name: '园区平台', type: 'cylinder', x: 0, y: -0.14, z: 0, radius: 8.2, height: 0.28, color: '#18263b', status: 'online', label: false, showLabel: false },
      { id: 'asset-a1', name: '液冷计算节点 A-01', type: 'box', x: -4.6, y: 1.5, z: -2.8, w: 2.0, h: 3.0, d: 2.0, color: '#f59e0b', status: 'warning', metrics: { '温度': '47℃', '负载': '82%' } },
      { id: 'asset-a2', name: '全闪存储阵列 S-02', type: 'box', x: -1.9, y: 1.25, z: -3.0, w: 1.8, h: 2.5, d: 1.9, color: '#22c55e', status: 'online', metrics: { '温度': '24℃', '负载': '61%' } },
      { id: 'asset-a3', name: '骨干网络核心 N-01', type: 'box', x: 0.8, y: 1.35, z: -3.0, w: 1.8, h: 2.7, d: 1.9, color: '#22c55e', status: 'online', metrics: { '温度': '31℃', '负载': '54%' } },
      { id: 'asset-a4', name: '边缘 AI 网关 E-07', type: 'box', x: 3.6, y: 1.05, z: -2.6, w: 1.6, h: 2.1, d: 1.6, color: '#38bdf8', status: 'active', metrics: { '温度': '29℃', '负载': '68%' } },
      { id: 'asset-a5', name: '储能电池柜 P-03', type: 'cylinder', x: -3.8, y: 1.15, z: 1.2, radius: 1.05, height: 2.3, color: '#ef4444', status: 'alert', metrics: { '温度': '41℃', '负载': '91%' } },
      { id: 'asset-a6', name: '灾备对象存储 S-09', type: 'box', x: -0.6, y: 1.2, z: 1.4, w: 2.2, h: 2.4, d: 2.0, color: '#22c55e', status: 'online', metrics: { '温度': '25℃', '负载': '58%' } },
      { id: 'asset-a7', name: '环境传感阵列 T-12', type: 'sphere', x: 2.4, y: 0.9, z: 1.0, radius: 0.62, color: '#22c55e', status: 'online', metrics: { '温度': '22℃', '负载': '20%' } },
      { id: 'asset-a8', name: 'AI 推理服务器 G-05', type: 'box', x: 4.8, y: 1.5, z: 1.6, w: 2.0, h: 3.0, d: 2.0, color: '#f59e0b', status: 'warning', metrics: { '温度': '52℃', '负载': '88%' } },
      { id: 'backbone', name: '骨干链路', type: 'path', x: 0, y: 0.12, z: 0, points: [[-4.6, -2.8], [-1.9, -3.0], [0.8, -3.0], [3.6, -2.6], [4.8, 1.6]], width: 0.16, color: '#38bdf8', dashed: true, flow: true, label: false, showLabel: false },
      { id: 'power-link', name: '供能链路', type: 'path', x: 0, y: 0.1, z: 0, points: [[-3.8, 1.2], [-0.6, 1.4], [2.4, 1.0], [4.8, 1.6]], width: 0.14, color: '#f59e0b', dashed: true, label: false, showLabel: false }
    ],
    stats: [{ label: '资产在线', value: '5 / 8', status: 'online' }, { label: '告警设备', value: '1', status: 'alert' }, { label: '预警设备', value: '2', status: 'warning' }],
    tasks: [{ name: 'P-03 储能柜告警处置', status: '待执行', owner: '林工', progress: 15 }],
    instruments: [{ name: 'DCIM 采集网关', value: 'DCIM-01', status: 'online' }]
  };
}
async function twinLoad(db, tenantId) {
  const row = await first(db, "SELECT * FROM mt_records WHERE scope='tenant' AND tenant_id=? AND resource='twin_workspace' AND deleted_at IS NULL LIMIT 1", tenantId);
  if (!row) return { workspace: normalizeTwinWorkspace(defaultTwinWorkspace()), updatedAt: 0, row: null, exists: false };
  const ws = normalizeTwinWorkspace(safeJson(row.data_json, {}));
  return { workspace: ws, updatedAt: Number(row.updated_at) || 0, row, exists: true };
}
async function twinSave(db, tenantId, workspace, existingRow, expectedUpdatedAt, auth, request, env, reason, action) {
  const json = JSON.stringify(workspace);
  if (json.length > TWIN_MAX_BYTES) fail(413, 'twin_workspace_too_large', { limit: TWIN_MAX_BYTES });
  const ts = Math.max(now(), existingRow ? Number(existingRow.updated_at || 0) + 1 : now());
  if (existingRow) {
    const hasExpected = expectedUpdatedAt !== undefined && expectedUpdatedAt !== null && expectedUpdatedAt !== '';
    if (action === 'save' && !hasExpected) fail(428, 'expected_updated_at_required', { updatedAt: Number(existingRow.updated_at) || 0 });
    if (hasExpected && Math.floor(Number(expectedUpdatedAt)) !== Number(existingRow.updated_at)) fail(409, 'twin_workspace_changed', { updatedAt: Number(existingRow.updated_at) || 0 });
    const upd = await run(db, 'UPDATE mt_records SET name=?, data_json=?, updated_by=?, updated_at=? WHERE id=? AND tenant_id=? AND updated_at=?', workspace.title, json, auth.userId, ts, existingRow.id, tenantId, existingRow.updated_at);
    if (!upd || !upd.meta || Number(upd.meta.changes) !== 1) fail(409, 'twin_workspace_changed', { updatedAt: Number(existingRow.updated_at) || 0 });
  } else {
    const hasExpected = expectedUpdatedAt !== undefined && expectedUpdatedAt !== null && expectedUpdatedAt !== '';
    if (hasExpected && Number(expectedUpdatedAt) !== 0) fail(409, 'twin_workspace_changed', { updatedAt: 0 });
    const id = 'twin_' + tenantId;
    try {
      await run(db, 'INSERT INTO mt_records (id, scope, tenant_id, resource, name, status, data_json, created_by, updated_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, 'tenant', tenantId, 'twin_workspace', workspace.title, 'active', json, auth.userId, auth.userId, ts, ts);
    } catch (e) {
      if (/unique|constraint/i.test(String(e && e.message ? e.message : e))) fail(409, 'twin_workspace_changed', { updatedAt: 0 });
      throw e;
    }
  }
  await audit(db, auth, action === 'save' ? 'twin.workspace.save' : 'twin.workspace.operate', 'twin_workspace', 'twin_' + tenantId, workspace.title, reason, null, { tables: workspace.tables.length, relations: workspace.relations.length, views: workspace.views.length, scenes: workspace.scenes.length }, { ipHash: await ipHash(request, env) });
  return ts;
}
function twinCoerceFieldValue(field, raw) {
  if (field.type === 'checkbox') return raw === true || raw === 1 || raw === '1' || raw === 'true';
  if (field.type === 'number') {
    if (raw === '' || raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '')) fail(400, 'invalid_number', { fields: [field.key], message: '请输入数字' });
    if (typeof raw === 'object') fail(400, 'invalid_value', { fields: [field.key], message: '该字段只接受数字值' });
    const n = Number(raw); if (!Number.isFinite(n)) fail(400, 'invalid_number', { fields: [field.key], message: '请输入数字' });
    return n;
  }
  if (field.type === 'select') {
    if (raw !== undefined && raw !== null && typeof raw === 'object') fail(400, 'invalid_value', { fields: [field.key], message: '该字段只接受文本值' });
    const val = str(raw, 200);
    const opts = (field.options || []).map((o) => (typeof o === 'string' ? o : o.value));
    if (val !== '' && opts.length && !opts.includes(val)) fail(400, 'invalid_option', { fields: [field.key] });
    return val;
  }
  if (field.type === 'multi_select') {
    let arr;
    if (Array.isArray(raw)) {
      if (raw.some((x) => x !== null && typeof x === 'object')) fail(400, 'invalid_value', { fields: [field.key], message: '多选字段只接受文本选项' });
      arr = raw.map((x) => str(x, 200)).filter(Boolean);
    } else {
      if (raw !== undefined && raw !== null && typeof raw === 'object') fail(400, 'invalid_value', { fields: [field.key], message: '多选字段只接受文本选项' });
      arr = String(raw == null ? '' : raw).split(/[,，]/).map((x) => x.trim()).filter(Boolean);
    }
    const opts = (field.options || []).map((o) => (typeof o === 'string' ? o : o.value));
    if (opts.length && arr.some((x) => !opts.includes(x))) fail(400, 'invalid_option', { fields: [field.key] });
    return arr.slice(0, 50);
  }
  if (raw && typeof raw === 'object') fail(400, 'invalid_value', { fields: [field.key], message: '该字段只接受文本值' });
  const val = twinFieldValue(raw);
  if (field.type === 'date' && val) {
    const dt = new Date(val + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(val) || Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== val) fail(400, 'invalid_date', { fields: [field.key], message: '日期格式必须为 YYYY-MM-DD 且为真实日期' });
  }
  if (field.type === 'email' && val && !validAdminEmail(val)) fail(400, 'invalid_email', { fields: [field.key] });
  if (field.type === 'url' && val && !/^https?:\/\/[^\s]+$/i.test(val)) fail(400, 'invalid_url', { fields: [field.key] });
  return val;
}
function twinRequiredOk(field, value) {
  if (!field || !field.required) return true;
  if (Array.isArray(value)) return value.length > 0;
  if (field.type === 'checkbox') return value === true;
  return !(value === '' || value === null || value === undefined);
}
function twinTable(ws, tableId) { return (ws.tables || []).filter((t) => t.id === tableId)[0] || null; }
function twinRow(table, rowId) { return (table.rows || []).filter((r) => r.id === rowId)[0] || null; }
function twinField(table, fieldKey) { return (table.fields || []).filter((f) => f.key === fieldKey)[0] || null; }
function twinCompare(v) { if (v === undefined || v === null) return ''; if (Array.isArray(v)) return v.map((x) => String(x)).join('|').trim(); return String(v).trim(); }
function twinMatchRows(ws, relation, sourceTableId, sourceRow) {
  const isLeft = relation.leftTableId === sourceTableId;
  const target = twinTable(ws, isLeft ? relation.rightTableId : relation.leftTableId);
  if (!target) return [];
  for (const m of relation.mappings || []) {
    const sf = isLeft ? m.leftField : m.rightField;
    if (!twinCompare(sourceRow[sf])) return [];
  }
  return (target.rows || []).filter((row) => (relation.mappings || []).every((m) => {
    const sf = isLeft ? m.leftField : m.rightField;
    const tf = isLeft ? m.rightField : m.leftField;
    return twinCompare(row[tf]) === twinCompare(sourceRow[sf]);
  }));
}
function twinPropagate(ws, tableId, rowId, fieldKey, value, changes) {
  const queue = [{ tableId, rowId, fieldKey, value }]; const visited = new Set();
  let guard = 0;
  while (queue.length) {
    if (guard++ >= 500) fail(400, 'twin_propagation_limit', { message: '联动传播超过 500 个单元格，请简化同步映射或公式后重试' });
    const job = queue.shift();
    const key = job.tableId + '|' + job.rowId + '|' + job.fieldKey;
    if (visited.has(key)) continue; visited.add(key);
    const table = twinTable(ws, job.tableId); if (!table) continue;
    const row = twinRow(table, job.rowId); if (!row) continue;
    const fld = twinField(table, job.fieldKey); if (!fld) continue;
    const nextVal = twinFieldValue(job.value);
    if (twinCompare(row[job.fieldKey]) !== twinCompare(nextVal)) { row[job.fieldKey] = nextVal; if (changes) changes.push({ tableId: job.tableId, rowId: job.rowId, fieldId: fld.id, field: job.fieldKey, value: nextVal }); }
    for (const rel of ws.relations || []) {
      const isLeft = rel.leftTableId === job.tableId ? true : (rel.rightTableId === job.tableId ? false : null);
      if (isLeft === null) continue;
      const matches = twinMatchRows(ws, rel, job.tableId, row);
      if (!matches.length) continue;
      const otherTableId = isLeft ? rel.rightTableId : rel.leftTableId;
      const otherTable = twinTable(ws, otherTableId); if (!otherTable) continue;
      for (const m of rel.sync || []) {
        const fromKey = isLeft ? m.leftField : m.rightField;
        const toKey = isLeft ? m.rightField : m.leftField;
        if (fromKey !== job.fieldKey) continue;
        if (!twinField(otherTable, toKey)) continue;
        for (const targetRow of matches) queue.push({ tableId: otherTableId, rowId: targetRow.id, fieldKey: toKey, value: nextVal });
      }
    }
  }
}
async function handleTwinWorkspace(request, env, db, seg, method, url, auth) {
  const tenantId = requireTenant(auth);
  if (!seg.length && method === 'GET') {
    requirePerm(auth, 'tenant.twin.view');
    const loaded = await twinLoad(db, tenantId);
    return respond(request, 'GET', { ok: true, workspace: loaded.workspace, updatedAt: loaded.updatedAt, exists: loaded.exists });
  }
  if (!seg.length && method === 'PUT') {
    requirePerm(auth, 'tenant.twin.manage');
    const body = await readJson(request);
    const reason = requireReason(body);
    const rawWs = body.workspace && typeof body.workspace === 'object' && !Array.isArray(body.workspace) ? body.workspace : null;
    if (!rawWs) fail(400, 'twin_workspace_invalid', { message: 'workspace 必须为对象' });
    const workspace = normalizeTwinWorkspace(rawWs, true);
    const existing = await first(db, "SELECT * FROM mt_records WHERE scope='tenant' AND tenant_id=? AND resource='twin_workspace' AND deleted_at IS NULL LIMIT 1", tenantId);
    const updatedAt = await twinSave(db, tenantId, workspace, existing, body.expectedUpdatedAt, auth, request, env, reason, 'save');
    return respond(request, 'PUT', { ok: true, workspace, updatedAt });
  }
  if (seg[0] === 'ops' && method === 'POST') {
    requirePerm(auth, 'tenant.twin.manage');
    const body = await readJson(request);
    const reason = requireReason(body);
    const action = str(body.action, 30);
    const loaded = await twinLoad(db, tenantId);
    const ws = loaded.workspace;
    const changes = [];
    if (action === 'updateCell') {
      const table = twinTable(ws, str(body.tableId, 80)); if (!table) fail(404, 'twin_table_not_found');
      const row = twinRow(table, str(body.rowId, 80)); if (!row) fail(404, 'twin_record_not_found');
      const field = twinField(table, str(body.fieldId, 80)) || twinField(table, str(body.fieldId, 60)); if (!field) fail(404, 'twin_field_not_found');
      if (field.key === 'id') fail(400, 'twin_field_immutable', { fields: ['id'], message: '记录ID为主键，不可修改' });
      if (field.type === 'formula') fail(400, 'twin_field_readonly', { fields: [field.key], message: '公式/汇总字段由系统自动计算，不可直接修改' });
      const value = twinCoerceFieldValue(field, body.value);
      if (!twinRequiredOk(field, value)) fail(400, 'twin_required_field', { fields: [field.key], message: '必填字段不能为空' });
      row[field.key] = value;
      changes.push({ tableId: table.id, rowId: row.id, fieldId: field.id, field: field.key, value });
      twinPropagate(ws, table.id, row.id, field.key, value, changes);
    } else if (action === 'linkOperation') {
      const rel = (ws.relations || []).filter((r) => r.id === str(body.relationId, 80))[0]; if (!rel) fail(404, 'twin_relation_not_found');
      const sourceTableId = str(body.sourceTableId, 80);
      if (![rel.leftTableId, rel.rightTableId].includes(sourceTableId)) fail(400, 'twin_relation_invalid', { message: '源表不属于该关系' });
      const sourceTable = twinTable(ws, sourceTableId); if (!sourceTable) fail(404, 'twin_table_not_found');
      const sourceRow = twinRow(sourceTable, str(body.sourceRowId, 80)); if (!sourceRow) fail(404, 'twin_record_not_found');
      const targets = twinMatchRows(ws, rel, sourceTableId, sourceRow);
      const targetTable = twinTable(ws, sourceTableId === rel.leftTableId ? rel.rightTableId : rel.leftTableId);
      const updates = body.changes && typeof body.changes === 'object' && !Array.isArray(body.changes) ? body.changes : {};
      const unknownKeys = Object.keys(updates).filter((k) => !twinField(targetTable, k));
      if (unknownKeys.length) fail(400, 'twin_field_not_found', { fields: unknownKeys });
      const allowedKeys = Object.keys(updates);
      if (!allowedKeys.length) fail(400, 'twin_field_not_found');
      if (!targets.length) fail(409, 'twin_no_linked_records', { message: '当前记录没有关联记录' });
      const parsedUpdates = allowedKeys.map((k) => {
        const f = twinField(targetTable, k);
        if (k === 'id') fail(400, 'twin_field_immutable', { fields: ['id'], message: '记录ID为主键，不可修改' });
        if (f.type === 'formula') fail(400, 'twin_field_readonly', { fields: [k], message: '公式/汇总字段由系统自动计算，不可直接修改' });
        const val = twinCoerceFieldValue(f, updates[k]);
        if (!twinRequiredOk(f, val)) fail(400, 'twin_required_field', { fields: [k], message: '必填字段不能为空' });
        return { k: k, f: f, value: val };
      });
      for (const tr of targets) {
        for (const pu of parsedUpdates) {
          tr[pu.k] = pu.value;
          changes.push({ tableId: targetTable.id, rowId: tr.id, fieldId: pu.f.id, field: pu.k, value: pu.value });
          twinPropagate(ws, targetTable.id, tr.id, pu.k, pu.value, changes);
        }
      }
    } else fail(400, 'twin_action_invalid');
    const updatedAt = await twinSave(db, tenantId, ws, loaded.row, undefined, auth, request, env, reason, 'ops');
    return respond(request, 'POST', { ok: true, workspace: ws, updatedAt, changes });
  }
  fail(405, 'method_not_allowed');
}

/* ============================================================
   Generic records (billing / content / community / etc.)
   ============================================================ */
function recordRow(r) {
  const data = safeJson(r.data_json, {});
  return Object.assign({}, data, { id: r.id, name: r.name || data.name || data.title || '', status: r.status, resource: r.resource, tenantId: r.tenant_id, createdAt: r.created_at, updatedAt: r.updated_at, createdBy: r.created_by, updatedBy: r.updated_by, data });
}
async function handleRecords(request, env, db, seg, method, url, auth, resource) {

  const cfg = resourceConfig(resource); if (!cfg) fail(404, 'resource_not_found');
  if (cfg.scope === 'platform') { requirePlatform(auth); requirePerm(auth, cfg.permView); }
  else { requireTenant(auth); requirePerm(auth, cfg.permView); }
  const tenantId = cfg.scope === 'tenant' ? auth.tenantId : '';
  if (seg[0] === 'export' && method === 'GET') {
    if (!cfg.export) fail(404, 'export_not_supported'); requirePerm(auth, cfg.export); const reason = str(url.searchParams.get('reason'), 300); if (!reason) fail(400, 'reason_required');
    const where = ['scope=?', 'tenant_id=?', 'resource=?', 'deleted_at IS NULL']; const args = [cfg.scope, tenantId, resource];
    const q = str(url.searchParams.get('q'), 100); if (q) { where.push("(name LIKE ? ESCAPE '\\' OR data_json LIKE ? ESCAPE '\\' OR status LIKE ? ESCAPE '\\')"); const l = likePattern(q); args.push(l, l, l); }
    const status = str(url.searchParams.get('status'), 40); if (status) { where.push('status=?'); args.push(status); }
    const rows = await all(db, 'SELECT * FROM mt_records WHERE ' + where.join(' AND ') + ' ORDER BY updated_at DESC LIMIT 10001', ...args);
    if (rows.length > 10000) fail(413, 'export_too_large', { limit: 10000 });
    const list = rows.map(recordRow); const keys = Array.from(new Set(list.reduce((a, r) => a.concat(Object.keys(r.data || {})), [])));
    const headers = ['ID', '名称', '状态'].concat(keys.map((k) => k));
    const csvRows = list.map((r) => Object.assign({ ID: r.id, 名称: r.name, 状态: r.status }, r.data || {}));
    await audit(db, auth, 'record.export', resource, '', cfg.label + '导出', reason, null, { count: list.length }, { ipHash: await ipHash(request, env) });
    return textResponse(request, 'GET', '\ufeff' + csv(csvRows, headers), 'text/csv; charset=utf-8', resource + '.csv');
  }
  if (resource === 'articles' && seg[0] === 'batch' && method === 'POST') {
    requirePerm(auth, 'tenant.articles.batch'); const body = await readJson(request);
    if (Array.isArray(body.ids) && body.ids.length > 500) fail(400, 'too_many_items', { field: 'ids', limit: 500 });
    const ids = Array.isArray(body.ids) ? Array.from(new Set(body.ids.map((x) => str(x, 80)).filter(Boolean))).slice(0, 500) : []; if (!ids.length) fail(400, 'ids_required'); const action = str(body.action, 30); const reason = requireReason(body);
    const batchActionPerm = { approve: 'tenant.articles.review', reject: 'tenant.articles.review', offline: 'tenant.articles.offline', trash: 'tenant.articles.trash' }[action];
    if (!batchActionPerm) fail(400, 'unknown_action');
    requirePerm(auth, batchActionPerm);
    const ts = now(); let changed = 0; const errors = [];
    for (const id of ids) {
      const row = await first(db, 'SELECT * FROM mt_records WHERE id=? AND scope=? AND tenant_id=? AND resource=? AND deleted_at IS NULL', id, 'tenant', tenantId, 'articles'); if (!row) { errors.push({ id, error: 'not_found' }); continue; }
      const rowTs = Math.max(now(), Number(row.updated_at || 0) + 1);
      const data = safeJson(row.data_json, {}); let status = row.status; let allowed = true;
      if (action === 'approve') { if (row.status !== 'pending_review') allowed = false; else { status = 'published'; data.reviewedBy = auth.userId; data.reviewedAt = rowTs; } }
      else if (action === 'offline') { if (row.status !== 'published') allowed = false; else { status = 'offline'; data.offlineReason = reason; } }
      else if (action === 'trash') { if (row.status === 'trash') allowed = false; else { status = 'trash'; data.trashReason = reason; } }
      else if (action === 'reject') { if (row.status !== 'pending_review') allowed = false; else { status = 'draft'; data.rejectReason = reason; data.reviewedBy = auth.userId; data.reviewedAt = rowTs; } }
      else allowed = false;
      if (!allowed) { errors.push({ id, error: 'state_not_allowed' }); continue; }
      if (status === 'published' && !data.publishedAt) data.publishedAt = rowTs;
      data.status = status;
      const batchUpd = await run(db, 'UPDATE mt_records SET status=?, data_json=?, updated_by=?, updated_at=? WHERE id=? AND status=? AND deleted_at IS NULL AND updated_at=?', status, JSON.stringify(data), auth.userId, rowTs, id, row.status, row.updated_at);
      if (!batchUpd || !batchUpd.meta || Number(batchUpd.meta.changes) !== 1) { errors.push({ id, error: 'state_not_allowed' }); continue; }
      changed++;
    }
    await audit(db, auth, 'article.batch.' + action, 'articles', '', '批量操作文章', reason, null, { ids, changed, errors }, { ipHash: await ipHash(request, env) });
    return respond(request, 'POST', { ok: true, changed, errors });
  }
  if (!seg.length) {
    if (method === 'GET') {
      const { page, pageSize, offset } = pageParams(url, 20); const where = ['scope=?', 'tenant_id=?', 'resource=?', 'deleted_at IS NULL']; const args = [cfg.scope, tenantId, resource];
      const q = str(url.searchParams.get('q'), 100); if (q) { where.push("(name LIKE ? ESCAPE '\\' OR data_json LIKE ? ESCAPE '\\' OR status LIKE ? ESCAPE '\\')"); const l = likePattern(q); args.push(l, l, l); }
      const status = str(url.searchParams.get('status'), 40); if (status) { where.push('status=?'); args.push(status); }
      const whereSql = 'WHERE ' + where.join(' AND ');
      const total = Number((await first(db, 'SELECT COUNT(*) AS c FROM mt_records ' + whereSql, ...args))?.c || 0);
      const rows = await all(db, 'SELECT * FROM mt_records ' + whereSql + ' ORDER BY updated_at DESC LIMIT ? OFFSET ?', ...args, pageSize, offset);
      return respond(request, 'GET', { ok: true, records: rows.map(recordRow), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)), label: cfg.label });
    }
    if (method === 'POST') {
      requirePerm(auth, resource === 'articles' ? 'tenant.articles.create' : cfg.permManage);
      const body = await readJson(request); ensureStringFields(body, ['reason']); let data; try { data = validateRecordFields(cfg, body); } catch (e) { fail(400, e.code || e.message, { fields: e.fields }); }
      let status = body.status || data.status || (resource === 'articles' ? 'draft' : 'active');
      if (resource === 'articles') { if (!['draft', 'pending_review'].includes(status)) status = 'draft'; }
      if (cfg.fields.some((f) => f.key === 'status')) data.status = status;
      if (body.name !== undefined && !data.name && cfg.fields.every((f) => f.key !== 'name')) data.name = str(body.name, 200);
      if (body.name !== undefined && typeof body.name !== 'string') fail(400, 'invalid_value', { fields: ['name'] });
      const id = uuid(); const ts = now(); const name = data.name || data.title || data.code || (cfg.label + ' #' + id.slice(0, 6));
      const articleQuotaLimit = cfg.scope === 'tenant' && resource === 'articles' ? await tenantQuotaLimit(db, tenantId, 'articles') : null;
      const recordInsertSql = 'INSERT INTO mt_records (id, scope, tenant_id, resource, name, status, data_json, created_by, updated_by, created_at, updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?' + (articleQuotaLimit !== null ? " WHERE (SELECT COUNT(*) FROM mt_records WHERE scope='tenant' AND tenant_id=? AND resource='articles' AND deleted_at IS NULL) < ?" : '');
      const recordInsertArgs = [id, cfg.scope, tenantId, resource, name, status, JSON.stringify(data), auth.userId, auth.userId, ts, ts];
      if (articleQuotaLimit !== null) recordInsertArgs.push(tenantId, articleQuotaLimit);
      const recordIns = await run(db, recordInsertSql, ...recordInsertArgs);
      if (articleQuotaLimit !== null && (!recordIns || !recordIns.meta || Number(recordIns.meta.changes) !== 1)) fail(409, 'quota_exceeded', { resource: 'articles', limit: articleQuotaLimit });
      await audit(db, auth, 'record.create.' + resource, resource, id, name, str(body.reason, 300), null, { status }, { ipHash: await ipHash(request, env) });
      return respond(request, 'POST', { ok: true, record: recordRow(await first(db, 'SELECT * FROM mt_records WHERE id=?', id)) });
    }
    fail(405, 'method_not_allowed');
  }
  const id = seg[0]; const row = await first(db, 'SELECT * FROM mt_records WHERE id=? AND scope=? AND tenant_id=? AND resource=? AND deleted_at IS NULL', id, cfg.scope, tenantId, resource); if (!row) fail(404, 'record_not_found');
  if (seg[1] === 'actions' && method === 'POST') {
    if (resource !== 'articles') fail(404, 'action_not_supported');
    const body = await readJson(request); ensureStringFields(body, ['reason']); const action = str(body.action, 30); const data = safeJson(row.data_json, {}); let status = row.status; let perm = 'tenant.articles.edit'; let reason = str(body.reason, 300); let requireR = false;
    const map = { submit: 'tenant.articles.edit', approve: 'tenant.articles.review', reject: 'tenant.articles.review', offline: 'tenant.articles.offline', trash: 'tenant.articles.trash', restore: 'tenant.articles.trash', delete: 'tenant.articles.delete', pin: 'tenant.articles.pin', recommend: 'tenant.articles.recommend', schedule: 'tenant.articles.edit' };
    if (!map[action]) fail(400, 'unknown_action'); perm = map[action]; requirePerm(auth, perm);
    if (['reject', 'offline', 'trash', 'delete'].includes(action)) { requireR = true; reason = requireReason(body); }
    const actionTs = Math.max(now(), Number(row.updated_at || 0) + 1);
    if (action === 'submit') { if (row.status !== 'draft') fail(409, 'state_not_allowed'); status = 'pending_review'; data.submittedAt = actionTs; }
    else if (action === 'approve') { if (row.status !== 'pending_review') fail(409, 'state_not_allowed'); status = 'published'; data.publishedAt = data.publishedAt || actionTs; data.reviewedBy = auth.userId; data.reviewedAt = actionTs; }
    else if (action === 'reject') { if (row.status !== 'pending_review') fail(409, 'state_not_allowed'); status = 'draft'; data.rejectReason = reason; data.reviewedBy = auth.userId; data.reviewedAt = actionTs; }
    else if (action === 'offline') { if (row.status !== 'published') fail(409, 'state_not_allowed'); status = 'offline'; data.offlineReason = reason; }
    else if (action === 'trash') { if (row.status === 'trash') fail(409, 'state_not_allowed'); status = 'trash'; data.trashReason = reason; }
    else if (action === 'restore') { if (row.status !== 'trash') fail(409, 'state_not_allowed'); status = 'draft'; }
    else if (action === 'delete') {
      if (row.status !== 'trash') fail(409, 'state_not_allowed');
      data.status = 'deleted';
      const delUpd = await run(db, 'UPDATE mt_records SET deleted_at=?, deleted_by=?, updated_by=?, updated_at=?, data_json=? WHERE id=? AND status=? AND deleted_at IS NULL AND updated_at=?', actionTs, auth.userId, auth.userId, actionTs, JSON.stringify(data), id, 'trash', row.updated_at);
      if (!delUpd || !delUpd.meta || Number(delUpd.meta.changes) !== 1) fail(409, 'state_not_allowed');
      await audit(db, auth, 'article.delete', 'articles', id, row.name, reason, { status: row.status }, { deleted: true }, { ipHash: await ipHash(request, env) });
      return respond(request, 'POST', { ok: true, status: 'deleted' });
    }
    else if (action === 'pin') { if (row.status === 'trash') fail(409, 'state_not_allowed'); data.pinned = !data.pinned; let pinExp = 0; if (body.expiresAt !== undefined && body.expiresAt !== null && body.expiresAt !== '') { if (typeof body.expiresAt === 'boolean' || !Number.isFinite(Number(body.expiresAt))) fail(400, 'invalid_time_range'); pinExp = Math.floor(Number(body.expiresAt)); if (pinExp <= now()) fail(400, 'invalid_time_range'); } data.pinExpiresAt = pinExp || null; status = row.status; }
    else if (action === 'recommend') { if (row.status === 'trash') fail(409, 'state_not_allowed'); data.recommended = !data.recommended; data.recommendSort = int(body.sort, 0); status = row.status; }
    else if (action === 'schedule') { if (row.status === 'trash') fail(409, 'state_not_allowed'); const at = int(body.scheduledAt, 0); if (!at) fail(400, 'scheduled_at_required'); if (at <= now()) fail(400, 'scheduled_at_invalid'); data.scheduledAt = at; data.status = row.status; status = row.status; }
    data.status = status;
    const actionUpd = await run(db, 'UPDATE mt_records SET status=?, data_json=?, updated_by=?, updated_at=? WHERE id=? AND status=? AND deleted_at IS NULL AND updated_at=?', status, JSON.stringify(data), auth.userId, actionTs, id, row.status, row.updated_at);
    if (!actionUpd || !actionUpd.meta || Number(actionUpd.meta.changes) !== 1) fail(409, 'state_not_allowed');
    await audit(db, auth, 'article.' + action, 'articles', id, row.name, reason, { status: row.status }, { status, data: allowAuditData(data) }, { ipHash: await ipHash(request, env) });
    return respond(request, 'POST', { ok: true, record: recordRow(await first(db, 'SELECT * FROM mt_records WHERE id=?', id)) });
  }
  if (method === 'GET') {
    return respond(request, 'GET', { ok: true, record: recordRow(row) });
  }
  if (method === 'PATCH') {
    requirePerm(auth, cfg.permEdit || cfg.permManage);
    const body = await readJson(request); ensureStringFields(body, ['reason']); const oldData = safeJson(row.data_json, {}); let data; try { data = validateRecordFields(cfg, Object.assign({}, oldData, body)); } catch (e) { fail(400, e.code || e.message, { fields: e.fields }); }
    if (resource === 'articles') { data.status = row.status; }
    let status = resource === 'articles' ? row.status : (body.status || data.status || row.status);
    if (cfg.fields.some((f) => f.key === 'status')) data.status = status;
    const name = data.name || data.title || data.code || row.name;
    const recordPatchTs = Math.max(now(), Number(row.updated_at || 0) + 1);
    const recordUpd = await run(db, 'UPDATE mt_records SET name=?, status=?, data_json=?, updated_by=?, updated_at=? WHERE id=? AND scope=? AND tenant_id=? AND resource=? AND deleted_at IS NULL AND updated_at=?', name, status, JSON.stringify(data), auth.userId, recordPatchTs, id, cfg.scope, tenantId, resource, row.updated_at);
    if (!recordUpd || !recordUpd.meta || Number(recordUpd.meta.changes) !== 1) fail(409, 'record_changed');
    await audit(db, auth, 'record.edit.' + resource, resource, id, name, str(body.reason, 300), { name: row.name, status: row.status }, { name, status }, { ipHash: await ipHash(request, env) });
    return respond(request, 'PATCH', { ok: true, record: recordRow(await first(db, 'SELECT * FROM mt_records WHERE id=?', id)) });
  }
  if (method === 'DELETE') {
    if (resource === 'articles') fail(409, 'article_delete_requires_trash_and_action');
    requirePerm(auth, cfg.permDelete || cfg.permManage);
    const body = await readJson(request).catch(() => ({}));
    const delReason = requireReason(body);
    const recordDelTs = Math.max(now(), Number(row.updated_at || 0) + 1);
    const recordDel = await run(db, 'UPDATE mt_records SET deleted_at=?, updated_by=?, updated_at=? WHERE id=? AND scope=? AND tenant_id=? AND resource=? AND deleted_at IS NULL AND updated_at=?', recordDelTs, auth.userId, recordDelTs, id, cfg.scope, tenantId, resource, row.updated_at);
    if (!recordDel || !recordDel.meta || Number(recordDel.meta.changes) !== 1) fail(409, 'record_changed');
    await audit(db, auth, 'record.delete.' + resource, resource, id, row.name, str(body.reason, 300), { name: row.name }, null, { ipHash: await ipHash(request, env) });
    return respond(request, 'DELETE', { ok: true });
  }
  fail(405, 'method_not_allowed');
}
function allowAuditData(data) { const out = {}; for (const k of Object.keys(data || {})) { const v = String(data[k] == null ? '' : data[k]); if (/pass|token|secret|key/i.test(k)) continue; out[k] = v.slice(0, 500); } return out; }

async function handleTenantSubscription(request, env, db, seg, method, url, auth) {
   const tenantId = requireTenant(auth); requirePerm(auth, 'tenant.subscription.manage');
  if (method !== 'POST' || seg[0] !== 'actions') fail(405, 'method_not_allowed');
  const body = await readJson(request); const action = str(body.action, 30); const reason = requireReason(body); const tenant = await first(db, 'SELECT * FROM mt_tenants WHERE id=?', tenantId); if (!tenant) fail(404, 'tenant_not_found');
  if (isTenantBlocked(tenant)) fail(409, tenant.status === 'expired' ? 'tenant_expired' : 'tenant_unavailable');
  const ts = Math.max(now(), Number(tenant.updated_at || 0) + 1);
  if (action === 'upgrade' || action === 'renew') {
    if (body.planId !== undefined && body.planId !== null && body.planId !== '' && typeof body.planId !== 'string') fail(400, 'invalid_option', { fields: ['planId'] });
    let months = 1;
    if (body.months !== undefined && body.months !== null && body.months !== '') {
      if (typeof body.months === 'boolean' || !Number.isFinite(Number(body.months))) fail(400, 'invalid_number', { fields: ['months'] });
      months = Math.max(1, Math.min(120, Math.floor(Number(body.months))));
    }
    const plan = body.planId ? await first(db, 'SELECT * FROM mt_plans WHERE id=?', body.planId) : await first(db, 'SELECT * FROM mt_plans WHERE id=?', tenant.plan_id);
    if (!plan || plan.status !== 'active') fail(400, 'plan_unavailable');
    const addMs = months * 30 * 86400000;
    // 单条 SQL 内基于最新到期时间累加，避免并发续费导致丢失更新。
    const subUpd = await run(db, 'UPDATE mt_tenants SET plan_id=?, status=?, expires_at=MAX(?, COALESCE(expires_at,0))+?, quotas_json=?, cancel_at_period_end=0, updated_at=? WHERE id=? AND status=?', plan.id, 'active', ts, addMs, JSON.stringify(safeJson(plan.quotas_json, {})), ts, tenantId, tenant.status);
    if (!subUpd || !subUpd.meta || Number(subUpd.meta.changes) !== 1) fail(409, 'tenant_state_changed');
    const updatedTenant = await first(db, 'SELECT expires_at FROM mt_tenants WHERE id=?', tenantId);
    const expires = Number(updatedTenant && updatedTenant.expires_at) || (Math.max(ts, Number(tenant.expires_at) || 0) + addMs);
    const id = uuid(); const name = (action === 'upgrade' ? '升级套餐：' : '续费：') + plan.name;
    await run(db, 'INSERT INTO mt_records (id, scope, tenant_id, resource, name, status, data_json, created_by, updated_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, 'tenant', tenantId, 'subscription', name, 'active', JSON.stringify({ type: action, planId: plan.id, planName: plan.name, months, expiresAt: expires, note: '后台套餐变更（支付渠道未配置时不走线上支付）' }), auth.userId, auth.userId, ts, ts);
    await audit(db, auth, 'subscription.' + action, 'tenant', tenantId, name, reason, { planId: tenant.plan_id, expiresAt: tenant.expires_at }, { planId: plan.id, expiresAt: expires }, { ipHash: await ipHash(request, env) });
    await queueNotification(db, { scope: 'tenant', tenantId, type: 'subscription', title: '套餐已变更', body: name + '，到期时间：' + new Date(expires).toISOString() });
    return respond(request, 'POST', { ok: true, planId: plan.id, expiresAt: expires, status: 'active' });
  }
  if (action === 'cancel') {
    if (tenant.status === 'trial' || !tenant.expires_at || Number(tenant.expires_at) <= ts) {
      const expireUpd = await run(db, 'UPDATE mt_tenants SET status=?, expires_at=?, updated_at=? WHERE id=? AND status=?', 'expired', ts, ts, tenantId, tenant.status);
      if (!expireUpd || !expireUpd.meta || Number(expireUpd.meta.changes) !== 1) fail(409, 'tenant_state_changed');
      await run(db, 'UPDATE mt_sessions SET revoked_at=? WHERE user_type=? AND user_id IN (SELECT id FROM mt_tenant_users WHERE tenant_id=?) AND revoked_at IS NULL', ts, 'tenant', tenantId);
      await run(db, 'UPDATE public_sessions SET revoked_at=? WHERE tenant_id=? AND revoked_at IS NULL', ts, tenantId);
      await run(db, 'UPDATE public_password_resets SET used_at=? WHERE tenant_id=? AND used_at IS NULL', ts, tenantId);
      await run(db, "UPDATE mt_password_resets SET used_at=? WHERE scope='tenant' AND used_at IS NULL AND user_id IN (SELECT id FROM mt_tenant_users WHERE tenant_id=?)", ts, tenantId);
      await audit(db, auth, 'subscription.cancel', 'tenant', tenantId, tenant.name, reason, { status: tenant.status }, { status: 'expired' }, { ipHash: await ipHash(request, env) });
      await queueNotification(db, { scope: 'tenant', tenantId, type: 'subscription', title: '订阅已取消', body: '订阅已取消并立即结束，原因：' + reason });
      return respond(request, 'POST', { ok: true, status: 'expired' });
    }
    const cancelUpd = await run(db, 'UPDATE mt_tenants SET cancel_at_period_end=1, updated_at=? WHERE id=? AND status=?', ts, tenantId, tenant.status);
    if (!cancelUpd || !cancelUpd.meta || Number(cancelUpd.meta.changes) !== 1) fail(409, 'tenant_state_changed');
    await audit(db, auth, 'subscription.cancel', 'tenant', tenantId, tenant.name, reason, { cancelAtPeriodEnd: tenant.cancel_at_period_end || 0 }, { cancelAtPeriodEnd: 1 }, { ipHash: await ipHash(request, env) });
    await queueNotification(db, { scope: 'tenant', tenantId, type: 'subscription', title: '订阅将在到期后结束', body: '已取消自动续订，原因：' + reason });
    return respond(request, 'POST', { ok: true, cancelAtPeriodEnd: true });
  }
  if (action === 'resume') {
    if (tenant.status === 'expired' || !tenant.expires_at || Number(tenant.expires_at) <= ts) fail(409, 'subscription_expired');
    if (!tenant.cancel_at_period_end) fail(409, 'not_canceled');
    const resumeUpd = await run(db, 'UPDATE mt_tenants SET cancel_at_period_end=0, updated_at=? WHERE id=? AND status=? AND cancel_at_period_end=1', ts, tenantId, tenant.status);
    if (!resumeUpd || !resumeUpd.meta || Number(resumeUpd.meta.changes) !== 1) fail(409, 'subscription_changed');
    await audit(db, auth, 'subscription.resume', 'tenant', tenantId, tenant.name, reason, { cancelAtPeriodEnd: tenant.cancel_at_period_end || 0 }, { cancelAtPeriodEnd: 0 }, { ipHash: await ipHash(request, env) });
    await queueNotification(db, { scope: 'tenant', tenantId, type: 'subscription', title: '订阅已恢复', body: '已恢复订阅自动续期，原因：' + reason });
    return respond(request, 'POST', { ok: true, cancelAtPeriodEnd: false });
  }
  fail(400, 'unknown_action');
}

/* ============================================================
   Settings / audit / overview / notifications
   ============================================================ */
function settingPermission(auth, scope, key, mode) {
  const view = mode !== 'manage';
  if (scope === 'platform') return hasPerm(auth, view ? 'platform.security.view' : 'platform.security.manage');
  const k = String(key || '');
  if (k === 'security') return hasPerm(auth, view ? 'tenant.security.view' : 'tenant.security.manage');
  if (k === 'seo' || k === 'content') return hasPerm(auth, view ? 'tenant.seo.view' : 'tenant.seo.manage');
  if (k === 'integrations' || k === 'service') return hasPerm(auth, view ? 'tenant.integrations.view' : 'tenant.integrations.manage');
  return hasPerm(auth, view ? 'tenant.site.view' : 'tenant.site.manage');
}
async function handleSettings(request, env, db, seg, method, url, auth) {

  if (!seg.length && method === 'GET') {
    const scope = url.searchParams.get('scope') || (auth.effectiveScope === 'platform' ? 'platform' : 'tenant');
    if (!['platform', 'tenant'].includes(scope)) fail(400, 'scope_invalid');
    if (scope === 'platform') { requirePlatform(auth); requirePerm(auth, 'platform.security.view'); }
    else { requireTenant(auth); }
    const key = str(url.searchParams.get('key'), 80);
    const rows = await all(db, 'SELECT * FROM mt_settings WHERE scope=? AND tenant_id=? ORDER BY key', scope, scope === 'tenant' ? auth.tenantId : '');
    const out = {}; for (const r of rows) { if (key && r.key !== key) continue; if (!settingPermission(auth, scope, r.key, 'view') && !settingPermission(auth, scope, r.key, 'manage')) continue; out[r.key] = { value: safeJson(r.value_json, {}), updatedAt: r.updated_at, updatedBy: r.updated_by }; }
    return respond(request, 'GET', { ok: true, scope, settings: out });
  }
  if (method === 'PUT') {
    const body = await readJson(request);
    const settingReason = requireReason(body);
    const requestedScope = body.scope ? str(body.scope, 20) : (auth.effectiveScope === 'platform' ? 'platform' : 'tenant');
    if (!['platform', 'tenant'].includes(requestedScope)) fail(400, 'scope_invalid');
    const scope = requestedScope; const key = str(body.key, 80); if (!key) fail(400, 'key_required');
    const allowedSettingKeys = scope === 'platform' ? ['security'] : ['site', 'security', 'seo', 'content', 'integrations', 'service'];
    if (!allowedSettingKeys.includes(key)) fail(400, 'invalid_setting_key');
    if (scope === 'platform') { requirePlatform(auth); requirePerm(auth, 'platform.security.manage'); } else { requireTenant(auth); if (!settingPermission(auth, 'tenant', key, 'manage')) fail(403, 'permission_denied'); }
    if (!body.value || typeof body.value !== 'object' || Array.isArray(body.value)) fail(400, 'value_invalid');
    const value = body.value;
    let valueJson = '';
    try { valueJson = JSON.stringify(value); } catch (e) { fail(400, 'value_invalid'); }
    if (valueJson.length > 100000) fail(413, 'value_too_large');
    const tid = scope === 'tenant' ? auth.tenantId : '';
    const hasExpected = body.expectedUpdatedAt !== undefined && body.expectedUpdatedAt !== null && body.expectedUpdatedAt !== '';
    const expected = hasExpected ? Number(body.expectedUpdatedAt) : null;
    if (hasExpected && (!Number.isFinite(expected) || expected < 0)) fail(400, 'expected_updated_at_invalid');
    const before = await first(db, 'SELECT * FROM mt_settings WHERE scope=? AND tenant_id=? AND key=?', scope, tid, key);
    let updatedAt;
    if (before) {
      if (!hasExpected) fail(428, 'expected_updated_at_required', { updatedAt: before.updated_at });
      if (Math.floor(expected) !== Number(before.updated_at)) fail(409, 'settings_changed', { updatedAt: before.updated_at, currentValue: safeJson(before.value_json, {}) });
      const nextTs = Math.max(now(), Number(before.updated_at || 0) + 1);
      const settingUpd = await run(db, 'UPDATE mt_settings SET value_json=?, updated_by=?, updated_at=? WHERE scope=? AND tenant_id=? AND key=? AND updated_at=?', valueJson, auth.userId, nextTs, scope, tid, key, before.updated_at);
      if (!settingUpd || !settingUpd.meta || Number(settingUpd.meta.changes) !== 1) {
        const current = await first(db, 'SELECT updated_at FROM mt_settings WHERE scope=? AND tenant_id=? AND key=?', scope, tid, key);
        fail(409, 'settings_changed', { updatedAt: current ? current.updated_at : 0 });
      }
      updatedAt = nextTs;
    } else {
      if (hasExpected && expected !== 0) fail(409, 'settings_changed', { updatedAt: 0 });
      updatedAt = now();
      try {
        await run(db, 'INSERT INTO mt_settings (scope, tenant_id, key, value_json, updated_by, updated_at) VALUES (?,?,?,?,?,?)', scope, tid, key, valueJson, auth.userId, updatedAt);
      } catch (e) {
        if (/unique|constraint/i.test(String(e && e.message ? e.message : e))) fail(409, 'settings_changed');
        throw e;
      }
    }
    await audit(db, auth, 'settings.update.' + key, 'settings', key, key, settingReason, before ? safeJson(before.value_json, {}) : null, value, { ipHash: await ipHash(request, env) });
    return respond(request, 'PUT', { ok: true, settings: { [key]: { value, updatedAt } } });
  }
  fail(405, 'method_not_allowed');
}

async function handleAudit(request, env, db, seg, method, url, auth) {

  const exportMode = seg[0] === 'export';
  if (exportMode && seg.length > 1) fail(404, 'not_found');
  if (!exportMode && seg.length) fail(404, 'not_found');
  if (auth.effectiveScope === 'platform' && !auth.supportMode) { requirePlatform(auth); requirePerm(auth, exportMode ? 'platform.audit.export' : 'platform.audit.view'); }
  else { requireTenant(auth); requirePerm(auth, exportMode ? 'tenant.audit.export' : 'tenant.audit.view'); }
  if (method !== 'GET') fail(405, 'method_not_allowed');
  let { page, pageSize, offset } = pageParams(url, exportMode ? 100 : 30);
  if (exportMode) { page = 1; pageSize = 10000; offset = 0; }
  const exportReason = exportMode ? str(url.searchParams.get('reason'), 300) : '';
  if (exportMode && !exportReason) fail(400, 'reason_required');
  const fromRaw = url.searchParams.get('from'); const toRaw = url.searchParams.get('to');
  const from = fromRaw && fromRaw.trim() !== '' ? Number(fromRaw) : 0; const to = toRaw && toRaw.trim() !== '' ? Number(toRaw) : 0;
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to < 0 || (from && to && from > to)) fail(400, 'invalid_time_range');
  const where = []; const args = [];
  if (!(auth.effectiveScope === 'platform' && !auth.supportMode)) { where.push('tenant_id=?'); args.push(auth.tenantId); }
  else {
    const scope = str(url.searchParams.get('scope'), 20); if (scope === 'platform' || scope === 'tenant') { where.push('scope=?'); args.push(scope); }
    const tid = str(url.searchParams.get('tenantId'), 80); if (tid) { where.push('tenant_id=?'); args.push(tid); }
  }
  const q = str(url.searchParams.get('q'), 100); if (q) { where.push("(action LIKE ? ESCAPE '\\' OR object_label LIKE ? ESCAPE '\\' OR actor_name LIKE ? ESCAPE '\\' OR reason LIKE ? ESCAPE '\\')"); const l = likePattern(q); args.push(l, l, l, l); }
  if (from) { where.push('created_at>=?'); args.push(from); }
  if (to) { where.push('created_at<=?'); args.push(to); }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = Number((await first(db, 'SELECT COUNT(*) AS c FROM mt_audit_logs ' + whereSql, ...args))?.c || 0);
  if (exportMode && total > 10000) fail(413, 'export_too_large', { total, limit: 10000 });
  const rows = await all(db, 'SELECT * FROM mt_audit_logs ' + whereSql + ' ORDER BY created_at DESC LIMIT ? OFFSET ?', ...args, pageSize, offset);
  const logs = rows.map((l) => ({ id: l.id, scope: l.scope, tenantId: l.tenant_id, actorType: l.actor_type, actorId: l.actor_id, actorName: l.actor_name, action: l.action, objectType: l.object_type, objectId: l.object_id, objectLabel: l.object_label, reason: l.reason, reasonCode: l.reason_code, before: safeJson(l.before_json, null), after: safeJson(l.after_json, null), createdAt: l.created_at }));
  if (exportMode) {
    const csvRows = logs.map((l) => ({ 日志ID: l.id, 范围: l.scope, 租户ID: l.tenantId, 操作人: l.actorName, 操作: l.action, 对象: l.objectType + ':' + l.objectId, 对象名: l.objectLabel, 原因: l.reason, 时间: new Date(l.createdAt).toISOString() }));
    await audit(db, auth, 'audit.export', 'audit', '', '审计日志导出', exportReason, null, { count: logs.length }, { ipHash: await ipHash(request, env) });
    return textResponse(request, 'GET', '\ufeff' + csv(csvRows, ['日志ID', '范围', '租户ID', '操作人', '操作', '对象', '对象名', '原因', '时间']), 'text/csv; charset=utf-8', 'audit-logs.csv');
  }
  return respond(request, 'GET', { ok: true, logs, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) });
}

async function buildOverview(db, auth) {
  const isPlatform = auth.effectiveScope === 'platform' && !auth.supportMode;
  if (isPlatform) {
    const tenants = await all(db, 'SELECT status, COUNT(*) AS c FROM mt_tenants GROUP BY status');
    const users = await first(db, 'SELECT COUNT(*) AS total, SUM(CASE WHEN status=\'active\' THEN 1 ELSE 0 END) AS active FROM mt_tenant_users WHERE deleted_at IS NULL'); const admins = await first(db, 'SELECT COUNT(*) AS c FROM mt_platform_users WHERE status=\'active\''); const plans = await first(db, 'SELECT COUNT(*) AS c FROM mt_plans WHERE status=\'active\'');
    const records = await all(db, 'SELECT resource, COUNT(*) AS c FROM mt_records WHERE deleted_at IS NULL GROUP BY resource');
    const logs = await all(db, 'SELECT id, actor_name, action, object_label, reason, created_at FROM mt_audit_logs ORDER BY created_at DESC LIMIT 10');
    return { scope: 'platform', generatedAt: now(), tenantsByStatus: Object.fromEntries(tenants.map((t) => [t.status, Number(t.c)])), tenantTotal: tenants.reduce((n, t) => n + Number(t.c), 0), tenantUsers: Number(users?.total || 0), activeTenantUsers: Number(users?.active || 0), platformAdmins: Number(admins?.c || 0), activePlans: Number(plans?.c || 0), recordCounts: Object.fromEntries(records.map((r) => [r.resource, Number(r.c)])), recentAudits: logs };
  }
  const tid = auth.tenantId; const tenant = auth.tenant || await first(db, 'SELECT * FROM mt_tenants WHERE id=?', tid);
  const userStats = await first(db, 'SELECT COUNT(*) AS total, SUM(CASE WHEN status=\'active\' THEN 1 ELSE 0 END) AS active, SUM(CASE WHEN status=\'disabled\' THEN 1 ELSE 0 END) AS disabled, SUM(CASE WHEN status=\'banned\' THEN 1 ELSE 0 END) AS banned, SUM(CASE WHEN muted_until IS NULL AND mute_reason<>\'\' OR muted_until>? THEN 1 ELSE 0 END) AS muted FROM mt_tenant_users WHERE tenant_id=? AND deleted_at IS NULL', now(), tid);
  const records = await all(db, 'SELECT resource, status, COUNT(*) AS c FROM mt_records WHERE scope=\'tenant\' AND tenant_id=? AND deleted_at IS NULL GROUP BY resource, status', tid);
  const counts = {}; records.forEach((r) => { counts[r.resource] = counts[r.resource] || {}; counts[r.resource][r.status || 'active'] = Number(r.c); });
  const pendingComments = await first(db, "SELECT COUNT(*) AS c FROM mt_records WHERE scope='tenant' AND tenant_id=? AND resource='comments' AND status='pending' AND deleted_at IS NULL", tid);
  const pendingReports = await first(db, "SELECT COUNT(*) AS c FROM mt_records WHERE scope='tenant' AND tenant_id=? AND resource='reports' AND status='pending' AND deleted_at IS NULL", tid);
  const pendingArticles = await first(db, "SELECT COUNT(*) AS c FROM mt_records WHERE scope='tenant' AND tenant_id=? AND resource='articles' AND status='pending_review' AND deleted_at IS NULL", tid);
  const logs = await all(db, 'SELECT id, actor_name, action, object_label, reason, created_at FROM mt_audit_logs WHERE tenant_id=? ORDER BY created_at DESC LIMIT 10', tid);
  const plan = tenant && tenant.plan_id ? await first(db, 'SELECT * FROM mt_plans WHERE id=?', tenant.plan_id) : null;
  return { scope: 'tenant', generatedAt: now(), tenant: tenant ? { id: tenant.id, name: tenant.name, status: tenant.status, planId: tenant.plan_id, planName: plan ? plan.name : '', expiresAt: tenant.expires_at, trialEndsAt: tenant.trial_ends_at, cancelAtPeriodEnd: !!tenant.cancel_at_period_end, quotas: safeJson(tenant.quotas_json, {}) } : null, users: { total: Number(userStats?.total || 0), active: Number(userStats?.active || 0), disabled: Number(userStats?.disabled || 0), banned: Number(userStats?.banned || 0), muted: Number(userStats?.muted || 0) }, recordCounts: counts, pending: { articles: Number(pendingArticles?.c || 0), comments: Number(pendingComments?.c || 0), reports: Number(pendingReports?.c || 0) }, recentAudits: logs };
}
async function handleOverview(request, env, db, seg, method, url, auth) {
  if (method !== 'GET') fail(405, 'method_not_allowed', {}, { Allow: 'GET, OPTIONS' });
  if (auth.effectiveScope === 'platform' && !auth.supportMode) requirePerm(auth, 'platform.ops.view');
  else if (!hasPerm(auth, 'tenant.dashboard.view') && !hasPerm(auth, 'tenant.stats.view')) fail(403, 'permission_denied');
  if (seg[0] === 'export') {
    if (seg.length > 1) fail(404, 'not_found');
    if (auth.effectiveScope === 'platform') fail(404, 'not_supported'); requireTenant(auth); requirePerm(auth, 'tenant.stats.export'); const reason = str(url.searchParams.get('reason'), 300); if (!reason) fail(400, 'reason_required');
    const data = await buildOverview(db, auth); await audit(db, auth, 'stats.export', 'overview', auth.tenantId, '统计报表导出', reason, null, null, { ipHash: await ipHash(request, env) });
    const rows = Object.keys(data.recordCounts).map((resource) => Object.assign({ 资源: resource }, data.recordCounts[resource])); return textResponse(request, 'GET', '\ufeff' + csv(rows, Array.from(new Set(rows.reduce((a, r) => a.concat(Object.keys(r)), [])))), 'text/csv; charset=utf-8', 'tenant-stats.csv');
  }
  if (seg.length) fail(404, 'not_found');
  return respond(request, 'GET', Object.assign({ ok: true }, await buildOverview(db, auth)));
}

const _notifReadsReady = new WeakMap();
async function ensureNotificationReads(db) {
  if (_notifReadsReady.has(db)) return;
  await run(db, 'CREATE TABLE IF NOT EXISTS mt_notification_reads (scope TEXT NOT NULL, tenant_id TEXT NOT NULL DEFAULT \'\', user_id TEXT NOT NULL, notification_id TEXT NOT NULL, read_at INTEGER NOT NULL, PRIMARY KEY(scope, tenant_id, user_id, notification_id))');
  _notifReadsReady.set(db, 1);
}
async function handleNotifications(request, env, db, seg, method, url, auth) {
  await ensureNotificationReads(db);
  const isPlatform = auth.effectiveScope === 'platform' && !auth.supportMode;
  const scope = isPlatform ? 'platform' : 'tenant'; const tid = isPlatform ? '' : auth.tenantId;
  if (isPlatform) {
    if (!hasPerm(auth, 'platform.ops.view') && !hasPerm(auth, 'platform.tenants.view') && !hasPerm(auth, 'platform.admins.view')) fail(403, 'permission_denied', { permission: 'platform.ops.view' });
  } else if (!hasPerm(auth, 'tenant.users.view') && !hasPerm(auth, 'tenant.dashboard.view') && !hasPerm(auth, 'tenant.stats.view')) {
    fail(403, 'permission_denied', { permission: 'tenant.users.view' });
  }
  const scopeSql = isPlatform ? 'scope=?' : 'scope=? AND tenant_id=?';
  const scopeArgs = isPlatform ? ['platform'] : ['tenant', tid];
  const email = String((auth.user && auth.user.email) || '').toLowerCase();
  const recipientSql = "(user_id=? OR (recipient_email<>'' AND lower(recipient_email)=?) OR (COALESCE(user_id,'')='' AND COALESCE(recipient_email,'')='' AND channel='in_app'))";
  const recipientArgs = [auth.userId, email];
  const broadcastSql = "(COALESCE(user_id,'')='' AND COALESCE(recipient_email,'')='' AND channel='in_app')";
  if (!seg.length && method === 'GET') {
    const nPage = Math.max(1, int(url.searchParams.get('npage'), 1));
    const nSize = Math.max(1, Math.min(50, int(url.searchParams.get('npsize'), 10)));
    const whereSql = 'WHERE ' + scopeSql + ' AND ' + recipientSql;
    const total = Number((await first(db, 'SELECT COUNT(*) AS c FROM mt_notifications ' + whereSql, ...scopeArgs, ...recipientArgs))?.c || 0);
    const directUnread = Number((await first(db, 'SELECT COUNT(*) AS c FROM mt_notifications ' + whereSql + ' AND NOT ' + broadcastSql + ' AND status=?', ...scopeArgs, ...recipientArgs, 'unread'))?.c || 0);
    const bUnread = Number((await first(db, 'SELECT COUNT(*) AS c FROM mt_notifications n WHERE ' + scopeSql.replace('scope', 'n.scope').replace('tenant_id', 'n.tenant_id') + ' AND ' + broadcastSql.replace(/user_id/g, 'n.user_id').replace(/recipient_email/g, 'n.recipient_email').replace(/channel/g, 'n.channel') + " AND n.status='unread' AND NOT EXISTS (SELECT 1 FROM mt_notification_reads r WHERE r.scope=n.scope AND r.tenant_id=n.tenant_id AND r.user_id=? AND r.notification_id=n.id)", ...scopeArgs, auth.userId))?.c || 0);
    const rows = await all(db, 'SELECT * FROM mt_notifications ' + whereSql + ' ORDER BY created_at DESC LIMIT ? OFFSET ?', ...scopeArgs, ...recipientArgs, nSize, (nPage - 1) * nSize);
    const bIds = rows.filter((n) => !n.user_id && !n.recipient_email && n.channel === 'in_app').map((n) => n.id);
    const readMap = {};
    if (bIds.length) {
      const markers = await all(db, 'SELECT notification_id, read_at FROM mt_notification_reads WHERE scope=? AND tenant_id=? AND user_id=? AND notification_id IN (' + bIds.map(() => '?').join(',') + ')', ...scopeArgs.slice(0, 1), scopeArgs.slice(1).length ? scopeArgs[1] : '', auth.userId, ...bIds);
      // 注意参数顺序：平台 tenant_id 为空，租户为 tid
      markers.forEach((m) => { readMap[m.notification_id] = m.read_at; });
    }
    return respond(request, 'GET', { ok: true, total, unread: directUnread + bUnread, page: nPage, pageSize: nSize, pages: Math.max(1, Math.ceil(total / nSize)), notifications: rows.map((n) => {
      // 历史数据中可能残留含重置令牌的链接；通知接口永不回传原始令牌。
      const hasResetToken = /(?:admin_invite|admin_reset|public_reset)=/.test(String(n.link || '') + ' ' + String(n.body || ''));
      const isBroadcast = !n.user_id && !n.recipient_email && n.channel === 'in_app';
      const readAt = isBroadcast ? (readMap[n.id] || (n.status === 'read' ? n.read_at : null)) : n.read_at;
      const effectiveStatus = isBroadcast ? ((readMap[n.id] || n.status === 'read') ? 'read' : 'unread') : n.status;
      return { id: n.id, channel: n.channel, type: n.type, title: n.title, body: hasResetToken ? '重置链接已隐藏' : n.body, link: hasResetToken ? '' : n.link, status: effectiveStatus, createdAt: n.created_at, readAt: readAt || null };
    }) });
  }
  if (seg[0] === 'read-all' && method === 'POST') {
    const ts = now();
    const directStmt = db.prepare('UPDATE mt_notifications SET status=?, read_at=? WHERE ' + scopeSql + ' AND ' + recipientSql + ' AND NOT ' + broadcastSql + ' AND status=?').bind('read', ts, ...scopeArgs, ...recipientArgs, 'unread');
    const broadcastStmt = isPlatform
      ? db.prepare('INSERT OR IGNORE INTO mt_notification_reads (scope, tenant_id, user_id, notification_id, read_at) SELECT scope, tenant_id, ?, id, ? FROM mt_notifications WHERE scope=? AND ' + broadcastSql + " AND status='unread' AND NOT EXISTS (SELECT 1 FROM mt_notification_reads r WHERE r.scope=mt_notifications.scope AND r.tenant_id=mt_notifications.tenant_id AND r.user_id=? AND r.notification_id=mt_notifications.id)").bind(auth.userId, ts, 'platform', auth.userId)
      : db.prepare('INSERT OR IGNORE INTO mt_notification_reads (scope, tenant_id, user_id, notification_id, read_at) SELECT scope, tenant_id, ?, id, ? FROM mt_notifications WHERE scope=? AND tenant_id=? AND ' + broadcastSql + " AND status='unread' AND NOT EXISTS (SELECT 1 FROM mt_notification_reads r WHERE r.scope=mt_notifications.scope AND r.tenant_id=mt_notifications.tenant_id AND r.user_id=? AND r.notification_id=mt_notifications.id)").bind(auth.userId, ts, 'tenant', tid, auth.userId);
    await db.batch([directStmt, broadcastStmt]);
    return respond(request, 'POST', { ok: true });
  }
  if (seg.length === 1 && method === 'POST') {
    const notifId = str(seg[0], 100);
    const nrow = await first(db, 'SELECT * FROM mt_notifications WHERE id=? AND ' + scopeSql, notifId, ...scopeArgs);
    const isBroadcast = nrow && !nrow.user_id && !nrow.recipient_email && nrow.channel === 'in_app';
    const isMine = nrow && (nrow.user_id === auth.userId || (nrow.recipient_email && String(nrow.recipient_email).toLowerCase() === email) || isBroadcast);
    if (!nrow || !isMine) fail(404, 'notification_not_found');
    if (isBroadcast) {
      await run(db, 'INSERT OR IGNORE INTO mt_notification_reads (scope, tenant_id, user_id, notification_id, read_at) VALUES (?,?,?,?,?)', ...scopeArgs, auth.userId, notifId, now());
    } else {
      await run(db, 'UPDATE mt_notifications SET status=?, read_at=? WHERE id=? AND ' + scopeSql + ' AND ' + recipientSql + ' AND status=?', 'read', now(), notifId, ...scopeArgs, ...recipientArgs, 'unread');
    }
    return respond(request, 'POST', { ok: true });
  }
  fail(405, 'method_not_allowed');
}

/* ============================================================
   Router
   ============================================================ */
export async function handleAdmin(request, env) {
  const methods = 'GET, POST, PUT, PATCH, DELETE';
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: Object.assign(corsHeaders(request, methods), ADMIN_SECURITY_HEADERS, { 'Cache-Control': 'no-store' }) });
  try {
    const db = env.ANALYTICS_DB;
    if (!db) fail(503, 'database_unavailable');
    await ensureSeed(db, env);
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/admin\/?/, '');
    const seg = path.split('/').filter(Boolean);
    const method = request.method;
    if (seg[0] === 'auth') return await handleAuth(request, env, db, seg, method);
    if (seg[0] === 'platform') {
      if (seg[1] === 'tenants') return await handlePlatformTenants(request, env, db, seg, method, url);
      if (seg[1] === 'plans') { const auth = await requireAuth(db, request, env); return await handlePlatformPlans(request, env, db, seg.slice(2), method, url, auth); }
      if (seg[1] === 'admins') { const auth = await requireAuth(db, request, env); return await handlePlatformAdmins(request, env, db, seg.slice(2), method, url, auth); }
      if (seg[1] === 'announcements') { const auth = await requireAuth(db, request, env); return await handleAnnouncements(request, env, db, seg.slice(2), method, url, auth, 'platform'); }
      if (seg[1] === 'overview') { const auth = await requireAuth(db, request, env); requirePlatform(auth); return await handleOverview(request, env, db, seg.slice(2), method, url, auth); }
    }
    if (seg[0] === 'tenant') {
      const auth = await requireAuth(db, request, env);
      if (seg[1] === 'plans' && method === 'GET') {
        requireTenant(auth);
        const rows = await all(db, "SELECT * FROM mt_plans WHERE status='active' ORDER BY price_month_cents ASC");
        return respond(request, 'GET', { ok: true, plans: rows.map(serializePlan) });
      }
      if (seg[1] === 'users') return await handleTenantUsers(request, env, db, seg.slice(2), method, url, auth);
      if (seg[1] === 'invites') return await handleTenantInvites(request, env, db, seg.slice(2), method, url, auth);
      if (seg[1] === 'tags') return await handleTenantTags(request, env, db, seg.slice(2), method, url, auth);
      if (seg[1] === 'levels') return await handleTenantTags(request, env, db, seg.slice(2), method, url, auth);
      if (seg[1] === 'blacklists') return await handleTenantBlacklists(request, env, db, seg.slice(2), method, url, auth);
      if (seg[1] === 'realname') return await handleTenantRealname(request, env, db, seg.slice(2), method, url, auth);
      if (seg[1] === 'appeals') return await handleTenantAppeals(request, env, db, seg.slice(2), method, url, auth);
      if (seg[1] === 'temp-grants') return await handleTenantTempGrants(request, env, db, seg.slice(2), method, url, auth);
      if (seg[1] === 'menus') return await handleTenantMenus(request, env, db, method, url, auth);
      if (seg[1] === 'subscription') return await handleTenantSubscription(request, env, db, seg.slice(2), method, url, auth);
      if (seg[1] === 'support-grants') return await handleTenantSupportGrants(request, env, db, seg.slice(2), method, url, auth);
    }
    if (seg[0] === 'meta' && seg[1] === 'resources' && method === 'GET') {
      const auth = await requireAuth(db, request, env);
      const out = {};
      for (const [name, cfg] of Object.entries(RECORD_RESOURCES)) {
        const scopeOk = cfg.scope === 'platform' ? (!auth.supportMode && auth.actualScope === 'platform') : (auth.effectiveScope === 'tenant' && !!auth.tenantId);
        if (!scopeOk || !hasPerm(auth, cfg.permView)) continue;
        out[name] = { label: cfg.label, scope: cfg.scope, permView: cfg.permView, permManage: cfg.permManage, permEdit: cfg.permEdit || cfg.permManage, fields: cfg.fields, export: cfg.export || '' };
      }
      return respond(request, 'GET', { ok: true, resources: out });
    }
    if (seg[0] === 'roles') { const auth = await requireAuth(db, request, env); return await handleRoles(request, env, db, seg.slice(1), method, url, auth); }
    if (seg[0] === 'permissions') { const auth = await requireAuth(db, request, env); return await handlePermissions(request, env, db, url, auth); }
    if (seg[0] === 'menus') { const auth = await requireAuth(db, request, env); return await handleMenus(request, env, db, seg.slice(1), method, url, auth); }
    if (seg[0] === 'records') { const auth = await requireAuth(db, request, env); return await handleRecords(request, env, db, seg.slice(2), method, url, auth, seg[1]); }
    if (seg[0] === 'settings') { const auth = await requireAuth(db, request, env); return await handleSettings(request, env, db, seg.slice(1), method, url, auth); }
    if (seg[0] === 'audit-logs') { const auth = await requireAuth(db, request, env); return await handleAudit(request, env, db, seg.slice(1), method, url, auth); }
    if (seg[0] === 'overview') { const auth = await requireAuth(db, request, env); return await handleOverview(request, env, db, seg.slice(1), method, url, auth); }
    if (seg[0] === 'notifications') { const auth = await requireAuth(db, request, env); return await handleNotifications(request, env, db, seg.slice(1), method, url, auth); }
    if (seg[0] === 'twin') { const auth = await requireAuth(db, request, env); return await handleTwinWorkspace(request, env, db, seg.slice(1), method, url, auth); }
    fail(404, 'not_found');
  } catch (e) {
    return errorResponse(request, methods, e);
  }
}

// 供本地测试/工具复用密码哈希（不暴露为 HTTP 路由）
export { hashPassword, verifyPassword };
