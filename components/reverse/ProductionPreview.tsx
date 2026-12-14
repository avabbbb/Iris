// 确定性预览：ProductionSpec → HyperFrames 合成（与 Node 成片同一份 HTML），放进 sandbox="allow-scripts" 的 iframe。
// 只做播放 / 逐帧查看，不做拖拽剪辑。iframe 不同源：父窗口只通过 postMessage 驱动（seek / play / pause）。
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ReverseVideoProject } from '../../services/reverse/types';
import { buildProductionSpecV1, validateProductionSpec } from '../../services/reverse/productionSpec';
import { buildProductionComposition } from '../../services/reverse/productionComposition';

export interface ProductionPreviewProps {
  project: ReverseVideoProject;
  language: 'zho' | 'en';
}

function formatTime(seconds: number) {
  const m = Math.floor(seconds / 60);
  return `${m}:${(seconds % 60).toFixed(1).padStart(4, '0')}`;
}

export function ProductionPreview({ project, language }: ProductionPreviewProps) {
  const zh = language === 'zho';
  const spec = useMemo(() => buildProductionSpecV1(project), [project]);
  const errors = useMemo(() => validateProductionSpec(spec), [spec]);
  const labels = useMemo(() => Object.fromEntries(
    (project.analysis?.shots ?? []).map(shot => [shot.id, shot.description ?? ''] as const),
  ), [project.analysis?.shots]);
  const html = useMemo(() => (errors.length || !spec.shots.length ? '' : buildProductionComposition(spec, { labels, language, mode: 'preview' })), [spec, labels, language, errors.length]);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState({ time: 0, playing: false });
  const [boxWidth, setBoxWidth] = useState(0);
  const duration = spec.output.durationFrames / spec.output.fps;

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data as { type?: string; time?: number; playing?: boolean } | null;
      if (data?.type === 'iris-production-time' && typeof data.time === 'number') setState({ time: data.time, playing: !!data.playing });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const update = () => setBoxWidth(box.clientWidth);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(box);
    return () => observer.disconnect();
  }, [html]);

  const send = (message: Record<string, unknown>) => frameRef.current?.contentWindow?.postMessage(message, '*');

  if (errors.length) {
    return (
      <p role='alert' className='text-[11px]' style={{ color: 'var(--isl-coral)' }} data-testid='reverse-preview-invalid'>
        {zh ? '预览不可用：' : 'Preview unavailable: '}{errors.join('；')}
      </p>
    );
  }
  if (!spec.shots.length) {
    return (
      <p className='text-[11px]' style={{ color: 'var(--isl-ink-ghost)' }} data-testid='reverse-preview-empty'>
        {zh ? '先生成镜头表，预览会按镜头顺序播放。' : 'Build the shot list first; the preview plays it in order.'}
      </p>
    );
  }
  const scale = boxWidth > 0 ? boxWidth / spec.output.width : 0;
  return (
    <div className='overflow-hidden rounded-lg border' style={{ borderColor: 'var(--isl-line, rgba(127,127,127,0.25))' }} data-testid='reverse-production-preview'>
      <div ref={boxRef} style={{ position: 'relative', width: '100%', aspectRatio: `${spec.output.width} / ${spec.output.height}`, overflow: 'hidden', background: '#0b0b0c' }}>
        <iframe
          ref={frameRef}
          title={zh ? '成片预览' : 'Production preview'}
          sandbox='allow-scripts'
          srcDoc={html}
          data-testid='reverse-production-frame'
          style={{ position: 'absolute', left: 0, top: 0, width: spec.output.width, height: spec.output.height, border: 0, transform: `scale(${scale})`, transformOrigin: '0 0', colorScheme: 'normal' }}
        />
      </div>
      <div className='flex items-center gap-2 px-2 py-1 text-[11px]'>
        <button
          type='button'
          className='iris-ghost-pill'
          onClick={() => send({ type: state.playing ? 'iris-production-pause' : 'iris-production-play' })}
          data-testid='reverse-preview-toggle'
        >{state.playing ? (zh ? '暂停' : 'Pause') : (zh ? '播放' : 'Play')}</button>
        <input
          type='range'
          min={0}
          max={Math.max(1, spec.output.durationFrames - 1)}
          step={1}
          value={Math.min(spec.output.durationFrames - 1, Math.floor(state.time * spec.output.fps + 1e-7))}
          onChange={event => send({ type: 'iris-production-seek', frame: Number(event.target.value) })}
          aria-label={zh ? '逐帧定位' : 'Scrub by frame'}
          style={{ flex: 1 }}
          data-testid='reverse-preview-scrub'
        />
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatTime(state.time)} / {formatTime(duration)}</span>
      </div>
    </div>
  );
}
