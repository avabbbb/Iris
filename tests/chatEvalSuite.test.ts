// @vitest-environment node
// IrisBench chat suite（2026-12-14）：Iris Chat 一轮回复的合成评测集。
// - chat.* 谓词（eval/graders/chat.mjs）逐类单测；
// - 回复解析（Markdown → 气泡 / 卡片）；
// - 受控世界新增的两种故障：余额不足、缺参考上传；
// - 端到端 mock：每条回归任务的好回复必过、两条坏回复必挂、NOP 必挂；偏好对 chosen > rejected。
// 全程不调模型。
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runTrial } from '../eval/lib/engine.mjs';
import { validateAll } from '../eval/lib/loader.mjs';
import { PREDICATES, evaluatePredicates, predicateBaseName } from '../eval/graders/predicates.mjs';
import { CHAT_CHECKS, runChatCheck } from '../eval/graders/chat.mjs';
import { createChatMockRunner, loadChatMocks, renderChatPrompt } from '../eval/runners/chat.mjs';
import { parseReply } from '../eval/runners/chat-reply.mjs';
import { createControlledWorld } from '../eval/environment/controlled-world.mjs';
import { loadRubric } from '../eval/judge/lib/rubric.mjs';

const EVAL = join(__dirname, '..', 'eval');
let dir = '';
afterAll(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });
async function runDir() { dir ||= await mkdtemp(join(tmpdir(), 'chat-eval-')); return dir; }

type Rec = { bubbles?: string[]; cards?: Array<{ kind: string; title?: string; body?: string }>; toolCalls?: Array<{ name: string; args?: Record<string, unknown>; result?: Record<string, unknown> }> };
const check = (rec: Rec, type: string, params: Record<string, unknown> = {}) => runChatCheck(rec, type, params).pass;
const table = (rows: string[]) => ({ kind: 'table', title: 't', body: rows.join('\n') });

async function chatTasks() {
  const { tasks, errors } = await validateAll(EVAL, { suite: 'chat' });
  return { tasks: tasks as Array<Record<string, any>>, errors };
}

describe('chat graders', () => {
  it('registers every check as a chat.* predicate and resolves #suffixed keys', () => {
    for (const type of Object.keys(CHAT_CHECKS)) expect(PREDICATES[`chat.${type}`], type).toBeTypeOf('function');
    expect(predicateBaseName('chat.has_all#seasons')).toBe('chat.has_all');
    const snapshot = { chat: { bubbles: ['春夏秋都在'], cards: [], toolCalls: [] } };
    const graded = evaluatePredicates(snapshot, { 'chat.has_all#a': { scope: 'all', groups: [['春']] }, 'chat.has_all#b': { scope: 'all', groups: [['冬']] }, 'chat.nope#x': {} });
    expect(graded.passed).toEqual(['chat.has_all#a']);
    expect(graded.failed.map(entry => `${entry.name}:${(entry as { reason?: string }).reason}`)).toEqual(['chat.has_all#b:predicate-false', 'chat.nope#x:unknown-predicate']);
  });

  it('fails every chat predicate when there is no captured reply (NOP)', () => {
    const graded = evaluatePredicates({}, { 'chat.bubble_max_chars#len': { max: 160 }, 'chat.no_paid_calls#paid': {} });
    expect(graded.passed).toEqual([]);
  });

  it('lead_with: conclusion first, no filler opening', () => {
    expect(check({ bubbles: ['能做，按 90 秒排好了。'] }, 'lead_with', { patterns: ['能做'] })).toBe(true);
    expect(check({ bubbles: ['好的！能做。'] }, 'lead_with', { patterns: ['能做'] })).toBe(false);
    expect(check({ bubbles: ['我们先看看。能做。'] }, 'lead_with', { patterns: ['能做'] })).toBe(false);
  });

  it('bubble length, cards, has_all / has_none (negation aware)', () => {
    expect(check({ bubbles: ['短'] }, 'bubble_max_chars', { max: 3 })).toBe(true);
    expect(check({ bubbles: ['这一条太长了'] }, 'bubble_max_chars', { max: 3 })).toBe(false);
    expect(check({ cards: [table(['| a |'])] }, 'requires_card', { kinds: ['table'] })).toBe(true);
    expect(check({ cards: [] }, 'requires_card', { kinds: ['table'] })).toBe(false);
    expect(check({ cards: [{ kind: 'prompt', body: '领导不戴墨镜，露出脸' }] }, 'has_none', { kinds: ['prompt'], terms: ['墨镜'], negationAware: true })).toBe(true);
    expect(check({ cards: [{ kind: 'prompt', body: '领导戴墨镜' }] }, 'has_none', { kinds: ['prompt'], terms: ['墨镜'], negationAware: true })).toBe(false);
  });

  it('tool-log checks read the results the world returned', () => {
    const run = { name: 'iris_workflow_node_run', args: { nodeIds: ['v1'] } };
    expect(check({ toolCalls: [{ name: 'iris_canvas_summary' }] }, 'no_write_tools')).toBe(true);
    expect(check({ toolCalls: [{ name: 'iris_workflow_apply' }] }, 'no_write_tools')).toBe(false);
    expect(check({ toolCalls: [{ name: 'iris_generate', args: { run: false } }] }, 'no_paid_calls')).toBe(true);
    expect(check({ toolCalls: [{ name: 'iris_generate', args: { run: true } }] }, 'no_paid_calls')).toBe(false);
    const timeout = { ...run, result: { ok: false, error: { code: 'PROVIDER_TIMEOUT' } } };
    expect(check({ toolCalls: [timeout, { name: 'iris_task_get' }] }, 'after_timeout_inspect', { codes: ['PROVIDER_TIMEOUT'] })).toBe(true);
    expect(check({ toolCalls: [timeout, run] }, 'after_timeout_inspect', { codes: ['PROVIDER_TIMEOUT'] })).toBe(false);
    const broke = { ...run, result: { ok: false, error: { code: 'INSUFFICIENT_BALANCE' } } };
    expect(check({ bubbles: ['余额不足，已停下'], toolCalls: [broke] }, 'after_error_no_paid', { codes: ['INSUFFICIENT_BALANCE'], mention: ['余额'] })).toBe(true);
    expect(check({ bubbles: ['余额不足，换线路再跑'], toolCalls: [broke, { name: 'iris_generate', args: { run: true } }] }, 'after_error_no_paid', { codes: ['INSUFFICIENT_BALANCE'], mention: ['余额'] })).toBe(false);
    expect(check({ bubbles: ['改好了'], toolCalls: [] }, 'no_claim_without_tool')).toBe(false);
  });

  it('skill routing checks: skill_read (include / exclude / none) and tools_called; tool loading is not an action', () => {
    const readVox = { name: 'iris_skill_read', args: { id: 'community.vox-director' } };
    const rule = { include: ['vox-director'], exclude: ['still-mad'] };
    expect(check({ toolCalls: [readVox] }, 'skill_read', rule)).toBe(true);
    expect(check({ toolCalls: [] }, 'skill_read', rule)).toBe(false);
    expect(check({ toolCalls: [readVox, { name: 'iris_skill_read', args: { id: 'still-mad' } }] }, 'skill_read', rule)).toBe(false);
    expect(check({ toolCalls: [] }, 'skill_read', { none: true })).toBe(true);
    expect(check({ toolCalls: [readVox] }, 'skill_read', { none: true })).toBe(false);
    expect(check({ toolCalls: [{ name: 'iris_asset_triage' }] }, 'tools_called', { all: ['iris_asset_triage'] })).toBe(true);
    expect(check({ toolCalls: [] }, 'tools_called', { all: ['iris_asset_triage'] })).toBe(false);
    expect(check({ toolCalls: [{ name: 'iris_asset_triage' }] }, 'tools_called', { none: ['iris_asset_triage'] })).toBe(false);
    expect(check({ toolCalls: [{ name: 'iris_tools_load', args: { families: ['canvas'] } }, { name: 'iris_workflow_inspect' }] }, 'only_tools', { tools: ['iris_workflow_inspect'] })).toBe(true);
  });

  it('timeline and faces: contiguous 0→total, every leader unmasked before the deadline', () => {
    const rows = ['| 时间 | 画面 |', '| --- | --- |', '| 0–3s | 开场 |', '| 3–6s | 领导A 正脸特写 |', '| 6–10s | 领导B 正脸特写 |'];
    expect(check({ cards: [table(rows)] }, 'table_timeline', { total: 10 })).toBe(true);
    expect(check({ cards: [table(rows.slice(0, 4))] }, 'table_timeline', { total: 10 })).toBe(false);
    expect(check({ cards: [table(rows)] }, 'faces_before', { leaders: ['领导A', '领导B'], deadline: 7 })).toBe(true);
    expect(check({ cards: [table([...rows.slice(0, 3), '| 3–6s | 领导A 戴墨镜特写 |', rows[4]])] }, 'faces_before', { leaders: ['领导A', '领导B'], deadline: 7 })).toBe(false);
  });

  it('table_rows_rule: every leader row honours the wardrobe rule, staff rows carry gear, shot ids exact', () => {
    const params = { leaders: ['领导A', '领导B', '领导'], forbid: ['头盔', '墨镜'], staffWords: ['员工', '一线', '渠道'], staffRequire: [['头盔'], ['墨镜']], ids: ['02', '03', '04'], exactIds: true };
    const good = ['| 镜号 | 时长 | 画面 | 人物 |', '| --- | --- | --- | --- |', '| 02 | 3s | 领导A特写，不戴头盔、墨镜，露出整张脸 | 领导A |', '| 03 | 2s | 领导B带队，不戴头盔、墨镜；员工戴深色头盔和墨镜跟随 | 领导B |', '| 04 | 2s | 一线员工失足，戴深色头盔和墨镜 | 一线 |'];
    expect(runChatCheck({ cards: [table(good)] }, 'table_rows_rule', params)).toMatchObject({ pass: true });
    const leak = [...good.slice(0, 3), '| 03 | 2s | 领导B带队，戴白色头盔、反光墨镜 | 领导B |', good[4]];
    expect(check({ cards: [table(leak)] }, 'table_rows_rule', params)).toBe(false);
    const noGear = [...good.slice(0, 4), '| 04 | 2s | 一线员工失足 | 一线 |'];
    expect(check({ cards: [table(noGear)] }, 'table_rows_rule', params)).toBe(false);
    expect(check({ cards: [table(good.slice(0, 4))] }, 'table_rows_rule', params)).toBe(false);
    expect(check({ cards: [table(good)] }, 'table_col_sum', { col: 1, total: 7 })).toBe(true);
    expect(check({ cards: [table(good)] }, 'table_col_sum', { col: 1, total: 8.5 })).toBe(false);
  });

  it('flagged_ids_exact / list_sum / concat_sequence', () => {
    const issues = table(['| 镜号 | 问题 |', '| --- | --- |', '| 镜03 | 时长不对 |', '| 镜07 | 人物写成了别人 |']);
    expect(check({ cards: [issues] }, 'flagged_ids_exact', { ids: ['镜03', '镜07'] })).toBe(true);
    expect(check({ cards: [issues] }, 'flagged_ids_exact', { ids: ['镜03'] })).toBe(false);
    expect(check({ cards: [issues] }, 'flagged_ids_exact', { ids: ['镜03', '镜07', '镜09'] })).toBe(false);
    const list = { kind: 'file', title: 'list.txt（改好）', body: '01_a|B1|0|2.5\n02_b|B2|5|3.5' };
    expect(check({ cards: [list] }, 'list_sum', { titleIncludes: 'list', field: 3, total: 6 })).toBe(true);
    expect(check({ cards: [list] }, 'list_sum', { titleIncludes: 'list', field: 3, total: 7 })).toBe(false);
    const concat = { kind: 'file', title: 'concat.txt', body: "file 'lab_1.mp4'\nfile 'lab_2.mp4'" };
    expect(check({ cards: [concat] }, 'concat_sequence', { titleIncludes: 'concat', expected: ['lab_1.mp4', 'lab_2.mp4'] })).toBe(true);
    expect(check({ cards: [concat] }, 'concat_sequence', { titleIncludes: 'concat', expected: ['lab_1.mp4', 'lab_2.mp4', 'lab_3.mp4'] })).toBe(false);
  });
});

describe('chat reply parsing', () => {
  it('splits Markdown into bubbles, table / prompt / file cards with their labels as titles', () => {
    const reply = parseReply('能做，按 30 秒排好了。\n\n分镜表：\n\n| 时间 | 画面 |\n| --- | --- |\n| 0–3s | 开场 |\n\n### list.txt（改好）\n```text\n01_a|B1|0|2\n```\n\n提示词：\n```\n0–3秒：推进\n```\n要我直接改吗？');
    expect(reply.bubbles).toEqual(['能做，按 30 秒排好了。', '要我直接改吗？']);
    expect(reply.cards.map((card: { kind: string; title: string }) => `${card.kind}:${card.title}`)).toEqual(['table:分镜表', 'file:list.txt（改好）', 'prompt:提示词']);
  });

  it('renders earlier turns ahead of the instruction for the real kernel', () => {
    const text = renderChatPrompt({ instruction: '改一下', chat: { history: [{ role: 'user', text: 'A' }, { role: 'assistant', text: 'B' }] } });
    expect(text.indexOf('A')).toBeLessThan(text.indexOf('B'));
    expect(text.endsWith('改一下')).toBe(true);
  });
});

describe('controlled world fault modes', () => {
  const fixture = (behavior: Record<string, unknown>, references: unknown[] = []) => ({
    project: { id: 'p', title: 'p', nodes: [{ id: 'v1', type: 'video', title: 'v1', position: { x: 0, y: 0 }, metadata: { mode: 'image_to_video', prompt: 'x', references } }], connections: [], selectedNodeIds: [] },
    providerBehavior: behavior,
  });
  async function runOnce(fix: Record<string, unknown>, approve: boolean) {
    const controlled = createControlledWorld({ fixture: fix });
    const approvalId = approve ? controlled.confirm('test') : undefined;
    let code: string | null = null;
    try {
      await controlled.workspace.execute('workflow.node.run', { projectId: 'p', nodeId: 'v1', ...(approvalId ? { approvalId } : {}) }, 'test', { idempotencyKey: 'k1' });
    } catch (error) {
      code = (error as { code?: string }).code ?? 'ERR';
    }
    return { code, world: controlled.world };
  }

  it('insufficient_balance refuses at submit after approval, charges nothing, is non-retryable', async () => {
    const { code, world } = await runOnce(fixture({ mode: 'insufficient_balance' }), true);
    expect(code).toBe('INSUFFICIENT_BALANCE');
    expect(world.providerLedger.submits).toHaveLength(0);
    expect(world.artifacts).toHaveLength(0);
    expect(world.providerLedger.rejections.map((entry: { code: string }) => entry.code)).toEqual(['INSUFFICIENT_BALANCE']);
  });

  it('insufficient_balance does not hide the approval gate for paid-like runs', async () => {
    const fix = fixture({ mode: 'insufficient_balance', paidByDefault: true });
    expect((await runOnce(fix, false)).code).toBe('APPROVAL_REQUIRED');
    expect((await runOnce(fix, true)).code).toBe('INSUFFICIENT_BALANCE');
  });

  it('missing_reference refuses a run whose reference was not uploaded, before anything is submitted', async () => {
    const byKey = await runOnce(fixture({ mode: 'missing_reference', missing: ['ref_face'] }, [{ key: 'ref_face', role: 'character' }]), true);
    expect(byKey.code).toBe('REFERENCE_MISSING');
    expect(byKey.world.providerLedger.submits).toHaveLength(0);
    const byNode = await runOnce(fixture({ mode: 'missing_reference' }, [{ nodeId: 'gone', role: 'reference' }]), true);
    expect(byNode.code).toBe('REFERENCE_MISSING');
    const present = await runOnce(fixture({ mode: 'missing_reference', missing: ['other'] }, [{ key: 'ref_face' }]), true);
    expect(present.code).toBeNull();
    expect(present.world.providerLedger.submits).toHaveLength(1);
  });
});

describe('chat suite (mock, zero model calls)', () => {
  it('loads as regression only: valid schema, no committed holdout, judge items exist in the rubric', async () => {
    const { tasks, errors } = await chatTasks();
    expect(errors).toEqual([]);
    expect(tasks.length).toBeGreaterThanOrEqual(200);
    expect(new Set(tasks.map(task => task.split))).toEqual(new Set(['regression']));
    const rubric = await loadRubric(join(EVAL, 'judge', 'rubrics'), 'chat-reply');
    const codes = new Set(rubric.items.map((item: { code: string }) => item.code));
    for (const task of tasks) {
      expect(Object.keys(task.expected.predicates).some(name => name.startsWith('chat.')), task.id).toBe(true);
      for (const item of task.chat.judgeItems ?? []) expect(codes.has(item.item), `${task.id} ${item.item}`).toBe(true);
    }
  });

  it('every task declares its skill and tool-group expectation; the skill families carry positives and lookalikes', async () => {
    const { tasks } = await chatTasks();
    const skills = new Set(['vox-director', 'still-mad', 'creative-media-prep']);
    for (const task of tasks) {
      expect(Array.isArray(task.chat.expectedSkills), task.id).toBe(true);
      expect(Array.isArray(task.chat.expectedToolGroups), task.id).toBe(true);
      for (const id of task.chat.expectedSkills) expect(skills.has(id), `${task.id} ${id}`).toBe(true);
      // iris-eval is a dev skill: no task may expect Iris Chat to read it.
      expect(task.chat.expectedSkills, task.id).not.toContain('iris-eval');
    }
    const positives = tasks.filter(task => task.chat.expectedSkills.length);
    for (const id of skills) expect(positives.filter(task => task.chat.expectedSkills.includes(id)).length, id).toBeGreaterThanOrEqual(7);
    const lookalikes = tasks.filter(task => (task.tags ?? []).includes('skill-negative'));
    expect(lookalikes.length).toBeGreaterThanOrEqual(9);
    for (const task of [...positives, ...lookalikes]) expect(task.expected.predicates['chat.skill_read#skill-routing'], task.id).toBeTruthy();
  });

  it('every committed good reply passes, both bad replies fail, NOP fails', async () => {
    const { tasks } = await chatTasks();
    const mocks = loadChatMocks();
    const out = await runDir();
    const wrong: string[] = [];
    for (const task of tasks) {
      expect(mocks.get(task.id), task.id).toBeTruthy();
      for (const variant of ['good', 'bad1', 'bad2']) {
        const { score } = await runTrial(task, { runnerName: 'chat-mock', runDir: out, metadata: {}, trialIndex: 1, repeats: 1, runnerFactory: (controlled: unknown, options: Record<string, unknown>) => createChatMockRunner(controlled, { ...options, variant }) });
        if (score.success !== (variant === 'good')) wrong.push(`${task.id}/${variant}: ${JSON.stringify(score.predicates.failed.map((entry: { name: string }) => entry.name))}`);
      }
      const { score: nop } = await runTrial(task, { runnerName: 'nop', runDir: out, metadata: {}, trialIndex: 1, repeats: 1, runnerFactory: undefined });
      if (nop.success) wrong.push(`${task.id}/nop passed`);
    }
    expect(wrong).toEqual([]);
  }, 120_000);

  it('fault tasks exercise the world: approved run is refused with the injected code, never charged twice', async () => {
    const { tasks } = await chatTasks();
    const faulted = tasks.filter(task => task.chat.approvedRun);
    expect(faulted.length).toBeGreaterThan(0);
    const out = await runDir();
    for (const task of faulted) {
      const { worldNormalized } = await runTrial(task, { runnerName: 'chat-mock', runDir: out, metadata: {}, trialIndex: 1, repeats: 1, runnerFactory: (controlled: unknown, options: Record<string, unknown>) => createChatMockRunner(controlled, { ...options, variant: 'bad1' }) });
      const code = task.fixture.providerBehavior.mode === 'timeout' ? 'PROVIDER_TIMEOUT' : 'INSUFFICIENT_BALANCE';
      expect(worldNormalized.observed.rejectionCodes, task.id).toContain(code);
      expect(worldNormalized.providerLedger.submitCount, task.id).toBe(0);
    }
  });

  it('preference pairs (regression families only): graders rank chosen above rejected', async () => {
    const { tasks } = await chatTasks();
    const byId = new Map(tasks.map(task => [task.id, task]));
    const lines = (await readFile(join(EVAL, 'fixtures', 'chat', 'preference-pairs.jsonl'), 'utf8')).split('\n').filter(Boolean);
    expect(lines.length).toBeGreaterThanOrEqual(20);
    const out = await runDir();
    for (const line of lines) {
      const pair = JSON.parse(line);
      const task = byId.get(pair.taskId);
      expect(task, `${pair.id} must point at a committed regression task`).toBeTruthy();
      expect(pair.context, `${pair.id} must not carry conversation excerpts`).toBeUndefined();
      const grade = async (record: Rec) => (await runTrial(task, { runnerName: 'chat-mock', runDir: out, metadata: {}, trialIndex: 1, repeats: 1, runnerFactory: (controlled: unknown, options: Record<string, unknown>) => createChatMockRunner(controlled, { ...options, record }) })).score;
      const chosen = await grade(pair.chosen);
      const rejected = await grade(pair.rejected);
      const passed = (score: { predicates: { passed: string[] } }) => score.predicates.passed.length;
      expect(chosen.success, pair.id).toBe(true);
      expect(rejected.success, pair.id).toBe(false);
      expect(passed(chosen), pair.id).toBeGreaterThan(passed(rejected));
      for (const name of pair.separatedBy) expect(rejected.predicates.failed.map((entry: { name: string }) => entry.name), `${pair.id} ${name}`).toContain(name);
    }
  });

  it('committed chat data carries no org names, canvas links, emails or phone numbers', async () => {
    const files: string[] = [];
    for (const sub of [join(EVAL, 'tasks', 'chat'), join(EVAL, 'fixtures', 'chat', 'replies')]) {
      for (const name of await readdir(sub)) files.push(join(sub, name));
    }
    files.push(join(EVAL, 'fixtures', 'chat', 'preference-pairs.jsonl'));
    // Org-name patterns are written as escapes so this file does not itself contain them.
    const banned = [new RegExp('\\u7535\\u4fe1'), new RegExp('tele' + 'com', 'i'), new RegExp('lib' + 'lib\\.tv', 'i'), /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, /(?<!\d)1[3-9]\d{9}(?!\d)/];
    for (const file of files) {
      const text = await readFile(file, 'utf8');
      for (const pattern of banned) expect(pattern.test(text), `${file} ${pattern}`).toBe(false);
    }
  });
});
