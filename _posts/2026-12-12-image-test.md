---
title: 图片贴图测试
date: 2026-12-12 22:23:00 +0800
categories:
  - design
tags:
  - 测试
description: 验证 R2 直传的图片能否正常贴在文章里
cover: design
home: false
---

这是一篇用于验证「贴图」流程的测试文章：图片先通过 `/upload/` 直传 Cloudflare R2，再把公开链接写进 Markdown。

![硅上微光图片直传测试](https://pub-05868bbe89094e0a9e84d296855153bf.r2.dev/blog/2026-12-12/8c4250ff-silicon-glow-test.png)

如果上面这张图能正常显示，说明整条链路已经打通：

- `/upload/` 用令牌上传图片到 R2；
- 文章里粘贴 Markdown 图片链接；
- 保存后 GitHub Pages 与 Cloudflare Pages 自动构建发布。
