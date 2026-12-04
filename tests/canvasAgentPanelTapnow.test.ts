// 守卫：画布 Agent 框的 TapNow 层只作用于画布面板（主聊天页不变），只覆盖 token + 用户气泡形状；不用虚线、不加胶囊。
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
    expect(css).not.toMatch(/dashed|999px|9999px/);
  });
  it('is loaded right after the shared glass layer, by the panel only', () => {
    expect(readFileSync('components/agent/IrisAgentPanel.tsx', 'utf8')).toContain("import '../../styles/chatGlassMotion.css';\nimport '../../styles/canvasAgentPanelTapnow.css';");
  });
});
