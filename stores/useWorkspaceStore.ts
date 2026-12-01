import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CanvasView, ThemeMode, WorkspaceView } from '../types';

// ── UI Shell Slice ──────────────────────────────────────────────
interface UISlice {
  activeView: WorkspaceView;
  setActiveView: (view: WorkspaceView) => void;
  canvasView: CanvasView;
  setCanvasView: (view: CanvasView) => void;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  language: 'en' | 'zho';
  setLanguage: (lang: 'en' | 'zho') => void;
}

export const DEFAULT_WORKSPACE_LANGUAGE = 'zho' as const;

/** 首次打开（没有存过主题）默认暗色（2026-12-01 用户决定：暗色 ZZZ 风为主，浅色 Apple glass 为备选）。 */
export const DEFAULT_THEME_MODE: ThemeMode = 'dark';

const isThemeMode = (value: unknown): value is ThemeMode => value === 'light' || value === 'dark' || value === 'system';

export function detectWorkspaceLanguage(locale?: string): 'en' | 'zho' {
  const value = locale ?? (typeof navigator !== 'undefined' ? navigator.language : '');
  if (!value) return DEFAULT_WORKSPACE_LANGUAGE;
  return value.toLowerCase().startsWith('zh') ? 'zho' : 'en';
}

/**
 * 把任何存过 / 旧代码传来的视图值收成当前三个顶栏视图之一，避免落到空白页：
 * 'agent'（旧 Agent 连接页）→ 'connections'；'reverse' / 'cut' / 'table'（旧 Cut / 故事版 / 表格，已无入口）→ 'spatial'。
 */
export function normalizeCanvasView(raw: unknown): CanvasView {
  if (raw === 'chat' || raw === 'spatial' || raw === 'connections') return raw;
  if (raw === 'agent') return 'connections';
  return 'spatial';
}

const createUISlice = (set: any): UISlice => ({
  activeView: 'workflow',
  setActiveView: (activeView) => set({ activeView }),
  canvasView: 'spatial',
  setCanvasView: (canvasView) => set({ canvasView: normalizeCanvasView(canvasView) }),
  themeMode: (() => {
    try {
      const saved = localStorage.getItem('themeMode.v1');
      return isThemeMode(saved) ? saved : DEFAULT_THEME_MODE;
    } catch {
      return DEFAULT_THEME_MODE;
    }
  })(),
  setThemeMode: (mode) => set({ themeMode: mode }),
  language: detectWorkspaceLanguage(),
  setLanguage: (lang) => set({ language: lang }),
});

// ── Combined Store ──────────────────────────────────────────────
type WorkspaceStore = UISlice;

export const useWorkspaceStore = create<WorkspaceStore>()(
  persist(
    (...a) => ({
      ...createUISlice(a[0]),
    }),
    {
      name: 'iris-workspace',
      version: 5,
      migrate: (persisted, version) => {
        // v1 把 'table' 存为顶层视图；v3 删除 Table surface；v4（2026-12-01）顶栏改为 聊天 · 画布 · 连接：
        // 旧 'agent' → 'connections'，旧 'reverse' / 'cut' / 'table' → 'spatial'（Cut 与故事版已无入口）。
        const raw: Record<string, unknown> = persisted && typeof persisted === 'object' ? persisted as Record<string, unknown> : {};
        const activeView: WorkspaceView = raw.activeView === 'agent' ? 'agent' : 'workflow';
        const canvasView: CanvasView = raw.activeView === 'table' ? 'spatial' : normalizeCanvasView(raw.canvasView);
        // v5（2026-12-01）暗色成为默认：v4 及以前每份存档都带着当时的默认值 'system'，分不清是不是用户选的，
        // 所以旧存档的 'system' 收成新默认 'dark'；用户明确选过的 'light' / 'dark' 原样保留。
        const savedTheme = isThemeMode(raw.themeMode) ? raw.themeMode : undefined;
        const themeMode: ThemeMode = savedTheme === undefined || (savedTheme === 'system' && version < 5) ? DEFAULT_THEME_MODE : savedTheme;
        const language: 'en' | 'zho' = raw.language === 'en' ? 'en' : 'zho';
        return { activeView, canvasView, themeMode, language };
      },
      // 同版本的存档也再收一次（手改 / 并发写入的旧值不落到空白页）。
      merge: (persisted, current) => {
        const saved = (persisted && typeof persisted === 'object' ? persisted : {}) as Partial<WorkspaceStore>;
        return { ...current, ...saved, canvasView: normalizeCanvasView(saved.canvasView ?? current.canvasView) };
      },
      partialize: (state) => ({
        activeView: state.activeView,
        canvasView: state.canvasView,
        themeMode: state.themeMode,
        language: state.language,
      }),
    },
  ),
);
