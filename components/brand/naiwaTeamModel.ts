// 奶家人团队的数据层（NaiwaTeam 的输入，DESIGN §16.5「团队图」）：只从真实运行状态推出，不编造成员、不编造状态。
// 领队 = 对话面板里的主 Agent（奶蛙）；家人 = 画布上正在活动的 Agent 会话卡（useCanvasAgentStore.live，按卡片 id 稳定取家人与身份色）。
import { NAIWA_TINTS, naiwaTintFor } from './naiwaAgentModel';
import type { NaiwaState } from '../../types/naiwa';
import type { NaiwaTeamMember } from './NaiwaTeam';

/** useCanvasAgentStore 里 CanvasAgentLive 的最小形状（只读这几个字段，避免 brand 依赖 store）。 */
export interface NaiwaCanvasLiveLike {
  phase: 'queued' | 'running' | 'done' | 'error';
  approval?: unknown;
  stopped?: boolean;
  tool?: string;
  prompt?: string;
}

/** 会话卡的实时阶段 → 奶蛙状态；不在活动中的（做完、已停止）返回 null，不进团队。 */
export function naiwaStateFromCanvasLive(live: NaiwaCanvasLiveLike): NaiwaState | null {
  if (live.stopped) return null;
  if (live.approval) return 'approval';
  switch (live.phase) {
    case 'queued': return 'queued';
    case 'running': return 'working';
    case 'error': return 'error';
    default: return null;
  }
}

const shortRole = (text: string | undefined) => {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  return clean.length > 10 ? `${clean.slice(0, 9)}…` : clean || undefined;
};

/**
 * 画布上活动中的 Agent 会话卡 → 团队成员（按卡片 id 排序，顺序稳定）。
 * 领队奶蛙用 mint，所以家人跳过 mint（不会出现第二只奶蛙）。
 */
export function naiwaTeamMembersFromCanvasLive(live: Record<string, NaiwaCanvasLiveLike>, language: 'en' | 'zho' = 'zho'): NaiwaTeamMember[] {
  const members = naiwaCanvasMembers(Object.keys(live), language);
  return Object.keys(live).sort().flatMap(cardId => {
    const state = naiwaStateFromCanvasLive(live[cardId]);
    if (!state) return [];
    return [{ id: cardId, ...members.get(cardId)!, state, role: shortRole(live[cardId].tool || live[cardId].prompt) }];
  });
}

/**
 * 一张画布会话卡是几号奶蛙（按卡片 id 稳定取身份色；跳过 mint，mint 只给领队）。团队图、在场、任务条共用，名字和颜色一致。
 * 2026-12-08（差距报告 B5）：不再换成别的家人角色——同一只原画奶蛙，靠身份色细环 + 「奶蛙 N 号」区分（N = 身份色序号 + 1）。
 */
export function naiwaCanvasMember(cardId: string, language: 'en' | 'zho' = 'zho') {
  let tint = naiwaTintFor(cardId);
  if (tint === 'mint') tint = 'sky';
  const number = NAIWA_TINTS.indexOf(tint) + 1;
  const name = language === 'en' ? `Naiwa ${number}` : `奶蛙 ${number} 号`;
  return { name, tint, character: 'naiwa' as const };
}

/**
 * 一张画布上所有会话卡的编号（2026-12-08，差距报告 A3 小缺口）：身份色仍按卡片 id 哈希（与在场、头像一致），
 * 但两张卡哈希到同一个颜色时不再都叫「奶蛙 3 号」——按卡片 id 排序依次分配，先拿自己颜色对应的号，
 * 被占了就拿最小的空号（从 2 起，1 号 / mint 留给领队）。同一组卡片结果不变，所以任务条、节点标记、团队图叫法一致。
 * 传入的应是这张画布上的全部会话卡（包括做完的），号码才不会随别的卡开始 / 结束而跳。
 */
export function naiwaCanvasMembers(cardIds: Iterable<string>, language: 'en' | 'zho' = 'zho'): Map<string, { name: string; tint: ReturnType<typeof naiwaTintFor>; character: 'naiwa'; number: number }> {
  const out = new Map<string, { name: string; tint: ReturnType<typeof naiwaTintFor>; character: 'naiwa'; number: number }>();
  const taken = new Set<number>();
  for (const cardId of [...new Set(cardIds)].sort()) {
    const base = naiwaCanvasMember(cardId, language);
    let number = NAIWA_TINTS.indexOf(base.tint) + 1;
    if (taken.has(number)) {
      number = 2;
      while (taken.has(number)) number += 1;
    }
    taken.add(number);
    out.set(cardId, { ...base, number, name: language === 'en' ? `Naiwa ${number}` : `奶蛙 ${number} 号` });
  }
  return out;
}

/** 领队（主 Agent 奶蛙）。 */
export function naiwaTeamLeader(state: NaiwaState, language: 'en' | 'zho' = 'zho'): NaiwaTeamMember {
  return { id: 'naiwa-leader', name: language === 'en' ? 'Naiwa' : '奶蛙', tint: 'mint', character: 'naiwa', state };
}
