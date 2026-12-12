---
layout: page
title: 归档
description: 全部文章按时间倒序
permalink: /archive/
---
<div class="archive">
{% assign years = "" | split: "" %}
{% for post in site.posts %}
  {% assign y = post.date | date: "%Y" %}
  {% unless years contains y %}{% assign years = years | push: y %}{% endunless %}
{% endfor %}
{% for y in years %}
  <h2 class="archive-year" id="{{ y }}">{{ y }}</h2>
  <ul class="archive-list">
    {% for post in site.posts %}
      {% assign py = post.date | date: "%Y" %}
      {% if py == y %}
        <li class="archive-item">
          <time>{{ post.date | date: '%m-%d' }}</time>
          <a href="{{ post.url | relative_url }}">{{ post.title }}</a>
          {% for c in post.categories %}<span class="chip chip-sm">{{ c }}</span>{% endfor %}
        </li>
      {% endif %}
    {% endfor %}
  </ul>
{% endfor %}
</div>
