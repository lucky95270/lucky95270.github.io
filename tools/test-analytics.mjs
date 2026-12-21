#!/usr/bin/env node
/**
 * 访问统计后端自测（tools/test-analytics.mjs）
 *
 * 用法：
 *   1) 默认（推荐，无需部署/无需 wrangler）：
 *        node tools/test-analytics.mjs
 *      进程内加载 functions/api/analytics/*.js，用 node:sqlite 模拟 D1（同一份 migrations/0001_analytics.sql），
 *      覆盖去重口径、今日访客/访次、阅读心跳幂等、平均时长、站点统计、CORS、非法输入、限流、缓存/ETag、隐私等。
 *      要求 Node >= 22.5（内置 node:sqlite），无第三方依赖。
 *
 *   2) 对真实运行环境做 HTTP 测试（例如本地 wrangler pages dev）：
 *        node tools/test-analytics.mjs --base-url http://127.0.0.1:8788
 *      或 ANALYTICS_TEST_BASE_URL=http://127.0.0.1:8788 node tools/test-analytics.mjs
 *      注意：会向被测数据库写入测试数据（唯一路径/随机 IP），只能对本地/测试环境使用，不要对生产环境运行。
 *      本地起法：
 *        wrangler d1 migrations apply lucky95270-blog --local
 *        wrangler pages dev _site --port 8788 --binding ANALYTICS_SALT=local-test-salt-0123456789
 *      HTTP 模式需要能通过 CF-Connecting-IP 区分访客（本地 pages dev 会透传该头；生产由 Cloudflare 注入）。
 *
 * 测试路径形如 /2026/12/12/analytics-test-<随机>/，每次运行随机，避免与已有数据冲突。
 */
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const FUNCTIONS_DIR = path.join(ROOT, 'functions', 'api', 'analytics');
const MIGRATIONS_DIR = path.join(ROOT, 'migrations');

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : '';
}
const BASE_URL = (argValue('--base-url') || process.env.ANALYTICS_TEST_BASE_URL || '').replace(/\/+$/, '');

const TEST_SALT = 'test-only-salt-0123456789abcdef'; // 仅进程内测试使用；HTTP 模式由服务端 secret 决定
const ORIGIN = 'https://lucky95270-blog.pages.dev';
const ORIGIN_GH = 'https://lucky95270.github.io';
const BAD_ORIGIN = 'https://evil.example';
const UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36';
const BOT_UA = 'Googlebot/2.1 (+http://www.google.com/bot.html)';

const RUN_ID = randomBytes(4).toString('hex');
const P1 = `/2026/12/12/analytics-test-a-${RUN_ID}/`;
const P2 = `/2026/12/12/analytics-test-b-${RUN_ID}/`;
const P3 = `/2026/12/12/analytics-test-c-${RUN_ID}/`;
const BOT_PATH = `/2026/12/12/analytics-test-bot-${RUN_ID}/`;
const SITE_PATH = '/about/';
const SITE_PATH2 = '/tags/';
const SID = (suffix) => `t${RUN_ID}-sess-${suffix}`;

function randomIp() {
  return `198.18.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}`;
}
const ipA = randomIp();
const ipB = randomIp();
const ipC = randomIp();
const ipD = randomIp();
const ipE = randomIp();
const ipRlVisit = randomIp();
const ipRlRead = randomIp();
const ipExtra = randomIp();
const ipPrefsA = randomIp();
const ipPrefsB = randomIp();

const RATE_LIMIT_VISIT = 40;
const RATE_LIMIT_READ = 90;

/* ------------------------------------------------------------------ *
 * 测试框架
 * ------------------------------------------------------------------ */
let passed = 0;
const failures = [];
function section(title) {
  console.log('\n== ' + title + ' ==');
}
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log('  ✓ ' + name);
  } catch (err) {
    failures.push({ name, err });
    console.log('  ✗ ' + name);
    console.log('      ' + String((err && err.stack) || err).split('\n').slice(0, 5).join('\n      '));
  }
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
/** 避免限流测试跨分钟窗口：若距离下一分钟不足 25s，等到刚过整分再测。 */
async function waitForRateWindow() {
  const msIntoMinute = Date.now() % 60000;
  if (msIntoMinute > 35000) await sleep(60000 - msIntoMinute + 400);
}

/* ------------------------------------------------------------------ *
 * 进程内 D1 模拟（node:sqlite）
 * ------------------------------------------------------------------ */
function makeD1(sqlite) {
  const isRead = (sql) => /^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql);
  function run(sql, params) {
    if (isRead(sql)) {
      return { results: sqlite.prepare(sql).all(...params), success: true, meta: {} };
    }
    const info = sqlite.prepare(sql).run(...params);
    return {
      success: true,
      results: [],
      meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) },
    };
  }
  function statement(sql, params) {
    return {
      _sql: sql,
      _params: params,
      bind(...args) {
        return statement(sql, args);
      },
      async first(column) {
        const row = sqlite.prepare(sql).get(...params);
        if (row === undefined) return null;
        return column ? row[column] : row;
      },
      async all() {
        return run(sql, params);
      },
      async run() {
        return run(sql, params);
      },
    };
  }
  return {
    prepare(sql) {
      return statement(sql, []);
    },
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const out = statements.map((stmt) => run(stmt._sql, stmt._params));
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        try {
          sqlite.exec('ROLLBACK');
        } catch (e) {
          /* ignore */
        }
        throw err;
      }
    },
    async exec(sql) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
  };
}

/* ------------------------------------------------------------------ *
 * 客户端：进程内 / HTTP
 * ------------------------------------------------------------------ */
function buildRequest(method, pathname, opts) {
  const headers = {};
  const ua = 'ua' in opts ? opts.ua : UA;
  if (ua !== null && ua !== undefined) headers['User-Agent'] = ua;
  if (opts.origin) headers.Origin = opts.origin;
  if (opts.ip) {
    headers['CF-Connecting-IP'] = opts.ip;
    headers['X-Forwarded-For'] = opts.ip;
  }
  let body;
  if (opts.body !== undefined) {
    const contentType = 'contentType' in opts ? opts.contentType : 'application/json';
    if (contentType) headers['Content-Type'] = contentType;
    body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
  }
  if (opts.headers) Object.assign(headers, opts.headers);
  return { headers, body };
}

function makeHttpClient(base) {
  return {
    mode: 'http',
    inspect: null,
    async raw(method, pathname, opts = {}) {
      const { headers, body } = buildRequest(method, pathname, opts);
      const res = await fetch(base + pathname, { method, headers, body });
      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch (e) {
        /* 非 JSON */
      }
      return { status: res.status, headers: Object.fromEntries(res.headers), json, text };
    },
  };
}

async function makeInProcessClient() {
  const sqlite = new DatabaseSync(':memory:');
  const migrationFiles = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of migrationFiles) {
    const schema = await readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
    sqlite.exec(schema);
    sqlite.exec(schema); // 迁移 SQL 必须可重复执行（IF NOT EXISTS / INSERT OR IGNORE）
  }
  const d1 = makeD1(sqlite);

  // 仓库根没有 package.json(type:module)；把 Functions 复制到临时目录并加 package.json，以 ESM 方式真实加载原文件。
  const tmp = await mkdtemp(path.join(tmpdir(), 'analytics-test-'));
  const files = ['_shared.js', 'visit.js', 'read.js', 'overview.js', 'preferences.js'];
  for (const file of files) {
    await writeFile(path.join(tmp, file), await readFile(path.join(FUNCTIONS_DIR, file), 'utf8'));
  }
  await writeFile(path.join(tmp, 'package.json'), '{"type":"module"}\n');

  const load = async (file) => import(pathToFileURL(path.join(tmp, file)).href);
  const mods = {
    visit: await load('visit.js'),
    read: await load('read.js'),
    overview: await load('overview.js'),
    preferences: await load('preferences.js'),
    shared: await load('_shared.js'),
  };
  const env = { ANALYTICS_DB: d1, ANALYTICS_SALT: TEST_SALT };

  return {
    mode: 'in-process',
    inspect: { sqlite, env, shared: mods.shared },
    async dispose() {
      try {
        sqlite.close();
      } catch (e) {
        /* ignore */
      }
      await rm(tmp, { recursive: true, force: true });
    },
    async raw(method, pathname, opts = {}) {
      const { headers, body } = buildRequest(method, pathname, opts);
      const request = new Request('https://lucky95270-blog.pages.dev' + pathname, {
        method,
        headers,
        body: body === undefined ? undefined : body,
      });
      let handler;
      const routePath = pathname.split('?')[0];
      if (routePath === '/api/analytics/visit') handler = mods.visit;
      else if (routePath === '/api/analytics/read') handler = mods.read;
      else if (routePath === '/api/analytics/overview') handler = mods.overview;
      else if (routePath === '/api/analytics/preferences') handler = mods.preferences;
      else throw new Error('未知测试路径：' + pathname);

      const response = await handler.onRequest({
        request,
        env: opts.env || env,
        params: {},
        waitUntil() {},
        next() {},
        data: {},
      });
      const text = await response.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch (e) {
        /* 非 JSON */
      }
      return { status: response.status, headers: Object.fromEntries(response.headers), json, text };
    },
  };
}

/* ------------------------------------------------------------------ *
 * 主流程
 * ------------------------------------------------------------------ */
async function main() {
  console.log('访问统计自测 ' + new Date().toISOString() + ' · RUN_ID=' + RUN_ID);
  console.log('模式：' + (BASE_URL ? 'HTTP ' + BASE_URL : '进程内（node:sqlite 模拟 D1）'));

  const client = BASE_URL ? makeHttpClient(BASE_URL) : await makeInProcessClient();
  const visit = (p, opts = {}) => client.raw('POST', '/api/analytics/visit', { ...opts, body: { path: p } });
  const read = (p, sessionId, seconds, opts = {}) =>
    client.raw('POST', '/api/analytics/read', { ...opts, body: { path: p, sessionId, seconds } });
  const overview = (opts = {}) => client.raw('GET', '/api/analytics/overview', opts);
  const articleOverview = (pathValue, opts = {}) =>
    client.raw('GET', '/api/analytics/overview?article=' + encodeURIComponent(pathValue), opts);

  function assertError(res, status, code, label) {
    const where = label ? ' [' + label + ']' : '';
    assert.equal(res.status, status, '状态码应为 ' + status + where + '，实际 ' + res.status + ' body=' + String(res.text).slice(0, 160));
    assert.equal(res.json && res.json.ok, false, '错误响应 ok 应为 false' + where);
    assert.equal(res.json && res.json.error, code, '错误码应为 ' + code + where + '，实际 ' + (res.json && res.json.error));
    assert.equal(res.headers['cache-control'], 'no-store', '错误响应 Cache-Control 应为 no-store' + where);
    assert.match(res.headers['content-type'] || '', /^application\/json/i, '错误响应 Content-Type 应为 JSON' + where);
  }

  try {
    /* ------------------------------------------------------------ */
    section('1. CORS 与预检');
    await test('允许来源的 OPTIONS 预检返回 204 + CORS 头', async () => {
      for (const p of ['/api/analytics/visit', '/api/analytics/read', '/api/analytics/overview']) {
        const res = await client.raw('OPTIONS', p, { origin: ORIGIN });
        assert.equal(res.status, 204, p);
        assert.equal(res.headers['access-control-allow-origin'], ORIGIN, p);
        assert.equal(res.headers.vary, 'Origin', p);
        assert.equal(res.headers['access-control-max-age'], '86400', p);
        assert.match(res.headers['access-control-allow-methods'] || '', /OPTIONS/, p);
      }
      const pre = await client.raw('OPTIONS', '/api/analytics/visit', { origin: ORIGIN });
      assert.match(pre.headers['access-control-allow-methods'], /POST/);
      assert.match(pre.headers['access-control-allow-headers'], /Content-Type/i);
    });

    await test('github.io 来源预检也允许', async () => {
      const res = await client.raw('OPTIONS', '/api/analytics/read', { origin: ORIGIN_GH });
      assert.equal(res.status, 204);
      assert.equal(res.headers['access-control-allow-origin'], ORIGIN_GH);
    });

    await test('未知来源预检返回 403 且不发放 CORS 头', async () => {
      const res = await client.raw('OPTIONS', '/api/analytics/visit', { origin: BAD_ORIGIN });
      assert.equal(res.status, 403);
      assert.equal(res.headers['access-control-allow-origin'], undefined);
      assert.equal(res.headers.vary, 'Origin');
    });

    await test('未知来源的实际请求被 403 拒绝，无数据写入', async () => {
      const before = (await overview({ origin: ORIGIN })).json.site.visits;
      const res = await visit(P1, { ip: ipA, origin: BAD_ORIGIN });
      assertError(res, 403, 'forbidden_origin');
      assert.equal(res.headers['access-control-allow-origin'], undefined);
      const after = (await overview({ origin: ORIGIN })).json.site.visits;
      assert.equal(after, before, '被拒绝的请求不应改变站点访问量');
    });

    /* ------------------------------------------------------------ */
    section('2. 方法、Content-Type、请求体与输入校验');
    await test('方法限制：GET visit / POST overview / PUT read 返回 405 + Allow', async () => {
      const a = await client.raw('GET', '/api/analytics/visit', { origin: ORIGIN });
      assertError(a, 405, 'method_not_allowed');
      assert.match(a.headers.allow || '', /POST/);
      const b = await client.raw('POST', '/api/analytics/overview', { origin: ORIGIN, body: {} });
      assertError(b, 405, 'method_not_allowed');
      assert.match(b.headers.allow || '', /GET/);
      const c = await client.raw('PUT', '/api/analytics/read', { origin: ORIGIN, body: {} });
      assertError(c, 405, 'method_not_allowed');
    });

    await test('非 application/json 的 Content-Type 返回 415', async () => {
      const res = await client.raw('POST', '/api/analytics/visit', {
        ip: ipExtra,
        contentType: 'text/plain',
        body: JSON.stringify({ path: SITE_PATH }),
      });
      assertError(res, 415, 'unsupported_media_type');
    });

    await test('非法 JSON / 非对象 JSON / 空 body 返回 400', async () => {
      const a = await client.raw('POST', '/api/analytics/visit', { ip: ipExtra, body: '{bad json' });
      assertError(a, 400, 'invalid_json');
      const b = await client.raw('POST', '/api/analytics/visit', { ip: ipExtra, body: '[1,2,3]' });
      assertError(b, 400, 'invalid_body');
      const c = await client.raw('POST', '/api/analytics/visit', { ip: ipExtra, body: 'null' });
      assertError(c, 400, 'invalid_body');
      const d = await client.raw('POST', '/api/analytics/visit', { ip: ipExtra, body: '' });
      assertError(d, 400, 'invalid_json');
    });

    await test('超大请求体返回 413', async () => {
      const big = await client.raw('POST', '/api/analytics/visit', {
        ip: ipExtra,
        body: { path: SITE_PATH, pad: 'x'.repeat(5000) },
      });
      assertError(big, 413, 'payload_too_large');
    });

    await test('非法路径全部返回 400 invalid_path（含非字符串/缺失/越界）', async () => {
      const badPaths = [
        '/../etc/passwd',
        '//evil.example/',
        'https://evil.example/',
        '/\\evil',
        'about',
        '/a b/',
        '/x?y=1',
        '/x#frag',
        '/api/analytics/overview',
        '/studio/',
        '/admin/',
        '/assets/css/main.css',
        '/upload',
        '/feed.xml',
        '/search.json',
        '/robots.txt',
        '/2026/13/01/foo/',
        '/2026/12/32/foo/',
        '/2026/12/12/./',
        '/%zz',
        '/' + 'a'.repeat(200),
      ];
      for (const p of badPaths) {
        const res = await visit(p, { ip: ipExtra });
        assertError(res, 400, 'invalid_path', p.slice(0, 40));
      }
      const nonString = await client.raw('POST', '/api/analytics/visit', { ip: ipExtra, body: { path: 123 } });
      assertError(nonString, 400, 'invalid_path', 'number');
      const missing = await client.raw('POST', '/api/analytics/visit', { ip: ipExtra, body: {} });
      assertError(missing, 400, 'invalid_path', 'missing');
      const tooLongPath = await visit('/' + 'b'.repeat(181), { ip: ipExtra });
      assertError(tooLongPath, 400, 'invalid_path', 'too long');
    });

    await test('普通站内路径与文章路径形态可被接受（用非法 sessionId 探测，不写入）', async () => {
      // 使用 read 但给非法 sessionId：如果 path 校验先失败会返回 invalid_path，否则返回 invalid_session
      for (const p of ['/', '/about/', '/tags/', '/categories/', '/archive/', P1, '/2026/12/12/%E4%B8%AD%E6%96%87-slug/']) {
        const res = await read(p, 'bad', 1, { ip: ipExtra });
        assert.equal(res.status, 400);
        assert.equal(res.json.error, 'invalid_session', '路径应通过校验：' + p);
      }
    });

    await test('sessionId 非法格式返回 400 invalid_session', async () => {
      const badSessions = ['short', 'a'.repeat(15), 'a'.repeat(65), 'has space 1234567890', 'emoji😀123456789012', 12345, null, true];
      for (const sid of badSessions) {
        const res = await client.raw('POST', '/api/analytics/read', {
          ip: ipExtra,
          body: { path: P1, sessionId: sid, seconds: 10 },
        });
        assertError(res, 400, 'invalid_session', String(sid).slice(0, 20));
      }
      const missing = await client.raw('POST', '/api/analytics/read', { ip: ipExtra, body: { path: P1, seconds: 10 } });
      assertError(missing, 400, 'invalid_session', 'missing');
    });

    await test('seconds 非法/超出上限返回 400 invalid_seconds', async () => {
      const badSeconds = [-1, -0.5, 14401, 1e9, '10', null, true];
      for (const seconds of badSeconds) {
        const res = await client.raw('POST', '/api/analytics/read', {
          ip: ipExtra,
          body: { path: P1, sessionId: SID('validpath'), seconds },
        });
        assertError(res, 400, 'invalid_seconds', String(seconds));
      }
      const missing = await client.raw('POST', '/api/analytics/read', {
        ip: ipExtra,
        body: { path: P1, sessionId: SID('validpath') },
      });
      assertError(missing, 400, 'invalid_seconds', 'missing');
    });

    await test('read 的非法路径返回 invalid_path；非法请求均未写入', async () => {
      const before = (await overview({ origin: ORIGIN })).json;
      const bad = await read('/studio/', SID('x'), 10, { ip: ipExtra });
      assertError(bad, 400, 'invalid_path');
      const bot = await read('/../x', SID('x'), 10, { ip: ipExtra });
      assertError(bot, 400, 'invalid_path');
      const after = (await overview({ origin: ORIGIN })).json;
      assert.equal(after.site.visits, before.site.visits, '非法请求不应写入站点访问');
      assert.equal(after.site.readingSeconds, before.site.readingSeconds, '非法请求不应写入阅读时长');
      assert.equal(Object.prototype.hasOwnProperty.call(after.posts, P1), false, '非法请求不应创建文章记录');
    });

    /* ------------------------------------------------------------ */
    section('3. 访问统计口径（访客去重 / 访次累加 / 站点 / 总览）');
    const baseline = (await overview({ origin: ORIGIN })).json;
    const baseSite = baseline.site;

    await test('首次访问：今日访客 1、今日访次 1、总浏览 1、总访客 1、站点同步 +1', async () => {
      const t0 = Date.now();
      const res = await visit(P1, { ip: ipA, origin: ORIGIN });
      const t1 = Date.now();
      assert.equal(res.status, 200);
      assert.equal(res.json.ok, true);
      assert.equal(res.headers['cache-control'], 'no-store');
      assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
      assert.equal(res.headers.vary, 'Origin');
      assert.match(res.headers['content-type'] || '', /^application\/json/i);
      assert.equal(res.headers['x-content-type-options'], 'nosniff');

      const a = res.json.article;
      const s = res.json.site;
      assert.deepEqual(Object.keys(a).sort(), [
        'averageReadingSeconds', 'lastVisitAt', 'todayVisitors', 'todayVisits', 'totalViews', 'totalVisitors',
      ]);
      assert.equal(a.todayVisitors, 1);
      assert.equal(a.todayVisits, 1);
      assert.equal(a.totalViews, 1);
      assert.equal(a.totalVisitors, 1);
      assert.equal(a.averageReadingSeconds, 0);
      assert.ok(a.lastVisitAt >= t0 && a.lastVisitAt <= t1, 'lastVisitAt 应为本次访问时间');
      assert.equal(s.visits, baseSite.visits + 1);
      assert.equal(s.readingSeconds, baseSite.readingSeconds);
      assert.equal(s.todayVisitors, baseSite.todayVisitors + 1);
      assert.equal(s.todayVisits, baseSite.todayVisits + 1);
      assert.equal(s.lastVisitAt, a.lastVisitAt);
    });

    await test('同一 IP 再次访问：今日访客/总访客不变，访次与浏览量 +1', async () => {
      const res = await visit(P1, { ip: ipA, origin: ORIGIN });
      assert.equal(res.status, 200);
      const a = res.json.article;
      const s = res.json.site;
      assert.equal(a.todayVisitors, 1);
      assert.equal(a.todayVisits, 2);
      assert.equal(a.totalViews, 2);
      assert.equal(a.totalVisitors, 1);
      assert.equal(s.visits, baseSite.visits + 2);
      assert.equal(s.todayVisitors, baseSite.todayVisitors + 1);
      assert.equal(s.todayVisits, baseSite.todayVisits + 2);
    });

    await test('不同 IP 访问同一文章：今日访客与总访客 +1', async () => {
      const res = await visit(P1, { ip: ipB, origin: ORIGIN });
      assert.equal(res.status, 200);
      const a = res.json.article;
      const s = res.json.site;
      assert.equal(a.todayVisitors, 2);
      assert.equal(a.todayVisits, 3);
      assert.equal(a.totalViews, 3);
      assert.equal(a.totalVisitors, 2);
      assert.equal(s.visits, baseSite.visits + 3);
      assert.equal(s.todayVisitors, baseSite.todayVisitors + 2);
      assert.equal(s.todayVisits, baseSite.todayVisits + 3);
    });

    await test('普通站内路径：只计入站点，article 为 null', async () => {
      const res = await visit(SITE_PATH, { ip: ipA, origin: ORIGIN_GH });
      assert.equal(res.status, 200);
      assert.equal(res.headers['access-control-allow-origin'], ORIGIN_GH);
      assert.equal(res.json.article, null);
      const s = res.json.site;
      assert.equal(s.visits, baseSite.visits + 4);
      assert.equal(s.todayVisitors, baseSite.todayVisitors + 2, '同一 IP 再访问站内路径不增加今日访客');
      assert.equal(s.todayVisits, baseSite.todayVisits + 4);
    });

    await test('第二篇文章与 overview：posts 只包含文章路径且顺序按浏览量', async () => {
      const r2 = await visit(P2, { ip: ipC, origin: ORIGIN });
      assert.equal(r2.status, 200);
      assert.equal(r2.json.article.totalViews, 1);
      assert.equal(r2.json.article.totalVisitors, 1);
      assert.equal(r2.json.article.todayVisits, 1);
      assert.equal(r2.json.article.todayVisitors, 1);

      const ov = await overview({ origin: ORIGIN });
      assert.equal(ov.status, 200);
      assert.equal(ov.json.ok, true);
      assert.equal(ov.json.posts[P1], 3);
      assert.equal(ov.json.posts[P2], 1);
      assert.equal(Object.prototype.hasOwnProperty.call(ov.json.posts, SITE_PATH), false, '普通路径不应出现在 posts');
      assert.equal(ov.json.site.visits, baseSite.visits + 5);
      assert.equal(ov.json.site.todayVisitors, baseSite.todayVisitors + 3);
      assert.equal(ov.json.site.todayVisits, baseSite.todayVisits + 5);
      assert.equal(ov.json.site.lastVisitAt, r2.json.article.lastVisitAt);
    });

    await test('overview?article= 只读返回单篇统计，不增加访问量且不缓存', async () => {
      const before = (await overview({ origin: ORIGIN })).json;
      const res = await articleOverview(P1, { origin: ORIGIN });
      assert.equal(res.status, 200);
      assert.equal(res.json.ok, true);
      assert.equal(res.json.article.totalViews, 3);
      assert.equal(res.json.article.todayVisits, 3);
      assert.equal(res.json.article.todayVisitors, 2);
      assert.equal(res.json.article.totalVisitors, 2);
      assert.equal(res.json.site.visits, before.site.visits);
      assert.equal(res.headers['cache-control'], 'no-store');
      assert.equal(res.headers.etag, undefined, '只读刷新逐条请求不应返回可缓存 ETag');
      assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
      const after = (await overview({ origin: ORIGIN })).json;
      assert.equal(after.site.visits, before.site.visits, '只读刷新不应增加站点访问量');
      assert.equal(after.posts[P1], 3, '只读刷新不应增加文章浏览量');
      assert.equal(after.site.lastVisitAt, before.site.lastVisitAt, '只读刷新不应改变最新访问时间');
      const miss = await articleOverview('/about/', { origin: ORIGIN });
      assertError(miss, 400, 'invalid_article_path');
    });

    await test('overview?article= 支持百分号编码的中文文章路径且精确匹配', async () => {
      const cnPath = '/2026/12/12/%E6%B5%8B%E8%AF%95/';
      const v = await visit(cnPath, { ip: ipA, origin: ORIGIN });
      assert.equal(v.status, 200);
      assert.equal(v.json.article.totalViews, 1);
      const res = await articleOverview(cnPath, { origin: ORIGIN });
      assert.equal(res.status, 200);
      assert.equal(res.json.article.totalViews, 1);
      assert.equal(res.json.article.todayVisits, 1);
      const bad = await client.raw('GET', '/api/analytics/overview?article=' + encodeURIComponent('/2026/12/12/../'), { origin: ORIGIN });
      assertError(bad, 400, 'invalid_article_path');
    });

    await test('overview?refresh=1 返回 no-store 且不写数据（前台刷新按钮）', async () => {
      const before = (await overview({ origin: ORIGIN })).json;
      const res = await client.raw('GET', '/api/analytics/overview?refresh=1&_=' + Date.now(), { origin: ORIGIN });
      assert.equal(res.status, 200);
      assert.equal(res.headers['cache-control'], 'no-store');
      assert.equal(res.headers.etag, undefined);
      assert.equal(res.json.site.visits, before.site.visits);
      assert.equal(res.json.site.lastVisitAt, before.site.lastVisitAt);
      assert.equal(res.json.posts[P1], before.posts[P1]);
    });

    await test('bot UA / curl UA / 空 UA / prefetch 被过滤，不写入任何统计', async () => {
      const before = (await overview({ origin: ORIGIN })).json;
      const bots = [
        { ua: BOT_UA, filter: 'bot' },
        { ua: 'curl/8.5.0', filter: 'bot' },
        { ua: 'node', filter: 'bot' },
      ];
      for (const item of bots) {
        const res = await visit(P1, { ip: ipA, ua: item.ua, origin: ORIGIN });
        assert.equal(res.status, 200, item.ua);
        assert.equal(res.json.filtered, true, item.ua);
        assert.equal(res.json.filter, item.filter, item.ua);
        assert.equal(res.json.article.totalViews, 3, '过滤请求不应改变文章浏览量');
        assert.equal(res.json.article.todayVisits, 3);
        assert.equal(res.json.article.totalVisitors, 2);
        assert.equal(res.json.site.visits, before.site.visits);
      }

      const empty = await visit(P1, { ip: ipA, ua: '', origin: ORIGIN });
      assert.equal(empty.status, 200);
      assert.equal(empty.json.filtered, true, '空 UA 应被过滤');
      assert.equal(empty.json.filter, 'bot');

      const prefetch = await visit(P1, { ip: ipA, headers: { 'Sec-Purpose': 'prefetch' }, origin: ORIGIN });
      assert.equal(prefetch.status, 200);
      assert.equal(prefetch.json.filtered, true);
      assert.equal(prefetch.json.filter, 'prefetch');

      // 未访问过的文章路径被 bot 访问：不创建记录
      const botPath = await visit(BOT_PATH, { ip: ipA, ua: BOT_UA, origin: ORIGIN });
      assert.equal(botPath.json.filtered, true);
      assert.equal(botPath.json.article.totalViews, 0);

      const after = (await overview({ origin: ORIGIN })).json;
      assert.equal(after.site.visits, before.site.visits, '过滤请求不应改变站点访问量');
      assert.equal(after.site.todayVisits, before.site.todayVisits);
      assert.equal(after.site.todayVisitors, before.site.todayVisitors);
      assert.equal(Object.prototype.hasOwnProperty.call(after.posts, BOT_PATH), false, 'bot 访问不应创建文章记录');
    });

    /* ------------------------------------------------------------ */
    section('4. 阅读心跳：幂等 / 最大累计秒数 / 平均阅读时长 / 站点累计时长');
    const readBefore = (await overview({ origin: ORIGIN })).json.site;
    const readBaseSeconds = readBefore.readingSeconds;

    await test('首个心跳：平均时长 = 累计秒数；read 响应带 site{visits,readingSeconds,lastVisitAt}', async () => {
      const res = await read(P1, SID('0001'), 10, { ip: ipA, origin: ORIGIN });
      assert.equal(res.status, 200);
      assert.equal(res.json.ok, true);
      assert.equal(res.json.averageReadingSeconds, 10);
      assert.ok(res.json.site, '响应必须带 site');
      for (const key of ['visits', 'readingSeconds', 'lastVisitAt', 'todayVisitors', 'todayVisits']) {
        assert.equal(typeof res.json.site[key], key === 'lastVisitAt' ? 'number' : 'number', 'site.' + key);
      }
      assert.equal(res.json.site.readingSeconds, readBaseSeconds + 10);
      assert.equal(res.json.site.visits, readBefore.visits, '阅读心跳不应增加访问量');
      assert.equal(res.json.site.lastVisitAt, readBefore.lastVisitAt, '阅读心跳不应改 lastVisitAt');
      assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
      assert.equal(res.headers['cache-control'], 'no-store');
    });

    await test('重复同一秒数不高估；更小值不覆盖；更大值取最大', async () => {
      const same = await read(P1, SID('0001'), 10, { ip: ipA });
      assert.equal(same.json.averageReadingSeconds, 10);
      assert.equal(same.json.site.readingSeconds, readBaseSeconds + 10);

      const smaller = await read(P1, SID('0001'), 6, { ip: ipA });
      assert.equal(smaller.json.averageReadingSeconds, 10, '更小的累计秒数不应覆盖已有最大值');
      assert.equal(smaller.json.site.readingSeconds, readBaseSeconds + 10);

      const larger = await read(P1, SID('0001'), 25, { ip: ipA });
      assert.equal(larger.json.averageReadingSeconds, 25);
      assert.equal(larger.json.site.readingSeconds, readBaseSeconds + 25);
    });

    await test('同一 sessionId 换路径不生效（会话归属首次路径）', async () => {
      const res = await read(P2, SID('0001'), 300, { ip: ipA });
      assert.equal(res.status, 200);
      assert.equal(res.json.averageReadingSeconds, 0, 'P2 没有会话，平均值应为 0');
      assert.equal(res.json.site.readingSeconds, readBaseSeconds + 25);
    });

    await test('第二个会话参与平均：平均值为 (25+15)/2 = 20；站点累计 +40', async () => {
      const res = await read(P1, SID('0002'), 15, { ip: ipB });
      assert.equal(res.status, 200);
      assert.equal(res.json.averageReadingSeconds, 20);
      assert.equal(res.json.site.readingSeconds, readBaseSeconds + 40);
    });

    await test('不同文章分别计算平均时长', async () => {
      const res = await read(P2, SID('0003'), 7, { ip: ipC });
      assert.equal(res.status, 200);
      assert.equal(res.json.averageReadingSeconds, 7);
      assert.equal(res.json.site.readingSeconds, readBaseSeconds + 47);
    });

    await test('seconds = 0 的会话不拉低平均值、不增加时长', async () => {
      const res = await read(P1, SID('0004'), 0, { ip: ipC });
      assert.equal(res.status, 200);
      assert.equal(res.json.averageReadingSeconds, 20);
      assert.equal(res.json.site.readingSeconds, readBaseSeconds + 47);
    });

    await test('seconds 上限 14400 可接受，并计入平均与站点时长', async () => {
      const res = await read(P3, SID('0005'), 14400, { ip: ipD });
      assert.equal(res.status, 200);
      assert.equal(res.json.averageReadingSeconds, 14400);
      assert.equal(res.json.site.readingSeconds, readBaseSeconds + 14447);
    });

    await test('bot 的阅读心跳被过滤，不改变平均与站点时长', async () => {
      const res = await read(P1, SID('bot1'), 999, { ip: ipB, ua: BOT_UA });
      assert.equal(res.status, 200);
      assert.equal(res.json.filtered, true);
      assert.equal(res.json.filter, 'bot');
      assert.equal(res.json.averageReadingSeconds, 20);
      assert.equal(res.json.site.readingSeconds, readBaseSeconds + 14447);
    });

    await test('普通站内路径也能记录阅读时长（只影响站点累计）', async () => {
      const res = await read(SITE_PATH2, SID('site1'), 5, { ip: ipD });
      assert.equal(res.status, 200);
      assert.equal(res.json.averageReadingSeconds, 5);
      assert.equal(res.json.site.readingSeconds, readBaseSeconds + 14452);
    });

    /* ------------------------------------------------------------ */
    section('5. 写接口限流（每 IP 每分钟）');
    await test('visit 同 IP 第 ' + (RATE_LIMIT_VISIT + 1) + ' 次起返回 429，已放行 ' + RATE_LIMIT_VISIT + ' 次', async () => {
      await waitForRateWindow();
      const baseVisits = (await overview({ origin: ORIGIN })).json.site.todayVisits;
      let allowed = 0;
      let limited = 0;
      let firstLimited = null;
      for (let i = 0; i < RATE_LIMIT_VISIT + 5; i++) {
        const res = await visit(SITE_PATH2, { ip: ipRlVisit, origin: ORIGIN });
        if (res.status === 200) {
          allowed += 1;
        } else if (res.status === 429) {
          limited += 1;
          if (!firstLimited) firstLimited = res;
        } else {
          assert.fail('意外状态码 ' + res.status + ' body=' + res.text);
        }
      }
      assert.equal(allowed, RATE_LIMIT_VISIT);
      assert.equal(limited, 5);
      assertError(firstLimited, 429, 'rate_limited');
      assert.equal(firstLimited.headers['access-control-allow-origin'], ORIGIN);
      const retryAfter = Number(firstLimited.headers['retry-after']);
      assert.ok(Number.isInteger(retryAfter) && retryAfter >= 1 && retryAfter <= 60, 'Retry-After 应为 1..60 秒，实际 ' + firstLimited.headers['retry-after']);
      const afterVisits = (await overview({ origin: ORIGIN })).json.site.todayVisits;
      assert.equal(afterVisits, baseVisits + RATE_LIMIT_VISIT, '被限流的请求不应计入访次');
    });

    await test('read 同 IP 第 ' + (RATE_LIMIT_READ + 1) + ' 次起返回 429，已放行 ' + RATE_LIMIT_READ + ' 次', async () => {
      await waitForRateWindow();
      const before = (await overview({ origin: ORIGIN })).json.site.readingSeconds;
      let allowed = 0;
      let limited = 0;
      let firstLimited = null;
      for (let i = 1; i <= RATE_LIMIT_READ + 5; i++) {
        const res = await read(SITE_PATH2, SID('ratelimit'), i, { ip: ipRlRead, origin: ORIGIN });
        if (res.status === 200) {
          allowed += 1;
        } else if (res.status === 429) {
          limited += 1;
          if (!firstLimited) firstLimited = res;
        } else {
          assert.fail('意外状态码 ' + res.status + ' body=' + res.text);
        }
      }
      assert.equal(allowed, RATE_LIMIT_READ);
      assert.equal(limited, 5);
      assertError(firstLimited, 429, 'rate_limited');
      const after = (await overview({ origin: ORIGIN })).json.site.readingSeconds;
      assert.equal(after, before + RATE_LIMIT_READ, '被限流的 read 不应增加阅读时长');
    });

    /* ------------------------------------------------------------ */
    section('5b. 服务端用户配置（不依赖浏览器存储）');
    await test('GET /api/analytics/preferences 新访客返回空配置且 no-store', async () => {
      const res = await client.raw('GET', '/api/analytics/preferences', { origin: ORIGIN, ip: ipPrefsA });
      assert.equal(res.status, 200);
      assert.equal(res.json.ok, true);
      assert.deepEqual(res.json.prefs, {});
      assert.equal(res.headers['cache-control'], 'no-store');
      assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
    });

    await test('POST preferences 合并保存主题/语言/字号/粒子/分页/书签/界面状态', async () => {
      const patch = {
        theme: 'sky', defaultTheme: 'ivory', lang: 'zh', font: 19,
        particles: { speed: 1.4, size: 1.2, count: 5000, color: 'rainbow', mode: 'ink' },
        effects: { ambient: false, pointer: true, particles: true, staticImage: true },
        pager: { pageSize: 50, collapsed: true, autoHide: true, density: 'compact', fontSize: 0.9, buttonSize: 1.1, theme: 'dark' },
        bookmarks: ['/2026/12/13/style-test/', '/about/', '/about/'],
        tocHidden: true,
        viewModes: { posts: 'list', projects: 'grid' },
      };
      const res = await client.raw('POST', '/api/analytics/preferences', { origin: ORIGIN, ip: ipPrefsA, body: { prefs: patch } });
      assert.equal(res.status, 200);
      assert.equal(res.json.ok, true);
      assert.equal(res.json.prefs.theme, 'sky');
      assert.equal(res.json.prefs.defaultTheme, 'ivory');
      assert.equal(res.json.prefs.lang, 'zh');
      assert.equal(res.json.prefs.font, 19);
      assert.deepEqual(res.json.prefs.particles, { speed: 1.4, size: 1.2, count: 5000, color: 'rainbow', mode: 'ink' });
      assert.deepEqual(res.json.prefs.effects, { ambient: false, pointer: true, particles: true, staticImage: true });
      assert.equal(res.json.prefs.pager.pageSize, 50);
      assert.equal(res.json.prefs.pager.collapsed, true);
      assert.equal(res.json.prefs.pager.autoHide, true);
      assert.equal(res.json.prefs.pager.density, 'compact');
      assert.equal(res.json.prefs.pager.fontSize, 0.9);
      assert.equal(res.json.prefs.pager.buttonSize, 1.1);
      assert.equal(res.json.prefs.pager.theme, 'dark');
      assert.deepEqual(res.json.prefs.bookmarks, ['/2026/12/13/style-test/', '/about/']);
      assert.equal(res.json.prefs.tocHidden, true);
      assert.deepEqual(res.json.prefs.viewModes, { posts: 'list', projects: 'grid' });
      assert.equal(res.headers['cache-control'], 'no-store');
      const again = await client.raw('GET', '/api/analytics/preferences', { origin: ORIGIN, ip: ipPrefsA });
      assert.equal(again.status, 200);
      assert.deepEqual(again.json.prefs, res.json.prefs);
      const other = await client.raw('GET', '/api/analytics/preferences', { origin: ORIGIN, ip: ipPrefsB });
      assert.deepEqual(other.json.prefs, {}, '不同 IP 的配置必须隔离');
    });

    await test('POST preferences 拒绝非法结构并忽略/收敛非法字段', async () => {
      const bad = await client.raw('POST', '/api/analytics/preferences', { origin: ORIGIN, ip: ipPrefsA, body: { prefs: 'x' } });
      assertError(bad, 400, 'invalid_preferences');
      const evil = await client.raw('POST', '/api/analytics/preferences', {
        origin: ORIGIN, ip: ipPrefsA,
        body: { prefs: { theme: 'evil', lang: 'xx', font: 99, pager: { pageSize: 99999, fontSize: 9, buttonSize: -3, theme: 'neon', density: 'wide' }, bookmarks: ['https://evil.example', '//evil.example/path', '/\\\\evil', '/a/../b', '/ok/', 123], hacked: 'x', particles: { speed: 99, count: 99999, mode: 'evil', color: 'javascript:' } } },
      });
      assert.equal(evil.status, 200);
      assert.equal(evil.json.prefs.theme, 'sky', '非法主题应保持原值');
      assert.equal(evil.json.prefs.lang, 'zh', '非法语言应保持原值');
      assert.equal(evil.json.prefs.font, 19, '非法字号应保持原值');
      assert.equal(evil.json.prefs.pager.pageSize, 10000);
      assert.equal(evil.json.prefs.pager.fontSize, 1.35);
      assert.equal(evil.json.prefs.pager.buttonSize, 0.75);
      assert.equal(evil.json.prefs.pager.theme, 'dark');
      assert.equal(evil.json.prefs.pager.density, 'compact');
      assert.deepEqual(evil.json.prefs.bookmarks, ['/ok/']);
      assert.equal(evil.json.prefs.hacked, undefined);
      assert.equal(evil.json.prefs.particles.speed, 2.5);
      assert.equal(evil.json.prefs.particles.color, 'rainbow');
      assert.equal(evil.json.prefs.particles.count, 5000);
      assert.equal(evil.json.prefs.particles.mode, 'ink');
    });

    await test('POST preferences 支持 text/plain 简单请求（避免跳转时预检被取消）', async () => {
      const res = await client.raw('POST', '/api/analytics/preferences', {
        origin: ORIGIN, ip: ipPrefsA, contentType: 'text/plain;charset=UTF-8', body: { prefs: { font: 15, particles: { mode: 'feather', count: 4200 } } },
      });
      assert.equal(res.status, 200);
      assert.equal(res.json.ok, true);
      assert.equal(res.json.prefs.font, 15);
      assert.equal(res.json.prefs.particles.mode, 'feather');
      assert.equal(res.json.prefs.particles.count, 4200);
      const other = await client.raw('POST', '/api/analytics/preferences', {
        origin: ORIGIN, ip: ipPrefsA, contentType: 'application/x-www-form-urlencoded', body: 'prefs=x',
      });
      assertError(other, 415, 'unsupported_media_type');
    });

    await test('preferences 遵循 CORS、方法与配置缺失错误', async () => {
      const pre = await client.raw('OPTIONS', '/api/analytics/preferences', { origin: ORIGIN });
      assert.equal(pre.status, 204);
      assert.match(pre.headers['access-control-allow-methods'] || '', /GET/);
      assert.match(pre.headers['access-control-allow-methods'] || '', /POST/);
      const evilOrigin = await client.raw('GET', '/api/analytics/preferences', { origin: BAD_ORIGIN, ip: ipPrefsA });
      assertError(evilOrigin, 403, 'forbidden_origin');
      const put = await client.raw('PUT', '/api/analytics/preferences', { origin: ORIGIN, ip: ipPrefsA, body: {} });
      assertError(put, 405, 'method_not_allowed');
      if (client.mode === 'in-process') {
        const noSalt = await client.raw('GET', '/api/analytics/preferences', { ip: ipPrefsA, env: { ANALYTICS_DB: client.inspect.env.ANALYTICS_DB } });
        assertError(noSalt, 503, 'analytics_unconfigured');
      }
    });

    await test('并发 POST preferences 合并不同字段不丢失更新', async () => {
      const ip = randomIp();
      const [a, b] = await Promise.all([
        client.raw('POST', '/api/analytics/preferences', { origin: ORIGIN, ip, body: { prefs: { theme: 'sky' } } }),
        client.raw('POST', '/api/analytics/preferences', { origin: ORIGIN, ip, body: { prefs: { lang: 'en' } } })
      ]);
      assert.equal(a.status, 200, 'concurrent pref A status');
      assert.equal(b.status, 200, 'concurrent pref B status');
      const saved = await client.raw('GET', '/api/analytics/preferences', { origin: ORIGIN, ip });
      assert.equal(saved.status, 200);
      assert.equal(saved.json.prefs.theme, 'sky', 'theme patch must be retained');
      assert.equal(saved.json.prefs.lang, 'en', 'lang patch must be retained');
    });

    section('6. overview 缓存与 ETag');
    let lastEtag = '';
    await test('overview 带 Cache-Control / ETag，If-None-Match 命中返回 304', async () => {
      const res = await overview({ origin: ORIGIN });
      assert.equal(res.status, 200);
      assert.equal(res.json.ok, true);
      assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
      assert.equal(res.headers.vary, 'Origin');
      assert.match(res.headers['cache-control'] || '', /public/);
      assert.match(res.headers['cache-control'] || '', /max-age=30/);
      assert.match(res.headers['cache-control'] || '', /s-maxage=60/);
      assert.match(res.headers['etag'] || '', /^(?:W\/)?"[0-9a-f]{32}"$/); // 经 CDN 可能转为弱 ETag
      lastEtag = res.headers.etag;

      const cached = await overview({ origin: ORIGIN, headers: { 'If-None-Match': lastEtag } });
      assert.equal(cached.status, 304);
      assert.equal(cached.text, '');
      assert.equal(cached.headers.etag, lastEtag);
      assert.equal(cached.headers['access-control-allow-origin'], ORIGIN);
    });

    await test('HEAD overview 返回 200 无 body 且 ETag 一致', async () => {
      const res = await client.raw('HEAD', '/api/analytics/overview', { origin: ORIGIN });
      assert.equal(res.status, 200);
      assert.equal(res.text, '');
      assert.equal(res.headers.etag, lastEtag);
      assert.match(res.headers['cache-control'] || '', /public/);
    });

    await test('新访问后 ETag 变化，旧 ETag 不再命中 304', async () => {
      await visit(P2, { ip: ipE, origin: ORIGIN });
      const fresh = await overview({ origin: ORIGIN });
      assert.equal(fresh.json.posts[P2], 2);
      assert.notEqual(fresh.headers.etag, lastEtag);
      const stale = await overview({ origin: ORIGIN, headers: { 'If-None-Match': lastEtag } });
      assert.equal(stale.status, 200);
      assert.equal(stale.json.posts[P2], 2);
    });

    /* ------------------------------------------------------------ */
    if (client.mode === 'in-process') {
      section('7. 数据库口径与隐私（仅进程内模式）');
      const db = client.inspect.sqlite;

      await test('任何统计表都不包含原始 IP；visitor_hash 为 64 位十六进制且按 IP 去重', async () => {
        const tables = db
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'analytics_%'")
          .all()
          .map((row) => row.name);
        assert.ok(tables.length >= 8, '应至少创建 8 张 analytics 表，实际 ' + tables.length);
        const rawIps = [ipA, ipB, ipC, ipD, ipE, ipRlVisit, ipRlRead, ipPrefsA, ipPrefsB];
        for (const table of tables) {
          const rows = db.prepare('SELECT * FROM ' + table).all();
          for (const row of rows) {
            const text = JSON.stringify(row);
            for (const ip of rawIps) {
              assert.equal(text.includes(ip), false, table + ' 中出现原始 IP');
            }
          }
        }

        const visitors = db
          .prepare('SELECT visitor_hash FROM analytics_article_visitors WHERE path = ? ORDER BY visitor_hash')
          .all(P1);
        assert.equal(visitors.length, 2, 'P1 总访客应为 ipA + ipB 两人');
        for (const row of visitors) {
          assert.match(row.visitor_hash, /^[0-9a-f]{64}$/);
          assert.notEqual(row.visitor_hash, ipA);
          assert.notEqual(row.visitor_hash, ipB);
        }
        assert.equal(new Set(visitors.map((row) => row.visitor_hash)).size, 2);

        const prefRows = db.prepare('SELECT visitor_hash, prefs_json FROM analytics_user_prefs').all();
        assert.ok(prefRows.length >= 1, '服务端用户配置应已写入');
        for (const row of prefRows) {
          assert.match(row.visitor_hash, /^[0-9a-f]{64}$/);
          assert.equal(row.prefs_json.includes(ipPrefsA), false);
          assert.equal(row.prefs_json.includes(ipPrefsB), false);
        }

        const todayVisitors = db
          .prepare('SELECT COUNT(*) AS c FROM analytics_article_daily_visitors WHERE path = ?')
          .get(P1);
        assert.equal(Number(todayVisitors.c), 2);
        const daily = db.prepare('SELECT visits FROM analytics_article_daily WHERE path = ?').get(P1);
        assert.equal(Number(daily.visits), 3);
        const art = db.prepare('SELECT total_views FROM analytics_articles WHERE path = ?').get(P1);
        assert.equal(Number(art.total_views), 3);
        assert.equal(db.prepare('SELECT * FROM analytics_articles WHERE path = ?').get(BOT_PATH), undefined, 'bot 路径不应建记录');
        assert.equal(db.prepare('SELECT * FROM analytics_articles WHERE path = ?').get(SITE_PATH), undefined, '站内路径不应建文章记录');
      });

      await test('阅读会话按 sessionId 存储最大秒数；site.reading_seconds 等于会话秒数之和', async () => {
        const s1 = db.prepare('SELECT path, seconds FROM analytics_reading_sessions WHERE session_id = ?').get(SID('0001'));
        assert.equal(s1.path, P1);
        assert.equal(Number(s1.seconds), 25);
        const s2 = db.prepare('SELECT path, seconds FROM analytics_reading_sessions WHERE session_id = ?').get(SID('0002'));
        assert.equal(Number(s2.seconds), 15);
        const s4 = db.prepare('SELECT seconds FROM analytics_reading_sessions WHERE session_id = ?').get(SID('0004'));
        assert.equal(Number(s4.seconds), 0);
        const s5 = db.prepare('SELECT path, seconds FROM analytics_reading_sessions WHERE session_id = ?').get(SID('0005'));
        assert.equal(s5.path, P3);
        assert.equal(Number(s5.seconds), 14400);
        assert.equal(db.prepare('SELECT * FROM analytics_reading_sessions WHERE session_id = ?').get(SID('bot1')), undefined, 'bot 心跳不应建会话');

        const sum = db.prepare('SELECT COALESCE(SUM(seconds), 0) AS total FROM analytics_reading_sessions').get();
        const site = db.prepare('SELECT reading_seconds, visits, last_visit_at FROM analytics_site WHERE id = 1').get();
        assert.equal(Number(site.reading_seconds), Number(sum.total), '站点累计阅读时长应等于会话秒数之和');
        assert.ok(Number(site.visits) > 0);
        assert.ok(Number(site.last_visit_at) > 0);
      });

      await test('日期按 Asia/Shanghai 切天（UTC+8）', async () => {
        const shared = client.inspect.shared;
        assert.equal(shared.shanghaiDay(Date.UTC(2026, 11, 14, 15, 59, 59)), '2026-12-14');
        assert.equal(shared.shanghaiDay(Date.UTC(2026, 11, 14, 16, 0, 0)), '2026-12-15');
        assert.equal(shared.shanghaiDay(Date.UTC(2026, 11, 15, 0, 0, 0)), '2026-12-15');
        const days = db.prepare('SELECT DISTINCT day FROM analytics_article_daily').all().map((row) => row.day);
        assert.ok(days.length >= 1);
        for (const day of days) assert.match(day, /^\d{4}-\d{2}-\d{2}$/);
        const today = shared.shanghaiDay(Date.now());
        assert.ok(days.includes(today), '文章按天表应包含今天 ' + today);
      });

      await test('配置缺失：无盐 503 analytics_unconfigured；无 D1 503 analytics_unavailable；未迁移 503 analytics_not_initialized', async () => {
        const d1 = client.inspect.env.ANALYTICS_DB;
        const noSalt = await client.raw('POST', '/api/analytics/visit', {
          body: { path: P1 },
          env: { ANALYTICS_DB: d1 },
        });
        assertError(noSalt, 503, 'analytics_unconfigured');

        const noDb = await client.raw('POST', '/api/analytics/visit', {
          body: { path: P1 },
          env: { ANALYTICS_SALT: TEST_SALT },
        });
        assertError(noDb, 503, 'analytics_unavailable');

        // overview 不需要盐；缺盐时仍可读
        const ovNoSalt = await client.raw('GET', '/api/analytics/overview', { env: { ANALYTICS_DB: d1 } });
        assert.equal(ovNoSalt.status, 200);

        const emptySqlite = new DatabaseSync(':memory:');
        const emptyD1 = makeD1(emptySqlite);
        const emptyEnv = { ANALYTICS_DB: emptyD1, ANALYTICS_SALT: TEST_SALT };
        // 这里故意触发「未迁移」错误，handler 会 console.error；测试期间静音，避免误导性堆栈
        const originalError = console.error;
        console.error = () => {};
        try {
          const notInit = await client.raw('POST', '/api/analytics/visit', { body: { path: P1 }, env: emptyEnv });
          assertError(notInit, 503, 'analytics_not_initialized');
          const ovNotInit = await client.raw('GET', '/api/analytics/overview', { env: emptyEnv });
          assertError(ovNotInit, 503, 'analytics_not_initialized');
        } finally {
          console.error = originalError;
          emptySqlite.close();
        }
      });
    }
  } finally {
    if (typeof client.dispose === 'function') await client.dispose();
  }

  console.log('\n' + '='.repeat(60));
  console.log('通过 ' + passed + ' 项，失败 ' + failures.length + ' 项');
  if (failures.length) {
    console.log('\n失败明细：');
    for (const f of failures) {
      console.log(' - ' + f.name + ' :: ' + String((f.err && f.err.message) || f.err).split('\n')[0]);
    }
    process.exitCode = 1;
  } else {
    console.log('全部通过 ✅');
  }
}

main().catch((err) => {
  console.error('测试脚本异常退出：', err);
  process.exitCode = 1;
});
