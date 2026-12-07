// Guard: hover feedback like TapNow (2026-12-08, user 「我鼠标移动到上面去的时候也没有像tapnow一样有反馈」).
// Agent panel header buttons get a visible 8% white ground + mint focus ring; the canvas 奶蛙 lifts 3px with a name tag,
// transform / opacity only (original art untouched), and reduced motion turns the lift off.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('styles/hoverFeedback.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const layer = readFileSync('components/brand/NaiwaPresenceLayer.tsx', 'utf8');

describe('hover feedback · Agent header + canvas 奶蛙', () => {
  it('header avatar, 新对话 selector and icons get a visible hover ground and a mint focus ring', () => {
    for (const cls of ['agent-logo-btn', 'agent-header-title', 'agent-new-chat-btn', 'drawer-chrome-mode', 'drawer-chrome-collapse']) expect(css).toContain('.' + cls);
    expect(css).toMatch(/:hover, \[aria-expanded='true'\]\):not\(:disabled\) \{\s*background-color: rgba\(255, 255, 255, 0\.08\);/);
    expect(css).toMatch(/:focus-visible \{\s*outline: 2px solid var\(--isl-mint\);/);
    expect(readFileSync('components/agent/IrisAgentPanel.tsx', 'utf8')).toContain("import '../../styles/hoverFeedback.css';");
  });

  it('奶蛙 lifts with transform only, shows a name tag, pointer cursor; reduced motion disables the lift', () => {
    expect(css).toMatch(/\.naiwa-presence__float \{ pointer-events: auto; cursor: pointer; transition: transform/);
    expect(css).toMatch(/\.naiwa-presence__float:hover,[^{]*\{ transform: translateY\(-3px\); \}/);
    expect(css).toMatch(/\.naiwa-presence__float:hover \.naiwa-presence__tag \{ opacity: 1; \}/);
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*transform: none;/);
    expect(css).not.toMatch(/filter:|naiwa-sprite|background-image/);
    expect(layer).toMatch(/className=\{'naiwa-presence__tag'\}/);
    expect(layer).toContain("import '../../styles/hoverFeedback.css';");
  });
});
