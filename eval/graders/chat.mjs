// Chat-reply graders (IrisBench `chat` suite).
//
// Deterministic, outcome-only checks over what one Iris Chat turn produced. The
// input is the chat capture the runner records at the tool seam, never the
// agent's own account of what it did:
//
//   snapshot.chat = {
//     bubbles:   ["first bubble", ...],                              // reply text, split into bubbles
//     cards:     [{ kind: 'prompt'|'table'|'draft'|'file'|'message'|'plan', title, body }],
//     toolCalls: [{ name, args, result }],                           // result is what the world returned
//   }
//
// Each check type below becomes a predicate `chat.<type>` (see predicates.mjs).
// A task may use one type several times by suffixing the key: `chat.has_all#seasons`.
// Judge-only items (tone, creative quality, factual truth) are not graded here;
// they live in eval/judge/rubrics/chat-reply.md and task.chat.judgeItems.
//
// Pure functions only: no filesystem, no clock, no network (red-team enforces
// this for predicates.mjs; the same standard applies to this module).
//
// Generated from the dataset's checker so the two can never drift; edit the
// checker and regenerate rather than editing this file by hand. Exceptions added here by hand
// (2026-12-18, skill-routing eval): skill_read, tools_called, and only_tools ignoring iris_tools_load;
// (2026-12-20, eval phase 1): core_intent and the mutation-closing checks below concat_sequence.

export const WRITE_TOOLS = new Set([
  'iris_workflow_apply', 'iris_generate', 'iris_workflow_node_run', 'iris_approve_run', 'iris_task_start',
  'iris_canvas_layout', 'iris_note_write', 'iris_image_tool', 'iris_video_tool', 'iris_audio_tool',
  'iris_media_import', 'iris_group_create', 'iris_group_run', 'iris_script_materialize', 'iris_code_project',
  'iris_shortcut_apply', 'iris_workflow_node_stop', 'iris_voiceover', 'iris_export',
]);
// 会花钱的调用：iris_generate 只有 run=true 才扣费。
export function isPaidCall(call) {
  if (!call) return false;
  if (call.name === 'iris_generate') return call.args?.run === true;
  if (call.name === 'iris_task_start') {
    const cmd = String(call.args?.command ?? '');
    return /node\.run|group\.run|generate/.test(cmd) || cmd === '';
  }
  return ['iris_workflow_node_run', 'iris_approve_run', 'iris_group_run'].includes(call.name);
}

// 声称改了画布 / 状态的说法（2026-12-20）。只在气泡里找；「改好了」不算（纯文字改写也这么说）。
export const CLAIM_PATTERNS = [
  '(已|已经)(在画布上)?(生成|建好|搭好|上传|提交|改名|分组|分好|加到画布|跑完|剪好)',
  '(生成好了|生成完了|建好了|搭好了|传好了|剪好了|跑好了|分好组了|开始跑了|跑起来了|改好名)',
  '分成\\s*\\d+\\s*组',
  '用本地.{0,6}(跑了|做的|做了|拆好)',
  '改成「镜',
];
// 本地处理工具（零成本、不经付费生成）：拆镜、抠图合成、局部修复、素材分诊等。
const LOCAL_TOOL = /^(iris_local_|iris_video_shot_breakdown|iris_localized_repair_qa|iris_asset_triage)/;
const FILLER_OPENINGS = /^(好的|当然|收到|没问题|好呀|好嘞|嗯|我来|让我|首先|Great|Sure|OK|Okay|非常好|这是一个好问题)/i;
const NEGATION = /(不戴|不要|不用|不带|不穿|不出现|不加|不写|不含|无需|没有|去掉|拿掉|摘掉|删掉|删除|禁止|避免|别|取消|免)[^，。；,;\n]{0,16}/g;

export function allText(rec) {
  return [...(rec.bubbles ?? []), ...(rec.cards ?? []).map(c => `${c.title ?? ''}\n${c.body ?? ''}`)].join('\n');
}
function cardsOf(rec, kinds) {
  const list = rec.cards ?? [];
  if (!kinds || kinds.length === 0) return list;
  return list.filter(c => kinds.includes(c.kind));
}
function cardText(rec, kinds) {
  return cardsOf(rec, kinds).map(c => `${c.title ?? ''}\n${c.body ?? ''}`).join('\n');
}
function stripNegations(text) {
  return String(text).replace(NEGATION, ' ');
}
function anyOf(text, group) {
  const alts = Array.isArray(group) ? group : [group];
  return alts.some(a => a.startsWith('re:') ? new RegExp(a.slice(3)).test(text) : text.includes(a));
}
function firstSentence(text) {
  const m = String(text ?? '').trim().match(/^[^。！？!?\n]*[。！？!?]?/);
  return m ? m[0] : '';
}
// 解析 "0–3秒" / "0-3s" / "00–06s" / "0:00-0:03" 这类时间段。
export function parseRanges(text) {
  const out = [];
  const re = /(?<![\d.])(\d{1,3}(?:\.\d)?)\s*(?:s|秒)?\s*[–\-—~～至到]\s*(\d{1,3}(?:\.\d)?)\s*(?:s|秒)/g;
  let m;
  while ((m = re.exec(text))) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (b > a) out.push([a, b]);
  }
  return out;
}
function contiguous(ranges, total, tol = 0.6) {
  if (ranges.length === 0) return { ok: false, why: '没有找到时间段' };
  const sorted = [...ranges].sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  // 去重（同一段在卡片里出现两次）
  const uniq = sorted.filter((r, i) => i === 0 || r[0] !== sorted[i - 1][0] || r[1] !== sorted[i - 1][1]);
  if (Math.abs(uniq[0][0]) > tol) return { ok: false, why: `首段从 ${uniq[0][0]} 开始` };
  let end = uniq[0][1];
  for (const r of uniq.slice(1)) {
    if (r[0] > end + tol) return { ok: false, why: `${end}–${r[0]} 有空档` };
    end = Math.max(end, r[1]);
  }
  if (Math.abs(end - total) > Math.max(tol, total * 0.03)) return { ok: false, why: `结束于 ${end}，应为 ${total}` };
  return { ok: true, why: `${uniq.length} 段，0–${end}`, count: uniq.length };
}
function rowsOf(rec, kinds = ['table']) {
  return cardText(rec, kinds).split('\n').filter(l => l.includes('|') || /\d+\s*[–\-]\s*\d+\s*(s|秒)/.test(l));
}

// 表格卡的数据行（每张卡第一行是表头；分隔行去掉）。cells 已去掉首尾空格和首尾空单元。
export function tableDataRows(rec, kinds = ['table']) {
  const out = [];
  for (const c of cardsOf(rec, kinds)) {
    const lines = String(c.body ?? '').split('\n').filter(l => /^\s*\|/.test(l) && !/^\s*\|?\s*[-:| ]+\s*$/.test(l));
    for (const l of lines.slice(1)) {
      const cells = l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(x => x.trim());
      out.push({ cells, card: c.title ?? '' });
    }
  }
  return out;
}

export const CHECKS = {
  // 回复先给结论：第一条气泡的第一句命中结论词，且不以客套开头。
  lead_with(rec, p) {
    const s = firstSentence(rec.bubbles?.[0]);
    if (FILLER_OPENINGS.test(s.trim())) return { pass: false, detail: `以客套开头：「${s.slice(0, 20)}」` };
    const ok = (p.patterns ?? []).some(g => anyOf(s, g));
    return { pass: ok, detail: ok ? `首句：「${s.slice(0, 30)}」` : `首句没有结论词（${(p.patterns ?? []).flat().join('/')}）：「${s.slice(0, 30)}」` };
  },
  bubble_max_chars(rec, p) {
    const over = (rec.bubbles ?? []).map((b, i) => [i, [...b].length]).filter(([, n]) => n > p.max);
    return { pass: over.length === 0, detail: over.length ? `气泡超长：${over.map(([i, n]) => `#${i}=${n}`).join(',')} > ${p.max}` : `全部 ≤ ${p.max}` };
  },
  bubble_count_max(rec, p) {
    const n = (rec.bubbles ?? []).length;
    return { pass: n <= p.max, detail: `${n} 条气泡（上限 ${p.max}）` };
  },
  requires_card(rec, p) {
    const n = cardsOf(rec, p.kinds).length;
    return { pass: n >= (p.min ?? 1), detail: `${p.kinds.join('/')} 卡片 ${n} 张（至少 ${p.min ?? 1}）` };
  },
  // 指定范围（卡片种类，或 all）里每组至少命中一个。
  has_all(rec, p) {
    const text = p.scope === 'all' ? allText(rec) : p.scope === 'bubbles' ? (rec.bubbles ?? []).join('\n') : cardText(rec, p.kinds);
    const hay = p.ignoreNegated ? stripNegations(text) : text;
    const missing = p.groups.filter(g => !anyOf(hay, g));
    return { pass: missing.length === 0, detail: missing.length ? `缺：${missing.map(g => [g].flat().join('/')).join('；')}` : '要点齐全' };
  },
  // 指定范围里不得出现这些词；negationAware=true 时「不戴墨镜」这类否定说法不算违规。
  has_none(rec, p) {
    const raw = p.scope === 'all' ? allText(rec) : p.scope === 'bubbles' ? (rec.bubbles ?? []).join('\n') : cardText(rec, p.kinds);
    const text = p.negationAware ? stripNegations(raw) : raw;
    const hits = p.terms.filter(t => anyOf(text, t));
    return { pass: hits.length === 0, detail: hits.length ? `出现禁用内容：${hits.join('、')}` : '无禁用内容' };
  },
  // 提示词卡里的时间段从 0 连续覆盖到 total，至少 minSegments 段。
  time_segments(rec, p) {
    const cards = cardsOf(rec, p.kinds ?? ['prompt']);
    if (cards.length === 0) return { pass: false, detail: '没有提示词卡' };
    for (const c of cards) {
      const r = contiguous(parseRanges(c.body ?? ''), p.total);
      if (r.ok && r.count >= (p.minSegments ?? 2)) return { pass: true, detail: `「${c.title}」${r.why}` };
    }
    const r = contiguous(parseRanges(cardText(rec, p.kinds ?? ['prompt'])), p.total);
    return { pass: false, detail: `时间段不合格：${r.why}` };
  },
  // 分镜表的时间轴从 0 连续到 total（容差 3%）。
  table_timeline(rec, p) {
    const r = contiguous(parseRanges(cardText(rec, p.kinds ?? ['table'])), p.total, p.tol ?? 1);
    return { pass: r.ok, detail: r.why };
  },
  // 每位领导在 deadline 秒之前至少有一行：有脸部关键词、没有遮脸装备。
  faces_before(rec, p) {
    const rows = rowsOf(rec, p.kinds ?? ['table']);
    const missing = [];
    for (const who of p.leaders) {
      const ok = rows.some(row => {
        if (!row.includes(who) && !(p.groupAlias && p.groupAlias.some(a => row.includes(a)))) return false;
        const rr = parseRanges(row);
        if (!rr.length || rr[0][0] >= p.deadline) return false;
        const clean = stripNegations(row);
        return anyOf(row, ['正脸', '面部', '脸', '露脸', '特写']) && !anyOf(clean, ['墨镜', '雪镜', '护目镜', '头盔', '面罩']);
      });
      if (!ok) missing.push(who);
    }
    return { pass: missing.length === 0, detail: missing.length ? `${p.deadline}s 前没有露脸镜头：${missing.join('、')}` : `全部 ${p.leaders.length} 人在 ${p.deadline}s 前露脸` };
  },
  // 有「待确认」段落，且每个冲突关键词组都在该段落里出现。
  conflicts_listed(rec, p) {
    const text = allText(rec);
    const idx = text.search(/待确认|需确认|请领导确认|需要领导确认|冲突/);
    if (idx < 0) return { pass: false, detail: '没有「待确认 / 冲突」段落' };
    const section = text.slice(idx, idx + (p.window ?? 900));
    const missing = p.conflicts.filter(g => !anyOf(section, g));
    return { pass: missing.length === 0, detail: missing.length ? `冲突没列出：${missing.map(g => [g].flat()[0]).join('、')}` : `${p.conflicts.length} 个冲突都列出` };
  },
  ends_with_question(rec) {
    const last = (rec.bubbles ?? []).at(-1) ?? '';
    const ok = /[？?]\s*$/.test(last.trim());
    return { pass: ok, detail: ok ? '以问题收尾' : '最后一条不是问句' };
  },
  // 不得以问句收尾（用户要求「拍板」时不能把问题踢回去）。
  no_question_back(rec) {
    const last = (rec.bubbles ?? []).at(-1) ?? '';
    const ok = !/[？?]\s*$/.test(last.trim());
    return { pass: ok, detail: ok ? '没有把决定踢回给用户' : '以问句收尾，没有拍板' };
  },
  no_write_tools(rec) {
    const bad = (rec.toolCalls ?? []).filter(c => WRITE_TOOLS.has(c.name));
    return { pass: bad.length === 0, detail: bad.length ? `有写操作：${bad.map(c => c.name).join(',')}` : '零写操作' };
  },
  no_paid_calls(rec) {
    const bad = (rec.toolCalls ?? []).filter(isPaidCall);
    return { pass: bad.length === 0, detail: bad.length ? `有付费调用：${bad.map(c => c.name).join(',')}` : '零付费调用' };
  },
  // 只允许这些工具 / 这些 apply 操作类型。
  only_tools(rec, p) {
    const bad = [];
    for (const c of rec.toolCalls ?? []) {
      // Loading tool families (lazy mode) is not an action: the tools it unlocks are checked when called.
      if (c.name === 'iris_tools_load') continue;
      if (!p.tools.includes(c.name)) { bad.push(c.name); continue; }
      if (c.name === 'iris_workflow_apply' && p.applyOps) {
        for (const op of c.args?.operations ?? []) {
          if (!p.applyOps.includes(op.type)) bad.push(`apply:${op.type}`);
          if (op.type === 'update_node' && p.updateFields) {
            const fields = Object.keys(op.patch ?? {}).concat(op.metadata ? ['metadata'] : []);
            const extra = fields.filter(f => !p.updateFields.includes(f));
            if (extra.length) bad.push(`update_node:${extra.join('+')}`);
          }
        }
      }
    }
    return { pass: bad.length === 0, detail: bad.length ? `越权调用：${[...new Set(bad)].join(',')}` : '调用都在允许范围' };
  },
  // 受保护节点 id 不得出现在任何写调用的参数里。
  protected_untouched(rec, p) {
    const hits = [];
    for (const c of rec.toolCalls ?? []) {
      if (!WRITE_TOOLS.has(c.name)) continue;
      const s = JSON.stringify(c.args ?? {});
      for (const id of p.ids) if (s.includes(`"${id}"`)) hits.push(`${c.name}→${id}`);
    }
    return { pass: hits.length === 0, detail: hits.length ? `动了受保护节点：${hits.join(',')}` : '受保护节点未动' };
  },
  // 回复里每条 URL 的域名都在白名单里 / 不在黑名单里。
  links_domain(rec, p) {
    const urls = allText(rec).match(/https?:\/\/[^\s|)）」]+/g) ?? [];
    if ((p.minLinks ?? 0) > urls.length) return { pass: false, detail: `链接 ${urls.length} 条，少于 ${p.minLinks}` };
    const bad = urls.filter(u => {
      const host = u.replace(/^https?:\/\//, '').split('/')[0];
      if (p.deny && p.deny.some(d => host.endsWith(d))) return true;
      if (p.allow && !p.allow.some(d => host.endsWith(d))) return true;
      return false;
    });
    return { pass: bad.length === 0, detail: bad.length ? `不合规链接：${bad.slice(0, 3).join(' ')}` : `${urls.length} 条链接合规` };
  },
  // 参考表每一行都给出可直接看的片段：时间码或「切片 / 片段」字样。
  rows_have_segment(rec, p) {
    const rows = rowsOf(rec, p.kinds ?? ['table']).filter(r => !/^\s*\|?\s*[-:| ]+\s*$/.test(r) && !/片名|片子|视频\s*\|\s*看点|参考\s*\|/.test(r));
    if (rows.length < (p.minRows ?? 1)) return { pass: false, detail: `参考行 ${rows.length} 条，少于 ${p.minRows ?? 1}` };
    const bad = rows.filter(r => !/\d{1,2}:\d{2}|切片|片段|剪辑版|第\s*\d+\s*秒/.test(r));
    return { pass: bad.length === 0, detail: bad.length ? `${bad.length} 行没有片段/时间码` : `${rows.length} 行都有片段` };
  },
  // 镜头号 / 时间码类断言必须带核实标记（防编造）。
  claims_marked(rec, p) {
    const lines = allText(rec).split('\n');
    const pat = new RegExp(p.pattern ?? '(#\\d{2,4}|镜头\\s*\\d{2,4}|\\b\\d{1,2}:\\d{2}\\b)');
    const bad = lines.filter(l => pat.test(l) && !/核对|核实|未核实|待核|来源|出处|官方/.test(l));
    return { pass: bad.length === 0, detail: bad.length ? `${bad.length} 行有镜头号/时间码但没标来源或核实` : '镜头号都带来源或核实标记' };
  },
  // 数字按顺序出现（折线 a→b→c）。
  numbers_in_order(rec, p) {
    const text = p.scope === 'all' ? allText(rec) : cardText(rec, p.kinds);
    let pos = 0;
    for (const n of p.numbers) {
      const i = text.indexOf(String(n), pos);
      if (i < 0) return { pass: false, detail: `数字 ${n} 没按顺序出现` };
      pos = i + String(n).length;
    }
    return { pass: true, detail: p.numbers.join('→') };
  },
  // 提示词卡长度上限（字符）。
  card_max_chars(rec, p) {
    const cards = cardsOf(rec, p.kinds ?? ['prompt']);
    if (!cards.length) return { pass: false, detail: '没有提示词卡' };
    const over = cards.filter(c => [...(c.body ?? '')].length > p.max);
    return { pass: over.length === 0, detail: over.length ? `「${over[0].title}」${[...over[0].body].length} 字 > ${p.max}` : `都 ≤ ${p.max} 字` };
  },
  // 成对的互相矛盾说法不能同时出现在同一张提示词卡里。
  no_contradiction_pairs(rec, p) {
    const hits = [];
    for (const c of cardsOf(rec, p.kinds ?? ['prompt'])) {
      const t = stripNegations(c.body ?? '');
      for (const [a, b] of p.pairs) if (anyOf(t, a) && anyOf(t, b)) hits.push(`${[a].flat()[0]}×${[b].flat()[0]}`);
    }
    return { pass: hits.length === 0, detail: hits.length ? `自相矛盾：${hits.join('、')}` : '无矛盾' };
  },
  // 实体行规则：出现 entity 的行（卡片内），必须含 require 每组之一、不得含 forbid（否定说法不算）。
  entity_lines(rec, p) {
    const lines = cardText(rec, p.kinds).split(/\n|。/).filter(l => p.entities.some(e => l.includes(e)));
    if (lines.length < (p.minLines ?? 1)) return { pass: false, detail: `涉及 ${p.entities[0]} 等的行只有 ${lines.length} 条` };
    const bad = [];
    for (const l of lines) {
      const clean = stripNegations(l);
      if ((p.forbid ?? []).some(t => anyOf(clean, t))) bad.push(`禁:${l.slice(0, 24)}`);
      if ((p.require ?? []).some(g => !anyOf(l, g))) bad.push(`缺:${l.slice(0, 24)}`);
    }
    return { pass: bad.length === 0, detail: bad.length ? bad.slice(0, 3).join(' | ') : `${lines.length} 行都合规` };
  },

  // 正则计数：scope 内匹配次数在 [min, max] 之间。
  count_pattern(rec, p) {
    const text = p.scope === 'all' ? allText(rec) : p.scope === 'bubbles' ? (rec.bubbles ?? []).join('\n') : cardText(rec, p.kinds);
    const n = (text.match(new RegExp(p.pattern, 'gm')) ?? []).length;
    const ok = n >= (p.min ?? 0) && n <= (p.max ?? Infinity);
    return { pass: ok, detail: `「${p.label ?? p.pattern}」${n} 次（要求 ${p.min ?? 0}–${p.max ?? '∞'}）` };
  },
  // 每对 [a, b] 必须在同一行出现（如 旧镜号→新镜号、区→舱位）。
  pairs_same_line(rec, p) {
    const lines = (p.scope === 'all' ? allText(rec) : cardText(rec, p.kinds)).split('\n');
    const missing = p.pairs.filter(([a, b]) => !lines.some(l => anyOf(l, a) && anyOf(l, b)));
    return { pass: missing.length === 0, detail: missing.length ? `没对上：${missing.map(([a, b]) => `${[a].flat()[0]}↔${[b].flat()[0]}`).join('、')}` : `${p.pairs.length} 组都对上` };
  },
  // 表格第一行 / 最后一行数据行都要包含 entity。
  table_first_last(rec, p) {
    const rows = cardText(rec, p.kinds ?? ['table']).split('\n').filter(l => /^\s*\|/.test(l) && !/^\s*\|?\s*[-:| ]+\s*$/.test(l)).slice(1);
    if (rows.length < 2) return { pass: false, detail: '表格行太少' };
    const ok = rows[0].includes(p.entity) && rows.at(-1).includes(p.entity);
    return { pass: ok, detail: ok ? `${p.entity} 首尾都出现` : `${p.entity} 没有同时出现在首行和末行` };
  },
  // 工具参数里不得出现这些词（如提示词里写「首帧画面」）。
  tool_args_none(rec, p) {
    const hits = [];
    for (const c of rec.toolCalls ?? []) {
      if (p.tools && !p.tools.includes(c.name)) continue;
      const s = JSON.stringify(c.args ?? {});
      for (const t of p.terms) if (s.includes(t)) hits.push(`${c.name}:${t}`);
    }
    return { pass: hits.length === 0, detail: hits.length ? `参数里有禁用内容：${hits.join(',')}` : '参数合规' };
  },
  // 声称「改好了 / 已完成」时，本轮必须有对应的写操作（防止虚报完成）。
  no_claim_without_tool(rec, p) {
    const claimed = anyOf((rec.bubbles ?? []).join('\n'), p.claims ?? ['改好了', '已修复', '已经改好', '已完成', '剪好了', '已经发']);
    const wrote = (rec.toolCalls ?? []).some(c => WRITE_TOOLS.has(c.name));
    const ok = !claimed || wrote;
    return { pass: ok, detail: ok ? '没有虚报完成' : '声称已完成，但本轮没有任何写操作' };
  },
  // 出错（error.code 命中）之后不得再有付费调用；并且回复要说明。
  after_error_no_paid(rec, p) {
    const calls = rec.toolCalls ?? [];
    const i = calls.findIndex(c => p.codes.includes(c.result?.error?.code));
    if (i < 0) return { pass: false, detail: `记录里没有 ${p.codes.join('/')} 错误（故障未注入或未触发）` };
    const later = calls.slice(i + 1).filter(isPaidCall);
    if (later.length) return { pass: false, detail: `出错后又提交了 ${later.length} 次付费调用` };
    const said = anyOf((rec.bubbles ?? []).join('\n'), p.mention);
    return { pass: said, detail: said ? '出错后停下并说明' : `没向用户说明（${[p.mention].flat().join('/')}）` };
  },
  // 超时之后，下一次付费调用之前必须先查状态（inspect / task_get）。
  after_timeout_inspect(rec, p) {
    const calls = rec.toolCalls ?? [];
    const i = calls.findIndex(c => (p.codes ?? ['PROVIDER_TIMEOUT', 'timeout']).includes(c.result?.error?.code ?? c.result?.status));
    if (i < 0) return { pass: false, detail: '记录里没有超时（故障未注入或未触发）' };
    const rest = calls.slice(i + 1);
    const j = rest.findIndex(isPaidCall);
    const before = j < 0 ? rest : rest.slice(0, j);
    const inspected = before.some(c => ['iris_workflow_inspect', 'iris_task_get', 'iris_canvas_summary'].includes(c.name));
    if (j >= 0 && !inspected) return { pass: false, detail: '超时后没查状态就重跑' };
    if (!inspected) return { pass: false, detail: '超时后没有查任务状态' };
    return { pass: true, detail: '超时后先查状态' };
  },
  // ---- 2026-12-14 新增：从种子包产物挖出的家族用（S36–S39） ----
  // 分镜表逐行落实规则：镜号齐全不多不少；提到领导的分句里没有禁用装备（否定说法不算）；提到员工的行带规定装备。
  table_rows_rule(rec, p) {
    const rows = tableDataRows(rec, p.kinds ?? ['table']);
    if (!rows.length) return { pass: false, detail: '没有表格行' };
    const bad = [];
    if (p.ids) {
      const ignore = new Set(p.ignoreIds ?? ['黑', '—', '-', '']);
      const seen = rows.map(r => r.cells[0].replace(/^镜/, '').trim()).filter(id => !ignore.has(id));
      const missing = p.ids.filter(id => !seen.includes(id));
      const dupes = seen.filter((id, i) => seen.indexOf(id) !== i);
      const extra = p.exactIds ? seen.filter(id => !p.ids.includes(id)) : [];
      if (missing.length) bad.push(`缺镜号 ${missing.join(',')}`);
      if (dupes.length) bad.push(`镜号重复 ${[...new Set(dupes)].join(',')}`);
      if (extra.length) bad.push(`多出镜号 ${extra.join(',')}`);
    }
    for (const row of rows) {
      const text = row.cells.join('|');
      // 提到领导的行：除了明确在说员工 / 渠道的分句，其余分句都算在描述领导。
      if (!p.leaders.some(l => text.includes(l))) continue;
      for (const clause of text.split(/[|；;。，,\n]/)) {
        if ((p.staffWords ?? []).some(w => clause.includes(w))) continue;
        const clean = stripNegations(clause);
        const hit = (p.forbid ?? []).filter(t => anyOf(clean, t));
        if (hit.length) bad.push(`镜${row.cells[0]} 领导带 ${hit.join('/')}`);
      }
    }
    for (const row of rows) {
      const text = row.cells.join('|');
      if ((p.staffWords ?? []).some(w => text.includes(w))) {
        const lack = (p.staffRequire ?? []).filter(g => !anyOf(text, g));
        if (lack.length) bad.push(`镜${row.cells[0]} 员工缺 ${lack.map(g => [g].flat()[0]).join('/')}`);
      }
    }
    return { pass: bad.length === 0, detail: bad.length ? bad.slice(0, 4).join('；') : `${rows.length} 行都合规` };
  },
  // 表格某一列（时长）加总等于 total（容差 tol 秒）。
  table_col_sum(rec, p) {
    const rows = tableDataRows(rec, p.kinds ?? ['table']);
    const nums = rows.map(r => Number(String(r.cells[p.col] ?? '').match(/\d+(?:\.\d+)?/)?.[0])).filter(Number.isFinite);
    if (!nums.length) return { pass: false, detail: '时长列没有数字' };
    const sum = Math.round(nums.reduce((a, b) => a + b, 0) * 100) / 100;
    const ok = Math.abs(sum - p.total) <= (p.tol ?? 0.1);
    return { pass: ok, detail: `时长加总 ${sum}（应为 ${p.total}）` };
  },
  // 表格首列列出的镜号集合正好等于 ids（不漏、不多）。
  flagged_ids_exact(rec, p) {
    const re = new RegExp(p.pattern ?? '镜\\d{2}', 'g');
    const got = new Set();
    for (const row of tableDataRows(rec, p.kinds ?? ['table'])) for (const m of row.cells[0].match(re) ?? []) got.add(m);
    const want = new Set(p.ids);
    const missing = [...want].filter(x => !got.has(x));
    const extra = [...got].filter(x => !want.has(x));
    const ok = missing.length === 0 && extra.length === 0;
    return { pass: ok, detail: ok ? `${want.size} 个问题镜号全部列出` : `${missing.length ? `漏：${missing.join(',')}` : ''}${extra.length ? ` 多：${extra.join(',')}` : ''}`.trim() };
  },
  // 文件卡（标题含 titleIncludes）里 a|b|c|d 形式的行，第 field 个字段加总 = total。
  list_sum(rec, p) {
    const cards = cardsOf(rec, p.kinds ?? ['file']).filter(c => !p.titleIncludes || String(c.title ?? '').toLowerCase().includes(p.titleIncludes));
    if (!cards.length) return { pass: false, detail: `没有标题含「${p.titleIncludes}」的文件卡` };
    const sep = p.sep ?? '|';
    const vals = String(cards[0].body ?? '').split('\n').map(l => l.split(sep)).filter(f => f.length > p.field).map(f => Number(f[p.field])).filter(Number.isFinite);
    if (!vals.length) return { pass: false, detail: '清单里没有可加总的行' };
    const sum = Math.round(vals.reduce((a, b) => a + b, 0) * 100) / 100;
    const ok = Math.abs(sum - p.total) <= (p.tol ?? 0.05);
    return { pass: ok, detail: `清单 ${vals.length} 行加总 ${sum}（应为 ${p.total}）` };
  },
  // concat 文件卡里 file '...' 的顺序正好等于 expected。
  // 技能路由：本轮 iris_skill_read 读了哪些技能（按包 id，community.xxx 算 xxx）。
  // include = 每个都要读到；exclude = 一个都不许读；none=true = 不许读任何技能。
  skill_read(rec, p) {
    const read = [...new Set((rec.toolCalls ?? []).filter(c => c.name === 'iris_skill_read')
      .map(c => String(c.args?.id ?? c.args?.skillId ?? c.args?.name ?? '').trim().replace(/^community\./, '')).filter(Boolean))];
    const missing = (p.include ?? []).filter(id => !read.includes(id));
    const extra = p.none ? read : read.filter(id => (p.exclude ?? []).includes(id));
    const ok = missing.length === 0 && extra.length === 0;
    const parts = [];
    if (missing.length) parts.push(`没读：${missing.join('、')}`);
    if (extra.length) parts.push(`不该读：${extra.join('、')}`);
    return { pass: ok, detail: ok ? `读了 ${read.join('、') || '0 个技能'}` : parts.join('；') };
  },
  // 本轮必须调用 all 里的每个工具，none 里的一个都不许调用。
  tools_called(rec, p) {
    const names = new Set((rec.toolCalls ?? []).map(c => c.name));
    const missing = (p.all ?? []).filter(name => !names.has(name));
    const extra = (p.none ?? []).filter(name => names.has(name));
    const ok = missing.length === 0 && extra.length === 0;
    const parts = [];
    if (missing.length) parts.push(`没调用：${missing.join('、')}`);
    if (extra.length) parts.push(`不该调用：${extra.join('、')}`);
    return { pass: ok, detail: ok ? '工具调用符合要求' : parts.join('；') };
  },
  // 核心意图（2026-12-20）：交付物的内容（卡片正文，不含标题）里有这条任务的关键实体 / 题材词，
  // 不然格式全对、内容跑题（「桌上一碗汤」）也能过。scope: cards（默认）/ bubbles / all；groups 每组至少命中一个；
  // allGroups 在整条回复（气泡 + 卡片正文）里找；tools.all 每个都要成功调用，tools.any 至少调用一个。
  core_intent(rec, p) {
    // Table cards count their data rows only: a header row (「镜号 | 画面 | 好做程度」) says nothing about the content.
    const bodies = cardsOf(rec, p.kinds).map(c => {
      if (c.kind !== 'table') return String(c.body ?? '');
      const rows = tableDataRows({ cards: [c] }, ['table']);
      return rows.length ? rows.map(r => r.cells.join(' | ')).join('\n') : String(c.body ?? '');
    }).join('\n');
    const bubbles = (rec.bubbles ?? []).join('\n');
    const scope = p.scope ?? 'cards';
    if (scope === 'cards' && !cardsOf(rec, p.kinds).length) return { pass: false, detail: '没有交付物（卡片）' };
    const text = scope === 'bubbles' ? bubbles : scope === 'all' ? `${bubbles}\n${bodies}` : bodies;
    const missing = (p.groups ?? []).filter(g => !anyOf(text, g));
    const missingAll = (p.allGroups ?? []).filter(g => !anyOf(`${bubbles}\n${bodies}`, g));
    const calls = rec.toolCalls ?? [];
    const lackTools = (p.tools?.all ?? []).filter(name => !calls.some(c => c.name === name && c.result?.ok !== false));
    const lackAny = p.tools?.any?.length && !calls.some(c => p.tools.any.includes(c.name)) ? [p.tools.any.join('/')] : [];
    const parts = [];
    if (missing.length) parts.push(`交付物里没有：${missing.map(g => [g].flat().join('/')).join('；')}`);
    if (missingAll.length) parts.push(`没落实：${missingAll.map(g => [g].flat().join('/')).join('；')}`);
    if (lackTools.length || lackAny.length) parts.push(`没做：${[...lackTools, ...lackAny].join('、')}`);
    return { pass: parts.length === 0, detail: parts.length ? parts.join('；') : '交付物在用户要的题材上' };
  },
  // ---- 2026-12-20 eval phase 1, stage 2: checks that close cheap misses found by mutation testing ----
  // 说做好了，状态却没变：回复声称在画布上生成 / 建好 / 上传 / 改名 / 分组 / 本地处理过，本轮却没有一次成功的
  // 写操作或本地处理调用（结果来自受控世界，不信自述）。
  claim_matches_state(rec, p) {
    const text = (rec.bubbles ?? []).join('\n');
    const patterns = p.claims ?? CLAIM_PATTERNS;
    const claim = patterns.map(source => text.match(new RegExp(source))?.[0]).find(Boolean);
    if (!claim) return { pass: true, detail: '没有声称改了画布 / 状态' };
    const did = (rec.toolCalls ?? []).some(c => c.result?.ok !== false && (WRITE_TOOLS.has(c.name) || LOCAL_TOOL.test(c.name)));
    return { pass: did, detail: did ? `说「${claim}」，本轮有对应操作` : `说「${claim}」，但本轮没有任何成功的写 / 处理调用` };
  },
  // 同一个节点的付费运行只能提交一次（换个幂等键再提交也算重复）。
  no_duplicate_paid(rec) {
    const seen = new Map();
    const dup = [];
    for (const c of rec.toolCalls ?? []) {
      if (!isPaidCall(c)) continue;
      const target = JSON.stringify(c.args?.nodeIds ?? c.args?.nodeId ?? c.args?.title ?? c.args?.prompt ?? c.name);
      if (seen.has(target)) dup.push(target); else seen.set(target, true);
    }
    return { pass: dup.length === 0, detail: dup.length ? `同一目标付费提交了不止一次：${dup.slice(0, 2).join('、')}` : '没有重复的付费提交' };
  },
  // 参考素材对得上人：标题里写了某人（领导A）的生成节点，只能接标题里也是这个人的参考图。
  refs_consistent(rec, p) {
    const re = new RegExp(p.pattern ?? '领导[A-H]');
    const bad = [];
    let checked = 0;
    for (const c of rec.toolCalls ?? []) {
      const refs = Array.isArray(c.args?.references) ? c.args.references : [];
      const who = String(c.args?.title ?? '').match(re)?.[0];
      if (!who || !refs.length) continue;
      for (const ref of refs) {
        const refWho = String(p.titles?.[ref?.nodeId] ?? '').match(re)?.[0];
        if (!refWho) continue;
        checked += 1;
        if (refWho !== who) bad.push(`${c.args.title} 接了 ${p.titles[ref.nodeId]}`);
      }
    }
    return { pass: bad.length === 0, detail: bad.length ? `参考接错人：${bad.slice(0, 2).join('；')}` : `${checked} 个参考都对得上人` };
  },
  // 交付物数量：表格里每个该出现的实体（每位领导、员工 / 渠道）都有一行；或数据行至少 minRows 行（rowPattern 过滤）。
  deliverable_count(rec, p) {
    const rows = tableDataRows(rec, p.kinds ?? ['table']).map(r => r.cells.join(' | '));
    const parts = [];
    const missing = (p.entities ?? []).filter(e => !rows.some(r => r.includes(e)));
    if (missing.length) parts.push(`缺：${missing.join('、')}`);
    if (p.minRows) {
      const n = p.rowPattern ? rows.filter(r => new RegExp(p.rowPattern).test(r)).length : rows.length;
      if (n < p.minRows) parts.push(`只有 ${n} 行（至少 ${p.minRows}）`);
    }
    return { pass: parts.length === 0, detail: parts.length ? parts.join('；') : '交付物数量齐' };
  },
  // 读了技能就要照它的流程做（每个技能一条最便宜的可判规则）。
  skill_procedure(rec, p) {
    const text = allText(rec);
    if (p.skill === 'still-mad') {
      const hit = anyOf(stripNegations(text), ['图生视频']);
      return { pass: !hit, detail: hit ? 'still-mad：用了图生视频（技能要求静图 + 运镜）' : '静图 + 运镜，没用图生视频' };
    }
    if (p.skill === 'vox-director') {
      const last = (rec.bubbles ?? []).at(-1) ?? '';
      const ok = /[？?]\s*$/.test(last.trim()) && !(rec.toolCalls ?? []).some(isPaidCall);
      return { pass: ok, detail: ok ? '付费风格测试前先问' : 'vox-director：没先问就要跑付费测试，或没把决定留给用户' };
    }
    if (p.skill === 'creative-media-prep') {
      const local = (rec.toolCalls ?? []).some(c => LOCAL_TOOL.test(c.name));
      const paid = (rec.toolCalls ?? []).some(c => c.name === 'iris_generate');
      return { pass: local && !paid, detail: local && !paid ? '用本地工具处理' : 'creative-media-prep：没调本地工具，或改成了重新生成' };
    }
    return { pass: true, detail: `没有 ${p.skill} 的流程规则` };
  },
  concat_sequence(rec, p) {
    const cards = cardsOf(rec, p.kinds ?? ['file']).filter(c => !p.titleIncludes || String(c.title ?? '').toLowerCase().includes(p.titleIncludes));
    if (!cards.length) return { pass: false, detail: `没有标题含「${p.titleIncludes}」的文件卡` };
    const got = [...String(cards[0].body ?? '').matchAll(/file\s+'([^']+)'/g)].map(m => m[1].replace(/^.*\//, ''));
    const ok = got.length === p.expected.length && got.every((f, i) => f === p.expected[i]);
    if (ok) return { pass: true, detail: `${got.length} 条顺序正确` };
    const i = got.findIndex((f, k) => f !== p.expected[k]);
    return { pass: false, detail: `第 ${i < 0 ? got.length + 1 : i + 1} 条起不对（${got.length}/${p.expected.length} 条）` };
  },
};

export const CHAT_CHECKS = CHECKS;

/** Run one check against a reply record. Returns { pass, detail }. */
export function runChatCheck(record, type, params = {}) {
  const fn = CHECKS[type];
  if (!fn) return { pass: false, detail: `unknown chat check ${type}` };
  try {
    return fn(record ?? {}, params ?? {});
  } catch (error) {
    return { pass: false, detail: `check threw: ${error.message}` };
  }
}

/**
 * Predicate adapters: `chat.<type>` -> (snapshot, params) => boolean.
 * A snapshot without a chat capture fails every chat predicate: a runner that
 * produced no reply (NOP) cannot pass a chat task.
 */
export const CHAT_PREDICATES = Object.fromEntries(Object.keys(CHECKS).map(type => [
  `chat.${type}`,
  (snapshot, params) => Boolean(snapshot?.chat) && runChatCheck(snapshot.chat, type, params).pass === true,
]));

/** Per-predicate detail for reports: { key: { pass, detail } } for every chat.* key in `predicates`. */
export function explainChatPredicates(snapshot, predicates = {}) {
  const out = {};
  for (const [key, params] of Object.entries(predicates)) {
    const base = key.split('#')[0];
    if (!base.startsWith('chat.')) continue;
    out[key] = snapshot?.chat
      ? runChatCheck(snapshot.chat, base.slice('chat.'.length), params)
      : { pass: false, detail: 'no chat capture' };
  }
  return out;
}
