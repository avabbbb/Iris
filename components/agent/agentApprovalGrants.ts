// 「始终允许」记在哪、管多大范围（2026-12-20，Raycast taste 余项）。
// 现在 Iris 有这几种「不用再问」：
// - 会话授权：确认卡上选「本会话不再询问」→ 只在内存里，管这一段对话；换对话 / 刷新就没了（IrisAgentPanel.sessionGrantsRef）。
// - 付费授权（Spend Mandate）：确认卡上开的「本次对话最多 N 个付费任务」→ 同样只管这一段对话。
// - 项目授权（2026-12-20）：确认卡上选「这个项目里不再询问」→ 存本机（iris.agent.projectGrants），这个项目的每段对话都生效；
//   和会话授权同一类（按 tier 询问、可授予的工具），本机写入 / 执行、付费、删除永远拿不到。
// - 权限模式（2026-12-20）：输入框的 询问 / 自动 / 完全访问，按对话记（iris.agent.sessionApprovalMode）。
// - 工具策略：输入框权限菜单里「按工具」设的 允许 / 询问 / 禁止 → 存本机 localStorage（iris.agent.toolApproval），所有项目、所有对话都生效。
import { readUserToolPolicy, writeUserToolPolicy, type ToolPolicy } from '../../services/agentToolPolicy';

export type ApprovalGrantScope = 'session' | 'project' | 'everywhere';

export const TOOL_POLICY_TOOLS: ReadonlyArray<{ key: string; zho: string; en: string }> = [
  { key: 'workflow.apply', zho: '修改画布', en: 'Edit canvas' },
  { key: 'workflow.node.run', zho: '运行生成', en: 'Run generation' },
  { key: 'workflow.image.tool', zho: '图片工具', en: 'Image tools' },
  { key: 'workflow.video.tool', zho: '视频工具', en: 'Video tools' },
  { key: 'workflow.audio.tool', zho: '音频工具', en: 'Audio tools' },
  { key: 'iris_web_search', zho: '联网搜索', en: 'Web search' },
  { key: 'iris_grep', zho: '本地文件搜索', en: 'Local file search' },
];

export function toolPolicyLabel(tool: string, language: 'en' | 'zho' = 'zho'): string {
  const known = TOOL_POLICY_TOOLS.find(item => item.key === tool);
  return known ? known[language] : tool;
}

/** title：会话授权时是对话标题，项目授权时是项目名。 */
export function approvalScopeNote(scope: ApprovalGrantScope, language: 'en' | 'zho' = 'zho', title?: string): string {
  const zh = language === 'zho';
  if (scope === 'session') {
    const name = (title || '').trim();
    return zh ? `只在这段对话${name ? `「${name}」` : ''} · 换对话或刷新后失效` : `This conversation only${name ? ` ("${name}")` : ''} · ends when you switch or reload`;
  }
  if (scope === 'project') {
    const name = (title || '').trim();
    return zh ? `只在这个项目${name ? `「${name}」` : ''} · 存在这台设备上` : `This project only${name ? ` ("${name}")` : ''} · saved on this device`;
  }
  return zh ? '所有项目、所有对话 · 存在这台设备上' : 'Every project and conversation · saved on this device';
}

export function toolPolicyValueLabel(policy: ToolPolicy, language: 'en' | 'zho' = 'zho'): string {
  const zh = language === 'zho';
  if (policy === 'allow') return zh ? '始终允许' : 'Always allow';
  if (policy === 'deny') return zh ? '始终禁止' : 'Always deny';
  return zh ? '每次询问' : 'Always ask';
}

export interface SavedToolPolicyRow {
  tool: string;
  label: string;
  policy: ToolPolicy;
  scope: ApprovalGrantScope;
}

/** 存本机的按工具策略 → 设置里的一行行（允许在前）。 */
export function savedToolPolicyRows(policy: Readonly<Record<string, ToolPolicy>>, language: 'en' | 'zho' = 'zho'): SavedToolPolicyRow[] {
  const order: Record<ToolPolicy, number> = { allow: 0, prompt: 1, deny: 2 };
  return Object.entries(policy)
    .map(([tool, value]) => ({ tool, label: toolPolicyLabel(tool, language), policy: value, scope: 'everywhere' as const }))
    .sort((a, b) => order[a.policy] - order[b.policy] || a.label.localeCompare(b.label));
}

/** 权限模式在设置里的说法（与输入框按钮同名）。 */
export function sessionModeLabel(mode: 'always-ask' | 'write' | 'yolo', language: 'en' | 'zho' = 'zho'): string {
  const zh = language === 'zho';
  if (mode === 'yolo') return zh ? '完全访问' : 'Full Access';
  if (mode === 'write') return zh ? '自动' : 'Auto';
  return zh ? '询问' : 'Ask';
}

/** 改了工具策略（设置里撤销 / 面板菜单里改）：通知其它界面重读。 */
export const TOOL_POLICY_EVENT = 'iris:agent-tool-policy-changed';
export function notifyToolPolicyChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(TOOL_POLICY_EVENT));
}

/** 撤销一条存本机的工具策略（回到默认：按审批模式）。只经 agentToolPolicy 已有的读写函数。 */
export function revokeToolPolicy(tool: string): Record<string, ToolPolicy> {
  const next = { ...readUserToolPolicy() };
  delete next[tool];
  writeUserToolPolicy(next);
  notifyToolPolicyChanged();
  return next;
}
