// 外部 Agent 委派：同一任务的过期运行（接在 .iris/runs/<runId>/ 运行隔离之后）。
// 调用方带同一个 taskId 又派了一次：较早那次结束时返回 stale:true、不回收产物；Bridge 路由不入库；客户端报 STALE_DISPATCH。
import { spawn, type SpawnOptions } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { delegateToExternalAgent, normalizeDelegationTaskId } from '../agent/external-agent-bridge.js';
import { delegateExternalAgentViaBridge } from '../services/localExecBridgeClient';
import type { ManagedAgentConnection } from '../services/managedAgentConnection';

const probed = { codex: { installed: true, binary: 'codex' }, claude: { installed: true, binary: 'claude' } };

// 假 Agent：等一会儿再写一份产物，让两次运行重叠。
function slowWriter(delayMs: number) {
  return (_bin: string, _argv: string[], opts: SpawnOptions) => spawn(process.execPath, [
    '-e',
    `setTimeout(()=>{require("fs").writeFileSync(process.env.IRIS_OUTPUT_DIR+"/out.md","# "+(process.env.IRIS_TASK_ID||"-")+"\\n");},${delayMs});`,
  ], opts);
}

describe('external agent delegation: stale dispatch of the same task', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-byoa-stale-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('an older run superseded by a newer run of the same taskId returns stale:true with no artifacts', async () => {
    const base = { approved: true, agent: 'codex' as const, prompt: '做图', authorizedDir: dir, projectId: 'p', taskId: 'task-x' };
    const older = delegateToExternalAgent(base, { probedAgents: probed, spawnImpl: slowWriter(400), runIdImpl: () => 'run-old' });
    await new Promise(resolve => setTimeout(resolve, 60));
    const newer = delegateToExternalAgent(base, { probedAgents: probed, spawnImpl: slowWriter(30), runIdImpl: () => 'run-new' });
    const [o, n] = await Promise.all([older, newer]);
    expect(n.stale).toBeUndefined();
    expect(n.taskId).toBe('task-x');
    expect(n.artifacts).toHaveLength(1);
    expect(n.artifacts[0].relativePath).toBe('.iris/runs/run-new/outputs/out.md');
    expect(o.stale).toBe(true);
    expect(o.taskId).toBe('task-x');
    expect(o.artifacts).toEqual([]);
    // 旧运行的文件留在它自己的运行目录里，只是不回收。
    expect(fs.existsSync(path.join(dir, '.iris/runs/run-old/outputs/out.md'))).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(dir, '.iris/runs/run-old/context.json'), 'utf8')).taskId).toBe('task-x');
  });

  it('different taskIds, or no taskId at all, never mark each other stale', async () => {
    const base = { approved: true, agent: 'codex' as const, prompt: '做图', authorizedDir: dir };
    const [a, b, c, d] = await Promise.all([
      delegateToExternalAgent({ ...base, taskId: 'task-a' }, { probedAgents: probed, spawnImpl: slowWriter(250) }),
      delegateToExternalAgent({ ...base, taskId: 'task-b' }, { probedAgents: probed, spawnImpl: slowWriter(20) }),
      delegateToExternalAgent(base, { probedAgents: probed, spawnImpl: slowWriter(200) }),
      delegateToExternalAgent(base, { probedAgents: probed, spawnImpl: slowWriter(20) }),
    ]);
    for (const res of [a, b, c, d]) {
      expect(res.stale).toBeUndefined();
      expect(res.artifacts).toHaveLength(1);
    }
    expect(c.taskId).toBeUndefined();
  });

  it('a later dispatch of the same task after the earlier one finished is not stale', async () => {
    const base = { approved: true, agent: 'codex' as const, prompt: '做图', authorizedDir: dir, taskId: 'task-seq' };
    const first = await delegateToExternalAgent(base, { probedAgents: probed, spawnImpl: slowWriter(10) });
    const second = await delegateToExternalAgent(base, { probedAgents: probed, spawnImpl: slowWriter(10) });
    expect(first.stale).toBeUndefined();
    expect(second.stale).toBeUndefined();
  });

  it('taskId must use the run-id charset; anything else disables the rule', () => {
    expect(normalizeDelegationTaskId('task_1-a')).toBe('task_1-a');
    expect(normalizeDelegationTaskId('../x')).toBeNull();
    expect(normalizeDelegationTaskId('')).toBeNull();
    expect(normalizeDelegationTaskId(42)).toBeNull();
  });

  it('the Bridge route skips inbox ingest and the shared turn for stale results', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../agent/index.js'), 'utf8');
    const route = source.slice(source.indexOf("url.pathname === '/external-agents/delegate') {"));
    const staleAt = route.indexOf('if (result.stale) return json(response, 200, { ...result, artifacts: [] });');
    expect(staleAt).toBeGreaterThan(0);
    expect(staleAt).toBeLessThan(route.indexOf('ingestIntoAgentInbox('));
    expect(staleAt).toBeLessThan(route.indexOf('recordByoaConversationTurn('));
  });
});

describe('delegateExternalAgentViaBridge: stale results surface as STALE_DISPATCH and are not ingested', () => {
  const connection = { url: 'http://127.0.0.1:1', token: 't' } as unknown as ManagedAgentConnection;
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  it('stale:true → ok:false, STALE_DISPATCH, no artifacts, one request', async () => {
    const fetchImpl = vi.fn(async () => json(200, {
      ok: true, stale: true, runId: 'run-old', taskId: 'task-x', summary: 'old',
      artifacts: [{ id: 'a1', filename: 'out.md', kind: 'document' }],
    }));
    const result = await delegateExternalAgentViaBridge({ agent: 'codex', prompt: 'x', authorizedDir: '/tmp/x', approved: true, taskId: 'task-x' }, connection, fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body)).taskId).toBe('task-x');
    expect(result).toMatchObject({ ok: false, stale: true, runId: 'run-old', artifacts: [], error: { code: 'STALE_DISPATCH' } });
    expect(result.error?.message).not.toMatch(/taskId|runId|Bridge/);
  });

  it('a stale run that also timed out is still reported as STALE_DISPATCH', async () => {
    const fetchImpl = vi.fn(async () => json(504, { ok: false, error: { code: 'EXTERNAL_AGENT_TIMEOUT', message: 't', details: { runId: 'run-old', stale: true, mayHaveSpent: true } } }));
    const result = await delegateExternalAgentViaBridge({ agent: 'codex', prompt: 'x', authorizedDir: '/tmp/x', approved: true, taskId: 't' }, connection, fetchImpl as unknown as typeof fetch);
    expect(result).toMatchObject({ ok: false, stale: true, runId: 'run-old', error: { code: 'STALE_DISPATCH' } });
  });
});
