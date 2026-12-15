// 守卫（2026-12-08，差距报告 A5 / B4）：Agent 改了画布 / 出了图，对话里在那段工具收据下面跟一行「✓ 已放到画布」+ 节点卡。
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { canvasResultFromTools, canvasResultHeadline } from '../components/agent/agentCanvasResult';
import { WorkflowAgentMessages, type WorkflowAgentDisplayMessage } from '../components/workflow/WorkflowAgentMessages';
import type { WorkflowNode } from '../components/workflow/types';

const nodes = [
  { id: 'n1', type: 'image', title: '清晨厨房', x: 0, y: 0, width: 200, height: 120 },
  { id: 'n2', type: 'image', title: '雨天街角', x: 0, y: 0, width: 200, height: 120 },
  { id: 'n3', type: 'image', title: '拉花', x: 0, y: 0, width: 200, height: 120 },
] as unknown as WorkflowNode[];
const result = (details: Record<string, unknown>) => ({ content: [{ type: 'text', text: 'ok' }], details });
const tool = (id: string, toolName: string, detail: unknown, extra: Partial<WorkflowAgentDisplayMessage> = {}): WorkflowAgentDisplayMessage => ({ id: 'tool-' + id, role: 'tool', text: toolName, title: toolName, toolName, status: 'success', detail, ...extra });

describe('canvas results come back to the chat', () => {
  it('collects created / changed nodes from real tool details only, skips read-only tools, failures and removed nodes', () => {
    const out = canvasResultFromTools([
      tool('a', 'iris_workflow_inspect', result({ nodeId: 'n1' })),
      tool('b', 'iris_generate', result({ nodeId: 'n1' })),
      tool('c', 'iris_generate', result({ nodeId: 'n3' }), { args: { nodeId: 'n3' } }),
      tool('d', 'iris_workflow_apply', result({ applied: true, affectedNodeIds: ['n2', 'gone'] })),
      tool('e', 'iris_workflow_apply', result({ affectedNodeIds: ['n2'] }), { status: 'error' }),
      tool('f', 'iris_local_cutout_composite', result({ createdNodeIds: [{ id: 'n1', title: '清晨厨房' }] })),
    ], nodes);
    expect(out.created.map(ref => ref.id)).toEqual(['n1']);
    expect(out.changed.map(ref => ref.id)).toEqual(['n3', 'n2']);
    expect(canvasResultHeadline(out)).toBe('已放到画布 · 1 个节点，改了 2 个');
    expect(canvasResultHeadline({ created: [], changed: out.changed })).toBe('改了画布上 2 个节点');
    expect(canvasResultFromTools([tool('x', 'iris_generate', result({ nodeId: 'n1' }))], [])).toEqual({ created: [], changed: [] });
  });

  it('renders the ✓ line + node tiles under a finished tool receipt, not under the live card', () => {
    const messages: WorkflowAgentDisplayMessage[] = [
      { id: 'u', role: 'user', text: '出一张' },
      tool('g', 'iris_generate', result({ nodeId: 'n1' })),
      { id: 'a', role: 'assistant', text: '好了' },
    ];
    const { rerender } = render(<WorkflowAgentMessages messages={messages} nodes={nodes} language="zho" />);
    const card = screen.getByTestId('agent-canvas-result');
    expect(card.textContent).toContain('已放到画布 · 1 个节点');
    expect(card.querySelectorAll('.agent-media-tile')).toHaveLength(1);
    // 本轮还在跑、最后一段是工具活卡（还有调用没结束）：先不出结果卡
    rerender(<WorkflowAgentMessages messages={[messages[0], tool('g', 'iris_generate', undefined, { status: 'pending' })]} nodes={nodes} language="zho" running />);
    expect(screen.queryByTestId('agent-canvas-result')).toBeNull();
    // 2026-12-15：这批工具都结束了、模型还在想下一步——这段已是收据，结果卡跟着出现，状态交给奶蛙胶囊
    rerender(<WorkflowAgentMessages messages={messages.slice(0, 2)} nodes={nodes} language="zho" running />);
    expect(screen.getByTestId('agent-canvas-result')).toBeTruthy();
    expect(screen.getByTestId('agent-typing')).toBeTruthy();
  });
});
