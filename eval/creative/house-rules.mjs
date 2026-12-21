// Iris house rules for creative output (browser-safe, no Node imports).
//
// What 「按 Iris 风格」 means in the workbench's anonymous A/B (评测工作台 → 生成 → 两两比较), and what an
// expectation tagged origin = "iris-convention" in eval/creative/briefs.json stands for. These are OUR conventions,
// gathered from Iris's bundled creative skills and from Cinetic's evaluation (github.com/Leonxlnx/cinetic, MIT,
// docs/evaluation.md); the baseline agent was never told them. So a gap on these rules is partly a gap in
// instructions: read it as an upper bound, never as proof that people prefer the Iris output.
//
// A brand, colour, typeface or reference the user supplies always beats a house rule (rule H10).
// Bump HOUSE_RULES_VERSION whenever a rule is added, removed or reworded; the rules ledger
// (eval/creative/rules-ledger.json) records which finding produced which rule in which version.

export const HOUSE_RULES_VERSION = '0.1.0';

export const HOUSE_RULES = [
  { id: 'H1', text: '不批准不花钱：付费生成前先列出要生成什么、用哪个模型、估算多少钱，用户点头并给上限才跑。', source: 'Iris AGENTS / kernel 付费规则' },
  { id: 'H2', text: '规格照 brief；brief 没说时横屏 1920×1080、竖屏 1080×1920，恒定 30 fps。', source: 'Iris 惯例（Cinetic 默认 60 fps，Iris 取 30）' },
  { id: 'H3', text: '视频颜色标 BT.709（色彩空间 / 原色 / 传递都是 bt709，tv 范围），不然播放时偏色。', source: 'Cinetic probe.py' },
  { id: 'H4', text: '发平台的片子整体响度 -14 LUFS（±1.5），真峰值 ≤ -1 dBTP，结尾 50 ms 低于 -40 dBFS、不爆音。', source: 'Cinetic docs/evaluation.md' },
  { id: 'H5', text: '不卡顿：运动段内冻结帧 ≤ 1%；除有意的黑场外不出现超过 0.5 s 的黑帧；第一帧不是黑场。', source: 'Cinetic probe.py --motion；Iris 惯例' },
  { id: 'H6', text: '剪点落在节拍和乐句上（≤ 2 帧 @30 fps），按乐句剪而不是每拍都剪，最大的画面落在最重的拍上。', source: 'beat-sync-editing、still-mad 技能' },
  { id: 'H7', text: '画面文字少而慢：一次 1–4 个词，每段至少可读 1 s；中文字幕每行 ≤ 15 字、每条 ≤ 2 行。', source: 'subtitle-translation 技能；Cinetic 片段规则' },
  { id: 'H8', text: '生成的图画面不出字（没有伪文字、水印），除非用户要字。', source: 'Iris 生成库里的任务写法' },
  { id: 'H9', text: '同一角色多张图用同一组参考，脸、发型、服装、配色不漂。', source: 'Iris 关键帧 / 三视图流程' },
  { id: 'H10', text: '用户给的品牌、颜色、字体、logo、参考优先于以上所有惯例，并在交付说明里写明哪些是按用户提供的。', source: 'Cinetic brand-supplied 例外' },
  { id: 'H11', text: '本地素材只读：不改、不覆盖原文件，输出写新文件。', source: 'creative-media-prep 技能；Iris 文件夹授权' },
  { id: 'H12', text: '发布片 / 更新片里产品名在前 25% 时长内出现在画面上或被念出；结尾的名字或版本号停够 1.5 s。', source: 'Cinetic 1.0.0 规则' },
  { id: 'H13', text: '演示用真实 Iris 界面，界面字在 1080p 下约 ≥ 20 px，不用假的仪表盘或漂浮卡片。', source: 'Cinetic 产品真实性条目；Iris 惯例' },
  { id: 'H14', text: '竖屏的字和关键画面离顶边 ≥ 220 px、离底边 ≥ 420 px（平台按钮区）。', source: 'Cinetic Quire Streaks 条目' },
];

/** Reason tags for an A/B reason: taste = a preference people may reasonably disagree on (kept as recorded
 * disagreement); craft = a fault anyone could point at in the frames / audio / files (a rule candidate). */
export const REASON_TAGS = ['taste', 'craft'];
export const REASON_TAG_LABELS = { taste: '口味', craft: '手艺' };

/** A/B judging modes: neutral = only the brief; house = the brief plus HOUSE_RULES on screen. */
export const COMPARISON_MODES = ['neutral', 'house'];
export const COMPARISON_MODE_LABELS = { neutral: '中立', house: '按 Iris 风格' };
