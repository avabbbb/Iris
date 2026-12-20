// 外部 Agent 委派按运行隔离（2026-12-14）：同一授权目录里同时跑两个外部 Agent，
// 各自读到自己的任务文件、只收回自己的产物；运行目录在 `.iris/runs/<runId>/`，`.iris/.gitignore` 防误提交。
import { spawn, type SpawnOptions } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDelegationRunId, prepareDelegationRunDir } from '../agent/external-agent-bridge.js';
import { grantedDelegate } from './helpers/grantedDelegate';

// 假 Agent：先读自己的任务文件，等一会儿（让两次运行重叠），再把读到的目标写进自己的产物目录。
function slowEchoSpawn(delayMs: number) {
  return (_bin: string, _argv: string[], opts: SpawnOptions) => spawn(process.execPath, [
    '-e',
    `const fs=require("fs");const ctx=JSON.parse(fs.readFileSync(process.env.IRIS_TASK_CONTEXT,"utf8"));`
      + `setTimeout(()=>{fs.writeFileSync(process.env.IRIS_OUTPUT_DIR+"/result.md","# "+ctx.goal+"\\n");`
      + `console.log(JSON.stringify({type:"agent_message",message:ctx.runId}));},${delayMs});`,
  ], opts);
}

const probed = { codex: { installed: true, binary: 'codex' }, claude: { installed: true, binary: 'claude' } };

describe('external agent delegation run isolation', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-byoa-runs-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('two concurrent runs in one directory each see their own context and harvest only their own outputs', async () => {
    const [a, b] = await Promise.all([
      grantedDelegate({ approved: true, agent: 'codex', prompt: '任务甲', authorizedDir: dir, projectId: 'p1' }, { probedAgents: probed, spawnImpl: slowEchoSpawn(300) }),
      grantedDelegate({ approved: true, agent: 'claude', prompt: '任务乙', authorizedDir: dir, projectId: 'p1' }, { probedAgents: probed, spawnImpl: slowEchoSpawn(50) }),
    ]);
    expect(a.runId).not.toBe(b.runId);
    expect(a.summary).toBe(a.runId);
    expect(b.summary).toBe(b.runId);
    expect(a.artifacts).toHaveLength(1);
    expect(b.artifacts).toHaveLength(1);
    expect(a.artifacts[0].relativePath).toBe(`.iris/runs/${a.runId}/outputs/result.md`);
    expect(b.artifacts[0].relativePath).toBe(`.iris/runs/${b.runId}/outputs/result.md`);
    expect(fs.readFileSync(path.join(dir, a.artifacts[0].relativePath), 'utf8')).toContain('任务甲');
    expect(fs.readFileSync(path.join(dir, b.artifacts[0].relativePath), 'utf8')).toContain('任务乙');
    expect(fs.existsSync(path.join(dir, '.iris-task-context.json'))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'iris-outputs'))).toBe(false);
    expect(fs.readFileSync(path.join(dir, '.iris', '.gitignore'), 'utf8')).toBe('*\n');
  });

  it('context.json names its own run and the relative output directory', async () => {
    const res = await grantedDelegate(
      { approved: true, agent: 'codex', prompt: '写说明', authorizedDir: dir, projectId: 'p2' },
      { probedAgents: probed, spawnImpl: slowEchoSpawn(0), runIdImpl: () => 'run-fixed' },
    );
    expect(res.runId).toBe('run-fixed');
    const ctx = JSON.parse(fs.readFileSync(path.join(dir, '.iris/runs/run-fixed/context.json'), 'utf8'));
    expect(ctx).toMatchObject({ runId: 'run-fixed', projectId: 'p2', goal: '写说明', outputDirectory: '.iris/runs/run-fixed/outputs' });
  });

  it('rejects a reused run id instead of sharing the directory', () => {
    prepareDelegationRunDir(dir, 'run-dup');
    expect(() => prepareDelegationRunDir(dir, 'run-dup')).toThrow(/运行目录已存在/);
  });

  it('never builds a path from an unsafe run id', () => {
    expect(createDelegationRunId(() => '../escape')).toMatch(/^run-[a-z0-9]+-[0-9a-f]{8}$/);
    expect(() => prepareDelegationRunDir(dir, '../escape')).toThrow(/非法运行 id/);
  });
});
