// 新手示例「用奶蛙做一个 LOGO」守卫（2026-12-04）：同一套奶家人向导 / 进度 / 奶蛙在场 / 等你确认 / 斜叠多结果，
// 全程脚本回放（预先做好的结果，不调用模型），每个节点与结果都标「示例」，最后设为项目封面。
import { act, fireEvent, render, screen } from '@testing-library/react';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { latestProjectMedia } from '../components/home/homeModel';
import { nodeAlternates, usesAlternateStack } from '../components/workflow/batchAlternates';
import type { ChoreographyHostCallbacks } from '../components/workflow/naiFamilyOnboardingChoreographer';
import {
  SAMPLE_LOGO_AGENT_ID,
  SAMPLE_LOGO_EDIT_TIMING,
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
import type { WorkflowDocumentOperation, WorkflowNode } from '../components/workflow/types';
import { useNaiFamilyChoreographyStore } from '../stores/useNaiFamilyChoreographyStore';
import { runNaiwaApproval, useNaiwaPresenceStore } from '../stores/useNaiwaPresenceStore';

const root = join(__dirname, '..');

const EDIT_TOTAL = SAMPLE_LOGO_EDIT_TIMING.open + 4 * SAMPLE_LOGO_EDIT_TIMING.step + SAMPLE_LOGO_EDIT_TIMING.hold;

function makeHost(initial: WorkflowNode[], { editorAvailable = true } = {}) {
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
    // 素材编辑（图片调色）：像真画布一样，预览 / 应用都写 node.metadata.filters。
    imageFilters: {
      open: vi.fn(() => editorAvailable),
      preview: vi.fn(),
      confirm: vi.fn(filters => { editing.forEach(id => { nodes = nodes.map(node => (node.id === id ? { ...node, metadata: { ...node.metadata, filters } } : node)); }); }),
    },
  };
  const editing: string[] = [];
  vi.mocked(host.imageFilters!.open).mockImplementation(id => { editing.push(id); return editorAvailable; });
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
  it('ships the user’s own photo and three marks as sample assets', () => {
    expect(existsSync(join(root, 'public/assets/samples/naiwa-logo/photo.webp'))).toBe(true);
    for (const face of SAMPLE_LOGO_FACES) {
      expect(existsSync(join(root, 'public/assets/samples/naiwa-logo', sampleLogoMarkFile(face))), face).toBe(true);
    }
  });

  it('runs upload → ask → thinking/working → 等你确认 → three results in the AlternatesStack → pick → 素材编辑 dark ground in place → project cover, all labelled 示例', () => {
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

    // 在斜叠卡里「设为首图」= 换了 mediaVariantId 与媒体：当作选定，进入「素材编辑：换成深色底」。
    const thinking = nodeAlternates(filled)[0];
    h.setNodes(h.nodes().map(node => (node.id === logo.id ? { ...node, metadata: { ...node.metadata, ...thinking.metadata, mediaVariantId: thinking.id } } : node)));
    act(() => { noteSampleLogoNodes(h.host, h.nodes()); });
    expect(sampleLogoTutorialStep()).toBe('edit');
    expect(screen.getByTestId('naifamily-guide-bubble').querySelector('.nf-guide-bubble__title')).toHaveTextContent('第 5 步 · 素材编辑：换成深色底');
    expect(screen.getByTestId('naifamily-guide-bubble')).toHaveTextContent('「调色」');
    expect(screen.getByTestId('naifamily-guide-primary')).toHaveTextContent('打开调色');

    // 「打开调色」：打开 Iris 自带的图片调色（同一个工具条按钮背后的那个），「反相」一格一格拉到 100%，再应用——原地改这张 logo。
    fireEvent.click(screen.getByTestId('naifamily-guide-primary'));
    expect(sampleLogoTutorialStep()).toBe('editing');
    expect(h.host.imageFilters!.open).toHaveBeenCalledWith(logo.id);
    expect(screen.queryByTestId('naifamily-guide-primary')).toBeNull(); // 在调色的时候没有按钮
    act(() => { vi.advanceTimersByTime(EDIT_TOTAL); });
    expect(vi.mocked(h.host.imageFilters!.preview).mock.calls.map(([filters]) => filters.invert)).toEqual([25, 50, 75, 100]);
    expect(h.host.imageFilters!.confirm).toHaveBeenCalledWith({ invert: 100 });
    expect(sampleLogoTutorialStep()).toBe('finish');
    // 没有多出来的「生成」节点：画布上仍然只有照片 + logo，深色底是 logo 自己的调色参数（媒体不变）。
    expect(h.nodes()).toHaveLength(2);
    expect(h.nodes().some(node => node.metadata.sampleRole === 'naiwa-logo:dark')).toBe(false);
    const edited = h.nodes().find(node => node.id === logo.id)!;
    expect(edited.metadata.filters).toEqual({ invert: 100 });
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
    expect(screen.getByTestId('naifamily-guide-bubble').querySelector('.nf-guide-bubble__title')).toHaveTextContent('第 6 步 · 设为项目封面 / 导出');
    expect(screen.getByTestId('naifamily-guide-secondary')).toHaveTextContent('导出');

    fireEvent.click(screen.getByTestId('naifamily-guide-primary'));
    expect(sampleLogoTutorialStep()).toBe('done');
    expect(h.nodes().find(node => node.id === logo.id)?.metadata.projectCover).toBe(true); // 暗色界面：封面就是调成深色底的那张
    expect(latestProjectMedia({ nodes: h.nodes() })).toMatchObject({ fit: 'contain', href: expect.stringMatching(/mark-thinking\.webp$/), filters: { invert: 100 } });
    expect(h.nodes().every(node => node.title.startsWith('示例'))).toBe(true);
    unsubscribe();
    // 每一步（包括「在做」的过渡）都是「第 N 步 · …」，N 和进度条一致；只有收尾的「做好了」不编号。
    expect(titles.slice(0, -1).every(title => /^第 [1-6] 步 · /.test(title))).toBe(true);
    expect(titles).toContain('第 5 步 · 正在调色（示例）');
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
    advanceSampleLogoTutorial(h.host); // 就用这张 → 素材编辑
    resetSampleLogoTutorial();
    armSampleLogoTutorial(h.host, 'sample-p');
    expect(sampleLogoTutorialStep()).toBe('pick'); // 还没调成深色底：回到三选一
    advanceSampleLogoTutorial(h.host);
    advanceSampleLogoTutorial(h.host); // 打开调色
    vi.advanceTimersByTime(EDIT_TOTAL);
    resetSampleLogoTutorial();
    armSampleLogoTutorial(h.host, 'sample-p');
    expect(sampleLogoTutorialStep()).toBe('finish'); // 已经是深色底：停在封面这步
    advanceSampleLogoTutorial(h.host);
    resetSampleLogoTutorial();
    armSampleLogoTutorial(h.host, 'sample-p');
    expect(sampleLogoTutorialStep()).toBe('done');
    expect(useNaiwaPresenceStore.getState().agents[SAMPLE_LOGO_AGENT_ID]).toBeUndefined();
  });

  it('if the editor cannot open (another image tool is open) the same filters are written directly — still in place, still undoable', () => {
    const seed = buildSampleCanvasSeed('zho');
    const h = makeHost(seed.nodes, { editorAvailable: false });
    armSampleLogoTutorial(h.host, 'sample-p');
    advanceSampleLogoTutorial(h.host);
    advanceSampleLogoTutorial(h.host);
    vi.advanceTimersByTime(SAMPLE_LOGO_TIMING.think + SAMPLE_LOGO_TIMING.work);
    runNaiwaApproval(SAMPLE_LOGO_AGENT_ID, 'confirm');
    vi.advanceTimersByTime(SAMPLE_LOGO_TIMING.finish);
    advanceSampleLogoTutorial(h.host);
    advanceSampleLogoTutorial(h.host);
    expect(sampleLogoTutorialStep()).toBe('finish');
    const logo = h.nodes().find(node => node.metadata.sampleRole === 'naiwa-logo:logo')!;
    expect(logo.metadata.filters).toEqual({ invert: 100 });
    expect(h.applyOps).toHaveBeenCalledWith([{ type: 'update_node', id: logo.id, metadata: { filters: { invert: 100 } } }]);
  });

  it('素材编辑 = the image node’s existing 图片调色 (CSS filters on the node, Home cover included), now with 反相', () => {
    const panel = readFileSync(join(root, 'components/ImageFilterPanel.tsx'), 'utf8');
    expect(panel).toMatch(/key: 'invert',\s+label: '反相'/);
    expect(panel).toMatch(/invert\(\$\{/);
    expect(readFileSync(join(root, 'components/workflow/WorkflowNode.tsx'), 'utf8')).toMatch(/filter: buildCssFilter\(node\.metadata\.filters\)/);
    const home = readFileSync(join(root, 'components/home/ProjectHome.tsx'), 'utf8');
    expect(home).toMatch(/buildCssFilter\(media\.filters\)/);
    // filter 只挂在内层 <img> 上：外框（带卡片深色底的那层）不被反相成浅灰。
    expect(home).toMatch(/<span className=\{className\} data-fit=\{media\.fit\}[^>]*>\s*<img [^>]*filter \}\} \/>/);
    const workflow = readFileSync(join(root, 'components/workflow/InfiniteWorkflow.tsx'), 'utf8');
    expect(workflow).toMatch(/imageFilters: \{\s*open: nodeId => \{[\s\S]{0,120}openImageTool\('filter', nodeId\)/);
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
