# 部署指南（Docker / Compose / K8s / Helm）

目标：所有服务容器化，不在手机或宿主机安装 Java 等运行时；镜像构建在 GitHub Actions，运行在 Docker / NAS / VPS / Kubernetes；公网通过 Cloudflare 代理，媒体文件存 Cloudflare R2。

## 服务清单

| 服务 | 说明 | Dockerfile | Compose | K8s | Helm |
|---|---|---|---|---|---|
| Halo 2 | 博客服务端（用户端 + 管理端） | `deploy/halo/Dockerfile` | `deploy/halo/docker-compose.yml` | `deploy/halo/k8s/` | `deploy/halo/helm/blog/` |
| PostgreSQL | Halo 数据库 | 官方镜像 | 同上 | 同上 | 同上 |
| Cloudflared | Cloudflare Tunnel，公网入口 | 官方镜像 | 同上 | 同上 | 同上 |
| 静态站 | Jekyll 构建 + Nginx（备用/归档） | `deploy/static/Dockerfile` | `deploy/static/docker-compose.yml` | `deploy/static/k8s/` | `deploy/static/helm/blog/` |

## 方式一：Docker Compose（推荐 NAS / 单机）

```bash
cd deploy/halo
cp .env.example .env
# 填写 DB_PASSWORD / HALO_EXTERNAL_URL / 管理员 / CLOUDFLARE_TUNNEL_TOKEN
docker compose up -d --build
docker compose logs -f halo
```
访问 `https://<你的域名>/console` 初始化。

## 方式二：纯 Docker

```bash
docker build -t blog-halo -f deploy/halo/Dockerfile .
docker run -d --name halo --restart unless-stopped \
  -p 127.0.0.1:8090:8090 \
  -v halo-data:/root/.halo2 \
  -e SPRING_R2DBC_URL=r2dbc:pool:postgresql://<pg>:5432/halo \
  -e SPRING_R2DBC_USERNAME=halo -e SPRING_R2DBC_PASSWORD=*** \
  -e HALO_EXTERNAL_URL=https://blog.example.com \
  blog-halo
```

## 方式三：Kubernetes

```bash
cp deploy/halo/k8s/secret.example.yaml deploy/halo/k8s/secret.yaml
# 填入密码与 Tunnel Token
kubectl apply -k deploy/halo/k8s
kubectl -n blog get pods -w
```
镜像由 `.github/workflows/docker-publish.yml` 构建并推送到 GHCR。

## 方式四：Helm

```bash
helm upgrade --install blog deploy/halo/helm/blog -n blog --create-namespace \
  --set externalUrl=https://blog.example.com \
  --set postgres.password=*** \
  --set admin.password=*** \
  --set cloudflare.tunnelToken=***
```

## Cloudflare

- Tunnel：`deploy/cloudflare/README.md`（零公网 IP 暴露）
- R2 对象存储：`deploy/cloudflare/r2/README.md`
- Pages：`.github/workflows/cloudflare-pages.yml`

## GitHub

- 镜像构建：`.github/workflows/docker-publish.yml` → GHCR
- 静态站备份：GitHub Pages（现有）或 Cloudflare Pages

## 迁移

用 `halo/migrate/from-jekyll.mjs` 导出文章与项目，再在 Halo 后台导入；验证后切 DNS。
