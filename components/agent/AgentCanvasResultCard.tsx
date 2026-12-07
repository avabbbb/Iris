// 画布结果回到对话（差距报告 A5 / B4，2026-12-08）：Agent 改了画布或出了图，这一段工具收据下面跟一行
// 「✓ 已放到画布 · N 个节点」+ 节点缩略图卡（AgentMediaTiles），点卡片在画布上定位。照 Hark「✓ Built your …」一行 + 预览卡；
// 不加外框（少一层嵌套），不靠悬停才出现。
import { Check } from 'lucide-react';
import type { WorkflowAgentDisplayMessage } from '../../services/agentDisplayTypes';
import type { WorkflowNode } from '../workflow/types';
import { AgentMediaTiles } from './AgentMediaTiles';
import { canvasResultFromTools, canvasResultHeadline } from './agentCanvasResult';
import type { AgentMessageReference } from './agentMessageRefs';
import '../../styles/agentCanvasResult.css';

export function AgentCanvasResultCard({ tools, nodes, language = 'zho', onOpen }: {
  tools: readonly WorkflowAgentDisplayMessage[];
  nodes?: readonly WorkflowNode[];
  language?: 'en' | 'zho';
  onOpen?: (reference: AgentMessageReference) => void;
}) {
  const result = canvasResultFromTools(tools, nodes);
  const refs = [...result.created, ...result.changed];
  if (!refs.length) return null;
  const headline = canvasResultHeadline(result, language);
  return (
    <div className="agent-canvas-result" data-testid="agent-canvas-result" role="group" aria-label={headline}>
      <p className="agent-canvas-result__head"><Check size={14} strokeWidth={2.5} aria-hidden="true" /><span>{headline}</span></p>
      <AgentMediaTiles refs={refs} nodes={nodes} language={language} onOpen={onOpen} testId="agent-canvas-result-tiles" />
    </div>
  );
}
