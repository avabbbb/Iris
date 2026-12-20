// 父对话里的子 Agent 卡（2026-12-20，Raycast taste P1-2）：一行 = 状态标记 · 角色（「分镜 Agent」）· 这件事 · 用时；
// 状态标记和侧栏状态列同一套（运行中虚线圈 / 需要你暖橙 ••• / 做完薄荷点 / 出错珊瑚点，停止为空心灰点）。
// 点一下在原地展开它走过的步骤（子 Agent 没有自己的会话库，AGENTS.md §1.2；给了 onOpenThread 时改为打开它的会话）。
// 正在跑的有「停止」，只停这一个子 Agent（stopSubRun），不停同批的其它子 Agent，也不停主面板这一轮。
import { ChevronRight, Square } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { stopSubRun, subRunStoppable } from '../../stores/useCanvasAgentStore';
import { formatElapsed, subagentElapsed, type SubagentCardModel } from './agentTurnReceipts';
import '../../styles/agentTurnReceipts.css';

const COPY = {
  zho: {
    agent: (role: string) => (/agent$/i.test(role) ? role : `${role} Agent`),
    status: { running: '运行中', needs: '需要你', done: '做完了', error: '出错了', stopped: '已停止' },
    stop: '停止',
    stopTitle: (name: string) => `只停止「${name}」`,
    expand: (name: string) => `展开「${name}」的步骤`,
    noSteps: '还没有步骤记录',
    summary: '结论',
  },
  en: {
    agent: (role: string) => (/agent$/i.test(role) ? role : `${role} agent`),
    status: { running: 'Running', needs: 'Needs you', done: 'Done', error: 'Failed', stopped: 'Stopped' },
    stop: 'Stop',
    stopTitle: (name: string) => `Stop only ${name}`,
    expand: (name: string) => `Show steps of ${name}`,
    noSteps: 'No steps recorded yet',
    summary: 'Result',
  },
} as const;

export function AgentSubagentCard({ card, language = 'zho', onOpenThread, now: fixedNow }: {
  card: SubagentCardModel;
  language?: 'en' | 'zho';
  /** 子 Agent 有自己的会话时：点卡片打开它（openAgentSessionThread）；没有就原地展开步骤。 */
  onOpenThread?: () => void;
  /** 测试 / 截图用的固定时间；不给就每秒走表（只有运行中时）。 */
  now?: number;
}) {
  const copy = COPY[language];
  const [expanded, setExpanded] = useState(false);
  const [tick, setTick] = useState(() => Date.now());
  const stepsId = useId();
  const active = card.status === 'running' || card.status === 'needs';
  useEffect(() => {
    if (!active || fixedNow !== undefined) return;
    const timer = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active, fixedNow]);
  const name = copy.agent(card.role);
  const elapsed = subagentElapsed(card, fixedNow ?? tick);
  const stoppable = active && card.live && subRunStoppable(card.id);
  // 出错时这一行写原因；其余写这件事（停止 / 需要你由右侧的字说明）。
  const line = card.status === 'error' ? card.summary || card.intent : card.intent || card.summary;
  const open = () => (onOpenThread ? onOpenThread() : setExpanded(value => !value));

  return (
    <div className="agent-subagent" data-testid="agent-subagent-card" data-status={card.status} data-expanded={expanded ? 'true' : 'false'}>
      <div className="agent-subagent__line">
        <button
          type="button"
          className="agent-subagent__hit"
          aria-expanded={onOpenThread ? undefined : expanded}
          aria-controls={onOpenThread ? undefined : stepsId}
          data-tip={onOpenThread ? name : copy.expand(name)}
          onClick={open}
        >
          <span className="agent-subagent__status" data-status={card.status} role="img" aria-label={copy.status[card.status]}>{card.status === 'needs' && <><i /><i /><i /></>}</span>
          <span className="agent-subagent__role">{name}</span>
          {line && <span className="agent-subagent__task" data-tip={line}>{line}</span>}
          <span className="agent-subagent__meta">
            {card.status === 'needs' ? <span className="agent-subagent__needs">{copy.status.needs}</span>
              : card.status === 'stopped' ? <span>{copy.status.stopped}</span>
              : elapsed !== undefined ? <time className="agent-subagent__time">{formatElapsed(elapsed)}</time>
              : <span>{copy.status[card.status]}</span>}
          </span>
          {!onOpenThread && <ChevronRight className="agent-subagent__chevron" size={13} aria-hidden="true" data-open={expanded ? 'true' : 'false'} />}
        </button>
        {stoppable && (
          <button type="button" className="agent-subagent__stop" data-testid="agent-subagent-stop" data-tip={copy.stopTitle(name)} aria-label={copy.stopTitle(name)} onClick={() => { stopSubRun(card.id); }}>
            <Square size={9} fill="currentColor" aria-hidden="true" />
          </button>
        )}
      </div>
      {expanded && !onOpenThread && (
        <ol className="agent-subagent__steps" id={stepsId} data-testid="agent-subagent-steps">
          {card.steps.map((step, index) => (
            <li key={`${step.at}-${index}`}><span className="agent-subagent__step-label">{step.label}</span>{step.say && <span className="agent-subagent__step-say">{step.say}</span>}</li>
          ))}
          {!card.steps.length && !card.summary && <li className="is-empty">{copy.noSteps}</li>}
          {card.summary && !active && <li className="is-summary"><span className="agent-subagent__step-label">{copy.summary}</span><span className="agent-subagent__step-say">{card.summary}</span></li>}
        </ol>
      )}
    </div>
  );
}

/** 一轮里的几张子 Agent 卡，叠在一起。 */
export function AgentSubagentCards({ cards, language = 'zho', now }: { cards: readonly SubagentCardModel[]; language?: 'en' | 'zho'; now?: number }) {
  if (!cards.length) return null;
  return (
    <div className="agent-subagents" data-testid="agent-subagent-cards" role="group" aria-label={language === 'zho' ? '子 Agent' : 'Subagents'}>
      {cards.map(card => <AgentSubagentCard key={card.id} card={card} language={language} now={now} />)}
    </div>
  );
}
