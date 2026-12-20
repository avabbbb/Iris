import localforage from 'localforage';
import type { SessionLineageItem } from './agentDrawerTabsModel';

/**
 * 只读：这张画布持久化的会话列表里每个会话从哪分出来（内核 branchSession 写 metadata.branchedFrom）。
 * 会话目录（useAgentSessionDirectoryStore）只有 id / 标题 / 时间，抽屉「会话」标签要分支关系，所以这里直接读同一份存档，不写。
 * 存档的权威与 key 在 services/browserAgentKernel.ts（iris.agent.sessions.<projectId>）。
 */
export const AGENT_SESSIONS_STORAGE_PREFIX = 'iris.agent.sessions.';

export function lineageFromPersisted(saved: unknown): SessionLineageItem[] {
  if (!Array.isArray(saved)) return [];
  return saved.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const record = item as { id?: unknown; title?: unknown; updatedAt?: unknown; metadata?: { branchedFrom?: unknown } };
    if (typeof record.id !== 'string' || !record.id) return [];
    const branchedFrom = typeof record.metadata?.branchedFrom === 'string' ? record.metadata.branchedFrom : undefined;
    return [{
      id: record.id,
      title: typeof record.title === 'string' ? record.title : '',
      updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : '',
      ...(branchedFrom ? { branchedFrom } : {}),
    }];
  });
}

export async function loadSessionLineage(projectId: string): Promise<SessionLineageItem[]> {
  try {
    return lineageFromPersisted(await localforage.getItem(AGENT_SESSIONS_STORAGE_PREFIX + projectId));
  } catch {
    return [];
  }
}
