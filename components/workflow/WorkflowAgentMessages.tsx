import { ImageFan } from '../ui/ImageFan';
import { Copy, GitBranch, Pin, Quote, RotateCcw } from 'lucide-react';
import { AgentMarkdown } from './AgentMarkdown';
import { ChatLinkStack } from './ChatLinkStack';
import { AgentWorkingOrb } from '../agent/AgentWorkingOrb';
import type { NaiwaState } from '../brand/naiwaAgentModel';
import { AgentToolSteps } from '../agent/AgentToolSteps';
import { AgentCanvasResultCard } from '../agent/AgentCanvasResultCard';
import { AgentAskAnswered } from '../agent/AgentAskAnswered';
import type { WorkflowAgentDisplayAttachment, WorkflowAgentDisplayMessage } from '../../services/agentDisplayTypes';
import { AgentMediaTiles, AgentMentionPill, AgentSkillPill, findReferenceNode } from '../agent/AgentMediaTiles';
import { splitMentions, stripReferenceLine, type AgentMessageReference } from '../agent/agentMessageRefs';
import type { WorkflowNode } from './types';
import { AgentReasoningBlock } from '../agent/AgentReasoningBlock';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { splitQuote } from '../agent/agentQuote';
import { translations } from '../../utils/translations';
import { AgentCompactionLiveCard, type AgentCompactionLive } from '../agent/AgentCompaction';
import { agentWorkingMeta, agentWorkingPhase, type AgentOrbState } from '../agent/agentWorkingPhase';
import { chatDividerBefore } from './chatDividers';
import '../../styles/harkToolCards.css';
import '../../styles/agentChatQuiet.css';
import '../../styles/chatGlassMotion.css';

export type { WorkflowAgentDisplayAttachment, WorkflowAgentDisplayMessage };

type MessageSegment =
  | { kind: 'message'; message: WorkflowAgentDisplayMessage }
  | { kind: 'tools'; key: string; tools: WorkflowAgentDisplayMessage[] };

/** 连续的工具调用合成一张步骤卡（参考 Inspora「Sandbox Boot Sequence」的启动清单），其余消息原样。 */
export function segmentAgentMessages(messages: readonly WorkflowAgentDisplayMessage[]): MessageSegment[] {
  const out: MessageSegment[] = [];
  for (const message of messages) {
    const last = out[out.length - 1];
    if (message.role === 'tool') {
      if (last?.kind === 'tools') last.tools.push(message);
      else out.push({ kind: 'tools', key: 'tools-' + message.id, tools: [message] });
    } else out.push({ kind: 'message', message });
  }
  return out;
}

/** 运行中胶囊：状态与文案由面板按真实回合事件推出（agentWorkingPhase）。 */
export interface WorkflowAgentWorking {
  state: AgentOrbState;
  /** 奶蛙动画系统的状态；缺省按 state 映射（naiwaStateFromOrb）。 */
  naiwa?: NaiwaState;
  label: string;
  /** 本轮已发起的工具调用数。 */
  steps?: number;
}

/** 胶囊尾部「3 步 · 12s」：自己每秒走表，不让整个面板跟着重渲染。 */
function WorkingMeta({ steps, startedAt, language }: { steps: number; startedAt?: number; language: 'en' | 'zho' }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt === undefined) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);
  const meta = agentWorkingMeta(steps, startedAt === undefined ? 0 : now - startedAt, language);
  if (!meta.steps && startedAt === undefined) return null;
  return <>{meta.steps && <span className="agent-orb-meta-extra">{meta.steps}{startedAt !== undefined ? ' · ' : ''}</span>}{startedAt !== undefined ? meta.time : null}</>;
}

/** 每个片段所属的对话轮次（片段第一条消息之前出现过几条用户消息 - 1；首条用户消息前为 -1）。 */
export function segmentTurnIndexes(segments: readonly MessageSegment[]): number[] {
  let turn = -1;
  return segments.map(segment => {
    if (segment.kind === 'message' && segment.message.role === 'user') turn += 1;
    return turn;
  });
}

/**
 * 正在运行时唯一的活卡段：最后一轮里最后一个工具段，且它还有没结束的调用。
 * 不在运行 / 最后一轮还没有工具段时为 -1。其余工具段都按「已结束」渲染成收据。
 */
export function activeToolSegmentIndex(segments: readonly MessageSegment[], turns: readonly number[], running: boolean): number {
  if (!running || !segments.length) return -1;
  const lastTurn = turns[turns.length - 1];
  for (let index = segments.length - 1; index >= 0 && turns[index] === lastTurn; index -= 1) {
    const segment = segments[index];
    if (segment.kind !== 'tools') continue;
    // 只有还有没结束的调用才算活卡（2026-12-15）：一批工具都结束、模型又在思考时，这段已经是收据，
    // 状态交给下面的奶蛙胶囊（思考中 / 正在回复），不再让活卡写「已完成 · N 个步骤」配一条满进度条。
    return segment.tools.some(tool => (tool.status || 'pending') === 'pending') ? index : -1;
  }
  return -1;
}

export function WorkflowAgentMessages({ messages, running, working, turnStartedAt, nodes, onOpenReference, language = 'zho', onCopyMessage, onBranchMessage, branchDisabled, onQuoteMessage, onPinMessage, pinDisabled, renderTurnFooter, compaction, onStop, retryErrorId, onRetryError, retryDisabled, retryWithheld }: {
  messages: WorkflowAgentDisplayMessage[];
  running?: boolean;
  /** 运行中胶囊的状态；不给就按消息推一个（只看本轮工具 / 正文）。 */
  working?: WorkflowAgentWorking;
  /** 本轮开始时间（毫秒），胶囊尾部显示用时。 */
  turnStartedAt?: number;
  /** 当前画布节点：用于引用素材卡的缩略图与「已删除」占位。 */
  nodes?: readonly WorkflowNode[];
  /** 点素材卡 / @胶囊：在画布上定位节点。 */
  onOpenReference?: (reference: AgentMessageReference) => void;
  language?: 'en' | 'zho';
  /** 复制单条消息（Markdown 文本） */
  onCopyMessage?: (message: WorkflowAgentDisplayMessage) => void;
  /** 从这条助手消息处分出新会话 */
  onBranchMessage?: (message: WorkflowAgentDisplayMessage) => void;
  branchDisabled?: boolean;
  /** 引用这条助手消息回复（输入框上方出现引用条）。 */
  onQuoteMessage?: (message: WorkflowAgentDisplayMessage) => void;
  /** 「钉到画布」：打开审查步骤，用户确认后 Commit 成 Context Card。 */
  onPinMessage?: (message: WorkflowAgentDisplayMessage) => void;
  pinDisabled?: boolean;
  /** 每轮对话末尾附加的内容（例如这一轮的生成计划卡）；参数是 0 起的轮次序号。 */
  renderTurnFooter?: (turnIndex: number) => ReactNode;
  /** 正在进行 / 刚结束的上下文压缩：末尾显示实时压缩卡。 */
  compaction?: AgentCompactionLive | null;
  /** 停止当前这一轮（现有 stop / abort）；多步清单运行中在头部给一个停止按钮。 */
  onStop?: () => void;
  /** 可重试的那张错误卡（agentErrorRetry.errorRetryTarget）：卡上常显「重试」，重发失败那一轮的原话。 */
  retryErrorId?: string;
  onRetryError?: () => void;
  retryDisabled?: boolean;
  /** 失败那一轮已提交过付费调用：这张错误卡不给「重试」，改成一行说明（避免重复扣费）。tools 为已本地化的工具名。 */
  retryWithheld?: { errorId: string; tools: string[] };
}) {
  const en = language === 'en';
  const compactingNow = compaction?.phase === 'running';
  const pill = running && !compactingNow ? working ?? agentWorkingPhase({ turnPhase: 'sending', messages, language }) : undefined;
  if (messages.length === 0 && !running && !compaction) return <div className="workflow-agent__empty">{en ? 'Describe what you want the Agent to do with this Workflow.' : '描述你希望 Agent 对当前 Workflow 做什么。'}</div>;
  const copy = translations[language].agentPanel;
  const retryable = (message: WorkflowAgentDisplayMessage) => Boolean(onRetryError && retryErrorId && message.role === 'error' && message.id === retryErrorId);
  const withheld = (message: WorkflowAgentDisplayMessage) => Boolean(retryWithheld && message.role === 'error' && message.id === retryWithheld.errorId);
  const segments = segmentAgentMessages(messages);
  const turns = segmentTurnIndexes(segments);
  // 本轮卡在等用户（审批 / 提问）时，只有最后一张工具卡的奶蛙换成等你的姿态。
  const waiting = running && (working?.naiwa === 'approval' || working?.naiwa === 'asking') ? working.naiwa : undefined;
  // 只有「这一轮正在跑、且排在最后」的工具段是活卡；更早的工具段（前几轮，或本轮已被正文接上的段）一律是收据。
  // 以前把全局 running 传给每一段，新一轮开始时前面早已完成的工具会重新变回活卡（T5）。
  const activeToolsIndex = activeToolSegmentIndex(segments, turns, Boolean(running));
  // 只有思考、没有正文的助手消息紧挨着一段已结束的工具：思考并进那段的时间线（「已思考 Ns」第一行，差距报告 B2），不再单独一块。
  const absorbedThought = new Map<number, { text: string; ms?: number }>();
  segments.forEach((segment, index) => {
    const next = segments[index + 1];
    if (segment.kind !== 'message' || segment.message.role !== 'assistant' || !segment.message.thinking || segment.message.text.trim()) return;
    if (next?.kind !== 'tools' || index + 1 === activeToolsIndex) return;
    absorbedThought.set(index + 1, { text: segment.message.thinking, ms: segment.message.thinkingMs });
  });
  // Hark 复刻 v2：换天插日期、隔 ≥ 1 小时插时间（只看带 createdAt 的消息；见 ./chatDividers.ts）。
  const dividers = new Map<number, ReturnType<typeof chatDividerBefore>>();
  let lastAt: string | undefined;
  segments.forEach((segment, index) => {
    const at = segment.kind === 'message' ? segment.message.createdAt : segment.tools[0]?.createdAt;
    if (!at) return;
    const divider = chatDividerBefore(lastAt, at, language);
    if (divider) dividers.set(index, divider);
    lastAt = at;
  });
  return (
    <div className="workflow-agent__messages">
      {segments.flatMap((segment, index) => {
        const turn = turns[index];
        const footer = renderTurnFooter && turn >= 0 && turns[index + 1] !== turn ? renderTurnFooter(turn) : null;
        // 压缩记录不在历史里画任何东西：压缩过程只用末尾的奶蛙胶囊表示。
        if (segment.kind === 'message' && segment.message.compaction) return footer ? [<Fragment key={'turn-footer-' + turn}>{footer}</Fragment>] : [];
        if (absorbedThought.has(index + 1)) return footer ? [<Fragment key={'turn-footer-' + turn}>{footer}</Fragment>] : [];
        const body = segment.kind === 'tools'
        ? <AgentToolSteps key={segment.key} tools={segment.tools} language={language} running={index === activeToolsIndex} onStop={onStop} waiting={index === activeToolsIndex ? waiting : undefined} thought={absorbedThought.get(index)} />
        : ((message: WorkflowAgentDisplayMessage) => (
          <div
            key={message.id}
            className={`workflow-agent__message workflow-agent__message--${message.role}`}
            data-message-id={message.id}
            // 正在流式输出的那条助手消息：新段落淡入 + 末尾薄荷光标（styles/chatGlassMotion.css）。
            data-streaming={running && message.role === 'assistant' && index === segments.length - 1 ? '' : undefined}
            {...(message.role === 'user' ? { 'data-turn-index': turn } : {})}
          >
            <span>{message.role === 'user' ? (en ? 'You' : '你') : message.role === 'assistant' ? 'Agent' : message.role === 'error' ? (en ? 'Error' : '错误') : (en ? 'System' : '系统')}</span>
            {message.role === 'assistant' && message.thinking ? (
              <AgentReasoningBlock
                text={message.thinking}
                live={Boolean(running && !message.thinkingDone && message.thinkingStartedAt !== undefined)}
                startedAt={message.thinkingStartedAt}
                ms={message.thinkingMs}
                language={language}
              />
            ) : null}
            {message.role === 'assistant'
              ? (message.text ? <AgentMarkdown text={message.text} language={language} /> : null)
              : message.role === 'user'
                ? <UserText message={message} nodes={nodes} onOpenReference={onOpenReference} quotedLabel={copy.quotedLabel} />
                : <p>{message.text}</p>}
            {message.role === 'user' && message.references?.length ? <AgentMediaTiles refs={message.references} nodes={nodes} language={language} onOpen={onOpenReference} testId="agent-message-refs" /> : null}
            {message.attachments?.length === 1 ? <div className="workflow-agent__message-attachments">{message.attachments.map(item => <img key={item.id} src={item.previewUrl} alt={item.name} title={item.name} />)}</div> : null}
            {message.attachments && message.attachments.length > 1 ? <ImageFan className="workflow-agent__message-fan" items={message.attachments.map(item => ({ id: item.id, src: item.previewUrl, alt: item.name }))} /> : null}
            {withheld(message) && <p className="workflow-agent__retry-withheld" data-testid="agent-error-retry-withheld">{en
              ? `This turn already submitted a paid step (${retryWithheld!.tools.join(', ')}). It is not retried as a whole so nothing is charged twice; check the canvas, then tell the Agent what is left.`
              : `这一轮已提交过付费步骤（${retryWithheld!.tools.join('、')}），为避免重复扣费不提供整轮重试；请先看画布上的结果，再告诉 Agent 还差什么。`}</p>}
            {((onCopyMessage || ((onBranchMessage || onQuoteMessage || onPinMessage) && message.role === 'assistant')) && (message.role !== 'assistant' || message.text) || retryable(message)) && (
              <div className="workflow-agent__message-actions" data-retry={retryable(message) ? '' : undefined}>
                {retryable(message) && <button type="button" className="workflow-agent__retry" data-testid="agent-error-retry" disabled={retryDisabled || running} onClick={onRetryError} aria-label={en ? 'Retry this turn' : '重试这一轮'} title={en ? 'Send the failed message again' : '把失败的那条消息重新发送一次'}><RotateCcw size={11} />{en ? 'Retry' : '重试'}</button>}
                {onCopyMessage && <button type="button" onClick={() => onCopyMessage(message)} aria-label={`${en ? 'Copy message' : '复制这条消息'}`} title={en ? 'Copy message' : '复制这条消息'}><Copy size={11} />{en ? 'Copy' : '复制'}</button>}
                {onQuoteMessage && message.role === 'assistant' && <button type="button" onClick={() => onQuoteMessage(message)} aria-label={copy.quoteReply} title={copy.quoteReply}><Quote size={11} />{copy.quoteMessage}</button>}
                {onPinMessage && message.role === 'assistant' && <button type="button" disabled={pinDisabled} onClick={() => onPinMessage(message)} aria-label={en ? 'Pin to canvas' : '钉到画布'} title={en ? 'Review and commit this reply as a Context Card' : '审查后把这条回复定稿为画布上的 Context Card'}><Pin size={11} />{en ? 'Pin' : '钉到画布'}</button>}
                {onBranchMessage && message.role === 'assistant' && <button type="button" disabled={branchDisabled} onClick={() => onBranchMessage(message)} aria-label={en ? 'Branch from here' : '从这里分支'} title={en ? 'Branch from here' : '从这里新建一个分支会话'}><GitBranch size={11} />{en ? 'Branch' : '分支'}</button>}
              </div>
            )}
          </div>
        ))(segment.message);
        // 助手回复里的链接：气泡下面一摞卡片（Hark t=42s），作为兄弟节点排在气泡之后，不进气泡。
        const links = segment.kind === 'message' && segment.message.role === 'assistant' && segment.message.text
          ? [<ChatLinkStack key={'links-' + segment.message.id} text={segment.message.text} language={language} />]
          : segment.kind === 'tools'
            ? [
              // 答完的提问卡折成一行「问题 → 你的回答」（差距报告 B3）：答完立刻出现，不等这一段工具跑完。
              <AgentAskAnswered key={'ask-answered-' + segment.key} tools={segment.tools} language={language} />,
              // 这段工具改了画布 / 出了图：收据下面一行「✓ 已放到画布」+ 节点卡（差距报告 A5）。活卡还在跑时不出。
              ...(index !== activeToolsIndex ? [<AgentCanvasResultCard key={'canvas-result-' + segment.key} tools={segment.tools} nodes={nodes} language={language} onOpen={onOpenReference} />] : []),
            ]
            : [];
        const divider = dividers.get(index);
        const lead = divider ? [<div key={'divider-' + index + '-' + divider.dateTime} className="workflow-agent__divider" data-kind={divider.kind} role="separator" aria-label={divider.label}><time dateTime={divider.dateTime}>{divider.label}</time></div>] : [];
        // 附加内容用按轮次的稳定 key 平铺在消息之后：本轮新增片段时它只是挪位，不会让消息或卡片重新挂载。
        return footer ? [...lead, body, ...links, <Fragment key={'turn-footer-' + turn}>{footer}</Fragment>] : [...lead, body, ...links];
      })}
      {compaction ? <AgentCompactionLiveCard live={compaction} language={language} /> : null}
      {/* Hark：同一时刻只有一个状态——有工具活卡（还有调用没结束）时，活卡就是状态；否则是奶蛙 + 打字点。 */}
      {pill && activeToolsIndex < 0 && <div className="workflow-agent__working" data-testid="agent-typing"><AgentWorkingOrb state={pill.state} naiwa={pill.naiwa} label={pill.label} meta={<><span className="workflow-agent__typing" aria-hidden="true"><i /><i /><i /></span><WorkingMeta steps={pill.steps ?? 0} startedAt={turnStartedAt} language={language} /></>} /></div>}
    </div>
  );
}

/** 用户正文：开头的引用块单独显示；去掉「引用：…」行（改由素材卡展示），@名称 换成缩略图胶囊。 */
function UserText({ message, nodes, onOpenReference, quotedLabel }: { message: WorkflowAgentDisplayMessage; nodes?: readonly WorkflowNode[]; onOpenReference?: (reference: AgentMessageReference) => void; quotedLabel: string }) {
  const refs = message.references || [];
  const skills = message.skills || [];
  const { quote, body } = splitQuote(message.text);
  const text = refs.length ? stripReferenceLine(body) : body;
  const quoteBlock = quote ? <blockquote className="workflow-agent__quote" aria-label={quotedLabel}>{quote}</blockquote> : null;
  if (!text) return quoteBlock;
  if (!refs.length && !skills.length) return <>{quoteBlock}<p>{text}</p></>;
  // 画布引用与 @ 的技能共用一次切分（最长优先），各自画成胶囊。
  const segments = splitMentions(text, [...refs.map(ref => ref.label), ...skills.map(skill => skill.label)]);
  return (
    <>{quoteBlock}<p>
      {segments.map((segment, index) => {
        if (segment.type === 'text') return <span key={index}>{segment.text}</span>;
        const ref = refs.find(item => item.label === segment.label);
        if (!ref) return <AgentSkillPill key={index} label={segment.label} />;
        const node = findReferenceNode(ref, nodes);
        return <AgentMentionPill key={index} label={segment.label} node={node} onOpen={onOpenReference ? () => onOpenReference(ref) : undefined} />;
      })}
    </p></>
  );
}
