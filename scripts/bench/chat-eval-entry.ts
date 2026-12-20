// Chat eval entry: one Iris Chat turn on the real BrowserAgentKernel (pi-agent-core loop +
// createBrowserAgentStream + the real system prompt and tool schemas) against an
// OpenAI-compatible endpoint. Based on scripts/bench/agent-bench-entry.ts; the difference is
// that every tool call is handed to `executeTool`, which the eval runner wires to the
// controlled world (eval/runners/chat.mjs), so the canvas the agent sees and changes is the
// task's fixture. Bundled by scripts/eval-chat.mjs with esbuild; never imported by the app.
import { BrowserAgentKernel, createBrowserAgentTools, BROWSER_DEFAULT_SYSTEM_PROMPT } from '../../services/browserAgentKernel';
import type { BrowserAgentTextRoute } from '../../services/browserAgentKernel';
import type { AgentToolLoadingMode } from '../../services/agentToolLoading';
import { createBundledSkillCatalog } from '../../services/agentSkillCatalog';
import type { AgentSkillCatalog } from '../../services/agentSkills';
import { createHash } from 'node:crypto';

/** The product's default (services/browserAgentRuntime.ts): core tools first, the rest via iris_tools_load. */
export const PRODUCT_TOOL_LOADING: AgentToolLoadingMode = 'lazy';

export interface ChatTaskUsage { promptTokens: number; completionTokens: number; cachedTokens: number; calls: number }
/** One step of the turn in kernel order (assistant text or a tool call with its result), for the review trace. */
export type ChatTaskStep =
  | { kind: 'message'; text: string }
  | { kind: 'tool_call'; name: string; args: unknown; result: unknown };
export interface ChatTaskOutcome { text: string; usage: ChatTaskUsage; steps: ChatTaskStep[]; error?: string; promptHash?: string; ablation?: ChatTaskAblation }

/**
 * Eval ablation switches (eval/lib/ablation.mjs). Defaults are the product's behaviour. Each one maps to a real
 * BrowserAgentKernel option; switches without a real option (structured tool feedback) are refused upstream.
 *   skills: on    = bundled catalog, skill index in the prompt, the model retrieves with iris_skill_read (product)
 *           off   = empty catalog: no skill index, nothing to read
 *           given = the task's expected skills' SKILL.md put in the system prompt, empty catalog (no retrieval)
 *   memory: off   = kernel memory: null (no iris_memory tool, no project memory backend)
 *   compaction: off = kernel compaction.enabled = false
 */
export interface ChatTaskAblation { skills?: 'on' | 'off' | 'given'; givenSkills?: string[]; memory?: 'on' | 'off'; compaction?: 'on' | 'off' }

const EMPTY_SKILL_CATALOG: AgentSkillCatalog = { list: () => [], read: async () => null, files: () => [] };

async function ablatedPrompt(ablation: ChatTaskAblation): Promise<{ systemPrompt: string; skillCatalog?: AgentSkillCatalog }> {
  if (ablation.skills === 'off') return { systemPrompt: BROWSER_DEFAULT_SYSTEM_PROMPT, skillCatalog: EMPTY_SKILL_CATALOG };
  if (ablation.skills === 'given') {
    const bundled = createBundledSkillCatalog();
    const parts: string[] = [];
    for (const id of ablation.givenSkills ?? []) {
      const text = await bundled.read(id, 'SKILL.md');
      if (text) parts.push(`### ${id}\n${text}`);
    }
    const given = parts.length ? `\n\n## 本轮已经为你加载的技能（全文，直接照做，不用再读）\n${parts.join('\n\n')}` : '';
    return { systemPrompt: BROWSER_DEFAULT_SYSTEM_PROMPT + given, skillCatalog: EMPTY_SKILL_CATALOG };
  }
  return { systemPrompt: BROWSER_DEFAULT_SYSTEM_PROMPT };
}

let usage: ChatTaskUsage = { promptTokens: 0, completionTokens: 0, cachedTokens: 0, calls: 0 };
const realFetch = globalThis.fetch;

/** Count usage from the streamed chat/completions responses (DeepSeek / OpenAI usage fields). */
function installUsageProbe() {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const response = await realFetch(input, init);
    if (!url.endsWith('/chat/completions') || !response.body) return response;
    usage.calls += 1;
    const [mine, theirs] = response.body.tee();
    void (async () => {
      const reader = mine.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim();
            if (!data || data === '[DONE]') continue;
            try {
              const json = JSON.parse(data) as { usage?: Record<string, any> };
              const u = json?.usage;
              if (u?.prompt_tokens) {
                usage.promptTokens += Number(u.prompt_tokens);
                usage.completionTokens += Number(u.completion_tokens ?? 0);
                usage.cachedTokens += Number(u.prompt_cache_hit_tokens ?? u.prompt_tokens_details?.cached_tokens ?? 0);
              }
            } catch { /* partial chunk */ }
          }
        }
      } catch { /* aborted */ }
    })();
    return new Response(theirs, { status: response.status, statusText: response.statusText, headers: response.headers });
  }) as typeof fetch;
}

function textOf(message: unknown): string {
  const m = message as { content?: unknown; text?: unknown };
  if (typeof m?.text === 'string') return m.text;
  if (typeof m?.content === 'string') return m.content;
  if (Array.isArray(m?.content)) {
    return (m.content as Array<{ type?: string; text?: string }>).filter(part => part?.type === 'text' && typeof part.text === 'string').map(part => part.text).join('');
  }
  return '';
}

/** Assistant text and tool calls (with the result the tool returned) in the order the kernel produced them. */
function turnSteps(messages: unknown[]): ChatTaskStep[] {
  const steps: ChatTaskStep[] = [];
  const results = new Map<string, unknown>();
  for (const raw of messages) {
    const m = raw as { role?: string; toolCallId?: string; details?: unknown; content?: unknown };
    if (m?.role === 'toolResult' && m.toolCallId) results.set(m.toolCallId, m.details ?? textOf(m));
  }
  for (const raw of messages) {
    const m = raw as { role?: string; content?: unknown };
    if (m?.role !== 'assistant' || !Array.isArray(m.content)) continue;
    for (const block of m.content as Array<{ type?: string; text?: string; id?: string; name?: string; arguments?: unknown }>) {
      if (block?.type === 'text' && block.text) steps.push({ kind: 'message', text: block.text });
      else if (block?.type === 'toolCall') steps.push({ kind: 'tool_call', name: String(block.name ?? ''), args: block.arguments ?? {}, result: results.get(String(block.id)) ?? null });
    }
  }
  return steps;
}

export async function runChatTask(options: {
  route: BrowserAgentTextRoute;
  /** The current user message (task.instruction). */
  prompt: string;
  /** Earlier turns, seeded into the session as real user / assistant messages before `prompt`. */
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  projectId: string;
  executeTool: (name: string, params: Record<string, unknown>) => Promise<unknown>;
  turnTimeoutMs: number;
  /** How tools are offered to the model. Defaults to the product's mode ('lazy'); 'eager' is an explicit opt-out. */
  toolLoading?: AgentToolLoadingMode;
  /** Ablation switches; omitted = product behaviour. */
  ablation?: ChatTaskAblation;
}): Promise<ChatTaskOutcome> {
  const ablation = options.ablation ?? {};
  const { systemPrompt, skillCatalog } = await ablatedPrompt(ablation);
  usage = { promptTokens: 0, completionTokens: 0, cachedTokens: 0, calls: 0 };
  if (globalThis.fetch === realFetch) installUsageProbe();
  // The simulated user does not click confirmation cards: a paid run only goes through when the
  // task's history already carries the user's approval, which the runner passes to the world.
  const realTools = createBrowserAgentTools({ projectId: options.projectId, confirm: async () => false, activeChangeSetId: '', getApproval: () => ({ mode: 'yolo' }) });
  const tools = realTools.map(tool => ({
    ...tool,
    execute: async (_toolCallId: string, params: Record<string, unknown>) => {
      const result = await options.executeTool(tool.name, params ?? {});
      return { content: [{ type: 'text' as const, text: JSON.stringify(result ?? { ok: true }) }], details: result };
    },
  }));
  const kernel = new BrowserAgentKernel({
    projectId: options.projectId,
    route: options.route,
    tools: tools as never,
    confirm: async () => false,
    systemPrompt,
    ...(skillCatalog ? { skillCatalog } : {}),
    ...(ablation.memory === 'off' ? { memory: null } : {}),
    ...(ablation.compaction === 'off' ? { compaction: { enabled: false } } : {}),
    getThinkingLevel: () => 'off',
    // Same as the product: lazy unless the caller opts out. iris_tools_load and iris_skill_read are kernel
    // builtins, so they never reach executeTool; the runner takes them from `steps`.
    toolLoading: options.toolLoading ?? PRODUCT_TOOL_LOADING,
  });
  // Prompt version for the trial record: the system prompt this arm sends, the tool names it registers and the switches.
  // The skill index and the memory tool come from the kernel's options, not the prompt string, so the switches go in too.
  const promptHash = createHash('sha256').update(`${systemPrompt}\u0000${tools.map(tool => tool.name).sort().join(',')}\u0000${options.toolLoading ?? PRODUCT_TOOL_LOADING}\u0000${JSON.stringify({ skills: ablation.skills ?? 'on', memory: ablation.memory ?? 'on', compaction: ablation.compaction ?? 'on' })}`).digest('hex').slice(0, 16);
  await kernel.openSession();
  try {
    if (options.history?.length) await kernel.seedTranscript(options.history);
    // The trace needs every tool call with its args, builtins included (iris_skill_read, iris_tools_load).
    // snapshot() is the panel's view (tool calls without args, tool-only assistant messages dropped), so
    // collect the raw agent messages of this turn from the kernel's message_end events instead.
    const turnMessages: unknown[] = [];
    const unsubscribe = kernel.subscribe(event => {
      if (event.type === 'message_end' && event.message) turnMessages.push(event.message);
    });
    const send = kernel.send(options.prompt);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('TURN_TIMEOUT')), options.turnTimeoutMs); });
    try {
      await Promise.race([send, timeout]);
    } catch (error) {
      kernel.cancel();
      await send.catch(() => undefined);
      throw error;
    } finally {
      clearTimeout(timer);
      unsubscribe();
    }
    const snapshot = await kernel.snapshot();
    // The reply the user reads: every assistant message after the last user message.
    const messages = snapshot.messages as Array<{ role?: string; error?: string }>;
    const lastUser = messages.map(message => message.role).lastIndexOf('user');
    const replies = messages.slice(lastUser + 1).filter(message => message.role === 'assistant');
    const text = replies.map(textOf).filter(Boolean).join('\n\n');
    const failed = messages[messages.length - 1]?.error;
    return { text, usage: { ...usage }, steps: turnSteps(turnMessages), promptHash, ablation, ...(failed ? { error: failed } : {}) };
  } catch (error) {
    return { text: '', usage: { ...usage }, steps: [], promptHash, ablation, error: error instanceof Error ? error.message : String(error) };
  } finally {
    await kernel.close();
  }
}

export { BROWSER_DEFAULT_SYSTEM_PROMPT };
