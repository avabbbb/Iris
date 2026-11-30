import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  buildEvenDimensionFix,
  repairTrailingCommasJson,
  sniffFileFormat,
  triageAssetBatch,
} from '../services/assetTriage';
import {
  buildGovernedContextPrompt,
  createInMemoryMemoryBackend,
  createMemoryTool,
} from '../services/agentProjectMemory';
import { formatVisualRegionDirective } from '../stores/useAgentGroupInboxStore';
import { runZeroKeyOnboardingTask, ZERO_KEY_TASKS } from '../services/zeroKeyOnboardingRunner';
import { WorkflowStartScreen } from '../components/workflow/WorkflowStartScreen';
import { CodeProjectCardSurface } from '../components/workflow/CodeProjectCardNode';
import { MediaPreviewModal } from '../components/workflow/MediaPreviewModal';
import { createWorkflowNode } from '../components/workflow/constants';
import {
  CodeProjectExportCancelled,
  findNonOverlappingSlot,
  renderCodeProjectToMp4,
  resolveCodeProjectExportSize,
} from '../services/codeProjectExport';
import { BROWSER_DEFAULT_SYSTEM_PROMPT } from '../services/browserAgentKernel';
import {
  assertSafeSandboxAttr,
  buildEditableMotionHtml,
  buildSandboxedSrcdoc,
  CODE_PROJECT_IFRAME_SANDBOX,
  commitCodeProjectRevision,
  createCodeProject,
  createStarterCodeProjectState,
  diffCodeProjectRevisions,
  rollbackCodeProjectRevision,
  verifySeekToFrameContract,
} from '../services/codeProject';
import {
  applyMaskedCompositeBackAndDiff,
  buildEdgeCheckStripRgba,
  buildFeatheredMaskRgba,
  compositeForegroundRgba,
  cutoutUniformBackdropRgba,
  repairMaskedRegionRgba,
  type RgbaImage,
} from '../services/localImageProcessing';
import { CanvasAgentCoordinatorBar } from '../components/workflow/CanvasAgentCoordinatorBar';
import { WorkflowQuickToggles } from '../components/workflow/WorkflowQuickToggles';
import { useCanvasAgentStore } from '../stores/useCanvasAgentStore';
import {
  buildVideoShotBreakdownManifest,
  formatShotKeyframeFileName,
  selectRepresentativeTimeForShot,
} from '../services/videoShotBreakdown';
import { toolApprovalFor } from '../services/agentToolPolicy';
import { createCreativeWorkbenchTools } from '../services/creativeAgentTools';
import { useWorkflowStore } from '../components/workflow/store';

function makeSolidImage(w: number, h: number, rgba: [number, number, number, number]): RgbaImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = rgba[0];
    data[i * 4 + 1] = rgba[1];
    data[i * 4 + 2] = rgba[2];
    data[i * 4 + 3] = rgba[3];
  }
  return { width: w, height: h, data };
}

function makeMinimalPngBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  bytes.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8); // IHDR
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return bytes;
}

describe('Creative Workbench H1-H7 deterministic engines', () => {
  it('H1: detects exact hard cuts and selects settled non-black representative keyframes', () => {
    const deltas = [
      { timeSec: 0.5, delta: 0.02 },
      { timeSec: 2.0, delta: 0.03 },
      { timeSec: 4.0, delta: 0.95 },
      { timeSec: 6.0, delta: 0.01 },
      { timeSec: 8.0, delta: 0.88 },
      { timeSec: 10.0, delta: 0.04 },
      { timeSec: 12.0, delta: 0.56 },
      { timeSec: 14.0, delta: 0.01 },
    ];
    const candidates = [
      { timeSec: 0.5, meanLuma: 0.01, detailScore: 0.1, motionDelta: 0.4 },
      { timeSec: 3.6, meanLuma: 0.25, detailScore: 0.92, motionDelta: 0.01 },
    ];
    const manifest = buildVideoShotBreakdownManifest({
      sourceName: 'h1_sample_16s.mp4',
      durationSec: 16,
      fps: 30,
      deltas,
      candidates,
      detectionOptions: { threshold: 0.28, minSegmentSec: 1.0 },
    });
    expect(manifest.hardCutTimesSec).toEqual([4, 8, 12]);
    expect(manifest.shots).toHaveLength(4);
    expect(manifest.shots[0].representativeTimeSec).toBe(3.6);
    expect(manifest.shots[0].keyframeFileName).toBe('shot_01_03s60.png');
    expect(manifest.maxNonCutDelta).toBeLessThan(0.05);
    expect(formatShotKeyframeFileName(2, 6.0)).toBe('shot_02_06s00.png');
    expect(selectRepresentativeTimeForShot({ index: 1, startSec: 0, endSec: 4, durationSec: 4, confidence: 1 }, candidates)).toBe(3.6);
  });

  it('H2: cuts out uniform studio backdrop, preserves interior subject color, and composites with edgecheck', () => {
    // 64x64 light-gray studio backdrop [180,182,184] with dark-suit subject in center + light-gray shirt pocket inside subject!
    const studio = makeSolidImage(64, 64, [180, 182, 184, 255]);
    for (let y = 14; y < 64; y++) {
      for (let x = 20; x < 44; x++) {
        const o = (y * 64 + x) * 4;
        studio.data[o] = 36;
        studio.data[o + 1] = 40;
        studio.data[o + 2] = 48;
      }
    }
    // Interior shirt patch with exact backdrop color — border flood-fill MUST protect it!
    for (let y = 30; y < 40; y++) {
      for (let x = 29; x < 35; x++) {
        const o = (y * 64 + x) * 4;
        studio.data[o] = 180;
        studio.data[o + 1] = 182;
        studio.data[o + 2] = 184;
      }
    }

    const cutoutRes = cutoutUniformBackdropRgba(studio, { bgThreshold: 24, featherPx: 1 });
    expect(cutoutRes.cutout.data[3]).toBe(0); // corner is transparent
    const interiorIdx = (35 * 64 + 32) * 4;
    expect(cutoutRes.cutout.data[interiorIdx + 3]).toBe(255); // interior shirt protected!
    expect(cutoutRes.stats.foregroundRatio).toBeGreaterThan(0.2);

    const bg = makeSolidImage(96, 64, [210, 195, 175, 255]);
    const comp = compositeForegroundRgba(bg, cutoutRes.cutout, {
      centerX: 0.7,
      bottomY: 1.0,
      heightRatio: 0.85,
      lightDirection: 'left',
    });
    expect(comp.composite.width).toBe(96);
    expect(comp.composite.height).toBe(64);
    expect(comp.edgeCheck.width).toBe(64 * 3);
  });

  it('H3: generates feathered polygon mask and mathematically locks outside-mask pixels to zero diff', () => {
    const source = makeSolidImage(60, 60, [100, 110, 120, 255]);
    // Simulate a drifting generative editor that modifies EVERY pixel across the whole image
    const driftedEdit = makeSolidImage(60, 60, [220, 40, 40, 255]);
    const mask = buildFeatheredMaskRgba(60, 60, [
      { kind: 'polygon', points: [{ x: 0.4, y: 0.5 }, { x: 0.6, y: 0.5 }, { x: 0.6, y: 0.9 }, { x: 0.4, y: 0.9 }] },
    ], { featherPx: 3 });

    const result = applyMaskedCompositeBackAndDiff(source, driftedEdit, mask);
    expect(result.audit.outsideChangedPixels).toBe(0);
    expect(result.audit.outsideMaxChannelDiff).toBe(0);
    expect(result.audit.changedPixels).toBeGreaterThan(0);
    expect(result.audit.changedPixels).toBeLessThan(result.audit.totalPixels * 0.15);
    // Face area (top center x=30, y=10) must be byte-identical to source
    const faceOff = (10 * 60 + 30) * 4;
    expect([...result.repaired.data.slice(faceOff, faceOff + 4)]).toEqual([100, 110, 120, 255]);
  });

  it('H4 & H7: detects empty, duplicate, mislabeled magic bytes, low-res, truncated MP4, odd H.264 dims, and repairs trailing-comma JSON', async () => {
    const validPng = makeMinimalPngBytes(1024, 1024);
    const tinyPng = makeMinimalPngBytes(48, 27);
    const oddPng = makeMinimalPngBytes(1081, 721);
    const truncatedMp4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0, 0, 0, 0]);
    const badJson = new TextEncoder().encode('{\n  "fps": 30,\n  "clips": ["a.mp4",],\n}');

    expect(sniffFileFormat(validPng, 'fake.mp4').format).toBe('png');
    expect(sniffFileFormat(truncatedMp4, 'clip.mp4').isTruncated).toBe(true);
    expect(buildEvenDimensionFix(1081, 721).ffmpegFilter).toBe('pad=ceil(iw/2)*2:ceil(ih/2)*2');

    const jsonFix = repairTrailingCommasJson(new TextDecoder().decode(badJson));
    expect(jsonFix.valid).toBe(true);
    expect(jsonFix.changed).toBe(true);
    expect(JSON.parse(jsonFix.repaired)).toEqual({ fps: 30, clips: ['a.mp4'] });

    const manifest = await triageAssetBatch([
      { path: 'IMG_01.png', bytes: validPng },
      { path: 'IMG_01_copy.png', bytes: validPng },
      { path: 'empty.mp4', bytes: new Uint8Array(0) },
      { path: 'fake_clip.mp4', bytes: makeMinimalPngBytes(256, 256) },
      { path: 'tiny.png', bytes: tinyPng },
      { path: 'trunc.mp4', bytes: truncatedMp4 },
      { path: 'odd_bg.png', bytes: oddPng },
      { path: 'config.json', bytes: badJson },
    ]);

    expect(manifest.summary.totalFiles).toBe(8);
    expect(manifest.summary.duplicatesFound).toBe(1);
    expect(manifest.summary.quarantinedFiles).toBe(5);
    expect(manifest.summary.repairedFiles).toBe(2); // odd_bg.png + config.json
    expect(manifest.summary.validFiles).toBe(1);
    expect(manifest.assets.find(a => a.fileName === 'config.json')?.repairedJsonText).toBeTruthy();
    expect(manifest.assets.find(a => a.fileName === 'odd_bg.png')?.ffmpegNormalizeFilter).toBe('pad=ceil(iw/2)*2:ceil(ih/2)*2');
  });

  it('H5 & H6: enforces strict sandbox="allow-scripts", verifies seekToFrame, diffs 3 revisions, and rolls back losslessly', async () => {
    expect(CODE_PROJECT_IFRAME_SANDBOX).toBe('allow-scripts');
    expect(() => assertSafeSandboxAttr('allow-scripts')).not.toThrow();
    expect(() => assertSafeSandboxAttr('allow-scripts allow-same-origin')).toThrow(/SECURITY VIOLATION/);

    const v1Html = buildEditableMotionHtml({ width: 1920, height: 1080, fps: 30, durationSec: 10, bgColor: '#141518', headline: 'Iris v1' });
    expect(verifySeekToFrameContract(v1Html).valid).toBe(true);
    expect(buildSandboxedSrcdoc(v1Html)).toContain('iris:seekToFrame');

    const cp1 = await createCodeProject({
      id: 'cp-test',
      title: 'Iris Launch Motion',
      html: v1Html,
      params: { width: 1920, height: 1080, fps: 30, durationSec: 10, bgColor: '#141518', headline: 'Iris v1' },
    });
    const v2Html = buildEditableMotionHtml({ width: 1920, height: 1080, fps: 30, durationSec: 10, bgColor: '#F7F5F0', headline: '像专业团队一样创作' });
    const { next: cp2, diff: diff12 } = await commitCodeProjectRevision(cp1, {
      html: v2Html,
      params: { bgColor: '#F7F5F0', headline: '像专业团队一样创作' },
      summary: '切换暖米白编辑风与主标题',
    });
    expect(diff12.paramChanges.map(c => c.key)).toEqual(['bgColor', 'headline']);

    const v3Html = buildEditableMotionHtml({ width: 1920, height: 1080, fps: 30, durationSec: 11, bgColor: '#F7F5F0', headline: '像专业团队一样创作' });
    const { next: cp3 } = await commitCodeProjectRevision(cp2, {
      html: v3Html,
      params: { durationSec: 11 },
      summary: '片尾延长 1 秒',
    });
    expect(cp3.revisions).toHaveLength(3);
    const diff13 = diffCodeProjectRevisions(cp3.revisions[0], cp3.revisions[2]);
    expect(diff13.canRollbackLosslessly).toBe(true);
    expect(diff13.paramChanges.some(c => c.key === 'durationSec' && c.after === 11)).toBe(true);

    const { next: rolledBack } = rollbackCodeProjectRevision(cp3, 1);
    expect(rolledBack.currentVersion).toBe(1);
    expect(rolledBack.revisions).toHaveLength(3); // non-destructive!

    // Starter template for instant zero-API-key Canvas double-click creation
    const starter = createStarterCodeProjectState('starter-1', 'zho');
    expect(starter.currentVersion).toBe(1);
    expect(starter.revisions).toHaveLength(1);
    expect(verifySeekToFrameContract(starter.revisions[0].html).valid).toBe(true);
    expect(starter.revisions[0].sha256).toMatch(/^fnv-[0-9a-f]{16}$/);
  });

  it('Security policy & Built-in Agent tools enforce exact read/write tiers and execute cleanly over WorkflowStore', async () => {
    expect(toolApprovalFor('iris_asset_triage', {}).tier).toBe('read');
    expect(toolApprovalFor('iris_code_project', { action: 'diff' }).tier).toBe('read');
    expect(toolApprovalFor('iris_code_project', { action: 'create' }).tier).toBe('write');
    expect(toolApprovalFor('iris_workflow_history', { action: 'list_snapshots' }).tier).toBe('read');
    expect(toolApprovalFor('iris_workflow_history', { action: 'undo' }).tier).toBe('write');
    expect(toolApprovalFor('iris_video_shot_breakdown', {}).tier).toBe('write');
    expect(toolApprovalFor('iris_local_cutout_composite', {}).tier).toBe('write');
    expect(toolApprovalFor('iris_localized_repair_qa', {}).tier).toBe('write');

    const projectId = useWorkflowStore.getState().createProject('Creative Tool Smoke');
    const tools = createCreativeWorkbenchTools({ projectId });
    const cpTool = tools.find(t => t.name === 'iris_code_project')!;
    const histTool = tools.find(t => t.name === 'iris_workflow_history')!;

    const created = await cpTool.execute('call-1', { action: 'create', title: 'Smoke Motion', params: { headline: 'Hello Iris' } });
    const createdData = created.details as { ok: boolean; nodeId: string; version: number };
    expect(createdData.ok).toBe(true);
    expect(createdData.version).toBe(1);

    await histTool.execute('call-2', { action: 'create_snapshot', name: 'After v1' });
    await cpTool.execute('call-3', { action: 'revise', nodeId: createdData.nodeId, params: { headline: 'Hello Iris v2' }, summary: 'Update headline' });
    const diffRes = await cpTool.execute('call-4', { action: 'diff', nodeId: createdData.nodeId, fromVersion: 1, toVersion: 2 });
    expect((diffRes.details as { diff: { htmlChanged: boolean } }).diff.htmlChanged).toBe(true);

    const snaps = await histTool.execute('call-5', { action: 'list_snapshots' });
    expect((snaps.details as { snapshots: unknown[] }).snapshots.length).toBeGreaterThanOrEqual(1);
    await histTool.execute('call-6', { action: 'undo' });
    const afterUndo = useWorkflowStore.getState().projects.find(p => p.id === projectId)!;
    const nodeAfterUndo = afterUndo.nodes.find(n => n.id === createdData.nodeId);
    expect(nodeAfterUndo?.metadata.codeProject?.currentVersion).toBe(1);
  });

  it('H8: enforces 6-tier Context Governance conflict resolution and USER_NORM_PROTECTED write boundary', async () => {
    const backend = createInMemoryMemoryBackend();
    const userNorm = await backend.addPersonal({
      text: '平时偏爱冷色调电影感，默认深色主题',
      author: 'user',
      status: 'active',
    }, { caller: 'user' });
    expect(userNorm.ok).toBe(true);
    if (!userNorm.ok) return;

    await backend.addPersonal({
      text: 'Agent 自动学到的习惯：16:9 横屏输出',
      author: 'agent',
      status: 'active',
    }, { caller: 'agent' });
    await backend.addPersonal({
      text: '待确认偏好：绝不提前泄露到上下文',
      author: 'agent',
      status: 'pending',
    }, { caller: 'agent' });
    await backend.add('p-client', {
      text: '本项目客户明确要求暖色调与浅色亮底',
      author: 'user',
      status: 'active',
    }, { caller: 'user' });

    const compiled = buildGovernedContextPrompt({
      currentTask: '这一条竖屏短视频改为 9:16 比例',
      project: await backend.list('p-client'),
      personal: await backend.listPersonal!(),
    });

    expect(compiled.counts.pendingExcluded).toBe(1);
    expect(compiled.prompt).not.toContain('绝不提前泄露到上下文');
    expect(compiled.prompt.indexOf('Priority 3')).toBeLessThan(compiled.prompt.indexOf('Priority 4'));
    expect(compiled.prompt.indexOf('Priority 4')).toBeLessThan(compiled.prompt.indexOf('Priority 5'));
    expect(compiled.conflicts.some(c => c.axis === 'color_tone' && c.winnerTier === 3 && c.overriddenTier === 4)).toBe(true);
    expect(compiled.conflicts.some(c => c.axis === 'aspect_ratio' && c.winnerTier === 2)).toBe(true);

    // Agent tool cannot overwrite or delete user-authored norm; agent-added personal defaults to pending
    const tool = createMemoryTool({ projectId: 'p-client', backend });
    const ow = await tool.execute('c-ow', { action: 'add', scope: 'personal', text: '平时偏爱冷色调电影感，默认深色主题' } as never, undefined as never);
    expect((ow.details as { code?: string }).code).toBe('USER_NORM_PROTECTED');
    const del = await tool.execute('c-del', { action: 'delete', scope: 'personal', id: userNorm.entry.id } as never, undefined as never);
    expect((del.details as { code?: string }).code).toBe('USER_NORM_PROTECTED');

    const proposal = await tool.execute('c-prop', { action: 'add', scope: 'personal', text: 'Agent 观察到喜欢 480p 预演' } as never, undefined as never);
    expect((proposal.details as { status?: string; author?: string }).status).toBe('pending');
    expect((proposal.details as { author?: string }).author).toBe('agent');
  });

  it('H9: formats exact Canvas visual region directives for Agent handoff and validates zero-drift mask region', () => {
    const directive = formatVisualRegionDirective({
      nodeId: 'img-99',
      nodeTitle: '领带特写',
      region: { x: 0.41, y: 0.58, w: 0.14, h: 0.36 },
    });
    expect(directive).toContain('[iris:region nodeId="img-99" title="领带特写" x=0.410 y=0.580 w=0.140 h=0.360 featherPx=4]');
    expect(directive).toContain('iris_localized_repair_qa');

    const src = makeSolidImage(50, 50, [90, 95, 100, 255]);
    const drift = makeSolidImage(50, 50, [250, 20, 20, 255]);
    const mask = buildFeatheredMaskRgba(50, 50, [{ kind: 'box', x: 0.41, y: 0.58, width: 0.14, height: 0.36 }], { featherPx: 2 });
    const out = applyMaskedCompositeBackAndDiff(src, drift, mask);
    expect(out.audit.outsideChangedPixels).toBe(0);
    expect(out.audit.outsideMaxChannelDiff).toBe(0);
    expect(out.audit.changedPixels).toBeGreaterThan(0);
  });

  it('H10: runs all 3 real zero-key onboarding workflows and supports Tab/Click on WorkflowStartScreen', async () => {
    expect(ZERO_KEY_TASKS).toHaveLength(3);
    const [cutout, triage, motion] = await Promise.all([
      runZeroKeyOnboardingTask('prepare-subject-composite', 'zho'),
      runZeroKeyOnboardingTask('triage-messy-assets', 'zho'),
      runZeroKeyOnboardingTask('code-motion-project', 'zho'),
    ]);
    expect(cutout.nodes).toHaveLength(5);
    expect(cutout.connections).toHaveLength(4);
    expect(triage.nodes).toHaveLength(3);
    expect(triage.metrics.repairedJson).toBe(true);
    expect(motion.nodes[0].type).toBe('plugin:code-project');
    expect(motion.metrics.canRollbackLosslessly).toBe(true);

    const onRunZeroKey = vi.fn();
    render(
      createElement(WorkflowStartScreen, {
        language: 'zho',
        onStart: () => undefined,
        onBlank: () => undefined,
        onRunZeroKey,
      }),
    );
    expect(screen.getByTestId('workflow-zero-key-section')).toBeTruthy();
    const textarea = screen.getByLabelText('一句话描述你想做的内容');
    // Press Tab while empty to select the first zero-key task, then Enter to run it
    await act(async () => {
      fireEvent.keyDown(textarea, { key: 'Tab' });
    });
    await act(async () => {
      fireEvent.keyDown(textarea, { key: 'Enter' });
      await Promise.resolve();
    });
    expect(onRunZeroKey).toHaveBeenCalledWith('prepare-subject-composite');

    await act(async () => {
      fireEvent.click(screen.getByTestId('workflow-zero-key-code-motion-project'));
      await Promise.resolve();
    });
    expect(onRunZeroKey).toHaveBeenCalledWith('code-motion-project');
  });

  it('CodeProjectCardSurface supports inline zero-key parameter revision commit (v1 -> v2) and lossless rollback', async () => {
    const starter = createStarterCodeProjectState('cp-inline', 'zho');
    const node = createWorkflowNode('cp-inline', 'plugin:code-project', { x: 0, y: 0 }, {
      status: 'success',
      codeProject: starter,
    });
    const updateMetadata = vi.fn();
    render(
      createElement(CodeProjectCardSurface, {
        node,
        context: {
          projectId: 'p-inline',
          getNodes: () => [node],
          updateMetadata,
        } as never,
      }),
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId('code-project-params-btn'));
    });
    expect(screen.getByTestId('code-project-params-drawer')).toBeTruthy();

    await act(async () => {
      fireEvent.change(screen.getByTestId('code-project-input-headline'), { target: { value: 'Iris 实时修订标题' } });
      fireEvent.change(screen.getByTestId('code-project-input-duration'), { target: { value: '12' } });
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('code-project-commit-btn'));
      await new Promise(resolve => setTimeout(resolve, 20));
    });

    expect(updateMetadata).toHaveBeenCalledTimes(1);
    const committed = updateMetadata.mock.calls[0][0].codeProject;
    expect(committed.currentVersion).toBe(2);
    expect(committed.revisions).toHaveLength(2);
    expect(committed.revisions[1].params.headline).toBe('Iris 实时修订标题');
    expect(committed.revisions[1].params.durationSec).toBe(12);
    expect(verifySeekToFrameContract(committed.revisions[1].html).valid).toBe(true);
  });

  it('H3 local texture repair removes stains with zero outside-mask pixel drift and builds 3-backdrop edgecheck', () => {
    const w = 100, h = 140;
    const src: RgbaImage = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        const inObj = x >= 32 && x <= 68;
        const stripe = ((x + y) % 24) < 12;
        src.data[o] = inObj ? (stripe ? 155 : 22) : 238;
        src.data[o + 1] = inObj ? (stripe ? 22 : 30) : 238;
        src.data[o + 2] = inObj ? (stripe ? 30 : 58) : 238;
        src.data[o + 3] = 255;
      }
    }
    // Paint yellow stain in center of striped object
    for (let y = 80; y < 115; y++) {
      for (let x = 38; x < 62; x++) {
        const o = (y * w + x) * 4;
        src.data[o] = 240; src.data[o + 1] = 220; src.data[o + 2] = 20;
      }
    }
    const mask = buildFeatheredMaskRgba(w, h, [{ kind: 'box', x: 0.25, y: 0.54, width: 0.50, height: 0.30 }], { featherPx: 2 });
    const res = repairMaskedRegionRgba(src, mask);
    expect(res.audit.outsideChangedPixels).toBe(0);
    expect(res.audit.outsideMaxChannelDiff).toBe(0);
    // Yellow stain center (50, 98) is cleanly restored (green channel drops below 80)
    expect(res.repaired.data[(98 * w + 50) * 4 + 1]).toBeLessThan(80);

    const edgeStrip = buildEdgeCheckStripRgba(makeSolidImage(32, 32, [40, 50, 60, 255]), 32);
    expect(edgeStrip.width).toBe(96);
    expect(edgeStrip.height).toBe(32);
  });

  it('P1 CanvasAgentCoordinatorBar aggregates live sessions and WorkflowQuickToggles exposes selected-only edges mode', () => {
    const sessNode = {
      ...createWorkflowNode('agent-card-1', 'plugin:agent-session', { x: 100, y: 100 }, {
        agentSession: {
          schemaVersion: 1,
          sessionId: 's1',
          host: 'iris',
          origin: 'discuss',
          references: [],
          createdAt: new Date().toISOString(),
          lastTurn: { entryId: 'e1', prompt: '质检素材', excerpt: '完成素材质检', status: 'done', at: new Date().toISOString() },
        },
      }),
      title: '质检子 Agent',
    };
    useCanvasAgentStore.getState().setLive('agent-card-1', {
      phase: 'running',
      preview: '正在执行三底边缘质检…',
    });
    const onFocusNode = vi.fn();
    render(
      createElement(CanvasAgentCoordinatorBar, {
        projectId: 'p-coord',
        nodes: [sessNode],
        language: 'zho',
        onFocusNode,
      }),
    );
    expect(screen.getByTestId('canvas-agent-coordinator').textContent).toContain('总台 · 1 个会话');
    expect(screen.getByTestId('canvas-agent-coordinator').textContent).toContain('1 运行中');
    fireEvent.click(screen.getByTestId('coordinator-thread-agent-card-1'));
    expect(onFocusNode).toHaveBeenCalledWith('agent-card-1');
    act(() => {
      useCanvasAgentStore.getState().setLive('agent-card-1', null);
    });

    const onToggleEdges = vi.fn();
    render(
      createElement(WorkflowQuickToggles, {
        language: 'zho',
        minimapOpen: false,
        onToggleMinimap: () => undefined,
        snapEnabled: true,
        onToggleSnap: () => undefined,
        edgesVisible: true,
        edgesMode: 'selected',
        onToggleEdges,
        gridOn: true,
        onToggleGrid: () => undefined,
      }),
    );
    const edgeBtn = screen.getByTestId('workflow-quick-toggle-edges');
    expect(edgeBtn.getAttribute('aria-label')).toContain('仅选中时显示');
    fireEvent.click(edgeBtn);
    expect(onToggleEdges).toHaveBeenCalledTimes(1);
  });

  it('P5 CodeProject MP4 export pipeline enforces even H.264 dimensions, collision-free slot, deterministic frame timing, and clean abort', async () => {
    expect(resolveCodeProjectExportSize(1920, 1080)).toEqual({ width: 1280, height: 720 });
    expect(resolveCodeProjectExportSize(1081, 1921)).toEqual({ width: 404, height: 720 });

    const cpNode = createWorkflowNode('cp-src', 'plugin:code-project', { x: 100, y: 100 });
    cpNode.width = 480;
    cpNode.height = 360;
    const blockingDiffNode = createWorkflowNode('diff-1', 'text', { x: 640, y: 100 });
    blockingDiffNode.width = 320;
    blockingDiffNode.height = 240;
    const slot = findNonOverlappingSlot(cpNode, 360, 202, [cpNode, blockingDiffNode]);
    expect(slot.x).toBe(652);
    expect(slot.y).toBeGreaterThanOrEqual(388);

    const starter = createStarterCodeProjectState('cp-mp4-test', 'zho');
    const rev = starter.revisions[0];
    expect(rev.html).toContain('<canvas id="stage"');
    const srcdoc = buildSandboxedSrcdoc(rev.html);
    expect(srcdoc).toContain('iris:captureFrame');
    expect(srcdoc).toContain('iris:frameBitmap');
    expect(CODE_PROJECT_IFRAME_SANDBOX).toBe('allow-scripts');

    const recordedFrames: Array<{ t: number; dur: number }> = [];
    let cancelled = false;
    const fakeCanvas = {
      width: 64,
      height: 36,
      getContext: () => ({ putImageData: () => undefined }),
    } as unknown as HTMLCanvasElement;
    const makeFakeEncoder = async () => ({
      canvas: fakeCanvas,
      sampleRate: 48000,
      hasAudio: false,
      info: { videoCodec: 'avc' },
      start: async () => undefined,
      addVideoFrame: async (t: number, dur: number) => { recordedFrames.push({ t, dur }); },
      addAudio: async () => undefined,
      finalize: async () => new Blob([new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70])], { type: 'video/mp4' }),
      cancel: async () => { cancelled = true; },
    });

    const result = await renderCodeProjectToMp4(
      { ...rev, params: { ...rev.params, width: 64, height: 36, fps: 10, durationSec: 0.5 } },
      {
        maxWidth: 64,
        maxHeight: 36,
        captureFrame: async (_f, w, h) => new Uint8ClampedArray(w * h * 4),
        createEncoder: makeFakeEncoder,
      },
    );
    expect(result.totalFrames).toBe(5);
    expect(result.width).toBe(64);
    expect(result.height).toBe(36);
    expect(result.codec).toBe('avc');
    expect(result.sizeBytes).toBe(8);
    expect(recordedFrames.map(r => Number(r.t.toFixed(2)))).toEqual([0, 0.1, 0.2, 0.3, 0.4]);

    // Abort mid-render triggers encoder.cancel()
    const ac = new AbortController();
    await expect(
      renderCodeProjectToMp4(
        { ...rev, params: { ...rev.params, width: 64, height: 36, fps: 10, durationSec: 0.5 } },
        {
          maxWidth: 64,
          maxHeight: 36,
          signal: ac.signal,
          captureFrame: async (f, w, h) => {
            if (f === 2) ac.abort();
            return new Uint8ClampedArray(w * h * 4);
          },
          createEncoder: makeFakeEncoder,
        },
      ),
    ).rejects.toBeInstanceOf(CodeProjectExportCancelled);
    expect(cancelled).toBe(true);
  });

  it('MediaPreviewModal exposes interactive Before/After split slider when compareNode is an upstream image', () => {
    const beforeNode = createWorkflowNode('img-before', 'image', { x: 0, y: 0 }, {
      href: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    });
    beforeNode.title = '原图领带';
    const afterNode = createWorkflowNode('img-after', 'image', { x: 200, y: 0 }, {
      href: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    });
    afterNode.title = '零漂移修复';

    render(
      createElement(MediaPreviewModal, {
        node: afterNode,
        compareNode: beforeNode,
        onClose: () => undefined,
        language: 'zho',
      }),
    );

    const toggle = screen.getByTestId('preview-compare-toggle');
    expect(toggle.textContent).toContain('对比原图');
    fireEvent.click(toggle);

    const stage = screen.getByTestId('preview-before-after');
    expect(stage.textContent).toContain('原图 · 原图领带');
    expect(stage.textContent).toContain('当前结果');

    const slider = screen.getByRole('slider', { name: '拖动对比前后差异' });
    expect(slider.getAttribute('aria-valuenow')).toBe('50');
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(slider.getAttribute('aria-valuenow')).toBe('54');
  });

  it('Cycle #17: Agent Harness documents local deterministic-first tools & craft rules and Coordinator jumps directly to waiting approval', () => {
    expect(BROWSER_DEFAULT_SYSTEM_PROMPT).toContain('iris_localized_repair_qa');
    expect(BROWSER_DEFAULT_SYSTEM_PROMPT).toContain('iris_local_cutout_composite');
    expect(BROWSER_DEFAULT_SYSTEM_PROMPT).toContain('iris_code_project');
    expect(BROWSER_DEFAULT_SYSTEM_PROMPT).toContain('我替你定的（说一句我就换）');
    expect(BROWSER_DEFAULT_SYSTEM_PROMPT).toContain('composite_back');

    const waitNode = {
      ...createWorkflowNode('agent-wait-1', 'plugin:agent-session', { x: 100, y: 100 }, {
        agentSession: {
          schemaVersion: 1,
          sessionId: 's-wait',
          host: 'iris',
          origin: 'discuss',
          references: [],
          createdAt: new Date().toISOString(),
        },
      }),
      title: '主视觉确认',
    };
    useCanvasAgentStore.getState().setLive('agent-wait-1', {
      phase: 'running',
      preview: '主视觉提示词已就绪，等你确认',
      approval: { id: 'appr-1', title: '确认生成主视觉（18 积分）' },
    });
    const onFocusNode = vi.fn();
    render(
      createElement(CanvasAgentCoordinatorBar, {
        projectId: 'p-wait',
        nodes: [waitNode],
        language: 'zho',
        onFocusNode,
      }),
    );
    const jumpBtn = screen.getByTestId('coordinator-jump-approval');
    expect(jumpBtn.textContent).toContain('1 等你 · 去确认');
    fireEvent.click(jumpBtn);
    expect(onFocusNode).toHaveBeenCalledWith('agent-wait-1');
    act(() => {
      useCanvasAgentStore.getState().setLive('agent-wait-1', null);
    });
  });
});
