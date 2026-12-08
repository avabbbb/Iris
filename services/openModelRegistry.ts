/**
 * Four-Layer Open Model Capability & Adapter Architecture (`services/openModelRegistry.ts`).
 *
 * Decouples:
 *   Layer 1 · Provider          -> existing `UserApiKey` + encrypted `keyVault` (zero parallel secrets)
 *   Layer 2 · Model & Channel   -> `(provider, keyId, routeId)` channel-specific bindings so the SAME
 *                                  model name (e.g. Seedream 5.5 or MAGI-2) can expose different
 *                                  capabilities across Relay A vs Relay B vs Official channel!
 *   Layer 3 · Capability Schema -> extensible operations, typed inputs (`text|image|video|audio|mask`),
 *                                  dynamic Schema-driven parameter specs (`enum|number|boolean|string`
 *                                  with `showWhen`), typed outputs (`image|video|audio|layers`), craft
 *                                  notes, pricing hints, and verification status.
 *   Layer 4 · Execution Adapter -> unifies `iris.adapter/1` (`ScriptableModelAdapterSpec`) AND
 *                                  `UserScriptProviderDefinition` into ONE live runnable execution path
 *                                  through `aiGateway.ts` + `workflowGeneration.ts` + `Agent Assets`.
 *
 * Security Invariants (AGENTS.md §5):
 *   - NEVER stores or exports plaintext API keys (`SECRET_IN_MANIFEST` hard reject).
 *   - NEVER executes arbitrary `eval()` / `new Function()` JavaScript — declarative JSON mappings only.
 *   - Built-in defaults stay intact; user overrides layer on top with version history & 1-click rollback.
 */

import type { AIProvider, ProductModelMode, UserApiKey } from '../types';
import type { VideoAspectRatio } from './aiGatewayTypes';
import type { WorkflowGenerationCapability } from '../components/workflow/inputResolver';
import type { WorkflowGenerationReferenceRole } from '../components/workflow/types';
import {
  MODEL_ADAPTER_SCHEMA,
  sharedModelAdapterRegistry,
  validateModelAdapterSpec,
  type ModelAdapterCapability,
  type ScriptableModelAdapterSpec,
} from './scriptableModelAdapter';
import type {
  UserScriptProviderDefinition,
  UserScriptValue,
} from './userScriptTypes';

export const OPEN_MODEL_MANIFEST_SCHEMA = 'iris.open-model/1' as const;
export const OPEN_MODEL_BUNDLE_SCHEMA = 'iris.open-model-bundle/1' as const;

const STORAGE_KEY = 'iris.openModelRegistry.v1';

const RAW_SECRET_RE = /\b(?:sk-[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|Bearer\s+(?!\{\{secret\}\})[A-Za-z0-9._-]{16,})\b/i;

export type OpenModelVerificationStatus = 'unverified' | 'dry_run_passed' | 'live_verified';

export interface OpenModelInputSlot {
  readonly role: string;
  readonly kind: 'text' | 'image' | 'video' | 'audio' | 'mask';
  readonly label?: string;
  readonly min?: number;
  readonly max?: number;
  readonly required?: boolean;
}

export interface OpenModelDynamicParam {
  readonly key: string;
  readonly label: string;
  readonly type: 'enum' | 'number' | 'boolean' | 'string';
  readonly description?: string;
  readonly options?: ReadonlyArray<{ value: string | number; label?: string }>;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly default?: string | number | boolean;
  /** Conditional display rule for Schema-driven UI (e.g. show camera preset only when cameraControl=true). */
  readonly showWhen?: { key: string; equals: string | number | boolean };
}

export interface OpenModelOutputSlot {
  readonly kind: 'image' | 'video' | 'audio' | 'layers' | 'text';
  readonly multiple?: boolean;
  readonly label?: string;
}

export interface OpenModelOperationSchema {
  readonly id: string;
  readonly label: string;
  readonly mode: ProductModelMode;
  readonly description?: string;
  readonly inputs: readonly OpenModelInputSlot[];
  readonly parameters: readonly OpenModelDynamicParam[];
  readonly outputs: readonly OpenModelOutputSlot[];
  /** Optional operation-specific adapter spec overriding the model-level adapter. */
  readonly adapterSpec?: ScriptableModelAdapterSpec;
}

export interface OpenModelChannelOverride {
  /** Exact channel selector: binds capabilities to THIS provider/key/route instead of guessing by model name! */
  readonly provider?: AIProvider;
  readonly keyId?: string;
  readonly routeId?: string;
  readonly label?: string;
  readonly modes: readonly ProductModelMode[];
  readonly maxImageReferences?: number;
  readonly maxVideoReferences?: number;
  readonly maxAudioReferences?: number;
  readonly aspectRatios?: readonly VideoAspectRatio[];
  readonly resolutions?: readonly string[];
  readonly durations?: readonly number[];
  readonly audioControl?: 'none' | 'optional' | 'always';
  readonly operations?: readonly OpenModelOperationSchema[];
  readonly adapterSpec?: ScriptableModelAdapterSpec;
  readonly verificationStatus?: OpenModelVerificationStatus;
  readonly verifiedAt?: string;
}

export interface OpenModelManifest {
  readonly schemaVersion: typeof OPEN_MODEL_MANIFEST_SCHEMA;
  readonly id: string;
  readonly name: string;
  readonly shortName?: string;
  readonly company?: string;
  readonly capability: 'image' | 'video';
  readonly provider?: AIProvider;
  readonly officialModelIds?: readonly string[];
  readonly aliases?: readonly string[];
  readonly badge?: string;
  readonly description?: string;
  /** Capability Schema (Layer 3) */
  readonly modes: readonly ProductModelMode[];
  readonly aspectRatios?: readonly VideoAspectRatio[];
  readonly resolutions?: readonly string[];
  readonly durations?: readonly number[];
  readonly qualities?: readonly string[];
  readonly counts?: readonly number[];
  readonly audioControl?: 'none' | 'optional' | 'always';
  readonly supportsWebSearch?: boolean;
  readonly supportsRealPersonCheck?: boolean;
  readonly supportsSeed?: boolean;
  readonly maxImageReferences?: number;
  readonly maxVideoReferences?: number;
  readonly maxAudioReferences?: number;
  /** Schema-driven operations & dynamic parameter definitions for Canvas UI & Agent ToolSearch. */
  readonly operations?: readonly OpenModelOperationSchema[];
  /** Per-provider/per-relay capability overrides (decouples model name from channel capabilities!). */
  readonly channelOverrides?: readonly OpenModelChannelOverride[];
  /** Execution Adapter (Layer 4): either declarative `iris.adapter/1` or `UserScriptProviderDefinition`. */
  readonly adapterSpec?: ScriptableModelAdapterSpec;
  readonly userScriptDefinition?: UserScriptProviderDefinition;
  /** Craft notes, pricing metadata, source docs & verification state. */
  readonly craftNotes?: string;
  readonly pricingHint?: string;
  readonly sourceEvidenceUrl?: string;
  /** 清单从哪来：用户导入 / Agent 编写 / 文档同步；「我的模型」卡据此标注能力来源。 */
  readonly origin?: 'user' | 'agent' | 'docs';
  readonly verificationStatus?: OpenModelVerificationStatus;
  readonly verifiedAt?: string;
  readonly version?: number;
  readonly updatedAt?: string;
}

export interface StoredOpenModelEntry {
  readonly current: OpenModelManifest;
  /** Revision snapshots enabling 1-click version rollback without losing user edits. */
  readonly revisions: readonly OpenModelManifest[];
}

export interface OpenModelBundleExport {
  readonly schemaVersion: typeof OPEN_MODEL_BUNDLE_SCHEMA;
  readonly exportedAt: string;
  readonly secretFreeGuaranteed: true;
  readonly models: readonly OpenModelManifest[];
}

const IMAGE_MODES = new Set<ProductModelMode>(['text-to-image', 'image-to-image', 'image-inpaint', 'image-layer-split']);
const ALL_VALID_MODES = new Set<ProductModelMode>([
  'text-to-image',
  'image-to-image',
  'image-inpaint',
  'image-layer-split',
  'text-to-video',
  'image-to-video',
  'reference-to-video',
  'first-last-frame',
  'video-extension',
  'video-edit',
  'camera-control',
  'motion-transfer',
]);

const normalize = (v?: string | null) => String(v || '').trim().toLowerCase();

export function isImageProductMode(mode: ProductModelMode): boolean {
  return IMAGE_MODES.has(mode);
}

/** Validates an `iris.open-model/1` manifest for schema soundness and zero plaintext secrets. */
export function validateOpenModelManifest(raw: unknown): {
  valid: boolean;
  errors: Array<{ code: string; message: string }>;
} {
  const errors: Array<{ code: string; message: string }> = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: [{ code: 'INVALID_MANIFEST', message: '模型配置必须是 JSON 对象。' }] };
  }
  const m = raw as Partial<OpenModelManifest>;
  if (m.schemaVersion !== OPEN_MODEL_MANIFEST_SCHEMA) {
    errors.push({ code: 'INVALID_SCHEMA', message: `schemaVersion 必须为 ${OPEN_MODEL_MANIFEST_SCHEMA}。` });
  }
  if (!m.id || typeof m.id !== 'string' || !/^[a-z0-9][a-z0-9:._-]{1,79}$/i.test(m.id)) {
    errors.push({ code: 'INVALID_ID', message: '模型 id 须为 2–80 位字母/数字/:._-。' });
  }
  if (!m.name || typeof m.name !== 'string' || !m.name.trim()) {
    errors.push({ code: 'MISSING_NAME', message: '必须填写模型显示名称 name。' });
  }
  if (m.capability !== 'image' && m.capability !== 'video') {
    errors.push({ code: 'INVALID_CAPABILITY', message: 'capability 必须为 image 或 video。' });
  }
  if (!Array.isArray(m.modes) || m.modes.length === 0 || m.modes.some(mode => !ALL_VALID_MODES.has(mode))) {
    errors.push({ code: 'INVALID_MODES', message: 'modes 必须包含至少一种合法的生成/编辑模式。' });
  }

  // Hard security gate: reject ANY plaintext secret anywhere in the manifest or embedded adapters!
  if (RAW_SECRET_RE.test(JSON.stringify(raw))) {
    errors.push({
      code: 'SECRET_IN_MANIFEST',
      message: '检测到明文 API Key！模型映射配置严禁包含密钥，请改用 keyVault secretRef。',
    });
  }

  if (m.adapterSpec) {
    const adapterCheck = validateModelAdapterSpec(m.adapterSpec);
    if (!adapterCheck.valid) {
      for (const err of adapterCheck.errors) errors.push(err);
    }
  }
  if (Array.isArray(m.channelOverrides)) {
    for (let i = 0; i < m.channelOverrides.length; i++) {
      const ov = m.channelOverrides[i];
      if (!ov || !Array.isArray(ov.modes) || ov.modes.length === 0 || ov.modes.some(mode => !ALL_VALID_MODES.has(mode))) {
        errors.push({ code: 'INVALID_CHANNEL_OVERRIDE', message: `channelOverrides[${i}] 缺少合法 modes。` });
      }
      if (ov?.adapterSpec) {
        const subCheck = validateModelAdapterSpec(ov.adapterSpec);
        if (!subCheck.valid) {
          for (const err of subCheck.errors) errors.push(err);
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

function mapModeToWorkflowCapabilities(modes: readonly ProductModelMode[], capability: 'image' | 'video'): WorkflowGenerationCapability[] {
  const out = new Set<WorkflowGenerationCapability>();
  for (const mode of modes) {
    if (mode === 'text-to-image') out.add('text-to-image');
    else if (mode === 'image-to-image' || mode === 'image-inpaint' || mode === 'image-layer-split') out.add('image-edit');
    else if (mode === 'text-to-video') out.add('text-to-video');
    else if (mode === 'image-to-video') out.add('image-to-video');
    else if (mode === 'first-last-frame') out.add('first-last-frame');
    else if (mode === 'video-extension') out.add('video-extension');
    else if (mode === 'reference-to-video' || mode === 'video-edit' || mode === 'camera-control' || mode === 'motion-transfer') {
      out.add('reference-to-video');
    }
  }
  if (out.size === 0) out.add(capability === 'video' ? 'text-to-video' : 'text-to-image');
  return [...out];
}

function templateToUserScriptValue(node: unknown, modelId: string): UserScriptValue {
  if (typeof node === 'string') {
    const exact = /^\{\{([a-zA-Z0-9_.]+)\}\}$/.exec(node.trim());
    if (exact) {
      const expr = exact[1];
      if (expr === 'prompt') return { $path: 'input.prompt' };
      if (expr === 'modelId') return modelId;
      if (expr === 'aspectRatio') return { $path: 'input.parameters.aspectRatio' };
      if (expr === 'durationSec') return { $path: 'input.parameters.durationSec' };
      if (expr === 'resolution') return { $path: 'input.parameters.resolution' };
      if (expr === 'referenceImages') {
        return { $map: { path: 'input.references', where: { path: '$item.type', equals: 'image' }, item: { $path: '$item.href' } } };
      }
      if (expr === 'firstFrameUrl') {
        return { $path: 'input.references.0.href' };
      }
      if (expr === 'lastFrameUrl') {
        return { $path: 'input.references.1.href' };
      }
      if (expr === 'sourceVideoUrl') {
        return { $map: { path: 'input.references', where: { path: '$item.type', equals: 'video' }, item: { $path: '$item.href' } } };
      }
      if (expr.startsWith('params.')) {
        return { $path: `input.parameters.${expr.slice('params.'.length)}` };
      }
    }
    return node;
  }
  if (Array.isArray(node)) {
    return node.map(item => templateToUserScriptValue(item, modelId));
  }
  if (node && typeof node === 'object') {
    const out: Record<string, UserScriptValue> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      out[k] = templateToUserScriptValue(v, modelId);
    }
    return out;
  }
  if (typeof node === 'number' || typeof node === 'boolean' || node === null) return node as UserScriptValue;
  return String(node);
}

/**
 * Unifies Layer 4: compiles a declarative `iris.adapter/1` (`ScriptableModelAdapterSpec`)
 * directly into Iris's existing live `UserScriptProviderDefinition` so `aiGateway.ts` and
 * `workflowGeneration.ts` execute it through ONE unified pipeline with zero eval!
 */
export function compileIrisAdapterToUserScript(
  spec: ScriptableModelAdapterSpec,
  manifest?: Pick<OpenModelManifest, 'capability' | 'modes' | 'maxImageReferences' | 'maxVideoReferences' | 'maxAudioReferences'>,
): UserScriptProviderDefinition | null {
  const check = validateModelAdapterSpec(spec);
  if (!check.valid) return null;
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(spec.endpointUrl);
  } catch {
    return null;
  }
  if (parsedUrl.protocol !== 'https:') return null;

  const isVideo = manifest
    ? manifest.capability === 'video'
    : spec.capabilities.some(c => c === 'i2v' || c === 'first-last-frame' || c === 'video-depth');
  const maxImg = manifest?.maxImageReferences ?? (spec.capabilities.some(c => c !== 't2i') ? 10 : 0);
  const maxVid = manifest?.maxVideoReferences ?? (spec.capabilities.includes('video-depth') || spec.capabilities.includes('omni-ref') ? 3 : 0);
  const maxAud = manifest?.maxAudioReferences ?? (spec.capabilities.includes('omni-ref') ? 3 : 0);

  const supportedReferenceKinds: Array<'image' | 'video' | 'audio'> = [];
  if (maxImg > 0) supportedReferenceKinds.push('image');
  if (maxVid > 0) supportedReferenceKinds.push('video');
  if (maxAud > 0) supportedReferenceKinds.push('audio');

  const supportedReferenceRoles: WorkflowGenerationReferenceRole[] = [
    'reference',
    'first_frame',
    'last_frame',
    'character',
    'style',
    'mask',
    'source_video',
    'source_audio',
  ];

  // Extract auth header from `headers` if any header contains `{{secret}}`
  let auth: { header: string; prefix?: string } | undefined;
  const extraHeaders: Record<string, UserScriptValue> = {};
  for (const [hk, hv] of Object.entries(spec.headers || {})) {
    if (typeof hv === 'string' && hv.includes('{{secret}}')) {
      const prefix = hv.slice(0, hv.indexOf('{{secret}}'));
      auth = { header: hk, ...(prefix ? { prefix } : {}) };
    } else if (typeof hv === 'string') {
      extraHeaders[hk] = hv;
    }
  }

  let poll: UserScriptProviderDefinition['poll'];
  if (spec.poll?.endpointTemplate) {
    try {
      const pollTemplateUrl = new URL(spec.poll.endpointTemplate.replace(/\{\{taskId\}\}/g, 'TASK_ID_PLACEHOLDER'));
      if (pollTemplateUrl.origin === parsedUrl.origin) {
        const relPath = pollTemplateUrl.pathname.replace(/TASK_ID_PLACEHOLDER/g, '{{taskId}}').replace(/^\/+/, '');
        poll = {
          request: { method: 'GET', path: relPath },
          response: {
            kind: isVideo ? 'video' : 'image',
            mediaUrlPath: spec.responseMapping.outputUrlPath,
            base64Path: spec.responseMapping.outputBase64Path,
            statusPath: spec.responseMapping.statusPath,
            errorPath: spec.responseMapping.errorPath,
            successStatuses: spec.poll.doneValues,
            failureStatuses: spec.poll.failedValues,
          },
          intervalMs: 3000,
          timeoutMs: 600_000,
        };
      }
    } catch {
      // Relative poll template fallback
      poll = {
        request: { method: 'GET', path: spec.poll.endpointTemplate.replace(/^\/+/, '') },
        response: {
          kind: isVideo ? 'video' : 'image',
          mediaUrlPath: spec.responseMapping.outputUrlPath,
          base64Path: spec.responseMapping.outputBase64Path,
          statusPath: spec.responseMapping.statusPath,
          errorPath: spec.responseMapping.errorPath,
          successStatuses: spec.poll.doneValues,
          failureStatuses: spec.poll.failedValues,
        },
        intervalMs: 3000,
        timeoutMs: 600_000,
      };
    }
  }

  const baseOrigin = parsedUrl.origin;
  const reqRelPath = parsedUrl.pathname.replace(/^\/+/, '');

  return {
    id: spec.id,
    name: spec.name,
    version: '1',
    endpoint: `${baseOrigin}/`,
    capabilities: manifest
      ? mapModeToWorkflowCapabilities(manifest.modes, manifest.capability)
      : isVideo
        ? ['text-to-video', 'image-to-video', 'first-last-frame', 'reference-to-video']
        : ['text-to-image', 'image-edit'],
    supportedReferenceKinds,
    supportedReferenceRoles,
    maxReferences: { image: maxImg, video: maxVid, audio: maxAud },
    ...(auth ? { auth } : {}),
    request: {
      method: spec.method || 'POST',
      path: reqRelPath,
      ...(Object.keys(extraHeaders).length > 0 ? { headers: extraHeaders } : {}),
      body: templateToUserScriptValue(spec.bodyTemplate, spec.modelId),
    },
    response: {
      kind: isVideo ? 'video' : 'image',
      mediaUrlPath: spec.responseMapping.outputUrlPath,
      base64Path: spec.responseMapping.outputBase64Path,
      taskIdPath: spec.responseMapping.taskIdPath,
      statusPath: spec.responseMapping.statusPath,
      errorPath: spec.responseMapping.errorPath,
    },
    ...(poll ? { poll } : {}),
  };
}

/**
 * Converts a Replicate / OpenAPI 3.x JSON Schema (`components.schemas.Input` or flat JSON schema)
 * into a ready-to-use `OpenModelManifest` with dynamic Schema-driven UI parameter controls!
 */
export function importOpenApiModelSchema(
  openApiDoc: Record<string, unknown>,
  meta: {
    id: string;
    name: string;
    capability: 'image' | 'video';
    company?: string;
    provider?: AIProvider;
    modelId?: string;
    endpointUrl?: string;
    secretRef?: string;
    sourceEvidenceUrl?: string;
  },
): OpenModelManifest {
  const components = openApiDoc?.components as Record<string, unknown> | undefined;
  const schemas = components?.schemas as Record<string, Record<string, unknown>> | undefined;
  const inputSchema = schemas?.Input || (openApiDoc?.Input as Record<string, unknown> | undefined) || openApiDoc;
  const props = (inputSchema?.properties && typeof inputSchema.properties === 'object'
    ? inputSchema.properties
    : {}) as Record<string, Record<string, unknown>>;

  const inputs: OpenModelInputSlot[] = [{ role: 'prompt', kind: 'text', label: '提示词', required: true }];
  const parameters: OpenModelDynamicParam[] = [];
  const modes = new Set<ProductModelMode>([meta.capability === 'video' ? 'text-to-video' : 'text-to-image']);
  let maxImageReferences = 0;
  let maxVideoReferences = 0;
  let maxAudioReferences = 0;
  let aspectRatios: VideoAspectRatio[] | undefined;
  let resolutions: string[] | undefined;
  let durations: number[] | undefined;
  let audioControl: 'none' | 'optional' | 'always' = 'none';

  for (const [key, def] of Object.entries(props)) {
    if (!def || typeof def !== 'object') continue;
    const kLower = key.toLowerCase();
    const title = String(def.title || key);
    const desc = typeof def.description === 'string' ? def.description : undefined;
    const format = String(def.format || '').toLowerCase();
    const type = String(def.type || '').toLowerCase();

    if (kLower === 'prompt' || kLower === 'text') continue;

    // Detect typed media input slots
    if (format === 'uri' || /image|frame|mask|video|audio/.test(kLower)) {
      if (kLower.includes('mask')) {
        inputs.push({ role: 'mask', kind: 'mask', label: title, max: 1 });
        if (meta.capability === 'image') modes.add('image-inpaint');
        continue;
      }
      if (kLower.includes('first_frame') || kLower.includes('start_frame')) {
        inputs.push({ role: 'first_frame', kind: 'image', label: title, max: 1 });
        maxImageReferences = Math.max(maxImageReferences, 2);
        if (meta.capability === 'video') {
          modes.add('image-to-video');
          modes.add('first-last-frame');
        }
        continue;
      }
      if (kLower.includes('last_frame') || kLower.includes('end_frame')) {
        inputs.push({ role: 'last_frame', kind: 'image', label: title, max: 1 });
        maxImageReferences = Math.max(maxImageReferences, 2);
        if (meta.capability === 'video') modes.add('first-last-frame');
        continue;
      }
      if (kLower.includes('video')) {
        const isArr = type === 'array';
        const max = isArr ? Number(def.maxItems) || 3 : 1;
        inputs.push({ role: 'source_video', kind: 'video', label: title, max });
        maxVideoReferences = Math.max(maxVideoReferences, max);
        if (meta.capability === 'video') {
          modes.add('reference-to-video');
          if (kLower.includes('edit') || kLower.includes('source') || (desc && /\bedit/i.test(desc))) modes.add('video-edit');
        }
        continue;
      }
      if (kLower.includes('audio')) {
        const isArr = type === 'array';
        const max = isArr ? Number(def.maxItems) || 3 : 1;
        inputs.push({ role: 'source_audio', kind: 'audio', label: title, max });
        maxAudioReferences = Math.max(maxAudioReferences, max);
        if (meta.capability === 'video') modes.add('reference-to-video');
        continue;
      }
      if (kLower.includes('image') || kLower.includes('ref')) {
        const isArr = type === 'array';
        const max = isArr ? Number(def.maxItems) || 8 : 1;
        inputs.push({ role: 'reference', kind: 'image', label: title, max });
        maxImageReferences = Math.max(maxImageReferences, max);
        if (meta.capability === 'image') modes.add('image-to-image');
        else modes.add(max > 1 ? 'reference-to-video' : 'image-to-video');
        continue;
      }
    }

    // Standard well-known fields
    if (kLower.includes('aspect_ratio') || kLower === 'ratio') {
      if (Array.isArray(def.enum)) aspectRatios = def.enum.map(String) as VideoAspectRatio[];
      continue;
    }
    if (kLower === 'resolution' && Array.isArray(def.enum)) {
      resolutions = def.enum.map(String);
      continue;
    }
    if ((kLower === 'duration' || kLower === 'duration_sec') && Array.isArray(def.enum)) {
      durations = def.enum.map(Number).filter(n => Number.isFinite(n) && n > 0);
      continue;
    }
    if (kLower.includes('generate_audio') || kLower === 'audio_sync') {
      audioControl = 'optional';
    }
    if (kLower.includes('camera')) {
      if (meta.capability === 'video') modes.add('camera-control');
    }

    // Dynamic parameter for Schema-driven UI
    if (Array.isArray(def.enum) && def.enum.length > 0) {
      parameters.push({
        key,
        label: title,
        type: 'enum',
        description: desc,
        options: def.enum.map(v => ({ value: typeof v === 'number' ? v : String(v), label: String(v) })),
        ...(def.default !== undefined ? { default: def.default as string | number } : {}),
      });
    } else if (type === 'integer' || type === 'number') {
      parameters.push({
        key,
        label: title,
        type: 'number',
        description: desc,
        ...(typeof def.minimum === 'number' ? { min: def.minimum } : {}),
        ...(typeof def.maximum === 'number' ? { max: def.maximum } : {}),
        ...(type === 'integer' ? { step: 1 } : {}),
        ...(typeof def.default === 'number' ? { default: def.default } : {}),
      });
    } else if (type === 'boolean') {
      parameters.push({
        key,
        label: title,
        type: 'boolean',
        description: desc,
        ...(typeof def.default === 'boolean' ? { default: def.default } : {}),
      });
    } else if (type === 'string') {
      parameters.push({
        key,
        label: title,
        type: 'string',
        description: desc,
        ...(typeof def.default === 'string' ? { default: def.default } : {}),
      });
    }
  }

  const modeList = [...modes];
  const operations: OpenModelOperationSchema[] = modeList.map(mode => ({
    id: `${meta.id}:${mode}`,
    label: mode,
    mode,
    inputs,
    parameters,
    outputs: [{ kind: meta.capability }],
  }));

  let adapterSpec: ScriptableModelAdapterSpec | undefined;
  if (meta.endpointUrl && meta.modelId) {
    const caps: ModelAdapterCapability[] = meta.capability === 'video'
      ? (['i2v', ...(modes.has('first-last-frame') ? ['first-last-frame' as const] : []), ...(modes.has('reference-to-video') ? ['omni-ref' as const] : [])])
      : (['t2i', ...(modes.has('image-to-image') ? ['i2i' as const] : [])]);
    adapterSpec = {
      schemaVersion: MODEL_ADAPTER_SCHEMA,
      id: `${meta.id.replace(/[^a-z0-9._-]/gi, '-')}-adapter`,
      name: `${meta.name} Adapter`,
      modelId: meta.modelId,
      capabilities: caps,
      secretRef: meta.secretRef || `vault:${meta.id}`,
      endpointUrl: meta.endpointUrl,
      headers: { Authorization: 'Bearer {{secret}}' },
      bodyTemplate: {
        model: '{{modelId}}',
        prompt: '{{prompt}}',
        aspect_ratio: '{{aspectRatio}}',
        ...(meta.capability === 'video' ? { duration: '{{durationSec}}' } : {}),
        ...(maxImageReferences > 0 ? { reference_images: '{{referenceImages}}' } : {}),
      },
      responseMapping: {
        outputUrlPath: 'output.0',
        taskIdPath: 'id',
        statusPath: 'status',
        errorPath: 'error',
      },
    };
  }

  return {
    schemaVersion: OPEN_MODEL_MANIFEST_SCHEMA,
    id: meta.id,
    name: meta.name,
    shortName: meta.name.slice(0, 14),
    company: meta.company || 'Custom',
    capability: meta.capability,
    provider: meta.provider || 'custom',
    officialModelIds: meta.modelId ? [meta.modelId] : [],
    aliases: meta.modelId ? [meta.modelId] : [],
    badge: 'OpenAPI',
    description: typeof inputSchema?.description === 'string' ? inputSchema.description : `${meta.name}（由 OpenAPI Schema 自动导入）`,
    modes: modeList,
    aspectRatios: aspectRatios || (meta.capability === 'video' ? ['16:9', '9:16', '1:1'] : ['1:1', '16:9', '9:16', '4:3', '3:4']),
    resolutions: resolutions || (meta.capability === 'video' ? ['720p', '1080p'] : ['1K', '2K', '4K']),
    durations: durations || (meta.capability === 'video' ? [5, 10] : []),
    audioControl,
    maxImageReferences,
    maxVideoReferences,
    maxAudioReferences,
    operations,
    ...(adapterSpec ? { adapterSpec } : {}),
    sourceEvidenceUrl: meta.sourceEvidenceUrl,
    verificationStatus: 'unverified',
    version: 1,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Generates a copy-pasteable brief for an external Coding Agent (Codex / Claude Code / Chat Agent)
 * so the user can paste ANY vendor API doc and immediately get back an importable `iris.open-model/1` manifest.
 */
export function buildOpenModelCodingAgentPrompt(modelName: string, docsHint = ''): string {
  return [
    `请为 Iris 编写一份开放模型能力与适配清单（schemaVersion: "${OPEN_MODEL_MANIFEST_SCHEMA}"），目标模型：${modelName || '新模型'}。`,
    '重要约束：',
    '1. 只输出一个纯 JSON 对象，严禁写入真实 API Key（密钥用 secretRef + headers["Authorization"] = "Bearer {{secret}}" 占位，运行时由 Iris keyVault 注入）。',
    '2. 不要猜测能力——严格按我附上的中转站/官方文档声明实际支持的 modes（可选：text-to-image / image-to-image / image-inpaint / image-layer-split / text-to-video / image-to-video / reference-to-video / first-last-frame / video-extension / video-edit / camera-control / motion-transfer）。',
    '3. 在 operations[] 中为每个模式声明 typed inputs（text/image/video/audio/mask 及 min/max）和动态 parameters[]（enum/number/boolean/string，可选 showWhen 条件显示），Iris 画布面板会自动据此动态渲染控件。',
    '4. 如同一个模型在不同中转站开放不同能力，请在 channelOverrides[] 按 provider/routeId 分别声明。',
    '5. 在 adapterSpec（schemaVersion: "iris.adapter/1"）中声明 endpointUrl、bodyTemplate、responseMapping 与异步 poll 配置（不含 eval/JS）。',
    docsHint ? `\n附带接口说明：\n${docsHint}` : '',
  ].filter(Boolean).join('\n');
}

// ---------------------------------------------------------------------------
// Persistent Open Model Registry Singleton (Reactive + Versioned + Rollback)
// ---------------------------------------------------------------------------

class OpenModelRegistryStore {
  private entries = new Map<string, StoredOpenModelEntry>();
  private version = 1;
  private readonly listeners = new Set<() => void>();
  private loaded = false;

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    if (typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, StoredOpenModelEntry>;
      if (parsed && typeof parsed === 'object') {
        for (const [id, entry] of Object.entries(parsed)) {
          if (entry?.current && validateOpenModelManifest(entry.current).valid) {
            this.entries.set(id, entry);
            this.syncRuntimeAdapters(entry.current);
          }
        }
      }
    } catch {
      // Corrupt storage degrades cleanly to empty overrides
    }
  }

  private persist(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      const obj: Record<string, StoredOpenModelEntry> = {};
      for (const [id, entry] of this.entries) obj[id] = entry;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // Storage unavailable -> memory only
    }
  }

  private notify(): void {
    this.version += 1;
    for (const fn of this.listeners) {
      try { fn(); } catch { /* ignore */ }
    }
  }

  private readonly compiledUserScripts = new Map<string, UserScriptProviderDefinition>();
  private readonly manifestUserScriptIds = new Map<string, Set<string>>();
  private userScriptSyncSink: {
    register: (definition: UserScriptProviderDefinition) => void;
    unregister?: (id: string) => void;
  } | null = null;

  attachUserScriptProviderSync(
    sink:
      | ((definition: UserScriptProviderDefinition) => void)
      | { register: (definition: UserScriptProviderDefinition) => void; unregister?: (id: string) => void },
  ): void {
    const normalized = typeof sink === 'function' ? { register: sink } : sink;
    this.userScriptSyncSink = normalized;
    for (const definition of this.compiledUserScripts.values()) {
      try { normalized.register(definition); } catch { /* ignore loopback-only in strict userScript */ }
    }
  }

  private emitUserScriptProvider(definition: UserScriptProviderDefinition): void {
    this.compiledUserScripts.set(definition.id, definition);
    if (!this.userScriptSyncSink) return;
    try { this.userScriptSyncSink.register(definition); } catch { /* ignore loopback-only in strict userScript */ }
  }

  private isScriptOwnedByOtherManifest(scriptId: string, excludeManifestId: string): boolean {
    for (const [manifestId, ids] of this.manifestUserScriptIds.entries()) {
      if (manifestId !== excludeManifestId && ids.has(scriptId)) return true;
    }
    return false;
  }

  private pruneOrphanedUserScripts(manifestId: string, keepIds: ReadonlySet<string>): void {
    const prevIds = this.manifestUserScriptIds.get(manifestId);
    if (!prevIds) return;
    for (const oldId of prevIds) {
      if (keepIds.has(oldId)) continue;
      if (this.isScriptOwnedByOtherManifest(oldId, manifestId)) continue;
      this.compiledUserScripts.delete(oldId);
      try { this.userScriptSyncSink?.unregister?.(oldId); } catch { /* ignore */ }
    }
    if (keepIds.size === 0) {
      this.manifestUserScriptIds.delete(manifestId);
    }
  }

  /** Syncs Layer 4 execution adapters into BOTH `sharedModelAdapterRegistry` and `userScriptProviderAdapter`. */
  private syncRuntimeAdapters(manifest: OpenModelManifest): void {
    const nextDefs: UserScriptProviderDefinition[] = [];
    if (manifest.adapterSpec) {
      sharedModelAdapterRegistry.register(manifest.adapterSpec);
      const compiled = compileIrisAdapterToUserScript(manifest.adapterSpec, manifest);
      if (compiled) nextDefs.push(compiled);
    }
    if (manifest.userScriptDefinition) {
      nextDefs.push(manifest.userScriptDefinition);
    }
    if (Array.isArray(manifest.channelOverrides)) {
      for (const ov of manifest.channelOverrides) {
        if (ov.adapterSpec) {
          sharedModelAdapterRegistry.register(ov.adapterSpec);
          const compiled = compileIrisAdapterToUserScript(ov.adapterSpec, {
            capability: manifest.capability,
            modes: ov.modes,
            maxImageReferences: ov.maxImageReferences ?? manifest.maxImageReferences,
            maxVideoReferences: ov.maxVideoReferences ?? manifest.maxVideoReferences,
            maxAudioReferences: ov.maxAudioReferences ?? manifest.maxAudioReferences,
          });
          if (compiled) nextDefs.push(compiled);
        }
      }
    }
    const nextIds = new Set(nextDefs.map(def => def.id));
    this.pruneOrphanedUserScripts(manifest.id, nextIds);
    if (nextIds.size > 0) {
      this.manifestUserScriptIds.set(manifest.id, nextIds);
    }
    for (const def of nextDefs) {
      this.emitUserScriptProvider(def);
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  getVersion(): number {
    this.ensureLoaded();
    return this.version;
  }

  list(): OpenModelManifest[] {
    this.ensureLoaded();
    return [...this.entries.values()].map(e => e.current).sort((a, b) => a.id.localeCompare(b.id));
  }

  getEntry(id: string): StoredOpenModelEntry | undefined {
    this.ensureLoaded();
    return this.entries.get(id);
  }

  get(id: string): OpenModelManifest | undefined {
    this.ensureLoaded();
    const direct = this.entries.get(id)?.current;
    if (direct) return direct;
    const norm = normalize(id);
    for (const entry of this.entries.values()) {
      const m = entry.current;
      if (normalize(m.id) === norm) return m;
      if ((m.officialModelIds || []).some(a => normalize(a) === norm)) return m;
      if ((m.aliases || []).some(a => normalize(a) === norm)) return m;
    }
    return undefined;
  }

  upsert(manifest: OpenModelManifest): { ok: true; manifest: OpenModelManifest; version: number } | { ok: false; errors: Array<{ code: string; message: string }> } {
    this.ensureLoaded();
    const check = validateOpenModelManifest(manifest);
    if (!check.valid) return { ok: false, errors: check.errors };

    const existing = this.entries.get(manifest.id);
    const nextVer = (existing?.current.version || 0) + 1;
    const stamped: OpenModelManifest = {
      ...manifest,
      version: nextVer,
      updatedAt: new Date().toISOString(),
    };
    const nextRevisions = existing
      ? [...existing.revisions.slice(-9), existing.current]
      : [];
    this.entries.set(manifest.id, { current: stamped, revisions: nextRevisions });
    this.syncRuntimeAdapters(stamped);
    this.persist();
    this.notify();
    return { ok: true, manifest: stamped, version: nextVer };
  }

  rollback(id: string, targetVersion?: number): OpenModelManifest | null {
    this.ensureLoaded();
    const existing = this.entries.get(id);
    if (!existing || existing.revisions.length === 0) return null;
    const targetIdx = targetVersion !== undefined
      ? existing.revisions.findIndex(r => r.version === targetVersion)
      : existing.revisions.length - 1;
    if (targetIdx < 0) return null;
    const restored = existing.revisions[targetIdx];
    const nextRevisions = existing.revisions.slice(0, targetIdx);
    this.entries.set(id, { current: restored, revisions: nextRevisions });
    this.syncRuntimeAdapters(restored);
    this.persist();
    this.notify();
    return restored;
  }

  remove(id: string): boolean {
    this.ensureLoaded();
    const removed = this.entries.delete(id);
    if (removed) {
      this.pruneOrphanedUserScripts(id, new Set());
      this.persist();
      this.notify();
    }
    return removed;
  }

  clear(): void {
    const ownedIds = [...this.compiledUserScripts.keys()];
    this.entries.clear();
    this.compiledUserScripts.clear();
    this.manifestUserScriptIds.clear();
    for (const scriptId of ownedIds) {
      try { this.userScriptSyncSink?.unregister?.(scriptId); } catch { /* ignore */ }
    }
    this.loaded = true;
    this.persist();
    this.notify();
  }

  /**
   * Resolves channel-specific capability override bound to `(provider, keyId, routeId)` BEFORE falling
   * back to model-level manifest — ensuring Relay A (t2i only) and Relay B (t2i+i2i+multi-ref) stay distinct!
   */
  resolveChannelOverride(
    modelId: string,
    context?: { provider?: AIProvider; keyId?: string; routeId?: string },
  ): OpenModelChannelOverride | undefined {
    const manifest = this.get(modelId);
    if (!manifest?.channelOverrides?.length) return undefined;
    const prov = normalize(context?.provider);
    const keyId = normalize(context?.keyId);
    const route = normalize(context?.routeId);

    // Most specific match wins: (keyId + routeId) > (provider + routeId) > (keyId) > (provider)
    let best: { ov: OpenModelChannelOverride; score: number } | null = null;
    for (const ov of manifest.channelOverrides) {
      if (ov.keyId && normalize(ov.keyId) !== keyId) continue;
      if (ov.provider && normalize(ov.provider) !== prov) continue;
      if (ov.routeId && normalize(ov.routeId) !== route) continue;
      const score = (ov.keyId ? 4 : 0) + (ov.routeId ? 2 : 0) + (ov.provider ? 1 : 0);
      if (score > 0 && (!best || score > best.score)) {
        best = { ov, score };
      }
    }
    return best?.ov;
  }

  /** Resolves the live `iris.adapter/1` spec for a given model + channel + mode (if any). */
  resolveAdapterSpec(
    modelId: string | undefined,
    context?: { provider?: AIProvider; keyId?: string; routeId?: string; mode?: ProductModelMode },
  ): ScriptableModelAdapterSpec | undefined {
    if (!modelId) return undefined;
    const manifest = this.get(modelId);
    if (!manifest) return undefined;
    const channel = this.resolveChannelOverride(manifest.id, context);
    if (context?.mode && channel?.operations) {
      const op = channel.operations.find(o => o.mode === context.mode && o.adapterSpec);
      if (op?.adapterSpec) return op.adapterSpec;
    }
    if (channel?.adapterSpec) return channel.adapterSpec;
    if (context?.mode && manifest.operations) {
      const op = manifest.operations.find(o => o.mode === context.mode && o.adapterSpec);
      if (op?.adapterSpec) return op.adapterSpec;
    }
    return manifest.adapterSpec;
  }

  /** Resolves the Schema-driven dynamic parameters for a given model + active mode + channel. */
  getDynamicParameters(
    modelId: string | undefined,
    mode?: ProductModelMode,
    context?: { provider?: AIProvider; keyId?: string; routeId?: string },
  ): readonly OpenModelDynamicParam[] {
    if (!modelId) return [];
    const manifest = this.get(modelId);
    if (!manifest) return [];
    const channel = this.resolveChannelOverride(manifest.id, context);
    const ops = channel?.operations?.length ? channel.operations : manifest.operations;
    if (!ops?.length) return [];
    const matched = mode ? ops.find(o => o.mode === mode) : ops[0];
    return matched?.parameters || [];
  }

  exportBundle(ids?: readonly string[]): OpenModelBundleExport {
    this.ensureLoaded();
    const all = this.list();
    const selected = ids?.length ? all.filter(m => ids.includes(m.id)) : all;
    return {
      schemaVersion: OPEN_MODEL_BUNDLE_SCHEMA,
      exportedAt: new Date().toISOString(),
      secretFreeGuaranteed: true,
      models: selected,
    };
  }

  importBundle(jsonText: string): {
    imported: OpenModelManifest[];
    rejected: Array<{ id?: string; errors: Array<{ code: string; message: string }> }>;
  } {
    let parsed: unknown;
    try {
      parsed = JSON.parse(String(jsonText || '').trim());
    } catch {
      return { imported: [], rejected: [{ errors: [{ code: 'INVALID_JSON', message: '导入内容不是合法 JSON。' }] }] };
    }
    const items: unknown[] =
      parsed && typeof parsed === 'object' && Array.isArray((parsed as { models?: unknown[] }).models)
        ? (parsed as { models: unknown[] }).models
        : Array.isArray(parsed)
          ? parsed
          : [parsed];

    const imported: OpenModelManifest[] = [];
    const rejected: Array<{ id?: string; errors: Array<{ code: string; message: string }> }> = [];
    for (const item of items) {
      const res = this.upsert(item as OpenModelManifest);
      if (res.ok === true) imported.push(res.manifest);
      else rejected.push({ id: (item as { id?: string })?.id, errors: res.errors });
    }
    return { imported, rejected };
  }

  /** Helper to match a `UserApiKey` + `routeId` directly to an open model execution adapter. */
  resolveAdapterForKey(key: UserApiKey | undefined, productModelId?: string, routeId?: string, mode?: ProductModelMode): ScriptableModelAdapterSpec | undefined {
    const byProduct = this.resolveAdapterSpec(productModelId, {
      provider: key?.provider,
      keyId: key?.id,
      routeId,
      mode,
    });
    if (byProduct) return byProduct;
    if (routeId) {
      return this.resolveAdapterSpec(routeId, {
        provider: key?.provider,
        keyId: key?.id,
        routeId,
        mode,
      });
    }
    return undefined;
  }
}

export const openModelRegistry = new OpenModelRegistryStore();
