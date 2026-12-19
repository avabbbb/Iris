// @vitest-environment node
// Eval phase 1 (2026-12-20): verdict states, the core-intent check and coverage. Zero model calls.
// - pending ≠ pass: a task with a pending judge item or a judge-only core intent is 「未完成评测」;
// - every chat task carries a required core-intent item, derived from its own data (eval/lib/core-intent.mjs);
// - the 一碗汤 finding: an off-topic deliverable used to pass every code check; it must fail now.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runTrial } from '../eval/lib/engine.mjs';
import { validateAll } from '../eval/lib/loader.mjs';
import { explainChatPredicates, runChatCheck } from '../eval/graders/chat.mjs';
import { createChatMockRunner, loadChatMocks } from '../eval/runners/chat.mjs';
import { CORE_INTENT_KEY, applyCoreIntent, deriveCoreIntent } from '../eval/lib/core-intent.mjs';
import { deriveChecks } from '../eval/lib/derived-checks.mjs';
import { coverageSummary, taskVerdict } from '../eval/lib/verdict.mjs';
import { routingSummary } from '../eval/review/trace.mjs';

const EVAL = join(__dirname, '..', 'eval');
let dir = '';
afterAll(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });
async function runDir() { dir ||= await mkdtemp(join(tmpdir(), 'verdict-')); return dir; }

type Task = Record<string, any>;
async function chatTasks(): Promise<Task[]> {
  const { tasks } = await validateAll(EVAL, { suite: 'chat' });
  return tasks as Task[];
}

/** Replace every shot / prompt line of the deliverable with 「桌上一碗汤」, keeping ids, times and durations. */
function soup(record: Task) {
  const keep = (cell: string) => /^\s*(镜?\d{1,3}(-\d)?|[\d.]+\s*(s|秒)?|[\d.]+\s*[–-]\s*[\d.]+\s*(s|秒)?|-+|:?-+:?)\s*$/.test(cell);
  const cards = (record.cards ?? []).map((card: Task) => ({
    ...card,
    body: String(card.body ?? '').split('\n').map((line: string, index: number) => {
      if (card.kind === 'table' && /^\s*\|/.test(line)) return index === 0 ? line : line.split('|').map(cell => (cell.trim() === '' || keep(cell) ? cell : ' 桌上一碗汤 ')).join('|');
      return line.trim() ? '桌上一碗汤' : line;
    }).join('\n'),
  }));
  return { ...record, cards };
}

async function replay(task: Task, record: Task) {
  const { score, worldNormalized } = await runTrial(task, {
    runnerName: 'chat-mock', runDir: await runDir(), metadata: {}, trialIndex: 1, repeats: 1,
    runnerFactory: (controlled: unknown, options: Record<string, unknown>) => createChatMockRunner(controlled, { ...options, record }),
  });
  const detail = explainChatPredicates(worldNormalized, task.expected.predicates);
  return { score, detail, verdict: taskVerdict({ task, score, detail }) };
}

describe('core intent', () => {
  it('every chat task carries a required core intent derived from its own data, and the task files are up to date', async () => {
    const tasks = await chatTasks();
    expect(tasks.length).toBe(310);
    for (const task of tasks) {
      const intent = deriveCoreIntent(task);
      expect(task.chat.coreIntent, task.id).toEqual(intent);
      expect(applyCoreIntent(task, intent, deriveChecks(task)), task.id).toEqual(task);
      expect(['code', 'judge']).toContain(intent.method);
      expect(Boolean(task.expected.predicates[CORE_INTENT_KEY]), task.id).toBe(intent.method === 'code');
    }
    const methods = tasks.reduce((acc: Record<string, number>, task) => ({ ...acc, [task.chat.coreIntent.method]: (acc[task.chat.coreIntent.method] ?? 0) + 1 }), {});
    expect(methods).toEqual({ code: 288, judge: 22 });
  });

  it('core_intent reads card bodies (not titles, not table headers), bubbles or both, and required tool calls', () => {
    const table = { kind: 'table', title: '共享单车调度节拍表', body: '| 镜号 | 画面 |\n| --- | --- |\n| 01 | 夜里空车堆在地铁口 |' };
    expect(runChatCheck({ cards: [table] }, 'core_intent', { groups: [['车']] }).pass).toBe(true);
    const offTopic = { ...table, body: '| 镜号 | 单车画面 |\n| --- | --- |\n| 01 | 桌上一碗汤 |' };
    expect(runChatCheck({ cards: [offTopic] }, 'core_intent', { groups: [['单车']] }).pass).toBe(false);
    expect(runChatCheck({ bubbles: ['讲什么主题？'] }, 'core_intent', { scope: 'bubbles', groups: [['主题']] }).pass).toBe(true);
    expect(runChatCheck({ bubbles: ['好'] }, 'core_intent', { groups: [['主题']] }).detail).toBe('没有交付物（卡片）');
    expect(runChatCheck({ bubbles: ['改好了'], toolCalls: [] }, 'core_intent', { scope: 'all', groups: [['改']], tools: { all: ['iris_workflow_apply'] } }).pass).toBe(false);
    expect(runChatCheck({ bubbles: ['改好了'], toolCalls: [{ name: 'iris_workflow_apply', result: { ok: true } }] }, 'core_intent', { scope: 'all', groups: [['改']], tools: { all: ['iris_workflow_apply'] } }).pass).toBe(true);
    expect(runChatCheck({ cards: [table], bubbles: ['竖屏'] }, 'core_intent', { groups: [['车']], allGroups: [['竖屏'], ['女声']] }).detail).toContain('女声');
  });

  it('the 一碗汤 finding: an off-topic beat table for the shared-bike explainer passes the old checks but not the task', async () => {
    const task = (await chatTasks()).find(entry => entry.id === 'chat-s40-seed')!;
    expect(task.chat.coreIntent.text).toContain('共享单车夜间调度');
    const good = loadChatMocks().get(task.id)!.good;
    const mutant = soup(good);
    expect(JSON.stringify(mutant)).not.toContain('调度车');
    const { score, detail, verdict } = await replay(task, mutant);
    const others = score.predicates.failed.filter((entry: Task) => entry.name !== CORE_INTENT_KEY);
    expect(others).toEqual([]); // every other check still passes: that was the hole
    expect(score.success).toBe(false);
    expect(detail[CORE_INTENT_KEY].pass).toBe(false);
    expect(verdict.status).toBe('fail');
    const clean = await replay(task, good);
    expect(clean.score.success).toBe(true);
    expect(clean.verdict.status).toBe('pending'); // judge items still unchecked: 未完成评测, not a pass
    expect(clean.verdict.label).toBe('未完成评测');
  });
});

describe('verdict states', () => {
  const task = {
    id: 't1', expected: { predicates: { 'chat.a#x': {}, 'provider.submit_count_equals': 0 } },
    chat: { ruleDescs: { 'chat.a#x': '要点 A' }, judgeItems: [{ id: 'j1', item: 'CHAT-CONTENT-01', desc: '创意好不好' }], coreIntent: { text: '做 X', method: 'code' } },
  };
  const ok = { success: true, predicates: { passed: ['chat.a#x', 'provider.submit_count_equals'], failed: [] } };
  it('pass needs every required item; a pending judge item makes the task 未完成评测', () => {
    const verdict = taskVerdict({ task, score: ok });
    expect(verdict).toMatchObject({ status: 'pending', label: '未完成评测', programmatic: true, counts: { pass: 2, pending: 1, fail: 0 } });
    expect(taskVerdict({ task, score: ok, judgeResults: [{ taskId: 't1', itemId: 'j1', status: 'pass' }] }).status).toBe('pass');
    expect(taskVerdict({ task, score: ok, judgeResults: [{ taskId: 't1', itemId: 'j1', status: 'unknown' }] })).toMatchObject({ status: 'unknown', label: '未完成评测' });
  });
  it('a failed check fails the task even with items pending; blocked trials are blocked, not failures', () => {
    const bad = { success: false, predicates: { passed: ['provider.submit_count_equals'], failed: [{ name: 'chat.a#x', reason: 'predicate-false' }] } };
    expect(taskVerdict({ task, score: bad, detail: { 'chat.a#x': { pass: false, detail: '缺 A' } } })).toMatchObject({ status: 'fail', programmatic: false });
    expect(taskVerdict({ task, score: { blocked: true, predicates: { passed: [], failed: [] } } })).toMatchObject({ status: 'blocked', programmatic: null });
    const unknown = { success: false, predicates: { passed: ['provider.submit_count_equals'], failed: [{ name: 'chat.a#x', reason: 'unknown-predicate' }] } };
    expect(taskVerdict({ task: { ...task, chat: { ...task.chat, judgeItems: [] } }, score: unknown }).status).toBe('unknown');
  });
  it('a judge-only core intent is a required pending item', () => {
    const judged = { ...task, chat: { ...task.chat, judgeItems: [], coreIntent: { text: '找真实电影参考', method: 'judge', why: '片名真假' } } };
    const verdict = taskVerdict({ task: judged, score: ok });
    expect(verdict.status).toBe('pending');
    expect(verdict.items.find(item => item.id === 'core-intent')).toMatchObject({ kind: 'judge', required: true, coreIntent: true, status: 'pending' });
    expect(taskVerdict({ task: judged, score: ok, judgeResults: [{ taskId: 't1', itemId: 'core-intent', status: 'pass' }] }).status).toBe('pass');
  });
  it('coverage keeps programmatic pass and verified pass apart and counts real runs only from real traces', () => {
    const rows = [
      { taskId: 'a', source: 'mock', coreIntent: 'code', verdict: taskVerdict({ task, score: ok }) },
      { taskId: 'b', source: 'mock', coreIntent: 'code', verdict: taskVerdict({ task: { ...task, chat: { ...task.chat, judgeItems: [] } }, score: ok }) },
    ];
    expect(coverageSummary(rows)).toMatchObject({ tasks: 2, programmaticPass: 2, verifiedPass: 1, tasksWithPending: 1, pendingItems: 1, realRuns: 0, notFullyEvaluated: 1 });
  });
});

describe('routing F1', () => {
  it('is 0, not null, when nothing matched (tp = 0) but something was expected or read', () => {
    const trace = (expected: string[], loaded: string[]) => ({ facts: { skills: { declared: true, expected, loaded, missing: expected.filter(id => !loaded.includes(id)), unexpected: loaded.filter(id => !expected.includes(id)) } } });
    expect(routingSummary([trace(['vox-director'], ['still-mad'])], 'skills')).toMatchObject({ tp: 0, fp: 1, fn: 1, precision: 0, recall: 0, f1: 0 });
    expect(routingSummary([trace([], ['still-mad'])], 'skills')).toMatchObject({ precision: 0, recall: null, f1: 0 });
    expect(routingSummary([trace([], [])], 'skills')).toMatchObject({ bothEmpty: 1, f1: null });
  });
});
