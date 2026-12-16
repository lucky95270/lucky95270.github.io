# 内容规范化：
# 1) 标签/分类/系列按大小写不敏感合并，避免 /tags/#ai 与 #tag-ai 这类锚点冲突或重复。
# 2) 将文章的 updated 同步为 last_modified_at，供 jekyll-seo-tag 输出正确的 dateModified。
module Jekyll
  module ContentNormalize
    module_function

    def canonicalize(values, all_values)
      counts = Hash.new(0)
      all_values.each { |v| counts[v.to_s.downcase] += 1 }
      primary = {}
      all_values.each do |v|
        key = v.to_s.downcase
        primary[key] ||= v.to_s
        # 选择出现次数更多的写法；次数相同则保留先出现的写法
        primary[key] = v.to_s if counts[v.to_s.downcase] > counts[primary[key].downcase]
      end
      values.map { |v| primary[v.to_s.downcase] || v.to_s }.uniq
    end

    def normalize(site)
      docs = site.posts.docs
      tags = docs.flat_map { |d| Array(d.data['tags']).map(&:to_s) }
      cats = docs.flat_map { |d| Array(d.data['categories']).map(&:to_s) }
      series = docs.map { |d| d.data['series'] }.compact.map(&:to_s)
      docs.each do |doc|
        doc.data['tags'] = canonicalize(Array(doc.data['tags']), tags) if doc.data['tags']
        doc.data['categories'] = canonicalize(Array(doc.data['categories']), cats) if doc.data['categories']
        doc.data['series'] = canonicalize([doc.data['series']], series).first if doc.data['series']
        doc.data['last_modified_at'] = doc.data['updated'] if doc.data['updated'] && doc.data['last_modified_at'].nil?
      end
      # 清空可能已生成的聚合缓存，确保模板读取规范化后的键
      site.instance_variable_set(:@post_attr_hash, {}) if site.instance_variable_defined?(:@post_attr_hash)
    end
  end
end

Jekyll::Hooks.register :site, :post_read do |site|
  Jekyll::ContentNormalize.normalize(site)
end
