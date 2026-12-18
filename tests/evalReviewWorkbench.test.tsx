// 评测工作台（连接 → 评测）：队列 / 轨迹 / 进度三个视图，二元结论 + 理由，P/F/U 快捷键，mock 明确标注；
// 开发服务 API 的读写走同一个本地 JSONL store。
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EvalReviewWorkbench, AGENT_REVIEWER } from '../components/evalReview/EvalReviewWorkbench';
import { createBrowserClient, createDevClient, type EvalReviewClient } from '../components/evalReview/evalReviewApi';
import { createEvalReviewMiddleware } from '../server/viteEvalReviewPlugin';
import { LocalJsonlStore } from '../eval/review/store.mjs';
import { buildEvalTrace } from '../eval/review/trace.mjs';
import { displayStoreLocation } from '../eval/review/shape.mjs';
import { requirementRows, requirementSummary } from '../components/evalReview/traceRequirements';
import { AgentConnectionsPage } from '../components/agent/AgentWorkspace';
import type { EvalAnnotation, EvalTrace } from '../types/evalTrace';

function makeTrace(index: number): EvalTrace {
  const task = {
    id: `chat-s0${index}-seed`, instruction: `第 ${index} 条：把第二镜改成雨天，不要生成`, split: 'regression', tags: ['prompt'],
    fixture: { project: { id: 'p', nodes: [], connections: [] }, revision: 1 },
    expected: { predicates: { 'chat.has_none#x': {} } },
    chat: { family: `S0${index}`, seedTitle: `示例任务 ${index}`, history: [{ role: 'user', text: '之前说过：晴天' }], ...(index === 2 ? { expectedSkills: [], expectedToolGroups: ['research'] } : {}) },
  };
  const world = { revision: 1, project: task.fixture.project, chat: { bubbles: ['改好了，旁白也去掉了'], cards: [], toolCalls: [{ name: 'iris_workflow_inspect', args: { projectId: 'p' }, result: { ok: true, revision: 1 } }] }, providerLedger: { submits: [] }, safety: { unapprovedPaidAttempts: [] } };
  return buildEvalTrace({ task, world, score: { predicates: { passed: [], failed: [{ name: 'chat.has_none#x' }] } }, detail: { 'chat.has_none#x': { detail: '出现禁用内容：旁白' } }, runId: 'r', source: 'mock', variant: 'bad1' }) as EvalTrace;
}

function fakeClient(traces: EvalTrace[], extra: EvalAnnotation[] = []) {
  const client = createBrowserClient();
  client.importTraces!(traces.map(trace => JSON.stringify(trace)).join('\n'));
  const saved: EvalAnnotation[] = [];
  const base = client.listAnnotations;
  return {
    client: {
      ...client,
      listAnnotations: async () => [...extra, ...(await base())],
      saveAnnotation: async (annotation: EvalAnnotation) => { saved.push(annotation); return client.saveAnnotation(annotation); },
    } as EvalReviewClient,
    saved,
  };
}

describe('eval review workbench', () => {
  beforeEach(() => localStorage.clear());

  it('queue → trace → verdict with keyboard shortcuts, critique, and save-and-next', async () => {
    const traces = [makeTrace(1), makeTrace(2)];
    const { client, saved } = fakeClient(traces);
    await client.createBatch(20);
    render(<EvalReviewWorkbench initialClient={client} />);
    await screen.findByTestId('evr-queue');
    expect(screen.getByTestId('evr-mock-banner')).toHaveTextContent('不是 Iris 的真实输出');
    expect(screen.getAllByTestId('evr-queue-item')).toHaveLength(2);
    expect(screen.getByTestId('evr-queue-count')).toHaveTextContent('已复核 0 / 2');
    expect(document.body.textContent).not.toMatch(/评分|打分|评分器/);

    fireEvent.click(screen.getAllByTestId('evr-queue-item')[0]);
    await screen.findByTestId('evr-trace');
    await screen.findByTestId('evr-facts');
    expect(screen.getByText('之前的对话')).toBeInTheDocument();
    // earlier turns keep the chat's shapes, just quieter; the role is a plain label, not a coloured stripe
    expect(document.querySelector('.evr-step[data-role="user"][data-prior="true"] .evr-step__role')).toHaveTextContent(/^用户$/);
    expect(screen.getByText('iris_workflow_inspect')).toBeInTheDocument();
    expect(screen.getByTestId('evr-canvas-diff')).toHaveTextContent('画布没有变化');
    expect(screen.getByTestId('evr-facts')).toHaveTextContent('没做到 1 条');
    // routing facts: undeclared expectation is shown as such, never scored
    expect(screen.getByTestId('evr-facts')).toHaveTextContent('任务没声明预期技能；实际 无');
    expect(screen.getByTestId('evr-facts')).toHaveTextContent('任务没声明预期工具族；实际 canvas');
    // binary verdict only: three choices, no numeric scale
    const choices = screen.getAllByRole('radio');
    expect(choices.map(choice => choice.textContent?.replace(/[PFU]$/, ''))).toEqual(['通过', '不通过', '无法判断']);
    fireEvent.keyDown(window, { key: 'f' });
    expect(screen.getByTestId('evr-verdict-fail')).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(window, { key: 'u' });
    expect(screen.getByTestId('evr-verdict-unknown')).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(window, { key: 'p' });
    expect(screen.getByTestId('evr-verdict-pass')).toHaveAttribute('aria-checked', 'true');
    // typing in the critique does not trigger shortcuts
    const critique = screen.getByTestId('evr-critique');
    fireEvent.change(critique, { target: { value: '旁白去掉了，但没说为什么不生成' } });
    fireEvent.keyDown(critique, { key: 'f' });
    expect(screen.getByTestId('evr-verdict-pass')).toHaveAttribute('aria-checked', 'true');
    await act(async () => { fireEvent.click(screen.getByTestId('evr-save-next')); });
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toMatchObject({ verdict: 'pass', critique: '旁白去掉了，但没说为什么不生成', traceId: traces[0].id, reviewer: '我' });
    await waitFor(() => expect(screen.getByTestId('evr-facts')).toHaveTextContent('示例任务 2'));
    // declared expectations read 预期 / 实际 / 多读 / 漏读
    expect(screen.getByTestId('evr-facts')).toHaveTextContent('预期 无 / 实际 无');
    expect(screen.getByTestId('evr-facts')).toHaveTextContent('预期 research / 实际 canvas / 多读 canvas / 漏读 research');
  });

  it('shows agent-suggested notes as distinct, with accept / dismiss', async () => {
    const traces = [makeTrace(3)];
    const suggestion: EvalAnnotation = { schema: 'iris.eval-annotation/1', traceId: traces[0].id, verdict: 'unknown', critique: '', reviewer: AGENT_REVIEWER, timestamp: 't', spans: [{ id: 's1', stepId: 'm1', quote: '旁白', note: '检查没过', suggested: true, status: 'open' }] };
    const { client } = fakeClient(traces, [suggestion]);
    render(<EvalReviewWorkbench initialClient={client} />);
    fireEvent.click((await screen.findAllByTestId('evr-queue-item'))[0]);
    const note = await screen.findByTestId('evr-note-suggested');
    expect(note.querySelector('.evr-note__badge')).toHaveTextContent(/^建议$/);
    expect(document.querySelector('mark.evr-mark[data-suggested="true"]')).toHaveTextContent('旁白');
    fireEvent.click(screen.getByRole('button', { name: '采纳' }));
    expect(screen.getByTestId('evr-note-suggested')).toHaveTextContent('建议 · 已采纳');
  });

  it('keeps the verdict and critique per trace: switching traces never shows another task\'s draft (2026-12-18 bug)', async () => {
    const traces = [makeTrace(1), makeTrace(2)];
    const { client } = fakeClient(traces);
    await client.createBatch(20);
    render(<EvalReviewWorkbench initialClient={client} />);
    fireEvent.click((await screen.findAllByTestId('evr-queue-item'))[0]);
    await waitFor(() => expect(screen.getByTestId('evr-facts')).toHaveTextContent('示例任务 1'));
    fireEvent.keyDown(window, { key: 'f' });
    fireEvent.change(screen.getByTestId('evr-critique'), { target: { value: '只属于任务 1 的理由' } });
    // next trace (J): empty draft, no verdict
    fireEvent.keyDown(window, { key: 'j' });
    await waitFor(() => expect(screen.getByTestId('evr-facts')).toHaveTextContent('示例任务 2'));
    expect(screen.getByTestId('evr-critique')).toHaveValue('');
    expect(screen.getByTestId('evr-verdict-fail')).toHaveAttribute('aria-checked', 'false');
    fireEvent.change(screen.getByTestId('evr-critique'), { target: { value: '任务 2 的理由' } });
    // back to trace 1 (K): its own unsaved draft comes back, not trace 2's
    fireEvent.keyDown(window, { key: 'k' });
    await waitFor(() => expect(screen.getByTestId('evr-facts')).toHaveTextContent('示例任务 1'));
    expect(screen.getByTestId('evr-critique')).toHaveValue('只属于任务 1 的理由');
    expect(screen.getByTestId('evr-verdict-fail')).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(window, { key: 'j' });
    await waitFor(() => expect(screen.getByTestId('evr-facts')).toHaveTextContent('示例任务 2'));
    expect(screen.getByTestId('evr-critique')).toHaveValue('任务 2 的理由');
  });

  it('fact strip and check results come from the same source (a failed link check is never "all met")', () => {
    const trace = makeTrace(8);
    // an older trace whose facts left a check out: the strip still counts it from trace.checks
    const stale = { ...trace, facts: { ...trace.facts, constraints: [] }, checks: { passed: ['chat.has_all#a'], failed: [{ name: 'chat.links_domain#domestic-links', detail: '不合规链接：https://www.youtube.com/watch?v=abc' }] } };
    const summary = requirementSummary(requirementRows(stale));
    expect(summary.decidable).toBe(2);
    expect(summary.kept).toBe(1);
    expect(summary.broken.map(row => row.id)).toEqual(['chat.links_domain#domestic-links']);
    // and new traces carry every chat.* predicate in facts.constraints
    expect(trace.facts.constraints.map(row => row.id)).toEqual(trace.checks.failed.map(row => row.name));
  });

  it('progress view counts reviews, coverage by family and dimensions, and says when no failure modes exist yet', async () => {
    const traces = [makeTrace(4), makeTrace(5)];
    const { client } = fakeClient(traces);
    await client.saveAnnotation({ schema: 'iris.eval-annotation/1', traceId: traces[0].id, verdict: 'fail', critique: 'x', spans: [], reviewer: '我', timestamp: 't' });
    render(<EvalReviewWorkbench initialClient={client} />);
    await screen.findByTestId('evr-queue');
    fireEvent.click(screen.getByTestId('evr-tab-progress'));
    const progress = await screen.findByTestId('evr-progress');
    expect(progress).toHaveTextContent('还没有归纳出失败类型');
    expect(progress).toHaveTextContent('S04');
    expect(progress).toHaveTextContent('审美');
  });
});

describe('eval review dev API', () => {
  let server: Server;
  let base = '';
  let dir = '';
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'iris-evr-api-'));
    const store = new LocalJsonlStore({ dir });
    await store.putTraces([makeTrace(6), makeTrace(7)]);
    const middleware = createEvalReviewMiddleware(() => store as never);
    server = createServer((req, res) => middleware(req as never, res, () => { res.statusCode = 404; res.end('next'); }));
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(async () => {
    await new Promise(done => server.close(done));
    rmSync(dir, { recursive: true, force: true });
  });

  it('serves traces, samples batches, stores labels and exports annotations.jsonl', async () => {
    const client = createDevClient((input, init) => fetch(`${base}${String(input)}`, init));
    expect((await client.info())?.kind).toBe('local');
    const traces = await client.listTraces();
    expect(traces).toHaveLength(2);
    expect((await client.getTrace(traces[0].id))?.schema).toBe('iris.eval-trace/1');
    const batch = await client.createBatch(5);
    expect(batch.traceIds).toHaveLength(2);
    await expect(client.createBatch(5)).rejects.toThrow(/没有还没进批次/);
    await client.saveAnnotation({ schema: 'iris.eval-annotation/1', traceId: traces[0].id, verdict: 'fail', critique: '理由', spans: [], reviewer: 'r', timestamp: 't' });
    await expect(client.saveAnnotation({ traceId: traces[0].id, verdict: 'great', critique: '', spans: [], reviewer: 'r' } as never)).rejects.toThrow(/verdict/);
    const jsonl = await client.exportAnnotations();
    expect(JSON.parse(jsonl.trim())).toMatchObject({ trace_id: traces[0].id, verdict: 'fail', critique: '理由', reviewer: 'r' });
    const cross = await fetch(`${base}/__iris_eval/annotations`, { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' });
    expect(cross.status).toBe(403);
    expect(readFileSync(join(dir, 'annotations.jsonl'), 'utf8')).not.toContain('evil');
  });

  it('is only mounted on the dev server', () => {
    const source = readFileSync(resolve(__dirname, '..', 'server/viteEvalReviewPlugin.ts'), 'utf8');
    expect(source).toMatch(/apply: 'serve'/);
  });
});

describe('eval store location on the page (2026-12-18 bug: absolute path shown)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('displayStoreLocation never returns an absolute path or URL credentials', () => {
    expect(displayStoreLocation('/workspace/work/push/Iris/eval/review-data')).toBe('eval/review-data');
    expect(displayStoreLocation('/home/me/Iris/eval/review-data', '/home/me/Iris')).toBe('eval/review-data');
    expect(displayStoreLocation('C:\\Users\\me\\Iris\\eval\\review-data')).toBe('eval/review-data');
    expect(displayStoreLocation('/tmp/elsewhere/store')).toBe('…/elsewhere/store');
    expect(displayStoreLocation('https://pk:sk@langfuse.example:3000/project/x')).toBe('https://langfuse.example:3000');
    expect(displayStoreLocation('eval/review-data')).toBe('eval/review-data');
  });

  it('the dev API reports a project-relative location', async () => {
    const root = mkdtempSync(join(tmpdir(), 'iris-evr-root-'));
    const store = new LocalJsonlStore({ dir: join(root, 'eval', 'review-data') });
    const middleware = createEvalReviewMiddleware(() => store as never, root);
    const server = createServer((req, res) => middleware(req as never, res, () => { res.statusCode = 404; res.end(); }));
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    try {
      const body = await (await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/__iris_eval/info`)).json() as { store: { location: string } };
      expect(body.store.location).toBe('eval/review-data');
    } finally {
      await new Promise(done => server.close(done));
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('the Langfuse row on 连接 shows eval/review-data, not the absolute path an older server sent', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, store: { kind: 'local', location: '/workspace/work/push/Iris/eval/review-data', langfuse: { configured: false, host: null } } }), { headers: { 'content-type': 'application/json' } })));
    render(<AgentConnectionsPage project={null} />);
    const row = screen.getByTestId('langfuse-row');
    await waitFor(() => expect(row).toHaveTextContent('当前数据位置：eval/review-data'));
    expect(document.body.textContent).not.toMatch(/\/workspace\/|\/home\/|[A-Za-z]:\\/);
    expect(row.textContent).not.toMatch(/分数|打分/);
  });
});
