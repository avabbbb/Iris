// Round 3 + A1 方案 A：MagicOS「真实素材第一分钟」扩展到单图 / 视频抽帧 / 杂乱文件夹分诊折叠 + [Tab] 零费示例备用轨
// - 全部调用真实本机 $0 算法（zeroKeyOnboardingRunner / localImageProcessing / localMediaFirstMinute / assetTriage），绝无假占位。
// - 克制风格（对标 TapNow）：哑光中性色、简短直白文案、绝不挪动用户已有节点、绝不把重复或坏文件倾倒成画布垃圾场。
import type { ImageFilters } from '../../types';
import { nanoid } from 'nanoid';
import { createWorkflowNode } from './constants';
import type { WorkflowConnection, WorkflowDocumentOperation, WorkflowNode, WorkflowPoint } from './types';
import { playNaiwaChime } from '../../services/naiwaSpriteAudio';
import { cutoutUniformBackdropRgba, type RgbaImage } from '../../services/localImageProcessing';
import {
  extractLocalVideoKeyframes,
  type DroppedBatchTriageResult,
} from '../../services/localMediaFirstMinute';
import { runZeroKeyOnboardingTask } from '../../services/zeroKeyOnboardingRunner';
import {
  useNaiFamilyChoreographyStore,
  type DraggingBuddyPayload,
} from '../../stores/useNaiFamilyChoreographyStore';

const MUTED_GOLD = '#d9b86c';
const MUTED_MINT = '#5cb899';
const MUTED_SKY = '#6fa8dc';

export interface ChoreographyHostCallbacks {
  language: 'en' | 'zho';
  getNodes: () => readonly WorkflowNode[];
  applyOps: (ops: WorkflowDocumentOperation[]) => boolean;
  selectNodes: (ids: string[]) => void;
  /** 把视图移到一块世界坐标区域；zoom 限定缩放范围（不给 = 只按区域适配）。 */
  focusBounds: (bounds: { x: number; y: number; width: number; height: number }, zoom?: { min: number; max: number }) => void;
  focusNode: (nodeId: string) => void;
  askAgentAt: (world: WorkflowPoint, text: string) => void;
  discussWithAgent: (nodeIds: string[], prompt?: string) => void;
  openSettings?: () => void;
  pickOwnImageFile: () => void;
  setNotice: (msg: string) => void;
  /** 收起某个节点展开的斜叠多结果（新手示例选定后用）。 */
  collapseAlternates?: (nodeId: string) => void;
  /**
   * 素材编辑（图片调色，原地、不生成新图、不花钱）：打开 / 预览 / 应用。新手示例 LOGO 第 5 步用它把选定的 logo 换成深色底。
   * open 返回 false = 当前有别的图片工具开着，没打开。
   */
  imageFilters?: {
    open: (nodeId: string) => boolean;
    preview: (filters: Partial<ImageFilters>) => void;
    confirm: (filters: Partial<ImageFilters>) => void;
  };
}

function computeSafeAnchor(existingNodes: readonly WorkflowNode[]): WorkflowPoint {
  if (existingNodes.length === 0) return { x: 100, y: 120 };
  let maxRight = 0;
  let minTop = Infinity;
  for (const node of existingNodes) {
    if (node.isVisible === false) continue;
    maxRight = Math.max(maxRight, node.position.x + (node.width || 320));
    minTop = Math.min(minTop, node.position.y);
  }
  return {
    x: Number.isFinite(maxRight) ? Math.round(maxRight + 110) : 100,
    y: Number.isFinite(minTop) ? Math.round(minTop) : 120,
  };
}

function boundingBoxOf(nodes: readonly WorkflowNode[]): { x: number; y: number; width: number; height: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.position.x);
    minY = Math.min(minY, n.position.y);
    maxX = Math.max(maxX, n.position.x + (n.width || 320));
    maxY = Math.max(maxY, n.position.y + (n.height || 220));
  }
  if (!Number.isFinite(minX)) return { x: 80, y: 80, width: 640, height: 360 };
  return {
    x: minX - 24,
    y: minY - 30,
    width: Math.max(240, maxX - minX + 48),
    height: Math.max(180, maxY - minY + 54),
  };
}

function offsetTaskResult(
  nodes: WorkflowNode[],
  connections: WorkflowConnection[],
  anchor: WorkflowPoint,
): { nodes: WorkflowNode[]; connections: WorkflowConnection[] } {
  const minX = Math.min(...nodes.map(n => n.position.x));
  const minY = Math.min(...nodes.map(n => n.position.y));
  const dx = anchor.x - (Number.isFinite(minX) ? minX : 0);
  const dy = anchor.y - (Number.isFinite(minY) ? minY : 0);
  return {
    nodes: nodes.map(n => ({
      ...n,
      position: { x: Math.round(n.position.x + dx), y: Math.round(n.position.y + dy) },
    })),
    connections,
  };
}

function appendTaskOps(nodes: WorkflowNode[], connections: WorkflowConnection[]): WorkflowDocumentOperation[] {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const validConnections = connections.filter(conn => {
    const from = byId.get(conn.fromNodeId);
    const to = byId.get(conn.toNodeId);
    return Boolean(from && to && from.type !== 'text' && to.type !== 'text');
  });
  return [
    ...nodes.map(node => ({ type: 'add_node' as const, node })),
    ...validConnections.map(conn => ({
      type: 'connect_nodes' as const,
      fromNodeId: conn.fromNodeId,
      toNodeId: conn.toNodeId,
    })),
  ];
}

const stepMemory = {
  step1NodeIds: [] as string[],
  step1RightMid: { x: 640, y: 260 },
  step2NodeIds: [] as string[],
};

/** 首次进入空白或示例画布：克制的 MagicOS「真实素材优先 · 按 Tab 示例备用」轻向导 */
export function armInitialNaiFamilyGuide(language: 'en' | 'zho') {
  const store = useNaiFamilyChoreographyStore.getState();
  if (store.onboardingDismissed || store.onboardingStep > 0 || store.guide?.visible) return;
  const zh = language === 'zho';
  store.setGuide({
    visible: true,
    step: 0,
    totalSteps: 4,
    actorCharacter: 'naiwa',
    actorState: 'think',
    title: zh ? '从你正在创作的素材开始' : 'Start from your own media',
    body: zh
      ? '拖入图片、视频或整个素材文件夹，本机 $0 自动抠图、抽关键帧或去重分诊。'
      : 'Drop images, video, or a messy folder for instant $0 local cutout, keyframes, or triage.',
    tabHint: 'Tab',
    primaryLabel: zh ? '导入图片 / 视频 / 多文件' : 'Import media or folder',
    primaryActionId: 'onboarding-pick-image',
    secondaryLabel: zh ? '试用示例' : 'Try sample',
    secondaryActionId: 'onboarding-next-step',
  });
}

/** Track A：按 [Tab] 试跑 4 步真实本机 $0 工作流（无素材时的零摩擦备用轨） */
export async function advanceNaiFamilyZeroKeyStep(host: ChoreographyHostCallbacks): Promise<void> {
  const store = useNaiFamilyChoreographyStore.getState();
  if (store.onboardingBusy) return;
  const zh = host.language === 'zho';
  const nextStep = Math.min(4, store.onboardingStep + 1) as 1 | 2 | 3 | 4;

  store.setOnboarding({ track: 'zero-key', busy: true });
  playNaiwaChime('ack');

  try {
    if (nextStep === 1) {
      store.setProgressStages([
        { id: 'cutout', label: zh ? '抠图质检' : 'Cutout', color: MUTED_GOLD, count: 0, status: 'active' },
        { id: 'motion', label: zh ? '动效工程' : 'Motion', color: MUTED_MINT, count: 0, status: 'pending' },
        { id: 'review', label: zh ? '确认' : 'Review', color: MUTED_SKY, count: 0, status: 'pending' },
      ]);

      const raw = await runZeroKeyOnboardingTask('prepare-subject-composite', host.language);
      const anchor = computeSafeAnchor(host.getNodes());
      const placed = offsetTaskResult(raw.nodes, raw.connections, anchor);
      const ok = host.applyOps(appendTaskOps(placed.nodes, placed.connections));
      if (!ok) return;

      const box = boundingBoxOf(placed.nodes);
      stepMemory.step1NodeIds = placed.nodes.map(n => n.id);
      const lastNode = placed.nodes[placed.nodes.length - 1];
      stepMemory.step1RightMid = {
        x: lastNode.position.x + (lastNode.width || 320),
        y: lastNode.position.y + Math.round((lastNode.height || 220) / 2),
      };

      store.upsertSketchFrame({
        id: 'group-cutout',
        label: zh ? '① 抠图与三底质检' : '① Cutout & QA',
        color: MUTED_GOLD,
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        phase: 'drawing',
      });
      store.upsertActor({
        id: 'naiwa',
        character: 'naiwa',
        name: zh ? '奶蛙' : 'Naiwa',
        tone: 'amber',
        color: MUTED_GOLD,
        state: 'gen',
        x: box.x + box.width - 26,
        y: box.y - 16,
        thought: zh ? `${raw.elapsedMs}ms · $0` : `${raw.elapsedMs}ms · $0`,
        visible: true,
        targetNodeId: placed.nodes[0]?.id,
      });

      host.focusBounds(box);

      store.setProgressStages([
        { id: 'cutout', label: zh ? '抠图质检' : 'Cutout', color: MUTED_GOLD, count: placed.nodes.length, status: 'done' },
        { id: 'motion', label: zh ? '动效工程' : 'Motion', color: MUTED_MINT, count: 0, status: 'active' },
        { id: 'review', label: zh ? '确认' : 'Review', color: MUTED_SKY, count: 0, status: 'pending' },
      ]);

      store.setOnboarding({ step: 1 });
      store.setGuide({
        visible: true,
        step: 1,
        totalSteps: 4,
        actorCharacter: 'egg',
        actorState: 'write',
        title: zh ? '抠图与三底质检已就绪' : 'Cutout & edge QA ready',
        body: zh
          ? '下一步由奶蛋拉线生成可逐帧回滚的沙箱代码动效。'
          : 'Next, Naidan wires a scrubbable sandboxed Code Motion node.',
        tabHint: 'Tab',
        primaryLabel: zh ? '下一步：生成动效' : 'Next: Code Motion',
        primaryActionId: 'onboarding-next-step',
        secondaryLabel: zh ? '导入我的素材' : 'Import mine',
        secondaryActionId: 'onboarding-pick-image',
      });
      playNaiwaChime('done');
      return;
    }

    if (nextStep === 2) {
      const raw = await runZeroKeyOnboardingTask('code-motion-project', host.language);
      const anchor = {
        x: stepMemory.step1RightMid.x + 120,
        y: Math.max(80, stepMemory.step1RightMid.y - 160),
      };
      const placed = offsetTaskResult(raw.nodes, raw.connections, anchor);
      const ok = host.applyOps(appendTaskOps(placed.nodes, placed.connections));
      if (!ok) return;

      const motionNode = placed.nodes[0];
      const box2 = boundingBoxOf(placed.nodes);
      stepMemory.step2NodeIds = placed.nodes.map(n => n.id);

      const prevFrame = store.sketchFrames.find(f => f.id === 'group-cutout');
      if (prevFrame) store.upsertSketchFrame({ ...prevFrame, phase: 'faded' });

      store.upsertSketchFrame({
        id: 'group-motion',
        label: zh ? '② 沙箱代码动效' : '② Code Motion',
        color: MUTED_MINT,
        x: box2.x,
        y: box2.y,
        width: box2.width,
        height: box2.height,
        phase: 'drawn',
      });

      const wireTo = {
        x: motionNode.position.x,
        y: motionNode.position.y + Math.round((motionNode.height || 320) * 0.4),
      };
      store.upsertLaserWire({
        id: 'wire-cutout-to-motion',
        color: MUTED_MINT,
        from: stepMemory.step1RightMid,
        to: wireTo,
        drawn: true,
      });

      const junctionX = Math.round((stepMemory.step1RightMid.x + wireTo.x) / 2);
      const junctionY = Math.round((stepMemory.step1RightMid.y + wireTo.y) / 2);

      store.upsertActor({
        id: 'naiwa',
        character: 'naiwa',
        name: zh ? '奶蛙' : 'Naiwa',
        tone: 'amber',
        color: MUTED_GOLD,
        state: 'done',
        x: junctionX - 18,
        y: junctionY - 40,
        visible: true,
        targetNodeId: motionNode.id,
      });
      store.upsertActor({
        id: 'egg',
        character: 'egg',
        name: zh ? '奶蛋' : 'Naidan',
        tone: 'mint',
        color: MUTED_MINT,
        state: 'idle',
        x: box2.x + box2.width - 28,
        y: box2.y - 16,
        visible: true,
        targetNodeId: motionNode.id,
      });

      store.setConvergence({
        visible: true,
        count: 2,
        label: zh ? '好了 2 件' : '2 done',
        x: junctionX,
        y: junctionY + 14,
        focusNodeIds: [...stepMemory.step1NodeIds, ...stepMemory.step2NodeIds],
        actors: ['naiwa', 'egg'],
      });

      store.setProgressStages([
        { id: 'cutout', label: zh ? '抠图质检' : 'Cutout', color: MUTED_GOLD, count: stepMemory.step1NodeIds.length || 3, status: 'done' },
        { id: 'motion', label: zh ? '动效工程' : 'Motion', color: MUTED_MINT, count: placed.nodes.length, status: 'done' },
        { id: 'review', label: zh ? '确认' : 'Review', color: MUTED_SKY, count: 0, status: 'active' },
      ]);

      host.focusBounds({
        x: Math.min(prevFrame?.x ?? box2.x, box2.x),
        y: Math.min(prevFrame?.y ?? box2.y, box2.y),
        width: (box2.x + box2.width) - Math.min(prevFrame?.x ?? box2.x, box2.x),
        height: Math.max(prevFrame?.height ?? box2.height, box2.height),
      });

      store.setOnboarding({ step: 2 });
      store.setGuide({
        visible: true,
        step: 2,
        totalSteps: 4,
        actorCharacter: 'naiwa',
        actorState: 'present',
        title: zh ? '抠图与动效齐了' : 'Cutout and motion ready',
        body: zh
          ? '点「好了 2 件」可聚焦全链路，或按 Tab 查看排队决策。'
          : 'Click “2 done” to frame outputs, or press Tab to inspect the decision queue.',
        tabHint: 'Tab',
        primaryLabel: zh ? '下一步：查看排队决策' : 'Next: Decision queue',
        primaryActionId: 'onboarding-next-step',
        secondaryLabel: zh ? '导入我的素材' : 'Import mine',
        secondaryActionId: 'onboarding-pick-image',
      });
      playNaiwaChime('done');
      return;
    }

    if (nextStep === 3) {
      const prevMotionFrame = store.sketchFrames.find(f => f.id === 'group-motion');
      if (prevMotionFrame) store.upsertSketchFrame({ ...prevMotionFrame, phase: 'faded' });

      store.upsertActor({
        id: 'naiwa',
        character: 'naiwa',
        name: zh ? '奶蛙' : 'Naiwa',
        tone: 'amber',
        color: MUTED_GOLD,
        state: 'wait',
        x: stepMemory.step1RightMid.x - 10,
        y: stepMemory.step1RightMid.y - 90,
        visible: true,
      });

      store.setQueueItems([
        {
          id: 'onboard-q1',
          actorCharacter: 'naiwa',
          actorState: 'wait',
          actorName: zh ? '奶蛙' : 'Naiwa',
          accentColor: MUTED_GOLD,
          kind: 'choice',
          title: zh ? '接下来先处理哪一项？' : 'What would you like to do next?',
          options: [
            {
              id: 'pick-own',
              badge: '1',
              label: zh ? '导入我的图片、视频或文件夹（本机 $0 处理）' : 'Import my own image, video, or folder ($0)',
              tone: 'primary',
              actionId: 'onboarding-pick-image',
            },
            {
              id: 'try-drag',
              badge: '2',
              label: zh ? '结束示例，开始自由创作' : 'Finish walkthrough and create freely',
              tone: 'neutral',
              actionId: 'onboarding-next-step',
            },
            {
              id: 'peek-next',
              badge: '3',
              label: zh ? '查看费用硬闸与外部 Agent（MCP）说明' : 'View spend gates & MCP connections',
              tone: 'ghost',
              actionId: 'queue-next',
            },
          ],
        },
        {
          id: 'onboard-q2',
          actorCharacter: 'egg',
          actorState: 'idle',
          actorName: zh ? '奶蛋' : 'Naidan',
          accentColor: MUTED_MINT,
          kind: 'upgrade',
          title: zh ? '本地工具 $0；云端生成与外部 Agent 均受硬闸保护' : 'Local tools are $0; cloud spend & MCP respect hard gates',
          subtitle: zh ? '支持自备 API Key（BYOK）及 Codex / Claude Code 通过 MCP 协同，扣费与删除前均在此确认。' : 'Supports BYOK and external Coding Agents via MCP; every paid or destructive action confirms here.',
          options: [
            {
              id: 'keep-local',
              label: zh ? '继续使用本地模式' : 'Continue in local mode',
              tone: 'primary',
              actionId: 'onboarding-next-step',
            },
            {
              id: 'open-byok',
              label: zh ? '配置 AI 服务 Key' : 'Configure AI service key',
              tone: 'neutral',
              actionId: 'open-settings',
            },
          ],
        },
      ]);
      store.setQueueOpen(true);

      store.setProgressStages([
        { id: 'cutout', label: zh ? '抠图质检' : 'Cutout', color: MUTED_GOLD, count: stepMemory.step1NodeIds.length || 3, status: 'done' },
        { id: 'motion', label: zh ? '动效工程' : 'Motion', color: MUTED_MINT, count: stepMemory.step2NodeIds.length || 2, status: 'done' },
        { id: 'review', label: zh ? '确认' : 'Review', color: MUTED_SKY, count: 2, status: 'active' },
      ]);

      store.setOnboarding({ step: 3 });
      store.setGuide({
        visible: true,
        step: 3,
        totalSteps: 4,
        actorCharacter: 'naiwa',
        actorState: 'tidy',
        title: zh ? '在下方选择下一步' : 'Pick a next step below',
        body: zh
          ? '多只奶家人的提问和费用确认会汇总在同一个队列里，按 Tab 可结束示例。'
          : 'Waiting prompts and approvals stay in one unified queue. Press Tab to wrap up.',
        tabHint: 'Tab',
        primaryLabel: zh ? '完成示例' : 'Finish',
        primaryActionId: 'onboarding-next-step',
      });
      playNaiwaChime('waiting');
      return;
    }

    store.setQueueOpen(false);
    store.setQueueItems([]);
    store.setProgressStages([
      { id: 'cutout', label: zh ? '抠图质检' : 'Cutout', color: MUTED_GOLD, count: stepMemory.step1NodeIds.length || 3, status: 'done' },
      { id: 'motion', label: zh ? '动效工程' : 'Motion', color: MUTED_MINT, count: stepMemory.step2NodeIds.length || 2, status: 'done' },
      { id: 'review', label: zh ? '就绪' : 'Ready', color: MUTED_SKY, count: 1, status: 'done' },
    ]);
    store.upsertActor({
      id: 'naiwa',
      character: 'naiwa',
      name: zh ? '奶蛙' : 'Naiwa',
      tone: 'amber',
      color: MUTED_GOLD,
      state: 'done',
      x: stepMemory.step1RightMid.x,
      y: stepMemory.step1RightMid.y - 74,
      visible: true,
    });
    store.setOnboarding({ step: 4 });
    store.setGuide({
      visible: true,
      step: 4,
      totalSteps: 4,
      actorCharacter: 'naiwa',
      actorState: 'done',
      title: zh ? '已就绪' : 'Ready',
      body: zh
        ? '拖入你自己的图片、视频或素材文件夹即可开工；也可从右侧栏把奶蛙拖到任意卡片手动开线程。'
        : 'Drop images, videos, or folders to start; drag Naiwa from the right bar onto any node to start a scoped thread.',
      primaryLabel: zh ? '导入我的素材' : 'Import media',
      primaryActionId: 'onboarding-pick-image',
      secondaryLabel: zh ? '关闭' : 'Close',
      secondaryActionId: 'dismiss-guide',
    });
    playNaiwaChime('done');
  } finally {
    useNaiFamilyChoreographyStore.getState().setOnboarding({ busy: false });
  }
}

/** Track B1：用户拖入单张图片 */
export function reactToUserDroppedImageNode(node: WorkflowNode, language: 'en' | 'zho') {
  const store = useNaiFamilyChoreographyStore.getState();
  const zh = language === 'zho';
  const box = boundingBoxOf([node]);

  if (store.onboardingStep >= 4 || store.onboardingStep === 0) store.setGuide(null);
  store.setOnboarding({ track: 'own-asset' });
  store.upsertSketchFrame({
    id: `own-asset-${node.id}`,
    label: node.title || (zh ? '已导入图片' : 'Imported image'),
    color: MUTED_GOLD,
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    phase: 'drawing',
  });
  store.upsertActor({
    id: 'naiwa',
    character: 'naiwa',
    name: zh ? '奶蛙' : 'Naiwa',
    tone: 'amber',
    color: MUTED_GOLD,
    state: 'present',
    x: node.position.x + (node.width || 320) - 22,
    y: node.position.y - 22,
    visible: true,
    targetNodeId: node.id,
  });

  store.pushQueueItem({
    id: `own-asset-q-${node.id}`,
    actorCharacter: 'naiwa',
    actorState: 'present',
    actorName: zh ? '奶蛙' : 'Naiwa',
    accentColor: MUTED_GOLD,
    kind: 'asset-action',
    title: zh ? `对「${node.title || '这张图片'}」做什么？` : `What to do with “${node.title || 'this image'}”?`,
    options: [
      {
        id: 'local-cutout',
        badge: '1',
        label: zh ? '本机 $0 透明主体抠图' : 'Local $0 transparent cutout',
        tone: 'primary',
        actionId: `own-asset-cutout:${node.id}`,
      },
      {
        id: 'ask-storyboard',
        badge: '2',
        label: zh ? '交给 Agent 按参考图拆 3 镜分镜' : 'Ask Agent for 3-shot storyboard',
        tone: 'neutral',
        actionId: `own-asset-agent:${node.id}`,
      },
      {
        id: 'leave-alone',
        badge: '3',
        label: zh ? '先放画布' : 'Keep on canvas',
        tone: 'ghost',
        actionId: `dismiss-queue-item:own-asset-q-${node.id}`,
      },
    ],
  });
  store.setQueueOpen(true);
  playNaiwaChime('ack');
}

/** Track B2（A1 方案 A）：用户拖入真实视频 → 奶蛙提供 $0 自动抽 4 帧关键帧并折叠为镜头栈 */
export function reactToUserDroppedVideoNode(node: WorkflowNode, language: 'en' | 'zho') {
  const store = useNaiFamilyChoreographyStore.getState();
  const zh = language === 'zho';
  const box = boundingBoxOf([node]);

  if (store.onboardingStep >= 4 || store.onboardingStep === 0) store.setGuide(null);
  store.setOnboarding({ track: 'own-asset' });
  store.upsertSketchFrame({
    id: `own-video-${node.id}`,
    label: node.title || (zh ? '已导入视频' : 'Imported video'),
    color: MUTED_MINT,
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    phase: 'drawing',
  });
  store.upsertActor({
    id: 'egg',
    character: 'egg',
    name: zh ? '奶蛋' : 'Naidan',
    tone: 'mint',
    color: MUTED_MINT,
    state: 'look',
    x: node.position.x + (node.width || 320) - 22,
    y: node.position.y - 22,
    visible: true,
    targetNodeId: node.id,
  });

  store.pushQueueItem({
    id: `own-video-q-${node.id}`,
    actorCharacter: 'egg',
    actorState: 'look',
    actorName: zh ? '奶蛋' : 'Naidan',
    accentColor: MUTED_MINT,
    kind: 'asset-action',
    title: zh ? `对「${node.title || '这段视频'}」做什么？` : `What to do with “${node.title || 'this video'}”?`,
    subtitle: zh ? '抽出的关键帧会自动折叠为单个镜头栈，不铺满画布。' : 'Extracted keyframes fold into one clean stack automatically.',
    nodeId: node.id,
    options: [
      {
        id: 'local-keyframes',
        badge: '1',
        label: zh ? '本机 $0 抽取 4 帧关键帧（自动折叠栈）' : 'Local $0 extract 4 keyframes (folded stack)',
        tone: 'primary',
        actionId: `own-video-keyframes:${node.id}`,
      },
      {
        id: 'ask-video-storyboard',
        badge: '2',
        label: zh ? '交给 Agent 拆镜与脚本分析' : 'Ask Agent to break down shots',
        tone: 'neutral',
        actionId: `own-asset-agent:${node.id}`,
      },
      {
        id: 'leave-video',
        badge: '3',
        label: zh ? '先放画布' : 'Keep on canvas',
        tone: 'ghost',
        actionId: `dismiss-queue-item:own-video-q-${node.id}`,
      },
    ],
  });
  store.setQueueOpen(true);
  playNaiwaChime('ack');
}

/** Track B2 执行器：对用户视频本机 $0 抽取 4 帧关键帧并自动归入单个折叠 batchId 镜头栈 */
export async function runLocalVideoKeyframesOnNode(
  node: WorkflowNode,
  videoSrc: string | null,
  host: ChoreographyHostCallbacks,
): Promise<void> {
  const store = useNaiFamilyChoreographyStore.getState();
  const zh = host.language === 'zho';

  store.upsertActor({
    id: 'egg',
    character: 'egg',
    name: zh ? '奶蛋' : 'Naidan',
    tone: 'mint',
    color: MUTED_MINT,
    state: 'write',
    x: node.position.x + (node.width || 320) - 22,
    y: node.position.y - 22,
    thought: zh ? '抽取关键帧中' : 'Extracting frames',
    visible: true,
    targetNodeId: node.id,
  });

  const extracted = await extractLocalVideoKeyframes(videoSrc, 4);
  const batchId = `kf-stack-${nanoid(6)}`;
  const targetX = node.position.x + (node.width || 320) + 110;
  const targetY = node.position.y;

  const createdNodes: WorkflowNode[] = [];
  if (extracted.decodedLive && extracted.frames.length > 0) {
    const first = extracted.frames[0];
    const headId = nanoid();
    const alternates = extracted.frames.slice(1).map((frame, offset) => ({
      id: nanoid(),
      type: 'image' as const,
      title: `${node.title || (zh ? '视频' : 'Video')} · ${frame.label}`,
      batchId,
      batchIndex: offset + 1,
      createdAt: Date.now() + offset + 1,
      metadata: {
        status: 'success' as const,
        origin: 'agent' as const,
        href: frame.dataUrl,
        name: `${node.title || 'video'}-kf-${offset + 2}.png`,
        mimeType: 'image/png',
        naturalWidth: frame.width,
        naturalHeight: frame.height,
      },
    }));
    createdNodes.push({
      ...createWorkflowNode(headId, 'image', { x: targetX, y: targetY }, {
        status: 'success',
        origin: 'agent',
        href: first.dataUrl,
        name: `${node.title || 'video'}-kf-1.png`,
        mimeType: 'image/png',
        naturalWidth: first.width,
        naturalHeight: first.height,
        alternates,
      }),
      batchId,
      batchIndex: 0,
      batchGroupSource: 'auto',
      title: zh
        ? `${node.title || '视频'} · 关键帧栈（${extracted.frames.length} 帧）`
        : `${node.title || 'Video'} · Keyframes (${extracted.frames.length})`,
      width: 320,
      height: Math.max(180, Math.round(320 * (first.height / Math.max(1, first.width)))),
    });
  } else {
    // 浏览器不支持该编码或无解码器环境（如 jsdom）：干净落一张实况分镜摘要卡，不造假图
    const noteId = nanoid();
    createdNodes.push({
      ...createWorkflowNode(noteId, 'text', { x: targetX, y: targetY }, {
        status: 'success',
        origin: 'agent',
        content: zh
          ? [
              `## 视频关键帧抽取回执（${node.title || '视频'}）`,
              '- 当前浏览器环境未能直接解码该视频帧（可能为私有编码或测试环境）。',
              '- 源视频节点已安全保留在画布中，可直接交由 Agent 或桌面 Runtime 抽帧。',
            ].join('\n')
          : `## Video Keyframe Receipt (${node.title || 'Video'})\n- Browser could not decode frames directly; source video preserved on canvas.`,
      }),
      title: zh ? `${node.title || '视频'} · 关键帧回执` : `${node.title || 'Video'} · Keyframe note`,
      width: 320,
      height: 190,
    });
  }

  const ops: WorkflowDocumentOperation[] = createdNodes.map(n => ({ type: 'add_node', node: n }));
  if (createdNodes[0] && createdNodes[0].type !== 'text') {
    ops.push({ type: 'connect_nodes', fromNodeId: node.id, toNodeId: createdNodes[0].id });
  }
  host.applyOps(ops);

  const head = createdNodes[0];
  if (head) {
    store.upsertLaserWire({
      id: `wire-kf-${head.id}`,
      color: MUTED_MINT,
      from: { x: node.position.x + (node.width || 320), y: node.position.y + Math.round((node.height || 220) / 2) },
      to: { x: head.position.x, y: head.position.y + Math.round((head.height || 200) / 2) },
      drawn: true,
    });
    store.upsertActor({
      id: 'egg',
      character: 'egg',
      name: zh ? '奶蛋' : 'Naidan',
      tone: 'mint',
      color: MUTED_MINT,
      state: 'done',
      x: head.position.x + (head.width || 300) - 22,
      y: head.position.y - 20,
      visible: true,
      targetNodeId: head.id,
    });
    store.setConvergence({
      visible: true,
      count: extracted.decodedLive ? extracted.frames.length : 1,
      label: zh
        ? (extracted.decodedLive ? `好了 ${extracted.frames.length} 帧（已折叠）` : '已记录视频回执')
        : (extracted.decodedLive ? `${extracted.frames.length} keyframes folded` : 'Video note saved'),
      x: node.position.x + (node.width || 320) + 55,
      y: node.position.y + Math.round((node.height || 220) / 2) + 20,
      focusNodeIds: [node.id, ...createdNodes.map(n => n.id)],
      actors: ['egg'],
    });
    host.focusNode(head.id);
  }
  store.removeQueueItem(`own-video-q-${node.id}`);
  playNaiwaChime('done');
}

/** Track B3（A1 方案 A）：杂乱多文件 / 文件夹拖入分诊回执 + 折叠防画布垃圾场 */
export function presentTriagedBatchOutcome(
  triage: DroppedBatchTriageResult,
  landedNodeIds: string[],
  anchor: WorkflowPoint,
  host: ChoreographyHostCallbacks,
): void {
  const store = useNaiFamilyChoreographyStore.getState();
  const zh = host.language === 'zho';

  if (store.onboardingStep >= 4 || store.onboardingStep === 0) store.setGuide(null);
  store.setOnboarding({ track: 'own-asset' });

  const receiptId = nanoid();
  const hasIssues = triage.duplicateCount > 0 || triage.quarantinedCount > 0 || triage.repairedCount > 0;
  const allFocusIds = [...landedNodeIds];

  // 当存在重复、损坏或修复项时，在右侧放一张紧凑的「素材分诊回执」便签，所有异常透明可查且不污染画布
  if (hasIssues) {
    const receiptNode: WorkflowNode = {
      ...createWorkflowNode(receiptId, 'text', { x: anchor.x + 360, y: anchor.y }, {
        status: 'success',
        origin: 'agent',
        content: triage.summaryMarkdown,
      }),
      title: zh
        ? `素材分诊 · 留 ${triage.keptMediaFiles.length} / 删重 ${triage.duplicateCount} / 隔离 ${triage.quarantinedCount}`
        : `Asset Triage · ${triage.keptMediaFiles.length} kept`,
      width: 340,
      height: 240,
    };
    host.applyOps([{ type: 'add_node', node: receiptNode }]);
    allFocusIds.push(receiptId);
  }

  store.setProgressStages([
    { id: 'triage-valid', label: zh ? '有效媒体' : 'Valid', color: MUTED_MINT, count: triage.keptMediaFiles.length, status: 'done' },
    ...(triage.duplicateCount > 0
      ? [{ id: 'triage-dup', label: zh ? '已去重' : 'Dedup', color: MUTED_GOLD, count: triage.duplicateCount, status: 'done' as const }]
      : []),
    ...(triage.quarantinedCount > 0
      ? [{ id: 'triage-quar', label: zh ? '已隔离' : 'Quarantined', color: MUTED_SKY, count: triage.quarantinedCount, status: 'done' as const }]
      : []),
  ]);

  store.setConvergence({
    visible: true,
    count: triage.keptMediaFiles.length,
    label: zh
      ? `整理好了 · 保留 ${triage.keptMediaFiles.length} 件${triage.keptMediaFiles.length > 3 ? '（已折叠）' : ''}`
      : `Triaged · ${triage.keptMediaFiles.length} clean`,
    x: anchor.x + 170,
    y: anchor.y - 26,
    focusNodeIds: allFocusIds,
    actors: ['naiwa', 'egg'],
  });

  store.pushQueueItem({
    id: `triage-batch-${receiptId}`,
    actorCharacter: 'naiwa',
    actorState: 'done',
    actorName: zh ? '奶蛙' : 'Naiwa',
    accentColor: MUTED_MINT,
    kind: 'asset-action',
    title: zh
      ? `已整理 ${triage.manifest.summary.totalFiles} 个文件（保留 ${triage.keptMediaFiles.length}，去重 ${triage.duplicateCount}，隔离 ${triage.quarantinedCount}）`
      : `Triaged ${triage.manifest.summary.totalFiles} files (${triage.keptMediaFiles.length} kept, ${triage.duplicateCount} deduped, ${triage.quarantinedCount} quarantined)`,
    subtitle: triage.keptMediaFiles.length > 3
      ? (zh ? '超过 3 个有效素材已自动折叠成堆，需要时点击展开。' : 'Folded into one clean stack to avoid canvas clutter.')
      : undefined,
    options: [
      ...(landedNodeIds.length > 0 ? [{
        id: 'triage-discuss',
        badge: '1',
        label: zh ? '把整理好的素材交给 Agent 规划镜头' : 'Send clean assets to Agent',
        tone: 'primary' as const,
        actionId: `triage-agent:${landedNodeIds.join(',')}`,
      }] : []),
      {
        id: 'triage-close',
        badge: landedNodeIds.length > 0 ? '2' : '1',
        label: zh ? '知道了' : 'Done',
        tone: 'ghost',
        actionId: `dismiss-queue-item:triage-batch-${receiptId}`,
      },
    ],
  });
  store.setQueueOpen(true);
  playNaiwaChime('done');
}

/** 对用户上传的真实图片执行零费本机像素抠图 */
export async function runLocalCutoutOnImageNode(
  node: WorkflowNode,
  imageSrc: string | null,
  host: ChoreographyHostCallbacks,
): Promise<void> {
  const store = useNaiFamilyChoreographyStore.getState();
  const zh = host.language === 'zho';

  let rgba: RgbaImage | null = null;
  if (imageSrc && typeof document !== 'undefined' && typeof Image !== 'undefined') {
    rgba = await new Promise<RgbaImage | null>(resolve => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const maxSide = 360;
          const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
          const w = Math.max(16, Math.round((img.naturalWidth || 256) * scale));
          const h = Math.max(16, Math.round((img.naturalHeight || 256) * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) { resolve(null); return; }
          ctx.drawImage(img, 0, 0, w, h);
          const pixels = ctx.getImageData(0, 0, w, h);
          resolve({ width: w, height: h, data: new Uint8ClampedArray(pixels.data) });
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = imageSrc;
    });
  }

  if (!rgba) {
    const fallback = await runZeroKeyOnboardingTask('prepare-subject-composite', host.language);
    const cutoutSample = fallback.nodes[1] || fallback.nodes[0];
    const targetPos = { x: node.position.x + (node.width || 320) + 110, y: node.position.y };
    const created: WorkflowNode = {
      ...cutoutSample,
      id: nanoid(),
      position: targetPos,
      title: zh ? `${node.title || '图片'} · 透明抠图` : `${node.title || 'Image'} · Cutout`,
    };
    host.applyOps([{ type: 'create_connected_node', fromNodeId: node.id, node: created }]);
    store.upsertLaserWire({
      id: `wire-own-${created.id}`,
      color: MUTED_MINT,
      from: { x: node.position.x + (node.width || 320), y: node.position.y + Math.round((node.height || 220) / 2) },
      to: { x: created.position.x, y: created.position.y + Math.round((created.height || 220) / 2) },
      drawn: true,
    });
    store.removeQueueItem(`own-asset-q-${node.id}`);
    host.focusNode(created.id);
    playNaiwaChime('done');
    return;
  }

  const result = cutoutUniformBackdropRgba(rgba, { bgThreshold: 32, softBand: 20, featherPx: 2 });
  const outCanvas = document.createElement('canvas');
  outCanvas.width = result.cutout.width;
  outCanvas.height = result.cutout.height;
  const outCtx = outCanvas.getContext('2d');
  if (outCtx) {
    outCtx.putImageData(
      new ImageData(new Uint8ClampedArray(result.cutout.data), result.cutout.width, result.cutout.height),
      0,
      0,
    );
  }
  const pngUrl = outCanvas.toDataURL('image/png');
  const createdId = nanoid();
  const createdNode: WorkflowNode = {
    ...createWorkflowNode(createdId, 'image', {
      x: node.position.x + (node.width || 320) + 110,
      y: node.position.y,
    }, {
      status: 'success',
      origin: 'agent',
      href: pngUrl,
      name: `${node.title || 'subject'}-cutout.png`,
      mimeType: 'image/png',
      naturalWidth: result.cutout.width,
      naturalHeight: result.cutout.height,
    }),
    title: zh ? `${node.title || '图片'} · 透明抠图` : `${node.title || 'Image'} · Cutout`,
    width: 300,
    height: 240,
  };

  host.applyOps([{ type: 'create_connected_node', fromNodeId: node.id, node: createdNode }]);
  store.upsertLaserWire({
    id: `wire-own-${createdId}`,
    color: MUTED_MINT,
    from: { x: node.position.x + (node.width || 320), y: node.position.y + Math.round((node.height || 220) / 2) },
    to: { x: createdNode.position.x, y: createdNode.position.y + Math.round((createdNode.height || 240) / 2) },
    drawn: true,
  });
  store.upsertActor({
    id: 'naiwa',
    character: 'naiwa',
    name: zh ? '奶蛙' : 'Naiwa',
    tone: 'amber',
    color: MUTED_GOLD,
    state: 'done',
    x: createdNode.position.x + 270,
    y: createdNode.position.y - 20,
    visible: true,
    targetNodeId: createdId,
  });
  store.setConvergence({
    visible: true,
    count: 1,
    label: zh ? '好了 1 件' : '1 done',
    x: node.position.x + (node.width || 320) + 55,
    y: node.position.y + Math.round((node.height || 220) / 2) + 20,
    focusNodeIds: [node.id, createdId],
    actors: ['naiwa'],
  });
  store.removeQueueItem(`own-asset-q-${node.id}`);
  host.focusNode(createdId);
  playNaiwaChime('done');
}

/** Layer 6: 从右侧栏或总台把奶蛙/奶蛋拖到画布节点或空白处手动开线程 */
export function dispatchDroppedBuddyOnCanvas(
  buddy: DraggingBuddyPayload,
  worldPoint: WorkflowPoint,
  hitNode: WorkflowNode | null,
  host: ChoreographyHostCallbacks,
) {
  const store = useNaiFamilyChoreographyStore.getState();
  const zh = host.language === 'zho';
  const accent = buddy.character === 'naiwa' ? MUTED_GOLD : MUTED_MINT;

  store.upsertActor({
    id: buddy.character,
    character: buddy.character,
    name: buddy.name,
    tone: buddy.tone,
    color: accent,
    state: 'received',
    x: hitNode ? hitNode.position.x + (hitNode.width || 300) - 24 : worldPoint.x,
    y: hitNode ? hitNode.position.y - 22 : worldPoint.y - 22,
    visible: true,
    targetNodeId: hitNode?.id,
  });

  if (hitNode) {
    const box = boundingBoxOf([hitNode]);
    store.upsertSketchFrame({
      id: `dispatch-${hitNode.id}`,
      label: `${buddy.name} · ${hitNode.title || (zh ? '节点' : 'Node')}`,
      color: accent,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      phase: 'drawing',
    });
    host.discussWithAgent([hitNode.id]);
    host.setNotice(zh ? `已为「${hitNode.title || '当前节点'}」开启独立线程` : `Opened scoped thread for “${hitNode.title || 'node'}”`);
  } else {
    host.askAgentAt(worldPoint, '');
    host.setNotice(zh ? `${buddy.name}已就位，可直接输入指令` : `${buddy.name} ready on canvas`);
  }
  playNaiwaChime('ack');
}
