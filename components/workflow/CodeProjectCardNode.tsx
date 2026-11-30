// plugin:code-project — Sandboxed Editable HTML/JS Motion Node (AGENTS.md §1.1 / §1.4 / §5).
// Renders strictly inside <iframe sandbox="allow-scripts" srcDoc=...> (NEVER allow-same-origin),
// scrubs frames via postMessage `iris:seekToFrame`, supports live v1->v2->v3 lossless version
// switching/rollback, and one-click editable HTML download.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Code2, Download, Pause, Play, SlidersHorizontal, X } from 'lucide-react';
import '../../styles/codeProjectCard.css';
import {
  buildEditableMotionHtml,
  buildSandboxedSrcdoc,
  CODE_PROJECT_IFRAME_SANDBOX,
  commitCodeProjectRevision,
  getCurrentCodeRevision,
  rollbackCodeProjectRevision,
  type CodeProjectParams,
} from '../../services/codeProject';
import {
  installWorkflowNodePlugin,
  workflowNodePluginRegistry,
  type NodePluginRenderProps,
  type WorkflowNodePluginDefinition,
} from './nodePluginSdk';
import type { WorkflowNode } from './types';

export const CODE_PROJECT_PLUGIN_ID = 'iris.code-project';
export const CODE_PROJECT_NODE_TYPE = 'plugin:code-project';

export function isCodeProjectNode(node: Pick<WorkflowNode, 'type'> | undefined): boolean {
  return node?.type === CODE_PROJECT_NODE_TYPE;
}

function stop(event: { stopPropagation(): void }) {
  event.stopPropagation();
}

const THEME_PRESETS = [
  { id: 'charcoal', label: '深炭', bgColor: '#141518', textColor: '#F4F2EC', accentColor: '#6366F1', theme: 'dark' as const },
  { id: 'alabaster', label: '暖米白', bgColor: '#F7F5F0', textColor: '#18181B', accentColor: '#0D9488', theme: 'light' as const },
  { id: 'midnight', label: '暮蓝', bgColor: '#0F172A', textColor: '#F8FAFC', accentColor: '#38BDF8', theme: 'dark' as const },
];

export function CodeProjectCardSurface({ node, context }: NodePluginRenderProps) {
  const project = node.metadata.codeProject;
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [paramsOpen, setParamsOpen] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [draftHeadline, setDraftHeadline] = useState('');
  const [draftSubheadline, setDraftSubheadline] = useState('');
  const [draftBgColor, setDraftBgColor] = useState('#141518');
  const [draftTextColor, setDraftTextColor] = useState('#F4F2EC');
  const [draftAccentColor, setDraftAccentColor] = useState('#6366F1');
  const [draftDurationSec, setDraftDurationSec] = useState(10);
  const [lastCommitNote, setLastCommitNote] = useState<string | null>(null);

  const currentRev = useMemo(() => {
    if (!project) return null;
    try {
      return getCurrentCodeRevision(project);
    } catch {
      return project.revisions[project.revisions.length - 1] || null;
    }
  }, [project]);

  const fps = Math.max(1, Math.round(currentRev?.params.fps || 30));
  const durationSec = Math.max(0.5, currentRev?.params.durationSec || 10);
  const totalFrames = Math.max(1, Math.round(fps * durationSec));

  const srcDoc = useMemo(() => (currentRev ? buildSandboxedSrcdoc(currentRev.html) : ''), [currentRev]);

  const postSeek = (targetFrame: number) => {
    const clamped = Math.max(0, Math.min(totalFrames - 1, Math.round(targetFrame)));
    setFrame(clamped);
    iframeRef.current?.contentWindow?.postMessage({ type: 'iris:seekToFrame', frame: clamped }, '*');
  };

  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let last = performance.now();
    let acc = 0;
    let cur = frame;
    const stepMs = 1000 / fps;
    const tick = (now: number) => {
      acc += now - last;
      last = now;
      if (acc >= stepMs) {
        const advance = Math.floor(acc / stepMs);
        acc -= advance * stepMs;
        cur = (cur + advance) % totalFrames;
        setFrame(cur);
        iframeRef.current?.contentWindow?.postMessage({ type: 'iris:seekToFrame', frame: cur }, '*');
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, fps, totalFrames]);

  if (!project || !currentRev) {
    return (
      <div className="code-project-card" data-testid="code-project-empty">
        <div className="code-project-card__bar">
          <Code2 size={13} aria-hidden="true" />
          <span>{node.title || 'Code Project'}</span>
          <span className="code-project-card__meta">未初始化工程内容</span>
        </div>
      </div>
    );
  }

  const switchVersion = (targetVersion: number) => {
    if (targetVersion === project.currentVersion) return;
    const { next } = rollbackCodeProjectRevision(project, targetVersion);
    context.updateMetadata({ codeProject: next });
    setFrame(0);
    setLastCommitNote(null);
  };

  const openParamsDrawer = () => {
    setDraftHeadline(currentRev.params.headline || '');
    setDraftSubheadline(currentRev.params.subheadline || '');
    setDraftBgColor(currentRev.params.bgColor || '#141518');
    setDraftTextColor(currentRev.params.textColor || '#F4F2EC');
    setDraftAccentColor(currentRev.params.accentColor || '#6366F1');
    setDraftDurationSec(currentRev.params.durationSec || 10);
    setParamsOpen(true);
  };

  const commitParamRevision = async () => {
    if (committing) return;
    setCommitting(true);
    try {
      const nextDuration = Math.max(2, Math.min(30, Number(draftDurationSec) || 10));
      const nextParams = {
        ...currentRev.params,
        headline: draftHeadline.trim() || currentRev.params.headline || 'Iris Creative Workbench',
        subheadline: draftSubheadline.trim() || currentRev.params.subheadline || '',
        bgColor: draftBgColor,
        textColor: draftTextColor,
        accentColor: draftAccentColor,
        durationSec: nextDuration,
        theme: (draftBgColor.toLowerCase().startsWith('#f') ? 'light' : 'dark') as 'light' | 'dark',
      };
      const html = buildEditableMotionHtml(nextParams);
      const nextVer = Math.max(...project.revisions.map(r => r.version)) + 1;
      const { next, diff } = await commitCodeProjectRevision(project, {
        html,
        params: nextParams,
        summary: `v${nextVer} · 参数面板微调 (${diffSummary(currentRev.params, nextParams)})`,
      });
      context.updateMetadata({ codeProject: next });
      setParamsOpen(false);
      setFrame(0);
      setLastCommitNote(`v${next.currentVersion} 已提交（${diff.paramChanges.length} 项变更）`);
    } finally {
      setCommitting(false);
    }
  };

  const downloadHtml = () => {
    const blob = new Blob([currentRev.html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.entrypoint.replace(/\.html$/i, '')}_v${currentRev.version}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const nextVersionNumber = Math.max(...project.revisions.map(r => r.version)) + 1;

  return (
    <div className="code-project-card" data-testid="code-project-card">
      <div className="code-project-card__stage">
        <iframe
          ref={iframeRef}
          className="code-project-card__iframe"
          title={project.title || node.title}
          sandbox={CODE_PROJECT_IFRAME_SANDBOX}
          srcDoc={srcDoc}
          onLoad={() => postSeek(frame)}
        />
        {paramsOpen && (
          <div className="code-project-card__drawer" data-testid="code-project-params-drawer" data-workflow-overlay onPointerDown={stop} onWheel={stop}>
            <div className="code-project-card__drawer-head">
              <strong>实时参数修订（$0 本地生成 v{nextVersionNumber}）</strong>
              <button type="button" className="code-project-card__btn" aria-label="关闭参数面板" onClick={() => setParamsOpen(false)}>
                <X size={12} aria-hidden="true" />
              </button>
            </div>
            <label className="code-project-card__field">
              <span>主标题</span>
              <input
                type="text"
                data-testid="code-project-input-headline"
                value={draftHeadline}
                onChange={e => setDraftHeadline(e.target.value)}
              />
            </label>
            <label className="code-project-card__field">
              <span>副标题</span>
              <input
                type="text"
                data-testid="code-project-input-subheadline"
                value={draftSubheadline}
                onChange={e => setDraftSubheadline(e.target.value)}
              />
            </label>
            <div className="code-project-card__row">
              <div className="code-project-card__presets">
                {THEME_PRESETS.map(p => (
                  <button
                    key={p.id}
                    type="button"
                    className="code-project-card__btn"
                    data-active={draftBgColor.toLowerCase() === p.bgColor.toLowerCase() ? 'true' : 'false'}
                    onClick={() => {
                      setDraftBgColor(p.bgColor);
                      setDraftTextColor(p.textColor);
                      setDraftAccentColor(p.accentColor);
                    }}
                  >
                    <span className="code-project-card__swatch" style={{ background: p.bgColor }} />
                    {p.label}
                  </button>
                ))}
              </div>
              <label className="code-project-card__dur">
                <span>时长(s)</span>
                <input
                  type="number"
                  min={2}
                  max={30}
                  step={1}
                  data-testid="code-project-input-duration"
                  value={draftDurationSec}
                  onChange={e => setDraftDurationSec(Number(e.target.value))}
                />
              </label>
            </div>
            <div className="code-project-card__drawer-foot">
              <span className="code-project-card__hint">不覆盖旧版本，随时可点下方版本号无损回滚</span>
              <button
                type="button"
                className="code-project-card__btn code-project-card__btn--primary"
                data-testid="code-project-commit-btn"
                disabled={committing}
                onClick={() => void commitParamRevision()}
              >
                <Check size={12} aria-hidden="true" />
                {committing ? '提交中…' : `提交 v${nextVersionNumber}`}
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="code-project-card__bar" data-workflow-overlay onPointerDown={stop}>
        <button
          type="button"
          className="code-project-card__btn"
          aria-label={playing ? '暂停预览' : '播放预览'}
          onClick={() => setPlaying(p => !p)}
        >
          {playing ? <Pause size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
        </button>
        <input
          type="range"
          className="code-project-card__scrubber"
          aria-label="帧位置"
          min={0}
          max={Math.max(1, totalFrames - 1)}
          value={Math.min(frame, totalFrames - 1)}
          onChange={ev => {
            setPlaying(false);
            postSeek(Number(ev.target.value));
          }}
        />
        <span className="code-project-card__time">
          {(frame / fps).toFixed(1)}s / {durationSec.toFixed(1)}s
        </span>
        <button
          type="button"
          className="code-project-card__btn"
          data-testid="code-project-params-btn"
          data-active={paramsOpen ? 'true' : 'false'}
          aria-label="编辑参数并提交新版本"
          title="原地修改标题/配色/时长并提交新版本（$0）"
          onClick={() => (paramsOpen ? setParamsOpen(false) : openParamsDrawer())}
        >
          <SlidersHorizontal size={12} aria-hidden="true" />
          <span>参数</span>
        </button>
        <button
          type="button"
          className="code-project-card__btn"
          aria-label="下载可编辑 HTML"
          title="下载可编辑 HTML"
          onClick={downloadHtml}
        >
          <Download size={12} aria-hidden="true" />
        </button>
      </div>
      <div className="code-project-card__versions" data-workflow-overlay onPointerDown={stop}>
        {project.revisions.map(rev => (
          <button
            key={rev.version}
            type="button"
            className="code-project-card__btn"
            data-active={rev.version === project.currentVersion ? 'true' : 'false'}
            title={rev.summary}
            onClick={() => switchVersion(rev.version)}
          >
            v{rev.version}
          </button>
        ))}
        <span className="code-project-card__meta">
          {lastCommitNote ? `${lastCommitNote} · ` : ''}{currentRev.params.width}×{currentRev.params.height} · {fps}fps
        </span>
      </div>
    </div>
  );
}

function diffSummary(before: CodeProjectParams, after: CodeProjectParams): string {
  const keys = (['headline', 'subheadline', 'bgColor', 'durationSec'] as const).filter(k => before[k] !== after[k]);
  return keys.length ? keys.join(', ') : 'rebuild';
}

export const codeProjectCardPlugin: WorkflowNodePluginDefinition = {
  pluginId: CODE_PROJECT_PLUGIN_ID,
  type: CODE_PROJECT_NODE_TYPE,
  version: '1.0.0',
  title: 'Code Project',
  description: '沙箱 HTML/JS 可编辑动画与交互工程节点（sandbox="allow-scripts"，支持 seekToFrame 与版本回滚）。',
  outputs: node => {
    const state = node.metadata.codeProject;
    if (!state) return [];
    const rev = state.revisions.find(r => r.version === state.currentVersion);
    return rev ? [{ resourceId: `${node.id}:output:0`, title: node.title, kind: 'text', locator: { kind: 'inline-text', text: rev.html } }] : [];
  },
  render: props => <CodeProjectCardSurface {...props} />,
};

export function installCodeProjectCardPlugin() {
  const existing = workflowNodePluginRegistry.list().find(item => item.pluginId === CODE_PROJECT_PLUGIN_ID);
  return existing ?? installWorkflowNodePlugin(codeProjectCardPlugin);
}

installCodeProjectCardPlugin();
