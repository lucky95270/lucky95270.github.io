// Studio AI 私有模型配置与对话代理
// AppKey 仅保存在 Cloudflare 私有 KV，不进入公开仓库；默认不返回给浏览器。
const TEST_PROMPT = '你是什么厂商的大模型？具体型号和版本是什么？回答必须简短精准，只回复一句话，格式：我是「厂商」的「模型名 版本」。';
const KNOWN_VENDORS = [
  ['DeepSeek', /deepseek|深度求索/i], ['OpenAI', /openai|open ai|gpt-|chatgpt/i], ['Kimi / Moonshot', /kimi|moonshot|月之暗面/i],
  ['Anthropic', /anthropic|claude/i], ['Google', /google|gemini|bard/i], ['阿里云', /通义|qwen|aliyun|阿里/i],
  ['百度', /文心|ernie|baidu|百度/i], ['智谱', /智谱|glm|chatglm/i], ['腾讯', /混元|hunyuan|腾讯/i],
  ['字节跳动', /豆包|doubao|字节/i], ['xAI', /grok|xai/i], ['Mistral', /mistral/i], ['Meta', /llama|meta/i]
];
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
async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function isOwnerToken(token, env) {
  if (!token || !/^(gh[pousr]_|github_pat_)/i.test(token)) return false;
  const key = 'ghtoken:' + await sha256(token);
  const cached = await env.STUDIO_AI_CONFIG.get(key);
  if (cached === '1') return true;
  const res = await fetch('https://api.github.com/user', {
    headers: { Authorization: 'Bearer ' + token, 'User-Agent': 'studio-ai', Accept: 'application/vnd.github+json' }
  });
  if (!res.ok) return false;
  const user = await res.json();
  const ok = user.login === (env.OWNER_LOGIN || 'lucky95270');
  if (ok) await env.STUDIO_AI_CONFIG.put(key, '1', { expirationTtl: 600 });
  return ok;
}
async function auth(request, env) {
  const h = request.headers.get('Authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!token) return false;
  if (env.STUDIO_ADMIN_KEY && token === env.STUDIO_ADMIN_KEY) return true;
  return isOwnerToken(token, env);
}
function safeConfig(cfg) {
  return {
    models: (cfg.models || []).map(m => ({
      id: m.id, vendor: m.vendor, model: m.model, base: m.base,
      hasKey: !!m.key, keyHint: m.key ? '••••' + String(m.key).slice(-4) : '',
      lastTest: m.lastTest || null, createdAt: m.createdAt || null, updatedAt: m.updatedAt || null
    })),
    activeId: cfg.activeId || ''
  };
}
function migrate(raw) {
  if (raw && Array.isArray(raw.models)) return raw;
  const models = [];
  if (raw && Array.isArray(raw.providers)) {
    for (const p of raw.providers) {
      for (const model of (p.models || [])) {
        models.push({ id: (p.id + '-' + String(model).replace(/[^a-z0-9_-]/gi, '-')).slice(0, 80), vendor: p.name || p.id, model, base: p.base, key: p.key || '', createdAt: new Date().toISOString() });
      }
    }
  }
  return { models, activeId: models[0] ? models[0].id : '' };
}
async function readConfig(env) {
  const raw = await env.STUDIO_AI_CONFIG.get('config');
  if (!raw) return { models: [], activeId: '' };
  try { return migrate(JSON.parse(raw)); } catch { return { models: [], activeId: '' }; }
}
function detectVendor(sample) {
  for (const [name, re] of KNOWN_VENDORS) if (re.test(sample)) return name;
  return '';
}
function detectModel(sample, fallback) {
  const quoted = [];
  const qre = /[「"“']([^」"”']+)[」"”']/g;
  let qm;
  while ((qm = qre.exec(sample))) if (qm[1] && quoted.indexOf(qm[1].trim()) < 0) quoted.push(qm[1].trim());
  if (quoted.length >= 2) return quoted[1].slice(0, 80);
  const modelRe = /(?:gpt|deepseek|kimi|moonshot|claude|gemini|qwen|glm|llama|mistral|grok|ernie|hunyuan|doubao|chatgpt)/i;
  const found = quoted.find(q => modelRe.test(q));
  if (found) return found.slice(0, 80);
  const patterns = [
    /[「"“']([^」"”']*(?:gpt|deepseek|kimi|claude|gemini|qwen|glm|llama|mistral|grok|ernie|hunyuan|doubao|chatgpt)[^」"”']*)[」"”']/i,
    /(?:model|模型)[:：]\s*([A-Za-z0-9][A-Za-z0-9._ -]{1,60})/i
  ];
  for (const re of patterns) {
    const m = sample.match(re);
    if (m && m[1]) return m[1].trim().slice(0, 80);
  }
  return fallback ? String(fallback).slice(0, 80) : '';
}
function detectVersion(sample) {
  const m = sample.match(/(?:v|version|版本)\s*([0-9]+(?:\.[0-9A-Za-z-]+){0,4})/i) || sample.match(/\b([0-9]+\.[0-9]+(?:\.[0-9]+)?(?:[-.][A-Za-z0-9]+)?)\b/);
  return m ? m[1] : '';
}
async function callProvider(entry, messages, env, extra) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Number(env.MODEL_TIMEOUT_MS || 60000));
  try {
    const res = await fetch(entry.base.replace(/\/$/, '') + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + entry.key },
      body: JSON.stringify(Object.assign({ model: entry.model, messages, stream: false }, extra || {})),
      signal: ctrl.signal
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
    if (!(await auth(request, env))) return json({ ok: false, error: 'unauthorized' }, 401, origin, env);

    if (request.method === 'GET' && url.pathname === '/config') {
      return json({ ok: true, config: safeConfig(await readConfig(env)) }, 200, origin, env);
    }
    if (request.method === 'GET' && url.pathname === '/key') {
      const cfg = await readConfig(env);
      const m = (cfg.models || []).find(x => x.id === url.searchParams.get('id'));
      if (!m || !m.key) return json({ ok: false, error: 'missing_key' }, 404, origin, env);
      return json({ ok: true, key: m.key }, 200, origin, env);
    }
    if (request.method === 'POST' && url.pathname === '/config') {
      let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
      const current = await readConfig(env);
      const oldMap = {}; (current.models || []).forEach(m => oldMap[m.id] = m);
      const incoming = Array.isArray(body.models) ? body.models : [];
      const now = new Date().toISOString();
      const models = incoming.map(m => {
        const old = oldMap[m.id] || {};
        let key = old.key || '';
        if (typeof m.key === 'string') key = m.key === '__DELETE__' ? '' : (m.key.trim() ? m.key.trim() : key);
        return { id: String(m.id || old.id || '').slice(0, 80), vendor: String(m.vendor || old.vendor || '').slice(0, 80), model: String(m.model || old.model || '').slice(0, 140), base: String(m.base || old.base || '').slice(0, 300), key, lastTest: m.lastTest || old.lastTest || null, createdAt: old.createdAt || now, updatedAt: now };
      }).filter(m => m.id && m.vendor && m.model && m.base);
      const cfg = { models, activeId: body.activeId || current.activeId || (models[0] && models[0].id) || '' };
      await env.STUDIO_AI_CONFIG.put('config', JSON.stringify(cfg));
      return json({ ok: true, config: safeConfig(cfg) }, 200, origin, env);
    }
    if (request.method === 'POST' && url.pathname === '/test') {
      let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
      const cfg = await readConfig(env);
      const m = (cfg.models || []).find(x => x.id === body.id);
      if (!m) return json({ ok: false, error: 'model_not_found' }, 404, origin, env);
      const key = typeof body.key === 'string' && body.key.trim() ? body.key.trim() : m.key;
      if (!key) return json({ ok: false, error: 'missing_key' }, 400, origin, env);
      const started = Date.now();
      try {
        const { res, data } = await callProvider({ base: m.base, model: m.model, key }, [{ role: 'user', content: TEST_PROMPT }], env, { max_tokens: 200, temperature: 0 });
        if (!res.ok) return json({ ok: false, status: res.status, error: (data && data.error && (data.error.message || data.error)) || 'provider_error' }, 200, origin, env);
        const sample = (data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
        const vendor = detectVendor(sample), modelName = detectModel(sample, ''), version = detectVersion(sample);
        return json({ ok: true, latency: Date.now() - started, sample, detected: { vendor, model: modelName, version, complete: !!(vendor && modelName) }, configured: { vendor: m.vendor, model: m.model } }, 200, origin, env);
      } catch (e) { return json({ ok: false, error: e.name === 'AbortError' ? 'timeout' : String(e.message || e) }, 200, origin, env); }
    }
    if (request.method === 'POST' && url.pathname === '/chat') {
      let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
      const cfg = await readConfig(env);
      const m = (cfg.models || []).find(x => x.id === body.modelId);
      if (!m) return json({ ok: false, error: 'model_not_found' }, 404, origin, env);
      if (!m.key) return json({ ok: false, error: 'missing_key' }, 400, origin, env);
      if (body.stream) {
        const ctrl = new AbortController();
        const onAbort = () => ctrl.abort();
        request.signal.addEventListener('abort', onAbort);
        const timer = setTimeout(() => ctrl.abort(), Math.max(30000, Number(env.MODEL_TIMEOUT_MS || 60000) * 2));
        try {
          const upstream = await fetch(m.base.replace(/\/$/, '') + '/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + m.key },
            body: JSON.stringify({ model: m.model, messages: body.messages || [], stream: true, temperature: body.temperature ?? 0.7 }),
            signal: ctrl.signal
          });
          if (!upstream.ok) {
            clearTimeout(timer); request.signal.removeEventListener('abort', onAbort);
            const text = await upstream.text();
            let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
            return json({ ok: false, status: upstream.status, error: (data && data.error && (data.error.message || data.error)) || 'provider_error' }, 200, origin, env);
          }
          return new Response(upstream.body, {
            status: 200,
            headers: {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache, no-transform',
              ...cors(origin, env)
            }
          });
        } catch (e) {
          clearTimeout(timer); request.signal.removeEventListener('abort', onAbort);
          return json({ ok: false, error: e.name === 'AbortError' ? 'timeout' : String(e.message || e) }, 200, origin, env);
        }
      }
      try {
        const { res, data } = await callProvider(m, body.messages || [], env, { temperature: body.temperature ?? 0.7 });
        if (!res.ok) return json({ ok: false, status: res.status, error: (data && data.error && (data.error.message || data.error)) || 'provider_error' }, 200, origin, env);
        return json({ ok: true, modelId: m.id, vendor: m.vendor, model: m.model, content: data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content || '', usage: data && data.usage || null }, 200, origin, env);
      } catch (e) { return json({ ok: false, error: e.name === 'AbortError' ? 'timeout' : String(e.message || e) }, 200, origin, env); }
    }
    return json({ ok: false, error: 'not_found' }, 404, origin, env);
  }
};
