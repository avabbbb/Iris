// LOGO 菜单里的奶蛙团队名单（2026-12-10）：领队 + 这张画布上的会话卡 + 主面板派出去的子 Agent。
// 纯函数，只读 useCanvasAgentStore 的真实状态，不编造成员；编号与任务条 / 团队图同一份（naiwaCanvasMembers + naiwaNumbersFor）。
import type { CanvasAgentLive, CanvasAgentMainRun, CanvasAgentSubRun } from '../../stores/useCanvasAgentStore';
import { naiwaCanvasMembers, naiwaNumbersFor } from '../brand/naiwaTeamModel';
import type { NaiwaTint } from '../brand/naiwaAgentModel';
import type { ByoaExternalRun } from '../../services/byoaExternalRuns';

type Lang = 'en' | 'zho';

export type NaiwaRosterState = 'working' | 'queued' | 'waiting' | 'error' | 'done' | 'idle';

export interface NaiwaRosterMember {
  /** 'naiwa-leader'、会话卡节点 id、子 Agent id 或外部运行 id（byoa-run-…）。 */
  id: string;
  kind: 'leader' | 'card' | 'sub' | 'external';
  name: string;
  tint: NaiwaTint;
  state: NaiwaRosterState;
  /** 一行状态字（在做什么 / 等你 / 已完成）。 */
  status: string;
  /** 角色或任务（子 Agent：总管给的角色 · 意图；会话卡：这一轮的问题）。 */
  role?: string;
  /** 子 Agent 结束时的一句结论 / 出错原因（一行收据，不是第二份对话）。 */
  summary?: string;
  /** 用户从菜单新增、还没聊过的成员：菜单里可以移除。 */
  removable?: boolean;
  /** 外部成员：失败 / 超时但可能已消耗额度（界面用琥珀小签标出实际用量，不自动重试）。 */
  mayHaveSpent?: boolean;
  /** 外部成员：这次运行本身（用量 / 额度读数），给小签显示「gpt-5.5 · 3.2 万 token」。 */
  externalRun?: Pick<ByoaExternalRun, 'agent' | 'state' | 'mayHaveSpent' | 'usage' | 'rateLimits'>;
}

/** 画布上的一张会话卡（名单要列出空闲的成员，不只是在做 / 做完的）。 */
export interface NaiwaRosterCard {
  id: string;
  title?: string;
  /** 用户从菜单新增、且还没有任何一轮记录。 */
  removable?: boolean;
}

const clip = (text: string | undefined, max: number) => {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  return clean ? (clean.length > max ? `${clean.slice(0, max - 1)}…` : clean) : undefined;
};

const belongs = (entryProjectId: string | undefined, projectId: string | undefined) => !projectId || !entryProjectId || entryProjectId === projectId;

function stateLabel(state: NaiwaRosterState, tool: string | undefined, language: Lang): string {
  const en = language === 'en';
  switch (state) {
    case 'working': return clip(tool, 18) || (en ? 'Working' : '在做');
    case 'queued': return en ? 'Queued' : '排队中';
    case 'waiting': return en ? 'Waiting for you' : '等你';
    case 'error': return en ? 'Failed' : '出错了';
    case 'done': return en ? 'Done' : '已完成';
    default: return en ? 'Idle' : '空闲';
  }
}

function cardState(live: CanvasAgentLive): NaiwaRosterState | null {
  if (live.stopped) return null;
  if (live.approval) return 'waiting';
  if (live.phase === 'queued') return 'queued';
  if (live.phase === 'running') return 'working';
  if (live.phase === 'error') return 'error';
  return 'done';
}

export function naiwaTeamRoster(input: {
  main: CanvasAgentMainRun | null;
  live: Record<string, CanvasAgentLive>;
  subs: Record<string, CanvasAgentSubRun>;
  projectId?: string;
  language?: Lang;
  /** Iris 这次会话派给本机外部 Agent（Codex / Claude Code）的运行，排在奶家人后面，标「外部」。 */
  external?: readonly ByoaExternalRun[];
  /** 这张画布上全部会话卡（给了才会列出空闲成员；不给 = 只列有运行状态的卡）。 */
  cards?: readonly NaiwaRosterCard[];
}): NaiwaRosterMember[] {
  const language: Lang = input.language === 'en' ? 'en' : 'zho';
  const en = language === 'en';
  const main = input.main && belongs(input.main.projectId, input.projectId) ? input.main : null;
  const leaderState: NaiwaRosterState = !main ? 'idle' : main.phase === 'running' ? 'working' : 'waiting';
  const out: NaiwaRosterMember[] = [{
    id: 'naiwa-leader',
    kind: 'leader',
    name: en ? 'Naiwa' : '奶蛙',
    tint: 'mint',
    state: leaderState,
    status: stateLabel(leaderState, main?.tool, language),
    role: en ? 'Lead' : '领队',
  }];
  const cardInfo = new Map((input.cards || []).map(card => [card.id, card]));
  const liveIds = Object.keys(input.live).filter(id => belongs(input.live[id].projectId, input.projectId))
    // 给了画布卡片清单时，只算还在这张画布上的卡。
    .filter(id => !input.cards || cardInfo.has(id));
  const cardIds = [...new Set([...liveIds, ...cardInfo.keys()])].sort();
  const subIds = Object.keys(input.subs).sort().filter(id => belongs(input.subs[id].projectId, input.projectId));
  // 与 agentRunsFrom 同一套编号：会话卡和子 Agent 一起分号，同一画布不会出现两个同号奶蛙。
  const members = naiwaCanvasMembers([...cardIds, ...subIds], language, input.projectId ? naiwaNumbersFor(input.projectId) : undefined);
  for (const id of cardIds) {
    const live = input.live[id] as CanvasAgentLive | undefined;
    const card = cardInfo.get(id);
    // 没有运行状态（还没聊过 / 刷新后）或已停止：画布上还在的卡算空闲成员；不在清单里的照旧不列。
    const state = (live ? cardState(live) : null) ?? (card ? 'idle' : null);
    if (!state) continue;
    const member = members.get(id)!;
    out.push({
      id,
      kind: 'card',
      name: member.name,
      tint: member.tint,
      state,
      status: stateLabel(state, live?.tool, language),
      role: clip((live && !live.stopped ? live.prompt : undefined) || card?.title, 28),
      ...(state === 'idle' && card?.removable ? { removable: true } : {}),
    });
  }
  for (const id of subIds) {
    const sub = input.subs[id];
    const state: NaiwaRosterState = sub.phase === 'running' ? 'working' : sub.phase === 'waiting' ? 'waiting' : sub.phase === 'error' ? 'error' : 'done';
    const member = members.get(id)!;
    out.push({
      id,
      kind: 'sub',
      name: member.name,
      tint: member.tint,
      state,
      status: stateLabel(state, sub.tool, language),
      role: clip([sub.role, sub.intent].filter(Boolean).join(' · '), 40),
      ...(sub.summary ? { summary: clip(sub.summary, 160) } : {}),
    });
  }
  // 外部成员（BYOA 路线 C 第 ③ 步）：不分奶蛙编号、不用奶家人形象，名字直接是工具名 + 「外部」。
  for (const run of input.external || []) {
    if (!belongs(run.projectId, input.projectId)) continue;
    const state: NaiwaRosterState = run.state === 'working' ? 'working' : run.state === 'error' ? 'error' : 'done';
    const tool = run.agent === 'codex' ? 'Codex' : 'Claude Code';
    out.push({
      id: run.id,
      kind: 'external',
      name: en ? `${tool} (external)` : `${tool}（外部）`,
      tint: 'sky',
      state,
      status: stateLabel(state, undefined, language),
      role: clip(run.prompt, 40),
      ...(run.summary ? { summary: clip(run.summary, 160) } : {}),
      ...(state === 'error' && run.mayHaveSpent ? { mayHaveSpent: true } : {}),
      ...(state !== 'working' ? { externalRun: { agent: run.agent, state: run.state, mayHaveSpent: run.mayHaveSpent, usage: run.usage, rateLimits: run.rateLimits } } : {}),
    });
  }
  return out;
}
