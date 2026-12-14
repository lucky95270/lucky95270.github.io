-- ============================================================
-- 博客访问统计 schema（D1 / SQLite）
-- 文件：migrations/0001_analytics.sql
-- 应用：
--   wrangler d1 migrations apply lucky95270-blog --remote
--   或 wrangler d1 execute lucky95270-blog --remote --file=migrations/0001_analytics.sql
-- 说明：全部语句可重复执行（IF NOT EXISTS / INSERT OR IGNORE）。
-- 隐私：不存原始 IP；visitor_hash = SHA-256('analytics:visitor:v1|' + ANALYTICS_SALT + '|' + IP)。
-- 日期：day 为 Asia/Shanghai 的 YYYY-MM-DD；时间戳均为 Unix ms。
-- ============================================================

-- 站点总计（单行 id=1）：总访问次数、累计阅读秒数、最新访问时间
CREATE TABLE IF NOT EXISTS analytics_site (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  visits INTEGER NOT NULL DEFAULT 0,
  reading_seconds INTEGER NOT NULL DEFAULT 0,
  last_visit_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 文章总计：总浏览量、最新访问时间
CREATE TABLE IF NOT EXISTS analytics_articles (
  path TEXT PRIMARY KEY,
  total_views INTEGER NOT NULL DEFAULT 0,
  last_visit_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 文章总访客（按 IP 哈希去重，全站累计）：行数 = 总访客数
CREATE TABLE IF NOT EXISTS analytics_article_visitors (
  path TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  first_seen_at INTEGER NOT NULL,
  PRIMARY KEY (path, visitor_hash)
);

-- 文章按天访问次数（今日访次）
CREATE TABLE IF NOT EXISTS analytics_article_daily (
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  visits INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (day, path)
);

-- 文章按天访客（按 IP 哈希按天去重，今日访客）
CREATE TABLE IF NOT EXISTS analytics_article_daily_visitors (
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  first_seen_at INTEGER NOT NULL,
  PRIMARY KEY (day, path, visitor_hash)
);

-- 站点按天访问次数（今日访次，覆盖所有被统计路径）
CREATE TABLE IF NOT EXISTS analytics_site_daily (
  day TEXT PRIMARY KEY,
  visits INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

-- 站点按天访客（按 IP 哈希按天去重，今日访客）
CREATE TABLE IF NOT EXISTS analytics_site_daily_visitors (
  day TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  first_seen_at INTEGER NOT NULL,
  PRIMARY KEY (day, visitor_hash)
);

-- 阅读会话：sessionId 去重；seconds 为该会话最大累计阅读秒数
CREATE TABLE IF NOT EXISTS analytics_reading_sessions (
  session_id TEXT PRIMARY KEY,
  path TEXT NOT NULL,
  seconds INTEGER NOT NULL DEFAULT 0 CHECK (seconds >= 0),
  first_seen_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 轻量级写接口限流（按 IP 哈希 + 接口 + 分钟窗口）
CREATE TABLE IF NOT EXISTS analytics_rate_limits (
  bucket TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, window_start)
);

CREATE INDEX IF NOT EXISTS idx_article_visitors_hash
  ON analytics_article_visitors (visitor_hash);
CREATE INDEX IF NOT EXISTS idx_article_daily_day
  ON analytics_article_daily (day);
CREATE INDEX IF NOT EXISTS idx_article_daily_visitors_day
  ON analytics_article_daily_visitors (day, path);
CREATE INDEX IF NOT EXISTS idx_site_daily_visitors_day
  ON analytics_site_daily_visitors (day);
CREATE INDEX IF NOT EXISTS idx_reading_path_seconds
  ON analytics_reading_sessions (path, seconds);
CREATE INDEX IF NOT EXISTS idx_reading_updated
  ON analytics_reading_sessions (updated_at);
CREATE INDEX IF NOT EXISTS idx_rate_limits_window
  ON analytics_rate_limits (window_start);
CREATE INDEX IF NOT EXISTS idx_articles_views
  ON analytics_articles (total_views DESC);

-- 站点统计单行（trigger-free：读取接口与 visit/read 都使用 upsert，不依赖触发器）
INSERT OR IGNORE INTO analytics_site (id, visits, reading_seconds, last_visit_at, created_at, updated_at)
VALUES (1, 0, 0, NULL, 0, 0);
