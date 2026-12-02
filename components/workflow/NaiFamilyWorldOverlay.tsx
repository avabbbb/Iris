// Layer 1 (克制发丝手绘群组框 / 细流光连线 / 小巧跨锚点奶家人) + Layer 3 (极简哑光「好了 N 件」汇合回执)
// 对标 TapNow 克制工业美学：零霓虹光晕、零巨大对话浮泡。
import { useNaiFamilyChoreographyStore } from '../../stores/useNaiFamilyChoreographyStore';
import { useNaiwaSpriteStore } from '../../stores/useNaiwaSpriteStore';
import { NaiwaSprite } from '../brand/NaiwaSprite';

export interface NaiFamilyWorldOverlayProps {
  language?: 'en' | 'zho';
  onFocusNodes?: (nodeIds: string[]) => void;
}

function buildWobblyRectPath(w: number, h: number): string {
  const r = 14;
  return [
    `M ${r} 2`,
    `Q ${Math.round(w * 0.28)} 0 ${Math.round(w * 0.52)} 2`,
    `T ${w - r} 2`,
    `Q ${w} 2 ${w - 1} ${r}`,
    `Q ${w + 1} ${Math.round(h * 0.48)} ${w - 1} ${h - r}`,
    `Q ${w - 1} ${h} ${w - r} ${h - 1}`,
    `Q ${Math.round(w * 0.56)} ${h + 1} ${r} ${h - 1}`,
    `Q 0 ${h - 1} 2 ${h - r}`,
    `Q 0 ${Math.round(h * 0.45)} 2 ${r}`,
    `Q 2 2 ${r} 2 Z`,
  ].join(' ');
}

function buildCubicBezierPath(from: { x: number; y: number }, to: { x: number; y: number }): string {
  const dx = Math.max(80, Math.abs(to.x - from.x) * 0.44);
  return `M ${from.x} ${from.y} C ${from.x + dx} ${from.y}, ${to.x - dx} ${to.y}, ${to.x} ${to.y}`;
}

export function NaiFamilyWorldOverlay({
  language = 'zho',
  onFocusNodes,
}: NaiFamilyWorldOverlayProps) {
  const enabled = useNaiwaSpriteStore(state => state.enabled);
  const sketchFrames = useNaiFamilyChoreographyStore(state => state.sketchFrames);
  const laserWires = useNaiFamilyChoreographyStore(state => state.laserWires);
  const actors = useNaiFamilyChoreographyStore(state => state.actors);
  const convergence = useNaiFamilyChoreographyStore(state => state.convergence);

  if (!enabled) return null;
  if (
    sketchFrames.length === 0
    && laserWires.length === 0
    && actors.length === 0
    && !convergence?.visible
  ) {
    return null;
  }

  return (
    <div className="nf-world-overlay" data-testid="naifamily-world-overlay">
      {/* Layer 1A: 极细发丝分组框 */}
      {sketchFrames.map(frame => {
        const w = Math.max(120, Math.round(frame.width));
        const h = Math.max(100, Math.round(frame.height));
        const d = buildWobblyRectPath(w, h);
        return (
          <div
            key={frame.id}
            className={`nf-sketch-frame nf-sketch-frame--${frame.phase}`}
            data-testid={`naifamily-sketch-frame-${frame.id}`}
            data-phase={frame.phase}
            style={{
              left: frame.x,
              top: frame.y,
              width: w,
              height: h,
              ['--nf-accent' as string]: frame.color,
            }}
          >
            <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
              <path className="nf-sketch-frame__path" d={d} />
            </svg>
            <span className="nf-sketch-frame__label">{frame.label}</span>
          </div>
        );
      })}

      {/* Layer 1B: TapNow 同款 1.6px 细牵引曲线 */}
      {laserWires.length > 0 && (
        <svg className="nf-laser-layer" aria-hidden="true">
          {laserWires.map(wire => {
            const d = buildCubicBezierPath(wire.from, wire.to);
            return (
              <g
                key={wire.id}
                className={`nf-laser-wire ${wire.drawn ? 'is-drawn' : ''}`}
                data-testid={`naifamily-laser-wire-${wire.id}`}
                style={{ ['--nf-wire' as string]: wire.color }}
              >
                <path className="nf-laser-wire__core" d={d} />
              </g>
            );
          })}
        </svg>
      )}

      {/* Layer 1C: 小巧克制的 30px 活体奶蛙 / 奶蛋 */}
      {actors.filter(actor => actor.visible).map(actor => (
        <div
          key={actor.id}
          className="nf-stage-actor"
          data-testid={`naifamily-stage-actor-${actor.id}`}
          data-buddy-anchor={actor.targetNodeId || actor.id}
          data-character={actor.character}
          data-state={actor.state}
          style={{ left: actor.x, top: actor.y }}
        >
          {actor.thought && (actor.state === 'gen' || actor.state === 'write' || actor.state === 'received') && (
            <div className="nf-stage-actor__thought">{actor.thought}</div>
          )}
          <NaiwaSprite
            character={actor.character}
            state={actor.state}
            tone={actor.tone}
            size={30}
          />
        </div>
      ))}

      {/* Layer 3: TapNow 同款极简哑光「好了 N 件」 */}
      {convergence?.visible && (
        <button
          type="button"
          className="nf-convergence-chip"
          data-testid="naifamily-convergence-chip"
          data-workflow-overlay
          style={{ left: convergence.x, top: convergence.y }}
          onPointerDown={event => event.stopPropagation()}
          onClick={() => onFocusNodes?.(convergence.focusNodeIds)}
          title={language === 'en' ? 'Focus completed outputs' : '点击聚焦刚完成的产物'}
        >
          <span className="nf-convergence-chip__buddies" aria-hidden="true">
            {convergence.actors.map((char, index) => (
              <NaiwaSprite
                key={`${char}-${index}`}
                character={char}
                state={char === 'naiwa' ? 'done' : 'idle'}
                tone={char === 'naiwa' ? 'amber' : 'mint'}
                size={18}
              />
            ))}
          </span>
          <span className="nf-convergence-chip__text">{convergence.label}</span>
        </button>
      )}
    </div>
  );
}
