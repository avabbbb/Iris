import { create } from 'zustand';

/**
 * 画布视图不再常驻项目侧栏（原 48px 图标栏，2026-12-01 用户决定移除）。侧栏的全部功能从左上角 logo 菜单渐进展开；
 * 需要完整树（会话、重命名 / 删除画布、搜索）时，logo 菜单把同一个 ProjectSidebar 以浮层打开，这里存它的开合。
 * 聊天视图仍常驻侧栏，不读这个状态。
 */
interface ProjectSidebarOverlayState {
  open: boolean;
  /** 打开时直接展开搜索框（logo 菜单的「搜索」）。 */
  search: boolean;
  show: (options?: { search?: boolean }) => void;
  hide: () => void;
}

export const useProjectSidebarOverlay = create<ProjectSidebarOverlayState>(set => ({
  open: false,
  search: false,
  show: options => set({ open: true, search: Boolean(options?.search) }),
  hide: () => set({ open: false, search: false }),
}));

/**
 * 聊天视图常驻侧栏的开合（2026-12-05 用户：收起就整个不见，不留 48px 图标栏；开关在顶栏 Home 旁边，像 Hark）。
 * 宽屏：wideCollapsed，记在 localStorage；窄屏：narrowOpen，抽屉形态，不记。
 */
export const PROJECT_SIDEBAR_STORAGE_KEY = 'iris.projectSidebar.collapsed.v1';
function readCollapsed(): boolean {
  try { return localStorage.getItem(PROJECT_SIDEBAR_STORAGE_KEY) === 'true'; } catch { return false; }
}
interface ProjectSidebarDockState {
  wideCollapsed: boolean;
  narrowOpen: boolean;
  setWideCollapsed: (next: boolean) => void;
  setNarrowOpen: (next: boolean) => void;
}
export const useProjectSidebarDock = create<ProjectSidebarDockState>(set => ({
  wideCollapsed: readCollapsed(),
  narrowOpen: false,
  setWideCollapsed: next => {
    set({ wideCollapsed: next });
    try { localStorage.setItem(PROJECT_SIDEBAR_STORAGE_KEY, String(next)); } catch { /* storage may be unavailable */ }
  },
  setNarrowOpen: next => set({ narrowOpen: next }),
}));
