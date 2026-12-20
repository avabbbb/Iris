// 工具卡的人话摘要与「查看原始数据」的脱敏：卡片默认只显示 图标 + 中文工具名 + 一句摘要 + 缩略图 + 状态，
// 原始 JSON 收在折叠里，且长字符串 / base64 / 内部图片数据先截断，避免整页 base64 与嵌套横向滚动。
// 纯函数：面板与测试共用；摘要只从工具真实的参数与结果推出，不编造。

export interface AgentToolThumbnail {
  src: string;
  alt: string;
}

export interface AgentToolSummary {
  /** 一句话摘要；没有可说的就为空串（卡片只显示标题与状态）。 */
  text: string;
  thumbnails: AgentToolThumbnail[];
}

export interface AgentToolSummaryInput {
  toolName?: string;
  args?: unknown;
  result?: unknown;
  status?: 'pending' | 'success' | 'error' | 'denied';
  language?: 'en' | 'zho';
}

const MAX_THUMBNAILS = 6;
const MAX_NAMES = 4;
const MAX_LINE = 120;

type Lang = 'en' | 'zho';
const pick = (language: Lang, zho: string, en: string) => (language === 'en' ? en : zho);

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

/** 工具结果（AgentToolResult：{ content: [{type:'text'|'image'}], details }）里的文字部分。 */
export function toolResultText(result: unknown): string {
  const content = asRecord(result)?.content;
  if (!Array.isArray(content)) return typeof result === 'string' ? result : '';
  return content
    .map(item => asRecord(item))
    .filter(item => item?.type === 'text' && typeof item.text === 'string')
    .map(item => String(item!.text))
    .join('\n');
}

/** 结果里的图片块 → 缩略图（data URL）；最多 6 张。 */
export function toolResultThumbnails(result: unknown, names: string[] = [], language: Lang = 'zho'): AgentToolThumbnail[] {
  const content = asRecord(result)?.content;
  if (!Array.isArray(content)) return [];
  const out: AgentToolThumbnail[] = [];
  for (const raw of content) {
    const item = asRecord(raw);
    if (item?.type !== 'image' || typeof item.data !== 'string' || !item.data) continue;
    const mime = typeof item.mimeType === 'string' && /^image\/[a-z0-9.+-]+$/i.test(item.mimeType) ? item.mimeType : 'image/png';
    const src = item.data.startsWith('data:') ? item.data : 'data:' + mime + ';base64,' + item.data;
    out.push({ src, alt: names[out.length] || pick(language, '画面 ', 'Frame ') + (out.length + 1) });
    if (out.length >= MAX_THUMBNAILS) break;
  }
  return out;
}

/** 名字列表：「图片1、图片2、图片5 等 6 个」。 */
export function joinNames(names: string[], language: Lang = 'zho'): string {
  const unique = [...new Set(names.filter(Boolean))];
  const shown = unique.slice(0, MAX_NAMES);
  const rest = unique.length - shown.length;
  const sep = language === 'en' ? ', ' : '、';
  if (rest <= 0) return shown.join(sep);
  return shown.join(sep) + pick(language, ` 等 ${unique.length} 个`, ` and ${rest} more`);
}

function firstLine(text: string): string {
  const line = text.split('\n').map(item => item.trim()).find(Boolean) || '';
  return line.length > MAX_LINE ? line.slice(0, MAX_LINE - 1) + '…' : line;
}

function parseJson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed || !/^[[{]/.test(trimmed)) return undefined;
  try { return JSON.parse(trimmed); } catch { return undefined; }
}

/** media_view 的 notes：「<nodeId>：图片「图片 1」」「<nodeId>：视频「视频 2」帧 first/last」。 */
function mediaViewNames(text: string): string[] {
  const names: string[] = [];
  for (const line of text.split('\n')) {
    const match = /：(?:图片|视频)「(.+?)」/.exec(line);
    if (match) names.push(match[1]);
  }
  return names;
}

function nodeTitles(value: unknown): string[] {
  const nodes = Array.isArray(value) ? value : asRecord(value)?.nodes;
  if (!Array.isArray(nodes)) return [];
  return nodes.map(node => {
    const record = asRecord(node);
    return String(record?.title || record?.label || record?.name || '');
  }).filter(Boolean);
}

function countOf(value: unknown, key: string): number | undefined {
  const list = asRecord(value)?.[key];
  return Array.isArray(list) ? list.length : undefined;
}

function answerSummary(result: unknown, language: Lang): string {
  const details = asRecord(asRecord(result)?.details) || asRecord(parseJson(toolResultText(result)));
  const data = asRecord(details?.data);
  if (!data) return '';
  const values = Object.values(data).map(value => Array.isArray(value) ? value.join(' / ') : String(value)).filter(Boolean);
  if (!values.length) return '';
  return pick(language, '你的回答：', 'Answered: ') + values.map(value => value.length > 40 ? value.slice(0, 39) + '…' : value).join(pick(language, '；', '; '));
}

/** iris_skill_read 结果首行「【技能 <id> · <file>…】」（与 services/agentSkills.skillReadHeader 同构）。 */
function skillReadHeaderOf(text: string): { id: string; file: string } | null {
  const match = /^【技能 (\S+) · ([^，】]+)/.exec(String(text || '').trim());
  return match ? { id: match[1], file: match[2] } : null;
}

/** 技能读取卡片「查看技能内容」里展示的原文（去掉首行标题）；不是成功读取原文时返回空串。 */
export function skillReadContent(toolName: string | undefined, result: unknown): string {
  if (toolName !== 'iris_skill_read') return '';
  const text = toolResultText(result);
  if (!skillReadHeaderOf(text) || /^[^\n]*\n已读过/.test(text)) return '';
  return text.slice(text.indexOf('\n') + 1);
}

/** 工具卡的一句话摘要 + 缩略图。 */
export function summarizeToolCall(input: AgentToolSummaryInput): AgentToolSummary {
  const language: Lang = input.language === 'en' ? 'en' : 'zho';
  const name = String(input.toolName || '');
  const args = asRecord(input.args);
  const text = toolResultText(input.result);
  const status = input.status || 'pending';
  const none: AgentToolSummary = { text: '', thumbnails: [] };

  if (status === 'error' || status === 'denied') {
    const line = firstLine(text);
    return { text: line || (status === 'denied' ? pick(language, '已拒绝执行', 'Denied') : pick(language, '执行失败', 'Failed')), thumbnails: [] };
  }

  if (name === 'iris_ask') {
    if (status === 'pending') return { text: pick(language, '请在下方表单里回答', 'Answer in the form below'), thumbnails: [] };
    return { text: answerSummary(input.result, language), thumbnails: [] };
  }

  if (name === 'iris_workflow_media_view') {
    const ids = Array.isArray(args?.nodeIds) ? args!.nodeIds.length : 0;
    if (status === 'pending') return { text: ids ? pick(language, `查看 ${ids} 个节点的画面`, `Viewing ${ids} node${ids === 1 ? '' : 's'}`) : '', thumbnails: [] };
    const names = mediaViewNames(text);
    const thumbnails = toolResultThumbnails(input.result, names, language);
    const count = names.length || thumbnails.length;
    if (!count) return { text: firstLine(text), thumbnails };
    return {
      text: pick(language, `读取了 ${count} 个节点：`, `Viewed ${count} node${count === 1 ? '' : 's'}: `) + joinNames(names, language),
      thumbnails,
    };
  }

  if (name === 'iris_skill_read') {
    const header = skillReadHeaderOf(text);
    const id = header?.id || String(args?.id || '').trim();
    if (!id) return none;
    const file = header?.file || String(args?.file || 'SKILL.md');
    const target = file === 'SKILL.md' ? '' : ` · ${file}`;
    if (status === 'pending') return { text: pick(language, `正在读取 ${id} 技能${target}`, `Reading skill ${id}${target}`), thumbnails: [] };
    const already = /\n已读过/.test(text);
    if (already) return { text: pick(language, `${id} 技能已读过${target}`, `Skill ${id} already read${target}`), thumbnails: [] };
    // 2026-12-14：@ 选的本轮技能与 / 绑定的技能都走同一次「强制」读取（args.forced），面板统一写「使用技能 X」，不再挂「（强制使用）」。
    return { text: pick(language, `使用技能 ${id}${target}`, `Used skill ${id}${target}`), thumbnails: [] };
  }

  if (status === 'pending') return none;

  if (name === 'iris_memory') {
    const action = String(args?.action || '');
    if (action === 'add' || action === 'delete') return { text: firstLine(text), thumbnails: [] };
    const count = (text.match(/^- \[/gm) || []).length;
    if (action === 'list' || action === 'search') return { text: count ? pick(language, `找到 ${count} 条记忆`, `${count} memor${count === 1 ? 'y' : 'ies'}`) : firstLine(text), thumbnails: [] };
  }

  if (name === 'iris_workflow_inspect' || name === 'iris_workflow_selection_get') {
    const json = parseJson(text);
    const titles = nodeTitles(json);
    const nodes = countOf(json, 'nodes') ?? (Array.isArray(json) ? json.length : undefined);
    const edges = countOf(json, 'edges') ?? countOf(json, 'connections');
    if (name === 'iris_workflow_selection_get') {
      if (!nodes) return { text: pick(language, '当前没有选中节点', 'Nothing selected'), thumbnails: [] };
      return { text: pick(language, `读取了 ${nodes} 个选中节点：`, `Read ${nodes} selected: `) + joinNames(titles, language), thumbnails: [] };
    }
    if (nodes !== undefined) {
      const edgeText = edges === undefined ? '' : pick(language, `、${edges} 条连线`, `, ${edges} links`);
      return { text: pick(language, `读取了画布：${nodes} 个节点`, `Read canvas: ${nodes} nodes`) + edgeText, thumbnails: [] };
    }
    return { text: firstLine(text), thumbnails: [] };
  }

  if (name === 'iris_web_search' || name === 'iris_grep') {
    const query = String(args?.query || args?.pattern || args?.q || '').trim();
    if (query) return { text: pick(language, `搜索「${query.slice(0, 60)}」`, `Searched “${query.slice(0, 60)}”`), thumbnails: [] };
  }

  if (name === 'iris_workflow_apply') {
    const operations = Array.isArray(args?.operations) ? args!.operations.length : Array.isArray(args?.ops) ? args!.ops.length : 0;
    if (operations) return { text: pick(language, `对画布做了 ${operations} 项修改`, `Applied ${operations} change${operations === 1 ? '' : 's'}`), thumbnails: [] };
  }

  // 其余工具：结果的第一行（JSON 结果不直接展示）。
  return { text: parseJson(text) === undefined ? firstLine(text) : '', thumbnails: toolResultThumbnails(input.result, [], language) };
}

// ---------------------------------------------------------------------------
// 原始数据脱敏
// ---------------------------------------------------------------------------

const MAX_STRING = 240;
const MAX_ARRAY = 40;
const MAX_DEPTH = 6;
const BASE64ISH = /^[A-Za-z0-9+/=\r\n_-]{200,}$/;

function sizeLabel(chars: number): string {
  const bytes = Math.round(chars * 0.75);
  return bytes >= 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
}

function trimString(value: string, language: Lang): string {
  if (value.startsWith('data:') && value.length > 64) {
    const mime = /^data:([^;,]+)/.exec(value)?.[1] || 'binary';
    return pick(language, `[${mime} 数据 · ${sizeLabel(value.length)}]`, `[${mime} data · ${sizeLabel(value.length)}]`);
  }
  if (BASE64ISH.test(value)) return pick(language, `[二进制数据 · ${sizeLabel(value.length)}]`, `[binary data · ${sizeLabel(value.length)}]`);
  if (value.length <= MAX_STRING) return value;
  return value.slice(0, MAX_STRING) + pick(language, `…（另有 ${value.length - MAX_STRING} 字）`, `… (+${value.length - MAX_STRING} chars)`);
}

/** 「查看原始数据」用：截断长字符串与 base64、图片块只留类型与大小、数组与层级封顶。 */
export function sanitizeToolDetail(value: unknown, language: Lang = 'zho', depth = 0): unknown {
  if (typeof value === 'string') return trimString(value, language);
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return Array.isArray(value) ? `[… ${value.length}]` : '{…}';
  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_ARRAY).map(item => sanitizeToolDetail(item, language, depth + 1));
    if (value.length > MAX_ARRAY) items.push(pick(language, `…（另有 ${value.length - MAX_ARRAY} 项）`, `… (+${value.length - MAX_ARRAY} items)`));
    return items;
  }
  const record = value as Record<string, unknown>;
  if (record.type === 'image' && typeof record.data === 'string') {
    return { type: 'image', mimeType: record.mimeType, data: pick(language, `[图片数据 · ${sizeLabel(record.data.length)}]`, `[image data · ${sizeLabel(record.data.length)}]`) };
  }
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(record)) out[key] = sanitizeToolDetail(item, language, depth + 1);
  return out;
}

/** 原始数据面板的文本：参数与结果各一段，已脱敏。 */
export function toolRawText(args: unknown, result: unknown, language: Lang = 'zho'): string {
  const parts: Record<string, unknown> = {};
  if (args !== undefined) parts[pick(language, '参数', 'args')] = sanitizeToolDetail(args, language);
  if (result !== undefined) parts[pick(language, '结果', 'result')] = sanitizeToolDetail(result, language);
  return JSON.stringify(parts, null, 2);
}

/**
 * 工具用时（2026-12-04 Hark 对比 T3）：<1s 不显示（Hark 不显示用时，几百毫秒只是噪音）；
 * <60s 一位小数秒，再长用 1m 05s。用正文字体 + tabular-nums 显示（agentWorking.css），不用等宽 + 毫秒。
 */
export function formatToolDuration(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms)) return '';
  const value = Math.max(0, ms);
  if (value < 1000) return '';
  if (value < 60_000) return (Math.floor(value / 100) / 10).toFixed(1) + 's';
  const seconds = Math.floor(value / 1000);
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}

/**
 * 收据的标题（2026-12-04 Hark 对比 T1）：一句结果，而不是「N 个步骤」。
 * - 单步：这一步的结果句（「读取了画布：5 个节点」），没有结果句就用工具名。
 * - 多步：最后一个有结果句的步骤 + 「· N 步」；有失败时用第一个失败步骤的工具名（状态里写「N 个失败」）。
 * 只从真实摘要推出，不编造。
 */
export function toolReceiptHeadline(steps: ReadonlyArray<{ title: string; summary: string; status?: 'pending' | 'success' | 'error' | 'denied' }>, language: Lang = 'zho'): string {
  if (!steps.length) return '';
  const failed = steps.find(step => step.status === 'error' || step.status === 'denied');
  const chosen = failed ?? [...steps].reverse().find(step => step.summary.trim()) ?? steps[steps.length - 1];
  const sentence = (failed ? failed.title : chosen.summary.trim() || chosen.title).trim();
  if (steps.length === 1) return sentence;
  return sentence + (language === 'en' ? ` · ${steps.length} steps` : ` · ${steps.length} 步`);
}

/** 步骤卡头部：「3 个步骤 · 执行中」/「… · 思考中」（一轮没结束）/「3 个步骤 · 已完成」/「… · 1 个失败」。只数真实状态。 */
export function toolStepsHeadline(statuses: ReadonlyArray<'pending' | 'success' | 'error' | 'denied' | undefined>, running: boolean, language: Lang = 'zho'): { count: string; state: string; tone: 'active' | 'done' | 'error' | 'idle' } {
  const total = statuses.length;
  const failed = statuses.filter(status => status === 'error' || status === 'denied').length;
  const pending = statuses.filter(status => !status || status === 'pending').length;
  const count = language === 'en' ? `${total} step${total === 1 ? '' : 's'}` : `${total} 个步骤`;
  if (pending && running) return { count, state: pick(language, '执行中', 'Running'), tone: 'active' };
  if (pending) return { count, state: pick(language, '未完成', 'Interrupted'), tone: 'idle' };
  // 这一轮还在跑、只是这批工具都结束了（模型在想下一步）：不写「已完成」，那是收据的话（2026-12-15）。
  if (running && !failed) return { count, state: pick(language, '思考中', 'Thinking'), tone: 'active' };
  if (failed) return { count, state: pick(language, `${failed} 个失败`, `${failed} failed`), tone: 'error' };
  return { count, state: pick(language, '已完成', 'Done'), tone: 'done' };
}

// ---------------------------------------------------------------------------
// Codex 式工具活动行（2026-12-14，用户「你看看 codex 是咋样的」）
// Codex TUI（openai/codex codex-rs/tui/src/exec_cell/render.rs）：「• Explored └ Read a.md, b.md」「• Ran pnpm test └ 输出前几行 … +N lines」；
// Codex 桌面版：一轮的工具折成一行汇总「Edited 3 files, explored 2 files, 2 searches」「Ran 2 commands ›」，点开是一行一个调用，
// 每行再点开才看输出。这里给每个调用一个「动词 + 对象」，给一组调用一句汇总，给展开后的输出一个截断预览。只从真实参数与结果推出。
// ---------------------------------------------------------------------------

export type ToolActivityKind = 'skill' | 'explore' | 'edit' | 'run' | 'ask';

export interface ToolActivity {
  kind: ToolActivityKind;
  /** 动词短语（「使用技能」「读取画布」「查找节点」）。 */
  verb: string;
  /** 对象（技能 id、搜索词、节点名、「5 个节点 · 2 条连线」）；没有就为空串。 */
  target: string;
}

const EXPLORE_TOOLS = new Set([
  'iris_workflow_inspect', 'iris_workflow_selection_get', 'iris_workflow_media_view', 'iris_workflow_search_nodes',
  'iris_workflow_focus_nodes', 'iris_web_search', 'iris_grep', 'iris_node_tool_list', 'iris_pipeline_run_get',
  'iris_canvas_summary', 'iris_canvas_lineage', 'iris_workflow_history', 'iris_skill_search', 'iris_tool_search', 'iris_tools_load',
]);
const EDIT_TOOLS = new Set(['iris_workflow_apply', 'iris_note_write', 'iris_canvas_layout']);

function clip(text: string, max = 60): string {
  const value = text.replace(/\s+/g, ' ').trim();
  return value.length > max ? value.slice(0, max - 1) + '…' : value;
}

/** 一次工具调用的「动词 + 对象」。title 是面板里的中文工具名（agentToolLabel），未登记的工具用它当动词。 */
export function describeToolActivity(input: AgentToolSummaryInput & { title?: string }): ToolActivity {
  const language: Lang = input.language === 'en' ? 'en' : 'zho';
  const name = String(input.toolName || '');
  const args = asRecord(input.args);
  const status = input.status || 'pending';
  const text = status === 'pending' ? '' : toolResultText(input.result);
  const title = (input.title || name || pick(language, '工具调用', 'Tool call')).trim();
  const ok = status === 'success';

  if (name === 'iris_skill_read') {
    const header = skillReadHeaderOf(text);
    const id = header?.id || String(args?.id || '').trim();
    const file = header?.file || String(args?.file || 'SKILL.md');
    const target = id + (file && file !== 'SKILL.md' ? ` · ${file}` : '');
    const already = ok && /\n已读过/.test(text);
    return { kind: 'skill', verb: pick(language, '使用技能', 'Used skill'), target: target + (already ? pick(language, '（已读过）', ' (already read)') : '') };
  }
  if (name === 'iris_ask') {
    const answer = ok ? answerSummary(input.result, language).replace(/^(你的回答：|Answered: )/, '') : '';
    return { kind: 'ask', verb: pick(language, '向你提问', 'Asked you'), target: clip(answer) };
  }
  if (name === 'iris_workflow_inspect') {
    const json = ok ? parseJson(text) : undefined;
    const nodes = countOf(json, 'nodes') ?? (Array.isArray(json) ? json.length : undefined);
    const edges = countOf(json, 'edges') ?? countOf(json, 'connections');
    const target = nodes === undefined ? '' : pick(language, `${nodes} 个节点`, `${nodes} node${nodes === 1 ? '' : 's'}`)
      + (edges === undefined ? '' : pick(language, ` · ${edges} 条连线`, ` · ${edges} link${edges === 1 ? '' : 's'}`));
    return { kind: 'explore', verb: title, target };
  }
  if (name === 'iris_workflow_selection_get') {
    const json = ok ? parseJson(text) : undefined;
    const titles = nodeTitles(json);
    const nodes = countOf(json, 'nodes') ?? (Array.isArray(json) ? json.length : undefined);
    const target = titles.length ? joinNames(titles, language) : ok && !nodes ? pick(language, '没有选中节点', 'nothing selected') : nodes ? pick(language, `${nodes} 个节点`, `${nodes} nodes`) : '';
    return { kind: 'explore', verb: title, target };
  }
  if (name === 'iris_workflow_media_view') {
    const names = ok ? mediaViewNames(text) : [];
    const ids = Array.isArray(args?.nodeIds) ? args!.nodeIds.length : 0;
    const target = names.length ? joinNames(names, language) : ids ? pick(language, `${ids} 个节点`, `${ids} node${ids === 1 ? '' : 's'}`) : '';
    return { kind: 'explore', verb: title, target };
  }
  if (name === 'iris_workflow_apply') {
    const operations = Array.isArray(args?.operations) ? args!.operations.length : Array.isArray(args?.ops) ? args!.ops.length : 0;
    return { kind: 'edit', verb: title, target: operations ? pick(language, `${operations} 项修改`, `${operations} change${operations === 1 ? '' : 's'}`) : '' };
  }
  if (name === 'iris_memory') {
    const action = String(args?.action || '');
    const query = String(args?.query || '').trim();
    if (action === 'add' || action === 'delete') return { kind: 'edit', verb: action === 'add' ? pick(language, '写入记忆', 'Saved memory') : pick(language, '删除记忆', 'Deleted memory'), target: clip(String(args?.text || args?.content || args?.id || '')) };
    const count = (text.match(/^- \[/gm) || []).length;
    return { kind: 'explore', verb: action === 'search' ? pick(language, '搜索记忆', 'Searched memory') : pick(language, '查看记忆', 'Read memory'), target: query ? clip(query) : count ? pick(language, `${count} 条`, `${count}`) : '' };
  }
  if (name === 'iris_generate') {
    const type = String(args?.type || '');
    const verb = type === 'image' ? pick(language, '生成图片', 'Generated image') : type === 'video' ? pick(language, '生成视频', 'Generated video') : type === 'audio' ? pick(language, '生成音频', 'Generated audio') : title;
    return { kind: 'run', verb, target: clip(String(args?.title || args?.prompt || '')) };
  }
  const query = String(args?.query || args?.pattern || args?.q || '').trim();
  const kind: ToolActivityKind = EXPLORE_TOOLS.has(name) ? 'explore' : EDIT_TOOLS.has(name) ? 'edit' : 'run';
  if (query) return { kind, verb: title, target: clip(query) };
  const nodeTitle = String(args?.title || args?.nodeTitle || '').trim();
  if (nodeTitle) return { kind, verb: title, target: clip(nodeTitle) };
  // 画布类 JSON 结果（iris_canvas_summary 等）：数节点。
  const json = ok ? asRecord(parseJson(text)) : undefined;
  const nodeCount = typeof json?.nodeCount === 'number' ? json.nodeCount : Array.isArray(json?.nodes) ? json!.nodes.length : undefined;
  if (nodeCount !== undefined) return { kind, verb: title, target: pick(language, `${nodeCount} 个节点`, `${nodeCount} node${nodeCount === 1 ? '' : 's'}`) };
  // 其余：结果首行（JSON 不算）做对象，避免把结果原文塞进标题。
  const line = ok && parseJson(text) === undefined ? firstLine(text) : '';
  return { kind, verb: title, target: line && line !== title ? clip(line) : '' };
}

type ActivityStatus = 'pending' | 'success' | 'error' | 'denied' | undefined;

/**
 * 一组调用的一行汇总（Codex 桌面版「Edited 3 files, explored 2 files, 2 searches」）。
 * 单个调用直接写「动词 对象」（「使用技能 vox-director」）；多个按类别数：使用了 1 个技能，已浏览 2 项，已修改 1 处，已执行 1 项，提问 1 次。
 * 失败 / 中断写在括号里。
 */
export function toolActivityHeadline(items: ReadonlyArray<ToolActivity & { status?: ActivityStatus }>, language: Lang = 'zho'): string {
  if (!items.length) return '';
  const failed = items.filter(item => item.status === 'error' || item.status === 'denied').length;
  const pending = items.filter(item => !item.status || item.status === 'pending').length;
  let base: string;
  if (items.length === 1) {
    base = [items[0].verb, items[0].target].filter(Boolean).join(' ');
  } else {
    const count = (kind: ToolActivityKind) => items.filter(item => item.kind === kind).length;
    const en = language === 'en';
    const parts: string[] = [];
    const add = (n: number, zho: string, enText: string) => { if (n) parts.push(en ? enText : zho); };
    add(count('skill'), `使用了 ${count('skill')} 个技能`, `used ${count('skill')} skill${count('skill') === 1 ? '' : 's'}`);
    add(count('explore'), `已浏览 ${count('explore')} 项`, `explored ${count('explore')}`);
    add(count('edit'), `已修改 ${count('edit')} 处`, `edited ${count('edit')}`);
    add(count('run'), `已执行 ${count('run')} 项`, `ran ${count('run')}`);
    add(count('ask'), `提问 ${count('ask')} 次`, `asked ${count('ask')}`);
    base = parts.join(en ? ', ' : '，');
    if (en) base = base.charAt(0).toUpperCase() + base.slice(1);
  }
  if (language === 'en') return base + (failed ? ` (${failed} failed)` : '') + (pending ? ' (stopped)' : '');
  return base + (failed ? `（${failed} 个失败）` : '') + (pending ? '（已中断）' : '');
}

/**
 * 展开某一行后的输出预览（Codex：最多 5 行，其余写「… +N lines」）。技能读取预览原文（去掉标题行）；
 * 其余是结果文字（JSON 先缩进、长串先截断）。图片只在缩略图里，不进预览。
 */
export function toolOutputPreview(toolName: string | undefined, result: unknown, status: ActivityStatus, language: Lang = 'zho', maxLines = 5): { lines: string[]; omitted: number } {
  if (!status || status === 'pending') return { lines: [], omitted: 0 };
  let text = skillReadContent(toolName, result) || toolResultText(result);
  const json = parseJson(text);
  if (json !== undefined) text = JSON.stringify(sanitizeToolDetail(json, language), null, 2);
  const all = text.replace(/\r/g, '').split('\n').map(line => (line.length > 160 ? line.slice(0, 159) + '…' : line));
  while (all.length && !all[0].trim()) all.shift();
  while (all.length && !all[all.length - 1].trim()) all.pop();
  return { lines: all.slice(0, maxLines), omitted: Math.max(0, all.length - maxLines) };
}
