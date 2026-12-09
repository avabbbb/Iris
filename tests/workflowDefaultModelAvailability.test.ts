import { beforeEach, describe, expect, it } from 'vitest';
import { resolveWorkflowDefaultModel } from '../services/workflowPromptPolicy';
import { getProductModels, resolveProductModelRoute } from '../services/productModelCatalog';
import { resetRouteAvailabilityForTest } from '../services/modelAvailability';
import type { UserApiKey } from '../types';

const rhKey = {
  id: 'rh-1', provider: 'runningHub', name: 'RH', key: 'k', capabilities: ['image', 'video'], status: 'ok',
  models: ['rhart-image-g-2/text-to-image', 'seedream-v5-flash/text-to-image'].map(id => ({ id, name: id })),
  routeMappings: [
    { target: { kind: 'product-mode', productModelId: 'flovart:gpt-image-2', mode: 'text-to-image' }, routeId: 'rhart-image-g-2/text-to-image', order: 0 },
    { target: { kind: 'product-mode', productModelId: 'flovart:seedream-5-flash', mode: 'text-to-image' }, routeId: 'seedream-v5-flash/text-to-image', order: 1 },
  ],
} as unknown as UserApiKey;

describe('默认模型跳过已知不可用线路（P0：新用户首次体验）', () => {
  beforeEach(() => resetRouteAvailabilityForTest());

  it('RunningHub Key：默认图片模型不再是 40310 的 GPT Image 2 低价线路', () => {
    const ids = getProductModels('image').map(model => model.id);
    const picked = resolveWorkflowDefaultModel({ mode: 'image', modelIds: ids, userApiKeys: [rhKey] });
    expect(picked).toBeTruthy();
    const route = resolveProductModelRoute(picked!, 'text-to-image', [rhKey]);
    expect(route?.routeId.startsWith('rhart-image-g-2/')).toBe(false);
    // 前提：GPT Image 2 在这把 Key 上确实可路由（否则本测试没有意义）。
    expect(resolveProductModelRoute('flovart:gpt-image-2', 'text-to-image', [rhKey])?.routeId).toBe('rhart-image-g-2/text-to-image');
  });

  it('全部线路都不可用时退回第一个已配置的（不让选择器变空）', () => {
    const picked = resolveWorkflowDefaultModel({ mode: 'image', modelIds: ['flovart:gpt-image-2'], userApiKeys: [rhKey] });
    expect(picked).toBe('flovart:gpt-image-2');
  });
});
