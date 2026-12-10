import { Check, Copy, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { copyToClipboard } from './agentTranscript';
import { AgentActivityPanel } from './AgentActivityPanel';
import { AgentHostPicker } from './AgentHostPicker';
import { AgentSetupGuide } from './AgentSetupGuide';
import { ConnectionRow } from './ConnectionRow';
import { LiveCreativeHostsPanel } from './LiveCreativeHostsPanel';
import '../../styles/agent.css';
import type { WorkflowProject } from '../workflow/types';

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

export function AgentConnectionsPage({ project, language = 'zho' }: { project: WorkflowProject | null; language?: 'en' | 'zho' }) {
  const hosted = isHostedDemo();
  const zh = language === 'zho';
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const copy = zh
    ? {
        title: 'DeepSeek Harness（DSH）',
        body: 'DSH 主会话是指挥入口，Iris 插件在 Iris 页签中读取并修改你当前可见的 Workflow。生成仍走同一条确认与提交链路。',
        envHosted: '你正在使用线上页面（HTTPS）。浏览器会阻止 HTTPS 页面直接访问本机 http 服务（DSH 需在本地工作区运行）；外部 CLI / 编码 Agent 可通过 Iris Link（iris login web）经同源中继安全连接当前线上画布，模型 Key 始终留在浏览器内。',
        envLocal: '当前为本地工作区，可按以下步骤连接 DSH。',
        stepsTitle: '本地连接步骤',
        steps: [
          { text: '克隆 Iris 仓库并安装依赖（Node 22.19+ 或 24+）', command: 'npm install' },
          { text: '安装 DSH Profile（兼容 DeepSeek Harness 0.2.2-rc.1 起的 0.2.x）', command: 'npm run dsh:profile:install' },
          { text: '启动 DSH；启动器会准备本地工作区并打开可见 Workflow', command: 'npm run dsh:start' },
          { text: '在 DeepSeek 主会话切换到 Iris 页签，用自然语言指挥，例如“创建三个镜头的工作流”，再“只修改第二个镜头”' },
          { text: '回到本地画布查看变更；没有可见 Workflow 时 DSH 会明确提示，不会创建隐藏副本' },
          { text: '连不上时运行诊断，并在本页「连接状态」查看原因与下一步', command: 'npm --prefix dsh-plugin run profile:doctor' },
        ],
        status: '状态：插件已在本地完成打包与干净 Profile 安装验证；npm 发布与插件市场尚未完成；真实 DeepSeek 登录态下的对话验收待验证。',
        drawer: '不连接 DSH 也可以在画布右侧的助手面板继续工作。',
      }
    : {
        title: 'DeepSeek Harness (DSH)',
        body: 'The DSH main conversation is the command entry; the Iris plugin reads and edits your currently visible Workflow from the Iris tab. Generation still goes through the same confirm-and-submit path.',
        envHosted: 'You are on the hosted HTTPS page. Browsers block HTTPS pages from calling a local http agent directly (DSH runs in a local workspace); external CLI or coding agents can connect to this tab through Iris Link (iris login web) over the same-origin relay while keeping model keys in your browser.',
        envLocal: 'This is a local workspace; follow the steps below to connect DSH.',
        stepsTitle: 'Local setup',
        steps: [
          { text: 'Clone the Iris repo and install dependencies (Node 22.19+ or 24+)', command: 'npm install' },
          { text: 'Install the DSH profile (DeepSeek Harness 0.2.x, from 0.2.2-rc.1)', command: 'npm run dsh:profile:install' },
          { text: 'Start DSH; the launcher prepares the local workspace and opens a visible Workflow', command: 'npm run dsh:start' },
          { text: 'In the DeepSeek main conversation open the Iris tab and give instructions, e.g. "create a three-shot workflow", then "only change the second shot"' },
          { text: 'Check the change on the local canvas; with no visible Workflow DSH says so and never creates a hidden copy' },
          { text: 'If it cannot connect, run the doctor and check the reason under Connection status on this page', command: 'npm --prefix dsh-plugin run profile:doctor' },
        ],
        status: 'Status: packaged and installed into a clean profile locally; npm publish and marketplace listing not done yet; conversation acceptance under a real DeepSeek login still unverified.',
        drawer: 'Without DSH you can keep working in the assistant panel beside the canvas.',
      };
  const hostedOrigin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'https://iris.avabbbb.com';
  const handoffPrompt = hosted
    ? (zh
        ? `你是 Iris 的编码 Agent。请通过可见的线上 Iris Workflow（${hostedOrigin}/#/app）操作画布，不要直接改前端状态。

仓库：https://github.com/avabbbb/Iris

准备（通过 Iris Link 连接当前线上标签页，不经本机 http）：
git clone https://github.com/avabbbb/Iris.git
cd Iris
npm install
npm run iris:cli -- login web --open --url ${hostedOrigin} --scopes agent.read,agent.run,tools.invoke
npm run iris:cli -- link status --json

连接后先读：
npm run iris:cli -- workflow.inspect --summary --json

本地素材无需 S3/R2，可直接分片直传：
- 导入本地文件到画布：npm run iris:cli -- workflow.media.import --file <本地路径> --idempotency-key <key> --json
- 导出画布产物到本地：npm run iris:cli -- workflow.export --node-ids <nodeId> --output <本地路径> --json

约束：
- 只通过 iris CLI / Iris Skill 的 Workflow 契约读写；参考 .claude/skills/iris/SKILL.md。
- 写入只用 workflow.apply，带 projectId、expectedRevision、mutationId 和 --idempotency-key；多个修改合并为一次 apply。
- 不直接写 React/Zustand、浏览器存储、Runtime 数据库或 Provider 私有 API。
- 修改前后都要 inspect；付费生成或删除前先让用户在页面上确认。

如果你在本地工作区（http://127.0.0.1:37522）或 DSH 中运行，改用 npm run iris:cli -- ensure --json 或 npm run dsh:profile:install。`
        : `You are a coding agent working on Iris. Operate only through the visible hosted Iris Workflow (${hostedOrigin}/#/app); never write frontend state directly.

Repository: https://github.com/avabbbb/Iris

Prepare (connect to this hosted tab through Iris Link, without local http loopback):
git clone https://github.com/avabbbb/Iris.git
cd Iris
npm install
npm run iris:cli -- login web --open --url ${hostedOrigin} --scopes agent.read,agent.run,tools.invoke
npm run iris:cli -- link status --json

Read the graph first:
npm run iris:cli -- workflow.inspect --summary --json

Direct local media transfer (no S3/R2 needed):
- Import local file to canvas: npm run iris:cli -- workflow.media.import --file <local-path> --idempotency-key <key> --json
- Export canvas media to disk: npm run iris:cli -- workflow.export --node-ids <nodeId> --output <local-path> --json

Constraints:
- Read/write only through the iris CLI / Iris Skill Workflow contract; see .claude/skills/iris/SKILL.md.
- Writes go through workflow.apply with projectId, expectedRevision, mutationId and --idempotency-key; batch related edits into one apply.
- Never write React/Zustand, browser storage, Runtime databases or Provider private APIs directly.
- Inspect before and after changes; paid generation or deletion always requires confirmation on the page.

For a local workspace (http://127.0.0.1:37522) or DSH, use npm run iris:cli -- ensure --json or npm run dsh:profile:install instead.`)
    : (zh
        ? `你是 Iris 的本地编码 Agent。请通过可见的 Iris Workflow 操作画布，不要直接改前端状态。

仓库：https://github.com/avabbbb/Iris

准备：
git clone https://github.com/avabbbb/Iris.git
cd Iris
npm install
npm run iris:cli -- ensure --json
npm run iris:cli -- status --json

连接后先读：
npm run iris:cli -- workflow.inspect --summary --json

本地素材无需 S3/R2，可直接分片直传：
- 导入本地文件到画布：npm run iris:cli -- workflow.media.import --file <本地路径> --idempotency-key <key> --json
- 导出画布产物到本地：npm run iris:cli -- workflow.export --node-ids <nodeId> --output <本地路径> --json

约束：
- 只通过 iris CLI / Iris Skill 的 Workflow 契约读写；参考 .claude/skills/iris/SKILL.md。
- 写入只用 workflow.apply，带 projectId、expectedRevision、mutationId；多个修改合并为一次 apply。
- 不直接写 React/Zustand、浏览器存储、Runtime 数据库或 Provider 私有 API。
- 修改前后都要 inspect；付费生成前先让用户确认。

如果在 DSH 中运行：先执行 npm run dsh:profile:install，然后在 DSH 主会话切到 Iris 页签，用同一套自然语言指令操作画布；其他 Agent 使用上面的 CLI 方式。`
        : `You are a local coding agent working on Iris. Operate only through the visible Iris Workflow; never write frontend state directly.

Repository: https://github.com/avabbbb/Iris

Prepare:
git clone https://github.com/avabbbb/Iris.git
cd Iris
npm install
npm run iris:cli -- ensure --json
npm run iris:cli -- status --json

Read the graph first:
npm run iris:cli -- workflow.inspect --summary --json

Direct local media transfer (no S3/R2 needed):
- Import local file to canvas: npm run iris:cli -- workflow.media.import --file <local-path> --idempotency-key <key> --json
- Export canvas media to disk: npm run iris:cli -- workflow.export --node-ids <nodeId> --output <local-path> --json

Constraints:
- Read/write only through the iris CLI / Iris Skill Workflow contract; see .claude/skills/iris/SKILL.md.
- Writes go through workflow.apply with projectId, expectedRevision and mutationId; batch related edits into one apply.
- Never write React/Zustand, browser storage, Runtime databases or Provider private APIs directly.
- Inspect before and after changes; ask the user before any paid generation.

For DSH: run npm run dsh:profile:install, then switch to the Iris tab in the DSH main conversation and use the same natural-language instructions. Other agents should use the CLI setup above.`);
  const steps = copy.steps;
  return (
    <div className="agent-connections-page conn-page h-full min-h-0 overflow-y-auto" data-testid="agent-connections-page">
      <div className="conn-page__col">
        <header className="conn-page__head">
          <h1 id="agent-connections-title">{zh ? '连接' : 'Connections'}</h1>
          <p>{zh ? '网页版独立可用。需要时，再接上本机工具或你自己的 Agent。' : 'Iris works on its own in the browser. Connect local tools or your own agent only when you need them.'}</p>
        </header>
        {/* 2026-12-10：原来 Agent 抽屉 LOGO 菜单里的「连接状态」「连接指引」挪到这里，连接相关的事只在「连接」页一处。 */}
        <div className="conn-page__group" role="group" aria-labelledby="agent-connections-status" data-testid="agent-connections-status">
          <h2 id="agent-connections-status" className="conn-page__label">{zh ? '连接状态' : 'Connection status'}</h2>
          <AgentActivityPanel language={language} view="status" />
        </div>
        <div className="conn-page__group" role="group" aria-labelledby="agent-connections-guide" data-testid="agent-connections-guide">
          <h2 id="agent-connections-guide" className="conn-page__label">{zh ? '连接指引' : 'Connection guide'}</h2>
          <AgentHostPicker projectTitle={project?.title} language={language} />
        </div>
        <LiveCreativeHostsPanel language={language} />
        <div className="conn-page__group" role="group" aria-labelledby="agent-connections-agents">
          <h2 id="agent-connections-agents" className="conn-page__label">{zh ? '外部 Agent' : 'External agents'}</h2>
          <section className="conn-well" data-testid="agent-connections-surface" aria-labelledby="agent-connections-title">
            <ConnectionRow
              language={language}
              status="idle"
              name={copy.title}
              state={hosted ? (zh ? '线上页面需经 Iris Link 连接' : 'Hosted page · connect through Iris Link') : (zh ? '本地工作区 · 可以接入' : 'Local workspace · ready to connect')}
              detailsLabel={zh ? '接入步骤' : 'Setup'}
              details={(
                <>
                  <p>{copy.body}</p>
                  <p role="note" data-testid="agent-env-note" data-env={hosted ? 'hosted' : 'local'}>{hosted ? copy.envHosted : copy.envLocal}</p>
                  <div data-testid="agent-dsh-steps">
                    <AgentSetupGuide hostId="deepseek-harness" hostLabel="DeepSeek Harness" language={language} steps={steps} title={copy.stepsTitle} />
                  </div>
                  <p data-testid="agent-dsh-status">{copy.status}</p>
                </>
              )}
            />
            <ConnectionRow
              language={language}
              status="idle"
              name={zh ? 'Codex · Claude Code · 你自己的 Agent' : 'Codex · Claude Code · your own agent'}
              state={zh ? '复制一段提示词交给它，经 Iris CLI 操作可见画布' : 'Hand it one prompt; it drives the visible canvas through the Iris CLI'}
              action={(
                <button
                  type="button"
                  className="conn-row__action"
                  aria-live="polite"
                  onClick={async () => {
                    if (!await copyToClipboard(handoffPrompt)) return;
                    setCopiedPrompt(true);
                    window.setTimeout(() => setCopiedPrompt(false), 1600);
                  }}
                >
                  {copiedPrompt ? <Check size={14} strokeWidth={1.75} aria-hidden="true" /> : <Copy size={14} strokeWidth={1.75} aria-hidden="true" />}
                  {copiedPrompt ? (zh ? '已复制' : 'Copied') : (zh ? '复制提示词' : 'Copy prompt')}
                </button>
              )}
              details={(
                <div className="conn-row__details-inner" data-testid="agent-handoff-prompt">
                  <p>{zh ? '复制后直接发给 Codex / Claude Code / 你自己的 Agent。没有 DSH 也能通过 GitHub 源码和 Iris CLI 接入本地可见画布。' : 'Copy this into Codex, Claude Code or your own agent. It can use the GitHub source and Iris CLI without DSH.'}</p>
                  <pre className="conn-code">{handoffPrompt}</pre>
                </div>
              )}
            />
          </section>
        </div>
        <p className="conn-page__foot">{copy.drawer}</p>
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
