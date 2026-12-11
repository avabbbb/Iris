// 首轮请求体积测量入口（scripts/measure-agent-prompt.mjs 打包）：用真实内核 + 真实工具 schema 发一轮，
// 由本地假服务记录第一次 /chat/completions 的请求体。工具 execute 是假的，不调模型、不碰画布。
import { BrowserAgentKernel, createBrowserAgentTools, BROWSER_DEFAULT_SYSTEM_PROMPT } from '../../services/browserAgentKernel';
import type { BrowserAgentTextRoute } from '../../services/browserAgentKernel';
import { createInMemoryMemoryBackend } from '../../services/agentProjectMemory';

export async function firstTurn(
  route: BrowserAgentTextRoute,
  prompt: string,
  options: { toolLoading?: 'lazy' | 'eager'; projectId?: string; memoryText?: string } = {},
): Promise<void> {
  const projectId = options.projectId ?? 'measure';
  // 与面板运行时同一组依赖（ask / 看图 / 联网搜索都挂上），数字才和 live 一致。
  const realTools = createBrowserAgentTools({
    projectId, confirm: async () => true, activeChangeSetId: '', getApproval: () => ({ mode: 'yolo' }),
    ask: async () => ({}) as never, getNodes: () => [], webSearch: {} as never,
  });
  const tools = realTools.map(tool => ({ ...tool, execute: async () => ({ content: [{ type: 'text' as const, text: '{"ok":true}' }], details: { ok: true } }) }));
  let memory = null as ReturnType<typeof createInMemoryMemoryBackend> | null;
  if (options.memoryText) {
    memory = createInMemoryMemoryBackend();
    await memory.add(projectId, { text: options.memoryText });
  }
  const kernel = new BrowserAgentKernel({
    projectId,
    route,
    tools: tools as never,
    confirm: async () => true,
    systemPrompt: options.toolLoading === 'eager' ? BROWSER_DEFAULT_SYSTEM_PROMPT : undefined,
    getThinkingLevel: () => 'off',
    memory,
    ...(options.toolLoading ? { toolLoading: options.toolLoading } : {}),
  } as never);
  await kernel.openSession();
  try { await kernel.send(prompt); } finally { await kernel.close(); }
}
