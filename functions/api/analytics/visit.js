// Cloudflare Pages Function: POST /api/analytics/visit
// 记录一次页面访问（站点 + 文章）；返回访问后的快照。
import { handleVisit } from './_shared.js';

export function onRequest(context) {
  return handleVisit(context.request, context.env);
}
