// Cloudflare Pages Function: Studio AI Worker 代理
// 浏览器只带 Studio HttpOnly Cookie；GitHub Token 由 Pages Functions 从服务端会话解密并注入。
import { loadStudioSession } from '../studio/_core.js';

const ALLOWED_ORIGINS_DEFAULT = ['https://lucky95270.github.io', 'https://lucky95270-blog.pages.dev'];
const AI_WORKER = 'https://studio-ai.gmyyds2022.workers.dev';
const AI_ALLOWED_PATHS = ['/chat', '/config', '/models', '/test', '/sync/op', '/sync/state', '/sync/ticket'];
const AI_SECURITY_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; sandbox" };
export function aiPathAllowed(path) {
  const raw = String(path || '');
  if (!raw.startsWith('/')) return false;
  let decoded = '';
  try { decoded = decodeURIComponent(raw); } catch (e) { return false; }
  if (!decoded || decoded.includes('\\') || decoded.includes('//') || /(^|\/)\.\.(\/|$)/.test(decoded)) return false;
  if (AI_ALLOWED_PATHS.includes(decoded)) return true;
  return /^\/private\/repos\/[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*$/.test(decoded);
}

export function aiMethodAllowed(path, method) {
  const p = String(path || ''); const m = String(method || 'GET').toUpperCase();
  const rules = {
    '/chat': ['POST'], '/test': ['POST'], '/sync/op': ['POST'], '/sync/state': ['GET'], '/sync/ticket': ['POST'],
    '/config': ['GET', 'POST'], '/models': ['GET', 'POST'], '/private/repos': ['GET', 'POST']
  };
  if (rules[p]) return rules[p].includes(m);
  if (/^\/private\/repos\/[^/]+$/.test(p)) return ['GET', 'PATCH', 'DELETE'].includes(m);
  if (/^\/private\/repos\/[^/]+\/sync$/.test(p)) return m === 'POST';
  if (/^\/private\/repos\/[^/]+\/data$/.test(p)) return ['GET', 'HEAD'].includes(m);
  return false;
}
function configuredOrigins(env) {
  const extra = String((env && env.STUDIO_ALLOWED_ORIGINS) || '').split(',').map((item) => item.trim()).filter(Boolean);
  return [...new Set([...ALLOWED_ORIGINS_DEFAULT, ...extra])];
}
function originOf(request) { return request.headers.get('Origin') || ''; }
function requestOrigin(request) {
  try { return new URL(request.url).origin; } catch (e) { return ''; }
}
function isLocalOrigin(origin) { return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin); }
function allowedOrigin(request, env) {
  const origin = originOf(request);
  if (!origin) return '';
  if (origin === requestOrigin(request) || configuredOrigins(env).includes(origin) || (isLocalOrigin(origin) && String((env && env.STUDIO_ALLOW_LOCAL_ORIGINS) || '') === '1')) return origin;
  return '';
}
function isOriginAllowed(request, env) {
  const origin = originOf(request);
  if (!origin) return ['GET', 'HEAD', 'OPTIONS'].includes(request.method);
  return !!allowedOrigin(request, env);
}
function cors(request, env) {
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
  const origin = allowedOrigin(request, env);
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return headers;
}
async function readBodyLimited(request, limit) {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = []; let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      if (!part.value) continue;
      total += part.value.byteLength;
      if (total > limit) { try { await reader.cancel(); } catch (e) {} return null; }
      chunks.push(part.value);
    }
  } finally { try { reader.releaseLock(); } catch (e) {} }
  const out = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out;
}
function jsonError(request, env, status, error) {
  return new Response(JSON.stringify({ ok: false, error }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...AI_SECURITY_HEADERS, ...cors(request, env) }
  });
}

export async function onRequest(context) {
  const { request, params, env } = context;
  if (request.method === 'OPTIONS') {
    if (!isOriginAllowed(request, env)) return jsonError(request, env, 403, 'forbidden_origin');
    return new Response(null, { status: 204, headers: { ...cors(request, env), ...AI_SECURITY_HEADERS, 'Cache-Control': 'no-store' } });
  }
  if (!isOriginAllowed(request, env)) return jsonError(request, env, 403, 'forbidden_origin');
  const db = env && env.ANALYTICS_DB;
  if (!db) return jsonError(request, env, 503, 'database_unavailable');
  let session;
  try {
    session = await loadStudioSession(db, request, env);
  } catch (e) {
    const status = Number(e && e.status) || 503;
    return jsonError(request, env, status, String((e && e.code) || 'studio_session_unavailable'));
  }
  if (!session || !session.githubToken) return jsonError(request, env, 401, 'studio_session_required');
  const segs = params.path;
  const rest = '/' + (Array.isArray(segs) ? segs.join('/') : String(segs || ''));
  const url = new URL(request.url);
  const target = AI_WORKER + rest + url.search;
  let canonicalPath = '';
  try { canonicalPath = decodeURIComponent(new URL(target).pathname); } catch (e) { canonicalPath = ''; }
  if (!canonicalPath || rest !== canonicalPath || /(\.\.|%2e|%2f|%5c|\\|\/\/)/i.test(rest) || !aiPathAllowed(canonicalPath)) {
    return jsonError(request, env, 403, 'ai_path_not_allowed');
  }
  if (!aiMethodAllowed(canonicalPath, request.method)) {
    return jsonError(request, env, 403, 'ai_method_not_allowed');
  }
  const declaredLength = Number(request.headers.get('Content-Length') || 0);
  if (Number.isFinite(declaredLength) && declaredLength > 4 * 1024 * 1024) {
    return jsonError(request, env, 413, 'body_too_large');
  }
  const headers = {
    'User-Agent': 'blog-studio-pages',
    Origin: 'https://lucky95270-blog.pages.dev',
    Authorization: 'Bearer ' + session.githubToken
  };
  const ct = request.headers.get('Content-Type');
  if (ct) headers['Content-Type'] = ct;
  // 上游迟迟不返回响应头时必须有界，避免页面请求永久挂起占用连接。
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, 300000);
  const onClientAbort = function () { controller.abort(); };
  try { request.signal.addEventListener('abort', onClientAbort, { once: true }); } catch (e) {}
  if (request.signal && request.signal.aborted) controller.abort();
  let bodyBytes = null;
  if (!['GET', 'HEAD'].includes(request.method)) {
    try {
      bodyBytes = await readBodyLimited(request, 4 * 1024 * 1024);
      if (bodyBytes === null) return jsonError(request, env, 413, 'body_too_large');
    } catch (e) {
      if (request.signal && request.signal.aborted) return jsonError(request, env, 499, 'request_aborted');
      return jsonError(request, env, 400, 'body_read_failed');
    }
  }
  const init = { method: request.method, headers, redirect: 'manual', signal: controller.signal };
  if (bodyBytes) init.body = bodyBytes;
  try {
    const upstream = await fetch(target, init);
    if (upstream.status >= 300 && upstream.status < 400) return jsonError(request, env, 502, 'ai_unexpected_redirect');
    const out = new Headers(cors(request, env));
    Object.keys(AI_SECURITY_HEADERS).forEach(function (k) { out.set(k, AI_SECURITY_HEADERS[k]); });
    const upstreamType = upstream.headers.get('Content-Type') || 'application/json';
    out.set('Content-Type', upstreamType);
    out.set('Cache-Control', 'no-store');
    if (upstreamType.toLowerCase().indexOf('text/event-stream') >= 0) {
      out.set('X-Accel-Buffering', 'no');
      out.set('Content-Type', 'text/event-stream; charset=utf-8');
    }
    return new Response(upstream.body, { status: upstream.status, headers: out });
  } catch (e) {
    if (request.signal && request.signal.aborted) return jsonError(request, env, 499, 'request_aborted');
    if (controller.signal.aborted) return jsonError(request, env, 504, 'ai_upstream_timeout');
    return jsonError(request, env, 502, 'ai_upstream_failed');
  } finally {
    clearTimeout(timer);
    // 不在响应头返回后移除 abort 监听：SSE/长响应期间客户端断开时仍需 abort 上游请求，避免继续消耗模型额度。
  }
}
