// 一份 Agent 运行状态（2026-12-08，差距报告 A3 / P1）：主面板这一轮（useCanvasAgentStore.mainRun）+ 画布会话卡（useCanvasAgentStore.live）
// 合成一个 AgentRun 列表，输入框上方的任务条、团队、画布在场读同一份。纯函数：只从真实运行状态推出，不编造成员、进度或花费。
import type { CanvasAgentLive, CanvasAgentMainRun, CanvasAgentSubRun } from '../../stores/useCanvasAgentStore';
import { naiwaCanvasMembers, naiwaNumbersFor, naiwaStateFromCanvasLive } from '../brand/naiwaTeamModel';
import type { NaiwaState, NaiwaTint } from '../brand/naiwaAgentModel';

type Lang = 'en' | 'zho';

export type AgentRunPhase = 'queued' | 'running' | 'waiting' | 'error';

export interface AgentRun {
  /** 'main' 或会话卡节点 id。 */
  id: string;
  kind: 'main' | 'card' | 'sub';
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
  /** 主面板派出去的子 Agent（iris_delegate_subagent）。 */
  subs?: Record<string, CanvasAgentSubRun>;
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
  // 编号在这张画布的全部会话卡里分配（包括做完的），哈希撞色也不会出现两个同号奶蛙。
  const onCanvas = Object.keys(input.live).sort().filter(cardId => {
    if (input.cardIds && !input.cardIds.has(cardId)) return false;
    const live = input.live[cardId];
    return !(input.projectId && live.projectId && live.projectId !== input.projectId);
  });
  // 子 Agent 和会话卡共用一套编号（同一画布上不会出现两个同号奶蛙）。
  const subIds = Object.keys(input.subs || {}).sort().filter(id => {
    const sub = input.subs![id];
    return !(input.projectId && sub.projectId && sub.projectId !== input.projectId);
  });
  // 有 projectId 时用这张画布本会话的发号记录：删掉一张同色卡后，别的卡号码不变（P5）。
  const book = input.projectId ? naiwaNumbersFor(input.projectId) : undefined;
  // 名单里已经发过号、还在画布上的空闲成员也参与分号（2026-12-15）：新跑起来的卡不会和它们撞号。
  const idleNumbered = book && input.cardIds ? [...book.keys()].filter(id => input.cardIds!.has(id)) : [];
  const members = naiwaCanvasMembers([...onCanvas, ...subIds, ...idleNumbered], language, book);
  for (const cardId of onCanvas) {
    const live = input.live[cardId];
    const phase = cardPhase(live);
    const naiwa = naiwaStateFromCanvasLive(live);
    if (!phase || !naiwa) continue;
    const member = members.get(cardId)!;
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
      targetNodeIds: live.approval?.targetNodeId ? [live.approval.targetNodeId] : live.targetNodeIds?.length ? live.targetNodeIds : undefined,
    });
  }
  for (const id of subIds) {
    const sub = input.subs![id];
    // 做完的子 Agent 不占任务条（结论已经回到主对话的工具收据里）；出错的留着，让用户看到。
    if (sub.phase === 'done' || sub.phase === 'stopped') continue;
    const member = members.get(id)!;
    const phase: AgentRunPhase = sub.phase === 'waiting' ? 'waiting' : sub.phase === 'error' ? 'error' : 'running';
    out.push({
      id,
      kind: 'sub',
      parentId: 'main',
      name: member.name,
      tint: member.tint,
      phase,
      naiwa: phase === 'waiting' ? 'approval' : phase === 'error' ? 'error' : 'working',
      tool: clip(sub.tool, 24),
      task: clip(`${sub.role} · ${sub.intent}`, 40),
      ...(sub.targetNodeIds?.length ? { targetNodeIds: sub.targetNodeIds } : {}),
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
  if (run.tool) return run.tool;
  // 主面板这一轮在两批工具之间：模型在想下一步，写「思考中」而不是上一批的完成数（2026-12-15）。
  if (run.kind === 'main') return en ? 'Thinking' : '思考中';
  return en ? 'Working' : '在做';
}

/** 节点上的 Agent 标记（2026-12-08，差距报告 A3 · P1；参考 TapNow2 00:25：节点标题旁直接挂「生成中」）。 */
export interface AgentNodeBadge {
  kind: 'generating' | 'waiting';
  /** 哪个 Agent（任务条上同一个名字）；认不出是哪一个时为「Agent」。 */
  name: string;
  tint: NaiwaTint;
}

/**
 * 某个节点该不该挂 Agent 标记，只看真实信号：
 * - 生成中：节点正在生成（status = loading），并且有 AgentRun 的目标节点是它，或者它最近一次改动来自 Agent（presence）。
 *   用户自己点的生成不挂（那是普通的「生成中」）。
 * - 等你确认：有 AgentRun 正在等你批准，而它要动的就是这个节点。
 */
export function agentNodeBadgeFor(
  nodeId: string,
  runs: readonly AgentRun[],
  node: { status?: string; presenceActor?: string },
): AgentNodeBadge | null {
  const run = runs.find(item => item.targetNodeIds?.includes(nodeId));
  if (node.status === 'loading') {
    if (run) return { kind: 'generating', name: run.name, tint: run.tint };
    if (node.presenceActor === 'agent') return { kind: 'generating', name: 'Agent', tint: 'mint' };
    return null;
  }
  if (run && run.phase === 'waiting') return { kind: 'waiting', name: run.name, tint: run.tint };
  return null;
}

/** 标记的字：「奶蛙 2 号 · 生成中」/「奶蛙 3 号 · 等你确认」。 */
export function agentNodeBadgeText(badge: AgentNodeBadge, language: Lang = 'zho'): string {
  const en = language === 'en';
  const what = badge.kind === 'generating' ? (en ? 'Generating' : '生成中') : (en ? 'Waiting for approval' : '等你确认');
  return `${badge.name} · ${what}`;
}
