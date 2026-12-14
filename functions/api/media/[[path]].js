// Cloudflare Pages Function: 媒体 Worker 透明代理
// 浏览器只访问 pages.dev，由边缘节点转发到 R2 媒体 Worker。
const ALLOWED_ORIGINS = ['https://lucky95270.github.io', 'https://lucky95270-blog.pages.dev'];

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
  const target = 'https://blog-media-upload.gmyyds2022.workers.dev' + rest + url.search;
  const headers = { 'User-Agent': 'blog-studio-pages' };
  const auth = request.headers.get('Authorization');
  if (auth) headers.Authorization = auth;
  const ct = request.headers.get('Content-Type');
  if (ct) headers['Content-Type'] = ct;
  const init = { method: request.method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(request.method)) init.body = request.body;
  try {
    const upstream = await fetch(target, init);
    const out = new Headers(cors(request));
    out.set('Content-Type', upstream.headers.get('Content-Type') || 'application/json');
    out.set('Cache-Control', 'no-store');
    return new Response(upstream.body, { status: upstream.status, headers: out });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: 'media upstream failed: ' + e.message }), {
      status: 502,
      headers: { 'Content-Type': 'application/json', ...cors(request) },
    });
  }
}
