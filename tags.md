---
layout: page
title: 标签
permalink: /tags/
description: 按主题浏览全部文章：AI 交互、设备智能体与安全边界。
---

{%- assign tag_list = site.tags | sort -%}

{%- if tag_list.size > 0 -%}
<div class="tag-index">
  {%- for tag in tag_list -%}
  <a class="tag" href="#tag-{{ tag[0] }}">#{{ tag[0] }}<span class="tag-count">{{ tag[1] | size }}</span></a>
  {%- endfor -%}
</div>

{%- for tag in tag_list -%}
<section class="tag-group" id="tag-{{ tag[0] }}">
  <h2 class="tag-group-title">#{{ tag[0] }}<span class="tag-count">{{ tag[1] | size }} 篇</span></h2>
  <ul class="tag-post-list">
    {%- for post in tag[1] -%}
    <li>
      <time datetime="{{ post.date | date_to_xmlschema }}">{{ post.date | date: '%Y-%m-%d' }}</time>
      <a href="{{ post.url | relative_url }}">{{ post.title }}</a>
    </li>
    {%- endfor -%}
  </ul>
</section>
{%- endfor -%}
{%- else -%}
<p>还没有文章。</p>
{%- endif -%}
