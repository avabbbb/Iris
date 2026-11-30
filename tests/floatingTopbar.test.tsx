// 浮动顶栏（styles/chrome.css，DESIGN §9.4）：画布视图一直是「顶部 52% → 0% 渐变 + 6px 模糊」的浮动顶栏；
// 2026-12-01 用户批准 Agent 与 Cut 视图复用同一条规则（不复制数值），页面内容按 --topbar-h 让出顶部。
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

  it('App marks the shell floating for the Agent and Cut views', () => {
    expect(read('App.tsx')).toMatch(/floatingTopbar=\{canvasView === 'agent' \|\| canvasView === 'reverse'\}/);
  });

  it('Agent and Cut content is padded below the floating bar', () => {
    expect(chrome).toMatch(/\.app-shell--floating-topbar \.agent-connections-page\s*\{[^}]*padding-top: var\(--topbar-h/);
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
