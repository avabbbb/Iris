// 奶蛙在画布上的身体（Phase 0 动画系统，DESIGN.md §16.5）：挂在 InfiniteWorkflow 的 .workflow-world 里，随平移缩放。
// 每个在场 Agent 画：站在目标节点右上角上的 32px 奶家人像素精灵（TapNow 式：小、锐、没有环没有投影，拿着画笔干活）（从节点后升起，不是淡入；轻点头在精灵条里）、头顶一句思考气泡（每 3s 换一句）、
// 旁边一行 caption（处理中扫光）、进度（有内容的节点 = 两条身份色短线从奶蛙所在角跑向对角的蛇形描边；空白节点 = 内部微光骨架）、
// 飞行 520ms 弹簧（先蓄力、冲过头、回稳；瞳孔一路看着目标，落地压扁一下）并留一条淡出的虚线轨迹、分组时框四角的身份色角标。
// 数据只来自 useNaiwaPresenceStore；这里不计时、不编造进度。减弱动效：不升起、不移动、不扫光、描边静止。
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useNaiwaPresenceStore, type NaiwaPresenceAgent } from '../../stores/useNaiwaPresenceStore';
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
 * 防重叠：同一节点上的第 k 个 Agent 沿上沿往左排成一小串（每个让出 0.8 个身位、再高 4 格，像排队站在边上），
 * 只有第 0 个（最先到的）显示 caption 与思考气泡，后面的只露身子——caption 往右伸，排队的往左站，互不压住。
 */
export function bodyAt(rect: Rect, slot: number, px: number, scale: number) {
  const isPoint = rect.width === 0 && rect.height === 0;
  return {
    left: isPoint ? rect.x - px / 2 + slot * (px + 4 * scale) : rect.x + rect.width - px * 0.7 - slot * px * 0.8,
    top: isPoint ? rect.y - px / 2 : rect.y - px * 0.86 - slot * 4 * scale,
  };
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

function PresenceAgent({ agent, rect, from, slot, scale, hasContent, language }: { agent: NaiwaPresenceAgent; rect: Rect; from: Rect | null; slot: number; scale: number; hasContent: boolean; language: 'en' | 'zho' }) {
  const state = useNaiwaState(agent.state);
  const px = NAIWA_SIZE_PX.body * scale;
  // 同一节点排队的（slot > 0）只露身子，不出 caption / 思考气泡（防重叠）。
  const caption = slot > 0 ? '' : agent.caption ?? naiwaCaption(state, agent.name, language);
  // 换句的计时不因中途飞行 / 放置而重来；只在 thinking / working 时显示。
  const rotating = useThought(agent.thought);
  const thought = THOUGHT_STATES.has(state) && slot === 0 ? rotating : { text: '', index: 0 };
  const isPoint = rect.width === 0 && rect.height === 0;
  const { left: bodyLeft, top: bodyTop } = bodyAt(rect, slot, px, scale);
  const trailFrom = state === 'moving' && from ? bodyAt(from, 0, px, scale) : null;
  // 瞳孔跟着目标走：飞的时候看飞去的方向，到了之后看它正在处理的节点中心（身体在右上角，所以多半是往左下看）。
  const look: NaiwaLook = trailFrom
    ? naiwaLookFrom(bodyLeft - trailFrom.left, bodyTop - trailFrom.top)
    : isPoint ? [0, 0] : naiwaLookFrom(rect.x + rect.width / 2 - (bodyLeft + px / 2), rect.y + rect.height / 2 - (bodyTop + px / 2));
  const determinate = typeof agent.progress === 'number' && Number.isFinite(agent.progress);
  const [clockwise, counter] = snakePaths(rect.width + PAD * 2, rect.height + PAD * 2, 12 + PAD);
  const tint = { '--naiwa-tint': naiwaTintVar(agent.tint) } as CSSProperties;
  const working = !isPoint && SNAKE_STATES.has(state);
  const showSnake = working && hasContent;
  const showShimmer = working && !hasContent && state === 'working';
  const dash = determinate ? Math.round(Math.min(1, Math.max(0, agent.progress as number)) * 100) : 0;
  return (
    <div className={'naiwa-presence'} data-agent={agent.id} data-slot={slot} data-leader={agent.leader ? '' : undefined} data-state={state} data-thought={thought.text ? '' : undefined} data-tint={agent.tint} style={tint} data-testid={'naiwa-presence'}>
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
      {agent.bracket && !isPoint && (
        <div className={'naiwa-presence__brackets'} style={{ left: rect.x - 10, top: rect.y - 10, width: rect.width + 20, height: rect.height + 20, '--bracket-w': `${2 * scale}px`, '--bracket-len': `${16 * scale}px` } as CSSProperties} aria-hidden={'true'}>
          <i data-corner={'tl'} /><i data-corner={'tr'} /><i data-corner={'bl'} /><i data-corner={'br'} />
        </div>
      )}
      <div className={'naiwa-presence__body'} style={{ left: bodyLeft, top: bodyTop, '--s': String(scale) } as CSSProperties}>
        <div className={'naiwa-presence__rise'}>
          <span className={'naiwa-presence__float'}>
            <NaiwaAgent state={state} tint={agent.tint} character={agent.character} look={look} bubble={!thought.text} size={'body'} leader={agent.leader} progress={state === 'working' ? agent.progress : undefined} />
            {thought.text && <span key={thought.index + thought.text} className={'naiwa-presence__thought'} data-testid={'naiwa-presence-thought'}>{thought.text}</span>}
          </span>
          {caption && <span className={'naiwa-presence__caption'} data-shimmer={state === 'working' || state === 'thinking' ? '' : undefined}>{caption}</span>}
        </div>
      </div>
      <span className={'naiwa-presence__sr'} role={'status'} aria-live={'polite'}>{caption ? `${agent.name}：${caption}` : ''}</span>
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
  return (
    <div className={'naiwa-presence-layer'} data-testid={'naiwa-presence-layer'}>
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
        return <PresenceAgent key={agent.id} agent={agent} rect={rect} from={from} slot={slot} scale={scale} hasContent={hasContent} language={language} />;
      })}
    </div>
  );
}
