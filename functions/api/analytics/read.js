// Cloudflare Pages Function: POST /api/analytics/read
// 阅读心跳：按 sessionId 幂等 upsert 最大累计秒数；返回该路径平均阅读时长与站点快照。
import { handleRead } from './_shared.js';

export function onRequest(context) {
  return handleRead(context.request, context.env);
}
