// Iris 正统「奶家人（奶蛙 × 奶蛋）」10 态双皮肤克制精灵组件
// - 默认皮肤 'clay'：10 张 3-Backdrop QA 零白边 3D 黏土透明 WebP（总重 ~67KB）。
// - 可切皮肤 'pixel'：Q 版大头像素奶蛙（忠实还原 favicon.png 标志性大圆黄头+突绿眼眶+小黄托腮手）与 Q 版大头像素奶蛋。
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

/**
 * Q 版大头像素奶家人（16×16 crispEdges，1:1 对齐 favicon.png Q 版大头比例，绝不画瘦长全身火柴人）
 * - 奶蛙：超大圆润亮黄大头 + 标志突出灰绿眼眶 + 纯黑瞳孔 + 经典直嘴/笑嘴 + 托腮小黄手
 * - 奶蛋：圆滚滚亮黄萌蛋头 + 突出灰绿小眼眶 + 纯黑瞳孔 + 干活时露出两只萌短脚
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
  const laughing = state === 'done' || state === 'received';
  const working = state === 'gen' || state === 'write' || state === 'tidy';
  const thinking = state === 'think' || state === 'look' || state === 'idle';

  if (character === 'egg') {
    return (
      <svg className="naiwa-sprite__svg" width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges">
        {/* Q版大头纯圆蛋轮廓 */}
        <rect x="5" y="1" width="6" height="1" fill="#17181c" />
        <rect x="3" y="2" width="2" height="1" fill="#17181c" />
        <rect x="11" y="2" width="2" height="1" fill="#17181c" />
        <rect x="2" y="3" width="1" height="9" fill="#17181c" />
        <rect x="13" y="3" width="1" height="9" fill="#17181c" />
        <rect x="3" y="12" width="2" height="1" fill="#17181c" />
        <rect x="11" y="12" width="2" height="1" fill="#17181c" />
        <rect x="5" y="13" width="6" height="1" fill="#17181c" />
        {/* 亮黄大头蛋身 */}
        <rect x="5" y="2" width="6" height="11" fill="#fbd97b" />
        <rect x="3" y="3" width="10" height="9" fill="#fbd97b" />
        {/* 顶部光泽点 */}
        <rect x="6" y="3" width="2" height="1" fill="#fff4c4" />
        {/* 标志性灰绿眼眶 + 纯黑大眼 */}
        <rect x="3" y="5" width="4" height="4" fill="#9dc070" />
        <rect x="9" y="5" width="4" height="4" fill="#9dc070" />
        <rect x="4" y="6" width="2" height="2" fill="#141518" />
        <rect x="10" y="6" width="2" height="2" fill="#141518" />
        {/* 表情嘴 */}
        {laughing ? (
          <>
            <rect x="6" y="10" width="4" height="2" fill="#141518" />
            <rect x="7" y="10" width="2" height="1" fill="#ffffff" />
          </>
        ) : state === 'wait' ? (
          <rect x="7" y="10" width="2" height="2" fill="#141518" />
        ) : (
          <rect x="6" y="10" width="4" height="1" fill="#141518" />
        )}
        {/* 干活时露出两只短萌小脚 */}
        {working && (
          <>
            <rect x="4" y="14" width="2" height="2" fill="#e5b443" />
            <rect x="10" y="14" width="2" height="2" fill="#e5b443" />
          </>
        )}
      </svg>
    );
  }

  // Q版大头像素奶蛙（忠实还原 favicon.png：大圆脸 + 两侧外凸灰绿圆眼眶 + 托腮小黄手）
  return (
    <svg className="naiwa-sprite__svg" width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges">
      {/* 头部深色外描边 */}
      <rect x="5" y="1" width="6" height="1" fill="#17181c" />
      <rect x="3" y="2" width="2" height="1" fill="#17181c" />
      <rect x="11" y="2" width="2" height="1" fill="#17181c" />
      {/* 两侧外凸圆眼外框 */}
      <rect x="1" y="3" width="3" height="1" fill="#17181c" />
      <rect x="12" y="3" width="3" height="1" fill="#17181c" />
      <rect x="0" y="4" width="1" height="4" fill="#17181c" />
      <rect x="15" y="4" width="1" height="4" fill="#17181c" />
      <rect x="1" y="8" width="1" height="4" fill="#17181c" />
      <rect x="14" y="8" width="1" height="4" fill="#17181c" />
      <rect x="2" y="12" width="2" height="1" fill="#17181c" />
      <rect x="12" y="12" width="2" height="1" fill="#17181c" />
      <rect x="4" y="13" width="8" height="1" fill="#17181c" />

      {/* 超大亮黄 Q 版圆脸 */}
      <rect x="5" y="2" width="6" height="11" fill="#fbd97b" />
      <rect x="3" y="3" width="10" height="9" fill="#fbd97b" />
      <rect x="2" y="8" width="12" height="4" fill="#fbd97b" />
      {/* 额头高光 */}
      <rect x="6" y="3" width="2" height="1" fill="#fff4c4" />

      {/* 标志性左右外凸大绿眼眶 + 纯黑大圆瞳 */}
      <rect x="1" y="4" width="4" height="4" fill="#9dc070" />
      <rect x="11" y="4" width="4" height="4" fill="#9dc070" />
      <rect x="2" y="5" width="2" height="2" fill="#141518" />
      <rect x="12" y="5" width="2" height="2" fill="#141518" />

      {/* 嘴型 */}
      {laughing ? (
        <>
          <rect x="6" y="9" width="4" height="2" fill="#141518" />
          <rect x="7" y="9" width="2" height="1" fill="#ffffff" />
        </>
      ) : state === 'wait' ? (
        <rect x="7" y="9" width="2" height="2" fill="#141518" />
      ) : (
        <rect x="6" y="9" width="4" height="1" fill="#141518" />
      )}

      {/* 经典托腮小黄手（favicon.png 灵魂！） */}
      {thinking && (
        <>
          <rect x="3" y="11" width="5" height="4" fill="#17181c" />
          <rect x="4" y="11" width="3" height="3" fill="#fbd97b" />
          <rect x="7" y="11" width="2" height="1" fill="#fbd97b" />
        </>
      )}
      {/* 干活举爪态 */}
      {working && (
        <>
          <rect x="1" y="10" width="2" height="2" fill="#17181c" />
          <rect x="2" y="10" width="1" height="2" fill="#fbd97b" />
          <rect x="13" y="10" width="2" height="2" fill="#17181c" />
          <rect x="13" y="10" width="1" height="2" fill="#fbd97b" />
        </>
      )}
    </svg>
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
