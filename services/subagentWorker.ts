/**
 * 子 Agent 的真 worker（2026-12-08，差距报告 A2 · P2）：`iris_delegate_subagent` 派出去的每个子任务不再只回一句「只读检查」，
 * 而是自己跑一个小的「想 → 调工具 → 看结果」循环，直到给出一句结论（或步数用完）。
 *
 * 设计取舍：
 * - 只用一组受限工具（读画布 / 读节点 / 写备注 / 改提示词 / 移动节点 / 建 HTML 节点），不能生成、不能删除——花钱和删除仍只走主面板的确认卡。
 *   写画布全部经派发器给的 commitOps → CanvasMutationCoordinator：不相交的写自动 Rebase，同一节点的并发写以 REVISION_CONFLICT 拒绝
 *   （拒绝原样回给子 Agent，它换做法或在结论里报告）。2026-12-09 起加了 move_nodes / create_html_node，
 *   让「排版 / 做 HTML」这类 lane 能自己落到画布，而不是只写便签再由主 Agent 解析坐标。
 *   写类工具按用户的审批模式过 `resolveToolApproval`：需要询问时调用 `approve`（主面板的确认卡），用户拒绝就告诉子 Agent「被拒绝」，
 *   不再像以前那样在无人值守时直接拒掉（agentToolPolicy.ts 的 headless → deny）。没有 `approve` 时保持 fail closed。
 * - 每一步用 JSON 协议问模型（{"tool","args","say"} 或 {"done":true,"summary"}），不依赖各家原生 tool calling，
 *   所以任何 OpenAI 兼容的文本线路都能跑；模型客户端可注入，单测用假的。
 * - 没配模型（没有 Key）时不抛异常：返回清楚的一句「没有可用的对话模型」，派发器把它记成 blocked。
 * - 进度通过 `onProgress` 报给共享的 AgentRun 状态（useCanvasAgentStore.subRuns），任务条 / 节点标记读同一份。
 * - 不建第二套会话库：子 Agent 的过程不落盘，主对话只收派发器的一行回执（父 Agent 上下文不变胖）。
 */
import type { ConcurrentCommitResult } from './canvasConcurrencyEngine';
import { resolveToolApproval, type ApprovalContext, type ToolTier } from './agentToolPolicy';
import { CODE_PROJECT_NODE_TYPE, createCodeProject } from './codeProject';
import type { CoalescedCanvasProjectCoordinator, CoordinatorSubagentExecutorContext, SubagentTaskSpec, SubagentWorkerFn } from './subagentDelegation';

// 画布类型从派发器的签名里取（services 不再新增对 components 的直接依赖，见 guard:architecture）。
type WorkflowProject = ReturnType<CoalescedCanvasProjectCoordinator['getLatestProject']>;
type WorkflowNode = WorkflowProject['nodes'][number];
type WorkflowDocumentOperation = Parameters<NonNullable<CoordinatorSubagentExecutorContext['commitOps']>>[0][number];

/** 一步模型调用：系统提示 + 用户提示 → 原始文本。失败时给 reason，不抛。 */
export type SubagentModelClient = (input: { system: string; prompt: string; signal: AbortSignal }) => Promise<
  | { ok: true; text: string }
  | { ok: false; reason: 'no_route' | 'network' | 'http_error'; error: string }
>;

export type SubagentProgressPhase = 'running' | 'waiting' | 'done' | 'error' | 'stopped';

export interface SubagentProgress {
  subagentId: string;
  role: string;
  intent: string;
  phase: SubagentProgressPhase;
  /** 正在用的工具（人话）。 */
  tool?: string;
  /** 正在处理的节点（只来自真实工具参数）。 */
  targetNodeIds?: string[];
  /** 子 Agent 这一步说的一句话（模型原话，截断）。 */
  say?: string;
  /** 结束时的一句结论 / 出错原因。 */
  summary?: string;
}

/** 子 Agent 要做需要用户确认的事：交给主面板的确认卡，返回用户是否同意。 */
export type SubagentApproveFn = (input: {
  subagentId: string;
  role: string;
  tool: string;
  summary: string;
  args: Record<string, unknown>;
  tier: ToolTier;
  hardGate?: 'spend' | 'delete';
}) => Promise<boolean>;

export interface SubagentWorkerDeps {
  /** 模型客户端；null 表示没配模型（没有 Key）。 */
  model: SubagentModelClient | null;
  getProject: () => WorkflowProject;
  /** 当前审批上下文（与主面板同一份）；缺省 fail closed（always-ask）。 */
  getApproval?: () => ApprovalContext;
  approve?: SubagentApproveFn;
  onProgress?: (update: SubagentProgress) => void;
  /**
   * 登记这个子 Agent 自己的停止入口（Raycast taste P1-2）：父对话里它那张卡片的「停止」只 abort 它，不碰同批的其它子 Agent。
   * 返回撤销登记的函数；worker 结束时调用。
   */
  registerStop?: (subagentId: string, stop: () => void) => () => void;
  /** 每个子 Agent 最多几步（一步 = 一次模型调用）；缺省 6。用完还没结论时，再多问一次「只汇报、不调工具」的收尾。 */
  maxSteps?: number;
  /**
   * 单个子 Agent 的运行时间上限（毫秒，缺省 120_000；0 = 不限）。等用户点确认卡的时间不算在内。
   * 到点即停（模型客户端不理 signal 也能退出），回执记为 error · SUBAGENT_TIMEOUT，与用户手动停止（aborted）分开。
   * 学 oh-my-pi `task.maxRuntimeMs`：一条挂住的线路不该拖住整批。
   */
  timeoutMs?: number;
  newNodeId?: () => string;
}

/** 连续几次回复不是约定的 JSON 就提前收尾（学 oh-my-pi MAX_YIELD_TOOL_ERRORS）。 */
export const SUBAGENT_MAX_INVALID_REPLIES = 3;
export const SUBAGENT_DEFAULT_TIMEOUT_MS = 120_000;
/** 批级共享背景进提示词的上限（字）。 */
export const SUBAGENT_CONTEXT_MAX_CHARS = 1500;

export const SUBAGENT_NO_MODEL_MESSAGE = '没有可用的对话模型（在「设置 → 模型服务」里配一个 Agent 文本模型的 Key 后再试），子 Agent 没有运行。';

interface SubagentToolDef {
  name: string;
  label: string;
  tier: ToolTier;
  doc: string;
  run(args: Record<string, unknown>, ctx: ToolRunContext): Promise<{ text: string; affected?: string[] }>;
}

interface ToolRunContext {
  project: WorkflowProject;
  /** 派发时给的相关节点：非空时 move_nodes 只能动这些节点（lane 之间不抢同一批节点）。 */
  allowedNodeIds?: readonly string[];
  /** 子 Agent 的角色：写进新节点 metadata.lane，便于合并回执与评测。 */
  lane?: string;
  commitOps?: (ops: readonly WorkflowDocumentOperation[], expectedRevision?: number) => Promise<ConcurrentCommitResult>;
  newNodeId: () => string;
}

const clip = (text: unknown, max: number) => {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

function nodeLine(node: WorkflowNode) {
  const prompt = typeof node.metadata?.prompt === 'string' ? node.metadata.prompt : '';
  return `- ${node.id} · ${node.type} · 「${clip(node.title || '未命名', 30)}」${prompt ? ` · 提示词：${clip(prompt, 60)}` : ''}`;
}

async function commit(ctx: ToolRunContext, ops: WorkflowDocumentOperation[]) {
  if (!ctx.commitOps) throw new Error('这次派发没有可写的画布（只读模式）。');
  const receipt = await ctx.commitOps(ops);
  if (receipt.ok === false) throw new Error(receipt.message);
  return receipt;
}

/** 子 Agent 能用的全部工具：两只读、四写；没有生成、没有运行、没有删除。 */
export const SUBAGENT_TOOLS: readonly SubagentToolDef[] = [
  {
    name: 'read_canvas',
    label: '读取画布',
    tier: 'read',
    doc: 'read_canvas {} —— 列出画布上的节点（id · 类型 · 标题 · 提示词开头），最多 40 个。',
    async run(_args, ctx) {
      const nodes = ctx.project.nodes.slice(0, 40);
      return { text: nodes.length ? `画布上 ${ctx.project.nodes.length} 个节点：\n${nodes.map(nodeLine).join('\n')}` : '画布是空的。' };
    },
  },
  {
    name: 'read_node',
    label: '查看节点',
    tier: 'read',
    doc: 'read_node {"nodeId": "..."} —— 看一个节点的标题、类型、完整提示词和状态。',
    async run(args, ctx) {
      const node = ctx.project.nodes.find(item => item.id === String(args.nodeId || ''));
      if (!node) return { text: `找不到节点 ${String(args.nodeId || '')}。` };
      const prompt = typeof node.metadata?.prompt === 'string' ? node.metadata.prompt : '';
      return { text: `${node.id} · ${node.type} · 「${node.title || '未命名'}」 · 状态 ${node.metadata?.status || 'idle'}\n提示词：${prompt || '（空）'}` };
    },
  },
  {
    name: 'write_note',
    label: '写备注',
    tier: 'write',
    doc: 'write_note {"text": "...", "nearNodeId"?: "..."} —— 在画布上新建一个文字备注节点（放在 nearNodeId 右边，没给就放在最右边）。',
    async run(args, ctx) {
      const text = String(args.text || '').trim();
      if (!text) return { text: 'write_note 需要非空的 text。' };
      const near = ctx.project.nodes.find(item => item.id === String(args.nearNodeId || ''));
      const right = ctx.project.nodes.reduce((max, node) => Math.max(max, node.position.x + (node.width || 280)), 0);
      const position = near ? { x: near.position.x + (near.width || 280) + 40, y: near.position.y } : { x: right + 60, y: 0 };
      const id = ctx.newNodeId();
      await commit(ctx, [{ type: 'add_node', node: { id, type: 'text', title: clip(text, 20) || '备注', position, width: 280, height: 160, metadata: { content: text, origin: 'agent' } } as unknown as WorkflowNode }]);
      return { text: `已新建备注节点 ${id}。`, affected: [id] };
    },
  },
  {
    name: 'update_prompt',
    label: '改提示词',
    tier: 'write',
    doc: 'update_prompt {"nodeId": "...", "prompt": "..."} —— 改写一个节点的提示词（不会运行生成）。',
    async run(args, ctx) {
      const node = ctx.project.nodes.find(item => item.id === String(args.nodeId || ''));
      const prompt = String(args.prompt || '').trim();
      if (!node) return { text: `找不到节点 ${String(args.nodeId || '')}。` };
      if (!prompt) return { text: 'update_prompt 需要非空的 prompt。' };
      await commit(ctx, [{ type: 'update_node', id: node.id, metadata: { ...node.metadata, prompt } }]);
      return { text: `已改写「${node.title || node.id}」的提示词（未运行生成）。`, affected: [node.id] };
    },
  },
  {
    name: 'move_nodes',
    label: '移动节点',
    tier: 'write',
    doc: 'move_nodes {"positions": [{"nodeId": "...", "x": 0, "y": 0}, ...]} —— 把节点移到给定坐标（排版用，一次可移多个；只能动派给你的相关节点）。',
    async run(args, ctx) {
      const raw = Array.isArray(args.positions) ? args.positions as Array<Record<string, unknown>> : [];
      const positions = raw.map(item => ({ id: String(item?.nodeId ?? item?.id ?? ''), x: Number(item?.x), y: Number(item?.y) }));
      if (!positions.length) return { text: 'move_nodes 需要 positions 数组。' };
      const bad = positions.filter(item => !item.id || !Number.isFinite(item.x) || !Number.isFinite(item.y));
      if (bad.length) return { text: `move_nodes 的坐标不合法：${bad.map(item => item.id || '(空 id)').join('、')}。` };
      const missing = positions.filter(item => !ctx.project.nodes.some(node => node.id === item.id)).map(item => item.id);
      if (missing.length) return { text: `找不到节点：${missing.join('、')}。` };
      const allowed = ctx.allowedNodeIds?.length ? new Set(ctx.allowedNodeIds) : null;
      const outside = allowed ? positions.filter(item => !allowed.has(item.id)).map(item => item.id) : [];
      if (outside.length) return { text: `这些节点不在派给你的范围里，不能移动：${outside.join('、')}。` };
      await commit(ctx, [{ type: 'move_nodes', positions: positions.map(item => ({ id: item.id, position: { x: item.x, y: item.y } })) } as unknown as WorkflowDocumentOperation]);
      return { text: `已移动 ${positions.length} 个节点。`, affected: positions.map(item => item.id) };
    },
  },
  {
    name: 'create_html_node',
    label: '建 HTML 节点',
    tier: 'write',
    doc: 'create_html_node {"title": "...", "html": "<!doctype html>…", "nearNodeId"?: "..."} —— 新建一个沙箱 HTML/JS 节点（可写 SVG、CSS 动画；只在 sandbox="allow-scripts" 里运行，不能联网取画布图片）。',
    async run(args, ctx) {
      const html = String(args.html || '').trim();
      if (!html || !/<[a-z!]/i.test(html)) return { text: 'create_html_node 需要非空的 html（完整 HTML 文档或片段）。' };
      if (html.length > 200_000) return { text: 'html 太长（上限 200k 字符），请精简。' };
      const title = clip(args.title || 'HTML 动画', 40) || 'HTML 动画';
      const near = ctx.project.nodes.find(item => item.id === String(args.nearNodeId || ''));
      const right = ctx.project.nodes.reduce((max, node) => Math.max(max, node.position.x + (node.width || 280)), 0);
      const position = near ? { x: near.position.x + (near.width || 280) + 40, y: near.position.y } : { x: right + 60, y: 0 };
      const id = ctx.newNodeId();
      const codeProject = await createCodeProject({ id: `cp_${id}`, title, html, params: { width: 1280, height: 720, fps: 30, durationSec: 6 }, summary: 'v1 子 Agent 初稿' });
      await commit(ctx, [{
        type: 'add_node',
        node: { id, type: CODE_PROJECT_NODE_TYPE, title, position, width: 480, height: 340, metadata: { status: 'success', origin: 'agent', codeProject, ...(ctx.lane ? { lane: ctx.lane } : {}) } } as unknown as WorkflowNode,
      }]);
      return { text: `已新建 HTML 节点 ${id}（「${title}」）。`, affected: [id] };
    },
  },
];

/** 子 Agent 工具名单（测试 / 说明用）：只有这些，没有生成、运行、删除。 */
export const SUBAGENT_TOOL_NAMES: readonly string[] = SUBAGENT_TOOLS.map(tool => tool.name);

const TOOL_BY_NAME = new Map(SUBAGENT_TOOLS.map(tool => [tool.name, tool]));

function systemPrompt(task: SubagentTaskSpec, tools: readonly SubagentToolDef[]) {
  return [
    `你是 Iris 画布上的一个子 Agent，角色：${task.role}。总管派给你一件事，你只做这件事，做完用一句话汇报。`,
    '每一步只回一个 JSON 对象，不要别的文字：',
    '  调工具：{"say": "一句话说你要做什么", "tool": "工具名", "args": {...}}',
    '  结束：{"done": true, "summary": "一句话结论（做了什么 / 发现了什么）"}',
    '可用工具：',
    ...tools.map(tool => `  ${tool.doc}`),
    '你不能生成图片 / 视频，也不能删除任何东西；需要的话在结论里建议总管去做。',
  ].join('\n');
}

function contextLine(task: SubagentTaskSpec) {
  const raw = String(task.context ?? '').trim();
  if (!raw) return '';
  return `背景（这批子任务共享）：${raw.length > SUBAGENT_CONTEXT_MAX_CHARS ? `${raw.slice(0, SUBAGENT_CONTEXT_MAX_CHARS - 1)}…` : raw}`;
}

function userPrompt(task: SubagentTaskSpec, transcript: string[]) {
  return [
    contextLine(task),
    `任务：${task.intent}`,
    task.targetNodeIds?.length ? `相关节点：${task.targetNodeIds.join(', ')}` : '',
    transcript.length ? `已经做过的步骤：\n${transcript.join('\n')}` : '',
    '下一步？',
  ].filter(Boolean).join('\n\n');
}

/** 步数用完（或连续答非所问）时的收尾提示：不许再调工具，只交一句结论，说清做了什么、还差什么。 */
function finalizePrompt(task: SubagentTaskSpec, transcript: string[]) {
  return [
    contextLine(task),
    `任务：${task.intent}`,
    transcript.length ? `已经做过的步骤：\n${transcript.join('\n')}` : '',
    '步数已经用完。现在不许再调工具，只回一个 JSON：{"done": true, "summary": "一句话：做了什么、还差什么"}',
  ].filter(Boolean).join('\n\n');
}

function timeoutError(ms: number) {
  return Object.assign(new Error(`子 Agent 超时（${Math.round(ms / 1000)}s）已停下`), { code: 'SUBAGENT_TIMEOUT' });
}

/**
 * 在剩余时间内跑一步；到点先拒绝（SUBAGENT_TIMEOUT）再中止这一步的 signal，所以不理 signal 的客户端也拖不住。
 * 外部停止（用户点停）照常以 AbortError 结束。
 */
function withDeadline<T>(remainingMs: number, totalMs: number, outer: AbortSignal, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  if (!Number.isFinite(remainingMs)) return run(outer);
  if (remainingMs <= 0) return Promise.reject(timeoutError(totalMs));
  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => { if (settled) return; settled = true; clearTimeout(timer); outer.removeEventListener('abort', onOuter); fn(); };
    const onOuter = () => finish(() => { controller.abort(); reject(Object.assign(new Error('已停止'), { name: 'AbortError' })); });
    const timer = setTimeout(() => finish(() => { reject(timeoutError(totalMs)); controller.abort(); }), remainingMs);
    if (outer.aborted) { onOuter(); return; }
    outer.addEventListener('abort', onOuter, { once: true });
    run(controller.signal).then(value => finish(() => resolve(value)), error => finish(() => reject(error)));
  });
}

function parseStep(raw: string): { done: true; summary: string } | { done: false; tool: string; args: Record<string, unknown>; say: string } | null {
  const trimmed = String(raw || '').trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : trimmed;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const value = JSON.parse(body.slice(start, end + 1)) as Record<string, unknown>;
    if (value.done === true) return { done: true, summary: String(value.summary || '').trim() };
    if (typeof value.tool === 'string' && value.tool) {
      const args = value.args && typeof value.args === 'object' && !Array.isArray(value.args) ? value.args as Record<string, unknown> : {};
      return { done: false, tool: value.tool, args, say: String(value.say || '') };
    }
    return null;
  } catch {
    return null;
  }
}

const argTargets = (args: Record<string, unknown>) => [
  args.nodeId,
  args.nearNodeId,
  ...(Array.isArray(args.positions) ? (args.positions as Array<Record<string, unknown>>).map(item => item?.nodeId ?? item?.id) : []),
].filter((id): id is string => typeof id === 'string' && id.length > 0);

/**
 * 造一个 SubagentWorkerFn（交给 CoordinatorSubagentDispatcher.dispatchBatch({ worker })）。
 * 子任务的 maxTier = 'read' 时只给两个只读工具；write 时另有写备注 / 改提示词 / 移动节点 / 建 HTML 节点。
 */
export function createModelSubagentWorker(deps: SubagentWorkerDeps): SubagentWorkerFn {
  const maxSteps = Math.max(1, deps.maxSteps ?? 6);
  const timeoutMs = deps.timeoutMs === 0 ? Number.POSITIVE_INFINITY : Math.max(1, deps.timeoutMs ?? SUBAGENT_DEFAULT_TIMEOUT_MS);
  let counter = 0;
  const newNodeId = deps.newNodeId ?? (() => `sub_note_${Date.now().toString(36)}_${(counter += 1)}`);
  return async (ctx: CoordinatorSubagentExecutorContext) => {
    const { task, subagentId } = ctx;
    // 自己的 abort：父信号（整轮停止 / 调度器）传下来，卡片上的「停止」只停这一个。
    const own = new AbortController();
    const forward = () => own.abort();
    if (ctx.signal.aborted) own.abort(); else ctx.signal.addEventListener('abort', forward, { once: true });
    const signal = own.signal;
    const unregisterStop = deps.registerStop?.(subagentId, () => own.abort());
    const report = (update: Omit<SubagentProgress, 'subagentId' | 'role' | 'intent'>) => deps.onProgress?.({ subagentId, role: task.role, intent: task.intent, ...update });
    const stopped = () => Object.assign(new Error('已停止'), { name: 'AbortError', code: 'ABORTED' });
    try {
    if (!deps.model) {
      report({ phase: 'error', summary: SUBAGENT_NO_MODEL_MESSAGE });
      throw Object.assign(new Error(SUBAGENT_NO_MODEL_MESSAGE), { code: 'SUBAGENT_NO_MODEL' });
    }
    const tools = SUBAGENT_TOOLS.filter(tool => task.maxTier === 'write' || tool.tier === 'read');
    const transcript: string[] = [];
    const affected = new Set<string>();
    const model = deps.model;
    // 计时只算子 Agent 自己在跑的时间；等用户点确认卡的那段不算。
    let usedMs = 0;
    const timed = async <T>(run: (stepSignal: AbortSignal) => Promise<T>): Promise<T> => {
      const t0 = Date.now();
      try {
        return await withDeadline(timeoutMs - usedMs, timeoutMs, signal, run);
      } finally {
        usedMs += Date.now() - t0;
      }
    };
    let invalidStreak = 0;
    report({ phase: 'running', tool: '思考', ...(task.targetNodeIds?.length ? { targetNodeIds: [...task.targetNodeIds] } : {}) });
    try {
      for (let step = 0; step < maxSteps; step += 1) {
        if (signal.aborted) throw stopped();
        const reply = await timed(stepSignal => model({ system: systemPrompt(task, tools), prompt: userPrompt(task, transcript), signal: stepSignal }));
        // 模型客户端在 abort 后也可能正常返回：停了就不再往下走。
        if (signal.aborted) throw stopped();
        if (reply.ok === false) {
          const message = reply.reason === 'no_route' ? SUBAGENT_NO_MODEL_MESSAGE : `模型调用失败：${clip(reply.error, 120)}`;
          throw Object.assign(new Error(message), { code: reply.reason === 'no_route' ? 'SUBAGENT_NO_MODEL' : 'SUBAGENT_MODEL_ERROR' });
        }
        const parsed = parseStep(reply.text);
        if (!parsed) {
          transcript.push(`${step + 1}. （你的回复不是约定的 JSON，请只回一个 JSON 对象）`);
          invalidStreak += 1;
          if (invalidStreak >= SUBAGENT_MAX_INVALID_REPLIES) break;
          continue;
        }
        invalidStreak = 0;
        if (parsed.done === true) {
          const summary = parsed.summary || '已完成';
          report({ phase: 'done', summary });
          return { summary, affectedNodeIds: [...affected] };
        }
        const tool = TOOL_BY_NAME.get(parsed.tool);
        const targets = argTargets(parsed.args);
        if (!tool || !tools.includes(tool)) {
          transcript.push(`${step + 1}. 调用 ${parsed.tool} → 不可用（只能用：${tools.map(item => item.name).join(' / ')}）`);
          continue;
        }
        const guardVerdict = ctx.loopGuard.beforeToolCall(tool.name, parsed.args);
        if (!guardVerdict.allowed) {
          throw Object.assign(new Error(`子 Agent 在原地打转，已停下：${guardVerdict.message || guardVerdict.reason || tool.name}`), { code: 'SUBAGENT_LOOP' });
        }
        report({ phase: 'running', tool: tool.label, ...(targets.length ? { targetNodeIds: targets } : {}), ...(parsed.say ? { say: clip(parsed.say, 60) } : {}) });
        if (tool.tier !== 'read') {
          const resolution = resolveToolApproval({ ...(deps.getApproval?.() ?? { mode: 'always-ask' }), tool: `subagent.${tool.name}`, decision: { tier: tool.tier }, maxTier: task.maxTier === 'write' ? 'write' : 'read' });
          if (resolution.action === 'deny') {
            transcript.push(`${step + 1}. ${tool.name} → 被策略拒绝：${resolution.reason || ''}`);
            continue;
          }
          if (resolution.action === 'prompt') {
            if (!deps.approve) {
              transcript.push(`${step + 1}. ${tool.name} → 需要用户确认，但这次派发没人能确认，已拒绝。`);
              continue;
            }
            report({ phase: 'waiting', tool: tool.label, ...(targets.length ? { targetNodeIds: targets } : {}) });
            const approved = await raceAbort(deps.approve({
              subagentId,
              role: task.role,
              tool: tool.name,
              summary: `${task.role}：${tool.label}${parsed.say ? ` · ${clip(parsed.say, 40)}` : ''}`,
              args: parsed.args,
              tier: resolution.tier,
              ...(resolution.hardGate === 'spend' || resolution.hardGate === 'delete' ? { hardGate: resolution.hardGate } : {}),
            }), signal);
            if (signal.aborted) throw stopped();
            if (!approved) {
              transcript.push(`${step + 1}. ${tool.name} → 用户拒绝了。换个不需要改画布的做法，或直接汇报。`);
              report({ phase: 'running', tool: '思考' });
              continue;
            }
            report({ phase: 'running', tool: tool.label, ...(targets.length ? { targetNodeIds: targets } : {}) });
          }
        }
        let resultText: string;
        try {
          const result = await timed(() => tool.run(parsed.args, { project: deps.getProject(), commitOps: ctx.commitOps, newNodeId, allowedNodeIds: task.targetNodeIds, lane: task.role }));
          result.affected?.forEach(id => affected.add(id));
          resultText = result.text;
        } catch (error) {
          if ((error as { code?: string })?.code === 'SUBAGENT_TIMEOUT' || (error as Error)?.name === 'AbortError') throw error;
          resultText = `出错：${error instanceof Error ? error.message : String(error)}`;
        }
        ctx.loopGuard.afterToolResult({ isError: resultText.startsWith('出错'), ...(resultText.startsWith('出错') ? { errorText: resultText } : {}), mutatedState: tool.tier !== 'read' && !resultText.startsWith('出错') });
        transcript.push(`${step + 1}. ${tool.name} ${JSON.stringify(parsed.args)} → ${clip(resultText, 600)}`);
      }
      // 步数用完 / 连续答非所问：再问一次只汇报（学 oh-my-pi forced final yield），结果如实标成未完成，不冒充 [DONE]。
      if (signal.aborted) throw stopped();
      const fallback = `步数用完（${maxSteps} 步）还没结论；已做：${transcript.length} 步`;
      let summary = fallback;
      const final = await timed(stepSignal => model({ system: systemPrompt(task, []), prompt: finalizePrompt(task, transcript), signal: stepSignal }));
      if (final.ok) {
        const parsed = parseStep(final.text);
        if (parsed?.done === true && parsed.summary) summary = parsed.summary;
      }
      report({ phase: 'done', summary: `未完成：${summary}` });
      return { summary, affectedNodeIds: [...affected], incomplete: true };
    } catch (error) {
      if (signal.aborted) {
        report({ phase: 'stopped', summary: '已停止' });
        throw error instanceof Error && error.name === 'AbortError' ? error : stopped();
      }
      report({ phase: 'error', summary: error instanceof Error ? error.message : String(error) });
      throw error;
    }
    } finally {
      ctx.signal.removeEventListener('abort', forward);
      unregisterStop?.();
    }
  };
}

/** 等确认时被停止：不再等那张确认卡，直接按停止处理。那张确认卡仍留在面板上（之后点什么都不会再让这个子 Agent 动）。 */
function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T | false> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise(resolve => {
    const onAbort = () => resolve(false);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(value => { signal.removeEventListener('abort', onAbort); resolve(value); }, () => { signal.removeEventListener('abort', onAbort); resolve(false); });
  });
}
