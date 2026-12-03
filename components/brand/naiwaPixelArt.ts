// 奶家人像素画（2026-12-03，规格 docs/design/DESIGN.md §16.5、notes/naiwa-q/）：Iris 自己手画的大头 Q 版像素角色，纯数据，无依赖。
// 只有头 + 一点小脚（不画全身）；1 格深色描边；暖黄头；大眼睛。网格：完整档 16×16，头像档（≤20px）用简化的 10×10（LOD）。
// 参考图只取风格（圆黄头、大眼、软脸颊、像素小生物），没有描摹、没有复制任何既有形象：见 notes/naiwa-q/ip-note.md。
// 表情 = 每个状态一条逐帧精灵条（steps() 播放）；空间飞行用弹簧（styles/naiwa.css 的 --naiwa-flight）。
import { NAIWA_CHARACTERS, type NaiwaCharacter, type NaiwaState, type NaiwaTint } from '../../types/naiwa';

export { NAIWA_CHARACTERS, type NaiwaCharacter };

export const NAIWA_CHARACTER_NAME: Record<NaiwaCharacter, { zho: string; en: string; note: string }> = {
  naiwa: { zho: '奶蛙', en: 'Naiwa', note: '主 Agent · 头顶两颗鼓眼泡' },
  dan: { zho: '奶蛋', en: 'Dan', note: '蛋形头 · 下半截锯齿蛋壳' },
  tu: { zho: '奶兔', en: 'Tu', note: '两只竖长耳' },
  mao: { zho: '奶猫', en: 'Mao', note: '两只三角耳' },
  shu: { zho: '奶鼠', en: 'Shu', note: '两只大圆耳' },
  dou: { zho: '奶豆', en: 'Dou', note: '头顶一根豆芽' },
};

/** 身份色 → 默认角色：业务里只传 tint（naiwaTintFor(sessionId)）也能得到稳定的「角色 + 环色」身份。 */
export const NAIWA_TINT_CHARACTER: Record<NaiwaTint, NaiwaCharacter> = {
  mint: 'naiwa',
  sky: 'dan',
  violet: 'tu',
  peach: 'mao',
  leaf: 'shu',
  rose: 'dou',
};

/** 调色板：8 色（描边 / 暖黄 / 高光 / 阴影 / 奶白 / 腮红 / 舌头 / 汗滴）。瞳孔与描边同色。 */
export const NAIWA_PALETTE = {
  o: '#2a1c12',
  y: '#f8cd4f',
  h: '#ffe9a6',
  s: '#d99b34',
  w: '#fff6e6',
  b: '#f2907c',
  t: '#e2604f',
  c: '#a6dcff',
} as const;
export type NaiwaInk = keyof typeof NAIWA_PALETTE;

export type NaiwaLod = 'micro' | 'full';
/** 完整档 16 格；头像档 10 格。 */
export const NAIWA_GRID: Record<NaiwaLod, number> = { full: 16, micro: 10 };

interface Anchors {
  /** 左右眼左上角（完整档眼睛 4×4，头像档 3×3）。 */
  eyes: [[number, number], [number, number]];
  /** 嘴左上角（完整档 4 宽，头像档 3 宽）。 */
  mouth: [number, number];
  /** 腮红左格（完整档 2×1，头像档 1×1），左右各一。 */
  blush: [[number, number], [number, number]];
}

interface CharacterArt { full: string[]; micro: string[]; anchors: Record<NaiwaLod, Anchors> }

// 图例：. 透明 · o 描边 · y 暖黄 · h 高光 · s 阴影 · w 奶白 · b 腮红（耳内）。每行必须正好 16 / 10 格（naiwaPixelArt 的测试会校验）。
export const NAIWA_ART: Record<NaiwaCharacter, CharacterArt> = {
  // 奶蛙：宽大圆头，两颗鼓眼泡顶在头顶两侧（眼睛就长在泡里），一双小脚。
  naiwa: {
    full: [
      '................',
      '..oooo....oooo..',
      '.oyyyyo..oyyyyo.',
      '.oyyyyyooyyyyyo.',
      'oyyyyyyyyyyyyyyo',
      'oyyyyyyyyyyyyyyo',
      'ohyyyyyyyyyyyyyo',
      'ohyyyyyyyyyyyyyo',
      'oyyyyyyyyyyyyyyo',
      'oyyyyyyyyyyyyyso',
      'osyyyyyyyyyyyyso',
      '.osyyyyyyyyyyso.',
      '..ossyyyyyysso..',
      '...oooooooooo...',
      '....oso..oso....',
      '................',
    ],
    micro: [
      '..........',
      '.ooo..ooo.',
      'oyyyooyyyo',
      'oyyyyyyyyo',
      'oyyyyyyyyo',
      'osyyyyyyso',
      '.oooooooo.',
      '..os..so..',
      '..........',
      '..........',
    ],
    anchors: {
      full: { eyes: [[2, 2], [10, 2]], mouth: [6, 8], blush: [[2, 8], [12, 8]] },
      micro: { eyes: [[1, 2], [6, 2]], mouth: [4, 4], blush: [[1, 4], [8, 4]] },
    },
  },
  // 奶蛋：上窄下宽的蛋形头，下半截是一圈锯齿蛋壳。
  dan: {
    full: [
      '................',
      '.....oooooo.....',
      '...ooyyyyyyoo...',
      '..oyhhyyyyyyyo..',
      '.oyhyyyyyyyyyyo.',
      '.oyyyyyyyyyyyyo.',
      'oyyyyyyyyyyyyyyo',
      'oyyyyyyyyyyyyyyo',
      'oyyyyyyyyyyyyyyo',
      'oywyyywyywyyywyo',
      'owwwwwwwwwwwwwwo',
      '.owwwwwwwwwwwwo.',
      '..oowwwwwwwwoo..',
      '....oooooooo....',
      '.....oso.oso....',
      '................',
    ],
    micro: [
      '..........',
      '...oooo...',
      '.ooyyyyoo.',
      'oyyyyyyyyo',
      'oyyyyyyyyo',
      'oyyyyyyyyo',
      'owywyywywo',
      '.owwwwwwo.',
      '..oooooo..',
      '..........',
    ],
    anchors: {
      full: { eyes: [[3, 4], [9, 4]], mouth: [6, 8], blush: [[2, 8], [12, 8]] },
      micro: { eyes: [[1, 3], [6, 3]], mouth: [4, 5], blush: [[1, 5], [8, 5]] },
    },
  },
  // 奶兔：两只竖长耳（耳内腮红色），头略小。
  tu: {
    full: [
      '...ooo...ooo....',
      '..oyyo..oyyo....',
      '..obyo..obyo....',
      '..obyo..obyo....',
      '..oyyoooyyyoo...',
      '.ooyyyyyyyyyyoo.',
      'oyyyyyyyyyyyyyyo',
      'oyyyyyyyyyyyyyyo',
      'ohyyyyyyyyyyyyyo',
      'oyyyyyyyyyyyyyyo',
      'oyyyyyyyyyyyyyso',
      '.osyyyyyyyyyyso.',
      '..ossyyyyyysso..',
      '...oooooooooo...',
      '....oso..oso....',
      '................',
    ],
    micro: [
      '.ooo..ooo.',
      '.obo..obo.',
      'ooyooooyoo',
      'oyyyyyyyyo',
      'oyyyyyyyyo',
      'oyyyyyyyyo',
      'osyyyyyyso',
      '.oooooooo.',
      '..os..so..',
      '..........',
    ],
    anchors: {
      full: { eyes: [[2, 6], [10, 6]], mouth: [6, 11], blush: [[2, 11], [12, 11]] },
      micro: { eyes: [[1, 3], [6, 3]], mouth: [4, 5], blush: [[1, 5], [8, 5]] },
    },
  },
  // 奶猫：两只三角耳。
  mao: {
    full: [
      '................',
      '.oo..........oo.',
      '.oyo........oyo.',
      '.obyo......oyyo.',
      '.obyyoooooooybo.',
      'oyyyyyyyyyyyyyyo',
      'oyyyyyyyyyyyyyyo',
      'ohyyyyyyyyyyyyyo',
      'ohyyyyyyyyyyyyyo',
      'oyyyyyyyyyyyyyyo',
      'oyyyyyyyyyyyyyso',
      '.osyyyyyyyyyyso.',
      '..ossyyyyyysso..',
      '...oooooooooo...',
      '....oso..oso....',
      '................',
    ],
    micro: [
      '..........',
      'oo......oo',
      'obo....obo',
      'oyyooooyyo',
      'oyyyyyyyyo',
      'oyyyyyyyyo',
      'osyyyyyyso',
      '.oooooooo.',
      '..os..so..',
      '..........',
    ],
    anchors: {
      full: { eyes: [[2, 6], [10, 6]], mouth: [6, 10], blush: [[2, 10], [12, 10]] },
      micro: { eyes: [[1, 4], [6, 4]], mouth: [4, 6], blush: [[1, 6], [8, 6]] },
    },
  },
  // 奶鼠：两只大圆耳（耳内腮红色）。
  shu: {
    full: [
      '.oooo......oooo.',
      'oyyyyo....oyyyyo',
      'oybbyo....oybbyo',
      'oybbyooooooybbyo',
      '.oyyyyyyyyyyyyo.',
      '.oyyyyyyyyyyyyo.',
      'oyyyyyyyyyyyyyyo',
      'ohyyyyyyyyyyyyyo',
      'ohyyyyyyyyyyyyyo',
      'oyyyyyyyyyyyyyyo',
      'oyyyyyyyyyyyyyso',
      '.osyyyyyyyyyyso.',
      '..ossyyyyyysso..',
      '...oooooooooo...',
      '....oso..oso....',
      '................',
    ],
    micro: [
      '..........',
      '.oo....oo.',
      'obbo..obbo',
      'oyyooooyyo',
      'oyyyyyyyyo',
      'oyyyyyyyyo',
      'osyyyyyyso',
      '.oooooooo.',
      '..os..so..',
      '..........',
    ],
    anchors: {
      full: { eyes: [[2, 5], [10, 5]], mouth: [6, 10], blush: [[2, 10], [12, 10]] },
      micro: { eyes: [[1, 4], [6, 4]], mouth: [4, 6], blush: [[1, 6], [8, 6]] },
    },
  },
  // 奶豆：圆头顶一根豆芽（两片小叶），叶子是高光色。
  dou: {
    full: [
      '......oo.oo.....',
      '.....ohhohho....',
      '......ooyoo.....',
      '....oooooooo....',
      '..ooyyyyyyyyoo..',
      '.oyhyyyyyyyyyyo.',
      'oyhyyyyyyyyyyyyo',
      'oyyyyyyyyyyyyyyo',
      'oyyyyyyyyyyyyyyo',
      'oyyyyyyyyyyyyyyo',
      'oyyyyyyyyyyyyyso',
      '.osyyyyyyyyyyso.',
      '..ossyyyyyysso..',
      '...oooooooooo...',
      '....oso..oso....',
      '................',
    ],
    micro: [
      '..........',
      '..ohooho..',
      '...oooo...',
      '.ooyyyyoo.',
      'oyyyyyyyyo',
      'oyyyyyyyyo',
      'osyyyyyyso',
      '.oooooooo.',
      '..os..so..',
      '..........',
    ],
    anchors: {
      full: { eyes: [[2, 6], [10, 6]], mouth: [6, 10], blush: [[2, 10], [12, 10]] },
      micro: { eyes: [[1, 4], [6, 4]], mouth: [4, 6], blush: [[1, 6], [8, 6]] },
    },
  },
};

// ── 脸 ──
export type NaiwaEye = 'open' | 'wide' | 'blink' | 'happy' | 'x' | 'sleep' | 'half';
export type NaiwaMouth = 'smile' | 'flat' | 'o' | 'grin' | 'wavy' | 'side';
export type NaiwaOverlay = 'z1' | 'z2' | 'dot1' | 'dot2' | 'dot3' | 'spark1' | 'spark2' | 'sweat' | 'speed';
export type NaiwaLook = [number, number];

export interface NaiwaExpr {
  eyes: NaiwaEye;
  mouth: NaiwaMouth;
  /** 瞳孔方向（-1 / 0 / 1）；follow = 跟随调用方给的看向（飞行目标 / 节点）。 */
  look?: NaiwaLook | 'follow';
  blush?: boolean;
  /** 整只上下挪几格（点头、跳、睡沉）。 */
  dy?: number;
  /** 落地压扁 / 起跳拉长：从头的中段抽掉 / 复制一行。 */
  squash?: 'squash' | 'stretch';
  overlay?: NaiwaOverlay;
}

// 眼睛字形：完整档 4×4、头像档 3×3。p = 瞳孔（描边色），w = 眼白，o = 描边，. = 不改底色。瞳孔位置由 look 决定。
const EYE_FULL: Record<Exclude<NaiwaEye, 'open' | 'wide' | 'half'>, { left: string[]; right?: string[] }> = {
  blink: { left: ['....', '....', 'oooo', '....'] },
  sleep: { left: ['....', '....', '....', 'oooo'] },
  happy: { left: ['....', '.oo.', 'o..o', '....'] },
  // 出错：4×4 的「×」眼——最小也认得出，比 >< 更不像在笑。
  x: { left: ['o..o', '.oo.', '.oo.', 'o..o'] },
};
// 头像档眼睛 3 宽 × 2 高：瞳孔 1×2 竖条最显眼；>< 在两行里画不下，改成「v」皱眼（与笑眼 ^ 正好相反）。
const EYE_MICRO: Record<Exclude<NaiwaEye, 'open' | 'wide' | 'half'>, { left: string[]; right?: string[] }> = {
  blink: { left: ['...', 'ooo'] },
  sleep: { left: ['...', 'ooo'] },
  happy: { left: ['.o.', 'o.o'] },
  x: { left: ['o.o', '.o.'] },
};

const MOUTH_FULL: Record<NaiwaMouth, string[]> = {
  smile: ['o..o', '.oo.'],
  flat: ['....', '.oo.'],
  o: ['.oo.', '.oo.'],
  grin: ['oooo', 'otto', '.oo.'],
  wavy: ['.o.o', 'o.o.'],
  side: ['..oo', '....'],
};
const MOUTH_MICRO: Record<NaiwaMouth, string[]> = {
  smile: ['oo'],
  flat: ['oo'],
  o: ['oo', 'oo'],
  grin: ['oo', 'tt'],
  wavy: ['o.', '.o'],
  side: ['.o'],
};

/** 叠层小字形（画在头外：右上 / 左侧）；只在完整档出现。坐标相对精灵左上角，可以是负数或超出 16。 */
const OVERLAYS: Record<NaiwaOverlay, { x: number; y: number; rows: string[] }> = {
  z1: { x: 15, y: 0, rows: ['ww.', '.w.', '.ww'] },
  z2: { x: 17, y: -3, rows: ['wwww', '..w.', '.w..', 'wwww'] },
  dot1: { x: 15, y: 0, rows: ['w...', '....'] },
  dot2: { x: 15, y: 0, rows: ['w.w.', '....'] },
  dot3: { x: 15, y: 0, rows: ['w.w.w', '.....'] },
  spark1: { x: -2, y: -1, rows: ['.w.', 'www', '.w.'] },
  spark2: { x: 15, y: -2, rows: ['.w.', 'www', '.w.'] },
  sweat: { x: 15, y: 3, rows: ['.c', 'cc', 'cc'] },
  speed: { x: -4, y: 6, rows: ['www.', '....', '.www', '....', 'ww..'] },
};

export type NaiwaGrid = string[];

function put(grid: string[][], x: number, y: number, ink: string) {
  if (ink === '.' || y < 0 || y >= grid.length || x < 0 || x >= grid[0].length) return;
  grid[y][x] = ink;
}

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

function drawEye(grid: string[][], lod: NaiwaLod, at: [number, number], kind: NaiwaEye, look: NaiwaLook, side: 'left' | 'right') {
  const [x0, y0] = at;
  const n = lod === 'full' ? 4 : 3;
  const h = lod === 'full' ? 4 : 2;
  if (kind === 'open' || kind === 'wide' || kind === 'half') {
    // 眼白：完整档 4×4 去四角（圆眼）；头像档在下面单独画。
    if (lod === 'full') for (let y = 0; y < h; y += 1) for (let x = 0; x < n; x += 1) {
      const corner = n === 4 && (x === 0 || x === 3) && (y === 0 || y === 3);
      if (!corner) put(grid, x0 + x, y0 + y, 'w');
    }
    if (lod === 'full') {
      // 2×2 瞳孔在 4×4 眼里能走 0–2 格；look 0 = 正中偏下一格以内取整。
      const px = 1 + look[0];
      const py = 1 + look[1];
      for (let y = 0; y < 2; y += 1) for (let x = 0; x < 2; x += 1) put(grid, x0 + px + x, y0 + py + y, 'o');
      if (kind === 'wide') put(grid, x0 + px, y0 + py, 'w'); // 瞳孔里一点高光：亮晶晶
      if (kind === 'half') for (let x = 0; x < n; x += 1) put(grid, x0 + x, y0, 'o'); // 眼皮压下来：专注
    } else {
      // 头像档（20px）：眼窝 3 格里画一块 2×2 的黑亮眼珠 + 左上 1 格高光——最小尺寸下最好认；正视时靠内侧，左右看时整块挪。
      const left = side === 'left';
      const bx = look[0] < 0 ? x0 : look[0] > 0 ? x0 + 1 : left ? x0 + 1 : x0;
      for (let y = 0; y < 2; y += 1) for (let x = 0; x < 2; x += 1) put(grid, bx + x, y0 + y, 'o');
      if (kind !== 'half') put(grid, bx, y0, 'w');
    }
    return;
  }
  const table = lod === 'full' ? EYE_FULL : EYE_MICRO;
  const glyph = side === 'right' && table[kind].right ? table[kind].right! : table[kind].left;
  // 闭眼 / 笑眼 / ><：先把眼窝涂回头色，再画字形（鼓眼泡里不留眼白）。
  for (let y = 0; y < h; y += 1) for (let x = 0; x < n; x += 1) if (grid[y0 + y]?.[x0 + x] === 'w') grid[y0 + y][x0 + x] = 'y';
  glyph.forEach((row, y) => [...row].forEach((ink, x) => put(grid, x0 + x, y0 + y, ink)));
}

function shiftRows(rows: string[][], dy: number): string[][] {
  if (!dy) return rows;
  const width = rows[0].length;
  const empty = () => Array.from({ length: width }, () => '.');
  const out = rows.map(() => empty());
  rows.forEach((row, y) => { const ty = y + dy; if (ty >= 0 && ty < rows.length) out[ty] = [...row]; });
  return out;
}

/** 压扁：抽掉头中段一行，上面的整体下移一格；拉长：复制那一行，上面的整体上移一格。 */
function squashRows(rows: string[][], mode: 'squash' | 'stretch', lod: NaiwaLod): string[][] {
  const mid = lod === 'full' ? 9 : 4;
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

export interface NaiwaFrame { grid: NaiwaGrid; overlay?: { x: number; y: number; rows: string[] } }

/** 合成一帧：底图 + 腮红 + 眼 + 嘴，再做压扁 / 拉长 / 上下挪。follow 用调用方给的 look。 */
export function naiwaComposeFrame(character: NaiwaCharacter, lod: NaiwaLod, expr: NaiwaExpr, follow: NaiwaLook = [0, 0]): NaiwaFrame {
  const art = NAIWA_ART[character];
  const anchors = art.anchors[lod];
  let rows = (lod === 'full' ? art.full : art.micro).map(row => [...row]);
  const look = clampLook(expr.look === 'follow' || expr.look === undefined ? follow : expr.look);
  if (expr.blush !== false) {
    const w = lod === 'full' ? 2 : 1;
    for (const [bx, by] of anchors.blush) for (let x = 0; x < w; x += 1) if (rows[by]?.[bx + x] === 'y' || rows[by]?.[bx + x] === 'h' || rows[by]?.[bx + x] === 's') rows[by][bx + x] = 'b';
  }
  drawEye(rows, lod, anchors.eyes[0], expr.eyes, look, 'left');
  drawEye(rows, lod, anchors.eyes[1], expr.eyes, look, 'right');
  const mouth = (lod === 'full' ? MOUTH_FULL : MOUTH_MICRO)[expr.mouth];
  const [mx, my] = anchors.mouth;
  mouth.forEach((row, y) => [...row].forEach((ink, x) => put(rows, mx + x, my + y, ink)));
  if (expr.squash) rows = squashRows(rows, expr.squash, lod);
  if (expr.dy) rows = shiftRows(rows, expr.dy);
  const frame: NaiwaFrame = { grid: rows.map(row => row.join('')) };
  if (expr.overlay && lod === 'full') {
    const base = OVERLAYS[expr.overlay];
    // 速度线画在运动方向的反侧。
    frame.overlay = expr.overlay === 'speed' && look[0] < 0 ? { ...base, x: 16, rows: base.rows.map(row => [...row].reverse().join('')) } : base;
  }
  return frame;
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
  if (frame.overlay) emit(frame.overlay.rows, frame.overlay.x, frame.overlay.y);
  return (Object.keys(NAIWA_PALETTE) as NaiwaInk[]).filter(ink => byInk.has(ink)).map(ink => ({ ink, d: byInk.get(ink)!.join('') }));
}

/**
 * 光学居中：按不透明格子的质心（视觉重量）而不是包围盒把头放到环 / 头像的正中。
 * 返回格子单位的偏移（乘以每格像素后四舍五入到整像素，保证像素不糊）。用每个角色的静止帧算，换表情不抖。
 */
export function naiwaOpticalOffset(character: NaiwaCharacter, lod: NaiwaLod): { x: number; y: number } {
  const grid = naiwaComposeFrame(character, lod, { eyes: 'open', mouth: 'smile' }).grid;
  let sx = 0; let sy = 0; let n = 0;
  grid.forEach((row, y) => [...row].forEach((ink, x) => {
    if (ink === '.') return;
    // 描边与深色瞳孔视觉更重，按 1.25 计；脚（只有描边和阴影色的那一行）只算一半——它是暗示，不是头。
    const feet = !row.includes('y') && !row.includes('w') && row.includes('s');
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

const O: NaiwaExpr = { eyes: 'open', mouth: 'smile', look: 'follow' };
const rep = (expr: NaiwaExpr, k: number) => Array.from({ length: k }, () => expr);

function idleFrames(): NaiwaExpr[] {
  // 4.8s：两拍一换的轻点头（0 / 上 1 格），第 28 帧眨眼一下。
  return Array.from({ length: 30 }, (_, i) => ({ ...O, dy: Math.floor(i / 5) % 2 ? -1 : 0, eyes: i === 27 ? 'blink' : 'open' }));
}

export const NAIWA_STRIPS: Record<NaiwaState, NaiwaStrip> = {
  idle: { frameMs: 160, frames: idleFrames(), loop: true, rest: 0 },
  // 睡着：闭眼下沉一格，头顶 z 一大一小交替。
  queued: { frameMs: 800, frames: [{ eyes: 'sleep', mouth: 'flat', dy: 1, overlay: 'z1', blush: false }, { eyes: 'sleep', mouth: 'flat', dy: 1, overlay: 'z2', blush: false }], loop: true, rest: 0 },
  // 听：眼睛亮晶晶正视，嘴「o」，轻点头。
  listening: { frameMs: 350, frames: [{ eyes: 'wide', mouth: 'o', look: [0, 0] }, { eyes: 'wide', mouth: 'o', look: [0, 0], dy: 1 }, { eyes: 'wide', mouth: 'o', look: [0, 0] }, { eyes: 'wide', mouth: 'o', look: [0, 0] }], loop: true, rest: 0 },
  // 想：往左上看 → 眨眼 → 往右上看 → 回正；嘴歪；头顶 … 一点点加。
  thinking: {
    frameMs: 300,
    frames: [
      ...rep({ eyes: 'open', mouth: 'side', look: [-1, -1], overlay: 'dot1' }, 2),
      ...rep({ eyes: 'open', mouth: 'side', look: [-1, -1], overlay: 'dot2' }, 2),
      { eyes: 'blink', mouth: 'side', overlay: 'dot3' },
      ...rep({ eyes: 'open', mouth: 'side', look: [1, -1], overlay: 'dot3' }, 3),
      ...rep({ eyes: 'open', mouth: 'flat', look: [1, -1], overlay: 'dot1' }, 2),
      ...rep({ eyes: 'open', mouth: 'flat', look: [0, 0], overlay: 'dot2' }, 2),
    ],
    loop: true,
    rest: 5,
  },
  // 干活：眼皮压下来（专注），瞳孔左右扫读，忙碌小跳。
  working: {
    frameMs: 200,
    frames: [
      { eyes: 'half', mouth: 'flat', look: [-1, 1] },
      { eyes: 'half', mouth: 'flat', look: [-1, 1], dy: -1 },
      { eyes: 'half', mouth: 'flat', look: [0, 1] },
      { eyes: 'half', mouth: 'flat', look: [1, 1], dy: -1 },
      { eyes: 'half', mouth: 'flat', look: [1, 1] },
      { eyes: 'half', mouth: 'flat', look: [1, 1], dy: -1 },
      { eyes: 'half', mouth: 'flat', look: [0, 1] },
      { eyes: 'half', mouth: 'flat', look: [-1, 1], dy: -1 },
    ],
    loop: true,
    rest: 2,
  },
  // 飞：蹲（预备）→ 拉长冲出去（速度线，瞳孔看目标）→ 回正。与 --naiwa-flight 的 520ms 对齐。
  moving: {
    frameMs: 104,
    frames: [
      { eyes: 'open', mouth: 'flat', look: 'follow', squash: 'squash' },
      { eyes: 'wide', mouth: 'o', look: 'follow', squash: 'stretch', overlay: 'speed' },
      { eyes: 'wide', mouth: 'o', look: 'follow', squash: 'stretch', overlay: 'speed' },
      { eyes: 'open', mouth: 'o', look: 'follow', overlay: 'speed' },
      { eyes: 'open', mouth: 'smile', look: 'follow' },
      { eyes: 'open', mouth: 'smile', look: 'follow' },
    ],
    loop: false,
    rest: 5,
  },
  // 放下：压扁 → 弹起 → 眨眼 → 站好。
  placing: {
    frameMs: 105,
    frames: [
      { ...O, squash: 'squash' },
      { ...O, squash: 'stretch', dy: -1 },
      { ...O, eyes: 'blink' },
      O,
      O,
    ],
    loop: false,
    rest: 4,
  },
  // 问：眼睛亮晶晶看向右下的卡片，嘴「o」；静止，偶尔眨眼。
  asking: { frameMs: 200, frames: [...rep({ eyes: 'wide', mouth: 'o', look: [1, 1] }, 19), { eyes: 'blink', mouth: 'o' }], loop: true, rest: 0 },
  // 批：同样看着卡片，嘴抿着笑（等你点头）。
  approval: { frameMs: 200, frames: [...rep({ eyes: 'wide', mouth: 'smile', look: [1, 1] }, 19), { eyes: 'blink', mouth: 'smile' }], loop: true, rest: 0 },
  // 完成：「啊哈」——先瞪眼一下，再眯眼大笑跳起、两边冒星星、落地压扁，停在笑脸。
  done: {
    frameMs: 96,
    frames: [
      { eyes: 'wide', mouth: 'o', look: [0, -1] },
      { eyes: 'happy', mouth: 'grin', squash: 'stretch', dy: -1, overlay: 'spark1' },
      { eyes: 'happy', mouth: 'grin', dy: -2, overlay: 'spark2' },
      { eyes: 'happy', mouth: 'grin', dy: -1, overlay: 'spark1' },
      { eyes: 'happy', mouth: 'grin', squash: 'squash' },
      { eyes: 'happy', mouth: 'grin' },
    ],
    loop: false,
    rest: 5,
  },
  // 出错：>< 眼、波浪嘴、一滴汗；静止（环断成身份色虚线，红只在徽标上）。
  error: { frameMs: 320, frames: [{ eyes: 'x', mouth: 'wavy', overlay: 'sweat', blush: false }], loop: false, rest: 0 },
  // 停：闭眼、下沉一格、不笑。
  stopped: { frameMs: 320, frames: [{ eyes: 'blink', mouth: 'flat', dy: 1, blush: false }], loop: false, rest: 0 },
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
