---
layout: page
title: 归档
description: 按天整理的全部文章：同一天内按主分类分组，日期与时间均倒序。
permalink: /archive/
---
{% assign all_posts = site.posts %}
{% assign day_groups = all_posts | group_by_exp: "p", "p.date | date: '%Y-%m-%d'" %}
{% assign year_groups = all_posts | group_by_exp: "p", "p.date | date: '%Y'" %}
<div class="archive-v2" data-mg-archive>
  <div class="archive-summary">
    <p class="archive-totals"><b>{{ all_posts | size }}</b> 篇文章 · <b>{{ day_groups | size }}</b> 天 · <b>{{ site.categories | size }}</b> 个分类</p>
    <nav class="archive-years" aria-label="按年份跳转">
      {% for y in year_groups %}
        {% assign first_post = y.items.first %}
        <a class="archive-year-chip" href="#date-{{ first_post.date | date: '%Y-%m-%d' }}">{{ y.name }} <span>{{ y.items | size }} 篇</span></a>
      {% endfor %}
    </nav>
  </div>
  {% for day in day_groups %}
    {% assign day_cats = day.items | group_by_exp: "p", "p.categories | first | default: '未分类'" %}
    <details class="archive-day" id="date-{{ day.name }}" open>
      <summary class="archive-day-head">
        <time class="archive-day-date" datetime="{{ day.name }}">{{ day.name }}</time>
        <span class="archive-day-count">{{ day.items | size }} 篇</span>
        <span class="archive-day-cats">{{ day_cats | size }} 个分类</span>
      </summary>
      <div class="archive-day-body">
        {% for cat in day_cats %}
          <section class="archive-cat">
            <h2 class="archive-cat-name"><span class="archive-cat-label">{{ cat.name }}</span><span class="count">{{ cat.items | size }}</span></h2>
            <div class="post-list archive-posts">
              {% for post in cat.items %}
                {% include post-card.html post=post %}
              {% endfor %}
            </div>
          </section>
        {% endfor %}
      </div>
    </details>
  {% endfor %}
</div>
