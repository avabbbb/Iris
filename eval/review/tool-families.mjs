// Tool groups (families) for the eval review: a plain-JS mirror of services/agentToolLoading.ts
// (CORE_TOOL_NAMES, TOOL_FAMILIES, MISC_FAMILY_ID, loadedFamiliesFromMessages). The eval runs in
// Node without the TypeScript build, so the table is copied here; tests/evalReviewStore.test.ts
// imports both and fails when they drift.

export const TOOLS_LOAD_TOOL_NAME = 'iris_tools_load';
export const SKILL_READ_TOOL_NAME = 'iris_skill_read';
export const MISC_FAMILY_ID = 'misc';

export const CORE_TOOL_NAMES = [
  'iris_canvas_summary', 'iris_canvas_layout', 'iris_workflow_apply', 'iris_generate', 'iris_workflow_node_run',
  'iris_code_project', 'iris_delegate_subagent', 'iris_skill_read', 'iris_ask', 'iris_tools_load',
];

export const TOOL_FAMILY_TOOLS = {
  canvas: [
    'iris_workflow_inspect', 'iris_workflow_selection_get', 'iris_workflow_search_nodes', 'iris_workflow_focus_nodes',
    'iris_workflow_media_view', 'iris_media_import', 'iris_group_create', 'iris_group_run', 'iris_export', 'iris_note_write',
    'iris_workflow_history', 'iris_canvas_lineage', 'iris_workflow_node_stop',
  ],
  generate: [
    'iris_models_list', 'iris_cost_estimate', 'iris_shortcut_list', 'iris_shortcut_apply', 'iris_script_materialize',
    'iris_task_start', 'iris_task_get', 'iris_task_cancel', 'iris_voiceover',
  ],
  media: [
    'iris_image_tool', 'iris_video_tool', 'iris_audio_tool', 'iris_node_tool_list', 'iris_video_shot_breakdown',
    'iris_local_cutout_composite', 'iris_localized_repair_qa', 'iris_media_compatibility', 'iris_asset_triage',
  ],
  research: [
    'iris_web_search', 'iris_grep', 'iris_tool_search', 'iris_skill_search', 'iris_memory', 'iris_studio_host_context', 'iris_ts_sandbox',
  ],
};

export const TOOL_FAMILY_IDS = [...Object.keys(TOOL_FAMILY_TOOLS), MISC_FAMILY_ID];

const CORE = new Set(CORE_TOOL_NAMES);
const FAMILY_BY_TOOL = new Map(Object.entries(TOOL_FAMILY_TOOLS).flatMap(([family, tools]) => tools.map(tool => [tool, family])));

/** Family of a tool; null for core tools (always loaded); unregistered tools fall into misc. */
export function toolFamilyOf(name) {
  if (CORE.has(name)) return null;
  return FAMILY_BY_TOOL.get(name) ?? MISC_FAMILY_ID;
}

/** The `families` argument of one iris_tools_load call, lower-cased; "all" expands to every family. */
export function familiesFromLoadArgs(args) {
  const raw = args?.families;
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[\s,，]+/) : [];
  const out = [];
  for (const item of list.map(entry => String(entry).trim().toLowerCase()).filter(Boolean)) {
    if (item === 'all') out.push(...TOOL_FAMILY_IDS);
    else out.push(item);
  }
  return out;
}
