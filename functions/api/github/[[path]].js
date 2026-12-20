// Cloudflare Pages Function: GitHub API 代理
// 不依赖 workers.dev，Studio 通过 pages.dev 访问，避免部分网络无法解析 workers.dev。
// GitHub Token 只从 Studio 的 HttpOnly 会话中解密取得，不读取浏览器提交的令牌头。
import { loadStudioSession } from '../studio/_core.js';

const ALLOWED_ORIGINS_DEFAULT = ['https://lucky95270.github.io', 'https://lucky95270-blog.pages.dev'];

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
  if (origin === requestOrigin(request) || configuredOrigins(env).includes(origin) || isLocalOrigin(origin)) return origin;
  return '';
}
function isOriginAllowed(request, env) {
  const origin = originOf(request);
  return !origin || !!allowedOrigin(request, env);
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
function jsonError(request, env, status, message) {
  return new Response(JSON.stringify({ message }), {
    status,
    headers: Object.assign(Object.fromEntries(cors(request, env)), {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    })
  });
}

export async function onRequest(context) {
  const { request, params, env } = context;
  if (request.method === 'OPTIONS') {
    if (!isOriginAllowed(request, env)) return jsonError(request, env, 403, 'forbidden origin');
    return new Response(null, { status: 204, headers: cors(request, env) });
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
  const headers = {
    Authorization: 'Bearer ' + session.githubToken,
    Accept: request.headers.get('Accept') || 'application/vnd.github+json',
    'User-Agent': 'blog-studio-pages',
  };
  const ct = request.headers.get('Content-Type');
  if (ct) headers['Content-Type'] = ct;
  const init = { method: request.method, headers, redirect: 'follow' };
  if (!['GET', 'HEAD'].includes(request.method)) init.body = request.body;
  try {
    const upstream = await fetch(target, init);
    const out = cors(request, env);
    out.set('Content-Type', upstream.headers.get('Content-Type') || 'application/json');
    out.set('Cache-Control', 'no-store');
    return new Response(upstream.body, { status: upstream.status, headers: out });
  } catch (e) {
    return jsonError(request, env, 502, 'GitHub upstream failed');
  }
}
