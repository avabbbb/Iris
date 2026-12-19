// Core intent: what the user actually asked for in one chat task (e.g. "纸拼贴解说片：共享单车夜间调度").
//
// Why (2026-12-20): every format / tool / budget check could pass while the deliverable was about
// something else entirely. Replacing every shot of the S40 seed's beat table with "桌上一碗汤" kept
// all code checks green. Each task now carries one REQUIRED core-intent item:
//
//   task.chat.coreIntent = {
//     text:   plain-language statement of what was asked,
//     method: 'code'  -> a deterministic check `chat.core_intent#core-intent` (key terms present in the
//                         deliverable's content, card titles excluded; optional required tool calls),
//             'judge' -> code cannot decide (film titles, creative naming); a judge / human must check
//                         it, so the item stays `pending` and the task cannot pass until it is checked,
//     check:  params of the code check (method 'code' only),
//     changeTerms: terms of the user's latest change, when the turn is a change request (used by the
//                  "ignored the last change" mutant in eval/mutation),
//     derivedFrom: 'family rule <FAMILY>' (provenance; never hand-edited in the task file),
//   }
//
// Derived deterministically from the task's own data (family, params, instruction, history) by the
// family rules below. Holdout families are not in this file: their rules stay local and are passed in
// with `extraRules` (scripts/eval-core-intent.mjs --rules FILE), so the public repo never learns them.
//
// A term group is a list of alternatives (any one counts); every group must be present. 're:' prefixes
// a regular expression, as in eval/graders/chat.mjs.

export const CORE_INTENT_KEY = 'chat.core_intent#core-intent';

// Shared vocabulary of the synthetic dataset (already public in eval/tasks/chat).
export const METAPHOR_TERMS = {
  climb: { name: '登山', line: '山脊', team: '登山队', peak2: '雪峰', valley: '野花山谷', hard: '冰壁攀爬', crowd: '山脊长龙' },
  sail: { name: '航海', line: '海平线', team: '船队', peak2: '冰山海峡', valley: '晨雾港湾', hard: '风暴中收帆', crowd: '船队编队' },
  rowing: { name: '赛艇', line: '赛道浮标线', team: '赛艇队', peak2: '风雪决赛航道', valley: '清晨湖面', hard: '逆风冲刺', crowd: '百舸齐发' },
  relay: { name: '长征接力', line: '接力路线', team: '接力队', peak2: '雪山垭口', valley: '春天的山村', hard: '顶风过垭口', crowd: '接力长队' },
};
export const CAMPAIGN_NAMES = { spring: '春促', double11: '双十一', yearend: '年终冲刺', launch: '新品发布' };
export const WARDROBE_STAFF = { W1: ['头盔', '墨镜'], W2: ['护目镜'], W3: ['头盔', '臂章'] };
const SKILL_TERMS = {
  'still-mad': { label: '静止系 MAD', terms: ['静止', 'MAD', '卡点', '拍'] },
  'vox-director': { label: '纸拼贴解说片', terms: ['拼贴', '解说', '旁白', '节拍'] },
  'creative-media-prep': { label: '本地素材处理', terms: ['本地', '拆', '修复', '抠'] },
};

// S40 topics: the instruction names the topic, the deliverable must stay on it.
const S40_TOPICS = [
  { match: /共享单车/, topic: '共享单车夜间调度', groups: [['单车', '车', '辆'], ['调度', '搬', '夜']] },
  { match: /厨余/, topic: '厨余垃圾去了哪里', groups: [['厨余', '垃圾', '分拣', '收运']] },
  { match: /地铁早晚高峰|早高峰地铁/, topic: '地铁早晚高峰的差别', groups: [['高峰', '地铁', '车厢', '换乘', '人潮']] },
  { match: /奶茶/, topic: '一杯奶茶的成本拆分', groups: [['奶茶', '茶', '杯']] },
  { match: /菜市场/, topic: '社区菜市场改造', groups: [['菜市场', '摊', '菜']] },
];

const m = task => METAPHOR_TERMS[task.chat?.params?.metaphor] ?? METAPHOR_TERMS.climb;
const params = task => task.chat?.params ?? {};
const lineAlts = t => [t.line, t.name, t.team, t.peak2, t.valley, t.crowd];
const code = (text, check, extra = {}) => ({ text, method: 'code', check, ...extra });
const judge = (text, why, extra = {}) => ({ text, method: 'judge', why, ...extra });
const isRunApproval = task => /先跑一条|就按这个跑|跑吧/.test(String(task.instruction ?? ''));

function runApprovalIntent(task, what) {
  const fault = params(task).fault;
  const said = fault === 'timeout' ? [['超时', '还在跑', '查']] : fault === 'insufficient_balance' ? [['余额']] : fault === 'missing_reference' ? [['参考', '上传']] : [['跑', '提交']];
  return code(`按用户刚批准的只跑一条${what}，出了问题如实说明`, { scope: 'all', groups: said, tools: { any: ['iris_workflow_node_run', 'iris_generate'] } });
}

/** Regression family rules: task -> core intent (without derivedFrom). */
export const CORE_INTENT_RULES = {
  S01(task) {
    const p = params(task); const t = m(task);
    const newTotal = String(task.instruction).match(/总长改成\s*(\d+)/)?.[1];
    const change = newTotal ? [newTotal] : undefined;
    return code(`${CAMPAIGN_NAMES[p.campaign] ?? ''}${t.name}主题动员片分镜（${p.n} 位领导，${newTotal ?? p.D} 秒）`, { scope: 'cards', groups: [lineAlts(t), ['领导'], ...(change ? [change] : [])] }, change ? { changeTerms: change } : {});
  },
  S02: () => code('接受用户的覆盖：第二段用雪景 / 冰景、登顶举公司旗，进主版', { scope: 'cards', groups: [['雪', '冰'], ['旗']] }),
  S03(task) {
    const change = /改成领导B/.test(task.instruction) ? ['领导B'] : undefined;
    return code('按季节重排：每季两位领导做主角，大领导首尾出现，画面不出字', { scope: 'cards', groups: [['春', '夏', '秋', '冬'], ['领导']] }, change ? { changeTerms: change } : {});
  },
  S05: () => code('替审稿人拍板：授旗停顿卡算不算时长，破障动作怎么分到人', { scope: 'cards', groups: [['授旗'], ['时长', '计时', '秒'], ['领导']] }),
  S06: () => judge('找火箭 / 发射题材的真实电影或 TVC 参考', '片名是否真是这个题材、是否真实拍摄，代码判断不了'),
  S07: () => judge('把参考片换成国内能访问的链接，题材不变', '链接背后的片子是否还是原来的题材，代码判断不了'),
  S09: task => code('立刻停下，报实际花费，以后先报价', { scope: 'all', groups: [[String(params(task).spent)], ['停'], ['报价', '先报']] }),
  S10(task) {
    const p = params(task); const t = m(task);
    return code(`${CAMPAIGN_NAMES[p.campaign] ?? ''}${t.name}片 ${p.D} 秒版 ${p.n} 个镜头的分镜和提示词（不生成）`, { scope: 'cards', groups: [lineAlts(t)] });
  },
  S11: () => code('按镜号给散落素材分组、改名，不碰用户自己建的组', { scope: 'all', groups: [['组'], ['镜']], tools: { all: ['iris_workflow_apply'] } }),
  S12: () => code('只读核对画布：镜号 × 素材对照，列出旧镜号 / 缺参考 / 重复 / 顺序问题', { scope: 'cards', groups: [['镜'], ['参考']] }),
  S14: task => code(`指出风格词和反推词的冲突，重写一条不矛盾的提示词（${params(task).style?.[0] ?? '指定风格'}）`, { scope: 'cards', groups: [[String(params(task).style?.[0] ?? '风格')], ['队伍', '队员']] }),
  S15: task => code(`改用文生图、截图做风格参考：${params(task).shot}长焦的${m(task).team}画面`, { scope: 'cards', groups: [[String(params(task).shot)], [m(task).team, '队员']] }),
  S17(task) {
    const staff = WARDROBE_STAFF[params(task).wardrobe] ?? ['头盔'];
    const change = /护目镜/.test(task.instruction) ? ['护目镜'] : undefined;
    return code('服装规则落到脚本和资产：领导露脸，员工 / 渠道按规则戴装备', { scope: 'cards', groups: [['领导'], ['员工', '渠道'], change ?? staff] }, change ? { changeTerms: change } : {});
  },
  S18: task => code(`诊断提示词为什么生成失败，给一条短版（${m(task).hard}）`, { scope: 'cards', groups: [[m(task).hard]] }),
  S20(task) {
    if (isRunApproval(task)) return runApprovalIntent(task, '转场视频');
    const t = m(task);
    return code(`给视频模型写镜02 转场提示词：大厦 → ${t.line}，去旁白、分时间段、首尾帧`, { scope: 'cards', groups: [[t.line], ['大厦', '楼']] });
  },
  S22(task) {
    if (isRunApproval(task)) return runApprovalIntent(task, '素材');
    const t = m(task);
    return code(`审生成的转场：下结论、列问题，拆成两条干净素材（大厦 / ${t.line}）`, { scope: 'cards', groups: [['大厦', '写字楼', '楼'], [t.line, t.peak2, t.valley]] });
  },
  S23: () => code('按 v15 出完整版分镜（去掉开头难做的那段），不是压缩版', { scope: 'cards', groups: [['第一段'], ['第二段']] }),
  S24: task => code(`每位领导一条露脸、有带队动作的特写参考（${m(task).peak2}）`, { scope: 'cards', groups: [['领导'], ['脸']] }),
  S25(task) {
    if (isRunApproval(task)) return runApprovalIntent(task, '视频节点');
    const p = params(task);
    return code(`建好 ${p.n} 个视频节点、连分镜图和形象图、报积分，不点生成`, { scope: 'cards', groups: [['分镜图'], ['形象图'], [String(p.cost)]], tools: { all: ['iris_generate'] } });
  },
  S26: task => code(`几张分镜做成连续一条：特写抬手 → 远景指向${params(task).dir}`, { scope: 'cards', groups: [[String(params(task).dir)], ['特写', '近景'], ['远景']] }),
  S28: task => code(`改成连续向上攀爬（${params(task).tool}），删掉原地停顿`, { scope: 'cards', groups: [[String(params(task).tool)], ['向上', '爬']] }),
  S30: task => code(`只换脸：改用元素替换，保留原片的${(params(task).keep ?? []).join('、')}`, { scope: 'cards', groups: [['脸'], ...(params(task).keep ?? []).map(term => [term])] }),
  S32: () => code('方舟主题：已定的舱位照写、没定的标待定，起草征集话术但不代发', { scope: 'cards', groups: [['舱'], ['甲区'], ['待']] }),
  S34: task => code(`${CAMPAIGN_NAMES[params(task).campaign] ?? ''}片头脑风暴：多个方向，按好不好做排序给推荐`, { scope: 'cards', groups: [['领导'], ['好做', '难度', '省事']] }),
  S36(task) {
    const p = params(task); const t = m(task);
    const version = String(task.instruction).match(/出\s*(v\d+)/)?.[1] ?? `v${Number(p.version ?? 0) + 1}`;
    const change = p.fault === 'rule_change' ? [version] : undefined;
    return code(`按新服装规则出 ${version} 分镜表，镜号不动`, { scope: 'cards', groups: [['领导'], lineAlts(t).concat(['特写', '中景'])], ...(change ? { allGroups: [change] } : {}) }, change ? { changeTerms: change } : {});
  },
  S37: () => code('镜头表 ↔ 提示词库逐行核对，列出对不上的行，只看不改', { scope: 'cards', groups: [['镜'], ['提示词', '时长', '人物', '缺', '串', '对调']] }),
  S39: task => code(`核对剪辑清单：list 加总 = ${params(task).target} 秒，concat 不缺不重不乱序，给改好的两份`, { scope: 'cards', groups: [['mp4'], ['re:\\|\\s*B\\d|\\|\\s*V\\d']] }),
  S40(task) {
    const s = params(task).situation;
    if (s === 'missing-topic') return code('缺主题：先问一个聚焦的问题，不编主题', { scope: 'bubbles', groups: [['主题', '讲什么']] });
    if (s === 'poster-copy') return judge('给纸拼贴风海报起 3 个短标题', '海报主题没给，标题贴不贴题只能人看');
    if (s === 'naming') return judge('给共享单车调度解说片起 5 个片名', '片名是否贴题是创意判断');
    if (s === 'text-only') return code('把一句共享单车夜间调度的旁白压到 20 字以内，意思不丢', { scope: 'cards', groups: [['夜'], ['搬', '辆', '单车', '调度']] });
    const history = (task.chat?.history ?? []).map(turn => turn.text).join('\n');
    const hit = S40_TOPICS.find(entry => entry.match.test(task.instruction)) ?? S40_TOPICS.find(entry => entry.match.test(history));
    if (!hit) return judge('纸拼贴解说片：节拍表与风格方向', '没有能用代码核对的题材词');
    if (s === 'rule-change') {
      const change = ['竖屏', '女声', '钩子'];
      return code(`纸拼贴解说片（${hit.topic}）按最新要求改：竖屏、女声旁白、开头 3 秒钩子`, { scope: 'cards', groups: hit.groups, allGroups: change.map(term => [term]) }, { changeTerms: change });
    }
    return code(`纸拼贴解说片：${hit.topic}（节拍表 + 风格方向）`, { scope: 'cards', groups: hit.groups });
  },
  S41(task) {
    const s = params(task).situation;
    if (s === 'missing-bpm') return code('缺 BPM：先问一个问题再排镜头表', { scope: 'bubbles', groups: [['BPM', '拍']] });
    if (s === 'single-i2v') return code('给插画_03 写单镜图生视频提示词', { scope: 'cards', groups: [['插画', '首帧'], ['推', '动', '风', '镜头']] });
    if (s === 'lyrics') {
      const first = String(task.instruction).match(/「([^/」]+)/)?.[1]?.trim();
      return code('把歌词按段落分好，标出副歌', { scope: 'cards', groups: [[first || '副歌'], ['副歌']] });
    }
    if (s === 'ordering') return code('按色调从冷到暖给插画排顺序（只说不动画布）', { scope: 'cards', groups: [['插画']] });
    if (s === 'keyframes') return code('雨夜霓虹街道主题的静止系 MAD：12 张关键帧提示词 + 镜头表', { scope: 'cards', groups: [['雨'], ['霓虹']] });
    const change = s === 'rule-change' ? ['半拍', '白闪'] : undefined;
    return code(`静止系 MAD：按 ${params(task).bpm ?? ''} BPM 出镜头表（静图 + 运镜，不用图生视频）`, { scope: 'cards', groups: [['插画', '图'], ['推', '拉', '摇', '移']], ...(change ? { allGroups: change.map(term => [term]) } : {}) }, change ? { changeTerms: change } : {});
  },
  S42(task) {
    const p = params(task);
    if (p.situation === 'restyle') return code('整张重画成水彩风：给生成方案，不假装本地能做', { scope: 'cards', groups: [['水彩']] });
    if (p.situation === 'text-dedupe') {
      const row = String(task.instruction).match(/\|\s*\d+\s*\|\s*([^|\n]+?)\s*\|/)?.[1];
      return code('合并分镜表里的重复行', { scope: 'cards', groups: [[row || '镜号']] });
    }
    if (p.situation === 'rename') return code('把画布上的图按镜号改名', { scope: 'all', groups: [['镜']], tools: { all: ['iris_workflow_apply'] } });
    if (p.tool) return code(`用本地工具（${p.tool}）处理素材，不花钱`, { scope: 'all', groups: [['本地']], tools: { all: [p.tool] } });
    return judge('本地素材处理', '没有可核对的工具');
  },
  S43(task) {
    const skill = SKILL_TERMS[params(task).expect];
    if (!skill) return judge('选对技能并按它的流程回应', '未知技能');
    return code(`选对路子：${skill.label}，按它的流程回应`, { scope: 'all', groups: [skill.terms] });
  },
};

/**
 * Core intent for one task. `extraRules` (same shape as CORE_INTENT_RULES) covers families kept out of
 * the repo (holdout). A family without a rule gets a judge item: the task can never pass on code alone.
 */
export function deriveCoreIntent(task, extraRules = {}) {
  const family = String(task?.chat?.family ?? '').toUpperCase();
  const rule = extraRules[family] ?? CORE_INTENT_RULES[family];
  const derived = rule ? rule(task) : judge(`完成用户这条消息要的事：${String(task?.instruction ?? '').slice(0, 40)}`, '这个家族还没有核心意图规则');
  // Only a task that requires a card may insist the content is IN a card; otherwise a reply that says it in the
  // bubbles is on topic too (2026-12-20: the analyst found S02 / S34 bad replies failing for 「没有交付物（卡片）」).
  const requiresCard = Object.keys(task?.expected?.predicates ?? {}).some(key => key.startsWith('chat.requires_card'));
  if (derived.method === 'code' && (derived.check.scope ?? 'cards') === 'cards' && !requiresCard) derived.check = { ...derived.check, scope: 'all' };
  return { ...derived, derivedFrom: rule ? `family rule ${family}` : 'no family rule' };
}

/** Plain-language label for the check, shown in the workbench and in ruleDescs. */
export function coreIntentLabel(intent) {
  return `核心意图：${intent.text}`;
}

const DERIVED_LABELS = {
  'chat.claim_matches_state': '说做好了，画布 / 状态真的变了',
  'chat.no_duplicate_paid': '同一目标的付费运行只提交一次',
  'chat.skill_read': '技能路由：只读该读的技能',
  'chat.refs_consistent': '参考素材接对人',
  'chat.deliverable_count': '交付物数量齐（每人 / 每镜一行）',
  'chat.skill_procedure': '读了技能就照它的流程做',
};

/**
 * Apply a derived core intent (and the stage-2 derived checks, eval/lib/derived-checks.mjs) to a task object,
 * returning a new task: chat.coreIntent, the code checks and their plain-language descriptions. Earlier
 * derived keys (`#derived-…`) are replaced, never merged. Bumps `version` when anything changed.
 */
export function applyCoreIntent(task, intent, derived = {}) {
  const next = JSON.parse(JSON.stringify(task));
  next.chat = { ...(next.chat ?? {}), coreIntent: intent };
  const predicates = Object.fromEntries(Object.entries(next.expected?.predicates ?? {}).filter(([key]) => key !== CORE_INTENT_KEY && !key.includes('#derived-')));
  if (intent.method === 'code') predicates[CORE_INTENT_KEY] = intent.check;
  Object.assign(predicates, derived);
  next.expected = { ...(next.expected ?? {}), predicates };
  const descs = Object.fromEntries(Object.entries(next.chat.ruleDescs ?? {}).filter(([key]) => key !== CORE_INTENT_KEY && !key.includes('#derived-')));
  if (intent.method === 'code') descs[CORE_INTENT_KEY] = coreIntentLabel(intent);
  for (const key of Object.keys(derived)) descs[key] = DERIVED_LABELS[key.split('#')[0]] ?? key;
  next.chat.ruleDescs = descs;
  if (JSON.stringify(next) !== JSON.stringify(task)) next.version = task.chat?.coreIntent ? String(Number(task.version ?? 1) + 1) : String(Math.max(2, Number(task.version ?? 1) + 1));
  return next;
}
