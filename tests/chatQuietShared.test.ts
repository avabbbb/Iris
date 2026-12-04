// 守卫（2026-12-04，Hark 对比 C3 / C4）：主聊天与画布 Agent 框读同一份 Hark-quiet 层（styles/agentChatQuiet.css），
// 不各写一套。画布框不再有薄荷用户气泡 / 薄荷描边 / 助手左侧薄荷竖线；「你 / Agent」只给读屏；底栏芯片 + 审批三段两处都收起。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const strip = (file: string) => readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const quiet = strip('styles/agentChatQuiet.css');
const workflow = strip('styles/workflow.css');
const page = strip('styles/agentChatPage.css');

describe('shared Hark-quiet chat layer', () => {
  it('both surfaces load it: the message list (main chat + canvas panel) and the panel composer', () => {
    expect(readFileSync('components/workflow/WorkflowAgentMessages.tsx', 'utf8')).toMatch(/import '\.\.\/\.\.\/styles\/agentChatQuiet\.css';/);
    expect(readFileSync('components/agent/IrisAgentPanel.tsx', 'utf8')).toMatch(/import '\.\.\/\.\.\/styles\/agentChatQuiet\.css';/);
  });

  it('is scoped to the message list / conversation, not to .iris-chat-page', () => {
    expect(quiet).not.toMatch(/iris-chat-page/);
    // 形状在这里；材质（薄荷玻璃）在 styles/chatGlassMotion.css——2026-12-04 用户推翻了「中性实底」，见 tests/chatGlassMotion.test.ts。
    expect(quiet).toMatch(/\.workflow-agent__messages \.workflow-agent__message--user > p \{[^}]*border: 0;[^}]*border-radius:/);
    expect(quiet).not.toMatch(/\.workflow-agent__message--user > p \{[^}]*background:/);
    expect(quiet).toMatch(/\.workflow-agent__message--error \{[^}]*border-left: 0;/);
    expect(quiet).toMatch(/\.agent-conversation \.agent-composer > \.agent-composer-context \{ display: none; \}/);
  });

  it('role labels are screen-reader-only (clip), never display:none', () => {
    expect(quiet).toMatch(/:not\(\.workflow-agent__message--error\) > span:first-child \{[^}]*position: absolute;[^}]*clip-path: inset\(50%\)/);
    expect(page).not.toMatch(/workflow-agent__message > span:first-child \{ display: none; \}/);
  });

  it('no mint in the thread layer; the old mint bubble / mint rule are gone from workflow.css', () => {
    expect(quiet).not.toMatch(/mint|wf-accent|3ad9c9|999px|dashed/i);
    expect(workflow).not.toMatch(/workflow-agent__message--user>p\{[^}]*wf-accent/);
    expect(workflow).not.toMatch(/workflow-agent__message--(assistant|system|error)[^{]*\{[^}]*border-left:2px solid var\(--wf-accent\)/);
    expect(workflow).not.toMatch(/workflow-agent__message--assistant>span\{color:var\(--wf-accent\)\}/);
  });

  it('C8 rhythm: 8px within a turn, 24px before a new turn; the hover action row floats in that space', () => {
    expect(quiet).toMatch(/\.workflow-agent__messages > \.workflow-agent__message \{ margin-bottom: var\(--craft-s-2, 8px\); \}/);
    expect(quiet).toMatch(/\.workflow-agent__messages > \.workflow-agent__message--user:not\(:first-child\) \{ margin-top: var\(--craft-s-4, 16px\); \}/);
    expect(quiet).toMatch(/> \.workflow-agent__message-actions \{ position: absolute; bottom: calc\(2px - var\(--craft-s-5, 24px\)\); margin: 0; \}/);
    expect(workflow).not.toMatch(/\.workflow-agent__messages \.workflow-agent__message\{[^}]*margin-bottom:14px/);
  });

  it('C9: conversation-nav ticks only on hover / keyboard focus; no fade under reduced motion', () => {
    expect(quiet).toMatch(/@media \(hover: hover\) \{\s*\.agent-conversation \.agent-turn-rail \{ opacity: 0;/);
    expect(quiet).toMatch(/\.agent-turn-rail:focus-within,/);
    expect(quiet).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.agent-conversation \.agent-turn-rail \{ transition: none; \}/);
  });

  // C6 原来是「聚焦不用薄荷」；2026-12-04 用户要薄荷回来：页面文件仍只写中性的 --craft-focus，薄荷聚焦环（1px + 4px 淡环，不发光）
  // 由共用的 styles/chatGlassMotion.css 统一加在两处 composer 上（tests/chatGlassMotion.test.ts 守着）。
  it('C6: the page file keeps only the neutral craft focus; the mint ring comes from the shared glass layer', () => {
    const focus = page.match(/\.workflow-agent__composer\.agent-composer:focus-within \{([^}]*)\}/)?.[1] ?? '';
    expect(focus).toMatch(/var\(--craft-focus\)/);
    expect(focus).not.toMatch(/mint/);
  });

  it('no dashed tree guide in the local folder browser (dashed is for drop targets only)', () => {
    expect(workflow).toMatch(/\.local-folder-group__children\{[^}]*border-left:1px solid/);
    expect(workflow).not.toMatch(/\.local-folder-group__children\{[^}]*dashed/);
  });
});
