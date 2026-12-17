-- ============================================================
-- 多租户博客社区平台：权限 / 用户 / 租户 / 菜单 / 审计
-- 所有业务数据表均带 tenant_id（平台级数据 tenant_id = ''）
-- 迁移可重复执行
-- ============================================================

CREATE TABLE IF NOT EXISTS mt_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version_key TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  price_month_cents INTEGER NOT NULL DEFAULT 0,
  price_year_cents INTEGER NOT NULL DEFAULT 0,
  features_json TEXT NOT NULL DEFAULT '[]',
  quotas_json TEXT NOT NULL DEFAULT '{}',
  benefits_json TEXT NOT NULL DEFAULT '[]',
  trial_days INTEGER NOT NULL DEFAULT 3,
  is_default_trial INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mt_tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  contact_name TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  domain TEXT NOT NULL DEFAULT '',
  plan_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'trial',
  trial_ends_at INTEGER,
  expires_at INTEGER,
  grace_until INTEGER,
  quotas_json TEXT NOT NULL DEFAULT '{}',
  settings_json TEXT NOT NULL DEFAULT '{}',
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_mt_tenants_status ON mt_tenants (status, created_at);
CREATE INDEX IF NOT EXISTS idx_mt_tenants_domain ON mt_tenants (domain);

CREATE TABLE IF NOT EXISTS mt_permissions (
  permission_key TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  module TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  http_method TEXT NOT NULL DEFAULT '',
  api_path TEXT NOT NULL DEFAULT '',
  is_high_risk INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS mt_menus (
  id TEXT PRIMARY KEY,
  parent_id TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL,
  menu_key TEXT NOT NULL,
  label TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '',
  path TEXT NOT NULL DEFAULT '',
  permission_key TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active',
  UNIQUE (scope, menu_key)
);

CREATE TABLE IF NOT EXISTS mt_roles (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  tenant_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  role_key TEXT NOT NULL DEFAULT '',
  builtin INTEGER NOT NULL DEFAULT 0,
  parent_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  description TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (scope, tenant_id, name)
);

CREATE TABLE IF NOT EXISTS mt_role_permissions (
  role_id TEXT NOT NULL,
  permission_key TEXT NOT NULL,
  data_scope TEXT NOT NULL DEFAULT 'tenant',
  PRIMARY KEY (role_id, permission_key)
);
CREATE INDEX IF NOT EXISTS idx_mt_role_permissions_key ON mt_role_permissions (permission_key);

CREATE TABLE IF NOT EXISTS mt_platform_users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL DEFAULT '',
  role_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  must_change_password INTEGER NOT NULL DEFAULT 0,
  last_login_at INTEGER,
  created_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mt_tenant_users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  nickname TEXT NOT NULL,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL DEFAULT '',
  role_id TEXT NOT NULL DEFAULT '',
  user_type TEXT NOT NULL DEFAULT 'reader',
  status TEXT NOT NULL DEFAULT 'active',
  must_change_password INTEGER NOT NULL DEFAULT 0,
  muted_until INTEGER,
  mute_reason TEXT NOT NULL DEFAULT '',
  ban_reason TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  level_id TEXT NOT NULL DEFAULT '',
  growth_value INTEGER NOT NULL DEFAULT 0,
  remark TEXT NOT NULL DEFAULT '',
  invited_by TEXT NOT NULL DEFAULT '',
  last_login_at INTEGER,
  last_active_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  UNIQUE (tenant_id, email)
);
CREATE INDEX IF NOT EXISTS idx_mt_tenant_users_tenant ON mt_tenant_users (tenant_id, status, last_active_at);

CREATE TABLE IF NOT EXISTS mt_tenant_user_roles (
  user_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS mt_invites (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  email TEXT NOT NULL,
  role_id TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  invited_by TEXT NOT NULL DEFAULT '',
  expires_at INTEGER NOT NULL,
  accepted_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mt_invites_token ON mt_invites (token_hash);
CREATE INDEX IF NOT EXISTS idx_mt_invites_tenant ON mt_invites (tenant_id, status);

CREATE TABLE IF NOT EXISTS mt_password_resets (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mt_password_resets_token ON mt_password_resets (token_hash);

CREATE TABLE IF NOT EXISTS mt_sessions (
  token_hash TEXT PRIMARY KEY,
  user_type TEXT NOT NULL,
  user_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL DEFAULT '',
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER,
  ip_hash TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  support_mode INTEGER NOT NULL DEFAULT 0,
  support_tenant_id TEXT NOT NULL DEFAULT '',
  support_limited INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_mt_sessions_user ON mt_sessions (user_type, user_id, revoked_at);

CREATE TABLE IF NOT EXISTS mt_audit_logs (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  tenant_id TEXT NOT NULL DEFAULT '',
  actor_type TEXT NOT NULL DEFAULT '',
  actor_id TEXT NOT NULL DEFAULT '',
  actor_name TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  object_type TEXT NOT NULL DEFAULT '',
  object_id TEXT NOT NULL DEFAULT '',
  object_label TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  reason_code TEXT NOT NULL DEFAULT '',
  before_json TEXT NOT NULL DEFAULT '',
  after_json TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mt_audit_scope_time ON mt_audit_logs (scope, tenant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_mt_audit_actor ON mt_audit_logs (actor_type, actor_id, created_at);

CREATE TABLE IF NOT EXISTS mt_announcements (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  tenant_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  target_type TEXT NOT NULL DEFAULT 'all',
  target_ids_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft',
  starts_at INTEGER,
  ends_at INTEGER,
  created_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mt_announcements_scope ON mt_announcements (scope, status, starts_at);

CREATE TABLE IF NOT EXISTS mt_notifications (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  recipient_email TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL DEFAULT 'in_app',
  type TEXT NOT NULL DEFAULT 'system',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'unread',
  created_at INTEGER NOT NULL,
  read_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_mt_notifications_user ON mt_notifications (tenant_id, user_id, status, created_at);

CREATE TABLE IF NOT EXISTS mt_support_grants (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  platform_user_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  granted_by TEXT NOT NULL DEFAULT '',
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mt_support_tenant ON mt_support_grants (tenant_id, platform_user_id, expires_at);

CREATE TABLE IF NOT EXISTS mt_settings (
  scope TEXT NOT NULL,
  tenant_id TEXT NOT NULL DEFAULT '',
  key TEXT NOT NULL,
  value_json TEXT NOT NULL DEFAULT '{}',
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (scope, tenant_id, key)
);

CREATE TABLE IF NOT EXISTS mt_temp_grants (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role_id TEXT NOT NULL DEFAULT '',
  permission_key TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  granted_by TEXT NOT NULL DEFAULT '',
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mt_temp_grants_user ON mt_temp_grants (tenant_id, user_id, expires_at);

CREATE TABLE IF NOT EXISTS mt_user_tags (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'manual',
  rule_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (tenant_id, name)
);

CREATE TABLE IF NOT EXISTS mt_user_tag_links (
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, tag_id)
);

CREATE TABLE IF NOT EXISTS mt_levels (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  min_growth INTEGER NOT NULL DEFAULT 0,
  privileges_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mt_blacklists (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'ip',
  value TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  expires_at INTEGER,
  created_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mt_blacklists_tenant ON mt_blacklists (tenant_id, kind);

CREATE TABLE IF NOT EXISTS mt_realname_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  real_name TEXT NOT NULL DEFAULT '',
  id_type TEXT NOT NULL DEFAULT 'id_card',
  id_number_masked TEXT NOT NULL DEFAULT '',
  id_number_hash TEXT NOT NULL DEFAULT '',
  face_result TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  reason TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT NOT NULL DEFAULT '',
  submitted_at INTEGER NOT NULL,
  reviewed_at INTEGER
);

CREATE TABLE IF NOT EXISTS mt_appeals (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'account',
  target_id TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  evidence_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending',
  resolution TEXT NOT NULL DEFAULT '',
  handled_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);

CREATE TABLE IF NOT EXISTS mt_tenant_menus (
  tenant_id TEXT NOT NULL,
  menu_key TEXT NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER,
  PRIMARY KEY (tenant_id, menu_key)
);

CREATE TABLE IF NOT EXISTS mt_records (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  tenant_id TEXT NOT NULL DEFAULT '',
  resource TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  data_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_mt_records_scope_resource ON mt_records (scope, tenant_id, resource, updated_at);

CREATE TABLE IF NOT EXISTS mt_login_attempts (
  bucket TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  first_at INTEGER NOT NULL,
  locked_until INTEGER,
  updated_at INTEGER NOT NULL
);
