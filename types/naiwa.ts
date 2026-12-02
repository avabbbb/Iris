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
