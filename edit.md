---
layout: page
title: 文章管理
permalink: /edit/
sitemap: false
noindex: true
---
<div class="editor" id="editor" data-secret="9baba365ecfd2f31eaf87c9a5ab9093001630d6f7b5d9d5cba6ab8db6cf54431" hidden>
  <section class="editor-panel">
    <h2 class="editor-h2">1. 连接仓库</h2>
    <p class="editor-note">
      需要一枚有 <code>contents: write</code> 权限的 GitHub Token（Fine-grained 或 classic 均可）。
      Token 只保存在本机浏览器，不会上传到任何服务器。
    </p>
    <div class="editor-row">
      <label>仓库 <input type="text" id="ed-repo" value="{{ site.edit.repo }}" spellcheck="false"></label>
      <label>分支 <input type="text" id="ed-branch" value="{{ site.edit.branch }}" spellcheck="false"></label>
      <label>Token <input type="password" id="ed-token" placeholder="github_pat_…" autocomplete="off"></label>
      <button class="btn btn-primary" id="ed-load" type="button">加载文章</button>
    </div>
    <p class="editor-status" id="ed-status" role="status"></p>
  </section>

  <section class="editor-panel" id="ed-list-panel" hidden>
    <h2 class="editor-h2">2. 选择文章（可多选）</h2>
    <div class="editor-toolbar">
      <button class="btn btn-ghost" type="button" id="ed-select-all">全选</button>
      <button class="btn btn-ghost" type="button" id="ed-select-none">清空</button>
      <button class="btn btn-ghost" type="button" id="ed-delete">删除选中</button>
      <span class="editor-count" id="ed-count">0 篇已选</span>
    </div>
    <div class="editor-list" id="ed-list"></div>
  </section>

  <section class="editor-panel" id="ed-new-panel" hidden>
    <h2 class="editor-h2">新建文章</h2>
    <div class="editor-grid">
      <label>标题<input type="text" id="ed-new-title" placeholder="文章标题"></label>
      <label>日期<input type="date" id="ed-new-date"></label>
      <label>分类（逗号分隔）<input type="text" id="ed-new-cats" placeholder="ai"></label>
      <label>简介<textarea id="ed-new-desc" rows="2" placeholder="一句话简介"></textarea></label>
    </div>
    <div class="editor-actions">
      <button class="btn btn-primary" type="button" id="ed-create">创建文章</button>
      <span class="editor-status" id="ed-new-status" role="status"></span>
    </div>
  </section>

  <section class="editor-panel" id="ed-showcase-panel" hidden>
    <h2 class="editor-h2">项目展示（勾选博客中显示的仓库）</h2>
    <p class="editor-note">仓库列表来自 <code>_data/projects.json</code>，勾选结果保存到 <code>_data/showcase.yml</code>。</p>
    <div class="editor-list editor-showcase" id="ed-showcase-list"></div>
    <div class="editor-actions">
      <button class="btn btn-primary" type="button" id="ed-showcase-save">保存勾选</button>
      <span class="editor-status" id="ed-showcase-status" role="status"></span>
    </div>
  </section>

  <section class="editor-panel" id="ed-edit-panel" hidden>
    <h2 class="editor-h2">3. 批量修改</h2>
    <div class="editor-grid">
      <label>分类（逗号分隔，留空表示不改）<input type="text" id="ed-cats" placeholder="ai, design"></label>
      <label>追加分类<input type="text" id="ed-cats-add" placeholder="safety"></label>
      <label>移除分类<input type="text" id="ed-cats-del" placeholder="design"></label>
      <label>标签（逗号分隔）<input type="text" id="ed-tags" placeholder="ai, agents"></label>
      <label>简介<textarea id="ed-desc" rows="2" placeholder="一句话简介"></textarea></label>
      <label>封面主题
        <select id="ed-cover">
          <option value="">自动</option>
          <option value="ai">AI</option>
          <option value="design">设计</option>
          <option value="safety">安全</option>
          <option value="agents">智能体</option>
        </select>
      </label>
    </div>
    <div class="editor-actions">
      <button class="btn btn-primary" type="button" id="ed-save">保存到 GitHub</button>
      <span class="editor-status" id="ed-save-status" role="status"></span>
    </div>
  </section>
</div>
<script defer src="{{ '/assets/js/editor.js' | relative_url }}"></script>
