// 守卫（2026-12-04 用户 23:48「要学就全学 Hark 那一套：毛玻璃、动效都学；薄荷绿也去掉了，不是更不醒目了吗」）：
// 聊天（主聊天 + 画布 Agent 框）的玻璃与动效只有一处 token（styles/chatGlassMotion.css）；减弱动效只剩透明度；
// 玻璃有不透明退路；薄荷回到用户气泡 / 发送 / composer 聚焦 / 活卡进度边，但不回到旧的 45% 薄荷描边 + 外发光。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const strip = (file: string) => readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip('styles/chatGlassMotion.css');
const block = (re: RegExp) => css.match(re)?.[1] ?? '';

describe('chat glass + motion layer', () => {
  it('both chat surfaces load it after the quiet layer', () => {
    for (const file of ['components/workflow/WorkflowAgentMessages.tsx', 'components/agent/IrisAgentPanel.tsx']) {
      const src = readFileSync(file, 'utf8');
      expect(src).toMatch(/import '\.\.\/\.\.\/styles\/agentChatQuiet\.css';\nimport '\.\.\/\.\.\/styles\/chatGlassMotion\.css';/);
    }
  });

  it('every duration / easing in the layer comes from the --chat-m-* / --chat-ease-* tokens', () => {
    const rules = css.replace(/:root \{[\s\S]*?\n\}/g, '').replace(/@media[^{]*\{\s*:root \{[\s\S]*?\}\s*\}/g, '');
    const timings = [...rules.matchAll(/(?:animation|transition)(?:-duration|-delay)?:([^;]+);/g)].map(m => m[1]);
    expect(timings.length).toBeGreaterThan(10);
    for (const value of timings) {
      expect(value, value).not.toMatch(/(?<![-\w])\d+m?s\b/);
      expect(value, value).not.toMatch(/cubic-bezier|(?<![-\w])ease(-in|-out|-in-out)?\b|(?<![-\w])linear\b/);
    }
  });

  it('reduced motion: no movement, no scale, no morph, no stagger — opacity only', () => {
    const reduced = block(/@media \(prefers-reduced-motion: reduce\) \{\s*:root \{([^}]*)\}/);
    expect(reduced).toMatch(/--chat-rise: 0px;/);
    expect(reduced).toMatch(/--chat-scale-from: 1;/);
    expect(reduced).toMatch(/--chat-press-scale: 1;/);
    expect(reduced).toMatch(/--chat-m-morph: 0ms;/);
    expect(reduced).toMatch(/--chat-m-stagger: 0ms;/);
    expect(reduced).toMatch(/--chat-m-enter: 120ms;/);
    // keyframes only move through the tokens, so the reduced values make them opacity-only
    for (const [, body] of css.matchAll(/@keyframes [\w-]+ \{([\s\S]*?)\}\s*\n/g)) {
      for (const t of body.matchAll(/(translate\w*|scale)\(([^)]*)\)/g)) expect(t[2], t[0]).toMatch(/--chat-(rise|scale-from)/);
    }
  });

  it('glass has an opaque fallback (no backdrop-filter support, reduced transparency, more contrast)', () => {
    expect(css).toMatch(/@supports not \(\(backdrop-filter: blur\(1px\)\) or \(-webkit-backdrop-filter: blur\(1px\)\)\) \{\s*:root \{[^}]*--chat-glass-blur: none;[^}]*--chat-glass-composer: #[0-9a-f]{6};/);
    const opaque = block(/@media \(prefers-reduced-transparency: reduce\), \(prefers-contrast: more\) \{\s*:root \{([^}]*)\}/);
    for (const token of ['assistant', 'user', 'composer', 'card', 'float']) expect(opaque).toMatch(new RegExp(`--chat-glass-${token}: #[0-9a-f]{6};`));
    expect(opaque).toMatch(/--chat-glass-blur: none;/);
    expect(opaque).toMatch(/--chat-ambient: none;/);
  });

  it('real blur only on the few surfaces (composer, live card, floating cards / menus), never on every bubble', () => {
    const bubble = block(/\.workflow-agent__message--assistant:has\(> \.agent-md\) \{([^}]*)\}/);
    expect(bubble).toMatch(/background: var\(--chat-glass-assistant\)/);
    expect(bubble).not.toMatch(/backdrop-filter/);
    expect(block(/\.workflow-agent__message--user > p \{([^}]*)\}/)).not.toMatch(/backdrop-filter/);
    // composer draws its glass on ::after so menus inside it can still blur what's behind
    expect(block(/\.workflow-agent__composer\.agent-composer::after \{([^}]*)\}/)).toMatch(/backdrop-filter: var\(--chat-glass-blur-strong\)/);
  });

  it('mint is Iris’s accent again: user bubble, composer focus, send, live-card progress edge', () => {
    expect(css).toMatch(/--chat-mint: var\(--isl-mint, #3ad9c9\);/);
    expect(css).toMatch(/--chat-glass-user: color-mix\(in srgb, var\(--chat-mint\) 13%/);
    expect(block(/\.workflow-agent__message--user > p \{([^}]*)\}/)).toMatch(/background: var\(--chat-glass-user\)/);
    expect(block(/\.workflow-agent__composer\.agent-composer:focus-within \{([^}]*)\}/)).toMatch(/var\(--chat-focus-ring\)/);
    expect(css).toMatch(/--chat-focus-ring: 0 0 0 1px color-mix\(in srgb, var\(--chat-mint\)/);
    expect(block(/\.agent-composer__send:not\(:disabled\):not\(\.agent-composer__send--stop\) \{([^}]*)\}/)).toMatch(/background: var\(--chat-mint\) !important/);
    expect(block(/\[data-live-card\]::after \{([^}]*)\}/)).toMatch(/var\(--chat-mint\)/);
  });

  // 2026-12-06：用户解除「不做胶囊」——参考（Hark / TapNow）是胶囊或圆的地方可以 999px（如回到最新的圆底），这里不再禁。
  it('crafted, not loud: no 45% mint border, no lime, no dashed', () => {
    expect(css).not.toMatch(/mint\) 45%, transparent/);
    expect(css).not.toMatch(/lime|#a3e635|#84cc16|dashed/i);
    expect(css).not.toMatch(/border-left:\s*[1-9]/);
  });

  it('streaming caret and the just-finished receipt are driven by data attributes the components set', () => {
    expect(readFileSync('components/workflow/WorkflowAgentMessages.tsx', 'utf8')).toMatch(/data-streaming=\{running && message\.role === 'assistant' && index === segments\.length - 1/);
    expect(readFileSync('components/agent/AgentToolSteps.tsx', 'utf8')).toMatch(/data-just-done=\{justDone && !running/);
    expect(css).toMatch(/\[data-streaming\] \.agent-md > :last-child::after/);
    expect(css).toMatch(/\.agent-steps\[data-just-done\] \.agent-steps__tick/);
  });
});
