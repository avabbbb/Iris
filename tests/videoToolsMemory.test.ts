import { beforeEach, describe, expect, it, vi } from 'vitest';

// ffmpeg 替身：记录挂载 / 写入，exec 可挂起以测停止。
const { fake, resetFFmpeg, progressHandlers } = vi.hoisted(() => {
  const progressHandlers: ((event: { progress: number; time: number }) => void)[] = [];
  const fake = {
    supportsMount: true,
    mountResult: true as boolean,
    mounts: [] as { mountPoint: string; names: string[] }[],
    unmounted: [] as string[],
    writes: [] as string[],
    execArgs: [] as string[][],
    hangExec: false,
    outputBytes: 16,
  };
  const resetFFmpeg = vi.fn();
  return { fake, resetFFmpeg, progressHandlers };
});

function instance() {
  const base: Record<string, unknown> = {
    writeFile: vi.fn(async (name: string) => { fake.writes.push(name); }),
    readFile: vi.fn(async () => new Uint8Array(fake.outputBytes)),
    deleteFile: vi.fn(async () => true),
    exec: vi.fn((args: string[]) => {
      fake.execArgs.push(args);
      return fake.hangExec ? new Promise<number>(() => undefined) : Promise.resolve(0);
    }),
  };
  if (fake.supportsMount) {
    Object.assign(base, {
      createDir: vi.fn(async () => true),
      deleteDir: vi.fn(async () => true),
      mount: vi.fn(async (_type: string, options: { blobs: { name: string }[] }, mountPoint: string) => {
        fake.mounts.push({ mountPoint, names: options.blobs.map(blob => blob.name) });
        return fake.mountResult;
      }),
      unmount: vi.fn(async (mountPoint: string) => { fake.unmounted.push(mountPoint); return true; }),
    });
  }
  return base;
}

vi.mock('../services/ffmpegClient', () => ({
  getFFmpeg: vi.fn(async () => instance()),
  resetFFmpeg,
  onFFmpegProgress: (handler: (event: { progress: number; time: number }) => void) => { progressHandlers.push(handler); return () => undefined; },
}));
vi.mock('@ffmpeg/util', () => ({ fetchFile: vi.fn(async (blob: Blob) => new Uint8Array(blob.size)) }));

import {
  FFMPEG_HEAP_RECYCLE_BYTES,
  buildTrimArgs,
  cancelActiveFFmpegTask,
  enqueueFFmpegTask,
  isFFmpegTaskCancelled,
  mergeVideos,
  noteFFmpegHeapBytes,
  subscribeFFmpegTaskProgress,
  trimVideo,
} from '../services/videoTools';

const clip = (size = 64) => new Blob([new Uint8Array(size)], { type: 'video/mp4' });

beforeEach(() => {
  Object.assign(fake, { supportsMount: true, mountResult: true, mounts: [], unmounted: [], writes: [], execArgs: [], hangExec: false, outputBytes: 16 });
  resetFFmpeg.mockClear();
});

describe('videoTools · inputs never copied into the wasm heap when WORKERFS is there', () => {
  it('trim mounts the source read-only, passes the mounted path to ffmpeg and unmounts afterwards', async () => {
    const result = await trimVideo(clip(), 1, 3, 'shot.mov');
    expect(fake.writes).toEqual([]);
    expect(fake.mounts).toHaveLength(1);
    const { mountPoint, names } = fake.mounts[0];
    expect(names).toEqual(['input.mov']);
    expect(fake.execArgs[0]).toContain(mountPoint + '/input.mov');
    expect(fake.unmounted).toEqual([mountPoint]);
    // 精确模式重编码成 MP4
    expect(result.blob.type).toBe('video/mp4');
    expect(result.durationSec).toBe(2);
  });

  it('falls back to writeFile when the core has no WORKERFS (mount returns false)', async () => {
    fake.mountResult = false;
    await trimVideo(clip(), 0, 1, 'a.mp4');
    expect(fake.writes).toHaveLength(1);
    expect(fake.writes[0]).toMatch(/input\.mp4$/);
    expect(fake.execArgs[0]).toContain(fake.writes[0]);
  });

  it('falls back to writeFile on an instance without mount at all (old core / test double)', async () => {
    fake.supportsMount = false;
    await trimVideo(clip(), 0, 1, 'a.mp4');
    expect(fake.writes).toHaveLength(1);
  });

  it('merge mounts every clip in one mount point and lists the mounted paths in the concat file', async () => {
    await mergeVideos([clip(), clip(), clip()], ['a.mp4', 'b.mp4', 'c.webm']);
    expect(fake.mounts).toHaveLength(1);
    expect(fake.mounts[0].names).toEqual(['input0.mp4', 'input1.mp4', 'input2.webm']);
    // 只写了 concat 清单，没写视频
    expect(fake.writes).toHaveLength(1);
    expect(fake.writes[0]).toMatch(/concat_list\.txt$/);
  });
});

describe('videoTools · trim modes', () => {
  it('precise re-encodes with -ss before -i; fast stream-copies with -ss before -i (no decode of the lead-in)', () => {
    const precise = buildTrimArgs('/in/a.mp4', 'out.mp4', 2, 5, true);
    expect(precise.indexOf('-ss')).toBeLessThan(precise.indexOf('-i'));
    expect(precise).toContain('libx264');
    const fast = buildTrimArgs('/in/a.mp4', 'out.mp4', 2, 5, false);
    expect(fast.indexOf('-ss')).toBeLessThan(fast.indexOf('-i'));
    expect(fast).toEqual(expect.arrayContaining(['-c', 'copy', '-t', '3']));
    expect(fast).not.toContain('libx264');
  });

  it('fast keeps the source container', async () => {
    const result = await trimVideo(new Blob([new Uint8Array(8)], { type: 'video/webm' }), 0, 1, 'a.webm', { accurate: false });
    expect(result.blob.type).toBe('video/webm');
    expect(fake.execArgs[0]).toContain('copy');
  });
});

describe('videoTools · progress and stop', () => {
  it('reports progress from ffmpeg time against the expected output length, then null when done', async () => {
    const seen: (number | undefined | null)[] = [];
    const off = subscribeFFmpegTaskProgress(progress => seen.push(progress ? progress.ratio : null));
    fake.hangExec = true;
    const run = trimVideo(clip(), 10, 14, 'a.mp4');
    await vi.waitFor(() => expect(fake.execArgs).toHaveLength(1));
    // 2s of a 4s cut, while ffmpeg's own ratio (against the whole input) says 0.9
    progressHandlers.forEach(handler => handler({ progress: 0.9, time: 2_000_000 }));
    expect(seen.at(-1)).toBeCloseTo(0.5);
    expect(cancelActiveFFmpegTask()).toBe(true);
    await expect(run).rejects.toSatisfy(isFFmpegTaskCancelled);
    expect(resetFFmpeg).toHaveBeenCalled();
    expect(seen.at(-1)).toBeNull();
    off();
  });

  it('stop with nothing running is a no-op', () => {
    expect(cancelActiveFFmpegTask()).toBe(false);
    expect(resetFFmpeg).not.toHaveBeenCalled();
  });

  it('a stopped task does not block the queue', async () => {
    fake.hangExec = true;
    const first = trimVideo(clip(), 0, 1, 'a.mp4');
    await vi.waitFor(() => expect(fake.execArgs).toHaveLength(1));
    cancelActiveFFmpegTask();
    await expect(first).rejects.toBeTruthy();
    fake.hangExec = false;
    await expect(trimVideo(clip(), 0, 1, 'a.mp4')).resolves.toBeTruthy();
  });
});

describe('videoTools · wasm heap recycling', () => {
  it('terminates the instance once the queue is idle after heavy heap use, and not while a task is queued', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const first = enqueueFFmpegTask(async () => { noteFFmpegHeapBytes(FFMPEG_HEAP_RECYCLE_BYTES); await gate; });
    const second = enqueueFFmpegTask(async () => undefined);
    release();
    await first;
    expect(resetFFmpeg).not.toHaveBeenCalled();
    await second;
    await vi.waitFor(() => expect(resetFFmpeg).toHaveBeenCalledTimes(1));
  });

  it('small jobs never recycle', async () => {
    await enqueueFFmpegTask(async () => { noteFFmpegHeapBytes(1024); });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(resetFFmpeg).not.toHaveBeenCalled();
  });
});
