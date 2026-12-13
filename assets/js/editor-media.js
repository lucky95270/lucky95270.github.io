/* 富文本插入的图片/视频/音频增强：默认倍速、自动播放、音量、全屏、小窗。 */
(function () {
  'use strict';
  function fmtSpeed(v) { return (Number(v) || 1) + '×'; }
  function initFigure(fig) {
    if (fig.dataset.mediaEnhanced) return;
    var media = fig.querySelector('video,audio');
    if (!media) return;
    fig.dataset.mediaEnhanced = '1';
    var speed = Number(fig.getAttribute('data-speed') || '1') || 1;
    var volume = Number(fig.getAttribute('data-volume') || '1');
    try { media.playbackRate = speed; media.volume = Math.max(0, Math.min(1, volume)); media.loop = fig.getAttribute('data-loop') === '1'; } catch (e) {}
    var bar = document.createElement('div');
    bar.className = 'tm-media-bar';
    bar.innerHTML = '<button type="button" data-m-play aria-label="播放/暂停">▶</button>' +
      '<select data-m-speed aria-label="播放速度"><option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1" selected>1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="2">2×</option></select>' +
      '<button type="button" data-m-mute aria-label="静音">🔊</button>' +
      '<input type="range" data-m-volume min="0" max="100" value="' + Math.round(volume * 100) + '" aria-label="音量">' +
      '<button type="button" data-m-full aria-label="全屏">全屏</button>' +
      '<button type="button" data-m-min aria-label="小窗">小窗</button>';
    fig.appendChild(bar);
    var speedSel = bar.querySelector('[data-m-speed]');
    var muteBtn = bar.querySelector('[data-m-mute]');
    var vol = bar.querySelector('[data-m-volume]');
    var playBtn = bar.querySelector('[data-m-play]');
    speedSel.value = String(speed);
    function syncPlay() { playBtn.textContent = media.paused ? '▶' : '⏸'; }
    media.addEventListener('play', syncPlay); media.addEventListener('pause', syncPlay);
    playBtn.addEventListener('click', function () { if (media.paused) { var p = media.play(); if (p && p.catch) p.catch(function () {}); } else media.pause(); });
    speedSel.addEventListener('change', function () { speed = Number(this.value) || 1; try { media.playbackRate = speed; } catch (e) {} });
    muteBtn.addEventListener('click', function () { media.muted = !media.muted; muteBtn.textContent = media.muted ? '🔇' : '🔊'; });
    vol.addEventListener('input', function () { media.volume = Number(this.value) / 100; media.muted = false; muteBtn.textContent = '🔊'; });
    bar.querySelector('[data-m-full]').addEventListener('click', function () {
      var el = media;
      if (el.requestFullscreen) { if (document.fullscreenElement) document.exitFullscreen(); else el.requestFullscreen().catch(function () {}); }
      else if (el.webkitEnterFullscreen) el.webkitEnterFullscreen();
    });
    bar.querySelector('[data-m-min]').addEventListener('click', function () {
      fig.classList.toggle('tm-media-min');
      this.textContent = fig.classList.contains('tm-media-min') ? '还原' : '小窗';
      if (fig.classList.contains('tm-media-min')) {
        var close = document.createElement('button'); close.type = 'button'; close.className = 'tm-media-min-close'; close.textContent = '×';
        close.setAttribute('aria-label', '关闭小窗'); close.addEventListener('click', function () { fig.classList.remove('tm-media-min'); bar.querySelector('[data-m-min]').textContent = '小窗'; });
        fig.appendChild(close);
      } else { var c = fig.querySelector('.tm-media-min-close'); if (c) c.remove(); }
    });
    if (fig.getAttribute('data-autoplay') === '1') {
      media.muted = true; muteBtn.textContent = '🔇';
      var pr = media.play(); if (pr && pr.catch) pr.catch(function () {});
    }
  }
  function boot() {
    Array.prototype.forEach.call(document.querySelectorAll('.tm-ed-media'), initFigure);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.initEditorMedia = boot;
})();
