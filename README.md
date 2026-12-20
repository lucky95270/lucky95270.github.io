# 硅上微光 · 个人博客

> AI 智能体、一句话接口与安全自动化的个人笔记。

- 站点：<https://lucky95270.github.io>
- 主题：Jekyll 自定义主题，15 套配色（纯白 / 象牙白 / 米白 / 暖纸 / 极光 / 天空 / 樱花 / 薄荷 / 日落 / 森林 / 午夜 / 石墨 / 极简，以及 Lume 浅色/深色玻璃主题）
- 右上角常驻快捷设置：前台桌面端显示字号/动效/语言/主题按钮，手机端折叠为单个设置图标+可滚动气泡；Studio 同样使用右上角单个设置图标（不再有重复主题按钮或遮挡），气泡内统一提供字号、动效、语言与主题切换。
- 语言：界面自动识别浏览器语言，支持 中文、English、Русский、Tiếng Việt、Español、Português、Français、Deutsch、日本語、한국어
- 功能：多级菜单、分类/标签/归档、全文搜索（`/` 快捷打开，支持 `/?q=关键词` 深链，按标题/标签/分类/摘要相关度排序，多关键词 AND 匹配）、阅读进度、自动目录、代码复制、文章统计、首页访问/内容/主分类数据仪表盘、手动刷新数据（只刷新数字，不重置菜单/主题/语言/字号/粒子；进度环随请求读取/应用推进，强制走服务器真实数据）、列表页自适应整宽切页长栏（小图标切页、总数、每页 10/20/50/100/200/500/自定义、首页/上一页/下一页/页末/跳页；可折叠成迷你胶囊、自动隐藏、紧缩/宽松、字号/按钮大小滑杆与滚轮、底栏主题；桌面单行、手机两行网格；所有默认设置即时保存到服务端，不写 localStorage/cookie/IndexedDB）、侧栏在所有页面默认展开并可手动折叠/展开（不自动折叠）；背景粒子全站统一，支持粒子/线条/羽毛/水墨、彩色/单色、随机漫游加速、数量上限 5000 与速度/大小设置；主题/字号/粒子/分页默认跨页一致（同标签页主题 ID 仅作为切页防闪提示，服务端为唯一持久来源）；文章页支持代码框（信息栏、语言、主题、复制、行号），普通 Markdown 代码块自动升级；界面文案按语言按需加载（`assets/i18n/<lang>.json`，不再一次性下载 10 种语言）；页面按需加载媒体/代码框/分页脚本与样式；标签锚点与站内 #top 链接修复、结构化数据去重、移动端抽屉关闭按钮与焦点返回、关闭侧栏时不可聚焦、站点图标与 Web App Manifest；文章页显示作品出处与目录阅读百分比；Studio 管理端 AI 配置支持 Codex 风格模型提供商（Base URL/协议/API Key/Headers/Query/默认请求体）与提供商下多模型，保留旧独立模型兼容；支持 Chat/Responses/Anthropic/Gemini 多协议、推理强调、附加请求体与模型列表选择，大文章自动进入 Markdown 深度编辑；Studio AI 支持 Codex++ 风格模型供应商配置（连接/模型两段、输入 Key 自动获取上游模型、搜索勾选/全选/使用选中的全部、× 移除、测试、保存/取消、已保存配置编辑/测试/停用二次确认/删除二次确认；协议 Chat/Responses/Anthropic/Gemini；配置只存私有 KV）、Studio 管理端支持原有深色/浅色 + 博客前台 13 套主题、刷新真实数据并带转圈与进度动画、在线文章管理（仅站主，隐藏入口）

## 项目展示

- 仓库列表由 Actions 每次构建自动拉取到 `_data/projects.json`（个人及参与开发的公开仓库，不含 fork）
- 博客只展示 `_data/showcase.yml` 中勾选的仓库；在文件里增删 `- owner/repo` 即可
- 也可以打开私密编辑页 `/edit/`，在「项目展示」里勾选后保存（自动提交）

## 文章管理（仅站主）

编辑页不在导航中，也不允许搜索引擎收录。站主使用带私钥的专属链接进入一次，之后本机浏览器会记住：

```
https://lucky95270.github.io/edit/#k=<私钥>
```

其他人访问 `/edit/` 会被直接送回首页，看不到任何编辑控件；即使有人自行构造请求，没有仓库写权限的 GitHub Token 也无法提交修改。

1. 通过专属链接进入，填入 GitHub Token（需 `contents: write`，仅存本机浏览器）
2. 加载文章 → 勾选一篇或多篇 → 批量修改分类/标签/简介/封面 → 保存
3. 保存会通过 GitHub API 生成一次提交，Pages 自动重新构建

## 评论（可选）

仓库已内置 giscus 接入位。启用步骤：

1. 在 giscus.app 安装 GitHub App 并授权本仓库
2. 在 giscus.app 生成 `repo-id` 与 `category-id`
3. 修改 `_config.yml`：

```yaml
comments:
  enabled: true
  repo: lucky95270/lucky95270.github.io
  repo_id: "R_xxx"
  category: "Announcements"
  category_id: "DIC_xxx"
```

## 站点统计

文章页底部记录：创建时间、更新时间、今日访客（按 IP 去重）、今日访次、最新访问时间、本次阅读时长、平均阅读时长、总浏览量、总访客数；侧栏展示站点访问量、累计访问时长与最新访问时间。

统计由 Cloudflare Pages Functions + D1 实时提供（`functions/api/analytics/`、`migrations/0001_analytics.sql`，部署见 `docs/analytics.md`）；GitHub Pages 静态站通过 `https://lucky95270-blog.pages.dev` 的接口读取。IP 只以带密钥的 SHA-256 哈希存储，不保存原始地址；自然日按 Asia/Shanghai 切分。未访问过的数据不预填、不伪造。

## 管理后台（多租户权限 / 用户 / 菜单）

- 后台入口：直接使用 `/studio/` 管理平台，侧栏新增「平台管理」「租户管理」菜单；平台站长用 GitHub 登录 Studio 后自动进入平台管理，租户管理员可在 Studio 登录层使用邮箱密码登录，首次登录强制改密；旧 `/console/` 仅兼容跳转。
- 权限：菜单 → 按钮 → 接口三级，`mt_*` 多租户表与 D1 迁移 `0003_multitenant_admin.sql`；租户数据默认按 `tenant_id` 行级隔离。
- 详细说明见 [docs/admin.md](docs/admin.md)。
- 测试：`node tools/test-admin.mjs`。

## 公开读者账号与私有用户存储

- Studio 登录页新增独立的「读者账号 · 登录 / 注册」面板；公开账号接口 `/api/public/auth/*` 使用 HttpOnly Cookie + CSRF 独立会话，支持账号名或邮箱登录，D1 迁移 `0004_public_auth.sql` / `0005_public_accounts.sql`，默认归属公开租户、不授予后台权限，支持限流、枚举防护、可选的 Turnstile 人机验证与 Resend 重置邮件。
- 提供按 `tenant/user` 隔离的私有 GitHub 仓库目录存储能力：存储助手 `functions/api/public-auth/_storage.js` 与受 Cookie 会话保护的 `/api/public/storage/*` 端点；不与其他用户共用文件。部署环境变量与接口见 [docs/public-auth.md](docs/public-auth.md) 和 [docs/user-storage-api.md](docs/user-storage-api.md)。
- 测试：`node tools/test-public-auth.mjs`、`node tools/test-public-storage.mjs`。

## 本地预览

```bash
bundle install
bundle exec jekyll serve
```
