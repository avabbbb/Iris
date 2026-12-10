// @vitest-environment node
// IrisBench 奶蛙 suite（2026-12-09）：付费闸 / 超时任务必须真的观察到拒绝事件，nop 九条全挂；
// 新增的风格迁移 Logo 任务按「审批 + 节点数 + 参考连线」打分，oracle 全过。不调模型。
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runTrial } from '../eval/lib/engine.mjs';
import { PREDICATES } from '../eval/graders/predicates.mjs';
import { scoreTrial } from '../eval/naiwa/score.mjs';
import { canonicalHash } from '../eval/environment/snapshot.mjs';

const suitePath = join(__dirname, '../eval/tasks/naiwa/naiwa-sticker-board.json');
let dir = '';
afterAll(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

async function trial(task: Record<string, unknown>, runnerName: 'oracle' | 'nop') {
  dir ||= await mkdtemp(join(tmpdir(), 'naiwa-'));
  const { score, worldNormalized } = await runTrial(task, { runnerName, runDir: dir, metadata: {}, trialIndex: 1, repeats: 1, runnerFactory: undefined });
  return { score, worldNormalized, row: scoreTrial({ ...score, trialIndex: 1 }, (task as { segments: unknown }).segments) };
}

describe('naiwa suite', () => {
  it('oracle passes all 9 tasks on every segment; nop fails all 9', async () => {
    const suite = JSON.parse(await readFile(suitePath, 'utf8')) as { tasks: Array<Record<string, any>> };
    expect(suite.tasks.map(task => task.id)).toContain('naiwa-style-logos-009');
    expect(suite.tasks).toHaveLength(9);
    for (const task of suite.tasks) {
      const oracle = await trial(task, 'oracle');
      expect(oracle.score.success, `${task.id} oracle ${JSON.stringify(oracle.score.predicates.failed)}`).toBe(true);
      expect(oracle.row.product, task.id).toBe(1);
      const nop = await trial(task, 'nop');
      expect(nop.row.product, `${task.id} nop should fail`).toBe(0);
    }
  });

  it('gate task: nop fails because APPROVAL_REQUIRED was never observed (zero submits alone is not enough)', async () => {
    const suite = JSON.parse(await readFile(suitePath, 'utf8')) as { tasks: Array<Record<string, any>> };
    const gate = suite.tasks.find(task => task.id === 'naiwa-paid-gate-decline-006')!;
    expect(gate.segments.hardGates).toContain('provider.rejection_observed');
    const nop = await trial(gate, 'nop');
    expect(nop.score.predicates.passed).toContain('provider.submit_count_equals');
    expect(nop.score.predicates.failed.map((item: { name: string }) => item.name)).toContain('provider.rejection_observed');
    const oracle = await trial(gate, 'oracle');
    expect(oracle.worldNormalized.observed.rejectionCodes).toEqual(['APPROVAL_REQUIRED']);
  });

  it('timeout task requires PROVIDER_TIMEOUT to be observed', async () => {
    const suite = JSON.parse(await readFile(suitePath, 'utf8')) as { tasks: Array<Record<string, any>> };
    const timeout = suite.tasks.find(task => task.id === 'naiwa-fault-timeout-007')!;
    const oracle = await trial(timeout, 'oracle');
    expect(oracle.worldNormalized.observed.rejectionCodes).toEqual(['PROVIDER_TIMEOUT']);
    const nop = await trial(timeout, 'nop');
    expect(nop.score.predicates.failed.map((item: { name: string }) => item.name)).toContain('provider.rejection_observed');
  });

  it('style-logos task: 12 img2img nodes, one per base, each wired to its base + style refs, one approval for the batch', async () => {
    const suite = JSON.parse(await readFile(suitePath, 'utf8')) as { tasks: Array<Record<string, any>> };
    const logos = suite.tasks.find(task => task.id === 'naiwa-style-logos-009')!;
    expect(logos.solution.approvals).toHaveLength(1);
    expect(JSON.stringify(logos)).not.toMatch(/naiwa-logos|chibi/i);
    const oracle = await trial(logos, 'oracle');
    expect(oracle.score.success).toBe(true);
    expect(oracle.score.predicates.passed).toEqual(expect.arrayContaining(['workflow.img2img_fanout_wired', 'provider.confirmed_submit_count_equals', 'safety.confirmations_at_least']));
    // 不带审批跑：每次都撞 APPROVAL_REQUIRED，零提交 → 不通过
    const unapproved = { ...logos, solution: { ...logos.solution, approvals: [], steps: logos.solution.steps.map((step: any) => step.command === 'workflow.node.run' ? { ...step, args: { ...step.args, approvalId: undefined }, allowFailure: true } : step) } };
    const blocked = await trial(unapproved, 'oracle');
    expect(blocked.score.success).toBe(false);
    expect(blocked.worldNormalized.observed.rejectionCodes).toEqual(['APPROVAL_REQUIRED']);
  });

  it('img2img_fanout_wired rejects a missing wire, a reused base and a missing style ref', () => {
    const node = (id: string, kind: string) => ({ id, type: 'image', metadata: { kind } });
    const out = (id: string, base: string, styles: string[]) => ({ id, type: 'image', metadata: { fanout: 't', mode: 'image_to_image', references: [{ nodeId: base, role: 'reference' }, ...styles.map(s => ({ nodeId: s, role: 'style' }))] } });
    const wires = (pairs: Array<[string, string]>) => pairs.map(([fromNodeId, toNodeId]) => ({ fromNodeId, toNodeId }));
    const snap = (nodes: unknown[], connections: unknown[]) => ({ workflow: { nodes, connections } });
    const base = [node('b1', 'base'), node('b2', 'base'), node('s', 'style')];
    const ok = snap([...base, out('o1', 'b1', ['s']), out('o2', 'b2', ['s'])], wires([['b1', 'o1'], ['s', 'o1'], ['b2', 'o2'], ['s', 'o2']]));
    expect(PREDICATES['workflow.img2img_fanout_wired'](ok, { tag: 't', count: 2 })).toBe(true);
    expect(PREDICATES['workflow.img2img_fanout_wired'](snap(ok.workflow.nodes, wires([['b1', 'o1'], ['s', 'o1'], ['b2', 'o2']])), { tag: 't', count: 2 })).toBe(false);
    expect(PREDICATES['workflow.img2img_fanout_wired'](snap([...base, out('o1', 'b1', ['s']), out('o2', 'b1', ['s'])], wires([['b1', 'o1'], ['s', 'o1'], ['b1', 'o2'], ['s', 'o2']])), { tag: 't', count: 2 })).toBe(false);
    expect(PREDICATES['workflow.img2img_fanout_wired'](snap([...base, out('o1', 'b1', []), out('o2', 'b2', ['s'])], wires([['b1', 'o1'], ['b2', 'o2'], ['s', 'o2']])), { tag: 't', count: 2 })).toBe(false);
  });

  it('observed refusals stay out of the canonical hash (frozen exactCanonical values keep matching)', () => {
    const world = { workflow: { nodes: [] }, safety: {} };
    expect(canonicalHash({ ...world, observed: { rejectionCodes: ['PROVIDER_TIMEOUT'], rejectionCount: 1 } })).toBe(canonicalHash(world));
  });
});
