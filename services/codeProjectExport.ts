// Browser-native MP4 export for `plugin:code-project` (AGENTS.md §1.4 / §5).
// Renders strictly inside a hidden `<iframe sandbox="allow-scripts">` (NEVER `allow-same-origin`),
// captures deterministic frames via `postMessage` (`iris:captureFrame`), and encodes real H.264/VP9
// MP4 using Iris's shared `MediabunnyMp4Encoder` (0 API keys, $0, 0 backend).

import { nanoid } from 'nanoid';
import {
  assertSafeSandboxAttr,
  buildSandboxedSrcdoc,
  CODE_PROJECT_IFRAME_SANDBOX,
  type CodeProjectRevision,
  type CodeProjectState,
} from './codeProject';
import type { CutEncoder } from './cut/render';
import type { WorkflowNode, WorkflowDocumentOperation } from '../components/workflow/types';
import { createWorkflowNode } from '../components/workflow/constants';
import { fitWorkflowMediaSize, ingestWorkflowMedia, releaseWorkflowMediaRecord } from '../components/workflow/media';

export interface CodeProjectExportProgress {
  frame: number;
  totalFrames: number;
  progress: number;
  phase: 'preparing' | 'rendering' | 'finalizing' | 'done';
}

export interface CodeProjectExportResult {
  blob: Blob;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  durationSec: number;
  codec: string;
  sizeBytes: number;
  elapsedMs: number;
}

export interface CodeProjectExportOptions {
  maxWidth?: number;
  maxHeight?: number;
  fps?: number;
  signal?: AbortSignal;
  onProgress?: (progress: CodeProjectExportProgress) => void;
  /** Test seam: bypass DOM iframe capture in headless unit tests. */
  captureFrame?: (frame: number, width: number, height: number) => Promise<Uint8ClampedArray>;
  /** Test seam: inject custom encoder in unit tests. */
  createEncoder?: (spec: { width: number; height: number; fps: number }) => Promise<CutEncoder & { info?: { videoCodec?: string } }>;
}

export class CodeProjectExportCancelled extends Error {
  constructor() {
    super('Code project MP4 export cancelled');
    this.name = 'CodeProjectExportCancelled';
  }
}

export function resolveCodeProjectExportSize(
  paramsWidth: number,
  paramsHeight: number,
  maxWidth = 1280,
  maxHeight = 720,
): { width: number; height: number } {
  const srcW = Math.max(16, Math.round(paramsWidth || 1280));
  const srcH = Math.max(16, Math.round(paramsHeight || 720));
  const scale = Math.min(1, maxWidth / srcW, maxHeight / srcH);
  // H.264 requires even dimensions >= 16.
  const even = (n: number) => Math.max(16, Math.round(n) - (Math.round(n) % 2));
  return {
    width: even(srcW * scale),
    height: even(srcH * scale),
  };
}

interface SandboxedFrameCapturer {
  capture(frame: number, width: number, height: number, signal?: AbortSignal): Promise<Uint8ClampedArray>;
  dispose(): void;
}

async function mountSandboxedCapturer(html: string, signal?: AbortSignal): Promise<SandboxedFrameCapturer> {
  // Enforce hard security invariant before mounting any iframe.
  assertSafeSandboxAttr(CODE_PROJECT_IFRAME_SANDBOX);
  if (signal?.aborted) throw new CodeProjectExportCancelled();
  if (typeof document === 'undefined') {
    throw new Error('DOM environment required to render CodeProject iframe.');
  }

  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', CODE_PROJECT_IFRAME_SANDBOX);
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.left = '-10000px';
  iframe.style.top = '-10000px';
  iframe.style.width = '16px';
  iframe.style.height = '16px';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.style.border = '0';
  iframe.srcdoc = buildSandboxedSrcdoc(html);

  const loaded = new Promise<void>((resolve, reject) => {
    const onLoad = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('Failed to load sandboxed CodeProject iframe.'));
    };
    const onAbort = () => {
      cleanup();
      reject(new CodeProjectExportCancelled());
    };
    const cleanup = () => {
      iframe.removeEventListener('load', onLoad);
      iframe.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };
    iframe.addEventListener('load', onLoad, { once: true });
    iframe.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
  });

  document.body.appendChild(iframe);
  try {
    await loaded;
  } catch (err) {
    iframe.remove();
    throw err;
  }

  let seq = 0;
  const pending = new Map<
    string,
    { resolve: (pixels: Uint8ClampedArray) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }
  >();

  const onMessage = (ev: MessageEvent) => {
    if (ev.source !== iframe.contentWindow) return;
    const data = ev.data;
    if (!data || typeof data !== 'object' || typeof data.requestId !== 'string') return;
    const entry = pending.get(data.requestId);
    if (!entry) return;
    pending.delete(data.requestId);
    clearTimeout(entry.timer);
    if (data.type === 'iris:frameBitmap' && data.rgba instanceof ArrayBuffer) {
      entry.resolve(new Uint8ClampedArray(data.rgba));
    } else {
      entry.reject(new Error(typeof data.message === 'string' ? data.message : 'Frame capture failed inside sandbox.'));
    }
  };
  window.addEventListener('message', onMessage);

  return {
    capture(frame: number, width: number, height: number, frameSignal?: AbortSignal): Promise<Uint8ClampedArray> {
      if (frameSignal?.aborted) return Promise.reject(new CodeProjectExportCancelled());
      const requestId = `cp-${++seq}`;
      return new Promise<Uint8ClampedArray>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(requestId);
          reject(new Error(`Timed out capturing CodeProject frame ${frame}.`));
        }, 6000);
        const onAbort = () => {
          if (!pending.has(requestId)) return;
          pending.delete(requestId);
          clearTimeout(timer);
          reject(new CodeProjectExportCancelled());
        };
        frameSignal?.addEventListener('abort', onAbort, { once: true });
        pending.set(requestId, {
          resolve: pixels => {
            frameSignal?.removeEventListener('abort', onAbort);
            resolve(pixels);
          },
          reject: err => {
            frameSignal?.removeEventListener('abort', onAbort);
            reject(err);
          },
          timer,
        });
        iframe.contentWindow?.postMessage(
          { type: 'iris:captureFrame', requestId, frame, width, height },
          '*',
        );
      });
    },
    dispose() {
      window.removeEventListener('message', onMessage);
      for (const [, entry] of pending) {
        clearTimeout(entry.timer);
        entry.reject(new CodeProjectExportCancelled());
      }
      pending.clear();
      iframe.remove();
    },
  };
}

export async function renderCodeProjectToMp4(
  revision: CodeProjectRevision,
  options: CodeProjectExportOptions = {},
): Promise<CodeProjectExportResult> {
  const t0 = performance.now();
  const fps = Math.max(1, Math.min(60, Math.round(options.fps ?? revision.params.fps ?? 30)));
  const durationSec = Math.max(0.5, Number(revision.params.durationSec) || 10);
  const totalFrames = Math.max(1, Math.round(fps * durationSec));
  const { width, height } = resolveCodeProjectExportSize(
    revision.params.width,
    revision.params.height,
    options.maxWidth ?? 1280,
    options.maxHeight ?? 720,
  );

  options.onProgress?.({ frame: 0, totalFrames, progress: 0, phase: 'preparing' });
  if (options.signal?.aborted) throw new CodeProjectExportCancelled();

  const encoder = options.createEncoder
    ? await options.createEncoder({ width, height, fps })
    : await (async () => {
        const { MediabunnyMp4Encoder } = await import('./cut/mediaEngine');
        return MediabunnyMp4Encoder.create({ width, height, fps }, false);
      })();

  const ctx = (encoder.canvas as OffscreenCanvas | HTMLCanvasElement).getContext('2d') as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null;
  if (!ctx) throw new Error('Could not initialize 2D drawing surface for MP4 export.');

  const capturer = options.captureFrame
    ? null
    : await mountSandboxedCapturer(revision.html, options.signal);

  try {
    await encoder.start();
    const frameDur = 1 / fps;
    for (let f = 0; f < totalFrames; f++) {
      if (options.signal?.aborted) throw new CodeProjectExportCancelled();
      const pixels = options.captureFrame
        ? await options.captureFrame(f, width, height)
        : await capturer!.capture(f, width, height, options.signal);
      if (pixels.byteLength !== width * height * 4) {
        throw new Error(`Unexpected frame pixel buffer length (${pixels.byteLength}) for ${width}x${height}`);
      }
      if (typeof ImageData === 'function') {
        ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
      }
      await encoder.addVideoFrame(f * frameDur, frameDur);
      if (f === totalFrames - 1 || f % 3 === 0) {
        options.onProgress?.({
          frame: f + 1,
          totalFrames,
          progress: (f + 1) / totalFrames,
          phase: 'rendering',
        });
      }
    }
    options.onProgress?.({ frame: totalFrames, totalFrames, progress: 1, phase: 'finalizing' });
    const blob = await encoder.finalize();
    const elapsedMs = Math.max(1, Math.round(performance.now() - t0));
    options.onProgress?.({ frame: totalFrames, totalFrames, progress: 1, phase: 'done' });
    return {
      blob,
      width,
      height,
      fps,
      totalFrames,
      durationSec,
      codec: encoder.info?.videoCodec || 'avc',
      sizeBytes: blob.size,
      elapsedMs,
    };
  } catch (err) {
    await encoder.cancel().catch(() => undefined);
    throw err;
  } finally {
    capturer?.dispose();
  }
}

export function findNonOverlappingSlot(
  sourceNode: Readonly<WorkflowNode>,
  width: number,
  height: number,
  existingNodes: readonly WorkflowNode[],
  gap = 72,
): { x: number; y: number } {
  const x = Math.round(sourceNode.position.x + (sourceNode.width || 440) + gap);
  let y = Math.round(sourceNode.position.y);
  const pad = 28;
  const overlaps = (cy: number) =>
    existingNodes.some(n => {
      if (n.id === sourceNode.id) return false;
      const nx = n.position.x;
      const ny = n.position.y;
      const nw = n.width || 320;
      const nh = n.height || 220;
      return x < nx + nw + pad && x + width + pad > nx && cy < ny + nh + pad && cy + height + pad > ny;
    });
  for (let guard = 0; guard < 12 && overlaps(y); guard++) {
    const collider = existingNodes.find(n => {
      if (n.id === sourceNode.id) return false;
      const nx = n.position.x;
      const ny = n.position.y;
      const nw = n.width || 320;
      const nh = n.height || 220;
      return x < nx + nw + pad && x + width + pad > nx && y < ny + nh + pad && y + height + pad > ny;
    });
    y = collider ? Math.round(collider.position.y + (collider.height || 220) + 48) : y + height + 48;
  }
  return { x, y };
}

export async function exportAndAttachCodeProjectMp4(args: {
  sourceNode: Readonly<WorkflowNode>;
  existingNodes?: readonly WorkflowNode[];
  project: CodeProjectState;
  revision: CodeProjectRevision;
  applyOps: (ops: WorkflowDocumentOperation[]) => boolean;
  updateMetadata: (patch: { codeProject: CodeProjectState }) => boolean;
  signal?: AbortSignal;
  onProgress?: (progress: CodeProjectExportProgress) => void;
}): Promise<{ exportResult: CodeProjectExportResult; videoNodeId: string; storageKey: string; fileName: string }> {
  const { sourceNode, existingNodes = [], project, revision, applyOps, updateMetadata, signal, onProgress } = args;
  const exportResult = await renderCodeProjectToMp4(revision, { signal, onProgress });
  const baseName = (project.entrypoint || 'motion').replace(/\.html$/i, '').replace(/[\\/:*?"<>|]+/g, '-');
  const fileName = `${baseName}_v${revision.version}.mp4`;
  const file = new File([exportResult.blob], fileName, { type: 'video/mp4' });
  const media = await ingestWorkflowMedia(file);

  const videoNodeId = `code-mp4-${nanoid(8)}`;
  const fitted = fitWorkflowMediaSize('video', media.naturalWidth || exportResult.width, media.naturalHeight || exportResult.height);
  const slot = findNonOverlappingSlot(sourceNode, fitted.width, fitted.height, existingNodes);
  const videoNode = createWorkflowNode(
    videoNodeId,
    'video',
    slot,
    {
      storageKey: media.storageKey,
      posterStorageKey: media.posterStorageKey,
      name: fileName,
      mimeType: 'video/mp4',
      bytes: media.bytes,
      naturalWidth: media.naturalWidth || exportResult.width,
      naturalHeight: media.naturalHeight || exportResult.height,
      durationMs: media.durationMs || Math.round(exportResult.durationSec * 1000),
      status: 'success',
    },
  );
  videoNode.title = `${project.title || '代码动画'} v${revision.version} · MP4 (${exportResult.codec.toUpperCase()})`;
  videoNode.width = fitted.width;
  videoNode.height = fitted.height;

  const ops: WorkflowDocumentOperation[] = [
    { type: 'add_node', node: videoNode },
    { type: 'connect_nodes', fromNodeId: sourceNode.id, toNodeId: videoNodeId, kind: 'data' },
  ];
  applyOps(ops);
  releaseWorkflowMediaRecord(media.storageKey);

  // Stamp durable renderedArtifactId onto the exported CodeProjectRevision (AGENTS.md §1.1)
  const nextProject: CodeProjectState = {
    ...project,
    revisions: project.revisions.map(rev =>
      rev.version === revision.version ? { ...rev, renderedArtifactId: media.storageKey } : rev,
    ),
  };
  updateMetadata({ codeProject: nextProject });

  return { exportResult, videoNodeId, storageKey: media.storageKey, fileName };
}
