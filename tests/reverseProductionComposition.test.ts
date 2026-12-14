import { describe, expect, it } from 'vitest';
import { buildProductionComposition, duckSegments } from '../services/reverse/productionComposition';
import { stillMotionFrame } from '../services/reverse/stillMotion';
import { validateProductionSpec, type ProductionSpecV1 } from '../services/reverse/productionSpec';
import { normalizeRenderEngine, toProductionSpecV1 } from '../tools/iris/pipeline/render.js';

const spec: ProductionSpecV1 = {
  schemaVersion: 1,
  projectId: 'p<1>',
  sourceRevision: 0,
  output: { width: 1280, height: 720, fps: 30, durationFrames: 90 },
  shots: [
    { shotId: 'a', index: 1, startFrame: 0, durationFrames: 45, sourceType: 'imported', assetRef: 'static:still.png', locked: true, motion: { type: 'push', amount: 0.3, flash: true } },
    { shotId: 'b', index: 2, startFrame: 45, durationFrames: 45, sourceType: 'imported', assetRef: 'static:clip.mp4', locked: true },
  ],
  texts: [{ id: 't1', text: '截图进去 <b>&', startFrame: 0, durationFrames: 60, position: 'top', size: 72 }],
  captions: [{ id: 'c1', text: '一句话字幕', startFrame: 15, durationFrames: 45 }],
  audio: [
    { id: 'v', role: 'voice', src: 'static:voice.wav', startFrame: 15, durationFrames: 45, gainDb: 0 },
    { id: 'm', role: 'music', src: 'static:music.wav', startFrame: 0, gainDb: -6, duck: true },
  ],
  renderer: 'hyperframes',
};

const resolveSrc = (ref: string) => (ref.startsWith('static:') ? `assets/${ref.slice(7)}` : ref);

describe('ProductionSpec → HyperFrames composition', () => {
  it('emits the HyperFrames root + timed clips in seconds', () => {
    const html = buildProductionComposition(spec, { resolveSrc });
    expect(html).toMatch(/data-composition-id="production" data-start="0" data-duration="3" data-width="1280" data-height="720"/);
    expect(html).toMatch(/<img id="shot-a-img" src="assets\/still.png"/);
    expect(html).toMatch(/<video class="clip" id="shot-b-media" src="assets\/clip.mp4" data-start="1.5" data-duration="1.5"[^>]* muted playsinline/);
    expect(html).toMatch(/data-start="0.5" data-duration="1.5"[^>]*bottom:86px/);
    expect(html).toContain('截图进去 &lt;b&gt;&amp;');
    expect(html).toContain('<title>p&lt;1&gt;</title>');
  });

  it('ducks music by splitting it at voice boundaries (data-media-start keeps the music continuous)', () => {
    expect(duckSegments({ startFrame: 0 }, spec.audio!, 90)).toEqual([
      { startFrame: 0, frames: 15, ducked: false }, { startFrame: 15, frames: 45, ducked: true }, { startFrame: 60, frames: 30, ducked: false },
    ]);
    const audio = buildProductionComposition(spec, { resolveSrc }).match(/<audio[^>]*>/g)!;
    expect(audio).toEqual([
      '<audio id="audio-0-0" src="assets/voice.wav" data-start="0.5" data-duration="1.5" data-volume="1" data-track-index="4" data-role="voice" preload="auto">',
      '<audio id="audio-1-0" src="assets/music.wav" data-start="0" data-duration="0.5" data-volume="0.5012" data-track-index="5" data-role="music" preload="auto">',
      '<audio id="audio-1-1" src="assets/music.wav" data-start="0.5" data-duration="1.5" data-media-start="0.5" data-volume="0.1253" data-track-index="5" data-role="music" preload="auto">',
      '<audio id="audio-1-2" src="assets/music.wav" data-start="2" data-duration="1" data-media-start="2" data-volume="0.5012" data-track-index="5" data-role="music" preload="auto">',
    ]);
  });

  it('render mode carries no preview runtime (no rAF, no scripted media volume / currentTime)', () => {
    const render = buildProductionComposition(spec, { resolveSrc, mode: 'render' });
    expect(render).not.toMatch(/requestAnimationFrame|\.volume\s*=|currentTime|Date\.now|Math\.random/);
    const preview = buildProductionComposition(spec, { mode: 'preview' });
    expect(preview).toMatch(/iris-production-seek/);
    expect(preview).toMatch(/requestAnimationFrame/);
  });

  it('precomputes still-motion frames and the timeline seeks them deterministically', () => {
    const html = buildProductionComposition(spec, { resolveSrc, mode: 'render' });
    const doc = new DOMParser().parseFromString(html, 'text/html');
    document.body.innerHTML = doc.body.innerHTML;
    const script = doc.querySelector('script')!.textContent!;
    const fakeWindow: Record<string, unknown> = { performance, requestAnimationFrame: () => 0, cancelAnimationFrame: () => undefined, addEventListener: () => undefined };
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    new Function('window', 'document', script)(fakeWindow, document);
    const timeline = (fakeWindow.__timelines as Record<string, { seek: (t: number) => unknown; duration: () => number }>).production;
    expect(timeline.duration()).toBe(3);
    timeline.seek(20 / 30);
    const expected = stillMotionFrame(spec.shots[0].motion, 20, 45);
    const img = document.getElementById('shot-a-img')!;
    expect(img.style.transform).toContain(`scale(${Math.round(expected.scale * 1e5) / 1e5})`);
    timeline.seek(0);
    expect(document.getElementById('shot-a-flash')!.style.opacity).toBe('1');
  });

  it('scales the canvas for drafts and embeds the font', () => {
    const html = buildProductionComposition({ ...spec, font: { src: 'static:iris-font.ttf' } }, { resolveSrc, scale: 0.5 });
    expect(html).toMatch(/data-width="640" data-height="360"/);
    expect(html).toContain('@font-face { font-family: "IrisEmbedded"; src: url("assets/iris-font.ttf")');
  });
});

describe('pipeline engine names after dropping Remotion', () => {
  it('maps the old remotion engine to hyperframes and rejects unknown engines', () => {
    expect(normalizeRenderEngine(undefined)).toBe('ffmpeg');
    expect(normalizeRenderEngine('remotion')).toBe('hyperframes');
    expect(normalizeRenderEngine('hyperframes')).toBe('hyperframes');
    expect(() => normalizeRenderEngine('blender')).toThrow(/未知渲染引擎/);
  });

  it('new specs say hyperframes; legacy remotion specs still validate', () => {
    const v1 = toProductionSpecV1({ output: { width: 640, height: 360, fps: 30, durationMs: 1000 }, tracks: { visual: [{ id: 'v', artifactId: 'x', startMs: 0, durationMs: 1000 }], text: [], captions: [], audio: [] } }, 'r', (id: string) => `static:${id}`) as unknown as ProductionSpecV1;
    expect(v1.renderer).toBe('hyperframes');
    expect(validateProductionSpec(v1)).toEqual([]);
    expect(validateProductionSpec({ ...v1, renderer: 'remotion' })).toEqual([]);
    expect(validateProductionSpec({ ...v1, renderer: 'other' as never })).toContain('renderer 只支持 hyperframes（旧值 remotion 视同 hyperframes）');
  });
});
