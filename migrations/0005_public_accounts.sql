-- ============================================================
-- 公开账号可读账号名（D1 / SQLite）
-- 文件：migrations/0005_public_accounts.sql
-- 说明：
--   - 独立于 mt_tenant_users，避免修改既有用户表与旧用户数据。
--   - 账号名在同一租户内大小写不敏感唯一；显示大小写按注册时保留。
--   - 全部语句可重复执行。
-- ============================================================

CREATE TABLE IF NOT EXISTS public_account_names (
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  username_lower TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, user_id),
  UNIQUE (tenant_id, username_lower)
);
