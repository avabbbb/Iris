// Agent 连接页的在线 Creative Host 面板：浏览器内的 Cut 剪辑器已不再挂载（2026-12-01），
// 面板文案不能再承诺「内置 Cut 剪辑器」/ "built-in Cut"，只说网页版 Canvas 可独立使用。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(resolve(__dirname, '..', 'components', 'agent', 'LiveCreativeHostsPanel.tsx'), 'utf8');
const literals = [...src.matchAll(/'([^'\n]*)'/g)].map(m => m[1]);

describe('LiveCreativeHostsPanel copy', () => {
  it('does not promise the removed Cut editor in any user-facing string', () => {
    const stale = literals.filter(text => /内置\s*Cut|Cut\s*剪辑器|built-in Cut|Canvas\s*(&|and|与)\s*(内置\s*)?Cut/i.test(text));
    expect(stale).toEqual([]);
  });

  it('still tells the user the web Canvas works without the local bridge', () => {
    expect(literals.some(text => text.includes('网页版使用 Canvas'))).toBe(true);
    expect(literals.some(text => text.includes('web Canvas'))).toBe(true);
  });
});
