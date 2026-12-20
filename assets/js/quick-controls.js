/* 前台右上角常驻控件：字号 / 动效 / 语言 / 主题切换。复用主脚本与 MG_PREFS 的持久化。 */
(function () {
  'use strict';
  var root = document.documentElement;
  var bar = document.getElementById('mg-quickbar');
  if (!bar) return;
  var FONTS = [15, 17, 19, 21];
  var DARK = { midnight: 1, graphite: 1, 'lume-dark': 1 };
  var LABELS = {
    zh: { font: '字号', effects: '动效', lang: '语言', theme: '主题', effectsTitle: '动效与氛围', ambient: '主题氛围光', pointer: '鼠标聚焦氛围光', particles: '动态粒子背景', staticImage: '静态图片背景', langTitle: '界面语言', themeTitle: '主题与明暗' },
    en: { font: 'Font', effects: 'Effects', lang: 'Language', theme: 'Theme', effectsTitle: 'Motion & ambience', ambient: 'Theme ambient light', pointer: 'Pointer focus glow', particles: 'Dynamic particles', staticImage: 'Static image background', langTitle: 'Interface language', themeTitle: 'Theme & mode' },
    ja: { font: '文字サイズ', effects: 'エフェクト', lang: '言語', theme: 'テーマ', effectsTitle: '動きと雰囲気', ambient: 'テーマ環境光', pointer: 'ポインター光', particles: 'パーティクル', staticImage: '静止画背景', langTitle: '表示言語', themeTitle: 'テーマと明暗' },
    ko: { font: '글자 크기', effects: '효과', lang: '언어', theme: '테마', effectsTitle: '효과와 분위기', ambient: '테마 앰비언트', pointer: '포인터 포커스', particles: '파티클 배경', staticImage: '정적 이미지 배경', langTitle: '인터페이스 언어', themeTitle: '테마와 명암' },
    es: { font: 'Fuente', effects: 'Efectos', lang: 'Idioma', theme: 'Tema', effectsTitle: 'Movimiento y ambiente', ambient: 'Luz ambiental', pointer: 'Foco del puntero', particles: 'Partículas', staticImage: 'Fondo estático', langTitle: 'Idioma de interfaz', themeTitle: 'Tema y modo' },
    fr: { font: 'Police', effects: 'Effets', lang: 'Langue', theme: 'Thème', effectsTitle: 'Mouvement et ambiance', ambient: 'Lumière d’ambiance', pointer: 'Halo du pointeur', particles: 'Particules', staticImage: 'Fond statique', langTitle: 'Langue de l’interface', themeTitle: 'Thème et mode' },
    de: { font: 'Schrift', effects: 'Effekte', lang: 'Sprache', theme: 'Design', effectsTitle: 'Bewegung & Atmosphäre', ambient: 'Umgebungslicht', pointer: 'Zeigerlicht', particles: 'Partikel', staticImage: 'Statischer Hintergrund', langTitle: 'Sprache der Oberfläche', themeTitle: 'Design & Modus' },
    pt: { font: 'Fonte', effects: 'Efeitos', lang: 'Idioma', theme: 'Tema', effectsTitle: 'Movimento e ambiente', ambient: 'Luz ambiente', pointer: 'Foco do ponteiro', particles: 'Partículas', staticImage: 'Fundo estático', langTitle: 'Idioma da interface', themeTitle: 'Tema e modo' },
    ru: { font: 'Шрифт', effects: 'Эффекты', lang: 'Язык', theme: 'Тема', effectsTitle: 'Движение и атмосфера', ambient: 'Фоновый свет', pointer: 'Свет указателя', particles: 'Частицы', staticImage: 'Статичный фон', langTitle: 'Язык интерфейса', themeTitle: 'Тема и режим' },
    vi: { font: 'Cỡ chữ', effects: 'Hiệu ứng', lang: 'Ngôn ngữ', theme: 'Giao diện', effectsTitle: 'Chuyển động & không khí', ambient: 'Ánh sáng nền', pointer: 'Vệt sáng con trỏ', particles: 'Hạt chuyển động', staticImage: 'Nền ảnh tĩnh', langTitle: 'Ngôn ngữ giao diện', themeTitle: 'Giao diện & sáng tối' }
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
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePops(); });

  bar.querySelector('[data-mg-quick="font"]').addEventListener('click', function () {
    var cur = Number(prefGet().font || 17);
    var idx = FONTS.indexOf(cur);
    var next = FONTS[(idx + 1) % FONTS.length];
    var side = document.querySelector('.menu-font [data-font="' + next + '"]') || document.querySelector('[data-font="' + next + '"]');
    if (side) side.click();
    else { root.style.fontSize = next + 'px'; prefSet({ font: next }); applyLabels(); }
  });
  bar.querySelectorAll('[data-mg-fx]').forEach(function (b) {
    b.addEventListener('click', function () { setEffect(b.getAttribute('data-mg-fx'), b.getAttribute('aria-pressed') !== 'true'); });
  });
  bar.querySelectorAll('[data-mg-lang]').forEach(function (b) {
    b.addEventListener('click', function () {
      var code = b.getAttribute('data-mg-lang');
      var side = document.querySelector('.menu-lang [data-lang="' + code + '"]');
      if (side) side.click();
      closePops();
    });
  });
  function currentTheme() { return root.getAttribute('data-theme') || 'ivory'; }
  function syncTheme() {
    var th = currentTheme();
    if (DARK[th]) lastDark = th; else lastLight = th;
    bar.querySelectorAll('[data-mg-theme]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-mg-theme') === th); });
    var toggle = bar.querySelector('[data-mg-theme-toggle]');
    if (toggle) toggle.setAttribute('title', (DARK[th] ? '切换到浅色主题' : '切换到深色主题') + ' · ' + th);
  }
  function chooseTheme(id) {
    var side = document.querySelector('.menu-theme [data-theme-set="' + id + '"]') || document.querySelector('[data-theme-set="' + id + '"]');
    if (side) side.click();
    else try { root.setAttribute('data-theme', id); prefSet({ theme: id }); } catch (e) {}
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
  window.addEventListener('mg-lang', function () {
    applyLabels();
    var lang = root.getAttribute('data-lang') || 'zh';
    bar.querySelectorAll('[data-mg-lang]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-mg-lang') === lang); });
  });
  window.addEventListener('mg-font', function () { applyLabels(); });

  function boot() {
    var prefs = prefGet();
    effects = normalizeEffects(prefs.effects);
    applyEffects();
    applyLabels();
    syncTheme();
    var lang = root.getAttribute('data-lang') || 'zh';
    bar.querySelectorAll('[data-mg-lang]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-mg-lang') === lang); });
  }
  window.addEventListener('mg-prefs-change', boot);
  if (window.MG_PREFS && window.MG_PREFS.ready && window.MG_PREFS.ready.then) {
    window.MG_PREFS.ready.then(boot, boot);
  } else {
    document.addEventListener('DOMContentLoaded', boot);
    setTimeout(boot, 300);
  }
})();
