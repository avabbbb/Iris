// A1 方案 A：MagicOS「真实素材第一分钟」扩展到视频 & 杂乱素材文件夹（100% 本机 $0 确定性算法）
// - 视频：本机 <video> + <canvas> 真实按 4 个时间点（12% / 38% / 64% / 88%）抽取关键帧 PNG，自动归进折叠候选/镜头栈，零画布垃圾场。
// - 杂乱多文件 / 文件夹：支持 webkitGetAsEntry 递归拖入文件夹，直连既有 services/assetTriage.ts 去重、隔离坏文件、修复异常 JSON 与奇数尺寸！
import { triageAssetBatch, type AssetTriageManifest, type TriagedAssetEntry, type TriageInputFile } from './assetTriage';

export interface ExtractedVideoKeyframe {
  index: number;
  timeSec: number;
  label: string;
  dataUrl: string;
  width: number;
  height: number;
}

export interface VideoKeyframeExtractResult {
  frames: ExtractedVideoKeyframe[];
  durationSec: number;
  naturalWidth: number;
  naturalHeight: number;
  decodedLive: boolean;
}

export interface DroppedBatchTriageResult {
  manifest: AssetTriageManifest;
  /** 去重后真正有效的图片 / 视频文件（绝不把重复垃圾或损坏伪装文件倾倒进画布） */
  keptMediaFiles: File[];
  /** 已去重数量 */
  duplicateCount: number;
  /** 已隔离损坏 / 伪装 / 空文件数量 */
  quarantinedCount: number;
  /** 已自动修复（如坏 JSON）数量 */
  repairedCount: number;
  /** 写入画布单张紧凑回执卡的 Markdown 摘要 */
  summaryMarkdown: string;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/**
 * 在浏览器本地对真实视频文件按比例抽取 count 帧关键帧（$0，零上传）。
 * 若运行环境不支持视频解码（如 jsdom 或浏览器不支持特定编码），返回 decodedLive: false，
 * 交给调用方干净降级而不抛异常。
 */
export async function extractLocalVideoKeyframes(
  videoUrl: string | null,
  count = 4,
): Promise<VideoKeyframeExtractResult> {
  if (!videoUrl || typeof document === 'undefined' || typeof HTMLVideoElement === 'undefined') {
    return { frames: [], durationSec: 0, naturalWidth: 0, naturalHeight: 0, decodedLive: false };
  }

  return new Promise<VideoKeyframeExtractResult>(resolve => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';

    let settled = false;
    const finish = (res: VideoKeyframeExtractResult) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      video.pause();
      video.removeAttribute('src');
      video.load();
      resolve(res);
    };

    const timeoutId = window.setTimeout(() => {
      finish({ frames: [], durationSec: 0, naturalWidth: 0, naturalHeight: 0, decodedLive: false });
    }, 8000);

    video.onerror = () => {
      finish({ frames: [], durationSec: 0, naturalWidth: 0, naturalHeight: 0, decodedLive: false });
    };

    video.onloadeddata = () => {
      void (async () => {
        try {
          const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 4;
          const natW = video.videoWidth || 640;
          const natH = video.videoHeight || 360;
          const maxW = 420;
          const scale = Math.min(1, maxW / Math.max(1, natW));
          const w = Math.max(16, Math.round(natW * scale));
          const h = Math.max(16, Math.round(natH * scale));

          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            finish({ frames: [], durationSec: duration, naturalWidth: natW, naturalHeight: natH, decodedLive: false });
            return;
          }

          const ratios = count === 4 ? [0.12, 0.38, 0.64, 0.88] : Array.from({ length: count }, (_, i) => (i + 0.5) / count);
          const frames: ExtractedVideoKeyframe[] = [];

          for (let idx = 0; idx < ratios.length; idx++) {
            const targetSec = Math.min(Math.max(0.05, duration * ratios[idx]), Math.max(0.05, duration - 0.05));
            await new Promise<void>(seekDone => {
              const onSeeked = () => {
                video.removeEventListener('seeked', onSeeked);
                seekDone();
              };
              video.addEventListener('seeked', onSeeked, { once: true });
              try {
                video.currentTime = targetSec;
              } catch {
                seekDone();
              }
              window.setTimeout(seekDone, 900);
            });
            ctx.drawImage(video, 0, 0, w, h);
            frames.push({
              index: idx,
              timeSec: Number(targetSec.toFixed(2)),
              label: `KF ${idx + 1} · ${formatClock(targetSec)}`,
              dataUrl: canvas.toDataURL('image/png'),
              width: w,
              height: h,
            });
          }

          finish({
            frames,
            durationSec: Number(duration.toFixed(2)),
            naturalWidth: natW,
            naturalHeight: natH,
            decodedLive: frames.length > 0,
          });
        } catch {
          finish({ frames: [], durationSec: 0, naturalWidth: 0, naturalHeight: 0, decodedLive: false });
        }
      })();
    };

    video.src = videoUrl;
  });
}

/** 递归读取用户拖入的文件夹（支持 webkitGetAsEntry），普通浏览器环境无缝退回到 dataTransfer.files */
export async function collectDroppedFilesIncludingFolders(
  dataTransfer: DataTransfer | null | undefined,
  maxFiles = 48,
): Promise<File[]> {
  if (!dataTransfer) return [];
  const items = Array.from(dataTransfer.items || []);
  const entries = items
    .map(item => (item as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => Boolean(entry));

  const hasDirectory = entries.some(entry => entry.isDirectory);
  if (!hasDirectory) {
    return Array.from(dataTransfer.files || []).slice(0, maxFiles);
  }

  const collected: File[] = [];
  const walk = async (entry: FileSystemEntry, prefix = ''): Promise<void> => {
    if (collected.length >= maxFiles) return;
    if (entry.isFile) {
      const fileEntry = entry as FileSystemFileEntry;
      await new Promise<void>(resolve => {
        fileEntry.file(
          file => {
            if (collected.length < maxFiles) {
              if (prefix && !file.name.includes('/')) {
                Object.defineProperty(file, 'webkitRelativePath', { value: `${prefix}${file.name}`, configurable: true });
              }
              collected.push(file);
            }
            resolve();
          },
          () => resolve(),
        );
      });
      return;
    }
    if (entry.isDirectory) {
      const dirEntry = entry as FileSystemDirectoryEntry;
      const reader = dirEntry.createReader();
      await new Promise<void>(resolve => {
        const readNext = () => {
          reader.readEntries(
            children => {
              if (!children.length) { resolve(); return; }
              void (async () => {
                for (const child of children) {
                  await walk(child, `${prefix}${entry.name}/`);
                  if (collected.length >= maxFiles) break;
                }
                readNext();
              })();
            },
            () => resolve(),
          );
        };
        readNext();
      });
    }
  };

  for (const entry of entries) {
    await walk(entry);
    if (collected.length >= maxFiles) break;
  }
  return collected;
}

async function readFileBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') {
    const buf = await file.arrayBuffer();
    return new Uint8Array(buf);
  }
  return new Promise<Uint8Array>(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array((reader.result as ArrayBuffer) || new ArrayBuffer(0)));
    reader.onerror = () => resolve(new Uint8Array(0));
    reader.readAsArrayBuffer(file);
  });
}

/** 回执里的「已修复」说明按真实修复内容写，不能把所有修复都叫「修复语法」。 */
export function describeRepair(entry: TriagedAssetEntry, zh: boolean): string {
  if (entry.repairedJsonText) return zh ? '已生成去掉尾逗号的 JSON 修复版（原文件不动）' : 'Trailing-comma JSON repaired (original kept)';
  if (entry.ffmpegNormalizeFilter) {
    return zh
      ? `奇数宽高，转视频前需补齐偶数边（${entry.ffmpegNormalizeFilter}）；图片本身照常可用`
      : `Odd dimensions: pad to even before H.264 encoding (${entry.ffmpegNormalizeFilter}); the image itself is fine`;
  }
  return zh ? '已自动修复' : 'Auto-repaired';
}

/**
 * 对用户拖入的杂乱多文件 / 文件夹执行真实本地 $0 分诊（复用既有 services/assetTriage.ts）：
 * - 按真实文件头识别伪装扩展名与空/截断损坏文件
 * - 按 SHA-256 指纹自动去重，只把唯一有效媒体放进画布
 * - 修复尾逗号坏 JSON
 * - 导入图片不做 H.264 偶数边检查：那条规则只适用于用 libx264 (yuv420p) 编码视频，
 *   奇数宽高的图片照常导入（2026-12-10 修：此前奇数尺寸图被标成 repaired 后被丢掉，
 *   回执还误写「已自动修复语法」）
 */
export async function triageDroppedFilesBatch(
  files: readonly File[],
  language: 'en' | 'zho' = 'zho',
): Promise<DroppedBatchTriageResult> {
  const zh = language === 'zho';
  const inputs: TriageInputFile[] = [];
  const fileByPath = new Map<string, File>();

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name || `file_${i + 1}`;
    const uniquePath = fileByPath.has(rel) ? `${i + 1}_${rel}` : rel;
    fileByPath.set(uniquePath, f);
    inputs.push({ path: uniquePath, bytes: await readFileBytes(f) });
  }

  const manifest = await triageAssetBatch(inputs, {
    quarantineExtensionMismatch: true,
    // 偶数边约束属于视频编码，不属于图片导入；画布里的奇数尺寸图片完全合法。
    checkH264EvenDimensions: false,
  });

  const keptMediaFiles: File[] = [];
  const mediaMimePrefix = /^(image|video|audio)\//;

  for (const entry of manifest.assets) {
    // 'repaired' 也保留：修复的是附带问题（例如配置 JSON），媒体本身可用；只有隔离项和重复项不进画布。
    if (entry.status === 'quarantined' || entry.duplicateOf) continue;
    const orig = fileByPath.get(entry.originalPath);
    if (!orig) continue;
    if (mediaMimePrefix.test(entry.trueMime) || mediaMimePrefix.test(orig.type)) {
      keptMediaFiles.push(orig);
    }
  }

  const nonDuplicateQuarantined = manifest.assets.filter(a => a.status === 'quarantined' && !a.duplicateOf);
  const quarantinedLines = nonDuplicateQuarantined
    .slice(0, 6)
    .map(a => `- \`${a.fileName}\`：${a.issues.map(i => i.reason).join('；')}`);

  const repairedLines = manifest.assets
    .filter(a => a.status === 'repaired')
    .slice(0, 4)
    .map(a => `- \`${a.fileName}\`：${describeRepair(a, zh)}`);

  const summaryMarkdown = zh
    ? [
        `## 素材分诊回执（本机 $0 · 共 ${manifest.summary.totalFiles} 个文件）`,
        `- 保留有效媒体：**${keptMediaFiles.length}** 个${keptMediaFiles.length > 3 ? '（已自动折叠成堆，避免画布凌乱）' : ''}`,
        `- 内容指纹去重：**${manifest.summary.duplicatesFound}** 个`,
        `- 隔离损坏 / 伪装：**${nonDuplicateQuarantined.length}** 个`,
        `- 自动修复配置：**${manifest.summary.repairedFiles}** 个`,
        ...(quarantinedLines.length ? ['', '**已隔离项（未污染画布）**', ...quarantinedLines] : []),
        ...(repairedLines.length ? ['', '**已修复项**', ...repairedLines] : []),
      ].join('\n')
    : [
        `## Asset Triage Receipt (Local $0 · ${manifest.summary.totalFiles} files)`,
        `- Clean media kept: **${keptMediaFiles.length}**${keptMediaFiles.length > 3 ? ' (collapsed into a stack)' : ''}`,
        `- Duplicates skipped: **${manifest.summary.duplicatesFound}**`,
        `- Quarantined: **${nonDuplicateQuarantined.length}**`,
        `- Auto-repaired: **${manifest.summary.repairedFiles}**`,
        ...(quarantinedLines.length ? ['', '**Quarantined**', ...quarantinedLines] : []),
      ].join('\n');

  return {
    manifest,
    keptMediaFiles,
    duplicateCount: manifest.summary.duplicatesFound,
    quarantinedCount: nonDuplicateQuarantined.length,
    repairedCount: manifest.summary.repairedFiles,
    summaryMarkdown,
  };
}
