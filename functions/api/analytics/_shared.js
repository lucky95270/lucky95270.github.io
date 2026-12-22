/**
 * 博客访问统计 — 共享逻辑（Cloudflare Pages Functions + D1）
 *
 * 路由文件：
 *   functions/api/analytics/visit.js      POST /api/analytics/visit
 *   functions/api/analytics/read.js       POST /api/analytics/read
 *   functions/api/analytics/overview.js   GET  /api/analytics/overview
 *
 * 说明（以 docs/analytics.md 为准）：
 * - 只存 IP 的带密钥 SHA-256 哈希（ANALYTICS_SALT），不存原始 IP。
 * - 日期按 Asia/Shanghai（UTC+8）切天；时间戳均为 Unix ms。
 * - 访问口径：每次有效 visit 都 +1 次访问/浏览量；同一 IP 同一天只算 1 个今日访客；
 *   同一 IP 对同一文章全站只算 1 个总访客；站点按天按 IP 去重。
 * - 阅读口径：客户端上报该 session 的累计阅读秒数，服务端按 sessionId 取最大值（幂等）；
 *   平均阅读时长 = 该路径下 seconds > 0 的会话的平均值（四舍五入到整数秒）。
 * - 写接口默认由前端在「一次页面加载」里只调用一次 visit；服务端不做页面级幂等，
 *   只做访客去重 + 每 IP 每分钟限流。
 */

export const ALLOWED_ORIGINS = Object.freeze([
  'https://lucky95270.github.io',
  'https://lucky95270-blog.pages.dev',
]);

/** 每 IP（哈希）每分钟最多写入次数。visit 正常一页一次；read 为阅读心跳（建议 15s 一次）。 */
export const RATE_LIMITS = Object.freeze({ visit: 40, read: 90, prefs: 360 });

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 4096;
const MAX_PREFS_BYTES = 16384;
const MAX_PATH_LENGTH = 180;
const MAX_SESSION_SECONDS = 4 * 60 * 60; // 单会话阅读时长上限 4 小时
const MIN_SALT_LENGTH = 16;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_TTL_MS = 2 * 60 * 60 * 1000;
const SESSION_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const ARTICLE_PATH_RE = /^\/(\d{4})\/(\d{2})\/(\d{2})\/([^/]+)\/$/;
// 不参与访问统计的站内路径（管理端、静态资源、API 等）
const BLOCKED_FIRST_SEGMENTS = new Set(['api', 'studio', 'admin', 'assets', 'upload', 'edit']);
const STATIC_FILE_RE = /\.(?:xml|json|txt|js|mjs|css|map|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|pdf|zip|webmanifest)$/i;
// 明显 bot / 无头浏览器 / 脚本客户端 UA
const BOT_UA_RE = /(?:googlebot|bingbot|bingpreview|yandexbot|baiduspider|duckduckbot|applebot|twitterbot|slackbot|discordbot|telegrambot|linkedinbot|pinterestbot|semrushbot|ahrefsbot|mj12bot|dotbot|petalbot|bytespider|gptbot|claudebot|ccbot|amazonbot|facebookexternalhit|embedly|quora link preview|whatsapp|skypeuripreview|crawler|spider|slurp|headlesschrome|phantomjs|puppeteer|playwright|lighthouse|pagespeed|uptimerobot|pingdom|statuscake|site24x7|gtmetrix|newrelic|datadog|python-requests|python-urllib|python-httpx|aiohttp|curl\/|wget\/|go-http-client|okhttp|java\/|libwww|httpclient|axios\/|node-fetch|undici|postmanruntime|insomnia)/i;
const GENERIC_BOT_RE = /\bbot[\/\s;)]/i;

const VISIT_METHODS = 'POST, OPTIONS';
const READ_METHODS = 'POST, OPTIONS';
const OVERVIEW_METHODS = 'GET, HEAD, OPTIONS';

const encoder = new TextEncoder();

/* ------------------------------------------------------------------ *
 * 基础工具
 * ------------------------------------------------------------------ */

/** Asia/Shanghai 的 YYYY-MM-DD（UTC+8，无夏令时）。 */
export function shanghaiDay(ms) {
  return new Date(Number(ms) + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  const bytes = new Uint8Array(digest);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function toCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function toTimestamp(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

function firstRow(result) {
  return result && Array.isArray(result.results) && result.results.length ? result.results[0] : null;
}

function q(db, sql, ...params) {
  const stmt = db.prepare(sql);
  return params.length ? stmt.bind(...params) : stmt;
}
function changesOf(result) { return Number((result && result.meta && result.meta.changes) || 0); }

function dbOf(env) {
  return env && env.ANALYTICS_DB && typeof env.ANALYTICS_DB.prepare === 'function' ? env.ANALYTICS_DB : null;
}

function saltOf(env) {
  const salt = env && env.ANALYTICS_SALT;
  return typeof salt === 'string' && salt.length >= MIN_SALT_LENGTH ? salt : '';
}

/* ------------------------------------------------------------------ *
 * CORS / 响应
 * ------------------------------------------------------------------ */

function originOf(request) {
  return request.headers.get('Origin') || '';
}

function isOriginAllowed(request) {
  const origin = originOf(request);
  return !origin || ALLOWED_ORIGINS.includes(origin);
}

function corsHeaders(request, methods) {
  const headers = { Vary: 'Origin' };
  const origin = originOf(request);
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = methods;
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Accept';
    headers['Access-Control-Max-Age'] = '86400';
  }
  return headers;
}

function preflight(request, methods) {
  const origin = originOf(request);
  if (origin && !ALLOWED_ORIGINS.includes(origin)) {
    return new Response(null, { status: 403, headers: { Vary: 'Origin', 'Cache-Control': 'no-store' } });
  }
  return new Response(null, {
    status: 204,
    headers: { ...corsHeaders(request, methods), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

function jsonResponse(request, methods, body, status = 200, extraHeaders = {}) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...corsHeaders(request, methods),
    ...extraHeaders,
  };
  return new Response(JSON.stringify(body), { status, headers });
}

function errorResponse(request, methods, status, code, extraHeaders = {}) {
  return jsonResponse(request, methods, { ok: false, error: code }, status, extraHeaders);
}

/* ------------------------------------------------------------------ *
 * 请求校验
 * ------------------------------------------------------------------ */

async function readTextLimited(request, maxBytes) {
  if (!request.body) return { text: '' };
  const reader = request.body.getReader();
  const chunks = []; let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      if (!part.value) continue;
      total += part.value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch (e) {}
        return { fail: [413, 'payload_too_large'] };
      }
      chunks.push(part.value);
    }
  } catch (err) {
    return { fail: [400, 'invalid_body'] };
  } finally { try { reader.releaseLock(); } catch (e2) {} }
  const out = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return { text: new TextDecoder().decode(out) };
}
async function readJsonBody(request, maxBytes = MAX_BODY_BYTES, allowTextPlain = false) {
  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  if (!contentType.startsWith('application/json') && !(allowTextPlain && contentType.startsWith('text/plain'))) {
    return { fail: [415, 'unsupported_media_type'] };
  }
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { fail: [413, 'payload_too_large'] };
  }
  const bodyRead = await readTextLimited(request, maxBytes);
  if (bodyRead.fail) return { fail: bodyRead.fail };
  const text = bodyRead.text;
  if (!text.trim()) {
    return { fail: [400, 'invalid_json'] };
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return { fail: [400, 'invalid_json'] };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { fail: [400, 'invalid_body'] };
  }
  return { data };
}

/**
 * 校验并归类被统计的路径。
 * 允许：
 *   - 文章 URL：/YYYY/MM/DD/slug/（必须带尾部斜杠，slug 单段）
 *   - 普通站内路径：/、/about/、/tags/ 等（不含 query/hash/空白/点段/协议相对路径）
 * 拒绝：管理端/API/静态文件/带扩展名文件/异常字符/过长路径。
 * 返回 { path, kind: 'article'|'site' } 或 null。
 */
export function parseTrackedPath(raw) {
  if (typeof raw !== 'string') return null;
  if (raw.length < 1 || raw.length > MAX_PATH_LENGTH) return null;
  if (raw.charCodeAt(0) !== 0x2f) return null;
  if (/\s/.test(raw)) return null;
  if (raw.includes('//') || raw.includes('\\') || raw.includes('?') || raw.includes('#') || raw.includes('..')) return null;
  // 百分号编码必须完整（%2F 等由前端原样传入）
  if (/%(?![0-9A-Fa-f]{2})/.test(raw)) return null;
  // 根路径单独放行（下面字符类要求 '/' 后至少有一个字符）
  if (raw === '/') return { path: '/', kind: 'site' };
  // 只允许 URL 安全 ASCII 与 Unicode 字符（中文 slug 字面量/百分号编码都可）
  if (!/^\/[A-Za-z0-9._~%\-/\u00A0-\uFFFF]+$/.test(raw)) return null;

  const firstSegment = raw.split('/')[1] || '';
  if (BLOCKED_FIRST_SEGMENTS.has(firstSegment)) return null;
  if (STATIC_FILE_RE.test(raw)) return null;

  const match = ARTICLE_PATH_RE.exec(raw);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const slug = match[4];
    if (!(year >= 2000 && year <= 2100)) return null;
    if (!(month >= 1 && month <= 12)) return null;
    if (!(day >= 1 && day <= 31)) return null;
    const probe = new Date(Date.UTC(year, month - 1, day));
    if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
    if (slug === '.' || slug === '..') return null;
    return { path: raw, kind: 'article' };
  }
  return { path: raw, kind: 'site' };
}

function parseSeconds(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < 0 || value > MAX_SESSION_SECONDS) return null;
  return Math.round(value);
}

/* ------------------------------------------------------------------ *
 * 访客标识 / 过滤
 * ------------------------------------------------------------------ */

function clientIp(request) {
  const direct = (request.headers.get('CF-Connecting-IP') || '').trim();
  if (direct) return direct.slice(0, 64);
  const forwarded = (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim();
  if (forwarded) return forwarded.slice(0, 64);
  return 'unknown';
}

async function hashVisitor(ip, salt) {
  return sha256Hex('analytics:visitor:v1|' + salt + '|' + ip);
}

/** 返回 '' | 'bot' | 'prefetch'；命中时不写入任何统计。 */
function filterReason(request) {
  const purpose = [
    request.headers.get('Purpose') || '',
    request.headers.get('Sec-Purpose') || '',
    request.headers.get('X-Moz') || '',
  ].join(' ').toLowerCase();
  if (purpose.includes('prefetch') || purpose.includes('prerender')) return 'prefetch';

  const ua = (request.headers.get('User-Agent') || '').trim();
  if (!ua || ua.length < 10) return 'bot';
  if (BOT_UA_RE.test(ua)) return 'bot';
  if (GENERIC_BOT_RE.test(ua)) return 'bot';
  return '';
}

/* ------------------------------------------------------------------ *
 * 限流（D1 固定窗口，按 IP 哈希 + 接口 + 分钟）
 * ------------------------------------------------------------------ */

async function takeRateLimit(db, bucket, now, limit) {
  const windowStart = Math.floor(now / RATE_WINDOW_MS) * RATE_WINDOW_MS;
  const results = await db.batch([
    q(db, 'INSERT INTO analytics_rate_limits (bucket, window_start, count) VALUES (?, ?, 1) ON CONFLICT(bucket, window_start) DO UPDATE SET count = count + 1', bucket, windowStart),
    q(db, 'SELECT count FROM analytics_rate_limits WHERE bucket = ? AND window_start = ?', bucket, windowStart),
    q(db, 'DELETE FROM analytics_rate_limits WHERE window_start < ?', now - RATE_TTL_MS),
  ]);
  const row = firstRow(results[1]) || {};
  const count = toCount(row.count);
  return {
    allowed: count <= limit,
    count,
    retryAfterSeconds: Math.max(1, Math.ceil((windowStart + RATE_WINDOW_MS - now) / 1000)),
  };
}

/* ------------------------------------------------------------------ *
 * 统计查询
 * ------------------------------------------------------------------ */

function siteSelectStatements(db, day) {
  return [
    q(db, 'SELECT visits, reading_seconds, last_visit_at FROM analytics_site WHERE id = 1'),
    q(db, 'SELECT visits FROM analytics_site_daily WHERE day = ?', day),
    q(db, 'SELECT COUNT(*) AS visitors FROM analytics_site_daily_visitors WHERE day = ?', day),
  ];
}

function articleSelectStatements(db, path, day) {
  return [
    q(db, 'SELECT total_views, last_visit_at FROM analytics_articles WHERE path = ?', path),
    q(db, 'SELECT COUNT(*) AS total_visitors FROM analytics_article_visitors WHERE path = ?', path),
    q(db, 'SELECT COUNT(*) AS today_visitors FROM analytics_article_daily_visitors WHERE day = ? AND path = ?', day, path),
    q(db, 'SELECT visits FROM analytics_article_daily WHERE day = ? AND path = ?', day, path),
    q(db, 'SELECT CAST(ROUND(COALESCE(AVG(seconds), 0)) AS INTEGER) AS avg_seconds FROM analytics_reading_sessions WHERE path = ? AND seconds > 0', path),
  ];
}

function averageReadingStatement(db, path) {
  return q(db, 'SELECT CAST(ROUND(COALESCE(AVG(seconds), 0)) AS INTEGER) AS avg_seconds FROM analytics_reading_sessions WHERE path = ? AND seconds > 0', path);
}

function shapeSite(results, base) {
  const siteRow = firstRow(results[base]) || {};
  const todayRow = firstRow(results[base + 1]) || {};
  const visitorsRow = firstRow(results[base + 2]) || {};
  return {
    visits: toCount(siteRow.visits),
    readingSeconds: toCount(siteRow.reading_seconds),
    lastVisitAt: toTimestamp(siteRow.last_visit_at),
    todayVisitors: toCount(visitorsRow.visitors),
    todayVisits: toCount(todayRow.visits),
  };
}

function shapeArticle(results, base) {
  const row = firstRow(results[base]) || {};
  const totalVisitorsRow = firstRow(results[base + 1]) || {};
  const todayVisitorsRow = firstRow(results[base + 2]) || {};
  const todayRow = firstRow(results[base + 3]) || {};
  const avgRow = firstRow(results[base + 4]) || {};
  return {
    todayVisitors: toCount(todayVisitorsRow.today_visitors),
    todayVisits: toCount(todayRow.visits),
    totalViews: toCount(row.total_views),
    totalVisitors: toCount(totalVisitorsRow.total_visitors),
    lastVisitAt: toTimestamp(row.last_visit_at),
    averageReadingSeconds: toCount(avgRow.avg_seconds),
  };
}

/* ------------------------------------------------------------------ *
 * 写入
 * ------------------------------------------------------------------ */

function visitWriteStatements(db, target, day, visitorHash, now) {
  const statements = [
    q(
      db,
      'INSERT INTO analytics_site (id, visits, reading_seconds, last_visit_at, created_at, updated_at) VALUES (1, 1, 0, ?, ?, ?) ' +
        'ON CONFLICT(id) DO UPDATE SET visits = visits + 1, last_visit_at = excluded.last_visit_at, updated_at = excluded.updated_at',
      now, now, now
    ),
    q(
      db,
      'INSERT INTO analytics_site_daily (day, visits, updated_at) VALUES (?, 1, ?) ' +
        'ON CONFLICT(day) DO UPDATE SET visits = visits + 1, updated_at = excluded.updated_at',
      day, now
    ),
    q(
      db,
      'INSERT OR IGNORE INTO analytics_site_daily_visitors (day, visitor_hash, first_seen_at) VALUES (?, ?, ?)',
      day, visitorHash, now
    ),
  ];

  if (target.kind === 'article') {
    statements.push(
      q(
        db,
        'INSERT INTO analytics_articles (path, total_views, last_visit_at, created_at, updated_at) VALUES (?, 1, ?, ?, ?) ' +
          'ON CONFLICT(path) DO UPDATE SET total_views = total_views + 1, last_visit_at = excluded.last_visit_at, updated_at = excluded.updated_at',
        target.path, now, now, now
      ),
      q(
        db,
        'INSERT INTO analytics_article_daily (day, path, visits, updated_at) VALUES (?, ?, 1, ?) ' +
          'ON CONFLICT(day, path) DO UPDATE SET visits = visits + 1, updated_at = excluded.updated_at',
        day, target.path, now
      ),
      q(
        db,
        'INSERT OR IGNORE INTO analytics_article_visitors (path, visitor_hash, first_seen_at) VALUES (?, ?, ?)',
        target.path, visitorHash, now
      ),
      q(
        db,
        'INSERT OR IGNORE INTO analytics_article_daily_visitors (day, path, visitor_hash, first_seen_at) VALUES (?, ?, ?, ?)',
        day, target.path, visitorHash, now
      )
    );
  }
  return statements;
}

/* ------------------------------------------------------------------ *
 * 处理函数
 * ------------------------------------------------------------------ */

function uninitializedIfMissing(err) {
  const message = String((err && err.message) || '');
  return /no such table|no such column|no such index/i.test(message);
}

export async function handleVisit(request, env) {
  const methods = VISIT_METHODS;
  if (request.method === 'OPTIONS') return preflight(request, methods);
  if (!isOriginAllowed(request)) return errorResponse(request, methods, 403, 'forbidden_origin');
  if (request.method !== 'POST') {
    return errorResponse(request, methods, 405, 'method_not_allowed', { Allow: 'POST, OPTIONS' });
  }

  const db = dbOf(env);
  if (!db) return errorResponse(request, methods, 503, 'analytics_unavailable');

  const body = await readJsonBody(request);
  if (body.fail) return errorResponse(request, methods, body.fail[0], body.fail[1]);

  const target = parseTrackedPath(body.data.path);
  if (!target) return errorResponse(request, methods, 400, 'invalid_path');

  const salt = saltOf(env);
  if (!salt) return errorResponse(request, methods, 503, 'analytics_unconfigured');

  const now = Date.now();
  const day = shanghaiDay(now);
  const visitorHash = await hashVisitor(clientIp(request), salt);
  const filter = filterReason(request);

  try {
    if (!filter) {
      const rate = await takeRateLimit(db, 'visit:' + visitorHash, now, RATE_LIMITS.visit);
      if (!rate.allowed) {
        return errorResponse(request, methods, 429, 'rate_limited', {
          'Retry-After': String(rate.retryAfterSeconds),
        });
      }
      await db.batch(visitWriteStatements(db, target, day, visitorHash, now));
    }

    const selectStatements = [...siteSelectStatements(db, day)];
    if (target.kind === 'article') selectStatements.push(...articleSelectStatements(db, target.path, day));
    const results = await db.batch(selectStatements);
    const site = shapeSite(results, 0);
    const article = target.kind === 'article' ? shapeArticle(results, 3) : null;

    const payload = { ok: true, article, site };
    if (filter) {
      payload.filtered = true;
      payload.filter = filter;
    }
    return jsonResponse(request, methods, payload);
  } catch (err) {
    console.error('[analytics/visit]', err && err.stack ? err.stack : err);
    if (uninitializedIfMissing(err)) {
      return errorResponse(request, methods, 503, 'analytics_not_initialized');
    }
    return errorResponse(request, methods, 500, 'internal_error');
  }
}

export async function handleRead(request, env) {
  const methods = READ_METHODS;
  if (request.method === 'OPTIONS') return preflight(request, methods);
  if (!isOriginAllowed(request)) return errorResponse(request, methods, 403, 'forbidden_origin');
  if (request.method !== 'POST') {
    return errorResponse(request, methods, 405, 'method_not_allowed', { Allow: 'POST, OPTIONS' });
  }

  const db = dbOf(env);
  if (!db) return errorResponse(request, methods, 503, 'analytics_unavailable');

  const body = await readJsonBody(request);
  if (body.fail) return errorResponse(request, methods, body.fail[0], body.fail[1]);

  const target = parseTrackedPath(body.data.path);
  if (!target) return errorResponse(request, methods, 400, 'invalid_path');

  const sessionId = body.data.sessionId;
  if (typeof sessionId !== 'string' || !SESSION_ID_RE.test(sessionId)) {
    return errorResponse(request, methods, 400, 'invalid_session');
  }

  const seconds = parseSeconds(body.data.seconds);
  if (seconds === null) return errorResponse(request, methods, 400, 'invalid_seconds');

  const salt = saltOf(env);
  if (!salt) return errorResponse(request, methods, 503, 'analytics_unconfigured');

  const now = Date.now();
  const day = shanghaiDay(now);
  const visitorHash = await hashVisitor(clientIp(request), salt);
  const filter = filterReason(request);

  try {
    let results;
    let base;

    if (filter) {
      results = await db.batch([...siteSelectStatements(db, day), averageReadingStatement(db, target.path)]);
      base = 0;
    } else {
      const rate = await takeRateLimit(db, 'read:' + visitorHash, now, RATE_LIMITS.read);
      if (!rate.allowed) {
        return errorResponse(request, methods, 429, 'rate_limited', {
          'Retry-After': String(rate.retryAfterSeconds),
        });
      }

      const statements = [
        q(
          db,
          'INSERT OR IGNORE INTO analytics_site (id, visits, reading_seconds, last_visit_at, created_at, updated_at) VALUES (1, 0, 0, NULL, ?, ?)',
          now, now
        ),
        // 同一 sessionId 只保留最大累计秒数；路径不一致或秒数没有变大时不更新
        q(
          db,
          'INSERT INTO analytics_reading_sessions (session_id, path, seconds, first_seen_at, updated_at) VALUES (?, ?, ?, ?, ?) ' +
            'ON CONFLICT(session_id) DO UPDATE SET seconds = excluded.seconds, updated_at = excluded.updated_at ' +
            'WHERE analytics_reading_sessions.path = excluded.path AND excluded.seconds > analytics_reading_sessions.seconds',
          sessionId, target.path, seconds, now, now
        ),
        // 站点累计阅读时长 = 所有会话累计秒数之和（与 session 更新同事务，避免竞态）
        q(
          db,
          'UPDATE analytics_site SET reading_seconds = (SELECT COALESCE(SUM(seconds), 0) FROM analytics_reading_sessions), updated_at = MAX(updated_at, ?) WHERE id = 1',
          now
        ),
        ...siteSelectStatements(db, day),
        averageReadingStatement(db, target.path),
      ];
      results = await db.batch(statements);
      base = 3;
    }

    const site = shapeSite(results, base);
    const avgRow = firstRow(results[base + 3]) || {};
    const payload = { ok: true, averageReadingSeconds: toCount(avgRow.avg_seconds), site };
    if (filter) {
      payload.filtered = true;
      payload.filter = filter;
    }
    return jsonResponse(request, methods, payload);
  } catch (err) {
    console.error('[analytics/read]', err && err.stack ? err.stack : err);
    if (uninitializedIfMissing(err)) {
      return errorResponse(request, methods, 503, 'analytics_not_initialized');
    }
    return errorResponse(request, methods, 500, 'internal_error');
  }
}

/* ------------------------------------------------------------------ *
 * 前台用户配置：服务端持久化（按 IP 哈希；不写浏览器 localStorage）
 * ------------------------------------------------------------------ */

const PREF_THEMES = new Set([
  'snow', 'ivory', 'cream', 'paper', 'aurora', 'sky', 'sakura', 'mint', 'sunset',
  'forest', 'midnight', 'graphite', 'lume', 'lume-dark', 'mono',
]);
const PREF_LANGS = new Set(['zh', 'en', 'ru', 'vi', 'es', 'pt', 'fr', 'de', 'ja', 'ko']);
const PREF_PAGER_THEMES = new Set(['auto', 'light', 'dark', 'accent']);
const PREF_DENSITIES = new Set(['compact', 'comfortable']);
const PREF_VIEW_MODES = new Set(['grid', 'list']);
const PREF_FONTS = new Set([15, 17, 19, 21]);
const PREF_MAX_BOOKMARKS = 200;
const PREF_MAX_BOOKMARK_LEN = 300;

function prefDefaults() {
  return {
    theme: null,
    defaultTheme: null,
    lang: null,
    font: 17,
    particles: { speed: 1, size: 1, count: 0, color: 'accent', mode: 'dots' },
    effects: { ambient: true, pointer: true, particles: true, staticImage: false },
    pager: {
      pageSize: 10,
      collapsed: false,
      autoHide: false,
      density: 'compact',
      fontSize: 1,
      buttonSize: 1,
      theme: 'auto',
    },
    bookmarks: [],
    tocHidden: false,
    viewModes: { posts: 'grid', projects: 'grid' },
  };
}

function clampNumber(value, min, max, fallback, decimals = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.max(min, Math.min(max, n));
  const scale = Math.pow(10, decimals);
  return Math.round(clamped * scale) / scale;
}

function sanitizePrefsPatch(base, patch) {
  const out = JSON.parse(JSON.stringify(base || prefDefaults()));
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return out;

  const has = (key) => Object.prototype.hasOwnProperty.call(patch, key);

  if (has('theme')) {
    if (patch.theme === null || patch.theme === '') out.theme = null;
    else if (typeof patch.theme === 'string' && PREF_THEMES.has(patch.theme)) out.theme = patch.theme;
  }
  if (has('defaultTheme')) {
    if (patch.defaultTheme === null || patch.defaultTheme === '') out.defaultTheme = null;
    else if (typeof patch.defaultTheme === 'string' && PREF_THEMES.has(patch.defaultTheme)) out.defaultTheme = patch.defaultTheme;
  }
  if (has('lang')) {
    if (patch.lang === null || patch.lang === '') out.lang = null;
    else if (typeof patch.lang === 'string' && PREF_LANGS.has(patch.lang)) out.lang = patch.lang;
  }
  if (has('font')) {
    const f = Number(patch.font);
    if (PREF_FONTS.has(f)) out.font = f;
  }
  if (has('particles') && patch.particles && typeof patch.particles === 'object' && !Array.isArray(patch.particles)) {
    const p = patch.particles;
    if (!out.particles || typeof out.particles !== 'object') out.particles = prefDefaults().particles;
    if (p.speed !== undefined) out.particles.speed = clampNumber(p.speed, 0.4, 2.5, out.particles.speed, 1);
    if (p.size !== undefined) out.particles.size = clampNumber(p.size, 0.5, 2.2, out.particles.size, 1);
    if (p.count !== undefined) {
      const c = Number(p.count);
      if (Number.isFinite(c)) {
        out.particles.count = c > 0 ? Math.max(1, Math.min(5000, Math.round(c))) : 0;
      }
    }
    if (p.color !== undefined) {
      if (typeof p.color === 'string' && /^(accent|rainbow|#[0-9a-fA-F]{6})$/.test(p.color)) out.particles.color = p.color;
    }
    if (p.mode !== undefined && (p.mode === 'dots' || p.mode === 'lines' || p.mode === 'feather' || p.mode === 'ink')) out.particles.mode = p.mode;
  }
  if (has('effects') && patch.effects && typeof patch.effects === 'object' && !Array.isArray(patch.effects)) {
    const e = patch.effects;
    if (!out.effects || typeof out.effects !== 'object') out.effects = prefDefaults().effects;
    for (const key of ['ambient', 'pointer', 'particles', 'staticImage']) {
      if (typeof e[key] === 'boolean') out.effects[key] = e[key];
    }
  }
  if (has('pager') && patch.pager && typeof patch.pager === 'object' && !Array.isArray(patch.pager)) {
    const pg = patch.pager;
    if (!out.pager || typeof out.pager !== 'object') out.pager = prefDefaults().pager;
    if (pg.pageSize !== undefined) {
      const n = Math.floor(Number(pg.pageSize));
      if (Number.isFinite(n)) out.pager.pageSize = Math.max(1, Math.min(10000, n));
    }
    if (typeof pg.collapsed === 'boolean') out.pager.collapsed = pg.collapsed;
    if (typeof pg.autoHide === 'boolean') out.pager.autoHide = pg.autoHide;
    if (typeof pg.density === 'string' && PREF_DENSITIES.has(pg.density)) out.pager.density = pg.density;
    if (pg.fontSize !== undefined) out.pager.fontSize = clampNumber(pg.fontSize, 0.75, 1.35, out.pager.fontSize, 2);
    if (pg.buttonSize !== undefined) out.pager.buttonSize = clampNumber(pg.buttonSize, 0.75, 1.35, out.pager.buttonSize, 2);
    if (typeof pg.theme === 'string' && PREF_PAGER_THEMES.has(pg.theme)) out.pager.theme = pg.theme;
  }
  if (has('bookmarks') && Array.isArray(patch.bookmarks)) {
    const seen = new Set();
    const list = [];
    for (const item of patch.bookmarks) {
      if (typeof item !== 'string') continue;
      const v = item.trim();
      if (!v || v.length > PREF_MAX_BOOKMARK_LEN || v.charAt(0) !== '/' || v.charAt(1) === '/' || /[\\\s\u0000-\u001f\u007f]/.test(v) || /(^|\/)\.\.(\/|$)/.test(v)) continue;
      let decoded = '';
      try { decoded = decodeURIComponent(v); } catch (e) { continue; }
      if (!decoded || decoded.charAt(0) !== '/' || decoded.charAt(1) === '/' || /[\\\s\u0000-\u001f\u007f]/.test(decoded) || /(^|\/)\.\.(\/|$)/.test(decoded)) continue;
      if (seen.has(v)) continue;
      seen.add(v);
      list.push(v);
      if (list.length >= PREF_MAX_BOOKMARKS) break;
    }
    out.bookmarks = list;
  }
  if (typeof patch.tocHidden === 'boolean') out.tocHidden = patch.tocHidden;
  if (patch.viewModes && typeof patch.viewModes === 'object' && !Array.isArray(patch.viewModes)) {
    if (!out.viewModes || typeof out.viewModes !== 'object') out.viewModes = prefDefaults().viewModes;
    for (const key of ['posts', 'projects']) {
      if (typeof patch.viewModes[key] === 'string' && PREF_VIEW_MODES.has(patch.viewModes[key])) {
        out.viewModes[key] = patch.viewModes[key];
      }
    }
  }
  return out;
}

function fitPrefsSize(prefs) {
  let json = JSON.stringify(prefs);
  if (json.length <= MAX_PREFS_BYTES) return { prefs, json };
  if (Array.isArray(prefs.bookmarks)) {
    let list = prefs.bookmarks.slice();
    while (list.length && json.length > MAX_PREFS_BYTES) { list = list.slice(0, -1); prefs.bookmarks = list; json = JSON.stringify(prefs); }
  }
  return { prefs, json };
}
export async function handlePreferences(request, env) {
  const methods = 'GET, POST, OPTIONS';
  if (request.method === 'OPTIONS') return preflight(request, methods);
  if (!isOriginAllowed(request)) return errorResponse(request, methods, 403, 'forbidden_origin');
  if (request.method !== 'GET' && request.method !== 'POST') {
    return errorResponse(request, methods, 405, 'method_not_allowed', { Allow: 'GET, POST, OPTIONS' });
  }

  const db = dbOf(env);
  if (!db) return errorResponse(request, methods, 503, 'analytics_unavailable');
  const salt = saltOf(env);
  if (!salt) return errorResponse(request, methods, 503, 'analytics_unconfigured');

  const visitorHash = await hashVisitor(clientIp(request), salt);

  try {
    if (request.method === 'GET') {
      const row = await q(db, 'SELECT prefs_json FROM analytics_user_prefs WHERE visitor_hash = ?', visitorHash).first();
      let prefs = {};
      if (row && typeof row.prefs_json === 'string') {
        try {
          prefs = sanitizePrefsPatch(prefDefaults(), JSON.parse(row.prefs_json));
        } catch (e) {
          prefs = sanitizePrefsPatch(prefDefaults(), prefDefaults());
        }
        prefs = fitPrefsSize(prefs).prefs;
      }
      return jsonResponse(request, methods, { ok: true, prefs });
    }

    const body = await readJsonBody(request, MAX_PREFS_BYTES, true);
    if (body.fail) return errorResponse(request, methods, body.fail[0], body.fail[1]);
    if (!body.data.prefs || typeof body.data.prefs !== 'object' || Array.isArray(body.data.prefs)) {
      return errorResponse(request, methods, 400, 'invalid_preferences');
    }

    const now = Date.now();
    const rate = await takeRateLimit(db, 'prefs:' + visitorHash, now, RATE_LIMITS.prefs);
    if (!rate.allowed) {
      return errorResponse(request, methods, 429, 'rate_limited', {
        'Retry-After': String(rate.retryAfterSeconds),
      });
    }

    // 并发补丁合并：基于 updated_at 做条件写 + 重试，避免两个标签页分别保存不同设置时后写覆盖先写。
    for (let attempt = 0; attempt < 6; attempt++) {
      const existingRow = await q(db, 'SELECT prefs_json, updated_at FROM analytics_user_prefs WHERE visitor_hash = ?', visitorHash).first();
      let base = prefDefaults();
      if (existingRow && typeof existingRow.prefs_json === 'string') {
        try { base = sanitizePrefsPatch(prefDefaults(), JSON.parse(existingRow.prefs_json)); } catch (e) { base = prefDefaults(); }
      }
      const merged = sanitizePrefsPatch(base, body.data.prefs);
      const fitted = fitPrefsSize(merged);
      if (fitted.json.length > MAX_PREFS_BYTES) return errorResponse(request, methods, 413, 'payload_too_large');
      const json = fitted.json;
      if (existingRow) {
        const currentUpdated = Number(existingRow.updated_at) || 0;
        const nextUpdated = Math.max(now, currentUpdated + 1);
        const upd = await q(db, 'UPDATE analytics_user_prefs SET prefs_json = ?, updated_at = ? WHERE visitor_hash = ? AND updated_at = ?', json, nextUpdated, visitorHash, existingRow.updated_at).run();
        if (changesOf(upd) === 1) return jsonResponse(request, methods, { ok: true, prefs: merged });
      } else {
        try {
          const ins = await q(db, 'INSERT INTO analytics_user_prefs (visitor_hash, prefs_json, created_at, updated_at) VALUES (?, ?, ?, ?)', visitorHash, json, now, now).run();
          if (changesOf(ins) === 1) return jsonResponse(request, methods, { ok: true, prefs: merged });
        } catch (e) {
          const message = String((e && e.message) || e);
          if (!/unique|constraint/i.test(message)) throw e;
        }
      }
    }
    return errorResponse(request, methods, 409, 'preferences_conflict');
  } catch (err) {
    console.error('[analytics/preferences]', err && err.stack ? err.stack : err);
    if (uninitializedIfMissing(err)) return errorResponse(request, methods, 503, 'analytics_not_initialized');
    return errorResponse(request, methods, 500, 'internal_error');
  }
}

export async function handleOverview(request, env) {
  const methods = OVERVIEW_METHODS;
  if (request.method === 'OPTIONS') return preflight(request, methods);
  if (!isOriginAllowed(request)) return errorResponse(request, methods, 403, 'forbidden_origin');
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return errorResponse(request, methods, 405, 'method_not_allowed', { Allow: 'GET, HEAD, OPTIONS' });
  }

  const db = dbOf(env);
  if (!db) return errorResponse(request, methods, 503, 'analytics_unavailable');

  const now = Date.now();
  const day = shanghaiDay(now);

  // 可选 ?article=<文章 path>：只读刷新单篇文章统计，不产生访问/阅读写入。
  // 手动刷新按钮会带上时间戳参数绕过边缘缓存，因此这里对带 article 的响应使用 no-store。
  const url = new URL(request.url);
  const articleParam = url.searchParams.get('article');
  const refreshParam = url.searchParams.get('refresh') === '1';
  let articleTarget = null;
  if (articleParam !== null && articleParam !== '') {
    articleTarget = parseTrackedPath(articleParam);
    if (!articleTarget || articleTarget.kind !== 'article') {
      return errorResponse(request, methods, 400, 'invalid_article_path');
    }
  }

  try {
    const statements = [
      ...siteSelectStatements(db, day),
      q(db, 'SELECT path, total_views FROM analytics_articles ORDER BY total_views DESC, path ASC'),
    ];
    if (articleTarget) statements.push(...articleSelectStatements(db, articleTarget.path, day));
    const results = await db.batch(statements);
    const site = shapeSite(results, 0);
    const posts = {};
    const rows = (results[3] && Array.isArray(results[3].results)) ? results[3].results : [];
    for (const row of rows) {
      if (row && typeof row.path === 'string' && row.path) posts[row.path] = toCount(row.total_views);
    }

    const payload = { ok: true, site, posts };
    if (articleTarget) payload.article = shapeArticle(results, 4);
    const json = JSON.stringify(payload);
    const etag = '"' + (await sha256Hex(json)).slice(0, 32) + '"';
    const noStore = !!articleTarget || refreshParam;
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': noStore
        ? 'no-store'
        : 'public, max-age=30, s-maxage=60, stale-while-revalidate=120',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...corsHeaders(request, methods),
    };
    if (!noStore) headers.ETag = etag;
    if (!noStore) {
      const ifNoneMatch = request.headers.get('If-None-Match') || '';
      const matched = ifNoneMatch.split(',').some((tag) => {
        const trimmed = tag.trim();
        return trimmed === '*' || trimmed === etag || trimmed === 'W/' + etag;
      });
      if (matched) return new Response(null, { status: 304, headers });
    }
    if (request.method === 'HEAD') return new Response(null, { status: 200, headers });
    return new Response(json, { status: 200, headers });
  } catch (err) {
    console.error('[analytics/overview]', err && err.stack ? err.stack : err);
    if (uninitializedIfMissing(err)) {
      return errorResponse(request, methods, 503, 'analytics_not_initialized');
    }
    return errorResponse(request, methods, 500, 'internal_error');
  }
}
