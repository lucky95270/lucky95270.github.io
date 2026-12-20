// Cloudflare Pages Function: /api/public-auth/*（公开账号 API 兼容入口）
import { handlePublicAuth } from './_core.js';

export function onRequest(context) {
  return handlePublicAuth(context.request, context.env, context);
}
