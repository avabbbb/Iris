// Iris 奶家人（奶蛙 × 奶蛋）双皮肤与提示音偏好存储（单一轻量本地持久化）
// 用户拍板 A1 方案 A：出厂默认开启形象、提示音默认静音（3 档待选）。
// 2026-12-03 用户改定：奶家人默认是大头 Q 版像素（pixel，components/brand/naiwaPixelArt.ts）；3D 黏土 (clay) 仍可在偏好里切换，已存的选择不变。
import { create } from 'zustand';

export type NaiwaSpriteSkin = 'clay' | 'pixel';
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
  skin: 'pixel',
  soundEnabled: false,
  soundPreset: 1,
};

function normalizeSkin(raw: unknown): NaiwaSpriteSkin {
  if (raw === 'pixel') return 'pixel';
  // 兼容旧版 'hand' 存值：沿用当时的 3D 黏土皮肤 'clay'
  if (raw === 'clay' || raw === 'hand') return 'clay';
  return DEFAULT_PREFS.skin;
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
