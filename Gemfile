# 本地预览用 Gemfile；GitHub Pages 的 Actions 构建会使用官方镜像里的同名依赖。
source "https://rubygems.org"

# 与 GitHub Pages 线上环境保持一致（含 Jekyll 3.10、kramdown、rouge 等）
gem "github-pages", group: :jekyll_plugins

# GitHub Pages 白名单内的插件（已由 github-pages 间接引入，这里显式声明便于阅读）
group :jekyll_plugins do
  gem "jekyll-feed"
  gem "jekyll-seo-tag"
  gem "jekyll-sitemap"
end

# Ruby 3.x 不再内置 webrick，本地 `jekyll serve` 需要它
gem "webrick", "~> 1.8"

# Windows / JRuby 的时区与依赖兼容（非必需，保持与模板一致）
platforms :mingw, :x64_mingw, :mswin, :jruby do
  gem "tzinfo", ">= 1", "< 3"
  gem "tzinfo-data"
end

gem "wdm", "~> 0.1.1", :platforms => [:mingw, :x64_mingw, :mswin]
gem "http_parser.rb", "~> 0.6.0", :platforms => [:jruby]
