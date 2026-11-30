// Sandboxed Editable Code Project & Motion Revision Engine (H5 + H6, AGENTS.md §1.1 / §1.4).
// Manages versioned HTML/JS motion & interactive artifacts (`renderer: 'html' | 'remotion' | 'external'`)
// with:
//   - Strict iframe sandbox invariant (`sandbox="allow-scripts"`, NEVER `allow-same-origin`).
//   - `window.seekToFrame(frame)` deterministic frame-seeking protocol verification & postMessage bridge.
//   - Structured `params` + full revision history (`v1 -> v2 -> v3`) with lossless diff & rollback.

export type CodeProjectRenderer = 'html' | 'remotion' | 'external';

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
  html, body { width: 100%; height: 100%; overflow: hidden; background: ${cfg.bgColor}; color: ${cfg.textColor}; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
  #stage { position: relative; width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: center; padding: 7% 9% 14%; }
  .pill { display: inline-flex; align-items: center; gap: 8px; padding: 5px 14px; border-radius: 999px; font-size: clamp(10px, 1.8vw, 15px); letter-spacing: 0.12em; font-weight: 600; border: 1px solid ${cfg.accentColor}66; color: ${cfg.accentColor}; width: fit-content; margin-bottom: clamp(10px, 2.5vh, 26px); }
  .title { font-size: clamp(20px, 5.2vw, 84px); font-weight: 700; line-height: 1.1; letter-spacing: -0.02em; margin-bottom: clamp(8px, 2vh, 20px); }
  .sub { font-size: clamp(12px, 2.2vw, 30px); opacity: 0.78; max-width: 84%; line-height: 1.45; }
  .bar-wrap { position: absolute; left: 9%; right: 9%; bottom: 8%; height: 4px; background: currentColor; opacity: 0.16; border-radius: 4px; overflow: hidden; }
  .bar-fill { height: 100%; width: 0%; background: linear-gradient(90deg, ${cfg.accentColor}, ${cfg.secondaryAccent}); }
  .meta { position: absolute; right: 9%; bottom: 11.5%; font-size: clamp(10px, 1.5vw, 14px); letter-spacing: 0.08em; opacity: 0.65; font-variant-numeric: tabular-nums; }
</style>
</head>
<body>
<div id="stage">
  <div class="pill" id="pill">IRIS</div>
  <h1 class="title" id="title"></h1>
  <p class="sub" id="sub"></p>
  <div class="meta" id="meta">00:00 / 00:00</div>
  <div class="bar-wrap"><div class="bar-fill" id="bar"></div></div>
</div>
<script>
const CONFIG = ${JSON.stringify(cfg, null, 2)};
const totalFrames = Math.max(1, Math.round(CONFIG.durationSec * CONFIG.fps));
const pillEl = document.getElementById('pill');
const titleEl = document.getElementById('title');
const subEl = document.getElementById('sub');
const barEl = document.getElementById('bar');
const metaEl = document.getElementById('meta');

function easeOutCubic(t) { return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3); }

window.seekToFrame = function seekToFrame(frame) {
  const f = Math.max(0, Math.min(totalFrames - 1, Math.round(frame)));
  const progress = f / Math.max(1, totalFrames - 1);
  const tSec = f / CONFIG.fps;
  barEl.style.width = (progress * 100).toFixed(2) + '%';
  metaEl.textContent = tSec.toFixed(2) + 's / ' + CONFIG.durationSec.toFixed(1) + 's · F' + f;

  if (progress < 0.25) {
    const local = easeOutCubic(progress / 0.25);
    pillEl.textContent = 'IRIS · PERSONAL CREATIVE AGENT';
    titleEl.textContent = CONFIG.headline;
    subEl.textContent = CONFIG.subheadline;
    titleEl.style.opacity = String(0.75 + 0.25 * local);
    titleEl.style.transform = 'translateY(' + ((1 - local) * 10).toFixed(1) + 'px)';
    subEl.style.opacity = String(0.55 + 0.25 * local);
    subEl.style.transform = 'translateY(' + ((1 - local) * 14).toFixed(1) + 'px)';
  } else {
    const slideSpan = 0.75 / Math.max(1, CONFIG.slides.length);
    const idx = Math.min(CONFIG.slides.length - 1, Math.floor((progress - 0.25) / slideSpan));
    const local = easeOutCubic(((progress - 0.25) - idx * slideSpan) / Math.max(0.01, slideSpan));
    const slide = CONFIG.slides[idx];
    pillEl.textContent = slide.tag;
    titleEl.textContent = slide.title;
    subEl.textContent = slide.subtitle;
    titleEl.style.opacity = String(0.7 + 0.3 * local);
    titleEl.style.transform = 'translateY(' + ((1 - local) * 10).toFixed(1) + 'px)';
    subEl.style.opacity = String(0.55 + 0.25 * local);
    subEl.style.transform = 'translateY(' + ((1 - local) * 14).toFixed(1) + 'px)';
  }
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
