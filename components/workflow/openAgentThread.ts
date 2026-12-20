import { useAgentSessionDirectoryStore } from '../../stores/useAgentSessionDirectoryStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { requestWorkflowAgentDrawer } from './agentDrawerRequest';
import { useWorkflowStore } from './store';

/**
 * 「打开线程 ›」（Timeline rev 署名，2026-12-19）：在 Drawer 里打开 / 聚焦某张画布上的某个 Agent 会话。
 * 只打开、不切换（requestWorkflowAgentDrawer 是 open-only 的那条路径）。会话在别的画布上时先切画布，
 * 等面板为那张画布投影出会话目录（且目录里有这个会话）后再打开；与项目侧栏 openSession 同一套动作。
 * 返回 false = 当前没有能打开会话的面板（目录没有注册处理函数）且不需要切画布。
 */
const WAIT_MS = 6000;
let cancelPending: (() => void) | null = null;

export function openAgentSessionThread(projectId: string, sessionId: string): boolean {
  cancelPending?.();
  cancelPending = null;
  const directory = useAgentSessionDirectoryStore.getState();
  const workflow = useWorkflowStore.getState();
  useWorkspaceStore.getState().setCanvasView('spatial');
  const ready = (state = useAgentSessionDirectoryStore.getState()) => state.projectId === projectId && Boolean(state.handlers) && state.sessions.some(session => session.id === sessionId);
  const open = () => {
    const state = useAgentSessionDirectoryStore.getState();
    if (state.activeId !== sessionId) void state.handlers?.open(sessionId);
    requestWorkflowAgentDrawer();
  };
  if (ready(directory)) { open(); return true; }
  if (workflow.activeProjectId !== projectId) workflow.setActiveProject(projectId);
  else if (!directory.handlers) { requestWorkflowAgentDrawer(); }
  // 面板还没投影出这张画布的目录：等它到了再开；超时就只把 Drawer 打开。
  const timer = window.setTimeout(() => { unsubscribe(); cancelPending = null; requestWorkflowAgentDrawer(); }, WAIT_MS);
  const unsubscribe = useAgentSessionDirectoryStore.subscribe(state => {
    if (!ready(state)) return;
    window.clearTimeout(timer);
    unsubscribe();
    cancelPending = null;
    open();
  });
  cancelPending = () => { window.clearTimeout(timer); unsubscribe(); };
  return true;
}
