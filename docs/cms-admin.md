# 管理后台方案（静态站 + Cloudflare Pages）

静态站没有数据库，管理后台采用 **Git 作为内容库**：后台编辑 → 提交到 GitHub → Cloudflare Pages 自动构建发布。

## 方案 A：Decap CMS（自托管，推荐，代码已就绪）

- 后台地址：`https://<你的 Cloudflare Pages 域名>/admin/`
- 登录：GitHub OAuth（Cloudflare Pages Functions 实现，无需服务器）
- 用户管理：GitHub 仓库 Settings → Collaborators，拥有写权限的人即可登录编辑
- 媒体：默认上传到仓库 `assets/uploads/`；大文件可改到 R2

部署步骤：
1. Cloudflare Pages 创建项目并连接 GitHub 仓库 `lucky95270/lucky95270.github.io`：
   - 构建命令：`jekyll build`，输出目录：`_site`
   - 环境变量：`RUBY_VERSION=3.3`
2. 在 GitHub 创建 OAuth App：Settings → Developer settings → OAuth Apps：
   - Homepage URL：`https://<pages域名>`
   - Callback URL：`https://<pages域名>/api/callback`
   记下 Client ID / Client Secret。
3. Cloudflare Pages → 项目 → Settings → Environment variables 添加：
   - `GITHUB_CLIENT_ID`
   - `GITHUB_CLIENT_SECRET`
4. 修改 `admin/config.yml` 中两处 `BLOG_PAGES_DOMAIN` 为实际 Pages 域名，提交后自动重新构建。
5. 打开 `/admin/` 用 GitHub 登录，即可新建/编辑/删除文章、页面和站点设置。

## 方案 B：Pages CMS（零部署，立刻可用）

- 后台地址：<https://app.pagescms.org>
- 用 GitHub 登录，选择仓库 `lucky95270/lucky95270.github.io`，配置来自根目录 `.pages.yml`
- 打开即编辑文章/页面，保存即提交，GitHub Pages 自动重建
- 用户：GitHub 仓库协作者即可访问；团队权限需 Pages CMS Pro

## 媒体与 R2

- 当前媒体目录：`assets/uploads`（随仓库提交，适合小图）
- 大文件/图片建议放 Cloudflare R2（桶 `lucky95270-blog` 已创建），在文章中用 R2 公开 URL 引用
- Halo 方案下 R2 由 S3 插件直连；静态站方案可先用仓库媒体，后续再加 R2 上传函数
