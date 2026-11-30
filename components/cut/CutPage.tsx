// Cut 页（顶层视图 'reverse'）：只渲染 Iris 故事版（逆向 / 素材 + Agent 对话），懒加载 chunk。
// 原来的视频编辑器子页已从这里移除（编辑器组件文件保留但不挂载，是否删除另行决定）；
// 旧会话里存的子页选择（sessionStorage iris.cut.subview）不再起作用。
import { lazy, Suspense, type ReactNode } from 'react';
import type { WorkflowProject } from '../workflow/types';
import '../../styles/irisStoryboard.css';
import '../../styles/cut.css';

type Lang = 'zho' | 'en';

const IrisStoryboardPage = lazy(() => import('../reverse/IrisStoryboardPage').then(m => ({ default: m.IrisStoryboardPage })));

export interface CutPageProps {
  language: Lang;
  project: WorkflowProject | null;
  onCreateProject: () => string;
  onFocusNode: (nodeId: string) => void;
  chat: ReactNode;
  onNotify?: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function CutPage({ language, project, onCreateProject, onFocusNode, chat, onNotify }: CutPageProps) {
  const zh = language === 'zho';
  const loading = <div className="grid h-full place-content-center text-sm opacity-40">{zh ? '正在加载…' : 'Loading…'}</div>;
  return (
    <div className="cut-page" data-testid="cut-page" data-cut-view="storyboard">
      <div className="cut-page__body">
        <Suspense fallback={loading}>
          <IrisStoryboardPage language={language} project={project} onCreateProject={onCreateProject} onFocusNode={onFocusNode} chat={chat} onNotify={onNotify} />
        </Suspense>
      </div>
    </div>
  );
}
