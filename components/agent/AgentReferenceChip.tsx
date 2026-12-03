import { useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link2, Music, Play, RotateCw, X } from 'lucide-react';
import { useWorkflowMediaUrl } from '../workflow/media';
import type { WorkflowNode } from '../workflow/types';
import { formatMediaDuration } from './agentMessageRefs';
import '../../styles/agentWorking.css';

const PREVIEW_WIDTH = 240;

type Anchor = { left: number; bottom: number };

function connectorSpecLine(node: WorkflowNode | undefined): string {
  if (!node) return '素材连接';
  const meta = node.metadata;
  const kindLabel = node.type === 'image'
    ? '画布图片'
    : node.type === 'video'
      ? '画布视频'
      : node.type === 'audio'
        ? '画布音频'
        : node.type === 'script'
          ? '分镜脚本'
          : '画布节点';
  const dims = meta?.naturalWidth && meta?.naturalHeight ? `${meta.naturalWidth}×${meta.naturalHeight}` : '';
  const dur = node.type === 'video' || node.type === 'audio' ? formatMediaDuration(meta?.durationMs) : '';
  const origin = meta?.origin === 'agent' ? 'Agent' : '';
  return [kindLabel, dims || dur, origin].filter(Boolean).join(' · ');
}

// Hark 式视觉素材连接器（Chat 整页与 Canvas 抽屉共用）：
// 左侧 30×30 缩略图（图片真图 / 视频封面+播放角标 / 音频声波），中间标题 + 来源规格，悬停弹出预览，点卡片直跳画布节点。
export function AgentReferenceChip({ node, icon, label, targetLabel, onTarget, onReplace, onRemove }: {
  node?: WorkflowNode;
  icon: ReactNode;
  label: string;
  targetLabel: string;
  onTarget: () => void;
  onReplace: () => void;
  onRemove: () => void;
}) {
  const chipRef = useRef<HTMLSpanElement>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const meta = node?.metadata;
  const isImage = node?.type === 'image';
  const isVideo = node?.type === 'video';
  const isAudio = node?.type === 'audio';
  const image = useWorkflowMediaUrl(isImage ? meta?.storageKey : undefined, isImage ? meta?.href : undefined, isImage ? meta?.artifactRef : undefined);
  const poster = useWorkflowMediaUrl(isVideo ? meta?.posterStorageKey : undefined, isVideo ? meta?.poster : undefined);
  const thumbUrl = isImage ? image.url : isVideo ? poster.url : undefined;
  const previewable = isImage ? Boolean(image.url) : isVideo;
  const spec = connectorSpecLine(node);

  const showPreview = () => {
    const rect = chipRef.current?.getBoundingClientRect();
    if (!rect || !previewable) return;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - PREVIEW_WIDTH - 8));
    setAnchor({ left, bottom: window.innerHeight - rect.top + 8 });
  };
  const hidePreview = () => setAnchor(null);

  return (
    <span
      ref={chipRef}
      className="agent-reference-chip is-hark-connector"
      data-testid="hark-media-connector-chip"
      data-kind={node?.type || 'asset'}
      onMouseEnter={showPreview}
      onMouseLeave={hidePreview}
    >
      <button type="button" className="agent-reference-chip__target" aria-label={targetLabel} onClick={onTarget}>
        <span className="agent-reference-thumb-wrap" data-video={isVideo ? '' : undefined} data-audio={isAudio ? '' : undefined}>
          {thumbUrl ? (
            <>
              <img className="agent-reference-thumb" src={thumbUrl} alt="" draggable={false} />
              {isVideo && <Play size={8} fill="currentColor" aria-hidden="true" />}
            </>
          ) : (
            <span className="agent-reference-thumb agent-reference-thumb--glyph" aria-hidden="true">
              {isAudio ? <Music size={13} /> : icon}
            </span>
          )}
        </span>
        <span className="agent-reference-chip__meta">
          <span className="agent-reference-chip__title">{label}</span>
          <span className="agent-reference-chip__spec">
            <Link2 size={9} aria-hidden="true" />
            <span>{spec}</span>
          </span>
        </span>
      </button>
      <button type="button" className="agent-reference-chip__icon-btn" aria-label={'替换引用 ' + label} onClick={onReplace}><RotateCw size={11} /></button>
      <button type="button" className="agent-reference-chip__icon-btn" aria-label={'移除引用 ' + label} onClick={() => { hidePreview(); onRemove(); }}><X size={11} /></button>
      {anchor && node && createPortal(
        <div className="agent-reference-preview" role="tooltip" style={{ left: anchor.left, bottom: anchor.bottom, width: PREVIEW_WIDTH }}>
          {isVideo ? <VideoPreview node={node} poster={poster.url} /> : <img src={image.url} alt={label} draggable={false} />}
          <div className="agent-reference-preview__foot">
            <strong>{label}</strong>
            <span>{spec}</span>
          </div>
        </div>,
        document.body,
      )}
    </span>
  );
}

function VideoPreview({ node, poster }: { node: WorkflowNode; poster?: string }) {
  const video = useWorkflowMediaUrl(node.metadata.storageKey, node.metadata.href, node.metadata.artifactRef);
  if (!video.url) return poster ? <img src={poster} alt={node.title} draggable={false} /> : <div className="agent-reference-preview-empty">正在加载视频</div>;
  return <video src={video.url} poster={poster || undefined} muted autoPlay loop playsInline preload="auto" />;
}
