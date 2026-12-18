// 输入框上方的任务条（2026-12-08，差距报告 A2 / A3 · P1；参考 TapNow1 00:51：输入框上方叠着几条任务，头像 + 任务名 + 状态）。
// 一行一个正在活动的 Agent（agentRuns.ts 合成的同一份 AgentRun：主面板这一轮 + 画布会话卡）：原画奶蛙头像带身份色细环、名字、任务、状态字。
// 顶上一行汇总「2 在做 · 1 等你」，点它折叠 / 展开（不靠 hover）；行本身不再套框——只有整条一层磨砂底。
import { ChevronDown } from 'lucide-react';
import { useId } from 'react';
import { NaiwaAgent } from '../brand/NaiwaAgent';
import { agentRunStatus, agentRunsSummary, type AgentRun } from './agentRuns';
import '../../styles/agentRunStrip.css';

type Lang = 'en' | 'zho';

export function AgentRunStrip({ runs, language = 'zho', collapsed = false, onToggle, onOpen }: {
  runs: readonly AgentRun[];
  language?: Lang;
  collapsed?: boolean;
  onToggle?: () => void;
  /** 点一行：会话卡 → 在画布上定位那张卡。主面板那一行不可点（它就在下面的对话里）。 */
  onOpen?: (run: AgentRun) => void;
}) {
  const listId = useId();
  if (!runs.length) return null;
  const en = language === 'en';
  const summary = agentRunsSummary(runs, language);
  const title = en ? 'Agents on this canvas' : '画布上的 Agent';
  return (
    <section className="agent-run-strip flv-frost" data-testid="agent-run-strip" aria-label={title} data-collapsed={collapsed || undefined}>
      <button
        type="button"
        className="agent-run-strip__head"
        aria-expanded={!collapsed}
        aria-controls={listId}
        data-tip={collapsed ? (en ? 'Show agents' : '展开') : (en ? 'Hide agents' : '收起')}
        onClick={onToggle}
        data-testid="agent-run-strip-head"
      >
        {collapsed && (
          <span className="agent-run-strip__faces" aria-hidden="true">
            {runs.slice(0, 3).map(run => <NaiwaAgent key={run.id} state={run.naiwa} tint={run.tint} size="avatar" bubble={false} listMark language={language} />)}
          </span>
        )}
        <span className="agent-run-strip__summary">{summary}</span>
        <ChevronDown size={14} aria-hidden="true" className="agent-run-strip__chevron" />
      </button>
      {!collapsed && (
        <ul className="agent-run-strip__list" id={listId}>
          {runs.map(run => {
            const status = agentRunStatus(run, language);
            const body = (
              <>
                <NaiwaAgent state={run.naiwa} tint={run.tint} size="avatar" bubble={false} listMark language={language} />
                <span className="agent-run-strip__name">{run.name}</span>
                <span className="agent-run-strip__task" data-tip={run.task}>{run.task || (en ? 'Untitled task' : '未命名任务')}</span>
                <span className="agent-run-strip__status" data-phase={run.phase}>{status}</span>
              </>
            );
            return (
              <li key={run.id} className="agent-run-strip__item" data-testid="agent-run-strip-row" data-kind={run.kind} data-phase={run.phase}>
                {run.kind === 'card' && onOpen
                  ? <button type="button" className="agent-run-strip__row" onClick={() => onOpen(run)} aria-label={`${run.name} · ${run.task || ''} · ${status}${en ? ' · show on canvas' : ' · 在画布上定位'}`}>{body}</button>
                  : <div className="agent-run-strip__row">{body}</div>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
