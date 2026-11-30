// Hybrid Proactive Agent Loop for Iris Hark+:
//   Layer 1 (Low-cost deterministic event discovery): scans real live canvas, production bible,
//           usage failure/cost spikes, pending memories, and cross-project personal preferences.
//   Layer 2 (Real BYOK LLM Proactive Reasoning): synthesizes cross-project goals, personal memory,
//           and multi-signal patterns into reasoned, prioritized recommendations + optional pending
//           memory proposals (explicitly labeled `source: 'llm' | 'rules'`).
//   Layer 3 (Event + Periodic Heartbeat Scheduler): deduped background check loop with pause/resume/cancel
//           and persisted runtime state so refresh recovers proactive inbox cleanly.

import localforage from 'localforage';
import { callAgentLlmJson } from './agentLlmClient';
import { buildProductionBible } from '../components/workflow/productionBible';
import { planWorkflowStaleRerun } from '../components/workflow/runState';
import type { WorkflowProject } from '../components/workflow/types';
import type { UsageRecord } from '../utils/usageMonitor';
import type { AgentMemoryEntry } from './agentProjectMemory';
import type { UserApiKey } from '../types';

export interface ProactiveSignal {
  id: string;
  category: 'approval' | 'anchor' | 'stale' | 'draft' | 'shot_gap' | 'model_failure' | 'memory_pending' | 'cross_project';
  severity: 'high' | 'medium' | 'low';
  summary: string;
  nodeId?: string;
}

export interface ProactiveInsight {
  id: string;
  priority: number;
  badge: string;
  title: string;
  rationale: string;
  actionLabel: string;
  actionKind: 'chat-prompt' | 'open-canvas' | 'open-handoff' | 'open-vault' | 'open-settings';
  prompt?: string;
  nodeId?: string;
  /** Optional candidate personal/project memory inferred by LLM reasoning (always enters pending review). */
  proposedMemory?: { text: string; scope: 'personal' | 'project'; tags: string[] };
  source: 'llm' | 'rules';
  model?: string;
  createdAt: string;
}

export interface ProactiveLoopSnapshot {
  fingerprint: string;
  lastRunAt: string;
  source: 'llm' | 'rules';
  model?: string;
  signals: ProactiveSignal[];
  insights: ProactiveInsight[];
  llmError?: string;
}

export interface ProactiveScanInput {
  project: WorkflowProject | null;
  allProjects: readonly WorkflowProject[];
  usageRecords: readonly UsageRecord[];
  personalMemories: readonly AgentMemoryEntry[];
  projectMemories: readonly AgentMemoryEntry[];
  userApiKeys: readonly UserApiKey[];
  pendingApprovals?: number;
  language?: 'en' | 'zho';
}

/**
 * Stage 1: Low-cost deterministic signal discovery across projects, usage history, and memory.
 */
export function collectProactiveSignals(input: ProactiveScanInput): ProactiveSignal[] {
  const signals: ProactiveSignal[] = [];

  if ((input.pendingApprovals || 0) > 0) {
    signals.push({
      id: `approval:${input.pendingApprovals}`,
      category: 'approval',
      severity: 'high',
      summary: `${input.pendingApprovals} pending agent approval(s) paused awaiting user decision`,
    });
  }

  const pendingMemories = [
    ...input.personalMemories.filter(m => m.status === 'pending'),
    ...input.projectMemories.filter(m => m.status === 'pending'),
  ];
  if (pendingMemories.length > 0) {
    signals.push({
      id: `mem_pending:${pendingMemories.length}`,
      category: 'memory_pending',
      severity: 'medium',
      summary: `${pendingMemories.length} candidate memory item(s) waiting for user confirmation`,
    });
  }

  // Analyze recent usage failures across models (last 20 records)
  const recentUsage = input.usageRecords.slice(-20);
  const recentFailures = recentUsage.filter(r => r.status === 'failed');
  if (recentFailures.length >= 2) {
    const failedModels = [...new Set(recentFailures.map(r => r.model))].slice(0, 3);
    signals.push({
      id: `model_fail:${failedModels.join(',')}:${recentFailures.length}`,
      category: 'model_failure',
      severity: 'high',
      summary: `${recentFailures.length} recent generation failures on models: ${failedModels.join(', ')}`,
    });
  }

  if (input.project) {
    const bible = buildProductionBible(input.project);
    const unapproved = bible.anchors.filter(a => !a.approved);
    if (unapproved.length > 0) {
      signals.push({
        id: `anchor:${unapproved.map(a => a.nodeId).join(',')}`,
        category: 'anchor',
        severity: 'high',
        summary: `${unapproved.length} anchor(s) unapproved (first: "${unapproved[0].title}")`,
        nodeId: unapproved[0].nodeId,
      });
    }
    const stale = planWorkflowStaleRerun({ nodes: input.project.nodes, connections: input.project.connections });
    if (stale.length > 0) {
      signals.push({
        id: `stale:${stale.join(',')}`,
        category: 'stale',
        severity: 'medium',
        summary: `${stale.length} downstream canvas node(s) out of date after upstream edits`,
        nodeId: stale[0],
      });
    }
    const drafts = input.project.nodes.filter(n => n.type === 'video' && n.metadata.config?.draftMode && n.metadata.status === 'success');
    if (drafts.length > 0) {
      signals.push({
        id: `draft:${drafts.map(d => d.id).join(',')}`,
        category: 'draft',
        severity: 'medium',
        summary: `${drafts.length} 480p draft video(s) succeeded and are ready for HD upgrade`,
        nodeId: drafts[0].id,
      });
    }
    if (bible.totals.shotsWithoutMedia > 0) {
      signals.push({
        id: `shot_gap:${bible.totals.shotsWithoutMedia}`,
        category: 'shot_gap',
        severity: 'medium',
        summary: `${bible.totals.shotsWithoutMedia} storyboard shot(s) still have no generated media`,
      });
    }
  }

  // Cross-project pattern signal (e.g., creator uses 480p draft or ARRI camera repeatedly without saving a personal preference)
  const draftNodesAcrossProjects = input.allProjects.flatMap(p => p.nodes).filter(n => n.metadata.config?.draftMode).length;
  const hasDraftMemory = input.personalMemories.some(m => /480p|草稿|draft/i.test(m.text));
  if (draftNodesAcrossProjects >= 2 && !hasDraftMemory) {
    signals.push({
      id: `cross_project:draft_habit:${draftNodesAcrossProjects}`,
      category: 'cross_project',
      severity: 'low',
      summary: `User frequently enables 480p draft mode (${draftNodesAcrossProjects} video nodes across projects) without a saved personal preference`,
    });
  }

  return signals;
}

export function computeSignalFingerprint(signals: readonly ProactiveSignal[], projectId?: string | null): string {
  return `${projectId || 'none'}::${signals.map(s => s.id).sort().join('|')}`;
}

const PROACTIVE_REASONING_SYSTEM_PROMPT = `You are Iris's Proactive Creative Director Agent (Hark+ reasoning loop).
You receive:
- Live signals discovered on the creator's canvas, usage ledger, and multi-project workspace
- The creator's cross-project Personal Memories and current Project Memories
Synthesize the TOP 1 to 3 highest-leverage, cross-signal recommendations (NOT trivial restatements of single rules).
Return ONLY a JSON object with this exact shape:
{
  "insights": [
    {
      "badge": "2-4 char label",
      "title": "actionable headline (<=36 chars)",
      "rationale": "concise cross-signal reasoning citing specific models/anchors/habits (<=120 chars)",
      "priority": 1-100,
      "actionLabel": "short button verb (<=10 chars)",
      "actionKind": "chat-prompt" | "open-canvas" | "open-handoff" | "open-vault",
      "prompt": "exact prompt to run in Chat if actionKind is chat-prompt",
      "proposedMemory": { "text": "optional inferred creator preference to propose as pending memory", "scope": "personal" | "project", "tags": ["tag"] }
    }
  ]
}
Never fabricate metrics that are not in the input. Respect the requested language.`;

function fallbackInsightsFromSignals(signals: readonly ProactiveSignal[], language: 'en' | 'zho' = 'zho', now: string): ProactiveInsight[] {
  const en = language === 'en';
  const L = (zh: string, enText: string) => (en ? enText : zh);
  return signals.slice(0, 3).map((sig, idx) => {
    if (sig.category === 'approval') {
      return {
        id: `rule_${sig.id}`,
        priority: 100 - idx,
        badge: L('待审批', 'Approval'),
        title: L('有智能体操作正在等待你的授权', 'Agent action paused awaiting approval'),
        rationale: sig.summary,
        actionLabel: L('去审批', 'Review'),
        actionKind: 'open-handoff',
        source: 'rules',
        createdAt: now,
      };
    }
    if (sig.category === 'model_failure') {
      return {
        id: `rule_${sig.id}`,
        priority: 92 - idx,
        badge: L('失败诊断', 'Failures'),
        title: L('近期生成多次失败，建议切换线路或排查参数', 'Multiple recent generation failures detected'),
        rationale: sig.summary,
        actionLabel: L('诊断修复', 'Diagnose'),
        actionKind: 'chat-prompt',
        prompt: L(`近期模型调用出现多次失败（${sig.summary}），请帮我分析原因并给出低成本替代方案。`, `Recent generation failures occurred (${sig.summary}). Diagnose the cause and suggest a reliable fallback.`),
        source: 'rules',
        createdAt: now,
      };
    }
    if (sig.category === 'memory_pending') {
      return {
        id: `rule_${sig.id}`,
        priority: 88 - idx,
        badge: L('记忆治理', 'Memory'),
        title: L('有候选记忆待你确认生效', 'Candidate memories awaiting your confirmation'),
        rationale: sig.summary,
        actionLabel: L('审阅记忆', 'Review'),
        actionKind: 'open-vault',
        source: 'rules',
        createdAt: now,
      };
    }
    if (sig.category === 'cross_project') {
      return {
        id: `rule_${sig.id}`,
        priority: 72 - idx,
        badge: L('跨项目习惯', 'Habit'),
        title: L('检测到你习惯先出 480p 草稿，是否沉淀为个人偏好？', 'Save 480p draft-first habit to Personal Memory?'),
        rationale: sig.summary,
        actionLabel: L('去记忆库', 'Open Vault'),
        actionKind: 'open-vault',
        proposedMemory: {
          text: L('视频制作默认优先使用 480p 草稿模式验证运镜与构图，确认后再升级高清成片。', 'Default to 480p draft mode for video motion checks before upgrading to HD.'),
          scope: 'personal',
          tags: [L('习惯', 'habit'), L('视频', 'video')],
        },
        source: 'rules',
        createdAt: now,
      };
    }
    return {
      id: `rule_${sig.id}`,
      priority: 80 - idx,
      badge: L('画布信号', 'Signal'),
      title: sig.summary.slice(0, 42),
      rationale: sig.summary,
      actionLabel: sig.nodeId ? L('定位节点', 'Inspect') : L('交接 Agent', 'Ask Agent'),
      actionKind: sig.nodeId ? 'open-canvas' : 'chat-prompt',
      ...(sig.nodeId ? { nodeId: sig.nodeId } : { prompt: sig.summary }),
      source: 'rules',
      createdAt: now,
    };
  });
}

/**
 * Stage 2: Execute a Hybrid Proactive Agent Reasoning Cycle.
 * Runs Stage 1 signals first; if `allowLlm` is true and a BYOK `agent-text` route is configured,
 * invokes the real LLM for cross-signal / cross-project reasoning.
 */
export async function runProactiveReasoningCycle(
  input: ProactiveScanInput & { allowLlm?: boolean; fetchImpl?: typeof fetch; signal?: AbortSignal },
): Promise<ProactiveLoopSnapshot> {
  const now = new Date().toISOString();
  const signals = collectProactiveSignals(input);
  const fingerprint = computeSignalFingerprint(signals, input.project?.id);

  if (input.allowLlm !== false && input.userApiKeys.length > 0 && signals.length > 0) {
    const contextPayload = {
      language: input.language === 'en' ? 'English' : 'Chinese',
      activeProject: input.project ? {
        title: input.project.title,
        nodeCount: input.project.nodes.length,
        connectionCount: input.project.connections.length,
      } : null,
      totalProjects: input.allProjects.length,
      personalMemories: input.personalMemories.filter(m => m.status !== 'pending').slice(0, 10).map(m => m.text),
      projectMemories: input.projectMemories.filter(m => m.status !== 'pending').slice(0, 10).map(m => m.text),
      signals,
    };

    const llm = await callAgentLlmJson<{ insights?: Array<Record<string, unknown>> }>({
      userApiKeys: input.userApiKeys,
      systemPrompt: PROACTIVE_REASONING_SYSTEM_PROMPT,
      userPrompt: JSON.stringify(contextPayload, null, 2),
      signal: input.signal,
      fetchImpl: input.fetchImpl,
    });

    if (llm.ok && Array.isArray(llm.data?.insights) && llm.data.insights.length > 0) {
      const insights: ProactiveInsight[] = llm.data.insights.slice(0, 4).map((raw, index) => ({
        id: `llm_${Date.now()}_${index}`,
        priority: Number.isFinite(Number(raw.priority)) ? Number(raw.priority) : 85 - index * 5,
        badge: String(raw.badge || (input.language === 'en' ? 'AI Insight' : 'AI 推理')).slice(0, 16),
        title: String(raw.title || '').trim().slice(0, 60) || signals[0]?.summary || 'Proactive Suggestion',
        rationale: String(raw.rationale || '').trim().slice(0, 220),
        actionLabel: String(raw.actionLabel || (input.language === 'en' ? 'Execute' : '执行')).slice(0, 16),
        actionKind: (['chat-prompt', 'open-canvas', 'open-handoff', 'open-vault', 'open-settings'] as const).includes(raw.actionKind as ProactiveInsight['actionKind'])
          ? (raw.actionKind as ProactiveInsight['actionKind'])
          : 'chat-prompt',
        ...(typeof raw.prompt === 'string' && raw.prompt.trim() ? { prompt: raw.prompt.trim() } : {}),
        ...(raw.proposedMemory && typeof raw.proposedMemory === 'object' && typeof (raw.proposedMemory as { text?: unknown }).text === 'string'
          ? {
            proposedMemory: {
              text: String((raw.proposedMemory as { text: string }).text).trim(),
              scope: (raw.proposedMemory as { scope?: string }).scope === 'personal' ? 'personal' : 'project',
              tags: Array.isArray((raw.proposedMemory as { tags?: unknown[] }).tags)
                ? (raw.proposedMemory as { tags: unknown[] }).tags.map(String).slice(0, 5)
                : [],
            },
          }
          : {}),
        source: 'llm',
        model: llm.model,
        createdAt: now,
      }));
      return {
        fingerprint,
        lastRunAt: now,
        source: 'llm',
        model: llm.model,
        signals,
        insights,
      };
    }

    return {
      fingerprint,
      lastRunAt: now,
      source: 'rules',
      signals,
      insights: fallbackInsightsFromSignals(signals, input.language, now),
      llmError: llm.ok ? 'Empty LLM insights' : llm.error,
    };
  }

  return {
    fingerprint,
    lastRunAt: now,
    source: 'rules',
    signals,
    insights: fallbackInsightsFromSignals(signals, input.language, now),
  };
}

// ── Persisted Proactive Inbox & Heartbeat Config ──

const PROACTIVE_SNAPSHOT_KEY = 'proactive_snapshot_v1';
const PROACTIVE_CONFIG_KEY = 'proactive_config_v1';
let proactiveDb: LocalForage | null = null;

function getProactiveDb(): LocalForage {
  if (!proactiveDb) {
    proactiveDb = localforage.createInstance({ name: 'iris_proactive_loop_v1', storeName: 'state' });
  }
  return proactiveDb;
}

export interface ProactiveHeartbeatConfig {
  enabled: boolean;
  intervalSec: number;
  autoLlmReasoning: boolean;
}

export const DEFAULT_HEARTBEAT_CONFIG: ProactiveHeartbeatConfig = {
  enabled: true,
  intervalSec: 120,
  autoLlmReasoning: false,
};

export async function loadProactiveSnapshot(db: LocalForage = getProactiveDb()): Promise<ProactiveLoopSnapshot | null> {
  const stored = await db.getItem<ProactiveLoopSnapshot>(PROACTIVE_SNAPSHOT_KEY).catch(() => null);
  return stored && typeof stored === 'object' ? stored : null;
}

export async function saveProactiveSnapshot(snapshot: ProactiveLoopSnapshot, db: LocalForage = getProactiveDb()): Promise<void> {
  await db.setItem(PROACTIVE_SNAPSHOT_KEY, snapshot);
}

export async function loadHeartbeatConfig(db: LocalForage = getProactiveDb()): Promise<ProactiveHeartbeatConfig> {
  const stored = await db.getItem<Partial<ProactiveHeartbeatConfig>>(PROACTIVE_CONFIG_KEY).catch(() => null);
  return {
    enabled: typeof stored?.enabled === 'boolean' ? stored.enabled : DEFAULT_HEARTBEAT_CONFIG.enabled,
    intervalSec: Number.isFinite(stored?.intervalSec) ? Math.max(30, Number(stored!.intervalSec)) : DEFAULT_HEARTBEAT_CONFIG.intervalSec,
    autoLlmReasoning: typeof stored?.autoLlmReasoning === 'boolean' ? stored.autoLlmReasoning : DEFAULT_HEARTBEAT_CONFIG.autoLlmReasoning,
  };
}

export async function saveHeartbeatConfig(config: ProactiveHeartbeatConfig, db: LocalForage = getProactiveDb()): Promise<void> {
  await db.setItem(PROACTIVE_CONFIG_KEY, config);
}
