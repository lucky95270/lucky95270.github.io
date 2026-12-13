// Studio AI 私有配置与对话代理
// API Key 只保存在 Cloudflare KV（私有），不进入公开仓库，不返回给浏览器。
const DEFAULTS = {
  providers: [
    { id: 'deepseek', name: 'DeepSeek', base: 'https://api.deepseek.com/v1', models: ['deepseek-chat', 'deepseek-reasoner'], key: '' },
    { id: 'kimi', name: 'Kimi / Moonshot', base: 'https://api.moonshot.cn/v1', models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'kimi-k2-0711-preview'], key: '' },
    { id: 'custom', name: 'OpenAI 兼容', base: 'https://api.openai.com/v1', models: ['gpt-4o-mini'], key: '' }
  ],
  active: { provider: 'deepseek', model: 'deepseek-chat' }
};
function cors(origin, env) {
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const ok = origin && allowed.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin : (allowed[0] || '*'),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}
function json(body, status, origin, env) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(origin, env) } });
}
function auth(request, env) {
  if (!env.STUDIO_ADMIN_KEY) return false;
  const h = request.headers.get('Authorization') || '';
  return h === 'Bearer ' + env.STUDIO_ADMIN_KEY;
}
function safeConfig(cfg) {
  return {
    providers: (cfg.providers || []).map(p => ({ id: p.id, name: p.name, base: p.base, models: p.models || [], hasKey: !!p.key, keyHint: p.key ? '••••' + String(p.key).slice(-4) : '', builtin: ['deepseek', 'kimi', 'custom'].includes(p.id) })),
    active: cfg.active || DEFAULTS.active
  };
}
async function readConfig(env) {
  const raw = await env.STUDIO_AI_CONFIG.get('config');
  if (!raw) return JSON.parse(JSON.stringify(DEFAULTS));
  try { return Object.assign(JSON.parse(JSON.stringify(DEFAULTS)), JSON.parse(raw)); } catch { return JSON.parse(JSON.stringify(DEFAULTS)); }
}
async function providerRequest(provider, path, body, env) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Number(env.MODEL_TIMEOUT_MS || 60000));
  try {
    const res = await fetch(provider.base.replace(/\/$/, '') + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + provider.key },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
    return { res, data };
  } finally { clearTimeout(timer); }
}
export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin, env) });
    const url = new URL(request.url);
    if (url.pathname === '/health') return json({ ok: true, service: 'studio-ai' }, 200, origin, env);
    if (!auth(request, env)) return json({ ok: false, error: 'unauthorized' }, 401, origin, env);

    if (request.method === 'GET' && url.pathname === '/config') {
      return json({ ok: true, config: safeConfig(await readConfig(env)) }, 200, origin, env);
    }
    if (request.method === 'POST' && url.pathname === '/config') {
      let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
      const current = await readConfig(env);
      const incoming = Array.isArray(body.providers) ? body.providers : [];
      const merged = incoming.map(p => {
        const old = (current.providers || []).find(x => x.id === p.id) || {};
        let key = old.key || '';
        if (typeof p.key === 'string') key = p.key === '__DELETE__' ? '' : (p.key.trim() ? p.key.trim() : key);
        return { id: String(p.id || '').slice(0, 40), name: String(p.name || p.id || '').slice(0, 80), base: String(p.base || '').slice(0, 300), models: (Array.isArray(p.models) ? p.models : []).map(m => String(m).slice(0, 120)).slice(0, 30), key };
      }).filter(p => p.id && p.base);
      const cfg = { providers: merged, active: body.active || current.active || DEFAULTS.active };
      await env.STUDIO_AI_CONFIG.put('config', JSON.stringify(cfg));
      return json({ ok: true, config: safeConfig(cfg) }, 200, origin, env);
    }

    if (request.method === 'POST' && url.pathname === '/test') {
      let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
      const cfg = await readConfig(env);
      const p = (cfg.providers || []).find(x => x.id === body.provider);
      if (!p) return json({ ok: false, error: 'provider_not_found' }, 404, origin, env);
      if (!p.key) return json({ ok: false, error: 'missing_key' }, 400, origin, env);
      const started = Date.now();
      try {
        const { res, data } = await providerRequest(p, '/chat/completions', { model: body.model || (p.models || [])[0], messages: [{ role: 'user', content: '只回复 OK' }], max_tokens: 8, stream: false }, env);
        if (!res.ok) return json({ ok: false, status: res.status, error: (data && data.error && (data.error.message || data.error)) || 'provider_error' }, 200, origin, env);
        return json({ ok: true, latency: Date.now() - started, model: body.model || (p.models || [])[0], sample: data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content || '' }, 200, origin, env);
      } catch (e) { return json({ ok: false, error: e.name === 'AbortError' ? 'timeout' : String(e.message || e) }, 200, origin, env); }
    }

    if (request.method === 'POST' && url.pathname === '/chat') {
      let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
      const cfg = await readConfig(env);
      const p = (cfg.providers || []).find(x => x.id === body.provider);
      if (!p) return json({ ok: false, error: 'provider_not_found' }, 404, origin, env);
      if (!p.key) return json({ ok: false, error: 'missing_key' }, 400, origin, env);
      const model = body.model || (p.models || [])[0];
      if (!model) return json({ ok: false, error: 'missing_model' }, 400, origin, env);
      try {
        const { res, data } = await providerRequest(p, '/chat/completions', { model, messages: body.messages || [], temperature: body.temperature ?? 0.7, stream: false }, env);
        if (!res.ok) return json({ ok: false, status: res.status, error: (data && data.error && (data.error.message || data.error)) || 'provider_error' }, 200, origin, env);
        return json({ ok: true, provider: p.id, model, content: data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content || '', usage: data && data.usage || null }, 200, origin, env);
      } catch (e) { return json({ ok: false, error: e.name === 'AbortError' ? 'timeout' : String(e.message || e) }, 200, origin, env); }
    }
    return json({ ok: false, error: 'not_found' }, 404, origin, env);
  }
};
