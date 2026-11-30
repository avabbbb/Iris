// Real Generative Data-Bound Business Panels for Iris Hark+.
// Unlike static templates or colon/comma string splitters, this module:
// 1. Calls the user's real configured BYOK LLM to compile any natural-language panel request
//    into a validated declarative `GenerativePanelSpec` bound to live Iris business stores.
// 2. Evaluates the spec live against real `UsageRecord[]` (iris_usage_v2), `WorkflowProject`,
//    `ProductionBible`, background tasks, and hierarchical personal/project memories — computing
//    real model cost, success rate, average generation latency, adoption rate, and shot progress.
// 3. Explicitly tags `generatedBy: 'llm' | 'fallback'` so offline fallback is never misrepresented as AI.

import localforage from 'localforage';
import { nanoid } from 'nanoid';
import { callAgentLlmJson } from './agentLlmClient';
import { buildProductionBible } from '../components/workflow/productionBible';
import type { WorkflowProject } from '../components/workflow/types';
import type { UsageRecord } from '../utils/usageMonitor';
import type { AgentMemoryEntry } from './agentProjectMemory';
import type { UserApiKey } from '../types';

export type GenerativePanelDataSource =
  | 'media_usage'
  | 'canvas_nodes'
  | 'production_bible'
  | 'project_tasks'
  | 'memories'
  | 'custom_checklist';

export type GenerativePanelVisualization =
  | 'kpi_grid'
  | 'bar_chart'
  | 'data_table'
  | 'status_list'
  | 'checklist'
  | 'prompt_deck';

export interface GenerativePanelChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface GenerativePanelSpec {
  schemaVersion: 1;
  id: string;
  title: string;
  description: string;
  dataSource: GenerativePanelDataSource;
  visualization: GenerativePanelVisualization;
  /** Optional filter for media_usage ('video' | 'image' | 'all') or canvas_nodes ('video' | 'image' | 'error' | 'draft'). */
  filter?: string;
  /** Metric column for bar_chart / sortBy ('cost' | 'successRate' | 'avgLatencySec' | 'calls' | 'adoptionRate'). */
  metric?: 'cost' | 'successRate' | 'avgLatencySec' | 'calls' | 'adoptionRate';
  /** Interactive items when dataSource === 'custom_checklist'. */
  items?: GenerativePanelChecklistItem[];
  sourcePrompt: string;
  generatedBy: 'llm' | 'fallback';
  generatedModel?: string;
  createdAt: string;
}

export interface LivePanelContext {
  project: WorkflowProject | null;
  allProjects: readonly WorkflowProject[];
  usageRecords: readonly UsageRecord[];
  personalMemories: readonly AgentMemoryEntry[];
  projectMemories: readonly AgentMemoryEntry[];
  tasks: readonly Record<string, unknown>[];
  language?: 'en' | 'zho';
}

export interface EvaluatedPanelRow {
  id: string;
  label: string;
  sublabel?: string;
  value: number;
  displayValue: string;
  secondary?: string;
  tone?: 'mint' | 'amber' | 'coral' | 'violet';
  cells?: Record<string, string>;
}

export interface EvaluatedPanelData {
  kpis: Array<{ label: string; value: string; tone?: 'mint' | 'amber' | 'coral' }>;
  columns?: string[];
  rows: EvaluatedPanelRow[];
  emptyMessage: string;
}

const VALID_SOURCES = new Set<GenerativePanelDataSource>([
  'media_usage', 'canvas_nodes', 'production_bible', 'project_tasks', 'memories', 'custom_checklist',
]);
const VALID_VIZ = new Set<GenerativePanelVisualization>([
  'kpi_grid', 'bar_chart', 'data_table', 'status_list', 'checklist', 'prompt_deck',
]);
const VALID_METRICS = new Set(['cost', 'successRate', 'avgLatencySec', 'calls', 'adoptionRate']);

const PANEL_SYSTEM_PROMPT = `You are Iris's Generative UI Panel Compiler for a creative AI studio (images, videos, storyboards, multi-model BYOK).
Convert the user's natural-language panel request into ONE strict JSON object matching this schema:
{
  "title": "short panel title (<=24 chars)",
  "description": "1-sentence description of what live data this panel tracks",
  "dataSource": "media_usage" | "canvas_nodes" | "production_bible" | "project_tasks" | "memories" | "custom_checklist",
  "visualization": "kpi_grid" | "bar_chart" | "data_table" | "status_list" | "checklist" | "prompt_deck",
  "filter": "optional filter: for media_usage use 'video' | 'image' | 'all'; for canvas_nodes use 'video' | 'image' | 'draft' | 'error' | 'all'",
  "metric": "optional primary metric for media_usage: 'cost' | 'successRate' | 'avgLatencySec' | 'calls' | 'adoptionRate'",
  "items": ["only include string items when dataSource is 'custom_checklist'"]
}
Choose dataSource="media_usage" with visualization="data_table" or "bar_chart" whenever the user asks about model cost, success rate, speed/latency, adoption, or usage statistics.
Choose dataSource="production_bible" for anchors, shots, or storyboard progress.
Choose dataSource="canvas_nodes" for node inventory, drafts, camera rigs, or failed nodes.
Choose dataSource="project_tasks" for background tasks or live runs.
Choose dataSource="memories" for personal/project memory governance.
Return ONLY valid JSON with no markdown commentary.`;

export function normalizeGenerativePanelSpec(
  raw: Record<string, unknown>,
  sourcePrompt: string,
  meta: { generatedBy: 'llm' | 'fallback'; generatedModel?: string; now?: string },
): GenerativePanelSpec {
  const dataSource = VALID_SOURCES.has(raw.dataSource as GenerativePanelDataSource)
    ? (raw.dataSource as GenerativePanelDataSource)
    : 'custom_checklist';
  const visualization = VALID_VIZ.has(raw.visualization as GenerativePanelVisualization)
    ? (raw.visualization as GenerativePanelVisualization)
    : (dataSource === 'media_usage' ? 'data_table' : dataSource === 'custom_checklist' ? 'checklist' : 'status_list');
  const metric = VALID_METRICS.has(String(raw.metric || ''))
    ? (raw.metric as GenerativePanelSpec['metric'])
    : undefined;
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items: GenerativePanelChecklistItem[] | undefined = dataSource === 'custom_checklist'
    ? rawItems
      .map(item => typeof item === 'string' ? item.trim() : typeof (item as { text?: unknown })?.text === 'string' ? String((item as { text: string }).text).trim() : '')
      .filter(Boolean)
      .slice(0, 12)
      .map(text => ({ id: nanoid(6), text, done: false }))
    : undefined;

  return {
    schemaVersion: 1,
    id: `gpanel_${nanoid(8)}`,
    title: String(raw.title || sourcePrompt.slice(0, 20) || '动态业务面板').trim().slice(0, 40),
    description: String(raw.description || sourcePrompt).trim().slice(0, 160),
    dataSource,
    visualization,
    ...(typeof raw.filter === 'string' && raw.filter.trim() ? { filter: raw.filter.trim() } : {}),
    ...(metric ? { metric } : {}),
    ...(items && items.length ? { items } : {}),
    sourcePrompt: sourcePrompt.trim(),
    generatedBy: meta.generatedBy,
    ...(meta.generatedModel ? { generatedModel: meta.generatedModel } : {}),
    createdAt: meta.now || new Date().toISOString(),
  };
}

/** Deterministic offline fallback compiler (ONLY used when no BYOK LLM route is available or LLM fails). */
export function buildFallbackPanelSpec(prompt: string, language: 'en' | 'zho' = 'zho'): GenerativePanelSpec {
  const text = prompt.trim();
  const en = language === 'en';
  const lower = text.toLowerCase();

  if (/成本|费用|成功率|速度|耗时|采用率|模型|cost|success|latency|speed|usage|model/i.test(lower)) {
    const isVideo = /视频|video/i.test(lower);
    const isImage = /图|image/i.test(lower) && !isVideo;
    const metric: GenerativePanelSpec['metric'] = /速度|耗时|latency|speed/i.test(lower)
      ? 'avgLatencySec'
      : /成功率|success/i.test(lower)
        ? 'successRate'
        : /采用率|adopt/i.test(lower)
          ? 'adoptionRate'
          : 'cost';
    return normalizeGenerativePanelSpec({
      title: isVideo ? (en ? 'Video Model Analytics' : '视频模型成本与成功率') : (en ? 'Model Usage & Cost' : '模型成本与表现监控'),
      description: en ? 'Live table of cost, success rate, avg speed, and canvas adoption per model.' : '实时汇总各模型的费用、成功率、平均出片速度与画布采用率。',
      dataSource: 'media_usage',
      visualization: 'data_table',
      filter: isVideo ? 'video' : isImage ? 'image' : 'all',
      metric,
    }, text, { generatedBy: 'fallback' });
  }

  if (/分镜|锚点|角色|圣经|storyboard|anchor|shot/i.test(lower)) {
    return normalizeGenerativePanelSpec({
      title: en ? 'Storyboard & Anchors' : '分镜与锚点进度',
      description: en ? 'Live production bible tracker for anchors, shot coverage, and issues.' : '实时追踪角色/场景锚点批准率、分镜出图进度与一致性问题。',
      dataSource: 'production_bible',
      visualization: 'status_list',
    }, text, { generatedBy: 'fallback' });
  }

  if (/草稿|报错|失败|节点|draft|error|node/i.test(lower)) {
    const filter = /草稿|draft/i.test(lower) ? 'draft' : /错|失败|error/i.test(lower) ? 'error' : 'all';
    return normalizeGenerativePanelSpec({
      title: filter === 'draft' ? (en ? 'Draft Videos Queue' : '480p 草稿待升级列表') : (en ? 'Canvas Nodes Monitor' : '画布节点实时状态'),
      description: en ? 'Tracks live canvas nodes filtered by status or draft mode.' : '实时监控当前画布节点的生成状态、草稿模式与失败项。',
      dataSource: 'canvas_nodes',
      visualization: 'status_list',
      filter,
    }, text, { generatedBy: 'fallback' });
  }

  if (/记忆|偏好|memory/i.test(lower)) {
    return normalizeGenerativePanelSpec({
      title: en ? 'Memory Governance' : '个人与项目记忆状态',
      description: en ? 'Tracks active personal memories, project facts, and pending reviews.' : '实时查看跨项目个人偏好、当前项目记忆与待确认条目。',
      dataSource: 'memories',
      visualization: 'kpi_grid',
    }, text, { generatedBy: 'fallback' });
  }

  if (/任务|后台|task|handoff/i.test(lower)) {
    return normalizeGenerativePanelSpec({
      title: en ? 'Background Task Monitor' : '后台任务实时台账',
      description: en ? 'Live status of queued, running, and completed background tasks.' : '实时追踪后台执行中的批量生成与导出任务。',
      dataSource: 'project_tasks',
      visualization: 'status_list',
    }, text, { generatedBy: 'fallback' });
  }

  // Fallback interactive checklist or prompt deck
  const colonIdx = text.search(/[:：]/);
  const title = colonIdx > 0 && colonIdx <= 24 ? text.slice(0, colonIdx).trim() : (text.slice(0, 20) || (en ? 'Custom Checklist' : '自定义任务清单'));
  const rest = colonIdx > 0 ? text.slice(colonIdx + 1).trim() : text;
  const parts = rest.split(/[、,，;；\n]+/).map(s => s.trim()).filter(Boolean);
  const isPromptDeck = /提示词|prompt|指令/i.test(lower);
  return normalizeGenerativePanelSpec({
    title,
    description: text,
    dataSource: 'custom_checklist',
    visualization: isPromptDeck ? 'prompt_deck' : 'checklist',
    items: parts.length ? parts : [text || (en ? 'Review keyframe continuity' : '检查关键帧角色一致性')],
  }, text, { generatedBy: 'fallback' });
}

/**
 * Compile a user request into a live GenerativePanelSpec using the user's real BYOK LLM,
 * falling back cleanly to `buildFallbackPanelSpec` only when no LLM route is available.
 */
export async function compileGenerativePanel(input: {
  prompt: string;
  userApiKeys: readonly UserApiKey[];
  language?: 'en' | 'zho';
  fetchImpl?: typeof fetch;
}): Promise<{ spec: GenerativePanelSpec; llmError?: string }> {
  const llm = await callAgentLlmJson<Record<string, unknown>>({
    userApiKeys: input.userApiKeys,
    systemPrompt: PANEL_SYSTEM_PROMPT,
    userPrompt: `Language: ${input.language === 'en' ? 'English' : 'Chinese'}\nRequest: ${input.prompt}`,
    fetchImpl: input.fetchImpl,
  });
  if (llm.ok && llm.data && typeof llm.data === 'object') {
    return {
      spec: normalizeGenerativePanelSpec(llm.data, input.prompt, {
        generatedBy: 'llm',
        generatedModel: llm.model,
      }),
    };
  }
  return {
    spec: buildFallbackPanelSpec(input.prompt, input.language),
    llmError: llm.ok ? undefined : llm.error,
  };
}

/**
 * Live data binder: evaluates any `GenerativePanelSpec` against real Iris runtime stores.
 * Computes real cost, success rate, average latency (finishTime - startTime/submitTime),
 * and canvas adoption rate (how many active canvas nodes still use outputs from each model!).
 */
export function evaluateGenerativePanel(spec: GenerativePanelSpec, ctx: LivePanelContext): EvaluatedPanelData {
  const en = ctx.language === 'en';
  const L = (zh: string, enText: string) => (en ? enText : zh);

  if (spec.dataSource === 'media_usage') {
    const filter = (spec.filter || 'all').toLowerCase();
    const records = ctx.usageRecords.filter(r => {
      if (filter === 'video') return r.type === 'video';
      if (filter === 'image') return r.type === 'image';
      return r.type === 'video' || r.type === 'image';
    });

    // Count adopted nodes across all projects by matching generationUsageRecordId or config.modelId
    const adoptedUsageIds = new Set<string>();
    const adoptedByModel = new Map<string, number>();
    for (const proj of ctx.allProjects) {
      for (const node of proj.nodes) {
        if (node.metadata.status !== 'success') continue;
        if (node.metadata.generationUsageRecordId) adoptedUsageIds.add(node.metadata.generationUsageRecordId);
        const modelKey = node.metadata.config?.modelId;
        if (modelKey) adoptedByModel.set(modelKey, (adoptedByModel.get(modelKey) || 0) + 1);
      }
    }

    const groups = new Map<string, {
      provider: string;
      model: string;
      type: string;
      calls: number;
      succeeded: number;
      failed: number;
      cost: number;
      currency: string;
      latencySumSec: number;
      latencyCount: number;
      adopted: number;
    }>();

    for (const rec of records) {
      const key = `${rec.provider}::${rec.model}::${rec.type}`;
      let g = groups.get(key);
      if (!g) {
        g = {
          provider: rec.provider,
          model: rec.model,
          type: rec.type,
          calls: 0,
          succeeded: 0,
          failed: 0,
          cost: 0,
          currency: rec.currency === 'CNY' ? '¥' : '$',
          latencySumSec: 0,
          latencyCount: 0,
          adopted: 0,
        };
        groups.set(key, g);
      }
      g.calls += 1;
      if (rec.status === 'succeeded') g.succeeded += 1;
      else if (rec.status === 'failed' || rec.status === 'canceled') g.failed += 1;
      if (rec.billableState !== 'not_billable' && rec.billableState !== 'refunded') {
        const c = rec.actualCost ?? rec.estimatedCost;
        if (typeof c === 'number' && Number.isFinite(c)) g.cost += c;
      }
      const start = rec.startTime ?? rec.submitTime;
      if (typeof start === 'number' && typeof rec.finishTime === 'number' && rec.finishTime >= start) {
        g.latencySumSec += (rec.finishTime - start) / 1000;
        g.latencyCount += 1;
      }
      if (adoptedUsageIds.has(rec.id)) g.adopted += 1;
    }

    const totalCalls = records.length;
    const totalSucceeded = records.filter(r => r.status === 'succeeded').length;
    const totalCost = records.reduce((sum, r) => sum + (r.billableState === 'not_billable' || r.billableState === 'refunded' ? 0 : (r.actualCost ?? r.estimatedCost ?? 0)), 0);
    const overallSuccessRate = totalCalls ? Math.round((totalSucceeded / totalCalls) * 100) : 0;

    const metric = spec.metric || 'cost';
    const rows: EvaluatedPanelRow[] = [...groups.values()].map(g => {
      const successRate = g.calls ? Math.round((g.succeeded / g.calls) * 100) : 0;
      const avgLatencySec = g.latencyCount ? Math.round((g.latencySumSec / g.latencyCount) * 10) / 10 : 0;
      const adoptedCount = g.adopted || adoptedByModel.get(g.model) || 0;
      const adoptionRate = g.succeeded ? Math.min(100, Math.round((adoptedCount / g.succeeded) * 100)) : 0;
      const metricValue = metric === 'successRate' ? successRate
        : metric === 'avgLatencySec' ? avgLatencySec
        : metric === 'calls' ? g.calls
        : metric === 'adoptionRate' ? adoptionRate
        : g.cost;
      const displayValue = metric === 'successRate' ? `${successRate}%`
        : metric === 'avgLatencySec' ? (avgLatencySec > 0 ? `${avgLatencySec}s` : '—')
        : metric === 'calls' ? `${g.calls}`
        : metric === 'adoptionRate' ? `${adoptionRate}%`
        : `${g.currency}${g.cost.toFixed(2)}`;
      return {
        id: `${g.provider}:${g.model}:${g.type}`,
        label: g.model,
        sublabel: `${g.provider} · ${g.type}`,
        value: metricValue,
        displayValue,
        secondary: `${L('成功率', 'OK')} ${successRate}% · ${avgLatencySec > 0 ? `${avgLatencySec}s` : '—'} · ${L('采用', 'Adopt')} ${adoptionRate}%`,
        tone: (successRate < 60 ? 'coral' : successRate >= 85 ? 'mint' : 'amber') as 'coral' | 'mint' | 'amber',
        cells: {
          [L('模型', 'Model')]: g.model,
          [L('调用', 'Calls')]: String(g.calls),
          [L('成功率', 'Success')]: `${successRate}%`,
          [L('均速', 'Avg Speed')]: avgLatencySec > 0 ? `${avgLatencySec}s` : '—',
          [L('费用', 'Cost')]: `${g.currency}${g.cost.toFixed(2)}`,
          [L('采用率', 'Adopted')]: `${adoptionRate}%`,
        },
      };
    }).sort((a, b) => b.value - a.value);

    return {
      kpis: [
        { label: L('总调用', 'Total Calls'), value: String(totalCalls) },
        { label: L('平均成功率', 'Success Rate'), value: `${overallSuccessRate}%`, tone: overallSuccessRate >= 80 ? 'mint' : 'amber' },
        { label: L('累计记录费用', 'Logged Cost'), value: `$${totalCost.toFixed(2)}` },
      ],
      columns: [L('模型', 'Model'), L('调用', 'Calls'), L('成功率', 'Success'), L('均速', 'Avg Speed'), L('费用', 'Cost'), L('采用率', 'Adopted')],
      rows,
      emptyMessage: L('还没有真实模型生成记录。完成图片或视频生成后，这里会自动实时统计费用、成功率、速度与采用率。', 'No real generation usage records yet. Run image or video generations to populate live model analytics.'),
    };
  }

  if (spec.dataSource === 'production_bible') {
    const bible = buildProductionBible(ctx.project);
    const rows: EvaluatedPanelRow[] = [
      ...bible.anchors.map(anchor => ({
        id: `anchor:${anchor.nodeId}`,
        label: `${anchor.code || anchor.kind} · ${anchor.title}`,
        sublabel: L('一致性锚点', 'Consistency Anchor'),
        value: anchor.approved ? 100 : 0,
        displayValue: anchor.approved ? L('已批准', 'Approved') : L('待批准', 'Pending'),
        tone: (anchor.approved ? 'mint' : 'amber') as 'mint' | 'amber',
      })),
      ...bible.shots.map(shot => ({
        id: `shot:${shot.nodeId}`,
        label: `#${shot.index} · ${shot.title}`,
        sublabel: shot.camera || (shot.durationSec ? `${shot.durationSec}s` : L('分镜', 'Shot')),
        value: shot.hasMedia ? 100 : 0,
        displayValue: shot.hasMedia ? L('已出片', 'Ready') : L('缺画面', 'Missing'),
        tone: (shot.hasMedia ? 'mint' : 'coral') as 'mint' | 'coral',
      })),
    ];
    return {
      kpis: [
        { label: L('已批准锚点', 'Anchors'), value: `${bible.totals.approvedAnchors}/${bible.anchors.length}`, tone: bible.totals.pendingAnchors > 0 ? 'amber' : 'mint' },
        { label: L('分镜完成', 'Shots Ready'), value: `${bible.totals.shotCount - bible.totals.shotsWithoutMedia}/${bible.totals.shotCount}` },
        { label: L('总时长', 'Duration'), value: `${bible.totals.durationSec}s` },
      ],
      rows,
      emptyMessage: L('当前画布还没有标记锚点或分镜节点。', 'No anchors or storyboard shots on this canvas yet.'),
    };
  }

  if (spec.dataSource === 'canvas_nodes') {
    const nodes = ctx.project?.nodes || [];
    const filter = (spec.filter || 'all').toLowerCase();
    const filtered = nodes.filter(node => {
      if (filter === 'draft') return Boolean(node.metadata.config?.draftMode);
      if (filter === 'error') return node.metadata.status === 'error';
      if (filter === 'video') return node.type === 'video';
      if (filter === 'image') return node.type === 'image';
      return true;
    });
    return {
      kpis: [
        { label: L('匹配节点', 'Matched'), value: String(filtered.length) },
        { label: L('草稿视频', '480p Drafts'), value: String(nodes.filter(n => n.metadata.config?.draftMode).length) },
        { label: L('失败节点', 'Errors'), value: String(nodes.filter(n => n.metadata.status === 'error').length), tone: nodes.some(n => n.metadata.status === 'error') ? 'coral' : 'mint' },
      ],
      rows: filtered.slice(0, 12).map(node => ({
        id: node.id,
        label: node.title,
        sublabel: `${node.type}${node.metadata.config?.draftMode ? ' · 480p草稿' : ''}`,
        value: node.metadata.status === 'success' ? 100 : node.metadata.status === 'error' ? 10 : 50,
        displayValue: node.metadata.status || 'idle',
        tone: node.metadata.status === 'error' ? 'coral' : node.metadata.status === 'success' ? 'mint' : 'amber',
      })),
      emptyMessage: L('当前筛选条件下没有画布节点。', 'No canvas nodes match this filter.'),
    };
  }

  if (spec.dataSource === 'memories') {
    const all = [...ctx.personalMemories, ...ctx.projectMemories];
    const pending = all.filter(m => m.status === 'pending');
    return {
      kpis: [
        { label: L('个人跨项目', 'Personal'), value: String(ctx.personalMemories.filter(m => m.status !== 'pending').length), tone: 'mint' },
        { label: L('当前项目', 'Project'), value: String(ctx.projectMemories.filter(m => m.status !== 'pending').length) },
        { label: L('待确认', 'Pending'), value: String(pending.length), tone: pending.length > 0 ? 'amber' : 'mint' },
      ],
      rows: all.slice(0, 10).map(m => ({
        id: m.id,
        label: m.text,
        sublabel: m.scope === 'personal' ? L('个人记忆', 'Personal') : L('项目记忆', 'Project'),
        value: m.status === 'pending' ? 50 : 100,
        displayValue: m.status === 'pending' ? L('待确认', 'Pending') : L('生效中', 'Active'),
        tone: m.status === 'pending' ? 'amber' : 'mint',
      })),
      emptyMessage: L('还没有个人或项目记忆。', 'No personal or project memories yet.'),
    };
  }

  if (spec.dataSource === 'project_tasks') {
    const tasks = ctx.tasks;
    return {
      kpis: [
        { label: L('任务总数', 'Total'), value: String(tasks.length) },
        { label: L('运行中', 'Running'), value: String(tasks.filter(t => t.status === 'running' || t.status === 'queued').length) },
        { label: L('失败', 'Failed'), value: String(tasks.filter(t => t.status === 'failed').length), tone: tasks.some(t => t.status === 'failed') ? 'coral' : 'mint' },
      ],
      rows: tasks.slice(0, 10).map((t, idx) => ({
        id: String(t.taskId || idx),
        label: String(t.command || t.taskId || 'Task'),
        sublabel: String(t.updatedAt || t.createdAt || ''),
        value: t.status === 'succeeded' ? 100 : t.status === 'failed' ? 15 : 60,
        displayValue: String(t.status || 'unknown'),
        tone: t.status === 'failed' ? 'coral' : t.status === 'succeeded' ? 'mint' : 'amber',
      })),
      emptyMessage: L('暂无后台任务记录。', 'No background tasks recorded yet.'),
    };
  }

  // custom_checklist
  const items = spec.items || [];
  const doneCount = items.filter(i => i.done).length;
  return {
    kpis: [
      { label: L('完成进度', 'Done'), value: `${doneCount}/${items.length}`, tone: items.length > 0 && doneCount === items.length ? 'mint' : 'amber' },
    ],
    rows: items.map(item => ({
      id: item.id,
      label: item.text,
      value: item.done ? 100 : 0,
      displayValue: item.done ? '✓' : '○',
      tone: item.done ? 'mint' : 'amber',
    })),
    emptyMessage: L('暂无清单条目。', 'No checklist items.'),
  };
}

/** Format active panels into a compact workspace summary for Agent Loop feedback. */
export function formatPanelsContextForAgent(
  panels: readonly GenerativePanelSpec[],
  maxChars = 600,
): string {
  if (!panels.length) return '';
  const lines: string[] = [];
  let used = 0;
  for (const panel of panels) {
    let summary = `- [${panel.dataSource}] ${panel.title}`;
    if (panel.dataSource === 'custom_checklist' && panel.items?.length) {
      const pending = panel.items.filter(item => !item.done).map(item => item.text);
      if (pending.length) summary += `（待完成：${pending.slice(0, 3).join('；')}）`;
      else summary += '（已全部完成）';
    }
    if (used + summary.length > maxChars && lines.length) break;
    lines.push(summary);
    used += summary.length + 1;
  }
  return lines.length ? ['## 创作者当前关注的动态面板（Panels）', ...lines].join('\n') : '';
}

const GENERATIVE_PANELS_KEY = 'hark_generative_panels_v2';
let panelDb: LocalForage | null = null;

function getPanelDb(): LocalForage {
  if (!panelDb) {
    panelDb = localforage.createInstance({ name: 'iris_hark_panels_v1', storeName: 'panels' });
  }
  return panelDb;
}

export async function loadGenerativePanels(db: LocalForage = getPanelDb()): Promise<GenerativePanelSpec[]> {
  const stored = await db.getItem<GenerativePanelSpec[]>(GENERATIVE_PANELS_KEY).catch(() => null);
  return Array.isArray(stored) ? stored : [];
}

export async function saveGenerativePanels(
  panels: GenerativePanelSpec[],
  db: LocalForage = getPanelDb(),
): Promise<GenerativePanelSpec[]> {
  const trimmed = panels.slice(0, 24);
  await db.setItem(GENERATIVE_PANELS_KEY, trimmed);
  return trimmed;
}
