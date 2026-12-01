import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CanvasView, ThemeMode, WorkspaceView } from '../types';

// ── UI Shell Slice ──────────────────────────────────────────────
interface UISlice {
  activeView: WorkspaceView;
  setActiveView: (view: WorkspaceView) => void;
  canvasView: CanvasView;
  setCanvasView: (view: CanvasView) => void;
  /** Always 'dark' — Iris has no light / system theme (2026-12-01). Kept so old saves migrate to a known value. */
  themeMode: ThemeMode;
  language: 'en' | 'zho';
  setLanguage: (lang: 'en' | 'zho') => void;
}

export const DEFAULT_WORKSPACE_LANGUAGE = 'zho' as const;

/** Iris 只有暗色（2026-12-01 用户决定：像 TapNow 一样纯黑 / 暗色，没有浅色主题，也不跟随系统）。 */
export const DEFAULT_THEME_MODE: ThemeMode = 'dark';

/** 任何存过的主题值（旧的 'light' / 'system' / 垃圾值）都收成 'dark'。幂等：再跑一次结果不变。 */
export const normalizeThemeMode = (_value?: unknown): ThemeMode => DEFAULT_THEME_MODE;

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
  themeMode: DEFAULT_THEME_MODE,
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
      version: 6,
      migrate: (persisted, version) => {
        // v1 把 'table' 存为顶层视图；v3 删除 Table surface；v4（2026-12-01）顶栏改为 聊天 · 画布 · 连接：
        // 旧 'agent' → 'connections'，旧 'reverse' / 'cut' / 'table' → 'spatial'（Cut 与故事版已无入口）。
        const raw: Record<string, unknown> = persisted && typeof persisted === 'object' ? persisted as Record<string, unknown> : {};
        const activeView: WorkspaceView = raw.activeView === 'agent' ? 'agent' : 'workflow';
        const canvasView: CanvasView = raw.activeView === 'table' ? 'spatial' : normalizeCanvasView(raw.canvasView);
        // v6（2026-12-01）只有暗色：任何版本存过的 'light' / 'system' 都收成 'dark'（v5 曾保留用户选的浅色）。
        void version;
        const themeMode: ThemeMode = normalizeThemeMode(raw.themeMode);
        const language: 'en' | 'zho' = raw.language === 'en' ? 'en' : 'zho';
        return { activeView, canvasView, themeMode, language };
      },
      // 同版本的存档也再收一次（手改 / 并发写入的旧值不落到空白页）。
      merge: (persisted, current) => {
        const saved = (persisted && typeof persisted === 'object' ? persisted : {}) as Partial<WorkspaceStore>;
        return { ...current, ...saved, canvasView: normalizeCanvasView(saved.canvasView ?? current.canvasView), themeMode: normalizeThemeMode(saved.themeMode) };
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
