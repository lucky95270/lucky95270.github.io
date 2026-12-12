# 开源博客系统调研与选型（2026-12）

参考站点：
- https://blognas.hwb0307.com/lyb （Halo）
- https://m.cuiliangblog.cn/
- https://www.oiox.cn/ （Hexo）

要求：用户端 + 管理端（文章编辑、用户/权限管理）、社区活跃、可长期维护、适合中文个人博客。

## Top 5 候选（GitHub 数据，2026-12-12）

| 项目 | Star | Fork | 语言 | 近 90 天提交 | 定位 | 管理端 | 结论 |
|---|---:|---:|---|---:|---|---|---|
| TryGhost/Ghost | 56.0k | 12.1k | TypeScript | 100+ | 现代出版/会员订阅 | 有 | 强，但偏 Newsletter 商业产品 |
| halo-dev/halo | 40.6k | 10.3k | Java | 100+ | 建站工具（博客/知识库/官网） | 有，中文生态最好 | **选用** |
| WordPress/WordPress | 21.6k | 13.0k | PHP | 100+ | 通用 CMS | 有 | 生态最大但重，PHP 运维成本高 |
| typecho/typecho | 12.5k | 2.1k | PHP | 50 | 轻量博客 | 有 | 轻量但生态与更新节奏一般 |
| Mereithhh/vanblog | 3.6k | 0.5k | TypeScript | 5 | 自带管理台/统计 | 有 | 功能贴近但社区太小 |

## 选型：Halo 2.x

理由：
1. 参考站 blognas 本身就是 Halo，风格最接近；
2. 中文社区最活跃，主题/插件市场成熟，管理端完整（文章、页面、分类、标签、评论、用户、角色、附件、主题、插件、系统设置）；
3. 技术栈 Java + PostgreSQL，长期维护，2.x 持续发版；
4. 前端主题可深度定制，能实现侧边栏、目录、代码高亮、评论、搜索、暗色模式等；
5. 有 Docker 部署方案，适合 NAS / VPS。

## 现状与约束

- 当前 lucky95270.github.io 是 GitHub Pages 纯静态（Jekyll），**无法运行 Halo 这类服务端 CMS**；
- 已在本机验证 Halo 2.27.4 可运行（Java 21 + H2），管理端 `/console` 正常；
- 要让 Halo 成为正式博客，需要一个可公网访问的服务器/NAS 与域名（Docker Compose 已放在 `halo/`）。

## 迁移方案

1. 在服务器部署 `halo/docker-compose.yml`（Halo + PostgreSQL）；
2. 首次打开 `https://<域名>/console` 完成管理员初始化；
3. 运行 `halo/migrate/from-jekyll.mjs` 把 `_posts`、`_data/projects.json` 导出为 Halo 可用的 Markdown/JSON；
4. 在 Halo 后台安装主题（推荐中文主题市场的 halo-theme-anatole / halo-theme-butterfly / theme-earth），再注入 `halo/theme/custom.css` 做深度定制；
5. 全量校验后切换域名解析，GitHub Pages 保留为静态备份/跳转。
