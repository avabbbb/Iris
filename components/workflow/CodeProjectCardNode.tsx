// plugin:code-project — Sandboxed Editable HTML/JS Motion Node (AGENTS.md §1.1 / §1.4 / §5).
// Renders strictly inside <iframe sandbox="allow-scripts" srcDoc=...> (NEVER allow-same-origin),
// scrubs frames via postMessage `iris:seekToFrame`, supports live v1->v2->v3 lossless version
// switching/rollback, and one-click editable HTML download.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Code2, Download, Pause, Play } from 'lucide-react';
import '../../styles/codeProjectCard.css';
import {
  buildSandboxedSrcdoc,
  CODE_PROJECT_IFRAME_SANDBOX,
  getCurrentCodeRevision,
  rollbackCodeProjectRevision,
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

export function CodeProjectCardSurface({ node, context }: NodePluginRenderProps) {
  const project = node.metadata.codeProject;
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);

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
          {currentRev.params.width}×{currentRev.params.height} · {fps}fps
        </span>
      </div>
    </div>
  );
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
