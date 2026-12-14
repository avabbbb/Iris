// Sandboxed Editable Code Project & Motion Revision Engine (H5 + H6, AGENTS.md §1.1 / §1.4).
// Manages versioned HTML/JS motion & interactive artifacts (`renderer: 'html' | 'hyperframes' | 'external'`; legacy 'remotion' still accepted)
// with:
//   - Strict iframe sandbox invariant (`sandbox="allow-scripts"`, NEVER `allow-same-origin`).
//   - `window.seekToFrame(frame)` deterministic frame-seeking protocol verification & postMessage bridge.
//   - Structured `params` + full revision history (`v1 -> v2 -> v3`) with lossless diff & rollback.

export const CODE_PROJECT_NODE_TYPE = 'plugin:code-project';

/** 'remotion' 是旧值（Remotion 已移除），仅为读取旧项目保留；新项目用 'hyperframes'。 */
export type CodeProjectRenderer = 'html' | 'hyperframes' | 'external' | 'remotion';

export interface CodeProjectParams {
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  theme?: 'dark' | 'light' | 'custom';
  bgColor?: string;
  textColor?: string;
  accentColor?: string;
  secondaryAccent?: string;
  headline?: string;
  subheadline?: string;
  custom?: Record<string, string | number | boolean>;
}

export interface CodeProjectRevision {
  version: number;
  createdAt: string;
  summary: string;
  html: string;
  params: CodeProjectParams;
  sha256: string;
  /** Optional rendered MP4 / preview artifact references (durable artifact IDs, never base64). */
  renderedArtifactId?: string;
  previewArtifactIds?: string[];
}

export interface CodeProjectState {
  schemaVersion: 'iris.code-project/1';
  id: string;
  title: string;
  entrypoint: string;
  renderer: CodeProjectRenderer;
  currentVersion: number;
  revisions: CodeProjectRevision[];
}

export interface CodeProjectParamChange {
  key: string;
  before: unknown;
  after: unknown;
}

export interface CodeProjectDiff {
  fromVersion: number;
  toVersion: number;
  paramChanges: CodeProjectParamChange[];
  addedLines: number;
  removedLines: number;
  htmlChanged: boolean;
  canRollbackLosslessly: boolean;
}

/**
 * Mandatory iframe sandbox attribute per AGENTS.md §1.4 / §5.
 * Never includes `allow-same-origin`, `allow-top-navigation`, or `allow-forms`.
 */
export const CODE_PROJECT_IFRAME_SANDBOX = 'allow-scripts';

export function assertSafeSandboxAttr(sandboxAttr: string): void {
  const tokens = sandboxAttr.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.includes('allow-scripts')) {
    throw new Error('CodeProject iframe sandbox must allow scripts for motion rendering');
  }
  const forbidden = ['allow-same-origin', 'allow-top-navigation', 'allow-top-navigation-by-user-activation', 'allow-popups'];
  for (const bad of forbidden) {
    if (tokens.includes(bad)) {
      throw new Error(`SECURITY VIOLATION: CodeProject iframe sandbox forbids "${bad}"`);
    }
  }
}

export function verifySeekToFrameContract(html: string): {
  valid: boolean;
  hasSeekToFrame: boolean;
  hasBridgeListener: boolean;
  issues: string[];
} {
  const hasSeekToFrame = /window\.seekToFrame\s*=|function\s+seekToFrame\s*\(/.test(html);
  const hasBridgeListener = /iris:seekToFrame|addEventListener\s*\(\s*['"]message['"]/.test(html);
  const issues: string[] = [];
  if (!hasSeekToFrame) issues.push('Missing window.seekToFrame(frame) deterministic frame-seek entry point');
  if (/<script[^>]+src\s*=\s*['"]https?:\/\//i.test(html)) {
    issues.push('External remote <script src> detected; self-contained HTML is recommended for offline determinism');
  }
  return { valid: hasSeekToFrame, hasSeekToFrame, hasBridgeListener, issues };
}

/**
 * Inject a tiny non-intrusive postMessage bridge so parent Iris Canvas/Workbench can scrub
 * `window.seekToFrame(f)` inside a strictly sandboxed (`allow-scripts` only) srcdoc iframe.
 */
export function buildSandboxedSrcdoc(html: string): string {
  const bridge = `<script>
(function(){
  if (window.__IRIS_FRAME_BRIDGE__) return;
  window.__IRIS_FRAME_BRIDGE__ = true;
  var scratchCanvas = null;
  var scratchCtx = null;
  function capturePrimaryCanvas(reqW, reqH) {
    var src = document.querySelector('canvas');
    if (!src) return { error: 'NO_CANVAS', message: 'CodeProject HTML does not contain a <canvas> element for MP4 export.' };
    var w = Math.max(2, Math.round(reqW || src.width || 1280));
    var h = Math.max(2, Math.round(reqH || src.height || 720));
    w = w - (w % 2);
    h = h - (h % 2);
    if (!scratchCanvas || scratchCanvas.width !== w || scratchCanvas.height !== h) {
      scratchCanvas = document.createElement('canvas');
      scratchCanvas.width = w;
      scratchCanvas.height = h;
      scratchCtx = scratchCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!scratchCtx) return { error: 'NO_2D_CTX', message: 'Could not acquire 2D capture context.' };
    scratchCtx.clearRect(0, 0, w, h);
    scratchCtx.drawImage(src, 0, 0, w, h);
    var img = scratchCtx.getImageData(0, 0, w, h);
    return { width: w, height: h, rgba: img.data.buffer };
  }
  window.addEventListener('message', function(ev) {
    var d = ev && ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'iris:seekToFrame' && typeof window.seekToFrame === 'function') {
      try {
        window.seekToFrame(Number(d.frame) || 0);
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ type: 'iris:frameAck', frame: Number(d.frame) || 0 }, '*');
        }
      } catch (err) {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ type: 'iris:frameError', message: String(err) }, '*');
        }
      }
      return;
    }
    if (d.type === 'iris:captureFrame' && typeof window.seekToFrame === 'function') {
      var requestId = d.requestId || '';
      var frame = Number(d.frame) || 0;
      try {
        window.seekToFrame(frame);
        var cap = capturePrimaryCanvas(Number(d.width) || 0, Number(d.height) || 0);
        if (window.parent && window.parent !== window) {
          if (cap.error) {
            window.parent.postMessage({ type: 'iris:frameError', requestId: requestId, code: cap.error, message: cap.message }, '*');
          } else {
            window.parent.postMessage(
              { type: 'iris:frameBitmap', requestId: requestId, frame: frame, width: cap.width, height: cap.height, rgba: cap.rgba },
              '*',
              [cap.rgba],
            );
          }
        }
      } catch (err) {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ type: 'iris:frameError', requestId: requestId, code: 'CAPTURE_FAILED', message: String(err) }, '*');
        }
      }
    }
  });
})();
</script>`;
  if (/<\/body>/i.test(html)) return html.replace(/<\/body>/i, `${bridge}\n</body>`);
  return `${html}\n${bridge}`;
}

async function hashTextSha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export async function createCodeProject(input: {
  id: string;
  title: string;
  html: string;
  params: CodeProjectParams;
  summary?: string;
  entrypoint?: string;
  renderer?: CodeProjectRenderer;
  now?: string;
}): Promise<CodeProjectState> {
  const sha256 = await hashTextSha256(input.html);
  return {
    schemaVersion: 'iris.code-project/1',
    id: input.id,
    title: input.title,
    entrypoint: input.entrypoint || 'motion.html',
    renderer: input.renderer || 'html',
    currentVersion: 1,
    revisions: [
      {
        version: 1,
        createdAt: input.now || new Date().toISOString(),
        summary: input.summary || 'Initial motion project',
        html: input.html,
        params: { ...input.params },
        sha256,
      },
    ],
  };
}

export async function commitCodeProjectRevision(
  state: CodeProjectState,
  patch: {
    html: string;
    params?: Partial<CodeProjectParams>;
    summary: string;
    renderedArtifactId?: string;
    previewArtifactIds?: string[];
    now?: string;
  },
): Promise<{ next: CodeProjectState; diff: CodeProjectDiff }> {
  const head = getCurrentCodeRevision(state);
  const mergedParams: CodeProjectParams = {
    ...head.params,
    ...(patch.params || {}),
    ...(patch.params?.custom ? { custom: { ...(head.params.custom || {}), ...patch.params.custom } } : {}),
  };
  const nextVersion = Math.max(...state.revisions.map(r => r.version)) + 1;
  const sha256 = await hashTextSha256(patch.html);
  const rev: CodeProjectRevision = {
    version: nextVersion,
    createdAt: patch.now || new Date().toISOString(),
    summary: patch.summary,
    html: patch.html,
    params: mergedParams,
    sha256,
    ...(patch.renderedArtifactId ? { renderedArtifactId: patch.renderedArtifactId } : {}),
    ...(patch.previewArtifactIds ? { previewArtifactIds: [...patch.previewArtifactIds] } : {}),
  };
  const next: CodeProjectState = {
    ...state,
    currentVersion: nextVersion,
    revisions: [...state.revisions, rev],
  };
  return { next, diff: diffCodeProjectRevisions(head, rev) };
}

export function getCurrentCodeRevision(state: CodeProjectState): CodeProjectRevision {
  const found = state.revisions.find(r => r.version === state.currentVersion);
  if (!found) throw new Error(`CodeProject currentVersion ${state.currentVersion} not found`);
  return found;
}

export function rollbackCodeProjectRevision(state: CodeProjectState, targetVersion: number): {
  next: CodeProjectState;
  diff: CodeProjectDiff;
} {
  const current = getCurrentCodeRevision(state);
  const target = state.revisions.find(r => r.version === targetVersion);
  if (!target) throw new Error(`Cannot rollback: version ${targetVersion} does not exist`);
  // Non-destructive rollback: keeps every historical revision intact and switches currentVersion pointer
  const next: CodeProjectState = {
    ...state,
    currentVersion: target.version,
  };
  return { next, diff: diffCodeProjectRevisions(current, target) };
}

export function diffCodeProjectRevisions(from: CodeProjectRevision, to: CodeProjectRevision): CodeProjectDiff {
  const paramChanges: CodeProjectParamChange[] = [];
  const allKeys = new Set([...Object.keys(from.params), ...Object.keys(to.params)]);
  for (const key of [...allKeys].sort()) {
    const a = (from.params as unknown as Record<string, unknown>)[key];
    const b = (to.params as unknown as Record<string, unknown>)[key];
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      paramChanges.push({ key, before: a, after: b });
    }
  }
  const fromLines = from.html.split('\n');
  const toLines = to.html.split('\n');
  const fromSet = new Map<string, number>();
  for (const line of fromLines) fromSet.set(line, (fromSet.get(line) || 0) + 1);
  let matched = 0;
  for (const line of toLines) {
    const c = fromSet.get(line) || 0;
    if (c > 0) {
      matched++;
      fromSet.set(line, c - 1);
    }
  }
  return {
    fromVersion: from.version,
    toVersion: to.version,
    paramChanges,
    addedLines: Math.max(0, toLines.length - matched),
    removedLines: Math.max(0, fromLines.length - matched),
    htmlChanged: from.sha256 !== to.sha256,
    canRollbackLosslessly: Boolean(from.sha256 && from.html.length > 0),
  };
}

/**
 * Generate a clean, self-contained editable HTML/JS motion template implementing `window.seekToFrame(f)`
 * and live `CONFIG` parameterization.
 */
export function buildEditableMotionHtml(params: CodeProjectParams, slides?: ReadonlyArray<{ tag: string; title: string; subtitle: string }>): string {
  const cfg = {
    width: params.width || 1920,
    height: params.height || 1080,
    fps: params.fps || 30,
    durationSec: params.durationSec || 10,
    bgColor: params.bgColor || '#141518',
    textColor: params.textColor || '#F4F2EC',
    accentColor: params.accentColor || '#6366F1',
    secondaryAccent: params.secondaryAccent || '#10B981',
    headline: params.headline || 'Iris Creative Workbench',
    subheadline: params.subheadline || 'Your ideas. Your agents. Your creative superpower.',
    slides: slides && slides.length ? slides : [
      { tag: '01 / CANVAS', title: 'Canvas 无限画布', subtitle: '空间连线即上下文 · 版本并排对比' },
      { tag: '02 / AGENT', title: 'Agent 执行工作台', subtitle: 'BYOK + 外部 Coding Agent · 关键决定可审批' },
      { tag: '03 / CUT', title: 'Cut 本地时间线', subtitle: '浏览器内 WebCodecs / Mediabunny 无损导出' },
    ],
  };

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${cfg.headline}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; overflow: hidden; background: ${cfg.bgColor}; display: grid; place-items: center; }
  canvas#stage { width: 100%; height: 100%; object-fit: contain; display: block; }
</style>
</head>
<body>
<canvas id="stage" width="${cfg.width}" height="${cfg.height}"></canvas>
<script>
const CONFIG = ${JSON.stringify(cfg, null, 2)};
const totalFrames = Math.max(1, Math.round(CONFIG.durationSec * CONFIG.fps));
const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';

function easeOutCubic(t) { return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3); }

function wrapLines(context, text, maxWidth) {
  const lines = [];
  const paragraphs = String(text || '').split('\\n');
  for (let p = 0; p < paragraphs.length; p++) {
    const chars = Array.from(paragraphs[p]);
    let line = '';
    for (let i = 0; i < chars.length; i++) {
      const next = line + chars[i];
      if (line && context.measureText(next).width > maxWidth) {
        lines.push(line.trim());
        line = chars[i].trimStart();
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
  }
  return lines.length ? lines : [''];
}

function drawRoundedRect(context, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  context.beginPath();
  context.moveTo(x + rr, y);
  context.arcTo(x + w, y, x + w, y + h, rr);
  context.arcTo(x + w, y + h, x, y + h, rr);
  context.arcTo(x, y + h, x, y, rr);
  context.arcTo(x, y, x + w, y, rr);
  context.closePath();
}

window.seekToFrame = function seekToFrame(frame) {
  const f = Math.max(0, Math.min(totalFrames - 1, Math.round(frame)));
  const progress = f / Math.max(1, totalFrames - 1);
  const tSec = f / CONFIG.fps;
  const W = canvas.width;
  const H = canvas.height;
  const padX = Math.round(W * 0.09);
  const maxTextW = W - padX * 2;

  let pillText = 'IRIS · PERSONAL CREATIVE AGENT';
  let titleText = CONFIG.headline;
  let subText = CONFIG.subheadline;
  let local = 1;
  let chapterIdx = 0;

  if (progress < 0.25) {
    local = easeOutCubic(progress / 0.25);
  } else {
    const slideSpan = 0.75 / Math.max(1, CONFIG.slides.length);
    const idx = Math.min(CONFIG.slides.length - 1, Math.floor((progress - 0.25) / slideSpan));
    local = easeOutCubic(((progress - 0.25) - idx * slideSpan) / Math.max(0.01, slideSpan));
    const slide = CONFIG.slides[idx];
    pillText = slide.tag;
    titleText = slide.title;
    subText = slide.subtitle;
    chapterIdx = idx + 1;
  }

  // 1. Background & subtle atmospheric radial glow
  ctx.save();
  ctx.fillStyle = CONFIG.bgColor;
  ctx.fillRect(0, 0, W, H);

  const glowX = W * (0.76 - 0.14 * Math.sin(progress * Math.PI));
  const glowY = H * (0.28 + 0.1 * Math.cos(progress * Math.PI * 2));
  const grad = ctx.createRadialGradient(glowX, glowY, H * 0.04, glowX, glowY, W * 0.62);
  grad.addColorStop(0, CONFIG.accentColor + '33');
  grad.addColorStop(0.55, CONFIG.secondaryAccent + '14');
  grad.addColorStop(1, CONFIG.accentColor + '00');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle architectural grid dots
  ctx.globalAlpha = 0.07;
  ctx.fillStyle = CONFIG.textColor;
  const step = Math.max(48, Math.round(W / 24));
  for (let gx = padX; gx <= W - padX; gx += step) {
    for (let gy = Math.round(H * 0.1); gy <= H * 0.85; gy += step) {
      ctx.fillRect(gx, gy, 3, 3);
    }
  }
  ctx.globalAlpha = 1;

  // 2. Pill badge
  const pillFontSize = Math.max(18, Math.round(W * 0.0145));
  ctx.font = '600 ' + pillFontSize + 'px ' + FONT;
  const pillMetrics = ctx.measureText(pillText);
  const pillPadX = Math.round(pillFontSize * 1.1);
  const pillH = Math.round(pillFontSize * 2.15);
  const pillW = Math.round(pillMetrics.width + pillPadX * 2);
  const pillY = Math.round(H * 0.24 - (1 - local) * 10);

  ctx.globalAlpha = 0.72 + 0.28 * local;
  drawRoundedRect(ctx, padX, pillY, pillW, pillH, pillH / 2);
  ctx.fillStyle = CONFIG.accentColor + '18';
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, W * 0.0012);
  ctx.strokeStyle = CONFIG.accentColor + '88';
  ctx.stroke();

  ctx.fillStyle = CONFIG.accentColor;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(pillText, padX + pillPadX, pillY + pillH / 2 + 1);

  // 3. Headline (wrapped cleanly, zero overlap)
  const titleSize = Math.max(42, Math.round(W * 0.056));
  ctx.font = '700 ' + titleSize + 'px ' + FONT;
  const titleLines = wrapLines(ctx, titleText, maxTextW);
  const titleLineH = Math.round(titleSize * 1.18);
  const titleTop = pillY + pillH + Math.round(H * 0.052) + Math.round((1 - local) * 18);

  ctx.globalAlpha = 0.72 + 0.28 * local;
  ctx.fillStyle = CONFIG.textColor;
  ctx.textBaseline = 'top';
  for (let i = 0; i < titleLines.length; i++) {
    ctx.fillText(titleLines[i], padX, titleTop + i * titleLineH);
  }

  // 4. Subheadline (positioned strictly below last headline line)
  const subSize = Math.max(22, Math.round(W * 0.023));
  ctx.font = '400 ' + subSize + 'px ' + FONT;
  const subLines = wrapLines(ctx, subText, maxTextW * 0.86);
  const subLineH = Math.round(subSize * 1.48);
  const subTop = titleTop + titleLines.length * titleLineH + Math.round(H * 0.036) + Math.round((1 - local) * 24);

  ctx.globalAlpha = 0.56 + 0.28 * local;
  ctx.fillStyle = CONFIG.textColor;
  for (let i = 0; i < subLines.length; i++) {
    ctx.fillText(subLines[i], padX, subTop + i * subLineH);
  }

  // 5. Chapter step dots + timecode + gradient progress rail
  const barY = Math.round(H * 0.89);
  const barH = Math.max(4, Math.round(H * 0.0065));
  const barW = W - padX * 2;

  ctx.globalAlpha = 0.68;
  const metaSize = Math.max(16, Math.round(W * 0.013));
  ctx.font = '500 ' + metaSize + 'px ' + FONT;
  ctx.fillStyle = CONFIG.textColor;
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'right';
  ctx.fillText(tSec.toFixed(2) + 's / ' + CONFIG.durationSec.toFixed(1) + 's · F' + f, W - padX, barY - Math.round(H * 0.022));

  // Chapter indicator dots on bottom-left
  const totalChapters = CONFIG.slides.length + 1;
  const dotR = Math.max(4, Math.round(H * 0.0055));
  for (let c = 0; c < totalChapters; c++) {
    const cx = padX + dotR + c * (dotR * 4);
    const cy = barY - Math.round(H * 0.032);
    ctx.beginPath();
    ctx.arc(cx, cy, dotR, 0, Math.PI * 2);
    ctx.globalAlpha = c === chapterIdx ? 0.95 : 0.28;
    ctx.fillStyle = c === chapterIdx ? CONFIG.accentColor : CONFIG.textColor;
    ctx.fill();
  }

  // Progress bar background
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = CONFIG.textColor;
  drawRoundedRect(ctx, padX, barY, barW, barH, barH / 2);
  ctx.fill();

  // Progress bar fill
  ctx.globalAlpha = 1;
  const fillW = Math.max(barH, Math.round(barW * progress));
  const barGrad = ctx.createLinearGradient(padX, barY, padX + barW, barY);
  barGrad.addColorStop(0, CONFIG.accentColor);
  barGrad.addColorStop(1, CONFIG.secondaryAccent);
  ctx.fillStyle = barGrad;
  drawRoundedRect(ctx, padX, barY, fillW, barH, barH / 2);
  ctx.fill();

  ctx.restore();
};
window.seekToFrame(0);
window.motionReady = Promise.resolve(true);
</script>
</body>
</html>`;
}

function fastDeterministicHex(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (ch + i);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

/**
 * Synchronous starter CodeProject state for instant zero-API-key Canvas creation (`plugin:code-project`).
 */
export function createStarterCodeProjectState(id: string, language: 'en' | 'zho' = 'zho'): CodeProjectState {
  const en = language === 'en';
  const params: CodeProjectParams = {
    width: 1920,
    height: 1080,
    fps: 30,
    durationSec: 10,
    theme: 'dark',
    bgColor: '#141518',
    textColor: '#F4F2EC',
    accentColor: '#6366F1',
    secondaryAccent: '#10B981',
    headline: en ? 'Iris Creative Workbench' : 'Iris · 个人创作工作台',
    subheadline: en
      ? 'Think spatially. Create with anything. Stay in control.'
      : '在空间中思考，以任何合适的方式创作，始终掌握作品的控制权。',
  };
  const html = buildEditableMotionHtml(params);
  return {
    schemaVersion: 'iris.code-project/1',
    id,
    title: en ? 'Code Motion' : '代码动画工程',
    entrypoint: 'motion.html',
    renderer: 'html',
    currentVersion: 1,
    revisions: [
      {
        version: 1,
        createdAt: new Date().toISOString(),
        summary: en ? 'Initial interactive starter motion template' : '初始可逐帧预览代码动画模板',
        html,
        params,
        sha256: `fnv-${fastDeterministicHex(html)}`,
      },
    ],
  };
}
