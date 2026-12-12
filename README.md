# 微光集

一个用 Jekyll 手写主题、部署在 GitHub Pages 的中文个人博客：**关于 AI 交互范式、真实设备智能体与安全边界**。

线上地址：<https://lucky95270.github.io>

## 特性

- **文字优先**：正文最宽 720px、18px 字号、1.75 行高，标题用衬线、正文用系统无衬线。
- **自定义主题**：没有套用 minima，`assets/css/main.css` 与 `assets/js/main.js` 全部手写。
- **暗色模式**：CSS 变量 + `data-theme`，`localStorage` 记忆，`prefers-color-scheme` 兜底，head 内联脚本防闪烁。
- **搜索**：`/` 或 `Ctrl/⌘ + K` 打开浮层，构建时生成 `search.json`，前端按标题/标签/摘要过滤，支持方向键选择。
- **标签与目录**：`/tags/` 按标签分组；文章页从正文 h2/h3 提取目录，宽屏右侧 sticky、窄屏折叠。
- **SEO / 订阅**：`jekyll-seo-tag`（canonical、OG、JSON-LD）、`jekyll-sitemap`、`jekyll-feed`、`robots.txt`、`llms.txt`。
- **性能**：无外部字体、无第三方脚本、无追踪；只有一个 CSS 和一个 JS，可缓存。
- **细节**：顶部阅读进度、代码复制按钮、外链新窗口、`focus-visible`、`prefers-reduced-motion`、打印样式、移动端菜单。

## 本地运行

需要 Ruby 3.x：

```bash
bundle install
bundle exec jekyll serve
# 打开 http://127.0.0.1:4000
```

如果不想装 `github-pages` 全家桶，也可以直接用 Jekyll + 三个白名单插件：

```bash
gem install jekyll jekyll-feed jekyll-seo-tag jekyll-sitemap webrick
jekyll serve
```

## 部署

推送到 `main` 分支即可。`.github/workflows/pages.yml` 使用 GitHub 官方 Actions 构建并发布。

首次部署前，在仓库 **Settings → Pages → Build and deployment** 把 Source 设为 **GitHub Actions**。

## 目录结构

```
.
├── _config.yml               # 站点配置
├── Gemfile                   # 本地预览依赖（github-pages + webrick）
├── _layouts/
│   ├── default.html          # 全站骨架
│   ├── home.html             # 首页：hero + 最新文章 + 标签云 + 订阅
│   ├── post.html             # 文章页：元信息 + 目录 + 上下篇
│   └── page.html             # 静态页
├── _includes/
│   ├── head.html             # meta / SEO / feed / 防闪烁脚本
│   ├── header.html           # 站名、导航、主题切换、搜索、移动端菜单
│   ├── footer.html           # 版权与链接
│   ├── toc.html              # 由正文提取 h2/h3 生成目录
│   └── post-card.html        # 首页文章卡片
├── _posts/                   # 文章（Markdown）
├── assets/css/main.css       # 手写样式（亮/暗、响应式、打印）
├── assets/js/main.js         # 主题、进度、复制、搜索、目录高亮、回顶
├── about.md                  # /about/
├── tags.md                   # /tags/
├── index.md                  # 首页入口
├── 404.md                    # /404.html
├── search.json               # 搜索索引（构建时生成）
├── robots.txt
├── llms.txt                  # 给 AI 客户端的站点摘要
└── .github/workflows/pages.yml
```

## 写新文章

在 `_posts/` 新建 `YYYY-MM-DD-slug.md`：

```yaml
---
layout: post
title: 文章标题
date: 2026-12-12 14:40:00 +0800
tags: [ai, design]
description: 一句话摘要，会出现在卡片、搜索和 SEO 描述里。
toc: true
---
```

- 正文用 Markdown（kramdown + GFM），`##`/`###` 会自动进入目录。
- 标签同时用于首页标签云、`/tags/` 分组与搜索。
- 不需要手动改导航或索引，构建时会自动收录。

## 许可

文字内容采用 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh) 授权。
