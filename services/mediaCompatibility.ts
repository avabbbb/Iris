/**
 * Deterministic Media Compatibility, Transcode/Compression & White-Model Depth Engine.
 *
 * Addresses the exact practical media bottlenecks creators hit before calling AI models:
 *   1. Unsupported camera video formats (10-bit / 4:2:2 / ProRes / HEVC / odd dimensions)
 *      -> detects incompatibility deterministically and generates a safe 8-bit 4:2:0 H.264
 *         FFmpeg transcode plan (for local Companion/Bridge) or browser WebCodecs fallback.
 *   2. Oversized RAW / giant JPEG / over-budget images
 *      -> calculates optimal even-dimension downscale + byte budget, and executes pure-TS
 *         area-averaging RGBA resize (preserving sharpness, never mutating originals).
 *   3. Video-to-White-Model / Structural Depth Proxy (`video_depth_white_model`)
 *      -> extracts clean clay/white-model structural reference frames (ambient shading +
 *         Sobel edge contours + depth-luma proxy) for Seedance / Kling / ControlNet routing.
 */

export type MediaIssueCode =
  | 'BIT_DEPTH_UNSUPPORTED'
  | 'CHROMA_SUBSAMPLING_UNSUPPORTED'
  | 'CODEC_UNSUPPORTED'
  | 'ODD_DIMENSIONS_H264'
  | 'RAW_CAMERA_FORMAT'
  | 'IMAGE_DIMENSIONS_EXCEEDED'
  | 'FILE_SIZE_EXCEEDED';

export interface VideoProbeInput {
  filename: string;
  codec?: string;
  pixelFormat?: string;
  bitDepth?: number;
  chromaSubsampling?: '4:2:0' | '4:2:2' | '4:4:4' | string;
  width: number;
  height: number;
  fps?: number;
  durationSec?: number;
  bytes?: number;
}

export interface VideoCompatibilityReport {
  compatible: boolean;
  needsTranscode: boolean;
  issues: Array<{ code: MediaIssueCode; message: string }>;
  targetSpec: {
    codec: 'h264';
    pixelFormat: 'yuv420p';
    bitDepth: 8;
    chromaSubsampling: '4:2:0';
    width: number;
    height: number;
    crf: number;
  };
  /** Ready-to-run safe argument vector for local Companion/Bridge FFmpeg (NEVER shell-concatenated). */
  ffmpegArgs: string[];
  executionPath: 'passthrough' | 'local_companion_ffmpeg' | 'browser_webcodecs';
}

export interface ImageProbeInput {
  filename: string;
  mimeType?: string;
  width: number;
  height: number;
  bytes: number;
  maxEdgePx?: number;
  maxBytes?: number;
}

export interface ImageCompatibilityReport {
  compatible: boolean;
  needsCompress: boolean;
  isCameraRaw: boolean;
  issues: Array<{ code: MediaIssueCode; message: string }>;
  targetSpec: {
    width: number;
    height: number;
    format: 'image/jpeg' | 'image/png' | 'image/webp';
    quality: number;
    estimatedMaxBytes: number;
  };
  scaleRatio: number;
}

const CAMERA_RAW_EXT = /\.(cr2|cr3|nef|arw|dng|raf|orf|rw2|pef|srw|3fr|iiq)$/i;
const SAFE_VIDEO_CODECS = new Set(['h264', 'avc1', 'avc', 'libx264']);

function toEven(n: number): number {
  const rounded = Math.max(2, Math.round(n));
  return rounded % 2 === 0 ? rounded : rounded - 1;
}

/**
 * Inspect video stream metadata for 10-bit, 4:2:2 / 4:4:4 chroma, non-H.264 codecs,
 * odd H.264 dimensions, or oversized uploads, and produce a deterministic transcode plan.
 */
export function auditVideoCompatibility(
  probe: VideoProbeInput,
  limits: { maxEdgePx?: number; maxBytes?: number; targetCrf?: number } = {},
): VideoCompatibilityReport {
  const maxEdge = limits.maxEdgePx ?? 1920;
  const maxBytes = limits.maxBytes ?? 50 * 1024 * 1024;
  const crf = limits.targetCrf ?? 20;
  const issues: Array<{ code: MediaIssueCode; message: string }> = [];

  const pixFmt = String(probe.pixelFormat || '').toLowerCase();
  const codec = String(probe.codec || '').toLowerCase();
  const chroma = String(probe.chromaSubsampling || '');

  const isHighBit = (probe.bitDepth !== undefined && probe.bitDepth > 8)
    || /(10le|10be|12le|12be|16le|p010|yuv422p10|yuv420p10|yuv444p10)/i.test(pixFmt);
  if (isHighBit) {
    issues.push({
      code: 'BIT_DEPTH_UNSUPPORTED',
      message: `检测到高色深视频（${probe.bitDepth || 10}-bit / ${pixFmt || '10bit'}），多数浏览器与 AI 视频模型仅接受 8-bit yuv420p。`,
    });
  }

  const isNon420 = chroma === '4:2:2' || chroma === '4:4:4'
    || /(yuv422|yuv444|nv16|v210|rgb)/i.test(pixFmt);
  if (isNon420) {
    issues.push({
      code: 'CHROMA_SUBSAMPLING_UNSUPPORTED',
      message: `检测到 ${chroma || pixFmt} 色度采样，需转为 4:2:0 (yuv420p) 以兼容网页解码与生成模型。`,
    });
  }

  if (codec && !SAFE_VIDEO_CODECS.has(codec)) {
    issues.push({
      code: 'CODEC_UNSUPPORTED',
      message: `视频编码 ${probe.codec} 兼容性不足，建议转为 H.264 (libx264)。`,
    });
  }

  if (probe.width % 2 !== 0 || probe.height % 2 !== 0) {
    issues.push({
      code: 'ODD_DIMENSIONS_H264',
      message: `分辨率 ${probe.width}×${probe.height} 含奇数边长，H.264 4:2:0 编码要求偶数宽高。`,
    });
  }

  let targetW = probe.width;
  let targetH = probe.height;
  const longest = Math.max(targetW, targetH);
  if (longest > maxEdge) {
    const ratio = maxEdge / longest;
    targetW = toEven(targetW * ratio);
    targetH = toEven(targetH * ratio);
  } else {
    targetW = toEven(targetW);
    targetH = toEven(targetH);
  }

  if (probe.bytes !== undefined && probe.bytes > maxBytes) {
    issues.push({
      code: 'FILE_SIZE_EXCEEDED',
      message: `视频体积 ${(probe.bytes / (1024 * 1024)).toFixed(1)} MB 超过目标限制 ${(maxBytes / (1024 * 1024)).toFixed(0)} MB，需要压缩码率/尺寸。`,
    });
  }

  const needsTranscode = issues.length > 0;
  const vfParts: string[] = [];
  if (targetW !== probe.width || targetH !== probe.height) {
    vfParts.push(`scale=${targetW}:${targetH}:flags=lanczos`);
  }
  vfParts.push('format=yuv420p');

  const ffmpegArgs = needsTranscode
    ? [
        '-y',
        '-i', '<INPUT_PATH>',
        '-vf', vfParts.join(','),
        '-c:v', 'libx264',
        '-profile:v', 'high',
        '-level', '4.1',
        '-pix_fmt', 'yuv420p',
        '-crf', String(crf),
        '-preset', 'medium',
        '-movflags', '+faststart',
        '-c:a', 'aac',
        '-b:a', '128k',
        '<OUTPUT_PATH>',
      ]
    : [];

  // 10-bit 4:2:2 / ProRes camera footage requires local Companion FFmpeg; standard 8-bit oversize can use WebCodecs.
  const executionPath = !needsTranscode
    ? 'passthrough'
    : (isHighBit || isNon420 || /prores|dnx|mxf/i.test(codec) ? 'local_companion_ffmpeg' : 'browser_webcodecs');

  return {
    compatible: !needsTranscode,
    needsTranscode,
    issues,
    targetSpec: {
      codec: 'h264',
      pixelFormat: 'yuv420p',
      bitDepth: 8,
      chromaSubsampling: '4:2:0',
      width: targetW,
      height: targetH,
      crf,
    },
    ffmpegArgs,
    executionPath,
  };
}

/**
 * Inspect image metadata for camera RAW, oversized resolution, or byte-limit overflow,
 * and return an exact target resize/compression spec without mutating the original asset.
 */
export function auditImageCompatibility(probe: ImageProbeInput): ImageCompatibilityReport {
  const maxEdge = probe.maxEdgePx ?? 2048;
  const maxBytes = probe.maxBytes ?? 8 * 1024 * 1024;
  const issues: Array<{ code: MediaIssueCode; message: string }> = [];

  const isCameraRaw = CAMERA_RAW_EXT.test(probe.filename) || /raw|dng|cr2|cr3|arw|nef/i.test(probe.mimeType || '');
  if (isCameraRaw) {
    issues.push({
      code: 'RAW_CAMERA_FORMAT',
      message: `检测到相机 RAW 格式（${probe.filename}），AI 模型无法直读，需导出为兼容 JPEG/PNG 代理图。`,
    });
  }

  const longest = Math.max(probe.width, probe.height);
  let scaleRatio = 1;
  let targetW = probe.width;
  let targetH = probe.height;

  if (longest > maxEdge) {
    scaleRatio = maxEdge / longest;
    targetW = toEven(probe.width * scaleRatio);
    targetH = toEven(probe.height * scaleRatio);
    issues.push({
      code: 'IMAGE_DIMENSIONS_EXCEEDED',
      message: `图片尺寸 ${probe.width}×${probe.height} 超过 ${maxEdge}px，建议等比收敛至 ${targetW}×${targetH}。`,
    });
  }

  let quality = 0.88;
  if (probe.bytes > maxBytes) {
    issues.push({
      code: 'FILE_SIZE_EXCEEDED',
      message: `图片体积 ${(probe.bytes / (1024 * 1024)).toFixed(2)} MB 超出 ${(maxBytes / (1024 * 1024)).toFixed(1)} MB 上限，将自动压缩体积。`,
    });
    const ratio = maxBytes / probe.bytes;
    quality = Math.max(0.68, Math.min(0.88, Number((0.68 + ratio * 0.25).toFixed(2))));
  }

  const needsCompress = issues.length > 0;
  return {
    compatible: !needsCompress,
    needsCompress,
    isCameraRaw,
    issues,
    targetSpec: {
      width: targetW,
      height: targetH,
      format: probe.mimeType === 'image/png' && !isCameraRaw && probe.bytes <= maxBytes ? 'image/png' : 'image/jpeg',
      quality,
      estimatedMaxBytes: maxBytes,
    },
    scaleRatio: Number(scaleRatio.toFixed(4)),
  };
}

/**
 * Pure-TS deterministic area-averaging RGBA downscaler (zero Canvas/DOM dependency, works in
 * Workers, Node, and browser alike). Avoids aliasing when shrinking large 4K/8K photos.
 */
export function downscaleRgbaArea(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): Uint8ClampedArray {
  if (dstW <= 0 || dstH <= 0 || srcW <= 0 || srcH <= 0) {
    throw new Error('Invalid image dimensions for downscaleRgbaArea.');
  }
  if (srcW === dstW && srcH === dstH) return new Uint8ClampedArray(src);

  const dst = new Uint8ClampedArray(dstW * dstH * 4);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;

  for (let y = 0; y < dstH; y++) {
    const sy0 = y * scaleY;
    const sy1 = Math.min(srcH, (y + 1) * scaleY);
    const iy0 = Math.floor(sy0);
    const iy1 = Math.min(srcH - 1, Math.ceil(sy1) - 1);

    for (let x = 0; x < dstW; x++) {
      const sx0 = x * scaleX;
      const sx1 = Math.min(srcW, (x + 1) * scaleX);
      const ix0 = Math.floor(sx0);
      const ix1 = Math.min(srcW - 1, Math.ceil(sx1) - 1);

      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let wSum = 0;

      for (let sy = iy0; sy <= iy1; sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        if (wy <= 0) continue;
        const rowOff = sy * srcW * 4;
        for (let sx = ix0; sx <= ix1; sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          if (wx <= 0) continue;
          const weight = wx * wy;
          const idx = rowOff + sx * 4;
          r += src[idx] * weight;
          g += src[idx + 1] * weight;
          b += src[idx + 2] * weight;
          a += src[idx + 3] * weight;
          wSum += weight;
        }
      }

      const outIdx = (y * dstW + x) * 4;
      const inv = wSum > 0 ? 1 / wSum : 1;
      dst[outIdx] = Math.round(r * inv);
      dst[outIdx + 1] = Math.round(g * inv);
      dst[outIdx + 2] = Math.round(b * inv);
      dst[outIdx + 3] = Math.round(a * inv);
    }
  }
  return dst;
}

/**
 * Pure-TS deterministic Clay / White-Model Structural Reference Pass (`video_depth_white_model`).
 * Strips albedo color while preserving matte clay shading + crisp Sobel structural contours
 * so video models (Seedance / Kling) or ControlNet receive a clean, neutral white-model guide.
 */
export function renderWhiteModelClayRgba(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  options: { edgeStrength?: number; clayBase?: number } = {},
): Uint8ClampedArray {
  const edgeStrength = options.edgeStrength ?? 0.42;
  const clayBase = options.clayBase ?? 214;
  const n = width * height;
  const luma = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const idx = i * 4;
    luma[i] = 0.2126 * src[idx] + 0.7152 * src[idx + 1] + 0.0722 * src[idx + 2];
  }

  // Soft 3x3 box blur for smooth matte clay ambient occlusion shading
  const smooth = new Float32Array(n);
  for (let y = 0; y < height; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(width - 1, x + 1);
      smooth[y * width + x] = (
        luma[ym * width + xm] + luma[ym * width + x] + luma[ym * width + xp]
        + luma[y * width + xm] + luma[y * width + x] + luma[y * width + xp]
        + luma[yp * width + xm] + luma[yp * width + x] + luma[yp * width + xp]
      ) / 9;
    }
  }

  const out = new Uint8ClampedArray(n * 4);
  for (let y = 0; y < height; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(width - 1, x + 1);
      const i = y * width + x;

      // Sobel gradient for crisp structural silhouette / crease lines
      const gx = (
        -luma[ym * width + xm] + luma[ym * width + xp]
        - 2 * luma[y * width + xm] + 2 * luma[y * width + xp]
        - luma[yp * width + xm] + luma[yp * width + xp]
      );
      const gy = (
        -luma[ym * width + xm] - 2 * luma[ym * width + x] - luma[ym * width + xp]
        + luma[yp * width + xm] + 2 * luma[yp * width + x] + luma[yp * width + xp]
      );
      const grad = Math.min(255, Math.sqrt(gx * gx + gy * gy) * 0.45);

      // Matte neutral clay: lift shadows gently toward neutral clay gray + etch structural edges
      const shadedClay = clayBase * 0.45 + smooth[i] * 0.55;
      const val = Math.max(24, Math.min(248, Math.round(shadedClay - grad * edgeStrength)));
      const idx = i * 4;
      out[idx] = val;
      out[idx + 1] = val;
      out[idx + 2] = Math.min(252, val + 2); // subtle cool-neutral studio clay tint
      out[idx + 3] = src[idx + 3];
    }
  }
  return out;
}
