// 首页项目预览 = 画布小地图（2026-12-04 用户：「学习一下 TapNow，小地图但是展示了节点连线更具体和细节」）。
// 纯计算层（miniPreviewPlan.ts）：把一张画布的节点 / 连线按真实位置等比缩进一个固定的盒子（contain + 留白，不裁切），
// 给出每个节点的圆角矩形、要显示的缩略图（图片 / 视频封面帧）、文字节点的几行摘录、连线的贝塞尔路径。
// 渲染在 CanvasMiniPreview.tsx（静态 SVG，不挂载真画布）；这里不碰 store、不读媒体。
import type { WorkflowArtifactRef, WorkflowConnection, WorkflowNode } from '../workflow/types';

export type MiniPreviewVariant = 'hero' | 'tile' | 'backdrop';

export interface MiniPreviewBox {
  /** 盒子尺寸（SVG viewBox 单位，≈ 显示像素）。 */
  width: number;
  height: number;
  /** 四周留白（占短边的比例）。 */
  pad: number;
  /** 最多画几个节点（大图按面积留最大的）；其余只计数。 */
  maxNodes: number;
  /** 最多几个节点读缩略图（按面积从大到小）；其余画成安静的色块。 */
  maxThumbs: number;
  /** 文字节点画不画摘录（小格看不清，不画）。 */
  text: boolean;
  /** 单个小节点不放大到糊：最大缩放。 */
  maxScale: number;
  /** 节点圆角（盒子单位）。 */
  radius: number;
  /** 点阵间距（盒子单位）。 */
  grid: number;
}

/** 盒子比例跟卡片一致：首页大卡 16:9，「最近」小格 148×92。 */
export const MINI_PREVIEW_BOX: Record<MiniPreviewVariant, MiniPreviewBox> = {
  hero: { width: 640, height: 360, pad: 0.1, maxNodes: 160, maxThumbs: 60, text: true, maxScale: 1.25, radius: 8, grid: 20 },
  tile: { width: 148, height: 92, pad: 0.12, maxNodes: 40, maxThumbs: 12, text: false, maxScale: 0.6, radius: 3, grid: 9 },
  backdrop: { width: 640, height: 360, pad: 0.02, maxNodes: 40, maxThumbs: 8, text: false, maxScale: 2, radius: 8, grid: 0 },
};

export interface MiniPreviewMedia {
  type: 'image' | 'video';
  storageKey?: string;
  href?: string;
  artifactRef?: WorkflowArtifactRef;
  posterStorageKey?: string;
  poster?: string;
}

export interface MiniPreviewNode {
  id: string;
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  title: string;
  /** 有缩略图要画（图片，或视频的封面帧 / 首帧）。 */
  media?: MiniPreviewMedia;
  /** 节点在画布上原地调过的色（用户自己的图片调色）；新手示例的节点永远没有（logo 原样显示）。 */
  filters?: Record<string, unknown>;
  /** 示例节点（metadata.sampleRole）：logo 原画原样显示，不加任何滤镜。 */
  sample: boolean;
  /** 同一节点里的候选（metadata.alternates，画布上是斜叠卡）：在节点后面叠出 0–2 张纸边。 */
  stack: number;
  /** 文字节点的摘录（最多 3 行）。 */
  lines?: string[];
  /** 正在生成 / 导入（画布上是骨架）：画成虚线框。 */
  pending: boolean;
}

export interface MiniPreviewEdge {
  id: string;
  d: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
}

export interface MiniPreviewPlan {
  width: number;
  height: number;
  scale: number;
  nodes: MiniPreviewNode[];
  edges: MiniPreviewEdge[];
  /** 画布上可见节点的总数（含没画出来的）。 */
  total: number;
  empty: boolean;
}

export interface MiniPreviewGraph {
  nodes: readonly WorkflowNode[];
  connections?: readonly WorkflowConnection[];
}

function nodeMedia(node: WorkflowNode): MiniPreviewMedia | undefined {
  if (node.type !== 'image' && node.type !== 'video') return undefined;
  const meta = node.metadata || {};
  if (meta.status === 'error' || meta.status === 'loading' || meta.uploading) return undefined;
  if (!(meta.storageKey || meta.href || meta.artifactRef || meta.posterStorageKey || meta.poster)) return undefined;
  return {
    type: node.type === 'video' ? 'video' : 'image',
    storageKey: meta.storageKey,
    href: meta.href,
    artifactRef: meta.artifactRef,
    posterStorageKey: meta.posterStorageKey,
    poster: meta.poster,
  };
}

function nodeText(node: WorkflowNode): string {
  const meta = node.metadata || {};
  const raw = (typeof meta.content === 'string' && meta.content.trim()) || (typeof meta.prompt === 'string' && meta.prompt.trim()) || '';
  return raw.replace(/\s+/g, ' ').trim();
}

/** 粗略按字宽折行（CJK 算 1，拉丁算 0.55），最多 maxLines 行，末行超出加 …。 */
export function wrapMiniText(text: string, charsPerLine: number, maxLines: number): string[] {
  if (!text || charsPerLine < 2 || maxLines < 1) return [];
  const lines: string[] = [];
  let line = '';
  let width = 0;
  const chars = Array.from(text);
  for (let index = 0; index < chars.length; index += 1) {
    const ch = chars[index];
    const cw = /[\u2E80-\uFFFF]/.test(ch) ? 1 : 0.55;
    if (width + cw > charsPerLine) {
      lines.push(line);
      if (lines.length === maxLines) {
        const last = Array.from(lines[maxLines - 1]);
        lines[maxLines - 1] = last.slice(0, Math.max(1, last.length - 1)).join('').trimEnd() + '…';
        return lines;
      }
      line = '';
      width = 0;
      if (ch === ' ') continue;
    }
    line += ch;
    width += cw;
  }
  if (line) lines.push(line);
  return lines;
}

/** 和画布同一条连线（WorkflowConnections.connectionPath）：右边缘中点 → 左边缘中点的水平 S 形贝塞尔。 */
export function miniEdgePath(from: { x: number; y: number; w: number; h: number }, to: { x: number; y: number; w: number; h: number }, scale: number) {
  const start = { x: from.x + from.w, y: from.y + from.h / 2 };
  const end = { x: to.x, y: to.y + to.h / 2 };
  const curve = Math.max(Math.abs(end.x - start.x) * 0.5, 50 * scale);
  const r = (value: number) => Math.round(value * 10) / 10;
  return {
    d: `M ${r(start.x)} ${r(start.y)} C ${r(start.x + curve)} ${r(start.y)}, ${r(end.x - curve)} ${r(end.y)}, ${r(end.x)} ${r(end.y)}`,
    from: { x: r(start.x), y: r(start.y) },
    to: { x: r(end.x), y: r(end.y) },
  };
}

/**
 * 画布 → 小地图。只画顶层、可见的节点（子画布里的节点不在顶层画布上）。范围 = 全部这些节点的包围盒，
 * 等比缩进盒子（四周留白、居中，不裁切）；节点太多时按面积留最大的 maxNodes 个，缩略图只给最大的 maxThumbs 个。
 */
export function planCanvasMiniPreview(graph: MiniPreviewGraph, variant: MiniPreviewVariant = 'hero'): MiniPreviewPlan {
  const box = MINI_PREVIEW_BOX[variant];
  const visible = (graph.nodes || []).filter(node => node.isVisible !== false && !node.parentId
    && Number.isFinite(node.position?.x) && Number.isFinite(node.position?.y) && node.width > 0 && node.height > 0);
  if (!visible.length) return { width: box.width, height: box.height, scale: 1, nodes: [], edges: [], total: 0, empty: true };

  const minX = Math.min(...visible.map(node => node.position.x));
  const minY = Math.min(...visible.map(node => node.position.y));
  const maxX = Math.max(...visible.map(node => node.position.x + node.width));
  const maxY = Math.max(...visible.map(node => node.position.y + node.height));
  const pad = Math.min(box.width, box.height) * box.pad;
  const spanW = Math.max(1, maxX - minX);
  const spanH = Math.max(1, maxY - minY);
  const scale = Math.min((box.width - pad * 2) / spanW, (box.height - pad * 2) / spanH, box.maxScale);
  const offsetX = (box.width - spanW * scale) / 2;
  const offsetY = (box.height - spanH * scale) / 2;

  const byArea = [...visible].sort((a, b) => b.width * b.height - a.width * a.height);
  const kept = new Set(byArea.slice(0, box.maxNodes).map(node => node.id));
  const thumbs = new Set(byArea.filter(node => nodeMedia(node)).slice(0, box.maxThumbs).map(node => node.id));

  const nodes: MiniPreviewNode[] = [];
  // 保持画布上的叠放顺序（数组靠后的在上面）。
  for (const node of visible) {
    if (!kept.has(node.id)) continue;
    const w = Math.max(2, node.width * scale);
    const h = Math.max(2, node.height * scale);
    const x = offsetX + (node.position.x - minX) * scale;
    const y = offsetY + (node.position.y - minY) * scale;
    const meta = node.metadata || {};
    const sample = Boolean(meta.sampleRole);
    const media = thumbs.has(node.id) ? nodeMedia(node) : undefined;
    const text = box.text && !media && h >= 28 && w >= 48 ? nodeText(node) : '';
    const fontSize = MINI_TEXT_SIZE;
    const lines = text ? wrapMiniText(text, Math.floor((w - 12) / fontSize), Math.max(1, Math.min(3, Math.floor((h - 10) / (fontSize * 1.45))))) : undefined;
    const filters = !sample && media?.type === 'image' && meta.filters && Object.keys(meta.filters).length ? { ...meta.filters } as Record<string, unknown> : undefined;
    nodes.push({
      id: node.id,
      type: node.type,
      x: round(x), y: round(y), w: round(w), h: round(h),
      r: Math.min(box.radius, w / 4, h / 4),
      title: node.title || '',
      ...(media ? { media } : {}),
      ...(filters ? { filters } : {}),
      sample,
      stack: Math.min(2, Array.isArray(meta.alternates) ? meta.alternates.length : 0),
      ...(lines?.length ? { lines } : {}),
      pending: meta.status === 'loading' || Boolean(meta.uploading),
    });
  }

  const placed = new Map(nodes.map(node => [node.id, node]));
  const edges: MiniPreviewEdge[] = [];
  for (const connection of graph.connections || []) {
    if (edges.length >= box.maxNodes * 2) break;
    const from = placed.get(connection.fromNodeId);
    const to = placed.get(connection.toNodeId);
    if (!from || !to || from === to) continue;
    edges.push({ id: connection.id, ...miniEdgePath(from, to, scale) });
  }
  return { width: box.width, height: box.height, scale, nodes, edges, total: visible.length, empty: false };
}

/** 文字摘录字号（盒子单位）：大卡 640 宽显示时 ≈ 11–12px。 */
export const MINI_TEXT_SIZE = 11;

function round(value: number) {
  return Math.round(value * 10) / 10;
}
