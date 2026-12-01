// Live Authenticated Bidirectional Web <-> Local Creative Host Bridge.
// Connects Iris Web (https://iris.avabbbb.com or localhost) with local DaVinci Resolve,
// After Effects, Premiere Pro, or Photoshop plugins over the existing authenticated agent server.
// Security invariants:
//   - Bounded allowlist of host actions ONLY (never arbitrary shell/script eval).
//   - Frozen expectedDocumentId check prevents mutating the wrong Resolve/AE project after a switch.
//   - Idempotency key deduplicates retries to prevent double Media Pool imports.
//   - Heartbeat TTL marks disconnected hosts offline/stale (never fakes live context).

import crypto from 'node:crypto';

export const SUPPORTED_CREATIVE_HOSTS = new Set([
  'resolve',
  'after-effects',
  'premiere',
  'photoshop',
  'jianying',
]);

/** Hosts that are strictly read-only (never write/mutate native drafts). */
export const READ_ONLY_CREATIVE_HOSTS = new Set(['jianying']);

export const ALLOWED_HOST_ACTIONS = new Set([
  'refresh_context',
  'export_current_frame',
  'import_media_pool_candidate',
  'apply_native_effect',
]);

export class CreativeHostBridgeError extends Error {
  constructor(code, message, status = 400, details = undefined) {
    super(message);
    this.name = 'CreativeHostBridgeError';
    this.code = code;
    this.status = status;
    this.details = details;
  }

  toJSON() {
    return {
      code: this.code,
      message: this.message,
      ...(this.details ? { details: this.details } : {}),
    };
  }
}

function sanitizeString(value, maxLen = 200) {
  return String(value ?? '').trim().slice(0, maxLen);
}

/** Reject raw OS filesystem paths from leaking into web-visible host snapshots. */
function redactPaths(value) {
  if (typeof value === 'string') {
    if (/^(?:[A-Za-z]:\\|\\\\|\/Users\/|\/home\/|\/Volumes\/|file:\/\/)/i.test(value.trim())) {
      const base = value.split(/[\\/]/).filter(Boolean).pop() || 'media';
      return `[local:${base.slice(0, 80)}]`;
    }
    return value;
  }
  if (Array.isArray(value)) return value.slice(0, 80).map(redactPaths);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (/(?:token|secret|apiKey|password|cookie|filePath|fsName|absolutePath)/i.test(k)) continue;
      out[k] = redactPaths(v);
    }
    return out;
  }
  return value;
}

export class CreativeHostBridge {
  constructor({ staleAfterMs = 20_000, actionTimeoutMs = 15_000, nowFn = () => Date.now(), onEvent = null } = {}) {
    this.staleAfterMs = Math.max(2_000, staleAfterMs);
    this.actionTimeoutMs = Math.max(1_000, actionTimeoutMs);
    this.nowFn = nowFn;
    this.onEvent = typeof onEvent === 'function' ? onEvent : null;

    /** @type {Map<string, object>} keyed by host id */
    this.hosts = new Map();
    /** @type {Map<string, object>} keyed by actionId */
    this.actions = new Map();
    /** @type {Map<string, string>} idempotencyKey -> actionId */
    this.idempotencyIndex = new Map();
    /** @type {Map<string, Array<(action: object) => void>>} */
    this.waiters = new Map();
  }

  emit(type, payload) {
    if (!this.onEvent) return;
    try {
      this.onEvent(type, payload);
    } catch { /* listener failure never breaks bridge */ }
  }

  assertHostId(rawHost) {
    const host = sanitizeString(rawHost, 32).toLowerCase();
    if (!SUPPORTED_CREATIVE_HOSTS.has(host)) {
      throw new CreativeHostBridgeError('UNSUPPORTED_HOST', `不支持的创作宿主：${host || '(空)'}`, 400);
    }
    return host;
  }

  /** Plugin heartbeats its live project/timeline/comp/selection context. */
  heartbeat(input = {}) {
    const host = this.assertHostId(input.host);
    const now = this.nowFn();
    const prev = this.hosts.get(host);
    const next = {
      host,
      deviceId: sanitizeString(input.deviceId || 'local-workstation', 80),
      hostVersion: sanitizeString(input.hostVersion || '', 48),
      documentId: sanitizeString(input.documentId || input.projectId || '', 120),
      documentName: sanitizeString(input.documentName || input.projectName || '', 160),
      available: input.available !== false,
      capabilities: Array.isArray(input.capabilities)
        ? input.capabilities.map(c => sanitizeString(c, 48)).filter(Boolean).slice(0, 20)
        : [],
      timeline: input.timeline ? redactPaths(input.timeline) : null,
      compContext: input.compContext ? redactPaths(input.compContext) : null,
      selection: input.selection ? redactPaths(input.selection) : null,
      lastHeartbeatAt: now,
      revision: (prev?.revision || 0) + 1,
    };
    this.hosts.set(host, next);
    const view = this.formatHostView(next, now);
    this.emit('studio_host_updated', view);
    return view;
  }

  disconnect(rawHost) {
    const host = this.assertHostId(rawHost);
    const existed = this.hosts.delete(host);
    // Reject any pending actions waiting for this host immediately
    for (const action of this.actions.values()) {
      if (action.host === host && (action.status === 'queued' || action.status === 'in_progress')) {
        action.status = 'rejected';
        action.completedAt = this.nowFn();
        action.error = { code: 'HOST_DISCONNECTED', message: `宿主 ${host} 已断开连接。` };
        this.notifyWaiters(action.actionId, action);
      }
    }
    this.emit('studio_host_disconnected', { host, disconnectedAt: this.nowFn() });
    return { host, disconnected: existed };
  }

  formatHostView(record, now = this.nowFn()) {
    const ageMs = Math.max(0, now - record.lastHeartbeatAt);
    const status = ageMs > this.staleAfterMs ? 'stale' : (record.available ? 'online' : 'no_document');
    return {
      host: record.host,
      status,
      stale: status === 'stale',
      ageMs,
      deviceId: record.deviceId,
      hostVersion: record.hostVersion,
      documentId: record.documentId,
      documentName: record.documentName,
      capabilities: record.capabilities,
      timeline: record.timeline,
      compContext: record.compContext,
      selection: record.selection,
      revision: record.revision,
      lastHeartbeatAt: new Date(record.lastHeartbeatAt).toISOString(),
    };
  }

  listHosts() {
    const now = this.nowFn();
    return [...this.hosts.values()].map(record => this.formatHostView(record, now));
  }

  getHost(rawHost) {
    const host = this.assertHostId(rawHost);
    const record = this.hosts.get(host);
    if (!record) return { host, status: 'offline', stale: true };
    return this.formatHostView(record, this.nowFn());
  }

  /** Web / Pi Agent dispatches an authorized, bounded action to a connected host plugin. */
  dispatchAction(input = {}) {
    const host = this.assertHostId(input.host);
    const actionType = sanitizeString(input.action, 64);
    if (!ALLOWED_HOST_ACTIONS.has(actionType)) {
      throw new CreativeHostBridgeError(
        'ACTION_NOT_ALLOWED',
        `宿主操作不在安全白名单中：${actionType || '(空)'}。仅允许：${[...ALLOWED_HOST_ACTIONS].join('、')}`,
        403,
      );
    }
    if (READ_ONLY_CREATIVE_HOSTS.has(host) && actionType !== 'refresh_context') {
      throw new CreativeHostBridgeError(
        'READ_ONLY_HOST',
        `宿主 ${host} 为严格只读模式（仅支持读取草稿与时间线上下文，禁止写入草稿）。`,
        403,
        { host, action: actionType },
      );
    }

    const idempotencyKey = sanitizeString(input.idempotencyKey || '', 120);
    if (idempotencyKey) {
      const existingId = this.idempotencyIndex.get(`${host}:${idempotencyKey}`);
      if (existingId && this.actions.has(existingId)) {
        return { action: this.actions.get(existingId), replayed: true };
      }
    }

    const current = this.getHost(host);
    if (current.status === 'offline' || current.status === 'stale') {
      throw new CreativeHostBridgeError(
        'HOST_OFFLINE',
        `宿主 ${host} 当前离线或心跳超时，无法执行实时双向操作。请确认插件正在运行。`,
        409,
        { host, status: current.status },
      );
    }

    const expectedDocumentId = sanitizeString(input.expectedDocumentId || '', 120);
    if (expectedDocumentId && current.documentId && expectedDocumentId !== current.documentId) {
      throw new CreativeHostBridgeError(
        'HOST_PROJECT_MISMATCH',
        `宿主 ${host} 当前打开的工程已切换（预期 ${expectedDocumentId}，实际 ${current.documentId}），已拒绝写入以防错改工程。`,
        409,
        { expectedDocumentId, activeDocumentId: current.documentId },
      );
    }

    const actionId = `hact_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const now = this.nowFn();
    const record = {
      actionId,
      host,
      action: actionType,
      expectedDocumentId: expectedDocumentId || current.documentId || '',
      idempotencyKey: idempotencyKey || actionId,
      payload: redactPaths(input.payload && typeof input.payload === 'object' ? input.payload : {}),
      status: 'queued',
      createdAt: now,
      completedAt: null,
      result: null,
      error: null,
    };

    this.actions.set(actionId, record);
    if (idempotencyKey) this.idempotencyIndex.set(`${host}:${idempotencyKey}`, actionId);
    // Keep bounded action history (last 100 actions)
    if (this.actions.size > 100) {
      const oldestKey = this.actions.keys().next().value;
      if (oldestKey) this.actions.delete(oldestKey);
    }
    this.emit('studio_host_action_queued', { actionId, host, action: actionType });
    return { action: record, replayed: false };
  }

  /** Host plugin polls queued actions for its host id and claims them as in_progress. */
  pollActions(rawHost) {
    const host = this.assertHostId(rawHost);
    const queued = [];
    for (const action of this.actions.values()) {
      if (action.host === host && action.status === 'queued') {
        action.status = 'in_progress';
        queued.push(action);
      }
    }
    return queued;
  }

  /** Host plugin reports execution outcome and optionally refreshes live host context in one round-trip. */
  completeAction(actionId, input = {}) {
    const id = sanitizeString(actionId, 64);
    const action = this.actions.get(id);
    if (!action) {
      throw new CreativeHostBridgeError('ACTION_NOT_FOUND', `找不到宿主操作：${id}`, 404);
    }
    if (action.status === 'confirmed' || action.status === 'rejected' || action.status === 'unknown') {
      return { action, updatedHost: this.getHost(action.host) };
    }

    const status = input.status === 'confirmed' || input.status === 'rejected' || input.status === 'unknown'
      ? input.status
      : (input.ok ? 'confirmed' : 'rejected');
    action.status = status;
    action.completedAt = this.nowFn();
    action.result = input.result ? redactPaths(input.result) : null;
    action.error = input.error ? redactPaths(input.error) : null;

    let updatedHost = this.getHost(action.host);
    if (input.updatedContext && typeof input.updatedContext === 'object') {
      updatedHost = this.heartbeat({ ...input.updatedContext, host: action.host });
    }
    this.emit('studio_host_action_completed', { actionId: id, host: action.host, status });
    this.notifyWaiters(id, action);
    return { action, updatedHost };
  }

  getAction(actionId) {
    const action = this.actions.get(sanitizeString(actionId, 64));
    if (!action) throw new CreativeHostBridgeError('ACTION_NOT_FOUND', `找不到宿主操作：${actionId}`, 404);
    return action;
  }

  waitForAction(actionId, timeoutMs = this.actionTimeoutMs) {
    const action = this.getAction(actionId);
    if (action.status === 'confirmed' || action.status === 'rejected' || action.status === 'unknown') {
      return Promise.resolve(action);
    }
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        const list = this.waiters.get(actionId) || [];
        this.waiters.set(actionId, list.filter(fn => fn !== onDone));
        resolve(this.actions.get(actionId) || action);
      }, Math.max(200, timeoutMs));

      const onDone = settled => {
        clearTimeout(timer);
        resolve(settled);
      };
      const list = this.waiters.get(actionId) || [];
      list.push(onDone);
      this.waiters.set(actionId, list);
    });
  }

  notifyWaiters(actionId, action) {
    const list = this.waiters.get(actionId);
    if (!list || list.length === 0) return;
    this.waiters.delete(actionId);
    for (const fn of list) {
      try { fn(action); } catch { /* ignore */ }
    }
  }
}
