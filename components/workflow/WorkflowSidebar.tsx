import { Archive, ArchiveRestore, ChevronDown, ChevronRight, Code2, Eye, EyeOff, FileText, Film, Folder, FolderOpen, GripVertical, Image, Layers, Lock, Maximize2, Music, PanelLeftClose, Pencil, Pin, Plus, Search, SlidersHorizontal, Sparkles, Trash2, Type, Unlock, Video, X } from 'lucide-react';
import { nanoid } from 'nanoid';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createWorkflowNode } from './constants';
import type { WorkflowNode, WorkflowNodeType, WorkflowProject } from './types';
import { AssetLibraryBrowser } from '../studio/AssetLibraryBrowser';
import { LocalFolderBrowser } from './LocalFolderBrowser';
import { useStudioHubStore } from '../../stores/useStudioHubStore';
import { useNaiFamilyChoreographyStore } from '../../stores/useNaiFamilyChoreographyStore';
import { STUDIO_HUB_COPY } from '../studio/studioHubCopy';
import type { LocalFolderEntry } from '../../services/localFolderSource';
import type { AssetItem, AssetLibrary } from '../../types';
import { useWorkflowMediaUrl } from './media';
import { NaiwaSprite } from '../brand/NaiwaSprite';
import {
  canFoldSelectionIntoAlternates,
  foldSelectionIntoAlternatesPatch,
  isArchivedExplorationNode,
  isSequenceDeliverableNode,
  setNodesArchivedState,
} from './sequenceArchive';

export interface WorkflowSidebarProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  outerGap: number;
  project: WorkflowProject | null;
  onProjectChange: (patch: Partial<WorkflowProject>) => void;
  // 资产 tab 数据
  language: 'en' | 'zho';
  assetLibrary: AssetLibrary;
  onInsertAsset?: (item: AssetItem) => void;
  onRenameAsset: (id: string, name: string) => void;
  onRemoveAsset: (id: string) => void;
  onUpdateAssetTags?: (id: string, tags: string[]) => void;
  onRemoveAssetFromFolder?: (itemId: string, folderId: string) => void;
  onBatchRemoveAssets?: (ids: string[]) => void;
  onBatchAddAssetsToFolder?: (ids: string[], folderId: string) => void;
  onBatchAddAssetTags?: (ids: string[], tags: string[]) => void;
  onReverseAsset?: (item: AssetItem) => void;
  onCreateFolder: (parentId: string | null, name: string) => void;
  onRenameFolder: (id: string, name: string) => void;
  onRemoveFolder: (id: string, deleteItems: boolean) => void;
  /** 本地文件夹直读：只把用户选中的条目放进画布。 */
  onInsertLocalFolderEntries?: (entries: LocalFolderEntry[]) => void | Promise<void>;
  tabRequest?: { tab: SidebarTab; nonce: number };
  /** 图层点击后让画布聚焦到该节点（select+reveal 一体，避免选中画布外节点不可见）。 */
  onFocusNode?: (nodeId: string) => void;
  /**
   * Docked = 常驻侧栏参与 flex 布局、画布为之让位，也不再有点外部自动收起；
   * 默认（false）维持旧的 transient 浮层行为（窄视口下仍然覆盖画布）。
   */
  docked?: boolean;
}

type SidebarTab = 'layers' | 'assets' | 'localFolder';

const nodeIcon = (node: WorkflowNode) => {
  if (node.type === 'image') return <Image size={14} />;
  if (node.type === 'video') return <Video size={14} />;
  if (node.type === 'audio') return <Music size={14} />;
  if (node.type === 'config') return <SlidersHorizontal size={14} />;
  if (node.type === 'plugin:agent-session') return <Sparkles size={14} />;
  if (node.type === 'plugin:code-project') return <Code2 size={14} />;
  return <Type size={14} />;
};

export const WorkflowSidebar: React.FC<WorkflowSidebarProps> = ({
  open,
  onOpenChange,
  outerGap,
  project,
  onProjectChange,
  language,
  assetLibrary,
  onInsertAsset,
  onRenameAsset,
  onRemoveAsset,
  onUpdateAssetTags,
  onRemoveAssetFromFolder,
  onBatchRemoveAssets,
  onBatchAddAssetsToFolder,
  onBatchAddAssetTags,
  onReverseAsset,
  onCreateFolder,
  onRenameFolder,
  onRemoveFolder,
  onInsertLocalFolderEntries,
  tabRequest,
  onFocusNode,
  docked = false,
}) => {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [tab, setTab] = useState<SidebarTab>('layers');
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (tabRequest) setTab(tabRequest.tab);
  }, [tabRequest]);

  // 点外部收起：仅 transient 浮层模式需要；docked 常驻侧栏不自动收起。
  useEffect(() => {
    if (!open || docked) return;
    const onClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panelRef.current && !panelRef.current.contains(target) && triggerRef.current && !triggerRef.current.contains(target)) {
        onOpenChange(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [docked, open, onOpenChange]);

  const patchNode = (id: string, patch: Partial<WorkflowNode>) => {
    if (!project) return;
    onProjectChange({
      nodes: project.nodes.map(node => node.id === id ? { ...node, ...patch } : node),
      updatedAt: new Date().toISOString(),
    });
  };

  type LayerDropZone = 'above' | 'below';
  const [dropHint, setDropHint] = useState<{ id: string; zone: LayerDropZone } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  // 图层系统内置增删改查 + MagicOS Sequence 视图切换 & 探索归档折叠
  const [layerQuery, setLayerQuery] = useState('');
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const canvasLayerView = useNaiFamilyChoreographyStore(state => state.canvasLayerView);
  const setCanvasLayerView = useNaiFamilyChoreographyStore(state => state.setCanvasLayerView);

  const archivedLayers = useMemo(
    () => [...(project?.nodes || [])].reverse().filter(isArchivedExplorationNode),
    [project?.nodes],
  );
  const sequenceCount = useMemo(
    () => (project?.nodes || []).filter(isSequenceDeliverableNode).length,
    [project?.nodes],
  );
  const foldableSelection = useMemo(
    () => canFoldSelectionIntoAlternates(project?.nodes || [], project?.selectedNodeIds || []),
    [project?.nodes, project?.selectedNodeIds],
  );
  const archivableSelectedIds = useMemo(() => {
    if (!project) return [] as string[];
    const byId = new Map(project.nodes.map(n => [n.id, n]));
    return project.selectedNodeIds.filter(id => {
      const n = byId.get(id);
      return Boolean(n && !n.isLocked && !isArchivedExplorationNode(n));
    });
  }, [project]);

  const filteredLayers = useMemo(() => {
    const active = [...(project?.nodes || [])].reverse().filter(node => !isArchivedExplorationNode(node));
    const scoped = canvasLayerView === 'sequence' ? active.filter(isSequenceDeliverableNode) : active;
    const q = layerQuery.trim().toLowerCase();
    if (!q) return scoped;
    return scoped.filter(node => {
      const hay = `${node.title} ${node.type} ${node.metadata.prompt || ''} ${node.metadata.content || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [canvasLayerView, layerQuery, project?.nodes]);

  const handleFoldSelectedToAlternates = () => {
    if (!project) return;
    const res = foldSelectionIntoAlternatesPatch(project.nodes, project.connections, project.selectedNodeIds);
    if (!res) return;
    onProjectChange({
      nodes: res.nextNodes,
      connections: res.nextConnections,
      selectedNodeIds: [res.primaryId],
      updatedAt: new Date().toISOString(),
    });
    onFocusNode?.(res.primaryId);
  };

  const handleArchiveNodes = (ids: readonly string[], archived: boolean) => {
    if (!project || !ids.length) return;
    const nextNodes = setNodesArchivedState(project.nodes, ids, archived);
    onProjectChange({
      nodes: nextNodes,
      selectedNodeIds: archived
        ? project.selectedNodeIds.filter(id => !ids.includes(id))
        : [ids[0]],
      updatedAt: new Date().toISOString(),
    });
    if (!archived && ids[0]) onFocusNode?.(ids[0]);
  };

  const addLayerNode = (type: WorkflowNodeType) => {
    if (!project) return;
    const k = project.viewport.k || 1;
    const offset = (project.nodes.length % 6) * 28;
    const position = {
      x: Math.round((-project.viewport.x + 420) / k + offset),
      y: Math.round((-project.viewport.y + 260) / k + offset),
    };
    const nextNode = createWorkflowNode(nanoid(), type, position);
    onProjectChange({
      nodes: [...project.nodes, nextNode],
      selectedNodeIds: [nextNode.id],
      updatedAt: new Date().toISOString(),
    });
    setAddMenuOpen(false);
    setLayerQuery('');
    onFocusNode?.(nextNode.id);
  };

  const deleteLayerNode = (id: string) => {
    if (!project) return;
    const target = project.nodes.find(node => node.id === id);
    if (!target || target.isLocked) return;
    onProjectChange({
      nodes: project.nodes.filter(node => node.id !== id),
      connections: project.connections.filter(conn => conn.fromNodeId !== id && conn.toNodeId !== id),
      selectedNodeIds: project.selectedNodeIds.filter(selId => selId !== id),
      updatedAt: new Date().toISOString(),
    });
  };

  // 行高为 0（如测试环境无布局）时沿用旧行为：放到目标上方（数组中目标之后）。
  const dropZoneOf = (event: React.DragEvent<HTMLElement>): LayerDropZone => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.height) return 'above';
    return (event.clientY - rect.top) / rect.height < 0.5 ? 'above' : 'below';
  };

  const reorder = (targetId: string, zone: LayerDropZone = 'above') => {
    const sourceId = draggedId;
    setDraggedId(null);
    setDropHint(null);
    if (!project || !sourceId || sourceId === targetId) return;
    const nodes = [...project.nodes];
    const from = nodes.findIndex(node => node.id === sourceId);
    if (from < 0) return;
    const [moved] = nodes.splice(from, 1);
    const target = nodes.findIndex(node => node.id === targetId);
    if (target < 0) return;
    // 列表倒序展示：视觉“上方”= 数组中更靠后（更高层级）。
    nodes.splice(zone === 'above' ? target + 1 : target, 0, moved);
    if (nodes.every((node, index) => node === project.nodes[index])) return;
    onProjectChange({ nodes, updatedAt: new Date().toISOString() });
  };

  const commitRename = (id: string, value: string) => {
    setEditingId(null);
    const title = value.trim();
    const node = project?.nodes.find(item => item.id === id);
    if (!node || !title || title === node.title) return;
    patchNode(id, { title });
  };

  return (
    <>
      {/* 左侧触发按钮：折叠态，让出浮动顶栏 */}
      <button
        ref={triggerRef}
        type="button"
        className="isl-icon-btn theme-aware absolute z-40 h-10 w-10"
        style={{ left: outerGap, top: `calc(var(--topbar-h, 0px) + ${outerGap}px)`, opacity: open ? 0 : 1, pointerEvents: open ? 'none' : 'auto' }}
        onClick={() => onOpenChange(true)}
        title="打开图层与资产"
        aria-label="打开图层与资产"
      >
        <PanelLeftClose size={18} className="rotate-180" />
      </button>

      {/* 弹出浮层 / 常驻侧栏 */}
      {open && (
        <aside
          ref={panelRef}
          data-docked={docked ? 'true' : undefined}
          className={`workflow-sidebar theme-aware flv-glass ${docked ? 'relative self-stretch' : 'absolute'} z-40 flex min-w-0 flex-col overflow-hidden`}
          style={docked ? {
            // In-flow dock，但视觉与右侧 Agent 面板一致：内缩 8px 的悬浮玻璃圆角卡
            // （样式见 styles/glass.css .workflow-sidebar[data-docked]）。
            flex: '0 0 auto',
            width: `clamp(200px, 19vw, 300px)`,
          } : {
            // 顶栏浮在画布上，浮层从顶栏下沿开始（--topbar-h 由 AppShell 量出）
            top: `calc(var(--topbar-h, 0px) + ${outerGap}px)`,
            left: outerGap,
            bottom: outerGap,
            width: `clamp(200px, 19vw, 300px)`,
          }}
        >
          {/* tab 切换 */}
          <div className="wf-sidebar-tabs flex min-w-0 shrink-0 items-center gap-1 px-3 pt-3 pb-2">
            <button
              type="button"
              data-testid="sidebar-tab-layers" data-active={tab === 'layers' ? 'true' : undefined} title={language === 'zho' ? '图层' : 'Layers'} aria-label={language === 'zho' ? '图层' : 'Layers'}
              onClick={() => setTab('layers')}
              className="wf-sidebar-tab flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-[11px] font-bold transition"
              style={{
                background: tab === 'layers' ? 'var(--isl-surface-2)' : 'transparent',
                color: tab === 'layers' ? 'var(--isl-ink)' : 'var(--isl-ink-soft)',
              }}
            >
              <Layers size={13} />
              <span className="wf-sidebar-tab__label">{language === 'zho' ? '图层' : 'Layers'}</span>
              {Boolean(project?.nodes.length) && <span className="text-[10px] tabular-nums opacity-70">{project?.nodes.length}</span>}
            </button>
            <button
              type="button"
              data-testid="sidebar-tab-assets" data-active={tab === 'assets' ? 'true' : undefined} title={language === 'zho' ? '资产' : 'Assets'} aria-label={language === 'zho' ? '资产' : 'Assets'}
              onClick={() => setTab('assets')}
              className="wf-sidebar-tab flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-[11px] font-bold transition"
              style={{
                background: tab === 'assets' ? 'var(--isl-surface-2)' : 'transparent',
                color: tab === 'assets' ? 'var(--isl-ink)' : 'var(--isl-ink-soft)',
              }}
            >
              <Folder size={13} />
              <span className="wf-sidebar-tab__label">{language === 'zho' ? '资产' : 'Assets'}</span>
            </button>
            <button
              type="button"
              data-testid="sidebar-tab-local-folder" data-active={tab === 'localFolder' ? 'true' : undefined} title={language === 'zho' ? '本地' : 'Local'} aria-label={language === 'zho' ? '本地' : 'Local'}
              onClick={() => setTab('localFolder')}
              className="wf-sidebar-tab flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-[11px] font-bold transition"
              style={{
                background: tab === 'localFolder' ? 'var(--isl-surface-2)' : 'transparent',
                color: tab === 'localFolder' ? 'var(--isl-ink)' : 'var(--isl-ink-soft)',
              }}
            >
              <FolderOpen size={13} />
              <span className="wf-sidebar-tab__label">{language === 'zho' ? '本地' : 'Local'}</span>
            </button>
            <button type="button" className="isl-icon-btn h-8 w-8 shrink-0" onClick={() => onOpenChange(false)} title={language === 'zho' ? '收起' : 'Close'} aria-label={language === 'zho' ? '收起' : 'Close'}>
              <X size={16} />
            </button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col">
            {tab === 'layers' ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="wf-layers-crud" data-testid="layers-crud-bar">
                  <div className="wf-layers-crud__search">
                    <Search size={12} aria-hidden="true" />
                    <input
                      type="search"
                      value={layerQuery}
                      data-testid="layers-search-input"
                      placeholder={language === 'zho' ? '搜索图层…' : 'Search layers…'}
                      aria-label={language === 'zho' ? '搜索图层节点' : 'Search layer nodes'}
                      onChange={event => setLayerQuery(event.target.value)}
                      onKeyDown={event => {
                        event.stopPropagation();
                        if (event.key === 'Escape') setLayerQuery('');
                        if (event.key === 'Enter' && filteredLayers[0]) {
                          onProjectChange({ selectedNodeIds: [filteredLayers[0].id] });
                          onFocusNode?.(filteredLayers[0].id);
                        }
                      }}
                    />
                    {layerQuery && (
                      <button type="button" className="wf-layers-crud__clear" aria-label={language === 'zho' ? '清空搜索' : 'Clear search'} onClick={() => setLayerQuery('')}>
                        <X size={11} />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    className="wf-layers-crud__add"
                    data-testid="layers-add-btn"
                    aria-expanded={addMenuOpen}
                    aria-label={language === 'zho' ? '新建图层节点' : 'Add layer node'}
                    title={language === 'zho' ? '新建图层节点' : 'Add layer node'}
                    onClick={() => setAddMenuOpen(prev => !prev)}
                  >
                    <Plus size={14} />
                  </button>
                </div>
                {addMenuOpen && (
                  <div className="wf-layers-crud__add-menu" role="menu" data-testid="layers-add-menu" aria-label={language === 'zho' ? '新建节点类型' : 'New node type'}>
                    {([
                      { type: 'image' as const, zho: '图片', en: 'Image', Icon: Image },
                      { type: 'video' as const, zho: '视频', en: 'Video', Icon: Video },
                      { type: 'text' as const, zho: '文本', en: 'Note', Icon: Type },
                      { type: 'script' as const, zho: '脚本', en: 'Script', Icon: FileText },
                      { type: 'audio' as const, zho: '音频', en: 'Audio', Icon: Music },
                    ]).map(({ type, zho, en: enLabel, Icon }) => (
                      <button key={type} type="button" role="menuitem" data-testid={`layers-add-${type}`} onClick={() => addLayerNode(type)}>
                        <Icon size={12} aria-hidden="true" />
                        <span>{language === 'zho' ? zho : enLabel}</span>
                      </button>
                    ))}
                  </div>
                )}
                {/* MagicOS 防画布垃圾场：全部探索 ↔ 成片 Sequence 两层极简切换 */}
                <div className="wf-layers-scope" data-testid="layers-view-mode" role="group" aria-label={language === 'zho' ? '画布视图层级' : 'Canvas layer view'}>
                  <button
                    type="button"
                    className={`wf-layers-scope__btn${canvasLayerView === 'all' ? ' is-active' : ''}`}
                    data-testid="layers-view-all"
                    aria-pressed={canvasLayerView === 'all'}
                    onClick={() => setCanvasLayerView('all')}
                  >
                    <span>{language === 'zho' ? '全部探索' : 'All'}</span>
                    <span className="wf-layers-scope__num">{Math.max(0, (project?.nodes.length || 0) - archivedLayers.length)}</span>
                  </button>
                  <button
                    type="button"
                    className={`wf-layers-scope__btn${canvasLayerView === 'sequence' ? ' is-active' : ''}`}
                    data-testid="layers-view-sequence"
                    aria-pressed={canvasLayerView === 'sequence'}
                    onClick={() => setCanvasLayerView('sequence')}
                  >
                    <Film size={11} aria-hidden="true" />
                    <span>{language === 'zho' ? '成片 Sequence' : 'Sequence'}</span>
                    <span className="wf-layers-scope__num">{sequenceCount}</span>
                  </button>
                </div>
                {(foldableSelection.ok || archivableSelectedIds.length > 0) && (
                  <div className="wf-layers-batch-bar" data-testid="layers-selection-archive-bar">
                    {foldableSelection.ok && (
                      <button
                        type="button"
                        className="wf-layers-batch-btn"
                        data-testid="layers-fold-alternates-btn"
                        onClick={handleFoldSelectedToAlternates}
                        title={language === 'zho' ? '把选中的变体无损折叠到主卡候选栈（↗ N张）' : 'Fold selected variants into one alternates stack'}
                      >
                        <Layers size={11} aria-hidden="true" />
                        <span>{language === 'zho' ? `折叠为候选栈 (${foldableSelection.candidates.length})` : `Fold stack (${foldableSelection.candidates.length})`}</span>
                      </button>
                    )}
                    {archivableSelectedIds.length > 0 && (
                      <button
                        type="button"
                        className="wf-layers-batch-btn"
                        data-testid="layers-archive-selected-btn"
                        onClick={() => handleArchiveNodes(archivableSelectedIds, true)}
                        title={language === 'zho' ? '收纳探索分支到归档抽屉（不删除原资产）' : 'Archive exploration nodes without deleting'}
                      >
                        <Archive size={11} aria-hidden="true" />
                        <span>{language === 'zho' ? '归档探索' : 'Archive'}</span>
                      </button>
                    )}
                  </div>
                )}
                <div className="min-h-0 flex-1 overflow-auto px-2 pb-2 pt-1">
                  {project && !project.nodes.length && <p className="px-2 py-6 text-center text-xs" style={{ color: 'var(--isl-ink-soft)' }}>{language === 'zho' ? '还没有节点。点上方 + 或双击画布空白处添加。' : 'No nodes yet. Click + above or double-click the canvas.'}</p>}
                  {project && project.nodes.length > 0 && filteredLayers.length === 0 && (
                    <p className="px-2 py-5 text-center text-xs" style={{ color: 'var(--isl-ink-soft)' }}>
                      {language === 'zho' ? '没有匹配的图层节点' : 'No matching layers'}
                    </p>
                  )}
                  {filteredLayers.map(node => {
                    const selected = Boolean(project?.selectedNodeIds.includes(node.id));
                    const isWorking = node.metadata.status === 'loading';
                    return (
                      <div
                        key={node.id}
                        draggable={editingId !== node.id}
                        data-testid={`layer-row-${node.id}`}
                        data-drop={dropHint && dropHint.id === node.id ? dropHint.zone : undefined}
                        data-off={node.isVisible === false ? 'true' : undefined}
                        onDragStart={event => { event.dataTransfer.setData('text/plain', node.id); event.dataTransfer.effectAllowed = 'move'; setDraggedId(node.id); }}
                        onDragOver={event => {
                          event.preventDefault();
                          if (!draggedId || draggedId === node.id) return;
                          const zone = dropZoneOf(event);
                          setDropHint(hint => hint?.id === node.id && hint.zone === zone ? hint : { id: node.id, zone });
                        }}
                        onDragLeave={() => setDropHint(hint => hint?.id === node.id ? null : hint)}
                        onDrop={event => { event.preventDefault(); reorder(node.id, dropZoneOf(event)); }}
                        onDragEnd={() => { setDraggedId(null); setDropHint(null); }}
                        onDoubleClick={event => {
                          event.stopPropagation();
                          if (!project) return;
                          if (onFocusNode) onFocusNode(node.id);
                          else onProjectChange({ selectedNodeIds: [node.id] });
                        }}
                        onClick={() => {
                          if (!project) return;
                          onProjectChange({ selectedNodeIds: [node.id] });
                        }}
                        className={`workflow-layer-card group mb-0.5 flex h-11 items-center gap-2 rounded-lg pl-1 pr-1.5 text-xs transition-colors duration-150 ${selected ? 'workflow-layer-card--selected' : ''}`}
                        style={{ color: 'var(--isl-ink)' }}
                        title={node.title}
                      >
                        <span className="workflow-layer-card__handle shrink-0 cursor-grab" style={{ color: 'var(--isl-ink-soft)' }}>
                          <GripVertical size={13} />
                        </span>
                        <LayerThumb node={node} />
                        {editingId === node.id ? (
                          <input
                            className="workflow-layer-card__input min-w-0 flex-1"
                            autoFocus
                            defaultValue={node.title}
                            aria-label={language === 'zho' ? '重命名图层' : 'Rename layer'}
                            onClick={event => event.stopPropagation()}
                            onDoubleClick={event => event.stopPropagation()}
                            onFocus={event => event.currentTarget.select()}
                            onBlur={event => { if (event.currentTarget.dataset.cancel === 'true') setEditingId(null); else commitRename(node.id, event.currentTarget.value); }}
                            onKeyDown={event => {
                              event.stopPropagation();
                              if (event.key === 'Enter') event.currentTarget.blur();
                              if (event.key === 'Escape') { event.currentTarget.dataset.cancel = 'true'; event.currentTarget.blur(); }
                            }}
                          />
                        ) : (
                          <span className="workflow-layer-card__name min-w-0 flex-1 truncate">
                            {node.metadata.colorTag && <span className="workflow-node__color-dot mr-1.5" style={{ backgroundColor: ({ rose: '#e8615a', amber: '#f5b91c', mint: '#19c8b9', sky: '#3b82f6', violet: '#8b5cf6', slate: '#64748b' })[node.metadata.colorTag] }} />}
                            {node.metadata.pinned && <Pin size={10} className="mr-1 inline opacity-75" />}
                            {node.title}
                          </span>
                        )}
                        {Array.isArray(node.metadata.alternates) && node.metadata.alternates.length > 0 && (
                          <span className="wf-layer-alt-badge" title={language === 'zho' ? `含 ${node.metadata.alternates.length + 1} 个折叠候选版本` : `${node.metadata.alternates.length + 1} folded variants`}>
                            {node.metadata.alternates.length + 1}{language === 'zho' ? '版' : 'v'}
                          </span>
                        )}
                        {isWorking && <NaiwaSprite action="work" tone="mint" size={16} />}
                        <button
                          type="button"
                          className="workflow-layer-card__action shrink-0 rounded p-0.5 transition-opacity"
                          data-testid={`layer-archive-${node.id}`}
                          disabled={Boolean(node.isLocked)}
                          onClick={event => { event.stopPropagation(); handleArchiveNodes([node.id], true); }}
                          onDoubleClick={event => event.stopPropagation()}
                          title={language === 'zho' ? '归档探索分支（可随时恢复）' : 'Archive exploration branch'}
                          aria-label={language === 'zho' ? `归档图层 ${node.title}` : `Archive layer ${node.title}`}
                        >
                          <Archive size={12} />
                        </button>
                        <button
                          type="button"
                          className="workflow-layer-card__action shrink-0 rounded p-0.5 transition-opacity"
                          onClick={event => { event.stopPropagation(); patchNode(node.id, { isLocked: !node.isLocked }); }}
                          title={node.isLocked ? (language === 'zho' ? '解锁' : 'Unlock') : (language === 'zho' ? '锁定' : 'Lock')}
                          aria-label={node.isLocked ? (language === 'zho' ? '解锁图层' : 'Unlock layer') : (language === 'zho' ? '锁定图层' : 'Lock layer')}
                        >
                          {node.isLocked ? <Lock size={12} /> : <Unlock size={12} />}
                        </button>
                        <button
                          type="button"
                          className="workflow-layer-card__action shrink-0 rounded p-0.5 transition-opacity"
                          onClick={event => { event.stopPropagation(); patchNode(node.id, { isVisible: node.isVisible === false }); }}
                          title={node.isVisible === false ? (language === 'zho' ? '显示' : 'Show') : (language === 'zho' ? '隐藏' : 'Hide')}
                        >
                          {node.isVisible === false ? <EyeOff size={13} /> : <Eye size={13} />}
                        </button>
                        <button
                          type="button"
                          className="workflow-layer-card__action shrink-0 rounded p-0.5 transition-opacity"
                          onClick={event => { event.stopPropagation(); setEditingId(node.id); }}
                          onDoubleClick={event => event.stopPropagation()}
                          title={language === 'zho' ? '重命名' : 'Rename'}
                          aria-label={language === 'zho' ? '重命名图层' : 'Rename layer'}
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          className="workflow-layer-card__action shrink-0 rounded p-0.5 transition-opacity"
                          data-testid={`layer-delete-${node.id}`}
                          disabled={Boolean(node.isLocked)}
                          onClick={event => { event.stopPropagation(); deleteLayerNode(node.id); }}
                          onDoubleClick={event => event.stopPropagation()}
                          title={node.isLocked ? (language === 'zho' ? '已锁定，解锁后可删除' : 'Unlock to delete') : (language === 'zho' ? '删除图层' : 'Delete layer')}
                          aria-label={language === 'zho' ? `删除图层 ${node.title}` : `Delete layer ${node.title}`}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    );
                  })}
                  {archivedLayers.length > 0 && (
                    <div className="wf-layers-archived" data-testid="layers-archived-tray">
                      <button
                        type="button"
                        className="wf-layers-archived__toggle"
                        data-testid="layers-archived-toggle"
                        aria-expanded={archivedOpen}
                        onClick={() => setArchivedOpen(open => !open)}
                      >
                        {archivedOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                        <Archive size={11} aria-hidden="true" />
                        <span>{language === 'zho' ? `已归档探索 (${archivedLayers.length})` : `Archived (${archivedLayers.length})`}</span>
                      </button>
                      {archivedOpen && (
                        <div className="wf-layers-archived__list">
                          {archivedLayers.map(node => (
                            <div key={node.id} className="wf-layers-archived__row" data-testid={`layer-archived-row-${node.id}`}>
                              <span className="truncate">{node.title}</span>
                              <button
                                type="button"
                                className="wf-layers-archived__restore"
                                data-testid={`layer-restore-${node.id}`}
                                title={language === 'zho' ? '恢复到画布' : 'Restore to canvas'}
                                onClick={() => handleArchiveNodes([node.id], false)}
                              >
                                <ArchiveRestore size={12} aria-hidden="true" />
                                <span>{language === 'zho' ? '恢复' : 'Restore'}</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : tab === 'assets' ? (
              <div className="min-h-0 flex-1">
                <AssetLibraryBrowser
                  compact
                  library={assetLibrary}
                  language={language}
                  onInsert={onInsertAsset}
                  onRenameAsset={onRenameAsset}
                  onRemoveAsset={onRemoveAsset}
                  onUpdateAssetTags={onUpdateAssetTags}
                  onRemoveAssetFromFolder={onRemoveAssetFromFolder}
                  onBatchRemoveAssets={onBatchRemoveAssets}
                  onBatchAddAssetsToFolder={onBatchAddAssetsToFolder}
                  onBatchAddAssetTags={onBatchAddAssetTags}
                  onReversePrompt={onReverseAsset}
                  onCreateFolder={onCreateFolder}
                  onRenameFolder={onRenameFolder}
                  onRemoveFolder={onRemoveFolder}
                />
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-auto">
                <div className="flex justify-end px-2 pt-1">
                  <button type="button" className="isl-icon-btn flex h-7 items-center gap-1 px-2 text-[11px]" title={STUDIO_HUB_COPY[language].openLarge} onClick={() => useStudioHubStore.getState().openHub('library')}>
                    <Maximize2 size={12} aria-hidden="true" /><span>{STUDIO_HUB_COPY[language].expand}</span>
                  </button>
                </div>
                <LocalFolderBrowser language={language} onInsert={entries => onInsertLocalFolderEntries?.(entries)} />
              </div>
            )}
          </div>
        </aside>
      )}
    </>
  );
};

/** 图层缩略图：图片/视频显示真实画面，其余类型显示类型图标。 */
function LayerThumb({ node }: { node: WorkflowNode }) {
  const { url } = useWorkflowMediaUrl(node.metadata.storageKey, node.metadata.href);
  if (node.type === 'image' && url) return <img className="workflow-layer-card__thumb" src={url} alt="" draggable={false} />;
  if (node.type === 'video' && url) return <video className="workflow-layer-card__thumb" src={`${url}#t=0.1`} muted playsInline preload="metadata" />;
  return <span className="workflow-layer-card__thumb workflow-layer-card__thumb--icon">{nodeIcon(node)}</span>;
}
