// 提问卡答完折成一行（2026-12-08，差距报告 B3 · P2；参考 TapNow2 00:21：答完只留一行「这个文件夹 · 用它包动效素材」）：
// 工具收据下面一行引用「问题 → 你的回答」，多题时写「还有 N 题」，点一下展开全部问答。只读真实的 iris_ask 参数与结果。
import { ChevronRight, MessageCircleQuestion } from 'lucide-react';
import { useId, useState } from 'react';
import type { WorkflowAgentDisplayMessage } from '../../services/agentDisplayTypes';
import { askAnswerPairs } from './agentAskAnsweredModel';
import '../../styles/agentAskAnswered.css';

export function AgentAskAnswered({ tools, language = 'zho' }: { tools: readonly WorkflowAgentDisplayMessage[]; language?: 'en' | 'zho' }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const pairs = tools.flatMap(tool => askAnswerPairs(tool, language));
  if (!pairs.length) return null;
  const en = language === 'en';
  const [first, ...rest] = pairs;
  const more = rest.length ? (en ? ` · ${rest.length} more` : ` · 还有 ${rest.length} 题`) : '';
  return (
    <div className="agent-ask-answered" data-testid="agent-ask-answered" data-open={open ? '' : undefined}>
      <button type="button" className="agent-ask-answered__line" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(value => !value)}>
        <MessageCircleQuestion size={13} aria-hidden="true" />
        <span className="agent-ask-answered__q">{first.question}</span>
        <span className="agent-ask-answered__arrow" aria-hidden="true">→</span>
        <span className="agent-ask-answered__a" data-skipped={first.skipped ? '' : undefined}>{first.answer}</span>
        {more && <span className="agent-ask-answered__more">{more}</span>}
        <ChevronRight size={13} aria-hidden="true" className="agent-ask-answered__chev" />
      </button>
      {open && (
        <dl id={listId} className="agent-ask-answered__list">
          {pairs.map((pair, index) => (
            <div key={index} className="agent-ask-answered__row">
              <dt>{pair.question}</dt>
              <dd data-skipped={pair.skipped ? '' : undefined}>{pair.answer}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
