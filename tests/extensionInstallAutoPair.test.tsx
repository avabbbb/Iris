// 守卫（2026-12-15）：在画布上点「安装插件」后回到同一个标签页，不用另开标签页就能自动接上并进入「请求连接」。
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false }));

let bridgeState = { status: 'not-installed', extensionId: null as string | null, extensionVersion: null, capabilities: [] as string[] };
const listeners = new Set<() => void>();
const fakeBridge = {
  getState: () => bridgeState,
  subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
  connect: vi.fn(async () => bridgeState),
  supports: (capability: string) => bridgeState.status === 'approved' && bridgeState.capabilities.includes(capability),
  openChannel: () => null,
};
vi.mock('../services/extensionBridge', () => ({ getExtensionBridge: () => fakeBridge }));

const { ExtensionInstallPrompt, resetExtensionInstallSession, EXTENSION_INSTALL_POLL_MS, EXTENSION_INSTALL_WATCH_MS } = await import('../components/extension/ExtensionInstallPrompt');
const { getExtensionPromptStore, PROMPT_DISMISS_KEY } = await import('../services/extensionInstallPrompt');

function setBridge(patch: Partial<typeof bridgeState>) {
  bridgeState = { ...bridgeState, ...patch };
  for (const listener of listeners) listener();
}

const t = (key: string) => key.split('.').pop() || key;

afterEach(() => {
  localStorage.removeItem(PROMPT_DISMISS_KEY);
  resetExtensionInstallSession();
  vi.useRealTimers();
  fakeBridge.connect.mockClear();
  bridgeState = { status: 'not-installed', extensionId: null, extensionVersion: null, capabilities: [] };
});

describe('ExtensionInstallPrompt auto-pairing after install', () => {
  it('after clicking install, re-probes on focus / visibility and every 3s, then auto-requests pairing and stops', () => {
    vi.useFakeTimers();
    vi.spyOn(window, 'open').mockReturnValue(null);
    const view = render(<ExtensionInstallPrompt isDark={false} t={t} />);
    act(() => getExtensionPromptStore().note('configured'));
    // 还没点安装：回到页面只做不申请配对的探测，也不轮询
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(fakeBridge.connect).toHaveBeenLastCalledWith({ requestPairing: false });
    fakeBridge.connect.mockClear();
    act(() => { vi.advanceTimersByTime(EXTENSION_INSTALL_POLL_MS * 2); });
    expect(fakeBridge.connect).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('install'));
    expect(screen.getByTestId('extension-install-watching').textContent).toContain('reload');
    act(() => { vi.advanceTimersByTime(EXTENSION_INSTALL_POLL_MS); });
    expect(fakeBridge.connect).toHaveBeenCalledWith({ requestPairing: true });
    fakeBridge.connect.mockClear();
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(fakeBridge.connect).toHaveBeenCalledWith({ requestPairing: true });

    // 找到插件但未配对：自动申请一次，不用再点「申请配对」
    fakeBridge.connect.mockClear();
    act(() => setBridge({ status: 'none', extensionId: 'a'.repeat(32) }));
    expect(fakeBridge.connect).toHaveBeenCalledTimes(1);
    expect(fakeBridge.connect).toHaveBeenCalledWith({ requestPairing: true });
    act(() => setBridge({ status: 'pending' }));
    expect(screen.getByText('approve')).toBeTruthy();
    // 找到后停止轮询
    fakeBridge.connect.mockClear();
    act(() => { vi.advanceTimersByTime(EXTENSION_INSTALL_POLL_MS * 3); });
    expect(fakeBridge.connect).not.toHaveBeenCalled();
    view.unmount();
  });

  it('stops polling two minutes after the install click', () => {
    vi.useFakeTimers();
    vi.spyOn(window, 'open').mockReturnValue(null);
    render(<ExtensionInstallPrompt isDark={false} t={t} />);
    act(() => getExtensionPromptStore().note('configured'));
    fireEvent.click(screen.getByText('install'));
    act(() => { vi.advanceTimersByTime(EXTENSION_INSTALL_WATCH_MS + EXTENSION_INSTALL_POLL_MS); });
    fakeBridge.connect.mockClear();
    act(() => { vi.advanceTimersByTime(EXTENSION_INSTALL_POLL_MS * 5); });
    expect(fakeBridge.connect).not.toHaveBeenCalled();
  });
});
