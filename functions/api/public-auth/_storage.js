/* 私有 GitHub 仓库用户目录存储助手（Cloudflare Workers / Pages Functions 兼容）
 *
 * 目录隔离：
 *   <USER_STORAGE_ROOT>/<tenantId>/users/<userId>/<relativePath>
 * 默认 USER_STORAGE_ROOT=tenants，即 tenants/<tenantId>/users/<userId>/...
 *
 * 安全约束：
 *   - tenantId / userId / relativePath 逐段白名单校验，拒绝 ..、斜杠、反斜杠、控制字符和 URL 编码绕过；
 *   - 所有方法必须同时传入 tenantId 与 userId，调用方无法越权访问其它租户或用户目录；
 *   - 首次操作通过 GitHub /repos/{owner}/{repo} 校验仓库 private=true，防止误写公开仓库；
 *   - 令牌只放在服务端 Authorization 头中，不进入 URL、响应或错误信息；
 *   - GitHub Contents API 路径逐段 encodeURIComponent，并始终绑定配置分支。
 */
const SEGMENT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
const PATH_SEGMENT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const REPO_PART_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;
const MAX_PATH_LENGTH = 240;
const MAX_PATH_SEGMENTS = 8;
const DEFAULT_API_BASE = 'https://api.github.com';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class UserStorageError extends Error {
  constructor(code, message, status = 500, details = {}) {
    super(message || code);
    this.name = 'UserStorageError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

function failStorage(code, message, status = 500, details = {}) {
  throw new UserStorageError(code, message, status, details);
}

export function normalizeStorageSegment(value, label = 'segment') {
  const raw = String(value == null ? '' : value);
  if (raw !== raw.trim() || !SEGMENT_RE.test(raw)) {
    failStorage('invalid_' + label, `${label} is not a valid storage segment`, 400);
  }
  return raw;
}

export function normalizeRelativePath(value, label = 'path') {
  const raw = String(value == null ? '' : value);
  if (!raw || raw.length > MAX_PATH_LENGTH || raw.startsWith('/') || raw.endsWith('/') || raw.includes('\\') || raw.includes('//')) {
    failStorage('invalid_path', `${label} is not a valid relative path`, 400);
  }
  const parts = raw.split('/');
  if (parts.length > MAX_PATH_SEGMENTS) failStorage('invalid_path', `${label} has too many segments`, 400);
  for (const part of parts) {
    if (!PATH_SEGMENT_RE.test(part)) failStorage('invalid_path', `${label} contains an unsafe segment`, 400);
  }
  return raw;
}

export function buildUserPath(tenantId, userId, relativePath = '', options = {}) {
  const root = normalizeRelativePath(options.root || 'tenants', 'root');
  const tenant = normalizeStorageSegment(tenantId, 'tenantId');
  const user = normalizeStorageSegment(userId, 'userId');
  let full = `${root}/${tenant}/users/${user}`;
  if (relativePath !== undefined && relativePath !== null && String(relativePath) !== '') {
    full += '/' + normalizeRelativePath(relativePath, 'relativePath');
  }
  return full;
}

function validateRepo(value) {
  const raw = String(value == null ? '' : value).trim();
  const parts = raw.split('/');
  if (parts.length !== 2 || !REPO_PART_RE.test(parts[0]) || !REPO_PART_RE.test(parts[1]) || parts[0] === '.' || parts[0] === '..' || parts[1] === '.' || parts[1] === '..') {
    failStorage('storage_unconfigured', 'USER_STORAGE_REPO must be configured as owner/repo', 503);
  }
  return { owner: parts[0], repo: parts[1], full: parts[0] + '/' + parts[1] };
}

function validateBranch(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw || raw.length > 200 || /[\u0000-\u001f\u007f]/.test(raw) || raw.startsWith('/') || raw.endsWith('/') || raw.includes('..') || raw.includes('\\')) {
    failStorage('storage_unconfigured', 'USER_STORAGE_BRANCH is invalid', 503);
  }
  return raw;
}

function normalizeApiBase(value) {
  const raw = String(value == null ? '' : value).trim().replace(/\/+$/, '');
  if (!raw) failStorage('storage_unconfigured', 'GitHub API base is not configured', 503);
  let parsed;
  try { parsed = new URL(raw); } catch (e) { failStorage('storage_unconfigured', 'GitHub API base is invalid', 503); }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    failStorage('storage_unconfigured', 'GitHub API base must not contain credentials, query or hash', 503);
  }
  const localHttp = parsed.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(parsed.hostname);
  if (parsed.protocol !== 'https:' && !localHttp) failStorage('storage_unconfigured', 'GitHub API base must use HTTPS', 503);
  return parsed.toString().replace(/\/+$/, '');
}

function encodeGitHubPath(path) {
  return String(path).split('/').map((part) => encodeURIComponent(part)).join('/');
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(value) {
  const clean = String(value == null ? '' : value).replace(/\s+/g, '');
  let binary;
  try { binary = atob(clean); } catch (e) { failStorage('storage_invalid_response', 'GitHub storage returned invalid base64 content', 502); }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function toBytes(content) {
  if (typeof content === 'string') return encoder.encode(content);
  if (content instanceof Uint8Array) return content;
  if (content instanceof ArrayBuffer) return new Uint8Array(content);
  if (ArrayBuffer.isView(content)) return new Uint8Array(content.buffer, content.byteOffset, content.byteLength);
  failStorage('invalid_content', 'File content must be a string, Uint8Array or ArrayBuffer', 400);
}

function retryAfterFromHeaders(headers) {
  if (!headers) return 0;
  const retry = Number(headers.get('retry-after'));
  if (Number.isFinite(retry) && retry > 0) return Math.ceil(retry);
  const reset = Number(headers.get('x-ratelimit-reset'));
  if (Number.isFinite(reset) && reset > 0) return Math.max(1, Math.ceil(reset - Date.now() / 1000));
  return 0;
}

function errorFromResponse(response, payload) {
  const upstreamMessage = String(payload && payload.message ? payload.message : '').replace(/\s+/g, ' ').slice(0, 300);
  const status = response.status;
  const retryAfter = retryAfterFromHeaders(response.headers);
  const details = { upstreamStatus: status };
  if (retryAfter) details.retryAfter = retryAfter;
  if (upstreamMessage) details.upstreamMessage = upstreamMessage;
  if (status === 401) return new UserStorageError('storage_auth_failed', 'GitHub storage token was rejected', 502, details);
  if (status === 429 || (status === 403 && (retryAfter || response.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(upstreamMessage)))) {
    return new UserStorageError('storage_rate_limited', 'GitHub storage rate limit exceeded', 429, details);
  }
  if (status === 403) return new UserStorageError('storage_forbidden', 'GitHub storage access was forbidden', 502, details);
  if (status === 404) return new UserStorageError('storage_not_found', 'GitHub storage path was not found', 404, details);
  if (status === 409) return new UserStorageError('storage_conflict', 'GitHub storage write conflict', 409, details);
  if (status === 422) return new UserStorageError('storage_validation_failed', 'GitHub storage rejected the request', 422, details);
  if (status >= 500) return new UserStorageError('storage_unavailable', 'GitHub storage is unavailable', 502, details);
  return new UserStorageError('storage_error', 'GitHub storage request failed', 502, details);
}

export function createGitHubUserStorage(env = {}, options = {}) {
  const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  const verifyPrivate = options.verifyPrivate !== false;
  const configuredRepo = options.repo || env.USER_STORAGE_REPO || env.PRIVATE_USER_REPO || '';
  const configuredToken = String(options.token || env.USER_STORAGE_TOKEN || env.GITHUB_STORAGE_TOKEN || '').trim();
  const configuredBranch = options.branch || env.USER_STORAGE_BRANCH || 'main';
  const configuredRoot = options.root || env.USER_STORAGE_ROOT || 'tenants';
  const configuredApiBase = options.apiBase || env.GITHUB_API_BASE || DEFAULT_API_BASE;

  let configCache = null;
  let privacyPromise = null;

  function getConfig() {
    if (configCache) return configCache;
    const repo = validateRepo(configuredRepo);
    if (!configuredToken) failStorage('storage_unconfigured', 'USER_STORAGE_TOKEN is not configured', 503);
    const branch = validateBranch(configuredBranch);
    const root = normalizeRelativePath(configuredRoot, 'root');
    const apiBase = normalizeApiBase(configuredApiBase);
    configCache = { repo, token: String(configuredToken), branch, root, apiBase };
    return configCache;
  }

  function authHeaders(config) {
    return {
      Authorization: 'Bearer ' + config.token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'lucky95270-public-auth-storage'
    };
  }

  async function request(method, url, { body, allow404 = false } = {}) {
    const config = getConfig();
    if (!fetchImpl) failStorage('storage_unavailable', 'Fetch is unavailable in this runtime', 502);
    const headers = authHeaders(config);
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, 20000);
    try {
      let response;
      try {
        response = await fetchImpl(url, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: controller.signal
        });
      } catch (e) {
        failStorage('storage_unavailable', 'GitHub storage request failed', 502);
      }
      if (response.status === 404 && allow404) return { ok: false, status: 404, data: null };
      let payload = null;
      try { payload = await response.json(); } catch (e) { payload = null; }
      if (!response.ok) throw errorFromResponse(response, payload);
      return { ok: true, status: response.status, data: payload };
    } finally {
      clearTimeout(timer);
    }
  }

  async function ensurePrivateRepository() {
    const config = getConfig();
    if (!verifyPrivate) return config;
    if (!privacyPromise) {
      privacyPromise = (async () => {
        const repoUrl = `${config.apiBase}/repos/${encodeURIComponent(config.repo.owner)}/${encodeURIComponent(config.repo.repo)}`;
        const res = await request('GET', repoUrl);
        const data = res.data;
        if (!data || data.private !== true) {
          failStorage('storage_repo_not_private', 'User storage repository must be private', 403);
        }
        return data;
      })().catch((e) => { privacyPromise = null; throw e; });
    }
    await privacyPromise;
    return config;
  }

  function contentsUrl(path, ref) {
    const config = getConfig();
    const base = `${config.apiBase}/repos/${encodeURIComponent(config.repo.owner)}/${encodeURIComponent(config.repo.repo)}/contents/${encodeGitHubPath(path)}`;
    return ref ? base + '?ref=' + encodeURIComponent(ref) : base;
  }

  async function getFileMeta(tenantId, userId, relativePath, ref) {
    const config = getConfig();
    const path = buildUserPath(tenantId, userId, relativePath, { root: config.root });
    const useRef = ref || config.branch;
    const res = await request('GET', contentsUrl(path, useRef), { allow404: true });
    if (!res.ok) return null;
    if (Array.isArray(res.data)) {
      failStorage('storage_not_file', 'Requested storage path is a directory', 409, { path });
    }
    if (!res.data || typeof res.data !== 'object') {
      failStorage('storage_invalid_response', 'GitHub storage returned an invalid file response', 502, { path });
    }
    return res.data;
  }

  async function getBlobBytes(sha) {
    const config = getConfig();
    const url = `${config.apiBase}/repos/${encodeURIComponent(config.repo.owner)}/${encodeURIComponent(config.repo.repo)}/git/blobs/${encodeURIComponent(sha)}`;
    const res = await request('GET', url);
    const data = res.data;
    if (!data || typeof data.content !== 'string') {
      failStorage('storage_invalid_response', 'GitHub storage returned an invalid blob response', 502);
    }
    if (data.encoding === 'base64') return base64ToBytes(data.content);
    if (data.encoding === 'utf-8') return encoder.encode(data.content);
    failStorage('storage_invalid_response', 'GitHub storage blob encoding is unsupported', 502);
  }

  async function readMetaBytes(meta) {
    if (meta.content !== undefined && meta.content !== null && meta.encoding === 'base64') {
      return base64ToBytes(meta.content);
    }
    if (meta.content !== undefined && meta.content !== null && meta.encoding === 'utf-8') {
      return encoder.encode(String(meta.content));
    }
    if (!meta.sha) failStorage('storage_invalid_response', 'GitHub storage file metadata is incomplete', 502);
    return getBlobBytes(meta.sha);
  }

  async function stat(tenantId, userId, relativePath) {
    await ensurePrivateRepository();
    const meta = await getFileMeta(tenantId, userId, relativePath);
    if (!meta) return null;
    return {
      path: meta.path || buildUserPath(tenantId, userId, relativePath, { root: getConfig().root }),
      name: meta.name || '',
      sha: meta.sha || '',
      size: Number(meta.size || 0),
      type: 'file'
    };
  }

  async function getFile(tenantId, userId, relativePath) {
    await ensurePrivateRepository();
    const meta = await getFileMeta(tenantId, userId, relativePath);
    if (!meta) return null;
    const bytes = await readMetaBytes(meta);
    return {
      path: meta.path || buildUserPath(tenantId, userId, relativePath, { root: getConfig().root }),
      name: meta.name || '',
      sha: meta.sha || '',
      size: bytes.length,
      bytes
    };
  }

  async function getText(tenantId, userId, relativePath) {
    const file = await getFile(tenantId, userId, relativePath);
    if (!file) return null;
    return { ...file, text: decoder.decode(file.bytes) };
  }

  async function getJson(tenantId, userId, relativePath) {
    const file = await getText(tenantId, userId, relativePath);
    if (!file) return null;
    let data;
    try { data = JSON.parse(file.text); } catch (e) {
      failStorage('storage_invalid_json', 'Stored file is not valid JSON', 422, { path: file.path });
    }
    return { ...file, data };
  }

  async function putFile(tenantId, userId, relativePath, content, putOptions = {}) {
    const config = await ensurePrivateRepository();
    const path = buildUserPath(tenantId, userId, relativePath, { root: config.root });
    const bytes = toBytes(content);
    const branch = validateBranch(putOptions.branch || config.branch);
    let existingSha = putOptions.sha || '';
    if (!existingSha) {
      const existing = await getFileMeta(tenantId, userId, relativePath, branch);
      if (existing) {
        if (putOptions.createOnly) failStorage('storage_conflict', 'Storage file already exists', 409, { path });
        if (putOptions.overwrite === false) failStorage('storage_conflict', 'Storage file already exists', 409, { path });
        existingSha = existing.sha || '';
      }
    } else if (putOptions.createOnly) {
      failStorage('storage_conflict', 'createOnly cannot be combined with an existing sha', 409, { path });
    }
    if (putOptions.overwrite === false && existingSha) failStorage('storage_conflict', 'Storage file exists and overwrite is disabled', 409, { path });
    const message = String(putOptions.message || `chore(user-storage): update ${relativePath}`).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200) || 'chore(user-storage): update file';
    const body = {
      message,
      content: bytesToBase64(bytes),
      branch
    };
    if (existingSha) body.sha = existingSha;
    const res = await request('PUT', contentsUrl(path), { body });
    const data = res.data || {};
    if (!data.content || !data.content.sha) failStorage('storage_invalid_response', 'GitHub storage PUT response is incomplete', 502, { path });
    return {
      path: data.content.path || path,
      sha: data.content.sha,
      commitSha: (data.commit && data.commit.sha) || '',
      size: bytes.length,
      created: !existingSha
    };
  }

  async function putJson(tenantId, userId, relativePath, data, putOptions = {}) {
    return putFile(tenantId, userId, relativePath, JSON.stringify(data, null, 2) + '\n', putOptions);
  }

  async function deleteFile(tenantId, userId, relativePath, deleteOptions = {}) {
    const config = await ensurePrivateRepository();
    const path = buildUserPath(tenantId, userId, relativePath, { root: config.root });
    const branch = validateBranch(deleteOptions.branch || config.branch);
    let sha = deleteOptions.sha || '';
    if (!sha) {
      const existing = await getFileMeta(tenantId, userId, relativePath, branch);
      if (!existing) return false;
      sha = existing.sha || '';
    }
    if (!sha) failStorage('storage_invalid_response', 'Cannot delete a file without a sha', 502, { path });
    const message = String(deleteOptions.message || `chore(user-storage): delete ${relativePath}`).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200) || 'chore(user-storage): delete file';
    try {
      await request('DELETE', contentsUrl(path), {
        body: { message, sha, branch }
      });
      return true;
    } catch (e) {
      if (e instanceof UserStorageError && e.code === 'storage_not_found') return false;
      throw e;
    }
  }

  async function listDirectory(tenantId, userId, subdir = '') {
    const config = await ensurePrivateRepository();
    const path = buildUserPath(tenantId, userId, subdir, { root: config.root });
    const res = await request('GET', contentsUrl(path, config.branch), { allow404: true });
    if (!res.ok) return [];
    if (!Array.isArray(res.data)) {
      failStorage('storage_not_directory', 'Requested storage path is not a directory', 409, { path });
    }
    return res.data.map((item) => ({
      name: String(item.name || ''),
      path: String(item.path || ''),
      type: item.type === 'dir' ? 'dir' : 'file',
      size: Number(item.size || 0),
      sha: item.sha || ''
    })).sort((a, b) => a.name.localeCompare(b.name));
  }

  function forUser(tenantId, userId) {
    const tenant = normalizeStorageSegment(tenantId, 'tenantId');
    const user = normalizeStorageSegment(userId, 'userId');
    const rootPathForUser = () => buildUserPath(tenant, user, '', { root: getConfig().root });
    return {
      tenantId: tenant,
      userId: user,
      get rootPath() { return rootPathForUser(); },
      path(relativePath = '') { return buildUserPath(tenant, user, relativePath, { root: getConfig().root }); },
      stat(relativePath) { return stat(tenant, user, relativePath); },
      getFile(relativePath) { return getFile(tenant, user, relativePath); },
      getText(relativePath) { return getText(tenant, user, relativePath); },
      getJson(relativePath) { return getJson(tenant, user, relativePath); },
      putFile(relativePath, content, putOptions) { return putFile(tenant, user, relativePath, content, putOptions); },
      putJson(relativePath, data, putOptions) { return putJson(tenant, user, relativePath, data, putOptions); },
      deleteFile(relativePath, deleteOptions) { return deleteFile(tenant, user, relativePath, deleteOptions); },
      list(subdir = '') { return listDirectory(tenant, user, subdir); }
    };
  }

  return {
    verifyPrivate: ensurePrivateRepository,
    stat,
    getFile,
    getText,
    getJson,
    putFile,
    putJson,
    deleteFile,
    listDirectory,
    forUser,
    scoped: forUser
  };
}
