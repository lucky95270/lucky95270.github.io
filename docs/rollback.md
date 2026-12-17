# 生产发布与回滚手册（2026-12-17 多租户管理后台）

本次发布把分支 `feat/multi-tenant-auth-users` 合并到 `main`，新增多租户管理能力与 `/api/admin/*` 接口，并对 D1 执行 `migrations/0003_multitenant_admin.sql`。后续已将原本的独立 `/console/` 管理页合并进 Studio（`/studio/` 侧栏管理菜单），`/console/` 仅作兼容跳转；原 Studio（AI 助手、文章写作）和 `/admin/` Decap CMS 不变。

## 发布前版本与备份

| 项目 | 值 |
| --- | --- |
| 发布前生产提交（main） | `0927d33`（studio: 设置博客默认主题为 sky） |
| Git 回滚标签 | `pre-multitenant-20261217`（指向 `0927d33`） |
| Git 回滚分支 | `rollback/pre-multitenant-20261217`（指向 `0927d33`） |
| Cloudflare Pages 发布前部署 | `c748b06c-5d3c-4ec0-a640-227c716f2049`（commit `0927d33`） |
| 发布前 D1 SQL 导出 | `/root/workspace/backups/lucky95270-blog-pre-multitenant-20261217.sql`（本机，含真实统计/配置，勿提交公开仓库） |
| 发布前 D1 Time Travel 书签 | `/root/workspace/backups/d1-timetravel-info-20261217.txt`（本机保存） |
| 本次功能提交 | `afbf371`（rebase 到 `0927d33` 后） |

## 1. 代码回滚（推荐，保留后台数据）

普通回滚只撤销应用代码，**不要删除 `mt_*` 表**：新增表是纯增量，旧版站点不会读取它们，保留后可以重新发布。

1. 在 GitHub 或本机对本次功能提交做 revert，推送 `main`：
   ```bash
   git fetch origin
   git checkout main
   git pull --ff-only origin main
   git revert afbf371
   git push origin main
   ```
   如果之后 `main` 还有新提交，使用 revert（不要 `reset --hard`）；`git revert` 只撤销多租户功能，保留之后的其它改动。
2. 等待两个部署工作流成功：
   - `Deploy Jekyll site to GitHub Pages`
   - `Deploy to Cloudflare Pages`
3. 验证 `/studio/` 中管理菜单已不再出现，旧首页、文章、归档、统计接口、Studio 写作台仍正常；`/api/admin/*` 返回 404。

### 紧急一键回到发布前版本（谨慎）

仅当确认发布后没有需要保留的新提交时使用；会覆盖 `main` 历史。更安全的是在 GitHub 从 `rollback/pre-multitenant-20261217` 新建 PR 合并到 `main`。

```bash
git fetch origin --tags
git checkout main
git reset --hard pre-multitenant-20261217
git push --force-with-lease origin main
```

或者直接在 Cloudflare Pages 控制台执行部署回滚：

1. 打开 Cloudflare Dashboard → Workers & Pages → `lucky95270-blog` → Deployments。
2. 找到 `0927d33` 对应的 Production 部署 `c748b06c-5d3c-4ec0-a640-227c716f2049`。
3. 在右侧菜单选择 Rollback / 回滚到此部署，确认。
4. GitHub Pages 仍需通过 git revert 或回滚分支重新构建生产静态页；仅回滚 Cloudflare Pages 不会改变 github.io。

> 回滚标签和分支均已在远端保存，可在 GitHub 的 tags / branches 页面直接选择，不需要依赖本机。

## 2. 数据库回滚

### 默认：不回滚数据库

`0003_multitenant_admin.sql` 只创建 `mt_*` 新表，不修改 `analytics_*`、文章、用户配置等已有表。代码回滚后这些表闲置，统计和用户配置不受影响。

### 可选：彻底删除后台表（不可恢复）

确认不再需要任何后台数据后，才执行：

```bash
cd /root/workspace/blog
npx wrangler d1 execute lucky95270-blog --remote --file=docs/rollback-0003.sql
```

会删除全部 `mt_*` 表与后台数据；执行前必须确认已有 SQL 导出。

### 可选：D1 时间点恢复（会丢失书签之后的新写入）

发布前时间点书签保存在 `/root/workspace/backups/d1-timetravel-info-20261217.txt`。恢复命令格式：

```bash
npx wrangler d1 time-travel info lucky95270-blog
npx wrangler d1 time-travel restore lucky95270-blog --bookmark=<发布前书签>
```

注意：Time Travel 是整库时间点恢复，会把发布之后产生的访问统计、用户配置、后台数据等一起回退。生产优先使用代码 revert，只有数据库损坏或误删时才考虑。

### 手动恢复 SQL 导出

`/root/workspace/backups/lucky95270-blog-pre-multitenant-20261217.sql` 是发布前的 D1 导出，包含 schema 与数据。需要手工恢复时先把它保存到安全位置，再按 Cloudflare D1 恢复流程导入到目标数据库；不要直接在正在写入的线上库上盲目导入。

## 3. 回滚后检查

- [ ] `https://lucky95270.github.io/` 与 `https://lucky95270-blog.pages.dev/` 正常打开
- [ ] `/archive/`、`/categories/`、文章页、`/studio/` 正常
- [ ] `/api/analytics/overview?refresh=1` 返回 200 且 `Cache-Control: no-store`
- [ ] `/api/analytics/preferences` 仍可读取已有用户配置
- [ ] `/studio/` 不再提供新版管理菜单（恢复到旧版后管理菜单消失）；`/console/` 兼容跳转仍指向 `/studio/`
- [ ] `/admin/` Decap CMS 未被覆盖
- [ ] 确认没有删除真实统计和用户配置

## 4. 本次发布后如何再次发布

修复多租户后台时，仍可在新的分支提交并通过 PR 合并到 `main`；数据库迁移如果尚未应用，先执行：

```bash
npx wrangler d1 migrations apply lucky95270-blog --remote
```

然后推送 `main`，等待 GitHub Actions 与 Cloudflare Pages 工作流成功，再验证 `/studio/` 的侧栏管理菜单和 `/api/admin/`。
