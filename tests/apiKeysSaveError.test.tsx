import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// B3: a failed vault write used to be swallowed (`void saveKeysEncrypted(...)`), so the UI kept showing
// 已验证 while nothing was saved. The hook must now expose a visible save error.
vi.mock('../utils/keyVault', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/keyVault')>();
  return {
    ...actual,
    loadKeysDecrypted: vi.fn(async () => []),
    migrateLegacyKeys: vi.fn(async () => undefined),
    saveKeysEncrypted: vi.fn(async () => { throw new RangeError('Maximum call stack size exceeded'); }),
  };
});

describe('useApiKeys vault save failure (B3)', () => {
  it('surfaces keyVaultSaveError when the encrypted save rejects', async () => {
    const { useApiKeys } = await import('../hooks/useApiKeys');
    const { result } = renderHook(() => useApiKeys(false));
    await waitFor(() => expect(result.current.apiKeysLoaded).toBe(true));
    await act(async () => {
      result.current.setUserApiKeys([{ id: 'k1', provider: 'openai', key: 'sk-test', name: 'RC', isDefault: true } as never]);
    });
    await waitFor(() => expect(result.current.keyVaultSaveError).toMatch(/没有保存成功/));
    expect(result.current.keyVaultSaveError).toMatch(/Maximum call stack/);
  });
});
