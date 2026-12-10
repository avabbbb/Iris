import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// 守卫（2026-12-10）：提示词条底部模型按钮的宽度必须跟随模型名。
// 历史问题：外层写死 min-w-[6.5rem]，模型名短（GPT）时按钮后空出一截，后面的「文生图 · 1:1 · 1K」错位。
// 用户原话：「自动判断这些模型还是挺不错的，但 UI 不够响应式布局」。
const bar = readFileSync('components/PromptBar.tsx', 'utf8');

const lines = bar.split('\n');
const wrapperLine = lines.findIndex(line => line.includes('<div className="prompt-model-trigger'));

function modelTriggerBlock(): string {
  expect(wrapperLine, 'model trigger wrapper .prompt-model-trigger must exist').toBeGreaterThan(-1);
  const end = lines.findIndex((line, index) => index > wrapperLine && line.includes('</div>}'));
  expect(end).toBeGreaterThan(wrapperLine);
  return lines.slice(wrapperLine, end + 1).join('\n');
}
const wrapperTag = () => lines[wrapperLine].trim();
const buttonTag = () => (lines.slice(wrapperLine, wrapperLine + 4).find(line => line.includes('<button')) || '').trim();

describe('prompt bar model button width follows its label', () => {
  it('wrapper is inline-flex with no fixed width / min-width / flex-basis', () => {
    modelTriggerBlock();
    const tag = wrapperTag();
    expect(tag).toContain('inline-flex');
    expect(tag).toContain('min-w-0');
    // 不允许任何写死的宽度：w-[..] / w-24 / min-w-[..] / min-w-24 / basis-[..] / style width
    expect(tag).not.toMatch(/[\s"](min-)?w-(\[|[1-9])/);
    expect(tag).not.toMatch(/[\s"]basis-/);
    expect(tag).not.toMatch(/style=/);
  });

  it('the button itself carries no fixed width or min-width beyond min-w-0', () => {
    const tag = buttonTag();
    expect(tag).toContain('<button');
    expect(tag).not.toMatch(/[\s'"](min-)?w-(\[|[1-9])/);
    expect(tag).not.toMatch(/minWidth|width:/);
    expect(tag).toContain('title={policy.modelLabelForMode()');
  });

  it('long names are capped by max-width + ellipsis on the label, not by reserving space', () => {
    const block = modelTriggerBlock();
    expect(block).toMatch(/max-w-\[\d+px\] truncate/);
    expect(block).not.toMatch(/min-w-\[\d/);
  });

  it('following chips sit right after the button, spaced only by the row gap', () => {
    const rowIdx = bar.lastIndexOf('flex flex-nowrap items-center gap-1 overflow-hidden', bar.indexOf('prompt-model-trigger'));
    expect(rowIdx).toBeGreaterThan(-1);
  });
});
