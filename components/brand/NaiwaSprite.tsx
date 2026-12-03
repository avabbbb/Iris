// Iris 正统「奶家人（奶蛙 × 奶蛋）」10 态双皮肤克制精灵组件
// - 默认皮肤 'pixel'（2026-12-03 起）：大头 Q 版像素奶家人，与 NaiwaAgent 共用 NaiwaPixel 的逐帧精灵条（naiwaPixelArt.ts）。
// - 可切皮肤 'clay'：10 张 3-Backdrop QA 零白边 3D 黏土透明 WebP（总重 ~67KB）。
// - 克制美学：去掉一切多余装饰火花/云朵/霓虹光晕，只保留角色本体与极轻微状态微动。
// - 严守契约：绝不修改或替换既有 NaiwaThinking.tsx。
import {
  useNaiwaSpriteStore,
  type NaiFamilyCharacter,
  type NaiFamilyState,
  type NaiwaSpriteAction,
  type NaiwaSpriteSkin,
  type NaiwaSpriteTone,
} from '../../stores/useNaiwaSpriteStore';
import type { NaiwaCharacter, NaiwaState } from '../../types/naiwa';
import { NaiwaPixel, naiwaPixelFit } from './NaiwaPixel';
import '../../styles/naiwaSprite.css';

export type { NaiFamilyCharacter, NaiFamilyState, NaiwaSpriteAction, NaiwaSpriteTone };

export type NaiFamilyClayPose =
  | 'naiwa_standby'
  | 'naiwa_think'
  | 'naiwa_gen'
  | 'naiwa_kick'
  | 'naiwa_present'
  | 'naiwa_tidy'
  | 'naiwa_done'
  | 'naiwa_wait'
  | 'egg_idle'
  | 'egg_walk';

const ACTION_TO_STATE: Record<NaiwaSpriteAction, NaiFamilyState> = {
  perch: 'idle',
  peek: 'think',
  work: 'gen',
  carry: 'present',
};

const STATE_TO_ACTION: Record<NaiFamilyState, NaiwaSpriteAction> = {
  idle: 'perch',
  look: 'peek',
  think: 'peek',
  write: 'work',
  gen: 'work',
  present: 'carry',
  tidy: 'work',
  done: 'carry',
  received: 'perch',
  wait: 'peek',
};

export function resolveClayPose(character: NaiFamilyCharacter, state: NaiFamilyState): NaiFamilyClayPose {
  if (character === 'egg') {
    if (state === 'write' || state === 'gen' || state === 'tidy' || state === 'wait' || state === 'look') {
      return 'egg_walk';
    }
    return 'egg_idle';
  }
  switch (state) {
    case 'think':
    case 'look':
      return 'naiwa_think';
    case 'gen':
      return 'naiwa_gen';
    case 'write':
      return 'naiwa_kick';
    case 'present':
      return 'naiwa_present';
    case 'tidy':
      return 'naiwa_tidy';
    case 'done':
    case 'received':
      return 'naiwa_done';
    case 'wait':
      return 'naiwa_wait';
    case 'idle':
    default:
      return 'naiwa_standby';
  }
}

export function clayAssetUrl(pose: NaiFamilyClayPose): string {
  const base = (import.meta.env?.BASE_URL || '/').replace(/\/+$/, '/');
  return `${base}assets/naifamily/${pose}.webp`;
}

export interface NaiwaSpriteProps {
  character?: NaiFamilyCharacter;
  state?: NaiFamilyState;
  action?: NaiwaSpriteAction;
  tone?: NaiwaSpriteTone;
  size?: number;
  skinOverride?: NaiwaSpriteSkin;
  forceVisible?: boolean;
  className?: string;
}

/** 奶家人精灵的 10 态 → 奶蛙动画系统的 12 态（同一套像素精灵条，不另画一份）。 */
export const NAI_FAMILY_TO_NAIWA_STATE: Record<NaiFamilyState, NaiwaState> = {
  idle: 'idle',
  look: 'listening',
  think: 'thinking',
  write: 'working',
  gen: 'working',
  present: 'placing',
  tidy: 'working',
  done: 'done',
  received: 'idle',
  wait: 'asking',
};

/** 精灵的两个角色 → 奶家人：奶蛙 / 奶蛋。 */
export const NAI_FAMILY_TO_CHARACTER: Record<NaiFamilyCharacter, NaiwaCharacter> = { naiwa: 'naiwa', egg: 'dan' };

/**
 * pixel 皮肤（默认）：大头 Q 版像素奶家人（2026-12-03 重画，components/brand/naiwaPixelArt.ts；Iris 原创，不描摹任何既有形象）。
 * 与 NaiwaAgent 共用 NaiwaPixel：16 格完整档 / 10 格头像档，按 size 取最大整数倍缩放，表情与动作是 steps() 逐帧精灵条。
 */
function PixelNaiFamilySvg({
  character,
  state,
  size,
}: {
  character: NaiFamilyCharacter;
  state: NaiFamilyState;
  size: number;
}) {
  const fit = naiwaPixelFit(size);
  return (
    <span className="naiwa-sprite__pixel" style={{ width: size, height: size }}>
      <NaiwaPixel character={NAI_FAMILY_TO_CHARACTER[character]} state={NAI_FAMILY_TO_NAIWA_STATE[state]} lod={fit.lod} scale={fit.scale} box={size} bubble={false} />
    </span>
  );
}

export function NaiwaSprite({
  character = 'naiwa',
  state,
  action,
  tone = 'mint',
  size = 26,
  skinOverride,
  forceVisible = false,
  className = '',
}: NaiwaSpriteProps) {
  const enabled = useNaiwaSpriteStore(s => s.enabled);
  const storeSkin = useNaiwaSpriteStore(s => s.skin);

  if (!enabled && !forceVisible) return null;

  const skin = skinOverride ?? storeSkin;
  const resolvedState: NaiFamilyState = state ?? (action ? ACTION_TO_STATE[action] : 'idle');
  const resolvedAction: NaiwaSpriteAction = action ?? STATE_TO_ACTION[resolvedState];
  const pose = resolveClayPose(character, resolvedState);

  return (
    <span
      className={`naiwa-sprite naiwa-sprite--${resolvedAction} naiwa-sprite--state-${resolvedState} naiwa-sprite--skin-${skin} ${className}`.trim()}
      data-testid="naiwa-sprite"
      data-character={character}
      data-skin={skin}
      data-state={resolvedState}
      data-action={resolvedAction}
      data-tone={tone}
      aria-hidden="true"
    >
      {resolvedState === 'wait' && <span className="naiwa-sprite__wait-q">?</span>}
      {skin === 'clay' ? (
        <img
          className="naiwa-sprite__clay"
          src={clayAssetUrl(pose)}
          width={size}
          height={size}
          alt=""
          draggable={false}
          decoding="async"
        />
      ) : (
        <PixelNaiFamilySvg character={character} state={resolvedState} size={size} />
      )}
    </span>
  );
}
