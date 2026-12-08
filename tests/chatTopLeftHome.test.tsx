import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// 2026-12-05 用户：聊天页左上角永远是 Home（像 Hark），侧栏收起就整个不见，没有只在悬停时才出现的东西，少套框。
const read = (p: string) => readFileSync(p, 'utf8');

describe('chat page: one fixed Home top-left, sidebar toggles next to it', () => {
  it('the top bar never hides its Home for the docked sidebar, only for the canvas overlay', () => {
    const css = read('styles/projectSidebar.css');
    expect(css).not.toMatch(/\.app-shell:has\(\.project-sidebar\[data-collapsed='false'\]\) \.studio-top-menu__leading \{ visibility: hidden; \}/);
    expect(css).toMatch(/\.project-sidebar\[data-overlay='true'\]\[data-collapsed='false'\]\) \.studio-top-menu__leading \{ visibility: hidden; \}/);
  });
  it('docked sidebar has no logo head and renders nothing when collapsed; toggle lives in the top bar', () => {
    const sidebar = read('components/project/ProjectSidebar.tsx');
    expect(sidebar).toMatch(/if \(!overlay && collapsed\) return null;/);
    expect(sidebar).toMatch(/\{overlay && <div className=\{'project-sidebar__head'\}>/);
    const top = read('components/studio/StudioTopMenu.tsx');
    expect(top).toMatch(/data-testid='chat-sidebar-toggle'/);
  });
  it('the empty chat page shows its guide even before an AI service is connected', () => {
    const panel = read('components/agent/IrisAgentPanel.tsx');
    expect(panel).toMatch(/const showEmptyState = conversationEmpty && !sampleThread.length && \(!setupGate \|\| variant === 'page'\);/);
    expect(read('components/agent/AgentComposerExtras.tsx')).toMatch(/data-testid="agent-empty-setup"/);
  });
  it('selected canvas tab is plain text: no border, card, mint underline or shadow', () => {
    const css = read('styles/projectCanvasBar.css');
    const block = css.match(/\.project-canvas-bar__tab\[aria-selected='true'\] \{([^}]*)\}/)?.[1] ?? '';
    expect(block).not.toMatch(/border-color|background|box-shadow/);
  });
});
