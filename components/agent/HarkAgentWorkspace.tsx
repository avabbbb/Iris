import {
  Activity,
  ArrowRight,
  ArrowUp,
  Brain,
  Check,
  CheckCircle2,
  Cpu,
  Download,
  FolderKanban,
  Home,
  KeyRound,
  Layers,
  Link2,
  MessageSquare,
  Mic,
  MicOff,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import '../../styles/harkAgent.css';
import { useVoiceInput } from '../../hooks/useVoiceInput';
import { PERSONAL_MEMORY_SCOPE, resolveMemoryAuthor, type AgentMemoryScope } from '../../services/agentProjectMemory';
import { readApprovalMode, writeApprovalMode, type ApprovalMode } from '../../services/agentToolPolicy';
import { createBrowserAgentTaskStore } from '../../services/agentTaskStore';
import {
  setServiceModelConfirmedInVault,
  syncServiceManifestsToBrowserVault,
  type BrowserVaultSyncSummary,
} from '../../services/browserVaultFs';
import {
  compileGenerativePanel,
  loadGenerativePanels,
  saveGenerativePanels,
  type GenerativePanelSpec,
} from '../../services/generativePanels';
import {
  DEFAULT_HEARTBEAT_CONFIG,
  loadHeartbeatConfig,
  loadProactiveSnapshot,
  runProactiveReasoningCycle,
  saveHeartbeatConfig,
  saveProactiveSnapshot,
  type ProactiveHeartbeatConfig,
  type ProactiveInsight,
  type ProactiveLoopSnapshot,
} from '../../services/proactiveAgentLoop';
import {
  distillSkillAndMemoriesFromProject,
  type DistillationResult,
} from '../../services/skillDistillation';
import { listUsageRecords, type UsageRecord } from '../../utils/usageMonitor';
import { useAgentMemoryStore } from '../../stores/useAgentMemoryStore';
import { useAgentReceiptStore } from '../../stores/useAgentReceiptStore';
import { decideCanvasAgentApproval, stopCanvasAgentRun, useCanvasAgentStore } from '../../stores/useCanvasAgentStore';
import { useUserSkillsStore, type RemovedUserSkill } from '../../stores/useUserSkillsStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { AssetLibrary, UserApiKey } from '../../types';
import { buildProductionBible } from '../workflow/productionBible';
import { useWorkflowStore } from '../workflow/store';
import { WORKFLOW_TEMPLATES, buildWorkflowTemplate } from '../workflow/templates';
import type { WorkflowProject } from '../workflow/types';
import { AgentConnectionsPage, AgentDrawerEmptyState } from './AgentWorkspace';
import { GenerativePanelCard } from './GenerativePanelRenderer';
import { IrisAgentPanel } from './IrisAgentPanel';
import { getHarkAtmosphere } from './harkPanels';

export type HarkWorkspaceTab = 'home' | 'chat' | 'projects' | 'handoff' | 'vault' | 'connections';

export interface HarkAgentWorkspaceProps {
  project: WorkflowProject | null;
  language?: 'en' | 'zho';
  userApiKeys?: UserApiKey[];
  assetLibrary?: AssetLibrary;
  onAddApiKey?: (payload: Omit<UserApiKey, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateApiKey?: (id: string, patch: Partial<Omit<UserApiKey, 'id' | 'createdAt'>>) => void;
  onOpenSettings: () => void;
  onFocusNode?: (nodeId: string) => void;
  onCreateProject: (title?: string, seed?: Pick<WorkflowProject, 'nodes' | 'connections'>) => void;
}

const APPROVAL_OPTIONS: ReadonlyArray<{ id: ApprovalMode; zho: string; en: string; descZho: string; descEn: string }> = [
  { id: 'always-ask', zho: '逐次确认（最安全）', en: 'Always ask', descZho: '所有写入、付费生成与删除都需明确确认。', descEn: 'Every write, spend, and delete asks before running.' },
  { id: 'write', zho: '自动编辑画布', en: 'Auto canvas writes', descZho: '允许自动修改节点与连线；付费生成与删除仍强制确认。', descEn: 'Auto-apply canvas edits; paid spend and delete still require confirmation.' },
  { id: 'yolo', zho: '高效执行（守住硬闸）', en: 'Autonomous (hard gates intact)', descZho: '放行常规工具；费用扣款与删除硬闸永不跳过。', descEn: 'Auto-run routine tools; spend and delete hard gates are never bypassed.' },
];

export function HarkAgentWorkspace({
  project,
  language = 'zho',
  userApiKeys = [],
  assetLibrary,
  onAddApiKey,
  onUpdateApiKey,
  onOpenSettings,
  onFocusNode,
  onCreateProject,
}: HarkAgentWorkspaceProps) {
  const en = language === 'en';
  const L = (zh: string, enText: string) => (en ? enText : zh);
  const [tab, setTab] = useState<HarkWorkspaceTab>('home');
  const [heroPrompt, setHeroPrompt] = useState('');
  const [pendingChatPrompt, setPendingChatPrompt] = useState<{ id: string; text: string } | null>(null);

  // Generative Data-Bound Business Panels
  const [panels, setPanels] = useState<GenerativePanelSpec[]>([]);
  const [panelDraft, setPanelDraft] = useState('');
  const [panelCompiling, setPanelCompiling] = useState(false);
  const [panelNotice, setPanelNotice] = useState<string | null>(null);

  // Hybrid Proactive Agent Loop + Heartbeat
  const [proactiveSnapshot, setProactiveSnapshot] = useState<ProactiveLoopSnapshot | null>(null);
  const [proactiveBusy, setProactiveBusy] = useState(false);
  const [heartbeat, setHeartbeat] = useState<ProactiveHeartbeatConfig>(DEFAULT_HEARTBEAT_CONFIG);

  // Real usage records & iris.vault/1 + iris.service/1 manifests
  const [usageRecords, setUsageRecords] = useState<UsageRecord[]>([]);
  const [vaultSummary, setVaultSummary] = useState<BrowserVaultSyncSummary | null>(null);

  // Skill Distillation & Self-Improvement Loop
  const [distillBusy, setDistillBusy] = useState(false);
  const [distillation, setDistillation] = useState<DistillationResult | null>(null);
  const [savedSkillUndo, setSavedSkillUndo] = useState<RemovedUserSkill | null>(null);
  const [distillNotice, setDistillNotice] = useState<string | null>(null);

  // Memory Governance & Search
  const [memoryScopeTab, setMemoryScopeTab] = useState<AgentMemoryScope>('personal');
  const [memorySearch, setMemorySearch] = useState('');
  const [memoryDraft, setMemoryDraft] = useState('');
  const [memoryTagsDraft, setMemoryTagsDraft] = useState('');

  const [projectSearch, setProjectSearch] = useState('');
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>(() => readApprovalMode());
  const [ledgerTasks, setLedgerTasks] = useState<Array<Record<string, unknown>>>([]);

  const projects = useWorkflowStore(state => state.projects);
  const activeProjectId = useWorkflowStore(state => state.activeProjectId);
  const setActiveProject = useWorkflowStore(state => state.setActiveProject);
  const setCanvasView = useWorkspaceStore(state => state.setCanvasView);

  const liveCanvasRuns = useCanvasAgentStore(state => state.live);
  const memoriesByProject = useAgentMemoryStore(state => state.byProject);
  const recentMemoryChanges = useAgentMemoryStore(state => state.recentChanges);
  const loadMemories = useAgentMemoryStore(state => state.load);
  const loadPersonalMemories = useAgentMemoryStore(state => state.loadPersonal);
  const addMemory = useAgentMemoryStore(state => state.add);
  const addPersonalMemory = useAgentMemoryStore(state => state.addPersonal);
  const confirmMemory = useAgentMemoryStore(state => state.confirm);
  const removeMemory = useAgentMemoryStore(state => state.remove);
  const undoForgetMemory = useAgentMemoryStore(state => state.undoForget);

  const receiptsByProject = useAgentReceiptStore(state => state.byProject);
  const createSkill = useUserSkillsStore(state => state.create);
  const removeSkill = useUserSkillsStore(state => state.remove);
  const restoreSkill = useUserSkillsStore(state => state.restore);

  const personalMemories = memoriesByProject[PERSONAL_MEMORY_SCOPE] || [];
  const projectMemories = project ? (memoriesByProject[project.id] || []) : [];
  const projectReceipts = project ? (receiptsByProject[project.id] || []) : [];

  // 异步读取（IndexedDB）可能在卸载之后才回来：卸载后不再 setState（测试环境拆掉 window 后回来的更新会变成未处理的拒绝）。
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Load persisted panels, proactive state, personal memory, and usage records
  useEffect(() => {
    let cancelled = false;
    void loadGenerativePanels().then(next => { if (!cancelled) setPanels(next); });
    void loadProactiveSnapshot().then(snap => { if (!cancelled && snap) setProactiveSnapshot(snap); });
    void loadHeartbeatConfig().then(next => { if (!cancelled) setHeartbeat(next); });
    void loadPersonalMemories();
    void listUsageRecords().then(next => { if (!cancelled) setUsageRecords(next); }).catch(() => { if (!cancelled) setUsageRecords([]); });
    return () => { cancelled = true; };
  }, [loadPersonalMemories]);

  // Load project-scoped memories & background tasks
  useEffect(() => {
    if (!project) { setLedgerTasks([]); return; }
    let cancelled = false;
    void loadMemories(project.id);
    void createBrowserAgentTaskStore(project.id).load().then(records => {
      if (!cancelled) setLedgerTasks([...records].reverse());
    }).catch(() => { if (!cancelled) setLedgerTasks([]); });
    return () => { cancelled = true; };
  }, [project?.id, loadMemories, tab]);

  // Sync userApiKeys -> real iris.vault/1 + iris.service/1 manifests in IndexedDB VaultFs
  useEffect(() => {
    let cancelled = false;
    void syncServiceManifestsToBrowserVault(userApiKeys)
      .then(summary => { if (!cancelled) setVaultSummary(summary); })
      .catch(() => { if (!cancelled) setVaultSummary(null); });
    return () => { cancelled = true; };
  }, [userApiKeys]);

  const voice = useVoiceInput({
    language,
    onFinalTranscript: transcript => {
      setHeroPrompt(prev => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
    },
  });

  const liveEntries = useMemo(() => Object.entries(liveCanvasRuns), [liveCanvasRuns]);
  const runningCount = liveEntries.filter(([, entry]) => entry.phase === 'running' || entry.phase === 'queued').length;
  const pendingApprovals = liveEntries.filter(([, entry]) => Boolean(entry.approval)).length;

  const atmosphere = useMemo(() => getHarkAtmosphere(new Date(), language), [language]);
  const bible = useMemo(() => buildProductionBible(project), [project]);

  const executeProactiveScan = useCallback(async (allowLlm: boolean) => {
    setProactiveBusy(true);
    try {
      const freshUsage = await listUsageRecords().catch(() => usageRecords);
      if (!mountedRef.current) return;
      setUsageRecords(freshUsage);
      const snap = await runProactiveReasoningCycle({
        project,
        allProjects: projects,
        usageRecords: freshUsage,
        personalMemories,
        projectMemories,
        userApiKeys,
        pendingApprovals,
        language,
        allowLlm,
      });
      if (mountedRef.current) setProactiveSnapshot(snap);
      await saveProactiveSnapshot(snap);
    } finally {
      if (mountedRef.current) setProactiveBusy(false);
    }
  }, [project, projects, usageRecords, personalMemories, projectMemories, userApiKeys, pendingApprovals, language]);

  // Initial deterministic signal scan + periodic heartbeat timer when enabled
  useEffect(() => {
    void executeProactiveScan(false);
  }, [project?.id, pendingApprovals, personalMemories.length, projectMemories.length]);

  useEffect(() => {
    if (!heartbeat.enabled) return;
    const ms = Math.max(30, heartbeat.intervalSec) * 1000;
    const timer = window.setInterval(() => {
      void executeProactiveScan(heartbeat.autoLlmReasoning);
    }, ms);
    return () => window.clearInterval(timer);
  }, [heartbeat.enabled, heartbeat.intervalSec, heartbeat.autoLlmReasoning, executeProactiveScan]);

  const statusPillState = pendingApprovals > 0 ? 'approval' : (runningCount > 0 || proactiveBusy) ? 'running' : 'ready';
  const statusPillText = pendingApprovals > 0
    ? L(`等待审批 · ${pendingApprovals}`, `Needs approval · ${pendingApprovals}`)
    : runningCount > 0
      ? L(`实时执行中 · ${runningCount}`, `Working · ${runningCount}`)
      : proactiveBusy
        ? L('主动推理中…', 'Reasoning…')
        : heartbeat.enabled
          ? L(`心跳监控中 · ${heartbeat.intervalSec}s`, `Heartbeat · ${heartbeat.intervalSec}s`)
          : L('就绪 · 本地 Vault', 'Ready · Local Vault');

  const dispatchPromptToChat = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    if (!project) onCreateProject(clean.slice(0, 24));
    setPendingChatPrompt({ id: `hark_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, text: clean });
    setHeroPrompt('');
    setTab('chat');
  };

  const handleHeroKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      dispatchPromptToChat(heroPrompt);
    }
  };

  const handleInsightAction = (insight: ProactiveInsight) => {
    if (insight.actionKind === 'open-settings') { onOpenSettings(); return; }
    if (insight.actionKind === 'open-handoff') { setTab('handoff'); return; }
    if (insight.actionKind === 'open-vault') { setTab('vault'); return; }
    if (insight.actionKind === 'open-canvas') {
      if (insight.nodeId && onFocusNode) onFocusNode(insight.nodeId);
      else setCanvasView('spatial');
      return;
    }
    if (insight.prompt) dispatchPromptToChat(insight.prompt);
  };

  const handleAdoptProposedMemory = async (insight: ProactiveInsight) => {
    if (!insight.proposedMemory) return;
    const { text, scope, tags } = insight.proposedMemory;
    if (scope === 'personal') {
      await addPersonalMemory({ text, tags, status: 'pending', evidence: { kind: 'distill', refId: insight.id, note: insight.title } });
    } else if (project) {
      await addMemory(project.id, { text, tags, scope: 'project', status: 'pending', evidence: { kind: 'distill', refId: insight.id, note: insight.title } });
    }
    setTab('vault');
  };

  const handleCompileGenerativePanel = async (promptOverride?: string) => {
    const promptText = (promptOverride ?? panelDraft).trim();
    if (!promptText || panelCompiling) return;
    setPanelCompiling(true);
    setPanelNotice(null);
    try {
      const { spec, llmError } = await compileGenerativePanel({
        prompt: promptText,
        userApiKeys,
        language,
      });
      const next = await saveGenerativePanels([spec, ...panels]);
      setPanels(next);
      setPanelDraft('');
      setPanelNotice(spec.generatedBy === 'llm'
        ? L(`已由真实模型（${spec.generatedModel}）编译动态业务面板「${spec.title}」`, `Compiled live panel "${spec.title}" via ${spec.generatedModel}`)
        : L(`当前未连接模型（${llmError || '未配置 BYOK'}），已回退为本地数据面板规格`, `No LLM route (${llmError || 'BYOK not configured'}); created local fallback spec`));
    } finally {
      setPanelCompiling(false);
    }
  };

  const handleToggleChecklistItem = async (panelId: string, itemId: string) => {
    const updated = panels.map(panel => panel.id !== panelId ? panel : {
      ...panel,
      items: (panel.items || []).map(item => item.id === itemId ? { ...item, done: !item.done } : item),
    });
    setPanels(await saveGenerativePanels(updated));
  };

  const handleRemovePanel = async (panelId: string) => {
    setPanels(await saveGenerativePanels(panels.filter(p => p.id !== panelId)));
  };

  const handleToggleHeartbeat = async (patch: Partial<ProactiveHeartbeatConfig>) => {
    const next = { ...heartbeat, ...patch };
    setHeartbeat(next);
    await saveHeartbeatConfig(next);
  };

  const handleRunDistillation = async () => {
    if (!project || distillBusy) return;
    setDistillBusy(true);
    setDistillNotice(null);
    try {
      const result = await distillSkillAndMemoriesFromProject({
        project,
        receipts: projectReceipts,
        userApiKeys,
        language,
      });
      setDistillation(result);
      setDistillNotice(result.distilledBy === 'llm'
        ? L(`已通过真实模型（${result.model}）从执行轨迹提炼 1 个 Skill 与 ${result.memories.length} 条待确认记忆`, `Distilled 1 Skill and ${result.memories.length} candidate memories via ${result.model}`)
        : L(`未连接 LLM，已从画布拓扑结构提炼候选 Skill 与记忆（可审阅后保存）`, `Distilled structured recipe Skill & candidate memories (offline fallback)`));
    } finally {
      setDistillBusy(false);
    }
  };

  const handleSaveDistilledSkill = async () => {
    if (!distillation) return;
    const saved = await createSkill(distillation.skill);
    setSavedSkillUndo({ skill: saved, index: 0 });
    setDistillNotice(L(`已保存 Skill「${saved.name}」到我的技能库（支持撤销）`, `Saved Skill "${saved.name}" to your skill library`));
  };

  const handleUndoDistilledSkill = async () => {
    if (!savedSkillUndo) return;
    await removeSkill(savedSkillUndo.skill.id);
    setSavedSkillUndo(null);
    setDistillNotice(L('已撤销刚保存的 Skill', 'Undid saved Skill'));
  };

  const handlePushDistilledMemories = async () => {
    if (!distillation) return;
    for (const mem of distillation.memories) {
      if (mem.scope === 'personal') {
        await addPersonalMemory({ text: mem.text, tags: mem.tags, status: 'pending', author: 'agent', evidence: mem.evidence });
      } else if (project) {
        await addMemory(project.id, { text: mem.text, tags: mem.tags, scope: 'project', status: 'pending', author: 'agent', evidence: mem.evidence });
      }
    }
    setDistillNotice(L(`已将 ${distillation.memories.length} 条候选记忆送入「记忆与保险库」待你确认`, `Sent ${distillation.memories.length} candidate memories to Pending Review`));
  };

  const handleAddMemory = async () => {
    if (!memoryDraft.trim()) return;
    const tags = memoryTagsDraft.split(/[,，\s]+/).map(s => s.trim()).filter(Boolean);
    if (memoryScopeTab === 'personal') {
      await addPersonalMemory({ text: memoryDraft.trim(), tags, status: 'active', author: 'user', evidence: { kind: 'user' } });
    } else if (project) {
      await addMemory(project.id, { text: memoryDraft.trim(), tags, scope: 'project', status: 'active', author: 'user', evidence: { kind: 'user' } });
    }
    setMemoryDraft('');
    setMemoryTagsDraft('');
  };

  const handleToggleManifestModelConfirm = async (serviceId: string, modelId: string, nextConfirmed: boolean) => {
    const updated = await setServiceModelConfirmedInVault(serviceId, modelId, nextConfirmed);
    if (!updated || !vaultSummary) return;
    const services = vaultSummary.services.map(s => (s.id === serviceId ? updated : s));
    const allModels = services.flatMap(s => s.models);
    setVaultSummary({
      ...vaultSummary,
      services,
      confirmedModelCount: allModels.filter(m => m.confirmed).length,
      unknownPriceModelCount: allModels.filter(m => !m.priceKnown).length,
    });
  };

  const handleExportManifest = (raw: Record<string, unknown>, id: string) => {
    const blob = new Blob([JSON.stringify(raw, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${id}.iris-service.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleChangeApproval = (mode: ApprovalMode) => {
    setApprovalMode(mode);
    writeApprovalMode(mode);
  };

  const filteredProjects = projects.filter(item => {
    const q = projectSearch.trim().toLowerCase();
    return !q || item.title.toLowerCase().includes(q);
  });

  const activeScopeId = memoryScopeTab === 'personal' ? PERSONAL_MEMORY_SCOPE : (project?.id || '');
  const scopedMemories = memoryScopeTab === 'personal' ? personalMemories : projectMemories;
  const pendingMemoriesAll = [
    ...personalMemories.filter(m => m.status === 'pending').map(m => ({ ...m, _scopeId: PERSONAL_MEMORY_SCOPE })),
    ...projectMemories.filter(m => m.status === 'pending').map(m => ({ ...m, _scopeId: project?.id || '' })),
  ];
  const activeScopedMemories = scopedMemories.filter(m => {
    if (m.status === 'pending') return false;
    const q = memorySearch.trim().toLowerCase();
    if (!q) return true;
    return m.text.toLowerCase().includes(q) || (m.tags || []).some(tag => tag.toLowerCase().includes(q));
  });
  const recentForgets = recentMemoryChanges.filter(c => c.action === 'forget').slice(0, 3);

  const livePanelContext = useMemo(() => ({
    project,
    allProjects: projects,
    usageRecords,
    personalMemories,
    projectMemories,
    tasks: ledgerTasks,
    language,
  }), [project, projects, usageRecords, personalMemories, projectMemories, ledgerTasks, language]);

  const navItems: Array<{ id: HarkWorkspaceTab; label: string; icon: typeof Home; badge?: number }> = [
    { id: 'home', label: L('主页', 'Home'), icon: Home },
    { id: 'chat', label: L('对话', 'Chat'), icon: MessageSquare },
    { id: 'projects', label: L('项目', 'Projects'), icon: FolderKanban },
    { id: 'handoff', label: L('实时执行', 'Handoff'), icon: Activity, badge: pendingApprovals || runningCount || undefined },
    { id: 'vault', label: L('记忆与保险库', 'Memory & Vault'), icon: Shield, badge: pendingMemoriesAll.length || undefined },
    { id: 'connections', label: L('外部连接', 'Connections'), icon: Link2 },
  ];

  // Unused import guard for restoreSkill (available for future undo flows)
  void restoreSkill;

  return (
    <div className="hark-workspace" data-testid="hark-agent-workspace" data-sky={atmosphere.mood}>
      <div className="hark-backdrop" aria-hidden="true">
        <div className="hark-backdrop__orb hark-backdrop__orb--primary" />
        <div className="hark-backdrop__orb hark-backdrop__orb--accent" />
      </div>

      {/* Top Spatial Bar */}
      <header className="hark-topbar">
        <div className="hark-brand">
          <div className="hark-status-pill" data-state={statusPillState} data-testid="hark-status-pill">
            <span className="hark-status-dot" aria-hidden="true" />
            <span>{statusPillText}</span>
          </div>
          {project && (
            <span style={{ fontSize: 12, color: 'var(--isl-ink-soft)' }}>
              {project.title} · {project.nodes.length} {L('节点', 'nodes')}
            </span>
          )}
        </div>

        <nav className="hark-nav" role="tablist" aria-label={L('Agent 工作区视图', 'Agent workspace views')}>
          {navItems.map(item => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                data-testid={`hark-tab-${item.id}`}
                aria-selected={active}
                className={`hark-nav__btn${active ? ' is-active' : ''}`}
                onClick={() => setTab(item.id)}
              >
                <Icon size={14} />
                <span>{item.label}</span>
                {item.badge ? <span className="hark-nav__badge">{item.badge}</span> : null}
              </button>
            );
          })}
        </nav>

        <div className="hark-topbar__actions">
          <button type="button" className="hark-ghost-btn" onClick={() => setCanvasView('spatial')}>
            <Layers size={13} />
            {L('回到画布', 'Canvas')}
          </button>
          <button type="button" className="hark-ghost-btn" onClick={onOpenSettings}>
            <KeyRound size={13} />
            {L('AI 服务', 'Services')}
          </button>
        </div>
      </header>

      <main className={`hark-body${tab === 'chat' ? ' hark-body--chat' : ''}`}>
        {tab === 'home' && (
          <div className="hark-container" data-testid="hark-view-home">
            <section className="hark-hero">
              <h1>{atmosphere.greeting}{project ? ` · ${project.title}` : ''}</h1>
              <p>{atmosphere.subtitle}</p>

              <div className="hark-pill-composer" data-testid="hark-hero-composer">
                <div className="hark-pill-composer__row">
                  <textarea
                    rows={1}
                    value={heroPrompt}
                    onChange={e => setHeroPrompt(e.target.value)}
                    onKeyDown={handleHeroKeyDown}
                    aria-label={L('向 Iris Agent 下达指令', 'Instruct Iris Agent')}
                    placeholder={voice.listening
                      ? (voice.interimTranscript || L('正在聆听你的语音指令…', 'Listening…'))
                      : L('说或写下你的创作目标，例如「结合我的个人偏好规划 3 镜头商业短片」…', 'Tell Iris what to plan, inspect, or direct using your creator profile…')}
                  />
                  <button
                    type="button"
                    className={`hark-circle-btn${voice.listening ? ' hark-circle-btn--listening' : ''}`}
                    data-testid="hark-hero-voice-btn"
                    data-tip={voice.supported
                      ? (voice.listening ? L('停止语音输入', 'Stop listening') : L('语音输入指令', 'Voice dictation'))
                      : L('当前浏览器不支持语音输入', 'Voice input unsupported')}
                    aria-label={voice.listening ? L('停止语音输入', 'Stop listening') : L('语音输入', 'Voice input')}
                    onClick={voice.toggle}
                  >
                    {voice.listening ? <MicOff size={15} /> : <Mic size={15} />}
                  </button>
                  <button
                    type="button"
                    className="hark-circle-btn hark-circle-btn--primary"
                    data-testid="hark-hero-send-btn"
                    disabled={!heroPrompt.trim()}
                    aria-label={L('发送并进入对话', 'Send to Agent')}
                    onClick={() => dispatchPromptToChat(heroPrompt)}
                  >
                    <ArrowUp size={16} />
                  </button>
                </div>
                {voice.error && <span style={{ fontSize: 11, color: 'var(--isl-coral-deep)', textAlign: 'left' }}>{voice.error}</span>}
                <div className="hark-composer-chips">
                  {[
                    L('把选中视频拆成镜头关键帧并生成联系表', 'Break down selected video into shots & contact sheet'),
                    L('对选中人像做本地抠图合成并生成三底边缘质检图', 'Run local cutout, office composite & 3-backdrop edge QA'),
                    L('扫描本地杂乱素材，去重并排查损坏或伪装文件', 'Triage messy local assets: dedup & catch fake/corrupt files'),
                    L('新建可逐帧预览的沙箱 HTML 代码动画节点（支持 v1/v2/v3 回滚）', 'Create a sandboxed HTML Code Motion node with frame scrubbing & lossless versions'),
                  ].map(suggestion => (
                    <button key={suggestion} type="button" className="hark-composer-chip" onClick={() => dispatchPromptToChat(suggestion)}>
                      <Sparkles size={11} />
                      <span>{suggestion}</span>
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Hybrid Proactive Agent Loop (Rules + Real LLM Reasoning + Heartbeat) */}
            <section className="hark-glass-shell" aria-label={L('主动智能体循环', 'Proactive Agent Loop')} data-testid="hark-proactive-loop-section">
              <div className="hark-section-head" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
                <div>
                  <h2 className="hark-section-title">
                    <Zap size={14} />
                    {L('主动智能体循环（Proactive Loop）', 'Hybrid Proactive Agent Loop')}
                  </h2>
                  <span style={{ fontSize: 11, color: 'var(--isl-ink-soft)' }}>
                    {proactiveSnapshot?.source === 'llm'
                      ? L(`最近由真实模型（${proactiveSnapshot.model}）综合 ${proactiveSnapshot.signals.length} 条信号深度推理`, `Reasoned by ${proactiveSnapshot.model} across ${proactiveSnapshot.signals.length} live signals`)
                      : L(`当前为低成本规则扫描（${proactiveSnapshot?.signals.length || 0} 条信号）；点击右侧按钮可由 BYOK 模型跨项目深度推理`, `Low-cost rule scan (${proactiveSnapshot?.signals.length || 0} signals); click right for real LLM reasoning`)}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="hark-ghost-btn"
                    data-testid="hark-heartbeat-toggle"
                    onClick={() => void handleToggleHeartbeat({ enabled: !heartbeat.enabled })}
                  >
                    {heartbeat.enabled ? <Pause size={12} /> : <Play size={12} />}
                    {heartbeat.enabled ? L(`暂停心跳 (${heartbeat.intervalSec}s)`, `Pause (${heartbeat.intervalSec}s)`) : L('开启后台心跳', 'Enable Heartbeat')}
                  </button>
                  <button
                    type="button"
                    className="hark-ghost-btn"
                    data-testid="hark-run-llm-proactive"
                    disabled={proactiveBusy}
                    onClick={() => void executeProactiveScan(true)}
                  >
                    <Cpu size={12} />
                    {proactiveBusy ? L('模型推理中…', 'Reasoning…') : L('模型深度推理', 'Run LLM Reasoning')}
                  </button>
                </div>
              </div>

              {proactiveSnapshot?.llmError && (
                <p style={{ margin: '0 0 10px', fontSize: 11, color: 'var(--isl-ink-soft)' }}>
                  {L(`模型推理未就绪，已自动保持规则结果：${proactiveSnapshot.llmError}`, `LLM unavailable, showing rule signals: ${proactiveSnapshot.llmError}`)}
                </p>
              )}

              <div className="hark-action-grid">
                {(proactiveSnapshot?.insights || []).length > 0 ? proactiveSnapshot!.insights.map(insight => (
                  <article key={insight.id} className="hark-action-card" data-tone={insight.source === 'llm' ? 'violet' : 'mint'} data-testid={`hark-insight-${insight.id}`}>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span className="hark-action-card__badge">{insight.badge}</span>
                      <span className="hark-action-card__badge" style={{ opacity: 0.78 }}>
                        {insight.source === 'llm' ? `AI · ${insight.model || 'LLM'}` : L('规则信号', 'Rule')}
                      </span>
                    </div>
                    <strong>{insight.title}</strong>
                    <p>{insight.rationale}</p>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button type="button" className="hark-action-card__cta" onClick={() => handleInsightAction(insight)}>
                        <span>{insight.actionLabel}</span>
                        <ArrowRight size={12} />
                      </button>
                      {insight.proposedMemory && (
                        <button type="button" className="hark-ghost-btn" onClick={() => void handleAdoptProposedMemory(insight)}>
                          <Brain size={11} />
                          {L('送入待确认记忆', 'Propose Memory')}
                        </button>
                      )}
                    </div>
                  </article>
                )) : (
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--isl-ink-soft)' }}>
                    {L('当前画布与任务状态全部健康，暂无高优待办。', 'All canvas anchors, shots, and tasks look healthy right now.')}
                  </p>
                )}
              </div>
            </section>

            {/* Real Generative Data-Bound Business Panels */}
            <section className="hark-glass-shell" aria-label={L('动态数据面板', 'Generative Business Panels')}>
              <div className="hark-section-head" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
                <div>
                  <h2 className="hark-section-title"><Layers size={14} />{L('动态业务面板（Generative Panels · 绑定真实数据）', 'Generative Data-Bound Panels')}</h2>
                  <span style={{ fontSize: 11, color: 'var(--isl-ink-soft)' }}>
                    {L('支持模型费用/成功率/出片速度/采用率统计、分镜进度、草稿队列与清单，自动随画布与用量实时刷新', 'Compiles live business dashboards bound to real usage ledger, canvas nodes, storyboard, and memory stores')}
                  </span>
                </div>
                <form
                  className="hark-panel-creator"
                  onSubmit={e => { e.preventDefault(); void handleCompileGenerativePanel(); }}
                  style={{ minWidth: 300, flex: '1 1 440px' }}
                >
                  <input
                    value={panelDraft}
                    onChange={e => setPanelDraft(e.target.value)}
                    placeholder={L('描述想要的实时面板，如「统计视频模型生成成本、成功率、出片速度和采用率」…', 'Describe a live dashboard, e.g. "Track video model cost, success rate, speed & adoption"…')}
                    aria-label={L('生成动态业务面板', 'Generate live business panel')}
                  />
                  <button type="submit" className="hark-ghost-btn" data-testid="hark-add-panel-btn" disabled={panelCompiling || !panelDraft.trim()}>
                    <Plus size={13} />{panelCompiling ? L('编译中…', 'Building…') : L('AI 生成面板', 'Build Panel')}
                  </button>
                </form>
              </div>

              <div className="hark-composer-chips" style={{ marginBottom: 12 }}>
                {[
                  L('统计不同视频模型的生成成本、成功率、出片速度和采用率', 'Live table of video model cost, success rate, speed & adoption'),
                  L('追踪当前项目角色锚点与分镜出片进度', 'Track production bible anchors & shot readiness'),
                  L('列出所有 480p 草稿视频待升级队列', 'List 480p draft videos ready for HD upgrade'),
                ].map(preset => (
                  <button key={preset} type="button" className="hark-composer-chip" disabled={panelCompiling} onClick={() => void handleCompileGenerativePanel(preset)}>
                    <Sparkles size={11} />{preset}
                  </button>
                ))}
              </div>

              {panelNotice && <p style={{ margin: '0 0 10px', fontSize: 11, color: 'var(--isl-ink-soft)' }}>{panelNotice}</p>}

              <div className="hark-panels-grid">
                {/* System Live Panel: Canvas Pulse */}
                <div className="hark-widget" data-testid="hark-panel-canvas-pulse">
                  <div className="hark-widget__head">
                    <span className="hark-widget__title"><Layers size={14} />{L('画布制作脉搏', 'Canvas Production Pulse')}</span>
                    <button type="button" className="hark-ghost-btn" style={{ height: 24, padding: '0 9px', fontSize: 11 }} onClick={() => setCanvasView('spatial')}>{L('打开画布', 'Open')}</button>
                  </div>
                  <div className="hark-kpi-row">
                    <div className="hark-kpi"><strong>{project?.nodes.length || 0}</strong><span>{L('总节点', 'Nodes')}</span></div>
                    <div className="hark-kpi"><strong>{bible.totals.approvedAnchors}/{bible.anchors.length}</strong><span>{L('已批准锚点', 'Anchors')}</span></div>
                    <div className="hark-kpi"><strong>{bible.totals.shotCount}</strong><span>{L('分镜镜头', 'Shots')}</span></div>
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--isl-ink-soft)' }}>
                    {bible.issues.length > 0
                      ? L(`一致性提醒：${bible.issues[0]}`, `Continuity alert: ${bible.issues[0]}`)
                      : L('当前画布锚点与分镜状态健康。', 'Canvas anchors and storyboard continuity look healthy.')}
                  </span>
                </div>

                {/* System Live Panel: Vault & Service Manifests Status */}
                <div className="hark-widget" data-testid="hark-panel-vault-status">
                  <div className="hark-widget__head">
                    <span className="hark-widget__title"><Shield size={14} />{L('Vault 与模型声明状态', 'iris.vault/1 & Service Status')}</span>
                    <button type="button" className="hark-ghost-btn" style={{ height: 24, padding: '0 9px', fontSize: 11 }} onClick={() => setTab('vault')}>{L('管理', 'Manage')}</button>
                  </div>
                  <div className="hark-kpi-row">
                    <div className="hark-kpi"><strong>{vaultSummary?.serviceCount ?? userApiKeys.length}</strong><span>{L('服务清单', 'Manifests')}</span></div>
                    <div className="hark-kpi"><strong>{personalMemories.filter(m => m.status !== 'pending').length}</strong><span>{L('个人记忆', 'Personal Mem')}</span></div>
                    <div className="hark-kpi"><strong>{pendingMemoriesAll.length}</strong><span>{L('待确认记忆', 'Pending Mem')}</span></div>
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--isl-ink-soft)' }}>
                    {vaultSummary
                      ? L(`已接入 ${vaultSummary.schema}（${vaultSummary.vaultId}），${vaultSummary.confirmedModelCount}/${vaultSummary.modelCount} 模型已确认`, `Wired ${vaultSummary.schema} (${vaultSummary.vaultId}), ${vaultSummary.confirmedModelCount}/${vaultSummary.modelCount} models confirmed`)
                      : L('费用扣款与删除硬闸始终开启；凭据与记忆仅存本机。', 'Spend & delete hard gates are always active; keys stay local.')}
                  </span>
                </div>

                {/* Live Data-Bound Generative Panels */}
                {panels.map(spec => (
                  <GenerativePanelCard
                    key={spec.id}
                    spec={spec}
                    context={livePanelContext}
                    onToggleChecklistItem={(panelId, itemId) => { void handleToggleChecklistItem(panelId, itemId); }}
                    onRunPrompt={dispatchPromptToChat}
                    onRemove={id => { void handleRemovePanel(id); }}
                  />
                ))}
              </div>
            </section>
          </div>
        )}

        {tab === 'chat' && (
          <div className="hark-glass-shell hark-chat-shell" data-testid="hark-view-chat">
            {project ? (
              <IrisAgentPanel
                project={project}
                onActivityChange={() => undefined}
                onOpenSettings={onOpenSettings}
                assetLibrary={assetLibrary}
                userApiKeys={userApiKeys}
                onAddApiKey={onAddApiKey}
                onUpdateApiKey={onUpdateApiKey}
                onFocusNode={onFocusNode}
                pendingPrompt={pendingChatPrompt}
                onConsumedPendingPrompt={() => setPendingChatPrompt(null)}
                composerPlaceholder={L('与 Iris Agent 协作：支持视频拆镜、本地抠图合成、零漂移局部修复、素材体检与沙箱代码动画…', 'Collaborate with Iris Agent: shot breakdown, local cutout QA, zero-drift repair, asset triage & sandboxed Code Motion…')}
              />
            ) : (
              <AgentDrawerEmptyState language={language} onCreateProject={() => onCreateProject(L('未命名工作流', 'Untitled workflow'))} />
            )}
          </div>
        )}

        {tab === 'projects' && (
          <div className="hark-container" data-testid="hark-view-projects">
            <section className="hark-glass-shell">
              <div className="hark-section-head" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
                <h2 className="hark-section-title"><FolderKanban size={15} />{L(`项目空间 (${projects.length})`, `Projects (${projects.length})`)}</h2>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div className="iris-search" style={{ flexBasis: 200 }}>
                    <Search size={13} />
                    <input value={projectSearch} onChange={e => setProjectSearch(e.target.value)} placeholder={L('搜索项目…', 'Search projects…')} />
                  </div>
                  <button type="button" className="hark-ghost-btn" onClick={() => onCreateProject(L('未命名工作流', 'Untitled workflow'))}>
                    <Plus size={13} />{L('新建空白项目', 'New Blank Project')}
                  </button>
                </div>
              </div>

              <div className="hark-project-grid">
                {filteredProjects.map(item => {
                  const isCurrent = item.id === activeProjectId;
                  const itemBible = buildProductionBible(item);
                  return (
                    <article key={item.id} className={`hark-project-card${isCurrent ? ' is-active' : ''}`} data-testid={`hark-project-card-${item.id}`}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <strong style={{ fontSize: 13 }}>{item.title}</strong>
                        {isCurrent && <span className="hark-action-card__badge">{L('当前', 'Active')}</span>}
                      </div>
                      <span style={{ fontSize: 11, color: 'var(--isl-ink-soft)' }}>
                        {item.nodes.length} {L('节点', 'nodes')} · {item.connections.length} {L('连线', 'wires')} · {itemBible.anchors.length} {L('锚点', 'anchors')} · {itemBible.totals.shotCount} {L('分镜', 'shots')}
                      </span>
                      <span style={{ fontSize: 10.5, color: 'var(--isl-ink-ghost)' }}>
                        {new Date(item.updatedAt).toLocaleString(en ? 'en-US' : 'zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                        <button type="button" className="hark-ghost-btn" onClick={() => { setActiveProject(item.id); setCanvasView('spatial'); }}>
                          {L('在画布打开', 'Canvas')}
                        </button>
                        <button type="button" className="hark-ghost-btn" onClick={() => { setActiveProject(item.id); setTab('chat'); }}>
                          {L('进入对话', 'Chat')}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>

            <section className="hark-glass-shell">
              <div className="hark-section-head" style={{ marginBottom: 12 }}>
                <h2 className="hark-section-title"><Sparkles size={14} />{L('从 Tapflow 蓝图一键创建项目', 'Start a Project from a Tapflow Blueprint')}</h2>
              </div>
              <div className="hark-action-grid">
                {WORKFLOW_TEMPLATES.slice(0, 6).map(tpl => (
                  <article key={tpl.id} className="hark-action-card">
                    <span className="hark-action-card__badge">{tpl.category || L('模板', 'Blueprint')}</span>
                    <strong>{en ? tpl.title.eng : tpl.title.zho}</strong>
                    <p>{en ? tpl.description.eng : tpl.description.zho}</p>
                    <button
                      type="button"
                      className="hark-action-card__cta"
                      onClick={() => {
                        const seed = buildWorkflowTemplate(tpl.id, '', language);
                        onCreateProject(en ? tpl.title.eng : tpl.title.zho, { nodes: seed.nodes, connections: seed.connections });
                        setCanvasView('spatial');
                      }}
                    >
                      <Plus size={12} />{L('以此蓝图新建', 'Use Blueprint')}
                    </button>
                  </article>
                ))}
              </div>
            </section>
          </div>
        )}

        {tab === 'handoff' && (
          <div className="hark-container" data-testid="hark-view-handoff">
            <section className="hark-glass-shell">
              <div className="hark-section-head" style={{ marginBottom: 12 }}>
                <h2 className="hark-section-title"><Activity size={15} />{L('实时执行与交接监控（Live Handoff）', 'Live Execution & Approval Handoff')}</h2>
                <span style={{ fontSize: 11, color: 'var(--isl-ink-soft)' }}>
                  {L('实时查看每一步工具调用，并在敏感操作前人工把关', 'Watch every tool step transparently and approve high-stakes actions')}
                </span>
              </div>

              {liveEntries.length === 0 ? (
                <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--isl-ink-soft)' }}>
                  {L('当前没有正在运行的画布会话。你可以从「主页」或「对话」发起任务，或在画布上双击空白处「问 Agent」。', 'No active canvas sessions right now. Start a run from Home, Chat, or double-click the canvas.')}
                </p>
              ) : (
                <div className="hark-handoff-list">
                  {liveEntries.map(([cardNodeId, entry]) => (
                    <div key={cardNodeId} className="hark-handoff-row" data-testid={`hark-handoff-session-${cardNodeId}`}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <strong style={{ fontSize: 12.5 }}>{entry.prompt || cardNodeId}</strong>
                          <span className="hark-action-card__badge">{entry.phase}</span>
                        </div>
                        {entry.trace?.steps.length ? (
                          <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {entry.trace.steps.slice(-5).map(step => (
                              <span key={step.id} className="hark-composer-chip" style={{ cursor: 'default' }}>
                                {step.status === 'success' ? <CheckCircle2 size={11} /> : <Activity size={11} />}
                                {step.label}{step.target ? ` · ${step.target}` : ''}
                              </span>
                            ))}
                          </div>
                        ) : null}
                        {entry.approval && (
                          <div style={{ marginTop: 8, padding: '8px 10px', borderRadius: 10, background: 'color-mix(in srgb, var(--isl-coral) 14%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              <ShieldAlert size={14} />
                              <strong>{entry.approval.title}</strong>
                              {entry.approval.cost ? ` · ${entry.approval.cost}` : ''}
                            </span>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button type="button" className="hark-ghost-btn" onClick={() => decideCanvasAgentApproval({ cardNodeId, approvalId: entry.approval!.id, approved: false })}>{L('拒绝', 'Deny')}</button>
                              <button type="button" className="hark-action-card__cta" onClick={() => decideCanvasAgentApproval({ cardNodeId, approvalId: entry.approval!.id, approved: true })}>{L('批准继续', 'Approve')}</button>
                            </div>
                          </div>
                        )}
                      </div>
                      {(entry.phase === 'running' || entry.phase === 'queued') && (
                        <button type="button" className="hark-ghost-btn" onClick={() => stopCanvasAgentRun(cardNodeId)}>
                          <Square size={11} />{L('停止', 'Stop')}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Skill Distillation & Self-Improvement Loop */}
            <section className="hark-glass-shell" data-testid="hark-skill-distillation-section">
              <div className="hark-section-head" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
                <div>
                  <h2 className="hark-section-title"><Sparkles size={15} />{L('轨迹沉淀与 Skill 提炼（Self-Improvement Loop）', 'Execution Trace -> Skill & Memory Distillation')}</h2>
                  <span style={{ fontSize: 11, color: 'var(--isl-ink-soft)' }}>
                    {L('从当前项目的真实节点拓扑、机位参数与执行回执中提炼可复用 Skill（存入我的技能库，可回滚）与待确认记忆', 'Distill validated node graphs, camera setups, and receipts into reusable Skills & pending memories')}
                  </span>
                </div>
                <button
                  type="button"
                  className="hark-action-card__cta"
                  data-testid="hark-distill-btn"
                  disabled={!project || distillBusy}
                  onClick={() => void handleRunDistillation()}
                >
                  <RefreshCw size={12} />
                  {distillBusy ? L('提炼中…', 'Distilling…') : L('从当前轨迹提炼 Skill 与记忆', 'Distill Skill & Memories')}
                </button>
              </div>

              {distillNotice && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10, fontSize: 11.5, color: 'var(--isl-ink-soft)' }}>
                  <span>{distillNotice}</span>
                  {savedSkillUndo && (
                    <button type="button" className="hark-ghost-btn" onClick={() => void handleUndoDistilledSkill()}>
                      <RotateCcw size={11} />{L('撤销保存 Skill', 'Undo Save')}
                    </button>
                  )}
                </div>
              )}

              {distillation && (
                <div className="hark-handoff-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <div>
                      <strong style={{ fontSize: 13 }}>{distillation.skill.name}</strong>
                      <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--isl-ink-soft)' }}>{distillation.skill.description}</p>
                    </div>
                    <span className="hark-action-card__badge">
                      {distillation.distilledBy === 'llm' ? `LLM · ${distillation.model}` : L('结构提炼', 'Recipe')}
                    </span>
                  </div>
                  <pre style={{ margin: 0, padding: 10, borderRadius: 10, background: 'var(--hark-pill-track)', fontSize: 11, whiteSpace: 'pre-wrap' }}>
                    {distillation.skill.prompt}
                  </pre>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="hark-action-card__cta" data-testid="hark-save-distilled-skill" onClick={() => void handleSaveDistilledSkill()}>
                      <Check size={12} />{L('保存到我的 Skill 库', 'Save to My Skills')}
                    </button>
                    {distillation.memories.length > 0 && (
                      <button type="button" className="hark-ghost-btn" data-testid="hark-push-distilled-memories" onClick={() => void handlePushDistilledMemories()}>
                        <Brain size={12} />{L(`送入 ${distillation.memories.length} 条待确认记忆`, `Send ${distillation.memories.length} to Pending Review`)}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>

            <section className="hark-glass-shell">
              <div className="hark-section-head" style={{ marginBottom: 10 }}>
                <h2 className="hark-section-title"><CheckCircle2 size={14} />{L(`后台任务台账 (${ledgerTasks.length}) 与执行回执 (${projectReceipts.length})`, `Background Tasks (${ledgerTasks.length}) & Receipts (${projectReceipts.length})`)}</h2>
              </div>
              {ledgerTasks.length === 0 && projectReceipts.length === 0 ? (
                <p style={{ margin: 0, fontSize: 12, color: 'var(--isl-ink-soft)' }}>
                  {L('暂无历史任务或回执记录。每次生成、导出与 Agent 决策都会自动留下可追溯台账。', 'No recorded tasks or receipts yet. Generations, exports, and agent decisions log here automatically.')}
                </p>
              ) : (
                <div className="hark-handoff-list">
                  {ledgerTasks.slice(0, 10).map((task, idx) => (
                    <div key={String(task.taskId || idx)} className="hark-handoff-row">
                      <div>
                        <strong style={{ fontSize: 12 }}>{String(task.command || task.taskId || 'Task')}</strong>
                        <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--isl-ink-soft)' }}>
                          {L('状态', 'Status')}: {String(task.status || 'unknown')}
                        </p>
                      </div>
                      <span className="hark-action-card__badge">{String(task.status || 'done')}</span>
                    </div>
                  ))}
                  {projectReceipts.slice(-8).reverse().map(receipt => (
                    <div key={receipt.id} className="hark-handoff-row">
                      <div>
                        <strong style={{ fontSize: 12 }}>{receipt.title}</strong>
                        {receipt.summary && <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--isl-ink-soft)' }}>{receipt.summary}</p>}
                      </div>
                      <span style={{ fontSize: 10.5, color: 'var(--isl-ink-ghost)' }}>{receipt.kind}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'vault' && (
          <div className="hark-container" data-testid="hark-view-vault">
            <div className="hark-vault-grid">
              {/* Hierarchical Personal + Project Memory Governance */}
              <section className="hark-glass-shell">
                <div className="hark-section-head" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
                  <h2 className="hark-section-title"><Brain size={15} />{L('分层长期记忆与治理', 'Hierarchical Memory Governance')}</h2>
                  <div style={{ display: 'inline-flex', gap: 4 }}>
                    <button
                      type="button"
                      className={`hark-ghost-btn${memoryScopeTab === 'personal' ? ' is-active' : ''}`}
                      data-testid="hark-memory-scope-personal"
                      style={memoryScopeTab === 'personal' ? { background: 'var(--hark-pill-active)', color: 'var(--hark-pill-ink)' } : undefined}
                      onClick={() => setMemoryScopeTab('personal')}
                    >
                      {L(`个人跨项目 (${personalMemories.filter(m => m.status !== 'pending').length})`, `Personal (${personalMemories.filter(m => m.status !== 'pending').length})`)}
                    </button>
                    <button
                      type="button"
                      className={`hark-ghost-btn${memoryScopeTab === 'project' ? ' is-active' : ''}`}
                      data-testid="hark-memory-scope-project"
                      style={memoryScopeTab === 'project' ? { background: 'var(--hark-pill-active)', color: 'var(--hark-pill-ink)' } : undefined}
                      onClick={() => setMemoryScopeTab('project')}
                    >
                      {L(`当前项目 (${projectMemories.filter(m => m.status !== 'pending').length})`, `Project (${projectMemories.filter(m => m.status !== 'pending').length})`)}
                    </button>
                  </div>
                </div>

                {/* Pending Memories Queue */}
                {pendingMemoriesAll.length > 0 && (
                  <div style={{ marginBottom: 12, padding: 10, borderRadius: 14, background: 'color-mix(in srgb, var(--isl-sun) 14%, transparent)' }} data-testid="hark-pending-memories">
                    <strong style={{ fontSize: 11.5, display: 'block', marginBottom: 6 }}>
                      {L(`待确认候选记忆 (${pendingMemoriesAll.length}) — 确认前不会注入 Agent 上下文`, `Pending Candidate Memories (${pendingMemoriesAll.length}) — Not injected until confirmed`)}
                    </strong>
                    <div className="hark-memory-list">
                      {pendingMemoriesAll.map(entry => (
                        <div key={entry.id} className="hark-memory-row" data-testid={`hark-pending-memory-${entry.id}`}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <p style={{ margin: 0, fontSize: 12 }}>{entry.text}</p>
                            <span style={{ fontSize: 10, color: 'var(--isl-ink-soft)' }}>
                              {entry.scope === 'personal' ? L('个人跨项目', 'Personal') : L('当前项目', 'Project')}
                              {entry.evidence?.note ? ` · ${entry.evidence.note}` : ''}
                            </span>
                          </div>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button type="button" className="hark-action-card__cta" style={{ height: 24, padding: '0 8px', fontSize: 11 }} data-testid={`hark-confirm-memory-${entry.id}`} onClick={() => void confirmMemory(entry._scopeId, entry.id)}>
                              <Check size={11} />{L('生效', 'Confirm')}
                            </button>
                            <button type="button" className="hark-circle-btn" style={{ width: 24, height: 24 }} aria-label={L('忽略', 'Dismiss')} onClick={() => void removeMemory(entry._scopeId, entry.id)}>
                              <Trash2 size={11} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Reversible Forget Bar */}
                {recentForgets.length > 0 && (
                  <div style={{ marginBottom: 10, padding: '8px 10px', borderRadius: 12, background: 'var(--hark-pill-track)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }} data-testid="hark-undo-forget-bar">
                    <span style={{ fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {L(`已忘记：「${recentForgets[0].entry.text}」`, `Forgot: "${recentForgets[0].entry.text}"`)}
                    </span>
                    <button type="button" className="hark-ghost-btn" style={{ height: 24, padding: '0 9px', fontSize: 11 }} data-testid="hark-undo-forget-btn" onClick={() => void undoForgetMemory(recentForgets[0].id)}>
                      <RotateCcw size={11} />{L('撤销忘记', 'Undo')}
                    </button>
                  </div>
                )}

                <form
                  onSubmit={e => { e.preventDefault(); void handleAddMemory(); }}
                  style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}
                >
                  <div className="hark-panel-creator">
                    <input
                      value={memoryDraft}
                      disabled={memoryScopeTab === 'project' && !project}
                      onChange={e => setMemoryDraft(e.target.value)}
                      placeholder={memoryScopeTab === 'personal'
                        ? L('添加跨项目个人偏好（如：默认 480p 草稿预演、偏爱 ARRI ALEXA 35 冷色调）…', 'Add cross-project creator preference…')
                        : L('添加当前项目事实（如：主角固定穿黑色风衣）…', 'Add current project fact…')}
                    />
                    <button type="submit" className="hark-ghost-btn" data-testid="hark-add-memory-btn" disabled={(memoryScopeTab === 'project' && !project) || !memoryDraft.trim()}>
                      <Plus size={13} />{L('记住', 'Save')}
                    </button>
                  </div>
                  <div className="hark-panel-creator">
                    <input value={memoryTagsDraft} onChange={e => setMemoryTagsDraft(e.target.value)} placeholder={L('标签（逗号分隔）', 'Tags (comma-separated)')} />
                    <input value={memorySearch} onChange={e => setMemorySearch(e.target.value)} placeholder={L('筛选记忆…', 'Filter memories…')} />
                  </div>
                </form>

                <p style={{ margin: '0 0 10px', fontSize: 11, color: 'var(--isl-ink-soft)', lineHeight: 1.5 }} data-testid="hark-context-priority-hint">
                  {L(
                    '上下文优先级：1 安全边界 > 2 当前任务 > 3 当前项目规范 > 4 个人手写规范（Agent 只读，禁止篡改）> 5 Agent 学习偏好（待确认/可删改）> 6 默认策略。',
                    'Precedence: 1 Security > 2 Current Task > 3 Project Norms > 4 User Personal Norms (read-only to Agent) > 5 Agent-Learned Preferences > 6 Default Skills.',
                  )}
                </p>

                <div className="hark-memory-list">
                  {activeScopedMemories.length ? activeScopedMemories.map(entry => {
                    const author = resolveMemoryAuthor(entry);
                    return (
                    <div key={entry.id} className="hark-memory-row" data-testid={`hark-memory-${entry.id}`} data-memory-author={author}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p style={{ margin: 0, fontSize: 12, lineHeight: 1.45 }}>{entry.text}</p>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                          <span className="hark-action-card__badge" style={author === 'user' ? { color: 'var(--isl-mint-deep)' } : undefined}>
                            {author === 'user' ? L('手写规范 · Agent 只读', 'User Norm · Protected') : L('Agent 学习 · 可改删', 'Agent-Learned')}
                          </span>
                          {(entry.tags || []).map(tag => <span key={tag} className="hark-action-card__badge">{tag}</span>)}
                        </div>
                      </div>
                      {activeScopeId && (
                        <button type="button" className="hark-circle-btn" style={{ width: 26, height: 26 }} aria-label={L('忘记记忆', 'Forget memory')} onClick={() => void removeMemory(activeScopeId, entry.id)}>
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                    );
                  }) : (
                    <p style={{ margin: 0, fontSize: 12, color: 'var(--isl-ink-soft)' }}>
                      {memoryScopeTab === 'personal'
                        ? L('还没有跨项目个人记忆。添加后，新建的任何画布都会自动继承你的创作习惯。', 'No personal cross-project memories yet. New projects inherit these automatically.')
                        : L('当前项目还没有记忆条目。', 'No memories saved for this project yet.')}
                    </p>
                  )}
                </div>
              </section>

              {/* Real iris.vault/1 + iris.service/1 Manifests & Approval Policy */}
              <section className="hark-glass-shell" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div>
                  <div className="hark-section-head" style={{ marginBottom: 8 }}>
                    <h2 className="hark-section-title"><Shield size={15} />{L('iris.vault/1 保险库与 iris.service/1 服务声明', 'iris.vault/1 & iris.service/1 Manifests')}</h2>
                    <button type="button" className="hark-ghost-btn" onClick={onOpenSettings}>{L('管理 AI 服务', 'Configure')}</button>
                  </div>
                  <p style={{ margin: '0 0 10px', fontSize: 11.5, color: 'var(--isl-ink-soft)' }}>
                    {vaultSummary
                      ? L(`Vault 布局：${vaultSummary.schema}（${vaultSummary.vaultId}）· 路径 config/services/*.json 均通过秘密扫描，密钥仅通过 secretRef 引用，绝不写入清单。`, `Vault ${vaultSummary.schema} (${vaultSummary.vaultId}) · All config/services/*.json pass secret scan; raw keys stay isolated behind secretRef.`)
                      : L('所有 API Key 经本地加密存储，只显示脱敏就绪状态，绝不进入提示词、日志或清单。', 'All API keys stay encrypted locally and never enter prompts, logs, or manifests.')}
                  </p>

                  {/* Real migrated iris.service/1 declarations */}
                  {vaultSummary && vaultSummary.services.length > 0 ? (
                    <div className="hark-memory-list" data-testid="hark-service-manifests">
                      {vaultSummary.services.map(service => (
                        <div key={service.id} className="hark-memory-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                            <div>
                              <strong style={{ fontSize: 12 }}>{service.name}</strong>
                              <span style={{ marginLeft: 6, fontSize: 10.5, color: 'var(--isl-ink-soft)' }}>
                                {service.protocol}{service.secretRef ? ` · secretRef: ${service.secretRef}` : ''}
                              </span>
                            </div>
                            <button type="button" className="hark-ghost-btn" style={{ height: 22, padding: '0 8px', fontSize: 10.5 }} onClick={() => handleExportManifest(service.raw, service.id)}>
                              <Download size={10} />{L('导出无密清单', 'Export JSON')}
                            </button>
                          </div>
                          {service.models.length > 0 ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              {service.models.slice(0, 6).map(model => (
                                <div key={model.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontSize: 11, padding: '4px 6px', borderRadius: 8, background: 'var(--hark-pill-track)' }}>
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    <strong>{model.label}</strong> ({model.nodeType})
                                    {!model.priceKnown && <span style={{ marginLeft: 5, color: 'var(--isl-coral-deep)' }}>· {L('价格未知(必审批)', 'Price unknown (approval req)')}</span>}
                                  </span>
                                  <button
                                    type="button"
                                    className="hark-ghost-btn"
                                    style={{ height: 22, padding: '0 8px', fontSize: 10.5 }}
                                    onClick={() => void handleToggleManifestModelConfirm(service.id, model.id, !model.confirmed)}
                                  >
                                    {model.confirmed ? L('已确认', 'Confirmed') : L('点击确认', 'Confirm')}
                                  </button>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <span style={{ fontSize: 11, color: 'var(--isl-ink-soft)' }}>
                              {L('文本/路由服务已就绪（尚未声明媒体生成模型）', 'Service active (no media generation models declared yet)')}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="hark-memory-list">
                      {userApiKeys.length ? userApiKeys.map(item => (
                        <div key={item.id} className="hark-memory-row">
                          <div>
                            <strong style={{ fontSize: 12 }}>{item.name || item.provider}</strong>
                            <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--isl-ink-soft)' }}>
                              {item.provider} · {item.key ? '••••••••' : L('无 Key / 自定义网关', 'No key / custom endpoint')}
                            </p>
                          </div>
                          <span className="hark-action-card__badge">{item.capabilities?.join(' / ') || 'BYOK'}</span>
                        </div>
                      )) : (
                        <p style={{ margin: 0, fontSize: 12, color: 'var(--isl-ink-soft)' }}>
                          {L('尚未添加 BYOK 模型服务。点击右上角「管理 AI 服务」添加。', 'No BYOK services configured yet. Click Configure to add one.')}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="hark-section-title" style={{ marginBottom: 8 }}><ShieldAlert size={14} />{L('人在环路 · 审批策略', 'Human-in-the-Loop Policy')}</h3>
                  <div className="hark-memory-list">
                    {APPROVAL_OPTIONS.map(opt => {
                      const active = approvalMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          className="hark-memory-row"
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            border: active ? '1.5px solid var(--isl-mint)' : '1px solid transparent',
                            cursor: 'pointer',
                            color: 'var(--isl-ink)',
                          }}
                          onClick={() => handleChangeApproval(opt.id)}
                        >
                          <div>
                            <strong style={{ fontSize: 12 }}>{en ? opt.en : opt.zho}</strong>
                            <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--isl-ink-soft)' }}>{en ? opt.descEn : opt.descZho}</p>
                          </div>
                          {active && <Check size={15} style={{ color: 'var(--isl-mint-deep)' }} />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            </div>
          </div>
        )}

        {tab === 'connections' && (
          <div className="hark-container" data-testid="hark-view-connections">
            <AgentConnectionsPage project={project} language={language} />
          </div>
        )}
      </main>
    </div>
  );
}
