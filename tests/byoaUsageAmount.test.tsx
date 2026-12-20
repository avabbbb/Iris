// 外部 Agent 运行用量（2026-12-14）：界面写实际用了多少（「Codex · gpt-5.5 · 3.2 万 token」），只有读不到才写「用量未知（可能已消耗）」；
// 失败不自动重试，手动重来要多一步确认（确认句带上上次用量）；每次运行都记进设置「用量」账本。
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentChatPageSidebar } from '../components/agent/AgentChatPageSidebar';
import { naiwaTeamRoster } from '../components/agent/naiwaTeamRoster';
import { BYOA_SPENT_COPY, CodexQuotaMeter } from '../components/agent/ByoaUsageChip';
import { byoaExternalRunsStore, byoaThreadMayHaveSpent, resumeCodexThreadFromIris } from '../services/byoaExternalRuns';
import { parseByoaUsage, recordByoaUsageToLedger } from '../services/byoaUsage';
import { byoaUsageText } from '../components/agent/byoaUsageText';
import { listTokenUsage, listUsageMissing, setTokenUsageStorage } from '../services/tokenUsage';
import { delegateExternalAgentViaBridge } from '../services/localExecBridgeClient';

const THREAD = {
  id: '019b0000-bbbb-7000-8000-000000000002',
  preview: '把分镜导成表格',
  cwd: '/work/film',
  model: 'gpt-5.5',
  createdAt: 1765600000,
  updatedAt: Math.floor(Date.now() / 1000) - 60,
  status: 'notLoaded',
  parentThreadId: null,
};

const SPENT_USAGE = { inputTokens: 30000, cachedInputTokens: 20000, outputTokens: 2000, reasoningOutputTokens: 800, totalTokens: 32000, source: 'rollout' as const, model: 'gpt-5.5' };
const RATE = { before: { primary: { usedPercent: 42, windowMins: 300, resetsAt: null }, secondary: null }, after: { primary: { usedPercent: 45, windowMins: 300, resetsAt: null }, secondary: { usedPercent: 12, windowMins: 10080, resetsAt: null } } };
const timeoutResult = {
  ok: false,
  runId: 'run-timeout',
  artifacts: [],
  mayHaveSpent: true,
  usage: SPENT_USAGE,
  rateLimits: RATE,
  error: { code: 'EXTERNAL_AGENT_TIMEOUT', message: '外部 Agent 超时。外部 Agent 可能已消耗额度，Iris 不会自动重试。' },
};

// 本地访问 P0：会话目录已授权（写入 + 执行），批准凭证直接签好（不发任何请求）。
const GRANTED_DEPS = {
  fetchStatus: async () => ({ ok: true as const, enabled: true, grants: [{ id: 'g-film', path: '/work/film', name: 'film', modes: ['read', 'write', 'exec'], createdAt: '', expiresAt: '' }] }),
  issueApproval: async () => ({ ok: true as const, token: 'tok', tokenId: 't', expiresAt: '' }),
} as never;

afterEach(() => { byoaExternalRunsStore.reset(); vi.restoreAllMocks(); setTokenUsageStorage(undefined); });

describe('store: mayHaveSpent on the run record', () => {
  it('a timed-out delegation is recorded as error + mayHaveSpent, and is delegated exactly once', async () => {
    const delegate = vi.fn(async () => timeoutResult);
    const res = await resumeCodexThreadFromIris({ threadId: THREAD.id, cwd: '/work/film', prompt: '再来', projectId: 'p1' }, delegate as never, GRANTED_DEPS);
    expect(res.mayHaveSpent).toBe(true);
    expect(delegate).toHaveBeenCalledTimes(1);
    const [run] = byoaExternalRunsStore.getSnapshot();
    expect(run).toMatchObject({ state: 'error', mayHaveSpent: true, threadId: THREAD.id });
    expect(byoaThreadMayHaveSpent(byoaExternalRunsStore.getSnapshot(), THREAD.id)).toBe(true);
  });

  it('plain failures and successes carry no flag; ok:true never keeps a stray flag', () => {
    byoaExternalRunsStore.start({ id: 'a', agent: 'codex', prompt: 'x', threadId: 't1' });
    byoaExternalRunsStore.finish('a', { ok: false, summary: 'Bridge 离线' });
    byoaExternalRunsStore.start({ id: 'b', agent: 'codex', prompt: 'x', threadId: 't2' });
    byoaExternalRunsStore.finish('b', { ok: true, mayHaveSpent: true });
    const [b, a] = byoaExternalRunsStore.getSnapshot();
    expect(a.mayHaveSpent).toBeUndefined();
    expect(b.mayHaveSpent).toBeUndefined();
  });

  it('only the latest finished run of a thread counts (a later success clears the marker)', () => {
    byoaExternalRunsStore.start({ id: 'old', agent: 'codex', prompt: 'x', threadId: 't' });
    byoaExternalRunsStore.finish('old', { ok: false, mayHaveSpent: true });
    expect(byoaThreadMayHaveSpent(byoaExternalRunsStore.getSnapshot(), 't')).toBe(true);
    byoaExternalRunsStore.start({ id: 'new', agent: 'codex', prompt: 'x', threadId: 't' });
    expect(byoaThreadMayHaveSpent(byoaExternalRunsStore.getSnapshot(), 't')).toBe(true);
    byoaExternalRunsStore.finish('new', { ok: true });
    expect(byoaThreadMayHaveSpent(byoaExternalRunsStore.getSnapshot(), 't')).toBe(false);
  });

  it('roster passes mayHaveSpent only for failed external members', () => {
    byoaExternalRunsStore.start({ id: 'r1', agent: 'codex', prompt: 'x' });
    byoaExternalRunsStore.finish('r1', { ok: false, mayHaveSpent: true });
    byoaExternalRunsStore.start({ id: 'r2', agent: 'claude', prompt: 'y' });
    byoaExternalRunsStore.finish('r2', { ok: false });
    const roster = naiwaTeamRoster({ main: null, live: {}, subs: {}, language: 'zho', external: byoaExternalRunsStore.getSnapshot() });
    expect(roster.find(m => m.id === 'r1')).toMatchObject({ state: 'error', mayHaveSpent: true });
    expect(roster.find(m => m.id === 'r2')?.mayHaveSpent).toBeUndefined();
  });
});

function renderSidebar(resume: ReturnType<typeof vi.fn>) {
  return render(
    <AgentChatPageSidebar
      language="zho" project={null} userApiKeys={[]} onOpenSettings={vi.fn()} onOpenCanvas={vi.fn()} onOpenConnections={vi.fn()}
      probeBridge={async () => ({ bridgeOnline: true, hosts: [] })}
      loadByoaTurns={async () => ({ bridgeOnline: true, turns: [] })}
      loadCodexThreads={async () => ({ ok: true, threads: [THREAD], nextCursor: null })}
      loadCodexThread={async () => ({ ok: true, messages: [] })}
      resumeCodex={resume as never}
    />,
  );
}

describe('sidebar: Codex session shows how much the run actually used', () => {
  it('after a timeout with known usage: shows real numbers (not "maybe"), does not rerun, and a manual re-run confirms with the last usage', async () => {
    // 用真实 store 逻辑：resume 走 resumeCodexThreadFromIris，委派是假的（不发任何请求）。
    const delegate = vi.fn(async () => timeoutResult);
    const resume = vi.fn((input: Parameters<typeof resumeCodexThreadFromIris>[0]) => resumeCodexThreadFromIris(input, delegate as never, GRANTED_DEPS));
    renderSidebar(resume);
    await screen.findByTestId(`chat-codex-thread-${THREAD.id}`);
    expect(screen.queryByTestId(`chat-codex-usage-${THREAD.id}`)).toBeNull();

    fireEvent.click(screen.getByTestId(`chat-codex-resume-${THREAD.id}`));
    fireEvent.change(screen.getByTestId(`chat-codex-draft-${THREAD.id}`), { target: { value: '再加一镜' } });
    fireEvent.click(screen.getByTestId(`chat-codex-confirm-${THREAD.id}`));
    const chip = await screen.findByTestId(`chat-codex-usage-${THREAD.id}`);
    expect(chip).toHaveTextContent('Codex · gpt-5.5 · 3.2 万 token');
    expect(chip).not.toHaveTextContent('可能');
    expect(chip.className).toContain('is-spent');
    expect(chip.getAttribute('data-tip')).toContain('5 小时额度 42% → 45%');
    expect(chip.getAttribute('data-tip')).toContain('输入 30,000（缓存 20,000）');
    expect(screen.getByTestId(`chat-codex-spent-note-${THREAD.id}`)).toHaveTextContent('Iris 不会自动重试');
    // 没有自动重跑
    await new Promise(r => setTimeout(r, 20));
    expect(delegate).toHaveBeenCalledTimes(1);

    // 手动重来：第一次点只出确认句（带上次用量），不发请求
    fireEvent.click(screen.getByTestId(`chat-codex-resume-${THREAD.id}`));
    fireEvent.change(screen.getByTestId(`chat-codex-draft-${THREAD.id}`), { target: { value: '再试一次' } });
    fireEvent.click(screen.getByTestId(`chat-codex-confirm-${THREAD.id}`));
    const confirm = screen.getByTestId(`chat-codex-spend-confirm-${THREAD.id}`);
    expect(confirm).toHaveTextContent('上次运行用了 gpt-5.5 · 3.2 万 token（5 小时额度 42% → 45%），再次发起会再花一次');
    expect(screen.getByTestId(`chat-codex-confirm-${THREAD.id}`)).toHaveTextContent(BYOA_SPENT_COPY.zho.confirmAction);
    expect(delegate).toHaveBeenCalledTimes(1);
    // 第二次（明确确认）才真正发起
    fireEvent.click(screen.getByTestId(`chat-codex-confirm-${THREAD.id}`));
    await waitFor(() => expect(delegate).toHaveBeenCalledTimes(2));
  });

  it('truly unknown usage on a failure says 用量未知（可能已消耗）, agent name only (no guessed model)', async () => {
    byoaExternalRunsStore.start({ id: 'prev', agent: 'codex', prompt: 'x', threadId: THREAD.id });
    byoaExternalRunsStore.finish('prev', { ok: false, mayHaveSpent: true, usage: parseByoaUsage({ source: 'unknown' }) });
    renderSidebar(vi.fn());
    const chip = await screen.findByTestId(`chat-codex-usage-${THREAD.id}`);
    expect(chip).toHaveTextContent('Codex · 用量未知（可能已消耗）');
    expect(chip).not.toHaveTextContent('gpt');
  });

  it('a successful run shows its usage as quiet text (no amber, no extra confirm)', async () => {
    byoaExternalRunsStore.start({ id: 'ok', agent: 'codex', prompt: 'x', threadId: THREAD.id });
    byoaExternalRunsStore.finish('ok', { ok: true, usage: { ...SPENT_USAGE, totalTokens: 8420, inputTokens: 8000, outputTokens: 420, source: 'jsonl' } });
    renderSidebar(vi.fn());
    const line = await screen.findByTestId(`chat-codex-usage-${THREAD.id}`);
    expect(line).toHaveTextContent('Codex · gpt-5.5 · 8,420 token');
    expect(line.className).not.toContain('is-spent');
  });

  it('cancel drops the pending spend confirmation', async () => {
    byoaExternalRunsStore.start({ id: 'prev', agent: 'codex', prompt: 'x', threadId: THREAD.id });
    byoaExternalRunsStore.finish('prev', { ok: false, mayHaveSpent: true });
    const resume = vi.fn(async () => ({ ok: true, artifacts: [] }));
    renderSidebar(resume);
    await screen.findByTestId(`chat-codex-usage-${THREAD.id}`);
    fireEvent.click(screen.getByTestId(`chat-codex-resume-${THREAD.id}`));
    fireEvent.change(screen.getByTestId(`chat-codex-draft-${THREAD.id}`), { target: { value: 'x' } });
    fireEvent.click(screen.getByTestId(`chat-codex-confirm-${THREAD.id}`));
    expect(screen.getByTestId(`chat-codex-spend-confirm-${THREAD.id}`)).toBeInTheDocument();
    fireEvent.click(screen.getByText('取消'));
    fireEvent.click(screen.getByTestId(`chat-codex-resume-${THREAD.id}`));
    expect(screen.queryByTestId(`chat-codex-spend-confirm-${THREAD.id}`)).toBeNull();
    expect(resume).not.toHaveBeenCalled();
  });

  it('a thread without a spend flag resumes on the first confirm (no extra step)', async () => {
    const resume = vi.fn(async () => ({ ok: true, artifacts: [] }));
    renderSidebar(resume);
    await screen.findByTestId(`chat-codex-thread-${THREAD.id}`);
    fireEvent.click(screen.getByTestId(`chat-codex-resume-${THREAD.id}`));
    fireEvent.change(screen.getByTestId(`chat-codex-draft-${THREAD.id}`), { target: { value: 'x' } });
    fireEvent.click(screen.getByTestId(`chat-codex-confirm-${THREAD.id}`));
    await waitFor(() => expect(resume).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId(`chat-codex-spend-confirm-${THREAD.id}`)).toBeNull();
  });
});

// 合并 origin/main：LOGO 菜单换成抽屉标签后，外部运行与用量在「任务」标签的「外部 Agent」组里。
describe('Drawer 任务 tab: external run usage', () => {
  it('external member that may have spent shows its real usage and the no-retry note, with no retry button', async () => {
    vi.doMock('../components/agent/AgentActivityPanel', () => ({ AgentActivityPanel: () => <div /> }));
    const { AgentDrawerSections } = await import('../components/agent/AgentDrawerSections');
    byoaExternalRunsStore.start({ id: 'byoa-run-x', agent: 'codex', prompt: '再加一镜雨天', projectId: 'p1' });
    byoaExternalRunsStore.finish('byoa-run-x', { ok: false, summary: '外部 Agent 超时', mayHaveSpent: true, usage: SPENT_USAGE });
    render(<AgentDrawerSections projectId="p1"><div>chat body</div></AgentDrawerSections>);
    fireEvent.click(screen.getByRole('tab', { name: /^任务/ }));
    const row = screen.getByText('Codex（外部）').closest('[data-member-kind]') as HTMLElement;
    expect(row).toHaveTextContent('出错了');
    expect(screen.getByTestId('agent-team-spent-byoa-run-x')).toHaveTextContent('Codex · gpt-5.5 · 3.2 万 token');
    expect(screen.getByTestId('byoa-spent-note')).toHaveTextContent(BYOA_SPENT_COPY.zho.noRetry);
    // 外部运行这一行没有任何重试按钮
    expect(row.querySelectorAll('button')).toHaveLength(0);
  });
});

describe('bottom quota meter (same pill as agent-context-meter)', () => {
  it('appears only after a run that read Codex rate limits; shows agent + model + percent, details on hover', () => {
    const { container, rerender } = render(<CodexQuotaMeter language="zho" />);
    expect(container.textContent).toBe('');
    byoaExternalRunsStore.start({ id: 'q', agent: 'codex', prompt: 'x' });
    byoaExternalRunsStore.finish('q', { ok: true, usage: SPENT_USAGE, rateLimits: RATE });
    rerender(<CodexQuotaMeter language="zho" />);
    const pill = screen.getByTestId('agent-codex-quota');
    expect(pill.className).toContain('agent-context-meter');
    expect(pill).toHaveTextContent('Codex · gpt-5.5 · 5h 45%');
    expect(pill.getAttribute('data-tip')).toContain('5 小时额度 42% → 45%');
    expect(pill.getAttribute('data-tip')).toContain('每周额度 12%');
  });
});

describe('ledger: every external run lands in the existing Token 用量 ledger', () => {
  it('known usage is recorded with source byoa-codex + runId; unknown counts as "no usage" (never estimated)', () => {
    const store = new Map<string, string>();
    setTokenUsageStorage({ getItem: k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); }, removeItem: k => { store.delete(k); } });
    recordByoaUsageToLedger({ agent: 'codex', runId: 'run-a', usage: parseByoaUsage(SPENT_USAGE), outcome: 'aborted' });
    recordByoaUsageToLedger({ agent: 'codex', runId: 'run-b', usage: parseByoaUsage({ source: 'unknown' }), outcome: 'error' });
    expect(listTokenUsage()).toHaveLength(1);
    expect(listTokenUsage()[0]).toMatchObject({ provider: 'codex', model: 'gpt-5.5', source: 'byoa-codex', runId: 'run-a', totalTokens: 32000, cachedInputTokens: 20000, reasoningTokens: 800, outcome: 'aborted' });
    expect(listUsageMissing()).toHaveLength(1);
    expect(listUsageMissing()[0]).toMatchObject({ source: 'byoa-codex', runId: 'run-b', model: 'Codex' });
  });

  it('delegateExternalAgentViaBridge passes usage through and records it (timeout body and success body)', async () => {
    setTokenUsageStorage(undefined);
    const conn = { url: 'http://127.0.0.1:1', token: 't' } as never;
    const timeoutBody = { ok: false, error: { code: 'EXTERNAL_AGENT_TIMEOUT', message: 'x', details: { runId: 'run-t', mayHaveSpent: true, threadId: THREAD.id, usage: SPENT_USAGE, rateLimits: RATE } } };
    const fetchTimeout = vi.fn(async () => new Response(JSON.stringify(timeoutBody), { status: 504 }));
    const r1 = await delegateExternalAgentViaBridge({ agent: 'codex', prompt: 'x', grantId: 'g1', approvalToken: 'tok' }, conn, fetchTimeout as never);
    expect(r1).toMatchObject({ ok: false, mayHaveSpent: true, threadId: THREAD.id, usage: { totalTokens: 32000, source: 'rollout', model: 'gpt-5.5' }, rateLimits: { after: { primary: { usedPercent: 45 } } } });
    const okBody = { ok: true, runId: 'run-s', summary: 'done', artifacts: [], usage: { ...SPENT_USAGE, source: 'jsonl', totalTokens: 1000 } };
    const r2 = await delegateExternalAgentViaBridge({ agent: 'codex', prompt: 'x', grantId: 'g1', approvalToken: 'tok' }, conn, (async () => new Response(JSON.stringify(okBody), { status: 200 })) as never);
    expect(r2.usage?.source).toBe('jsonl');
    const recs = listTokenUsage().filter(r => r.source === 'byoa-codex');
    expect(recs.map(r => r.runId)).toEqual(expect.arrayContaining(['run-t', 'run-s']));
  });

  it('API-key login with a priced model shows 约 $x（估算）; subscription login never shows $', () => {
    const api = parseByoaUsage({ ...SPENT_USAGE, authMode: 'apikey', estimatedCostUsd: 0.12 });
    expect(byoaUsageText('codex', api, 'zho')).toBe('Codex · gpt-5.5 · 3.2 万 token · 约 $0.120（估算）');
    const sub = parseByoaUsage({ ...SPENT_USAGE, authMode: 'chatgpt', estimatedCostUsd: 0.12 });
    expect(byoaUsageText('codex', sub, 'zho')).toBe('Codex · gpt-5.5 · 3.2 万 token');
  });
});
