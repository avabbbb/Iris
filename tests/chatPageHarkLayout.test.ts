// 守卫：顶栏「聊天」整页是 Hark 式版式（2026-12-01 用户要求，参照 Hark 聊天页截图）。
// 纯 --app-bg 底、不上大卡片 / 渐变光晕 / 玻璃；左栏 300px 小卡片 12px 间距、窄于 900px 隐藏；
// 中栏 ≤680px，Agent 消息 16px 圆角卡，用户消息右对齐气泡；底部一条圆角矩形输入框（Apple glass 圆角 token，2026-12-01 起不再是胶囊）；只用 token；减弱动效可用。
// 另外：内核加在用户消息前的 <iris_turn_context> 只给模型看，气泡里不能出现。
// 2026-12-03 Craft（DESIGN §17，Hark-quiet）：左栏卡片收进 composer 旁一枚「引擎 · 素材与连接」小状态，点开才浮出；
// Agent 回复是正文（不套卡）；空会话 = 奶蛙 + 一句话 + 居中 composer；composer 一行，底栏 chip 收起。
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

  it('assets & connections live behind one quiet status by the composer, not a permanent left column', () => {
    const drawer = readFileSync(resolve(root, 'components/studio/StudioRightDrawer.tsx'), 'utf8');
    expect(drawer).toMatch(/data-testid="chat-page-aside-toggle"/);
    expect(drawer).toMatch(/aria-expanded=\{asideOpen\}/);
    expect(drawer).toMatch(/\{asideOpen && <div ref=\{asidePanelRef\} className="iris-chat-page__aside craft-float" role="dialog"/);
    expect(drawer).toMatch(/event\.key === 'Escape'/);
    const app = readFileSync(resolve(root, 'App.tsx'), 'utf8');
    expect(app).toMatch(/pageAsideStatus=\{chatEngine \? chatEngine\.model/);
    expect(rule('\n.iris-chat-page__aside')).toMatch(/position: absolute[\s\S]*width: 300px[\s\S]*border-radius: var\(--craft-r-lg/);
    // nested radius: cards inside the 20px panel with 8px inset are 12px
    expect(rule('.chat-side__card')).toMatch(/border-radius: calc\(var\(--craft-r-lg, 20px\) - var\(--craft-s-2, 8px\)\)/);
    expect(rule('.chat-side')).toMatch(/gap: 12px/);
  });

  it('centre column ≤680px: Agent replies are plain reading text, user messages right-aligned bubbles', () => {
    expect(rule('.iris-chat-page .agent-conversation.agent-conversation--page')).toMatch(/max-width: 680px/);
    const assistant = rule('.iris-chat-page .agent-conversation--page .workflow-agent__message--assistant');
    expect(assistant).toMatch(/border: 0/);
    expect(assistant).toMatch(/background: transparent/);
    expect(assistant).toMatch(/box-shadow: none/);
    expect(assistant).toMatch(/font-size: var\(--craft-t-read, 15px\)/);
    expect(rule('.iris-chat-page .agent-conversation--page .workflow-agent__message--user')).toMatch(/align-items: flex-end/);
  });

  it('empty chat: Naiwa + one line + centred composer; quick starts are quiet text, no gradient orb', () => {
    const extras = readFileSync(resolve(root, 'components/agent/AgentComposerExtras.tsx'), 'utf8');
    expect(extras).toMatch(/<NaiwaAgent state="idle" size="guide"/);
    expect(extras).not.toMatch(/agent-empty__logo/);
    expect(readFileSync(resolve(root, 'styles/agentPanelLibtv.css'), 'utf8')).not.toMatch(/agent-empty__logo|radial-gradient/);
    expect(rule('.iris-chat-page .agent-conversation--page[data-empty] .workflow-agent__body')).toMatch(/justify-content: center/);
    expect(rule('.iris-chat-page .agent-conversation--page .agent-empty__row')).toMatch(/border: 0[\s\S]*background: transparent/);
  });

  it('one-row rounded-rectangle composer on the tools material; footer chips folded away', () => {
    const box = rule(':root .iris-chat-page .agent-conversation--page .workflow-agent__composer.agent-composer');
    expect(box).toMatch(/flex-direction: row/);
    expect(box).toMatch(/border-radius: var\(--craft-r-lg\)/);
    expect(box).toMatch(/background: var\(--craft-tools-bg\)/);
    expect(box).not.toMatch(/999px/);
    expect(css).toMatch(/\.agent-composer > \.agent-composer__controls,[\s\S]*?\{ display: contents; \}/);
    // 底栏收起写在主聊天与画布框共用的 Hark-quiet 层里（2026-12-04 C4），不再只挂在 .iris-chat-page 下。
    expect(readFileSync(resolve(root, 'styles/agentChatQuiet.css'), 'utf8')).toMatch(/\.agent-conversation \.agent-composer > \.agent-composer-context \{ display: none; \}/);
    // inner controls are concentric rounded rectangles, never circles
    expect(rule('.iris-chat-page .agent-conversation--page .agent-composer .agent-composer__send')).toMatch(/border-radius: calc\(var\(--craft-r-lg\) - 8px\)/);
    expect(rule('.iris-chat-page .agent-conversation--page .agent-composer .agent-approval-trigger')).not.toMatch(/r-round/);
    const panel = readFileSync(resolve(root, 'components/agent/IrisAgentPanel.tsx'), 'utf8');
    expect(panel).toMatch(/variant === 'page' && !sending \? \(language === 'zho' \? '给 Iris 发消息' : 'Message Iris'\)/);
  });

  it('finished multi-step turns fold into a one-line receipt (expand on demand)', () => {
    const steps = readFileSync(resolve(root, 'components/agent/AgentToolSteps.tsx'), 'utf8');
    // 2026-12-14：单调用组没有可展开的输出时收据不可点（aria-expanded 不写），其余照旧由 open 控制。
    expect(steps).toMatch(/data-testid="agent-steps-receipt"\s+aria-expanded=\{receiptInteractive \? open : undefined\}/);
    // 2026-12-08 B2：展开直接是一条时间线（不再有「结果卡 → 查看步骤」两层）——收起时清单一定隐藏。
    expect(steps).toMatch(/const listHidden = folded;/);
    expect(steps).toMatch(/hidden=\{listHidden\}/);
  });

  it('optical alignment: even-sided controls, the send glyph nudged to its visual centre, trimmed label boxes', () => {
    expect(css).toMatch(/\.agent-composer__send:not\(\.agent-composer__send--stop\) > svg \{ transform: translate\(-0\.75px, 1px\); \}/);
    expect(css).toMatch(/\.hark-voice-btn \{ width: 28px; min-width: 28px; height: 28px;/);
    expect(css).toMatch(/text-box: trim-both cap alphabetic/);
    const docs = readFileSync(resolve(root, 'docs/design/DESIGN.md'), 'utf8');
    expect(docs).toMatch(/### 17\.8 Optical alignment/);
    expect(docs).toMatch(/### 17\.9 Responsive/);
  });

  it('responsive: composer reflows by its own container width; the status follows the column', () => {
    expect(css).toMatch(/container: chatcol \/ inline-size/);
    expect(css).toMatch(/@container chatcol \(max-width: 440px\)/); // 2026-12-05 Hark 复刻 v2：整列 520px，440 以下才换两行
    expect(css).toMatch(/font-size: clamp\(22px, 1\.2vw \+ 14px, var\(--craft-t-display, 28px\)\)/);
    expect(css).toMatch(/left: max\(var\(--space-6, 24px\), calc\(\(100% - var\(--chat-column, 520px\)\) \/ 2\)\)/);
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
