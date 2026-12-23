/**
 * Self-contained responsive cinema stage and auto-hiding player controls
 * injected into standalone HTML exports (`exportHtml`) for video artifacts.
 *
 * Activation rules:
 *   - Disabled when `buildStandaloneDocument` is called with `videoPlayer: false`
 *     (e.g. PNG/PDF/PPTX export) or URL contains `?headless=1`.
 *   - Full-canvas cinema stage (`#codesign-video-stage` + `.cdv-hud`) mounts
 *     LAZILY only when a `mode === 'full'` stage is registered (`VIDEO_CONFIG` /
 *     root `useFrame()`).
 *   - Embedded-only `<MotionStage>` documents keep their native webpage/poster
 *     layout, background, and scrolling intact; when `?controls=0` is absent,
 *     a runtime flag enables minimal React-owned Play/Pause controls inside
 *     each `<MotionStage>` without mutating React-owned DOM.
 */

export const VIDEO_STANDALONE_PLAYER_MARKER = '<!-- CODESIGN_VIDEO_STANDALONE_PLAYER -->';

export const VIDEO_STANDALONE_PLAYER_SCRIPT = `(function() {
  'use strict';
  if (window.__CODESIGN_HEADLESS__ || window.__CODESIGN_STANDALONE_PLAYER_INSTALLED__) return;
  var ctrl = window.__codesign_video__;
  if (!ctrl) return;

  var params = null;
  try {
    params = new URLSearchParams(window.location.search || '');
  } catch (_e) {
    params = null;
  }
  if (params && params.get('headless') === '1') return;
  var hideControls = Boolean(params && (params.get('controls') === '0' || params.get('controls') === 'false'));

  window.__CODESIGN_STANDALONE_PLAYER_INSTALLED__ = true;
  if (typeof ctrl.setStandaloneEmbeddedControls === 'function') {
    ctrl.setStandaloneEmbeddedControls(!hideControls);
  } else {
    window.__CODESIGN_STANDALONE_EMBEDDED_CONTROLS__ = !hideControls;
  }

  var mountedFullPlayer = false;
  var root = null;
  var stage = null;
  var viewport = null;
  var hud = null;
  var scenesWrap = null;
  var scrubber = null;
  var playBtn = null;
  var timeEl = null;
  var rateBtn = null;
  var loopBtn = null;
  var fsBtn = null;
  var fullStageId = 'root';
  var rates = [0.5, 1, 1.5, 2];
  var idleTimer = null;
  var hoveringHud = false;
  var renderedScenesKey = '';

  function formatTime(sec) {
    var mins = Math.floor(sec / 60);
    var rem = (sec - mins * 60).toFixed(1);
    return String(mins).padStart(2, '0') + ':' + String(rem).padStart(4, '0');
  }

  function layoutStage(meta) {
    if (!root || !viewport || !meta) return;
    var pad = hideControls || document.fullscreenElement ? 0 : 24;
    var availW = Math.max(64, window.innerWidth - pad * 2);
    var availH = Math.max(64, window.innerHeight - pad * 2);
    var scale = Math.min(availW / meta.width, availH / meta.height);
    var scaledW = Math.round(meta.width * scale);
    var scaledH = Math.round(meta.height * scale);
    viewport.style.width = scaledW + 'px';
    viewport.style.height = scaledH + 'px';
    viewport.style.borderRadius = document.fullscreenElement || hideControls ? '0px' : '8px';
    root.style.width = meta.width + 'px';
    root.style.height = meta.height + 'px';
    root.style.transform = 'scale(' + scale.toFixed(6) + ')';
  }

  function wakeHud(playing) {
    if (!hud) return;
    hud.classList.remove('cdv-idle');
    if (idleTimer) clearTimeout(idleTimer);
    if (playing && !hoveringHud) {
      idleTimer = setTimeout(function() {
        if (ctrl.getState(fullStageId).playing && !hoveringHud && hud) {
          hud.classList.add('cdv-idle');
        }
      }, 2400);
    }
  }

  function renderScenes(meta, frame) {
    if (!scenesWrap) return;
    var key = JSON.stringify(meta.scenes);
    if (key !== renderedScenesKey) {
      renderedScenesKey = key;
      scenesWrap.innerHTML = '';
      if (!meta.scenes || meta.scenes.length === 0) {
        scenesWrap.style.display = 'none';
      } else {
        scenesWrap.style.display = 'flex';
        meta.scenes.forEach(function(sc, index) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'cdv-scene-btn';
          btn.dataset.from = String(sc.from);
          btn.dataset.end = String(sc.from + sc.durationInFrames);
          btn.textContent = String(index + 1).padStart(2, '0') + ' ' + sc.name;
          btn.addEventListener('click', function() {
            ctrl.pause(fullStageId);
            ctrl.seek(sc.from, fullStageId);
          });
          scenesWrap.appendChild(btn);
        });
      }
    }
    var buttons = scenesWrap.querySelectorAll('.cdv-scene-btn');
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      var sFrom = Number(b.dataset.from);
      var sEnd = Number(b.dataset.end);
      b.classList.toggle('cdv-active', frame >= sFrom && frame < sEnd);
    }
  }

  function mountFullStagePlayer() {
    if (mountedFullPlayer) return;
    mountedFullPlayer = true;
    window.__CODESIGN_STANDALONE_PLAYER_ACTIVE__ = true;

    var style = document.createElement('style');
    style.setAttribute('data-codesign-standalone-ui', 'true');
    style.textContent = [
      'html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #07090e; user-select: none; -webkit-font-smoothing: antialiased; }',
      '#codesign-video-stage { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; background: radial-gradient(circle at 50% 40%, #111827 0%, #07090e 75%); }',
      '#codesign-video-viewport { position: relative; flex-shrink: 0; overflow: hidden; box-shadow: 0 24px 70px rgba(0,0,0,0.65), 0 0 0 1px rgba(255,255,255,0.08); border-radius: 6px; background: #000; }',
      '#root { position: relative; overflow: hidden; transform-origin: top left; }',
      '.cdv-hud { position: fixed; left: 50%; bottom: 18px; transform: translateX(-50%); width: min(760px, calc(100vw - 28px)); z-index: 2147483646; background: rgba(13, 17, 26, 0.84); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); border: 1px solid rgba(255,255,255,0.14); border-radius: 12px; padding: 10px 14px; color: #f8fafc; font: 12px/1.4 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; box-shadow: 0 14px 40px rgba(0,0,0,0.5); transition: opacity 0.22s ease, transform 0.22s ease; }',
      '.cdv-hud.cdv-idle { opacity: 0; transform: translateX(-50%) translateY(8px); pointer-events: none; }',
      '.cdv-scenes { display: flex; gap: 4px; margin-bottom: 7px; overflow-x: auto; scrollbar-width: none; }',
      '.cdv-scenes::-webkit-scrollbar { display: none; }',
      '.cdv-scene-btn { flex: 1 1 0; min-width: max-content; padding: 3px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.05); color: rgba(248,250,252,0.72); font: 500 11px/1.3 inherit; cursor: pointer; white-space: nowrap; transition: background 0.15s, color 0.15s, border-color 0.15s; }',
      '.cdv-scene-btn:hover { background: rgba(255,255,255,0.11); color: #fff; }',
      '.cdv-scene-btn.cdv-active { background: rgba(56, 189, 248, 0.18); border-color: rgba(56, 189, 248, 0.65); color: #e0f2fe; font-weight: 600; }',
      '.cdv-scrubber { width: 100%; height: 16px; margin: 0 0 6px 0; accent-color: #38bdf8; cursor: pointer; display: block; }',
      '.cdv-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }',
      '.cdv-left, .cdv-right { display: flex; align-items: center; gap: 8px; }',
      '.cdv-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 28px; padding: 0 10px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.08); color: #f8fafc; font: 600 11.5px/1 inherit; cursor: pointer; transition: background 0.15s, border-color 0.15s; }',
      '.cdv-btn:hover { background: rgba(255,255,255,0.16); border-color: rgba(255,255,255,0.28); }',
      '.cdv-btn.cdv-primary { background: #38bdf8; border-color: #38bdf8; color: #082f49; min-width: 68px; }',
      '.cdv-btn.cdv-primary:hover { background: #7dd3fc; border-color: #7dd3fc; }',
      '.cdv-btn.cdv-toggled { border-color: rgba(56, 189, 248, 0.6); color: #7dd3fc; }',
      '.cdv-time { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; color: rgba(248,250,252,0.82); letter-spacing: -0.01em; }'
    ].join(' ');
    document.head.appendChild(style);

    root = document.getElementById('root');
    if (root) {
      stage = document.createElement('div');
      stage.id = 'codesign-video-stage';
      stage.setAttribute('data-codesign-standalone-ui', 'true');

      viewport = document.createElement('div');
      viewport.id = 'codesign-video-viewport';

      if (root.parentNode) {
        root.parentNode.insertBefore(stage, root);
      } else {
        document.body.appendChild(stage);
      }
      viewport.appendChild(root);
      stage.appendChild(viewport);
    }

    window.addEventListener('resize', function() {
      layoutStage(ctrl.getMeta(fullStageId));
    }, { passive: true });
    document.addEventListener('fullscreenchange', function() {
      layoutStage(ctrl.getMeta(fullStageId));
    });

    if (hideControls) return;

    hud = document.createElement('div');
    hud.className = 'cdv-hud';
    hud.setAttribute('data-codesign-standalone-ui', 'true');
    hud.setAttribute('data-codesign-standalone-control', 'true');
    hud.innerHTML = [
      '<div class="cdv-scenes" id="cdv-scenes" style="display:none"></div>',
      '<input type="range" class="cdv-scrubber" id="cdv-scrubber" min="0" max="299" value="0" aria-label="Video timeline" />',
      '<div class="cdv-row">',
      '  <div class="cdv-left">',
      '    <button type="button" class="cdv-btn cdv-primary" id="cdv-play">Pause</button>',
      '    <span class="cdv-time" id="cdv-time">00:00.0 / 00:10.0 · F0</span>',
      '  </div>',
      '  <div class="cdv-right">',
      '    <button type="button" class="cdv-btn" id="cdv-rate" title="Playback speed">1x</button>',
      '    <button type="button" class="cdv-btn cdv-toggled" id="cdv-loop" title="Toggle loop">Loop</button>',
      '    <button type="button" class="cdv-btn" id="cdv-fs" title="Fullscreen (F)">Fullscreen</button>',
      '  </div>',
      '</div>'
    ].join('');
    document.body.appendChild(hud);

    scenesWrap = hud.querySelector('#cdv-scenes');
    scrubber = hud.querySelector('#cdv-scrubber');
    playBtn = hud.querySelector('#cdv-play');
    timeEl = hud.querySelector('#cdv-time');
    rateBtn = hud.querySelector('#cdv-rate');
    loopBtn = hud.querySelector('#cdv-loop');
    fsBtn = hud.querySelector('#cdv-fs');

    hud.addEventListener('mouseenter', function() {
      hoveringHud = true;
      wakeHud(ctrl.getState(fullStageId).playing);
    });
    hud.addEventListener('mouseleave', function() {
      hoveringHud = false;
      wakeHud(ctrl.getState(fullStageId).playing);
    });
    window.addEventListener('mousemove', function() {
      wakeHud(ctrl.getState(fullStageId).playing);
    }, { passive: true });

    if (stage) {
      stage.addEventListener('click', function() {
        var st = ctrl.getState(fullStageId);
        if (st.playing) ctrl.pause(fullStageId);
        else ctrl.play(fullStageId);
      });
    }

    playBtn.addEventListener('click', function() {
      var st = ctrl.getState(fullStageId);
      if (st.playing) ctrl.pause(fullStageId);
      else ctrl.play(fullStageId);
    });

    scrubber.addEventListener('input', function(e) {
      ctrl.pause(fullStageId);
      ctrl.seek(Number(e.target.value), fullStageId);
    });

    rateBtn.addEventListener('click', function() {
      var cur = ctrl.getState(fullStageId).rate;
      var idx = rates.indexOf(cur);
      var next = rates[(idx + 1) % rates.length];
      ctrl.setRate(next, fullStageId);
    });

    loopBtn.addEventListener('click', function() {
      ctrl.setLoop(!ctrl.getState(fullStageId).loop, fullStageId);
    });

    fsBtn.addEventListener('click', function() {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(function() {});
      } else if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(function() {});
      }
    });

    window.addEventListener('keydown', function(e) {
      var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable)) {
        if (e.target !== scrubber) return;
      }
      var meta = ctrl.getMeta(fullStageId);
      var st = ctrl.getState(fullStageId);
      if (e.code === 'Space') {
        e.preventDefault();
        if (st.playing) ctrl.pause(fullStageId);
        else ctrl.play(fullStageId);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        ctrl.pause(fullStageId);
        ctrl.seek(st.frame - (e.shiftKey ? meta.fps : 1), fullStageId);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        ctrl.pause(fullStageId);
        ctrl.seek(st.frame + (e.shiftKey ? meta.fps : 1), fullStageId);
      } else if (e.key === 'Home') {
        e.preventDefault();
        ctrl.pause(fullStageId);
        ctrl.seek(0, fullStageId);
      } else if (e.key === 'End') {
        e.preventDefault();
        ctrl.pause(fullStageId);
        ctrl.seek(meta.durationInFrames - 1, fullStageId);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        fsBtn.click();
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        loopBtn.click();
      }
    });
  }

  function findFullStage(stages) {
    if (!Array.isArray(stages)) return null;
    for (var i = 0; i < stages.length; i++) {
      var item = stages[i];
      if (item && item.meta && (item.meta.mode === 'full' || item.meta.mode === undefined)) {
        return item;
      }
    }
    return null;
  }

  function syncFullStage(fullEntry) {
    if (!fullEntry) return;
    fullStageId = fullEntry.meta.stageId || 'root';
    mountFullStagePlayer();
    var meta = fullEntry.meta;
    var st = fullEntry.state;
    layoutStage(meta);
    if (hideControls || !hud) return;
    scrubber.max = String(Math.max(0, meta.durationInFrames - 1));
    scrubber.value = String(st.frame);
    playBtn.textContent = st.playing ? 'Pause' : 'Play';
    var curSec = st.frame / meta.fps;
    var totSec = meta.durationInFrames / meta.fps;
    timeEl.textContent = formatTime(curSec) + ' / ' + formatTime(totSec) + ' · F' + st.frame + '/' + meta.durationInFrames;
    rateBtn.textContent = st.rate + 'x';
    loopBtn.classList.toggle('cdv-toggled', Boolean(st.loop));
    renderScenes(meta, st.frame);
    wakeHud(st.playing);
  }

  if (typeof ctrl.subscribeStages === 'function') {
    ctrl.subscribeStages(function(stages) {
      syncFullStage(findFullStage(stages));
    });
  } else if (typeof ctrl.subscribeStage === 'function') {
    ctrl.subscribeStage(function(meta, st) {
      if (meta && (meta.mode === 'full' || meta.mode === undefined)) {
        syncFullStage({ meta: meta, state: st });
      }
    });
  }
})();`;
