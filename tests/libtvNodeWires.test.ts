// Guard: LibTV blend-map step 3 (2026-12-08). C12 — wires of the selected node glow mint (.is-lit via
// --isl-mint-line / --isl-mint-glow, no animation); handoff dotted lines are gone (see naiwaAgentSystem).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

describe('LibTV node wires (C12)', () => {
  it('selected nodes light their wires with mint tokens', () => {
    const css = read('styles/workflow.css');
    const rule = css.match(/\.workflow-connection\.is-lit\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain('var(--isl-mint-line)');
    expect(rule).toContain('var(--isl-mint-glow)');
    expect(rule).not.toMatch(/animation/);
  });
  it('WorkflowConnections marks wires of selectedNodeIds as is-lit and the canvas passes them', () => {
    expect(read('components/workflow/WorkflowConnections.tsx')).toMatch(/selectedNodeIds\?\.some[\s\S]*is-lit/);
    expect(read('components/workflow/InfiniteWorkflow.tsx')).toMatch(/selectedNodeIds=/);
  });
});
