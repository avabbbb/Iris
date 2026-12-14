// ProductionSpec → 合成用的纯函数（镜头素材类型、音量、闪避、文字版式）。HyperFrames 合成（productionComposition.ts）与测试共用。
// 相对导入带 .ts 后缀：Node 直接 import 这个文件（tools/iris/pipeline/render.js → productionComposition.ts）。
import type { ProductionSpecV1 } from './productionSpec.ts';
import type { StillMotion } from './stillMotion.ts';

export type PreviewAssetKind = 'video' | 'image' | 'placeholder';

const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogv)(?:[?#]|$)/i;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|bmp|svg)(?:[?#]|$)/i;

export function previewAssetKind(assetRef?: string): PreviewAssetKind {
  if (!assetRef) return 'placeholder';
  if (VIDEO_EXT.test(assetRef)) return 'video';
  if (IMAGE_EXT.test(assetRef)) return 'image';
  return 'placeholder';
}

export interface PreviewSequence {
  shotId: string;
  index: number;
  from: number;
  durationInFrames: number;
  kind: PreviewAssetKind;
  src?: string;
  label?: string;
  motion?: StillMotion;
}

/** 每个镜头一个 Sequence；没有可定位素材时给占位，不伪造画面。 */
export function toPreviewSequences(
  spec: ProductionSpecV1,
  labels: Readonly<Record<string, string | undefined>> = {},
): PreviewSequence[] {
  return spec.shots.map(shot => ({
    shotId: shot.shotId,
    index: shot.index,
    from: shot.startFrame,
    durationInFrames: shot.durationFrames,
    kind: previewAssetKind(shot.assetRef),
    ...(shot.assetRef ? { src: shot.assetRef } : {}),
    ...(labels[shot.shotId] ? { label: labels[shot.shotId] } : {}),
    ...(shot.motion ? { motion: shot.motion } : {}),
  }));
}

/** Node 渲染时本地素材被链接进合成工程的 assets/ 目录，引用写成 `static:<文件名>`。 */
export const STATIC_ASSET_PREFIX = 'static:';

export function isStaticAssetRef(src: string) {
  return src.startsWith(STATIC_ASSET_PREFIX);
}

export function dbToLinearVolume(gainDb: number) {
  // 与旧 Remotion 引擎保持一致：正增益封顶到 1（HyperFrames 的 data-volume 支持到 +12 dB，需要时再放开）。
  return Math.min(1, Math.max(0, 10 ** (gainDb / 20)));
}

/** music 在任意 voice 出声的帧闪避到 25%（与 ffmpeg sidechain 的方向一致，力度是固定值）。 */
export const MUSIC_DUCK_FACTOR = 0.25;

export function voiceActiveAt(frame: number, audio: ReadonlyArray<{ role: string; startFrame: number; durationFrames?: number }>, totalFrames: number) {
  return audio.some(clip => clip.role === 'voice'
    && frame >= clip.startFrame
    && frame < clip.startFrame + (clip.durationFrames ?? totalFrames - clip.startFrame));
}

/** 文字层与字幕的版式：与 ffmpeg 引擎同一套比例（top 10%、bottom 底边 78%、字幕底边 88%）。 */
export function overlayLayout(position: 'top' | 'center' | 'bottom', height: number) {
  if (position === 'top') return { top: Math.round(height * 0.10) };
  if (position === 'bottom') return { bottom: Math.round(height * 0.22) };
  return { top: '50%', transform: 'translateY(-50%)' } as const;
}

/** overlayLayout 的 CSS 文本（合成 HTML 用）。 */
export function overlayLayoutCss(position: 'top' | 'center' | 'bottom', height: number): string {
  const layout = overlayLayout(position, height) as Record<string, string | number>;
  return Object.entries(layout).map(([key, value]) => `${key}:${typeof value === 'number' ? `${value}px` : value};`).join('');
}
