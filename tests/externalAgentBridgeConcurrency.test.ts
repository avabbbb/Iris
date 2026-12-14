// @vitest-environment node
// 外部 Agent 委派（BYOA）补漏（2026-12-14，接在 .iris/runs/<runId>/ 运行隔离之后）：
// - JSONL 事件里点名的本地文件：别的运行目录里的、本次运行开始前就有的，都不收（不串收）；
// - 超时被杀 / 非零退出：标明「外部 Agent 可能已消耗额度」，只启动一次，不自动重试。
import { spawn, type SpawnOptions } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { delegateToExternalAgent, materializeMultimodalEventArtifacts } from '../agent/external-agent-bridge.js';

const probed = { codex: { installed: true, binary: 'codex' }, claude: { installed: true, binary: 'claude' } };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);

// 假 Agent：按环境变量写自己的产物，可选在 JSONL 里点名几个本地文件。
function agentSpawn(calls: string[], script: string) {
  return (bin: string, _argv: string[], opts: SpawnOptions) => {
    calls.push(bin);
    return spawn(process.execPath, ['-e', script], opts);
  };
}

describe('external agent delegation: no cross-harvest', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-byoa-conc-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it("an agent that names another run's file or an old file in its events does not pull it in", async () => {
    // 另一个运行的产物、和本次运行开始前就在的旧图。
    const otherOut = path.join(dir, '.iris', 'runs', 'run-other', 'outputs');
    fs.mkdirSync(otherOut, { recursive: true });
    fs.writeFileSync(path.join(otherOut, 'theirs.png'), PNG);
    fs.writeFileSync(path.join(dir, 'stale.png'), Buffer.concat([PNG, Buffer.from([1])]));
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(path.join(dir, 'stale.png'), old, old);
    const calls: string[] = [];
    const script = 'const fs=require("fs");fs.writeFileSync("fresh.png",Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,7,7,7,2]));'
      + 'console.log(JSON.stringify({type:"tool_result",files:[".iris/runs/run-other/outputs/theirs.png","stale.png","fresh.png"]}));';
    const res = await delegateToExternalAgent(
      { approved: true, agent: 'codex', prompt: '画图', authorizedDir: dir },
      { probedAgents: probed, spawnImpl: agentSpawn(calls, script), runIdImpl: () => 'run-own' },
    );
    expect(res.ok).toBe(true);
    expect(res.artifacts).toHaveLength(1);
    expect(res.artifacts[0].filename).toMatch(/^fresh_[0-9a-f]{10}\.png$/);
    expect(fs.readdirSync(otherOut)).toEqual(['theirs.png']);
  });

  it('materializeMultimodalEventArtifacts: skips `.iris/` and files older than sinceMs', () => {
    const ownOut = path.join(dir, '.iris', 'runs', 'run-own', 'outputs');
    const otherOut = path.join(dir, '.iris', 'runs', 'run-other', 'outputs');
    fs.mkdirSync(ownOut, { recursive: true });
    fs.mkdirSync(otherOut, { recursive: true });
    fs.writeFileSync(path.join(otherOut, 'theirs.png'), PNG);
    fs.writeFileSync(path.join(dir, 'stale.png'), Buffer.concat([PNG, Buffer.from([1])]));
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(path.join(dir, 'stale.png'), old, old);
    fs.writeFileSync(path.join(dir, 'fresh.png'), Buffer.concat([PNG, Buffer.from([2])]));
    const count = materializeMultimodalEventArtifacts(
      [{ type: 'tool_result', files: ['.iris/runs/run-other/outputs/theirs.png', 'stale.png', 'fresh.png'] }],
      dir,
      ownOut,
      { sinceMs: Date.now() - 10_000 },
    );
    expect(count).toBe(1);
    expect(fs.readdirSync(ownOut)[0]).toMatch(/^fresh_[0-9a-f]{10}\.png$/);
  });
});

describe('external agent delegation: possible spend, never auto-retried', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-byoa-spend-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('timeout: kills the agent once, flags mayHaveSpent / retryable:false, keeps runId + elapsedMs', async () => {
    const calls: string[] = [];
    let error: unknown;
    try {
      await delegateToExternalAgent(
        { approved: true, agent: 'codex', prompt: '一直不结束', authorizedDir: dir, timeoutMs: 5000 },
        { probedAgents: probed, spawnImpl: agentSpawn(calls, 'setTimeout(() => {}, 60000);'), runIdImpl: () => 'run-timeout' },
      );
    } catch (err) {
      error = err;
    }
    expect(calls).toEqual(['codex']); // 只启动一次
    const e = error as { code?: string; status?: number; message?: string; details?: Record<string, unknown> };
    expect(e?.code).toBe('EXTERNAL_AGENT_TIMEOUT');
    expect(e?.status).toBe(504);
    expect(e?.message).toContain('外部 Agent 可能已消耗额度');
    expect(e?.message).toContain('不会自动重试');
    expect(e?.details).toMatchObject({ runId: 'run-timeout', mayHaveSpent: true, retryable: false });
    expect(typeof e?.details?.elapsedMs).toBe('number');
  }, 20000);

  it('non-zero exit after the agent started: mayHaveSpent / retryable:false', async () => {
    const calls: string[] = [];
    const res = await delegateToExternalAgent(
      { approved: true, agent: 'claude', prompt: '会失败', authorizedDir: dir },
      { probedAgents: probed, spawnImpl: agentSpawn(calls, 'console.error("boom");process.exit(3);') },
    );
    expect(calls).toEqual(['claude']);
    expect(res.ok).toBe(false);
    expect(res.exitCode).toBe(3);
    expect(res).toMatchObject({ mayHaveSpent: true, retryable: false });
  });

  it('a successful run carries no spend flag', async () => {
    const res = await delegateToExternalAgent(
      { approved: true, agent: 'codex', prompt: '好的', authorizedDir: dir },
      { probedAgents: probed, spawnImpl: agentSpawn([], 'console.log(JSON.stringify({type:"agent_message",message:"ok"}));') },
    );
    expect(res.ok).toBe(true);
    expect(res).not.toHaveProperty('mayHaveSpent');
  });
});
