// 2026-12-04 守卫：图片节点上只留一个浮层（备选的「N张 / 收起」），且只在悬停 / 聚焦 / 选中 / 已展开时出现；
// 「✓ 首图」角标、⇄ 替换、「提示词」小标、类型标都不再盖在作品上。节点提示词框：图片节点没有浮在输入框上方的「镜头」chip，
// 视频节点的镜头入口在选项行里；参考图行不会因为 1px 溢出冒出原生竖滚动条（Windows 上的 ▲●▼）。
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorkflowNode } from '../components/workflow/constants';
import { InfiniteWorkflow } from '../components/workflow/InfiniteWorkflow';
import { WorkflowNode } from '../components/workflow/WorkflowNode';
import { WorkflowNodePromptBar } from '../components/workflow/WorkflowNodePromptBar';
import type { WorkflowNode as WorkflowNodeData, WorkflowProject } from '../components/workflow/types';
import { translations } from '../utils/translations';

const STAMP = new Date(Date.UTC(2026, 11, 4)).toISOString();
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const css = readFileSync('styles/workflow.css', 'utf8');
const t = (key: string): string => String(key.split('.').reduce<unknown>((cur, part) => (cur && typeof cur === 'object' ? (cur as Record<string, unknown>)[part] : undefined), translations.zho as unknown) ?? key);

/** 示例·奶蛙 logo：生成图 + 两张备选 + 提示词（会触发所有旧标签的条件）。 */
const logo = (): WorkflowNodeData => ({
  ...createWorkflowNode('logo', 'image', { x: 100, y: 100 }, {
    href: PNG, mimeType: 'image/png', status: 'success', naturalWidth: 1024, naturalHeight: 1024, prompt: '示例：把奶蛙做成极简黑白 logo',
    alternates: ['a1', 'a2'].map(id => ({ id, type: 'image' as const, title: id, width: 320, height: 320, metadata: { href: PNG, mimeType: 'image/png', status: 'success' as const } })),
  }),
  width: 320, height: 320, title: '示例·奶蛙 logo',
});

/** 盖在图上的东西（标题在节点外、连接把手 / 缩放角是编辑手柄，不算）。 */
const SURFACE_CHIPS = '.workflow-node__type-badge, .workflow-node__flip, .workflow-node__media-swap, .workflow-batch-cell__badge, .workflow-alt-stack__primary, [data-testid=workflow-node-flip-prompt]';

describe('image node surface: one overlay, only on hover / focus / selection', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 1400, bottom: 900, width: 1400, height: 900, toJSON: () => ({}) } as DOMRect);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  const project = (node: WorkflowNodeData, selected = false): WorkflowProject => ({
    id: 'p', title: '示例', nodes: [node], connections: [], selectedNodeIds: selected ? [node.id] : [], viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'dots', agentSessions: [], activeAgentSessionId: null, createdAt: STAMP, updatedAt: STAMP,
  });

  it.each([false, true])('no badge / chip renders on the image (selected=%s); the 「N张」 toggle is the only control on the art', selected => {
    render(<InfiniteWorkflow project={project(logo(), selected)} updateProject={() => undefined} onRunNode={() => undefined} onOpenAgent={() => undefined} />);
    const nodeEl = screen.getByTestId('workflow-editor').querySelector<HTMLElement>('[data-workflow-node-id="logo"]')!;
    expect(nodeEl.querySelectorAll(SURFACE_CHIPS)).toHaveLength(0);
    const onArt = Array.from(nodeEl.querySelectorAll<HTMLElement>('button')).filter(button => !button.closest('.workflow-node__title, .workflow-handle, .workflow-resize, .workflow-alt-stack__cell, [data-testid=workflow-node-toolbar]'));
    expect(onArt.map(button => button.getAttribute('aria-label'))).toEqual(['展开 3 个结果']);
  });

  it('expanded: no 「✓ 首图」 badge; the primary is marked by a mint border instead', () => {
    render(<InfiniteWorkflow project={project(logo(), true)} updateProject={() => undefined} onRunNode={() => undefined} onOpenAgent={() => undefined} />);
    const nodeEl = screen.getByTestId('workflow-editor').querySelector<HTMLElement>('[data-workflow-node-id="logo"]')!;
    act(() => { fireEvent.click(within(nodeEl).getByRole('button', { name: '展开 3 个结果' })); });
    expect(within(nodeEl).getAllByTestId('workflow-alternate-stack-cell')).toHaveLength(2);
    expect(within(nodeEl).queryByText('首图')).toBeNull();
    expect(nodeEl.querySelectorAll(SURFACE_CHIPS)).toHaveLength(0);
    expect(css).toMatch(/\.workflow-node:has\(> \.workflow-alt-stack\[data-expanded='true'\]\)[^{]*\{[^}]*border-color:var\(--isl-mint\)/);
    expect(css).toMatch(/\.workflow-node\.is-selected:not\(\.is-context-card\):not\(\.is-agent-session\):has\(> \.workflow-alt-stack\[data-expanded='true'\]\)/);
  });

  it('CSS: the toggle is hidden at rest and shown only on hover / focus-within / selected / expanded; top-right 8px, nothing else there', () => {
    const rules = css.match(/^\.workflow-alt-stack__toggle \{[^}]*\}/gm) || [];
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatch(/opacity:0/);
    expect(rules[0]).toMatch(/top:8px; right:8px/);
    for (const show of ['.workflow-node:hover .workflow-alt-stack__toggle', '.workflow-node:focus-within .workflow-alt-stack__toggle', '.workflow-node.is-selected .workflow-alt-stack__toggle', '.workflow-alt-stack__toggle.is-active']) expect(css).toContain(show);
    expect(css).not.toMatch(/\.workflow-alt-stack__toggle \{[^}]*right:40px/);
  });

  it('a lone image node (no alternates) has nothing on the art at all; the media-missing shell keeps 替换素材', () => {
    const props = { selected: false, onPointerDown: vi.fn(), onConnectStart: vi.fn(), onResizeStart: vi.fn(), onChangeText: vi.fn(), onChangeMetadata: vi.fn(), onRun: vi.fn(), onContextMenu: vi.fn(), onReplaceMedia: vi.fn(), onRemoveMedia: vi.fn() };
    const plain = createWorkflowNode('plain', 'image', { x: 0, y: 0 }, { href: PNG, status: 'success', prompt: '示例' });
    const { container, unmount } = render(<WorkflowNode node={plain} {...props} />);
    expect(container.querySelectorAll(SURFACE_CHIPS)).toHaveLength(0);
    expect(screen.queryByRole('button', { name: '替换素材' })).toBeNull();
    unmount();
    const missing = createWorkflowNode('missing', 'image', { x: 0, y: 0 }, { storageKey: 'gone', error: '媒体文件不存在，请重新选择文件' });
    render(<WorkflowNode node={missing} {...props} />);
    expect(screen.getByRole('button', { name: '替换素材' })).toBeInTheDocument();
  });
});

describe('node prompt bar: no floating camera chip, no native scrollbar control', () => {
  const bar = (node: WorkflowNodeData, nodes: WorkflowNodeData[] = [node], connections: WorkflowProject['connections'] = []) => render(
    <WorkflowNodePromptBar node={node} nodes={nodes} connections={connections} t={t} theme="dark" language="zho" userApiKeys={[]} dynamicModelOptions={{ text: [], image: [], video: [] }} onChange={vi.fn()} onRun={vi.fn()} />,
  );

  it('image / logo node: no 「电影镜头 · 3D 视角」 chip and no director strip above the bar', () => {
    bar(logo());
    expect(screen.queryByTestId('wf-camera-control-trigger')).toBeNull();
    expect(screen.queryByTestId('wf-prompt-director-strip')).toBeNull();
    expect(screen.queryByText(/电影镜头/)).toBeNull();
  });

  it('video node: 镜头 + 草稿 live in the options row next to 参数 (same button style), not in a strip above the editor', () => {
    const video = createWorkflowNode('v', 'video', { x: 0, y: 0 }, { prompt: '示例：奶蛙眨眼', config: { mode: 'video' } });
    bar(video);
    const camera = screen.getByTestId('wf-camera-control-trigger');
    expect(camera).toHaveAttribute('aria-haspopup', 'dialog');
    expect(screen.queryByTestId('wf-prompt-director-strip')).toBeNull();
    const params = screen.getByTitle('生成参数');
    expect(params.parentElement).toBe(camera.parentElement);
    expect(camera.className).toContain('rounded-lg');
    expect(screen.getByTestId('wf-video-draft-toggle').parentElement).toBe(params.parentElement);
    fireEvent.click(camera);
    expect(camera).toHaveAttribute('aria-expanded', 'true');
  });

  it('reference thumbnails row clips vertically (no ▲●▼ native scrollbar at default height)', () => {
    const photo = createWorkflowNode('photo', 'image', { x: -400, y: 0 }, { href: PNG, status: 'success' });
    bar(logo(), [photo, logo()], [{ id: 'c', fromNodeId: 'photo', toNodeId: 'logo' }]);
    const row = screen.getByTestId('prompt-image-refs');
    expect(row.className).toContain('overflow-y-hidden');
    expect(row.className).not.toContain('overflow-y-visible');
    expect(css).toMatch(/\.prompt-image-refs \{[^}]*overflow-y: hidden[^}]*scrollbar-width: thin/);
  });
});
