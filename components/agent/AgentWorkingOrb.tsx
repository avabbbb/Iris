// Agent 工作状态胶囊：奶蛙（奶蛙动画系统的 NaiwaAgent，components/brand/NaiwaAgent.tsx）+ 静态标签的圆角矩形。
// 动效只在奶蛙像素精灵自己身上（逐帧动作 + 旁边的像素字形，没有外环），字是静的、无扫光 / 打字机；换阶段时旧胶囊模糊 + 右滑 + 淡出，新胶囊淡入。
// 状态全部来自真实事件（agentWorkingPhase）：data-state 是工作阶段，奶蛙的姿态是 naiwa（问 / 批 / 停 / 处理 / 思考）。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NaiwaAgent } from '../brand/NaiwaAgent';
import { naiwaStateFromOrb, type NaiwaState, type NaiwaTint } from '../brand/naiwaAgentModel';
import type { AgentOrbState } from './agentWorkingPhase';
import '../../styles/agentWorking.css';
import '../../styles/fluid.css';

/** 换阶段的离场时长，与 agentWorking.css 里 .agent-orb-phase[data-leaving] 的 --motion-medium 对齐。 */
const LEAVE_MS = 320;

/** 奶蛙尺寸：20（行内 = avatar 档，不带气泡）/ 32（工作胶囊 = composer 档，带「…」气泡）。 */
export type AgentOrbSize = 20 | 32;

const sizeName = (size: AgentOrbSize) => (size >= 32 ? 'composer' : 'avatar');

/** 只要一只奶蛙（运行中的工具行、输入框「运行中」）。20px 不带气泡。 */
export function AgentOrbIcon({ state, naiwa, tint, size = 20, label }: { state: AgentOrbState; naiwa?: NaiwaState; tint?: NaiwaTint; size?: AgentOrbSize; label?: string }) {
  return (
    <span className="agent-orb" data-state={state} data-size={size} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <NaiwaAgent state={naiwa ?? naiwaStateFromOrb(state)} tint={tint} size={sizeName(size)} />
    </span>
  );
}

type Phase = { key: string; label: string; state: AgentOrbState; naiwa: NaiwaState };

/**
 * 运行中的胶囊。meta 放在胶囊尾部（步数 / 用时），不参与换场动画；里面带 .agent-orb-meta-extra 的部分在窄容器里先藏。
 * 外层 .agent-orb-host 是 inline-size 容器：胶囊按所在栏宽收紧，标签省略号截断，完整文案在 title 与读屏里都在。
 */
export function AgentWorkingOrb({ label, state, naiwa, tint, meta, size = 32 }: {
  label: string;
  state: AgentOrbState;
  naiwa?: NaiwaState;
  tint?: NaiwaTint;
  meta?: ReactNode;
  size?: AgentOrbSize;
}) {
  const shown = naiwa ?? naiwaStateFromOrb(state);
  const current: Phase = { key: state + '|' + shown + '|' + label, label, state, naiwa: shown };
  const [leaving, setLeaving] = useState<Phase | null>(null);
  const previous = useRef<Phase>(current);

  useEffect(() => {
    if (previous.current.key === current.key) return;
    setLeaving(previous.current);
    previous.current = current;
    const timer = window.setTimeout(() => setLeaving(null), LEAVE_MS);
    return () => window.clearTimeout(timer);
    // current 每次渲染都是新对象，只按 key 判断阶段是否变化。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current.key]);

  return (
    <div className="agent-orb-host">
      <div className="agent-orb-pill" data-size={size} data-state={state} data-naiwa={shown} data-testid="agent-working-orb" role="status" aria-live="polite" data-tip={label + '…'}>
        <span className="agent-orb-stack">
          {leaving && <OrbPhase key={'out-' + leaving.key} phase={leaving} size={size} tint={tint} leaving />}
          <OrbPhase key={'in-' + current.key} phase={current} size={size} tint={tint} />
        </span>
        {meta != null && meta !== '' && <span className="agent-orb-meta">{meta}</span>}
      </div>
    </div>
  );
}

function OrbPhase({ phase, size, tint, leaving }: { phase: Phase; size: AgentOrbSize; tint?: NaiwaTint; leaving?: boolean }) {
  return (
    <span className="agent-orb-phase" data-leaving={leaving ? '' : undefined} aria-hidden={leaving || undefined}>
      <span className="agent-orb" data-state={phase.state} data-size={size} aria-hidden="true"><NaiwaAgent state={phase.naiwa} tint={tint} size={sizeName(size)} /></span>
      <span className="agent-orb-label">{phase.label}…</span>
    </span>
  );
}
