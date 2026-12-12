# Studio 写作台

站内写作台：**https://lucky95270-blog.pages.dev/studio/**（GitHub Pages 同路径）。

Studio 是一套独立的三栏写作工作区，直接读写博客仓库的 Markdown。它不是字段表单：编辑器基于 Toast UI，富文本与 Markdown 双模，图片直接显示，支持目录、模板、历史、导入导出、排版、收藏、专注模式与 AI 助手。

## 登录

- 点「GitHub 登录」→ 授权 GitHub OAuth → 回到 Studio（手机同一标签页）。
- 也可在「设置」里粘贴 GitHub Token（`contents:write`）。
- GitHub Token、媒体上传令牌、AI Key 只保存在本机浏览器 localStorage。
- 媒体图片走 R2 Worker，不经 GitHub 仓库。

## 界面

桌面三栏：

- **左栏**：全部文章 / 草稿 / 收藏 / 媒体库 / 真实目录 / 标签 / 导入导出 / AI 助手 / 设置
- **中栏**：文档卡片列表，搜索、排序、多选、批量移动/删除/导出
- **右栏**：编辑器（标题、元信息、工具栏、正文、大纲）

平板与折叠屏：单栏 + 侧栏抽屉；手机：目录抽屉 → 列表 → 编辑器，编辑器顶部返回。

## 编辑器

- **富文本模式**：所见即所得，图片、表格、任务列表、代码块直接显示
- **Markdown 模式**：源码 + 实时预览分屏
- 工具栏：标题、加粗、斜体、删除线、引用、列表、任务、缩进、表格、图片、链接、行内代码、代码块
- 图片：工具栏上传、拖入、粘贴；上传后内嵌显示，不需要切预览
- 快捷键：`Ctrl/Cmd+S` 保存、`Ctrl/Cmd+K` 搜索、`Ctrl/Cmd+Shift+P` 预览、`N` 新建
- 自动保存草稿到 localStorage；重新打开时出现「恢复未保存内容」
- 字数、阅读时间、大纲（点击跳转）
- 专注模式：隐藏侧栏/列表/顶栏，只留正文

## 文档管理

- 新建：标题、目录、模板（空白/随笔/教程/工程笔记/周报/清单）、草稿
- 草稿发布：`_drafts/` → `_posts/<目录>/<日期>-<slug>.md`，Git Tree 原子移动
- 文章设置：日期、目录、分类、标签、摘要、封面、首页精选、首页显示、TOC、系列、正文排版
- 历史版本：读取 GitHub commits，载入旧版本后保存即可回滚
- 收藏：frontmatter `starred: true`，左侧「收藏」筛选
- 批量：多选文档 → 导出 ZIP / 移动目录 / 删除
- 单篇：下载 Markdown、复制链接、在站点打开、打印/导出 PDF、删除

## 图片与媒体库

- 图片上传到 Cloudflare R2，返回公开 URL 并插入 Markdown
- 首次上传需要媒体令牌（见 `~/.dsh/blog-media/upload-token`），之后保存在浏览器
- 媒体库：浏览、点击复制 URL、删除对象、上传新图片
- 封面图可在文章设置里上传

## 导入 / 导出

- 导入 Markdown：一次选择多个 `.md`，读取 YAML frontmatter；导入到当前目录或草稿
- 导出全部 / 导出选中：ZIP，保留目录路径
- 单篇导出 Markdown；打印/PDF 使用浏览器打印，已做打印样式

## 排版

文章设置「正文排版」写入 frontmatter：

| 字段 | 作用 |
|---|---|
| `font` | `serif` 宋体 / `sans` 黑体 |
| `font_size` | 正文字号 px |
| `line_height` | 行高 |
| `content_width` | 正文宽度 px |

文章页读取这些字段渲染。

## AI 助手（可选）

- 设置里配置 OpenAI 兼容接口地址、模型、API Key
- 支持总结全文、润色、续写、中英翻译、自定义指令
- 结果只显示在对话框，点「插入到文末」才写入文章，不会自动发布
- 浏览器直连第三方接口可能被 CORS 限制，可换支持 CORS 的中转地址

## 响应式

- 桌面：三栏；文档列表 340px，编辑器自适应
- 1060px 以下：侧栏 220px、列表 300px
- 960px 以下：单栏切页 + 侧栏抽屉；手机编辑器隐藏全局顶栏
- 手机工具栏可横向滑动；窄屏默认富文本模式，Markdown 可从「⋯」菜单切换

## 目录实现

- 目录 = `_posts/` 下真实子目录（`_posts/ai/`、`_posts/skills/` 等）
- 目录名可在 `_data/studio.json` 的 `folders` 中配置，真实目录会自动显示
- `_posts` 嵌套由 `_plugins/nested_posts.rb` 支持；GitHub Pages 工作流使用普通 `jekyll build`
- 不要删除该插件或切回安全模式，否则子目录文章不会构建

## 与 Pages CMS / Decap 的关系

三者编辑同一批 Markdown：Studio 适合日常写作；Pages CMS 适合临时改字段；Decap 是字段化备用后台。任一处保存都会提交 `main` 并触发双站发布。
