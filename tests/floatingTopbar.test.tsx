// 浮动顶栏（styles/chrome.css，DESIGN §9.4）：画布视图一直是「顶部 52% → 0% 渐变 + 6px 模糊」的浮动顶栏；
// 2026-12-01 用户批准其他顶栏视图复用同一条规则（不复制数值），页面内容按 --topbar-h 让出顶部；
// 同日顶栏改为 聊天 · 画布 · 连接：聊天与连接视图都用浮动顶栏。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AppShell } from '../components/AppShell';

const read = (path: string) => readFileSync(resolve(__dirname, '..', path), 'utf8');
const chrome = read('styles/chrome.css').replace(/\/\*[\s\S]*?\*\//g, '');
const FLOATING = '.app-shell:is(:has(.workflow-workspace), .app-shell--floating-topbar)';

describe('floating top bar', () => {
  it('the one gradient + blur rule covers Canvas and the floating-topbar shell class', () => {
    const at = chrome.indexOf(`${FLOATING} .studio-top-menu::before {`);
    expect(at).toBeGreaterThanOrEqual(0);
    const body = chrome.slice(at, chrome.indexOf('}', at));
    expect(body).toMatch(/linear-gradient\(to bottom,\s*color-mix\(in srgb, var\(--app-bg\) 52%, transparent\)/);
    expect(body).toMatch(/backdrop-filter: blur\(6px\) saturate\(130%\)/);
    // 数值只出现一次：没有给 Agent / Cut 复制一份渐变
    expect(chrome.match(/var\(--app-bg\) 52%/g)).toHaveLength(1);
    expect(chrome).toContain(`${FLOATING} .app-shell__topbar {`);
  });

  it('App marks the shell floating for the Chat and Connections views', () => {
    // 首页（#/home）没有顶栏，所以条件前多一个 !onHome。
    expect(read('App.tsx')).toMatch(/floatingTopbar=\{!onHome && \(canvasView === 'chat' \|\| canvasView === 'connections'\)\}/);
  });

  it('Connections and Chat content sits below the floating bar', () => {
    expect(chrome).toMatch(/\.app-shell--floating-topbar \.agent-connections-page\s*\{[^}]*padding-top: var\(--topbar-h/);
    // 聊天整页（2026-12-01 Hark 式重做）：不再是居中大卡片（adaptive.css 的 .compact-right-panel--page 规则已删），
    // 由 .iris-chat-page 按 --topbar-h 让出顶部（styles/agentChatPage.css）。
    expect(read('styles/adaptive.css')).not.toMatch(/compact-right-panel--page/);
    expect(read('styles/agentChatPage.css')).toMatch(/\.iris-chat-page \{[^}]*padding: calc\(var\(--topbar-h/);
    expect(chrome).toMatch(/\.app-shell--floating-topbar \.cut-page\s*\{[^}]*padding-top: var\(--topbar-h/);
    expect(read('components/agent/AgentWorkspace.tsx')).toMatch(/className="agent-connections-page /);
  });

  it('AppShell adds the class only when asked', () => {
    const { container, rerender } = render(<AppShell themeBackground="#fff" main={<div />} />);
    expect(container.querySelector('.app-shell')?.classList.contains('app-shell--floating-topbar')).toBe(false);
    rerender(<AppShell themeBackground="#fff" main={<div />} floatingTopbar />);
    expect(container.querySelector('.app-shell')?.classList.contains('app-shell--floating-topbar')).toBe(true);
  });
});
