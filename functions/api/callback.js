// Cloudflare Pages Function: GitHub OAuth 回调
const ALLOWED_ORIGINS_DEFAULT = ['https://lucky95270.github.io', 'https://lucky95270-blog.pages.dev'];
const PAGE_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"
};
const CLEAR_STATE_COOKIE = 'decap_oauth_state=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT';
function jsonForScript(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}
function allowedOrigins(env) {
  const extra = String((env && env.STUDIO_ALLOWED_ORIGINS) || '').split(',').map((item) => item.trim()).filter(Boolean);
  return [...new Set([...ALLOWED_ORIGINS_DEFAULT, ...extra])];
}
export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const cookie = request.headers.get('Cookie') || '';
  const saved = (cookie.match(/decap_oauth_state=([^;]+)/) || [])[1];
  const fail = (msg) => new Response(
    `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>登录失败</title><body><p id="msg"></p><script>document.getElementById('msg').textContent=${jsonForScript(msg)}</script></body></html>`,
    { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'set-cookie': CLEAR_STATE_COOKIE, ...PAGE_SECURITY_HEADERS } }
  );
  if (!code || !state || state !== saved) return fail('登录校验失败，请返回重试');
  if (!env || !env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return fail('登录服务未配置，请联系管理员');
  let tokenRes;
  let data = {};
  try {
    tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: `${url.origin}/api/callback`
      })
    });
    try { data = await tokenRes.json(); } catch (e) { data = {}; }
  } catch (e) {
    return fail('获取 Token 失败，请稍后重试');
  }
  if (!tokenRes || !tokenRes.ok || !data || !data.access_token) return fail('获取 Token 失败：' + ((data && data.error) || 'unknown'));
  const payload = JSON.stringify({ token: data.access_token, provider: 'github' });
  const originsJson = jsonForScript(allowedOrigins(env));
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>登录成功</title><script>
    (function () {
      var allowedOrigins = ${originsJson};
      function receive(e) {
        if (allowedOrigins.indexOf(e.origin) < 0) return;
        window.opener.postMessage('authorization:github:success:' + ${jsonForScript(payload)}, e.origin);
        window.removeEventListener('message', receive, false);
      }
      window.addEventListener('message', receive, false);
      if (window.opener) allowedOrigins.forEach(function (origin) { try { window.opener.postMessage('authorizing:github', origin); } catch (e) {} });
    })();
  </script><body><p>登录成功，正在返回编辑器…</p></body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'set-cookie': CLEAR_STATE_COOKIE, ...PAGE_SECURITY_HEADERS } });
}
