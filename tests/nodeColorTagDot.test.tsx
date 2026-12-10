import { render, screen } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createWorkflowNode } from '../components/workflow/constants';
import { WorkflowNode } from '../components/workflow/WorkflowNode';
import { WorkflowSidebar } from '../components/workflow/WorkflowSidebar';
import { WORKFLOW_TAG_SWATCHES } from '../components/workflow/nodeColorTags';
import type { WorkflowNode as WorkflowNodeData, WorkflowProject } from '../components/workflow/types';

// 颜色标签：6 种标签色各显示原色，但不再用 inset 彩色顶边（难看、悬停/选中时被盖掉），
// 改为标题图标前的 6px 原色圆点；图层栏用同一个点、同一份色板。

const hexToRgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};

const baseProps = {
  onPointerDown: vi.fn(),
  onConnectStart: vi.fn(),
  onResizeStart: vi.fn(),
  onChangeText: vi.fn(),
  onChangeMetadata: vi.fn(),
  onRun: vi.fn(),
  onContextMenu: vi.fn(),
  onReplaceMedia: vi.fn(),
  onRemoveMedia: vi.fn(),
};

const tagged = (tag: string): WorkflowNodeData => ({
  ...createWorkflowNode(`n-${tag}`, 'image', { x: 0, y: 0 }, { prompt: 'p', colorTag: tag as WorkflowNodeData['metadata']['colorTag'] }),
  title: `节点 ${tag}`,
});

describe('node color tag dot', () => {
  it.each(WORKFLOW_TAG_SWATCHES.map(s => [s.id, s.color, s.zho] as const))('%s: title shows a dot in the tag color with an aria-label', (id, color, zho) => {
    const { container } = render(<WorkflowNode {...baseProps} node={tagged(id)} selected={false} />);
    const dot = screen.getByRole('img', { name: `颜色标签：${zho}` });
    expect(dot).toHaveClass('workflow-node__color-dot');
    expect(dot.getAttribute('data-tag')).toBe(id);
    expect(dot.style.backgroundColor).toBe(hexToRgb(color));
    // 点在标题行里、标题图标之前
    const title = container.querySelector('.workflow-node__title')!;
    expect(title.contains(dot)).toBe(true);
    expect(title.firstElementChild).toBe(dot);
    expect(dot.nextElementSibling?.tagName.toLowerCase()).toBe('svg');
  });

  it('keeps the dot while selected (editable title field) and in English', () => {
    render(<WorkflowNode {...baseProps} node={tagged('amber')} selected soleSelected onChangeTitle={vi.fn()} language="en" />);
    const field = screen.getByTestId('workflow-node-title-field');
    const dot = screen.getByRole('img', { name: 'Color tag: Amber' });
    expect(field.firstElementChild).toBe(dot);
    expect(dot.style.backgroundColor).toBe(hexToRgb('#f5b91c'));
  });

  it('renders no dot without a tag, and ignores unknown tags', () => {
    const { rerender } = render(<WorkflowNode {...baseProps} node={createWorkflowNode('plain', 'image', { x: 0, y: 0 })} selected={false} />);
    expect(screen.queryByTestId('workflow-node-color-dot')).toBeNull();
    rerender(<WorkflowNode {...baseProps} node={tagged('chartreuse')} selected={false} />);
    expect(screen.queryByTestId('workflow-node-color-dot')).toBeNull();
  });

  it('no stylesheet paints an inset top edge for data-color-tag anymore', () => {
    const dir = join(__dirname, '..', 'styles');
    for (const file of readdirSync(dir).filter(f => f.endsWith('.css'))) {
      const css = readFileSync(join(dir, file), 'utf8');
      const rules = css.match(/[^{}]*\[data-color-tag[^{}]*\{[^}]*\}/g) ?? [];
      for (const rule of rules) expect(rule, `${file}: ${rule.trim()}`).not.toMatch(/inset/);
    }
    const tapnow = readFileSync(join(dir, 'tapnowFeatures.css'), 'utf8');
    expect(tapnow).toMatch(/\.workflow-node__color-dot\s*\{[^}]*width:\s*6px;[^}]*height:\s*6px;[^}]*border:\s*0;/);
  });

  it('layers sidebar reads the same swatches and the same dot', () => {
    const project: WorkflowProject = {
      id: 'p', title: 't', nodes: [tagged('violet'), tagged('rose')], connections: [], selectedNodeIds: [],
      viewport: { x: 0, y: 0, k: 1 }, backgroundMode: 'dots', agentSessions: [], activeAgentSessionId: null,
      createdAt: 'Thu 2026-12-10 11:50 PM HKT (UTC+08:00)', updatedAt: 'Thu 2026-12-10 11:50 PM HKT (UTC+08:00)',
    };
    render(<WorkflowSidebar open onOpenChange={vi.fn()} outerGap={12} project={project} onProjectChange={vi.fn()} language="zho"
      assetLibrary={{ folders: [], items: [] }} onRenameAsset={vi.fn()} onRemoveAsset={vi.fn()} onCreateFolder={vi.fn()} onRenameFolder={vi.fn()} onRemoveFolder={vi.fn()} />);
    const violet = screen.getByRole('img', { name: '颜色标签：暮光紫' });
    const rose = screen.getByRole('img', { name: '颜色标签：珊瑚红' });
    expect(violet).toHaveClass('workflow-node__color-dot');
    expect(violet.style.backgroundColor).toBe(hexToRgb('#8b5cf6'));
    expect(rose.style.backgroundColor).toBe(hexToRgb('#e8615a'));
  });
});
