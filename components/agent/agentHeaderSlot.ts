import { createContext, type ReactNode } from 'react';

/** Agent 侧栏注入到对话顶栏最左侧的内容（LOGO 标记）。未提供时为 null。 */
export const AgentHeaderLeadingContext = createContext<ReactNode>(null);

/** Agent 抽屉注入到对话顶栏正下方的内容（对话 / 改动 / 产出 / 任务 / 会话 标签条）。未提供时为 null。 */
export const AgentHeaderBelowContext = createContext<ReactNode>(null);
