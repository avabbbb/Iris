// 「我的模型」卡片 id：key:<keyId>/<modelId>。单独成模块，避免 routeMapping ↔ productModelCatalog 循环依赖。
export const KEY_DIRECT_PREFIX = 'key:';

export function encodeKeyDirectModelId(keyId: string, modelId: string): string {
  return `${KEY_DIRECT_PREFIX}${keyId}/${modelId}`;
}

export function decodeKeyDirectModelId(value?: string | null): { keyId: string; modelId: string } | null {
  if (!value?.startsWith(KEY_DIRECT_PREFIX)) return null;
  const rest = value.slice(KEY_DIRECT_PREFIX.length);
  const slash = rest.indexOf('/');
  if (slash <= 0 || slash === rest.length - 1) return null;
  return { keyId: rest.slice(0, slash), modelId: rest.slice(slash + 1) };
}

export function isKeyDirectModelId(value?: string | null): boolean {
  return decodeKeyDirectModelId(value) !== null;
}
