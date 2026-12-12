# 管理后台

> 推荐使用站内 **Studio** 写作台：`/studio/`，支持编辑器内直接上传图片、Markdown 预览、字体排版和批量移动目录。详见 [studio.md](studio.md)。

站点同时提供两个后台，任选其一：

| 入口 | 地址 | 登录方式 | 媒体 |
|---|---|---|---|
| Pages CMS | https://app.pagescms.org | GitHub 账号 `lucky95270` | 提交到仓库 `assets/uploads` |
| 站内 Decap | https://lucky95270-blog.pages.dev/admin/（GitHub Pages 同路径） | GitHub OAuth | 提交到仓库 `assets/uploads` |

## 登录账号

- 账号就是 GitHub 账号 **`lucky95270`**（邮箱 `gmyyds2022@gmail.com`），**没有单独设置的后台密码**；登录走 GitHub 的密码/2FA/通行密钥。忘记密码去 GitHub 重置。
- 换设备：先在浏览器登录 GitHub，再打开后台点 GitHub 登录即可。
- 添加/移除编辑者：GitHub 仓库 `lucky95270/lucky95270.github.io` → Settings → Collaborators，有写权限的人才能进后台。
- `/edit/` 私密编辑器使用带 `#k=` 的专属链接 + GitHub Token，不使用账号密码。

## 保存后的发布

任一后台保存 = 提交到 GitHub `main` → 触发两个自动构建：
- GitHub Pages：https://lucky95270.github.io
- Cloudflare Pages：https://lucky95270-blog.pages.dev

## Decap OAuth 维护

站内 `/admin/` 用独立 Worker 完成 GitHub OAuth，不依赖自定义域名。

- OAuth Worker：`https://blog-cms-oauth.gmyyds2022.workers.dev`（`/auth`、`/callback`、`/health`）
- Worker 源码：`workers/cms-oauth/`
- GitHub OAuth App 名称：`lucky95270-blog-cms`
  - Homepage：`https://lucky95270-blog.pages.dev`
  - Callback：`https://blog-cms-oauth.gmyyds2022.workers.dev/callback`
- `admin/config.yml` 的 `base_url` 指向该 Worker，`auth_endpoint: auth`

凭据存放（不进仓库，600 权限）：
- `~/.dsh/blog-media/oauth-client-id`
- `~/.dsh/blog-media/oauth-client-secret`

更新 client secret 后：

```bash
cd /root/workspace/blog
cat ~/.dsh/blog-media/oauth-client-secret | npx wrangler secret put GITHUB_CLIENT_SECRET --config workers/cms-oauth/wrangler.toml
npx wrangler deploy --config workers/cms-oauth/wrangler.toml
```

## R2 图片上传

后台本身仍把图片提交到仓库；大图建议走 `/upload/` 私有页直传 R2，再复制 URL 粘贴到文章。详见 [media-r2.md](media-r2.md)。

## 备用说明

`functions/api/*` 是早期为 Pages Functions 写的 OAuth 版本，当前 Decap 已改用独立 Worker；保留作参考，不参与构建。

## 新增内容能力（v3）

两个后台都支持以下文章字段：

| 字段 | 用途 |
|---|---|
| 封面图 URL | 粘贴 `/upload/` 上传 R2 后得到的图片链接；首页卡片与文章页会自动显示 |
| 首页精选 | 打开后成为首页顶部大卡片（同时建议关闭首页展示避免重复） |
| 系列 | 给文章标注系列名，文章页显示「系列 · xxx」 |
| 更新日期 | 显示在文章信息区 |
| 原始链接 | 转载/搬运时保留原文地址 |
| 显示目录 | 关闭后文章页不显示目录侧栏 |

项目展示：Pages CMS 的「项目展示」或 Decap 的「项目展示 → 首页展示仓库」编辑 `_data/showcase.yml` 的 `repos` 列表，增删 `owner/repo` 即可。

系列页：文章填写 `series` 后自动出现在 `/series/`，文章页也会显示系列入口。

封面图流程：`/upload/` 上传 → 复制 URL → 文章「封面图 URL」粘贴 → 保存。没有封面图的文章会继续使用分类渐变封面。

## 内容搬运

- 从其他平台搬文章：在 Pages CMS / Decap 新建文章后粘贴 Markdown 正文，图片用 `/upload/` 重新上传，避免外链失效。
- 批量搬运可把 Markdown 文件放进 `_posts/`，frontmatter 至少包含 `title`、`date`、`categories`，提交后自动构建。
