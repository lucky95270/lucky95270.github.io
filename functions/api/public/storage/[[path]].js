// Cloudflare Pages Function: /api/public/storage/*
// 受公开账号 Cookie 会话保护的私有用户存储 HTTP API。
// 目录固定为 <USER_STORAGE_ROOT>/<tenantId>/users/<userId>/<relativePath>，
// tenantId / userId 只取自服务端 public_sessions 会话，不接受任何客户端覆盖参数。
import {
  createGitHubUserStorage,
  UserStorageError,
  normalizeRelativePath
} from '../../public-auth/_storage.js';
import {
  HttpError,
  fail,
  authSalt,
  requirePublicStorageSession,
  requireCsrf,
  SESSION_COOKIE_NAME,
  CSRF_HEADER_NAME
} from './_auth.js';

const ALLOWED_ORIGINS_DEFAULT = ['https://lucky95270.github.io', 'https://lucky95270-blog.pages.dev'];
const STORAGE_METHODS = 'GET, PUT, POST, DELETE';
const MAX_BODY_BYTES = 1024 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: false });

async function hashStorageRateKey(env, scope, value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode('public-storage:rate:v1:' + authSalt(env) + ':' + scope + ':' + value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function firstDb(db, sql, ...args) { return (await db.prepare(sql).bind(...args).first()) || null; }
async function runDb(db, sql, ...args) { return db.prepare(sql).bind(...args).run(); }
async function enforceStorageRate(db, env, session, kind) {
  const write = kind === 'write';
  const rawLimit = Number(write ? env.PUBLIC_STORAGE_WRITE_RATE_LIMIT : env.PUBLIC_STORAGE_READ_RATE_LIMIT);
  const rawWindow = Number(write ? env.PUBLIC_STORAGE_WRITE_RATE_WINDOW_SEC : env.PUBLIC_STORAGE_READ_RATE_WINDOW_SEC);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(100000, Math.floor(rawLimit)) : (write ? 120 : 600);
  const windowSec = Number.isFinite(rawWindow) && rawWindow > 0 ? Math.min(86400, Math.floor(rawWindow)) : 300;
  const bucket = await hashStorageRateKey(env, kind, session.tenantId + ':' + session.userId);
  const ts = Date.now(); const expires = ts + windowSec * 1000;
  await runDb(db, 'INSERT OR IGNORE INTO public_auth_rate_limits (bucket, count, window_start, expires_at, updated_at) VALUES (?,0,?,?,?)', bucket, ts, expires, ts);
  await runDb(db, 'UPDATE public_auth_rate_limits SET count=0, window_start=?, expires_at=?, updated_at=? WHERE bucket=? AND expires_at<=?', ts, expires, ts, bucket, ts);
  const updated = await runDb(db, 'UPDATE public_auth_rate_limits SET count=count+1, updated_at=? WHERE bucket=? AND count<?', ts, bucket, limit);
  if (Number(updated && updated.meta && updated.meta.changes || 0) !== 1) {
    const row = await firstDb(db, 'SELECT expires_at FROM public_auth_rate_limits WHERE bucket=?', bucket);
    const retryAfter = Math.max(1, Math.ceil((((row && Number(row.expires_at)) || expires) - ts) / 1000));
    fail(429, 'too_many_attempts', { retryAfter }, { 'Retry-After': String(retryAfter) });
  }
}
async function enforceStorageWriteRate(db, env, session) { return enforceStorageRate(db, env, session, 'write'); }
async function enforceStorageReadRate(db, env, session) { return enforceStorageRate(db, env, session, 'read'); }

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
  if (origin === requestOrigin(request) || configuredOrigins(env).includes(origin)) return origin;
  if (isLocalOrigin(origin)) { try { const host = new URL(request.url).hostname; if (host === 'localhost' || host === '127.0.0.1' || String((env && env.PUBLIC_AUTH_ALLOW_LOCAL_ORIGINS) || '') === '1') return origin; } catch (e) {} }
  return '';
  return '';
}
function isOriginAllowed(request, env) {
  const origin = originOf(request);
  if (!origin) return ['GET', 'HEAD', 'OPTIONS'].includes(request.method);
  return !!allowOrigin(request, env);
}
function corsHeaders(request, env, methods = STORAGE_METHODS) {
  const headers = {
    Vary: 'Origin',
    'Access-Control-Allow-Methods': methods + ', OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept, ' + CSRF_HEADER_NAME + ', X-Public-Auth-CSRF',
    'Access-Control-Expose-Headers': 'Retry-After, ' + CSRF_HEADER_NAME,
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
function respond(request, env, body, status = 200, extra = {}, methods = STORAGE_METHODS) {
  const headers = Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; sandbox"
  }, corsHeaders(request, env, methods), extra);
  return new Response(JSON.stringify(body), { status, headers });
}
function preflight(request, env) {
  if (!isOriginAllowed(request, env)) {
    return new Response(null, {
      status: 403,
      headers: { Vary: 'Origin', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; sandbox" }
    });
  }
  return new Response(null, {
    status: 204,
    headers: Object.assign(corsHeaders(request, env, STORAGE_METHODS), { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; sandbox" })
  });
}
function errorResponse(request, env, err) {
  if (err instanceof UserStorageError) {
    const extra = {};
    const headers = {};
    const retryAfter = err.details && Number(err.details.retryAfter);
    if (Number.isFinite(retryAfter) && retryAfter > 0) {
      extra.retryAfter = Math.ceil(retryAfter);
      headers['Retry-After'] = String(Math.ceil(retryAfter));
    }
    if (err.message) extra.message = err.message;
    return respond(request, env, Object.assign({ ok: false, error: err.code || 'storage_error' }, extra), err.status || 500, headers);
  }
  const status = err instanceof HttpError ? err.status : 500;
  const code = err instanceof HttpError ? err.code : 'internal_error';
  if (!(err instanceof HttpError)) console.error('[public-storage]', err && err.stack ? err.stack : err);
  const extra = Object.assign({ ok: false, error: code }, err instanceof HttpError ? (err.extra || {}) : {});
  const headers = err instanceof HttpError ? (err.headers || {}) : {};
  return respond(request, env, extra, status, headers);
}
function isUninitializedError(err) {
  return /no such table|no such column|no such index/i.test(String((err && err.message) || ''));
}

/* ---------------- request parsing ---------------- */
function parseRoute(request) {
  const url = new URL(request.url);
  const rest = url.pathname.replace(/^\/api\/public\/storage(?:\/|$)/, '');
  const segments = [];
  if (rest) {
    for (const raw of rest.split('/').filter(Boolean)) {
      let segment;
      try { segment = decodeURIComponent(raw); } catch (e) { fail(400, 'invalid_path', { message: '路径编码无效' }); }
      if (!segment || segment === '.' || segment === '..' || segment.includes('/') || segment.includes('\\') || /[\u0000-\u001f\u007f]/.test(segment)) {
        fail(400, 'invalid_path', { message: '路径无效' });
      }
      segments.push(segment);
    }
  }
  if (!segments.length) return { url, action: 'info', routePath: '' };
  const first = segments[0].toLowerCase();
  const aliases = {
    health: 'health',
    list: 'list',
    ls: 'list',
    file: 'file',
    files: 'file',
    read: 'read',
    get: 'read',
    write: 'write',
    put: 'write',
    delete: 'delete',
    remove: 'delete'
  };
  if (Object.prototype.hasOwnProperty.call(aliases, first)) {
    const routePath = segments.slice(1).join('/');
    if ((first === 'health' || first === 'list' || first === 'ls') && routePath) {
      // list 支持 /list/<dir>；health 不接受子路径
      if (first === 'health') fail(404, 'not_found');
    }
    return { url, action: aliases[first], routePath };
  }
  return { url, action: 'item', routePath: segments.join('/') };
}

function validatePath(value, options = {}) {
  const allowEmpty = !!options.allowEmpty;
  if (allowEmpty && (value === undefined || value === null || value === '')) return '';
  if (typeof value !== 'string' || !value) {
    fail(400, 'invalid_path', { message: '路径必须是非空相对路径' });
  }
  try {
    return normalizeRelativePath(value, 'path');
  } catch (err) {
    if (err instanceof UserStorageError) fail(400, 'invalid_path', { message: '路径无效或包含不安全片段' });
    throw err;
  }
}

function pathFromRequest(route, body, options = {}) {
  let value;
  if (route.url.searchParams.has('path')) value = route.url.searchParams.get('path');
  else if (route.url.searchParams.has('file')) value = route.url.searchParams.get('file');
  else if (route.routePath) value = route.routePath;
  else if (body && typeof body.path === 'string') value = body.path;
  else if (body && typeof body.file === 'string') value = body.file;
  else value = '';
  return validatePath(value, options);
}

async function readBodyLimited(request, maxBytes) {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = []; let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      if (!part.value) continue;
      total += part.value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch (e) {}
        fail(413, 'body_too_large', { message: '请求体超过大小限制' });
      }
      chunks.push(part.value);
    }
  } finally { try { reader.releaseLock(); } catch (e) {} }
  const out = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out;
}
async function readJsonBody(request, options = {}) {
  const optional = !!options.optional;
  const contentType = request.headers.get('Content-Type') || '';
  const raw = await readBodyLimited(request, MAX_BODY_BYTES);
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    if (optional && raw.byteLength === 0) return {};
    fail(415, 'unsupported_media_type', { message: '请求体必须使用 application/json。' });
  }
  const text = raw.byteLength ? decoder.decode(raw) : '';
  if (optional && !text.trim()) return {};
  let body;
  try { body = text ? JSON.parse(text) : {}; } catch (e) { fail(400, 'invalid_json'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'invalid_body');
  return body;
}

/* ---------------- encoding helpers ---------------- */
function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(value) {
  if (typeof value !== 'string') fail(400, 'invalid_content', { message: 'base64 内容必须是字符串' });
  const clean = value.replace(/\s+/g, '');
  if (!clean) return new Uint8Array(0);
  if (clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) {
    fail(400, 'invalid_base64', { message: '内容不是合法的 base64' });
  }
  let binary;
  try { binary = atob(clean); } catch (e) { fail(400, 'invalid_base64', { message: '内容不是合法的 base64' }); }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function baseName(relativePath) {
  const parts = String(relativePath || '').split('/');
  return parts[parts.length - 1] || '';
}

/* ---------------- handlers ---------------- */
async function handleList(request, env, userFiles, route) {
  const relativePath = pathFromRequest(route, null, { allowEmpty: true });
  const entries = await userFiles.list(relativePath);
  const root = userFiles.rootPath;
  const prefix = root + '/';
  const mapped = entries.filter((item) => String(item.path || '').startsWith(prefix)).map((item) => {
    const fullPath = String(item.path || '');
    const rel = fullPath.slice(prefix.length);
    return {
      name: item.name,
      path: rel,
      type: item.type,
      size: item.size,
      sha: item.sha
    };
  });
  return respond(request, env, {
    ok: true,
    path: relativePath,
    entries: mapped,
    items: mapped
  });
}

async function handleRead(request, env, userFiles, route) {
  const relativePath = pathFromRequest(route, null);
  const encodingRaw = String(route.url.searchParams.get('encoding') || route.url.searchParams.get('format') || 'text').toLowerCase();
  if (encodingRaw !== 'text' && encodingRaw !== 'base64') {
    fail(400, 'invalid_encoding', { message: 'encoding 仅支持 text 或 base64' });
  }
  const file = await userFiles.getFile(relativePath);
  if (!file) fail(404, 'storage_not_found', { path: relativePath });
  const content = encodingRaw === 'base64' ? bytesToBase64(file.bytes) : decoder.decode(file.bytes);
  const body = {
    ok: true,
    path: relativePath,
    name: file.name || baseName(relativePath),
    sha: file.sha,
    size: file.size,
    encoding: encodingRaw,
    content
  };
  if (encodingRaw === 'base64') body.base64 = content;
  else body.text = content;
  return respond(request, env, body);
}

async function handleWrite(request, env, userFiles, route) {
  const body = await readJsonBody(request);
  const relativePath = pathFromRequest(route, body);
  const encodingRaw = String(body.encoding || 'text').toLowerCase();
  if (encodingRaw !== 'text' && encodingRaw !== 'base64') {
    fail(400, 'invalid_encoding', { message: 'encoding 仅支持 text 或 base64' });
  }
  if (!Object.prototype.hasOwnProperty.call(body, 'content')) {
    fail(400, 'invalid_content', { message: '缺少 content 字段' });
  }
  let content;
  if (encodingRaw === 'base64') {
    content = base64ToBytes(body.content);
  } else {
    if (typeof body.content !== 'string') fail(400, 'invalid_content', { message: 'text 内容必须是字符串' });
    content = body.content;
  }
  if (body.createOnly !== undefined && typeof body.createOnly !== 'boolean') fail(400, 'invalid_option', { fields: ['createOnly'] });
  if (body.overwrite !== undefined && typeof body.overwrite !== 'boolean') fail(400, 'invalid_option', { fields: ['overwrite'] });
  const putOptions = {};
  if (typeof body.sha === 'string' && body.sha.trim()) putOptions.sha = body.sha.trim();
  if (body.createOnly === true) putOptions.createOnly = true;
  if (body.overwrite === false) putOptions.overwrite = false;
  if (typeof body.message === 'string' && body.message.trim()) putOptions.message = body.message;
  const result = await userFiles.putFile(relativePath, content, putOptions);
  return respond(request, env, {
    ok: true,
    path: relativePath,
    encoding: encodingRaw,
    sha: result.sha,
    commitSha: result.commitSha,
    size: result.size,
    created: result.created
  });
}

async function handleDelete(request, env, userFiles, route) {
  const body = await readJsonBody(request, { optional: true });
  const relativePath = pathFromRequest(route, body);
  if (body.sha !== undefined && body.sha !== null && typeof body.sha !== 'string') fail(400, 'invalid_option', { fields: ['sha'] });
  if (body.message !== undefined && body.message !== null && typeof body.message !== 'string') fail(400, 'invalid_option', { fields: ['message'] });
  const deleteOptions = {};
  if (typeof body.sha === 'string' && body.sha.trim()) deleteOptions.sha = body.sha.trim();
  if (typeof body.message === 'string' && body.message.trim()) deleteOptions.message = body.message;
  const deleted = await userFiles.deleteFile(relativePath, deleteOptions);
  return respond(request, env, { ok: true, path: relativePath, deleted });
}

function methodNotAllowed(allow) {
  fail(405, 'method_not_allowed', {}, { Allow: allow + ', OPTIONS' });
}

export async function handlePublicStorage(request, env) {
  const safeEnv = env || {};
  if (request.method === 'OPTIONS') return preflight(request, safeEnv);
  if (!isOriginAllowed(request, safeEnv)) {
    return errorResponse(request, safeEnv, new HttpError(403, 'forbidden_origin'));
  }
  try {
    const route = parseRoute(request);
    const action = route.action;
    const method = request.method;

    if (action === 'info') {
      if (method !== 'GET') methodNotAllowed('GET');
      return respond(request, safeEnv, {
        ok: true,
        service: 'public-storage',
        auth: { cookie: SESSION_COOKIE_NAME, csrfHeader: CSRF_HEADER_NAME },
        endpoints: {
          list: 'GET /api/public/storage/list?path=<dir>',
          read: 'GET /api/public/storage/file?path=<file>&encoding=text|base64',
          write: 'PUT /api/public/storage/file?path=<file>',
          delete: 'DELETE /api/public/storage/file?path=<file>',
          health: 'GET /api/public/storage/health'
        }
      });
    }
    if (action === 'health') {
      if (method !== 'GET') methodNotAllowed('GET');
      return respond(request, safeEnv, { ok: true, service: 'public-storage', status: 'ok' });
    }

    let mode;
    if (action === 'list') {
      if (method !== 'GET') methodNotAllowed('GET');
      mode = 'list';
    } else if (action === 'read') {
      if (method !== 'GET') methodNotAllowed('GET');
      mode = 'read';
    } else if (action === 'write') {
      if (method !== 'PUT' && method !== 'POST') methodNotAllowed('PUT, POST');
      mode = 'write';
    } else if (action === 'delete') {
      if (method !== 'DELETE' && method !== 'POST') methodNotAllowed('DELETE, POST');
      mode = 'delete';
    } else if (action === 'file' || action === 'item') {
      if (method === 'GET') mode = 'read';
      else if (method === 'PUT' || method === 'POST') mode = 'write';
      else if (method === 'DELETE') mode = 'delete';
      else methodNotAllowed('GET, PUT, POST, DELETE');
    } else {
      fail(404, 'not_found');
    }

    const db = safeEnv.ANALYTICS_DB;
    if (!db) fail(503, 'database_unavailable');
    const session = await requirePublicStorageSession(db, request);

    if (mode === 'write' || mode === 'delete') {
      await requireCsrf(request, session.token, safeEnv);
      await enforceStorageWriteRate(db, safeEnv, session);
    } else if (mode === 'read' || mode === 'list') {
      await enforceStorageReadRate(db, safeEnv, session);
    }

    const storage = createGitHubUserStorage(safeEnv);
    const userFiles = storage.forUser(session.tenantId, session.userId);

    if (mode === 'list') return await handleList(request, safeEnv, userFiles, route);
    if (mode === 'read') return await handleRead(request, safeEnv, userFiles, route);
    if (mode === 'write') return await handleWrite(request, safeEnv, userFiles, route);
    return await handleDelete(request, safeEnv, userFiles, route);
  } catch (err) {
    if (isUninitializedError(err)) {
      return errorResponse(request, safeEnv, new HttpError(503, 'public_auth_not_initialized'));
    }
    return errorResponse(request, safeEnv, err);
  }
}

export function onRequest(context) {
  return handlePublicStorage(context.request, context.env);
}
