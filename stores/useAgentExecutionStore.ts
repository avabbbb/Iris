/**
 * Unified Execution Lifecycle & Spatial Presence Event Store (`stores/useAgentExecutionStore.ts`).
 *
 * Canonical Frontend-Backend Contract (`iris.execution/1`) covering the FULL lifecycle:
 *   Goal -> ExecutionTask (DAG sub-tasks) -> MediaJob (async provider/local jobs) -> ArtifactState
 *   + Real-time `SpatialAgentPresence` driving TapNow-style Canvas agent sprites/pointers/status
 *   directly from real Coordinator execution events (NEVER decorative fake animations).
 */

import { create } from 'zustand';
import { useCanvasAgentStore } from './useCanvasAgentStore';

export type ExecutionTier = 'fast-path' | 'local-exec' | 'external-agent' | 'model-adapter';

export type GoalLifecycleStatus =
  | 'planning'
  | 'running'
  | 'verifying'
  | 'waiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type TaskLifecycleStatus =
  | 'pending'
  | 'running'
  | 'verifying'
  | 'waiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type MediaJobStatus = 'submitted' | 'polling' | 'succeeded' | 'failed' | 'unknown';

export type SpatialPresenceState =
  | 'idle'
  | 'reading'
  | 'editing'
  | 'running_tool'
  | 'waiting_approval'
  | 'verifying'
  | 'done'
  | 'failed';

export interface DeliverableQaReport {
  passed: boolean;
  checkedAt: string;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
  summary: string;
}

export interface ExecutionTaskRecord {
  taskId: string;
  goalId: string;
  title: string;
  tier: ExecutionTier;
  dependsOn: string[];
  contextNodeIds: string[];
  assignedAgentId: string;
  status: TaskLifecycleStatus;
  attempts: number;
  maxAttempts: number;
  activeStrategy: string;
  strategyHistory: Array<{ strategy: string; outcome: 'ok' | 'failed' | 'qa_rejected'; reason?: string; at: string }>;
  qaReport?: DeliverableQaReport;
  mediaJobId?: string;
  producedAssetIds: string[];
  estimatedCostUsd: number;
  actualCostUsd: number;
  error?: string;
  updatedAt: string;
}

export interface MediaJobRecord {
  jobId: string;
  taskId?: string;
  goalId?: string;
  provider: string;
  modelId: string;
  status: MediaJobStatus;
  pollCount: number;
  outputUrl?: string;
  outputAssetId?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface GoalRecord {
  goalId: string;
  projectId: string;
  conversationId?: string;
  title: string;
  status: GoalLifecycleStatus;
  taskIds: string[];
  producedAssetIds: string[];
  budgetCapUsd: number;
  spentUsd: number;
  effectiveConcurrency: number;
  concurrencyRationale: string;
  revision: number;
  amendments: Array<{ note: string; at: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface SpatialAgentPresence {
  agentId: string;
  name: string;
  role: string;
  color: string;
  goalId?: string;
  taskId?: string;
  cardNodeId?: string;
  state: SpatialPresenceState;
  targetNodeIds: string[];
  summary: string;
  updatedAt: string;
}

export type StudioExecutionEvent =
  | { type: 'goal.updated'; goal: GoalRecord; at: string }
  | { type: 'goal.amended'; goalId: string; note: string; revision: number; at: string }
  | { type: 'task.updated'; task: ExecutionTaskRecord; at: string }
  | { type: 'media_job.updated'; job: MediaJobRecord; at: string }
  | { type: 'agent.presence'; presence: SpatialAgentPresence; at: string }
  | { type: 'qa.completed'; goalId: string; taskId: string; report: DeliverableQaReport; at: string }
  | { type: 'recovery.switched'; goalId: string; taskId: string; fromStrategy: string; toStrategy: string; reason: string; at: string };

type ExecutionEventListener = (event: StudioExecutionEvent) => void;
const executionListeners = new Set<ExecutionEventListener>();

export function subscribeStudioExecutionEvents(listener: ExecutionEventListener): () => void {
  executionListeners.add(listener);
  return () => { executionListeners.delete(listener); };
}

function emitExecutionEvent(event: StudioExecutionEvent): void {
  for (const listener of executionListeners) {
    try { listener(event); } catch { /* isolate UI listener errors */ }
  }
}

export interface AgentExecutionState {
  goals: Record<string, GoalRecord>;
  tasks: Record<string, ExecutionTaskRecord>;
  mediaJobs: Record<string, MediaJobRecord>;
  presences: Record<string, SpatialAgentPresence>;
  recentEvents: StudioExecutionEvent[];

  upsertGoal: (goal: GoalRecord) => void;
  recordGoalAmendment: (goalId: string, note: string) => void;
  upsertTask: (task: ExecutionTaskRecord) => void;
  upsertMediaJob: (job: MediaJobRecord) => void;
  setPresence: (presence: SpatialAgentPresence) => void;
  clearPresence: (agentId: string) => void;
  recordQa: (goalId: string, taskId: string, report: DeliverableQaReport) => void;
  recordRecoverySwitch: (goalId: string, taskId: string, fromStrategy: string, toStrategy: string, reason: string) => void;
  getProjectPresences: (projectId: string) => SpatialAgentPresence[];
  resetAll: () => void;
}

const MAX_RECENT_EVENTS = 200;

function pushEvent(events: StudioExecutionEvent[], event: StudioExecutionEvent): StudioExecutionEvent[] {
  emitExecutionEvent(event);
  return [event, ...events].slice(0, MAX_RECENT_EVENTS);
}

export const useAgentExecutionStore = create<AgentExecutionState>((set, get) => ({
  goals: {},
  tasks: {},
  mediaJobs: {},
  presences: {},
  recentEvents: [],

  upsertGoal: (goal) => set(state => {
    const at = new Date().toISOString();
    const nextGoal = { ...goal, updatedAt: at };
    return {
      goals: { ...state.goals, [goal.goalId]: nextGoal },
      recentEvents: pushEvent(state.recentEvents, { type: 'goal.updated', goal: nextGoal, at }),
    };
  }),

  recordGoalAmendment: (goalId, note) => set(state => {
    const existing = state.goals[goalId];
    if (!existing) return state;
    const at = new Date().toISOString();
    const updated: GoalRecord = {
      ...existing,
      revision: existing.revision + 1,
      amendments: [...existing.amendments, { note, at }],
      updatedAt: at,
    };
    return {
      goals: { ...state.goals, [goalId]: updated },
      recentEvents: pushEvent(state.recentEvents, {
        type: 'goal.amended',
        goalId,
        note,
        revision: updated.revision,
        at,
      }),
    };
  }),

  upsertTask: (task) => set(state => {
    const at = new Date().toISOString();
    const nextTask = { ...task, updatedAt: at };
    return {
      tasks: { ...state.tasks, [task.taskId]: nextTask },
      recentEvents: pushEvent(state.recentEvents, { type: 'task.updated', task: nextTask, at }),
    };
  }),

  upsertMediaJob: (job) => set(state => {
    const at = new Date().toISOString();
    const nextJob = { ...job, updatedAt: at };
    return {
      mediaJobs: { ...state.mediaJobs, [job.jobId]: nextJob },
      recentEvents: pushEvent(state.recentEvents, { type: 'media_job.updated', job: nextJob, at }),
    };
  }),

  setPresence: (presence) => {
    const at = new Date().toISOString();
    const nextPresence: SpatialAgentPresence = { ...presence, updatedAt: at };
    set(state => ({
      presences: { ...state.presences, [presence.agentId]: nextPresence },
      recentEvents: pushEvent(state.recentEvents, { type: 'agent.presence', presence: nextPresence, at }),
    }));
    // Bridge seamlessly to existing Canvas Agent Card live projection when a cardNodeId is bound
    if (presence.cardNodeId) {
      const phase =
        presence.state === 'done' ? 'done'
          : presence.state === 'failed' ? 'error'
            : presence.state === 'idle' ? 'queued'
              : 'running';
      useCanvasAgentStore.getState().setLive(presence.cardNodeId, {
        phase,
        preview: presence.summary,
        tool: presence.state === 'running_tool' || presence.state === 'verifying' ? presence.role : undefined,
        ...(presence.state === 'failed' ? { error: presence.summary, errorKind: 'failed' } : {}),
      });
    }
  },

  clearPresence: (agentId) => set(state => {
    const next = { ...state.presences };
    delete next[agentId];
    return { presences: next };
  }),

  recordQa: (goalId, taskId, report) => set(state => {
    const at = new Date().toISOString();
    const existing = state.tasks[taskId];
    const nextTasks = existing
      ? { ...state.tasks, [taskId]: { ...existing, qaReport: report, updatedAt: at } }
      : state.tasks;
    return {
      tasks: nextTasks,
      recentEvents: pushEvent(state.recentEvents, { type: 'qa.completed', goalId, taskId, report, at }),
    };
  }),

  recordRecoverySwitch: (goalId, taskId, fromStrategy, toStrategy, reason) => set(state => {
    const at = new Date().toISOString();
    return {
      recentEvents: pushEvent(state.recentEvents, {
        type: 'recovery.switched',
        goalId,
        taskId,
        fromStrategy,
        toStrategy,
        reason,
        at,
      }),
    };
  }),

  getProjectPresences: (projectId) => {
    const { goals, presences } = get();
    return Object.values(presences).filter(p => !p.goalId || goals[p.goalId]?.projectId === projectId);
  },

  resetAll: () => set({ goals: {}, tasks: {}, mediaJobs: {}, presences: {}, recentEvents: [] }),
}));
