// 0KB 零音频文件 Web Audio API 谐波柔音引擎（对标 tapnow-33 的 3 档提示音：收到你的话 / 做好了 / 需要你时出声）
import { useNaiwaSpriteStore, type NaiwaSpriteSoundPreset } from '../stores/useNaiwaSpriteStore';

export type NaiwaChimeEvent = 'ack' | 'done' | 'waiting';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => undefined);
  }
  return sharedAudioCtx;
}

const PRESET_PATTERNS: Record<NaiwaSpriteSoundPreset, Record<NaiwaChimeEvent, readonly number[]>> = {
  1: {
    ack: [523.25, 659.25],
    done: [523.25, 659.25, 783.99],
    waiting: [659.25, 587.33, 783.99],
  },
  2: {
    ack: [440, 587.33],
    done: [440, 554.37, 659.25],
    waiting: [587.33, 739.99],
  },
  3: {
    ack: [659.25, 880],
    done: [659.25, 783.99, 1046.5],
    waiting: [783.99, 659.25, 987.77],
  },
};

/**
 * 播放轻柔的奶蛙提示音。
 * - 默认受 store.soundEnabled 控制；预览试听传 forcePreview: true。
 * - 任何浏览器自动播放限制或无 AudioContext 环境均静默降级，不抛异常。
 */
export function playNaiwaChime(
  event: NaiwaChimeEvent = 'ack',
  options?: { preset?: NaiwaSpriteSoundPreset; forcePreview?: boolean },
): boolean {
  const state = useNaiwaSpriteStore.getState();
  if (!options?.forcePreview && !state.soundEnabled) return false;
  if (!options?.forcePreview && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  }
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    const preset = options?.preset ?? state.soundPreset;
    const notes = PRESET_PATTERNS[preset][event];
    const now = ctx.currentTime;
    notes.forEach((freq, index) => {
      const start = now + index * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = preset === 2 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.055, start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.24);
    });
    return true;
  } catch {
    return false;
  }
}
