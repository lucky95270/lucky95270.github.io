// Cloudflare Pages Function: GitHub API 代理
// 不依赖 workers.dev，Studio 通过 pages.dev 访问，避免部分网络无法解析 workers.dev。
const ALLOWED_ORIGINS = ['https://lucky95270.github.io', 'https://lucky95270-blog.pages.dev'];

function cors(request) {
  const origin = request.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-GitHub-Token, Accept',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export async function onRequest(context) {
  const { request, params } = context;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request) });
  const token = request.headers.get('X-GitHub-Token') || '';
  if (!token) {
    return new Response(JSON.stringify({ message: 'missing token' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', ...cors(request) },
    });
  }
  const segs = params.path;
  const rest = '/' + (Array.isArray(segs) ? segs.join('/') : String(segs || ''));
  const url = new URL(request.url);
  const target = 'https://api.github.com' + rest + url.search;
  const headers = {
    Authorization: 'Bearer ' + token,
    Accept: request.headers.get('Accept') || 'application/vnd.github+json',
    'User-Agent': 'blog-studio-pages',
  };
  const ct = request.headers.get('Content-Type');
  if (ct) headers['Content-Type'] = ct;
  const init = { method: request.method, headers, redirect: 'follow' };
  if (!['GET', 'HEAD'].includes(request.method)) init.body = request.body;
  try {
    const upstream = await fetch(target, init);
    const out = new Headers(cors(request));
    out.set('Content-Type', upstream.headers.get('Content-Type') || 'application/json');
    out.set('Cache-Control', 'no-store');
    return new Response(upstream.body, { status: upstream.status, headers: out });
  } catch (e) {
    return new Response(JSON.stringify({ message: 'GitHub upstream failed: ' + e.message }), {
      status: 502,
      headers: { 'Content-Type': 'application/json', ...cors(request) },
    });
  }
}
