#!/usr/bin/env node
// ProductionSpec V1 → MP4（HyperFrames）。Node 侧渲染入口：Agent / Workflow 节点 / 本地 Worker 共用。
// 用法：
//   node scripts/render-production.mjs --spec spec.json --out out.mp4 [--project-dir dir] [--scale 0.5] [--quality draft|standard|high]
//     --project-dir  合成工程目录（index.html 写在这里）；spec 里 `static:<文件名>` 的素材放在 <dir>/assets/<文件名>
//     --scale        输出按比例缩放（draft 用）
// 合成由 services/reverse/productionComposition.ts 生成（Node ≥ 22.18 直接 import TS），@hyperframes/producer 逐帧渲染。
// 浏览器：PRODUCER_HEADLESS_SHELL_PATH；未设置时用 Playwright 的 Chromium（有的话）。FFmpeg：PATH 或 FFMPEG_PATH / FFPROBE_PATH。
// 输出一行 JSON：{ ok, output, frames, fps, width, height, durationMs, engine }。失败时退出码非 0。
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) throw new Error(`缺少 --${key} 的值`);
    out[key] = next;
    i += 1;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (!args.spec || !args.out) {
  process.stderr.write('用法: node scripts/render-production.mjs --spec spec.json --out out.mp4 [--project-dir dir]\n');
  process.exit(2);
}

const spec = JSON.parse(await readFile(path.resolve(args.spec), 'utf8'));
if (spec?.schemaVersion !== 1 || !Array.isArray(spec.shots)) {
  throw new Error('不是 ProductionSpec V1：需要 schemaVersion: 1 与 shots[]');
}
const scale = args.scale ? Number(args.scale) : 1;
if (!(scale > 0 && scale <= 1)) throw new Error('--scale 必须在 (0, 1] 之间');
const quality = ['draft', 'standard', 'high'].includes(args.quality) ? args.quality : 'standard';
const output = path.resolve(args.out);
const projectDir = path.resolve(args['project-dir'] ?? await mkdtemp(path.join(os.tmpdir(), 'iris-hyperframes-')));
await mkdir(projectDir, { recursive: true });
await mkdir(path.dirname(output), { recursive: true });

const { buildProductionComposition } = await import(path.join(ROOT, 'services/reverse/productionComposition.ts'));
const html = buildProductionComposition(spec, {
  mode: 'render',
  scale,
  resolveSrc: ref => (ref.startsWith('static:') ? `assets/${ref.slice('static:'.length)}` : ref),
});
await writeFile(path.join(projectDir, 'index.html'), html, 'utf8');

if (!process.env.PRODUCER_HEADLESS_SHELL_PATH) {
  try {
    const { chromium } = await import('playwright');
    const full = chromium.executablePath();
    // Playwright 常只装了 chrome-headless-shell（同一修订号的兄弟目录）。
    const shell = full && full.replace(/chromium-(\d+)/, 'chromium_headless_shell-$1').replace(/chrome-(linux|mac|win)\/chrome(\.exe)?$/, 'chrome-$1/headless_shell$2');
    const candidate = [shell, full].find(item => item && existsSync(item));
    if (candidate) process.env.PRODUCER_HEADLESS_SHELL_PATH = candidate;
  } catch { /* producer falls back to its own browser resolution */ }
}

const { createRenderJob, executeRenderJob } = await import('@hyperframes/producer');
const job = createRenderJob({ fps: spec.output.fps, quality, format: 'mp4', entryFile: 'index.html' });
let lastError = null;
await executeRenderJob(job, projectDir, output, (current, message) => {
  if (current?.status === 'failed') lastError = message;
  if (process.env.IRIS_RENDER_VERBOSE) process.stderr.write(`[hyperframes] ${Math.round(current?.progress ?? 0)}% ${message}\n`);
});
if (!existsSync(output)) throw new Error(`HyperFrames 未产出文件${lastError ? `：${lastError}` : ''}`);

const width = Math.max(2, Math.round((spec.output.width * scale) / 2) * 2);
const height = Math.max(2, Math.round((spec.output.height * scale) / 2) * 2);
process.stdout.write(JSON.stringify({
  ok: true,
  engine: 'hyperframes',
  output,
  frames: spec.output.durationFrames,
  fps: spec.output.fps,
  width,
  height,
  durationMs: Math.round((spec.output.durationFrames / spec.output.fps) * 1000),
}) + '\n');
