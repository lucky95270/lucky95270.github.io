---
layout: page
title: 分类
description: 按作品类型浏览全部文章
permalink: /categories/
---
<div class="category-index">
{% for cat in site.categories %}
  <section class="category-block" id="{{ cat[0] | slugify }}">
    <h2 class="category-name">{{ cat[0] }} <span class="count">{{ cat[1] | size }}</span></h2>
    <div class="post-list post-list-rows">
      {% for post in cat[1] %}
        {% include post-card.html post=post %}
      {% endfor %}
    </div>
  </section>
{% endfor %}
</div>
