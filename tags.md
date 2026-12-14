---
layout: page
title: 标签
permalink: /tags/
description: 按主题浏览全部文章
---
{% assign tag_list = site.tags | sort %}
{% if tag_list.size > 0 %}
<div class="tag-cloud">
  {% for tag in tag_list %}
    <a class="chip" href="#tag-{{ tag[0] | slugify }}">#{{ tag[0] }} <span class="tag-count">{{ tag[1] | size }}</span></a>
  {% endfor %}
</div>
{% for tag in tag_list %}
  <section class="category-block" id="tag-{{ tag[0] | slugify }}">
    <h2 class="category-name">#{{ tag[0] }} <span class="count">{{ tag[1] | size }}</span></h2>
    <div class="post-list post-list-rows">
      {% for post in tag[1] %}
        {% include post-card.html post=post %}
      {% endfor %}
    </div>
  </section>
{% endfor %}
{% endif %}
