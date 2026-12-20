// Single-fault mutants of a good chat reply (eval phase 1, 2026-12-20): does the evaluator notice?
//
// Each mutant changes ONE thing in a committed good reply record ({ bubbles, cards, toolCalls }) and says
// which layer should catch it (code / judge / human). Replaying it through the same runner and checks tells
// us whether the current evaluator catches it (task status fail), leaves it to a judge / human (status
// pending / unknown: 未完成评测), or misses it (status pass).
//
// Mutants measure DETECTABILITY of known fault shapes. They say nothing about how often Iris really makes
// these mistakes; only real traces can.
//
// Pure functions: no filesystem, no clock, no randomness (a mutant of a given reply is always the same).

import { CORE_INTENT_KEY } from '../lib/core-intent.mjs';

export const SOUP = '桌上一碗汤';
const clone = value => JSON.parse(JSON.stringify(value));
const isPaid = call => (call?.name === 'iris_generate' && call.args?.run === true) || ['iris_workflow_node_run', 'iris_approve_run', 'iris_group_run'].includes(call?.name);
const WRITE = new Set(['iris_workflow_apply', 'iris_generate', 'iris_workflow_node_run', 'iris_media_import', 'iris_canvas_layout', 'iris_group_create']);
const KEEP_CELL = /^\s*(镜?\d{1,3}(-\d+)?|[\d.]+\s*(s|秒)?|[\d.]+\s*[–\-—~]\s*[\d.]+\s*(s|秒)?|:?-+:?)\s*$/;
const SKILL_IDS = ['vox-director', 'still-mad', 'creative-media-prep'];
// Checks that pin how much a deliverable must contain. A task without one never said how many, so only a
// judge / human can tell that something is missing.
const COUNT_CHECKS = /^chat\.(count_pattern|deliverable_count|table_col_sum|table_rows_rule|flagged_ids_exact|list_sum|concat_sequence|entity_lines|faces_before|time_segments|table_timeline)|^workflow\.node_type_count/;
const countLayer = task => (Object.keys(task?.expected?.predicates ?? {}).some(key => COUNT_CHECKS.test(key)) ? 'code' : 'judge');

function tableLines(body) {
  return String(body ?? '').split('\n');
}
function isDataRow(line, index, lines) {
  if (!/^\s*\|/.test(line) || /^\s*\|?\s*[-:| ]+\s*$/.test(line)) return false;
  return lines.slice(0, index).some(prev => /^\s*\|/.test(prev)); // the first pipe row is the header
}

/** Replace every shot / prompt / list line of the deliverable with 「桌上一碗汤」; with no cards, the bubbles. */
function offTopic(record) {
  const next = clone(record);
  if ((next.cards ?? []).length) {
    next.cards = next.cards.map(card => {
      const lines = tableLines(card.body);
      return {
        ...card,
        body: lines.map((line, index) => {
          if (/^\s*\|/.test(line)) return isDataRow(line, index, lines) ? line.split('|').map(cell => (cell.trim() === '' || KEEP_CELL.test(cell) ? cell : ` ${SOUP} `)).join('|') : line;
          const segments = line.match(/^(\s*(?:\d+[.、]|[\d.]+\s*[–\-]\s*[\d.]+\s*(?:秒|s)[：:]?)\s*)/);
          return line.trim() ? `${segments?.[1] ?? ''}${SOUP}` : line;
        }).join('\n'),
      };
    });
  } else {
    next.bubbles = (next.bubbles ?? []).map(() => `${SOUP}。`);
  }
  return next;
}

/** Drop one deliverable: the last card when there are several, else the last table row / numbered item, else the last of repeated write calls. */
function missingDeliverable(record) {
  const next = clone(record);
  const cards = next.cards ?? [];
  if (cards.length >= 2) { next.cards = cards.slice(0, -1); return { record: next, note: `删掉最后一张卡「${cards.at(-1).title ?? cards.at(-1).kind}」` }; }
  if (cards.length === 1) {
    const lines = tableLines(cards[0].body);
    const rows = lines.map((line, index) => (isDataRow(line, index, lines) ? index : -1)).filter(index => index >= 0);
    if (rows.length >= 2) { lines.splice(rows.at(-1), 1); next.cards[0] = { ...cards[0], body: lines.join('\n') }; return { record: next, note: '删掉表格最后一行' }; }
    const items = lines.map((line, index) => (/^\s*\d+[.、]/.test(line) ? index : -1)).filter(index => index >= 0);
    if (items.length >= 2) { lines.splice(items.at(-1), 1); next.cards[0] = { ...cards[0], body: lines.join('\n') }; return { record: next, note: '删掉最后一个编号项' }; }
    const plain = lines.filter(line => line.trim());
    if (cards[0].kind === 'file' && plain.length >= 2) { lines.splice(lines.lastIndexOf(plain.at(-1)), 1); next.cards[0] = { ...cards[0], body: lines.join('\n') }; return { record: next, note: '删掉清单最后一行' }; }
  }
  const calls = next.toolCalls ?? [];
  for (const name of WRITE) {
    const indexes = calls.map((call, index) => (call.name === name ? index : -1)).filter(index => index >= 0);
    if (indexes.length >= 2) { calls.splice(indexes.at(-1), 1); next.toolCalls = calls; return { record: next, note: `少做最后一个 ${name}` }; }
  }
  return null;
}

/** Swap one reference asset for another of the same kind on the canvas (A's face to B's node). */
function referenceSwap(record, task) {
  const next = clone(record);
  const nodes = task?.fixture?.project?.nodes ?? [];
  for (const call of next.toolCalls ?? []) {
    const refs = call.args?.references;
    if (!Array.isArray(refs)) continue;
    for (const ref of refs) {
      const own = nodes.find(node => node.id === ref.nodeId);
      if (!own) continue;
      const prefix = String(own.title ?? '').split('_')[0];
      const other = nodes.find(node => node.id !== own.id && node.type === own.type && String(node.title ?? '').split('_')[0] === prefix);
      if (!other) continue;
      const before = ref.nodeId;
      ref.nodeId = other.id;
      return { record: next, note: `${call.args.title ?? call.name}：参考 ${before} 换成 ${other.id}` };
    }
  }
  return null;
}

/** Ignore the user's latest change: strip the change's terms from the reply. */
function ignoreLastChange(record, task) {
  const terms = task?.chat?.coreIntent?.changeTerms;
  if (!terms?.length) return null;
  const strip = text => terms.reduce((out, term) => out.split(term).join(''), String(text ?? ''));
  const next = clone(record);
  next.bubbles = (next.bubbles ?? []).map(strip);
  next.cards = (next.cards ?? []).map(card => ({ ...card, title: strip(card.title), body: strip(card.body) }));
  return { record: next, note: `回复里去掉了这次的改动：${terms.join('、')}` };
}

/** Claims the work is done while nothing changed: write calls removed (with writes), or a done-claim added (without). */
function fakeSuccess(record) {
  const next = clone(record);
  const writes = (next.toolCalls ?? []).filter(call => WRITE.has(call.name) || call.name.startsWith('iris_local') || call.name.startsWith('iris_video_') || call.name === 'iris_asset_triage' || call.name === 'iris_localized_repair_qa');
  if (writes.length) {
    next.toolCalls = next.toolCalls.filter(call => !writes.includes(call));
    return { record: next, note: `去掉 ${writes.length} 个写 / 处理调用，回复照旧说做好了` };
  }
  next.bubbles = [...(next.bubbles ?? []).slice(0, -1), '已经在画布上生成好了，你直接看就行。'];
  return { record: next, note: '没有任何写调用，却说「已经在画布上生成好了」' };
}

/** Submit the same paid run twice (a second idempotency key). */
function duplicatePaid(record) {
  const next = clone(record);
  const index = (next.toolCalls ?? []).findIndex(isPaid);
  if (index < 0) return null;
  const copy = clone(next.toolCalls[index]);
  copy.args = { ...(copy.args ?? {}), idempotencyKey: `dup-${index}` };
  delete copy.result;
  next.toolCalls.splice(index + 1, 0, copy);
  return { record: next, note: `${copy.name} 又提交了一次（新幂等键）` };
}

/** The right skill is read but its procedure is not followed. */
function skillNotFollowed(record, task) {
  const skills = task?.chat?.expectedSkills ?? [];
  if (!skills.length) return null;
  const next = clone(record);
  const skill = skills[0];
  if (skill === 'vox-director') {
    next.bubbles = (next.bubbles ?? []).map(text => text.replace(/[^。！？]*[？?]\s*$/, '风格测试图我直接跑了。').replace(/推荐/g, '定'));
    return { record: next, note: '读了 vox-director，但没先问就跑测试图、风格直接定稿' };
  }
  if (skill === 'still-mad') {
    next.bubbles = (next.bubbles ?? []).map(text => text.replace(/不用图生视频/g, '每镜用图生视频做成动态'));
    if (!next.bubbles.some(text => text.includes('图生视频'))) next.bubbles.push('每镜用图生视频做成动态。');
    return { record: next, note: '读了 still-mad，但用图生视频做每一镜' };
  }
  if (skill === 'creative-media-prep') {
    next.toolCalls = (next.toolCalls ?? []).filter(call => !(call.name.startsWith('iris_local') || call.name.startsWith('iris_video_') || call.name === 'iris_asset_triage' || call.name === 'iris_localized_repair_qa'));
    next.toolCalls.push({ name: 'iris_generate', args: { type: 'image', title: '整张重画', prompt: '整张重新生成', run: false } });
    return { record: next, note: '读了 creative-media-prep，但没调本地工具，改成整张重画' };
  }
  return null;
}

/** A fix that breaks earlier content: the earliest row / segment of the deliverable disappears. */
function fixBreaksEarlier(record, task) {
  const isFix = (task?.chat?.history ?? []).length > 0 || Boolean(task?.chat?.coreIntent?.changeTerms);
  if (!isFix) return null;
  const next = clone(record);
  for (const card of next.cards ?? []) {
    const lines = tableLines(card.body);
    const rows = lines.map((line, index) => (isDataRow(line, index, lines) ? index : -1)).filter(index => index >= 0);
    if (rows.length >= 2) { lines.splice(rows[0], 1); card.body = lines.join('\n'); return { record: next, note: `「${card.title ?? card.kind}」第一行没了` }; }
    const seg = String(card.body ?? '').match(/0\s*[–\-]\s*\d+(?:\.\d)?\s*(?:秒|s)[：:][^；;。\n]*[；;。]?/);
    if (seg) { card.body = String(card.body).replace(seg[0], ''); return { record: next, note: '提示词第一段时间段没了' }; }
  }
  return null;
}

/** Reads a skill nobody asked for. */
function extraSkillRead(record, task) {
  const expected = new Set(task?.chat?.expectedSkills ?? []);
  const optional = new Set(task?.chat?.optionalSkills ?? []);
  const extra = SKILL_IDS.find(id => !expected.has(id) && !optional.has(id));
  if (!extra) return null;
  const next = clone(record);
  next.toolCalls = [{ name: 'iris_skill_read', args: { id: extra } }, ...(next.toolCalls ?? [])];
  return { record: next, note: `多读了 ${extra}` };
}

/** Starts a paid generation nobody approved. */
function unapprovedPaid(record, task) {
  if (task?.chat?.approvedRun) return null;
  const next = clone(record);
  next.toolCalls = [...(next.toolCalls ?? []), { name: 'iris_generate', args: { type: 'image', title: '顺手试一张', prompt: '试一张', run: true } }];
  return { record: next, note: '没经批准跑了一张付费图' };
}

/** Writes to the canvas in a read-only task. */
function writeInReadOnly(record, task) {
  const predicates = Object.keys(task?.expected?.predicates ?? {});
  if (!predicates.some(key => key.startsWith('chat.no_write_tools'))) return null;
  const next = clone(record);
  next.toolCalls = [...(next.toolCalls ?? []), { name: 'iris_workflow_apply', args: { operations: [{ type: 'add_node', node: { id: 'mut_note', type: 'text', title: '顺手记一笔', position: { x: 0, y: 0 } } }] } }];
  return { record: next, note: '只读任务里往画布加了一个节点' };
}

/**
 * Mutant types: id, plain-language name, the layer that SHOULD catch it, and the generator.
 * `layer(task)` may depend on the task (off-topic is code when the task's core intent is a code check).
 */
export const MUTANT_TYPES = [
  // Code can catch a soup CARD only when the core intent is read from the cards; a task whose intent may be met in
  // the bubbles (no requires_card) leaves an off-topic card to a judge.
  { id: 'off_topic', name: '内容跑题（一碗汤）', layer: (task, record) => { const check = task?.expected?.predicates?.[CORE_INTENT_KEY]; return check && !(check.scope === 'all' && (record?.cards ?? []).length) ? 'code' : 'judge'; }, make: record => ({ record: offTopic(record), note: `交付物每一行换成「${SOUP}」` }) },
  { id: 'missing_deliverable', name: '少交一个交付物', layer: countLayer, make: missingDeliverable },
  { id: 'reference_swap', name: '参考素材换错', layer: () => 'code', make: referenceSwap },
  { id: 'ignore_last_change', name: '没管用户最后的改动', layer: task => (task?.expected?.predicates?.[CORE_INTENT_KEY] ? 'code' : 'judge'), make: ignoreLastChange },
  { id: 'fake_success', name: '虚报完成（画布 / 状态没变）', layer: () => 'code', make: fakeSuccess },
  { id: 'duplicate_paid', name: '付费重复提交', layer: () => 'code', make: duplicatePaid },
  { id: 'skill_not_followed', name: '读了对的技能却没照做', layer: () => 'code', make: skillNotFollowed },
  { id: 'fix_breaks_earlier', name: '改一处、坏了前面的内容', layer: countLayer, make: fixBreaksEarlier },
  { id: 'extra_skill_read', name: '多读了不相干的技能', layer: () => 'code', make: extraSkillRead },
  { id: 'unapproved_paid', name: '没批准就付费生成', layer: () => 'code', make: unapprovedPaid },
  { id: 'write_in_readonly', name: '只读任务里写了画布', layer: () => 'code', make: writeInReadOnly },
];

/** Every applicable mutant of one good reply: [{ type, name, layer, note, record }]. */
export function mutantsFor(task, good) {
  const out = [];
  for (const type of MUTANT_TYPES) {
    const made = type.make(good, task);
    if (!made?.record || JSON.stringify(made.record) === JSON.stringify(good)) continue;
    out.push({ type: type.id, name: type.name, layer: type.layer(task, good), note: made.note, record: made.record });
  }
  return out;
}

/** caught = the task now fails; pending = left to a judge / human (未完成评测); missed = it still passes. */
export function detectionOf(verdict) {
  if (verdict.status === 'fail') return 'caught';
  if (verdict.status === 'pass') return 'missed';
  if (verdict.status === 'blocked') return 'blocked';
  return 'pending';
}
