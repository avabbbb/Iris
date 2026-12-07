// Iris 正统「奶家人（奶蛙 × 奶蛋）」10 态双皮肤克制精灵组件
// - 2026-12-08 起只有一种形象：用户原画奶蛙（public/favicon.png 拆层的 NaiwaFace），没有像素 / 3D 黏土皮肤可选。
// - resolveClayPose / clayAssetUrl 只为旧测试与存档兼容保留，产品渲染不再走黏土图。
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
import { NaiwaFace } from './NaiwaFace';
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

/** 唯一形象：用户原画奶蛙（NaiwaFace，public/favicon.png 拆层）；状态 = 原画几层的位移 / 缩放 / 旋转。 */
function OriginalNaiwaFace({
  character,
  state,
  size,
}: {
  character: NaiFamilyCharacter;
  state: NaiFamilyState;
  size: number;
}) {
  return (
    <span className="naiwa-sprite__face" style={{ width: size, height: size }}>
      <NaiwaFace state={NAI_FAMILY_TO_NAIWA_STATE[state]} box={size} />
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
      <OriginalNaiwaFace character={character} state={resolvedState} size={size} />
    </span>
  );
}
