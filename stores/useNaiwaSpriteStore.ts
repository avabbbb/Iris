// Iris 奶家人（奶蛙 × 奶蛋）双皮肤与提示音偏好存储（单一轻量本地持久化）
// 用户拍板 A1 方案 A：出厂默认开启形象、提示音默认静音（3 档待选）。
// 2026-12-08 用户定：Agent 形象只用自己的奶蛙原画（public/favicon.png → NaiwaFace），不再有像素 / 3D 黏土皮肤；
// 旧存值（pixel / clay / hand）读出来一律是 'face'。多个 Agent 用身份色细环 + 名字标签区分，不换角色。
import { create } from 'zustand';

/** 只剩一种：用户原画奶蛙（NaiwaFace）。保留类型名只为兼容旧调用与存档。 */
export type NaiwaSpriteSkin = 'face';
export type NaiwaSpriteSoundPreset = 1 | 2 | 3;
export type NaiwaSpriteAction = 'carry' | 'work' | 'peek' | 'perch';
export type NaiwaSpriteTone = 'mint' | 'sky' | 'amber';
export type NaiFamilyCharacter = 'naiwa' | 'egg';
/** 对标 TapNow 10 态状态机 */
export type NaiFamilyState =
  | 'idle'
  | 'look'
  | 'think'
  | 'write'
  | 'gen'
  | 'present'
  | 'tidy'
  | 'done'
  | 'received'
  | 'wait';

export const NAIWA_SPRITE_STORAGE_KEY = 'iris.naiwa.sprite.v1';

interface PersistedSpritePrefs {
  enabled: boolean;
  skin: NaiwaSpriteSkin;
  soundEnabled: boolean;
  soundPreset: NaiwaSpriteSoundPreset;
}

const DEFAULT_PREFS: PersistedSpritePrefs = {
  enabled: true,
  skin: 'face',
  soundEnabled: false,
  soundPreset: 1,
};

function normalizeSkin(_raw: unknown): NaiwaSpriteSkin {
  // 旧版 pixel / clay / hand 存值都迁到原画奶蛙。
  return 'face';
}

function readPrefs(): PersistedSpritePrefs {
  try {
    const raw = localStorage.getItem(NAIWA_SPRITE_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<PersistedSpritePrefs>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_PREFS.enabled,
      skin: normalizeSkin(parsed.skin),
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : DEFAULT_PREFS.soundEnabled,
      soundPreset: parsed.soundPreset === 2 || parsed.soundPreset === 3 ? parsed.soundPreset : 1,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function writePrefs(prefs: PersistedSpritePrefs) {
  try {
    localStorage.setItem(NAIWA_SPRITE_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Storage may be unavailable in private browsing or test sandboxes.
  }
}

interface NaiwaSpriteState extends PersistedSpritePrefs {
  setEnabled: (enabled: boolean) => void;
  setSkin: (skin: NaiwaSpriteSkin) => void;
  setSoundEnabled: (soundEnabled: boolean) => void;
  setSoundPreset: (soundPreset: NaiwaSpriteSoundPreset) => void;
}

export const useNaiwaSpriteStore = create<NaiwaSpriteState>((set, get) => {
  const initial = readPrefs();
  const commit = (patch: Partial<PersistedSpritePrefs>) => {
    const cur = get();
    const next: PersistedSpritePrefs = {
      enabled: patch.enabled ?? cur.enabled,
      skin: patch.skin ? normalizeSkin(patch.skin) : cur.skin,
      soundEnabled: patch.soundEnabled ?? cur.soundEnabled,
      soundPreset: patch.soundPreset ?? cur.soundPreset,
    };
    set(next);
    writePrefs(next);
  };
  return {
    ...initial,
    setEnabled: enabled => commit({ enabled }),
    setSkin: skin => commit({ skin }),
    setSoundEnabled: soundEnabled => commit({ soundEnabled }),
    setSoundPreset: soundPreset => commit({ soundPreset }),
  };
});
