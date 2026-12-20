// Ablation switches for the chat eval (eval phase 1, stage 3, 2026-12-20).
//
// Every switch defaults to the product's behaviour. A switch is `implemented: true` only when it maps to a
// real option of the BrowserAgentKernel the eval drives (scripts/bench/chat-eval-entry.ts); one with no real
// toggle is listed with `implemented: false` and any non-default value is REFUSED — the eval never pretends
// to have run an arm it cannot run.
//
// Set them with CLI flags (scripts/eval-chat.mjs --skills off) or env (CHAT_EVAL_SKILLS=off); an experiment
// config's arm (eval/experiments/*.json) sets them per arm.

export const SWITCHES = {
  skills: {
    values: ['on', 'off', 'given'], default: 'on', implemented: true, flag: 'skills', env: 'CHAT_EVAL_SKILLS',
    label: '技能',
    how: 'on = 产品行为（技能索引进提示词，模型用 iris_skill_read 自己找）；off = 空技能目录（没有索引、读不到）；given = 把这条任务的 expectedSkills 的 SKILL.md 全文直接放进系统提示词，同时关掉检索（不能再读别的）',
  },
  toolLoading: {
    values: ['lazy', 'eager'], default: 'lazy', implemented: true, flag: 'tool-loading', env: 'CHAT_EVAL_TOOL_LOADING',
    label: '工具加载',
    how: 'lazy = 产品行为（首轮核心工具，其余经 iris_tools_load 展开）；eager = 一次全给',
  },
  memory: {
    values: ['on', 'off'], default: 'on', implemented: true, flag: 'memory', env: 'CHAT_EVAL_MEMORY',
    label: '记忆',
    how: '内核选项 memory: null（产品界面没有这个开关）。评测里记忆库每次都是空的，所以 on / off 只差 iris_memory 工具和记忆说明，测不到「记住了什么」',
  },
  compaction: {
    values: ['on', 'off'], default: 'on', implemented: true, flag: 'compaction', env: 'CHAT_EVAL_COMPACTION',
    label: '上下文压缩',
    how: '内核选项 compaction.enabled = false。单轮任务很少到压缩阈值，长对话任务才看得出差别',
  },
  toolFeedback: {
    values: ['structured', 'plain'], default: 'structured', implemented: false, flag: 'tool-feedback', env: 'CHAT_EVAL_TOOL_FEEDBACK',
    label: '结构化工具反馈',
    how: '未实现：产品里工具结果总是工具返回的 JSON，没有可以关掉的开关；要测得先在产品里做出这个开关',
  },
};

export const DEFAULT_SWITCHES = Object.fromEntries(Object.entries(SWITCHES).map(([key, spec]) => [key, spec.default]));

/**
 * Resolve switches from (in order) an explicit object, CLI args and env. Returns { switches, errors }:
 * unknown values and non-default values of unimplemented switches are errors (the caller must not run).
 */
export function resolveSwitches({ explicit = {}, args = {}, env = {} } = {}) {
  const switches = {};
  const errors = [];
  for (const [key, spec] of Object.entries(SWITCHES)) {
    const raw = explicit[key] ?? args[spec.flag] ?? env[spec.env];
    const value = raw === undefined || raw === null || raw === '' || raw === 'true' ? spec.default : String(raw);
    if (!spec.values.includes(value)) { errors.push(`${spec.flag}: unknown value ${value} (${spec.values.join(' | ')})`); continue; }
    if (!spec.implemented && value !== spec.default) { errors.push(`${spec.flag}=${value}: not implemented (${spec.how})`); continue; }
    switches[key] = value;
  }
  return { switches, errors };
}

/** Switches that differ from the product's defaults, e.g. { skills: 'off' } (empty = product behaviour). */
export function nonDefault(switches = {}) {
  return Object.fromEntries(Object.entries(switches).filter(([key, value]) => SWITCHES[key] && value !== SWITCHES[key].default));
}

/** Plain-language description of an arm, e.g. 「技能 off · 工具加载 eager」 or 「产品默认」. */
export function describeSwitches(switches = {}) {
  const diff = nonDefault(switches);
  return Object.keys(diff).length ? Object.entries(diff).map(([key, value]) => `${SWITCHES[key].label} ${value}`).join(' · ') : '产品默认';
}
