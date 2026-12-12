# 硅上微光 · 个人博客

> AI 智能体、一句话接口与安全自动化的个人笔记。

- 站点：<https://lucky95270.github.io>
- 主题：Jekyll 自定义主题，5 套配色（极光 / 午夜 / 日落 / 森林 / 极简）
- 语言：界面自动识别浏览器语言，支持 中文、English、Русский、Tiếng Việt、Español、Português、Français、Deutsch、日本語、한국어
- 功能：多级菜单、分类/标签/归档、全文搜索（/）、阅读进度、自动目录、代码复制、文章统计、在线文章管理（仅站主，隐藏入口）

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

文章页记录：创建时间、今日访问、总访问、最近访问、阅读时长（基于 abacus 计数服务与本机存储）。
「在线人数」需要实时后端（如 Firebase / Supabase）才能准确统计，本站为纯静态托管，暂未伪造该数据。

## 本地预览

```bash
bundle install
bundle exec jekyll serve
```

## 部署

服务已全部容器化，支持 Docker、Docker Compose、Kubernetes、Helm 四种方式；镜像由 GitHub Actions 构建到 GHCR，公网通过 Cloudflare Tunnel/代理，附件与图片存 Cloudflare R2。

- 部署总览：`deploy/README.md`
- Halo 服务端：`deploy/halo/`
- 静态站备用：`deploy/static/`
- Cloudflare（Tunnel / R2 / Pages）：`deploy/cloudflare/`
- 内容迁移：`halo/migrate/from-jekyll.mjs`
