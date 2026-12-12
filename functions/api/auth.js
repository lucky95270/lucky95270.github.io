// Cloudflare Pages Function: GitHub OAuth 跳转
export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const state = crypto.randomUUID();
  const redirect = `${url.origin}/api/callback`;
  const params = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: redirect,
    scope: 'repo,user',
    state
  });
  const res = Response.redirect(`https://github.com/login/oauth/authorize?${params}`, 302);
  res.headers.append('Set-Cookie', `decap_oauth_state=${state}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`);
  return res;
}
