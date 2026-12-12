/* 微光集 · 界面文案 i18n（10 种语言）
   自动按浏览器语言选择，可用右上角切换；只翻译界面，正文保持原文。 */
(function () {
  var D = {
    zh: {
      'nav.home': '首页', 'nav.categories': '分类', 'nav.allCategories': '全部分类 →',
      'nav.archive': '归档', 'nav.allPosts': '全部文章 →', 'nav.tags': '标签', 'nav.about': '关于', 'nav.edit': '编辑',
      'home.kicker': 'OPEN SOURCE · AI · AUTOMATION',
      'home.desc': '这里收录我在 GitHub 上的开源项目与工程笔记：AI 智能体、跨平台自动化、K8s 与安全实验。让机器理解目标，也让判断留在人手里。',
      'home.read': '开始阅读', 'home.rss': 'RSS 订阅', 'home.latest': '最新文章', 'home.all': '全部文章 →',
      'post.words': '字', 'post.toc': '目录', 'post.more': '更多', 'post.top': '回到顶部',
      'post.related': '相关文章', 'post.comments': '评论',
      'stats.created': '创建时间', 'stats.today': '今日访问', 'stats.total': '总访问', 'stats.last': '最近访问', 'stats.reading': '阅读时长',
      'footer.visits': '本站访问', 'footer.times': '次', 'footer.built': 'Powered by Jekyll',
      'search.placeholder': '搜索文章…', 'search.hint': '↑ ↓ 选择 · Enter 打开 · Esc 关闭',
      'time.sec': '秒', 'time.min': '分钟', 'theme.auto': '跟随系统'
    },
    en: {
      'nav.home': 'Home', 'nav.categories': 'Categories', 'nav.allCategories': 'All categories →',
      'nav.archive': 'Archive', 'nav.allPosts': 'All posts →', 'nav.tags': 'Tags', 'nav.about': 'About', 'nav.edit': 'Edit',
      'home.kicker': 'OPEN SOURCE · AI · AUTOMATION',
      'home.desc': 'Open-source projects and engineering notes: AI agents, cross-platform automation, Kubernetes and security experiments — machines that understand goals, judgment that stays human.',
      'home.read': 'Start reading', 'home.rss': 'RSS feed', 'home.latest': 'Latest posts', 'home.all': 'All posts →',
      'post.words': 'words', 'post.toc': 'Contents', 'post.more': 'More', 'post.top': 'Back to top',
      'post.related': 'Related posts', 'post.comments': 'Comments',
      'stats.created': 'Created', 'stats.today': 'Today', 'stats.total': 'Total views', 'stats.last': 'Last visit', 'stats.reading': 'Reading time',
      'footer.visits': 'Visits', 'footer.times': '', 'footer.built': 'Powered by Jekyll',
      'search.placeholder': 'Search posts…', 'search.hint': '↑ ↓ select · Enter open · Esc close',
      'time.sec': 's', 'time.min': 'min', 'theme.auto': 'System'
    },
    ru: {
      'nav.home': 'Главная', 'nav.categories': 'Категории', 'nav.allCategories': 'Все категории →',
      'nav.archive': 'Архив', 'nav.allPosts': 'Все статьи →', 'nav.tags': 'Теги', 'nav.about': 'О сайте', 'nav.edit': 'Редактировать',
      'home.kicker': 'OPEN SOURCE · AI · AUTOMATION',
      'home.desc': 'Открытые проекты и инженерные заметки: ИИ-агенты, кроссплатформенная автоматизация, Kubernetes и безопасность — машины понимают цель, решение остаётся за человеком.',
      'home.read': 'Начать чтение', 'home.rss': 'RSS-подписка', 'home.latest': 'Последние статьи', 'home.all': 'Все статьи →',
      'post.words': 'слов', 'post.toc': 'Содержание', 'post.more': 'Ещё', 'post.top': 'Наверх',
      'post.related': 'Похожие статьи', 'post.comments': 'Комментарии',
      'stats.created': 'Создано', 'stats.today': 'Сегодня', 'stats.total': 'Всего просмотров', 'stats.last': 'Последний визит', 'stats.reading': 'Время чтения',
      'footer.visits': 'Посещений', 'footer.times': '', 'footer.built': 'Работает на Jekyll',
      'search.placeholder': 'Поиск статей…', 'search.hint': '↑ ↓ выбор · Enter открыть · Esc закрыть',
      'time.sec': 'с', 'time.min': 'мин', 'theme.auto': 'Системная'
    },
    vi: {
      'nav.home': 'Trang chủ', 'nav.categories': 'Chuyên mục', 'nav.allCategories': 'Tất cả chuyên mục →',
      'nav.archive': 'Lưu trữ', 'nav.allPosts': 'Tất cả bài viết →', 'nav.tags': 'Thẻ', 'nav.about': 'Giới thiệu', 'nav.edit': 'Chỉnh sửa',
      'home.kicker': 'OPEN SOURCE · AI · AUTOMATION',
      'home.desc': 'Các dự án mã nguồn mở và ghi chú kỹ thuật: AI agent, tự động hóa đa nền tảng, Kubernetes và bảo mật — máy hiểu mục tiêu, con người giữ quyết định.',
      'home.read': 'Bắt đầu đọc', 'home.rss': 'Đăng ký RSS', 'home.latest': 'Bài mới nhất', 'home.all': 'Tất cả bài viết →',
      'post.words': 'từ', 'post.toc': 'Mục lục', 'post.more': 'Thêm', 'post.top': 'Lên đầu trang',
      'post.related': 'Bài liên quan', 'post.comments': 'Bình luận',
      'stats.created': 'Ngày tạo', 'stats.today': 'Hôm nay', 'stats.total': 'Tổng lượt xem', 'stats.last': 'Lần xem cuối', 'stats.reading': 'Thời gian đọc',
      'footer.visits': 'Lượt truy cập', 'footer.times': '', 'footer.built': 'Chạy trên Jekyll',
      'search.placeholder': 'Tìm bài viết…', 'search.hint': '↑ ↓ chọn · Enter mở · Esc đóng',
      'time.sec': 'giây', 'time.min': 'phút', 'theme.auto': 'Theo hệ thống'
    },
    es: {
      'nav.home': 'Inicio', 'nav.categories': 'Categorías', 'nav.allCategories': 'Todas las categorías →',
      'nav.archive': 'Archivo', 'nav.allPosts': 'Todas las entradas →', 'nav.tags': 'Etiquetas', 'nav.about': 'Acerca de', 'nav.edit': 'Editar',
      'home.kicker': 'OPEN SOURCE · AI · AUTOMATION',
      'home.desc': 'Proyectos de código abierto y notas de ingeniería: agentes de IA, automatización multiplataforma, Kubernetes y seguridad — las máquinas entienden el objetivo, la decisión sigue siendo humana.',
      'home.read': 'Empezar a leer', 'home.rss': 'Suscripción RSS', 'home.latest': 'Últimas entradas', 'home.all': 'Todas las entradas →',
      'post.words': 'palabras', 'post.toc': 'Contenido', 'post.more': 'Más', 'post.top': 'Volver arriba',
      'post.related': 'Entradas relacionadas', 'post.comments': 'Comentarios',
      'stats.created': 'Creado', 'stats.today': 'Hoy', 'stats.total': 'Visitas totales', 'stats.last': 'Última visita', 'stats.reading': 'Tiempo de lectura',
      'footer.visits': 'Visitas', 'footer.times': '', 'footer.built': 'Con Jekyll',
      'search.placeholder': 'Buscar entradas…', 'search.hint': '↑ ↓ elegir · Enter abrir · Esc cerrar',
      'time.sec': 's', 'time.min': 'min', 'theme.auto': 'Sistema'
    },
    pt: {
      'nav.home': 'Início', 'nav.categories': 'Categorias', 'nav.allCategories': 'Todas as categorias →',
      'nav.archive': 'Arquivo', 'nav.allPosts': 'Todos os posts →', 'nav.tags': 'Etiquetas', 'nav.about': 'Sobre', 'nav.edit': 'Editar',
      'home.kicker': 'OPEN SOURCE · AI · AUTOMATION',
      'home.desc': 'Projetos open source e notas de engenharia: agentes de IA, automação multiplataforma, Kubernetes e segurança — as máquinas entendem o objetivo, a decisão continua humana.',
      'home.read': 'Começar a ler', 'home.rss': 'Assinar RSS', 'home.latest': 'Posts recentes', 'home.all': 'Todos os posts →',
      'post.words': 'palavras', 'post.toc': 'Conteúdo', 'post.more': 'Mais', 'post.top': 'Voltar ao topo',
      'post.related': 'Posts relacionados', 'post.comments': 'Comentários',
      'stats.created': 'Criado', 'stats.today': 'Hoje', 'stats.total': 'Visualizações', 'stats.last': 'Última visita', 'stats.reading': 'Tempo de leitura',
      'footer.visits': 'Visitas', 'footer.times': '', 'footer.built': 'Feito com Jekyll',
      'search.placeholder': 'Pesquisar posts…', 'search.hint': '↑ ↓ escolher · Enter abrir · Esc fechar',
      'time.sec': 's', 'time.min': 'min', 'theme.auto': 'Sistema'
    },
    fr: {
      'nav.home': 'Accueil', 'nav.categories': 'Catégories', 'nav.allCategories': 'Toutes les catégories →',
      'nav.archive': 'Archives', 'nav.allPosts': 'Tous les articles →', 'nav.tags': 'Étiquettes', 'nav.about': 'À propos', 'nav.edit': 'Éditer',
      'home.kicker': 'OPEN SOURCE · AI · AUTOMATION',
      'home.desc': 'Projets open source et notes d’ingénierie : agents IA, automatisation multiplateforme, Kubernetes et sécurité — la machine comprend l’objectif, l’humain garde la décision.',
      'home.read': 'Commencer', 'home.rss': 'Flux RSS', 'home.latest': 'Derniers articles', 'home.all': 'Tous les articles →',
      'post.words': 'mots', 'post.toc': 'Sommaire', 'post.more': 'Plus', 'post.top': 'Haut de page',
      'post.related': 'Articles liés', 'post.comments': 'Commentaires',
      'stats.created': 'Créé', 'stats.today': "Aujourd'hui", 'stats.total': 'Vues totales', 'stats.last': 'Dernière visite', 'stats.reading': 'Temps de lecture',
      'footer.visits': 'Visites', 'footer.times': '', 'footer.built': 'Propulsé par Jekyll',
      'search.placeholder': 'Rechercher…', 'search.hint': '↑ ↓ choisir · Enter ouvrir · Esc fermer',
      'time.sec': 's', 'time.min': 'min', 'theme.auto': 'Système'
    },
    de: {
      'nav.home': 'Start', 'nav.categories': 'Kategorien', 'nav.allCategories': 'Alle Kategorien →',
      'nav.archive': 'Archiv', 'nav.allPosts': 'Alle Beiträge →', 'nav.tags': 'Tags', 'nav.about': 'Über', 'nav.edit': 'Bearbeiten',
      'home.kicker': 'OPEN SOURCE · AI · AUTOMATION',
      'home.desc': 'Open-Source-Projekte und Engineering-Notizen: KI-Agenten, plattformübergreifende Automatisierung, Kubernetes und Sicherheit — Maschinen verstehen Ziele, Menschen behalten die Entscheidung.',
      'home.read': 'Loslesen', 'home.rss': 'RSS-Feed', 'home.latest': 'Neueste Beiträge', 'home.all': 'Alle Beiträge →',
      'post.words': 'Wörter', 'post.toc': 'Inhalt', 'post.more': 'Mehr', 'post.top': 'Nach oben',
      'post.related': 'Ähnliche Beiträge', 'post.comments': 'Kommentare',
      'stats.created': 'Erstellt', 'stats.today': 'Heute', 'stats.total': 'Aufrufe', 'stats.last': 'Letzter Besuch', 'stats.reading': 'Lesezeit',
      'footer.visits': 'Besuche', 'footer.times': '', 'footer.built': 'Mit Jekyll',
      'search.placeholder': 'Beiträge suchen…', 'search.hint': '↑ ↓ wählen · Enter öffnen · Esc schließen',
      'time.sec': 's', 'time.min': 'Min', 'theme.auto': 'System'
    },
    ja: {
      'nav.home': 'ホーム', 'nav.categories': 'カテゴリ', 'nav.allCategories': 'すべてのカテゴリ →',
      'nav.archive': 'アーカイブ', 'nav.allPosts': 'すべての記事 →', 'nav.tags': 'タグ', 'nav.about': 'このサイト', 'nav.edit': '編集',
      'home.kicker': 'OPEN SOURCE · AI · AUTOMATION',
      'home.desc': 'GitHub のオープンソースプロジェクトと技術ノート：AI エージェント、クロスプラットフォーム自動化、Kubernetes、セキュリティ。機械が目標を理解し、判断は人に残る。',
      'home.read': '読みはじめる', 'home.rss': 'RSS 購読', 'home.latest': '最新の記事', 'home.all': 'すべての記事 →',
      'post.words': '文字', 'post.toc': '目次', 'post.more': 'その他', 'post.top': 'トップへ',
      'post.related': '関連記事', 'post.comments': 'コメント',
      'stats.created': '作成日', 'stats.today': '今日', 'stats.total': '総閲覧数', 'stats.last': '最終閲覧', 'stats.reading': '読了時間',
      'footer.visits': '訪問数', 'footer.times': '回', 'footer.built': 'Powered by Jekyll',
      'search.placeholder': '記事を検索…', 'search.hint': '↑ ↓ 選択 · Enter 開く · Esc 閉じる',
      'time.sec': '秒', 'time.min': '分', 'theme.auto': 'システム'
    },
    ko: {
      'nav.home': '홈', 'nav.categories': '카테고리', 'nav.allCategories': '모든 카테고리 →',
      'nav.archive': '아카이브', 'nav.allPosts': '모든 글 →', 'nav.tags': '태그', 'nav.about': '소개', 'nav.edit': '편집',
      'home.kicker': 'OPEN SOURCE · AI · AUTOMATION',
      'home.desc': 'GitHub 오픈소스 프로젝트와 엔지니어링 노트: AI 에이전트, 크로스플랫폼 자동화, Kubernetes, 보안. 기계는 목표를 이해하고 판단은 사람에게 남습니다.',
      'home.read': '읽기 시작', 'home.rss': 'RSS 구독', 'home.latest': '최신 글', 'home.all': '모든 글 →',
      'post.words': '자', 'post.toc': '목차', 'post.more': '더 보기', 'post.top': '맨 위로',
      'post.related': '관련 글', 'post.comments': '댓글',
      'stats.created': '작성일', 'stats.today': '오늘', 'stats.total': '총 조회수', 'stats.last': '최근 방문', 'stats.reading': '읽은 시간',
      'footer.visits': '방문', 'footer.times': '회', 'footer.built': 'Powered by Jekyll',
      'search.placeholder': '글 검색…', 'search.hint': '↑ ↓ 선택 · Enter 열기 · Esc 닫기',
      'time.sec': '초', 'time.min': '분', 'theme.auto': '시스템'
    }
  };
  window.MG_I18N = D;
  window.mgT = function (lang, key) {
    var table = D[lang] || D.zh;
    return table[key] || (D.zh[key] || key);
  };
})();
