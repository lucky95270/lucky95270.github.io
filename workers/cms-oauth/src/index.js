// Decap CMS GitHub OAuth 服务：/auth 跳转授权，/callback 换 token 并回传编辑器
function cookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

function stateOf(request) {
  const raw = request.headers.get("Cookie") || "";
  const m = raw.match(/(?:^|;\s*)cms_oauth_state=([^;]+)/);
  return m ? m[1] : "";
}

function html(body, status = 200, extra = {}) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...extra },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = url.origin;

    if (url.pathname === "/health") {
      return new Response(JSON.stringify({ ok: true, service: "blog-cms-oauth" }), {
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }

    if (url.pathname === "/auth") {
      const state = crypto.randomUUID();
      const params = new URLSearchParams({
        client_id: env.GITHUB_CLIENT_ID,
        redirect_uri: `${origin}/callback`,
        scope: "repo,user",
        state,
      });
      return new Response(null, {
        status: 302,
        headers: {
          Location: `https://github.com/login/oauth/authorize?${params}`,
          "Set-Cookie": cookie("cms_oauth_state", state, 600),
        },
      });
    }

    if (url.pathname === "/callback") {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      if (!code || !state || state !== stateOf(request)) {
        return html("<p>登录校验失败，请关闭窗口后重试。</p>", 400);
      }
      const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          client_id: env.GITHUB_CLIENT_ID,
          client_secret: env.GITHUB_CLIENT_SECRET,
          code,
          redirect_uri: `${origin}/callback`,
        }),
      });
      const data = await tokenRes.json();
      if (!data.access_token) {
        const msg = (data.error_description || data.error || "unknown").replace(/[<>&]/g, "");
        return html(`<p>获取 Token 失败：${msg}</p>`, 400);
      }
      const payload = JSON.stringify({ token: data.access_token, provider: "github" });
      const page = `<!doctype html><meta charset="utf-8"><title>登录成功</title><script>
(function () {
  function receive(e) {
    window.opener.postMessage('authorization:github:success:' + ${JSON.stringify(payload)}, e.origin || '*');
    window.removeEventListener('message', receive, false);
  }
  window.addEventListener('message', receive, false);
  window.opener.postMessage('authorizing:github', '*');
})();
</script><p>登录成功，正在返回编辑器…</p>`;
      return html(page, 200, { "Set-Cookie": cookie("cms_oauth_state", "", 0) });
    }

    return html("<p>Not Found</p>", 404);
  },
};
