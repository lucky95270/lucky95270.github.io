// Cloudflare Pages Function: Studio AI Worker 透明代理
// 浏览器只访问 pages.dev，由边缘节点转发到 studio-ai Worker，避免部分网络无法解析 workers.dev。
const ALLOWED_ORIGINS = ['https://lucky95270.github.io', 'https://lucky95270-blog.pages.dev'];
const AI_WORKER = 'https://studio-ai.gmyyds2022.workers.dev';

function cors(request) {
  const origin = request.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export async function onRequest(context) {
  const { request, params } = context;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request) });
  const segs = params.path;
  const rest = '/' + (Array.isArray(segs) ? segs.join('/') : String(segs || ''));
  const url = new URL(request.url);
  const target = AI_WORKER + rest + url.search;
  const headers = {
    'User-Agent': 'blog-studio-pages',
    Origin: 'https://lucky95270-blog.pages.dev'
  };
  const auth = request.headers.get('Authorization');
  if (auth) headers.Authorization = auth;
  const ct = request.headers.get('Content-Type');
  if (ct) headers['Content-Type'] = ct;
  const init = { method: request.method, headers, redirect: 'follow', signal: request.signal };
  if (!['GET', 'HEAD'].includes(request.method)) init.body = request.body;
  try {
    const upstream = await fetch(target, init);
    const out = new Headers(cors(request));
    const upstreamType = upstream.headers.get('Content-Type') || 'application/json';
    out.set('Content-Type', upstreamType);
    out.set('Cache-Control', 'no-store');
    if (upstreamType.toLowerCase().indexOf('text/event-stream') >= 0) {
      out.set('X-Accel-Buffering', 'no');
      out.set('Content-Type', 'text/event-stream; charset=utf-8');
    }
    return new Response(upstream.body, { status: upstream.status, headers: out });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: 'ai upstream failed: ' + (e && e.message ? e.message : e) }), {
      status: 502,
      headers: { 'Content-Type': 'application/json', ...cors(request) }
    });
  }
}
