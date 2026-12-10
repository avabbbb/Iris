// LOGO 菜单里的奶蛙团队名单（2026-12-10）：领队 + 这张画布上的会话卡 + 主面板派出去的子 Agent。
// 纯函数，只读 useCanvasAgentStore 的真实状态，不编造成员；编号与任务条 / 团队图同一份（naiwaCanvasMembers + naiwaNumbersFor）。
import type { CanvasAgentLive, CanvasAgentMainRun, CanvasAgentSubRun } from '../../stores/useCanvasAgentStore';
import { naiwaCanvasMembers, naiwaNumbersFor } from '../brand/naiwaTeamModel';
import type { NaiwaTint } from '../brand/naiwaAgentModel';

type Lang = 'en' | 'zho';

export type NaiwaRosterState = 'working' | 'queued' | 'waiting' | 'error' | 'done' | 'idle';

export interface NaiwaRosterMember {
  /** 'naiwa-leader'、会话卡节点 id 或子 Agent id。 */
  id: string;
  kind: 'leader' | 'card' | 'sub';
  name: string;
  tint: NaiwaTint;
  state: NaiwaRosterState;
  /** 一行状态字（在做什么 / 等你 / 已完成）。 */
  status: string;
  /** 角色或任务（子 Agent：总管给的角色 · 意图；会话卡：这一轮的问题）。 */
  role?: string;
  /** 子 Agent 结束时的一句结论 / 出错原因（一行收据，不是第二份对话）。 */
  summary?: string;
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
  const cardIds = Object.keys(input.live).sort().filter(id => belongs(input.live[id].projectId, input.projectId));
  const subIds = Object.keys(input.subs).sort().filter(id => belongs(input.subs[id].projectId, input.projectId));
  // 与 agentRunsFrom 同一套编号：会话卡和子 Agent 一起分号，同一画布不会出现两个同号奶蛙。
  const members = naiwaCanvasMembers([...cardIds, ...subIds], language, input.projectId ? naiwaNumbersFor(input.projectId) : undefined);
  for (const id of cardIds) {
    const live = input.live[id];
    const state = cardState(live);
    if (!state) continue;
    const member = members.get(id)!;
    out.push({ id, kind: 'card', name: member.name, tint: member.tint, state, status: stateLabel(state, live.tool, language), role: clip(live.prompt, 28) });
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
  return out;
}
