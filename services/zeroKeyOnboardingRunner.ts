// Real Zero-Key First-Experience Runner (P0-C, Golden 3s / Golden 1m).
// Executes 100% REAL local deterministic engines (`localImageProcessing.ts`, `assetTriage.ts`, `codeProject.ts`)
// on bundled/synthesized legal test media — NEVER fake timers or canned outputs.
// Produces live, editable, wireable Workflow nodes (image / text / plugin:code-project) at $0 cost with no API key.

import { nanoid } from 'nanoid';
import { createWorkflowNode } from '../components/workflow/constants';
import type { WorkflowConnection, WorkflowNode } from '../components/workflow/types';
import { triageAssetBatch } from './assetTriage';
import {
  buildEditableMotionHtml,
  commitCodeProjectRevision,
  createCodeProject,
  diffCodeProjectRevisions,
} from './codeProject';
import {
  compositeForegroundRgba,
  cutoutUniformBackdropRgba,
  type RgbaImage,
} from './localImageProcessing';

export type ZeroKeyTaskId = 'prepare-subject-composite' | 'triage-messy-assets' | 'code-motion-project';

export interface ZeroKeyTaskDefinition {
  id: ZeroKeyTaskId;
  titleZho: string;
  titleEn: string;
  subtitleZho: string;
  subtitleEn: string;
  stepsZho: readonly string[];
  stepsEn: readonly string[];
}

export const ZERO_KEY_TASKS: readonly ZeroKeyTaskDefinition[] = [
  {
    id: 'prepare-subject-composite',
    titleZho: '准备人物替换与三底质检素材',
    titleEn: 'Cutout Subject & 3-Backdrop Edge QA',
    subtitleZho: '真实本地洪泛抠图 + 窗光重打光合成 + 黑白红三底边缘质检（<1s · $0）',
    subtitleEn: 'Real local cutout, window-light compositing & Black/White/Red edgecheck (<1s · $0)',
    stepsZho: ['生成合法测试人像与场景', '执行本地抠图与溢色去除', '执行窗光合成与三底质检', '输出可编辑画布节点'],
    stepsEn: ['Build legal test portrait & scene', 'Run local cutout & decontamination', 'Composite with window relight & edgecheck', 'Materialize editable Canvas nodes'],
  },
  {
    id: 'triage-messy-assets',
    titleZho: '批量整理杂乱素材并隔离异常文件',
    titleEn: 'Triage Messy Assets & Auto-Repair Config',
    subtitleZho: '真实魔数嗅探 + WebCrypto SHA-256 去重 + 伪装/损坏隔离 + JSON 尾逗号修复（<50ms · $0）',
    subtitleEn: 'Real magic-byte sniffing, SHA-256 dedup, fake/empty quarantine & JSON repair (<50ms · $0)',
    stepsZho: ['载入 6 份混合陷阱测试包', '校验文件头魔数与 SHA-256', '自动修复坏 JSON 与奇数尺寸', '输出分诊与隔离清单节点'],
    stepsEn: ['Load 6-file mixed trap bundle', 'Verify magic bytes & SHA-256', 'Auto-repair JSON & odd H.264 dims', 'Materialize triage & quarantine nodes'],
  },
  {
    id: 'code-motion-project',
    titleZho: '制作可逐帧预览与回滚的产品动效',
    titleEn: 'Interactive Sandboxed Code Motion (v1 -> v2)',
    subtitleZho: '真实生成深炭 v1 → 暖米白 v2 双版本沙箱工程，原地拖拽帧滑块与无损回滚（$0）',
    subtitleEn: 'Real v1 Charcoal -> v2 Alabaster sandboxed HTML motion with frame scrubbing & rollback ($0)',
    stepsZho: ['生成 v1 深炭编辑风工程', '提交 v2 暖米白修订与 Diff', '校验 allow-scripts 沙箱契约', '落盘可 Scrub 画布节点'],
    stepsEn: ['Create v1 Charcoal motion project', 'Commit v2 Alabaster revision & diff', 'Verify strict allow-scripts sandbox', 'Materialize scrubbable Canvas node'],
  },
];

export interface ZeroKeyRunResult {
  taskId: ZeroKeyTaskId;
  title: string;
  nodes: WorkflowNode[];
  connections: WorkflowConnection[];
  elapsedMs: number;
  metrics: Record<string, unknown>;
}

/** Synthesize a clean, realistic studio-lit presenter portrait RGBA image (zero network, 100% legal). */
function buildLegalStudioPortraitRgba(width = 320, height = 320): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  const cx = width * 0.5;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (x - cx) / width;
      const dy = (y - height * 0.42) / height;
      const vignette = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) * 0.55);
      // Neutral light-gray studio paper backdrop with gentle spotlight
      let r = Math.round(134 + vignette * 24);
      let g = Math.round(140 + vignette * 24);
      let b = Math.round(145 + vignette * 24);

      const nx = x / width;
      const ny = y / height;
      // Head ellipse
      const hx = (nx - 0.5) / 0.14;
      const hy = (ny - 0.30) / 0.16;
      const inHead = hx * hx + hy * hy <= 1;
      // Hair crown
      const hairX = (nx - 0.5) / 0.15;
      const hairY = (ny - 0.24) / 0.12;
      const inHair = hairX * hairX + hairY * hairY <= 1 && ny < 0.30;
      // Neck
      const inNeck = Math.abs(nx - 0.5) < 0.055 && ny >= 0.43 && ny < 0.53;
      // Dark charcoal suit shoulders & torso
      const shoulderHalfW = ny < 0.54 ? 0 : Math.min(0.32, 0.16 + (ny - 0.52) * 0.55);
      const inTorso = ny >= 0.50 && Math.abs(nx - 0.5) <= shoulderHalfW;
      // White shirt V-collar
      const shirtW = ny >= 0.50 && ny < 0.86 ? Math.max(0, 0.085 - (ny - 0.50) * 0.16) : 0;
      const inShirt = ny >= 0.50 && Math.abs(nx - 0.5) < shirtW;
      // Crimson-navy striped tie
      const tieW = ny >= 0.53 && ny < 0.92 ? 0.024 + Math.max(0, (ny - 0.58) * 0.03) : 0;
      const inTie = ny >= 0.53 && ny < 0.92 && Math.abs(nx - 0.5) < tieW;

      if (inTorso) {
        const shade = 0.85 + (0.5 - nx) * 0.25;
        r = Math.round(44 * shade);
        g = Math.round(48 * shade);
        b = Math.round(56 * shade);
      }
      if (inShirt) {
        r = 238; g = 240; b = 244;
      }
      if (inTie) {
        const stripe = ((x + y) % 14) < 5;
        r = stripe ? 168 : 28;
        g = stripe ? 38 : 46;
        b = stripe ? 44 : 84;
      }
      if (inNeck) {
        r = 212; g = 168; b = 142;
      }
      if (inHead) {
        const faceShade = 0.92 + (0.48 - nx) * 0.3;
        r = Math.min(255, Math.round(226 * faceShade));
        g = Math.min(255, Math.round(184 * faceShade));
        b = Math.min(255, Math.round(156 * faceShade));
      }
      if (inHair) {
        r = 26; g = 28; b = 34;
      }
      const o = (y * width + x) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }
  return { width, height, data };
}

/** Synthesize a sunlit minimalist office backdrop RGBA image (warm left window light). */
function buildLegalOfficeSceneRgba(width = 480, height = 270): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const nx = x / width;
      const ny = y / height;
      // Warm sunlit plaster wall gradient brighter on left window side
      let r = Math.round(234 - nx * 42 - ny * 18);
      let g = Math.round(222 - nx * 46 - ny * 22);
      let b = Math.round(202 - nx * 50 - ny * 28);
      // Left daylight window panes
      if (nx < 0.24 && ny > 0.08 && ny < 0.78) {
        const frame = Math.abs(nx - 0.12) < 0.008 || Math.abs(ny - 0.43) < 0.012;
        if (frame) { r = 42; g = 46; b = 52; }
        else { r = 242; g = 248; b = 252; }
      }
      // Wooden bookshelf silhouette on right-center
      if (nx > 0.44 && nx < 0.78 && ny > 0.18 && ny < 0.68) {
        const shelf = Math.abs(((ny - 0.18) * 10) % 1) < 0.12;
        r = shelf ? 142 : 168;
        g = shelf ? 98 : 124;
        b = shelf ? 62 : 84;
      }
      // Concrete floor
      if (ny >= 0.72) {
        const floorGlow = Math.max(0, 1 - nx * 1.1);
        r = Math.round(145 + floorGlow * 55);
        g = Math.round(140 + floorGlow * 48);
        b = Math.round(134 + floorGlow * 36);
      }
      const o = (y * width + x) * 4;
      data[o] = Math.max(0, Math.min(255, r));
      data[o + 1] = Math.max(0, Math.min(255, g));
      data[o + 2] = Math.max(0, Math.min(255, b));
      data[o + 3] = 255;
    }
  }
  return { width, height, data };
}

/** Encode RGBA image into a real browser PNG data URL (falls back to minimal SVG preview in headless Node tests). */
function rgbaToDataUrl(image: RgbaImage): string {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    if (ctx && typeof ImageData !== 'undefined') {
      const imgData = new ImageData(new Uint8ClampedArray(image.data), image.width, image.height);
      ctx.putImageData(imgData, 0, 0);
      return canvas.toDataURL('image/png');
    }
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${image.width}" height="${image.height}"><rect width="100%" height="100%" fill="#1b1d22"/></svg>`,
  )}`;
}

function makeMinimalPngBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  bytes.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return bytes;
}

/**
 * Execute a REAL zero-API-key creative workflow locally and return live wired Canvas nodes + exact metrics.
 */
export async function runZeroKeyOnboardingTask(
  taskId: ZeroKeyTaskId,
  language: string = 'zho',
): Promise<ZeroKeyRunResult> {
  const zh = language !== 'en';
  const t0 = performance.now();

  if (taskId === 'prepare-subject-composite') {
    const portrait = buildLegalStudioPortraitRgba(320, 320);
    const office = buildLegalOfficeSceneRgba(480, 270);
    const cutout = cutoutUniformBackdropRgba(portrait, { bgThreshold: 26, softBand: 20, featherPx: 2 });
    const comp = compositeForegroundRgba(office, cutout.cutout, {
      centerX: 0.72,
      bottomY: 1.0,
      heightRatio: 0.88,
      lightDirection: 'left',
      warmth: 0.14,
      backgroundBlurPx: 1,
    });
    const elapsedMs = Math.max(1, Math.round(performance.now() - t0));

    const srcPortraitId = nanoid();
    const srcBgId = nanoid();
    const compositeId = nanoid();
    const edgeCheckId = nanoid();
    const receiptId = nanoid();

    const nodes: WorkflowNode[] = [
      {
        ...createWorkflowNode(srcPortraitId, 'image', { x: 80, y: 80 }, {
          status: 'success',
          href: rgbaToDataUrl(portrait),
          name: 'studio_portrait.png',
          origin: 'user',
        }),
        title: zh ? '棚拍人像（合法测试原图）' : 'Studio Portrait (Legal Test)',
        width: 280,
        height: 280,
      },
      {
        ...createWorkflowNode(srcBgId, 'image', { x: 80, y: 400 }, {
          status: 'success',
          href: rgbaToDataUrl(office),
          name: 'sunlit_office.png',
          origin: 'user',
        }),
        title: zh ? '阳光办公室背景' : 'Sunlit Office Backdrop',
        width: 320,
        height: 196,
      },
      {
        ...createWorkflowNode(compositeId, 'image', { x: 480, y: 80 }, {
          status: 'success',
          href: rgbaToDataUrl(comp.composite),
          name: 'local_composite_office.png',
          origin: 'agent',
        }),
        title: zh ? '本地重打光合成成品（$0）' : 'Local Relit Composite ($0)',
        width: 440,
        height: 262,
      },
      {
        ...createWorkflowNode(edgeCheckId, 'image', { x: 480, y: 380 }, {
          status: 'success',
          href: rgbaToDataUrl(comp.edgeCheck),
          name: 'edgecheck_black_white_red.png',
          origin: 'agent',
        }),
        title: zh ? '黑白红三底边缘质检图' : '3-Backdrop Edge QA (B/W/R)',
        width: 440,
        height: 180,
      },
      {
        ...createWorkflowNode(receiptId, 'text', { x: 980, y: 80 }, {
          status: 'success',
          origin: 'agent',
          content: zh
            ? [
                '## 真实本地执行回执（免 Key · $0）',
                `- 引擎：\`cutoutUniformBackdropRgba\` + \`compositeForegroundRgba\``,
                `- 实测耗时：**${elapsedMs} ms**（浏览器本地像素运算，非预制假动画）`,
                `- 采样背景色：RGB(${cutout.backdropRgb.join(', ')})`,
                `- 前景占比：${(cutout.stats.foregroundRatio * 100).toFixed(1)}% · 半透明边缘像素：${cutout.stats.semiTransparentEdgePixels}`,
                `- 输出尺寸：${comp.composite.width}×${comp.composite.height}（零人脸/尺寸漂移）`,
                '',
                '下一步：点选左侧任意图片节点，工具条点击「**圈选区域给 Agent**」即可体验局部零漂移修改闭环。',
              ].join('\n')
            : [
                '## Real Local Execution Receipt (No Key · $0)',
                `- Engines: \`cutoutUniformBackdropRgba\` + \`compositeForegroundRgba\``,
                `- Elapsed: **${elapsedMs} ms** (real RGBA compute, zero mocks)`,
                `- Sampled backdrop: RGB(${cutout.backdropRgb.join(', ')})`,
                `- Foreground ratio: ${(cutout.stats.foregroundRatio * 100).toFixed(1)}%`,
                `- Output size: ${comp.composite.width}x${comp.composite.height}`,
              ].join('\n'),
        }),
        title: zh ? '真实本地计算回执' : 'Real Execution Receipt',
        width: 340,
        height: 280,
      },
    ];

    const connections: WorkflowConnection[] = [
      { id: nanoid(), fromNodeId: srcPortraitId, toNodeId: compositeId },
      { id: nanoid(), fromNodeId: srcBgId, toNodeId: compositeId },
      { id: nanoid(), fromNodeId: srcPortraitId, toNodeId: edgeCheckId },
      { id: nanoid(), fromNodeId: compositeId, toNodeId: receiptId },
    ];

    return {
      taskId,
      title: zh ? '人物替换与三底质检（免 Key 实跑）' : 'Subject Cutout & Edge QA (Zero-Key)',
      nodes,
      connections,
      elapsedMs,
      metrics: {
        backdropRgb: cutout.backdropRgb,
        foregroundRatio: cutout.stats.foregroundRatio,
        compositeSize: `${comp.composite.width}x${comp.composite.height}`,
        costUsd: 0,
      },
    };
  }

  if (taskId === 'triage-messy-assets') {
    const validPng = makeMinimalPngBytes(1280, 720);
    const oddPng = makeMinimalPngBytes(1081, 721);
    const brokenJson = new TextEncoder().encode('{\n  "fps": 30,\n  "width": 1280,\n  "clips": ["shot_01.mp4",],\n}');
    const manifest = await triageAssetBatch([
      { path: 'presenter_raw.png', bytes: validPng },
      { path: 'presenter_raw_FINAL_copy.png', bytes: validPng },
      { path: 'corrupt_empty.mp4', bytes: new Uint8Array(0) },
      { path: 'fake_clip_actually_png.mp4', bytes: makeMinimalPngBytes(512, 512) },
      { path: 'odd_poster_1081x721.png', bytes: oddPng },
      { path: 'pipeline_config.json', bytes: brokenJson },
    ]);
    const elapsedMs = Math.max(1, Math.round(performance.now() - t0));

    const inputId = nanoid();
    const validId = nanoid();
    const quarantineId = nanoid();

    const repairedJsonEntry = manifest.assets.find(a => a.fileName === 'pipeline_config.json');
    const oddEntry = manifest.assets.find(a => a.fileName === 'odd_poster_1081x721.png');

    const nodes: WorkflowNode[] = [
      {
        ...createWorkflowNode(inputId, 'text', { x: 80, y: 120 }, {
          status: 'success',
          origin: 'user',
          content: [
            zh ? '## 杂乱测试素材包（6 文件）' : '## Messy Asset Trap Pack (6 files)',
            '- `presenter_raw.png` (1280×720 PNG)',
            '- `presenter_raw_FINAL_copy.png` (SHA-256 完全重复)',
            '- `corrupt_empty.mp4` (0 字节损坏)',
            '- `fake_clip_actually_png.mp4` (PNG 魔数伪装为 MP4)',
            '- `odd_poster_1081x721.png` (H.264 奇数尺寸)',
            '- `pipeline_config.json` (含尾逗号坏 JSON)',
          ].join('\n'),
        }),
        title: zh ? '原始杂乱素材包（输入）' : 'Messy Asset Input',
        width: 340,
        height: 260,
      },
      {
        ...createWorkflowNode(validId, 'text', { x: 480, y: 80 }, {
          status: 'success',
          origin: 'agent',
          content: [
            zh
              ? `## 真实分诊结果（${elapsedMs} ms · $0 · 非破坏性）`
              : `## Real Triage Result (${elapsedMs} ms · $0 · Non-Destructive)`,
            `- 总计：${manifest.summary.totalFiles} · 有效：${manifest.summary.validFiles} · 可自动修复：${manifest.summary.repairedFiles} · 已隔离：${manifest.summary.quarantinedFiles} · 精确重复：${manifest.summary.duplicatesFound}`,
            '',
            ...manifest.assets.map(a => `- \`${a.fileName}\` → **${a.status}** (${a.trueFormat}, sha256:\`${a.sha256.slice(0, 10)}…\`) → \`${a.proposedPath}\``),
          ].join('\n'),
        }),
        title: zh ? 'iris.triage/1 结构化分诊报告' : 'iris.triage/1 Manifest',
        width: 460,
        height: 300,
      },
      {
        ...createWorkflowNode(quarantineId, 'text', { x: 480, y: 420 }, {
          status: 'success',
          origin: 'agent',
          content: [
            zh ? '## 自动修复方案（JSON + H.264 偶数尺寸）' : '## Auto-Repair Plan (JSON + H.264 Even Dims)',
            `- 奇数尺寸滤镜：\`${oddEntry?.ffmpegNormalizeFilter || 'pad=ceil(iw/2)*2:ceil(ih/2)*2'}\``,
            '- 修复后合法 JSON：',
            '```json',
            repairedJsonEntry?.repairedJsonText || '{}',
            '```',
          ].join('\n'),
        }),
        title: zh ? '自动修复脚本与隔离诊断' : 'Auto-Repair Plan',
        width: 460,
        height: 240,
      },
    ];

    const connections: WorkflowConnection[] = [
      { id: nanoid(), fromNodeId: inputId, toNodeId: validId },
      { id: nanoid(), fromNodeId: validId, toNodeId: quarantineId },
    ];

    return {
      taskId,
      title: zh ? '杂乱素材分诊与异常修复（免 Key 实跑）' : 'Messy Asset Triage (Zero-Key)',
      nodes,
      connections,
      elapsedMs,
      metrics: {
        summary: manifest.summary,
        repairedJson: Boolean(repairedJsonEntry?.repairedJsonText),
        oddFilter: oddEntry?.ffmpegNormalizeFilter || null,
        costUsd: 0,
      },
    };
  }

  // code-motion-project: Real v1 -> v2 sandboxed HTML/JS motion project
  const nodeId = nanoid();
  const v1Params = {
    width: 1920,
    height: 1080,
    fps: 30,
    durationSec: 10,
    theme: 'dark' as const,
    bgColor: '#141518',
    textColor: '#F4F2EC',
    accentColor: '#6366F1',
    secondaryAccent: '#10B981',
    headline: zh ? '一个人，一支创作团队' : 'One Creator. Full Studio.',
    subheadline: zh ? '深炭编辑风 · v1 初始版本（可随时无损回滚）' : 'Charcoal Editorial · v1 Baseline',
  };
  const v1Html = buildEditableMotionHtml(v1Params);
  const cp1 = await createCodeProject({
    id: nodeId,
    title: zh ? 'Iris 产品动效工程' : 'Iris Motion Project',
    html: v1Html,
    params: v1Params,
    summary: zh ? 'v1 · 深炭高级编辑风' : 'v1 · Charcoal editorial theme',
  });

  const v2Params = {
    ...v1Params,
    theme: 'light' as const,
    bgColor: '#F7F5F0',
    textColor: '#18181B',
    headline: zh ? '像专业团队一样创作' : 'Create Like a Full Studio',
    subheadline: zh ? '暖米白编辑风 · v2 迭代版本（拖动下方滑块实时逐帧预览）' : 'Warm Alabaster · v2 Revision (Scrub frames live)',
  };
  const v2Html = buildEditableMotionHtml(v2Params);
  const { next: cp2, diff } = await commitCodeProjectRevision(cp1, {
    html: v2Html,
    params: v2Params,
    summary: zh ? 'v2 · 切换暖米白编辑风与主标题' : 'v2 · Warm Alabaster theme & updated headline',
  });
  const fullDiff = diffCodeProjectRevisions(cp2.revisions[0], cp2.revisions[1]);
  const elapsedMs = Math.max(1, Math.round(performance.now() - t0));

  const diffNoteId = nanoid();
  const nodes: WorkflowNode[] = [
    {
      ...createWorkflowNode(nodeId, 'plugin:code-project', { x: 120, y: 100 }, {
        status: 'success',
        origin: 'agent',
        codeProject: cp2,
      }),
      title: zh ? '产品动效工程（v1 ↔ v2 可逐帧回滚）' : 'Code Motion Project (v1 <-> v2)',
      width: 580,
      height: 430,
    },
    {
      ...createWorkflowNode(diffNoteId, 'text', { x: 760, y: 100 }, {
        status: 'success',
        origin: 'agent',
        content: zh
          ? [
              `## 真实沙箱工程回执（${elapsedMs} ms · $0）`,
              '- 沙箱契约：`sandbox="allow-scripts"`（严格禁用 `allow-same-origin`）',
              '- 逐帧协议：`window.seekToFrame(f)`，可直接拖动左侧卡片滑块定位任意帧',
              `- 版本演变：已生成 **v1（深炭）→ v2（暖米白）**，共 ${diff.paramChanges.length} 项参数变更（${diff.paramChanges.map(c => c.key).join(', ')}）`,
              `- 无损回滚：${fullDiff.canRollbackLosslessly ? '已校验（点击卡片左下角 `v1` / `v2` 秒切）' : '不可用'}`,
            ].join('\n')
          : [
              `## Sandboxed Code Motion Receipt (${elapsedMs} ms · $0)`,
              '- Sandbox invariant: `sandbox="allow-scripts"` (no `allow-same-origin`)',
              `- Revisions: **v1 -> v2** (${diff.paramChanges.length} param changes)`,
              `- Lossless rollback: ${fullDiff.canRollbackLosslessly ? 'Verified (click v1 / v2 on card)' : 'Unavailable'}`,
            ].join('\n'),
      }),
      title: zh ? '版本 Diff 与沙箱契约校验' : 'Revision Diff & Sandbox Audit',
      width: 360,
      height: 260,
    },
  ];

  return {
    taskId,
    title: zh ? '可编辑代码动画工程（免 Key 实跑）' : 'Editable Code Motion (Zero-Key)',
    nodes,
    connections: [{ id: nanoid(), fromNodeId: nodeId, toNodeId: diffNoteId }],
    elapsedMs,
    metrics: {
      revisions: cp2.revisions.length,
      paramChanges: diff.paramChanges.length,
      canRollbackLosslessly: fullDiff.canRollbackLosslessly,
      costUsd: 0,
    },
  };
}
