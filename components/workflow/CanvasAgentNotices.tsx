// 画布完成提醒（差距报告 B8）：会话卡做完 / 出错 / 开始等你，而你没在看它时，画布右上角一条「奶蛙 2 号 做完了」，
// 「去看看」把视口移到那张卡（或它的产物 / 要你确认的节点），「知道了」收走。规则见 canvasAgentNoticeModel.ts。
import { useEffect, useRef, useState } from 'react';
import { useCanvasAgentStore, canvasLiveBelongsTo, type CanvasAgentLive } from '../../stores/useCanvasAgentStore';
import { NaiwaFace } from '../brand/NaiwaFace';
import { naiwaTintVar } from '../brand/naiwaAgentModel';
import { naiwaCanvasMembers, naiwaNumbersFor } from '../brand/naiwaTeamModel';
import {
  CANVAS_AGENT_NOTICE_DONE_MS,
  CANVAS_AGENT_NOTICE_MAX,
  canvasAgentNoticeFace,
  canvasAgentNoticeFor,
  canvasAgentNoticeStillValid,
  canvasAgentNoticeVerb,
  type CanvasAgentNotice,
} from './canvasAgentNoticeModel';
import type { WorkflowNode } from './types';
import '../../styles/canvasAgentNotice.css';

type Lang = 'en' | 'zho';

/** 纯展示：一叠提醒（新的在上）。按钮都是真动作：去看看 = 定位节点，知道了 = 收走。 */
export function CanvasAgentNoticeStack({ notices, onLook, onDismiss, language = 'zho' }: {
  notices: readonly CanvasAgentNotice[];
  onLook: (notice: CanvasAgentNotice) => void;
  onDismiss: (notice: CanvasAgentNotice) => void;
  language?: Lang;
}) {
  if (!notices.length) return null;
  const en = language === 'en';
  return (
    <div className="canvas-agent-notices" data-testid="canvas-agent-notices">
      {notices.map(notice => (
        <div
          key={notice.key}
          className="canvas-agent-notice"
          data-kind={notice.kind}
          role={notice.kind === 'done' ? 'status' : 'alert'}
          data-testid="canvas-agent-notice"
          style={{ '--naiwa-tint': naiwaTintVar(notice.tint) } as React.CSSProperties}
        >
          <span className="canvas-agent-notice__face" aria-hidden="true"><NaiwaFace state={canvasAgentNoticeFace(notice.kind)} box={26} /></span>
          <div className="canvas-agent-notice__body">
            <p className="canvas-agent-notice__head">
              <strong>{notice.name}</strong> {canvasAgentNoticeVerb(notice.kind, language)}
              <span className="canvas-agent-notice__title"> · {notice.title}</span>
            </p>
            {notice.line && <p className="canvas-agent-notice__line" title={notice.line}>{notice.line}</p>}
            <div className="canvas-agent-notice__actions">
              <button type="button" className="canvas-agent-notice__btn is-primary" onClick={() => onLook(notice)} data-testid="canvas-agent-notice-look">{en ? 'Take a look' : '去看看'}</button>
              <button type="button" className="canvas-agent-notice__btn" onClick={() => onDismiss(notice)} data-testid="canvas-agent-notice-dismiss">{en ? 'Got it' : '知道了'}</button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** 挂在画布工作区里（与 CanvasAgentPresenceBridge 并排）：订阅会话卡的真实状态，变化的那一下决定弹不弹。 */
export function CanvasAgentNotices({ projectId, nodes, language = 'zho', onFocusNode }: {
  projectId: string;
  nodes: readonly WorkflowNode[];
  language?: Lang;
  onFocusNode: (nodeId: string) => void;
}) {
  const live = useCanvasAgentStore(state => state.live);
  const seen = useCanvasAgentStore(state => state.seen);
  const drawerOpen = useCanvasAgentStore(state => state.drawerOpen);
  const subRuns = useCanvasAgentStore(state => state.subRuns);
  const previous = useRef<Record<string, CanvasAgentLive>>(live);
  const [notices, setNotices] = useState<CanvasAgentNotice[]>([]);
  const dismissed = useRef(new Set<string>());

  useEffect(() => {
    const before = previous.current;
    previous.current = live;
    const visible = nodes.filter(node => node.isVisible !== false);
    const nodeIds = new Set(visible.map(node => node.id));
    // 编号与任务条一致（agentRunsFrom）：这张画布的全部会话卡 + 子 Agent 一起分配，不会出现两个同号奶蛙。
    const cardIds = Object.keys(live).filter(id => canvasLiveBelongsTo(live[id], projectId, true));
    const subIds = Object.keys(subRuns).filter(id => !subRuns[id].projectId || subRuns[id].projectId === projectId);
    const members = naiwaCanvasMembers([...cardIds, ...subIds], language, naiwaNumbersFor(projectId));
    const fresh: CanvasAgentNotice[] = [];
    for (const [cardId, entry] of Object.entries(live)) {
      if (before[cardId] === entry || !canvasLiveBelongsTo(entry, projectId, true)) continue;
      const notice = canvasAgentNoticeFor({
        cardId, previous: before[cardId], live: entry, nodeIds, seen: seen[cardId], drawerOpen, language, member: members.get(cardId),
        title: visible.find(node => node.id === cardId)?.title,
      });
      if (notice && !dismissed.current.has(notice.key)) fresh.push(notice);
    }
    setNotices(current => {
      const kept = current.filter(item => !fresh.some(next => next.cardId === item.cardId) && canvasAgentNoticeStillValid(item, live[item.cardId], seen[item.cardId], drawerOpen) && nodeIds.has(item.cardId));
      const next = [...fresh, ...kept].slice(0, CANVAS_AGENT_NOTICE_MAX);
      return next.length === current.length && next.every((item, index) => item === current[index]) ? current : next;
    });
  }, [live, seen, drawerOpen, nodes, projectId, language, subRuns]);

  // 切到别的画布：清空。
  useEffect(() => () => setNotices([]), [projectId]);

  // 做完了的提醒 12 秒后自己收走；等你的不收（事情还没办完）。
  const doneKeys = notices.filter(item => item.kind === 'done').map(item => item.key).join('|');
  useEffect(() => {
    if (!doneKeys) return;
    const timer = setTimeout(() => setNotices(current => current.filter(item => item.kind !== 'done' || !doneKeys.split('|').includes(item.key))), CANVAS_AGENT_NOTICE_DONE_MS);
    return () => clearTimeout(timer);
  }, [doneKeys]);

  const dismiss = (notice: CanvasAgentNotice) => {
    dismissed.current.add(notice.key);
    setNotices(current => current.filter(item => item.key !== notice.key));
  };
  return (
    <CanvasAgentNoticeStack
      notices={notices}
      language={language}
      onDismiss={dismiss}
      onLook={notice => { onFocusNode(notice.targetNodeId); dismiss(notice); }}
    />
  );
}
