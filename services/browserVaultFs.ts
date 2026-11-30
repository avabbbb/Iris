// Browser IndexedDB VaultFsBackend + iris.service/1 Runtime Bridge.
// Wires commit ccb8485e (iris.vault/1 layout + VaultFs) and commits 73b45371 / aa085824
// (iris.service/1 manifest + migrateEffectiveMappingsToManifests) into the live browser app.
//
// Invariants enforced:
// - Satisfies the exact VaultFsBackend contract (readBytes / writeBytes(mode create|replace) / list / remove)
// - Every config/services/<id>.json passes parseServiceManifest + assertNoVaultSecrets (NEVER stores raw API keys!)
// - Supports toggling provenance.confirmed per model and exporting sanitized iris.service/1 JSON.

import localforage from 'localforage';
import { createVaultFs, VaultFsError } from '../tools/iris/contracts/vault/vault-fs.js';
import { normalizeVaultPath, vaultPaths, VAULT_FORMAT } from '../tools/iris/contracts/vault/layout.js';
import { isModelEffective, modelPriceKnown, parseServiceManifest } from '../tools/iris/contracts/service-manifest.js';
import { migrateEffectiveMappingsToManifests } from './modelManifestMigration';
import type { UserApiKey } from '../types';

export interface BrowserVaultBackend {
  kind: 'indexeddb';
  readBytes(path: string): Promise<Uint8Array | null>;
  writeBytes(path: string, bytes: Uint8Array, options: { mode: 'create' | 'replace' }): Promise<void>;
  list(dir: string): Promise<Array<{ name: string; kind: 'file' | 'directory' }>>;
  remove(path: string): Promise<boolean>;
}

/**
 * Create a VaultFsBackend persisted in browser IndexedDB (via localforage).
 * Follows the exact contract tested by tests/vaultFs.test.ts.
 */
export function createIndexedDbVaultBackend(options: { name?: string; storeName?: string; db?: LocalForage } = {}): BrowserVaultBackend {
  const db = options.db || localforage.createInstance({
    name: options.name || 'iris_vault_fs_v1',
    storeName: options.storeName || 'files',
  });

  // Serialize writes to keep create-only conflict checks atomic inside a browser tab.
  let writeChain: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const next = writeChain.catch(() => undefined).then(task);
    writeChain = next.catch(() => undefined);
    return next;
  };

  const toUint8 = (raw: unknown): Uint8Array | null => {
    if (!raw) return null;
    if (raw instanceof Uint8Array) return raw.slice();
    if (ArrayBuffer.isView(raw)) return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength).slice();
    if (raw instanceof ArrayBuffer) return new Uint8Array(raw.slice(0));
    if (Array.isArray(raw)) return new Uint8Array(raw);
    return null;
  };

  return {
    kind: 'indexeddb',
    async readBytes(path: string) {
      const key = normalizeVaultPath(path);
      return toUint8(await db.getItem(key));
    },
    writeBytes(path: string, bytes: Uint8Array, { mode }: { mode: 'create' | 'replace' }) {
      return serial(async () => {
        const key = normalizeVaultPath(path);
        const existingKeys = await db.keys();
        if (mode === 'create' && existingKeys.includes(key)) {
          throw new VaultFsError('VAULT_EXISTS', `已存在：${key}`, { path: key });
        }
        for (const existing of existingKeys) {
          if (existing.startsWith(`${key}/`)) {
            throw new VaultFsError('VAULT_IS_DIRECTORY', `是目录：${key}`, { path: key });
          }
        }
        await db.setItem(key, bytes.slice());
      });
    },
    async list(dir: string) {
      const prefix = dir ? `${normalizeVaultPath(dir)}/` : '';
      const entries = new Map<string, 'file' | 'directory'>();
      const keys = await db.keys();
      for (const key of keys) {
        if (!key.startsWith(prefix)) continue;
        const rest = key.slice(prefix.length);
        const slash = rest.indexOf('/');
        if (slash < 0) entries.set(rest, 'file');
        else if (!entries.has(rest.slice(0, slash))) entries.set(rest.slice(0, slash), 'directory');
      }
      return [...entries].map(([name, kind]) => ({ name, kind })).sort((a, b) => a.name.localeCompare(b.name));
    },
    remove(path: string) {
      return serial(async () => {
        const key = normalizeVaultPath(path);
        const existingKeys = await db.keys();
        if (!existingKeys.includes(key)) return false;
        await db.removeItem(key);
        return true;
      });
    },
  };
}

export interface BrowserServiceManifestModelView {
  id: string;
  label: string;
  nodeType: string;
  modes: string[];
  confirmed: boolean;
  effective: boolean;
  priceKnown: boolean;
  pricingBasis: string;
}

export interface BrowserServiceManifestView {
  id: string;
  name: string;
  protocol: string;
  status: string;
  secretRef?: string;
  baseUrl?: string;
  models: BrowserServiceManifestModelView[];
  raw: Record<string, unknown>;
}

export interface BrowserVaultSyncSummary {
  vaultId: string;
  schema: string;
  serviceCount: number;
  modelCount: number;
  confirmedModelCount: number;
  unknownPriceModelCount: number;
  services: BrowserServiceManifestView[];
  migrationWarnings: {
    primaryUnavailable: number;
    splitAcrossServices: number;
    unresolved: number;
  };
}

let sharedVaultFs: ReturnType<typeof createVaultFs> | null = null;

export function getBrowserVaultFs(): ReturnType<typeof createVaultFs> {
  if (!sharedVaultFs) {
    sharedVaultFs = createVaultFs(createIndexedDbVaultBackend());
  }
  return sharedVaultFs;
}

export async function ensureBrowserVaultInitialized(vault = getBrowserVaultFs()): Promise<{ vaultId: string; schema: string }> {
  const manifestPath = vaultPaths.manifest();
  const existing = await vault.readJson(manifestPath);
  if (existing && typeof existing.vaultId === 'string') {
    return { vaultId: existing.vaultId, schema: String(existing.format || VAULT_FORMAT) };
  }
  const now = new Date().toISOString();
  const manifest = {
    format: VAULT_FORMAT,
    vaultId: `vault_${crypto.randomUUID().slice(0, 12)}`,
    createdAt: now,
    minReaderVersion: 1,
  };
  await vault.writeJson(manifestPath, manifest);
  return { vaultId: manifest.vaultId, schema: VAULT_FORMAT };
}

function toServiceManifestView(raw: Record<string, unknown>): BrowserServiceManifestView | null {
  const parsed = parseServiceManifest(raw);
  if (!parsed.manifest) return null;
  const manifest = parsed.manifest;
  return {
    id: manifest.id,
    name: manifest.name,
    protocol: manifest.protocol,
    status: manifest.status,
    secretRef: manifest.secretRef,
    baseUrl: manifest.baseUrl,
    models: (manifest.models || []).map((model: any) => ({
      id: model.id,
      label: String(model.displayName || model.id),
      nodeType: Array.isArray(model.nodeTypes) ? model.nodeTypes.join('/') : String(model.nodeType || 'unknown'),
      modes: Array.isArray(model.modes) ? model.modes : [],
      confirmed: Boolean(model.provenance?.confirmed),
      effective: Boolean(isModelEffective(manifest, model)),
      priceKnown: Boolean(modelPriceKnown(model)),
      pricingBasis: String(model.pricing?.basis || 'unknown'),
    })),
    raw: manifest as unknown as Record<string, unknown>,
  };
}

/**
 * Sync userApiKeys into iris.vault/1 `config/services/<serviceId>.json` via the
 * official `migrateEffectiveMappingsToManifests` migrator (idempotent: preserves
 * user confirmation toggles already persisted in VaultFs).
 */
export async function syncServiceManifestsToBrowserVault(
  userApiKeys: readonly UserApiKey[],
  vault = getBrowserVaultFs(),
): Promise<BrowserVaultSyncSummary> {
  const meta = await ensureBrowserVaultInitialized(vault);
  const { manifests, report } = migrateEffectiveMappingsToManifests([...userApiKeys], new Date().toISOString());

  // Read existing manifests to preserve per-model confirmation choices
  const existingConfirm = new Map<string, boolean>();
  const existingFiles = await vault.list('config/services').catch(() => []);
  for (const file of existingFiles) {
    if (file.kind !== 'file' || !file.name.endsWith('.json')) continue;
    const raw = await vault.readJson(`config/services/${file.name}`).catch(() => null);
    if (!raw || !Array.isArray(raw.models)) continue;
    for (const model of raw.models as Array<{ id?: string; provenance?: { confirmed?: boolean } }>) {
      if (model.id && typeof model.provenance?.confirmed === 'boolean') {
        existingConfirm.set(`${raw.id}::${model.id}`, model.provenance.confirmed);
      }
    }
  }

  const services: BrowserServiceManifestView[] = [];
  for (const rawManifest of manifests as Array<Record<string, unknown>>) {
    const manifestCopy = JSON.parse(JSON.stringify(rawManifest)) as Record<string, any>;
    if (Array.isArray(manifestCopy.models)) {
      manifestCopy.models = manifestCopy.models.map((model: any) => {
        const key = `${manifestCopy.id}::${model.id}`;
        if (existingConfirm.has(key)) {
          return { ...model, provenance: { ...(model.provenance || {}), confirmed: existingConfirm.get(key) } };
        }
        return model;
      });
    }
    const parsed = parseServiceManifest(manifestCopy);
    if (!parsed.manifest) continue;
    // Write into iris.vault/1 config/services/<id>.json — vault.writeJson runs assertNoVaultSecrets!
    await vault.writeJson(vaultPaths.service(parsed.manifest.id), parsed.manifest);
    const view = toServiceManifestView(parsed.manifest as unknown as Record<string, unknown>);
    if (view) services.push(view);
  }

  const allModels = services.flatMap(service => service.models);
  return {
    vaultId: meta.vaultId,
    schema: meta.schema,
    serviceCount: services.length,
    modelCount: allModels.length,
    confirmedModelCount: allModels.filter(m => m.confirmed).length,
    unknownPriceModelCount: allModels.filter(m => !m.priceKnown).length,
    services,
    migrationWarnings: {
      primaryUnavailable: report.primaryUnavailable.length,
      splitAcrossServices: report.splitAcrossServices.length,
      unresolved: report.unresolved.length,
    },
  };
}

/**
 * Toggle `provenance.confirmed` on a declared model inside `config/services/<serviceId>.json`
 * and persist atomically through VaultFs (strict schema + secret check enforced).
 */
export async function setServiceModelConfirmedInVault(
  serviceId: string,
  modelId: string,
  confirmed: boolean,
  vault = getBrowserVaultFs(),
): Promise<BrowserServiceManifestView | null> {
  const path = vaultPaths.service(serviceId);
  const current = await vault.readJson(path);
  if (!current || !Array.isArray(current.models)) return null;
  const updated = {
    ...current,
    models: (current.models as Array<Record<string, any>>).map(model => model.id === modelId
      ? { ...model, provenance: { ...(model.provenance || { prefilledFrom: 'user' }), confirmed } }
      : model),
  };
  const parsed = parseServiceManifest(updated);
  if (!parsed.manifest) return null;
  await vault.writeJson(path, parsed.manifest);
  return toServiceManifestView(parsed.manifest as unknown as Record<string, unknown>);
}
