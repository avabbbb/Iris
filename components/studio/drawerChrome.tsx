import { GripHorizontal, PanelRight, PanelRightClose, PictureInPicture2 } from "lucide-react";
import { createContext, useContext, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

export interface StudioDrawerTab {
  id: string;
  label: string;
  icon: ReactNode;
}

// 右侧抽屉的标签与收起按钮。抽屉把它们交给子级顶栏渲染，整个头部只占一行；未提供时为 null，两个组件都不渲染。
export interface DrawerChrome {
  tabs: StudioDrawerTab[];
  activeTab: string;
  onTabChange: (id: string) => void;
  onCollapse: () => void;
  /** 面板摆法（照 Notion AI 的 Switch chat mode）：有 onModeChange 才画切换钮；窄屏 / 整页聊天不给。 */
  mode?: "docked" | "floating";
  onModeChange?: (mode: "docked" | "floating") => void;
  /** 悬浮时的移动把手：拖动或方向键（Shift 加速）。 */
  onGripPointerDown?: (event: PointerEvent<HTMLElement>) => void;
  onGripKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  zh?: boolean;
}

export const DrawerChromeContext = createContext<DrawerChrome | null>(null);

export function DrawerChromeTabs() {
  const chrome = useContext(DrawerChromeContext);
  if (!chrome || chrome.tabs.length < 2) return null;
  return (
    <span className="isl-tabbar isl-tabbar--ac drawer-chrome-tabs" role="tablist">
      {chrome.tabs.map(tab => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={chrome.activeTab === tab.id}
          className={"isl-tab" + (chrome.activeTab === tab.id ? " isl-tab--active" : "")}
          onClick={() => chrome.onTabChange(tab.id)}
          title={tab.label}
        >
          {tab.label}
        </button>
      ))}
    </span>
  );
}

export function DrawerChromeCollapse() {
  const chrome = useContext(DrawerChromeContext);
  if (!chrome) return null;
  return (
    <button type="button" className="isl-icon-btn drawer-chrome-collapse" onClick={chrome.onCollapse} title="收起右侧面板" aria-label="收起右侧面板">
      <PanelRightClose size={15} />
    </button>
  );
}

/** 停靠 ↔ 悬浮切换钮（Notion AI 头部那颗「画中画」图标）：图标画的是点下去会变成的样子。 */
export function DrawerChromeMode() {
  const chrome = useContext(DrawerChromeContext);
  if (!chrome?.onModeChange) return null;
  const floating = chrome.mode === "floating";
  const zh = chrome.zh !== false;
  const label = floating ? (zh ? "停靠到右侧" : "Dock to the side") : (zh ? "切换为悬浮窗口" : "Pop out as a floating window");
  return (
    <button
      type="button"
      className="isl-icon-btn drawer-chrome-mode"
      data-testid="agent-panel-mode-toggle"
      aria-label={label}
      title={label}
      aria-pressed={floating}
      onClick={() => chrome.onModeChange?.(floating ? "docked" : "floating")}
    >
      {floating ? <PanelRight size={15} /> : <PictureInPicture2 size={15} />}
    </button>
  );
}

/** 悬浮窗口的移动把手：只在悬浮时出现；拖它，或聚焦后按方向键（Shift = 大步）。 */
export function DrawerChromeGrip() {
  const chrome = useContext(DrawerChromeContext);
  if (chrome?.mode !== "floating" || !chrome.onGripPointerDown) return null;
  const zh = chrome.zh !== false;
  const label = zh ? "移动窗口（拖动，或用方向键）" : "Move window (drag, or use arrow keys)";
  return (
    <button
      type="button"
      className="isl-icon-btn drawer-chrome-grip"
      data-testid="agent-panel-grip"
      aria-label={label}
      title={label}
      onPointerDown={chrome.onGripPointerDown}
      onKeyDown={chrome.onGripKeyDown}
    >
      <GripHorizontal size={15} />
    </button>
  );
}
