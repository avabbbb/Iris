// 守卫（2026-12-06 复刻审计 C07，TapNow V1 86.0s）：会话迷你卡标题 = 不透明浅灰蓝 #a9b4d6，最近一句与标题同号 13px（之前标题 12px
// 身份色混白 78% 透明、正文 14px 大一号）；卡底中性炭 #1c1c1d。Agent 工具运行照 TapNow（DESIGN §17 参考分工）。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('styles/naiwaPresence.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** 级联里最后一次出现的声明值（后写的覆盖先写的）。 */
function last(selector: string, prop: string) {
  let value: string | undefined;
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (m[1].trim() !== selector) continue;
    const hit = new RegExp(`(?:^|;)\\s*${prop}:\\s*([^;]+)`).exec(m[2]);
    if (hit) value = hit[1].trim();
  }
  return value;
}

describe('naiwa session peek card · TapNow type (audit C07)', () => {
  it('title is opaque #a9b4d6 at 13px', () => {
    expect(last('.naiwa-peek__head .naiwa-peek__title', 'color')).toBe('#a9b4d6');
    expect(last('.naiwa-peek__head .naiwa-peek__title', 'opacity')).toBe('1');
    expect(last('.naiwa-peek__head .naiwa-peek__title', 'font-size')).toBe('13px');
  });

  it('latest line is the same size as the title, weight 500', () => {
    expect(last('.naiwa-peek__line', 'font-size')).toBe(last('.naiwa-peek__head .naiwa-peek__title', 'font-size'));
    expect(last('.naiwa-peek__line', 'font-weight')).toBe('500');
  });

  it('card ground is TapNow neutral charcoal', () => {
    expect(last('.naiwa-peek__card', 'background')).toBe('#1c1c1d');
  });
});
