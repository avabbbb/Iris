// Raycast taste P1（2026-12-20）：对话里的「改动」回执卡、父对话里的子 Agent 卡、子 Agent 写入的署名。
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentChangesCard, CHANGES_CARD_VISIBLE_ROWS } from '../components/agent/AgentChangesCard';
import { AgentSubagentCard, AgentSubagentCards } from '../components/agent/AgentSubagentCard';
import {
  buildTurnChangeReceipt,
  formatElapsed,
  subagentCardsByTurn,
  turnChangeReceipts,
  turnChangeSets,
  userTurnStarts,
  type SubagentCardModel,
} from '../components/agent/agentTurnReceipts';
import { agentRunsFrom } from '../components/agent/agentRuns';
import { StudioTimeline } from '../components/studio/StudioTimeline';
import { createWorkflowNode } from '../components/workflow/constants';
import { applyWorkflowDraftChangeSet, applyWorkflowMutation } from '../components/workflow/draftAuthority';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import { buildWorkflowTimeline, timelineAgentLabel } from '../components/workflow/timeline';
import type { WorkflowDocumentOperation, WorkflowDraftChangeSet, WorkflowNode, WorkflowProject } from '../components/workflow/types';
import type { WorkflowAgentDisplayMessage } from '../services/agentDisplayTypes';
import { CoalescedCanvasProjectCoordinator, CoordinatorSubagentDispatcher } from '../services/subagentDelegation';
import { createModelSubagentWorker, type SubagentModelClient } from '../services/subagentWorker';
import { registerSubRunStop, stopSubRun, subRunStoppable, useCanvasAgentStore } from '../stores/useCanvasAgentStore';
import { useStudioHubStore } from '../stores/useStudioHubStore';

const node = (id: string, title: string, type: WorkflowNode['type'] = 'image'): WorkflowNode => ({ ...createWorkflowNode(id, type, { x: 0, y: 0 }), title } as WorkflowNode);
const addNode = (id: string, title: string): WorkflowDocumentOperation => ({ type: 'add_node', node: node(id, title) } as never);
const latest = (id: string) => useWorkflowStore.getState().projects.find(project => project.id === id)!;

function seedProject(nodes: WorkflowNode[] = []): WorkflowProject {
  const project: WorkflowProject = { ...createWorkflowProject('回执画布'), id: 'p-rc', nodes };
  useWorkflowStore.setState({ projects: [project], activeProjectId: project.id, hydrated: true });
  return project;
}

/** 在 project 上按顺序写一串 ChangeSet，并把 at 改成给定时间（ISO）。 */
function write(project: WorkflowProject, steps: Array<{ id: string; at: string; ops: WorkflowDocumentOperation[]; agent?: WorkflowDraftChangeSet['agent']; actor?: 'agent' | 'ui' }>) {
  let current = project;
  for (const step of steps) {
    const result = applyWorkflowDraftChangeSet(current, { id: step.id, actor: step.actor ?? 'agent', intent: step.id, ops: step.ops, ...(step.agent ? { agent: step.agent } : {}) });
    if (result.ok === false) throw new Error(result.error.message);
    const sets = result.project.draftChangeSets!.map(set => (set.id === step.id ? { ...set, at: step.at } : set));
    current = { ...result.project, draftChangeSets: sets };
  }
  return current;
}

const user = (id: string, at?: string): WorkflowAgentDisplayMessage => ({ id, role: 'user', text: id, ...(at ? { createdAt: at } : {}) });
const assistant = (id: string): WorkflowAgentDisplayMessage => ({ id, role: 'assistant', text: 'ok' });

beforeEach(() => {
  useCanvasAgentStore.setState({ subRuns: {} });
  useStudioHubStore.setState({ open: false, hub: 'skills', section: null, timelineFocus: null, handlers: {} });
});
afterEach(() => { vi.useRealTimers(); });

/* ── P1-3 子 Agent 写入署名 ── */

describe('sub-agent writes keep their own attribution', () => {
  const parent = { sessionId: 's-main', name: '主对话' };

  it('two sub-agents flushed together still write one ChangeSet each, signed with role + parent session', async () => {
    const project = seedProject([node('n0', '起始')]);
    const coordinator = new CoalescedCanvasProjectCoordinator({
      getProject: () => latest(project.id),
      commitProject: next => useWorkflowStore.getState().updateProject(project.id, next),
      coalesceWindowMs: 5,
      parentAttribution: () => parent,
    });
    const report = await new CoordinatorSubagentDispatcher().dispatchBatch({
      tasks: [
        { id: 'sub-a', role: '分镜', intent: '加第 1 镜', maxTier: 'write', operations: [addNode('a1', '第 1 镜')] },
        { id: 'sub-b', role: '构图', intent: '加第 2 镜', maxTier: 'write', operations: [addNode('b1', '第 2 镜')] },
      ],
      projectCoordinator: coordinator,
    });
    expect(report.succeededCount).toBe(2);
    // 两次提交进了同一次合并落盘，但 ChangeSet 是两条
    expect(coordinator.getStats().totalFlushes).toBe(1);
    const sets = latest(project.id).draftChangeSets!;
    expect(sets).toHaveLength(2);
    expect(sets.map(set => set.agent)).toEqual([
      { sessionId: 's-main', name: '主对话', role: '分镜', parentSessionId: 's-main', subagentId: 'sub-a' },
      { sessionId: 's-main', name: '主对话', role: '构图', parentSessionId: 's-main', subagentId: 'sub-b' },
    ]);
    expect(sets[0].nodeChanges.map(change => change.id)).toEqual(['a1']);
    expect(sets[1].nodeChanges.map(change => change.id)).toEqual(['b1']);
    // Timeline 每行写「· 分镜 Agent」
    const entries = buildWorkflowTimeline(latest(project.id), [], 'zho');
    expect(entries.map(entry => timelineAgentLabel(entry.agent, 'zho')).sort()).toEqual(['分镜 Agent', '构图 Agent']);
    // 回执里写进了意图（父对话卡片的一行）
    expect(report.results.map(result => result.intent)).toEqual(['加第 1 镜', '加第 2 镜']);
  });

  it('backward compatible: no parent session → the old single merged write without attribution', async () => {
    const project = seedProject([node('n0', '起始')]);
    const coordinator = new CoalescedCanvasProjectCoordinator({
      getProject: () => latest(project.id),
      commitProject: next => useWorkflowStore.getState().updateProject(project.id, next),
      coalesceWindowMs: 5,
    });
    await new CoordinatorSubagentDispatcher().dispatchBatch({
      tasks: [
        { id: 'sub-a', role: '分镜', intent: '加', maxTier: 'write', operations: [addNode('a1', '第 1 镜')] },
        { id: 'sub-b', role: '构图', intent: '加', maxTier: 'write', operations: [addNode('b1', '第 2 镜')] },
      ],
      projectCoordinator: coordinator,
    });
    const sets = latest(project.id).draftChangeSets!;
    expect(sets).toHaveLength(1);
    expect(sets[0].agent).toBeUndefined();
    expect(sets[0].nodeChanges).toHaveLength(2);
    // 旧 rev（没有 parentSessionId / subagentId）照常显示
    const legacy = { ...sets[0], agent: { sessionId: 's-old', role: '分镜' } };
    expect(timelineAgentLabel(buildWorkflowTimeline({ nodes: [], draftChangeSets: [legacy] }, [], 'zho')[0].agent, 'zho')).toBe('分镜 Agent');
  });

  it('cleanAttribution keeps parentSessionId / subagentId on the envelope path too', () => {
    const project = seedProject();
    const applied = applyWorkflowMutation(project, {
      projectId: project.id, expectedRevision: project.draftVersion || 1, mutationId: 'm1', source: 'agent', ops: [addNode('x', 'X')],
      agent: { sessionId: 's1', role: '分镜', parentSessionId: 's1', subagentId: 'w1' },
    });
    expect(applied.ok).toBe(true);
    if (applied.ok) expect(applied.project.draftChangeSets!.at(-1)!.agent).toEqual({ sessionId: 's1', role: '分镜', parentSessionId: 's1', subagentId: 'w1' });
  });
});

/* ── P1-1 改动回执 ── */

const T0 = '2026-12-20T02:00:00.000Z';
const T1 = '2026-12-20T02:10:00.000Z';
const T2 = '2026-12-20T02:20:00.000Z';
const at = (iso: string, seconds: number) => new Date(Date.parse(iso) + seconds * 1000).toISOString();

describe('turn change receipts (model)', () => {
  it('assigns this session\'s ChangeSets (and its sub-agents\') to the turn they were written in; nothing for turns without writes', () => {
    let project = seedProject([node('n0', '旧镜头')]);
    project = write(project, [
      { id: 'c-main', at: at(T0, 20), ops: [addNode('a', '关键帧 1')], agent: { sessionId: 's1' } },
      { id: 'c-sub', at: at(T0, 40), ops: [addNode('b', '关键帧 2')], agent: { sessionId: 's1', parentSessionId: 's1', role: '分镜', subagentId: 'w1' } },
      { id: 'c-other', at: at(T0, 50), ops: [addNode('c', '别的会话')], agent: { sessionId: 's2' } },
      { id: 'c-ui', at: at(T0, 55), ops: [addNode('d', '你自己画的')], actor: 'ui' },
      { id: 'c-t3', at: at(T2, 5), ops: [{ type: 'update_node', id: 'a', patch: { title: '关键帧 1·改' } } as never], agent: { sessionId: 's1' } },
    ]);
    const messages = [user('u0', T0), assistant('a0'), user('u1', T1), assistant('a1'), user('u2', T2)];
    const starts = userTurnStarts(messages);
    expect(starts).toEqual([Date.parse(T0), Date.parse(T1), Date.parse(T2)]);
    const grouped = turnChangeSets(project.draftChangeSets, 's1', starts);
    expect([...grouped.keys()]).toEqual([0, 2]);
    expect(grouped.get(0)!.map(set => set.id)).toEqual(['c-main', 'c-sub']);
    const receipts = turnChangeReceipts({ changeSets: project.draftChangeSets, sessionId: 's1', messages, language: 'zho' });
    expect(receipts.has(1)).toBe(false);
    const first = receipts.get(0)!;
    expect(first.counts).toMatchObject({ added: 2, removed: 0, updated: 0 });
    expect(first.rows.map(row => `${row.marker}${row.name}`)).toEqual(['+关键帧 1', '+关键帧 2']);
    expect(first.agents).toEqual(['分镜 Agent']);
    expect(first.lastChangeSetId).toBe('c-sub');
    expect(receipts.get(2)!.counts).toMatchObject({ updated: 1 });
    // 没有会话 / 没有写入：没有回执
    expect(turnChangeReceipts({ changeSets: project.draftChangeSets, sessionId: undefined, messages, language: 'zho' }).size).toBe(0);
    expect(turnChangeReceipts({ changeSets: [], sessionId: 's1', messages, language: 'zho' }).size).toBe(0);
  });

  it('the running turn without a persisted timestamp uses the panel start time; merged rows dedupe a node created then edited', () => {
    let project = seedProject();
    project = write(project, [
      { id: 'w1', at: at(T1, 3), ops: [addNode('a', '新节点')], agent: { sessionId: 's1' } },
      { id: 'w2', at: at(T1, 6), ops: [{ type: 'update_node', id: 'a', patch: { title: '新节点·改' } } as never], agent: { sessionId: 's1' } },
    ]);
    const messages = [user('u0', T0), assistant('a0'), user('u1')];
    const receipts = turnChangeReceipts({ changeSets: project.draftChangeSets, sessionId: 's1', messages, runningStartedAt: Date.parse(T1), language: 'zho' });
    const receipt = receipts.get(1)!;
    expect(receipt.counts).toMatchObject({ added: 1, updated: 0 });
    expect(receipt.rows).toHaveLength(1);
    expect(receipt.rows[0]).toMatchObject({ marker: '+', name: '新节点·改' });
    // 不在跑、又没有时间戳：落不进任何一轮
    expect(turnChangeReceipts({ changeSets: project.draftChangeSets, sessionId: 's1', messages, language: 'zho' }).size).toBe(0);
  });
});

describe('AgentChangesCard (component)', () => {
  function manyWrites() {
    let project = seedProject([node('old-1', '旧镜头 1'), node('old-2', '旧镜头 2')]);
    project = write(project, [
      { id: 'r1', at: at(T0, 5), ops: [addNode('k1', '关键帧 1'), addNode('k2', '关键帧 2'), addNode('k3', '关键帧 3')], agent: { sessionId: 's1' } },
      { id: 'r2', at: at(T0, 9), ops: [{ type: 'delete_nodes', ids: ['old-1'] } as never, { type: 'update_node', id: 'old-2', patch: { metadata: { prompt: '雨天' } } } as never], agent: { sessionId: 's1', parentSessionId: 's1', role: '分镜' } },
      { id: 'r3', at: at(T1, 5), ops: [addNode('later', '下一轮')], agent: { sessionId: 's1' } },
    ]);
    useWorkflowStore.setState({ projects: [project] });
    return project;
  }

  it('renders the mono counts and at most four node rows, then "还有 N 个节点"; a progress line only while running', () => {
    const project = manyWrites();
    const receipt = buildTurnChangeReceipt(0, project.draftChangeSets!.filter(set => set.id !== 'r3'), 'zho')!;
    const { rerender } = render(<AgentChangesCard receipt={receipt} projectId={project.id} nodes={project.nodes} running language="zho" />);
    const card = screen.getByTestId('agent-changes-card');
    expect(within(card).getByText('改动')).toBeTruthy();
    const counts = screen.getByTestId('agent-changes-counts');
    expect(counts.textContent).toBe('+3−1~1');
    expect(counts.querySelector('[data-kind="add"]')!.textContent).toBe('+3');
    expect(counts.querySelector('[data-kind="remove"]')!.textContent).toBe('−1');
    const rows = within(screen.getByTestId('agent-changes-rows')).getAllByRole('listitem');
    expect(CHANGES_CARD_VISIBLE_ROWS).toBe(4);
    expect(rows).toHaveLength(5);
    expect(rows[4].textContent).toBe('还有 1 个节点');
    expect(rows[3].getAttribute('data-marker')).toBe('remove');
    expect(within(card).getByText(/含 分镜 Agent/)).toBeTruthy();
    expect(screen.getByTestId('agent-changes-progress')).toBeTruthy();
    // 跑的时候不能恢复
    expect((screen.getByTestId('agent-changes-restore') as HTMLButtonElement).disabled).toBe(true);
    rerender(<AgentChangesCard receipt={receipt} projectId={project.id} nodes={project.nodes} running={false} language="zho" />);
    expect(screen.queryByTestId('agent-changes-progress')).toBeNull();
    expect(within(card).getByText(`rev ${receipt.revision}`)).toBeTruthy();
  });

  it('查看对比 opens the Timeline on that rev; 恢复到这里 opens it with the existing restore confirm; disabled when it is the latest rev', () => {
    const project = manyWrites();
    const turn0 = buildTurnChangeReceipt(0, project.draftChangeSets!.filter(set => set.id !== 'r3'), 'zho')!;
    const turn1 = buildTurnChangeReceipt(1, project.draftChangeSets!.filter(set => set.id === 'r3'), 'zho')!;
    render(<><AgentChangesCard receipt={turn0} projectId={project.id} nodes={project.nodes} language="zho" /><AgentChangesCard receipt={turn1} projectId={project.id} nodes={project.nodes} language="zho" /></>);
    const [restore0, restore1] = screen.getAllByTestId('agent-changes-restore') as HTMLButtonElement[];
    expect(restore1.disabled).toBe(true);
    expect(restore1.getAttribute('data-tip')).toBe('这就是当前版本'); // 共享提示层（上游 2026-12-18）替代原生 title
    fireEvent.click(screen.getAllByTestId('agent-changes-diff')[0]);
    expect(useStudioHubStore.getState()).toMatchObject({ open: true, hub: 'timeline', section: project.id, timelineFocus: { projectId: project.id, changeSetId: 'r2' } });
    expect(useStudioHubStore.getState().timelineFocus!.restore).toBeUndefined();
    expect(restore0.disabled).toBe(false);
    fireEvent.click(restore0);
    expect(useStudioHubStore.getState().timelineFocus).toMatchObject({ changeSetId: 'r2', restore: true });
  });

  it('the Timeline consumes the focus: selects and expands that rev and shows its restore confirm', async () => {
    const project = manyWrites();
    useStudioHubStore.getState().openTimelineAt(project.id, 'r2', { restore: true });
    render(<StudioTimeline language="zho" projectId={project.id} activeProjectId={project.id} />);
    const row = await screen.findByText((_, element) => element?.getAttribute('data-entry-id') === 'r2');
    expect(row.getAttribute('data-selected')).toBe('true');
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(useStudioHubStore.getState().timelineFocus).toBeNull();
  });

  it('定位节点 goes through the Hub focusNodes handler with the nodes still on the canvas', () => {
    const project = manyWrites();
    const focusNodes = vi.fn(() => true);
    useStudioHubStore.setState({ handlers: { focusNodes } });
    const receipt = buildTurnChangeReceipt(0, project.draftChangeSets!.filter(set => set.id !== 'r3'), 'zho')!;
    render(<AgentChangesCard receipt={receipt} projectId={project.id} nodes={latest(project.id).nodes} language="zho" />);
    fireEvent.click(screen.getByRole('button', { name: /定位节点/ }));
    expect(focusNodes).toHaveBeenCalledWith(project.id, ['k1', 'k2', 'k3', 'old-2']);
  });
});

/* ── P1-2 子 Agent 卡 ── */

const card = (over: Partial<SubagentCardModel>): SubagentCardModel => ({ id: 'w', role: '分镜', intent: '拆 6 个镜头', status: 'running', steps: [], live: true, ...over });

describe('sub-agent cards', () => {
  it('shows the four states with the sidebar status tokens, role name, task and elapsed time', () => {
    const now = 1_000_000;
    render(<AgentSubagentCards language="zho" now={now} cards={[
      card({ id: 'r', status: 'running', startedAt: now - 42_000 }),
      card({ id: 'n', role: '构图', status: 'needs', intent: '移动 3 个节点' }),
      card({ id: 'd', role: '配色', status: 'done', startedAt: now - 70_000, endedAt: now - 5_000, summary: '调好了色板' }),
      card({ id: 'e', role: '审稿', status: 'error', elapsedMs: 3_000, summary: '模型调用失败' }),
    ]} />);
    const cards = screen.getAllByTestId('agent-subagent-card');
    expect(cards.map(item => item.getAttribute('data-status'))).toEqual(['running', 'needs', 'done', 'error']);
    expect(within(cards[0]).getByText('分镜 Agent')).toBeTruthy();
    expect(within(cards[0]).getByText('拆 6 个镜头')).toBeTruthy();
    expect(within(cards[0]).getByText('0:42')).toBeTruthy();
    expect(within(cards[1]).getByText('需要你')).toBeTruthy();
    expect(within(cards[1]).getByRole('img', { name: '需要你' }).querySelectorAll('i')).toHaveLength(3);
    expect(within(cards[2]).getByText('1:05')).toBeTruthy();
    expect(within(cards[3]).getByText('模型调用失败')).toBeTruthy();
    expect(within(cards[3]).getByText('0:03')).toBeTruthy();
    expect(formatElapsed(3_725_000)).toBe('1:02:05');
  });

  it('click expands its steps inline; stop appears only for a running run with a stop entry and stops only that run', () => {
    const stopA = vi.fn();
    const stopB = vi.fn();
    useCanvasAgentStore.getState().setSubRun('a', { role: '分镜', intent: '拆镜头', phase: 'running', tool: '读画布', say: '先看看' });
    useCanvasAgentStore.getState().setSubRun('a', { role: '分镜', intent: '拆镜头', phase: 'running', tool: '写备注' });
    useCanvasAgentStore.getState().setSubRun('b', { role: '构图', intent: '排版', phase: 'running', tool: '思考' });
    useCanvasAgentStore.getState().setSubRun('c', { role: '配色', intent: '调色', phase: 'done', summary: '好了' });
    const offA = registerSubRunStop('a', stopA);
    registerSubRunStop('b', stopB);
    registerSubRunStop('c', vi.fn());
    const runs = useCanvasAgentStore.getState().subRuns;
    expect(runs.a.steps!.map(step => step.label)).toEqual(['读画布', '写备注']);
    expect(runs.a.steps![0].say).toBe('先看看');
    expect(runs.c.endedAt).toBeDefined();
    render(<>
      <AgentSubagentCard card={card({ id: 'a', status: 'running', steps: runs.a.steps! })} language="zho" now={Date.now()} />
      <AgentSubagentCard card={card({ id: 'c', role: '配色', status: 'done', summary: '好了' })} language="zho" now={Date.now()} />
    </>);
    const stops = screen.getAllByTestId('agent-subagent-stop');
    expect(stops).toHaveLength(1);
    fireEvent.click(stops[0]);
    expect(stopA).toHaveBeenCalledTimes(1);
    expect(stopB).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: /分镜 Agent/ })[0]);
    expect(within(screen.getByTestId('agent-subagent-steps')).getByText('写备注')).toBeTruthy();
    offA();
    expect(stopSubRun('a')).toBe(false);
    expect(subRunStoppable('b')).toBe(true);
  });

  it('stopping one sub-agent aborts only its worker; the sibling finishes and writes', async () => {
    const project = seedProject([node('shot-1', '第 1 镜')]);
    useCanvasAgentStore.setState({ subRuns: {} });
    const waiting: Array<() => void> = [];
    // 「慢」任务的模型一直等到被 abort；「快」任务第二步写备注后完成。
    const model: SubagentModelClient = async ({ prompt, signal }) => {
      if (prompt.includes('慢任务')) {
        await new Promise<void>(resolve => { waiting.push(resolve); signal.addEventListener('abort', () => resolve(), { once: true }); });
        return { ok: true, text: '{"done": true, "summary": "不该到这里"}' };
      }
      return prompt.includes('1. write_note')
        ? { ok: true, text: '{"done": true, "summary": "写好了"}' }
        : { ok: true, text: '{"say": "写一条", "tool": "write_note", "args": {"text": "快任务的备注", "nearNodeId": "shot-1"}}' };
    };
    const coordinator = new CoalescedCanvasProjectCoordinator({
      getProject: () => latest(project.id),
      commitProject: next => useWorkflowStore.getState().updateProject(project.id, next),
      parentAttribution: () => ({ sessionId: 's-main' }),
    });
    const worker = createModelSubagentWorker({
      model,
      getProject: () => coordinator.getLatestProject(),
      getApproval: () => ({ mode: 'write' }),
      registerStop: registerSubRunStop,
      onProgress: update => useCanvasAgentStore.getState().setSubRun(update.subagentId, { parentSessionId: 's-main', role: update.role, intent: update.intent, phase: update.phase, ...(update.tool ? { tool: update.tool } : {}), ...(update.summary ? { summary: update.summary } : {}) }),
      newNodeId: () => 'note-fast',
    });
    const pending = new CoordinatorSubagentDispatcher().dispatchBatch({
      tasks: [
        { id: 'slow', role: '分镜', intent: '慢任务', maxTier: 'write' },
        { id: 'fast', role: '构图', intent: '快任务', maxTier: 'write' },
      ],
      projectCoordinator: coordinator,
      worker,
    });
    await vi.waitFor(() => expect(subRunStoppable('slow')).toBe(true));
    expect(stopSubRun('slow')).toBe(true);
    const report = await pending;
    const byId = Object.fromEntries(report.results.map(result => [result.subagentId, result]));
    expect(byId.slow.status).toBe('aborted');
    expect(byId.fast.status).toBe('done');
    expect(useCanvasAgentStore.getState().subRuns.slow.phase).toBe('stopped');
    expect(useCanvasAgentStore.getState().subRuns.fast.phase).toBe('done');
    const sets = latest(project.id).draftChangeSets!;
    expect(sets).toHaveLength(1);
    expect(sets[0].agent).toMatchObject({ role: '构图', parentSessionId: 's-main', subagentId: 'fast' });
    // 停掉的子 Agent 不再占任务条
    expect(agentRunsFrom({ main: null, live: {}, subs: useCanvasAgentStore.getState().subRuns }).map(run => run.id)).toEqual([]);
    waiting.forEach(resolve => resolve());
  });

  it('cards per turn: receipts from the delegate tool result stay after reload; live runs of this session land in the last turn', () => {
    useCanvasAgentStore.getState().setSubRun('live-1', { parentSessionId: 's1', role: '审稿', intent: '检查节奏', phase: 'waiting', tool: '写备注' });
    useCanvasAgentStore.getState().setSubRun('other', { parentSessionId: 's2', role: '别人', intent: 'x', phase: 'running' });
    useCanvasAgentStore.getState().setSubRun('legacy', { role: '没父会话', intent: 'x', phase: 'running' });
    const tool: WorkflowAgentDisplayMessage = {
      id: 't1', role: 'tool', toolName: 'iris_delegate_subagent', status: 'success',
      text: JSON.stringify({ ok: true, report: { results: [
        { subagentId: 'w1', role: '分镜', intent: '拆镜头', status: 'done', oneLineReceipt: '[DONE] 分镜 (12ms) · 拆了 6 个镜头', elapsedMs: 12_000 },
        { subagentId: 'w2', role: '构图', intent: '排版', status: 'aborted', oneLineReceipt: '[ABORTED] 构图 (3ms) · 已停止', elapsedMs: 3000 },
      ] } }),
    };
    const messages = [user('u0'), tool, assistant('a0'), user('u1')];
    const byTurn = subagentCardsByTurn({ messages, subRuns: useCanvasAgentStore.getState().subRuns, sessionId: 's1' });
    expect(byTurn.get(0)!.map(item => [item.id, item.status, item.summary])).toEqual([['w1', 'done', '拆了 6 个镜头'], ['w2', 'stopped', '已停止']]);
    expect(byTurn.get(1)!.map(item => [item.id, item.status])).toEqual([['live-1', 'needs']]);
    expect(byTurn.get(1)![0].live).toBe(true);
    // 没有会话：一张都没有
    expect(subagentCardsByTurn({ messages: [user('u0')], subRuns: useCanvasAgentStore.getState().subRuns, sessionId: undefined }).size).toBe(0);
  });
});
