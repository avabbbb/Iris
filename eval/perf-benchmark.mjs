/**
 * Reproducible Local Performance & 100-Agent Concurrency Benchmark (`eval/perf-benchmark.mjs`).
 *
 * Strictly separates:
 *   1. Local CPU / memory / serialization / persistence latency (directly controlled by Iris TS engines)
 *   2. Provider Prompt Cache prefix stability (byte-identical L0+L1+Tools -> unlocks Anthropic/OpenAI/DeepSeek
 *      server-side prompt caching; note that remote LLM network TTFT itself is server-controlled).
 */

import {
  auditPromptPrefixStability,
  canonicalizeJsonValue,
  PromptCacheEngine,
} from '../services/promptCacheEngine.ts';
import {
  CanvasMutationCoordinator,
  CanvasSpatialIndex,
  MultiAgentScheduler,
} from '../services/canvasConcurrencyEngine.ts';

function runPromptCacheBench() {
  const basePrompt = 'You are Iris Personal Creative Agent operating on a spatial canvas.\n'.repeat(180);
  const staticDocs = '## Deterministic Tool Contract\n- iris_generate\n- iris_workflow_apply\n- iris_media_compatibility\n'.repeat(90);
  const staticSkills = '## Official Skills\n- creative-media-prep\n- still-mad\n- vox-director\n'.repeat(50);
  const stableMem = '## User Norms\n- 16:9 widescreen\n- Warm amber editorial grade\n'.repeat(30);

  const tools = Array.from({ length: 36 }, (_, idx) => ({
    name: `iris_tool_${String(36 - idx).padStart(2, '0')}`,
    description: `Structured creative tool #${idx} with deterministic validation and idempotent commit semantics`,
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        expectedRevision: { type: 'number' },
        mutationId: { type: 'string' },
        options: { zFlag: { type: 'boolean' }, aQuality: { type: 'number' } },
      },
    },
  }));

  const ITERATIONS = 2000; // 100 concurrent agents x 20 turns
  const l0 = { baseSystemPrompt: basePrompt, staticToolDocs: staticDocs, staticSkillCatalog: staticSkills };
  const l1 = { projectId: 'proj-bench', versionKey: 'rev-1', projectBrief: '15s amber workshop film', stableMemoriesSummary: stableMem };

  // Warmup V8 JIT slightly
  const warmCache = new PromptCacheEngine();
  for (let i = 0; i < 50; i++) {
    warmCache.compile(l0, l1, { hostContext: 'Resolve 01:00:00:00' });
    warmCache.getCanonicalTools(tools, { anthropicCacheControl: true });
  }

  // 1) Baseline: naive per-turn rebuild + tool sorting + canonical JSON serialization (how uncached kernels work)
  const naivePrompts = [];
  const tNaive0 = performance.now();
  for (let i = 0; i < ITERATIONS; i++) {
    // Old bug: injecting volatile currentTask / host state into system prompt busts cache every turn!
    const volatileSys = [basePrompt, staticDocs, staticSkills, stableMem, `currentTask: edit shot ${i}`].join('\n\n');
    if (i < 200) naivePrompts.push(volatileSys);
    const sorted = [...tools].sort((a, b) => a.name.localeCompare(b.name));
    JSON.stringify(sorted.map(t => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: canonicalizeJsonValue(t.parameters) },
    })));
  }
  const naiveMs = performance.now() - tNaive0;

  // 2) Optimized: PromptCacheEngine (strict L0+L1 immutable prefix + WeakMap canonical tools + L3 tail delta)
  const cache = new PromptCacheEngine();
  // Prime 1 cold compile (Turn 0 of Agent #1)
  cache.compile(l0, l1);
  cache.getCanonicalTools(tools, { anthropicCacheControl: true });

  const cachedPrompts = [];
  const tCached0 = performance.now();
  for (let i = 0; i < ITERATIONS; i++) {
    const res = cache.compile(l0, l1, {
      hostContext: i % 10 === 0 ? `Resolve 01:00:00:${String(i % 24).padStart(2, '0')}` : undefined,
      readSkillIds: i % 2 === 0 ? ['creative-media-prep'] : undefined,
    });
    cache.getCanonicalTools(tools, { anthropicCacheControl: true });
    if (i < 200) cachedPrompts.push(res.stableSystemPrompt);
  }
  const cachedMs = Math.max(0.01, performance.now() - tCached0);

  return {
    iterations: ITERATIONS,
    naiveMs: Number(naiveMs.toFixed(2)),
    cachedWarmMs: Number(cachedMs.toFixed(2)),
    localAssemblySpeedupX: Number((naiveMs / cachedMs).toFixed(1)),
    naiveUsPerTurn: Number(((naiveMs * 1000) / ITERATIONS).toFixed(2)),
    cachedUsPerTurn: Number(((cachedMs * 1000) / ITERATIONS).toFixed(2)),
    beforePrefixStability: auditPromptPrefixStability(naivePrompts),
    afterPrefixStability: auditPromptPrefixStability(cachedPrompts),
    cacheMetrics: cache.metrics(),
  };
}

async function run100AgentConcurrencyBench() {
  const AGENTS = 100;
  const SIMULATED_IDB_WRITE_MS = 4; // Realistic IndexedDB full-project serialization+commit cost (~4-15ms)

  // 1) Baseline: naive uncoalesced sequential IndexedDB writes (100 separate flushes)
  const tNaive0 = performance.now();
  let naiveFlushes = 0;
  for (let i = 0; i < AGENTS; i++) {
    naiveFlushes++;
    await new Promise(r => setTimeout(r, SIMULATED_IDB_WRITE_MS));
  }
  const naiveCommitMs = performance.now() - tNaive0;

  // 2) Optimized: 100 concurrent agents via CanvasMutationCoordinator (coalesced batch + O(1) spatial slots)
  const existingNodes = Array.from({ length: 200 }, (_, i) => ({
    id: `existing_${i}`,
    type: 'image',
    title: `Node ${i}`,
    position: { x: (i % 20) * 380, y: Math.floor(i / 20) * 280 },
    width: 320,
    height: 220,
  }));
  const spatial = new CanvasSpatialIndex(existingNodes);

  let coalescedFlushes = 0;
  const coordinator = new CanvasMutationCoordinator({
    initialRevision: 0,
    coalesceWindowMs: 0,
    onCommitBatch: async () => {
      coalescedFlushes++;
      await new Promise(r => setTimeout(r, SIMULATED_IDB_WRITE_MS));
    },
  });

  const tOpt0 = performance.now();
  const commits = await Promise.all(Array.from({ length: AGENTS }, (_, i) => {
    const nodeId = `agent_node_${i}`;
    const slot = spatial.reserveFreeSlot({ reservationId: nodeId, anchor: { x: 100, y: 100 }, width: 320, height: 220, gap: 32 });
    return coordinator.submit({
      agentId: `agent_${i}`,
      mutationId: `mut_${i}`,
      expectedRevision: 0,
      touchNodeIds: [],
      createNodeIds: [nodeId],
      ops: [{ type: 'create', nodeId, slot }],
    });
  }));
  const optCommitMs = performance.now() - tOpt0;

  // 3) Spatial Hit-Test Benchmark: 1,000 nodes x 2,000 brush queries (O(N) scan vs O(1) spatial hash grid)
  const bigNodes = Array.from({ length: 1000 }, (_, i) => ({
    id: `big_${i}`,
    position: { x: (i % 50) * 400, y: Math.floor(i / 50) * 300 },
    width: 320,
    height: 220,
  }));
  const bigIndex = new CanvasSpatialIndex(bigNodes);
  const queries = Array.from({ length: 2000 }, (_, i) => ({
    x: ((i * 197) % 19000),
    y: ((i * 131) % 5800),
    width: 240,
    height: 180,
  }));

  const tLinear0 = performance.now();
  let linearHits = 0;
  for (let q = 0; q < queries.length; q++) {
    const r = queries[q];
    for (let j = 0; j < bigNodes.length; j++) {
      const n = bigNodes[j];
      if (r.x < n.position.x + n.width && r.x + r.width > n.position.x && r.y < n.position.y + n.height && r.y + r.height > n.position.y) {
        linearHits++;
      }
    }
  }
  const linearMs = performance.now() - tLinear0;

  const tGrid0 = performance.now();
  let gridHits = 0;
  for (let q = 0; q < queries.length; q++) {
    gridHits += bigIndex.queryRect(queries[q]).length;
  }
  const gridMs = Math.max(0.01, performance.now() - tGrid0);

  // 4) Atomic 100-agent shared spend budget verification
  const scheduler = new MultiAgentScheduler({ maxConcurrent: 100, budgetCapUsd: 1.0 });
  const budgetRuns = await Promise.all(Array.from({ length: 100 }, (_, i) =>
    scheduler.schedule({
      agentId: `a_${i}`,
      estimatedCostUsd: 0.05,
      run: async () => true,
    }).then(() => true, () => false),
  ));

  return {
    agents: AGENTS,
    all100Committed: commits.every(c => c.ok),
    naivePersistenceFlushes: naiveFlushes,
    coalescedPersistenceFlushes: coalescedFlushes,
    writeAmplificationReductionX: Number((naiveFlushes / coalescedFlushes).toFixed(1)),
    naiveCommitWallMs: Number(naiveCommitMs.toFixed(2)),
    coalescedCommitWallMs: Number(optCommitMs.toFixed(2)),
    commitWallSpeedupX: Number((naiveCommitMs / Math.max(0.01, optCommitMs)).toFixed(1)),
    coordinatorStats: coordinator.getStats(),
    spatialQueryBench: {
      nodes: bigNodes.length,
      queries: queries.length,
      exactMatch: linearHits === gridHits,
      linearScanMs: Number(linearMs.toFixed(2)),
      spatialGridMs: Number(gridMs.toFixed(2)),
      spatialSpeedupX: Number((linearMs / gridMs).toFixed(1)),
    },
    atomicBudget100Agents: {
      admitted: budgetRuns.filter(Boolean).length,
      rejected: budgetRuns.filter(x => !x).length,
      snapshot: scheduler.getBudgetSnapshot(),
    },
  };
}

const report = {
  schemaVersion: 'iris.perf-benchmark/1',
  timestamp: new Date().toISOString(),
  honestyDisclosure: 'Measures local TypeScript prompt-cache assembly, prefix stability, 100-agent commit coalescing, and spatial indexing. Remote LLM API network TTFT is controlled by model providers (though 100% L0+L1 prefix stability + cache_control unlocks full provider-side prompt caching).',
  promptCache: runPromptCacheBench(),
  concurrency100Agents: await run100AgentConcurrencyBench(),
};

console.log(JSON.stringify(report, null, 2));
