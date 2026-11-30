// Cut 页懒加载：App 不再引用 CutPage（2026-12-01 顶栏去掉 Cut，文件保留不挂载）；CutPage 只渲染故事版，不引用编辑器 / mediabunny，
// 不显示子页切换条，也不再出现编辑器的 WebCodecs 提示（编辑器文件保留但不挂载）。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { editorLoaded } = vi.hoisted(() => ({ editorLoaded: vi.fn() }));
vi.mock('../components/cut/CutEditor', () => {
  editorLoaded();
  return { default: () => <div data-testid="mock-cut-editor">editor</div> };
});
vi.mock('../components/reverse/IrisStoryboardPage', () => ({
  IrisStoryboardPage: () => <div data-testid="mock-storyboard">storyboard</div>,
}));

const root = resolve(__dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const staticImports = (source: string) => [...source.matchAll(/^import\s[^;]*?from\s+['"]([^'"]+)['"]/gms)].map(match => match[1]);

const webCodecs = ['VideoDecoder', 'VideoEncoder', 'AudioDecoder', 'AudioEncoder', 'VideoFrame', 'OffscreenCanvas', 'OfflineAudioContext'] as const;

afterEach(() => {
  for (const name of webCodecs) delete (globalThis as Record<string, unknown>)[name];
  sessionStorage.clear();
});

describe('Cut lazy loading', () => {
  it('App does not reach the Cut page at all (no top-nav entry since 2026-12-01; files kept unmounted)', () => {
    const app = read('App.tsx');
    expect(staticImports(app).some(path => path.includes('components/cut'))).toBe(false);
    expect(app).not.toMatch(/components\/cut\/CutPage/);
  });

  it('CutPage has no static import of the editor or mediabunny', () => {
    const imports = staticImports(read('components/cut/CutPage.tsx'));
    expect(imports.filter(path => /mediabunny|CutEditor|mediaEngine|player/.test(path))).toEqual([]);
  });

  it('only the editor module imports mediabunny', () => {
    for (const file of ['services/cut/timeline.ts', 'services/cut/render.ts', 'services/cut/support.ts', 'services/cut/canvasMedia.ts', 'services/cut/player.ts', 'services/cut/cutStore.ts', 'services/cut/agentTools.ts', 'services/cut/agentOps.ts', 'services/cut/runtime.ts', 'services/cut/subtitles.ts', 'services/cut/shortcuts.ts', 'services/cut/actions.ts', 'services/cut/fonts.ts']) {
      expect(read(file)).not.toMatch(/from 'mediabunny'/);
    }
    expect(read('services/cut/mediaEngine.ts')).toMatch(/from 'mediabunny'/);
  });

  it('the agent kernel only statically pulls the light Cut tool shell (schemas), not the store or implementation', () => {
    const shell = staticImports(read('services/cut/agentTools.ts'));
    expect(shell.filter(path => path.startsWith('.'))).toEqual([]);
    expect(read('services/cut/agentTools.ts')).toMatch(/import\('\.\/agentToolsImpl'\)/);
    expect(staticImports(read('services/browserAgentKernel.ts'))).toContain('./cut/agentTools');
  });

  it('renders only the storyboard: no sub-tab strip and the editor chunk is never requested', async () => {
    for (const name of webCodecs) (globalThis as Record<string, unknown>)[name] = function stub() { /* */ };
    const { CutPage } = await import('../components/cut/CutPage');
    render(<CutPage language="en" project={null} onCreateProject={() => 'p'} onFocusNode={() => undefined} chat={null} />);
    expect(await screen.findByTestId('mock-storyboard')).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByTestId('cut-subtab-editor')).toBeNull();
    expect(screen.queryByTestId('cut-subtab-storyboard')).toBeNull();
    expect(screen.queryByTestId('mock-cut-editor')).toBeNull();
    expect(editorLoaded).not.toHaveBeenCalled();
  });

  it('ignores a stored editor sub-view and shows no WebCodecs notice', async () => {
    sessionStorage.setItem('iris.cut.subview', 'editor');
    const { CutPage } = await import('../components/cut/CutPage');
    render(<CutPage language="en" project={null} onCreateProject={() => 'p'} onFocusNode={() => undefined} chat={null} />);
    expect(await screen.findByTestId('mock-storyboard')).toBeTruthy();
    expect(screen.queryByTestId('cut-unsupported')).toBeNull();
    expect(screen.queryByTestId('mock-cut-editor')).toBeNull();
    expect(editorLoaded).not.toHaveBeenCalled();
  });

  it('CutPage source no longer mounts the editor or the 剪辑 tab', () => {
    const source = read('components/cut/CutPage.tsx');
    expect(source).not.toMatch(/CutEditor|'剪辑'|cut-subtab|SUB_VIEW_KEY/);
  });
});
