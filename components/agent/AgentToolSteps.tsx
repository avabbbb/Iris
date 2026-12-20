// 工具调用（2026-12-03 起按 Hark：一张活卡 + 结束后一行收据；展开后仍是下面这份步骤清单，参考 Inspora「Sandbox Boot Sequence」）：
// 每个工具一行——待执行 = 点阵球（20px）/ 完成 = 实心勾 / 失败 = 实心叉，中文工具名 + 一句摘要，右侧等宽用时；
// 当前行带浅色底。连续多个调用叠成一张卡，头部是步骤数、真实状态与总用时。没有进度条：总步数事先未知，不画假进度。
// 原始数据（已脱敏）收在每行的「查看原始数据」里。
// 2026-12-08（差距报告 B2 / P0，照 TapNow Tapnow2 1:22）：跑完一律折成一行「完成了 N 个操作 · Ns ›」（画布面板与聊天页同一写法），
// 点开直接是一条时间线：前面的「已思考 Ns」也并进来当第一行，每一步带自己的结果句与缩略图；失败行是灰色「（失败）」后缀，不是红叉。
// 不再有「结果卡 → 查看步骤」两层嵌套。
// 2026-12-14（用户「你看看 codex 是咋样的」）：收据与展开后的时间线改成 Codex 写法——
// 收据一行写「做了什么」（单步「使用技能 vox-director」，多步「使用了 1 个技能，已浏览 2 项」，Codex 桌面版「Explored 2 files, 2 searches」），
// 展开后一行一个调用「动词 对象」（Codex TUI「└ Read SKILL.md」），灰色、无卡底；结果默认收起，点一行才露出最多 5 行等宽预览（「… +N 行」可看全文）。
// 2026-12-14（用户批准「单个工具折成一层」）：只有一个调用的组，收据与展开后那一行写的是同一句「使用技能 vox-director」——两层重复。
// 单调用组只画一行：收据就是这次调用的「动词 对象」，点它直接露出输出预览（同 ActivityOutput），中间没有一行、也没有左侧竖线。
// 多调用组照旧两层；运行中的活卡不变。
import { memo, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronRight, Square, X } from 'lucide-react';
import type { WorkflowAgentDisplayMessage } from '../../services/agentDisplayTypes';
import { AgentOrbIcon } from './AgentWorkingOrb';
import type { NaiwaState } from '../brand/naiwaAgentModel';
import { agentWorkingPhase } from './agentWorkingPhase';
import { describeToolActivity, formatToolDuration, skillReadContent, summarizeToolCall, toolActivityHeadline, toolOutputPreview, toolRawText, toolReceiptHeadline, toolStepsHeadline, type ToolActivity } from './agentToolSummary';
import { AgentStepsVariantContext, formatCanvasSeconds } from './agentStepsVariant';
import '../../styles/agentWorking.css';
import '../../styles/chatComposerPlus.css';
import '../../styles/agentToolActivity.css';

type Lang = 'en' | 'zho';

/** 活卡的「停止」在这一轮跑过这么久之后才出现（T6）。 */
export const STOP_AFTER_MS = 3000;

function useTicker(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

/** 工具结果：tool-start 时 detail 就是参数；结束后才是结果。快照恢复的卡片只有结果文字（text）。 */
function toolResultOf(tool: WorkflowAgentDisplayMessage): unknown {
  const state = tool.status || 'pending';
  // 2026-12-14：快照恢复的卡片 detail 与 args 都是 undefined——两者「相等」不代表还在跑，要落到结果文字上
  // （以前这里直接返回 undefined，换一轮后上一轮的技能读取就只剩一个光秃秃的工具名）。
  if (tool.detail !== undefined && tool.detail === tool.args) return undefined;
  return tool.detail ?? (state === 'pending' ? undefined : tool.text);
}

function statusText(state: NonNullable<WorkflowAgentDisplayMessage['status']>, live: boolean, language: Lang) {
  const en = language === 'en';
  if (state === 'pending') return live ? (en ? 'Running' : '执行中') : (en ? 'Waiting' : '等待执行');
  if (state === 'success') return en ? 'Completed' : '执行完成';
  if (state === 'denied') return en ? 'Denied' : '已拒绝';
  return en ? 'Failed' : '执行失败';
}

/**
 * 多步回合的「当前步」：运行中第一条还没结束的调用（chat2 step 3，参考 Inspora coding-agent 的 current-task 指示）。
 * 不在运行或全部结束时为 -1。数据只来自已有的工具事件，不新建计划 / 运行时。
 */
export function currentToolStepIndex(statuses: ReadonlyArray<WorkflowAgentDisplayMessage['status']>, running: boolean): number {
  if (!running) return -1;
  return statuses.findIndex(status => (status || 'pending') === 'pending');
}

/**
 * Hark 式工具呈现（2026-12-03 用户 16:16）：一轮里的工具调用只占**一张**卡——
 * 运行中 = 「活卡」：奶蛙头像 + 一句状态（当前步的名字）+ 当前在做什么（当前步摘要）+ 用时，多步时一个「第 k / N 步 ›」展开每一步，
 * 不再堆一摞步骤行；结束 = 一行收据「N 个步骤 · 已完成 · 用时 ›」（单步写工具名），点开看每一步与原始数据。
 * 数据只来自已有的工具事件；停止接现有的 stop / abort。
 */
/** 并进时间线的思考：紧挨着这段工具之前、只有思考没有正文的那条助手消息（WorkflowAgentMessages 合并过来）。 */
export interface AgentStepsThought {
  text: string;
  ms?: number;
}

export function AgentToolSteps({ tools, running, language = 'zho', onStop, waiting, thought }: {
  tools: WorkflowAgentDisplayMessage[];
  thought?: AgentStepsThought;
  running?: boolean;
  language?: Lang;
  /** 这一轮正卡在等用户（审批 / 提问，来自 agentWorkingPhase 的 naiwa）：活卡头像的奶蛙换成等你的姿态（抱臂 + ! / 挠头 + ?）。 */
  waiting?: Extract<NaiwaState, 'approval' | 'asking'>;
  /** 停止这一轮：接现有的 stop / abort（IrisAgentPanel.stop）；只在多步清单运行中显示。 */
  onStop?: () => void;
}) {
  const en = language === 'en';
  // 画布面板（IrisAgentPanel variant="drawer"）的收据照 TapNow 写「完成了 N 个操作 · Ns」；主聊天页没有这个 Provider，仍是 'chat'。
  const variant = useContext(AgentStepsVariantContext);
  const live = Boolean(running) && tools.some(tool => (tool.status || 'pending') === 'pending');
  const current = currentToolStepIndex(tools.map(tool => tool.status), Boolean(running));
  const checklist = tools.length > 1;
  const now = useTicker(live);
  const headline = toolStepsHeadline(tools.map(tool => tool.status), Boolean(running), language);
  const starts = tools.map(tool => tool.startedAt).filter((value): value is number => value !== undefined);
  const ends = tools.map(tool => tool.endedAt).filter((value): value is number => value !== undefined);
  const total = starts.length ? (live ? now : Math.max(...ends, ...starts)) - Math.min(...starts) : undefined;
  // 运行中是活卡（步骤列表按需展开）；结束后收成一行收据（单步也一样），点开才看每一步。
  const foldable = !running;
  // 活卡在这里原地收成收据（running: true → false）：标一下，收据落定 + 细勾先亮薄荷再回墨色（chatGlassMotion.css）。
  // 打开旧会话时收据本来就是收据，不标，不动。
  const wasRunning = useRef(Boolean(running));
  const [justDone, setJustDone] = useState(false);
  useEffect(() => {
    if (wasRunning.current && !running) setJustDone(true);
    wasRunning.current = Boolean(running);
  }, [running]);
  const [open, setOpen] = useState(false);
  const folded = !open;
  const listId = `agent-steps-${tools[0]?.id ?? 'x'}`;
  // 单调用组（已结束）：收据本身就是那一行，点开直接是输出预览，不再有中间一行。
  const single = foldable && tools.length === 1;
  const only = single ? tools[0] : undefined;
  const onlyState = only ? only.status || 'pending' : 'pending';
  const onlyResult = only ? toolResultOf(only) : undefined;
  const onlyThumbs = useMemo(
    () => (only && onlyState === 'success' ? summarizeToolCall({ toolName: only.toolName, args: only.args, result: onlyResult, status: onlyState, language }).thumbnails : []),
    [only, onlyState, onlyResult, language],
  );
  const onlyExpandable = Boolean(only) && (
    toolOutputPreview(only!.toolName, onlyResult, onlyState, language, 1).lines.length > 0 || only!.args !== undefined || only!.detail !== undefined || onlyThumbs.length > 0
  );
  const outId = single ? `agent-act-out-${only!.id}` : listId;
  const focus = tools[current >= 0 ? current : tools.length - 1];
  const focusSummary = useMemo(() => {
    if (!focus) return '';
    const state = focus.status || 'pending';
    const result = toolResultOf(focus);
    const text = summarizeToolCall({ toolName: focus.toolName, args: focus.args, result, status: state, language }).text || (state === 'pending' ? focus.text : '') || '';
    return text === (focus.title || '') ? '' : text;
  }, [focus, language]);
  const focusTitle = focus?.title || (en ? 'Tool call' : '工具调用');
  // 每一步的结果句 + 缩略图（只来自真实工具结果）：收据标题（T1）与展开后的结果卡（T7）共用。
  const results = useMemo(() => tools.map(tool => {
    const status = tool.status || 'pending';
    const summary = status === 'pending' ? { text: '', thumbnails: [] } : summarizeToolCall({ toolName: tool.toolName, args: tool.args, result: toolResultOf(tool), status, language });
    const title = tool.title || (en ? 'Tool call' : '工具调用');
    // 摘要只是把工具名再说一遍（例如结果首行 = 标题）时不算结果句。
    return { id: tool.id, title, status, summary: summary.text.trim() === title ? '' : summary.text, thumbnails: summary.thumbnails };
  }), [tools, language, en]);
  // 收据写一句结果（T1）：单步 = 结果句，多步 = 最后的结果句 · N 步；没有结果句时用工具名。
  const receiptLabel = useMemo(() => toolReceiptHeadline(results, language), [results, language]);
  // Codex 式「动词 + 对象」：收据汇总与时间线每一行共用。
  const activities = useMemo(() => tools.map(tool => describeToolActivity({
    toolName: tool.toolName, args: tool.args, result: toolResultOf(tool), status: tool.status || 'pending', language, title: tool.title,
  })), [tools, language]);
  const activityHeadline = useMemo(
    () => toolActivityHeadline(activities.map((activity, index) => ({ ...activity, status: tools[index].status || 'pending' })), language),
    [activities, tools, language],
  );
  // 展开收据 = 一条时间线（TapNow）：思考 + 每一步（结果句与缩略图就在行里），不再有二级「查看步骤」。
  const listHidden = folded;
  const receiptInteractive = !single || onlyExpandable;
  // 停止（T6）：跑过 ~3s 才出现，避免一闪而过；更早想停用 composer 里的停止。
  const stopReady = (total ?? 0) >= STOP_AFTER_MS;
  const orb = live && focus ? agentWorkingPhase({ turnPhase: 'sending', messages: [focus], language }).state : 'working';
  const toggle = !foldable && checklist ? (
    <button type="button" className="agent-steps__toggle" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(value => !value)} data-testid="agent-steps-toggle">
      <span className="agent-steps__count">{current >= 0 ? (en ? `Step ${current + 1} of ${tools.length}` : `第 ${current + 1} / ${tools.length} 步`) : headline.count}</span>
      <ChevronRight size={12} className="agent-steps__chev" aria-hidden="true" />
    </button>
  ) : null;
  const list = single ? (
    // 单调用组：思考（如果并进来了）是收据上面独立的一行，不再藏在收据后面。
    thought ? <ol className="agent-steps__list" data-activity="" data-flat=""><ThoughtStep thought={thought} language={language} /></ol> : null
  ) : (
    <ol className="agent-steps__list" id={listId} hidden={listHidden} data-timeline={foldable ? '' : undefined} data-activity={foldable ? '' : undefined}>
      {foldable && thought && <ThoughtStep thought={thought} language={language} />}
      {foldable
        ? tools.map((tool, index) => <ActivityRow key={tool.id} tool={tool} activity={activities[index]} language={language} />)
        : tools.map((tool, index) => <ToolStep key={tool.id} tool={tool} running={running} current={checklist && index === current} now={(tool.status || 'pending') === 'pending' ? now : 0} language={language} single={tools.length === 1} />)}
    </ol>
  );
  return (
    <section className="agent-steps" data-variant={variant === 'canvas' ? 'canvas' : undefined} data-tone={headline.tone} data-checklist={checklist ? '' : undefined} data-folded={folded ? '' : undefined} data-live-card={live ? '' : undefined} data-asking={live && focus?.toolName === 'iris_ask' && (focus.status || 'pending') === 'pending' ? '' : undefined} data-just-done={justDone && !running ? '' : undefined} data-testid="agent-tool-steps" aria-label={en ? 'Tool calls' : '工具调用'}
      data-single={single ? '' : undefined} data-status={single ? onlyState : undefined}
      // 单调用组没有行：画布会话卡的轨迹行跳到这里（IrisAgentPanel jumpToMessage 按这两个属性找）。
      data-message-id={only?.id}
      data-tool-call-id={only ? only.toolCallId || (only.id.startsWith('tool-') ? only.id.slice(5) : undefined) : undefined}>
      {single && list}
      {foldable ? (
        <button type="button" className="agent-steps__head agent-steps__receipt" data-testid="agent-steps-receipt"
          aria-expanded={receiptInteractive ? open : undefined} aria-controls={receiptInteractive && (!single || open) ? outId : undefined}
          disabled={!receiptInteractive} data-tip={only?.toolName && only.toolName !== activities[0]?.verb ? only.toolName : undefined}
          onClick={() => setOpen(value => !value)}>
          {/* 完成：不画图标（Codex 桌面版的汇总行只有文字 + ›）；失败 / 未完成：一个灰色状态点。状态文字只给读屏——「（1 个失败）/（已中断）」已写在汇总里。 */}
          <span className="agent-steps__state" data-quiet=''>
            {headline.tone !== 'done' && <i aria-hidden="true" />}
            <span className="agent-steps__state-text">{headline.state}</span>
          </span>
          {/* 一行写做了什么：单步「使用技能 vox-director」，多步「使用了 1 个技能，已浏览 2 项」；结果句给读屏。 */}
          <span className="agent-steps__count" data-testid="agent-steps-canvas-receipt" data-tip={activityHeadline}>{activityHeadline}</span>
          {formatCanvasSeconds(total) && <><span className="agent-steps__sep" aria-hidden="true">·</span><span className="agent-steps__elapsed">{formatCanvasSeconds(total)}</span></>}
          {/* 结果句和汇总是同一句时不再给读屏念第二遍。 */}
          {receiptLabel && receiptLabel !== activityHeadline && <span className="agent-steps__sr">{receiptLabel}</span>}
          {receiptInteractive && <ChevronRight size={12} className="agent-steps__chev" aria-hidden="true" />}
        </button>
      ) : (
        <header className="agent-steps__head agent-steps__live" aria-live="polite" data-detail={focusSummary ? '' : undefined}>
          <span className="agent-steps__avatar" aria-hidden="true" data-waiting={waiting}><AgentOrbIcon state={live ? orb : 'working'} naiwa={waiting} size={32} /></span>
          <span className="agent-steps__status">
            <strong className="agent-steps__now">{live ? focusTitle : headline.state}</strong>
            {focusSummary && <span className="agent-steps__detail" data-tip={focusSummary}>{focusSummary}</span>}
            {/* 当前步还没有摘要时，「第 k / N 步」就是第二行，不再空出一整行（T6）。 */}
            {!focusSummary && toggle}
          </span>
          {formatToolDuration(total) && <span className="agent-steps__elapsed">{formatToolDuration(total)}</span>}
          {live && checklist && onStop && stopReady && (
            <button type="button" className="agent-steps__stop" data-testid="agent-steps-stop" onClick={onStop}
              aria-label={en ? 'Stop this turn' : '停止这一轮'} data-tip={en ? 'Stop' : '停止'}>
              <Square size={10} aria-hidden="true" /><span>{en ? 'Stop' : '停止'}</span>
            </button>
          )}
        </header>
      )}
      {focusSummary && toggle}
      {single ? (open && only && (
        <>
          {onlyThumbs.length > 0 && <Thumbs thumbnails={onlyThumbs} />}
          <ActivityOutput tool={only} result={onlyResult} state={onlyState} language={language} id={outId} />
        </>
      )) : list}
    </section>
  );
}

const ToolStep = memo(function ToolStep({ tool, running, current, now, language, single }: { tool: WorkflowAgentDisplayMessage; running?: boolean; current?: boolean; now: number; language: Lang; single: boolean }) {
  const state = tool.status || 'pending';
  const live = state === 'pending' && Boolean(running);
  const en = language === 'en';
  const result = toolResultOf(tool);
  const summary = useMemo(
    () => summarizeToolCall({ toolName: tool.toolName, args: tool.args, result, status: state, language }),
    [tool.toolName, tool.args, result, state, language],
  );
  const raw = useMemo(
    () => (tool.args !== undefined || tool.detail !== undefined ? toolRawText(tool.args, tool.detail === tool.args ? undefined : tool.detail, language) : ''),
    [tool.args, tool.detail, language],
  );
  // 技能读取：原文很长，「查看原始数据」会截断，单独给一个可展开的原文。
  const skillText = useMemo(() => (state === 'success' ? skillReadContent(tool.toolName, result) : ''), [tool.toolName, result, state]);
  const summaryText = summary.text || (state === 'pending' ? tool.text : '');
  const orb = live ? agentWorkingPhase({ turnPhase: 'sending', messages: [tool], language }).state : 'working';
  const elapsed = tool.startedAt === undefined ? undefined : (tool.endedAt ?? (live ? now : undefined)) ?? undefined;
  const time = elapsed === undefined || tool.startedAt === undefined ? '' : formatToolDuration(elapsed - tool.startedAt);
  const title = tool.title || (en ? 'Tool call' : '工具调用');

  return (
    <li
      className="agent-step"
      data-status={state}
      data-live={live ? '' : undefined}
      data-current={current ? '' : undefined}
      aria-current={current ? 'step' : undefined}
      data-testid="agent-tool-card"
      // 画布会话卡的轨迹行据此定位到这次工具调用（实时卡 id 是 tool-<callId>，快照里另带 toolCallId）。
      data-message-id={tool.id}
      data-tool-call-id={tool.toolCallId || (tool.id.startsWith('tool-') ? tool.id.slice(5) : undefined)}
    >
      <div className="agent-step__row">
        <span className="agent-step__icon" aria-hidden="true">
          {live ? <AgentOrbIcon state={orb} size={20} />
            : state === 'success' ? <span className="agent-step__disc is-done"><Check size={13} strokeWidth={2} /></span>
            : state === 'pending' ? <span className="agent-step__disc is-hollow" />
            : <span className="agent-step__disc is-failed"><X size={11} strokeWidth={2} /></span>}
        </span>
        <span className="agent-step__main">
          <strong className="agent-step__name" data-tip={tool.toolName && tool.toolName !== title ? tool.toolName : undefined}>{title}</strong>
          {summaryText && <span className="agent-step__summary" data-tip={summaryText}>{summaryText}</span>}
          {/* 失败 / 拒绝：灰色后缀（TapNow「(failed)」），不刷红。 */}
          {(state === 'error' || state === 'denied') && !single && <span className="agent-step__failed">{state === 'denied' ? (en ? '(denied)' : '（已拒绝）') : (en ? '(failed)' : '（失败）')}</span>}
        </span>
        {/* 状态徽章只给失败 / 拒绝（T4）：成功由收据和图标说明，不再重复「执行完成」。 */}
        {single && (state === 'error' || state === 'denied') && <span className="agent-step__chip">{statusText(state, live, language)}</span>}
        <span className="agent-step__time" aria-label={single ? undefined : statusText(state, live, language)}>
          {time || (live ? <span className="agent-step__dots" aria-hidden="true"><i /><i /><i /></span> : state === 'pending' ? '–' : '')}
        </span>
      </div>
      {summary.thumbnails.length > 0 && (
        <div className="agent-step__thumbs">
          {summary.thumbnails.map((thumb, index) => <img key={index} src={thumb.src} alt={thumb.alt} data-tip={thumb.alt} loading="lazy" />)}
        </div>
      )}
      {skillText && (
        <details className="agent-step__raw" data-testid="agent-skill-content">
          <summary><ChevronRight size={12} aria-hidden="true" />{en ? 'View skill content' : '查看技能内容'}</summary>
          <pre>{skillText}</pre>
        </details>
      )}
      {raw && (
        <details className="agent-step__raw">
          <summary><ChevronRight size={12} aria-hidden="true" />{en ? 'View raw data' : '查看原始数据'}</summary>
          <pre>{raw}</pre>
        </details>
      )}
    </li>
  );
});

/** 时间线第一行「已思考 Ns」：和工具行同一写法，点开看思考原文（正文字体，不是等宽）。不足 1s 写「已思考」（同 AgentReasoningBlock C5）。 */
function ThoughtStep({ thought, language }: { thought: AgentStepsThought; language: Lang }) {
  const en = language === 'en';
  const [open, setOpen] = useState(false);
  const seconds = formatCanvasSeconds(thought.ms);
  const label = en ? (seconds ? `Thought for ${seconds}` : 'Thought') : (seconds ? `已思考 ${seconds}` : '已思考');
  const expandable = Boolean(thought.text);
  return (
    <li className="agent-act agent-act--thought" data-status="success" data-open={open ? '' : undefined} data-testid="agent-step-thought">
      <button type="button" className="agent-act__row" aria-expanded={expandable ? open : undefined} disabled={!expandable} onClick={() => setOpen(value => !value)}>
        <span className="agent-act__verb">{label}</span>
        {expandable && <ChevronRight size={12} className="agent-act__chev" aria-hidden="true" />}
      </button>
      {open && <div className="agent-act__out agent-act__out--prose"><p>{thought.text}</p></div>}
    </li>
  );
}

/**
 * 展开收据后的一行（Codex：「└ Read SKILL.md」「Ran pnpm test」）：动词 + 对象，灰色一行，右侧用时与 ›。
 * 结果默认收起；点这一行才露出最多 5 行等宽预览，「… +N 行」点开看全文，原始数据（已脱敏）在最底下。缩略图照常显示（结果本身）。
 */
const ActivityRow = memo(function ActivityRow({ tool, activity, language }: { tool: WorkflowAgentDisplayMessage; activity: ToolActivity; language: Lang }) {
  const en = language === 'en';
  const state = tool.status || 'pending';
  const result = toolResultOf(tool);
  const [open, setOpen] = useState(false);
  const hasOutput = useMemo(() => toolOutputPreview(tool.toolName, result, state, language, 1).lines.length > 0, [tool.toolName, result, state, language]);
  const thumbnails = useMemo(
    () => (state === 'success' ? summarizeToolCall({ toolName: tool.toolName, args: tool.args, result, status: state, language }).thumbnails : []),
    [tool.toolName, tool.args, result, state, language],
  );
  const hasRaw = tool.args !== undefined || tool.detail !== undefined;
  const expandable = hasOutput || hasRaw;
  const failed = state === 'error' || state === 'denied';
  const time = tool.startedAt !== undefined && tool.endedAt !== undefined ? formatToolDuration(tool.endedAt - tool.startedAt) : '';
  const outId = `agent-act-out-${tool.id}`;
  return (
    <li
      className="agent-act"
      data-status={state}
      data-kind={activity.kind}
      data-open={open ? '' : undefined}
      data-testid="agent-tool-card"
      // 画布会话卡的轨迹行据此定位到这次工具调用（实时卡 id 是 tool-<callId>，快照里另带 toolCallId）。
      data-message-id={tool.id}
      data-tool-call-id={tool.toolCallId || (tool.id.startsWith('tool-') ? tool.id.slice(5) : undefined)}
    >
      <button
        type="button"
        className="agent-act__row"
        data-testid="agent-act-row"
        aria-expanded={expandable ? open : undefined}
        aria-controls={expandable && open ? outId : undefined}
        disabled={!expandable}
        data-tip={tool.toolName && tool.toolName !== activity.verb ? tool.toolName : undefined}
        onClick={() => setOpen(value => !value)}
      >
        <span className="agent-act__verb">{activity.verb}</span>
        {activity.target && <span className="agent-act__target" data-tip={activity.target}>{activity.target}</span>}
        {/* 失败 / 拒绝：灰色后缀（Codex「(exit 1)」），不刷红。 */}
        {failed && <span className="agent-act__failed">{state === 'denied' ? (en ? '(denied)' : '（已拒绝）') : (en ? '(failed)' : '（失败）')}</span>}
        {state === 'pending' && <span className="agent-act__failed">{en ? '(stopped)' : '（未完成）'}</span>}
        {time && <span className="agent-act__time">{time}</span>}
        {expandable && <ChevronRight size={12} className="agent-act__chev" aria-hidden="true" />}
      </button>
      {thumbnails.length > 0 && <Thumbs thumbnails={thumbnails} />}
      {open && <ActivityOutput tool={tool} result={result} state={state} language={language} id={outId} />}
    </li>
  );
});

function Thumbs({ thumbnails }: { thumbnails: ReadonlyArray<{ src: string; alt: string }> }) {
  return (
    <div className="agent-act__thumbs" data-testid="agent-act-thumbs">
      {thumbnails.map((thumb, index) => <img key={index} src={thumb.src} alt={thumb.alt} data-tip={thumb.alt} loading="lazy" />)}
    </div>
  );
}

/**
 * 一次调用的输出预览（多调用组点开某一行 / 单调用组点开收据，两处同一块）：最多 5 行等宽，「… 另有 N 行」看全文，原始数据（已脱敏）在最底下。
 * 只在打开时挂载，原始数据也只在这时才拼。
 */
function ActivityOutput({ tool, result, state, language, id }: { tool: WorkflowAgentDisplayMessage; result: unknown; state: NonNullable<WorkflowAgentDisplayMessage['status']>; language: Lang; id: string }) {
  const en = language === 'en';
  const [full, setFull] = useState(false);
  const preview = useMemo(() => toolOutputPreview(tool.toolName, result, state, language, full ? Number.POSITIVE_INFINITY : 5), [tool.toolName, result, state, language, full]);
  const raw = useMemo(
    () => (tool.args !== undefined || tool.detail !== undefined ? toolRawText(tool.args, tool.detail === tool.args ? undefined : tool.detail, language) : ''),
    [tool.args, tool.detail, language],
  );
  return (
    <div className="agent-act__out" id={id} data-testid="agent-act-output">
      {preview.lines.length > 0
        ? <pre data-testid={skillReadContent(tool.toolName, result) ? 'agent-skill-content' : undefined}>{preview.lines.join('\n')}</pre>
        : <p className="agent-act__empty">{en ? '(no output)' : '（无输出）'}</p>}
      {preview.omitted > 0 && (
        <button type="button" className="agent-act__more" onClick={() => setFull(true)}>
          {en ? `… +${preview.omitted} lines` : `… 另有 ${preview.omitted} 行`}
        </button>
      )}
      {raw && (
        <details className="agent-act__raw">
          <summary>{en ? 'Raw data' : '原始数据'}</summary>
          <pre>{raw}</pre>
        </details>
      )}
    </div>
  );
}

