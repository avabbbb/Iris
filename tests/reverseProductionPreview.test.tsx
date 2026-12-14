import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ProductionPreview } from '../components/reverse/ProductionPreview';

const project = {
  id: 'p1',
  direction: 'video',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  references: [],
  slots: [],
  axes: [],
  analysis: {
    durationMs: 2000, words: [], segments: [], analyzedAt: 'fixture', source: 'manual',
    shots: [
      { id: 's1', index: 1, startMs: 0, endMs: 1000, slotIds: [], description: '开场' },
      { id: 's2', index: 2, startMs: 1000, endMs: 2000, slotIds: [], description: '演示' },
    ],
  },
  outputs: [],
} as never;

describe('production preview', () => {
  it('mounts a sandboxed HyperFrames composition for a valid spec and drives it by postMessage', () => {
    render(<ProductionPreview project={project} language='zho' />);
    expect(screen.getByTestId('reverse-production-preview')).toBeTruthy();
    const frame = screen.getByTestId('reverse-production-frame') as HTMLIFrameElement;
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    const html = frame.getAttribute('srcdoc') || '';
    expect(html).toContain('data-composition-id="production"');
    expect(html).toContain('镜头 1 · 待生成');
    expect(html).toContain('开场');
    const posted: unknown[] = [];
    Object.defineProperty(frame, 'contentWindow', { configurable: true, value: { postMessage: (message: unknown) => posted.push(message) } });
    fireEvent.click(screen.getByTestId('reverse-preview-toggle'));
    fireEvent.change(screen.getByTestId('reverse-preview-scrub'), { target: { value: '30' } });
    expect(posted).toEqual([{ type: 'iris-production-play' }, { type: 'iris-production-seek', frame: 30 }]);
  });
});
