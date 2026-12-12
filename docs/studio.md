# Studio 写作台

站内写作台：**https://lucky95270-blog.pages.dev/studio/**（GitHub Pages 同路径）。

它是独立于 Pages CMS / Decap 的完整编辑器，专门解决「在编辑页里直接贴图、调排版、从零写 Markdown、批量移动目录」这几件事。

## 登录

- 点「GitHub 登录」→ 授权 GitHub OAuth → 自动回到 Studio（手机上同一标签页完成）。
- 也可以点「设置」粘贴 GitHub Token（需 `contents:write`）与媒体上传令牌。
- Token 只存在当前浏览器 localStorage，不上传服务器。

## 界面

三栏布局：

- **左栏**：工作台 / 全部文章 / 草稿 / 媒体库 / 目录树
- **中栏**：文档列表，支持搜索、多选、批量移动、批量删除
- **右栏**：编辑器

手机端会切换为单栏：目录 → 列表 → 编辑器，点左上返回。

## 写作能力

- Markdown 编辑器 + 实时预览（编辑 / 分屏 / 预览三态）
- 工具栏：H2/H3、加粗、斜体、删除线、行内代码、列表、任务列表、引用、链接、图片、代码块、表格、分割线、模板
- 快捷键：`Ctrl/Cmd+S` 保存、`Ctrl/Cmd+K` 搜索、`Ctrl/Cmd+B` 加粗、`Ctrl/Cmd+I` 斜体
- 新建文档：标题、日期、目录、分类、模板（空白 / 工程笔记 / 教程 / 周报）、草稿
- 支持把草稿发布为正式文章
- 字数统计、阅读时间、文档内搜索、浏览器离开提醒
- 更多菜单：下载 Markdown、查看 GitHub 历史、复制文档、删除

## 图片

- 编辑器工具栏「🖼」或直接把图片拖进编辑器 / 粘贴图片
- 图片上传到 Cloudflare R2，自动插入 `![文件名](R2 URL)`
- 首次使用需输入媒体上传令牌（见 `~/.dsh/blog-media/upload-token`），之后保存在浏览器
- 媒体库可浏览、点击插入、删除 R2 图片
- 文章「封面图 URL」也可用上传按钮


## 富文本与图片显示

- 默认打开「富文本」模式：图片直接内嵌显示，不再只看到 Markdown 链接
- 顶部「Markdown / 富文本」按钮切换源码与所见即所得
- 「预览 / 分屏」用于校对最终效果；源码模式仍可精确编辑 Markdown
- 富文本保存时会自动转回 Markdown，图片、标题、列表、代码块都会保留

## 导入 / 导出

- 工作台「导入 Markdown」：支持一次选择多个 `.md`，导入到当前目录（或未分类）
- 文档列表勾选多篇 →「导出」：打包为 ZIP（保留目录路径）
- 工作台「导出全部（ZIP）」：导出全部文章
- 单篇可从「⋯」菜单下载 Markdown

## 响应式

- 桌面：三栏常驻，侧栏可收起；收起后左上角浮动按钮可重新展开
- 平板 / 折叠屏：侧栏收起，列表与编辑器自适应并排或单栏
- 手机：单栏；左上角「打开目录」浮层提供工作台/文章/草稿/媒体库/目录/新建/导入/设置/退出
- 目录浮层会显示每个目录的文章数

## 目录与批量移动

- 目录 = `_posts/` 下的真实子目录（如 `_posts/ai/`、`_posts/skills/`）
- 新建文档时选择目录，会写入对应子目录
- 文档列表勾选多篇 →「移动到…」→ 选择目标目录，GitHub 上是一次原子提交（Git Tree API）
- 目录名可在 `_data/studio.json` 的 `folders` 中配置；未登记的真实目录会自动显示
- 注意：目录不会改变文章 URL，URL 仍由日期 + 文件名决定

## 排版

编辑器「排版」面板可设置并写入 frontmatter：

| 字段 | 作用 |
|---|---|
| `font` | `serif`（默认宋体）/ `sans` |
| `font_size` | 正文字号 px |
| `line_height` | 行高 |
| `content_width` | 正文宽度 px |

文章页会读取这些字段渲染。

## 与 Pages CMS / Decap 的关系

三个后台都能编辑同一批 Markdown 文件：

- **Studio**：推荐日常写作，图片、排版、目录、批量移动最完整
- **Pages CMS**：轻量在线编辑，适合临时改错字
- **Decap**：字段化编辑，适合改元数据

任一处保存都会 commit 到 `main`，触发两个站点自动发布。

## 目录实现与构建

- `_posts/` 的子目录由 `_plugins/nested_posts.rb` 支持；Jekyll 原生会忽略 `_posts` 嵌套目录。
- 因此 GitHub Pages 工作流已从 `actions/jekyll-build-pages` 改为普通 `jekyll build`（见 `.github/workflows/pages.yml`），Cloudflare 工作流本来就是普通 Jekyll。
- 不要删除 `_plugins/nested_posts.rb`，也不要把 GitHub Pages 构建切回安全模式，否则子目录文章会消失。
- 文章 URL 仍由日期 + 文件名决定，目录只影响后台归档，不影响链接。
