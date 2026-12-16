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
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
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
const PROTOCOLS = ['chat', 'responses', 'anthropic', 'gemini'];
const REASONING_VALUES = ['auto', 'low', 'medium', 'high'];
const PROTOCOL_LABELS = { chat: 'Chat Completions', responses: 'Responses', anthropic: 'Messages', gemini: 'Gemini' };

function normalizeProtocol(v) { return PROTOCOLS.includes(v) ? v : 'chat'; }
function normalizeReasoning(v) { return REASONING_VALUES.includes(v) ? v : 'auto'; }
function normalizeRequestBody(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'object') { try { return JSON.stringify(v); } catch { return ''; } }
  return String(v).trim().slice(0, 8000);
}
function validateRequestBody(v) {
  if (v === undefined || v === null || v === '') return '';
  let o;
  try { o = typeof v === 'string' ? JSON.parse(v) : v; } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  return JSON.stringify(o);
}
function cleanHeaderObject(v) {
  const out = {};
  if (!v) return out;
  let o = v;
  if (typeof v === 'string') { try { o = JSON.parse(v); } catch { return out; } }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
  for (const k of Object.keys(o)) {
    const name = String(k).trim();
    if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/.test(name)) continue;
    if (/^(host|content-length|transfer-encoding|connection|upgrade|accept-encoding)$/i.test(name)) continue;
    const val = String(o[k] == null ? '' : o[k]).replace(/[\r\n]/g, ' ').slice(0, 4000);
    if (val) out[name] = val;
  }
  return out;
}
function cleanQueryObject(v) {
  const out = {};
  if (!v) return out;
  let o = v;
  if (typeof v === 'string') { try { o = JSON.parse(v); } catch { return out; } }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
  for (const k of Object.keys(o)) {
    const name = String(k).trim();
    if (!name || name.length > 80) continue;
    const val = String(o[k] == null ? '' : o[k]).slice(0, 2000);
    if (val !== '') out[name] = val;
  }
  return out;
}
function mergeBodies(providerBody, modelBody) {
  const a = parseRequestBody(providerBody), b = parseRequestBody(modelBody);
  if (!Object.keys(a).length && !Object.keys(b).length) return '';
  return JSON.stringify(deepMerge(a, b));
}
function normalizeProvider(p) {
  p = p && typeof p === 'object' ? p : {};
  const key = typeof p.key === 'string' ? p.key : '';
  return {
    id: String(p.id || '').slice(0, 80),
    name: String(p.name || '').slice(0, 80),
    baseUrl: String(p.baseUrl || p.base || p.base_url || '').trim().slice(0, 300),
    protocol: normalizeProtocol(p.protocol || p.wire_api),
    key,
    headers: cleanHeaderObject(p.headers !== undefined ? p.headers : p.http_headers),
    query: cleanQueryObject(p.query !== undefined ? p.query : p.query_params),
    requestBody: normalizeRequestBody(p.requestBody),
    enabled: p.enabled !== false,
    createdAt: p.createdAt || null, updatedAt: p.updatedAt || null
  };
}
function normalizeModel(m) {
  return {
    id: String(m.id || ''), providerId: String(m.providerId || ''), vendor: String(m.vendor || ''),
    model: String(m.model || ''), base: String(m.base || ''),
    key: typeof m.key === 'string' ? m.key : '',
    protocol: normalizeProtocol(m.protocol), relay: String(m.relay || ''), reasoning: normalizeReasoning(m.reasoning),
    requestBody: normalizeRequestBody(m.requestBody),
    lastTest: m.lastTest || null, createdAt: m.createdAt || null, updatedAt: m.updatedAt || null
  };
}
function resolveModel(cfg, m) {
  if (!m || !m.providerId) return m;
  const p = (cfg.providers || []).find(x => x.id === m.providerId);
  if (!p) return m;
  return Object.assign({}, m, {
    vendor: p.name || m.vendor, relay: p.name || m.relay,
    base: p.baseUrl || m.base, protocol: p.protocol || 'chat',
    key: p.key || '', headers: p.headers || {}, query: p.query || {},
    disabled: p.enabled === false,
    requestBody: mergeBodies(p.requestBody, m.requestBody)
  });
}
function safeConfig(cfg) {
  const models = (cfg.models || []).map(m => {
    const r = resolveModel(cfg, m);
    const key = r.key || '';
    return {
      id: r.id, providerId: r.providerId || '', vendor: r.vendor, model: r.model, base: r.base,
      protocol: normalizeProtocol(r.protocol), relay: r.relay || '',
      reasoning: normalizeReasoning(r.reasoning), requestBody: r.requestBody || '',
      hasKey: !!key, keyHint: key ? '••••' + String(key).slice(-4) : '',
      disabled: !!(r.providerId && r.disabled), lastTest: r.lastTest || null, createdAt: r.createdAt || null, updatedAt: r.updatedAt || null
    };
  });
  const providers = (cfg.providers || []).map(p => ({
    id: p.id, name: p.name, baseUrl: p.baseUrl, protocol: normalizeProtocol(p.protocol),
    hasKey: !!p.key, keyHint: p.key ? '••••' + String(p.key).slice(-4) : '',
    headers: p.headers || {}, query: p.query || {}, requestBody: p.requestBody || '',
    enabled: p.enabled !== false,
    modelCount: models.filter(m => m.providerId === p.id).length,
    createdAt: p.createdAt || null, updatedAt: p.updatedAt || null
  }));
  return { providers, models, activeId: cfg.activeId || '' };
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
  if (!raw) return { providers: [], models: [], activeId: '' };
  try {
    const parsed = migrate(JSON.parse(raw));
    return {
      providers: (parsed.providers || []).map(normalizeProvider).filter(p => p.id),
      models: (parsed.models || []).map(normalizeModel).filter(m => m.id),
      activeId: parsed.activeId || ''
    };
  } catch { return { providers: [], models: [], activeId: '' }; }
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

/* ---------------- multi-protocol providers ---------------- */
function apiBase(base) {
  let b = String(base || '').trim().replace(/\/+$/, '');
  // 兼容把完整接口地址当 Base URL：只保留 API 根路径
  b = b.replace(/\/(chat\/completions|responses|messages|models\/[^/]+(?::(?:streamGenerateContent|generateContent))?)$/i, '');
  return b;
}
function applyProviderHeaders(headers, entry) {
  const extra = entry && entry.headers && typeof entry.headers === 'object' ? entry.headers : {};
  for (const k of Object.keys(extra)) {
    const name = String(k).trim();
    if (!name || !/^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/.test(name)) continue;
    if (/^(host|content-length|transfer-encoding|connection|upgrade|accept-encoding)$/i.test(name)) continue;
    headers[name] = String(extra[k] == null ? '' : extra[k]).replace(/[\r\n]/g, ' ');
  }
  return headers;
}
function appendProviderQuery(url, entry) {
  const q = entry && entry.query && typeof entry.query === 'object' ? entry.query : {};
  const keys = Object.keys(q);
  if (!keys.length) return url;
  try {
    const u = new URL(url);
    for (const k of keys) { if (k && q[k] !== undefined && q[k] !== null && String(q[k]) !== '') u.searchParams.set(k, String(q[k])); }
    return u.toString();
  } catch { return url; }
}
function cleanMessages(messages) {
  return (Array.isArray(messages) ? messages : [])
    .filter(m => m && typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant' || m.role === 'system'))
    .map(m => ({ role: m.role, content: m.content }));
}
function mergeSameRole(messages) {
  const out = [];
  for (const m of messages) {
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    if (out.length && out[out.length - 1].role === role) out[out.length - 1].content += '\n\n' + m.content;
    else out.push({ role, content: m.content });
  }
  return out;
}
function providerHeaders(protocol, key) {
  const h = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (protocol === 'anthropic') {
    h['anthropic-version'] = '2023-06-01';
    if (key) { h['x-api-key'] = key; h['Authorization'] = 'Bearer ' + key; }
  } else if (protocol === 'gemini') {
    if (key) { h['x-goog-api-key'] = key; h['Authorization'] = 'Bearer ' + key; }
  } else if (key) {
    h['Authorization'] = 'Bearer ' + key;
  }
  return h;
}
function deepMerge(a, b) {
  const out = Object.assign({}, a || {});
  Object.keys(b || {}).forEach(k => {
    const v = b[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) out[k] = deepMerge(out[k], v);
    else out[k] = v;
  });
  return out;
}
function parseRequestBody(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try { const o = JSON.parse(String(raw)); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; }
}
function reasoningBudget(effort) { return effort === 'low' ? 1024 : (effort === 'medium' ? 4096 : (effort === 'high' ? 8192 : 0)); }
function buildProviderRequest(entry, messages, opts) {
  opts = opts || {};
  const protocol = normalizeProtocol(entry.protocol);
  const base = apiBase(entry.base);
  const msgs = cleanMessages(messages);
  const stream = !!opts.stream;
  const effort = normalizeReasoning(opts.reasoning !== undefined ? opts.reasoning : entry.reasoning);
  const custom = parseRequestBody(entry.requestBody);
  const model = String(entry.model || '').replace(/^models\//, '');
  let url, payload, headers = applyProviderHeaders(providerHeaders(protocol, entry.key), entry);
  const system = msgs.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const dialog = mergeSameRole(msgs.filter(m => m.role !== 'system'));
  if (protocol === 'responses') {
    url = base + '/responses';
    payload = { model, input: dialog.map(m => ({ role: m.role, content: m.content })), stream };
    if (system) payload.instructions = system;
    if (effort !== 'auto') payload.reasoning = { effort };
    if (opts.temperature !== undefined) payload.temperature = opts.temperature;
  } else if (protocol === 'anthropic') {
    url = base + '/messages';
    payload = {
      model,
      max_tokens: Number(opts.max_tokens) || 4096,
      messages: dialog.map(m => ({ role: m.role, content: [{ type: 'text', text: m.content }] })),
      stream
    };
    if (system) payload.system = system;
    if (opts.temperature !== undefined) payload.temperature = opts.temperature;
    if (effort !== 'auto') {
      const budget = reasoningBudget(effort);
      payload.thinking = { type: 'enabled', budget_tokens: budget };
      if (payload.max_tokens < budget + 1024) payload.max_tokens = budget + 1024;
    }
  } else if (protocol === 'gemini') {
    url = base + '/models/' + encodeURIComponent(model) + (stream ? ':streamGenerateContent?alt=sse' : ':generateContent');
    payload = { contents: dialog.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ type: 'text', text: m.content }] })) };
    if (system) payload.systemInstruction = { parts: [{ type: 'text', text: system }] };
    if (effort !== 'auto' || opts.temperature !== undefined) {
      payload.generationConfig = {};
      if (effort !== 'auto') payload.generationConfig.thinkingConfig = { thinkingBudget: reasoningBudget(effort) };
      if (opts.temperature !== undefined) payload.generationConfig.temperature = opts.temperature;
    }
  } else {
    url = base + '/chat/completions';
    payload = { model, messages: msgs, stream };
    if (opts.temperature !== undefined) payload.temperature = opts.temperature;
    if (effort !== 'auto') payload.reasoning_effort = effort;
  }
  payload = deepMerge(payload, custom);
  if (protocol !== 'gemini') payload.model = model;
  if (protocol === 'anthropic' && !payload.max_tokens) payload.max_tokens = 4096;
  url = appendProviderQuery(url, entry);
  return { protocol, url, headers, payload };
}
function providerError(data, text) {
  if (data) {
    if (data.error) return typeof data.error === 'string' ? data.error : (data.error.message || JSON.stringify(data.error));
    if (data.message) return String(data.message);
    if (data.raw) return String(data.raw).slice(0, 500);
  }
  return String(text || 'provider_error').slice(0, 500);
}
function extractProviderText(protocol, data, text) {
  if (!data) return String(text || '');
  if (protocol === 'responses') {
    if (typeof data.output_text === 'string') return data.output_text;
    const out = [];
    (Array.isArray(data.output) ? data.output : []).forEach(item => {
      (Array.isArray(item.content) ? item.content : []).forEach(part => {
        if (part && (part.type === 'output_text' || part.type === 'text') && typeof part.text === 'string') out.push(part.text);
      });
    });
    if (out.length) return out.join('');
    if (data.choices) return extractProviderText('chat', data, text);
  }
  if (protocol === 'anthropic') {
    if (Array.isArray(data.content)) return data.content.map(p => (p && typeof p.text === 'string') ? p.text : '').join('');
    if (data.completion) return String(data.completion);
  }
  if (protocol === 'gemini') {
    const cand = data.candidates && data.candidates[0];
    if (cand && cand.content && Array.isArray(cand.content.parts)) return cand.content.parts.map(p => (p && typeof p.text === 'string') ? p.text : '').join('');
    if (typeof data.text === 'string') return data.text;
  }
  const choice = data.choices && data.choices[0];
  if (choice) {
    if (choice.message && choice.message.content !== undefined) {
      if (typeof choice.message.content === 'string') return choice.message.content;
      if (Array.isArray(choice.message.content)) return choice.message.content.map(p => (p && (p.text || p.content)) || '').join('');
    }
    if (typeof choice.text === 'string') return choice.text;
  }
  if (typeof data.raw === 'string') return data.raw;
  return '';
}
async function callProviderText(entry, messages, env, opts) {
  const req = buildProviderRequest(entry, messages, opts || {});
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Number(env.MODEL_TIMEOUT_MS || 60000));
  try {
    const res = await fetch(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.payload), signal: ctrl.signal });
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
    return { res, data, text, protocol: req.protocol, request: req };
  } finally { clearTimeout(timer); }
}
// 兼容旧调用（仅测试/内部）
async function callProvider(entry, messages, env, extra) {
  const protocol = normalizeProtocol(entry.protocol);
  const opts = Object.assign({}, extra || {});
  if (protocol === 'chat') opts.temperature = opts.temperature === undefined ? 0.7 : opts.temperature;
  return callProviderText(entry, messages, env, opts);
}
function normalizeSseData(protocol, jd, eventType) {
  if (!jd || typeof jd !== 'object') return '';
  if (jd.error) return 'ERR:' + providerError(jd, '');
  const type = jd.type || eventType || '';
  if (protocol === 'responses') {
    if (type === 'response.output_text.delta') return typeof jd.delta === 'string' ? jd.delta : '';
    if (type === 'response.output_text.done') return '';
    if (type === 'response.failed' || type === 'error') return 'ERR:' + providerError(jd.error || jd.response || jd, '');
    if (jd.choices && jd.choices[0] && jd.choices[0].delta) return jd.choices[0].delta.content || '';
    return '';
  }
  if (protocol === 'anthropic') {
    if (type === 'content_block_delta') return jd.delta && jd.delta.text ? jd.delta.text : '';
    if (type === 'message_start' || type === 'message_stop' || type === 'message_delta') return '';
    if (type === 'error') return 'ERR:' + providerError(jd.error || jd, '');
    return '';
  }
  if (protocol === 'gemini') {
    if (jd.promptFeedback && jd.promptFeedback.blockReason) return 'ERR:blocked: ' + jd.promptFeedback.blockReason;
    const cand = jd.candidates && jd.candidates[0];
    if (!cand) return '';
    const parts = cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
    return parts.map(p => (p && typeof p.text === 'string') ? p.text : '').join('');
  }
  const delta = jd.choices && jd.choices[0] && jd.choices[0].delta;
  if (delta) {
    if (typeof delta.content === 'string') return delta.content;
    if (Array.isArray(delta.content)) return delta.content.map(p => (p && p.text) || '').join('');
  }
  return '';
}
function sseFrame(piece) { return 'data: ' + JSON.stringify({ choices: [{ delta: { content: piece } }] }) + '\n\n'; }
function sseErrorFrame(msg) { return 'data: ' + JSON.stringify({ error: String(msg || 'provider_error') }) + '\n\n'; }
function normalizeSseBlock(block, protocol) {
  const lines = String(block || '').split('\n');
  let eventType = '';
  const dataLines = [];
  for (const line of lines) {
    if (line.indexOf('event:') === 0) eventType = line.slice(6).trim();
    else if (line.indexOf('data:') === 0) dataLines.push(line.slice(5).replace(/^ /, ''));
  }
  if (!dataLines.length) return '';
  const raw = dataLines.join('\n').trim();
  if (!raw || raw === '[DONE]') return '';
  let jd; try { jd = JSON.parse(raw); } catch { return ''; }
  const piece = normalizeSseData(protocol, jd, eventType);
  if (piece.indexOf('ERR:') === 0) return sseErrorFrame(piece.slice(4));
  if (!piece) return '';
  return sseFrame(piece);
}
function createNormalizedSSEStream(upstream, protocol) {
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = '';
  let finished = false;
  return new ReadableStream({
    async pull(controller) {
      try {
        while (true) {
          if (finished) {
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            try { controller.close(); } catch (e) {}
            return;
          }
          const { done, value } = await reader.read();
          if (done) {
            finished = true;
            if (buffer.trim()) {
              const out = normalizeSseBlock(buffer, protocol);
              if (out) controller.enqueue(encoder.encode(out));
            }
            continue;
          }
          buffer += decoder.decode(value, { stream: true });
          buffer = buffer.replace(/\r\n/g, '\n');
          let idx;
          let emitted = false;
          while ((idx = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            const out = normalizeSseBlock(block, protocol);
            if (out) { controller.enqueue(encoder.encode(out)); emitted = true; }
          }
          if (emitted) return;
        }
      } catch (e) {
        try {
          controller.enqueue(encoder.encode(sseErrorFrame(e && e.message ? e.message : e)));
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        } catch (err) {}
      }
    },
    cancel() { try { reader.cancel(); } catch (e) {} }
  });
}
async function fetchProviderModels(entry, env) {
  const protocol = normalizeProtocol(entry.protocol);
  const base = apiBase(entry.base);
  if (!base) return { ok: false, error: 'missing_base' };
  const headers = applyProviderHeaders(providerHeaders(protocol, entry.key), entry);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Number(env.MODEL_TIMEOUT_MS || 30000));
  try {
    const res = await fetch(appendProviderQuery(base + '/models', entry), { method: 'GET', headers, signal: ctrl.signal });
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
    if (!res.ok) return { ok: false, status: res.status, error: providerError(data, text), protocol };
    let list = [];
    if (protocol === 'gemini') {
      list = (data.models || data.data || []).map(m => {
        let id = String(m && (m.name || m.id) || '');
        if (id.indexOf('models/') === 0) id = id.slice(7);
        const methods = m && m.supportedGenerationMethods;
        return { id, label: String((m && (m.displayName || m.display_name)) || id), methods: methods || null };
      }).filter(m => m.id && (!m.methods || m.methods.indexOf('generateContent') >= 0));
    } else {
      const arr = Array.isArray(data.data) ? data.data : (Array.isArray(data.models) ? data.models : []);
      list = arr.map(m => {
        if (typeof m === 'string') return { id: m, label: m };
        const id = String(m && (m.id || m.name || m.model) || '');
        return { id, label: String((m && (m.display_name || m.displayName || m.name || m.id)) || id) };
      }).filter(m => m.id);
    }
    const seen = new Set();
    list = list.filter(m => { if (seen.has(m.id)) return false; seen.add(m.id); return true; });
    list.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    return { ok: true, protocol, models: list.slice(0, 2000) };
  } catch (e) {
    return { ok: false, error: e && e.name === 'AbortError' ? 'timeout' : String(e && e.message ? e.message : e), protocol };
  } finally { clearTimeout(timer); }
}

// ---------- sync room helpers ----------
function emptyRoom() {
  return { rev: 0, sessions: [], dirs: [], categories: [], trash: [], tombstones: [], trashTombstones: [], leases: {}, updatedAt: Date.now() };
}
function roomTicket(env, login) {
  const ticket = 't_' + [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
  return env.STUDIO_AI_CONFIG.put('ticket:' + ticket, JSON.stringify({ login, exp: Date.now() + 120000 }), { expirationTtl: 180 }).then(() => ticket);
}
async function roomTicketLogin(env, ticket) {
  if (!ticket || !/^t_[a-f0-9]{48}$/.test(ticket)) return '';
  const raw = await env.STUDIO_AI_CONFIG.get('ticket:' + ticket);
  if (!raw) return '';
  await env.STUDIO_AI_CONFIG.delete('ticket:' + ticket);
  try { const t = JSON.parse(raw); return t.exp > Date.now() ? t.login : ''; } catch { return ''; }
}
function ghHeaders(token) {
  return { Authorization: 'Bearer ' + token, 'User-Agent': 'studio-ai', Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' };
}
async function ghApi(token, path, opts) {
  const res = await fetch('https://api.github.com' + path, Object.assign({ headers: ghHeaders(token) }, opts || {}));
  const text = await res.text();
  let data; try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  return { res, data };
}
function repoConfig(env) {
  return env.STUDIO_AI_CONFIG.get('privateRepos', { type: 'json' }).then(v => Array.isArray(v) ? v : [{ name: 'studio-private-data', description: 'Studio AI 私人聊天数据仓库（仅本人可见）', primary: true, createdAt: new Date().toISOString() }]);
}
async function saveRepoConfig(env, list) { await env.STUDIO_AI_CONFIG.put('privateRepos', JSON.stringify(list)); }
async function ensurePrivateRepo(token, owner, item) {
  const repo = item.name.replace(/^[^/]+\//, '');
  const r = await ghApi(token, '/repos/' + owner + '/' + repo);
  if (r.res.ok) return r.data;
  if (r.res.status !== 404) throw new Error(r.data.message || ('GitHub ' + r.res.status));
  const c = await ghApi(token, '/user/repos', { method: 'POST', body: JSON.stringify({ name: repo, private: true, description: item.description || 'Studio AI 私人聊天数据', auto_init: true }) });
  if (!c.res.ok) throw new Error(c.data.message || ('GitHub ' + c.res.status));
  return c.data;
}
function b64encode(str) { const bytes = new TextEncoder().encode(str); let bin = ''; for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]); return btoa(bin); }
function b64decode(str) { const bin = atob(str.replace(/\s+/g, '')); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new TextDecoder().decode(bytes); }


// ---------- per-session private repo layout ----------
const REPO_LAYOUT = 'chats/<目录路径>/<会话ID>.json';
function safeRepoName(name, fallback) {
  const s = String(name == null ? '' : name).replace(/[\u0000-\u001f]/g, '').replace(/[\\/:*?"<>|#%{}^~\[\]]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 48).replace(/^\.+$/, '');
  return s || fallback || '未命名';
}
function buildDirPathMap(dirs) {
  const list = Array.isArray(dirs) ? dirs : [];
  const byParent = new Map();
  list.forEach(d => {
    if (!d || !d.id) return;
    const key = String(d.parentId || '');
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(d);
  });
  const paths = {};
  const visited = new Set();
  function walk(parent, prefix) {
    const arr = byParent.get(parent) || [];
    const used = new Set();
    arr.forEach(d => {
      if (visited.has(d.id)) return;
      visited.add(d.id);
      const base = safeRepoName(d.name, '目录');
      let seg = base, n = 2;
      while (used.has(seg)) { seg = base + '-' + String(d.id).slice(-4) + (n > 2 ? '-' + n : ''); n++; }
      used.add(seg);
      const path = prefix ? (prefix + '/' + seg) : seg;
      paths[d.id] = path;
      walk(d.id, path);
    });
  }
  walk('', '');
  return paths;
}
function repoSessionPath(dirPath, sessionId) {
  const id = safeRepoName(sessionId, 'session');
  return dirPath ? ('chats/' + dirPath + '/' + id + '.json') : ('chats/' + id + '.json');
}
async function textHash(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function readRepoBlob(token, owner, name, sha) {
  const r = await ghApi(token, '/repos/' + owner + '/' + name + '/git/blobs/' + sha);
  if (!r.res.ok) throw new Error(r.data.message || ('GitHub ' + r.res.status));
  return b64decode(r.data.content || '');
}
async function repoTreeInfo(token, owner, name) {
  const repo = await ghApi(token, '/repos/' + owner + '/' + name);
  if (!repo.res.ok) throw new Error(repo.data.message || ('GitHub ' + repo.res.status));
  if (!repo.data.private) throw new Error('repo_not_private');
  const branch = repo.data.default_branch || 'main';
  const ref = await ghApi(token, '/repos/' + owner + '/' + name + '/git/ref/heads/' + encodeURIComponent(branch));
  if (!ref.res.ok) throw new Error(ref.data.message || ('GitHub ' + ref.res.status));
  const commit = await ghApi(token, '/repos/' + owner + '/' + name + '/git/commits/' + ref.data.object.sha);
  if (!commit.res.ok) throw new Error(commit.data.message || ('GitHub ' + commit.res.status));
  const tree = await ghApi(token, '/repos/' + owner + '/' + name + '/git/trees/' + commit.data.tree.sha + '?recursive=1');
  if (!tree.res.ok) throw new Error(tree.data.message || ('GitHub ' + tree.res.status));
  return { repo: repo.data, branch, head: ref.data.object.sha, treeSha: commit.data.tree.sha, entries: tree.data.tree || [] };
}
async function syncRepoFiles(env, token, owner, name, state, force) {
  state = state && typeof state === 'object' ? state : {};
  const sessions = Array.isArray(state.sessions) ? state.sessions.filter(s => s && s.id) : [];
  const dirs = Array.isArray(state.dirs) ? state.dirs.filter(d => d && d.id) : [];
  const categories = Array.isArray(state.categories) ? state.categories.filter(c => c && c.id) : [];
  const trash = Array.isArray(state.trash) ? state.trash.filter(x => x && x.id) : [];
  const tombstones = Array.isArray(state.tombstones) ? state.tombstones : [];
  const info = await repoTreeInfo(token, owner, name);
  const existing = new Map((info.entries || []).filter(x => x.type === 'blob').map(x => [x.path, x.sha]));
  const managedExisting = [...existing.keys()].filter(p => p.startsWith('chats/') || p.startsWith('trash/') || p === 'studio-index.json' || p === 'studio-data.json');
  const existingChats = managedExisting.filter(p => p.startsWith('chats/')).length;
  if (!sessions.length && !trash.length && !tombstones.length && existingChats > 0 && !force) {
    return { refused: true, reason: 'refuse_empty_sync', existingChats };
  }
  const dirPaths = buildDirPathMap(dirs);
  const files = new Map();
  const index = {
    version: 2,
    layout: REPO_LAYOUT,
    updatedAt: new Date().toISOString(),
    dirs: dirs,
    categories: categories,
    dirPaths: dirPaths,
    trashSummary: trash.map(t => ({ id: t.id, type: t.type, deletedAt: t.deletedAt || 0, sessionId: t.sessionId || '' })),
    tombstones: tombstones
  };
  sessions.forEach(s => {
    const dirPath = dirPaths[s.dirId] || '';
    const file = Object.assign({}, s, { directoryPath: dirPath, savedAt: new Date().toISOString() });
    files.set(repoSessionPath(dirPath, s.id), JSON.stringify(file, null, 2));
  });
  trash.forEach(t => {
    const path = (t.type === 'session' ? 'trash/sessions/' : 'trash/messages/') + safeRepoName(t.id, 'trash') + '.json';
    files.set(path, JSON.stringify(t, null, 2));
  });
  const stateHash = await textHash(JSON.stringify({ sessions, dirs, categories, trash, tombstones, layout: 2 }));
  index.stateHash = stateHash;
  files.set('studio-index.json', JSON.stringify(index, null, 2));
  // unchanged shortcut (also preserves deliberate manual deletion of individual session files)
  if (!force && existing.has('studio-index.json') && !existing.has('studio-data.json')) {
    try {
      const oldIndex = JSON.parse(await readRepoBlob(token, owner, name, existing.get('studio-index.json')));
      if (oldIndex && oldIndex.stateHash === stateHash) {
        return { unchanged: true, sessions: sessions.length, files: files.size, existingChats };
      }
    } catch (e) {}
  }
  const treeEntries = [];
  files.forEach((content, path) => treeEntries.push({ path, mode: '100644', type: 'blob', content }));
  managedExisting.forEach(path => { if (!files.has(path)) treeEntries.push({ path, mode: '100644', type: 'blob', sha: null }); });
  if (!treeEntries.length) return { unchanged: true, sessions: sessions.length, files: files.size };
  const treeRes = await ghApi(token, '/repos/' + owner + '/' + name + '/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: info.treeSha, tree: treeEntries }) });
  if (!treeRes.res.ok) throw new Error(treeRes.data.message || ('GitHub tree ' + treeRes.res.status));
  const commitRes = await ghApi(token, '/repos/' + owner + '/' + name + '/git/commits', { method: 'POST', body: JSON.stringify({ message: 'studio: 同步聊天数据（' + sessions.length + ' 个会话 / ' + trash.length + ' 个回收站项）', tree: treeRes.data.sha, parents: [info.head] }) });
  if (!commitRes.res.ok) throw new Error(commitRes.data.message || ('GitHub commit ' + commitRes.res.status));
  const upd = await ghApi(token, '/repos/' + owner + '/' + name + '/git/refs/heads/' + encodeURIComponent(info.branch), { method: 'PATCH', body: JSON.stringify({ sha: commitRes.data.sha, force: false }) });
  if (!upd.res.ok) throw new Error(upd.data.message || ('GitHub ref ' + upd.res.status));
  return { commit: commitRes.data.sha, sessions: sessions.length, files: files.size, trash: trash.length, migrated: existing.has('studio-data.json') };
}
async function readRepoFiles(token, owner, name) {
  const info = await repoTreeInfo(token, owner, name);
  const entries = info.entries || [];
  const byPath = new Map(entries.filter(x => x.type === 'blob').map(x => [x.path, x.sha]));
  let index = null;
  if (byPath.has('studio-index.json')) {
    try { index = JSON.parse(await readRepoBlob(token, owner, name, byPath.get('studio-index.json'))); } catch (e) {}
  }
  if (!index && byPath.has('studio-data.json')) {
    try {
      const old = JSON.parse(await readRepoBlob(token, owner, name, byPath.get('studio-data.json')));
      return old.state || old;
    } catch (e) {}
  }
  const sessions = [];
  for (const [path, sha] of byPath) {
    if (!path.startsWith('chats/') || !path.endsWith('.json')) continue;
    try { const obj = JSON.parse(await readRepoBlob(token, owner, name, sha)); if (obj && obj.id && Array.isArray(obj.messages)) sessions.push(obj); } catch (e) {}
  }
  const trash = [];
  for (const [path, sha] of byPath) {
    if (!path.startsWith('trash/') || !path.endsWith('.json')) continue;
    try { const obj = JSON.parse(await readRepoBlob(token, owner, name, sha)); if (obj && obj.id) trash.push(obj); } catch (e) {}
  }
  return { version: 2, savedAt: index && index.updatedAt, dirs: (index && index.dirs) || [], categories: (index && index.categories) || [], sessions, trash, tombstones: (index && index.tombstones) || [] };
}

export class ChatRoom {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }
  async load() {
    let st = await this.ctx.storage.get('state');
    if (!st || typeof st !== 'object') st = emptyRoom();
    st.sessions = Array.isArray(st.sessions) ? st.sessions : [];
    st.dirs = Array.isArray(st.dirs) ? st.dirs : [];
    st.categories = Array.isArray(st.categories) ? st.categories : [];
    st.trash = Array.isArray(st.trash) ? st.trash : [];
    st.tombstones = Array.isArray(st.tombstones) ? st.tombstones : [];
    st.trashTombstones = Array.isArray(st.trashTombstones) ? st.trashTombstones : [];
    st.leases = st.leases && typeof st.leases === 'object' ? st.leases : {};
    const now = Date.now();
    Object.keys(st.leases).forEach(k => { if (!st.leases[k] || st.leases[k].until < now) delete st.leases[k]; });
    return st;
  }
  async save(st) { st.updatedAt = Date.now(); await this.ctx.storage.put('state', st); }
  broadcast(obj) {
    const data = JSON.stringify(obj);
    this.ctx.getWebSockets().forEach(ws => { try { ws.send(data); } catch (e) {} });
  }
  async handleWs(request) {
    const pair = new WebSocketPair();
    const client = pair[0], server = pair[1];
    this.ctx.acceptWebSocket(server);
    try { server.send(JSON.stringify({ type: 'state', state: await this.load() })); } catch (e) {}
    return new Response(null, { status: 101, webSocket: client });
  }
  async applyOp(op) {
    if (!op || typeof op !== 'object') return null;
    const st = await this.load();
    const now = Date.now();
    if (op.type === 'reset') {
      const fresh = emptyRoom();
      await this.save(fresh);
      this.broadcast({ type: 'state', state: fresh });
      return fresh;
    }
    if (op.type === 'lease') {
      const sid = String(op.sessionId || '');
      if (!sid) return null;
      const cur = st.leases[sid];
      if (op.action === 'release') {
        if (!cur || cur.clientId === op.clientId) delete st.leases[sid];
      } else if (!cur || cur.clientId === op.clientId || cur.until < now) {
        st.leases[sid] = { clientId: String(op.clientId || ''), until: now + 45000, at: now };
      }
      await this.save(st);
      this.broadcast({ type: 'state', state: st });
      return st;
    }
    if (op.type === 'sync') {
      const incoming = op.state && typeof op.state === 'object' ? op.state : {};
      // tombstones
      (incoming.tombstones || []).forEach(id => {
        id = String(id || ''); if (!id) return;
        st.sessions = st.sessions.filter(s => s.id !== id);
        if (!st.tombstones.includes(id)) st.tombstones.push(id);
      });
      (incoming.restored || []).forEach(id => { id = String(id || ''); if (id) st.tombstones = st.tombstones.filter(x => x !== id); });
      // sessions
      const map = new Map(st.sessions.map(s => [s.id, s]));
      (incoming.sessions || []).forEach(s => {
        if (!s || !s.id) return;
        map.set(s.id, mergeSession(map.get(s.id), s));
      });
      st.sessions = Array.from(map.values()).filter(s => !st.tombstones.includes(s.id));
      // dirs/categories/trash: union by id, newer wins
      function mergeList(a, b) {
        const m = new Map((a || []).map(x => [x.id, x]));
        (b || []).forEach(x => { if (!x || !x.id) return; const old = m.get(x.id); if (!old || (x.updatedAt || 0) >= (old.updatedAt || 0)) m.set(x.id, x); });
        return Array.from(m.values());
      }
      st.dirs = mergeList(st.dirs, incoming.dirs);
      st.categories = mergeList(st.categories, incoming.categories);
      st.trashTombstones = Array.from(new Set([].concat(st.trashTombstones || [], incoming.trashTombstones || []).map(String)));
      st.trash = mergeList(st.trash, incoming.trash).filter(x => !st.trashTombstones.includes(String(x.id)));
      // leases preserved
      st.rev = Number(st.rev || 0) + 1;
      await this.save(st);
      this.broadcast({ type: 'state', state: st });
      return st;
    }
    if (op.type === 'restore') {
      const ids = new Set((op.ids || []).map(String));
      st.tombstones = st.tombstones.filter(x => !ids.has(String(x)));
      st.rev = Number(st.rev || 0) + 1;
      await this.save(st);
      this.broadcast({ type: 'state', state: st });
      return st;
    }
    if (op.type === 'purge') {
      // remove trash item permanently (client also does locally)
      const ids = new Set((op.ids || []).map(String));
      st.trash = st.trash.filter(x => !ids.has(String(x.id)));
      st.trashTombstones = Array.from(new Set([].concat(st.trashTombstones || [], Array.from(ids))));
      st.rev = Number(st.rev || 0) + 1;
      await this.save(st);
      this.broadcast({ type: 'state', state: st });
      return st;
    }
    return null;
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/ws' || url.pathname === '/sync/ws') {
      if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return new Response('upgrade required', { status: 426 });
      return this.handleWs(request);
    }
    if (url.pathname === '/state') {
      const st = await this.load();
      return new Response(JSON.stringify({ ok: true, state: st }), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    }
    if (url.pathname === '/lease/check') {
      let body; try { body = await request.json(); } catch { body = {}; }
      const st = await this.load();
      const lease = st.leases[String(body.sessionId || '')];
      const ok = !!(lease && lease.clientId === String(body.clientId || '') && Number(lease.until) > Date.now());
      return new Response(JSON.stringify({ ok, lease: lease || null }), { status: ok ? 200 : 409, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    }
    if (url.pathname === '/op') {
      let body; try { body = await request.json(); } catch { return new Response(JSON.stringify({ ok: false, error: 'invalid_json' }), { status: 400, headers: { 'Content-Type': 'application/json' } }); }
      const st = await this.applyOp(body);
      return new Response(JSON.stringify({ ok: true, state: st }), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    }
    return new Response('not found', { status: 404 });
  }
  async webSocketMessage(ws, message) {
    let op; try { op = JSON.parse(typeof message === 'string' ? message : new TextDecoder().decode(message)); } catch { return; }
    await this.applyOp(op);
  }
  async webSocketClose(ws, code, reason) { try { ws.close(code, reason); } catch (e) {} }
}
function mergeSession(a, b) {
  if (!a) return normalizeSession(b);
  const delSource = Number(b.updatedAt || 0) >= Number(a.updatedAt || 0) ? b : a;
  const dels = new Set((delSource.deletedMessages || []).map(String));
  const map = new Map();
  [...(a.messages || []), ...(b.messages || [])].forEach(m => {
    if (!m || !m.id || dels.has(String(m.id))) return;
    const old = map.get(m.id);
    if (!old || (Number(m.updatedAt || m.at || 0) >= Number(old.updatedAt || old.at || 0))) map.set(m.id, m);
  });
  const newer = (Number(b.updatedAt || 0) >= Number(a.updatedAt || 0)) ? b : a;
  const merged = normaliseMeta(a, newer);
  merged.messages = Array.from(map.values()).sort((x, y) => Number(x.at || 0) - Number(y.at || 0));
  merged.deletedMessages = Array.from(dels);
  merged.updatedAt = Math.max(Number(a.updatedAt || 0), Number(b.updatedAt || 0));
  return normalizeSession(merged);
}
function normaliseMeta(a, b) {
  return Object.assign({}, a, b, { id: String(b.id || a.id) });
}
function normalizeSession(s) {
  if (!s || !s.id) return s;
  const out = Object.assign({}, s);
  out.id = String(s.id);
  out.title = String(s.title || '新对话');
  out.messages = Array.isArray(s.messages) ? s.messages.filter(m => m && m.id).map(m => Object.assign({}, m, { id: String(m.id), at: Number(m.at) || Date.now(), content: String(m.content == null ? '' : m.content) })) : [];
  out.createdAt = Number(s.createdAt) || Date.now();
  out.updatedAt = Number(s.updatedAt) || out.createdAt;
  out.dirId = s.dirId || '';
  out.categoryId = s.categoryId || '';
  out.tags = Array.isArray(s.tags) ? s.tags.map(String) : [];
  out.deletedMessages = Array.isArray(s.deletedMessages) ? s.deletedMessages.map(String) : [];
  return out;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin, env) });
    const url = new URL(request.url);
    if (url.pathname === '/health') return json({ ok: true, service: 'studio-ai' }, 200, origin, env);
    if (request.method === 'GET' && url.pathname === '/sync/ws') {
      const login = await roomTicketLogin(env, url.searchParams.get('ticket') || '');
      if (!login) return json({ ok: false, error: 'invalid_ticket' }, 401, origin, env);
      const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName('owner:' + login));
      return stub.fetch(request);
    }
    if (!(await auth(request, env))) return json({ ok: false, error: 'unauthorized' }, 401, origin, env);
    if (request.method === 'POST' && url.pathname === '/sync/ticket') {
      const login = env.OWNER_LOGIN || 'lucky95270';
      return json({ ok: true, ticket: await roomTicket(env, login), expiresIn: 120 }, 200, origin, env);
    }
    if (request.method === 'GET' && url.pathname === '/sync/state') {
      const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName('owner:' + (env.OWNER_LOGIN || 'lucky95270')));
      const r = await stub.fetch(new Request('https://room/state'));
      const d = await r.json();
      return json({ ok: true, state: d.state }, 200, origin, env);
    }
    if (request.method === 'POST' && url.pathname === '/sync/op') {
      let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
      const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName('owner:' + (env.OWNER_LOGIN || 'lucky95270')));
      const r = await stub.fetch(new Request('https://room/op', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }));
      const d = await r.json();
      return json({ ok: true, state: d.state }, 200, origin, env);
    }
    if (request.method === 'GET' && url.pathname === '/private/repos') {
      const list = await repoConfig(env);
      return json({ ok: true, repos: list }, 200, origin, env);
    }
    if (request.method === 'POST' && url.pathname === '/private/repos') {
      let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
      const name = String(body.name || '').trim();
      if (!/^[A-Za-z0-9._-]{1,90}$/.test(name)) return json({ ok: false, error: 'invalid_name' }, 400, origin, env);
      const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
      try {
        const repo = await ensurePrivateRepo(token, env.OWNER_LOGIN || 'lucky95270', { name, description: body.description || '' });
        if (!repo.private) return json({ ok: false, error: 'repo_not_private' }, 400, origin, env);
        const list = await repoConfig(env);
        if (!list.some(x => x.name === name)) list.push({ name, description: repo.description || body.description || '', primary: list.length === 0, createdAt: new Date().toISOString(), url: repo.html_url });
        await saveRepoConfig(env, list);
        return json({ ok: true, repo, repos: list }, 200, origin, env);
      } catch (e) { return json({ ok: false, error: String(e.message || e) }, 400, origin, env); }
    }
    if (url.pathname.startsWith('/private/repos/')) {
      const name = decodeURIComponent(url.pathname.split('/')[3] || '');
      const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
      const list = await repoConfig(env);
      const item = list.find(x => x.name === name);
      if (!item) return json({ ok: false, error: 'repo_not_configured' }, 404, origin, env);
      if (request.method === 'PATCH') {
        let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
        try {
          const r = await ghApi(token, '/repos/' + (env.OWNER_LOGIN || 'lucky95270') + '/' + name, { method: 'PATCH', body: JSON.stringify({ description: String(body.description || ''), private: true }) });
          if (!r.res.ok) throw new Error(r.data.message || ('GitHub ' + r.res.status));
          if (body.description !== undefined) item.description = String(body.description || '');
          if (body.primary === true) { list.forEach(x => { x.primary = x.name === name; }); }
          await saveRepoConfig(env, list);
          return json({ ok: true, repos: list }, 200, origin, env);
        } catch (e) { return json({ ok: false, error: String(e.message || e) }, 400, origin, env); }
      }
      if (request.method === 'DELETE') {
        const next = list.filter(x => x.name !== name);
        if (item.primary && next[0]) next[0].primary = true;
        await saveRepoConfig(env, next);
        return json({ ok: true, repos: next }, 200, origin, env);
      }
      if (request.method === 'POST' && url.pathname.endsWith('/sync')) {
        let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
        try {
          const owner = env.OWNER_LOGIN || 'lucky95270';
          const result = await syncRepoFiles(env, token, owner, name, body.state || {}, !!body.force);
          if (result.refused) return json({ ok: false, error: result.reason, message: '仓库里已有会话文件，但本次状态为空；已拒绝用空数据覆盖私有仓库' }, 409, origin, env);
          if (result.commit) {
            item.lastSync = new Date().toISOString(); item.lastCommit = result.commit; await saveRepoConfig(env, list);
          }
          return json(Object.assign({ ok: true, repos: list }, result), 200, origin, env);
        } catch (e) { return json({ ok: false, error: String(e.message || e) }, 400, origin, env); }
      }
      if (request.method === 'GET' && url.pathname.endsWith('/data')) {
        try {
          const owner = env.OWNER_LOGIN || 'lucky95270';
          const state = await readRepoFiles(token, owner, name);
          return json({ ok: true, data: { version: 2, state: state } }, 200, origin, env);
        } catch (e) { return json({ ok: false, error: String(e.message || e) }, 400, origin, env); }
      }
    }

    if (request.method === 'GET' && url.pathname === '/config') {
      return json({ ok: true, config: safeConfig(await readConfig(env)) }, 200, origin, env);
    }
    if (request.method === 'GET' && url.pathname === '/key') {
      const cfg = await readConfig(env);
      const raw = (cfg.models || []).find(x => x.id === url.searchParams.get('id'));
      const m = raw ? resolveModel(cfg, raw) : null;
      if (!m || !m.key) return json({ ok: false, error: 'missing_key' }, 404, origin, env);
      return json({ ok: true, key: m.key }, 200, origin, env);
    }
    if ((request.method === 'POST' || request.method === 'GET') && url.pathname === '/models') {
      let body = {};
      if (request.method === 'POST') { try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); } }
      else {
        body = {
          id: url.searchParams.get('id') || '', base: url.searchParams.get('base') || '',
          protocol: url.searchParams.get('protocol') || '', key: ''
        };
      }
      const cfg = await readConfig(env);
      let entry = null;
      if (body.providerId) {
        const p = (cfg.providers || []).find(x => x.id === body.providerId);
        if (p) entry = { base: p.baseUrl, protocol: p.protocol, key: p.key, headers: p.headers, query: p.query };
      }
      if (!entry && body.id) {
        const found = (cfg.models || []).find(x => x.id === body.id);
        if (found) entry = resolveModel(cfg, found);
      }
      if (!entry && body.base) entry = { base: body.base, protocol: body.protocol || 'chat', key: '' };
      if (!entry) return json({ ok: false, error: 'missing_model' }, 400, origin, env);
      entry = Object.assign({}, entry);
      if (body.base) entry.base = String(body.base).trim();
      if (body.protocol) entry.protocol = normalizeProtocol(body.protocol);
      if (typeof body.key === 'string' && body.key.trim()) entry.key = body.key.trim();
      if (body.headers !== undefined) entry.headers = cleanHeaderObject(body.headers);
      if (body.query !== undefined) entry.query = cleanQueryObject(body.query);
      if (!entry.base) return json({ ok: false, error: 'missing_base' }, 400, origin, env);
      const result = await fetchProviderModels(entry, env);
      return json(result, 200, origin, env);
    }
    if (request.method === 'POST' && url.pathname === '/config') {
      let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
      const current = await readConfig(env);
      const oldProviders = {}; (current.providers || []).forEach(p => oldProviders[p.id] = p);
      const oldModels = {}; (current.models || []).forEach(m => oldModels[m.id] = m);
      const now = new Date().toISOString();
      let badBody = false;
      let providers = current.providers || [];
      if (Array.isArray(body.providers)) {
        providers = body.providers.map(p => {
          const old = oldProviders[p.id] || {};
          let key = old.key || '';
          if (typeof p.key === 'string') key = p.key === '__DELETE__' ? '' : (p.key.trim() ? p.key.trim() : key);
          const rawBody = p.requestBody !== undefined ? p.requestBody : old.requestBody;
          const requestBody = validateRequestBody(rawBody);
          if (requestBody === null) { badBody = true; return null; }
          return {
            id: String(p.id || old.id || '').slice(0, 80),
            name: String(p.name || old.name || '').slice(0, 80),
            baseUrl: String(p.baseUrl || p.base || old.baseUrl || '').trim().slice(0, 300),
            protocol: normalizeProtocol(p.protocol !== undefined ? p.protocol : old.protocol),
            key,
            headers: p.headers !== undefined ? cleanHeaderObject(p.headers) : (old.headers || {}),
            query: p.query !== undefined ? cleanQueryObject(p.query) : (old.query || {}),
            requestBody: requestBody || '',
            enabled: typeof p.enabled === 'boolean' ? p.enabled : (old.enabled !== undefined ? old.enabled !== false : true),
            createdAt: old.createdAt || now, updatedAt: now
          };
        }).filter(p => p && p.id && p.name && p.baseUrl);
      }
      if (badBody) return json({ ok: false, error: 'invalid_request_body' }, 400, origin, env);
      const providerIds = new Set(providers.map(p => p.id));
      const incomingModels = Array.isArray(body.models) ? body.models : (current.models || []);
      const models = incomingModels.map(m => {
        const old = oldModels[m.id] || {};
        const pid = m.providerId !== undefined ? m.providerId : old.providerId;
        if (pid) {
          if (!providerIds.has(pid)) return null;
          const rawBody = m.requestBody !== undefined ? m.requestBody : old.requestBody;
          const requestBody = validateRequestBody(rawBody);
          if (requestBody === null) { badBody = true; return null; }
          return {
            id: String(m.id || old.id || '').slice(0, 80), providerId: String(pid),
            vendor: '', relay: '', model: String(m.model || old.model || '').slice(0, 140), base: '',
            key: '', protocol: 'chat', reasoning: normalizeReasoning(m.reasoning !== undefined ? m.reasoning : old.reasoning),
            requestBody: requestBody || '', lastTest: m.lastTest || old.lastTest || null,
            createdAt: old.createdAt || now, updatedAt: now
          };
        }
        let key = old.key || '';
        if (typeof m.key === 'string') key = m.key === '__DELETE__' ? '' : (m.key.trim() ? m.key.trim() : key);
        const rawBody = m.requestBody !== undefined ? m.requestBody : old.requestBody;
        const requestBody = validateRequestBody(rawBody);
        if (requestBody === null) { badBody = true; return null; }
        return {
          id: String(m.id || old.id || '').slice(0, 80), vendor: String(m.vendor || old.vendor || '').slice(0, 80),
          model: String(m.model || old.model || '').slice(0, 140), base: String(m.base || old.base || '').slice(0, 300), key,
          protocol: normalizeProtocol(m.protocol !== undefined ? m.protocol : old.protocol),
          relay: String(m.relay !== undefined ? (m.relay || '') : (old.relay || '')).slice(0, 80),
          reasoning: normalizeReasoning(m.reasoning !== undefined ? m.reasoning : old.reasoning),
          requestBody: requestBody || '',
          lastTest: m.lastTest || old.lastTest || null, createdAt: old.createdAt || now, updatedAt: now
        };
      }).filter(m => m && m.id && m.model && (m.providerId ? true : (m.vendor && m.base)));
      if (badBody) return json({ ok: false, error: 'invalid_request_body' }, 400, origin, env);
      const ids = new Set(models.map(m => m.id));
      let activeId = typeof body.activeId === 'string' ? body.activeId : current.activeId;
      if (!ids.has(activeId)) activeId = current.activeId && ids.has(current.activeId) ? current.activeId : (models[0] ? models[0].id : '');
      const cfg = { providers, models, activeId };
      await env.STUDIO_AI_CONFIG.put('config', JSON.stringify(cfg));
      return json({ ok: true, config: safeConfig(cfg) }, 200, origin, env);
    }
    if (request.method === 'POST' && url.pathname === '/test') {
      let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
      const cfg = await readConfig(env);
      let m;
      if (body.id) {
        const rawModel = (cfg.models || []).find(x => x.id === body.id);
        if (!rawModel) return json({ ok: false, error: 'model_not_found' }, 404, origin, env);
        m = resolveModel(cfg, rawModel);
      } else {
        const p = body.providerId ? (cfg.providers || []).find(x => x.id === body.providerId) : null;
        const base = String(body.base || (p && p.baseUrl) || '').trim();
        const modelName = String(body.model || '').trim();
        const key = String(body.key || (p && p.key) || '').trim();
        const protocol = normalizeProtocol(body.protocol !== undefined ? body.protocol : (p && p.protocol));
        if (!base || !modelName) return json({ ok: false, error: 'missing_base_or_model' }, 400, origin, env);
        if (!key) return json({ ok: false, error: 'missing_key' }, 400, origin, env);
        m = {
          id: 'adhoc', vendor: p ? p.name : '', relay: p ? p.name : '', model: modelName, base, protocol,
          key, headers: body.headers !== undefined ? cleanHeaderObject(body.headers) : (p ? p.headers : {}),
          query: body.query !== undefined ? cleanQueryObject(body.query) : (p ? p.query : {}),
          requestBody: normalizeRequestBody(body.requestBody !== undefined ? body.requestBody : (p ? p.requestBody : '')),
          reasoning: 'auto', disabled: false
        };
      }
      const key = typeof body.key === 'string' && body.key.trim() ? body.key.trim() : m.key;
      if (!key) return json({ ok: false, error: 'missing_key' }, 400, origin, env);
      const started = Date.now();
      try {
        const entry = Object.assign({}, m, { key, reasoning: 'auto' });
        const { res, data, text, protocol } = await callProviderText(entry, [{ role: 'user', content: TEST_PROMPT }], env, { temperature: 0, max_tokens: 200 });
        if (!res.ok || (data && data.error)) return json({ ok: false, status: res.status, error: providerError(data, text) }, 200, origin, env);
        const sample = extractProviderText(protocol, data, text);
        const vendor = detectVendor(sample), modelName = detectModel(sample, ''), version = detectVersion(sample);
        return json({ ok: true, latency: Date.now() - started, sample, protocol, detected: { vendor, model: modelName, version, complete: !!(vendor && modelName) }, configured: { vendor: m.vendor, model: m.model, protocol: m.protocol || 'chat', relay: m.relay || '' } }, 200, origin, env);
      } catch (e) { return json({ ok: false, error: e.name === 'AbortError' ? 'timeout' : String(e.message || e) }, 200, origin, env); }
    }
    if (request.method === 'POST' && url.pathname === '/chat') {
      let body; try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400, origin, env); }
      if (body.sessionId) {
        const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName('owner:' + (env.OWNER_LOGIN || 'lucky95270')));
        const lr = await stub.fetch(new Request('https://room/lease/check', { method: 'POST', body: JSON.stringify({ sessionId: body.sessionId, clientId: body.clientId || '' }), headers: { 'Content-Type': 'application/json' } }));
        if (!lr.ok) return json({ ok: false, error: 'session_locked', message: 'another terminal is sending in this session' }, 409, origin, env);
      }
      const cfg = await readConfig(env);
      const rawModel = (cfg.models || []).find(x => x.id === body.modelId);
      if (!rawModel) return json({ ok: false, error: 'model_not_found' }, 404, origin, env);
      const m = resolveModel(cfg, rawModel);
      if (m.disabled) return json({ ok: false, error: 'provider_disabled' }, 403, origin, env);
      if (!m.key) return json({ ok: false, error: 'missing_key' }, 400, origin, env);
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const reasoning = body.reasoning !== undefined ? normalizeReasoning(body.reasoning) : normalizeReasoning(m.reasoning);
      const req = buildProviderRequest(m, messages, { stream: !!body.stream, reasoning, temperature: body.temperature });
      if (body.stream) {
        const ctrl = new AbortController();
        const onAbort = () => ctrl.abort();
        request.signal.addEventListener('abort', onAbort);
        const timer = setTimeout(() => ctrl.abort(), Math.max(30000, Number(env.MODEL_TIMEOUT_MS || 60000) * 2));
        try {
          const upstream = await fetch(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.payload), signal: ctrl.signal });
          clearTimeout(timer);
          if (!upstream.ok) {
            request.signal.removeEventListener('abort', onAbort);
            const text = await upstream.text();
            let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
            return json({ ok: false, status: upstream.status, error: providerError(data, text) }, 200, origin, env);
          }
          const ct = (upstream.headers.get('content-type') || '').toLowerCase();
          if (ct.indexOf('text/event-stream') < 0) {
            const text = await upstream.text();
            request.signal.removeEventListener('abort', onAbort);
            let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
            if (data && data.error) return json({ ok: false, status: upstream.status, error: providerError(data, text) }, 200, origin, env);
            return json({ ok: true, modelId: m.id, vendor: m.vendor, model: m.model, protocol: req.protocol, content: extractProviderText(req.protocol, data, text), usage: data && (data.usage || data.usageMetadata) || null }, 200, origin, env);
          }
          return new Response(createNormalizedSSEStream(upstream, req.protocol), {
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
        const { res, data, text, protocol } = await callProviderText(m, messages, env, { stream: false, reasoning, temperature: body.temperature });
        if (!res.ok || (data && data.error)) return json({ ok: false, status: res.status, error: providerError(data, text) }, 200, origin, env);
        return json({ ok: true, modelId: m.id, vendor: m.vendor, model: m.model, protocol, content: extractProviderText(protocol, data, text), usage: data && (data.usage || data.usageMetadata) || null }, 200, origin, env);
      } catch (e) { return json({ ok: false, error: e.name === 'AbortError' ? 'timeout' : String(e.message || e) }, 200, origin, env); }
    }
    return json({ ok: false, error: 'not_found' }, 404, origin, env);
  }
};
