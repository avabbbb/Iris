import { Check, ClipboardCheck, Copy, RefreshCw, SlidersHorizontal, Sparkles } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { useAgentConnectionStore } from '../../stores/useAgentConnectionStore';
import { useWorkflowStore } from '../workflow/store';
import { copyToClipboard } from './agentTranscript';
import { AgentActivityPanel } from './AgentActivityPanel';
import { buildAgentHandoffPrompt } from './agentHandoffPrompt';
import { displayStoreLocation } from '../../eval/review/shape.mjs';
import { ConnectionRow } from './ConnectionRow';
import { CreativeAppRows, IrisBridgeRow, LiveHostsStatusLine, OneWorkspaceRow, useLiveCreativeHosts } from './LiveCreativeHostsPanel';
import '../../styles/agent.css';
import type { WorkflowProject } from '../workflow/types';

// 评测工作台只在用户点开时加载，不进连接页首屏。
const EvalReviewWorkbench = lazy(() => import('../evalReview/EvalReviewWorkbench'));

/**
 * Dedicated top-level Agent surface.
 *
 * This page is for discovering, preparing, and switching local/external coding
 * agents (Codex, WorkBuddy, etc.). It intentionally does not contain the
 * built-in Iris assistant; that assistant stays beside Canvas/Table in the
 * right drawer so users can keep the work visible while chatting.
 */
function isHostedDemo(): boolean {
  if (typeof window === 'undefined') return false;
  const { protocol, hostname } = window.location;
  return protocol === 'https:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(hostname);
}

type ConnectionsView = 'home' | 'eval';

interface EvalStoreStatus { reachable: boolean; kind: 'local' | 'langfuse' | null; configured: boolean; host: string | null; location: string | null }

/** Whether the dev-server eval API answers, and what it says about Langfuse (never any secret). */
function useEvalStoreStatus(): EvalStoreStatus {
  const [status, setStatus] = useState<EvalStoreStatus>({ reachable: false, kind: null, configured: false, host: null, location: null });
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        if (typeof fetch !== 'function') return;
        const response = await fetch('/__iris_eval/info', { headers: { accept: 'application/json' } });
        if (!response.ok || !(response.headers.get('content-type') || '').includes('json')) return;
        const body = await response.json() as { store?: { kind: 'local' | 'langfuse'; location: string; langfuse?: { configured: boolean; host: string | null } } };
        if (alive && body.store) setStatus({ reachable: true, kind: body.store.kind, configured: Boolean(body.store.langfuse?.configured), host: body.store.langfuse?.host ?? null, location: body.store.location });
      } catch { /* hosted page or no dev server: the row says so */ }
    })();
    return () => { alive = false; };
  }, []);
  return status;
}

function CopyPromptButton({ text, zh }: { text: string; zh: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="conn-row__action"
      data-tone="primary"
      aria-live="polite"
      data-testid="agent-handoff-copy"
      onClick={async () => {
        if (!await copyToClipboard(text)) return;
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      }}
    >
      {copied ? <Check size={14} strokeWidth={1.75} aria-hidden="true" /> : <Copy size={14} strokeWidth={1.75} aria-hidden="true" />}
      {copied ? (zh ? '已复制' : 'Copied') : (zh ? '复制提示词' : 'Copy prompt')}
    </button>
  );
}

/**
 * 「连接」页（2026-12-18 重做，渐进披露）：顶层是四类连接，每类一组安静行（状态点 · 名字 · 一行状态 · 一个动作），
 * 命令、地址、诊断和步骤都收在展开里。
 *   本机 Agent  本机 Iris 服务（真实的本机连接，状态来自 useAgentConnectionStore）、Iris Bridge、One Workspace
 *   协作 Agent  一段可复制的提示词（外部 Agent 通过 Skill + CLI 接入，不是常驻连接，所以没有在线 / 离线）
 *   创作软件    一软件一行（tools/iris/contracts/creative-apps.v1.json），Bridge 心跳在线时才亮
 *   评测        评测工作台入口 + Langfuse（可选）
 */
export function AgentConnectionsPage({ project, language = 'zho' }: { project: WorkflowProject | null; language?: 'en' | 'zho' }) {
  const hosted = isHostedDemo();
  const zh = language === 'zho';
  const [view, setView] = useState<ConnectionsView>('home');
  const live = useLiveCreativeHosts(language);
  const evalStore = useEvalStoreStatus();
  // Never an absolute local path on the page (older dev servers sent one): eval/review-data or a host origin.
  const storeLocation = displayStoreLocation(evalStore.location);
  const linkStatus = useAgentConnectionStore(state => state.status);
  const requestReconnect = useAgentConnectionStore(state => state.requestReconnect);
  const projects = useWorkflowStore(state => state.projects);
  const hostedOrigin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'https://iris.avabbbb.com';
  const groupId = project ? (project.groupId || project.id) : null;
  const groupHead = project ? projects.find(entry => (entry.groupId || entry.id) === groupId && !(entry.canvasOrder ?? 0)) : null;
  const handoffPrompt = buildAgentHandoffPrompt({
    language,
    hosted,
    origin: hostedOrigin,
    projectId: groupId,
    projectTitle: groupHead?.title ?? project?.title ?? null,
    canvasId: project?.id ?? null,
    canvasTitle: project ? (project.canvasOrder ? project.title : (project.canvasTitle || project.title)) : null,
  });

  if (view === 'eval') {
    return (
      <div className="agent-connections-page conn-page h-full min-h-0 overflow-y-auto" data-testid="agent-connections-page" data-view="eval">
        <div className="conn-page__col conn-page__col--wide">
          <Suspense fallback={<p className="conn-page__foot">{zh ? '正在打开评测工作台…' : 'Opening…'}</p>}>
            <EvalReviewWorkbench onClose={() => setView('home')} />
          </Suspense>
        </div>
      </div>
    );
  }

  const localState = linkStatus === 'ready'
    ? (zh ? '在线 · 本机 Agent 可以操作当前画布' : 'Online · the local agent can work on this canvas')
    : linkStatus === 'connecting'
      ? (zh ? '正在连接…' : 'Connecting…')
      : (zh ? '未连接 · 网页版照常可用' : 'Not connected · the web app works on its own');
  const langfuseState = !evalStore.reachable
    ? (zh ? '只能在本地开发服务（npm run dev）里接入' : 'Only available on the local dev server (npm run dev)')
    : evalStore.kind === 'langfuse'
      ? (zh ? `已接入 · ${displayStoreLocation(evalStore.host)}` : `Connected · ${displayStoreLocation(evalStore.host)}`)
      : evalStore.configured
        ? (zh ? '已填密钥，未启用（设 IRIS_EVAL_STORE=langfuse）' : 'Keys set, not enabled (set IRIS_EVAL_STORE=langfuse)')
        : (zh ? '未配置 · 批注存在本地文件' : 'Not configured · labels stay in local files');

  return (
    <div className="agent-connections-page conn-page h-full min-h-0 overflow-y-auto" data-testid="agent-connections-page" data-view="home">
      <div className="conn-page__col">
        <header className="conn-page__head">
          <h1 id="agent-connections-title">{zh ? '连接' : 'Connections'}</h1>
          <p>{zh ? '网页版独立可用，需要时再接上本机工具、你的 Agent 或创作软件。' : 'Iris works on its own in the browser. Connect local tools, your own agent or creative apps only when you need them.'}</p>
        </header>

        <div className="conn-page__group" role="group" aria-labelledby="conn-cat-local" data-testid="conn-category-local">
          <h2 id="conn-cat-local" className="conn-page__label">{zh ? '本机 Agent' : 'Local agent'}</h2>
          <div className="conn-well">
            <ConnectionRow
              language={language}
              testId="local-link-row"
              status={linkStatus === 'ready' ? 'on' : linkStatus === 'connecting' ? 'warn' : 'off'}
              name={zh ? '本机 Iris 服务' : 'Local Iris service'}
              state={localState}
              moreLabel={zh ? '高级诊断' : 'Advanced diagnostics'}
              action={(
                <button type="button" className="conn-row__action" data-testid="local-link-recheck" disabled={linkStatus === 'connecting'} onClick={requestReconnect}>
                  <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" className={linkStatus === 'connecting' ? 'conn-spin' : undefined} />
                  {zh ? '重新检测' : 'Check again'}
                </button>
              )}
              details={(
                <div className="conn-row__details-inner" data-testid="agent-connections-status">
                  <p className="conn-row__details-title">{zh ? '高级诊断' : 'Advanced diagnostics'}</p>
                  <AgentActivityPanel language={language} view="status" />
                </div>
              )}
            />
            <IrisBridgeRow state={live} />
            <OneWorkspaceRow state={live} />
            <LiveHostsStatusLine state={live} />
          </div>
        </div>

        <div className="conn-page__group" role="group" aria-labelledby="conn-cat-agents" data-testid="conn-category-agents">
          <h2 id="conn-cat-agents" className="conn-page__label">{zh ? '协作 Agent' : 'Your agent'}</h2>
          <section className="conn-well" data-testid="agent-connections-surface" aria-labelledby="agent-connections-title">
            <ConnectionRow
              language={language}
              testId="agent-handoff-row"
              status="none"
              name={zh ? '让你的 Agent 接入 Iris' : 'Connect your agent to Iris'}
              state={zh ? '复制一段提示词，发给 Codex、Claude Code、WorkBuddy 等' : 'Codex, Claude Code, WorkBuddy, DeepSeek Harness or any other agent: send it this prompt'}
              moreLabel={zh ? '预览提示词' : 'Preview prompt'}
              action={<CopyPromptButton text={handoffPrompt} zh={zh} />}
              details={(
                <div className="conn-row__details-inner" data-testid="agent-handoff-prompt">
                  <p>{zh ? '外部 Agent 通过 Iris 技能包和 Iris CLI 操作你看得见的画布，不需要常驻连接；提示词里已经写好当前项目和画布、读写命令和规则（付费步骤一律要你确认）。' : 'External agents work on your visible canvas through the Iris skill pack and the Iris CLI; no live connection is needed. The prompt carries the current project and canvas, the read / write commands and the rules (paid steps always need your confirmation).'}</p>
                  <p role="note" data-testid="agent-env-note" data-env={hosted ? 'hosted' : 'local'}>
                    {hosted
                      ? (zh ? '你在线上页面（HTTPS）：浏览器不允许它直接访问本机 http 服务，所以提示词让 Agent 经 Iris Link（login web）连接这个标签页，模型 Key 留在浏览器里。' : 'You are on the hosted HTTPS page: the browser blocks local http, so the prompt connects the agent to this tab through Iris Link (login web); model keys stay in your browser.')
                      : (zh ? '你在本地工作区：提示词让 Agent 用 ensure 启动并连接本机 Iris 服务。' : 'You are on a local workspace: the prompt has the agent start and attach to the local Iris service with ensure.')}
                  </p>
                  <pre className="conn-code">{handoffPrompt}</pre>
                </div>
              )}
            />
          </section>
        </div>

        <div className="conn-page__group" role="group" aria-labelledby="conn-cat-apps" data-testid="conn-category-apps">
          <h2 id="conn-cat-apps" className="conn-page__label">{zh ? '创作软件（MCP）' : 'Creative apps (MCP)'}</h2>
          <div className="conn-well">
            <CreativeAppRows state={live} />
          </div>
        </div>

        <div className="conn-page__group" role="group" aria-labelledby="conn-cat-eval" data-testid="conn-category-eval">
          <h2 id="conn-cat-eval" className="conn-page__label">{zh ? '评测' : 'Evaluation'}</h2>
          <div className="conn-well">
            <ConnectionRow
              language={language}
              testId="eval-workbench-row"
              status="none"
              name={zh ? '评测工作台' : 'Eval review workbench'}
              state={zh ? '逐条复核 Iris 的对话轨迹：通过 / 不通过，再写一句理由' : 'Review Iris chat traces one by one: pass / fail plus a short critique'}
              action={(
                <button type="button" className="conn-row__action" data-testid="open-eval-workbench" onClick={() => setView('eval')}>
                  <ClipboardCheck size={14} strokeWidth={1.75} aria-hidden="true" />
                  {zh ? '打开' : 'Open'}
                </button>
              )}
            />
            <ConnectionRow
              language={language}
              testId="langfuse-row"
              status={evalStore.kind === 'langfuse' ? 'on' : evalStore.configured ? 'warn' : 'idle'}
              name={zh ? 'Langfuse（可选）' : 'Langfuse (optional)'}
              state={langfuseState}
              detailsLabel={zh ? '配置' : 'Configure'}
              detailsIcon={<SlidersHorizontal size={14} strokeWidth={1.75} aria-hidden="true" />}
              details={(
                <div className="conn-row__details-inner" data-testid="langfuse-setup">
                  <p>{zh ? '不接 Langfuse 也能复核：批注存在本地 eval/review-data/。接上后，轨迹会同步过去，每个批次是一个标注队列，每条结论作为一条「通过 / 不通过 / 无法判断」结论记在轨迹上，理由写在评论里。' : 'Reviewing works without Langfuse: labels stay in eval/review-data/. With it, traces sync over, each batch becomes an annotation queue and each verdict is recorded on the trace as pass / fail / unknown with the critique as its comment.'}</p>
                  <ol className="conn-steps">
                    <li>{zh ? '自托管或用 Langfuse Cloud，在项目设置里创建 API Key。' : 'Self-host or use Langfuse Cloud and create an API key in the project settings.'}</li>
                    <li>{zh ? '密钥只放在启动 Iris 开发服务的环境变量里（不会进浏览器、不会写进文件）：' : 'Put the keys only in the environment of the Iris dev server (never in the browser or a file):'}</li>
                  </ol>
                  <pre className="conn-code">{'IRIS_EVAL_STORE=langfuse\nLANGFUSE_HOST=http://localhost:3000\nLANGFUSE_PUBLIC_KEY=pk-lf-…\nLANGFUSE_SECRET_KEY=sk-lf-…\nnpm run dev'}</pre>
                  <p>{zh ? '自托管步骤见仓库 docs/dev/langfuse-self-host.md。' : 'Self-hosting steps: docs/dev/langfuse-self-host.md in the repo.'}{storeLocation ? (zh ? ` 当前数据位置：${storeLocation}` : ` Data location: ${storeLocation}`) : ''}</p>
                </div>
              )}
            />
          </div>
        </div>

        <p className="conn-page__foot">{zh ? '不连接任何东西也可以在画布右侧的助手面板继续工作。' : 'Without any connection you can keep working in the assistant panel beside the canvas.'}</p>
      </div>
    </div>
  );
}

/**
 * Project-less onboarding for the in-context assistant drawer. A Workflow is
 * required before the built-in assistant can edit the shared canvas.
 */
export function AgentDrawerEmptyState({ onCreateProject, language = 'zho' }: { onCreateProject: () => void; language?: 'en' | 'zho' }) {
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden" data-testid="agent-drawer-empty" style={{ color: 'var(--isl-ink)' }}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <CreateProjectCard onCreateProject={onCreateProject} language={language} />
      </div>
    </div>
  );
}

function CreateProjectCard({ onCreateProject, language }: { onCreateProject: () => void; language: 'en' | 'zho' }) {
  const copy = language === 'zho'
    ? { title: '从一个新项目开始', body: '创建画布后，你和助手可以一起编辑，结果会保存在这里。', create: '创建项目' }
    : { title: 'Start with a new project', body: 'Create a canvas to edit together with your assistant. Your work will be saved here.', create: 'Create project' };
  return (
    <div className="m-3 rounded-xl border p-5 text-center" style={{ borderColor: 'var(--isl-border)', background: 'var(--isl-surface)' }}>
      <Sparkles className="mx-auto mb-2" size={22} style={{ color: 'var(--isl-mint)' }} />
      <strong className="text-sm">{copy.title}</strong>
      <p className="mt-1 text-xs" style={{ color: 'var(--isl-ink-soft)' }}>{copy.body}</p>
      <button type="button" className="mx-auto mt-3 rounded-lg border px-3 py-2 text-xs font-semibold" style={{ borderColor: 'var(--isl-border)' }} onClick={onCreateProject}>{copy.create}</button>
    </div>
  );
}
