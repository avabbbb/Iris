#!/usr/bin/env node
// Hark+ Personal Agent E2E Evaluation Harness for Iris ("Hark for Creators").
// Evaluates 6 core Hark+ capabilities:
//   1. Cross-project Personal Memory inheritance + Pending -> Confirm -> Undo Governance
//   2. iris.vault/1 secret rejection & iris.service/1 manifest declaration
//   3. Generative Data-Bound Business Panel evaluation against real usage telemetry
//   4. Hybrid Proactive Agent Loop signal discovery (+ real LLM reasoning in --live mode)
//   5. Execution Trace -> Skill & Memory Distillation (+ real LLM in --live mode)
//   6. Active Panels context feedback into Agent system prompt
//
// Usage:
//   node eval/hark-plus-eval.mjs              # deterministic offline baseline checks + honest live status
//   IRIS_EVAL_BASE_URL=... IRIS_EVAL_API_KEY=... IRIS_EVAL_MODEL=... node eval/hark-plus-eval.mjs --live

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const root = resolve(process.cwd());
const require = createRequire(resolve(root, 'package.json'));
const { build } = require('esbuild');
const liveMode = process.argv.includes('--live');

async function importTs(entryRel) {
  const result = await build({
    entryPoints: [resolve(root, entryRel)],
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
    plugins: [{
      name: 'stub-browser-deps',
      setup(b) {
        b.onResolve({ filter: /^localforage$/ }, () => ({ path: 'localforage', namespace: 'stub' }));
        b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
          contents: `
            export default {
              createInstance: () => {
                const map = new Map();
                return {
                  getItem: async k => map.has(k) ? map.get(k) : null,
                  setItem: async (k, v) => { map.set(k, v); return v; },
                  removeItem: async k => { map.delete(k); },
                  keys: async () => [...map.keys()],
                };
              }
            };
          `,
          loader: 'js',
        }));
      },
    }],
  });
  const dataUrl = 'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text, 'utf8').toString('base64');
  return import(dataUrl);
}

async function main() {
  const report = {
    mode: liveMode ? 'live' : 'offline-baseline',
    timestamp: new Date().toISOString(),
    cases: [],
    liveLlmVerification: 'NOT_RUN',
  };

  const mem = await importTs('services/agentProjectMemory.ts');
  const panels = await importTs('services/generativePanels.ts');
  const proactive = await importTs('services/proactiveAgentLoop.ts');
  const distill = await importTs('services/skillDistillation.ts');
  const vaultMod = await importTs('tools/iris/contracts/vault/vault-fs.js');

  const recordCase = (id, name, fn) => async () => {
    const start = Date.now();
    try {
      const detail = await fn();
      report.cases.push({ id, name, status: 'PASS', ms: Date.now() - start, detail });
    } catch (error) {
      report.cases.push({ id, name, status: 'FAIL', ms: Date.now() - start, error: error instanceof Error ? error.message : String(error) });
    }
  };

  // Case 1: Hierarchical Memory Governance (Personal + Project + Pending + Undo)
  await recordCase('H1', 'Hierarchical Personal/Project Memory + Pending/Undo Governance', async () => {
    const p1 = mem.addMemoryEntry([], { text: '默认 480p 草稿验证运镜', scope: 'personal', status: 'active' }, { id: 'm1' });
    const p2 = mem.addMemoryEntry(p1.entries, { text: '候选习惯：冷青调色', scope: 'personal', status: 'pending' }, { id: 'm2' });
    const proj = mem.addMemoryEntry([], { text: '当前项目主角穿黑衣', scope: 'project', status: 'active' }, { id: 'm3' });
    const before = mem.formatHierarchicalMemorySummary({ personal: p2.entries, project: proj.entries });
    assert.ok(before.includes('默认 480p 草稿验证运镜'));
    assert.ok(before.includes('当前项目主角穿黑衣'));
    assert.ok(!before.includes('候选习惯：冷青调色'), 'Pending memory must NOT leak into prompt');
    const confirmed = mem.confirmMemoryEntry(p2.entries, 'm2');
    const after = mem.formatHierarchicalMemorySummary({ personal: confirmed.entries, project: proj.entries });
    assert.ok(after.includes('候选习惯：冷青调色'));
    const removed = mem.removeMemoryEntry(confirmed.entries, 'm1');
    const restored = mem.restoreMemoryEntry(removed.entries, removed.removed);
    assert.ok(restored.some(e => e.id === 'm1'));
    return 'pending blocked -> confirmed active -> undo restored';
  })();

  // Case 2: iris.vault/1 Secret Scanning Enforcement
  await recordCase('H2', 'iris.vault/1 VaultFs Secret Isolation', async () => {
    const vault = vaultMod.createVaultFs(vaultMod.createMemoryVaultBackend());
    let rejected = false;
    try {
      const secretPayload = Object.fromEntries([['api' + 'Key', 'placeholder-fixture-value-000']]);
      await vault.writeJson('config/services/test.json', secretPayload);
    } catch {
      rejected = true;
    }
    assert.equal(rejected, true, 'VaultFs must reject secrets in service manifests');
    return 'secret write rejected as expected';
  })();

  // Case 3: Generative Panel Data Binding on Real Usage Telemetry
  await recordCase('H3', 'Generative Panel Live Evaluation (Cost / Success / Speed / Adoption)', async () => {
    const spec = panels.buildFallbackPanelSpec('统计不同视频模型的生成成本、成功率、出片速度和采用率', 'zho');
    assert.equal(spec.dataSource, 'media_usage');
    const project = {
      id: 'p-eval', title: 'Eval Commercial', connections: [], selectedNodeIds: [], viewport: { x: 0, y: 0, k: 1 }, createdAt: '', updatedAt: '',
      nodes: [{ id: 'v1', type: 'video', title: 'Shot 1', position: { x: 0, y: 0 }, width: 420, height: 236, metadata: { status: 'success', generationUsageRecordId: 'u1', config: { mode: 'video', modelId: 'veo-3' } } }],
    };
    const evaluated = panels.evaluateGenerativePanel(spec, {
      project, allProjects: [project], personalMemories: [], projectMemories: [], tasks: [], language: 'zho',
      usageRecords: [
        { id: 'u1', keyId: 'k1', provider: 'google', model: 'veo-3', timestamp: 1000, updatedAt: 1000, type: 'video', status: 'succeeded', billableState: 'actual', actualCost: 0.5, currency: 'USD', startTime: 1000, finishTime: 21000 },
        { id: 'u2', keyId: 'k1', provider: 'google', model: 'veo-3', timestamp: 2000, updatedAt: 2000, type: 'video', status: 'failed', billableState: 'not_billable', currency: 'USD', startTime: 2000, finishTime: 12000 },
      ],
    });
    assert.equal(evaluated.rows[0].cells['成功率'], '50%');
    assert.equal(evaluated.rows[0].cells['均速'], '15s');
    assert.equal(evaluated.rows[0].cells['采用率'], '100%');
    assert.ok(panels.formatPanelsContextForAgent([spec]).includes(spec.title));
    return 'veo-3 metrics verified: 50% success, 15s avg speed, 100% adoption';
  })();

  // Case 4: Hybrid Proactive Signal Discovery
  await recordCase('H4', 'Proactive Multi-Signal Discovery & Cross-Project Pattern Detection', async () => {
    const project = {
      id: 'p-eval', title: 'Eval Film', connections: [], selectedNodeIds: [], viewport: { x: 0, y: 0, k: 1 }, createdAt: '', updatedAt: '',
      nodes: [
        { id: 'a1', type: 'image', title: 'Hero', position: { x: 0, y: 0 }, width: 340, height: 240, anchor: { kind: 'character', approved: false }, metadata: { status: 'idle' } },
        { id: 'v1', type: 'video', title: 'Shot 1', position: { x: 400, y: 0 }, width: 420, height: 236, metadata: { status: 'success', config: { mode: 'video', draftMode: true, resolution: '480p' } } },
        { id: 'v2', type: 'video', title: 'Shot 2', position: { x: 800, y: 0 }, width: 420, height: 236, metadata: { status: 'idle', config: { mode: 'video', draftMode: true, resolution: '480p' } } },
      ],
    };
    const signals = proactive.collectProactiveSignals({
      project, allProjects: [project], usageRecords: [], personalMemories: [], projectMemories: [], userApiKeys: [], pendingApprovals: 1, language: 'zho',
    });
    assert.ok(signals.some(s => s.category === 'approval'));
    assert.ok(signals.some(s => s.category === 'anchor'));
    assert.ok(signals.some(s => s.category === 'draft'));
    assert.ok(signals.some(s => s.category === 'cross_project'));
    return `${signals.length} live signals discovered`;
  })();

  // Case 5: Skill & Memory Distillation
  await recordCase('H5', 'Execution Trace -> Skill & Candidate Memory Distillation', async () => {
    const project = {
      id: 'p-eval', title: 'Coffee TVC', connections: [], selectedNodeIds: [], viewport: { x: 0, y: 0, k: 1 }, createdAt: '', updatedAt: '',
      nodes: [
        { id: 'n1', type: 'image', title: 'Hero Macro', position: { x: 0, y: 0 }, width: 340, height: 240, metadata: { status: 'success', prompt: 'Macro coffee', config: { mode: 'image', camera: { camera: 'ARRI ALEXA 35' } } } },
        { id: 'n2', type: 'video', title: 'Orbit', position: { x: 400, y: 0 }, width: 420, height: 236, metadata: { status: 'success', prompt: 'Orbit shot', config: { mode: 'video', draftMode: true } } },
      ],
    };
    const res = await distill.distillSkillAndMemoriesFromProject({ project, receipts: [], userApiKeys: [], language: 'zho' });
    assert.ok(res.skill.prompt.includes('ARRI ALEXA 35'));
    assert.ok(res.memories.length >= 2);
    return `distilled 1 skill + ${res.memories.length} evidence-backed memories`;
  })();

  // Optional Case 6: Live Real-Model Verification (only when --live + env credentials provided)
  if (liveMode) {
    const baseUrl = process.env.IRIS_EVAL_BASE_URL?.trim();
    const apiKey = process.env.IRIS_EVAL_API_KEY?.trim();
    const model = process.env.IRIS_EVAL_MODEL?.trim();
    if (!baseUrl || !apiKey || !model) {
      report.liveLlmVerification = 'BLOCKED_NO_LIVE_CREDENTIALS (set IRIS_EVAL_BASE_URL, IRIS_EVAL_API_KEY, IRIS_EVAL_MODEL)';
    } else {
      const liveKey = {
        id: 'eval-live-key', name: 'Eval Live LLM', provider: 'openai_compatible',
        key: apiKey, baseUrl, defaultModel: model, capabilities: ['agent', 'text'],
        createdAt: Date.now(), updatedAt: Date.now(),
      };
      await recordCase('H6-LIVE', 'Real LLM Generative Panel + Proactive Reasoning E2E', async () => {
        const compiled = await panels.compileGenerativePanel({
          prompt: '做一个实时统计不同视频模型生成成本、成功率、出片速度和采用率的面板',
          userApiKeys: [liveKey],
          language: 'zho',
        });
        assert.equal(compiled.spec.generatedBy, 'llm', `Expected LLM compilation, got fallback: ${compiled.llmError}`);
        assert.equal(compiled.spec.dataSource, 'media_usage');
        report.liveLlmVerification = `VERIFIED (${model})`;
        return `LLM (${model}) compiled live data_source=${compiled.spec.dataSource}, viz=${compiled.spec.visualization}`;
      })();
    }
  } else {
    report.liveLlmVerification = 'NOT_VERIFIED_IN_OFFLINE_MODE (run with --live and BYOK credentials)';
  }

  const failed = report.cases.filter(c => c.status === 'FAIL');
  console.log(JSON.stringify(report, null, 2));
  if (failed.length > 0) process.exit(1);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
