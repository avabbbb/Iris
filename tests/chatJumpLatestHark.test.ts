// 守卫（2026-12-06 复刻审计 H07，Hark hark2 1:06）：回到最新 = 裸「海鸥」∨ + 40px 圆形淡玻璃底（radius 999，无边无投影），
// 浮在 composer 上方 8px；它所在的那条带把线程遮罩成透明，所以 ∨ 永远不压消息字（之前是 36px 深炭方块，压住最后一条用户气泡）。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('styles/chatGlassMotion.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const nav = readFileSync('components/agent/AgentConversationNav.tsx', 'utf8');
const page = ':root:root:root .iris-chat-page .agent-conversation--page';

describe('chat jump-to-latest · Hark bare chevron (audit H07)', () => {
  it('is a 40px round faint-glass disc, not the 36px charcoal box', () => {
    const btn = css.slice(css.indexOf(`${page} .agent-scroll-latest__btn {`)).split('}')[0];
    expect(btn).toMatch(/width: 40px;/);
    expect(btn).toMatch(/height: 40px;/);
    expect(btn).toMatch(/border-radius: var\(--isl-r-round\);/);
    expect(btn).toMatch(/border: 0;/);
    expect(btn).toMatch(/box-shadow: none;/);
    expect(btn).toMatch(/background: rgba\(255, 255, 255, 0\.0\d+\);/);
    expect(btn).not.toMatch(/border-radius: 12px;|var\(--chat-tab-track\)|width: 36px;/);
    expect(css).toContain(`${page} .agent-scroll-latest__btn[data-tip]::after { display: none; }`);
  });

  it('sits 8px above the composer (which overlaps the viewport by 20px)', () => {
    expect(css).toContain(`${page} .agent-scroll-latest { bottom: 28px; }`);
  });

  it('never covers message text: the thread is masked clear under the chevron band only while it shows', () => {
    const rule = css.slice(css.indexOf(`${page} .agent-conversation__viewport:has(> .agent-scroll-latest) > .agent-conversation__messages {`)).split('}')[0];
    expect(rule).toMatch(/mask-image: linear-gradient\(to bottom, transparent 0, #000 16px, #000 calc\(100% - 104px\), transparent calc\(100% - 76px\)\);/);
    // 76px = 20px composer 重叠 + 8px 间隙 + 40px 圆底 + 8px 余量
  });

  it('draws the shallow gull ∨ instead of lucide ChevronDown', () => {
    expect(nav).not.toMatch(/import \{[^}]*ChevronDown[^}]*\} from 'lucide-react'/);
    expect(nav).toMatch(/className="agent-scroll-latest__chevron"[^>]*strokeLinecap="round"/);
    expect(nav).toMatch(/<path d="M4\.5 8\.5C7\.8 8\.5 10\.6 11\.4 12 15\.5c1\.4-4\.1 4\.2-7 7\.5-7" \/>/);
  });
});
