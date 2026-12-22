/* 通用业务记录资源（权限、租户隔离与审计由后端统一施加）
   scope = platform 平台级表；tenant 租户级表（必须带 tenant_id）
   fields 用于后端最小校验与前端渲染。*/
export const RECORD_RESOURCES = {
  packs: {
    label: '增值服务与资源包', scope: 'platform', permView: 'platform.billing.view', permManage: 'platform.billing.manage', export: 'platform.billing.export',
    tableHint: '存储包、短信包、流量包、功能插件', fields: [
      { key: 'name', label: '名称', type: 'text', required: true }, { key: 'type', label: '类型', type: 'select', options: ['storage', 'sms', 'traffic', 'plugin'], required: true },
      { key: 'priceCents', label: '价格（分）', type: 'number' }, { key: 'quota', label: '资源额度', type: 'text' }, { key: 'description', label: '说明', type: 'textarea' }, { key: 'status', label: '状态', type: 'select', options: ['active', 'inactive'] }
    ]
  },
  orders: {
    label: '订单与财务（订单列表）', scope: 'platform', permView: 'platform.billing.view', permManage: 'platform.billing.manage', export: 'platform.billing.export',
    fields: [
      { key: 'name', label: '订单号/名称', type: 'text', required: true }, { key: 'tenantId', label: '租户ID', type: 'text' }, { key: 'tenantName', label: '租户名称', type: 'text' },
      { key: 'planId', label: '关联套餐ID', type: 'text' }, { key: 'type', label: '类型', type: 'select', options: ['recharge', 'renew', 'upgrade', 'pack'] }, { key: 'amountCents', label: '金额（分）', type: 'number' },
      { key: 'status', label: '状态', type: 'select', options: ['pending', 'paid', 'cancelled', 'refunded'] }, { key: 'remark', label: '备注', type: 'textarea' }
    ]
  },
  refunds: {
    label: '退款管理', scope: 'platform', permView: 'platform.billing.view', permManage: 'platform.billing.manage', export: 'platform.billing.export',
    fields: [
      { key: 'name', label: '退款单号/名称', type: 'text', required: true }, { key: 'orderId', label: '订单ID', type: 'text' }, { key: 'tenantId', label: '租户ID', type: 'text' },
      { key: 'amountCents', label: '金额（分）', type: 'number' }, { key: 'reason', label: '退款原因', type: 'textarea', required: true },
      { key: 'status', label: '状态', type: 'select', options: ['pending', 'approved', 'rejected', 'refunded'] }, { key: 'reviewReason', label: '处理说明', type: 'textarea' }
    ]
  },
  invoices: {
    label: '发票管理', scope: 'platform', permView: 'platform.billing.view', permManage: 'platform.billing.manage', export: 'platform.billing.export',
    fields: [
      { key: 'name', label: '发票申请/名称', type: 'text', required: true }, { key: 'tenantId', label: '租户ID', type: 'text' }, { key: 'orderId', label: '订单ID', type: 'text' },
      { key: 'title', label: '抬头', type: 'text' }, { key: 'taxNo', label: '税号', type: 'text' }, { key: 'amountCents', label: '金额（分）', type: 'number' },
      { key: 'status', label: '状态', type: 'select', options: ['pending', 'approved', 'issued', 'rejected'] }, { key: 'remark', label: '备注', type: 'textarea' }
    ]
  },
  coupons: {
    label: '优惠券管理', scope: 'platform', permView: 'platform.billing.view', permManage: 'platform.billing.manage', export: 'platform.billing.export',
    fields: [
      { key: 'name', label: '名称', type: 'text', required: true }, { key: 'code', label: '券码', type: 'text', required: true }, { key: 'type', label: '类型', type: 'select', options: ['amount', 'discount', 'exchange'] },
      { key: 'value', label: '面额/折扣', type: 'number' }, { key: 'minAmountCents', label: '门槛（分）', type: 'number' }, { key: 'total', label: '发行量', type: 'number' },
      { key: 'used', label: '已核销', type: 'number' }, { key: 'startsAt', label: '生效时间', type: 'datetime' }, { key: 'endsAt', label: '过期时间', type: 'datetime' },
      { key: 'status', label: '状态', type: 'select', options: ['active', 'inactive'] }
    ]
  },
  'trial-rules': {
    label: '试用与到期规则', scope: 'platform', permView: 'platform.billing.view', permManage: 'platform.billing.manage',
    fields: [
      { key: 'name', label: '规则名称', type: 'text', required: true }, { key: 'trialDays', label: '默认试用天数', type: 'number' }, { key: 'maxTrials', label: '同主体试用次数上限', type: 'number' },
      { key: 'remindDays', label: '到期提醒节点（天，逗号分隔）', type: 'text' }, { key: 'expireAction', label: '到期处置', type: 'select', options: ['free', 'suspend', 'delete_after_7d'] },
      { key: 'graceDays', label: '宽限期（天）', type: 'number' }, { key: 'graceFeatures', label: '宽限期保留功能', type: 'text' }, { key: 'status', label: '状态', type: 'select', options: ['active', 'inactive'] }
    ]
  },
  risk: {
    label: '内容风控（抽检池与违规处置）', scope: 'platform', permView: 'platform.risk.view', permManage: 'platform.risk.manage',
    fields: [
      { key: 'name', label: '内容标题/名称', type: 'text', required: true }, { key: 'tenantId', label: '租户ID', type: 'text' }, { key: 'contentType', label: '内容类型', type: 'select', options: ['article', 'comment', 'user'] },
      { key: 'author', label: '作者', type: 'text' }, { key: 'reason', label: '违规类型', type: 'text' }, { key: 'action', label: '处置', type: 'select', options: ['pending', 'takedown', 'publish_limit', 'warn', 'ignore'] },
      { key: 'note', label: '说明', type: 'textarea' }, { key: 'status', label: '状态', type: 'select', options: ['pending', 'processing', 'closed'] }
    ]
  },
  plugins: {
    label: '应用与插件市场', scope: 'platform', permView: 'platform.plugins.view', permManage: 'platform.plugins.manage',
    fields: [
      { key: 'name', label: '名称', type: 'text', required: true }, { key: 'type', label: '类型', type: 'select', options: ['plugin', 'theme', 'integration'] }, { key: 'description', label: '说明', type: 'textarea' },
      { key: 'plans', label: '授权套餐（逗号分隔）', type: 'text' }, { key: 'priceCents', label: '价格（分）', type: 'number' }, { key: 'status', label: '状态', type: 'select', options: ['active', 'inactive'] }
    ]
  },
  'ops-tasks': {
    label: '运维监控与任务调度', scope: 'platform', permView: 'platform.ops.view', permManage: 'platform.ops.manage',
    fields: [
      { key: 'name', label: '任务/告警名称', type: 'text', required: true }, { key: 'kind', label: '类型', type: 'select', options: ['task', 'alert', 'metric'] }, { key: 'schedule', label: '调度表达式/周期', type: 'text' },
      { key: 'lastRun', label: '最近执行', type: 'text' }, { key: 'result', label: '结果', type: 'text' }, { key: 'note', label: '说明', type: 'textarea' }, { key: 'status', label: '状态', type: 'select', options: ['active', 'failed', 'pending', 'closed'] }
    ]
  },

  /* -------- tenant resources -------- */
  articles: {
    label: '文章管理（状态机）', scope: 'tenant', permView: 'tenant.articles.view', permManage: 'tenant.articles.create', permEdit: 'tenant.articles.edit',
    fields: [
      { key: 'title', label: '标题', type: 'text', required: true }, { key: 'author', label: '作者', type: 'text' }, { key: 'category', label: '分类', type: 'text' }, { key: 'tags', label: '标签（逗号分隔）', type: 'text' },
      { key: 'summary', label: '摘要', type: 'textarea' }, { key: 'body', label: '正文（后台记录）', type: 'textarea' }, { key: 'sourcePath', label: '关联 Studio 文章路径（可选）', type: 'text' },
      { key: 'publishedAt', label: '发布时间', type: 'datetime' }, { key: 'scheduledAt', label: '定时发布时间', type: 'datetime' },
      { key: 'status', label: '状态', type: 'select', options: ['draft', 'pending_review', 'published', 'offline', 'trash'], required: true }
    ]
  },
  categories: {
    label: '分类管理', scope: 'tenant', permView: 'tenant.categories.view', permManage: 'tenant.categories.manage',
    fields: [
      { key: 'name', label: '分类名称', type: 'text', required: true }, { key: 'parentId', label: '父分类ID', type: 'text' }, { key: 'sortOrder', label: '排序', type: 'number' },
      { key: 'description', label: '说明', type: 'textarea' }, { key: 'status', label: '状态', type: 'select', options: ['active', 'inactive'] }
    ]
  },
  'content-tags': {
    label: '标签管理', scope: 'tenant', permView: 'tenant.tags.view', permManage: 'tenant.tags.manage',
    fields: [
      { key: 'name', label: '标签名称', type: 'text', required: true }, { key: 'mergedInto', label: '合并到标签', type: 'text' }, { key: 'description', label: '说明', type: 'textarea' }, { key: 'status', label: '状态', type: 'select', options: ['active', 'disabled'] }
    ]
  },
  series: {
    label: '专栏与专题', scope: 'tenant', permView: 'tenant.series.view', permManage: 'tenant.series.manage',
    fields: [
      { key: 'name', label: '名称', type: 'text', required: true }, { key: 'type', label: '类型', type: 'select', options: ['series', 'column', 'topic'] }, { key: 'description', label: '介绍', type: 'textarea' },
      { key: 'articleIds', label: '收录文章ID（逗号分隔）', type: 'text' }, { key: 'priceCents', label: '付费价格（分，0=免费）', type: 'number' }, { key: 'sortOrder', label: '排序', type: 'number' }, { key: 'status', label: '状态', type: 'select', options: ['active', 'inactive', 'pending'] }
    ]
  },
  comments: {
    label: '评论管理', scope: 'tenant', permView: 'tenant.comments.view', permManage: 'tenant.comments.moderate',
    fields: [
      { key: 'name', label: '评论内容摘要', type: 'text', required: true }, { key: 'articleId', label: '文章ID', type: 'text' }, { key: 'author', label: '评论者', type: 'text' }, { key: 'content', label: '内容', type: 'textarea' },
      { key: 'reports', label: '举报次数', type: 'number' }, { key: 'status', label: '状态', type: 'select', options: ['pending', 'approved', 'hidden', 'spam'] }, { key: 'pinned', label: '置顶', type: 'select', options: ['0', '1'] }
    ]
  },
  reports: {
    label: '举报处理中心', scope: 'tenant', permView: 'tenant.reports.view', permManage: 'tenant.reports.manage',
    fields: [
      { key: 'name', label: '举报标题', type: 'text', required: true }, { key: 'targetType', label: '被举报类型', type: 'select', options: ['article', 'comment', 'user'] }, { key: 'targetId', label: '被举报对象ID', type: 'text' },
      { key: 'reporter', label: '举报人', type: 'text' }, { key: 'reason', label: '举报原因', type: 'textarea', required: true }, { key: 'evidence', label: '证据', type: 'textarea' },
      { key: 'action', label: '处理', type: 'select', options: ['ignore', 'hide', 'warn', 'mute', 'ban'] }, { key: 'result', label: '处理结果', type: 'textarea' }, { key: 'status', label: '状态', type: 'select', options: ['pending', 'resolved', 'ignored'] }
    ]
  },
  messages: {
    label: '私信与站内信', scope: 'tenant', permView: 'tenant.messages.view', permManage: 'tenant.messages.send',
    fields: [
      { key: 'name', label: '标题', type: 'text', required: true }, { key: 'target', label: '发送对象', type: 'select', options: ['all', 'tag', 'group', 'user'] }, { key: 'targetIds', label: '对象标签/用户', type: 'text' },
      { key: 'content', label: '正文', type: 'textarea', required: true }, { key: 'scheduledAt', label: '定时发送', type: 'datetime' }, { key: 'status', label: '状态', type: 'select', options: ['draft', 'scheduled', 'sent'] }
    ]
  },
  subscription: {
    label: '订阅与账单', scope: 'tenant', permView: 'tenant.subscription.view', permManage: 'tenant.subscription.manage',
    fields: [
      { key: 'name', label: '账单/订阅名称', type: 'text', required: true }, { key: 'type', label: '类型', type: 'select', options: ['renew', 'upgrade', 'cancel', 'bill', 'pack'] },
      { key: 'planId', label: '套餐', type: 'text' }, { key: 'amountCents', label: '金额（分）', type: 'number' }, { key: 'months', label: '时长（月）', type: 'number' },
      { key: 'status', label: '状态', type: 'select', options: ['pending', 'paid', 'failed', 'cancelled', 'active'] }, { key: 'remark', label: '备注', type: 'textarea' }
    ]
  },
  membership: {
    label: '会员体系', scope: 'tenant', permView: 'tenant.membership.view', permManage: 'tenant.membership.manage',
    fields: [
      { key: 'name', label: '会员等级', type: 'text', required: true }, { key: 'priceMonthCents', label: '月价（分）', type: 'number' }, { key: 'priceQuarterCents', label: '季价（分）', type: 'number' }, { key: 'priceYearCents', label: '年价（分）', type: 'number' },
      { key: 'benefits', label: '权益', type: 'textarea' }, { key: 'status', label: '状态', type: 'select', options: ['active', 'inactive'] }
    ]
  },
  monetization: {
    label: '内容变现配置', scope: 'tenant', permView: 'tenant.monetization.view', permManage: 'tenant.monetization.manage',
    fields: [
      { key: 'name', label: '配置名称', type: 'text', required: true }, { key: 'kind', label: '类型', type: 'select', options: ['paid_article', 'paid_column', 'tip', 'ad'] }, { key: 'enabled', label: '开关', type: 'select', options: ['1', '0'] },
      { key: 'trialRatio', label: '试读比例（%）', type: 'number' }, { key: 'price', label: '定价/金额档位', type: 'text' }, { key: 'shareRatio', label: '分成比例', type: 'text' }, { key: 'config', label: '配置详情', type: 'textarea' }
    ]
  },
  settlements: {
    label: '创作者结算', scope: 'tenant', permView: 'tenant.settlements.view', permManage: 'tenant.settlements.manage',
    fields: [
      { key: 'name', label: '结算/提现单号', type: 'text', required: true }, { key: 'creator', label: '创作者', type: 'text' }, { key: 'amountCents', label: '金额（分）', type: 'number' }, { key: 'kind', label: '类型', type: 'select', options: ['tip', 'paid_content', 'withdraw', 'adjust'] },
      { key: 'rule', label: '分成规则', type: 'text' }, { key: 'tax', label: '税务信息', type: 'text' }, { key: 'status', label: '状态', type: 'select', options: ['pending', 'approved', 'paid', 'rejected'] }, { key: 'remark', label: '备注', type: 'textarea' }
    ]
  },
  backups: {
    label: '数据备份与恢复', scope: 'tenant', permView: 'tenant.backups.view', permManage: 'tenant.backups.manage',
    fields: [
      { key: 'name', label: '备份名称', type: 'text', required: true }, { key: 'kind', label: '方式', type: 'select', options: ['manual', 'daily', 'weekly'] }, { key: 'schedule', label: '自动策略', type: 'text' },
      { key: 'status', label: '状态', type: 'select', options: ['completed', 'running', 'failed', 'pending'] }, { key: 'note', label: '说明', type: 'textarea' }
    ]
  }
};

export function resourceConfig(name) { return RECORD_RESOURCES[String(name || '')] || null; }
export function validateRecordFields(cfg, body) {
  const out = {}; const missing = [];
  for (const f of cfg.fields || []) {
    let v = body[f.key];
    if (v !== undefined && v !== null && typeof v === 'object') { const err = new Error('invalid_value'); err.code = 'invalid_value'; err.fields = [f.key]; throw err; }
    if (f.type === 'number' || f.type === 'datetime') {
      v = v === '' || v === undefined || v === null ? '' : String(v).trim();
      if (f.type === 'number' && v !== '') { const n = Number(v); if (!Number.isFinite(n)) { const err = new Error('invalid_number'); err.code = 'invalid_number'; err.fields = [f.key]; throw err; } }
      if (f.type === 'datetime' && v !== '') {
        const numericTs = /^\d{10,16}$/.test(v);
        const dt = new Date(v);
        if (!numericTs && (!/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?$/.test(v) || Number.isNaN(dt.getTime()))) { const err = new Error('invalid_datetime'); err.code = 'invalid_datetime'; err.fields = [f.key]; throw err; }
      }
    }
    else if (f.type === 'textarea' || f.type === 'text' || f.type === 'select') v = v == null ? '' : String(v).slice(0, 20000);
    else v = v == null ? '' : String(v);
    if (f.type === 'select' && Array.isArray(f.options) && String(v).trim() !== '' && !f.options.map(String).includes(String(v))) { const err = new Error('invalid_option'); err.code = 'invalid_option'; err.fields = [f.key]; throw err; }
    if (f.required && f.key !== 'status' && String(v).trim() === '') missing.push(f.key);
    out[f.key] = v;
  }
  if (missing.length) { const e = new Error('missing_fields'); e.fields = missing; throw e; }
  return out;
}
