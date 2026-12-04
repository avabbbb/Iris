// 奶蛙在画布上的身体（Phase 0 动画系统，DESIGN.md §16.5）：挂在 InfiniteWorkflow 的 .workflow-world 里，随平移缩放。
// 每个在场 Agent 画：站在目标节点右上角上的 32px 奶家人像素精灵（TapNow 式：小、锐、没有环没有投影，拿着画笔干活）（从节点后升起，不是淡入；轻点头在精灵条里）、头顶一句思考气泡（每 3s 换一句）、
// 旁边一行 caption（处理中扫光）、进度（有内容的节点 = 两条身份色短线从奶蛙所在角跑向对角的蛇形描边；空白节点 = 内部微光骨架）、
// 飞行 520ms 弹簧（先蓄力、冲过头、回稳；瞳孔一路看着目标，落地压扁一下）并留一条淡出的虚线轨迹、分组时框四角的身份色角标。
// 数据只来自 useNaiwaPresenceStore；这里不计时、不编造进度。减弱动效：不升起、不移动、不扫光、描边静止。
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2 } from 'lucide-react';
import { runNaiwaApproval, useNaiwaPresenceStore, type NaiwaApprovalAction, type NaiwaPresenceAgent } from '../../stores/useNaiwaPresenceStore';
import { NaiwaAgent, useNaiwaState } from './NaiwaAgent';
import { NAIWA_SIZE_PX, naiwaTintVar, type NaiwaState } from './naiwaAgentModel';
import { naiwaLookFrom, type NaiwaLook } from './naiwaPixelArt';
import '../../styles/naiwa.css';
import '../../styles/naiwaPresence.css';

export interface NaiwaPresenceNode {
  id: string;
  position: { x: number; y: number };
  width: number;
  height: number;
  isVisible?: boolean;
  type?: string;
  metadata?: { href?: string; storageKey?: string; artifactRef?: unknown; poster?: string; content?: string };
}

/** 节点已有内容（媒体 / 正文 / 分组框）→ 进度画在边框上；空白节点 → 节点内部的低对比微光骨架（MagicOS：边框只给有内容的帧）。 */
export function naiwaNodeHasContent(node: NaiwaPresenceNode | undefined): boolean {
  if (!node) return false;
  if (node.type === 'subgraph') return true;
  const meta = node.metadata;
  if (!meta) return node.type === undefined;
  return Boolean(meta.href || meta.storageKey || meta.artifactRef || meta.poster || (typeof meta.content === 'string' && meta.content.trim()));
}

interface Rect { x: number; y: number; width: number; height: number }

/** 身体按 1/缩放 反缩放，屏幕上大致保持 32px；夹住两端，太远时变小、太近时不变巨大。 */
export function naiwaBodyScale(zoom: number): number {
  const k = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return Math.min(2.5, Math.max(0.6, 1 / k));
}

/** 默认 caption：按状态给一句人话（名字在前）；idle 不显示。 */
export function naiwaCaption(state: NaiwaState, rawName: string, language: 'en' | 'zho' = 'zho'): string {
  const zh = language !== 'en';
  // 中文里名字以字母 / 数字结尾（「奶蛙 B」）时，和后面的动词之间留一个空格。
  const name = zh && /[A-Za-z0-9]$/.test(rawName) ? rawName + ' ' : rawName;
  switch (state) {
    case 'working': return zh ? `${name}正在处理…` : `${name} is working…`;
    case 'thinking': return zh ? `${name}在想…` : `${name} is thinking…`;
    case 'listening': return zh ? '正在听…' : 'Listening…';
    case 'moving': return zh ? `${name}过去看看` : `${name} is heading over`;
    case 'placing': return zh ? '放到画布上了' : 'Placed on the canvas';
    case 'asking': return zh ? `${name}在等你回答` : `${name} is waiting for you`;
    case 'approval': return zh ? `${name}等你确认` : `${name} needs your approval`;
    case 'done': return zh ? '完成' : 'Done';
    case 'error': return zh ? '出错了' : 'Something failed';
    case 'stopped': return zh ? '已停止' : 'Stopped';
    default: return '';
  }
}

/** 蛇形描边的两条路径：都从右上角出发，一条走右边 → 底边，一条走上边 → 左边，在左下角会合。 */
export function snakePaths(width: number, height: number, radius = 12): [string, string] {
  const w = Math.max(width, radius * 2);
  const h = Math.max(height, radius * 2);
  const r = Math.min(radius, w / 2, h / 2);
  const clockwise = `M ${w - r} 0 A ${r} ${r} 0 0 1 ${w} ${r} L ${w} ${h - r} A ${r} ${r} 0 0 1 ${w - r} ${h} L ${r} ${h}`;
  const counter = `M ${w - r} 0 L ${r} 0 A ${r} ${r} 0 0 0 0 ${r} L 0 ${h - r} A ${r} ${r} 0 0 0 ${r} ${h}`;
  return [clockwise, counter];
}

function targetRect(target: NaiwaPresenceAgent['target'], byId: Map<string, NaiwaPresenceNode>): Rect | null {
  if ('nodeId' in target) {
    const node = byId.get(target.nodeId);
    if (!node || node.isVisible === false) return null;
    return { x: node.position.x, y: node.position.y, width: node.width || 320, height: node.height || 200 };
  }
  return { x: target.x, y: target.y, width: 0, height: 0 };
}

/** 身体左上角：TapNow 式站在节点右上角上——小脚踩在节点上沿、身子一半伸出右边；同一节点上的第 n 个 Agent 向左错开；点目标居中。 */
/**
 * 防重叠：同一节点上的第 k 个 Agent 沿上沿往左排成一小串（每个让出一整个身位 + 道具：NAIWA_SLOT_STEP 个身位、再高 4 格，像排队站在边上），
 * 只有第 0 个（最先到的）显示 caption 与思考气泡，后面的只露身子——caption 往右伸，排队的往左站，互不压住。
 * 身位按精灵画框算：右手边的画笔 / 棋盘格小图、头顶的「?」字形会伸出 32px 框外 2–4 格（naiwaPixelArt OVERLAYS_FULL），
 * 所以一步要比框宽（原来的 0.8 个身位会让后一只的画笔戳进前一只身子里）。
 */
export const NAIWA_SLOT_STEP = 1.25;
export function bodyAt(rect: Rect, slot: number, px: number, scale: number) {
  const isPoint = rect.width === 0 && rect.height === 0;
  return {
    left: isPoint ? rect.x - px / 2 + slot * px * NAIWA_SLOT_STEP : rect.x + rect.width - px * 0.7 - slot * px * NAIWA_SLOT_STEP,
    top: isPoint ? rect.y - px / 2 : rect.y - px * 0.86 - slot * 4 * scale,
  };
}

const WAITING_STATES = new Set<NaiwaState>(['approval', 'asking']);

/**
 * 确认卡放哪：贴着奶家人、在节点右边从节点上沿往下排（卡片左上角 = 锚点）。
 * 节点工具条总在节点上沿之上、以节点为中心，卡片从上沿往下走就永远不会被工具条盖住（原来卡片右下角挂在节点右上角、往左上长，
 * 正好压在选中节点的工具条下面，按钮点不到）。点目标：挂在身体右边。
 */
export function approvalCardAnchor(rect: { x: number; y: number; width: number; height: number }, px: number, scale: number, bodyTop: number) {
  const isPoint = rect.width === 0 && rect.height === 0;
  return isPoint
    ? { left: rect.x + px / 2 + 6 * scale, top: bodyTop }
    : { left: rect.x + rect.width + px * 0.3 + 8 * scale, top: rect.y + 4 * scale };
}

/** 「<名字> 等你确认」卡：挂在等待的节点右上方（creature 头顶左边），先不 / 改一下 / 确认 调登记的处理函数。 */
function NaiwaApprovalCard({ agent, anchor, scale, language, onCollapse }: { agent: NaiwaPresenceAgent; anchor: { left: number; top: number }; scale: number; language: 'en' | 'zho'; onCollapse: () => void }) {
  const approval = agent.approval!;
  const zh = language !== 'en';
  const handled = useNaiwaPresenceStore(state => Boolean(state.approvalHandlers[agent.id]));
  const act = (action: NaiwaApprovalAction) => { runNaiwaApproval(agent.id, action); };
  const heading = approval.ask ? (zh ? '在问你' : 'has a question') : (zh ? '等你确认' : 'needs your OK');
  const confirm = approval.confirmLabel || (approval.ask ? (zh ? '去回答' : 'Answer') : (zh ? '确认' : 'Confirm'));
  const labelId = `naiwa-approval-${agent.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  // 卡片画在屏幕层（portal 到 body、position: fixed），跟着世界层里这个 0 尺寸锚点走：
  // 画布上的节点工具条 / 提示词条都是屏幕层浮层，卡片留在世界层里就会被它们盖住、按钮点不到。
  // 屏幕上固定大小（不随缩放），和 TapNow 一样；平移缩放时每帧量一次锚点（只在有卡片时）。
  const anchorRef = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState({ x: 0, y: 0 });
  useLayoutEffect(() => {
    let frame = 0;
    const tick = () => {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (rect) setScreen(previous => (previous.x === rect.left && previous.y === rect.top ? previous : { x: rect.left, y: rect.top }));
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, []);
  void scale;
  return (
    <div ref={anchorRef} className={'naiwa-approval'} style={{ left: anchor.left, top: anchor.top } as CSSProperties} data-testid={'naiwa-approval-anchor'} data-agent={agent.id}>
      {createPortal(
      <div
        className={'naiwa-approval__card'}
        data-testid={'naiwa-approval-card'}
        data-agent={agent.id}
        style={{ left: screen.x, top: screen.y, '--naiwa-tint': naiwaTintVar(agent.tint) } as CSSProperties}
        role={'group'}
        aria-labelledby={labelId}
        data-workflow-overlay
        onPointerDown={event => event.stopPropagation()}
        onDoubleClick={event => event.stopPropagation()}
        onKeyDown={event => {
          event.stopPropagation();
          if (event.key === 'Escape') { event.preventDefault(); onCollapse(); }
        }}
      >
        <div className={'naiwa-approval__head'}>
          <NaiwaAgent state={agent.state} tint={agent.tint} character={agent.character} size={'avatar'} bubble={false} />
          <span id={labelId} className={'naiwa-approval__who'}><b>{agent.name}</b> {heading}</span>
          <button type={'button'} className={'naiwa-approval__close'} aria-label={zh ? '收起' : 'Collapse'} title={zh ? '收起' : 'Collapse'} onClick={onCollapse}>
            <svg viewBox={'0 0 16 16'} width={12} height={12} aria-hidden={'true'}><path d={'M4 4l8 8M12 4l-8 8'} /></svg>
          </button>
        </div>
        <p className={'naiwa-approval__title'}>{approval.title}</p>
        {approval.detail && <p className={'naiwa-approval__detail'}>{approval.detail}</p>}
        <div className={'naiwa-approval__actions'}>
          <button type={'button'} disabled={!handled} onClick={() => act('decline')} data-action={'decline'}>{zh ? '先不' : 'Not now'}</button>
          <button type={'button'} disabled={!handled} onClick={() => act('revise')} data-action={'revise'}>{zh ? '改一下' : 'Revise'}</button>
          <button type={'button'} className={'naiwa-approval__primary'} data-tone={approval.confirmTone === 'neutral' ? 'neutral' : undefined} disabled={!handled || approval.confirmDisabled} onClick={() => act('confirm')} data-action={'confirm'}>{confirm}</button>
        </div>
      </div>,
      document.body,
      )}
    </div>
  );
}

/** 一句一句换的思考气泡：每 3s 换一句（180ms 交叉淡化在 CSS 里）。 */
export const NAIWA_THOUGHT_MS = 3000;
function useThought(thought: string | string[] | undefined): { text: string; index: number } {
  const list = Array.isArray(thought) ? thought.filter(Boolean) : thought ? [thought] : [];
  const [index, setIndex] = useState(0);
  const key = list.join('\u0000');
  useEffect(() => {
    setIndex(0);
    if (list.length < 2) return;
    const timer = window.setInterval(() => setIndex(current => (current + 1) % list.length), NAIWA_THOUGHT_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { text: list.length ? list[index % list.length] : '', index };
}

const SNAKE_STATES = new Set<NaiwaState>(['working', 'placing']);
const THOUGHT_STATES = new Set<NaiwaState>(['thinking', 'working']);
const PAD = 5;

function PresenceAgent({ agent, rect, from, slot, scale, hasContent, language, zoom }: { agent: NaiwaPresenceAgent; rect: Rect; from: Rect | null; slot: number; scale: number; hasContent: boolean; language: 'en' | 'zho'; zoom: number }) {
  const state = useNaiwaState(agent.state);
  const drag = useNaiwaDrag(zoom);
  const dragging = drag.phase === 'drag' || drag.phase === 'hold';
  const px = NAIWA_SIZE_PX.body * scale;
  // 等你确认：节点上挂确认卡（可收起成 caption 上的「打开」）；同一节点只有第一个等待的 Agent 挂卡（后面的排队）。
  const waiting = WAITING_STATES.has(state) && Boolean(agent.approval);
  const [collapsed, setCollapsed] = useState(false);
  const approvalKey = agent.approval ? agent.approval.title + '\u0000' + (agent.approval.confirmLabel || '') : '';
  useEffect(() => { setCollapsed(false); }, [approvalKey]);
  const showCard = waiting && !collapsed;
  // 同一节点排队的（slot > 0）只露身子，不出 caption / 思考气泡（防重叠）；卡片打开时 caption 让给卡片头。
  // 牵在领队身上的家人飞行 / 离场时不出字（线已经说明了「谁派去的、去哪」，字会压在领队的 caption 上）。
  const quietFamily = Boolean(agent.tetherTo) && (state === 'moving' || Boolean(agent.leaving));
  const caption = slot > 0 || showCard || quietFamily ? '' : agent.caption ?? naiwaCaption(state, agent.name, language);
  // 换句的计时不因中途飞行 / 放置而重来；只在 thinking / working 时显示。
  const rotating = useThought(agent.thought);
  const thought = THOUGHT_STATES.has(state) && slot === 0 ? rotating : { text: '', index: 0 };
  const isPoint = rect.width === 0 && rect.height === 0;
  const { left: bodyLeft, top: bodyTop } = bodyAt(rect, slot, px, scale);
  // 牵在领队身上的家人不画飞行点线轨迹：牵线已经画出了从哪来（两根线叠在一起太乱，v2 第 2 轮对照）。瞳孔方向仍按飞行方向算。
  const flightFrom = state === 'moving' && from ? bodyAt(from, 0, px, scale) : null;
  const trailFrom = agent.tetherTo ? null : flightFrom;
  // 瞳孔跟着目标走：飞的时候看飞去的方向，到了之后看它正在处理的节点中心（身体在右上角，所以多半是往左下看）。
  const look: NaiwaLook = flightFrom
    ? naiwaLookFrom(bodyLeft - flightFrom.left, bodyTop - flightFrom.top)
    : isPoint ? [0, 0] : naiwaLookFrom(rect.x + rect.width / 2 - (bodyLeft + px / 2), rect.y + rect.height / 2 - (bodyTop + px / 2));
  const determinate = typeof agent.progress === 'number' && Number.isFinite(agent.progress);
  const [clockwise, counter] = snakePaths(rect.width + PAD * 2, rect.height + PAD * 2, 12 + PAD);
  const tint = { '--naiwa-tint': naiwaTintVar(agent.tint) } as CSSProperties;
  const working = !isPoint && SNAKE_STATES.has(state);
  const showSnake = working && hasContent;
  const showShimmer = working && !hasContent && state === 'working';
  const dash = determinate ? Math.round(Math.min(1, Math.max(0, agent.progress as number)) * 100) : 0;
  return (
    <div className={'naiwa-presence'} data-agent={agent.id} data-spawned={agent.spawned ? '' : undefined} data-leaving={agent.leaving ? '' : undefined} data-slot={slot} data-leader={agent.leader ? '' : undefined} data-state={state} data-thought={thought.text ? '' : undefined} data-tint={agent.tint} style={tint} data-testid={'naiwa-presence'}>
      {showSnake && (
        <svg
          className={'naiwa-presence__snake'}
          data-progress={determinate ? '' : undefined}
          style={{ left: rect.x - PAD, top: rect.y - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2, '--snake-w': `${2 * scale}px` } as CSSProperties}
          viewBox={`0 0 ${rect.width + PAD * 2} ${rect.height + PAD * 2}`}
          aria-hidden={'true'}
        >
          <path className={'naiwa-presence__snake-track'} d={clockwise} />
          <path className={'naiwa-presence__snake-track'} d={counter} />
          <path className={'naiwa-presence__snake-run'} d={clockwise} pathLength={100} style={determinate ? { strokeDasharray: `${dash} 200` } : undefined} />
          <path className={'naiwa-presence__snake-run'} d={counter} pathLength={100} style={determinate ? { strokeDasharray: `${dash} 200` } : undefined} />
        </svg>
      )}
      {showShimmer && (
        <div className={'naiwa-presence__shimmer'} style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }} aria-hidden={'true'} data-testid={'naiwa-presence-shimmer'} />
      )}
      {trailFrom && (
        <svg className={'naiwa-presence__trail'} style={{ left: 0, top: 0 }} width={1} height={1} aria-hidden={'true'} data-testid={'naiwa-presence-trail'}>
          <line x1={trailFrom.left + px / 2} y1={trailFrom.top + px / 2} x2={bodyLeft + px / 2} y2={bodyTop + px / 2} style={{ '--trail-w': `${2 * scale}px` } as CSSProperties} />
        </svg>
      )}
      {waiting && !isPoint && (
        <div className={'naiwa-presence__waiting'} style={{ left: rect.x - 3, top: rect.y - 3, width: rect.width + 6, height: rect.height + 6, '--wait-w': `${1.5 * scale}px` } as CSSProperties} aria-hidden={'true'} data-testid={'naiwa-presence-waiting'} />
      )}
      {agent.bracket && !isPoint && (
        <div className={'naiwa-presence__brackets'} style={{ left: rect.x - 10, top: rect.y - 10, width: rect.width + 20, height: rect.height + 20, '--bracket-w': `${2 * scale}px`, '--bracket-len': `${16 * scale}px` } as CSSProperties} aria-hidden={'true'}>
          <i data-corner={'tl'} /><i data-corner={'tr'} /><i data-corner={'bl'} /><i data-corner={'br'} />
        </div>
      )}
      {drag.phase !== 'idle' && (drag.phase !== 'hold') && (
        <svg className={'naiwa-presence__tether'} data-phase={drag.phase} width={1} height={1} aria-hidden={'true'} data-testid={'naiwa-presence-tether'} style={{ '--tether-w': `${1.25 * scale}px` } as CSSProperties}>
          <line className={'naiwa-presence__tether-halo'} x1={bodyLeft + px / 2} y1={bodyTop + px * 0.86} x2={bodyLeft + px / 2 + drag.offset.x} y2={bodyTop + px / 2 + drag.offset.y} />
          <line x1={bodyLeft + px / 2} y1={bodyTop + px * 0.86} x2={bodyLeft + px / 2 + drag.offset.x} y2={bodyTop + px / 2 + drag.offset.y} />
        </svg>
      )}
      <div className={'naiwa-presence__body'} data-drag={drag.phase === 'idle' ? undefined : drag.phase} style={{ left: bodyLeft, top: bodyTop, '--s': String(scale), translate: `${drag.offset.x}px ${drag.offset.y}px` } as CSSProperties}>
        <div className={'naiwa-presence__rise'}>
          <span className={'naiwa-presence__float'}>
            <NaiwaAgent state={state} tint={agent.tint} character={agent.character} look={look} bubble={!thought.text} size={'body'} leader={agent.leader} progress={state === 'working' ? agent.progress : undefined} />
            {thought.text && <span key={thought.index + thought.text} className={'naiwa-presence__thought'} data-testid={'naiwa-presence-thought'}>{thought.text}</span>}
          </span>
          {caption && waiting && collapsed ? (
            <button type={'button'} className={'naiwa-presence__caption naiwa-presence__reopen'} data-workflow-overlay onPointerDown={event => event.stopPropagation()} onClick={() => setCollapsed(false)} data-testid={'naiwa-approval-reopen'}>
              {caption}<span aria-hidden={'true'}> · </span>{language === 'en' ? 'Open' : '打开'}
            </button>
          ) : caption ? <span className={'naiwa-presence__caption'} data-shimmer={state === 'working' || state === 'thinking' ? '' : undefined}>{caption}</span> : null}
        </div>
      </div>
      {agent.peek && slot === 0 && !showCard && <NaiwaPeek agent={agent} left={bodyLeft + drag.offset.x} top={bodyTop + drag.offset.y} px={px} scale={scale} language={language} dragging={dragging} drag={drag} />}
      {showCard && slot === 0 && <NaiwaApprovalCard agent={agent} anchor={approvalCardAnchor(rect, px, scale, bodyTop)} scale={scale} language={language} onCollapse={() => setCollapsed(true)} />}
      <span className={'naiwa-presence__sr'} role={'status'} aria-live={'polite'}>{caption ? `${agent.name}：${caption}` : ''}</span>
    </div>
  );
}

/** 拖奶蛙（TapNow V1 1:16–1:18 逐帧）：按住小人能拖离它的节点，身后一条细点线（tether）连回节点上的原位；
 *  小人不是 1:1 贴着指针，而是 ≈90ms 的跟随（TapNow 快拖时小人落后指针约 1/10 秒）；松手先停 ≈600ms，再 320ms 弹回原位、点线跟着收回。
 *  减弱动效：跟手 1:1、松手直接回原位，不弹。只是装饰：不改节点、不改会话。 */
export const NAIWA_DRAG_FOLLOW_MS = 90;
export const NAIWA_DRAG_HOLD_MS = 600;
export const NAIWA_DRAG_RETURN_MS = 320;
type DragPhase = 'idle' | 'drag' | 'hold' | 'return';
const prefersReducedMotion = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 指针按下后超过 4px 才算拖（小于这个仍是「点一下打开会话」）。 */
export const NAIWA_DRAG_SLOP_PX = 4;

function useNaiwaDrag(zoom: number) {
  const [phase, setPhase] = useState<DragPhase>('idle');
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const live = useRef({ x: 0, y: 0 });
  const goal = useRef({ x: 0, y: 0 });
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const moved = useRef(false);
  const frame = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const k = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  useEffect(() => () => { cancelAnimationFrame(frame.current); clearTimeout(timer.current); }, []);
  const follow = () => {
    cancelAnimationFrame(frame.current);
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(64, now - last); last = now;
      const a = 1 - Math.exp(-dt / NAIWA_DRAG_FOLLOW_MS);
      live.current = { x: live.current.x + (goal.current.x - live.current.x) * a, y: live.current.y + (goal.current.y - live.current.y) * a };
      setOffset({ ...live.current });
      if (Math.hypot(goal.current.x - live.current.x, goal.current.y - live.current.y) > 0.3 || start.current) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };
  const settleHome = () => {
    cancelAnimationFrame(frame.current);
    goal.current = { x: 0, y: 0 };
    if (prefersReducedMotion()) { live.current = { x: 0, y: 0 }; setOffset({ x: 0, y: 0 }); setPhase('idle'); return; }
    // 弹回：320ms，略冲过头再回稳（easeOutBack），点线跟着身体一起收回（同一个 offset）。
    setPhase('return');
    const from = { ...live.current };
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / NAIWA_DRAG_RETURN_MS);
      const c = 1.4;
      const e = 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
      live.current = { x: from.x * (1 - e), y: from.y * (1 - e) };
      setOffset({ ...live.current });
      if (t < 1) frame.current = requestAnimationFrame(step);
      else { live.current = { x: 0, y: 0 }; setOffset({ x: 0, y: 0 }); setPhase('idle'); }
    };
    frame.current = requestAnimationFrame(step);
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    clearTimeout(timer.current);
    start.current = { x: event.clientX - live.current.x * k, y: event.clientY - live.current.y * k, id: event.pointerId };
    moved.current = false;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* jsdom */ }
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const from = start.current;
    if (!from || from.id !== event.pointerId) return;
    const next = { x: (event.clientX - from.x) / k, y: (event.clientY - from.y) / k };
    if (!moved.current && Math.hypot(next.x * k, next.y * k) < NAIWA_DRAG_SLOP_PX) return;
    if (!moved.current) { moved.current = true; setPhase('drag'); }
    goal.current = next;
    if (prefersReducedMotion()) { live.current = next; setOffset(next); } else follow();
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    if (!start.current || start.current.id !== event.pointerId) return;
    start.current = null;
    if (!moved.current) return;
    setPhase('hold');
    timer.current = setTimeout(settleHome, prefersReducedMotion() ? 0 : NAIWA_DRAG_HOLD_MS);
  };
  /** 拖过就吞掉随后的 click（不打开会话）。 */
  const swallowClick = () => { if (!moved.current) return false; moved.current = false; return true; };
  return { phase, offset, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp }, swallowClick };
}

/** 悬停 / 聚焦奶蛙 → 会话迷你卡（TapNow V1 78.85 逐帧 2026-12-05：进 1 帧、出更快，锚在小人上方）。
 *  TapNow 卡：第一行 = 小人头像 · 会话标题（身份色、淡）· ◉ 停止 · ⤢ 展开；第二行 = 最近一句（白）。Iris 同样两行，头像用奶家人自己的像素精灵。
 *  命中区 = 奶蛙身体大小的透明按钮（键盘可聚焦，Enter 打开会话；按住可拖，见 useNaiwaDrag）。只读，不改节点。 */
function NaiwaPeek({ agent, left, top, px, scale, language, dragging, drag }: { agent: NaiwaPresenceAgent; left: number; top: number; px: number; scale: number; language: 'en' | 'zho'; dragging: boolean; drag: ReturnType<typeof useNaiwaDrag> }) {
  const [open, setOpen] = useState(false);
  const peek = agent.peek!;
  const canStop = useNaiwaPresenceStore(state => Boolean(state.stopHandlers[agent.id]));
  const openSession = () => { useNaiwaPresenceStore.getState().openHandlers[agent.id]?.(); setOpen(false); };
  const stop = () => { useNaiwaPresenceStore.getState().stopHandlers[agent.id]?.(); };
  const zh = language !== 'en';
  const label = zh ? '打开会话' : 'Open session';
  const stopLabel = zh ? '停止' : 'Stop';
  const shown = open && !dragging;
  return (
    <div className={'naiwa-peek'} data-open={shown ? '' : undefined} data-dragging={dragging ? '' : undefined} style={{ left, top, width: px, height: px, '--s': String(scale), '--naiwa-tint': naiwaTintVar(agent.tint) } as CSSProperties}
      onPointerEnter={() => setOpen(true)} onPointerLeave={() => setOpen(false)}>
      <button type={'button'} className={'naiwa-peek__hit'} data-workflow-overlay aria-label={`${agent.name} · ${peek.title} · ${label}`}
        {...drag.handlers}
        onPointerDown={event => { event.stopPropagation(); drag.handlers.onPointerDown(event); }}
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onClick={() => { if (!drag.swallowClick()) openSession(); }} data-testid={'naiwa-peek-hit'} />
      <div className={'naiwa-peek__card'} role={'tooltip'} aria-hidden={shown ? undefined : 'true'} data-testid={'naiwa-peek-card'}>
        <span className={'naiwa-peek__head'}>
          <span className={'naiwa-peek__avatar'} aria-hidden={'true'} data-testid={'naiwa-peek-avatar'}><NaiwaAgent state={'idle'} tint={agent.tint} character={agent.character} size={'avatar'} bubble={false} /></span>
          <span className={'naiwa-peek__title'}>{peek.title}</span>
          {canStop && <button type={'button'} className={'naiwa-peek__icon'} data-workflow-overlay tabIndex={-1} aria-label={stopLabel} title={stopLabel} onPointerDown={event => event.stopPropagation()} onClick={stop} data-testid={'naiwa-peek-stop'}><svg viewBox={'0 0 16 16'} width={14} height={14} aria-hidden={'true'}><circle cx={'8'} cy={'8'} r={'6.25'} /><rect x={'5.75'} y={'5.75'} width={'4.5'} height={'4.5'} rx={'1'} /></svg></button>}
          <button type={'button'} className={'naiwa-peek__icon naiwa-peek__open'} data-workflow-overlay tabIndex={-1} aria-label={label} title={label} onPointerDown={event => event.stopPropagation()} onClick={openSession}><Maximize2 size={13} strokeWidth={1.75} aria-hidden={'true'} /></button>
        </span>
        {peek.line && <span className={'naiwa-peek__line'}>{peek.line}</span>}
      </div>
    </div>
  );
}

export function NaiwaPresenceLayer({ nodes, zoom, canvasId, language = 'zho' }: { nodes: readonly NaiwaPresenceNode[]; zoom: number; canvasId?: string | null; language?: 'en' | 'zho' }) {
  const agents = useNaiwaPresenceStore(state => state.agents);
  const byId = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes]);
  const scale = naiwaBodyScale(zoom);
  const list = Object.values(agents).filter(agent => !agent.canvasId || !canvasId || agent.canvasId === canvasId);
  if (!list.length) return null;
  // 先排位：每个 Agent 的目标框、同节点里的序号、身体位置（交接点线要知道两头在哪）。
  const slots = new Map<string, number>();
  const px = NAIWA_SIZE_PX.body * scale;
  const placed = list.flatMap(agent => {
    const rect = targetRect(agent.target, byId);
    if (!rect) return [];
    const key = 'nodeId' in agent.target ? agent.target.nodeId : `${agent.target.x},${agent.target.y}`;
    const slot = slots.get(key) || 0;
    slots.set(key, slot + 1);
    return [{ agent, rect, slot, at: bodyAt(rect, slot, px, scale) }];
  });
  const byAgent = new Map(placed.map(item => [item.agent.id, item]));
  const handoffs = placed.flatMap(item => {
    const source = item.agent.handoffFrom ? byAgent.get(item.agent.handoffFrom) : undefined;
    return source ? [{ id: item.agent.id, from: source.at, to: item.at }] : [];
  });
  // 多 Agent 派活：牵在领队身上的家人，从领队身上到自己身上一根身份色细线（path 的 d 用与身体同一条飞行曲线过渡，飞的时候线跟着伸）。
  const tethers = placed.flatMap(item => {
    const lead = item.agent.tetherTo ? byAgent.get(item.agent.tetherTo) : undefined;
    return lead ? [{ id: item.agent.id, tint: item.agent.tint, leaving: Boolean(item.agent.leaving), from: lead.at, to: item.at }] : [];
  });
  return (
    <div className={'naiwa-presence-layer'} data-testid={'naiwa-presence-layer'}>
      {tethers.length > 0 && (
        <svg className={'naiwa-presence__family'} width={1} height={1} aria-hidden={'true'} style={{ '--family-w': `${1.25 * scale}px` } as CSSProperties}>
          {tethers.map(line => {
            const d = `M ${line.from.left + px / 2} ${line.from.top + px * 0.6} L ${line.to.left + px / 2} ${line.to.top + px * 0.6}`;
            return <path key={line.id} d={d} data-testid={'naiwa-presence-family-tether'} data-to={line.id} data-leaving={line.leaving ? '' : undefined} style={{ d: `path('${d}')`, '--naiwa-tint': naiwaTintVar(line.tint) } as CSSProperties} />;
          })}
        </svg>
      )}
      {handoffs.length > 0 && (
        <svg className={'naiwa-presence__handoff'} width={1} height={1} aria-hidden={'true'} style={{ '--trail-w': `${2 * scale}px` } as CSSProperties}>
          {handoffs.map(line => (
            <line key={line.id} data-testid={'naiwa-presence-handoff'} data-to={line.id} x1={line.from.left + px / 2} y1={line.from.top + px / 2} x2={line.to.left + px / 2} y2={line.to.top + px / 2} />
          ))}
        </svg>
      )}
      {placed.map(({ agent, rect, slot }) => {
        const from = agent.from ? targetRect(agent.from, byId) : null;
        const hasContent = 'nodeId' in agent.target ? naiwaNodeHasContent(byId.get(agent.target.nodeId)) : true;
        return <PresenceAgent key={agent.id} agent={agent} rect={rect} from={from} slot={slot} scale={scale} hasContent={hasContent} language={language} zoom={zoom} />;
      })}
    </div>
  );
}
