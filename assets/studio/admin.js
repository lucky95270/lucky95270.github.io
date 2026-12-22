/* Studio · 多租户平台管理扩展
   直接嵌入 Studio 的 #pagePane 内，使用 Studio 的导航、主题与弹层；
   权限仍由 /api/admin/* 服务端强制校验。后台管理会话令牌（非 GitHub Token）只放在 sessionStorage。 */
(function () {
  'use strict';
  var API_BASE = location.hostname === 'lucky95270.github.io' ? 'https://lucky95270-blog.pages.dev' : '';
  var TOKEN_KEY = 'studio_admin_token';
  var PLATFORM_TOKEN_KEY = 'studio_admin_platform_token';
  var SUPPORT_KEY = 'studio_admin_support';
  var token = '';
  try { token = sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e) {}
  var state = { me: null, resources: {}, route: '', query: new URLSearchParams(), support: null, adminOnly: false };
  var renderSeq = 0;
  var sessionPromise = null;
  var ctx = { navigate: null, onMeChange: null, root: null, contentRoot: null, onAdminLogin: null };

  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };
  async function fetchWithTimeout(url, opts, ms) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, ms || 25000);
    try {
      return await fetch(url, Object.assign({}, opts || {}, { signal: controller.signal }));
    } catch (e) {
      if (e && e.name === 'AbortError') throw Object.assign(new Error('request_timeout'), { code: 'request_timeout' });
      throw e;
    } finally { clearTimeout(timer); }
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function fmtTime(ms) { if (!ms) return '—'; var d = new Date(Number(ms)); if (isNaN(d.getTime())) return String(ms); function p(n) { return n < 10 ? '0' + n : '' + n; } return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }
  function toLocalInput(ms) { if (!ms) return ''; var d = new Date(Number(ms)); if (isNaN(d.getTime())) return ''; function p(n) { return n < 10 ? '0' + n : '' + n; } return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()); }
  function fromLocalInput(v) { if (!v) return ''; var d = new Date(v); return isNaN(d.getTime()) ? '' : String(d.getTime()); }
  function badge(s) {
    var t = String(s || '');
    var labels = { active: '启用', inactive: '停用', disabled: '已停用', trial: '试用中', expired: '已过期', suspended: '已停用', trashed: '回收站', destroyed: '已销毁', pending: '待处理', pending_review: '待审核', draft: '草稿', published: '已发布', scheduled: '定时发布', offline: '已下线', archived: '已归档', approved: '已通过', rejected: '已驳回', paid: '已支付', unpaid: '未支付', failed: '失败', running: '运行中', completed: '已完成', processing: '处理中', cancelled: '已取消', canceled: '已取消', revoked: '已撤销', sent: '已发送', read: '已读', unread: '未读', banned: '已封禁', deleted: '已删除' };
    var cls = t === 'active' || t === 'paid' || t === 'published' || t === 'approved' || t === 'completed' || t === 'sent' || t === 'read' ? 'ok' : (t === 'trial' || t === 'pending' || t === 'pending_review' || t === 'draft' || t === 'scheduled' || t === 'processing' || t === 'running' || t === 'expired' || t === 'offline' || t === 'archived' || t === 'unread' ? 'warn' : (t === 'suspended' || t === 'banned' || t === 'disabled' || t === 'trashed' || t === 'failed' || t === 'rejected' || t === 'error' || t === 'destroyed' || t === 'cancelled' || t === 'canceled' || t === 'revoked' || t === 'deleted' ? 'danger' : ''));
    return '<span class="a-badge ' + cls + '">' + esc(labels[t] || t || '—') + '</span>';
  }
  function actionLabel(action) {
    var a = String(action || '');
    var map = { 'auth.login': '登录', 'auth.logout': '退出登录', 'auth.change_password': '修改密码', 'auth.password_reset': '重置密码', 'auth.accept_invite': '接受邀请', 'tenant.create': '创建租户', 'tenant.edit': '编辑租户', 'tenant.export': '导出租户', 'tenant.restore': '恢复租户', 'tenant.trash': '移入回收站', 'tenant.destroy': '销毁租户', 'tenant.reset_admin_password': '重置租户管理员密码', 'tenant.support_enter': '进入支持模式', 'tenant.menus.update': '更新租户菜单', 'plan.create': '创建套餐', 'plan.edit': '编辑套餐', 'plan.delete': '删除套餐', 'platform_admin.create': '创建平台管理员', 'platform_admin.edit': '编辑平台管理员', 'platform_admin.delete': '删除平台管理员', 'platform_admin.toggle': '切换管理员状态', 'platform_admin.reset_password': '重置管理员密码', 'platform_admin.force_logout': '强制管理员下线', 'role.create': '创建角色', 'role.edit': '编辑角色', 'role.delete': '删除角色', 'role.permissions': '配置角色权限', 'role.toggle': '切换角色状态', 'menu.edit': '编辑菜单', 'announcement.create': '创建公告', 'announcement.edit': '编辑公告', 'announcement.publish': '发布公告', 'announcement.delete': '删除公告', 'user.create': '创建用户', 'user.edit': '编辑用户', 'user.delete': '删除用户', 'user.export': '导出用户', 'user.invite': '邀请用户', 'user.invite.revoke': '撤销邀请', 'user.mute': '禁言用户', 'user.unmute': '解除禁言', 'user.reset_password': '重置用户密码', 'tag.create': '创建标签', 'tag.edit': '编辑标签', 'tag.delete': '删除标签', 'level.create': '创建等级', 'level.edit': '编辑等级', 'level.delete': '删除等级', 'blacklist.create': '新增黑名单', 'blacklist.delete': '删除黑名单', 'realname.submit': '提交实名申请', 'appeal.submit': '提交申诉', 'temp_grant.create': '创建临时授权', 'temp_grant.revoke': '撤销临时授权', 'support_grant.create': '创建支持授权', 'support_grant.revoke': '撤销支持授权', 'audit.export': '导出审计日志', 'record.export': '导出记录', 'article.delete': '彻底删除文章', 'stats.export': '导出统计报表', 'twin.workspace.save': '保存数据孪生工作区', 'twin.workspace.operate': '数据孪生联动操作', 'user.batch.disable': '批量停用用户', 'user.batch.enable': '批量启用用户', 'user.batch.mute': '批量禁言用户', 'user.batch.assign_role': '批量分配角色', 'user.batch.tag': '批量打标签', 'role.members.add': '添加角色成员', 'role.members.remove': '移除角色成员', 'auth.public_login': '公开账号登录', 'auth.public_register': '公开账号注册', 'auth.public_forgot_password': '公开账号找回密码', 'auth.public_reset_password': '公开账号重置密码', 'auth.public_change_password': '公开账号修改密码', 'auth.accept_invite': '接受邀请', 'auth.password_reset': '重置密码', 'user.invite.revoke': '撤销邀请' };
    if (map[a]) return map[a];
    var tails = { add: '添加', remove: '移除', disable: '停用', enable: '启用', mute: '禁言', unmute: '解除禁言', assign_role: '分配角色', tag: '追加标签', ban: '封禁', unban: '解封', archive: '归档', submit: '提交审核', approve: '通过', reject: '驳回', restore: '恢复', 'delete': '彻底删除', pin: '置顶', recommend: '推荐', offline: '下线', trash: '移入回收站', schedule: '定时发布', cancel: '取消', resume: '恢复', save: '保存', toggle: '切换状态', update: '更新', publish: '发布', create: '创建', edit: '编辑', approve_invite: '接受邀请', site: '站点设置', security: '登录与安全', seo: '内容与 SEO', content: '内容设置', integrations: '第三方服务', service: '服务设置' };
    var resources = { articles: '文章', categories: '分类', 'content-tags': '内容标签', series: '专栏与专题', comments: '评论', reports: '举报', messages: '站内信', subscription: '订阅', membership: '会员体系', monetization: '内容变现', settlements: '创作者结算', backups: '备份', packs: '资源包', orders: '订单', refunds: '退款', invoices: '发票', coupons: '优惠券', 'trial-rules': '试用与到期规则', risk: '风控', plugins: '插件', 'ops-tasks': '运维任务' };
    function tailLabel(t) { return tails[t] || t; }
    var prefixes = [['article.batch.', '批量文章：'], ['article.', '文章：'], ['record.create.', '创建记录：'], ['record.edit.', '编辑记录：'], ['record.delete.', '删除记录：'], ['user.batch.', '批量用户：'], ['role.members.', '角色成员：'], ['settings.update.', '更新设置：'], ['subscription.', '订阅：'], ['plan.', '套餐：'], ['tenant.', '租户：'], ['user.', '用户：'], ['role.', '角色：'], ['tag.', '标签：'], ['level.', '等级：'], ['realname.', '实名：'], ['appeal.', '申诉：']];
    for (var i = 0; i < prefixes.length; i++) {
      if (a.indexOf(prefixes[i][0]) === 0) {
        var rest = a.slice(prefixes[i][0].length);
        if (prefixes[i][0].indexOf('record.') === 0) return prefixes[i][1] + (resources[rest] || rest);
        if (prefixes[i][0] === 'article.' || prefixes[i][0] === 'article.batch.' || prefixes[i][0] === 'subscription.') return prefixes[i][1] + tailLabel(rest);
        return prefixes[i][1] + tailLabel(rest);
      }
    }
    return a || '—';
  }
  function jsonText(v) { return esc(typeof v === 'string' ? v : JSON.stringify(v, null, 2)); }
  var toastTimer = 0;
  function toast(msg, kind) {
    var el = toastEl(); el.textContent = msg; el.className = 'a-toast show' + (kind === 'fail' ? ' fail' : '');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.className = 'a-toast'; }, 3200);
  }
  function errMsg(e) {
    var code = e && e.code ? e.code : (e && e.message ? e.message : String(e));
    var map = {
      unauthorized: '登录已失效，请重新登录', forbidden_origin: '来源不被允许', permission_denied: '没有该操作权限', tenant_required: '当前不是租户上下文',
      reason_required: '请填写操作原因', invalid_credentials: '邮箱或密码错误', account_disabled: '账号已停用', account_banned: '账号已被封禁',
      tenant_suspended: '租户已停用', tenant_unavailable: '租户不可用', tenant_expired: '租户已到期，请联系平台管理员续费', email_exists: '邮箱已存在', emails_required: '请提供至少一个邀请邮箱', role_has_members: '该角色仍有成员，请先迁移成员',
      invalid_quotas: '配额格式无效，必须为键值对象且值为非负数字', quotas_too_large: '配额字段过多或内容过大', quota_exceeded: '已达到配额上限，请升级套餐或调整配额',
      settings_changed: '设置已被其他管理员更新，请刷新页面后重新编辑', expected_updated_at_required: '页面版本已过期，请刷新页面后重新编辑', expected_updated_at_invalid: '设置版本参数无效',
      label_required: '菜单名称不能为空', path_invalid: '菜单路径不合法，必须以 / 开头且不能包含 .. 或 //', permission_invalid: '菜单所需权限不存在或不属于当前范围', status_invalid: '状态值不合法', tenant_trial: '试用租户需通过续费/升级转正，不能直接启用',
      notification_not_found: '通知不存在或无权访问',
      role_changed: '角色已被其他管理员修改，请刷新页面后重试', target_invalid: '公告定向对象不存在，请检查租户或角色 ID',
      permission_scope_invalid: '权限数据范围与角色类型不匹配',
      builtin_role_cannot_delete: '内置角色不可删除', builtin_admin_role_locked: '内置管理员角色不可修改权限', invalid_json: '请求格式错误',
      missing_fields: '请填写必填字段', confirm_name_mismatch: '确认名称不匹配', super_admin_required: '仅超级管理员可执行该操作', internal_error: '服务器内部错误',
      too_many_attempts: '登录失败次数过多，请稍后再试', password_change_required: '首次登录必须先修改密码',
      weak_password: '密码强度不足（至少 8 位，且包含大小写字母、数字、符号中的三类）', password_reuse: '新密码不能与当前密码相同',
      invalid_email: '邮箱格式不正确', request_timeout: '请求超时，请检查网络后重试', export_too_large: '导出数据过多，请先缩小筛选范围',
      scope_invalid: '设置范围无效', invalid_option: '选项值不合法', invalid_number: '数字字段格式不正确', invalid_time_range: '结束时间不能早于开始时间',
      github_path_not_allowed: '该 GitHub 接口不允许通过代理访问', github_method_not_allowed: '该 GitHub 接口不支持此请求方法', ai_method_not_allowed: '该 AI 接口不支持此请求方法', media_method_not_allowed: '该媒体接口不支持此请求方法', github_timeout: 'GitHub 请求超时，请稍后重试',
      ticket_replayed: '登录票据已使用，请重新登录', ticket_expired: '登录票据已过期，请重新登录',
      invalid_setting_key: '设置键不合法', invalid_face_result: '人脸核验结果不合法', use_unban_action: '请使用解封操作', primary_role_locked: '主角色成员请通过用户编辑调整角色',
      twin_workspace_invalid: '多维表格工作区数据不合法', twin_workspace_too_large: '多维表格工作区数据过大，请精简行数或字段', twin_workspace_changed: '工作区已被其他人更新，请刷新后重试',
      twin_table_not_found: '数据表不存在', twin_record_not_found: '记录不存在', twin_field_not_found: '字段不存在', twin_relation_not_found: '表关系不存在', twin_relation_invalid: '表关系配置不合法', twin_action_invalid: '联动操作不支持', twin_no_linked_records: '当前记录没有关联记录', twin_field_immutable: '记录ID为主键，不可修改', twin_required_field: '必填字段不能为空', twin_view_invalid: '多维视图配置不合法', twin_field_readonly: '公式/汇总字段不可直接修改', twin_binding_invalid: '3D 绑定引用了不存在的对象、记录或字段', twin_formula_invalid: '公式字段配置不合法', twin_field_key_invalid: '字段标识不合法或使用保留名称', twin_propagation_limit: '联动传播超过 500 个单元格，请简化同步映射或公式后重试', tags_required: '批量打标签至少需要一个标签', login_name_invalid: '登录账号需为 3-32 位字母、数字、点、下划线或连字符', id_number_required: '证件号码必须为非空文本', rule_too_large: '标签规则内容过长（上限 10000 字符）', invalid_value: '该字段只接受文本值', invalid_datetime: '日期时间格式无效', invalid_date: '日期格式必须为 YYYY-MM-DD', invalid_url: '链接必须以 http:// 或 https:// 开头', twin_id_invalid: '工作区对象ID不合法', invalid_plan_payload: '套餐功能或权益内容不合法', trial_days_required: '试用租户必须设置大于 0 的试用天数', cannot_force_logout_self: '不能强制下线自己，请使用退出登录', cannot_reset_own_password: '请使用修改密码，避免重置自己后当前会话立即失效',
      tenant_changed: '租户已被其他管理员修改，请刷新后重试', user_state_changed: '用户状态已变化，请刷新后重试', role_exists: '角色名称已存在', tag_exists: '标签名称已存在', level_exists: '等级名称已存在',
      grant_exists: '已有有效授权', login_name_exists: '登录账号已被使用', announcement_changed: '公告已被其他管理员修改，请刷新后重试', user_has_articles: '该用户仍有文章，暂不能删除',
      cannot_demote_last_admin: '不能降级最后一个租户管理员', cannot_disable_last_admin: '不能停用最后一个租户管理员', cannot_ban_last_admin: '不能封禁最后一个租户管理员',
      invalid_or_expired_token: '令牌无效或已过期', invalid_or_expired_invite: '邀请无效或已过期', plan_exists: '套餐已存在', plan_unavailable: '套餐不可用', plan_in_use: '套餐正在使用中',
      default_plan_required: '必须保留一个默认试用套餐', tag_changed: '标签已被其他管理员修改，请刷新后重试', level_changed: '等级已被其他管理员修改，请刷新后重试',
      account_not_active: '账号未激活或不可用',
      account_unavailable: '账号不可用',
      action_not_supported: '该资源不支持此操作',
      admin_not_active: '管理员账号未启用',
      admin_not_found: '平台管理员不存在',
      admin_role_changed: '管理员角色已被修改，请刷新后重试',
      admin_state_changed: '管理员状态已变化，请刷新后重试',
      announcement_not_found: '公告不存在或已删除',
      appeal_not_found: '申诉不存在',
      appeal_not_pending: '申诉已处理，不能重复操作',
      appeal_pending_exists: '该用户已有待处理申诉',
      article_delete_requires_trash_and_action: '文章需先移入回收站并通过彻底删除操作删除',
      blacklist_exists: '该黑名单项已存在',
      blacklist_not_found: '黑名单项不存在',
      body_too_large: '请求内容过大',
      builtin_name_locked: '内置角色名称不可修改',
      cannot_ban_self: '不能封禁自己',
      cannot_change_own_role: '不能修改自己的角色',
      cannot_delete_last_admin: '不能删除最后一个管理员',
      cannot_delete_self: '不能删除自己',
      cannot_delete_super_admin: '不能删除超级管理员',
      cannot_demote_last_super_admin: '不能降级最后一个超级管理员',
      cannot_disable_last_super_admin: '不能停用最后一个超级管理员',
      cannot_disable_self: '不能停用自己',
      cannot_mute_self: '不能禁言自己',
      contact_email_required: '请填写联系人邮箱',
      cross_tenant_forbidden: '禁止跨租户访问',
      database_unavailable: '数据库暂时不可用，请稍后重试',
      default_plan_must_be_active: '默认试用套餐必须处于上架状态',
      domain_exists: '站点域名已被使用',
      email_nickname_required: '请填写邮箱与昵称',
      email_password_required: '请填写邮箱与密码',
      email_required: '请填写邮箱',
      expires_invalid: '有效期不合法',
      export_not_supported: '该模块不支持导出',
      github_owner_only: '仅仓库所有者可执行该 GitHub 操作',
      github_user_unavailable: 'GitHub 账号创建出现并发冲突，请稍后重试',
      github_token_invalid: 'GitHub 令牌无效或已过期',
      github_unavailable: 'GitHub 服务暂时不可用',
      grant_already_revoked: '授权已撤销',
      grant_not_found: '授权不存在',
      ids_required: '请选择至少一条记录',
      invalid_body: '请求体格式不正确',
      invalid_domain: '域名格式不正确',
      invalid_invite_request: '邀请参数不正确',
      invalid_plan_id: '套餐ID不合法',
      invalid_privileges: '等级特权格式不正确',
      invalid_reset_request: '重置密码请求不合法',
      invalid_slug: '租户标识格式不正确',
      invalid_user_type: '用户类型不合法',
      invite_not_found: '邀请不存在',
      invite_not_pending: '邀请已处理，不能撤销',
      invite_role_invalid: '邀请角色不可用',
      ip_invalid: 'IP 地址不合法',
      key_required: '缺少设置键',
      level_invalid: '等级不存在或不可用',
      menu_invalid: '菜单配置不合法',
      menu_not_found: '菜单不存在',
      menus_required: '请提交菜单列表',
      method_not_allowed: '请求方法不被允许',
      name_email_required: '请填写姓名与邮箱',
      name_required: '请填写名称',
      nickname_required: '请填写昵称',
      not_canceled: '当前未设置取消订阅',
      not_found: '资源不存在',
      not_supported: '暂不支持该操作',
      old_password_invalid: '当前密码不正确',
      parent_cycle: '父级关系不能包含自身或后代',
      parent_invalid: '父角色不可用',
      password_changed: '密码已变化，请刷新后重试',
      password_too_short: '密码长度不足',
      pending_orders_exist: '存在未完成订单，无法下架套餐',
      permission_scope_denied: '无权授予超出自身范围的数据权限',
      plan_changed: '套餐已被其他管理员修改，请刷新后重试',
      plan_not_found: '套餐不存在',
      plan_required: '请选择套餐',
      plan_state_changed: '套餐状态已变化，请刷新后重试',
      platform_scope_required: '需要平台管理上下文',
      platform_user_invalid: '平台管理员不存在或未启用',
      realname_pending_exists: '该用户已有待审核实名申请',
      realname_required: '请填写真实姓名',
      record_changed: '记录已被其他管理员修改，请刷新后重试',
      record_not_found: '记录不存在',
      request_not_found: '申请不存在',
      request_not_pending: '申请已处理，不能重复操作',
      resource_not_found: '资源不存在',
      role_has_children: '该角色仍有子角色，请先处理继承关系',
      role_invalid: '角色不存在或已停用',
      role_not_found: '角色不存在',
      role_or_permission_required: '请提供角色或权限标识',
      role_required: '请选择角色',
      role_state_changed: '角色状态已变化，请刷新后重试',
      scheduled_at_invalid: '定时发布时间必须晚于当前时间',
      scheduled_at_required: '请选择定时发布时间',
      slug_exists: '租户标识已存在',
      state_not_allowed: '当前状态不允许执行该操作',
      studio_auth_not_initialized: 'Studio 登录数据表尚未初始化',
      studio_auth_unconfigured: 'Studio 登录服务尚未配置完成',
      studio_session_required: '请先使用 GitHub 登录 Studio',
      subscription_changed: '订阅状态已变化，请刷新后重试',
      subscription_expired: '订阅已到期，无法恢复',
      super_admin_role_missing: '超级管理员角色缺失',
      tag_not_found: '标签或等级不存在',
      target_ids_required: '请填写定向对象ID',
      target_type_invalid: '定向范围不合法',
      tenant_admin_not_found: '租户管理员不存在',
      tenant_admin_required: '需要租户管理员权限',
      tenant_admin_state_changed: '租户管理员状态已变化，请刷新后重试',
      tenant_already_trashed: '租户已在回收站',
      tenant_destroyed: '租户已彻底销毁',
      tenant_not_found: '租户不存在',
      tenant_not_trashed: '租户不在回收站',
      tenant_role_required: '需要租户角色',
      tenant_state_changed: '租户状态已变化，请刷新后重试',
      tenant_trashed: '租户已移入回收站',
      title_required: '请填写标题',
      token_required: '缺少令牌',
      too_many_items: '单次提交条目过多',
      unknown_action: '未知操作类型',
      use_actions: '请使用专用操作接口',
      user_invalid: '用户不存在或不可用',
      user_not_found: '用户不存在',
      value_invalid: '配置值格式不合法',
      value_required: '请填写配置值',
      value_too_large: '配置值过大'
    };
    return map[code] || (code + (e && e.fields && e.fields.length ? '：' + e.fields.join(', ') : ''));
  }

  async function submitOnce(form, action) {
    if (!form || form.getAttribute('data-busy') === '1') return;
    form.setAttribute('data-busy', '1');
    var buttons = Array.prototype.slice.call(form.querySelectorAll('button[type="submit"]'));
    buttons.forEach(function (b) { b.disabled = true; });
    try { await action(); }
    finally {
      form.setAttribute('data-busy', '0');
      buttons.forEach(function (b) { b.disabled = false; });
    }
  }
  async function api(path, opts) {
    opts = opts || {};
    var headers = { Accept: 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    var res;
    try {
      res = await fetchWithTimeout(API_BASE + '/api/admin' + path, {
        method: opts.method || 'GET', headers: headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body), cache: 'no-store', credentials: 'include'
      }, 25000);
    } catch (e) {
      if (e && (e.code === 'request_timeout' || e.name === 'AbortError')) throw Object.assign(new Error('request_timeout'), { code: 'request_timeout' });
      throw Object.assign(new Error('network_error'), { code: 'network_error' });
    }
    var data = null; try { data = await res.json(); } catch (e) {}
    if (!res.ok || !data || data.ok === false) {
      var err = new Error((data && data.error) || ('http_' + res.status));
      err.code = (data && data.error) || ('http_' + res.status);
      err.status = res.status; err.fields = data && data.fields; err.data = data;
      throw err;
    }
    return data;
  }
  async function download(path, filename, reason) {
    var url = API_BASE + '/api/admin' + path + (path.indexOf('?') >= 0 ? '&' : '?') + 'reason=' + encodeURIComponent(reason || '导出');
    var headers = token ? { Authorization: 'Bearer ' + token } : {};
    var res = await fetchWithTimeout(url, { headers: headers, cache: 'no-store', credentials: 'include' }, 60000);
    if (!res.ok) { var d = null; try { d = await res.json(); } catch (e) {} throw Object.assign(new Error(d && d.error || 'export_failed'), { code: d && d.error || 'export_failed' }); }
    var blob = await res.blob(); var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function saveToken(t) { token = t || ''; try { if (token) sessionStorage.setItem(TOKEN_KEY, token); else sessionStorage.removeItem(TOKEN_KEY); } catch (e) {} }
  function toastEl() {
    var el = document.getElementById('a-toast');
    if (!el) { el = document.createElement('div'); el.id = 'a-toast'; el.className = 'a-toast'; document.body.appendChild(el); }
    return el;
  }
  function ensureOverlay() {
    toastEl();
    if (!document.getElementById('a-modal-root')) { var r = document.createElement('div'); r.id = 'a-modal-root'; document.body.appendChild(r); }
  }
  function saveSupportState(platformToken, tenantId, name) {
    try { sessionStorage.setItem(PLATFORM_TOKEN_KEY, platformToken); sessionStorage.setItem(SUPPORT_KEY, JSON.stringify({ tenantId: tenantId, name: name || '' })); } catch (e) {}
  }
  function clearSupportState() { try { sessionStorage.removeItem(PLATFORM_TOKEN_KEY); sessionStorage.removeItem(SUPPORT_KEY); } catch (e) {} }
  async function adoptSessionToken(t) {
    if (!t) return;
    saveToken(t); state.me = null;
    try { await refreshSession(); } catch (e) {}
  }
  async function refreshSession() {
    state.me = await api('/auth/me');
    if (ctx.onMeChange) ctx.onMeChange(state.me);
    return state.me;
  }
  async function loginWithGithubSession() {
    var r = await api('/auth/github-session', { method: 'POST' });
    saveToken(r.token); state.me = null; await refreshSession(); return state.me;
  }
  async function loginEmail(email, password) {
    var r = await api('/auth/login', { method: 'POST', body: { email: email, password: password } });
    saveToken(r.token); state.me = null; await refreshSession(); return state.me;
  }
  async function ensureSession() {
    if (state.me && token) return true;
    if (token) {
      try { await refreshSession(); return true; } catch (e) { if (e.status !== 401) throw e; saveToken(''); }
    }
    // 并发 render/refresh 时只建立一次管理会话，避免多次 github-session 与状态互相覆盖
    if (!sessionPromise) {
      sessionPromise = loginWithGithubSession().then(function () { return true; }, function (e) { return false; }).then(function (v) { sessionPromise = null; return v; });
    }
    return await sessionPromise;
  }
  async function logout() {
    try { if (token) await fetch(API_BASE + '/api/admin/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', credentials: 'include' }); } catch (e) {}
    try { closeModal(); } catch (e) {}
    saveToken(''); clearSupportState(); state.me = null; state.support = null;
  }
  /* ---------------- modal / forms ---------------- */
  var modalLastFocus = null;
  var modalCancel = null;
  var modalSeq = 0;
  function modalFocusables(root) {
    if (!root) return [];
    var modal = root.querySelector('.a-modal'); if (!modal) return [];
    return $$('a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])', modal).filter(function (el) {
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      return el.getClientRects().length > 0;
    });
  }
  function closeModal() {
    var cancel = modalCancel;
    modalCancel = null;
    var r = $('#a-modal-root'); if (r) r.innerHTML = '';
    try { document.body.classList.remove('a-modal-open'); } catch (e) {}
    try { if (modalLastFocus && modalLastFocus.focus) modalLastFocus.focus(); } catch (e) {}
    modalLastFocus = null;
    if (cancel) { try { cancel(null); } catch (e) {} }
  }
  function openModal(opts) {
    if (document.querySelector('#a-modal-root')?.firstChild) closeModal();
    var root = $('#a-modal-root');
    if (!root) { root = document.createElement('div'); root.id = 'a-modal-root'; document.body.appendChild(root); }
    modalLastFocus = document.activeElement;
    var titleId = 'a-modal-title-' + (++modalSeq);
    root.innerHTML = '<div class="a-modal-back"><div class="a-modal ' + (opts.wide ? 'wide' : '') + '" role="dialog" aria-modal="true" aria-labelledby="' + titleId + '" tabindex="-1"><div class="a-modal-head"><h2 id="' + titleId + '">' + esc(opts.title || '') + '</h2><button type="button" class="a-icon" data-modal-close aria-label="关闭">×</button></div><div class="a-modal-body">' + (opts.body || '') + '</div>' + (opts.footer === undefined ? '' : '<div class="a-modal-foot">' + opts.footer + '</div>') + '</div></div>';
    try { document.body.classList.add('a-modal-open'); } catch (e) {}
    var back = $('.a-modal-back', root); back.addEventListener('click', function (e) { if (e.target === back) closeModal(); }); $$('[data-modal-close]', root).forEach(function (b) { b.addEventListener('click', closeModal); });
    setTimeout(function () {
      var list = modalFocusables(root);
      var f = root.querySelector('[autofocus],input:not([type="hidden"]),textarea,select') || list[0] || root.querySelector('.a-modal');
      if (f) { try { f.focus({ preventScroll: true }); } catch (e) {} }
    }, 30);
    return root;
  }
  document.addEventListener('keydown', function (e) {
    var root = document.getElementById('a-modal-root');
    var hasModal = !!(root && root.firstChild);
    if (e.key === 'Escape') {
      if (hasModal) { e.preventDefault(); closeModal(); }
      return;
    }
    if (e.key !== 'Tab' || !hasModal) return;
    var modal = root.querySelector('.a-modal'); if (!modal) return;
    var items = modalFocusables(root);
    if (!items.length) { e.preventDefault(); try { modal.focus(); } catch (err) {} return; }
    var first = items[0], last = items[items.length - 1];
    var active = document.activeElement;
    if (e.shiftKey) {
      if (active === first || !modal.contains(active)) { e.preventDefault(); try { last.focus(); } catch (err) {} }
    } else if (active === last || !modal.contains(active)) {
      e.preventDefault(); try { first.focus(); } catch (err) {}
    }
  });
  function fieldHtml(f, value) {
    var req = f.required ? ' <span class="req">*</span>' : '';
    var id = 'f_' + Math.random().toString(36).slice(2, 9); var v = value === undefined || value === null ? (f.default !== undefined ? f.default : '') : value;
    var input = '';
    var reqAttr = f.required ? ' required' : '';
    if (f.type === 'textarea') input = '<textarea class="a-textarea" id="' + id + '" data-field="' + esc(f.key) + '"' + (f.rows ? ' rows="' + f.rows + '"' : '') + reqAttr + '>' + esc(v) + '</textarea>';
    else if (f.type === 'select') input = '<select class="a-select" id="' + id + '" data-field="' + esc(f.key) + '"' + reqAttr + '>' + (f.options || []).map(function (o) { var val = Array.isArray(o) ? o[0] : o; var lab = Array.isArray(o) ? o[1] : o; return '<option value="' + esc(val) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + esc(lab) + '</option>'; }).join('') + '</select>';
    else if (f.type === 'checkbox') input = '<label class="a-check"><input type="checkbox" id="' + id + '" data-field="' + esc(f.key) + '"' + (v ? ' checked' : '') + '> ' + esc(f.label || '') + '</label>';
    else input = '<input class="a-input" id="' + id + '" type="' + (f.type === 'number' ? 'number' : f.type === 'datetime' ? 'datetime-local' : f.type === 'password' ? 'password' : f.type === 'email' ? 'email' : 'text') + '" data-field="' + esc(f.key) + '" value="' + esc(f.type === 'datetime' ? toLocalInput(v) : v) + '"' + (f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : '') + reqAttr + '>';
    return '<div class="a-field"' + (f.full ? ' style="grid-column:1/-1"' : '') + '><label for="' + id + '">' + esc(f.label || f.key) + req + '</label>' + input + (f.hint ? '<span class="hint">' + esc(f.hint) + '</span>' : '') + '</div>';
  }
  function readFields(root, fields) {
    var out = {}; (fields || []).forEach(function (f) { var el = $('[data-field="' + f.key + '"]', root); if (!el) return; var v = f.type === 'checkbox' ? el.checked : el.value; if (f.type === 'number') v = v === '' ? '' : Number(v); if (f.type === 'datetime') v = fromLocalInput(v); out[f.key] = v; }); return out;
  }
  async function openForm(opts) {
    return new Promise(function (resolve) {
      var settled = false;
      function settle(v) { if (settled) return; settled = true; modalCancel = null; resolve(v); }
      modalCancel = function () { settle(null); };
      var fields = opts.fields || []; var body = '<form id="a-modal-form" class="a-form" novalidate><div class="a-two">' + fields.map(function (f) { return fieldHtml(f, opts.values ? opts.values[f.key] : undefined); }).join('') + '</div><div id="a-form-error" class="a-error" hidden></div></form>';
      var root = openModal({ title: opts.title, body: body, wide: opts.wide, footer: '<button type="button" class="a-btn" data-modal-close>取消</button><button type="button" class="a-btn a-btn-primary" id="a-form-submit">' + esc(opts.submitLabel || '保存') + '</button>' });
      var form = $('#a-modal-form', root); var busy = false;
      var submitBtn = $('#a-form-submit', root);
      var doSubmit = async function () {
        if (busy) return;
        var data = readFields(form, fields); var errEl = $('#a-form-error', form); errEl.hidden = true;
        var missing = fields.filter(function (f) { return f.required && (data[f.key] === '' || data[f.key] == null || data[f.key] === false); });
        if (missing.length) {
          errEl.hidden = false; errEl.textContent = '请填写：' + missing.map(function (f) { return f.label || f.key; }).join('、');
          var firstField = missing[0] && $('[data-field="' + missing[0].key + '"]', form);
          if (firstField && firstField.focus) firstField.focus();
          return;
        }
        busy = true; submitBtn.disabled = true;
        try { var res = await opts.onSubmit(data); modalCancel = null; closeModal(); settle(res); }
        catch (e) { errEl.hidden = false; errEl.textContent = errMsg(e); busy = false; submitBtn.disabled = false; }
      };
      submitBtn.addEventListener('click', doSubmit);
      form.addEventListener('submit', function (e) { e.preventDefault(); doSubmit(); });
      $$('[data-modal-close]', root).forEach(function (b) { b.addEventListener('click', function () { settle(null); }); });
    });
  }
  function promptAction(title, message, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var settled = false;
      function settle(v) { if (settled) return; settled = true; modalCancel = null; resolve(v); }
      modalCancel = function () { settle(null); };
      var body = '<div class="a-form"><p class="a-muted">' + esc(message) + '</p>' + (opts.confirmName ? '<div class="a-field"><label>确认名称 <span class="req">*</span></label><input class="a-input" id="a-confirm-name" placeholder="' + esc(opts.confirmPlaceholder || '') + '"></div>' : '') + '<div class="a-field"><label>操作原因 <span class="req">*</span></label><textarea class="a-textarea" id="a-action-reason" placeholder="请填写原因，将写入不可修改的审计日志"></textarea></div><div id="a-form-error" class="a-error" hidden></div></div>';
      var root = openModal({ title: title, body: body, footer: '<button type="button" class="a-btn" data-modal-close>取消</button><button type="button" class="a-btn ' + (opts.danger ? 'a-btn-danger' : 'a-btn-primary') + '" id="a-action-submit">' + esc(opts.submitLabel || '确认执行') + '</button>' });
      var busy = false; $('#a-action-submit', root).addEventListener('click', async function () { if (busy) return; var reason = $('#a-action-reason', root).value.trim(); var confirmName = opts.confirmName ? $('#a-confirm-name', root).value.trim() : undefined; var errEl = $('#a-form-error', root); errEl.hidden = true; if (!reason) { errEl.hidden = false; errEl.textContent = '请填写操作原因'; return; } if (opts.confirmName && confirmName !== opts.confirmName) { errEl.hidden = false; errEl.textContent = '确认名称不匹配'; return; } busy = true; this.disabled = true; try { var out = await opts.onConfirm({ reason: reason, confirmName: confirmName }); modalCancel = null; closeModal(); settle(out); } catch (e) { errEl.hidden = false; errEl.textContent = errMsg(e); busy = false; this.disabled = false; } });
      $$('[data-modal-close]', root).forEach(function (b) { b.addEventListener('click', function () { settle(null); }); });
    });
  }
  function openInfo(title, html, wide) { openModal({ title: title, body: html, wide: !!wide, footer: '<button type="button" class="a-btn" data-modal-close>关闭</button>' }); }
  function pageHead(title, sub, actions) { return '<div class="a-page-head"><div><h1>' + esc(title) + '</h1>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</div><div class="a-actions">' + (actions || '') + '</div></div>'; }
  function canAny(perms) { return (perms || []).some(function (x) { return can(x); }); }
  function routeMeta(path) {
    var route = String(path || '').split('?')[0];
    if (route === '/platform/overview') return { any: ['platform.ops.view'] };
    if (route === '/platform/tenants' || route === '/platform/tenant-trash') return { any: ['platform.tenants.view'] };
    if (route === '/platform/plans') return { any: ['platform.plans.view'] };
    if (route === '/platform/admins') return { any: ['platform.admins.view'] };
    if (route === '/platform/roles') return { any: ['platform.roles.view'] };
    if (route === '/platform/announcements') return { any: ['platform.announcements.view'] };
    if (route === '/platform/audit') return { any: ['platform.audit.view'] };
    if (route === '/platform/security') return { any: ['platform.security.view', 'platform.security.manage'] };
    if (route === '/platform/system') return { any: ['platform.ops.view', 'platform.roles.view', 'platform.security.view', 'platform.plans.view', 'platform.tenants.view'] };
    if (route === '/platform/permissions') return { any: ['platform.roles.view'] };
    if (route === '/platform/menus') return { any: ['platform.roles.view'] };
    if (route === '/platform/quotas') return { any: ['platform.plans.view', 'platform.tenants.view'] };
    if (route === '/platform/ops') return { any: ['platform.ops.view'] };
    if (route === '/platform/risk') return { any: ['platform.risk.view'] };
    if (route === '/platform/plugins') return { any: ['platform.plugins.view'] };
    if (route === '/platform/packs' || route === '/platform/orders' || route === '/platform/refunds' || route === '/platform/invoices' || route === '/platform/coupons' || route === '/platform/trial-rules') return { any: ['platform.billing.view'] };
    if (route === '/tenant/dashboard' || route === '/tenant/stats') return { any: ['tenant.dashboard.view', 'tenant.stats.view'] };
    if (route === '/tenant/audit') return { any: ['tenant.audit.view'] };
    if (route === '/tenant/users') return { any: ['tenant.users.view'] };
    if (route === '/tenant/user-tags' || route === '/tenant/levels') return { any: ['tenant.user_tags.view'] };
    if (route === '/tenant/blacklists') return { any: ['tenant.blacklists.view'] };
    if (route === '/tenant/realname') return { any: ['tenant.realname.view'] };
    if (route === '/tenant/appeals') return { any: ['tenant.appeals.view'] };
    if (route === '/tenant/roles') return { any: ['tenant.roles.view'] };
    if (route === '/tenant/twin') return { any: ['tenant.twin.view'] };
    if (route === '/tenant/permissions') return { any: ['tenant.roles.view'] };
    if (route === '/tenant/temp-grants') return { any: ['tenant.temp_grants.view'] };
    if (route === '/tenant/subscription') return { any: ['tenant.subscription.view'] };
    if (route === '/tenant/menus') return { any: ['tenant.menus.view'] };
    if (route === '/tenant/system') return { any: ['tenant.dashboard.view', 'tenant.site.view', 'tenant.security.view', 'tenant.roles.view', 'tenant.menus.view', 'tenant.users.view', 'tenant.subscription.manage'] };
    if (route === '/tenant/quotas') return { any: ['tenant.dashboard.view', 'tenant.stats.view'] };
    if (route === '/tenant/site') return { any: ['tenant.site.view', 'tenant.site.manage'] };
    if (route === '/tenant/security') return { any: ['tenant.security.view', 'tenant.security.manage'] };
    if (route === '/tenant/seo') return { any: ['tenant.seo.view', 'tenant.seo.manage'] };
    if (route === '/tenant/integrations') return { any: ['tenant.integrations.view', 'tenant.integrations.manage'] };
    if (route === '/tenant/articles' || route === '/tenant/article-trash') return { any: ['tenant.articles.view'] };
    if (route === '/tenant/categories') return { any: ['tenant.categories.view'] };
    if (route === '/tenant/tags') return { any: ['tenant.tags.view'] };
    if (route === '/tenant/series') return { any: ['tenant.series.view'] };
    if (route === '/tenant/comments') return { any: ['tenant.comments.view'] };
    if (route === '/tenant/reports') return { any: ['tenant.reports.view'] };
    if (route === '/tenant/messages') return { any: ['tenant.messages.view'] };
    if (route === '/tenant/backups') return { any: ['tenant.backups.view'] };
    if (route === '/tenant/membership') return { any: ['tenant.membership.view'] };
    if (route === '/tenant/monetization') return { any: ['tenant.monetization.view'] };
    if (route === '/tenant/settlements') return { any: ['tenant.settlements.view'] };
    return null;
  }
  function canRoute(path) {
    if (!state.me) return false;
    if (state.me.isSuper) return true;
    var meta = routeMeta(path);
    if (!meta) return true;
    return canAny(meta.any);
  }
  function tableHtml(cols, rows, empty) {
    if (!rows || !rows.length) return '<div class="a-card a-empty">' + esc(empty || '暂无数据') + '</div>';
    return '<div class="a-table-wrap" tabindex="0" role="region" aria-label="数据表格，可横向滚动"><table class="a-table"><thead><tr>' + cols.map(function (c) { return '<th scope="col">' + esc(c.label) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.map(function (r) { return '<tr>' + cols.map(function (c) { return '<td>' + (c.html ? c.html(r) : esc(r[c.key] == null ? '—' : r[c.key])) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  }
  function selectOpts(items, selected, placeholder) { var out = placeholder ? '<option value="">' + esc(placeholder) + '</option>' : ''; (items || []).forEach(function (i) { var val = Array.isArray(i) ? i[0] : i; var lab = Array.isArray(i) ? i[1] : i; out += '<option value="' + esc(val) + '"' + (String(selected === undefined ? '' : selected) === String(val) ? ' selected' : '') + '>' + esc(lab) + '</option>'; }); return out; }
  function roleOptions(roles, activeOnly, keepId) { return (roles || []).filter(function (r) { return !activeOnly || r.status === 'active' || (keepId && r.id === keepId); }).map(function (r) { return [r.id, r.name + (r.builtin ? '（内置）' : '') + (r.status !== 'active' ? '（已停用）' : '')]; }); }
  function assignableRoleOptions(roles, activeOnly, keepId) {
    var me = state.me || {}; var wildcard = !!(me.isSuper || (me.permissions && me.permissions['*']));
    return (roles || []).filter(function (r) {
      if (keepId && r.id === keepId) return true;
      if (r.roleKey === 'tenant_admin' && !wildcard) return false;
      if (r.roleKey === 'super_admin' && !me.isSuper) return false;
      return !activeOnly || r.status === 'active';
    }).map(function (r) { return [r.id, r.name + (r.builtin ? '（内置）' : '') + (r.status !== 'active' ? '（已停用）' : '')]; });
  }


  function normalizePath(path) {
    path = String(path || '').replace(/^#\/?/, '');
    if (!path) path = '/platform/tenants';
    if (path.charAt(0) !== '/') path = '/' + path;
    return path;
  }
  function navigate(path) {
    path = normalizePath(path);
    if (ctx.navigate) { ctx.navigate(path); return; }
    state.route = path.split('?')[0];
    state.query = new URLSearchParams(path.split('?')[1] || '');
    if (ctx.root) render(path, ctx.root);
  }

  /* ---------------- overview / tenant ---------------- */
  function kpi(label, value) { return '<div class="a-kpi"><span>' + esc(label) + '</span><b>' + esc(value == null ? '—' : value) + '</b></div>'; }
  function auditTable(logs) { return tableHtml([{ label: '时间', html: function (r) { return esc(fmtTime(r.created_at)); } }, { label: '操作人', key: 'actor_name' }, { label: '操作', html: function (r) { return esc(actionLabel(r.action)) + '<div class="a-faint a-mono">' + esc(r.action || '') + '</div>'; } }, { label: '对象', key: 'object_label' }, { label: '原因', key: 'reason' }], logs || [], '暂无审计记录'); }
  async function renderOverviewPage(root, isPlatform) {
    var data = await api(isPlatform ? '/platform/overview' : '/overview');
    var html = pageHead(isPlatform ? '平台运维概览' : '租户仪表盘', isPlatform ? '平台级统计指标与运维状态；不展示租户业务隐私数据' : '当前套餐、配额与待办总览', isPlatform ? '<button class="a-btn" data-go-route="/platform/tenants">租户管理</button><button class="a-btn" data-go-route="/platform/ops">运维监控</button><button class="a-btn" data-go-route="/platform/audit">审计日志</button>' : '<button class="a-btn" data-go-route="/tenant/articles">文章管理</button><button class="a-btn" data-go-route="/tenant/users">用户管理</button><button class="a-btn" data-go-route="/tenant/stats">数据统计</button>');
    if (isPlatform) {
      var statusRows = Object.keys(data.tenantsByStatus || {}).map(function (k) { return { status: k, count: data.tenantsByStatus[k] }; });
      html += '<div class="a-grid a-grid-4">' + kpi('租户总数', data.tenantTotal) + kpi('租户用户', data.tenantUsers) + kpi('平台管理员', data.platformAdmins) + kpi('上架套餐', data.activePlans) + '</div>';
      html += '<div class="a-two">';
      html += '<div class="a-card"><h2>租户状态分布</h2>' + tableHtml([{ label: '状态', html: function (r) { return badge(r.status); } }, { label: '数量', key: 'count' }], statusRows, '暂无租户') + '</div>';
      html += '<div class="a-card"><h2>概览快捷操作</h2><div class="a-quick-grid"><button class="a-quick" data-go-route="/platform/tenants"><b>租户管理</b><span>查看、开通、升级与支持模式</span></button><button class="a-quick" data-go-route="/platform/orders"><b>订单与计费</b><span>套餐、订单、退款、发票</span></button><button class="a-quick" data-go-route="/platform/risk"><b>内容风控</b><span>平台级风险内容与处置</span></button><button class="a-quick" data-go-route="/platform/audit"><b>全局审计</b><span>只读不可修改的操作记录</span></button></div></div>';
      html += '</div>';
      html += '<div class="a-card"><h2>最近平台操作</h2>' + auditTable(data.recentAudits) + '</div>';
    } else {
      var t = data.tenant || {};
      var q = t.quotas || {};
      html += '<div class="a-grid a-grid-4">' + kpi('用户总数', data.users.total) + kpi('活跃用户', data.users.active) + kpi('待审文章', data.pending.articles) + kpi('待处理举报', data.pending.reports) + '</div>';
      html += '<div class="a-two">';
      var articleCounts = data.recordCounts && data.recordCounts.articles || {};
      var activeArticleCount = Object.keys(articleCounts).reduce(function (n, k) { return n + Number(articleCounts[k] || 0); }, 0);
      html += '<div class="a-card"><h2>当前套餐与配额</h2><div class="a-detail-grid"><div class="a-kv"><span>租户</span><b>' + esc(t.name || '—') + '</b></div><div class="a-kv"><span>状态</span><b>' + badge(t.status) + '</b></div><div class="a-kv"><span>套餐</span><b>' + esc(t.planName || '—') + '</b></div><div class="a-kv"><span>到期时间</span><b>' + esc(fmtTime(t.expiresAt)) + '</b></div><div class="a-kv"><span>用户配额</span><b>' + esc(data.users.total + ' / ' + (q.users || '未设置')) + '</b></div><div class="a-kv"><span>文章配额</span><b>' + esc(activeArticleCount + ' / ' + (q.articles || '未设置')) + '</b></div></div></div>';
      html += '<div class="a-card"><h2>待办提醒</h2><div class="a-grid a-grid-3">' + kpi('待审核文章', data.pending.articles) + kpi('待审评论', data.pending.comments) + kpi('待处理举报', data.pending.reports) + '</div></div>';
      html += '</div>';
      html += '<div class="a-card"><h2>最近租户操作</h2>' + auditTable(data.recentAudits) + '</div>';
    }
    var canNotif = isPlatform ? canAny(['platform.ops.view', 'platform.tenants.view', 'platform.admins.view']) : canAny(['tenant.users.view', 'tenant.dashboard.view', 'tenant.stats.view']);
    var notifPage = Math.max(1, Number((state.query && state.query.get('npage')) || 1)); var notifSize = Number((state.query && state.query.get('npsize')) || 10); if ([10, 20, 50].indexOf(notifSize) < 0) notifSize = 10;
    if (canNotif) {
      try {
        var nqs = new URLSearchParams(); nqs.set('npage', String(notifPage)); nqs.set('npsize', String(notifSize));
        var notifData = await api('/notifications?' + nqs.toString()); var notifList = notifData.notifications || [];
        var notifTotal = Number(notifData.total || notifList.length); var notifPages = Math.max(1, Number(notifData.pages || Math.ceil(notifTotal / notifSize)));
        if (notifPage > notifPages) { notifPage = notifPages; nqs.set('npage', String(notifPage)); notifData = await api('/notifications?' + nqs.toString()); notifList = notifData.notifications || []; notifTotal = Number(notifData.total || notifList.length); notifPages = Math.max(1, Number(notifData.pages || Math.ceil(notifTotal / notifSize))); }
        var unreadNotif = Number(notifData.unread != null ? notifData.unread : notifList.filter(function (n) { return n.status === 'unread'; }).length);
        html += '<div class="a-card" id="admin-notifications"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2 style="margin:0">通知中心 <span class="a-badge' + (unreadNotif ? ' warn' : '') + '">' + unreadNotif + ' 条未读</span></h2>' + (unreadNotif ? '<button class="a-btn a-btn-sm" id="a-notif-readall" type="button">全部标为已读</button>' : '') + '</div>' +
          tableHtml([{ label: '状态', html: function (r) { return r.status === 'unread' ? badge('unread') : badge('read'); } }, { label: '类型', html: function (r) { return esc(notificationTypeLabel(r.type)); } }, { label: '标题', html: function (r) { return '<b>' + esc(r.title || '—') + '</b><div class="a-faint">' + esc(r.body || '') + '</div>'; } }, { label: '时间', html: function (r) { return esc(fmtTime(r.createdAt)); } }, { label: '操作', html: function (r) { return r.status === 'unread' ? '<button class="a-btn a-btn-sm" type="button" data-notif-read="' + esc(r.id) + '">标为已读</button>' : '—'; } }], notifList, '暂无通知') +
          '<div class="a-pager" data-notif-pager><span class="a-pager-info">共 <b>' + notifTotal + '</b> 条 · 第 <b>' + notifPage + '</b> / ' + notifPages + ' 页</span><span class="a-pager-gap"></span><select class="a-select a-inline" id="notif-page-size">' + selectOpts([[10, '10 条/页'], [20, '20 条/页'], [50, '50 条/页']], notifSize) + '</select><button class="a-btn a-btn-sm" id="notif-prev"' + (notifPage <= 1 ? ' disabled' : '') + '>上一页</button><button class="a-btn a-btn-sm" id="notif-next"' + (notifPage >= notifPages ? ' disabled' : '') + '>下一页</button></div></div>';
      } catch (e) {}
    }
    root.innerHTML = html;
    $$('[data-go-route]', root).forEach(function (b) { b.addEventListener('click', function () { navigate(b.getAttribute('data-go-route')); }); });
    function notifGo(nq) { var s = new URLSearchParams((state.query || new URLSearchParams()).toString()); s.set('npage', String((nq && nq.page) || notifPage)); s.set('npsize', String((nq && nq.pageSize) || notifSize)); navigate(state.route.split('?')[0] + '?' + s.toString()); }
    if ($('#notif-page-size')) $('#notif-page-size').addEventListener('change', function () { notifGo({ page: 1, pageSize: Number(this.value) }); });
    if ($('#notif-prev')) $('#notif-prev').addEventListener('click', function () { if (notifPage > 1) notifGo({ page: notifPage - 1, pageSize: notifSize }); });
    if ($('#notif-next')) $('#notif-next').addEventListener('click', function () { notifGo({ page: notifPage + 1, pageSize: notifSize }); });
    if ($('#a-notif-readall')) $('#a-notif-readall').addEventListener('click', async function () { try { await api('/notifications/read-all', { method: 'POST' }); toast('已全部标为已读'); renderRoute(state.route, root); } catch (e) { toast(errMsg(e), 'fail'); } });
    $$('[data-notif-read]', root).forEach(function (b) { b.addEventListener('click', async function () { try { await api('/notifications/' + encodeURIComponent(b.getAttribute('data-notif-read')), { method: 'POST' }); toast('已标为已读'); renderRoute(state.route, root); } catch (e) { toast(errMsg(e), 'fail'); } }); });
  }
  async function renderTenants(root, trash) {
    var iq = state.query || new URLSearchParams(); var q = { q: iq.get('q') || '', status: iq.get('status') || (trash ? 'trashed' : ''), planId: iq.get('planId') || '', page: Math.max(1, Number(iq.get('page')) || 1), pageSize: Number(iq.get('pageSize')) || 20 };
    if ([10, 20, 50, 100].indexOf(q.pageSize) < 0) q.pageSize = 20;
    var plans = []; if (can('platform.plans.view')) { try { plans = (await api('/platform/plans')).plans || []; } catch (e) {} }
    async function draw() {
      var qs = new URLSearchParams(); if (q.q) qs.set('q', q.q); if (q.status) qs.set('status', q.status); if (q.planId) qs.set('planId', q.planId); if (trash) qs.set('trash', '1'); qs.set('page', String(q.page)); qs.set('pageSize', String(q.pageSize));
      var data = await api('/platform/tenants?' + qs.toString());
      var total = Number(data.total) || 0, pages = Math.max(1, Number(data.pages) || 1);
      if (q.page > pages) { q.page = pages; return draw(); }
      root.innerHTML = pageHead(trash ? '租户回收站' : '租户列表', '共 ' + total + ' 个租户 · 软删除租户保留 30 天；彻底销毁不可恢复', (can('platform.tenants.export') ? '<button class="a-btn" data-export-tenants>导出 CSV</button>' : '') + (state.me.isSuper && can('platform.tenants.create') && !trash && plans.some(function (p) { return p.status === 'active'; }) ? '<button class="a-btn a-btn-primary" data-new-tenant>＋ 新建租户</button>' : '')) +
        '<div class="a-card"><div class="a-toolbar"><input class="a-input a-inline" data-tq aria-label="搜索租户名称、域名或联系人" placeholder="租户名称 / 域名 / 联系人" value="' + esc(q.q) + '"><select class="a-select a-inline" data-ts aria-label="按状态筛选租户">' + selectOpts(trash ? [['trashed', '已移入回收站']] : [['', '全部状态'], ['trial', '试用中'], ['active', '正常'], ['expired', '已过期'], ['suspended', '已停用']], q.status) + '</select><select class="a-select a-inline" data-tp aria-label="按套餐筛选租户">' + selectOpts(plans.map(function (p) { return [p.id, p.name]; }), q.planId, '全部套餐') + '</select><button class="a-btn" data-tsearch>筛选</button></div>' +
        tableHtml([
          { label: '租户', html: function (r) { return '<b>' + esc(r.name) + '</b><div class="a-faint a-mono">' + esc(r.id) + '</div>'; } },
          { label: '联系人', html: function (r) { return esc(r.contactName || '—') + '<div class="a-faint">' + esc(r.contactEmail || '') + '</div>'; } },
          { label: '套餐', key: 'planName' }, { label: '状态', html: function (r) { return badge(r.status); } },
          { label: '到期时间', html: function (r) { return esc(fmtTime(r.expiresAt)); } }, { label: '用户 / 文章', html: function (r) { return esc(r.userCount + ' / ' + r.articleCount); } },
          { label: '操作', html: function (r) { return tenantButtons(r, trash); } }
        ], data.tenants || [], '暂无租户') +
        '<div class="a-pager" data-tenant-pager><span class="a-pager-info">共 <b>' + total + '</b> 条 · 第 <b>' + q.page + '</b> / ' + pages + ' 页</span><span class="a-pager-gap"></span>' +
        '<select class="a-select a-inline" data-t-page-size>' + selectOpts([[10, '10 条/页'], [20, '20 条/页'], [50, '50 条/页'], [100, '100 条/页']], q.pageSize) + '</select>' +
        '<button class="a-btn a-btn-sm" data-t-prev' + (q.page <= 1 ? ' disabled' : '') + '>上一页</button><button class="a-btn a-btn-sm" data-t-next' + (q.page >= pages ? ' disabled' : '') + '>下一页</button>' +
        '<input class="a-input a-inline" data-t-jump type="number" min="1" max="' + pages + '" value="' + q.page + '" aria-label="跳转页码"><button class="a-btn a-btn-sm" data-t-jump-go>跳转</button></div></div>';
      bindTenantPage(root, data.tenants || [], plans, draw, trash, q);
    }
    await draw();
  }
  function tenantButtons(r, trash) {
    var b = '<div class="a-table-actions">';
    if (trash) {
      b += '<button class="a-btn a-btn-sm" data-tenant-view="' + esc(r.id) + '">详情</button>';
      if (state.me.isSuper && can('platform.tenants.trash')) b += '<button class="a-btn a-btn-sm" data-tenant-action="restore" data-id="' + esc(r.id) + '">恢复租户</button>';
      if (state.me.isSuper && can('platform.tenants.destroy')) b += '<button class="a-btn a-btn-sm a-btn-danger" data-tenant-action="destroy" data-id="' + esc(r.id) + '" data-name="' + esc(r.name) + '">彻底销毁</button>';
      return b + '</div>';
    }
    b += '<button class="a-btn a-btn-sm" data-tenant-view="' + esc(r.id) + '">详情</button>';
    if (can('platform.tenants.edit')) b += '<button class="a-btn a-btn-sm" data-tenant-edit="' + esc(r.id) + '">编辑资料</button>';
    if (r.status === 'trashed') {
      if (state.me.isSuper && can('platform.tenants.trash')) b += '<button class="a-btn a-btn-sm" data-tenant-action="restore" data-id="' + esc(r.id) + '">恢复租户</button>';
      return b + '</div>';
    }
    if (can('platform.tenants.enter')) b += '<button class="a-btn a-btn-sm" data-tenant-action="enter" data-id="' + esc(r.id) + '">进入租户</button>';
    if (can('platform.tenants.status')) {
      if (r.status === 'suspended') b += '<button class="a-btn a-btn-sm" data-tenant-action="enable" data-id="' + esc(r.id) + '">启用</button>';
      else if (r.status !== 'trashed') b += '<button class="a-btn a-btn-sm" data-tenant-action="suspend" data-id="' + esc(r.id) + '">停用</button>';
    }
    if (can('platform.tenants.renew') && can('platform.plans.view')) b += '<button class="a-btn a-btn-sm" data-tenant-action="upgrade" data-id="' + esc(r.id) + '">续费/升级</button>';
    if (can('platform.tenants.reset_password')) b += '<button class="a-btn a-btn-sm" data-tenant-action="reset_admin_password" data-id="' + esc(r.id) + '">重置管理员密码</button>';
    if (state.me.isSuper && can('platform.tenants.trash') && r.status !== 'trashed') b += '<button class="a-btn a-btn-sm a-btn-danger" data-tenant-action="trash" data-id="' + esc(r.id) + '">移入回收站</button>';
    return b + '</div>';
  }
  function bindTenantPage(root, tenants, plans, reload, trash, q) {
    var byId = {}; tenants.forEach(function (t) { byId[t.id] = t; });
    $$('[data-new-tenant]', root).forEach(function (b) { if (trash) b.hidden = true; b.addEventListener('click', async function () {
      var r = await openForm({ title: '新建租户', fields: [
        { key: 'name', label: '租户名称', required: true }, { key: 'slug', label: '租户标识（唯一）', hint: '留空按名称生成' }, { key: 'contactName', label: '联系人姓名' }, { key: 'contactEmail', label: '联系人邮箱', type: 'email', required: true }, { key: 'contactPhone', label: '联系人手机' }, { key: 'domain', label: '站点域名', placeholder: 'example.com' },
        { key: 'planId', label: '初始套餐', type: 'select', options: plans.filter(function (p) { return p.status === 'active'; }).map(function (p) { return [p.id, p.name + '（' + p.trialDays + '天试用）']; }), required: true }, { key: 'months', label: '开通时长（月）', type: 'number', default: 1 }, { key: 'trial', label: '按试用状态开通', type: 'checkbox' },
        { key: 'adminName', label: '租户管理员姓名' }, { key: 'adminEmail', label: '管理员邮箱', type: 'email', hint: '默认同联系人邮箱' }, { key: 'adminPassword', label: '管理员初始密码', type: 'password', hint: '留空自动生成，首次登录强制修改' }, { key: 'reason', label: '操作原因', type: 'textarea', required: true }
      ], submitLabel: '创建租户', onSubmit: async function (data) { data.trial = !!data.trial; return api('/platform/tenants', { method: 'POST', body: data }); } });
      if (r) { openInfo('租户创建成功', '<div class="a-detail-grid"><div class="a-kv"><span>管理员邮箱</span><b>' + esc(r.adminEmail) + '</b></div><div class="a-kv"><span>初始密码（仅显示一次）</span><b class="a-mono">' + esc(r.initialPassword) + '</b></div></div><p class="a-muted">请通过安全渠道交给租户管理员，首次登录后必须修改密码。</p>'); reload(); }
    }); });
    $$('[data-tsearch]', root).forEach(function (b) { b.addEventListener('click', function () { var nq = { q: $('[data-tq]', root).value.trim(), status: $('[data-ts]', root).value, planId: $('[data-tp]', root).value }; var qs = new URLSearchParams(); Object.keys(nq).forEach(function (k) { if (nq[k]) qs.set(k, nq[k]); }); var base = trash ? '/platform/tenant-trash' : '/platform/tenants'; navigate(base + (qs.toString() ? '?' + qs.toString() : '')); }); });
    $$('[data-tq],[data-ts],[data-tp]', root).forEach(function (input) { input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); var btn = $('[data-tsearch]', root); if (btn) btn.click(); } }); });
    var pagerState = { page: q.page, pageSize: q.pageSize };
    function redraw(nq) { Object.keys(nq).forEach(function (k) { q[k] = nq[k]; }); draw(); }
    var tps = $('[data-t-page-size]', root); if (tps) tps.addEventListener('change', function () { redraw({ pageSize: Number(this.value), page: 1 }); });
    var tprev = $('[data-t-prev]', root); if (tprev) tprev.addEventListener('click', function () { if (q.page > 1) redraw({ page: q.page - 1 }); });
    var tnext = $('[data-t-next]', root); if (tnext) tnext.addEventListener('click', function () { redraw({ page: q.page + 1 }); });
    var tjumpGo = $('[data-t-jump-go]', root); if (tjumpGo) tjumpGo.addEventListener('click', function () { var n = Math.max(1, Number($('[data-t-jump]', root).value) || 1); redraw({ page: n }); });
    var tjump = $('[data-t-jump]', root); if (tjump) tjump.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (tjumpGo) tjumpGo.click(); } });
    $$('[data-export-tenants]', root).forEach(function (b) { b.addEventListener('click', async function () { var r = await promptAction('导出租户列表', '导出为 CSV 将写入平台审计日志', { submitLabel: '确认导出', onConfirm: async function (x) { var eq = new URLSearchParams(); if (q.q) eq.set('q', q.q); if (q.status) eq.set('status', q.status); if (q.planId) eq.set('planId', q.planId); if (trash) eq.set('trash', '1'); await download('/platform/tenants/export' + (eq.toString() ? '?' + eq.toString() : ''), 'tenants.csv', x.reason); return true; } }); if (r) toast('导出已开始'); }); });
    $$('[data-tenant-edit]', root).forEach(function (b) { b.addEventListener('click', async function () {
      var t = byId[b.getAttribute('data-tenant-edit')]; if (!t) return;
      var r = await openForm({ title: '编辑租户资料 · ' + t.name, fields: [
        { key: 'name', label: '租户名称', required: true }, { key: 'contactName', label: '联系人姓名' }, { key: 'contactEmail', label: '联系人邮箱', type: 'email' }, { key: 'contactPhone', label: '联系人手机' }, { key: 'domain', label: '站点域名', placeholder: 'example.com' }, { key: 'reason', label: '修改原因', type: 'textarea', required: true }
      ], values: { name: t.name, contactName: t.contactName || '', contactEmail: t.contactEmail || '', contactPhone: t.contactPhone || '', domain: t.domain || '' }, submitLabel: '保存资料', onSubmit: function (d) { return api('/platform/tenants/' + t.id, { method: 'PATCH', body: d }); } });
      if (r) { toast('租户资料已保存'); reload(); }
    }); });
    $$('[data-tenant-view]', root).forEach(function (b) { b.addEventListener('click', async function () { try { var d = await api('/platform/tenants/' + b.getAttribute('data-tenant-view')); var t = d.tenant; var html = '<div class="a-detail-grid"><div class="a-kv"><span>租户ID</span><b class="a-mono">' + esc(t.id) + '</b></div><div class="a-kv"><span>名称</span><b>' + esc(t.name) + '</b></div><div class="a-kv"><span>域名</span><b>' + esc(t.domain || '—') + '</b></div><div class="a-kv"><span>状态</span><b>' + badge(t.status) + '</b></div><div class="a-kv"><span>套餐</span><b>' + esc(t.planName || '—') + '</b></div><div class="a-kv"><span>到期</span><b>' + esc(fmtTime(t.expiresAt)) + '</b></div><div class="a-kv"><span>配额</span><b class="a-json">' + jsonText(t.quotas) + '</b></div></div><h3>管理员</h3>' + tableHtml([{ label: '昵称', key: 'nickname' }, { label: '邮箱', key: 'email' }, { label: '角色', key: 'roleName' }, { label: '状态', html: function (r) { return badge(r.status); } }], d.admins) + '<h3>最近操作</h3>' + auditTable(d.logs); openInfo('租户详情 · ' + t.name, html, true); } catch (e) { toast(errMsg(e), 'fail'); } }); });
    $$('[data-tenant-action]', root).forEach(function (b) { b.addEventListener('click', async function () {
      var id = b.getAttribute('data-id'); var action = b.getAttribute('data-tenant-action'); var t = byId[id] || {};
      try {
        if (action === 'enter') { var r = await promptAction('进入租户 · 支持模式', '将以黄色支持视角进入租户后台，所有操作写入平台审计日志。' + (t.status ? '' : ''), { submitLabel: '进入租户', onConfirm: async function (x) { return api('/platform/tenants/' + id + '/actions', { method: 'POST', body: { action: 'enter', reason: x.reason } }); } }); if (r) { saveSupportState(token, id, t.name || ''); saveToken(r.token); state.me = null; await refreshSession(); navigate('/tenant/dashboard'); } return; }
        if (action === 'upgrade') { var planList = plans.filter(function (p) { return p.status === 'active'; }).map(function (p) { return [p.id, p.name + ' · ¥' + (p.priceMonthCents / 100) + '/月']; }); if (!planList.length) { toast('当前没有可用的上架套餐', 'fail'); return; } var rr = await openForm({ title: '续费 / 升级套餐', fields: [{ key: 'planId', label: '目标套餐', type: 'select', options: planList, required: true }, { key: 'months', label: '时长（月）', type: 'number', default: 1, required: true }, { key: 'reason', label: '操作原因', type: 'textarea', required: true }], submitLabel: '确认变更', onSubmit: function (d) { return api('/platform/tenants/' + id + '/actions', { method: 'POST', body: { action: 'upgrade', planId: d.planId, months: d.months, reason: d.reason } }); } }); if (rr) { toast('套餐已更新'); reload(); } return; }
        var res = await promptAction(({ suspend: '停用租户', enable: '启用租户', trash: '移入回收站', restore: '恢复租户', destroy: '彻底销毁租户', reset_admin_password: '重置租户管理员密码' }[action] || action), action === 'destroy' ? '彻底销毁不可恢复，将删除该租户的用户、角色、记录与配置。' : (action === 'restore' ? '恢复后租户回到正常状态。' : '操作会写入不可修改的审计日志。'), { danger: ['trash', 'destroy', 'suspend'].indexOf(action) >= 0, submitLabel: '确认执行', confirmName: action === 'destroy' ? t.name : '', confirmPlaceholder: '输入租户名称确认', onConfirm: async function (x) { return api('/platform/tenants/' + id + '/actions', { method: 'POST', body: { action: action, reason: x.reason, confirmName: x.confirmName } }); } });
        if (res) { if (action === 'reset_admin_password') { openInfo('管理员密码已重置', '<p>新密码仅显示一次：</p><div class="a-invite-link a-mono">' + esc(res.temporaryPassword) + '</div><p class="a-muted">管理员邮箱：' + esc(res.adminEmail) + '。首次登录必须修改密码，旧会话已失效。</p>'); } else toast('操作成功'); reload(); }
      } catch (e) { toast(errMsg(e), 'fail'); }
    }); });
  }

  /* ---------------- plans / platform admins ---------------- */
  async function renderPlans(root) {
    var data = await api('/platform/plans');
    root.innerHTML = pageHead('套餐管理', '套餐权益与配额只对新购/续费生效', can('platform.plans.create') ? '<button class="a-btn a-btn-primary" id="a-new-plan">＋ 新建套餐</button>' : '') +
      tableHtml([
        { label: '套餐', html: function (r) { return '<b>' + esc(r.name) + '</b><div class="a-faint a-mono">' + esc(r.id) + '</div>'; } },
        { label: '定价', html: function (r) { return esc('¥' + (r.priceMonthCents / 100) + '/月 · ¥' + (r.priceYearCents / 100) + '/年'); } },
        { label: '试用 / 默认', html: function (r) { return esc(r.trialDays + ' 天') + (r.isDefaultTrial ? ' ' + badge('默认试用') : ''); } },
        { label: '配额', html: function (r) { return '<span class="a-json">' + jsonText(r.quotas) + '</span>'; } },
        { label: '使用租户', key: 'tenantCount' }, { label: '状态', html: function (r) { return badge(r.status); } },
        { label: '操作', html: function (r) { return '<div class="a-table-actions">' + (can('platform.plans.edit') ? '<button class="a-btn a-btn-sm" data-plan-edit="' + esc(r.id) + '">编辑</button>' : '') + (can('platform.plans.default') ? '<button class="a-btn a-btn-sm" data-plan-default="' + esc(r.id) + '">设为默认试用</button>' : '') + (can('platform.plans.toggle') ? '<button class="a-btn a-btn-sm" data-plan-toggle="' + esc(r.id) + '">' + (r.status === 'active' ? '下架' : '上架') + '</button>' : '') + (can('platform.plans.edit') ? '<button class="a-btn a-btn-sm a-btn-danger" type="button" data-plan-del="' + esc(r.id) + '">删除</button>' : '') + '</div>'; } }
      ], data.plans || [], '暂无套餐');
    var byId = {}; (data.plans || []).forEach(function (p) { byId[p.id] = p; });
    var fields = [{ key: 'name', label: '套餐名称', required: true }, { key: 'versionKey', label: '版本标识', placeholder: 'free / pro / enterprise' }, { key: 'description', label: '说明', type: 'textarea' }, { key: 'priceMonthCents', label: '月价（分）', type: 'number', default: 0 }, { key: 'priceYearCents', label: '年价（分）', type: 'number', default: 0 }, { key: 'trialDays', label: '默认试用天数', type: 'number', default: 3 }, { key: 'status', label: '状态', type: 'select', options: [['active', '上架'], ['inactive', '下架']] }, { key: 'isDefaultTrial', label: '设为默认试用套餐', type: 'checkbox' }, { key: 'quotas', label: '资源配额（JSON）', type: 'textarea', hint: '例如 {"users":100,"storageMb":1024,"articles":100,"apiCalls":10000,"domains":1}' }, { key: 'features', label: '功能权限集（JSON 数组）', type: 'textarea' }, { key: 'benefits', label: '购买权益说明（JSON 数组）', type: 'textarea' }, { key: 'reason', label: '操作原因', type: 'textarea', required: true }];
    if ($('#a-new-plan')) $('#a-new-plan').addEventListener('click', async function () { var r = await openForm({ title: '新建套餐', fields: fields, submitLabel: '保存', onSubmit: function (d) { try { d.quotas = d.quotas ? JSON.parse(d.quotas) : {}; d.features = d.features ? JSON.parse(d.features) : []; d.benefits = d.benefits ? JSON.parse(d.benefits) : []; } catch (e) { return Promise.reject(Object.assign(new Error('invalid_json'), { code: 'invalid_json' })); } return api('/platform/plans', { method: 'POST', body: d }); } }); if (r) renderRoute('/platform/plans', root); });
    $$('[data-plan-edit]', root).forEach(function (b) { b.addEventListener('click', async function () { var p = byId[b.getAttribute('data-plan-edit')]; var r = await openForm({ title: '编辑套餐 · ' + p.name, fields: fields, values: { name: p.name, versionKey: p.versionKey, description: p.description, priceMonthCents: p.priceMonthCents, priceYearCents: p.priceYearCents, trialDays: p.trialDays, status: p.status, isDefaultTrial: p.isDefaultTrial, quotas: JSON.stringify(p.quotas || {}, null, 2), features: JSON.stringify(p.features || [], null, 2), benefits: JSON.stringify(p.benefits || [], null, 2) }, submitLabel: '保存', onSubmit: function (d) { try { d.quotas = d.quotas ? JSON.parse(d.quotas) : {}; d.features = d.features ? JSON.parse(d.features) : []; d.benefits = d.benefits ? JSON.parse(d.benefits) : []; } catch (e) { return Promise.reject(Object.assign(new Error('invalid_json'), { code: 'invalid_json' })); } return api('/platform/plans/' + p.id, { method: 'PATCH', body: d }); } }); if (r) renderRoute('/platform/plans', root); }); });
    $$('[data-plan-default]', root).forEach(function (b) { b.addEventListener('click', async function () { var r = await promptAction('设为默认试用套餐', '全局仅可有一个默认试用套餐；切换会影响新注册租户。', { submitLabel: '设为默认', onConfirm: function (x) { return api('/platform/plans/' + b.getAttribute('data-plan-default') + '/actions', { method: 'POST', body: { action: 'default', reason: x.reason } }); } }); if (r) { toast('已设为默认试用套餐'); renderRoute('/platform/plans', root); } }); });
    $$('[data-plan-toggle]', root).forEach(function (b) { b.addEventListener('click', async function () { var r = await promptAction('切换套餐上下架', '下架前会校验未完成订单；已开通租户不受影响。', { submitLabel: '确认', onConfirm: function (x) { return api('/platform/plans/' + b.getAttribute('data-plan-toggle') + '/actions', { method: 'POST', body: { action: 'toggle', reason: x.reason } }); } }); if (r) { toast('已更新'); renderRoute('/platform/plans', root); } }); });
    $$('[data-plan-del]', root).forEach(function (b) { b.addEventListener('click', async function () { var r = await promptAction('删除套餐', '仅未被租户使用且不影响默认试用套餐时可删除；删除前请确认已下架并迁移租户。', { danger: true, submitLabel: '确认删除', onConfirm: function (x) { return api('/platform/plans/' + b.getAttribute('data-plan-del'), { method: 'DELETE', body: { reason: x.reason } }); } }); if (r) { toast('套餐已删除'); renderRoute('/platform/plans', root); } }); });
  }
  async function renderAdmins(root) {
    var data = await api('/platform/admins'); var roles = []; if (can('platform.roles.view')) { try { roles = (await api('/roles?scope=platform')).roles || []; } catch (e) {} }
    var me = state.me;
    var superUser = !!state.me.isSuper;
    root.innerHTML = pageHead('平台管理员', '仅超级管理员可新增/删除；最后一个超级管理员不可禁用或降级', (superUser && can('platform.admins.create') && roles.length) ? '<button class="a-btn a-btn-primary" id="a-new-admin">＋ 新增管理员</button>' : '<button class="a-btn" disabled title="当前账号无新增权限或缺少角色目录">＋ 新增管理员</button>') +
      tableHtml([
        { label: '姓名', html: function (r) { return '<b>' + esc(r.name) + '</b><div class="a-faint">' + esc(r.email) + '</div>'; } },
        { label: '角色', key: 'roleName' }, { label: '状态', html: function (r) { return badge(r.status); } }, { label: '最后登录', html: function (r) { return esc(fmtTime(r.lastLoginAt)); } },
        { label: '操作', html: function (r) { var selfId = (state.me && state.me.userId) || (state.me && state.me.user && state.me.user.id); var isSelf = r.id === selfId; return '<div class="a-table-actions">' + (can('platform.admins.edit') && roles.length ? '<button class="a-btn a-btn-sm" data-admin-edit="' + esc(r.id) + '">编辑</button>' : '') + (!isSelf && can('platform.admins.reset_password') ? '<button class="a-btn a-btn-sm" data-admin-action="reset_password" data-id="' + esc(r.id) + '">重置密码</button>' : '') + (!isSelf && can('platform.admins.force_logout') ? '<button class="a-btn a-btn-sm" data-admin-action="force_logout" data-id="' + esc(r.id) + '">强制下线</button>' : '') + (!isSelf && can('platform.admins.toggle') ? (r.status === 'active' ? '<button class="a-btn a-btn-sm a-btn-danger" data-admin-action="toggle" data-id="' + esc(r.id) + '">禁用</button>' : '<button class="a-btn a-btn-sm" data-admin-action="toggle" data-id="' + esc(r.id) + '">启用</button>') : '') + ((superUser && can('platform.admins.delete') && !isSelf && !roles.some(function (x) { return x.id === r.roleId && x.roleKey === 'super_admin'; })) ? '<button class="a-btn a-btn-sm a-btn-danger" type="button" data-admin-delete="' + esc(r.id) + '">删除</button>' : '') + '</div>'; } }
      ], data.admins || [], '暂无管理员');
    var byId = {}; (data.admins || []).forEach(function (a) { byId[a.id] = a; });
    async function openAdminForm(a) {
      var adminFields = [{ key: 'name', label: '姓名', required: true }, { key: 'email', label: '邮箱', type: 'email', required: true, hint: '用于登录与通知，可随时修改' }, { key: 'phone', label: '手机号' }, { key: 'roleId', label: '角色', type: 'select', options: assignableRoleOptions(roles, true, a ? a.roleId : ''), required: true }];
      if (!a) adminFields.push({ key: 'password', label: '初始密码（留空自动生成）', type: 'password', hint: '至少 8 位，包含大小写字母、数字、符号中的三类' });
      adminFields.push({ key: 'reason', label: '操作原因', type: 'textarea', required: true });
      var r = await openForm({
        title: a ? '编辑管理员 · ' + a.name : '新增平台管理员',
        fields: adminFields,
        values: a ? { name: a.name, email: a.email, phone: a.phone || '', roleId: a.roleId } : {},
        submitLabel: '保存',
        onSubmit: function (d) { if (a) return api('/platform/admins/' + a.id, { method: 'PATCH', body: { name: d.name, email: d.email, phone: d.phone, roleId: d.roleId, reason: d.reason } }); return api('/platform/admins', { method: 'POST', body: d }); }
      });
      if (r) { if (r.token) await adoptSessionToken(r.token); if (r.temporaryPassword) openInfo('管理员创建成功', '<p>初始密码仅显示一次：</p><div class="a-invite-link a-mono">' + esc(r.temporaryPassword) + '</div>'); renderRoute('/platform/admins', root); }
    }
    if ($('#a-new-admin') && superUser) $('#a-new-admin').addEventListener('click', function () { openAdminForm(null); });
    $$('[data-admin-edit]', root).forEach(function (b) { b.addEventListener('click', function () { openAdminForm(byId[b.getAttribute('data-admin-edit')]); }); });
    $$('[data-admin-action]', root).forEach(function (b) { b.addEventListener('click', async function () { var id = b.getAttribute('data-id'); var action = b.getAttribute('data-admin-action'); var r = await promptAction(({ reset_password: '重置管理员密码', toggle: '切换管理员状态', force_logout: '强制管理员下线' }[action]), '操作将写入平台审计日志。', { danger: action !== 'reset_password', submitLabel: '确认', onConfirm: function (x) { return api('/platform/admins/' + id + '/actions', { method: 'POST', body: { action: action, reason: x.reason } }); } }); if (r) { if (action === 'reset_password') openInfo('密码已重置', '<p>临时密码仅显示一次：</p><div class="a-invite-link a-mono">' + esc(r.temporaryPassword) + '</div>'); else toast('操作成功'); renderRoute('/platform/admins', root); } }); });
    $$('[data-admin-delete]', root).forEach(function (b) { b.addEventListener('click', async function () { var r = await promptAction('删除平台管理员', '删除后该管理员将立即失去后台访问权限，操作不可恢复。', { danger: true, submitLabel: '确认删除', onConfirm: function (x) { return api('/platform/admins/' + b.getAttribute('data-admin-delete'), { method: 'DELETE', body: { reason: x.reason } }); } }); if (r) { toast('管理员已删除'); renderRoute('/platform/admins', root); } }); });
  }

  /* ---------------- roles / permissions matrix ---------------- */
  async function renderRoles(root, scope) {
    var data = await api('/roles?scope=' + scope); var allRoles = data.roles || [];
    var rq = state.query || new URLSearchParams(); var rPage = Math.max(1, Number(rq.get('page')) || 1); var rSize = Number(rq.get('pageSize')) || 20; if ([10, 20, 50, 100].indexOf(rSize) < 0) rSize = 20;
    var rPages = Math.max(1, Math.ceil(allRoles.length / rSize)); rPage = Math.min(rPage, rPages);
    var roles = allRoles.slice((rPage - 1) * rSize, rPage * rSize);
    function rolesGo(nq) { var pr = new URLSearchParams(); pr.set('page', String((nq && nq.page) || 1)); pr.set('pageSize', String((nq && nq.pageSize) || rSize)); navigate((scope === 'platform' ? '/platform/roles' : '/tenant/roles') + '?' + pr.toString()); }
    var rolePerms = scope === 'platform' ? { create: 'platform.roles.create', edit: 'platform.roles.edit', perms: 'platform.roles.permissions', toggle: 'platform.roles.edit', del: 'platform.roles.delete' } : { create: 'tenant.roles.create', edit: 'tenant.roles.edit', perms: 'tenant.roles.permissions', members: 'tenant.roles.members', toggle: 'tenant.roles.toggle', del: 'tenant.roles.delete' };
    root.innerHTML = pageHead(scope === 'platform' ? '平台角色配置' : '角色列表', scope === 'platform' ? '内置平台角色与自定义角色；支持继承与按钮级权限' : '租户角色管理；内置角色不可删除，仅可有限编辑', can(rolePerms.create) ? '<button class="a-btn a-btn-primary" id="a-new-role">＋ 新建角色</button>' : '') +
      tableHtml([
        { label: '角色', html: function (r) { return '<b>' + esc(r.name) + '</b>' + (r.builtin ? ' ' + badge('内置') : '') + '<div class="a-faint">' + esc(r.description || '') + '</div>'; } },
        { label: '权限数', key: 'permCount' }, { label: '成员', key: 'memberCount' }, { label: '状态', html: function (r) { return badge(r.status); } },
        { label: '操作', html: function (r) { return '<div class="a-table-actions">' + (can(rolePerms.edit) ? '<button class="a-btn a-btn-sm" data-role-edit="' + esc(r.id) + '">编辑</button>' : '') + (can(rolePerms.perms) ? '<button class="a-btn a-btn-sm" data-role-perms="' + esc(r.id) + '">权限配置</button>' : '') + (scope === 'tenant' && can(rolePerms.members) ? '<button class="a-btn a-btn-sm" data-role-members="' + esc(r.id) + '">成员管理</button>' : '') + (can(rolePerms.toggle) ? '<button class="a-btn a-btn-sm" data-role-toggle="' + esc(r.id) + '">' + (r.status === 'active' ? '停用' : '启用') + '</button>' : '') + (!r.builtin && can(rolePerms.del) ? '<button class="a-btn a-btn-sm a-btn-danger" data-role-delete="' + esc(r.id) + '">删除</button>' : '') + '</div>'; } }
      ], roles, '暂无角色') +
      '<div class="a-pager-mini" data-role-pager><span>共 <b>' + allRoles.length + '</b> 条 · 第 <b>' + rPage + '</b> / ' + rPages + ' 页</span><span class="spacer"></span>' +
      '<select class="a-select a-inline" data-role-page-size>' + selectOpts([[10, '10 条/页'], [20, '20 条/页'], [50, '50 条/页'], [100, '100 条/页']], rSize) + '</select>' +
      '<button class="a-btn a-btn-sm" data-role-prev' + (rPage <= 1 ? ' disabled' : '') + '>上一页</button><button class="a-btn a-btn-sm" data-role-next' + (rPage >= rPages ? ' disabled' : '') + '>下一页</button>' +
      '<input class="a-input a-inline" data-role-jump type="number" min="1" max="' + rPages + '" value="' + rPage + '" aria-label="跳转页码"><button class="a-btn a-btn-sm" data-role-jump-go>跳转</button></div>';
    var byId = {}; roles.forEach(function (r) { byId[r.id] = r; });
    var rps = $('[data-role-page-size]', root); if (rps) rps.addEventListener('change', function () { rolesGo({ page: 1, pageSize: Number(this.value) }); });
    var rprev = $('[data-role-prev]', root); if (rprev) rprev.addEventListener('click', function () { if (rPage > 1) rolesGo({ page: rPage - 1 }); });
    var rnext = $('[data-role-next]', root); if (rnext) rnext.addEventListener('click', function () { if (rPage < rPages) rolesGo({ page: rPage + 1 }); });
    var rjumpGo = $('[data-role-jump-go]', root); if (rjumpGo) rjumpGo.addEventListener('click', function () { rolesGo({ page: Math.max(1, Math.min(rPages, Number($('[data-role-jump]', root).value) || 1)) }); });
    var rjump = $('[data-role-jump]', root); if (rjump) rjump.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (rjumpGo) rjumpGo.click(); } });
    if ($('#a-new-role')) $('#a-new-role').addEventListener('click', async function () { var r = await openForm({ title: '新建角色', fields: [{ key: 'name', label: '角色名称', required: true }, { key: 'parentId', label: '父角色（继承）', type: 'select', options: [['', '无（不继承）']].concat(allRoles.filter(function (x) { return x.status === 'active'; }).map(function (x) { return [x.id, x.name]; })), hint: '可选；子角色自动拥有父角色全部权限' }, { key: 'description', label: '描述', type: 'textarea' }, { key: 'reason', label: '操作原因', type: 'textarea', required: true }], submitLabel: '创建', onSubmit: function (d) { return api('/roles', { method: 'POST', body: { scope: scope, name: d.name, parentId: d.parentId, description: d.description, reason: d.reason } }); } }); if (r) renderRoute(scope === 'platform' ? '/platform/roles' : '/tenant/roles', root); });
    $$('[data-role-edit]', root).forEach(function (b) { b.addEventListener('click', async function () { var role = byId[b.getAttribute('data-role-edit')]; var descendants = {}; (function walk(pid) { allRoles.forEach(function (x) { if (x.parentId === pid && !descendants[x.id]) { descendants[x.id] = true; walk(x.id); } }); })(role.id); var r = await openForm({ title: '编辑角色 · ' + role.name, fields: [{ key: 'name', label: '角色名称', required: true }, { key: 'parentId', label: '父角色', type: 'select', options: [{ value: '', label: '无（不继承）' }].concat(allRoles.filter(function (x) { return x.id !== role.id && !descendants[x.id] && (x.status === 'active' || x.id === role.parentId); }).map(function (x) { return [x.id, x.name]; })) }, { key: 'description', label: '角色描述', type: 'textarea' }, { key: 'reason', label: '操作原因', type: 'textarea', required: true }], values: { name: role.name, parentId: role.parentId, description: role.description || '' }, submitLabel: '保存', onSubmit: function (d) { return api('/roles/' + role.id, { method: 'PATCH', body: { name: d.name, parentId: d.parentId, description: d.description, reason: d.reason } }); } }); if (r) renderRoute(scope === 'platform' ? '/platform/roles' : '/tenant/roles', root); }); });
    $$('[data-role-perms]', root).forEach(function (b) { b.addEventListener('click', function () { openPermissionEditor(b.getAttribute('data-role-perms'), scope, byId[b.getAttribute('data-role-perms')]).catch(function (e) { toast(errMsg(e), 'fail'); }); }); });
    $$('[data-role-members]', root).forEach(function (b) { b.addEventListener('click', function () { openRoleMembers(b.getAttribute('data-role-members'), byId[b.getAttribute('data-role-members')]).catch(function (e) { toast(errMsg(e), 'fail'); }); }); });
    $$('[data-role-toggle]', root).forEach(function (b) { b.addEventListener('click', async function () { var r = await promptAction('切换角色状态', '停用后不可分配给新用户，已有成员权限立即失效。', { danger: true, submitLabel: '确认', onConfirm: function (x) { return api('/roles/' + b.getAttribute('data-role-toggle') + '/actions', { method: 'POST', body: { action: 'toggle', reason: x.reason } }); } }); if (r) { toast('已更新'); renderRoute(scope === 'platform' ? '/platform/roles' : '/tenant/roles', root); } }); });
    $$('[data-role-delete]', root).forEach(function (b) { b.addEventListener('click', async function () { var role = byId[b.getAttribute('data-role-delete')]; var r = await promptAction('删除角色 · ' + role.name, '有成员绑定时禁止删除，请先迁移成员。', { danger: true, submitLabel: '删除', onConfirm: function (x) { return api('/roles/' + role.id, { method: 'DELETE', body: { reason: x.reason } }); } }); if (r) { toast('已删除'); renderRoute(scope === 'platform' ? '/platform/roles' : '/tenant/roles', root); } }); });
  }
  async function openRoleMembers(roleId, role) {
    var members = (await api('/roles/' + roleId + '/members')).members || []; var allUsers = [];
    var locked = role && role.roleKey === 'tenant_admin'; var roleInactive = role && role.status !== 'active';
    var existingMemberIds = {}; members.forEach(function (m) { if (m.hasLink || m.isPrimary) existingMemberIds[m.id] = 1; });
    if (!locked) {
      try {
        var cursorPage = 1, pages = 1;
        do {
          var listData = await api('/tenant/users?page=' + cursorPage + '&pageSize=100');
          allUsers = allUsers.concat(listData.users || []);
          pages = Math.max(1, Number(listData.pages) || 1);
          cursorPage += 1;
        } while (cursorPage <= pages && cursorPage <= 100);
      } catch (e) {}
    }
    allUsers = allUsers.filter(function (u) { return u.status === 'active' && !existingMemberIds[u.id]; });
    var html = (locked ? '<div class="a-error">内置租户管理员角色的成员入口已锁定，请通过用户列表调整管理员角色。</div>' : roleInactive ? '<div class="a-error">角色已停用，无法新增成员；可移除已有附加成员。</div>' : '<div class="a-field"><label>添加成员</label><div class="a-actions"><select class="a-select a-inline" id="a-member-user">' + selectOpts(allUsers.map(function (u) { return [u.id, u.nickname + ' · ' + u.email]; })) + '</select><button type="button" class="a-btn" id="a-member-add">添加</button></div></div>') + tableHtml([{ label: '成员', html: function (r) { return '<b>' + esc(r.nickname) + '</b>' + (r.isPrimary ? ' <span class="a-badge">主角色</span>' : '') + (r.isTemporary ? ' <span class="a-badge warn">临时授权</span>' : '') + '<div class="a-faint">' + esc(r.email) + '</div>'; } }, { label: '状态', html: function (r) { return badge(r.status); } }, { label: '操作', html: function (r) { return (locked || r.isPrimary || r.isTemporary) ? '—' : '<button class="a-btn a-btn-sm a-btn-danger" data-member-del="' + esc(r.id) + '">移除</button>'; } }], members, '暂无成员') + '<div id="a-member-err" class="a-error" hidden></div>';
    var root = openModal({ title: '成员管理 · ' + role.name, body: html, wide: true, footer: '<button type="button" class="a-btn" data-modal-close>关闭</button>' });
    if ($('#a-member-add', root)) $('#a-member-add', root).addEventListener('click', async function () { try { await api('/roles/' + roleId + '/members', { method: 'POST', body: { userId: $('#a-member-user', root).value, action: 'add', reason: '角色成员管理' } }); toast('已添加'); closeModal(); openRoleMembers(roleId, role).catch(function (e) { toast(errMsg(e), 'fail'); }); } catch (e) { var el = $('#a-member-err', root); el.hidden = false; el.textContent = errMsg(e); } });
    $$('[data-member-del]', root).forEach(function (b) { b.addEventListener('click', async function () { try { await api('/roles/' + roleId + '/members', { method: 'POST', body: { userId: b.getAttribute('data-member-del'), action: 'remove', reason: '角色成员管理' } }); toast('已移除'); closeModal(); openRoleMembers(roleId, role).catch(function (e) { toast(errMsg(e), 'fail'); }); } catch (e) { var el = $('#a-member-err', root); el.hidden = false; el.textContent = errMsg(e); } }); });
  }

  async function openPermissionEditor(roleId, scope, role) {
    if (!role) {
      try { var roleList = (await api('/roles?scope=' + scope)).roles || []; role = roleList.filter(function (r) { return r.id === roleId; })[0]; } catch (e) {}
    }
    var roleVersion = role ? Number(role.updatedAt || 0) : 0;
    var perms = (await api('/permissions?scope=' + scope)).permissions || []; var cur = (await api('/roles/' + roleId + '/permissions')).permissions || []; var curMap = {}; cur.forEach(function (p) { curMap[p.key] = p.dataScope; });
    var groups = {}; perms.forEach(function (p) { (groups[p.module] = groups[p.module] || []).push(p); });
    var locked = role && ['super_admin', 'tenant_admin'].indexOf(role.roleKey) >= 0;
    var body = '<p class="a-muted">按钮级权限矩阵；每个权限项标注接口与数据范围。白名单外的权限服务端会拒绝。</p>';
    if (locked) body += '<div class="a-error">该内置管理员角色被锁定，不可修改权限。</div>';
    Object.keys(groups).forEach(function (mod) {
      body += '<div class="a-matrix-group"><h4>' + esc(mod) + '</h4>' + groups[mod].map(function (p) {
        return '<div class="a-matrix-row"><label class="a-check"><input type="checkbox" data-perm-key="' + esc(p.key) + '"' + (curMap[p.key] || locked ? ' checked' : '') + (locked ? ' disabled' : '') + '><span class="meta"><b>' + esc(p.label) + '</b><small>' + esc(p.method || '') + ' ' + esc(p.apiPath || '') + (p.highRisk ? ' · 高风险' : '') + '</small></span></label><select class="a-select" data-perm-scope="' + esc(p.key) + '"' + (locked ? ' disabled' : '') + '>' + selectOpts(scope === 'platform' ? [['platform', '全平台']] : [['tenant', '全租户'], ['category', '指定栏目'], ['group', '指定用户组'], ['self', '仅本人']], curMap[p.key] || (scope === 'platform' ? 'platform' : 'tenant')) + '</select></div>';
      }).join('') + '</div>';
    });
    body += '<div class="a-field"><label>修改原因 <span class="req">*</span></label><textarea class="a-textarea" id="a-perm-reason" placeholder="请填写修改原因，将写入审计日志"></textarea></div><div id="a-perm-error" class="a-error" hidden></div>';
    var root = openModal({ title: '权限配置 · ' + (role ? role.name : roleId), body: body, wide: true, footer: '<button type="button" class="a-btn" data-modal-close>取消</button><button type="button" class="a-btn a-btn-primary" id="a-perm-save"' + (locked ? ' disabled' : '') + '>保存并生效</button>' });
    $('#a-perm-save', root).addEventListener('click', async function () {
      var reasonEl = $('#a-perm-reason', root); var permReason = reasonEl ? reasonEl.value.trim() : ''; var errEl = $('#a-perm-error', root);
      if (errEl) errEl.hidden = true;
      if (!permReason) { if (errEl) { errEl.hidden = false; errEl.textContent = '请填写修改原因'; } if (reasonEl) reasonEl.focus(); return; }
      var list = []; $$('[data-perm-key]', root).forEach(function (cb) { if (!cb.checked) return; var key = cb.getAttribute('data-perm-key'); var sel = $('[data-perm-scope="' + key + '"]', root); list.push({ key: key, dataScope: sel ? sel.value : (scope === 'platform' ? 'platform' : 'tenant') }); });
      try { await api('/roles/' + roleId + '/permissions', { method: 'PUT', body: { permissions: list, reason: permReason, expectedUpdatedAt: roleVersion } }); closeModal(); toast('权限已更新，相关用户刷新后生效'); renderRoute(scope === 'platform' ? '/platform/permissions' : '/tenant/permissions', ctx.contentRoot); } catch (e) { toast(errMsg(e), 'fail'); }
    });
  }
  async function renderPermissionMatrix(root, scope) {
    scope = scope === 'platform' ? 'platform' : 'tenant';
    var baseRoute = scope === 'platform' ? '/platform/permissions' : '/tenant/permissions';
    var roles = (await api('/roles?scope=' + scope)).roles || []; var params = state.query || new URLSearchParams(); var selected = params.get('role') || (roles[0] && roles[0].id) || '';
    root.innerHTML = pageHead(scope === 'platform' ? '平台权限矩阵' : '租户权限矩阵', '按功能模块分组；每个权限可配置数据范围与对应后端接口') + '<div class="a-card"><div class="a-toolbar"><label class="a-muted">角色</label><select class="a-select a-inline" id="a-matrix-role">' + selectOpts(roles.map(function (r) { return [r.id, r.name + (r.builtin ? '（内置）' : '')]; }), selected) + '</select><button class="a-btn a-btn-primary" id="a-matrix-open">打开权限配置</button></div><p class="a-muted">内置管理员角色的权限被锁定；其他角色可保存到按钮级并设置数据范围。修改后用户刷新或重新登录生效。</p></div>';
    $('#a-matrix-role').addEventListener('change', function () { navigate(baseRoute + '?role=' + encodeURIComponent(this.value)); });
    $('#a-matrix-open').addEventListener('click', function () { var role = roles.filter(function (r) { return r.id === $('#a-matrix-role').value; })[0]; openPermissionEditor($('#a-matrix-role').value, scope, role); });
  }

  function bindGoRoutesIn(root) {
    $$('[data-go-route]', root).forEach(function (b) { b.addEventListener('click', function () { navigate(b.getAttribute('data-go-route')); }); });
  }
  function quotaSummary(quotas, maxKeys) {
    var labels = { users: '用户', storageMb: '存储MB', articles: '文章', apiCalls: 'API 调用', domains: '域名', projects: '项目', mediaMb: '媒体MB', databases: '数据库', bandwidthGb: '带宽GB' };
    var q = quotas && typeof quotas === 'object' ? quotas : {};
    var keys = Object.keys(q);
    if (!keys.length) return '<span class="a-faint">未设置</span>';
    if (maxKeys && keys.length > maxKeys) keys = keys.slice(0, maxKeys);
    return keys.map(function (k) { return '<span class="a-quota-chip"><b>' + esc(labels[k] || k) + '</b> ' + esc(String(q[k])) + '</span>'; }).join(' ');
  }
  async function renderSystemHub(root, isPlatform) {
    var me = state.me || {};
    var groups = isPlatform ? [
      { title: '账号与权限体系', items: [
        { route: '/platform/admins', title: '平台管理员', desc: '创建、编辑、重置密码、启停与强制下线', perm: 'platform.admins.view' },
        { route: '/platform/roles', title: '平台角色配置', desc: '角色继承、启停、成员与删除保护', perm: 'platform.roles.view' },
        { route: '/platform/permissions', title: '平台权限矩阵', desc: '按钮级权限与数据范围配置', perm: 'platform.roles.view' },
        { route: '/platform/menus', title: '平台菜单管理', desc: '导航标签、图标、路径、权限与排序', perm: 'platform.roles.view' }
      ]},
      { title: '租户与配额', items: [
        { route: '/platform/tenants', title: '租户管理', desc: '租户资料、管理员、套餐、状态与支持模式', perm: 'platform.tenants.view' },
        { route: '/platform/tenant-trash', title: '租户回收站', desc: '恢复或彻底销毁被回收租户', perm: 'platform.tenants.view' },
        { route: '/platform/quotas', title: '配额管理中心', desc: '套餐配额与租户配额可视化配置、同步', perm: 'platform.plans.view' }
      ]},
      { title: '计费与安全运维', items: [
        { route: '/platform/plans', title: '套餐管理', desc: '套餐定价、试用、配额与上下架', perm: 'platform.plans.view' },
        { route: '/platform/security', title: '全局安全配置', desc: '安全策略、登录、审计与访问控制', perm: 'platform.security.view' },
        { route: '/platform/audit', title: '全局审计日志', desc: '不可修改的操作与导出审计', perm: 'platform.audit.view' },
        { route: '/platform/ops', title: '运维监控', desc: '平台运行状态与任务', perm: 'platform.ops.view' }
      ]}
    ] : [
      { title: '系统设置', items: [
        { route: '/tenant/site', title: '站点基础信息', desc: '站点名称、Logo、备案、主题与导航', perm: 'tenant.site.view' },
        { route: '/tenant/security', title: '登录与安全设置', desc: '登录方式、密码策略、会话与域名跳转', perm: 'tenant.security.view' },
        { route: '/tenant/seo', title: '内容与 SEO 设置', desc: '发布规则、标题描述、sitemap、robots、RSS', perm: 'tenant.seo.view' },
        { route: '/tenant/integrations', title: '第三方服务', desc: '存储、邮件、统计与支付服务', perm: 'tenant.integrations.view' }
      ]},
      { title: '用户、角色与权限', items: [
        { route: '/tenant/users', title: '用户管理', desc: '创建、修改、角色、禁言、封禁、审计', perm: 'tenant.users.view' },
        { route: '/tenant/roles', title: '角色管理', desc: '角色列表、成员、继承与启停', perm: 'tenant.roles.view' },
        { route: '/tenant/permissions', title: '权限管理', desc: '按模块配置按钮权限与数据范围', perm: 'tenant.roles.view' },
        { route: '/tenant/menus', title: '菜单管理', desc: '控制后台侧栏菜单显示与层级', perm: 'tenant.menus.view' },
        { route: '/tenant/temp-grants', title: '临时授权', desc: '临时角色/权限与有效期管理', perm: 'tenant.temp_grants.view' }
      ]},
      { title: '配额与订阅', items: [
        { route: '/tenant/quotas', title: '配额与用量', desc: '用户、文章、存储、API 配额与实时用量', perm: 'tenant.dashboard.view' },
        { route: '/tenant/subscription', title: '订阅与账单', desc: '套餐、续费、升级、取消到期', perm: 'tenant.subscription.view' },
        { route: '/tenant/audit', title: '租户操作日志', desc: '不可修改的操作审计与导出', perm: 'tenant.audit.view' },
        { route: '/tenant/backups', title: '数据备份与恢复', desc: '租户数据备份与恢复', perm: 'tenant.backups.view' }
      ]}
    ];
    var html = pageHead(isPlatform ? '平台系统管理中心' : '租户系统管理中心', '统一管理' + (isPlatform ? '平台' : '租户') + '的系统设置、菜单、权限、配额、角色、租户与用户；所有操作均受服务端权限校验与审计保护');
    var shown = 0;
    groups.forEach(function (g) {
      var items = g.items.filter(function (it) { return !it.perm || can(it.perm); });
      if (!items.length) return;
      shown += items.length;
      html += '<div class="a-card sys-hub-group"><h2>' + esc(g.title) + '</h2><div class="a-quick-grid">' + items.map(function (it) {
        return '<button class="a-quick sys-hub-card" type="button" data-go-route="' + esc(it.route) + '"><b>' + esc(it.title) + '</b><span>' + esc(it.desc) + '</span></button>';
      }).join('') + '</div></div>';
    });
    if (!shown) html += '<div class="a-card a-empty">当前账号没有可进入的系统管理子页面。</div>';
    root.innerHTML = html;
    bindGoRoutesIn(root);
  }
  async function renderPlatformMenus(root) {
    var data = await api('/menus?scope=platform'); var menus = data.menus || [];
    var editable = can('platform.roles.edit');
    root.innerHTML = pageHead('平台菜单管理', '管理平台后台导航菜单的标签、图标、路径、所需权限、排序、显示与启用状态；修改后刷新菜单生效') +
      '<div class="a-card"><div class="a-actions" style="margin-bottom:8px"><button class="a-btn" id="plat-menu-refresh" type="button">刷新列表</button></div>' +
      tableHtml([{ label: '标签', html: function (r) { return '<b>' + esc(r.icon || '') + ' ' + esc(r.label) + '</b><div class="a-faint a-mono">' + esc(r.key) + '</div>'; } }, { label: '路径', html: function (r) { return '<span class="a-mono">' + esc(r.path || '—') + '</span>'; } }, { label: '权限', html: function (r) { return '<span class="a-mono">' + esc(r.permission || '—') + '</span>'; } }, { label: '排序', key: 'sortOrder' }, { label: '显示', html: function (r) { return r.visible ? badge('active') : badge('disabled'); } }, { label: '状态', html: function (r) { return badge(r.status); } }, { label: '操作', html: function (r) { return editable ? '<button class="a-btn a-btn-sm" type="button" data-platform-menu-edit="' + esc(r.id) + '">编辑</button>' : '—'; } }], menus, '暂无平台菜单') + '</div>';
    $('#plat-menu-refresh').addEventListener('click', function () { renderRoute('/platform/menus', ctx.contentRoot); });
    $$('[data-platform-menu-edit]', root).forEach(function (b) { b.addEventListener('click', async function () {
      var m = menus.filter(function (x) { return x.id === b.getAttribute('data-platform-menu-edit'); })[0]; if (!m) return;
      var r = await openForm({ title: '编辑平台菜单 · ' + m.label, fields: [
        { key: 'label', label: '菜单标签', required: true }, { key: 'icon', label: '图标 (字符/emoji)' }, { key: 'path', label: '路由路径' }, { key: 'permission', label: '所需权限标识' },
        { key: 'sortOrder', label: '排序值（越小越靠前）', type: 'number', default: m.sortOrder }, { key: 'status', label: '启用状态', type: 'select', options: [['active', '启用'], ['disabled', '停用']] }, { key: 'visible', label: '默认显示', type: 'checkbox' }, { key: 'reason', label: '修改原因', type: 'textarea', required: true }
      ], values: { label: m.label, icon: m.icon, path: m.path, permission: m.permission, sortOrder: m.sortOrder, status: m.status, visible: m.visible }, submitLabel: '保存菜单', onSubmit: function (d) { return api('/menus/' + m.id, { method: 'PATCH', body: d }); } });
      if (r) { toast('菜单已更新，刷新后生效'); await refreshSession(); renderRoute('/platform/menus', ctx.contentRoot); refreshAdminBar(); }
    }); });
  }
  async function renderPlatformQuotas(root) {
    var plans = []; if (can('platform.plans.view')) { try { plans = (await api('/platform/plans')).plans || []; } catch (e) {} }
    var tenants = []; var quotaPages = 1, quotaFailed = false;
    try { for (var p = 1; p <= quotaPages && p <= 100; p++) { var d = await api('/platform/tenants?pageSize=100&page=' + p); quotaPages = Math.max(1, Number(d.pages || 1)); tenants = tenants.concat(d.tenants || d.rows || []); } } catch (e) { quotaFailed = true; }
    var canPlan = can('platform.plans.edit'); var canTenant = can('platform.tenants.edit');
    var quotaHint = quotaPages > 100 ? ' · 租户数超过 10000，仅加载前 10000 条' : (quotaFailed ? ' · 部分租户加载失败，请稍后重试' : '');
    var html = pageHead('配额管理中心', '统一查看与配置套餐配额、租户配额；保存后立即生效并写入平台审计日志' + quotaHint) +
      '<div class="a-card"><h2>套餐配额</h2>' + tableHtml([
        { label: '套餐', html: function (r) { return '<b>' + esc(r.name) + '</b><div class="a-faint a-mono">' + esc(r.id) + '</div>'; } },
        { label: '状态', html: function (r) { return badge(r.status); } },
        { label: '配额配置', html: function (r) { return quotaSummary(r.quotas, 12); } },
        { label: '操作', html: function (r) { return canPlan ? '<button class="a-btn a-btn-sm" type="button" data-quota-plan-edit="' + esc(r.id) + '">编辑配额</button>' : '—'; } }
      ], plans, '暂无套餐') + '</div>' +
      '<div class="a-card"><h2>租户配额</h2>' + tableHtml([
        { label: '租户', html: function (r) { return '<b>' + esc(r.name) + '</b><div class="a-faint">' + esc(r.domain || '—') + '</div>'; } },
        { label: '状态', html: function (r) { return badge(r.status); } },
        { label: '套餐', key: 'planName' },
        { label: '当前配额', html: function (r) { return quotaSummary(r.quotas, 12); } },
        { label: '操作', html: function (r) { return canTenant ? '<button class="a-btn a-btn-sm" type="button" data-quota-tenant-edit="' + esc(r.id) + '">编辑配额</button>' + (can('platform.plans.view') ? ' <button class="a-btn a-btn-sm" type="button" data-quota-tenant-sync="' + esc(r.id) + '">同步套餐配额</button>' : '') : '—'; } }
      ], tenants, '暂无租户') + '</div>';
    root.innerHTML = html;
    $$('[data-quota-plan-edit]', root).forEach(function (b) { b.addEventListener('click', async function () {
      var pl = plans.filter(function (x) { return x.id === b.getAttribute('data-quota-plan-edit'); })[0]; if (!pl) return;
      var r = await openForm({ title: '编辑套餐配额 · ' + pl.name, fields: [{ key: 'quotas', label: '配额（JSON）', type: 'textarea', hint: '例如 {"users":100,"storageMb":1024,"articles":100,"apiCalls":10000,"domains":1}' }, { key: 'reason', label: '修改原因', type: 'textarea', required: true }], values: { quotas: JSON.stringify(pl.quotas || {}, null, 2) }, submitLabel: '保存配额', onSubmit: function (d) { var q; try { q = d.quotas ? JSON.parse(d.quotas) : {}; } catch (e) { return Promise.reject(Object.assign(new Error('invalid_json'), { code: 'invalid_json' })); } if (!q || typeof q !== 'object' || Array.isArray(q)) return Promise.reject(new Error('invalid_quotas')); return api('/platform/plans/' + pl.id, { method: 'PATCH', body: { quotas: q, reason: d.reason } }); } });
      if (r) { toast('套餐配额已保存'); renderRoute('/platform/quotas', ctx.contentRoot); }
    }); });
    $$('[data-quota-tenant-edit]', root).forEach(function (b) { b.addEventListener('click', async function () {
      var t = tenants.filter(function (x) { return x.id === b.getAttribute('data-quota-tenant-edit'); })[0]; if (!t) return;
      var r = await openForm({ title: '编辑租户配额 · ' + t.name, fields: [{ key: 'quotas', label: '租户配额（JSON）', type: 'textarea', hint: '例如 {"users":50,"storageMb":512,"articles":200,"apiCalls":5000,"domains":1}' }, { key: 'reason', label: '修改原因', type: 'textarea', required: true }], values: { quotas: JSON.stringify(t.quotas || {}, null, 2) }, submitLabel: '保存配额', onSubmit: function (d) { var q; try { q = d.quotas ? JSON.parse(d.quotas) : {}; } catch (e) { return Promise.reject(Object.assign(new Error('invalid_json'), { code: 'invalid_json' })); } if (!q || typeof q !== 'object' || Array.isArray(q)) return Promise.reject(new Error('invalid_quotas')); return api('/platform/tenants/' + t.id, { method: 'PATCH', body: { quotas: q, reason: d.reason } }); } });
      if (r) { toast('租户配额已保存'); renderRoute('/platform/quotas', ctx.contentRoot); }
    }); });
    $$('[data-quota-tenant-sync]', root).forEach(function (b) { b.addEventListener('click', async function () {
      var t = tenants.filter(function (x) { return x.id === b.getAttribute('data-quota-tenant-sync'); })[0]; if (!t) return;
      var pl = plans.filter(function (x) { return x.id === t.planId; })[0]; if (!pl) { toast('租户当前套餐不存在', 'fail'); return; }
      var r = await promptAction('同步套餐配额', '将租户配额替换为套餐「' + pl.name + '」的配额配置，是否继续？', { submitLabel: '同步配额', onConfirm: function (x) { return api('/platform/tenants/' + t.id, { method: 'PATCH', body: { quotas: pl.quotas || {}, reason: x.reason } }); } });
      if (r) { toast('已同步套餐配额'); renderRoute('/platform/quotas', ctx.contentRoot); }
    }); });
  }
  async function renderTenantQuotas(root) {
    var d = await api('/overview'); var t = d.tenant || {}; var plansData = await api('/tenant/plans'); var plans = plansData.plans || [];
    var quotas = t.quotas && typeof t.quotas === 'object' ? t.quotas : {};
    var rec = d.recordCounts || {}; var usage = { users: Number(d.users && d.users.total || 0), articles: 0, projects: 0 };
    Object.keys(rec).forEach(function (k) { var totalK = 0; if (rec[k] && typeof rec[k] === 'object') Object.keys(rec[k]).forEach(function (st) { totalK += Number(rec[k][st] || 0); }); else totalK = Number(rec[k] || 0); usage[k] = totalK; if (k === 'articles') usage.articles = totalK; if (k === 'projects') usage.projects = totalK; });
    var labels = { users: '用户数', articles: '文章数', projects: '项目数', storageMb: '存储空间 (MB)', apiCalls: 'API 调用次数', domains: '绑定域名数', mediaMb: '媒体空间 (MB)', databases: '数据库数量' };
    var keys = Object.keys(quotas);
    var cards = keys.length ? keys.map(function (k) {
      var limit = Number(quotas[k]) || 0;
      var known = k === 'users' || k === 'articles' || k === 'projects' || Object.prototype.hasOwnProperty.call(rec, k);
      if (!known) return '<div class="sys-quota-card"><div class="sys-quota-head"><span>' + esc(labels[k] || k) + '</span><b>— / ' + (limit || '∞') + '</b></div><div class="sys-quota-bar"><i style="width:0"></i></div><small>' + esc(k) + ' · 未统计实际用量' + (limit ? '' : ' · 未设置上限') + '</small></div>';
      var used = Number(usage[k] || 0), pct = limit > 0 ? Math.min(100, Math.round(used / limit * 100)) : 0;
      return '<div class="sys-quota-card"><div class="sys-quota-head"><span>' + esc(labels[k] || k) + '</span><b>' + used + ' / ' + (limit || '∞') + '</b></div><div class="sys-quota-bar"><i style="width:' + pct + '%" class="' + (pct >= 90 ? 'is-danger' : pct >= 70 ? 'is-warn' : '') + '"></i></div><small>' + esc(k) + ' · ' + (limit ? pct + '%' : '未设置上限') + '</small></div>';
    }).join('') : '<div class="a-empty">当前租户未设置任何配额上限。</div>';
    var planRows = plans.map(function (p) { return { name: p.name, quotas: p.quotas, status: p.status, isCurrent: p.id === t.planId }; });
    var quotaActions = '';
    if (can('tenant.subscription.view') || can('tenant.subscription.manage')) quotaActions += '<button class="a-btn" data-go-route="/tenant/subscription" type="button">管理订阅</button>';
    if (canAny(['tenant.site.view','tenant.security.view','tenant.seo.view','tenant.integrations.view','tenant.users.view','tenant.roles.view','tenant.menus.view','tenant.temp_grants.view','tenant.audit.view','tenant.backups.view'])) quotaActions += '<button class="a-btn" data-go-route="/tenant/system" type="button">系统管理</button>';
    var html = pageHead('配额与用量', '查看当前套餐配额、实际用量与套餐可选配额；配额由平台或套餐管理配置') +
      '<div class="a-card"><h2>当前套餐</h2><div class="a-detail-grid"><div class="a-kv"><span>套餐</span><b>' + esc(t.planName || '—') + '</b></div><div class="a-kv"><span>状态</span><b>' + badge(t.status) + '</b></div><div class="a-kv"><span>到期时间</span><b>' + esc(fmtTime(t.expiresAt)) + '</b></div><div class="a-kv"><span>自动续费取消</span><b>' + (t.cancelAtPeriodEnd ? '已设置到期取消' : '正常') + '</b></div></div>' + (quotaActions ? '<div class="a-actions" style="margin-top:10px">' + quotaActions + '</div>' : '') + '</div>' +
      '<div class="a-card"><h2>配额用量</h2><div class="sys-quota-grid">' + cards + '</div></div>' +
      '<div class="a-card"><h2>可选套餐配额</h2>' + tableHtml([{ label: '套餐', html: function (r) { return '<b>' + esc(r.name) + '</b>' + (r.isCurrent ? ' <span class="a-badge">当前</span>' : ''); } }, { label: '状态', html: function (r) { return badge(r.status); } }, { label: '配额', html: function (r) { return quotaSummary(r.quotas, 12); } }], planRows, '暂无套餐') + '</div>';
    root.innerHTML = html; bindGoRoutesIn(root);
  }
  /* ---------------- tenant users ---------------- */
  async function renderUsers(root) {
    var userTypeLabels = { reader: '读者', author: '作者', editor: '编辑', admin: '管理员', moderator: '审核员', operator: '运营' };
    var userTypeOptions = [['reader', '读者'], ['author', '作者'], ['editor', '编辑'], ['admin', '管理员'], ['moderator', '审核员'], ['operator', '运营']];
    var q = state.query || new URLSearchParams(); var roles = []; if (can('tenant.roles.view')) { try { roles = (await api('/roles?scope=tenant')).roles || []; } catch (e) {} }
    var tagsData = { tags: [], levels: [] }; if (can('tenant.user_tags.view')) { try { tagsData = await api('/tenant/tags'); } catch (e) {} }
    var tags = tagsData.tags || []; var levels = tagsData.levels || [];
    var uPage = Math.max(1, Number(q.get('page')) || 1); var uSize = Number(q.get('pageSize')) || 20; if ([10, 20, 50, 100].indexOf(uSize) < 0) uSize = 20;
    var qs = new URLSearchParams(); ['q', 'status', 'roleId', 'userType', 'tag', 'muted'].forEach(function (k) { if (q.get(k)) qs.set(k, q.get(k)); }); qs.set('page', String(uPage)); qs.set('pageSize', String(uSize));
    var data = await api('/tenant/users?' + qs.toString());
    if (uPage > Number(data.pages || 1)) { uPage = Math.max(1, Number(data.pages) || 1); qs.set('page', String(uPage)); data = await api('/tenant/users?' + qs.toString()); }
    var users = data.users || []; var uTotal = Number(data.total) || 0, uPages = Math.max(1, Number(data.pages) || 1);
    var invitePage = Math.max(1, Number(q.get('invPage')) || 1); var inviteSize = Number(q.get('invPageSize')) || 10; if ([10, 20, 50].indexOf(inviteSize) < 0) inviteSize = 10;
    var invitesData = { invites: [], total: 0, pages: 1 }; try { invitesData = await api('/tenant/invites?page=' + invitePage + '&pageSize=' + inviteSize); } catch (e) {}
    if (invitePage > Number(invitesData.pages || 1)) { invitePage = Math.max(1, Number(invitesData.pages || 1)); try { invitesData = await api('/tenant/invites?page=' + invitePage + '&pageSize=' + inviteSize); } catch (e) {} }
    var uCan = { create: can('tenant.users.create') && roles.length > 0, invite: can('tenant.users.invite') && roles.length > 0, export: can('tenant.users.export'), edit: can('tenant.users.edit') && roles.length > 0, toggle: can('tenant.users.toggle'), mute: can('tenant.users.mute'), ban: can('tenant.users.ban'), del: can('tenant.users.delete'), batch: can('tenant.users.batch') };
    var userBatchActions = [['disable', '批量停用'], ['enable', '批量启用'], ['mute', '批量禁言（7天）']];
    if (roles.some(function (r) { return r.status === 'active'; })) userBatchActions.push(['assign_role', '批量分配角色']);
    root.innerHTML = pageHead('用户列表', '共 ' + uTotal + ' 名用户 · 创建、邀请、编辑、禁言、封禁、删除与批量处置', (uCan.invite ? '<button class="a-btn" id="a-invite-user">邀请用户</button>' : '') + (uCan.export ? '<button class="a-btn" id="a-export-users">导出 CSV</button>' : '') + (uCan.create ? '<button class="a-btn a-btn-primary" id="a-new-user">＋ 新建用户</button>' : '')) +
      '<div class="a-card"><div class="a-toolbar"><input class="a-input a-inline" id="u-q" aria-label="搜索用户昵称、邮箱、手机号、登录账号或用户ID" placeholder="昵称 / 邮箱 / 手机号 / 登录账号 / ID" value="' + esc(q.get('q') || '') + '"><select class="a-select a-inline" id="u-status" aria-label="按用户状态筛选">' + selectOpts([['', '全部状态'], ['active', '正常'], ['disabled', '已停用'], ['banned', '已封禁']], q.get('status') || '') + '</select><select class="a-select a-inline" id="u-muted" aria-label="按禁言状态筛选">' + selectOpts([['', '全部禁言状态'], ['1', '仅禁言中']], q.get('muted') || '') + '</select><select class="a-select a-inline" id="u-role" aria-label="按角色筛选">' + selectOpts(roleOptions(roles), q.get('roleId') || '', '全部角色') + '</select><select class="a-select a-inline" id="u-type" aria-label="按用户类型筛选">' + selectOpts([['', '全部类型']].concat(userTypeOptions), q.get('userType') || '') + '</select><select class="a-select a-inline" id="u-tag" aria-label="按标签筛选">' + selectOpts(tags.map(function (t) { return [t.name, t.name]; }), q.get('tag') || '', '全部标签') + '</select><button class="a-btn" id="u-search">筛选</button></div>' +
      (uCan.batch ? '<div class="a-toolbar"><label class="a-check"><input type="checkbox" id="u-all"> 全选本页</label><select class="a-select a-inline" id="u-batch-action" aria-label="选择批量操作">' + selectOpts(userBatchActions, 'disable') + '</select><select class="a-select a-inline" id="u-batch-role" aria-label="批量分配的角色" hidden>' + selectOpts(assignableRoleOptions(roles, true), '', '分配角色') + '</select><button class="a-btn" id="u-batch">执行批量操作</button></div>' : '') +
      tableHtml([
        { label: '', html: function (r) { return uCan.batch ? '<input type="checkbox" data-user-check value="' + esc(r.id) + '">' : ''; } },
        { label: '用户', html: function (r) { return '<b>' + esc(r.nickname) + '</b><div class="a-faint">' + esc(r.email) + (r.phone ? ' · ' + esc(r.phone) : '') + '</div>' + (r.loginName ? '<div class="a-faint a-mono">账号：' + esc(r.loginName) + '</div>' : '') + '<div class="a-faint a-mono">' + esc(r.id) + '</div>'; } },
        { label: '角色', html: function (r) { return '<span>' + esc(r.roleName || '—') + '</span><div class="a-faint">' + esc(userTypeLabels[r.userType] || r.userType || '—') + '</div>'; } },
        { label: '状态', html: function (r) { return badge(r.status) + (((r.mutedUntil && Number(r.mutedUntil) > Date.now()) || (!r.mutedUntil && r.muteReason)) ? ' ' + badge('禁言中') : ''); } },
        { label: '标签', html: function (r) { return '<div class="a-chips">' + (r.tags || []).map(function (t) { return '<span class="a-tag">' + esc(t) + '</span>'; }).join('') + '</div>'; } },
        { label: '最近活跃', html: function (r) { return esc(fmtTime(r.lastActiveAt || r.createdAt)); } },
        { label: '操作', html: function (r) { var muted = ((r.mutedUntil && Number(r.mutedUntil) > Date.now()) || (!r.mutedUntil && r.muteReason)); return '<div class="a-table-actions"><button class="a-btn a-btn-sm" data-user-detail="' + esc(r.id) + '">详情</button>' + (uCan.edit ? '<button class="a-btn a-btn-sm" data-user-edit="' + esc(r.id) + '">编辑</button>' : '') + (uCan.toggle && r.status !== 'banned' ? '<button class="a-btn a-btn-sm" data-user-action="toggle" data-id="' + esc(r.id) + '" data-status="' + esc(r.status) + '">' + (r.status === 'active' ? '停用' : '启用') + '</button>' : '') + (uCan.mute ? (muted ? '<button class="a-btn a-btn-sm" data-user-action="unmute" data-id="' + esc(r.id) + '">解除禁言</button>' : '<button class="a-btn a-btn-sm" data-user-action="mute" data-id="' + esc(r.id) + '">禁言</button>') : '') + (uCan.ban ? '<button class="a-btn a-btn-sm" data-user-action="ban" data-id="' + esc(r.id) + '">封禁/解封</button>' : '') + (uCan.del ? '<button class="a-btn a-btn-sm a-btn-danger" data-user-action="delete" data-id="' + esc(r.id) + '">删除</button>' : '') + '</div>'; } }
      ], users, '暂无用户') +
      '<div class="a-pager" data-user-pager><span class="a-pager-info">共 <b>' + uTotal + '</b> 条 · 第 <b>' + uPage + '</b> / ' + uPages + ' 页</span><span class="a-pager-gap"></span>' +
      '<select class="a-select a-inline" id="u-page-size">' + selectOpts([[10, '10 条/页'], [20, '20 条/页'], [50, '50 条/页'], [100, '100 条/页']], uSize) + '</select>' +
      '<button class="a-btn a-btn-sm" id="u-prev"' + (uPage <= 1 ? ' disabled' : '') + '>上一页</button><button class="a-btn a-btn-sm" id="u-next"' + (uPage >= uPages ? ' disabled' : '') + '>下一页</button>' +
      '<input class="a-input a-inline" id="u-jump" type="number" min="1" max="' + uPages + '" value="' + uPage + '" aria-label="跳转页码"><button class="a-btn a-btn-sm" id="u-jump-go">跳转</button></div>';
    var invTotal = Number(invitesData.total || (invitesData.invites || []).length); var invPages = Math.max(1, Number(invitesData.pages || 1));
    root.innerHTML += '<div class="a-card" style="margin-top:14px"><h2>邀请记录</h2>' + tableHtml([
      { label: '邮箱', key: 'email' },
      { label: '角色', html: function (r) { return esc(r.roleName || '—'); } },
      { label: '状态', html: function (r) { return badge(r.status); } },
      { label: '到期时间', html: function (r) { return esc(fmtTime(r.expiresAt)); } },
      { label: '创建时间', html: function (r) { return esc(fmtTime(r.createdAt)); } },
      { label: '操作', html: function (r) { return (uCan.invite && r.status === 'pending') ? '<button class="a-btn a-btn-sm a-btn-danger" data-invite-revoke="' + esc(r.id) + '">撤销</button>' : '—'; } }
    ], invitesData.invites || [], '暂无邀请记录') + '<div class="a-pager" data-invite-pager><span class="a-pager-info">共 <b>' + invTotal + '</b> 条 · 第 <b>' + invitePage + '</b> / ' + invPages + ' 页</span><span class="a-pager-gap"></span><select class="a-select a-inline" id="inv-page-size">' + selectOpts([[10, '10 条/页'], [20, '20 条/页'], [50, '50 条/页']], inviteSize) + '</select><button class="a-btn a-btn-sm" id="inv-prev"' + (invitePage <= 1 ? ' disabled' : '') + '>上一页</button><button class="a-btn a-btn-sm" id="inv-next"' + (invitePage >= invPages ? ' disabled' : '') + '>下一页</button></div></div>';
    function go(nq) { var s = new URLSearchParams(); ['q', 'status', 'roleId', 'userType', 'tag', 'muted'].forEach(function (k) { var v = (nq && nq[k] !== undefined) ? nq[k] : q.get(k); if (v) s.set(k, v); }); s.set('page', String((nq && nq.page) || 1)); s.set('pageSize', String((nq && nq.pageSize) || uSize)); navigate('/tenant/users' + (s.toString() ? '?' + s.toString() : '')); }
    $('#u-page-size').addEventListener('change', function () { go({ pageSize: Number(this.value), page: 1 }); });
    $('#u-prev').addEventListener('click', function () { if (uPage > 1) go({ page: uPage - 1 }); });
    $('#u-next').addEventListener('click', function () { if (uPage < uPages) go({ page: uPage + 1 }); });
    $('#u-jump-go').addEventListener('click', function () { go({ page: Math.max(1, Math.min(uPages, Number($('#u-jump').value) || 1)) }); });
    $('#u-jump').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('#u-jump-go').click(); } });
    $('#u-search').addEventListener('click', function () { go({ q: $('#u-q').value.trim(), status: $('#u-status').value, muted: $('#u-muted').value, roleId: $('#u-role').value, userType: $('#u-type').value, tag: $('#u-tag').value }); });
    ['#u-q', '#u-status', '#u-muted', '#u-role', '#u-type', '#u-tag'].forEach(function (sel) { var el = $(sel); if (el) el.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('#u-search').click(); } }); });
    if ($('#u-batch-action')) {
      var syncBatchRole = function () { var show = $('#u-batch-action').value === 'assign_role'; var roleSel = $('#u-batch-role'); if (roleSel) { roleSel.hidden = !show; roleSel.disabled = !show; } };
      $('#u-batch-action').addEventListener('change', syncBatchRole); syncBatchRole();
    }
    if ($('#u-all')) $('#u-all').addEventListener('change', function () { $$('[data-user-check]', root).forEach(function (c) { c.checked = this.checked; }, this); });
    function inviteGo(nq) { var s = new URLSearchParams(); ['q', 'status', 'roleId', 'userType', 'tag', 'muted'].forEach(function (k) { if (q.get(k)) s.set(k, q.get(k)); }); if (q.get('page')) s.set('page', q.get('page')); if (q.get('pageSize')) s.set('pageSize', q.get('pageSize')); s.set('invPage', String((nq && nq.page) || invitePage)); s.set('invPageSize', String((nq && nq.pageSize) || inviteSize)); navigate('/tenant/users?' + s.toString()); }
    $('#inv-page-size').addEventListener('change', function () { inviteGo({ page: 1, pageSize: Number(this.value) }); });
    $('#inv-prev').addEventListener('click', function () { if (invitePage > 1) inviteGo({ page: invitePage - 1 }); });
    $('#inv-next').addEventListener('click', function () { if (invitePage < invPages) inviteGo({ page: invitePage + 1 }); });
    $$('[data-invite-revoke]', root).forEach(function (b) { b.addEventListener('click', async function () { var r = await promptAction('撤销邀请', '撤销后该邀请链接立即失效。', { danger: true, submitLabel: '撤销', onConfirm: function (x) { return api('/tenant/invites/' + encodeURIComponent(b.getAttribute('data-invite-revoke')), { method: 'DELETE', body: { reason: x.reason } }); } }); if (r) { toast('已撤销'); renderRoute('/tenant/users', root); } }); });
    async function openUserForm(user) {
      var userFields = [
        { key: 'nickname', label: '昵称 / 姓名', required: true }, { key: 'email', label: '邮箱', type: 'email', required: true }, { key: 'phone', label: '手机号' }, { key: 'loginName', label: '登录账号（可选）', hint: '同租户内唯一，用于管理端识别' }, { key: 'roleId', label: '角色', type: 'select', options: assignableRoleOptions(roles, true, user ? user.roleId : ''), required: true }, { key: 'userType', label: '用户类型', type: 'select', options: userTypeOptions, default: 'reader' }
      ];
      var canResetPwd = can('tenant.users.reset_password') || (!user && can('tenant.users.create'));
      if (canResetPwd) userFields.push({ key: 'password', label: user ? '重置密码（留空不改）' : '初始密码（留空自动生成）', type: 'password' });
      userFields.push({ key: 'tags', label: '标签（逗号分隔）', hint: '可输入已有或新标签' }, { key: 'levelId', label: '等级', type: 'select', options: [['', '无']].concat(levels.map(function (l) { return [l.id, l.name]; })) }, { key: 'growthValue', label: '成长值', type: 'number', default: 0 }, { key: 'remark', label: '备注', type: 'textarea' });
      var formPromise = openForm({ title: user ? '编辑用户 · ' + user.nickname : '新建用户', fields: userFields,
        values: user ? { nickname: user.nickname, email: user.email, phone: user.phone || '', loginName: user.loginName || '', roleId: user.roleId, userType: user.userType, tags: (user.tags || []).join(', '), levelId: user.levelId, growthValue: user.growthValue, remark: user.remark } : null, submitLabel: '保存', onSubmit: function (d) { d.tags = d.tags ? String(d.tags).split(',').map(function (x) { return x.trim(); }).filter(Boolean) : []; if (user) { if (!d.password) delete d.password; return api('/tenant/users/' + user.id, { method: 'PATCH', body: d }); } return api('/tenant/users', { method: 'POST', body: d }); } });
      setTimeout(function () {
        var roleSel = $('#a-modal-form [data-field="roleId"]'); var typeSel = $('#a-modal-form [data-field="userType"]');
        if (!roleSel || !typeSel) return;
        function impliedType() {
          var rid = roleSel.value; var role = roles.filter(function (x) { return x.id === rid; })[0]; var rk = String((role && role.roleKey) || '');
          return rk === 'tenant_admin' ? 'admin' : rk === 'tenant_reader' ? 'reader' : 'author';
        }
        function syncType() {
          var next = impliedType();
          if (typeSel.value === 'reader' || !typeSel.value) typeSel.value = next;
        }
        syncType();
        roleSel.addEventListener('change', function () { typeSel.value = impliedType(); });
      }, 0);
      var r = await formPromise;
      if (r) { if (r.token) await adoptSessionToken(r.token); if (r.temporaryPassword) openInfo('用户创建成功', '<p>初始密码仅显示一次：</p><div class="a-invite-link a-mono">' + esc(r.temporaryPassword) + '</div><p class="a-muted">首次登录必须修改密码。</p>'); else toast('已保存'); renderRoute('/tenant/users', root); }
    }
    if ($('#a-new-user')) $('#a-new-user').addEventListener('click', function () { openUserForm(null); });
    $$('[data-user-detail]', root).forEach(function (b) { b.addEventListener('click', async function () { try { var d = await api('/tenant/users/' + b.getAttribute('data-user-detail')); var u = d.user; var roleNames = [u.roleName || '—']; (d.roles || []).forEach(function (r) { if (r.id !== u.roleId && roleNames.indexOf(r.name) < 0) roleNames.push(r.name); }); var tempText = (d.tempGrants || []).map(function (g) { return (g.roleName || g.permissionKey || '—') + '（至' + fmtTime(g.expiresAt) + '）'; }).join('、') || '—'; var mutedActive = !!((u.mutedUntil && Number(u.mutedUntil) > Date.now()) || (!u.mutedUntil && u.muteReason)); var muteText = mutedActive ? ((u.mutedUntil ? '至 ' + fmtTime(u.mutedUntil) : '永久禁言') + (u.muteReason ? ' · ' + u.muteReason : '')) : '未禁言'; var html = '<div class="a-detail-grid"><div class="a-kv"><span>用户ID</span><b class="a-mono">' + esc(u.id) + '</b></div><div class="a-kv"><span>昵称 / 姓名</span><b>' + esc(u.nickname) + '</b></div><div class="a-kv"><span>邮箱</span><b>' + esc(u.email) + '</b></div><div class="a-kv"><span>手机号</span><b>' + esc(u.phone || '—') + '</b></div><div class="a-kv"><span>登录账号</span><b>' + esc(u.loginName || '—') + '</b></div><div class="a-kv"><span>状态</span><b>' + badge(u.status) + '</b></div><div class="a-kv"><span>角色</span><b>' + esc(roleNames.join(' / ')) + '</b></div><div class="a-kv"><span>临时授权</span><b>' + esc(tempText) + '</b></div><div class="a-kv"><span>类型</span><b>' + esc(userTypeLabels[u.userType] || u.userType || '—') + '</b></div><div class="a-kv"><span>标签</span><b>' + esc((u.tags || []).join('、') || '—') + '</b></div><div class="a-kv"><span>成长值</span><b>' + esc(u.growthValue) + '</b></div><div class="a-kv"><span>最近登录</span><b>' + esc(fmtTime(u.lastLoginAt)) + '</b></div><div class="a-kv"><span>最近活跃</span><b>' + esc(fmtTime(u.lastActiveAt)) + '</b></div><div class="a-kv"><span>禁言状态</span><b>' + esc(muteText) + '</b></div><div class="a-kv"><span>封禁原因</span><b>' + esc(u.banReason || '—') + '</b></div><div class="a-kv"><span>备注</span><b>' + esc(u.remark || '—') + '</b></div></div><h3>最近操作/登录日志</h3>' + auditTable(d.logs || []); openInfo('用户详情 · ' + u.nickname, html, true); } catch (e) { toast(errMsg(e), 'fail'); } }); });
    $$('[data-user-edit]', root).forEach(function (b) { b.addEventListener('click', function () { var u = users.filter(function (x) { return x.id === b.getAttribute('data-user-edit'); })[0]; openUserForm(u); }); });
    if ($('#a-invite-user')) $('#a-invite-user').addEventListener('click', async function () { var r = await openForm({ title: '邀请用户', fields: [{ key: 'emails', label: '邮箱（每行一个，最多 100 个）', type: 'textarea', required: true, rows: 4 }, { key: 'roleId', label: '默认角色', type: 'select', options: assignableRoleOptions(roles, true), required: true }, { key: 'reason', label: '说明', type: 'textarea' }], submitLabel: '生成邀请链接', onSubmit: function (d) { var emails = String(d.emails || '').split(/[\n,;]+/).map(function (x) { return x.trim(); }).filter(Boolean); return api('/tenant/invites', { method: 'POST', body: { emails: emails, roleId: d.roleId, reason: d.reason } }); } }); if (r) { var html = (r.invites || []).map(function (i) { return '<div class="a-field"><b>' + esc(i.email) + '</b>' + (i.token ? '<div class="a-invite-link a-mono">' + esc(location.origin + '/studio/?admin_invite=' + encodeURIComponent(i.token)) + '</div>' : '<div class="a-error">' + esc(i.error || '生成失败') + '</div>') + '</div>'; }).join(''); openInfo('邀请链接（仅显示一次）', html || '<div class="a-empty">没有生成邀请</div>', true); renderRoute('/tenant/users', root); } });
    $('#a-export-users').addEventListener('click', async function () { var r = await promptAction('导出用户 CSV', '导出将写入审计日志', { submitLabel: '导出', onConfirm: async function (x) { await download('/tenant/users/export?' + qs.toString(), 'tenant-users.csv', x.reason); return true; } }); if (r) toast('导出已开始'); });
    $$('[data-user-action]', root).forEach(function (b) { b.addEventListener('click', async function () {
      var id = b.getAttribute('data-id'); var action = b.getAttribute('data-user-action'); var u = users.filter(function (x) { return x.id === id; })[0] || {};
      if (action === 'toggle') { action = u.status === 'active' ? 'disable' : 'enable'; var r = await promptAction(action === 'disable' ? '停用用户' : '启用用户', '停用后用户无法登录，历史内容保留。', { danger: action === 'disable', submitLabel: '确认', onConfirm: function (x) { return api('/tenant/users/' + id + '/actions', { method: 'POST', body: { action: action, reason: x.reason } }); } }); if (r) { toast('已更新'); renderRoute('/tenant/users', root); } return; }
      if (action === 'mute') { var rr = await openForm({ title: '禁言用户 · ' + u.nickname, fields: [{ key: 'durationDays', label: '禁言时长', type: 'select', options: [['1', '1 天'], ['7', '7 天'], ['30', '30 天'], ['0', '永久']], default: '7' }, { key: 'reason', label: '禁言原因', type: 'textarea', required: true }], submitLabel: '执行禁言', onSubmit: function (d) { return api('/tenant/users/' + id + '/actions', { method: 'POST', body: { action: 'mute', durationDays: Number(d.durationDays), reason: d.reason } }); } }); if (rr) { toast('已禁言'); renderRoute('/tenant/users', root); } return; }
      if (action === 'unmute') { var ru = await promptAction('解除禁言 · ' + u.nickname, '解除后用户将恢复内容发布与互动权限，操作写入审计日志。', { submitLabel: '解除禁言', onConfirm: function (x) { return api('/tenant/users/' + id + '/actions', { method: 'POST', body: { action: 'unmute', reason: x.reason } }); } }); if (ru) { toast('已解除禁言'); renderRoute('/tenant/users', root); } return; }
      if (action === 'ban') { var isBanned = u.status === 'banned'; var r2 = await promptAction(isBanned ? '解封用户' : '封禁用户', isBanned ? '解封后用户恢复登录。' : '封禁为高风险操作，封禁后永久禁止登录与访问；历史内容不会被自动删除，解封后可恢复登录。', { danger: !isBanned, submitLabel: '确认', onConfirm: function (x) { return api('/tenant/users/' + id + '/actions', { method: 'POST', body: { action: isBanned ? 'unban' : 'ban', reason: x.reason } }); } }); if (r2) { toast('已更新'); renderRoute('/tenant/users', root); } return; }
      if (action === 'delete') { var r3 = await promptAction('删除用户 · ' + u.nickname, '删除前会检查该用户是否还有文章；有内容时禁止删除。', { danger: true, submitLabel: '删除账号', onConfirm: function (x) { return api('/tenant/users/' + id, { method: 'DELETE', body: { reason: x.reason } }); } }); if (r3) { toast('已删除'); renderRoute('/tenant/users', root); } }
    }); });
    if ($('#u-batch')) $('#u-batch').addEventListener('click', async function () { var ids = $$('[data-user-check]', root).filter(function (c) { return c.checked; }).map(function (c) { return c.value; }); if (!ids.length) { toast('请先勾选用户', 'fail'); return; } var action = $('#u-batch-action').value; var roleId = $('#u-batch-role').value; var r = await promptAction('批量操作用户', '将对选中的 ' + ids.length + ' 名用户执行批量操作，写入审计日志。', { danger: true, submitLabel: '确认执行', onConfirm: function (x) { return api('/tenant/users/batch', { method: 'POST', body: { ids: ids, action: action, roleId: roleId, durationDays: 7, reason: x.reason } }); } }); if (r) { toast('已处理 ' + r.changed + ' 名用户'); renderRoute('/tenant/users', root); } });
  }

  /* ---------------- user tags / levels / blacklists / realname / appeals / temp grants ---------------- */
  async function renderUserTags(root) {
    var data = await api('/tenant/tags'); var tags = data.tags || []; var levels = data.levels || [];
    var tagManage = can('tenant.user_tags.manage');
    root.innerHTML = pageHead('标签与分层', '手动标签、自动规则标签与用户等级体系', tagManage ? '<button class="a-btn" id="a-new-tag">＋ 新建标签</button><button class="a-btn a-btn-primary" id="a-new-level">＋ 新建等级</button>' : '') +
      '<div class="a-card"><h2>用户标签</h2>' + tableHtml([{ label: '标签', html: function (r) { return '<b>' + esc(r.name) + '</b><div class="a-faint">' + esc(r.kind) + '</div>'; } }, { label: '规则', html: function (r) { return '<span class="a-json">' + jsonText(r.rule) + '</span>'; } }, { label: '状态', html: function (r) { return badge(r.status); } }, { label: '操作', html: function (r) { return tagManage ? '<button class="a-btn a-btn-sm" data-tag-edit="' + esc(r.id) + '">编辑</button> <button class="a-btn a-btn-sm a-btn-danger" data-tag-del="' + esc(r.id) + '">删除</button>' : '—'; } }], tags, '暂无标签') + '</div>' +
      '<div class="a-card"><h2>用户等级体系</h2>' + tableHtml([{ label: '等级', key: 'name' }, { label: '成长值门槛', key: 'minGrowth' }, { label: '特权', html: function (r) { return '<span class="a-json">' + jsonText(r.privileges) + '</span>'; } }, { label: '操作', html: function (r) { return tagManage ? '<button class="a-btn a-btn-sm" data-level-edit="' + esc(r.id) + '">编辑</button> <button class="a-btn a-btn-sm a-btn-danger" data-tag-del="' + esc(r.id) + '">删除</button>' : '—'; } }], levels, '暂无等级') + '</div>';
    var tagFields = [{ key: 'name', label: '标签名称', required: true }, { key: 'kind', label: '类型', type: 'select', options: [['manual', '手动标签'], ['auto', '自动规则标签']] }, { key: 'rule', label: '自动规则（JSON，可选）', type: 'textarea', hint: '例如 {"activeDays":7} 或 {"articles":10}' }, { key: 'status', label: '状态', type: 'select', options: [['active', '启用'], ['disabled', '停用']] }, { key: 'reason', label: '操作原因', type: 'textarea', required: true }];
    if ($('#a-new-tag')) $('#a-new-tag').addEventListener('click', async function () { var r = await openForm({ title: '新建用户标签', fields: tagFields, submitLabel: '保存', onSubmit: function (d) { try { d.rule = d.rule ? JSON.parse(d.rule) : {}; } catch (e) { return Promise.reject(Object.assign(new Error('invalid_json'), { code: 'invalid_json' })); } return api('/tenant/tags', { method: 'POST', body: { type: 'tag', name: d.name, kind: d.kind, rule: d.rule, status: d.status, reason: d.reason } }); } }); if (r) { toast('已创建'); renderRoute('/tenant/user-tags', root); } });
    $$('[data-tag-edit]', root).forEach(function (b) { b.addEventListener('click', function () { var t = tags.filter(function (x) { return x.id === b.getAttribute('data-tag-edit'); })[0]; openForm({ title: '编辑标签', fields: tagFields, values: { name: t.name, kind: t.kind, rule: JSON.stringify(t.rule || {}), status: t.status }, submitLabel: '保存', onSubmit: function (d) { try { d.rule = d.rule ? JSON.parse(d.rule) : {}; } catch (e) { return Promise.reject(Object.assign(new Error('invalid_json'), { code: 'invalid_json' })); } return api('/tenant/tags/' + t.id, { method: 'PATCH', body: { name: d.name, kind: d.kind, rule: d.rule, status: d.status, reason: d.reason } }); } }).then(function (r) { if (r) { toast('已保存'); renderRoute('/tenant/user-tags', root); } }); }); });
    var levelFields = [{ key: 'name', label: '等级名称', required: true }, { key: 'minGrowth', label: '成长值门槛', type: 'number', default: 0 }, { key: 'privileges', label: '特权（JSON 数组）', type: 'textarea', hint: '例如 ["评论免审","自定义域名"]' }, { key: 'reason', label: '操作原因', type: 'textarea', required: true }];
    if ($('#a-new-level')) $('#a-new-level').addEventListener('click', async function () { var r = await openForm({ title: '新建用户等级', fields: levelFields, submitLabel: '保存', onSubmit: function (d) { try { d.privileges = d.privileges ? JSON.parse(d.privileges) : []; } catch (e) { return Promise.reject(Object.assign(new Error('invalid_json'), { code: 'invalid_json' })); } return api('/tenant/tags', { method: 'POST', body: { type: 'level', name: d.name, minGrowth: d.minGrowth, privileges: d.privileges, reason: d.reason } }); } }); if (r) { toast('已创建'); renderRoute('/tenant/user-tags', root); } });
    $$('[data-level-edit]', root).forEach(function (b) { b.addEventListener('click', function () { var l = levels.filter(function (x) { return x.id === b.getAttribute('data-level-edit'); })[0]; openForm({ title: '编辑等级', fields: levelFields, values: { name: l.name, minGrowth: l.minGrowth, privileges: JSON.stringify(l.privileges || []) }, submitLabel: '保存', onSubmit: function (d) { try { d.privileges = d.privileges ? JSON.parse(d.privileges) : []; } catch (e) { return Promise.reject(Object.assign(new Error('invalid_json'), { code: 'invalid_json' })); } return api('/tenant/tags/' + l.id, { method: 'PATCH', body: { name: d.name, minGrowth: d.minGrowth, privileges: d.privileges, reason: d.reason } }); } }).then(function (r) { if (r) { toast('已保存'); renderRoute('/tenant/user-tags', root); } }); }); });
    $$('[data-tag-del]', root).forEach(function (b) { b.addEventListener('click', async function () { var r = await promptAction('删除标签/等级', '删除后相关关联将被清除。', { danger: true, submitLabel: '删除', onConfirm: function (x) { return api('/tenant/tags/' + b.getAttribute('data-tag-del'), { method: 'DELETE', body: { reason: x.reason } }); } }); if (r) { toast('已删除'); renderRoute('/tenant/user-tags', root); } }); });
  }
  async function renderBlacklists(root) {
    var q = state.query || new URLSearchParams(); var page = Math.max(1, Number(q.get('page')) || 1); var size = Number(q.get('pageSize')) || 20; if ([10, 20, 50].indexOf(size) < 0) size = 20;
    var qs = new URLSearchParams(); qs.set('page', String(page)); qs.set('pageSize', String(size));
    var data = await api('/tenant/blacklists?' + qs.toString());
    var total = Number(data.total || (data.blacklists || []).length); var pages = Math.max(1, Number(data.pages || Math.ceil(total / size)));
    if (page > pages) { page = pages; qs.set('page', String(page)); data = await api('/tenant/blacklists?' + qs.toString()); total = Number(data.total || (data.blacklists || []).length); pages = Math.max(1, Number(data.pages || Math.ceil(total / size))); }
    var blackManage = can('tenant.blacklists.manage');
    root.innerHTML = pageHead('黑白名单', 'IP / 用户黑名单：禁止发布内容与注册', blackManage ? '<button class="a-btn a-btn-primary" id="a-new-black">＋ 新增黑名单</button>' : '') + tableHtml([{ label: '类型', key: 'kind' }, { label: '值', key: 'value' }, { label: '原因', key: 'reason' }, { label: '过期时间', html: function (r) { return esc(fmtTime(r.expiresAt)); } }, { label: '创建时间', html: function (r) { return esc(fmtTime(r.createdAt)); } }, { label: '操作', html: function (r) { return blackManage ? '<button class="a-btn a-btn-sm a-btn-danger" data-black-del="' + esc(r.id) + '">删除</button>' : '—'; } }], data.blacklists || [], '暂无黑名单') + '<div class="a-pager" data-bl-pager><span class="a-pager-info">共 <b>' + total + '</b> 条 · 第 <b>' + page + '</b> / ' + pages + ' 页</span><span class="a-pager-gap"></span><select class="a-select a-inline" id="bl-page-size">' + selectOpts([[10, '10 条/页'], [20, '20 条/页'], [50, '50 条/页']], size) + '</select><button class="a-btn a-btn-sm" id="bl-prev"' + (page <= 1 ? ' disabled' : '') + '>上一页</button><button class="a-btn a-btn-sm" id="bl-next"' + (page >= pages ? ' disabled' : '') + '>下一页</button></div>';
    function blGo(nq) { var s = new URLSearchParams(); s.set('page', String((nq && nq.page) || 1)); s.set('pageSize', String((nq && nq.pageSize) || size)); navigate('/tenant/blacklists?' + s.toString()); }
    $('#bl-page-size').addEventListener('change', function () { blGo({ page: 1, pageSize: Number(this.value) }); });
    $('#bl-prev').addEventListener('click', function () { if (page > 1) blGo({ page: page - 1, pageSize: size }); });
    $('#bl-next').addEventListener('click', function () { if (page < pages) blGo({ page: page + 1, pageSize: size }); });
    if ($('#a-new-black')) $('#a-new-black').addEventListener('click', async function () { var r = await openForm({ title: '新增黑名单', fields: [{ key: 'kind', label: '类型', type: 'select', options: [['ip', 'IP 黑名单'], ['user', '用户黑名单']] }, { key: 'value', label: 'IP / 用户ID', required: true }, { key: 'reason', label: '原因', type: 'textarea', required: true }, { key: 'expiresAt', label: '过期时间（可选）', type: 'datetime' }], submitLabel: '保存', onSubmit: function (d) { return api('/tenant/blacklists', { method: 'POST', body: d }); } }); if (r) { toast('已新增'); renderRoute('/tenant/blacklists', root); } });
    $$('[data-black-del]', root).forEach(function (b) { b.addEventListener('click', async function () { var r = await promptAction('删除黑名单', '删除后立即生效。', { danger: true, submitLabel: '删除', onConfirm: function (x) { return api('/tenant/blacklists/' + b.getAttribute('data-black-del'), { method: 'DELETE', body: { reason: x.reason } }); } }); if (r) { toast('已删除'); renderRoute('/tenant/blacklists', root); } }); });
  }
  async function renderRealname(root) {
    var q = state.query || new URLSearchParams(); var page = Math.max(1, Number(q.get('page')) || 1); var size = Number(q.get('pageSize')) || 20; if ([10, 20, 50].indexOf(size) < 0) size = 20;
    var qs = new URLSearchParams(); qs.set('page', String(page)); qs.set('pageSize', String(size));
    var data = await api('/tenant/realname?' + qs.toString()); var canCreate = can('tenant.users.edit');
    var total = Number(data.total || (data.requests || []).length); var pages = Math.max(1, Number(data.pages || Math.ceil(total / size)));
    if (page > pages) { page = pages; qs.set('page', String(page)); data = await api('/tenant/realname?' + qs.toString()); total = Number(data.total || (data.requests || []).length); pages = Math.max(1, Number(data.pages || Math.ceil(total / size))); }
    root.innerHTML = pageHead('实名认证审核', '查看证件信息（脱敏）与人脸核验结果，通过/驳回均写入审计', canCreate ? '<button class="a-btn a-btn-primary" id="a-new-rn" type="button">＋ 新增实名申请</button>' : '') + tableHtml([{ label: '用户', html: function (r) { return '<b>' + esc(r.user || '—') + '</b><div class="a-faint">' + esc(r.email || '') + '</div>'; } }, { label: '真实姓名', key: 'realName' }, { label: '证件（脱敏）', key: 'idMasked' }, { label: '人脸核验', key: 'faceResult' }, { label: '状态', html: function (r) { return badge(r.status); } }, { label: '审核结果/原因', html: function (r) { return esc(r.reason || '—'); } }, { label: '提交时间', html: function (r) { return esc(fmtTime(r.submittedAt)); } }, { label: '操作', html: function (r) { return r.status === 'pending' && can('tenant.realname.manage') ? '<button class="a-btn a-btn-sm" data-rn="approve" data-id="' + esc(r.id) + '">通过</button> <button class="a-btn a-btn-sm a-btn-danger" data-rn="reject" data-id="' + esc(r.id) + '">驳回</button>' : '—'; } }], data.requests || [], '暂无实名申请') + '<div class="a-pager" data-rn-pager><span class="a-pager-info">共 <b>' + total + '</b> 条 · 第 <b>' + page + '</b> / ' + pages + ' 页</span><span class="a-pager-gap"></span><select class="a-select a-inline" id="rn-page-size">' + selectOpts([[10, '10 条/页'], [20, '20 条/页'], [50, '50 条/页']], size) + '</select><button class="a-btn a-btn-sm" id="rn-prev"' + (page <= 1 ? ' disabled' : '') + '>上一页</button><button class="a-btn a-btn-sm" id="rn-next"' + (page >= pages ? ' disabled' : '') + '>下一页</button></div>';
    function rnGo(nq) { var s = new URLSearchParams(); s.set('page', String((nq && nq.page) || 1)); s.set('pageSize', String((nq && nq.pageSize) || size)); navigate('/tenant/realname?' + s.toString()); }
    $('#rn-page-size').addEventListener('change', function () { rnGo({ page: 1, pageSize: Number(this.value) }); });
    $('#rn-prev').addEventListener('click', function () { if (page > 1) rnGo({ page: page - 1, pageSize: size }); });
    $('#rn-next').addEventListener('click', function () { if (page < pages) rnGo({ page: page + 1, pageSize: size }); });
    if ($('#a-new-rn')) $('#a-new-rn').addEventListener('click', async function () {
      var users = []; try { users = (await api('/tenant/users?pageSize=100&status=active')).users || []; } catch (e) {}
      if (!users.length) { toast('暂无可选活跃用户', 'fail'); return; }
      var r = await openForm({ title: '新增实名申请', fields: [{ key: 'userId', label: '活跃用户（前100名）', type: 'select', options: users.map(function (u) { return [u.id, u.nickname + ' · ' + u.email]; }), required: false }, { key: 'userEmail', label: '或直接输入用户邮箱', type: 'email', hint: '用户超过100人时使用；填写后优先按邮箱匹配活跃用户' }, { key: 'realName', label: '真实姓名', required: true }, { key: 'idType', label: '证件类型', type: 'select', options: [['id_card', '身份证'], ['passport', '护照'], ['other', '其他证件']] }, { key: 'idNumber', label: '证件号码' }, { key: 'faceResult', label: '人脸核验结果', type: 'select', options: [['pending', '待核验'], ['passed', '已通过'], ['failed', '未通过']], default: 'pending' }, { key: 'reason', label: '操作原因', type: 'textarea', required: true }], submitLabel: '提交申请', onSubmit: function (d) { return api('/tenant/realname', { method: 'POST', body: Object.assign({ action: 'create', realName: d.realName, idType: d.idType, idNumber: d.idNumber, faceResult: d.faceResult, reason: d.reason }, d.userEmail && String(d.userEmail).trim() ? { userEmail: String(d.userEmail).trim() } : { userId: d.userId }) }); } });
      if (r) { toast('实名申请已创建'); renderRoute('/tenant/realname', root); }
    });
    $$('[data-rn]', root).forEach(function (b) { b.addEventListener('click', async function () { var action = b.getAttribute('data-rn'); var r = await promptAction(action === 'approve' ? '通过实名认证' : '驳回实名认证', '结果会通知用户并写入审计日志。', { danger: action === 'reject', submitLabel: '确认', onConfirm: function (x) { return api('/tenant/realname', { method: 'POST', body: { id: b.getAttribute('data-id'), action: action, reason: x.reason } }); } }); if (r) { toast('已处理'); renderRoute('/tenant/realname', root); } }); });
  }
  async function renderAppeals(root) {
    var q = state.query || new URLSearchParams(); var page = Math.max(1, Number(q.get('page')) || 1); var size = Number(q.get('pageSize')) || 20; if ([10, 20, 50].indexOf(size) < 0) size = 20;
    var qs = new URLSearchParams(); qs.set('page', String(page)); qs.set('pageSize', String(size));
    var data = await api('/tenant/appeals?' + qs.toString()); var canCreateAppeal = can('tenant.users.edit');
    var total = Number(data.total || (data.appeals || []).length); var pages = Math.max(1, Number(data.pages || Math.ceil(total / size)));
    if (page > pages) { page = pages; qs.set('page', String(page)); data = await api('/tenant/appeals?' + qs.toString()); total = Number(data.total || (data.appeals || []).length); pages = Math.max(1, Number(data.pages || Math.ceil(total / size))); }
    var appealList = data.appeals || []; var appealById = {}; appealList.forEach(function (a) { appealById[a.id] = a; });
    root.innerHTML = pageHead('用户申诉处理', '维护/解除账号封禁、内容删除申诉；结果同步通知用户', canCreateAppeal ? '<button class="a-btn a-btn-primary" id="a-new-appeal" type="button">＋ 新增申诉</button>' : '') + tableHtml([{ label: '用户', html: function (r) { return '<b>' + esc(r.user || '—') + '</b><div class="a-faint">' + esc(r.email || '') + '</div>'; } }, { label: '类型', key: 'kind' }, { label: '申诉理由', html: function (r) { return '<div style="max-width:280px;white-space:pre-wrap">' + esc(r.reason) + '</div>'; } }, { label: '证据', html: function (r) { return (r.evidence && r.evidence.length) ? '<button class="a-btn a-btn-sm" type="button" data-appeal-view="' + esc(r.id) + '">查看证据</button>' : '—'; } }, { label: '状态', html: function (r) { return badge(r.status); } }, { label: '处理结果', html: function (r) { return esc(r.resolution || '—') + (r.resolvedAt ? '<div class="a-faint">' + esc(fmtTime(r.resolvedAt)) + '</div>' : ''); } }, { label: '操作', html: function (r) { return r.status === 'pending' && can('tenant.appeals.manage') ? '<button class="a-btn a-btn-sm" data-appeal="accept" data-id="' + esc(r.id) + '">支持申诉</button> <button class="a-btn a-btn-sm a-btn-danger" data-appeal="reject" data-id="' + esc(r.id) + '">维持处理</button>' : '—'; } }], appealList, '暂无申诉') + '<div class="a-pager" data-ap-pager><span class="a-pager-info">共 <b>' + total + '</b> 条 · 第 <b>' + page + '</b> / ' + pages + ' 页</span><span class="a-pager-gap"></span><select class="a-select a-inline" id="ap-page-size">' + selectOpts([[10, '10 条/页'], [20, '20 条/页'], [50, '50 条/页']], size) + '</select><button class="a-btn a-btn-sm" id="ap-prev"' + (page <= 1 ? ' disabled' : '') + '>上一页</button><button class="a-btn a-btn-sm" id="ap-next"' + (page >= pages ? ' disabled' : '') + '>下一页</button></div>';
    function apGo(nq) { var s = new URLSearchParams(); s.set('page', String((nq && nq.page) || 1)); s.set('pageSize', String((nq && nq.pageSize) || size)); navigate('/tenant/appeals?' + s.toString()); }
    $('#ap-page-size').addEventListener('change', function () { apGo({ page: 1, pageSize: Number(this.value) }); });
    $('#ap-prev').addEventListener('click', function () { if (page > 1) apGo({ page: page - 1, pageSize: size }); });
    $('#ap-next').addEventListener('click', function () { if (page < pages) apGo({ page: page + 1, pageSize: size }); });
    if ($('#a-new-appeal')) $('#a-new-appeal').addEventListener('click', async function () {
      var users = []; try { users = (await api('/tenant/users?pageSize=100&status=active')).users || []; } catch (e) {}
      if (!users.length) { toast('暂无可选活跃用户', 'fail'); return; }
      var r = await openForm({ title: '新增申诉', fields: [{ key: 'userId', label: '活跃用户（前100名）', type: 'select', options: users.map(function (u) { return [u.id, u.nickname + ' · ' + u.email]; }), required: false }, { key: 'userEmail', label: '或直接输入用户邮箱', type: 'email', hint: '用户超过100人时使用；填写后优先按邮箱匹配活跃用户' }, { key: 'kind', label: '申诉类型', type: 'select', options: [['account', '账号处罚申诉'], ['content', '内容删除申诉'], ['other', '其他申诉']] }, { key: 'targetId', label: '目标内容/记录ID（可选）' }, { key: 'reason', label: '申诉理由', type: 'textarea', required: true }, { key: 'evidence', label: '证据（JSON 数组，可选）', type: 'textarea', hint: '例如 ["截图说明","记录ID"]' }], submitLabel: '提交申诉', onSubmit: function (d) { var ev = []; if (d.evidence && String(d.evidence).trim()) { try { ev = JSON.parse(d.evidence); } catch (e) { return Promise.reject(Object.assign(new Error('invalid_json'), { code: 'invalid_json' })); } if (!Array.isArray(ev)) return Promise.reject(Object.assign(new Error('invalid_json'), { code: 'invalid_json' })); } return api('/tenant/appeals', { method: 'POST', body: Object.assign({ action: 'create', kind: d.kind, targetId: d.targetId, reason: d.reason, evidence: ev }, d.userEmail && String(d.userEmail).trim() ? { userEmail: String(d.userEmail).trim() } : { userId: d.userId }) }); } });
      if (r) { toast('申诉已创建'); renderRoute('/tenant/appeals', root); }
    });
    $$('[data-appeal-view]', root).forEach(function (b) { b.addEventListener('click', function () { var a = appealById[b.getAttribute('data-appeal-view')]; if (!a) return; openInfo('申诉证据 · ' + (a.kind || ''), '<div class="a-detail-grid"><div class="a-kv"><span>用户</span><b>' + esc(a.user || '—') + '</b></div><div class="a-kv"><span>类型</span><b>' + esc(a.kind || '—') + '</b></div><div class="a-kv"><span>目标ID</span><b class="a-mono">' + esc(a.targetId || '—') + '</b></div><div class="a-kv"><span>状态</span><b>' + badge(a.status) + '</b></div></div><h3>申诉理由</h3><pre class="a-json">' + esc(a.reason || '') + '</pre><h3>证据</h3><pre class="a-json">' + jsonText(a.evidence || []) + '</pre>', true); }); });
    $$('[data-appeal]', root).forEach(function (b) { b.addEventListener('click', async function () { var action = b.getAttribute('data-appeal'); var r = await promptAction(action === 'accept' ? '支持申诉' : '维持处理', '处理结果会通知用户并写入审计日志。', { danger: action === 'reject', submitLabel: '确认', onConfirm: function (x) { return api('/tenant/appeals', { method: 'POST', body: { id: b.getAttribute('data-id'), action: action, reason: x.reason } }); } }); if (r) { toast('已处理'); renderRoute('/tenant/appeals', root); } }); });
  }
  async function renderTempGrants(root) {
    var q = state.query || new URLSearchParams(); var page = Math.max(1, Number(q.get('page')) || 1); var size = Number(q.get('pageSize')) || 20; if ([10, 20, 50].indexOf(size) < 0) size = 20;
    var qs = new URLSearchParams(); qs.set('page', String(page)); qs.set('pageSize', String(size));
    var data = await api('/tenant/temp-grants?' + qs.toString()); var roles = (await api('/roles?scope=tenant')).roles || []; var usersData = await api('/tenant/users?pageSize=100&status=active');
    var total = Number(data.total || (data.grants || []).length); var pages = Math.max(1, Number(data.pages || Math.ceil(total / size)));
    if (page > pages) { page = pages; qs.set('page', String(page)); data = await api('/tenant/temp-grants?' + qs.toString()); total = Number(data.total || (data.grants || []).length); pages = Math.max(1, Number(data.pages || Math.ceil(total / size))); }
    var grantManage = can('tenant.temp_grants.manage');
    root.innerHTML = pageHead('临时授权', '临时授予角色/权限并设置有效期；到期自动收回，记录可追溯', grantManage ? '<button class="a-btn a-btn-primary" id="a-new-grant">＋ 新增临时授权</button>' : '') + tableHtml([{ label: '用户', html: function (r) { return '<b>' + esc(r.user || '—') + '</b><div class="a-faint">' + esc(r.email || '') + '</div>'; } }, { label: '授权', html: function (r) { return esc(r.roleName || r.permissionKey || '—'); } }, { label: '原因', key: 'reason' }, { label: '到期', html: function (r) { return esc(fmtTime(r.expiresAt)); } }, { label: '状态', html: function (r) { return r.revokedAt ? badge('revoked') : (r.expiresAt > Date.now() ? badge('active') : badge('expired')); } }, { label: '操作', html: function (r) { return r.revokedAt || r.expiresAt <= Date.now() || !grantManage ? '—' : '<button class="a-btn a-btn-sm a-btn-danger" data-grant-del="' + esc(r.id) + '">撤销</button>'; } }], data.grants || [], '暂无临时授权') + '<div class="a-pager" data-tg-pager><span class="a-pager-info">共 <b>' + total + '</b> 条 · 第 <b>' + page + '</b> / ' + pages + ' 页</span><span class="a-pager-gap"></span><select class="a-select a-inline" id="tg-page-size">' + selectOpts([[10, '10 条/页'], [20, '20 条/页'], [50, '50 条/页']], size) + '</select><button class="a-btn a-btn-sm" id="tg-prev"' + (page <= 1 ? ' disabled' : '') + '>上一页</button><button class="a-btn a-btn-sm" id="tg-next"' + (page >= pages ? ' disabled' : '') + '>下一页</button></div>';
    function tgGo(nq) { var s = new URLSearchParams(); s.set('page', String((nq && nq.page) || 1)); s.set('pageSize', String((nq && nq.pageSize) || size)); navigate('/tenant/temp-grants?' + s.toString()); }
    $('#tg-page-size').addEventListener('change', function () { tgGo({ page: 1, pageSize: Number(this.value) }); });
    $('#tg-prev').addEventListener('click', function () { if (page > 1) tgGo({ page: page - 1, pageSize: size }); });
    $('#tg-next').addEventListener('click', function () { if (page < pages) tgGo({ page: page + 1, pageSize: size }); });
    if ($('#a-new-grant')) $('#a-new-grant').addEventListener('click', async function () { var r = await openForm({ title: '新增临时授权', fields: [{ key: 'userId', label: '活跃用户（前100名）', type: 'select', options: (usersData.users || []).map(function (u) { return [u.id, u.nickname + ' · ' + u.email]; }), required: false }, { key: 'userEmail', label: '或直接输入用户邮箱', type: 'email', hint: '用户超过100人时使用；填写后优先按邮箱匹配活跃用户' }, { key: 'roleId', label: '临时角色（可选）', type: 'select', options: [['', '不授予角色']].concat(assignableRoleOptions(roles, true)) }, { key: 'permissionKey', label: '或单个权限标识（可选）', placeholder: 'tenant.users.view' }, { key: 'days', label: '有效期（天）', type: 'number', default: 7 }, { key: 'reason', label: '原因', type: 'textarea', required: true }], submitLabel: '授权', onSubmit: function (d) { var payload = { roleId: d.roleId, permissionKey: d.permissionKey, days: d.days, reason: d.reason }; if (d.userEmail && String(d.userEmail).trim()) payload.userEmail = String(d.userEmail).trim(); else payload.userId = d.userId; return api('/tenant/temp-grants', { method: 'POST', body: payload }); } }); if (r) { toast('已授权'); renderRoute('/tenant/temp-grants', root); } });
    $$('[data-grant-del]', root).forEach(function (b) { b.addEventListener('click', async function () { var r = await promptAction('撤销临时授权', '撤销后相关权限立即失效。', { danger: true, submitLabel: '撤销', onConfirm: function (x) { return api('/tenant/temp-grants/' + b.getAttribute('data-grant-del'), { method: 'DELETE', body: { reason: x.reason } }); } }); if (r) { toast('已撤销'); renderRoute('/tenant/temp-grants', root); } }); });
  }

  /* ---------------- menus / announcements / audit ---------------- */
  async function renderMenus(root) {
    var data = await api('/tenant/menus'); var menus = data.menus || [];
    var menuManage = can('tenant.menus.manage');
    var rows = menus.filter(function (m) { return m.path; });
    root.innerHTML = pageHead('租户菜单与导航管理', '共 ' + rows.length + ' 个可配置菜单 · 控制侧栏菜单显示，权限仍由角色权限二次校验', menuManage ? '' : '<span class="a-badge warn">只读</span>') +
      '<div class="a-card"><div class="a-toolbar" style="margin-bottom:8px"><input class="a-input a-inline" id="a-menu-search" type="search" placeholder="搜索菜单名称 / 路径 / 权限…" aria-label="搜索租户菜单" style="flex:1;min-width:180px">' +
      (menuManage ? '<input class="a-input a-inline" id="a-menu-reason" placeholder="操作原因（保存必填）" aria-label="菜单变更原因"><button class="a-btn" id="a-menu-show-all" type="button">全部显示</button><button class="a-btn" id="a-menu-hide-all" type="button">全部隐藏</button><button class="a-btn a-btn-primary" id="a-save-menus" type="button">保存菜单显示</button>' : '') + '</div>' +
      '<div class="a-grid a-grid-2" id="a-menu-grid">' + rows.map(function (m) {
        var hay = (m.label + ' ' + m.path + ' ' + m.key + ' ' + (m.permission || '')).toLowerCase();
        return '<label class="a-check a-menu-row" data-menu-search="' + esc(hay) + '" style="justify-content:space-between;border-bottom:1px dashed var(--a-border);padding:7px 2px;gap:10px"><span><b>' + esc(m.icon || '') + ' ' + esc(m.label) + '</b> <span class="a-faint a-mono">' + esc(m.path) + '</span>' + (m.status === 'disabled' ? ' <span class="a-badge danger">已停用</span>' : '') + (m.permission ? '<div class="a-faint a-mono" style="font-size:10px">权限：' + esc(m.permission) + '</div>' : '') + '</span><input type="checkbox" data-menu-key="' + esc(m.key) + '"' + (m.visible ? ' checked' : '') + (menuManage && m.status !== 'disabled' ? '' : ' disabled') + '></label>';
      }).join('') + '</div>' + (!rows.length ? '<div class="a-empty">暂无可配置菜单</div>' : '') +
      '<p class="a-muted" style="margin:10px 0 0">修改后点击保存，刷新会话菜单立即生效；隐藏菜单不会删除角色权限，服务端接口仍会执行权限校验。</p></div>';
    var search = $('#a-menu-search', root);
    if (search) search.addEventListener('input', function () {
      var q = String(this.value || '').trim().toLowerCase();
      $$('.a-menu-row', root).forEach(function (row) { var hay = row.getAttribute('data-menu-search') || ''; row.hidden = !!q && hay.indexOf(q) < 0; });
    });
    if ($('#a-menu-show-all', root)) $('#a-menu-show-all', root).addEventListener('click', function () { $$('[data-menu-key]', root).forEach(function (c) { if (!c.disabled) c.checked = true; }); });
    if ($('#a-menu-hide-all', root)) $('#a-menu-hide-all', root).addEventListener('click', function () { $$('[data-menu-key]', root).forEach(function (c) { if (!c.disabled) c.checked = false; }); });
    if ($('#a-save-menus')) $('#a-save-menus').addEventListener('click', async function () {
      var items = $$('[data-menu-key]', root).map(function (c) { return { menuKey: c.getAttribute('data-menu-key'), visible: c.checked }; });
      var reasonEl = $('#a-menu-reason', root); var reason = reasonEl ? reasonEl.value.trim() : '';
      if (!reason) { toast('请填写操作原因', 'fail'); if (reasonEl) reasonEl.focus(); return; }
      try { await api('/tenant/menus', { method: 'PATCH', body: { items: items, reason: reason } }); toast('菜单已保存，刷新后生效'); await refreshSession(); await renderRoute('/tenant/menus', ctx.contentRoot); refreshAdminBar(); } catch (e) { toast(errMsg(e), 'fail'); }
    });
  }
  function clientPagerHtml(prefix, total, page, pages, size) {
    return '<div class="a-pager" data-' + prefix + '-pager><span class="a-pager-info">共 <b>' + total + '</b> 条 · 第 <b>' + page + '</b> / ' + pages + ' 页</span><span class="a-pager-gap"></span>' +
      '<select class="a-select a-inline" data-' + prefix + '-size>' + selectOpts([[10, '10 条/页'], [20, '20 条/页'], [50, '50 条/页'], [100, '100 条/页']], size) + '</select>' +
      '<button class="a-btn a-btn-sm" data-' + prefix + '-prev' + (page <= 1 ? ' disabled' : '') + '>上一页</button><button class="a-btn a-btn-sm" data-' + prefix + '-next' + (page >= pages ? ' disabled' : '') + '>下一页</button>' +
      '<input class="a-input a-inline" data-' + prefix + '-jump type="number" min="1" max="' + pages + '" value="' + page + '" aria-label="跳转页码"><button class="a-btn a-btn-sm" data-' + prefix + '-jump-go>跳转</button></div>';
  }
  function bindClientPager(root, prefix, total, page, size, onGo) {
    function go(nq) { var p = nq.page !== undefined ? nq.page : page; var s = nq.size !== undefined ? nq.size : size; var q = new URLSearchParams(); q.set('page', String(p)); q.set('pageSize', String(s)); navigate(state.route.split('?')[0] + '?' + q.toString()); }
    var sz = $('[data-' + prefix + '-size]', root); if (sz) sz.addEventListener('change', function () { go({ size: Number(this.value), page: 1 }); });
    var prev = $('[data-' + prefix + '-prev]', root); if (prev) prev.addEventListener('click', function () { if (page > 1) go({ page: page - 1 }); });
    var next = $('[data-' + prefix + '-next]', root); if (next) next.addEventListener('click', function () { var pages = Math.max(1, Math.ceil(total / size)); if (page < pages) go({ page: page + 1 }); });
    var jump = $('[data-' + prefix + '-jump-go]', root); if (jump) jump.addEventListener('click', function () { var pages = Math.max(1, Math.ceil(total / size)); go({ page: Math.max(1, Math.min(pages, Number($('[data-' + prefix + '-jump]', root).value) || 1)) }); });
    var ji = $('[data-' + prefix + '-jump]', root); if (ji) ji.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (jump) jump.click(); } });
  }
  async function renderAnnouncements(root) {
    var q = state.query || new URLSearchParams(); var page = Math.max(1, Number(q.get('page')) || 1); var size = Number(q.get('pageSize')) || 20; if ([10, 20, 50, 100].indexOf(size) < 0) size = 20;
    var aqs = new URLSearchParams(); aqs.set('page', String(page)); aqs.set('pageSize', String(size));
    var data = await api('/platform/announcements?' + aqs.toString()); var list = data.announcements || []; var total = Number(data.total || list.length); var pages = Math.max(1, Number(data.pages || Math.ceil(total / size)));
    if (page > pages) { page = pages; aqs.set('page', String(page)); data = await api('/platform/announcements?' + aqs.toString()); list = data.announcements || []; total = Number(data.total || list.length); pages = Math.max(1, Number(data.pages || Math.ceil(total / size))); }
    var annCreate = can('platform.announcements.publish');
    root.innerHTML = pageHead('平台公告与通知', '共 ' + total + ' 条 · 展示在所有租户管理端顶部；支持定向租户/角色与生效、过期时间', annCreate ? '<button class="a-btn a-btn-primary" id="a-new-ann">＋ 发布公告</button>' : '') + tableHtml([{ label: '标题', html: function (r) { return '<b>' + esc(r.title) + '</b><div class="a-faint">' + esc(String(r.content || '').slice(0, 80)) + '</div>'; } }, { label: '范围', key: 'targetType' }, { label: '状态', html: function (r) { return badge(r.status); } }, { label: '生效 / 过期', html: function (r) { return esc(fmtTime(r.startsAt)) + ' / ' + esc(fmtTime(r.endsAt)); } }, { label: '操作', html: function (r) { return '<div class="a-table-actions">' + (can('platform.announcements.publish') ? '<button class="a-btn a-btn-sm" data-ann-edit="' + esc(r.id) + '">编辑</button><button class="a-btn a-btn-sm" data-ann-publish="' + esc(r.id) + '">' + (r.status === 'active' ? '重新发布' : '发布') + '</button>' : '') + (can('platform.announcements.publish') ? '<button class="a-btn a-btn-sm a-btn-danger" data-ann-del="' + esc(r.id) + '">删除</button>' : '') + '</div>'; } }], list, '暂无公告') +
      '<div class="a-pager"><span class="a-pager-info">共 <b>' + total + '</b> 条 · 第 <b>' + page + '</b> / ' + pages + ' 页</span><span class="a-pager-gap"></span><select class="a-select a-inline" id="ann-page-size">' + selectOpts([[10, '10 条/页'], [20, '20 条/页'], [50, '50 条/页'], [100, '100 条/页']], size) + '</select><button class="a-btn a-btn-sm" id="ann-prev"' + (page <= 1 ? ' disabled' : '') + '>上一页</button><button class="a-btn a-btn-sm" id="ann-next"' + (page >= pages ? ' disabled' : '') + '>下一页</button><input class="a-input a-inline" id="ann-jump" type="number" min="1" max="' + pages + '" value="' + page + '" aria-label="跳转页码"><button class="a-btn a-btn-sm" id="ann-jump-go">跳转</button></div>';
    function annGo(nq) { var s = new URLSearchParams(); s.set('page', String((nq && nq.page) || 1)); s.set('pageSize', String((nq && nq.pageSize) || size)); navigate('/platform/announcements?' + s.toString()); }
    $('#ann-page-size').addEventListener('change', function () { annGo({ page: 1, pageSize: Number(this.value) }); });
    $('#ann-prev').addEventListener('click', function () { if (page > 1) annGo({ page: page - 1, pageSize: size }); });
    $('#ann-next').addEventListener('click', function () { if (page < pages) annGo({ page: page + 1, pageSize: size }); });
    $('#ann-jump-go').addEventListener('click', function () { annGo({ page: Math.max(1, Math.min(pages, Number($('#ann-jump').value) || 1)), pageSize: size }); });
    $('#ann-jump').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('#ann-jump-go').click(); } });
    var annFields = [{ key: 'title', label: '公告标题', required: true, full: true }, { key: 'content', label: '公告内容', type: 'textarea', rows: 5, full: true }, { key: 'targetType', label: '定向范围', type: 'select', options: [['all', '全部租户'], ['tenant', '指定租户'], ['role', '指定角色']] }, { key: 'targetIds', label: '对象ID（JSON 数组，可选）', type: 'text' }, { key: 'status', label: '状态', type: 'select', options: [['draft', '草稿'], ['active', '发布'], ['archived', '归档']] }, { key: 'startsAt', label: '生效时间', type: 'datetime' }, { key: 'endsAt', label: '过期时间', type: 'datetime' }, { key: 'reason', label: '操作原因', type: 'textarea', required: true }];
    var byId = {}; list.forEach(function (a) { byId[a.id] = a; });
    async function openAnn(a) { var r = await openForm({ title: a ? '编辑公告' : '发布公告', fields: annFields, values: a ? { title: a.title, content: a.content, targetType: a.targetType, targetIds: JSON.stringify(a.targetIds || []), status: a.status, startsAt: a.startsAt, endsAt: a.endsAt } : null, submitLabel: '保存', onSubmit: function (d) { try { d.targetIds = d.targetIds ? JSON.parse(d.targetIds) : []; } catch (e) { return Promise.reject(Object.assign(new Error('invalid_json'), { code: 'invalid_json' })); } if (a) return api('/platform/announcements/' + a.id, { method: 'PATCH', body: d }); return api('/platform/announcements', { method: 'POST', body: d }); } }); if (r) { toast('已保存'); renderRoute('/platform/announcements', root); } }
    if ($('#a-new-ann')) $('#a-new-ann').addEventListener('click', function () { openAnn(null); });
    $$('[data-ann-edit]', root).forEach(function (b) { b.addEventListener('click', function () { openAnn(byId[b.getAttribute('data-ann-edit')]); }); });
    $$('[data-ann-publish]', root).forEach(function (b) { b.addEventListener('click', async function () { var r = await promptAction('发布公告', '发布后展示在所有租户管理端顶部。', { submitLabel: '发布', onConfirm: function (x) { return api('/platform/announcements/' + b.getAttribute('data-ann-publish') + '/publish', { method: 'POST', body: { reason: x.reason, status: 'active' } }); } }); if (r) { toast('已发布'); renderRoute('/platform/announcements', root); } }); });
    $$('[data-ann-del]', root).forEach(function (b) { b.addEventListener('click', async function () { var r = await promptAction('删除公告', '删除后租户端不再显示。', { danger: true, submitLabel: '删除', onConfirm: function (x) { return api('/platform/announcements/' + b.getAttribute('data-ann-del'), { method: 'DELETE', body: { reason: x.reason } }); } }); if (r) { toast('已删除'); renderRoute('/platform/announcements', root); } }); });
  }
  async function renderAudit(root) {
    var q = state.query || new URLSearchParams(); var isPlatformAudit = !!(state.me && state.me.effectiveScope === 'platform' && !state.me.supportMode); var auditFilterKeys = isPlatformAudit ? ['scope', 'tenantId', 'q', 'from', 'to'] : ['q', 'from', 'to'];
    var qs = new URLSearchParams(); auditFilterKeys.forEach(function (k) { if (q.get(k)) qs.set(k, q.get(k)); });
    var aPage = Math.max(1, Number(q.get('page')) || 1); var aSize = Number(q.get('pageSize')) || 20; if ([10, 20, 50, 100].indexOf(aSize) < 0) aSize = 20;
    qs.set('page', String(aPage)); qs.set('pageSize', String(aSize));
    var data = await api('/audit-logs?' + qs.toString());
    if (aPage > Number(data.pages || 1)) { aPage = Math.max(1, Number(data.pages) || 1); qs.set('page', String(aPage)); data = await api('/audit-logs?' + qs.toString()); }
    var logs = data.logs || []; var aTotal = Number(data.total) || 0, aPages = Math.max(1, Number(data.pages) || 1);
    var auditExport = state.me && state.me.effectiveScope === 'platform' ? can('platform.audit.export') : can('tenant.audit.export');
    root.innerHTML = pageHead('审计日志', '共 ' + aTotal + ' 条 · 只读不可修改、不可删除', auditExport ? '<button class="a-btn" id="a-export-audit">导出 CSV</button>' : '') + '<div class="a-card"><div class="a-toolbar"><input class="a-input a-inline" id="au-q" aria-label="搜索审计操作、对象、操作人或原因" placeholder="操作 / 对象 / 操作人 / 原因" value="' + esc(q.get('q') || '') + '"><input class="a-input a-inline" id="au-from" type="datetime-local" aria-label="审计开始时间" value="' + esc(toLocalInput(q.get('from'))) + '"><input class="a-input a-inline" id="au-to" type="datetime-local" aria-label="审计结束时间" value="' + esc(toLocalInput(q.get('to'))) + '">' + (isPlatformAudit ? '<select class="a-select a-inline" id="au-scope" aria-label="按审计范围筛选">' + selectOpts([['', '当前范围'], ['platform', '平台级'], ['tenant', '租户级']], q.get('scope') || '') + '</select>' : '') + '<button class="a-btn" id="au-search">筛选</button></div>' + tableHtml([{ label: '时间', html: function (r) { return esc(fmtTime(r.createdAt)); } }, { label: '范围', html: function (r) { return badge(r.scope); } }, { label: '操作人', key: 'actorName' }, { label: '操作', html: function (r) { return esc(actionLabel(r.action)) + '<div class="a-faint a-mono">' + esc(r.action || '') + '</div>'; } }, { label: '对象', html: function (r) { return esc(r.objectType + ':' + r.objectId) + '<div class="a-faint">' + esc(r.objectLabel || '') + '</div>'; } }, { label: '原因', key: 'reason' }, { label: '详情', html: function (r) { return '<button class="a-btn a-btn-sm" data-audit-view="' + esc(r.id) + '">查看</button>'; } }], logs, '暂无审计日志') +
      '<div class="a-pager" data-audit-pager><span class="a-pager-info">共 <b>' + aTotal + '</b> 条 · 第 <b>' + aPage + '</b> / ' + aPages + ' 页</span><span class="a-pager-gap"></span>' +
      '<select class="a-select a-inline" id="au-page-size">' + selectOpts([[10, '10 条/页'], [20, '20 条/页'], [50, '50 条/页'], [100, '100 条/页']], aSize) + '</select>' +
      '<button class="a-btn a-btn-sm" id="au-prev"' + (aPage <= 1 ? ' disabled' : '') + '>上一页</button><button class="a-btn a-btn-sm" id="au-next"' + (aPage >= aPages ? ' disabled' : '') + '>下一页</button>' +
      '<input class="a-input a-inline" id="au-jump" type="number" min="1" max="' + aPages + '" value="' + aPage + '" aria-label="跳转页码"><button class="a-btn a-btn-sm" id="au-jump-go">跳转</button></div></div>';
    function auditGo(nq) { var s = new URLSearchParams(); auditFilterKeys.forEach(function (k) { var v = (nq && nq[k] !== undefined) ? nq[k] : q.get(k); if (v) s.set(k, v); }); s.set('page', String((nq && nq.page) || 1)); s.set('pageSize', String((nq && nq.pageSize) || aSize)); navigate(state.route.split('?')[0] + '?' + s.toString()); }
    $('#au-search').addEventListener('click', function () { var nq = { q: $('#au-q').value.trim(), from: $('#au-from') ? fromLocalInput($('#au-from').value) : '', to: $('#au-to') ? fromLocalInput($('#au-to').value) : '', page: 1 }; if (isPlatformAudit) nq.scope = $('#au-scope') ? $('#au-scope').value : ''; auditGo(nq); });
    $('#au-page-size').addEventListener('change', function () { auditGo({ pageSize: Number(this.value), page: 1 }); });
    $('#au-prev').addEventListener('click', function () { if (aPage > 1) auditGo({ page: aPage - 1 }); });
    $('#au-next').addEventListener('click', function () { if (aPage < aPages) auditGo({ page: aPage + 1 }); });
    $('#au-jump-go').addEventListener('click', function () { auditGo({ page: Math.max(1, Math.min(aPages, Number($('#au-jump').value) || 1)) }); });
    $('#au-jump').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('#au-jump-go').click(); } });
    var byId = {}; logs.forEach(function (l) { byId[l.id] = l; });
    $$('[data-audit-view]', root).forEach(function (b) { b.addEventListener('click', function () { var l = byId[b.getAttribute('data-audit-view')]; openInfo('审计详情 · ' + actionLabel(l.action), '<div class="a-detail-grid"><div class="a-kv"><span>操作人</span><b>' + esc(l.actorName) + ' (' + esc(l.actorType) + ')</b></div><div class="a-kv"><span>时间</span><b>' + esc(fmtTime(l.createdAt)) + '</b></div><div class="a-kv"><span>对象</span><b>' + esc(l.objectType + ':' + l.objectId) + '</b></div><div class="a-kv"><span>原因</span><b>' + esc(l.reason || '—') + '</b></div></div><h3>变更前</h3><pre class="a-json">' + jsonText(l.before) + '</pre><h3>变更后</h3><pre class="a-json">' + jsonText(l.after) + '</pre>', true); }); });
    if ($('#a-export-audit')) $('#a-export-audit').addEventListener('click', async function () { var r = await promptAction('导出审计日志 CSV', '导出为高风险操作，将记录导出原因。', { submitLabel: '导出', onConfirm: async function (x) { await download('/audit-logs/export?' + qs.toString(), 'audit-logs.csv', x.reason); return true; } }); if (r) toast('导出已开始'); });
  }

  /* ---------------- settings ---------------- */
  function settingsFields(key) {
    if (key === 'security' && state.me.effectiveScope === 'platform') return [
      { key: 'passwordMin', label: '全局密码最小长度', type: 'number', default: 8 }, { key: 'loginFailLock', label: '登录失败锁定次数', type: 'number', default: 5 }, { key: 'sessionHours', label: '会话超时（小时）', type: 'number', default: 168 }, { key: 'captchaMode', label: '滑块验证策略', type: 'select', options: [['always', '始终'], ['after_fail', '失败后'], ['risk', '风险时'], ['off', '关闭']] }, { key: 'twoFactor', label: '两步验证', type: 'select', options: [['optional', '可选'], ['required', '强制'], ['off', '关闭']] }, { key: 'requireAudit', label: '强制记录审计日志', type: 'checkbox' }, { key: 'loginMethods', label: '登录方式（逗号分隔）', type: 'text', placeholder: 'email,phone,github,wechat,qq' }, { key: 'ipWhitelist', label: 'IP 白名单', type: 'textarea' }, { key: 'ipBlacklist', label: 'IP 黑名单', type: 'textarea' }, { key: 'emailConfig', label: '邮箱/短信全局通道配置', type: 'textarea' }, { key: 'storageConfig', label: '全局存储与 CDN 配置', type: 'textarea' }, { key: 'backupConfig', label: '全局备份策略', type: 'textarea' }
    ];
    if (key === 'security') return [{ key: 'passwordMin', label: '密码最小长度', type: 'number', default: 8 }, { key: 'loginFailLock', label: '登录失败锁定次数', type: 'number', default: 5 }, { key: 'sessionHours', label: '会话超时（小时）', type: 'number', default: 168 }, { key: 'captchaMode', label: '滑块验证策略', type: 'select', options: [['always', '始终'], ['after_fail', '失败后'], ['risk', '风险时'], ['off', '关闭']] }, { key: 'requireAudit', label: '强制记录审计日志', type: 'checkbox' }, { key: 'loginMethods', label: '登录方式（逗号分隔）', type: 'text' }, { key: 'ipWhitelist', label: 'IP 白名单', type: 'textarea' }, { key: 'ipBlacklist', label: 'IP 黑名单', type: 'textarea' }];
    if (key === 'site') return [{ key: 'name', label: '站点名称', type: 'text' }, { key: 'domain', label: '站点域名', type: 'text' }, { key: 'logo', label: 'LOGO 地址', type: 'text' }, { key: 'subtitle', label: '副标题', type: 'text' }, { key: 'filingNo', label: '备案号', type: 'text' }, { key: 'contact', label: '客服信息', type: 'text' }, { key: 'theme', label: '主题模板', type: 'select', options: [['ivory', '象牙白'], ['snow', '雪白'], ['cream', '奶油'], ['paper', '纸感'], ['aurora', '极光'], ['sky', '天空'], ['sakura', '樱花'], ['mint', '薄荷'], ['sunset', '日落'], ['forest', '森林'], ['midnight', '午夜'], ['graphite', '石墨'], ['lume', '流光'], ['lume-dark', '流光暗色'], ['mono', '极简']] }, { key: 'homeLayout', label: '首页布局', type: 'textarea', hint: 'JSON 或布局标识，供装修/导航菜单使用' }, { key: 'navItems', label: '导航菜单（JSON）', type: 'textarea', hint: '顶部/底部导航项数组，包含名称、排序、跳转配置' }];
    if (key === 'seo') return [{ key: 'title', label: 'SEO 标题', type: 'text' }, { key: 'description', label: '站点描述', type: 'textarea' }, { key: 'keywords', label: '关键词（逗号分隔）', type: 'text' }, { key: 'shareImage', label: '默认分享图', type: 'text' }, { key: 'sitemap', label: '自动生成 sitemap', type: 'checkbox' }, { key: 'rss', label: 'RSS 订阅开关', type: 'checkbox' }, { key: 'robots', label: 'robots.txt', type: 'textarea' }, { key: 'structuredData', label: '结构化数据输出', type: 'checkbox' }];
    if (key === 'integrations') return [{ key: 'storage', label: '存储方式', type: 'select', options: [['r2', 'Cloudflare R2'], ['local', '本地'], ['s3', 'S3 兼容']] }, { key: 'uploadMaxMb', label: '上传大小限制（MB）', type: 'number', default: 50 }, { key: 'allowedTypes', label: '允许格式（逗号分隔）', type: 'text', placeholder: 'jpg,png,svg,mp3,mp4' }, { key: 'smtp', label: '邮件服务配置', type: 'textarea', hint: '发件服务器、端口、发件人；密码请配置在 Cloudflare Secret' }, { key: 'sms', label: '短信通道配置', type: 'textarea' }, { key: 'analyticsCode', label: '第三方统计代码', type: 'textarea' }, { key: 'payment', label: '支付/退款服务配置', type: 'textarea' }];
    return [];
  }
  async function renderSettingsPage(root, scope, key, title, sub) {
    var data = await api('/settings?scope=' + scope + '&key=' + encodeURIComponent(key)); var cfg = settingsFields(key); var val = (data.settings[key] && data.settings[key].value) || {};
    var currentUpdatedAt = data.settings[key] ? Number(data.settings[key].updatedAt || 0) : 0;
    var fields = cfg.map(function (f) { return Object.assign({}, f, { value: val[f.key] !== undefined ? val[f.key] : f.default }); });
    var editPerm = scope === 'platform' ? 'platform.security.manage' : (key === 'security' ? 'tenant.security.manage' : (key === 'seo' || key === 'content' ? 'tenant.seo.manage' : (key === 'integrations' || key === 'service' ? 'tenant.integrations.manage' : 'tenant.site.manage')));
    var canEdit = can(editPerm);
    var supportHtml = '';
    if (scope === 'tenant' && key === 'security') {
      var supportGrants = []; var sq = state.query || new URLSearchParams(); var sgPage = Math.max(1, Number(sq.get('sgPage')) || 1); var sgSize = Number(sq.get('sgSize')) || 10; if ([5, 10, 20].indexOf(sgSize) < 0) sgSize = 10;
      var sgTotal = 0; var sgPages = 1;
      if (can('tenant.security.view') || can('tenant.security.manage')) {
        try {
          var sgd = await api('/tenant/support-grants?page=' + sgPage + '&pageSize=' + sgSize); supportGrants = sgd.grants || []; sgTotal = Number(sgd.total || supportGrants.length); sgPages = Math.max(1, Number(sgd.pages || Math.ceil(sgTotal / sgSize)));
          if (sgPage > sgPages) { sgPage = sgPages; sgd = await api('/tenant/support-grants?page=' + sgPage + '&pageSize=' + sgSize); supportGrants = sgd.grants || []; sgTotal = Number(sgd.total || supportGrants.length); sgPages = Math.max(1, Number(sgd.pages || Math.ceil(sgTotal / sgSize))); }
        } catch (e) {}
      }
      var supportManage = can('tenant.security.manage');
      supportHtml = '<div class="a-card" style="margin-top:14px"><h2>平台支持模式授权</h2><p class="a-muted">授权平台管理员在有效期内以完整支持视角进入租户后台排查问题；未授权进入仅可查看受限信息，撤销立即生效。</p>' +
        (supportManage ? '<div class="a-actions" style="margin-bottom:8px"><button class="a-btn a-btn-primary" id="a-sg-create" type="button">＋ 新增支持授权</button></div>' : '') +
        tableHtml([
          { label: '平台管理员', html: function (r) { return '<b>' + esc(r.platformName || '—') + '</b><div class="a-faint">' + esc(r.platformEmail || '') + '</div>'; } },
          { label: '原因', key: 'reason' },
          { label: '到期时间', html: function (r) { return esc(fmtTime(r.expiresAt)); } },
          { label: '状态', html: function (r) { return r.revokedAt ? badge('revoked') : badge(Number(r.expiresAt) > Date.now() ? 'active' : 'expired'); } },
          { label: '操作', html: function (r) { return (supportManage && !r.revokedAt && Number(r.expiresAt) > Date.now()) ? '<button class="a-btn a-btn-sm a-btn-danger" type="button" data-sg-revoke="' + esc(r.id) + '">撤销</button>' : '—'; } }
        ], supportGrants, '暂无平台支持授权') +
        '<div class="a-pager" data-sg-pager><span class="a-pager-info">共 <b>' + sgTotal + '</b> 条 · 第 <b>' + sgPage + '</b> / ' + sgPages + ' 页</span><span class="a-pager-gap"></span><select class="a-select a-inline" id="sg-page-size">' + selectOpts([[5, '5 条/页'], [10, '10 条/页'], [20, '20 条/页']], sgSize) + '</select><button class="a-btn a-btn-sm" id="sg-prev"' + (sgPage <= 1 ? ' disabled' : '') + '>上一页</button><button class="a-btn a-btn-sm" id="sg-next"' + (sgPage >= sgPages ? ' disabled' : '') + '>下一页</button></div></div>';
    }
    root.innerHTML = pageHead(title, sub || '配置保存到服务端并立即生效；敏感密钥只保存在 Worker Secret/私有配置中', canEdit ? '' : '<span class="a-badge warn">只读</span>') + '<div class="a-card"><form id="a-settings-form" class="a-form"><div class="a-two">' + fields.map(function (f) { return fieldHtml(f, f.value); }).join('') + '</div><div class="a-field"><label>操作原因（写入审计日志）</label><textarea class="a-textarea" id="a-settings-reason" placeholder="请填写修改原因"></textarea></div><div id="a-settings-error" class="a-error" hidden></div><div class="a-actions">' + (canEdit ? '<button class="a-btn a-btn-primary" type="submit">保存设置</button>' : '<button class="a-btn" type="button" disabled title="当前角色没有修改权限">没有修改权限</button>') + '</div></form></div>' + supportHtml;
    if (!canEdit) $$('#a-settings-form input, #a-settings-form select, #a-settings-form textarea', root).forEach(function (el) { el.disabled = true; });
    $('#a-settings-form').addEventListener('submit', async function (e) {
      e.preventDefault(); var err = $('#a-settings-error'); err.hidden = true; var reason = $('#a-settings-reason').value.trim(); if (!reason) { err.hidden = false; err.textContent = '请填写操作原因'; return; }
      var out = {}; fields.forEach(function (f) { var el = $('[data-field="' + f.key + '"]', root); if (!el) return; out[f.key] = f.type === 'checkbox' ? el.checked : (f.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value); });
      try { await api('/settings', { method: 'PUT', body: { scope: scope, key: key, value: out, reason: reason, expectedUpdatedAt: currentUpdatedAt } }); toast('设置已保存'); renderRoute(state.route, root); } catch (ex) { err.hidden = false; err.textContent = errMsg(ex); }
    });
    function sgGo(nq) { var s = new URLSearchParams((state.query || new URLSearchParams()).toString()); s.set('sgPage', String((nq && nq.page) || sgPage)); s.set('sgSize', String((nq && nq.pageSize) || sgSize)); navigate('/tenant/security?' + s.toString()); }
    if ($('#sg-page-size')) $('#sg-page-size').addEventListener('change', function () { sgGo({ page: 1, pageSize: Number(this.value) }); });
    if ($('#sg-prev')) $('#sg-prev').addEventListener('click', function () { if (sgPage > 1) sgGo({ page: sgPage - 1, pageSize: sgSize }); });
    if ($('#sg-next')) $('#sg-next').addEventListener('click', function () { if (sgPage < sgPages) sgGo({ page: sgPage + 1, pageSize: sgSize }); });
    if ($('#a-sg-create')) $('#a-sg-create').addEventListener('click', async function () {
      var r = await openForm({ title: '新增平台支持授权', fields: [{ key: 'platformEmail', label: '平台管理员邮箱', type: 'email', required: true }, { key: 'hours', label: '有效时长（1-72 小时）', type: 'number', default: 24, required: true }, { key: 'reason', label: '授权原因', type: 'textarea', required: true }], submitLabel: '授权', onSubmit: function (d) { return api('/tenant/support-grants', { method: 'POST', body: { platformEmail: d.platformEmail, hours: Number(d.hours), reason: d.reason } }); } });
      if (r) { toast('已新增支持授权'); renderRoute(state.route, root); }
    });
    $$('[data-sg-revoke]', root).forEach(function (b) { b.addEventListener('click', async function () { var r = await promptAction('撤销平台支持授权', '撤销后该平台管理员立即失去当前租户的完整支持权限。', { danger: true, submitLabel: '撤销授权', onConfirm: function (x) { return api('/tenant/support-grants/' + encodeURIComponent(b.getAttribute('data-sg-revoke')), { method: 'DELETE', body: { reason: x.reason } }); } }); if (r) { toast('已撤销'); renderRoute(state.route, root); } }); });
  }

  /* ---------------- generic records ---------------- */
  function can(perm) {
    if (!state.me) return false;
    if (state.me.isSuper) return true;
    var p = state.me.permissions || {};
    if (p['*']) return true;
    if (!perm) return false;
    if (p[perm]) return true;
    // 角色允许使用 module.* 通配（如 tenant.users.*），需按前缀展开匹配
    var dot = perm.indexOf('.');
    while (dot > 0) {
      if (p[perm.slice(0, dot) + '.*']) return true;
      dot = perm.indexOf('.', dot + 1);
    }
    if (Array.isArray(state.me.permissionList) && state.me.permissionList.indexOf(perm) >= 0) return true;
    return false;
  }
  var RECORD_STATUS_LABELS = { draft: '草稿', pending_review: '待审核', published: '已发布', offline: '已下线', trash: '回收站', active: '启用', inactive: '停用', pending: '待处理', processing: '处理中', paid: '已支付', cancelled: '已取消', refunded: '已退款', success: '成功', failed: '失败', read: '已读', unread: '未读' };
  function recordStatusLabel(s) { return RECORD_STATUS_LABELS[s] || s; }
  var NOTIFICATION_TYPE_LABELS = { password_reset: '密码重置', muted: '禁言通知', account_ban: '账号封禁', account_unban: '账号解封', appeal_approved: '申诉通过', appeal_rejected: '申诉驳回', realname_approved: '实名通过', realname_rejected: '实名驳回', subscription: '套餐变更', tenant_status: '租户状态', support_request: '支持请求', tenant_created: '租户创建', tenant_renew: '租户续费', user_created: '用户创建', admin_created: '管理员创建', invite: '邀请', tag: '标签', level: '等级' };
  function notificationTypeLabel(t) { return NOTIFICATION_TYPE_LABELS[t] || t || '—'; }
  function displayValue(v) { if (v === undefined || v === null || v === '') return '—'; if (typeof v === 'boolean') return v ? '是' : '否'; if (typeof v === 'object') return JSON.stringify(v); return String(v); }
  function recordColumns(cfg, resource) {
    var fields = (cfg.fields || []).filter(function (f) { return f.key !== 'status'; });
    var cols = [{ label: fields[0] ? fields[0].label : '名称', html: function (r) { var v = fields[0] ? r.data[fields[0].key] : r.name; var extra = fields[1] ? '<div class="a-faint">' + esc(displayValue(r.data[fields[1].key])) + '</div>' : ''; return '<b>' + esc(displayValue(v)) + '</b>' + extra; } }];
    fields.slice(2, 5).forEach(function (f) { cols.push({ label: f.label, html: function (r) { var v = r.data[f.key]; if (f.type === 'datetime') v = fmtTime(v); return esc(displayValue(v)).slice(0, 500); } }); });
    cols.push({ label: '状态', html: function (r) { return badge(r.status); } });
    return cols;
  }
  function recordDetailHtml(row, cfg) {
    var fields = cfg.fields || [];
    var html = '<div class="a-detail-grid">';
    html += '<div class="a-kv"><span>记录ID</span><b class="a-mono">' + esc(row.id) + '</b></div>';
    fields.forEach(function (f) {
      var v = row.data ? row.data[f.key] : '';
      if (f.type === 'datetime') v = fmtTime(v);
      html += '<div class="a-kv"><span>' + esc(f.label || f.key) + '</span><b>' + esc(displayValue(v)) + '</b></div>';
    });
    html += '<div class="a-kv"><span>状态</span><b>' + badge(row.status) + '</b></div>';
    html += '<div class="a-kv"><span>创建时间</span><b>' + esc(fmtTime(row.createdAt)) + '</b></div>';
    html += '<div class="a-kv"><span>更新时间</span><b>' + esc(fmtTime(row.updatedAt)) + '</b></div>';
    html += '</div>';
    return html;
  }
  async function renderRecords(root, resource, opts) {
    opts = opts || {}; var cfg = state.resources[resource]; if (!cfg) { try { state.resources = (await api('/meta/resources')).resources || {}; } catch (e) {} cfg = state.resources[resource]; }
    if (!cfg) { root.innerHTML = pageHead(opts.title || resource, '') + '<div class="a-error">当前账号没有该模块的查看权限。</div>'; return; }
    var q = state.query || new URLSearchParams();
    var page = Math.max(1, Number(q.get('page')) || 1);
    var pageSize = Number(q.get('pageSize')) || 20; if ([10, 20, 50, 100].indexOf(pageSize) < 0) pageSize = 20;
    var qs = new URLSearchParams(); if (q.get('q')) qs.set('q', q.get('q')); if (q.get('status')) qs.set('status', q.get('status')); if (opts.status) qs.set('status', opts.status); qs.set('page', String(page)); qs.set('pageSize', String(pageSize));
    var data = await api('/records/' + resource + '?' + qs.toString());
    if (page > Number(data.pages || 1)) { page = Math.max(1, Number(data.pages) || 1); qs.set('page', String(page)); data = await api('/records/' + resource + '?' + qs.toString()); }
    var rows = data.records || [];
    var actions = '';
    if (cfg.permManage && can(cfg.permManage) && !opts.noCreate) actions += '<button class="a-btn a-btn-primary" data-record-new>＋ 新建</button>';
    if (cfg.export && can(cfg.export)) actions += '<button class="a-btn" data-record-export>导出 CSV</button>';
    var statusField = (cfg.fields || []).filter(function (f) { return f.key === 'status'; })[0];
    var statuses = (statusField && statusField.options) || ['active', 'inactive'];
    var fixedStatus = opts.status || '';
    var statusHtml = fixedStatus ? '<span class="a-badge">' + esc(recordStatusLabel(fixedStatus)) + '</span>' : selectOpts([['', '全部状态']].concat(statuses.map(function (s) { return [s, recordStatusLabel(s)]; })), q.get('status') || '');
    function currentStatus() { var el = $('#r-status'); return fixedStatus || (el ? el.value : (q.get('status') || '')); }
    var total = Number(data.total) || 0, pages = Math.max(1, Number(data.pages) || 1);
    var desc = (cfg.fields || []).filter(function (f) { return f.type !== 'textarea' && f.key !== 'status' && f.key !== 'name' && f.key !== 'title' && f.key !== 'content' && f.key !== 'body' && f.key !== 'password'; }).slice(0, 2).map(function (f) { return f.label || f.key; }).join(' / ');
    var batchOps = [];
    if (resource === 'articles' && !fixedStatus) {
      if (can('tenant.articles.review')) { batchOps.push(['approve', '批量审核通过'], ['reject', '批量驳回']); }
      if (can('tenant.articles.offline')) batchOps.push(['offline', '批量下线']);
      if (can('tenant.articles.trash')) batchOps.push(['trash', '批量移入回收站']);
    }
    var canBatch = batchOps.length > 0;
    var recCols = recordColumns(cfg, resource);
    if (canBatch) recCols = [{ label: '', html: function (r) { return '<input type="checkbox" data-record-check value="' + esc(r.id) + '" aria-label="选择文章 ' + esc(r.name || r.id) + '">'; } }].concat(recCols);
    recCols = recCols.concat([{ label: '操作', html: function (r) { return recordButtons(r, resource, cfg); } }]);
    root.innerHTML = pageHead(opts.title || cfg.label, (opts.sub || '所有记录均实时写入服务端数据库，并带租户隔离与操作审计') + ' · 共 ' + total + ' 条', actions) +
      '<div class="a-card"><div class="a-toolbar"><input class="a-input a-inline" id="r-q" aria-label="搜索名称、状态或内容" placeholder="搜索名称 / 状态 / 内容" value="' + esc(q.get('q') || '') + '">' + (fixedStatus ? '<span class="a-toolbar-hint">当前视图固定状态：' + esc(fixedStatus) + '</span>' : '<select class="a-select a-inline" id="r-status" aria-label="按状态筛选">' + statusHtml + '</select>') + '<button class="a-btn" id="r-search">筛选</button>' + (desc ? '<span class="a-toolbar-hint">字段：' + esc(desc) + '</span>' : '') + '</div>' +
      (canBatch ? '<div class="a-toolbar" data-record-batch><label class="a-check"><input type="checkbox" id="record-all"> 全选本页</label><select class="a-select a-inline" id="record-batch-action" aria-label="选择文章批量操作">' + selectOpts(batchOps, batchOps[0][0]) + '</select><button class="a-btn" id="record-batch-go" type="button">执行批量操作</button></div>' : '') +
      tableHtml(recCols, rows, '暂无数据') +
      '<div class="a-pager" data-record-pager><span class="a-pager-info">共 <b>' + total + '</b> 条 · 第 <b>' + page + '</b> / ' + pages + ' 页</span><span class="a-pager-gap"></span>' +
        '<select class="a-select a-inline" id="r-page-size">' + selectOpts([[10, '10 条/页'], [20, '20 条/页'], [50, '50 条/页'], [100, '100 条/页']], pageSize) + '</select>' +
        '<button class="a-btn a-btn-sm" id="r-prev"' + (page <= 1 ? ' disabled' : '') + '>上一页</button>' +
        '<button class="a-btn a-btn-sm" id="r-next"' + (page >= pages ? ' disabled' : '') + '>下一页</button>' +
        '<input class="a-input a-inline" id="r-jump" type="number" min="1" max="' + pages + '" value="' + page + '" aria-label="跳转页码">' +
        '<button class="a-btn a-btn-sm" id="r-jump-go">跳转</button></div></div>';
    function go(nq) { var s = new URLSearchParams(); Object.keys(nq).forEach(function (k) { if (nq[k] !== '' && nq[k] !== undefined && nq[k] !== null) s.set(k, nq[k]); }); if (!s.get('pageSize')) s.set('pageSize', String(pageSize)); var base = state.route.split('?')[0]; navigate(base + (s.toString() ? '?' + s.toString() : '')); }
    $('#r-search').addEventListener('click', function () { go({ q: $('#r-q').value.trim(), status: currentStatus(), page: 1, pageSize: pageSize }); });
    $('#r-page-size').addEventListener('change', function () { go({ q: q.get('q') || '', status: currentStatus(), page: 1, pageSize: Number(this.value) }); });
    $('#r-prev').addEventListener('click', function () { if (page > 1) go({ q: q.get('q') || '', status: currentStatus(), page: page - 1, pageSize: pageSize }); });
    $('#r-next').addEventListener('click', function () { if (page < pages) go({ q: q.get('q') || '', status: currentStatus(), page: page + 1, pageSize: pageSize }); });
    $('#r-jump-go').addEventListener('click', function () { var n = Math.max(1, Math.min(pages, Number($('#r-jump').value) || 1)); go({ q: q.get('q') || '', status: currentStatus(), page: n, pageSize: pageSize }); });
    $('#r-jump').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('#r-jump-go').click(); } });
    var byId = {}; rows.forEach(function (r) { byId[r.id] = r; });
    $$('[data-record-new]', root).forEach(function (b) { b.addEventListener('click', function () { openRecordForm(null, resource, cfg, opts, root); }); });
    $$('[data-record-edit]', root).forEach(function (b) { b.addEventListener('click', function () { openRecordForm(byId[b.getAttribute('data-record-edit')], resource, cfg, opts, root); }); });
    $$('[data-record-detail]', root).forEach(function (b) { b.addEventListener('click', function () { var row = byId[b.getAttribute('data-record-detail')]; openInfo(cfg.label + ' · 详情', recordDetailHtml(row, cfg), true); }); });
    $$('[data-record-delete]', root).forEach(function (b) { b.addEventListener('click', async function () { var row = byId[b.getAttribute('data-record-delete')]; var r = await promptAction('删除' + cfg.label, '删除后不可恢复（写入审计日志）。', { danger: true, submitLabel: '删除', onConfirm: function (x) { return api('/records/' + resource + '/' + row.id, { method: 'DELETE', body: { reason: x.reason } }); } }); if (r) { toast('已删除'); renderRoute(state.route, root); } }); });
    $$('[data-record-action]', root).forEach(function (b) { b.addEventListener('click', async function () { var row = byId[b.getAttribute('data-record-id')]; var action = b.getAttribute('data-record-action'); if (action === 'schedule') { var sf = await openForm({ title: '定时发布 · ' + row.name, fields: [{ key: 'scheduledAt', label: '定时发布时间', type: 'datetime', required: true }, { key: 'reason', label: '操作原因', type: 'textarea', required: true }], values: { scheduledAt: (row.data && row.data.scheduledAt) || '' }, submitLabel: '设置定时发布', onSubmit: function (d) { return api('/records/articles/' + row.id + '/actions', { method: 'POST', body: { action: 'schedule', scheduledAt: d.scheduledAt, reason: d.reason } }); } }); if (sf) { toast('已设置定时发布'); renderRoute(state.route, root); } return; } var requireR = ['reject', 'offline', 'trash', 'delete'].indexOf(action) >= 0; var title = ({ submit: '提交审核', approve: '审核通过', reject: '审核驳回', offline: '下线文章', trash: '移入回收站', restore: '恢复文章', delete: '彻底删除文章', pin: '置顶/取消置顶', recommend: '推荐/取消推荐' }[action] || action); if (requireR) { var pr = await promptAction(title, '操作会校验状态条件并写入审计日志。', { danger: action === 'delete', submitLabel: '确认', onConfirm: function (x) { return api('/records/articles/' + row.id + '/actions', { method: 'POST', body: { action: action, reason: x.reason } }); } }); if (pr) { toast('操作成功'); renderRoute(state.route, root); } } else { var r = await promptAction(title + '（请填写原因）', '操作会校验状态条件并写入审计日志。', { submitLabel: '确认', onConfirm: function (x) { return api('/records/articles/' + row.id + '/actions', { method: 'POST', body: { action: action, reason: x.reason } }); } }); if (r) { toast('操作成功'); renderRoute(state.route, root); } } }); });
    if (canBatch) {
      var allRecordCb = $('#record-all', root);
      if (allRecordCb) allRecordCb.addEventListener('change', function () { $$('[data-record-check]', root).forEach(function (c) { c.checked = allRecordCb.checked; }); });
      var batchGo = $('#record-batch-go', root);
      if (batchGo) batchGo.addEventListener('click', async function () {
        var ids = $$('[data-record-check]', root).filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
        if (!ids.length) { toast('请先勾选文章', 'fail'); return; }
        var action = $('#record-batch-action').value;
        var titles = { approve: '批量审核通过', reject: '批量驳回', offline: '批量下线', trash: '批量移入回收站' };
        var r = await promptAction(titles[action] || '批量操作文章', '将对选中的 ' + ids.length + ' 篇文章执行操作，并跳过状态不允许的条目。', { danger: action === 'trash', submitLabel: '确认执行', onConfirm: function (x) { return api('/records/articles/batch', { method: 'POST', body: { ids: ids, action: action, reason: x.reason } }); } });
        if (r) { toast('已处理 ' + Number(r.changed || 0) + ' 篇' + (r.errors && r.errors.length ? '，失败 ' + r.errors.length + ' 篇' : '')); renderRoute(state.route, root); }
      });
    }
    $$('[data-record-export]', root).forEach(function (b) { b.addEventListener('click', async function () { var r = await promptAction('导出 ' + cfg.label, '导出将写入审计日志。', { submitLabel: '导出', onConfirm: async function (x) { await download('/records/' + resource + '/export?' + qs.toString(), resource + '.csv', x.reason); return true; } }); if (r) toast('导出已开始'); }); });
  }
  function recordButtons(r, resource, cfg) {
    var b = '<div class="a-table-actions">';
    b += '<button class="a-btn a-btn-sm" data-record-detail="' + esc(r.id) + '">详情</button>';
    if (resource === 'articles') {
      var s = r.status;
      if (s === 'draft' && can('tenant.articles.edit')) b += '<button class="a-btn a-btn-sm" data-record-action="submit" data-record-id="' + esc(r.id) + '">提交审核</button>';
      if (s === 'pending_review') { if (can('tenant.articles.review')) b += '<button class="a-btn a-btn-sm" data-record-action="approve" data-record-id="' + esc(r.id) + '">审核通过</button><button class="a-btn a-btn-sm a-btn-danger" data-record-action="reject" data-record-id="' + esc(r.id) + '">驳回</button>'; }
      if (s === 'published') { if (can('tenant.articles.offline')) b += '<button class="a-btn a-btn-sm" data-record-action="offline" data-record-id="' + esc(r.id) + '">下线</button>'; }
      if (['published', 'offline'].indexOf(s) >= 0) { if (can('tenant.articles.pin')) b += '<button class="a-btn a-btn-sm" data-record-action="pin" data-record-id="' + esc(r.id) + '">' + (r.data.pinned ? '取消置顶' : '置顶') + '</button>'; if (can('tenant.articles.recommend')) b += '<button class="a-btn a-btn-sm" data-record-action="recommend" data-record-id="' + esc(r.id) + '">' + (r.data.recommended ? '取消推荐' : '推荐') + '</button>'; }
      if (s === 'trash') { if (can('tenant.articles.trash')) b += '<button class="a-btn a-btn-sm" data-record-action="restore" data-record-id="' + esc(r.id) + '">恢复</button>'; if (can('tenant.articles.delete')) b += '<button class="a-btn a-btn-sm a-btn-danger" data-record-action="delete" data-record-id="' + esc(r.id) + '">彻底删除</button>'; }
      else if (can('tenant.articles.trash') && s !== 'published') b += '<button class="a-btn a-btn-sm" data-record-action="trash" data-record-id="' + esc(r.id) + '">移入回收站</button>';
      if (can('tenant.articles.edit') && s !== 'trash') { b += '<button class="a-btn a-btn-sm" data-record-action="schedule" data-record-id="' + esc(r.id) + '">' + (r.data.scheduledAt ? '修改定时' : '定时发布') + '</button><button class="a-btn a-btn-sm" data-record-edit="' + esc(r.id) + '">编辑</button>'; }
    } else {
      if (can(cfg.permEdit || cfg.permManage || '')) b += '<button class="a-btn a-btn-sm" data-record-edit="' + esc(r.id) + '">编辑</button>';
      if (can(cfg.permManage || '')) b += '<button class="a-btn a-btn-sm a-btn-danger" data-record-delete="' + esc(r.id) + '">删除</button>';
    }
    return b + '</div>';
  }
  async function openRecordForm(record, resource, cfg, opts, root) {
    var fields = cfg.fields.slice(); if (!record) { fields = fields.filter(function (f) { return f.key !== 'status'; }); }
    if (record && resource === 'articles') fields = fields.filter(function (f) { return f.key !== 'status'; });
    fields = fields.map(function (f) { return f.key === 'status' && Array.isArray(f.options) ? Object.assign({}, f, { options: f.options.map(function (s) { var v = Array.isArray(s) ? s[0] : s; return [v, recordStatusLabel(v)]; }) }) : f; });
    fields = fields.concat([{ key: 'reason', label: '操作原因（可选，写入审计）', type: 'textarea' }]);
    var values = {}; if (record) { Object.keys(record.data || {}).forEach(function (k) { values[k] = record.data[k]; }); }
    var r = await openForm({ title: (record ? '编辑' : '新建') + cfg.label, fields: fields, values: record ? values : null, wide: true, submitLabel: '保存', onSubmit: function (d) { var body = Object.assign({}, d); delete body.reason; if (d.reason) body.reason = d.reason; if (record) return api('/records/' + resource + '/' + record.id, { method: 'PATCH', body: body }); return api('/records/' + resource, { method: 'POST', body: body }); } });
    if (r) { toast('已保存'); renderRoute(state.route, root); }
  }
  async function renderSubscription(root) {
    var plans = (await api('/tenant/plans')).plans || [];
    var t = {};
    if (canAny(['tenant.dashboard.view', 'tenant.stats.view'])) { try { t = (await api('/overview')).tenant || {}; } catch (e) {} }
    if (!t || !t.id) {
      try { await refreshSession(); } catch (e) {}
      var mt = (state.me && state.me.tenant) || {};
      var planInfo = plans.filter(function (p) { return p.id === mt.planId; })[0];
      t = Object.assign({}, mt, { planName: planInfo ? planInfo.name : (mt.planId || '—') });
    }
    var recs = [];
    if (can('tenant.subscription.view')) { try { recs = (await api('/records/subscription?pageSize=50')).records || []; } catch (e) {} }
    var canManage = can('tenant.subscription.manage');
    root.innerHTML = pageHead('订阅与账单', '当前套餐、到期时间、升级/续费/取消订阅与账单记录', canManage ? '<button class="a-btn a-btn-primary" id="a-sub-upgrade">升级套餐</button><button class="a-btn" id="a-sub-renew">续费</button>' : '') +
      '<div class="a-card"><h2>当前套餐</h2><div class="a-detail-grid"><div class="a-kv"><span>套餐</span><b>' + esc(t.planName || t.planId || '—') + '</b></div><div class="a-kv"><span>状态</span><b>' + badge(t.status) + '</b></div><div class="a-kv"><span>到期时间</span><b>' + esc(fmtTime(t.expiresAt)) + '</b></div><div class="a-kv"><span>试用结束</span><b>' + esc(fmtTime(t.trialEndsAt)) + '</b></div><div class="a-kv"><span>自动续费/取消</span><b>' + (t.cancelAtPeriodEnd ? '已设置到期后取消' : '正常') + '</b></div><div class="a-kv"><span>配额</span><b class="a-json">' + jsonText(t.quotas) + '</b></div></div>' +
      (canManage ? '<div class="a-actions" style="margin-top:12px">' + (t.cancelAtPeriodEnd ? '<button class="a-btn" id="a-sub-resume">恢复订阅</button>' : '<button class="a-btn a-btn-danger" id="a-sub-cancel">取消订阅</button>') + '</div>' : '') +
      '<p class="a-muted" style="margin-top:10px">支付渠道未配置时，套餐变更通过后台直接生效并写入账单与审计日志。</p></div>' +
      '<div class="a-card"><h2>账单记录</h2>' + tableHtml([{ label: '名称', key: 'name' }, { label: '类型', html: function (r) { return esc(r.data.type || '—'); } }, { label: '金额（分）', html: function (r) { return esc(r.data.amountCents || 0); } }, { label: '状态', html: function (r) { return badge(r.status); } }, { label: '时间', html: function (r) { return esc(fmtTime(r.createdAt)); } }], recs, '暂无账单记录') + '</div>';
    function openChange(isRenew) {
      var fields = [];
      if (!isRenew) fields.push({ key: 'planId', label: '目标套餐', type: 'select', options: plans.map(function (p) { return [p.id, p.name + ' · ¥' + (p.priceMonthCents / 100) + '/月']; }), required: true });
      fields.push({ key: 'months', label: '时长（月）', type: 'number', default: 1, required: true }, { key: 'reason', label: '操作原因', type: 'textarea', required: true });
      openForm({ title: isRenew ? '续费当前套餐' : '升级套餐', fields: fields, submitLabel: '确认变更', onSubmit: function (x) {
        var body = { action: isRenew ? 'renew' : 'upgrade', months: x.months, reason: x.reason };
        if (!isRenew) body.planId = x.planId;
        return api('/tenant/subscription/actions', { method: 'POST', body: body });
      } }).then(async function (r) { if (r) { toast('套餐已更新'); try { await refreshSession(); } catch (e) {} renderRoute('/tenant/subscription', root); refreshAdminBar(); } });
    }
    if ($('#a-sub-upgrade') && can('tenant.subscription.manage')) $('#a-sub-upgrade').addEventListener('click', function () { openChange(false); });
    if ($('#a-sub-renew') && can('tenant.subscription.manage')) $('#a-sub-renew').addEventListener('click', function () { openChange(true); });
    if ($('#a-sub-cancel')) $('#a-sub-cancel').addEventListener('click', async function () { var r = await promptAction('取消订阅', '付费订阅取消后当前周期结束时降级；试用期取消即时失效。', { danger: true, submitLabel: '确认取消', onConfirm: function (x) { return api('/tenant/subscription/actions', { method: 'POST', body: { action: 'cancel', reason: x.reason } }); } }); if (r) { toast('已更新'); try { await refreshSession(); } catch (e) {} renderRoute('/tenant/subscription', root); refreshAdminBar(); } });
    if ($('#a-sub-resume')) $('#a-sub-resume').addEventListener('click', async function () { var r = await promptAction('恢复订阅', '取消到期后降级的设置将被清除。', { submitLabel: '确认', onConfirm: function (x) { return api('/tenant/subscription/actions', { method: 'POST', body: { action: 'resume', reason: x.reason } }); } }); if (r) { toast('已恢复'); try { await refreshSession(); } catch (e) {} renderRoute('/tenant/subscription', root); } });
  }

  async function renderPlatformOps(root) {
    await renderOverviewPage(root, true); var box = document.createElement('div'); root.appendChild(box); await renderRecords(box, 'ops-tasks', { title: '运维监控与任务调度', sub: '系统运行指标、异常告警与任务调度记录' });
  }
  async function renderTenantStats(root) { await renderOverviewPage(root, false); }

  function recordRouteMap() {
    return {
      '/platform/packs': 'packs', '/platform/orders': 'orders', '/platform/refunds': 'refunds', '/platform/invoices': 'invoices', '/platform/coupons': 'coupons', '/platform/trial-rules': 'trial-rules', '/platform/risk': 'risk', '/platform/plugins': 'plugins',
      '/tenant/articles': 'articles', '/tenant/categories': 'categories', '/tenant/tags': 'content-tags', '/tenant/series': 'series', '/tenant/comments': 'comments', '/tenant/reports': 'reports', '/tenant/messages': 'messages', '/tenant/subscription': 'subscription', '/tenant/membership': 'membership', '/tenant/monetization': 'monetization', '/tenant/settlements': 'settlements', '/tenant/backups': 'backups'
    };
  }
  function renderNoAccess(root) {
    var u = state.me && state.me.user || {};
    root.innerHTML = pageHead('欢迎使用管理平台', '当前账号暂无管理菜单权限') +
      '<div class="a-card a-empty"><div class="a-avatar" style="margin:0 auto 12px">' + esc(String((u.name || u.nickname || '用').slice(0, 1))) + '</div>' +
      '<h2>当前账号暂无可访问的管理菜单</h2><p class="a-muted">' + esc(u.name || u.nickname || '当前账号') + ' 已成功登录。请让租户管理员在「角色与权限」中为你的角色分配菜单/按钮权限，或重新邀请并指定角色；分配后可点击右上角刷新。</p>' +
      '<p class="a-faint">有效范围：' + esc(state.me && state.me.effectiveScope === 'platform' ? '平台管理' : '租户管理') + '</p></div>';
  }

  async function renderRoute(path, root) {
    path = String(path || '/').split('?')[0];
    root = root || $('#pagePane') || $('#listPane') || ctx.root || ctx.contentRoot || document.body;
    // 前端只做提前拦截与提示；服务端仍会对每个接口独立校验权限。
    if (state.me && state.me.effectiveScope && !state.me.isSuper) {
      var hasCatalog = Array.isArray(state.me.permissionList) || Object.keys(state.me.permissions || {}).length > 0;
      if (hasCatalog && !canRoute(path)) {
        root.innerHTML = pageHead('没有访问权限', '当前账号无权访问此管理页面') + '<div class="a-card a-empty"><h2>权限不足</h2><p class="a-muted">账号 ' + esc((state.me.user && (state.me.user.name || state.me.user.nickname)) || '') + ' 当前角色没有此菜单权限。请联系管理员在「角色与权限」中分配权限。</p><button class="a-btn" data-go-route="/tenant/no-access" type="button">返回</button></div>';
        $$('[data-go-route]', root).forEach(function (b) { b.addEventListener('click', function () { navigate(b.getAttribute('data-go-route')); }); });
        return;
      }
    }
    if (path === '/platform/overview') { await renderOverviewPage(root, true); return; }
    if (path === '/platform/tenants') { await renderTenants(root, false); return; }
    if (path === '/platform/tenant-trash') { await renderTenants(root, true); return; }
    if (path === '/platform/plans') { await renderPlans(root); return; }
    if (path === '/platform/admins') { await renderAdmins(root); return; }
    if (path === '/platform/roles') { await renderRoles(root, 'platform'); return; }
    if (path === '/tenant/roles') { await renderRoles(root, 'tenant'); return; }
    if (path === '/tenant/permissions') { await renderPermissionMatrix(root, 'tenant'); return; }
    if (path === '/tenant/system') { await renderSystemHub(root, false); return; }
    if (path === '/tenant/quotas') { await renderTenantQuotas(root); return; }
    if (path === '/platform/security') { await renderSettingsPage(root, 'platform', 'security', '全局安全配置', '登录安全、密码策略、滑块验证、IP 黑白名单'); return; }
    if (path === '/platform/system') { await renderSystemHub(root, true); return; }
    if (path === '/platform/permissions') { await renderPermissionMatrix(root, 'platform'); return; }
    if (path === '/platform/menus') { await renderPlatformMenus(root); return; }
    if (path === '/platform/quotas') { await renderPlatformQuotas(root); return; }
    if (path === '/platform/announcements') { await renderAnnouncements(root); return; }
    if (path === '/platform/audit' || path === '/tenant/audit') { await renderAudit(root); return; }
    if (path === '/platform/ops') { await renderPlatformOps(root); return; }
    if (path === '/tenant/no-access') { renderNoAccess(root); return; }
    if (path === '/tenant/dashboard') { await renderOverviewPage(root, false); return; }
    if (path === '/tenant/stats') { await renderTenantStats(root); return; }
    if (path === '/tenant/users') { await renderUsers(root); return; }
    if (path === '/tenant/user-tags') { await renderUserTags(root); return; }
    if (path === '/tenant/blacklists') { await renderBlacklists(root); return; }
    if (path === '/tenant/realname') { await renderRealname(root); return; }
    if (path === '/tenant/appeals') { await renderAppeals(root); return; }
    if (path === '/tenant/temp-grants') { await renderTempGrants(root); return; }
    if (path === '/tenant/menus') { await renderMenus(root); return; }
    if (path === '/tenant/site') { await renderSettingsPage(root, 'tenant', 'site', '基础信息与外观', '站点名称、LOGO、备案号、主题模板、导航菜单'); return; }
    if (path === '/tenant/security') { await renderSettingsPage(root, 'tenant', 'security', '登录与安全设置', '登录方式、滑块验证、密码策略、会话与域名跳转'); return; }
    if (path === '/tenant/seo') { await renderSettingsPage(root, 'tenant', 'seo', '内容与 SEO 设置', '发布规则、标题描述、sitemap、robots、RSS 与结构化数据'); return; }
    if (path === '/tenant/integrations') { await renderSettingsPage(root, 'tenant', 'integrations', '第三方服务', '存储、邮件/SMS、统计代码与支付服务'); return; }
    if (path === '/tenant/subscription') { await renderSubscription(root); return; }
    if (path === '/tenant/article-trash') { await renderRecords(root, 'articles', { title: '草稿箱与回收站', status: 'trash', noCreate: true }); return; }
    if (path === '/tenant/twin') {
      if (!window.AdminTwin) { root.innerHTML = pageHead('数据孪生工作台', '多维表格与 3D 场景') + '<div class="a-card a-empty"><h2>孪生模块未加载</h2><p class="a-muted">请强制刷新页面后重试。</p></div>'; return; }
      await window.AdminTwin.render(root, { api: api, can: can, toast: toast, errMsg: errMsg, esc: esc, fmtTime: fmtTime, promptAction: promptAction, pageHead: pageHead, openForm: openForm, openInfo: openInfo, state: state, $: $, $$: $$ });
      return;
    }
    var map = recordRouteMap(); if (map[path]) { await renderRecords(root, map[path], {}); return; }
    root.innerHTML = pageHead('未找到页面', path) + '<div class="a-card a-empty">当前路由没有对应页面。</div>';
  }


  function exitSupport() {
    var t = null; try { t = sessionStorage.getItem(PLATFORM_TOKEN_KEY); } catch (e) {}
    if (!t) { toast('没有可恢复的平台登录态', 'fail'); return; }
    saveToken(t); clearSupportState(); state.me = null;
    refreshSession().then(function () { navigate('/platform/tenants'); }).catch(function (e) { toast(errMsg(e), 'fail'); });
  }

  async function renderAdminBar() {
    var bar = document.getElementById('studio-admin-bar'); if (!bar) return;
    var me = state.me; if (!me) { bar.innerHTML = ''; bar.hidden = true; return; }
    var html = '';
    if (Array.isArray(me.notices) && me.notices.length) {
      html += '<div class="a-notices" role="status" aria-live="polite">' + me.notices.map(function (n) { return '<div class="a-notice"><b>' + esc(n.title || '公告') + '</b><span>' + esc(n.body || '') + '</span></div>'; }).join('') + '</div>';
    }
    if (me.supportMode) {
      html += '<div class="a-support"><span>平台支持视角 · 当前租户：' + esc(me.tenant ? me.tenant.name : me.tenantId) + (me.supportLimited ? ' · 未授权，仅可查看系统配置类信息' : ' · 已授权') + '</span><button type="button" class="a-btn a-btn-sm" data-admin-exit-support>退出支持模式</button></div>';
    }
    if (me.effectiveScope === 'tenant' && me.tenantId) {
      html += '<div class="a-tenant-strip" id="studio-admin-tenant-strip"><span>租户 <b>' + esc(me.tenant ? me.tenant.name : '') + '</b></span></div>';
    }
    bar.innerHTML = html; bar.hidden = !html;
    $$('[data-admin-exit-support]', bar).forEach(function (b) { b.addEventListener('click', exitSupport); });
    if (me.effectiveScope === 'tenant' && me.tenantId) {
      try {
        var d = await api('/overview'); var t = d.tenant || {}; var q = t.quotas || {}; var el = document.getElementById('studio-admin-tenant-strip'); if (!el) return;
        var exp = t.expiresAt ? new Date(Number(t.expiresAt)) : null; var days = exp ? Math.ceil((exp.getTime() - Date.now()) / 86400000) : null;
        var expClass = days !== null && days <= 1 ? 'danger' : (days !== null && days <= 3 ? 'warn' : '');
        var userPct = q.users ? Math.min(100, Math.round(d.users.total / q.users * 100)) : 0; var artCounts = d.recordCounts.articles || {}; var artCount = Object.keys(artCounts).reduce(function (n, k) { return n + Number(artCounts[k] || 0); }, 0); var artPct = q.articles ? Math.min(100, Math.round(artCount / q.articles * 100)) : 0;
        el.innerHTML = '<span>套餐 <b>' + esc(t.planName || '—') + '</b></span><span class="' + expClass + '">' + (t.status === 'trial' ? '试用中' : '到期') + ' <b>' + esc(fmtTime(t.expiresAt)) + '</b>' + (days !== null ? '（' + days + ' 天）' : '') + '</span>' +
          '<span>用户 ' + d.users.total + '/' + esc(q.users || '—') + ' <span class="bar ' + (userPct >= 100 ? 'full' : userPct >= 80 ? 'hot' : '') + '"><i style="width:' + userPct + '%"></i></span></span>' +
          '<span>文章 ' + artCount + '/' + esc(q.articles || '—') + ' <span class="bar ' + (artPct >= 100 ? 'full' : artPct >= 80 ? 'hot' : '') + '"><i style="width:' + artPct + '%"></i></span></span>' +
          '<span>待办：待审文章 <b>' + d.pending.articles + '</b> · 待审评论 <b>' + d.pending.comments + '</b> · 举报 <b>' + d.pending.reports + '</b></span>' +
          (t.status === 'trial' ? '<a class="a-link" href="#" data-admin-route-link="/tenant/subscription">升级套餐</a>' : '');
        $$('[data-admin-route-link]', el).forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); navigate(a.getAttribute('data-admin-route-link')); }); });
      } catch (e) {}
    }
  }
  function refreshAdminBar() { try { renderAdminBar(); } catch (e) {} }

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var root = document.getElementById('a-modal-root');
    if (root && root.firstChild) { var el = e.target; if (el && el.closest && el.closest('.a-modal')) return; closeModal(); }
  });

  async function renderLoginForm(root, path) {
    root.innerHTML = '<div class="a-card"><h2>管理后台登录</h2><p class="a-muted">当前未检测到 GitHub 登录态，请使用平台/租户管理员邮箱密码登录管理模块。</p><form id="studio-admin-login-form" class="a-form"><div class="a-field"><label>邮箱</label><input class="a-input" name="email" type="email" autocomplete="username" required></div><div class="a-field"><label>密码</label><input class="a-input" name="password" type="password" autocomplete="current-password" required></div><div id="studio-admin-login-error" class="a-error" hidden></div><button class="a-btn a-btn-primary" type="submit">登录</button></form></div>';
    var form = $('#studio-admin-login-form', root);
    form.addEventListener('submit', async function (e) {
      e.preventDefault(); var fd = new FormData(form); var err = $('#studio-admin-login-error', root); err.hidden = true;
      await submitOnce(form, async function () { try { await loginEmail(fd.get('email'), fd.get('password')); state.adminOnly = false; if (ctx.onAdminLogin) ctx.onAdminLogin(state.me); render(path, root); } catch (ex) { err.hidden = false; err.textContent = errMsg(ex); } });
    });
  }
  async function renderChangePasswordForm(root) {
    root.innerHTML = '<div class="a-card"><h2>首次登录修改密码</h2><p class="a-muted">管理员创建账号后首次登录必须修改密码。</p><form id="studio-admin-change-form" class="a-form"><div class="a-field"><label>当前密码</label><input class="a-input" name="oldPassword" type="password" required></div><div class="a-field"><label>新密码（至少 8 位）</label><input class="a-input" name="newPassword" type="password" minlength="8" required></div><div id="studio-admin-change-error" class="a-error" hidden></div><button class="a-btn a-btn-primary" type="submit">修改密码</button></form></div>';
    var form = $('#studio-admin-change-form', root);
    form.addEventListener('submit', async function (e) {
      e.preventDefault(); var fd = new FormData(form); var err = $('#studio-admin-change-error', root); err.hidden = true;
      await submitOnce(form, async function () { try { await api('/auth/change-password', { method: 'POST', body: { oldPassword: fd.get('oldPassword'), newPassword: fd.get('newPassword') } }); await refreshSession(); render(state.route, ctx.root || root); } catch (ex) { err.hidden = false; err.textContent = errMsg(ex); } });
    });
  }
  async function render(path, root) {
    path = normalizePath(path); ensureOverlay(); ctx.root = root;
    var seq = ++renderSeq;
    state.route = path.split('?')[0]; state.query = new URLSearchParams(path.split('?')[1] || '');
    if (!root) return;
    if (!root.querySelector('#studio-admin-content')) {
      root.innerHTML = '<div id="studio-admin-bar" class="studio-admin-bar" hidden></div><div id="studio-admin-content" class="studio-admin-content"></div>';
    }
    var contentRoot = root.querySelector('#studio-admin-content'); ctx.contentRoot = contentRoot;
    try { document.documentElement.classList.remove('studio-loading'); if (window.__studioBootTimer) { clearTimeout(window.__studioBootTimer); window.__studioBootTimer = 0; } } catch (e) {}
    try {
      var ok = await ensureSession();
      if (seq !== renderSeq) return;
      if (!ok) { renderLoginForm(contentRoot, path); return; }
      if (state.me.user && state.me.user.mustChangePassword) { await renderChangePasswordForm(contentRoot); return; }
      if (!state.resources || !Object.keys(state.resources).length) { try { state.resources = (await api('/meta/resources')).resources || {}; } catch (e) { state.resources = {}; } }
      if (seq !== renderSeq) return;
      contentRoot.innerHTML = '<div class="a-card a-empty">正在加载…</div>';
      await renderRoute(state.route, contentRoot);
      if (seq !== renderSeq) return;
      await renderAdminBar();
    } catch (e) {
      if (seq !== renderSeq) return;
      if (e.status === 401) { saveToken(''); try { await loginWithGithubSession(); await renderRoute(state.route, contentRoot); await renderAdminBar(); return; } catch (ex) {} renderLoginForm(contentRoot, path); return; }
      contentRoot.innerHTML = '<div class="a-error">' + esc(errMsg(e)) + '</div>';
    }
  }
  async function publicAuth(mode, params, root) {
    ensureOverlay(); ctx.root = root;
    var isInvite = mode === 'accept-invite'; var action = isInvite ? '/auth/accept-invite' : '/auth/reset-password';
    if (mode === 'forgot-password') {
      root.innerHTML = '<div class="a-card"><h2>找回密码</h2><p class="a-muted">提交邮箱后，重置链接进入通知队列（需配置邮件服务发送）</p><form id="studio-admin-forgot-form" class="a-form"><div class="a-field"><label>邮箱</label><input class="a-input" name="email" type="email" required></div><div id="studio-admin-auth-error" class="a-error" hidden></div><button class="a-btn a-btn-primary" type="submit">发送重置链接</button></form></div>';
      $('#studio-admin-forgot-form', root).addEventListener('submit', async function (e) { e.preventDefault(); var fd = new FormData(e.target); var err = $('#studio-admin-auth-error', root); err.hidden = true; await submitOnce(e.target, async function () { try { var r = await api('/auth/forgot-password', { method: 'POST', body: { email: fd.get('email') } }); toast(r.message || '已提交'); } catch (ex) { err.hidden = false; err.textContent = errMsg(ex); } }); });
      return;
    }
    root.innerHTML = '<div class="a-card"><h2>' + (isInvite ? '接受租户邀请' : '重置密码') + '</h2><p class="a-muted">' + (isInvite ? '设置密码后即可登录 Studio 管理模块' : '设置新密码，使用后其他会话失效') + '</p><form id="studio-admin-token-form" class="a-form">' +
      (isInvite ? '<div class="a-field"><label>昵称</label><input class="a-input" name="nickname" type="text"></div>' : '') +
      '<div class="a-field"><label>新密码（至少 8 位）</label><input class="a-input" name="password" type="password" minlength="8" required></div><div id="studio-admin-auth-error" class="a-error" hidden></div><button class="a-btn a-btn-primary" type="submit">' + (isInvite ? '接受邀请' : '重置密码') + '</button></form></div>';
    $('#studio-admin-token-form', root).addEventListener('submit', async function (e) {
      e.preventDefault(); var fd = new FormData(e.target); var err = $('#studio-admin-auth-error', root); err.hidden = true; var body = { token: (params && params.token) || '', password: fd.get('password') }; if (isInvite) body.nickname = fd.get('nickname');
      await submitOnce(e.target, async function () { try { var r = await api(action, { method: 'POST', body: body }); if (r.token) { saveToken(r.token); await refreshSession(); if (ctx.onAdminLogin) ctx.onAdminLogin(state.me); } else { toast('密码已重置，请登录'); } } catch (ex) { err.hidden = false; err.textContent = errMsg(ex); } });
    });
  }
  // 列表筛选统一支持回车提交，避免只能寻找“筛选”按钮。
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !e.target || !e.target.id) return;
    var map = { 'r-q': 'r-search', 'r-status': 'r-search', 'au-q': 'au-search', 'au-scope': 'au-search', 'au-from': 'au-search', 'au-to': 'au-search' };
    var btnId = map[e.target.id]; if (!btnId) return;
    var btn = document.getElementById(btnId);
    if (btn) { e.preventDefault(); btn.click(); }
  });
  window.StudioAdmin = {
    render: render,
    navigate: navigate,
    publicAuth: publicAuth,
    loginEmail: loginEmail,
    resume: async function () {
      try { return (await ensureSession()) ? state.me : null; } catch (e) { return null; }
    },
    logout: logout,
    getMe: function () { return state.me; },
    getToken: function () { return token; },
    getState: function () { return state; },
    setNavigate: function (fn) { ctx.navigate = fn; },
    setOnMeChange: function (fn) { ctx.onMeChange = fn; },
    setOnAdminLogin: function (fn) { ctx.onAdminLogin = fn; },
    refresh: function () { if (ctx.root) { var q = (state.query && state.query.toString()) ? ('?' + state.query.toString()) : ''; return render(state.route + q, ctx.root); } return Promise.resolve(); },
    errMsg: errMsg
  };
})();
