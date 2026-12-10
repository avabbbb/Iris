import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { attachmentFile, errorRetryTarget, toolCardMaySpend } from '../components/agent/agentErrorRetry';
import { WorkflowAgentMessages, type WorkflowAgentDisplayMessage } from '../components/workflow/WorkflowAgentMessages';

const failed: WorkflowAgentDisplayMessage[] = [
  { id: 'u0', role: 'user', text: '早一点的消息' },
  { id: 'a0', role: 'assistant', text: '好的。' },
  { id: 'u1', role: 'user', text: '把 @图片 1 放大\n\n引用：@图片 1', references: [{ id: 'node-1', kind: 'node', label: '图片 1' }] },
  { id: 'e1', role: 'error', text: '网络连接中断，已重试 2 次仍失败。' },
];

describe('error card retry target', () => {
  it('points at the last error and the user turn that failed (text + references)', () => {
    expect(errorRetryTarget(failed)).toEqual({ kind: 'retry', errorId: 'e1', userMessageId: 'u1', text: '把 @图片 1 放大', quote: null, references: [{ id: 'node-1', kind: 'node', label: '图片 1' }], attachments: [] });
  });

  it('ignores trailing system notices (truncation / stop lines) but not later turns', () => {
    expect(errorRetryTarget([...failed, { id: 's1', role: 'system', text: '已停止' }])?.errorId).toBe('e1');
    expect(errorRetryTarget([...failed, { id: 'u2', role: 'user', text: '算了' }])).toBeNull();
    expect(errorRetryTarget([...failed, { id: 'a2', role: 'assistant', text: '好了' }])).toBeNull();
  });

  it('gives no retry for setup errors or an error with no user turn before it', () => {
    expect(errorRetryTarget([{ id: 'u1', role: 'user', text: 'hi' }, { id: 'agent-text-config', role: 'error', text: '请先配置文本模型' }])).toBeNull();
    expect(errorRetryTarget([{ id: 'connection-error', role: 'error', text: 'offline' }])).toBeNull();
    expect(errorRetryTarget([{ id: 'e', role: 'error', text: 'boom' }])).toBeNull();
  });
});

describe('retry never charges twice (MUST 1)', () => {
  const turn = (tools: WorkflowAgentDisplayMessage[]): WorkflowAgentDisplayMessage[] => [failed[2], ...tools, failed[3]];

  it('withholds retry when the failed turn already submitted a paid generation (live card with args)', () => {
    const target = errorRetryTarget(turn([
      { id: 't1', role: 'tool', text: '', toolName: 'iris_canvas_summary', status: 'success', args: {} },
      { id: 't2', role: 'tool', text: '', toolName: 'iris_generate', status: 'success', args: { type: 'image', prompt: 'x', run: true } },
    ]));
    expect(target).toEqual({ kind: 'paid', errorId: 'e1', userMessageId: 'u1', paidTools: ['iris_generate'] });
  });

  it('counts started / failed paid calls, background tasks and node runs; ignores denied calls and free tools', () => {
    expect(errorRetryTarget(turn([{ id: 't', role: 'tool', text: '', toolName: 'iris_workflow_node_run', status: 'pending', args: { nodeIds: ['n'] } }]))?.kind).toBe('paid');
    expect(errorRetryTarget(turn([{ id: 't', role: 'tool', text: '', toolName: 'iris_workflow_node_run', status: 'error', args: { nodeIds: ['n'] } }]))?.kind).toBe('paid');
    expect(errorRetryTarget(turn([{ id: 't', role: 'tool', text: '', toolName: 'iris_task_start', status: 'success', args: { command: 'workflow.node.run', args: { nodeIds: ['n'] } } }]))?.kind).toBe('paid');
    expect(errorRetryTarget(turn([{ id: 't', role: 'tool', text: '', toolName: 'iris_workflow_node_run', status: 'denied', args: { nodeIds: ['n'] } }]))?.kind).toBe('retry');
    expect(errorRetryTarget(turn([
      { id: 't1', role: 'tool', text: '', toolName: 'iris_workflow_apply', status: 'success', args: { operations: [] } },
      { id: 't2', role: 'tool', text: '', toolName: 'iris_generate', status: 'success', args: { prompt: '只写提示词，不运行' } },
    ]))?.kind).toBe('retry');
  });

  it('uses the kernel snapshot spend flag, and is conservative when a card has neither flag nor args', () => {
    expect(errorRetryTarget(turn([{ id: 't', role: 'tool', text: '', toolName: 'iris_generate', status: 'success', spend: false }]))?.kind).toBe('retry');
    expect(errorRetryTarget(turn([{ id: 't', role: 'tool', text: '', toolName: 'iris_workflow_apply', status: 'success', spend: true }]))?.kind).toBe('paid');
    expect(toolCardMaySpend({ id: 't', role: 'tool', text: '', toolName: 'iris_generate', status: 'success' })).toBe(true);
    expect(toolCardMaySpend({ id: 't', role: 'tool', text: '', toolName: 'iris_canvas_summary', status: 'success' })).toBe(false);
  });

  it('only looks at the failed turn: paid calls in earlier turns do not block it', () => {
    const earlier: WorkflowAgentDisplayMessage[] = [
      { id: 'u0', role: 'user', text: '先生成一张' },
      { id: 't0', role: 'tool', text: '', toolName: 'iris_generate', status: 'success', spend: true },
      { id: 'a0', role: 'assistant', text: '好了' },
    ];
    expect(errorRetryTarget([...earlier, failed[2], failed[3]])?.kind).toBe('retry');
  });
});

describe('retry keeps the original quote, attachments and live references (MUST 2)', () => {
  const quoted: WorkflowAgentDisplayMessage = {
    id: 'u1', role: 'user', text: '> 上一条回复里的方案 A\n\n就按这个做\n\n引用：@图片 1、@素材 2',
    references: [{ id: 'node-1', kind: 'node', label: '图片 1' }, { id: 'asset-2', kind: 'asset', label: '素材 2' }, { id: 'node-gone', kind: 'node', label: '图片 9' }],
    attachments: [{ id: 'att-1', name: 'shot.png', previewUrl: 'blob:http://x/1' }, { id: 'attachment-1', name: 'b.jpg', previewUrl: 'data:image/jpeg;base64,AAA', kind: 'image' }],
  };
  const error: WorkflowAgentDisplayMessage = { id: 'e1', role: 'error', text: 'boom' };

  it('returns the quote and the image attachments, and drops references whose node / asset is gone', () => {
    const target = errorRetryTarget([quoted, error], { referenceExists: reference => reference.id !== 'node-gone' });
    expect(target).toMatchObject({ kind: 'retry', text: '就按这个做', quote: '上一条回复里的方案 A' });
    expect(target && target.kind === 'retry' && target.references.map(reference => reference.id)).toEqual(['node-1', 'asset-2']);
    expect(target && target.kind === 'retry' && target.attachments.map(item => item.name)).toEqual(['shot.png', 'b.jpg']);
  });

  it('shows no retry when an attachment cannot be recovered (video, or a 附件 line with no thumbnail)', () => {
    expect(errorRetryTarget([{ ...quoted, attachments: [{ id: 'v', name: 'clip.mp4', previewUrl: 'data:image/jpeg;base64,F', kind: 'video' }] }, error])).toBeNull();
    expect(errorRetryTarget([{ id: 'u1', role: 'user', text: '看看这段\n\n附件：clip.mp4' }, error])).toBeNull();
    expect(errorRetryTarget([{ ...quoted, attachments: [{ id: 'x', name: 'a.png', previewUrl: 'https://cdn/x.png' }] }, error])).toBeNull();
  });

  it('a message that was only an attachment (no text) is still retryable', () => {
    expect(errorRetryTarget([{ id: 'u1', role: 'user', text: '', attachments: [quoted.attachments![1]] }, error])?.kind).toBe('retry');
  });

  it('attachmentFile turns a thumbnail back into an image File; non-images are refused', async () => {
    const png = await attachmentFile({ id: 'a', name: 'shot.png', previewUrl: 'data:image/png;base64,iVBORw0KGgo=' });
    expect(png).toBeInstanceOf(File);
    expect(png.name).toBe('shot.png');
    expect(png.type).toBe('image/png');
    const fetcher = vi.fn(async () => new Response('x', { headers: { 'Content-Type': 'text/html' } }));
    await expect(attachmentFile({ id: 'b', name: 'b', previewUrl: 'blob:http://x/2' }, fetcher as never)).rejects.toThrow('不是图片');
  });
});

describe('error card shows a 重试 button', () => {
  it('renders only on the retryable error card and calls back', () => {
    const onRetry = vi.fn();
    render(<WorkflowAgentMessages messages={[...failed.slice(0, 3), { id: 'e0', role: 'error', text: '旧错误' }, failed[3]]} language="zho" retryErrorId="e1" onRetryError={onRetry} />);
    const buttons = screen.getAllByTestId('agent-error-retry');
    expect(buttons).toHaveLength(1);
    expect(buttons[0].closest('[data-message-id]')?.getAttribute('data-message-id')).toBe('e1');
    expect(buttons[0].textContent).toContain('重试');
    fireEvent.click(buttons[0]);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('is disabled while a turn is running or the connection is blocked, and absent without a handler', () => {
    const { rerender } = render(<WorkflowAgentMessages messages={failed} language="en" retryErrorId="e1" onRetryError={vi.fn()} retryDisabled />);
    expect(screen.getByRole('button', { name: 'Retry this turn' })).toBeDisabled();
    rerender(<WorkflowAgentMessages messages={failed} language="en" retryErrorId="e1" />);
    expect(screen.queryByTestId('agent-error-retry')).toBeNull();
  });

  it('a turn that already paid shows a one-line explanation instead of a retry button', () => {
    render(<WorkflowAgentMessages messages={failed} language="zho" onRetryError={vi.fn()} retryWithheld={{ errorId: 'e1', tools: ['生成'] }} />);
    expect(screen.queryByTestId('agent-error-retry')).toBeNull();
    const note = screen.getByTestId('agent-error-retry-withheld');
    expect(note.textContent).toContain('避免重复扣费');
    expect(note.textContent).toContain('生成');
    expect(note.closest('[data-message-id]')?.getAttribute('data-message-id')).toBe('e1');
  });
});
