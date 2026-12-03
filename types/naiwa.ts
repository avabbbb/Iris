// Shared leaf types for the Naiwa animation & canvas presence system (zero upper-layer dependencies).
export const NAIWA_STATES = [
  'idle',
  'queued',
  'listening',
  'thinking',
  'working',
  'moving',
  'placing',
  'asking',
  'approval',
  'done',
  'error',
  'stopped',
] as const;
export type NaiwaState = (typeof NAIWA_STATES)[number];

export const NAIWA_TINTS = ['mint', 'sky', 'violet', 'peach', 'leaf', 'rose'] as const;
export type NaiwaTint = (typeof NAIWA_TINTS)[number];

/** 奶家人：奶蛙（主 Agent）+ 五个家人（像素大头 Q 版，components/brand/naiwaPixelArt.ts）。身份 = 哪个家人 + 身上一小块身份色（没有外环）。 */
export const NAIWA_CHARACTERS = ['naiwa', 'dan', 'tu', 'mao', 'shu', 'dou'] as const;
export type NaiwaCharacter = (typeof NAIWA_CHARACTERS)[number];
