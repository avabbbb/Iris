// 新手示例「用奶蛙做一个 LOGO」守卫（2026-12-04）：同一套奶家人向导 / 进度 / 奶蛙在场 / 等你确认 / 斜叠多结果，
// 全程脚本回放（预先做好的结果，不调用模型），每个节点与结果都标「示例」，最后设为项目封面。
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { latestProjectMedia } from '../components/home/homeModel';
import { migrateWorkflowProject } from '../components/workflow/migrations';
import { nodeAlternates, usesAlternateStack } from '../components/workflow/batchAlternates';
import type { ChoreographyHostCallbacks } from '../components/workflow/naiFamilyOnboardingChoreographer';
import {
  SAMPLE_LOGO_AGENT_ID,
  SAMPLE_LOGO_TIMING,
  advanceSampleLogoTutorial,
  armSampleLogoTutorial,
  isSampleLogoCanvas,
  noteSampleLogoNodes,
  resetSampleLogoTutorial,
  sampleLogoTutorialStep,
} from '../components/workflow/naiFamilySampleLogoTrack';
import { NaiFamilyHudOverlay } from '../components/workflow/NaiFamilyHudOverlay';
import { SAMPLE_LOGO_FACES, buildSampleCanvasSeed, sampleLogoMarkFile } from '../components/workflow/templates';
import { DEFAULT_IMAGE_FILTERS } from '../types';
import type { WorkflowDocumentOperation, WorkflowNode } from '../components/workflow/types';
import { useNaiFamilyChoreographyStore } from '../stores/useNaiFamilyChoreographyStore';
import { runNaiwaApproval, useNaiwaPresenceStore } from '../stores/useNaiwaPresenceStore';

const root = join(__dirname, '..');

/** 用户给的三张奶蛙原画（黑线白底，2000×2000 原图缩到 768 的 webp）的 sha256：教程只用这三张，换了就要用户点头。 */
const SUPPLIED_MARK_SHA256: Record<string, string> = {
  neutral: 'f4d7d9103b292d89f5232810a93cc299b541a345b6548b6912c473b03faa0f23',
  thinking: '8e84ffae31e5a84707626714457e25449237163351648146ddedbf440d59d85d',
  laughing: '47eb0558e4d7b5db1bf3ef3416ac4dc369f506bdc0990882f64a231393ef60bd',
};

function makeHost(initial: WorkflowNode[]) {
  let nodes = initial.map(node => ({ ...node, metadata: { ...node.metadata } }));
  const connections: Array<{ from: string; to: string }> = [];
  const applyOps = vi.fn((ops: WorkflowDocumentOperation[]) => {
    for (const op of ops) {
      if (op.type === 'add_node') nodes = [...nodes, op.node];
      else if (op.type === 'connect_nodes') connections.push({ from: op.fromNodeId, to: op.toNodeId });
      else if (op.type === 'update_node') nodes = nodes.map(node => (node.id === op.id ? { ...node, ...(op.patch || {}), metadata: { ...node.metadata, ...(op.metadata || {}) } } : node));
    }
    return true;
  });
  const host: ChoreographyHostCallbacks = {
    language: 'zho',
    getNodes: () => nodes,
    applyOps,
    selectNodes: vi.fn(),
    focusBounds: vi.fn(),
    focusNode: vi.fn(),
    askAgentAt: vi.fn(),
    discussWithAgent: vi.fn(),
    pickOwnImageFile: vi.fn(),
    setNotice: vi.fn(),
    collapseAlternates: vi.fn(),
  };
  return { host, nodes: () => nodes, setNodes: (next: WorkflowNode[]) => { nodes = next; }, connections, applyOps };
}

beforeEach(() => {
  vi.useFakeTimers();
  useNaiFamilyChoreographyStore.getState().setProjectScope('sample-p');
});
afterEach(() => {
  resetSampleLogoTutorial();
  useNaiFamilyChoreographyStore.setState({ projectId: null });
  useNaiFamilyChoreographyStore.getState().resetVisuals();
  vi.useRealTimers();
});

describe('新手示例 · 用奶蛙做一个 LOGO', () => {
  it('ships the user’s own photo and exactly their three supplied marks (no inverted / dark copies)', () => {
    const dir = join(root, 'public/assets/samples/naiwa-logo');
    expect(existsSync(join(dir, 'photo.webp'))).toBe(true);
    for (const face of SAMPLE_LOGO_FACES) {
      const file = sampleLogoMarkFile(face);
      expect(file, face).toBe(`mark-${face}.webp`);
      expect(createHash('sha256').update(readFileSync(join(dir, file))).digest('hex'), face).toBe(SUPPLIED_MARK_SHA256[face]);
    }
    expect(readdirSync(dir).sort()).toEqual(['mark-laughing.webp', 'mark-neutral.webp', 'mark-thinking.webp', 'photo.webp']);
  });

  it('runs upload → ask → thinking/working → 等你确认 → three results in the AlternatesStack → pick → project cover (the original mark), all labelled 示例', () => {
    const seed = buildSampleCanvasSeed('zho');
    expect(isSampleLogoCanvas(seed.nodes)).toBe(true);
    const h = makeHost(seed.nodes);
    render(<NaiFamilyHudOverlay projectId="sample-p" nodes={[]} language="zho" onAction={action => { if (action === 'sample-logo:next') advanceSampleLogoTutorial(h.host); }} />);

    act(() => { armSampleLogoTutorial(h.host, 'sample-p'); });
    expect(sampleLogoTutorialStep()).toBe('upload');
    // 第 1 步的标题和后面每一步同一个格式「第 N 步 · …」；示例名放在正文里。
    expect(screen.getByTestId('naifamily-guide-bubble').querySelector('.nf-guide-bubble__title')).toHaveTextContent(/^第 1 步 · 上传照片$/);
    expect(screen.getByTestId('naifamily-guide-bubble')).toHaveTextContent('示例「用奶蛙做一个 LOGO」');
    const titles: string[] = [];
    const unsubscribe = useNaiFamilyChoreographyStore.subscribe(state => { if (state.guide?.title && titles.at(-1) !== state.guide.title) titles.push(state.guide.title); });
    expect(screen.getByTestId('naifamily-guide-primary')).toHaveTextContent('Tab');
    expect(screen.getByTestId('naifamily-progress-pill')).toHaveTextContent('上传照片');

    fireEvent.click(screen.getByTestId('naifamily-guide-primary'));
    expect(sampleLogoTutorialStep()).toBe('ask');
    expect(screen.getByTestId('naifamily-guide-quote')).toHaveTextContent('把奶蛙做成极简黑白 logo');

    fireEvent.click(screen.getByTestId('naifamily-guide-primary'));
    expect(sampleLogoTutorialStep()).toBe('working');
    expect(useNaiwaPresenceStore.getState().agents[SAMPLE_LOGO_AGENT_ID]?.state).toBe('thinking');
    expect(screen.queryByTestId('naifamily-guide-primary')).toBeNull(); // 在做的时候没有按钮

    act(() => { vi.advanceTimersByTime(SAMPLE_LOGO_TIMING.think); });
    const logo = h.nodes().find(node => node.metadata.sampleRole === 'naiwa-logo:logo')!;
    expect(logo.title).toBe('示例 · 奶蛙 logo');
    expect(logo.metadata.href).toBeUndefined();
    expect(h.connections).toContainEqual({ from: seed.nodes[0].id, to: logo.id });
    expect(useNaiwaPresenceStore.getState().agents[SAMPLE_LOGO_AGENT_ID]?.target).toEqual({ nodeId: logo.id });

    act(() => { vi.advanceTimersByTime(SAMPLE_LOGO_TIMING.work + 600); });
    expect(sampleLogoTutorialStep()).toBe('approval');
    const waiting = useNaiwaPresenceStore.getState().agents[SAMPLE_LOGO_AGENT_ID]!;
    expect(waiting.state).toBe('approval');
    expect(waiting.approval?.detail).toMatch(/示例.*不调用模型、不花钱/);
    expect(waiting.approval!.detail!.length).toBeLessThanOrEqual(16); // 一行说完
    // 「改一下」/「先不」只说明，不往前走；「确认」才出结果。
    act(() => { runNaiwaApproval(SAMPLE_LOGO_AGENT_ID, 'revise'); runNaiwaApproval(SAMPLE_LOGO_AGENT_ID, 'decline'); });
    expect(sampleLogoTutorialStep()).toBe('approval');
    act(() => { expect(runNaiwaApproval(SAMPLE_LOGO_AGENT_ID, 'confirm')).toBe(true); });
    act(() => { vi.advanceTimersByTime(SAMPLE_LOGO_TIMING.finish); });

    expect(sampleLogoTutorialStep()).toBe('pick');
    const filled = h.nodes().find(node => node.id === logo.id)!;
    expect(filled.metadata.href).toMatch(/mark-neutral\.webp$/);
    expect(usesAlternateStack(filled)).toBe(true);
    expect(nodeAlternates(filled).map(item => item.metadata.href?.match(/mark-(\w+)\.webp/)?.[1])).toEqual(['thinking', 'laughing']);
    expect(nodeAlternates(filled).every(item => item.title?.startsWith('示例'))).toBe(true);

    // 在斜叠卡里「设为首图」= 换了 mediaVariantId 与媒体：当作选定，直接进入「封面 / 导出」（没有编辑步骤）。
    const thinking = nodeAlternates(filled)[0];
    h.setNodes(h.nodes().map(node => (node.id === logo.id ? { ...node, metadata: { ...node.metadata, ...thinking.metadata, mediaVariantId: thinking.id } } : node)));
    act(() => { noteSampleLogoNodes(h.host, h.nodes()); });
    expect(sampleLogoTutorialStep()).toBe('finish');
    // 没有多出来的节点、没有任何调色：画布上仍然只有照片 + logo，logo 就是用户给的原画。
    expect(h.nodes()).toHaveLength(2);
    expect(h.nodes().some(node => node.metadata.sampleRole === 'naiwa-logo:dark')).toBe(false);
    const edited = h.nodes().find(node => node.id === logo.id)!;
    expect(edited.metadata.href).toMatch(/mark-thinking\.webp$/);
    // 向导从不替你选中节点（不弹提示词条压住向导卡）；选定后斜叠卡收起；每次移视图都限定 70%–100%。
    expect(vi.mocked(h.host.selectNodes).mock.calls.every(([ids]) => ids.length === 0)).toBe(true);
    expect(h.host.collapseAlternates).toHaveBeenCalledWith(logo.id);
    expect(vi.mocked(h.host.focusBounds).mock.calls.length).toBeGreaterThanOrEqual(3);
    for (const [, zoom] of vi.mocked(h.host.focusBounds).mock.calls) expect(zoom).toEqual({ min: 0.7, max: 1 });
    // 取景只框节点本身：照片 → logo 两张 + 一个间距，70% 时放得进 1440 宽下图层栏与对话面板之间（≈790px）并两边各留 24px。
    const last = vi.mocked(h.host.focusBounds).mock.calls.at(-1)![0];
    expect(last.x).toBe(seed.nodes[0].position.x);
    expect(last.x + last.width).toBe(edited.position.x + edited.width);
    expect(last.width * 0.7).toBeLessThanOrEqual(790 - 2 * 24);
    expect(screen.getByTestId('naifamily-guide-bubble').querySelector('.nf-guide-bubble__title')).toHaveTextContent('第 5 步 · 设为项目封面 / 导出');
    expect(screen.getByTestId('naifamily-guide-bubble')).not.toHaveTextContent(/反相|深色底|调色/);
    expect(screen.getByTestId('naifamily-progress-pill')).not.toHaveTextContent('深色');
    expect(screen.getByTestId('naifamily-guide-secondary')).toHaveTextContent('导出');

    fireEvent.click(screen.getByTestId('naifamily-guide-primary'));
    expect(sampleLogoTutorialStep()).toBe('done');
    expect(h.nodes().find(node => node.id === logo.id)?.metadata.projectCover).toBe(true); // 封面 = 选定的那张原画
    const cover = latestProjectMedia({ nodes: h.nodes() })!;
    expect(cover).toMatchObject({ fit: 'contain', href: expect.stringMatching(/mark-thinking\.webp$/) });
    expect(cover.filters).toBeUndefined();
    // 守卫（2026-12-04 用户「好恐怖」）：示例节点和备选上从来没有调色参数，反相恒为 0。
    for (const node of h.nodes()) {
      expect(node.metadata.filters, node.title).toBeUndefined();
      for (const alt of nodeAlternates(node)) expect(alt.metadata.filters, alt.title).toBeUndefined();
    }
    expect(h.applyOps.mock.calls.flat(2).some(op => JSON.stringify(op).includes('"filters"') || JSON.stringify(op).includes('invert'))).toBe(false);
    expect(h.nodes().every(node => node.title.startsWith('示例'))).toBe(true);
    unsubscribe();
    // 每一步（包括「在做」的过渡）都是「第 N 步 · …」，N 和进度条一致；只有收尾的「做好了」不编号。
    expect(titles.slice(0, -1).every(title => /^第 [1-5] 步 · /.test(title))).toBe(true);
    expect(titles.some(title => /调色|深色|反相/.test(title))).toBe(false);
    expect(titles).toContain('第 3 步 · 奶蛙在出图（示例）');
    expect(titles.at(-1)).toMatch(/^做好了/);
  });

  it('reopening a finished sample canvas lands on the last step instead of replaying', () => {
    const seed = buildSampleCanvasSeed('zho');
    const h = makeHost(seed.nodes);
    armSampleLogoTutorial(h.host, 'sample-p');
    advanceSampleLogoTutorial(h.host);
    advanceSampleLogoTutorial(h.host);
    vi.advanceTimersByTime(SAMPLE_LOGO_TIMING.think + SAMPLE_LOGO_TIMING.work);
    runNaiwaApproval(SAMPLE_LOGO_AGENT_ID, 'confirm');
    vi.advanceTimersByTime(SAMPLE_LOGO_TIMING.finish);
    advanceSampleLogoTutorial(h.host); // 就用这张 → 封面 / 导出
    expect(sampleLogoTutorialStep()).toBe('finish');
    resetSampleLogoTutorial();
    armSampleLogoTutorial(h.host, 'sample-p');
    expect(sampleLogoTutorialStep()).toBe('pick'); // 还没设封面：回到三选一
    advanceSampleLogoTutorial(h.host);
    advanceSampleLogoTutorial(h.host);
    resetSampleLogoTutorial();
    armSampleLogoTutorial(h.host, 'sample-p');
    expect(sampleLogoTutorialStep()).toBe('done');
    expect(useNaiwaPresenceStore.getState().agents[SAMPLE_LOGO_AGENT_ID]).toBeUndefined();
  });

  it('migrates persisted sample state from earlier versions: no 反相 filters, no dark-ground node, cover back on the original mark', () => {
    const seed = buildSampleCanvasSeed('zho');
    const photo = seed.nodes[0];
    const mark = (face: string) => `assets/samples/naiwa-logo/mark-${face}.webp`;
    const logo = { ...photo, id: 'logo', title: '示例 · 奶蛙 logo', metadata: { href: mark('thinking'), status: 'success', sampleRole: 'naiwa-logo:logo', filters: { invert: 100 }, alternates: [{ id: 'alt', type: 'image', title: '示例', width: 280, height: 280, metadata: { href: mark('laughing'), filters: { invert: 100 } } }] } };
    const dark = { ...photo, id: 'dark', title: '示例 · 深色背景版', metadata: { href: mark('thinking-dark'), status: 'success', sampleRole: 'naiwa-logo:dark', projectCover: true } };
    const mine = { ...photo, id: 'mine', title: '我的图', metadata: { href: 'x.png', status: 'success', filters: { invert: 100 } } };
    const project = migrateWorkflowProject({ id: 'p', title: '示例 · 用奶蛙做一个 LOGO', nodes: [photo, logo, dark, mine], connections: [{ id: 'c1', fromNodeId: photo.id, toNodeId: 'logo' }, { id: 'c2', fromNodeId: 'logo', toNodeId: 'dark' }], selectedNodeIds: ['dark'] });
    expect(project.nodes.map(node => node.id)).toEqual([photo.id, 'logo', 'mine']);
    expect(project.connections.map(connection => connection.id)).toEqual(['c1']);
    expect(project.selectedNodeIds).toEqual([]);
    const migrated = project.nodes.find(node => node.id === 'logo')!;
    expect(migrated.metadata.filters).toBeUndefined();
    expect(nodeAlternates(migrated).every(alt => alt.metadata.filters === undefined)).toBe(true);
    expect(migrated.metadata.projectCover).toBe(true);
    expect(project.nodes.find(node => node.id === 'mine')!.metadata.filters).toEqual({ invert: 100 }); // 用户自己的调色不碰
    const cover = latestProjectMedia(project)!;
    expect(cover.href).toMatch(/mark-thinking\.webp$/);
    expect(cover.filters).toBeUndefined();
    expect(migrateWorkflowProject(project)).toEqual(project); // 幂等
  });

  it('Home sample tile shows the original marks; the 反相 slider stays in 图片调色 but defaults to 0 and is not wired into the tutorial', () => {
    const home = readFileSync(join(root, 'components/home/ProjectHome.tsx'), 'utf8');
    expect(home).toMatch(/sampleLogoAssetHref\(sampleLogoMarkFile\(face\)\)/);
    expect(readFileSync(join(root, 'components/workflow/templates.ts'), 'utf8')).not.toMatch(/-dark/);
    expect(DEFAULT_IMAGE_FILTERS.invert ?? 0).toBe(0);
    const track = readFileSync(join(root, 'components/workflow/naiFamilySampleLogoTrack.ts'), 'utf8');
    expect(track).not.toMatch(/invert|filters|imageFilters|applyDarkGround|'edit'/);
    expect(readFileSync(join(root, 'components/workflow/naiFamilyOnboardingChoreographer.ts'), 'utf8')).not.toMatch(/imageFilters/);
  });

  it('is scripted: no model / agent run / network calls in the track; reuses the shared guide, presence and alternates machinery', () => {
    const track = readFileSync(join(root, 'components/workflow/naiFamilySampleLogoTrack.ts'), 'utf8');
    expect(track).not.toMatch(/\bfetch\(|runAgent|requestGeneration|providerCall|runWorkflowNode/);
    expect(track).toMatch(/useNaiFamilyChoreographyStore/);
    expect(track).toMatch(/useNaiwaPresenceStore/);
    expect(track).toMatch(/alternates/);
    const workflow = readFileSync(join(root, 'components/workflow/InfiniteWorkflow.tsx'), 'utf8');
    expect(workflow).toMatch(/isSampleLogoCanvas\(project\.nodes\)/);
    expect(workflow).toMatch(/const seed = buildSampleCanvasSeed\(language\)/); // 空画布「打开示例」与首页同一份示例
  });

  it('the pending result node says 示例 · 等奶蛙出图 (no upload CTA), legibly at the tutorial’s 70% framing', () => {
    const node = readFileSync(join(root, 'components/workflow/WorkflowNode.tsx'), 'utf8');
    expect(node).toMatch(/sampleRole === 'naiwa-logo:logo'[\s\S]{0,200}workflow-node__empty is-pending[\s\S]{0,120}示例 · 等奶蛙出图/);
    const css = readFileSync(join(root, 'styles/glass.css'), 'utf8');
    expect(Number(css.match(/\.workflow-node__empty\.is-pending \{ font-size: (\d+)px/)?.[1])).toBeGreaterThanOrEqual(14);
    // 进度胶囊在顶栏下方
    expect(readFileSync(join(root, 'styles/naiwaSprite.css'), 'utf8')).toMatch(/\.nf-progress-pill \{[^}]*top: calc\(var\(--topbar-h, 48px\) \+ 8px\)/);
  });

  it('frames with a 24px gap from docked panels, never shows 「还原缩放」 for tutorial moves, and never asks for an API key during the sample', () => {
    const workflow = readFileSync(join(root, 'components/workflow/InfiniteWorkflow.tsx'), 'utf8');
    expect(workflow).toMatch(/const FOCUS_DOCK_GAP = 24;/);
    expect(workflow).toMatch(/rect\.width - insetRight - FOCUS_DOCK_GAP/);
    expect(workflow).toMatch(/focusBounds: \(box, zoom\) => focusBounds\([^)]*zoom, \{ quiet: true \}\)/);
    expect(workflow).toMatch(/const showBadge = !options\?\.quiet;/);
    expect(workflow).toMatch(/prefers-reduced-motion: reduce\)'\)\.matches\) \{\s*focusAnimRef\.current = null;\s*patchProject\(\{ viewport: \{ x: targetX, y: targetY, k: targetK \} \}\)/);
    // 规格写进 docs/design，并从 DESIGN §16.5 链过去。
    expect(readFileSync(join(root, 'docs/design/tutorial-spec.md'), 'utf8')).toMatch(/第 N 步[\s\S]*24px[\s\S]*不花钱[\s\S]*减弱动效[\s\S]*键盘/);
    expect(readFileSync(join(root, 'docs/design/DESIGN.md'), 'utf8')).toMatch(/\[tutorial-spec\.md\]\(\.\/tutorial-spec\.md\)/);
    const panel = readFileSync(join(root, 'components/agent/IrisAgentPanel.tsx'), 'utf8');
    expect(panel).toMatch(/hideKeyPrompt = sampleTutorialRunning && setupBlocker === 'credential' && conversationEmpty && isSampleLogoCanvas\(project\.nodes\)/);
    expect(panel).toMatch(/\{setupBlocker && !hideKeyPrompt && \(/);
  });

  it('sample node titles stay legible at the 70% framing (≥11px on screen) in body colour', () => {
    const node = readFileSync(join(root, 'components/workflow/WorkflowNode.tsx'), 'utf8');
    expect(node).toMatch(/node\.metadata\.sampleRole \? ' is-sample' : ''/);
    const css = readFileSync(join(root, 'styles/workflow.css'), 'utf8');
    const rule = css.match(/\.workflow-node\.is-sample \.workflow-node__title \{([^}]*)\}/)?.[1] || '';
    expect(Number(rule.match(/font-size:(\d+)px/)?.[1]) * 0.7).toBeGreaterThanOrEqual(11);
    expect(rule).toMatch(/color:var\(--wf-text\)/);
  });

  it('the sample prompt is a plain line of text in the guide card: no inner box, no mint bar, no 「」 marks (user 2026-12-10)', () => {
    const store = useNaiFamilyChoreographyStore.getState();
    render(<NaiFamilyHudOverlay projectId="sample-p" nodes={[]} language="zho" onAction={() => {}} />);
    act(() => { store.setGuide({ visible: true, step: 2, totalSteps: 5, actorCharacter: 'naiwa', actorState: 'think', title: '第 3 步 · 奶蛙在出图（示例）', body: '你确认了', quote: '把奶蛙做成极简黑白 logo' }); });
    const quote = screen.getByTestId('naifamily-guide-quote');
    expect(quote.textContent).toBe('“把奶蛙做成极简黑白 logo”');
    expect(quote.children).toHaveLength(0);
    const css = readFileSync(join(root, 'styles/naiwaSprite.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = css.match(/\.nf-guide-bubble__quote\s*\{([^}]*)\}/)![1];
    expect(rule).toMatch(/padding:\s*0;/);
    expect(rule).toMatch(/border:\s*0;/);
    expect(rule).toMatch(/background:\s*none;/);
    expect(rule).toMatch(/box-shadow:\s*none;/);
    expect(rule).not.toMatch(/--isl-mint|border-radius|inset/);
  });

  it('keyboard: when the last step no longer takes Tab, focus lands on its button; closing the guide returns focus to the canvas', () => {
    const editor = document.createElement('div');
    editor.tabIndex = -1;
    editor.setAttribute('data-testid', 'workflow-editor');
    document.body.appendChild(editor);
    const store = useNaiFamilyChoreographyStore.getState();
    render(<NaiFamilyHudOverlay projectId="sample-p" nodes={[]} language="zho" onAction={() => {}} />);
    act(() => { store.setGuide({ visible: true, step: 4, totalSteps: 5, actorCharacter: 'naiwa', actorState: 'present', title: '第 5 步', body: '', tabHint: 'Tab', primaryLabel: '设为项目封面', primaryActionId: 'sample-logo:next' }); });
    expect(document.activeElement).toBe(document.body);
    act(() => { store.setGuide({ visible: true, step: 5, totalSteps: 5, actorCharacter: 'naiwa', actorState: 'done', title: '做好了', body: '', primaryLabel: '导入我的照片', primaryActionId: 'onboarding-pick-image', secondaryLabel: '关闭', secondaryActionId: 'dismiss-guide' }); });
    expect(document.activeElement).toBe(screen.getByTestId('naifamily-guide-primary'));
    (document.activeElement as HTMLElement).blur();
    act(() => { store.setGuide(null); });
    expect(document.activeElement).toBe(editor);
    editor.remove();
  });
});
