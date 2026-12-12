# Cloudflare R2 对象存储（图片/附件）

> 已创建（2026-12-12）：桶 `lucky95270-blog`，亚太区域，公开开发 URL 已启用。
> 生产建议绑定自定义域名（如 `media.lucky95270.com`）后再写入 Halo 插件配置。


用于 Halo 的附件与图片，替代本地磁盘，配合 Cloudflare 代理访问。

## 1. 创建 R2 桶
Cloudflare Dashboard → R2 → Create bucket：`lucky95270-blog`。

## 2. 公开访问
- 绑定自定义域名（推荐）：R2 → 桶 → Settings → Public access → Custom domain，例如 `media.lucky95270.com`；
- 或使用 `pub-<hash>.r2.dev` 开发地址（仅测试用）。

## 3. 创建 API Token
R2 → Manage R2 API Tokens → Create token：
- Permissions: Object Read & Write
- Bucket: `lucky95270-blog`
记录 Access Key ID / Secret Access Key / Account ID。

## 4. Halo 附件存储
Halo 后台 → 应用市场安装 S3 兼容存储插件（如 `halo-plugin-s3`），配置：
- Endpoint: `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`
- Bucket: `lucky95270-blog`
- Region: `auto`
- Access Key / Secret
- 公开访问前缀：`https://media.lucky95270.com`
- Path-style: 关闭（R2 使用虚拟主机风格需要自定义域名）

## 5. CORS（浏览器直传时需要）
```json
[
  {
    "AllowedOrigins": ["https://blog.example.com"],
    "AllowedMethods": ["GET", "PUT", "POST", "HEAD"],
    "AllowedHeaders": ["*"],
    "MaxAgeSeconds": 3600
  }
]
```
用 `wrangler r2 bucket cors put lucky95270-blog --file cors.json` 应用。
