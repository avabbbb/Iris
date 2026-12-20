import { fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentConnectionsPage } from '../components/agent/AgentWorkspace';
import { ProductionSkillDeck } from '../components/agent/ProductionSkillDeck';
import { PromptBar } from '../components/PromptBar';
import { useWorkspaceStore } from '../stores/useWorkspaceStore';

afterEach(() => useWorkspaceStore.setState({ language: 'zho' }));

describe('foundation surfaces use the active locale', () => {
  it('renders the Agent connection surface in English', async () => {
    render(<AgentConnectionsPage project={null} language="en" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Connections' })).toBeInTheDocument();
    // 2026-12-18: the per-agent DSH row became one copyable prompt; DSH steps are a note inside it
    expect(screen.getByRole('heading', { name: 'Connect your agent to Iris' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy prompt' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Advanced diagnostics' })).toBeInTheDocument();
    expect(screen.getByTestId('agent-handoff-prompt')).toHaveTextContent('npm run dsh:profile:install');
    expect(screen.getByTestId('agent-handoff-prompt')).toHaveTextContent('Paid generation and deletion always need the user’s confirmation');
    expect(screen.queryByText('DeepSeek Harness（DSH）')).not.toBeInTheDocument();
    expect(screen.queryByText('连接')).not.toBeInTheDocument();
  });

  it('renders the PromptBar model picker in English with viewport-safe dialog labeling', async () => {
    const { container } = render(<PromptBar
      theme="light"
      language="en"
      prompt=""
      setPrompt={() => undefined}
      onGenerate={() => undefined}
      isLoading={false}
      isSelectionActive={false}
      selectedElementCount={0}
      userEffects={[]}
      t={key => key}
      onAddUserEffect={() => undefined}
      onDeleteUserEffect={() => undefined}
      generationMode="image"
      setGenerationMode={() => undefined}
      videoAspectRatio="16:9"
      setVideoAspectRatio={() => undefined}
    />);
    const modelTrigger = container.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]');
    expect(modelTrigger).not.toBeNull();
    fireEvent.click(modelTrigger!);
    const dialog = await screen.findByRole('dialog', { name: 'Choose model' });
    expect(dialog.textContent).not.toMatch(/\p{Script=Han}/u);
  });

  it('renders the first-run Skill deck in English', () => {
    useWorkspaceStore.setState({ language: 'en' });
    function SkillDeckFixture() {
      const target = useRef<HTMLDivElement>(null);
      return <div ref={target}><ProductionSkillDeck dropTargetRef={target} onChange={() => undefined} showWelcome /></div>;
    }
    render(<SkillDeckFixture />);
    const section = screen.getByRole('region', { name: 'Recommended production Skills' });
    expect(section).toHaveTextContent('Every Skill opens a new direction');
    expect(section.textContent).not.toMatch(/\p{Script=Han}/u);
  });
});
