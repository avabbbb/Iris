// 守卫：画布 Agent 框的 TapNow 层只作用于画布面板（主聊天页不变），只覆盖 token + 用户气泡形状；不用虚线。
// 胶囊只在 TapNow 用胶囊的地方（2026-12-06 用户「可以做胶囊」：问答卡的灰色「提交」）。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('styles/canvasAgentPanelTapnow.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
describe('canvas Agent panel · TapNow layer', () => {
  it('every rule is scoped to the canvas panel, never the chat page', () => {
    const selectors = css.match(/(^|\})\s*([^{}@]+)\{/g)?.map(s => s.replace(/^\}?\s*/, '').replace(/\{$/, '').trim()).filter(s => s && !s.startsWith('@')) ?? [];
    expect(selectors.length).toBeGreaterThan(1);
    for (const sel of selectors) expect(sel).toContain('.workflow-agent.agent-conversation:not(.agent-conversation--page)');
  });
  it('TapNow materials: solid panel (no blur), neutral user bubble, no assistant fill, near-still entrance', () => {
    expect(css).toMatch(/--chat-glass-blur: none;/);
    expect(css).toMatch(/--chat-glass-user: rgba\(255, 255, 255, 0\.08\);/);
    expect(css).toMatch(/--chat-glass-assistant: transparent;/);
    expect(css).toMatch(/--chat-m-enter: 160ms;/);
    expect(css).toMatch(/--chat-rise: 4px;/);
    expect(css).toMatch(/message--user > p \{[^}]*border-radius: var\(--craft-r-sm, 12px\)/);
    expect(css).not.toMatch(/dashed/);
    expect(css.match(/999px/g) ?? []).toHaveLength(1); // 只有「提交」胶囊
  });
  it('is loaded right after the shared glass layer, by the panel only', () => {
    expect(readFileSync('components/agent/IrisAgentPanel.tsx', 'utf8')).toContain("import '../../styles/chatGlassMotion.css';\nimport '../../styles/canvasAgentPanelTapnow.css';");
  });
});

describe('canvas Agent panel · TapNow question card + step rows (2026-12-05 v2)', () => {
  const card = readFileSync('components/agent/AgentAskCard.tsx', 'utf8');
  const mock = readFileSync('scripts/e2e-cli-link-mock-llm.mjs', 'utf8');
  it('option text is split into label / sep / description spans; the text content stays the same', () => {
    expect(card).toContain("label.indexOf(' — ')");
    expect(card).toContain('agent-ask__option-label');
    expect(card).toContain('<span className="agent-ask__option-sep"> — </span>');
    expect(card).toContain('agent-ask__option-desc');
    expect(card).toContain('<AskOptionText label={option.label} />');
  });
  it('the panel draws the TapNow question card: no head row, bold label + grey description (number keys: see canvasAskCardTapnow.test.tsx)', () => {
    expect(css).toMatch(/\.agent-ask \.flv-card__head \{\s*position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset\(50%\)/);
    expect(css).toMatch(/\.agent-ask__option-label \{ color: #f2f3f5; font-weight: 600; \}/);
    expect(css).toMatch(/\.agent-ask__option-desc \{ margin-left: 8px; color: rgba\(242, 243, 245, 0\.55\); \}/);
    expect(css).toMatch(/\.agent-ask \.agent-ask__option:focus-visible \{ outline: none; box-shadow: var\(--craft-focus\); \}/);
    expect(css).toMatch(/\.agent-ask__option\[data-checked\] \.agent-ask__option-label \{ color: var\(--isl-mint, #3ad9c9\); \}/);
  });
  it('step rows are one grey line (failure no longer red); assistant text is plain, edge-less', () => {
    expect(css).toMatch(/\.agent-steps__head \{[^}]*border: 0; background: transparent; color: rgba\(242, 243, 245, 0\.55\)/);
    expect(css).toMatch(/\.agent-steps:not\(\[data-tone='active'\]\) \.agent-steps__state > i \{ background: rgba\(242, 243, 245, 0\.35\); \}/);
    expect(css).toMatch(/\{ --chat-bubble-edge: none; \}/);
  });
  it('mock LLM has an `ask` plan for the question-card screenshot (mock only, no real provider)', () => {
    expect(mock).toMatch(/\n  ask: \[\n/);
    expect(mock).toContain("name: 'iris_ask'");
  });
});

describe('canvas Agent panel · user bubble has no edge (2026-12-05 v2)', () => {
  it('the shared mint top highlight + 1px inner edge are switched off in the panel only', () => {
    expect(css).toMatch(/message--user > p \{\s*border: 0;\s*border-radius: var\(--craft-r-sm, 12px\);\s*box-shadow: none;/);
  });
});
