// Lightweight Extension <-> Local Companion Native Messaging Forwarding Bridge (`iris.companion/1`).
//
// Solves Chrome 142+ Local Network Access (LNA) restrictions cleanly without a heavy desktop EXE:
//   https://iris.avabbbb.com  --[externally_connectable Port]-->  Extension SW
//                             --[chrome.runtime.connectNative]--> Lightweight Local Companion (stdio)
//
// Security invariants:
//   - Only approved origins in `extension/manifest.json` (`externally_connectable`) may call this bridge.
//   - Strictly bounded companion action allowlist (NEVER arbitrary shell commands or raw filesystem browse).
//   - Every native call enforces timeout + safe structured error mapping.

import { NativeSession, nativeResult } from './native-client.js';

export const COMPANION_PROTOCOL_VERSION = '1';
export const COMPANION_CAPABILITY = 'companion.native.bridge';

export const ALLOWED_COMPANION_ACTIONS = new Set([
  'companion.ping',
  'media.probe',
  'media.transcode_compat',
  'inbox.scan',
  'assets.list',
  'assets.push',
  'lineage.export',
  'host.bridge.forward',
  'jianying.list_drafts',
  'jianying.read_draft',
]);

export function assertAllowedCompanionAction(action) {
  const clean = String(action || '').trim();
  if (!ALLOWED_COMPANION_ACTIONS.has(clean)) {
    const err = new Error(`Companion 动作不在白名单内：${clean || '(空)'}`);
    err.code = 'COMPANION_ACTION_NOT_ALLOWED';
    throw err;
  }
  return clean;
}

/**
 * Registers `companion.invoke` handler on the existing `web-bridge.js` approved Port channel.
 * Injects `createNativeSession` for deterministic Vitest testing without requiring Chrome runtime.
 * @param {(type: string, handler: (message: any, context: any) => Promise<unknown>) => void} onWebMessage
 * @param {{ createNativeSession?: () => { request: (req: unknown, timeoutMs?: number) => Promise<unknown>, disconnect?: () => void }, defaultTimeoutMs?: number }} [options]
 */
export function registerCompanionBridgeHandlers(
  onWebMessage,
  { createNativeSession = () => new NativeSession(), defaultTimeoutMs = 30_000 } = {},
) {
  onWebMessage('companion.invoke', async (message, context) => {
    const action = assertAllowedCompanionAction(message.action);
    const timeoutMs = Math.max(1_000, Math.min(120_000, Number(message.timeoutMs) || defaultTimeoutMs));
    let session;
    try {
      session = createNativeSession();
      const response = await session.request({
        type: 'companion.invoke',
        protocolVersion: COMPANION_PROTOCOL_VERSION,
        origin: context?.origin || '',
        action,
        payload: message.payload && typeof message.payload === 'object' ? message.payload : {},
      }, timeoutMs);
      return nativeResult(response);
    } finally {
      session?.disconnect?.();
    }
  });
}
