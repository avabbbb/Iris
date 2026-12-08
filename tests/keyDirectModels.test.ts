import { afterEach, describe, expect, it } from 'vitest';
import type { UserApiKey } from '../types';
import {
  decodeKeyDirectModelId,
  encodeKeyDirectModelId,
  getProductModel,
  getProductModels,
  resolveProductModelRoute,
  setKeyDirectModelSource,
} from '../services/productModelCatalog';

const relay = (patch: Partial<UserApiKey> = {}): UserApiKey => ({
  id: 'relay-1',
  provider: 'openai_compatible',
  capabilities: ['text', 'image', 'video'],
  key: 'sk-test',
  baseUrl: 'https://relay.example/v1',
  name: '我的中转',
  status: 'ok',
  createdAt: 0,
  updatedAt: 0,
  customModels: ['flux-kontext-max', 'my-video-pro', 'deepseek-chat'],
  models: [{ id: 'my-video-pro', name: 'My Video Pro', capability: 'video' }],
  ...patch,
});

afterEach(() => setKeyDirectModelSource([]));

describe('我的模型：Key 里的模型直接可选', () => {
  it('id 编解码可逆，模型名里的斜杠保留', () => {
    const id = encodeKeyDirectModelId('k1', 'black-forest-labs/flux-1.1-pro');
    expect(decodeKeyDirectModelId(id)).toEqual({ keyId: 'k1', modelId: 'black-forest-labs/flux-1.1-pro' });
    expect(decodeKeyDirectModelId('flovart:seedream-5')).toBeNull();
  });

  it('图片 / 视频模型各进对应目录，文本模型不进', () => {
    setKeyDirectModelSource([relay()]);
    const image = getProductModels('image').map(model => model.id);
    const video = getProductModels('video').map(model => model.id);
    expect(image).toContain('key:relay-1/flux-kontext-max');
    expect(video).toContain('key:relay-1/my-video-pro');
    expect([...image, ...video].some(id => id.includes('deepseek-chat'))).toBe(false);
    const card = getProductModel('key:relay-1/my-video-pro');
    expect(card).toMatchObject({ name: 'My Video Pro', badge: '我的模型', company: '我的中转', provider: 'openai_compatible' });
  });

  it('不需要映射表就能解析线路：就是这把 Key 的这个模型', () => {
    const key = relay();
    setKeyDirectModelSource([key]);
    const route = resolveProductModelRoute('key:relay-1/flux-kontext-max', 'text-to-image', [key]);
    expect(route?.routeId).toBe('flux-kontext-max');
    expect(route?.key.id).toBe('relay-1');
  });

  it('Key 出错或被删除后卡片和线路一起消失', () => {
    setKeyDirectModelSource([relay({ status: 'error' })]);
    expect(getProductModel('key:relay-1/flux-kontext-max')).toBeUndefined();
    expect(resolveProductModelRoute('key:relay-1/flux-kontext-max', 'text-to-image', [relay({ status: 'error' })])).toBeNull();
  });

  it('能对上平台预设模型的不重复出卡', () => {
    const preset = getProductModels('image').find(model => model.officialModelIds.length > 0);
    expect(preset).toBeTruthy();
    setKeyDirectModelSource([relay({ customModels: [preset!.officialModelIds[0]], models: [] })]);
    expect(getProductModels('image').some(model => model.id.startsWith('key:'))).toBe(false);
  });
});
