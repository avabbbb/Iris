// @vitest-environment node
// 外部 Agent 每次运行的实际用量（2026-12-14）。全部用假 Agent + JSONL / 会话记录夹具，不跑真 Codex、不调付费模型。
// - 成功：codex exec --json 的 turn.completed.usage（source jsonl），模型名取会话记录 turn_context；
// - 超时被杀：没有 turn.completed，按 thread_id 去 $CODEX_HOME/sessions 找会话记录读最后的累计（source rollout）；
// - 超时又找不到会话记录：source unknown，不估算；
// - 接着做老会话：减掉运行前的会话累计基线，只算这一次；
// - 额度（account/rateLimits/read）运行前后各读一次，读不到就不带，不拖住运行。
import { spawn, type SpawnOptions } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { delegateToExternalAgent } from '../agent/external-agent-bridge.js';
import {
  estimateCodexCostUsd,
  findCodexRolloutFile,
  mapCodexRateLimits,
  readCodexAuthMode,
  readCodexRolloutTotals,
  readCodexRateLimits,
} from '../agent/codex-usage.js';

const FIX = path.join(__dirname, 'fixtures', 'codex-usage');
const probed = { codex: { installed: true, binary: 'codex' }, claude: { installed: true, binary: 'claude' } };
const KILLED_ID = '019b2222-bbbb-7000-8000-00000000000b';
const BASE_ID = '019b1111-aaaa-7000-8000-00000000000a';
const SUCCESS_ID = '019b3333-cccc-7000-8000-00000000000c';

function fakeAgent(calls: string[], script: string, env: Record<string, string> = {}) {
  return (bin: string, _argv: string[], opts: SpawnOptions) => {
    calls.push(bin);
    return spawn(process.execPath, ['-e', script], { ...opts, env: { ...opts.env, ...env } });
  };
}

function placeRollout(home: string, fixture: string, threadId: string, day = '14') {
  const dir = path.join(home, 'sessions', '2026', '12', day);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `rollout-2026-12-${day}T10-00-00-${threadId}.jsonl`);
  fs.copyFileSync(path.join(FIX, fixture), file);
  return file;
}

const printFile = (file: string) => `process.stdout.write(require("fs").readFileSync(${JSON.stringify(file)},"utf8"));`;

describe('external agent run usage', () => {
  let dir: string;
  let home: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-usage-work-'));
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-usage-codexhome-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  });

  it('success: usage from turn.completed (jsonl), model from the session log, never $ for a subscription login', async () => {
    placeRollout(home, 'rollout-baseline.jsonl', SUCCESS_ID); // 只为了模型名
    fs.writeFileSync(path.join(home, 'auth.json'), JSON.stringify({ auth_mode: 'chatgpt', tokens: { access_token: 'x' } }));
    const calls: string[] = [];
    const res = await delegateToExternalAgent(
      { approved: true, agent: 'codex', prompt: '整理分镜', authorizedDir: dir },
      { probedAgents: probed, codexHome: home, spawnImpl: fakeAgent(calls, printFile(path.join(FIX, 'exec-success.jsonl'))) },
    );
    expect(res.ok).toBe(true);
    expect(res.threadId).toBe(SUCCESS_ID);
    expect(res.usage).toEqual({
      inputTokens: 24000, cachedInputTokens: 16000, outputTokens: 1200, reasoningOutputTokens: 500, totalTokens: 25200,
      source: 'jsonl', model: 'gpt-5.5', authMode: 'chatgpt',
    });
    expect(res.usage.estimatedCostUsd).toBeUndefined();
    expect(res.rateLimits).toBeUndefined(); // 测试里没有 app-server，不读
    expect(calls).toEqual(['codex']);
  }, 20000);

  it('timeout with a session log: reads the last cumulative total from the rollout (source rollout), still no retry', async () => {
    placeRollout(home, 'rollout-killed-run.jsonl', KILLED_ID);
    const calls: string[] = [];
    const script = `console.log(JSON.stringify({type:"thread.started",thread_id:${JSON.stringify(KILLED_ID)}}));setTimeout(()=>{},60000);`;
    let error: { code?: string; details?: Record<string, any> } | undefined;
    try {
      await delegateToExternalAgent(
        { approved: true, agent: 'codex', prompt: '一直不结束', authorizedDir: dir, timeoutMs: 5000 },
        { probedAgents: probed, codexHome: home, spawnImpl: fakeAgent(calls, script), runIdImpl: () => 'run-killed' },
      );
    } catch (err) { error = err as typeof error; }
    expect(calls).toEqual(['codex']);
    expect(error?.code).toBe('EXTERNAL_AGENT_TIMEOUT');
    expect(error?.details).toMatchObject({ runId: 'run-killed', mayHaveSpent: true, retryable: false, threadId: KILLED_ID });
    expect(error?.details?.usage).toEqual({
      inputTokens: 30000, cachedInputTokens: 20000, outputTokens: 2000, reasoningOutputTokens: 800, totalTokens: 32000,
      source: 'rollout', model: 'gpt-5.5',
    });
  }, 20000);

  it('timeout without a session log: usage is unknown (all null), nothing estimated', async () => {
    const calls: string[] = [];
    let error: { details?: Record<string, any> } | undefined;
    try {
      await delegateToExternalAgent(
        { approved: true, agent: 'codex', prompt: '一直不结束', authorizedDir: dir, timeoutMs: 5000 },
        { probedAgents: probed, codexHome: home, spawnImpl: fakeAgent(calls, 'setTimeout(()=>{},60000);') },
      );
    } catch (err) { error = err as typeof error; }
    expect(error?.details?.usage).toEqual({ inputTokens: null, cachedInputTokens: null, outputTokens: null, reasoningOutputTokens: null, totalTokens: null, source: 'unknown' });
    expect(error?.details?.mayHaveSpent).toBe(true);
  }, 20000);

  it('resumed thread: subtracts the pre-run session total so only this run is counted (jsonl and rollout paths)', async () => {
    const rollout = placeRollout(home, 'rollout-baseline.jsonl', BASE_ID, '13');
    // 假 Agent 往会话记录追加一条新的累计（10000 → 14200），并按 codex exec 的口径把整段会话累计报在 turn.completed 里。
    const appendAndReport = (report: boolean) => [
      'const fs=require("fs");',
      `fs.appendFileSync(${JSON.stringify(rollout)}, JSON.stringify({timestamp:"2026-12-14T04:00:00Z",type:"event_msg",payload:{type:"token_count",info:{total_token_usage:{input_tokens:12500,cached_input_tokens:8000,output_tokens:1700,reasoning_output_tokens:600,total_tokens:14200}}}})+"\\n");`,
      `console.log(JSON.stringify({type:"thread.started",thread_id:${JSON.stringify(BASE_ID)}}));`,
      report ? 'console.log(JSON.stringify({type:"turn.completed",usage:{input_tokens:12500,cached_input_tokens:8000,output_tokens:1700,reasoning_output_tokens:600}}));' : 'process.exitCode=1;',
    ].join('');
    const ok = await delegateToExternalAgent(
      { approved: true, agent: 'codex', prompt: '再补一镜', authorizedDir: dir, resumeThreadId: BASE_ID },
      { probedAgents: probed, codexHome: home, spawnImpl: fakeAgent([], appendAndReport(true)) },
    );
    expect(ok.resumed).toBe(true);
    expect(ok.usage).toMatchObject({ inputTokens: 3500, cachedInputTokens: 2000, outputTokens: 700, reasoningOutputTokens: 200, totalTokens: 4200, source: 'jsonl', model: 'gpt-5.5' });
    expect(ok.usage.includesEarlierTurns).toBeUndefined();

    // 失败退出（没有 turn.completed）：同样按会话记录取差。先把会话记录恢复到 10000 的基线，再让假 Agent 追加到 14200。
    fs.copyFileSync(path.join(FIX, 'rollout-baseline.jsonl'), rollout);
    const failed = await delegateToExternalAgent(
      { approved: true, agent: 'codex', prompt: '再补一镜', authorizedDir: dir, resumeThreadId: BASE_ID },
      { probedAgents: probed, codexHome: home, spawnImpl: fakeAgent([], appendAndReport(false)) },
    );
    expect(failed.ok).toBe(false);
    expect(failed.mayHaveSpent).toBe(true);
    expect(failed.usage).toMatchObject({ totalTokens: 4200, source: 'rollout' });
  }, 30000);

  it('resumed thread with no readable baseline: reports the whole-session number and says so (includesEarlierTurns)', async () => {
    const script = `console.log(JSON.stringify({type:"thread.started",thread_id:${JSON.stringify(BASE_ID)}}));console.log(JSON.stringify({type:"turn.completed",usage:{input_tokens:12500,cached_input_tokens:8000,output_tokens:1700}}));`;
    const res = await delegateToExternalAgent(
      { approved: true, agent: 'codex', prompt: 'x', authorizedDir: dir, resumeThreadId: BASE_ID },
      { probedAgents: probed, codexHome: home, spawnImpl: fakeAgent([], script) },
    );
    expect(res.usage).toMatchObject({ totalTokens: 14200, source: 'jsonl', includesEarlierTurns: true });
    expect(res.usage.model).toBeUndefined(); // 没有会话记录就不写模型名
  }, 20000);

  it('rate limits: read before and after when available; a failing reader is simply omitted', async () => {
    const readings = [
      { primary: { usedPercent: 42, windowMins: 300, resetsAt: 1765700000000 }, secondary: { usedPercent: 12, windowMins: 10080, resetsAt: null } },
      { primary: { usedPercent: 45, windowMins: 300, resetsAt: 1765700000000 }, secondary: { usedPercent: 13, windowMins: 10080, resetsAt: null } },
    ];
    let i = 0;
    const res = await delegateToExternalAgent(
      { approved: true, agent: 'codex', prompt: 'x', authorizedDir: dir },
      { probedAgents: probed, codexHome: home, spawnImpl: fakeAgent([], printFile(path.join(FIX, 'exec-success.jsonl'))), rateLimitsImpl: async () => readings[i++] },
    );
    expect(res.rateLimits).toEqual({ before: readings[0], after: readings[1] });

    const none = await delegateToExternalAgent(
      { approved: true, agent: 'codex', prompt: 'x', authorizedDir: dir },
      { probedAgents: probed, codexHome: home, spawnImpl: fakeAgent([], printFile(path.join(FIX, 'exec-success.jsonl'))), rateLimitsImpl: async () => { throw new Error('app-server down'); } },
    );
    expect(none.ok).toBe(true);
    expect(none.rateLimits).toBeUndefined();

    // 生产路径：agent/index.js 注入 codex app-server 调用，Bridge 发的是 account/rateLimits/read。
    const methods: string[] = [];
    const viaRpc = await delegateToExternalAgent(
      { approved: true, agent: 'codex', prompt: 'x', authorizedDir: dir },
      {
        probedAgents: probed, codexHome: home, spawnImpl: fakeAgent([], printFile(path.join(FIX, 'exec-success.jsonl'))),
        appServerCall: async (reqs: Array<{ method: string }>) => { methods.push(...reqs.map(r => r.method)); return [{ rateLimits: { primary: { usedPercent: methods.length * 10, windowDurationMins: 300, resetsAt: 1765700000 } } }]; },
      },
    );
    expect(methods).toEqual(['account/rateLimits/read', 'account/rateLimits/read']);
    expect(viaRpc.rateLimits?.after?.primary).toEqual({ usedPercent: 20, windowMins: 300, resetsAt: 1765700000000 });
  }, 20000);

  it('API-key login + priced model: estimatedCostUsd; unknown model: tokens only', async () => {
    placeRollout(home, 'rollout-baseline.jsonl', SUCCESS_ID);
    fs.writeFileSync(path.join(home, 'auth.json'), JSON.stringify({ OPENAI_API_KEY: 'sk-test-not-real' }));
    const res = await delegateToExternalAgent(
      { approved: true, agent: 'codex', prompt: 'x', authorizedDir: dir },
      { probedAgents: probed, codexHome: home, spawnImpl: fakeAgent([], printFile(path.join(FIX, 'exec-success.jsonl'))) },
    );
    // gpt-5.5：(8000×5 + 16000×0.5 + 1200×30) / 1e6 = 0.084
    expect(res.usage).toMatchObject({ authMode: 'apikey', estimatedCostUsd: 0.084 });
    expect(JSON.stringify(res)).not.toContain('sk-test');
    expect(estimateCodexCostUsd({ inputTokens: 1, cachedInputTokens: 0, outputTokens: 1, reasoningOutputTokens: 0 }, 'some-new-model', 'apikey')).toBeNull();
  }, 20000);

  it('claude: usage from the stream-json result event, model from init', async () => {
    const script = [
      'console.log(JSON.stringify({type:"system",subtype:"init",model:"claude-sonnet-4-5"}));',
      'console.log(JSON.stringify({type:"result",result:"done",usage:{input_tokens:100,cache_read_input_tokens:900,cache_creation_input_tokens:0,output_tokens:50}}));',
    ].join('');
    const res = await delegateToExternalAgent(
      { approved: true, agent: 'claude', prompt: 'x', authorizedDir: dir },
      { probedAgents: probed, codexHome: home, spawnImpl: fakeAgent([], script) },
    );
    expect(res.usage).toMatchObject({ inputTokens: 1000, cachedInputTokens: 900, outputTokens: 50, totalTokens: 1050, source: 'jsonl', model: 'claude-sonnet-4-5' });
  }, 20000);
});

describe('codex-usage helpers', () => {
  it('finds the rollout by thread id across date folders and archived_sessions; reads totals + model', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-usage-find-'));
    try {
      placeRollout(home, 'rollout-killed-run.jsonl', KILLED_ID, '02');
      const archived = path.join(home, 'archived_sessions');
      fs.mkdirSync(archived);
      fs.copyFileSync(path.join(FIX, 'rollout-baseline.jsonl'), path.join(archived, `rollout-2026-11-01T00-00-00-${BASE_ID}.jsonl`));
      expect(findCodexRolloutFile(KILLED_ID, home)).toMatch(/02[\\/]rollout-.*bbbb.*\.jsonl$/);
      expect(findCodexRolloutFile(BASE_ID, home)).toContain('archived_sessions');
      expect(findCodexRolloutFile('../../etc/passwd', home)).toBeNull();
      expect(readCodexRolloutTotals(findCodexRolloutFile(BASE_ID, home))).toEqual({
        totals: { inputTokens: 9000, cachedInputTokens: 6000, outputTokens: 1000, reasoningOutputTokens: 400 },
        model: 'gpt-5.5',
      });
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it('auth mode never reads secrets out; rate-limit mapping classifies windows and converts reset seconds', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-usage-auth-'));
    try {
      expect(readCodexAuthMode(home)).toBeNull();
      fs.writeFileSync(path.join(home, 'auth.json'), JSON.stringify({ auth_mode: 'apikey' }));
      expect(readCodexAuthMode(home)).toBe('apikey');
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
    expect(mapCodexRateLimits({ rateLimits: { primary: { usedPercent: 45.04, windowDurationMins: 300, resetsAt: 1765700000 }, secondary: null } }))
      .toEqual({ primary: { usedPercent: 45, windowMins: 300, resetsAt: 1765700000000 }, secondary: null });
    expect(mapCodexRateLimits({ rateLimits: null })).toBeNull();
    // app-server 读取：注入假的 RPC；超时 / 出错都返回 null，不抛。
    const ok = await readCodexRateLimits({ callImpl: async () => [{ rateLimits: { primary: { usedPercent: 10, windowDurationMins: 300 } } }] });
    expect(ok?.primary?.usedPercent).toBe(10);
    expect(await readCodexRateLimits({ callImpl: async () => { throw new Error('x'); } })).toBeNull();
    expect(await readCodexRateLimits({ timeoutMs: 50, callImpl: () => new Promise(() => {}) })).toBeNull();
  });
});
