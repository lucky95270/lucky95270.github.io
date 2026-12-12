# 让 Jekyll 支持 _posts/ 与 _drafts/ 下的子目录（按目录归档，不改变文章 URL）
module Jekyll
  class PostReader
    def read_content(dir, magic_dir, matcher)
      base = @site.in_source_dir(dir, magic_dir)
      return [] unless File.directory?(base)

      Dir.glob(File.join(base, "**", "*")).sort.map do |path|
        next unless File.file?(path)
        next if File.basename(path).start_with?(".")
        next unless matcher.match?(File.basename(path))
        Document.new(path,
                     :site       => @site,
                     :collection => @site.posts)
      end.compact
    end
  end
end
