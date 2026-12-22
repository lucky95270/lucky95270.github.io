// Cloudflare Pages Function: 媒体 Worker 透明代理
// 浏览器只访问 pages.dev，由边缘节点转发到 R2 媒体 Worker。
import { loadStudioSession } from '../studio/_core.js';

const ALLOWED_ORIGINS = ['https://lucky95270.github.io', 'https://lucky95270-blog.pages.dev'];
function mediaAllowedOrigins(env) {
  const extra = String((env && env.STUDIO_ALLOWED_ORIGINS) || '').split(',').map((item) => item.trim()).filter(Boolean);
  return [...new Set([...ALLOWED_ORIGINS, ...extra])];
}
const ALLOWED_METHODS = ['GET', 'HEAD', 'POST', 'DELETE'];
export const MEDIA_MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
export function mediaLimitBodyStream(body, maxBytes = MEDIA_MAX_UPLOAD_BYTES) {
  if (!body) return null;
  let total = 0;
  return body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      total += chunk.byteLength;
      if (total > maxBytes) { controller.error(Object.assign(new Error('media_body_too_large'), { code: 'media_body_too_large' })); return; }
      controller.enqueue(chunk);
    }
  }));
}
export function mediaPathAllowed(path) {
  return ['/list', '/upload', '/move', '/object'].includes(String(path || ''));
}
export function mediaMethodAllowed(path, method) {
  const p = String(path || ''); const m = String(method || 'GET').toUpperCase();
  if (p === '/list') return ['GET', 'HEAD'].includes(m);
  if (p === '/upload' || p === '/move') return m === 'POST';
  if (p === '/object') return ['GET', 'HEAD', 'DELETE'].includes(m);
  return false;
}
export function mediaForwardRequestHeaders(baseHeaders, request) {
  const out = Object.assign({}, baseHeaders || {});
  if (['GET', 'HEAD'].includes(request.method)) {
    const range = request.headers.get('Range');
    const ifRange = request.headers.get('If-Range');
    if (range) out.Range = range;
    if (ifRange) out['If-Range'] = ifRange;
  }
  return out;
}
export function mediaCopyResponseHeaders(out, upstream) {
  ['Content-Range', 'Accept-Ranges', 'ETag', 'Last-Modified'].forEach((name) => {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  });
  // 只对 206 / 媒体二进制透传 Content-Length，避免上游 JSON 被自动解压后长度不一致导致响应截断。
  const contentType = String(upstream.headers.get('Content-Type') || '').toLowerCase();
  if (upstream.status === 206 || /^(video|audio|image)\//.test(contentType) || /pdf|zip|octet-stream/.test(contentType)) {
    const length = upstream.headers.get('Content-Length');
    if (length) out.set('Content-Length', length);
  }
  return out;
}

function cors(request, env) {
  const origin = request.headers.get('Origin') || '';
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, ETag, Last-Modified',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (mediaAllowedOrigins(env).includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

export async function onRequest(context) {
  const { request, params, env } = context;
  const origin = request.headers.get('Origin') || '';
  if (origin && !mediaAllowedOrigins(env).includes(origin)) {
    return new Response(JSON.stringify({ ok: false, error: 'forbidden_origin' }), { status: 403, headers: { 'Content-Type': 'application/json', Vary: 'Origin' } });
  }
  if (!origin && !['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    return new Response(JSON.stringify({ ok: false, error: 'forbidden_origin' }), { status: 403, headers: { 'Content-Type': 'application/json', Vary: 'Origin' } });
  }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request, env) });
  if (!ALLOWED_METHODS.includes(request.method)) {
    return new Response(JSON.stringify({ ok: false, error: 'method_not_allowed' }), { status: 405, headers: { 'Content-Type': 'application/json', ...cors(request, env) } });
  }
  // 媒体代理不再对匿名请求注入上传令牌：读取列表、上传与删除都必须是已登录的 Studio 会话。
  const db = env && env.ANALYTICS_DB;
  if (!db) {
    return new Response(JSON.stringify({ ok: false, error: 'media_unconfigured' }), { status: 503, headers: { 'Content-Type': 'application/json', ...cors(request, env) } });
  }
  let session = null;
  try { session = await loadStudioSession(db, request, env); } catch (e) { session = null; }
  if (!session) {
    return new Response(JSON.stringify({ ok: false, error: 'studio_session_required' }), { status: 401, headers: { 'Content-Type': 'application/json', ...cors(request, env) } });
  }
  const segs = params.path;
  const rest = '/' + (Array.isArray(segs) ? segs.join('/') : String(segs || ''));
  if (!mediaPathAllowed(rest)) {
    return new Response(JSON.stringify({ ok: false, error: 'media_path_not_allowed' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', ...cors(request, env) },
    });
  }
  if (!mediaMethodAllowed(rest, request.method)) {
    return new Response(JSON.stringify({ ok: false, error: 'media_method_not_allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json', ...cors(request, env), Allow: (rest === '/list' ? 'GET, HEAD' : (rest === '/object' ? 'GET, HEAD, DELETE' : 'POST')) + ', OPTIONS' },
    });
  }
  const url = new URL(request.url);
  const target = 'https://blog-media-upload.gmyyds2022.workers.dev' + rest + url.search;
  const headers = { 'User-Agent': 'blog-studio-pages' };
  // 媒体 Worker 的上传令牌只保存在 Pages 服务端环境变量 MEDIA_UPLOAD_TOKEN（Secret），
  // 浏览器永远不需要持有或发送上传令牌。旧的浏览器令牌请求头会被丢弃。
  const serverToken = env && env.MEDIA_UPLOAD_TOKEN;
  if (!serverToken) {
    return new Response(JSON.stringify({ ok: false, error: 'media_unconfigured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', ...cors(request, env) },
    });
  }
  headers.Authorization = 'Bearer ' + serverToken;
  const ct = request.headers.get('Content-Type');
  if (ct) headers['Content-Type'] = ct;
  if (!['GET', 'HEAD'].includes(request.method)) {
    const declaredLength = Number(request.headers.get('Content-Length') || 0);
    if (Number.isFinite(declaredLength) && declaredLength > MEDIA_MAX_UPLOAD_BYTES) {
      return new Response(JSON.stringify({ ok: false, error: 'media_body_too_large' }), {
        status: 413,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(request, env), 'Cache-Control': 'no-store' },
      });
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, 120000);
  const onClientAbort = function () { controller.abort(); };
  try { request.signal.addEventListener('abort', onClientAbort, { once: true }); } catch (e) {}
  if (request.signal && request.signal.aborted) controller.abort();
  const init = { method: request.method, headers: mediaForwardRequestHeaders(headers, request), redirect: 'manual', signal: controller.signal };
  if (!['GET', 'HEAD'].includes(request.method) && request.body) init.body = mediaLimitBodyStream(request.body, MEDIA_MAX_UPLOAD_BYTES);
  try {
    const upstream = await fetch(target, init);
    if (upstream.status >= 300 && upstream.status < 400) {
      return new Response(JSON.stringify({ ok: false, error: 'media_unexpected_redirect' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(request, env), 'Cache-Control': 'no-store' }
      });
    }
    const out = new Headers(cors(request, env));
    out.set('Content-Type', upstream.headers.get('Content-Type') || 'application/json');
    out.set('Cache-Control', 'no-store');
    // 用户上传的 SVG/HTML 等媒体可能被直接打开：禁止同源脚本执行与 MIME 嗅探。
    out.set('X-Content-Type-Options', 'nosniff');
    out.set('Content-Security-Policy', "default-src 'none'; sandbox");
    out.set('Referrer-Policy', 'no-referrer');
    mediaCopyResponseHeaders(out, upstream);
    return new Response(upstream.body, { status: upstream.status, headers: out });
  } catch (e) {
    if (e && (e.code === 'media_body_too_large' || /media_body_too_large/.test(String(e && e.message || '')))) {
      return new Response(JSON.stringify({ ok: false, error: 'media_body_too_large' }), {
        status: 413,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(request, env), 'Cache-Control': 'no-store' },
      });
    }
    if (request.signal && request.signal.aborted) {
      return new Response(JSON.stringify({ ok: false, error: 'media_request_aborted' }), {
        status: 499,
        headers: { 'Content-Type': 'application/json', ...cors(request, env) },
      });
    }
    if (controller.signal.aborted) {
      return new Response(JSON.stringify({ ok: false, error: 'media_upstream_timeout' }), {
        status: 504,
        headers: { 'Content-Type': 'application/json', ...cors(request, env) },
      });
    }
    try { console.error('[media-proxy] upstream failed', e); } catch (err) {}
    return new Response(JSON.stringify({ ok: false, error: 'media_upstream_failed' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json', ...cors(request, env) },
    });
  } finally {
    clearTimeout(timer);
    // 保留 abort 监听到响应流结束，客户端取消时中止上游媒体请求。
  }
}
