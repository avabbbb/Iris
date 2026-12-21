// Prefix-cache stability helpers (2026-12-21). A provider's prompt cache matches only up to the first differing
// byte of the request (system, tools, then messages in order); everything after it is billed as uncached input.
// Rule (adapted from MiniMax Code, arXiv 2612.13801 §3.2 / §3.4): when only session state changes between turns
// (memory, attached canvas nodes, installed skills, a bound skill, tool availability) the system prompt and tool
// catalog should stay byte-identical, and the change should arrive as a trailing notice in the new user message.
//
// These helpers are pure; scripts/eval-prefix-cache.mjs replays the real kernel offline and feeds them requests.

import { approxTokens } from './experiment.mjs';

/** The cacheable parts of one chat-completions request body, serialized in the order a provider reads them. */
export function requestParts(body) {
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const system = messages.filter(message => message.role === 'system');
  const rest = messages.filter(message => message.role !== 'system');
  return {
    system: JSON.stringify(system),
    tools: JSON.stringify(body?.tools ?? []),
    messages: rest.map(message => JSON.stringify(message)),
  };
}

/** Index of the first differing character of two strings (null when one is a prefix of the other and equal length). */
export function firstDiffIndex(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) if (a[i] !== b[i]) return i;
  return a.length === b.length ? null : n;
}

/**
 * Compare the request before a change with the request after it. The cached prefix of `after` is whatever it shares
 * with `before` from the first byte: system, then tools, then each earlier message. Returns where the first
 * difference falls, its offset in estimated tokens, and how many tokens after it get re-billed as uncached.
 */
export function comparePrefix(before, after) {
  const a = requestParts(before);
  const b = requestParts(after);
  const systemDiff = firstDiffIndex(a.system, b.system);
  const toolsDiff = firstDiffIndex(a.tools, b.tools);
  // History: every message `before` sent must reappear unchanged at the same position in `after`.
  let historyDiff = null;
  for (let i = 0; i < a.messages.length; i += 1) {
    if (a.messages[i] !== b.messages[i]) { historyDiff = { index: i, char: firstDiffIndex(a.messages[i], b.messages[i] ?? '') }; break; }
  }
  const afterText = b.system + b.tools + b.messages.join('');
  let where = null; let charOffset = null;
  if (systemDiff !== null) { where = 'system'; charOffset = systemDiff; }
  else if (toolsDiff !== null) { where = 'tools'; charOffset = b.system.length + toolsDiff; }
  else if (historyDiff) { where = `history[${historyDiff.index}]`; charOffset = b.system.length + b.tools.length + b.messages.slice(0, historyDiff.index).join('').length + (historyDiff.char ?? 0); }
  const totalTokens = approxTokens(afterText);
  const firstDiffToken = charOffset === null ? null : approxTokens(afterText.slice(0, charOffset));
  return {
    systemIdentical: systemDiff === null,
    toolsIdentical: toolsDiff === null,
    historyStable: historyDiff === null,
    prefixStable: where === null,
    firstDiff: where,
    firstDiffToken,
    systemTokens: approxTokens(b.system),
    toolsTokens: approxTokens(b.tools),
    requestTokens: totalTokens,
    uncachedFromChange: firstDiffToken === null ? 0 : totalTokens - firstDiffToken,
  };
}

/** Whether `needle` shows up in the last user message of a request (the change arrived as a trailing notice). */
export function inTrailingUserMessage(body, needle) {
  const users = (body?.messages ?? []).filter(message => message.role === 'user');
  const last = users.at(-1);
  return Boolean(last) && JSON.stringify(last.content ?? '').includes(needle);
}
