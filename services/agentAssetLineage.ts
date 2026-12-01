/**
 * Dual Asset Partition (Personal vs Agent), Lineage Memory Exporter, Drop-Folder Auto-Ingest,
 * and TapNow-Style Blank-Canvas Clarification Engine.
 *
 * Bridges:
 *   - Chat (Hark) & Canvas (TapNow) outputs -> unified `agent` asset partition (zero manual copy).
 *   - External Personal Agents (Codex, Muse, Antigravity) -> read real Canvas Lineage Memory
 *     (historical prompts, alternate generation takes, Git-like revision history) and auto-push
 *     generated images/videos back into the project's `agent` asset partition via CLI or
 *     `.iris/agent-inbox/` drop-folder ingestion.
 *   - Canvas brush circling on empty space -> O(1) spatial hit-test returning structured
 *     multi-choice clarification options derived from real canvas nodes (never guessing blindly!).
 */

import localforage from 'localforage';
import type { WorkflowNode, WorkflowProject } from '../components/workflow/types';
import { CanvasSpatialIndex, type SpatialRect } from './canvasConcurrencyEngine';
import { buildUnifiedAssetId } from './oneWorkspace';
import type { ManagedAgentConnection } from './managedAgentConnection';

export type AssetPartition = 'personal' | 'agent';

export type AgentAssetOrigin =
  | 'user-upload'
  | 'chat'
  | 'canvas-agent'
  | 'codex'
  | 'muse'
  | 'antigravity'
  | 'external-cli'
  | 'local-tool';

export interface PartitionedAssetRecord {
  assetId: string;
  partition: AssetPartition;
  origin: AgentAssetOrigin;
  projectId: string;
  kind: 'image' | 'video' | 'audio' | 'document';
  filename: string;
  mimeType?: string;
  bytes?: number;
  sha256?: string;
  storageKey?: string;
  relativePath?: string;
  /** Provenance & Lineage metadata so Canvas + Personal Agents share exact context. */
  lineage?: {
    prompt?: string;
    model?: string;
    parentNodeIds?: string[];
    sourceSessionId?: string;
    agentId?: string;
  };
  createdAt: string;
}

export interface NodeLineageSummary {
  nodeId: string;
  title: string;
  type: string;
  currentPrompt: string;
  model?: string;
  status?: string;
  isLocked?: boolean;
  /** Historical prompt/model/take versions recorded on this node (real creative Memory!). */
  alternateHistory: Array<{
    id: string;
    prompt?: string;
    model?: string;
    createdAt?: string;
    selected: boolean;
  }>;
  upstreamNodeIds: string[];
  downstreamNodeIds: string[];
}

export interface CanvasLineageMemorySnapshot {
  schemaVersion: 'iris.lineage-memory/1';
  exportedAt: string;
  projectId: string;
  projectTitle: string;
  draftVersion: number;
  nodeCount: number;
  connectionCount: number;
  nodes: NodeLineageSummary[];
  /** Git-like canvas revision/snapshot timeline (recent history for external Agents). */
  revisionHistory: Array<{
    id: string;
    label: string;
    createdAt: string;
    nodeCount: number;
  }>;
  agentAssets: PartitionedAssetRecord[];
}

export interface BrushClarificationOption {
  id: string;
  label: string;
  description: string;
  targetNodeId?: string;
  actionHint: 'create_branch' | 'regenerate_node' | 'edit_node' | 'custom';
}

export interface CanvasBrushHitAnalysis {
  hitNodes: Array<{ id: string; title: string; type: string }>;
  isBlankCanvas: boolean;
  /** Populated automatically when user circles an empty area (TapNow Ruby-style structured ask). */
  clarification: null | {
    headline: string;
    options: BrushClarificationOption[];
  };
}

const ASSET_PARTITION_STORAGE_KEY = 'iris.asset.partitions.v1';

/**
 * Pure, deterministic dual-partition asset ledger (`personal` vs `agent`) with SHA-256 / content dedup,
 * React `useSyncExternalStore` subscription support, optional IndexedDB persistence, and two-way sync
 * with Local Companion `/agent-inbox`.
 * Used by Chat (Hark), Canvas Agents, CLI `asset.push`, and `.iris/agent-inbox/` drop-folder watcher.
 */
export class DualAssetPartitionStore {
  private readonly records = new Map<string, PartitionedAssetRecord>();
  private readonly listeners = new Set<() => void>();
  private revision = 0;
  private cachedAllSnapshot: readonly PartitionedAssetRecord[] = [];
  private hydrated = false;

  private notify(): void {
    this.revision += 1;
    this.cachedAllSnapshot = [...this.records.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const listener of this.listeners) {
      try { listener(); } catch { /* listener errors never break store */ }
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getRevision(): number {
    return this.revision;
  }

  /** Stable snapshot reference for React `useSyncExternalStore`. */
  getAllSnapshot = (): readonly PartitionedAssetRecord[] => {
    return this.cachedAllSnapshot;
  };

  clear(): void {
    if (this.records.size === 0) return;
    this.records.clear();
    this.notify();
  }

  async hydrateFromStorage(storageKey = ASSET_PARTITION_STORAGE_KEY): Promise<number> {
    if (this.hydrated) return this.records.size;
    this.hydrated = true;
    try {
      const saved = await localforage.getItem<PartitionedAssetRecord[]>(storageKey);
      if (Array.isArray(saved) && saved.length > 0) {
        let added = 0;
        for (let i = 0; i < saved.length; i++) {
          const item = saved[i];
          if (item && item.assetId && item.filename && !this.records.has(item.assetId)) {
            this.records.set(item.assetId, item);
            added++;
          }
        }
        if (added > 0) this.notify();
      }
    } catch {
      // Storage unavailable (e.g. private browsing or Node test) -> pure in-memory mode
    }
    return this.records.size;
  }

  async persistToStorage(storageKey = ASSET_PARTITION_STORAGE_KEY): Promise<void> {
    try {
      await localforage.setItem(storageKey, [...this.records.values()]);
    } catch {
      // Non-fatal in private browsing / headless test environments
    }
  }

  /** Pulls external Codex/Muse/Antigravity assets from authenticated Local Bridge `/agent-inbox`. */
  async syncFromLocalInbox(
    connection: ManagedAgentConnection | null | undefined,
    projectId?: string,
    fetchImpl: typeof fetch = fetch,
  ): Promise<{ synced: number; deduplicated: number }> {
    if (!connection) return { synced: 0, deduplicated: 0 };
    try {
      const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
      const response = await fetchImpl(`${connection.url}/agent-inbox${query}`, {
        method: 'GET',
        headers: { 'x-flovart-agent-token': connection.token },
      });
      if (!response.ok) return { synced: 0, deduplicated: 0 };
      const body = (await response.json()) as { items?: Array<Partial<PartitionedAssetRecord>> };
      if (!Array.isArray(body.items) || body.items.length === 0) return { synced: 0, deduplicated: 0 };
      let synced = 0;
      let deduplicated = 0;
      for (const item of body.items) {
        if (!item?.filename) continue;
        const res = this.ingest({
          assetId: item.assetId,
          projectId: item.projectId || projectId || 'default',
          partition: 'agent',
          origin: (item.origin as AgentAssetOrigin) || 'external-cli',
          kind: item.kind || 'image',
          filename: item.filename,
          mimeType: item.mimeType,
          bytes: item.bytes,
          sha256: item.sha256,
          lineage: item.lineage,
          createdAt: item.createdAt,
        });
        if (res.deduplicated) deduplicated++;
        else synced++;
      }
      if (synced > 0) void this.persistToStorage();
      return { synced, deduplicated };
    } catch {
      return { synced: 0, deduplicated: 0 };
    }
  }

  ingest(input: Omit<PartitionedAssetRecord, 'assetId' | 'createdAt'> & {
    assetId?: string;
    createdAt?: string;
  }): { record: PartitionedAssetRecord; deduplicated: boolean } {
    const assetId = input.assetId || buildUnifiedAssetId({
      sha256: input.sha256,
      fallbackKey: `${input.projectId}:${input.partition}:${input.filename}:${input.bytes || 0}`,
    });
    const existing = this.records.get(assetId);
    if (existing) {
      // Merge richer lineage metadata if arriving from an external Personal Agent
      const merged: PartitionedAssetRecord = {
        ...existing,
        lineage: {
          ...existing.lineage,
          ...input.lineage,
          parentNodeIds: [
            ...new Set([...(existing.lineage?.parentNodeIds || []), ...(input.lineage?.parentNodeIds || [])]),
          ],
        },
      };
      this.records.set(assetId, merged);
      this.notify();
      return { record: merged, deduplicated: true };
    }
    const record: PartitionedAssetRecord = {
      ...input,
      assetId,
      createdAt: input.createdAt || new Date().toISOString(),
    };
    this.records.set(assetId, record);
    this.notify();
    return { record, deduplicated: false };
  }

  /** Batch-ingest files discovered inside `.iris/agent-inbox/` (drop-folder auto-sync for Codex/Muse/Antigravity). */
  ingestFromInbox(
    projectId: string,
    items: ReadonlyArray<{
      filename: string;
      kind: 'image' | 'video' | 'audio' | 'document';
      origin?: AgentAssetOrigin;
      bytes?: number;
      sha256?: string;
      relativePath?: string;
      sidecar?: { prompt?: string; model?: string; parentNodeIds?: string[]; agentId?: string };
    }>,
  ): { ingested: PartitionedAssetRecord[]; deduplicatedCount: number } {
    const ingested: PartitionedAssetRecord[] = [];
    let deduplicatedCount = 0;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const { record, deduplicated } = this.ingest({
        projectId,
        partition: 'agent',
        origin: item.origin || 'external-cli',
        kind: item.kind,
        filename: item.filename,
        bytes: item.bytes,
        sha256: item.sha256,
        relativePath: item.relativePath,
        lineage: item.sidecar,
      });
      if (deduplicated) deduplicatedCount++;
      else ingested.push(record);
    }
    return { ingested, deduplicatedCount };
  }

  list(filter: { projectId?: string; partition?: AssetPartition; origin?: AgentAssetOrigin } = {}): PartitionedAssetRecord[] {
    const out: PartitionedAssetRecord[] = [];
    for (const rec of this.records.values()) {
      if (filter.projectId && rec.projectId !== filter.projectId) continue;
      if (filter.partition && rec.partition !== filter.partition) continue;
      if (filter.origin && rec.origin !== filter.origin) continue;
      out.push(rec);
    }
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}

/** Shared project-wide live store uniting Chat, Canvas Agents, and Local Companion `/agent-inbox`. */
export const sharedAssetPartitionStore = new DualAssetPartitionStore();

function extractNodeAlternates(node: WorkflowNode): NodeLineageSummary['alternateHistory'] {
  const meta = node.metadata as Record<string, unknown> | undefined;
  const alts = Array.isArray(meta?.alternates) ? (meta.alternates as Array<Record<string, unknown>>) : [];
  const activeAltId = typeof meta?.activeAlternateId === 'string' ? meta.activeAlternateId : '';
  return alts.map((alt, idx) => ({
    id: String(alt.id || `alt_${idx}`),
    prompt: typeof alt.prompt === 'string' ? alt.prompt : undefined,
    model: typeof alt.model === 'string' ? alt.model : undefined,
    createdAt: typeof alt.createdAt === 'string' ? alt.createdAt : undefined,
    selected: Boolean(activeAltId && alt.id === activeAltId),
  }));
}

/**
 * Export real Canvas Lineage Memory (every node's current/historical prompts, alternate takes,
 * graph wiring, Git-style snapshot history, and Agent assets) for external Personal Agents
 * (Codex / Muse / Antigravity) or the built-in Chat Agent.
 */
export function exportCanvasLineageMemory(
  project: WorkflowProject,
  agentAssets: readonly PartitionedAssetRecord[] = [],
): CanvasLineageMemorySnapshot {
  const index = new CanvasSpatialIndex(project.nodes, project.connections);
  const nodes: NodeLineageSummary[] = project.nodes.map(node => {
    const meta = node.metadata as Record<string, unknown> | undefined;
    const cfg = (meta?.config && typeof meta.config === 'object') ? (meta.config as Record<string, unknown>) : {};
    const prompt = typeof meta?.prompt === 'string'
      ? meta.prompt
      : typeof cfg.prompt === 'string'
        ? cfg.prompt
        : typeof meta?.content === 'string'
          ? meta.content.slice(0, 400)
          : '';
    const model = typeof cfg.model === 'string'
      ? cfg.model
      : typeof meta?.model === 'string'
        ? meta.model
        : undefined;
    return {
      nodeId: node.id,
      title: node.title || node.id,
      type: node.type,
      currentPrompt: prompt,
      model,
      status: typeof meta?.status === 'string' ? meta.status : undefined,
      isLocked: Boolean(node.isLocked),
      alternateHistory: extractNodeAlternates(node),
      upstreamNodeIds: index.getIncoming(node.id),
      downstreamNodeIds: index.getOutgoing(node.id),
    };
  });

  const rawSnapshots = Array.isArray((project as unknown as Record<string, unknown>).snapshots)
    ? ((project as unknown as Record<string, unknown>).snapshots as Array<Record<string, unknown>>)
    : [];
  const revisionHistory = rawSnapshots.slice(-20).map((snap, i) => ({
    id: String(snap.id || `rev_${i}`),
    label: String(snap.label || snap.name || `Snapshot #${i + 1}`),
    createdAt: String(snap.createdAt || project.updatedAt),
    nodeCount: Array.isArray(snap.nodes) ? snap.nodes.length : project.nodes.length,
  }));

  return {
    schemaVersion: 'iris.lineage-memory/1',
    exportedAt: new Date().toISOString(),
    projectId: project.id,
    projectTitle: project.title,
    draftVersion: project.draftVersion || 1,
    nodeCount: project.nodes.length,
    connectionCount: project.connections.length,
    nodes,
    revisionHistory,
    agentAssets: agentAssets.filter(a => a.projectId === project.id && a.partition === 'agent'),
  };
}

/**
 * Analyze a user's brush/circle annotation rectangle on the canvas using O(1) `CanvasSpatialIndex`.
 * If the user circled an empty spot (`hitNodes.length === 0`), deterministically synthesize
 * TapNow-style structured multi-choice clarification options grounded in the real canvas nodes
 * instead of guessing or creating unrequested nodes.
 */
export function analyzeCanvasBrushRegion(
  project: Pick<WorkflowProject, 'nodes' | 'connections'>,
  brushRect: SpatialRect,
  options: { index?: CanvasSpatialIndex; language?: 'en' | 'zho' } = {},
): CanvasBrushHitAnalysis {
  const index = options.index ?? new CanvasSpatialIndex(project.nodes, project.connections);
  const zh = (options.language ?? 'zho') === 'zho';
  const rawHits = index.queryRect(brushRect, 4);
  const hitNodes = rawHits.map(n => ({
    id: n.id,
    title: n.title || n.id,
    type: n.type || 'node',
  }));

  if (hitNodes.length > 0) {
    return { hitNodes, isBlankCanvas: false, clarification: null };
  }

  // Blank canvas circled -> synthesize up to 4 grounded choices from existing canvas nodes + 1 free-text option
  const rankedNodes = [...project.nodes]
    .filter(n => n.isVisible !== false)
    .sort((a, b) => {
      // Nearest Euclidean distance to the circled blank spot
      const cx = brushRect.x + brushRect.width / 2;
      const cy = brushRect.y + brushRect.height / 2;
      const da = Math.hypot((a.position.x + (a.width || 320) / 2) - cx, (a.position.y + (a.height || 220) / 2) - cy);
      const db = Math.hypot((b.position.x + (b.width || 320) / 2) - cx, (b.position.y + (b.height || 220) / 2) - cy);
      return da - db;
    });

  const choices: BrushClarificationOption[] = [];
  if (rankedNodes.length > 0) {
    const nearest = rankedNodes[0];
    choices.push({
      id: `branch_${nearest.id}`,
      label: zh ? `在这里基于「${nearest.title || nearest.id}」补一条新分支` : `Add a new branch here from "${nearest.title || nearest.id}"`,
      description: zh ? '保留现有节点不动，在圈出的空白位置衍生新的对照分支或后续镜头。' : 'Keep existing nodes intact and spawn a new branch in the circled blank spot.',
      targetNodeId: nearest.id,
      actionHint: 'create_branch',
    });
  }

  for (let i = 0; i < Math.min(3, rankedNodes.length); i++) {
    const node = rankedNodes[i];
    const isMedia = node.type === 'image' || node.type === 'video';
    choices.push({
      id: `modify_${node.id}`,
      label: zh
        ? `${isMedia ? '重做或调整' : '修改'}「${node.title || node.id}」`
        : `${isMedia ? 'Redo or refine' : 'Edit'} "${node.title || node.id}"`,
      description: zh
        ? `针对节点 ${node.title || node.id}（${node.type}）进行局部修改或重新生成。`
        : `Modify or regenerate ${node.title || node.id} (${node.type}).`,
      targetNodeId: node.id,
      actionHint: isMedia ? 'regenerate_node' : 'edit_node',
    });
  }

  choices.push({
    id: 'custom_intent',
    label: zh ? '其他：直接写你的想法' : 'Other: describe what you want here',
    description: zh ? '告诉我你想在这片空白区新增或调整什么内容。' : 'Tell me what to add or adjust in this area.',
    actionHint: 'custom',
  });

  return {
    hitNodes: [],
    isBlankCanvas: true,
    clarification: {
      headline: zh
        ? '你圈的位置是空白画布，上面没有节点。你希望我改（或补）哪一处？'
        : 'The area you circled is empty canvas with no nodes. What would you like me to add or change?',
      options: choices.slice(0, 5),
    },
  };
}
