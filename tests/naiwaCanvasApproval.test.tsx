// 守卫：奶蛙「<名字> 等你确认」（TapNow 式）——确认卡挂在等待的节点上（先不 / 改一下 / 确认）、等待节点高亮描边、
// 按钮只调登记处（registerApproval / runNaiwaApproval）；画布会话卡的真实运行状态（useCanvasAgentStore.live）只投影到它自己的画布；
// 同一节点上两只奶蛙的道具（画笔 / 棋盘格）不再戳进对方身子。
import { act, fireEvent, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAIWA_SLOT_STEP, NaiwaPresenceLayer, bodyAt } from '../components/brand/NaiwaPresenceLayer';
import { naiwaCanvasMember, naiwaTeamMembersFromCanvasLive } from '../components/brand/naiwaTeamModel';
import { approvalTargetNodeId, cardApprovalFrom } from '../components/agent/canvasRunnerProjection';
import { canvasAgentPresenceFrom, canvasPresenceId, decideCanvasPresenceApproval } from '../components/workflow/CanvasAgentPresenceBridge';
import { buildAgentSessionNode } from '../components/workflow/agentSessionCard';
import { createWorkflowNode } from '../components/workflow/constants';
import { canvasLiveBelongsTo, canvasLiveFor, useCanvasAgentStore, type CanvasAgentLive } from '../stores/useCanvasAgentStore';
import { runNaiwaApproval, useNaiwaPresenceStore } from '../stores/useNaiwaPresenceStore';

const card = buildAgentSessionNode({ id: 'card-a', origin: 'ask', references: [], position: { x: 0, y: 400 }, prompt: '示例', createdAt: '2026-12-03T00:00:00.000Z' });
const hero = { ...createWorkflowNode('img-hero', 'image', { x: 300, y: 100 }, { href: 'data:image/png;base64,AAAA', status: 'success' }), title: '示例 · 主角定妆', width: 200, height: 260 };
const nodes = [card, hero];
const live = (patch: Partial<CanvasAgentLive> = {}): CanvasAgentLive => ({ projectId: 'canvas-1', phase: 'running', preview: '', updatedAt: Date.now(), ...patch });

afterEach(() => {
  useNaiwaPresenceStore.setState({ agents: {}, approvalHandlers: {} });
  useCanvasAgentStore.setState({ live: {}, approvalHandler: null });
});

describe('canvas live projection is scoped to one canvas', () => {
  it('keeps only entries written for this canvas (legacy entries fall back to "card is on this canvas")', () => {
    const map = { a: live({ projectId: 'canvas-1' }), b: live({ projectId: 'canvas-2' }), c: live({ projectId: undefined }), d: live({ projectId: undefined }) };
    expect(Object.keys(canvasLiveFor(map, 'canvas-1', new Set(['a', 'b', 'c'])))).toEqual(['a', 'c']);
    expect(canvasLiveBelongsTo(map.b, 'canvas-1', true)).toBe(false);
    expect(canvasLiveBelongsTo(undefined, 'canvas-1')).toBe(false);
    // 团队图只数当前画布：另一张画布上的 Agent 不进来。
    expect(naiwaTeamMembersFromCanvasLive(canvasLiveFor(map, 'canvas-2', new Set(['b'])), 'zho').map(member => member.id)).toEqual(['b']);
  });

  it('every panel / runner write carries the canvas id', () => {
    const panel = readFileSync('components/agent/IrisAgentPanel.tsx', 'utf8');
    const writes = panel.match(/store\.setLive\([^,]+, \{[^\n]*/g) || [];
    expect(writes.length).toBeGreaterThanOrEqual(7);
    for (const line of writes) expect(line).toContain('projectId: project.id');
    expect(panel).toContain('setLive(state.request.cardNodeId, { projectId: project.id, ...runnerLive(');
    // 2026-12-20（Raycast taste 余项）：侧栏不再有团队行，但它读画布 live 时仍按画布过滤；团队图只留在面板空状态里。
    expect(readFileSync('components/agent/IrisAgentPanel.tsx', 'utf8')).toMatch(/naiwaTeamMembersFromCanvasLive\(canvasLiveFor\(/);
    expect(readFileSync('components/project/ProjectSidebar.tsx', 'utf8')).toMatch(/canvasLiveFor\(canvasLive, canvas\.id,/);
  });
});

describe('approval target', () => {
  it('lands on the first command node that is still on the canvas', () => {
    expect(approvalTargetNodeId({ kind: 'generation', command: 'workflow.node.run', args: { nodeId: 'img-hero' } }, nodes)).toBe('img-hero');
    expect(approvalTargetNodeId({ kind: 'generation', command: 'workflow.nodes.run', args: { nodeIds: ['gone', 'img-hero'] } }, nodes)).toBe('img-hero');
    expect(approvalTargetNodeId({ kind: 'other', command: 'note.write', args: { title: 'x' } }, nodes)).toBeUndefined();
    const trace = { context: [], budget: { paidRuns: 0 }, artifacts: [], thinking: { present: false, active: false }, steps: [], skills: [], memory: { count: 0, titles: [] }, conflicts: 0 } as never;
    expect(cardApprovalFrom({ id: 'ap-1', request: { kind: 'generation', command: 'workflow.node.run', args: { nodeId: 'img-hero' } }, trace, nodes, language: 'zho' }).targetNodeId).toBe('img-hero');
  });
});

describe('canvas session → presence', () => {
  it('waits on the approval target node with a 先不 / 改一下 / 确认 card', () => {
    const agent = canvasAgentPresenceFrom({ projectId: 'canvas-1', cardId: 'card-a', live: live({ approval: { id: 'ap-1', title: '运行「示例 · 主角定妆」', cost: '预估 ¥0.20', targetNodeId: 'img-hero' } }), nodes, language: 'zho' });
    expect(agent).toMatchObject({ id: canvasPresenceId('card-a'), canvasId: 'canvas-1', state: 'approval', target: { nodeId: 'img-hero' }, name: naiwaCanvasMember('card-a').name });
    expect(agent?.approval).toMatchObject({ title: '运行「示例 · 主角定妆」', detail: '预估 ¥0.20', confirmLabel: '确认生成' });
  });

  it('blocked approvals cannot be approved from the canvas: the primary becomes 去面板看看 (neutral)', () => {
    const agent = canvasAgentPresenceFrom({ projectId: 'canvas-1', cardId: 'card-a', live: live({ approval: { id: 'ap-1', title: 't', blocked: true } }), nodes, language: 'zho' });
    expect(agent?.approval).toMatchObject({ confirmLabel: '去面板看看', confirmTone: 'neutral' });
  });

  it('falls back to the newest artifact, then the card itself; other canvases and stopped runs are not on stage', () => {
    const withArtifact = canvasAgentPresenceFrom({ projectId: 'canvas-1', cardId: 'card-a', live: live({ trace: { artifacts: [{ nodeId: 'img-hero', label: 'x' }] } as never }), nodes, language: 'zho' });
    expect(withArtifact?.target).toEqual({ nodeId: 'img-hero' });
    expect(canvasAgentPresenceFrom({ projectId: 'canvas-1', cardId: 'card-a', live: live(), nodes, language: 'zho' })?.target).toEqual({ nodeId: 'card-a' });
    expect(canvasAgentPresenceFrom({ projectId: 'canvas-1', cardId: 'card-a', live: live({ projectId: 'canvas-2' }), nodes, language: 'zho' })).toBeNull();
    expect(canvasAgentPresenceFrom({ projectId: 'canvas-1', cardId: 'card-a', live: live({ stopped: true }), nodes, language: 'zho' })).toBeNull();
    expect(canvasAgentPresenceFrom({ projectId: 'canvas-1', cardId: 'missing', live: live(), nodes, language: 'zho' })).toBeNull();
  });

  it('先不 / 确认 go through the same approval entry as the card and the drawer', () => {
    const handler = vi.fn((_input: { cardNodeId: string; approvalId: string; approved: boolean }) => true);
    useCanvasAgentStore.setState({ approvalHandler: handler, live: { 'card-a': live({ approval: { id: 'ap-9', title: 't' } }) } });
    expect(decideCanvasPresenceApproval({ projectId: 'canvas-1', cardId: 'card-a', action: 'confirm' })).toBe(true);
    expect(decideCanvasPresenceApproval({ projectId: 'canvas-1', cardId: 'card-a', action: 'decline' })).toBe(true);
    expect(handler.mock.calls.map(call => call[0])).toEqual([
      { cardNodeId: 'card-a', approvalId: 'ap-9', approved: true },
      { cardNodeId: 'card-a', approvalId: 'ap-9', approved: false },
    ]);
    useCanvasAgentStore.setState({ live: {} });
    expect(decideCanvasPresenceApproval({ projectId: 'canvas-1', cardId: 'card-a', action: 'confirm' })).toBe(false);
  });
});

describe('approval handler registry', () => {
  it('buttons call the registered handler; unregister only removes its own', () => {
    const first = vi.fn(() => true);
    const second = vi.fn(() => true);
    const offFirst = useNaiwaPresenceStore.getState().registerApproval('a', first);
    useNaiwaPresenceStore.getState().registerApproval('a', second);
    offFirst();
    expect(runNaiwaApproval('a', 'confirm')).toBe(true);
    expect(second).toHaveBeenCalledWith('confirm');
    expect(first).not.toHaveBeenCalled();
    expect(runNaiwaApproval('nobody', 'confirm')).toBe(false);
  });
});

describe('NaiwaPresenceLayer approval card', () => {
  const layerNodes = [{ id: 'img-hero', position: { x: 300, y: 100 }, width: 200, height: 260, type: 'image', metadata: { href: 'x' } }];
  it('renders 「<name> 等你确认」 with three buttons and a highlight border on the waiting node', () => {
    const handler = vi.fn(() => true);
    act(() => {
      useNaiwaPresenceStore.getState().upsert({ id: 'w', name: '奶兔', tint: 'violet', state: 'approval', target: { nodeId: 'img-hero' }, approval: { title: '运行「示例」', detail: '预估 ¥0.2', confirmLabel: '确认生成' } });
      useNaiwaPresenceStore.getState().registerApproval('w', handler);
    });
    const { getByTestId, queryByTestId } = render(<NaiwaPresenceLayer nodes={layerNodes} zoom={1} language={'zho'} />);
    const cardEl = getByTestId('naiwa-approval-card');
    expect(cardEl.textContent).toContain('奶兔 等你确认');
    expect(cardEl.textContent).toContain('运行「示例」');
    const buttons = [...cardEl.querySelectorAll('.naiwa-approval__actions button')].map(button => button.textContent);
    expect(buttons).toEqual(['先不', '改一下', '确认生成']);
    expect(getByTestId('naiwa-presence-waiting')).toBeTruthy();
    // 卡片里的按键不让画布拿去拖动 / 快捷键。
    expect(cardEl.matches('[data-workflow-overlay]')).toBe(true);
    fireEvent.click(cardEl.querySelector('[data-action=revise]')!);
    fireEvent.click(cardEl.querySelector('[data-action=confirm]')!);
    expect(handler.mock.calls.map(call => (call as unknown[])[0])).toEqual(['revise', 'confirm']);
    // 收起 → caption 变成「打开」，再点回来。
    fireEvent.click(cardEl.querySelector('.naiwa-approval__close')!);
    expect(queryByTestId('naiwa-approval-card')).toBeNull();
    fireEvent.click(getByTestId('naiwa-approval-reopen'));
    expect(getByTestId('naiwa-approval-card')).toBeTruthy();
  });

  it('buttons are disabled until somebody registers a handler; no pills, rounded rectangles only', () => {
    act(() => { useNaiwaPresenceStore.getState().upsert({ id: 'w', name: '奶兔', tint: 'violet', state: 'approval', target: { nodeId: 'img-hero' }, approval: { title: 't' } }); });
    const { getByTestId } = render(<NaiwaPresenceLayer nodes={layerNodes} zoom={1} language={'zho'} />);
    for (const button of getByTestId('naiwa-approval-card').querySelectorAll('.naiwa-approval__actions button')) expect((button as HTMLButtonElement).disabled).toBe(true);
    const css = readFileSync('styles/naiwaPresence.css', 'utf8');
    const block = css.slice(css.indexOf('.naiwa-approval__card {'), css.indexOf('@media (prefers-reduced-motion'));
    expect(block).not.toMatch(/border-radius:\s*(999|9999|50%)/);
    expect(css).toMatch(/prefers-reduced-motion[\s\S]*\.naiwa-approval__card[^}]*animation: none/);
  });
});

describe('two 奶蛙 on one node', () => {
  it('queue far enough apart that the brush / tile prop of the next one cannot reach the previous body', () => {
    const rect = { x: 0, y: 0, width: 300, height: 200 };
    const px = 32;
    const first = bodyAt(rect, 0, px, 1);
    const second = bodyAt(rect, 1, px, 1);
    // 画笔道具伸到框外 2 格（naiwaPixelArt OVERLAYS_FULL brush1 x 14 + 4 宽 = 18 格 × 2px = 36px）；前一只的身子从框内 4px 起。
    expect(second.left + 36).toBeLessThanOrEqual(first.left + 4 + 1e-9);
    expect(NAIWA_SLOT_STEP).toBeGreaterThanOrEqual(1.125);
  });
});

describe('approval card placement', () => {
  it('sits right of the node from its top edge down, drawn in the screen layer above the node toolbar / prompt bar', async () => {
    const { approvalCardAnchor } = await import('../components/brand/NaiwaPresenceLayer');
    const rect = { x: 200, y: 600, width: 180, height: 240 };
    const at = approvalCardAnchor(rect, 32, 1, 572);
    expect(at.left).toBeGreaterThan(rect.x + rect.width);
    expect(at.top).toBeGreaterThanOrEqual(rect.y);
    const css = readFileSync('styles/naiwaPresence.css', 'utf8');
    expect(css).toMatch(/\.naiwa-approval__card \{[^}]*position: fixed;[^}]*z-index: 120;/);
    // floating 材质带模糊：压在提示词条上时后面的字不透出来。
    expect(css).toMatch(/\.naiwa-approval__card \{[^}]*backdrop-filter: blur\(18px\)/);
  });
});
