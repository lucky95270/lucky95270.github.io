---
layout: page
title: 项目
permalink: /projects/
description: 我在 GitHub 上精选展示的开源项目
---
{% assign selected = site.data.showcase.repos %}
{% assign shown = "" | split: "" %}
{% for name in selected %}
  {% assign repo = site.data.projects | where: "full_name", name | first %}
  {% if repo %}{% assign shown = shown | push: repo %}{% endif %}
{% endfor %}
<div class="projects-head">
  <p class="projects-intro">精选展示 <b>{{ shown | size }}</b> 个项目。完整仓库列表会自动同步到 <code>_data/projects.json</code>，在这里勾选需要展示的仓库即可。</p>
  <div class="section-tools">
    <div class="view-toggle" data-view-for="projects">
      <button type="button" data-view="grid" class="active">卡片</button>
      <button type="button" data-view="list">列表</button>
    </div>
  </div>
  <div class="project-filters" data-project-filters>
    <button class="filter-btn active" type="button" data-filter="all">全部</button>
    {% assign langs = shown | map: "language" | compact | uniq | sort %}
    {% for lang in langs %}
      <button class="filter-btn" type="button" data-filter="{{ lang | slugify }}">{{ lang }}</button>
    {% endfor %}
  </div>
</div>

<div class="project-grid project-grid-all" data-project-grid data-view-target="projects">
  {% for repo in shown %}
    <a class="project-card grad-{{ forloop.index0 | modulo: 8 | plus: 1 }}" href="{{ repo.html_url }}" target="_blank" rel="noopener noreferrer" title="{{ repo.name }}"
       data-lang="{{ repo.language | default: 'other' | slugify }}">
      <div class="project-top">
        <span class="project-name">{{ repo.name }}</span>
        {% if repo.stargazers_count and repo.stargazers_count > 0 %}<span class="project-stars">★ {{ repo.stargazers_count }}</span>{% endif %}
      </div>
      <p class="project-desc">{{ repo.description | default: "暂无描述" | truncate: 110 }}</p>
      <div class="project-meta">
        <span class="project-lang"><span class="lang-dot lang-{{ repo.language | default: 'other' | slugify }}"></span>{{ repo.language | default: "Other" }}</span>
        <span class="project-pushed">{{ repo.pushed_at | date: "%Y-%m" }} 更新</span>
      </div>
    </a>
  {% endfor %}
</div>
