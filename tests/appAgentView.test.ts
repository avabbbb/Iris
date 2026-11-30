// 顶栏「连接」视图（原 Agent 视图，2026-12-01 改名）：渲染本地 Agent 连接页（DSH / Iris Link / 外部编码 Agent 提示词），
// 不在 App 里挂载 HarkAgentWorkspace（该组件文件与其单测保留，只是不再挂载）。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const app = readFileSync(resolve(__dirname, '..', 'App.tsx'), 'utf8');

describe('App Agent view', () => {
  it('renders AgentConnectionsPage for canvasView === connections', () => {
    expect(app).toMatch(/canvasView === 'connections' \? \(\s*<AgentConnectionsPage project=\{activeWorkflowProject\} language=\{language\} \/>/);
  });

  it('does not mount HarkAgentWorkspace from App', () => {
    expect(app).not.toMatch(/HarkAgentWorkspace/);
  });
});
