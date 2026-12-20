// 外部 Agent 委派客户端（2026-12-14）：Bridge 报超时 / 运行失败时，结果标明「可能已消耗额度」，且只请求一次（不自动重试）。
import { describe, expect, it, vi } from 'vitest';
import { delegateExternalAgentViaBridge } from '../services/localExecBridgeClient';
import type { ManagedAgentConnection } from '../services/managedAgentConnection';

const connection = { url: 'http://127.0.0.1:1', token: 't' } as unknown as ManagedAgentConnection;
// 本地访问 P0：委派只认 grantId + 一次性批准凭证。
const request = { agent: 'codex' as const, prompt: 'x', grantId: 'g1', approvalToken: 'tok' };

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('delegateExternalAgentViaBridge: possible spend is surfaced, never retried', () => {
  it('timeout (504) → mayHaveSpent, one request only', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(504, {
      ok: false,
      error: {
        code: 'EXTERNAL_AGENT_TIMEOUT',
        message: '外部 Agent codex 超过 5000ms 时限，已被终止。外部 Agent 可能已消耗额度，Iris 不会自动重试；需要的话请确认后再手动发起。',
        details: { runId: 'run-timeout', elapsedMs: 5003, mayHaveSpent: true, retryable: false },
      },
    }));
    const result = await delegateExternalAgentViaBridge(request, connection, fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(false);
    expect(result.mayHaveSpent).toBe(true);
    expect(result.error?.code).toBe('EXTERNAL_AGENT_TIMEOUT');
    expect(result.error?.message).toContain('可能已消耗额度');
    expect(result.runId).toBe('run-timeout');
  });

  it('agent exited non-zero (200, ok:false, mayHaveSpent) → flagged with a default message', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, { ok: false, runId: 'r1', mayHaveSpent: true, retryable: false, artifacts: [] }));
    const result = await delegateExternalAgentViaBridge(request, connection, fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.mayHaveSpent).toBe(true);
    expect(result.runId).toBe('r1');
    expect(result.error?.message).toContain('可能已消耗额度');
  });

  it('rejected before the agent started (403 approval) → no spend flag', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(403, { ok: false, error: { code: 'DELEGATION_APPROVAL_REQUIRED', message: 'need approval' } }));
    const result = await delegateExternalAgentViaBridge(request, connection, fetchImpl as unknown as typeof fetch);
    expect(result.mayHaveSpent).toBeUndefined();
    expect(result.error?.code).toBe('DELEGATION_APPROVAL_REQUIRED');
  });

  it('success passes runId through and carries no spend flag', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, { ok: true, runId: 'run-ok', summary: 'done', artifacts: [] }));
    const result = await delegateExternalAgentViaBridge(request, connection, fetchImpl as unknown as typeof fetch);
    expect(result.ok).toBe(true);
    expect(result.runId).toBe('run-ok');
    expect(result.mayHaveSpent).toBeUndefined();
  });
});
