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

    expect(await screen.findByText('今天想做点什么？')).toBeInTheDocument();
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

    // 权限模式（2026-12-20 起按对话，带字的按钮）：询问 / 自动 / 完全访问；说明在菜单与 tooltip 里。
    fireEvent.click(screen.getByRole('button', { name: /^审批模式：/ }));
    expect(screen.getByText('读取直接做；每次改画布或执行前都先问你')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^完全访问/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: /^完全访问/ }));
    expect(screen.getByRole('button', { name: '审批模式：完全访问' })).toHaveAttribute('data-tip', expect.stringContaining('完全访问'));
    // 完全访问只管这段对话，不会变成新对话的默认值。
    expect(localStorage.getItem('iris.agent.approvalMode')).not.toBe('yolo');
    fireEvent.click(screen.getByRole('button', { name: /^审批模式：/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^自动/ }));
    expect(screen.getByRole('button', { name: '审批模式：自动' })).toHaveAttribute('data-tip', expect.stringContaining('自动'));
    // 「自动」现在是 write（改画布不问、执行仍问）；完全访问才是 yolo。
    expect(localStorage.getItem('iris.agent.approvalMode')).toBe('write');

    fireEvent.click(screen.getByRole('button', { name: '选择制作 Skill' }));
    fireEvent.click(screen.getByRole('button', { name: '添加 VOX Skill' }));
    expect(await screen.findByRole('button', { name: '移除 VOX Skill' })).toBeInTheDocument();
  });

  it('applies reversible Agent edits directly and confirms only irreversible deletes', async () => {
    // 默认是「询问」（2026-12-01，原名「手动」）；本用例测的是「自动」(write，原名「智能」) 模式下可逆修改直接执行。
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
    expect(screen.queryByRole('button', { name: /^本会话/ })).not.toBeInTheDocument();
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
    // 权限模式按钮：选「询问」。
    fireEvent.click(screen.getByRole('button', { name: /^审批模式：/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^询问/ }));
    StubEventSource.current!.emit('tool_call', {
      requestId: 'request-manual-create',
      envelope: {
        id: 'command-manual-create', command: 'workflow.node.create',
        args: { type: 'image', title: '待确认主视觉' }, source: 'agent', idempotencyKey: 'manual-create-v1',
      },
    });

    expect(await screen.findByRole('alertdialog', { name: 'Agent 请求确认' })).toBeInTheDocument();
    expect(useWorkflowStore.getState().projects[0].nodes).toHaveLength(0);
    // 由模式发起的询问可以「本会话不再询问「<范围>」」：同一工具、同一 tier 在本会话里不再询问（选项写明范围）。
    fireEvent.click(screen.getByRole('button', { name: /^本会话(不再询问「.+」|总是允许此工具)$/ }));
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

    fireEvent.change(screen.getByPlaceholderText('说你想做什么，/ 用技能，@ 引用画布'), {
      target: { value: '制作一个 30 秒中文剪纸解释视频' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    await waitFor(() => expect(turnBodies).toEqual([expect.objectContaining({
      projectId: project.id,
      prompt: '制作一个 30 秒中文剪纸解释视频',
      skillAttachment: expect.objectContaining({
        id: 'community.vox-director',
        version: '1.1.0',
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
    const input = await screen.findByPlaceholderText('说你想做什么，/ 用技能，@ 引用画布');
    fireEvent.change(input, { target: { value: '参考 @主' } });
    fireEvent.click(screen.getByRole('option', { name: /主视频/ }));
    fireEvent.click(screen.getByRole('button', { name: '定位节点 主视频' }));
    expect(onFocusNode).toHaveBeenCalledWith('video-node');
    // @ 选中后正文里留下行内 token（同 Prompt Bar），接着写下一个 @。
    expect((input as HTMLTextAreaElement).value).toBe('参考 @主视频 ');
    fireEvent.change(input, { target: { value: '参考 @主视频 和 @角色' } });
    fireEvent.click(screen.getByRole('option', { name: /角色定帧/ }));
    expect((input as HTMLTextAreaElement).value).toBe('参考 @主视频 和 @角色定帧 ');
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(turnBodies[0]?.prompt).toContain('@主视频（工作流节点 nodeId=video-node）'));
    expect(turnBodies[0]?.prompt).toContain('@角色定帧（我的素材 assetId=asset-1）');
    expect(turnBodies[0]?.prompt).toContain('参考 @主视频 和 @角色定帧');
  });

  it('@ inserts an inline mention at the caret, numbers same-titled nodes, and keeps context in sync with the token', async () => {
    const base = createWorkflowProject('临时').nodes[0];
    const project = { ...createWorkflowProject('行内引用'), id: 'project-inline-mention', nodes: [
      { ...base, id: 'img-a', type: 'image' as const, title: '图片' },
      { ...base, id: 'img-b', type: 'image' as const, title: '图片' },
    ] };
    const turnBodies: Array<{ prompt?: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      if (String(input).includes('/agent/flovart/turn')) {
        turnBodies.push(JSON.parse(String(init?.body)));
        return new Response('', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
      }
      return new Response(JSON.stringify({ sessionId: 'session-inline', projectId: project.id, running: false, messages: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));
    render(<IrisAgentPanel project={project} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} />);
    const input = await screen.findByPlaceholderText('说你想做什么，/ 用技能，@ 引用画布') as HTMLTextAreaElement;
    const chips = () => within(screen.queryByLabelText('已引用内容') || document.createElement('div')).queryAllByRole('button', { name: /^定位节点 / }).map(button => button.getAttribute('aria-label'));

    // 句中光标处输入 @：键盘 ↓ + Enter 选第二张，token 写在光标处而不是末尾。
    fireEvent.change(input, { target: { value: '把@ 换成夜景', selectionStart: 2, selectionEnd: 2 } });
    expect(screen.getByRole('option', { name: /图片1/ })).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input.value).toBe('把@图片2 换成夜景');
    expect(chips()).toEqual(['定位节点 图片2']);

    // Backspace 紧跟 token：整个 @图片2 一次删掉，引用 chip 一并移除。
    input.setSelectionRange(5, 5);
    fireEvent.keyDown(input, { key: 'Backspace' });
    expect(input.value).toBe('把 换成夜景');
    expect(chips()).toEqual([]);

    // 再次 @ 两张；删掉 chip 时正文里的 token 也去掉；改写正文删 token 时引用也去掉。
    fireEvent.change(input, { target: { value: '@' } });
    fireEvent.click(screen.getByRole('option', { name: /图片1/ }));
    fireEvent.change(input, { target: { value: '@图片1 和 @' } });
    fireEvent.click(screen.getByRole('option', { name: /图片2/ }));
    expect(input.value).toBe('@图片1 和 @图片2 ');
    expect(chips()).toEqual(['定位节点 图片1', '定位节点 图片2']);
    fireEvent.click(within(screen.getByLabelText('已引用内容')).getAllByRole('button', { name: /移除/ })[1]);
    expect(input.value).toBe('@图片1 和 ');
    expect(chips()).toEqual(['定位节点 图片1']);

    fireEvent.change(input, { target: { value: '@图片1 干了什么？' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(turnBodies[0]?.prompt).toContain('@图片1 干了什么？'));
    expect(turnBodies[0]?.prompt).toContain('- @图片1（工作流节点 nodeId=img-a）');
    expect(turnBodies[0]?.prompt).not.toContain('img-b');
  });

  it('@ menu lists Iris categories in order; 技能 inserts "使用 @技能 技能 " for this message only; Backspace over the pill drops it', async () => {
    const project = { ...createWorkflowProject('技能引用'), id: 'project-mention-skill', nodes: [
      { ...createWorkflowProject('临时').nodes[0], id: 'img-1', type: 'image' as const, title: '海报' },
    ] };
    const turnBodies: Array<{ prompt?: string; skillAttachment?: { id?: string } | null }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      if (String(input).includes('/agent/flovart/turn')) {
        turnBodies.push(JSON.parse(String(init?.body)));
        return new Response('', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
      }
      return new Response(JSON.stringify({ sessionId: 'session-skill', projectId: project.id, running: false, messages: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));
    render(<IrisAgentPanel project={project} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} />);
    const input = await screen.findByPlaceholderText('说你想做什么，/ 用技能，@ 引用画布') as HTMLTextAreaElement;

    fireEvent.change(input, { target: { value: '先看看 @' } });
    const menu = screen.getByTestId('agent-mention-menu');
    // 一级分类按用户给的顺序；jsdom 没有本地文件夹直读能力，「本地文件」不出现（不造假入口）。
    expect(within(menu).getAllByRole('menuitem').map(item => item.textContent)).toEqual(['上传文件', '画布素材', '技能', '保存资产']);

    // 键盘：← 回到分类列，↓ 到 技能，→ 进入二级列表，Enter 选第一个技能。
    fireEvent.keyDown(input, { key: 'ArrowLeft' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(within(menu).getByRole('menuitem', { name: '技能' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(menu).getByRole('listbox', { name: '技能' })).toBeInTheDocument();
    expect(within(menu).getByRole('textbox', { name: '搜索技能' })).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'ArrowRight' });
    expect(within(menu).getByRole('option', { name: /VOX Skill/ })).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(input.value).toBe('先看看 使用 @VOX Skill 技能 ');
    expect(within(screen.getByTestId('agent-composer-pills')).getByText('@VOX Skill').tagName).toBe('MARK');
    // @ 的技能只跟着这条消息，不是 / 那样的会话绑定：不出现「移除 VOX Skill」绑定标签。
    expect(screen.queryByRole('button', { name: '移除 VOX Skill' })).not.toBeInTheDocument();

    // Backspace 紧跟技能 token：整颗胶囊一次删掉，这个技能也不再带上。
    const end = '先看看 使用 @VOX Skill'.length;
    input.setSelectionRange(end, end);
    fireEvent.keyDown(input, { key: 'Backspace' });
    expect(input.value).toBe('先看看 使用  技能 ');
    expect(screen.queryByTestId('agent-composer-pills')).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: '先看看' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(turnBodies).toHaveLength(1));
    expect(turnBodies[0].prompt).not.toContain('iris_turn_skills');
    expect(turnBodies[0].prompt).not.toContain('本轮技能');
  });

  it('@ 多个技能都在这一条消息里生效（正文顺序、去重），发出后清空，下一条不再带；气泡里技能显示成胶囊', async () => {
    const { useUserSkillsStore } = await import('../stores/useUserSkillsStore');
    const previous = useUserSkillsStore.getState().skills;
    useUserSkillsStore.setState({ skills: [{ id: 'user-storyboard', name: '分镜助手', slug: 'storyboard', description: '拆分镜', prompt: '每个镜头写景别和时长。', createdAt: '2026-12-01T00:00:00.000Z', enabled: true }] });
    try {
      const project = { ...createWorkflowProject('多技能'), id: 'project-multi-skill' };
      const turnBodies: Array<{ prompt?: string; skillAttachment?: { id?: string } | null }> = [];
      vi.stubGlobal('fetch', vi.fn(async (input, init) => {
        if (String(input).includes('/agent/flovart/turn')) {
          turnBodies.push(JSON.parse(String(init?.body)));
          return new Response('', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
        }
        return new Response(JSON.stringify({ sessionId: 'session-multi', projectId: project.id, running: false, messages: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }));
      render(<IrisAgentPanel project={project} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} />);
      const input = await screen.findByPlaceholderText('说你想做什么，/ 用技能，@ 引用画布') as HTMLTextAreaElement;

      // 先 @ 分镜助手，再 @ VOX：第二个是追加，不是替换。
      fireEvent.change(input, { target: { value: '@分镜' } });
      fireEvent.click(within(screen.getByTestId('agent-mention-menu')).getByRole('option', { name: /分镜助手/ }));
      expect(input.value).toBe('使用 @分镜助手 技能 ');
      fireEvent.change(input, { target: { value: '使用 @分镜助手 技能 再 @vox' } });
      fireEvent.click(within(screen.getByTestId('agent-mention-menu')).getByRole('option', { name: /VOX Skill/ }));
      expect(input.value).toBe('使用 @分镜助手 技能 再 使用 @VOX Skill 技能 ');
      const pills = within(screen.getByTestId('agent-composer-pills')).getAllByText(/^@/).map(item => item.textContent);
      expect(pills).toEqual(['@分镜助手', '@VOX Skill']);

      fireEvent.change(input, { target: { value: '使用 @分镜助手 技能 再 使用 @VOX Skill 技能 做 30 秒短片' } });
      fireEvent.click(screen.getByRole('button', { name: '发送' }));
      await waitFor(() => expect(turnBodies).toHaveLength(1));
      const first = turnBodies[0];
      // 两个技能都随这一轮带上，按正文顺序；不走会话绑定（skillAttachment 为空）。
      expect(first.skillAttachment).toBeNull();
      expect(first.prompt).toContain('本轮技能：\n- @分镜助手（skillId=user-storyboard）\n- @VOX Skill（skillId=community.vox-director）');
      expect(first.prompt).toContain('<iris_turn_skills>');
      expect(first.prompt).toContain('每个镜头写景别和时长。');
      expect(first.prompt!.indexOf('技能「分镜助手」')).toBeLessThan(first.prompt!.indexOf('技能「VOX Skill」'));
      expect(first.prompt).toContain('使用 @分镜助手 技能 再 使用 @VOX Skill 技能 做 30 秒短片');

      // 发出后输入框清空，不残留技能。
      expect(input.value).toBe('');
      expect(screen.queryByTestId('agent-composer-pills')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '移除 VOX Skill' })).not.toBeInTheDocument();

      // 气泡：正文里的 @技能 是行内胶囊。
      const bubbleSkills = await waitFor(() => {
        const found = Array.from(document.querySelectorAll('.agent-mention-pill--skill')).map(item => item.textContent);
        expect(found).toEqual(['分镜助手', 'VOX Skill']);
        return found;
      });
      expect(bubbleSkills).toHaveLength(2);

      // 下一条不 @：不再带任何技能。
      await waitFor(() => expect(screen.getByRole('button', { name: '发送' })).toBeInTheDocument());
      fireEvent.change(input, { target: { value: '再来一版' } });
      fireEvent.click(screen.getByRole('button', { name: '发送' }));
      await waitFor(() => expect(turnBodies).toHaveLength(2));
      expect(turnBodies[1].skillAttachment).toBeNull();
      expect(turnBodies[1].prompt).not.toContain('iris_turn_skills');
      expect(turnBodies[1].prompt).not.toContain('本轮技能');
    } finally {
      useUserSkillsStore.setState({ skills: previous });
    }
  });

  it('@ → 上传文件 attaches the file for this turn with an inline pill; removing either side removes the other', async () => {
    const project = { ...createWorkflowProject('上传引用'), id: 'project-mention-upload' };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ sessionId: 'session-upload', projectId: project.id, running: false, messages: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
    const createObjectURL = vi.fn(() => 'blob:mention');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    render(<IrisAgentPanel project={project} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} />);
    const input = await screen.findByPlaceholderText('说你想做什么，/ 用技能，@ 引用画布') as HTMLTextAreaElement;
    const fileInput = screen.getByTestId('agent-mention-upload') as HTMLInputElement;
    const click = vi.spyOn(fileInput, 'click').mockImplementation(() => undefined);

    fireEvent.change(input, { target: { value: '参考 @' } });
    fireEvent.click(within(screen.getByTestId('agent-mention-menu')).getByRole('menuitem', { name: '上传文件' }));
    expect(click).toHaveBeenCalled();
    fireEvent.change(fileInput, { target: { files: [new File(['x'], 'cat.png', { type: 'image/png' })] } });
    expect(input.value).toBe('参考 @cat.png ');
    expect(screen.getByRole('button', { name: '移除附件 cat.png' })).toBeInTheDocument();
    expect(within(screen.getByTestId('agent-composer-pills')).getByText('@cat.png').tagName).toBe('MARK');

    // 删正文里的 token → 附件移除。
    fireEvent.change(input, { target: { value: '参考 ' } });
    await waitFor(() => expect(screen.queryByRole('button', { name: '移除附件 cat.png' })).not.toBeInTheDocument());

    // 再加一次，从附件托盘删 → 正文 token 一并去掉。
    fireEvent.change(input, { target: { value: '参考 @' } });
    fireEvent.click(within(screen.getByTestId('agent-mention-menu')).getByRole('menuitem', { name: '上传文件' }));
    fireEvent.change(fileInput, { target: { files: [new File(['x'], 'cat.png', { type: 'image/png' })] } });
    expect(input.value).toBe('参考 @cat.png ');
    fireEvent.click(screen.getByRole('button', { name: '移除附件 cat.png' }));
    expect(input.value).toBe('参考 ');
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
      skillVersion: '1.1.0',
      skillName: 'VOX Skill',
      prompt: '从当前画布制作 VOX 短片',
    });

    render(<IrisAgentPanel project={project} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} />);
    expect(await screen.findByRole('button', { name: '移除 VOX Skill' })).toBeInTheDocument();
    resolveSession();
    await screen.findByPlaceholderText('说你想做什么，/ 用技能，@ 引用画布');

    expect(screen.getByRole('button', { name: '移除 VOX Skill' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('从当前画布制作 VOX 短片')).toBeInTheDocument();
  });
});
