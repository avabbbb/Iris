import { create } from 'zustand';
import type { WorkflowClipPayload } from '../types/workflowStoreContracts';

export interface ClipItem {
  id: string;
  kind: 'image' | 'video';
  blob: Blob;
  mimeType: string;
  name: string;
  naturalWidth?: number;
  naturalHeight?: number;
  sourceView: 'workflow';
}

interface ClipboardState {
  items: ClipItem[];
  /** 画布节点 + 两端都在选区内的连线；切换项目不清空，可跨项目粘贴（P1-6） */
  workflowClip: WorkflowClipPayload | null;
  setItems: (items: ClipItem[]) => void;
  setWorkflowClip: (clip: WorkflowClipPayload | null) => void;
  getWorkflowClip: <TClip extends WorkflowClipPayload = WorkflowClipPayload>() => TClip | null;
  clear: () => void;
}

export const useClipboardStore = create<ClipboardState>((set, get) => ({
  items: [],
  workflowClip: null,
  setItems: (items) => set({ items }),
  setWorkflowClip: (workflowClip) => set({ workflowClip }),
  getWorkflowClip: <TClip extends WorkflowClipPayload = WorkflowClipPayload>() => get().workflowClip as TClip | null,
  clear: () => set({ items: [], workflowClip: null }),
}));
