// 守卫（2026-12-05 用户「Hark 聊天复刻差得远」）：主聊天整页照 Hark 录屏 1:1——藏青 → 雾紫壁纸，气泡是同一块深炭玻璃
// （助手 70%、用户低档 + 薄荷），15/19.5 字、14/16 内边距、18px 圆角矩形（不是胶囊）、居中 520 列、13px 节奏、日期分隔、
// 顶部深炭轨道 + 近白选中段、composer 浮动玻璃条；不透明 / 减少透明度退路；只作用在聊天视图。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chatDividerBefore, chatDayLabel } from '../components/workflow/chatDividers';

const strip = (file: string) => readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip('styles/chatGlassMotion.css');
const token = (name: string) => css.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1].trim() ?? '';
// 主聊天页的 Hark 值写在 .iris-chat-page 上（:root 是画布 Agent 框等非整页场景的默认值）
const pageBlock = css.match(/:root:root:root \.iris-chat-page \{([^}]*)\}/)?.[1] ?? '';
const pageToken = (name: string) => pageBlock.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1].trim() ?? '';

describe('Hark replica v2 · chat page', () => {
  it('the thread sits on Hark’s blue → lavender wallpaper, only in the chat view, with a solid fallback', () => {
    expect(token('chat-wallpaper')).toMatch(/^linear-gradient\(180deg, #1b2b55 0%.*100%\)$/s);
    // 只有暗色（2026-12-08）：壁纸每个色标都要是深色（相对亮度 < 0.05），不能再渐变到浅灰 #9d989d
    expect(token('chat-wallpaper')).not.toMatch(/#9d989d/i);
    for (const m of token('chat-wallpaper').matchAll(/#([0-9a-f]{6})/gi)) {
      const [r, g, b] = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      expect(0.2126 * r + 0.7152 * g + 0.0722 * b, m[0]).toBeLessThan(0.05);
    }
    // 第 2 轮：Hark 顶部没有暗色径向压角，壁纸只是一条竖向渐变
    expect(token('chat-wallpaper')).not.toMatch(/radial-gradient/);
    expect(token('chat-wallpaper-fallback')).toMatch(/^#[0-9a-f]{6}$/);
    expect(css).toMatch(/\.app-shell:has\(\.studio-layout\[data-view='chat'\]\) \{[^}]*background-color: var\(--chat-wallpaper-fallback\);[^}]*background-image: var\(--chat-wallpaper\);/);
    // more contrast → a darker plain wallpaper
    expect(css).toMatch(/@media \(prefers-contrast: more\) \{\s*:root \{ --chat-wallpaper: linear-gradient\(180deg, #121a33, #1b2240\)/);
  });

  it('bubbles: one charcoal at two strengths, Hark geometry, rounded rectangle (radius < half a one-line bubble)', () => {
    expect(token('chat-glass-assistant')).toBe('rgba(26, 26, 27, 0.7)');
    expect(token('chat-glass-user')).toMatch(/^color-mix\(in srgb, var\(--chat-mint\) \d+%, rgba\(20, 24, 28, 0\.5\)\)$/);
    expect(pageToken('chat-bubble-pad')).toBe('14px 16px');
    expect(pageToken('chat-bubble-font')).toBe('15px');
    expect(pageToken('chat-bubble-lh')).toBe('1.3');
    const radius = parseFloat(pageToken('chat-bubble-radius'));
    const oneLine = 14 * 2 + 15 * 1.3; // ≈ 47.5px
    expect(radius).toBeLessThan(oneLine / 2 - 4);
    expect(pageToken('chat-bubble-gap')).toBe('13px');
    expect(pageToken('chat-bubble-max')).toBe('83%');
    expect(pageToken('chat-bubble-edge')).toBe('none');
    // 画布 Agent 框（非整页）保持 v1 的默认几何，不被整页复刻带走
    expect(token('chat-bubble-max')).toBe('100%');
    expect(token('chat-column')).toBe('520px');
  });

  it('long threads stay cheap: bubbles never get a live backdrop-filter', () => {
    for (const re of [/\.workflow-agent__message--assistant:has\(> \.agent-md\) \{([^}]*)\}/g, /\.workflow-agent__message--user > p \{([^}]*)\}/g]) {
      for (const m of css.matchAll(re)) expect(m[1]).not.toMatch(/backdrop-filter: (?!none)/);
    }
  });

  it('opaque fallbacks for reduced transparency', () => {
    const reduced = [...css.matchAll(/@media \(prefers-reduced-transparency: reduce\) \{\s*:root \{([^}]*)\}/g)].map(m => m[1]).join('\n');
    for (const name of ['chat-tab-track', 'chat-chip', 'chat-label-chip', 'chat-side-glass']) expect(reduced).toMatch(new RegExp(`--${name}: #[0-9a-f]{6};`));
  });

  it('top tabs: charcoal track + near-white active segment, rounded rectangles (never pills), chat view only', () => {
    const track = css.match(/\.app-shell:has\(\.studio-layout\[data-view='chat'\]\) \.studio-top-menu__modes \{([^}]*)\}/)?.[1] ?? '';
    expect(track).toMatch(/background: var\(--chat-tab-track\)/);
    expect(parseFloat(track.match(/border-radius: (\d+)px/)?.[1] ?? '99')).toBeLessThan(20);
    const active = css.match(/\.studio-top-menu__mode\[aria-selected='true'\] \{([^}]*)\}/)?.[1] ?? '';
    expect(active).toMatch(/background: var\(--chat-tab-active\)/);
    // 2026-12-06 起胶囊允许（参考用的地方），这里只守切换条本身仍是 < 20px 圆角（审计 H04 另行处理）、不出现青柠 / 虚线。
    expect(css).not.toMatch(/lime|dashed/i);
  });

  it('every new transition / animation uses the motion tokens', () => {
    const v2 = css.slice(css.indexOf('Hark 复刻 v2') >= 0 ? css.indexOf('.app-shell:has') : 0);
    for (const m of v2.matchAll(/(?:animation|transition):([^;]+);/g)) {
      expect(m[1], m[1]).not.toMatch(/(?<![-\w])\d+m?s\b|cubic-bezier|(?<![-\w])ease\b/);
    }
  });
});

describe('Hark replica v2 · iteration 2', () => {
  it('composer is a transparent glass bar (fill ≈ (76,74,79) comes from the wallpaper through the blur, not a paint)', () => {
    const block = css.match(/\.iris-chat-page \.agent-conversation--page \.workflow-agent__composer\.agent-composer \{([^}]*)\}/)?.[1] ?? '';
    expect(block).toMatch(/background: transparent !important;/);
    expect(block).toMatch(/border-radius: 16px !important;/);
  });
  it('user bubble has no mint edge — mint stays only in the fill', () => {
    expect(css).toMatch(/box-shadow: none;\s*\n?\s*-webkit-backdrop-filter: none;/);
  });
});

describe('thread day / time dividers', () => {
  const now = new Date(2026, 11, 5, 9, 0);
  it('day before the first dated message, on a new day, and a time after a ≥ 1 h gap', () => {
    const a = new Date(2026, 11, 4, 22, 10).toISOString();
    const b = new Date(2026, 11, 4, 22, 40).toISOString();
    const c = new Date(2026, 11, 4, 23, 55).toISOString();
    const d = new Date(2026, 11, 5, 8, 0).toISOString();
    expect(chatDividerBefore(undefined, a, 'zho', now)).toMatchObject({ kind: 'day', label: '昨天' });
    expect(chatDividerBefore(a, b, 'zho', now)).toBeNull();
    expect(chatDividerBefore(b, c, 'zho', now)).toMatchObject({ kind: 'time', label: '23:55' });
    expect(chatDividerBefore(c, d, 'zho', now)).toMatchObject({ kind: 'day', label: '今天' });
    expect(chatDividerBefore(c, undefined, 'zho', now)).toBeNull();
  });
  it('Hark-style date label', () => {
    expect(chatDayLabel(new Date(2026, 10, 28), 'zho', now)).toBe('11月28日 星期六');
    expect(chatDayLabel(new Date(2025, 10, 28), 'zho', now)).toBe('2025年11月28日 星期五');
    expect(chatDayLabel(new Date(2026, 10, 28), 'en', now)).toBe('Sat, Nov 28');
  });
  it('the message list renders them as separators with a <time>', () => {
    const src = readFileSync('components/workflow/WorkflowAgentMessages.tsx', 'utf8');
    expect(src).toMatch(/className="workflow-agent__divider" data-kind=\{divider\.kind\} role="separator"/);
    expect(src).toMatch(/<time dateTime=\{divider\.dateTime\}>/);
  });
});
