/**
 * 何时引导用户安装 / 配对 Iris 浏览器插件（网页端）。
 *
 * 触发原因：
 * - configured：用户配置了只能经代理访问的网关（OpenCode 等，见 llmCorsProxy 的 PROXIED_HOSTS）；
 * - proxy：一次请求即将经同源 Worker 代理 /api/llm-proxy 发出；
 * - quota：Worker 代理返回 429（Cloudflare Workers 配额 / 限流）。
 * 只要插件已配对且支持 llm.fetch 就不提示；请求本身始终照常走代理回退，提示不阻塞任何操作。
 *
 * 频率（不打扰）：「稍后」记 3 天（localStorage），期间只有 429 限流还会再出现一次；
 * 在 429 提示上点「稍后」再静默 24 小时；「不再提醒」永久。
 */
import type { ExtensionBridgeStatus } from './extensionBridge';
import { toProxiedUrl } from './llmCorsProxy';

export type ExtensionNeedReason = 'configured' | 'proxy' | 'quota';
export type ExtensionPromptAction = 'install' | 'pair' | 'approve' | 'update';

/** Edge Add-ons 上的 Iris（扩展 ID ooamcofegnmpkjjnhcakpgecjihopjib）。 */
export const IRIS_EDGE_STORE_URL = 'https://microsoftedge.microsoft.com/addons/detail/iris/ooamcofegnmpkjjnhcakpgecjihopjib';

/**
 * 商店地址：Edge 默认指向已上架的 Edge Add-ons 页；Chrome Web Store 尚未上架，默认为空。
 * 构建时的 VITE_IRIS_EXTENSION_EDGE_URL / VITE_IRIS_EXTENSION_CHROME_URL（旧名 VITE_FLOVART_* 作回退）仍可覆盖。
 */
export const EXTENSION_STORE_URLS = {
  chrome: String(import.meta.env?.VITE_IRIS_EXTENSION_CHROME_URL || import.meta.env?.VITE_FLOVART_EXTENSION_CHROME_URL || ''),
  edge: String(import.meta.env?.VITE_IRIS_EXTENSION_EDGE_URL || import.meta.env?.VITE_FLOVART_EXTENSION_EDGE_URL || IRIS_EDGE_STORE_URL),
};
/** 两个商店地址都不可用时的安装说明（旁加载步骤）。 */
export const EXTENSION_INSTALL_FALLBACK_URL = 'https://github.com/avabbbb/Iris/blob/main/extension/README.md';

export const PROMPT_DISMISS_KEY = 'iris.extensionPrompt.dismissed';
/** 「稍后」的静默截止时间：{ until, quotaUntil }（毫秒时间戳）。 */
export const PROMPT_SNOOZE_KEY = 'iris.extensionPrompt.snooze';
export const PROMPT_SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;
export const PROMPT_QUOTA_SNOOZE_MS = 24 * 60 * 60 * 1000;

const isHttpsUrl = (url: string) => /^https:\/\//.test(url);

/**
 * 「安装插件」打开哪里：
 * - Edge：Edge 商店；没有时用 Chrome 商店（Edge 能装 Chrome 商店的扩展）。
 * - 其他 Chromium（Chrome 等）：有 Chrome 商店就去 Chrome 商店；还没有时仍打开 Edge 商店页——
 *   Chrome 不能直接从 Edge 商店安装，但那一页会提示改用 Edge，比让普通用户去 GitHub 从源码构建旁加载更走得通。
 * - 两个都不是 https 地址时才回退到 GitHub 上的旁加载说明。
 */
export function extensionInstallUrl(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  urls: { chrome: string; edge: string } = EXTENSION_STORE_URLS,
): string {
  const isEdge = /\bEdg\//.test(userAgent);
  const order = isEdge ? [urls.edge, urls.chrome] : [urls.chrome, urls.edge];
  return order.find(isHttpsUrl) ?? EXTENSION_INSTALL_FALLBACK_URL;
}

/** 该 Base URL 是否只能经代理（或插件直连）访问。 */
export function providerNeedsGatewayProxy(baseUrl: string | undefined | null, pageOrigin: string): boolean {
  if (!baseUrl) return false;
  return toProxiedUrl(baseUrl.trim(), pageOrigin) !== null;
}

export function hasProxiedProvider(keys: ReadonlyArray<{ baseUrl?: string }>, pageOrigin: string): boolean {
  return keys.some(key => providerNeedsGatewayProxy(key.baseUrl, pageOrigin));
}

/** Worker 代理被限流 / 配额耗尽（Cloudflare 每日请求上限返回 429）。 */
export function isProxyQuotaResponse(response: Pick<Response, 'status'> | null | undefined): boolean {
  return response?.status === 429;
}

export interface ExtensionPromptInput {
  reason: ExtensionNeedReason | null;
  status: ExtensionBridgeStatus;
  capable: boolean;
  dismissedForever: boolean;
  dismissedThisSession: boolean;
  /** 在 429 提示上点过「稍后」（24 小时内）。 */
  quotaDismissed?: boolean;
  isDesktop?: boolean;
}

export interface ExtensionPromptDecision {
  show: boolean;
  action: ExtensionPromptAction | null;
}

const HIDE: ExtensionPromptDecision = { show: false, action: null };

export function decideExtensionPrompt(input: ExtensionPromptInput): ExtensionPromptDecision {
  if (!input.reason || input.isDesktop || input.capable || input.dismissedForever) return HIDE;
  // 本次会话关过就不再弹，除非代理真被限流（用户此时最需要知道原因）。
  if (input.dismissedThisSession && input.reason !== 'quota') return HIDE;
  if (input.reason === 'quota' && input.quotaDismissed) return HIDE;
  switch (input.status) {
    // 当前构建没配置插件 ID：装了也连不上，提示无意义。
    case 'unconfigured':
    // 尚未探测完成：等结果，避免把已安装的用户误导去安装。
    case 'idle':
    case 'connecting':
      return HIDE;
    case 'not-installed':
      return { show: true, action: 'install' };
    case 'pending':
      return { show: true, action: 'approve' };
    case 'approved':
    case 'unsupported':
      // 已配对但插件版本不支持直连。
      return { show: true, action: 'update' };
    case 'none':
    case 'rejected':
    case 'revoked':
    case 'disconnected':
      return { show: true, action: 'pair' };
    default:
      return HIDE;
  }
}

const REASON_RANK: Record<ExtensionNeedReason, number> = { configured: 1, proxy: 2, quota: 3 };

export interface ExtensionPromptState {
  reason: ExtensionNeedReason | null;
  dismissedForever: boolean;
  dismissedThisSession: boolean;
  quotaDismissed: boolean;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface Snooze {
  until: number;
  quotaUntil: number;
}

function readSnooze(storage: StorageLike | null): Snooze {
  try {
    const parsed = JSON.parse(storage?.getItem(PROMPT_SNOOZE_KEY) || 'null');
    return {
      until: Number.isFinite(parsed?.until) ? parsed.until : 0,
      quotaUntil: Number.isFinite(parsed?.quotaUntil) ? parsed.quotaUntil : 0,
    };
  } catch {
    return { until: 0, quotaUntil: 0 };
  }
}

export function createExtensionPromptStore(storage: StorageLike | null, now: () => number = Date.now) {
  const listeners = new Set<() => void>();
  let dismissedForever = false;
  try {
    dismissedForever = storage?.getItem(PROMPT_DISMISS_KEY) === '1';
  } catch {
    // storage unavailable
  }
  let snooze = readSnooze(storage);
  // 跨会话的「稍后」：静默期内视同本次会话已关闭（429 例外，见 decideExtensionPrompt）。
  let state: ExtensionPromptState = { reason: null, dismissedForever, dismissedThisSession: snooze.until > now(), quotaDismissed: snooze.quotaUntil > now() };
  const set = (patch: Partial<ExtensionPromptState>) => {
    const next = { ...state, ...patch };
    if (
      next.reason === state.reason
      && next.dismissedForever === state.dismissedForever
      && next.dismissedThisSession === state.dismissedThisSession
      && next.quotaDismissed === state.quotaDismissed
    ) return;
    state = next;
    for (const listener of listeners) listener();
  };
  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** 记下需要插件的原因；更强的原因覆盖更弱的（quota > proxy > configured）。 */
    note(reason: ExtensionNeedReason) {
      if (state.reason && REASON_RANK[state.reason] >= REASON_RANK[reason]) return;
      // 429 打破普通的「稍后」，但在 429 提示上点过「稍后」的 24 小时内不再弹。
      set({
        reason,
        dismissedThisSession: reason === 'quota' ? false : state.dismissedThisSession,
        quotaDismissed: snooze.quotaUntil > now(),
      });
    },
    dismiss(forever = false) {
      try {
        if (forever) {
          storage?.setItem(PROMPT_DISMISS_KEY, '1');
        } else {
          const at = now();
          snooze = {
            until: Math.max(snooze.until, at + PROMPT_SNOOZE_MS),
            quotaUntil: state.reason === 'quota' ? at + PROMPT_QUOTA_SNOOZE_MS : snooze.quotaUntil,
          };
          storage?.setItem(PROMPT_SNOOZE_KEY, JSON.stringify(snooze));
        }
      } catch {
        // storage unavailable; still hide for this session
      }
      set({
        dismissedThisSession: true,
        dismissedForever: forever || state.dismissedForever,
        quotaDismissed: state.quotaDismissed || (!forever && state.reason === 'quota'),
      });
    },
  };
}

export type ExtensionPromptStore = ReturnType<typeof createExtensionPromptStore>;

let shared: ExtensionPromptStore | null = null;
export function getExtensionPromptStore(): ExtensionPromptStore {
  if (!shared) {
    let storage: StorageLike | null = null;
    try {
      storage = typeof localStorage !== 'undefined' ? localStorage : null;
    } catch {
      storage = null;
    }
    shared = createExtensionPromptStore(storage);
  }
  return shared;
}
