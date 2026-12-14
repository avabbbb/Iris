import { describe, expect, it } from 'vitest';
import { bytesToBase64, decryptKeys, encryptKeys, loadKeysDecrypted, saveKeysEncrypted } from '../utils/keyVault';

// B3 (release readiness): an OpenRouter service with a 474-model catalogue (~125 KB vault) showed 已验证
// but was never saved — base64 via String.fromCharCode(...bytes) overflowed the call stack and the
// rejection was swallowed.
function bigCatalogueKey(models = 4000) {
  return [{
    id: 'or-1', provider: 'openai-compatible', baseUrl: 'https://openrouter.ai/api/v1', key: 'sk-or-test',
    models: Array.from({ length: models }, (_, i) => ({ id: `vendor/model-${i}`, name: `Vendor Model ${i} (long display name for size)`, contextLength: 128000 })),
  }];
}

describe('key vault with a large model catalogue (B3)', () => {
  it('encrypts and decrypts a ~600 KB payload without a stack overflow', async () => {
    const keys = bigCatalogueKey();
    expect(JSON.stringify(keys).length).toBeGreaterThan(400_000);
    const encoded = await encryptKeys(keys);
    expect(await decryptKeys(encoded)).toEqual(keys);
  });

  it('persists and reloads a large catalogue through the vault', async () => {
    const keys = bigCatalogueKey();
    await saveKeysEncrypted(keys);
    expect(await loadKeysDecrypted()).toEqual(keys);
  });

  it('bytesToBase64 matches btoa for small and chunk-boundary inputs', () => {
    for (const n of [0, 1, 0x8000 - 1, 0x8000, 0x8000 + 7]) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 31) & 0xff);
      let ref = '';
      for (const b of bytes) ref += String.fromCharCode(b);
      expect(bytesToBase64(bytes)).toBe(btoa(ref));
    }
  });
});
