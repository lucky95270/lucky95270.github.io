-- ============================================================
-- Studio GitHub 服务端会话（Cloudflare Pages Functions + D1）
-- 文件：migrations/0006_studio_sessions.sql
-- 说明：
--   - studio_sessions 只保存随机会话令牌的 SHA-256 哈希；GitHub Token 使用
--     AES-256-GCM 加密后存入 github_token_enc，不保存明文。
--   - studio_oauth_tickets 记录已兑换的 OAuth 一次性票据（仅保存票据 jti 的哈希），
--     用于阻止同一票据重放；票据本身由 cms-oauth Worker 加密后短时有效。
--   - 全部语句可重复执行。
-- ============================================================

CREATE TABLE IF NOT EXISTS studio_sessions (
  token_hash TEXT PRIMARY KEY,
  github_token_enc TEXT NOT NULL,
  github_login TEXT NOT NULL DEFAULT '',
  github_user_json TEXT NOT NULL DEFAULT '{}',
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER,
  ip_hash TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_studio_sessions_expires
  ON studio_sessions (expires_at);

CREATE INDEX IF NOT EXISTS idx_studio_sessions_login
  ON studio_sessions (github_login, revoked_at);

CREATE TABLE IF NOT EXISTS studio_oauth_tickets (
  ticket_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_studio_oauth_tickets_expires
  ON studio_oauth_tickets (expires_at);
