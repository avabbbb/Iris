// 守卫（2026-12-15）：主面板这一轮还在跑时，输入框上方不许出现「已完成 · N 个步骤」+ 满进度条。
// 一批工具结束、模型又在想下一步：那段工具收成收据（对话里「完成了 N 个操作」），状态交给奶蛙胶囊；
// 一轮结束后主面板那一行立刻离开任务条，任务条只在有会话卡 / 子 Agent 真在做、等你或出错时出现。
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { agentRunStatus, agentRunsFrom } from '../components/agent/agentRuns';
import { toolStepsHeadline } from '../components/agent/agentToolSummary';
import { AgentToolSteps } from '../components/agent/AgentToolSteps';
import { WorkflowAgentMessages, activeToolSegmentIndex, segmentAgentMessages, segmentTurnIndexes, type WorkflowAgentDisplayMessage } from '../components/workflow/WorkflowAgentMessages';

const tool = (id: string, status: WorkflowAgentDisplayMessage['status']): WorkflowAgentDisplayMessage => ({ id: 'tool-' + id, role: 'tool', text: '读取画布', title: '读取画布', toolName: 'iris_workflow_inspect', status });
const between: WorkflowAgentDisplayMessage[] = [
  { id: 'u', role: 'user', text: '做一张海报' },
  tool('a', 'success'),
  tool('b', 'success'),
];

describe('no false "done" while the main run is still going', () => {
  it('headline never says 已完成 while running; it says 思考中 between tool batches', () => {
    expect(toolStepsHeadline(['success', 'success'], true).state).toBe('思考中');
    expect(toolStepsHeadline(['success', 'success'], true, 'en').state).toBe('Thinking');
    expect(toolStepsHeadline(['success', 'success'], false).state).toBe('已完成');
    expect(toolStepsHeadline(['success', 'pending'], true).state).toBe('执行中');
  });

  it('a finished tool batch is not the live card even when it is the last segment of a running turn', () => {
    const segments = segmentAgentMessages(between);
    expect(activeToolSegmentIndex(segments, segmentTurnIndexes(segments), true)).toBe(-1);
    const pending = segmentAgentMessages([...between.slice(0, 2), tool('b', 'pending')]);
    expect(activeToolSegmentIndex(pending, segmentTurnIndexes(pending), true)).toBe(1);
  });

  it('between batches the transcript shows the receipt + the thinking pill, no live card or progress bar', () => {
    const { container } = render(<WorkflowAgentMessages messages={between} language="zho" running />);
    expect(container.querySelector('[data-live-card]')).toBeNull();
    expect(screen.getByTestId('agent-steps-receipt')).toBeTruthy();
    expect(screen.getByTestId('agent-typing')).toBeTruthy();
    expect(container.textContent).not.toMatch(/已完成\s*·?\s*2 个步骤/);
  });

  it('AgentToolSteps with running but nothing pending is not a live card and does not claim 已完成', () => {
    const { container } = render(<AgentToolSteps tools={[tool('a', 'success'), tool('b', 'success')]} running language="zho" />);
    expect(container.querySelector('[data-live-card]')).toBeNull();
    expect(container.querySelector('.agent-steps__now')?.textContent).toBe('思考中');
  });

  it('task strip: main row says 思考中 between tools, and leaves the moment the run ends', () => {
    const running = agentRunsFrom({ main: { projectId: 'p1', phase: 'running' }, live: {}, projectId: 'p1' });
    expect(agentRunStatus(running[0])).toBe('思考中');
    const ended = agentRunsFrom({ main: null, live: { c: { phase: 'done', preview: '', updatedAt: 0 } }, projectId: 'p1' });
    expect(ended).toEqual([]);
  });
});
