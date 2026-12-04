// 首页项目预览：画布小地图（参考 TapNow 首页——真实节点位置、缩略图、圆角节点框、连线与端口点、点阵底）。
// 静态 SVG：不挂载真画布、不播视频；计划由 planCanvasMiniPreview 算，按图 memo；缩略图进入视野才读（IntersectionObserver）。
// 示例节点（sampleRole）的图原样显示，不加任何 filter（用户规则：奶蛙 logo 只用原画）。
import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { buildCssFilter } from '../ImageFilterPanel';
import { useWorkflowMediaUrl } from '../workflow/media';
import type { ImageFilters } from '../../types';
import { MINI_PREVIEW_BOX, MINI_TEXT_SIZE, planCanvasMiniPreview, type MiniPreviewGraph, type MiniPreviewNode, type MiniPreviewVariant } from './miniPreviewPlan';

function useInView<T extends Element>(): [React.RefObject<T>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !ref.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setSeen(true); observer.disconnect(); }
    }, { rootMargin: '200px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [seen]);
  return [ref as React.RefObject<T>, seen];
}

/** 一个节点的缩略图：图片原图；视频用封面帧，没有封面才放一个静音、不自动播放的 <video>（只取首帧）。 */
function MiniThumb({ node, clipId }: { node: MiniPreviewNode; clipId: string }) {
  const media = node.media!;
  const usePoster = media.type === 'video' && Boolean(media.posterStorageKey || media.poster);
  const source = useWorkflowMediaUrl(
    usePoster ? media.posterStorageKey : media.storageKey,
    usePoster ? media.poster : media.href,
    usePoster ? undefined : media.artifactRef,
    { generated: Boolean(media.artifactRef) },
  );
  if (!source.url) return null;
  // 用户自己在画布上调过色的图照样显示调过的样子；示例节点没有 filters（planCanvasMiniPreview 不给）。
  const filter = node.filters && !node.sample ? buildCssFilter(node.filters as Partial<ImageFilters>) : '';
  if (media.type === 'video' && !usePoster) {
    return (
      <foreignObject x={node.x} y={node.y} width={node.w} height={node.h} clipPath={`url(#${clipId})`}>
        <video className={'iris-mm__video'} src={source.url} muted playsInline preload={'metadata'} aria-hidden={'true'} />
      </foreignObject>
    );
  }
  return (
    <image
      className={'iris-mm__img'}
      href={source.url}
      x={node.x}
      y={node.y}
      width={node.w}
      height={node.h}
      preserveAspectRatio={'xMidYMid slice'}
      clipPath={`url(#${clipId})`}
      data-sample={node.sample ? 'true' : undefined}
      style={filter ? { filter } : undefined}
    />
  );
}

function MiniNode({ node, clipId, thumbs, variant }: { node: MiniPreviewNode; clipId: string; thumbs: boolean; variant: MiniPreviewVariant }) {
  const stack = Array.from({ length: node.stack }, (_, index) => index + 1);
  const offset = variant === 'tile' ? 2 : 5;
  return (
    <g className={'iris-mm__node'} data-type={node.type} data-node-id={node.id} data-media={node.media ? 'true' : undefined} data-pending={node.pending ? 'true' : undefined}>
      {stack.reverse().map(level => (
        <rect key={level} className={'iris-mm__stack'} x={node.x + level * offset} y={node.y - level * offset} width={node.w} height={node.h} rx={node.r} />
      ))}
      <rect className={'iris-mm__box'} x={node.x} y={node.y} width={node.w} height={node.h} rx={node.r} />
      {node.media && thumbs ? <MiniThumb node={node} clipId={clipId} /> : null}
      {node.lines?.map((line, index) => (
        <text key={index} className={'iris-mm__text'} x={node.x + 6} y={node.y + 6 + MINI_TEXT_SIZE * (index + 1) * 1.3} fontSize={MINI_TEXT_SIZE}>{line}</text>
      ))}
      {node.type === 'text' && node.lines?.length ? <rect className={'iris-mm__text-rule'} x={node.x} y={node.y + node.r} width={1.5} height={Math.max(0, node.h - node.r * 2)} /> : null}
      {node.type === 'video' && !node.media && variant === 'hero' && node.w >= 40 && node.h >= 30 ? (
        // 还没有成片的视频节点：右上角一个小播放三角，读得出「这是视频」。
        <path className={'iris-mm__glyph'} d={`M ${node.x + node.w - 18} ${node.y + 8} l 9 5.5 l -9 5.5 z`} />
      ) : null}
      {/* 描边画在缩略图上面：hairline 圆角框，图不会盖住边。 */}
      <rect className={'iris-mm__frame'} x={node.x} y={node.y} width={node.w} height={node.h} rx={node.r} />
    </g>
  );
}

export interface CanvasMiniPreviewProps {
  graph: MiniPreviewGraph;
  variant?: MiniPreviewVariant;
  /** 读屏标签（如「示例 · 用奶蛙做一个 LOGO 的画布预览，4 个节点」）；给 aria-hidden 时不填。 */
  label?: string;
  emptyLabel?: { title: string; note?: string };
  className?: string;
}

/**
 * 画布小地图。盒子比例固定（大卡 16:9，小格 148×92），SVG viewBox 等比缩放，所以 375–1920 宽都不变形。
 * 'backdrop' 变体只给首页背景用：只画有缩略图的节点块（交给 CSS 模糊），没有点阵、连线和文字。
 */
export const CanvasMiniPreview = memo(function CanvasMiniPreview({ graph, variant = 'hero', label, emptyLabel, className }: CanvasMiniPreviewProps) {
  const plan = useMemo(() => planCanvasMiniPreview(graph, variant), [graph.nodes, graph.connections, variant]); // eslint-disable-line react-hooks/exhaustive-deps
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [ref, inView] = useInView<HTMLDivElement>();
  const box = MINI_PREVIEW_BOX[variant];
  const backdrop = variant === 'backdrop';
  const nodes = backdrop ? plan.nodes.filter(node => node.media) : plan.nodes;
  return (
    <div
      ref={ref}
      className={'iris-mm iris-mm--' + variant + (className ? ' ' + className : '')}
      data-testid={'canvas-mini-preview'}
      data-variant={variant}
      data-empty={plan.empty ? 'true' : 'false'}
      data-nodes={plan.nodes.length}
      data-edges={plan.edges.length}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : 'true'}
    >
      <svg className={'iris-mm__svg'} viewBox={`0 0 ${plan.width} ${plan.height}`} preserveAspectRatio={'xMidYMid meet'} aria-hidden={'true'} focusable={'false'}>
        <defs>
          {box.grid > 0 && (
            <pattern id={`${uid}-grid`} width={box.grid} height={box.grid} patternUnits={'userSpaceOnUse'}>
              <circle className={'iris-mm__dot'} cx={box.grid / 2} cy={box.grid / 2} r={variant === 'tile' ? 0.6 : 1} />
            </pattern>
          )}
          {nodes.filter(node => node.media).map(node => (
            <clipPath key={node.id} id={`${uid}-c-${node.id.replace(/[^a-zA-Z0-9_-]/g, '')}`}>
              <rect x={node.x} y={node.y} width={node.w} height={node.h} rx={node.r} />
            </clipPath>
          ))}
        </defs>
        {box.grid > 0 && <rect className={'iris-mm__grid'} width={plan.width} height={plan.height} fill={`url(#${uid}-grid)`} />}
        {plan.empty && !backdrop && (() => {
          const w = plan.width * (variant === 'tile' ? 0.36 : 0.44);
          const h = plan.height * (variant === 'tile' ? 0.4 : 0.34);
          return (
            <g className={'iris-mm__empty'} data-testid={'canvas-mini-empty'}>
              <rect className={'iris-mm__empty-frame'} x={(plan.width - w) / 2} y={(plan.height - h) / 2} width={w} height={h} rx={box.radius} />
            </g>
          );
        })()}
        {!backdrop && (
          <g className={'iris-mm__edges'}>
            {plan.edges.map(edge => (
              <g key={edge.id} className={'iris-mm__edge'}>
                <path d={edge.d} fill={'none'} />
                <circle className={'iris-mm__port'} cx={edge.from.x} cy={edge.from.y} r={variant === 'tile' ? 1 : 2.5} />
                <circle className={'iris-mm__port'} cx={edge.to.x} cy={edge.to.y} r={variant === 'tile' ? 1 : 2.5} />
              </g>
            ))}
          </g>
        )}
        <g className={'iris-mm__nodes'}>
          {nodes.map(node => <MiniNode key={node.id} node={node} variant={variant} thumbs={inView} clipId={`${uid}-c-${node.id.replace(/[^a-zA-Z0-9_-]/g, '')}`} />)}
        </g>
      </svg>
      {/* 空态文字是 HTML（不随 SVG 缩小）：390 宽下也是正常字号。 */}
      {plan.empty && variant === 'hero' && emptyLabel && (
        <span className={'iris-mm__empty-label'}>
          <strong>{emptyLabel.title}</strong>
          {emptyLabel.note && <span>{emptyLabel.note}</span>}
        </span>
      )}
    </div>
  );
});
