import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkflowVideoTrimBar } from '../components/workflow/WorkflowVideoTrimBar';

const { cancelActiveFFmpegTask, progressListeners } = vi.hoisted(() => ({
  cancelActiveFFmpegTask: vi.fn(() => true),
  progressListeners: new Set<(progress: { ratio?: number } | null) => void>(),
}));
vi.mock('../services/videoTools', () => ({
  cancelActiveFFmpegTask,
  subscribeFFmpegTaskProgress: (listener: (progress: { ratio?: number } | null) => void) => {
    progressListeners.add(listener);
    return () => { progressListeners.delete(listener); };
  },
}));

afterEach(cleanup);

const fakeVideo = () => {
  const video = { currentTime: 0, pause: vi.fn(), play: vi.fn(() => Promise.resolve()) } as unknown as HTMLVideoElement;
  const ref = createRef<HTMLVideoElement>() as { current: HTMLVideoElement | null };
  ref.current = video;
  return { video, ref };
};

describe('WorkflowVideoTrimBar (in-node trim)', () => {
  it('sets in/out with the keyboard, seeks the node video and confirms the range', () => {
    const { video, ref } = fakeVideo();
    const onConfirm = vi.fn();
    const { rerender } = render(<WorkflowVideoTrimBar videoRef={ref} durationSec={10} currentTimeSec={2} onConfirm={onConfirm} onCancel={vi.fn()} />);
    const bar = screen.getByTestId('video-trim-bar');
    expect(document.activeElement).toBe(bar);
    fireEvent.keyDown(bar, { key: 'i' });
    rerender(<WorkflowVideoTrimBar videoRef={ref} durationSec={10} currentTimeSec={5} onConfirm={onConfirm} onCancel={vi.fn()} />);
    fireEvent.keyDown(bar, { key: 'ArrowUp', shiftKey: true });
    expect(video.currentTime).toBe(5.01);
    fireEvent.keyDown(bar, { key: 'o' });
    expect(screen.getByTestId('trim-range').textContent).toBe('00:02.00 – 00:05.01');
    fireEvent.keyDown(bar, { key: 'ArrowRight' });
    fireEvent.keyDown(bar, { key: 'Enter' });
    expect(onConfirm).toHaveBeenCalledWith(2.1, 5.11, { mode: 'precise' });
  });

  it('plays only the selection with space and cancels with Escape', () => {
    const { video, ref } = fakeVideo();
    const onCancel = vi.fn();
    const { rerender } = render(<WorkflowVideoTrimBar videoRef={ref} durationSec={10} currentTimeSec={0} onConfirm={vi.fn()} onCancel={onCancel} />);
    const bar = screen.getByTestId('video-trim-bar');
    fireEvent.change(screen.getByLabelText('出点'), { target: { value: '3' } });
    fireEvent.keyDown(bar, { key: ' ' });
    expect(video.play).toHaveBeenCalled();
    rerender(<WorkflowVideoTrimBar videoRef={ref} durationSec={10} currentTimeSec={3.2} onConfirm={vi.fn()} onCancel={onCancel} />);
    expect(video.pause).toHaveBeenCalled();
    expect(video.currentTime).toBe(3);
    fireEvent.keyDown(bar, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalled();
  });

  it('buttons set in/out at the playhead and the fast mode rides along on confirm', () => {
    localStorage.removeItem('iris.trim.mode');
    const { ref } = fakeVideo();
    const onConfirm = vi.fn();
    const { rerender } = render(<WorkflowVideoTrimBar videoRef={ref} durationSec={10} currentTimeSec={1} onConfirm={onConfirm} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByLabelText('设为入点'));
    rerender(<WorkflowVideoTrimBar videoRef={ref} durationSec={10} currentTimeSec={4} onConfirm={onConfirm} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByLabelText('设为出点'));
    expect(screen.getByTestId('trim-range').textContent).toBe('00:01.00 – 00:04.00');
    fireEvent.click(screen.getByRole('radio', { name: '快速' }));
    expect(screen.getByRole('radio', { name: '快速' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: '剪成新版本' }));
    expect(onConfirm).toHaveBeenCalledWith(1, 4, { mode: 'fast' });
    expect(localStorage.getItem('iris.trim.mode')).toBe('fast');
    localStorage.removeItem('iris.trim.mode');
  });

  it('the magnet button snaps dragged handles to whole seconds and is remembered', () => {
    localStorage.removeItem('iris.trim.snap');
    const { ref } = fakeVideo();
    render(<WorkflowVideoTrimBar videoRef={ref} durationSec={10} currentTimeSec={0} onConfirm={vi.fn()} onCancel={vi.fn()} />);
    const magnet = screen.getByTestId('trim-snap');
    expect(magnet.getAttribute('aria-pressed')).toBe('false');
    fireEvent.change(screen.getByLabelText('出点'), { target: { value: '6.37' } });
    expect(screen.getByTestId('trim-range').textContent).toBe('00:00.00 – 00:06.37');
    fireEvent.click(magnet);
    expect(magnet.getAttribute('aria-pressed')).toBe('true');
    fireEvent.change(screen.getByLabelText('入点'), { target: { value: '1.62' } });
    fireEvent.change(screen.getByLabelText('出点'), { target: { value: '5.81' } });
    expect(screen.getByTestId('trim-range').textContent).toBe('00:02.00 – 00:06.00');
    expect(localStorage.getItem('iris.trim.snap')).toBe('on');
    localStorage.removeItem('iris.trim.snap');
  });

  it('while busy shows live progress and Stop cancels the running ffmpeg task', () => {
    const { ref } = fakeVideo();
    render(<WorkflowVideoTrimBar videoRef={ref} durationSec={10} currentTimeSec={0} busy onConfirm={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByRole('button', { name: '剪成新版本' })).toBeNull();
    act(() => { progressListeners.forEach(listener => listener({ ratio: 0.42 })); });
    expect(screen.getByRole('status').textContent).toContain('42%');
    fireEvent.click(screen.getByRole('button', { name: '停止剪辑' }));
    expect(cancelActiveFFmpegTask).toHaveBeenCalledTimes(1);
  });
});
