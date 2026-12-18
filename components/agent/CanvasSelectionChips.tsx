import { FileText, Music, Play, X } from 'lucide-react';
import { useWorkflowMediaUrl } from '../workflow/media';
import type { WorkflowNode } from '../workflow/types';

/**
 * TapNow 式「选中即上下文」：画布上选中的节点以缩略方块出现在 composer 顶部（38px、8px 圆角），
 * 这条消息会带上它们；× 把某个节点排除出这一条（不取消画布选中）。
 */
export function canvasSelectionReferenceNodes(nodes: WorkflowNode[], selectedIds: readonly string[] | undefined, excluded: ReadonlySet<string>, alreadyReferenced: ReadonlySet<string>): WorkflowNode[] {
  if (!selectedIds?.length) return [];
  return selectedIds
    .map(id => nodes.find(node => node.id === id))
    .filter((node): node is WorkflowNode => Boolean(node && node.isVisible !== false && node.type !== 'plugin:agent-session' && !excluded.has(node.id) && !alreadyReferenced.has(node.id)))
    .slice(0, 8);
}

function SelectionThumb({ node, language, onRemove }: { node: WorkflowNode; language: 'en' | 'zho'; onRemove: () => void }) {
  const meta = node.metadata;
  const isImage = node.type === 'image';
  const isVideo = node.type === 'video';
  const image = useWorkflowMediaUrl(isImage ? meta.storageKey : undefined, isImage ? meta.href : undefined, isImage ? meta.artifactRef : undefined);
  const poster = useWorkflowMediaUrl(isVideo ? meta.posterStorageKey : undefined, isVideo ? meta.poster : undefined);
  const url = isImage ? image.url : isVideo ? poster.url : undefined;
  const title = node.title || (language === 'en' ? 'Untitled node' : '未命名节点');
  return (
    <span className="canvas-selection-chip" data-kind={node.type} data-tip={title}>
      {url ? <img src={url} alt="" draggable={false} /> : <span className="canvas-selection-chip__glyph" aria-hidden="true">{node.type === 'audio' ? <Music size={14} /> : <FileText size={14} />}</span>}
      {isVideo && <span className="canvas-selection-chip__play" aria-hidden="true"><Play size={9} /></span>}
      <span className="sr-only">{title}</span>
      <button type="button" className="canvas-selection-chip__remove" aria-label={(language === 'en' ? 'Leave out ' : '这条不带上 ') + title} onClick={onRemove}><X size={10} /></button>
    </span>
  );
}

export function CanvasSelectionChips({ nodes, language, onExclude }: { nodes: WorkflowNode[]; language: 'en' | 'zho'; onExclude: (id: string) => void }) {
  if (!nodes.length) return null;
  return (
    <div className="canvas-selection-chips" data-testid="composer-selection-chips" aria-label={language === 'en' ? 'Selected on canvas · sent with this message' : '画布上选中的节点 · 随这条消息发送'} role="group">
      {nodes.map(node => <SelectionThumb key={node.id} node={node} language={language} onRemove={() => onExclude(node.id)} />)}
    </div>
  );
}
