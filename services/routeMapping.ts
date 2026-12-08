import type { RouteMappingTarget, UserApiKey } from '../types';
import { isVerifiedRoute } from './runningHubRouteCatalog';
import { isImageProductMode } from './openModelRegistry';
import { decodeKeyDirectModelId } from './keyDirectModelId';

export type RouteMappingResolution =
  | { status: 'ready'; routeId: string; key: UserApiKey }
  | {
      status: 'confirmation-required';
      routeId: string;
      key: UserApiKey;
      unavailablePrimary: { routeId: string; key: UserApiKey };
    };

export type RouteFallbackResolution = Extract<RouteMappingResolution, { status: 'confirmation-required' }>;

const targetKey = (target: RouteMappingTarget) => target.kind === 'product-mode'
  ? `${target.kind}:${target.productModelId}:${target.mode}`
  : `${target.kind}:${target.capability}`;

const keyExposesRoute = (key: UserApiKey, routeId: string) => {
  const routes = [key.defaultModel, ...(key.models || []).map(model => model.id), ...(key.customModels || [])]
    .map(value => value?.trim().toLowerCase())
    .filter(Boolean);
  // RunningHub 自动拉取的模型列表会覆盖手填 id，Route Catalog 已核验线路视为该服务可用。
  return routes.length === 0
    || routes.includes(routeId.trim().toLowerCase())
    || (key.provider === 'runningHub' && isVerifiedRoute(routeId.trim()));
};

const keySupportsTarget = (key: UserApiKey, target: RouteMappingTarget) => {
  if (target.kind === 'runtime-capability') return key.capabilities.includes('text');
  const capability = isImageProductMode(target.mode) ? 'image' : 'video';
  return key.capabilities.includes(capability);
};

const routeAvailable = (key: UserApiKey, target: RouteMappingTarget, routeId: string) => (
  key.status !== 'error'
  && Boolean(routeId.trim())
  && keySupportsTarget(key, target)
  && keyExposesRoute(key, routeId)
  // RunningHub keys may only resolve to Route Catalog–verified routes. Without
  // this the ~100 builtin models (seedream-v5/kling/vidu/wan/…) submit, then
  // throw RESOURCE_NOT_EXECUTABLE after the usage reservation — billing the
  // user for an impossible route. Non-RunningHub providers are unaffected.
  && (key.provider !== 'runningHub' || isVerifiedRoute(routeId.trim()))
);

// 文本类运行时能力（润色/翻译/Agent 文本）未显式配置映射时，回退到可用文本 Key 的默认模型（默认 Key 优先）。
// 显式映射存在但全部不可用时仍返回 null，不绕过用户的映射选择。
function implicitTextRoute(target: RouteMappingTarget, keys: UserApiKey[]): RouteMappingResolution | null {
  if (target.kind !== 'runtime-capability') return null;
  const ordered = [...keys].sort((left, right) => Number(Boolean(right.isDefault)) - Number(Boolean(left.isDefault)) || left.id.localeCompare(right.id));
  for (const key of ordered) {
    const routeId = [key.defaultModel, ...(key.models || []).map(model => model.id), ...(key.customModels || [])].find(value => value?.trim())?.trim();
    if (routeId && routeAvailable(key, target, routeId)) return { status: 'ready', routeId, key };
  }
  return null;
}

// 「我的模型」卡（key:<keyId>/<modelId>）：线路就是这把 Key 的这个模型，不需要映射表。
function keyDirectRoute(target: RouteMappingTarget, keys: UserApiKey[]): RouteMappingResolution | null {
  if (target.kind !== 'product-mode') return null;
  const decoded = decodeKeyDirectModelId(target.productModelId);
  if (!decoded) return null;
  const key = keys.find(item => item.id === decoded.keyId);
  if (!key || key.status === 'error' || !keySupportsTarget(key, target)) return null;
  return { status: 'ready', routeId: decoded.modelId, key };
}

export function resolveRouteMapping(
  target: RouteMappingTarget,
  keys: UserApiKey[],
): RouteMappingResolution | null {
  const expected = targetKey(target);
  const candidates = keys
    .flatMap(key => (key.routeMappings || []).map(mapping => ({ key, mapping })))
    .filter(({ mapping }) => targetKey(mapping.target) === expected)
    .sort((left, right) => (
      left.mapping.order - right.mapping.order
      || Number(Boolean(right.key.isDefault)) - Number(Boolean(left.key.isDefault))
      || left.key.id.localeCompare(right.key.id)
    ));
  const primary = candidates[0];
  const selected = candidates.find(({ key, mapping }) => routeAvailable(key, target, mapping.routeId));
  if (!primary) return keyDirectRoute(target, keys) || implicitTextRoute(target, keys);
  if (!selected) return null;
  const routeId = selected.mapping.routeId.trim();
  if (selected === primary) return { status: 'ready', routeId, key: selected.key };
  return {
    status: 'confirmation-required',
    routeId,
    key: selected.key,
    unavailablePrimary: { routeId: primary.mapping.routeId.trim(), key: primary.key },
  };
}

export async function resolveRouteMappingForSubmit(
  target: RouteMappingTarget,
  keys: UserApiKey[],
  confirmFallback?: (resolution: RouteFallbackResolution) => boolean | Promise<boolean>,
): Promise<{ routeId: string; key: UserApiKey }> {
  const resolution = resolveRouteMapping(target, keys);
  if (!resolution) throw new Error('尚未配置可用的模型映射。');
  if (resolution.status === 'confirmation-required' && !await confirmFallback?.(resolution)) {
    throw new Error('尚未确认备用线路，已停止提交。');
  }
  return { routeId: resolution.routeId, key: resolution.key };
}
