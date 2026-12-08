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
 * 传入 `assigned`（naiwaNumbersFor(projectId)）时号码按会话固定：删掉一张同色卡，其他卡的号不变；空出来的号留给之后的新卡。
 */
export function naiwaCanvasMembers(
  cardIds: Iterable<string>,
  language: 'en' | 'zho' = 'zho',
  /** 本会话已经发过的号（卡片 id → 号码）。给了就先尊重旧号，新卡的号也写回去；不给就是纯函数。 */
  assigned?: Map<string, number>,
): Map<string, { name: string; tint: ReturnType<typeof naiwaTintFor>; character: 'naiwa'; number: number }> {
  const out = new Map<string, { name: string; tint: ReturnType<typeof naiwaTintFor>; character: 'naiwa'; number: number }>();
  const taken = new Set<number>();
  const ids = [...new Set(cardIds)].sort();
  const put = (cardId: string, number: number) => {
    taken.add(number);
    assigned?.set(cardId, number);
    out.set(cardId, { ...naiwaCanvasMember(cardId, language), number, name: language === 'en' ? `Naiwa ${number}` : `奶蛙 ${number} 号` });
  };
  // 先给已经发过号的卡：号码不随别的卡删除 / 做完而变（2026-12-08，差距报告 · P5「编号稳定」）。
  for (const cardId of ids) {
    const kept = assigned?.get(cardId);
    if (kept !== undefined && !taken.has(kept)) put(cardId, kept);
  }
  // 再给新卡：先拿身份色对应的号，被占了拿最小的空号（从 2 起，1 号 / mint 留给领队）。
  for (const cardId of ids) {
    if (out.has(cardId)) continue;
    let number = NAIWA_TINTS.indexOf(naiwaCanvasMember(cardId, language).tint) + 1;
    if (taken.has(number)) {
      number = 2;
      while (taken.has(number)) number += 1;
    }
    put(cardId, number);
  }
  return out;
}

/** 每张画布一份本会话的发号记录（只在内存里：刷新页面后重新按 id 分配）。 */
const naiwaNumberBook = new Map<string, Map<string, number>>();

/** 这张画布（projectId）本会话的发号记录；任务条、节点标记、完成提醒共用同一份，所以叫法一致。 */
export function naiwaNumbersFor(projectId: string): Map<string, number> {
  let book = naiwaNumberBook.get(projectId);
  if (!book) {
    book = new Map();
    naiwaNumberBook.set(projectId, book);
  }
  return book;
}

/** 测试用：清空发号记录。 */
export function resetNaiwaNumbers(): void {
  naiwaNumberBook.clear();
}

/** 领队（主 Agent 奶蛙）。 */
export function naiwaTeamLeader(state: NaiwaState, language: 'en' | 'zho' = 'zho'): NaiwaTeamMember {
  return { id: 'naiwa-leader', name: language === 'en' ? 'Naiwa' : '奶蛙', tint: 'mint', character: 'naiwa', state };
}
