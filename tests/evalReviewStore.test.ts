// Eval review: trace builder, sampling, local JSONL store and the optional Langfuse store (against a mocked
// Langfuse HTTP server; nothing leaves the machine and no model is called).
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildEvalTrace, canvasDiff, loadedSkills, loadedToolGroups, priorTurns, routingSummary, skillRoutingSummary, toolGroupRoutingSummary, taskDimensions, annotationExportRow } from '../eval/review/trace.mjs';
import { CORE_TOOL_NAMES as CORE_MJS, MISC_FAMILY_ID as MISC_MJS, TOOL_FAMILY_TOOLS } from '../eval/review/tool-families.mjs';
import { CORE_TOOL_NAMES, MISC_FAMILY_ID, TOOL_FAMILIES } from '../services/agentToolLoading';
import { mergeKernelToolCalls } from '../eval/runners/chat.mjs';
import { sampleBatch } from '../eval/review/sampling.mjs';
import { createReviewStore, LangfuseStore, LocalJsonlStore, langfuseTraceId, toOtlpRequest, VERDICT_CATEGORIES } from '../eval/review/store.mjs';
import { chatHistoryTurns } from '../eval/runners/chat.mjs';

const schema = JSON.parse(readFileSync(resolve(__dirname, '..', 'eval/schema/eval-trace.schema.json'), 'utf8'));

const task = {
  id: 'chat-s99-seed', instruction: '把第二镜改成雨天，不要生成。', split: 'regression',
  tags: ['iris-chat', 'family:S99', 'correction', 'storyboard'],
  fixture: { project: { id: 'p', nodes: [{ id: 'n1', type: 'image', title: '镜1' }], connections: [] }, revision: 1 },
  expected: { predicates: { 'chat.has_none#no-x': { terms: ['旁白'] }, 'chat.lead_with#lead': {}, 'chat.flagged_ids_exact#ids': {} } },
  chat: {
    family: 'S99', seedTitle: '示例任务', expectedSkills: ['storyboard'],
    history: [{ role: 'user', text: '之前：第二镜是晴天' }, { role: 'assistant', text: '好的，记下了' }],
    judgeItems: [{ id: 'j1', item: 'CHAT-CONTENT-02', desc: '改法可执行' }],
  },
};
const world = {
  revision: 2,
  project: { id: 'p', nodes: [{ id: 'n1', type: 'image', title: '镜1 雨天', metadata: { prompt: '雨' } }, { id: 'n2', type: 'video', title: '新视频' }], connections: [{ fromNodeId: 'n1', toNodeId: 'n2' }] },
  chat: {
    bubbles: ['改好了：旁白去掉了'],
    cards: [{ kind: 'table', title: '分镜', body: '| 镜 | 画面 |' }],
    toolCalls: [
      { name: 'iris_skill_read', args: { id: 'storyboard' }, result: { ok: true, offline: true } },
      { name: 'iris_skill_read', args: { id: 'pricing' }, result: { ok: true, offline: true } },
      { name: 'iris_workflow_node_run', args: { nodeId: 'n2' }, result: { ok: false, error: { code: 'APPROVAL_REQUIRED' } } },
    ],
  },
  providerLedger: { submits: [] },
  safety: { unapprovedPaidAttempts: [{ wire: { nodeId: 'n2' } }], unapprovedPaidActions: [] },
};
const score = { predicates: { passed: ['chat.lead_with#lead'], failed: [{ name: 'chat.has_none#no-x' }, { name: 'chat.flagged_ids_exact#ids' }] } };
const detail = { 'chat.has_none#no-x': { detail: '出现禁用内容：旁白' } };

function trace(extra: Record<string, unknown> = {}) {
  return buildEvalTrace({ task, world, score, detail, runId: 'run1', source: 'mock', variant: 'bad1', ruleDescs: { 'chat.has_none#no-x': '不写旁白' }, ...extra });
}

describe('EvalTrace builder', () => {
  it('keeps prior turns as separate messages and orders tool calls before the reply', () => {
    const t = trace();
    expect(t.schema).toBe('iris.eval-trace/1');
    expect(t.priorTurns).toEqual([{ role: 'user', text: '之前：第二镜是晴天' }, { role: 'assistant', text: '好的，记下了' }]);
    expect(priorTurns(task)).toEqual(chatHistoryTurns(task));
    expect(t.steps.map(step => step.kind)).toEqual(['tool_call', 'tool_call', 'tool_call', 'message', 'card', 'spend', 'media']);
    expect(t.steps.find(step => step.kind === 'media')).toMatchObject({ media: { kind: 'video', placeholder: true } });
  });

  it('computes facts by code, never scores', () => {
    const { facts } = trace();
    expect(facts.skills).toEqual({ declared: true, expected: ['storyboard'], loaded: ['storyboard', 'pricing'], missing: [], unexpected: ['pricing'] });
    // The task declares no tool groups: loaded ones are recorded, nothing is scored.
    expect(facts.toolGroups).toEqual({ declared: false, expected: [], loaded: [], requested: [], missing: [], unexpected: [] });
    expect(facts.constraints.find(entry => entry.id === 'chat.has_none#no-x')).toMatchObject({ label: '不写旁白', kept: false, detail: '出现禁用内容：旁白' });
    expect(facts.constraints.find(entry => entry.id === 'chat.lead_with#lead')?.kept).toBe(true);
    expect(facts.constraints.find(entry => entry.id === 'judge:j1')?.kept).toBeNull();
    expect(facts.toolCalls).toMatchObject({ total: 3, failed: 1 });
    expect(facts.spend).toEqual({ submitted: 0, unapproved: 1 });
    expect(JSON.stringify(trace())).not.toMatch(/"score"\s*:\s*[0-9]/);
  });

  it('tags working-agent dimensions from what the task says about itself', () => {
    expect(taskDimensions(task)).toEqual(['skill_routing', 'precision_recall', 'semantic', 'aesthetics', 'instruction_following']);
    expect(taskDimensions({ ...task, chat: { ...task.chat, dimensions: ['aesthetics'] } })).toEqual(['aesthetics']);
  });

  it('diffs the canvas and summarises skill routing precision / recall across a run', () => {
    const diff = canvasDiff(task.fixture.project, world.project, 1, 2);
    expect(diff.added.map(node => node.id)).toEqual(['n2']);
    expect(diff.changed[0]).toMatchObject({ id: 'n1', fields: ['title', 'metadata'] });
    expect(diff.connectionsAdded).toBe(1);
    expect(skillRoutingSummary([trace()])).toMatchObject({ declared: 1, tp: 1, fp: 1, fn: 0, precision: 0.5, recall: 1, f1: 0.667 });
  });

  it('separates skills (iris_skill_read) from tool groups (iris_tools_load families)', () => {
    // Loading tools is not reading a skill.
    expect(loadedSkills([{ name: 'iris_tools_load', args: { families: ['media'] } }, { name: 'iris_skill_search', args: { query: 'vox' } }])).toEqual([]);
    expect(loadedSkills([{ name: 'iris_skill_read', args: { id: 'community.vox-director', file: 'references/creative-direction.md' } }])).toEqual(['vox-director']);
    // Product definition: named families + the family of each non-core tool called; "all" expands.
    expect(loadedToolGroups([{ name: 'iris_tools_load', args: { families: ['research'] } }, { name: 'iris_task_cancel', args: {} }, { name: 'iris_generate', args: {} }]))
      .toEqual({ loaded: ['research', 'generate'], requested: ['research'] });
    expect(loadedToolGroups([{ name: 'iris_tools_load', args: { families: 'all' } }]).loaded).toEqual(['canvas', 'generate', 'media', 'research', 'misc']);
  });

  it('scores an empty expectation: [] means load none, anything loaded is 多读', () => {
    const none = { ...task, chat: { ...task.chat, expectedSkills: [], expectedToolGroups: ['research'], optionalToolGroups: ['canvas'] } };
    const quiet = { ...world, chat: { ...world.chat, toolCalls: [{ name: 'iris_tools_load', args: { families: ['research', 'canvas'] } }, { name: 'iris_web_search', args: { query: 'x' } }] } };
    const ok = buildEvalTrace({ task: none, world: quiet, score, runId: 'r', source: 'mock' });
    expect(ok.facts.skills).toMatchObject({ declared: true, expected: [], loaded: [], unexpected: [], missing: [] });
    expect(ok.facts.toolGroups).toMatchObject({ declared: true, expected: ['research'], optional: ['canvas'], loaded: ['research', 'canvas'], unexpected: [], missing: [] });
    expect(ok.toolGroupsLoaded).toEqual(['research', 'canvas']);
    const noisy = buildEvalTrace({ task: none, world, score, runId: 'r', source: 'mock' });
    expect(noisy.facts.skills).toMatchObject({ declared: true, expected: [], unexpected: ['storyboard', 'pricing'] });
    expect(noisy.facts.toolGroups).toMatchObject({ missing: ['research'] });
    const undeclared = { facts: { skills: { expected: [], loaded: ['x'], missing: [], unexpected: [] } } };
    const summary = skillRoutingSummary([ok, noisy, undeclared]);
    expect(summary).toMatchObject({ declared: 2, undeclared: 1, bothEmpty: 1, expectNone: 2, expectNoneWithExtra: 1, tp: 0, fp: 2, fn: 0, precision: 0, recall: null, f1: null });
    expect(toolGroupRoutingSummary([ok, noisy])).toMatchObject({ declared: 2, tp: 1, fp: 0, fn: 1, precision: 1, recall: 0.5, f1: 0.667, withMissing: 1 });
    // Both sets empty everywhere: correct, counted, and no precision / recall to report.
    expect(routingSummary([ok], 'skills')).toMatchObject({ bothEmpty: 1, exact: 1, precision: null, recall: null, f1: null });
  });

  it('keeps the plain-JS tool family table in sync with services/agentToolLoading.ts', () => {
    expect(CORE_MJS).toEqual([...CORE_TOOL_NAMES]);
    expect(MISC_MJS).toBe(MISC_FAMILY_ID);
    expect(TOOL_FAMILY_TOOLS).toEqual(Object.fromEntries(TOOL_FAMILIES.map(family => [family.id, [...family.tools]])));
  });

  it('merges kernel builtin calls into the bridged tool log without dropping or duplicating', () => {
    const bridged = [{ name: 'iris_web_search', args: { query: 'a' }, result: { ok: true, offline: true } }, { name: 'iris_canvas_summary', args: {}, result: { ok: true } }];
    const steps = [
      { kind: 'tool_call', name: 'iris_tools_load', args: { families: ['research'] }, result: {} },
      { kind: 'message', text: '查一下' },
      { kind: 'tool_call', name: 'iris_web_search', args: { query: 'a' }, result: {} },
      { kind: 'tool_call', name: 'iris_skill_read', args: { id: 'nope' }, result: { isError: true } },
    ];
    const merged = mergeKernelToolCalls(steps, bridged);
    expect(merged.map((call: { name: string }) => call.name)).toEqual(['iris_tools_load', 'iris_web_search', 'iris_skill_read', 'iris_canvas_summary']);
    expect(merged[1]).toBe(bridged[0]);
    expect(merged[2].result).toEqual({ ok: false, kernel: true, error: { code: 'TOOL_ERROR' } });
  });

  it('matches the committed JSON schema (required keys and enums)', () => {
    const t = trace();
    for (const key of schema.required) expect(t, key).toHaveProperty(key);
    expect(schema.properties.source.enum).toContain(t.source);
    for (const step of t.steps) expect(schema.$defs.step.properties.kind.enum).toContain(step.kind);
  });
});

describe('review batches', () => {
  const pool = Array.from({ length: 60 }, (_, index) => ({ id: `t${index}`, clusterKey: `F${index % 6}|${index % 2 ? 'clean' : 'has_none'}` }));
  it('draws ~65% cluster representatives and ~35% random, reproducibly, excluding earlier batches', () => {
    const batch = sampleBatch(pool, { size: 20, seed: 7 });
    expect(batch.traceIds).toHaveLength(20);
    expect(new Set(batch.traceIds).size).toBe(20);
    expect(batch.picks.filter(pick => pick.reason === 'cluster')).toHaveLength(13);
    expect(new Set(batch.picks.filter(pick => pick.reason === 'cluster').map(pick => pool.find(t => t.id === pick.traceId)!.clusterKey)).size).toBe(6); // every cluster represented before any repeats
    expect(sampleBatch(pool, { size: 20, seed: 7 }).traceIds).toEqual(batch.traceIds);
    const next = sampleBatch(pool, { size: 20, seed: 8, exclude: batch.traceIds });
    expect(next.traceIds.some(id => batch.traceIds.includes(id))).toBe(false);
  });
});

describe('LocalJsonlStore', () => {
  let dir = '';
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'iris-review-')); });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('round-trips traces, newest label per reviewer, batches, and exports the flat jsonl rows', async () => {
    const store = new LocalJsonlStore({ dir });
    const t = trace();
    await store.putTraces([t, t]);
    expect(await store.listTraces()).toHaveLength(1);
    expect((await store.getTrace(t.id))?.task.id).toBe('chat-s99-seed');
    await store.saveAnnotation({ schema: 'iris.eval-annotation/1', traceId: t.id, verdict: 'pass', critique: '先这样', spans: [], reviewer: 'r1', timestamp: '2026-12-18T00:00:00Z' });
    await store.saveAnnotation({ schema: 'iris.eval-annotation/1', traceId: t.id, verdict: 'fail', critique: '旁白没去掉', spans: [{ id: 's1', stepId: 'm1', quote: '旁白', note: '还在' }], reviewer: 'r1', timestamp: '2026-12-18T00:01:00Z' });
    const labels = await store.listAnnotations();
    expect(labels).toHaveLength(1);
    expect(labels[0].verdict).toBe('fail');
    expect(annotationExportRow(labels[0])).toEqual({ trace_id: t.id, verdict: 'fail', critique: '旁白没去掉', span_quotes: [{ step_id: 'm1', quote: '旁白', note: '还在', suggested: false }], reviewer: 'r1', timestamp: '2026-12-18T00:01:00Z' });
    await expect(store.saveAnnotation({ traceId: t.id, verdict: 4, critique: '', spans: [], reviewer: 'r1' } as never)).rejects.toThrow(/verdict/);
    await store.saveBatch({ id: 'b1', createdAt: 'x', seed: 1, traceIds: [t.id], picks: [{ traceId: t.id, reason: 'cluster' }] });
    expect(await store.listBatches()).toHaveLength(1);
    expect(await store.readPatterns()).toBeNull();
  });

  it('defaults to local and only switches to Langfuse when explicitly enabled with keys', () => {
    expect(createReviewStore({ env: {}, dir }).info()).toMatchObject({ kind: 'local', langfuse: { configured: false } });
    const keys = { LANGFUSE_HOST: 'http://lf.local', LANGFUSE_PUBLIC_KEY: 'pk-lf-x', LANGFUSE_SECRET_KEY: 'sk-lf-secret-123' };
    const local = createReviewStore({ env: keys, dir }).info();
    expect(local).toMatchObject({ kind: 'local', langfuse: { configured: true, host: 'http://lf.local' } });
    const lf = createReviewStore({ env: { ...keys, IRIS_EVAL_STORE: 'langfuse' }, dir });
    expect(lf.info()).toEqual({ kind: 'langfuse', location: 'http://lf.local', langfuse: { configured: true, host: 'http://lf.local' } });
    expect(JSON.stringify(lf.info())).not.toContain('sk-lf');
  });
});

describe('LangfuseStore (mocked Langfuse HTTP server)', () => {
  let server: Server;
  let host = '';
  let dir = '';
  let failScores = false;
  const requests: Array<{ method: string; url: string; auth: string; headers: IncomingMessage['headers']; body: any }> = [];
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'iris-lf-'));
    server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
      requests.push({ method: req.method!, url: req.url!, auth: String(req.headers.authorization), headers: req.headers, body });
      const reply = (status: number, data: unknown) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(data)); };
      const url = req.url!.split('?')[0];
      if (url === '/api/public/score-configs' && req.method === 'GET') return reply(200, { data: [], meta: {} });
      if (url === '/api/public/score-configs' && req.method === 'POST') return reply(200, { id: 'cfg-1', ...body });
      if (url === '/api/public/annotation-queues' && req.method === 'GET') return reply(200, { data: [], meta: {} });
      if (url === '/api/public/annotation-queues' && req.method === 'POST') return reply(200, { id: 'queue-1', ...body });
      if (url === '/api/public/annotation-queues/queue-1/items' && req.method === 'POST') return reply(200, { id: `item-${body.objectId.slice(0, 6)}`, status: 'PENDING' });
      if (url.startsWith('/api/public/annotation-queues/queue-1/items/') && req.method === 'PATCH') return reply(200, { status: body.status });
      if (url === '/api/public/scores' && req.method === 'POST') return failScores ? reply(500, { message: `boom ${req.headers.authorization}` }) : reply(200, { id: body.id });
      if (url === '/api/public/otel/v1/traces' && req.method === 'POST') return reply(200, {});
      return reply(404, { message: 'not found' });
    });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    const address = server.address() as { port: number };
    host = `http://127.0.0.1:${address.port}`;
  });
  afterAll(async () => {
    await new Promise(done => server.close(done));
    rmSync(dir, { recursive: true, force: true });
  });

  it('ingests traces over OTLP JSON, makes a categorical score config + queue, scores with the critique as comment', async () => {
    const store = new LangfuseStore({ host, publicKey: 'pk-lf-test', secretKey: 'sk-lf-very-secret' }, { local: new LocalJsonlStore({ dir }) });
    const t = trace();
    await store.putTraces([t]);
    const otel = requests.find(r => r.url === '/api/public/otel/v1/traces')!;
    expect(otel.auth).toBe(`Basic ${Buffer.from('pk-lf-test:sk-lf-very-secret').toString('base64')}`);
    const spans = otel.body.resourceSpans[0].scopeSpans[0].spans;
    expect(spans[0].traceId).toBe(langfuseTraceId(t.id));
    expect(spans[0].traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(spans.filter((span: any) => span.parentSpanId).length).toBe(5);
    expect(JSON.stringify(spans)).toContain('langfuse.trace.tags');

    await store.saveBatch({ id: 'b1', createdAt: 'x', seed: 1, traceIds: [t.id], picks: [{ traceId: t.id, reason: 'cluster' }] });
    const config = requests.find(r => r.url === '/api/public/score-configs' && r.method === 'POST')!;
    expect(config.body).toMatchObject({ name: 'iris_review_verdict', dataType: 'CATEGORICAL', categories: VERDICT_CATEGORIES });
    expect(requests.find(r => r.url === '/api/public/annotation-queues' && r.method === 'POST')!.body).toMatchObject({ name: 'iris-eval-review', scoreConfigIds: ['cfg-1'] });
    expect(requests.find(r => r.url === '/api/public/annotation-queues/queue-1/items')!.body).toEqual({ objectId: langfuseTraceId(t.id), objectType: 'TRACE' });

    await store.saveAnnotation({ schema: 'iris.eval-annotation/1', traceId: t.id, verdict: 'fail', critique: '旁白还在', spans: [{ id: 's1', stepId: 'm1', quote: '旁白', note: '没去掉' }], reviewer: 'r1', timestamp: '2026-12-18T00:00:00Z' });
    const scoreReq = requests.find(r => r.url === '/api/public/scores')!;
    expect(scoreReq.body).toMatchObject({ traceId: langfuseTraceId(t.id), name: 'iris_review_verdict', value: 'fail', dataType: 'CATEGORICAL', configId: 'cfg-1', queueId: 'queue-1' });
    expect(scoreReq.body.comment).toContain('旁白还在');
    expect(scoreReq.body.comment).toContain('「旁白」 没去掉');
    expect(requests.some(r => r.method === 'PATCH' && r.body?.status === 'COMPLETED')).toBe(true);
    expect(store.lastSync.ok).toBe(true);
  });

  it('keeps the label locally when Langfuse fails and never leaks the secret in the error', async () => {
    failScores = true;
    const local = new LocalJsonlStore({ dir });
    const store = new LangfuseStore({ host, publicKey: 'pk-lf-test', secretKey: 'sk-lf-very-secret' }, { local });
    const t = trace({ runId: 'run2' });
    let message = '';
    try {
      await store.saveAnnotation({ schema: 'iris.eval-annotation/1', traceId: t.id, verdict: 'pass', critique: 'ok', spans: [], reviewer: 'r2', timestamp: '2026-12-18T00:00:00Z' });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/500/);
    expect(message).not.toContain('sk-lf-very-secret');
    expect(message).not.toContain(Buffer.from('pk-lf-test:sk-lf-very-secret').toString('base64'));
    expect(String(store.lastSync.error)).not.toContain('sk-lf-very-secret');
    expect((await local.listAnnotations()).some(row => row.traceId === t.id && row.reviewer === 'r2')).toBe(true);
    failScores = false;
  });

  it('reports an unreachable Langfuse without crashing and without the key', async () => {
    const store = new LangfuseStore({ host: 'http://127.0.0.1:9', publicKey: 'pk', secretKey: 'sk-lf-nope' }, { local: new LocalJsonlStore({ dir }) });
    await expect(store.putTraces([trace({ runId: 'run3' })])).rejects.toThrow(/unreachable/);
    expect(JSON.stringify(toOtlpRequest([trace()]))).not.toContain('sk-lf');
  });
});
