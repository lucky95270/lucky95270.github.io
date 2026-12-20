# 公开账号与私有用户存储

本功能为博客读者提供独立的公开账号 API，并提供一个按 `tenant/user` 隔离的私有 GitHub 仓库用户目录存储助手。公开账号只归属默认租户的 `tenant_reader` 角色，不进入后台管理权限体系，也不能读写博客仓库文章。

## 1. 文件与边界

- API 入口：`functions/api/public/auth/[[path]].js`（规范路径 `/api/public/auth/*`）
- 兼容入口：`functions/api/public-auth/[[path]].js`（`/api/public-auth/*`）
- 核心逻辑：`functions/api/public-auth/_core.js`
- 私有存储助手：`functions/api/public-auth/_storage.js`
- 数据迁移：`migrations/0004_public_auth.sql`、`migrations/0005_public_accounts.sql`
- Studio 公开账号面板：`assets/studio/public-auth.js`、`assets/studio/public-auth.css`、`studio/index.html`
- 回归测试：`tools/test-public-auth.mjs`

公开账号登录后由服务端设置 `__Host-public_auth_session` Cookie（`HttpOnly; Secure; SameSite=None; Path=/`），浏览器脚本不保存会话令牌。`GET /me`、`POST /logout` 等依赖该 Cookie，`POST /logout` 还需携带与当前会话绑定的 `X-CSRF-Token`。GitHub Pages 跨域调用 Pages 域名时，前端使用 `credentials: 'include'`，服务端返回精确允许来源与 `Access-Control-Allow-Credentials: true`。

公开账号面板与 Studio 现有的 GitHub 写作登录、后台邀请/重置流程互不覆盖。后台邀请与管理账号仍走 `/api/admin/*`。

## 2. 数据库迁移

`migrations/0004_public_auth.sql` 与 `migrations/0005_public_accounts.sql` 全部使用幂等语句，可重复执行：

- 新建 `public_sessions`：公开会话，独立于后台 `mt_sessions`；只保存会话 Cookie 令牌的 SHA-256 哈希。
- 新建 `public_password_resets`：公开账号找回密码令牌；只保存令牌哈希并记录一次性使用时间。
- 新建 `public_auth_rate_limits`：固定窗口限流计数；`bucket` 为带盐哈希，不保存原始 IP、邮箱或账号名。
- 新建 `public_auth_deliveries`：找回密码邮件投递审计（provider / status / error_code）；不保存令牌或重置链接。
- 为 `mt_tenant_users (tenant_id, lower(email))` 增加查找索引。
- 写入默认租户 `tenant_default`（slug `default`）及内置角色 `tenant_admin`、`tenant_reader`。

`migrations/0005_public_accounts.sql` 新增独立表 `public_account_names`，不修改既有 `mt_tenant_users`：

- `(tenant_id, user_id)` 为主键，每个公开用户最多绑定一个账号名；
- `(tenant_id, username_lower)` 唯一，保证同一租户内账号名大小写不敏感唯一；
- 保留注册时的显示大小写（`username`），同时保存小写查找键（`username_lower`）；
- 旧用户或未填写账号名的新用户没有映射记录，仍可正常使用邮箱登录，`/me` / 登录响应中的 `username` 为 `null`。

> 边界：当前用户删除采用软删除（`deleted_at`）。为避免账号名冒用，软删除用户的 `public_account_names` 映射不会自动释放；本版不提供在线回收，若确需释放需由管理员显式清理对应映射。

应用方式：

```bash
wrangler d1 migrations apply lucky95270-blog --remote
```

也可按顺序直接执行单文件：

```bash
wrangler d1 execute lucky95270-blog --remote --file=migrations/0004_public_auth.sql
wrangler d1 execute lucky95270-blog --remote --file=migrations/0005_public_accounts.sql
```

## 3. 环境变量与 Secrets

### 3.1 必需/常用配置

| 名称 | 说明 | 默认 |
| --- | --- | --- |
| `ANALYTICS_DB` | D1 数据库绑定，公开账号表也使用该绑定 | 必需 |
| `PUBLIC_AUTH_SALT` | IP/限流桶哈希盐，长度至少 16；未配置时可回退 `ADMIN_SALT` / `ANALYTICS_SALT` | 无（不足 16 返回 `503 public_auth_unconfigured`） |
| `PUBLIC_TENANT_ID` | 指定公开账号归属租户 ID，优先级最高 | 未设置 |
| `PUBLIC_TENANT_SLUG` | 按 slug 查找默认租户 | `default` |
| `PUBLIC_AUTH_ALLOWED_ORIGINS` | 额外允许的跨域来源，逗号分隔；内置 GitHub Pages、Pages 域名、同源和本地调试来源 | 空 |
| `PUBLIC_SITE_ORIGIN` / `PUBLIC_RESET_LINK_BASE` | 重置链接基址，重置链接形如 `<base>/studio/?public_reset=<token>` | `https://lucky95270-blog.pages.dev` |
| `PUBLIC_SESSION_TTL_HOURS` | 公开会话有效期（1-720 小时） | `168` |
| `PUBLIC_RESET_TTL_MINUTES` | 重置令牌有效期（1-1440 分钟） | `30` |

`PUBLIC_AUTH_SALT` 建议作为 Cloudflare Secret 单独生成；不要使用可预测值。无 `Origin` 的服务端请求可访问，但浏览器跨域请求必须命中允许来源。与请求同源的浏览器来源会自动允许。

### 3.2 限流配置

| 环境变量 | 默认 | 作用 |
| --- | --- | --- |
| `PUBLIC_AUTH_REGISTER_IP_LIMIT` / `PUBLIC_AUTH_REGISTER_WINDOW_SEC` | `5` / `3600` | 注册按 IP 固定窗口限流 |
| `PUBLIC_AUTH_LOGIN_IP_LIMIT` / `PUBLIC_AUTH_LOGIN_WINDOW_SEC` | `30` / `900` | 登录按 IP 限流 |
| `PUBLIC_AUTH_LOGIN_EMAIL_LIMIT` | `20` | 登录按登录标识（邮箱或账号名）哈希限流（与登录窗口共用；保留旧变量名） |
| `PUBLIC_AUTH_LOGIN_FAIL_MAX` / `PUBLIC_AUTH_LOGIN_LOCK_SEC` | `5` / `300` | 同 IP+登录标识（邮箱或账号名）连续失败后的短时锁定 |
| `PUBLIC_AUTH_FORGOT_IP_LIMIT` / `PUBLIC_AUTH_FORGOT_WINDOW_SEC` | `5` / `900` | 找回密码按 IP 限流 |
| `PUBLIC_AUTH_FORGOT_EMAIL_LIMIT` / `PUBLIC_AUTH_FORGOT_EMAIL_WINDOW_SEC` | `3` / `3600` | 找回密码按邮箱哈希限流，避免重置邮件刷量 |
| `PUBLIC_AUTH_RESET_IP_LIMIT` / `PUBLIC_AUTH_RESET_WINDOW_SEC` | `10` / `900` | 重置密码按 IP 限流 |

超限统一返回 `429 too_many_attempts`，响应体和 `Retry-After` 响应头均给出重试秒数。

### 3.3 人机验证（Cloudflare Turnstile）

| 名称 | 说明 | 默认 |
| --- | --- | --- |
| `PUBLIC_AUTH_VERIFICATION_MODE` | `auto`：配置齐全即强制，否则显式降级；`required`：未配置时失败关闭；`off`：关闭；未知值按 `required` 处理 | `auto` |
| `PUBLIC_AUTH_TURNSTILE_SITE_KEY` | Turnstile Site Key（可公开） | 空 |
| `PUBLIC_AUTH_TURNSTILE_SECRET` | Turnstile Secret（Cloudflare Secret，禁止写入仓库） | 空 |
| `PUBLIC_AUTH_TURNSTILE_VERIFY_URL` | 站点校验地址；仅允许 HTTPS（本机调试允许 HTTP loopback） | `https://challenges.cloudflare.com/turnstile/v0/siteverify` |
| `PUBLIC_AUTH_VERIFICATION_TIMEOUT_MS` | 校验超时（1000-30000 毫秒） | `5000` |

状态与行为：

| 状态 | 条件 | 注册/找回行为 | `GET /config` |
| --- | --- | --- | --- |
| `enforced` | `mode` 非 `off`，且 Site Key + Secret 均已配置 | 必须携带有效 Turnstile token；缺失/失败返回 `400`，上游异常返回 `503 verification_unavailable` | `enforced: true` |
| `degraded` | `mode=auto` 且校验配置不完整 | 显式降级，不要求 token；响应头 `X-Public-Auth-Verification: degraded` | `degraded: true` |
| `misconfigured` | `mode=required`（或未知值）且配置不完整 | 失败关闭，返回 `503 verification_unconfigured` | `misconfigured: true` |
| `disabled` | `mode=off` | 跳过校验；响应头 `X-Public-Auth-Verification: disabled` | `disabled: true` |

请求体可传 `turnstileToken`（Studio 面板使用），也兼容 `captchaToken`、`verificationToken`、`cf-turnstile-response`。服务端不会把 Secret、token 或上游原始响应写入错误响应或日志。

> 生产环境应同时配置 `PUBLIC_AUTH_TURNSTILE_SITE_KEY` 与 `PUBLIC_AUTH_TURNSTILE_SECRET`，并将模式设为 `required`。`auto` 未配置时的降级仅用于避免本地/预览环境被卡死，不等价于已启用防人机验证。

### 3.4 邮件投递（Resend）

| 名称 | 说明 | 默认 |
| --- | --- | --- |
| `PUBLIC_AUTH_EMAIL_PROVIDER` | `auto`：配置齐全即通过 Resend 投递，否则标记未配置；`resend`：要求 Resend 配置齐全，否则标记 `misconfigured`；`none`：关闭邮件投递；未知值按 `resend` 处理 | `auto` |
| `PUBLIC_AUTH_RESEND_API_KEY` | Resend API Key（Cloudflare Secret，禁止写入仓库） | 空 |
| `PUBLIC_AUTH_EMAIL_FROM` | 发件人，如 `硅上微光 <no-reply@example.com>` | 空 |
| `PUBLIC_AUTH_EMAIL_REPLY_TO` | 可选 Reply-To | 空 |
| `PUBLIC_AUTH_RESEND_API_BASE` | Resend API 基址；仅允许 HTTPS（本机调试允许 HTTP loopback） | `https://api.resend.com` |
| `PUBLIC_AUTH_EMAIL_TIMEOUT_MS` | 发送超时（1000-30000 毫秒） | `5000` |

行为：

- 原始重置链接只在内存中交给 Resend（Pages Functions 入口通过 `waitUntil` 异步投递），**绝不写入 `mt_notifications`、`public_auth_deliveries` 或其它可被后台 API 读取的表**。
- 投递结果写入 `public_auth_deliveries`（`sent` / `failed`），只保存投递元数据，不保存令牌或重置链接。
- 未配置可用邮件服务时，找回接口在查询邮箱之前统一返回 `503 email_unavailable`；配置可用后，无论邮箱是否存在都返回相同的 `200` 提示，避免枚举。

配置命令示例：

```bash
wrangler pages secret put PUBLIC_AUTH_TURNSTILE_SECRET --project-name lucky95270-blog
wrangler pages secret put PUBLIC_AUTH_RESEND_API_KEY --project-name lucky95270-blog
```

> 当前缺口：**注册邮箱验证码（OTP）流程尚未实现**。注册阶段的人机验证由 Cloudflare Turnstile 承担；若需要独立的邮箱验证码，还需新增发码/验码端点与防重放存储，不能把当前实现描述为已完成邮箱验证码。

### 3.5 私有 GitHub 用户存储配置

| 名称 | 说明 | 默认 |
| --- | --- | --- |
| `USER_STORAGE_REPO`（或 `PRIVATE_USER_REPO`） | 私有仓库 `owner/repo` | 必需 |
| `USER_STORAGE_TOKEN`（或 `GITHUB_STORAGE_TOKEN`） | 服务端 GitHub Token，建议只授予该仓库 Contents 读写权限 | 必需，Secrets |
| `USER_STORAGE_BRANCH` | 写入/读取绑定分支 | `main` |
| `USER_STORAGE_ROOT` | 仓库内用户目录根 | `tenants` |
| `GITHUB_API_BASE` | GitHub API 基址；仅允许 HTTPS（本机调试允许 HTTP localhost） | `https://api.github.com` |

## 4. HTTP API

基础路径：`/api/public/auth`。兼容路径 `/api/public-auth` 与之完全等价。

所有响应均为 JSON，带 `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`。注册/找回响应还会带 `X-Public-Auth-Verification` 状态头（`enforced` / `degraded` / `misconfigured` / `disabled`）。解析 JSON 请求体的写接口仅接受 `application/json`（否则返回 `415 unsupported_media_type`），最大 64 KiB；`/logout` 可无请求体。

请求带有允许的 `Origin` 时，响应返回精确匹配的 `Access-Control-Allow-Origin` 和 `Access-Control-Allow-Credentials: true`，并暴露 `X-CSRF-Token` / `Retry-After` / `X-Public-Auth-Verification`；未允许来源直接返回 `403 forbidden_origin`，且不下发 CORS 凭据头或会话 Cookie。

### 4.1 端点概览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/health` | 健康检查 |
| `GET` | `/` | 服务与端点清单 |
| `GET` | `/config` | 返回公开验证配置与邮件投递状态（不含任何 Secret） |
| `POST` | `/register` | 公开注册，强制归属服务端默认租户 |
| `POST` | `/login` | 邮箱或账号名密码登录，设置公开 HttpOnly Cookie 会话（响应体不返回会话 token） |
| `POST` | `/forgot-password` | 请求重置链接，响应不泄露邮箱是否存在 |
| `POST` | `/reset-password` | 使用一次性令牌设置新密码 |
| `GET` | `/me` | 通过 Cookie 获取当前公开账号与租户信息，并刷新 Cookie/CSRF 校验值 |
| `POST` | `/logout` | 撤销当前 Cookie 会话并清除 Cookie（需 `X-CSRF-Token`，幂等） |

### 4.2 注册

```http
POST /api/public/auth/register
Content-Type: application/json

{"email":"reader@example.com","username":"reader_01","password":"Harbor#92Lamp","nickname":"读者","turnstileToken":"<Turnstile token>"}
```

未启用人机验证时可省略 `turnstileToken`；`auto` 模式未配置 Turnstile 时服务端显式降级并在响应头标记 `degraded`，`required` 模式未配置时返回 `503 verification_unconfigured`。当前没有邮箱验证码（OTP）字段或流程。

`username` 为可选字段：

- 长度为 3-24 位，正则 `^[A-Za-z0-9][A-Za-z0-9_]{2,23}$`：必须以字母或数字开头，其余仅允许字母、数字、下划线；
- 同一租户内大小写不敏感唯一，显示时保留注册填写的大小写；
- 保留站名、系统名与管理类名称（大小写不敏感，且忽略下划线后的紧凑形式也会命中），例如 `admin`、`administrator`、`root`、`system`、`official`、`staff`、`support`、`help`、`contact`、`security`、`blog`、`studio`、`pages`、`github`、`lucky95270`、`lucky95270blog`、`weiguang`、`siliconlight` 等；
- 格式错误返回 `400 invalid_username`，保留名称返回 `400 username_reserved`，已被占用（含并发注册触发唯一约束）返回 `409 username_taken`；
- 省略或传空字符串表示不设置账号名；账号名与用户、角色写入同一 D1 batch，任一步失败整体回滚。

成功响应（新增与已存在邮箱使用相同响应，防止枚举）：

```json
{"ok":true,"message":"注册请求已受理；如该邮箱可用，请使用邮箱或账号名和密码登录。"}
```

客户端传入的 `tenantId` / `tenant_id` 会被忽略；用户固定写入默认租户，`role_id` 为 `tenant_reader`，`user_type` 为 `reader`。重复邮箱注册仍返回上述通用成功响应，不会修改既有用户，也不会把本次提交的 `username` 绑定到既有邮箱。

密码策略：

- 长度 8-128 个字符，不能为空白；
- 大写字母、小写字母、数字、符号至少包含 3 类；
- 不能是常见密码、重复字符或包含 6 位连续字符；
- 不能包含邮箱前缀、账号名或昵称（均为 4 字符及以上）。

不满足时返回 `400 weak_password`，并附带 `failures` 与中文 `requirements`。

### 4.3 登录与会话

```http
POST /api/public/auth/login
Content-Type: application/json

{"identifier":"reader_01","password":"Harbor#92Lamp"}
```

登录标识优先读取 `identifier`，并兼容 `emailOrUsername`、`email`、`username` 字段。值包含 `@` 时按邮箱规范化并查找；否则按账号名（大小写不敏感）查找。旧用户没有账号名，仍使用邮箱登录。缺少标识或密码返回 `400 email_password_required`（保留旧错误码兼容）；疑似邮箱格式非法返回 `400 invalid_email`，账号名格式非法返回 `400 invalid_username`。

成功响应：

```json
{
  "ok": true,
  "expiresAt": 1790000000000,
  "user": {
    "id": "user-uuid",
    "tenantId": "tenant_default",
    "nickname": "读者",
    "username": "reader_01",
    "email": "reader@example.com",
    "roleId": "role_tenant_default_reader",
    "userType": "reader",
    "status": "active"
  },
  "tenant": {"id":"tenant_default","name":"硅上微光","slug":"default","status":"active"}
}
```

未设置账号名的旧用户响应中 `"username": null`；`GET /me` 返回相同字段。

响应体不再返回 `token` / `tokenType`。成功登录通过响应头下发 HttpOnly Cookie 和会话绑定的 CSRF 校验值：

```http
Set-Cookie: __Host-public_auth_session=<随机会话令牌>; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=604800
X-CSRF-Token: <会话绑定的 CSRF 校验值>
Access-Control-Allow-Origin: https://lucky95270.github.io
Access-Control-Allow-Credentials: true
```

- Cookie 使用 `__Host-` 前缀：必须 `Secure`、`Path=/` 且不设置 `Domain`，保持 host-only；`SameSite=None` 用于 GitHub Pages 跨站调用 Pages 域名。
- 浏览器无法通过脚本读取 HttpOnly Cookie 中的原始会话令牌；`public_sessions` 只保存它的 SHA-256 哈希。
- `X-CSRF-Token` 由会话令牌与 `PUBLIC_AUTH_SALT` 通过 HMAC-SHA256 派生，不是会话令牌；它通过 `Access-Control-Expose-Headers` 暴露给允许来源，前端只保存在内存中，不写入 `sessionStorage` / `localStorage`。
- 未知邮箱、未知账号名、错误密码、非活跃账号均返回相同的 `401 invalid_credentials`，且未知标识同样执行等长 PBKDF2 计算。登录后只写入 `public_sessions`，不会写入后台 `mt_sessions`。

跨域前端调用时必须使用 `credentials: 'include'`。`GET /me` 使用 Cookie：

```http
GET /api/public/auth/me
Cookie: __Host-public_auth_session=<随机会话令牌>
```

`/me` 成功时会按数据库中的剩余有效期刷新 Cookie，并再次返回 `X-CSRF-Token`，供页面刷新后恢复 CSRF 校验值。`POST /logout` 需要同时携带 Cookie 与 CSRF 校验值：

```http
POST /api/public/auth/logout
Content-Type: application/json
Cookie: __Host-public_auth_session=<随机会话令牌>
X-CSRF-Token: <会话绑定的 CSRF 校验值>
```

缺少 CSRF 头返回 `403 csrf_required`，校验值不匹配返回 `403 csrf_invalid`，且不会撤销会话；成功登出会撤销 `public_sessions` 中对应会话并返回 `Set-Cookie: __Host-public_auth_session=; ...; Max-Age=0`。无 Cookie 或会话已失效时重复调用仍返回 `200` 并清除 Cookie。

### 4.4 找回与重置密码

找回密码仍按注册邮箱发起；未设置账号名的旧用户同样可通过邮箱找回。

```http
POST /api/public/auth/forgot-password
Content-Type: application/json

{"email":"reader@example.com"}
```

邮件服务已配置时，无论邮箱是否存在，均返回相同的 `200` 提示；未配置可用邮件服务时统一返回 `503 email_unavailable`。请求体可额外携带 `turnstileToken`（启用人机验证时必需）。已注册且活跃的邮箱会：

- `public_password_resets` 中只保存令牌哈希；原始重置链接只在内存中交给 Resend
- 投递结果写入 `public_auth_deliveries`（`sent` / `failed`），不保存令牌或重置链接
- 人机验证在消耗按邮箱配额之前完成，避免无效验证码请求耗尽受害邮箱额度
- 重置密码时令牌消费、改密与撤销公开/后台会话在同一 D1 batch 中原子提交；成功后响应同时清除浏览器会话 Cookie
- Studio 读取重置令牌后立即从地址栏/历史记录中清除，只保存在页面内存中

> 必须配置 `PUBLIC_AUTH_EMAIL_PROVIDER=resend`、`PUBLIC_AUTH_RESEND_API_KEY` 与 `PUBLIC_AUTH_EMAIL_FROM` 才能实际发送找回密码邮件；未配置时接口明确失败，不再把原始重置链接写入通知队列。

```http
POST /api/public/auth/reset-password
Content-Type: application/json

{"token":"<public_reset token>","password":"New#Strong92Pass"}
```

也兼容字段名 `newPassword`。成功后：

- 令牌立即标记为已使用，同一令牌不能再次使用；
- 重新申请会作废旧令牌；
- 过期、已用、账号非活跃或租户停用时返回 `400 invalid_or_expired_token`；
- 更新密码哈希并撤销该用户在 `public_sessions` 与 `mt_sessions` 中的全部未撤销会话，同时通过 `Max-Age=0` 清除当前浏览器的公开会话 Cookie。

## 5. 安全设计

- **租户归属**：默认租户由服务端环境变量/数据库决定，不信任客户端提交的租户字段。
- **密码存储**：PBKDF2-SHA256，100,000 次迭代，16 字节随机盐，输出格式 `pbkdf2$100000$<salt>$<hash>`；比较使用常量时间实现。
- **枚举防护**：注册、找回密码对存在/不存在邮箱返回一致内容；登录对未知邮箱或未知账号名也执行等长 PBKDF2 计算；错误凭据统一提示。
- **账号名安全**：账号名独立存于 `public_account_names`，数据库层按 `(tenant_id, username_lower)` 做大小写不敏感唯一约束；服务端校验格式与保留站名/系统名，并发注册失败时返回 `409 username_taken`。登录只按唯一账号名映射查用户，不信任客户端提交的租户字段。
- **Cookie 会话**：原始公开会话令牌只写在 host-only 的 `__Host-public_auth_session` Cookie 中（`HttpOnly; Secure; SameSite=None; Path=/`），页面脚本不可读；数据库与重置令牌同样只保存 SHA-256 哈希，公开会话独立于后台会话表。
- **跨域与 CSRF**：仅对允许来源返回精确 `Access-Control-Allow-Origin` 与 `Access-Control-Allow-Credentials: true`；Cookie 会话的写操作校验会话绑定的 `X-CSRF-Token`（缺失/错误返回 `403`），并叠加 Origin 白名单与 `application/json` 内容类型要求，降低登录/登出与其它写接口的 CSRF 风险。
- **权限隔离**：公开注册读者（`user_type=reader` / `role_key=tenant_reader`）不能登录后台管理 API，也不能读取后台通知；后台通知接口要求对应管理权限。
- **限流与锁定**：注册、登录、找回、重置均有固定窗口限流；登录额外按 IP+登录标识（邮箱或账号名）累计失败并短时锁定，超限返回 `Retry-After`。限流桶只保存带盐哈希，不存原始 IP、邮箱或账号名。
- **人机验证**：注册/找回支持 Cloudflare Turnstile 服务端校验，校验动作可绑定 `public_register` / `public_forgot`；缺失 token、校验失败与上游异常分别返回明确错误，不泄露 Secret 或 token。
- **邮件投递**：Resend Key 仅保存在 Pages Secret 并放在请求头中；重置链接不进入响应、日志、通知表或投递审计表，只在内存中发送给邮件服务。
- **状态复核**：`/me` 每次复核用户状态、租户状态、过期时间及撤销标记；封禁/删除用户或停用租户立即失效。
- **隐私与响应头**：不记录原始 IP；响应禁止缓存、嗅探与 Referrer 泄露；CORS 仅放行配置来源、同源及本地调试来源。

## 6. 私有 GitHub 用户目录存储助手

`functions/api/public-auth/_storage.js` 导出：

```js
import { createGitHubUserStorage, buildUserPath } from '../functions/api/public-auth/_storage.js';

const storage = createGitHubUserStorage(env);
const userFiles = storage.forUser(tenantId, userId); // scoped 是等价别名

await userFiles.putJson('profile/account.json', { nickname: '读者' });
const profile = await userFiles.getJson('profile/account.json');
const entries = await userFiles.list('profile');
await userFiles.deleteFile('profile/account.json');
```

### 6.1 路径隔离

实际仓库路径固定为：

```text
<USER_STORAGE_ROOT>/<tenantId>/users/<userId>/<relativePath>
```

默认即 `tenants/<tenantId>/users/<userId>/<relativePath>`。`tenantId`、`userId`、`root` 与每个路径段均做白名单校验：拒绝绝对路径、`..`、反斜杠、空段、控制字符和 URL 编码绕过；路径最多 8 段、总长 240 字符。`forUser(tenantId, userId)` 返回绑定到固定租户/用户的闭包，调用方无法在后续操作中替换租户或用户。

### 6.2 方法

`createGitHubUserStorage(env, options)` 返回：

- `verifyPrivate()`：校验 GitHub 仓库存在且 `private === true`；成功结果按实例缓存，公开仓库立即以 `403 storage_repo_not_private` 拒绝。
- `stat(tenantId, userId, relativePath)`：返回文件元数据或 `null`。
- `getFile(tenantId, userId, relativePath)`：返回字节内容；当 Contents API 未内联内容时回退读取 Git Blob API。
- `getText(...)` / `getJson(...)`：文本与 JSON 读取；非法 JSON 返回 `422 storage_invalid_json`。
- `putFile(tenantId, userId, relativePath, content, options)`：支持字符串、`Uint8Array`、`ArrayBuffer`；默认读取当前 `sha` 后更新，支持 `createOnly`、`overwrite: false`、显式 `sha` 冲突保护与自定义提交信息。
- `putJson(...)`：写入格式化 JSON。
- `deleteFile(tenantId, userId, relativePath, options)`：自动读取 `sha` 后删除；不存在返回 `false`。
- `listDirectory(tenantId, userId, subdir)`：返回按名称排序的直接子项，缺失目录返回空数组，目标为文件时返回 `409 storage_not_directory`。
- `forUser(tenantId, userId)` / `scoped(tenantId, userId)`：返回固定作用域的 `stat/getFile/getText/getJson/putFile/putJson/deleteFile/list/path/rootPath`。

所有 GitHub 请求：

- 仅把 Token 放入 `Authorization: Bearer` 请求头，不放进 URL、响应或错误信息；
- Contents API 路径逐段 `encodeURIComponent`，读取固定 `ref`，写入/删除固定 `branch`；
- 仓库未配置、分支非法或 API 基址不是 HTTPS（本机回环除外）时返回 `503 storage_unconfigured`。

常见错误码：`storage_unconfigured`、`storage_repo_not_private`、`storage_auth_failed`、`storage_rate_limited`（含 `retryAfter`）、`storage_forbidden`、`storage_not_found`、`storage_conflict`、`storage_validation_failed`、`storage_unavailable`、`storage_invalid_json`。

## 7. Studio 面板

登录页新增「读者账号 · 登录 / 注册」入口，全部逻辑位于独立文件，不修改 `assets/studio/app.js`、`app.css`、`dawn.css` 或博客前台。支持的直达参数：

- `?public_login=1`
- `?public_register=1`
- `?public_forgot=1`
- `?public_reset=<token>`（找回密码通知链接）
- `#public-forgot`、`#public-register`、`#public-login`、`#public-reset=<token>`

注册表单要求填写「账号名」并做前端格式提示（服务端 API 为兼容旧集成仍接受省略账号名，旧账号可用邮箱登录）；登录表单支持输入「邮箱或账号名」，登录成功后“我的账号”视图展示 `username`（旧用户显示“未设置”）。公开会话令牌只保存在服务端下发的 `HttpOnly` Cookie 中，前端不写入 `sessionStorage` / `localStorage`，也无法读取该 Cookie。跨域调用使用 `credentials: 'include'`；`/login` 与 `/me` 返回的 `X-CSRF-Token` 仅保存在面板内存中，面板登出调用 `/logout` 并附带该请求头，服务端撤销会话并清除 Cookie。页面刷新时面板通过 `/me` 恢复 Cookie 会话并更新“我的账号”入口；密码重置成功后服务端也会清除 Cookie 并同步清空面板状态。若浏览器阻止第三方 Cookie，需要允许 `lucky95270-blog.pages.dev` 的跨站 Cookie，否则 `/me` 会返回 `401`。公开账号面板与后台管理员邀请/重置链接（`admin_invite` / `admin_reset` / `admin_forgot`）互斥。

Studio 面板打开注册/找回表单时会读取 `GET /config`：服务端强制 Turnstile 时自动加载官方 explicit 组件并把 token 随请求提交；`degraded` / `misconfigured` 时在表单内显示明确提示。关闭面板或切换视图时会清理 Turnstile 组件，不修改 `app.js` 或既有主题逻辑。

## 8. 本地验证

```bash
node tools/test-public-auth.mjs
node tools/test-admin.mjs
node tools/test-analytics.mjs
```

`tools/test-public-auth.mjs` 使用 `node:sqlite` 在进程内模拟 D1，覆盖迁移幂等（含 `0005_public_accounts.sql`）、默认租户、密码策略、账号名格式/保留词/大小写不敏感唯一性、旧用户邮箱登录与邮箱/账号名登录、`/me` 返回 `username`、注册/登录/找回/重置、Cookie 属性与 token 不落响应、Cookie 会话下的 `/me` 与 CSRF 登出、枚举防护、限流锁定、公开读者与后台权限隔离、CORS credentials/响应头、状态复核、Turnstile 强制/降级/失败关闭与动作绑定、Resend 投递/失败记录/重置链接不落通知表、面板无 token 存储断言，以及私有仓库校验、CRUD、分支绑定、冲突与 `tenant/user` 隔离。
