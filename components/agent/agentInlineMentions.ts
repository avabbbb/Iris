// Agent 输入框的行内 @引用（对齐 Prompt Bar）：在 @ 菜单里选中一项时，既把它加进引用上下文（chip），
// 又在光标处写入「@名称 」，用户可以直接写「@图片1 干了…」。输入框是纯文本 textarea，
// 所以「@名称」就是 token：Backspace 一次删整个 token（与 Prompt Bar 的 mention 原子节点一致），
// token 从正文里消失时，经由它加入的引用也随之移除（Prompt Bar 里删掉 chip 即取消引用）。
// 发送时正文保留「@名称」，「引用上下文」里同名的 `- @名称（nodeId=…）` 让模型把两者对上。

/** 同名对象加序号区分（图片 → 图片1 / 图片2，与 Prompt Bar 的 图片1 风格一致），保证 @名称 在正文里唯一可解析。 */
export function disambiguateLabels<T extends { label: string }>(items: readonly T[]): T[] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.label, (counts.get(item.label) || 0) + 1);
  const used = new Set(items.filter(item => counts.get(item.label) === 1).map(item => item.label));
  const next = new Map<string, number>();
  return items.map(item => {
    if (counts.get(item.label) === 1) return item;
    let index = next.get(item.label) || 0;
    let label = '';
    do {
      index += 1;
      label = `${item.label}${index}`;
    } while (used.has(label));
    next.set(item.label, index);
    used.add(label);
    return { ...item, label };
  });
}

/** 光标前正在输入的 @查询：返回 @ 的位置与查询词；没有则 null。 */
export function mentionQueryBeforeCaret(text: string, caret: number = text.length): { start: number; query: string } | null {
  const before = text.slice(0, Math.max(0, Math.min(caret, text.length)));
  const match = before.match(/@([^@\s]*)$/);
  if (!match || match.index === undefined) return null;
  return { start: match.index, query: match[1] };
}

/** 用「@名称 」替换 [start, end) 的 @查询；后面已经是空白时不再补空格。返回新文本与光标位置。 */
export function insertMentionToken(text: string, start: number, end: number, label: string): { text: string; caret: number } {
  const after = text.slice(end);
  const token = `@${label}${after && /^\s/.test(after) ? '' : ' '}`;
  return { text: text.slice(0, start) + token + after, caret: start + token.length };
}

/** 正文里是否还有这个 token（@名称 后面不能紧跟成另一个更长的已知名称，如 @图片1 与 @图片10）。 */
export function hasMentionToken(text: string, label: string, knownLabels: readonly string[] = []): boolean {
  return tokenPositions(text, label, knownLabels).length > 0;
}

/** 光标正好在某个「@名称」（或其后一个空格）之后时，返回要整体删掉的区间（Backspace 原子删除）。 */
export function mentionTokenBeforeCaret(text: string, caret: number, labels: readonly string[]): { start: number; end: number } | null {
  const before = text.slice(0, caret);
  // 最长优先：@图片10 不能被当成 @图片1 + "0"。
  const sorted = [...new Set(labels.filter(Boolean))].sort((a, b) => b.length - a.length);
  for (const label of sorted) {
    const token = `@${label}`;
    if (before.endsWith(token)) return { start: caret - token.length, end: caret };
  }
  return null;
}

/** 正文里每个真正属于 label 的「@名称」出现位置（跳过被更长已知名称遮住的，如 @图片10 里的 @图片1）。 */
function tokenPositions(text: string, label: string, knownLabels: readonly string[]): number[] {
  const token = `@${label}`;
  const longer = knownLabels.filter(other => other !== label && other.startsWith(label));
  const out: number[] = [];
  let index = text.indexOf(token);
  while (index >= 0) {
    if (!longer.some(other => text.startsWith(`@${other}`, index))) out.push(index);
    index = text.indexOf(token, index + token.length);
  }
  return out;
}

/** 把正文里所有「@旧名」换成「@新名」（替换引用时用）。 */
export function renameMentionToken(text: string, from: string, to: string, knownLabels: readonly string[] = []): string {
  let out = text;
  for (const index of tokenPositions(text, from, knownLabels).reverse()) out = out.slice(0, index) + `@${to}` + out.slice(index + from.length + 1);
  return out;
}

/** 移除正文里所有「@名称」token（连同其后一个空格）。 */
export function removeMentionToken(text: string, label: string, knownLabels: readonly string[] = []): string {
  let out = text;
  for (const index of tokenPositions(text, label, knownLabels).reverse()) {
    let end = index + label.length + 1;
    if (out[end] === ' ') end += 1;
    out = out.slice(0, index) + out.slice(end);
  }
  return out;
}

/**
 * 通用插入：用 insertion（「@名称 」或「使用 @名称 技能 」）替换 [start, end)；后面已是空白时去掉末尾空格。
 * stripLabels 里的旧 token 先从两侧正文去掉（例如换一个技能时去掉上一个技能的 @token），光标位置随之修正。
 */
export function insertMentionText(
  text: string,
  start: number,
  end: number,
  insertion: string,
  stripLabels: readonly string[] = [],
  knownLabels: readonly string[] = [],
): { text: string; caret: number } {
  let before = text.slice(0, start);
  let after = text.slice(end);
  for (const label of stripLabels) {
    before = removeMentionToken(before, label, knownLabels);
    after = removeMentionToken(after, label, knownLabels);
  }
  const piece = after && /^\s/.test(after) ? insertion.replace(/\s+$/, '') : /\s$/.test(insertion) ? insertion : `${insertion} `;
  return { text: before + piece + after, caret: before.length + piece.length };
}

/** 附件 / 本地文件的 token 名：与已有名字重名时加 (2)、(3)…，保证正文里的 @名称 唯一。 */
export function uniqueMentionLabel(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base = name.trim() || 'file';
  if (!used.has(base)) return base;
  let index = 2;
  while (used.has(`${base}(${index})`)) index += 1;
  return `${base}(${index})`;
}

/**
 * 正文里出现的 @token 对应的项（如 @ 选中的技能），按 token 在正文里第一次出现的顺序、按 key 去重
 * （对齐 oh-my-pi #12535：草稿里每个 /skill:<name> 都生效，按草稿顺序，重复的只算一次）。
 * 正文里已删掉 token 的项不返回。
 */
export function mentionsInTextOrder<T extends { label: string }>(text: string, items: readonly T[], knownLabels: readonly string[] = [], key: (item: T) => string = item => item.label): T[] {
  const found = items
    .map(item => ({ item, at: tokenPositions(text, item.label, knownLabels)[0] ?? -1 }))
    .filter(entry => entry.at >= 0)
    .sort((a, b) => a.at - b.at);
  const seen = new Set<string>();
  const out: T[] = [];
  for (const { item } of found) {
    const id = key(item);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(item);
  }
  return out;
}
