// Agent 抽屉的标签页（2026-12-20，Raycast taste 余项）：对话 / 改动 / 产出 / 任务 / 会话。
// 纯函数，只从真实记录推出，不编造：
// - 改动：画布 draftChangeSets 里署名是这个会话（或它派出的子 Agent）的 ChangeSet，每条一份回执（复用对话里「改动」卡的 buildTurnChangeReceipt）。
// - 产出：这些 ChangeSet 建过 / 改过、现在画布上还在、而且是图片 / 视频 / 音频且已经有产物（或正在生成）的节点。
// - 任务：主面板这一轮、这个会话派出的子 Agent（含刷新后还在的回执）、画布会话卡（agentRunsFrom），加上排队的输入。
// - 会话：绑定会话卡的会话、从这个会话分出来的会话、它分自的那个会话。
import type { WorkflowDraftChangeSet, WorkflowNode } from '../workflow/types';
import type { TimelineLanguage } from '../workflow/timeline';
import { nodeHasMedia } from '../workflow/nodeSearch';
import { buildTurnChangeReceipt, changeSetBelongsToSession, type TurnChangeReceipt } from './agentTurnReceipts';
import type { AgentRun } from './agentRuns';
import type { SubagentCardModel } from './agentTurnReceipts';

export type AgentDrawerTab = 'chat' | 'changes' | 'outputs' | 'tasks' | 'threads';
export const AGENT_DRAWER_TABS: readonly AgentDrawerTab[] = ['chat', 'changes', 'outputs', 'tasks', 'threads'];

export function agentDrawerTabLabel(tab: AgentDrawerTab, language: TimelineLanguage = 'zho'): string {
  const zh = language === 'zho';
  switch (tab) {
    case 'chat': return zh ? '对话' : 'Chat';
    case 'changes': return zh ? '改动' : 'Changes';
    case 'outputs': return zh ? '产出' : 'Outputs';
    case 'tasks': return zh ? '任务' : 'Tasks';
    default: return zh ? '会话' : 'Threads';
  }
}

/** 这个会话写进画布的 ChangeSet（失败 / 已撤销的不算），新的在前。 */
export function sessionChangeSets(changeSets: readonly WorkflowDraftChangeSet[] | undefined, sessionId: string | undefined): WorkflowDraftChangeSet[] {
  if (!sessionId || !changeSets?.length) return [];
  return changeSets
    .filter(changeSet => changeSet.status !== 'failed' && changeSet.status !== 'undone' && changeSetBelongsToSession(changeSet, sessionId))
    .slice()
    .reverse();
}

/** 每条 ChangeSet 一份回执（没有实际改动的不出）。 */
export function sessionChangeReceipts(changeSets: readonly WorkflowDraftChangeSet[] | undefined, sessionId: string | undefined, language: TimelineLanguage): TurnChangeReceipt[] {
  return sessionChangeSets(changeSets, sessionId).flatMap((changeSet, index) => {
    const receipt = buildTurnChangeReceipt(index, [changeSet], language);
    return receipt ? [receipt] : [];
  });
}

const MEDIA_TYPES = new Set(['image', 'video', 'audio']);

function isGenerating(node: WorkflowNode): boolean {
  const metadata = (node.metadata || {}) as Record<string, unknown>;
  return metadata.status === 'loading';
}

/** 这个会话的产出节点（按最近一次被这个会话改动的先后，新的在前）。 */
export function sessionOutputNodes(nodes: readonly WorkflowNode[], changeSets: readonly WorkflowDraftChangeSet[] | undefined, sessionId: string | undefined): WorkflowNode[] {
  const touched: string[] = [];
  for (const changeSet of sessionChangeSets(changeSets, sessionId)) {
    for (const change of changeSet.nodeChanges) {
      if (!change.after) continue;
      if (!touched.includes(change.id)) touched.push(change.id);
    }
  }
  const byId = new Map(nodes.map(node => [node.id, node]));
  return touched.flatMap(id => {
    const node = byId.get(id);
    if (!node || node.isVisible === false || !MEDIA_TYPES.has(node.type)) return [];
    return nodeHasMedia(node) || isGenerating(node) ? [node] : [];
  });
}

export interface AgentTaskCounts {
  running: number;
  needs: number;
}

/** 「N 运行中 · M 需要你」：主面板这一轮不算（它就在对话里），会话卡 + 子 Agent 算。 */
export function agentTaskCounts(runs: readonly AgentRun[], subagents: readonly SubagentCardModel[] = []): AgentTaskCounts {
  let running = 0;
  let needs = 0;
  const seenSubs = new Set<string>();
  for (const run of runs) {
    if (run.kind === 'main') continue;
    if (run.kind === 'sub') seenSubs.add(run.id);
    if (run.phase === 'waiting') needs += 1;
    else if (run.phase === 'running' || run.phase === 'queued') running += 1;
  }
  for (const card of subagents) {
    if (seenSubs.has(card.id) || !card.live) continue;
    if (card.status === 'needs') needs += 1;
    else if (card.status === 'running') running += 1;
  }
  return { running, needs };
}

export function agentTaskCountsLabel(counts: AgentTaskCounts, language: TimelineLanguage = 'zho'): string {
  const zh = language === 'zho';
  const parts: string[] = [];
  if (counts.running) parts.push(zh ? `${counts.running} 运行中` : `${counts.running} running`);
  if (counts.needs) parts.push(zh ? `${counts.needs} 需要你` : `${counts.needs} need you`);
  return parts.join(' · ');
}

export interface SessionLineageItem {
  id: string;
  title: string;
  updatedAt: string;
  /** 从哪个会话分出来的（内核 branchSession 写的 metadata.branchedFrom）。 */
  branchedFrom?: string;
}

export type RelatedSessionKind = 'parent' | 'branch' | 'card';

export interface RelatedSessionRow {
  id: string;
  title: string;
  updatedAt: string;
  kind: RelatedSessionKind;
  /** 绑定这个会话的会话卡（kind = card）。 */
  cardIds: string[];
}

/**
 * 「会话」标签：它分自的会话、从它分出的会话、画布上绑定了会话卡的其它会话。同一个会话只出现一次（父 > 分支 > 会话卡）。
 * 标题以会话目录为准（目录里没有的用持久化列表里的）。
 */
export function relatedSessionRows(input: {
  sessionId: string | undefined;
  lineage: readonly SessionLineageItem[];
  directory: readonly { id: string; title: string; updatedAt: string }[];
  cardIndex: ReadonlyMap<string, string[]>;
}): RelatedSessionRow[] {
  const { sessionId } = input;
  if (!sessionId) return [];
  const known = new Map<string, { title: string; updatedAt: string; branchedFrom?: string }>();
  for (const item of input.lineage) known.set(item.id, { title: item.title, updatedAt: item.updatedAt, branchedFrom: item.branchedFrom });
  for (const item of input.directory) known.set(item.id, { ...known.get(item.id), title: item.title, updatedAt: item.updatedAt });
  const rows: RelatedSessionRow[] = [];
  const used = new Set<string>([sessionId]);
  const push = (id: string, kind: RelatedSessionKind) => {
    if (used.has(id)) return;
    const meta = known.get(id);
    if (!meta) return;
    used.add(id);
    rows.push({ id, title: meta.title, updatedAt: meta.updatedAt, kind, cardIds: input.cardIndex.get(id) || [] });
  };
  const parent = known.get(sessionId)?.branchedFrom;
  if (parent) push(parent, 'parent');
  const branches = input.lineage.filter(item => item.branchedFrom === sessionId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  branches.forEach(item => push(item.id, 'branch'));
  const cards = [...input.cardIndex.keys()].filter(id => known.has(id)).sort((a, b) => known.get(b)!.updatedAt.localeCompare(known.get(a)!.updatedAt));
  cards.forEach(id => push(id, 'card'));
  return rows;
}
