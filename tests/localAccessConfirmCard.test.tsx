// 本地访问 P0：确认卡点「允许」时向 Runtime 申请一次性批准凭证；拒绝不申请；卡上逐字展示本地命令。
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentConfirmCard } from '../components/agent/AgentConfirmCard';
import { localApprovalBroker } from '../services/localApprovalBroker';

const execRequest = {
  kind: 'other' as const,
  command: 'iris_local_exec',
  tool: 'iris_local_exec',
  tier: 'exec' as const,
  grantable: false,
  reason: '在本机执行命令',
  args: { grantId: 'grant_1', runtime: 'ffmpeg', args: ['-i', 'in.mp4', 'out.png'] },
};

afterEach(() => {
  vi.restoreAllMocks();
  localApprovalBroker.clear();
});

describe('AgentConfirmCard · local access approvals', () => {
  it('shows the exact command and mints a token only when the user allows', () => {
    const issue = vi.spyOn(localApprovalBroker, 'issueForConfirm').mockReturnValue(null);
    const onDecide = vi.fn();
    const { unmount } = render(<AgentConfirmCard summary="本地执行" request={execRequest} nodes={[]} language="zho" mandateTasks={1} onMandateTasksChange={vi.fn()} onDecide={onDecide} />);
    expect(screen.getByTestId('agent-confirm-target').textContent).toContain('ffmpeg -i in.mp4 out.png');
    expect(screen.getByTestId('agent-confirm-target').textContent).toContain('grant_1');
    // 本地动作不提供「本会话不再询问」。
    expect(screen.getAllByRole('button')).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button')[0]);
    expect(issue).toHaveBeenCalledWith(execRequest);
    expect(onDecide).toHaveBeenCalledWith(true, 'once');
    unmount();
  });

  it('does not mint a token on deny', () => {
    const issue = vi.spyOn(localApprovalBroker, 'issueForConfirm').mockReturnValue(null);
    const onDecide = vi.fn();
    render(<AgentConfirmCard summary="本地执行" request={execRequest} nodes={[]} language="zho" mandateTasks={1} onMandateTasksChange={vi.fn()} onDecide={onDecide} />);
    const buttons = screen.getAllByRole('button');
    fireEvent.click(buttons[buttons.length - 1]);
    expect(issue).not.toHaveBeenCalled();
    expect(onDecide).toHaveBeenCalledWith(false, 'once');
  });
});
