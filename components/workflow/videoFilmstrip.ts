// 剪辑条的胶片缩略图：一个隐藏 <video> 依次 seek 到 N 个时间点，画到小画布上转 JPEG data URL。
// 只画缩略尺寸（默认高 40px），N 张加起来几十 KB；按 URL 缓存，重复打开剪辑条不再解码。
// 跨域且不带 CORS 的源会污染画布，toDataURL 抛错时返回已画好的部分（可能为空），不影响剪辑。

const SEEK_TIMEOUT_MS = 4_000;
const LOAD_TIMEOUT_MS = 8_000;
const CACHE_LIMIT = 24;
const cache = new Map<string, string[]>();

function remember(key: string, frames: string[]): void {
  cache.delete(key);
  cache.set(key, frames);
  while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
}

function waitFor(video: HTMLVideoElement, event: 'loadeddata' | 'seeked', ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (error?: Error) => {
      window.clearTimeout(timer);
      video.removeEventListener(event, onEvent);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
      if (error) reject(error); else resolve();
    };
    const onEvent = () => done();
    const onError = () => done(new Error('filmstrip: video error'));
    const onAbort = () => done(new DOMException('aborted', 'AbortError'));
    const timer = window.setTimeout(() => done(new Error('filmstrip: timeout')), ms);
    video.addEventListener(event, onEvent, { once: true });
    video.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** 胶片时间点：每格取中点，避开黑场首帧。 */
export function filmstripTimes(durationSec: number, count: number): number[] {
  if (!(durationSec > 0) || count <= 0) return [];
  return Array.from({ length: count }, (_, index) => Math.min(durationSec - 0.01, ((index + 0.5) / count) * durationSec));
}

export function cachedFilmstrip(url: string, count: number): string[] | undefined {
  return cache.get(count + '|' + url);
}

export async function buildVideoFilmstrip(url: string, count: number, thumbHeight = 40, signal?: AbortSignal): Promise<string[]> {
  const key = count + '|' + url;
  const hit = cache.get(key);
  if (hit) return hit;
  if (typeof document === 'undefined' || !url) return [];
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  if (!/^(blob|data):/.test(url)) video.crossOrigin = 'anonymous';
  video.src = url;
  const frames: string[] = [];
  try {
    await waitFor(video, 'loadeddata', LOAD_TIMEOUT_MS, signal);
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const vw = video.videoWidth || 16;
    const vh = video.videoHeight || 9;
    const canvas = document.createElement('canvas');
    canvas.height = thumbHeight * 2; // 2x 给高分屏
    canvas.width = Math.max(1, Math.round((vw / vh) * canvas.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];
    for (const time of filmstripTimes(duration, count)) {
      signal?.throwIfAborted();
      video.currentTime = time;
      await waitFor(video, 'seeked', SEEK_TIMEOUT_MS, signal);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push(canvas.toDataURL('image/jpeg', 0.6));
    }
    remember(key, frames);
    return frames;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    return frames;
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}
