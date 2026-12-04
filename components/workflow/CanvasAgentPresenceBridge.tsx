// 画布会话卡 → 奶蛙在场（DESIGN §16.5「画布在场」+ TapNow「<名字> 等你确认」）。
// 真实运行状态只有一份：面板 / 后台运行时写进 useCanvasAgentStore.live（按卡片 id，带 projectId）。
// 这里只把**当前画布**的那几条投影成 useNaiwaPresenceStore 的在场 Agent（站在它正在处理 / 等你确认的节点上），
// 并为每个等确认的 Agent 登记确认卡按钮的处理函数：先不 / 确认 → decideCanvasAgentApproval（与 Drawer 确认卡、卡片上的批准同一入口，
// 不绕过预算门）；改一下 → 在 Drawer 里打开这个会话。不计时、不编造进度；做完的停 2.4s 笑脸后离场。
import { useEffect, useMemo } from 'react';
import { canvasLiveBelongsTo, decideCanvasAgentApproval, stopCanvasAgentRun, useCanvasAgentStore, type CanvasAgentLive } from '../../stores/useCanvasAgentStore';
import { useNaiwaPresenceStore, type NaiwaApprovalAction, type NaiwaPresenceAgent, type NaiwaPresencePeek } from '../../stores/useNaiwaPresenceStore';
import { naiwaCanvasMember } from '../brand/naiwaTeamModel';
import type { NaiwaState } from '../brand/naiwaAgentModel';
import { isAgentSessionNode } from './agentSessionCard';
import { openAgentSessionInDrawer } from './AgentSessionCardNode';
import type { WorkflowNode } from './types';

/** 在场 Agent 的 id：一张会话卡一个。 */
export const canvasPresenceId = (cardId: string) => `card:${cardId}`;
/** 做完后笑脸停多久再离场；出错停久一点（让人看清是谁出错了），详情在会话卡上。 */
export const CANVAS_PRESENCE_DONE_MS = 2400;
export const CANVAS_PRESENCE_ERROR_MS = 6000;
const lingerMs = (state: NaiwaState) => (state === 'done' ? CANVAS_PRESENCE_DONE_MS : state === 'error' ? CANVAS_PRESENCE_ERROR_MS : null);

const shortThought = (text: string | undefined) => {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  return clean ? (clean.length > 12 ? `${clean.slice(0, 11)}…` : clean) : undefined;
};

/** 会话卡的实时投影 → 奶蛙状态；停止了的不在场。 */
export function canvasPresenceState(live: CanvasAgentLive): NaiwaState | null {
  if (live.stopped) return null;
  if (live.approval) return live.approval.ask ? 'asking' : 'approval';
  switch (live.phase) {
    case 'queued': return 'queued';
    case 'running': return live.trace?.thinking?.active && !live.tool ? 'thinking' : 'working';
    case 'error': return 'error';
    case 'done': return 'done';
    default: return null;
  }
}

/** 奶蛙悬停迷你卡（TapNow 逐帧 2026-12-05）：会话标题 + 最近一句（流式回复最后一行 → 这一轮的问题）；不编造。 */
export function canvasPresencePeek(title: string | undefined, live: CanvasAgentLive, zh: boolean): NaiwaPresencePeek {
  const lines = (live.preview || '').split('\n').map(line => line.trim()).filter(Boolean);
  const line = (lines[lines.length - 1] || live.prompt || '').replace(/\s+/g, ' ').trim();
  const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
  return { title: clip((title || '').trim() || (zh ? 'Agent 会话' : 'Agent session'), 28), ...(line ? { line: clip(line, 60) } : {}) };
}

/** 一张会话卡的在场：站在确认落到的节点上，否则站在本轮最新的产物上，否则站在会话卡自己上。卡片不在这张画布上 → null。 */
export function canvasAgentPresenceFrom(input: { projectId: string; cardId: string; live: CanvasAgentLive; nodes: readonly WorkflowNode[]; language: 'en' | 'zho' }): NaiwaPresenceAgent | null {
  const { projectId, cardId, live, nodes, language } = input;
  const zh = language !== 'en';
  const card = nodes.find(node => node.id === cardId);
  if (!card || card.isVisible === false || !isAgentSessionNode(card)) return null;
  if (!canvasLiveBelongsTo(live, projectId, true)) return null;
  const state = canvasPresenceState(live);
  if (!state) return null;
  const onCanvas = (id: string | undefined) => Boolean(id && nodes.some(node => node.id === id && node.isVisible !== false));
  const artifact = [...(live.trace?.artifacts || [])].reverse().find(item => onCanvas(item.nodeId))?.nodeId;
  const targetId = onCanvas(live.approval?.targetNodeId) ? live.approval!.targetNodeId! : artifact || cardId;
  const member = naiwaCanvasMember(cardId, language);
  const approval = live.approval;
  // 费用行原样用确认卡那句（已经写了「预估 …」），不再加前缀。
  const cost = approval?.cost || '';
  return {
    id: canvasPresenceId(cardId),
    canvasId: projectId,
    ...member,
    state,
    target: { nodeId: targetId },
    peek: canvasPresencePeek(card.title, live, zh),
    ...(state === 'working' || state === 'thinking' ? { thought: shortThought(live.tool) } : {}),
    ...(approval ? {
      approval: {
        title: approval.title,
        ...(cost || approval.reason ? { detail: [cost, approval.reason].filter(Boolean).join(' · ') } : {}),
        // 预算门挡住（有节点不能生成 / 超出授权）：卡片上不能批，主按钮改成「去面板看看」（在 Drawer 里看明细、调整）。
        ...(approval.ask ? { ask: true, confirmLabel: zh ? '去回答' : 'Answer' }
          : approval.blocked ? { confirmLabel: zh ? '去面板看看' : 'Review in panel', confirmTone: 'neutral' as const }
            : approval.plan || approval.cost ? { confirmLabel: zh ? '确认生成' : 'Generate' } : {}),
      },
    } : {}),
  };
}

/** 确认卡按钮 → 真实审批流。返回 false = 这次确认已经过期（面板里已处理）。 */
export function decideCanvasPresenceApproval(input: { projectId: string; cardId: string; action: NaiwaApprovalAction }): boolean {
  const live = useCanvasAgentStore.getState().live[input.cardId];
  const approval = live?.approval;
  if (!approval) return false;
  if (input.action === 'revise' || (input.action === 'confirm' && (approval.ask || approval.blocked))) {
    openAgentSessionInDrawer(input.projectId, input.cardId);
    return true;
  }
  return decideCanvasAgentApproval({ cardNodeId: input.cardId, approvalId: approval.id, approved: input.action === 'confirm' });
}

/** 挂在画布工作区里（每张画布一个）：把当前画布的会话卡投影成奶蛙在场，离开画布时收走。 */
export function CanvasAgentPresenceBridge({ projectId, nodes, language = 'zho' }: { projectId: string; nodes: readonly WorkflowNode[]; language?: 'en' | 'zho' }) {
  const live = useCanvasAgentStore(state => state.live);
  const agents = useMemo(() => Object.entries(live).flatMap(([cardId, entry]) => {
    const agent = canvasAgentPresenceFrom({ projectId, cardId, live: entry, nodes, language });
    if (!agent) return [];
    // 做完 / 出错的只停一会儿：已经过了停留时间的不再上场（别的卡片更新时不会让它闪回来）。
    const linger = lingerMs(agent.state);
    if (linger !== null && Date.now() - entry.updatedAt >= linger) return [];
    return [{ cardId, agent, updatedAt: entry.updatedAt }];
  }), [live, nodes, projectId, language]);
  const key = JSON.stringify(agents.map(item => [item.agent, item.updatedAt]));
  useEffect(() => {
    const store = useNaiwaPresenceStore.getState();
    const wanted = new Set(agents.map(item => item.agent.id));
    // 这张画布上不再在场的会话卡：离场（只动自己投影的 card:*，不碰教程 / 其他来源的在场）。
    for (const agent of Object.values(store.agents)) {
      if (agent.id.startsWith('card:') && agent.canvasId === projectId && !wanted.has(agent.id)) store.remove(agent.id);
    }
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    const unregister: Array<() => void> = [];
    for (const { cardId, agent, updatedAt } of agents) {
      const previous = store.agents[agent.id];
      const moved = previous && 'nodeId' in previous.target && 'nodeId' in agent.target && previous.target.nodeId !== agent.target.nodeId;
      // 换目标节点：飞过去（moveTo 自己处理飞行动画）；其余字段整体替换（approval / thought 没了就清掉）。
      store.upsert({ ...agent, approval: agent.approval, thought: agent.thought, ...(moved ? { target: previous.target } : {}) });
      if (moved) store.moveTo(agent.id, agent.target, agent.state);
      const linger = lingerMs(agent.state);
      if (linger !== null) timers.push(setTimeout(() => useNaiwaPresenceStore.getState().remove(agent.id), Math.max(0, linger - (Date.now() - updatedAt))));
      if (agent.approval) unregister.push(store.registerApproval(agent.id, action => decideCanvasPresenceApproval({ projectId, cardId, action })));
      unregister.push(store.registerOpen(agent.id, () => openAgentSessionInDrawer(projectId, cardId)));
      // 迷你卡上的 ◉ 停止（TapNow 卡上第二个图标）：只在还在跑的时候登记，调与会话卡「停止」同一入口。
      if (agent.state === 'working' || agent.state === 'thinking' || agent.state === 'queued') unregister.push(store.registerStop(agent.id, () => { stopCanvasAgentRun(cardId); }));
    }
    return () => { timers.forEach(clearTimeout); unregister.forEach(off => off()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, projectId]);
  // 离开这张画布：收走它的会话卡在场。
  useEffect(() => () => {
    const store = useNaiwaPresenceStore.getState();
    for (const agent of Object.values(store.agents)) if (agent.id.startsWith('card:') && agent.canvasId === projectId) store.remove(agent.id);
  }, [projectId]);
  return null;
}
