// 「加入素材库」弹窗必须盖住画布浮层（2026-12-10 真实 UI 基线 F4）：
// 选中图片节点后它的提示词浮条（zIndex 69，展开 90）原本压在 z-50 的弹窗上，挡住「加入」按钮。
import { render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AssetAddModal } from '../components/AssetAddModal';

const zOf = (className: string): number => {
  const m = className.match(/(?:^|\s)z-(?:\[(\d+)\]|(\d+))(?:\s|$)/);
  return m ? Number(m[1] ?? m[2]) : NaN;
};

describe('asset add modal stacking', () => {
  it('sits above the selected node prompt bar (collapsed and expanded)', () => {
    const src = readFileSync(resolve(process.cwd(), 'components/workflow/InfiniteWorkflow.tsx'), 'utf8');
    const m = src.match(/data-testid="workflow-prompt-bar-anchor"[^>]*zIndex: promptExpanded \? (\d+) : (\d+)/);
    expect(m).not.toBeNull();
    const barMax = Math.max(Number(m![1]), Number(m![2]));
    const { container } = render(
      <AssetAddModal isOpen onClose={() => {}} previewDataUrl="data:image/png;base64,AA==" library={{ items: [], folders: [] } as never} onConfirm={() => {}} />,
    );
    const overlay = container.querySelector('.adaptive-modal-overlay') as HTMLElement;
    expect(overlay).toBeTruthy();
    expect(zOf(overlay.className)).toBeGreaterThan(barMax);
  });
});
