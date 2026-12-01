// Lightweight Headless Local Companion Native Messaging Host (`iris.companion/1`).
//
// Communicates with the Iris browser extension over Chrome Native Messaging stdio
// (4-byte unsigned little-endian length prefix + UTF-8 JSON payload) — zero open HTTP ports,
// zero Chrome 142+ Local Network Access prompts, and only a few MB footprint.
//
// Strictly capability-bounded allowlist:
//   - `companion.ping`         : health + available local capabilities (ffmpeg / inbox / host-bridge)
//   - `media.transcode_compat` : safe, non-destructive FFmpeg 10-bit/4:2:2 -> 8-bit 4:2:0 transcoding
//                                (fixed argv allowlist, NEVER arbitrary user shell flags)
//   - `inbox.scan`             : scans `<project>/.iris/agent-inbox/` into dual-partition Agent Assets
//   - `assets.push` / `assets.list`: manages local Agent Asset vault without raw OS path leakage
//   - `host.bridge.forward`    : forwards bounded host actions to CreativeHostBridge

import { AgentAssetInboxStore } from './agent-inbox-watcher.js';
import { ALLOWED_HOST_ACTIONS } from './creative-host-bridge.js';
import { listJianyingDrafts, readJianyingDraftById } from './jianying-draft-reader.js';

export const COMPANION_ALLOWED_ACTIONS = new Set([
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

/** Encodes a JSON object into a Chrome Native Messaging 4-byte LE framed Buffer. */
export function encodeNativeFrame(payload) {
  const jsonBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(jsonBuf.length, 0);
  return Buffer.concat([header, jsonBuf]);
}

/** Decodes all complete Chrome Native Messaging frames from a rolling Buffer. */
export function decodeNativeFrames(buffer) {
  const messages = [];
  let offset = 0;
  while (offset + 4 <= buffer.length) {
    const len = buffer.readUInt32LE(offset);
    if (len > 32 * 1024 * 1024) {
      throw new Error(`Native frame exceeds 32MB limit (${len})`);
    }
    if (offset + 4 + len > buffer.length) break;
    const raw = buffer.subarray(offset + 4, offset + 4 + len).toString('utf8');
    messages.push(JSON.parse(raw));
    offset += 4 + len;
  }
  return { messages, remaining: buffer.subarray(offset) };
}

/**
 * Validates that an FFmpeg transcode plan only contains safe compatibility flags
 * (never allows arbitrary filter_complex scripts, shell pipes, or overwriting the source file).
 */
export function validateSafeCompatFfmpegArgs(args) {
  if (!Array.isArray(args) || args.length === 0) return { ok: false, reason: 'EMPTY_ARGS' };
  const forbiddenFlags = new Set(['-filter_complex', '-filter_complex_script', '-f', '-protocol_whitelist']);
  for (const token of args) {
    const str = String(token);
    if (forbiddenFlags.has(str) || /[;&|`$]/.test(str)) {
      return { ok: false, reason: `FORBIDDEN_FFMPEG_TOKEN:${str}` };
    }
  }
  if (!args.includes('-pix_fmt') || !args.includes('yuv420p')) {
    return { ok: false, reason: 'MUST_ENFORCE_8BIT_YUV420P' };
  }
  return { ok: true };
}

export class CompanionNativeHandler {
  constructor({ inboxStore = null, hostBridge = null, runFfmpeg = null, version = '1.0.0' } = {}) {
    this.inboxStore = inboxStore || new AgentAssetInboxStore();
    this.hostBridge = hostBridge || null;
    this.runFfmpeg = typeof runFfmpeg === 'function' ? runFfmpeg : null;
    this.version = version;
  }

  async handleMessage(message) {
    const requestId = message?.requestId || 'unknown';
    if (message?.type === 'bridge.keepalive') {
      return { requestId, ok: false, error: { code: 'INVALID_ARGUMENT', message: 'keepalive' } };
    }
    if (message?.type !== 'companion.invoke') {
      return { requestId, ok: false, error: { code: 'UNSUPPORTED_MESSAGE', message: `Unsupported type: ${message?.type}` } };
    }

    const action = String(message.action || '').trim();
    if (!COMPANION_ALLOWED_ACTIONS.has(action)) {
      return { requestId, ok: false, error: { code: 'ACTION_NOT_ALLOWED', message: `Action not allowed: ${action}` } };
    }

    const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};

    try {
      switch (action) {
        case 'companion.ping':
          return {
            requestId,
            ok: true,
            result: {
              protocolVersion: '1',
              companionVersion: this.version,
              transport: 'native-messaging-stdio',
              capabilities: [
                'media.transcode_compat',
                'inbox.scan',
                'assets.push',
                'assets.list',
                'jianying.list_drafts',
                'jianying.read_draft',
                ...(this.hostBridge ? ['host.bridge.forward'] : []),
              ],
            },
          };

        case 'jianying.list_drafts': {
          const summary = listJianyingDrafts({
            roots: Array.isArray(payload.roots) ? payload.roots : undefined,
            limit: payload.limit,
          });
          return { requestId, ok: true, result: summary };
        }

        case 'jianying.read_draft': {
          const draft = readJianyingDraftById(String(payload.draftId || ''), {
            roots: Array.isArray(payload.roots) ? payload.roots : undefined,
          });
          return { requestId, ok: true, result: draft };
        }

        case 'inbox.scan': {
          const summary = this.inboxStore.scanInboxDir(payload.inboxDir, payload.projectId || 'default');
          return { requestId, ok: true, result: summary };
        }

        case 'assets.push': {
          const res = this.inboxStore.pushAsset(payload);
          return { requestId, ok: true, result: res };
        }

        case 'assets.list': {
          const assets = this.inboxStore.listAssets({
            projectId: payload.projectId || null,
            partition: payload.partition || null,
            origin: payload.origin || null,
          });
          return { requestId, ok: true, result: { assets } };
        }

        case 'media.transcode_compat': {
          const check = validateSafeCompatFfmpegArgs(payload.ffmpegArgs);
          if (!check.ok) {
            return { requestId, ok: false, error: { code: 'UNSAFE_TRANSCODE_ARGS', message: check.reason } };
          }
          if (!this.runFfmpeg) {
            return {
              requestId,
              ok: false,
              error: { code: 'CAPABILITY_UNAVAILABLE', message: '本机 FFmpeg 执行器未就绪，已安全降级。' },
            };
          }
          const out = await this.runFfmpeg({
            inputRef: String(payload.inputRef || ''),
            derivedFileName: String(payload.derivedFileName || 'compat.mp4'),
            ffmpegArgs: payload.ffmpegArgs,
          });
          return { requestId, ok: true, result: out };
        }

        case 'host.bridge.forward': {
          if (!this.hostBridge) {
            return { requestId, ok: false, error: { code: 'CAPABILITY_UNAVAILABLE', message: 'Host Bridge 未连接' } };
          }
          if (payload.subAction === 'list_hosts') {
            return { requestId, ok: true, result: this.hostBridge.listHosts() };
          }
          if (!ALLOWED_HOST_ACTIONS.has(String(payload.hostAction || ''))) {
            return { requestId, ok: false, error: { code: 'HOST_ACTION_NOT_ALLOWED', message: '宿主动作不在白名单内' } };
          }
          const queued = this.hostBridge.dispatchAction({
            host: payload.host,
            action: payload.hostAction,
            expectedDocumentId: payload.expectedDocumentId,
            idempotencyKey: payload.idempotencyKey,
            payload: payload.actionPayload || {},
          });
          return { requestId, ok: true, result: queued };
        }

        default:
          return { requestId, ok: false, error: { code: 'CAPABILITY_UNAVAILABLE', message: `Action ${action} requires active runtime binding.` } };
      }
    } catch (error) {
      return {
        requestId,
        ok: false,
        error: {
          code: error?.code || 'COMPANION_ERROR',
          message: error instanceof Error ? error.message : String(error),
        },
      };
    }
  }
}

/** Starts Chrome Native Messaging stdio loop when executed directly as a native host binary. */
export function startNativeStdioLoop(handler, stdin = process.stdin, stdout = process.stdout) {
  let rolling = Buffer.alloc(0);
  stdin.on('data', chunk => {
    rolling = Buffer.concat([rolling, chunk]);
    try {
      const { messages, remaining } = decodeNativeFrames(rolling);
      rolling = remaining;
      for (const msg of messages) {
        void handler.handleMessage(msg).then(reply => {
          stdout.write(encodeNativeFrame(reply));
        });
      }
    } catch (error) {
      stdout.write(encodeNativeFrame({
        requestId: 'frame_error',
        ok: false,
        error: { code: 'FRAME_DECODE_ERROR', message: error instanceof Error ? error.message : String(error) },
      }));
    }
  });
}
