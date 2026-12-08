import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { UserApiKey } from '../types';
import { getProductModel, getProductModels, setKeyDirectModelSource } from '../services/productModelCatalog';
import {
  __resetKeyDirectOverridesForTest,
  inferRejectedCapability,
  learnFromKeyDirectRejection,
  matchKeyDirectFamily,
  setKeyDirectManualPatch,
} from '../services/keyDirectCapabilities';
import {
  __resetKeyDocsSyncForTest,
  extractModelSection,
  getLastKeyDocsSync,
  keysDueForDocsSync,
  parseCapabilitiesFromText,
  syncKeyModelDocs,
} from '../services/keyModelDocsSync';
import { OPEN_MODEL_MANIFEST_SCHEMA, openModelRegistry } from '../services/openModelRegistry';

const relay = (patch: Partial<UserApiKey> = {}): UserApiKey => ({
  id: 'relay-1',
  provider: 'openai_compatible',
  capabilities: ['image', 'video'],
  key: 'sk-test',
  name: '我的中转',
  status: 'ok',
  createdAt: 0,
  updatedAt: 0,
  customModels: ['doubao-seedance-2-0-pro-251201', 'mystery-video-x', 'acme-image-1'],
  models: [
    { id: 'mystery-video-x', name: 'Mystery X', capability: 'video' },
    { id: 'acme-image-1', name: 'Acme Image', capability: 'image' },
  ],
  ...patch,
});

const removeManifests = () => {
  openModelRegistry.clear();
};

beforeEach(() => {
  __resetKeyDirectOverridesForTest();
  __resetKeyDocsSyncForTest();
  removeManifests();
});
afterEach(() => {
  setKeyDirectModelSource([]);
  removeManifests();
});

describe('我的模型能力：家族继承', () => {
  it('认出家族就继承同家族预设，标「推断」', () => {
    expect(matchKeyDirectFamily('doubao-seedance-2-0-pro-251201', 'video')).toBe('flovart:seedance-2');
    expect(matchKeyDirectFamily('seedance-2.5-pro', 'video')).toBe('flovart:seedance-2.5');
    expect(matchKeyDirectFamily('kling-v3-omni-pro', 'video')).toBe('flovart:kling-video-3-omni');
    expect(matchKeyDirectFamily('mystery-video-x', 'video')).toBeUndefined();
    // 图片家族不会套到视频上
    expect(matchKeyDirectFamily('seedream-5.5-turbo', 'video')).toBeUndefined();

    setKeyDirectModelSource([relay()]);
    const seedance = getProductModel('key:relay-1/doubao-seedance-2-0-pro-251201');
    expect(seedance?.capabilitySource).toBe('family');
    expect(seedance?.capabilities.modes).toEqual(expect.arrayContaining(['reference-to-video', 'first-last-frame']));
    expect(seedance?.capabilities.maxVideoReferences).toBe(3);
  });

  it('认不出就走通用模板，全能参考 / 首尾帧 / 视频编辑默认关', () => {
    setKeyDirectModelSource([relay()]);
    const card = getProductModel('key:relay-1/mystery-video-x');
    expect(card?.capabilitySource).toBe('generic');
    expect(card?.capabilities.modes).toEqual(['text-to-video', 'image-to-video']);
  });
});

describe('我的模型能力：清单优先', () => {
  it('清单的 officialModelIds 命中 Key 里的模型时，卡片按清单出能力，且不再单独出一张无线路的清单卡', () => {
    const saved = openModelRegistry.upsert({
      schemaVersion: OPEN_MODEL_MANIFEST_SCHEMA,
      id: 'agent:mystery-x',
      name: 'Mystery X',
      capability: 'video',
      officialModelIds: ['mystery-video-x'],
      modes: ['text-to-video', 'image-to-video', 'video-edit'],
      durations: [5, 10],
      maxVideoReferences: 1,
      origin: 'agent',
    });
    expect(saved.ok).toBe(true);
    setKeyDirectModelSource([relay()]);
    const card = getProductModel('key:relay-1/mystery-video-x');
    expect(card?.capabilitySource).toBe('manifest-agent');
    expect(card?.capabilities.modes).toContain('video-edit');
    expect(card?.capabilities.durations).toEqual([5, 10]);
    expect(getProductModels('video').some(model => model.id === 'agent:mystery-x')).toBe(false);
  });
});

describe('我的模型能力：手动开关与报错自校正', () => {
  it('手动打开的能力生效，并标「已调整」', () => {
    setKeyDirectModelSource([relay()]);
    setKeyDirectManualPatch('key:relay-1/mystery-video-x', { modes: ['text-to-video', 'image-to-video', 'first-last-frame'], maxImageReferences: 2 });
    const card = getProductModel('key:relay-1/mystery-video-x');
    expect(card?.capabilities.modes).toContain('first-last-frame');
    expect(card?.capabilities.maxImageReferences).toBe(2);
    expect(card?.capabilityAdjusted).toBe(true);
  });

  it('只认明确的不支持报错，余额 / 审核 / 网络不学', () => {
    expect(inferRejectedCapability({ mode: 'image-to-video' }, 'insufficient balance')).toBeNull();
    expect(inferRejectedCapability({ mode: 'image-to-video' }, 'content moderation: not supported')).toBeNull();
    expect(inferRejectedCapability({ durationSec: 8 }, 'invalid duration: must be one of [5, 10]')?.learned).toEqual({ removedDurations: [8] });
    expect(inferRejectedCapability({ aspectRatio: '9:16' }, '不支持的宽高比 9:16')?.learned).toEqual({ removedAspectRatios: ['9:16'] });
    expect(inferRejectedCapability({ mode: 'image-to-video' }, 'this model does not support image input')?.learned).toEqual({ disabledModes: ['image-to-video'] });
    expect(inferRejectedCapability({ mode: 'text-to-video' }, 'invalid input')).toBeNull();
  });

  it('学到的收缩作用到卡片上；手动重新打开会清掉对应收缩', () => {
    setKeyDirectModelSource([relay()]);
    const id = 'key:relay-1/mystery-video-x';
    const note = learnFromKeyDirectRejection(id, { mode: 'image-to-video' }, 'image input is not supported for this model');
    expect(note).toContain('关闭');
    expect(getProductModel(id)?.capabilities.modes).toEqual(['text-to-video']);
    learnFromKeyDirectRejection(id, { durationSec: 8 }, 'duration 8 is invalid');
    expect(getProductModel(id)?.capabilities.durations).toEqual([4, 6]);
    setKeyDirectManualPatch(id, { modes: ['text-to-video', 'image-to-video'] });
    expect(getProductModel(id)?.capabilities.modes).toEqual(['text-to-video', 'image-to-video']);
    expect(getProductModel(id)?.capabilities.durations).toEqual([4, 6]);
  });
});

describe('我的模型能力：文档同步', () => {
  const doc = [
    '# 模型列表',
    '## mystery-video-x',
    '支持文生视频、图生视频、首尾帧（first_frame / last_frame）。',
    '时长 duration：5s 或 10s。分辨率 720p、1080p。比例 16:9、9:16、1:1。',
    '最多 4 张参考图。',
    '## acme-image-1',
    '文生图，支持图片编辑（image edit），比例 1:1、3:4。',
  ].join('\n');

  it('按模型小节解析，只开文档写到的能力', () => {
    const section = extractModelSection(doc, 'mystery-video-x');
    expect(section).toContain('首尾帧');
    expect(section).not.toContain('acme-image-1');
    const caps = parseCapabilitiesFromText(section!, 'video');
    expect(caps.modes).toEqual(expect.arrayContaining(['text-to-video', 'image-to-video', 'first-last-frame']));
    expect(caps.modes).not.toContain('reference-to-video');
    expect(caps.durations).toEqual([5, 10]);
    expect(caps.resolutions).toEqual(['720p', '1080p']);
    expect(caps.aspectRatios).toEqual(expect.arrayContaining(['16:9', '9:16', '1:1']));
    expect(caps.maxImageReferences).toBe(4);
  });

  it('同步写成 docs 清单，卡片标「文档」；再同步无变化；文档里没有的模型保持原推断', async () => {
    const key = relay({ modelDocsUrl: 'https://relay.example/docs' });
    setKeyDirectModelSource([key]);
    const models = [
      { modelId: 'mystery-video-x', capability: 'video' as const },
      { modelId: 'acme-image-1', capability: 'image' as const },
      { modelId: 'doubao-seedance-2-0-pro-251201', capability: 'video' as const },
    ];
    const fetchText = async () => doc;
    const first = await syncKeyModelDocs(key, models, { fetchText });
    expect(first.ok).toBe(true);
    expect(first.models.map(item => item.status)).toEqual(['updated', 'updated', 'not-found']);
    expect(getProductModel('key:relay-1/mystery-video-x')?.capabilitySource).toBe('manifest-docs');
    expect(getProductModel('key:relay-1/mystery-video-x')?.capabilities.modes).toContain('first-last-frame');
    expect(getProductModel('key:relay-1/acme-image-1')?.capabilities.modes).toEqual(['text-to-image', 'image-to-image']);
    expect(getProductModel('key:relay-1/doubao-seedance-2-0-pro-251201')?.capabilitySource).toBe('family');

    const second = await syncKeyModelDocs(key, models, { fetchText });
    expect(second.models.map(item => item.status)).toEqual(['unchanged', 'unchanged', 'not-found']);
    expect(getLastKeyDocsSync('relay-1')?.ok).toBe(true);
  });

  it('拉取失败记录原因，不动已有能力；到期判断按 24 小时与地址变化', async () => {
    const key = relay({ modelDocsUrl: 'https://relay.example/docs' });
    expect(keysDueForDocsSync([key, relay({ id: 'no-docs' })]).map(item => item.id)).toEqual(['relay-1']);
    const failed = await syncKeyModelDocs(key, [{ modelId: 'mystery-video-x', capability: 'video' }], {
      fetchText: async () => { throw new Error('HTTP 404'); },
      now: new Date('2026-12-08T10:00:00Z'),
    });
    expect(failed.ok).toBe(false);
    expect(failed.error).toContain('HTTP 404');
    expect(keysDueForDocsSync([key], Date.parse('2026-12-08T12:00:00Z'))).toEqual([]);
    expect(keysDueForDocsSync([key], Date.parse('2026-12-09T10:00:01Z')).length).toBe(1);
    expect(keysDueForDocsSync([{ ...key, modelDocsUrl: 'https://relay.example/v2' }], Date.parse('2026-12-08T12:00:00Z')).length).toBe(1);
  });
});
