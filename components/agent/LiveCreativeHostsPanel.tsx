import { Clapperboard, FolderSync, HardDrive, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useWorkflowStore } from '../workflow/store';
import {
  ONE_WORKSPACE_SCHEMA,
  loadWorkspaceFromBridge,
  mergeWorkspaceRevisions,
  saveWorkspaceToBridge,
  saveWorkspaceToDirectory,
  type OneWorkspaceDocument,
} from '../../services/oneWorkspace';
import {
  dispatchLiveHostAction,
  fetchLiveCreativeHosts,
  type LiveCreativeHostSnapshot,
} from '../../services/studio/liveHostBridgeClient';
import type { DirectoryHandleLike } from '../../services/localFolderSource';
import type { WorkflowProject } from '../workflow/types';

const HOST_LABELS: Record<string, { zh: string; en: string }> = {
  resolve: { zh: 'DaVinci Resolve', en: 'DaVinci Resolve' },
  'after-effects': { zh: 'After Effects', en: 'After Effects' },
  premiere: { zh: 'Premiere Pro', en: 'Premiere Pro' },
  photoshop: { zh: 'Photoshop', en: 'Photoshop' },
};

function formatHostMeta(host: LiveCreativeHostSnapshot): string {
  const parts: string[] = [];
  if (host.documentName) parts.push(host.documentName);
  const tl = host.timeline as { name?: string; fps?: number; playhead?: string } | null | undefined;
  if (tl?.name) parts.push(tl.name);
  if (tl?.fps) parts.push(`${tl.fps}fps`);
  if (tl?.playhead) parts.push(tl.playhead);
  const comp = host.compContext as { compName?: string; fps?: number; currentTimeSec?: number } | null | undefined;
  if (!tl && comp?.compName) parts.push(comp.compName);
  if (!tl && typeof comp?.fps === 'number') parts.push(`${comp.fps}fps`);
  if (host.hostVersion) parts.push(`v${host.hostVersion}`);
  return parts.join(' · ');
}

function createDeviceId(): string {
  try {
    const key = 'iris.workspace.deviceId';
    const existing = window.localStorage.getItem(key);
    if (existing) return existing;
    const next = `web_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(key, next);
    return next;
  } catch {
    return 'web_browser';
  }
}

function buildWorkspaceSnapshot(input: {
  deviceId: string;
  revision: number;
  activeProjectId: string | null;
  projects: WorkflowProject[];
}): OneWorkspaceDocument {
  return {
    schemaVersion: ONE_WORKSPACE_SCHEMA,
    workspaceId: 'default',
    revision: input.revision,
    updatedAt: new Date().toISOString(),
    updatedByDeviceId: input.deviceId,
    activeProjectId: input.activeProjectId,
    projects: input.projects,
    cutTimelines: {},
    assets: {},
    memory: { personal: [], byProject: {} },
  };
}

export function LiveCreativeHostsPanel({ language = 'zho' }: { language?: 'en' | 'zho' }) {
  const zh = language === 'zho';
  const projects = useWorkflowStore(state => state.projects);
  const activeProjectId = useWorkflowStore(state => state.activeProjectId);

  const [bridgeOnline, setBridgeOnline] = useState(false);
  const [hosts, setHosts] = useState<LiveCreativeHostSnapshot[]>([]);
  const [bridgeReason, setBridgeReason] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyHost, setBusyHost] = useState<string | null>(null);
  const [workspaceRevision, setWorkspaceRevision] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const discovery = await fetchLiveCreativeHosts();
      setBridgeOnline(discovery.bridgeOnline);
      setHosts(discovery.hosts);
      setBridgeReason(discovery.bridgeOnline ? null : (discovery.reason || null));
      if (discovery.bridgeOnline) {
        const ws = await loadWorkspaceFromBridge();
        if (ws.ok) setWorkspaceRevision(ws.workspace.revision);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const discovery = await fetchLiveCreativeHosts();
      if (!active) return;
      if (!discovery.bridgeOnline) return;
      setBridgeOnline(true);
      setHosts(discovery.hosts);
      setBridgeReason(null);
      const ws = await loadWorkspaceFromBridge();
      if (active && ws.ok) setWorkspaceRevision(ws.workspace.revision);
    })();
    return () => { active = false; };
  }, []);

  const handleRefreshHostContext = async (host: LiveCreativeHostSnapshot) => {
    setBusyHost(host.host);
    setStatusMessage(null);
    try {
      const result = await dispatchLiveHostAction({
        host: host.host,
        action: 'refresh_context',
        expectedDocumentId: host.documentId || '',
        wait: true,
        timeoutMs: 6000,
      });
      if (result.ok) {
        setStatusMessage(
          zh
            ? `已向 ${HOST_LABELS[host.host]?.zh || host.host} 请求最新上下文（${result.action?.status || 'confirmed'}）。`
            : `Refreshed context from ${HOST_LABELS[host.host]?.en || host.host} (${result.action?.status || 'confirmed'}).`,
        );
        await refresh();
      } else {
        setStatusMessage(result.error?.message || (zh ? '刷新宿主上下文失败。' : 'Failed to refresh host context.'));
      }
    } finally {
      setBusyHost(null);
    }
  };

  const applyMergedProjects = (merged: OneWorkspaceDocument) => {
    useWorkflowStore.setState(state => ({
      projects: merged.projects,
      activeProjectId: state.activeProjectId && merged.projects.some(p => p.id === state.activeProjectId)
        ? state.activeProjectId
        : (merged.activeProjectId || merged.projects[0]?.id || null),
    }));
  };

  const handleSyncToBridge = async () => {
    setStatusMessage(null);
    const localDoc = buildWorkspaceSnapshot({
      deviceId: createDeviceId(),
      revision: workspaceRevision ?? 0,
      activeProjectId,
      projects,
    });
    const res = await saveWorkspaceToBridge(localDoc);
    if (res.ok === true) {
      setWorkspaceRevision(res.workspace.revision);
      if (res.conflicts.length > 0 || res.workspace.projects.length !== projects.length) {
        applyMergedProjects(res.workspace);
      }
      setStatusMessage(
        zh
          ? `已同步到本机共享工作区（rev ${res.workspace.revision}，共 ${res.workspace.projects.length} 个项目${res.conflicts.length ? `，自动合并 ${res.conflicts.length} 处版本冲突` : ''}）。`
          : `Synced to local One Workspace (rev ${res.workspace.revision}, ${res.workspace.projects.length} projects${res.conflicts.length ? `, merged ${res.conflicts.length} conflict(s)` : ''}).`,
      );
    } else {
      const failureReason = 'reason' in res ? res.reason : '';
      setStatusMessage(failureReason || (zh ? '同步工作区失败。' : 'Workspace sync failed.'));
    }
  };

  const handlePullFromBridge = async () => {
    setStatusMessage(null);
    const remote = await loadWorkspaceFromBridge();
    if (remote.ok !== true) {
      const failureReason = 'reason' in remote ? remote.reason : '';
      setStatusMessage(failureReason || (zh ? '本机共享工作区暂无已保存记录。' : 'No saved workspace found on local bridge.'));
      return;
    }
    const localDoc = buildWorkspaceSnapshot({
      deviceId: createDeviceId(),
      revision: workspaceRevision ?? 0,
      activeProjectId,
      projects,
    });
    const { merged, conflicts } = mergeWorkspaceRevisions(localDoc, remote.workspace);
    applyMergedProjects(merged);
    setWorkspaceRevision(remote.workspace.revision);
    setStatusMessage(
      zh
        ? `已从共享工作区合入 ${merged.projects.length} 个项目（rev ${remote.workspace.revision}${conflicts.length ? `，按较新草稿保留 ${conflicts.length} 处冲突` : ''}）。`
        : `Merged ${merged.projects.length} projects from One Workspace (rev ${remote.workspace.revision}).`,
    );
  };

  const handleSaveToLocalFolder = async () => {
    setStatusMessage(null);
    type WritableDirHandle = Omit<DirectoryHandleLike, 'getFileHandle'> & {
      getFileHandle: (name: string, options?: { create?: boolean }) => Promise<{
        getFile: () => Promise<File>;
        createWritable?: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
      }>;
    };
    const picker = (window as unknown as { showDirectoryPicker?: (opts?: { mode?: string }) => Promise<WritableDirHandle> }).showDirectoryPicker;
    if (typeof picker !== 'function') {
      setStatusMessage(zh ? '当前浏览器不支持本地目录直写，请使用 Chrome / Edge 或通过 Iris Bridge 同步。' : 'Directory picker is not supported in this browser.');
      return;
    }
    try {
      const dir = await picker({ mode: 'readwrite' });
      const doc = buildWorkspaceSnapshot({
        deviceId: createDeviceId(),
        revision: (workspaceRevision ?? 0) + 1,
        activeProjectId,
        projects,
      });
      await saveWorkspaceToDirectory(dir, doc);
      setWorkspaceRevision(doc.revision);
      setStatusMessage(
        zh
          ? `已将 One Workspace（workspace.v1.json，${doc.projects.length} 个项目）写入所选目录。`
          : `Saved One Workspace (workspace.v1.json, ${doc.projects.length} projects) to selected folder.`,
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setStatusMessage(error instanceof Error ? error.message : (zh ? '写入本地目录失败。' : 'Failed to save workspace to folder.'));
    }
  };

  const hasDirectoryPicker = typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';

  return (
    <section
      className={'agent-connections-page_' + '_surface'}
      data-testid="live-creative-hosts-panel"
      aria-labelledby="live-creative-hosts-title"
    >
      <header className={'agent-connections-page_' + '_header'}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-[0.12em]" style={{ color: 'var(--isl-ink-ghost)' }}>
              Web-first · Local-enhanced · Iris Connect
            </span>
            <h2 id="live-creative-hosts-title" className="text-base font-bold" style={{ margin: '2px 0 0' }}>
              {zh ? '专业创作宿主与 One Workspace 共享状态' : 'Connected Creative Hosts & One Workspace'}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <span
              data-testid="live-bridge-badge"
              data-online={bridgeOnline ? 'true' : 'false'}
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold"
              style={{
                borderColor: bridgeOnline ? 'var(--isl-mint)' : 'var(--isl-border)',
                color: bridgeOnline ? 'var(--isl-mint-deep)' : 'var(--isl-ink-soft)',
                background: 'var(--isl-surface)',
              }}
            >
              {bridgeOnline ? <Wifi size={12} aria-hidden="true" /> : <WifiOff size={12} aria-hidden="true" />}
              {bridgeOnline ? (zh ? 'Iris Bridge 已连接' : 'Bridge online') : (zh ? '纯网页模式（未连本机 Bridge）' : 'Web-only (Bridge offline)')}
            </span>
            <button
              type="button"
              data-testid="live-hosts-refresh-btn"
              disabled={loading}
              onClick={() => void refresh()}
              className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold"
              style={{ borderColor: 'var(--isl-border)', color: 'var(--isl-ink)', background: 'var(--isl-surface)' }}
            >
              <RefreshCw size={12} aria-hidden="true" />
              {zh ? '刷新状态' : 'Refresh'}
            </button>
          </div>
        </div>
        <p className="mt-1 text-xs" style={{ color: 'var(--isl-ink-soft)' }}>
          {zh
            ? '网页版 Canvas 与内置 Cut 独立可用；需要与本机 DaVinci Resolve / After Effects 实时互通上下文时，只需连接轻量 Iris Connect Bridge，无需安装完整桌面客户端。'
            : 'Iris Web Canvas & Cut work standalone. Connect lightweight Iris Connect Bridge only when you need live context with local DaVinci Resolve / After Effects.'}
        </p>
      </header>

      <div className="m-3 grid gap-3">
        <div
          className="rounded-xl border p-3.5"
          data-testid="live-hosts-list"
          style={{ borderColor: 'var(--isl-border)', background: 'var(--isl-surface)' }}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <strong className="inline-flex items-center gap-1.5 text-xs font-bold">
              <Clapperboard size={13} aria-hidden="true" />
              {zh ? `实时宿主上下文（${hosts.length}）` : `Live Creative Hosts (${hosts.length})`}
            </strong>
          </div>
          {hosts.length > 0 ? (
            <div className="grid gap-2">
              {hosts.map(host => {
                const label = HOST_LABELS[host.host]?.[zh ? 'zh' : 'en'] || host.host;
                const meta = formatHostMeta(host);
                const isOnline = host.status === 'online' && !host.stale;
                return (
                  <div
                    key={host.host}
                    data-testid={`live-host-row-${host.host}`}
                    data-status={host.status}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
                    style={{ borderColor: 'var(--isl-border)', background: 'var(--isl-surface-sunk)' }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-block h-2 w-2 rounded-full"
                          style={{ background: isOnline ? 'var(--isl-mint)' : 'var(--isl-ink-ghost)' }}
                          aria-hidden="true"
                        />
                        <strong>{label}</strong>
                        <span style={{ color: 'var(--isl-ink-soft)' }}>
                          {isOnline
                            ? (zh ? '在线' : 'Online')
                            : host.stale
                              ? (zh ? '心跳超时' : 'Stale')
                              : host.status}
                        </span>
                      </div>
                      {meta && (
                        <div className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--isl-ink-soft)' }}>
                          {meta}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      data-testid={`live-host-refresh-${host.host}`}
                      disabled={!isOnline || busyHost === host.host}
                      onClick={() => void handleRefreshHostContext(host)}
                      className="rounded-lg border px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50"
                      style={{ borderColor: 'var(--isl-border)', color: 'var(--isl-ink)', background: 'var(--isl-surface)' }}
                    >
                      {busyHost === host.host
                        ? (zh ? '同步中…' : 'Syncing…')
                        : (zh ? '拉取最新上下文' : 'Refresh context')}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="m-0 text-xs" style={{ color: 'var(--isl-ink-soft)' }}>
              {bridgeOnline
                ? (zh
                    ? '本机 Iris Bridge 已就绪，当前尚无活跃宿主心跳。打开 DaVinci Resolve / After Effects 插件后会自动上报工程与时间线。'
                    : 'Local Iris Bridge is ready, no active host heartbeat yet. Open the Resolve or After Effects plugin to publish live context.')
                : (bridgeReason || (zh
                    ? '当前未连接本机 Iris Bridge；你仍可直接在网页版使用 Canvas 与内置 Cut 剪辑器。'
                    : 'Not connected to local Iris Bridge. You can continue working in Canvas and built-in Cut directly.'))}
            </p>
          )}
        </div>

        <div
          className="rounded-xl border p-3.5"
          data-testid="one-workspace-sync-card"
          style={{ borderColor: 'var(--isl-border)', background: 'var(--isl-surface)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong className="inline-flex items-center gap-1.5 text-xs font-bold">
                <HardDrive size={13} aria-hidden="true" />
                {zh ? 'One Workspace · 统一工作区' : 'One Workspace · Unified Persistence'}
              </strong>
              <p className="mt-0.5 text-[11px]" style={{ color: 'var(--isl-ink-soft)' }}>
                {zh
                  ? `当前浏览器内有 ${projects.length} 个项目${workspaceRevision !== null ? ` · 共享版本 rev ${workspaceRevision}` : ''}。网页版与本机工具共用同一份 iris.workspace/1 元数据与 Hybrid Asset ID，不强迫上传 4K 本地原素材。`
                  : `${projects.length} projects in browser${workspaceRevision !== null ? ` · shared rev ${workspaceRevision}` : ''}. Web and local tools share one iris.workspace/1 manifest and Hybrid Asset IDs without uploading 4K local originals.`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {bridgeOnline && (
                <>
                  <button
                    type="button"
                    data-testid="one-workspace-push-btn"
                    onClick={() => void handleSyncToBridge()}
                    className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold"
                    style={{ borderColor: 'var(--isl-mint)', color: 'var(--isl-ink)', background: 'var(--isl-surface-sunk)' }}
                  >
                    <FolderSync size={12} aria-hidden="true" />
                    {zh ? '同步到本机共享工作区' : 'Sync to Bridge'}
                  </button>
                  <button
                    type="button"
                    data-testid="one-workspace-pull-btn"
                    onClick={() => void handlePullFromBridge()}
                    className="rounded-lg border px-2.5 py-1 text-xs font-semibold"
                    style={{ borderColor: 'var(--isl-border)', color: 'var(--isl-ink)', background: 'var(--isl-surface)' }}
                  >
                    {zh ? '从共享工作区合入' : 'Merge from Bridge'}
                  </button>
                </>
              )}
              {hasDirectoryPicker && (
                <button
                  type="button"
                  data-testid="one-workspace-folder-btn"
                  onClick={() => void handleSaveToLocalFolder()}
                  className="rounded-lg border px-2.5 py-1 text-xs font-semibold"
                  style={{ borderColor: 'var(--isl-border)', color: 'var(--isl-ink)', background: 'var(--isl-surface)' }}
                >
                  {zh ? '写入本地目录 (workspace.v1.json)' : 'Save to local folder'}
                </button>
              )}
            </div>
          </div>
          {statusMessage && (
            <p
              role="status"
              data-testid="live-hosts-status-message"
              className="mt-2 rounded-lg px-2.5 py-1.5 text-xs"
              style={{ background: 'var(--isl-surface-sunk)', color: 'var(--isl-ink)' }}
            >
              {statusMessage}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
