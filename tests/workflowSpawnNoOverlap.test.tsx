import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { createWorkflowNode } from '../components/workflow/constants';
import { InfiniteWorkflow } from '../components/workflow/InfiniteWorkflow';
import { WorkflowGenerationCapabilitiesProvider } from '../components/workflow/WorkflowConfigPanel';
import { findFreeSpawnPosition } from '../components/workflow/agentSessionCard';
import type { WorkflowNode, WorkflowProject } from '../components/workflow/types';

// B1 (release readiness): after an upload resized 图片 1 (340×240 → 320×320, top-left moved by (+10,−40)),
// 添加节点 put 图片 2 almost exactly on top of it, because the spawn check only compared top-left corners within 30 px.
const overlaps = (a: WorkflowNode, b: WorkflowNode) =>
  a.position.x < b.position.x + b.width && a.position.x + a.width > b.position.x
  && a.position.y < b.position.y + b.height && a.position.y + a.height > b.position.y;

function resizedUploadNode(): WorkflowNode {
  // Viewport 1000×700 at k=1 → centre (500,350); default image spawn top-left is (330,240) 340×240.
  return { ...createWorkflowNode('uploaded', 'image', { x: 340, y: 200 }, { href: 'data:image/png;base64,AA==', mimeType: 'image/png', name: 'naiwa.jpg' }), width: 320, height: 320 };
}

const makeProject = (): WorkflowProject => ({
  id: 'spawn-project', title: 'Spawn', nodes: [resizedUploadNode()], connections: [], selectedNodeIds: [],
  viewport: { x: 0, y: 0, k: 1 }, backgroundMode: 'dots', agentSessions: [], activeAgentSessionId: null,
  createdAt: 'Thu 2026-12-10 8:00 AM (UTC+08:00)', updatedAt: 'Thu 2026-12-10 8:00 AM (UTC+08:00)',
});

function Harness() {
  const [project, setProject] = useState(makeProject);
  return (
    <WorkflowGenerationCapabilitiesProvider>
      <InfiniteWorkflow project={project} updateProject={patch => setProject(current => ({ ...current, ...patch }))} onRunNode={() => undefined} onOpenAgent={() => undefined} />
      <output data-testid="state" hidden>{JSON.stringify(project)}</output>
    </WorkflowGenerationCapabilitiesProvider>
  );
}
const state = (): WorkflowProject => JSON.parse(screen.getByTestId('state').textContent || '{}');

describe('new nodes do not spawn on top of existing ones (B1)', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 1000, bottom: 700, width: 1000, height: 700, toJSON: () => ({}),
    } as DOMRect);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { cb(performance.now() + 500); return 1; });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('添加节点 → 图片 lands clear of a node that was resized by an upload', async () => {
    render(<Harness />);
    for (const _ of [0, 1, 2]) {
      fireEvent.click(screen.getByRole('button', { name: '添加节点' }));
      fireEvent.click((await screen.findAllByRole('menuitem', { name: /图片/ }))[0]);
      await waitFor(() => expect(state().nodes.length).toBeGreaterThan(_ + 1));
    }
    const nodes = state().nodes;
    expect(nodes).toHaveLength(4);
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) expect(overlaps(nodes[i], nodes[j]), `${nodes[i].id} vs ${nodes[j].id}`).toBe(false);
    }
  });

  it('findFreeSpawnPosition keeps the centred spot when it is free and moves off a real bounding-box overlap', () => {
    expect(findFreeSpawnPosition([], { x: 500, y: 350 }, { width: 340, height: 240 })).toEqual({ x: 330, y: 230 });
    const existing = resizedUploadNode();
    const spot = findFreeSpawnPosition([existing], { x: 500, y: 350 }, { width: 340, height: 240 });
    const spawned = { ...existing, id: 'new', position: spot, width: 340, height: 240 };
    expect(overlaps(spawned, existing)).toBe(false);
    // stays near the viewport centre rather than being thrown far away
    expect(Math.hypot(spot.x - 330, spot.y - 230)).toBeLessThan(500);
  });
});
