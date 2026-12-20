import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const fetchModelsWithCache = vi.hoisted(() => vi.fn());
vi.mock('../services/modelFetcher', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/modelFetcher')>();
  return { ...actual, fetchModelsWithCache };
});
const validateApiKey = vi.hoisted(() => vi.fn());
vi.mock('../services/aiGateway', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/aiGateway')>();
  return { ...actual, validateApiKey };
});

import { SettingsPanel } from '../components/SettingsPanel';
import { translations } from '../utils/translations';

const zhT = (key: string, ...args: unknown[]): string => {
  const value = key.split('.').reduce<unknown>((current, part) => {
    if (!current || typeof current !== 'object' || !(part in current)) return undefined;
    return (current as Record<string, unknown>)[part];
  }, translations.zho as unknown);
  return String(typeof value === 'function' ? value(...args) : (value ?? key));
};

const FETCHED = ['mock-a', 'mock-b', 'mock-c', 'mock-d', 'mock-e'].map(id => ({ id, name: id, capability: 'text' as const }));

describe('SettingsPanel API key paste', () => {
  it('fetches models on paste but leaves the model list for the user to pick', async () => {
    fetchModelsWithCache.mockResolvedValue({ ok: true, models: FETCHED, capabilitySummary: ['text'] });
    render(
      <SettingsPanel
        isOpen
        onClose={() => undefined}
        resolvedTheme="dark"
        userApiKeys={[]}
        onAddApiKey={() => undefined}
        onDeleteApiKey={() => undefined}
        onUpdateApiKey={() => undefined}
        onSetDefaultApiKey={() => undefined}
        t={zhT}
        clearKeysOnExit={false}
        setClearKeysOnExit={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /添加 API Key|添加供应商|添加 AI 服务/i }));
    const keyInput = document.querySelector('input[name="apiKey"]') as HTMLInputElement;
    const pasted = 'sk-proj-test-paste-key';
    fireEvent.paste(keyInput, { clipboardData: { getData: () => pasted } });
    fireEvent.change(keyInput, { target: { value: pasted } });

    await waitFor(() => expect(fetchModelsWithCache).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('key-dialog-detect-hint').textContent).toMatch(/5/));
    // 粘贴只做拉取校验：拉到的 5 个模型一个都不能自动出现在模型列表里。
    for (const model of FETCHED) expect(screen.queryByText(model.id)).toBeNull();

    // 打开「获取模型」弹窗后，拉到的模型出现在「新获取」栏里供勾选。
    fireEvent.click(screen.getByRole('button', { name: zhT('settingsExtra.keyDialog.fetchModels') }));
    const fresh = await screen.findByTestId('channel-model-picker-fresh');
    await waitFor(() => expect(within(fresh).getByText('mock-a')).toBeInTheDocument());
  });

  it('opens the picker on 验证并保存 when no model was picked yet, then saves only the picked ones', async () => {
    fetchModelsWithCache.mockResolvedValue({ ok: true, models: FETCHED, capabilitySummary: ['text'] });
    validateApiKey.mockResolvedValue({ ok: true, models: FETCHED, capabilitySummary: ['text'] });
    const onAddApiKey = vi.fn();
    render(
      <SettingsPanel
        isOpen
        onClose={() => undefined}
        resolvedTheme="dark"
        userApiKeys={[]}
        onAddApiKey={onAddApiKey}
        onDeleteApiKey={() => undefined}
        onUpdateApiKey={() => undefined}
        onSetDefaultApiKey={() => undefined}
        t={zhT}
        clearKeysOnExit={false}
        setClearKeysOnExit={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /添加 API Key|添加供应商|添加 AI 服务/i }));
    const keyInput = document.querySelector('input[name="apiKey"]') as HTMLInputElement;
    const pasted = 'sk-proj-test-paste-key';
    fireEvent.paste(keyInput, { clipboardData: { getData: () => pasted } });
    fireEvent.change(keyInput, { target: { value: pasted } });
    await waitFor(() => expect(fetchModelsWithCache).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: zhT('settingsExtra.keyDialog.validateAndSave') }));
    // 没挑过模型：不直接保存，而是先弹出选择器。
    const fresh = await screen.findByTestId('channel-model-picker-fresh');
    expect(onAddApiKey).not.toHaveBeenCalled();
    fireEvent.click(within(fresh).getByLabelText('mock-b'));
    fireEvent.click(within(screen.getByTestId('channel-model-picker')).getByRole('button', { name: '确定' }));

    await waitFor(() => expect(onAddApiKey).toHaveBeenCalledTimes(1));
    const saved = onAddApiKey.mock.calls[0][0];
    const ids: string[] = saved.models.map((m: { id: string }) => m.id);
    expect(ids).toContain('mock-b');
    for (const other of ['mock-a', 'mock-c', 'mock-d', 'mock-e']) expect(ids).not.toContain(other);
  });
});
