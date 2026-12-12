# R2 图片直传（/upload/）

站点根目录的 `/upload/` 是私有上传页：输入上传令牌后选图，图片写入 Cloudflare R2 桶 `lucky95270-blog`，返回可粘贴到文章里的公开 URL。

## 组成

| 组件 | 位置 | 说明 |
|---|---|---|
| 上传 Worker | `workers/media-upload/` | `POST /upload`，Bearer 令牌校验、仅图片、≤10MB |
| 上传页 | `upload.html`（URL `/upload/`） | 令牌存本机 localStorage，复制 URL/Markdown |
| R2 桶 | `lucky95270-blog` | 公开开发地址 `https://pub-05868bbe89094e0a9e84d296855153bf.r2.dev` |
| Worker 地址 | `https://blog-media-upload.gmyyds2022.workers.dev` | `GET /health` 自检 |

## 使用

1. 打开 `https://lucky95270.github.io/upload/` 或 `https://lucky95270-blog.pages.dev/upload/`。
2. 粘贴上传令牌，点「保存令牌」（只存当前浏览器）。
3. 选图 → 上传 → 复制 Markdown，粘贴到 Pages CMS / 文章编辑器。
4. 上传成功返回形如 `https://pub-....r2.dev/blog/2026-12-12/xxxxxxxx-name.png` 的 URL。

## 令牌管理

- 令牌文件：`~/.dsh/blog-media/upload-token`（600 权限，不进仓库）。
- Worker secret：`UPLOAD_TOKEN`，写入命令：
  ```bash
  cd /root/workspace/blog
  cat /root/.dsh/blog-media/upload-token | npx wrangler secret put UPLOAD_TOKEN --config workers/media-upload/wrangler.toml
  ```
- 轮换：重新生成令牌 → 更新 secret → 在 `/upload/` 重新保存。
- 如果令牌泄露：立即轮换，旧令牌随之失效。

## 部署与测试

```bash
cd /root/workspace/blog
npx wrangler deploy --config workers/media-upload/wrangler.toml
```

测试注意：Cloudflare 对 Python 默认 UA 的 POST 会返回 403（error 1010，浏览器完整性校验），**请用浏览器**打开 `/upload/` 测试，或用带浏览器 UA 的请求。

常见错误：

| 状态 | 含义 | 处理 |
|---|---|---|
| 401 | 令牌错误/缺失 | 在页面重新保存令牌 |
| 403 error 1010 | 被 Cloudflare 拦截（非浏览器 UA） | 换浏览器访问 |
| 413 | 超过 10MB | 压缩图片 |
| 415 | 非图片 | 换图片文件 |

## 删除图片

到 Cloudflare 控制台 → R2 → `lucky95270-blog` → 对应 `blog/日期/文件名` 删除。
