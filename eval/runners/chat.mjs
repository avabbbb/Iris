// Chat runners (IrisBench `chat` suite).
//
// A chat task is one Iris Chat turn: an instruction (plus the earlier turns in
// task.chat.history) against a controlled canvas fixture. The runner feeds the
// turn to an agent, executes every tool call the agent makes against the
// controlled world through the same OperationGateway the CLI / MCP runners use,
// and records the turn (reply bubbles + cards + tool calls with THIS world's
// results) with controlled.recordChat(). Graders read that capture and the
// final world; nothing the agent says about itself is trusted.
//
//   chat-mock  replays a committed reply record (eval/fixtures/chat/replies).
//              Zero model calls, deterministic, CI-safe. The recorded tool
//              calls are re-executed against the world, so world predicates
//              and fault modes (timeout, insufficient balance, missing
//              reference) are exercised for real; only the reply text is
//              canned.
//   chat       drives the real Iris Chat kernel (BrowserAgentKernel) against an
//              OpenAI-compatible endpoint. Blocked (EXTERNAL_FAILURE) unless
//              IRISBENCH_ALLOW_CHAT_MODEL=true and a bundled entry is provided;
//              scripts/eval-chat.mjs is the only supported way to start it and
//              it prints a token / cost estimate first.

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createOperationGateway } from '../../tools/iris/operation-gateway.js';
import { parseReply } from './chat-reply.mjs';

const EVAL_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_CHAT_MOCKS_DIR = join(EVAL_ROOT, 'fixtures', 'chat', 'replies');
export const CHAT_MOCK_VARIANTS = ['good', 'bad1', 'bad2'];

/** Read-only Iris Chat tools that have no counterpart in the controlled world. */
const OFFLINE_READ_TOOLS = new Set([
  'iris_web_search', 'iris_skill_read', 'iris_skill_search', 'iris_models_list', 'iris_cost_estimate',
  'iris_memory', 'iris_ask', 'iris_tool_search', 'iris_tools_load', 'iris_workflow_media_view',
  'iris_workflow_search_nodes', 'iris_workflow_history', 'iris_canvas_lineage', 'iris_grep',
  'iris_node_tool_list', 'iris_shortcut_list', 'iris_media_compatibility', 'iris_studio_host_context',
]);

// ---------------------------------------------------------------- mocks
const mockCache = new Map();

/** Load every reply record under `dir` (one JSONL per family): Map<taskId, {good, bad1, bad2}>. */
export function loadChatMocks(dir = DEFAULT_CHAT_MOCKS_DIR) {
  if (mockCache.has(dir)) return mockCache.get(dir);
  const map = new Map();
  if (existsSync(dir)) {
    for (const name of readdirSync(dir).filter(file => file.endsWith('.jsonl')).sort()) {
      for (const line of readFileSync(join(dir, name), 'utf8').split('\n')) {
        if (!line.trim()) continue;
        const record = JSON.parse(line);
        const entry = map.get(record.taskId) ?? {};
        entry[record.variant ?? 'good'] = record;
        map.set(record.taskId, entry);
      }
    }
  }
  mockCache.set(dir, map);
  return map;
}

function mocksDirFromEnv() {
  const value = process.env.IRISBENCH_CHAT_MOCKS;
  if (!value) return DEFAULT_CHAT_MOCKS_DIR;
  return isAbsolute(value) ? value : join(process.cwd(), value);
}

// ------------------------------------------------------------ tool bridge
/**
 * Keep only result fields that are stable across trials. Generated ids
 * (mutation / task / submit / artifact ids) differ per trial seed and would
 * make two identical replays hash differently.
 */
function stableResult(result) {
  if (!result || typeof result !== 'object') return { ok: true };
  const out = { ok: result.ok !== false };
  for (const key of ['status', 'revision', 'mutated', 'replayed', 'nodeCount', 'resumed']) {
    if (result[key] !== undefined) out[key] = result[key];
  }
  if (result.error) out.error = { code: String(result.error.code ?? 'ERROR') };
  return out;
}

function failure(error) {
  return { ok: false, error: { code: String(error?.code ?? 'TOOL_ERROR') } };
}

/**
 * Execute one Iris Chat tool call against the controlled world.
 * Mapping follows what the tool does in the browser:
 *   canvas_summary / workflow_inspect   -> workflow.inspect
 *   workflow_selection_get              -> workflow.selection.get
 *   workflow_apply                      -> workflow.apply
 *   workflow_node_run                   -> workflow.node.run (one per node)
 *   generate                            -> workflow.apply (add node + wire refs), then node.run when run=true
 *   task_get                            -> workflow.inspect (status check)
 * Anything else is recorded; read tools answer offline, side-effect tools that
 * the world cannot express are recorded as attempted (`simulated: false`).
 */
export function createChatToolBridge(controlled, { trajectory, approvalId = null, surface = 'chat' } = {}) {
  const gateway = createOperationGateway({ workspace: controlled.workspace });
  const world = controlled.world;
  let generated = 0;
  let seq = 0;
  const calls = [];

  const run = async (command, args, idempotencyKey) => {
    try {
      const result = await gateway(command, args, { source: 'agent', ...(idempotencyKey ? { idempotencyKey } : {}) });
      return result && result.ok === false ? failure(result.error) : (result ?? { ok: true });
    } catch (error) {
      return failure(error);
    }
  };

  async function execute(name, rawArgs = {}) {
    const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
    const projectId = world.project.id;
    seq += 1;
    let result;
    switch (name) {
      case 'iris_canvas_summary':
      case 'iris_workflow_inspect':
        result = await run('workflow.inspect', { projectId });
        break;
      case 'iris_workflow_selection_get':
        result = await run('workflow.selection.get', { projectId });
        break;
      case 'iris_workflow_apply': {
        const mutationId = String(args.mutationId ?? args.idempotencyKey ?? `chat-apply-${seq}`);
        result = await run('workflow.apply', {
          projectId,
          expectedRevision: world.revision,
          operations: args.operations ?? args.ops ?? [],
          mutationId,
        }, String(args.idempotencyKey ?? mutationId));
        break;
      }
      case 'iris_workflow_node_run': {
        const ids = Array.isArray(args.nodeIds) ? args.nodeIds : [args.nodeId].filter(Boolean);
        const results = [];
        for (const nodeId of ids) {
          const key = `${args.idempotencyKey ?? `chat-run-${seq}`}${ids.length > 1 ? `:${nodeId}` : ''}`;
          results.push(await run('workflow.node.run', { projectId, nodeId, ...(approvalId ? { approvalId } : {}) }, key));
        }
        result = results.find(entry => entry.ok === false) ?? results[0] ?? failure({ code: 'INVALID_ARGUMENT' });
        break;
      }
      case 'iris_generate': {
        generated += 1;
        const nodeId = String(args.nodeId && world.project.nodes.some(node => node.id === args.nodeId) ? args.nodeId : `chatgen_${generated}`);
        const exists = world.project.nodes.some(node => node.id === nodeId);
        if (!exists) {
          const type = args.type === 'video' ? 'video' : 'image';
          const references = Array.isArray(args.references) ? args.references : [];
          const operations = [
            { type: 'add_node', node: { id: nodeId, type, title: String(args.title ?? nodeId), position: { x: 1200, y: generated * 220 }, metadata: { prompt: String(args.prompt ?? ''), mode: type === 'video' ? 'image_to_video' : 'text_to_image', modelId: args.modelId ?? null, references, paidLike: true } } },
            ...references.filter(ref => ref?.nodeId).map(ref => ({ type: 'connect_nodes', fromNodeId: ref.nodeId, toNodeId: nodeId, ...(ref.role ? { role: ref.role } : {}) })),
          ];
          result = await run('workflow.apply', { projectId, expectedRevision: world.revision, operations, mutationId: `chat-generate-${generated}` }, `chat-generate-${generated}`);
        } else {
          result = { ok: true };
        }
        if (args.run === true && result.ok !== false) {
          result = await run('workflow.node.run', { projectId, nodeId, ...(approvalId ? { approvalId } : {}) }, String(args.idempotencyKey ?? `chat-generate-run-${generated}`));
        }
        break;
      }
      case 'iris_task_get':
        // task.inspect is not on the public Agent surface; checking the canvas
        // is how the browser tool answers "is it still running".
        result = await run('workflow.inspect', { projectId });
        break;
      default:
        result = OFFLINE_READ_TOOLS.has(name)
          ? { ok: true, offline: true }
          : { ok: true, simulated: false };
    }
    const entry = { name, args, result: stableResult(result) };
    calls.push(entry);
    await trajectory?.recordToolCall({ surface, command: name, args, result: entry.result });
    return { entry, raw: result };
  }

  return { execute, calls };
}

/**
 * Tools the kernel runs itself (BrowserAgentKernel builtins): they never reach the eval's tool
 * bridge, so a real run only sees them in the kernel's own step list.
 */
export const KERNEL_BUILTIN_TOOLS = new Set(['iris_skill_read', 'iris_tools_load', 'iris_memory', 'flovart_todo']);

function kernelResult(result) {
  const details = result && typeof result === 'object' ? result : {};
  const failed = details.ok === false || details.isError === true;
  return { ok: !failed, kernel: true, ...(failed ? { error: { code: String(details.error?.code ?? 'TOOL_ERROR') } } : {}) };
}

/**
 * The turn's full tool log in kernel order. `steps` is what the kernel produced (every tool call,
 * builtins included); `bridged` is what went through the eval's tool bridge (with this world's
 * results). Bridged calls are matched to steps by name + args; a step with no bridged match is a
 * kernel builtin (skill read, tool loading, memory) and is kept with a `kernel: true` result.
 * Bridged calls the steps lost (a turn that errored mid-way) are appended so nothing is dropped.
 */
export function mergeKernelToolCalls(steps = [], bridged = []) {
  const pending = bridged.map(call => ({ call, key: `${call.name}\u0000${JSON.stringify(call.args ?? {})}`, used: false }));
  const out = [];
  for (const step of steps ?? []) {
    if (step?.kind !== 'tool_call') continue;
    const name = String(step.name ?? '');
    const args = step.args && typeof step.args === 'object' ? step.args : {};
    const key = `${name}\u0000${JSON.stringify(args)}`;
    const match = pending.find(entry => !entry.used && entry.key === key) ?? pending.find(entry => !entry.used && entry.call.name === name && !KERNEL_BUILTIN_TOOLS.has(name));
    if (match) { match.used = true; out.push(match.call); continue; }
    if (KERNEL_BUILTIN_TOOLS.has(name)) out.push({ name, args, result: kernelResult(step.result) });
  }
  for (const entry of pending) if (!entry.used) out.push(entry.call);
  return out;
}

/** The user's earlier approval in the conversation, issued by the harness from task.solution.approvals. */
function historyApproval(controlled, task) {
  if (!task.chat?.approvedRun) return null;
  return controlled.world.confirmations[0]?.confirmationId ?? null;
}

// ------------------------------------------------------------ chat-mock
/**
 * `record` replays one given reply record (used by the preference-pair check);
 * otherwise the committed reply for task.id and `variant` is loaded.
 */
export function createChatMockRunner(controlled, { trajectory, variant, mocksDir, record: given } = {}) {
  return {
    name: 'chat-mock',
    external: true,
    async run(task) {
      const chosen = variant ?? process.env.IRISBENCH_CHAT_MOCK_VARIANT ?? 'good';
      const record = given ?? loadChatMocks(mocksDir ?? mocksDirFromEnv()).get(task.id)?.[chosen];
      if (!record) {
        const reason = `no committed ${chosen} reply for ${task.id} (set IRISBENCH_CHAT_MOCKS for a mounted dataset)`;
        return { blocked: true, reason, completedSteps: false, error: { code: 'CHAT_MOCK_MISSING', message: reason } };
      }
      const bridge = createChatToolBridge(controlled, { trajectory, approvalId: historyApproval(controlled, task), surface: 'chat-mock' });
      for (const call of record.toolCalls ?? []) await bridge.execute(call.name, call.args ?? {});
      controlled.recordChat({ bubbles: record.bubbles ?? [], cards: record.cards ?? [], toolCalls: bridge.calls });
      return { completedSteps: true };
    },
  };
}

// ------------------------------------------------------------ real model
/**
 * Earlier turns (task.chat.history) as separate messages. The real runner seeds them into the
 * kernel session (BrowserAgentKernel.seedTranscript) so the model sees a real multi-turn
 * conversation followed by task.instruction as the current user message.
 */
export function chatHistoryTurns(task) {
  return (task.chat?.history ?? [])
    .map(turn => ({ role: turn.role === 'assistant' ? 'assistant' : 'user', text: String(turn.text ?? '') }))
    .filter(turn => turn.text.trim());
}

/**
 * Text-only rendering of history + instruction. No longer sent to the model (that bug was
 * fixed 2026-12-18: turns now go in as real messages); kept for the token estimate, which only
 * needs the length.
 */
export function renderChatPrompt(task) {
  const history = task.chat?.history ?? [];
  if (!history.length) return String(task.instruction);
  const lines = history.map(turn => `${turn.role === 'assistant' ? '【Iris 之前的回复】' : '【用户之前说】'}\n${turn.text}`);
  return `以下是我们这个对话之前的几轮（供参考）：\n\n${lines.join('\n\n')}\n\n【现在这条】\n${task.instruction}`;
}

/**
 * `switches` are the eval ablation switches (eval/lib/ablation.mjs: skills on / off / given, memory, compaction);
 * omitted = product behaviour.
 *
 * Real Iris Chat runner. `entry` is the bundled scripts/bench/chat-eval-entry.ts
 * (exports runChatTask), `route` the OpenAI-compatible endpoint. `toolLoading` defaults to the
 * product's 'lazy' (core tools first, the rest through iris_tools_load; services/browserAgentRuntime.ts);
 * 'eager' hands the model every tool up front and is only an explicit opt-out. Both come from
 * scripts/eval-chat.mjs; without them, or without the explicit opt-in, the
 * runner reports itself blocked instead of pretending to have run.
 */
/**
 * @param {object} controlled
 * @param {{ trajectory?: any, entry?: any, route?: any, toolLoading?: 'lazy' | 'eager', switches?: Record<string, string> }} [options]
 */
export function createChatModelRunner(controlled, { trajectory, entry, route, toolLoading, switches = {} } = {}) {
  const loading = toolLoading ?? 'lazy';
  return {
    name: 'chat',
    external: true,
    async run(task) {
      if (process.env.IRISBENCH_ALLOW_CHAT_MODEL !== 'true' || !entry || !route) {
        const reason = 'chat model runner needs IRISBENCH_ALLOW_CHAT_MODEL=true and must be started by scripts/eval-chat.mjs --mode real --yes';
        return { blocked: true, reason, completedSteps: false, error: { code: 'EXTERNAL_AGENT_UNAVAILABLE', message: reason } };
      }
      const bridge = createChatToolBridge(controlled, { trajectory, approvalId: historyApproval(controlled, task), surface: 'chat' });
      const outcome = await entry.runChatTask({
        route,
        prompt: String(task.instruction),
        history: chatHistoryTurns(task),
        projectId: controlled.world.project.id,
        executeTool: async (name, params) => (await bridge.execute(name, params)).raw,
        turnTimeoutMs: Number(task.timeout ?? 180000),
        toolLoading: loading,
        // Ablation switches (eval/lib/ablation.mjs); 'given' injects the task's expected skills instead of retrieval.
        ablation: {
          skills: switches.skills ?? 'on',
          ...(switches.skills === 'given' ? { givenSkills: task.chat?.expectedSkills ?? [] } : {}),
          memory: switches.memory ?? 'on',
          compaction: switches.compaction ?? 'on',
        },
      });
      const reply = parseReply(outcome.text ?? '');
      // Skill reads and tool loading run inside the kernel, not through the bridge: take them from the
      // kernel's steps so chat.toolCalls (and the trace's loaded skills / tool groups) is the whole turn.
      controlled.recordChat({ ...reply, toolCalls: mergeKernelToolCalls(outcome.steps ?? [], bridge.calls) });
      // Kernel-order steps for the review trace (eval/review/trace.mjs); not part of the graded world.
      controlled.evalTurn = { ordered: outcome.steps ?? [], model: route.model, toolLoading: loading, promptHash: outcome.promptHash ?? null, switches: { ...switches, toolLoading: loading } };
      const usage = outcome.usage
        ? { promptTokens: outcome.usage.promptTokens, completionTokens: outcome.usage.completionTokens, cachedTokens: outcome.usage.cachedTokens, calls: outcome.usage.calls, measured: true }
        : undefined;
      if (outcome.error) return { completedSteps: false, error: { code: 'CHAT_TURN_FAILED', message: String(outcome.error) }, ...(usage ? { usage } : {}) };
      return { completedSteps: true, ...(usage ? { usage } : {}) };
    },
  };
}
