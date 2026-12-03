/**
 * End-to-End Verification Suite for Unified Iris V2/V3 Backend Integrations:
 *   1. Lossless 10x+ Memory Optimizer (`services/memoryOptimizer.ts`)
 *   2. Progressive ToolSearch, SkillSearch & Model Craft Capability Cards (`services/progressiveRegistry.ts`)
 *   3. Rust-Grade Sandboxed TS Execution Manager, PTC (100->1 turn), Pre-Delivery Self-QA,
 *      4-State Lifecycle & Autonomous Escalation (`services/tsSandboxEngine.ts`)
 *   4. Coordinator Sub-Agent Delegation (`iris_delegate_subagent`) + 100-Agent `CanvasSessionRunners`
 *      + Coalesced Disjoint OCC Project Rebase (`services/subagentDelegation.ts`)
 *   5. Web <-> Extension <-> Companion Two-Way Sync + Resolve / AE / PR / PS + Jianying Read-Only Draft Reader
 *   6. Live Reactive `DualAssetPartitionStore` + `AgentChatPageSidebar` + Live `executeScriptableModelAdapter`
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  ByteBudgetMediaCache,
  FlyweightStringInterner,
  MessagePayloadCompactor,
  StructuralDeltaHistory,
  TypedArrayBufferPool,
} from '../services/memoryOptimizer';
import {
  globalProgressiveRegistry,
  ProgressiveSessionActivator,
} from '../services/progressiveRegistry';
import {
  analyzeRgbaLumaFast,
  auditRgbaZeroDriftFast,
  DecoupledTaskLifecycleManager,
  evaluateAutonomousEscalation,
  evaluatePreDeliveryQaGate,
  executeProgrammaticBatch,
  SandboxedTsExecutionManager,
} from '../services/tsSandboxEngine';
import {
  CoalescedCanvasProjectCoordinator,
  CoordinatorSubagentDispatcher,
} from '../services/subagentDelegation';
import { MultiAgentScheduler } from '../services/canvasConcurrencyEngine';
import {
  CanvasSessionRunners,
  CANVAS_RUNNER_HIGH_CONCURRENCY_MAX,
  type CanvasRunnerRuntime,
} from '../components/agent/canvasSessionRunners';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import { createCreativeWorkbenchTools } from '../services/creativeAgentTools';
import { resolveToolApproval, toolApprovalFor } from '../services/agentToolPolicy';
import {
  executeScriptableModelAdapter,
  MODEL_ADAPTER_SCHEMA,
  sharedModelAdapterRegistry,
  type ScriptableModelAdapterSpec,
} from '../services/scriptableModelAdapter';
import { sharedAssetPartitionStore } from '../services/agentAssetLineage';
import { AgentChatPageSidebar } from '../components/agent/AgentChatPageSidebar';
import {
  invokeCompanionViaBridge,
  invokeCompanionViaPort,
  syncTwoWayWithExtensionBridge,
} from '../services/companionExtensionClient';
import { createExtensionBridge } from '../services/extensionBridge';
import { AgentAssetInboxStore } from '../agent/agent-inbox-watcher.js';
import {
  CompanionNativeHandler,
  decodeNativeFrames,
  encodeNativeFrame,
  validateSafeCompatFfmpegArgs,
} from '../agent/companion-native-host.js';
import { CreativeHostBridge } from '../agent/creative-host-bridge.js';
import {
  listJianyingDrafts,
  parseJianyingDraftContent,
  readJianyingDraftById,
} from '../agent/jianying-draft-reader.js';
import {
  ExtensionBridgeSyncHub,
  registerBridgeHeartbeatHandlers,
} from '../extension/background/bridge-heartbeat.js';
import { registerCompanionBridgeHandlers } from '../extension/background/companion-bridge.js';

const SYNTHETIC_SECRET = ['sk', 'live_redteam_998877665544332211'].join('-');

afterEach(() => {
  sharedAssetPartitionStore.clear();
});

describe('1. Lossless Memory Optimizer (10x+ Footprint Reduction)', () => {
  it('reconstructs exact revisions via StructuralDeltaHistory with >10x fewer stored entries', () => {
    const initialNodes = Array.from({ length: 120 }, (_, i) => ({
      id: `n_${i}`,
      title: `Shot ${i}`,
      x: i * 10,
    }));
    const history = new StructuralDeltaHistory(initialNodes, []);

    for (let step = 0; step < 60; step++) {
      const target = `n_${step % 120}`;
      history.applyPatch({
        upsertNodes: [{ id: target, title: `Edited-${step}`, x: step * 100 }],
        label: `edit-${step}`,
      });
      if (step === 10) {
        history.createNamedSnapshot('snap_v10', 'v10');
      }
    }

    const stats = history.getStats();
    expect(stats.estimatedCompressionRatioX).toBeGreaterThan(20);
    const checked = history.restoreNamedSnapshot('snap_v10');
    expect(checked?.nodes.get('n_10')?.title).toBe('Edited-10');
    expect(checked?.nodes.get('n_50')?.title).toBe('Shot 50');
  });

  it('enforces ByteBudgetMediaCache eviction with cold rehydration and TypedArrayBufferPool reuse', async () => {
    const cold = new Map<string, Uint8Array>();
    const cache = new ByteBudgetMediaCache({
      maxHotBytes: 64 * 1024,
      loadCold: async key => cold.get(key) ?? null,
    });
    const a = new Uint8Array(40 * 1024).fill(7);
    const b = new Uint8Array(40 * 1024).fill(9);
    cold.set('k1', a);
    cold.set('k2', b);

    cache.put('k1', a, 'image/png');
    cache.put('k2', b, 'image/png'); // evicts k1 from hot RAM
    expect(cache.getStats().hotBytes).toBeLessThanOrEqual(64 * 1024);
    expect(cache.getStats().evictions).toBeGreaterThanOrEqual(1);

    const hydrated = await cache.get('k1');
    expect(hydrated?.[0]).toBe(7);

    const pool = new TypedArrayBufferPool();
    const buf1 = pool.acquire('u8c', 4096);
    pool.release('u8c', buf1);
    const buf2 = pool.acquire('u8c', 4096);
    expect(buf2.buffer).toBe(buf1.buffer);
    pool.release('u8c', buf2);

    const interner = new FlyweightStringInterner();
    expect(interner.intern('warm amber cinematic')).toBe(interner.intern('warm amber cinematic'));

    const compactor = new MessagePayloadCompactor(256);
    const dataUrl = `data:image/png;base64,${Buffer.alloc(1024, 65).toString('base64')}`;
    const compacted = compactor.compactMessage({ content: [{ type: 'image_url', image_url: { url: dataUrl } }] });
    expect((compacted.content[0] as { image_url: { url: string } }).image_url.url).toMatch(/^iris-ref:\/\//);
    const restored = compactor.rehydrateMessage(compacted);
    expect((restored.content[0] as { image_url: { url: string } }).image_url.url).toBe(dataUrl);
  });
});

describe('2. Progressive ToolSearch, SkillSearch & Model Craft Capability Cards', () => {
  it('ranks relevant 4-layer tools, ToolUseExamples and Chinese Model Craft Cards on demand', () => {
    const repairHit = globalProgressiveRegistry.searchTools('原地局部保真 零漂移 蒙版修补');
    expect(repairHit.tools.length).toBeGreaterThan(0);
    expect(repairHit.tools[0].item.examples.length).toBeGreaterThan(0);
    expect(repairHit.craftCards.some(c => c.item.craftDomain === 'local-zero-drift')).toBe(true);

    const flfHit = globalProgressiveRegistry.searchTools('首尾帧 转场');
    expect(flfHit.craftCards.some(c => c.item.craftDomain === 'first-last-frame')).toBe(true);

    const skillHits = globalProgressiveRegistry.searchSkills('人物替换');
    expect(skillHits.some(s => s.id === 'character-replacement')).toBe(true);
    expect(skillHits[0].recommendedReadCall.tool).toBe('iris_skill_read');

    const activator = new ProgressiveSessionActivator();
    activator.recordToolActivation(repairHit.tools.map(t => t.item.name));
    activator.recordSkillActivation(skillHits.map(s => s.id));
    expect(activator.getSnapshot().searchCalls).toBe(2);
  });

  it('wires iris_tool_search and iris_skill_search into createCreativeWorkbenchTools as read-only tools', async () => {
    const project = createWorkflowProject('渐进检索测试');
    useWorkflowStore.setState({ projects: [project], activeProjectId: project.id });

    expect(toolApprovalFor('iris_tool_search', { query: '白模' })).toEqual({ tier: 'read' });
    expect(toolApprovalFor('iris_skill_search', { query: '抠图' })).toEqual({ tier: 'read' });

    const tools = createCreativeWorkbenchTools({ projectId: project.id });
    const toolSearch = tools.find(t => t.name === 'iris_tool_search')!;
    const skillSearch = tools.find(t => t.name === 'iris_skill_search')!;
    expect(toolSearch).toBeTruthy();
    expect(skillSearch).toBeTruthy();

    const tRes = await toolSearch.execute('tc1', { query: '10-bit 4:2:2 兼容转码' });
    const tData = tRes.details as { ok: boolean; craftCards: Array<{ craftDomain: string }> };
    expect(tData.ok).toBe(true);
    expect(tData.craftCards.some(c => c.craftDomain === 'media-compatibility')).toBe(true);

    const sRes = await skillSearch.execute('tc2', { query: '人物替换' });
    const sData = sRes.details as { ok: boolean; skills: Array<{ id: string }> };
    expect(sData.ok).toBe(true);
    expect(sData.skills.length).toBeGreaterThan(0);
  });
});

describe('3. High-Speed Sandboxed TS Execution Manager, PTC & Harness V3', () => {
  it('runs zero-allocation TypedArray RGBA luma & zero-drift QA at high throughput and blocks arbitrary eval', async () => {
    const w = 256;
    const h = 256;
    const blackFrame = new Uint8ClampedArray(w * h * 4);
    for (let i = 3; i < blackFrame.length; i += 4) blackFrame[i] = 255;

    const luma = analyzeRgbaLumaFast(blackFrame, w, h);
    expect(luma.isLikelyBlackFrame).toBe(true);
    expect(luma.throughputMPixPerSec).toBeGreaterThan(1);

    const candidate = new Uint8ClampedArray(blackFrame);
    const mask = new Uint8Array(w * h);
    mask[0] = 255;
    candidate[0] = 200; // inside mask -> allowed
    const passAudit = auditRgbaZeroDriftFast(blackFrame, candidate, mask, w, h);
    expect(passAudit.zeroDriftPassed).toBe(true);
    expect(passAudit.insideChangedPixels).toBe(1);

    candidate[8] = 180; // pixel 2 outside mask -> drift!
    const failAudit = auditRgbaZeroDriftFast(blackFrame, candidate, mask, w, h);
    expect(failAudit.zeroDriftPassed).toBe(false);
    expect(failAudit.outsideChangedPixels).toBe(1);

    const sandbox = new SandboxedTsExecutionManager();
    const blocked = await sandbox.run({
      pipeline: 'pre_delivery_qa_gate',
      payload: { evalCode: 'process.exit(1)' },
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.error?.code).toBe('SANDBOX_ARBITRARY_CODE_BLOCKED');
  });

  it('compresses 100-item batch audit into 1 LLM turn (PTC) and enforces pre-delivery Self-QA rework loop', async () => {
    const items = Array.from({ length: 100 }, (_, i) => ({
      id: `clip_${i}`,
      kind: 'video',
      filename: `C${String(i).padStart(3, '0')}.MP4`,
      bitDepth: i % 10 === 0 ? 10 : 8,
      chromaSubsampling: i % 10 === 0 ? '4:2:2' : '4:2:0',
      width: 1920,
      height: 1080,
    }));

    const sandbox = new SandboxedTsExecutionManager();
    const batchRes = await sandbox.run({
      pipeline: 'batch_media_compat_audit',
      payload: { items, concurrency: 16 },
    });
    expect(batchRes.ok).toBe(true);
    const batch = batchRes.result as { totalItems: number; llmRoundTripsUsed: number; estimatedRoundTripsSaved: number; aggregated: { incompatibleCount: number } };
    expect(batch.totalItems).toBe(100);
    expect(batch.llmRoundTripsUsed).toBe(1);
    expect(batch.estimatedRoundTripsSaved).toBe(99);
    expect(batch.aggregated.incompatibleCount).toBe(10);

    const qaVerdict = evaluatePreDeliveryQaGate([
      { id: 'shot_ok', kind: 'image', width: 1920, height: 1080, bytes: 500_000, outsideChangedPixels: 0 },
      { id: 'shot_bad', kind: 'video', width: 1921, height: 1080, bitDepth: 10, chromaSubsampling: '4:2:2', blackFrameRatio: 0.95 },
    ]);
    expect(qaVerdict.passed).toBe(false);
    expect(qaVerdict.decision).toBe('force_rework_1_round');
    expect(qaVerdict.failedArtifacts[0].id).toBe('shot_bad');

    // Harness V3 4-state decoupled lifecycle: selective 3-of-10 retry + zero polling
    const lifecycle = new DecoupledTaskLifecycleManager('run_10_shots');
    const dispatch = lifecycle.dispatchBatch(
      Array.from({ length: 10 }, (_, i) => ({ jobId: `shot_${i}`, label: `Shot ${i}`, kind: 'video_gen' as const })),
    );
    expect(dispatch.pollingCallsCount).toBe(0);
    for (let i = 0; i < 7; i++) lifecycle.reportJobCompleted(`shot_${i}`, `art_${i}`);
    for (let i = 7; i < 10; i++) lifecycle.reportJobFailed(`shot_${i}`, 'TIMEOUT', 'timeout');
    const recovery = lifecycle.buildSelectiveRecoveryPlan();
    expect(recovery.preservedSucceededJobIds).toHaveLength(7);
    expect(recovery.retryTargetJobIds).toEqual(['shot_7', 'shot_8', 'shot_9']);

    // Autonomous escalation L1 -> L2 -> L3
    expect(evaluateAutonomousEscalation({
      failureCode: 'CODEC_10BIT_422_UNSUPPORTED',
      consecutiveSameErrorCount: 1,
      attemptedStrategies: [],
      availableFallbackStrategies: ['fallback_local'],
    }).level).toBe('L1_SELF_REPAIR');
    expect(evaluateAutonomousEscalation({
      failureCode: 'PROVIDER_BUSY',
      consecutiveSameErrorCount: 2,
      attemptedStrategies: ['primary'],
      availableFallbackStrategies: ['primary', 'secondary_relay'],
    }).level).toBe('L2_STRATEGY_PIVOT');
    expect(evaluateAutonomousEscalation({
      failureCode: 'SPEND',
      consecutiveSameErrorCount: 0,
      attemptedStrategies: [],
      availableFallbackStrategies: [],
      isHardBoundary: 'SPEND_APPROVAL_REQUIRED',
    }).shouldAskUser).toBe(true);

    // Direct PTC batch helper sanity check
    const ptc = await executeProgrammaticBatch({
      items: [{ id: 'a' }, { id: 'b' }],
      worker: it => it.id.toUpperCase(),
      aggregate: ok => ok.map(o => o.output),
    });
    expect(ptc.aggregated).toEqual(['A', 'B']);
  });
});

describe('4. Coordinator Sub-Agent Delegation & 100-Agent Concurrency Wiring', () => {
  it('commits 100 disjoint sub-agents in 1 coalesced flush with 1-line receipts and blocks deletes headless', async () => {
    const project = createWorkflowProject('百并发画布');
    useWorkflowStore.setState({ projects: [project], activeProjectId: project.id });

    const coordinator = new CoalescedCanvasProjectCoordinator({
      getProject: () => useWorkflowStore.getState().projects.find(p => p.id === project.id)!,
      commitProject: next => useWorkflowStore.getState().updateProject(project.id, next),
      coalesceWindowMs: 0,
    });
    const dispatcher = new CoordinatorSubagentDispatcher({ maxConcurrent: 100, budgetCapUsd: 10 });

    const tasks = Array.from({ length: 100 }, (_, i) => ({
      role: `shot-worker-${i}`,
      intent: `生成镜头 ${i} 节点`,
      maxTier: 'write' as const,
      operations: [{
        type: 'add_node' as const,
        node: {
          id: `sub_node_${i}`,
          type: 'image' as const,
          title: `镜头 ${i}`,
          position: { x: (i % 10) * 360, y: Math.floor(i / 10) * 260 },
          width: 320,
          height: 220,
          metadata: {},
        } as never,
      }],
    }));

    const report = await dispatcher.dispatchBatch({ tasks, projectCoordinator: coordinator });
    expect(report.succeededCount).toBe(100);
    expect(report.failedCount).toBe(0);
    expect(report.collapsedReceipts).toHaveLength(100);
    expect(report.collapsedReceipts[0]).toMatch(/^\[DONE\] shot-worker-0/);
    expect(useWorkflowStore.getState().projects[0].nodes).toHaveLength(100);
    expect(coordinator.getStats().totalFlushes).toBeLessThanOrEqual(4);

    // Fail-closed: sub-agent attempting delete MUST be blocked!
    const deleteReport = await dispatcher.dispatchBatch({
      tasks: [{
        role: 'rogue-deleter',
        intent: '删除全部节点',
        maxTier: 'write',
        operations: [{ type: 'delete_nodes', ids: ['sub_node_0'] } as never],
      }],
      projectCoordinator: coordinator,
    });
    expect(deleteReport.blockedCount).toBe(1);
    expect(deleteReport.results[0].errorCode).toBe('SUBAGENT_POLICY_BLOCKED');

    // Policy check on iris_delegate_subagent itself
    expect(toolApprovalFor('iris_delegate_subagent', { tasks: [{ maxTier: 'read' }] })).toEqual({ tier: 'read' });
    expect(toolApprovalFor('iris_delegate_subagent', {
      tasks: [{ operations: [{ type: 'delete_nodes', ids: ['n1'] }] }],
    }).hardGate).toBe('delete');
  });

  it('scales CanvasSessionRunners up to 100 concurrent agents via MultiAgentScheduler + shared atomic budget', async () => {
    expect(CANVAS_RUNNER_HIGH_CONCURRENCY_MAX).toBe(100);
    const scheduler = new MultiAgentScheduler({ maxConcurrent: 20, budgetCapUsd: 5.0 });
    let peakActive = 0;
    let currentActive = 0;

    const runners = new CanvasSessionRunners({
      projectId: 'p-100',
      maxConcurrent: 20,
      scheduler,
      connect: async ({ session }) => {
        const sid = session === 'new' ? `s_${Math.random().toString(36).slice(2, 8)}` : session.id;
        const runtime: CanvasRunnerRuntime = {
          subscribe: () => () => undefined,
          send: async () => {
            currentActive++;
            if (currentActive > peakActive) peakActive = currentActive;
            await new Promise(r => setTimeout(r, 8));
            currentActive--;
          },
          cancel: () => undefined,
          snapshot: async () => ({ sessionId: sid, messages: [] }),
          close: async () => undefined,
        };
        return runtime;
      },
      storage: null,
    });

    for (let i = 0; i < 12; i++) {
      runners.enqueue({ id: `req_${i}`, cardNodeId: `card_${i}`, text: `任务 ${i}`, estimatedCostUsd: 0.25 });
    }
    await new Promise(r => setTimeout(r, 120));

    expect(peakActive).toBeGreaterThan(2);
    expect(runners.list().every(s => s.phase === 'done')).toBe(true);
    expect(scheduler.getBudgetSnapshot().spentUsd).toBe(3);
  });
});

describe('5. Web + Extension <-> Local Companion Sync & Resolve/AE/Jianying Host Bridges', () => {
  it('parses Jianying drafts strictly read-only with path redaction and rejects write dispatch', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-jy-'));
    const draftDir = path.join(tmpRoot, 'demo_draft_01');
    fs.mkdirSync(draftDir, { recursive: true });
    fs.writeFileSync(path.join(draftDir, 'draft_meta_info.json'), JSON.stringify({
      draft_id: 'demo_draft_01',
      draft_name: '咖啡短片剪辑',
      tm_duration: 15_000_000,
    }));
    fs.writeFileSync(path.join(draftDir, 'draft_content.json'), JSON.stringify({
      id: 'demo_draft_01',
      fps: 30,
      duration: 15_000_000,
      canvas_config: { width: 1920, height: 1080 },
      materials: {
        videos: [{ id: 'm1', material_name: 'A001.MP4', path: 'C:\\Users\\secret\\A001.MP4', width: 1920, height: 1080, duration: 5_000_000 }],
      },
      tracks: [{
        id: 't1',
        type: 'video',
        segments: [{ id: 's1', material_id: 'm1', target_timerange: { start: 0, duration: 5_000_000 }, source_timerange: { start: 0, duration: 5_000_000 } }],
      }],
    }));

    const listed = listJianyingDrafts({ roots: [tmpRoot] });
    expect(listed.readOnly).toBe(true);
    expect(listed.drafts).toHaveLength(1);
    expect(listed.drafts[0].draftName).toBe('咖啡短片剪辑');

    const detail = readJianyingDraftById('demo_draft_01', { roots: [tmpRoot] });
    expect(detail.readOnly).toBe(true);
    expect(detail.width).toBe(1920);
    expect(detail.tracks[0].segments[0].mediaRef).toBe('[local:A001.MP4]');
    expect(JSON.stringify(detail)).not.toContain('C:\\Users\\secret');

    // Path traversal blocked
    expect(() => readJianyingDraftById('../etc/passwd', { roots: [tmpRoot] })).toThrow();

    // Pure parse smoke check
    const pure = parseJianyingDraftContent({ fps: 24, duration: 2_000_000, tracks: [] });
    expect(pure.durationSec).toBe(2);

    // CreativeHostBridge enforces READ_ONLY_HOST on Jianying, allows official Resolve Media Pool import
    const hostBridge = new CreativeHostBridge();
    hostBridge.heartbeat({ host: 'jianying', documentId: 'demo_draft_01', documentName: '咖啡短片剪辑' });
    expect(() => hostBridge.dispatchAction({
      host: 'jianying',
      action: 'import_media_pool_candidate',
      expectedDocumentId: 'demo_draft_01',
    })).toThrow(/只读/);

    hostBridge.heartbeat({ host: 'resolve', documentId: 'proj_res_1', documentName: 'TVC' });
    const queued = hostBridge.dispatchAction({
      host: 'resolve',
      action: 'import_media_pool_candidate',
      expectedDocumentId: 'proj_res_1',
    });
    expect(queued.action.status).toBe('queued');
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('synchronizes Web <-> Extension <-> Companion two-way with framing, inbox scan, and pure-web fallback', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-inbox-'));
    fs.writeFileSync(path.join(tmpDir, 'codex_render.png'), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]));
    fs.writeFileSync(path.join(tmpDir, 'codex_render.png.meta.json'), JSON.stringify({
      projectId: 'proj_sync',
      origin: 'codex',
      prompt: 'warm amber portrait',
    }));

    const inboxStore = new AgentAssetInboxStore({ inboxDir: tmpDir });
    const hostBridge = new CreativeHostBridge();
    hostBridge.heartbeat({ host: 'after-effects', documentId: 'ae_comp_1', documentName: 'MainComp' });
    const nativeHandler = new CompanionNativeHandler({ inboxStore, hostBridge });

    // Chrome Native Messaging 4-byte LE frame roundtrip
    const frame = encodeNativeFrame({ requestId: 'r1', type: 'companion.invoke', action: 'companion.ping' });
    const decoded = decodeNativeFrames(frame);
    expect(decoded.messages).toHaveLength(1);

    // FFmpeg allowlist rejects shell injection & non-yuv420p
    expect(validateSafeCompatFfmpegArgs(['-i', 'a.mov', '-pix_fmt', 'yuv420p', 'out.mp4']).ok).toBe(true);
    expect(validateSafeCompatFfmpegArgs(['-i', 'a.mov;rm -rf /', '-pix_fmt', 'yuv420p']).ok).toBe(false);

    // Scan drop folder via Companion
    const scanRes = await nativeHandler.handleMessage({
      requestId: 'r2',
      type: 'companion.invoke',
      action: 'inbox.scan',
      payload: { projectId: 'proj_sync' },
    });
    expect(scanRes.ok).toBe(true);
    expect((scanRes.result as { ingested: unknown[] }).ingested).toHaveLength(1);

    // Extension Two-Way Sync Hub merges Web assets + Companion inbox assets + live AE host!
    const memStorage = new Map<string, unknown>();
    const syncHub = new ExtensionBridgeSyncHub({
      storage: {
        get: async key => ({ [key]: memStorage.get(key) }),
        set: async items => { for (const [k, v] of Object.entries(items)) memStorage.set(k, v); },
      },
      invokeCompanion: async (action, payload) => {
        const res = await nativeHandler.handleMessage({ requestId: 'sync', type: 'companion.invoke', action, payload });
        if (!res.ok) throw new Error(res.error?.message || 'fail');
        return res.result;
      },
    });

    const handlers = new Map<string, (msg: unknown, ctx: unknown) => Promise<unknown>>();
    const onWebMessage = (type: string, fn: (msg: unknown, ctx: unknown) => Promise<unknown>) => handlers.set(type, fn);
    registerBridgeHeartbeatHandlers(onWebMessage, syncHub);
    registerCompanionBridgeHandlers(onWebMessage, {
      createNativeSession: () => ({
        request: async req => ({ ok: true, result: (await nativeHandler.handleMessage(req)).result }),
        disconnect: () => undefined,
      }),
    });

    // Mock paired ExtensionBridge connecting Web client to Extension handlers
    const webBridge = createExtensionBridge({
      extensionIds: ['gjfggdmfhdlklpimckjgeolgfoanfaka'],
      runtime: {
        connect: () => {
          let onMsg: ((m: Record<string, unknown>) => void) | null = null;
          return {
            onMessage: { addListener: fn => { onMsg = fn as never; } },
            onDisconnect: { addListener: () => undefined },
            disconnect: () => undefined,
            postMessage: msg => {
              const m = msg as Record<string, unknown>;
              if (m.type === 'hello') {
                setTimeout(() => onMsg?.({
                  type: 'hello.result',
                  status: 'approved',
                  extensionVersion: '2.0.0',
                  capabilities: ['companion.native.bridge', 'bridge.two_way_sync', 'bridge.creative_hosts'],
                }), 0);
                return;
              }
              const handler = handlers.get(String(m.type));
              if (handler) {
                void handler(m, { origin: 'https://iris.avabbbb.com' }).then(
                  result => onMsg?.({ replyTo: m.id, ok: true, result }),
                  err => onMsg?.({ replyTo: m.id, ok: false, error: String(err) }),
                );
              }
            },
          };
        },
      },
    });
    await webBridge.connect();

    const syncRes = await syncTwoWayWithExtensionBridge(webBridge, {
      projectId: 'proj_sync',
      localAssets: [{
        assetId: 'chat_out_1',
        partition: 'agent',
        origin: 'chat',
        projectId: 'proj_sync',
        kind: 'image',
        filename: 'chat_storyboard.png',
        sha256: 'aaaa1111bbbb2222cccc3333dddd4444',
        createdAt: new Date().toISOString(),
      }],
    });
    expect(syncRes.ok).toBe(true);
    expect(syncRes.result?.companionOnline).toBe(true);
    expect(syncRes.result?.hosts.some(h => h.host === 'after-effects')).toBe(true);
    expect(syncRes.result?.assets.length).toBe(2); // 1 from Web Chat + 1 from Companion Codex inbox!

    const pingViaBridge = await invokeCompanionViaBridge<{ transport: string }>(webBridge, 'companion.ping');
    expect(pingViaBridge.ok).toBe(true);
    expect(pingViaBridge.result?.transport).toBe('native-messaging-stdio');

    // Pure-web fallback when no extension installed
    const offlineRes = await invokeCompanionViaPort(null, 'companion.ping');
    expect(offlineRes.ok).toBe(false);
    expect(offlineRes.mode).toBe('pure-web-unavailable');

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});

describe('6. Reactive Agent Assets Sidebar & Live Scriptable Model Adapter Execution', () => {
  it('lights up AgentChatPageSidebar with live synced Agent Assets while keeping empty state intact', () => {
    const project = { id: 'p_live', title: '广告片', nodes: [], updatedAt: new Date().toISOString() } as never;
    const probe = vi.fn(async () => ({ bridgeOnline: false, hosts: [] }));

    const { rerender } = render(
      React.createElement(AgentChatPageSidebar, {
        language: 'zho',
        project,
        userApiKeys: [],
        onOpenSettings: () => undefined,
        onOpenCanvas: () => undefined,
        onOpenConnections: () => undefined,
        probeBridge: probe,
      }),
    );
    // Empty state matches topViewSwitch contract
    expect(screen.getByTestId('chat-side-assets').textContent).toContain('尚未接入');

    // Ingest an Agent Asset from Codex / Chat -> sidebar immediately reflects real synced data
    act(() => {
      sharedAssetPartitionStore.ingest({
        projectId: 'p_live',
        partition: 'agent',
        origin: 'codex',
        kind: 'image',
        filename: 'hero_keyframe_v2.png',
        sha256: '99887766554433221100aabbccddeeff',
      });
    });

    rerender(
      React.createElement(AgentChatPageSidebar, {
        language: 'zho',
        project,
        userApiKeys: [],
        onOpenSettings: () => undefined,
        onOpenCanvas: () => undefined,
        onOpenConnections: () => undefined,
        probeBridge: probe,
      }),
    );
    expect(screen.getByTestId('chat-side-assets').textContent).toMatch(/已汇聚 1 件 Agent( \/ BYOA)? 产物/);
    expect(screen.getByTestId('chat-side-assets').textContent).toContain('hero_keyframe_v2.png');
  });

  it('executes iris.adapter/1 live with spend hard-gate, secretRef isolation, and async polling', async () => {
    const spec: ScriptableModelAdapterSpec = {
      schemaVersion: MODEL_ADAPTER_SCHEMA,
      id: 'relay-seedance-video',
      name: 'Custom Seedance Video Relay',
      modelId: 'seedance-pro-v2',
      capabilities: ['i2v', 'first-last-frame'],
      secretRef: 'vault:relay_key_01',
      endpointUrl: 'https://relay.example.com/v1/videos',
      headers: { Authorization: 'Bearer {{secret}}' },
      bodyTemplate: {
        model: '{{modelId}}',
        prompt: '{{prompt}}',
        first_frame: '{{firstFrameUrl}}',
      },
      responseMapping: {
        taskIdPath: 'data.task_id',
        statusPath: 'data.status',
        outputUrlPath: 'data.video_url',
        errorPath: 'error.message',
      },
      poll: {
        endpointTemplate: 'https://relay.example.com/v1/tasks/{{taskId}}',
        doneValues: ['succeeded'],
        failedValues: ['failed'],
      },
    };

    // 1. Registry persists valid spec, rejects spec with embedded raw secret
    expect(sharedModelAdapterRegistry.register(spec).ok).toBe(true);
    expect(sharedModelAdapterRegistry.register({
      ...spec,
      id: 'bad-secret',
      headers: { Authorization: `Bearer ${SYNTHETIC_SECRET}` },
    }).ok).toBe(false);

    // 2. Spend hard gate blocks unapproved execution!
    const denied = await executeScriptableModelAdapter(
      spec,
      { prompt: 'cinematic coffee pour' },
      { spendApproved: false, resolveSecret: () => SYNTHETIC_SECRET },
    );
    expect(denied.ok).toBe(false);
    expect(denied.error?.code).toBe('SPEND_APPROVAL_REQUIRED');

    // 3. Policy check confirms execute_model_adapter triggers spend hard gate even in yolo mode
    const approval = resolveToolApproval({
      mode: 'yolo',
      tool: 'iris_media_compatibility',
      decision: toolApprovalFor('iris_media_compatibility', { action: 'execute_model_adapter' }),
      spendCovered: false,
    });
    expect(approval.action).toBe('prompt');

    // 4. Approved execution resolves secretRef at runtime and completes async polling
    let calls = 0;
    const mockFetch = vi.fn(async (url: string, init?: RequestInit) => {
      calls++;
      expect((init?.headers as Record<string, string>)?.Authorization).toBe(`Bearer ${SYNTHETIC_SECRET}`);
      if (calls === 1) {
        return new Response(JSON.stringify({ data: { task_id: 'job_42', status: 'running' } }), { status: 200 });
      }
      expect(url).toBe('https://relay.example.com/v1/tasks/job_42');
      return new Response(JSON.stringify({ data: { task_id: 'job_42', status: 'succeeded', video_url: 'https://cdn.example.com/out.mp4' } }), { status: 200 });
    });

    const liveRes = await executeScriptableModelAdapter(
      spec,
      { prompt: 'cinematic coffee pour', firstFrameUrl: 'https://cdn.example.com/f0.png' },
      {
        spendApproved: true,
        resolveSecret: ref => (ref === 'vault:relay_key_01' ? SYNTHETIC_SECRET : null),
        fetchImpl: mockFetch as unknown as typeof fetch,
        pollIntervalMs: 0,
      },
    );
    expect(liveRes.ok).toBe(true);
    expect(liveRes.outputUrl).toBe('https://cdn.example.com/out.mp4');
    expect(liveRes.pollAttempts).toBe(1);
    expect(JSON.stringify(liveRes)).not.toContain(SYNTHETIC_SECRET);
  });
});
