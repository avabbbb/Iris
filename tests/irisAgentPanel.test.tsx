import { within, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IrisAgentPanel } from '../components/agent/IrisAgentPanel';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import { getManagedAgentConnection } from '../services/managedAgentConnection';
import { queuePendingProductionSkill } from '../stores/useProductionSkillComposerStore';

vi.mock('../services/managedAgentConnection', () => ({
  getManagedAgentConnection: vi.fn(),
}));

class StubEventSource {
  static current?: StubEventSource;
  onerror: (() => void) | null = null;
  private listeners = new Map<string, Array<(event: Event) => void>>();

  constructor() { StubEventSource.current = this; }
  addEventListener(type: string, listener: (event: Event) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) || []), listener]);
  }
  emit(type: string, data: unknown) {
    this.listeners.get(type)?.forEach(listener => listener(new MessageEvent(type, { data: JSON.stringify(data) })));
  }
  close() {}
}

describe('Iris Agent panel', () => {
  afterEach(() => vi.unstubAllGlobals());

  beforeEach(() => {
    localStorage.removeItem('iris.agent.approvalMode');
    localStorage.removeItem('iris.agent.toolApproval');
    vi.mocked(getManagedAgentConnection).mockResolvedValue({
      state: 'ready',
      url: 'http://127.0.0.1:17372',
      token: 'desktop-token',
      managed: true,
    });
  });

  it('shows a localized configuration state while keeping retry available', async () => {
    const onOpenSettings = vi.fn();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
        sessionId: 'session-1',
        projectId: 'project-1',
        running: false,
        messages: [{
          id: 'assistant-error',
          role: 'assistant',
          text: '',
          error: 'No agent-text route is configured',
        }],
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })));

    render(<IrisAgentPanel project={{ ...createWorkflowProject('Agent 项目'), id: 'project-1' }} onActivityChange={vi.fn()} onOpenSettings={onOpenSettings} />);

    expect(await screen.findByText('还没有可用的文本模型：请添加一个带文本模型的 OpenAI 兼容 API Key，或在下方“选择模型”里选一个。')).toBeInTheDocument();
    expect(screen.queryByText('No agent-text route is configured')).not.toBeInTheDocument();

    const composer = screen.getByPlaceholderText('请添加文本 API Key，或在“选择模型”里选一个模型');
    // Lane15 credential wall: the cold-open config error carries one real
    // product action, 'Add API key', which opens Settings. No offline mode.
    const card = screen.getByTestId('agent-setup-card');
    expect(card).toHaveTextContent('添加 API Key');
    expect(card).not.toHaveTextContent('离线');
    fireEvent.click(screen.getByRole('button', { name: /添加 API Key/ }));
    expect(onOpenSettings).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('agent-browse-first')).not.toBeInTheDocument();
    expect(composer).toBeEnabled();
    fireEvent.change(composer, { target: { value: '配置完成后重试' } });
    await waitFor(() => expect(screen.getByRole('button', { name: '发送' })).toBeEnabled());
  });

  it('points to a text-model key (not an offline collaborator) when the web panel has no text route', async () => {
    // Lane15 gap #15: with no managed agent AND no agent-text credential the
    // panel must not die on '仅桌面端可用'; it explains the missing host in
    // product language. The offline browsing deck was removed in 0.3.0.
    vi.mocked(getManagedAgentConnection).mockRejectedValueOnce(new Error('fetch failed'));
    const project = { ...createWorkflowProject('空白项目'), id: 'project-blank', nodes: [] };
    render(<IrisAgentPanel project={project} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} />);

    const card = await screen.findByTestId('agent-setup-card');
    // 网页端缺的是文本模型 Key（不是协作方离线）：给出能直接操作的指引，不再报需要 Codex / Claude / OpenCode。
    expect(card).toHaveTextContent('API Key');
    expect(card).not.toHaveTextContent('OpenCode');
    expect(card).not.toHaveTextContent('spawn');
    expect(card).not.toHaveTextContent('仅桌面端');
    expect(within(card).queryByRole('button', { name: /先逛逛|离线/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('agent-browse-first')).not.toBeInTheDocument();
  });


  it('mirrors the LibTV Agent opening flow: empty state quick actions, Skill picker, and autonomy menu', async () => {
    const project = { ...createWorkflowProject('Agent 空态'), id: 'project-empty' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      sessionId: 'session-empty', projectId: project.id, running: false, messages: [],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })));

    render(<IrisAgentPanel project={project} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} />);

    expect(await screen.findByText('让 Iris Agent 辅助你的无限创意')).toBeInTheDocument();
    for (const label of ['感知画布开始创作', '从爆款预设开始剧本原创', '上传故事来改编', '批量优化提示词']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('button', { name: '感知画布开始创作' }));
    expect((screen.getByLabelText('开始你的创作，或者 @ 引用工作流/节点/资源') as HTMLTextAreaElement).value).toContain('读取当前画布');
    // 创作模式在「+」菜单里；非默认时底栏只出现一个可移除的小标签。
    expect(screen.queryByTestId('agent-creation-mode-tag')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '添加附件' }));
    fireEvent.click(within(screen.getByRole('group', { name: '创作模式' })).getByRole('menuitemradio', { name: /视频创作/ }));
    expect(screen.queryByRole('menu', { name: '添加附件' })).not.toBeInTheDocument();
    expect(screen.getByTestId('agent-creation-mode-tag')).toHaveTextContent('视频创作');
    fireEvent.click(screen.getByRole('button', { name: '恢复全能创作' }));
    expect(screen.queryByTestId('agent-creation-mode-tag')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '选择制作 Skill' }));
    expect(screen.getByRole('dialog', { name: 'Skill' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    expect(screen.getByRole('combobox', { name: '搜索技能' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '关闭 Skill' }));

    // 审批模式只剩图标按钮：当前模式在读屏名与 tooltip 里。
    fireEvent.click(screen.getByRole('button', { name: /^审批模式：/ }));
    expect(screen.getByText('读取直接执行；每次修改或执行前询问')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^自动/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: /^自动/ }));
    expect(screen.getByRole('button', { name: '审批模式：自动' })).toHaveAttribute('title', expect.stringContaining('自动'));
    expect(localStorage.getItem('iris.agent.approvalMode')).toBe('yolo');
    // 审批模式只剩图标按钮：当前模式在读屏名与 tooltip 里。
    fireEvent.click(screen.getByRole('button', { name: /^审批模式：/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^智能/ }));
    expect(screen.getByRole('button', { name: '审批模式：智能' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '选择制作 Skill' }));
    fireEvent.click(screen.getByRole('button', { name: '添加 VOX Skill' }));
    expect(await screen.findByRole('button', { name: '移除 VOX Skill' })).toBeInTheDocument();
  });

  it('applies reversible Agent edits directly and confirms only irreversible deletes', async () => {
    // 默认是「手动」（2026-12-01）；本用例测的是「智能」(write) 模式下可逆修改直接执行。
    localStorage.setItem('iris.agent.approvalMode', 'write');
    const project = { ...createWorkflowProject('Agent 项目'), id: 'project-1' };
    const onActivityChange = vi.fn();
    useWorkflowStore.setState({ projects: [project], activeProjectId: project.id });
    vi.stubGlobal('EventSource', StubEventSource);
    vi.stubGlobal('fetch', vi.fn(async input => {
      const url = String(input);
      return new Response(JSON.stringify(url.includes('/agent/flovart/session')
        ? { sessionId: 'session-1', projectId: project.id, running: false, messages: [] }
        : { ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }));

    render(<IrisAgentPanel project={project} onActivityChange={onActivityChange} onOpenSettings={vi.fn()} />);
    await waitFor(() => expect(StubEventSource.current).toBeDefined());
    StubEventSource.current!.emit('tool_call', {
      requestId: 'request-1',
      envelope: {
        id: 'command-1',
        command: 'workflow.node.create',
        args: { type: 'image', title: '主视觉' },
        source: 'agent',
        idempotencyKey: 'agent-create-outline-v1',
      },
    });

    await waitFor(() => expect(useWorkflowStore.getState().projects[0].nodes).toHaveLength(1));
    expect(screen.queryByRole('alertdialog', { name: 'Agent 请求确认' })).not.toBeInTheDocument();

    const createdId = useWorkflowStore.getState().projects[0].nodes[0].id;
    StubEventSource.current!.emit('tool_call', {
      requestId: 'request-2',
      envelope: {
        id: 'command-2',
        command: 'workflow.node.delete',
        args: { nodeId: createdId },
        source: 'agent',
        idempotencyKey: 'agent-delete-outline-v1',
      },
    });

    const card = await screen.findByRole('alertdialog', { name: 'Agent 请求确认' });
    // 一句人话：动作 + 节点标题，不再出现内部命令名或节点 ID。
    expect(card).toHaveTextContent('删除「主视觉」');
    expect(card).not.toHaveTextContent('workflow.node.delete');
    expect(card).not.toHaveTextContent(createdId);
    // 删除是安全覆盖：只能逐次确认，不提供会话授权。
    expect(screen.queryByRole('button', { name: '本会话总是允许此工具' })).not.toBeInTheDocument();
    expect(onActivityChange).toHaveBeenCalledWith('waiting');
    fireEvent.click(screen.getByRole('button', { name: '拒绝' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog', { name: 'Agent 请求确认' })).not.toBeInTheDocument());
    expect(useWorkflowStore.getState().projects[0].nodes).toHaveLength(1);

    // 文本节点是备注：Agent 来源建 text 节点被拒绝（NOTE_IS_ANNOTATION），画布不变。
    StubEventSource.current!.emit('tool_call', {
      requestId: 'request-3',
      envelope: {
        id: 'command-3',
        command: 'workflow.node.create',
        args: { type: 'text', title: '脚本大纲' },
        source: 'agent',
        idempotencyKey: 'agent-create-outline-v1',
      },
    });
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([, init]) => String((init as RequestInit | undefined)?.body || '').includes('NOTE_IS_ANNOTATION'))).toBe(true));
    expect(useWorkflowStore.getState().projects[0].nodes).toHaveLength(1);
  });

  it('pauses reversible writes in manual mode without bypassing high-risk confirmation', async () => {
    const project = { ...createWorkflowProject('手动 Agent 项目'), id: 'project-manual' };
    useWorkflowStore.setState({ projects: [project], activeProjectId: project.id });
    vi.stubGlobal('EventSource', StubEventSource);
    vi.stubGlobal('fetch', vi.fn(async input => new Response(JSON.stringify(String(input).includes('/agent/flovart/session')
      ? { sessionId: 'session-manual', projectId: project.id, running: false, messages: [] }
      : { ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } })));

    render(<IrisAgentPanel project={project} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} />);
    await waitFor(() => expect(StubEventSource.current).toBeDefined());
    // 审批模式只剩图标按钮：当前模式在读屏名与 tooltip 里。
    fireEvent.click(screen.getByRole('button', { name: /^审批模式：/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^手动/ }));
    StubEventSource.current!.emit('tool_call', {
      requestId: 'request-manual-create',
      envelope: {
        id: 'command-manual-create', command: 'workflow.node.create',
        args: { type: 'image', title: '待确认主视觉' }, source: 'agent', idempotencyKey: 'manual-create-v1',
      },
    });

    expect(await screen.findByRole('alertdialog', { name: 'Agent 请求确认' })).toBeInTheDocument();
    expect(useWorkflowStore.getState().projects[0].nodes).toHaveLength(0);
    // 由模式发起的询问可以「本会话总是允许此工具」：同一工具、同一 tier 在本会话里不再询问。
    fireEvent.click(screen.getByRole('button', { name: '本会话总是允许此工具' }));
    await waitFor(() => expect(useWorkflowStore.getState().projects[0].nodes).toHaveLength(1));
    StubEventSource.current!.emit('tool_call', {
      requestId: 'request-manual-create-2',
      envelope: {
        id: 'command-manual-create-2', command: 'workflow.node.create',
        args: { type: 'image', title: '第二张主视觉' }, source: 'agent', idempotencyKey: 'manual-create-v2',
      },
    });
    await waitFor(() => expect(useWorkflowStore.getState().projects[0].nodes).toHaveLength(2));
    expect(screen.queryByRole('alertdialog', { name: 'Agent 请求确认' })).not.toBeInTheDocument();
  });

  it('sends a selected Production Skill as a typed attachment to the main PI turn', async () => {
    const project = { ...createWorkflowProject('Agent 项目'), id: 'project-1' };
    const turnBodies: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes('/agent/flovart/turn')) {
        turnBodies.push(JSON.parse(String(init?.body)));
        return new Response('', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
      }
      return new Response(JSON.stringify({
        sessionId: 'session-1',
        projectId: project.id,
        running: false,
        messages: [],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));

    render(<IrisAgentPanel project={project} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: '选择制作 Skill' }));
    fireEvent.click(screen.getByRole('button', { name: '添加 VOX Skill' }));
    expect(await screen.findByRole('button', { name: '移除 VOX Skill' })).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('告诉 Iris Agent 你想制作什么'), {
      target: { value: '制作一个 30 秒中文剪纸解释视频' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    await waitFor(() => expect(turnBodies).toEqual([expect.objectContaining({
      projectId: project.id,
      prompt: '制作一个 30 秒中文剪纸解释视频',
      skillAttachment: expect.objectContaining({
        id: 'community.vox-director',
        version: '1.0.0',
        contentHash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
      }),
    })]));
  });

  it('selects @ workflow and asset references, focuses node chips, and sends bound context', async () => {
    const project = { ...createWorkflowProject('引用项目'), id: 'project-reference', nodes: [
      { ...createWorkflowProject('临时').nodes[0], id: 'video-node', type: 'video' as const, title: '主视频' },
    ] };
    const onFocusNode = vi.fn();
    const turnBodies: Array<{ prompt?: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      if (String(input).includes('/agent/flovart/turn')) {
        turnBodies.push(JSON.parse(String(init?.body)));
        return new Response('', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
      }
      return new Response(JSON.stringify({ sessionId: 'session-ref', projectId: project.id, running: false, messages: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));
    render(<IrisAgentPanel project={project} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} onFocusNode={onFocusNode} assetLibrary={{ folders: [], items: [{ id: 'asset-1', name: '角色定帧', folderIds: [], tags: [], dataUrl: 'data:image/png;base64,AA==', mimeType: 'image/png', width: 512, height: 512, createdAt: 1 }] }} />);
    const input = await screen.findByPlaceholderText('告诉 Iris Agent 你想制作什么');
    fireEvent.change(input, { target: { value: '参考 @主' } });
    fireEvent.click(screen.getByRole('option', { name: /主视频/ }));
    fireEvent.click(screen.getByRole('button', { name: '定位节点 主视频' }));
    expect(onFocusNode).toHaveBeenCalledWith('video-node');
    fireEvent.change(input, { target: { value: '和 @角色' } });
    fireEvent.click(screen.getByRole('option', { name: /角色定帧/ }));
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(turnBodies[0]?.prompt).toContain('@主视频（工作流节点 nodeId=video-node）'));
    expect(turnBodies[0]?.prompt).toContain('@角色定帧（我的素材 assetId=asset-1）');
  });

  it('keeps a queued Production Skill when the restored session snapshot arrives later', async () => {
    const project = { ...createWorkflowProject('VOX 排队项目'), id: 'project-queued-skill' };
    let resolveSession!: () => void;
    const sessionResponse = new Promise<Response>(resolve => {
      resolveSession = () => resolve(new Response(JSON.stringify({
        sessionId: 'session-queued',
        projectId: project.id,
        running: false,
        messages: [],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    });
    vi.stubGlobal('fetch', vi.fn((input) => (
      String(input).includes('/agent/flovart/session')
        ? sessionResponse
        : Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    )));
    queuePendingProductionSkill({
      projectId: project.id,
      skillId: 'community.vox-director',
      skillVersion: '1.0.0',
      skillName: 'VOX Skill',
      prompt: '从当前画布制作 VOX 短片',
    });

    render(<IrisAgentPanel project={project} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} />);
    expect(await screen.findByRole('button', { name: '移除 VOX Skill' })).toBeInTheDocument();
    resolveSession();
    await screen.findByPlaceholderText('告诉 Iris Agent 你想制作什么');

    expect(screen.getByRole('button', { name: '移除 VOX Skill' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('从当前画布制作 VOX 短片')).toBeInTheDocument();
  });

  it('activates BYOA mode without showing API key error wall when local Bridge detects installed Codex/Claude', async () => {
    const project = { ...createWorkflowProject('BYOA 协同项目'), id: 'project-byoa-ready' };
    vi.stubGlobal('fetch', vi.fn(async input => {
      const url = String(input);
      if (url.includes('/exec/capabilities')) {
        return new Response(JSON.stringify({ runtimes: { ffmpeg: { installed: true } } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/external-agents/status')) {
        return new Response(JSON.stringify({ agents: { codex: { installed: true, version: '0.1.0' }, claude: { installed: false } } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({
        sessionId: 'session-byoa',
        projectId: project.id,
        running: false,
        messages: [{ id: 'old-err', role: 'assistant', text: '', error: 'No agent-text route is configured' }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));

    render(<IrisAgentPanel project={project} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} userApiKeys={[]} />);

    const strip = await screen.findByTestId('agent-byoa-ready-strip');
    expect(strip).toHaveTextContent('BYOA · LIVE');
    expect(strip).toHaveTextContent('Codex');
    expect(strip).toHaveTextContent('免填内置 API Key');
    expect(screen.queryByTestId('agent-setup-card')).not.toBeInTheDocument();
    expect(screen.queryByText(/还没有可用的文本模型/)).not.toBeInTheDocument();
  });
});
