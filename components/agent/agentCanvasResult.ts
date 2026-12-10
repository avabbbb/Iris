// Agent 改了画布 / 出了图之后，对话里也要有一句话 + 能点的节点卡（差距报告 A5 / B4，2026-12-08）。
// 纯函数：只从工具真实的结果（AgentToolResult.details）里取节点 id，不编造；节点已不在画布上的不显示。
import type { WorkflowAgentDisplayMessage } from '../../services/agentDisplayTypes';
import type { AgentMessageReference } from './agentMessageRefs';

type Lang = 'en' | 'zho';

/** 只读工具：结果里即使带节点 id 也不算「改了画布」。 */
const READ_ONLY_TOOLS = new Set([
  'iris_workflow_inspect',
  'iris_workflow_media_view',
  'iris_workflow_selection_get',
  'iris_workflow_find',
  'iris_workflow_history',
  'iris_canvas_lineage',
  'iris_asset_triage',
  'iris_media_compatibility',
]);

export interface AgentCanvasResult {
  /** 新放到画布上的节点（生成 / 新建）。 */
  created: AgentMessageReference[];
  /** 改动过的已有节点。 */
  changed: AgentMessageReference[];
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

/** 刷新 / 重开会话后，快照恢复的工具卡只有结果文字（text），没有 detail；结果是 JSON 文本（jsonText）时从文字里回读。 */
function detailsOf(tool: WorkflowAgentDisplayMessage): Record<string, unknown> | undefined {
  const live = record(record(tool.detail)?.details);
  if (live) return live;
  const text = typeof tool.text === 'string' ? tool.text.trim() : '';
  if (!text.startsWith('{')) return undefined;
  try { return record(JSON.parse(text)); } catch { return undefined; }
}

function ids(value: unknown): string[] {
  if (typeof value === 'string' && value.trim()) return [value.trim()];
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => typeof item === 'string' ? [item] : typeof record(item)?.id === 'string' ? [String(record(item)!.id)] : []).filter(Boolean);
}

/** 一段连续工具调用里，成功且改了画布的节点。nodes 是当前画布，只保留还在画布上的节点（按出现顺序去重）。 */
export function canvasResultFromTools(
  tools: readonly WorkflowAgentDisplayMessage[],
  nodes: ReadonlyArray<{ id: string; title?: string }> | undefined,
): AgentCanvasResult {
  const result: AgentCanvasResult = { created: [], changed: [] };
  if (!nodes?.length) return result;
  const byId = new Map(nodes.map(node => [node.id, node]));
  const seen = new Set<string>();
  const push = (list: AgentMessageReference[], id: string) => {
    const node = byId.get(id);
    if (!node || seen.has(id)) return;
    seen.add(id);
    list.push({ id, kind: 'node', label: node.title || id });
  };
  for (const tool of tools) {
    if (tool.role !== 'tool' || tool.status !== 'success' || READ_ONLY_TOOLS.has(String(tool.toolName || ''))) continue;
    const details = detailsOf(tool);
    if (!details || details.isError) continue;
    const args = record(tool.args);
    // iris_generate 不带 nodeId 参数 = 新建了生成节点；带了 = 改写已有节点。
    const generatedNew = tool.toolName === 'iris_generate' && !args?.nodeId;
    for (const id of ids(details.createdNodeIds)) push(result.created, id);
    for (const id of ids(details.nodeId)) push(generatedNew ? result.created : result.changed, id);
    for (const id of [...ids(details.nodeIds), ...ids(details.affectedNodeIds), ...ids(details.repairedNodeId)]) push(result.changed, id);
  }
  return result;
}

/** 卡片标题：「已放到画布 · 3 个节点」/「改了画布上 2 个节点」/ 两者都有：「已放到画布 · 2 个节点，改了 1 个」。 */
export function canvasResultHeadline(result: AgentCanvasResult, language: Lang = 'zho'): string {
  const created = result.created.length;
  const changed = result.changed.length;
  if (language === 'en') {
    const parts = [created ? `Placed ${created} node${created === 1 ? '' : 's'} on the canvas` : '', changed ? `${created ? 'updated' : 'Updated'} ${changed} node${changed === 1 ? '' : 's'}` : ''].filter(Boolean);
    return parts.join(', ');
  }
  const parts = [created ? `已放到画布 · ${created} 个节点` : '', changed ? (created ? `改了 ${changed} 个` : `改了画布上 ${changed} 个节点`) : ''].filter(Boolean);
  return parts.join('，');
}
