import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const read = (path: string) => readFileSync(path, 'utf8');
const tail = () => {
  const css = read('styles/workflow.css');
  return strip(css.slice(css.indexOf('/* ── Craft · 画布')));
};

// Craft §17 on the canvas (2026-12-03): the work is the focus; tools are quiet and appear when needed.
describe('canvas craft', () => {
  it('toolbars are tools material with concentric radii (14 − 4) and a fill-only active state', () => {
    const css = tail();
    expect(css).toMatch(/\.workflow-quick-toggles \{[^}]*border-radius: var\(--craft-r-md\);[^}]*padding: var\(--craft-s-1\);[^}]*background: var\(--craft-tools-bg\)/);
    expect(css).toMatch(/\.workflow-quick-toggle \{[^}]*border-radius: calc\(var\(--craft-r-md\) - var\(--craft-s-1\)\)/);
    expect(css).toMatch(/\.workflow-quick-toggle\.is-active \{[^}]*border-color: transparent;[^}]*background: var\(--craft-selected\);[^}]*box-shadow: none;/);
  });

  it('resize handles stay hidden at rest (TapNow v2: only on the corner itself / focus); the node toolbar settles in 80ms (TapNow ≈66ms)', () => {
    const css = tail();
    expect(css).toMatch(/\.workflow-node \.workflow-resize \{[^}]*opacity: 0;/);
    expect(css).toMatch(/\.workflow-node\.is-selected \.workflow-resize,[^{]*\{ opacity: 1; transform: none; \}/);
    expect(css).toMatch(/\.workflow-editor \.workflow-node \.workflow-resize:hover, \.workflow-editor \.workflow-node \.workflow-resize:focus-visible \{ opacity: 1; transform: none; \}/);
    expect(css).toMatch(/animation: craft-toolbar-rise 80ms var\(--craft-ease-out\) both/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\)[\s\S]*\.workflow-node-toolbar-glass\.workflow-node-toolbar-glass \{ animation: none; \}/);
  });

  it('the preferences island is an icon-only rounded rectangle on tools material, never a pill', () => {
    const css = tail();
    expect(css).toMatch(/\.tn-top-right-island \{[^}]*border-radius: var\(--craft-r-md\);[^}]*background: var\(--craft-tools-bg\)/);
    expect(css).toMatch(/\.tn-top-right-island__btn \{[^}]*border-radius: calc\(var\(--craft-r-md\) - var\(--craft-s-1\)\)/);
    expect(css).toMatch(/\.tn-top-right-island__label \{ position: absolute; width: 1px;/);
  });

  it('the drawer empty state is quiet: no detached status line, suggestions are plain text rows', () => {
    const css = tail();
    expect(css).toMatch(/\.agent-conversation:not\(\.agent-conversation--page\) \.workflow-agent__empty \{ display: none; \}/);
    expect(css).toMatch(/\.agent-empty__row > svg:last-child \{ display: none; \}/);
    expect(strip(read('styles/ambientGlass.css'))).toMatch(/--amb-p2: transparent;/);
  });

  it('the onboarding guide never covers existing work and yields to the drawer', () => {
    const wf = read('components/workflow/InfiniteWorkflow.tsx');
    expect(wf).toMatch(/const hasMedia = project\.nodes\.some\(node => node\.type === 'image' \|\| node\.type === 'video'\);/);
    expect(wf).toMatch(/!hasMedia\s*&& \(project\.nodes\.length === 0/);
    expect(read('components/workflow/NaiFamilyHudOverlay.tsx')).toMatch(/guide\?\.visible && !hubOpen &&/);
  });
});
