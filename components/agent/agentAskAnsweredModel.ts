// 提问卡答完折成一行（2026-12-08，差距报告 B3 · P2）：从一次 iris_ask 工具调用的参数（questions）和结果（data）
// 配出「问题 → 你的回答」。纯函数，只读真实的工具参数与结果，不编造。
import type { WorkflowAgentDisplayMessage } from '../../services/agentDisplayTypes';
import { AGENT_ASK_SKIPPED } from './agentAskForm';

export interface AskAnswerPair {
  question: string;
  answer: string;
  skipped?: boolean;
}

const record = (value: unknown): Record<string, unknown> | undefined => {
  if (typeof value === 'string') {
    try { return record(JSON.parse(value)); } catch { return undefined; }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
};

function resultData(tool: WorkflowAgentDisplayMessage): Record<string, unknown> | undefined {
  const detail = record(tool.detail);
  const details = record(detail?.details) || detail;
  const fromDetails = record(details?.data);
  if (fromDetails) return fromDetails;
  const content = Array.isArray(detail?.content) ? detail!.content as Array<{ text?: unknown }> : [];
  const text = content.map(item => (typeof item?.text === 'string' ? item.text : '')).join('') || (typeof tool.text === 'string' ? tool.text : '');
  return record(record(text)?.data);
}

/** 一次已完成的 iris_ask → 问答对（按提问顺序）；不是 iris_ask、没完成或没有回答时为空。 */
export function askAnswerPairs(tool: WorkflowAgentDisplayMessage, language: 'en' | 'zho' = 'zho'): AskAnswerPair[] {
  if (tool.toolName !== 'iris_ask' || tool.status !== 'success') return [];
  const data = resultData(tool);
  if (!data) return [];
  const args = record(tool.args);
  const questions = Array.isArray(args?.questions) ? args!.questions as Array<{ id?: unknown; question?: unknown }> : [];
  const asked = new Map(questions.map(item => [String(item?.id ?? ''), String(item?.question ?? '').trim()]));
  const order = [...asked.keys()].filter(id => id in data);
  const ids = [...order, ...Object.keys(data).filter(id => !asked.has(id))];
  return ids.flatMap(id => {
    const value = data[id];
    const answer = Array.isArray(value) ? value.map(String).filter(Boolean).join(' / ') : String(value ?? '').trim();
    if (!answer) return [];
    const skipped = answer === AGENT_ASK_SKIPPED;
    return [{ question: asked.get(id) || id, answer: skipped ? (language === 'en' ? 'Skipped' : '跳过') : answer, ...(skipped ? { skipped: true } : {}) }];
  });
}
