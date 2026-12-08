// 奶蛙 N 号按会话固定（2026-12-08，差距报告 · P5）：删掉一张同色卡后，其他卡的号码不变；空出来的号留给之后的新卡。
import { beforeEach, describe, expect, it } from 'vitest';
import { naiwaCanvasMembers, naiwaNumbersFor, resetNaiwaNumbers } from '../components/brand/naiwaTeamModel';
import { agentRunsFrom } from '../components/agent/agentRuns';

const number = (members: ReturnType<typeof naiwaCanvasMembers>, id: string) => members.get(id)!.number;

describe('stable 奶蛙 N 号', () => {
  beforeEach(() => resetNaiwaNumbers());

  it('without a book the numbering is pure and can shift when a same-colour card goes away', () => {
    // card-2 / card-8 / card-11 哈希到同一个身份色 sky
    const all = naiwaCanvasMembers(['card-2', 'card-8', 'card-11']);
    const after = naiwaCanvasMembers(['card-2', 'card-8']);
    expect(number(all, 'card-2')).not.toBe(number(after, 'card-2'));
  });

  it('with the session book a card keeps its number after another card is deleted', () => {
    const book = naiwaNumbersFor('p1');
    const all = naiwaCanvasMembers(['card-2', 'card-8', 'card-11'], 'zho', book);
    const after = naiwaCanvasMembers(['card-2', 'card-8'], 'zho', book);
    expect(number(after, 'card-2')).toBe(number(all, 'card-2'));
    expect(number(after, 'card-8')).toBe(number(all, 'card-8'));
    expect(after.get('card-2')!.name).toBe(all.get('card-2')!.name);
    // 新卡可以用空出来的号，但不会和还在的卡撞号
    const next = naiwaCanvasMembers(['card-2', 'card-8', 'card-20'], 'zho', book);
    const numbers = [...next.values()].map(member => member.number);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(number(next, 'card-2')).toBe(number(all, 'card-2'));
  });

  it('books are per canvas, and the task strip uses them', () => {
    const live = (ids: string[]) => Object.fromEntries(ids.map(id => [id, { projectId: 'p2', phase: 'running' as const, preview: '', tool: '读取画布', prompt: '示例', updatedAt: 0 }]));
    const first = agentRunsFrom({ main: null, live: live(['card-2', 'card-8', 'card-11']), projectId: 'p2' });
    const second = agentRunsFrom({ main: null, live: live(['card-2', 'card-8']), projectId: 'p2' });
    expect(second.find(run => run.id === 'card-2')!.name).toBe(first.find(run => run.id === 'card-2')!.name);
    expect(second.find(run => run.id === 'card-8')!.name).toBe(first.find(run => run.id === 'card-8')!.name);
    expect(naiwaNumbersFor('p3').size).toBe(0);
  });
});
