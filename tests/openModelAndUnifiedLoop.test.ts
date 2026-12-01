import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserApiKey } from '../types';
import {
  buildOpenModelCodingAgentPrompt,
  importOpenApiModelSchema,
  OPEN_MODEL_BUNDLE_SCHEMA,
  OPEN_MODEL_MANIFEST_SCHEMA,
  openModelRegistry,
  type OpenModelManifest,
} from '../services/openModelRegistry';
import {
  getEffectiveProductModelCapabilities,
  getEffectiveReferenceLimits,
  getProductModel,
  getProductModels,
  getRoutedImageModes,
  getRoutedVideoModes,
  isProductModelConfigured,
} from '../services/productModelCatalog';
import { listAgentModelChoices, setAgentModelKeysProvider } from '../services/agentModelCatalog';
import { globalProgressiveRegistry } from '../services/progressiveRegistry';
import { createPromptBarGenerationPolicy } from '../services/promptBarPolicy';
import { executeUnifiedIgnition } from '../services/aiGateway';
import { DualAssetPartitionStore, sharedAssetPartitionStore } from '../services/agentAssetLineage';
import { buildBrowserAgentRequestBody } from '../services/browserAgentKernel';
import { toolApprovalFor } from '../services/agentToolPolicy';
import { MODEL_ADAPTER_SCHEMA } from '../services/scriptableModelAdapter';
import { getUserScriptProvider, registerUserScriptProvider, unregisterUserScriptProvider } from '../services/userScriptProviderAdapter';

function fakeRuntimeKey(id: string, provider: UserApiKey['provider'], routeMappings: UserApiKey['routeMappings'] = [], name?: string): UserApiKey {
  const token = ['iris', 'test', 'runtime', id].join('_');
  return {
    id,
    name: name || id,
    provider,
    key: token,
    baseUrl: 'https://api.magi.example/v1',
    capabilities: ['image', 'video', 'text'],
    models: [
      { id: 'seedream-5.5', name: 'Seedream 5.5' },
      { id: 'magi-2-route', name: 'MAGI-2' },
    ],
    status: 'ok',
    isDefault: true,
    routeMappings,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

describe('4-Layer Open Model Capability & Adapter Architecture + Unified Loop', () => {
  beforeEach(() => {
    openModelRegistry.clear();
    setAgentModelKeysProvider(null);
  });

  afterEach(() => {
    openModelRegistry.clear();
    setAgentModelKeysProvider(null);
    vi.restoreAllMocks();
  });

  it('fixes Seedream 5.5 / 5-Flash / 4.5 capabilities and decouples per-channel capabilities on the exact same model ID', () => {
    const seedream55 = getProductModel('flovart:seedream-5.5');
    expect(seedream55).toBeDefined();
    expect(seedream55!.capabilities.modes).toEqual(
      expect.arrayContaining(['text-to-image', 'image-to-image', 'image-inpaint', 'image-layer-split']),
    );
    expect(seedream55!.capabilities.maxImageReferences).toBeGreaterThanOrEqual(10);

    const seedream5Flash = getProductModel('flovart:seedream-5-flash');
    expect(seedream5Flash!.capabilities.modes).toEqual(expect.arrayContaining(['text-to-image', 'image-to-image']));
    expect(seedream5Flash!.capabilities.maxImageReferences).toBeGreaterThanOrEqual(10);

    const seedream45 = getProductModel('flovart:seedream-4.5');
    expect(seedream45!.capabilities.modes).toEqual(expect.arrayContaining(['text-to-image', 'image-to-image']));

    // Channel decoupling: SAME model ID (flovart:seedream-5.5), DIFFERENT capabilities across Relay A vs Relay B vs Official
    const upsertRes = openModelRegistry.upsert({
      schemaVersion: OPEN_MODEL_MANIFEST_SCHEMA,
      id: 'flovart:seedream-5.5',
      name: 'Seedream 5.5',
      capability: 'image',
      modes: ['text-to-image', 'image-to-image', 'image-inpaint', 'image-layer-split'],
      maxImageReferences: 10,
      channelOverrides: [
        {
          provider: 'custom',
          keyId: 'key_relay_a',
          label: '中转站 A（仅文生图）',
          modes: ['text-to-image'],
          maxImageReferences: 0,
        },
        {
          provider: 'custom',
          keyId: 'key_relay_b',
          label: '中转站 B（全能力 + 多图参考 + 图层拆分）',
          modes: ['text-to-image', 'image-to-image', 'image-inpaint', 'image-layer-split'],
          maxImageReferences: 10,
        },
      ],
    });
    expect(upsertRes.ok).toBe(true);

    // Relay A: strictly t2i only, 0 image refs
    expect(getRoutedImageModes('flovart:seedream-5.5', 'custom', 'seedream-5.5', 'key_relay_a')).toEqual(['text-to-image']);
    expect(getEffectiveReferenceLimits('flovart:seedream-5.5', 'image-to-image', { provider: 'custom', keyId: 'key_relay_a' }).image).toBe(0);

    // Relay B: full 4 modes + 10 refs
    expect(getRoutedImageModes('flovart:seedream-5.5', 'custom', 'seedream-5.5', 'key_relay_b')).toEqual([
      'text-to-image',
      'image-to-image',
      'image-inpaint',
      'image-layer-split',
    ]);
    expect(getEffectiveReferenceLimits('flovart:seedream-5.5', 'image-to-image', { provider: 'custom', keyId: 'key_relay_b' }).image).toBe(10);

    // Official volcengine channel without explicit override falls back cleanly to model-level schema
    expect(getRoutedImageModes('flovart:seedream-5.5', 'volcengine', 'doubao-seedream-5-5', 'key_official')).toEqual(
      expect.arrayContaining(['text-to-image', 'image-to-image', 'image-inpaint', 'image-layer-split']),
    );
  });

  it('imports an unseen brand-new video model (MAGI-2) from OpenAPI 3.x Schema with zero hardcoded model changes and surfaces it across Catalog, Agent, ToolSearch, and PromptBar', () => {
    const magiOpenApi = {
      openapi: '3.0.2',
      components: {
        schemas: {
          Input: {
            type: 'object',
            description: 'MAGI-2 next-gen multimodal video model supporting t2v, i2v, first-last-frame, video-edit, camera-control, and source_audio.',
            properties: {
              prompt: { type: 'string', description: 'Text prompt' },
              first_frame_image: { type: 'string', format: 'uri', description: 'First frame keyframe' },
              last_frame_image: { type: 'string', format: 'uri', description: 'Last frame keyframe' },
              reference_video: { type: 'string', format: 'uri', description: 'Source video for editing' },
              source_audio: { type: 'string', format: 'uri', description: 'Audio track for lip-sync/scoring' },
              aspect_ratio: { type: 'string', enum: ['16:9', '9:16', '1:1'] },
              duration: { type: 'integer', enum: [5, 10, 15] },
              resolution: { type: 'string', enum: ['720p', '1080p'] },
              enable_camera_control: { type: 'boolean', title: '启用运镜控制', default: false },
              camera_preset: {
                type: 'string',
                title: '运镜预设',
                enum: ['dolly-in', 'orbit-left', 'crane-up'],
                default: 'dolly-in',
              },
              motion_strength: { type: 'number', title: '运动强度', minimum: 0, maximum: 1, default: 0.6 },
            },
          },
        },
      },
    };

    const manifest = importOpenApiModelSchema(magiOpenApi, {
      id: 'custom:magi-2',
      name: 'MAGI-2',
      company: 'Sand.ai',
      capability: 'video',
      modelId: 'magi-2-route',
      endpointUrl: 'https://api.magi.example/v1/videos',
    });

    expect(manifest.modes).toEqual(
      expect.arrayContaining(['text-to-video', 'image-to-video', 'first-last-frame', 'reference-to-video', 'video-edit']),
    );
    expect(manifest.maxAudioReferences).toBeGreaterThanOrEqual(1);
    expect(manifest.operations?.length).toBeGreaterThan(0);

    const saved = openModelRegistry.upsert(manifest);
    expect(saved.ok).toBe(true);

    // 1. Immediately present in Product Catalog AND custom provider does NOT strip modes to [t2v, i2v]!
    expect(getProductModels('video').some(m => m.id === 'custom:magi-2')).toBe(true);
    const customModes = getRoutedVideoModes('custom:magi-2', 'custom', 'magi-2-route');
    expect(customModes).toEqual(
      expect.arrayContaining(['text-to-video', 'image-to-video', 'first-last-frame', 'reference-to-video', 'video-edit']),
    );

    // 2. Immediately present in Agent Model Catalog with configured status
    const magiKey = fakeRuntimeKey('key_magi', 'custom', [
      { target: { kind: 'product-mode', productModelId: 'custom:magi-2', mode: 'first-last-frame' }, routeId: 'magi-2-route', order: 0 },
      { target: { kind: 'product-mode', productModelId: 'custom:magi-2', mode: 'video-edit' }, routeId: 'magi-2-route', order: 1 },
    ]);
    setAgentModelKeysProvider(() => [magiKey]);
    expect(isProductModelConfigured('custom:magi-2', [magiKey])).toBe(true);
    const agentChoices = listAgentModelChoices('video');
    expect(agentChoices.some(c => c.id === 'custom:magi-2' && c.configured === true)).toBe(true);

    // 3. Immediately discoverable by Progressive ToolSearch (`iris_tool_search`) without bloating L0 prompt
    const searchHits = globalProgressiveRegistry.searchTools('MAGI-2 video-edit');
    expect(searchHits.tools.some(hit => hit.item.id === 'model:custom:magi-2')).toBe(true);

    // 4. Immediately feeds Schema-driven PromptBar policy with dynamicParameters!
    const policy = createPromptBarGenerationPolicy({
      generationMode: 'video',
      selectedVideoModel: 'custom:magi-2',
      textModelOptions: [],
      imageModelOptions: [],
      videoModelOptions: ['custom:magi-2'],
      userApiKeys: [magiKey],
      generationSubmode: 'first-last-frame',
      modelCapabilityFilter: 'all',
      activeModelFamily: '',
      activeRatio: '16:9',
      videoResolution: '1080p',
      videoDurationSec: 10,
      batchCount: 1,
    });
    expect(policy.activeProductModel?.id).toBe('custom:magi-2');
    expect(policy.routedVideoModes).toEqual(expect.arrayContaining(['first-last-frame', 'video-edit']));
    expect(policy.dynamicParameters.map(p => p.key)).toEqual(
      expect.arrayContaining(['enable_camera_control', 'camera_preset', 'motion_strength']),
    );
    const caps = getEffectiveProductModelCapabilities('custom:magi-2', 'first-last-frame', { provider: 'custom', keyId: 'key_magi', routeId: 'magi-2-route' });
    expect(caps?.durations).toEqual(expect.arrayContaining([5, 10, 15]));
  });

  it('executes a newly registered open model LIVE via aiGateway executeUnifiedIgnition (async submit + poll + runtime key injection, zero secrets in manifest)', async () => {
    const manifest: OpenModelManifest = {
      schemaVersion: OPEN_MODEL_MANIFEST_SCHEMA,
      id: 'custom:magi-2',
      name: 'MAGI-2 Live',
      capability: 'video',
      modes: ['text-to-video', 'image-to-video', 'first-last-frame', 'video-edit'],
      resolutions: ['720p', '1080p'],
      durations: [5, 10],
      adapterSpec: {
        schemaVersion: MODEL_ADAPTER_SCHEMA,
        id: 'adapter-magi-2-live',
        name: 'MAGI-2 Async Adapter',
        modelId: 'magi-2-route',
        capabilities: ['t2v', 'i2v', 'first-last-frame'],
        endpointUrl: 'https://api.magi.example/v1/videos',
        method: 'POST',
        headers: {
          Authorization: 'Bearer {{secret}}',
          'Content-Type': 'application/json',
        },
        secretRef: 'key_magi_live',
        bodyTemplate: {
          model: '{{modelId}}',
          prompt: '{{prompt}}',
          duration: '{{duration}}',
        },
        responseMapping: {
          taskIdPath: 'data.task_id',
          statusPath: 'data.status',
          outputUrlPath: 'data.video_url',
        },
        poll: {
          endpointTemplate: 'https://api.magi.example/v1/tasks/{{taskId}}',
          doneValues: ['succeeded'],
          failedValues: ['failed'],
        },
      },
    };
    const res = openModelRegistry.upsert(manifest);
    expect(res.ok).toBe(true);

    const key = fakeRuntimeKey('key_magi_live', 'custom', [
      { target: { kind: 'product-mode', productModelId: 'custom:magi-2', mode: 'text-to-video' }, routeId: 'magi-2-route', order: 0 },
    ]);

    const seenAuthHeaders: string[] = [];
    const seenUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      seenUrls.push(url);
      const headers = (init?.headers || {}) as Record<string, string>;
      if (headers.Authorization) seenAuthHeaders.push(headers.Authorization);
      if (url.endsWith('/v1/videos')) {
        return new Response(JSON.stringify({ data: { task_id: 'job_magi_42' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/v1/tasks/job_magi_42')) {
        return new Response(
          JSON.stringify({ data: { status: 'succeeded', video_url: 'https://cdn.magi.example/out/magi2_clip.mp4' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === 'https://cdn.magi.example/out/magi2_clip.mp4') {
        return new Response(new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]), {
          status: 200,
          headers: { 'Content-Type': 'video/mp4' },
        });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const ignition = await executeUnifiedIgnition({
      elementId: 'node_magi_video_1',
      prompt: 'cyberpunk skyline slow dolly in',
      modelId: 'magi-2-route',
      productModelId: 'custom:magi-2',
      apiKeyPayload: key,
      generationSubmode: 'text-to-video',
      generationCapability: 'text-to-video',
      durationSec: 5,
      videoPollTimeoutMs: 40,
    });

    expect(ignition.ok).toBe(true);
    if (ignition.ok) {
      expect(ignition.capability).toBe('video');
      expect(ignition.mediaUrl).toBeTruthy();
    }
    expect(seenUrls).toEqual([
      'https://api.magi.example/v1/videos',
      'https://api.magi.example/v1/tasks/job_magi_42',
      'https://cdn.magi.example/out/magi2_clip.mp4',
    ]);
    // Secret was injected strictly at runtime from UserApiKey — never stored in manifest!
    expect(seenAuthHeaders[0]).toBe(`Bearer ${key.key}`);
    expect(JSON.stringify(openModelRegistry.exportBundle())).not.toContain(key.key);
  });

  it('enforces secret-free manifest guards, JSON export/import roundtrip, version rollback, reset-to-default, and agent tool policy tiers', () => {
    const fakeSecretToken = ['sk', 'live1234567890abcdef123456'].join('-');
    const leaked = openModelRegistry.upsert({
      schemaVersion: OPEN_MODEL_MANIFEST_SCHEMA,
      id: 'custom:bad-secret',
      name: 'Leaked Model',
      capability: 'image',
      modes: ['text-to-image'],
      description: `Do not embed ${fakeSecretToken}`,
    });
    expect(leaked.ok).toBe(false);
    if (leaked.ok === false) {
      expect(leaked.errors.some(e => e.code === 'SECRET_IN_MANIFEST')).toBe(true);
    }

    // Versioning: v1 -> v2 -> rollback to v1 -> remove (reset default)
    const v1 = openModelRegistry.upsert({
      schemaVersion: OPEN_MODEL_MANIFEST_SCHEMA,
      id: 'flovart:seedream-5.5',
      name: 'Seedream 5.5 Custom v1',
      capability: 'image',
      modes: ['text-to-image', 'image-to-image'],
      maxImageReferences: 6,
    });
    expect(v1.ok && v1.version === 1).toBe(true);

    const v2 = openModelRegistry.upsert({
      schemaVersion: OPEN_MODEL_MANIFEST_SCHEMA,
      id: 'flovart:seedream-5.5',
      name: 'Seedream 5.5 Custom v2',
      capability: 'image',
      modes: ['text-to-image', 'image-to-image', 'image-inpaint', 'image-layer-split'],
      maxImageReferences: 10,
    });
    expect(v2.ok && v2.version === 2).toBe(true);

    const bundle = openModelRegistry.exportBundle();
    expect(bundle.schemaVersion).toBe(OPEN_MODEL_BUNDLE_SCHEMA);
    expect(bundle.secretFreeGuaranteed).toBe(true);
    expect(bundle.models).toHaveLength(1);

    const rolled = openModelRegistry.rollback('flovart:seedream-5.5');
    expect(rolled?.version).toBe(1);
    expect(getProductModel('flovart:seedream-5.5')?.name).toBe('Seedream 5.5 Custom v1');

    // Reset to built-in default preserves built-in Seedream 5.5 intact
    expect(openModelRegistry.remove('flovart:seedream-5.5')).toBe(true);
    expect(getProductModel('flovart:seedream-5.5')?.name).toBe('Seedream 5.5');

    // Import exported bundle back cleanly
    const reimport = openModelRegistry.importBundle(JSON.stringify(bundle));
    expect(reimport.imported).toHaveLength(1);
    expect(reimport.rejected).toHaveLength(0);

    // Coding-Agent brief prompt contains strict no-key & schema instructions
    const brief = buildOpenModelCodingAgentPrompt('MAGI-2');
    expect(brief).toContain(OPEN_MODEL_MANIFEST_SCHEMA);
    expect(brief).toContain('{{secret}}');

    // Tool policy separates read vs write for iris_media_compatibility open-model actions
    expect(toolApprovalFor('iris_media_compatibility', { action: 'list_open_models' }).tier).toBe('read');
    expect(toolApprovalFor('iris_media_compatibility', { action: 'export_open_models' }).tier).toBe('read');
    expect(toolApprovalFor('iris_media_compatibility', { action: 'register_open_model' }).tier).toBe('write');
    expect(toolApprovalFor('iris_media_compatibility', { action: 'rollback_open_model' }).tier).toBe('write');
  });

  it('closes the Unified Agent Assets loop across Chat -> Agent Assets -> Canvas -> External Agent (/agent-inbox) -> reload -> Chat', async () => {
    const projectId = 'proj_unified_loop_e2e';
    const store = new DualAssetPartitionStore();

    // 1. Chat / local bridge produces a keyframe and registers into Agent Assets
    const fromChat = store.ingest({
      projectId,
      partition: 'agent',
      origin: 'canvas-agent',
      kind: 'image',
      filename: 'shot_001_keyframe.png',
      relativePath: '.iris/agent-inbox/shot_001_keyframe.png',
      lineage: { prompt: 'keyframe extraction from raw clip', agentId: 'chat-agent' },
    });
    expect(fromChat.deduplicated).toBe(false);

    // 2. Canvas generation writes generated MAGI-2 video back to Agent Assets
    const fromCanvas = store.ingest({
      projectId,
      partition: 'agent',
      origin: 'canvas-agent',
      kind: 'video',
      filename: 'magi2_shot_001.mp4',
      lineage: { model: 'custom:magi-2', parentNodeIds: ['node_shot_1'] },
    });
    expect(fromCanvas.deduplicated).toBe(false);

    // 3. External Agent (Codex / Claude Code) drops a file into `.iris/agent-inbox/`
    const fromExternal = store.ingestFromInbox(projectId, [
      {
        filename: 'storyboard_checked.json',
        kind: 'document',
        origin: 'external-cli',
        relativePath: '.iris/agent-inbox/storyboard_checked.json',
        sidecar: { agentId: 'codex-cli', parentNodeIds: ['node_shot_1'] },
      },
    ]);
    expect(fromExternal.ingested).toHaveLength(1);

    // 4. Persist + simulate full page reload into a fresh store instance
    await store.persistToStorage();
    const afterReload = new DualAssetPartitionStore();
    await afterReload.hydrateFromStorage();

    const reloadedAssets = afterReload.list({ projectId, partition: 'agent' });
    expect(reloadedAssets.map(a => a.filename)).toEqual(
      expect.arrayContaining(['shot_001_keyframe.png', 'magi2_shot_001.mp4', 'storyboard_checked.json']),
    );
    expect(sharedAssetPartitionStore).toBeDefined();
  });

  it('forwards promptCacheKey into buildBrowserAgentRequestBody for OpenAI-compatible & Anthropic routes', () => {
    const openaiBody = buildBrowserAgentRequestBody(
      {
        key: fakeRuntimeKey('key_oai', 'openai'),
        routeId: 'gpt-5.4',
        model: 'gpt-5.4',
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        protocol: 'openai',
      } as never,
      {
        systemPrompt: 'Static system instructions',
        messages: [{ role: 'user', content: 'hello', timestamp: Date.now() }],
        tools: [],
      } as never,
      'off',
      { promptCacheKey: 'iris-pc-test-prefix-v1' },
    ) as Record<string, unknown>;
    expect(openaiBody.prompt_cache_key).toBe('iris-pc-test-prefix-v1');

    const anthropicBody = buildBrowserAgentRequestBody(
      {
        key: fakeRuntimeKey('key_ant', 'anthropic'),
        routeId: 'claude-sonnet-4-6',
        model: 'claude-sonnet-4-6',
        provider: 'anthropic',
        baseUrl: 'https://api.anthropic.com/v1',
        protocol: 'anthropic',
      } as never,
      {
        systemPrompt: 'Static system instructions',
        messages: [{ role: 'user', content: 'hello', timestamp: Date.now() }],
        tools: [],
      } as never,
      'off',
      { promptCacheKey: 'iris-pc-test-prefix-v1' },
    ) as Record<string, unknown>;
    const anthropicMsgs = anthropicBody.messages as Array<{ role: string; content: unknown }>;
    expect(anthropicMsgs[0]?.role).toBe('system');
    const sysBlocks = anthropicMsgs[0]?.content as Array<Record<string, unknown>>;
    expect(Array.isArray(sysBlocks)).toBe(true);
    expect(sysBlocks[0]?.cache_control).toEqual({ type: 'ephemeral' });
  });

  it('prunes compiled user-script providers on manifest upsert replacement, remove, and clear without resurrection', () => {
    const scriptA = {
      id: 'script.lifecycle.v1',
      name: 'Lifecycle V1',
      endpoint: 'https://api.lifecycle.example/v1/images',
      capabilities: ['text-to-image'] as const,
      supportedReferenceKinds: ['image'] as const,
      supportedReferenceRoles: [] as const,
      maxReferences: { image: 1, video: 0, audio: 0 },
      request: {
        method: 'POST' as const,
        body: { prompt: { $path: 'input.prompt' } },
      },
      response: { kind: 'image' as const, mediaUrlPath: 'url' },
    };
    const scriptB = { ...scriptA, id: 'script.lifecycle.v2', name: 'Lifecycle V2' };

    const manifestBase: OpenModelManifest = {
      schemaVersion: OPEN_MODEL_MANIFEST_SCHEMA,
      id: 'custom:lifecycle-model',
      name: 'Lifecycle Model',
      capability: 'image',
      modes: ['text-to-image'],
      userScriptDefinition: scriptA,
    };

    expect(openModelRegistry.upsert(manifestBase).ok).toBe(true);
    expect(getUserScriptProvider('script.lifecycle.v1')).toBeDefined();

    // Replacing scriptA with scriptB prunes scriptA
    expect(openModelRegistry.upsert({ ...manifestBase, userScriptDefinition: scriptB }).ok).toBe(true);
    expect(getUserScriptProvider('script.lifecycle.v1')).toBeUndefined();
    expect(getUserScriptProvider('script.lifecycle.v2')).toBeDefined();

    // Removing manifest prunes scriptB and re-attaching sync does NOT resurrect it
    expect(openModelRegistry.remove('custom:lifecycle-model')).toBe(true);
    expect(getUserScriptProvider('script.lifecycle.v2')).toBeUndefined();

    const replayed: string[] = [];
    openModelRegistry.attachUserScriptProviderSync({
      register: def => {
        replayed.push(def.id);
        registerUserScriptProvider(def);
      },
      unregister: id => {
        unregisterUserScriptProvider(id);
      },
    });
    expect(replayed).toEqual([]);

    // Re-add then clear() also leaves 0 buffered scripts
    expect(openModelRegistry.upsert(manifestBase).ok).toBe(true);
    expect(getUserScriptProvider('script.lifecycle.v1')).toBeDefined();
    openModelRegistry.clear();
    expect(getUserScriptProvider('script.lifecycle.v1')).toBeUndefined();

    const replayedAfterClear: string[] = [];
    openModelRegistry.attachUserScriptProviderSync({
      register: def => {
        replayedAfterClear.push(def.id);
        registerUserScriptProvider(def);
      },
      unregister: id => {
        unregisterUserScriptProvider(id);
      },
    });
    expect(replayedAfterClear).toEqual([]);
  });
});
