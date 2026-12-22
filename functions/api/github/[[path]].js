// Cloudflare Pages Function: GitHub API 代理
// 不依赖 workers.dev，Studio 通过 pages.dev 访问，避免部分网络无法解析 workers.dev。
// GitHub Token 只从 Studio 的 HttpOnly 会话中解密取得，不读取浏览器提交的令牌头。
import { loadStudioSession } from '../studio/_core.js';

const ALLOWED_ORIGINS_DEFAULT = ['https://lucky95270.github.io', 'https://lucky95270-blog.pages.dev'];
const ALLOWED_REPO = '/repos/lucky95270/lucky95270.github.io';
const GITHUB_SECURITY_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; sandbox" };
export function githubPathAllowed(canonicalPath, method) {
  if (!canonicalPath) return false;
  if (canonicalPath.includes('\\') || canonicalPath.includes('//') || /(^|\/)\.\.(\/|$)/.test(canonicalPath)) return false;
  const m = String(method || 'GET').toUpperCase();
  if (canonicalPath === '/user') return ['GET', 'HEAD'].includes(m);
  if (canonicalPath === ALLOWED_REPO || canonicalPath === ALLOWED_REPO + '/') return ['GET', 'HEAD'].includes(m);
  return canonicalPath.startsWith(ALLOWED_REPO + '/');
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
  const headers = new Headers({
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Access-Control-Max-Age': '86400',
    'X-Content-Type-Options': 'nosniff'
  });
  const origin = allowedOrigin(request, env);
  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Credentials', 'true');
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
function jsonError(request, env, status, message) {
  return new Response(JSON.stringify({ message }), {
    status,
    headers: Object.assign(Object.fromEntries(cors(request, env)), {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...GITHUB_SECURITY_HEADERS
    })
  });
}

export async function onRequest(context) {
  const { request, params, env } = context;
  if (request.method === 'OPTIONS') {
    if (!isOriginAllowed(request, env)) return jsonError(request, env, 403, 'forbidden origin');
    const headers = cors(request, env); headers.set('Cache-Control', 'no-store'); Object.keys(GITHUB_SECURITY_HEADERS).forEach(function (k) { headers.set(k, GITHUB_SECURITY_HEADERS[k]); }); return new Response(null, { status: 204, headers });
  }
  if (!isOriginAllowed(request, env)) return jsonError(request, env, 403, 'forbidden origin');

  const db = env && env.ANALYTICS_DB;
  if (!db) return jsonError(request, env, 503, 'database unavailable');

  let session;
  try {
    session = await loadStudioSession(db, request, env);
  } catch (e) {
    const status = Number(e && e.status) || 503;
    return jsonError(request, env, status, String((e && e.code) || 'studio_session_unavailable'));
  }
  if (!session || !session.githubToken) return jsonError(request, env, 401, 'studio session required');

  const segs = params.path;
  const rest = '/' + (Array.isArray(segs) ? segs.join('/') : String(segs || ''));
  const url = new URL(request.url);
  const target = 'https://api.github.com' + rest + url.search;
  // 只允许 Studio 实际需要的 GitHub 路径，避免把高权限会话令牌变成任意 GitHub API 代理。
  let canonicalPath = '';
  try { canonicalPath = decodeURIComponent(new URL(target).pathname); } catch (e) { canonicalPath = ''; }
  if (!canonicalPath || /(\.\.|%2e|%2f|%5c|\\|\/\/)/i.test(rest) || !githubPathAllowed(canonicalPath)) {
    return jsonError(request, env, 403, 'github_path_not_allowed');
  }
  if (!githubPathAllowed(canonicalPath, request.method)) {
    return jsonError(request, env, 403, 'github_method_not_allowed');
  }
  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (contentLength > 20 * 1024 * 1024) return jsonError(request, env, 413, 'github_body_too_large');
  const headers = {
    Authorization: 'Bearer ' + session.githubToken,
    Accept: request.headers.get('Accept') || 'application/vnd.github+json',
    'User-Agent': 'blog-studio-pages',
  };
  const ct = request.headers.get('Content-Type');
  if (ct) headers['Content-Type'] = ct;
  let bodyBytes = null;
  if (!['GET', 'HEAD'].includes(request.method)) {
    try {
      bodyBytes = await readBodyLimited(request, 20 * 1024 * 1024);
      if (bodyBytes === null) return jsonError(request, env, 413, 'github_body_too_large');
    } catch (e) {
      return jsonError(request, env, 400, 'github_body_read_failed');
    }
  }
  // 禁止自动跟随上游重定向：避免跨主机重定向时携带 GitHub Token 或把代理变成跳转出口。
  const init = { method: request.method, headers, redirect: 'manual' };
  if (bodyBytes) init.body = bodyBytes;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  const onClientAbort = function () { controller.abort(); };
  try { request.signal.addEventListener('abort', onClientAbort, { once: true }); } catch (e) {}
  if (request.signal && request.signal.aborted) controller.abort();
  try {
    const upstream = await fetch(target, Object.assign({}, init, { signal: controller.signal }));
    if (upstream.status >= 300 && upstream.status < 400) {
      return jsonError(request, env, 502, 'github_unexpected_redirect');
    }
    const out = cors(request, env);
    Object.keys(GITHUB_SECURITY_HEADERS).forEach(function (k) { out.set(k, GITHUB_SECURITY_HEADERS[k]); });
    out.set('Content-Type', upstream.headers.get('Content-Type') || 'application/json');
    out.set('Cache-Control', 'no-store');
    return new Response(upstream.body, { status: upstream.status, headers: out });
  } catch (e) {
    if (request.signal && request.signal.aborted) return jsonError(request, env, 499, 'github_request_aborted');
    if (e && e.name === 'AbortError') return jsonError(request, env, 504, 'github_timeout');
    return jsonError(request, env, 502, 'GitHub upstream failed');
  } finally {
    clearTimeout(timer);
    // 保留 abort 监听到响应流生命周期，客户端取消时中止上游 GitHub 请求。
  }
}
