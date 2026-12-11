// 项目记忆：内置 Agent 按 Iris 项目保存的长期事实（用户偏好、已确认的风格 / 角色设定、命名约定等）。
// 纯函数 + 工具定义；持久化在 stores/useAgentMemoryStore.ts（zustand + localforage）。
//
// 容量策略（参考 oh-my-pi，MIT：packages/coding-agent/src/memories/settings.ts 的 maxRawMemoriesForGlobal=200
// 与 memories/storage.ts 按 updated_at DESC LIMIT 取最近条目）：每个项目最多 100 条，超出时淘汰最旧的
// （按 updatedAt），新事实永远能写进去；重复内容只刷新时间，不占新条目。
// 脱敏参考 oh-my-pi 的 packages/coding-agent/src/memory-backend/redact.ts：记忆会回灌进每一轮提示词，
// 写入前先抹掉像密钥 / Token / 密码的内容。本文件为自写实现。
import { Type } from 'typebox';
import type { AgentTool } from '@earendil-works/pi-agent-core';

export const MEMORY_TOOL_NAME = 'iris_memory';
export const PERSONAL_MEMORY_SCOPE = '__personal__';
export const MEMORY_MAX_ENTRIES = 100;
export const MEMORY_MAX_TEXT = 500;
/** 注入系统提示词的记忆摘要上限（字符）。 */
export const MEMORY_SUMMARY_MAX_CHARS = 1_500;
export const REDACTED = '[已脱敏]';

export type AgentMemoryScope = 'personal' | 'project';
export type AgentMemoryStatus = 'active' | 'pending';
/**
 * 记忆所有权（Harness 治理核心）：
 * - 'user'：用户亲手编写的规范（Personal Norm / Project Norm），Agent 只读，禁止覆盖或删除；
 * - 'agent'：Agent 从对话或历史执行提炼的学习偏好（Learned Preference），带标记、优先级低于手写规范、用户随时可改可删。
 */
export type AgentMemoryAuthor = 'user' | 'agent';
export type MemoryCaller = 'user' | 'agent';

export interface AgentMemoryEvidence {
  kind: 'user' | 'turn' | 'receipt' | 'run' | 'distill';
  refId?: string;
  note?: string;
}

export interface AgentMemoryEntry {
  id: string;
  text: string;
  tags?: string[];
  /** 'personal' = 跨项目创作者个人规范/偏好；缺省 / 'project' = 当前项目规范/记忆。 */
  scope?: AgentMemoryScope;
  /** 'pending' = 候选待确认（不注入提示词，待用户确认生效）；缺省 / 'active' = 已生效。 */
  status?: AgentMemoryStatus;
  /** 写入方所有权：'user'（用户手写规范，Agent 不可覆写/删除）vs 'agent'（Agent 提炼偏好）。 */
  author?: AgentMemoryAuthor;
  /** 来源证据追溯。 */
  evidence?: AgentMemoryEvidence;
  createdAt: number;
  updatedAt: number;
}

// ---------------------------------------------------------------------------
// 脱敏
// ---------------------------------------------------------------------------

/** 固定前缀的服务商密钥 / Token。 */
const TOKEN_PATTERNS: readonly RegExp[] = [
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}/g, // OpenAI / Anthropic / DeepSeek 等
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, // AWS
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g, // GitHub
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bnpm_[A-Za-z0-9]{30,}/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}/g, // Slack
  /\bAIza[A-Za-z0-9_-]{30,}/g, // Google
  /\bhf_[A-Za-z0-9]{30,}/g, // Hugging Face
  /\br8_[A-Za-z0-9]{30,}/g, // Replicate
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, // JWT
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];

/** 「Bearer xxx」「Authorization: xxx」 */
const BEARER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi;
/** 键名 + 分隔符 + 值：api_key=xxx、password: xxx、token：xxx、密码是 xxx、密钥 xxx。 */
const KEYED_SECRET = /((?:api[_-]?key|apikey|access[_-]?key|secret[_-]?key|client[_-]?secret|secret|token|access[_-]?token|refresh[_-]?token|password|passwd|pwd|authorization|密码|口令|密钥|令牌|秘钥|token)\s*(?:[:=：]|是|为)\s*)(["']?)([^\s"'，。,;；]{4,})\2/gi;
/** URL 查询参数里的 key / token / signature。 */
const URL_SECRET = /([?&](?:key|api_key|apikey|token|access_token|sig|signature|secret)=)[^&#\s]+/gi;
/** 无键名的长串：同时含字母和数字、≥32 位的连续 token（典型裸密钥）。 */
const BARE_LONG_TOKEN = /\b(?=[A-Za-z0-9_-]*[A-Za-z])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{32,}\b/g;

/** 抹掉像密钥 / Token / 密码的片段；返回脱敏后的文本与是否改动。 */
export function redactMemorySecrets(input: string): { text: string; redacted: boolean } {
  let text = String(input ?? '');
  const before = text;
  for (const pattern of TOKEN_PATTERNS) text = text.replace(pattern, REDACTED);
  text = text.replace(BEARER, (_match, kind: string) => `${kind} ${REDACTED}`);
  text = text.replace(URL_SECRET, (_match, prefix: string) => `${prefix}${REDACTED}`);
  text = text.replace(KEYED_SECRET, (match, prefix: string, quote: string, value: string) => (value === REDACTED || value.startsWith('[已脱敏') ? match : `${prefix}${quote}${REDACTED}${quote}`));
  text = text.replace(BARE_LONG_TOKEN, match => (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(match) ? match : REDACTED)); // UUID 不是秘密
  return { text, redacted: text !== before };
}

// ---------------------------------------------------------------------------
// 列表操作（纯函数）
// ---------------------------------------------------------------------------

function normalizeText(text: string): string {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

export type AddMemoryResult =
  | { ok: true; entries: AgentMemoryEntry[]; entry: AgentMemoryEntry; evicted: AgentMemoryEntry[]; redacted: boolean; duplicate: boolean }
  | { ok: false; error: string; code?: 'USER_NORM_PROTECTED' | 'INVALID_INPUT' };

/** 判断条目是否为受保护的用户手写规范（未标注 author 的旧数据若来自 user/默认则按 user 保护；evidence.kind 为 turn/distill/run/receipt 视为 agent）。 */
export function resolveMemoryAuthor(entry: Pick<AgentMemoryEntry, 'author' | 'evidence'>): AgentMemoryAuthor {
  if (entry.author === 'user' || entry.author === 'agent') return entry.author;
  if (entry.evidence?.kind && entry.evidence.kind !== 'user') return 'agent';
  return 'user';
}

/** 新增一条记忆：脱敏 → 权限保护 → 去重（相同文本只刷新时间）→ 超过上限淘汰最旧。 */
export function addMemoryEntry(
  entries: readonly AgentMemoryEntry[],
  input: {
    text: string;
    tags?: string[];
    scope?: AgentMemoryScope;
    status?: AgentMemoryStatus;
    author?: AgentMemoryAuthor;
    evidence?: AgentMemoryEvidence;
  },
  options: { now?: number; id?: string; max?: number; caller?: MemoryCaller } = {},
): AddMemoryResult {
  const raw = normalizeText(input.text);
  if (!raw) return { ok: false, error: '记忆内容不能为空。', code: 'INVALID_INPUT' };
  if (raw.length > MEMORY_MAX_TEXT) return { ok: false, error: `单条记忆最多 ${MEMORY_MAX_TEXT} 字，请先提炼成一句事实。`, code: 'INVALID_INPUT' };
  const { text, redacted } = redactMemorySecrets(raw);
  if (!normalizeText(text.split(REDACTED).join(''))) return { ok: false, error: '内容只有密钥 / Token 一类的秘密，不能写入记忆。', code: 'INVALID_INPUT' };
  const now = options.now ?? Date.now();
  const caller: MemoryCaller = options.caller ?? 'user';
  const author: AgentMemoryAuthor = input.author ?? (caller === 'agent' ? 'agent' : 'user');
  const tags = (input.tags || []).map(tag => normalizeText(tag)).filter(Boolean).slice(0, 8);
  const scope: AgentMemoryScope = input.scope === 'personal' ? 'personal' : 'project';
  const status: AgentMemoryStatus = input.status === 'pending' ? 'pending' : 'active';
  const existing = entries.find(entry => entry.text === text);
  if (existing) {
    if (caller === 'agent' && resolveMemoryAuthor(existing) === 'user') {
      return {
        ok: false,
        code: 'USER_NORM_PROTECTED',
        error: 'USER_NORM_PROTECTED: 用户亲手编写的规范受保护，Agent 不能覆盖或修改。',
      };
    }
    // 若用户显式写入 active，可以把同文本的 pending 升级为 active。
    const nextStatus = existing.status === 'active' || status === 'active' ? 'active' : 'pending';
    const entry: AgentMemoryEntry = {
      ...existing,
      ...(tags.length ? { tags } : {}),
      scope: existing.scope ?? scope,
      status: nextStatus,
      author: existing.author ?? author,
      ...(input.evidence ? { evidence: input.evidence } : {}),
      updatedAt: now,
    };
    return { ok: true, entries: [entry, ...entries.filter(item => item.id !== existing.id)], entry, evicted: [], redacted, duplicate: true };
  }
  const entry: AgentMemoryEntry = {
    id: options.id ?? crypto.randomUUID(),
    text,
    ...(tags.length ? { tags } : {}),
    scope,
    status,
    author,
    ...(input.evidence ? { evidence: input.evidence } : {}),
    createdAt: now,
    updatedAt: now,
  };
  const max = Math.max(1, options.max ?? MEMORY_MAX_ENTRIES);
  // 新的在前；超出上限按 updatedAt 淘汰最旧的（优先保护用户手写规范不被 Agent 条目挤出）。
  const sorted = [entry, ...entries].sort((left, right) => right.updatedAt - left.updatedAt);
  return { ok: true, entries: sorted.slice(0, max), entry, evicted: sorted.slice(max), redacted, duplicate: false };
}

/** 确认一条待确认记忆（pending → active），使其开始注入 Agent 上下文。 */
export function confirmMemoryEntry(
  entries: readonly AgentMemoryEntry[],
  id: string,
  now: number = Date.now(),
): { entries: AgentMemoryEntry[]; confirmed: AgentMemoryEntry | null } {
  const target = entries.find(entry => entry.id === id);
  if (!target) return { entries: [...entries], confirmed: null };
  const confirmed: AgentMemoryEntry = { ...target, status: 'active', updatedAt: now };
  return {
    entries: [confirmed, ...entries.filter(item => item.id !== id)],
    confirmed,
  };
}

/** 恢复一条刚被忘记的记忆（可撤销忘记）。 */
export function restoreMemoryEntry(
  entries: readonly AgentMemoryEntry[],
  entry: AgentMemoryEntry,
  max: number = MEMORY_MAX_ENTRIES,
): AgentMemoryEntry[] {
  const deduped = [entry, ...entries.filter(item => item.id !== entry.id)];
  return deduped.sort((left, right) => right.updatedAt - left.updatedAt).slice(0, max);
}

export function removeMemoryEntry(
  entries: readonly AgentMemoryEntry[],
  id: string,
  options: { caller?: MemoryCaller } = {},
): { entries: AgentMemoryEntry[]; removed: AgentMemoryEntry | null; blockedReason?: 'USER_NORM_PROTECTED' } {
  const removed = entries.find(entry => entry.id === id) || null;
  if (removed && options.caller === 'agent' && resolveMemoryAuthor(removed) === 'user') {
    return { entries: [...entries], removed: null, blockedReason: 'USER_NORM_PROTECTED' };
  }
  return { entries: entries.filter(entry => entry.id !== id), removed };
}

/** 关键词搜索：按空白拆词，命中词数多的在前，同分按新旧。 */
export function searchMemoryEntries(entries: readonly AgentMemoryEntry[], query: string, limit = 20): AgentMemoryEntry[] {
  const terms = normalizeText(query).toLowerCase().split(' ').filter(Boolean);
  if (!terms.length) return [...entries].sort((left, right) => right.updatedAt - left.updatedAt).slice(0, limit);
  return entries
    .map(entry => {
      const haystack = (entry.text + ' ' + (entry.tags || []).join(' ')).toLowerCase();
      return { entry, score: terms.filter(term => haystack.includes(term)).length };
    })
    .filter(item => item.score > 0)
    .sort((left, right) => right.score - left.score || right.entry.updatedAt - left.entry.updatedAt)
    .slice(0, limit)
    .map(item => item.entry);
}

/** 系统提示词里的记忆段：只注入已生效（active）的记忆，pending 待确认记忆绝不自动注入。 */
export function formatMemorySummary(
  entries: readonly AgentMemoryEntry[],
  maxChars = MEMORY_SUMMARY_MAX_CHARS,
  options: { heading?: string; intro?: string } = {},
): string {
  const active = entries.filter(entry => entry.status !== 'pending');
  if (!active.length) return '';
  const sorted = [...active].sort((left, right) => right.updatedAt - left.updatedAt);
  const lines: string[] = [];
  let used = 0;
  for (const entry of sorted) {
    const line = `- [${entry.id.slice(0, 8)}] ${entry.text}`;
    if (used + line.length > maxChars && lines.length) break;
    lines.push(line);
    used += line.length + 1;
  }
  const rest = sorted.length - lines.length;
  const heading = options.heading || '## 项目记忆';
  const intro = options.intro
    || `以下是本项目此前保存的事实（共 ${sorted.length} 条${rest ? `，另有 ${rest} 条未列出，可用 ${MEMORY_TOOL_NAME} search 查找` : ''}）。与用户当前要求冲突时以用户为准；发现过时的条目用 ${MEMORY_TOOL_NAME} delete 删掉。`;
  return [heading, intro, ...lines].join('\n');
}

export interface ContextConflictRuling {
  axis: 'color_tone' | 'theme_brightness' | 'aspect_ratio' | 'language' | 'execution_mode';
  winnerTier: 2 | 3 | 4;
  winnerLabel: string;
  winnerSnippet: string;
  overriddenTier: 3 | 4 | 5;
  overriddenLabel: string;
  overriddenSnippet: string;
  ruling: string;
}

const POLARITY_AXES: ReadonlyArray<{
  axis: ContextConflictRuling['axis'];
  poleA: { label: string; re: RegExp };
  poleB: { label: string; re: RegExp };
}> = [
  {
    axis: 'color_tone',
    poleA: { label: '暖色调', re: /暖色调|暖光|暖黄|暖白|暖米白|warm\s*tone|golden\s*hour|amber/i },
    poleB: { label: '冷色调', re: /冷色调|冷光|赛博冷|冷青|冷蓝|cool\s*tone|cold\s*tone|teal|cyan/i },
  },
  {
    axis: 'theme_brightness',
    poleA: { label: '浅色/米白风格', re: /浅色|亮色|米白|白底|alabaster|light\s*theme/i },
    poleB: { label: '深色/暗黑风格', re: /深色|暗黑|深炭|黑底|dark\s*theme|charcoal/i },
  },
  {
    axis: 'aspect_ratio',
    poleA: { label: '竖屏 9:16', re: /竖屏|9\s*:\s*16|vertical/i },
    poleB: { label: '横屏 16:9', re: /横屏|宽屏|16\s*:\s*9|21\s*:\s*9|widescreen|landscape/i },
  },
  {
    axis: 'language',
    poleA: { label: '中文输出', re: /仅用中文|全中文|中文输出|chinese\s*only/i },
    poleB: { label: '英文输出', re: /仅用英文|全英文|英文输出|english\s*only/i },
  },
  {
    axis: 'execution_mode',
    poleA: { label: '本地零费确定性处理', re: /本地确定性|不调用付费|零费用|local\s*deterministic|no\s*paid/i },
    poleB: { label: '直接生图重绘', re: /重新生成|生图重绘|full\s*regeneration/i },
  },
];

function detectPole(text: string, axis: typeof POLARITY_AXES[number]): 'A' | 'B' | null {
  const hasA = axis.poleA.re.test(text);
  const hasB = axis.poleB.re.test(text);
  if (hasA && !hasB) return 'A';
  if (hasB && !hasA) return 'B';
  return null;
}

/**
 * 确定性上下文冲突检测器（Priority 2 当前任务 > Priority 3 项目规范 > Priority 4 个人手写规范 > Priority 5 Agent 学习偏好）。
 * 供系统提示词注入与自动 Eval 双重验证，无需人工逐次目检 Agent 是否误用过时个人偏好。
 */
export function detectContextConflicts(input: {
  currentTask?: string;
  projectNorms?: readonly AgentMemoryEntry[];
  personalNorms?: readonly AgentMemoryEntry[];
  learnedPreferences?: readonly AgentMemoryEntry[];
}): ContextConflictRuling[] {
  const tiers: Array<{ tier: 2 | 3 | 4 | 5; label: string; texts: string[] }> = [
    { tier: 2, label: 'Priority 2 · 本轮任务意图', texts: input.currentTask ? [input.currentTask] : [] },
    { tier: 3, label: 'Priority 3 · 项目规范', texts: (input.projectNorms || []).filter(e => e.status !== 'pending').map(e => e.text) },
    { tier: 4, label: 'Priority 4 · 个人手写规范', texts: (input.personalNorms || []).filter(e => e.status !== 'pending').map(e => e.text) },
    { tier: 5, label: 'Priority 5 · Agent 学习偏好', texts: (input.learnedPreferences || []).filter(e => e.status !== 'pending').map(e => e.text) },
  ];

  const rulings: ContextConflictRuling[] = [];
  for (const axis of POLARITY_AXES) {
    let highest: { tier: 2 | 3 | 4 | 5; label: string; pole: 'A' | 'B'; snippet: string } | null = null;
    for (const t of tiers) {
      for (const text of t.texts) {
        const pole = detectPole(text, axis);
        if (!pole) continue;
        if (!highest) {
          highest = { tier: t.tier, label: t.label, pole, snippet: text.slice(0, 60) };
        } else if (pole !== highest.pole && highest.tier < t.tier) {
          const winPoleLabel = highest.pole === 'A' ? axis.poleA.label : axis.poleB.label;
          const losePoleLabel = pole === 'A' ? axis.poleA.label : axis.poleB.label;
          rulings.push({
            axis: axis.axis,
            winnerTier: highest.tier as 2 | 3 | 4,
            winnerLabel: highest.label,
            winnerSnippet: highest.snippet,
            overriddenTier: t.tier as 3 | 4 | 5,
            overriddenLabel: t.label,
            overriddenSnippet: text.slice(0, 60),
            ruling: `冲突裁决 [${axis.axis}]：严格采用 ${highest.label}（${winPoleLabel}），忽略低优先级 ${t.label}（${losePoleLabel}）。`,
          });
          break;
        }
      }
    }
  }
  return rulings;
}

/**
 * 6 级上下文优先级编译器（Harness Governance Core）：
 * Priority 1 安全与权限边界 > Priority 2 本轮明确任务意图 > Priority 3 项目规范
 * > Priority 4 个人手写规范（Agent 只读） > Priority 5 Agent 学习偏好 > Priority 6 默认 Skill 与工具策略。
 */
export function buildGovernedContextPrompt(input: {
  currentTask?: string;
  personal?: readonly AgentMemoryEntry[];
  project?: readonly AgentMemoryEntry[];
  maxChars?: number;
}): {
  prompt: string;
  conflicts: ContextConflictRuling[];
  counts: {
    projectNorms: number;
    personalNorms: number;
    learnedPreferences: number;
    pendingExcluded: number;
  };
} {
  const budget = input.maxChars ?? MEMORY_SUMMARY_MAX_CHARS;
  const allPersonal = input.personal || [];
  const allProject = input.project || [];
  const pendingExcluded =
    allPersonal.filter(e => e.status === 'pending').length +
    allProject.filter(e => e.status === 'pending').length;

  const activeProject = allProject.filter(e => e.status !== 'pending');
  const activePersonal = allPersonal.filter(e => e.status !== 'pending');

  const projectNorms = activeProject.filter(e => resolveMemoryAuthor(e) === 'user');
  const projectLearned = activeProject.filter(e => resolveMemoryAuthor(e) === 'agent');
  const personalNorms = activePersonal.filter(e => resolveMemoryAuthor(e) === 'user');
  const personalLearned = activePersonal.filter(e => resolveMemoryAuthor(e) === 'agent');

  const effectiveProjectNorms = projectNorms.length ? projectNorms : activeProject;
  const learnedPreferences = [...(projectNorms.length ? projectLearned : []), ...personalLearned];

  const conflicts = detectContextConflicts({
    currentTask: input.currentTask,
    projectNorms: effectiveProjectNorms,
    personalNorms,
    learnedPreferences,
  });

  if (!effectiveProjectNorms.length && !personalNorms.length && !learnedPreferences.length) {
    return {
      prompt: '',
      conflicts,
      counts: { projectNorms: 0, personalNorms: 0, learnedPreferences: 0, pendingExcluded },
    };
  }

  const header = [
    '## 上下文与记忆优先级协议（Priority 1 → 6，严格按序裁决）',
    '1. Priority 1 · 安全与权限边界：凭据隔离、费用/删除审批硬闸、iframe 沙箱永远不可被任何规范覆盖。',
    '2. Priority 2 · 本轮明确任务意图：用户本轮直接指示优先于一切长期记忆。',
    '3. Priority 3 · 项目规范 > Priority 4 · 个人手写规范（Agent 只读，禁止覆写或删除） > Priority 5 · Agent 学习偏好 > Priority 6 · 默认 Skill 与工具策略。',
  ].join('\n');

  const projectBlock = formatMemorySummary(effectiveProjectNorms, Math.round(budget * 0.45), {
    heading: '### Priority 3 · 当前项目规范与记忆',
    intro: '当前项目的品牌、角色、色温、画幅与交付约定；与个人习惯冲突时无条件以项目为准。',
  });
  const personalNormBlock = formatMemorySummary(personalNorms, Math.round(budget * 0.35), {
    heading: '### Priority 4 · 创作者个人记忆（跨项目继承）· 用户手写受保护',
    intro: '用户亲手编写的跨项目工作原则；Agent 禁止覆盖或删除，与 Priority 1–3 冲突时让位。',
  });
  const learnedBlock = formatMemorySummary(learnedPreferences, Math.round(budget * 0.25), {
    heading: '### Priority 5 · 学习到的偏好（[Agent 学习] · 已确认）',
    intro: 'Agent 从历史反馈提炼并经用户确认的偏好；与 Priority 1–4 冲突时自动失效。',
  });
  const conflictBlock = conflicts.length
    ? ['### 本轮自动冲突裁决（必须遵守）', ...conflicts.map(c => `- ${c.ruling}`)].join('\n')
    : '';

  return {
    prompt: [header, projectBlock, personalNormBlock, learnedBlock, conflictBlock].filter(Boolean).join('\n\n'),
    conflicts,
    counts: {
      projectNorms: effectiveProjectNorms.length,
      personalNorms: personalNorms.length,
      learnedPreferences: learnedPreferences.length,
      pendingExcluded,
    },
  };
}

// ---------------------------------------------------------------------------
// 记忆随消息注入（2026-12-10，省 token）：记忆不进系统提示词，否则每个项目、每次写入记忆都会改变
// system 前缀，DeepSeek 前缀缓存整段未命中。改为在用户消息的 <iris_turn_context> 里放一块，
// 上下文里已经有同一版就不再重复放；压缩把那条消息摘掉后自动重新放。
// ---------------------------------------------------------------------------

export const MEMORY_BLOCK_TITLE = '## 项目记忆';
const MEMORY_VERSION_RE = /## 项目记忆（版本 ([0-9a-z]+)）/g;

/** 记忆文字的版本号（空记忆为 'empty'）。 */
export function memoryVersionOf(summary: string): string {
  const text = String(summary || '').trim();
  if (!text) return 'empty';
  // FNV-1a 32 位 ×2，和 promptCacheEngine.fastHash64 同法；这里内联避免循环依赖。
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ ((c + i) & 0xffff), 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

function messageText(message: unknown): string {
  const content = (message as { content?: unknown } | null)?.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map(part => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : '')).join('\n');
}

/** 上下文里最近一次注入的记忆版本（没有返回 null）。只看用户消息。 */
export function latestInjectedMemoryVersion(messages: readonly unknown[]): string | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i] as { role?: string } | null;
    if (message?.role !== 'user') continue;
    const hits = [...messageText(message).matchAll(MEMORY_VERSION_RE)];
    if (hits.length) return hits[hits.length - 1][1];
  }
  return null;
}

/**
 * 本轮要注入的记忆块：上下文里已经有这一版 → ''；没有记忆、上下文里也从没注入过 → ''；
 * 记忆被清空但上下文里还有旧版本 → 注入一句「已清空」，免得模型继续按旧记忆做。
 */
export function memoryTurnBlock(input: { summary: string; messages: readonly unknown[] }): string {
  const summary = String(input.summary || '').trim();
  const version = memoryVersionOf(summary);
  const injected = latestInjectedMemoryVersion(input.messages);
  if (injected === version) return '';
  if (!summary) return injected ? `${MEMORY_BLOCK_TITLE}（版本 ${version}）\n项目记忆已清空，之前注入的记忆不再适用。` : '';
  return `${MEMORY_BLOCK_TITLE}（版本 ${version}）\n以下是本项目与创作者的长期记忆，后续轮次以最新注入的这一版为准。\n\n${summary}`;
}

/** 分层记忆汇总：跨项目创作者个人记忆 + 当前项目记忆（底层统一走 6 级优先级编译器）。 */
export function formatHierarchicalMemorySummary(input: {
  personal?: readonly AgentMemoryEntry[];
  project?: readonly AgentMemoryEntry[];
  currentTask?: string;
  maxChars?: number;
}): string {
  return buildGovernedContextPrompt(input).prompt;
}

// ---------------------------------------------------------------------------
// 工具
// ---------------------------------------------------------------------------

/** 记忆的读写接口；内核默认用 useAgentMemoryStore，测试可注入内存实现。 */
export interface AgentMemoryBackend {
  list(projectId: string): Promise<AgentMemoryEntry[]>;
  add(projectId: string, input: {
    text: string;
    tags?: string[];
    scope?: AgentMemoryScope;
    status?: AgentMemoryStatus;
    author?: AgentMemoryAuthor;
    evidence?: AgentMemoryEvidence;
  }, options?: { caller?: MemoryCaller }): Promise<AddMemoryResult>;
  remove(projectId: string, id: string, options?: { caller?: MemoryCaller }): Promise<AgentMemoryEntry | null>;
  listPersonal?(): Promise<AgentMemoryEntry[]>;
  addPersonal?(input: {
    text: string;
    tags?: string[];
    status?: AgentMemoryStatus;
    author?: AgentMemoryAuthor;
    evidence?: AgentMemoryEvidence;
  }, options?: { caller?: MemoryCaller }): Promise<AddMemoryResult>;
  removePersonal?(id: string, options?: { caller?: MemoryCaller }): Promise<AgentMemoryEntry | null>;
}

/** 内存实现：测试与没有持久化时用。 */
export function createInMemoryMemoryBackend(seed: Record<string, AgentMemoryEntry[]> = {}): AgentMemoryBackend {
  const byProject = new Map(Object.entries(seed).map(([key, value]) => [key, [...value]]));
  return {
    list: async projectId => [...(byProject.get(projectId) || [])],
    add: async (projectId, input, options) => {
      const result = addMemoryEntry(byProject.get(projectId) || [], { ...input, scope: input.scope ?? 'project' }, options);
      if (result.ok) byProject.set(projectId, result.entries);
      return result;
    },
    remove: async (projectId, id, options) => {
      const { entries, removed } = removeMemoryEntry(byProject.get(projectId) || [], id, options);
      byProject.set(projectId, entries);
      return removed;
    },
    listPersonal: async () => [...(byProject.get(PERSONAL_MEMORY_SCOPE) || [])],
    addPersonal: async (input, options) => {
      const result = addMemoryEntry(byProject.get(PERSONAL_MEMORY_SCOPE) || [], { ...input, scope: 'personal' }, options);
      if (result.ok) byProject.set(PERSONAL_MEMORY_SCOPE, result.entries);
      return result;
    },
    removePersonal: async (id, options) => {
      const { entries, removed } = removeMemoryEntry(byProject.get(PERSONAL_MEMORY_SCOPE) || [], id, options);
      byProject.set(PERSONAL_MEMORY_SCOPE, entries);
      return removed;
    },
  };
}

/** 支持按完整 id 或 8 位前缀（系统提示词里显示的那段）删除。 */
function findById(entries: readonly AgentMemoryEntry[], id: string): AgentMemoryEntry | undefined {
  const wanted = String(id || '').trim().replace(/^\[|\]$/g, '');
  if (!wanted) return undefined;
  return entries.find(entry => entry.id === wanted) || (wanted.length >= 6 ? entries.find(entry => entry.id.startsWith(wanted)) : undefined);
}

/** 为 Agent 自动提炼的记忆补充语义分类标签（流程 / 色调与风格 / 画幅与构图 / 角色与资产 / 禁忌与约束）。 */
export function inferMemoryCategoryTags(text: string): string[] {
  const s = String(text || '');
  const tags: string[] = [];
  if (/分镜|脚本|钩子|先出|流程|步骤|审批|草稿|三视图|回滚|质检|storyboard|workflow|hook/i.test(s)) tags.push('流程');
  if (/色调|冷色|暖色|赛博|电影感|胶片|风格|质感|光影|米白|琥珀|color|tone|style|film/i.test(s)) tags.push('色调与风格');
  if (/16:9|9:16|1:1|4:3|2\.35|横屏|竖屏|画幅|构图|景别|运镜|aspect|ratio|framing/i.test(s)) tags.push('画幅与构图');
  if (/角色|人物|主角|服装|围裙|伤疤|产品|品牌|锚点|character|anchor|brand/i.test(s)) tags.push('角色与资产');
  if (/禁止|严禁|不要|不许|禁忌|绝不|watermark|水印|forbid|never/i.test(s)) tags.push('禁忌与约束');
  return tags.length ? tags.slice(0, 2) : ['习惯'];
}

export function createMemoryTool(options: { projectId: string; backend: AgentMemoryBackend; onChange?: () => void }): AgentTool {
  const { projectId, backend } = options;
  const format = (entries: AgentMemoryEntry[]) => entries.map(entry => `- [${entry.id.slice(0, 8)}]${resolveMemoryAuthor(entry) === 'agent' ? '（Agent学习）' : '（手写规范）'}${entry.status === 'pending' ? '（待确认）' : ''}${entry.scope === 'personal' ? '（个人）' : ''} ${entry.text}${entry.tags?.length ? `（${entry.tags.join('、')}）` : ''}`).join('\n');
  return {
    name: MEMORY_TOOL_NAME,
    label: 'memory',
    description: '分层长期记忆（保存在本机）。scope="project" 仅属于当前项目，scope="personal" 为跨项目创作者个人审美/工作流习惯。'
      + 'action=add 写入事实（推测或归纳的习惯可用 status="pending" 交由用户在记忆库确认后再注入）；'
      + 'list 列出，search 按关键词查，delete 按 id 删除过时条目。密钥、Token、密码会被自动脱敏，不要写入秘密。',
    parameters: Type.Object({
      action: Type.Union([Type.Literal('add'), Type.Literal('list'), Type.Literal('search'), Type.Literal('delete')]),
      scope: Type.Optional(Type.Union([Type.Literal('project'), Type.Literal('personal')], { description: 'project=当前项目（默认），personal=跨项目创作者个人偏好' })),
      status: Type.Optional(Type.Union([Type.Literal('active'), Type.Literal('pending')], { description: 'active=直接生效（用户明确确认），pending=待用户确认（Agent 归纳建议）' })),
      text: Type.Optional(Type.String({ description: 'add：要记住的一句事实（≤500 字）' })),
      tags: Type.Optional(Type.Array(Type.String(), { description: 'add：可选标签，如 风格、角色、习惯' })),
      query: Type.Optional(Type.String({ description: 'search：关键词，空格分隔' })),
      id: Type.Optional(Type.String({ description: 'delete：条目 id（可用列表里的 8 位前缀）' })),
    }),
    execute: async (_toolCallId, params) => {
      const input = params as { action: string; scope?: AgentMemoryScope; status?: AgentMemoryStatus; text?: string; tags?: string[]; query?: string; id?: string };
      const isPersonal = input.scope === 'personal' && Boolean(backend.listPersonal && backend.addPersonal && backend.removePersonal);
      const reply = (text: string, details: Record<string, unknown>) => ({ content: [{ type: 'text' as const, text }], details });
      if (input.action === 'add') {
        const autoTags = input.tags && input.tags.length > 0 ? input.tags : inferMemoryCategoryTags(input.text || '');
        const payload = {
          text: input.text || '',
          tags: autoTags,
          scope: isPersonal ? 'personal' as const : 'project' as const,
          status: input.status === 'pending' ? 'pending' as const : (isPersonal && !input.status ? 'pending' as const : 'active' as const),
          author: 'agent' as const,
          evidence: { kind: 'turn' as const },
        };
        const result = isPersonal
          ? await backend.addPersonal!(payload, { caller: 'agent' })
          : await backend.add(projectId, payload, { caller: 'agent' });
        if (result.ok === false) return reply((result as { error: string }).error, { action: 'add', isError: true, code: (result as { code?: string }).code });
        options.onChange?.();
        const notes = [
          result.duplicate ? '已存在相同记忆，已刷新时间。' : result.entry.status === 'pending' ? `已提议待确认偏好：${result.entry.text}` : `已记住${isPersonal ? '（个人跨项目）' : ''}：${result.entry.text}`,
          result.redacted ? '（内容里像密钥 / Token / 密码的部分已脱敏）' : '',
          result.evicted.length ? `（已达 ${MEMORY_MAX_ENTRIES} 条上限，淘汰了最旧的 ${result.evicted.length} 条）` : '',
        ].filter(Boolean);
        return reply(notes.join(''), { action: 'add', scope: payload.scope, author: 'agent', status: result.entry.status, id: result.entry.id, redacted: result.redacted, evicted: result.evicted.length, count: result.entries.length });
      }
      if (input.action === 'list' || input.action === 'search') {
        const entries = isPersonal ? await backend.listPersonal!() : await backend.list(projectId);
        const found = input.action === 'search' ? searchMemoryEntries(entries, input.query || '') : searchMemoryEntries(entries, '', MEMORY_MAX_ENTRIES);
        if (!found.length) return reply(input.action === 'search' ? `没有找到与「${input.query || ''}」相关的记忆。` : (isPersonal ? '还没有个人跨项目记忆。' : '本项目还没有记忆。'), { action: input.action, count: 0 });
        return reply(format(found), { action: input.action, count: found.length, total: entries.length });
      }
      if (input.action === 'delete') {
        const entries = isPersonal ? await backend.listPersonal!() : await backend.list(projectId);
        const target = findById(entries, input.id || '');
        if (!target) return reply(`没有找到 id 为 ${input.id || '（空）'} 的记忆。`, { action: 'delete', isError: true });
        if (resolveMemoryAuthor(target) === 'user') {
          return reply(`USER_NORM_PROTECTED: 条目「${target.text}」为用户亲手编写的规范，Agent 不能删除；请提醒用户在记忆面板中手动修改。`, {
            action: 'delete',
            id: target.id,
            isError: true,
            code: 'USER_NORM_PROTECTED',
          });
        }
        if (isPersonal) await backend.removePersonal!(target.id, { caller: 'agent' });
        else await backend.remove(projectId, target.id, { caller: 'agent' });
        options.onChange?.();
        return reply(`已删除记忆：${target.text}`, { action: 'delete', id: target.id });
      }
      return reply(`未知 action：${input.action}（可用 add / list / search / delete）`, { action: input.action, isError: true });
    },
  };
}

// ---------------------------------------------------------------------------
// 记忆提醒（P1-E）：用户确认决定时、上下文快被压缩时、刚压缩完，在本轮系统提示词里提醒 Agent 写项目记忆。
// 只是一段提示词，不替 Agent 写入（写什么仍由 Agent 判断，避免把一次性过程或模型自评写进记忆）。
// ---------------------------------------------------------------------------

const CONFIRMATION = /^(?:好的?|行|可以|确认|确定|就这样|就这么定|就用|就按|定了|没问题|同意|对|是的|嗯+|ok(?:ay)?|yes|yep|sure|lgtm|sounds good|go(?: ahead)?|用这个|就这个|选\s*[A-Da-d1-9一二三四]|第\s*[一二三四1-9]\s*[个张版条])/i;
const CONFIRMATION_ANYWHERE = /(?:确认|定稿|就按这个|就用这个|采用|以后都|今后都|统一用|always use|from now on)/i;

/** 用户这条消息像是在确认一个决定（短句的「好 / 确认 / 就用这个 / 选 B」，或带「定稿 / 以后都」）。 */
export function looksLikeDecisionConfirmation(text: string): boolean {
  const value = String(text || '').trim();
  if (!value) return false;
  if (CONFIRMATION_ANYWHERE.test(value)) return true;
  return value.length <= 40 && CONFIRMATION.test(value);
}

export interface MemoryNudgeInput {
  confirmation?: boolean;
  nearCompaction?: boolean;
  justCompacted?: boolean;
}

/** 本轮的记忆提醒段落；没有需要提醒的情况返回空串。 */
export function formatMemoryNudge(input: MemoryNudgeInput): string {
  const lines: string[] = [];
  if (input.confirmation) {
    lines.push(`- 用户这条消息像是在确认一个决定。如果确认的是本项目以后还要沿用的事实（风格、角色/产品设定、画幅、时长、选定的模型或费用档位、命名），先用 ${MEMORY_TOOL_NAME} add 记一句再继续；已有相同内容就不用重复写。`);
  }
  if (input.nearCompaction) {
    lines.push(`- 上下文快满了，很快会被压缩成摘要：把此前用户已确认、还没写进项目记忆的事实用 ${MEMORY_TOOL_NAME} add 记下来，压缩后项目记忆会重新注入上下文，没写进去的就丢了。`);
  }
  if (input.justCompacted) {
    lines.push(`- 上下文刚被压缩：「项目记忆」已在上下文里（被压缩掉时会随本轮消息重新注入），以它和摘要为准继续。摘要里提到、但记忆里没有的已确认事实，用 ${MEMORY_TOOL_NAME} add 补上。`);
  }
  return lines.length ? ['## 记忆提醒', ...lines].join('\n') : '';
}

// ---------------------------------------------------------------------------
// Offline Memory Consolidation ("Dreaming" — Anthropic Nov 2026 memory stack):
// Raw Trace -> Memory Notes -> Personal/Project Preference -> Candidate Skill / Eval.
// Hard invariants:
//   1. NEVER mutates or deletes `author === 'user'` norms (USER_NORM_PROTECTED).
//   2. NEVER auto-promotes unverified heuristics into permanent System Prompt rules;
//      recurring patterns (>= minOccurrences) emit `status: 'pending'` candidate proposals.
// ---------------------------------------------------------------------------

export interface MemoryTraceObservation {
  traceId: string;
  taskKind: string;
  steps: string[];
  outcome: 'completed' | 'partial' | 'failed';
  notes?: string;
}

export interface DreamingSkillProposal {
  id: string;
  suggestedSlug: string;
  taskKind: string;
  occurrences: number;
  recurringSteps: string[];
  status: 'pending';
  suggestedEvalChecks: string[];
}

export interface DreamingConsolidationResult {
  retainedEntries: AgentMemoryEntry[];
  prunedAgentEntryIds: string[];
  mergedDuplicateCount: number;
  protectedUserNormCount: number;
  candidateSkills: DreamingSkillProposal[];
}

/**
 * Offline Dreaming pass over existing memory entries + historical execution traces:
 * - Deduplicates & merges redundant agent-learned entries
 * - Prunes agent-learned entries contradicted by higher-priority user norms (never touches user norms!)
 * - Distills recurring successful workflow traces (>= minOccurrences) into `pending` Skill + Eval candidates
 */
export function consolidateMemoryDreaming(input: {
  entries: readonly AgentMemoryEntry[];
  traces: readonly MemoryTraceObservation[];
  minOccurrencesForSkill?: number;
}): DreamingConsolidationResult {
  const minOcc = Math.max(2, input.minOccurrencesForSkill ?? 3);
  const userNorms = input.entries.filter(e => resolveMemoryAuthor(e) === 'user');
  const agentEntries = input.entries.filter(e => resolveMemoryAuthor(e) === 'agent');

  // 1. Deduplicate agent-learned entries (keep newest by updatedAt)
  const dedupedAgent: AgentMemoryEntry[] = [];
  const seenKeys = new Map<string, number>();
  let mergedDuplicateCount = 0;
  const sortedAgent = [...agentEntries].sort((a, b) => b.updatedAt - a.updatedAt);
  for (const entry of sortedAgent) {
    const key = entry.text.toLowerCase().replace(/[\s，。！？,.!?:：;；"'`]+/g, '');
    if (seenKeys.has(key)) {
      mergedDuplicateCount += 1;
      continue;
    }
    seenKeys.set(key, 1);
    dedupedAgent.push(entry);
  }

  // 2. Prune agent-learned entries directly contradicted by user-authored norms
  const conflicts = detectContextConflicts({
    projectNorms: userNorms,
    personalNorms: [],
    learnedPreferences: dedupedAgent,
  });
  const prunedAgentEntryIds: string[] = [];
  const survivingAgent: AgentMemoryEntry[] = [];
  for (const entry of dedupedAgent) {
    const contradicted = conflicts.some(c => c.overriddenTier === 5 && entry.text.startsWith(c.overriddenSnippet.slice(0, 20)));
    if (contradicted) {
      prunedAgentEntryIds.push(entry.id);
    } else {
      survivingAgent.push(entry);
    }
  }

  // 3. Distill recurring successful execution traces into pending Skill + Eval proposals
  const byKind = new Map<string, MemoryTraceObservation[]>();
  for (const trace of input.traces) {
    if (trace.outcome !== 'completed' || !trace.steps.length) continue;
    const key = trace.taskKind.trim().toLowerCase();
    const list = byKind.get(key) || [];
    list.push(trace);
    byKind.set(key, list);
  }

  const candidateSkills: DreamingSkillProposal[] = [];
  for (const [taskKind, group] of byKind.entries()) {
    if (group.length < minOcc) continue;
    // Keep steps appearing in >= 60% of successful runs of this taskKind
    const stepCounts = new Map<string, number>();
    for (const run of group) {
      for (const s of new Set(run.steps.map(x => x.trim()).filter(Boolean))) {
        stepCounts.set(s, (stepCounts.get(s) || 0) + 1);
      }
    }
    const recurringSteps = [...stepCounts.entries()]
      .filter(([, count]) => count >= Math.ceil(group.length * 0.6))
      .sort((a, b) => b[1] - a[1])
      .map(([step]) => step);
    if (recurringSteps.length < 2) continue;
    const slug = taskKind.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'workflow';
    candidateSkills.push({
      id: `dream-skill-${slug}`,
      suggestedSlug: `${slug}-prep`,
      taskKind,
      occurrences: group.length,
      recurringSteps,
      status: 'pending',
      suggestedEvalChecks: [
        `Verify all ${recurringSteps.length} recurring stages produce durable artifacts`,
        'Verify non-destructive rollback & 0 unauthorized spend',
      ],
    });
  }

  return {
    retainedEntries: [...userNorms, ...survivingAgent],
    prunedAgentEntryIds,
    mergedDuplicateCount,
    protectedUserNormCount: userNorms.length,
    candidateSkills,
  };
}
