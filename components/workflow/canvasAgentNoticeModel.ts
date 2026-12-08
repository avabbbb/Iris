// 画布完成提醒（2026-12-08，超级 Agent 差距报告 B8 · P4；参考 TapNow2 01:41「已修改 … 知道了」）：
// 会话卡这一轮做完 / 出错，或者开始等你确认 / 回答，而你没在看它（对话页没开着这个会话）时，画布右上角轻轻提醒一条。
// 纯函数：只看 useCanvasAgentStore.live 的前后两次真实状态，不编造进度、不做实时缩略图（没有画面来源）。
import type { CanvasAgentLive } from '../../stores/useCanvasAgentStore';
import type { NaiwaState, NaiwaTint } from '../brand/naiwaAgentModel';
import { naiwaCanvasMember } from '../brand/naiwaTeamModel';

export type CanvasAgentNoticeKind = 'done' | 'waiting' | 'asking' | 'error';

export interface CanvasAgentNotice {
  /** 同一张卡片同一件事只提醒一次：done:<completedKey> / wait:<approvalId> / error:<updatedAt>。 */
  key: string;
  cardId: string;
  kind: CanvasAgentNoticeKind;
  /** 奶蛙 N 号（与任务条、在场同一个名字）。 */
  name: string;
  tint: NaiwaTint;
  /** 会话卡标题。 */
  title: string;
  /** 一句话：确认卡标题 / 回复最后一行 / 出错原因；没有就不写。 */
  line?: string;
  /** 「去看看」定位到哪个节点：确认落到的节点 / 本轮最新产物 / 会话卡自己。 */
  targetNodeId: string;
}

const clip = (text: string | undefined, max: number) => {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  return clean ? (clean.length > max ? `${clean.slice(0, max - 1)}…` : clean) : undefined;
};

const wasRunning = (live: CanvasAgentLive | undefined) => Boolean(live && !live.stopped && (live.phase === 'running' || live.phase === 'queued'));

/**
 * 用户在不在看这张卡：对话页开着、而且这一轮在面板里跑（面板显示的就是这个会话）= 在看。
 * 后台运行时（canvasSessionRunners）跑的卡，对话页开着也不一定是这个会话，所以仍提醒。
 */
export function isWatchingCard(live: CanvasAgentLive, drawerOpen: boolean): boolean {
  return drawerOpen && !live.background;
}

/**
 * 前后两次状态 → 该不该提醒。只在「变化的那一下」提醒：刷新后已经是 done 的旧一轮不会再弹。
 * - 等你确认 / 回答：出现了一个新的确认（id 变了）。
 * - 做完了：上一次在跑，这一次 done，有 completedKey 且还没看过（seen）。
 * - 出错了：上一次在跑，这一次 error。
 * 停止的（用户自己按了停止）不提醒。
 */
export function canvasAgentNoticeFor(input: {
  cardId: string;
  previous: CanvasAgentLive | undefined;
  live: CanvasAgentLive;
  title?: string;
  /** 这张画布上可见节点的 id。 */
  nodeIds: ReadonlySet<string>;
  seen?: string;
  drawerOpen: boolean;
  language?: 'en' | 'zho';
  /** 任务条上的同一个名字（naiwaCanvasMembers 按整张画布分配，不重号）；缺省按卡片 id 单独取。 */
  member?: { name: string; tint: NaiwaTint };
}): CanvasAgentNotice | null {
  const { cardId, previous, live, nodeIds } = input;
  const language = input.language === 'en' ? 'en' : 'zho';
  if (live.stopped || !nodeIds.has(cardId)) return null;
  if (isWatchingCard(live, input.drawerOpen)) return null;
  const member = input.member || naiwaCanvasMember(cardId, language);
  const title = clip(input.title, 28) || (language === 'en' ? 'Agent session' : 'Agent 会话');
  const base = { cardId, name: member.name, tint: member.tint, title };
  const artifact = [...(live.trace?.artifacts || [])].reverse().find(item => nodeIds.has(item.nodeId))?.nodeId;
  if (live.approval) {
    if (previous?.approval?.id === live.approval.id) return null;
    const target = live.approval.targetNodeId && nodeIds.has(live.approval.targetNodeId) ? live.approval.targetNodeId : cardId;
    const line = clip(live.approval.title, 48);
    return { ...base, key: `wait:${live.approval.id}`, kind: live.approval.ask ? 'asking' : 'waiting', ...(line ? { line } : {}), targetNodeId: target };
  }
  if (!wasRunning(previous)) return null;
  if (live.phase === 'done') {
    if (!live.completedKey || input.seen === live.completedKey) return null;
    const lines = (live.preview || '').split('\n').map(item => item.trim()).filter(Boolean);
    const line = clip(lines[lines.length - 1], 48);
    return { ...base, key: `done:${live.completedKey}`, kind: 'done', ...(line ? { line } : {}), targetNodeId: artifact || cardId };
  }
  if (live.phase === 'error') {
    const line = clip(live.error, 48);
    return { ...base, key: `error:${live.completedKey || live.updatedAt}`, kind: 'error', ...(line ? { line } : {}), targetNodeId: cardId };
  }
  return null;
}

/** 已经弹出的提醒还成不成立：确认被处理了 / 那一轮在对话页里看过了 / 卡片又开始跑或被删 → 收走。 */
export function canvasAgentNoticeStillValid(notice: CanvasAgentNotice, live: CanvasAgentLive | undefined, seen: string | undefined, drawerOpen: boolean): boolean {
  if (!live || live.stopped) return false;
  if (isWatchingCard(live, drawerOpen)) return false;
  if (notice.kind === 'waiting' || notice.kind === 'asking') return `wait:${live.approval?.id}` === notice.key;
  if (notice.kind === 'done') return live.phase === 'done' && `done:${live.completedKey}` === notice.key && seen !== live.completedKey;
  return live.phase === 'error';
}

/** 提醒的动词：做完了 / 等你确认 / 在问你问题 / 出错了。 */
export function canvasAgentNoticeVerb(kind: CanvasAgentNoticeKind, language: 'en' | 'zho' = 'zho'): string {
  const en = language === 'en';
  switch (kind) {
    case 'done': return en ? 'finished' : '做完了';
    case 'waiting': return en ? 'is waiting for your approval' : '等你确认';
    case 'asking': return en ? 'has a question for you' : '在问你问题';
    default: return en ? 'ran into an error' : '出错了';
  }
}

/** 奶蛙脸的表情。 */
export function canvasAgentNoticeFace(kind: CanvasAgentNoticeKind): NaiwaState {
  return kind === 'done' ? 'done' : kind === 'error' ? 'error' : kind === 'asking' ? 'asking' : 'approval';
}

/** 做完了的提醒多久自己收走（等你的不自动收：事情还没办完）。 */
export const CANVAS_AGENT_NOTICE_DONE_MS = 12000;
/** 最多同时显示几条（新的在上）。 */
export const CANVAS_AGENT_NOTICE_MAX = 3;
