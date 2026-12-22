#!/usr/bin/env node
/* 公开账号 API 与私有 GitHub 用户目录存储回归（node:sqlite 模拟 D1，不触达线上） */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  handlePublicAuth,
  hashPassword,
  verifyPassword,
  validatePassword,
  normalizeEmail,
  normalizeUsername,
  isReservedUsername,
  validateUsername,
  DEFAULT_TENANT_ID,
  SESSION_COOKIE_NAME,
  CSRF_HEADER_NAME
} from '../functions/api/public-auth/_core.js';
import {
  createGitHubUserStorage,
  buildUserPath,
  normalizeRelativePath,
  normalizeStorageSegment,
  UserStorageError
} from '../functions/api/public-auth/_storage.js';
import { handleAdmin, ensureSeed } from '../functions/api/admin/_core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TEST_ORIGIN = 'https://lucky95270-blog.pages.dev';
const TEST_SALT = 'public-auth-test-salt-0123456789';
const STRONG_PASSWORD = 'Harbor#92Lamp';
// 仅测试 runtime 使用的内存捕获：生产环境重置链接只交给邮件服务，不写入任何可被 API 读取的表。
const capturedResetLinks = [];
const testRuntime = {
  captureResetLink(link) { capturedResetLinks.push(link); }
};

function exec(sqlite, sql, params = []) {
  const s = String(sql).trim();
  const info = sqlite.prepare(sql).run(...params);
  const isSelect = /^(?:SELECT|PRAGMA|WITH|EXPLAIN)\b/i.test(s);
  if (!isSelect) return { success: true, results: [], meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
  return { success: true, results: sqlite.prepare(sql).all(...params), meta: { changes: 0, last_row_id: 0 } };
}

function makeDb() {
  const sqlite = new DatabaseSync(':memory:');
  const wrap = (sql, params) => ({
    _sql: sql,
    _params: params,
    bind(...args) { return wrap(sql, args); },
    async first(col) {
      const row = sqlite.prepare(sql).get(...params);
      return row === undefined ? null : (col ? row[col] : row);
    },
    async all() { return exec(sqlite, sql, params); },
    async run() { return exec(sqlite, sql, params); }
  });
  const db = {
    sqlite,
    prepare(sql) { return wrap(sql, []); },
    async batch(list) {
      sqlite.exec('BEGIN');
      try {
        const out = list.map((item) => exec(sqlite, item._sql, item._params));
        sqlite.exec('COMMIT');
        return out;
      } catch (error) {
        try { sqlite.exec('ROLLBACK'); } catch (e) {}
        throw error;
      }
    },
    async exec(sql) { sqlite.exec(sql); return { count: 1 }; }
  };
  return db;
}

function migrationFiles() {
  return readdirSync(path.join(ROOT, 'migrations'))
    .filter((name) => /^\d{4}_.*\.sql$/.test(name))
    .sort();
}

function applyMigration(db, name) {
  db.sqlite.exec(readFileSync(path.join(ROOT, 'migrations', name), 'utf8'));
}

function createMigratedDb() {
  const db = makeDb();
  for (const name of migrationFiles()) applyMigration(db, name);
  return db;
}

function makeEnv(db, extra = {}) {
  return {
    ANALYTICS_DB: db,
    PUBLIC_AUTH_SALT: TEST_SALT,
    ANALYTICS_SALT: 'analytics-test-salt-0123456789',
    PUBLIC_SITE_ORIGIN: TEST_ORIGIN,
    ...extra
  };
}

let ipCounter = 10;
function nextIp() {
  ipCounter += 1;
  const third = Math.floor(ipCounter / 250) % 250;
  const fourth = (ipCounter % 250) + 1;
  return `203.0.113.${third}.${fourth}`;
}

const db = createMigratedDb();
const env = makeEnv(db);
await ensureSeed(db, env);
const adminNow = Date.now();
db.sqlite.prepare('INSERT OR IGNORE INTO mt_platform_users (id,name,email,phone,password_hash,role_id,status,must_change_password,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
  .run('p_public_test_admin', '平台测试管理员', 'pubadmin@example.test', '', await hashPassword('Admin#Pass92!'), 'role_platform_super_admin', 'active', 0, 'test', adminNow, adminNow);

let pass = 0;
let fail = 0;
const failures = [];
function assert(condition, message) {
  if (!condition) throw new Error(message || 'assertion failed');
}
function assertEqual(actual, expected, message) {
  if (actual !== expected) throw new Error(`${message || 'not equal'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
async function expectStorageError(fn, code, status, message) {
  try {
    await fn();
  } catch (error) {
    assert(error instanceof UserStorageError, `${message || code}: expected UserStorageError, got ${error}`);
    assertEqual(error.code, code, `${message || code} code`);
    if (status !== undefined) assertEqual(error.status, status, `${message || code} status`);
    assert(!String(error.message).includes('test-secret-token'), 'storage error leaked token');
    return error;
  }
  throw new Error(`${message || code}: expected storage error`);
}
async function test(name, fn) {
  try {
    await fn();
    pass += 1;
    console.log('  ✓ ' + name);
  } catch (error) {
    fail += 1;
    failures.push({ name, error });
    console.log('  ✗ ' + name);
    console.log(String(error.stack || error).split('\n').slice(0, 5).join('\n'));
  }
}

function createSession() {
  return { cookie: '', csrf: '' };
}

function parseSetCookie(response) {
  const raw = response.headers.get('set-cookie') || '';
  if (!raw) return null;
  const parts = raw.split(';').map((part) => part.trim());
  const first = parts[0] || '';
  const eq = first.indexOf('=');
  const name = eq >= 0 ? first.slice(0, eq) : '';
  const value = eq >= 0 ? first.slice(eq + 1) : '';
  const attrs = {};
  for (const part of parts.slice(1)) {
    const index = part.indexOf('=');
    if (index >= 0) attrs[part.slice(0, index).toLowerCase()] = part.slice(index + 1);
    else attrs[part.toLowerCase()] = true;
  }
  return { raw, name, value, attrs, maxAge: Number(attrs['max-age']) };
}

async function callAuth(method, endpoint, body, session, options = {}) {
  const baseUrl = options.baseUrl || TEST_ORIGIN;
  const url = baseUrl + (endpoint.startsWith('/api/') ? endpoint : '/api/public/auth' + endpoint);
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'public-auth-test',
    'CF-Connecting-IP': options.ip || nextIp(),
    Origin: TEST_ORIGIN
  };
  if (session && session.cookie) headers.Cookie = session.cookie;
  if (session && session.csrf && method !== 'GET' && options.sendCsrf !== false) {
    const csrf = Object.prototype.hasOwnProperty.call(options, 'csrf') ? options.csrf : session.csrf;
    if (csrf) headers[CSRF_HEADER_NAME] = csrf;
  }
  Object.assign(headers, options.headers || {});
  if (Object.prototype.hasOwnProperty.call(options, 'origin')) {
    if (options.origin === null) delete headers.Origin;
    else headers.Origin = options.origin;
  }
  let payload;
  if (body !== undefined) payload = options.rawBody ? String(body) : JSON.stringify(body);
  const request = new Request(url, { method, headers, body: payload });
  const response = await handlePublicAuth(request, options.env || env, options.runtime || testRuntime);
  const contentType = response.headers.get('content-type') || '';
  let data;
  if (contentType.includes('application/json')) data = await response.json();
  else data = await response.text();
  const setCookie = parseSetCookie(response);
  if (session && setCookie) {
    if (setCookie.maxAge <= 0) {
      session.cookie = '';
      session.csrf = '';
    } else {
      session.cookie = setCookie.name + '=' + setCookie.value;
    }
  }
  const csrfHeader = response.headers.get('x-csrf-token') || '';
  if (session && csrfHeader) session.csrf = csrfHeader;
  return { status: response.status, data, headers: response.headers, response, setCookie, csrfHeader };
}

async function callAdmin(method, endpoint, body, token, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'admin-isolation-test',
    'CF-Connecting-IP': options.ip || nextIp()
  };
  if (token) headers.Authorization = 'Bearer ' + token;
  const request = new Request('https://lucky95270-blog.pages.dev/api/admin' + endpoint, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const response = await handleAdmin(request, options.env || env);
  const data = (response.headers.get('content-type') || '').includes('json') ? await response.json() : await response.text();
  return { status: response.status, data, headers: response.headers };
}

async function register(email, password = STRONG_PASSWORD, nickname = '测试读者', options = {}) {
  const body = { email, password, nickname };
  if (Object.prototype.hasOwnProperty.call(options, 'username')) body.username = options.username;
  return callAuth('POST', '/register', body, undefined, options);
}

async function login(identifier, password = STRONG_PASSWORD, options = {}) {
  const session = options.session || createSession();
  const body = options.field === 'identifier' ? { identifier, password } : { email: identifier, password };
  const result = await callAuth('POST', '/login', body, session, options);
  result.session = session;
  return result;
}

async function withGlobalFetch(mock, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = mock;
  try { return await fn(); } finally { globalThis.fetch = original; }
}

function userByEmail(email) {
  return db.sqlite.prepare('SELECT * FROM mt_tenant_users WHERE lower(email)=? AND deleted_at IS NULL').get(email.toLowerCase());
}

function latestResetToken(email) {
  const user = userByEmail(email);
  assert(user, 'user missing for reset token');
  const link = capturedResetLinks[capturedResetLinks.length - 1];
  assert(link, 'captured reset link missing');
  const parsed = new URL(link);
  const token = parsed.searchParams.get('public_reset');
  assert(token, 'reset token missing in captured link');
  return { token, link, user };
}

/* ============================================================
 * 认证 API
 * ============================================================ */

await test('迁移可重复执行并写入默认租户与普通用户角色', async () => {
  applyMigration(db, '0004_public_auth.sql');
  applyMigration(db, '0005_public_accounts.sql');
  const tenant = db.sqlite.prepare('SELECT id, slug, status FROM mt_tenants WHERE id=?').get(DEFAULT_TENANT_ID);
  assert(tenant && tenant.slug === 'default' && tenant.status === 'active', 'default tenant missing');
  const roles = db.sqlite.prepare("SELECT role_key, tenant_id, status FROM mt_roles WHERE tenant_id=? AND builtin=1 ORDER BY role_key").all(DEFAULT_TENANT_ID);
  assert(roles.some((r) => r.role_key === 'tenant_reader' && r.status === 'active'), 'tenant_reader missing');
  assert(roles.some((r) => r.role_key === 'tenant_admin' && r.status === 'active'), 'tenant_admin missing');
  const tables = db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((x) => x.name);
  for (const name of ['public_sessions', 'public_password_resets', 'public_auth_rate_limits', 'public_auth_deliveries', 'public_account_names']) assert(tables.includes(name), name + ' missing');
  const indexes = db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type='index'").all().map((x) => x.name);
  assert(indexes.includes('idx_mt_tenant_users_tenant_email_lower'), 'lower(email) index missing');
});

await test('密码强度策略、邮箱规范化与 PBKDF2 哈希格式', async () => {
  assertEqual(normalizeEmail('  Reader.Name+tag@Example.COM  '), 'reader.name+tag@example.com', 'email normalization');
  assertEqual(normalizeEmail('bad..dots@example.com'), '', 'double dot rejected');
  assertEqual(normalizeEmail('no-at.example.com'), '', 'missing @ rejected');
  assertEqual(normalizeEmail('a@localhost'), '', 'domain dot required');

  const short = validatePassword('Ab1!');
  assert(short.ok === false && short.failures.includes('length'), 'short password should fail length');
  const weakMix = validatePassword('alllowercase123');
  assert(weakMix.failures.includes('character_mix'), 'one-class password should fail mix');
  const common = validatePassword('Password123!');
  assert(common.failures.includes('common'), 'common password should be rejected');
  const sequential = validatePassword('Abcdef1!');
  assert(sequential.failures.includes('common'), 'sequential password should be rejected');
  const accountInfo = validatePassword('VioletReader-92!', { email: 'violet.reader@example.test', nickname: 'VioletReader' });
  assert(accountInfo.failures.includes('account_info'), 'account info leak should be rejected');
  const usernameInfo = validatePassword('Alice_Team-92!', { username: 'alice_team' });
  assert(usernameInfo.failures.includes('account_info'), 'username in password should be rejected');
  const blank = validatePassword('        ');
  assert(blank.failures.includes('blank'), 'blank password should be rejected');
  const good = validatePassword(STRONG_PASSWORD, { email: 'reader@example.test', nickname: '读者' });
  assert(good.ok && good.score >= 3 && good.requirements.length === 0, 'strong password should pass');

  const hash1 = await hashPassword(STRONG_PASSWORD);
  const hash2 = await hashPassword(STRONG_PASSWORD);
  assert(/^pbkdf2\$100000\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/.test(hash1), 'unexpected hash format: ' + hash1);
  assert(hash1 !== hash2, 'password salts should be random');
  assert(await verifyPassword(STRONG_PASSWORD, hash1), 'hash should verify');
  assert(!(await verifyPassword('WrongPass#92', hash1)), 'wrong password should not verify');
  assert(!(await verifyPassword(STRONG_PASSWORD, 'plaintext-password')), 'invalid hash should fail closed');

  const username = validateUsername('  Reader_01  ');
  assert(username.ok && username.username === 'Reader_01' && username.usernameLower === 'reader_01', 'username normalization');
  assertEqual(normalizeUsername('Reader_01'), 'Reader_01', 'normalizeUsername valid');
  assertEqual(normalizeUsername('_reader'), '', 'normalizeUsername leading underscore rejected');
  for (const invalid of ['ab', '_reader', 'reader-01', 'reader.name', 'a'.repeat(25), '张三']) {
    const result = validateUsername(invalid);
    assert(!result.ok && result.failures.includes('format'), 'invalid username accepted: ' + invalid);
  }
  for (const reserved of ['Admin', 'LUCKY_95270', 'studio', 'support']) {
    assert(isReservedUsername(reserved), 'reserved username not detected: ' + reserved);
    const result = validateUsername(reserved);
    assert(!result.ok && result.failures.includes('reserved'), 'reserved username accepted: ' + reserved);
  }
});

await test('注册强制默认租户、忽略客户端 tenantId、重复注册保持枚举安全', async () => {
  const email = 'register.owner@example.test';
  const first = await callAuth('POST', '/register', {
    email: '  REGISTER.Owner@Example.TEST ',
    password: STRONG_PASSWORD,
    nickname: '合欢读者',
    tenantId: 'tenant_evil',
    tenant_id: 'tenant_evil'
  });
  assertEqual(first.status, 200, 'register status');
  assert(first.data.ok === true && typeof first.data.message === 'string', 'register response');
  assert(!JSON.stringify(first.data).includes('tenant_evil'), 'response must not echo tenant override');
  const user = userByEmail(email);
  assert(user, 'registered user not found');
  assertEqual(user.tenant_id, DEFAULT_TENANT_ID, 'tenant ownership');
  assertEqual(user.role_id, 'role_tenant_default_reader', 'default role');
  assertEqual(user.user_type, 'reader', 'default user type');
  assert(/^pbkdf2\$100000\$/.test(user.password_hash), 'password should be hashed');
  assert(!user.password_hash.includes(STRONG_PASSWORD), 'password must not be stored plainly');
  assert(db.sqlite.prepare('SELECT COUNT(*) AS c FROM mt_tenant_user_roles WHERE user_id=? AND role_id=?').get(user.id, user.role_id).c === 1, 'role binding missing');

  const duplicate = await callAuth('POST', '/register', {
    email: 'REGISTER.OWNER@example.test',
    password: 'Another#Strong9Pass',
    nickname: '覆盖昵称',
    tenantId: 'tenant_other'
  });
  assertEqual(duplicate.status, first.status, 'duplicate status must match');
  assertEqual(JSON.stringify(duplicate.data), JSON.stringify(first.data), 'duplicate response must be identical');
  const after = userByEmail(email);
  assertEqual(after.password_hash, user.password_hash, 'duplicate register must not change password');
  assertEqual(after.nickname, user.nickname, 'duplicate register must not change nickname');
  assertEqual(db.sqlite.prepare('SELECT COUNT(*) AS c FROM mt_tenant_users WHERE lower(email)=?').get(email).c, 1, 'duplicate user row');

  const other = await register('register.other@example.test');
  assertEqual(JSON.stringify(other.data), JSON.stringify(first.data), 'new and existing registration responses must match');
});

await test('账号名注册校验、大小写不敏感唯一性与邮箱/账号名登录', async () => {
  const legacyEmail = 'legacy.reader@example.test';
  const legacyPassword = 'Legacy#Pass92!';
  const legacyTs = Date.now();
  db.sqlite.prepare('INSERT INTO mt_tenant_users (id, tenant_id, nickname, email, password_hash, role_id, user_type, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run('legacy_public_reader_1', DEFAULT_TENANT_ID, '旧读者', legacyEmail, await hashPassword(legacyPassword), 'role_tenant_default_reader', 'reader', 'active', legacyTs, legacyTs);
  const legacyLogin = await login(legacyEmail, legacyPassword);
  assertEqual(legacyLogin.status, 200, 'legacy user email login');
  assertEqual(legacyLogin.data.user.username, null, 'legacy user must have null username');
  const legacyMe = await callAuth('GET', '/me', undefined, legacyLogin.session);
  assertEqual(legacyMe.status, 200, 'legacy user me');
  assertEqual(legacyMe.data.user.username, null, 'legacy me username');

  const invalidUsernames = ['ab', '_reader', 'reader-01', 'reader.name', 'a'.repeat(25), '张三'];
  for (const [index, invalid] of invalidUsernames.entries()) {
    const email = `username.invalid.${index}@example.test`;
    const response = await register(email, STRONG_PASSWORD, '非法账号名', { username: invalid });
    assertEqual(response.status, 400, 'invalid username status: ' + invalid);
    assertEqual(response.data.error, 'invalid_username', 'invalid username error: ' + invalid);
    assert(!userByEmail(email), 'invalid username must not create user: ' + invalid);
  }
  const numericUsername = await register('username.invalid.number@example.test', STRONG_PASSWORD, '数字账号名', { username: 12345 });
  assertEqual(numericUsername.data.error, 'invalid_username', 'non-string username must be rejected');

  for (const reserved of ['Admin', 'LUCKY_95270', 'studio', 'support']) {
    const email = `username.reserved.${reserved.toLowerCase()}@example.test`;
    const response = await register(email, STRONG_PASSWORD, '保留账号名', { username: reserved });
    assertEqual(response.status, 400, 'reserved username status: ' + reserved);
    assertEqual(response.data.error, 'username_reserved', 'reserved username error: ' + reserved);
    assert(!userByEmail(email), 'reserved username must not create user: ' + reserved);
  }

  const usernamePasswordConflict = await register('username.password@example.test', STRONG_PASSWORD, '密码冲突', { username: 'Harbor' });
  assertEqual(usernamePasswordConflict.data.error, 'weak_password', 'username in password must fail policy');
  assert(usernamePasswordConflict.data.failures.includes('account_info'), 'username password failure reason missing');

  const noUsernameEmail = 'username.optional@example.test';
  assertEqual((await register(noUsernameEmail, STRONG_PASSWORD, '无账号名')).status, 200, 'optional username register');
  const noUsernameUser = userByEmail(noUsernameEmail);
  assertEqual(db.sqlite.prepare('SELECT COUNT(*) AS c FROM public_account_names WHERE user_id=?').get(noUsernameUser.id).c, 0, 'optional username should not create mapping');
  const noUsernameLogin = await login(noUsernameEmail);
  assertEqual(noUsernameLogin.status, 200, 'email-only user login');
  assertEqual(noUsernameLogin.data.user.username, null, 'email-only login username');

  const email = 'username.owner@example.test';
  const username = 'Reader_01';
  const registered = await register(email, STRONG_PASSWORD, '账号名用户', { username });
  assertEqual(registered.status, 200, 'username register status: ' + JSON.stringify(registered.data));
  assert(!JSON.stringify(registered.data).includes(username), 'register response must stay generic');
  const user = userByEmail(email);
  const mapping = db.sqlite.prepare('SELECT * FROM public_account_names WHERE tenant_id=? AND user_id=?').get(DEFAULT_TENANT_ID, user.id);
  assert(mapping, 'username mapping missing');
  assertEqual(mapping.username, username, 'username display case');
  assertEqual(mapping.username_lower, 'reader_01', 'username lower key');
  let dbUniqueRejected = false;
  try {
    db.sqlite.prepare('INSERT INTO public_account_names (tenant_id, user_id, username, username_lower, created_at, updated_at) VALUES (?,?,?,?,?,?)')
      .run(DEFAULT_TENANT_ID, 'duplicate_username_owner', 'READER_01', 'reader_01', Date.now(), Date.now());
  } catch (error) {
    dbUniqueRejected = /unique/i.test(String(error));
  }
  assert(dbUniqueRejected, 'public_account_names must enforce case-insensitive database uniqueness');

  const duplicateUsernameEmail = 'username.other@example.test';
  const duplicateUsername = await register(duplicateUsernameEmail, STRONG_PASSWORD, '另一用户', { username: 'rEaDeR_01' });
  assertEqual(duplicateUsername.status, 409, 'duplicate username status');
  assertEqual(duplicateUsername.data.error, 'username_taken', 'duplicate username error');
  assert(!userByEmail(duplicateUsernameEmail), 'duplicate username must not create user');
  assertEqual(db.sqlite.prepare('SELECT user_id FROM public_account_names WHERE username_lower=?').get('reader_01').user_id, user.id, 'duplicate username must keep original owner');

  const duplicateEmail = await register(email, STRONG_PASSWORD, '覆盖昵称', { username: 'free_reader' });
  const freshRegistration = await register('username.fresh@example.test');
  assertEqual(duplicateEmail.status, 200, 'duplicate email with new username status');
  assertEqual(JSON.stringify(duplicateEmail.data), JSON.stringify(freshRegistration.data), 'duplicate email response should remain generic');
  assertEqual(db.sqlite.prepare('SELECT COUNT(*) AS c FROM public_account_names WHERE username_lower=?').get('free_reader').c, 0, 'duplicate email must not bind a new username');

  const byUsername = await login('rEaDeR_01', STRONG_PASSWORD, { field: 'identifier' });
  assertEqual(byUsername.status, 200, 'login by username should succeed: ' + JSON.stringify(byUsername.data));
  assertEqual(byUsername.data.user.username, username, 'login response username');
  assertEqual(byUsername.data.user.email, email, 'login response email');
  const byUsernameMe = await callAuth('GET', '/me', undefined, byUsername.session);
  assertEqual(byUsernameMe.status, 200, 'me after username login');
  assertEqual(byUsernameMe.data.user.username, username, 'me response username');

  const byLegacyEmailField = await callAuth('POST', '/login', { email: 'reader_01', password: STRONG_PASSWORD });
  assertEqual(byLegacyEmailField.status, 200, 'legacy email field should accept username');
  const byEmailOrUsername = await callAuth('POST', '/login', { emailOrUsername: 'READER_01', password: STRONG_PASSWORD });
  assertEqual(byEmailOrUsername.status, 200, 'emailOrUsername field should accept username');
  const byEmail = await login(email);
  assertEqual(byEmail.status, 200, 'username user should still login by email');
  assertEqual(byEmail.data.user.username, username, 'email login response username');

  const unknownUsername = await login('reader_missing', STRONG_PASSWORD, { field: 'identifier' });
  const wrongUsernamePassword = await login('reader_01', 'Wrong#Pass92!', { field: 'identifier' });
  const unknownEmail = await login('reader.missing@example.test', STRONG_PASSWORD);
  assertEqual(unknownUsername.status, 401, 'unknown username status');
  assertEqual(wrongUsernamePassword.status, 401, 'wrong username password status');
  assertEqual(unknownEmail.status, 401, 'unknown email status');
  assertEqual(JSON.stringify(unknownUsername.data), JSON.stringify(wrongUsernamePassword.data), 'username credential errors must match');
  assertEqual(JSON.stringify(unknownUsername.data), JSON.stringify(unknownEmail.data), 'email/username credential errors must match');
  assertEqual(unknownUsername.data.error, 'invalid_credentials', 'username login error code');
  const storedBuckets = db.sqlite.prepare('SELECT bucket FROM public_auth_rate_limits').all().map((row) => row.bucket)
    .concat(db.sqlite.prepare('SELECT bucket FROM mt_login_attempts').all().map((row) => row.bucket));
  assert(storedBuckets.every((bucket) => !/reader_01|reader_missing/i.test(bucket)), 'login buckets leaked raw username');
});

await test('Cookie 登录、me、CSRF 登出与公开/后台会话物理隔离', async () => {
  const email = 'session.user@example.test';
  const password = 'Session#Pass92!';
  assertEqual((await register(email, password, '会话用户')).status, 200, 'register session user');

  const unknown = await login('nobody@example.test', password);
  const wrong = await login(email, 'Wrong#Pass92!');
  assertEqual(unknown.status, 401, 'unknown user status');
  assertEqual(wrong.status, 401, 'wrong password status');
  assertEqual(JSON.stringify(unknown.data), JSON.stringify(wrong.data), 'enumeration-safe login errors');
  assertEqual(unknown.data.error, 'invalid_credentials', 'login error code');

  const session = createSession();
  const ok = await login(email, password, { session, headers: { 'User-Agent': 'public-auth-test/1.0' } });
  assertEqual(ok.status, 200, 'login should succeed: ' + JSON.stringify(ok.data));
  assert(!Object.prototype.hasOwnProperty.call(ok.data, 'token') && !Object.prototype.hasOwnProperty.call(ok.data, 'tokenType'), 'login response must not return a bearer token');
  assert(!JSON.stringify(ok.data).includes('Bearer'), 'login response must not advertise bearer auth');
  assert(ok.setCookie, 'session cookie missing');
  assertEqual(ok.setCookie.name, SESSION_COOKIE_NAME, 'session cookie name');
  const cookieToken = ok.setCookie.value;
  assert(cookieToken && cookieToken.length >= 40, 'session cookie token missing');
  assertEqual(ok.setCookie.attrs.path, '/', 'cookie path');
  assertEqual(ok.setCookie.attrs.httponly, true, 'cookie must be HttpOnly');
  assertEqual(ok.setCookie.attrs.secure, true, 'cookie must be Secure');
  assertEqual(ok.setCookie.attrs.samesite, 'None', 'cookie must allow cross-site use');
  assert(!('domain' in ok.setCookie.attrs), 'cookie must be host-only');
  assert(ok.setCookie.maxAge > 0, 'cookie max-age missing');
  assert(session.cookie.startsWith(SESSION_COOKIE_NAME + '='), 'cookie jar not populated');
  assert(ok.csrfHeader && ok.csrfHeader === session.csrf, 'csrf response header missing');
  assert(ok.csrfHeader !== cookieToken && !ok.csrfHeader.includes(cookieToken), 'csrf proof must not expose session cookie');
  assertEqual(ok.headers.get('access-control-allow-origin'), TEST_ORIGIN, 'login ACAO');
  assertEqual(ok.headers.get('access-control-allow-credentials'), 'true', 'login must allow credentials');
  assert((ok.headers.get('access-control-expose-headers') || '').toLowerCase().includes('x-csrf-token'), 'csrf header must be readable cross-origin');
  assertEqual(ok.data.user.tenantId, DEFAULT_TENANT_ID, 'login tenant');
  assertEqual(ok.data.user.roleId, 'role_tenant_default_reader', 'login role');
  assert(!('password_hash' in ok.data.user) && !JSON.stringify(ok.data).includes('password_hash'), 'password hash leaked');
  const rawLoginText = JSON.stringify(ok.data);
  assert(!rawLoginText.includes(password), 'raw password leaked');
  assert(!rawLoginText.includes(cookieToken), 'raw session cookie leaked in login body');

  const stored = db.sqlite.prepare('SELECT * FROM public_sessions WHERE user_id=?').get(ok.data.user.id);
  assert(stored && stored.token_hash !== cookieToken && stored.token_hash.length === 64, 'session cookie token should be stored as sha256');
  assert(!JSON.stringify(stored).includes(cookieToken), 'raw session token stored in database');
  assertEqual(db.sqlite.prepare('SELECT COUNT(*) AS c FROM mt_sessions WHERE user_id=?').get(ok.data.user.id).c, 0, 'public login must not create admin session');

  const me = await callAuth('GET', '/me', undefined, session);
  assertEqual(me.status, 200, 'me status');
  assertEqual(me.data.user.email, email, 'me email');
  assertEqual(me.data.tenant.id, DEFAULT_TENANT_ID, 'me tenant');
  assertEqual(me.data.session.expiresAt, ok.data.expiresAt, 'me expiry');
  assertEqual(me.csrfHeader, ok.csrfHeader, 'csrf token must be stable for the session');
  assert(me.setCookie && me.setCookie.attrs.httponly === true && me.setCookie.attrs.samesite === 'None', 'me should refresh the HttpOnly cookie');
  assertEqual((await callAuth('GET', '/me')).status, 401, 'missing cookie');
  const invalidSession = createSession();
  invalidSession.cookie = SESSION_COOKIE_NAME + '=not-a-real-token-000000000000000000000000';
  assertEqual((await callAuth('GET', '/me', undefined, invalidSession)).status, 401, 'invalid cookie');
  assertEqual((await callAuth('GET', '/me', undefined, undefined, { headers: { Authorization: 'Bearer ' + cookieToken } })).status, 401, 'bearer token must not authenticate public API');

  const adminWithPublic = await callAdmin('GET', '/auth/me', undefined, cookieToken);
  assertEqual(adminWithPublic.status, 401, 'public token must not authenticate admin API');

  const adminLogin = await callAdmin('POST', '/auth/login', { email, password });
  assertEqual(adminLogin.status, 401, 'public reader must not be able to log in to admin API');
  assertEqual(db.sqlite.prepare('SELECT COUNT(*) AS c FROM mt_sessions WHERE user_id=?').get(ok.data.user.id).c, 0, 'public reader must not receive admin session');
  const realAdminLogin = await callAdmin('POST', '/auth/login', { email: 'pubadmin@example.test', password: 'Admin#Pass92!' });
  assertEqual(realAdminLogin.status, 200, 'platform admin login for isolation test: ' + JSON.stringify(realAdminLogin.data));
  assert(realAdminLogin.data.token, 'admin token missing');
  assertEqual((await callAuth('GET', '/me', undefined, undefined, { headers: { Authorization: 'Bearer ' + realAdminLogin.data.token } })).status, 401, 'admin token must not authenticate public API');

  const noCsrf = await callAuth('POST', '/logout', {}, session, { sendCsrf: false });
  assertEqual(noCsrf.status, 403, 'logout without CSRF must fail');
  assertEqual(noCsrf.data.error, 'csrf_required', 'missing CSRF error');
  assertEqual((await callAuth('GET', '/me', undefined, session)).status, 200, 'missing CSRF must not revoke session');
  const wrongCsrf = await callAuth('POST', '/logout', {}, session, { csrf: 'wrong-csrf-token' });
  assertEqual(wrongCsrf.status, 403, 'logout with wrong CSRF must fail');
  assertEqual(wrongCsrf.data.error, 'csrf_invalid', 'invalid CSRF error');
  assertEqual((await callAuth('GET', '/me', undefined, session)).status, 200, 'invalid CSRF must not revoke session');

  const oldCookie = session.cookie;
  const logout = await callAuth('POST', '/logout', {}, session);
  assertEqual(logout.status, 200, 'logout status');
  assert(logout.setCookie && logout.setCookie.maxAge === 0, 'logout must clear session cookie');
  assertEqual(logout.setCookie.attrs.httponly, true, 'cleared cookie remains HttpOnly');
  assertEqual(logout.setCookie.attrs.secure, true, 'cleared cookie remains Secure');
  assertEqual(logout.setCookie.attrs.samesite, 'None', 'cleared cookie remains SameSite=None');
  assertEqual(session.cookie, '', 'cookie jar must be cleared after logout');
  const revokedSession = createSession();
  revokedSession.cookie = oldCookie;
  assertEqual((await callAuth('GET', '/me', undefined, revokedSession)).status, 401, 'logged out cookie');
  assertEqual((await callAuth('POST', '/logout', {}, createSession())).status, 200, 'idempotent logout');

  const expiring = await login(email, password);
  db.sqlite.prepare('UPDATE public_sessions SET expires_at=? WHERE user_id=? AND revoked_at IS NULL').run(Date.now() - 1000, ok.data.user.id);
  assertEqual((await callAuth('GET', '/me', undefined, expiring.session)).status, 401, 'expired cookie session');
});

await test('公开账号修改密码校验旧密码、CSRF并撤销其他会话', async () => {
  const email = 'change.pwd@example.test';
  const oldPwd = 'Harbor#92Lamp';
  const newPwd = 'NewHarbor#93Lamp';
  const reg = await register(email, oldPwd, '改密用户');
  assertEqual(reg.status, 200, 'register for change password');
  const a = await login(email, oldPwd);
  const b = await login(email, oldPwd);
  assertEqual(a.status, 200, 'login session A');
  assertEqual(b.status, 200, 'login session B');
  const sessionA = a.session; const sessionB = b.session;
  const noCsrf = await callAuth('POST', '/change-password', { oldPassword: oldPwd, newPassword: newPwd }, sessionA, { sendCsrf: false });
  assertEqual(noCsrf.status, 403, 'change password without csrf');
  assertEqual(noCsrf.data.error, 'csrf_required', 'change password csrf error');
  const wrongOld = await callAuth('POST', '/change-password', { oldPassword: 'Wrong#Pass92!', newPassword: newPwd }, sessionA);
  assertEqual(wrongOld.status, 400, 'wrong old password');
  assertEqual(wrongOld.data.error, 'old_password_invalid', 'wrong old password code');
  const reuse = await callAuth('POST', '/change-password', { oldPassword: oldPwd, newPassword: oldPwd }, sessionA);
  assertEqual(reuse.status, 400, 'password reuse rejected');
  assertEqual(reuse.data.error, 'password_reuse', 'password reuse code');
  const weak = await callAuth('POST', '/change-password', { oldPassword: oldPwd, newPassword: '12345678' }, sessionA);
  assertEqual(weak.status, 400, 'weak new password');
  assertEqual(weak.data.error, 'weak_password', 'weak new password code');
  const changeUser = userByEmail(email);
  const nowCp = Date.now();
  db.sqlite.prepare('INSERT INTO public_password_resets (id, tenant_id, user_id, token_hash, expires_at, used_at, created_at, requested_ip_hash) VALUES (?,?,?,?,?,NULL,?,?)').run('cp-pub-' + nowCp, changeUser.tenant_id, changeUser.id, 'cp-pub-hash-' + nowCp, nowCp + 3600000, nowCp, 'test');
  db.sqlite.prepare('INSERT INTO mt_password_resets (id, scope, user_id, token_hash, expires_at, used_at, created_at) VALUES (?,?,?,?,?,NULL,?)').run('cp-legacy-' + nowCp, 'tenant', changeUser.id, 'cp-legacy-hash-' + nowCp, nowCp + 3600000, nowCp);
  const ok = await callAuth('POST', '/change-password', { oldPassword: oldPwd, newPassword: newPwd }, sessionA);
  assertEqual(ok.status, 200, 'change password success');
  assert(db.sqlite.prepare('SELECT used_at FROM public_password_resets WHERE id=?').get('cp-pub-' + nowCp).used_at, 'change password must invalidate public reset tokens');
  assert(db.sqlite.prepare('SELECT used_at FROM mt_password_resets WHERE id=?').get('cp-legacy-' + nowCp).used_at, 'change password must invalidate legacy reset tokens');
  const meA = await callAuth('GET', '/me', undefined, sessionA);
  assertEqual(meA.status, 200, 'current session remains valid');
  const meB = await callAuth('GET', '/me', undefined, sessionB);
  assertEqual(meB.status, 401, 'other session must be revoked');
  const oldLogin = await login(email, oldPwd);
  assertEqual(oldLogin.status, 401, 'old password must not login');
  const newLogin = await login(email, newPwd);
  assertEqual(newLogin.status, 200, 'new password must login');
});

await test('公开重置密码作废遗留管理员重置令牌', async () => {
  const email = 'reset.legacy@example.test';
  const pwd = 'Harbor#92Lamp';
  const reg = await register(email, pwd, '重置令牌用户');
  assertEqual(reg.status, 200, 'register reset token user');
  const forgot = await callAuth('POST', '/forgot-password', { email }, undefined);
  assertEqual(forgot.status, 200, 'forgot password for legacy token test');
  const { token, user } = latestResetToken(email);
  const ts = Date.now();
  db.sqlite.prepare('INSERT INTO mt_password_resets (id, scope, user_id, token_hash, expires_at, used_at, created_at) VALUES (?,?,?,?,?,NULL,?)').run('reset-legacy-' + ts, 'tenant', user.id, 'reset-legacy-hash-' + ts, ts + 3600000, ts);
  db.sqlite.prepare('INSERT INTO public_password_resets (id, tenant_id, user_id, token_hash, expires_at, used_at, created_at, requested_ip_hash) VALUES (?,?,?,?,?,NULL,?,?)').run('reset-other-' + ts, user.tenant_id, user.id, 'reset-other-hash-' + ts, ts + 3600000, ts, 'test');
  const activityBefore = db.sqlite.prepare('SELECT updated_at FROM mt_tenant_users WHERE id=?').get(user.id).updated_at;
  const beforeLogin = await login(email, pwd);
  assertEqual(beforeLogin.status, 200, 'login before reset success');
  assertEqual(db.sqlite.prepare('SELECT updated_at FROM mt_tenant_users WHERE id=?').get(user.id).updated_at, activityBefore, 'public login must not bump user CAS updated_at');
  const reuseReset = await callAuth('POST', '/reset-password', { token, password: pwd }, undefined);
  assertEqual(reuseReset.status, 400, 'reset to current password must fail');
  assertEqual(reuseReset.data.error, 'password_reuse', 'reset reuse error code');
  const reset = await callAuth('POST', '/reset-password', { token, password: 'ResetHarbor#94Lamp' }, undefined);
  assertEqual(reset.status, 200, 'public reset password success');
  assert(db.sqlite.prepare('SELECT used_at FROM mt_password_resets WHERE id=?').get('reset-legacy-' + ts).used_at, 'public reset must invalidate legacy admin reset tokens');
  assert(db.sqlite.prepare('SELECT used_at FROM public_password_resets WHERE id=?').get('reset-other-' + ts).used_at, 'public reset must invalidate other public reset tokens');
});

await test('公开账号修改密码接口按用户限流', async () => {
  const email = 'change.limit@example.test';
  const pwd = 'Harbor#92Lamp';
  const reg = await register(email, pwd, '改密限流用户');
  assertEqual(reg.status, 200, 'register change limit user');
  const logged = await login(email, pwd);
  assertEqual(logged.status, 200, 'login change limit user');
  const limitEnv = makeEnv(db, { PUBLIC_AUTH_CHANGE_PASSWORD_LIMIT: '1', PUBLIC_AUTH_CHANGE_PASSWORD_WINDOW_SEC: '900' });
  const first = await callAuth('POST', '/change-password', { oldPassword: 'Wrong#Pass92!', newPassword: 'NewHarbor#93Lamp' }, logged.session, { env: limitEnv });
  assertEqual(first.status, 400, 'first wrong old password');
  assertEqual(first.data.error, 'old_password_invalid', 'first wrong old password code');
  const second = await callAuth('POST', '/change-password', { oldPassword: 'Wrong#Pass92!', newPassword: 'NewHarbor#93Lamp' }, logged.session, { env: limitEnv });
  assertEqual(second.status, 429, 'second change password attempt should be limited');
  assertEqual(second.data.error, 'too_many_attempts', 'change password rate limit code');
  assert(Number(second.data.retryAfter) >= 1, 'change password rate limit retryAfter');
});

await test('公开账号 /me 返回真实角色名称', async () => {
  const email = 'role.name@example.test';
  const reg = await register(email, STRONG_PASSWORD, '角色名称用户');
  assertEqual(reg.status, 200, 'register role name user');
  const logged = await login(email, STRONG_PASSWORD);
  assertEqual(logged.status, 200, 'login role name user');
  const me = await callAuth('GET', '/me', undefined, logged.session);
  assertEqual(me.status, 200, 'me role name');
  const user = userByEmail(email);
  const role = db.sqlite.prepare('SELECT name FROM mt_roles WHERE id=? AND tenant_id=?').get(user.role_id, user.tenant_id);
  assert(role && role.name, 'role fixture missing');
  assertEqual(me.data.user.roleName, role.name, '/me must return actual role name');
});

await test('Studio 公开账号面板不存储会话令牌并携带 Cookie/CSRF 凭据', async () => {
  const source = readFileSync(path.join(ROOT, 'assets/studio/public-auth.js'), 'utf8');
  assert(!source.includes('sessionStorage'), 'public auth panel must not use sessionStorage');
  assert(!source.includes('localStorage'), 'public auth panel must not use localStorage');
  assert(!source.includes('studio_public_auth_token'), 'legacy public-auth token storage key must be removed');
  assert(!source.includes('Authorization'), 'public auth panel must not send an Authorization header');
  assert(!source.includes('Bearer'), 'public auth panel must not use Bearer auth');
  assert(source.includes("credentials: 'include'"), 'public auth panel must send cookies cross-origin');
  assert(source.includes('X-CSRF-Token'), 'public auth panel must send the CSRF header');
  assert(source.includes("api('/me')"), 'public auth panel must restore sessions through /me');
  assert(source.includes("api('/logout'"), 'public auth panel must revoke cookie sessions through /logout');
  assert(source.includes('name="username"'), 'register form must include a username input');
  assert(source.includes('name="identifier"'), 'login form must include an email-or-username input');
  assert(source.includes('邮箱或账号名'), 'login form must explain that email or username is accepted');
  assert(source.includes('body.username = username'), 'register request must send the optional username');
  assert(source.includes("error.code === 'storage_rate_limited' || error.code === 'too_many_attempts'"), 'storage rate limit must handle too_many_attempts');
  assert(source.includes('body: entry.sha ? { sha: entry.sha } : undefined'), 'article delete must pass list sha to avoid deleting newer versions');
  assert(source.includes('storage_validation_failed:') && source.includes('storage_not_file:') && source.includes('storage_invalid_json:'), 'public storage error map must cover storage validation/file codes');
  const coreSource = readFileSync(path.join(ROOT, 'functions/api/public-auth/_core.js'), 'utf8');
  const errorMapMatch = source.match(/var ERROR_TEXT = \{([\s\S]*?)\};/);
  assert(errorMapMatch, 'public auth ERROR_TEXT map not found');
  const errorKeys = new Set(Array.from(errorMapMatch[1].matchAll(/([a-z0-9_]+):\s*'/g)).map((m) => m[1]));
  const backendCodes = new Set(Array.from(coreSource.matchAll(/fail\([^,]+,\s*'([a-z0-9_]+)'/g)).map((m) => m[1]));
  const missingCodes = Array.from(backendCodes).filter((c) => !errorKeys.has(c)).sort();
  assert(missingCodes.length === 0, 'missing public auth error translations: ' + missingCodes.join(','));
  assert(source.includes('id="pa-change-password-form"') && source.includes("api('/change-password'"), 'public account panel must expose change password');
  assert(source.includes('password_change_required:') && source.includes('mustChangePassword') && source.includes("mustChange ? '' : articleWorkspaceMarkup()"), 'public account panel must enforce initial password change before article workspace');
});

await test('登录失败锁定、成功清零与固定窗口限流', async () => {
  const email = 'lock.user@example.test';
  const password = 'Locking#Pass92!';
  await register(email, password, '锁定用户');
  const lockEnv = makeEnv(db, {
    PUBLIC_AUTH_LOGIN_FAIL_MAX: '3',
    PUBLIC_AUTH_LOGIN_LOCK_SEC: '60',
    PUBLIC_AUTH_LOGIN_IP_LIMIT: '100',
    PUBLIC_AUTH_LOGIN_EMAIL_LIMIT: '100'
  });
  const ip = '198.51.100.21';
  for (let i = 0; i < 3; i += 1) {
    const r = await login(email, 'Wrong#Pass92!', { env: lockEnv, ip });
    assertEqual(r.status, 401, 'failure attempt ' + i);
  }
  const emailConc = 'concurrent.lock@example.test';
  await register(emailConc, password, '并发锁定用户');
  const burst = await Promise.all(Array.from({ length: 8 }, () => login(emailConc, 'Wrong#Pass92!', { env: lockEnv, ip: '198.51.100.77' })));
  assert(burst.every((r) => r.status === 401 || r.status === 429), 'concurrent public failures must return 401/429');
  assert(burst.filter((r) => r.status === 401).length <= 3, 'atomic public limiter must allow at most maxFailures password checks');
  assert(burst.some((r) => r.status === 429), 'concurrent public burst must lock immediately');
  assertEqual((await login(emailConc, password, { env: lockEnv, ip: '198.51.100.77' })).status, 429, 'concurrent public lock blocks valid password');
  const blocked = await login(email, password, { env: lockEnv, ip });
  assertEqual(blocked.status, 429, 'fourth attempt should be locked');
  assertEqual(blocked.data.error, 'too_many_attempts', 'lock error code');
  assert(Number(blocked.headers.get('retry-after')) >= 1, 'Retry-After header missing');
  assert(blocked.data.retryAfter >= 1, 'retryAfter body missing');

  db.sqlite.prepare("UPDATE mt_login_attempts SET locked_until=? WHERE bucket LIKE 'pub-login:%'").run(Date.now() - 1000);
  assertEqual((await login(email, password, { env: lockEnv, ip })).status, 200, 'login after lock expiry');

  const email2 = 'clear.user@example.test';
  await register(email2, password, '清零用户');
  assertEqual((await login(email2, 'Bad#Pass92!', { env: lockEnv, ip })).status, 401, 'failure before success');
  assertEqual((await login(email2, password, { env: lockEnv, ip })).status, 200, 'success clears failures');
  assertEqual((await login(email2, 'Bad#Pass92!', { env: lockEnv, ip })).status, 401, 'failure after success should not lock');

  const ipEnv = makeEnv(db, {
    PUBLIC_AUTH_LOGIN_FAIL_MAX: '100',
    PUBLIC_AUTH_LOGIN_IP_LIMIT: '2',
    PUBLIC_AUTH_LOGIN_EMAIL_LIMIT: '100'
  });
  const limitedIp = '198.51.100.88';
  assertEqual((await login('missing-a@example.test', password, { env: ipEnv, ip: limitedIp })).status, 401, 'ip limit request 1');
  assertEqual((await login('missing-b@example.test', password, { env: ipEnv, ip: limitedIp })).status, 401, 'ip limit request 2');
  const limited = await login('missing-c@example.test', password, { env: ipEnv, ip: limitedIp });
  assertEqual(limited.status, 429, 'ip limit request 3');
  assert(Number(limited.headers.get('retry-after')) >= 1, 'ip limit Retry-After');
  const buckets = db.sqlite.prepare('SELECT bucket FROM public_auth_rate_limits').all().map((r) => r.bucket);
  assert(buckets.every((b) => !b.includes(limitedIp) && !b.includes('missing-c@example.test')), 'rate bucket leaked raw ip/email');

  const saltIp = '198.51.100.201';
  const saltEmail = 'salt.scope@example.test';
  const saltEnvA = makeEnv(db, { PUBLIC_AUTH_LOGIN_IP_LIMIT: '1', PUBLIC_AUTH_LOGIN_EMAIL_LIMIT: '1', PUBLIC_AUTH_LOGIN_FAIL_MAX: '100' });
  const saltEnvB = makeEnv(db, { PUBLIC_AUTH_SALT: 'public-auth-test-salt-second-9876', PUBLIC_AUTH_LOGIN_IP_LIMIT: '1', PUBLIC_AUTH_LOGIN_EMAIL_LIMIT: '1', PUBLIC_AUTH_LOGIN_FAIL_MAX: '100' });
  assertEqual((await login(saltEmail, password, { env: saltEnvA, ip: saltIp })).status, 401, 'salt A first request');
  assertEqual((await login(saltEmail, password, { env: saltEnvA, ip: saltIp })).status, 429, 'salt A second request blocked');
  assertEqual((await login(saltEmail, password, { env: saltEnvB, ip: saltIp })).status, 401, 'different salt should use a different hashed bucket');
});

await test('并发登录失败计数原子化且不触发 500', async () => {
  const email = 'concurrent-lock@example.test';
  const password = 'Concurrent#92Lock';
  await register(email, password, '并发锁用户');
  const raceEnv = makeEnv(db, {
    PUBLIC_AUTH_LOGIN_FAIL_MAX: '3',
    PUBLIC_AUTH_LOGIN_LOCK_SEC: '60',
    PUBLIC_AUTH_LOGIN_IP_LIMIT: '100',
    PUBLIC_AUTH_LOGIN_EMAIL_LIMIT: '100'
  });
  const ip = '198.51.100.222';
  const attempts = await Promise.all([0, 1, 2, 3, 4].map(() => login(email, 'Wrong#Pass92!', { env: raceEnv, ip })));
  assert(attempts.every((r) => r.status === 401 || r.status === 429), 'concurrent failures must return 401/429 only, got ' + JSON.stringify(attempts.map((r) => r.status)));
  const locked = await login(email, password, { env: raceEnv, ip });
  assertEqual(locked.status, 429, 'account must be locked after concurrent failures');
  assertEqual(locked.data.error, 'too_many_attempts', 'concurrent lock error code');
});

await test('注册/找回限流与枚举防护响应保持一致', async () => {
  const registerEnv = makeEnv(db, { PUBLIC_AUTH_REGISTER_IP_LIMIT: '2', PUBLIC_AUTH_REGISTER_WINDOW_SEC: '60' });
  const ip = '198.51.100.150';
  assertEqual((await register('reg.limit1@example.test', STRONG_PASSWORD, '一', { env: registerEnv, ip })).status, 200, 'register limit 1');
  assertEqual((await register('reg.limit2@example.test', STRONG_PASSWORD, '二', { env: registerEnv, ip })).status, 200, 'register limit 2');
  const regBlocked = await register('reg.limit3@example.test', STRONG_PASSWORD, '三', { env: registerEnv, ip });
  assertEqual(regBlocked.status, 429, 'register limit 3');
  assert(Number(regBlocked.headers.get('retry-after')) >= 1, 'register Retry-After');

  const email = 'forgot.limit@example.test';
  await register(email, STRONG_PASSWORD, '找回限流用户');
  const forgotEnv = makeEnv(db, {
    PUBLIC_AUTH_FORGOT_IP_LIMIT: '2',
    PUBLIC_AUTH_FORGOT_EMAIL_LIMIT: '100',
    PUBLIC_AUTH_FORGOT_WINDOW_SEC: '60'
  });
  const forgotIp = '198.51.100.151';
  assertEqual((await callAuth('POST', '/forgot-password', { email: 'forgot.one@example.test' }, undefined, { env: forgotEnv, ip: forgotIp })).status, 200, 'forgot ip 1');
  assertEqual((await callAuth('POST', '/forgot-password', { email: 'forgot.two@example.test' }, undefined, { env: forgotEnv, ip: forgotIp })).status, 200, 'forgot ip 2');
  const forgotBlocked = await callAuth('POST', '/forgot-password', { email: 'forgot.three@example.test' }, undefined, { env: forgotEnv, ip: forgotIp });
  assertEqual(forgotBlocked.status, 429, 'forgot ip 3');

  const enumEnv = makeEnv(db, { PUBLIC_AUTH_FORGOT_IP_LIMIT: '100', PUBLIC_AUTH_FORGOT_EMAIL_LIMIT: '1' });
  const known1 = await callAuth('POST', '/forgot-password', { email }, undefined, { env: enumEnv, ip: '198.51.100.152' });
  const known2 = await callAuth('POST', '/forgot-password', { email }, undefined, { env: enumEnv, ip: '198.51.100.153' });
  const unknown = await callAuth('POST', '/forgot-password', { email: 'forgot.unknown@example.test' }, undefined, { env: enumEnv, ip: '198.51.100.154' });
  assertEqual(known1.status, 200, 'known forgot 1');
  assertEqual(known2.status, 200, 'known forgot 2');
  assertEqual(unknown.status, 200, 'unknown forgot');
  assertEqual(JSON.stringify(known2.data), JSON.stringify(unknown.data), 'forgot responses must be identical');
  const user = userByEmail(email);
  assertEqual(db.sqlite.prepare('SELECT COUNT(*) AS c FROM public_password_resets WHERE user_id=?').get(user.id).c, 1, 'email limit should create only one reset token');
});

await test('找回密码令牌一次性、过期、重发失效与提升会话撤销', async () => {
  const email = 'reset.user@example.test';
  const originalPassword = 'Reset#OldPass92!';
  const newPassword = 'Reset#NewPass92!';
  await register(email, originalPassword, '重置用户');
  const oldSession = await login(email, originalPassword);
  assertEqual(oldSession.status, 200, 'login before reset');
  const adminLogin = await callAdmin('POST', '/auth/login', { email, password: originalPassword });
  assertEqual(adminLogin.status, 401, 'public reader admin login must stay blocked before reset');
  const resetEnv = makeEnv(db, {
    PUBLIC_AUTH_FORGOT_EMAIL_LIMIT: '10',
    PUBLIC_AUTH_FORGOT_IP_LIMIT: '100',
    PUBLIC_AUTH_FORGOT_EMAIL_WINDOW_SEC: '3600',
    PUBLIC_AUTH_RESET_IP_LIMIT: '100'
  });

  const existingForgot = await callAuth('POST', '/forgot-password', { email }, undefined, { env: resetEnv, ip: nextIp() });
  const unknownForgot = await callAuth('POST', '/forgot-password', { email: 'reset.nobody@example.test' }, undefined, { env: resetEnv, ip: nextIp() });
  assertEqual(JSON.stringify(existingForgot.data), JSON.stringify(unknownForgot.data), 'forgot enumeration protection');
  const first = latestResetToken(email);
  assert(first.link.startsWith(TEST_ORIGIN + '/studio/?public_reset='), 'reset link base: ' + first.link);
  const tokenRow = db.sqlite.prepare('SELECT * FROM public_password_resets WHERE user_id=? ORDER BY rowid DESC LIMIT 1').get(first.user.id);
  assert(tokenRow.token_hash !== first.token && tokenRow.token_hash.length === 64, 'reset token should be stored as hash');
  assertEqual(tokenRow.used_at, null, 'new reset token should be unused');

  const weak = await callAuth('POST', '/reset-password', { token: first.token, password: 'weakpassword' }, undefined, { env: resetEnv, ip: nextIp() });
  assertEqual(weak.status, 400, 'weak reset password should fail');
  assertEqual(weak.data.error, 'weak_password', 'weak reset error');
  assertEqual(db.sqlite.prepare('SELECT used_at FROM public_password_resets WHERE token_hash=?').get(tokenRow.token_hash).used_at, null, 'weak password must not consume token');

  // 密码重置只能吊销同一租户的管理端会话，不能误伤同 user_id 的其他租户测试数据。
  const resetTenant = db.sqlite.prepare('SELECT tenant_id FROM mt_tenant_users WHERE id=?').get(first.user.id).tenant_id;
  const sessionNow = Date.now();
  db.sqlite.prepare('INSERT INTO mt_sessions (token_hash, user_type, user_id, tenant_id, expires_at, revoked_at, created_at) VALUES (?,?,?,?,?,?,?)').run('reset-same-tenant-session', 'tenant', first.user.id, resetTenant, sessionNow + 600000, null, sessionNow);
  db.sqlite.prepare('INSERT INTO mt_sessions (token_hash, user_type, user_id, tenant_id, expires_at, revoked_at, created_at) VALUES (?,?,?,?,?,?,?)').run('reset-other-tenant-session', 'tenant', first.user.id, 'other-tenant', sessionNow + 600000, null, sessionNow);

  const reset = await callAuth('POST', '/reset-password', { token: first.token, newPassword }, undefined, { env: resetEnv, ip: nextIp() });
  assertEqual(reset.status, 200, 'reset should succeed: ' + JSON.stringify(reset.data));
  assert(reset.setCookie && reset.setCookie.maxAge === 0, 'successful reset must clear the session cookie');
  assert(db.sqlite.prepare('SELECT used_at FROM public_password_resets WHERE token_hash=?').get(tokenRow.token_hash).used_at > 0, 'token should be consumed');
  assertEqual((await login(email, originalPassword, { env: resetEnv })).status, 401, 'old password must fail');
  assertEqual((await login(email, newPassword, { env: resetEnv })).status, 200, 'new password must work');
  assertEqual((await callAuth('GET', '/me', undefined, oldSession.session)).status, 401, 'public sessions should be revoked after reset');
  assert(db.sqlite.prepare("SELECT revoked_at FROM mt_sessions WHERE token_hash='reset-same-tenant-session'").get().revoked_at > 0, 'same-tenant admin sessions should be revoked after reset');
  assertEqual(db.sqlite.prepare("SELECT revoked_at FROM mt_sessions WHERE token_hash='reset-other-tenant-session'").get().revoked_at, null, 'other-tenant sessions must not be revoked');
  const adminSession = db.sqlite.prepare("SELECT revoked_at FROM mt_sessions WHERE user_id=? AND user_type='tenant' AND token_hash NOT IN ('reset-same-tenant-session','reset-other-tenant-session') ORDER BY rowid DESC LIMIT 1").get(first.user.id);
  assert(!adminSession, 'public readers must not have admin sessions to revoke');

  const reused = await callAuth('POST', '/reset-password', { token: first.token, password: 'Reset#ThirdPass92!' }, undefined, { env: resetEnv, ip: nextIp() });
  assertEqual(reused.status, 400, 'reset token reuse');
  assertEqual(reused.data.error, 'invalid_or_expired_token', 'reset reuse error');

  await callAuth('POST', '/forgot-password', { email }, undefined, { env: resetEnv, ip: nextIp() });
  const second = latestResetToken(email);
  db.sqlite.prepare('UPDATE public_password_resets SET expires_at=? WHERE token_hash=(SELECT token_hash FROM public_password_resets WHERE user_id=? ORDER BY rowid DESC LIMIT 1)').run(Date.now() - 1000, first.user.id);
  const expired = await callAuth('POST', '/reset-password', { token: second.token, password: 'Reset#FourthPass92!' }, undefined, { env: resetEnv, ip: nextIp() });
  assertEqual(expired.status, 400, 'expired reset token');
  assertEqual(expired.data.error, 'invalid_or_expired_token', 'expired reset error');

  await callAuth('POST', '/forgot-password', { email }, undefined, { env: resetEnv, ip: nextIp() });
  const thirdToken = latestResetToken(email).token;
  await callAuth('POST', '/forgot-password', { email }, undefined, { env: resetEnv, ip: nextIp() });
  const fourthToken = latestResetToken(email).token;
  const superseded = await callAuth('POST', '/reset-password', { token: thirdToken, password: 'Reset#FifthPass92!' }, undefined, { env: resetEnv, ip: nextIp() });
  assertEqual(superseded.status, 400, 'reissued reset should invalidate earlier token');
  assertEqual((await callAuth('POST', '/reset-password', { token: fourthToken, password: 'Reset#FifthPass92!' }, undefined, { env: resetEnv, ip: nextIp() })).status, 200, 'latest reset token should work');
});

await test('并发找回密码仅保留一个有效重置令牌', async () => {
  const email = 'concurrent.reset@example.test';
  const oldPassword = 'Harbor#92Lamp';
  const newPassword = 'Lantern#84Cloud';
  await register(email, oldPassword, '并发重置用户');
  const before = capturedResetLinks.length;
  const [f1, f2] = await Promise.all([
    callAuth('POST', '/forgot-password', { email }),
    callAuth('POST', '/forgot-password', { email })
  ]);
  assertEqual(f1.status, 200, 'forgot 1 status');
  assertEqual(f2.status, 200, 'forgot 2 status');
  const links = capturedResetLinks.slice(before);
  assertEqual(links.length, 2, 'two reset links expected');
  const tokens = links.map((link) => new URL(link).searchParams.get('public_reset'));
  assert(tokens.every(Boolean), 'reset tokens missing');
  const results = await Promise.all(tokens.map((token) => callAuth('POST', '/reset-password', { token, password: newPassword })));
  const okCount = results.filter((r) => r.status === 200).length;
  const badCount = results.filter((r) => r.status === 400 && r.data && r.data.error === 'invalid_or_expired_token').length;
  assertEqual(okCount, 1, 'exactly one reset token may remain valid');
  assertEqual(badCount, 1, 'the older invalidated token must be rejected');
});

await test('公开配置端点与 Turnstile 显式降级/失败关闭', async () => {
  const defaultConfig = await callAuth('GET', '/config');
  assertEqual(defaultConfig.status, 200, 'config status');
  assertEqual(defaultConfig.data.verification.provider, 'turnstile', 'verification provider');
  assertEqual(defaultConfig.data.verification.mode, 'auto', 'verification default mode');
  assertEqual(defaultConfig.data.verification.state, 'degraded', 'auto without config should degrade');
  assertEqual(defaultConfig.data.verification.enforced, false, 'degraded must not enforce');
  assertEqual(defaultConfig.data.verification.degraded, true, 'degraded flag');
  assertEqual(defaultConfig.data.emailDelivery.state, 'degraded', 'email fallback status');
  assertEqual(defaultConfig.data.emailDelivery.queuedFallback, false, 'queued fallback must be disabled for reset links');

  const degradedEmail = 'turnstile.degraded@example.test';
  const degraded = await register(degradedEmail, STRONG_PASSWORD, '降级读者', { ip: nextIp() });
  assertEqual(degraded.status, 200, 'degraded register status');
  assertEqual(degraded.headers.get('x-public-auth-verification'), 'degraded', 'degraded response header');
  assert(userByEmail(degradedEmail), 'degraded register should still work in auto mode');

  const requiredEnv = makeEnv(db, { PUBLIC_AUTH_VERIFICATION_MODE: 'required' });
  const requiredConfig = await callAuth('GET', '/config', undefined, undefined, { env: requiredEnv });
  assertEqual(requiredConfig.data.verification.state, 'misconfigured', 'required without secret is misconfigured');
  assertEqual(requiredConfig.data.verification.misconfigured, true, 'misconfigured flag');
  const requiredEmail = 'turnstile.required@example.test';
  const requiredRegister = await callAuth('POST', '/register', { email: requiredEmail, password: STRONG_PASSWORD, nickname: '必填验证' }, undefined, { env: requiredEnv, ip: nextIp() });
  assertEqual(requiredRegister.status, 503, 'misconfigured register status');
  assertEqual(requiredRegister.data.error, 'verification_unconfigured', 'misconfigured register code');
  assert(!userByEmail(requiredEmail), 'misconfigured verification must fail closed');
  const requiredForgot = await callAuth('POST', '/forgot-password', { email: 'forgot.required@example.test' }, undefined, { env: requiredEnv, ip: nextIp() });
  assertEqual(requiredForgot.status, 503, 'misconfigured forgot status');
  assertEqual(requiredForgot.data.error, 'verification_unconfigured', 'misconfigured forgot code');

  const invalidModeEnv = makeEnv(db, { PUBLIC_AUTH_VERIFICATION_MODE: 'unexpected-mode' });
  assertEqual((await callAuth('GET', '/config', undefined, undefined, { env: invalidModeEnv })).data.verification.state, 'misconfigured', 'unknown mode must fail closed');

  let fetchCalls = 0;
  await withGlobalFetch(async () => {
    fetchCalls += 1;
    throw new Error('off mode must not call fetch');
  }, async () => {
    const offEnv = makeEnv(db, {
      PUBLIC_AUTH_VERIFICATION_MODE: 'off',
      PUBLIC_AUTH_TURNSTILE_SECRET: 'turnstile-secret-off-123',
      PUBLIC_AUTH_TURNSTILE_SITE_KEY: 'turnstile-sitekey-off-123'
    });
    const offConfig = await callAuth('GET', '/config', undefined, undefined, { env: offEnv });
    assertEqual(offConfig.data.verification.state, 'disabled', 'off mode config state');
    assertEqual(offConfig.data.verification.siteKey, '', 'off mode must not expose site key');
    const offRegister = await register('turnstile.off@example.test', STRONG_PASSWORD, '关闭验证', { env: offEnv, ip: nextIp() });
    assertEqual(offRegister.status, 200, 'off mode register');
    assertEqual(offRegister.headers.get('x-public-auth-verification'), 'disabled', 'off mode header');
    assertEqual(fetchCalls, 0, 'off mode should not call Turnstile');
  });
});

await test('Turnstile 强制校验、动作绑定、上游故障与密钥防泄漏', async () => {
  const secret = 'turnstile-secret-test-only-123';
  const siteKey = 'turnstile-site-key-test-456';
  const tsEnv = makeEnv(db, {
    PUBLIC_AUTH_VERIFICATION_MODE: 'required',
    PUBLIC_AUTH_TURNSTILE_SECRET: secret,
    PUBLIC_AUTH_TURNSTILE_SITE_KEY: siteKey,
    PUBLIC_AUTH_REGISTER_IP_LIMIT: '100',
    PUBLIC_AUTH_FORGOT_IP_LIMIT: '100',
    PUBLIC_AUTH_FORGOT_EMAIL_LIMIT: '100'
  });
  const calls = [];
  let upstream = 'ok';
  await withGlobalFetch(async (url, init) => {
    const params = new URLSearchParams(String(init.body || ''));
    calls.push({ url: String(url), method: init.method, headers: init.headers || {}, params });
    if (upstream === 'network') throw new TypeError('network down');
    if (upstream === 'http500') return new Response('bad gateway', { status: 500 });
    const token = params.get('response');
    if (token === 'good-register') return new Response(JSON.stringify({ success: true, action: 'public_register' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (token === 'good-forgot') return new Response(JSON.stringify({ success: true, action: 'public_forgot' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (token === 'wrong-action') return new Response(JSON.stringify({ success: true, action: 'other' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }, async () => {
    const config = await callAuth('GET', '/config', undefined, undefined, { env: tsEnv });
    assertEqual(config.status, 200, 'enforced config status');
    assertEqual(config.data.verification.state, 'enforced', 'enforced config state');
    assertEqual(config.data.verification.siteKey, siteKey, 'public site key');
    assert(!JSON.stringify(config.data).includes(secret), 'Turnstile secret must never be exposed');

    const missingEmail = 'turnstile.missing@example.test';
    const missing = await register(missingEmail, STRONG_PASSWORD, '缺少验证', { env: tsEnv, ip: nextIp() });
    assertEqual(missing.status, 400, 'missing token status');
    assertEqual(missing.data.error, 'verification_required', 'missing token code');
    assert(!userByEmail(missingEmail), 'missing token must not create user');
    assertEqual(calls.length, 0, 'missing token must not call siteverify');

    const invalidEmail = 'turnstile.invalid@example.test';
    const invalid = await callAuth('POST', '/register', { email: invalidEmail, password: STRONG_PASSWORD, nickname: '错误验证', turnstileToken: 'bad-token' }, undefined, { env: tsEnv, ip: '198.51.100.211' });
    assertEqual(invalid.status, 400, 'invalid token status');
    assertEqual(invalid.data.error, 'verification_failed', 'invalid token code');
    assert(!userByEmail(invalidEmail), 'invalid token must not create user');
    const invalidCall = calls.at(-1);
    assertEqual(invalidCall.url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify', 'siteverify url');
    assertEqual(invalidCall.method, 'POST', 'siteverify method');
    assert((invalidCall.headers['Content-Type'] || '').includes('application/x-www-form-urlencoded'), 'siteverify content type');
    assertEqual(invalidCall.params.get('secret'), secret, 'siteverify secret');
    assertEqual(invalidCall.params.get('response'), 'bad-token', 'siteverify response');
    assertEqual(invalidCall.params.get('remoteip'), '198.51.100.211', 'siteverify remoteip');
    assert(!JSON.stringify(invalid.data).includes(secret), 'secret leaked in failure response');

    const wrongActionEmail = 'turnstile.action@example.test';
    const wrongAction = await callAuth('POST', '/register', { email: wrongActionEmail, password: STRONG_PASSWORD, nickname: '动作错误', turnstileToken: 'wrong-action' }, undefined, { env: tsEnv, ip: nextIp() });
    assertEqual(wrongAction.status, 400, 'wrong action status');
    assertEqual(wrongAction.data.error, 'verification_failed', 'wrong action code');
    assert(!userByEmail(wrongActionEmail), 'wrong action must not create user');

    upstream = 'http500';
    const upstreamEmail = 'turnstile.upstream@example.test';
    const upstreamFail = await callAuth('POST', '/register', { email: upstreamEmail, password: STRONG_PASSWORD, nickname: '上游错误', turnstileToken: 'good-register' }, undefined, { env: tsEnv, ip: nextIp() });
    assertEqual(upstreamFail.status, 503, 'upstream status');
    assertEqual(upstreamFail.data.error, 'verification_unavailable', 'upstream code');
    assert(!userByEmail(upstreamEmail), 'upstream failure must not create user');

    upstream = 'network';
    const networkFail = await callAuth('POST', '/register', { email: 'turnstile.network@example.test', password: STRONG_PASSWORD, nickname: '网络错误', turnstileToken: 'good-register' }, undefined, { env: tsEnv, ip: nextIp() });
    assertEqual(networkFail.status, 503, 'network status');
    assertEqual(networkFail.data.error, 'verification_unavailable', 'network code');
    upstream = 'ok';

    const validEmail = 'turnstile.valid@example.test';
    const valid = await callAuth('POST', '/register', { email: validEmail, password: STRONG_PASSWORD, nickname: '通过验证', turnstileToken: 'good-register' }, undefined, { env: tsEnv, ip: nextIp() });
    assertEqual(valid.status, 200, 'valid Turnstile register: ' + JSON.stringify(valid.data));
    assertEqual(valid.headers.get('x-public-auth-verification'), 'enforced', 'enforced response header');
    assert(userByEmail(validEmail), 'valid token should create user');
    assert(!JSON.stringify(valid.data).includes(secret) && !JSON.stringify(valid.data).includes('good-register'), 'valid response leaked secret or token');

    const user = userByEmail(validEmail);
    const beforeNotifications = db.sqlite.prepare('SELECT COUNT(*) AS c FROM mt_notifications WHERE user_id=?').get(user.id).c;
    const beforeCaptured = capturedResetLinks.length;
    const forgotMissing = await callAuth('POST', '/forgot-password', { email: validEmail }, undefined, { env: tsEnv, ip: nextIp() });
    assertEqual(forgotMissing.status, 400, 'forgot missing token status');
    assertEqual(forgotMissing.data.error, 'verification_required', 'forgot missing token code');
    assertEqual(capturedResetLinks.length, beforeCaptured, 'forgot missing token must not issue reset link');

    const forgotWrongAction = await callAuth('POST', '/forgot-password', { email: validEmail, turnstileToken: 'good-register' }, undefined, { env: tsEnv, ip: nextIp() });
    assertEqual(forgotWrongAction.status, 400, 'forgot wrong action status');
    assertEqual(forgotWrongAction.data.error, 'verification_failed', 'forgot wrong action code');
    assertEqual(capturedResetLinks.length, beforeCaptured, 'forgot wrong action must not issue reset link');

    const forgotValid = await callAuth('POST', '/forgot-password', { email: validEmail, turnstileToken: 'good-forgot' }, undefined, { env: tsEnv, ip: nextIp() });
    assertEqual(forgotValid.status, 200, 'forgot valid token status');
    assertEqual(forgotValid.headers.get('x-public-auth-verification'), 'enforced', 'forgot enforced header');
    assertEqual(capturedResetLinks.length, beforeCaptured + 1, 'forgot valid token should issue reset link');
    assertEqual(db.sqlite.prepare('SELECT COUNT(*) AS c FROM mt_notifications WHERE user_id=?').get(user.id).c, beforeNotifications, 'forgot must not store reset link in notifications');
    assert(!JSON.stringify(forgotValid.data).includes(secret), 'forgot response leaked secret');
  });
});

await test('找回密码可选 Resend 投递、失败回退与链接清理', async () => {
  const queuedEmail = 'resend.queued@example.test';
  const successEmail = 'resend.success@example.test';
  const failedEmail = 'resend.failed@example.test';
  assertEqual((await register(queuedEmail, STRONG_PASSWORD, '排队用户')).status, 200, 'register queued user');
  assertEqual((await register(successEmail, STRONG_PASSWORD, '投递用户')).status, 200, 'register success user');
  assertEqual((await register(failedEmail, STRONG_PASSWORD, '失败用户')).status, 200, 'register failed user');
  const queuedUser = userByEmail(queuedEmail);
  const successUser = userByEmail(successEmail);
  const failedUser = userByEmail(failedEmail);

  const limits = {
    PUBLIC_AUTH_FORGOT_IP_LIMIT: '100',
    PUBLIC_AUTH_FORGOT_EMAIL_LIMIT: '100',
    PUBLIC_AUTH_FORGOT_EMAIL_WINDOW_SEC: '3600'
  };
  const queuedEnv = makeEnv(db, { ...limits, PUBLIC_AUTH_EMAIL_PROVIDER: 'resend' });
  const queuedConfig = await callAuth('GET', '/config', undefined, undefined, { env: queuedEnv });
  assertEqual(queuedConfig.data.emailDelivery.state, 'misconfigured', 'explicit resend without secret is misconfigured');
  const queuedCaptured = capturedResetLinks.length;
  const queuedForgot = await callAuth('POST', '/forgot-password', { email: queuedEmail }, undefined, { env: queuedEnv, ip: nextIp(), runtime: {} });
  assertEqual(queuedForgot.status, 503, 'forgot without working mail delivery must fail explicitly');
  assertEqual(queuedForgot.data.error, 'email_unavailable', 'forgot without mail delivery error');
  assertEqual(capturedResetLinks.length, queuedCaptured, 'misconfigured mail must not issue visible reset link');
  const queuedNotice = db.sqlite.prepare("SELECT * FROM mt_notifications WHERE user_id=? AND type='public_password_reset'").get(queuedUser.id);
  assert(!queuedNotice, 'reset link must never be queued into notifications');

  const resendEnv = makeEnv(db, {
    ...limits,
    PUBLIC_AUTH_EMAIL_PROVIDER: 'resend',
    PUBLIC_AUTH_RESEND_API_KEY: 're_test_secret_key_123',
    PUBLIC_AUTH_EMAIL_FROM: '硅上微光 <no-reply@example.test>',
    PUBLIC_AUTH_EMAIL_REPLY_TO: 'support@example.test'
  });
  const sent = [];
  let scheduled = null;
  const runtime = {
    waitUntil: function (promise) {
      scheduled = Promise.resolve(promise);
    }
  };
  await withGlobalFetch(async (url, init) => {
    sent.push({ url: String(url), init, headers: init.headers || {}, body: JSON.parse(String(init.body || '{}')) });
    return new Response(JSON.stringify({ id: 'email_test_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }, async () => {
    const successForgot = await callAuth('POST', '/forgot-password', { email: successEmail }, undefined, { env: resendEnv, ip: nextIp(), runtime });
    assertEqual(successForgot.status, 200, 'resend forgot status');
    assert(scheduled, 'resend delivery should be scheduled with waitUntil');
    await scheduled;
    assertEqual(sent.length, 1, 'resend should be called once');
    const call = sent[0];
    assertEqual(call.url, 'https://api.resend.com/emails', 'resend endpoint');
    assertEqual(call.init.method, 'POST', 'resend method');
    assertEqual(call.headers.Authorization, 'Bearer re_test_secret_key_123', 'resend authorization header');
    assertEqual(call.body.from, '硅上微光 <no-reply@example.test>', 'resend from');
    assertEqual(call.body.to[0], successEmail, 'resend recipient');
    assertEqual(call.body.reply_to, 'support@example.test', 'resend reply_to');
    assert(typeof call.body.subject === 'string' && call.body.subject.length > 0, 'resend subject');
    const linkMatch = /(https:\/\/lucky95270-blog\.pages\.dev\/studio\/\?public_reset=[^\s]+)/.exec(call.body.text || '');
    assert(linkMatch, 'resend body missing reset link');
    const sentToken = new URL(linkMatch[1]).searchParams.get('public_reset');
    assert(sentToken, 'reset token missing from resend link');
    assert(!JSON.stringify(successForgot.data).includes(sentToken), 'forgot response leaked reset token');
    assert(!JSON.stringify(successForgot.data).includes('re_test_secret_key_123'), 'forgot response leaked API key');

    const sentDelivery = db.sqlite.prepare('SELECT * FROM public_auth_deliveries WHERE user_id=? ORDER BY rowid DESC LIMIT 1').get(successUser.id);
    assert(sentDelivery, 'sent delivery record missing');
    assertEqual(sentDelivery.status, 'sent', 'sent delivery status');
    assertEqual(sentDelivery.provider, 'resend', 'sent delivery provider');
    assertEqual(sentDelivery.error_code, '', 'sent delivery error');
    assert(!JSON.stringify(sentDelivery).includes(sentToken), 'delivery record must not store reset token');
    const sentNotice = db.sqlite.prepare("SELECT * FROM mt_notifications WHERE user_id=? AND type='public_password_reset'").get(successUser.id);
    assert(!sentNotice, 'sent reset link must never be stored in notifications');

    const reset = await callAuth('POST', '/reset-password', { token: sentToken, password: 'Resend#NewPass92!' }, undefined, { env: resendEnv, ip: nextIp() });
    assertEqual(reset.status, 200, 'reset token from delivered email should work');
  });

  let failureScheduled = null;
  await withGlobalFetch(async () => new Response('upstream failure', { status: 500 }), async () => {
    const failedForgot = await callAuth('POST', '/forgot-password', { email: failedEmail }, undefined, { env: resendEnv, ip: nextIp(), runtime: { waitUntil: function (p) { failureScheduled = Promise.resolve(p); } } });
    assertEqual(failedForgot.status, 200, 'failed resend still returns generic success');
    assert(failureScheduled, 'failed delivery should still be scheduled');
    await failureScheduled;
  });
  const failedDelivery = db.sqlite.prepare('SELECT * FROM public_auth_deliveries WHERE user_id=? ORDER BY rowid DESC LIMIT 1').get(failedUser.id);
  assertEqual(failedDelivery.status, 'failed', 'failed delivery status');
  assertEqual(failedDelivery.error_code, 'http_500', 'failed delivery reason');
  const failedNotice = db.sqlite.prepare("SELECT * FROM mt_notifications WHERE user_id=? AND type='public_password_reset'").get(failedUser.id);
  assert(!failedNotice, 'failed delivery must not keep reset link in notifications');
  assert(!JSON.stringify(failedDelivery).includes('public_reset='), 'failed delivery must not store reset link');
});

await test('参数校验、方法/CORS/响应头、CORS 来源与未初始化状态', async () => {
  assertEqual((await callAuth('POST', '/register', { password: STRONG_PASSWORD })).data.error, 'email_required', 'register email required');
  assertEqual((await callAuth('POST', '/register', { email: 'not-an-email', password: STRONG_PASSWORD })).data.error, 'invalid_email', 'register invalid email');
  assertEqual((await callAuth('POST', '/register', { email: 'validation@example.test' })).data.error, 'password_required', 'register password required');
  const weak = await callAuth('POST', '/register', { email: 'validation@example.test', password: 'abc' });
  assertEqual(weak.status, 400, 'weak register status');
  assertEqual(weak.data.error, 'weak_password', 'weak register error');
  assert(Array.isArray(weak.data.failures) && weak.data.failures.includes('length'), 'weak register failures');
  assert(Array.isArray(weak.data.requirements) && weak.data.requirements.length >= 1, 'weak register requirements');
  assertEqual((await callAuth('POST', '/login', { email: 'x@example.test' })).data.error, 'email_password_required', 'login required');
  assertEqual((await callAuth('POST', '/login', { email: 'bad@', password: 'x' })).data.error, 'invalid_email', 'login invalid email');
  assertEqual((await callAuth('POST', '/login', { email: 'bad address', password: 'x' })).data.error, 'invalid_username', 'login invalid username');
  assertEqual((await callAuth('POST', '/forgot-password', {})).data.error, 'email_required', 'forgot required');
  assertEqual((await callAuth('POST', '/forgot-password', { email: 'bad' })).data.error, 'invalid_email', 'forgot invalid');
  assertEqual((await callAuth('POST', '/reset-password', { password: STRONG_PASSWORD })).data.error, 'token_required', 'reset token required');
  assertEqual((await callAuth('POST', '/reset-password', { token: 'x' })).data.error, 'password_required', 'reset password required');

  const getLogin = await callAuth('GET', '/login');
  assertEqual(getLogin.status, 405, 'GET login status');
  assert((getLogin.headers.get('allow') || '').includes('POST'), 'Allow header missing');
  const postMe = await callAuth('POST', '/me', {});
  assertEqual(postMe.status, 405, 'POST me status');
  assertEqual((await callAuth('GET', '/unknown')).status, 404, 'unknown route');
  const root = await callAuth('GET', '/api/public/auth');
  assertEqual(root.status, 200, 'root endpoint');
  assert(root.data.endpoints && root.data.endpoints.login, 'root endpoints missing');
  assertEqual((await callAuth('GET', '/api/public-auth/health')).status, 200, 'alias route health');

  const preflight = await callAuth('OPTIONS', '/login', undefined, undefined, { headers: { 'Access-Control-Request-Method': 'POST' } });
  assertEqual(preflight.status, 204, 'preflight status');
  assertEqual(preflight.headers.get('access-control-allow-origin'), TEST_ORIGIN, 'preflight ACAO');
  assertEqual(preflight.headers.get('access-control-allow-credentials'), 'true', 'preflight credentials');
  assert((preflight.headers.get('access-control-allow-methods') || '').includes('POST'), 'preflight methods');
  assert((preflight.headers.get('access-control-allow-headers') || '').includes('Content-Type'), 'preflight headers');
  assert((preflight.headers.get('access-control-allow-headers') || '').includes(CSRF_HEADER_NAME), 'preflight CSRF header');

  const disallowed = await callAuth('GET', '/health', undefined, undefined, { origin: 'https://evil.example' });
  assertEqual(disallowed.status, 403, 'disallowed origin');
  assertEqual(disallowed.data.error, 'forbidden_origin', 'disallowed origin code');
  assertEqual(disallowed.headers.get('access-control-allow-origin'), null, 'disallowed origin must not get ACAO');
  assertEqual(disallowed.headers.get('access-control-allow-credentials'), null, 'disallowed origin must not get ACAC');
  const disallowedPreflight = await callAuth('OPTIONS', '/login', undefined, undefined, { origin: 'https://evil.example' });
  assertEqual(disallowedPreflight.status, 403, 'disallowed preflight');
  const disallowedLogin = await callAuth('POST', '/login', { email: 'nobody@example.test', password: STRONG_PASSWORD }, undefined, { origin: 'https://evil.example' });
  assertEqual(disallowedLogin.status, 403, 'disallowed origin login');
  assert(!disallowedLogin.setCookie, 'disallowed origin must not receive a session cookie');
  const noOrigin = await callAuth('GET', '/health', undefined, undefined, { origin: null });
  assertEqual(noOrigin.status, 200, 'no Origin should be allowed');
  assertEqual(noOrigin.headers.get('access-control-allow-origin'), null, 'no Origin must not get ACAO');
  assertEqual(noOrigin.headers.get('access-control-allow-credentials'), null, 'no Origin must not get ACAC');
  const noOriginPost = await callAuth('POST', '/login', { identifier: 'nobody@example.test', password: STRONG_PASSWORD }, undefined, { origin: null });
  assertEqual(noOriginPost.status, 403, 'POST without Origin must be rejected');
  assertEqual(noOriginPost.data.error, 'forbidden_origin', 'POST without Origin error code');
  assert(!noOriginPost.setCookie, 'POST without Origin must not issue cookie');
  const noOriginLogout = await callAuth('POST', '/logout', {}, undefined, { origin: null });
  assertEqual(noOriginLogout.status, 403, 'logout POST without Origin must be rejected');

  const extraOriginEnv = makeEnv(db, { PUBLIC_AUTH_ALLOWED_ORIGINS: 'https://preview.example.test' });
  assertEqual((await callAuth('GET', '/health', undefined, undefined, { origin: 'https://preview.example.test', env: extraOriginEnv })).status, 200, 'configured extra origin');
  const sameOrigin = await callAuth('GET', '/health', undefined, undefined, { baseUrl: 'https://blog.custom.test', origin: 'https://blog.custom.test' });
  assertEqual(sameOrigin.status, 200, 'same-origin custom host');

  const githubOrigin = 'https://lucky95270.github.io';
  const githubSession = createSession();
  const githubLogin = await login('session.user@example.test', 'Session#Pass92!', { session: githubSession, origin: githubOrigin });
  assertEqual(githubLogin.status, 200, 'github pages cross-origin login');
  assertEqual(githubLogin.headers.get('access-control-allow-origin'), githubOrigin, 'github pages ACAO');
  assertEqual(githubLogin.headers.get('access-control-allow-credentials'), 'true', 'github pages login credentials');
  assert(githubLogin.setCookie && githubLogin.setCookie.attrs.httponly === true && githubLogin.setCookie.attrs.samesite === 'None', 'github pages login cookie');
  const githubMe = await callAuth('GET', '/me', undefined, githubSession, { origin: githubOrigin });
  assertEqual(githubMe.status, 200, 'github pages cross-origin me');
  assertEqual(githubMe.headers.get('access-control-allow-origin'), githubOrigin, 'github pages me ACAO');
  assertEqual(githubMe.headers.get('access-control-allow-credentials'), 'true', 'github pages me credentials');
  const githubLogout = await callAuth('POST', '/logout', {}, githubSession, { origin: githubOrigin });
  assertEqual(githubLogout.status, 200, 'github pages cross-origin logout');
  assert(githubLogout.setCookie && githubLogout.setCookie.maxAge === 0, 'github pages logout clears cookie');

  const ok = await callAuth('POST', '/login', { email: 'nobody@example.test', password: STRONG_PASSWORD });
  assertEqual(ok.headers.get('cache-control'), 'no-store', 'no-store header');
  assertEqual(ok.headers.get('x-content-type-options'), 'nosniff', 'nosniff header');
  assertEqual(ok.headers.get('referrer-policy'), 'no-referrer', 'referrer policy');
  assertEqual(ok.headers.get('access-control-allow-origin'), TEST_ORIGIN, 'login ACAO');
  assertEqual(ok.headers.get('access-control-allow-credentials'), 'true', 'login credentials');
  assertEqual(ok.headers.get('vary'), 'Origin', 'Vary Origin');

  const textPlain = await callAuth('POST', '/login', JSON.stringify({ email: 'nobody@example.test', password: STRONG_PASSWORD }), undefined, { rawBody: true, headers: { 'Content-Type': 'text/plain' } });
  assertEqual(textPlain.status, 415, 'non-JSON content type must be rejected');
  assertEqual(textPlain.data.error, 'unsupported_media_type', 'non-JSON content type error');
  assertEqual((await callAuth('POST', '/login', '{not-json', undefined, { rawBody: true })).data.error, 'invalid_json', 'invalid JSON');
  assertEqual((await callAuth('POST', '/login', '[]', undefined, { rawBody: true })).data.error, 'invalid_body', 'array body');
  assertEqual((await callAuth('POST', '/login', JSON.stringify({ email: 'a@b.test', password: 'x'.repeat(70 * 1024) }), undefined, { rawBody: true })).status, 413, 'oversized body');

  const noDb = await callAuth('POST', '/login', { email: 'x@example.test', password: STRONG_PASSWORD }, undefined, { env: { PUBLIC_AUTH_SALT: TEST_SALT } });
  assertEqual(noDb.status, 503, 'missing database status');
  assertEqual(noDb.data.error, 'database_unavailable', 'missing database code');
  const noSalt = await callAuth('POST', '/login', { email: 'x@example.test', password: STRONG_PASSWORD }, undefined, { env: { ANALYTICS_DB: db, PUBLIC_AUTH_SALT: '' } });
  assertEqual(noSalt.status, 503, 'missing salt status');
  assertEqual(noSalt.data.error, 'public_auth_unconfigured', 'missing salt code');

  const emptyDb = makeDb();
  const uninitialized = await callAuth('POST', '/register', { email: 'init@example.test', password: STRONG_PASSWORD }, undefined, { env: makeEnv(emptyDb) });
  assertEqual(uninitialized.status, 503, 'uninitialized database status');
  assertEqual(uninitialized.data.error, 'public_auth_not_initialized', 'uninitialized database code');
});

await test('封禁用户、停用租户与公开会话状态复核', async () => {
  const email = 'status.user@example.test';
  const password = 'Status#Pass92!';
  await register(email, password, '状态用户');
  const logged = await login(email, password);
  assertEqual(logged.status, 200, 'status user login');
  const user = userByEmail(email);
  db.sqlite.prepare("UPDATE mt_tenant_users SET status='banned' WHERE id=?").run(user.id);
  assertEqual((await callAuth('GET', '/me', undefined, logged.session)).status, 401, 'banned user session');
  const bannedLogin = await login(email, password);
  assertEqual(bannedLogin.status, 401, 'banned user login status');
  assertEqual(bannedLogin.data.error, 'invalid_credentials', 'banned user login should not enumerate');

  db.sqlite.prepare("UPDATE mt_tenant_users SET status='active' WHERE id=?").run(user.id);
  db.sqlite.prepare("UPDATE mt_tenants SET status='suspended' WHERE id=?").run(DEFAULT_TENANT_ID);
  assertEqual((await callAuth('GET', '/me', undefined, logged.session)).status, 401, 'suspended tenant session');
  const suspendedLogin = await login(email, password);
  assertEqual(suspendedLogin.status, 503, 'suspended tenant login');
  assertEqual(suspendedLogin.data.error, 'service_unavailable', 'suspended tenant login code');
  const suspendedRegister = await register('status.new@example.test', password);
  assertEqual(suspendedRegister.status, 503, 'suspended tenant register');
  const suspendedForgot = await callAuth('POST', '/forgot-password', { email });
  assertEqual(suspendedForgot.status, 200, 'suspended tenant forgot remains generic');
  db.sqlite.prepare("UPDATE mt_tenants SET status='expired' WHERE id=?").run(DEFAULT_TENANT_ID);
  assertEqual((await callAuth('GET', '/me', undefined, logged.session)).status, 401, 'expired tenant session');
  const expiredLogin = await login(email, password);
  assertEqual(expiredLogin.status, 503, 'expired tenant login');
  assertEqual(expiredLogin.data.error, 'service_unavailable', 'expired tenant login code');
  const expiredRegister = await register('expired.new@example.test', password);
  assertEqual(expiredRegister.status, 503, 'expired tenant register');
  const expiredForgot = await callAuth('POST', '/forgot-password', { email });
  assertEqual(expiredForgot.status, 200, 'expired tenant forgot remains generic');
  db.sqlite.prepare("UPDATE mt_tenants SET status='active' WHERE id=?").run(DEFAULT_TENANT_ID);
});

await test('公开注册遵循租户 users 配额且不阻断已有账号', async () => {
  const prevRow = db.sqlite.prepare('SELECT quotas_json FROM mt_tenants WHERE id=?').get(DEFAULT_TENANT_ID);
  const beforeCount = Number(db.sqlite.prepare('SELECT COUNT(*) AS c FROM mt_tenant_users WHERE tenant_id=? AND deleted_at IS NULL').get(DEFAULT_TENANT_ID).c || 0);
  db.sqlite.prepare('UPDATE mt_tenants SET quotas_json=? WHERE id=?').run(JSON.stringify({ users: beforeCount }), DEFAULT_TENANT_ID);
  try {
    const full = await register('quota.full@example.test', STRONG_PASSWORD, '配额已满用户');
    assertEqual(full.status, 409, 'quota exceeded register status');
    assertEqual(full.data.error, 'quota_exceeded', 'quota exceeded register code');
    const existing = await register('status.user@example.test', 'Other#Pass92!', '已有账号');
    assertEqual(existing.status, 200, 'existing account registration stays generic', );
    assert(existing.data && existing.data.ok, 'existing registration ok');
    db.sqlite.prepare('UPDATE mt_tenants SET quotas_json=? WHERE id=?').run(JSON.stringify({ users: beforeCount + 1 }), DEFAULT_TENANT_ID);
    const okReg = await register('quota.room@example.test', STRONG_PASSWORD, '配额可用用户');
    assertEqual(okReg.status, 200, 'register within quota');
    assert(okReg.data && okReg.data.ok, 'register within quota response ok');
  } finally {
    db.sqlite.prepare('UPDATE mt_tenants SET quotas_json=? WHERE id=?').run(prevRow ? prevRow.quotas_json : '{}', DEFAULT_TENANT_ID);
  }
});

await test('租户 expires_at 到期后公开登录/会话/注册/重置实时拦截', async () => {
  const email = 'live-expiry@example.test';
  await register(email, STRONG_PASSWORD, '实时到期用户');
  const logged = await login(email, STRONG_PASSWORD);
  assertEqual(logged.status, 200, 'pre-expiry login');
  const before = capturedResetLinks.length;
  await callAuth('POST', '/forgot-password', { email });
  const link = capturedResetLinks.slice(before)[0];
  assert(link, 'reset link for expiry test missing');
  const token = new URL(link).searchParams.get('public_reset');
  db.sqlite.prepare('UPDATE mt_tenants SET expires_at=? WHERE id=?').run(Date.now() - 1000, DEFAULT_TENANT_ID);
  try {
    assertEqual((await callAuth('GET', '/me', undefined, logged.session)).status, 401, 'expired tenant existing session');
    const loginRes = await login(email, STRONG_PASSWORD);
    assertEqual(loginRes.status, 503, 'expired tenant login');
    assertEqual(loginRes.data.error, 'service_unavailable', 'expired tenant login code');
    const regRes = await register('live-expiry-new@example.test', STRONG_PASSWORD, '到期注册');
    assertEqual(regRes.status, 503, 'expired tenant register');
    const resetRes = await callAuth('POST', '/reset-password', { token, password: 'Another#Pass93' });
    assertEqual(resetRes.status, 400, 'expired tenant reset');
    assertEqual(resetRes.data.error, 'invalid_or_expired_token', 'expired tenant reset code');
  } finally {
    db.sqlite.prepare('UPDATE mt_tenants SET expires_at=NULL WHERE id=?').run(DEFAULT_TENANT_ID);
  }
});

/* ============================================================
 * 私有 GitHub 用户目录存储
 * ============================================================ */

await test('存储路径与输入段严格校验，按 tenant/user 生成目录', async () => {
  assertEqual(buildUserPath('tenant-a', 'user-1', 'profile/avatar.png'), 'tenants/tenant-a/users/user-1/profile/avatar.png', 'default path');
  assertEqual(buildUserPath('tenant-a', 'user-1', 'profile/avatar.png', { root: 'private-vault' }), 'private-vault/tenant-a/users/user-1/profile/avatar.png', 'custom root');
  assertEqual(buildUserPath('tenant-a', 'user-1'), 'tenants/tenant-a/users/user-1', 'user root path');
  assertEqual(normalizeStorageSegment('user_01-a.b', 'userId'), 'user_01-a.b', 'valid segment');
  assertEqual(normalizeRelativePath('profile/2026-12.json', 'path'), 'profile/2026-12.json', 'valid relative path');

  const invalidPaths = ['', '/absolute', 'trail/', 'a//b', 'a\\b', 'a b', '../escape', 'a/../b', 'a/%2e%2e/b', 'a/%2f/b', '.hidden', 'a/\u0000b'];
  for (const value of invalidPaths) {
    let threw = false;
    try { normalizeRelativePath(value, 'path'); } catch (error) { threw = error instanceof UserStorageError && error.code === 'invalid_path'; }
    assert(threw, 'relative path should be rejected: ' + JSON.stringify(value));
  }
  for (const value of ['', '.', '..', '../x', 'a/b', 'a b', 'a\\b', '%2e%2e', 'a'.repeat(97)]) {
    let threw = false;
    try { normalizeStorageSegment(value, 'tenantId'); } catch (error) { threw = error instanceof UserStorageError && error.code === 'invalid_tenantId'; }
    assert(threw, 'storage segment should be rejected: ' + JSON.stringify(value));
  }
});

function createFakeGitHub(options = {}) {
  const state = {
    isPrivate: options.private !== false,
    branch: options.branch || 'main',
    omitContent: !!options.omitContent,
    files: new Map(),
    calls: [],
    nextFailure: null,
    sequence: 0,
    token: options.token || 'test-secret-token'
  };
  function json(status, payload, headers = {}) {
    return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  }
  function decodePath(encoded) {
    return encoded.split('/').map((part) => decodeURIComponent(part)).join('/');
  }
  async function fetchImpl(url, init = {}) {
    const parsed = new URL(url);
    const method = String(init.method || 'GET').toUpperCase();
    const headers = init.headers || {};
    const body = init.body ? JSON.parse(init.body) : null;
    const call = { method, url: String(url), path: parsed.pathname, searchParams: parsed.searchParams, headers, body };
    state.calls.push(call);
    if (state.nextFailure) {
      const failure = state.nextFailure;
      state.nextFailure = null;
      const forced = typeof failure === 'function' ? failure(call) : failure;
      if (forced) return forced;
    }
    if (headers.Authorization !== 'Bearer ' + state.token) return json(401, { message: 'Bad credentials' });

    const repoBase = '/repos/acme/private-vault';
    if (parsed.pathname === repoBase && method === 'GET') return json(200, { full_name: 'acme/private-vault', private: state.isPrivate });
    if (parsed.pathname.startsWith(repoBase + '/git/blobs/') && method === 'GET') {
      const sha = decodeURIComponent(parsed.pathname.slice((repoBase + '/git/blobs/').length));
      const entry = [...state.files.values()].find((item) => item.sha === sha);
      if (!entry) return json(404, { message: 'Not Found' });
      return json(200, { sha, encoding: 'base64', content: Buffer.from(entry.bytes).toString('base64') });
    }
    const contentsPrefix = repoBase + '/contents/';
    if (parsed.pathname.startsWith(contentsPrefix)) {
      const filePath = decodePath(parsed.pathname.slice(contentsPrefix.length));
      if (method === 'GET') {
        if (parsed.searchParams.get('ref') !== state.branch) return json(404, { message: 'No commit found for the ref' });
        const entry = state.files.get(filePath);
        if (entry) {
          const response = {
            type: 'file',
            name: filePath.split('/').pop(),
            path: filePath,
            sha: entry.sha,
            size: entry.bytes.length
          };
          if (!state.omitContent) {
            response.encoding = 'base64';
            response.content = Buffer.from(entry.bytes).toString('base64');
          }
          return json(200, response);
        }
        const prefix = filePath + '/';
        const items = [];
        const dirs = new Set();
        for (const [storedPath, stored] of state.files.entries()) {
          if (!storedPath.startsWith(prefix)) continue;
          const rest = storedPath.slice(prefix.length);
          const slash = rest.indexOf('/');
          if (slash < 0) {
            items.push({ type: 'file', name: rest, path: storedPath, sha: stored.sha, size: stored.bytes.length });
          } else {
            const dir = rest.slice(0, slash);
            if (!dirs.has(dir)) {
              dirs.add(dir);
              items.push({ type: 'dir', name: dir, path: prefix + dir, sha: '', size: 0 });
            }
          }
        }
        if (!items.length) return json(404, { message: 'Not Found' });
        return json(200, items);
      }
      if (method === 'PUT') {
        if (!body || body.branch !== state.branch) return json(422, { message: 'branch is invalid' });
        const existing = state.files.get(filePath);
        if (existing && !body.sha) return json(422, { message: 'sha is required for updates' });
        if (existing && body.sha !== existing.sha) return json(409, { message: 'sha does not match' });
        if (!existing && body.sha) return json(409, { message: 'file does not exist' });
        const bytes = Buffer.from(String(body.content || ''), 'base64');
        const sha = 'blob-' + (++state.sequence);
        state.files.set(filePath, { bytes: new Uint8Array(bytes), sha });
        return json(existing ? 200 : 201, { content: { path: filePath, sha }, commit: { sha: 'commit-' + state.sequence } });
      }
      if (method === 'DELETE') {
        if (!body || body.branch !== state.branch) return json(422, { message: 'branch is invalid' });
        const existing = state.files.get(filePath);
        if (!existing) return json(404, { message: 'Not Found' });
        if (body.sha !== existing.sha) return json(409, { message: 'sha does not match' });
        state.files.delete(filePath);
        return json(200, { commit: { sha: 'delete-commit-' + (++state.sequence) }, content: null });
      }
    }
    return json(404, { message: 'Not Found' });
  }
  return { state, fetchImpl };
}

async function testStorage(fake, extraEnv = {}, extraOptions = {}) {
  return createGitHubUserStorage({
    USER_STORAGE_REPO: 'acme/private-vault',
    USER_STORAGE_TOKEN: 'test-secret-token',
    USER_STORAGE_BRANCH: 'main',
    USER_STORAGE_ROOT: 'tenants',
    ...extraEnv
  }, { fetchImpl: fake.fetchImpl, ...extraOptions });
}

await test('私有仓库配置校验与 private=true 强制检查', async () => {
  const missing = createGitHubUserStorage({});
  await expectStorageError(() => missing.verifyPrivate(), 'storage_unconfigured', 503, 'missing config');
  const badRepo = createGitHubUserStorage({ USER_STORAGE_REPO: 'invalid', USER_STORAGE_TOKEN: 'x' });
  await expectStorageError(() => badRepo.verifyPrivate(), 'storage_unconfigured', 503, 'bad repo');
  const insecure = createGitHubUserStorage({ USER_STORAGE_REPO: 'acme/private-vault', USER_STORAGE_TOKEN: 'x', GITHUB_API_BASE: 'http://api.github.example.test' });
  await expectStorageError(() => insecure.verifyPrivate(), 'storage_unconfigured', 503, 'cleartext API base');
  const credentialBase = createGitHubUserStorage({ USER_STORAGE_REPO: 'acme/private-vault', USER_STORAGE_TOKEN: 'x', GITHUB_API_BASE: 'https://user:pass@api.github.example.test' });
  await expectStorageError(() => credentialBase.verifyPrivate(), 'storage_unconfigured', 503, 'API base credentials');
  const queryBase = createGitHubUserStorage({ USER_STORAGE_REPO: 'acme/private-vault', USER_STORAGE_TOKEN: 'x', GITHUB_API_BASE: 'https://api.github.example.test?token=bad' });
  await expectStorageError(() => queryBase.verifyPrivate(), 'storage_unconfigured', 503, 'API base query');

  const publicFake = createFakeGitHub({ private: false });
  const publicStorage = await testStorage(publicFake);
  await expectStorageError(() => publicStorage.getText('tenant-a', 'user-1', 'profile.json'), 'storage_repo_not_private', 403, 'public repo refused');
  assert(publicFake.state.calls.every((call) => !call.url.includes(publicFake.state.token)), 'token leaked in URL');
  assert(publicFake.state.calls.every((call) => call.headers.Authorization === 'Bearer test-secret-token'), 'bearer auth missing');

  const privateFake = createFakeGitHub({ private: true });
  const privateStorage = await testStorage(privateFake);
  await privateStorage.verifyPrivate();
  await privateStorage.verifyPrivate();
  assertEqual(privateFake.state.calls.filter((call) => call.path === '/repos/acme/private-vault').length, 1, 'private verification should be cached');
});

await test('私有存储 CRUD、二进制、目录列表、版本冲突与 tenant/user 隔离', async () => {
  const fake = createFakeGitHub({ private: true });
  const storage = await testStorage(fake);
  const alice = storage.forUser('tenant-a', 'user-alice');
  const bob = storage.forUser('tenant-a', 'user-bob');
  const otherTenantAlice = storage.forUser('tenant-b', 'user-alice');
  assertEqual(alice.rootPath, 'tenants/tenant-a/users/user-alice', 'forUser root');
  assertEqual(alice.path('profile/account.json'), 'tenants/tenant-a/users/user-alice/profile/account.json', 'forUser path');

  const put = await alice.putJson('profile/account.json', { name: '爱丽丝', tags: ['读者'] }, { message: 'test: create profile' });
  assertEqual(put.created, true, 'create flag');
  assertEqual(put.path, 'tenants/tenant-a/users/user-alice/profile/account.json', 'stored path');
  assert(/^blob-/.test(put.sha), 'sha missing');
  assertEqual(fake.state.calls.find((call) => call.method === 'PUT').body.branch, 'main', 'PUT must bind configured branch');
  assert(fake.state.calls.filter((call) => call.method === 'GET' && call.path.includes('/contents/')).every((call) => call.searchParams.get('ref') === 'main'), 'GET must bind configured branch');

  const got = await alice.getJson('profile/account.json');
  assert(got && got.data.name === '爱丽丝' && got.data.tags[0] === '读者', 'round-trip JSON');
  assertEqual(got.sha, put.sha, 'read sha');
  assertEqual((await bob.getText('profile/account.json')), null, 'same tenant other user isolation');
  assertEqual((await otherTenantAlice.getText('profile/account.json')), null, 'other tenant isolation');
  assertEqual((await alice.stat('profile/missing.txt')), null, 'missing stat');
  assertEqual((await alice.getFile('profile/missing.txt')), null, 'missing file');

  const bytes = new Uint8Array([0, 1, 2, 253, 254, 255]);
  const binPut = await alice.putFile('media/blob.bin', bytes);
  const binGet = await alice.getFile('media/blob.bin');
  assert(binGet && Buffer.from(binGet.bytes).equals(Buffer.from(bytes)), 'binary round-trip');
  assertEqual(binPut.size, bytes.length, 'binary size');
  assertEqual(binPut.created, true, 'binary create flag');
  const overwritten = await alice.putFile('media/blob.bin', 'updated');
  assertEqual(overwritten.created, false, 'overwrite flag');
  assert(overwritten.sha !== binPut.sha, 'overwrite should update sha');
  assertEqual((await alice.getText('media/blob.bin')).text, 'updated', 'overwrite content');
  const overwrittenBody = fake.state.calls.filter((call) => call.method === 'PUT').at(-1).body;
  assertEqual(overwrittenBody.sha, binPut.sha, 'overwrite must send existing sha');

  await expectStorageError(() => alice.putFile('media/blob.bin', 'x', { createOnly: true }), 'storage_conflict', 409, 'createOnly conflict');
  await expectStorageError(() => alice.putFile('media/blob.bin', 'x', { overwrite: false }), 'storage_conflict', 409, 'overwrite false conflict');
  await expectStorageError(() => alice.putFile('media/blob.bin', 'x', { sha: 'wrong-sha' }), 'storage_conflict', 409, 'stale sha conflict');

  const listed = await alice.list('profile');
  assert(listed.length === 1 && listed[0].name === 'account.json' && listed[0].type === 'file', 'directory listing');
  const rootList = await alice.list();
  assertEqual(rootList.map((item) => item.name).join(','), 'media,profile', 'root listing sorted');
  assertEqual(rootList.find((item) => item.name === 'profile').type, 'dir', 'directory item type');
  await expectStorageError(() => alice.list('profile/account.json'), 'storage_not_directory', 409, 'list file should fail');

  await alice.putFile('broken.json', 'not-json');
  await expectStorageError(() => alice.getJson('broken.json'), 'storage_invalid_json', 422, 'invalid JSON');
  assertEqual(await alice.deleteFile('profile/account.json'), true, 'delete existing');
  assertEqual(await alice.deleteFile('profile/account.json'), false, 'delete missing');
  assertEqual(await alice.getText('profile/account.json'), null, 'deleted file missing');

  assert(fake.state.calls.every((call) => !call.url.includes('test-secret-token')), 'token leaked in URL');
  assert(fake.state.calls.every((call) => call.headers.Authorization === 'Bearer test-secret-token'), 'all calls must use bearer auth');
});

await test('GitHub blob 回退、限流/鉴权/上游错误映射与不可越权构造', async () => {
  const fake = createFakeGitHub({ private: true, omitContent: true });
  const storage = await testStorage(fake);
  await storage.putFile('tenant-a', 'user-a', 'profile.json', '{"ok":true}');
  const text = await storage.getText('tenant-a', 'user-a', 'profile.json');
  assert(text && text.text === '{"ok":true}', 'blob fallback content');
  assert(fake.state.calls.some((call) => call.path.includes('/git/blobs/')), 'blob endpoint should be used when content omitted');

  fake.state.nextFailure = () => new Response(JSON.stringify({ message: 'API rate limit exceeded' }), { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '12' } });
  const limited = await expectStorageError(() => storage.getText('tenant-a', 'user-a', 'profile.json'), 'storage_rate_limited', 429, '429 mapping');
  assertEqual(limited.details.upstreamStatus, 429, '429 upstream status');
  assertEqual(limited.details.retryAfter, 12, '429 retryAfter');
  assert(!JSON.stringify(limited.details).includes('test-secret-token'), 'error details leaked token');
  assert(!limited.message.includes('test-secret-token'), 'error message leaked token');

  fake.state.nextFailure = () => new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
  await expectStorageError(() => storage.getText('tenant-a', 'user-a', 'profile.json'), 'storage_auth_failed', 502, '401 mapping');

  fake.state.nextFailure = () => new Response(JSON.stringify({ message: 'API rate limit exceeded' }), { status: 403, headers: { 'Content-Type': 'application/json', 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 9) } });
  const rate403 = await expectStorageError(() => storage.getText('tenant-a', 'user-a', 'profile.json'), 'storage_rate_limited', 429, '403 rate limit mapping');
  assert(rate403.details.retryAfter >= 1, '403 rate limit retryAfter');

  fake.state.nextFailure = () => new Response(JSON.stringify({ type: 'file', name: 'profile.json', path: 'tenants/tenant-a/users/user-a/profile.json', sha: 'bad-blob', size: 1, encoding: 'base64', content: '%%%not-base64%%%' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  await expectStorageError(() => storage.getFile('tenant-a', 'user-a', 'profile.json'), 'storage_invalid_response', 502, 'invalid base64 mapping');

  const invalid = storage.forUser('tenant-a', 'user-a');
  await expectStorageError(() => invalid.putFile('x.txt', 'content', { branch: '../bad' }), 'storage_unconfigured', 503, 'invalid branch option');
  assert(storage.scoped === storage.forUser, 'scoped alias should exist');
});

console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'} public-auth: ${pass} passed, ${fail} failed`);
if (fail) {
  for (const item of failures) console.error('\n[' + item.name + ']\n' + (item.error.stack || item.error));
  process.exitCode = 1;
}
