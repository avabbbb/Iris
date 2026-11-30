import { describe, expect, it } from 'vitest';
import { createWorkflowNode } from '../components/workflow/constants';
import { formatStudioHostContextSummary } from '../components/workflow/hostLink';
import { analyzeShotsExposureRgba } from '../services/localImageProcessing';
import { toolApprovalFor } from '../services/agentToolPolicy';

function solidShot(r: number, g: number, b: number, width = 48, height = 36) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    data[o] = r;
    data[o + 1] = g;
    data[o + 2] = b;
    data[o + 3] = 255;
  }
  return { width, height, data };
}

describe('Studio Host Context & Multi-Shot Exposure Audit', () => {
  it('injects zero host prompt bloat when no Resolve/AE clips exist, and formats concise summary when linked', () => {
    const plain = createWorkflowNode('img-1', 'image', { x: 0, y: 0 });
    expect(formatStudioHostContextSummary({ nodes: [plain], connections: [] })).toBe('');

    const resolveClip = createWorkflowNode('res-1', 'video', { x: 0, y: 0 }, {
      name: 'Scene02_Take3',
      resourceLocator: {
        kind: 'creative-host',
        host: 'resolve',
        locator: { projectId: 'proj-1', timelineId: 'tl-1', timelineItemId: 'item-3' },
      },
    });
    resolveClip.title = 'Scene02_Take3';
    const aeLayer = createWorkflowNode('ae-1', 'image', { x: 400, y: 0 }, {
      name: 'Hero_Title_Comp',
      resourceLocator: {
        kind: 'creative-host',
        host: 'after-effects',
        locator: { documentId: 'comp-12', layerId: 4 },
      },
    });
    aeLayer.title = 'Hero_Title_Comp';

    const summary = formatStudioHostContextSummary({ nodes: [resolveClip, aeLayer], connections: [] });
    expect(summary).toContain('DaVinci Resolve');
    expect(summary).toContain('After Effects');
    expect(summary).toContain('Scene02_Take3');
    expect(summary).toContain('Hero_Title_Comp');
    expect(summary).toContain('iris_studio_host_context');
  });

  it('detects underexposed, overexposed, and white-balance shifted shots via deterministic Rec.709 math', () => {
    const report = analyzeShotsExposureRgba([
      { id: 's1', label: 'Shot 01', image: solidShot(140, 136, 130) },
      { id: 's2', label: 'Shot 02', image: solidShot(136, 132, 128) },
      { id: 's3', label: 'Shot 03 (Dark)', image: solidShot(60, 58, 56) },
      { id: 's4', label: 'Shot 04 (Hot)', image: solidShot(248, 246, 244) },
      { id: 's5', label: 'Shot 05 (Cool)', image: solidShot(105, 135, 185) },
    ]);

    expect(report.shotCount).toBe(5);
    expect(report.outlierCount).toBe(3);
    expect(report.shots.find(s => s.id === 's1')?.status).toBe('ok');
    expect(report.shots.find(s => s.id === 's3')?.status).toBe('underexposed');
    expect(report.shots.find(s => s.id === 's3')?.evDelta).toBeLessThan(-1.0);
    expect(report.shots.find(s => s.id === 's4')?.status).toBe('overexposed');
    expect(report.shots.find(s => s.id === 's4')?.highlightClipPct).toBeGreaterThan(95);
    expect(report.shots.find(s => s.id === 's5')?.status).toBe('color_cast');
  });

  it('enforces read/write approval tiers on iris_studio_host_context', () => {
    expect(toolApprovalFor('iris_studio_host_context', { action: 'inspect' }).tier).toBe('read');
    expect(toolApprovalFor('iris_studio_host_context', { action: 'analyze_exposure' }).tier).toBe('read');
    expect(toolApprovalFor('iris_studio_host_context', { action: 'queue_send_to_host' }).tier).toBe('write');
  });
});
