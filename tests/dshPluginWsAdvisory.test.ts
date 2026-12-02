import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// 守卫：CI 的「Audit DSH plugin dependencies」（npm audit --audit-level=moderate）在 2026-12-02 因 ws 的
// GHSA-37g9-w4hg-h9qr（自动 pong 无上限导致内存耗尽，8.x 在 8.23.0 修复）变红。dsh-plugin 锁文件里的 ws 必须 ≥ 8.23.0。
const atLeast = (version: string, min: [number, number, number]) => {
  const [a, b, c] = version.split('-')[0].split('.').map(Number);
  return a !== min[0] ? a > min[0] : b !== min[1] ? b > min[1] : c >= min[2];
};

describe('dsh-plugin lockfile: ws advisory', () => {
  it('pins ws at a patched 8.x (>= 8.23.0)', () => {
    const lock = JSON.parse(readFileSync('dsh-plugin/package-lock.json', 'utf8')) as { packages: Record<string, { version?: string }> };
    const ws = lock.packages['node_modules/ws']?.version;
    expect(ws).toBeTruthy();
    expect(atLeast(ws!, [8, 23, 0])).toBe(true);
  });
});
