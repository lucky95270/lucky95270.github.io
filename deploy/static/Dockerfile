# 静态站（Jekyll 构建 → Nginx），用于 Cloudflare Pages / K8s / 自托管
FROM ruby:3.3-alpine AS build
WORKDIR /src
RUN apk add --no-cache build-base git
COPY Gemfile Gemfile.lock* ./
RUN bundle config set --local without 'development test' && bundle install || gem install jekyll jekyll-feed jekyll-seo-tag jekyll-sitemap jekyll-paginate
COPY . .
RUN bundle exec jekyll build -d /out || jekyll build -d /out

FROM nginx:1.27-alpine
COPY --from=build /out /usr/share/nginx/html
COPY deploy/static/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
