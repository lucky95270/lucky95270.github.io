// R2 媒体 Worker：私有令牌保护；上传、列表、删除
const MAX_BYTES = 50 * 1024 * 1024;

function cors(origin, env) {
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const ok = origin && allowed.includes(origin);
  return {
    "Access-Control-Allow-Origin": ok ? origin : allowed[0] || "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS, GET, DELETE, PATCH",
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

function authToken(request) {
  const auth = request.headers.get("Authorization") || "";
  const headerToken = request.headers.get("X-Upload-Token") || "";
  return auth.startsWith("Bearer ") ? auth.slice(7).trim() : headerToken.trim();
}

function publicUrl(env, key) {
  return `${(env.PUBLIC_BASE || "").replace(/\/$/, "")}/${key}`;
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

    const token = authToken(request);
    if (!env.UPLOAD_TOKEN || token !== env.UPLOAD_TOKEN) {
      return json({ ok: false, error: "unauthorized" }, 401, origin, env);
    }

    // 媒体列表
    if (request.method === "GET" && url.pathname === "/list") {
      const prefix = url.searchParams.get("prefix") || "blog/";
      const limit = Math.min(Number(url.searchParams.get("limit") || 200), 1000);
      const listed = await env.MEDIA_BUCKET.list({ prefix, limit });
      return json(
        {
          ok: true,
          objects: listed.objects.map((o) => ({
            key: o.key,
            url: publicUrl(env, o.key),
            size: o.size,
            uploaded: o.uploaded,
          })),
          truncated: listed.truncated,
        },
        200,
        origin,
        env,
      );
    }

    // 批量迁移/重命名（复制到新目录后删除原对象）
    if (request.method === "POST" && url.pathname === "/move") {
      let payload;
      try { payload = await request.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400, origin, env); }
      const keys = Array.isArray(payload.keys) ? payload.keys : [];
      const folder = String(payload.folder || "").replace(/^\/+|\/+$/g, "").replace(/[^a-zA-Z0-9_\-/.]+/g, "-").slice(0, 160);
      if (!keys.length) return json({ ok: false, error: "missing_keys" }, 400, origin, env);
      const results = [];
      for (const key of keys) {
        if (!key.startsWith("blog/")) continue;
        const obj = await env.MEDIA_BUCKET.get(key);
        if (!obj) { results.push({ key, ok: false, error: "not_found" }); continue; }
        const parts = key.split("/");
        const base = parts.pop();
        const date = /^\d{4}-\d{2}-\d{2}$/.test(parts[parts.length - 1] || "") ? parts.pop() : new Date().toISOString().slice(0, 10);
        const kind = parts[2] || "file";
        const target = "blog/library/" + kind + "/" + (folder ? folder + "/" : "") + date + "/" + base;
        await env.MEDIA_BUCKET.put(target, obj.body, { httpMetadata: obj.httpMetadata, customMetadata: obj.customMetadata });
        await env.MEDIA_BUCKET.delete(key);
        results.push({ key, ok: true, newKey: target, url: publicUrl(env, target) });
      }
      return json({ ok: true, results }, 200, origin, env);
    }

    // 删除对象
    if (request.method === "DELETE" && url.pathname === "/object") {
      const key = url.searchParams.get("key") || "";
      if (!key.startsWith("blog/")) {
        return json({ ok: false, error: "invalid_key" }, 400, origin, env);
      }
      await env.MEDIA_BUCKET.delete(key);
      return json({ ok: true, key }, 200, origin, env);
    }

    if (request.method !== "POST") {
      return json({ ok: false, error: "method_not_allowed" }, 405, origin, env);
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
    if (!file.type) {
      return json({ ok: false, error: "missing_type" }, 415, origin, env);
    }
    if (file.size > MAX_BYTES) {
      return json({ ok: false, error: "too_large", max_bytes: MAX_BYTES }, 413, origin, env);
    }

    const day = new Date().toISOString().slice(0, 10);
    const rand = crypto.randomUUID().slice(0, 8);
    const name = `${rand}-${safeName(file.name)}`;
    const kind = file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : "file";
    const folder = String(form.get("folder") || "").replace(/^\/+|\/+$/g, "").replace(/[^a-zA-Z0-9_\-/.]+/g, "-").slice(0, 160);
    const key = `blog/library/${kind}/${folder ? folder + "/" : ""}${day}/${name}`;

    await env.MEDIA_BUCKET.put(key, file.stream(), {
      httpMetadata: {
        contentType: file.type,
        cacheControl: "public, max-age=31536000, immutable",
        contentDisposition: "inline",
      },
      customMetadata: { uploadedAt: new Date().toISOString() },
    });

    return json(
      { ok: true, key, url: publicUrl(env, key), size: file.size, type: file.type },
      201,
      origin,
      env,
    );
  },
};
