# Studio 写作台

入口：**https://lucky95270-blog.pages.dev/studio/**（GitHub Pages 同路径）。

Studio 是独立于 Pages CMS / Decap 的三栏写作工作区，直接读写博客仓库 Markdown。当前版本使用 TinyMCE 富文本编辑器，重点补齐「颜色、字号、背景、代码块、表格、媒体库、封面、分类标签」这些写作基本功。

## 登录

- GitHub 登录按钮走 `blog-cms-oauth` Worker，回到 `/studio/`。
- 也可在登录页或「设置」里粘贴 GitHub Token（`contents:write`）。
- 媒体令牌见 `~/.dsh/blog-media/upload-token`。
- 所有密钥只保存在本机 localStorage。

## 布局与设备

- 桌面：三栏（目录 / 列表 / 编辑器），TinyMCE 工具栏自动换行，所有格式按钮可见。
- 平板 / 折叠屏：单栏切页，侧栏抽屉，底部编辑栏。
- 手机：单栏；底部「H / B / I / 列表 / 图 / 格式」；「格式」打开完整底部面板，避免工具栏横向滚动找不到功能。
- TinyMCE 按需加载：先出列表，打开文章时才加载编辑器；加载中显示「编辑器加载中…」。
- 加载失败或超时自动切换 Markdown 模式，不会白屏。

## 富文本编辑器

- TinyMCE：标题、加粗、斜体、删除线、引用、有序/无序列表
- 颜色、背景高亮、字号
- 表格：插入、加行/列、删除行/列
- 代码：代码语言、代码块主题（深/浅）、是否换行
- 图片：工具栏上传、媒体库选择、拖拽/粘贴；图片直接内嵌显示
- 链接、附件文件
- 对齐、清除格式、全屏
- 大纲、字数、阅读时间

### Markdown 模式

顶部「Markdown」切换为源码 + 实时预览分屏。富文本中设置的颜色/字号/背景会以 `<span style="…">` 写入 Markdown；切回富文本仍会显示。需要精确控制 Markdown 时使用此模式。

### 全文章样式

「文章设置」中的排版字段写入 frontmatter，并同步到文章页：

| 字段 | 作用 |
|---|---|
| `font` / `font_size` / `line_height` / `content_width` | 正文字体、字号、行高、宽度 |
| `text_color` / `bg_color` | 正文颜色、正文背景 |
| `title_size` / `title_color` | 文章标题字号、颜色 |
| `code_theme` | 代码块深/浅主题 |
| `code_wrap` | 代码块是否自动换行 |

## 媒体与封面

- 编辑器「格式」→「媒体库图片」可插入 R2 已上传图片；「文件 / 附件」上传任意文件并插入链接。
- 手机底部「图」直接打开媒体库选择器。
- 封面：文章设置里可上传，也可从媒体库选择已有图片。
- 媒体库：浏览、复制 URL、删除、上传。
- 大图上传前会本地压缩（>1.6MB）。

## 分类、标签、标题

- 文章设置可改标题、日期、目录、分类、标签、摘要、系列。
- 分类/标签输入框带已有值候选；直接输入新值会写入 frontmatter，Jekyll 的 `/categories/`、`/tags/` 页面会自动出现。
- 目录为 `_posts/` 真实子目录；新建目录会写入 `_data/studio.json`。

## 导入 / 导出

- 导入 `.md` / `.markdown`：读取 frontmatter，导入当前目录或草稿。
- 导入 `.zip`：递归提取 ZIP 内 Markdown，兼容 elog / Yuque / Obsidian 等导出包。
- 导出全部 / 选中：ZIP，保留目录结构。
- 单篇下载 Markdown；打印/PDF。

## 发布与检查

- 草稿 → 发布：Git Tree 原子移动，发布后立即打开新路径。
- 新文章日期使用当前时间，避免未来日期导致 Jekyll 不构建。
- 「发布前检查」：标题、标题长度、摘要、封面、分类、标签、正文长度、H1 层级、图片 alt 提示。
- 历史版本：读取 GitHub commits，载入旧版本后保存回滚。
- 收藏、专注模式、AI 助手（OpenAI 兼容 BYOK）、工作台统计。

## 快捷键

- `Ctrl/Cmd+S` 保存
- `Ctrl/Cmd+K` 搜索
- `Ctrl/Cmd+Shift+P` 预览
- `N` 新建（非输入状态）
- TinyMCE 自带格式快捷键（加粗、斜体等）

## 构建注意

- `_posts` 子目录由 `_plugins/nested_posts.rb` 支持；GitHub Pages 工作流用普通 `jekyll build`。
- 不要删除该插件或切回安全模式，否则子目录文章不会构建。
