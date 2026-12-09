import { beforeEach, describe, expect, it } from 'vitest';
import { getRouteUnavailable, isRouteUnavailable, learnRouteAvailabilityFromError, markRouteAvailable, resetRouteAvailabilityForTest, ROUTE_UNAVAILABLE_TTL_MS } from '../services/modelAvailability';

describe('模型线路可用状态（渠道 × Operation，带有效期）', () => {
  beforeEach(() => resetRouteAvailabilityForTest());

  it('只学明确的「不可用」业务码；网络、余额、审核、参数错误都不学', () => {
    const base = { provider: 'runningHub' as const, keyId: 'k1', routeId: 'some/route' };
    expect(learnRouteAvailabilityFromError({ ...base, error: 'RunningHub query failed (502): bad gateway' })).toBe(false);
    expect(learnRouteAvailabilityFromError({ ...base, error: 'RunningHub task failed (1519): Content processing exception' })).toBe(false);
    expect(learnRouteAvailabilityFromError({ ...base, error: '余额不足' })).toBe(false);
    expect(isRouteUnavailable(base)).toBe(false);
    expect(learnRouteAvailabilityFromError({ ...base, error: 'RunningHub submit failed (1026): 已停止服务' })).toBe(true);
    expect(getRouteUnavailable(base)).toMatchObject({ reason: 'discontinued', code: '1026' });
  });

  it('绑定到具体渠道与线路：同名模型的其它 Operation、其它 Key 不受影响', () => {
    const now = 1_000;
    learnRouteAvailabilityFromError({ provider: 'runningHub', keyId: 'k1', routeId: 'm/text-to-video', error: '(1026) 停服' }, now);
    expect(isRouteUnavailable({ provider: 'runningHub', keyId: 'k1', routeId: 'm/text-to-video' }, now)).toBe(true);
    expect(isRouteUnavailable({ provider: 'runningHub', keyId: 'k1', routeId: 'm/image-to-video' }, now)).toBe(false);
    expect(isRouteUnavailable({ provider: 'runningHub', keyId: 'k2', routeId: 'm/text-to-video' }, now)).toBe(false);
  });

  it('不会因为一次报错永久判死：过期自动恢复，成功一次立即恢复', () => {
    const now = 1_000;
    const route = { provider: 'runningHub' as const, keyId: 'k1', routeId: 'm/a' };
    learnRouteAvailabilityFromError({ ...route, error: '(40310) region' }, now);
    expect(isRouteUnavailable(route, now + ROUTE_UNAVAILABLE_TTL_MS + 1)).toBe(false);
    learnRouteAvailabilityFromError({ ...route, error: '(40310) region' }, now);
    markRouteAvailable(route, now + 1);
    expect(isRouteUnavailable(route, now + 2)).toBe(false);
  });

  it('实测已知不可用的预设线路（GPT Image 2 低价 40310、Veo 3.1 Fast 低价 1026）默认推荐会跳过', () => {
    expect(getRouteUnavailable({ provider: 'runningHub', routeId: 'rhart-image-g-2/text-to-image' })).toMatchObject({ code: '40310' });
    expect(getRouteUnavailable({ provider: 'runningHub', routeId: 'rhart-video-v3.1-fast/image-to-video' })).toMatchObject({ code: '1026' });
    expect(isRouteUnavailable({ provider: 'runningHub', routeId: 'seedream-v5-flash/text-to-image' })).toBe(false);
  });
});
