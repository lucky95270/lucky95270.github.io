// Cloudflare Pages Function: /api/public/auth/*（公开账号 API 规范入口）
import { handlePublicAuth } from '../../public-auth/_core.js';

export function onRequest(context) {
  return handlePublicAuth(context.request, context.env, context);
}
