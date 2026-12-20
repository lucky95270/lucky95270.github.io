# Studio 服务端会话与 GitHub 登录

Studio 的 GitHub 登录不再把 GitHub access token 放进 URL hash 或浏览器存储。浏览器只持有 `HttpOnly; Secure; SameSite=None` 会话 Cookie，GitHub Token 仅存在于 Cloudflare Worker / Pages Functions / D1 的服务端链路中。

## 完整流程

1. 用户点击「使用 GitHub 登录」，浏览器跳转到 `blog-cms-oauth` Worker 的 `/auth?redirect=<Studio 地址>`。
2. Worker 完成 GitHub OAuth 后，在 `/callback` 中用 AES-256-GCM 加密一次性票据；密钥由 `GITHUB_CLIENT_SECRET` 派生出。回跳地址只包含 `?studio_ticket=v1...`，不含 `access_token` 或 hash token。
3. Studio 页面启动时立即读取 `studio_ticket`、用 `history.replaceState` 清掉查询参数，然后带 `credentials: 'include'` 调用 `POST /api/studio/session/exchange`。
4. Pages Functions 解密并校验票据（来源、audience、有效期、长度），把 `jti` 哈希写入 `studio_oauth_tickets` 防止重放；向 GitHub 校验 token 后建立会话，返回 `__Host-studio_github_session` Cookie。
5. D1 `studio_sessions` 只保存会话令牌的 SHA-256 哈希、AES-GCM 加密后的 GitHub Token 和基础用户信息，不保存明文 token。
6. 后续所有 GitHub API 请求走 `/api/github/*`，AI 请求走 `/api/ai/*`；Pages Functions 从 Cookie 会话解密取 GitHub Token，不读取浏览器传入的 `X-GitHub-Token` 或 `Authorization`。
7. `POST /api/admin/auth/github-session` 复用同一个 Studio 会话：只有会话 `user.login` 等于部署环境变量 `GITHUB_OWNER` 配置的仓库所有者登录名时才签发平台管理会话；StudioAdmin 不再请求浏览器提交 GitHub Token。

## 端点

| 方法与路径 | 说明 |
|---|---|
| `POST /api/studio/session/exchange` | 用 `{ ticket }` 换取 HttpOnly Cookie 会话 |
| `POST /api/studio/session/token` | 用 `{ token }` 导入 PAT，服务端校验并加密保存；响应不返回 token |
| `GET /api/studio/session/me` | 读取当前会话与用户资料，并刷新 Cookie 剩余有效期 |
| `POST /api/studio/session/logout` | 撤销当前服务端会话并清除 Cookie |
| `POST /api/admin/auth/github-session` | 用 Studio 会话校验站长身份并签发后台会话 |
| `/api/github/*` | 服务端注入 GitHub Token 的 GitHub API 代理 |
| `/api/ai/*` | 服务端注入 GitHub Token 的 `studio-ai` Worker 代理 |

常见错误码：

- `401 ticket_expired` / `401 invalid_ticket`：票据过期、篡改或密钥不匹配。
- `403 ticket_audience_mismatch`：票据绑定的 Studio 域名与当前请求来源不一致。
- `409 ticket_replayed`：票据已兑换过；需要重新登录。
- `401 studio_session_required`：缺少或已失效的 Studio Cookie 会话。
- `403 github_owner_only`：Studio 已登录，但 GitHub 账号不是 `GITHUB_OWNER`。
- `503 studio_auth_unconfigured` / `studio_auth_not_initialized`：缺少 Secret 或未执行 D1 migration。

## 部署前必须配置

### 1. Cloudflare Pages Secret（必须）

Pages 项目 `lucky95270-blog` 必须配置 `GITHUB_CLIENT_SECRET`，值必须与 `blog-cms-oauth` Worker 的 `GITHUB_CLIENT_SECRET` **完全一致**，长度至少 16 个字符：

```bash
cd /root/workspace/blog
npx wrangler pages secret put GITHUB_CLIENT_SECRET --project-name lucky95270-blog
```

也可在 Pages 与 Worker 两侧同时配置独立的 `STUDIO_SESSION_SECRET`（至少 16 字符）作为票据/会话加密密钥；代码优先使用它，未配置时回退 `GITHUB_CLIENT_SECRET`。两者只要至少一个在 Pages 与 Worker 两侧保持一致即可。

该 Secret 同时用于：

- 解密 Worker 签发的 Studio OAuth 票据；
- 派生 AES-256-GCM 密钥并加密 D1 中的 GitHub Token；
- 计算会话 IP 哈希。

轮换该 Secret 会使现有 Studio 会话和未兑换票据立即失效，用户需要重新登录。

### 2. cms-oauth Worker 配置（必须）

`workers/cms-oauth/wrangler.toml` 已配置公开的 `GITHUB_CLIENT_ID`，私密值必须在 Worker 侧配置：

```bash
cat ~/.dsh/blog-media/oauth-client-secret | npx wrangler secret put GITHUB_CLIENT_SECRET --config workers/cms-oauth/wrangler.toml
```

GitHub OAuth App 的 Callback URL 必须是：

```text
https://blog-cms-oauth.gmyyds2022.workers.dev/callback
```

### 3. D1 migration（必须先执行）

Pages 项目绑定的 D1 数据库 `lucky95270-blog`（绑定名 `ANALYTICS_DB`）必须先应用 `migrations/0006_studio_sessions.sql`：

```bash
npx wrangler d1 migrations apply lucky95270-blog --remote
```

新增表：`studio_sessions`、`studio_oauth_tickets`。迁移语句可重复执行。

### 4. 可选环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `GITHUB_OWNER` | `lucky95270` | 允许通过 `github-session` 登录平台后台的 GitHub 登录名（在部署环境变量中配置） |
| `STUDIO_ALLOWED_ORIGINS` | 空 | 逗号分隔的额外 Studio 来源；默认已允许 `https://lucky95270.github.io` 与 `https://lucky95270-blog.pages.dev`。如设置，Worker 与 Pages 两侧必须完全一致 |
| `STUDIO_SESSION_TTL_HOURS` | `12` | 服务端会话有效期，允许 1–168 小时 |

## 推荐部署顺序

Worker 与前端的新旧票据协议不兼容（旧前端解析 `#studio_token=`，新前端只兑换 `studio_ticket`；旧 Worker 不签发加密票据），必须在同一维护窗口部署：

1. 在 Pages 与 Worker 两侧配置一致的 `GITHUB_CLIENT_SECRET`。
2. 执行 D1 migration `0006_studio_sessions.sql`。
3. 部署 `blog-cms-oauth` Worker：

   ```bash
   npx wrangler deploy --config workers/cms-oauth/wrangler.toml
   ```

4. 立即构建并部署 Pages Functions + Studio 静态资源（同时更新 `/api/studio/session/*`、`/api/github/*`、`/api/ai/*`、`/api/admin/auth/github-session`、`assets/studio/app.js`、`assets/studio/admin.js` 与 `studio/index.html`）：

   ```bash
   JEKYLL_NO_BUNDLER_REQUIRE=true jekyll build -d _site
   wrangler pages deploy _site --project-name=lucky95270-blog --branch=main
   ```

5. 推送静态改动到 GitHub，触发 GitHub Pages 构建；确保 `https://lucky95270.github.io/studio/` 与 `https://lucky95270-blog.pages.dev/studio/` 使用同一版本资源。部署后建议强制刷新页面，旧版 sessionStorage 中的 GitHub Token 不会再被读取。

如果只部署 Worker 或只部署 Pages，用户在这段时间内会无法完成 OAuth 登录，直到两端都更新完成。

## 两个 Studio 域与 Cookie 注意事项

- `https://lucky95270-blog.pages.dev/studio/`：Cookie 为第一方 Cookie，登录与所有代理请求正常。
- `https://lucky95270.github.io/studio/`：Studio 页面在 GitHub Pages，认证/API 在 `lucky95270-blog.pages.dev`，因此请求依赖浏览器允许 `lucky95270-blog.pages.dev` 的第三方 Cookie。若浏览器/隐私策略阻止第三方 Cookie，登录会失败，请改用 `https://lucky95270-blog.pages.dev/studio/`。
- 两个域的所有跨域请求都必须带 `credentials: 'include'`；Pages Functions 只对精确允许的 Origin 返回 `Access-Control-Allow-Origin` 和 `Access-Control-Allow-Credentials: true`，不会返回 `*`。

## 安全与边界说明

- OAuth 回调响应、GitHub/代理响应和 `/api/studio/session/*` API 均不返回明文 GitHub Token；D1 只保存加密后的 Token 与会话令牌哈希。
- 在登录页或设置页手工粘贴 PAT 时，该 PAT 会在那一次 HTTPS `POST /api/studio/session/token` 请求体中出现（浏览器开发者工具可见），但不会写入 `localStorage` / `sessionStorage`，也不会在响应中回显；提交后浏览器只保留 HttpOnly Cookie。
- 本改动只覆盖 Studio GitHub 登录、Studio 代理、`studio-ai` 代理、管理后台 `github-session` 与对应文档/测试，不修改公开读者账号模块、前台主题，也不改变旧 `/admin/` Decap 弹窗 OAuth fallback。
- 旧 `/api/admin/auth/github` 端点仍保留兼容，但 `assets/studio/admin.js` 已不再调用；如需彻底关闭浏览器 Token 登录入口，可在后续版本单独移除。
- 旧浏览器里可能残留的历史 `studio_gh_token*` 存储键不会被新代码读取；如需彻底清理，请清除对应站点的浏览器存储后重新登录。
