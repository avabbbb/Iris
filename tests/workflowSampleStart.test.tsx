import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { buildSampleCanvasSeed } from '../components/workflow/templates';
import { WorkflowStartScreen } from '../components/workflow/WorkflowStartScreen';

describe('sample canvas from the start screen', () => {
  it('builds the labelled 「用奶蛙做一个 LOGO」 sample: one uploaded photo, no results yet (the tutorial places them)', () => {
    const seed = buildSampleCanvasSeed('zho');
    expect(seed.title).toBe('示例 · 用奶蛙做一个 LOGO');
    expect(seed.nodes).toHaveLength(1);
    const [photo] = seed.nodes;
    expect(photo.type).toBe('image');
    expect(photo.title).toBe('示例 · 上传的奶蛙照片');
    expect(photo.metadata.sampleRole).toBe('naiwa-logo:photo');
    expect(photo.metadata.href).toMatch(/^https?:\/\/.+\/assets\/samples\/naiwa-logo\/photo\.webp$/);
    expect(seed.connections).toEqual([]);
    expect(buildSampleCanvasSeed('en').title).toBe('Sample · Make a logo from Naiwa');
  });

  it('offers the sample on the first screen, separate from a blank canvas', () => {
    const onSample = vi.fn();
    const onBlank = vi.fn();
    render(<WorkflowStartScreen language="zho" onStart={() => undefined} onBlank={onBlank} onSample={onSample} />);
    fireEvent.click(screen.getByTestId('workflow-open-sample'));
    expect(onSample).toHaveBeenCalledTimes(1);
    expect(onBlank).not.toHaveBeenCalled();
  });
});
