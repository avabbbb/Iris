// 共享提示层（2026-12-18）：贴着控件、不跟光标；500ms 首次延迟、800ms 内「热」切换；按下 / Esc / 滚动收起；aria-describedby。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installTooltipLayer, placeTooltip, preferredPlacement, TOOLTIP_ID, TOOLTIP_SHOW_DELAY_MS } from '../components/ui/tooltipLayer';

const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height });
const over = (el: Element) => el.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
const out = (el: Element, to: Element | null = document.body) => el.dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget: to }));
const tip = () => document.getElementById(TOOLTIP_ID) as HTMLDivElement | null;
const visible = () => !!tip() && !tip()!.hidden && tip()!.classList.contains('is-visible');

describe('placeTooltip', () => {
  const viewport = { width: 800, height: 600 };
  it('anchors to the control, not the cursor: centered above or below with a gap', () => {
    expect(placeTooltip(rect(100, 300, 40, 20), { width: 80, height: 24 }, viewport, 'bottom')).toEqual({ left: 80, top: 326, placement: 'bottom' });
    expect(placeTooltip(rect(100, 300, 40, 20), { width: 80, height: 24 }, viewport, 'top')).toEqual({ left: 80, top: 270, placement: 'top' });
  });
  it('flips when the preferred side does not fit and shifts back inside the viewport', () => {
    expect(placeTooltip(rect(100, 10, 40, 20), { width: 80, height: 24 }, viewport, 'top').placement).toBe('bottom');
    expect(placeTooltip(rect(100, 570, 40, 20), { width: 80, height: 24 }, viewport, 'bottom').placement).toBe('top');
    expect(placeTooltip(rect(2, 300, 20, 20), { width: 120, height: 24 }, viewport, 'bottom').left).toBe(8);
    expect(placeTooltip(rect(780, 300, 20, 20), { width: 120, height: 24 }, viewport, 'bottom').left).toBe(800 - 8 - 120);
  });
  it('controls in the bottom composer row default to the top; explicit placement wins', () => {
    document.body.innerHTML = '<div class="agent-composer"><button id="a" data-tip="x"></button></div><button id="b" data-tip="y"></button><div data-tip-placement="top"><button id="c" data-tip="z"></button></div>';
    expect(preferredPlacement(document.getElementById('a')!)).toBe('top');
    expect(preferredPlacement(document.getElementById('b')!)).toBe('bottom');
    expect(preferredPlacement(document.getElementById('c')!)).toBe('top');
  });
});

describe('installTooltipLayer', () => {
  let uninstall: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<button id="one" data-tip="第一个" aria-describedby="hint"><span id="inner">i</span></button><button id="two" data-tip="第二个"></button><button id="plain">p</button>';
    uninstall = installTooltipLayer(document);
  });
  afterEach(() => { uninstall(); vi.useRealTimers(); document.body.innerHTML = ''; });

  it('shows after the first-show delay, with aria-describedby, and restores it on hide', () => {
    const one = document.getElementById('one')!;
    over(document.getElementById('inner')!);
    vi.advanceTimersByTime(TOOLTIP_SHOW_DELAY_MS - 50);
    expect(visible()).toBe(false);
    vi.advanceTimersByTime(60);
    expect(visible()).toBe(true);
    expect(tip()!.textContent).toBe('第一个');
    expect(tip()!.getAttribute('role')).toBe('tooltip');
    expect(one.getAttribute('aria-describedby')).toBe(`hint ${TOOLTIP_ID}`);
    out(one);
    expect(visible()).toBe(false);
    expect(one.getAttribute('aria-describedby')).toBe('hint');
  });

  it('is warm right after: the next control shows instantly, and cools down after the window', () => {
    const one = document.getElementById('one')!;
    const two = document.getElementById('two')!;
    over(one); vi.advanceTimersByTime(TOOLTIP_SHOW_DELAY_MS);
    out(one, two);
    over(two);
    expect(visible()).toBe(true);
    expect(tip()!.textContent).toBe('第二个');
    out(two);
    vi.advanceTimersByTime(2000);
    over(one);
    expect(visible()).toBe(false);
    vi.advanceTimersByTime(TOOLTIP_SHOW_DELAY_MS);
    expect(visible()).toBe(true);
  });

  it('moving within the same control keeps it; elements without data-tip do nothing', () => {
    const one = document.getElementById('one')!;
    over(one); vi.advanceTimersByTime(TOOLTIP_SHOW_DELAY_MS);
    out(one, document.getElementById('inner'));
    expect(visible()).toBe(true);
    over(document.getElementById('plain')!);
    expect(tip()!.textContent).toBe('第一个');
  });

  it('hides on pointerdown (and stays hidden until the pointer leaves), Escape and scroll', () => {
    const one = document.getElementById('one')!;
    over(one); vi.advanceTimersByTime(TOOLTIP_SHOW_DELAY_MS);
    one.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(visible()).toBe(false);
    over(one); vi.advanceTimersByTime(TOOLTIP_SHOW_DELAY_MS);
    expect(visible()).toBe(false);
    out(one);
    vi.advanceTimersByTime(2000);
    over(one); vi.advanceTimersByTime(TOOLTIP_SHOW_DELAY_MS);
    expect(visible()).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(visible()).toBe(false);
    out(one); vi.advanceTimersByTime(2000);
    over(one); vi.advanceTimersByTime(TOOLTIP_SHOW_DELAY_MS);
    document.dispatchEvent(new Event('scroll'));
    expect(visible()).toBe(false);
  });

  it('a pending show is cancelled when the pointer leaves before the delay', () => {
    const one = document.getElementById('one')!;
    over(one); vi.advanceTimersByTime(200);
    out(one);
    vi.advanceTimersByTime(TOOLTIP_SHOW_DELAY_MS);
    expect(visible()).toBe(false);
  });

  it('follows text changes while shown and is reference-counted', () => {
    const one = document.getElementById('one')!;
    const second = installTooltipLayer(document);
    second();
    over(one); vi.advanceTimersByTime(TOOLTIP_SHOW_DELAY_MS);
    expect(visible()).toBe(true);
    one.setAttribute('data-tip', '改了');
    return Promise.resolve().then(() => expect(tip()!.textContent).toBe('改了'));
  });
});

describe('agent components use the shared tooltip instead of native title', () => {
  it('no native title= attribute on intrinsic elements in components/agent', async () => {
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const { join, resolve } = await import('node:path');
    const root = resolve(__dirname, '../components/agent');
    const files: string[] = [];
    const walk = (dir: string) => { for (const name of readdirSync(dir)) { const full = join(dir, name); if (statSync(full).isDirectory()) walk(full); else if (full.endsWith('.tsx')) files.push(full); } };
    walk(root);
    const offenders: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      // <tag ... title=  where tag is lowercase (an HTML element) on the same JSX opening tag.
      for (const match of source.matchAll(/<([a-z][\w.]*)\b[^<>]*?\stitle=/g)) offenders.push(`${file.slice(root.length + 1)} <${match[1]}>`);
    }
    expect(offenders).toEqual([]);
  });
});
