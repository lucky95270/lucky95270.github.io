---
layout: page
title: 项目
permalink: /projects/
description: 我在 GitHub 上的全部开源项目
---
{% assign repos = site.data.projects %}
<div class="projects-head">
  <p class="projects-intro">共 <b>{{ repos | size }}</b> 个公开项目，按最近更新排序。涵盖 AI 智能体、跨平台自动化、K8s 部署与安全实验。</p>
  <div class="project-filters" data-project-filters>
    <button class="filter-btn active" type="button" data-filter="all">全部</button>
    {% assign langs = repos | map: "language" | compact | uniq | sort %}
    {% for lang in langs %}
      <button class="filter-btn" type="button" data-filter="{{ lang | slugify }}">{{ lang }}</button>
    {% endfor %}
  </div>
</div>

<div class="project-grid project-grid-all" data-project-grid>
  {% for repo in repos %}
    <a class="project-card" href="{{ repo.html_url }}" target="_blank" rel="noopener noreferrer" title="{{ repo.name }}"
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
