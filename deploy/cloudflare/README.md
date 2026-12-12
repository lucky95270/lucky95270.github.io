# Cloudflare 接入：Tunnel + R2 + Pages

## 架构

```
浏览器 → Cloudflare (DNS/Proxy/WAF)
        ├─ Cloudflare Tunnel → Halo (8090) + PostgreSQL   # 动态博客
        └─ Cloudflare Pages → 静态站（Jekyll 构建产物）     # 备用/归档
附件/图片 → Cloudflare R2（S3 兼容） ← Halo 插件
```

## 1. Cloudflare Tunnel（公网访问 Halo）
1. Zero Trust → Networks → Tunnels → Create tunnel；
2. 复制 Tunnel Token 到 `deploy/halo/.env` 的 `CLOUDFLARE_TUNNEL_TOKEN`；
3. Public Hostname：`blog.example.com` → `http://halo:8090`（Compose）或 `http://<release>-halo-blog:8090`（K8s）；
4. Docker Compose 已包含 `cloudflared` 服务，启动即自动连接。

## 2. R2 存储
见 `deploy/cloudflare/r2/README.md`。

## 3. Cloudflare Pages（静态站可选）
GitHub Actions 工作流 `.github/workflows/cloudflare-pages.yml` 会构建 Jekyll 并上传到 Pages；
需要在仓库 Secrets 配置：
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_PROJECT_NAME`（如 `lucky95270-blog`）

## 4. 缓存与安全建议
- 全站开启 Cloudflare Proxy（小云朵）；
- 缓存规则：静态资源 `Cache Everything` + Edge TTL 1 天；`/console`、`/apis` 绕过缓存；
- WAF：开启托管规则；限速 `/login`；
- 图片走 R2 自定义域名，开启 Cloudflare Cache。
