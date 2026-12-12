# Halo 2 部署（本博客的服务端重构）

## 服务器要求
- 2C2G 以上，Docker + Docker Compose
- 域名解析到服务器，反向代理 443 → 8090（Caddy/Nginx 均可）

## 启动
```bash
cd halo
cp .env.example .env
# 编辑 .env：数据库密码、域名、管理员账号
docker compose up -d
docker compose logs -f halo
```
打开 `https://<域名>/console` 初始化站点。

## 迁移现有内容
```bash
node halo/migrate/from-jekyll.mjs
```
会在 `halo/migrate/out/` 生成：
- `posts/*.md`：每篇文章（保留 frontmatter）
- `projects.json`：精选项目

在 Halo 后台「文章 → 导入」逐个导入，或按 Halo 2 的导入格式二次转换。

## 主题与定制
1. 后台「主题 → 应用市场」安装：`theme-earth` / `halo-theme-anatole` / `halo-theme-butterfly`
2. 后台「外观 → 自定义」注入 `halo/theme/custom.css`
3. 需要独立主题时，在 `halo/theme/` 下开发或覆盖模板

## 切换
验证通过后，将域名解析切到服务器；GitHub Pages 仓库保留为静态备份。
