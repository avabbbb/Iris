// 守卫（2026-12-08，差距报告 A2 / A3 · P1）：主面板这一轮 + 画布会话卡合成一份 AgentRun；输入框上方的任务条一行一个，汇总可点折叠。
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { agentRunStatus, agentRunsFrom, agentRunsSummary } from '../components/agent/agentRuns';
import { AgentRunStrip } from '../components/agent/AgentRunStrip';
import { useCanvasAgentStore } from '../stores/useCanvasAgentStore';

const live = {
  'card-b': { phase: 'running' as const, preview: '', tool: '生成图片', prompt: '三版 logo', updatedAt: 0 },
  'card-c': { phase: 'running' as const, preview: '', prompt: '第 3 镜改雨天', approval: { id: 'ap', title: '生成 1 张图', targetNodeId: 'n3' }, updatedAt: 0 },
  'card-x': { phase: 'done' as const, preview: '', updatedAt: 0 },
  'card-s': { phase: 'running' as const, preview: '', stopped: true, updatedAt: 0 },
  'card-o': { projectId: 'other', phase: 'running' as const, preview: '', updatedAt: 0 },
};

describe('AgentRun: one list for the main panel and canvas session cards', () => {
  it('puts the main run first, keeps only active cards on this canvas, never invents state', () => {
    const runs = agentRunsFrom({ main: { projectId: 'p1', phase: 'running', tool: '读取画布', prompt: '做海报' }, live: live as never, projectId: 'p1' });
    expect(runs.map(run => run.id)).toEqual(['main', 'card-b', 'card-c']);
    expect(runs[0]).toMatchObject({ kind: 'main', name: '奶蛙', tint: 'mint', phase: 'running', tool: '读取画布', task: '做海报' });
    expect(runs[1]).toMatchObject({ kind: 'card', parentId: 'main', name: '奶蛙 2 号', tint: 'sky', phase: 'running' });
    expect(runs[2]).toMatchObject({ name: '奶蛙 3 号', phase: 'waiting', naiwa: 'approval', targetNodeIds: ['n3'] });
    expect(agentRunsSummary(runs)).toBe('2 在做 · 1 等你');
    expect(agentRunsSummary(runs, 'en')).toBe('2 working · 1 waiting for you');
    expect(agentRunStatus(runs[2])).toBe('等你确认');
    expect(agentRunStatus(runs[1])).toBe('生成图片');
  });

  it('skips the main run of another canvas and limits cards to the given ids', () => {
    const runs = agentRunsFrom({ main: { projectId: 'p2', phase: 'running' }, live: live as never, projectId: 'p1', cardIds: new Set(['card-c']) });
    expect(runs.map(run => run.id)).toEqual(['card-c']);
  });

  it('mainRun store setter ignores identical writes', () => {
    const store = useCanvasAgentStore.getState();
    store.setMainRun({ phase: 'running', tool: 'a', targetNodeIds: ['n1'] });
    const first = useCanvasAgentStore.getState().mainRun;
    store.setMainRun({ phase: 'running', tool: 'a', targetNodeIds: ['n1'] });
    expect(useCanvasAgentStore.getState().mainRun).toBe(first);
    store.setMainRun(null);
    expect(useCanvasAgentStore.getState().mainRun).toBeNull();
  });
});

describe('AgentRunStrip', () => {
  const runs = agentRunsFrom({ main: { phase: 'running', tool: '读取画布', prompt: '做海报' }, live: live as never, projectId: 'p1' });

  it('renders one row per run with name, task and status; card rows locate the card', () => {
    const onOpen = vi.fn();
    render(<AgentRunStrip runs={runs} onOpen={onOpen} />);
    const rows = screen.getAllByTestId('agent-run-strip-row');
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain('奶蛙');
    expect(rows[0].querySelector('button')).toBeNull();
    expect(rows[2].textContent).toContain('等你确认');
    fireEvent.click(rows[1].querySelector('button')!);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'card-b' }));
    expect(screen.getByTestId('agent-run-strip-head').textContent).toContain('2 在做 · 1 等你');
  });

  it('collapses to the summary line by click (not hover) and renders nothing without runs', () => {
    const onToggle = vi.fn();
    const { rerender, container } = render(<AgentRunStrip runs={runs} collapsed onToggle={onToggle} />);
    expect(screen.queryAllByTestId('agent-run-strip-row')).toHaveLength(0);
    expect(screen.getByTestId('agent-run-strip-head').getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(screen.getByTestId('agent-run-strip-head'));
    expect(onToggle).toHaveBeenCalled();
    rerender(<AgentRunStrip runs={[]} />);
    expect(container.innerHTML).toBe('');
  });
});
