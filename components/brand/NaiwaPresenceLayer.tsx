// 奶蛙在画布上的身体（Phase 0 动画系统，DESIGN.md §16.5）：挂在 InfiniteWorkflow 的 .workflow-world 里，随平移缩放。
// 每个在场 Agent 画四样东西：站在目标节点上沿的 44px 奶蛙（从节点后升起，不是淡入）、旁边一行 caption（处理中扫光）、
// 目标节点外的蛇形描边（两条身份色短线从奶蛙所在角跑向对角；有进度时是确定描边）、分组时框四角的身份色角标。
// 数据只来自 useNaiwaPresenceStore；这里不计时、不编造进度。减弱动效：不升起、不移动、不扫光、描边静止。
import { useMemo, type CSSProperties } from 'react';
import { useNaiwaPresenceStore, type NaiwaPresenceAgent } from '../../stores/useNaiwaPresenceStore';
import { NaiwaAgent, useNaiwaState } from './NaiwaAgent';
import { NAIWA_SIZE_PX, naiwaTintVar, type NaiwaState } from './naiwaAgentModel';
import '../../styles/naiwa.css';
import '../../styles/naiwaPresence.css';

export interface NaiwaPresenceNode {
  id: string;
  position: { x: number; y: number };
  width: number;
  height: number;
  isVisible?: boolean;
}

interface Rect { x: number; y: number; width: number; height: number }

/** 身体按 1/缩放 反缩放，屏幕上大致保持 44px；夹住两端，太远时变小、太近时不变巨大。 */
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
    case 'approval': return zh ? '等你确认' : 'Needs your approval';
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

function targetRect(agent: NaiwaPresenceAgent, byId: Map<string, NaiwaPresenceNode>): Rect | null {
  if ('nodeId' in agent.target) {
    const node = byId.get(agent.target.nodeId);
    if (!node || node.isVisible === false) return null;
    return { x: node.position.x, y: node.position.y, width: node.width || 320, height: node.height || 200 };
  }
  return { x: agent.target.x, y: agent.target.y, width: 0, height: 0 };
}

const SNAKE_STATES = new Set<NaiwaState>(['working', 'placing']);
const PAD = 5;

function PresenceAgent({ agent, rect, slot, scale, language }: { agent: NaiwaPresenceAgent; rect: Rect; slot: number; scale: number; language: 'en' | 'zho' }) {
  const state = useNaiwaState(agent.state);
  const px = NAIWA_SIZE_PX.body * scale;
  const caption = agent.caption ?? naiwaCaption(state, agent.name, language);
  const isPoint = rect.width === 0 && rect.height === 0;
  // 身体：节点右上角，下沿压进节点上沿 30%；同一节点上的第 n 个 Agent 向左错开。
  const bodyLeft = isPoint ? rect.x - px / 2 : rect.x + rect.width - px - 10 * scale - slot * (px + 8 * scale);
  const bodyTop = isPoint ? rect.y - px / 2 : rect.y - px * 0.72;
  const determinate = typeof agent.progress === 'number' && Number.isFinite(agent.progress);
  const [clockwise, counter] = snakePaths(rect.width + PAD * 2, rect.height + PAD * 2, 12 + PAD);
  const tint = { '--naiwa-tint': naiwaTintVar(agent.tint) } as CSSProperties;
  const showSnake = !isPoint && SNAKE_STATES.has(state);
  const dash = determinate ? Math.round(Math.min(1, Math.max(0, agent.progress as number)) * 100) : 0;
  return (
    <div className={'naiwa-presence'} data-agent={agent.id} data-state={state} data-tint={agent.tint} style={tint} data-testid={'naiwa-presence'}>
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
      {agent.bracket && !isPoint && (
        <div className={'naiwa-presence__brackets'} style={{ left: rect.x - 10, top: rect.y - 10, width: rect.width + 20, height: rect.height + 20, '--bracket-w': `${2 * scale}px`, '--bracket-len': `${16 * scale}px` } as CSSProperties} aria-hidden={'true'}>
          <i data-corner={'tl'} /><i data-corner={'tr'} /><i data-corner={'bl'} /><i data-corner={'br'} />
        </div>
      )}
      <div className={'naiwa-presence__body'} style={{ left: bodyLeft, top: bodyTop, '--s': String(scale) } as CSSProperties}>
        <div className={'naiwa-presence__rise'}>
          <NaiwaAgent state={state} tint={agent.tint} size={'body'} progress={state === 'working' ? agent.progress : undefined} />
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
  const slots = new Map<string, number>();
  return (
    <div className={'naiwa-presence-layer'} data-testid={'naiwa-presence-layer'}>
      {list.map(agent => {
        const rect = targetRect(agent, byId);
        if (!rect) return null;
        const key = 'nodeId' in agent.target ? agent.target.nodeId : `${agent.target.x},${agent.target.y}`;
        const slot = slots.get(key) || 0;
        slots.set(key, slot + 1);
        return <PresenceAgent key={agent.id} agent={agent} rect={rect} slot={slot} scale={scale} language={language} />;
      })}
    </div>
  );
}
