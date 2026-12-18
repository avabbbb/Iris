import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../components/agent/AgentActivityPanel', () => ({ AgentActivityPanel: ({ view }: { view: string }) => <div data-testid={`activity-${view}`} /> }));
import { AgentConnectionsPage, AgentDrawerEmptyState } from '../components/agent/AgentWorkspace';
import { createWorkflowProject } from '../components/workflow/store';

describe('Agent surfaces', () => {
  it('Connections page: four categories of quiet rows, details only on click (2026-12-18 progressive disclosure)', () => {
    const project = { ...createWorkflowProject('Agent 项目'), id: 'project' };
    render(<AgentConnectionsPage project={project} />);

    expect(screen.getByTestId('agent-connections-page')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: '连接' })).toBeInTheDocument();
    for (const name of ['本机 Agent', '协作 Agent', '创作软件（MCP）', '评测']) expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    // one action per row, at most
    for (const row of document.querySelectorAll('.conn-row__main')) expect(row.querySelectorAll('.conn-row__action').length).toBeLessThanOrEqual(1);
    // 高级诊断: the long "not connected" explanation, dsh:start, address and operator live behind one disclosure
    const diagnostics = screen.getByRole('button', { name: '高级诊断' });
    expect(diagnostics).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('agent-connections-status').closest('.conn-row__details')).toHaveAttribute('hidden');
    expect(screen.getByTestId('agent-connections-status')).toContainElement(screen.getByTestId('activity-status'));
    fireEvent.click(diagnostics);
    expect(screen.getByTestId('agent-connections-status').closest('.conn-row__details')).not.toHaveAttribute('hidden');
    // 协作 Agent is one copyable prompt, no fake online / offline status and no reconnect buttons
    expect(screen.queryByTestId('agent-host-picker')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /重新连接/ })).not.toBeInTheDocument();
    expect(screen.getByTestId('agent-connections-surface')).toHaveClass('conn-well');
    expect(screen.getByTestId('agent-connections-surface')).toHaveAttribute('aria-labelledby', 'agent-connections-title');
    expect(screen.getByTestId('agent-handoff-row')).toHaveAttribute('data-status', 'none');
    expect(screen.getByRole('button', { name: '复制提示词' })).toBeInTheDocument();
    const handoff = screen.getByTestId('agent-handoff-prompt');
    expect(handoff.closest('.conn-row__details')).toHaveAttribute('hidden');
    fireEvent.click(screen.getByRole('button', { name: '预览提示词' }));
    expect(handoff.closest('.conn-row__details')).not.toHaveAttribute('hidden');
    expect(handoff).toHaveTextContent('https://github.com/avabbbb/Iris');
    expect(handoff).toHaveTextContent('workflow.inspect --project-id project --summary');
    expect(handoff).toHaveTextContent('npm run dsh:profile:install');
    expect(handoff).toHaveTextContent('workbuddy:build');
    expect(screen.getByTestId('agent-env-note')).toHaveAttribute('data-env', 'local');
    // 创作软件: one row per app from the contract, neutral until the Bridge reports it
    for (const id of ['resolve', 'after-effects', 'jianying', 'blender', 'unreal', 'godot']) {
      expect(screen.getByTestId(`creative-app-row-${id}`)).toHaveAttribute('data-status', 'idle');
    }
    expect(screen.getByTestId('creative-app-row-jianying')).toHaveTextContent('会扣剪映积分');
    expect(screen.getByTestId('creative-app-row-resolve')).toHaveTextContent('Studio');
    // 评测: workbench entry + Langfuse as one optional connection
    expect(screen.getByTestId('open-eval-workbench')).toHaveTextContent('打开');
    expect(screen.getByTestId('langfuse-row')).toHaveTextContent('Langfuse（可选）');
    expect(screen.getByTestId('langfuse-setup').closest('.conn-row__details')).toHaveAttribute('hidden');
    expect(screen.queryByRole('textbox', { name: /开始你的创作/ })).not.toBeInTheDocument();
  });

  it('keeps project-less assistant onboarding separate from connection management', () => {
    const onCreateProject = vi.fn();
    render(<AgentDrawerEmptyState onCreateProject={onCreateProject} />);

    expect(screen.getByTestId('agent-drawer-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('agent-host-picker')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '创建项目' }));
    expect(onCreateProject).toHaveBeenCalledOnce();
  });

  it('shows the Iris Link handoff prompt on hosted HTTPS origins instead of local ensure', () => {
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, protocol: 'https:', hostname: 'iris.avabbbb.com', origin: 'https://iris.avabbbb.com' },
    });
    try {
      const project = { ...createWorkflowProject('线上项目'), id: 'project-hosted' };
      render(<AgentConnectionsPage project={project} />);

      expect(screen.getByTestId('agent-env-note')).toHaveAttribute('data-env', 'hosted');
      expect(screen.getByTestId('agent-env-note')).toHaveTextContent('Iris Link');
      const handoff = screen.getByTestId('agent-handoff-prompt');
      expect(handoff).toHaveTextContent('login web --open --url https://iris.avabbbb.com --scopes agent.read,agent.run,tools.invoke');
      expect(handoff).toHaveTextContent('link status --json');
      expect(handoff).toHaveTextContent('workflow.inspect --project-id project-hosted --summary --json');
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
    }
  });
});
