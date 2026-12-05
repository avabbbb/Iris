// 多 Agent 派活（2026-12-05 v2，TapNow 录屏没有多 Agent 的参考帧，按它单个小人的动作语言推出来）：
// 戴王冠的领队奶蛙想一下 → 一位位家人从它脚边生出来（160ms，scale .6→1）→ 白色点线交接 → 飞到各自的节点（520ms 弹簧，不牵线：用户 2026-12-05「不用那个线吧」）→
// 同时干活（蛇形描边 / 骨架微光，各画各的）→ 干完飞回领队身上（520ms）→ 缩回离场（120ms）。
// 只写 useNaiwaPresenceStore（显示层），不碰节点、不编造进度；谁来驱动由调用方决定（/naiwa 预览页、教程脚本、将来的真实子 Agent）。
// 减弱动效：时间线照走（状态仍然对），但飞行 / 生出 / 缩回都由 CSS 关掉，只剩透明度。
import { NAIWA_MOVE_MS, useNaiwaPresenceStore, type NaiwaPresenceAgent } from '../../stores/useNaiwaPresenceStore';

export interface NaiwaFamilyJob {
  id: string;
  name: string;
  tint: NaiwaPresenceAgent['tint'];
  character?: NaiwaPresenceAgent['character'];
  nodeId: string;
  thought?: string | string[];
}

/** 一位家人从领队身上生出来到起飞之间的停顿（交接点线先亮）。 */
export const NAIWA_SPAWN_MS = 160;
export const NAIWA_DISPATCH_HANDOFF_MS = 220;
/** 相邻两位家人出发的间隔（一位一位交，不同时蹦出来）。 */
export const NAIWA_DISPATCH_STAGGER_MS = 240;
export const NAIWA_DESPAWN_MS = 120;

type Timer = ReturnType<typeof setTimeout>;
const timers = new Map<string, Timer[]>();
const later = (leaderId: string, ms: number, run: () => void) => {
  const list = timers.get(leaderId) || [];
  list.push(setTimeout(run, ms));
  timers.set(leaderId, list);
};

/** 取消一位领队还没走完的派活 / 收回时间线（不移除已经在场的家人）。 */
export function cancelNaiwaFamily(leaderId: string) {
  (timers.get(leaderId) || []).forEach(clearTimeout);
  timers.delete(leaderId);
}

/** 领队把 jobs 一件件派给家人；返回全部到位的时间（ms）。领队不在场时什么也不做，返回 0。 */
export function dispatchNaiwaFamily(leaderId: string, jobs: readonly NaiwaFamilyJob[]): number {
  const store = useNaiwaPresenceStore.getState();
  const leader = store.agents[leaderId];
  if (!leader) return 0;
  cancelNaiwaFamily(leaderId);
  store.patch(leaderId, { leader: true, state: 'thinking', thought: leader.thought ?? '分给家人' });
  jobs.forEach((job, index) => {
    const at = index * NAIWA_DISPATCH_STAGGER_MS;
    later(leaderId, at, () => {
      const live = useNaiwaPresenceStore.getState();
      const lead = live.agents[leaderId];
      if (!lead) return;
      live.upsert({ id: job.id, canvasId: lead.canvasId, name: job.name, tint: job.tint, character: job.character, state: 'idle', target: lead.target, familyOf: leaderId, spawned: true, leaving: false, thought: job.thought });
      live.handoff(leaderId, job.id);
    });
    later(leaderId, at + NAIWA_SPAWN_MS + NAIWA_DISPATCH_HANDOFF_MS, () => {
      useNaiwaPresenceStore.getState().moveTo(job.id, { nodeId: job.nodeId }, 'working');
    });
  });
  const done = (jobs.length - 1) * NAIWA_DISPATCH_STAGGER_MS + NAIWA_SPAWN_MS + NAIWA_DISPATCH_HANDOFF_MS + NAIWA_MOVE_MS;
  later(leaderId, Math.max(0, done - NAIWA_MOVE_MS), () => useNaiwaPresenceStore.getState().patch(leaderId, { state: 'working', thought: undefined }));
  return done;
}

/** 收回：领队派出去的家人一位位飞回领队身上，缩回离场。返回全部离场的时间（ms）。 */
export function recallNaiwaFamily(leaderId: string): number {
  const store = useNaiwaPresenceStore.getState();
  const leader = store.agents[leaderId];
  if (!leader) return 0;
  const family = Object.values(store.agents).filter(agent => agent.familyOf === leaderId);
  family.forEach((agent, index) => {
    const at = index * (NAIWA_DISPATCH_STAGGER_MS / 2);
    later(leaderId, at, () => {
      const live = useNaiwaPresenceStore.getState();
      const lead = live.agents[leaderId];
      if (!lead || !live.agents[agent.id]) return;
      live.patch(agent.id, { thought: undefined });
      live.moveTo(agent.id, lead.target, 'done');
    });
    later(leaderId, at + NAIWA_MOVE_MS, () => useNaiwaPresenceStore.getState().patch(agent.id, { leaving: true }));
    later(leaderId, at + NAIWA_MOVE_MS + NAIWA_DESPAWN_MS, () => useNaiwaPresenceStore.getState().remove(agent.id));
  });
  const end = family.length ? (family.length - 1) * (NAIWA_DISPATCH_STAGGER_MS / 2) + NAIWA_MOVE_MS + NAIWA_DESPAWN_MS : 0;
  later(leaderId, end, () => useNaiwaPresenceStore.getState().patch(leaderId, { state: 'done' }));
  return end;
}
