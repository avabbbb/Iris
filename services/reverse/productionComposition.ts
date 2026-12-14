// ProductionSpec V1 → HyperFrames 合成（HTML）。视频复刻的预览与 Node 成片读同一份合成，替代原来的 Remotion 组件。
// - 时间都由 data-* 表达（秒）：镜头 <video>/<img>/占位、文字层、字幕、<audio>（data-media-start / data-volume）。
//   HyperFrames 渲染时由它的运行时负责媒体的播放与定位，FFmpeg 按 data-* 混音。
// - 图片运镜（推拉摇移震、闪白）在生成时逐帧预算成表（stillMotionFrame），合成里的暂停时间线
//   window.__timelines.production 按帧号查表，没有 Date / rAF / 随机数，同一帧永远同一画面。
// - 音乐闪避：按人声出声区间把音乐切成若干段，每段一个 <audio>（data-media-start 续接、data-volume 降到 25%），
//   等价于原 Remotion 组件的逐帧音量。
// - 预览模式（mode=preview，没有 HyperFrames 运行时）：脚本自己按 seek 显隐片段并同步 <video>/<audio> 的 currentTime，
//   父窗口用 postMessage {type:'iris-production-seek'|'iris-production-play'|'iris-production-pause'} 驱动。
// 本文件只用可擦除的 TS 语法、相对导入带 .ts 后缀：Node ≥ 22.18 能直接 import（tools/iris/pipeline/render.js 用它）。
import { stillMotionFrame } from './stillMotion.ts';
import type { ProductionSpecV1 } from './productionSpec.ts';
import { MUSIC_DUCK_FACTOR, dbToLinearVolume, overlayLayoutCss, previewAssetKind, voiceActiveAt } from './productionAdapter.ts';

export const PRODUCTION_COMPOSITION_ID = 'production';
export const PRODUCTION_FONT_STACK = '"Noto Sans CJK SC", "Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
export const EMBEDDED_FONT_FAMILY = 'IrisEmbedded';

export interface ProductionCompositionOptions {
  /** 镜头描述（shotId → 文字），画在镜头底部。 */
  labels?: Readonly<Record<string, string | undefined>>;
  language?: 'zho' | 'en';
  /** 把 spec 里的引用（artifactId / 路径 / `static:` / URL）变成合成能加载的 URL；缺省原样使用。 */
  resolveSrc?: (ref: string) => string;
  /** preview：自带播放 / 定位 / 媒体同步；render：交给 HyperFrames 运行时。 */
  mode?: 'preview' | 'render';
  /** 输出缩放（draft 用）：只改画面像素，帧与时间不变。 */
  scale?: number;
}

const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const sec = (frames: number, fps: number) => String(Math.round((frames / fps) * 1e6) / 1e6);
const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const SAFE_COLOR = /^(#[0-9a-fA-F]{3,8}|rgba?\([\d\s.,%]+\)|[a-zA-Z]{3,20})$/;
const cssColor = (value: string | undefined, fallback: string) => (value && SAFE_COLOR.test(value) ? value : fallback);
const cssUrl = (value: string) => value.replace(/["\\\n\r]/g, encodeURIComponent);

/** 音乐按人声区间切段：返回 [起帧, 帧数, 是否闪避]。 */
export function duckSegments(clip: { startFrame: number; durationFrames?: number }, audio: ReadonlyArray<{ role: string; startFrame: number; durationFrames?: number }>, totalFrames: number) {
  const end = Math.min(totalFrames, clip.startFrame + (clip.durationFrames ?? totalFrames - clip.startFrame));
  const segments: Array<{ startFrame: number; frames: number; ducked: boolean }> = [];
  for (let frame = clip.startFrame; frame < end; frame += 1) {
    const ducked = voiceActiveAt(frame, audio, totalFrames);
    const last = segments[segments.length - 1];
    if (last && last.ducked === ducked) last.frames += 1;
    else segments.push({ startFrame: frame, frames: 1, ducked });
  }
  return segments;
}

export function buildProductionComposition(spec: ProductionSpecV1, options: ProductionCompositionOptions = {}): string {
  const { fps, durationFrames } = spec.output;
  const scale = options.scale && options.scale > 0 && options.scale <= 1 ? options.scale : 1;
  const width = Math.max(2, Math.round((spec.output.width * scale) / 2) * 2);
  const height = Math.max(2, Math.round((spec.output.height * scale) / 2) * 2);
  const unit = height / 1080;
  const resolve = (ref: string) => (options.resolveSrc ? options.resolveSrc(ref) : ref);
  const language = options.language ?? 'zho';
  const mode = options.mode ?? 'render';
  const fontFamily = spec.font?.src ? `"${EMBEDDED_FONT_FAMILY}", ${PRODUCTION_FONT_STACK}` : PRODUCTION_FONT_STACK;
  const duration = sec(durationFrames, fps);
  const parts: string[] = [];
  const motionTables: Record<string, number[][]> = {};
  let track = 0;

  for (const shot of spec.shots) {
    const kind = previewAssetKind(shot.assetRef);
    const timing = `data-start="${sec(shot.startFrame, fps)}" data-duration="${sec(shot.durationFrames, fps)}"`;
    const id = `shot-${shot.shotId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const box = 'position:absolute;inset:0;width:100%;height:100%;';
    if (kind === 'video' && shot.assetRef) {
      parts.push(`<div class="clip" id="${id}" ${timing} data-track-index="${track}" style="${box}background:#111114;overflow:hidden;z-index:1">`
        + `<video class="clip" id="${id}-media" src="${esc(resolve(shot.assetRef))}" ${timing} data-track-index="${track}" muted playsinline preload="auto" style="${box}object-fit:cover"></video></div>`);
    } else if (kind === 'image' && shot.assetRef) {
      const motion = shot.motion;
      if (motion && (motion.type !== 'none' || motion.flash)) {
        motionTables[id] = Array.from({ length: shot.durationFrames }, (_, frame) => {
          const state = stillMotionFrame(motion, frame, shot.durationFrames);
          return [state.scale, state.x, state.y, state.rotate, state.flash].map(value => Math.round(value * 1e5) / 1e5);
        });
      }
      const first = motionTables[id]?.[0];
      const transform = first ? `transform:translate(${first[1]}%, ${first[2]}%) scale(${first[0]}) rotate(${first[3]}deg);` : '';
      parts.push(`<div class="clip" id="${id}" ${timing} data-track-index="${track}" style="${box}background:#111114;overflow:hidden;z-index:1">`
        + `<img id="${id}-img" src="${esc(resolve(shot.assetRef))}" alt="" style="${box}object-fit:cover;transform-origin:50% 50%;${transform}">`
        + `<div id="${id}-flash" style="${box}background:#ffffff;opacity:${first ? first[4] : 0}"></div></div>`);
    } else {
      parts.push(`<div class="clip" id="${id}" ${timing} data-track-index="${track}" style="${box}background:#111114;display:flex;align-items:center;justify-content:center;color:#8a8a92;font-size:${Math.round(28 * unit)}px;font-family:${esc(fontFamily)};z-index:1">`
        + `${esc(language === 'zho' ? `镜头 ${shot.index} · 待生成` : `Shot ${shot.index} · pending`)}</div>`);
    }
    const label = options.labels?.[shot.shotId];
    if (label) {
      parts.push(`<div class="clip" ${timing} data-track-index="${track + 1}" style="position:absolute;left:${Math.round(24 * unit)}px;right:${Math.round(24 * unit)}px;bottom:${Math.round(24 * unit)}px;padding:${Math.round(10 * unit)}px ${Math.round(14 * unit)}px;border-radius:${Math.round(8 * unit)}px;background:rgba(0,0,0,0.55);color:#f2f2f4;font-size:${Math.round(20 * unit)}px;font-family:${esc(fontFamily)};white-space:pre-wrap;z-index:2">${esc(label)}</div>`);
    }
  }
  track += 2;

  for (const text of spec.texts ?? []) {
    const size = Math.round((text.size ?? 64) * unit);
    const layout = overlayLayoutCss(text.position, height);
    const shadow = `0 0 ${Math.max(1, Math.round(3 * unit))}px rgba(0,0,0,0.6), 0 ${Math.round(2 * unit)}px ${Math.round(6 * unit)}px rgba(0,0,0,0.45)`;
    parts.push(`<div class="clip" data-start="${sec(text.startFrame, fps)}" data-duration="${sec(text.durationFrames, fps)}" data-track-index="${track}" style="position:absolute;left:5%;right:5%;${layout}text-align:center;color:${cssColor(text.color, '#ffffff')};font-size:${size}px;line-height:1.25;font-family:${esc(fontFamily)};font-weight:600;white-space:pre-wrap;text-shadow:${shadow};z-index:3">${esc(text.text)}</div>`);
  }
  track += 1;
  for (const caption of spec.captions ?? []) {
    parts.push(`<div class="clip" data-start="${sec(caption.startFrame, fps)}" data-duration="${sec(caption.durationFrames, fps)}" data-track-index="${track}" style="position:absolute;left:6%;right:6%;bottom:${Math.round(height * 0.12)}px;display:flex;justify-content:center;z-index:4">`
      + `<span style="padding:${Math.round(8 * unit)}px ${Math.round(14 * unit)}px;background:rgba(0,0,0,0.55);color:#ffffff;font-size:${Math.round(44 * unit)}px;line-height:1.3;text-align:center;font-family:${esc(fontFamily)};white-space:pre-wrap">${esc(caption.text)}</span></div>`);
  }
  track += 1;
  const audio = spec.audio ?? [];
  audio.forEach((clip, index) => {
    const base = dbToLinearVolume(clip.gainDb);
    const src = esc(resolve(clip.src));
    const ducks = clip.role === 'music' && clip.duck !== false && audio.some(item => item.role === 'voice');
    const segments = ducks ? duckSegments(clip, audio, durationFrames) : [{ startFrame: clip.startFrame, frames: clip.durationFrames ?? 0, ducked: false }];
    segments.forEach((segment, part) => {
      const volume = Math.round(base * (segment.ducked ? MUSIC_DUCK_FACTOR : 1) * 1e4) / 1e4;
      const durationAttr = segment.frames > 0 ? ` data-duration="${sec(segment.frames, fps)}"` : '';
      const mediaStart = segment.startFrame - clip.startFrame;
      parts.push(`<audio id="audio-${index}-${part}" src="${src}" data-start="${sec(segment.startFrame, fps)}"${durationAttr}${mediaStart > 0 ? ` data-media-start="${sec(mediaStart, fps)}"` : ''} data-volume="${volume}" data-track-index="${track + index}" data-role="${clip.role}" preload="auto"></audio>`);
    });
  });

  const fontFace = spec.font?.src ? `@font-face { font-family: "${EMBEDDED_FONT_FAMILY}"; src: url("${cssUrl(resolve(spec.font.src))}"); font-display: block; }` : '';
  const runtime = { fps, durationFrames, motion: motionTables, preview: mode === 'preview' };
  // 预览专用代码只在 mode=preview 时写进 HTML：渲染用的合成里没有 rAF / 媒体 currentTime / volume 脚本，
  // HyperFrames 因而按 data-* 混音（data-volume 生效），也不会因 rAF 退回截图模式。
  const preview = mode === 'preview';
  const previewFunctions = preview ? `  function inWindow(el, t) {
    var start = Number(el.getAttribute('data-start')) || 0;
    var dur = el.hasAttribute('data-duration') ? Number(el.getAttribute('data-duration')) : Infinity;
    return t >= start - 1e-6 && t < start + dur - 1e-6;
  }
  // 预览模式没有 HyperFrames 运行时：自己显隐片段、同步媒体。渲染模式下这些交给运行时。
  function applyPreview(t, sync) {
    if (!cfg.preview) return;
    var clips = root.querySelectorAll('[data-start]');
    for (var i = 0; i < clips.length; i += 1) {
      var el = clips[i];
      var on = inWindow(el, t);
      if (el.tagName === 'AUDIO' || el.tagName === 'VIDEO') {
        var local = t - (Number(el.getAttribute('data-start')) || 0) + (Number(el.getAttribute('data-media-start')) || 0);
        if (el.tagName === 'AUDIO') el.volume = Math.min(1, Number(el.getAttribute('data-volume') || 1));
        if (!on) { if (!el.paused) el.pause(); continue; }
        if (sync || Math.abs(el.currentTime - local) > 0.25) { try { el.currentTime = Math.max(0, local); } catch (e) { /* not ready */ } }
        if (playing && el.paused) { var p = el.play(); if (p && p.catch) p.catch(function () {}); }
        if (!playing && !el.paused) el.pause();
      } else {
        el.style.visibility = on ? 'visible' : 'hidden';
      }
    }
  }
  function notify() { if (cfg.preview && window.parent && window.parent !== window) window.parent.postMessage({ type: 'iris-production-time', time: current, frame: frameAt(current), playing: playing }, '*'); }
` : '';
  const previewTick = preview ? `  function tick(now) {
    if (!playing) return;
    var t = clock.from + (now - clock.at) / 1000;
    if (t >= cfg.durationFrames / cfg.fps) { seek(cfg.durationFrames / cfg.fps); timeline.pause(); notify(); return; }
    seek(t, false);
    notify();
    clock.raf = window.requestAnimationFrame(tick);
  }
` : '';
  const previewPlay = preview ? "if (playing) return timeline; playing = true; clock = { from: current >= cfg.durationFrames / cfg.fps ? 0 : current, at: window.performance.now(), raf: 0 }; seek(clock.from, true); clock.raf = window.requestAnimationFrame(tick);" : '';
  const previewPause = preview ? 'playing = false; if (clock && clock.raf) window.cancelAnimationFrame(clock.raf); applyPreview(current, false);' : '';
  const previewApply = preview ? 'applyPreview(current, sync !== false);' : '';
  const previewListener = preview ? `  if (cfg.preview) {
    window.addEventListener('message', function (event) {
      var data = event.data;
      if (!data || typeof data.type !== 'string') return;
      if (data.type === 'iris-production-seek') { timeline.seek(typeof data.frame === 'number' ? data.frame / cfg.fps : data.time); notify(); }
      else if (data.type === 'iris-production-play') { timeline.play(); notify(); }
      else if (data.type === 'iris-production-pause') { timeline.pause(); notify(); }
    });
    notify();
  }
` : '';

  return `<!doctype html>
<html lang="${language === 'zho' ? 'zh' : 'en'}">
<head>
<meta charset="utf-8">
<title>${esc(spec.projectId || 'production')}</title>
<style>
  ${fontFace}
  html, body { margin: 0; padding: 0; width: ${width}px; height: ${height}px; overflow: hidden; background: #0b0b0c; }
  #${PRODUCTION_COMPOSITION_ID} { position: relative; overflow: hidden; width: ${width}px; height: ${height}px; background: #0b0b0c; isolation: isolate; }
</style>
</head>
<body>
<div id="${PRODUCTION_COMPOSITION_ID}" data-composition-id="${PRODUCTION_COMPOSITION_ID}" data-start="0" data-duration="${duration}" data-width="${width}" data-height="${height}" data-fps="${fps}" data-generator="iris-production">
${parts.join('\n')}
</div>
<script>
(function () {
  var cfg = ${scriptJson(runtime)};
  var root = document.getElementById(${scriptJson(PRODUCTION_COMPOSITION_ID)});
  var current = 0;
  var playing = false;
  var clock = null;
  function frameAt(t) { return Math.max(0, Math.min(cfg.durationFrames - 1, Math.floor(t * cfg.fps + 1e-7))); }
  function applyMotion(t) {
    var frame = frameAt(t);
    Object.keys(cfg.motion).forEach(function (id) {
      var host = document.getElementById(id);
      if (!host) return;
      var local = frame - Math.round(Number(host.getAttribute('data-start')) * cfg.fps);
      var table = cfg.motion[id];
      var row = table[Math.max(0, Math.min(table.length - 1, local))];
      var img = document.getElementById(id + '-img');
      var flash = document.getElementById(id + '-flash');
      if (img) img.style.transform = 'translate(' + row[1] + '%, ' + row[2] + '%) scale(' + row[0] + ') rotate(' + row[3] + 'deg)';
      if (flash) flash.style.opacity = String(row[4]);
    });
  }
${previewFunctions}  function seek(t, sync) {
    var n = Number(t);
    current = Math.max(0, Math.min(cfg.durationFrames / cfg.fps, isFinite(n) ? n : 0));
    applyMotion(current);
    ${previewApply}
    return timeline;
  }
${previewTick}  var timeline = {
    duration: function () { return cfg.durationFrames / cfg.fps; },
    time: function () { return current; },
    seek: function (t) { return seek(t, true); },
    play: function () { ${previewPlay} return timeline; },
    pause: function () { ${previewPause} return timeline; },
    timeScale: function () { return timeline; },
    totalDuration: function () { return cfg.durationFrames / cfg.fps; }
  };
  window.__timelines = window.__timelines || {};
  window.__timelines[${scriptJson(PRODUCTION_COMPOSITION_ID)}] = timeline;
  seek(0, true);
${previewListener}})();
</script>
</body>
</html>
`;
}
