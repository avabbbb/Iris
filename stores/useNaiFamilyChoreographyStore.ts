// Iris 奶家人（奶蛙 × 奶蛋）6 层深互动编排引擎的轻量纯 UI 瞬态 Store
// 严守单一权威：
// - 只存放瞬态空间动画与 HUD 编排状态（画框/拉线/角色坐标/顶部色点进度/好了N件汇合/1/N决策队列/向导避让/拖拽派活）；
// - 绝不存储聊天消息、不复制 Workflow 节点数据、不绕过 agentToolPolicy 的 spend/delete 硬闸。
import { create } from 'zustand';
import type { NaiFamilyCharacter, NaiFamilyState, NaiwaSpriteTone } from './useNaiwaSpriteStore';

export interface SketchGroupFrame {
  id: string;
  label: string;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
  phase: 'drawing' | 'drawn' | 'faded';
}

export interface LaserWireSpec {
  id: string;
  color: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  drawn: boolean;
}

export interface StageActorSpec {
  id: string;
  character: NaiFamilyCharacter;
  name: string;
  tone: NaiwaSpriteTone;
  color: string;
  state: NaiFamilyState;
  x: number;
  y: number;
  thought?: string;
  visible: boolean;
  targetNodeId?: string;
}

export interface ProgressStageItem {
  id: string;
  label: string;
  color: string;
  count: number;
  status: 'pending' | 'active' | 'done';
}

export interface ConvergenceReceipt {
  visible: boolean;
  count: number;
  label: string;
  x: number;
  y: number;
  focusNodeIds: string[];
  actors: NaiFamilyCharacter[];
}

export interface DecisionQueueOption {
  id: string;
  badge?: string;
  label: string;
  tone?: 'primary' | 'neutral' | 'ghost';
  actionId: string;
}

export interface DecisionQueueEntry {
  id: string;
  actorCharacter: NaiFamilyCharacter;
  actorState: NaiFamilyState;
  actorName: string;
  accentColor: string;
  kind: 'choice' | 'approval' | 'upgrade' | 'asset-action';
  title: string;
  subtitle?: string;
  nodeId?: string;
  options: DecisionQueueOption[];
}

export interface ContextualGuideState {
  visible: boolean;
  step: number;
  totalSteps: number;
  actorCharacter: NaiFamilyCharacter;
  actorState: NaiFamilyState;
  title: string;
  body: string;
  tabHint?: string;
  primaryLabel?: string;
  primaryActionId?: string;
  secondaryLabel?: string;
  secondaryActionId?: string;
}

export interface DraggingBuddyPayload {
  character: NaiFamilyCharacter;
  name: string;
  tone: NaiwaSpriteTone;
}

export const NAIFAMILY_DRAG_MIME = 'application/x-iris-naifamily-buddy';

export interface NaiFamilyChoreographyState {
  projectId: string | null;
  /** MagicOS 防画布过载：all = 全部探索节点；sequence = 仅聚焦主成片 Sequence 成果 */
  canvasLayerView: 'all' | 'sequence';
  sketchFrames: SketchGroupFrame[];
  laserWires: LaserWireSpec[];
  actors: StageActorSpec[];
  progressStages: ProgressStageItem[];
  convergence: ConvergenceReceipt | null;
  queueItems: DecisionQueueEntry[];
  queueOpen: boolean;
  queueIndex: number;
  guide: ContextualGuideState | null;
  onboardingTrack: 'idle' | 'zero-key' | 'own-asset';
  onboardingStep: 0 | 1 | 2 | 3 | 4;
  onboardingBusy: boolean;
  onboardingDismissed: boolean;
  draggingBuddy: DraggingBuddyPayload | null;
  hoveredDropNodeId: string | null;

  setProjectScope: (projectId: string) => void;
  setCanvasLayerView: (mode: 'all' | 'sequence') => void;
  setSketchFrames: (frames: SketchGroupFrame[]) => void;
  upsertSketchFrame: (frame: SketchGroupFrame) => void;
  setLaserWires: (wires: LaserWireSpec[]) => void;
  upsertLaserWire: (wire: LaserWireSpec) => void;
  setActors: (actors: StageActorSpec[]) => void;
  upsertActor: (actor: StageActorSpec) => void;
  setProgressStages: (stages: ProgressStageItem[]) => void;
  setConvergence: (receipt: ConvergenceReceipt | null) => void;
  setQueueItems: (items: DecisionQueueEntry[]) => void;
  pushQueueItem: (item: DecisionQueueEntry) => void;
  removeQueueItem: (id: string) => void;
  setQueueOpen: (open: boolean) => void;
  nextQueueItem: () => void;
  setGuide: (guide: ContextualGuideState | null) => void;
  setOnboarding: (patch: {
    track?: 'idle' | 'zero-key' | 'own-asset';
    step?: 0 | 1 | 2 | 3 | 4;
    busy?: boolean;
    dismissed?: boolean;
  }) => void;
  setDraggingBuddy: (buddy: DraggingBuddyPayload | null) => void;
  setHoveredDropNodeId: (nodeId: string | null) => void;
  resetVisuals: () => void;
}

const INITIAL_VISUALS = {
  canvasLayerView: 'all' as 'all' | 'sequence',
  sketchFrames: [] as SketchGroupFrame[],
  laserWires: [] as LaserWireSpec[],
  actors: [] as StageActorSpec[],
  progressStages: [] as ProgressStageItem[],
  convergence: null as ConvergenceReceipt | null,
  queueItems: [] as DecisionQueueEntry[],
  queueOpen: false,
  queueIndex: 0,
  guide: null as ContextualGuideState | null,
  onboardingTrack: 'idle' as const,
  onboardingStep: 0 as const,
  onboardingBusy: false,
  draggingBuddy: null as DraggingBuddyPayload | null,
  hoveredDropNodeId: null as string | null,
};

export const useNaiFamilyChoreographyStore = create<NaiFamilyChoreographyState>((set, get) => ({
  projectId: null,
  onboardingDismissed: false,
  ...INITIAL_VISUALS,

  setProjectScope: projectId => {
    if (get().projectId === projectId) return;
    set({ projectId, ...INITIAL_VISUALS });
  },

  setCanvasLayerView: canvasLayerView => set({ canvasLayerView }),

  setSketchFrames: sketchFrames => set({ sketchFrames }),
  upsertSketchFrame: frame =>
    set(state => {
      const idx = state.sketchFrames.findIndex(item => item.id === frame.id);
      if (idx === -1) return { sketchFrames: [...state.sketchFrames, frame] };
      const next = [...state.sketchFrames];
      next[idx] = frame;
      return { sketchFrames: next };
    }),

  setLaserWires: laserWires => set({ laserWires }),
  upsertLaserWire: wire =>
    set(state => {
      const idx = state.laserWires.findIndex(item => item.id === wire.id);
      if (idx === -1) return { laserWires: [...state.laserWires, wire] };
      const next = [...state.laserWires];
      next[idx] = wire;
      return { laserWires: next };
    }),

  setActors: actors => set({ actors }),
  upsertActor: actor =>
    set(state => {
      const idx = state.actors.findIndex(item => item.id === actor.id);
      if (idx === -1) return { actors: [...state.actors, actor] };
      const next = [...state.actors];
      next[idx] = actor;
      return { actors: next };
    }),

  setProgressStages: progressStages => set({ progressStages }),
  setConvergence: convergence => set({ convergence }),

  setQueueItems: queueItems =>
    set(state => ({
      queueItems,
      queueIndex: queueItems.length === 0 ? 0 : Math.min(state.queueIndex, queueItems.length - 1),
      queueOpen: queueItems.length === 0 ? false : state.queueOpen,
    })),

  pushQueueItem: item =>
    set(state => {
      const filtered = state.queueItems.filter(existing => existing.id !== item.id);
      return { queueItems: [...filtered, item] };
    }),

  removeQueueItem: id =>
    set(state => {
      const next = state.queueItems.filter(item => item.id !== id);
      return {
        queueItems: next,
        queueIndex: next.length === 0 ? 0 : Math.min(state.queueIndex, next.length - 1),
        queueOpen: next.length === 0 ? false : state.queueOpen,
      };
    }),

  setQueueOpen: queueOpen => set({ queueOpen }),
  nextQueueItem: () =>
    set(state => ({
      queueIndex: state.queueItems.length > 0 ? (state.queueIndex + 1) % state.queueItems.length : 0,
    })),

  setGuide: guide => set({ guide }),
  setOnboarding: patch =>
    set(state => ({
      onboardingTrack: patch.track ?? state.onboardingTrack,
      onboardingStep: patch.step ?? state.onboardingStep,
      onboardingBusy: patch.busy ?? state.onboardingBusy,
      onboardingDismissed: patch.dismissed ?? state.onboardingDismissed,
    })),

  setDraggingBuddy: draggingBuddy => set({ draggingBuddy }),
  setHoveredDropNodeId: hoveredDropNodeId => set({ hoveredDropNodeId }),
  resetVisuals: () => set({ ...INITIAL_VISUALS }),
}));
