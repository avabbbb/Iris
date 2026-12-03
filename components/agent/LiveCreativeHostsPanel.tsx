import { FolderSync, HardDrive, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useWorkflowStore } from '../workflow/store';
import { ConnectionRow } from './ConnectionRow';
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

  const bridgeState = bridgeOnline
    ? (zh ? `已连接 · ${hosts.length} 个创作宿主在线` : `Connected · ${hosts.length} creative host(s) online`)
    : (zh ? '未连接 · 纯网页模式' : 'Not connected · web-only');
  const workspaceState = zh
    ? `浏览器内 ${projects.length} 个项目${workspaceRevision !== null ? ` · 共享版本 rev ${workspaceRevision}` : ''}`
    : `${projects.length} projects in this browser${workspaceRevision !== null ? ` · shared rev ${workspaceRevision}` : ''}`;
  const folderLabel = zh ? '写入本地目录' : 'Save to folder';

  return (
    <div className="conn-page__group" data-testid="live-creative-hosts-panel" role="group" aria-labelledby="live-creative-hosts-title">
      <h2 id="live-creative-hosts-title" className="conn-page__label">{zh ? '本机与创作宿主' : 'This computer & creative hosts'}</h2>
      <div className="conn-well">
        <ConnectionRow
          language={language}
          status={bridgeOnline ? 'on' : 'off'}
          name="Iris Bridge"
          state={bridgeState}
          stateTestId="live-bridge-badge"
          stateProps={{ 'data-online': bridgeOnline ? 'true' : 'false' }}
          action={(
            <button
              type="button"
              className="conn-row__action"
              data-testid="live-hosts-refresh-btn"
              disabled={loading}
              onClick={() => void refresh()}
            >
              <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" className={loading ? 'conn-spin' : undefined} />
              {loading ? (zh ? '检测中…' : 'Checking…') : (zh ? '重新检测' : 'Check again')}
            </button>
          )}
          details={(
            <>
              <p>
                {zh
                  ? '网页版 Canvas 独立可用；需要与本机 DaVinci Resolve / After Effects 实时互通上下文时，只需连接轻量 Iris Connect Bridge，无需安装完整桌面客户端。'
                  : 'The Iris web Canvas works standalone. Connect lightweight Iris Connect Bridge only when you need live context with local DaVinci Resolve / After Effects.'}
              </p>
              {!bridgeOnline && (
                <p>
                  {bridgeReason || (zh
                    ? '当前未连接本机 Iris Bridge；你仍可直接在网页版使用 Canvas。'
                    : 'Not connected to local Iris Bridge. You can keep working in the web Canvas.')}
                </p>
              )}
            </>
          )}
        />
        <div className="conn-well__rows" data-testid="live-hosts-list" data-count={hosts.length}>
          {hosts.length > 0 ? hosts.map(host => {
            const label = HOST_LABELS[host.host]?.[zh ? 'zh' : 'en'] || host.host;
            const meta = formatHostMeta(host);
            const isOnline = host.status === 'online' && !host.stale;
            const word = isOnline ? (zh ? '在线' : 'Online') : host.stale ? (zh ? '心跳超时' : 'Stale') : host.status;
            return (
              <ConnectionRow
                key={host.host}
                language={language}
                testId={`live-host-row-${host.host}`}
                status={isOnline ? 'on' : host.stale ? 'warn' : 'off'}
                name={label}
                state={meta ? `${word} · ${meta}` : word}
                action={(
                  <button
                    type="button"
                    className="conn-row__action"
                    data-testid={`live-host-refresh-${host.host}`}
                    disabled={!isOnline || busyHost === host.host}
                    onClick={() => void handleRefreshHostContext(host)}
                  >
                    {busyHost === host.host ? (zh ? '同步中…' : 'Syncing…') : (zh ? '拉取上下文' : 'Refresh context')}
                  </button>
                )}
              />
            );
          }) : (
            <ConnectionRow
              language={language}
              status="idle"
              name={zh ? 'DaVinci Resolve · After Effects' : 'DaVinci Resolve · After Effects'}
              state={bridgeOnline
                ? (zh ? '等待插件心跳 · 打开插件后自动出现' : 'Waiting for a plugin heartbeat')
                : (zh ? '连接 Bridge 后，打开插件即可出现在这里' : 'Appears here once Bridge is on and a plugin is open')}
              details={(
                <p>
                  {zh
                    ? '本机 Iris Bridge 就绪后，打开 DaVinci Resolve / After Effects 插件会自动上报工程与时间线；Agent 可以读取当前时间线、播放头与合成。'
                    : 'Once Iris Bridge is running, the Resolve / After Effects plugins publish the project and timeline; the agent can read the timeline, playhead and comp.'}
                </p>
              )}
            />
          )}
        </div>
        <ConnectionRow
          language={language}
          testId="one-workspace-sync-card"
          status={workspaceRevision !== null ? 'on' : 'idle'}
          name={zh ? '统一工作区 · One Workspace' : 'One Workspace'}
          state={workspaceState}
          action={bridgeOnline ? (
            <button type="button" className="conn-row__action" data-testid="one-workspace-push-btn" onClick={() => void handleSyncToBridge()}>
              <FolderSync size={14} strokeWidth={1.75} aria-hidden="true" />
              {zh ? '同步' : 'Sync'}
            </button>
          ) : hasDirectoryPicker ? (
            <button type="button" className="conn-row__action" data-testid="one-workspace-folder-btn" onClick={() => void handleSaveToLocalFolder()}>
              <HardDrive size={14} strokeWidth={1.75} aria-hidden="true" />
              {folderLabel}
            </button>
          ) : undefined}
          details={(
            <>
              <p>
                {zh
                  ? '网页版与本机工具共用同一份 iris.workspace/1 元数据与 Hybrid Asset ID，不强迫上传 4K 本地原素材。'
                  : 'Web and local tools share one iris.workspace/1 manifest and Hybrid Asset IDs without uploading 4K local originals.'}
              </p>
              {(bridgeOnline || hasDirectoryPicker) && (
                <div className="conn-row__links">
                  {bridgeOnline && (
                    <button type="button" className="conn-link" data-testid="one-workspace-pull-btn" onClick={() => void handlePullFromBridge()}>
                      {zh ? '从共享工作区合入' : 'Merge from Bridge'}
                    </button>
                  )}
                  {bridgeOnline && hasDirectoryPicker && (
                    <button type="button" className="conn-link" data-testid="one-workspace-folder-btn" onClick={() => void handleSaveToLocalFolder()}>
                      {zh ? '写入本地目录（workspace.v1.json）' : 'Save to local folder (workspace.v1.json)'}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        />
        {statusMessage && (
          <p role="status" data-testid="live-hosts-status-message" className="conn-status-line">{statusMessage}</p>
        )}
      </div>
    </div>
  );
}
