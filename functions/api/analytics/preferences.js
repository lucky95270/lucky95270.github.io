// Cloudflare Pages Function: /api/analytics/preferences
// GET 读取当前访客的服务端配置；POST 合并保存白名单配置（不写浏览器 localStorage）。
import { handlePreferences } from './_shared.js';

export function onRequest(context) {
  return handlePreferences(context.request, context.env);
}
