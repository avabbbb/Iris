// @vitest-environment node
// 何时提示安装 / 配对插件：检测逻辑、"不再提醒"、代理与 429 触发（请求仍经代理照常完成）。
import { describe, expect, it, vi } from 'vitest';
import {
  IRIS_SIDELOAD_EXTENSION_ID,
  IRIS_STORE_EXTENSION_IDS,
  createExtensionBridge,
  defaultExtensionIds,
  type ChromePortLike,
} from '../services/extensionBridge';
import {
  EXTENSION_INSTALL_FALLBACK_URL,
  EXTENSION_STORE_URLS,
  IRIS_EDGE_STORE_URL,
  PROMPT_DISMISS_KEY,
  createExtensionPromptStore,
  decideExtensionPrompt,
  extensionInstallUrl,
  hasProxiedProvider,
  isProxyQuotaResponse,
  providerNeedsGatewayProxy,
  type ExtensionPromptInput,
} from '../services/extensionInstallPrompt';
import { createLlmProxyFetch } from '../services/llmCorsProxy';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false }));

const ORIGIN = 'https://iris.avabbbb.com';
const base: ExtensionPromptInput = {
  reason: 'configured',
  status: 'not-installed',
  capable: false,
  dismissedForever: false,
  dismissedThisSession: false,
};

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return { data, getItem: (key: string) => data[key] ?? null, setItem: (key: string, value: string) => { data[key] = value; } };
}

describe('provider detection', () => {
  it('flags only gateways that need the proxy (OpenCode)', () => {
    expect(providerNeedsGatewayProxy('https://opencode.ai/zen/v1', ORIGIN)).toBe(true);
    expect(providerNeedsGatewayProxy(' https://opencode.ai/inference/go/openai/v1 ', ORIGIN)).toBe(true);
    expect(providerNeedsGatewayProxy('https://api.openai.com/v1', ORIGIN)).toBe(false);
    expect(providerNeedsGatewayProxy(undefined, ORIGIN)).toBe(false);
    expect(hasProxiedProvider([{ baseUrl: 'https://api.anthropic.com' }, {}], ORIGIN)).toBe(false);
    expect(hasProxiedProvider([{ baseUrl: 'https://api.anthropic.com' }, { baseUrl: 'https://opencode.ai/zen/v1' }], ORIGIN)).toBe(true);
  });

  it('treats 429 from the proxy as quota exhaustion', () => {
    expect(isProxyQuotaResponse({ status: 429 })).toBe(true);
    expect(isProxyQuotaResponse({ status: 500 })).toBe(false);
    expect(isProxyQuotaResponse(null)).toBe(false);
  });
});

describe('decideExtensionPrompt', () => {
  it('maps bridge status to the right action', () => {
    expect(decideExtensionPrompt(base)).toEqual({ show: true, action: 'install' });
    for (const status of ['none', 'rejected', 'revoked', 'disconnected'] as const) {
      expect(decideExtensionPrompt({ ...base, status }).action).toBe('pair');
    }
    expect(decideExtensionPrompt({ ...base, status: 'pending' }).action).toBe('approve');
    expect(decideExtensionPrompt({ ...base, status: 'approved' }).action).toBe('update');
    expect(decideExtensionPrompt({ ...base, status: 'unsupported' }).action).toBe('update');
  });

  it('stays hidden when not needed, already capable, undetectable, or on desktop', () => {
    expect(decideExtensionPrompt({ ...base, reason: null }).show).toBe(false);
    expect(decideExtensionPrompt({ ...base, status: 'approved', capable: true }).show).toBe(false);
    for (const status of ['unconfigured', 'idle', 'connecting'] as const) {
      expect(decideExtensionPrompt({ ...base, status }).show).toBe(false);
    }
    expect(decideExtensionPrompt({ ...base, isDesktop: true }).show).toBe(false);
  });

  it('respects dismissal: forever always wins; session dismissal yields only to quota', () => {
    expect(decideExtensionPrompt({ ...base, dismissedForever: true, reason: 'quota' }).show).toBe(false);
    expect(decideExtensionPrompt({ ...base, dismissedThisSession: true, reason: 'proxy' }).show).toBe(false);
    expect(decideExtensionPrompt({ ...base, dismissedThisSession: true, reason: 'quota' }).show).toBe(true);
  });
});

describe('extension prompt store', () => {
  it('escalates the reason and persists "don\'t remind again"', () => {
    const storage = memoryStorage();
    const store = createExtensionPromptStore(storage);
    const listener = vi.fn();
    store.subscribe(listener);
    store.note('proxy');
    store.note('configured');
    expect(store.getState().reason).toBe('proxy');
    store.dismiss(false);
    expect(store.getState()).toMatchObject({ dismissedThisSession: true, dismissedForever: false });
    store.note('quota');
    expect(store.getState()).toMatchObject({ reason: 'quota', dismissedThisSession: false });
    store.dismiss(true);
    expect(storage.data[PROMPT_DISMISS_KEY]).toBe('1');
    expect(createExtensionPromptStore(storage).getState().dismissedForever).toBe(true);
    expect(listener).toHaveBeenCalled();
  });
});

describe('install URL', () => {
  const chromeUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const edgeUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
  const STORE_ID = 'ooamcofegnmpkjjnhcakpgecjihopjib';

  it('defaults to the published Edge Add-ons page when no env var is set', () => {
    expect(IRIS_EDGE_STORE_URL).toBe(`https://microsoftedge.microsoft.com/addons/detail/iris/${STORE_ID}`);
    expect(EXTENSION_STORE_URLS.edge).toBe(IRIS_EDGE_STORE_URL);
    expect(EXTENSION_STORE_URLS.chrome).toBe('');
  });

  it('Edge UA opens the Edge store by default', () => {
    expect(extensionInstallUrl(edgeUa)).toBe(IRIS_EDGE_STORE_URL);
  });

  it('Chrome UA opens the Edge store page while there is no Chrome Web Store listing', () => {
    expect(extensionInstallUrl(chromeUa)).toBe(IRIS_EDGE_STORE_URL);
    expect(extensionInstallUrl(chromeUa)).not.toBe(EXTENSION_INSTALL_FALLBACK_URL);
  });

  it('prefers each browser\'s own store when both are configured, and env URLs override the default', () => {
    const urls = { chrome: 'https://chromewebstore.google.com/detail/x', edge: 'https://microsoftedge.microsoft.com/addons/detail/y' };
    expect(extensionInstallUrl(chromeUa, urls)).toBe(urls.chrome);
    expect(extensionInstallUrl(edgeUa, urls)).toBe(urls.edge);
    expect(extensionInstallUrl(edgeUa, { chrome: urls.chrome, edge: '' })).toBe(urls.chrome);
    expect(extensionInstallUrl(chromeUa, { chrome: '', edge: urls.edge })).toBe(urls.edge);
    expect(extensionInstallUrl(edgeUa, { chrome: '', edge: urls.edge })).toBe(urls.edge);
  });

  it('falls back to the README only when neither store URL is usable', () => {
    expect(extensionInstallUrl(chromeUa, { chrome: '', edge: '' })).toBe(EXTENSION_INSTALL_FALLBACK_URL);
    expect(extensionInstallUrl(edgeUa, { chrome: '', edge: '' })).toBe(EXTENSION_INSTALL_FALLBACK_URL);
    expect(extensionInstallUrl(chromeUa, { chrome: 'javascript:alert(1)', edge: 'http://insecure' })).toBe(EXTENSION_INSTALL_FALLBACK_URL);
  });
});

describe('default extension ids', () => {
  const STORE_ID = 'ooamcofegnmpkjjnhcakpgecjihopjib';

  it('allows the Edge store id and the sideload id without any env var, never a wildcard', () => {
    expect(IRIS_STORE_EXTENSION_IDS).toEqual([STORE_ID]);
    expect(defaultExtensionIds(undefined)).toEqual([STORE_ID, IRIS_SIDELOAD_EXTENSION_ID]);
    expect(defaultExtensionIds('')).toEqual([STORE_ID, IRIS_SIDELOAD_EXTENSION_ID]);
    for (const id of defaultExtensionIds(undefined)) expect(id).toMatch(/^[a-p]{32}$/);
  });

  it('keeps env ids, de-duplicates, and drops invalid entries', () => {
    const extra = 'c'.repeat(32);
    expect(defaultExtensionIds(`${extra}, ${STORE_ID}, *`)).toEqual([extra, STORE_ID, IRIS_SIDELOAD_EXTENSION_ID]);
  });

  it('recognises an extension installed from the Edge store on recheck', async () => {
    const contacted: string[] = [];
    const runtime = {
      connect(id: string): ChromePortLike {
        contacted.push(id);
        const onMessage: Array<(message: unknown) => void> = [];
        const onDisconnect: Array<() => void> = [];
        if (id !== STORE_ID) queueMicrotask(() => onDisconnect.forEach(listener => listener()));
        return {
          postMessage(message) {
            if (id === STORE_ID && (message as { type?: string }).type === 'hello') {
              queueMicrotask(() => onMessage.forEach(listener => listener({ type: 'hello.result', status: 'none', extensionVersion: '1.9.0', capabilities: [] })));
            }
          },
          disconnect() {},
          onMessage: { addListener: listener => onMessage.push(listener as (message: unknown) => void) },
          onDisconnect: { addListener: listener => onDisconnect.push(listener) },
        };
      },
    };
    const bridge = createExtensionBridge({ runtime, extensionIds: defaultExtensionIds(undefined), helloTimeoutMs: 200 });
    const state = await bridge.connect();
    expect(contacted[0]).toBe(STORE_ID);
    expect(state).toMatchObject({ status: 'none', extensionId: STORE_ID, extensionVersion: '1.9.0' });
    expect(decideExtensionPrompt({ ...base, status: state.status }).action).toBe('pair');
  });
});

describe('proxy transport hooks', () => {
  it('reports proxy use and 429 quota while still returning the proxy response', async () => {
    const onProxy = vi.fn();
    const nativeFetch = vi.fn(async () => new Response('slow down', { status: 429 }));
    const fetcher = createLlmProxyFetch({ nativeFetch: nativeFetch as any, origin: ORIGIN, getDirectBridge: () => null, onProxy });
    const response = await fetcher('https://opencode.ai/zen/v1/chat/completions', { method: 'POST', headers: { authorization: 'Bearer k' }, body: '{}' });
    expect(response.status).toBe(429);
    expect(onProxy.mock.calls.map(call => call[0])).toEqual(['proxy', 'quota']);
  });

  it('does not report anything for non-gateway requests', async () => {
    const onProxy = vi.fn();
    const fetcher = createLlmProxyFetch({ nativeFetch: vi.fn(async () => new Response('ok')) as any, origin: ORIGIN, onProxy });
    await fetcher('https://api.openai.com/v1/models');
    expect(onProxy).not.toHaveBeenCalled();
  });

  it('a throwing hint never breaks the request', async () => {
    const fetcher = createLlmProxyFetch({
      nativeFetch: vi.fn(async () => new Response('ok')) as any,
      origin: ORIGIN,
      onProxy: () => { throw new Error('boom'); },
    });
    expect(await (await fetcher('https://opencode.ai/zen/v1/models')).text()).toBe('ok');
  });
});

describe('prompt rate limiting', () => {
  it('"later" snoozes for 3 days across sessions; quota breaks it once, and a quota "later" holds for 24h', async () => {
    const { PROMPT_SNOOZE_KEY, PROMPT_SNOOZE_MS, PROMPT_QUOTA_SNOOZE_MS } = await import('../services/extensionInstallPrompt');
    const storage = memoryStorage();
    let now = 1_000_000;
    const clock = () => now;
    const first = createExtensionPromptStore(storage, clock);
    first.note('proxy');
    first.dismiss(false);
    expect(JSON.parse(storage.data[PROMPT_SNOOZE_KEY]).until).toBe(now + PROMPT_SNOOZE_MS);

    // 下一个会话（1 天后）：仍在静默期，普通原因不弹。
    now += PROMPT_QUOTA_SNOOZE_MS;
    const second = createExtensionPromptStore(storage, clock);
    second.note('proxy');
    const input = (store: ReturnType<typeof createExtensionPromptStore>) => ({ ...base, ...store.getState() });
    expect(decideExtensionPrompt(input(second)).show).toBe(false);
    // 429 打破静默……
    second.note('quota');
    expect(decideExtensionPrompt(input(second)).show).toBe(true);
    // ……在 429 提示上点「稍后」后 24 小时内即使再 429 也不弹。
    second.dismiss(false);
    expect(decideExtensionPrompt(input(second)).show).toBe(false);
    const third = createExtensionPromptStore(storage, clock);
    third.note('quota');
    expect(decideExtensionPrompt(input(third)).show).toBe(false);

    // 静默期过后恢复。
    now += PROMPT_SNOOZE_MS + 1;
    const later = createExtensionPromptStore(storage, clock);
    later.note('proxy');
    expect(decideExtensionPrompt(input(later)).show).toBe(true);
  });
});
