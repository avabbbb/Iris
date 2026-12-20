import { AlertTriangle, Check, ChevronDown, ChevronRight, FolderOpen, Loader2, Plug, RefreshCw, Search, Trash2 } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createWorkflowImageThumbnail, createWorkflowVideoPoster } from './media';
import { STUDIO_MEDIA_BATCH_DRAG_TYPE, STUDIO_MEDIA_DRAG_TYPE } from '../studio/StudioMediaBrowser';
import {
  LocalFolderError,
  adoptLocalFolderHandle,
  createThumbnailLimiter,
  forgetLocalFolderSource,
  getLocalFolderPermission,
  isLocalFolderSupported,
  listLocalFolderSources,
  localFolderHref,
  pickLocalFolder,
  readLocalFolderFile,
  readLocalFolderThumbnail,
  requestLocalFolderPermission,
  scanLocalFolder,
  writeLocalFolderThumbnail,
  type LocalFolderEntry,
  type LocalFolderMediaKind,
  type LocalFolderPermission,
  type LocalFolderSource,
} from '../../services/localFolderSource';
import { displayError } from '../../services/displayError';
import { useSearchGridKeyboard } from '../../hooks/useListboxKeyboard';

const runThumbnailTask = createThumbnailLimiter(3);

export interface LocalFolderBrowserProps {
  language: 'en' | 'zho';
  onInsert: (entries: LocalFolderEntry[]) => void | Promise<void>;
  /** 受控的当前文件夹（放大的 Library 窗口侧栏切换文件夹时传入）；undefined 表示自己管理。 */
  sourceId?: string | null;
  /** 文件夹列表变化时回调（Library 侧栏用它列出子项）。 */
  onSourcesChange?: (sources: LocalFolderSource[]) => void;
  /** 当前文件夹变化时回调。 */
  onActiveChange?: (sourceId: string | null) => void;
}

type KindFilter = 'all' | LocalFolderMediaKind;

const KIND_LABEL: Record<KindFilter, { zho: string; en: string }> = {
  all: { zho: '全部', en: 'All' },
  image: { zho: '图片', en: 'Images' },
  video: { zho: '视频', en: 'Videos' },
  audio: { zho: '音频', en: 'Audio' },
};


interface FolderNode {
  name: string;
  path: string;
  folders: Map<string, FolderNode>;
  entries: LocalFolderEntry[];
}

/** 把扫描结果的 relativePath 还原成嵌套目录；UI 不再把子目录拍平。 */
function buildFolderTree(entries: LocalFolderEntry[]): FolderNode {
  const root: FolderNode = { name: '', path: '', folders: new Map(), entries: [] };
  for (const entry of entries) {
    const segments = entry.relativePath.split('/').filter(Boolean);
    segments.pop();
    let node = root;
    for (const segment of segments) {
      let child = node.folders.get(segment);
      if (!child) {
        child = { name: segment, path: node.path ? node.path + '/' + segment : segment, folders: new Map(), entries: [] };
        node.folders.set(segment, child);
      }
      node = child;
    }
    node.entries.push(entry);
  }
  return root;
}

/** 每个文件夹源各自记住哪些子目录展开着（2026-12-15：默认全部收起，逐级展开）。 */
export const LOCAL_FOLDER_EXPANDED_KEY_PREFIX = 'iris-local-folder-expanded:';

function readExpandedFolders(sourceId: string | null): Set<string> {
  if (!sourceId) return new Set();
  try {
    const raw = globalThis.localStorage?.getItem(LOCAL_FOLDER_EXPANDED_KEY_PREFIX + sourceId);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeExpandedFolders(sourceId: string | null, expanded: ReadonlySet<string>) {
  if (!sourceId) return;
  try {
    const key = LOCAL_FOLDER_EXPANDED_KEY_PREFIX + sourceId;
    if (expanded.size) globalThis.localStorage?.setItem(key, JSON.stringify([...expanded]));
    else globalThis.localStorage?.removeItem(key);
  } catch {
    // 隐私模式 / 配额满：只是不记住展开状态，不影响浏览。
  }
}

const sortedFolders = (node: FolderNode) => [...node.folders.values()].sort((left, right) => left.name.localeCompare(right.name));

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * 单个条目的缩略图：进入视口才生成，生成结果写进本地缓存。
 * 原文件只被读取用于生成缩略图，不会复制进项目存储。
 */
function LocalFolderThumb({ entry }: { entry: LocalFolderEntry }) {
  const holderRef = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'missing'>('idle');

  useEffect(() => {
    const holder = holderRef.current;
    if (!holder) return;
    let cancelled = false;
    let objectUrl: string | null = null;

    const load = async () => {
      if (cancelled) return;
      // 音频没有可用封面，直接用占位符号。
      if (entry.kind === 'audio') {
        setState('idle');
        return;
      }
      setState('loading');
      try {
        const cached = await readLocalFolderThumbnail(entry);
        if (cancelled) return;
        if (cached) {
          objectUrl = URL.createObjectURL(cached);
          setUrl(objectUrl);
          setState('idle');
          return;
        }
        const file = await readLocalFolderFile(entry.folderId, entry.relativePath);
        const generated = entry.kind === 'video'
          ? await createWorkflowVideoPoster(file, 320)
          : (await createWorkflowImageThumbnail(file))?.blob ?? null;
        if (cancelled) return;
        if (!generated) {
          setState('missing');
          return;
        }
        await writeLocalFolderThumbnail(entry, generated).catch(() => undefined);
        if (cancelled) return;
        objectUrl = URL.createObjectURL(generated);
        setUrl(objectUrl);
        setState('idle');
      } catch {
        if (!cancelled) setState('missing');
      }
    };

    const schedule = () => { void runThumbnailTask(load); };
    if (typeof IntersectionObserver === 'undefined') {
      schedule();
      return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
    }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(item => item.isIntersecting)) return;
      observer.disconnect();
      schedule();
    }, { rootMargin: '120px' });
    observer.observe(holder);
    return () => {
      cancelled = true;
      observer.disconnect();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [entry]);

  return (
    <span ref={holderRef} className="local-folder-card__thumb" data-testid={`local-folder-thumb-${entry.relativePath}`}>
      {url
        ? <img src={url} alt={entry.name} draggable={false} loading="lazy" />
        : <span className="local-folder-card__thumb-fallback" aria-hidden>
          {state === 'loading' ? <Loader2 size={14} className="animate-spin" /> : entry.kind === 'audio' ? '♪' : '·'}
        </span>}
    </span>
  );
}

export const LocalFolderBrowser: React.FC<LocalFolderBrowserProps> = ({ language, onInsert, sourceId, onSourcesChange, onActiveChange }) => {
  const zho = language === 'zho';
  const supported = isLocalFolderSupported();
  const [sources, setSources] = useState<LocalFolderSource[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [permission, setPermission] = useState<LocalFolderPermission>('missing');
  const [entries, setEntries] = useState<LocalFolderEntry[]>([]);
  const [scanning, setScanning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [query, setQuery] = useState('');
  // 焦点在文件卡上时打字即筛选，↓ 从筛选框进入网格，方向键移动，Esc 先清空筛选。
  const gridKeys = useSearchGridKeyboard({ query, onQueryChange: setQuery, itemSelector: '.local-folder-card' });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // 子目录默认收起成一叠（渐进展开）；展开过的按文件夹源记在 localStorage。
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => readExpandedFolders(sourceId ?? null));
  const [sourceCollapsed, setSourceCollapsed] = useState(false);
  const lastClickedIndex = useRef(-1);
  const [dropping, setDropping] = useState(false);
  const [inserting, setInserting] = useState(false);

  const onSourcesChangeRef = useRef(onSourcesChange);
  onSourcesChangeRef.current = onSourcesChange;
  useEffect(() => { if (sourceId !== undefined && sourceId !== null) setActiveId(sourceId); }, [sourceId]);
  const onActiveChangeRef = useRef(onActiveChange);
  onActiveChangeRef.current = onActiveChange;
  useEffect(() => { onActiveChangeRef.current?.(activeId); }, [activeId]);

  const refreshSources = useCallback(async () => {
    const list = await listLocalFolderSources();
    setSources(list);
    setActiveId(current => current && list.some(item => item.id === current) ? current : list[0]?.id ?? null);
    onSourcesChangeRef.current?.(list);
    return list;
  }, []);

  useEffect(() => { void refreshSources(); }, [refreshSources]);

  const scan = useCallback(async (folderId: string, isCurrent?: () => boolean) => {
    const stale = () => (isCurrent ? !isCurrent() : false);
    setScanning(true);
    setNotice(null);
    try {
      const result = await scanLocalFolder(folderId);
      // 快速切换文件夹时只让最新一次扫描的结果落地，避免旧结果覆盖新目录。
      if (stale()) return;
      setEntries(result);
    } catch (error) {
      if (stale()) return;
      setEntries([]);
      setNotice(error instanceof LocalFolderError ? error.message : (zho ? '读取文件夹失败。' : 'Failed to read the folder.'));
    } finally {
      // 过期扫描不再触碰状态，scanning 由最新一次扫描或切换目录的分支负责复位。
      if (!stale()) setScanning(false);
    }
  }, [zho]);

  useEffect(() => {
    if (!activeId) {
      setPermission('missing');
      setEntries([]);
      setScanning(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      const state = await getLocalFolderPermission(activeId);
      if (cancelled) return;
      setPermission(state);
      if (state === 'granted') await scan(activeId, () => !cancelled);
      else setEntries([]);
    })();
    return () => { cancelled = true; };
  }, [activeId, scan]);

  useEffect(() => { setSelected(new Set()); setSourceCollapsed(false); setExpandedFolders(readExpandedFolders(activeId)); }, [activeId]);

  const pick = useCallback(async () => {
    setNotice(null);
    try {
      const source = await pickLocalFolder();
      await refreshSources();
      setActiveId(source.id);
    } catch (error) {
      // 用户取消/浏览器拒绝都不再静默：取消给一条轻提示，权限拒绝与安全
      // 拦截给可操作文案；真实错误维持原有 LocalFolderError 文案路径。
      if (error instanceof DOMException && error.name === 'AbortError') {
        setNotice(zho ? '已取消选择文件夹。' : 'Folder selection cancelled.');
        return;
      }
      if (error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'SecurityError')) {
        setNotice(zho ? '浏览器拒绝了文件夹访问 — 请在页面中直接点击重试，或检查站点权限。' : 'The browser blocked folder access — click to retry inside the page, or check site permissions.');
        return;
      }
      setNotice(error instanceof LocalFolderError ? error.message : (zho ? '无法选择文件夹。' : 'Could not select the folder.'));
    }
  }, [refreshSources, zho]);

  const reconnect = useCallback(async () => {
    if (!activeId) return;
    const granted = await requestLocalFolderPermission(activeId);
    setPermission(granted ? 'granted' : 'denied');
    if (granted) await scan(activeId);
    else setNotice(zho ? '未获得文件夹读取权限。' : 'Folder read permission was not granted.');
  }, [activeId, scan, zho]);

  const forget = useCallback(async (folderId: string) => {
    await forgetLocalFolderSource(folderId);
    setEntries([]);
    setSelected(new Set());
    await refreshSources();
  }, [refreshSources]);

  const handleDrop = useCallback(async (event: React.DragEvent<HTMLDivElement>) => {
    // 必须在同步段最开头阻止默认行为：任何分支提前返回都不能让浏览器打开拖入的文件。
    event.preventDefault();
    const items = Array.from(event.dataTransfer?.items || []) as Array<DataTransferItem & { getAsFileSystemHandle?: () => Promise<unknown> }>;
    // DataTransferItem 在事件回调返回后失效，必须同步取到 promise 再 await。
    const pending: Promise<unknown>[] = [];
    for (const item of items) {
      const getter = item.getAsFileSystemHandle;
      if (typeof getter !== 'function') continue;
      try {
        pending.push(getter.call(item));
      } catch {
        // 单项无法转成句柄时继续尝试其余项。
      }
    }
    if (!pending.length) {
      setNotice(zho ? '当前浏览器不支持从拖放中保留文件夹引用，请改用“选择文件夹”。' : 'This browser cannot keep a folder reference from a drop. Use "Choose folder" instead.');
      return;
    }
    setDropping(false);
    setNotice(null);
    for (const promise of pending) {
      let handle: unknown;
      try {
        handle = await promise;
      } catch {
        continue;
      }
      try {
        const source = await adoptLocalFolderHandle(handle);
        await refreshSources();
        setActiveId(source.id);
        return;
      } catch (error) {
        setNotice(error instanceof LocalFolderError ? error.message : (zho ? '无法使用拖入的文件夹。' : 'Could not use the dropped folder.'));
        return;
      }
    }
    setNotice(zho ? '拖入的内容里没有可用的文件夹。' : 'No usable folder was found in the drop.');
  }, [refreshSources, zho]);

  const activeSource = useMemo(() => sources.find(source => source.id === activeId) || null, [activeId, sources]);

  const counts = useMemo(() => entries.reduce((result, entry) => {
    result[entry.kind] = (result[entry.kind] || 0) + 1;
    return result;
  }, {} as Partial<Record<LocalFolderMediaKind, number>>), [entries]);

  const tree = useMemo(() => buildFolderTree(entries), [entries]);
  const filtering = Boolean(query.trim()) || kindFilter !== 'all';
  const matchesEntry = useCallback((entry: LocalFolderEntry) => {
    const keyword = query.trim().toLowerCase();
    if (kindFilter !== 'all' && entry.kind !== kindFilter) return false;
    if (keyword && !entry.relativePath.toLowerCase().includes(keyword)) return false;
    return true;
  }, [kindFilter, query]);
  // 筛选 / 搜索时匹配项所在的目录自动展开；否则只有用户展开过的才展开。
  const folderOpen = useCallback((path: string) => filtering || expandedFolders.has(path), [expandedFolders, filtering]);
  // 渲染顺序即 Shift 连选的顺序：每一层先子目录、后散文件；收起的目录不参与可见范围（「全选可见」也只选这些）。
  const orderedEntries = useMemo(() => {
    const result: LocalFolderEntry[] = [];
    const walk = (node: FolderNode) => {
      for (const child of sortedFolders(node)) {
        if (!folderOpen(child.path)) continue;
        walk(child);
      }
      for (const entry of node.entries) if (matchesEntry(entry)) result.push(entry);
    };
    walk(tree);
    return result;
  }, [folderOpen, matchesEntry, tree]);
  const folderCounts = useMemo(() => {
    const counts = new Map<string, number>();
    const walk = (node: FolderNode): number => {
      let count = node.entries.filter(matchesEntry).length;
      for (const child of node.folders.values()) count += walk(child);
      counts.set(node.path, count);
      return count;
    };
    walk(tree);
    return counts;
  }, [matchesEntry, tree]);

  const toggle = (event: React.MouseEvent, entry: LocalFolderEntry) => {
    const index = orderedEntries.findIndex(item => item.relativePath === entry.relativePath);
    // 捕获在 setSelected 之前：React 可能延迟执行 updater，届时 ref 已被下一行改写。
    const previousIndex = lastClickedIndex.current;
    const range = event.shiftKey && previousIndex >= 0 && index >= 0;
    setSelected(current => {
      const next = new Set(current);
      if (range) {
        const start = Math.min(previousIndex, index);
        const end = Math.max(previousIndex, index);
        for (let position = start; position <= end; position += 1) next.add(orderedEntries[position].relativePath);
        return next;
      }
      if (next.has(entry.relativePath)) next.delete(entry.relativePath);
      else next.add(entry.relativePath);
      return next;
    });
    lastClickedIndex.current = index;
  };
  const allVisibleSelected = orderedEntries.length > 0 && orderedEntries.every(entry => selected.has(entry.relativePath));
  const toggleSelectAllVisible = () => {
    setSelected(current => {
      const next = new Set(current);
      if (allVisibleSelected) for (const entry of orderedEntries) next.delete(entry.relativePath);
      else for (const entry of orderedEntries) next.add(entry.relativePath);
      return next;
    });
  };
  const toggleFolder = (path: string) => {
    setExpandedFolders(current => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      writeExpandedFolders(activeId, next);
      return next;
    });
  };
  /** 收起的目录那一叠的封面：子树里最前面的最多 3 个匹配项（先自己这一层，再往下）。 */
  const pilePreview = (node: FolderNode, limit = 3) => {
    const out: LocalFolderEntry[] = [];
    const walk = (current: FolderNode) => {
      for (const entry of current.entries) {
        if (out.length >= limit) return;
        if (matchesEntry(entry)) out.push(entry);
      }
      for (const child of sortedFolders(current)) {
        if (out.length >= limit) return;
        walk(child);
      }
    };
    walk(node);
    return out;
  };

  const insertSelected = async () => {
    const picked = entries.filter(entry => selected.has(entry.relativePath));
    if (!picked.length) {
      setNotice(zho ? '先选择要放进画布的素材。' : 'Select the assets to add to the canvas first.');
      return;
    }
    setInserting(true);
    setNotice(null);
    try {
      await onInsert(picked);
      setSelected(new Set());
      setNotice(zho ? `已把 ${picked.length} 个素材放入画布。` : `Added ${picked.length} assets to the canvas.`);
    } catch (error) {
      setNotice(displayError(error, (zho ? '放入画布失败。' : 'Failed to add to the canvas.')));
    } finally {
      setInserting(false);
    }
  };

  // Insert a single entry — used by double-click and Enter so the canvas gets
  // exactly one node regardless of the current multi-selection.
  const insertOne = async (entry: LocalFolderEntry) => {
    setInserting(true);
    setNotice(null);
    try {
      await onInsert([entry]);
      setSelected(new Set());
      setNotice(zho ? `已把 ${entry.name} 放入画布。` : `Added ${entry.name} to the canvas.`);
    } catch (error) {
      setNotice(displayError(error, (zho ? '放入画布失败。' : 'Failed to add to the canvas.')));
    } finally {
      setInserting(false);
    }
  };

  // Drag a local-folder entry to the canvas. We emit the shared studio-media
  // drag type with a `local-folder:` href — the canvas drop handler resolves it
  // through readLocalFolderFile, so the original file is referenced, not copied.
  // Dragging a selected card carries the whole selection; an unselected card
  // drags just itself.
  const startEntryDrag = (event: React.DragEvent, entry: LocalFolderEntry) => {
    const picked = selected.has(entry.relativePath) && selected.size > 1
      ? entries.filter(item => selected.has(item.relativePath))
      : [entry];
    const items = picked.map(item => ({
      id: localFolderHref(item.folderId, item.relativePath),
      source: 'asset' as const,
      name: item.name,
      href: localFolderHref(item.folderId, item.relativePath),
      mimeType: item.mimeType,
      // StudioMediaItem types this image|video; the workflow drop parser accepts
      // audio too and resolves the real kind from the loaded File's MIME, so the
      // kind stays honest for local-folder audio entries.
      type: item.kind as 'image' | 'video' | 'audio',
    }));
    event.dataTransfer.effectAllowed = 'copy';
    // The canvas drop path expects a single WorkflowSharedMedia for the primary
    // payload; extra selected entries ride along in a parallel key.
    event.dataTransfer.setData(STUDIO_MEDIA_DRAG_TYPE, JSON.stringify(items[0]));
    if (items.length > 1) {
      event.dataTransfer.setData(STUDIO_MEDIA_BATCH_DRAG_TYPE, JSON.stringify(items));
    }
    event.dataTransfer.setData('text/plain', JSON.stringify(items[0]));
  };

  const renderCard = (entry: LocalFolderEntry) => {
    const active = selected.has(entry.relativePath);
    return (
      <button
        key={entry.relativePath}
        type="button"
        title={`${entry.relativePath} · ${formatBytes(entry.bytes)}`}
        className={`local-folder-card${active ? ' is-selected' : ''}`}
        onClick={event => toggle(event, entry)}
        onDoubleClick={() => void insertOne(entry)}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void insertOne(entry); } }}
        draggable
        onDragStart={event => startEntryDrag(event, entry)}
        aria-pressed={active}
        data-testid={`local-folder-card-${entry.relativePath}`}
      >
        <LocalFolderThumb entry={entry} />
        {active && <span className="local-folder-card__check"><Check size={11} /></span>}
        <span className="local-folder-card__name">{entry.name}</span>
      </button>
    );
  };

  const renderPile = (child: FolderNode) => {
    const count = folderCounts.get(child.path) || 0;
    const preview = pilePreview(child);
    return (
      <div key={child.path} className="local-folder-group is-collapsed" data-testid={`local-folder-group-${child.path}`}>
        <button
          type="button"
          className="local-folder-pile"
          aria-expanded={false}
          aria-label={zho ? `展开文件夹 ${child.name}，${count} 项` : `Expand folder ${child.name}, ${count} items`}
          title={child.path}
          onClick={() => toggleFolder(child.path)}
          data-testid={`local-folder-pile-${child.path}`}
        >
          <span className="local-folder-pile__stack" data-count={preview.length} aria-hidden>
            {preview.length
              ? preview.map((entry, index) => (
                <span key={entry.relativePath} className="local-folder-pile__layer" style={{ '--pile-i': index } as React.CSSProperties}>
                  <LocalFolderThumb entry={entry} />
                </span>
              ))
              : <span className="local-folder-pile__layer"><span className="local-folder-card__thumb"><FolderOpen size={14} /></span></span>}
          </span>
          <span className="local-folder-pile__meta">
            <FolderOpen size={11} aria-hidden />
            <span className="local-folder-group__name">{child.name}</span>
            <span className="local-folder-group__count">{count}</span>
          </span>
        </button>
      </div>
    );
  };

  const renderFolder = (node: FolderNode) => {
    const folderEntries = node.entries.filter(matchesEntry);
    const children = sortedFolders(node).filter(child => (folderCounts.get(child.path) || 0) > 0);
    // 每一层先子目录、后散文件。连续收起的子目录排成一格一叠，展开的占整行。
    const blocks: React.ReactNode[] = [];
    let piles: FolderNode[] = [];
    const flushPiles = () => {
      if (!piles.length) return;
      blocks.push(<div key={'piles-' + piles[0].path} className="local-folder-group__items local-folder-group__piles">{piles.map(renderPile)}</div>);
      piles = [];
    };
    for (const child of children) {
      if (!folderOpen(child.path)) { piles.push(child); continue; }
      flushPiles();
      blocks.push(
        <div key={child.path} className="local-folder-group is-expanded" data-testid={`local-folder-group-${child.path}`}>
          <button
            type="button"
            className="local-folder-group__head"
            aria-expanded
            disabled={filtering}
            title={filtering ? (zho ? '筛选时自动展开' : 'Expanded while filtering') : undefined}
            onClick={() => toggleFolder(child.path)}
          >
            <ChevronDown size={12} />
            <FolderOpen size={12} />
            <span className="local-folder-group__name">{child.name}</span>
            <span className="local-folder-group__count">{folderCounts.get(child.path) || 0}</span>
          </button>
          <div className="local-folder-group__children">{renderFolder(child)}</div>
        </div>,
      );
    }
    flushPiles();
    return (
      <>
        {blocks}
        {folderEntries.length > 0 && <div className="local-folder-group__items">{folderEntries.map(renderCard)}</div>}
      </>
    );
  };

  if (!supported) {
    return (
      <div className="local-folder-empty" data-testid="local-folder-unsupported">
        <AlertTriangle size={18} />
        <p>{zho ? '当前环境不支持直接读取本地文件夹。' : 'This environment cannot read a local folder directly.'}</p>
        <p className="local-folder-empty__hint">
          {zho
            ? '文件夹直读依赖浏览器目录授权。宿主 iframe 中可能被浏览器禁用，请改用素材导入或桌面端入口。'
            : 'Folder reading relies on browser directory grants and may be disabled inside a host iframe. Use asset import or the desktop entry instead.'}
        </p>
      </div>
    );
  }

  return (
    <div
      className={`local-folder-browser${dropping ? ' is-dropping' : ''}`}
      data-testid="local-folder-browser"
      ref={gridKeys.paneRef}
      onKeyDown={gridKeys.onPaneKeyDown}
      onDragOver={event => { event.preventDefault(); setDropping(true); }}
      onDragLeave={() => setDropping(false)}
      onDrop={event => { void handleDrop(event); }}
    >
      <div className="local-folder-toolbar">
        <button type="button" className="local-folder-btn" onClick={() => void pick()} data-testid="local-folder-pick">
          <FolderOpen size={13} />
          <span>{zho ? '选择文件夹' : 'Choose folder'}</span>
        </button>
      </div>

      {activeSource && (
        <div className="local-folder-connected" data-testid="local-folder-connected">
          <button
            type="button"
            className="local-folder-btn local-folder-connected__collapse"
            aria-expanded={!sourceCollapsed}
            aria-label={sourceCollapsed ? (zho ? '展开文件夹' : 'Expand folder') : (zho ? '收起文件夹' : 'Collapse folder')}
            title={sourceCollapsed ? (zho ? '展开文件夹' : 'Expand folder') : (zho ? '收起文件夹' : 'Collapse folder')}
            onClick={() => setSourceCollapsed(value => !value)}
            data-testid="local-folder-collapse"
          >
            {sourceCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
          </button>
          <FolderOpen size={12} aria-hidden />
          <span className="local-folder-connected__name" title={activeSource.name}>{activeSource.name}</span>
          <span className="local-folder-connected__count">
            {zho ? `${entries.length} 项` : `${entries.length} items`}
          </span>
          <span className={`local-folder-connected__state is-${permission}`}>
            {permission === 'granted'
              ? (zho ? '已连接' : 'Connected')
              : (zho ? '需要授权' : 'Needs access')}
          </span>
          <button type="button" className="local-folder-btn" onClick={() => void scan(activeSource.id)} disabled={scanning} title={zho ? '重新扫描' : 'Rescan'}>
            {scanning ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
          </button>
          <button type="button" className="local-folder-btn" onClick={() => void forget(activeSource.id)} title={zho ? '忘记该文件夹' : 'Forget folder'}>
            <Trash2 size={12} />
          </button>
        </div>
      )}

      {sources.length > 1 && (
        <div className="local-folder-sources">
          {sources.map(source => (
            <button
              key={source.id}
              type="button"
              className={`local-folder-source${source.id === activeId ? ' is-active' : ''}`}
              onClick={() => setActiveId(source.id)}
              title={source.name}
            >
              {source.name}
            </button>
          ))}
        </div>
      )}

      {!activeId && <p className="local-folder-hint">{zho ? '选择一个文件夹开始浏览，或把文件夹拖到这里。' : 'Choose a folder to start, or drop one here.'}</p>}

      {activeId && permission !== 'granted' && (
        <div className="local-folder-notice" role="status">
          <span>
            {permission === 'missing'
              ? (zho ? '本地文件夹授权已失效，请重新选择。' : 'The folder grant is gone. Choose it again.')
              : (zho ? '浏览器需要你再次确认该文件夹的读取权限。' : 'The browser needs you to confirm folder access again.')}
          </span>
          {permission !== 'missing' && (
            <button type="button" className="local-folder-btn" onClick={() => void reconnect()}>
              <Plug size={13} />
              <span>{zho ? '重新连接' : 'Reconnect'}</span>
            </button>
          )}
        </div>
      )}

      {activeId && permission === 'granted' && !sourceCollapsed && (
        <>
          <div className="local-folder-search">
            <Search size={12} />
            <input
              ref={gridKeys.inputRef}
              value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={gridKeys.onInputKeyDown}
              placeholder={zho ? '筛选文件名' : 'Filter file names'}
              aria-label={zho ? '筛选文件名' : 'Filter file names'}
            />
          </div>
          <div className="local-folder-filters">
            {(Object.keys(KIND_LABEL) as KindFilter[]).map(key => (
              <button
                key={key}
                type="button"
                className={`local-folder-chip${kindFilter === key ? ' is-active' : ''}`}
                onClick={() => setKindFilter(key)}
                data-testid={`local-folder-filter-${key}`}
              >
                {zho ? KIND_LABEL[key].zho : KIND_LABEL[key].en}
                {key !== 'all' && counts[key] ? <span>{counts[key]}</span> : null}
              </button>
            ))}
          </div>

          <div
            className="local-folder-grid"
            data-testid="local-folder-grid"
            onClick={event => { if (event.target === event.currentTarget) setSelected(new Set()); }}
          >
            {renderFolder(tree)}
            {!scanning && !orderedEntries.length && (
              <p className="local-folder-hint">{zho ? '这个范围内没有匹配的图片、视频或音频。' : 'No matching image, video or audio in this folder.'}</p>
            )}
            {scanning && <p className="local-folder-hint">{zho ? '正在扫描…' : 'Scanning…'}</p>}
          </div>

          <div className="local-folder-footer">
            <span>{zho ? `已选 ${selected.size} / ${entries.length}` : `${selected.size} / ${entries.length} selected`}</span>
            <button type="button" className="local-folder-btn" onClick={toggleSelectAllVisible} disabled={!orderedEntries.length} aria-pressed={allVisibleSelected} data-testid="local-folder-select-all">
              {allVisibleSelected ? (zho ? '取消全选' : 'Clear selection') : (zho ? '全选可见' : 'Select visible')}
            </button>
            <button type="button" className="local-folder-btn is-primary" onClick={() => void insertSelected()} disabled={inserting || !selected.size} data-testid="local-folder-insert">
              {inserting ? <Loader2 size={13} className="animate-spin" /> : null}
              <span>{zho ? '放入画布' : 'Add to canvas'}</span>
            </button>
          </div>
        </>
      )}

      {notice && <p className="local-folder-notice" role="status">{notice}</p>}
      {activeSource?.persisted === false && (
        <p className="local-folder-hint">
          {zho
            ? '该文件夹授权只能在本会话内保留，刷新后需要重新选择。'
            : 'This folder grant only lasts for this session; choose it again after a reload.'}
        </p>
      )}
      <p className="local-folder-hint">
        {zho
          ? '只引用原文件，不复制副本；仅缩略图会被缓存在本机。使用云端模型时，被引用的素材会随本次生成发送给对应供应商。'
          : 'Original files are referenced, not copied; only thumbnails are cached locally. With cloud models, referenced assets are sent to that provider for the generation.'}
      </p>
    </div>
  );
};
