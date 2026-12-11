/**
 * 渐进式工具加载（2026-12-09）：首轮只给模型一组核心工具，其余按「工具族」在需要时展开。
 *
 * 为什么：DeepSeek 实跑每次调用固定带 ~27k prompt token（14k 字系统提示 + 43–46 个工具 schema），
 * 一条「排版 + HTML」任务 8 次调用就是 200k+。核心集 + 按族展开把首轮压到 ≤10k。
 *
 * 规则（2026-12-10 起：工具列表在会话内只变一次，保住前缀缓存）：
 * - 首轮只给核心工具。
 * - 一旦任何族被展开（本会话出现过 iris_tools_load，或模型直接调用了某个按需工具），从下一次请求起
 *   **一次性给全部工具**，并在整个会话里保持不变：不再按请求重新筛选，压缩把旧调用摘掉后也不收回。
 *   DeepSeek 文档：改顶层 tools 会改变前缀、之前的缓存可能匹配不上；按族逐个展开、压缩后收回都会让
 *   整段历史按未命中重算。现在每个会话最多打断一次。
 * - 工具顺序由 promptCacheEngine.getCanonicalTools 按名字排序固定，同一组工具每次请求逐字节相同。
 * - 没登记进任何族的工具归入 misc 族（不会因为漏登记而永远看不见）。
 */

export const TOOLS_LOAD_TOOL_NAME = 'iris_tools_load';
export const CANVAS_SUMMARY_TOOL_NAME = 'iris_canvas_summary';
export const CANVAS_LAYOUT_TOOL_NAME = 'iris_canvas_layout';

export type AgentToolLoadingMode = 'lazy' | 'eager';

/** 首轮就给的核心工具：读画布摘要、批量改画布 / 排版、HTML/代码节点、生成、派发子 Agent、读技能、提问。 */
export const CORE_TOOL_NAMES: readonly string[] = [
  CANVAS_SUMMARY_TOOL_NAME,
  CANVAS_LAYOUT_TOOL_NAME,
  'iris_workflow_apply',
  'iris_generate',
  'iris_workflow_node_run',
  'iris_code_project',
  'iris_delegate_subagent',
  'iris_skill_read',
  'iris_ask',
  TOOLS_LOAD_TOOL_NAME,
];

export interface AgentToolFamily {
  readonly id: string;
  /** 一句话：族里的工具管什么（写进系统提示词的族索引，也是 iris_tools_load 的说明）。 */
  readonly summary: string;
  readonly tools: readonly string[];
}

export const TOOL_FAMILIES: readonly AgentToolFamily[] = [
  {
    id: 'canvas',
    summary: '画布细读（完整 inspect / 单节点）、搜索、看图、导入、分组、导出、备注、历史撤销',
    tools: [
      'iris_workflow_inspect', 'iris_workflow_selection_get', 'iris_workflow_search_nodes', 'iris_workflow_focus_nodes',
      'iris_workflow_media_view', 'iris_media_import', 'iris_group_create', 'iris_group_run', 'iris_export', 'iris_note_write',
      'iris_workflow_history', 'iris_canvas_lineage', 'iris_workflow_node_stop',
    ],
  },
  {
    id: 'generate',
    summary: '模型能力与费用、快捷工具、分镜落节点、后台任务、配音',
    tools: [
      'iris_models_list', 'iris_cost_estimate', 'iris_shortcut_list', 'iris_shortcut_apply', 'iris_script_materialize',
      'iris_task_start', 'iris_task_get', 'iris_task_cancel', 'iris_voiceover',
    ],
  },
  {
    id: 'media',
    summary: '图片 / 视频 / 音频后处理、拆镜、抠图、局部修复、转码、分诊',
    tools: [
      'iris_image_tool', 'iris_video_tool', 'iris_audio_tool', 'iris_node_tool_list', 'iris_video_shot_breakdown',
      'iris_local_cutout_composite', 'iris_localized_repair_qa', 'iris_media_compatibility', 'iris_asset_triage',
    ],
  },
  {
    id: 'research',
    summary: '联网搜索、本地 grep、工具 / 技能检索、记忆、宿主上下文、TS 沙箱',
    tools: [
      'iris_web_search', 'iris_grep', 'iris_tool_search', 'iris_skill_search', 'iris_memory', 'iris_studio_host_context', 'iris_ts_sandbox',
    ],
  },
];

export const MISC_FAMILY_ID = 'misc';

const FAMILY_BY_TOOL = new Map<string, string>(TOOL_FAMILIES.flatMap(family => family.tools.map(tool => [tool, family.id] as const)));
const CORE = new Set(CORE_TOOL_NAMES);

/** 工具属于哪个族；核心工具返回 null；没登记的归 misc。 */
export function toolFamilyOf(toolName: string): string | null {
  if (CORE.has(toolName)) return null;
  return FAMILY_BY_TOOL.get(toolName) ?? MISC_FAMILY_ID;
}

export function knownFamilyIds(): string[] {
  return [...TOOL_FAMILIES.map(family => family.id), MISC_FAMILY_ID, 'all'];
}

interface ToolCallLike { type?: string; name?: string; arguments?: unknown }
interface MessageLike { role?: string; content?: unknown }

function familiesFromLoadArgs(args: unknown): string[] {
  const raw = (args as { families?: unknown } | undefined)?.families;
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[\s,，]+/) : [];
  return list.map(item => String(item).trim().toLowerCase()).filter(Boolean);
}

/** 从会话消息里推出已展开的族（iris_tools_load 点名的 + 已被调用过的工具所在的族）。 */
export function loadedFamiliesFromMessages(messages: readonly unknown[]): Set<string> {
  const loaded = new Set<string>();
  for (const message of messages as MessageLike[]) {
    if (message?.role !== 'assistant' || !Array.isArray(message.content)) continue;
    for (const block of message.content as ToolCallLike[]) {
      if (block?.type !== 'toolCall' || typeof block.name !== 'string') continue;
      if (block.name === TOOLS_LOAD_TOOL_NAME) {
        for (const family of familiesFromLoadArgs(block.arguments)) {
          if (family === 'all') knownFamilyIds().forEach(id => loaded.add(id));
          else loaded.add(family);
        }
        continue;
      }
      const family = toolFamilyOf(block.name);
      if (family) loaded.add(family);
    }
  }
  return loaded;
}

/** 按族筛选（保持原顺序）：核心 + 已展开族。内核不再按请求用它筛选（见 sessionVisibleTools），保留给工具检索等只读场景。 */
export function visibleTools<T extends { name: string }>(tools: readonly T[], messages: readonly unknown[]): T[] {
  const loaded = loadedFamiliesFromMessages(messages);
  return tools.filter(tool => {
    const family = toolFamilyOf(tool.name);
    return family === null || loaded.has(family);
  });
}

/** 会话里是否已经展开过按需工具：上下文里有展开记录，或会话之前已经展开过（压缩不会让它收回）。 */
export function hasExpandedTools(messages: readonly unknown[], alreadyExpanded = false): boolean {
  return alreadyExpanded || loadedFamiliesFromMessages(messages).size > 0;
}

/**
 * 本次请求的工具（会话内固定）：没展开过 → 只有核心工具；展开过 → 全部工具，此后整个会话不变。
 * 返回 expanded，调用方把它记成会话状态（压缩、刷新、切回会话都不会收回）。
 */
export function sessionVisibleTools<T extends { name: string }>(
  tools: readonly T[],
  messages: readonly unknown[],
  alreadyExpanded = false,
): { tools: T[]; expanded: boolean } {
  const expanded = hasExpandedTools(messages, alreadyExpanded);
  return { tools: expanded ? [...tools] : tools.filter(tool => toolFamilyOf(tool.name) === null), expanded };
}

/** 系统提示词里的族索引（每族一行，不列 schema）。 */
export function formatToolFamilyIndex(registered?: readonly string[]): string {
  const has = registered ? new Set(registered) : null;
  const lines = TOOL_FAMILIES.map(family => {
    const names = has ? family.tools.filter(name => has.has(name)) : family.tools;
    return names.length ? `- ${family.id}：${family.summary}（${names.join('、')}）` : '';
  }).filter(Boolean);
  return ['## 按需工具族（iris_tools_load({"families":["族名"]}) 展开；第一次展开即带上全部按需工具，本会话一直可用）', ...lines].join('\n');
}

/** iris_tools_load 的执行结果：本次展开的族与各自的工具名。 */
export function describeLoadedFamilies(requested: readonly string[], registered: readonly string[]): { loaded: Array<{ family: string; tools: string[] }>; unknown: string[] } {
  const has = new Set(registered);
  const ids = requested.includes('all') ? knownFamilyIds().filter(id => id !== 'all') : [...new Set(requested)];
  const loaded: Array<{ family: string; tools: string[] }> = [];
  const unknown: string[] = [];
  for (const id of ids) {
    if (id === MISC_FAMILY_ID) {
      loaded.push({ family: id, tools: registered.filter(name => toolFamilyOf(name) === MISC_FAMILY_ID) });
      continue;
    }
    const family = TOOL_FAMILIES.find(item => item.id === id);
    if (!family) { unknown.push(id); continue; }
    loaded.push({ family: id, tools: family.tools.filter(name => has.has(name)) });
  }
  return { loaded, unknown };
}

export { familiesFromLoadArgs };
