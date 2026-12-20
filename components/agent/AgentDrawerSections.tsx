import { useEffect, useState, type ReactNode } from 'react';
import '../../styles/agentDrawerSections.css';
import { AgentHeaderBelowContext, AgentHeaderLeadingContext } from './agentHeaderSlot';
import { DrawerChromeCollapse, DrawerChromeGrip, DrawerChromeMode, DrawerChromeTabs } from '../studio/drawerChrome';
import { brandLogoImg } from '../../utils/brandLogo';
import { AgentDrawerTabBar, AgentDrawerTabPanel, useAgentDrawerData } from './AgentDrawerTabs';
import { agentDrawerTabLabel, type AgentDrawerTab } from './agentDrawerTabsModel';

/**
 * 2026-12-20（Raycast taste 余项）：抽屉改成标签页 对话 / 改动 / 产出 / 任务 / 会话。
 * 原来的 LOGO 菜单（奶家人切换器，2026-12-10）拆掉了，它的三样东西各回各处、一样不少：
 * - 子 Agent 的一行收据 → 「任务」标签（还多了停止、展开步骤，和对话里的子 Agent 卡同一个组件）；
 * - 运行日志 → 「任务」标签底部的「运行日志」；
 * - 画布会话卡成员 → 「会话」标签（以及项目侧栏，会话行带状态列）。
 * 「谁在做什么」的主位置是项目侧栏（会话状态，P0）和对话（子 Agent 卡，P1）；LOGO 只是品牌标记，不再是第三份名单。
 */
export type AgentDrawerSection = AgentDrawerTab;

/** 从别处（例如输入框上方的「N 运行中 · M 需要你」）切到抽屉的某个标签。 */
export const AGENT_DRAWER_TAB_EVENT = 'iris:agent-drawer-tab';
export function requestAgentDrawerTab(tab: AgentDrawerTab) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<AgentDrawerTab>(AGENT_DRAWER_TAB_EVENT, { detail: tab }));
}

function AgentLogoMark({ zh }: { zh: boolean }) {
  return <span className="agent-logo-mark" data-tip={zh ? '奶蛙' : 'Naiwa'} data-testid="agent-logo-mark"><img {...brandLogoImg(20)} /></span>;
}

interface AgentDrawerSectionsProps {
  projectTitle?: string;
  /** 当前画布（WorkflowProject id）：各标签只算这张画布、当前这段对话。 */
  projectId?: string;
  language?: 'en' | 'zho';
  /** children 自带顶栏（IrisAgentPanel）时为 true：LOGO 和标签条会放进它的顶栏 / 顶栏下面，而不是再叠一行。 */
  chatHasHeader?: boolean;
  /** 内置助手对话区；始终保持挂载，切到其它标签不会中断正在生成的回复。 */
  children: ReactNode;
}

export function AgentDrawerSections({ projectId, language = 'zho', chatHasHeader = false, children }: AgentDrawerSectionsProps) {
  const [section, setSection] = useState<AgentDrawerTab>('chat');
  const zh = language === 'zho';
  const data = useAgentDrawerData(projectId, language);
  useEffect(() => {
    const onTab = (event: Event) => {
      const tab = (event as CustomEvent<AgentDrawerTab>).detail;
      if (tab) setSection(tab);
    };
    window.addEventListener(AGENT_DRAWER_TAB_EVENT, onTab);
    return () => window.removeEventListener(AGENT_DRAWER_TAB_EVENT, onTab);
  }, []);
  const leading = <AgentLogoMark zh={zh} />;
  const tabBar = projectId ? <AgentDrawerTabBar tab={section} onTab={setSection} data={data} language={language} /> : null;
  const inChat = section === 'chat' && chatHasHeader;
  const title = agentDrawerTabLabel(section, language);
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="agent-drawer-sections" data-section={section}>
      {!inChat && (
        <header className="agent-drawer-header">
          {leading}
          <strong className="agent-drawer-header__title">{title}</strong>
          <DrawerChromeTabs />
          <DrawerChromeGrip />
          <DrawerChromeMode />
          <DrawerChromeCollapse />
        </header>
      )}
      {!inChat && tabBar}
      <div className="min-h-0 flex-1 overflow-hidden">
        <AgentHeaderLeadingContext.Provider value={inChat ? leading : null}>
          <AgentHeaderBelowContext.Provider value={inChat ? tabBar : null}>
            <div className="h-full min-h-0" style={{ display: section === 'chat' ? undefined : 'none' }}>{children}</div>
          </AgentHeaderBelowContext.Provider>
        </AgentHeaderLeadingContext.Provider>
        {section !== 'chat' && (
          <div className="h-full min-h-0 overflow-y-auto">
            <AgentDrawerTabPanel tab={section} data={data} language={language} onOpenChat={() => setSection('chat')} />
          </div>
        )}
      </div>
    </div>
  );
}
