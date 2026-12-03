import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorkflowNode } from '../components/workflow/constants';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import { CanvasPreferencesPopover, requestCanvasPreferencesPopover } from '../components/workflow/CanvasPreferencesPopover';
import { CanvasAnnotateOverlay, resolveCanvasAnnotationHit } from '../components/workflow/CanvasAnnotateOverlay';
import { CanvasAgentCoordinatorBar, requestCanvasCoordinatorDesk } from '../components/workflow/CanvasAgentCoordinatorBar';
import { WorkflowSidebar } from '../components/workflow/WorkflowSidebar';
import { NaiFamilyWorldOverlay } from '../components/workflow/NaiFamilyWorldOverlay';
import { NaiFamilyHudOverlay } from '../components/workflow/NaiFamilyHudOverlay';
import { AgentChatPageSidebar } from '../components/agent/AgentChatPageSidebar';
import { AgentMediaTiles } from '../components/agent/AgentMediaTiles';
import { AgentReferenceChip } from '../components/agent/AgentReferenceChip';
import { PromptBar } from '../components/PromptBar';
import { useAgentConnectionStore } from '../stores/useAgentConnectionStore';
import { NaiwaSprite, resolveClayPose } from '../components/brand/NaiwaSprite';
import { readApprovalMode, toolApprovalFor, writeApprovalMode } from '../services/agentToolPolicy';
import { createCreativeWorkbenchTools } from '../services/creativeAgentTools';
import { playNaiwaChime } from '../services/naiwaSpriteAudio';
import { triageDroppedFilesBatch } from '../services/localMediaFirstMinute';
import {
  advanceNaiFamilyZeroKeyStep,
  armInitialNaiFamilyGuide,
  dispatchDroppedBuddyOnCanvas,
  presentTriagedBatchOutcome,
  reactToUserDroppedImageNode,
  reactToUserDroppedVideoNode,
} from '../components/workflow/naiFamilyOnboardingChoreographer';
import { useAgentGroupInboxStore } from '../stores/useAgentGroupInboxStore';
import { useAgentMemoryStore } from '../stores/useAgentMemoryStore';
import { useCanvasAgentStore } from '../stores/useCanvasAgentStore';
import { useNaiwaSpriteStore } from '../stores/useNaiwaSpriteStore';
import { NAIFAMILY_DRAG_MIME, useNaiFamilyChoreographyStore } from '../stores/useNaiFamilyChoreographyStore';
import { materializeMultimodalEventArtifacts } from '../agent/external-agent-bridge.js';

/** Minimal valid 2x2 PNG bytes (with real IHDR + IEND so assetTriage recognizes it as genuine PNG) */
function makeMinimalPngBytes(seedByte: number): Uint8Array {
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, // PNG signature
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, // IHDR length + type
    0x00, 0x00, 0x02, 0x00, // width = 512 (even)
    0x00, 0x00, 0x02, 0x00, // height = 512 (even)
    0x08, 0x02, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, seedByte, // distinct CRC/seed byte for SHA-256 uniqueness
    0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, // IEND
    0xae, 0x42, 0x60, 0x82,
  ]);
}

describe('TapNow Restrained Aesthetic × Q-Head Pixel NaiFamily × MagicOS First-Minute Media Pipeline', () => {
  beforeEach(() => {
    localStorage.clear();
    writeApprovalMode('always-ask');
    useCanvasAgentStore.setState({ requests: [], live: {}, seen: {}, focusCardId: null, drawerOpen: false });
    useAgentMemoryStore.setState({ byProject: {}, recentChanges: [] });
    useNaiwaSpriteStore.setState({ enabled: true, skin: 'clay', soundEnabled: false, soundPreset: 1 });
    useNaiFamilyChoreographyStore.setState({ projectId: null, onboardingDismissed: false });
    useNaiFamilyChoreographyStore.getState().resetVisuals();
  });

  it('NaiFamily dual-skin canon: defaults to 3D clay WebP cutouts, switches to Q-head 16x16 pixel Naiwa & Naidan with zero tacky sparks/clouds', () => {
    expect(useNaiwaSpriteStore.getState()).toMatchObject({
      enabled: true,
      skin: 'clay',
      soundEnabled: false,
      soundPreset: 1,
    });
    expect(playNaiwaChime('ack')).toBe(false);
    expect(resolveClayPose('egg', 'idle')).toBe('egg_idle');
    expect(resolveClayPose('egg', 'write')).toBe('egg_walk');
    expect(resolveClayPose('naiwa', 'done')).toBe('naiwa_done');
    expect(resolveClayPose('naiwa', 'wait')).toBe('naiwa_wait');

    const { rerender } = render(<NaiwaSprite character="naiwa" state="gen" tone="amber" />);
    const sprite = screen.getByTestId('naiwa-sprite');
    expect(sprite).toHaveAttribute('data-skin', 'clay');
    expect(sprite.querySelector('.naiwa-sprite__spark')).toBeNull();
    expect(sprite.querySelector('.naiwa-sprite__cloud')).toBeNull();
    expect(sprite.querySelector('img')?.getAttribute('src')).toContain('assets/naifamily/naiwa_gen.webp');

    act(() => { useNaiwaSpriteStore.getState().setSkin('pixel'); });
    rerender(<NaiwaSprite character="naiwa" state="think" tone="amber" />);
    const pixelNaiwa = screen.getByTestId('naiwa-sprite');
    expect(pixelNaiwa).toHaveAttribute('data-skin', 'pixel');
    expect(pixelNaiwa.querySelector('svg')).toHaveAttribute('viewBox', '0 0 16 16');

    rerender(<NaiwaSprite character="egg" state="write" tone="mint" />);
    expect(screen.getByTestId('naiwa-sprite').querySelector('svg')).toHaveAttribute('viewBox', '0 0 16 16');

    act(() => { useNaiwaSpriteStore.getState().setEnabled(false); });
    rerender(<NaiwaSprite action="peek" tone="amber" />);
    expect(screen.queryByTestId('naiwa-sprite')).toBeNull();
  });

  it('WorkflowSidebar Layers CRUD: searches layers, adds a new node, and deletes unlocked nodes (protecting locked ones)', () => {
    const project = createWorkflowProject('三镜头短片');
    const n1 = { ...createWorkflowNode('n-1', 'image', { x: 100, y: 100 }), title: '主角定妆照' };
    const n2 = { ...createWorkflowNode('n-2', 'video', { x: 500, y: 100 }), title: '开场推进镜头', isLocked: true };
    project.nodes = [n1, n2];
    project.connections = [{ id: 'c-1', fromNodeId: 'n-1', toNodeId: 'n-2' }];

    const onProjectChange = vi.fn();
    const onFocusNode = vi.fn();

    render(
      <WorkflowSidebar
        open={true}
        docked={true}
        onOpenChange={vi.fn()}
        outerGap={12}
        project={project}
        onProjectChange={onProjectChange}
        onFocusNode={onFocusNode}
        language="zho"
        assetLibrary={{ folders: [], items: [] }}
        onRenameAsset={vi.fn()}
        onRemoveAsset={vi.fn()}
        onCreateFolder={vi.fn()}
        onRenameFolder={vi.fn()}
        onRemoveFolder={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByTestId('layers-search-input'), { target: { value: '开场' } });
    expect(screen.queryByTestId('layer-row-n-1')).toBeNull();
    expect(screen.getByTestId('layer-row-n-2')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByTestId('layers-search-input'), { key: 'Enter' });
    expect(onFocusNode).toHaveBeenCalledWith('n-2');

    fireEvent.change(screen.getByTestId('layers-search-input'), { target: { value: '' } });

    expect(screen.getByTestId('layer-delete-n-2')).toBeDisabled();
    fireEvent.click(screen.getByTestId('layer-delete-n-1'));
    expect(onProjectChange).toHaveBeenCalledWith(expect.objectContaining({
      nodes: [n2],
      connections: [],
    }));

    fireEvent.click(screen.getByTestId('layers-add-btn'));
    fireEvent.click(screen.getByTestId('layers-add-image'));
    expect(onProjectChange).toHaveBeenCalledWith(expect.objectContaining({
      nodes: expect.arrayContaining([expect.objectContaining({ type: 'image' })]),
    }));
  });

  it('CanvasPreferencesPopover: switches clay <-> pixel duo skins, renders waveform presets, and writes approval & brief to single authorities', async () => {
    render(
      <CanvasPreferencesPopover
        projectId="proj-1"
        projectTitle="三镜头短片"
        hideTrigger={true}
        language="zho"
      />,
    );

    expect(screen.queryByTestId('canvas-preferences-btn')).toBeNull();

    act(() => { requestCanvasPreferencesPopover(); });
    const shell = screen.getByTestId('canvas-preferences-shell');
    expect(shell.querySelector('[data-sprite-anchor="preferences-peek"] [data-testid="naiwa-sprite"]')).not.toBeNull();

    fireEvent.click(screen.getByTestId('pref-sprite-skin-pixel'));
    expect(useNaiwaSpriteStore.getState().skin).toBe('pixel');
    fireEvent.click(screen.getByTestId('pref-sprite-skin-clay'));
    expect(useNaiwaSpriteStore.getState().skin).toBe('clay');

    expect(shell.querySelectorAll('canvas.tn-wave-canvas')).toHaveLength(3);

    fireEvent.click(screen.getByTestId('pref-approval-write'));
    expect(readApprovalMode()).toBe('write');

    fireEvent.change(screen.getByTestId('pref-project-brief'), {
      target: { value: '先出分镜草图，我确认后再出成片' },
    });
    fireEvent.click(screen.getByTestId('pref-save-brief-btn'));
    await waitFor(() => {
      const saved = useAgentMemoryStore.getState().byProject['proj-1'] || [];
      expect(saved.some(e => e.text === '先出分镜草图，我确认后再出成片' && e.tags?.includes('project-brief'))).toBe(true);
    });
  });

  it('CanvasAnnotateOverlay: drawing a stroke places numbered badge ① and submits normalized region', () => {
    const imgNode = { ...createWorkflowNode('n-hero', 'image', { x: 50, y: 50 }), width: 300, height: 200, title: '咖啡杯特写' };
    const hitCheck = resolveCanvasAnnotationHit({
      points: [{ x: 125, y: 100 }, { x: 200, y: 150 }],
      viewport: { x: 0, y: 0, k: 1 },
      nodes: [imgNode],
    });
    expect(hitCheck.hitNode?.id).toBe('n-hero');
    expect(hitCheck.region).toEqual({ x: 0.25, y: 0.25, w: 0.25, h: 0.25 });

    const onSubmit = vi.fn();
    const onClose = vi.fn();
    render(
      <CanvasAnnotateOverlay
        active={true}
        viewport={{ x: 0, y: 0, k: 1 }}
        nodes={[imgNode]}
        language="zho"
        onClose={onClose}
        onSubmit={onSubmit}
      />,
    );

    const overlay = screen.getByTestId('canvas-annotate-overlay');
    fireEvent.pointerDown(overlay, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(overlay, { clientX: 200, clientY: 180, pointerId: 1 });
    fireEvent.pointerUp(overlay, { clientX: 200, clientY: 180, pointerId: 1 });

    expect(screen.getByTestId('canvas-annotate-pin-1')).toHaveTextContent('1');
    fireEvent.change(screen.getByLabelText('圈画修改指令'), { target: { value: '换成赛博玻璃杯' } });
    fireEvent.click(screen.getByRole('button', { name: '发给 Agent' }));

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      instruction: '换成赛博玻璃杯',
      hitNode: expect.objectContaining({ id: 'n-hero' }),
    }));
    expect(onClose).toHaveBeenCalled();
  });

  it('CanvasAgentCoordinatorBar: mounts draggable Naiwa & Naidan slots in Coordinator Desk 1→3 and dispatches tasks', () => {
    const onDispatch = vi.fn();
    render(
      <CanvasAgentCoordinatorBar
        projectId="proj-1"
        nodes={[]}
        language="zho"
        onDispatchPrompt={onDispatch}
      />,
    );

    act(() => { requestCanvasCoordinatorDesk(); });
    const desk = screen.getByTestId('canvas-coordinator-desk');
    const slots = desk.querySelectorAll('[data-sprite-anchor^="coordinator-slot-"]');
    expect(slots).toHaveLength(3);
    expect(slots[0]).toHaveAttribute('data-buddy-rail-seat', 'naiwa');
    expect(slots[1]).toHaveAttribute('data-buddy-rail-seat', 'egg');

    fireEvent.change(screen.getByTestId('coordinator-desk-input'), { target: { value: '拆 3 个赛博短片镜头' } });
    fireEvent.click(screen.getByRole('button', { name: '派发' }));
    expect(onDispatch).toHaveBeenCalledWith('拆 3 个赛博短片镜头');
  });

  it('Restrained 6-Layer HUD + Real-Asset-First Guide: zero floating canvas rail dock, calm matte cards, auto-dodges 1/2 queue', async () => {
    const nodes: ReturnType<typeof createWorkflowNode>[] = [];
    const applyOps = vi.fn(ops => {
      for (const op of ops) {
        if (op.type === 'add_node') nodes.push(op.node);
      }
      return true;
    });
    const onFocusNodes = vi.fn();
    const host = {
      language: 'zho' as const,
      getNodes: () => nodes,
      applyOps,
      selectNodes: vi.fn(),
      focusBounds: vi.fn(),
      focusNode: vi.fn(),
      askAgentAt: vi.fn(),
      discussWithAgent: vi.fn(),
      pickOwnImageFile: vi.fn(),
      setNotice: vi.fn(),
    };

    render(
      <>
        <NaiFamilyWorldOverlay language="zho" onFocusNodes={onFocusNodes} />
        <NaiFamilyHudOverlay projectId="proj-1" nodes={nodes} language="zho" onAction={vi.fn()} />
      </>,
    );

    // Zero floating rail dock cluttering the canvas (lives quietly in right MagicOS bar + Coordinator Desk)
    expect(screen.queryByTestId('naifamily-rail-dock')).toBeNull();

    act(() => { armInitialNaiFamilyGuide('zho'); });
    expect(screen.getByTestId('naifamily-guide-primary')).toHaveTextContent('导入图片 / 视频 / 多文件');
    expect(screen.getByTestId('naifamily-guide-secondary')).toHaveTextContent('Tab');

    await act(async () => { await advanceNaiFamilyZeroKeyStep(host); });
    expect(screen.getByTestId('naifamily-sketch-frame-group-cutout')).toBeInTheDocument();
    expect(screen.getByTestId('naifamily-progress-pill')).toHaveTextContent('抠图质检');

    await act(async () => { await advanceNaiFamilyZeroKeyStep(host); });
    expect(screen.getByTestId('naifamily-laser-wire-wire-cutout-to-motion')).toBeInTheDocument();
    const chip = screen.getByTestId('naifamily-convergence-chip');
    expect(chip).toHaveTextContent('好了 2 件');
    fireEvent.click(chip);
    expect(onFocusNodes).toHaveBeenCalledWith(expect.arrayContaining([nodes[0].id]));

    await act(async () => { await advanceNaiFamilyZeroKeyStep(host); });
    expect(screen.getByTestId('naifamily-wait-pill')).toHaveTextContent('2 个奶家人在等你');
    expect(screen.getByTestId('naifamily-guide-bubble')).toHaveAttribute('data-dodged', 'true');
    fireEvent.click(screen.getByTestId('naifamily-queue-next'));
    expect(screen.getByTestId('naifamily-decision-queue')).toHaveTextContent('奶蛋');

    await act(async () => { await advanceNaiFamilyZeroKeyStep(host); });
    expect(screen.queryByTestId('naifamily-decision-queue')).toBeNull();
    expect(screen.getByTestId('naifamily-guide-bubble')).toHaveAttribute('data-dodged', 'false');
  });

  it('A1 First-Minute Media Pipeline: triages messy multi-file batch ($0 dedup/quarantine/repair) and reacts to video drops with folded keyframes', async () => {
    const pngA = makeMinimalPngBytes(0x11);
    const pngB = makeMinimalPngBytes(0x22);
    const fakePngHtml = new TextEncoder().encode('<html><body>404 Not Found</body></html>');
    const brokenJson = new TextEncoder().encode('{"shot": 1, "fps": 24,}');

    const messyFiles = [
      new File([pngA], 'shot_01.png', { type: 'image/png' }),
      new File([pngA], 'shot_01_copy.png', { type: 'image/png' }), // byte-identical duplicate
      new File([pngB], 'shot_02.png', { type: 'image/png' }),
      new File([fakePngHtml], 'corrupt_fake.png', { type: 'image/png' }), // disguised HTML
      new File([brokenJson], 'timeline_config.json', { type: 'application/json' }), // trailing comma JSON
    ];

    const triage = await triageDroppedFilesBatch(messyFiles, 'zho');
    expect(triage.keptMediaFiles).toHaveLength(2);
    expect(triage.keptMediaFiles.some(f => f.name === 'shot_02.png')).toBe(true);
    expect(triage.keptMediaFiles.some(f => f.name.startsWith('shot_01'))).toBe(true);
    expect(triage.duplicateCount).toBe(1);
    expect(triage.quarantinedCount).toBe(1);
    expect(triage.repairedCount).toBe(1);
    expect(triage.summaryMarkdown).toContain('corrupt_fake.png');

    const createdNodes: ReturnType<typeof createWorkflowNode>[] = [];
    act(() => {
      presentTriagedBatchOutcome(triage, ['n-1', 'n-2'], { x: 100, y: 120 }, {
        language: 'zho',
        getNodes: () => createdNodes,
        applyOps: ops => {
          for (const op of ops) if (op.type === 'add_node') createdNodes.push(op.node);
          return true;
        },
        selectNodes: vi.fn(),
        focusBounds: vi.fn(),
        focusNode: vi.fn(),
        askAgentAt: vi.fn(),
        discussWithAgent: vi.fn(),
        pickOwnImageFile: vi.fn(),
        setNotice: vi.fn(),
      });
    });
    expect(createdNodes).toHaveLength(1);
    expect(createdNodes[0].title).toContain('素材分诊');
    expect(useNaiFamilyChoreographyStore.getState().queueOpen).toBe(true);

    // Video drop triggers Naidan folded-keyframe decision card
    const videoNode = { ...createWorkflowNode('vid-1', 'video', { x: 180, y: 140 }), title: '实拍开场.mp4' };
    act(() => { reactToUserDroppedVideoNode(videoNode, 'zho'); });
    expect(useNaiFamilyChoreographyStore.getState().queueItems.some(q => q.id === 'own-video-q-vid-1')).toBe(true);

    // Image drop + drag dispatch still work cleanly
    const imgNode = { ...createWorkflowNode('img-1', 'image', { x: 180, y: 140 }), title: '产品实拍' };
    const discussWithAgent = vi.fn();
    act(() => { reactToUserDroppedImageNode(imgNode, 'zho'); });
    act(() => {
      dispatchDroppedBuddyOnCanvas(
        { character: 'egg', name: '奶蛋', tone: 'mint' },
        { x: 240, y: 200 },
        imgNode,
        {
          language: 'zho',
          getNodes: () => [imgNode],
          applyOps: () => true,
          selectNodes: vi.fn(),
          focusBounds: vi.fn(),
          focusNode: vi.fn(),
          askAgentAt: vi.fn(),
          discussWithAgent,
          pickOwnImageFile: vi.fn(),
          setNotice: vi.fn(),
        },
      );
    });
    expect(discussWithAgent).toHaveBeenCalledWith(['img-1']);
    expect(NAIFAMILY_DRAG_MIME).toBe('application/x-iris-naifamily-buddy');
  });

  it('Clean WorkflowSidebar + Retired Canvas Agent Nodes: no Archive/Sequence clutter and filters legacy plugin:agent-session rows', () => {
    const project = createWorkflowProject('极简画布');
    const imgNode = { ...createWorkflowNode('img-main', 'image', { x: 100, y: 100 }), title: '主视觉图' };
    const legacyAgentNode = { ...createWorkflowNode('agent-old', 'plugin:agent-session', { x: 360, y: 120 }), title: '旧画布对话节点' };
    project.nodes = [imgNode, legacyAgentNode];

    render(
      <WorkflowSidebar
        open={true}
        docked={true}
        onOpenChange={vi.fn()}
        outerGap={12}
        project={project}
        onProjectChange={vi.fn()}
        language="zho"
        assetLibrary={{ folders: [], items: [] }}
        onRenameAsset={vi.fn()}
        onRemoveAsset={vi.fn()}
        onCreateFolder={vi.fn()}
        onRenameFolder={vi.fn()}
        onRemoveFolder={vi.fn()}
      />,
    );

    expect(screen.getByTestId('layer-row-img-main')).toBeInTheDocument();
    expect(screen.queryByTestId('layer-row-agent-old')).toBeNull();
    expect(screen.queryByTestId('layers-view-mode')).toBeNull();
    expect(screen.queryByTestId('layers-archived-tray')).toBeNull();

    // PromptBar strips useless secondary snippet tags (风格/光影/构图/运镜/特效/主体)
    const { container: pbContainer } = render(
      <PromptBar
        theme="dark"
        prompt=""
        setPrompt={vi.fn()}
        onGenerate={vi.fn()}
        isLoading={false}
        isSelectionActive={false}
        selectedElementCount={0}
        userEffects={[]}
        t={key => key}
        onAddUserEffect={vi.fn()}
        onDeleteUserEffect={vi.fn()}
        generationMode="image"
        setGenerationMode={vi.fn()}
        videoAspectRatio="16:9"
        setVideoAspectRatio={vi.fn()}
        language="zho"
      />,
    );
    const pbText = pbContainer.textContent || '';
    for (const removedTag of ['风格', '光影', '构图', '运镜', '特效', '主体']) {
      expect(pbText).not.toContain(removedTag);
    }
  });

  it('Hark Visual Media Connectors + Chat Media Processing (Cut/Voiceover) + Shared BYOA Dialogue Continuation', async () => {
    useAgentGroupInboxStore.setState({ pendingGroup: null, pendingDiscussion: null });
    const project = createWorkflowProject('咖啡短片');
    const imgNode = {
      ...createWorkflowNode('img-hero', 'image', { x: 120, y: 100 }, { naturalWidth: 1024, naturalHeight: 1024, status: 'success' }),
      title: '产品主图',
    };
    const vidNode = {
      ...createWorkflowNode('vid-shot1', 'video', { x: 420, y: 100 }, { durationMs: 8000, status: 'success' }),
      title: '镜头 01',
    };
    project.nodes = [imgNode, vidNode];

    // 1. Hark Visual Media Connector Chip renders title + spec line
    const { unmount: unmountChip } = render(
      <AgentReferenceChip
        node={imgNode}
        icon={<span />}
        label="产品主图"
        targetLabel="定位节点 产品主图"
        onTarget={vi.fn()}
        onReplace={vi.fn()}
        onRemove={vi.fn()}
      />,
    );
    expect(screen.getByTestId('hark-media-connector-chip')).toHaveTextContent('产品主图');
    expect(screen.getByTestId('hark-media-connector-chip')).toHaveTextContent('1024×1024');
    unmountChip();

    // 2. Hark Chat Left Sidebar: Canvas Media Connectors + Media Processing Deck + Shared BYOA Dialogue
    render(
      <AgentChatPageSidebar
        language="zho"
        project={project}
        userApiKeys={[]}
        onOpenSettings={vi.fn()}
        onOpenCanvas={vi.fn()}
        onOpenConnections={vi.fn()}
        probeBridge={async () => ({ bridgeOnline: true, hosts: [] })}
        loadByoaTurns={async () => ({
          bridgeOnline: true,
          turns: [{
            turnId: 'turn-codex-1',
            agent: 'codex',
            projectId: project.id,
            prompt: '生成开场光影概念图',
            summary: '已通过外部多模态模型产出 1 张光影概念图',
            steps: ['generate_image'],
            artifacts: [{ assetId: 'asset_abc', kind: 'image', filename: 'opening_keyart.png' }],
            createdAt: new Date().toISOString(),
          }],
        })}
      />,
    );

    // Click canvas media connector tile -> injects node into shared Agent Chat context
    fireEvent.click(screen.getByTestId('chat-connector-tile-img-hero'));
    expect(useAgentGroupInboxStore.getState().pendingGroup?.nodeIds).toContain('img-hero');

    // Click Voiceover quick op -> injects voiceover prompt into shared Agent Chat
    fireEvent.click(screen.getByTestId('chat-op-voiceover'));
    expect(useAgentGroupInboxStore.getState().pendingGroup?.prompt).toContain('iris_voiceover');

    // Wait for shared BYOA dialogue turn -> click Continue in chat
    const continueBtn = await screen.findByTestId('chat-continue-byoa-turn-codex-1');
    fireEvent.click(continueBtn);
    expect(useAgentGroupInboxStore.getState().pendingGroup?.prompt).toContain('codex');
    expect(useAgentGroupInboxStore.getState().pendingGroup?.prompt).toContain('opening_keyart.png');
  });

  it('Voiceover Agent Tool (`iris_voiceover`) + BYOA Multimodal GenAI Event Harvester (`materializeMultimodalEventArtifacts`)', async () => {
    // 1. Policy gates: list_voices = read, create_voiceover_node = write (zero silent spend)
    expect(toolApprovalFor('iris_voiceover', { action: 'list_voices' }).tier).toBe('read');
    expect(toolApprovalFor('iris_voiceover', { action: 'create_voiceover_node', text: '欢迎来到 Iris' }).tier).toBe('write');

    const project = createWorkflowProject('配音测试项目');
    useWorkflowStore.setState({ projects: [project], activeProjectId: project.id });
    const tools = createCreativeWorkbenchTools({ projectId: project.id });
    const voTool = tools.find(t => t.name === 'iris_voiceover')!;
    const listRes = await voTool.execute('vo-1', { action: 'list_voices', provider: 'minimax' });
    expect((listRes.details as { count: number }).count).toBeGreaterThan(5);

    const createRes = await voTool.execute('vo-2', {
      action: 'create_voiceover_node',
      text: '在空间中思考，以任何合适的方式创作。',
      voiceId: 'Wise_Woman',
      speed: 1.05,
    });
    expect((createRes.details as { ok: boolean }).ok).toBe(true);
    const updatedProject = useWorkflowStore.getState().projects.find(p => p.id === project.id)!;
    const voNode = updatedProject.nodes.find(n => n.type === 'audio');
    expect(voNode).toBeTruthy();
    expect(voNode?.metadata.prompt).toContain('在空间中思考');

    // 2. BYOA external multimodal GenAI harvester extracts inline base64 PNG from JSONL events into iris-outputs
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-byoa-mm-'));
    const outDir = path.join(tmpRoot, 'iris-outputs');
    fs.mkdirSync(outDir, { recursive: true });
    try {
      const pngB64 = Buffer.from(makeMinimalPngBytes(42)).toString('base64');
      const count = materializeMultimodalEventArtifacts(
        [{ type: 'tool_result', media: { image: `data:image/png;base64,${pngB64}` } }],
        tmpRoot,
        outDir,
      );
      expect(count).toBe(1);
      const files = fs.readdirSync(outDir);
      expect(files.some(name => name.startsWith('byoa_image_') && name.endsWith('.png'))).toBe(true);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('Round 13 BYOA-first adaptation: hides nagging API Key walls in Chat Sidebar & PromptBar when Bridge is online, and renders Hark × ZZZ compare grid & audio preview card', async () => {
    const project = createWorkflowProject('BYOA 极简项目');
    const imgA = { ...createWorkflowNode('img-a', 'image', { x: 100, y: 100 }), title: '方案 A · 霓虹夜雨', metadata: { href: 'data:image/png;base64,AA==', width: 1280, height: 720 } };
    const imgB = { ...createWorkflowNode('img-b', 'image', { x: 420, y: 100 }), title: '方案 B · 胶片逆光', metadata: { href: 'data:image/png;base64,AA==', width: 1280, height: 720 } };
    const voAudio = {
      ...createWorkflowNode('aud-1', 'audio', { x: 100, y: 380 }),
      title: '开场旁白配音',
      metadata: { href: 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=', durationMs: 12500, voice: 'Wise_Woman' } as Record<string, unknown>,
    };
    project.nodes = [imgA, imgB, voAudio];
    useWorkflowStore.setState({ projects: [project], activeProjectId: project.id });

    // 1. Chat Sidebar: when Bridge is online and userApiKeys=[], Card 1 switches to BYOA Engine (no nagging Add API Key button!)
    render(
      <AgentChatPageSidebar
        language="zho"
        project={project}
        userApiKeys={[]}
        onOpenSettings={vi.fn()}
        onOpenCanvas={vi.fn()}
        onOpenConnections={vi.fn()}
        probeBridge={async () => ({ bridgeOnline: true, hosts: [{ id: 'codex' }] })}
        probeCapabilities={async () => ({
          bridgeOnline: true,
          runtimes: {},
          externalAgents: {
            codex: { installed: true, version: '0.1.0' },
            claude: { installed: true, version: '1.0.0' },
          },
        })}
        loadByoaTurns={async () => ({ bridgeOnline: true, turns: [] })}
      />,
    );
    const byoaReady = await screen.findByTestId('chat-side-byoa-ready');
    expect(byoaReady.textContent).toContain('外部 Agent 已接管');
    expect(screen.getByTestId('chat-side-ai')).toHaveAttribute('data-byoa-mode', 'true');
    expect(screen.queryByRole('button', { name: '添加 API Key' })).toBeNull();

    // 2. PromptBar: when Bridge connection is ready and userApiKeys=[], shows crisp mono BYOA chip instead of nagging 未配置
    act(() => { useAgentConnectionStore.getState().setStatus('ready', { url: 'http://127.0.0.1:17372' }); });
    try {
      render(
        <PromptBar
          t={(k: string) => k}
          theme="dark"
          language="zho"
          prompt=""
          setPrompt={vi.fn()}
          onGenerate={vi.fn()}
          isLoading={false}
          isSelectionActive={false}
          selectedElementCount={0}
          userEffects={[]}
          onAddUserEffect={vi.fn()}
          onDeleteUserEffect={vi.fn()}
          userApiKeys={[]}
          generationMode="image"
          setGenerationMode={vi.fn()}
          videoAspectRatio="16:9"
          setVideoAspectRatio={vi.fn()}
          onOpenSettings={vi.fn()}
        />,
      );
      expect(screen.getByTestId('prompt-byoa-chip')).toHaveTextContent('BYOA');
    } finally {
      act(() => { useAgentConnectionStore.getState().reset(); });
    }

    // 3. Hark × ZZZ Multimedia Comparison Grid (2 visual nodes) + inline Audio Preview Card
    const onOpenRef = vi.fn();
    render(
      <AgentMediaTiles
        refs={[
          { id: 'img-a', kind: 'node', label: '方案 A · 霓虹夜雨' },
          { id: 'img-b', kind: 'node', label: '方案 B · 胶片逆光' },
          { id: 'aud-1', kind: 'node', label: '开场旁白配音' },
        ]}
        nodes={project.nodes}
        language="zho"
        onOpen={onOpenRef}
        testId="hark-zzz-media-reply"
      />,
    );
    const grid = screen.getByTestId('hark-zzz-media-reply');
    expect(grid).toHaveAttribute('data-compare', 'true');
    expect(grid.textContent).toContain('01');
    expect(grid.textContent).toContain('02');
    const audioCard = screen.getByTestId('agent-media-audio-card');
    expect(audioCard.textContent).toContain('开场旁白配音');
    expect(audioCard.textContent).toContain('Wise_Woman');
    expect(audioCard.querySelector('audio')).not.toBeNull();
  });
});
