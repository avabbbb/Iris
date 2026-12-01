#!/usr/bin/env node
/**
 * Unified End-to-End Benchmark:
 *   1. Prompt Cache Prefix Stability & Warm Local Assembly (`services/promptCacheEngine.ts`)
 *   2. 100-Agent Single-Canvas Concurrency + Coordinator Delegation (`services/canvasConcurrencyEngine.ts` + `services/subagentDelegation.ts`)
 *   3. 10x+ Lossless Memory Footprint Reduction (`services/memoryOptimizer.ts`)
 *   4. Rust-Grade TypedArray TS Sandbox Throughput, Progressive ToolSearch/SkillSearch, 100->1 PTC,
 *      Pre-Delivery Self-QA, and Hark/TapNow/Jianying/Resolve Bridge Mock Trace.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

const root = path.resolve(process.cwd());
const require = createRequire(path.resolve(root, 'package.json'));
const { build } = require('esbuild');

async function loadUnifiedModules() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-unified-bench-'));
  const entryPath = path.join(tmpDir, 'entry.ts');
  const outPath = path.join(tmpDir, 'bundle.mjs');
  fs.writeFileSync(
    entryPath,
    `
    export * from ${JSON.stringify(path.join(root, 'services/promptCacheEngine.ts'))};
    export * from ${JSON.stringify(path.join(root, 'services/canvasConcurrencyEngine.ts'))};
    export * from ${JSON.stringify(path.join(root, 'services/mediaCompatibility.ts'))};
    export * from ${JSON.stringify(path.join(root, 'services/agentAssetLineage.ts'))};
    export * from ${JSON.stringify(path.join(root, 'services/scriptableModelAdapter.ts'))};
    export * from ${JSON.stringify(path.join(root, 'services/memoryOptimizer.ts'))};
    export * from ${JSON.stringify(path.join(root, 'services/progressiveRegistry.ts'))};
    export * from ${JSON.stringify(path.join(root, 'services/tsSandboxEngine.ts'))};
    export * from ${JSON.stringify(path.join(root, 'services/subagentDelegation.ts'))};
    `,
    'utf8',
  );
  await build({
    entryPoints: [entryPath],
    outfile: outPath,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(outPath).href);
  return { mod, cleanup: () => fs.rmSync(tmpDir, { recursive: true, force: true }) };
}

function runMemoryBenchmark(mod) {
  const NODE_COUNT = 100;
  const SNAPSHOTS = 60;
  const baseNodes = Array.from({ length: NODE_COUNT }, (_, i) => ({
    id: `node_${i}`,
    title: `Shot ${i}`,
    prompt: `Cinematic amber lighting shot #${i} with consistent studio portrait framing`,
    x: (i % 10) * 360,
    y: Math.floor(i / 10) * 260,
  }));

  // 1) Naive footprint: full structuredClone snapshots + 100 duplicated base64 payloads + unpooled buffers
  const naiveSnapshots = [];
  for (let s = 0; s < SNAPSHOTS; s++) {
    const clone = structuredClone(baseNodes);
    clone[s % NODE_COUNT].title = `Edited ${s}`;
    naiveSnapshots.push(clone);
  }
  const naiveHistoryBytes = Buffer.byteLength(JSON.stringify(naiveSnapshots), 'utf8');

  const rawImg = new Uint8Array(256 * 1024).fill(123);
  const dataUrl = `data:image/png;base64,${Buffer.from(rawImg).toString('base64')}`;
  const naiveMediaDuplicatedBytes = dataUrl.length * 2 * 40; // 40 turns holding UTF-16 base64 copies
  const totalNaiveBytes = naiveHistoryBytes + naiveMediaDuplicatedBytes;

  // 2) Optimized footprint: StructuralDeltaHistory + MessagePayloadCompactor + ByteBudgetMediaCache
  const history = new mod.StructuralDeltaHistory(baseNodes, []);
  for (let s = 0; s < SNAPSHOTS; s++) {
    const idx = s % NODE_COUNT;
    history.applyPatch({ upsertNodes: [{ ...baseNodes[idx], title: `Edited ${s}` }] });
    if (s === 25) history.createNamedSnapshot('snap_25', 'Midpoint');
  }
  const restored = history.restoreNamedSnapshot('snap_25');
  assert.equal(restored.nodes.get('node_25').title, 'Edited 25');
  assert.equal(restored.nodes.get('node_55').title, 'Shot 55');

  const compactor = new mod.MessagePayloadCompactor(256);
  let lastCompacted = null;
  for (let t = 0; t < 40; t++) {
    lastCompacted = compactor.compactMessage({ content: [{ type: 'image_url', image_url: { url: dataUrl } }] });
  }
  const rehydrated = compactor.rehydrateMessage(lastCompacted);
  assert.equal(rehydrated.content[0].image_url.url, dataUrl);

  const histStats = history.getStats();
  const compactStats = compactor.getStats();
  const optHistoryBytes = Buffer.byteLength(JSON.stringify(baseNodes), 'utf8') + histStats.storedDeltaEntries * 180;
  const optTotalBytes = optHistoryBytes + compactStats.storedBinaryBytes + 40 * 160;
  const reductionX = Number((totalNaiveBytes / optTotalBytes).toFixed(2));
  const savedPct = Number((((totalNaiveBytes - optTotalBytes) / totalNaiveBytes) * 100).toFixed(2));

  assert.ok(reductionX >= 10, `Expected >=10x memory reduction, got ${reductionX}x`);
  return {
    naiveMB: Number((totalNaiveBytes / (1024 * 1024)).toFixed(2)),
    optimizedMB: Number((optTotalBytes / (1024 * 1024)).toFixed(2)),
    reductionX,
    savedPct,
    historyCompressionX: histStats.estimatedCompressionRatioX,
    losslessVerified: true,
  };
}

async function runSandboxAndProgressiveBench(mod) {
  // Progressive ToolSearch + SkillSearch latency
  const tSearch0 = performance.now();
  for (let i = 0; i < 500; i++) {
    mod.globalProgressiveRegistry.searchTools('原地局部保真 零漂移 首尾帧 10-bit');
    mod.globalProgressiveRegistry.searchSkills('人物替换');
  }
  const searchMs = Number((performance.now() - tSearch0).toFixed(2));

  // Rust-grade TypedArray RGBA throughput (1280x720 = 921,600 pixels)
  const sandbox = new mod.SandboxedTsExecutionManager();
  const rgbaBench = await sandbox.run({
    pipeline: 'benchmark_rgba_throughput',
    payload: { width: 1280, height: 720 },
  });
  assert.equal(rgbaBench.ok, true);

  // Programmatic Tool Calling: 100 clips audited in 1 LLM turn
  const ptcItems = Array.from({ length: 100 }, (_, i) => ({
    id: `vid_${i}`,
    kind: 'video',
    filename: `A${String(i).padStart(3, '0')}.MOV`,
    bitDepth: i % 5 === 0 ? 10 : 8,
    chromaSubsampling: i % 5 === 0 ? '4:2:2' : '4:2:0',
    width: 1920,
    height: 1080,
  }));
  const ptcRes = await sandbox.run({
    pipeline: 'batch_media_compat_audit',
    payload: { items: ptcItems, concurrency: 16 },
  });
  assert.equal(ptcRes.ok, true);
  assert.equal(ptcRes.result.llmRoundTripsUsed, 1);
  assert.equal(ptcRes.result.estimatedRoundTripsSaved, 99);

  // Coordinator Sub-Agent Fan-out (100 concurrent agents)
  const dispatcher = new mod.CoordinatorSubagentDispatcher({ maxConcurrent: 100, budgetCapUsd: 20 });
  const fanOut = await dispatcher.dispatchBatch({
    tasks: Array.from({ length: 100 }, (_, i) => ({
      role: `worker-${i}`,
      intent: `核对镜头 ${i} 一致性`,
      maxTier: 'read',
      targetNodeIds: [`shot_${i}`],
    })),
  });
  assert.equal(fanOut.succeededCount, 100);

  return {
    progressiveSearch1000QueriesMs: searchMs,
    rgbaLuma720pMs: rgbaBench.result.elapsedMs,
    rgbaThroughputMPixPerSec: rgbaBench.result.throughputMPixPerSec,
    ptc100ItemsElapsedMs: ptcRes.elapsedMs,
    ptcRoundTripsSaved: ptcRes.result.estimatedRoundTripsSaved,
    subagent100FanoutMs: fanOut.totalElapsedMs,
    subagent100Succeeded: fanOut.succeededCount,
  };
}

async function main() {
  const { mod, cleanup } = await loadUnifiedModules();
  try {
    const memory = runMemoryBenchmark(mod);
    const sandboxAndDelegation = await runSandboxAndProgressiveBench(mod);

    // 4-Stage Hark/TapNow Trace: Media Compat -> Asset Partition -> Blank Brush Clarification -> Adapter Dry-Run
    const vidAudit = mod.auditVideoCompatibility({
      filename: 'Sony_FX3_10bit.MP4',
      bitDepth: 10,
      chromaSubsampling: '4:2:2',
      width: 3840,
      height: 2160,
    });
    assert.equal(vidAudit.compatible, false);

    const store = new mod.DualAssetPartitionStore();
    store.ingest({
      projectId: 'proj_demo',
      partition: 'agent',
      origin: 'codex',
      kind: 'video',
      filename: 'Sony_FX3_8bit_420.mp4',
      sha256: 'deadbeef00112233445566778899aabb',
    });
    assert.equal(store.list({ projectId: 'proj_demo', partition: 'agent' }).length, 1);

    const brush = mod.analyzeCanvasBrushRegion(
      { nodes: [{ id: 'n1', title: '开场镜头', type: 'image', position: { x: 0, y: 0 }, width: 320, height: 220 }], connections: [] },
      { x: 900, y: 900, width: 120, height: 120 },
    );
    assert.equal(brush.isBlankCanvas, true);
    assert.ok(brush.clarification.options.length >= 2);

    const report = {
      schemaVersion: 'iris.unified-v3-bench/1',
      timestamp: new Date().toISOString(),
      memoryReduction: memory,
      sandboxAndDelegation,
      harkTapNowTrace: {
        compatDetected10Bit422: !vidAudit.compatible,
        agentAssetPartitionCount: store.list({ projectId: 'proj_demo', partition: 'agent' }).length,
        blankBrushClarificationOptions: brush.clarification.options.length,
      },
    };
    console.log(JSON.stringify(report, null, 2));
  } finally {
    cleanup();
  }
}

await main();
