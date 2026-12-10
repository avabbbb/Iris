// 渐进式工具加载（2026-12-09）：首轮核心工具集 + 按族展开；画布摘要带文件名 / bbox；批量排版；
// 核心工具里能直接建 SVG/HTML 节点、能把底图 + 风格参考接成图生图节点。全部不调模型。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import { createWorkflowNode } from '../components/workflow/constants';
import type { WorkflowNode } from '../components/workflow/types';
import {
  BROWSER_CORE_SYSTEM_PROMPT,
  BROWSER_DEFAULT_SYSTEM_PROMPT,
  compactCanvasSummary,
  createBrowserAgentTools,
  createToolsLoadTool,
  resolveKernelSystemPrompt,
} from '../services/browserAgentKernel';
import {
  CORE_TOOL_NAMES,
  formatToolFamilyIndex,
  loadedFamiliesFromMessages,
  TOOL_FAMILIES,
  toolFamilyOf,
  visibleTools,
} from '../services/agentToolLoading';
import { SKILL_READ_TOOL_NAME } from '../services/agentSkills';
import { MEMORY_TOOL_NAME } from '../services/agentProjectMemory';
import { agentToolCommand } from '../tools/iris/agent-tools.js';
import { CODE_PROJECT_NODE_TYPE } from '../services/codeProject';
import { workflowLayoutGapX } from '../services/workflowHandleZone';

const runtimeTools = () => createBrowserAgentTools({
  projectId: 'p', confirm: async () => true, activeChangeSetId: '', getApproval: () => ({ mode: 'yolo' }),
  ask: async () => ({}) as never, getNodes: () => [], webSearch: {} as never,
});
const call = (name: string, args: Record<string, unknown> = {}) => ({ role: 'assistant', content: [{ type: 'toolCall', id: 'c-' + name, name, arguments: args }] });
/** 与 scripts/measure-agent-prompt.mjs 同一口径：CJK 1 token/字，其余 4 字符/token。 */
const approxTokens = (text: string) => {
  let cjk = 0;
  for (const ch of text) if (/[\u3000-\u9fff\uff00-\uffef]/u.test(ch)) cjk += 1;
  return Math.round(cjk + (text.length - cjk) / 4);
};
const serialize = (tools: ReadonlyArray<{ name: string; description: string; parameters: unknown }>) =>
  JSON.stringify(tools.map(tool => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.parameters } })));

describe('tool families', () => {
  it('every registered runtime tool is core or in a named family (nothing silently falls into misc)', () => {
    const names = [...runtimeTools().map(tool => tool.name), SKILL_READ_TOOL_NAME, MEMORY_TOOL_NAME];
    const misc = names.filter(name => toolFamilyOf(name) === 'misc' && name !== 'flovart_todo');
    expect(misc).toEqual([]);
    // 核心工具都真的注册了（iris_tools_load 是内核 lazy 模式自带的）
    expect(CORE_TOOL_NAMES.filter(name => name !== 'iris_tools_load' && name !== SKILL_READ_TOOL_NAME && !names.includes(name))).toEqual([]);
  });

  it('first turn exposes only core tools; families open by iris_tools_load or by a direct call', () => {
    const tools = runtimeTools();
    const first = visibleTools(tools, []).map(tool => tool.name);
    expect(first.every(name => CORE_TOOL_NAMES.includes(name))).toBe(true);
    expect(first).toEqual(expect.arrayContaining(['iris_canvas_summary', 'iris_canvas_layout', 'iris_workflow_apply', 'iris_generate', 'iris_code_project', 'iris_delegate_subagent', 'iris_ask']));
    expect(first).not.toContain('iris_workflow_inspect');

    const afterLoad = visibleTools(tools, [call('iris_tools_load', { families: ['canvas'] })]).map(tool => tool.name);
    expect(afterLoad).toEqual(expect.arrayContaining(['iris_workflow_inspect', 'iris_workflow_media_view']));
    expect(afterLoad).not.toContain('iris_image_tool');

    const afterDirect = visibleTools(tools, [call('iris_image_tool', { nodeId: 'n', tool: 'upscale' })]).map(tool => tool.name);
    expect(afterDirect).toEqual(expect.arrayContaining(['iris_image_tool', 'iris_video_tool']));
    // 顺序保持注册顺序（展开只追加，不打乱前缀）
    const order = tools.map(tool => tool.name);
    expect(afterLoad).toEqual(order.filter(name => afterLoad.includes(name)));
    expect(loadedFamiliesFromMessages([call('iris_tools_load', { families: 'all' })])).toEqual(new Set(['canvas', 'generate', 'media', 'research', 'misc', 'all']));
  });

  it('iris_tools_load reports the tools it opened and flags unknown families', async () => {
    const tool = createToolsLoadTool(() => runtimeTools().map(item => item.name));
    const ok = await tool.execute('t1', { families: ['generate'] } as never, undefined as never);
    const body = JSON.parse((ok.content[0] as { text: string }).text);
    expect(body.loaded[0]).toMatchObject({ family: 'generate', tools: expect.arrayContaining(['iris_models_list', 'iris_cost_estimate']) });
    const bad = await tool.execute('t2', { families: ['nope'] } as never, undefined as never);
    expect((bad.details as { unknown: string[]; isError: boolean })).toMatchObject({ unknown: ['nope'], isError: true });
  });

  it('lazy swaps the full prompt prefix for the core prompt but keeps appended context and custom prompts', () => {
    expect(resolveKernelSystemPrompt(BROWSER_DEFAULT_SYSTEM_PROMPT + '\n\n回执', 'lazy')).toBe(BROWSER_CORE_SYSTEM_PROMPT + '\n\n回执');
    expect(resolveKernelSystemPrompt(undefined, 'lazy')).toBe(BROWSER_CORE_SYSTEM_PROMPT);
    expect(resolveKernelSystemPrompt('自定义', 'lazy')).toBe('自定义');
    expect(resolveKernelSystemPrompt(undefined, 'eager')).toBe(BROWSER_DEFAULT_SYSTEM_PROMPT);
  });

  it('core prompt and family index only name tools that exist', () => {
    const registered = new Set([...runtimeTools().map(tool => tool.name), SKILL_READ_TOOL_NAME, MEMORY_TOOL_NAME, 'iris_tools_load']);
    const text = BROWSER_CORE_SYSTEM_PROMPT + '\n' + formatToolFamilyIndex([...registered]);
    const unknown = [...new Set(text.match(/\biris_[a-z0-9_]+/g) ?? [])].filter(name => !registered.has(name) && agentToolCommand(name) === undefined);
    expect(unknown).toEqual([]);
    for (const family of TOOL_FAMILIES) expect(text).toContain(`- ${family.id}：`);
  });

  it('first-turn prompt + tools ≤ 10k tokens (was ~28k eager); skill index allowance 600', () => {
    const tools = runtimeTools();
    const lazyText = BROWSER_CORE_SYSTEM_PROMPT + formatToolFamilyIndex(tools.map(tool => tool.name)) + serialize(visibleTools(tools, []));
    const eagerText = BROWSER_DEFAULT_SYSTEM_PROMPT + serialize(tools);
    const lazy = approxTokens(lazyText);
    const eager = approxTokens(eagerText);
    expect(lazy + 600).toBeLessThanOrEqual(10_000);
    expect(lazy / eager).toBeLessThan(0.4);
  });
});

function seedStacked(count = 12) {
  const project = createWorkflowProject('奶蛙 Logo');
  project.nodes = Array.from({ length: count }, (_, i) => ({
    ...createWorkflowNode(`base_${String(i + 1).padStart(2, '0')}`, 'image', { x: 0, y: 0 }, {
      name: `naiwa-base-${String(i + 1).padStart(2, '0')}.webp`, naturalWidth: 1080, naturalHeight: 1080, mimeType: 'image/webp', storageKey: 'k' + i, status: 'success',
    }),
    width: 256, height: 256, title: `底图 ${i + 1}`,
  })) as WorkflowNode[];
  useWorkflowStore.setState({ projects: [project], activeProjectId: project.id });
  return project.id;
}
const latest = (id: string) => useWorkflowStore.getState().projects.find(project => project.id === id)!;

describe('canvas summary + batch layout (core tools)', () => {
  beforeEach(() => { useWorkflowStore.setState({ projects: [], activeProjectId: null }); });

  it('summary lists every node by file name, pixel size and bbox, and flags the stack — no per-node reads needed', async () => {
    const id = seedStacked();
    const tools = createBrowserAgentTools({ projectId: id, confirm: async () => true, activeChangeSetId: 't', getApproval: () => ({ mode: 'always-ask' }) });
    const summary = tools.find(tool => tool.name === 'iris_canvas_summary')!;
    const result = await summary.execute('s1', {} as never, undefined as never);
    const view = JSON.parse((result.content[0] as { text: string }).text);
    expect(view.nodeCount).toBe(12);
    expect(view.nodes).toHaveLength(12);
    expect(view.nodes[0]).toMatchObject({ id: 'base_01', type: 'image', title: '底图 1', file: 'naiwa-base-01.webp', px: [1080, 1080], bbox: [0, 0, 256, 256] });
    expect(view.nodes[11].file).toBe('naiwa-base-12.webp');
    expect(view.stacks).toEqual([{ at: [0, 0], nodeIds: Array.from({ length: 12 }, (_, i) => `base_${String(i + 1).padStart(2, '0')}`) }]);
    // 读画布是只读：always-ask 下也不弹确认
    expect(result.details).toMatchObject({ ok: true, nodeCount: 12 });
  });

  it('compact view drops viewport/position duplicates and keeps connections as [from,to,role]', () => {
    const view = compactCanvasSummary({ projectId: 'p', draftVersion: 3, nodes: [{ id: 'a', type: 'image', title: 'A', position: { x: 1, y: 2 }, width: 3, height: 4, visible: true, locked: false, bbox: [1, 2, 3, 4] }],
      connections: [{ id: 'c', fromNodeId: 'a', toNodeId: 'b', role: 'style' }], availableModels: { image: [{ id: 'flovart:seedream-5-flash', configured: true }, { id: 'flovart:gpt-image-2', configured: false }], video: [] } });
    expect(view.nodes[0]).toEqual({ id: 'a', type: 'image', title: 'A', bbox: [1, 2, 3, 4] });
    expect(view.connections).toEqual([['a', 'b', 'style']]);
    expect(view.models).toEqual({ image: ['flovart:seedream-5-flash'], video: [] });
  });

  it('layout arranges a stacked import into a 4×3 grid in one write, in the given order', async () => {
    const id = seedStacked();
    const confirm = vi.fn(async () => true);
    const tools = createBrowserAgentTools({ projectId: id, confirm, activeChangeSetId: 't', getApproval: () => ({ mode: 'write' }) });
    const layout = tools.find(tool => tool.name === 'iris_canvas_layout')!;
    const ids = latest(id).nodes.map(node => node.id);
    const before = latest(id).draftVersion || 1;
    await layout.execute('l1', { nodeIds: ids, columns: 4, gap: 24, origin: { x: 100, y: 200 } } as never, undefined as never);
    const after = latest(id);
    const pos = Object.fromEntries(after.nodes.map(node => [node.id, node.position]));
    expect(pos.base_01).toEqual({ x: 100, y: 200 });
    // 横向间距不小于连接吸附区间距（鼠标 2 × 40 + 24 = 104），纵向用给定的 24。
    const stepX = 256 + Math.max(24, workflowLayoutGapX('fine'));
    expect(stepX).toBe(360);
    expect(pos.base_04).toEqual({ x: 100 + 3 * stepX, y: 200 });
    expect(pos.base_05).toEqual({ x: 100, y: 200 + 280 });
    expect(pos.base_12).toEqual({ x: 100 + 3 * stepX, y: 200 + 2 * 280 });
    expect(new Set(after.nodes.map(node => `${node.position.x},${node.position.y}`)).size).toBe(12);
    expect(after.draftVersion).toBe(before + 1);
    // 第二次同样的排版：已经是这个排列，不再写
    const again = await layout.execute('l2', { nodeIds: ids, columns: 4, gap: 24, origin: { x: 100, y: 200 } } as never, undefined as never);
    expect(JSON.parse((again.content[0] as { text: string }).text)).toMatchObject({ noop: true });
  });

  it('layout refuses unknown ids instead of guessing', async () => {
    const id = seedStacked(3);
    const tools = createBrowserAgentTools({ projectId: id, confirm: async () => true, activeChangeSetId: 't', getApproval: () => ({ mode: 'yolo' }) });
    const layout = tools.find(tool => tool.name === 'iris_canvas_layout')!;
    await expect(layout.execute('l3', { nodeIds: ['base_01', 'ghost'] } as never, undefined as never)).rejects.toThrow('ghost');
  });

  it('core iris_code_project creates an HTML node straight from SVG text (no paid call, no extra family)', async () => {
    const id = seedStacked(1);
    const tools = createBrowserAgentTools({ projectId: id, confirm: async () => true, activeChangeSetId: 't', getApproval: () => ({ mode: 'yolo' }) });
    expect(visibleTools(tools, []).some(tool => tool.name === 'iris_code_project')).toBe(true);
    const svg = '<!doctype html><html><body style="margin:0;background:#fff"><svg viewBox="0 0 200 200"><circle cx="100" cy="100" r="90" fill="#000"/>'
      + '<circle cx="40" cy="80" r="26" fill="#fff"/><circle cx="40" cy="80" r="12" fill="#000"/><circle cx="160" cy="80" r="26" fill="#fff"/><circle cx="160" cy="80" r="12" fill="#000"/>'
      + '<rect x="70" y="130" width="60" height="12" rx="6" fill="#fff"/></svg></body></html>';
    const tool = tools.find(item => item.name === 'iris_code_project')!;
    const result = await tool.execute('cp', { action: 'create', title: '奶蛙 Logo · SVG', html: svg } as never, undefined as never);
    const nodeId = (result.details as { nodeId: string }).nodeId;
    const node = latest(id).nodes.find(item => item.id === nodeId)!;
    expect(node.type).toBe(CODE_PROJECT_NODE_TYPE);
    expect(node.metadata.codeProject?.revisions[0].html).toContain('<svg viewBox="0 0 200 200">');
  });
});

describe('kernel lazy mode on the wire', () => {
  const sse = (chunks: unknown[]) => new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });

  it('sends core tools + core prompt first, then the loaded family after iris_tools_load', async () => {
    const localforage = (await import('localforage')).default;
    const { BrowserAgentKernel } = await import('../services/browserAgentKernel');
    await localforage.removeItem('iris.agent.sessions.project-lazy');
    const bodies: Array<{ tools?: Array<{ function: { name: string } }>; messages: Array<{ role: string; content: unknown }> }> = [];
    const replies = [
      [{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'iris_tools_load', arguments: '{"families":["canvas"]}' } }] } }] }, { choices: [{ delta: {}, finish_reason: 'tool_calls' }] }],
      [{ choices: [{ delta: { content: '好了' } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }],
    ];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return sse(replies.shift() ?? replies[0]);
    }));
    const route = { provider: 'openai-compatible', baseUrl: 'https://llm.example.test/v1', model: 'mock-model', apiKey: 'k' };
    const tools = runtimeTools().map(tool => ({ ...tool, execute: async () => ({ content: [{ type: 'text' as const, text: '{}' }], details: {} }) }));
    const kernel = new BrowserAgentKernel({ projectId: 'project-lazy', route, tools: tools as never, confirm: async () => true, memory: null, getThinkingLevel: () => 'off', systemPrompt: BROWSER_DEFAULT_SYSTEM_PROMPT, toolLoading: 'lazy' });
    await kernel.openSession();
    await kernel.send('排一下画布');
    expect(bodies).toHaveLength(2);
    const names = (i: number) => (bodies[i].tools ?? []).map(tool => tool.function.name);
    expect(names(0).every(name => CORE_TOOL_NAMES.includes(name))).toBe(true);
    expect(names(0)).toContain('iris_tools_load');
    expect(names(1)).toEqual(expect.arrayContaining(['iris_workflow_inspect', 'iris_workflow_media_view']));
    const system = bodies[0].messages.filter(message => message.role === 'system').map(message => String(message.content)).join('\n');
    expect(system).toContain('iris_canvas_summary');
    expect(system).not.toContain('iris_localized_repair_qa：局部修复');
    await kernel.close();
    vi.unstubAllGlobals();
    await localforage.removeItem('iris.agent.sessions.project-lazy');
  });
});
