// 顶栏「聊天」视图的左栏：Hark 式视觉素材连接器 + 素材处理快捷台 + BYOA 产物/对话共享（DESIGN §16.1）。
// 严格只读单一权威状态（Workflow store / sharedAssetPartitionStore / Local Bridge），不建第二套聊天库，不放假数据。
// 纯 token（styles/agentChatPage.css），0 层玻璃，300px 左栏 12px 间距。
import {
  ArrowDownToLine,
  ArrowUpRight,
  Boxes,
  Check,
  Film,
  Image as ImageIcon,
  KeyRound,
  Link2,
  MessageSquareShare,
  Mic,
  Music,
  PanelsTopLeft,
  RefreshCw,
  Scissors,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { resolveBrowserAgentTextRoute } from '../../services/browserAgentKernel';
import { getExtensionBridge, type ExtensionBridgeStatus } from '../../services/extensionBridge';
import { fetchLiveCreativeHosts } from '../../services/studio/liveHostBridgeClient';
import { sharedAssetPartitionStore, type PartitionedAssetRecord } from '../../services/agentAssetLineage';
import {
  fetchByoaConversations,
  probeLocalExecutionCapabilities,
  subscribeByoaLiveEvents,
  syncByoaInboxAssets,
  type ByoaSharedTurn,
  type LocalExecCapabilitiesResult,
} from '../../services/localExecBridgeClient';
import { pushAgentGroup } from '../../stores/useAgentGroupInboxStore';
import type { UserApiKey } from '../../types';
import type { WorkflowNode, WorkflowProject } from '../workflow/types';
import { useWorkflowStore } from '../workflow/store';
import { useWorkflowMediaUrl } from '../workflow/media';
import { canvasLabel, projectCanvases } from '../workflow/projectCanvases';
import { buildByoaContinuationPrompt, promoteByoaAssetToCanvas } from './byoaCanvasSync';
import '../../styles/agentChatPage.css';

type Lang = 'zho' | 'en';

export interface AgentChatPageSidebarProps {
  language: Lang;
  project: WorkflowProject | null | undefined;
  userApiKeys: UserApiKey[];
  onOpenSettings: () => void;
  onOpenCanvas: () => void;
  onOpenConnections: () => void;
  /** 测试注入：本机 Bridge 探测（默认 fetchLiveCreativeHosts，没有已保存的连接时不发请求）。 */
  probeBridge?: () => Promise<{ bridgeOnline: boolean; hosts: unknown[] }>;
  /** 测试注入：探测已安装的外部 BYOA Agent（Codex / Claude）。 */
  probeCapabilities?: () => Promise<LocalExecCapabilitiesResult>;
  /** 测试注入：共享 BYOA 对话拉取。 */
  loadByoaTurns?: (projectId?: string) => Promise<{ bridgeOnline: boolean; turns: ByoaSharedTurn[] }>;
}

const EXTENSION_LABEL: Record<ExtensionBridgeStatus, [string, string]> = {
  unconfigured: ['未配置', 'Not configured'],
  'not-installed': ['未安装', 'Not installed'],
  idle: ['检测中…', 'Checking…'],
  connecting: ['检测中…', 'Checking…'],
  none: ['未配对', 'Not paired'],
  pending: ['等待批准', 'Waiting for approval'],
  approved: ['已配对', 'Paired'],
  rejected: ['已拒绝', 'Rejected'],
  revoked: ['已撤销', 'Revoked'],
  disconnected: ['已断开', 'Disconnected'],
  unsupported: ['此浏览器不支持', 'Unsupported browser'],
};

function relativeTime(iso: string | undefined, language: Lang): string | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return null;
  const seconds = Math.round((time - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(language === 'zho' ? 'zh-CN' : 'en', { numeric: 'auto' });
  const abs = Math.abs(seconds);
  if (abs < 60) return rtf.format(seconds, 'second');
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(seconds / 3600), 'hour');
  return rtf.format(Math.round(seconds / 86400), 'day');
}

function CanvasConnectorTile({
  node,
  connected,
  language,
  onConnect,
}: {
  node: WorkflowNode;
  connected: boolean;
  language: Lang;
  onConnect: (node: WorkflowNode) => void;
}) {
  const isImage = node.type === 'image';
  const isVideo = node.type === 'video';
  const isAudio = node.type === 'audio';
  const image = useWorkflowMediaUrl(isImage ? node.metadata?.storageKey : undefined, isImage ? node.metadata?.href : undefined, isImage ? node.metadata?.artifactRef : undefined);
  const poster = useWorkflowMediaUrl(isVideo ? node.metadata?.posterStorageKey : undefined, isVideo ? node.metadata?.poster : undefined);
  const thumb = isImage ? image.url : isVideo ? poster.url : undefined;
  const title = node.title || (isVideo ? '视频' : isAudio ? '音频' : '图片');
  return (
    <button
      type="button"
      className={`chat-side__connector${connected ? ' is-connected' : ''}`}
      data-testid={`chat-connector-tile-${node.id}`}
      title={language === 'zho' ? `将「${title}」连接到当前对话上下文` : `Connect "${title}" to this conversation`}
      onClick={() => onConnect(node)}
    >
      <span className="chat-side__connector-thumb">
        {thumb ? (
          <img src={thumb} alt="" draggable={false} />
        ) : isVideo ? (
          <Film size={14} aria-hidden="true" />
        ) : isAudio ? (
          <Music size={14} aria-hidden="true" />
        ) : (
          <ImageIcon size={14} aria-hidden="true" />
        )}
        {connected && (
          <span className="chat-side__connector-check" aria-hidden="true">
            <Check size={9} strokeWidth={3} />
          </span>
        )}
      </span>
      <span className="chat-side__connector-name">{title}</span>
    </button>
  );
}

export function AgentChatPageSidebar({
  language,
  project,
  userApiKeys,
  onOpenSettings,
  onOpenCanvas,
  onOpenConnections,
  probeBridge = fetchLiveCreativeHosts,
  probeCapabilities = probeLocalExecutionCapabilities,
  loadByoaTurns = fetchByoaConversations,
}: AgentChatPageSidebarProps) {
  const zh = language === 'zho';
  const L = (zho: string, en: string) => (zh ? zho : en);
  const route = useMemo(() => resolveBrowserAgentTextRoute(userApiKeys), [userApiKeys]);
  const extension = getExtensionBridge();
  const extensionState = useSyncExternalStore(extension.subscribe, extension.getState);
  const allPartitionAssets = useSyncExternalStore(sharedAssetPartitionStore.subscribe, sharedAssetPartitionStore.getAllSnapshot);
  const [bridge, setBridge] = useState<{ online: boolean; hosts: number } | null>(null);
  const [byoaAgents, setByoaAgents] = useState<string[]>([]);
  const [liveSseConnected, setLiveSseConnected] = useState(false);
  const [byoaTurns, setByoaTurns] = useState<ByoaSharedTurn[]>([]);
  const [connectedNodeIds, setConnectedNodeIds] = useState<string[]>([]);
  const [syncingInbox, setSyncingInbox] = useState(false);
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const agentAssets = useMemo(() => {
    const pid = project?.id;
    return allPartitionAssets.filter(item => item.partition === 'agent' && (!pid || item.projectId === pid || item.projectId === 'default'));
  }, [allPartitionAssets, project?.id]);

  const canvasMediaNodes = useMemo(() => {
    if (!project?.nodes) return [];
    return project.nodes
      .filter(node => (node.type === 'image' || node.type === 'video' || node.type === 'audio') && node.isVisible !== false)
      .slice(-8)
      .reverse();
  }, [project?.nodes]);

  useEffect(() => {
    void sharedAssetPartitionStore.hydrateFromStorage();
  }, []);

  useEffect(() => {
    if (extensionState.status === 'idle') void extension.connect();
  }, [extension, extensionState.status]);

  useEffect(() => {
    let active = true;
    void probeBridge()
      .then(result => {
        if (!active) return;
        setBridge({ online: result.bridgeOnline, hosts: result.hosts.length });
        if (result.bridgeOnline) {
          void syncByoaInboxAssets(project?.id);
          void loadByoaTurns(project?.id).then(res => {
            if (active && Array.isArray(res.turns)) setByoaTurns(res.turns);
          }).catch(() => undefined);
          void probeCapabilities().then(caps => {
            if (!active || !caps?.bridgeOnline) return;
            const installed = Object.entries(caps.externalAgents || {})
              .filter(([, info]) => Boolean(info?.installed))
              .map(([name]) => name === 'claude' ? 'Claude Code' : name === 'codex' ? 'Codex' : name);
            setByoaAgents(installed);
          }).catch(() => undefined);
        } else {
          setByoaAgents([]);
        }
      })
      .catch(() => {
        if (active) {
          setBridge({ online: false, hosts: 0 });
          setByoaAgents([]);
        }
      });
    return () => { active = false; };
  }, [probeBridge, probeCapabilities, loadByoaTurns, project?.id]);

  useEffect(() => {
    if (!bridge?.online) {
      setLiveSseConnected(false);
      return;
    }
    return subscribeByoaLiveEvents({
      projectId: project?.id,
      onConnected: () => setLiveSseConnected(true),
      onDisconnected: () => setLiveSseConnected(false),
      onAsset: asset => {
        setStatusNote(zh ? `实时收到外部产物：${asset.filename}` : `Live external asset: ${asset.filename}`);
      },
      onTurn: turn => {
        setByoaTurns(prev => [turn, ...prev.filter(item => item.turnId !== turn.turnId)].slice(0, 20));
      },
    });
  }, [zh, bridge?.online, project?.id]);

  const handleConnectCanvasNode = useCallback((node: WorkflowNode) => {
    pushAgentGroup({
      nodeIds: [node.id],
      label: node.title || L('画布素材', 'Canvas media'),
    });
    setConnectedNodeIds(prev => (prev.includes(node.id) ? prev : [...prev, node.id]));
  }, [L]);

  const handleDispatchMediaOp = useCallback((kind: 'cut' | 'voiceover' | 'cutout' | 'breakdown') => {
    const targetIds = connectedNodeIds.length > 0
      ? connectedNodeIds
      : (project?.selectedNodeIds?.length ? project.selectedNodeIds : canvasMediaNodes.slice(0, 2).map(n => n.id));
    const prompts: Record<typeof kind, [string, string]> = {
      cut: [
        '请查看当前连接的视频/素材，调用时间线剪辑或视频裁剪工具，帮我给出精剪方案并执行粗剪。',
        'Inspect the connected video/media assets and plan or apply a rough timeline cut.',
      ],
      voiceover: [
        '请先查可用配音音色（iris_voiceover list_voices），再结合当前画布镜头或脚本，帮我规划并创建配音旁白节点（不自动扣费）。',
        'List available TTS voices with iris_voiceover, then draft and create a voiceover audio node aligned to this project.',
      ],
      cutout: [
        '请对当前连接的图片执行本地 $0 棚拍抠图与黑白红三底边缘质检（iris_local_cutout_composite）。',
        'Run local $0 cutout and 3-backdrop edge inspection on the connected image.',
      ],
      breakdown: [
        '请对当前连接的视频做硬切拆镜与代表关键帧提取（iris_video_shot_breakdown），并把分镜关键帧落到画布。',
        'Run shot breakdown and representative keyframe extraction on the connected video.',
      ],
    };
    const [zhPrompt, enPrompt] = prompts[kind];
    pushAgentGroup({
      nodeIds: targetIds,
      label: L('素材处理任务', 'Media processing'),
      prompt: L(zhPrompt, enPrompt),
    });
  }, [L, canvasMediaNodes, connectedNodeIds, project?.selectedNodeIds]);

  const handleSyncByoa = useCallback(async () => {
    if (syncingInbox) return;
    setSyncingInbox(true);
    setStatusNote(null);
    try {
      const [inboxRes, turnsRes] = await Promise.all([
        syncByoaInboxAssets(project?.id),
        loadByoaTurns(project?.id),
      ]);
      if (Array.isArray(turnsRes.turns)) setByoaTurns(turnsRes.turns);
      setStatusNote(
        inboxRes.bridgeOnline
          ? L(`已同步 ${inboxRes.synced} 件外部产物`, `Synced ${inboxRes.synced} external asset(s)`)
          : L('本机 Bridge 未在线', 'Local bridge offline'),
      );
    } finally {
      setSyncingInbox(false);
    }
  }, [L, loadByoaTurns, project?.id, syncingInbox]);

  const handlePromoteByoaAsset = useCallback(async (asset: PartitionedAssetRecord) => {
    if (!project || promotingId) return;
    setPromotingId(asset.assetId);
    setStatusNote(null);
    try {
      const res = await promoteByoaAssetToCanvas(project.id, asset, { attachToChat: true });
      if (res.ok === true) {
        setStatusNote(L(`已收入画布并连接对话：${asset.filename}`, `Added to canvas & chat: ${asset.filename}`));
      } else {
        setStatusNote(res.error);
      }
    } finally {
      setPromotingId(null);
    }
  }, [L, project, promotingId]);

  const handleContinueByoaTurn = useCallback((turn: ByoaSharedTurn) => {
    pushAgentGroup({
      nodeIds: [],
      label: `BYOA · ${turn.agent}`,
      prompt: buildByoaContinuationPrompt(turn, language),
    });
  }, [language]);

  const edited = relativeTime(project?.updatedAt, language);
  const allCanvases = useWorkflowStore(state => state.projects);
  const siblings = useMemo(() => projectCanvases(allCanvases, project?.id), [allCanvases, project?.id]);
  const projectName = siblings[0]?.title || project?.title || '';
  const canvasCount = siblings.length;
  const visibleNodeCount = useMemo(
    () => (project?.nodes || []).filter(n => n.type !== 'plugin:agent-session').length,
    [project?.nodes],
  );
  const [extZh, extEn] = EXTENSION_LABEL[extensionState.status] ?? ['未知', 'Unknown'];

  const byoaModeReady = !route && Boolean(bridge?.online);
  const byoaAgentsLabel = byoaAgents.length > 0
    ? byoaAgents.join(' / ')
    : (bridge && bridge.hosts > 0 ? L(`${bridge.hosts} 个外部宿主`, `${bridge.hosts} host(s)`) : L('本机 Bridge', 'Local Bridge'));

  return (
    <div className="chat-side" data-testid="chat-page-sidebar">
      <section className="chat-side__card" data-testid="chat-side-ai" data-byoa-mode={byoaModeReady ? 'true' : undefined} aria-label={L('AI 服务', 'AI service')}>
        <header>
          <Sparkles size={13} aria-hidden="true" />
          <strong>{byoaModeReady ? L('BYOA 引擎', 'BYOA Engine') : L('AI 服务', 'AI service')}</strong>
          <span className={`chat-side__dot${(route || byoaModeReady) ? ' is-on' : ''}`} aria-hidden="true" />
        </header>
        {route ? (
          <>
            <p className="chat-side__value" title={`${route.provider} · ${route.model}`}>{route.model}<small>{route.provider}</small></p>
            {bridge?.online && (
              <p className="chat-side__meta">
                <span className="chat-side__asset-tag">BYOA · LIVE</span>{' '}
                {byoaAgentsLabel}
              </p>
            )}
          </>
        ) : byoaModeReady ? (
          <>
            <p className="chat-side__value" data-testid="chat-side-byoa-ready" title={byoaAgentsLabel}>
              {L('外部 Agent 已接管', 'External Agent Ready')}
              <small>{byoaAgentsLabel}</small>
            </p>
            <p className="chat-side__hint">
              {L(
                '当前走 BYOA 协同，无需重复填写内置 API Key；仅需画布节点直出图/视频时再按需补 Key。',
                'Running in BYOA mode with your external agent — no built-in API key needed unless running direct canvas generation.',
              )}
            </p>
            <div className="chat-side__action-row">
              <button type="button" className="chat-side__action" onClick={onOpenConnections}>
                <Link2 size={12} aria-hidden="true" />{L('BYOA 连接', 'Connections')}
              </button>
              <button type="button" className="chat-side__action" onClick={onOpenSettings}>
                <KeyRound size={12} aria-hidden="true" />{L('按需配节点 Key', 'Optional Key')}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="chat-side__hint">{L('还没有可用的文本模型：可添加 API Key 使用内置助手，或连接本机 BYOA（Codex / Claude）免填 Key。', 'No text model yet: add an API key for built-in chat, or connect local BYOA (Codex / Claude) with zero key setup.')}</p>
            <div className="chat-side__action-row">
              <button type="button" className="chat-side__action is-primary" onClick={onOpenSettings}><KeyRound size={13} aria-hidden="true" />{L('添加 API Key', 'Add API key')}</button>
              <button type="button" className="chat-side__action" onClick={onOpenConnections}><Link2 size={12} aria-hidden="true" />{L('连接 BYOA', 'Connect BYOA')}</button>
            </div>
          </>
        )}
      </section>

      {project && (
        <section className="chat-side__card" data-testid="chat-side-project" aria-label={L('当前项目', 'Current project')}>
          <header>
            <PanelsTopLeft size={13} aria-hidden="true" />
            <strong>{L('当前项目', 'Current project')}</strong>
            <button type="button" className="chat-side__head-link" onClick={onOpenCanvas}>
              {L('打开画布', 'Open canvas')}<ArrowUpRight size={12} aria-hidden="true" />
            </button>
          </header>
          <p className="chat-side__value" title={projectName}>{projectName || L('未命名工作流', 'Untitled workflow')}</p>
          {canvasCount > 1 && (
            <p className="chat-side__meta" data-testid="chat-side-canvas">
              {L(`画布「${canvasLabel(project)}」· 共 `, `Canvas “${canvasLabel(project)}” · `)}<b className="chat-side__num">{canvasCount}</b>{L(' 张', ' canvases')}
            </p>
          )}
          <p className="chat-side__meta">
            <b className="chat-side__num">{visibleNodeCount}</b>{L(' 个节点', ` node${visibleNodeCount === 1 ? '' : 's'}`)}
            {edited && <> · {L(`${edited}编辑`, `edited ${edited}`)}</>}
          </p>

          {canvasMediaNodes.length > 0 && (
            <div className="chat-side__connectors-wrap" data-testid="chat-side-media-connectors">
              <div className="chat-side__subhead">
                <Link2 size={11} aria-hidden="true" />
                <span>{L('画布素材连接器（点选加入对话）', 'Canvas media connectors')}</span>
              </div>
              <div className="chat-side__connectors">
                {canvasMediaNodes.map(node => (
                  <CanvasConnectorTile
                    key={node.id}
                    node={node}
                    connected={connectedNodeIds.includes(node.id)}
                    language={language}
                    onConnect={handleConnectCanvasNode}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="chat-side__ops-wrap" data-testid="chat-side-media-ops">
            <div className="chat-side__subhead">
              <Wand2 size={11} aria-hidden="true" />
              <span>{L('素材处理能力', 'Media processing')}</span>
            </div>
            <div className="chat-side__ops">
              <button type="button" className="chat-side__op-btn" data-testid="chat-op-cut" onClick={() => handleDispatchMediaOp('cut')}>
                <Scissors size={12} aria-hidden="true" /><span>{L('剪辑时间线', 'Timeline cut')}</span>
              </button>
              <button type="button" className="chat-side__op-btn" data-testid="chat-op-voiceover" onClick={() => handleDispatchMediaOp('voiceover')}>
                <Mic size={12} aria-hidden="true" /><span>{L('配音旁白', 'Voiceover')}</span>
              </button>
              <button type="button" className="chat-side__op-btn" data-testid="chat-op-cutout" onClick={() => handleDispatchMediaOp('cutout')}>
                <ImageIcon size={12} aria-hidden="true" /><span>{L('抠图质检', 'Cutout QA')}</span>
              </button>
              <button type="button" className="chat-side__op-btn" data-testid="chat-op-breakdown" onClick={() => handleDispatchMediaOp('breakdown')}>
                <Film size={12} aria-hidden="true" /><span>{L('拆镜抽帧', 'Shot split')}</span>
              </button>
            </div>
          </div>
        </section>
      )}

      <section className="chat-side__card" data-testid="chat-side-assets" aria-label={L('Agent 资产', 'Agent assets')}>
        <header>
          <Boxes size={13} aria-hidden="true" />
          <strong>{L('Agent 资产', 'Agent assets')}</strong>
          {(bridge?.online || agentAssets.length > 0) && (
            <button
              type="button"
              className="chat-side__head-link"
              data-testid="chat-side-sync-byoa-btn"
              disabled={syncingInbox}
              onClick={() => void handleSyncByoa()}
              title={L('从本机 Bridge 同步外部 BYOA 多模态产物', 'Sync external BYOA multimodal assets')}
            >
              <RefreshCw size={11} aria-hidden="true" />
              <span>{syncingInbox ? L('同步中…', 'Syncing…') : L('同步', 'Sync')}</span>
            </button>
          )}
        </header>
        {agentAssets.length > 0 ? (
          <>
            <p className="chat-side__meta">
              {L('已汇聚 ', '')}<b className="chat-side__num">{agentAssets.length}</b>{L(' 件 Agent / BYOA 产物', ` synced Agent asset${agentAssets.length === 1 ? '' : 's'}`)}
            </p>
            <div className="chat-side__asset-list" data-testid="chat-side-byoa-asset-list">
              {agentAssets.slice(0, 5).map(item => (
                <div key={item.assetId} className="chat-side__asset-row">
                  <span className="chat-side__asset-tag">{item.origin}</span>
                  <span className="chat-side__asset-name" title={item.filename}>{item.filename}</span>
                  {project && (
                    <button
                      type="button"
                      className="chat-side__asset-pull"
                      data-testid={`chat-pull-asset-${item.assetId}`}
                      disabled={promotingId === item.assetId}
                      onClick={() => void handlePromoteByoaAsset(item)}
                      title={L('获取真实媒体字节并收入当前画布', 'Pull media bytes onto canvas')}
                    >
                      <ArrowDownToLine size={11} aria-hidden="true" />
                      <span>{promotingId === item.assetId ? '…' : L('入画布', 'To canvas')}</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="chat-side__hint">{L('Agent 资产库尚未接入，Agent 的产出暂时只在画布上。', 'The Agent asset library is not connected yet; Agent outputs live on the canvas for now.')}</p>
        )}
        {statusNote && <p className="chat-side__meta" role="status">{statusNote}</p>}
      </section>

      <section className="chat-side__card" data-testid="chat-side-connections" aria-label={L('连接', 'Connections')}>
        <header>
          <Link2 size={13} aria-hidden="true" />
          <strong>{L('连接与 BYOA', 'Connections & BYOA')}</strong>
          {liveSseConnected && (
            <span
              className="chat-side__dot is-on"
              data-testid="chat-byoa-sse-live"
              title={L('BYOA 实时热推已连接', 'BYOA live SSE stream connected')}
            />
          )}
        </header>
        <dl className="chat-side__facts">
          <dt>{L('浏览器扩展', 'Extension')}</dt>
          <dd><span className={`chat-side__dot${extensionState.status === 'approved' ? ' is-on' : ''}`} aria-hidden="true" />{L(extZh, extEn)}</dd>
          <dt>{L('本机 Bridge', 'Local bridge')}</dt>
          <dd><span className={`chat-side__dot${bridge?.online ? ' is-on' : ''}`} aria-hidden="true" />{bridge === null ? L('检测中…', 'Checking…') : bridge.online ? L(`在线 · ${bridge.hosts} 个宿主`, `Online · ${bridge.hosts} host${bridge.hosts === 1 ? '' : 's'}`) : L('离线', 'Offline')}</dd>
        </dl>
        {byoaTurns.length > 0 && (
          <div className="chat-side__byoa-turns" data-testid="chat-side-byoa-turns">
            <div className="chat-side__subhead">
              <MessageSquareShare size={11} aria-hidden="true" />
              <span>{L(`共享 BYOA 对话 (${byoaTurns.length})`, `Shared BYOA dialogue (${byoaTurns.length})`)}</span>
            </div>
            {byoaTurns.slice(0, 3).map(turn => (
              <div key={turn.turnId} className="chat-side__byoa-turn" data-testid={`chat-byoa-turn-${turn.turnId}`}>
                <div className="chat-side__byoa-turn-head">
                  <span className="chat-side__asset-tag">{turn.agent}</span>
                  {turn.artifacts.length > 0 && (
                    <span className="chat-side__meta">{L(`${turn.artifacts.length} 件产物`, `${turn.artifacts.length} asset(s)`)}</span>
                  )}
                </div>
                <p className="chat-side__byoa-turn-text">{turn.summary || turn.prompt}</p>
                <button
                  type="button"
                  className="chat-side__action"
                  data-testid={`chat-continue-byoa-${turn.turnId}`}
                  onClick={() => handleContinueByoaTurn(turn)}
                >
                  {L('带入对话继续', 'Continue in chat')}
                </button>
              </div>
            ))}
          </div>
        )}
        <button type="button" className="chat-side__action" onClick={onOpenConnections}>{L('打开连接', 'Open connections')}<ArrowUpRight size={13} aria-hidden="true" /></button>
      </section>
    </div>
  );
}
