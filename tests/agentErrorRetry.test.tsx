import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { errorRetryTarget } from '../components/agent/agentErrorRetry';
import { WorkflowAgentMessages, type WorkflowAgentDisplayMessage } from '../components/workflow/WorkflowAgentMessages';

const failed: WorkflowAgentDisplayMessage[] = [
  { id: 'u0', role: 'user', text: '早一点的消息' },
  { id: 'a0', role: 'assistant', text: '好的。' },
  { id: 'u1', role: 'user', text: '把 @图片 1 放大\n\n引用：@图片 1', references: [{ id: 'node-1', kind: 'node', label: '图片 1' }] },
  { id: 'e1', role: 'error', text: '网络连接中断，已重试 2 次仍失败。' },
];

describe('error card retry target', () => {
  it('points at the last error and the user turn that failed (text + references)', () => {
    expect(errorRetryTarget(failed)).toEqual({ errorId: 'e1', userMessageId: 'u1', text: '把 @图片 1 放大', references: [{ id: 'node-1', kind: 'node', label: '图片 1' }] });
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

  it('is disabled while a turn is running and absent without a handler', () => {
    const { rerender } = render(<WorkflowAgentMessages messages={failed} language="en" retryErrorId="e1" onRetryError={vi.fn()} retryDisabled />);
    expect(screen.getByRole('button', { name: 'Retry this turn' })).toBeDisabled();
    rerender(<WorkflowAgentMessages messages={failed} language="en" retryErrorId="e1" />);
    expect(screen.queryByTestId('agent-error-retry')).toBeNull();
  });
});
