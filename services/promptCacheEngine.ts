/**
 * Multi-Layer Prefix-Stable Prompt Cache Engine for Iris Agents.
 *
 * Why real-world LLM Prompt Caches (Anthropic ephemeral breakpoints, OpenAI / DeepSeek
 * automatic prefix caching) fail in naive Agent harnesses:
 *   1. Volatile per-turn values (`currentTask`, timestamps, read-skill ledgers, memory nudges,
 *      live host state) are spliced INSIDE the system prompt -> 0% prefix cache hit rate!
 *   2. Tool definitions are re-mapped/re-ordered every turn -> busts tool-prefix cache!
 *   3. N concurrent agents (e.g., 100 agents on one canvas) re-scan IndexedDB & re-compile
 *      identical static prompts N times -> O(N * T) redundant CPU + serialization latency.
 *
 * This engine enforces a strict 4-tier monotonic cache hierarchy:
 *   L0 (Global Immutable)  : Core system instructions + static tool docs + sorted skill catalog
 *                            -> byte-identical across ALL turns and ALL 100 agents.
 *   L1 (Project Stable)    : Project Brief + User Norms + Confirmed Project/Personal Memories
 *                            + Bound User Skill (ZERO currentTask / timestamps / nudges).
 *                            -> memoized by `(projectId, versionKey)`, shared across all 100 agents.
 *                            (2026-12-10: the browser kernel no longer passes memories here; they ride in the
 *                            L3 tail via `projectMemory`, so system + tools are byte-identical across projects.)
 *   L2 (Canonical Tools)   : Alphabetically sorted, deep-canonicalized, frozen tool schema array
 *                            -> memoized once per tool-set fingerprint, O(1) reference reuse.
 *   L3 (Volatile Turn Tail): Per-turn deltas (`currentTask` conflict alerts, read-skill ledger,
 *                            live host state, canvas brush/hitNodeIds, memory nudge) -> emitted
 *                            STRICTLY AFTER the cached prefix (never mutates L0/L1/L2!).
 */

export interface PromptCacheL0Input {
  baseSystemPrompt: string;
  staticToolDocs?: string;
  staticSkillCatalog?: string;
}

export interface PromptCacheL1Input {
  projectId: string;
  /** Monotonic version key (e.g. memory revision + brief hash + user-skill hash). */
  versionKey: string;
  projectBrief?: string;
  stableMemoriesSummary?: string;
  boundUserSkill?: string;
}

export interface PromptCacheTurnDelta {
  /** 项目 / 个人记忆块（只在上下文里没有这一版时给；见 agentProjectMemory.memoryTurnBlock）。 */
  projectMemory?: string;
  hostContext?: string;
  readSkillIds?: readonly string[];
  forcedSkillId?: string | null;
  memoryConflictNote?: string;
  memoryNudge?: string;
  canvasRegionContext?: string;
  /**
   * 2026-12-21：会话开始后才装上 / 卸掉的技能。技能目录在会话开始时冻结进 L0（见 kernel.composeSystemPrompt），
   * 中途变化只走这里，免得改一行目录就让后面整段 system + tools 重新计费（DeepSeek 把工具拼在系统提示词后面）。
   */
  skillCatalogDelta?: string;
  /** 2026-12-21：绑定的用户技能原文（只在上下文里还没有这一版时给），从 L1 挪到本轮尾部。 */
  boundUserSkill?: string;
}

export interface PromptCacheCompiledPrefix {
  /** Strictly stable L0 text (shared across all projects & all 100 agents). */
  l0Text: string;
  /** Strictly stable L1 text (shared across all turns & all 100 agents on the same project). */
  l1Text: string;
  /** Full byte-identical stable system prompt (`L0 + L1`). */
  stableSystemPrompt: string;
  /** Volatile per-turn suffix (MUST be injected at the turn tail, NEVER into L0/L1). */
  turnDeltaText: string;
  /** Fast 64-bit hex fingerprint of L0. */
  l0Hash: string;
  /** Fast 64-bit hex fingerprint of L0 + L1. */
  prefixHash: string;
  /** Provider-ready stable cache key (`iris:<projectId>:<l0Hash>:<prefixHash>`). */
  promptCacheKey: string;
  /** Estimated tokens covered by the immutable cacheable prefix. */
  cachedPrefixTokensEst: number;
  /** Estimated tokens in volatile tail. */
  volatileTailTokensEst: number;
  /** Whether L0 and L1 were served directly from O(1) memory cache. */
  localCacheHit: { l0: boolean; l1: boolean };
}

export interface CanonicalToolInput {
  name: string;
  description: string;
  parameters: unknown;
}

export interface OpenAiToolSchema {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: unknown;
  };
  cache_control?: { type: 'ephemeral' };
}

export interface PromptCacheMetrics {
  l0Hits: number;
  l0Misses: number;
  l1Hits: number;
  l1Misses: number;
  toolSchemaHits: number;
  toolSchemaMisses: number;
  prefixReuses: number;
  prefixInvalidations: number;
  localHitRatio: number;
  prefixStabilityRatio: number;
}

/** Fast, deterministic dual-lane 64-bit FNV-1a hash (zero crypto/async overhead, collision-resistant for cache keys). */
export function fastHash64(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (c + i) & 0xffff;
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/** Recursively sort object keys so JSON tool schemas are 100% byte-identical regardless of property insertion order. */
export function canonicalizeJsonValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonicalizeJsonValue);
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const sorted: Record<string, unknown> = {};
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (record[k] !== undefined) sorted[k] = canonicalizeJsonValue(record[k]);
  }
  return sorted;
}

function estimateTokensFast(text: string): number {
  if (!text) return 0;
  // Fast heuristic: CJK chars ~0.7 tokens, ASCII ~0.25 tokens (matches agentCompaction scale).
  let cjk = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) > 0x7f) cjk++;
  }
  return Math.ceil(cjk * 0.72 + (text.length - cjk) * 0.27);
}

interface L0Entry {
  text: string;
  hash: string;
  tokens: number;
}

interface L1Entry {
  versionKey: string;
  l0Hash: string;
  l1Text: string;
  stableSystemPrompt: string;
  prefixHash: string;
  promptCacheKey: string;
  cachedPrefixTokensEst: number;
  lastUsedAt: number;
}

interface ToolCacheEntry {
  fingerprint: string;
  standard: ReadonlyArray<OpenAiToolSchema>;
  anthropicCached: ReadonlyArray<OpenAiToolSchema>;
  serializedBytes: number;
}

const MAX_L0_ENTRIES = 32;
const MAX_L1_ENTRIES = 128;
const MAX_TOOL_CACHE_ENTRIES = 32;

/**
 * Shared singleton-capable Prompt Cache Engine designed for 100+ concurrent agents on a single canvas.
 * All hot-path lookups are O(1) Map hits with zero deep cloning and bounded LRU eviction.
 */
export class PromptCacheEngine {
  private readonly l0Cache = new Map<string, L0Entry>();
  private readonly l1Cache = new Map<string, L1Entry>();
  private readonly toolCache = new Map<string, ToolCacheEntry>();
  private readonly toolRefCache = new WeakMap<readonly CanonicalToolInput[], ToolCacheEntry>();
  private readonly lastPrefixByProject = new Map<string, string>();
  // O(1) V8 pointer-equality fast-path avoids re-hashing multi-KB static strings on hot turns
  private lastL0Fast: {
    base: string;
    docs: string | undefined;
    skills: string | undefined;
    entry: L0Entry;
  } | null = null;
  private lastL1Fast: {
    projectId: string;
    versionKey: string;
    l0Hash: string;
    entry: L1Entry;
  } | null = null;

  private stats = {
    l0Hits: 0,
    l0Misses: 0,
    l1Hits: 0,
    l1Misses: 0,
    toolSchemaHits: 0,
    toolSchemaMisses: 0,
    prefixReuses: 0,
    prefixInvalidations: 0,
  };

  /** Compile or reuse the strictly immutable L0 + L1 prefix and format L3 volatile tail separately. */
  compile(
    l0: PromptCacheL0Input,
    l1: PromptCacheL1Input,
    turnDelta?: PromptCacheTurnDelta,
  ): PromptCacheCompiledPrefix {
    // ── L0 Lookup (True O(1) pointer fast-path -> bounded hash cache fallback) ──
    let l0Entry: L0Entry | undefined;
    let l0Hit = true;
    if (
      this.lastL0Fast
      && this.lastL0Fast.base === l0.baseSystemPrompt
      && this.lastL0Fast.docs === l0.staticToolDocs
      && this.lastL0Fast.skills === l0.staticSkillCatalog
    ) {
      l0Entry = this.lastL0Fast.entry;
      this.stats.l0Hits++;
    } else {
      const l0Key = `${l0.baseSystemPrompt.length}:${fastHash64(l0.baseSystemPrompt)}:${l0.staticToolDocs?.length || 0}:${l0.staticSkillCatalog?.length || 0}`;
      l0Entry = this.l0Cache.get(l0Key);
      if (!l0Entry) {
        l0Hit = false;
        this.stats.l0Misses++;
        const text = [l0.baseSystemPrompt, l0.staticToolDocs, l0.staticSkillCatalog]
          .map(s => (s || '').trim())
          .filter(Boolean)
          .join('\n\n');
        l0Entry = {
          text,
          hash: fastHash64(text),
          tokens: estimateTokensFast(text),
        };
        if (this.l0Cache.size >= MAX_L0_ENTRIES) {
          const oldest = this.l0Cache.keys().next().value;
          if (oldest !== undefined) this.l0Cache.delete(oldest);
        }
        this.l0Cache.set(l0Key, l0Entry);
      } else {
        this.stats.l0Hits++;
      }
      this.lastL0Fast = {
        base: l0.baseSystemPrompt,
        docs: l0.staticToolDocs,
        skills: l0.staticSkillCatalog,
        entry: l0Entry,
      };
    }

    // ── L1 Lookup (True O(1) zero-allocation fast-path -> bounded Map fallback) ──
    let l1Entry: L1Entry | undefined;
    let l1Hit = true;
    if (
      this.lastL1Fast
      && this.lastL1Fast.projectId === l1.projectId
      && this.lastL1Fast.versionKey === l1.versionKey
      && this.lastL1Fast.l0Hash === l0Entry.hash
    ) {
      l1Entry = this.lastL1Fast.entry;
      this.stats.l1Hits++;
    } else {
      const l1Key = `${l1.projectId}::${l0Entry.hash}::${l1.versionKey}`;
      l1Entry = this.l1Cache.get(l1Key);
      if (!l1Entry) {
        l1Hit = false;
        this.stats.l1Misses++;
        const l1Text = [
          l1.projectBrief ? `## 项目说明（Project Brief）\n${l1.projectBrief.trim()}` : '',
          l1.boundUserSkill ? l1.boundUserSkill.trim() : '',
          l1.stableMemoriesSummary ? l1.stableMemoriesSummary.trim() : '',
        ].filter(Boolean).join('\n\n');
        const stableSystemPrompt = l1Text ? `${l0Entry.text}\n\n${l1Text}` : l0Entry.text;
        const prefixHash = fastHash64(stableSystemPrompt);
        l1Entry = {
          versionKey: l1.versionKey,
          l0Hash: l0Entry.hash,
          l1Text,
          stableSystemPrompt,
          prefixHash,
          promptCacheKey: `iris:${l1.projectId.slice(0, 24)}:${l0Entry.hash.slice(0, 8)}:${prefixHash.slice(0, 8)}`,
          cachedPrefixTokensEst: l0Entry.tokens + estimateTokensFast(l1Text),
          lastUsedAt: Date.now(),
        };
        if (this.l1Cache.size >= MAX_L1_ENTRIES) {
          const oldest = this.l1Cache.keys().next().value;
          if (oldest !== undefined) this.l1Cache.delete(oldest);
        }
        this.l1Cache.set(l1Key, l1Entry);
      } else {
        this.stats.l1Hits++;
      }
      this.lastL1Fast = {
        projectId: l1.projectId,
        versionKey: l1.versionKey,
        l0Hash: l0Entry.hash,
        entry: l1Entry,
      };
    }

    // Track real cross-turn / cross-agent prefix stability
    const prevHash = this.lastPrefixByProject.get(l1.projectId);
    if (prevHash === l1Entry.prefixHash) {
      this.stats.prefixReuses++;
    } else {
      if (prevHash !== undefined) this.stats.prefixInvalidations++;
      this.lastPrefixByProject.set(l1.projectId, l1Entry.prefixHash);
    }

    // ── L3 Volatile Turn Delta (kept strictly out of L0/L1!) ──
    const turnDeltaText = formatTurnDeltaEnvelope(turnDelta);

    return {
      l0Text: l0Entry.text,
      l1Text: l1Entry.l1Text,
      stableSystemPrompt: l1Entry.stableSystemPrompt,
      turnDeltaText,
      l0Hash: l0Entry.hash,
      prefixHash: l1Entry.prefixHash,
      promptCacheKey: l1Entry.promptCacheKey,
      cachedPrefixTokensEst: l1Entry.cachedPrefixTokensEst,
      volatileTailTokensEst: turnDeltaText ? Math.ceil(turnDeltaText.length * 0.45) : 0,
      localCacheHit: { l0: l0Hit, l1: l1Hit },
    };
  }

  /**
   * Canonicalize, sort alphabetically, freeze, and memoize tool schemas so all 100 concurrent agents
   * share the exact same byte-identical tool prefix with O(1) lookup and zero per-turn re-mapping.
   */
  getCanonicalTools(
    tools: readonly CanonicalToolInput[] | undefined,
    options: { anthropicCacheControl?: boolean } = {},
  ): { tools: ReadonlyArray<OpenAiToolSchema>; fingerprint: string; cacheHit: boolean } {
    if (!tools || tools.length === 0) {
      return { tools: [], fingerprint: 'empty', cacheHit: true };
    }
    // True O(1) WeakMap reference fast-path (~50ns, zero string allocations across 100 agents!)
    const byRef = this.toolRefCache.get(tools);
    if (byRef) {
      this.stats.toolSchemaHits++;
      return {
        tools: options.anthropicCacheControl ? byRef.anthropicCached : byRef.standard,
        fingerprint: byRef.fingerprint,
        cacheHit: true,
      };
    }

    // Structural signature fallback when a freshly created array contains identical tool specs
    let quickSig = `${tools.length}:`;
    for (let i = 0; i < tools.length; i++) {
      quickSig += `${tools[i].name}(${tools[i].description.length})|`;
    }
    const existing = this.toolCache.get(quickSig);
    if (existing) {
      this.toolRefCache.set(tools, existing);
      this.stats.toolSchemaHits++;
      return {
        tools: options.anthropicCacheControl ? existing.anthropicCached : existing.standard,
        fingerprint: existing.fingerprint,
        cacheHit: true,
      };
    }

    this.stats.toolSchemaMisses++;
    const sorted = [...tools].sort((a, b) => a.name.localeCompare(b.name));
    const standard: OpenAiToolSchema[] = sorted.map(tool => Object.freeze({
      type: 'function' as const,
      function: Object.freeze({
        name: tool.name,
        description: tool.description,
        parameters: canonicalizeJsonValue(tool.parameters),
      }),
    }));
    const anthropicCached: OpenAiToolSchema[] = standard.map((item, idx) => (
      idx === standard.length - 1
        ? Object.freeze({ ...item, cache_control: Object.freeze({ type: 'ephemeral' as const }) })
        : item
    ));
    const serialized = JSON.stringify(standard);
    const entry: ToolCacheEntry = {
      fingerprint: fastHash64(serialized),
      standard: Object.freeze(standard),
      anthropicCached: Object.freeze(anthropicCached),
      serializedBytes: serialized.length,
    };
    if (this.toolCache.size >= MAX_TOOL_CACHE_ENTRIES) {
      const oldest = this.toolCache.keys().next().value;
      if (oldest !== undefined) this.toolCache.delete(oldest);
    }
    this.toolCache.set(quickSig, entry);
    this.toolRefCache.set(tools, entry);
    return {
      tools: options.anthropicCacheControl ? entry.anthropicCached : entry.standard,
      fingerprint: entry.fingerprint,
      cacheHit: false,
    };
  }

  /**
   * Build provider-aware system message(s) that activate native Prompt Caching without breaking
   * standard OpenAI-compatible gateways.
   */
  buildSystemMessages(
    systemPrompt: string | undefined,
    options: {
      provider?: string;
      model?: string;
      baseUrl?: string;
      l0SplitText?: string;
      l1SplitText?: string;
    } = {},
  ): Array<Record<string, unknown>> {
    const prompt = String(systemPrompt || '').trim();
    if (!prompt) return [];

    if (supportsAnthropicCacheControl(options)) {
      const blocks: Array<Record<string, unknown>> = [];
      const l0 = (options.l0SplitText || '').trim();
      const l1 = (options.l1SplitText || '').trim();
      if (l0) {
        blocks.push({ type: 'text', text: l0, cache_control: { type: 'ephemeral' } });
        if (l1) blocks.push({ type: 'text', text: l1, cache_control: { type: 'ephemeral' } });
      } else {
        blocks.push({ type: 'text', text: prompt, cache_control: { type: 'ephemeral' } });
      }
      return [{ role: 'system', content: blocks }];
    }

    return [{ role: 'system', content: prompt }];
  }

  /** Explicitly invalidate L1 cache for a project when its brief/norms/memories actually change. */
  invalidateProject(projectId: string): void {
    const prefix = `${projectId}::`;
    for (const key of this.l1Cache.keys()) {
      if (key.startsWith(prefix)) this.l1Cache.delete(key);
    }
    if (this.lastL1Fast?.projectId === projectId) this.lastL1Fast = null;
  }

  /** Clear all caches and reset telemetry (useful in tests). */
  reset(): void {
    this.l0Cache.clear();
    this.l1Cache.clear();
    this.toolCache.clear();
    this.lastPrefixByProject.clear();
    this.lastL0Fast = null;
    this.lastL1Fast = null;
    this.stats = {
      l0Hits: 0,
      l0Misses: 0,
      l1Hits: 0,
      l1Misses: 0,
      toolSchemaHits: 0,
      toolSchemaMisses: 0,
      prefixReuses: 0,
      prefixInvalidations: 0,
    };
  }

  metrics(): PromptCacheMetrics {
    const totalLocal = this.stats.l0Hits + this.stats.l0Misses + this.stats.l1Hits + this.stats.l1Misses;
    const totalPrefix = this.stats.prefixReuses + this.stats.prefixInvalidations;
    return {
      ...this.stats,
      localHitRatio: totalLocal > 0 ? (this.stats.l0Hits + this.stats.l1Hits) / totalLocal : 0,
      prefixStabilityRatio: totalPrefix > 0 ? this.stats.prefixReuses / totalPrefix : 1,
    };
  }
}

/** Detect routes that support Anthropic `cache_control: { type: 'ephemeral' }` content blocks. */
export function supportsAnthropicCacheControl(route: { provider?: string; model?: string; baseUrl?: string }): boolean {
  const provider = String(route.provider || '').toLowerCase();
  const model = String(route.model || '').toLowerCase();
  const baseUrl = String(route.baseUrl || '').toLowerCase();
  if (provider === 'anthropic' || baseUrl.includes('anthropic.com')) return true;
  if ((provider === 'openrouter' || baseUrl.includes('openrouter.ai')) && model.includes('claude')) return true;
  return false;
}

/** Detect official OpenAI routes that accept `prompt_cache_key` for shared multi-agent cache routing. */
export function supportsOpenAiPromptCacheKey(route: { provider?: string; model?: string; baseUrl?: string }): boolean {
  const provider = String(route.provider || '').toLowerCase();
  const baseUrl = String(route.baseUrl || '').toLowerCase();
  return provider === 'openai' || baseUrl.includes('api.openai.com');
}

/**
 * Format volatile per-turn context as a compact trailing block appended right before the user's
 * turn message (NEVER placed in the system prompt prefix, preserving 100% L0+L1 cache hits!).
 */
export function formatTurnDeltaEnvelope(delta?: PromptCacheTurnDelta): string {
  if (!delta) return '';
  const hasMemory = Boolean(delta.projectMemory);
  const hasHost = Boolean(delta.hostContext);
  const hasRegion = Boolean(delta.canvasRegionContext);
  const hasForced = Boolean(delta.forcedSkillId);
  const readLen = delta.readSkillIds ? delta.readSkillIds.length : 0;
  const hasConflict = Boolean(delta.memoryConflictNote);
  const hasNudge = Boolean(delta.memoryNudge);
  const hasCatalogDelta = Boolean(delta.skillCatalogDelta);
  const hasUserSkill = Boolean(delta.boundUserSkill);
  if (!hasMemory && !hasHost && !hasRegion && !hasForced && readLen === 0 && !hasConflict && !hasNudge && !hasCatalogDelta && !hasUserSkill) return '';

  let body = '';
  const push = (line: string) => { body = body ? `${body}\n${line}` : line; };
  if (hasMemory) push(delta.projectMemory!.trim());
  if (hasHost) push(delta.hostContext!.trim());
  if (hasRegion) push(delta.canvasRegionContext!.trim());
  if (hasCatalogDelta) push(delta.skillCatalogDelta!.trim());
  if (hasUserSkill) push(delta.boundUserSkill!.trim());
  if (hasForced) push(`[本轮指定技能] ${delta.forcedSkillId}`);
  if (readLen === 1) {
    push(`[会话已读技能] ${delta.readSkillIds![0]}`);
  } else if (readLen > 1) {
    push(`[会话已读技能] ${[...delta.readSkillIds!].sort().join(', ')}`);
  }
  if (hasConflict) push(delta.memoryConflictNote!.trim());
  if (hasNudge) push(delta.memoryNudge!.trim());
  return body ? `<iris_turn_context>\n${body}\n</iris_turn_context>` : '';
}

/**
 * Audit whether a sequence of compiled system prompts suffered any unintended prefix drift
 * (e.g., leaking timestamps, UUIDs, or user prompt text into L0/L1).
 */
export function auditPromptPrefixStability(systemPrompts: readonly string[]): {
  stable: boolean;
  uniquePrefixes: number;
  reuseRate: number;
  firstDivergenceIndex: number;
} {
  if (systemPrompts.length <= 1) {
    return { stable: true, uniquePrefixes: systemPrompts.length, reuseRate: 1, firstDivergenceIndex: -1 };
  }
  const hashes = new Set<string>();
  let reuses = 0;
  let firstDivergenceIndex = -1;
  const baseline = systemPrompts[0];
  hashes.add(fastHash64(baseline));
  for (let i = 1; i < systemPrompts.length; i++) {
    const h = fastHash64(systemPrompts[i]);
    if (hashes.has(h)) {
      reuses++;
    } else {
      hashes.add(h);
      if (firstDivergenceIndex === -1) {
        const len = Math.min(baseline.length, systemPrompts[i].length);
        let pos = 0;
        while (pos < len && baseline.charCodeAt(pos) === systemPrompts[i].charCodeAt(pos)) pos++;
        firstDivergenceIndex = pos;
      }
    }
  }
  return {
    stable: hashes.size === 1,
    uniquePrefixes: hashes.size,
    reuseRate: reuses / (systemPrompts.length - 1),
    firstDivergenceIndex,
  };
}

/** Process-wide shared prompt cache singleton (shared by all concurrent agents in the browser tab). */
export const globalPromptCache = new PromptCacheEngine();

// ---------------------------------------------------------------------------
// 2026-12-21 会话内技能目录增量 / 绑定用户技能一次注入（prefix-cache 修复）
// ---------------------------------------------------------------------------

export const SKILL_CATALOG_DELTA_TITLE = '[技能目录变化]';
export const BOUND_USER_SKILL_TITLE = '[绑定的用户技能]';

/**
 * 会话开始时冻结的目录（frozen）和现在的目录（current）之差，写成一段尾部提示；没有变化时返回 ''。
 * 只列 id 和描述：新增的技能照常用 skill 读取工具读原文。
 */
export function formatSkillCatalogDelta(
  frozen: ReadonlyArray<{ id: string }>,
  current: ReadonlyArray<{ id: string; description: string }>,
): string {
  const before = new Set(frozen.map(entry => entry.id));
  const now = new Set(current.map(entry => entry.id));
  const added = current.filter(entry => !before.has(entry.id)).sort((a, b) => a.id.localeCompare(b.id));
  const removed = [...before].filter(id => !now.has(id)).sort();
  if (!added.length && !removed.length) return '';
  const lines = [`${SKILL_CATALOG_DELTA_TITLE} 会话开始后技能目录有变化，以这里为准：`];
  for (const entry of added) lines.push(`+ ${entry.id}：${entry.description}`);
  for (const id of removed) lines.push(`- ${id}（已移除，不要再读）`);
  return lines.join('\n');
}

function textOfMessage(message: unknown): string {
  const content = (message as { content?: unknown } | null)?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map(part => (part as { text?: unknown })?.text).filter(text => typeof text === 'string').join('\n');
  return '';
}

/**
 * 绑定的用户技能：上下文里已经注入过这一版（同一哈希）就返回 ''，否则返回带版本号的整段。
 * 压缩把旧注入摘掉之后，下一轮会重新注入。
 */
export function boundUserSkillTurnBlock(skillText: string, messages: readonly unknown[]): string {
  const text = String(skillText || '').trim();
  if (!text) return '';
  const marker = `${BOUND_USER_SKILL_TITLE}（版本 ${fastHash64(text)}）`;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i] as { role?: string } | null;
    if (message?.role === 'user' && textOfMessage(message).includes(marker)) return '';
  }
  return `${marker}\n用户为本会话绑定了下面这份自己的技能，后续轮次照它做，与用户当前要求冲突时以用户为准：\n\n${text}`;
}

/** 同一段尾部提示已经出现在某条用户消息里 → ''（只发一次；压缩把它摘掉后会再发）。 */
export function onceInUserMessages(text: string, messages: readonly unknown[]): string {
  const value = String(text || '').trim();
  if (!value) return '';
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i] as { role?: string } | null;
    if (message?.role === 'user' && textOfMessage(message).includes(value)) return '';
  }
  return value;
}
