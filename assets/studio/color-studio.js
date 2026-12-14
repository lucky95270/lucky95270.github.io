/*!
 * Studio Color Studio — 可复用的字符颜色选择器模块（纯 script，无外部依赖）
 *
 * 用法：
 *   <link rel="stylesheet" href="/assets/studio/color-studio.css">
 *   <script src="/assets/studio/color-studio.js"></script>
 *   window.StudioColorStudio.open({ kind: 'color', value: '#4fd1b0', onPick: function (v) { ... } });
 *
 * API：
 *   StudioColorStudio.open(opts)
 *     opts.title    {string}  弹窗标题
 *     opts.value    {string|object} 当前值（'#rrggbb'、'linear-gradient(...)' 或 valueObj）
 *     opts.kind     {'color'|'background'|'gradient'|'ambient'} 业务场景，决定默认面板
 *     opts.onPick   {function(valueObj)} 只有点「应用」才回调
 *     opts.anchor   {Element|string} 可选，关闭后焦点回到这里
 *   StudioColorStudio.close()      取消并关闭（不回调）
 *   StudioColorStudio.getValue()   读取当前面板的 valueObj（不关闭）
 *   StudioColorStudio.isOpen()
 *
 * valueObj = {
 *   css, color, mode, gradient, ambient, hsb, rgb
 *   // mode = 'solid' | 'gradient' | 'ambient'
 *   // ambient = { preset, color, secondary, intensity, css, shadow, glow }
 *   // 氛围光模式额外带顶层 shadow / glow
 * }
 *
 * 依赖：assets/studio/color-studio.css；主题色复用 Studio 的 --panel/--line/--text/--accent（都有 fallback）。
 */
(function () {
  'use strict';

  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.StudioColorStudio && typeof window.StudioColorStudio.open === 'function') return;

  var VERSION = '1.0.0';

  /**
   * 如果页面只引了 color-studio.js 而忘了引 color-studio.css，这里自动补上样式表。
   * 若页面已显式引入（含缓存参数），则跳过，避免重复请求。
   */
  function ensureStylesheet() {
    if (!document.head) return;
    if (document.querySelector('link[data-studio-color-studio], link[href*="color-studio.css"]')) return;
    var href = '/assets/studio/color-studio.css';
    var script = document.currentScript;
    if (script && script.src) {
      href = script.src.replace(/color-studio\.js(\?[^#]*)?$/, 'color-studio.css$1');
    }
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.setAttribute('data-studio-color-studio', 'css');
    document.head.appendChild(link);
  }

  ensureStylesheet();
  var LAYER_Z_INDEX = 240;
  var MAX_GRADIENT_STOPS = 6;
  var MIN_GRADIENT_STOPS = 2;

  var TABS = [
    { id: 'standard', label: '标准色' },
    { id: 'gradient', label: '渐变色' },
    { id: 'matrix', label: '色谱矩阵' },
    { id: 'wheel', label: '色轮' },
    { id: 'ambient', label: '氛围光' },
    { id: 'eyedropper', label: '取色器' }
  ];

  var MODE_LABELS = { solid: '纯色', gradient: '渐变', ambient: '氛围光' };

  var TITLES = {
    color: '字符颜色',
    background: '字符背景',
    gradient: '背景渐变',
    ambient: '文字光晕',
    default: '颜色选择器'
  };

  /* ------------------------------------------------------------------ *
   * 一、预设
   * ------------------------------------------------------------------ */

  var STANDARD_COLORS = [
    '#000000', '#1f2328', '#343b44', '#59636e', '#8b949e', '#c9d1d9', '#e6edf3', '#ffffff',
    '#7f1d1d', '#c92a2a', '#e8590c', '#f76707', '#ff922b', '#ffa94d', '#ffd43b', '#ffe066',
    '#0b7285', '#15aabf', '#22b8cf', '#3bc9db', '#4fd1b0', '#20c997', '#12b886', '#0ca678',
    '#1864ab', '#228be6', '#339af0', '#4dabf7', '#74c0fc', '#a5d8ff', '#d0ebff', '#e7f5ff',
    '#5f3dc4', '#7048e8', '#7950f2', '#9775fa', '#b197fc', '#d0bfff', '#e5dbff', '#f3f0ff',
    '#862e9c', '#ae3ec9', '#c2255c', '#e64980', '#f06595', '#f783ac', '#faa2c1', '#fcc2d7'
  ];

  var GRADIENT_PRESETS = [
    { id: 'sunset', label: '日落', angle: 135, stops: [{ color: '#ff9a3c', pos: 0 }, { color: '#ff6b6b', pos: 50 }, { color: '#a259ff', pos: 100 }] },
    { id: 'ocean', label: '海洋', angle: 135, stops: [{ color: '#4dabf7', pos: 0 }, { color: '#22b8cf', pos: 52 }, { color: '#0b7285', pos: 100 }] },
    { id: 'aurora', label: '极光', angle: 120, stops: [{ color: '#4fd1b0', pos: 0 }, { color: '#4dabf7', pos: 55 }, { color: '#b197fc', pos: 100 }] },
    { id: 'neon', label: '霓虹', angle: 135, stops: [{ color: '#ff5fa2', pos: 0 }, { color: '#da77f2', pos: 50 }, { color: '#4dabf7', pos: 100 }] },
    { id: 'mint', label: '薄荷', angle: 90, stops: [{ color: '#d3f9d8', pos: 0 }, { color: '#4fd1b0', pos: 100 }] }
  ];

  var AMBIENT_PRESETS = [
    { id: 'warm', label: '暖光', color: '#ffb86b', secondary: '#ff7e5f', intensity: 60 },
    { id: 'cool', label: '冷光', color: '#7cc7ff', secondary: '#4f8cff', intensity: 55 },
    { id: 'aurora', label: '极光', color: '#4fd1b0', secondary: '#6ea8ff', intensity: 70 },
    { id: 'neon', label: '霓虹', color: '#ff5fa2', secondary: '#7c5cff', intensity: 76 },
    { id: 'candle', label: '烛光', color: '#ffa94d', secondary: '#ff6b3d', intensity: 44 },
    { id: 'moon', label: '月光', color: '#c9d9ff', secondary: '#8fa9ff', intensity: 38 }
  ];

  /* ------------------------------------------------------------------ *
   * 二、通用工具
   * ------------------------------------------------------------------ */

  function num(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : fallback;
  }

  function clamp(value, min, max) {
    var n = num(value, min);
    return Math.min(max, Math.max(min, n));
  }

  function round1(value) {
    return Math.round(num(value, 0) * 10) / 10;
  }

  function pad2(n) {
    var v = Math.round(clamp(n, 0, 255)).toString(16);
    return v.length < 2 ? '0' + v : v;
  }

  function rgbToHex(r, g, b) {
    return '#' + pad2(r) + pad2(g) + pad2(b);
  }

  function hexToRgb(hex) {
    if (typeof hex !== 'string') return null;
    var v = hex.trim().toLowerCase();
    if (v.charAt(0) === '#') v = v.slice(1);
    if (/^[0-9a-f]{3}$/.test(v)) {
      v = v.charAt(0) + v.charAt(0) + v.charAt(1) + v.charAt(1) + v.charAt(2) + v.charAt(2);
    } else if (/^[0-9a-f]{8}$/.test(v)) {
      v = v.slice(0, 6);
    }
    if (!/^[0-9a-f]{6}$/.test(v)) return null;
    return {
      r: parseInt(v.slice(0, 2), 16),
      g: parseInt(v.slice(2, 4), 16),
      b: parseInt(v.slice(4, 6), 16)
    };
  }

  function hslToRgb(h, s, l) {
    h = ((num(h, 0) % 360) + 360) % 360;
    s = clamp(s, 0, 100) / 100;
    l = clamp(l, 0, 100) / 100;
    var c = (1 - Math.abs(2 * l - 1)) * s;
    var x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    var m = l - c / 2;
    var r = 0;
    var g = 0;
    var b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return {
      r: Math.round((r + m) * 255),
      g: Math.round((g + m) * 255),
      b: Math.round((b + m) * 255)
    };
  }

  function rgbToHsb(r, g, b) {
    r = clamp(r, 0, 255) / 255;
    g = clamp(g, 0, 255) / 255;
    b = clamp(b, 0, 255) / 255;
    var max = Math.max(r, g, b);
    var min = Math.min(r, g, b);
    var delta = max - min;
    var h = 0;
    if (delta !== 0) {
      if (max === r) h = ((g - b) / delta) % 6;
      else if (max === g) h = (b - r) / delta + 2;
      else h = (r - g) / delta + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    return {
      h: h,
      s: max === 0 ? 0 : (delta / max) * 100,
      b: max * 100
    };
  }

  function hsbToRgb(h, s, b) {
    h = ((num(h, 0) % 360) + 360) % 360;
    s = clamp(s, 0, 100) / 100;
    b = clamp(b, 0, 100) / 100;
    var c = b * s;
    var x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    var m = b - c;
    var r = 0;
    var g = 0;
    var bl = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; bl = x; }
    else if (h < 240) { g = x; bl = c; }
    else if (h < 300) { r = x; bl = c; }
    else { r = c; bl = x; }
    return {
      r: Math.round((r + m) * 255),
      g: Math.round((g + m) * 255),
      b: Math.round((bl + m) * 255)
    };
  }

  function hexToHsb(hex) {
    var rgb = hexToRgb(hex);
    return rgb ? rgbToHsb(rgb.r, rgb.g, rgb.b) : { h: 0, s: 0, b: 0 };
  }

  function hsbToHex(h, s, b) {
    if (typeof h === 'object' && h) {
      var o = h;
      h = o.h;
      s = o.s;
      b = o.b;
    }
    var rgb = hsbToRgb(h, s, b);
    return rgbToHex(rgb.r, rgb.g, rgb.b);
  }

  function mixHex(a, b, t) {
    var ca = hexToRgb(a) || { r: 0, g: 0, b: 0 };
    var cb = hexToRgb(b) || { r: 255, g: 255, b: 255 };
    t = clamp(t, 0, 1);
    return rgbToHex(
      ca.r + (cb.r - ca.r) * t,
      ca.g + (cb.g - ca.g) * t,
      ca.b + (cb.b - ca.b) * t
    );
  }

  function hueShiftHex(hex, degrees) {
    var hsb = hexToHsb(hex);
    return hsbToHex(((hsb.h + num(degrees, 0)) % 360 + 360) % 360, hsb.s, hsb.b);
  }

  function brightnessOf(hex) {
    var rgb = hexToRgb(hex) || { r: 0, g: 0, b: 0 };
    return (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000;
  }

  function contrastText(hex) {
    return brightnessOf(hex) > 148 ? '#0b0f14' : '#ffffff';
  }

  function rgbaString(hex, alpha) {
    var rgb = hexToRgb(hex) || { r: 0, g: 0, b: 0 };
    return 'rgba(' + rgb.r + ', ' + rgb.g + ', ' + rgb.b + ', ' + clamp(alpha, 0, 1).toFixed(2) + ')';
  }

  function parseColorCss(input) {
    if (typeof input !== 'string') return null;
    var s = input.trim();
    if (!s) return null;
    if (s.charAt(0) === '#') {
      return hexToRgb(s) ? rgbToHex(hexToRgb(s).r, hexToRgb(s).g, hexToRgb(s).b) : null;
    }
    var m = s.match(/^rgba?\(([^)]+)\)$/i);
    if (m) {
      var parts = m[1].replace(/\//g, ' ').split(/[,\s]+/).filter(Boolean);
      if (parts.length < 3) return null;
      var toByte = function (part) {
        var p = String(part);
        if (p.indexOf('%') !== -1) return Math.round(parseFloat(p) * 2.55);
        return Math.round(parseFloat(p));
      };
      var r = toByte(parts[0]);
      var g = toByte(parts[1]);
      var b = toByte(parts[2]);
      if (!isFinite(r) || !isFinite(g) || !isFinite(b)) return null;
      return rgbToHex(r, g, b);
    }
    m = s.match(/^hsla?\(([^)]+)\)$/i);
    if (m) {
      var raw = m[1].replace(/\//g, ' ').trim();
      var tokens = raw.split(/[,\s]+/).filter(Boolean);
      if (tokens.length < 3) return null;
      var h = parseFloat(tokens[0]);
      var sat = parseFloat(tokens[1]);
      var light = parseFloat(tokens[2]);
      if (!isFinite(h) || !isFinite(sat) || !isFinite(light)) return null;
      var rgb = hslToRgb(h, sat, light);
      return rgbToHex(rgb.r, rgb.g, rgb.b);
    }
    return null;
  }

  function splitTopLevel(input, separator) {
    var out = [];
    var buf = '';
    var depth = 0;
    for (var i = 0; i < input.length; i++) {
      var ch = input.charAt(i);
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      if (ch === separator && depth === 0) {
        out.push(buf);
        buf = '';
      } else {
        buf += ch;
      }
    }
    out.push(buf);
    return out;
  }

  function normalizeAngle(value) {
    return ((num(value, 0) % 360) + 360) % 360;
  }

  function normalizeHsb(hsb) {
    return {
      h: normalizeAngle(num(hsb && hsb.h, 0)),
      s: clamp(num(hsb && hsb.s, 0), 0, 100),
      b: clamp(num(hsb && hsb.b, 0), 0, 100)
    };
  }

  function fmtPos(pos) {
    var v = round1(pos);
    return String(Math.abs(v - Math.round(v)) < 0.05 ? Math.round(v) : v);
  }

  function defaultTitle(kind) {
    return TITLES[kind] || TITLES.default;
  }

  function findById(list, id) {
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) return list[i];
    }
    return null;
  }

  function cloneGradient(g) {
    return {
      angle: normalizeAngle(g.angle),
      stops: g.stops.map(function (stop) {
        return { color: stop.color, pos: clamp(stop.pos, 0, 100) };
      })
    };
  }

  function getAccentHex() {
    var fallback = '#4fd1b0';
    try {
      var rootStyle = getComputedStyle(document.documentElement);
      var accent = rootStyle.getPropertyValue('--accent').trim();
      var hex = parseColorCss(accent);
      if (hex) return hex;
      var bodyAccent = getComputedStyle(document.body).getPropertyValue('--accent').trim();
      return parseColorCss(bodyAccent) || fallback;
    } catch (e) {
      return fallback;
    }
  }

  function setInputValue(input, value) {
    if (!input) return;
    var tag = (input.type || '').toLowerCase();
    var active = document.activeElement === input;
    if (active && tag !== 'range') return;
    var next = String(value);
    if (input.value !== next) input.value = next;
  }

  function setText(node, text) {
    if (node && node.textContent !== text) node.textContent = text;
  }

  function bind(target, type, handler, options) {
    if (target && target.addEventListener) target.addEventListener(type, handler, options);
  }

  /* ------------------------------------------------------------------ *
   * 三、颜色值的序列化 / 解析
   * ------------------------------------------------------------------ */

  function gradientCss(g) {
    var stops = g.stops.map(function (stop) {
      return stop.color + ' ' + fmtPos(stop.pos) + '%';
    });
    return 'linear-gradient(' + Math.round(normalizeAngle(g.angle)) + 'deg, ' + stops.join(', ') + ')';
  }

  function parseGradient(cssString) {
    if (typeof cssString !== 'string') return null;
    var open = cssString.indexOf('(');
    var close = cssString.lastIndexOf(')');
    if (open < 0 || close <= open) return null;
    var inner = cssString.slice(open + 1, close);
    var parts = splitTopLevel(inner, ',');
    if (!parts.length) return null;
    var angle = 180;
    var first = parts[0].trim();
    var angleMatch = first.match(/^(-?\d+(?:\.\d+)?)(deg|turn|grad)$/i);
    if (angleMatch) {
      angle = parseFloat(angleMatch[1]);
      if (String(angleMatch[2]).toLowerCase() === 'turn') angle *= 360;
      if (String(angleMatch[2]).toLowerCase() === 'grad') angle *= 0.9;
      parts.shift();
    } else {
      var dir = first.toLowerCase().replace(/\s+/g, ' ');
      var dirMap = {
        'to top': 0, 'to right': 90, 'to bottom': 180, 'to left': 270,
        'to top right': 45, 'to right top': 45, 'to bottom right': 135, 'to right bottom': 135,
        'to bottom left': 225, 'to left bottom': 225, 'to top left': 315, 'to left top': 315
      };
      if (dirMap[dir] !== undefined) {
        angle = dirMap[dir];
        parts.shift();
      }
    }
    var stops = [];
    parts.forEach(function (part) {
      var text = part.trim();
      if (!text) return;
      var pos = null;
      var posMatch = text.match(/(^|\s)(-?\d+(?:\.\d+)?)%\s*$/);
      if (posMatch) {
        pos = parseFloat(posMatch[2]);
        text = text.slice(0, posMatch.index).trim();
      }
      var hex = parseColorCss(text);
      if (!hex) return;
      stops.push({ color: hex, pos: pos });
    });
    if (stops.length < MIN_GRADIENT_STOPS) return null;
    stops = stops.slice(0, MAX_GRADIENT_STOPS);
    stops.forEach(function (stop, index) {
      if (stop.pos === null || stop.pos === undefined) {
        stop.pos = (index / Math.max(1, stops.length - 1)) * 100;
      }
      stop.pos = round1(clamp(stop.pos, 0, 100));
    });
    return { angle: normalizeAngle(angle), stops: stops };
  }

  function parseAmbientCss(cssString) {
    if (typeof cssString !== 'string' || !/radial-gradient/i.test(cssString)) return null;
    var open = cssString.indexOf('(');
    var close = cssString.lastIndexOf(')');
    if (open < 0 || close <= open) return null;
    var inner = cssString.slice(open + 1, close);
    var found = inner.match(/rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}/g) || [];
    if (!found.length) return null;
    var color = parseColorCss(found[0]);
    if (!color) return null;
    var secondary = found.length > 1 ? (parseColorCss(found[1]) || color) : color;
    var intensity = 60;
    var rgba = found[0].match(/rgba?\(([^)]*)\)/i);
    if (rgba) {
      var parts = rgba[1].split(/[,\s/]+/).filter(Boolean);
      if (parts.length >= 4) {
        var alpha = parseFloat(parts[3]);
        if (isFinite(alpha)) intensity = clamp(Math.round(alpha * 130), 5, 100);
      }
    }
    return { preset: 'custom', color: color, secondary: secondary, intensity: intensity };
  }

  function makeGradientFromHex(hex) {
    var hsb = hexToHsb(hex);
    var second;
    if (hsb.s < 8) {
      second = mixHex(hex, brightnessOf(hex) > 150 ? '#000000' : '#ffffff', 0.35);
    } else {
      second = hsbToHex((hsb.h + 38) % 360, clamp(hsb.s + 18, 35, 92), clamp(hsb.b + 6, 42, 94));
    }
    return { angle: 135, stops: [{ color: hex, pos: 0 }, { color: second, pos: 100 }] };
  }

  function makeAmbientFromHex(hex) {
    var hsb = hexToHsb(hex);
    return {
      preset: 'custom',
      color: hex,
      secondary: hsbToHex((hsb.h + 30) % 360, clamp(hsb.s + 10, 30, 95), clamp(hsb.b + 10, 45, 95)),
      intensity: 62
    };
  }

  function ambientValue() {
    var ambient = state.ambient || makeAmbientFromHex(hsbToHex(state.hsb));
    var color = parseColorCss(ambient.color) || '#ffb86b';
    var secondary = parseColorCss(ambient.secondary) || color;
    var intensity = clamp(ambient.intensity, 1, 100);
    var t = intensity / 100;
    var rgbA = hexToRgb(color) || { r: 255, g: 184, b: 107 };
    var rgbB = hexToRgb(secondary) || rgbA;
    var alpha1 = +(0.16 + 0.62 * t).toFixed(2);
    var alpha2 = +(0.10 + 0.42 * t).toFixed(2);
    var mid = Math.round(42 + 10 * t);
    var edge = Math.round(74 + 6 * t);
    var glow = 'rgba(' + rgbA.r + ', ' + rgbA.g + ', ' + rgbA.b + ', ' + alpha1.toFixed(2) + ')';
    var css =
      'radial-gradient(ellipse at center, ' + glow + ' 0%, ' +
      'rgba(' + rgbB.r + ', ' + rgbB.g + ', ' + rgbB.b + ', ' + alpha2.toFixed(2) + ') ' + mid + '%, ' +
      'rgba(' + rgbA.r + ', ' + rgbA.g + ', ' + rgbA.b + ', 0) ' + edge + '%)';
    var spread = Math.round(4 + 26 * t);
    var shadow = '0 0 ' + spread + 'px ' + glow + ', 0 0 ' + spread * 2 + 'px ' + glow;
    return {
      preset: ambient.preset || 'custom',
      color: color,
      secondary: secondary,
      intensity: intensity,
      css: css,
      shadow: shadow,
      glow: glow
    };
  }

  /* ------------------------------------------------------------------ *
   * 四、模块状态
   * ------------------------------------------------------------------ */

  var state = {
    built: false,
    open: false,
    tab: 'standard',
    hsb: { h: 170, s: 70, b: 85 },
    gradient: null,
    ambient: null,
    opts: null,
    lastFocus: null,
    previousOverflow: '',
    wheel: { ringCanvas: null, ringSize: 0, ringDpr: 0, geom: null, raf: 0, dragMode: null },
    matrixDrag: false
  };

  var refs = null;

  /* ------------------------------------------------------------------ *
   * 五、DOM 骨架
   * ------------------------------------------------------------------ */

  var SKELETON = [
    '<div class="scs-modal" role="dialog" aria-modal="true" aria-labelledby="scs-title" tabindex="-1">',
    '  <header class="scs-head">',
    '    <h2 class="scs-title" id="scs-title">颜色选择器</h2>',
    '    <button type="button" class="scs-close" data-act="cancel" aria-label="关闭（Esc）">×</button>',
    '  </header>',
    '  <div class="scs-tabs" role="tablist" aria-label="颜色选择方式"></div>',
    '  <div class="scs-body">',
    '    <section class="scs-panel" id="scs-panel-standard" role="tabpanel" aria-labelledby="scs-tab-standard" data-panel="standard" hidden>',
    '      <p class="scs-note">点选色块即时预览；点「应用」才会写回字符样式。</p>',
    '      <div class="scs-swatches" id="scs-swatches" role="group" aria-label="标准色板"></div>',
    '      <div class="scs-inputs">',
    '        <label class="scs-field scs-field-grow"><span>HEX</span><input type="text" id="scs-std-hex" class="scs-input" maxlength="7" autocomplete="off" spellcheck="false" aria-label="标准色 HEX 值"></label>',
    '      </div>',
    '    </section>',
    '    <section class="scs-panel" id="scs-panel-gradient" role="tabpanel" aria-labelledby="scs-tab-gradient" data-panel="gradient" hidden>',
    '      <p class="scs-note">拖动色标调整位置；点击渐变条空白处新增色标。输出 linear-gradient(...)。</p>',
    '      <div class="scs-grad-bar" id="scs-grad-bar" role="group" aria-label="渐变色标轨，点击添加色标"></div>',
    '      <div class="scs-range-row"><label class="scs-range-label" for="scs-grad-angle">角度</label>',
    '        <input class="scs-range scs-range-plain" id="scs-grad-angle" type="range" min="0" max="360" step="1" value="135" aria-label="渐变角度">',
    '        <input type="number" id="scs-grad-angle-num" class="scs-num" min="0" max="360" step="1" value="135" aria-label="渐变角度数值"><span class="scs-unit">°</span>',
    '      </div>',
    '      <div class="scs-btn-row" id="scs-grad-dirs" role="group" aria-label="渐变方向快捷按钮">',
    '        <button type="button" class="scs-btn scs-btn-sm" data-angle="0">↑ 向上</button>',
    '        <button type="button" class="scs-btn scs-btn-sm" data-angle="90">→ 向右</button>',
    '        <button type="button" class="scs-btn scs-btn-sm" data-angle="180">↓ 向下</button>',
    '        <button type="button" class="scs-btn scs-btn-sm" data-angle="270">← 向左</button>',
    '      </div>',
    '      <div class="scs-stops" id="scs-grad-stops" aria-label="色标列表"></div>',
    '      <div class="scs-btn-row scs-btn-row-between">',
    '        <button type="button" class="scs-btn scs-btn-sm" id="scs-grad-add">＋ 添加色标</button>',
    '        <select id="scs-grad-preset" class="scs-select" aria-label="渐变预设"><option value="">渐变预设…</option></select>',
    '      </div>',
    '    </section>',
    '    <section class="scs-panel" id="scs-panel-matrix" role="tabpanel" aria-labelledby="scs-tab-matrix" data-panel="matrix" hidden>',
    '      <p class="scs-note">在色块内拖动：横向调饱和度、纵向调明度；也可直接输入数值，双向同步。</p>',
    '      <div class="scs-matrix" id="scs-matrix" tabindex="0" role="application" aria-label="饱和度与明度选区，可用方向键调整">',
    '        <span class="scs-matrix-cursor" id="scs-matrix-cursor" aria-hidden="true"></span>',
    '      </div>',
    '      <div class="scs-range-row"><label class="scs-range-label" for="scs-hue-range">色相</label>',
    '        <input class="scs-range scs-range-hue" id="scs-hue-range" type="range" min="0" max="360" step="1" value="0" aria-label="色相">',
    '      </div>',
    '      <div class="scs-input-group">',
    '        <span class="scs-subhead">HSB</span>',
    '        <div class="scs-inputs">',
    '          <label class="scs-field"><span>H</span><input type="number" id="scs-m-h" class="scs-input" min="0" max="360" step="1" aria-label="色相 H"></label>',
    '          <label class="scs-field"><span>S</span><input type="number" id="scs-m-s" class="scs-input" min="0" max="100" step="1" aria-label="饱和度 S"></label>',
    '          <label class="scs-field"><span>B</span><input type="number" id="scs-m-b" class="scs-input" min="0" max="100" step="1" aria-label="明度 B"></label>',
    '        </div>',
    '      </div>',
    '      <div class="scs-input-group">',
    '        <span class="scs-subhead">RGB</span>',
    '        <div class="scs-inputs">',
    '          <label class="scs-field"><span>R</span><input type="number" id="scs-m-r" class="scs-input" min="0" max="255" step="1" aria-label="红色 R"></label>',
    '          <label class="scs-field"><span>G</span><input type="number" id="scs-m-g" class="scs-input" min="0" max="255" step="1" aria-label="绿色 G"></label>',
    '          <label class="scs-field"><span>B</span><input type="number" id="scs-m-bl" class="scs-input" min="0" max="255" step="1" aria-label="蓝色 B"></label>',
    '        </div>',
    '      </div>',
    '      <div class="scs-inputs">',
    '        <label class="scs-field scs-field-grow"><span>HEX</span><input type="text" id="scs-m-hex" class="scs-input" maxlength="7" autocomplete="off" spellcheck="false" aria-label="十六进制颜色"></label>',
    '      </div>',
    '    </section>',
    '    <section class="scs-panel" id="scs-panel-wheel" role="tabpanel" aria-labelledby="scs-tab-wheel" data-panel="wheel" hidden>',
    '      <div class="scs-wheel-wrap"><canvas id="scs-wheel" class="scs-wheel" width="240" height="240" tabindex="0" role="application" aria-label="色轮与 HSB 三角形选区，可用方向键调整"></canvas></div>',
    '      <p class="scs-hsb-readout" id="scs-hsb-readout">H 0° · S 0% · B 0%</p>',
    '      <div class="scs-inputs">',
    '        <label class="scs-field"><span>H</span><input type="number" id="scs-w-h" class="scs-input" min="0" max="360" step="1" aria-label="色相 H"></label>',
    '        <label class="scs-field"><span>S</span><input type="number" id="scs-w-s" class="scs-input" min="0" max="100" step="1" aria-label="饱和度 S"></label>',
    '        <label class="scs-field"><span>B</span><input type="number" id="scs-w-b" class="scs-input" min="0" max="100" step="1" aria-label="明度 B"></label>',
    '        <label class="scs-field scs-field-grow"><span>HEX</span><input type="text" id="scs-w-hex" class="scs-input" maxlength="7" autocomplete="off" spellcheck="false" aria-label="十六进制颜色"></label>',
    '      </div>',
    '      <p class="scs-note">拖动色环选色相，在三角形内拖动选饱和度与明度。方向键 ← → 调色相，↑ ↓ 调明度，Shift + ↑ ↓ 调饱和度。</p>',
    '    </section>',
    '    <section class="scs-panel" id="scs-panel-ambient" role="tabpanel" aria-labelledby="scs-tab-ambient" data-panel="ambient" hidden>',
    '      <p class="scs-note">用于文字发光或背景光晕；输出包含 radial-gradient 与 text-shadow。</p>',
    '      <div class="scs-presets" id="scs-amb-presets" role="group" aria-label="氛围光预设"></div>',
    '      <div class="scs-inputs">',
    '        <label class="scs-field"><span>主色</span><input type="color" id="scs-amb-color" class="scs-color" value="#ffb86b" aria-label="氛围光主色"></label>',
    '        <label class="scs-field scs-field-grow"><span>HEX</span><input type="text" id="scs-amb-hex" class="scs-input" maxlength="7" autocomplete="off" spellcheck="false" aria-label="氛围光 HEX"></label>',
    '      </div>',
    '      <div class="scs-range-row"><label class="scs-range-label" for="scs-amb-intensity">强度</label>',
    '        <input class="scs-range scs-range-plain" id="scs-amb-intensity" type="range" min="1" max="100" step="1" value="62" aria-label="氛围光强度">',
    '        <output id="scs-amb-intensity-num" class="scs-unit">62%</output>',
    '      </div>',
    '      <div class="scs-amb-preview" id="scs-amb-preview"><span>Aa 光晕预览</span></div>',
    '      <div class="scs-out"><code id="scs-amb-out"></code></div>',
    '    </section>',
    '    <section class="scs-panel" id="scs-panel-eyedropper" role="tabpanel" aria-labelledby="scs-tab-eyedropper" data-panel="eyedropper" hidden>',
    '      <p class="scs-note" id="scs-ed-note">使用浏览器的屏幕取色能力，从任意位置吸色。</p>',
    '      <button type="button" class="scs-btn scs-btn-primary scs-wide" id="scs-ed-btn">启动屏幕取色器</button>',
    '      <div class="scs-fallback" id="scs-ed-fallback" hidden>',
    '        <label class="scs-field"><span>系统取色器（回退）</span><input type="color" id="scs-ed-native" class="scs-color" value="#4fd1b0" aria-label="系统取色器"></label>',
    '      </div>',
    '      <p class="scs-status" id="scs-ed-status" role="status" aria-live="polite"></p>',
    '      <p class="scs-note">EyeDropper 需要 Chrome / Edge 95+ 且页面处于 HTTPS 安全上下文；不可用时会明确提示并回退到系统取色器，不会假装成功。</p>',
    '    </section>',
    '  </div>',
    '  <footer class="scs-foot">',
    '    <div class="scs-live">',
    '      <span class="scs-live-chip" id="scs-live-chip" aria-hidden="true"></span>',
    '      <div class="scs-live-info">',
    '        <div class="scs-live-sample" id="scs-live-sample">Aa 字符样式预览</div>',
    '        <code class="scs-live-css" id="scs-live-css"></code>',
    '      </div>',
    '    </div>',
    '    <div class="scs-foot-bar">',
    '      <span class="scs-mode" id="scs-mode">纯色</span>',
    '      <button type="button" class="scs-btn" data-act="cancel">取消</button>',
    '      <button type="button" class="scs-btn scs-btn-primary" data-act="apply">应用</button>',
    '    </div>',
    '  </footer>',
    '</div>'
  ].join('\n');

  function build() {
    if (state.built || !document.body) return;
    var layer = document.createElement('div');
    layer.className = 'scs-layer';
    layer.hidden = true;
    layer.style.zIndex = String(LAYER_Z_INDEX);
    layer.setAttribute('data-studio-color-studio', VERSION);
    layer.innerHTML = SKELETON;
    document.body.appendChild(layer);

    refs = {
      layer: layer,
      modal: layer.querySelector('.scs-modal'),
      title: layer.querySelector('#scs-title'),
      tabsWrap: layer.querySelector('.scs-tabs'),
      tabs: [],
      panels: {},
      body: layer.querySelector('.scs-body'),
      closeBtn: layer.querySelector('.scs-close'),
      applyBtn: layer.querySelector('[data-act="apply"]'),
      cancelBtn: layer.querySelector('[data-act="cancel"]'),
      liveChip: layer.querySelector('#scs-live-chip'),
      liveSample: layer.querySelector('#scs-live-sample'),
      liveCss: layer.querySelector('#scs-live-css'),
      mode: layer.querySelector('#scs-mode'),
      standard: {
        hex: layer.querySelector('#scs-std-hex'),
        swatches: layer.querySelector('#scs-swatches')
      },
      matrix: {
        box: layer.querySelector('#scs-matrix'),
        cursor: layer.querySelector('#scs-matrix-cursor'),
        hue: layer.querySelector('#scs-hue-range'),
        h: layer.querySelector('#scs-m-h'),
        s: layer.querySelector('#scs-m-s'),
        b: layer.querySelector('#scs-m-b'),
        r: layer.querySelector('#scs-m-r'),
        g: layer.querySelector('#scs-m-g'),
        bl: layer.querySelector('#scs-m-bl'),
        hex: layer.querySelector('#scs-m-hex')
      },
      wheel: {
        canvas: layer.querySelector('#scs-wheel'),
        readout: layer.querySelector('#scs-hsb-readout'),
        h: layer.querySelector('#scs-w-h'),
        s: layer.querySelector('#scs-w-s'),
        b: layer.querySelector('#scs-w-b'),
        hex: layer.querySelector('#scs-w-hex')
      },
      gradient: {
        bar: layer.querySelector('#scs-grad-bar'),
        angle: layer.querySelector('#scs-grad-angle'),
        angleNum: layer.querySelector('#scs-grad-angle-num'),
        dirs: layer.querySelector('#scs-grad-dirs'),
        stopsWrap: layer.querySelector('#scs-grad-stops'),
        addBtn: layer.querySelector('#scs-grad-add'),
        preset: layer.querySelector('#scs-grad-preset')
      },
      ambient: {
        presets: layer.querySelector('#scs-amb-presets'),
        color: layer.querySelector('#scs-amb-color'),
        hex: layer.querySelector('#scs-amb-hex'),
        intensity: layer.querySelector('#scs-amb-intensity'),
        intensityNum: layer.querySelector('#scs-amb-intensity-num'),
        preview: layer.querySelector('#scs-amb-preview'),
        out: layer.querySelector('#scs-amb-out')
      },
      eyedropper: {
        note: layer.querySelector('#scs-ed-note'),
        btn: layer.querySelector('#scs-ed-btn'),
        fallback: layer.querySelector('#scs-ed-fallback'),
        native: layer.querySelector('#scs-ed-native'),
        status: layer.querySelector('#scs-ed-status')
      }
    };

    TABS.forEach(function (tab, index) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'scs-tab';
      btn.id = 'scs-tab-' + tab.id;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-controls', 'scs-panel-' + tab.id);
      btn.setAttribute('aria-selected', index === 0 ? 'true' : 'false');
      btn.tabIndex = index === 0 ? 0 : -1;
      btn.setAttribute('data-tab', tab.id);
      btn.textContent = tab.label;
      btn.addEventListener('click', function () {
        setTab(tab.id, true);
      });
      refs.tabsWrap.appendChild(btn);
      refs.tabs.push(btn);
    });

    TABS.forEach(function (tab) {
      refs.panels[tab.id] = layer.querySelector('#scs-panel-' + tab.id);
    });

    buildSwatches();
    buildAmbientPresets();
    buildGradientPresetOptions();
    bindStaticEvents();
    state.built = true;
  }

  function buildSwatches() {
    var wrap = refs.standard.swatches;
    STANDARD_COLORS.forEach(function (hex) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'scs-swatch';
      btn.setAttribute('data-color', hex);
      btn.setAttribute('aria-label', '颜色 ' + hex);
      btn.setAttribute('aria-pressed', 'false');
      btn.title = hex;
      btn.style.backgroundColor = hex;
      btn.addEventListener('click', function () {
        setSolidFromHex(hex);
      });
      wrap.appendChild(btn);
    });
  }

  function buildGradientPresetOptions() {
    var select = refs.gradient.preset;
    GRADIENT_PRESETS.forEach(function (preset) {
      var option = document.createElement('option');
      option.value = preset.id;
      option.textContent = preset.label;
      select.appendChild(option);
    });
  }

  function buildAmbientPresets() {
    var wrap = refs.ambient.presets;
    AMBIENT_PRESETS.forEach(function (preset) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'scs-preset';
      btn.setAttribute('data-preset', preset.id);
      var dot = document.createElement('span');
      dot.className = 'scs-preset-dot';
      dot.style.background = 'linear-gradient(135deg, ' + preset.color + ', ' + preset.secondary + ')';
      var label = document.createElement('span');
      label.textContent = preset.label;
      btn.appendChild(dot);
      btn.appendChild(label);
      btn.addEventListener('click', function () {
        state.ambient = {
          preset: preset.id,
          color: preset.color,
          secondary: preset.secondary,
          intensity: preset.intensity
        };
        syncAmbientUI();
      });
      wrap.appendChild(btn);
    });
  }

  /* ------------------------------------------------------------------ *
   * 六、初始值归一化
   * ------------------------------------------------------------------ */

  function normalizeGradientInput(gradient) {
    if (!gradient || !Array.isArray(gradient.stops)) return null;
    var stops = [];
    gradient.stops.forEach(function (stop) {
      if (!stop) return;
      var color = parseColorCss(stop.color);
      if (!color) return;
      stops.push({ color: color, pos: round1(clamp(num(stop.pos, 0), 0, 100)) });
    });
    if (stops.length < MIN_GRADIENT_STOPS) return null;
    return { angle: normalizeAngle(gradient.angle), stops: stops.slice(0, MAX_GRADIENT_STOPS) };
  }

  function normalizeAmbientInput(ambient) {
    if (!ambient || typeof ambient !== 'object') return null;
    var color = parseColorCss(ambient.color) || parseColorCss(ambient.css);
    if (!color) return null;
    var secondary = parseColorCss(ambient.secondary) || hueShiftHex(color, 28);
    return {
      preset: typeof ambient.preset === 'string' && ambient.preset ? ambient.preset : 'custom',
      color: color,
      secondary: secondary,
      intensity: clamp(num(ambient.intensity, 60), 1, 100)
    };
  }

  function normalizeInitialValue(value, kind, accentHex) {
    var result = {
      hsb: hexToHsb(accentHex),
      gradient: null,
      ambient: null,
      tab: 'standard'
    };

    var defaultTab = 'standard';
    if (kind === 'gradient') defaultTab = 'gradient';
    else if (kind === 'ambient') defaultTab = 'ambient';

    if (value && typeof value === 'object') {
      var hasExplicitHsb = !!(value.hsb && isFinite(num(value.hsb.h, NaN)));
      var colorFromValue = null;
      if (hasExplicitHsb) {
        result.hsb = normalizeHsb(value.hsb);
      } else {
        colorFromValue = parseColorCss(value.color) || parseColorCss(value.css);
        if (colorFromValue) result.hsb = hexToHsb(colorFromValue);
      }

      var cssString = typeof value.css === 'string' ? value.css.trim() : '';
      var gradient = normalizeGradientInput(value.gradient);
      var gradientFromCss = false;
      if (!gradient && cssString) {
        gradient = parseGradient(cssString);
        gradientFromCss = !!gradient;
      }
      var ambient = normalizeAmbientInput(value.ambient);
      var ambientFromCss = false;
      if (!ambient && cssString) {
        ambient = parseAmbientCss(cssString);
        ambientFromCss = !!ambient;
      }

      if (gradient) {
        result.gradient = gradient;
        if (!hasExplicitHsb && !colorFromValue) result.hsb = hexToHsb(gradient.stops[0].color);
      }
      if (ambient) {
        result.ambient = ambient;
        if (!hasExplicitHsb && !colorFromValue) result.hsb = hexToHsb(ambient.color);
      }

      if (value.mode === 'gradient' && gradient) result.tab = 'gradient';
      else if (value.mode === 'ambient' && ambient) result.tab = 'ambient';
      else if (value.mode === 'solid' || value.mode === 'color') result.tab = 'standard';
      else if (gradientFromCss) result.tab = 'gradient';
      else if (ambientFromCss) result.tab = 'ambient';
      else if (gradient && kind === 'gradient') result.tab = 'gradient';
      else if (ambient && kind === 'ambient') result.tab = 'ambient';
      else result.tab = defaultTab;
      return result;
    }

    if (typeof value === 'string' && value.trim()) {
      var str = value.trim();
      if (/^linear-gradient/i.test(str)) {
        var parsedGradient = parseGradient(str);
        if (parsedGradient) {
          result.gradient = parsedGradient;
          result.hsb = hexToHsb(parsedGradient.stops[0].color);
          result.tab = 'gradient';
          return result;
        }
      }
      if (/radial-gradient/i.test(str)) {
        var parsedAmbient = parseAmbientCss(str);
        if (parsedAmbient) {
          result.ambient = parsedAmbient;
          result.hsb = hexToHsb(parsedAmbient.color);
          result.tab = 'ambient';
          return result;
        }
      }
      var color = parseColorCss(str);
      if (color) result.hsb = hexToHsb(color);
    }

    result.tab = defaultTab;
    return result;
  }

  /* ------------------------------------------------------------------ *
   * 七、输出
   * ------------------------------------------------------------------ */

  function ensureGradient() {
    if (!state.gradient) state.gradient = makeGradientFromHex(hsbToHex(state.hsb));
    return state.gradient;
  }

  function ensureAmbient() {
    if (!state.ambient) state.ambient = makeAmbientFromHex(hsbToHex(state.hsb));
    return state.ambient;
  }

  function currentValue() {
    var mode;
    var css;
    var colorHex;
    var ambient = null;
    var gradient = null;

    if (state.tab === 'gradient') {
      mode = 'gradient';
      gradient = cloneGradient(ensureGradient());
      css = gradientCss(gradient);
      colorHex = gradient.stops[0].color;
    } else if (state.tab === 'ambient') {
      mode = 'ambient';
      ambient = ambientValue();
      css = ambient.css;
      colorHex = ambient.color;
    } else {
      mode = 'solid';
      colorHex = hsbToHex(state.hsb);
      css = colorHex;
    }

    var rgb = hexToRgb(colorHex) || { r: 0, g: 0, b: 0 };
    var hsb = mode === 'solid' ? normalizeHsb(state.hsb) : hexToHsb(colorHex);
    var out = {
      css: css,
      color: colorHex,
      mode: mode,
      gradient: gradient,
      ambient: ambient,
      hsb: { h: Math.round(hsb.h), s: Math.round(hsb.s), b: Math.round(hsb.b) },
      rgb: rgb
    };
    if (mode === 'ambient' && ambient) {
      out.shadow = ambient.shadow;
      out.glow = ambient.glow;
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   * 八、控件同步
   * ------------------------------------------------------------------ */

  function setSolidFromHex(hex) {
    var rgb = hexToRgb(hex);
    if (!rgb) return;
    state.hsb = normalizeHsb(rgbToHsb(rgb.r, rgb.g, rgb.b));
    syncSolidUI();
    refreshPreview();
  }

  function setSolidHsb(h, s, b) {
    state.hsb = normalizeHsb({ h: h, s: s, b: b });
    syncSolidUI();
    refreshPreview();
  }

  function syncSolidUI() {
    var hsb = state.hsb;
    var h = Math.round(hsb.h);
    var s = Math.round(hsb.s);
    var b = Math.round(hsb.b);
    var hex = hsbToHex(state.hsb);
    var rgb = hexToRgb(hex) || { r: 0, g: 0, b: 0 };

    setInputValue(refs.standard.hex, hex);
    setInputValue(refs.matrix.h, h);
    setInputValue(refs.matrix.s, s);
    setInputValue(refs.matrix.b, b);
    setInputValue(refs.matrix.r, rgb.r);
    setInputValue(refs.matrix.g, rgb.g);
    setInputValue(refs.matrix.bl, rgb.b);
    setInputValue(refs.matrix.hex, hex);
    setInputValue(refs.wheel.h, h);
    setInputValue(refs.wheel.s, s);
    setInputValue(refs.wheel.b, b);
    setInputValue(refs.wheel.hex, hex);

    if (refs.matrix.hue) refs.matrix.hue.value = String(Math.round(hsb.h));
    if (refs.matrix.box) {
      refs.matrix.box.style.background =
        'linear-gradient(to top, #000000, rgba(0, 0, 0, 0)), ' +
        'linear-gradient(to right, #ffffff, hsl(' + Math.round(hsb.h) + ', 100%, 50%))';
    }
    if (refs.matrix.cursor) {
      refs.matrix.cursor.style.left = clamp(hsb.s, 0, 100) + '%';
      refs.matrix.cursor.style.top = (100 - clamp(hsb.b, 0, 100)) + '%';
    }
    setText(refs.wheel.readout, 'H ' + h + '° · S ' + s + '% · B ' + b + '%');

    var swatches = refs.standard.swatches.querySelectorAll('.scs-swatch');
    for (var i = 0; i < swatches.length; i++) {
      var isActive = String(swatches[i].getAttribute('data-color')).toLowerCase() === hex.toLowerCase();
      swatches[i].classList.toggle('is-active', isActive);
      swatches[i].setAttribute('aria-pressed', isActive ? 'true' : 'false');
    }

    if (state.open && state.tab === 'wheel') scheduleDrawWheel();
  }

  function applyGradientBarBackground() {
    if (!refs.gradient.bar || !state.gradient) return;
    var stops = state.gradient.stops.map(function (stop) {
      return stop.color + ' ' + fmtPos(stop.pos) + '%';
    });
    refs.gradient.bar.style.background = 'linear-gradient(to right, ' + stops.join(', ') + ')';
  }

  function renderGradientHandles() {
    var bar = refs.gradient.bar;
    if (!bar || !state.gradient) return;
    Array.prototype.slice.call(bar.querySelectorAll('.scs-stop-handle')).forEach(function (node) {
      node.parentNode.removeChild(node);
    });
    state.gradient.stops.forEach(function (stop, index) {
      var handle = document.createElement('button');
      handle.type = 'button';
      handle.className = 'scs-stop-handle';
      handle.setAttribute('data-index', String(index));
      handle.style.left = clamp(stop.pos, 0, 100) + '%';
      handle.style.backgroundColor = stop.color;
      handle.setAttribute('aria-label', '色标 ' + (index + 1) + '，位置 ' + fmtPos(stop.pos) + '%，颜色 ' + stop.color);
      handle.title = '色标 ' + (index + 1) + '：' + stop.color + ' @ ' + fmtPos(stop.pos) + '%';
      handle.addEventListener('pointerdown', onHandlePointerDown);
      handle.addEventListener('keydown', onHandleKeyDown);
      bar.appendChild(handle);
    });
  }

  function updateGradientHandle(index) {
    if (!state.gradient || !state.gradient.stops[index]) return;
    var handle = refs.gradient.bar.querySelector('.scs-stop-handle[data-index="' + index + '"]');
    var stop = state.gradient.stops[index];
    if (handle) {
      handle.style.left = clamp(stop.pos, 0, 100) + '%';
      handle.style.backgroundColor = stop.color;
      handle.setAttribute('aria-label', '色标 ' + (index + 1) + '，位置 ' + fmtPos(stop.pos) + '%，颜色 ' + stop.color);
      handle.title = '色标 ' + (index + 1) + '：' + stop.color + ' @ ' + fmtPos(stop.pos) + '%';
    }
    var row = refs.gradient.stopsWrap.querySelector('.scs-stop[data-index="' + index + '"]');
    if (row) {
      var colorInput = row.querySelector('.scs-stop-color');
      var hexInput = row.querySelector('.scs-stop-hex');
      var rangeInput = row.querySelector('.scs-stop-range');
      var numInput = row.querySelector('.scs-stop-num');
      setInputValue(colorInput, stop.color);
      setInputValue(hexInput, stop.color);
      if (rangeInput && document.activeElement !== rangeInput) rangeInput.value = String(Math.round(stop.pos));
      setInputValue(numInput, fmtPos(stop.pos));
      var idx = row.querySelector('.scs-stop-idx');
      if (idx) idx.textContent = String(index + 1);
      var del = row.querySelector('.scs-stop-del');
      if (del) del.disabled = state.gradient.stops.length <= MIN_GRADIENT_STOPS;
    }
  }

  function updateGradientVisuals() {
    applyGradientBarBackground();
    if (!state.gradient) return;
    state.gradient.stops.forEach(function (stop, index) {
      updateGradientHandle(index);
    });
    refreshPreview();
  }

  function renderGradientStops() {
    var wrap = refs.gradient.stopsWrap;
    if (!wrap || !state.gradient) return;
    wrap.textContent = '';
    state.gradient.stops.forEach(function (stop, index) {
      var row = document.createElement('div');
      row.className = 'scs-stop';
      row.setAttribute('data-index', String(index));

      var idx = document.createElement('span');
      idx.className = 'scs-stop-idx';
      idx.textContent = String(index + 1);
      idx.setAttribute('aria-hidden', 'true');

      var colorInput = document.createElement('input');
      colorInput.type = 'color';
      colorInput.className = 'scs-stop-color scs-color';
      colorInput.value = stop.color;
      colorInput.setAttribute('aria-label', '色标 ' + (index + 1) + ' 颜色');

      var hexInput = document.createElement('input');
      hexInput.type = 'text';
      hexInput.className = 'scs-stop-hex scs-input';
      hexInput.maxLength = 7;
      hexInput.autocomplete = 'off';
      hexInput.spellcheck = false;
      hexInput.value = stop.color;
      hexInput.setAttribute('aria-label', '色标 ' + (index + 1) + ' HEX');

      var rangeInput = document.createElement('input');
      rangeInput.type = 'range';
      rangeInput.className = 'scs-stop-range scs-range scs-range-plain';
      rangeInput.min = '0';
      rangeInput.max = '100';
      rangeInput.step = '1';
      rangeInput.value = String(Math.round(stop.pos));
      rangeInput.setAttribute('aria-label', '色标 ' + (index + 1) + ' 位置');

      var numInput = document.createElement('input');
      numInput.type = 'number';
      numInput.className = 'scs-stop-num scs-num';
      numInput.min = '0';
      numInput.max = '100';
      numInput.step = '1';
      numInput.value = fmtPos(stop.pos);
      numInput.setAttribute('aria-label', '色标 ' + (index + 1) + ' 位置百分比');

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'scs-stop-del';
      delBtn.textContent = '×';
      delBtn.disabled = state.gradient.stops.length <= MIN_GRADIENT_STOPS;
      delBtn.setAttribute('aria-label', '删除色标 ' + (index + 1));
      delBtn.addEventListener('click', function () {
        if (!state.gradient || state.gradient.stops.length <= MIN_GRADIENT_STOPS) return;
        state.gradient.stops.splice(index, 1);
        syncGradientUI(true);
      });

      colorInput.addEventListener('input', function () {
        var hex = parseColorCss(this.value);
        if (!hex) return;
        state.gradient.stops[index].color = hex;
        updateGradientVisuals();
      });
      hexInput.addEventListener('input', function () {
        var hex = parseColorCss(this.value);
        this.setAttribute('aria-invalid', hex || !this.value ? 'false' : 'true');
        if (!hex) return;
        state.gradient.stops[index].color = hex;
        updateGradientVisuals();
      });
      hexInput.addEventListener('blur', function () {
        this.setAttribute('aria-invalid', 'false');
        if (state.gradient && state.gradient.stops[index]) this.value = state.gradient.stops[index].color;
      });
      rangeInput.addEventListener('input', function () {
        setGradientStopPos(index, parseFloat(this.value));
      });
      numInput.addEventListener('input', function () {
        if (this.value === '') return;
        setGradientStopPos(index, parseFloat(this.value));
      });
      numInput.addEventListener('blur', function () {
        if (state.gradient && state.gradient.stops[index]) {
          this.value = fmtPos(state.gradient.stops[index].pos);
        }
      });

      row.appendChild(idx);
      row.appendChild(colorInput);
      row.appendChild(hexInput);
      row.appendChild(rangeInput);
      row.appendChild(numInput);
      row.appendChild(delBtn);
      wrap.appendChild(row);
    });
  }

  function setGradientStopPos(index, pos) {
    if (!state.gradient || !state.gradient.stops[index]) return;
    state.gradient.stops[index].pos = round1(clamp(pos, 0, 100));
    updateGradientVisuals();
  }

  function interpolateStopColor(pos) {
    if (!state.gradient || !state.gradient.stops.length) return hsbToHex(state.hsb);
    var sorted = state.gradient.stops.slice().sort(function (a, b) {
      return a.pos - b.pos;
    });
    if (pos <= sorted[0].pos) return sorted[0].color;
    var last = sorted[sorted.length - 1];
    if (pos >= last.pos) return last.color;
    for (var i = 0; i < sorted.length - 1; i++) {
      var a = sorted[i];
      var b = sorted[i + 1];
      if (pos >= a.pos && pos <= b.pos) {
        var span = b.pos - a.pos;
        var t = span === 0 ? 0 : (pos - a.pos) / span;
        return mixHex(a.color, b.color, t);
      }
    }
    return last.color;
  }

  function addGradientStop(pos) {
    if (!state.gradient) return;
    if (state.gradient.stops.length >= MAX_GRADIENT_STOPS) {
      setStatusMessage(refs.gradient.addBtn, '最多 ' + MAX_GRADIENT_STOPS + ' 个色标');
      return;
    }
    var clamped = round1(clamp(pos, 0, 100));
    state.gradient.stops.push({ color: interpolateStopColor(clamped), pos: clamped });
    syncGradientUI(true);
  }

  function syncGradientUI(rebuildRows) {
    var gradient = ensureGradient();
    if (rebuildRows) {
      renderGradientHandles();
      renderGradientStops();
    } else {
      state.gradient.stops.forEach(function (stop, index) {
        updateGradientHandle(index);
      });
    }
    applyGradientBarBackground();
    setInputValue(refs.gradient.angle, Math.round(gradient.angle));
    if (refs.gradient.angle) refs.gradient.angle.value = String(Math.round(gradient.angle));
    setInputValue(refs.gradient.angleNum, Math.round(gradient.angle));
    if (refs.gradient.addBtn) {
      refs.gradient.addBtn.disabled = gradient.stops.length >= MAX_GRADIENT_STOPS;
    }
    refreshPreview();
  }

  function setGradientAngle(value) {
    if (!state.gradient) ensureGradient();
    state.gradient.angle = normalizeAngle(value);
    syncGradientUI(false);
  }

  function setAmbientColor(hex) {
    if (!hex) return;
    ensureAmbient();
    state.ambient.preset = 'custom';
    state.ambient.color = hex;
    state.ambient.secondary = hueShiftHex(hex, 28);
    syncAmbientUI();
  }

  function syncAmbientUI() {
    var ambient = ensureAmbient();
    var value = ambientValue();

    var presets = refs.ambient.presets.querySelectorAll('.scs-preset');
    for (var i = 0; i < presets.length; i++) {
      var active = presets[i].getAttribute('data-preset') === ambient.preset;
      presets[i].classList.toggle('is-active', active);
      presets[i].setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    setInputValue(refs.ambient.color, value.color);
    setInputValue(refs.ambient.hex, value.color);
    setInputValue(refs.ambient.intensity, Math.round(value.intensity));
    if (refs.ambient.intensity) refs.ambient.intensity.value = String(Math.round(value.intensity));
    setText(refs.ambient.intensityNum, Math.round(value.intensity) + '%');

    if (refs.ambient.preview) {
      refs.ambient.preview.style.background = value.css;
      var span = refs.ambient.preview.querySelector('span');
      if (span) span.style.textShadow = value.shadow;
    }
    setText(refs.ambient.out, 'text-shadow: ' + value.shadow + ';\nbackground: ' + value.css + ';');
    refreshPreview();
  }

  function refreshPreview() {
    if (!refs) return;
    var value = currentValue();
    setText(refs.liveCss, value.css);
    if (refs.liveCss) refs.liveCss.title = value.css;
    setText(refs.mode, MODE_LABELS[value.mode] || value.mode);

    var chip = refs.liveChip;
    var sample = refs.liveSample;
    if (chip) chip.style.cssText = '';
    if (sample) sample.style.cssText = '';

    if (value.mode === 'gradient') {
      if (chip) chip.style.background = value.css;
      if (sample) {
        sample.style.background = value.css;
        sample.style.color = contrastText(value.color);
      }
    } else if (value.mode === 'ambient') {
      var ambient = value.ambient || ambientValue();
      if (chip) {
        chip.style.background = ambient.color;
        chip.style.boxShadow = ambient.shadow;
      }
      if (sample) {
        sample.style.background = ambient.css;
        sample.style.color = 'var(--text, #e7edf4)';
        sample.style.textShadow = ambient.shadow;
      }
    } else {
      if (chip) chip.style.background = value.color;
      if (sample) sample.style.color = value.color;
    }
  }

  /* ------------------------------------------------------------------ *
   * 九、色轮（canvas 色相环 + HSB 三角形）
   * ------------------------------------------------------------------ */

  function wheelSize() {
    var canvas = refs.wheel.canvas;
    var rect = canvas.getBoundingClientRect();
    var size = Math.round(rect.width || 240);
    if (!size || size < 80) size = 240;
    return { size: size, dpr: Math.min(window.devicePixelRatio || 1, 2) };
  }

  function computeWheelGeometry(size) {
    var cx = size / 2;
    var cy = size / 2;
    var outer = size / 2 - 2;
    var ringW = Math.max(16, Math.round(size * 0.085));
    var inner = Math.max(outer - ringW, size * 0.24);
    var radius = Math.max(24, inner - Math.max(8, size * 0.035));
    return {
      size: size,
      cx: cx,
      cy: cy,
      outer: outer,
      inner: inner,
      ringW: ringW,
      top: { x: cx, y: cy - radius },
      br: { x: cx + 0.8660254 * radius, y: cy + 0.5 * radius },
      bl: { x: cx - 0.8660254 * radius, y: cy + 0.5 * radius }
    };
  }

  function buildWheelRing(size, dpr, geom) {
    var ring = document.createElement('canvas');
    ring.width = Math.max(1, Math.round(size * dpr));
    ring.height = Math.max(1, Math.round(size * dpr));
    var ctx = ring.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var mid = (geom.outer + geom.inner) / 2;
    for (var i = 0; i < 360; i++) {
      var a0 = ((i - 0.65) * Math.PI) / 180 - Math.PI / 2;
      var a1 = ((i + 0.65) * Math.PI) / 180 - Math.PI / 2;
      ctx.beginPath();
      ctx.arc(geom.cx, geom.cy, mid, a0, a1);
      ctx.strokeStyle = 'hsl(' + i + ', 100%, 50%)';
      ctx.lineWidth = geom.ringW + 1;
      ctx.stroke();
    }
    return ring;
  }

  function wheelTrianglePoint(geom, s, b) {
    var bn = clamp(b, 0, 100) / 100;
    var sn = clamp(s, 0, 100) / 100;
    var c = sn * bn;
    var w = bn - c;
    var k = 1 - bn;
    return {
      x: c * geom.br.x + w * geom.top.x + k * geom.bl.x,
      y: c * geom.br.y + w * geom.top.y + k * geom.bl.y
    };
  }

  function drawWheelTriangle(ctx, geom) {
    var hue = Math.round(state.hsb.h);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(geom.top.x, geom.top.y);
    ctx.lineTo(geom.br.x, geom.br.y);
    ctx.lineTo(geom.bl.x, geom.bl.y);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = 'hsl(' + hue + ', 100%, 50%)';
    ctx.fillRect(0, 0, geom.size, geom.size);

    var midBottom = { x: (geom.br.x + geom.bl.x) / 2, y: (geom.br.y + geom.bl.y) / 2 };
    var whiteGradient = ctx.createLinearGradient(geom.top.x, geom.top.y, midBottom.x, midBottom.y);
    whiteGradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
    whiteGradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = whiteGradient;
    ctx.fillRect(0, 0, geom.size, geom.size);

    var midRight = { x: (geom.top.x + geom.br.x) / 2, y: (geom.top.y + geom.br.y) / 2 };
    var blackGradient = ctx.createLinearGradient(geom.bl.x, geom.bl.y, midRight.x, midRight.y);
    blackGradient.addColorStop(0, 'rgba(0, 0, 0, 1)');
    blackGradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = blackGradient;
    ctx.fillRect(0, 0, geom.size, geom.size);
    ctx.restore();

    ctx.beginPath();
    ctx.moveTo(geom.top.x, geom.top.y);
    ctx.lineTo(geom.br.x, geom.br.y);
    ctx.lineTo(geom.bl.x, geom.bl.y);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(128, 128, 128, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function drawWheelMarkers(ctx, geom) {
    var hueAngle = (state.hsb.h * Math.PI) / 180 - Math.PI / 2;
    var mid = (geom.outer + geom.inner) / 2;
    var hx = geom.cx + Math.cos(hueAngle) * mid;
    var hy = geom.cy + Math.sin(hueAngle) * mid;
    var hueRadius = Math.max(4, geom.ringW * 0.3);

    ctx.beginPath();
    ctx.arc(hx, hy, hueRadius, 0, Math.PI * 2);
    ctx.fillStyle = 'hsl(' + Math.round(state.hsb.h) + ', 100%, 50%)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.stroke();

    var point = wheelTrianglePoint(geom, state.hsb.s, state.hsb.b);
    ctx.beginPath();
    ctx.arc(point.x, point.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = hsbToHex(state.hsb);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.stroke();
  }

  function drawWheel() {
    var canvas = refs && refs.wheel && refs.wheel.canvas;
    if (!canvas) return;
    var sizeInfo = wheelSize();
    var size = sizeInfo.size;
    var dpr = sizeInfo.dpr;
    if (canvas.width !== Math.round(size * dpr) || canvas.height !== Math.round(size * dpr)) {
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
    }
    var ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    var geom = computeWheelGeometry(size);
    state.wheel.geom = geom;

    if (!state.wheel.ringCanvas || state.wheel.ringSize !== size || state.wheel.ringDpr !== dpr) {
      state.wheel.ringCanvas = buildWheelRing(size, dpr, geom);
      state.wheel.ringSize = size;
      state.wheel.ringDpr = dpr;
    }
    if (state.wheel.ringCanvas) {
      ctx.drawImage(state.wheel.ringCanvas, 0, 0, size, size);
    }
    drawWheelTriangle(ctx, geom);
    drawWheelMarkers(ctx, geom);
  }

  function scheduleDrawWheel() {
    if (state.wheel.raf) return;
    state.wheel.raf = window.requestAnimationFrame(function () {
      state.wheel.raf = 0;
      drawWheel();
    });
  }

  function wheelGeometryFromEvent(clientX, clientY) {
    var canvas = refs.wheel.canvas;
    var rect = canvas.getBoundingClientRect();
    var size = Math.round(rect.width || 240);
    var geom = computeWheelGeometry(size);
    geom.rect = rect;
    return geom;
  }

  function wheelBarycentric(x, y, geom) {
    var p0 = geom.top;
    var p1 = geom.br;
    var p2 = geom.bl;
    var den = (p1.y - p2.y) * (p0.x - p2.x) + (p2.x - p1.x) * (p0.y - p2.y);
    if (!den) return [1, 0, 0];
    var l0 = ((p1.y - p2.y) * (x - p2.x) + (p2.x - p1.x) * (y - p2.y)) / den;
    var l1 = ((p2.y - p0.y) * (x - p2.x) + (p0.x - p2.x) * (y - p2.y)) / den;
    return [l0, l1, 1 - l0 - l1];
  }

  function wheelPick(clientX, clientY, mode) {
    var geom = wheelGeometryFromEvent(clientX, clientY);
    var x = clientX - geom.rect.left;
    var y = clientY - geom.rect.top;
    var dx = x - geom.cx;
    var dy = y - geom.cy;
    var distance = Math.sqrt(dx * dx + dy * dy);

    if (mode === 'hue' || (!mode && distance >= geom.inner - 6 && distance <= geom.outer + 10)) {
      var degree = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
      setSolidHsb(degree, state.hsb.s, state.hsb.b);
      return 'hue';
    }

    var bar = wheelBarycentric(x, y, geom);
    var inside = bar[0] >= -0.02 && bar[1] >= -0.02 && bar[2] >= -0.02;
    if (mode === 'sb' || (!mode && inside)) {
      var w = Math.max(0, bar[0]);
      var c = Math.max(0, bar[1]);
      var k = Math.max(0, bar[2]);
      var sum = w + c + k;
      if (sum <= 0) {
        w = 1;
        c = 0;
        k = 0;
        sum = 1;
      }
      w /= sum;
      c /= sum;
      var brightness = (c + w) * 100;
      var saturation = c + w > 0 ? (c / (c + w)) * 100 : 0;
      setSolidHsb(state.hsb.h, saturation, brightness);
      return 'sb';
    }
    return null;
  }

  /* ------------------------------------------------------------------ *
   * 十、事件绑定
   * ------------------------------------------------------------------ */

  function bindStaticEvents() {
    bind(refs.layer, 'click', function (event) {
      if (event.target === refs.layer) {
        finish(false);
        return;
      }
      var actionEl = event.target.closest ? event.target.closest('[data-act]') : null;
      if (!actionEl) return;
      var action = actionEl.getAttribute('data-act');
      if (action === 'cancel') {
        event.preventDefault();
        finish(false);
      } else if (action === 'apply') {
        event.preventDefault();
        finish(true);
      }
    });

    bind(refs.tabsWrap, 'keydown', onTabsKeyDown);

    bind(refs.gradient.angle, 'input', function () {
      setGradientAngle(parseFloat(this.value));
    });
    bind(refs.gradient.angleNum, 'input', function () {
      if (this.value === '') return;
      setGradientAngle(parseFloat(this.value));
    });
    bind(refs.gradient.angleNum, 'blur', function () {
      if (state.gradient) this.value = String(Math.round(state.gradient.angle));
    });
    bind(refs.gradient.dirs, 'click', function (event) {
      var btn = event.target.closest ? event.target.closest('[data-angle]') : null;
      if (!btn) return;
      setGradientAngle(parseFloat(btn.getAttribute('data-angle')));
    });
    bind(refs.gradient.addBtn, 'click', function () {
      addGradientStop(50);
    });
    bind(refs.gradient.preset, 'change', function () {
      var preset = findById(GRADIENT_PRESETS, this.value);
      this.value = '';
      if (!preset) return;
      state.gradient = cloneGradient(preset);
      syncGradientUI(true);
    });
    bind(refs.gradient.bar, 'pointerdown', function (event) {
      if (event.target && event.target.closest && event.target.closest('.scs-stop-handle')) return;
      event.preventDefault();
      var rect = refs.gradient.bar.getBoundingClientRect();
      var pos = ((event.clientX - rect.left) / Math.max(1, rect.width)) * 100;
      addGradientStop(pos);
    });

    bind(refs.standard.hex, 'input', function () {
      var hex = parseColorCss(this.value);
      this.setAttribute('aria-invalid', hex || !this.value ? 'false' : 'true');
      if (hex) setSolidFromHex(hex);
    });
    bind(refs.standard.hex, 'blur', function () {
      this.setAttribute('aria-invalid', 'false');
      this.value = hsbToHex(state.hsb);
    });

    bindSolidNumber(refs.matrix.h, function (value) {
      setSolidHsb(value, state.hsb.s, state.hsb.b);
    });
    bindSolidNumber(refs.matrix.s, function (value) {
      setSolidHsb(state.hsb.h, value, state.hsb.b);
    });
    bindSolidNumber(refs.matrix.b, function (value) {
      setSolidHsb(state.hsb.h, state.hsb.s, value);
    });
    bindSolidNumber(refs.matrix.r, function (value) {
      var rgb = hexToRgb(hsbToHex(state.hsb)) || { r: 0, g: 0, b: 0 };
      setSolidFromHex(rgbToHex(value, rgb.g, rgb.b));
    });
    bindSolidNumber(refs.matrix.g, function (value) {
      var rgb = hexToRgb(hsbToHex(state.hsb)) || { r: 0, g: 0, b: 0 };
      setSolidFromHex(rgbToHex(rgb.r, value, rgb.b));
    });
    bindSolidNumber(refs.matrix.bl, function (value) {
      var rgb = hexToRgb(hsbToHex(state.hsb)) || { r: 0, g: 0, b: 0 };
      setSolidFromHex(rgbToHex(rgb.r, rgb.g, value));
    });
    bind(refs.matrix.hex, 'input', function () {
      var hex = parseColorCss(this.value);
      this.setAttribute('aria-invalid', hex || !this.value ? 'false' : 'true');
      if (hex) setSolidFromHex(hex);
    });
    bind(refs.matrix.hex, 'blur', function () {
      this.setAttribute('aria-invalid', 'false');
      this.value = hsbToHex(state.hsb);
    });

    bind(refs.matrix.hue, 'input', function () {
      setSolidHsb(parseFloat(this.value), state.hsb.s, state.hsb.b);
    });
    bindMatrixCanvas();
    bindWheelCanvas();

    bind(refs.wheel.h, 'input', function () {
      if (this.value === '') return;
      setSolidHsb(parseFloat(this.value), state.hsb.s, state.hsb.b);
    });
    bindSolidNumber(refs.wheel.s, function (value) {
      setSolidHsb(state.hsb.h, value, state.hsb.b);
    });
    bindSolidNumber(refs.wheel.b, function (value) {
      setSolidHsb(state.hsb.h, state.hsb.s, value);
    });
    bind(refs.wheel.hex, 'input', function () {
      var hex = parseColorCss(this.value);
      this.setAttribute('aria-invalid', hex || !this.value ? 'false' : 'true');
      if (hex) setSolidFromHex(hex);
    });
    bind(refs.wheel.hex, 'blur', function () {
      this.setAttribute('aria-invalid', 'false');
      this.value = hsbToHex(state.hsb);
    });

    bind(refs.ambient.color, 'input', function () {
      var hex = parseColorCss(this.value);
      if (hex) setAmbientColor(hex);
    });
    bind(refs.ambient.hex, 'input', function () {
      var hex = parseColorCss(this.value);
      this.setAttribute('aria-invalid', hex || !this.value ? 'false' : 'true');
      if (hex) setAmbientColor(hex);
    });
    bind(refs.ambient.hex, 'blur', function () {
      this.setAttribute('aria-invalid', 'false');
      if (state.ambient) this.value = state.ambient.color;
    });
    bind(refs.ambient.intensity, 'input', function () {
      if (!state.ambient) ensureAmbient();
      state.ambient.intensity = clamp(parseFloat(this.value), 1, 100);
      syncAmbientUI();
    });

    bind(refs.eyedropper.btn, 'click', onEyedropperClick);
    bind(refs.eyedropper.native, 'input', function () {
      var hex = parseColorCss(this.value);
      if (!hex) return;
      setSolidFromHex(hex);
      setStatus('is-ok', '已使用系统取色器选择 ' + hex + '，点「应用」保存。');
    });
  }

  function bindSolidNumber(input, handler) {
    if (!input) return;
    bind(input, 'input', function () {
      if (this.value === '') return;
      var value = parseFloat(this.value);
      if (!isFinite(value)) return;
      handler(value);
    });
    bind(input, 'blur', function () {
      syncSolidUI();
    });
  }

  function bindMatrixCanvas() {
    var box = refs.matrix.box;
    var setFromPointer = function (event) {
      var rect = box.getBoundingClientRect();
      var x = clamp((event.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      var y = clamp((event.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
      setSolidHsb(state.hsb.h, x * 100, (1 - y) * 100);
    };

    bind(box, 'pointerdown', function (event) {
      event.preventDefault();
      state.matrixDrag = true;
      if (box.setPointerCapture) {
        try {
          box.setPointerCapture(event.pointerId);
        } catch (e) {
          /* 忽略 */
        }
      }
      setFromPointer(event);
    });
    bind(box, 'pointermove', function (event) {
      if (!state.matrixDrag) return;
      setFromPointer(event);
    });
    var stop = function () {
      state.matrixDrag = false;
    };
    bind(box, 'pointerup', stop);
    bind(box, 'pointercancel', stop);
    bind(window, 'pointerup', stop);

    bind(box, 'keydown', function (event) {
      var step = event.shiftKey ? 10 : 1;
      var h = state.hsb.h;
      var s = state.hsb.s;
      var b = state.hsb.b;
      var handled = true;
      switch (event.key) {
        case 'ArrowLeft':
          s -= step;
          break;
        case 'ArrowRight':
          s += step;
          break;
        case 'ArrowUp':
          b += step;
          break;
        case 'ArrowDown':
          b -= step;
          break;
        default:
          handled = false;
      }
      if (handled) {
        event.preventDefault();
        setSolidHsb(h, s, b);
      }
    });
  }

  function bindWheelCanvas() {
    var canvas = refs.wheel.canvas;
    if (!canvas) return;

    bind(canvas, 'pointerdown', function (event) {
      event.preventDefault();
      var mode = wheelPick(event.clientX, event.clientY, null);
      if (!mode) return;
      state.wheel.dragMode = mode;
      if (canvas.setPointerCapture) {
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch (e) {
          /* 忽略 */
        }
      }
    });
    bind(canvas, 'pointermove', function (event) {
      if (!state.wheel.dragMode) return;
      event.preventDefault();
      wheelPick(event.clientX, event.clientY, state.wheel.dragMode);
    });
    var stop = function () {
      state.wheel.dragMode = null;
    };
    bind(canvas, 'pointerup', stop);
    bind(canvas, 'pointercancel', stop);
    bind(window, 'pointerup', stop);

    bind(canvas, 'keydown', function (event) {
      var step = event.shiftKey ? 10 : 1;
      var h = state.hsb.h;
      var s = state.hsb.s;
      var b = state.hsb.b;
      var handled = true;
      switch (event.key) {
        case 'ArrowLeft':
          h -= step;
          break;
        case 'ArrowRight':
          h += step;
          break;
        case 'ArrowUp':
          if (event.shiftKey) s += step;
          else b += step;
          break;
        case 'ArrowDown':
          if (event.shiftKey) s -= step;
          else b -= step;
          break;
        default:
          handled = false;
      }
      if (handled) {
        event.preventDefault();
        setSolidHsb(h, s, b);
      }
    });
  }

  function onHandlePointerDown(event) {
    event.preventDefault();
    event.stopPropagation();
    if (!state.gradient) return;
    var handle = event.currentTarget;
    var index = parseInt(handle.getAttribute('data-index'), 10);
    if (!isFinite(index) || !state.gradient.stops[index]) return;
    var bar = refs.gradient.bar;
    var rect = bar.getBoundingClientRect();

    var onMove = function (ev) {
      var pos = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100;
      setGradientStopPos(index, pos);
    };
    var onUp = function () {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      if (handle.releasePointerCapture && handle.hasPointerCapture && handle.hasPointerCapture(event.pointerId)) {
        try {
          handle.releasePointerCapture(event.pointerId);
        } catch (e) {
          /* 忽略 */
        }
      }
    };

    if (handle.setPointerCapture) {
      try {
        handle.setPointerCapture(event.pointerId);
      } catch (e) {
        /* 忽略 */
      }
    }
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
    onMove(event);
  }

  function onHandleKeyDown(event) {
    var handle = event.currentTarget;
    var index = parseInt(handle.getAttribute('data-index'), 10);
    if (!state.gradient || !state.gradient.stops[index]) return;
    var step = event.shiftKey ? 10 : 1;
    var pos = state.gradient.stops[index].pos;
    var handled = true;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        pos -= step;
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        pos += step;
        break;
      default:
        handled = false;
    }
    if (handled) {
      event.preventDefault();
      setGradientStopPos(index, pos);
    }
  }

  function onTabsKeyDown(event) {
    var index = refs.tabs.indexOf(document.activeElement);
    if (index < 0) return;
    var next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % refs.tabs.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + refs.tabs.length) % refs.tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = refs.tabs.length - 1;
    else return;
    event.preventDefault();
    var target = refs.tabs[next];
    target.focus();
    var tabId = target.getAttribute('data-tab');
    if (tabId) setTab(tabId, false);
  }

  /* ------------------------------------------------------------------ *
   * 十一、取色器
   * ------------------------------------------------------------------ */

  function setStatus(kind, text) {
    var node = refs && refs.eyedropper && refs.eyedropper.status;
    if (!node) return;
    node.className = 'scs-status' + (kind ? ' is-' + kind : '');
    node.textContent = text || '';
  }

  function setStatusMessage(button, message) {
    /* 用于按钮旁的无障碍提示，不弹 toast；临时写入 title + aria-label */
    if (!button) return;
    button.title = message;
    button.setAttribute('aria-label', message);
    window.setTimeout(function () {
      if (!button) return;
      button.removeAttribute('aria-label');
      button.removeAttribute('title');
    }, 2000);
  }

  function syncEyedropper() {
    var supported = typeof window.EyeDropper === 'function';
    var eyedropper = refs.eyedropper;
    if (!eyedropper) return;
    eyedropper.btn.disabled = !supported;
    eyedropper.btn.setAttribute('aria-disabled', supported ? 'false' : 'true');
    eyedropper.btn.textContent = supported ? '启动屏幕取色器' : '当前浏览器不支持屏幕取色';
    eyedropper.fallback.hidden = supported;
    eyedropper.native.value = hsbToHex(state.hsb);
    if (!supported) {
      eyedropper.note.textContent = '当前浏览器不支持 EyeDropper API（需要 Chrome / Edge 95+ 与 HTTPS），已回退到系统取色器。';
      setStatus('is-err', '未检测到 EyeDropper，已回退到系统取色器，请使用下方色块。');
    } else {
      eyedropper.note.textContent = '点击按钮后光标会变成取色器，在屏幕任意位置点击即可取色。';
      setStatus('', '');
    }
  }

  function onEyedropperClick() {
    if (typeof window.EyeDropper !== 'function') {
      setStatus('is-err', '当前浏览器不支持 EyeDropper API，颜色未改变。');
      return;
    }
    var instance;
    try {
      instance = new window.EyeDropper();
    } catch (e) {
      setStatus('is-err', '取色器初始化失败：' + (e && e.message ? e.message : '未知错误'));
      return;
    }
    var result;
    try {
      result = instance.open();
    } catch (e) {
      setStatus('is-err', '取色器启动失败：' + (e && e.message ? e.message : '未知错误'));
      return;
    }
    if (!result || typeof result.then !== 'function') {
      setStatus('is-err', '取色器没有返回结果，颜色未改变。');
      return;
    }
    setStatus('', '正在取色…');
    result.then(
      function (picked) {
        var hex = picked && picked.sRGBHex ? parseColorCss(picked.sRGBHex) : null;
        if (!hex) {
          setStatus('is-err', '取色器返回的颜色无法识别，颜色未改变。');
          return;
        }
        setSolidFromHex(hex);
        setStatus('is-ok', '已取到颜色 ' + hex + '，点「应用」保存。');
      },
      function (error) {
        var name = error && error.name;
        if (name === 'AbortError') {
          setStatus('', '已取消取色，颜色未改变。');
        } else {
          setStatus('is-err', '取色失败：' + (error && error.message ? error.message : '未知错误') + '，颜色未改变。');
        }
      }
    );
  }

  /* ------------------------------------------------------------------ *
   * 十二、面板切换 / 打开 / 关闭
   * ------------------------------------------------------------------ */

  function setTab(tabId, focusTab) {
    var tab = null;
    for (var i = 0; i < TABS.length; i++) {
      if (TABS[i].id === tabId) tab = TABS[i];
    }
    if (!tab) return;
    state.tab = tab.id;

    refs.tabs.forEach(function (btn) {
      var active = btn.getAttribute('data-tab') === tab.id;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.tabIndex = active ? 0 : -1;
      if (active && focusTab) btn.focus();
    });
    TABS.forEach(function (item) {
      var panel = refs.panels[item.id];
      if (!panel) return;
      var active = item.id === tab.id;
      panel.hidden = !active;
      panel.classList.toggle('is-active', active);
    });

    if (tab.id === 'gradient') {
      ensureGradient();
      syncGradientUI(true);
    } else if (tab.id === 'ambient') {
      ensureAmbient();
      syncAmbientUI();
    } else if (tab.id === 'wheel') {
      scheduleDrawWheel();
    }
    refreshPreview();
  }

  function resolveAnchor(anchor) {
    if (!anchor) return null;
    if (typeof anchor === 'string') {
      try {
        return document.querySelector(anchor);
      } catch (e) {
        return null;
      }
    }
    if (anchor.nodeType === 1) return anchor;
    return null;
  }

  function lockScroll(lock) {
    if (lock) {
      state.previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = state.previousOverflow || '';
      state.previousOverflow = '';
    }
  }

  function getFocusable() {
    if (!refs || !refs.layer) return [];
    var selector = [
      'button:not([disabled])',
      '[href]',
      'input:not([disabled]):not([type="hidden"])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      'canvas[tabindex]',
      '[tabindex]:not([tabindex="-1"])'
    ].join(',');
    var nodes = refs.layer.querySelectorAll(selector);
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (node.getClientRects && node.getClientRects().length === 0) continue;
      if (node.closest && node.closest('[hidden]')) continue;
      out.push(node);
    }
    return out;
  }

  function onDocumentKeyDown(event) {
    if (!state.open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finish(false);
      return;
    }
    if (event.key !== 'Tab') return;
    var nodes = getFocusable();
    if (!nodes.length) {
      event.preventDefault();
      if (refs.modal) refs.modal.focus();
      return;
    }
    var first = nodes[0];
    var last = nodes[nodes.length - 1];
    var active = document.activeElement;
    var inside = refs.layer.contains(active);
    if (event.shiftKey) {
      if (!inside || active === first) {
        event.preventDefault();
        last.focus();
      }
    } else if (!inside || active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function onWindowResize() {
    if (!state.open) return;
    if (state.tab === 'wheel') scheduleDrawWheel();
  }

  function open(options) {
    var opts = options || {};
    if (state.open) finish(false);
    build();
    if (!refs) return;

    var accent = getAccentHex();
    var initial = normalizeInitialValue(opts.value, opts.kind, accent);

    state.hsb = initial.hsb;
    state.gradient = initial.gradient;
    state.ambient = initial.ambient;
    state.lastFocus = document.activeElement;
    state.open = true;
    state.opts = {
      title: typeof opts.title === 'string' && opts.title ? opts.title : '',
      kind: typeof opts.kind === 'string' ? opts.kind : 'color',
      onPick: typeof opts.onPick === 'function' ? opts.onPick : null,
      anchor: resolveAnchor(opts.anchor),
      value: opts.value
    };

    refs.title.textContent = state.opts.title || defaultTitle(state.opts.kind);
    refs.layer.hidden = false;
    lockScroll(true);

    syncSolidUI();
    syncEyedropper();
    setTab(initial.tab, false);

    document.addEventListener('keydown', onDocumentKeyDown, true);
    window.addEventListener('resize', onWindowResize);

    window.requestAnimationFrame(function () {
      if (state.open && refs && refs.modal) refs.modal.focus();
    });
  }

  function finish(apply) {
    if (!state.open || !refs) return;
    var opts = state.opts || {};
    var picked = null;
    if (apply) {
      try {
        picked = currentValue();
      } catch (e) {
        picked = null;
      }
    }

    state.open = false;
    refs.layer.hidden = true;
    lockScroll(false);
    document.removeEventListener('keydown', onDocumentKeyDown, true);
    window.removeEventListener('resize', onWindowResize);
    setStatus('', '');

    var focusTarget = opts.anchor || state.lastFocus;
    if (focusTarget && focusTarget.focus && document.contains(focusTarget)) {
      try {
        focusTarget.focus({ preventScroll: true });
      } catch (e) {
        try {
          focusTarget.focus();
        } catch (err) {
          /* 忽略 */
        }
      }
    }

    if (apply && picked && typeof opts.onPick === 'function') {
      try {
        opts.onPick(picked);
      } catch (err) {
        console.error('[StudioColorStudio] onPick 回调执行出错：', err);
      }
    }
    state.opts = null;
  }

  function close() {
    finish(false);
  }

  function getValue() {
    return currentValue();
  }

  function isOpen() {
    return !!state.open;
  }

  /* ------------------------------------------------------------------ *
   * 十三、导出
   * ------------------------------------------------------------------ */

  window.StudioColorStudio = {
    version: VERSION,
    open: open,
    close: close,
    getValue: getValue,
    isOpen: isOpen
  };
})();
