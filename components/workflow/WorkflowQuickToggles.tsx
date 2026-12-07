import { Magnet, Map, Minus, Plus, Spline } from 'lucide-react';
import type React from 'react';

export type WorkflowEdgesDisplayMode = 'all' | 'selected' | 'none';

interface WorkflowQuickTogglesProps {
  language: string;
  minimapOpen: boolean;
  onToggleMinimap: () => void;
  snapEnabled: boolean;
  onToggleSnap: () => void;
  edgesVisible: boolean;
  edgesMode?: WorkflowEdgesDisplayMode;
  onToggleEdges: () => void;
  gridOn: boolean;
  onToggleGrid: () => void;
  /** C03 缩放胶囊（LibTV 左下）：− 100% +，点百分比重置 100%。 */
  zoomLevel?: number;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onZoomReset?: () => void;
}

// 画布左下角缩放胶囊（C03，照 LibTV）：小地图 · 磁吸 · 连线 │ − 100% +；网格开关在竖条「工具箱」里。与工具箱共用同一份状态。
export function WorkflowQuickToggles(props: WorkflowQuickTogglesProps) {
  const en = props.language === 'en';
  const mode: WorkflowEdgesDisplayMode = props.edgesMode ?? (props.edgesVisible ? 'all' : 'none');
  const edgesLabel =
    mode === 'selected'
      ? (en ? 'Connections: selected only' : '连线：仅选中时显示')
      : mode === 'all'
        ? (en ? 'Connections: all (click for selected only)' : '连线：全部显示（点击切仅选中）')
        : (en ? 'Connections: hidden' : '连线：已隐藏');
  const items: Array<{ id: string; label: string; on: boolean; icon: React.ReactNode; onClick: () => void }> = [
    { id: 'minimap', label: en ? 'Minimap' : '小地图', on: props.minimapOpen, icon: <Map size={15} />, onClick: props.onToggleMinimap },
    { id: 'snap', label: en ? 'Snap to grid' : '对齐磁吸', on: props.snapEnabled, icon: <Magnet size={15} />, onClick: props.onToggleSnap },
    { id: 'edges', label: edgesLabel, on: mode !== 'none', icon: <Spline size={15} />, onClick: props.onToggleEdges },
  ];
  return (
    <nav
      className='workflow-quick-toggles workflow-zoombar'
      aria-label={en ? 'Canvas toggles' : '画布开关'}
      data-workflow-overlay
      data-testid='workflow-quick-toggles'
      onPointerDown={event => event.stopPropagation()}
    >
      {items.map(item => (
        <button
          key={item.id}
          type='button'
          className={'workflow-quick-toggle' + (item.on ? ' is-active' : '')}
          aria-pressed={item.on}
          aria-label={item.label}
          title={item.label}
          data-testid={'workflow-quick-toggle-' + item.id}
          onClick={item.onClick}
        >
          {item.icon}
        </button>
      ))}
      {props.onZoomIn && props.onZoomOut && <>
        <span className='workflow-quick-toggles__sep' aria-hidden='true' />
        <button type='button' className='workflow-quick-toggle' aria-label={en ? 'Zoom out' : '缩小'} title={en ? 'Zoom out' : '缩小'} data-testid='workflow-zoom-out' onClick={props.onZoomOut}><Minus size={14} /></button>
        <button type='button' className='workflow-zoombar__value' aria-label={en ? 'Reset zoom to 100%' : '重置缩放到 100%'} title={en ? 'Reset zoom to 100%' : '重置缩放到 100%'} data-testid='workflow-zoom-value' onClick={props.onZoomReset}>{Math.round((props.zoomLevel ?? 1) * 100)}%</button>
        <button type='button' className='workflow-quick-toggle' aria-label={en ? 'Zoom in' : '放大'} title={en ? 'Zoom in' : '放大'} data-testid='workflow-zoom-in' onClick={props.onZoomIn}><Plus size={14} /></button>
      </>}
    </nav>
  );
}
