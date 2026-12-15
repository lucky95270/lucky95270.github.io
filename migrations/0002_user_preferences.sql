-- 前台用户配置（服务端持久化，不依赖浏览器 localStorage/cookie）
-- 键使用带密钥的 IP 哈希；后续接入账号体系时可迁移为 user:<id>，旧匿名配置保留兼容。
-- prefs_json 只保存前端白名单配置：主题、默认主题、语言、字号、粒子、分页底栏与书签等。
CREATE TABLE IF NOT EXISTS analytics_user_prefs (
  visitor_hash TEXT PRIMARY KEY,
  prefs_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_prefs_updated
  ON analytics_user_prefs (updated_at);
