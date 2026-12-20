// 2026-12-18：点输入框旁的上下文用量先弹确认卡（用量 + 压缩 / 取消 + 不再提醒），会话菜单不再有「压缩上下文」；
// 空画布输入框的一句话经共享 Agent 面板的正常发送路径发出（autoSend），输入框有草稿时只追加不自动发。
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentContextMeter, COMPACT_CONFIRM_SKIP_KEY, type AgentContextMeterCopy } from '../components/agent/AgentContextMeter';
import { IrisAgentPanel } from '../components/agent/IrisAgentPanel';
import { createWorkflowProject } from '../components/workflow/store';
import { getManagedAgentConnection } from '../services/managedAgentConnection';
import { AGENT_CONTEXT_OVERFLOW_MESSAGE } from '../services/browserAgentKernel';
import { pushAgentGroup, useAgentGroupInboxStore } from '../stores/useAgentGroupInboxStore';
import type * as BrowserAgentKernelModule from '../services/browserAgentKernel';

const spies = vi.hoisted(() => ({
  send: vi.fn(async (_text: string) => undefined as unknown),
  compact: vi.fn(async () => ({ compacted: true, tokensBefore: 90_000, tokensAfter: 20_000 })),
}));

vi.mock('../services/managedAgentConnection', () => ({ getManagedAgentConnection: vi.fn() }));
vi.mock('../services/browserAgentKernel', async importOriginal => {
  const actual = await importOriginal<typeof BrowserAgentKernelModule>();
  class StubKernel {
    constructor(options: { projectId: string }) {
      const messages = ['一', '二', '三', '四'].flatMap((text, index) => [
        { id: `u${index}`, role: 'user', text },
        { id: `a${index}`, role: 'assistant', text: `回答${text}` },
      ]);
      const base: Record<string, unknown> = {
        openSession: async () => undefined,
        snapshot: async () => ({ sessionId: 's1', projectId: options.projectId, running: false, messages, contextUsage: { usedTokens: 90_400, maxTokens: 128_000, ratio: 0.706 } }),
        subscribe: () => () => undefined,
        close: async () => undefined,
        send: (text: string) => spies.send(text),
        compactContext: () => spies.compact(),
        listSessions: async () => [],
      };
      return new Proxy(base, { get: (target, prop) => (prop in target ? target[prop as string] : prop === 'then' ? undefined : async () => []) }) as unknown as StubKernel;
    }
  }
  return { ...actual, BrowserAgentKernel: StubKernel };
});

const key = {
  id: 'key-hark', provider: 'openai', key: 'sk-test', status: 'ok',
  routeMappings: [{ routeId: 'hark', order: 0, target: { kind: 'runtime-capability', capability: 'agent-text' } }],
  createdAt: 1, updatedAt: 1,
} as never;

async function mount(title: string) {
  const project = { ...createWorkflowProject(title), id: `project-${title}` };
  render(<IrisAgentPanel project={project} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} userApiKeys={[key]} />);
  const composer = await screen.findByLabelText('开始你的创作，或者 @ 引用工作流/节点/资源') as HTMLTextAreaElement;
  await waitFor(() => expect(composer).toBeEnabled());
  return composer;
}

const copy: AgentContextMeterCopy = {
  title: '压缩上下文',
  usage: (used, max, percent) => `约 ${used} / ${max} tokens · ${percent}%`,
  hint: '把早期对话整理成摘要，释放上下文',
  notNeeded: '对话还很短，无需压缩',
  compact: '压缩', cancel: '取消', skip: '不再提醒',
  meterTip: (used, max, percent) => `当前上下文约 ${used} / ${max} tokens（${percent}%），点击压缩`,
};

describe('AgentContextMeter', () => {
  beforeEach(() => localStorage.clear());

  it('click opens a confirm card; 取消 closes without compacting; 压缩 compacts', () => {
    const onCompact = vi.fn();
    render(<AgentContextMeter usage={{ usedTokens: 90_400, maxTokens: 128_000, ratio: 0.706 }} copy={copy} onCompact={onCompact} />);
    const meter = screen.getByTestId('agent-context-meter');
    expect(meter).toHaveAttribute('data-tip', expect.stringContaining('90,400'));
    expect(meter).not.toHaveAttribute('title');
    fireEvent.click(meter);
    const card = screen.getByRole('dialog', { name: '压缩上下文' });
    expect(within(card).getByTestId('agent-compact-confirm-usage')).toHaveTextContent('约 90,400 / 128,000 tokens · 71%');
    expect(within(card).getByRole('button', { name: '压缩' })).toHaveFocus();
    fireEvent.click(within(card).getByRole('button', { name: '取消' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onCompact).not.toHaveBeenCalled();
    fireEvent.click(meter);
    fireEvent.click(screen.getByRole('button', { name: '压缩' }));
    expect(onCompact).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(COMPACT_CONFIRM_SKIP_KEY)).toBeNull();
  });

  it('不再提醒 + 压缩 persists the choice; later clicks compact directly', () => {
    const onCompact = vi.fn();
    render(<AgentContextMeter usage={{ usedTokens: 90_400, maxTokens: 128_000, ratio: 0.706 }} copy={copy} onCompact={onCompact} />);
    fireEvent.click(screen.getByTestId('agent-context-meter'));
    fireEvent.click(screen.getByRole('checkbox', { name: '不再提醒' }));
    fireEvent.click(screen.getByRole('button', { name: '压缩' }));
    expect(localStorage.getItem(COMPACT_CONFIRM_SKIP_KEY)).toBe('1');
    fireEvent.click(screen.getByTestId('agent-context-meter'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onCompact).toHaveBeenCalledTimes(2);
  });

  it('checking 不再提醒 then cancelling does not persist; Escape and outside clicks close', () => {
    const onCompact = vi.fn();
    render(<div><button type="button">外面</button><AgentContextMeter usage={{ usedTokens: 9_000, maxTokens: 128_000, ratio: 0.07 }} copy={copy} onCompact={onCompact} /></div>);
    const meter = screen.getByTestId('agent-context-meter');
    fireEvent.click(meter);
    fireEvent.click(screen.getByRole('checkbox', { name: '不再提醒' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(meter).toHaveFocus();
    fireEvent.click(meter);
    fireEvent.pointerDown(screen.getByRole('button', { name: '外面' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(localStorage.getItem(COMPACT_CONFIRM_SKIP_KEY)).toBeNull();
    expect(onCompact).not.toHaveBeenCalled();
  });

  it('a short conversation says so and cannot be compacted', () => {
    render(<AgentContextMeter usage={{ usedTokens: 2_000, maxTokens: 128_000, ratio: 0.02 }} tooShort copy={copy} onCompact={vi.fn()} />);
    fireEvent.click(screen.getByTestId('agent-context-meter'));
    const card = screen.getByRole('dialog');
    expect(card).toHaveTextContent('对话还很短，无需压缩');
    expect(within(card).getByRole('button', { name: '压缩' })).toBeDisabled();
    expect(within(card).getByRole('button', { name: '取消' })).toHaveFocus();
  });
});

describe('Iris Agent panel · compact entry points', () => {
  beforeEach(() => {
    localStorage.clear();
    spies.send.mockReset().mockResolvedValue(undefined);
    spies.compact.mockClear();
    vi.mocked(getManagedAgentConnection).mockResolvedValue(null as never);
    useAgentGroupInboxStore.setState({ pendingGroup: null, pendingDiscussion: null });
  });

  it('the meter asks first, then compacts through the kernel', async () => {
    await mount('meter');
    const meter = await screen.findByTestId('agent-context-meter');
    fireEvent.click(meter);
    expect(spies.compact).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('agent-compact-confirm-go'));
    await waitFor(() => expect(spies.compact).toHaveBeenCalledTimes(1));
  });

  it('the session menu no longer carries 压缩上下文; copy points to the meter or /compact', () => {
    const source = readFileSync(resolve(__dirname, '../components/agent/IrisAgentPanel.tsx'), 'utf8');
    expect(source).not.toMatch(/role="menuitem"[^\n]*handleCompactContext/);
    expect(source).not.toContain("t('agentPanel.compactContextHint')}</small>");
    expect(AGENT_CONTEXT_OVERFLOW_MESSAGE).toContain('/compact');
    expect(AGENT_CONTEXT_OVERFLOW_MESSAGE).not.toContain('会话菜单');
  });

  it('an empty-canvas ask (autoSend) goes out through the normal send path', async () => {
    await mount('ask');
    act(() => { pushAgentGroup({ nodeIds: [], label: '画布请求', prompt: '给奶蛙做一个扁平 LOGO', autoSend: true }); });
    await waitFor(() => expect(spies.send).toHaveBeenCalledTimes(1));
    expect(spies.send.mock.calls[0][0]).toContain('给奶蛙做一个扁平 LOGO');
  });

  it('with a draft in the composer an autoSend ask is only appended, never sent', async () => {
    const composer = await mount('draft');
    fireEvent.change(composer, { target: { value: '我的草稿' } });
    act(() => { pushAgentGroup({ nodeIds: [], label: '画布请求', prompt: '做个海报', autoSend: true }); });
    await waitFor(() => expect(composer.value).toBe('我的草稿\n做个海报'));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(spies.send).not.toHaveBeenCalled();
  });
});
