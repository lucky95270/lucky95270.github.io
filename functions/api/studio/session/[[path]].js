// Cloudflare Pages Function: /api/studio/session/*（Studio GitHub 服务端 Cookie 会话）
import { handleStudioSession } from '../_core.js';

export function onRequest(context) {
  return handleStudioSession(context.request, context.env);
}
