// Unified One-Workspace Disk Store (Single Source of Truth for Web + Desktop + Host Plugins + CLI).
// Stores lightweight project metadata, Cut timelines, unified Hybrid Asset ID index, Memory & Skills
// in `~/.iris/workspace/workspace.v1.json` with atomic write-and-rename and optimistic revision locking.
// Large media stays local by content hash (never duplicated or stuffed into JSON).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const WORKSPACE_SCHEMA_VERSION = 'iris.workspace/1';

export class WorkspaceStoreError extends Error {
  constructor(code, message, status = 400, details = undefined) {
    super(message);
    this.name = 'WorkspaceStoreError';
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

export function defaultWorkspaceDir() {
  return process.env.IRIS_WORKSPACE_DIR
    ? path.resolve(process.env.IRIS_WORKSPACE_DIR)
    : path.join(os.homedir(), '.iris', 'workspace');
}

function createEmptyWorkspace(now = new Date().toISOString()) {
  return {
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    workspaceId: 'default',
    revision: 0,
    updatedAt: now,
    updatedByDeviceId: 'local',
    activeProjectId: null,
    projects: [],
    cutTimelines: {},
    assets: {},
    memory: { personal: [], byProject: {} },
  };
}

/** Strip raw secrets / tokens so credentials never enter the shared workspace document. */
function assertNoSecrets(serialized) {
  if (/\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/.test(serialized)) {
    throw new WorkspaceStoreError(
      'SECRET_IN_WORKSPACE',
      '检测到疑似 API Key 明文，已拒绝写入共享工作区文件（凭据只应留在加密 Key Vault）。',
      400,
    );
  }
}

export class OneWorkspaceDiskStore {
  constructor({ dir = defaultWorkspaceDir(), fileName = 'workspace.v1.json' } = {}) {
    this.dir = dir;
    this.filePath = path.join(dir, fileName);
  }

  read() {
    try {
      if (!fs.existsSync(this.filePath)) return createEmptyWorkspace();
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || parsed.schemaVersion !== WORKSPACE_SCHEMA_VERSION) {
        return createEmptyWorkspace();
      }
      return parsed;
    } catch {
      return createEmptyWorkspace();
    }
  }

  /**
   * Revision-checked atomic save.
   * Rejects stale overwrites with `409 REVISION_CONFLICT` including the latest server snapshot
   * so callers can cleanly merge per-project updates without losing work from another tab/app.
   */
  save(input = {}) {
    const current = this.read();
    const expectedRevision = Number(input.expectedRevision);
    if (!Number.isInteger(expectedRevision) || expectedRevision < 0) {
      throw new WorkspaceStoreError('INVALID_REVISION', '保存工作区需要有效的整数 expectedRevision。', 400);
    }
    if (expectedRevision !== current.revision) {
      throw new WorkspaceStoreError(
        'REVISION_CONFLICT',
        `工作区版本冲突（提交基于 rev ${expectedRevision}，最新为 rev ${current.revision}），请合并最新快照后重试。`,
        409,
        { currentRevision: current.revision, latest: current },
      );
    }

    const now = new Date().toISOString();
    const next = {
      schemaVersion: WORKSPACE_SCHEMA_VERSION,
      workspaceId: String(input.workspaceId || current.workspaceId || 'default').slice(0, 64),
      revision: current.revision + 1,
      updatedAt: now,
      updatedByDeviceId: String(input.deviceId || 'local').slice(0, 80),
      activeProjectId: input.activeProjectId ?? current.activeProjectId ?? null,
      projects: Array.isArray(input.projects) ? input.projects : current.projects,
      cutTimelines: input.cutTimelines && typeof input.cutTimelines === 'object' ? input.cutTimelines : current.cutTimelines,
      assets: input.assets && typeof input.assets === 'object' ? input.assets : current.assets,
      memory: input.memory && typeof input.memory === 'object' ? input.memory : current.memory,
    };

    const serialized = JSON.stringify(next, null, 2);
    assertNoSecrets(serialized);

    fs.mkdirSync(this.dir, { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, serialized, 'utf8');
    fs.renameSync(tmpPath, this.filePath);
    return next;
  }
}
