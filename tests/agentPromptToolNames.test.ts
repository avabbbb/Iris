// @vitest-environment node

// Invariant: every iris_* tool the built-in Agent's static prompt text tells the
// model to call is actually registered for it. A prompt that names a tool the
// runtime never mounts makes the model call a tool that does not exist.
// Mirrors the tool set browserAgentRuntime.ts builds (no Cut tools since
// 2026-12-06; ask + media view + web search) plus the two kernel builtins.

import { describe, expect, it } from 'vitest';

import { BROWSER_DEFAULT_SYSTEM_PROMPT, createBrowserAgentTools } from '../services/browserAgentKernel';
import { CREATIVE_WORKBENCH_TOOL_DOCS } from '../services/creativeAgentTools';
import { SKILL_READ_TOOL_NAME } from '../services/agentSkills';
import { MEMORY_TOOL_NAME } from '../services/agentProjectMemory';
import { agentToolCommand } from '../tools/iris/agent-tools.js';

function runtimeToolNames(): Set<string> {
  const tools = createBrowserAgentTools({
    projectId: 'p',
    confirm: async () => true,
    activeChangeSetId: '',
    ask: async () => ({}) as never,
    getNodes: () => [],
    webSearch: {} as never,
  });
  return new Set([...tools.map(tool => tool.name), SKILL_READ_TOOL_NAME, MEMORY_TOOL_NAME]);
}

function unregisteredPromptToolNames(text: string, registered: Set<string>): string[] {
  const mentioned = [...new Set(text.match(/\biris_[a-z0-9_]+/g) ?? [])];
  return mentioned.filter(name => {
    // `iris_cut_*` style family wildcard: at least one registered tool must carry the prefix.
    if (name.endsWith('_')) return ![...registered].some(tool => tool.startsWith(name));
    if (registered.has(name)) return false;
    // Documented aliases resolve to a registered canonical tool.
    return agentToolCommand(name) === undefined;
  });
}

describe('built-in Agent prompt only names tools that exist', () => {
  const registered = runtimeToolNames();

  it('BROWSER_DEFAULT_SYSTEM_PROMPT', () => {
    expect(unregisteredPromptToolNames(BROWSER_DEFAULT_SYSTEM_PROMPT, registered)).toEqual([]);
  });

  it('CREATIVE_WORKBENCH_TOOL_DOCS', () => {
    expect(unregisteredPromptToolNames(CREATIVE_WORKBENCH_TOOL_DOCS, registered)).toEqual([]);
  });

  it('the production tool set no longer mounts iris_cut_* and no prompt text names them', () => {
    expect([...registered].filter(name => name.startsWith('iris_cut_'))).toEqual([]);
    expect(BROWSER_DEFAULT_SYSTEM_PROMPT).not.toMatch(/iris_cut_/);
    expect(CREATIVE_WORKBENCH_TOOL_DOCS).not.toMatch(/iris_cut_/);
  });

  it('catches a made-up tool name and an empty family wildcard', () => {
    expect(unregisteredPromptToolNames('先调 iris_does_not_exist，再用 iris_nope_*', registered))
      .toEqual(['iris_does_not_exist', 'iris_nope_']);
  });
});
