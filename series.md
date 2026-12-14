---
layout: page
title: 系列
permalink: /series/
description: 按系列连续阅读
---
{% assign all_series = site.posts | where_exp: "p", "p.series" %}
{% assign names = all_series | map: "series" | uniq %}
{% if names.size > 0 %}
<div class="category-index">
{% for name in names %}
  <section class="category-block" id="{{ name | slugify }}">
    <h2 class="category-name">{{ name }} <span class="count">{{ all_series | where: "series", name | size }}</span></h2>
    <div class="post-list post-list-rows">
      {% for post in all_series %}
        {% if post.series == name %}{% include post-card.html post=post %}{% endif %}
      {% endfor %}
    </div>
  </section>
{% endfor %}
</div>
{% else %}
<p class="projects-intro">还没有系列文章。在文章 front matter 里填写 <code>series: 系列名</code> 即可自动归入这里。</p>
{% endif %}
