// Layer 2 (顶部极简哑光进度胶囊) + Layer 4 (N 个奶家人在等你 → 1/N 统一队列卡)
// + Layer 5 (克制向导 + 自动向上避让)
// 严格对齐 TapNow Less-is-More：画布内绝不悬浮额外停机坪，抓拖奶家人收归右侧栏与总台。
import { ArrowRight, ChevronDown, ChevronUp, X } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { canvasLiveBelongsTo, useCanvasAgentStore } from '../../stores/useCanvasAgentStore';
import {
  useNaiFamilyChoreographyStore,
  type DecisionQueueEntry,
} from '../../stores/useNaiFamilyChoreographyStore';
import { NaiwaSprite } from '../brand/NaiwaSprite';
import { isAgentSessionNode } from './agentSessionCard';
import { openAgentSessionInDrawer } from './AgentSessionCardNode';
import type { WorkflowNode } from './types';
import { useStudioHubStore } from '../../stores/useStudioHubStore';

/** 按 Tab 等于点它的向导动作：零费示例轨的下一步、LOGO 示例的下一步。 */
const isTabAction = (id: string | undefined) => id === 'onboarding-next-step' || id === 'sample-logo:next';

export interface NaiFamilyHudOverlayProps {
  projectId: string;
  nodes: readonly WorkflowNode[];
  language?: 'en' | 'zho';
  onAction: (actionId: string, entry?: DecisionQueueEntry) => void;
  onFocusNode?: (nodeId: string) => void;
}

export function NaiFamilyHudOverlay({
  projectId,
  nodes,
  language = 'zho',
  onAction,
  onFocusNode,
}: NaiFamilyHudOverlayProps) {
  const en = language === 'en';
  const progressStages = useNaiFamilyChoreographyStore(state => state.progressStages);
  const localQueueItems = useNaiFamilyChoreographyStore(state => state.queueItems);
  const queueOpen = useNaiFamilyChoreographyStore(state => state.queueOpen);
  const queueIndex = useNaiFamilyChoreographyStore(state => state.queueIndex);
  const setQueueOpen = useNaiFamilyChoreographyStore(state => state.setQueueOpen);
  const nextQueueItem = useNaiFamilyChoreographyStore(state => state.nextQueueItem);
  const guide = useNaiFamilyChoreographyStore(state => state.guide);
  // 抽屉 / Hub 打开时向导让位（它在画布 HUD 层，不该盖在模态抽屉上）。
  const hubOpen = useStudioHubStore(state => state.open);
  const onboardingBusy = useNaiFamilyChoreographyStore(state => state.onboardingBusy);
  const setGuide = useNaiFamilyChoreographyStore(state => state.setGuide);
  const setOnboarding = useNaiFamilyChoreographyStore(state => state.setOnboarding);

  const liveMap = useCanvasAgentStore(state => state.live);

  // 键盘焦点跟着向导走（教程是 Tab 一步步按过来的，焦点一直在 body 上）：
  // · 最后一步（主按钮不再吃 Tab）：焦点放到它的主按钮上，下一下 Tab 在向导里走，不跳到顶栏；
  // · 向导关掉：焦点回到画布（不是顶栏第一个按钮）。只在焦点没有落在别处时接手。
  const primaryRef = useRef<HTMLButtonElement>(null);
  const previousGuideRef = useRef<{ visible: boolean; tab: boolean }>({ visible: false, tab: false });
  const guideVisible = Boolean(guide?.visible && !hubOpen);
  const primaryIsTab = isTabAction(guide?.primaryActionId);
  useEffect(() => {
    const previous = previousGuideRef.current;
    previousGuideRef.current = { visible: guideVisible, tab: primaryIsTab };
    const idle = !document.activeElement || document.activeElement === document.body;
    if (!idle) return;
    if (guideVisible && previous.visible && previous.tab && !primaryIsTab) {
      primaryRef.current?.focus({ preventScroll: true });
    } else if (!guideVisible && previous.visible) {
      document.querySelector<HTMLElement>('[data-testid="workflow-editor"]')?.focus({ preventScroll: true });
    }
  }, [guideVisible, primaryIsTab, guide?.primaryActionId]);

  const liveApprovalEntries = useMemo<DecisionQueueEntry[]>(() => {
    return nodes
      .filter(node => node.isVisible !== false && isAgentSessionNode(node) && canvasLiveBelongsTo(liveMap[node.id], projectId, true) && Boolean(liveMap[node.id]?.approval))
      .map((node, index) => {
        const approval = liveMap[node.id]?.approval;
        return {
          id: `live-approval-${node.id}`,
          actorCharacter: index % 2 === 0 ? 'naiwa' : 'egg',
          actorState: 'wait',
          actorName: node.title || (en ? 'Agent' : 'Agent 会话'),
          accentColor: index % 2 === 0 ? '#d9b86c' : '#5cb899',
          kind: 'approval',
          title: approval?.title || (en ? 'Confirm before continuing' : '确认后继续执行'),
          subtitle: [
            approval?.reason,
            approval?.cost ? (en ? `Est. ${approval.cost}` : `预估 ${approval.cost}`) : '',
          ].filter(Boolean).join(' · ') || undefined,
          nodeId: node.id,
          options: [
            {
              id: 'review',
              label: en ? 'Review in drawer' : '去右侧面板确认',
              tone: 'primary',
              actionId: `open-live-approval:${node.id}`,
            },
          ],
        };
      });
  }, [en, liveMap, nodes, projectId]);

  const allQueueItems = useMemo(
    () => [...liveApprovalEntries, ...localQueueItems],
    [liveApprovalEntries, localQueueItems],
  );

  const safeIndex = allQueueItems.length > 0 ? queueIndex % allQueueItems.length : 0;
  const activeEntry = allQueueItems[safeIndex] ?? null;
  const guideDodged = Boolean(queueOpen && activeEntry);

  return (
    <>
      {/* Layer 2: 对标 TapNow 顶部哑光极简进度条 */}
      {progressStages.length > 0 && (
        <div
          className="nf-progress-pill"
          data-testid="naifamily-progress-pill"
          data-workflow-overlay
          role="status"
          aria-live="polite"
          onPointerDown={e => e.stopPropagation()}
        >
          {progressStages.map((stage, idx) => (
            <span
              key={stage.id}
              className={`nf-progress-pill__stage is-${stage.status}`}
              data-stage-id={stage.id}
              data-stage-status={stage.status}
            >
              {idx > 0 && <span className="nf-progress-pill__sep" aria-hidden="true" />}
              <span
                className="nf-progress-pill__dot"
                style={{ ['--stage-color' as string]: stage.color }}
                aria-hidden="true"
              >
                {stage.status === 'done' ? '✓' : ''}
              </span>
              <span className="nf-progress-pill__label">{stage.label}</span>
              {stage.count > 0 && (
                <span className="nf-progress-pill__count">{stage.count}</span>
              )}
            </span>
          ))}
        </div>
      )}

      {/* Layer 5: 克制哑光情境向导（队列展开时自动上移避让） */}
      {guide?.visible && !hubOpen && (
        <aside
          className={`nf-guide-bubble ${guideDodged ? 'is-dodged' : ''}`}
          data-testid="naifamily-guide-bubble"
          data-dodged={guideDodged ? 'true' : 'false'}
          data-step={guide.step}
          data-workflow-overlay
          aria-label={en ? 'NaiFamily guide' : '奶家人向导'}
          onPointerDown={e => e.stopPropagation()}
        >
          <div className="nf-guide-bubble__head">
            <div className="nf-guide-bubble__who">
              <NaiwaSprite
                character={guide.actorCharacter}
                state={guide.actorState}
                tone={guide.actorCharacter === 'naiwa' ? 'amber' : 'mint'}
                size={22}
                forceVisible
              />
              <strong className="nf-guide-bubble__title">{guide.title}</strong>
            </div>
            <button
              type="button"
              className="nf-guide-bubble__close"
              aria-label={en ? 'Dismiss guide' : '关闭'}
              onClick={() => {
                setGuide(null);
                setOnboarding({ dismissed: true });
              }}
            >
              <X size={13} />
            </button>
          </div>
          <p className="nf-guide-bubble__body">{guide.body}</p>
          {guide.quote && (
            <p className="nf-guide-bubble__quote" data-testid="naifamily-guide-quote">
              <span aria-hidden="true">「</span>{guide.quote}<span aria-hidden="true">」</span>
            </p>
          )}
          <div className="nf-guide-bubble__actions">
            {guide.primaryLabel && guide.primaryActionId && (
              <button
                type="button"
                ref={primaryRef}
                className="nf-guide-btn is-primary"
                data-testid="naifamily-guide-primary"
                disabled={onboardingBusy}
                onClick={() => onAction(guide.primaryActionId!)}
              >
                <span>{guide.primaryLabel}</span>
                {guide.tabHint && isTabAction(guide.primaryActionId) && (
                  <kbd className="nf-kbd">{guide.tabHint}</kbd>
                )}
              </button>
            )}
            {guide.secondaryLabel && guide.secondaryActionId && (
              <button
                type="button"
                className="nf-guide-btn"
                data-testid="naifamily-guide-secondary"
                disabled={onboardingBusy}
                onClick={() => onAction(guide.secondaryActionId!)}
              >
                <span>{guide.secondaryLabel}</span>
                {guide.tabHint && isTabAction(guide.secondaryActionId) && (
                  <kbd className="nf-kbd">{guide.tabHint}</kbd>
                )}
              </button>
            )}
          </div>
        </aside>
      )}

      {/* Layer 4: 对标 TapNow 统一 1/N 哑光决策卡 + 底部汇总胶囊 */}
      {allQueueItems.length > 0 && (
        <div
          className="nf-wait-stack"
          data-workflow-overlay
          onPointerDown={e => e.stopPropagation()}
        >
          {queueOpen && activeEntry && (
            <section
              className="nf-decision-card"
              role="dialog"
              aria-label={en ? 'Waiting agents queue' : '奶家人排队决策卡'}
              data-testid="naifamily-decision-queue"
            >
              <div className="nf-decision-card__head">
                <div className="nf-decision-card__actor">
                  <NaiwaSprite
                    character={activeEntry.actorCharacter}
                    state={activeEntry.actorState}
                    tone={activeEntry.actorCharacter === 'naiwa' ? 'amber' : 'mint'}
                    size={22}
                    forceVisible
                  />
                  <span>{activeEntry.actorName}</span>
                </div>
                <div className="nf-decision-card__nav">
                  {allQueueItems.length > 1 && (
                    <button
                      type="button"
                      className="nf-decision-next"
                      data-testid="naifamily-queue-next"
                      onClick={() => nextQueueItem()}
                    >
                      <span>{`${safeIndex + 1}/${allQueueItems.length}`}</span>
                      <span>{en ? 'Next' : '下一个'}</span>
                      <ArrowRight size={11} aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="nf-guide-bubble__close"
                    aria-label={en ? 'Collapse queue' : '收起'}
                    onClick={() => setQueueOpen(false)}
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
              <div className="nf-decision-card__title">{activeEntry.title}</div>
              {activeEntry.subtitle && (
                <div className="nf-decision-card__sub">{activeEntry.subtitle}</div>
              )}
              <div className="nf-decision-card__opts">
                {activeEntry.options.map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`nf-decision-opt is-${opt.tone || 'neutral'}`}
                    data-testid={`naifamily-queue-opt-${opt.id}`}
                    onClick={() => {
                      if (opt.actionId.startsWith('open-live-approval:') && activeEntry.nodeId) {
                        onFocusNode?.(activeEntry.nodeId);
                        openAgentSessionInDrawer(projectId, activeEntry.nodeId);
                        setQueueOpen(false);
                        return;
                      }
                      onAction(opt.actionId, activeEntry);
                    }}
                  >
                    {opt.badge && <b className="nf-decision-opt__badge">{opt.badge}</b>}
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <button
            type="button"
            className="nf-wait-pill"
            data-testid="naifamily-wait-pill"
            aria-expanded={queueOpen}
            onClick={() => setQueueOpen(!queueOpen)}
          >
            <span className="nf-wait-pill__avatars" aria-hidden="true">
              {allQueueItems.slice(0, 2).map(item => (
                <NaiwaSprite
                  key={item.id}
                  character={item.actorCharacter}
                  state={item.actorState}
                  tone={item.actorCharacter === 'naiwa' ? 'amber' : 'mint'}
                  size={18}
                  forceVisible
                />
              ))}
            </span>
            <span className="nf-wait-pill__label">
              {en
                ? `${allQueueItems.length} waiting`
                : `${allQueueItems.length} 个奶家人在等你`}
            </span>
            {queueOpen ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronUp size={12} aria-hidden="true" />}
          </button>
        </div>
      )}
    </>
  );
}
