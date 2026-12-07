// 守卫（2026-12-05 Hark 复刻 v2 第 4 轮）：用户气泡是中性炭色低档（录屏取色约 30%，我们 37% + 2% 薄荷，AA）；
// composer 静止时只剩「+」与麦克风，聚焦 / 有字 / 菜单打开才出现 Skill、模型、审批、发送。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('styles/chatGlassMotion.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const iter4 = css.slice(css.lastIndexOf(":root:root:root .iris-chat-page { --chat-glass-user"));

function lum([r, g, b]: number[]) {
  const c = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}

describe('Hark replica v2 · iteration 4', () => {
  it('user bubble: neutral charcoal at low strength with a 2% mint whisper, chat page only', () => {
    expect(iter4).toMatch(/^:root:root:root \.iris-chat-page \{ --chat-glass-user: color-mix\(in srgb, var\(--chat-mint\) 2%, rgba\(22, 24, 30, 0\.36\)\); \}/);
  });

  it('near-white text on that bubble stays AA (≥ 4.5:1) over the brightest wallpaper band', () => {
    const wall = [27, 43, 85]; // 壁纸最亮段：顶部 #1b2b55（2026-12-08 起只有暗色）
    const alpha = 0.02 + 0.98 * 0.36;
    const tint = [22, 24, 30].map((v, i) => (0.98 * 0.36 * v + 0.02 * [58, 217, 201][i]) / alpha);
    const bubble = wall.map((v, i) => v * (1 - alpha) + tint[i] * alpha);
    const ratio = (lum([244, 244, 250]) + 0.05) / (lum(bubble) + 0.05);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  it('composer at rest shows only + and mic; tools come back on focus, text, or an open menu', () => {
    expect(iter4).toMatch(/\.agent-composer:not\(:focus-within, :has\(textarea:not\(:placeholder-shown\)\), :has\(\[aria-expanded='true'\]\)\) :is\(\.agent-skill-control, \.agent-model-control, \.agent-approval-control, \.agent-composer__send:not\(\.agent-composer__send--stop\)\) \{ display: none !important; \}/);
    // 运行中的「停止」永远在
    expect(iter4).not.toMatch(/agent-attachment-control[^{]*\{ display: none|hark-voice-btn[^{]*\{ display: none/);
    for (const m of iter4.matchAll(/(?:animation|transition):([^;]+);/g)) expect(m[1]).not.toMatch(/(?<![-\w])\d+m?s\b|cubic-bezier/);
  });
});
