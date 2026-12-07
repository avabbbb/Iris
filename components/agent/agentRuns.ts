// 一份 Agent 运行状态（2026-12-08，差距报告 A3 / P1）：主面板这一轮（useCanvasAgentStore.mainRun）+ 画布会话卡（useCanvasAgentStore.live）
// 合成一个 AgentRun 列表，输入框上方的任务条、团队、画布在场读同一份。纯函数：只从真实运行状态推出，不编造成员、进度或花费。
import type { CanvasAgentLive, CanvasAgentMainRun } from '../../stores/useCanvasAgentStore';
import { naiwaCanvasMember, naiwaStateFromCanvasLive } from '../brand/naiwaTeamModel';
import type { NaiwaState, NaiwaTint } from '../brand/naiwaAgentModel';

type Lang = 'en' | 'zho';

export type AgentRunPhase = 'queued' | 'running' | 'waiting' | 'error';

export interface AgentRun {
  /** 'main' 或会话卡节点 id。 */
  id: string;
  kind: 'main' | 'card';
  /** 子 Agent（会话卡）的上级：主面板。 */
  parentId?: string;
  name: string;
  tint: NaiwaTint;
  phase: AgentRunPhase;
  /** 奶蛙渲染件的状态（头像 / 在场共用）。 */
  naiwa: NaiwaState;
  /** 正在做的事：当前工具的显示名。 */
  tool?: string;
  /** 这一轮的任务（用户的问题）。 */
  task?: string;
  cardId?: string;
  targetNodeIds?: string[];
}

const clip = (text: string | undefined, max: number) => {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  return clean ? (clean.length > max ? `${clean.slice(0, max - 1)}…` : clean) : undefined;
};

function cardPhase(live: CanvasAgentLive): AgentRunPhase | null {
  if (live.stopped) return null;
  if (live.approval) return 'waiting';
  if (live.phase === 'queued') return 'queued';
  if (live.phase === 'running') return 'running';
  if (live.phase === 'error') return 'error';
  return null;
}

/**
 * 当前画布上正在活动的 Agent：主面板这一轮在第一个，其后是会话卡（按卡片 id 排序，顺序稳定）。
 * 做完 / 停止的不在列表里；projectId 不同的（别的画布）不算。cardIds 给了就只算这些卡（卡片还在画布上）。
 */
export function agentRunsFrom(input: {
  main: CanvasAgentMainRun | null;
  live: Record<string, CanvasAgentLive>;
  projectId?: string;
  cardIds?: ReadonlySet<string>;
  language?: Lang;
}): AgentRun[] {
  const language: Lang = input.language === 'en' ? 'en' : 'zho';
  const out: AgentRun[] = [];
  const main = input.main;
  if (main && (!input.projectId || !main.projectId || main.projectId === input.projectId)) {
    out.push({
      id: 'main',
      kind: 'main',
      name: language === 'en' ? 'Naiwa' : '奶蛙',
      tint: 'mint',
      phase: main.phase === 'running' ? 'running' : 'waiting',
      naiwa: main.phase === 'running' ? 'working' : main.phase,
      tool: clip(main.tool, 24),
      task: clip(main.prompt, 40),
      targetNodeIds: main.targetNodeIds,
    });
  }
  for (const cardId of Object.keys(input.live).sort()) {
    const live = input.live[cardId];
    if (input.cardIds && !input.cardIds.has(cardId)) continue;
    if (input.projectId && live.projectId && live.projectId !== input.projectId) continue;
    const phase = cardPhase(live);
    const naiwa = naiwaStateFromCanvasLive(live);
    if (!phase || !naiwa) continue;
    const member = naiwaCanvasMember(cardId, language);
    out.push({
      id: cardId,
      kind: 'card',
      parentId: 'main',
      name: member.name,
      tint: member.tint,
      phase,
      naiwa: live.approval?.ask ? 'asking' : naiwa,
      tool: clip(live.tool, 24),
      task: clip(live.prompt, 40),
      cardId,
      targetNodeIds: live.approval?.targetNodeId ? [live.approval.targetNodeId] : undefined,
    });
  }
  return out;
}

/** 一行汇总：「2 在做 · 1 等你」（没有的那项不写；排队算在做）。 */
export function agentRunsSummary(runs: readonly AgentRun[], language: Lang = 'zho'): string {
  const working = runs.filter(run => run.phase === 'running' || run.phase === 'queued').length;
  const waiting = runs.filter(run => run.phase === 'waiting').length;
  const failed = runs.filter(run => run.phase === 'error').length;
  const en = language === 'en';
  return [
    working ? (en ? `${working} working` : `${working} 在做`) : '',
    waiting ? (en ? `${waiting} waiting for you` : `${waiting} 等你`) : '',
    failed ? (en ? `${failed} failed` : `${failed} 出错`) : '',
  ].filter(Boolean).join(' · ');
}

/** 任务条每一行的状态字：等你确认 / 等你回答 / 排队中 / 出错了 / 当前工具（没有就「在做」）。 */
export function agentRunStatus(run: AgentRun, language: Lang = 'zho'): string {
  const en = language === 'en';
  if (run.phase === 'waiting') return run.naiwa === 'asking' ? (en ? 'Waiting for your answer' : '等你回答') : (en ? 'Waiting for approval' : '等你确认');
  if (run.phase === 'queued') return en ? 'Queued' : '排队中';
  if (run.phase === 'error') return en ? 'Failed' : '出错了';
  return run.tool || (en ? 'Working' : '在做');
}
