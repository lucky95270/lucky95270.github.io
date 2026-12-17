-- 可选：仅在决定永久回退多租户后台并放弃全部后台数据时使用。
-- 默认代码回滚不需要执行本文件；mt_* 表保留不会影响旧版站点。
-- 执行前先确认已备份；执行后平台/租户/用户/角色/审计/通知/记录等后台数据全部丢失。
DROP TABLE IF EXISTS mt_login_attempts;
DROP TABLE IF EXISTS mt_records;
DROP TABLE IF EXISTS mt_tenant_menus;
DROP TABLE IF EXISTS mt_appeals;
DROP TABLE IF EXISTS mt_realname_requests;
DROP TABLE IF EXISTS mt_blacklists;
DROP TABLE IF EXISTS mt_levels;
DROP TABLE IF EXISTS mt_user_tag_links;
DROP TABLE IF EXISTS mt_user_tags;
DROP TABLE IF EXISTS mt_temp_grants;
DROP TABLE IF EXISTS mt_settings;
DROP TABLE IF EXISTS mt_support_grants;
DROP TABLE IF EXISTS mt_notifications;
DROP TABLE IF EXISTS mt_announcements;
DROP TABLE IF EXISTS mt_audit_logs;
DROP TABLE IF EXISTS mt_sessions;
DROP TABLE IF EXISTS mt_password_resets;
DROP TABLE IF EXISTS mt_invites;
DROP TABLE IF EXISTS mt_tenant_user_roles;
DROP TABLE IF EXISTS mt_tenant_users;
DROP TABLE IF EXISTS mt_platform_users;
DROP TABLE IF EXISTS mt_role_permissions;
DROP TABLE IF EXISTS mt_roles;
DROP TABLE IF EXISTS mt_menus;
DROP TABLE IF EXISTS mt_permissions;
DROP TABLE IF EXISTS mt_tenants;
DROP TABLE IF EXISTS mt_plans;
