// 视频工具：基于 ffmpeg.wasm 的纯前端视频处理
// trim: 裁取子片段（precise 逐帧重编码 / fast 关键帧直切）
// avSplit: 音视频分离
// merge: 多片段拼接
//
// 内存：输入一律经 WORKERFS 只读挂载进 ffmpeg 的 worker（按需读 Blob，不拷进 wasm 堆）；
// 旧写法 writeFile(fetchFile(blob)) 会在主线程拷一份 ArrayBuffer、再在 wasm 堆里拷一份，
// 而 wasm 线性内存只增不减——处理过一次大视频，实例就一直占着那么大。挂载失败（老 core / 测试替身）
// 时回退 writeFile。大文件任务结束后在队列空闲时回收实例，把堆还给系统。

import { getFFmpeg, onFFmpegProgress, resetFFmpeg } from './ffmpegClient';
import { fetchFile } from '@ffmpeg/util';
import { nanoid } from 'nanoid';
import { fitDimensionsToPixelRange } from './referenceTranscode';

export interface VideoTrimResult {
  blob: Blob;
  durationSec: number;
}

export type VideoTrimMode = 'precise' | 'fast';

export interface VideoTrimOptions {
  /** 默认重编码，保证切点落在目标帧；stream copy 只能切关键帧。 */
  accurate?: boolean;
}

export interface VideoMetadata {
  duration: number;
  fps: number;
  /** HTMLVideoElement 不暴露帧率；用 requestVideoFrameCallback 估算，失败时回退 30。 */
  fpsEstimated: boolean;
}

export interface VideoAvSplitResult {
  videoBlob: Blob;
  audioBlob: Blob;
}

// ffmpeg.wasm 是进程级单例，且所有任务共享同一个虚拟文件系统：
// 并发执行会互相覆盖固定文件名（input.mp4/output.mp4 …）并争抢实例。
// 所有 ffmpeg 操作（含 audioTools 经 workflowAudioOperations 的调用）必须
// 经由该模块级串行队列执行，同一时刻只有一个任务占用 ffmpeg 实例。
let ffmpegQueueTail: Promise<unknown> = Promise.resolve();
let ffmpegQueueDepth = 0;

// 单个任务的墙钟上限：wasm 卡死/OOM 时 exec 永不返回，没有上限就会永久锁死后续全部音视频操作。
const FFMPEG_TASK_TIMEOUT_MS = 600_000;

// wasm 堆只增不减：累计经堆的字节超过这个量，队列空闲时终止实例、下次用缓存的 core 重新初始化（约 1 秒）。
export const FFMPEG_HEAP_RECYCLE_BYTES = 256 * 1024 * 1024;
let heapPressureBytes = 0;

/** 记一笔进过 wasm 堆的字节（输出文件、回退 writeFile 的输入）。 */
export function noteFFmpegHeapBytes(bytes: number): void {
  if (Number.isFinite(bytes) && bytes > 0) heapPressureBytes += bytes;
}

function recycleIfIdle(): void {
  if (ffmpegQueueDepth > 0 || heapPressureBytes < FFMPEG_HEAP_RECYCLE_BYTES) return;
  heapPressureBytes = 0;
  resetFFmpeg();
}

// ---- 进度与停止：队列串行，同一时刻只有一个活动任务，进度与停止都作用在它身上。 ----

export interface FFmpegTaskProgress {
  /** 0–1；不可知时为 undefined。 */
  ratio?: number;
  label?: string;
}

const progressListeners = new Set<(progress: FFmpegTaskProgress | null) => void>();
let activeTask: { label?: string; expectedSec?: number; cancel: (reason: Error) => void } | null = null;

function emitTaskProgress(progress: FFmpegTaskProgress | null): void {
  progressListeners.forEach(listener => listener(progress));
}

/** 订阅当前 ffmpeg 任务的进度；任务结束时收到 null。返回取消订阅。 */
export function subscribeFFmpegTaskProgress(listener: (progress: FFmpegTaskProgress | null) => void): () => void {
  progressListeners.add(listener);
  return () => { progressListeners.delete(listener); };
}

onFFmpegProgress(({ progress, time }) => {
  if (!activeTask) return;
  // ffmpeg.wasm 的 progress 以输入总时长为分母，-ss/-t 截取时不准；有预期输出时长就用 time（微秒）自己算。
  const byTime = activeTask.expectedSec && Number.isFinite(time) && time > 0 ? time / 1e6 / activeTask.expectedSec : undefined;
  const raw = byTime ?? progress;
  emitTaskProgress({ ratio: Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : undefined, label: activeTask.label });
});

export class FFmpegTaskCancelledError extends Error {
  constructor() {
    super('已停止');
    this.name = 'AbortError';
  }
}

export function isFFmpegTaskCancelled(error: unknown): boolean {
  return error instanceof FFmpegTaskCancelledError || (error instanceof Error && error.name === 'AbortError');
}

/** 停止正在运行的 ffmpeg 任务：终止实例（进行中的 exec 随之失败），任务以 AbortError 拒绝。没有活动任务时返回 false。 */
export function cancelActiveFFmpegTask(): boolean {
  if (!activeTask) return false;
  const task = activeTask;
  activeTask = null;
  resetFFmpeg();
  heapPressureBytes = 0;
  task.cancel(new FFmpegTaskCancelledError());
  emitTaskProgress(null);
  return true;
}

export interface FFmpegTaskOptions {
  /** 进度条上的说明，例如「剪辑」。 */
  label?: string;
  /** 预期输出时长（秒），用来把 ffmpeg 的 time 换算成进度。 */
  expectedSec?: number;
}

async function runWithDeadline<T>(task: () => Promise<T>, options: FFmpegTaskOptions): Promise<T> {
  let rejectDeadline: (reason: Error) => void = () => undefined;
  const deadline = new Promise<never>((_, reject) => { rejectDeadline = reject; });
  const timer = setTimeout(() => {
    // 卡死的实例不可复用：终止后下一个任务会重新加载。
    resetFFmpeg();
    rejectDeadline(new Error('ffmpeg 任务超过 10 分钟未完成，已终止。'));
  }, FFMPEG_TASK_TIMEOUT_MS);
  const handle = { ...options, cancel: rejectDeadline };
  activeTask = handle;
  emitTaskProgress({ ratio: 0, label: options.label });
  try {
    return await Promise.race([task(), deadline]);
  } finally {
    clearTimeout(timer);
    if (activeTask === handle) {
      activeTask = null;
      emitTaskProgress(null);
    }
  }
}

export function enqueueFFmpegTask<T>(task: () => Promise<T>, options: FFmpegTaskOptions = {}): Promise<T> {
  ffmpegQueueDepth += 1;
  const run = ffmpegQueueTail.then(() => runWithDeadline(task, options), () => runWithDeadline(task, options));
  ffmpegQueueTail = run.then(() => undefined, () => undefined).then(() => {
    ffmpegQueueDepth -= 1;
    recycleIfIdle();
  });
  return run;
}

// 每次操作的虚拟文件名都带唯一前缀，彻底避免不同任务撞名。
function uniqueFFmpegPrefix(tag: string): string {
  return `${nanoid(8)}-${tag}-`;
}

function assertFFmpegExitCode(code: number): void {
  if (code !== 0) throw new Error(`ffmpeg 执行失败（exit ${code}）`);
}

async function deleteFFmpegFiles(ffmpeg: Awaited<ReturnType<typeof getFFmpeg>>, names: readonly string[]): Promise<void> {
  for (const name of names) {
    // 清理失败（文件不存在等）不应掩盖操作本身的错误。
    await ffmpeg.deleteFile(name).catch(() => undefined);
  }
}

type FFmpegInstance = Awaited<ReturnType<typeof getFFmpeg>>;

interface FFmpegInputs {
  /** 每个输入在 ffmpeg 文件系统里的路径（与传入顺序一致）。 */
  paths: string[];
  release: () => Promise<void>;
}

/**
 * 把输入 Blob 交给 ffmpeg：优先 WORKERFS 只读挂载（零拷贝、不进 wasm 堆），失败回退 writeFile。
 * 调用方必须在 finally 里 release。
 */
export async function provideFFmpegInputs(ffmpeg: FFmpegInstance, prefix: string, files: readonly { name: string; blob: Blob }[]): Promise<FFmpegInputs> {
  const mountPoint = '/' + prefix.replace(/-+$/, '') + '-in';
  const canMount = typeof (ffmpeg as { mount?: unknown }).mount === 'function' && typeof (ffmpeg as { createDir?: unknown }).createDir === 'function';
  if (canMount) {
    let created = false;
    try {
      await ffmpeg.createDir(mountPoint);
      created = true;
      // core 没编进 WORKERFS 时 worker 回 false 而不是抛错。
      const mounted = await ffmpeg.mount('WORKERFS' as Parameters<FFmpegInstance['mount']>[0], { blobs: files.map(file => ({ name: file.name, data: file.blob })) }, mountPoint);
      if (mounted === false) throw new Error('WORKERFS unavailable');
      return {
        paths: files.map(file => mountPoint + '/' + file.name),
        release: async () => {
          await ffmpeg.unmount(mountPoint).catch(() => undefined);
          await ffmpeg.deleteDir(mountPoint).catch(() => undefined);
        },
      };
    } catch {
      if (created) await ffmpeg.deleteDir(mountPoint).catch(() => undefined);
    }
  }
  const names = files.map(file => prefix + file.name);
  for (let index = 0; index < files.length; index += 1) {
    await ffmpeg.writeFile(names[index], await fetchFile(files[index].blob));
    noteFFmpegHeapBytes(files[index].blob.size);
  }
  return { paths: names, release: () => deleteFFmpegFiles(ffmpeg, names) };
}

/** 读出输出文件并记一笔堆占用。 */
async function readFFmpegOutput(ffmpeg: FFmpegInstance, name: string): Promise<Uint8Array> {
  const data = await ffmpeg.readFile(name);
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  noteFFmpegHeapBytes(bytes.byteLength);
  return bytes;
}

function guessFormat(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase();
  if (ext === 'webm') return 'webm';
  if (ext === 'mov') return 'mov';
  if (ext === 'avi') return 'avi';
  if (ext === 'mkv') return 'mkv';
  return 'mp4';
}

export async function trimVideo(blob: Blob, startSec: number, endSec: number, originalName = 'video.mp4', options: VideoTrimOptions = {}): Promise<VideoTrimResult> {
  return enqueueFFmpegTask(
    () => trimVideoOnFFmpeg(blob, startSec, endSec, originalName, options),
    { label: options.accurate === false ? '快速剪辑' : '剪辑', expectedSec: Math.max(0.001, endSec - startSec) },
  );
}

/** precise：-ss 在 -i 前快速定位，再重编码到准确的帧。fast：关键帧直切（stream copy），秒出，但起点会落在前一个关键帧。 */
export function buildTrimArgs(inputPath: string, outputName: string, startSec: number, endSec: number, accurate: boolean): string[] {
  const duration = String(Math.max(0.001, endSec - startSec));
  return accurate ? [
    // stream copy 只能切关键帧，会让时间码和实际画面错位，用户拖到具体帧后无法得到该帧，所以默认重编码。
    '-ss', String(startSec),
    '-i', inputPath,
    '-t', duration,
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '20',
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac',
    '-b:a', '160k',
    '-movflags', '+faststart',
    outputName,
  ] : [
    // -ss 在 -i 前：按关键帧索引直接跳，不解码前面的内容；旧写法放在 -i 后会把起点之前整段读一遍。
    '-ss', String(startSec),
    '-i', inputPath,
    '-t', duration,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-c', 'copy',
    '-avoid_negative_ts', 'make_zero',
    '-movflags', '+faststart',
    outputName,
  ];
}

async function trimVideoOnFFmpeg(blob: Blob, startSec: number, endSec: number, originalName: string, options: VideoTrimOptions): Promise<VideoTrimResult> {
  const ffmpeg = await getFFmpeg();
  const format = guessFormat(originalName);
  const prefix = uniqueFFmpegPrefix('trim');
  const accurate = options.accurate !== false;
  // 精确模式重编码成 H.264 MP4；快速模式保留原封装。
  const outputFormat = accurate ? 'mp4' : format;
  const outputName = `${prefix}output.${outputFormat}`;
  const inputs = await provideFFmpegInputs(ffmpeg, prefix, [{ name: `input.${format}`, blob }]);

  try {
    const code = await ffmpeg.exec(buildTrimArgs(inputs.paths[0], outputName, startSec, endSec, accurate));
    assertFFmpegExitCode(code);

    const data = await readFFmpegOutput(ffmpeg, outputName);
    return { blob: new Blob([data as BlobPart], { type: accurate ? 'video/mp4' : (blob.type || `video/${format}`) }), durationSec: endSec - startSec };
  } finally {
    await inputs.release();
    await deleteFFmpegFiles(ffmpeg, [outputName]);
  }
}

/**
 * 读取时长并估算帧率。HTMLVideoElement 没有 fps 字段；播放一小段并测量相邻
 * requestVideoFrameCallback 的 mediaTime 间隔。失败或浏览器不支持时回退 30fps。
 */
export async function probeVideoMetadata(url: string): Promise<VideoMetadata> {
  const { promise, resolve } = Promise.withResolvers<VideoMetadata>();
  let settled = false;
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.src = url;
  const done = (duration: number, fps: number, fpsEstimated: boolean) => {
    if (settled) return;
    settled = true;
    video.pause();
    video.removeAttribute('src');
    video.load();
    resolve({ duration: Number.isFinite(duration) ? duration : 0, fps, fpsEstimated });
  };
  const fallback = () => {
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    done(duration, 30, true);
  };
  const timer = window.setTimeout(fallback, 1400);
  video.onerror = () => { window.clearTimeout(timer); fallback(); };
  video.onloadedmetadata = () => {
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const callback = (video as HTMLVideoElement & {
      requestVideoFrameCallback?: (callback: (now: number, metadata: { mediaTime: number }) => void) => number;
    }).requestVideoFrameCallback;
    if (!callback || typeof callback !== 'function') {
      window.clearTimeout(timer);
      done(duration, 30, true);
      return;
    }
    let last = -1;
    const deltas: number[] = [];
    const finish = () => {
      window.clearTimeout(timer);
      if (deltas.length) {
        const sorted = [...deltas].sort((left, right) => left - right);
        const median = sorted[Math.floor(sorted.length / 2)] || 0;
        const raw = median > 0 ? 1 / median : 30;
        const common = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];
        const matched = common.find(value => Math.abs(value - raw) < 0.75) || Math.round(raw);
        done(duration, Math.max(1, Math.min(120, matched || 30)), false);
      } else {
        done(duration, 30, true);
      }
    };
    const collect = (_now: number, metadata: { mediaTime: number }) => {
      if (last >= 0) deltas.push(metadata.mediaTime - last);
      last = metadata.mediaTime;
      if (deltas.length >= 8) { finish(); return; }
      callback.call(video, collect);
    };
    callback.call(video, collect);
    void video.play().catch(() => {
      window.clearTimeout(timer);
      done(duration, 30, true);
    });
  };
  return promise;
}

export interface VideoScaleResult {
  blob: Blob;
  width: number;
  height: number;
}


export async function scaleVideoToPixelRange(
  blob: Blob,
  width: number,
  height: number,
  range: { min?: number; max?: number },
  originalName = 'video.mp4',
): Promise<VideoScaleResult> {
  return enqueueFFmpegTask(() => scaleVideoOnFFmpeg(blob, fitDimensionsToPixelRange(width, height, range), originalName), { label: '缩放' });
}

async function scaleVideoOnFFmpeg(blob: Blob, size: { width: number; height: number }, originalName: string): Promise<VideoScaleResult> {
  const ffmpeg = await getFFmpeg();
  const prefix = uniqueFFmpegPrefix('scale');
  const outputName = prefix + 'output.mp4';
  const inputs = await provideFFmpegInputs(ffmpeg, prefix, [{ name: 'input.' + guessFormat(originalName), blob }]);
  try {
    const code = await ffmpeg.exec([
      '-i', inputs.paths[0],
      '-vf', 'scale=' + size.width + ':' + size.height + ':flags=lanczos',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
      '-c:a', 'copy',
      '-movflags', '+faststart',
      outputName,
    ]);
    assertFFmpegExitCode(code);
    const data = await readFFmpegOutput(ffmpeg, outputName);
    return { blob: new Blob([data as BlobPart], { type: 'video/mp4' }), width: size.width, height: size.height };
  } finally {
    await inputs.release();
    await deleteFFmpegFiles(ffmpeg, [outputName]);
  }
}

// 浏览器原生解不了的编码（H.265/HEVC、ProRes 等）在入库前转为 H.264 MP4。
// 只取第一条视频轨 + 可选第一条音轨；宽高取偶数以满足 yuv420p。
export interface VideoTranscodeOptions {
  // 首次使用时 ffmpeg core 的下载进度（0–1）；已加载时不回调。
  onDownloadProgress?: (ratio: number) => void;
  // 转码进度（0–1）。
  onProgress?: (ratio: number) => void;
  // 取消：终止 ffmpeg 实例并以 AbortError 拒绝；下一个任务重新加载干净实例。
  signal?: AbortSignal;
  // 输出长边上限（只缩不放），默认 1920。
  maxEdge?: number;
  // 仅作画布预览：去音轨、帧率上限 24、CRF 28，换取数倍转码速度。
  previewOnly?: boolean;
}

// 入库转码只为让浏览器能解码预览、作参考素材：ultrafast + 长边限 1920（≈1080p），比 veryfast 原分辨率快数倍。
const H264_MAX_EDGE = 1920;
const PREVIEW_MAX_FPS = '24';

export async function transcodeVideoToH264(blob: Blob, originalName = 'video.mp4', options: VideoTranscodeOptions = {}): Promise<Blob> {
  options.signal?.throwIfAborted();
  return enqueueFFmpegTask(() => transcodeVideoToH264OnFFmpeg(blob, originalName, options), { label: '转码' });
}

async function transcodeVideoToH264OnFFmpeg(blob: Blob, originalName: string, { onDownloadProgress, onProgress, signal, maxEdge = H264_MAX_EDGE, previewOnly = false }: VideoTranscodeOptions): Promise<Blob> {
  // 排队期间可能已被取消。
  signal?.throwIfAborted();
  const ffmpeg = await getFFmpeg({ onDownloadProgress });
  signal?.throwIfAborted();
  const prefix = uniqueFFmpegPrefix('h264');
  const outputName = prefix + 'output.mp4';
  let inputs: FFmpegInputs | null = null;
  const handleProgress = ({ progress }: { progress: number }) => {
    if (Number.isFinite(progress)) onProgress?.(Math.min(1, Math.max(0, progress)));
  };
  // 取消即终止实例：进行中的 exec 以 terminated 拒绝。
  const abort = () => resetFFmpeg();
  signal?.addEventListener('abort', abort, { once: true });
  ffmpeg.on?.('progress', handleProgress);
  try {
    inputs = await provideFFmpegInputs(ffmpeg, prefix, [{ name: 'input.' + guessFormat(originalName), blob }]);
    const code = await ffmpeg.exec([
      '-i', inputs.paths[0],
      '-map', '0:v:0', ...(previewOnly ? ['-an'] : ['-map', '0:a:0?']),
      // 只缩不放：小于 maxEdge 的保持原尺寸；宽高取偶数满足 yuv420p。
      '-vf', "scale='min(iw," + maxEdge + ")':'min(ih," + maxEdge + ")':force_original_aspect_ratio=decrease:force_divisible_by=2",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', previewOnly ? '28' : '23', '-pix_fmt', 'yuv420p',
      // 预览只降不升帧率（-fpsmax，低于 24fps 的源保持原样）；完整转码保留音轨。
      ...(previewOnly ? ['-fpsmax', PREVIEW_MAX_FPS] : ['-c:a', 'aac', '-b:a', '160k']),
      '-movflags', '+faststart',
      outputName,
    ]);
    signal?.throwIfAborted();
    assertFFmpegExitCode(code);
    const data = await readFFmpegOutput(ffmpeg, outputName);
    return new Blob([data as BlobPart], { type: 'video/mp4' });
  } catch (error) {
    signal?.throwIfAborted();
    throw error;
  } finally {
    signal?.removeEventListener('abort', abort);
    ffmpeg.off?.('progress', handleProgress);
    await inputs?.release();
    await deleteFFmpegFiles(ffmpeg, [outputName]);
  }
}

export async function splitAudioVideo(blob: Blob, originalName = 'video.mp4'): Promise<VideoAvSplitResult> {
  return enqueueFFmpegTask(() => splitAudioVideoOnFFmpeg(blob, originalName), { label: '音视频分离' });
}

async function splitAudioVideoOnFFmpeg(blob: Blob, originalName: string): Promise<VideoAvSplitResult> {
  const ffmpeg = await getFFmpeg();
  const format = guessFormat(originalName);
  const prefix = uniqueFFmpegPrefix('avsplit');
  const videoOutput = `${prefix}video_only.${format}`;
  const audioOutput = `${prefix}audio_only.mp3`;

  const inputs = await provideFFmpegInputs(ffmpeg, prefix, [{ name: `input.${format}`, blob }]);
  const inputName = inputs.paths[0];
  try {
    // 先提取音轨：无音轨的视频会在这里失败，直接给出明确原因，避免白做视频轨。
    const audioCode = await ffmpeg.exec(['-i', inputName, '-vn', '-acodec', 'libmp3lame', '-q:a', '2', audioOutput]);
    if (audioCode !== 0) throw new Error('未能提取音轨：源视频可能没有音频，无需分离');
    // 提取纯视频轨 (静音)
    const videoCode = await ffmpeg.exec(['-i', inputName, '-an', '-c:v', 'copy', videoOutput]);
    assertFFmpegExitCode(videoCode);

    const videoData = await readFFmpegOutput(ffmpeg, videoOutput);
    const audioData = await readFFmpegOutput(ffmpeg, audioOutput);
    return {
      videoBlob: new Blob([videoData as BlobPart], { type: `video/${format}` }),
      audioBlob: new Blob([audioData as BlobPart], { type: 'audio/mpeg' }),
    };
  } finally {
    await inputs.release();
    await deleteFFmpegFiles(ffmpeg, [videoOutput, audioOutput]);
  }
}

export async function mergeVideos(blobs: Blob[], originalNames: string[], audioBlob?: Blob): Promise<Blob> {
  return enqueueFFmpegTask(() => mergeVideosOnFFmpeg(blobs, originalNames, audioBlob), { label: '拼接' });
}

async function mergeVideosOnFFmpeg(blobs: Blob[], originalNames: string[], audioBlob?: Blob): Promise<Blob> {
  const ffmpeg = await getFFmpeg();
  if (blobs.length < 2) throw new Error('至少需要 2 个视频片段才能拼接');

  const prefix = uniqueFFmpegPrefix('merge');
  const listName = `${prefix}concat_list.txt`;
  const outputName = `${prefix}merged.mp4`;
  const files = blobs.map((blob, i) => ({ name: `input${i}.${guessFormat(originalNames[i] || `clip${i}.mp4`)}`, blob }));
  if (audioBlob) files.push({ name: 'audio_track.mp3', blob: audioBlob });
  const inputs = await provideFFmpegInputs(ffmpeg, prefix, files);
  const clipPaths = inputs.paths.slice(0, blobs.length);

  try {
    // 创建 concat list 文件
    const listContent = clipPaths.map(name => `file '${name}'`).join('\n');
    await ffmpeg.writeFile(listName, new TextEncoder().encode(listContent));

    // 叠加音频轨时不能保留全局 -c copy：它会错位作用到第二个输入上，
    // 必须显式映射流并分别指定视频/音频编码。
    const args = audioBlob ? [
      '-f', 'concat', '-safe', '0', '-i', listName,
      '-i', inputs.paths[blobs.length],
      '-map', '0:v', '-map', '1:a',
      '-c:v', 'copy', '-c:a', 'aac',
      '-shortest',
      outputName,
    ] : ['-f', 'concat', '-safe', '0', '-i', listName, '-c', 'copy', outputName];

    const code = await ffmpeg.exec(args);
    assertFFmpegExitCode(code);
    const data = await readFFmpegOutput(ffmpeg, outputName);
    return new Blob([data as BlobPart], { type: 'video/mp4' });
  } finally {
    await inputs.release();
    await deleteFFmpegFiles(ffmpeg, [listName, outputName]);
  }
}

// 获取视频时长 (秒)
export async function getVideoDuration(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const duration = video.duration;
      URL.revokeObjectURL(url);
      resolve(duration || 0);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(0);
    };
    video.src = url;
  });
}
