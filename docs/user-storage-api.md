# 受保护的私有用户存储 HTTP API

为已登录的公开账号提供受 Cookie 会话保护的私有用户存储接口。存储复用 `functions/api/public-auth/_storage.js` 的 GitHub 私有仓库用户目录助手，每个账号只能访问自己的隔离目录：

```text
<USER_STORAGE_ROOT>/<tenantId>/users/<userId>/<relativePath>
```

默认即 `tenants/<tenantId>/users/<userId>/<relativePath>`。`tenantId` 与 `userId` **只从服务端 Cookie 会话对应的 `public_sessions` 行读取**，请求中的 `tenantId` / `userId` / `tenant_id` / `user_id` 一律忽略。

## 1. 文件

| 文件 | 说明 |
| --- | --- |
| `functions/api/public/storage/[[path]].js` | Pages Functions 入口与 HTTP 路由/校验/存储调用，导出 `handlePublicStorage` 供测试使用 |
| `functions/api/public/storage/_auth.js` | 自包含会话与 CSRF 校验辅助：Cookie 解析、`public_sessions` 复核、授权盐、CSRF 生成与常量时间比较 |
| `functions/api/public-auth/_storage.js`（复用，不修改） | 私有 GitHub 仓库路径隔离与 CRUD 实现 |
| `tools/test-public-storage.mjs` | 本地回归测试（`node:sqlite` 模拟 D1，mock GitHub API） |
| `docs/user-storage-api.md` | 本文档 |

路由只新增在 `/api/public/storage/*`，不改变既有公开账号接口、后台 API、Studio 面板或迁移。

## 2. 认证与 CSRF

### 2.1 Cookie 会话

- Cookie 名：`__Host-public_auth_session`（与公开账号登录下发的 Cookie 一致）。
- 仅接受该 Cookie 中的会话令牌；`Authorization: Bearer ...`、查询参数或请求体中的令牌均不被接受。
- 令牌格式需匹配 `/^[A-Za-z0-9_-]{32,128}$/`，随后按
  `sha256('public-session:' + token)` 查询 D1 `public_sessions`。
- 查询同时联表 `mt_tenant_users` 与 `mt_tenants`，逐次复核：
  - 会话未撤销（`revoked_at IS NULL`）；
  - 会话未过期（`expires_at > now`）；
  - 用户存在、未删除且 `status='active'`；
  - 租户状态不是 `suspended` / `trashed` / `destroyed`。
- 任一条件不满足统一返回 `401 unauthorized`，不区分具体原因，不泄露账号是否存在。
- 会话有效但超过 5 分钟未刷新时，会更新 `public_sessions.last_seen_at`（与公开账号 `/me` 类似）。

### 2.2 CSRF（仅写/删）

写文件与删除文件必须携带请求头 `X-CSRF-Token`（兼容回退 `X-Public-Auth-CSRF`）。算法与 `functions/api/public-auth/_core.js` 的 `csrfTokenForSession` 一致：

```text
base64url( HMAC-SHA256( authSalt, 'public-csrf:v1:' + sessionToken ) )
```

- `authSalt` 取 `PUBLIC_AUTH_SALT`，缺失时回退 `ADMIN_SALT` / `ANALYTICS_SALT`，长度至少 16；不足返回 `503 public_auth_unconfigured`。
- 该值可由公开账号登录响应或 `GET /api/public/auth/me` 的 `X-CSRF-Token` 响应头获得；它与会话令牌绑定，不是会话令牌本身。
- 缺失请求头返回 `403 csrf_required`；值不匹配返回 `403 csrf_invalid`。校验失败不会执行任何存储读写。
- `GET`（目录列表、读取文件）不需要 CSRF 头。

## 3. 环境变量

| 名称 | 说明 | 默认 |
| --- | --- | --- |
| `ANALYTICS_DB` | D1 绑定，读取 `public_sessions` / 用户 / 租户状态 | 必需，缺失返回 `503 database_unavailable` |
| `PUBLIC_AUTH_SALT`（或 `ADMIN_SALT` / `ANALYTICS_SALT`） | 会话 CSRF HMAC 盐，至少 16 字符 | 写/删缺失返回 `503 public_auth_unconfigured` |
| `PUBLIC_AUTH_ALLOWED_ORIGINS` | 额外允许的跨域来源，逗号分隔 | 空；内置 GitHub Pages、Pages 域名、同源与本地调试来源 |
| `USER_STORAGE_REPO`（或 `PRIVATE_USER_REPO`） | 私有 GitHub 仓库 `owner/repo` | 必需，未配置返回 `503 storage_unconfigured` |
| `USER_STORAGE_TOKEN`（或 `GITHUB_STORAGE_TOKEN`） | 服务端 GitHub Token，仅放请求头 | 必需，未配置返回 `503 storage_unconfigured` |
| `USER_STORAGE_BRANCH` | 读写绑定分支 | `main` |
| `USER_STORAGE_ROOT` | 用户目录根 | `tenants` |
| `GITHUB_API_BASE` | GitHub API 基址；仅允许 HTTPS（本地回环允许 HTTP） | `https://api.github.com` |

首次存储操作会通过 GitHub `/repos/{owner}/{repo}` 校验仓库 `private === true`；若仓库不是私有仓库返回 `403 storage_repo_not_private`，不会继续读写。未配置仓库/令牌/非法分支或非法 API 基址返回 `503 storage_unconfigured`。

## 4. HTTP API

基础路径：`/api/public/storage`。

所有响应均为 JSON（`Content-Type: application/json; charset=utf-8`），带 `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`。允许来源的响应带精确匹配的 `Access-Control-Allow-Origin` 与 `Access-Control-Allow-Credentials: true`，并暴露 `X-CSRF-Token` / `Retry-After`；`Vary: Origin`。

### 4.1 端点概览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/health` | 健康检查（无需登录，不含存储或账号信息） |
| `GET` | `/` | 服务与端点清单（无需登录） |
| `GET` | `/list?path=<dir>` | 列出当前用户目录下的直接子项；不带 `path` 列出用户根目录 |
| `GET` | `/file?path=<file>` | 读取文本文件（默认 `encoding=text`） |
| `GET` | `/file?path=<file>&encoding=base64` | 读取任意二进制/文本文件的 base64 内容 |
| `PUT` / `POST` | `/file?path=<file>` | 创建或覆盖文件，请求体为 JSON；也可用 `/write?path=...` |
| `DELETE` | `/file?path=<file>` | 删除文件；也可用 `/delete?path=...` 或 `POST /delete?path=...` |
| `GET` | `/<relativePath>` | 直接按路径读取（等价于 `GET /file?path=<relativePath>`） |
| `PUT` / `POST` / `DELETE` | `/<relativePath>` | 直接按路径写入/删除（仅限未被保留动作名占用的路径） |

兼容别名：`/ls`（列表）、`/files`（同 `/file`）、`/get`、`/read`、`/put`、`/remove`。路径优先从查询参数 `path`（兼容 `file`）读取，其次路由后缀，最后写/删请求体中的 `path` 字段；列表允许空路径表示根目录。

### 4.2 目录列表

```http
GET /api/public/storage/list?path=notes
Cookie: __Host-public_auth_session=<token>
Origin: https://lucky95270.github.io
```

成功响应 `200`：

```json
{
  "ok": true,
  "path": "notes",
  "entries": [
    {
      "name": "hello.txt",
      "path": "notes/hello.txt",
      "type": "file",
      "size": 18,
      "sha": "…"
    }
  ],
  "items": [ /* 与 entries 相同的兼容字段 */ ]
}
```

- `type` 为 `file` 或 `dir`，按名称排序。
- 返回的 `path` 是相对于当前用户根目录的相对路径，不暴露内部 `tenants/<tenant>/users/<user>` 前缀。
- 目录不存在时返回 `200` 与空 `entries`（与 `_storage.listDirectory` 一致）；目标其实是文件时返回 `409 storage_not_directory`。
- 列表路径同样经过严格校验；空路径表示用户根目录。

### 4.3 读取文件

```http
GET /api/public/storage/file?path=notes/hello.txt
Cookie: __Host-public_auth_session=<token>
```

文本读取成功响应 `200`：

```json
{
  "ok": true,
  "path": "notes/hello.txt",
  "name": "hello.txt",
  "sha": "…",
  "size": 18,
  "encoding": "text",
  "content": "你好，私有存储\n",
  "text": "你好，私有存储\n"
}
```

base64 读取使用 `?encoding=base64`（兼容 `format=base64`）：

```json
{
  "ok": true,
  "path": "media/pixel.bin",
  "name": "pixel.bin",
  "sha": "…",
  "size": 8,
  "encoding": "base64",
  "content": "AAECf4D9/v8=",
  "base64": "AAECf4D9/v8="
}
```

- 文件不存在返回 `404 storage_not_found`。
- `encoding` 仅允许 `text` / `base64`，其他值返回 `400 invalid_encoding`。
- 读取路径不存在于当前会话用户目录时，即使其他用户或租户存在同名路径也返回 `404`，不会跨目录查找。

### 4.4 写入文件（需 CSRF）

```http
PUT /api/public/storage/file?path=notes/hello.txt
Content-Type: application/json
Cookie: __Host-public_auth_session=<token>
X-CSRF-Token: <会话绑定的 CSRF 校验值>
Origin: https://lucky95270.github.io

{"content":"你好，私有存储\n","encoding":"text"}
```

base64 二进制写入：

```json
{"content":"AAECf4D9/v8=","encoding":"base64"}
```

字段：

| 字段 | 说明 |
| --- | --- |
| `content` | 必填；`encoding=text` 时必须是字符串，`encoding=base64` 时必须是合法标准 base64 字符串 |
| `encoding` | 可选，`text`（默认）或 `base64` |
| `sha` | 可选；显式提供时要求与 GitHub 当前文件 SHA 匹配，不匹配返回 `409 storage_conflict` |
| `createOnly` | 可选布尔；为 `true` 时仅允许创建新文件，已存在返回 `409 storage_conflict` |
| `overwrite` | 可选布尔；为 `false` 时已存在返回 `409 storage_conflict` |
| `message` | 可选提交信息，服务端会清理控制字符并截断 |
| `path` | 查询参数未给路径时也可从请求体读取 |

成功响应 `200`：

```json
{
  "ok": true,
  "path": "notes/hello.txt",
  "encoding": "text",
  "sha": "…",
  "commitSha": "…",
  "size": 18,
  "created": true
}
```

说明：

- 请求体必须是 `application/json`，否则返回 `415 unsupported_media_type`；空/非法 JSON 返回 `400 invalid_json`，非对象 JSON 返回 `400 invalid_body`。
- 请求体上限 1 MiB，超限返回 `413 body_too_large`。
- 客户端提交的 `tenantId` / `userId` / `branch` 等字段会被忽略；分支始终使用服务端 `USER_STORAGE_BRANCH`，目录始终绑定当前会话的租户与用户。
- 覆盖写入由 `_storage.js` 自动读取现有 SHA 后更新；并发冲突或显式 `sha` 过期返回 `409 storage_conflict`。

### 4.5 删除文件（需 CSRF）

```http
DELETE /api/public/storage/file?path=notes/hello.txt
Cookie: __Host-public_auth_session=<token>
X-CSRF-Token: <会话绑定的 CSRF 校验值>
```

请求体可选（`application/json`），支持 `{"sha":"…","message":"…"}`；路径也可放在请求体 `path`。

成功响应 `200`：

```json
{"ok":true,"path":"notes/hello.txt","deleted":true}
```

- 删除不存在的文件是幂等的：仍返回 `200`，`deleted:false`。
- 删除只作用于当前会话用户的目录；其他用户同名文件不会被删除。
- 缺少/错误 CSRF 返回 `403 csrf_required` / `403 csrf_invalid`，不执行删除。

## 5. CORS / OPTIONS

- `OPTIONS /api/public/storage/*` 无需登录，返回 `204` 与以下头（允许来源时）：
  - `Access-Control-Allow-Origin: <精确匹配的允许来源>`
  - `Access-Control-Allow-Credentials: true`
  - `Access-Control-Allow-Methods: GET, PUT, POST, DELETE, OPTIONS`
  - `Access-Control-Allow-Headers: Content-Type, Accept, X-CSRF-Token, X-Public-Auth-CSRF`
  - `Access-Control-Expose-Headers: Retry-After, X-CSRF-Token`
  - `Access-Control-Max-Age: 600`
- 允许来源：`https://lucky95270.github.io`、`https://lucky95270-blog.pages.dev`、`PUBLIC_AUTH_ALLOWED_ORIGINS` 中的额外来源、与请求同源的来源、`http://localhost*` / `http://127.0.0.1*` 本地调试来源。
- 未允许来源的预检返回 `403`（不下发 CORS 凭据头）；携带未允许 `Origin` 的实际请求返回 `403 forbidden_origin`。
- 跨域前端调用必须使用 `credentials: 'include'`；Cookie 为 `HttpOnly; Secure; SameSite=None; Path=/`（host-only，不带 `Domain`）。

## 6. 路径安全与隔离

- `tenantId` / `userId` 仅取服务端会话，客户端传参一律忽略。
- 相对路径交给 `_storage.js` 的 `normalizeRelativePath` 白名单校验：拒绝空路径（文件操作）、绝对路径、`..`、`.`、反斜杠、空段、`//`、控制字符、`%` 编码绕过、非白名单字符；最多 8 段、总长 240 字符。目录列表允许空路径表示用户根目录。
- 路由后缀逐段解码后再次检查 `/`、`\`、`.`、`..` 与控制字符，防止 `%2F` / `%2E%2E` 绕过。
- 所有操作都通过 `storage.forUser(session.tenantId, session.userId)` 生成绑定当前账号的闭包；即使同名路径存在于其他租户/用户，也无法读取、覆盖或删除。
- GitHub Token 只放在服务端 `Authorization: Bearer` 请求头中，不进入 URL、响应或错误信息；错误响应不包含上游原始凭据。
- GitHub 仓库必须 `private=true`；公开仓库直接 `403 storage_repo_not_private` 失败关闭。

## 7. 错误码

统一错误体：`{"ok":false,"error":"<code>", ...}`；如可重试可能附 `retryAfter` 与 `Retry-After` 响应头。

| HTTP | error | 触发 |
| --- | --- | --- |
| `401` | `unauthorized` | 缺少/非法 Cookie、会话过期/撤销、用户封禁/删除、租户停用 |
| `403` | `csrf_required` | 写/删缺少 `X-CSRF-Token` |
| `403` | `csrf_invalid` | CSRF 校验值不匹配 |
| `403` | `forbidden_origin` | 请求 `Origin` 不在允许列表 |
| `403` | `storage_repo_not_private` | 配置的 GitHub 仓库不是私有仓库 |
| `404` | `not_found` | 未知动作/子路径 |
| `404` | `storage_not_found` | 读取的文件不存在 |
| `405` | `method_not_allowed` | 方法不匹配（带 `Allow` 头） |
| `409` | `storage_not_directory` | 列表目标实际是文件 |
| `409` | `storage_conflict` | 写入 SHA 冲突 / `createOnly` / `overwrite:false` 命中有文件 / 删除 SHA 冲突 |
| `400` | `invalid_path` | 路径缺失或含不安全片段/穿越 |
| `400` | `invalid_encoding` | `encoding` 不是 `text` / `base64` |
| `400` | `invalid_content` | 缺少 `content` 或文本类型错误 |
| `400` | `invalid_base64` | base64 内容非法 |
| `400` | `invalid_json` / `invalid_body` | JSON 解析失败或不是对象 |
| `413` | `body_too_large` | 请求体超过 1 MiB |
| `415` | `unsupported_media_type` | 写请求未使用 `application/json` |
| `429` | `storage_rate_limited` | GitHub 存储限流（可能带 `retryAfter`） |
| `502` | `storage_auth_failed` / `storage_forbidden` / `storage_unavailable` / `storage_invalid_response` 等 | GitHub 上游异常映射，细节见 `_storage.js` |
| `503` | `storage_unconfigured` | 未配置私有仓库/令牌，分支或 API 基址非法 |
| `503` | `database_unavailable` | 缺少 `ANALYTICS_DB` |
| `503` | `public_auth_unconfigured` | CSRF/会话盐未配置或不足 16 字符 |
| `503` | `public_auth_not_initialized` | 公开账号相关 D1 表尚未迁移 |
| `500` | `internal_error` | 未预期内部错误（不返回堆栈） |

## 8. Studio 账号面板「私有文章工作区」

`assets/studio/public-auth.js` / `assets/studio/public-auth.css` 在已登录公开账号的「我的账号」视图内接入本 API，账号资料、刷新会话、切换账号与退出登录保持原有行为，不依赖也不修改 GitHub 写作登录或后台管理登录。

### 8.1 功能

- 进入「我的账号」后自动请求 `GET /api/public/storage/list?path=articles`，列出 `articles/` 下的 `.md` 文章（文件名、大小与相对路径），支持手动刷新。
- **新建文章**：填写标题、文件名（slug）与 Markdown 正文，保存时写入 `articles/<slug>.md`。slug 自动由标题生成并实时规范化，用户可手动修改；仅允许小写字母、数字、连字符和下划线，以字母或数字开头，最长 80 字符，不含路径分隔符或 `..`。保存内容为 `# <标题>\n\n<正文>\n`，新文件携带 `createOnly: true` 避免误覆盖同名文章。
- **编辑文章**：点击列表中的「编辑」读取 `GET /api/public/storage/file?path=articles/<slug>.md`，解析首行 `# 标题` 与正文回填表单；保存时使用原路径并携带读取到的 `sha`，版本冲突返回中文提示，不静默覆盖他人修改。编辑时文件名只读，避免隐式重命名。
- **删除文章**：点击「删除」后必须完成二次确认（连续通过两次中文确认框），任一取消都不会发送删除请求；确认后调用 `DELETE /api/public/storage/file?path=articles/<slug>.md`。删除当前正在编辑的文章会同步清空编辑器。
- **下载导出**：列表每篇文章的「导出」会读取文件内容并由浏览器生成 `.md` Blob 下载；编辑器中的「导出 .md」直接导出当前标题与正文，不写入服务器临时文件。
- 所有写/删请求都使用 `state.csrf` 作为 `X-CSRF-Token`，并统一设置 `credentials: 'include'`；CSRF 缺失时先通过既有 `/api/public/auth/me` 响应头刷新，不伪造也不从客户端读取会话令牌。
- 所有错误均转换为中文提示，区分存储未配置、登录过期、CSRF 失效、版本冲突、文件不存在、内容过大与网络异常等。`503 storage_unconfigured` 时在文章工作区显示明确的“尚未配置”提示并禁用文章控件，账号资料、刷新会话、切换账号与退出登录仍可正常使用。
- 请求体只包含 `content` / `encoding` / `sha` / `createOnly`，不发送 `tenantId`、`userId` 或任何 token 字段；前端不写入 Cookie、localStorage 或 sessionStorage，也不在 URL 中保存文章内容或令牌。
- 样式复用 Lume / Dawn 面板的 CSS 变量与玻璃卡片风格；账号视图宽度在桌面扩展至 720px，文章列表与编辑器并排，窄屏（≤640px）自动改为上下堆叠，≤520px 时操作按钮换行并可触控操作。

### 8.2 交互契约

| 操作 | 请求 | 关键请求头/凭据 |
| --- | --- | --- |
| 列出文章 | `GET /api/public/storage/list?path=articles` | `credentials: 'include'` |
| 读取文章 | `GET /api/public/storage/file?path=articles%2F<slug>.md` | `credentials: 'include'` |
| 新建文章 | `PUT /api/public/storage/file?path=articles%2F<slug>.md` | `X-CSRF-Token: state.csrf`，`credentials: 'include'`，body 含 `createOnly: true` |
| 保存编辑 | `PUT /api/public/storage/file?path=articles%2F<slug>.md` | `X-CSRF-Token: state.csrf`，`credentials: 'include'`，body 含 `sha` |
| 删除文章 | `DELETE /api/public/storage/file?path=articles%2F<slug>.md` | `X-CSRF-Token: state.csrf`，`credentials: 'include'` |
| 导出文章 | `GET /api/public/storage/file?path=articles%2F<slug>.md` 后客户端 Blob 下载 | `credentials: 'include'` |

## 9. 本地验证

```bash
node tools/test-public-storage.mjs
```

测试使用 `node:sqlite` 在进程内执行全部迁移，直接构造 `public_sessions`（只存令牌 SHA-256 哈希）并使用与核心一致的 HMAC CSRF 算法；通过 mock GitHub Contents API 覆盖：

- 健康检查与公开根信息；
- CORS credentials、允许来源/额外来源/同源、`OPTIONS` 预检、拒绝未允许来源；
- 缺失/非法 Cookie、Bearer 拒绝、过期/撤销会话、封禁/删除用户、停用租户；
- 写/删 CSRF 缺失/错误/正确，以及会话令牌不能冒充 CSRF；
- 文本与 base64 二进制文件增删改查、目录列表相对路径、覆盖冲突、非法 base64/JSON/媒体类型、413 大小限制；
- 路径穿越 `../`、绝对路径、反斜杠、空段、隐藏文件、URL 编码穿越与超长路径拒绝；
- 同租户不同用户、跨租户隔离，以及客户端伪造 `tenantId` / `userId` 被忽略；
- 未配置存储（`503 storage_unconfigured`）、缺库/缺盐、公开仓库失败关闭、Token 不进入 URL/响应；
- Studio 账号面板静态断言：调用 `/api/public/storage`、携带 `X-CSRF-Token` 与 `credentials: 'include'` 使用 `state.csrf`、引用 `articles/` 与删除/导出交互、清理未配置提示，且不出现本地/会话存储写入。

既有回归可一并运行：

```bash
node tools/test-public-auth.mjs
node tools/test-admin.mjs
node tools/test-analytics.mjs
```
