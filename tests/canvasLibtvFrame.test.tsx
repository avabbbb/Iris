// Guard: canvas frame like LibTV (blend map C02 / C03, 2026-12-08). Left 40px tool rail replaces the bottom floating
// toolbar; bottom-left zoom capsule (minimap · snap · wires │ − 100% +). Ground stays TapNow #0e0e0e (516e7d19).
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { WorkflowToolbar } from '../components/workflow/WorkflowToolbar';
import { WorkflowQuickToggles } from '../components/workflow/WorkflowQuickToggles';

const css = readFileSync('styles/canvasLibtvFrame.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const base = { tool: 'select' as const, canUndo: true, canRedo: false, onToolChange: vi.fn(), onAddNode: vi.fn(), onAddSharedMedia: vi.fn(), onUndo: vi.fn(), onRedo: vi.fn(), onFit: vi.fn(), onToggleGrid: vi.fn() };

describe('canvas frame · LibTV rail + zoom capsule', () => {
  it('C02: the toolbar is a vertical rail with + first, direct undo / redo, no zoom buttons in it', () => {
    render(<WorkflowToolbar {...base} onOpenAgent={vi.fn()} onOpenAssets={vi.fn()} revision={3} />);
    const rail = screen.getByTestId('workflow-rail');
    expect(rail).toHaveAttribute('aria-orientation', 'vertical');
    const labels = Array.from(rail.querySelectorAll('button')).map(b => b.getAttribute('aria-label'));
    expect(labels[0]).toBe('添加节点');
    expect(labels).toContain('撤销');
    expect(screen.getByRole('button', { name: '重做' })).toBeDisabled();
    expect(labels.some(l => /%$/.test(l ?? ''))).toBe(false);
    expect(document.querySelector('.workflow-toolbar')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '历史操作' }));
    expect(screen.getByRole('menuitem', { name: '撤销' })).toBeInTheDocument(); // 快照 / Timeline 也在这里
  });

  it('C02: rail is 40px on the left, panel radius token, white + block, mint only for focus / active', () => {
    expect(css).toMatch(/\.workflow-rail \{[^}]*left: 12px;[^}]*width: 40px;[^}]*border-radius: var\(--isl-r-panel\);/);
    expect(css).toMatch(/\.workflow-rail__add \{[^}]*background: #f2f2f2;/);
    expect(css).toMatch(/\.workflow-rail__btn:hover:not\(:disabled\) \{[^}]*background: rgba\(255, 255, 255, 0\.08\)/);
    expect(css).toMatch(/:focus-visible[^{]*\{[^}]*outline: 2px solid var\(--isl-mint\)/);
    expect(css).not.toMatch(/dashed|999px/);
  });

  it('C03: bottom-left capsule has − 100% + and resets on the percentage', () => {
    const onZoomReset = vi.fn();
    render(<WorkflowQuickToggles language="zho" minimapOpen={false} onToggleMinimap={vi.fn()} snapEnabled onToggleSnap={vi.fn()} edgesVisible onToggleEdges={vi.fn()} gridOn onToggleGrid={vi.fn()} zoomLevel={1.25} onZoomIn={vi.fn()} onZoomOut={vi.fn()} onZoomReset={onZoomReset} />);
    expect(screen.getByTestId('workflow-zoom-value')).toHaveTextContent('125%');
    fireEvent.click(screen.getByTestId('workflow-zoom-value'));
    expect(onZoomReset).toHaveBeenCalled();
    expect(screen.getByTestId('workflow-quick-toggles')).toHaveClass('workflow-zoombar');
    expect(css).toMatch(/\.workflow-zoombar\.workflow-zoombar \{ border-radius: var\(--isl-r-capsule\); \}/);
  });

  it('ground stays TapNow #0e0e0e and the floating Agent panel avoids the capsule', () => {
    expect(readFileSync('styles/index.css', 'utf8')).toMatch(/--canvas-bg: #0e0e0e/);
    expect(readFileSync('components/studio/StudioRightDrawer.tsx', 'utf8')).toMatch(/\.workflow-workspace \.workflow-zoombar/);
  });
});
