// 守卫（2026-12-05 Hark 复刻 v2 第 3 轮）：助手回复里的链接在气泡下面叠成一摞卡（Hark t=42s 两张斜叠卡）。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractChatLinks } from '../components/workflow/chatLinks';

describe('extractChatLinks', () => {
  it('markdown links keep their label, bare urls use the host; order of appearance, deduped, max 3', () => {
    const text = '看 [示例 · 雨夜街角参考](https://example.com/rainy) 和 https://www.example.org/a，还有 [重复](https://example.com/rainy) 与 https://example.net/b 和 https://example.edu/c';
    expect(extractChatLinks(text)).toEqual([
      { href: 'https://example.com/rainy', title: '示例 · 雨夜街角参考', host: 'example.com' },
      { href: 'https://www.example.org/a', title: 'example.org', host: 'example.org' },
      { href: 'https://example.net/b', title: 'example.net', host: 'example.net' },
    ]);
  });
  it('ignores code, non-http links and plain text', () => {
    expect(extractChatLinks('`https://example.com/x` ```\nhttps://example.com/y\n``` [m](mailto:a@b.c) 没有链接')).toEqual([]);
  });
});

describe('ChatLinkStack', () => {
  const css = readFileSync('styles/chatLinkStack.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  it('cards are tilted ±4°, overlap, rounded rectangles; hover / focus straightens and lifts the card', () => {
    expect(css).toMatch(/transform: rotate\(calc\(-4deg \+ var\(--i\) \* 8deg \/ max\(var\(--n\) - 1, 1\)\)\);/);
    expect(css).toMatch(/\.chat-link-stack__item:is\(:hover, :focus-within\) \{ z-index: 9; transform: translateY\(calc\(-1 \* var\(--chat-rise, 6px\) \* 0\.67\)\) rotate\(0deg\); \}/);
    expect(css).toMatch(/border-radius: 14px;/);
    expect(css).not.toMatch(/999px|lime/);
  });
  it('reduced motion / transparency fallbacks, focus ring, motion tokens only', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.chat-link-stack__item, \.chat-link-card \{ transition: none; \}/);
    expect(css).toMatch(/\.chat-link-card:focus-visible \{ outline: none; box-shadow: var\(--chat-focus-ring\)/);
    for (const m of css.matchAll(/transition:([^;]+);/g)) expect(m[1]).not.toMatch(/(?<![-\w])\d+m?s\b|cubic-bezier/);
  });
  it('renders as a sibling after the assistant bubble, as a list of plain links', () => {
    const msgs = readFileSync('components/workflow/WorkflowAgentMessages.tsx', 'utf8');
    expect(msgs).toMatch(/\[\.\.\.lead, body, \.\.\.links\]/);
    const comp = readFileSync('components/workflow/ChatLinkStack.tsx', 'utf8');
    expect(comp).toMatch(/<ul className="chat-link-stack"/);
    expect(comp).toMatch(/<a className="chat-link-card" href=\{link\.href\} target="_blank" rel="noreferrer noopener">/);
  });
});
