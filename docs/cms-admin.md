# 管理后台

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
