export type ResolvedTheme = 'dark';

/** Iris is dark only (2026-12-01): no light theme, no system following — this always returns 'dark'. */
export function useResolvedTheme(): ResolvedTheme {
  return 'dark';
}
