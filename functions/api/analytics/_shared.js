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
export const RATE_LIMITS = Object.freeze({ visit: 40, read: 90 });

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 4096;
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

async function readJsonBody(request) {
  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  if (!contentType.startsWith('application/json')) {
    return { fail: [415, 'unsupported_media_type'] };
  }
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return { fail: [413, 'payload_too_large'] };
  }
  let text;
  try {
    text = await request.text();
  } catch (err) {
    return { fail: [400, 'invalid_body'] };
  }
  if (encoder.encode(text).length > MAX_BODY_BYTES) {
    return { fail: [413, 'payload_too_large'] };
  }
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
