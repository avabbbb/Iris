// 输入框底部的上下文条（参考 Inspora「chat-component-interaction」，登记见 docs/design/references.md）：
// 左边几枚克制的 chip 说明「这一轮在哪个项目 / 画布上、带了多少上下文、连着什么」；
// 右边是审批三段开关 询问 / 自动 / 完全访问（原 手动 / 智能 / 自动），非询问时变琥珀色。
//
// 开关不是新的审批系统：三段一一对应现有 ApprovalMode（services/agentToolPolicy.ts），
// 由面板写回同一个本机存值（readApprovalMode / writeApprovalMode）。付费与删除硬闸、SpendGrant、会话预算都不变：
// 「完全访问」= yolo，只在已有预算 / 付费授权范围内跳过付费确认；删除、本机写入 / 执行仍逐次确认。
import { useSyncExternalStore } from 'react';
import { Link2, PanelsTopLeft } from 'lucide-react';
import type { ApprovalMode } from '../../services/agentToolPolicy';
import { getExtensionBridge } from '../../services/extensionBridge';
import { PERMISSION_MODES } from './AgentComposerExtras';
import '../../styles/chatComposerPlus.css';

type Lang = 'en' | 'zho';

/** 三段开关的顺序与文案；mode 是审批层的真实取值。 */
// 2026-12-20：改名为 询问 / 自动 / 完全访问（与输入框里的权限模式按钮同一份文案，见 AgentComposerExtras.PERMISSION_MODES），按对话记。
export const APPROVAL_TOGGLE: ReadonlyArray<{ mode: ApprovalMode; zho: string; en: string }> = PERMISSION_MODES.map(({ mode, zho, en }) => ({ mode, zho, en }));

/** 非「询问」都是放宽了确认的状态，用琥珀色提醒。 */
export function approvalToggleTone(mode: ApprovalMode): 'calm' | 'amber' {
  return mode === 'always-ask' ? 'calm' : 'amber';
}

const noopSubscribe = () => () => undefined;

export function AgentComposerContext({ language, projectTitle, nodeCount, referenceCount, mode, hints, onModeChange }: {
  language: Lang;
  projectTitle: string;
  nodeCount: number;
  referenceCount: number;
  mode: ApprovalMode;
  /** 每段的说明（tooltip），与审批菜单同一份文案。 */
  hints: Record<ApprovalMode, string>;
  onModeChange: (mode: ApprovalMode) => void;
}) {
  const en = language === 'en';
  // 只读扩展状态，不在这里发起探测 / 配对（聊天页左栏与连接页负责）。
  const bridge = typeof window === 'undefined' ? null : getExtensionBridge();
  const extension = useSyncExternalStore(bridge?.subscribe ?? noopSubscribe, () => bridge?.getState().status ?? 'idle');
  const linked = extension === 'approved';
  const contextLabel = referenceCount > 0
    ? (en ? `${referenceCount} in context` : `${referenceCount} 项上下文`)
    : (en ? `${nodeCount} node${nodeCount === 1 ? '' : 's'}` : `${nodeCount} 个节点`);
  return (
    <div className="agent-composer-context" data-testid="agent-composer-context">
      <div className="agent-composer-context__chips">
        <span className="agent-context-chip" data-testid="agent-context-project" data-tip={projectTitle}>
          <PanelsTopLeft size={12} aria-hidden="true" />
          <span className="agent-context-chip__label">{projectTitle || (en ? 'Untitled canvas' : '未命名画布')}</span>
          <span className="agent-context-chip__meta">{contextLabel}</span>
        </span>
        <span className="agent-context-chip agent-context-chip--conn" data-testid="agent-context-connection" data-on={linked ? '' : undefined}
          data-tip={en ? 'Browser extension connection' : '浏览器扩展连接'}>
          <Link2 size={12} aria-hidden="true" />
          <i className="agent-context-chip__dot" aria-hidden="true" />
          <span className="agent-context-chip__label">{linked ? (en ? 'Extension linked' : '扩展已连接') : (en ? 'No connections' : '未连接')}</span>
        </span>
      </div>
      <div className="agent-approval-toggle" role="radiogroup" aria-label={en ? 'Approval mode' : '审批模式'}
        data-testid="agent-approval-toggle" data-tone={approvalToggleTone(mode)}>
        {APPROVAL_TOGGLE.map(item => (
          <button key={item.mode} type="button" role="radio" aria-checked={mode === item.mode}
            className="agent-approval-toggle__seg" data-tip={hints[item.mode]}
            onClick={() => { if (mode !== item.mode) onModeChange(item.mode); }}>
            {en ? item.en : item.zho}
          </button>
        ))}
      </div>
    </div>
  );
}
