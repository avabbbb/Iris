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
  fetchCodexThread,
  fetchCodexThreads,
  syncByoaInboxAssets,
  type ByoaSharedTurn,
  type CodexThreadSummary,
} from '../../services/localExecBridgeClient';
import { byoaExternalRunsStore, byoaThreadLastRun, byoaThreadMayHaveSpent, resumeCodexThreadFromIris } from '../../services/byoaExternalRuns';
import { ByoaRunUsage, ByoaSpentNote, byoaSpendConfirmText, byoaSpentCopy } from './ByoaUsageChip';
import { skillDraftFromExternalRun } from '../../services/skillDistillation';
import { useUserSkillsStore, type UserSkillDraft } from '../../stores/useUserSkillsStore';
import { pushAgentGroup } from '../../stores/useAgentGroupInboxStore';
import type { UserApiKey } from '../../types';
import type { WorkflowNode, WorkflowProject } from '../workflow/types';
import { useWorkflowStore } from '../workflow/store';
import { useWorkflowMediaUrl } from '../workflow/media';
import { canvasLabel, projectCanvases } from '../workflow/projectCanvases';
import { buildByoaContinuationPrompt, promoteByoaAssetToCanvas, undoByoaPlacement } from './byoaCanvasSync';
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
  /** 测试注入：共享 BYOA 对话拉取。 */
  loadByoaTurns?: (projectId?: string) => Promise<{ bridgeOnline: boolean; turns: ByoaSharedTurn[] }>;
  /** 测试注入：本机 Codex 会话列表 / 单条（只读）/ 接着做。 */
  loadCodexThreads?: typeof fetchCodexThreads;
  loadCodexThread?: typeof fetchCodexThread;
  resumeCodex?: typeof resumeCodexThreadFromIris;
  /** 测试注入：把做成的外部任务存成 Skill / 撤销。 */
  saveSkill?: (draft: UserSkillDraft) => Promise<{ id: string; name: string }>;
  removeSkill?: (id: string) => Promise<unknown>;
}

/** 本机 Codex 会话（BYOA 路线 C 第 ② 步）：只读看最近几条，用户写一句、点确认才让 Codex 在原会话里接着做。 */
function CodexThreadsBlock({
  language,
  projectId,
  loadThreads,
  loadThread,
  resume,
  saveSkill,
  removeSkill,
  onContinueInChat,
  onDone,
}: {
  language: Lang;
  projectId?: string;
  loadThreads: typeof fetchCodexThreads;
  loadThread: typeof fetchCodexThread;
  resume: typeof resumeCodexThreadFromIris;
  saveSkill: (draft: UserSkillDraft) => Promise<{ id: string; name: string }>;
  removeSkill: (id: string) => Promise<unknown>;
  onContinueInChat: (thread: CodexThreadSummary, messages: Array<{ role: 'user' | 'assistant'; text: string }>) => void;
  onDone: (note: string) => void;
}) {
  const L = (zho: string, en: string) => (language === 'zho' ? zho : en);
  const [threads, setThreads] = useState<CodexThreadSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([]);
  const [composeId, setComposeId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);
  /** 刚做成的一次：可以存成 Skill。只留最近一次，存过就变成「撤销」。 */
  const [lastDone, setLastDone] = useState<{ draft: UserSkillDraft; saved?: { id: string; name: string } } | null>(null);
  const [skillNote, setSkillNote] = useState<string | null>(null);
  // 上次 Iris 派出的运行失败但可能已消耗额度：再发起前多一步明确确认（带上上次实际用了多少），不自动重试。
  const [spendConfirmId, setSpendConfirmId] = useState<string | null>(null);
  const externalRuns = useSyncExternalStore(byoaExternalRunsStore.subscribe, byoaExternalRunsStore.getSnapshot);
  const spentCopy = byoaSpentCopy(language);

  useEffect(() => {
    let active = true;
    void loadThreads({ limit: 5 }).then(res => {
      if (!active) return;
      if (res.ok) setThreads(res.threads.slice(0, 5));
      else { setThreads([]); setError(res.error?.code === 'CAPABILITY_UNAVAILABLE' ? L('本机没有可用的 Codex', 'Codex is not available on this machine') : res.error?.message || null); }
    }).catch(() => { if (active) setThreads([]); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadThreads]);

  const toggleOpen = async (thread: CodexThreadSummary) => {
    if (openId === thread.id) { setOpenId(null); return; }
    setOpenId(thread.id);
    setMessages([]);
    const res = await loadThread(thread.id);
    setMessages(res.ok ? res.messages : [{ role: 'assistant', text: res.error?.message || L('读取失败', 'Could not read') }]);
  };

  const confirmResume = async (thread: CodexThreadSummary) => {
    const prompt = draft.trim();
    if (!prompt || !thread.cwd || runningId) return;
    if (byoaThreadMayHaveSpent(externalRuns, thread.id) && spendConfirmId !== thread.id) {
      setSpendConfirmId(thread.id);
      return;
    }
    setSpendConfirmId(null);
    setRunningId(thread.id);
    const res = await resume({ threadId: thread.id, cwd: thread.cwd, prompt, projectId });
    setRunningId(null);
    setComposeId(null);
    setDraft('');
    setSkillNote(null);
    setLastDone(res.ok ? {
      draft: skillDraftFromExternalRun({
        agent: 'codex',
        prompt,
        summary: res.summary,
        steps: res.sharedTurn?.steps,
        artifacts: res.artifacts.map(a => ({ kind: a.kind, filename: a.filename })),
        language: language === 'zho' ? 'zho' : 'en',
      }),
    } : null);
    onDone(res.ok
      ? L(`Codex 接着做完了，回收 ${res.artifacts.length} 件产物`, `Codex finished; ${res.artifacts.length} asset(s) collected`)
      : L(`Codex 没做成：${res.error?.message || '未知原因'}`, `Codex failed: ${res.error?.message || 'unknown error'}`));
  };

  const saveLast = async () => {
    if (!lastDone || lastDone.saved) return;
    try {
      const saved = await saveSkill(lastDone.draft);
      setLastDone({ ...lastDone, saved: { id: saved.id, name: saved.name } });
      setSkillNote(L(`已存进我的技能库：「${saved.name}」`, `Saved to My Skills: “${saved.name}”`));
    } catch (err) {
      setSkillNote(err instanceof Error ? err.message : L('存失败了', 'Could not save'));
    }
  };
  const undoSave = async () => {
    if (!lastDone?.saved) return;
    await removeSkill(lastDone.saved.id);
    setLastDone({ draft: lastDone.draft });
    setSkillNote(L('已撤销，没存', 'Undone'));
  };

  if (threads === null) return null;
  return (
    <div className="chat-side__byoa-turns" data-testid="chat-side-codex-threads">
      <div className="chat-side__subhead">
        <MessageSquareShare size={11} aria-hidden="true" />
        <span>{L(`本机 Codex 会话 (${threads.length})`, `Local Codex sessions (${threads.length})`)}</span>
      </div>
      {threads.length === 0 && <p className="chat-side__meta">{error || L('还没有 Codex 会话', 'No Codex sessions yet')}</p>}
      {lastDone && (
        <div className="chat-side__byoa-skill" data-testid="chat-codex-save-skill">
          <p className="chat-side__meta">{skillNote || L('这次做成了，下次同类任务想照做吗？', 'That worked. Reuse it next time?')}</p>
          {lastDone.saved
            ? <button type="button" className="chat-side__action" data-testid="chat-codex-undo-skill" onClick={() => void undoSave()}>{L('撤销', 'Undo')}</button>
            : <button type="button" className="chat-side__action" data-testid="chat-codex-save-skill-btn" data-tip={lastDone.draft.name} onClick={() => void saveLast()}>{L('存成 Skill', 'Save as Skill')}</button>}
        </div>
      )}
      {threads.map(thread => {
        const when = thread.updatedAt ? relativeTime(new Date(thread.updatedAt * 1000).toISOString(), language) : null;
        const spent = byoaThreadMayHaveSpent(externalRuns, thread.id);
        const lastRun = byoaThreadLastRun(externalRuns, thread.id);
        const confirmingSpend = spent && spendConfirmId === thread.id;
        return (
          <div key={thread.id} className="chat-side__byoa-turn" data-testid={`chat-codex-thread-${thread.id}`}>
            <div className="chat-side__byoa-turn-head">
              <span className="chat-side__asset-tag">codex</span>
              {when && <span className="chat-side__meta">{when}</span>}
            </div>
            <p className="chat-side__byoa-turn-text">{thread.preview || L('（没有标题）', '(untitled)')}</p>
            {lastRun && <div className="chat-side__byoa-usage"><ByoaRunUsage run={lastRun} language={language} testId={`chat-codex-usage-${thread.id}`} /></div>}
            {spent && !confirmingSpend && <ByoaSpentNote language={language} testId={`chat-codex-spent-note-${thread.id}`} />}
            {openId === thread.id && (
              <ol className="chat-side__codex-messages" data-testid={`chat-codex-messages-${thread.id}`}>
                {messages.slice(-6).map((message, index) => (
                  <li key={index} data-role={message.role}><b>{message.role === 'user' ? L('你', 'You') : 'Codex'}</b>{message.text}</li>
                ))}
              </ol>
            )}
            {composeId === thread.id ? (
              <div className="chat-side__codex-compose">
                <textarea
                  data-testid={`chat-codex-draft-${thread.id}`}
                  value={draft}
                  rows={2}
                  placeholder={L('让 Codex 接着做什么？', 'What should Codex do next?')}
                  onChange={event => setDraft(event.target.value)}
                />
                {confirmingSpend && <p className="byoa-spent-note" role="alert" data-testid={`chat-codex-spend-confirm-${thread.id}`}>{byoaSpendConfirmText(lastRun, language)}</p>}
                <div className="chat-side__codex-actions">
                  <button
                    type="button"
                    className="chat-side__action is-primary"
                    data-testid={`chat-codex-confirm-${thread.id}`}
                    disabled={!draft.trim() || !thread.cwd || runningId !== null}
                    data-tip={thread.cwd ? L(`在 ${thread.cwd} 里接着做`, `Continue in ${thread.cwd}`) : L('这条会话没有工作目录', 'This session has no working directory')}
                    onClick={() => void confirmResume(thread)}
                  >
                    {runningId === thread.id ? L('Codex 在做…', 'Codex working…') : confirmingSpend ? spentCopy.confirmAction : L('确认派给 Codex', 'Send to Codex')}
                  </button>
                  <button type="button" className="chat-side__action" onClick={() => { setComposeId(null); setDraft(''); setSpendConfirmId(null); }}>{L('取消', 'Cancel')}</button>
                </div>
              </div>
            ) : (
              <div className="chat-side__codex-actions">
                <button type="button" className="chat-side__action" data-testid={`chat-codex-open-${thread.id}`} onClick={() => void toggleOpen(thread)}>
                  {openId === thread.id ? L('收起', 'Hide') : L('看看', 'View')}
                </button>
                {openId === thread.id && messages.length > 0 && (
                  <button type="button" className="chat-side__action" data-testid={`chat-codex-bring-${thread.id}`} onClick={() => onContinueInChat(thread, messages)}>
                    {L('带入对话', 'Bring to chat')}
                  </button>
                )}
                <button type="button" className="chat-side__action" data-testid={`chat-codex-resume-${thread.id}`} disabled={!thread.cwd} onClick={() => setComposeId(thread.id)}>
                  {L('接着做', 'Continue')}
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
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
      data-tip={language === 'zho' ? `将「${title}」连接到当前对话上下文` : `Connect "${title}" to this conversation`}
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
  loadByoaTurns = fetchByoaConversations,
  loadCodexThreads = fetchCodexThreads,
  loadCodexThread = fetchCodexThread,
  resumeCodex = resumeCodexThreadFromIris,
  saveSkill,
  removeSkill,
}: AgentChatPageSidebarProps) {
  const createUserSkill = useUserSkillsStore(state => state.create);
  const removeUserSkill = useUserSkillsStore(state => state.remove);
  const zh = language === 'zho';
  const L = (zho: string, en: string) => (zh ? zho : en);
  const route = useMemo(() => resolveBrowserAgentTextRoute(userApiKeys), [userApiKeys]);
  const extension = getExtensionBridge();
  const extensionState = useSyncExternalStore(extension.subscribe, extension.getState);
  const allPartitionAssets = useSyncExternalStore(sharedAssetPartitionStore.subscribe, sharedAssetPartitionStore.getAllSnapshot);
  const [bridge, setBridge] = useState<{ online: boolean; hosts: number } | null>(null);
  const [byoaTurns, setByoaTurns] = useState<ByoaSharedTurn[]>([]);
  const [connectedNodeIds, setConnectedNodeIds] = useState<string[]>([]);
  const [syncingInbox, setSyncingInbox] = useState(false);
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  /** 最近一次落位（撤销用）；画布之后又改过时撤销会被拒绝并提示。 */
  const [lastPlacement, setLastPlacement] = useState<{ projectId: string; changeSetId: string } | null>(null);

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
        }
      })
      .catch(() => {
        if (active) setBridge({ online: false, hosts: 0 });
      });
    return () => { active = false; };
  }, [probeBridge, loadByoaTurns, project?.id]);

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
    setLastPlacement(null);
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
        const where = res.placement === 'fill'
          ? L('填进了选中的节点', 'filled the selected node')
          : res.placement === 'beside'
            ? (res.connected ? L('放在来源节点右边并连线', 'placed right of its source, connected') : L('放在来源节点右边', 'placed right of its source'))
            : L('放在画布最右侧', 'placed at the right edge of the canvas');
        setStatusNote(L(`${asset.filename}：${where}`, `${asset.filename}: ${where}`));
        setLastPlacement({ projectId: project.id, changeSetId: res.changeSetId });
      } else {
        setStatusNote(res.error);
        setLastPlacement(null);
      }
    } finally {
      setPromotingId(null);
    }
  }, [L, project, promotingId]);

  const handleUndoPlacement = useCallback(() => {
    if (!lastPlacement) return;
    const res = undoByoaPlacement(lastPlacement.projectId, lastPlacement.changeSetId);
    setStatusNote(res.ok === true ? L('已撤销这次落位', 'Placement undone') : res.error);
    setLastPlacement(null);
  }, [L, lastPlacement]);

  const handleBringCodexThread = useCallback((thread: CodexThreadSummary, messages: Array<{ role: 'user' | 'assistant'; text: string }>) => {
    const lines = messages.slice(-6).map(m => `${m.role === 'user' ? L('用户', 'User') : 'Codex'}：${m.text.slice(0, 400)}`);
    pushAgentGroup({
      nodeIds: [],
      label: `Codex · ${thread.preview.slice(0, 24) || thread.id.slice(0, 8)}`,
      prompt: [L(`[本机 Codex 会话 · ${thread.preview.slice(0, 60)}]`, `[Local Codex session · ${thread.preview.slice(0, 60)}]`), ...lines, L('请基于这段 Codex 会话在当前画布继续：', 'Continue from this Codex session on the current canvas:')].join('\n'),
    });
  }, [L]);

  const handleCodexDone = useCallback((note: string) => {
    setStatusNote(note);
    void syncByoaInboxAssets(project?.id);
    void loadByoaTurns(project?.id).then(res => { if (Array.isArray(res.turns)) setByoaTurns(res.turns); }).catch(() => undefined);
  }, [loadByoaTurns, project?.id]);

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

  return (
    <div className="chat-side" data-testid="chat-page-sidebar">
      <section className="chat-side__card" data-testid="chat-side-ai" aria-label={L('AI 服务', 'AI service')}>
        <header><Sparkles size={13} aria-hidden="true" /><strong>{L('AI 服务', 'AI service')}</strong>
          <span className={`chat-side__dot${route ? ' is-on' : ''}`} aria-hidden="true" /></header>
        {route ? (
          <p className="chat-side__value" data-tip={`${route.provider} · ${route.model}`}>{route.model}<small>{route.provider}</small></p>
        ) : (
          <>
            <p className="chat-side__hint">{L('还没有可用的文本模型，添加一个 API Key 后就能对话。', 'No text model yet. Add an API key to start chatting.')}</p>
            <button type="button" className="chat-side__action is-primary" onClick={onOpenSettings}><KeyRound size={13} aria-hidden="true" />{L('添加 API Key', 'Add API key')}</button>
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
          <p className="chat-side__value" data-tip={projectName}>{projectName || L('未命名工作流', 'Untitled workflow')}</p>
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
              data-tip={L('从本机 Bridge 同步外部 BYOA 多模态产物', 'Sync external BYOA multimodal assets')}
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
                  <span className="chat-side__asset-name" data-tip={item.filename}>{item.filename}</span>
                  {project && (
                    <button
                      type="button"
                      className="chat-side__asset-pull"
                      data-testid={`chat-pull-asset-${item.assetId}`}
                      disabled={promotingId === item.assetId}
                      onClick={() => void handlePromoteByoaAsset(item)}
                      data-tip={L('获取真实媒体字节并收入当前画布', 'Pull media bytes onto canvas')}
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
        {statusNote && (
          <p className="chat-side__meta" role="status">
            {statusNote}
            {lastPlacement && (
              <>
                {' '}
                <button type="button" className="chat-side__asset-pull" data-testid="chat-undo-placement" onClick={handleUndoPlacement}>
                  {L('撤销', 'Undo')}
                </button>
              </>
            )}
          </p>
        )}
      </section>

      <section className="chat-side__card" data-testid="chat-side-connections" aria-label={L('连接', 'Connections')}>
        <header><Link2 size={13} aria-hidden="true" /><strong>{L('连接与 BYOA', 'Connections & BYOA')}</strong></header>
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
        {bridge?.online && (
          <CodexThreadsBlock
            language={language}
            projectId={project?.id}
            loadThreads={loadCodexThreads}
            loadThread={loadCodexThread}
            resume={resumeCodex}
            saveSkill={saveSkill ?? createUserSkill}
            removeSkill={removeSkill ?? removeUserSkill}
            onContinueInChat={handleBringCodexThread}
            onDone={handleCodexDone}
          />
        )}
        <button type="button" className="chat-side__action" onClick={onOpenConnections}>{L('打开连接', 'Open connections')}<ArrowUpRight size={13} aria-hidden="true" /></button>
      </section>
    </div>
  );
}
