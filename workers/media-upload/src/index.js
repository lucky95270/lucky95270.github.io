// R2 图片上传 Worker：私有令牌保护，写入 lucky95270-blog 桶并返回公开 URL
const MAX_BYTES = 10 * 1024 * 1024;

function cors(origin, env) {
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const ok = origin && allowed.includes(origin);
  return {
    "Access-Control-Allow-Origin": ok ? origin : allowed[0] || "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS, GET",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Upload-Token",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(body, status, origin, env) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...cors(origin, env) },
  });
}

function safeName(name) {
  const base = (name || "image").split(/[\\/]/).pop().toLowerCase();
  const cleaned = base.replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned.slice(0, 80) || "image";
}

function extFor(type, name) {
  const byType = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif", "image/svg+xml": "svg" };
  if (byType[type]) return byType[type];
  const m = /\.([a-z0-9]{2,5})$/i.exec(name || "");
  return m ? m[1].toLowerCase() : "bin";
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors(origin, env) });
    }
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: "blog-media-upload" }, 200, origin, env);
    }
    if (request.method !== "POST") {
      return json({ ok: false, error: "method_not_allowed" }, 405, origin, env);
    }

    const auth = request.headers.get("Authorization") || "";
    const headerToken = request.headers.get("X-Upload-Token") || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : headerToken.trim();
    if (!env.UPLOAD_TOKEN || token !== env.UPLOAD_TOKEN) {
      return json({ ok: false, error: "unauthorized" }, 401, origin, env);
    }

    let form;
    try {
      form = await request.formData();
    } catch {
      return json({ ok: false, error: "invalid_form" }, 400, origin, env);
    }
    const file = form.get("file");
    if (!file || typeof file === "string") {
      return json({ ok: false, error: "missing_file" }, 400, origin, env);
    }
    if (!file.type || !file.type.startsWith("image/")) {
      return json({ ok: false, error: "not_image", type: file.type || "" }, 415, origin, env);
    }
    if (file.size > MAX_BYTES) {
      return json({ ok: false, error: "too_large", max_bytes: MAX_BYTES }, 413, origin, env);
    }

    const day = new Date().toISOString().slice(0, 10);
    const rand = crypto.randomUUID().slice(0, 8);
    const name = `${rand}-${safeName(file.name)}`;
    const key = `blog/${day}/${name}`;

    await env.MEDIA_BUCKET.put(key, file.stream(), {
      httpMetadata: {
        contentType: file.type,
        cacheControl: "public, max-age=31536000, immutable",
        contentDisposition: "inline",
      },
      customMetadata: { uploadedAt: new Date().toISOString() },
    });

    return json(
      {
        ok: true,
        key,
        url: `${(env.PUBLIC_BASE || "").replace(/\/$/, "")}/${key}`,
        size: file.size,
        type: file.type,
      },
      201,
      origin,
      env,
    );
  },
};
