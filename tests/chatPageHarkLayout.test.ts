// 守卫：顶栏「聊天」整页是 Hark 式版式（2026-12-01 用户要求，参照 Hark 聊天页截图）。
// 纯 --app-bg 底、不上大卡片 / 渐变光晕 / 玻璃；左栏 300px 小卡片 12px 间距、窄于 900px 隐藏；
// 中栏 ≤680px，Agent 消息 16px 圆角卡，用户消息右对齐气泡；底部一条圆角矩形输入框（Apple glass 圆角 token，2026-12-01 起不再是胶囊）；只用 token；减弱动效可用。
// 另外：内核加在用户消息前的 <iris_turn_context> 只给模型看，气泡里不能出现。
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { displayUserTurnText } from '../components/agent/agentTurnText';

const root = resolve(__dirname, '..');
const file = resolve(root, 'styles/agentChatPage.css');
const css = existsSync(file) ? readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '') : '';
const rule = (selector: string) => {
  const at = css.indexOf(selector + ' {');
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
};

describe('chat page · Hark layout', () => {
  it('plain page background: no card shell, no gradient bloom, no glass', () => {
    expect(rule('.iris-chat-page')).toMatch(/background: var\(--app-bg\)/);
    expect(css).not.toMatch(/gradient\(|backdrop-filter|--amb-|--glass-/);
    expect(readFileSync(resolve(root, 'components/studio/StudioRightDrawer.tsx'), 'utf8')).toMatch(/\? 'iris-chat-page theme-aware /);
  });

  it('left column: 300px of small rounded cards, 12px apart, hidden under 900px', () => {
    expect(rule('.iris-chat-page__aside')).toMatch(/flex: 0 0 300px/);
    expect(rule('.chat-side')).toMatch(/gap: 12px/);
    expect(rule('.chat-side__card')).toMatch(/border-radius: var\(--isl-r-lg\)[\s\S]*background: var\(--isl-card\)/);
    expect(css).toMatch(/@media \(max-width: 899px\) \{[^@]*\.iris-chat-page__aside \{ display: none; \}/);
  });

  it('centre column ≤680px: Agent messages are soft cards, user messages right-aligned bubbles', () => {
    expect(rule('.iris-chat-page .agent-conversation.agent-conversation--page')).toMatch(/max-width: 680px/);
    const assistant = rule('.iris-chat-page .agent-conversation--page .workflow-agent__message--assistant');
    expect(assistant).toMatch(/border-radius: 16px/);
    expect(assistant).toMatch(/background: var\(--isl-card\)/);
    expect(assistant).toMatch(/box-shadow: var\(--isl-shadow-sm\)/);
    expect(rule('.iris-chat-page .agent-conversation--page .workflow-agent__message--user')).toMatch(/align-items: flex-end/);
  });

  it('one rounded-rectangle composer (not a stadium): + / text / chips / mic / send in a single row', () => {
    const pill = rule(':root .iris-chat-page .agent-conversation--page .workflow-agent__composer.agent-composer');
    expect(pill).toMatch(/flex-direction: row/);
    expect(pill).toMatch(/border-radius: var\(--isl-r-input\)/);
    expect(pill).not.toMatch(/999px|24px/);
    expect(css).toMatch(/\.agent-composer > \.agent-composer__controls,[\s\S]*?\{ display: contents; \}/);
    const panel = readFileSync(resolve(root, 'components/agent/IrisAgentPanel.tsx'), 'utf8');
    expect(panel).toMatch(/variant === 'page' && !sending \? \(language === 'zho' \? '给 Iris 发消息' : 'Message Iris'\)/);
  });

  it('tokens only, and reduced motion turns transitions off', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*transition: none/);
  });

  it('the model-only turn context never shows in the user bubble', () => {
    const sent = '<iris_turn_context>\n## 记忆提醒\n- 先用 iris_memory add\n</iris_turn_context>\n\n第 3 个镜头改成雨天街景，其余不变。';
    expect(displayUserTurnText(sent)).toBe('第 3 个镜头改成雨天街景，其余不变。');
    expect(displayUserTurnText('没有上下文的一句话')).toBe('没有上下文的一句话');
  });
});
