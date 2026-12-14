// Cloudflare Pages Function: GET /api/analytics/overview
// 站点统计 + 所有文章总浏览量 map（带 ETag / Cache-Control）。
import { handleOverview } from './_shared.js';

export function onRequest(context) {
  return handleOverview(context.request, context.env);
}
