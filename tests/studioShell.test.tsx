import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

import { StudioTopMenu, type StudioMenuModel } from '../components/studio/StudioTopMenu';
import { useWorkspaceStore } from '../stores/useWorkspaceStore';

vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({ user: null, isLoggedIn: false }),
}));

const menuModel = (mode: 'workflow' | 'agent'): StudioMenuModel => ({
  mode,
  title: mode === 'workflow' ? 'Workflow project' : 'Agent',
  themeMode: 'light',
  resolvedTheme: 'light',
  language: 'zho',
  status: {
    tone: 'warning',
    label: 'API 2/3',
    detail: '视频生成尚未配置',
  },
  actions: {
    changeMode: vi.fn(),
    setThemeMode: vi.fn(),
    toggleLanguage: vi.fn(),
    openSettings: vi.fn(),
  },
});

describe('shared studio shell', () => {
  it.each(['workflow', 'agent'] as const)('uses the same menu model in %s mode', mode => {
    const model = menuModel(mode);
    render(<MemoryRouter><StudioTopMenu model={model} /></MemoryRouter>);

    expect(screen.getAllByText(model.title).length).toBeGreaterThan(0);
    expect(screen.getByText('API 2/3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    expect(model.actions.openSettings).toHaveBeenCalledOnce();
  });

  it.each(['zho', 'en'] as const)('names the top-level tabs 聊天 · 画布 · 连接 / Chat · Canvas · Connections (%s)', language => {
    render(<MemoryRouter><StudioTopMenu model={{ ...menuModel('workflow'), language }} /></MemoryRouter>);
    const tabs = screen.getAllByRole('tab').map(tab => tab.textContent);
    expect(tabs).toEqual(language === 'zho' ? ['聊天', '画布', '连接'] : ['Chat', 'Canvas', 'Connections']);
    expect(tabs.join(' ')).not.toMatch(/逆向|Reverse|Iris|Cut|Agent/);
  });

  it('switches the persisted view from the top tabs', () => {
    useWorkspaceStore.getState().setCanvasView('spatial');
    render(<MemoryRouter><StudioTopMenu model={menuModel('workflow')} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('tab', { name: '聊天' }));
    expect(useWorkspaceStore.getState().canvasView).toBe('chat');
    expect(screen.getByRole('tab', { name: '聊天' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: '连接' }));
    expect(useWorkspaceStore.getState().canvasView).toBe('connections');
    fireEvent.click(screen.getByRole('tab', { name: '画布' }));
    expect(useWorkspaceStore.getState().canvasView).toBe('spatial');
  });
});
