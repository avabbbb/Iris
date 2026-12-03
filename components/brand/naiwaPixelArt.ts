// 奶家人像素画（2026-12-03 第二版，规格 docs/design/DESIGN.md §16.4 / §16.5、项目 notes `naiwa-q/`）：Iris 自己手画的大头 Q 版像素角色，纯数据，无依赖。
// 奶蛙的身体语言（用户 2026-12-03 16:48 纠正）：一整团暖黄的「子弹 / 圆顶」形——头和身体是同一团，没有脖子，没有耳朵 / 角 / 头顶鼓包；
// 圆圆的顶；小小的绿眼睛（绿虹膜 + 深色瞳孔 + 一点白边）分得很开，长在圆顶两侧，呆呆的；细细一条嘴（开心时张大嘴笑）；浅奶油色肚皮；
// 灰褐色的小短手小短脚；底部两侧微微外撇。其余家人共用这副身体，只差一个小特征（蛋壳 / 兔耳 / 猫耳 / 鼠耳 / 豆芽）。
// 参考图只取风格，没有描摹、没有复制任何既有形象：见 notes/naiwa-q/ip-note.md。
// 没有外环（2026-12-03 起）：身份 = 哪个家人 + 身上一小块身份色（`i`，小叶子 / 发夹），状态 = 逐帧动作 + 姿势 + 旁边一个小像素字形（… ! ? ✓ zZ），都画在精灵里。
import { NAIWA_CHARACTERS, type NaiwaCharacter, type NaiwaState, type NaiwaTint } from '../../types/naiwa';

export { NAIWA_CHARACTERS, type NaiwaCharacter };

export const NAIWA_CHARACTER_NAME: Record<NaiwaCharacter, { zho: string; en: string; note: string }> = {
  naiwa: { zho: '奶蛙', en: 'Naiwa', note: '主 Agent · 圆顶一团、两侧小绿眼' },
  dan: { zho: '奶蛋', en: 'Dan', note: '下半身套着锯齿蛋壳' },
  tu: { zho: '奶兔', en: 'Tu', note: '一对短兔耳' },
  mao: { zho: '奶猫', en: 'Mao', note: '一对三角猫耳' },
  shu: { zho: '奶鼠', en: 'Shu', note: '两侧大圆耳' },
  dou: { zho: '奶豆', en: 'Dou', note: '头顶一根豆芽' },
};

/** 身份色 → 默认角色：业务里只传 tint（naiwaTintFor(sessionId)）也能得到稳定的「家人 + 身份色小饰物」。 */
export const NAIWA_TINT_CHARACTER: Record<NaiwaTint, NaiwaCharacter> = {
  mint: 'naiwa',
  sky: 'dan',
  violet: 'tu',
  peach: 'mao',
  leaf: 'shu',
  rose: 'dou',
};

/**
 * 调色板。o 只给五官（瞳孔、嘴、闭眼线、× 眼），身体没有描边。身体：暖黄 / 高光 / 阴影 / 奶油肚皮 / 灰褐手脚；脸：绿眼 / 白边 / 腮红 / 舌头；
 * 字形：汗滴 / 阳光「!」/ 薄荷「✓」/ 灰「zZ」与思考云；`i` = 身份色（跟着 --naiwa-tint 走）。没有投影（TapNow 的小生物也没有：平平地站在画布上）。
 */
export const NAIWA_PALETTE = {
  o: '#3b2a14',
  y: '#f6d84a',
  h: '#fff1a8',
  s: '#dcae2e',
  k: '#fbefc6',
  n: '#6b6250',
  g: '#74b843',
  w: '#fffaf0',
  b: '#f4a48e',
  t: '#e0604f',
  c: '#a6dcff',
  a: '#ffc94a',
  m: '#3ad9c9',
  z: '#c9c2b0',
  i: 'var(--naiwa-tint, #3ad9c9)',
} as const;
export type NaiwaInk = keyof typeof NAIWA_PALETTE;

export type NaiwaLod = 'micro' | 'full';
/** 完整档 16 格；头像档 10 格。 */
export const NAIWA_GRID: Record<NaiwaLod, number> = { full: 16, micro: 10 };

interface Anchors {
  /** 左右眼左上角（完整档 3×3 绿圈 + 瞳孔，头像档 2×1）。 */
  eyes: [[number, number], [number, number]];
  /** 嘴左上角（2 格宽的嘴；更宽的嘴向左让 1 格）。 */
  mouth: [number, number];
}

interface CharacterArt { full: string[]; micro: string[] }

/** 所有家人共用一副身体，所以眼睛 / 嘴 / 手的位置也共用。 */
export const NAIWA_ANCHORS: Record<NaiwaLod, Anchors> = {
  full: { eyes: [[3, 5], [10, 5]], mouth: [7, 8] },
  micro: { eyes: [[2, 3], [6, 3]], mouth: [4, 5] },
};

// 没有深色描边（对齐 TapNow 小生物的做法：形状靠填色本身读出来，顶左一溜高光、右下一溜阴影、底下一排灰褐小脚）。
// 图例：. 透明 · y 暖黄 · h 高光 · s 阴影 · k 奶油肚皮 · n 灰褐手脚 · w 奶白（蛋壳）· b 耳内粉 · g 豆芽绿 · i 身份色。
// 每行必须正好 16 / 10 格（tests/naiwaAgentSystem.test.tsx 会校验）。没有投影行。
export const NAIWA_ART: Record<NaiwaCharacter, CharacterArt> = {
  // 奶蛙：子弹 / 圆顶形的一整团，第 1 行就是圆顶顶端（上面什么都没有：没有眼泡、没有角）；底部两侧微撇；奶油肚皮；灰褐小脚。
  // 身份色是右上斜坡上的一片两格小叶子。
  naiwa: {
    full: [
      '................',
      '......hhyy......',
      '....hhhyyyiy....',
      '...hhyyyyyyiy...',
      '..hhyyyyyyyyyy..',
      '..hyyyyyyyyyyy..',
      '..yyyyyyyyyyyy..',
      '..yyyyyyyyyyys..',
      '..yyyyyyyyyyss..',
      '..yyyyyyyyyyss..',
      '..yyyykkkkyyss..',
      '.yyyykkkkkkysss.',
      '.yyyykkkkkkysss.',
      '..ssssssssssss..',
      '...nnnn..nnnn...',
      '................',
    ],
    micro: [
      '..........',
      '...hhyy...',
      '..hyyyiy..',
      '.hyhyyyyy.',
      '.yyyyyyyy.',
      '.yyyyyyss.',
      '.yyyyyyss.',
      'yyykkkkyss',
      '.ssssssss.',
      '..nn..nn..',
    ],
  },
  // 奶蛋：同一副身体，下半身套着一圈锯齿蛋壳（代替奶油肚皮）。
  dan: {
    full: [
      '................',
      '.....hhyyyy.....',
      '....hhhyyyiy....',
      '...hhyyyyyyiy...',
      '..hhyyyyyyyyyy..',
      '..hyyyyyyyyyyy..',
      '..yyyyyyyyyyyy..',
      '..yyyyyyyyyyys..',
      '..yyyyyyyyyyss..',
      '..yywyywyywyss..',
      '..ywwwwwwwwwws..',
      '..ywwwwwwwwwws..',
      '.ywwwwwwwwwwwws.',
      '..ssssssssssss..',
      '...nnnn..nnnn...',
      '................',
    ],
    micro: [
      '..........',
      '...hhyy...',
      '..hyyyiy..',
      '.hyhyyyyy.',
      '.yyyyyyyy.',
      '.yyyyyyss.',
      '.ywywywws.',
      'ywwwwwwwws',
      '.ssssssss.',
      '..nn..nn..',
    ],
  },
  // 奶兔：一对短兔耳（耳内粉）立在圆顶两肩；身份色是两耳之间的一道小发夹。
  tu: {
    full: [
      '...hh......yy...',
      '...hbhhhyyyby...',
      '...hbhyyyyyby...',
      '...hyhhyyiiyy...',
      '...hyhyyyyyyy...',
      '..hyhyyyyyyyyy..',
      '..yyyyyyyyyyyy..',
      '..yyyyyyyyyyys..',
      '..yyyyyyyyyyss..',
      '..yyyyyyyyyyss..',
      '..yyyykkkkyyss..',
      '.yyyykkkkkkysss.',
      '.yyyykkkkkkysss.',
      '..ssssssssssss..',
      '...nnnn..nnnn...',
      '................',
    ],
    micro: [
      '.hh....yy.',
      '.hbhhyyby.',
      '..hyyiyy..',
      '.hyhyyyyy.',
      '.yyyyyyyy.',
      '.yyyyyyss.',
      '.yyyyyyss.',
      'yyykkkkyss',
      '.ssssssss.',
      '..nn..nn..',
    ],
  },
  // 奶猫：一对三角猫耳。
  mao: {
    full: [
      '...h........y...',
      '...hh.hhyy.yy...',
      '...hbhyyyyyby...',
      '...hyhhyyiiyy...',
      '...hyhyyyyyyy...',
      '..hyhyyyyyyyyy..',
      '..yyyyyyyyyyyy..',
      '..yyyyyyyyyyys..',
      '..yyyyyyyyyyss..',
      '..yyyyyyyyyyss..',
      '..yyyykkkkyyss..',
      '.yyyykkkkkkysss.',
      '.yyyykkkkkkysss.',
      '..ssssssssssss..',
      '...nnnn..nnnn...',
      '................',
    ],
    micro: [
      '..........',
      '.h.hhyy.y.',
      '.hhyyiyyy.',
      '.hyhyyyyy.',
      '.yyyyyyyy.',
      '.yyyyyyss.',
      '.yyyyyyss.',
      'yyykkkkyss',
      '.ssssssss.',
      '..nn..nn..',
    ],
  },
  // 奶鼠：圆顶两侧各一只大圆耳（耳内粉）。
  shu: {
    full: [
      '................',
      '......hhyy......',
      '.hhhhhyyyyyyyyy.',
      'hbbhyhhyyiiyybby',
      'hbbhyhyyyyyyybby',
      '.hhyhyyyyyyyyyy.',
      '..yyyyyyyyyyyy..',
      '..yyyyyyyyyyys..',
      '..yyyyyyyyyyss..',
      '..yyyyyyyyyyss..',
      '..yyyykkkkyyss..',
      '.yyyykkkkkkysss.',
      '.yyyykkkkkkysss.',
      '..ssssssssssss..',
      '...nnnn..nnnn...',
      '................',
    ],
    micro: [
      '..........',
      'hh.hhyy.yy',
      'hbhyyiyyby',
      '.hyhyyyyy.',
      '.yyyyyyyy.',
      '.yyyyyyss.',
      '.yyyyyyss.',
      'yyykkkkyss',
      '.ssssssss.',
      '..nn..nn..',
    ],
  },
  // 奶豆：圆顶上插着一根豆芽（两片绿叶 + 灰褐的茎）。
  dou: {
    full: [
      '.....ggngg......',
      '.....hhnyyy.....',
      '....hhhyyyiy....',
      '...hhyyyyyyiy...',
      '..hhyyyyyyyyyy..',
      '..hyyyyyyyyyyy..',
      '..yyyyyyyyyyyy..',
      '..yyyyyyyyyyys..',
      '..yyyyyyyyyyss..',
      '..yyyyyyyyyyss..',
      '..yyyykkkkyyss..',
      '.yyyykkkkkkysss.',
      '.yyyykkkkkkysss.',
      '..ssssssssssss..',
      '...nnnn..nnnn...',
      '................',
    ],
    micro: [
      '...gng....',
      '...hhyy...',
      '..hyyyiy..',
      '.hyhyyyyy.',
      '.yyyyyyyy.',
      '.yyyyyyss.',
      '.yyyyyyss.',
      'yyykkkkyss',
      '.ssssssss.',
      '..nn..nn..',
    ],
  },
};

// ── 脸、手、旁边的小字形 ──
/** open 呆呆正视 · wide 睁大（多一行眼白）· half 眼皮压下来（专注 / 不耐烦）· blink / sleep 闭眼 · happy 笑眯 ^ · x 出错 × · confused 一大一小（「？」）· angry 压低的斜眉 + 半眯。 */
export type NaiwaEye = 'open' | 'wide' | 'blink' | 'sleep' | 'happy' | 'x' | 'half' | 'confused' | 'angry';
/** line 细细一条（默认，呆）· o 小圆嘴 · laugh 张大嘴笑（表情包里最常见的那个）· side 歪嘴 · wavy 波浪 · frown 撇嘴。 */
export type NaiwaMouth = 'line' | 'o' | 'laugh' | 'side' | 'wavy' | 'frown';
/** chin 托腮（手在嘴边）· belly 两手搭在肚子上 · type1 / type2 两手一上一下敲 · cheer 两手举起 · cross 抱臂 · scratch 挠头。 */
export type NaiwaHands = 'chin' | 'belly' | 'type1' | 'type2' | 'cheer' | 'cross' | 'scratch';
export type NaiwaOverlay = 'z1' | 'z2' | 'dot1' | 'dot2' | 'dot3' | 'brush1' | 'brush2' | 'flag' | 'question' | 'bang' | 'check' | 'spark1' | 'spark2' | 'sweat' | 'speed' | 'wave1' | 'wave2';
export type NaiwaLook = [number, number];

export interface NaiwaExpr {
  eyes: NaiwaEye;
  mouth: NaiwaMouth;
  /** 瞳孔方向（-1 / 0 / 1）；follow = 跟随调用方给的看向（飞行目标 / 节点）。 */
  look?: NaiwaLook | 'follow';
  hands?: NaiwaHands;
  /** 腮红（只在开心时）。 */
  blush?: boolean;
  /** 整只上下挪几格（点头、跳）。 */
  dy?: number;
  /** 压扁 / 拉长：从身体中段抽掉 / 复制一行（睡着、落地、起跳）。 */
  squash?: 'squash' | 'stretch';
  /** 精灵旁边的小像素字形（状态的主要信号之一，代替原来的外环与徽标）。 */
  overlay?: NaiwaOverlay | NaiwaOverlay[];
}

type Glyph = { x: number; y: number; rows: string[] };

/** 完整档的字形：坐标相对精灵左上角（可以是负数或超出 16）；画在右上方、头外面。 */
const OVERLAYS_FULL: Partial<Record<NaiwaOverlay, Glyph>> = {
  z1: { x: 14, y: 0, rows: ['zzz', '..z', '.z.', 'zzz'] },
  z2: { x: 15, y: -4, rows: ['zzzz', '...z', '..z.', '.z..', 'zzzz'] },
  // 思考：右上方一朵灰色像素云（2 格小尾巴指向头），里面的深色点一个一个加（TapNow 的 thinking 就是这朵云 + 身子歪一下）。
  dot1: { x: 12, y: -5, rows: ['.zzzzzzz.', 'zzzzzzzzz', 'zozzzzzzz', 'zzzzzzzzz', '.zzzzzzz.', 'zz.......', 'z........'] },
  dot2: { x: 12, y: -5, rows: ['.zzzzzzz.', 'zzzzzzzzz', 'zozzozzzz', 'zzzzzzzzz', '.zzzzzzz.', 'zz.......', 'z........'] },
  dot3: { x: 12, y: -5, rows: ['.zzzzzzz.', 'zzzzzzzzz', 'zozzozzoz', 'zzzzzzzzz', '.zzzzzzz.', 'zz.......', 'z........'] },
  // 干活：手边一支像素画笔（灰褐笔杆 + 身份色笔头）在一块棋盘格小图上涂（TapNow 的 working 道具）。
  brush1: { x: 14, y: 4, rows: ['..n', '.n.', 'i..', '...', 'akak', 'kaka', 'akak'] },
  brush2: { x: 13, y: 5, rows: ['..n', '.n.', 'i..', 'akak', 'kaka', 'akak'] },
  question: { x: 14, y: -4, rows: ['.ww.', 'w..w', '..w.', '....', '..w.'] },
  bang: { x: 15, y: -4, rows: ['aa', 'aa', 'aa', '..', 'aa'] },
  // 完成（TapNow：举着一面棋盘格终点旗）：灰褐旗杆 + 黑白格旗面，举在右手边。完整档用旗，头像档用薄荷「✓」。
  flag: { x: 14, y: -2, rows: ['nwow', 'nowo', 'nwow', 'n...', 'n...', 'n...', 'n...'] },
  spark1: { x: -3, y: 0, rows: ['.w.', 'www', '.w.'] },
  spark2: { x: -2, y: -3, rows: ['.w.', 'www', '.w.'] },
  sweat: { x: 14, y: 3, rows: ['.c', 'cc', 'cc'] },
  speed: { x: -4, y: 6, rows: ['www.', '....', '.www', '....', 'ww..'] },
  wave1: { x: 15, y: 5, rows: ['w.', '.w', '.w', 'w.'] },
  wave2: { x: 15, y: 4, rows: ['w..', '.w.', '..w', '..w', '.w.', 'w..'] },
};
/** 头像档（20px）的字形：更小，画在右上角外的 3 格边距里。只给需要一眼认出的状态。 */
const OVERLAYS_MICRO: Partial<Record<NaiwaOverlay, Glyph>> = {
  z1: { x: 9, y: -1, rows: ['zzz', '..z', '.z.', 'zzz'] },
  z2: { x: 9, y: -3, rows: ['zzz', '..z', '.z.', 'zzz'] },
  dot1: { x: 8, y: -3, rows: ['.zzz.', 'zozzz', '.zzz.', 'z....'] },
  dot2: { x: 8, y: -3, rows: ['.zzz.', 'zozoz', '.zzz.', 'z....'] },
  dot3: { x: 8, y: -3, rows: ['.zzz.', 'zozoz', '.zzz.', 'z....'] },
  brush1: { x: 9, y: 2, rows: ['.n', 'i.', 'ak'] },
  brush2: { x: 9, y: 3, rows: ['.n', 'ik'] },
  question: { x: 9, y: -3, rows: ['ww.', '..w', '.w.', '...', '.w.'] },
  bang: { x: 10, y: -3, rows: ['a', 'a', 'a', '.', 'a'] },
  check: { x: 9, y: -2, rows: ['..m', 'm.m', '.m.'] },
  sweat: { x: 9, y: 2, rows: ['c', 'c'] },
};

/** 手（灰褐 n）：完整档 / 头像档各一套位置，所有家人共用。[x, y, rows]，. = 不改。 */
const HANDS: Record<NaiwaLod, Record<NaiwaHands, Array<[number, number, string[]]>>> = {
  full: {
    chin: [[4, 11, ['n']], [5, 10, ['n']], [6, 9, ['nn']]],
    belly: [[3, 10, ['n']], [4, 11, ['nn']], [12, 10, ['n']], [10, 11, ['nn']]],
    type1: [[4, 9, ['nn']], [10, 10, ['nn']]],
    type2: [[4, 10, ['nn']], [10, 9, ['nn']]],
    cheer: [[0, 5, ['n', 'n', 'o']], [15, 5, ['n', 'n', 'o']]],
    cross: [[4, 10, ['nn']], [5, 11, ['nnnn']], [10, 10, ['nn']]],
    scratch: [[13, 4, ['n', 'n']], [12, 3, ['n']]],
  },
  micro: {
    chin: [[4, 6, ['nn']]],
    belly: [[2, 6, ['n']], [7, 6, ['n']]],
    type1: [[2, 5, ['n']], [7, 6, ['n']]],
    type2: [[2, 6, ['n']], [7, 5, ['n']]],
    cheer: [[0, 3, ['n']], [9, 3, ['n']]],
    cross: [[3, 6, ['nnnn']]],
    scratch: [[8, 1, ['n']]],
  },
};

const MOUTH_FULL: Record<NaiwaMouth, Glyph> = {
  line: { x: 0, y: 0, rows: ['oo'] },
  o: { x: 0, y: 0, rows: ['oo', 'oo'] },
  laugh: { x: -1, y: 0, rows: ['oooo', 'otto', '.oo.'] },
  side: { x: 1, y: 0, rows: ['oo'] },
  wavy: { x: -1, y: 0, rows: ['o.o.', '.o.o'] },
  frown: { x: -1, y: 0, rows: ['.oo.', 'o..o'] },
};
const MOUTH_MICRO: Record<NaiwaMouth, Glyph> = {
  line: { x: 0, y: 0, rows: ['oo'] },
  o: { x: 0, y: 0, rows: ['oo', 'oo'] },
  laugh: { x: 0, y: 0, rows: ['oo', 'tt'] },
  side: { x: 1, y: 0, rows: ['o'] },
  wavy: { x: 0, y: 0, rows: ['o.', '.o'] },
  frown: { x: 0, y: 0, rows: ['.o', 'o.'] },
};

export type NaiwaGrid = string[];

function put(grid: string[][], x: number, y: number, ink: string) {
  if (ink === '.' || y < 0 || y >= grid.length || x < 0 || x >= grid[0].length) return;
  grid[y][x] = ink;
}
function stamp(grid: string[][], x: number, y: number, rows: string[]) {
  rows.forEach((row, dy) => [...row].forEach((ink, dx) => put(grid, x + dx, y + dy, ink)));
}
const mirror = (rows: string[]) => rows.map(row => [...row].reverse().join(''));

function clampLook(look: NaiwaLook): NaiwaLook {
  const c = (v: number) => (v > 0.33 ? 1 : v < -0.33 ? -1 : 0);
  return [c(look[0]), c(look[1])];
}

/** 把看向（任意向量）量化成瞳孔偏移 -1 / 0 / 1。 */
export function naiwaLookFrom(dx: number, dy: number): NaiwaLook {
  const len = Math.hypot(dx, dy);
  if (!Number.isFinite(len) || len < 1e-6) return [0, 0];
  return clampLook([dx / len, dy / len]);
}

/** 一只眼睛：完整档 3×3 实心绿眼 + 1 格瞳孔（睁大时外上角多一格白高光），头像档 2×1（绿 + 瞳孔，正视时瞳孔靠鼻梁一侧）。两只眼分得很开、呆呆地正视。 */
function eyeRows(lod: NaiwaLod, kind: NaiwaEye, look: NaiwaLook, side: 'left' | 'right'): Glyph {
  const inner = side === 'left' ? 1 : 0;
  const col = look[0] < 0 ? 0 : look[0] > 0 ? 1 : inner;
  if (lod === 'micro') {
    // 头像档：眼睛只有 2×1，紧挨描边，所以闭眼 / 笑眼 / 眯眼都画成一横（靠嘴、腮红和旁边的字形区分），出错是两道往中间斜的「> <」。
    switch (kind) {
      case 'blink':
      case 'sleep':
      case 'happy':
      case 'angry':
        return { x: 0, y: 0, rows: ['oo'] };
      case 'x':
        return side === 'left' ? { x: 0, y: 0, rows: ['o.', '.o'] } : { x: 0, y: 0, rows: ['.o', 'o.'] };
      case 'wide':
        return { x: 0, y: 0, rows: [col === 0 ? 'ow' : 'wo'] };
      case 'confused':
        return side === 'left' ? { x: 0, y: 0, rows: [col === 0 ? 'ow' : 'wo'] } : { x: 0, y: 0, rows: ['oo'] };
      default:
        return { x: 0, y: 0, rows: [col === 0 ? 'og' : 'go'] };
    }
  }
  // 完整档：3×3 实心绿眼 + 1 格深色瞳孔；眼睛长在圆顶两侧、离边一格（分得很开，但在脸上，不是贴在轮廓上的鼓包）。
  // 2026-12-03 迭代：原来「上两角白边 + 十字绿」放大后像皱眉的十字，换成实心方眼，2px / 格时读成圆圆的绿眼珠，更呆。
  const ring = (filledCorners = false): string[][] => {
    // 睁大（wide）时外上角一格白高光。
    const cells = [['g', 'g', 'g'], ['g', 'g', 'g'], ['g', 'g', 'g']];
    if (filledCorners) cells[0][side === 'left' ? 0 : 2] = 'w';
    cells[1 + look[1]][1 + look[0]] = 'o';
    return cells;
  };
  const join = (cells: string[][]) => cells.map(r => r.join(''));
  switch (kind) {
    case 'blink':
    case 'sleep':
      return { x: 0, y: 1, rows: ['ooo'] };
    case 'happy':
      return { x: 0, y: 0, rows: ['.o.', 'o.o'] };
    case 'x':
      return { x: 0, y: 0, rows: ['o.o', '.o.', 'o.o'] };
    case 'wide':
      return { x: 0, y: 0, rows: join(ring(true)) };
    case 'half': {
      const cells = ring(); cells[0] = ['o', 'o', 'o'];
      return { x: 0, y: 0, rows: join(cells) };
    }
    case 'angry': {
      // 斜眉往鼻梁一侧压低（外高内低），眼皮压下来一行。
      const cells = ring(); cells[0] = side === 'left' ? ['.', 'o', 'o'] : ['o', 'o', '.'];
      return { x: 0, y: -1, rows: [side === 'left' ? 'o..' : '..o', ...join(cells)] };
    }
    case 'confused':
      return side === 'left' ? { x: 0, y: 0, rows: join(ring(true)) } : { x: 0, y: 1, rows: ['ooo'] };
    default:
      return { x: 0, y: 0, rows: join(ring()) };
  }
}

function shiftRows(rows: string[][], dy: number): string[][] {
  if (!dy) return rows;
  const width = rows[0].length;
  const out = rows.map(() => Array.from({ length: width }, () => '.'));
  rows.forEach((row, y) => { const ty = y + dy; if (ty >= 0 && ty < rows.length) out[ty] = [...row]; });
  return out;
}

/** 压扁：抽掉身体中段一行，上面的整体下移一格；拉长：复制那一行，上面的整体上移一格。 */
function squashRows(rows: string[][], mode: 'squash' | 'stretch', lod: NaiwaLod): string[][] {
  const mid = lod === 'full' ? 8 : 4;
  const out = rows.map(row => [...row]);
  const width = out[0].length;
  if (mode === 'squash') {
    for (let y = mid; y > 0; y -= 1) out[y] = [...out[y - 1]];
    out[0] = Array.from({ length: width }, () => '.');
  } else {
    for (let y = 0; y < mid; y += 1) out[y] = [...out[y + 1]];
  }
  return out;
}

export interface NaiwaFrame { grid: NaiwaGrid; overlays?: Glyph[] }

/** 合成一帧：底图 → 眼 → 嘴 → 手 → 腮红，再压扁 / 拉长 / 上下挪。follow 用调用方给的 look。 */
export function naiwaComposeFrame(character: NaiwaCharacter, lod: NaiwaLod, expr: NaiwaExpr, follow: NaiwaLook = [0, 0]): NaiwaFrame {
  const anchors = NAIWA_ANCHORS[lod];
  let rows = NAIWA_ART[character][lod].map(row => [...row]);
  const look = clampLook(expr.look === 'follow' || expr.look === undefined ? follow : expr.look);
  (['left', 'right'] as const).forEach((side, index) => {
    const [ax, ay] = anchors.eyes[index];
    // eyeRows 已按左右眼各自画好（瞳孔靠鼻梁一侧、斜眉往中间压），这里不再镜像。
    const glyph = eyeRows(lod, expr.eyes, look, side);
    stamp(rows, ax + glyph.x, ay + glyph.y, glyph.rows);
  });
  const mouth = (lod === 'full' ? MOUTH_FULL : MOUTH_MICRO)[expr.mouth];
  stamp(rows, anchors.mouth[0] + mouth.x, anchors.mouth[1] + mouth.y, mouth.rows);
  if (expr.hands) for (const [x, y, glyph] of HANDS[lod][expr.hands]) stamp(rows, x, y, glyph);
  if (expr.blush) {
    const [lx, ly] = anchors.eyes[0];
    const [rx] = anchors.eyes[1];
    const by = ly + (lod === 'full' ? 3 : 1);
    for (const bx of lod === 'full' ? [lx, rx + 2] : [lx, rx + 1]) if (rows[by]?.[bx] === 'y' || rows[by]?.[bx] === 'h') rows[by][bx] = 'b';
  }
  if (expr.squash) rows = squashRows(rows, expr.squash, lod);
  if (expr.dy) rows = shiftRows(rows, expr.dy);
  const frame: NaiwaFrame = { grid: rows.map(row => row.join('')) };
  const names = expr.overlay ? (Array.isArray(expr.overlay) ? expr.overlay : [expr.overlay]) : [];
  const table = lod === 'full' ? OVERLAYS_FULL : OVERLAYS_MICRO;
  const overlays = names.flatMap(name => {
    const base = table[name];
    if (!base) return [];
    // 速度线画在运动方向的反侧。
    return [name === 'speed' && look[0] < 0 ? { ...base, x: 16, rows: mirror(base.rows) } : base];
  });
  if (overlays.length) frame.overlays = overlays;
  return frame;
}

/** 领队的金色小王冠（TapNow 多 Agent 组织图里领队戴王冠）：戴在圆顶上，跟着身体一起跳 / 压扁。主 Agent 奶蛙当领队时戴。 */
const CROWN: Record<NaiwaLod, Glyph> = {
  full: { x: 5, y: -1, rows: ['a.aa.a', 'aaaaaa'] },
  micro: { x: 3, y: -1, rows: ['a..a', 'aaaa'] },
};
export function naiwaWithCrown(frame: NaiwaFrame, lod: NaiwaLod, expr: NaiwaExpr): NaiwaFrame {
  const shift = (expr.dy ?? 0) + (expr.squash === 'squash' ? 1 : expr.squash === 'stretch' ? -1 : 0);
  const crown = { ...CROWN[lod], y: CROWN[lod].y + shift };
  return { ...frame, overlays: [crown, ...(frame.overlays ?? [])] };
}

/** 一帧 → 每种颜色一条 path（横向合并连续格子），给 SVG 用。 */
export function naiwaFramePaths(frame: NaiwaFrame): Array<{ ink: NaiwaInk; d: string }> {
  const byInk = new Map<NaiwaInk, string[]>();
  const emit = (rows: string[], ox: number, oy: number) => rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ink = row[x];
      if (ink === '.') { x += 1; continue; }
      let end = x + 1;
      while (end < row.length && row[end] === ink) end += 1;
      const list = byInk.get(ink as NaiwaInk) ?? [];
      list.push(`M${x + ox} ${y + oy}h${end - x}v1h${x - end}z`);
      byInk.set(ink as NaiwaInk, list);
      x = end;
    }
  });
  emit(frame.grid, 0, 0);
  for (const glyph of frame.overlays ?? []) emit(glyph.rows, glyph.x, glyph.y);
  return (Object.keys(NAIWA_PALETTE) as NaiwaInk[]).filter(ink => byInk.has(ink)).map(ink => ({ ink, d: byInk.get(ink)!.join('') }));
}

/**
 * 光学居中：按不透明格子的质心（视觉重量）而不是包围盒把身体放到框的正中。
 * 返回格子单位的偏移（乘以每格像素后四舍五入到整像素，保证像素不糊）。用每个角色的静止帧算，换表情不抖。
 */
export function naiwaOpticalOffset(character: NaiwaCharacter, lod: NaiwaLod): { x: number; y: number } {
  const grid = naiwaComposeFrame(character, lod, { eyes: 'open', mouth: 'line' }).grid;
  let sx = 0; let sy = 0; let n = 0;
  grid.forEach((row, y) => [...row].forEach((ink, x) => {
    if (ink === '.') return;
    // 深色五官视觉更重，按 1.25 计；脚那一行（没有暖黄）只算一半——它是暗示，不是身体。
    const feet = !/[yhk]/.test(row) && row.includes('n');
    const weight = (ink === 'o' ? 1.25 : 1) * (feet ? 0.5 : 1);
    sx += (x + 0.5) * weight; sy += (y + 0.5) * weight; n += weight;
  }));
  const g = NAIWA_GRID[lod];
  return { x: g / 2 - sx / n, y: g / 2 - sy / n };
}

// ── 每个状态的逐帧精灵条 ──
export interface NaiwaStrip {
  /** 每帧时长（ms）：精灵条按 steps(帧数) 等长播放，想停久一点就重复那一帧。 */
  frameMs: number;
  frames: NaiwaExpr[];
  loop: boolean;
  /** 减弱动效时停在哪一帧（读得最清楚的那一帧）。 */
  rest: number;
}

const O: NaiwaExpr = { eyes: 'open', mouth: 'line', look: 'follow' };
const rep = (expr: NaiwaExpr, k: number) => Array.from({ length: k }, () => expr);

function idleFrames(): NaiwaExpr[] {
  // 4.8s：两拍一换的轻点头（0 / 上 1 格）；中间往左瞟一下、再往右瞟一下（呆呆地看），第 28 帧眨眼。
  return Array.from({ length: 30 }, (_, i) => ({
    ...O,
    dy: Math.floor(i / 5) % 2 ? -1 : 0,
    look: i >= 10 && i < 14 ? [-1, 0] as NaiwaLook : i >= 18 && i < 22 ? [1, 0] as NaiwaLook : 'follow',
    eyes: i === 27 ? 'blink' : 'open',
  }));
}

export const NAIWA_STRIPS: Record<NaiwaState, NaiwaStrip> = {
  idle: { frameMs: 160, frames: idleFrames(), loop: true, rest: 0 },
  // 排队 = 睡着：闭眼、身子塌低一格（压扁），旁边 z 一大一小交替。
  queued: { frameMs: 800, frames: [{ eyes: 'sleep', mouth: 'line', squash: 'squash', overlay: 'z1' }, { eyes: 'sleep', mouth: 'line', squash: 'squash', overlay: 'z2' }], loop: true, rest: 0 },
  // 听：眼睛睁大正视、小圆嘴、轻点头，旁边一道声波一闪一闪。
  listening: {
    frameMs: 350,
    frames: [
      { eyes: 'wide', mouth: 'o', look: [0, 0], overlay: 'wave1' },
      { eyes: 'wide', mouth: 'o', look: [0, 0], dy: -1, overlay: 'wave2' },
      { eyes: 'wide', mouth: 'o', look: [0, 0], overlay: 'wave1' },
      { eyes: 'wide', mouth: 'line', look: [0, 0], overlay: 'wave2' },
    ],
    loop: true,
    rest: 0,
  },
  // 想：托腮（表情包里的那个）——手在嘴边，往左上看 → 眨眼 → 往右上看 → 回正；右上一朵灰色像素思考云，里面的点一个一个加；身子往云那边歪（CSS，styles/naiwa.css）。
  thinking: {
    frameMs: 300,
    frames: [
      ...rep({ eyes: 'open', mouth: 'side', hands: 'chin', look: [-1, -1], overlay: 'dot1' }, 2),
      ...rep({ eyes: 'open', mouth: 'side', hands: 'chin', look: [-1, -1], overlay: 'dot2' }, 2),
      { eyes: 'blink', mouth: 'side', hands: 'chin', overlay: 'dot3' },
      ...rep({ eyes: 'open', mouth: 'side', hands: 'chin', look: [1, -1], overlay: 'dot3' }, 3),
      ...rep({ eyes: 'open', mouth: 'line', hands: 'chin', look: [1, -1], overlay: 'dot1' }, 2),
      ...rep({ eyes: 'open', mouth: 'line', hands: 'chin', look: [0, 0], overlay: 'dot2' }, 2),
    ],
    loop: true,
    rest: 5,
  },
  // 干活（TapNow：拿着道具在节点角上忙）：眼睛闭成一条线（使劲干活），隔一会儿睁眼看一下手里的画布；一支画笔在棋盘格小图上一上一下地涂，忙碌小跳。
  working: {
    frameMs: 200,
    frames: [
      { eyes: 'blink', mouth: 'line', overlay: 'brush1' },
      { eyes: 'blink', mouth: 'line', overlay: 'brush2', dy: -1 },
      { eyes: 'blink', mouth: 'line', overlay: 'brush1' },
      { eyes: 'half', mouth: 'line', look: [1, 1], overlay: 'brush2' },
      { eyes: 'blink', mouth: 'line', overlay: 'brush1' },
      { eyes: 'blink', mouth: 'line', overlay: 'brush2', dy: -1 },
      { eyes: 'blink', mouth: 'line', overlay: 'brush1' },
      { eyes: 'half', mouth: 'line', look: [1, 1], overlay: 'brush2' },
    ],
    loop: true,
    rest: 1,
  },
  // 飞：蹲（预备）→ 拉长冲出去（速度线，瞳孔看目标）→ 回正。与 --naiwa-flight 的 520ms 对齐。
  moving: {
    frameMs: 104,
    frames: [
      { eyes: 'open', mouth: 'line', look: 'follow', squash: 'squash' },
      { eyes: 'wide', mouth: 'o', look: 'follow', squash: 'stretch', overlay: 'speed' },
      { eyes: 'wide', mouth: 'o', look: 'follow', squash: 'stretch', overlay: 'speed' },
      { eyes: 'open', mouth: 'o', look: 'follow', overlay: 'speed' },
      { eyes: 'open', mouth: 'line', look: 'follow' },
      { eyes: 'open', mouth: 'line', look: 'follow' },
    ],
    loop: false,
    rest: 5,
  },
  // 放下：压扁 → 弹起 → 眨眼 → 站好。
  placing: {
    frameMs: 105,
    frames: [
      { ...O, squash: 'squash', hands: 'belly' },
      { ...O, squash: 'stretch', dy: -1 },
      { ...O, eyes: 'blink' },
      O,
      O,
    ],
    loop: false,
    rest: 4,
  },
  // 问 = 卡住等你（表情包里的「？」）：一只眼睁大一只眯着、歪嘴、挠头，旁边一个白色「?」；偶尔眨眼。
  asking: {
    frameMs: 200,
    frames: [
      ...rep({ eyes: 'confused', mouth: 'side', look: [1, 0], hands: 'scratch', overlay: 'question' }, 9),
      ...rep({ eyes: 'confused', mouth: 'side', look: [1, 0], overlay: 'question' }, 10),
      { eyes: 'blink', mouth: 'side', overlay: 'question' },
    ],
    loop: true,
    rest: 0,
  },
  // 批 = 卡住等你点头（「好笑吗？」那张）：压低的斜眉、半眯、抱臂、嘴抿成一条，旁边阳光色「!」。
  approval: {
    frameMs: 200,
    frames: [...rep({ eyes: 'angry', mouth: 'line', look: [1, 0], hands: 'cross', overlay: 'bang' }, 19), { eyes: 'blink', mouth: 'line', hands: 'cross', overlay: 'bang' }],
    loop: true,
    rest: 0,
  },
  // 完成：「啊哈」——先瞪眼，再张大嘴笑（眯眼 + 腮红）举手跳起、身边冒星星、举起一面棋盘格终点旗（头像档是薄荷「✓」），落地压扁，停在大笑。
  done: {
    frameMs: 96,
    frames: [
      { eyes: 'wide', mouth: 'o', look: [0, -1] },
      { eyes: 'happy', mouth: 'laugh', hands: 'cheer', blush: true, squash: 'stretch', dy: -1, overlay: ['spark1', 'flag', 'check'] },
      { eyes: 'happy', mouth: 'laugh', hands: 'cheer', blush: true, dy: -2, overlay: ['spark2', 'flag', 'check'] },
      { eyes: 'happy', mouth: 'laugh', hands: 'cheer', blush: true, dy: -1, overlay: ['spark1', 'flag', 'check'] },
      { eyes: 'happy', mouth: 'laugh', hands: 'belly', blush: true, squash: 'squash', overlay: ['flag', 'check'] },
      { eyes: 'happy', mouth: 'laugh', hands: 'belly', blush: true, overlay: ['flag', 'check'] },
    ],
    loop: false,
    rest: 5,
  },
  // 出错：× 眼、波浪嘴、一滴汗；静止。没有红环——失败读的是脸。
  error: { frameMs: 320, frames: [{ eyes: 'x', mouth: 'wavy', overlay: 'sweat' }], loop: false, rest: 0 },
  // 停：闭眼、塌低一格、嘴一条（CSS 再把它灰下去）。
  stopped: { frameMs: 320, frames: [{ eyes: 'blink', mouth: 'line', squash: 'squash' }], loop: false, rest: 0 },
};

/** 落地：从 moving 换到别的状态时先播这一小段（压扁 → 拉长 → 站好），再进新状态。 */
export const NAIWA_LAND_STRIP: NaiwaStrip = {
  frameMs: 100,
  frames: [{ ...O, squash: 'squash' }, { ...O, squash: 'stretch' }, O, O],
  loop: false,
  rest: 3,
};
export const NAIWA_LAND_MS = NAIWA_LAND_STRIP.frameMs * (NAIWA_LAND_STRIP.frames.length - 1);

/** 一条精灵条的总时长（循环：一圈；一次：到最后一帧停住）。 */
export function naiwaStripMs(strip: NaiwaStrip): number {
  return strip.frameMs * (strip.loop ? strip.frames.length : Math.max(1, strip.frames.length - 1));
}
