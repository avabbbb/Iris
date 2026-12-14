// BYOA 路线 C 第 ② 步（2026-12-14）：本机 Codex 会话只读（codex app-server thread/list / thread/read）+ codex exec resume 接着做。
import { spawn, type SpawnOptions } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listCodexThreads, readCodexThread } from '../agent/codex-threads.js';
import { delegateToExternalAgent } from '../agent/external-agent-bridge.js';

const FAKE = path.resolve(__dirname, 'fixtures/fakeCodexAppServer.cjs');
type Captured = { bin: string; argv: string[]; opts: SpawnOptions };

function fakeAppServer(captured: Captured[], env: Record<string, string> = {}) {
  return (bin: string, argv: string[], opts: SpawnOptions) => {
    captured.push({ bin, argv, opts });
    return spawn(process.execPath, [FAKE], { ...opts, env: { ...(opts.env as NodeJS.ProcessEnv), ...env } });
  };
}

describe('codex threads (read-only via app-server)', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-codex-threads-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('lists threads: initialize → initialized → thread/list, newest first, previews clipped, only read methods sent', async () => {
    const captured: Captured[] = [];
    const logFile = path.join(dir, 'rpc.log');
    process.env.IRIS_AGENT_TOKEN = 'secret-token';
    const result = await listCodexThreads({ limit: 5 }, { spawnImpl: fakeAppServer(captured, { FAKE_LOG: logFile }) });
    delete process.env.IRIS_AGENT_TOKEN;

    expect(captured[0].argv).toEqual(['app-server']);
    expect(captured[0].opts.shell).toBe(false);
    expect((captured[0].opts.env as NodeJS.ProcessEnv).IRIS_AGENT_TOKEN).toBeUndefined();
    const sent = fs.readFileSync(logFile, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    expect(sent.map(m => m.method)).toEqual(['initialize', 'initialized', 'thread/list']);
    expect(sent[0].params.clientInfo.name).toBe('iris');
    expect(sent[2].params).toMatchObject({ limit: 5, sortDirection: 'desc', modelProviders: [] });
    // 不传 sourceKinds 时 app-server 只回交互式会话，`codex exec`（含 Iris 委派）跑出的会话会被藏掉（真机 0.177.4 实测）。
    expect(sent[2].params.sourceKinds).toEqual(expect.arrayContaining(['cli', 'vscode', 'exec', 'appServer']));
    expect(sent.some(m => /turn\/start|thread\/resume|thread\/start/.test(m.method))).toBe(false);

    expect(result.ok).toBe(true);
    expect(result.nextCursor).toBe('c2');
    expect(result.threads.map(t => t.id)).toEqual(['019b0000-aaaa-7000-8000-000000000001', '019b0000-bbbb-7000-8000-000000000002']);
    expect(result.threads[0]).toMatchObject({ preview: '帮我把分镜整理成表格', cwd: '/work/film', model: 'gpt-5.5', status: 'notLoaded' });
    expect(result.threads[1].preview.length).toBe(200);
  });

  it('filters by cwd', async () => {
    const result = await listCodexThreads({ cwd: '/work/film' }, { spawnImpl: fakeAppServer([]) });
    expect(result.threads.map(t => t.cwd)).toEqual(['/work/film']);
  });

  it('reads a thread: only user/assistant text, last 40 messages, each clipped to 2000 chars', async () => {
    const result = await readCodexThread({ threadId: '019b0000-aaaa-7000-8000-000000000001' }, { spawnImpl: fakeAppServer([]) });
    expect(result.thread.id).toBe('019b0000-aaaa-7000-8000-000000000001');
    expect(result.messages).toHaveLength(40);
    expect(result.truncated).toBe(true);
    expect(result.messages[0]).toEqual({ role: 'user', text: '第 5 句' });
    expect(result.messages.at(-1)!.role).toBe('assistant');
    expect(result.messages.at(-1)!.text.length).toBe(2000);
    expect(JSON.stringify(result)).not.toContain('secret-ish output');
    // Iris 接着做时附给 Codex 的 context 提示，回读给人看时去掉。
    expect(result.messages).toContainEqual({ role: 'user', text: '第 23 句' });
    expect(JSON.stringify(result)).not.toContain('Iris Workspace Context');
  });

  it('unknown thread → 404, bad id → 400, hung server → 504', async () => {
    await expect(readCodexThread({ threadId: '019b0000-cccc-7000-8000-000000000009' }, { spawnImpl: fakeAppServer([]) })).rejects.toMatchObject({ code: 'CODEX_THREAD_NOT_FOUND', status: 404 });
    await expect(readCodexThread({ threadId: '../etc' }, { spawnImpl: fakeAppServer([]) })).rejects.toMatchObject({ code: 'CODEX_THREAD_ID_INVALID', status: 400 });
    await expect(listCodexThreads({}, { spawnImpl: fakeAppServer([], { FAKE_MODE: 'hang' }), timeoutMs: 1000 })).rejects.toMatchObject({ code: 'CODEX_APP_SERVER_TIMEOUT', status: 504 });
  });

  it('without codex app-server installed it says so honestly', async () => {
    await expect(listCodexThreads({}, { probedAgents: { codex: { installed: false, protocols: [] } } })).rejects.toMatchObject({ code: 'CAPABILITY_UNAVAILABLE', status: 503 });
  });
});

describe('codex exec resume (continue an existing thread)', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-codex-resume-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  const emitter = (captured: Captured[], lines: object[]) => (bin: string, argv: string[], opts: SpawnOptions) => {
    captured.push({ bin, argv, opts });
    return spawn(process.execPath, ['-e', `for (const l of ${JSON.stringify(lines.map(l => JSON.stringify(l)))}) console.log(l);`], opts);
  };

  it('resumeThreadId → exec <parent flags> resume <id> <prompt>; returns threadId and the last agent_message as summary', async () => {
    const captured: Captured[] = [];
    const id = '019b0000-aaaa-7000-8000-000000000001';
    const result = await delegateToExternalAgent(
      { agent: 'codex', prompt: '再加一镜雨天', authorizedDir: dir, approved: true, resumeThreadId: id, timeoutMs: 8000 },
      { spawnImpl: emitter(captured, [{ type: 'thread.started', thread_id: id }, { type: 'item.completed', item: { type: 'agent_message', text: '加好了第 4 镜' } }, { type: 'turn.completed' }]) },
    );
    const { argv } = captured[0];
    expect(argv.slice(0, 9)).toEqual(['exec', '--json', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-C', path.resolve(dir), 'resume', id]);
    expect(argv[9]).toContain('再加一镜雨天');
    expect(argv).toHaveLength(10);
    expect(result).toMatchObject({ ok: true, threadId: id, resumed: true, summary: '加好了第 4 镜' });
  });

  it('a fresh codex run reports the new threadId so Iris can resume it later', async () => {
    const result = await delegateToExternalAgent(
      { agent: 'codex', prompt: '写分镜', authorizedDir: dir, approved: true, timeoutMs: 8000 },
      { spawnImpl: emitter([], [{ type: 'thread.started', thread_id: '019b0000-dddd-7000-8000-000000000004' }]) },
    );
    expect(result.threadId).toBe('019b0000-dddd-7000-8000-000000000004');
    expect(result.resumed).toBeUndefined();
  });

  it('resume still requires approval, codex only, and a sane id', async () => {
    const base = { prompt: 'x', authorizedDir: dir, resumeThreadId: '019b0000-aaaa-7000-8000-000000000001' };
    await expect(delegateToExternalAgent({ ...base, agent: 'codex' })).rejects.toMatchObject({ code: 'DELEGATION_APPROVAL_REQUIRED' });
    await expect(delegateToExternalAgent({ ...base, agent: 'claude', approved: true })).rejects.toMatchObject({ code: 'RESUME_UNSUPPORTED' });
    await expect(delegateToExternalAgent({ ...base, agent: 'codex', approved: true, resumeThreadId: '--last' })).rejects.toMatchObject({ code: 'CODEX_THREAD_ID_INVALID' });
  });
});

describe('bridge client: codex threads', () => {
  it('lists and reads through the token header, never the URL', async () => {
    const { fetchCodexThreads, fetchCodexThread } = await import('../services/localExecBridgeClient');
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const body = url.includes('/threads/') ? { ok: true, thread: { id: 'abc12345' }, messages: [{ role: 'user', text: 'hi' }], truncated: false } : { ok: true, threads: [{ id: 'abc12345', preview: 'hi' }], nextCursor: null };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch;
    const conn = { url: 'http://127.0.0.1:9', token: 'tkn' } as never;
    const list = await fetchCodexThreads({ limit: 3, cwd: '/w' }, conn, fetchImpl);
    const one = await fetchCodexThread('abc12345', conn, fetchImpl);
    expect(list.threads[0].id).toBe('abc12345');
    expect(one.messages).toEqual([{ role: 'user', text: 'hi' }]);
    expect(calls[0].url).toBe('http://127.0.0.1:9/external-agents/codex/threads?limit=3&cwd=%2Fw');
    expect(calls[1].url).toBe('http://127.0.0.1:9/external-agents/codex/threads/abc12345');
    expect(calls.every(call => !call.url.includes('tkn'))).toBe(true);
    const offline = await fetchCodexThreads({}, null, fetchImpl);
    expect(offline.error?.code).toBe('BRIDGE_OFFLINE');
  });
});
