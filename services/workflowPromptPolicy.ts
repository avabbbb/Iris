import type { GenerationMode, UserApiKey } from '../types';
import { resolveProductModelRoute } from './productModelCatalog';
import { isRouteUnavailable } from './modelAvailability';

/** Workflow PromptBar 只消费这个策略结果，不自行理解 Provider route。 */
export function resolveWorkflowDefaultModel(input: {
  mode: GenerationMode;
  localOperation?: boolean;
  modelIds: readonly string[];
  userApiKeys: UserApiKey[];
}) {
  if (input.mode === 'text' || input.localOperation) return undefined;
  const productMode = input.mode === 'video' ? 'text-to-video' : 'text-to-image';
  // 默认推荐跳过已知不可用的渠道线路（停服 / 区域不可用）；全都不可用时退回第一个已配置的，保持原行为。
  const routed = input.modelIds
    .map(modelId => ({ modelId, route: resolveProductModelRoute(modelId, productMode, input.userApiKeys) }))
    .filter(item => item.route);
  const available = routed.find(item => !isRouteUnavailable({ provider: item.route!.key.provider, keyId: item.route!.key.id, routeId: item.route!.routeId }));
  return (available || routed[0])?.modelId;
}
