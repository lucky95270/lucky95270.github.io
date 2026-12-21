#!/usr/bin/env node
/* 多租户后台 API 进程内回归（node:sqlite 模拟 D1，不触达线上） */
import { DatabaseSync } from 'node:sqlite';
import { readFile, readdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { handleAdmin, ensureSeed, hashPassword } from '../functions/api/admin/_core.js';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const tmp = await mkdtemp(path.join(os.tmpdir(), 'admin-test-'));
const sqlite = new DatabaseSync(':memory:');
for (const f of (await readdir(path.join(ROOT, 'migrations'))).filter((x) => x.endsWith('.sql')).sort()) {
  const schema = await readFile(path.join(ROOT, 'migrations', f), 'utf8');
  sqlite.exec(schema);
}
const isRead = (sql) => /^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql);
function exec(sql, params = []) {
  if (isRead(sql)) return { results: sqlite.prepare(sql).all(...params), success: true, meta: {} };
  const info = sqlite.prepare(sql).run(...params);
  return { success: true, results: [], meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
}
function stmt(sql, params) {
  return { _sql: sql, _params: params, bind(...args) { return stmt(sql, args); }, async first(col) { const row = sqlite.prepare(sql).get(...params); return row === undefined ? null : (col ? row[col] : row); }, async all() { return exec(sql, params); }, async run() { return exec(sql, params); } };
}
const db = { prepare(sql) { return stmt(sql, []); }, async batch(list) { sqlite.exec('BEGIN'); try { const out = list.map((s) => exec(s._sql, s._params)); sqlite.exec('COMMIT'); return out; } catch (e) { try { sqlite.exec('ROLLBACK'); } catch {} throw e; } }, async exec(sql) { sqlite.exec(sql); return { count: 1 }; } };
const env = { ANALYTICS_DB: db, ANALYTICS_SALT: 'local-admin-test-salt-0123456789' };
await ensureSeed(db, env);
const now = Date.now();
await db.prepare('INSERT INTO mt_platform_users (id, name, email, phone, password_hash, role_id, status, must_change_password, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind('p_owner', '站长', 'owner@example.test', '', await hashPassword('OwnerPass123!'), 'role_platform_super_admin', 'active', 0, 'test', now, now).run();

let pass = 0, fail = 0; const errors = [];
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
async function call(method, p, body, token, extraHeaders = {}) {
  const headers = { 'Content-Type': 'application/json', 'User-Agent': 'admin-test', ...extraHeaders };
  if (token) headers.Authorization = 'Bearer ' + token;
  const req = new Request('https://lucky95270-blog.pages.dev/api/admin' + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = await handleAdmin(req, env);
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json() : await res.text();
  return { status: res.status, data, headers: res.headers };
}
async function test(name, fn) { try { await fn(); pass++; console.log('  ✓ ' + name); } catch (e) { fail++; errors.push({ name, e }); console.log('  ✗ ' + name); console.log(String(e.stack || e).split('\n').slice(0, 4).join('\n')); } }

let ownerToken = '';
let tenantId = '';
let tenantAdminToken = '';
let tenantUserId = '';
let tenantRoleId = '';

await test('超级管理员登录并获取菜单/权限', async () => {
  const r = await call('POST', '/auth/login', { email: 'owner@example.test', password: 'OwnerPass123!' });
  assert(r.status === 200 && r.data.ok && r.data.token, 'login failed ' + JSON.stringify(r.data));
  ownerToken = r.data.token;
  const me = await call('GET', '/auth/me', undefined, ownerToken);
  assert(me.status === 200 && me.data.ok, 'me failed');
  assert(me.data.effectiveScope === 'platform', 'scope');
  assert(me.data.isSuper === true, 'super');
  assert(me.data.menus.length >= 4, 'menus');
  assert(me.data.permissions['*'], 'wildcard perm');
});
await test('未授权接口返回 401；权限不足返回 403', async () => {
  const r = await call('GET', '/platform/tenants');
  assert(r.status === 401, 'expected 401 got ' + r.status);
});
await test('租户列表与新建租户（生成管理员临时密码）', async () => {
  const r = await call('POST', '/platform/tenants', { name: '测试租户', slug: 'test-tenant', contactName: '张三', contactEmail: 'admin@test.example', domain: 'test.example', planId: 'plan_free', trial: true, adminName: '测试管理员', adminPassword: 'TenantPass123!' }, ownerToken);
  assert(r.status === 200 && r.data.ok, 'create tenant failed ' + JSON.stringify(r.data));
  tenantId = r.data.tenantId; assert(tenantId, 'tenantId');
  const list = await call('GET', '/platform/tenants?q=测试', undefined, ownerToken);
  assert(list.status === 200 && list.data.tenants.some((t) => t.id === tenantId), 'list missing tenant');
  const badPlan = await call('POST', '/platform/tenants', { name: '非法计划租户', slug: 'bad-plan-tenant', contactEmail: 'bad-plan@test.example', planId: 'plan_missing' }, ownerToken);
  assert(badPlan.status === 400 && badPlan.data.error === 'plan_unavailable', 'missing plan must fail ' + JSON.stringify(badPlan.data));
  const badEmail = await call('POST', '/platform/tenants', { name: '非法邮箱租户', slug: 'bad-email-tenant', contactEmail: 'bad-email@test.example', adminEmail: 'not-an-email', planId: 'plan_free' }, ownerToken);
  assert(badEmail.status === 400 && badEmail.data.error === 'invalid_email', 'invalid admin email must fail before insert ' + JSON.stringify(badEmail.data));
  const orphanList = await call('GET', '/platform/tenants?q=非法', undefined, ownerToken);
  assert(orphanList.status === 200 && orphanList.data.tenants.length === 0, 'failed tenant creates must not leave orphans');
});
await test('套餐列表与默认试用套餐切换校验', async () => {
  const list = await call('GET', '/platform/plans', undefined, ownerToken);
  assert(list.status === 200 && list.data.plans.length >= 3, 'plans');
  const p = await call('POST', '/platform/plans', { name: '测试套餐', versionKey: 'qa', priceMonthCents: 100, priceYearCents: 1000, quotas: { users: 10 }, trialDays: 5 }, ownerToken);
  assert(p.status === 200 && p.data.plan.id, 'plan create ' + JSON.stringify(p.data));
  const act = await call('POST', '/platform/plans/' + p.data.plan.id + '/actions', { action: 'default', reason: 'test default' }, ownerToken);
  assert(act.status === 200, 'plan default ' + JSON.stringify(act.data));
  const after = await call('GET', '/platform/plans', undefined, ownerToken);
  assert(after.data.plans.filter((x) => x.isDefaultTrial).length === 1, 'one default');
  const inactiveDefault = await call('POST', '/platform/plans', { name: '停用默认套餐', status: 'inactive', isDefaultTrial: true }, ownerToken);
  assert(inactiveDefault.status === 400, 'inactive default plan creation must fail ' + JSON.stringify(inactiveDefault.data));
  const inactivePlan = await call('POST', '/platform/plans', { name: '停用测试套餐', status: 'inactive' }, ownerToken);
  assert(inactivePlan.status === 200, 'inactive plan create ' + JSON.stringify(inactivePlan.data));
  const defaultInactive = await call('POST', '/platform/plans/' + inactivePlan.data.plan.id + '/actions', { action: 'default', reason: 'x' }, ownerToken);
  assert(defaultInactive.status === 400, 'inactive plan cannot become default ' + JSON.stringify(defaultInactive.data));
  const toggleDefault = await call('POST', '/platform/plans/' + p.data.plan.id + '/actions', { action: 'toggle', reason: 'x' }, ownerToken);
  assert(toggleDefault.status === 409, 'unique default plan cannot be disabled ' + JSON.stringify(toggleDefault.data));
  const patchDefaultInactive = await call('PATCH', '/platform/plans/' + p.data.plan.id, { status: 'inactive', reason: 'x' }, ownerToken);
  assert(patchDefaultInactive.status === 400, 'default plan patch inactive should fail ' + JSON.stringify(patchDefaultInactive.data));
  const patchBadStatus = await call('PATCH', '/platform/plans/' + inactivePlan.data.plan.id, { status: 'garbage' }, ownerToken);
  assert(patchBadStatus.status === 400, 'invalid plan status must fail ' + JSON.stringify(patchBadStatus.data));
});
await test('平台管理员新增、角色与强制下线', async () => {
  const r = await call('POST', '/platform/admins', { name: '运营员', email: 'ops@example.test', password: 'OpsPass123!', roleId: 'role_platform_ops_admin' }, ownerToken);
  assert(r.status === 200 && r.data.ok && r.data.temporaryPassword, 'admin create ' + JSON.stringify(r.data));
  const id = r.data.admin.id;
  const fl = await call('POST', '/platform/admins/' + id + '/actions', { action: 'force_logout', reason: 'test' }, ownerToken);
  assert(fl.status === 200, 'force logout');
});
await test('平台管理员角色变更防提权', async () => {
  const lowRole = await call('POST', '/roles', { scope: 'platform', name: '低权限管理员编辑', permissions: [{ key: 'platform.admins.view' }, { key: 'platform.admins.edit' }, { key: 'platform.admins.reset_password' }, { key: 'platform.admins.toggle' }] }, ownerToken);
  assert(lowRole.status === 200 && lowRole.data.role && lowRole.data.role.id, 'low role ' + JSON.stringify(lowRole.data));
  const highRole = await call('POST', '/roles', { scope: 'platform', name: '高权限平台安全角色', permissions: [{ key: 'platform.security.manage' }] }, ownerToken);
  assert(highRole.status === 200 && highRole.data.role && highRole.data.role.id, 'high role ' + JSON.stringify(highRole.data));
  const adm = await call('POST', '/platform/admins', { name: '低权限平台管理员', email: 'lowplatform@test.example', password: 'LowPlatform123!', roleId: lowRole.data.role.id }, ownerToken);
  assert(adm.status === 200 && adm.data.admin && adm.data.admin.id, 'low admin create ' + JSON.stringify(adm.data));
  const login = await call('POST', '/auth/login', { email: 'lowplatform@test.example', password: 'LowPlatform123!' });
  assert(login.status === 200 && login.data.token, 'low admin login ' + JSON.stringify(login.data));
  const changed = await call('POST', '/auth/change-password', { oldPassword: 'LowPlatform123!', newPassword: 'LowPlatform456!' }, login.data.token);
  assert(changed.status === 200, 'low admin change password ' + JSON.stringify(changed.data));
  const escalate = await call('PATCH', '/platform/admins/' + adm.data.admin.id, { roleId: highRole.data.role.id, reason: '提权测试' }, login.data.token);
  assert(escalate.status === 403, 'platform admin must not grant higher role ' + JSON.stringify(escalate.data));
  const resetOwner = await call('POST', '/platform/admins/p_owner/actions', { action: 'reset_password', reason: '越权重置超管密码' }, login.data.token);
  assert(resetOwner.status === 403 && resetOwner.data.error === 'super_admin_required', 'non-super must not reset super admin password ' + JSON.stringify(resetOwner.data));
  const toggleOwner = await call('POST', '/platform/admins/p_owner/actions', { action: 'toggle', reason: '越权禁用超管' }, login.data.token);
  assert(toggleOwner.status === 403 && toggleOwner.data.error === 'super_admin_required', 'non-super must not toggle super admin ' + JSON.stringify(toggleOwner.data));
});
await test('平台/租户角色与权限矩阵', async () => {
  const roles = await call('GET', '/roles?scope=platform', undefined, ownerToken);
  assert(roles.status === 200 && roles.data.roles.some((r) => r.roleKey === 'super_admin'), 'platform roles');
  const perms = await call('GET', '/permissions?scope=platform', undefined, ownerToken);
  assert(perms.status === 200 && perms.data.permissions.length > 10, 'permissions');
  const create = await call('POST', '/roles', { scope: 'platform', name: '测试角色', permissions: [{ key: 'platform.tenants.view', dataScope: 'platform' }] }, ownerToken);
  assert(create.status === 200, 'role create ' + JSON.stringify(create.data));
  const rid = create.data.role.id;
  const put = await call('PUT', '/roles/' + rid + '/permissions', { permissions: [{ key: 'platform.plans.view', dataScope: 'platform' }], reason: 'test' }, ownerToken);
  assert(put.status === 200, 'role perm put ' + JSON.stringify(put.data));
  const got = await call('GET', '/roles/' + rid + '/permissions', undefined, ownerToken);
  assert(got.status === 200 && got.data.permissions.some((x) => x.key === 'platform.plans.view'), 'role perm get');
});
await test('菜单可见性与租户角色内置保护', async () => {
  const menus = await call('GET', '/menus?scope=platform', undefined, ownerToken);
  assert(menus.status === 200 && menus.data.menus.length >= 20, 'menus');
  const tenant = await call('POST', '/auth/login', { email: 'admin@test.example', password: 'TenantPass123!' });
  assert(tenant.status === 200 && tenant.data.token, 'tenant login ' + JSON.stringify(tenant.data));
  tenantAdminToken = tenant.data.token;
  const blocked = await call('GET', '/roles?scope=tenant', undefined, tenantAdminToken);
  assert(blocked.status === 403 && blocked.data.error === 'password_change_required', 'must-change should block admin APIs');
  const changed = await call('POST', '/auth/change-password', { oldPassword: 'TenantPass123!', newPassword: 'TenantPass456!' }, tenantAdminToken);
  assert(changed.status === 200, 'initial password change failed ' + JSON.stringify(changed.data));
  const roles = await call('GET', '/roles?scope=tenant', undefined, tenantAdminToken);
  assert(roles.status === 200, 'tenant roles');
  const adminRole = roles.data.roles.find((r) => r.roleKey === 'tenant_admin'); assert(adminRole, 'tenant_admin missing');
  const del = await call('DELETE', '/roles/' + adminRole.id, {}, tenantAdminToken);
  assert(del.status === 409 && del.data.error === 'builtin_role_cannot_delete', 'builtin should not delete');
});
await test('租户用户生命周期：新建、禁言、封禁、解锁、删除保护', async () => {
  const roles = await call('GET', '/roles?scope=tenant', undefined, tenantAdminToken);
  tenantRoleId = (roles.data.roles.find((r) => r.roleKey === 'tenant_operator') || roles.data.roles.find((r) => r.roleKey === 'tenant_ops') || roles.data.roles[0]).id;
  const create = await call('POST', '/tenant/users', { email: 'user@test.example', nickname: '普通用户', roleId: tenantRoleId, userType: 'reader', tags: ['活跃'] }, tenantAdminToken);
  assert(create.status === 200 && create.data.ok, 'user create ' + JSON.stringify(create.data));
  tenantUserId = create.data.user.id; assert(create.data.temporaryPassword, 'temp password');
  const mute = await call('POST', '/tenant/users/' + tenantUserId + '/actions', { action: 'mute', durationDays: 7, reason: '测试禁言' }, tenantAdminToken);
  assert(mute.status === 200, 'mute ' + JSON.stringify(mute.data));
  const ban = await call('POST', '/tenant/users/' + tenantUserId + '/actions', { action: 'ban', reason: '测试封禁' }, tenantAdminToken);
  assert(ban.status === 200 && ban.data.status === 'banned', 'ban ' + JSON.stringify(ban.data));
  const bypassUnban = await call('POST', '/tenant/users/' + tenantUserId + '/actions', { action: 'enable', reason: '试图绕过封禁权限' }, tenantAdminToken);
  assert(bypassUnban.status === 409, 'enable must not unban a banned user ' + JSON.stringify(bypassUnban.data));
  const unban = await call('POST', '/tenant/users/' + tenantUserId + '/actions', { action: 'unban', reason: '测试解封' }, tenantAdminToken);
  assert(unban.status === 200 && unban.data.status === 'active', 'unban ' + JSON.stringify(unban.data));
  const weakPatch = await call('PATCH', '/tenant/users/' + tenantUserId, { nickname: '弱密码更新不应落盘', password: '123' }, tenantAdminToken);
  assert(weakPatch.status === 400, 'weak password must reject PATCH');
  const afterWeak = await call('GET', '/tenant/users/' + tenantUserId, undefined, tenantAdminToken);
  assert(afterWeak.status === 200 && afterWeak.data.user.nickname === '普通用户', 'failed password policy must not partially update nickname');
  const blankNick = await call('PATCH', '/tenant/users/' + tenantUserId, { nickname: '   ' }, tenantAdminToken);
  assert(blankNick.status === 400, 'blank nickname must be rejected');
  const list = await call('GET', '/tenant/users?q=user@test', undefined, tenantAdminToken);
  assert(list.status === 200 && list.data.users.some((u) => u.id === tenantUserId), 'user list');
});
await test('租户邀请链接与接受邀请', async () => {
  const inv = await call('POST', '/tenant/invites', { email: 'invite@test.example', roleId: tenantRoleId }, tenantAdminToken);
  assert(inv.status === 200 && inv.data.invites[0].token, 'invite ' + JSON.stringify(inv.data));
  assert(String(inv.data.invites[0].url || '').startsWith('/studio/?admin_invite='), 'invite url should use studio entry: ' + inv.data.invites[0].url);
  const acc = await call('POST', '/auth/accept-invite', { token: inv.data.invites[0].token, password: 'InvitePass123!', nickname: '受邀用户' });
  assert(acc.status === 200 && acc.data.ok, 'accept invite ' + JSON.stringify(acc.data));
  const invitedLogin = await call('POST', '/auth/login', { email: 'invite@test.example', password: 'InvitePass123!' });
  assert(invitedLogin.status === 200 && invitedLogin.data.token, 'invited role user must be able to login, not be stuck as reader: ' + JSON.stringify(invitedLogin.data));
  const invOld = await call('POST', '/tenant/invites', { email: 'invite-banned@test.example', roleId: tenantRoleId }, tenantAdminToken);
  assert(invOld.status === 200 && invOld.data.invites[0].token, 'old invite ' + JSON.stringify(invOld.data));
  const bannedPre = await call('POST', '/tenant/users', { email: 'invite-banned@test.example', nickname: '邀请后被封禁', roleId: tenantRoleId, password: 'BannedInvite123!' }, tenantAdminToken);
  assert(bannedPre.status === 200 && bannedPre.data.user, 'pre-create banned target ' + JSON.stringify(bannedPre.data));
  const bannedAction = await call('POST', '/tenant/users/' + bannedPre.data.user.id + '/actions', { action: 'ban', reason: '邀请后封禁' }, tenantAdminToken);
  assert(bannedAction.status === 200, 'ban pre-created user ' + JSON.stringify(bannedAction.data));
  const acceptBanned = await call('POST', '/auth/accept-invite', { token: invOld.data.invites[0].token, password: 'InvitePass123!', nickname: '不应解封' });
  assert(acceptBanned.status === 403 && acceptBanned.data.error === 'account_unavailable', 'invite acceptance must not reactivate banned user ' + JSON.stringify(acceptBanned.data));
});
await test('文章状态机与租户隔离（越权访问另一租户）', async () => {
  const create = await call('POST', '/records/articles', { title: '状态机测试文章', status: 'draft', body: 'hello' }, tenantAdminToken);
  assert(create.status === 200 && create.data.record.status === 'draft', 'article create ' + JSON.stringify(create.data));
  const id = create.data.record.id;
  const submit = await call('POST', '/records/articles/' + id + '/actions', { action: 'submit' }, tenantAdminToken);
  assert(submit.status === 200 && submit.data.record.status === 'pending_review', 'submit ' + JSON.stringify(submit.data));
  const approve = await call('POST', '/records/articles/' + id + '/actions', { action: 'approve' }, tenantAdminToken);
  assert(approve.status === 200 && approve.data.record.status === 'published', 'approve ' + JSON.stringify(approve.data));
  assert(approve.data.record.data.status === 'published', 'approve must sync data_json.status');
  const patch = await call('PATCH', '/records/articles/' + id, { body: 'updated body' }, tenantAdminToken);
  assert(patch.status === 200 && patch.data.record.status === 'published' && patch.data.record.data.status === 'published', 'patch must not regress article status ' + JSON.stringify(patch.data));
  const offline = await call('POST', '/records/articles/' + id + '/actions', { action: 'offline', reason: '测试下线' }, tenantAdminToken);
  assert(offline.status === 200 && offline.data.record.status === 'offline', 'offline');
  assert(offline.data.record.data.status === 'offline', 'offline must sync data_json.status');
  const dupCreate = await call('POST', '/records/articles', { title: '批处理去重测试', status: 'draft', body: 'batch' }, tenantAdminToken);
  const dupId = dupCreate.data.record.id;
  await call('POST', '/records/articles/' + dupId + '/actions', { action: 'submit' }, tenantAdminToken);
  const batch = await call('POST', '/records/articles/batch', { action: 'approve', ids: [dupId, dupId, ''], reason: '测试去重' }, tenantAdminToken);
  assert(batch.status === 200 && batch.data.changed === 1 && batch.data.errors.length === 0, 'batch ids must be deduped ' + JSON.stringify(batch.data));
  const bad = await call('POST', '/records/articles/' + id + '/actions', { action: 'approve' }, tenantAdminToken);
  assert(bad.status === 409, 'illegal transition should fail');
  const other = await call('GET', '/tenant/users', undefined, ownerToken);
  assert(other.status === 403, 'platform token must not borrow tenant endpoint');
});
await test('租户菜单显隐、标签/等级、临时授权、审计日志', async () => {
  const menus = await call('GET', '/tenant/menus', undefined, tenantAdminToken);
  assert(menus.status === 200 && menus.data.menus.length > 10, 'tenant menus');
  const key = menus.data.menus.find((m) => m.path === '/tenant/stats').key;
  const patch = await call('PATCH', '/tenant/menus', { menuKey: key, visible: false }, tenantAdminToken);
  assert(patch.status === 200, 'tenant menu patch');
  const tag = await call('POST', '/tenant/tags', { type: 'tag', name: '重点用户' }, tenantAdminToken);
  assert(tag.status === 200, 'tag create ' + JSON.stringify(tag.data));
  const level = await call('POST', '/tenant/tags', { type: 'level', name: 'Lv1', minGrowth: 10 }, tenantAdminToken);
  assert(level.status === 200, 'level create');
  const level2 = await call('POST', '/tenant/tags', { type: 'level', name: 'Lv2', minGrowth: 20, privileges: ['badge', 123, { raw: true }] }, tenantAdminToken);
  assert(level2.status === 200, 'level2 create ' + JSON.stringify(level2.data));
  const dupLevel = await call('PATCH', '/tenant/tags/' + level2.data.id, { name: 'Lv1', reason: '重名校验' }, tenantAdminToken);
  assert(dupLevel.status === 409, 'duplicate level rename should fail ' + JSON.stringify(dupLevel.data));
  const bl = await call('POST', '/tenant/blacklists', { kind: 'ip', value: '203.0.113.5', reason: '测试黑名单' }, tenantAdminToken);
  assert(bl.status === 200, 'blacklist create ' + JSON.stringify(bl.data));
  const blDup = await call('POST', '/tenant/blacklists', { kind: 'ip', value: '203.0.113.5', reason: '重复黑名单' }, tenantAdminToken);
  assert(blDup.status === 409, 'duplicate blacklist should fail ' + JSON.stringify(blDup.data));
  const blBad = await call('POST', '/tenant/blacklists', { kind: 'ip', value: ':::', reason: '非法地址' }, tenantAdminToken);
  assert(blBad.status === 400, 'invalid ipv6 must be rejected ' + JSON.stringify(blBad.data));
  const blExpired = await call('POST', '/tenant/blacklists', { kind: 'ip', value: '203.0.113.6', expiresAt: Date.now() - 1000, reason: '过期时间' }, tenantAdminToken);
  assert(blExpired.status === 400, 'past blacklist expiry must be rejected ' + JSON.stringify(blExpired.data));
  const grant = await call('POST', '/tenant/temp-grants', { userId: tenantUserId, permissionKey: 'tenant.users.view', days: 1, reason: '测试临时授权' }, tenantAdminToken);
  assert(grant.status === 200, 'temp grant');
  const dupGrant = await call('POST', '/tenant/temp-grants', { userId: tenantUserId, permissionKey: 'tenant.users.view', days: 1, reason: '重复临时授权' }, tenantAdminToken);
  assert(dupGrant.status === 409, 'duplicate active grant should fail ' + JSON.stringify(dupGrant.data));
  const revokeGrant = await call('DELETE', '/tenant/temp-grants/' + grant.data.id, { reason: '测试撤销' }, tenantAdminToken);
  assert(revokeGrant.status === 200, 'revoke temp grant ' + JSON.stringify(revokeGrant.data));
  const revokeAgain = await call('DELETE', '/tenant/temp-grants/' + grant.data.id, { reason: '重复撤销' }, tenantAdminToken);
  assert(revokeAgain.status === 409, 'repeat revoke should fail ' + JSON.stringify(revokeAgain.data));
  const logs = await call('GET', '/audit-logs?scope=tenant', undefined, tenantAdminToken);
  assert(logs.status === 200 && logs.data.logs.length > 0, 'audit logs');
});
await test('租户订阅升级与到期取消标记', async () => {
  const up = await call('POST', '/tenant/subscription/actions', { action: 'upgrade', planId: 'plan_pro', months: 1, reason: '测试升级' }, tenantAdminToken);
  assert(up.status === 200 && up.data.planId === 'plan_pro', 'upgrade ' + JSON.stringify(up.data));
  const cancel = await call('POST', '/tenant/subscription/actions', { action: 'cancel', reason: '测试取消' }, tenantAdminToken);
  assert(cancel.status === 200 && cancel.data.cancelAtPeriodEnd === true, 'cancel ' + JSON.stringify(cancel.data));
  const ov = await call('GET', '/overview', undefined, tenantAdminToken);
  assert(ov.status === 200 && ov.data.tenant.cancelAtPeriodEnd === true, 'overview cancel flag');
  const resume = await call('POST', '/tenant/subscription/actions', { action: 'resume', reason: '测试恢复' }, tenantAdminToken);
  assert(resume.status === 200 && resume.data.cancelAtPeriodEnd === false, 'resume');
  const resumeAgain = await call('POST', '/tenant/subscription/actions', { action: 'resume', reason: '重复恢复' }, tenantAdminToken);
  assert(resumeAgain.status === 409, 'resume when not canceled should fail ' + JSON.stringify(resumeAgain.data));
  const sg = await call('POST', '/tenant/support-grants', { platformUserId: 'p_owner', hours: 1, reason: '支持授权测试' }, tenantAdminToken);
  assert(sg.status === 200, 'support grant create ' + JSON.stringify(sg.data));
  const sgDup = await call('POST', '/tenant/support-grants', { platformUserId: 'p_owner', hours: 1, reason: '重复支持授权' }, tenantAdminToken);
  assert(sgDup.status === 409, 'duplicate support grant should fail ' + JSON.stringify(sgDup.data));
  const sgRevoke = await call('DELETE', '/tenant/support-grants/' + sg.data.id, { reason: '撤销' }, tenantAdminToken);
  assert(sgRevoke.status === 200, 'support grant revoke ' + JSON.stringify(sgRevoke.data));
  const sgRevokeAgain = await call('DELETE', '/tenant/support-grants/' + sg.data.id, { reason: '重复撤销' }, tenantAdminToken);
  assert(sgRevokeAgain.status === 409, 'duplicate support revoke should fail ' + JSON.stringify(sgRevokeAgain.data));
});
await test('角色成员管理与租户隔离', async () => {
  const add = await call('POST', '/roles/' + tenantRoleId + '/members', { userId: tenantUserId, action: 'add', reason: '测试加入角色' }, tenantAdminToken);
  assert(add.status === 200, 'member add ' + JSON.stringify(add.data));
  const members = await call('GET', '/roles/' + tenantRoleId + '/members', undefined, tenantAdminToken);
  assert(members.status === 200 && members.data.members.some((m) => m.id === tenantUserId), 'member list');
  const extraRole = await call('POST', '/roles', { scope: 'tenant', name: '附加角色筛选测试', permissions: [] }, tenantAdminToken);
  assert(extraRole.status === 200 && extraRole.data.role && extraRole.data.role.id, 'extra role create ' + JSON.stringify(extraRole.data));
  const addExtra = await call('POST', '/roles/' + extraRole.data.role.id + '/members', { userId: tenantUserId, action: 'add', reason: '附加角色测试' }, tenantAdminToken);
  assert(addExtra.status === 200, 'extra role member add ' + JSON.stringify(addExtra.data));
  const filteredByRole = await call('GET', '/tenant/users?roleId=' + extraRole.data.role.id, undefined, tenantAdminToken);
  assert(filteredByRole.status === 200 && filteredByRole.data.users.some((u) => u.id === tenantUserId), 'user list role filter must include extra-role members');
  const rem = await call('POST', '/roles/' + tenantRoleId + '/members', { userId: tenantUserId, action: 'remove', reason: '测试移除' }, tenantAdminToken);
  assert(rem.status === 200, 'member remove');
  const bogus = await call('POST', '/roles/' + tenantRoleId + '/members', { userId: tenantUserId, action: 'promote-everything', reason: '测试未知操作' }, tenantAdminToken);
  assert(bogus.status === 400 && bogus.data.error === 'unknown_action', 'unknown member action must be rejected');
  const afterBogus = await call('GET', '/roles/' + tenantRoleId + '/members', undefined, tenantAdminToken);
  assert(afterBogus.status === 200 && !afterBogus.data.members.some((m) => m.id === tenantUserId), 'unknown member action must not add membership');
});
await test('权限授予防提权：低权限管理员不能临时授予未持有权限', async () => {
  const roleRes = await call('POST', '/roles', { scope: 'tenant', name: '仅临时授权角色', permissions: [{ key: 'tenant.temp_grants.manage' }, { key: 'tenant.roles.create' }, { key: 'tenant.roles.edit' }, { key: 'tenant.roles.permissions' }] }, tenantAdminToken);
  assert(roleRes.status === 200 && roleRes.data.role && roleRes.data.role.id, 'low role create ' + JSON.stringify(roleRes.data));
  const lowRole = roleRes.data.role.id;
  const userRes = await call('POST', '/tenant/users', { email: 'lowpriv@test.example', nickname: '低权限用户', roleId: lowRole, userType: 'reader', password: 'LowPrivPass123!' }, tenantAdminToken);
  assert(userRes.status === 200 && userRes.data.user && userRes.data.user.id, 'low user create ' + JSON.stringify(userRes.data));
  const loginRes = await call('POST', '/auth/login', { email: 'lowpriv@test.example', password: 'LowPrivPass123!' });
  assert(loginRes.status === 200 && loginRes.data.token, 'low user login ' + JSON.stringify(loginRes.data));
  const lowToken = loginRes.data.token;
  const changed = await call('POST', '/auth/change-password', { oldPassword: 'LowPrivPass123!', newPassword: 'LowPrivPass456!' }, lowToken);
  assert(changed.status === 200, 'low user change initial password ' + JSON.stringify(changed.data));
  const bad = await call('POST', '/tenant/temp-grants', { userId: tenantUserId, permissionKey: 'tenant.security.manage', days: 1, reason: '提权测试' }, lowToken);
  assert(bad.status === 403 && bad.data.error === 'permission_denied', 'low user must not grant unheld permission ' + JSON.stringify(bad.data));
  const badRole = await call('POST', '/roles', { scope: 'tenant', name: '提权角色', permissions: [{ key: 'tenant.security.manage' }] }, lowToken);
  assert(badRole.status === 403 && badRole.data.error === 'permission_denied', 'low user must not create role with unheld permission ' + JSON.stringify(badRole.data));
  const badPermPut = await call('PUT', '/roles/' + lowRole + '/permissions', { permissions: [{ key: 'tenant.security.manage' }], reason: '提权测试' }, lowToken);
  assert(badPermPut.status === 403 && badPermPut.data.error === 'permission_denied', 'low user must not update role with unheld permission ' + JSON.stringify(badPermPut.data));
  const allTenantRoles = await call('GET', '/roles?scope=tenant', undefined, tenantAdminToken);
  const highAdminRole = allTenantRoles.data.roles.find((r) => r.roleKey === 'tenant_admin');
  assert(highAdminRole, 'tenant_admin role missing');
  const badParentRole = await call('POST', '/roles', { scope: 'tenant', name: '父角色提权', parentId: highAdminRole.id, permissions: [] }, lowToken);
  assert(badParentRole.status === 403, 'low user must not create role with privileged parent ' + JSON.stringify(badParentRole.data));
  const badParentPatch = await call('PATCH', '/roles/' + lowRole, { parentId: highAdminRole.id, reason: '父角色提权' }, lowToken);
  assert(badParentPatch.status === 403, 'low user must not attach privileged parent to role ' + JSON.stringify(badParentPatch.data));
});
await test('平台租户停用/启用/移入回收站/恢复/导出/支持模式', async () => {
  const suspend = await call('POST', '/platform/tenants/' + tenantId + '/actions', { action: 'suspend', reason: '测试停用' }, ownerToken);
  assert(suspend.status === 200 && suspend.data.status === 'suspended', 'suspend');
  const login = await call('POST', '/auth/login', { email: 'admin@test.example', password: 'TenantPass456!' });
  assert(login.status === 403 && login.data.error === 'tenant_suspended', 'suspended login blocked');
  const enable = await call('POST', '/platform/tenants/' + tenantId + '/actions', { action: 'enable', reason: '测试启用' }, ownerToken);
  assert(enable.status === 200, 'enable');
  const trash = await call('POST', '/platform/tenants/' + tenantId + '/actions', { action: 'trash', reason: '测试回收站' }, ownerToken);
  assert(trash.status === 200 && trash.data.status === 'trashed', 'trash');
  const trashAgain = await call('POST', '/platform/tenants/' + tenantId + '/actions', { action: 'trash', reason: '重复回收站' }, ownerToken);
  assert(trashAgain.status === 409, 'repeat trash should fail ' + JSON.stringify(trashAgain.data));
  const restore = await call('POST', '/platform/tenants/' + tenantId + '/actions', { action: 'restore', reason: '测试恢复' }, ownerToken);
  assert(restore.status === 200 && restore.data.status === 'active', 'restore');
  sqlite.prepare("UPDATE mt_tenants SET status='expired' WHERE id=?").run(tenantId);
  const enableExpired = await call('POST', '/platform/tenants/' + tenantId + '/actions', { action: 'enable', reason: '测试过期启用' }, ownerToken);
  assert(enableExpired.status === 409, 'expired tenant cannot be enabled ' + JSON.stringify(enableExpired.data));
  sqlite.prepare("UPDATE mt_tenants SET status='trashed', deleted_at=?, expires_at=? WHERE id=?").run(Date.now(), Date.now() - 1000, tenantId);
  const restoreExpired = await call('POST', '/platform/tenants/' + tenantId + '/actions', { action: 'restore', reason: '测试过期恢复' }, ownerToken);
  assert(restoreExpired.status === 200 && restoreExpired.data.status === 'expired', 'expired tenant restore must stay expired ' + JSON.stringify(restoreExpired.data));
  sqlite.prepare("UPDATE mt_tenants SET status='active', deleted_at=NULL, expires_at=? WHERE id=?").run(Date.now() + 30 * 86400000, tenantId);
  sqlite.prepare("UPDATE mt_tenants SET status='active' WHERE id=?").run(tenantId);
  const exp = await call('GET', '/platform/tenants/export?reason=测试导出', undefined, ownerToken);
  assert(exp.status === 200 && typeof exp.data === 'string' && exp.data.includes('测试租户'), 'export');
  const enter = await call('POST', '/platform/tenants/' + tenantId + '/actions', { action: 'enter', reason: '支持排查' }, ownerToken);
  assert(enter.status === 200 && enter.data.token && enter.data.supportMode, 'enter support');
  const sm = await call('GET', '/auth/me', undefined, enter.data.token);
  assert(sm.status === 200 && sm.data.supportMode === true && sm.data.effectiveScope === 'tenant', 'support me');
});
await test('设置安全读取/写入与公告发布', async () => {
  const put = await call('PUT', '/settings', { scope: 'platform', key: 'security', value: { passwordMin: 10, loginFailLock: 5 } }, ownerToken);
  assert(put.status === 200, 'settings put ' + JSON.stringify(put.data));
  const get = await call('GET', '/settings?scope=platform', undefined, ownerToken);
  assert(get.status === 200 && get.data.settings.security.value.passwordMin === 10, 'settings get');
  const ann = await call('POST', '/platform/announcements', { title: '维护通知', content: '测试', status: 'active', targetType: 'all' }, ownerToken);
  assert(ann.status === 200, 'announcement');
  const pub = await call('POST', '/platform/announcements/' + ann.data.id + '/publish', { reason: '测试发布' }, ownerToken);
  assert(pub.status === 200, 'announcement publish');
});
await test('数据隐私：平台不能通过租户接口读取租户用户', async () => {
  const r = await call('GET', '/tenant/users', undefined, ownerToken);
  assert(r.status === 403, 'expected 403 got ' + r.status);
});
await test('登录失败锁定与租户彻底销毁', async () => {
  const adm = await call('POST', '/platform/admins', { name: '锁定测试', email: 'lock@example.test', password: 'LockPass123!', roleId: 'role_platform_ops_admin' }, ownerToken);
  assert(adm.status === 200, 'create lock admin');
  for (let i = 0; i < 5; i++) {
    const bad = await call('POST', '/auth/login', { email: 'lock@example.test', password: 'wrong-password' });
    assert(bad.status === 401, 'expected 401 got ' + bad.status);
  }
  const locked = await call('POST', '/auth/login', { email: 'lock@example.test', password: 'LockPass123!' });
  assert(locked.status === 429 && locked.data.error === 'too_many_attempts', 'expected lock got ' + JSON.stringify(locked.data));
  const t = await call('POST', '/platform/tenants', { name: '销毁测试', slug: 'destroy-test', contactEmail: 'destroy@test.example', adminPassword: 'DestroyPass123!' }, ownerToken);
  assert(t.status === 200, 'create destroy tenant');
  const tid = t.data.tenantId;
  const badDestroy = await call('POST', '/platform/tenants/' + tid + '/actions', { action: 'destroy', reason: '测试销毁', confirmName: '错误名称' }, ownerToken);
  assert(badDestroy.status === 400, 'wrong confirm should fail');
  const destroy = await call('POST', '/platform/tenants/' + tid + '/actions', { action: 'destroy', reason: '测试销毁', confirmName: '销毁测试' }, ownerToken);
  assert(destroy.status === 200 && destroy.data.destroyed === true, 'destroy ' + JSON.stringify(destroy.data));
  const detail = await call('GET', '/platform/tenants/' + tid, undefined, ownerToken);
  assert(detail.status === 404, 'destroyed tenant should be gone');
});
console.log(`\n通过 ${pass} 项，失败 ${fail} 项`);
await rm(tmp, { recursive: true, force: true });
if (fail) process.exitCode = 1;
