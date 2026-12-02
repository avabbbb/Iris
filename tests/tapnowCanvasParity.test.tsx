import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorkflowNode } from '../components/workflow/constants';
import { createWorkflowProject } from '../components/workflow/store';
import { CanvasPreferencesPopover, requestCanvasPreferencesPopover } from '../components/workflow/CanvasPreferencesPopover';
import { CanvasAnnotateOverlay, resolveCanvasAnnotationHit } from '../components/workflow/CanvasAnnotateOverlay';
import { CanvasAgentCoordinatorBar, requestCanvasCoordinatorDesk } from '../components/workflow/CanvasAgentCoordinatorBar';
import { WorkflowSidebar } from '../components/workflow/WorkflowSidebar';
import { NaiFamilyWorldOverlay } from '../components/workflow/NaiFamilyWorldOverlay';
import { NaiFamilyHudOverlay } from '../components/workflow/NaiFamilyHudOverlay';
import { AgentMultiThreadStrip, SPAWN_CANVAS_THREAD_EVENT } from '../components/agent/AgentMultiThreadStrip';
import {
  canFoldSelectionIntoAlternates,
  foldSelectionIntoAlternatesPatch,
  isSequenceDeliverableNode,
  setNodesArchivedState,
} from '../components/workflow/sequenceArchive';
import { NaiwaSprite, resolveClayPose } from '../components/brand/NaiwaSprite';
import { readApprovalMode, writeApprovalMode } from '../services/agentToolPolicy';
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
import { useAgentMemoryStore } from '../stores/useAgentMemoryStore';
import { useCanvasAgentStore } from '../stores/useCanvasAgentStore';
import { useNaiwaSpriteStore } from '../stores/useNaiwaSpriteStore';
import { NAIFAMILY_DRAG_MIME, useNaiFamilyChoreographyStore } from '../stores/useNaiFamilyChoreographyStore';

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

  it('MagicOS Sequence View ↔ Exploration Archive & Fold-to-Alternates: folds variants losslessly, archives/restores without deletion, and filters Sequence deliverables', () => {
    const note = { ...createWorkflowNode('note-1', 'text', { x: 0, y: 0 }, { content: '草稿思路' }), title: '探索草稿' };
    const imgA = { ...createWorkflowNode('img-a', 'image', { x: 100, y: 100 }, { href: 'https://example.com/a.png', status: 'success' }), title: '主图方案 A' };
    const imgB = { ...createWorkflowNode('img-b', 'image', { x: 460, y: 100 }, { href: 'https://example.com/b.png', status: 'success' }), title: '探索方案 B' };
    const imgC = { ...createWorkflowNode('img-c', 'image', { x: 820, y: 100 }, { href: 'https://example.com/c.png', status: 'success' }), title: '探索方案 C' };
    const connections = [{ id: 'e-1', fromNodeId: 'img-b', toNodeId: 'img-c' }];

    expect(isSequenceDeliverableNode(note)).toBe(false);
    expect(isSequenceDeliverableNode(imgA)).toBe(true);
    expect(canFoldSelectionIntoAlternates([note, imgA, imgB, imgC], ['img-a', 'img-b', 'img-c']).ok).toBe(true);

    // 1. Fold 3 exploration image variants into 1 primary node with 2 alternates (zero asset loss!)
    const folded = foldSelectionIntoAlternatesPatch([note, imgA, imgB, imgC], connections, ['img-a', 'img-b', 'img-c']);
    expect(folded).not.toBeNull();
    expect(folded!.primaryId).toBe('img-a');
    expect(folded!.foldedCount).toBe(2);
    expect(folded!.nextNodes).toHaveLength(2); // note + img-a (holding img-b & img-c as alternates)
    const primaryAfter = folded!.nextNodes.find(n => n.id === 'img-a')!;
    expect(primaryAfter.metadata.alternates).toHaveLength(2);
    expect(primaryAfter.metadata.sequenceAdopted).toBe(true);

    // 2. Archive exploration note & restore without deletion
    const archived = setNodesArchivedState(folded!.nextNodes, ['note-1'], true);
    expect(archived.find(n => n.id === 'note-1')?.metadata.archived).toBe(true);
    expect(archived.find(n => n.id === 'note-1')?.isVisible).toBe(false);
    const restored = setNodesArchivedState(archived, ['note-1'], false);
    expect(restored.find(n => n.id === 'note-1')?.metadata.archived).toBeUndefined();
    expect(restored.find(n => n.id === 'note-1')?.isVisible).toBe(true);

    // 3. WorkflowSidebar UI: Sequence toggle + Archived tray + Fold button
    const project = createWorkflowProject('产品宣传片');
    project.nodes = [note, imgA, imgB];
    project.selectedNodeIds = ['img-a', 'img-b'];
    const onProjectChange = vi.fn();

    render(
      <WorkflowSidebar
        open={true}
        docked={true}
        onOpenChange={vi.fn()}
        outerGap={12}
        project={project}
        onProjectChange={onProjectChange}
        language="zho"
        assetLibrary={{ folders: [], items: [] }}
        onRenameAsset={vi.fn()}
        onRemoveAsset={vi.fn()}
        onCreateFolder={vi.fn()}
        onRenameFolder={vi.fn()}
        onRemoveFolder={vi.fn()}
      />,
    );

    // Fold button appears for 2 selected images
    fireEvent.click(screen.getByTestId('layers-fold-alternates-btn'));
    expect(onProjectChange).toHaveBeenCalledWith(expect.objectContaining({
      selectedNodeIds: ['img-a'],
      nodes: expect.arrayContaining([expect.objectContaining({ id: 'img-a' })]),
    }));

    // Switch to Sequence view -> hides text note row
    fireEvent.click(screen.getByTestId('layers-view-sequence'));
    expect(screen.queryByTestId('layer-row-note-1')).toBeNull();
    expect(screen.getByTestId('layer-row-img-a')).toBeInTheDocument();
  });

  it('TapNow-style Multi-Agent Chatbox Strip: projects Coordinator + canvas session threads + live parallel handoff feed + manual spawn thread button', () => {
    const project = createWorkflowProject('多 Agent 短片');
    const sessionNode = {
      ...createWorkflowNode('agent-1', 'plugin:agent-session', { x: 200, y: 120 }, {
        agentSession: {
          schemaVersion: 1,
          host: 'iris',
          origin: 'discuss',
          references: [],
          createdAt: new Date().toISOString(),
          sessionId: 'sess-a1',
          lastTurn: {
            status: 'done',
            prompt: '润色镜头 1',
            excerpt: '已完成镜头 1 光影设定',
            at: new Date().toISOString(),
          },
        },
      }),
      title: '镜头 1 光影线程',
    };
    project.nodes = [sessionNode];
    useCanvasAgentStore.setState({
      live: {
        'agent-1': {
          phase: 'running',
          preview: '正在处理选区光影…',
          approval: { id: 'appr-1', title: '确认生成镜头 1 高清图', cost: '$0.04' },
          updatedAt: Date.now(),
        },
      },
    });

    const onFocusCanvasNode = vi.fn();
    const onSpawn = vi.fn();
    window.addEventListener(SPAWN_CANVAS_THREAD_EVENT, onSpawn);

    render(
      <AgentMultiThreadStrip
        project={project}
        activeSessionId={null}
        mainSending={false}
        mainHasConfirmation={false}
        language="zho"
        onFocusCanvasNode={onFocusCanvasNode}
      />,
    );

    expect(screen.getByTestId('agent-roster-coordinator')).toHaveTextContent('总台');
    expect(screen.getByTestId('agent-roster-thread-agent-1')).toHaveTextContent('镜头 1 光影线程');
    expect(screen.getByTestId('agent-chatbox-parallel-feed')).toHaveTextContent('等你确认');

    fireEvent.click(screen.getByTestId('agent-roster-thread-agent-1'));
    expect(onFocusCanvasNode).toHaveBeenCalledWith('agent-1');

    fireEvent.click(screen.getByTestId('agent-roster-spawn-thread'));
    expect(onSpawn).toHaveBeenCalledTimes(1);
    window.removeEventListener(SPAWN_CANVAS_THREAD_EVENT, onSpawn);
  });
});
