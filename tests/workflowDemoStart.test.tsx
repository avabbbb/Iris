import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { createWorkflowNode } from '../components/workflow/constants';
import { InfiniteWorkflow } from '../components/workflow/InfiniteWorkflow';
import { WorkflowGenerationCapabilitiesProvider } from '../components/workflow/WorkflowConfigPanel';
import type { WorkflowNode, WorkflowProject } from '../components/workflow/types';
import type { UserApiKey } from '../types';
import { useNaiFamilyChoreographyStore } from '../stores/useNaiFamilyChoreographyStore';

const makeProject = (nodes: WorkflowNode[] = []): WorkflowProject => ({
  id: 'project-demo',
  title: 'Demo start',
  nodes,
  connections: [],
  selectedNodeIds: [],
  viewport: { x: 0, y: 0, k: 1 },
  backgroundMode: 'dots',
  agentSessions: [],
  activeAgentSessionId: null,
  createdAt: '2026-11-07T00:00:00.000Z',
  updatedAt: '2026-11-07T00:00:00.000Z',
});

function Harness({ initial, onRunNode = () => undefined, onOpenSettings, userApiKeys = [] }: {
  initial: WorkflowProject;
  onRunNode?: (nodeId: string) => void;
  onOpenSettings?: () => void;
  userApiKeys?: UserApiKey[];
}) {
  const [project, setProject] = useState(initial);
  return (
    <>
      <WorkflowGenerationCapabilitiesProvider sharedMedia={[]}>
        <InfiniteWorkflow
          project={project}
          updateProject={patch => setProject(current => ({ ...current, ...patch }))}
          onRunNode={onRunNode}
          onOpenAgent={() => undefined}
          onOpenSettings={onOpenSettings}
          userApiKeys={userApiKeys}
        />
      </WorkflowGenerationCapabilitiesProvider>
      <output data-testid="workflow-project-state" hidden>{JSON.stringify(project)}</output>
    </>
  );
}

const editor = () => screen.getByTestId('workflow-editor');
const projectState = (): WorkflowProject => JSON.parse(screen.getByTestId('workflow-project-state').textContent || '{}');
const openRunFromContextMenu = (nodeId: string) => {
  const element = editor().querySelector<HTMLElement>(`[data-workflow-node-id="${nodeId}"]`)!;
  fireEvent.contextMenu(element, { clientX: 200, clientY: 200 });
  fireEvent.click(screen.getByRole('menuitem', { name: /运行|生成|Run/ }));
};

describe('demo start paths', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 1000, bottom: 700, width: 1000, height: 700, toJSON: () => ({}),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not show the onboarding guide on ordinary canvases (only the tutorial canvas has it)', () => {
    useNaiFamilyChoreographyStore.setState({ guide: null, onboardingDismissed: false, onboardingStep: 0 });
    const { unmount } = render(<Harness initial={makeProject()} />);
    expect(useNaiFamilyChoreographyStore.getState().guide?.visible ?? false).toBe(false);
    unmount();
    render(<Harness initial={{ ...makeProject(), id: 'project-sample-titled', title: '示例 · 我自己的画布' }} />);
    expect(useNaiFamilyChoreographyStore.getState().guide?.visible ?? false).toBe(false);
  });

  it('opens a sample canvas labeled as a sample from the empty canvas', async () => {
    render(<Harness initial={makeProject()} />);
    fireEvent.click(screen.getByTestId('workflow-open-sample'));

    await waitFor(() => expect(projectState().nodes).toHaveLength(1));
    const { nodes, connections } = projectState();
    expect(nodes[0].type).toBe('image');
    expect(nodes[0].title).toBe('示例 · 上传的奶蛙照片');
    expect(nodes[0].metadata.sampleRole).toBe('naiwa-logo:photo');
    expect(connections).toHaveLength(0);
    expect(screen.getAllByRole('status').some(node => /不调用模型、不花钱/.test(node.textContent || ''))).toBe(true);
  });

  it('guides to setup instead of running when no AI service is configured', () => {
    const onRunNode = vi.fn();
    const onOpenSettings = vi.fn();
    render(<Harness initial={makeProject([createWorkflowNode('shot', 'video', { x: 120, y: 120 }, { prompt: '镜头' })])} onRunNode={onRunNode} onOpenSettings={onOpenSettings} />);

    openRunFromContextMenu('shot');
    expect(screen.getByTestId('workflow-no-key-guide')).toHaveTextContent('还没有配置 AI 服务');
    expect(onRunNode).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('workflow-no-key-open-settings'));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(onRunNode).not.toHaveBeenCalled();
    expect(screen.queryByTestId('workflow-no-key-guide')).toBeNull();

    openRunFromContextMenu('shot');
    fireEvent.click(screen.getByTestId('workflow-no-key-run-anyway'));
    expect(onRunNode).toHaveBeenCalledTimes(1);
    expect(onRunNode).toHaveBeenCalledWith('shot');
  });

  it('runs directly without the guide when a key is configured', () => {
    const onRunNode = vi.fn();
    const key = { id: 'k1', provider: 'custom', capabilities: ['video'], key: 'test-key-not-secret', baseUrl: 'https://example.invalid' } as unknown as UserApiKey;
    render(<Harness initial={makeProject([createWorkflowNode('shot', 'video', { x: 120, y: 120 }, { prompt: '镜头' })])} onRunNode={onRunNode} userApiKeys={[key]} />);

    openRunFromContextMenu('shot');
    expect(screen.queryByTestId('workflow-no-key-guide')).toBeNull();
    expect(onRunNode).toHaveBeenCalledTimes(1);
  });
});
