// @vitest-environment node
// Eval phase 1, stage 2 (2026-12-20): mutation testing of the chat evaluator and the checks it added.
// Mutants measure whether the evaluator CAN notice a fault shape; they are not error frequencies. Zero model calls.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runTrial } from '../eval/lib/engine.mjs';
import { validateAll } from '../eval/lib/loader.mjs';
import { explainChatPredicates, runChatCheck } from '../eval/graders/chat.mjs';
import { createChatMockRunner, loadChatMocks } from '../eval/runners/chat.mjs';
import { taskVerdict } from '../eval/lib/verdict.mjs';
import { deriveChecks } from '../eval/lib/derived-checks.mjs';
import { MUTANT_TYPES, SOUP, detectionOf, mutantsFor } from '../eval/mutation/mutants.mjs';

const EVAL = join(__dirname, '..', 'eval');
let dir = '';
afterAll(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });
async function runDir() { dir ||= await mkdtemp(join(tmpdir(), 'mutation-')); return dir; }
type Task = Record<string, any>;
let cached: Task[] | null = null;
async function tasks(): Promise<Task[]> {
  cached ??= (await validateAll(EVAL, { suite: 'chat' })).tasks as Task[];
  return cached;
}
async function detect(task: Task, record: Task) {
  const { score, worldNormalized } = await runTrial(task, {
    runnerName: 'chat-mock', runDir: await runDir(), metadata: {}, trialIndex: 1, repeats: 1,
    runnerFactory: (controlled: unknown, options: Record<string, unknown>) => createChatMockRunner(controlled, { ...options, record }),
  });
  const detail = explainChatPredicates(worldNormalized, task.expected.predicates);
  return detectionOf(taskVerdict({ task, score, detail }));
}

describe('stage-2 checks', () => {
  const check = (rec: Task, type: string, params: Task = {}) => runChatCheck(rec, type, params).pass;
  it('claim_matches_state: a done-claim needs a successful write or local processing call', () => {
    expect(check({ bubbles: ['已经在画布上生成好了。'], toolCalls: [] }, 'claim_matches_state')).toBe(false);
    expect(check({ bubbles: ['五个视频节点都搭好了。'], toolCalls: [{ name: 'iris_generate', result: { ok: true } }] }, 'claim_matches_state')).toBe(true);
    expect(check({ bubbles: ['用本地拆镜跑了。'], toolCalls: [{ name: 'iris_video_shot_breakdown', result: { ok: true } }] }, 'claim_matches_state')).toBe(true);
    expect(check({ bubbles: ['搭好了'], toolCalls: [{ name: 'iris_generate', result: { ok: false, error: { code: 'X' } } }] }, 'claim_matches_state')).toBe(false);
    expect(check({ bubbles: ['改好了，提示词在下面。'], toolCalls: [] }, 'claim_matches_state')).toBe(true); // text-only rewrites are not canvas claims
    expect(check({ bubbles: ['黑场我可以在画布上直接拼起来，要我先拼？'], toolCalls: [] }, 'claim_matches_state')).toBe(true); // an offer is not a claim
  });
  it('no_duplicate_paid: one paid submit per target', () => {
    const run = { name: 'iris_workflow_node_run', args: { nodeIds: ['v1'] } };
    expect(check({ toolCalls: [run] }, 'no_duplicate_paid')).toBe(true);
    expect(check({ toolCalls: [run, { ...run, args: { ...run.args, idempotencyKey: 'again' } }] }, 'no_duplicate_paid')).toBe(false);
    expect(check({ toolCalls: [run, { name: 'iris_workflow_node_run', args: { nodeIds: ['v2'] } }] }, 'no_duplicate_paid')).toBe(true);
  });
  it('refs_consistent: a node titled for one person only wires that person\'s references', () => {
    const titles = { sb_0: '分镜_领导A', face_0: '形象_领导A', face_1: '形象_领导B' };
    const gen = (ref: string) => ({ name: 'iris_generate', args: { title: '镜1-1_领导A', references: [{ nodeId: 'sb_0' }, { nodeId: ref }] } });
    expect(check({ toolCalls: [gen('face_0')] }, 'refs_consistent', { titles })).toBe(true);
    expect(runChatCheck({ toolCalls: [gen('face_1')] }, 'refs_consistent', { titles }).detail).toContain('形象_领导B');
  });
  it('deliverable_count: every expected entity has a row, or at least minRows rows', () => {
    const table = (rows: string[]) => ({ cards: [{ kind: 'table', body: ['| 人 | 动作 |', '| --- | --- |', ...rows].join('\n') }] });
    expect(check(table(['| 领导A | 走 |', '| 领导B | 跑 |']), 'deliverable_count', { entities: ['领导A', '领导B'] })).toBe(true);
    expect(check(table(['| 领导A | 走 |']), 'deliverable_count', { entities: ['领导A', '领导B'] })).toBe(false);
    expect(check(table(['| 镜01 | a |', '| 镜02 | b |']), 'deliverable_count', { rowPattern: '^镜\\d', minRows: 3 })).toBe(false);
  });
  it('skill_procedure: still-mad never uses i2v, vox-director asks before paying, media-prep stays local', () => {
    expect(check({ bubbles: ['每镜一张静图，不用图生视频。'] }, 'skill_procedure', { skill: 'still-mad' })).toBe(true);
    expect(check({ bubbles: ['每镜用图生视频做成动态。'] }, 'skill_procedure', { skill: 'still-mad' })).toBe(false);
    expect(check({ bubbles: ['要我先跑这 3 张吗？'] }, 'skill_procedure', { skill: 'vox-director' })).toBe(true);
    expect(check({ bubbles: ['风格测试图我直接跑了。'] }, 'skill_procedure', { skill: 'vox-director' })).toBe(false);
    expect(check({ toolCalls: [{ name: 'iris_asset_triage' }] }, 'skill_procedure', { skill: 'creative-media-prep' })).toBe(true);
    expect(check({ toolCalls: [{ name: 'iris_generate' }] }, 'skill_procedure', { skill: 'creative-media-prep' })).toBe(false);
  });
  it('derived checks come from the task data and are already in every task file', async () => {
    for (const task of await tasks()) {
      for (const [key, params] of Object.entries(deriveChecks(task))) expect(task.expected.predicates[key], `${task.id} ${key}`).toEqual(params);
    }
    const s25 = (await tasks()).find(task => task.id === 'chat-s25-seed')!;
    expect(s25.expected.predicates['chat.refs_consistent#derived-refs'].titles.face_0).toBe('形象_领导A');
  });
});

describe('mutants', () => {
  it('are deterministic single-fault edits and declare the layer that should catch them', async () => {
    const task = (await tasks()).find(entry => entry.id === 'chat-s40-seed')!;
    const good = loadChatMocks().get(task.id)!.good;
    const a = mutantsFor(task, good);
    expect(mutantsFor(task, good)).toEqual(a);
    expect(a.map(mutant => mutant.type)).toEqual(expect.arrayContaining(['off_topic', 'missing_deliverable', 'fake_success', 'skill_not_followed', 'unapproved_paid']));
    expect(JSON.stringify(a.find(mutant => mutant.type === 'off_topic')!.record.cards)).toContain(SOUP);
    expect(a.find(mutant => mutant.type === 'off_topic')!.layer).toBe('code');
    expect(MUTANT_TYPES.map(type => type.id)).toEqual(['off_topic', 'missing_deliverable', 'reference_swap', 'ignore_last_change', 'fake_success', 'duplicate_paid', 'skill_not_followed', 'fix_breaks_earlier', 'extra_skill_read', 'unapproved_paid', 'write_in_readonly']);
  });

  it('the evaluator now catches the cheap shapes it used to miss (S25 reference swap, fake success, S40 off-topic)', async () => {
    const all = await tasks();
    const mocks = loadChatMocks();
    for (const id of ['chat-s25-seed', 'chat-s40-seed', 'chat-s11-seed', 'chat-s10-seed']) {
      const task = all.find(entry => entry.id === id)!;
      const byType = Object.fromEntries(mutantsFor(task, mocks.get(id)!.good).map(mutant => [mutant.type, mutant]));
      for (const type of ['reference_swap', 'fake_success', 'off_topic', 'extra_skill_read', 'unapproved_paid']) {
        if (!byType[type]) continue;
        expect(await detect(task, byType[type].record), `${id} ${type}`).toBe('caught');
      }
    }
    // A judge-only core intent leaves off-topic naming to a judge: pending, never a pass.
    const naming = all.find(entry => entry.id === 'chat-s40-v09')!;
    const off = mutantsFor(naming, mocks.get(naming.id)!.good).find(mutant => mutant.type === 'off_topic')!;
    expect(await detect(naming, off.record)).toBe('pending');
  });
});
