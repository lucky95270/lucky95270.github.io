# 管理后台（已上线）

## 当前可用

- **博客（Cloudflare Pages）**：https://lucky95270-blog.pages.dev
- **管理后台（Pages CMS，已登录可用）**：https://app.pagescms.org → 选择 `lucky95270/lucky95270.github.io`
  - 支持：新增/编辑/删除文章、编辑关于/项目页面、上传媒体
  - 保存 = 提交到 GitHub main → GitHub Pages 与 Cloudflare Pages 自动重建
  - 用户：GitHub 仓库协作者拥有写权限即可编辑；权限在 GitHub 仓库 Settings → Collaborators 管理
- **图片/附件**：Cloudflare R2 桶 `lucky95270-blog` 已创建并开启公开开发 URL；Pages CMS 默认媒体存仓库 `assets/uploads`，大图可放 R2 后在文章里引用公开 URL

## 自动发布

- `.github/workflows/cloudflare-pages-deploy.yml`：push main → 构建 Jekyll → `wrangler pages deploy` 到 `lucky95270-blog`
- GitHub Actions 使用 secrets：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`（已配置）
- GitHub Pages 仍然保留：https://lucky95270.github.io

## 备用：Decap CMS（自托管后台，待接 OAuth）

`admin/` 与 `functions/api/*` 已就绪；若要在自己的域名下用 `/admin/` 登录：

1. GitHub → Settings → Developer settings → OAuth Apps 新建应用：
   - Homepage URL：`https://<Pages 域名>`
   - Callback URL：`https://<Pages 域名>/api/callback`
2. Cloudflare Pages 项目 → Settings → Environment variables：
   - `GITHUB_CLIENT_ID`
   - `GITHUB_CLIENT_SECRET`
3. 修改 `admin/config.yml` 中 `BLOG_PAGES_DOMAIN` 为实际域名，重新部署
4. Cloudflare Pages 需以 Git 集成或 Functions 构建方式部署 `functions/` 目录才能生效

