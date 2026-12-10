/**
 * 刷新后找回「还在等你」的卡片（2026-12-10 修：刷新 / 关页后待回答的提问卡、待确认的确认卡直接消失，
 * 会话停在一个没有结果的工具调用上，用户不知道 Agent 在等什么）。
 *
 * - 提问卡：内核快照的 interrupted（最后一个没有结果的 iris_ask 调用）带着原始参数，按原样重建表单；
 *   回答后作为一条新的用户消息发出（原来那次工具调用随页面一起没了，不能再「续上」）。
 * - 确认卡：确认弹出时把摘要与请求的最小字段记在本机（按项目 + 会话），决定后删除；刷新后若会话仍停在那次调用上，
 *   显示一张「刷新前这一步在等你确认」的卡。**绝不自动重跑**：选「重新发起」只是发一条消息让 Agent 再请求一次，
 *   付费 / 删除照常重新弹真正的确认卡（新的计价、新的门禁）。
 */
import type { AgentConfirmRequest } from '../../services/agentSpendMandate';
import { buildAgentAskForm, parseAgentAskHtml, type AgentAskForm, type AgentAskSpec } from './agentAskForm';
import { runPlanNodeIds } from './agentRunPlan';

export interface InterruptedToolCallLike {
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
}

export interface StoredPendingConfirm {
  summary: string;
  request?: AgentConfirmRequest;
  createdAt: number;
}

type RWStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export const PENDING_CONFIRM_STORAGE_KEY = 'iris.agent.pendingConfirm.v1';
/** 太久以前的待确认不找回（一天）：那时的价格、画布可能都变了。 */
export const PENDING_CONFIRM_TTL_MS = 24 * 3_600_000;

const defaultStorage = (): RWStorage | undefined => {
  try { return typeof window !== 'undefined' ? window.localStorage : undefined; } catch { return undefined; }
};
const sessionKey = (projectId: string, sessionId: string) => `${projectId}\u0000${sessionId}`;

function readAll(storage: RWStorage | undefined): Record<string, StoredPendingConfirm> {
  try {
    const parsed = JSON.parse(storage?.getItem(PENDING_CONFIRM_STORAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, StoredPendingConfirm> : {};
  } catch { return {}; }
}

function writeAll(all: Record<string, StoredPendingConfirm>, storage: RWStorage | undefined): void {
  try {
    const keys = Object.keys(all);
    if (!keys.length) storage?.removeItem(PENDING_CONFIRM_STORAGE_KEY);
    else storage?.setItem(PENDING_CONFIRM_STORAGE_KEY, JSON.stringify(all));
  } catch { /* 隐私模式 / 配额满：只是丢掉找回能力，不影响当前确认 */ }
}

/** 只存确认卡文案需要的字段（节点 id、门禁明细），不存整段 args。 */
export function compactConfirmRequest(request: AgentConfirmRequest | undefined): AgentConfirmRequest | undefined {
  if (!request) return undefined;
  const nodeIds = runPlanNodeIds(request);
  return {
    kind: request.kind,
    command: request.command,
    ...(nodeIds.length ? { args: { nodeIds } } : {}),
    ...(request.gates ? { gates: request.gates } : {}),
    ...(request.reason ? { reason: request.reason } : {}),
  } as AgentConfirmRequest;
}

export function savePendingConfirm(projectId: string, sessionId: string, value: { summary: string; request?: AgentConfirmRequest }, storage: RWStorage | undefined = defaultStorage(), now = Date.now()): void {
  if (!projectId || !sessionId) return;
  const all = readAll(storage);
  all[sessionKey(projectId, sessionId)] = { summary: value.summary, ...(value.request ? { request: compactConfirmRequest(value.request) } : {}), createdAt: now };
  writeAll(all, storage);
}

export function clearPendingConfirm(projectId: string, sessionId: string, storage: RWStorage | undefined = defaultStorage()): void {
  if (!projectId || !sessionId) return;
  const all = readAll(storage);
  const key = sessionKey(projectId, sessionId);
  if (!(key in all)) return;
  delete all[key];
  writeAll(all, storage);
}

export function readPendingConfirm(projectId: string, sessionId: string, storage: RWStorage | undefined = defaultStorage(), now = Date.now()): StoredPendingConfirm | null {
  if (!projectId || !sessionId) return null;
  const value = readAll(storage)[sessionKey(projectId, sessionId)];
  if (!value || typeof value !== 'object' || typeof value.createdAt !== 'number') return null;
  return now - value.createdAt > PENDING_CONFIRM_TTL_MS ? null : value;
}

/** 卡上的一句话：这一步是什么。 */
export function describeInterruptedConfirm(stored: StoredPendingConfirm, language: 'en' | 'zho'): string {
  const en = language === 'en';
  const gates = stored.request?.gates || [];
  if (gates.length) {
    const models = [...new Set(gates.map(gate => gate.modelLabel).filter(Boolean))].join('、');
    const tasks = gates.reduce((total, gate) => total + Math.max(1, Number(gate.taskCount) || 1), 0);
    return en ? `Run ${gates.length} generation node(s) · ${tasks} task(s)${models ? ` · ${models}` : ''}` : `运行 ${gates.length} 个生成节点 · ${tasks} 个任务${models ? ` · ${models}` : ''}`;
  }
  return stored.summary || stored.request?.reason || stored.request?.command || (en ? 'An action that needed your confirmation' : '一个需要你确认的操作');
}

export type InterruptedCard =
  | { kind: 'ask'; toolCallId: string; form: AgentAskForm }
  | { kind: 'confirm'; toolCallId: string; form: AgentAskForm; stored: StoredPendingConfirm };

export const RESUME_CHOICE = 'resume';
export const DROP_CHOICE = 'drop';

/**
 * 从内核快照的 interrupted + 本机记录重建卡片；对不上就返回 null（不凭空造卡）。
 * 确认卡用同一个提问卡组件渲染（单选：重新发起 / 不用了），不新增视觉语言。
 */
export function restoreInterruptedCard(interrupted: InterruptedToolCallLike | null | undefined, stored: StoredPendingConfirm | null, language: 'en' | 'zho'): InterruptedCard | null {
  if (!interrupted?.toolCallId) return null;
  const en = language === 'en';
  if (interrupted.toolName === 'iris_ask') {
    const args = interrupted.args as unknown as AgentAskSpec & { html?: string };
    // 结构化提问优先；旧的 html 表单契约也能找回。
    const built = Array.isArray(args.questions) && args.questions.length ? buildAgentAskForm(args) : parseAgentAskHtml(String(args.html || ''));
    if (!('form' in built)) return null;
    const note = en ? 'Restored after reload — the agent was waiting for this answer.' : '刷新前 Agent 在等你回答这几个问题（已找回）。';
    return { kind: 'ask', toolCallId: interrupted.toolCallId, form: { ...built.form, context: [note, ...built.form.context] } };
  }
  if (!stored) return null;
  const line = describeInterruptedConfirm(stored, language);
  const spec: AgentAskSpec = {
    title: en ? 'Waiting for your confirmation before the reload' : '刷新前这一步在等你确认',
    context: [line, en ? 'Nothing was run. Choosing "Ask again" makes the agent request it again with a fresh confirmation card.' : '这一步没有执行。选「重新发起」会让 Agent 再请求一次，照常弹出新的确认卡（重新计价）。'],
    questions: [{
      id: 'decision',
      question: en ? 'What should happen with it?' : '这一步怎么处理？',
      type: 'single',
      options: [
        { value: RESUME_CHOICE, label: en ? 'Ask again' : '重新发起', recommended: true },
        { value: DROP_CHOICE, label: en ? 'Drop it' : '不用了' },
      ],
    }],
  } as AgentAskSpec;
  const built = buildAgentAskForm(spec);
  if (!('form' in built)) return null;
  return { kind: 'confirm', toolCallId: interrupted.toolCallId, form: built.form, stored };
}

/** 回答找回的提问：作为新的用户消息发给 Agent。 */
export function interruptedAnswerMessage(form: AgentAskForm, data: Record<string, unknown>, language: 'en' | 'zho'): string {
  const en = language === 'en';
  const lines = form.fields.map(field => {
    const value = data[field.name];
    const text = Array.isArray(value) ? value.join('、') : value === undefined || value === '' ? (en ? '(skipped)' : '（跳过）') : String(value);
    return `- ${field.label}：${text}`;
  });
  return [en ? 'Answers to your question from before the reload:' : '刷新前你问的问题，我的回答：', ...lines].join('\n');
}

export function interruptedResumeMessage(stored: StoredPendingConfirm, language: 'en' | 'zho'): string {
  const line = describeInterruptedConfirm(stored, language);
  return language === 'en'
    ? `Before the reload you were waiting for my confirmation on: ${line}. Please request that step again (show me the confirmation card again).`
    : `刷新前你在等我确认这一步：${line}。请重新发起这一步（再弹一次确认卡给我）。`;
}
