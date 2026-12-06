// 守卫（2026-12-05 Hark 复刻 v2 第 3 轮，t=63s 线程 / t=42s 气泡并排对照）：顶部切换居中在聊天列上方；会话头一行与「已思考」
// 静止时不出现（悬停 / 键盘聚焦才浮出）；回到最新的形状见 chatJumpLatestHark.test.ts；气泡字 500 + 灰度抗锯齿；气泡里的链接不是强调色。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('styles/chatGlassMotion.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const iter3 = css.slice(css.indexOf("@container app-shell (width > 767px)"));

describe('Hark replica v2 · iteration 3', () => {
  it('tabs are centred over the chat column (half the sidebar), only on wide shells', () => {
    expect(iter3).toMatch(/@container app-shell \(width > 767px\) \{[\s\S]*project-sidebar\[data-collapsed='false'\][^{]*\.studio-top-menu__modes \{ translate: 128px 0; \}/);
    expect(iter3).toMatch(/project-sidebar\[data-collapsed='true'\][^{]*\.studio-top-menu__modes \{ translate: 28px 0; \}/);
    expect(iter3).toMatch(/\.studio-top-menu__modes \{ transition: translate var\(--chat-m-morph\) var\(--chat-ease-out\); \}/);
  });

  it('the session header row is always visible: no hover-only reveal, no glass box (2026-12-05 user decision)', () => {
    const block = iter3.match(/\.agent-conversation--page > \.agent-conversation__header \{([^}]*)\}/)?.[1] ?? '';
    expect(block).not.toMatch(/position: absolute;/);
    expect(block).not.toMatch(/opacity: 0;/);
    expect(block).toMatch(/background: transparent/);
    expect(iter3).not.toMatch(/\.agent-conversation__header:is\(:hover, :focus-within\) \{ opacity: 1; \}/);
  });

  it('「已思考」 folds into the bubble hover meta (not while thinking or expanded, not on touch)', () => {
    const hover = iter3.slice(iter3.indexOf('@media (hover: hover)'));
    expect(hover).toMatch(/> \.agent-reasoning:not\(\[data-live\], \[data-open\]\) \{[^}]*position: absolute;[^}]*opacity: 0;/);
    expect(hover).toMatch(/:is\(:hover, :focus-within\) > \.agent-reasoning:not\(\[data-live\], \[data-open\]\) \{ opacity: 1; \}/);
    // 只有思考的那条：高度 0，指针停在下一条（收据）上或键盘聚焦时浮出
    expect(hover).toMatch(/height: 0;/);
    expect(hover).toMatch(/:is\(:focus-within, :has\(\+ :hover\)\) > \.agent-reasoning \{ opacity: 1; \}/);
  });

  it('jump-to-latest keeps its token-timed entrance and focus ring (shape moved to the bare ∨ in chatJumpLatestHark.test.ts)', () => {
    const btn = iter3.match(/\.agent-scroll-latest__btn \{([^}]*)\}/)?.[1] ?? '';
    expect(btn).toMatch(/animation: chat-latest-in var\(--chat-m-enter\) var\(--chat-ease-out\) both;/);
    expect(iter3).toMatch(/@keyframes chat-latest-in \{ from \{ opacity: 0; transform: translateY\(var\(--chat-rise\)\); \} \}/);
    expect(iter3).toMatch(/\.agent-scroll-latest__btn:focus-visible \{ outline: none; box-shadow: var\(--chat-focus-ring\); \}/);
  });

  it('bubble type: weight 500, grayscale antialiasing; links are quiet grey-blue (not the accent) with an underline', () => {
    expect(iter3).toMatch(/-webkit-font-smoothing: antialiased;\s*-moz-osx-font-smoothing: grayscale;[\s\S]*?font-weight: 500;/);
    const link = iter3.match(/\.agent-md a \{([^}]*)\}/)?.[1] ?? '';
    expect(link).toMatch(/color: #b9c0dc;/);
    expect(link).toMatch(/text-decoration: underline;/);
    expect(link).not.toMatch(/mint|3ad9c9/);
  });

  // 2026-12-06 用户解除「不做胶囊」（「可以做胶囊」）：参考里是胶囊 / 圆的地方用 999px，这里只再守 motion token 与不出现青柠。
  it('new rules use motion tokens only; no lime', () => {
    for (const m of iter3.matchAll(/(?:animation|transition):([^;]+);/g)) expect(m[1]).not.toMatch(/(?<![-\w])\d+m?s\b|cubic-bezier|(?<![-\w])ease\b/);
    expect(iter3).not.toMatch(/lime|c6f432/i);
  });
});
