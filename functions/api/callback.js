// Cloudflare Pages Function: GitHub OAuth 回调
export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const cookie = request.headers.get('Cookie') || '';
  const saved = (cookie.match(/decap_oauth_state=([^;]+)/) || [])[1];
  const fail = (msg) => new Response(`<script>document.body.textContent=${JSON.stringify(msg)}</script>`, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  if (!code || !state || state !== saved) return fail('登录校验失败，请返回重试');
  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: `${url.origin}/api/callback`
    })
  });
  const data = await tokenRes.json();
  if (!data.access_token) return fail('获取 Token 失败：' + (data.error || 'unknown'));
  const payload = JSON.stringify({ token: data.access_token, provider: 'github' });
  const html = `<!doctype html><meta charset="utf-8"><script>
    (function () {
      function receive(e) {
        window.opener.postMessage('authorization:github:success:' + ${JSON.stringify(payload)}, e.origin || '*');
        window.removeEventListener('message', receive, false);
      }
      window.addEventListener('message', receive, false);
      window.opener.postMessage('authorizing:github', '*');
    })();
  </script><p>登录成功，正在返回编辑器…</p>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'decap_oauth_state=; Path=/; Max-Age=0' } });
}
