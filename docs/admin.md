# 多租户博客社区平台 · 管理后台（权限 / 用户 / 菜单 / 租户）

本功能严格按《多租户博客社区平台 深度功能规划（整合版）》实现，并**直接集成在原有 Studio 管理平台内**，不另起一套后台；Studio 的 AI 助手、文章写作、媒体与备份流程保持不变。平台/租户管理页面作为 Studio 侧栏「平台管理」「租户管理」菜单和工作区内的页面渲染，共用 Studio 的登录、主题、侧栏、顶栏、弹层与响应式布局。旧的 `/console/` 仅保留兼容跳转。

## 1. 入口与账号

- 管理入口：`https://lucky95270-blog.pages.dev/studio/`（GitHub Pages 同路径 `/studio/` 也可访问；API 自动指向 pages.dev）
- Studio 侧栏新增「平台管理」「租户管理」两组真实管理页面；原设置组保留「定时任务」等原有设置项。站长用 GitHub 登录 Studio 后，进入任一管理页面会自动建立平台管理会话（服务端校验站长 GitHub 身份），不需要再次输入 Token。
- 平台管理员/租户管理员也可在 Studio 登录层的「管理员登录 · 邮箱 / 密码」中使用邮箱密码登录管理模块；租户管理员只能看到自己有权限的租户菜单。旧的 `/console/` 地址会兼容跳转到 `/studio/`（旧邀请/重置 hash 会转换为新的 Studio 查询参数）。
- 平台超级管理员首次登录：先在 Studio 用站长 GitHub 账号登录（服务端 HttpOnly 会话），管理后台通过 `POST /api/admin/auth/github-session` 复用该会话校验部署环境变量 `GITHUB_OWNER` 配置的仓库所有者 GitHub 登录名，并签发后台会话；浏览器不再传递 GitHub Token，首次登录自动创建平台超级管理员账号。
- 租户管理员/用户：由平台或租户管理员创建后，使用邮箱 + 密码登录。首次登录**强制修改密码**（服务端拦截所有业务接口，只允许 `/auth/me` 与 `/auth/change-password`）。
- 邀请用户：租户管理员在「用户管理 → 邀请用户」生成 72 小时有效的邀请链接（`/studio/?admin_invite=…`），用户访问后在 Studio 内设置密码并登录管理模块；旧 `/console/#/accept-invite?token=…` 链接会兼容跳转。
- 登录失败 5 次锁定 5 分钟；登录会话存 D1（`mt_sessions`），令牌只存在当前标签页 `sessionStorage`，不使用 localStorage。
- 支持模式：平台管理员从「租户列表 → 进入租户」进入租户后台；超级管理员或持有租户授权（`mt_support_grants`）时为完整租户权限，否则为受限只读（仅系统配置/概览），页面顶部显示黄色常驻横幅，所有操作写入平台审计。

## 2. 权限模型（设计 0.1–0.5）

- 三级权限：**菜单 → 按钮 → 接口**。`mt_menus.permission_key` 关联菜单权限；`mt_permissions` 目录记录按钮/接口唯一标识、HTTP 方法、API 路径、是否高风险；后端所有写接口独立 `requirePerm`，前端只做按钮显隐与置灰提示，不承担安全。
- 权限目录在 `functions/api/admin/_catalog.js`。后端 `hasPerm` 支持 `*`（内置超级管理员/租户管理员），角色权限支持继承（`parent_id`）与 `data_scope`（`self/group/category/tenant/platform`）；`mt_temp_grants` 支持临时角色或单权限、到期自动失效。
- `GET /auth/me` 会下发当前账号有权（含 `module.*` 通配）的 `permissionCatalog` / `permissionList` 供前端提前判断；`assets/studio/admin.js` 按 `routeMeta/canRoute` 拦截无权路由，并按权限隐藏/禁用租户、套餐、角色、管理员、用户、标签、黑名单、实名/申诉、临时授权、菜单、公告、审计导出、订阅和设置页的操作按钮；前端判断只是体验优化，服务端 `requirePerm` 仍逐接口强制校验。
- 权限三要素：后端检查功能权限 + 租户数据范围（`tenant_id` 行级过滤，跨租户返回 403/404）+ 状态条件（文章状态机、租户状态、用户状态、角色内置锁定等）。
- 角色：
  - 平台内置：超级管理员、系统管理员、运营管理员、财务管理员、风控管理员、客服管理员（可建自定义角色；超级管理员不可删除/降级/禁用，最后一个超级管理员保护）。
  - 租户内置：租户管理员、运营管理员、内容审核员、系统管理员、财务专员、普通用户（内置不可删除；管理员角色权限锁定）。
  - 删除角色前校验成员/子角色；停用角色后已有成员权限立即失效，相关会话失效。
- 菜单：平台/租户两个作用域，租户可按 `mt_tenant_menus` 覆盖显示/隐藏；平台菜单与租户菜单由 `GET /auth/me` 按当前角色权限返回。

## 3. 已实现菜单

### 平台管理端（Studio 侧栏「平台管理」+ 平台管理入口）
- 租户管理：租户列表、租户回收站、详情、搜索/状态/套餐/注册时间筛选、新建租户、进入租户（支持模式）、停用/启用、续费/升级、重置管理员密码、移入回收站、恢复、彻底销毁（需输入租户名称）、导出 CSV。
- 套餐与计费：套餐管理（新建/编辑/设为默认试用/上下架）、增值服务与资源包、订单列表、退款管理、发票管理、优惠券管理、试用与到期规则。
- 平台角色与权限：平台管理员（新增/编辑/重置密码/禁用启用/强制下线/删除）、平台角色配置（继承、按钮级权限矩阵、删除校验）。
- 平台运营与风控：全局内容风控、平台公告与通知（发布/编辑/删除/生效过期时间）、应用与插件市场。
- 系统配置与运维：全局安全配置、运维监控（概览指标 + 任务/告警记录）、全局审计日志（筛选/导出/只读）。
- 租户数据隐私：平台管理员默认不能调用租户业务接口（`/tenant/*` 返回 403）；进入支持模式后才获得租户上下文。

### 租户管理端（Studio 侧栏「租户管理」；平台管理员通过「租户管理 → 进入租户」支持模式访问）
- 顶部常驻状态条：套餐、到期/试用倒计时、用户/文章配额占用条（80%/100% 预警）、待办（待审文章/评论/举报）。
- 仪表盘：用户、活跃、待审、待举报、套餐/配额、待办、最近审计。
- 用户全生命周期：用户列表（搜索/状态/角色/类型/标签筛选）、新建（自动生成或指定初始密码，首次登录强制改密）、邀请（72小时链接）、详情（基础信息/角色/标签/成长值/登录日志）、编辑、设置密码、停用/启用、禁言（1/7/30 天/永久）、封禁/解封、删除（有文章时拒绝）、批量操作、导出 CSV。
- 标签与分层、黑白名单、实名认证审核（证件脱敏/人脸结果/通过/驳回）、用户申诉处理。
- 角色与权限：角色列表、新建/编辑/继承、权限矩阵（按钮级 + 数据范围）、成员管理、停用/启用、删除；临时授权（角色或单权限、有效期、撤销）。
- 菜单管理：租户侧栏菜单显示/隐藏（仍受角色权限约束）。
- 内容全链路：文章状态机（草稿→待审→已发布→已下线→回收站→彻底删除）、审核通过/驳回、下线、置顶、推荐、定时发布时间、回收站恢复/彻底删除；分类、标签、专栏/专题。
- 社区互动：评论管理、举报处理中心、私信与站内信。
- 订阅与商业化：当前套餐、升级/续费/取消/恢复订阅（到期后降级标记）、账单记录、会员体系、内容变现配置、创作者结算。
- 站点设置与运营：基础信息/外观/导航、登录与安全、内容与 SEO、第三方服务、数据备份与恢复。
- 数据统计与审计：统计概览、导出、租户操作日志。

## 4. 数据与隔离

迁移：`migrations/0003_multitenant_admin.sql`，所有业务表带 `tenant_id`（平台级为 `''`）。

主要表：
- `mt_tenants`、`mt_plans`、`mt_roles`、`mt_role_permissions`、`mt_permissions`、`mt_menus`、`mt_tenant_menus`
- `mt_platform_users`、`mt_tenant_users`、`mt_tenant_user_roles`、`mt_invites`、`mt_password_resets`、`mt_sessions`、`mt_login_attempts`
- `mt_audit_logs`（只读，无修改/删除接口）、`mt_announcements`、`mt_notifications`、`mt_support_grants`、`mt_settings`
- `mt_temp_grants`、`mt_user_tags`、`mt_user_tag_links`、`mt_levels`、`mt_blacklists`、`mt_realname_requests`、`mt_appeals`
- `mt_records`：通用业务记录（资源类型 + JSON），用于计费/内容/社区/商业化/运维等列表的增删改查与导出；同样强制 `scope` + `tenant_id` 隔离。

高风险操作要求前端二次确认 + 填写原因；后端写入不可篡改审计日志（操作人、时间、对象、变更前后值、原因、IP 哈希）。审计日志只读，不提供修改/删除接口。

## 5. 后端 API（`/api/admin/*`）

- 认证：`POST /auth/login`、`POST /auth/github-session`、`POST /auth/github`（旧兼容）、`POST /auth/logout`、`GET /auth/me`、`POST /auth/change-password`、`POST /auth/forgot-password`、`POST /auth/reset-password`、`POST /auth/accept-invite`
- 平台：`/platform/tenants`、`/platform/tenants/:id`、`/platform/tenants/:id/actions`、`/platform/tenants/export`、`/platform/plans`、`/platform/plans/:id[/actions]`、`/platform/admins`、`/platform/admins/:id[/actions]`、`/platform/announcements`、`/platform/overview`
- 租户：`/tenant/users`（含 `/actions`、`/batch`、`/export`）、`/tenant/invites`、`/tenant/tags`、`/tenant/levels`、`/tenant/blacklists`、`/tenant/realname`、`/tenant/appeals`、`/tenant/temp-grants`、`/tenant/menus`、`/tenant/support-grants`、`/tenant/plans`、`/tenant/subscription/actions`
- 通用：`/roles`、`/permissions`、`/menus`、`/records/:resource`（`:id`、`actions`、`batch`、`export`）、`/settings`、`/audit-logs`、`/overview`、`/notifications`、`/meta/resources`

所有写接口要求 `Authorization: Bearer <session token>`；CORS 仅允许 `https://lucky95270.github.io`、`https://lucky95270-blog.pages.dev` 与本地 localhost 调试来源，并允许携带凭据（`Access-Control-Allow-Credentials: true`）以复用 Studio Cookie 会话。

## 6. 测试

```bash
node tools/test-admin.mjs
node tools/test-analytics.mjs
```

- `tools/test-admin.mjs`：进程内 D1 + 真实 admin handler，覆盖 17 项（登录、权限、租户生命周期、套餐、管理员、角色/权限矩阵、菜单、用户生命周期、邀请、文章状态机、租户隔离、标签/等级、临时授权、订阅、角色成员、支持模式、设置、公告等）。
- `tools/test-analytics.mjs`：原有统计测试保持通过。
- 本地页面验证使用 dev server（node:sqlite + 静态产物）检查 Studio 内全部 47 个管理路由、平台/租户切换、支持模式、管理专用邮箱登录、首次改密、刷新、弹层和移动端无横向溢出；页面不再使用独立 `/console/` 壳。

## 7. 外部服务与已知边界

- **邮件/短信/支付**：目前只写入 `mt_notifications` 通知队列与审计，不会实际发送邮件/短信，也不接支付渠道；邀请链接、临时密码、重置链接会在创建时返回一次给管理员。配置邮件/短信/支付所需密钥应放在 Cloudflare Secret，不应写入仓库。因此「升级/续费」在支付渠道未配置时按后台直接变更套餐处理，并在账单记录中明确标注。
- **公共用户前台**（设计文档三：注册页、登录页、个人中心、创作者中心、会员中心等）未改动现有博客前台；本次交付聚焦平台/租户管理后台的菜单、权限、用户与租户治理。
- **内容/媒体上传**：现有 Studio 的写作与 AI 逻辑未改动；本后台的文章台账与状态机是独立的租户内容治理记录，不会覆盖 GitHub 仓库文章。
- **双人复核**：当前高风险管理动作要求二次确认 + 原因 + 审计；租户销毁、退款等尚未实现双人复核队列。
- **异步任务**：导出当前同步生成 CSV；大批量导出与备份恢复任务尚未接入后台任务队列。

### 后台体验与列表一致性（2026-12-20）

- 平台/租户侧栏菜单按业务域折叠为子分组（租户与概览、套餐与计费、角色与权限、运营与风控、系统配置与运维；仪表盘与统计、用户全生命周期、角色与权限体系、内容全链路、社区与互动、订阅与商业化、站点设置与运营）；展开到当前路由所在分组，权限隐藏后再隐藏空分组；状态保存在 `studio_admin_subgroups_v1`。
- 后台页面应用顶栏折叠/展开、主题（含 13 套博客主题）、响应式网格与 DawnUI 细线表面；后台路由查询参数（分页、筛选）在重绘时保留。
- 平台概览 / 租户仪表盘：KPI、套餐与配额、租户状态、待办与最近操作双列布局；增加快捷操作入口（租户、订单、风控、审计；文章、用户、统计）。
- 通用记录列表（套餐与计费、内容、社区、商业化、设置、运维等）：服务端分页（上一页/下一页/页码/每页 10/20/50/100 条/跳页）、搜索/状态筛选、记录详情弹窗、新建/编辑/删除与导出。
- 租户列表、用户列表、租户回收站：服务端分页与每页条数、跳页；租户搜索/状态/套餐筛选保留。
- 角色列表（平台/租户）、平台公告：分页与每页条数；审计日志：服务端分页、每页条数与跳页。
- Studio AI 聊天模型选择器：按中转站分组、搜索模型/厂商/协议、当前模型勾选、键盘 Esc 关闭、移动端适配；其余 AI 聊天与写作逻辑不变。
- 后台样式加载顺序：`app.css` → `color-studio.css` → `themes.css` → `admin.css` → `dawn.css`；前台 `dawn.css` 只作用于未设置博客主题 id 的页面，避免覆盖 13 套主题。
- 顶栏刷新在管理页面会通过 `StudioAdmin.refresh()` 重新请求当前管理视图（含分页/筛选参数），不重建侧栏、不丢分页，刷新期间有进度环与 aria-busy，结束后恢复。
