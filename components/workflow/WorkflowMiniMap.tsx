import type { WorkflowNode, WorkflowViewport } from './types';

const MAP_WIDTH = 168;
const MAP_HEIGHT = 104;
// 小地图内容四周留白：节点不贴边，避免整张图被节点铺满。
const MAP_PADDING = 14;

/**
 * TapNow 式小地图面板（画布右下角）：灰色节点块 + 一个浅色描边的「当前视窗」框；
 * 点地图把那里移到视窗中央；底部一行「重置」+ F 键帽（无选中时 F = 看全部）。
 */
export function WorkflowMiniMap({ nodes, viewport, viewportSize, onCenter, onReset, language = 'zho' }: {
  nodes: WorkflowNode[];
  viewport: WorkflowViewport;
  /** 画布可见区域（屏幕像素）；给了才画当前视窗框，地图范围也把视窗算进去。 */
  viewportSize?: { width: number; height: number };
  onCenter: (x: number, y: number) => void;
  onReset?: () => void;
  language?: 'en' | 'zho';
}) {
  if (nodes.length === 0) return null;
  const en = language === 'en';
  const view = viewportSize ? {
    left: -viewport.x / viewport.k,
    top: -viewport.y / viewport.k,
    right: (viewportSize.width - viewport.x) / viewport.k,
    bottom: (viewportSize.height - viewport.y) / viewport.k,
  } : null;
  const minX = Math.min(...nodes.map(node => node.position.x), ...(view ? [view.left] : []));
  const minY = Math.min(...nodes.map(node => node.position.y), ...(view ? [view.top] : []));
  const maxX = Math.max(...nodes.map(node => node.position.x + node.width), ...(view ? [view.right] : []));
  const maxY = Math.max(...nodes.map(node => node.position.y + node.height), ...(view ? [view.bottom] : []));
  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  const scale = Math.min((MAP_WIDTH - MAP_PADDING * 2) / width, (MAP_HEIGHT - MAP_PADDING * 2) / height);
  const contentWidth = width * scale;
  const contentHeight = height * scale;
  const offsetX = (MAP_WIDTH - contentWidth) / 2;
  const offsetY = (MAP_HEIGHT - contentHeight) / 2;
  return (
    <div className="workflow-minimap-panel" data-workflow-overlay data-testid="workflow-minimap" onPointerDown={event => event.stopPropagation()}>
      <button
        type="button"
        className="workflow-minimap"
        aria-label="工作流小地图"
        onClick={event => {
          const rect = event.currentTarget.getBoundingClientRect();
          const localX = Math.max(offsetX, Math.min(offsetX + contentWidth, event.clientX - rect.left));
          const localY = Math.max(offsetY, Math.min(offsetY + contentHeight, event.clientY - rect.top));
          const x = minX + (localX - offsetX) / scale;
          const y = minY + (localY - offsetY) / scale;
          onCenter(x, y);
        }}
      >
        {nodes.map(node => {
          const nodeWidth = Math.max(3, node.width * scale);
          const nodeHeight = Math.max(3, node.height * scale);
          const centerX = offsetX + (node.position.x + node.width / 2 - minX) * scale;
          const centerY = offsetY + (node.position.y + node.height / 2 - minY) * scale;
          return (
            <span
              key={node.id}
              className={`workflow-minimap__node workflow-minimap__node--${node.type}`}
              style={{ left: centerX - nodeWidth / 2, top: centerY - nodeHeight / 2, width: nodeWidth, height: nodeHeight }}
            />
          );
        })}
        {view && <span className="workflow-minimap__view" aria-hidden="true" style={{ left: offsetX + (view.left - minX) * scale, top: offsetY + (view.top - minY) * scale, width: (view.right - view.left) * scale, height: (view.bottom - view.top) * scale }} />}
      </button>
      <div className="workflow-minimap__footer">
        {onReset
          ? <button type="button" className="workflow-minimap__reset" aria-keyshortcuts="F" onClick={onReset}>{en ? 'Reset' : '重置'}<kbd>F</kbd></button>
          : <span />}
        <span className="workflow-minimap__zoom">{Math.round(viewport.k * 100)}%</span>
      </div>
    </div>
  );
}
