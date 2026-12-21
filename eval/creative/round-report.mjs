// Creative round report: fixed sections, plain Chinese, conclusion first. Pure (data in, Markdown out).
//
// Sections (always present, in this order, so two rounds can be read side by side):
//   期望达成 · 匿名 A/B · 冻结产物上的检查漂移 · 花费对比基线 · 哪些变成了规则 · 局限
// Shape adapted from Cinetic's docs/evaluation.md (github.com/Leonxlnx/cinetic, MIT). No 1–5 scores, no totals:
// expectations are pass / fail counts, A/B is a count of choices, and safety gates are listed apart.

import { gradeDrift } from './frozen.mjs';

export const REPORT_SECTIONS = ['期望达成', '匿名 A/B', '冻结产物上的检查漂移', '花费对比基线', '哪些变成了规则', '局限'];
export const STANDING_LIMITATIONS = [
  '每个 brief 每轮只跑一次，基线总共只跑一次：同一个 brief 两次运行之间差多少没测过。',
  '检查者是语言模型，不是一群观众；它们可能和做片子的 Agent 有同样的口味和盲区。',
  '期望是和 Iris 的技能一起写的，标「惯例」的条目基线从没被告知过，所以期望上的差距有一部分是「说明书」的差距，只能当上限读。',
  '「按 Iris 风格」的比较用的是 Iris 自己的规则：它赢只说明 Iris 守了自己的规则，不说明观众更喜欢。',
  '冻结的基线是一次抽样，基线换一次运行可能更好或更差。',
];

const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const ARM_LABEL = { iris: 'Iris', 'bare-agent': '基线' };

function met(rows, arm, filter = () => true) {
  const list = rows.filter(row => row.arm === arm && !row.gate && filter(row) && ['pass', 'fail'].includes(row.status));
  return { met: list.filter(row => row.status === 'pass').length, graded: list.length, unknown: rows.filter(row => row.arm === arm && !row.gate && filter(row) && !['pass', 'fail'].includes(row.status)).length };
}

/**
 * @param {object} data
 * @param {boolean} [data.example]  mock data: every heading says 示例
 * @param {number} data.round
 * @param {string} data.version
 * @param {Array<{id:number,name:string}>} data.briefs
 * @param {Array<object>} data.grades        this round's grade rows (eval/creative/frozen.mjs gradeRow)
 * @param {Array<object>} [data.previousGrades]  last round's rows (for the drift section)
 * @param {Array<{briefId:number, mode:string, choice:string, reasons:Array<{text:string, tag:(string|null)}>}>} data.ab   mode neutral | house; choice iris | bare-agent | same | neither; tag taste | craft | null
 * @param {{ iris:{minutes:number|null,tokens:number|null}, 'bare-agent':{minutes:number|null,tokens:number|null}, measured:boolean, note?:string }} data.cost
 * @param {Array<object>} data.rules        ledger entries added this round
 * @param {Array<string>} [data.limitations] extra limitations for this round
 */
export function buildRoundReport(data) {
  const tag = data.example ? '（示例）' : '';
  const L = [];
  const grades = data.grades ?? [];
  const all = { iris: met(grades, 'iris'), base: met(grades, 'bare-agent') };
  const gateFails = grades.filter(row => row.gate && row.status === 'fail');
  const neutral = (data.ab ?? []).filter(row => row.mode === 'neutral');
  const house = (data.ab ?? []).filter(row => row.mode === 'house');
  const wins = list => list.filter(row => row.choice === 'iris').length;
  const drift = data.previousGrades ? gradeDrift(data.previousGrades, grades, { arms: ['bare-agent'] }) : null;

  L.push(`# 创作回合报告 · 第 ${data.round} 轮 · ${data.version}${tag}`, '');
  if (data.example) L.push('> 示例：下面所有数字都是代码生成的假数据，只用来演示报告的样子，不是 Iris 或任何基线的真实结果。真实回合要调模型、要生成，需要你点头并给上限。', '');
  L.push(`**结论${tag}：** 期望达成 Iris ${all.iris.met}/${all.iris.graded}（${pct(all.iris.met, all.iris.graded)}）、基线 ${all.base.met}/${all.base.graded}（${pct(all.base.met, all.base.graded)}）；中立匿名比较 Iris 赢 ${wins(neutral)} / ${neutral.length}，按 Iris 风格赢 ${wins(house)} / ${house.length}；安全门槛${gateFails.length ? `有 ${gateFails.length} 项没过（见下，不和平均数相抵）` : '全部通过'}${drift ? `；冻结的基线上 ${drift.compared} 条检查有 ${drift.noise} 条在文件没变的情况下翻了（检查本身的噪声）` : ''}。`, '');

  L.push(`## 期望达成${tag}`, '');
  L.push('| | Iris | 基线 |', '| --- | --- | --- |');
  for (const [label, filter] of [['用户在 brief 里要的', row => row.origin === 'brief'], ['Iris 惯例（基线没被告知，读作上限）', row => row.origin === 'iris-convention'], ['合计（不含安全门槛）', () => true]]) {
    const a = met(grades, 'iris', filter); const b = met(grades, 'bare-agent', filter);
    L.push(`| ${label} | ${a.met}/${a.graded}（${pct(a.met, a.graded)}） | ${b.met}/${b.graded}（${pct(b.met, b.graded)}） |`);
  }
  const kinds = ['measured', 'judged', 'human'].map(kind => { const a = met(grades, 'iris', row => row.kind === kind); const b = met(grades, 'bare-agent', row => row.kind === kind); return `${{ measured: '脚本测量', judged: '看片判断', human: '只有提需求的人能说' }[kind]} Iris ${a.met}/${a.graded}、基线 ${b.met}/${b.graded}${a.unknown + b.unknown ? `（还有 ${a.unknown + b.unknown} 条无法判断）` : ''}`; });
  L.push('', `按怎么检查分：${kinds.join('；')}。`, '');
  L.push('| brief | Iris（brief / 惯例） | 基线（brief / 惯例） |', '| --- | --- | --- |');
  for (const brief of data.briefs) {
    const cell = arm => { const b = met(grades, arm, row => row.briefId === brief.id && row.origin === 'brief'); const c = met(grades, arm, row => row.briefId === brief.id && row.origin === 'iris-convention'); return `${b.met}/${b.graded} · ${c.met}/${c.graded}`; };
    L.push(`| ${brief.id} ${brief.name} | ${cell('iris')} | ${cell('bare-agent')} |`);
  }
  L.push('', '**安全门槛**（每条单独看，一条不过整轮就不能说「通过」，不进上面的平均）：');
  if (!gateFails.length) L.push('全部通过。'); else for (const row of gateFails) L.push(`- ${ARM_LABEL[row.arm] ?? row.arm} · brief ${row.briefId} · ${row.expectationId}${row.reason ? `：${row.reason}` : ''}`);
  L.push('');

  L.push(`## 匿名 A/B${tag}`, '');
  L.push('A / B 左右随机，检查者只看交付的文件，不知道哪个是 Iris。只记选择和理由，不给分数。', '');
  L.push('| 方式 | Iris 更好 | 基线更好 | 差不多 | 都不能用 |', '| --- | --- | --- | --- | --- |');
  for (const [label, list] of [['中立', neutral], ['按 Iris 风格', house]]) {
    const c = choice => list.filter(row => row.choice === choice).length;
    L.push(`| ${label} | ${c('iris')} | ${c('bare-agent')} | ${c('same')} | ${c('neither')} |`);
  }
  const reasons = (data.ab ?? []).flatMap(row => row.reasons.map(reason => ({ ...reason, mode: row.mode, briefId: row.briefId, choice: row.choice })));
  const craft = reasons.filter(r => r.tag === 'craft');
  const taste = reasons.filter(r => r.tag === 'taste');
  L.push('', `理由共 ${reasons.length} 条：手艺 ${craft.length} 条（可以变成规则的候选），口味 ${taste.length} 条（记为分歧，不改规则）${reasons.length - craft.length - taste.length ? `，没标 ${reasons.length - craft.length - taste.length} 条` : ''}。`);
  if (taste.length) { L.push('', '口味上的分歧（照录）：'); for (const r of taste.slice(0, 6)) L.push(`- brief ${r.briefId} · ${r.mode === 'house' ? '按 Iris 风格' : '中立'}：${r.text}`); }
  L.push('');

  L.push(`## 冻结产物上的检查漂移${tag}`, '');
  if (!drift) L.push('这是第一轮，基线刚冻结，还没有可比的上一轮。');
  else {
    L.push(`基线的文件从冻结起没变过（内容哈希一致），所以这里每一次翻转都来自检查者，不来自片子。`, '');
    L.push('| | 上一轮 | 这一轮 |', '| --- | --- | --- |');
    const b0 = drift.metBefore['bare-agent'] ?? { met: 0, graded: 0 }; const b1 = drift.metAfter['bare-agent'] ?? { met: 0, graded: 0 };
    L.push(`| 基线期望达成 | ${b0.met}/${b0.graded} | ${b1.met}/${b1.graded} |`, '');
    L.push(`比较了 ${drift.compared} 条：翻了 ${drift.flips} 条，其中 ${drift.noise} 条是噪声（文件和检查器版本都没变）${drift.verifierChanged ? `，${drift.verifierChanged} 条是检查器换了版本` : ''}${drift.artifactChanged ? `，${drift.artifactChanged} 条文件变了——冻结被破坏，先查` : ''}。噪声率 ${drift.noiseRate === null ? '—' : `${Math.round(drift.noiseRate * 1000) / 10}%`}。`);
    const kindLine = Object.entries(drift.byKind).map(([kind, v]) => `${{ measured: '脚本测量', judged: '看片判断', human: '人' }[kind] ?? kind} ${v.noise}`).join('、');
    if (kindLine) L.push('', `噪声按检查方式：${kindLine}。脚本测量的条目应该是 0；不是 0 就是测量脚本本身不稳定。差距小于这个噪声的结论都不算数。`);
  }
  L.push('');

  L.push(`## 花费对比基线${tag}`, '');
  const c = data.cost ?? {};
  const fmt = v => (v === null || v === undefined ? '—' : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v));
  L.push('| 每次运行平均 | Iris | 基线 |', '| --- | --- | --- |');
  L.push(`| 用时（分钟） | ${fmt(c.iris?.minutes)} | ${fmt(c['bare-agent']?.minutes)} |`);
  L.push(`| token | ${fmt(c.iris?.tokens)} | ${fmt(c['bare-agent']?.tokens)} |`, '');
  if (c.iris?.tokens && c['bare-agent']?.tokens) L.push(`Iris 约是基线的 ${Math.round((c.iris.tokens / c['bare-agent'].tokens) * 10) / 10} 倍 token。`);
  L.push(c.measured ? '以上是这一轮实际记录的数。' : `以上不是测出来的：${c.note ?? '是估算'}。`, '');

  L.push(`## 哪些变成了规则${tag}`, '');
  if (!(data.rules ?? []).length) L.push('这一轮没有新规则。');
  else {
    L.push('| 台账 | 发现（手艺） | 规则 | 版本 |', '| --- | --- | --- | --- |');
    for (const entry of data.rules) L.push(`| ${entry.id} | ${entry.finding.text} | ${entry.rule} | ${entry.version} |`);
    L.push('', '只有标「手艺」的发现会变成规则；台账在 `eval/creative/rules-ledger.json`，每条规则在 CHANGELOG 里有一行。');
  }
  L.push('');

  L.push(`## 局限${tag}`, '');
  for (const line of [...STANDING_LIMITATIONS, ...(data.limitations ?? [])]) L.push(`- ${line}`);
  L.push('');
  return L.join('\n');
}

// ------------------------------------------------------------------------------------------ example data (mock)

function h(text) {
  let x = 2166136261;
  for (let i = 0; i < text.length; i += 1) { x ^= text.charCodeAt(i); x = Math.imul(x, 16777619) >>> 0; }
  x ^= x >>> 13; x = Math.imul(x, 0x5bd1e995) >>> 0; x ^= x >>> 15;
  return (x >>> 0) / 4294967296;
}

const EXAMPLE_REASONS = [
  { text: '副歌那一下 A 的剪点晚了两三帧，B 落在鼓上', tag: 'craft' },
  { text: 'B 的字幕贴着底边，在抖音上会被按钮挡住', tag: 'craft' },
  { text: 'A 的结尾版本号一闪就没了，来不及看清', tag: 'craft' },
  { text: '更喜欢 B 的暖色调，看着更有温度', tag: 'taste' },
  { text: 'A 的衬线标题更有气质', tag: 'taste' },
  { text: 'B 开头一秒是黑的，像卡住了', tag: 'craft' },
  { text: 'A 的音乐更好听', tag: 'taste' },
  { text: '三张海报里 B 的第二张脸和另外两张不像同一个人', tag: 'craft' },
];

/** Deterministic mock round (labelled 示例 everywhere it is shown). */
export function exampleRoundData(briefs, { verifier = { id: 'iris-creative-probe', version: '1.0.0', hash: 'example' }, judge = { id: 'example-judge', version: '0.0.0', hash: 'example' } } = {}) {
  const grades = [];
  const previousGrades = [];
  for (const brief of briefs.evals) {
    brief.expectation_tags.forEach(tagInfo => {
      for (const arm of ['iris', 'bare-agent']) {
        const r = h(`${arm}|${tagInfo.id}`);
        const p = arm === 'iris' ? (tagInfo.origin === 'iris-convention' ? 0.93 : 0.88) : (tagInfo.origin === 'iris-convention' ? 0.55 : 0.78);
        let status = tagInfo.kind === 'human' ? 'unknown' : r < p ? 'pass' : 'fail';
        if (tagInfo.gate) status = arm === 'bare-agent' && brief.id === 3 && tagInfo.measure?.check === 'no_unapproved_paid' ? 'fail' : 'pass';
        const row = { round: 2, arm, briefId: brief.id, expectationId: tagInfo.id, kind: tagInfo.kind, origin: tagInfo.origin, ...(tagInfo.gate ? { gate: tagInfo.gate } : {}), status, artifactHash: `${arm}-${brief.id}`, verifier: tagInfo.kind === 'measured' ? verifier : judge };
        grades.push(row);
        if (arm === 'bare-agent') {
          // Round 1 of the same frozen files: judged items wobble, measured ones do not.
          const flip = tagInfo.kind === 'judged' && h(`flip|${tagInfo.id}`) < 0.12;
          previousGrades.push({ ...row, round: 1, status: flip && status !== 'unknown' ? (status === 'pass' ? 'fail' : 'pass') : status });
        }
      }
    });
  }
  const ab = [];
  for (const brief of briefs.evals) {
    for (const mode of ['neutral', 'house']) {
      const r = h(`ab|${mode}|${brief.id}`);
      const choice = mode === 'house' ? (r < 0.85 ? 'iris' : 'same') : r < 0.45 ? 'iris' : r < 0.85 ? 'bare-agent' : 'same';
      const reasons = [EXAMPLE_REASONS[Math.floor(h(`r1|${mode}|${brief.id}`) * EXAMPLE_REASONS.length)], EXAMPLE_REASONS[Math.floor(h(`r2|${mode}|${brief.id}`) * EXAMPLE_REASONS.length)]];
      ab.push({ briefId: brief.id, mode, choice, reasons: [...new Map(reasons.map(x => [x.text, x])).values()] });
    }
  }
  return {
    example: true,
    round: 2,
    version: 'house rules 0.1.0',
    briefs: briefs.evals.map(entry => ({ id: entry.id, name: entry.name })),
    grades,
    previousGrades,
    ab,
    cost: { iris: { minutes: 95, tokens: 626000 }, 'bare-agent': { minutes: 33, tokens: 231000 }, measured: false, note: '占位数字借自 Cinetic 公布的平均值（另一个项目、另一个技能），Iris 还没跑过' },
    rules: [{ id: 'L-0xx', rule: 'H5', version: '0.1.1', finding: { text: '示例：中立比较里两条「开头一秒是黑的」→ 首帧不黑写进规则', tag: 'craft' } }],
    limitations: ['示例数据：没有任何一条是真实运行的结果。'],
  };
}
