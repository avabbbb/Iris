// Prefix-cache replay entry (scripts/eval-prefix-cache.mjs bundles it, 2026-12-21). Runs the real kernel with the
// real tool schemas and the real skill catalog for several turns against a local fake model server, changing one
// piece of SESSION STATE between turns (memory, skill catalog, bound skill, turn context, tool expansion). The
// runner then compares the system + tools prefix of every request byte by byte. Tools never run for real; no model
// is called; nothing touches a canvas. Product prompt behaviour is not changed here — this only observes it.
import { BrowserAgentKernel, createBrowserAgentTools } from '../../services/browserAgentKernel';
import type { BrowserAgentTextRoute } from '../../services/browserAgentKernel';
import { createInMemoryMemoryBackend } from '../../services/agentProjectMemory';
import { MergedSkillCatalog } from '../../services/agentSkillCatalog';
import type { AgentSkillCatalog, AgentSkillEntry } from '../../services/agentSkills';
import { USER_SKILL_TRUST_TIER } from '../../services/userSkillContext';

export type PrefixScenarioId = 'no-change' | 'memory-written' | 'turn-context-changed' | 'skill-installed' | 'user-skill-bound' | 'tools-expanded';

/** A catalog whose list can grow mid-session (a user installs a local skill between two turns). */
class GrowingCatalog implements AgentSkillCatalog {
  extra: AgentSkillEntry[] = [];
  constructor(private readonly base: AgentSkillCatalog) {}
  list(): AgentSkillEntry[] { return [...this.base.list(), ...this.extra]; }
  read(id: string, file: string) { return this.base.read(id, file); }
  files(id: string) { return this.base.files?.(id) ?? []; }
}

/**
 * Runs one scenario: turn 1, the state change, turn 2. `onTurn(n)` lets the runner mark which requests belong to
 * which turn. Returns a short description of what changed.
 */
export async function runScenario(
  route: BrowserAgentTextRoute,
  scenario: PrefixScenarioId,
  onTurn: (turn: number) => void,
): Promise<string> {
  // One project per scenario: sessions and a bound skill persist per project, so scenarios must not share one.
  const projectId = `prefix-cache-${scenario}`;
  const realTools = createBrowserAgentTools({
    projectId, confirm: async () => true, activeChangeSetId: '', getApproval: () => ({ mode: 'yolo' }),
    ask: async () => ({}) as never, getNodes: () => [], webSearch: {} as never,
  });
  const tools = realTools.map(tool => ({ ...tool, execute: async () => ({ content: [{ type: 'text' as const, text: '{"ok":true}' }], details: { ok: true } }) }));
  const memory = createInMemoryMemoryBackend();
  await memory.add(projectId, { text: '画幅统一 9:16，主角是奶蛙' });
  const catalog = new GrowingCatalog(new MergedSkillCatalog());
  const kernel = new BrowserAgentKernel({
    projectId, route, tools: tools as never, confirm: async () => true, getThinkingLevel: () => 'off',
    memory, skillCatalog: catalog, toolLoading: 'lazy',
  } as never);
  await kernel.openSession();
  let change = 'nothing changed between the turns';
  try {
    onTurn(1);
    await kernel.send('先看看画布上有什么，然后告诉我下一步。');
    let skillAttachment: Parameters<BrowserAgentKernel['send']>[2];
    let turnContext: Parameters<BrowserAgentKernel['send']>[3];
    if (scenario === 'memory-written') {
      await memory.add(projectId, { text: '品牌色 #FF6A00，所有海报 4:5' });
      change = 'a project memory was written between the turns';
    } else if (scenario === 'turn-context-changed') {
      turnContext = { projectId, projectRevisionAtSend: 7, origin: 'composer', sources: [{ kind: 'node', id: 'n-42', label: '图 3', mediaType: 'image', contentFingerprint: 'fp-n42', media: { sent: false, imageCount: 0 } }] };
      change = 'the user attached a canvas node to turn 2 (turn context)';
    } else if (scenario === 'skill-installed') {
      catalog.extra.push({ id: 'poster-kit', aliases: [], name: 'poster-kit', description: '海报排版：网格、留白、字号层级', source: 'local' } as AgentSkillEntry);
      change = 'a local skill was installed between the turns (skill catalog grew by one)';
    } else if (scenario === 'user-skill-bound') {
      skillAttachment = { id: 'user-skill-demo', version: '0.0.0', contentHash: 'user-demo', displayName: '我的海报规范', trustTier: USER_SKILL_TRUST_TIER };
      change = 'the user bound one of their own skills for turn 2';
    } else if (scenario === 'tools-expanded') {
      change = 'turn 1 called iris_tools_load (lazy tool loading expands the on-demand tools)';
    }
    onTurn(2);
    await kernel.send('好，按你说的继续。', [], skillAttachment, turnContext);
  } finally {
    await kernel.close();
  }
  return change;
}
