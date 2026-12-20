// BYOA 路线 C ②③（2026-12-14）：侧栏「本机 Codex 会话」只读 + 接着做；奶家人名单显示「外部」成员。
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentChatPageSidebar } from '../components/agent/AgentChatPageSidebar';
import { naiwaTeamRoster } from '../components/agent/naiwaTeamRoster';
import { byoaExternalRunsStore, resumeCodexThreadFromIris } from '../services/byoaExternalRuns';
import { useAgentGroupInboxStore } from '../stores/useAgentGroupInboxStore';
import { skillDraftFromExternalRun } from '../services/skillDistillation';

const THREAD = {
  id: '019b0000-aaaa-7000-8000-000000000001',
  preview: '帮我把分镜整理成表格',
  cwd: '/work/film',
  model: 'gpt-5.5',
  createdAt: 1765600000,
  updatedAt: Math.floor(Date.now() / 1000) - 120,
  status: 'notLoaded',
  parentThreadId: null,
};

afterEach(() => { byoaExternalRunsStore.reset(); });

describe('sidebar: local Codex sessions', () => {
  it('lists, views read-only, brings to chat, and only resumes after the user writes a line and confirms', async () => {
    const loadThread = vi.fn(async () => ({ ok: true, messages: [{ role: 'user' as const, text: '整理分镜' }, { role: 'assistant' as const, text: '好了，3 镜' }] }));
    const resume = vi.fn(async () => ({ ok: true, summary: '加好了', artifacts: [] }));
    render(
      <AgentChatPageSidebar
        language="zho"
        project={null}
        userApiKeys={[]}
        onOpenSettings={vi.fn()}
        onOpenCanvas={vi.fn()}
        onOpenConnections={vi.fn()}
        probeBridge={async () => ({ bridgeOnline: true, hosts: [] })}
        loadByoaTurns={async () => ({ bridgeOnline: true, turns: [] })}
        loadCodexThreads={async () => ({ ok: true, threads: [THREAD], nextCursor: null })}
        loadCodexThread={loadThread}
        resumeCodex={resume}
      />,
    );
    const row = await screen.findByTestId(`chat-codex-thread-${THREAD.id}`);
    expect(row).toHaveTextContent('帮我把分镜整理成表格');
    expect(screen.getByTestId('chat-side-codex-threads')).toHaveTextContent('本机 Codex 会话 (1)');

    fireEvent.click(screen.getByTestId(`chat-codex-open-${THREAD.id}`));
    await waitFor(() => expect(screen.getByTestId(`chat-codex-messages-${THREAD.id}`)).toHaveTextContent('好了，3 镜'));
    expect(loadThread).toHaveBeenCalledWith(THREAD.id);

    fireEvent.click(screen.getByTestId(`chat-codex-bring-${THREAD.id}`));
    expect(useAgentGroupInboxStore.getState().pendingGroup?.prompt).toContain('好了，3 镜');

    fireEvent.click(screen.getByTestId(`chat-codex-resume-${THREAD.id}`));
    const confirm = screen.getByTestId(`chat-codex-confirm-${THREAD.id}`);
    expect(confirm).toBeDisabled();
    expect(resume).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId(`chat-codex-draft-${THREAD.id}`), { target: { value: '再加一镜雨天' } });
    fireEvent.click(screen.getByTestId(`chat-codex-confirm-${THREAD.id}`));
    await waitFor(() => expect(resume).toHaveBeenCalledWith({ threadId: THREAD.id, cwd: '/work/film', prompt: '再加一镜雨天', projectId: undefined }));
    await screen.findByText(/Codex 接着做完了，回收 0 件产物/);
  });

  it('after a successful continue, offers 存成 Skill; saving is one tap and undoable; failure offers nothing', async () => {
    const resume = vi.fn(async () => ({
      ok: true,
      summary: '已生成分镜图：frame.png',
      artifacts: [{ assetId: 'a1', kind: 'image', filename: 'frame.png' }],
      sharedTurn: { turnId: 't', agent: 'codex', projectId: 'p1', prompt: 'x', summary: 's', steps: ['$ python make.py /Users/ava/film/frame.png'], artifacts: [], createdAt: '' },
    }));
    const saveSkill = vi.fn(async (draft: { name: string }) => ({ id: 'skill-1', name: draft.name }));
    const removeSkill = vi.fn(async () => null);
    render(
      <AgentChatPageSidebar
        language="zho" project={null} userApiKeys={[]} onOpenSettings={vi.fn()} onOpenCanvas={vi.fn()} onOpenConnections={vi.fn()}
        probeBridge={async () => ({ bridgeOnline: true, hosts: [] })}
        loadByoaTurns={async () => ({ bridgeOnline: true, turns: [] })}
        loadCodexThreads={async () => ({ ok: true, threads: [THREAD], nextCursor: null })}
        loadCodexThread={async () => ({ ok: true, messages: [] })}
        resumeCodex={resume as never}
        saveSkill={saveSkill}
        removeSkill={removeSkill}
      />,
    );
    await screen.findByTestId(`chat-codex-thread-${THREAD.id}`);
    expect(screen.queryByTestId('chat-codex-save-skill')).toBeNull();
    fireEvent.click(screen.getByTestId(`chat-codex-resume-${THREAD.id}`));
    fireEvent.change(screen.getByTestId(`chat-codex-draft-${THREAD.id}`), { target: { value: '画一张雨天分镜图' } });
    fireEvent.click(screen.getByTestId(`chat-codex-confirm-${THREAD.id}`));
    fireEvent.click(await screen.findByTestId('chat-codex-save-skill-btn'));
    await waitFor(() => expect(saveSkill).toHaveBeenCalledTimes(1));
    const draft = saveSkill.mock.calls[0][0] as { name: string; prompt: string };
    expect(draft.name).toContain('画一张雨天分镜图');
    expect(draft.prompt).toContain('make.py frame.png');
    expect(draft.prompt).not.toContain('/Users/ava');
    expect(await screen.findByText(/已存进我的技能库/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('chat-codex-undo-skill'));
    await waitFor(() => expect(removeSkill).toHaveBeenCalledWith('skill-1'));
    expect(await screen.findByText('已撤销，没存')).toBeInTheDocument();
  });

  it('says so honestly when Codex is not available', async () => {
    render(
      <AgentChatPageSidebar
        language="zho" project={null} userApiKeys={[]} onOpenSettings={vi.fn()} onOpenCanvas={vi.fn()} onOpenConnections={vi.fn()}
        probeBridge={async () => ({ bridgeOnline: true, hosts: [] })}
        loadByoaTurns={async () => ({ bridgeOnline: true, turns: [] })}
        loadCodexThreads={async () => ({ ok: false, threads: [], error: { code: 'CAPABILITY_UNAVAILABLE', message: 'x' } })}
      />,
    );
    expect(await screen.findByText('本机没有可用的 Codex')).toBeInTheDocument();
  });

  it('is hidden while the bridge is offline', async () => {
    const loadThreads = vi.fn(async () => ({ ok: true, threads: [THREAD], nextCursor: null }));
    render(
      <AgentChatPageSidebar
        language="zho" project={null} userApiKeys={[]} onOpenSettings={vi.fn()} onOpenCanvas={vi.fn()} onOpenConnections={vi.fn()}
        probeBridge={async () => ({ bridgeOnline: false, hosts: [] })}
        loadCodexThreads={loadThreads}
      />,
    );
    await screen.findByText('离线');
    expect(screen.queryByTestId('chat-side-codex-threads')).toBeNull();
    expect(loadThreads).not.toHaveBeenCalled();
  });
});

describe('external runs → roster', () => {
  it('resumeCodexThreadFromIris marks the run working, then done with summary; delegate gets grantId + approval token + resumeThreadId', async () => {
    let seenWorking = false;
    const delegate = vi.fn(async (req: Record<string, unknown>) => {
      seenWorking = byoaExternalRunsStore.getSnapshot()[0]?.state === 'working';
      // 本地访问 P0：不再传 authorizedDir / approved，改为会话目录的 grantId + 一次性批准凭证。
      expect(req).toMatchObject({ agent: 'codex', grantId: 'g-film', approvalToken: 'tok-1', resumeThreadId: THREAD.id, prompt: '再加一镜' });
      expect(req).not.toHaveProperty('authorizedDir');
      expect(req).not.toHaveProperty('approved');
      return { ok: true, summary: '加好了第 4 镜', threadId: THREAD.id, artifacts: [] };
    });
    const issueApproval = vi.fn(async () => ({ ok: true as const, token: 'tok-1', tokenId: 't1', expiresAt: '' }));
    const fetchStatus = vi.fn(async () => ({ ok: true as const, enabled: true, grants: [{ id: 'g-film', path: '/work/film/', name: 'film', modes: ['read', 'write', 'exec'], createdAt: '', expiresAt: '' }] }));
    await resumeCodexThreadFromIris({ threadId: THREAD.id, cwd: '/work/film', prompt: '再加一镜', projectId: 'p1' }, delegate as never, { fetchStatus, issueApproval } as never);
    expect(issueApproval).toHaveBeenCalledWith({ tool: 'local.delegate', args: { agent: 'codex', prompt: '再加一镜', resumeThreadId: THREAD.id }, grantId: 'g-film' });
    expect(seenWorking).toBe(true);
    const [run] = byoaExternalRunsStore.getSnapshot();
    expect(run).toMatchObject({ agent: 'codex', state: 'done', summary: '加好了第 4 镜', projectId: 'p1' });
  });

  it('resumeCodexThreadFromIris refuses without a write+exec grant for the session folder and never delegates', async () => {
    const delegate = vi.fn();
    const issueApproval = vi.fn();
    const fetchStatus = vi.fn(async () => ({ ok: true as const, enabled: true, grants: [{ id: 'g-ro', path: '/work/film', name: 'film', modes: ['read'], createdAt: '', expiresAt: '' }] }));
    const res = await resumeCodexThreadFromIris({ threadId: THREAD.id, cwd: '/work/film', prompt: '再加一镜' }, delegate as never, { fetchStatus, issueApproval } as never);
    expect(res).toMatchObject({ ok: false, error: { code: 'LOCAL_GRANT_REQUIRED' } });
    expect(issueApproval).not.toHaveBeenCalled();
    expect(delegate).not.toHaveBeenCalled();
    expect(byoaExternalRunsStore.getSnapshot()[0]).toMatchObject({ state: 'error' });
  });

  it('roster lists external members after the family, labelled 外部, filtered by canvas', () => {
    byoaExternalRunsStore.start({ id: 'byoa-run-1', agent: 'codex', prompt: '再加一镜雨天', projectId: 'p1' });
    byoaExternalRunsStore.start({ id: 'byoa-run-2', agent: 'claude', prompt: '别的画布', projectId: 'p2' });
    byoaExternalRunsStore.finish('byoa-run-2', { ok: false, summary: '退出码 1' });
    const roster = naiwaTeamRoster({ main: null, live: {}, subs: {}, projectId: 'p1', language: 'zho', external: byoaExternalRunsStore.getSnapshot() });
    expect(roster.map(m => m.kind)).toEqual(['leader', 'external']);
    expect(roster[1]).toMatchObject({ id: 'byoa-run-1', name: 'Codex（外部）', state: 'working', status: '在做', role: '再加一镜雨天' });
    const all = naiwaTeamRoster({ main: null, live: {}, subs: {}, language: 'en', external: byoaExternalRunsStore.getSnapshot() });
    expect(all.find(m => m.id === 'byoa-run-2')).toMatchObject({ name: 'Claude Code (external)', state: 'error', summary: '退出码 1' });
  });

  it('keeps at most 6 runs and never drops one still working', () => {
    byoaExternalRunsStore.start({ id: 'w', agent: 'codex', prompt: 'working' });
    for (let i = 0; i < 8; i++) {
      byoaExternalRunsStore.start({ id: `d${i}`, agent: 'codex', prompt: 'x' });
      byoaExternalRunsStore.finish(`d${i}`, { ok: true });
    }
    const ids = byoaExternalRunsStore.getSnapshot().map(r => r.id);
    expect(ids).toHaveLength(6);
    expect(ids).toContain('w');
    expect(ids[0]).toBe('d7');
  });
});

// 合并 origin/main：LOGO 菜单换成抽屉标签后，外部运行在「任务」标签的「外部 Agent」组里。
describe('Drawer 任务 tab: 外部 Agent group', () => {
  it('shows external runs with their summary in the 任务 tab', async () => {
    vi.doMock('../components/agent/AgentActivityPanel', () => ({ AgentActivityPanel: () => <div /> }));
    const { AgentDrawerSections } = await import('../components/agent/AgentDrawerSections');
    byoaExternalRunsStore.start({ id: 'byoa-run-9', agent: 'codex', prompt: '再加一镜雨天', projectId: 'p1' });
    byoaExternalRunsStore.finish('byoa-run-9', { ok: true, summary: '加好了第 4 镜' });
    render(<AgentDrawerSections projectId="p1"><div>chat body</div></AgentDrawerSections>);
    fireEvent.click(screen.getByRole('tab', { name: /^任务/ }));
    const group = screen.getByTestId('agent-team-external-group');
    expect(group).toHaveTextContent('外部 Agent');
    const row = screen.getByText('Codex（外部）').closest('[data-member-kind]')!;
    expect(row).toHaveAttribute('data-member-kind', 'external');
    expect(row).toHaveTextContent('加好了第 4 镜');
  });
});

describe('skillDraftFromExternalRun', () => {
  it('keeps the method, drops paths and secrets, never empty', () => {
    const draft = skillDraftFromExternalRun({
      agent: 'claude',
      prompt: '把 /home/ava/brand/logo.svg 做成 3 秒片头。用品牌色',
      summary: 'ok sk-abcdefghijklmnop',
      steps: ['$ ffmpeg -i /home/ava/brand/logo.svg out.mp4', '改 /home/ava/brand/intro.html'],
      artifacts: [{ kind: 'video' }, { kind: 'video' }],
    });
    expect(draft.name).toBe('把 logo.svg 做成 3 秒片头（Claude Code 做法）');
    expect(draft.prompt).toContain('1. $ ffmpeg -i logo.svg out.mp4');
    expect(draft.prompt).toContain('产出: 视频');
    expect(draft.prompt).not.toMatch(/\/home\/ava|sk-abcdefgh/);
    expect(draft.enabled).toBe(true);
    const bare = skillDraftFromExternalRun({ agent: 'codex', prompt: '', language: 'en' });
    expect(bare.name).toBe('External agent recipe (Codex recipe)');
    expect(bare.prompt.trim().length).toBeGreaterThan(0);
  });
});
