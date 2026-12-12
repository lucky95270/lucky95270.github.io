// GitHub API 代理：只转发带 X-GitHub-Token 的请求，避免浏览器 CORS 问题
const ALLOWED = ["https://lucky95270.github.io", "https://lucky95270-blog.pages.dev"];

function cors(origin) {
  return {
    "Access-Control-Allow-Origin": ALLOWED.includes(origin) ? origin : ALLOWED[0],
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-GitHub-Token",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

export default {
  async fetch(request) {
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });

    const token = request.headers.get("X-GitHub-Token") || "";
    if (!token) return new Response(JSON.stringify({ message: "missing token" }), { status: 401, headers: { "Content-Type": "application/json", ...cors(origin) } });

    const url = new URL(request.url);
    const target = "https://api.github.com" + url.pathname + url.search;
    const headers = {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "User-Agent": "blog-studio",
    };
    const ct = request.headers.get("Content-Type");
    if (ct) headers["Content-Type"] = ct;
    const body = ["GET", "HEAD"].includes(request.method) ? undefined : request.body;
    const upstream = await fetch(target, { method: request.method, headers, body, redirect: "follow" });
    const out = new Headers(cors(origin));
    out.set("Content-Type", upstream.headers.get("Content-Type") || "application/json");
    out.set("Cache-Control", "no-store");
    return new Response(upstream.body, { status: upstream.status, headers: out });
  },
};
