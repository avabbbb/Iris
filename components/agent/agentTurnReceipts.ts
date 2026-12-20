// 对话里每一轮的回执（2026-12-20，Raycast taste P1）：结构学 Raycast Agents 的「Changes 卡 + 子 Agent 卡」，颜色与圆角用 Iris 自己的 token。
// 纯函数，只从真实记录推出，不编造：
// - 改动回执：画布的 draftChangeSets 里，署名是这个会话（主会话写的，或它派出的子 Agent 写的）的 ChangeSet，按时间落进对应的那一轮。
//   计数 / 逐节点列表复用 Timeline 的 changeSetCounts / buildChangeSetNodeRows（同一份数据，同一种说法）。
// - 子 Agent 卡：这一轮 iris_delegate_subagent 工具结果里的每条回执（持久，刷新后还在）+ useCanvasAgentStore.subRuns 里
//   父会话是这个会话的实时进度（只在内存里，带步骤与停止入口）。
import type { CanvasAgentSubRun, CanvasAgentSubRunStep } from '../../stores/useCanvasAgentStore';
import type { WorkflowAgentDisplayMessage } from '../../services/agentDisplayTypes';
import type { WorkflowDraftChangeSet } from '../workflow/types';
import {
  buildChangeSetNodeRows,
  changeSetCounts,
  timelineAgentLabel,
  type TimelineChangeCounts,
  type TimelineLanguage,
  type TimelineNodeChangeRow,
} from '../workflow/timeline';

/** 这个 ChangeSet 是这个会话（或它派出的子 Agent）写的吗。旧 rev 没有署名，一律不算。 */
export function changeSetBelongsToSession(changeSet: WorkflowDraftChangeSet, sessionId: string | undefined): boolean {
  if (!sessionId || changeSet.actor !== 'agent' || !changeSet.agent) return false;
  return changeSet.agent.sessionId === sessionId || changeSet.agent.parentSessionId === sessionId;
}

/**
 * 每一轮的开始时间（毫秒）：第 k 条用户消息的 createdAt。正在跑的最后一轮还没有持久化的时间戳时，用面板记下的开始时间。
 * 拿不到时间的轮次为 undefined（落不进任何 ChangeSet，也就不出回执）。
 */
export function userTurnStarts(messages: readonly WorkflowAgentDisplayMessage[], runningStartedAt?: number): Array<number | undefined> {
  const users = messages.filter(message => message.role === 'user');
  return users.map((message, index) => {
    const at = message.createdAt ? Date.parse(message.createdAt) : Number.NaN;
    if (Number.isFinite(at)) return at;
    return index === users.length - 1 && runningStartedAt !== undefined ? runningStartedAt : undefined;
  });
}

/**
 * 把这个会话写的 ChangeSet 分到各轮：落在开始时间不晚于它、下一轮开始晚于它的那一轮。失败的、已撤销的不算。
 * 返回 turnIndex → ChangeSet（保持画布里的先后顺序）；没有写入的轮次不在结果里。
 */
export function turnChangeSets(changeSets: readonly WorkflowDraftChangeSet[] | undefined, sessionId: string | undefined, starts: ReadonlyArray<number | undefined>): Map<number, WorkflowDraftChangeSet[]> {
  const out = new Map<number, WorkflowDraftChangeSet[]>();
  if (!sessionId || !changeSets?.length || !starts.length) return out;
  for (const changeSet of changeSets) {
    if (changeSet.status === 'failed' || changeSet.status === 'undone') continue;
    if (!changeSetBelongsToSession(changeSet, sessionId)) continue;
    const at = Date.parse(changeSet.at);
    if (!Number.isFinite(at)) continue;
    // 落在「开始不晚于它、且下一轮开始晚于它」的那一轮；下一轮没有时间戳时分不清，宁可不出回执也不放错轮。
    let turn = -1;
    for (let index = 0; index < starts.length; index += 1) {
      const start = starts[index];
      if (start === undefined || start > at) continue;
      const next = starts[index + 1];
      if (index === starts.length - 1 || (next !== undefined && at < next)) turn = index;
    }
    if (turn < 0) continue;
    const list = out.get(turn) || [];
    list.push(changeSet);
    out.set(turn, list);
  }
  return out;
}

/** 一轮里的几个 ChangeSet 合成一份：同一节点取最早的 before、最晚的 after（先建后删的节点整个不算）。 */
export function mergeTurnChangeSets(sets: readonly WorkflowDraftChangeSet[]): Pick<WorkflowDraftChangeSet, 'nodeChanges' | 'connectionChanges'> {
  const merge = <T extends { id: string; before?: unknown; after?: unknown }>(lists: T[][]): T[] => {
    const merged = new Map<string, T>();
    for (const list of lists) {
      for (const entry of list) {
        const previous = merged.get(entry.id);
        merged.set(entry.id, previous ? { ...entry, before: previous.before } : entry);
      }
    }
    return [...merged.values()].filter(entry => entry.before !== undefined || entry.after !== undefined);
  };
  return {
    nodeChanges: merge(sets.map(set => set.nodeChanges)),
    connectionChanges: merge(sets.map(set => set.connectionChanges)),
  };
}

export interface TurnChangeReceipt {
  turnIndex: number;
  changeSetIds: string[];
  /** 这一轮最后一个 ChangeSet：「查看对比 / 恢复到这里」都指向它（恢复 = 回到这一轮结束时的样子）。 */
  lastChangeSetId: string;
  /** 这一轮结束时的 rev。 */
  revision: number;
  counts: TimelineChangeCounts;
  rows: TimelineNodeChangeRow[];
  /** 参与写入的子 Agent（「分镜 Agent」）；只有主会话写的时候为空。 */
  agents: string[];
}

export function buildTurnChangeReceipt(turnIndex: number, sets: readonly WorkflowDraftChangeSet[], language: TimelineLanguage): TurnChangeReceipt | null {
  if (!sets.length) return null;
  const merged = mergeTurnChangeSets(sets);
  const counts = changeSetCounts(merged);
  if (!counts.added && !counts.removed && !counts.updated && !counts.links) return null;
  const last = sets[sets.length - 1];
  const agents = [...new Set(sets.filter(set => set.agent?.role).map(set => timelineAgentLabel(set.agent, language)))];
  return {
    turnIndex,
    changeSetIds: sets.map(set => set.id),
    lastChangeSetId: last.id,
    revision: last.resultDraftVersion,
    counts,
    rows: buildChangeSetNodeRows(merged, language),
    agents,
  };
}

/** 一次算出全部轮次的回执（turnIndex → 回执）。 */
export function turnChangeReceipts(input: {
  changeSets: readonly WorkflowDraftChangeSet[] | undefined;
  sessionId: string | undefined;
  messages: readonly WorkflowAgentDisplayMessage[];
  runningStartedAt?: number;
  language: TimelineLanguage;
}): Map<number, TurnChangeReceipt> {
  const grouped = turnChangeSets(input.changeSets, input.sessionId, userTurnStarts(input.messages, input.runningStartedAt));
  const out = new Map<number, TurnChangeReceipt>();
  for (const [turn, sets] of grouped) {
    const receipt = buildTurnChangeReceipt(turn, sets, input.language);
    if (receipt) out.set(turn, receipt);
  }
  return out;
}

// —— 子 Agent 卡 ——

export type SubagentCardStatus = 'running' | 'needs' | 'done' | 'error' | 'stopped';

export interface SubagentCardModel {
  id: string;
  role: string;
  intent?: string;
  status: SubagentCardStatus;
  /** 结束时的一句结论 / 出错原因 / 正在做什么。 */
  summary?: string;
  startedAt?: number;
  endedAt?: number;
  /** 工具结果里记下的用时（刷新后没有实时起止时间时用）。 */
  elapsedMs?: number;
  steps: CanvasAgentSubRunStep[];
  /** 还在 useCanvasAgentStore.subRuns 里（有实时进度 / 停止入口）。 */
  live: boolean;
}

const SUBAGENT_TOOL = 'iris_delegate_subagent';

function subRunStatus(phase: CanvasAgentSubRun['phase']): SubagentCardStatus {
  if (phase === 'waiting') return 'needs';
  return phase;
}

function receiptStatus(status: unknown): SubagentCardStatus {
  // partial（步数用完、交了收尾结论）算结束了，卡片摘要前标「未完成」，不当出错。
  if (status === 'done' || status === 'partial') return 'done';
  if (status === 'aborted' || status === 'cancelled') return 'stopped';
  return 'error';
}

type SubagentResultRecord = { subagentId?: unknown; id?: unknown; role?: unknown; intent?: unknown; status?: unknown; summary?: unknown; oneLineReceipt?: unknown; errorMessage?: unknown; elapsedMs?: unknown };

/** iris_delegate_subagent 的结果：派发路径是 { report: { results } }，计划路径是 { results }；面板快照里只剩 JSON 文本。 */
export function subagentResultsFromTool(message: WorkflowAgentDisplayMessage): SubagentResultRecord[] {
  if (message.role !== 'tool' || message.toolName !== SUBAGENT_TOOL || (message.status || 'pending') === 'pending') return [];
  let payload: unknown = message.detail;
  if (!payload || typeof payload !== 'object') {
    try { payload = JSON.parse(message.text); } catch { return []; }
  }
  const record = payload as { results?: unknown; report?: { results?: unknown }; details?: { results?: unknown; report?: { results?: unknown } } };
  const results = record.report?.results ?? record.results ?? record.details?.report?.results ?? record.details?.results;
  return Array.isArray(results) ? results.filter((item): item is SubagentResultRecord => Boolean(item) && typeof item === 'object') : [];
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
/** 回执一行「[DONE] 分镜 (12ms) · 结论」只留结论。 */
const receiptSummary = (line: string | undefined) => line?.replace(/^\[[A-Z]+\]\s*[^·]*·\s*/, '').trim() || undefined;

/**
 * 每一轮的子 Agent 卡（turnIndex → 卡片）。工具结果里的回执落在它所在的那一轮；还没有回执的实时子 Agent 落在最后一轮。
 * 只看父会话是 sessionId 的实时记录（没写父会话的旧记录不进对话，避免别的会话的子 Agent 混进来）。
 */
export function subagentCardsByTurn(input: {
  messages: readonly WorkflowAgentDisplayMessage[];
  subRuns: Record<string, CanvasAgentSubRun>;
  sessionId: string | undefined;
  projectId?: string;
}): Map<number, SubagentCardModel[]> {
  const out = new Map<number, SubagentCardModel[]>();
  const live = Object.entries(input.subRuns).filter(([, run]) => Boolean(input.sessionId) && run.parentSessionId === input.sessionId
    && !(input.projectId && run.projectId && run.projectId !== input.projectId));
  const liveById = new Map(live);
  const placed = new Set<string>();
  let turn = -1;
  for (const message of input.messages) {
    if (message.role === 'user') { turn += 1; continue; }
    const results = subagentResultsFromTool(message);
    if (!results.length) continue;
    const cards = out.get(Math.max(0, turn)) || [];
    results.forEach((result, index) => {
      const id = text(result.subagentId) || text(result.id) || `${message.id}-${index}`;
      const run = liveById.get(id);
      placed.add(id);
      const status = receiptStatus(result.status);
      cards.push({
        id,
        role: text(result.role) || run?.role || '子 Agent',
        ...(text(result.intent) || run?.intent ? { intent: text(result.intent) || run?.intent } : {}),
        status,
        summary: (() => {
          const line = text(result.summary) || receiptSummary(text(result.oneLineReceipt)) || text(result.errorMessage) || run?.summary;
          return result.status === 'partial' && line && !line.startsWith('未完成') ? `未完成：${line}` : line;
        })(),
        ...(run?.startedAt ? { startedAt: run.startedAt } : {}),
        ...(run?.endedAt ? { endedAt: run.endedAt } : {}),
        ...(typeof result.elapsedMs === 'number' ? { elapsedMs: result.elapsedMs } : {}),
        steps: run?.steps || [],
        live: Boolean(run),
      });
    });
    out.set(Math.max(0, turn), cards);
  }
  const pending = live.filter(([id]) => !placed.has(id)).sort(([, a], [, b]) => (a.startedAt ?? a.updatedAt) - (b.startedAt ?? b.updatedAt));
  if (pending.length) {
    const last = Math.max(0, turn);
    const cards = out.get(last) || [];
    for (const [id, run] of pending) {
      cards.push({
        id,
        role: run.role,
        intent: run.intent,
        status: subRunStatus(run.phase),
        ...(run.summary ? { summary: run.summary } : {}),
        ...(run.startedAt ? { startedAt: run.startedAt } : {}),
        ...(run.endedAt ? { endedAt: run.endedAt } : {}),
        steps: run.steps || [],
        live: true,
      });
    }
    out.set(last, cards);
  }
  return out;
}

/** 用时「0:42」/「1:02:05」（等宽显示）；不到 1 秒算 0:00。 */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

/** 卡片的用时：还在跑就是到现在；结束了用起止时间，没有就用工具结果里的用时。 */
export function subagentElapsed(card: SubagentCardModel, now: number): number | undefined {
  if (card.startedAt !== undefined) return (card.endedAt ?? (card.status === 'running' || card.status === 'needs' ? now : card.startedAt)) - card.startedAt;
  return card.elapsedMs;
}
