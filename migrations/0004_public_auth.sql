-- ============================================================
-- 公开账号、公开会话、找回密码与限流（D1 / SQLite）
-- 文件：migrations/0004_public_auth.sql
-- 说明：
--   - 公开注册用户统一归属默认租户，不信任客户端传入的 tenant_id。
--   - 公开会话与后台 mt_sessions 物理隔离，令牌只保存 SHA-256 哈希。
--   - 全部语句可重复执行（IF NOT EXISTS / INSERT OR IGNORE / 幂等 SELECT）。
-- ============================================================

-- 公开用户会话：与后台 mt_sessions 隔离，防止公开令牌进入后台鉴权路径
CREATE TABLE IF NOT EXISTS public_sessions (
  token_hash TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER,
  ip_hash TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_public_sessions_user
  ON public_sessions (tenant_id, user_id, revoked_at);
CREATE INDEX IF NOT EXISTS idx_public_sessions_expires
  ON public_sessions (expires_at);

-- 公开账号密码重置：独立于后台 mt_password_resets，令牌同样只保存哈希
CREATE TABLE IF NOT EXISTS public_password_resets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL,
  requested_ip_hash TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_public_password_resets_user
  ON public_password_resets (tenant_id, user_id, used_at);
CREATE INDEX IF NOT EXISTS idx_public_password_resets_expires
  ON public_password_resets (expires_at);

-- 公开认证固定窗口限流（key 为带盐哈希，不保存原始 IP / 邮箱）
CREATE TABLE IF NOT EXISTS public_auth_rate_limits (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_public_auth_rate_limits_expires
  ON public_auth_rate_limits (expires_at);

-- 公开账号邮件投递记录：只保存投递元数据，不保存重置令牌或重置链接
CREATE TABLE IF NOT EXISTS public_auth_deliveries (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL DEFAULT '',
  recipient_email TEXT NOT NULL,
  purpose TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  error_code TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  completed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_public_auth_deliveries_user
  ON public_auth_deliveries (tenant_id, user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_public_auth_deliveries_email
  ON public_auth_deliveries (recipient_email, created_at);

-- 公开登录按小写邮箱查找（普通索引，不改变既有唯一约束）
CREATE INDEX IF NOT EXISTS idx_mt_tenant_users_tenant_email_lower
  ON mt_tenant_users (tenant_id, lower(email));

-- 默认公开租户（稳定 ID / slug，供公开注册与登录归属）
INSERT OR IGNORE INTO mt_tenants (
  id, name, slug, contact_name, contact_email, contact_phone, domain,
  plan_id, status, trial_ends_at, expires_at, quotas_json, settings_json,
  cancel_at_period_end, created_by, created_at, updated_at
)
VALUES (
  'tenant_default',
  '硅上微光',
  'default',
  '',
  'lucky95270@users.noreply.github.com',
  '',
  '',
  'plan_free',
  'active',
  NULL,
  NULL,
  '{"users":100,"storageMb":1024,"articles":100,"apiCalls":10000,"domains":1}',
  '{"publicRegistration":true,"defaultReaderRole":"tenant_reader"}',
  0,
  'migration_0004',
  0,
  0
);

-- 默认租户内置管理员角色（tenant_admin 在代码中直接拥有通配权限）
INSERT OR IGNORE INTO mt_roles (
  id, scope, tenant_id, name, role_key, builtin, parent_id, status,
  description, created_at, updated_at
)
SELECT
  'role_tenant_default_admin', 'tenant', t.id, '租户管理员', 'tenant_admin', 1, '', 'active',
  '默认租户内置管理员角色', 0, 0
FROM mt_tenants t
WHERE t.id = 'tenant_default' OR t.slug = 'default'
ORDER BY CASE WHEN t.id = 'tenant_default' THEN 0 ELSE 1 END
LIMIT 1;

-- 默认租户普通用户角色（公开注册用户默认归属，不拥有后台管理权限）
INSERT OR IGNORE INTO mt_roles (
  id, scope, tenant_id, name, role_key, builtin, parent_id, status,
  description, created_at, updated_at
)
SELECT
  'role_tenant_default_reader', 'tenant', t.id, '普通用户', 'tenant_reader', 1, '', 'active',
  '公开注册用户默认角色', 0, 0
FROM mt_tenants t
WHERE t.id = 'tenant_default' OR t.slug = 'default'
ORDER BY CASE WHEN t.id = 'tenant_default' THEN 0 ELSE 1 END
LIMIT 1;
