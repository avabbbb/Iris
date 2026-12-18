// tools/iris/contracts/creative-apps.v1.json：连接 → 创作软件的一行一软件，以及提示词里的可选段都读它。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_CREATIVE_HOSTS } from '../agent/creative-host-bridge.js';

const contract = JSON.parse(readFileSync(resolve(__dirname, '..', 'tools/iris/contracts/creative-apps.v1.json'), 'utf8'));
const apps = contract.creativeApps as Array<Record<string, any>>;

describe('creative apps contract', () => {
  it('lists the six surveyed apps in display order', () => {
    expect(contract.schemaVersion).toBe(1);
    expect(apps.map(app => app.id)).toEqual(['resolve', 'after-effects', 'jianying', 'blender', 'unreal', 'godot']);
  });

  it('states route, official, transport, version, license, cost, steps, risks and sources for every app', () => {
    for (const app of apps) {
      expect(['mcp', 'bridge', 'cli']).toContain(app.route);
      expect(typeof app.official).toBe('boolean');
      expect(['stdio', 'http']).toContain(app.transport);
      expect('minVersion' in app && 'edition' in app).toBe(true);
      expect(String(app.license || '')).not.toBe('');
      expect(String(app.cost || '')).not.toBe('');
      expect(typeof app.requiresLogin).toBe('boolean');
      expect(app.status.zho && app.status.en).toBeTruthy();
      expect(app.installSteps.zho.length).toBeGreaterThan(1);
      expect(app.installSteps.en.length).toBe(app.installSteps.zho.length);
      expect(app.risks.length).toBeGreaterThan(0);
      expect(app.sources.length).toBeGreaterThan(0);
      for (const source of app.sources) expect(source).toMatch(/^https:\/\//);
    }
  });

  it('maps Bridge hosts onto hosts the Bridge actually supports', () => {
    for (const app of apps) if (app.bridgeHostId) expect(SUPPORTED_CREATIVE_HOSTS).toContain(app.bridgeHostId);
  });

  it('flags the Resolve Studio requirement and the Jianying credit cost and login', () => {
    const resolveApp = apps.find(app => app.id === 'resolve')!;
    expect(resolveApp.edition).toBe('studio');
    expect(resolveApp.status.zho).toContain('Studio');
    const jianying = apps.find(app => app.id === 'jianying')!;
    expect(jianying.requiresLogin).toBe(true);
    expect(jianying.cost).toContain('积分');
    expect(jianying.status.zho).toMatch(/积分/);
    expect(jianying.status.zho).toMatch(/登录/);
  });

  it('marks community servers as not official and never claims Iris bundles them', () => {
    expect(apps.find(app => app.id === 'after-effects')!.official).toBe(false);
    expect(apps.find(app => app.id === 'godot')!.official).toBe(false);
    expect(JSON.stringify(contract)).not.toMatch(/bundled with Iris|内置于 Iris/);
  });
});
