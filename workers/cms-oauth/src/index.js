// Studio GitHub OAuth 服务：/auth 跳转授权，/callback 用短时加密一次性票据换回 Studio。
// 旧 Decap 弹窗流程（未携带 Studio redirect）仍保留 postMessage，避免影响独立 /admin/。
const ALLOWED_ORIGINS_DEFAULT = ['https://lucky95270.github.io', 'https://lucky95270-blog.pages.dev'];
const TICKET_PREFIX = 'v1';
const TICKET_PURPOSE = 'studio-oauth-ticket:v1';
const TICKET_TTL_MS = 90 * 1000;
const encoder = new TextEncoder();

function allowedOrigins(env) {
  const extra = String((env && env.STUDIO_ALLOWED_ORIGINS) || '').split(',').map((item) => item.trim()).filter(Boolean);
  return [...new Set([...ALLOWED_ORIGINS_DEFAULT, ...extra])];
}

function b64urlEncode(bytes) {
  let binary = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) binary += String.fromCharCode(arr[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function deriveTicketKey(secret) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(TICKET_PURPOSE + ':' + String(secret)));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt']);
}

export async function createStudioTicket({ token, audience, secret, now = Date.now(), ttlMs = TICKET_TTL_MS }) {
  if (!token) throw new Error('missing access token');
  if (String(secret || '').length < 16) throw new Error('missing client secret');
  if (!audience) throw new Error('missing audience');
  const payload = {
    v: 1,
    token,
    jti: crypto.randomUUID(),
    iat: now,
    exp: now + Math.max(1, Number(ttlMs) || TICKET_TTL_MS),
    aud: audience
  };
  const key = await deriveTicketKey(secret);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(TICKET_PURPOSE) },
    key,
    encoder.encode(JSON.stringify(payload))
  );
  return TICKET_PREFIX + '.' + b64urlEncode(iv) + '.' + b64urlEncode(new Uint8Array(ciphertext));
}

function cookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

function cookieValue(request, name) {
  const raw = request.headers.get("Cookie") || "";
  const m = raw.match(new RegExp("(?:^|;\\s*)" + name + "=([^;]+)"));
  return m ? m[1] : "";
}

function safeReturn(value, env) {
  if (!value) return "";
  try {
    const u = new URL(value);
    const ok = allowedOrigins(env).includes(u.origin) && ["/studio", "/studio/", "/studio/index.html"].includes(u.pathname);
    return ok ? u.toString() : "";
  } catch {
    return "";
  }
}

function decodeCookieValue(value) {
  try {
    return decodeURIComponent(value || "");
  } catch {
    return "";
  }
}

function html(body, status = 200, extra = {}) {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      ...extra
    },
  });
}

function clearOAuthCookies(res) {
  res.headers.append("Set-Cookie", cookie("cms_oauth_state", "", 0));
  res.headers.append("Set-Cookie", cookie("cms_oauth_return", "", 0));
  return res;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = url.origin;

    if (url.pathname === "/health") {
      return new Response(JSON.stringify({ ok: true, service: "blog-cms-oauth" }), {
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      });
    }

    if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET || String(env.GITHUB_CLIENT_SECRET).length < 16) {
      return html("<p>OAuth 服务端凭据尚未配置，请联系站长。</p>", 503);
    }
    // OAuth 票据加密密钥：Pages 与 Worker 共享 STUDIO_SESSION_SECRET；未配置时回退 Client Secret。
    const sessionSecret = String(env.STUDIO_SESSION_SECRET || env.GITHUB_CLIENT_SECRET);
    if (sessionSecret.length < 16) {
      return html("<p>Studio 会话密钥尚未配置，请联系站长。</p>", 503);
    }

    if (url.pathname === "/auth") {
      const state = crypto.randomUUID();
      const ret = safeReturn(url.searchParams.get("redirect") || "", env);
      const params = new URLSearchParams({
        client_id: env.GITHUB_CLIENT_ID,
        redirect_uri: `${origin}/callback`,
        scope: "repo,user",
        state,
      });
      const res = new Response(null, {
        status: 302,
        headers: {
          Location: `https://github.com/login/oauth/authorize?${params}`,
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
        },
      });
      res.headers.append("Set-Cookie", cookie("cms_oauth_state", state, 600));
      if (ret) res.headers.append("Set-Cookie", cookie("cms_oauth_return", encodeURIComponent(ret), 600));
      return res;
    }

    if (url.pathname === "/callback") {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      if (!code || !state || state !== cookieValue(request, "cms_oauth_state")) {
        return clearOAuthCookies(html("<p>登录校验失败，请关闭窗口后重试。</p>", 400));
      }
      let tokenRes;
      let data;
      try {
        tokenRes = await fetch("https://github.com/login/oauth/access_token", {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({
            client_id: env.GITHUB_CLIENT_ID,
            client_secret: env.GITHUB_CLIENT_SECRET,
            code,
            redirect_uri: `${origin}/callback`,
          }),
        });
        data = await tokenRes.json();
      } catch {
        return clearOAuthCookies(html("<p>GitHub 登录服务暂时不可用，请稍后重试。</p>", 502));
      }
      if (!tokenRes.ok) {
        return clearOAuthCookies(html("<p>GitHub 登录服务暂时不可用，请稍后重试。</p>", 502));
      }
      if (!data || !data.access_token) {
        const msg = String(data.error_description || data.error || "unknown").replace(/[<>&]/g, "");
        return clearOAuthCookies(html(`<p>获取 Token 失败：${msg}</p>`, 400));
      }

      const ret = safeReturn(decodeCookieValue(cookieValue(request, "cms_oauth_return")), env);
      if (ret) {
        const target = new URL(ret);
        // 只把加密短期票据交给 Studio；GitHub access_token 不进入 URL、浏览器存储或响应正文。
        const ticket = await createStudioTicket({
          token: data.access_token,
          audience: target.origin,
          secret: sessionSecret,
        });
        target.searchParams.delete("studio_token");
        target.searchParams.delete("studio_ticket");
        target.searchParams.set("studio_ticket", ticket);
        target.hash = "";
        const res = new Response(null, {
          status: 302,
          headers: {
            Location: target.toString(),
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
          },
        });
        return clearOAuthCookies(res);
      }

      // 兼容既有 Decap /admin/ 弹窗协议；Studio 登录始终走上面的短时票据分支。
      const payload = JSON.stringify({ token: data.access_token, provider: "github" });
      const allowedOriginsJson = JSON.stringify(allowedOrigins(env));
      const page = `<!doctype html><meta charset="utf-8"><title>登录成功</title><script>
(function () {
  var allowedOrigins = ${allowedOriginsJson};
  function receive(e) {
    if (allowedOrigins.indexOf(e.origin) < 0) return;
    window.opener.postMessage('authorization:github:success:' + ${JSON.stringify(payload)}, e.origin);
    window.removeEventListener('message', receive, false);
  }
  window.addEventListener('message', receive, false);
  if (window.opener) allowedOrigins.forEach(function (origin) { try { window.opener.postMessage('authorizing:github', origin); } catch (e) {} });
})();
</script><p>登录成功，正在返回编辑器…</p>`;
      return clearOAuthCookies(html(page, 200));
    }

    return html("<p>Not Found</p>", 404);
  },
};
