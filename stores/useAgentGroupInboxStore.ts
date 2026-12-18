import { create } from 'zustand';
import type { WorkflowReferenceRegion } from '../types/workflowStoreContracts';

/** 视觉局部圈选上下文：从画布节点拖拽框选后直接注入 Agent 提示词与局部零漂移修复工具。 */
export interface AgentVisualRegionContext {
  nodeId: string;
  nodeTitle: string;
  region: WorkflowReferenceRegion;
  featherPx?: number;
}

/** 将归一化框选区域编码为结构化指令，供内置 Agent 直接调 iris_localized_repair_qa 或局部编辑工具。 */
export function formatVisualRegionDirective(ctx: AgentVisualRegionContext): string {
  const { x, y, w, h } = ctx.region;
  return `[iris:region nodeId="${ctx.nodeId}" title="${ctx.nodeTitle}" x=${x.toFixed(3)} y=${y.toFixed(3)} w=${w.toFixed(3)} h=${h.toFixed(3)} featherPx=${ctx.featherPx ?? 4}]\n请仅修改「${ctx.nodeTitle}」的框选局部区域，并调用 iris_localized_repair_qa 锁死框选外区域 0 像素漂移：`;
}

/** A canvas group or Hark media connector payload handed to the shared Agent panel. */
export interface AgentGroupPayload {
  nodeIds: string[];
  label: string;
  batchId?: string;
  visualRegion?: AgentVisualRegionContext;
  /** Optional pre-filled instruction injected into the shared composer (e.g. voiceover/cut/BYOA continuation). */
  prompt?: string;
  /** 与 prompt 一起：面板连好后按正常发送路径直接发出（空画布输入框）；输入框里已有草稿时只填入、不自动发。 */
  autoSend?: boolean;
}

/** A Context Card's 「继续讨论」 handed to the side Agent panel. The panel decides open-vs-new from the card itself. */
export interface AgentDiscussionPayload {
  projectId: string;
  cardNodeId: string;
}

interface AgentGroupInboxState {
  pendingGroup: AgentGroupPayload | null;
  pendingDiscussion: AgentDiscussionPayload | null;
  push: (payload: AgentGroupPayload) => void;
  consume: () => AgentGroupPayload | null;
  pushDiscussion: (payload: AgentDiscussionPayload) => void;
  consumeDiscussion: () => AgentDiscussionPayload | null;
}

export const useAgentGroupInboxStore = create<AgentGroupInboxState>((set, get) => ({
  pendingGroup: null,
  pendingDiscussion: null,
  push: payload => set({ pendingGroup: { ...payload, nodeIds: [...new Set(payload.nodeIds)] } }),
  consume: () => {
    const pending = get().pendingGroup;
    if (!pending) return null;
    set({ pendingGroup: null });
    return pending;
  },
  pushDiscussion: payload => set({ pendingDiscussion: { ...payload } }),
  consumeDiscussion: () => {
    const pending = get().pendingDiscussion;
    if (!pending) return null;
    set({ pendingDiscussion: null });
    return pending;
  },
}));

export const pushAgentGroup = (payload: AgentGroupPayload) => useAgentGroupInboxStore.getState().push(payload);

export const consumeAgentGroup = () => useAgentGroupInboxStore.getState().consume();

export const pushAgentDiscussion = (payload: AgentDiscussionPayload) => useAgentGroupInboxStore.getState().pushDiscussion(payload);
