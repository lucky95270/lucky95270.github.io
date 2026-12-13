/* 科技简史系列：图片 / 音频 / 视频 / 动态图表统一播放器
   所有媒体都支持自动播放、暂停、进度拖动、倍速、全屏。
   浏览器不允许有声自动播放，因此音频/视频默认静音自动播放，用户可一键开声。 */
(function () {
  'use strict';
  var SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
  function qs(el, s) { return el.querySelector(s); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function fmt(sec) { sec = Number(sec) || 0; var m = Math.floor(sec / 60), s = Math.floor(sec % 60); return m + ':' + String(s).padStart(2, '0'); }
  function pct(p) { return Math.round(clamp(p, 0, 1) * 100) + '%'; }
  function setState(card, text) { var el = qs(card, '[data-tm-state]'); if (el) el.textContent = text; }
  function setToggle(card, playing) { var b = qs(card, '[data-tm-toggle]'); if (b) b.textContent = playing ? '暂停' : '播放'; }
  function setMute(card, muted) { var b = qs(card, '[data-tm-mute]'); if (b) b.textContent = muted ? '开声' : '静音'; }
  function speedHtml() { return SPEEDS.map(function (s) { return '<option value="' + s + '"' + (s === 1 ? ' selected' : '') + '>' + s + '×</option>'; }).join(''); }
  function toggleFull(card) {
    var fake = card.classList.contains('tm-fake-fullscreen');
    if (document.fullscreenElement) { document.exitFullscreen && document.exitFullscreen(); return; }
    if (fake) { card.classList.remove('tm-fake-fullscreen'); document.body.style.overflow = ''; resizeChart(card); return; }
    var req = card.requestFullscreen || card.webkitRequestFullscreen;
    if (req) { req.call(card).catch(function () { fakeFull(card); }); }
    else fakeFull(card);
  }
  function fakeFull(card) { card.classList.add('tm-fake-fullscreen'); document.body.style.overflow = 'hidden'; resizeChart(card); }
  function resizeChart(card) { var c = qs(card, 'canvas'); if (c && c.__tmChart) c.__tmChart.resize(); }
  function bindCommon(card, onToggle, onProgress, onSpeed, onFull) {
    var toggle = qs(card, '[data-tm-toggle]');
    var progress = qs(card, '[data-tm-progress]');
    var speed = qs(card, '[data-tm-speed]');
    var full = qs(card, '[data-tm-full]');
    if (toggle) toggle.addEventListener('click', function () { onToggle(); });
    if (progress) progress.addEventListener('input', function () { onProgress(Number(progress.value) / 1000); });
    if (speed) speed.addEventListener('change', function () { onSpeed(Number(speed.value) || 1); });
    if (full) full.addEventListener('click', function () { toggleFull(card); });
    document.addEventListener('fullscreenchange', function () { resizeChart(card); });
    return { toggle: toggle, progress: progress, speed: speed };
  }

  /* ---------- 图片：缓慢推近，带进度与全屏 ---------- */
  function initImage(card) {
    var img = qs(card, 'img'), progress = qs(card, '[data-tm-progress]'), time = qs(card, '[data-tm-time]');
    var duration = Number(card.getAttribute('data-duration')) || 12000;
    var anim = { playing: true, p: 0, speed: 1, last: 0 };
    function paint() {
      var p = anim.p, x = Math.sin(p * Math.PI * 2) * 1.6, y = Math.cos(p * Math.PI * 2) * 1.2;
      if (img) img.style.transform = 'scale(' + (1.03 + p * .07) + ') translate(' + x + '%,' + y + '%)';
      if (progress) progress.value = String(Math.round(p * 1000));
      if (time) time.textContent = pct(p);
    }
    function loop(ts) {
      if (!anim.last) anim.last = ts;
      var dt = ts - anim.last; anim.last = ts;
      if (anim.playing) {
        anim.p += dt * anim.speed / duration;
        if (anim.p >= 1) anim.p = 0;
        paint();
      }
      requestAnimationFrame(loop);
    }
    bindCommon(card, function () { anim.playing = !anim.playing; setToggle(card, anim.playing); setState(card, anim.playing ? '自动演示中' : '已暂停'); },
      function (p) { anim.p = p; paint(); },
      function (s) { anim.speed = s; }, null);
    paint(); setState(card, '自动演示中'); requestAnimationFrame(loop);
  }

  /* ---------- 音频：自定义波形与控制 ---------- */
  function initAudio(card) {
    var src = card.getAttribute('data-src'); if (!src) return;
    // 浏览器会拦截纯音频的自动播放；这里用静音视频容器承载同一段声音，
    // 视频静音自动播放是被允许的，用户点“开声”即可听到声音。
    var videoSrc = card.getAttribute('data-video') || src.replace(/ambient\.mp3(\?.*)?$/, 'ambient.mp4');
    var media = document.createElement('video');
    media.src = videoSrc; media.preload = 'metadata'; media.loop = true; media.muted = true; media.playsInline = true; media.style.display = 'none';
    card.appendChild(media);
    var wave = qs(card, '[data-tm-wave]'), progress = qs(card, '[data-tm-progress]'), time = qs(card, '[data-tm-time]'), mute = qs(card, '[data-tm-mute]');
    var bars = [];
    if (wave) { for (var i = 0; i < 44; i++) { var b = document.createElement('i'); wave.appendChild(b); bars.push(b); } }
    function updateBars() {
      var t = media.currentTime || 0, base = media.paused ? .12 : .32;
      bars.forEach(function (b, i) {
        var h = base + Math.abs(Math.sin(t * 1.8 + i * .47) * .46) + Math.abs(Math.sin(t * .6 + i * .19) * .16);
        b.style.height = Math.round(clamp(h, .06, 1) * 100) + '%';
      });
    }
    function updateTime() {
      if (!media.duration) return;
      if (progress) progress.value = String(Math.round(media.currentTime / media.duration * 1000));
      if (time) time.textContent = fmt(media.currentTime) + ' / ' + fmt(media.duration);
      updateBars();
    }
    media.addEventListener('loadedmetadata', updateTime); media.addEventListener('timeupdate', updateTime);
    media.addEventListener('play', function () { setToggle(card, true); setState(card, media.muted ? '静音自动播放' : '正在播放'); });
    media.addEventListener('pause', function () { setToggle(card, false); setState(card, '已暂停'); updateBars(); });
    bindCommon(card, function () { if (media.paused) media.play().catch(function () {}); else media.pause(); },
      function (p) { if (media.duration) media.currentTime = p * media.duration; },
      function (sp) { media.playbackRate = sp; }, null);
    if (mute) mute.addEventListener('click', function () { media.muted = !media.muted; setMute(card, media.muted); setState(card, media.muted ? '静音播放' : '正在播放'); });
    if (card.getAttribute('data-autoplay') !== '0') media.play().then(function () { setState(card, '静音自动播放'); }).catch(function () { setState(card, '点击播放'); setToggle(card, false); });
    else { setState(card, '点击播放'); setToggle(card, false); }
    setMute(card, true); updateBars(); setInterval(updateBars, 120);
  }

  /* ---------- 视频：自定义控制，默认静音自动播放 ---------- */
  function initVideo(card) {
    var video = qs(card, 'video'), progress = qs(card, '[data-tm-progress]'), time = qs(card, '[data-tm-time]'), mute = qs(card, '[data-tm-mute]');
    if (!video) return;
    video.muted = true; video.loop = true; video.playsInline = true;
    function update() {
      if (!video.duration) return;
      if (progress) progress.value = String(Math.round(video.currentTime / video.duration * 1000));
      if (time) time.textContent = fmt(video.currentTime) + ' / ' + fmt(video.duration);
    }
    video.addEventListener('loadedmetadata', update); video.addEventListener('timeupdate', update);
    video.addEventListener('play', function () { setToggle(card, true); setState(card, video.muted ? '静音自动播放' : '正在播放'); });
    video.addEventListener('pause', function () { setToggle(card, false); setState(card, '已暂停'); });
    bindCommon(card, function () { if (video.paused) video.play().catch(function () {}); else video.pause(); },
      function (p) { if (video.duration) video.currentTime = p * video.duration; },
      function (s) { video.playbackRate = s; }, null);
    if (mute) mute.addEventListener('click', function () { video.muted = !video.muted; setMute(card, video.muted); setState(card, video.muted ? '静音播放' : '正在播放'); });
    if (card.getAttribute('data-autoplay') !== '0') video.play().catch(function () { setState(card, '点击播放'); setToggle(card, false); });
  }

  /* ---------- 动态图表：canvas 动画、进度、倍速、全屏 ---------- */
  function initChart(card) {
    var canvas = qs(card, 'canvas'); if (!canvas) return;
    var data = {}; try { data = JSON.parse(card.getAttribute('data-chart') || '{}'); } catch (e) {}
    var labels = data.labels || [], series = data.series || [];
    var progress = qs(card, '[data-tm-progress]'), time = qs(card, '[data-tm-time]'), title = qs(card, '[data-chart-title]');
    var legend = qs(card, '[data-tm-legend]');
    if (title) title.textContent = data.title || '趋势';
    if (legend) legend.innerHTML = series.map(function (s) { return '<span><i style="background:' + (s.color || '#38bdf8') + '"></i>' + (s.name || '') + '</span>'; }).join('');
    var anim = { playing: true, p: 0, speed: 1, last: 0, duration: Number(card.getAttribute('data-duration')) || 9000 };
    var resize = function () {
      var r = canvas.parentElement.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(r.width * dpr)); canvas.height = Math.max(1, Math.round(r.height * dpr));
      canvas.style.width = r.width + 'px'; canvas.style.height = r.height + 'px';
      draw();
    };
    function draw() {
      var w = canvas.width, h = canvas.height, dpr = window.devicePixelRatio || 1;
      var ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var W = w / dpr, H = h / dpr;
      ctx.clearRect(0, 0, W, H);
      var pad = { l: 44, r: 18, t: 24, b: 30 }, cw = W - pad.l - pad.r, ch = H - pad.t - pad.b;
      var vals = []; series.forEach(function (s) { s.values.forEach(function (v) { vals.push(Number(v)); }); });
      var max = Math.max.apply(null, vals.concat([1])), min = Math.min.apply(null, vals.concat([0]));
      if (max === min) max = min + 1;
      var span = max - min; max = max + span * .12; min = Math.max(0, min - span * .08);
      ctx.strokeStyle = 'rgba(148,163,184,.16)'; ctx.lineWidth = 1;
      for (var g = 0; g <= 4; g++) { var gy = pad.t + ch * g / 4; ctx.beginPath(); ctx.moveTo(pad.l, gy); ctx.lineTo(W - pad.r, gy); ctx.stroke(); }
      ctx.fillStyle = 'rgba(148,163,184,.78)'; ctx.font = '10px ui-sans-serif, system-ui, sans-serif'; ctx.textAlign = 'right';
      for (var g2 = 0; g2 <= 4; g2++) { var v = max - (max - min) * g2 / 4; ctx.fillText(Number(v).toFixed(v > 100 ? 0 : 1), pad.l - 7, pad.t + ch * g2 / 4 + 3); }
      var n = Math.max(1, labels.length - 1), pcount = Math.max(1, Math.ceil(n * clamp(anim.p, 0, 1)));
      ctx.textAlign = 'center';
      labels.forEach(function (lab, i) {
        if (labels.length > 7 && i % Math.ceil(labels.length / 6) !== 0 && i !== labels.length - 1) return;
        var x = pad.l + cw * i / n; ctx.fillStyle = 'rgba(148,163,184,.7)'; ctx.fillText(String(lab), x, H - 9);
      });
      series.forEach(function (s, si) {
        var color = s.color || ['#2dd4bf', '#f59e0b', '#818cf8', '#fb7185'][si % 4], pts = [];
        s.values.forEach(function (v, i) {
          var x = pad.l + cw * i / n, y = pad.t + ch * (1 - (Number(v) - min) / (max - min));
          pts.push([x, y]);
        });
        if (!pts.length) return;
        if (data.type === 'bar') {
          var bw = Math.max(2, cw / Math.max(1, labels.length) * .52);
          pts.slice(0, Math.max(1, pcount)).forEach(function (pt) { ctx.fillStyle = color; ctx.fillRect(pt[0] - bw / 2, pt[1], bw, H - pad.b - pt[1]); });
        } else {
          ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = 2.2; ctx.lineJoin = 'round';
          pts.slice(0, Math.max(1, pcount + 1)).forEach(function (pt, i) { if (i === 0) ctx.moveTo(pt[0], pt[1]); else ctx.lineTo(pt[0], pt[1]); });
          ctx.stroke();
          if (data.type !== 'line') { ctx.lineTo(pts[Math.min(pts.length - 1, pcount)][0], H - pad.b); ctx.lineTo(pts[0][0], H - pad.b); ctx.closePath(); ctx.fillStyle = color + '22'; ctx.fill(); }
          pts.slice(0, Math.max(1, pcount + 1)).forEach(function (pt, i) { if (i % Math.max(1, Math.floor(pts.length / 12)) && i !== pcount) return; ctx.beginPath(); ctx.fillStyle = color; ctx.arc(pt[0], pt[1], 2.5, 0, Math.PI * 2); ctx.fill(); });
        }
      });
    }
    function loop(ts) {
      if (!anim.last) anim.last = ts;
      var dt = ts - anim.last; anim.last = ts;
      if (anim.playing && anim.p < 1) {
        anim.p = clamp(anim.p + dt * anim.speed / anim.duration, 0, 1);
        if (progress) progress.value = String(Math.round(anim.p * 1000));
        if (time) time.textContent = pct(anim.p);
        draw();
        if (anim.p >= 1) { anim.playing = false; setToggle(card, false); setState(card, '演示完成'); }
      }
      requestAnimationFrame(loop);
    }
    canvas.__tmChart = { resize: resize, draw: draw };
    bindCommon(card, function () {
      if (anim.p >= 1) anim.p = 0;
      anim.playing = !anim.playing; if (anim.playing) anim.last = 0;
      setToggle(card, anim.playing); setState(card, anim.playing ? '动态演示中' : '已暂停'); draw();
    }, function (p) { anim.p = clamp(p, 0, 1); draw(); if (progress) progress.value = String(Math.round(anim.p * 1000)); if (time) time.textContent = pct(anim.p); },
      function (s) { anim.speed = s; }, null);
    window.addEventListener('resize', resize);
    setTimeout(resize, 30); setTimeout(resize, 300);
    setState(card, '动态演示中'); setToggle(card, true); requestAnimationFrame(loop);
  }

  /* ---------- 初始化 ---------- */
  function firstGesture() {
    document.querySelectorAll('[data-tm="audio"], [data-tm="video"]').forEach(function (card) {
      var media = card.querySelector('audio') || card.querySelector('video');
      if (media && media.paused) media.play().catch(function () {});
    });
  }
  document.addEventListener('pointerdown', function () {
    try { firstGesture(); } catch (e) {}
  }, { once: true, passive: true });

  function init() {
    document.querySelectorAll('[data-tm]').forEach(function (card) {
      var type = card.getAttribute('data-tm');
      try {
        if (type === 'image') initImage(card);
        else if (type === 'audio') initAudio(card);
        else if (type === 'video') initVideo(card);
        else if (type === 'chart') initChart(card);
      } catch (e) { setState(card, '媒体加载失败'); console.warn('tech-media', e); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
