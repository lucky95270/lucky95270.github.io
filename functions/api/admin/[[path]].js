// Cloudflare Pages Function: /api/admin/*（多租户后台权限/用户/租户/菜单/审计）
import { handleAdmin } from './_core.js';

export function onRequest(context) {
  return handleAdmin(context.request, context.env);
}
