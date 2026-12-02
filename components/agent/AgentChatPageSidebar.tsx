// 顶栏「聊天」视图的左栏：一列可扫一眼的小卡片（2026-12-01，参照 Hark 聊天页）。
// 只放 Iris 的真实状态：AI 服务、当前项目、Agent 资产、连接。没有可显示的内容就不渲染那张卡，不放假数据。
// 暗色 ZZZ（styles/zzz.css）：卡片切角 + 发丝线、计数是斜体微斜数字（.chat-side__num），主操作是 sticker。
import { ArrowUpRight, Boxes, KeyRound, Link2, PanelsTopLeft, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { resolveBrowserAgentTextRoute } from '../../services/browserAgentKernel';
import { getExtensionBridge, type ExtensionBridgeStatus } from '../../services/extensionBridge';
import { fetchLiveCreativeHosts } from '../../services/studio/liveHostBridgeClient';
import { sharedAssetPartitionStore } from '../../services/agentAssetLineage';
import type { UserApiKey } from '../../types';
import type { WorkflowProject } from '../workflow/types';
import { useWorkflowStore } from '../workflow/store';
import { canvasLabel, projectCanvases } from '../workflow/projectCanvases';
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

export function AgentChatPageSidebar({ language, project, userApiKeys, onOpenSettings, onOpenCanvas, onOpenConnections, probeBridge = fetchLiveCreativeHosts }: AgentChatPageSidebarProps) {
  const zh = language === 'zho';
  const L = (zho: string, en: string) => (zh ? zho : en);
  // 与面板判断「能不能对话」用同一个函数，只取 provider / model 显示，不碰 Key。
  const route = useMemo(() => resolveBrowserAgentTextRoute(userApiKeys), [userApiKeys]);
  const extension = getExtensionBridge();
  const extensionState = useSyncExternalStore(extension.subscribe, extension.getState);
  const allPartitionAssets = useSyncExternalStore(sharedAssetPartitionStore.subscribe, sharedAssetPartitionStore.getAllSnapshot);
  const [bridge, setBridge] = useState<{ online: boolean; hosts: number } | null>(null);

  const agentAssets = useMemo(() => {
    const pid = project?.id;
    return allPartitionAssets.filter(item => item.partition === 'agent' && (!pid || item.projectId === pid));
  }, [allPartitionAssets, project?.id]);

  useEffect(() => {
    void sharedAssetPartitionStore.hydrateFromStorage();
  }, []);

  useEffect(() => {
    // 只探测是否安装（不申请配对），与 ExtensionInstallPrompt 同一做法。
    if (extensionState.status === 'idle') void extension.connect();
  }, [extension, extensionState.status]);

  useEffect(() => {
    let active = true;
    void probeBridge().then(result => { if (active) setBridge({ online: result.bridgeOnline, hosts: result.hosts.length }); }).catch(() => { if (active) setBridge({ online: false, hosts: 0 }); });
    return () => { active = false; };
  }, [probeBridge]);

  const edited = relativeTime(project?.updatedAt, language);
  // 一个项目多张画布：卡片标题是项目名（第一张画布的 title），当前画布名与画布数另起一行。
  const allCanvases = useWorkflowStore(state => state.projects);
  const siblings = useMemo(() => projectCanvases(allCanvases, project?.id), [allCanvases, project?.id]);
  const projectName = siblings[0]?.title || project?.title || '';
  const canvasCount = siblings.length;
  const [extZh, extEn] = EXTENSION_LABEL[extensionState.status] ?? ['未知', 'Unknown'];

  return (
    <div className="chat-side" data-testid="chat-page-sidebar">
      <section className="chat-side__card" data-testid="chat-side-ai" aria-label={L('AI 服务', 'AI service')}>
        <header><Sparkles size={13} aria-hidden="true" /><strong>{L('AI 服务', 'AI service')}</strong>
          <span className={`chat-side__dot${route ? ' is-on' : ''}`} aria-hidden="true" /></header>
        {route ? (
          <p className="chat-side__value" title={`${route.provider} · ${route.model}`}>{route.model}<small>{route.provider}</small></p>
        ) : (
          <>
            <p className="chat-side__hint">{L('还没有可用的文本模型，添加一个 API Key 后就能对话。', 'No text model yet. Add an API key to start chatting.')}</p>
            <button type="button" className="chat-side__action is-primary" onClick={onOpenSettings}><KeyRound size={13} aria-hidden="true" />{L('添加 API Key', 'Add API key')}</button>
          </>
        )}
      </section>

      {project && (
        <section className="chat-side__card" data-testid="chat-side-project" aria-label={L('当前项目', 'Current project')}>
          <header><PanelsTopLeft size={13} aria-hidden="true" /><strong>{L('当前项目', 'Current project')}</strong></header>
          <p className="chat-side__value" title={projectName}>{projectName || L('未命名工作流', 'Untitled workflow')}</p>
          {canvasCount > 1 && (
            <p className="chat-side__meta" data-testid="chat-side-canvas">
              {L(`画布「${canvasLabel(project)}」· 共 `, `Canvas “${canvasLabel(project)}” · `)}<b className="chat-side__num">{canvasCount}</b>{L(' 张', ' canvases')}
            </p>
          )}
          <p className="chat-side__meta">
            <b className="chat-side__num">{project.nodes.length}</b>{L(' 个节点', ` node${project.nodes.length === 1 ? '' : 's'}`)}
            {edited && <> · {L(`${edited}编辑`, `edited ${edited}`)}</>}
          </p>
          <button type="button" className="chat-side__action" onClick={onOpenCanvas}>{L('打开画布', 'Open canvas')}<ArrowUpRight size={13} aria-hidden="true" /></button>
        </section>
      )}

      <section className="chat-side__card" data-testid="chat-side-assets" aria-label={L('Agent 资产', 'Agent assets')}>
        <header><Boxes size={13} aria-hidden="true" /><strong>{L('Agent 资产', 'Agent assets')}</strong></header>
        {agentAssets.length > 0 ? (
          <>
            <p className="chat-side__meta">
              {L('已汇聚 ', '')}<b className="chat-side__num">{agentAssets.length}</b>{L(' 件 Agent 产物', ` synced Agent asset${agentAssets.length === 1 ? '' : 's'}`)}
            </p>
            <dl className="chat-side__facts">
              {agentAssets.slice(0, 4).map(item => (
                <div key={item.assetId} style={{ display: 'contents' }}>
                  <dt>{item.origin}</dt>
                  <dd title={item.filename}>{item.filename}</dd>
                </div>
              ))}
            </dl>
          </>
        ) : (
          <p className="chat-side__hint">{L('Agent 资产库尚未接入，Agent 的产出暂时只在画布上。', 'The Agent asset library is not connected yet; Agent outputs live on the canvas for now.')}</p>
        )}
      </section>

      <section className="chat-side__card" data-testid="chat-side-connections" aria-label={L('连接', 'Connections')}>
        <header><Link2 size={13} aria-hidden="true" /><strong>{L('连接', 'Connections')}</strong></header>
        <dl className="chat-side__facts">
          <dt>{L('浏览器扩展', 'Extension')}</dt>
          <dd><span className={`chat-side__dot${extensionState.status === 'approved' ? ' is-on' : ''}`} aria-hidden="true" />{L(extZh, extEn)}</dd>
          <dt>{L('本机 Bridge', 'Local bridge')}</dt>
          <dd><span className={`chat-side__dot${bridge?.online ? ' is-on' : ''}`} aria-hidden="true" />{bridge === null ? L('检测中…', 'Checking…') : bridge.online ? L(`在线 · ${bridge.hosts} 个宿主`, `Online · ${bridge.hosts} host${bridge.hosts === 1 ? '' : 's'}`) : L('离线', 'Offline')}</dd>
        </dl>
        <button type="button" className="chat-side__action" onClick={onOpenConnections}>{L('打开连接', 'Open connections')}<ArrowUpRight size={13} aria-hidden="true" /></button>
      </section>
    </div>
  );
}
