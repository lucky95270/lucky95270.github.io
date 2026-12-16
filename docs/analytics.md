# 真实访问统计（Cloudflare Pages Functions + D1）

博客的访问/阅读/站点统计后端：静态页（GitHub Pages 与 pages.dev 共用）把事件上报到
`https://lucky95270-blog.pages.dev/api/analytics/*`，数据落在现有 D1 数据库 `lucky95270-blog`
（id `3dd5b26e-c9ee-494a-8e73-ddf91abfd874`）的 `analytics_*` 表中，前端再通过 `overview` 读取
站点数据与文章浏览量用于侧栏排序、`post-stats` 展示。**没有任何模拟或预置统计数字**，未访问过的
文章显示 0 / —。

> 写入统计的只有真实请求：`visit`（页面访问）与 `read`（阅读心跳）。bot / 预取请求、非法请求、
> 被限流请求都不会写入。

## 1. 文件与职责

| 文件 | 说明 |
| --- | --- |
| `functions/api/analytics/_shared.js` | 共享逻辑：校验、CORS、哈希、限流、D1 SQL、四个处理函数（`handleVisit/handleRead/handleOverview/handlePreferences`）。Pages 会忽略下划线开头的文件，不暴露为路由。 |
| `functions/api/analytics/visit.js` | `POST /api/analytics/visit` 薄封装。 |
| `functions/api/analytics/read.js` | `POST /api/analytics/read` 薄封装。 |
| `functions/api/analytics/overview.js` | `GET /api/analytics/overview` 薄封装。 |
| `functions/api/analytics/preferences.js` | `GET/POST /api/analytics/preferences` 薄封装：服务端用户配置。 |
| `migrations/0001_analytics.sql` | D1 统计 schema（9 张表 + 索引 + 种子行），可重复执行。 |
| `migrations/0002_user_preferences.sql` | D1 用户配置表 `analytics_user_prefs`，可重复执行。 |
| `wrangler.toml` | Pages 配置：`pages_build_output_dir = "_site"`、D1 绑定 `ANALYTICS_DB`、`migrations_dir = "migrations"`。 |
| `tools/test-analytics.mjs` | 自测脚本（进程内 node:sqlite 模拟 D1；也支持 `--base-url` 打 HTTP）。 |
| `docs/analytics.md` | 本文档。 |

前端接入在 `assets/js/main.js`（`initAnalytics`/`getAnalyticsOverview`/`initCategories`）与
`_includes/post-stats.html`；`_includes/head.html` 的 `window.MG_ANALYTICS` 提供 origin/timezone。
后端不依赖前端任何文件。

## 2. 指标口径

日期一律按 **Asia/Shanghai（UTC+8）** 切天，存储为 `YYYY-MM-DD`；所有时间戳为 **Unix ms**。

| 指标 | 口径 | 存储 |
| --- | --- | --- |
| 文章总浏览量 `totalViews` | 该文章路径每次有效 `visit` +1 | `analytics_articles.total_views` |
| 文章总访客 `totalVisitors` | 该文章历史上不同 IP 哈希的数量（全站累计去重） | `analytics_article_visitors` 行数 |
| 文章今日访客 `todayVisitors` | 今天访问该文章的不同 IP 哈希数量 | `analytics_article_daily_visitors`（按 day+path 去重） |
| 文章今日访次 `todayVisits` | 今天打开该文章的次数（刷新/重新进入都计） | `analytics_article_daily.visits` |
| 文章最新访问 `lastVisitAt` | 最近一次有效访问时间 | `analytics_articles.last_visit_at` |
| 文章平均阅读时长 `averageReadingSeconds` | 该路径下 `seconds > 0` 的阅读会话的 `AVG(seconds)`，四舍五入到整数秒；无会话为 0 | `analytics_reading_sessions` 聚合 |
| 站点总访问量 `site.visits` | 所有有效 `visit` 次数（文章 + 普通站内路径） | `analytics_site.visits` |
| 站点累计阅读时长 `site.readingSeconds` | 所有阅读会话的最大累计秒数之和（每次心跳后按当前会话总和重算） | `analytics_site.reading_seconds` |
| 站点最新访问 `site.lastVisitAt` | 最近一次有效访问时间（阅读心跳不改它） | `analytics_site.last_visit_at` |
| 站点今日访客 `site.todayVisitors`（额外字段） | 今天访问过站点的不同 IP 哈希数量 | `analytics_site_daily_visitors` 行数 |
| 站点今日访次 `site.todayVisits`（额外字段） | 今天所有被统计路径的访问次数 | `analytics_site_daily.visits` |

**访客标识**：`visitor_hash = SHA-256('analytics:visitor:v1|' + ANALYTICS_SALT + '|' + IP)` 的 64 位十六进制。
IP 取自 `CF-Connecting-IP`（生产由 Cloudflare 注入），缺失时回退 `X-Forwarded-For` 首项，再缺失记 `unknown`。
**不存原始 IP，也不下发 cookie / localStorage 标识**；限流 bucket 也用哈希后的 visitor_hash。

**访问去重口径**：

- 同一 IP 同一天重复访问同一文章：`totalViews`/`todayVisits` 继续 +1，`todayVisitors`/`totalVisitors` 不变。
- 同一 IP 换一天再访问：`todayVisitors` 重新计 1，`totalVisitors` 仍只算 1。
- 同一 IP 访问普通站内路径（如 `/about/`）：只增加站点 visits/今日访次；`article` 返回 `null`；不计入任何文章。
- `visit` **不做页面级幂等**——它表示"一次页面打开"，由前端保证一次页面加载只调用一次（见 §10）。
- 只统计合法路径：文章 URL `/YYYY/MM/DD/slug/`（必须带尾部 `/`，slug 为单段，日期 2000–2100 且月日合法）或普通站内路径
  （`/`、`/about/`、`/tags/` 等）。`/api/**`、`/studio/**`、`/admin/**`、`/assets/**`、`/upload*`、`/edit*`、
  带静态扩展名的文件（`.xml/.json/.txt/.js/.css/图片…`）、含 `?`/`#`/`..`/`//`/反斜杠/空白/非法 `%` 的路径一律 400 `invalid_path`。
  路径最长 180 字符；非 ASCII 路径按浏览器 `location.pathname` 的百分号编码原样存储（不同写法的同一路径会被视为不同 key，前端统一用 `location.pathname` 即可）。

**阅读口径**：

- 前端每个页面加载生成一个 `sessionId`（建议 `crypto.randomUUID()`；格式 `[A-Za-z0-9_-]{16,64}`），
  每 10 秒左右发送**本次会话累计阅读秒数** `seconds`（只在页面可见时计时）。
- 服务端按 `sessionId` 取最大值：重复发送相同值、发送更小值都不改变记录；发送更大值则覆盖。
  同一 `sessionId` 首次绑定到某个 `path`，之后携带不同 `path` 的请求不会更新该会话（也不报错）。
- `seconds` 必须是 JSON number，`0 <= seconds <= 14400`（4 小时），服务端四舍五入为整数；越界返回 400 `invalid_seconds`。
- `averageReadingSeconds` 只统计 `seconds > 0` 的会话（0 秒会话不拉低平均值）；`site.readingSeconds` 始终是全部会话秒数之和。
- 阅读心跳**不增加访问量，也不改 `lastVisitAt`**；`read` 成功响应带最新的 `site` 快照（见 §4），前端据此更新侧栏访问时长。
- 普通站内路径也可以上报阅读心跳（前端目前对所有页面都计时）；只有文章路径的平均时长会通过 `visit` 的文章快照暴露出来。

**"今日"如何重置**：没有定时清零任务；`today*` 来自 `day` 维度表，跨天自然从新的一天开始计数。历史按天行保留，可做后续归档/趋势。

## 3. 数据模型（`migrations/0001_analytics.sql`）

| 表 | 主键 | 用途 |
| --- | --- | --- |
| `analytics_site` | `id`（固定 1） | 站点累计：`visits`、`reading_seconds`、`last_visit_at`、`created_at`、`updated_at` |
| `analytics_articles` | `path` | 文章累计：`total_views`、`last_visit_at`、`created_at`、`updated_at` |
| `analytics_article_visitors` | `(path, visitor_hash)` | 文章历史访客去重（行数 = 总访客） |
| `analytics_article_daily` | `(day, path)` | 文章按天访次 |
| `analytics_article_daily_visitors` | `(day, path, visitor_hash)` | 文章按天访客去重 |
| `analytics_site_daily` | `day` | 站点按天访次 |
| `analytics_site_daily_visitors` | `(day, visitor_hash)` | 站点按天访客去重 |
| `analytics_reading_sessions` | `session_id` | 阅读会话：`path`、`seconds`（最大累计）、`first_seen_at`、`updated_at` |
| `analytics_rate_limits` | `(bucket, window_start)` | 写接口限流（分钟窗口计数，写入时顺便清理 2 小时前的旧窗口） |
| `analytics_user_prefs`（0002） | `visitor_hash` | 前台用户配置 JSON（主题/默认主题/语言/字号/粒子/分页底栏/书签/界面状态），仅白名单字段，按 IP 哈希区分访客 |

设计取舍：

- 不依赖数据库触发器。`site.reading_seconds` 在每次 `read` 的同一个 `db.batch()` 事务里用
  `UPDATE ... SET reading_seconds = (SELECT SUM(seconds) FROM analytics_reading_sessions)` 重算，
  天然与会话最大秒数一致、无并发竞态；`visit` 与 `read` 只做增量字段更新，互不覆盖。
- 访客总数用"去重表行数"计算而不是冗余计数器，避免 `INSERT OR IGNORE` 的 changes 依赖。
- 所有写操作走 `db.batch()`（单事务）；`visit` 一次约 8–10 条语句、`read` 一次约 7 条（含快照查询）。
- 所有用户输入都走 D1 预处理语句 `bind()`；SQL 字符串里没有拼接用户数据。

## 4. API 契约

所有响应均为 `application/json; charset=utf-8`，带 `X-Content-Type-Options: nosniff`、`Vary: Origin`。
错误统一为 `{ "ok": false, "error": "<code>" }`，`Cache-Control: no-store`，不返回堆栈/内部信息。

### 4.1 `POST /api/analytics/visit`

请求：`Content-Type: application/json`，body `{ "path": string }`（可带其他字段，忽略）。body 上限 4096 字节。

响应 `200`：

```json
{
  "ok": true,
  "article": {
    "todayVisitors": 1,
    "todayVisits": 1,
    "totalViews": 1,
    "totalVisitors": 1,
    "lastVisitAt": 1797276044400,
    "averageReadingSeconds": 0
  },
  "site": {
    "visits": 1,
    "readingSeconds": 0,
    "lastVisitAt": 1797276044400,
    "todayVisitors": 1,
    "todayVisits": 1
  }
}
```

- `article` 为 `null`：当 `path` 是普通站内路径（非 `/YYYY/MM/DD/slug/`）。
- `lastVisitAt` 可为 `null`（无记录）。
- 额外字段：`site.todayVisitors` / `site.todayVisits`（本次新增，前端可按需使用；契约里的
  `site.visits/readingSeconds/lastVisitAt` 保持不变）。
- 被过滤的请求（bot / 预取）仍返回 `200` 与**未变动的快照**，并附加
  `"filtered": true, "filter": "bot" | "prefetch"`，不写入任何统计。
- 响应头：`Cache-Control: no-store`；CORS 见 §5。

### 4.2 `POST /api/analytics/read`

请求 body：`{ "path": string, "sessionId": string, "seconds": number }`。

响应 `200`：

```json
{
  "ok": true,
  "averageReadingSeconds": 20,
  "site": {
    "visits": 3,
    "readingSeconds": 40,
    "lastVisitAt": 1797276044400,
    "todayVisitors": 2,
    "todayVisits": 3
  }
}
```

- `averageReadingSeconds` = 该 `path` 当前的平均阅读秒数（整数）。
- `site` 为最新站点快照（`visits` / `readingSeconds` / `lastVisitAt`，外加 `todayVisitors` / `todayVisits`）。
  **本字段是应前端需求新增的**：契约原本只有 `{ok, averageReadingSeconds}`，现增加 `site`，向后兼容。
- 被过滤的请求返回 `200` + 当前 `averageReadingSeconds` + 当前 `site` + `filtered/filter`，不写入。
- `Cache-Control: no-store`。

### 4.3 `GET /api/analytics/overview`

响应 `200`：

```json
{
  "ok": true,
  "site": {
    "visits": 12,
    "readingSeconds": 345,
    "lastVisitAt": 1797276044400,
    "todayVisitors": 3,
    "todayVisits": 5
  },
  "posts": {
    "/2026/12/13/style-test/": 1,
    "/2026/12/12/one-sentence-interface/": 4
  }
}
```

- `posts` 只包含被访问过的文章路径（key 即上报的 `path`，保证与前端 `location.pathname` 一致），值为 `totalViews`，
  按浏览量降序、路径升序排列（JSON 对象保持该插入顺序，但前端不应依赖顺序）。
- **可选只读文章统计**：`GET /api/analytics/overview?article=<文章路径>`（路径需 URL 编码；JS 中直接
  `encodeURIComponent(articlePath)` 即可）会额外返回 `article` 对象（字段同 `visit` 的 `article`），
  用于手动刷新按钮读取单篇最新数据；**不会写入访问/阅读数据**，响应为 `Cache-Control: no-store` 且不返回 ETag。
  非文章路径返回 400 `invalid_article_path`。不带 `article` 参数时响应保持 `{site, posts}` 原契约。

### 4.4 `GET/POST /api/analytics/preferences`

服务端用户配置，供前台主题、语言、字号、粒子、书签、界面状态与分页底栏默认设置使用。**不写 cookie、不依赖浏览器 localStorage**；访客身份按与统计相同的带密钥 IP 哈希（`analytics_user_prefs.visitor_hash`）隔离，后续接入账号时可迁移为账号键。

- `GET`：返回 `{ok:true, prefs}`；没有配置时 `prefs` 为 `{}`。响应 `Cache-Control: no-store`，不写库。
- `POST`：请求 `{prefs:{...}}`，body 上限 16KB；为支持跨域 keepalive 简单请求，额外接受 `Content-Type: text/plain`（仅本接口；visit/read 仍要求 `application/json`），服务端同样按 JSON 解析并做白名单校验；允许字段：`theme/defaultTheme/lang/font/particles/pager/bookmarks/tocHidden/viewModes`。服务端按白名单合并并收敛：主题/语言/分页主题/宽松度必须命中枚举；字号、分页字号、按钮大小和粒子参数按范围限制；书签仅允许站内 `/` 开头路径、最多 200 条；未知字段丢弃。返回 `{ok:true, prefs:完整配置}`。
- `pager` 字段：`pageSize`(1–10000)、`collapsed`、`autoHide`、`density`(compact/comfortable)、`fontSize`(0.75–1.35)、`buttonSize`(0.75–1.35)、`theme`(auto/light/dark/accent)。默认 `pageSize=10`、`density=compact`、`fontSize=1`、`buttonSize=1`、`theme=auto`、不折叠、不自动隐藏。
- `particles` 字段：`speed`(0.4–2.5)、`size`(0.5–2.2)、`count`(0 表示自动；1–5000 任意整数)、`color`(`accent`/`rainbow`/`#rrggbb`)、`mode`(`dots`/`lines`/`feather`/`ink`)。
- 侧栏折叠是**当前页面的手动操作**，不自动折叠、不写入本接口；每个页面默认展开，用户可点侧栏顶部按钮收起、点顶栏按钮展开。
- 限流：每 IP 哈希每分钟 360 次；`OPTIONS` / CORS / 方法限制与其余接口一致；缺盐/缺库/未迁移返回 503。
- 前端 `assets/js/prefs.js` 在首屏脚本阶段读取（带时间戳、no-store）；首屏暂时隐藏正文避免主题闪烁，读取失败或超时回退默认/旧本地配置；旧版 `mg-*` localStorage 与 cookie 仅做一次性迁移，成功后清理。刷新按钮不会写入本接口。
- 缓存：`Cache-Control: public, max-age=30, s-maxage=60, stale-while-revalidate=120`；带 `ETag`；
  `If-None-Match` 命中时返回 `304`（空 body，仍带 CORS/ETag/Cache-Control）。
  经过 Cloudflare 边缘后 ETag 可能显示为弱标签 `W/"..."`；处理函数同时接受强/弱 ETag 的比较（也接受 `*`）。直接访问时 **无需** `no-store`；
  前端若希望每次拿最新数据可继续用 `cache: 'no-store'`（会绕过浏览器缓存，功能不受影响）。
- 支持 `HEAD`（200，无 body，头一致）。

### 4.4 错误码

| HTTP | error | 触发 |
| --- | --- | --- |
| 400 | `invalid_json` | body 为空或不是合法 JSON |
| 400 | `invalid_body` | JSON 不是对象（数组/null/数字等），或读取失败 |
| 400 | `invalid_path` | 路径缺失/类型错/超过 180 字符/不在允许范围（见 §2） |
| 400 | `invalid_session` | `sessionId` 缺失或不符合 `^[A-Za-z0-9_-]{16,64}$` |
| 400 | `invalid_seconds` | `seconds` 不是 number、为负、> 14400 |
| 400 | `invalid_article_path` | overview 的 `article` 参数不是合法文章路径 |
| 403 | `forbidden_origin` | 带 `Origin` 且不在白名单（`https://lucky95270.github.io`、`https://lucky95270-blog.pages.dev`） |
| 405 | `method_not_allowed` | 方法不对（带 `Allow` 头：写入 `POST, OPTIONS`；overview `GET, HEAD, OPTIONS`） |
| 413 | `payload_too_large` | body 超过 4096 字节（或 `Content-Length` 声明超限） |
| 415 | `unsupported_media_type` | 写接口 `Content-Type` 不是 `application/json` |
| 429 | `rate_limited` | 同 IP 同接口超过每分钟限制（带 `Retry-After` 秒数，1–60） |
| 503 | `analytics_unavailable` | 未绑定 `ANALYTICS_DB` |
| 503 | `analytics_unconfigured` | 未配置 `ANALYTICS_SALT`（或长度 < 16） |
| 503 | `analytics_not_initialized` | 数据库缺少 analytics 表/索引（migration 未应用） |
| 500 | `internal_error` | 其他服务端异常（仅写入 `console.error`，不返回细节） |

`OPTIONS` 预检：允许来源返回 `204` + `Access-Control-Allow-Origin: <origin>` /
`Access-Control-Allow-Methods` / `Access-Control-Allow-Headers: Content-Type, Accept` / `Access-Control-Max-Age: 86400`；
未知来源返回 `403` 且不发放 CORS 头。

## 5. 安全、隐私与滥用防护

- **CORS/Origin**：白名单仅 `https://lucky95270.github.io` 与 `https://lucky95270-blog.pages.dev`
  （不需要 `Access-Control-Allow-Credentials`；不使用 cookie）。带其他 `Origin` 的请求（含 GET/OPTIONS）直接 403；
  没有 `Origin` 的请求（同源浏览器请求、curl 等）放行。**预览部署域名（`*.lucky95270-blog.pages.dev`）不在白名单**；
  从预览域名调用会被 403，这是有意限制。
- **写接口 CSRF 面**：visit/read 要求 `Content-Type: application/json`，跨站 `text/plain` 简单请求会被 415 拒绝；preferences 为支持 keepalive 保存接受 `text/plain`，仍受 Origin 白名单与字段白名单/范围校验保护，只保存非敏感展示设置；
  带 JSON 的跨站请求会触发预检，非白名单来源拿不到 CORS 头且被 403。
- **输入校验**：路径白名单式校验、`sessionId` 正则、`seconds` 数值范围、body 字节上限、只接受 JSON 对象；
  所有变量经参数绑定。
- **bot / 预取过滤**：空 UA、短 UA（< 10 字符）、常见 bot/crawler/spider 关键词、脚本客户端
  （curl/wget/python-requests/node-fetch/undici/Postman 等）、无头浏览器（HeadlessChrome/Playwright/Puppeteer/PhantomJS）、
  监控探针（UptimeRobot/Pingdom/Datadog 等）以及 `Sec-Purpose: prefetch|prerender`、`Purpose: prefetch`、`X-Moz: prefetch`
  一律不写入（返回 `filtered: true`）。已知 bot UA 列表是正则常量（`_shared.js` 的 `BOT_UA_RE`/`GENERIC_BOT_RE`），
  误杀风险低但并非完整 bot 数据库；正常浏览器 UA 均通过。
- **轻量限流**：按 `visitor_hash` + 接口 + 分钟窗口计数（D1 表，跨实例生效）——
  `visit` 每 IP 每分钟 40 次，`read` 每 IP 每分钟 90 次（前端 10 秒一次心跳约 6 次/分，余量充足）。
  超限返回 `429 rate_limited` + `Retry-After`，不写入统计。写入时顺带删除 2 小时前的窗口行，表不会无限增长。
  注意：NAT 后多人共享 IP 时按同一 IP 计；IPv6 轮换可绕过限流——这是 IP 口径的固有限制，见 §11。
- **ANALYTICS_SALT**：IP 哈希的密钥，仅存于 Pages secret（production），不进仓库、不进 wrangler.toml、不打日志。
  代码要求长度 ≥ 16 字符，否则 503 `analytics_unconfigured`；overview 不需要盐也能读。
  盐已由站长在 Pages 项目 production 环境设置（`wrangler pages secret list` 可见 `ANALYTICS_SALT: Value Encrypted`）。
  修改盐会改变所有 IP 的 visitor_hash：`totalViews`/`visits`/`readingSeconds` 不受影响，但**总访客/今日访客会从零重新累计**；
  如需轮换请先明确接受该影响，并同步更新各部署环境。
- **不记录**：原始 IP、完整 UA、Referer、Cookie、设备指纹、地理位置、账号身份。只存哈希与聚合数值。
- **错误信息**：统一 `{ok:false,error}`，不暴露 SQL/堆栈；服务端异常仅 `console.error` 到 Workers 日志。
- **IP 是当前统计口径**：按 IP 去重意味着 NAT 后的多人会被算作 1 个访客、动态 IP 的用户可能被多算，IPv6 用户也可能被按地址重复计。
  后续接入账号体系后的扩展点：
  1. 在 `visit`/`read` 增加可验证的账号标识（例如本站登录会话/签名的 user id），把 `visitor_hash` 作为匿名回退；
  2. 去重键从 `visitor_hash` 换成 `user:<id>` 或对已登录用户另建 `analytics_*_daily_users` 表，保持旧数据可读；
  3. 平均阅读/今日数据口径不变，仅替换"访客"维度；`overview` 契约保持 `{site, posts}` 不变。
  前端 `post-stats` 的帮助文案已说明"当前按访问方 IP 统计…后续接入账号体系后改为按账号统计"。

## 6. 当前生产状态（2026-12-15 核对）

- D1 `lucky95270-blog`：`d1_migrations` 有 `0001_analytics.sql`（applied_at `2026-12-14 19:19:30` UTC），
  `wrangler d1 migrations list lucky95270-blog --remote` → `No migrations to apply!`；再次执行
  `wrangler d1 execute lucky95270-blog --remote --file=migrations/0001_analytics.sql` 为 18 条语句、0 写入（幂等）。
- Pages 项目 `lucky95270-blog`：production 环境已绑定 `ANALYTICS_DB`（D1 `lucky95270-blog`）与 secret
  `ANALYTICS_SALT`；`wrangler.toml` 已随部署生效（production/preview 的 D1 绑定均可见）。
- 线上只读探针（不写入）：`GET overview` 200 且带 CORS/ETag/Cache-Control；非白名单 Origin 403；
  `OPTIONS visit` 204；bot UA 的 `visit`/`read` 返回 `filtered:true` 且不改变统计；非法路径 400 `invalid_path`；
  联调产生的测试记录曾清理；现在的数字来自真实访客。
- 远程 D1 上用同一套 SQL 做过一次写入-核对-清理的冒烟（`article_views 2 / visitors 1 / daily visits 2 / session 25s / avg 25 / site 2/25`，
  随后清理为 0），验证 UPSERT `WHERE`、平均时长与站点累计在真实 D1 上语义符合预期。

## 7. 迁移（D1 schema）

```bash
# 应用全部迁移（推荐；会维护 d1_migrations 表）
wrangler d1 migrations apply lucky95270-blog --remote

# 或不依赖迁移表，直接执行（SQL 本身幂等）
wrangler d1 execute lucky95270-blog --remote --file=migrations/0001_analytics.sql

# 本地（wrangler pages dev 用）
wrangler d1 migrations apply lucky95270-blog --local
```

验证：

```bash
wrangler d1 execute lucky95270-blog --remote --command \
  "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'analytics_%' ORDER BY name"
# 期望 9 张表：analytics_article_daily, analytics_article_daily_visitors, analytics_article_visitors,
# analytics_articles, analytics_rate_limits, analytics_reading_sessions, analytics_site,
# analytics_site_daily, analytics_site_daily_visitors
```

注意：`migrations/` 目前只有 `0001_analytics.sql`；以后加迁移请按 `0002_xxx.sql` 递增，并保持向前兼容
（先迁移再发代码；旧代码不读新列）。

## 8. 部署

1. **D1 migration**：生产已应用（见 §6）。以后新增迁移先 `wrangler d1 migrations apply lucky95270-blog --remote`。
2. **Secret**：生产已设置 `ANALYTICS_SALT`；不要重复覆盖/轮换。新环境（如预览、测试项目）：
   ```bash
   # 生成 ≥32 字节随机盐并写入 Pages production secret（不要提交、不要贴到聊天/issue）
   openssl rand -hex 32 | wrangler pages secret put ANALYTICS_SALT --project-name lucky95270-blog
   wrangler pages secret list --project-name lucky95270-blog   # 应看到 ANALYTICS_SALT
   ```
   预览环境使用单独的 preview secret（本仓库预览域名不在 CORS 白名单，通常不需要；可在 Cloudflare 控制台为 Preview 环境配置同名 secret）。
3. **部署站点与 Functions**：`git push origin main` 触发 `.github/workflows/cloudflare-pages-deploy.yml`
   （Jekyll 构建 + `wrangler pages deploy _site --project-name=lucky95270-blog --branch=main`）。
   现有命令与 `wrangler.toml` 兼容：现在目录参数与 `pages_build_output_dir` 都是 `_site`，Wrangler 优先用命令行目录；
   绑定以 `wrangler.toml` 为准（`ANALYTICS_DB`），secret 仍由 Pages 项目提供。手动部署同理：
   ```bash
   jekyll build -d _site
   wrangler pages deploy _site --project-name=lucky95270-blog --branch=main
   ```
4. **不要**在没有 migration 的库里先发 Functions：`_shared.js` 会返回 503 `analytics_not_initialized`（不会泄露 SQL）。
5. 部署后核对（只读/不写入）：
   ```bash
   # 1) overview 应 200，site/posts 为真实统计；Origin 必须命中白名单才返回 CORS 头
   curl -s -D - -H 'Origin: https://lucky95270.github.io' \
     https://lucky95270-blog.pages.dev/api/analytics/overview
   # 2) 用 bot UA 探测写入路由不应产生数据（返回 filtered:true）
   curl -s -X POST -H 'Content-Type: application/json' -H 'Origin: https://lucky95270.github.io' \
     -A 'Googlebot/2.1' -d '{"path":"/about/"}' \
     https://lucky95270-blog.pages.dev/api/analytics/visit
   ```
   真实浏览器打开任意文章页，Network 里应看到 `visit` 200 与每 ~10s 的 `read` 200；
   D1 中 `analytics_reading_sessions` 出现新会话、`analytics_articles` / `analytics_site` 数值增长。

`wrangler.toml` 只声明 `ANALYTICS_DB`。`functions/api/auth.js`、`functions/api/callback.js` 是早期 Pages OAuth 遗留
（见 `docs/cms-admin.md`，当前 Decap 使用 `workers/cms-oauth`），不依赖本配置；如将来恢复它们，需另配
`GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`。`functions/api/github` 与 `functions/api/media` 不读取 env 绑定，不受影响。

## 9. 本地测试

```bash
# 默认：进程内测试（Node >= 22.5 的 node:sqlite 模拟 D1，加载真实的 functions/api/analytics/*.js 与 migration）
node tools/test-analytics.mjs
```

覆盖（45 项）：CORS 预检/白名单/未知来源、方法/Content-Type/JSON/超大 body、路径与 sessionId/seconds 校验、
同一 IP 去重与访次累加、不同 IP 访客、普通路径、bot/curl/空 UA/prefetch 过滤、阅读心跳幂等（相同/更小/更大）、
会话换路径不生效、平均阅读时长、站点累计、限流 40/90 与 429/Retry-After、overview ETag/304/HEAD/缓存头、
preferences 空配置/合并保存/不同 IP 隔离/非法字段收敛/非法结构 400/CORS/方法限制、text/plain 简单请求、粒子 5000 与四种 mode、DB 中无原始 IP 与 visitor_hash 形态、
站点累计=会话和、Asia/Shanghai 切天、缺盐/缺 D1/未迁移的 503。测试脚本会按文件名顺序加载 `migrations/*.sql`。

测试使用随机文章路径（`/2026/12/12/analytics-test-<随机>/`）、随机 IP 与随机 sessionId，不依赖/不冲突已有数据。

`--base-url` HTTP 模式也用本地 Node HTTP 包装器跑通过（DB 隐私、缺配置、切天等 4 项仅在进程内模式执行）；
本仓库环境的 workerd 限制见下。

### 对真实运行环境做 HTTP 测试（可选）

```bash
# 启动本地 Pages Functions（需要 workerd；本仓库部署后的线上环境已实测只读探针）
wrangler d1 migrations apply lucky95270-blog --local
wrangler pages dev _site --port 8788 --binding ANALYTICS_SALT=local-test-salt-0123456789
# 另开终端：
node tools/test-analytics.mjs --base-url http://127.0.0.1:8788
```

- `--base-url` 模式会写入测试数据（随机路径/随机 IP），**只对本地或专用测试库使用，不要对生产 D1 跑**。
- HTTP 模式通过 `CF-Connecting-IP` 区分访客；本地 `wrangler pages dev` 会透传该请求头，生产由 Cloudflare 注入。
- 本仓库所在的手机 proot 环境无法运行 workerd（`MmapAligned ... FATAL ERROR`，workerd tcmalloc 分配失败），
  因此本机的完整验证采用"进程内测试 + 远程 D1 SQL 冒烟 + 线上只读/过滤探针"；`wrangler pages functions build`
  与 `wrangler pages dev` 的配置/绑定解析均正常（`env.ANALYTICS_DB (lucky95270-blog) D1 Database`、
  `env.ANALYTICS_SALT (hidden)`）。在普通 Linux/macOS 开发机上 `wrangler pages dev` 应可正常运行。

## 10. 前端接入约定（已与 `assets/js/main.js` 对齐）

- 上报地址：`MG_ANALYTICS.origin`（github.io 上为 `https://lucky95270-blog.pages.dev`，pages.dev 上同源），
  路径 `/api/analytics/visit|read|overview`。
- `path`：统一用 `normalizeAnalyticsPath(location.pathname)`（`/index.html` → `/`、补尾斜杠、保持百分号编码）。
  文章 URL 必须带尾斜杠（Jekyll 输出即带）。`posts` 的 key 就是上报的 `path`，分类排序用它求和。
- `sessionId`：`crypto.randomUUID()`（36 字符，符合 `[A-Za-z0-9_-]{16,64}`）或等长随机串；**不要**用短 ID 或带空格/中文的 ID。
- 阅读心跳：`seconds` 是**本次会话累计整秒**（不是增量），每 10 秒或 `visibilitychange/pageshow` 时 `fetch(..., {keepalive: true})`；
  visit/read 不要用 `navigator.sendBeacon` 发 `text/plain`（会被 415 拒绝；如必须用 beacon，请用 `Blob([...], {type:'application/json'})`，但 `fetch keepalive` 更稳）。preferences 支持 `text/plain` + `fetch keepalive`，用于页面跳转时保存用户设置。
- `visit` 一次页面加载只调一次（当前 `initAnalytics` 满足）；不要放在会重复触发的组件或轮询里。
- `overview` 可在所有页面调用；分类排序/侧栏读取 `site` 与 `posts`。当前前端 `getAnalyticsOverview()` 做了会话级缓存（`overviewPromise`），
  如需跨页面新数据可另加 `cache: 'no-store'` 或短 TTL。
- `MG_ANALYTICS.enabled = false` 时前端不发任何请求；后端不关心。
- 写入请求必须带 `Content-Type: application/json`（当前 `postAnalytics` 满足）。
- 浏览器从 `https://lucky95270.github.io` 跨域调用时，预检会按 `Access-Control-Allow-Headers: Content-Type, Accept` 放行；
  不要新增自定义请求头（如需要请同步改 `_shared.js` 的 CORS 配置）。
- 展示值来自响应，不要在前端伪造/估算；无数据时显示 `—`/0。`site.readingSeconds`、`site.lastVisitAt` 在 `visit`/`read`/`overview` 中都返回。
- **手动刷新按钮**（`[data-data-refresh]`）：只调用 `GET /api/analytics/overview?refresh=1&_=...`（文章页加 `&article=<path>`），
  在页面内更新站点数据与文章统计；不调用 `visit`/`read`，不写数据库，不重置阅读计时，不重建导航/菜单/分类 DOM，
  不改变主题、语言、字号、粒子与用户默认设置。刷新按钮点击会 `stopPropagation()`，避免关闭已打开的设置菜单。
- **刷新进度**：按钮图标持续旋转；环形进度（`--refresh-progress`）在等待响应时平滑推进到 82%，响应到达后按真实读取字节/解析/应用阶段推进（52→86→91→100），完成后短暂停留再恢复；请求失败时同样恢复原样式。进度只由当前刷新请求驱动。
- **用户配置**：`window.MG_PREFS.ready` 是首屏配置加载 Promise；`MG_PREFS.get()` 读当前配置，`MG_PREFS.set(patch)` 合并保存——主题/语言/字号/粒子/分页等明确操作立即用 text/plain + keepalive POST 落库，滑杆输入做约 180ms 短去抖并在 change 时立即 flush；所有页面主题/语言/字号/粒子/书签/分页默认均来自服务端配置，不写入 localStorage/cookie/IndexedDB。
- **跨页主题一致性（重要）**：`window.name`（同标签页内存）除保存 `mg-theme:<theme>` 防闪提示外，还保存尚未收到服务端确认的 `mg-pending:<encodeURIComponent(JSON)>` 修改交接。点击主题后立刻切页、POST 仍在途中或短暂失败时，新页面先按提示绘制主题，读取交接的未确认修改，**优先于旧的服务端快照应用并继续重试保存**，成功后清除 pending；服务端返回的旧值不会再让主题回退。服务端配置仍是唯一持久来源；仅在服务端不可用时本次页面回退旧本地值。刷新不会重置这些设置。
- **侧栏**：每个页面都默认展开，手动折叠/展开只作用于当前页面，不自动折叠、不写入用户配置；桌面折叠后顶栏按钮恢复推挤布局，移动端为抽屉。
- **粒子**：所有页面统一显示；`mode` 支持 `dots` 粒子 / `lines` 线条 / `feather` 羽毛 / `ink` 水墨，`color` 支持 `accent`/`rainbow`/自定义色；随机漫游约 1.4–4.6s 转向，宽屏按用户数量、窄屏按分辨率自适应收敛，高负载按约 30fps 绘制以保持流畅；数量范围 1–5000（0=自动），服务端与前端同步限制。

## 11. 已知限制与后续

- **IP 口径**：NAT 合并、动态 IP、IPv6 轮换、无账号体系；`visitor_hash` 只用于统计去重，不能当作身份。
  接入账号后的扩展点见 §5。
- **客户端上报阅读秒数**：`seconds` 由前端计时上报，单会话上限 4 小时；恶意浏览器脚本可以虚报（受 4 小时上限、每 IP 每分钟 90 次限流约束）。
  目前信任"允许来源的浏览器 + 无账号"的博客统计场景；若未来需要强一致阅读数据，应改为服务端会话计时或账号鉴权。
- **限流是轻量的**：固定分钟窗口、按 IP 哈希、单接口独立；不防分布式/多 IP 刷量；超限后 `analytics_rate_limits` 仍保留窗口行（2 小时后清理）。
- **bot 过滤是启发式**：不维护完整 bot 数据库；速度快的爬虫伪装浏览器 UA 会被计入（可用 Cloudflare Bot Management/WAF 规则进一步拦截）。
- **数据保留**：`analytics_*` 历史行与阅读会话不自动清理；`analytics_rate_limits` 会自动清理旧窗口。后续可加 Cron Trigger
  定期清理（如 90 天前的 daily/visitors 明细或归档到 R2），本任务未实现。
- **缓存**：overview 仅靠 `Cache-Control` + ETag，没有 Workers Cache API/edge cache 层；`visit`/`read` 一律 `no-store`。
- **预览部署**：`*.pages.dev` 预览域名不在 CORS 白名单，且 preview 环境没有 `ANALYTICS_SALT`（503 `analytics_unconfigured`）；
  如以后需要预览统计，请同时加白名单与 preview secret（注意预览域名是动态的，应谨慎扩大 CORS 白名单）。
- **`overview.posts` 只增不减**：文章被删除后其历史路径仍留在 map 中（不影响未访问文章显示 0）；前端按现有文章路径取值即可。

## 12. 变更记录

- 2026-12-15：新增 analytics 后端（schema、3 个 Pages Functions、共享逻辑、wrangler.toml、测试脚本、本文档）；
  远程 D1 migration 已应用，`ANALYTICS_SALT` production secret 已由站长设置，Pages 部署后线上只读/过滤探针通过。

- 2026-12-15：新增手动数据刷新按钮；`overview?article=` 只读处理函数与 `overview?refresh=1` 强制 no-store（无写入、无 ETag），前端原地更新统计且保持菜单/主题/语言/字号/粒子/滚动位置不变；测试增至 40 项。
- 2026-12-15：新增服务端用户配置 `analytics_user_prefs` 与 `GET/POST /api/analytics/preferences`（迁移 0002 已应用）；主题/默认主题/语言/字号/粒子/书签/目录与视图状态、分页底栏默认设置实时保存到服务端，首屏防闪、旧 localStorage/cookie 一次性迁移并清理；分页底栏改为小图标、可折叠/自动隐藏/宽松度/字号/按钮大小/主题设置面板；刷新增加随真实请求与读取进度变化的环形进度；测试增至 44 项。
- 2026-12-16：用户配置改为即时服务端保存（text/plain + keepalive，明确操作立即落库、滑杆短去抖），不写入 localStorage/cookie/IndexedDB；粒子增加羽毛/水墨样式、数量上限 5000；测试增至 45 项。
- 2026-12-16：修复切页主题回退：`window.name` 增加 `mg-pending` 未确认修改交接，切页后优先应用并重试保存，直到服务端确认后才清除；解决点击主题后立即切页/保存延迟时新页面被旧服务端快照覆盖的问题。
