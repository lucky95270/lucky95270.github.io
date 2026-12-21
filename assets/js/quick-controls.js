/* 前台右上角常驻控件：字号 / 动效（含粒子）/ 语言 / 主题。复用主脚本与 MG_PREFS 的持久化。 */
(function () {
  'use strict';
  var root = document.documentElement;
  var bar = document.getElementById('mg-quickbar');
  if (!bar) return;
  var FONTS = [15, 17, 19, 21];
  var DARK = { midnight: 1, graphite: 1, 'lume-dark': 1 };
  var LABELS = {
    zh: { font: '字号', effects: '动效', lang: '语言', theme: '主题', effectsTitle: '动效与氛围', ambient: '主题氛围光', pointer: '鼠标聚焦氛围光', particles: '动态粒子背景', staticImage: '静态图片背景', particleTitle: '粒子样式', langTitle: '界面语言', themeTitle: '主题与明暗', toLight: '切换到浅色主题', toDark: '切换到深色主题' },
    en: { font: 'Font', effects: 'Effects', lang: 'Language', theme: 'Theme', effectsTitle: 'Motion & ambience', ambient: 'Theme ambient light', pointer: 'Pointer focus glow', particles: 'Dynamic particles', staticImage: 'Static image background', particleTitle: 'Particle style', langTitle: 'Interface language', themeTitle: 'Theme & mode', toLight: 'Switch to light theme', toDark: 'Switch to dark theme' },
    ja: { font: '文字サイズ', effects: 'エフェクト', lang: '言語', theme: 'テーマ', effectsTitle: '動きと雰囲気', ambient: 'テーマ環境光', pointer: 'ポインター光', particles: 'パーティクル背景', staticImage: '静止画背景', particleTitle: 'パーティクル', langTitle: '表示言語', themeTitle: 'テーマと明暗', toLight: 'ライトテーマに切り替え', toDark: 'ダークテーマに切り替え' },
    ko: { font: '글자 크기', effects: '효과', lang: '언어', theme: '테마', effectsTitle: '효과와 분위기', ambient: '테마 앰비언트', pointer: '포인터 포커스', particles: '파티클 배경', staticImage: '정적 이미지 배경', particleTitle: '파티클 스타일', langTitle: '인터페이스 언어', themeTitle: '테마와 명암', toLight: '라이트 테마로 전환', toDark: '다크 테마로 전환' },
    es: { font: 'Fuente', effects: 'Efectos', lang: 'Idioma', theme: 'Tema', effectsTitle: 'Movimiento y ambiente', ambient: 'Luz ambiental', pointer: 'Foco del puntero', particles: 'Partículas', staticImage: 'Fondo estático', particleTitle: 'Estilo de partículas', langTitle: 'Idioma de interfaz', themeTitle: 'Tema y modo', toLight: 'Cambiar a tema claro', toDark: 'Cambiar a tema oscuro' },
    fr: { font: 'Police', effects: 'Effets', lang: 'Langue', theme: 'Thème', effectsTitle: 'Mouvement et ambiance', ambient: 'Lumière d’ambiance', pointer: 'Halo du pointeur', particles: 'Particules', staticImage: 'Fond statique', particleTitle: 'Style de particules', langTitle: 'Langue de l’interface', themeTitle: 'Thème et mode', toLight: 'Passer au thème clair', toDark: 'Passer au thème sombre' },
    de: { font: 'Schrift', effects: 'Effekte', lang: 'Sprache', theme: 'Design', effectsTitle: 'Bewegung & Atmosphäre', ambient: 'Umgebungslicht', pointer: 'Zeigerlicht', particles: 'Partikel', staticImage: 'Statischer Hintergrund', particleTitle: 'Partikelstil', langTitle: 'Sprache der Oberfläche', themeTitle: 'Design & Modus', toLight: 'Zum hellen Design wechseln', toDark: 'Zum dunklen Design wechseln' },
    pt: { font: 'Fonte', effects: 'Efeitos', lang: 'Idioma', theme: 'Tema', effectsTitle: 'Movimento e ambiente', ambient: 'Luz ambiente', pointer: 'Foco do ponteiro', particles: 'Partículas', staticImage: 'Fundo estático', particleTitle: 'Estilo das partículas', langTitle: 'Idioma da interface', themeTitle: 'Tema e modo', toLight: 'Mudar para tema claro', toDark: 'Mudar para tema escuro' },
    ru: { font: 'Шрифт', effects: 'Эффекты', lang: 'Язык', theme: 'Тема', effectsTitle: 'Движение и атмосфера', ambient: 'Фоновый свет', pointer: 'Свет указателя', particles: 'Частицы', staticImage: 'Статичный фон', particleTitle: 'Стиль частиц', langTitle: 'Язык интерфейса', themeTitle: 'Тема и режим', toLight: 'Переключить на светлую тему', toDark: 'Переключить на тёмную тему' },
    vi: { font: 'Cỡ chữ', effects: 'Hiệu ứng', lang: 'Ngôn ngữ', theme: 'Giao diện', effectsTitle: 'Chuyển động & không khí', ambient: 'Ánh sáng nền', pointer: 'Vệt sáng con trỏ', particles: 'Hạt chuyển động', staticImage: 'Nền ảnh tĩnh', particleTitle: 'Kiểu hạt', langTitle: 'Ngôn ngữ giao diện', themeTitle: 'Giao diện & sáng tối', toLight: 'Chuyển sang giao diện sáng', toDark: 'Chuyển sang giao diện tối' }
  };
  var effects = { ambient: true, pointer: true, particles: true, staticImage: false };
  var lastLight = 'ivory';
  var lastDark = 'lume-dark';

  function prefGet() { try { return (window.MG_PREFS && MG_PREFS.get && MG_PREFS.get()) || {}; } catch (e) { return {}; } }
  function prefSet(patch) { try { if (window.MG_PREFS && MG_PREFS.set) MG_PREFS.set(patch); } catch (e) {} }
  function normalizeEffects(raw) {
    var out = { ambient: true, pointer: true, particles: true, staticImage: false };
    if (raw && typeof raw === 'object') ['ambient', 'pointer', 'particles', 'staticImage'].forEach(function (k) { if (typeof raw[k] === 'boolean') out[k] = raw[k]; });
    return out;
  }
  function labels() { return LABELS[root.getAttribute('data-lang') || 'zh'] || LABELS.zh; }
  function applyLabels() {
    var L = labels();
    bar.querySelectorAll('[data-mg-label]').forEach(function (el) {
      var key = el.getAttribute('data-mg-label');
      if (key === 'font') el.textContent = L.font + ' ' + (prefGet().font || '17');
      else if (L[key]) el.textContent = L[key];
    });
    bar.setAttribute('aria-label', L.effectsTitle + ' / ' + L.langTitle);
    var themeBtn = bar.querySelector('[data-mg-theme-toggle]');
    if (themeBtn) {
      var th = currentTheme();
      var themeLabel = (DARK[th] ? L.toLight : L.toDark) + ' · ' + th;
      themeBtn.setAttribute('title', themeLabel);
      themeBtn.setAttribute('aria-label', themeLabel);
    }
  }
  function syncFontChips() {
    var cur = Number(prefGet().font || 17);
    bar.querySelectorAll('[data-mg-all-font]').forEach(function (b) {
      var active = Number(b.getAttribute('data-mg-all-font')) === cur;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
  }
  function applyEffects() {
    root.classList.toggle('mg-fx-no-ambient', !effects.ambient);
    root.classList.toggle('mg-fx-no-pointer', !effects.pointer);
    root.classList.toggle('mg-fx-no-particles', !effects.particles);
    root.classList.toggle('mg-fx-static-image', !!effects.staticImage);
    bar.querySelectorAll('[data-mg-fx]').forEach(function (b) {
      var on = !!effects[b.getAttribute('data-mg-fx')];
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function setEffect(key, value) {
    effects[key] = !!value;
    applyEffects();
    prefSet({ effects: normalizeEffects(effects) });
  }
  var glow = document.querySelector('.mg-pointer-glow');
  if (!glow) {
    glow = document.createElement('div');
    glow.className = 'mg-pointer-glow';
    glow.setAttribute('aria-hidden', 'true');
    document.body.appendChild(glow);
  }
  window.addEventListener('pointermove', function (e) {
    if (e.pointerType === 'touch') return;
    root.style.setProperty('--mg-px', e.clientX + 'px');
    root.style.setProperty('--mg-py', e.clientY + 'px');
  }, { passive: true });

  function closePops(except) {
    bar.querySelectorAll('[data-mg-pop]').forEach(function (p) {
      if (except && p === except) return;
      p.hidden = true;
    });
    bar.querySelectorAll('[data-mg-popbtn]').forEach(function (b) {
      var pop = bar.querySelector('[data-mg-pop="' + b.getAttribute('data-mg-popbtn') + '"]');
      b.setAttribute('aria-expanded', String(!!(pop && !pop.hidden)));
    });
  }
  bar.querySelectorAll('[data-mg-popbtn]').forEach(function (b) {
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      var pop = bar.querySelector('[data-mg-pop="' + b.getAttribute('data-mg-popbtn') + '"]');
      if (!pop) return;
      var willOpen = pop.hidden;
      closePops(pop);
      pop.hidden = !willOpen;
      b.setAttribute('aria-expanded', String(willOpen));
    });
  });
  document.addEventListener('click', function (e) { if (!e.target.closest('.mg-quickbar')) closePops(); });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var hasOpen = Array.prototype.some.call(bar.querySelectorAll('[data-mg-pop]'), function (p) { return !p.hidden; });
    if (hasOpen) { e.preventDefault(); e.stopImmediatePropagation(); }
    closePops();
  });

  function applyFont(size) {
    size = String(size);
    if (window.MG_UI && typeof window.MG_UI.applyFont === 'function') {
      window.MG_UI.applyFont(size);
    } else {
      root.style.fontSize = size + 'px';
      prefSet({ font: Number(size) });
    }
    applyLabels();
    syncFontChips();
  }
  bar.querySelector('[data-mg-quick="font"]').addEventListener('click', function () {
    var cur = Number(prefGet().font || 17);
    var idx = FONTS.indexOf(cur);
    applyFont(FONTS[(idx + 1) % FONTS.length]);
  });
  bar.querySelectorAll('[data-mg-all-font]').forEach(function (b) {
    b.addEventListener('click', function () { applyFont(b.getAttribute('data-mg-all-font')); });
  });
  bar.querySelectorAll('[data-mg-fx]').forEach(function (b) {
    b.addEventListener('click', function () { setEffect(b.getAttribute('data-mg-fx'), b.getAttribute('aria-pressed') !== 'true'); });
  });
  function switchLanguage(code) {
    if (window.MG_UI && typeof window.MG_UI.switchLang === 'function') window.MG_UI.switchLang(code);
    else prefSet({ lang: code });
    closePops();
  }
  function syncLang() {
    var lang = root.getAttribute('data-lang') || 'zh';
    bar.querySelectorAll('[data-mg-lang]').forEach(function (b) {
      var active = b.getAttribute('data-mg-lang') === lang;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    applyLabels();
  }
  bar.querySelectorAll('[data-mg-lang]').forEach(function (b) {
    b.addEventListener('click', function () { switchLanguage(b.getAttribute('data-mg-lang')); });
  });
  function currentTheme() { return root.getAttribute('data-theme') || 'ivory'; }
  function syncTheme() {
    var th = currentTheme();
    if (DARK[th]) lastDark = th; else lastLight = th;
    bar.querySelectorAll('[data-mg-theme]').forEach(function (b) {
      var active = b.getAttribute('data-mg-theme') === th;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    var toggle = bar.querySelector('[data-mg-theme-toggle]');
    if (toggle) {
      var L = labels();
      var toggleLabel = (DARK[th] ? L.toLight : L.toDark) + ' · ' + th;
      toggle.setAttribute('title', toggleLabel);
      toggle.setAttribute('aria-label', toggleLabel);
    }
  }
  function chooseTheme(id) {
    if (window.MG_UI && typeof window.MG_UI.applyTheme === 'function') {
      window.MG_UI.applyTheme(id);
    } else {
      var side = document.querySelector('[data-theme-set="' + id + '"]');
      if (side) side.click();
      else try { root.setAttribute('data-theme', id); prefSet({ theme: id }); } catch (e) {}
    }
    closePops();
    setTimeout(syncTheme, 30);
  }
  bar.querySelector('[data-mg-theme-toggle]').addEventListener('click', function () {
    chooseTheme(DARK[currentTheme()] ? lastLight : (lastDark || 'lume-dark'));
  });
  bar.querySelectorAll('[data-mg-theme]').forEach(function (b) {
    b.addEventListener('click', function () { chooseTheme(b.getAttribute('data-mg-theme')); });
  });
  window.addEventListener('mg-theme', function () { syncTheme(); applyLabels(); });
  window.addEventListener('mg-lang', syncLang);
  window.addEventListener('mg-font', function () { applyLabels(); syncFontChips(); });

  function boot() {
    var prefs = prefGet();
    effects = normalizeEffects(prefs.effects);
    applyEffects();
    applyLabels();
    syncFontChips();
    syncTheme();
    syncLang();
  }
  window.addEventListener('mg-prefs-change', boot);
  if (window.MG_PREFS && window.MG_PREFS.ready && window.MG_PREFS.ready.then) {
    window.MG_PREFS.ready.then(boot, boot);
  } else {
    document.addEventListener('DOMContentLoaded', boot);
    setTimeout(boot, 300);
  }
})();
