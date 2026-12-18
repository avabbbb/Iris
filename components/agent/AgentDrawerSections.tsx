import { Activity, ChevronDown, MessageSquare, Plus, X } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useMenuKeyboard } from '../../hooks/useListboxKeyboard';
import '../../styles/agentDrawerSections.css';
import { AgentActivityPanel } from './AgentActivityPanel';
import { AgentHeaderLeadingContext } from './agentHeaderSlot';
import { naiwaTeamRoster, type NaiwaRosterMember } from './naiwaTeamRoster';
import { ByoaRunUsage, ByoaSpentNote } from './ByoaUsageChip';
import { byoaExternalRunsStore } from '../../services/byoaExternalRuns';
import { DrawerChromeCollapse, DrawerChromeGrip, DrawerChromeMode, DrawerChromeTabs } from '../studio/drawerChrome';
import { brandLogoImg } from '../../utils/brandLogo';
import { pushCanvasAgentOpen, useCanvasAgentStore } from '../../stores/useCanvasAgentStore';
import { useWorkflowStore } from '../workflow/store';
import { agentSessionNodeId, createNaiwaFamilyCard, isAgentSessionNode, isNaiwaFamilyCardId, naiwaFamilyRequestId, removeNaiwaFamilyCard } from '../workflow/agentSessionCard';
import { naiwaCanvasMembers, naiwaNumbersFor } from '../brand/naiwaTeamModel';

/**
 * 2026-12-10：LOGO 菜单从「对话 / 连接指引 / 连接状态 / 运行日志」改成奶家人（Sub Agent）切换器。
 * 连接指引、连接状态已经在顶部「连接」页（AgentConnectionsPage），这里不再重复一份。
 * - chat：领队奶蛙的对话（会话卡成员也在这里打开它自己的会话，运行时只有面板那一份）。
 * - member：子 Agent（iris_delegate_subagent）的一行收据：角色、在做什么、结论。不建第二份聊天记录（AGENTS.md §1.2）。
 * - log：全体奶家人的运行日志。
 */
export type AgentDrawerSection = 'chat' | 'member' | 'log';

const LOG_LABEL = { zho: '运行日志', en: 'Run log' } as const;

function TeamDot({ tint }: { tint: NaiwaRosterMember['tint'] }) {
  return <span className="agent-team-dot" data-tint={tint} aria-hidden="true" />;
}

interface AgentLogoMenuProps {
  section: AgentDrawerSection;
  memberId: string | null;
  roster: NaiwaRosterMember[];
  /** 领队正在回复：这时切到别的会话卡会把请求压到回复结束后才执行，先不让点。 */
  leaderBusy: boolean;
  canOpenCards: boolean;
  onPick: (member: NaiwaRosterMember) => void;
  onLog: () => void;
  /** 「+ 新增奶家人」：新建一只可以直接对话的奶蛙并切过去；没有画布时不给。 */
  onAdd?: () => void;
  /** 移除一只从菜单新增、还没聊过的奶蛙。 */
  onRemove?: (member: NaiwaRosterMember) => void;
  /** 正在新建（防连点）。 */
  adding?: boolean;
  zh: boolean;
}

function AgentLogoMenu({ section, memberId, roster, leaderBusy, canOpenCards, onPick, onLog, onAdd, onRemove, adding, zh }: AgentLogoMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);
  const menuLabel = zh ? '切换奶家人' : 'Switch Naiwa family member';
  const menuKeys = useMenuKeyboard({ open, onClose: () => setOpen(false) });
  return (
    <div ref={rootRef} className="agent-logo-menu">
      <button
        type="button"
        className="agent-logo-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={menuLabel}
        data-tip={menuLabel}
        onClick={() => setOpen(value => !value)}
      >
        <img {...brandLogoImg(20)} />
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      {open && (
        <div className="agent-logo-menu__list" role="menu" aria-label={menuLabel} data-testid="agent-team-menu" {...menuKeys}>
          <div className="agent-logo-menu__group" role="presentation">{zh ? '奶家人' : 'Naiwa family'}</div>
          {roster.map((member, index) => {
            const firstExternal = member.kind === 'external' && roster[index - 1]?.kind !== 'external';
            const active = member.kind === 'leader'
              ? section === 'chat' && !memberId
              : member.kind === 'card' ? section === 'chat' && memberId === member.id
                : member.kind === 'sub' || member.kind === 'external' ? section === 'member' && memberId === member.id : false;
            const blocked = member.kind === 'card' && (!canOpenCards || leaderBusy);
            const hint = blocked ? (leaderBusy ? (zh ? '奶蛙正在回复，结束后再切换' : 'Naiwa is replying; switch when it finishes') : (zh ? '先打开一张画布' : 'Open a canvas first')) : undefined;
            const row = (
              <button
                type="button"
                role="menuitemradio"
                aria-checked={active}
                aria-disabled={blocked || undefined}
                data-tip={hint}
                data-member-kind={member.kind}
                data-member-state={member.state}
                className={active ? 'is-active' : undefined}
                onClick={() => {
                  if (blocked) return;
                  onPick(member);
                  setOpen(false);
                }}
              >
                <TeamDot tint={member.tint} />
                <span className="agent-team-name">{member.name}</span>
                <span className="agent-team-status">{member.kind === 'leader' && member.state === 'idle' ? (zh ? '对话' : 'Chat') : member.status}</span>
                {member.mayHaveSpent && <ByoaRunUsage run={member.externalRun} withAgent={false} language={zh ? 'zho' : 'en'} testId={`agent-team-spent-${member.id}`} />}
              </button>
            );
            return (
              <Fragment key={member.id}>
              {firstExternal && <div className="agent-logo-menu__group" role="presentation" data-testid="agent-team-external-group">{zh ? '外部' : 'External'}</div>}
              {member.removable && onRemove ? (
                <div className="agent-team-row" role="none">
                  {row}
                  <button
                    type="button"
                    role="menuitem"
                    className="agent-team-remove"
                    aria-label={zh ? `移除${member.name}` : `Remove ${member.name}`}
                    data-tip={zh ? '移除' : 'Remove'}
                    data-testid="agent-team-remove"
                    onClick={() => onRemove(member)}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </div>
              ) : row}
              </Fragment>
            );
          })}
          {onAdd && (
            <button
              type="button"
              role="menuitem"
              className="agent-logo-menu__add"
              aria-disabled={adding || leaderBusy || undefined}
              data-tip={leaderBusy ? (zh ? '奶蛙正在回复，结束后再新增' : 'Naiwa is replying; add one when it finishes') : undefined}
              data-testid="agent-team-add"
              onClick={() => {
                if (adding || leaderBusy) return;
                onAdd();
                setOpen(false);
              }}
            >
              <Plus size={14} aria-hidden="true" />
              <span>{zh ? '新增奶家人' : 'Add a family member'}</span>
            </button>
          )}
          <div className="agent-logo-menu__sep" role="separator" />
          <button
            type="button"
            role="menuitemradio"
            aria-checked={section === 'log'}
            className={section === 'log' ? 'is-active' : undefined}
            onClick={() => { onLog(); setOpen(false); }}
          >
            <Activity size={14} aria-hidden="true" />
            <span>{zh ? LOG_LABEL.zho : LOG_LABEL.en}</span>
          </button>
        </div>
      )}
    </div>
  );
}

function SubAgentPage({ member, zh, onBack }: { member: NaiwaRosterMember | undefined; zh: boolean; onBack: () => void }) {
  if (!member) {
    return (
      <div className="agent-member-page" data-testid="agent-member-page" data-empty="true">
        <p>{zh ? '这只奶蛙已经收工了，结论回到了领队的对话里。' : 'This Naiwa has finished; its result is back in the lead conversation.'}</p>
        <button type="button" className="agent-new-chat-btn" onClick={onBack}><MessageSquare size={14} aria-hidden="true" />{zh ? '回到对话' : 'Back to chat'}</button>
      </div>
    );
  }
  return (
    <div className="agent-member-page" data-testid="agent-member-page" data-member-state={member.state}>
      <div className="agent-member-page__head">
        <TeamDot tint={member.tint} />
        <strong>{member.name}</strong>
        <span className="agent-team-status">{member.status}</span>
      </div>
      {member.role && <p className="agent-member-page__role">{member.role}</p>}
      {member.summary && <p className="agent-member-page__summary" role={member.state === 'error' ? 'alert' : undefined}>{member.summary}</p>}
      {member.externalRun && <p className="agent-member-page__usage"><ByoaRunUsage run={member.externalRun} language={zh ? 'zho' : 'en'} testId="agent-member-usage" /></p>}
      {member.mayHaveSpent && <ByoaSpentNote language={zh ? 'zho' : 'en'} />}
      <p className="agent-member-page__note">{member.kind === 'external'
        ? (zh ? '这是你本机的外部 Agent，完整过程在它自己的会话里；产物已进 Agent 资产。' : 'This is an external agent on your machine; its full trail stays in its own session, and its outputs are in Agent assets.')
        : (zh ? '子 Agent 只回一句收据给领队，完整过程看「运行日志」。' : 'Sub-agents hand the lead a one-line receipt; see Run log for the full trail.')}</p>
      <button type="button" className="agent-new-chat-btn" onClick={onBack}><MessageSquare size={14} aria-hidden="true" />{zh ? '回到对话' : 'Back to chat'}</button>
    </div>
  );
}

interface AgentDrawerSectionsProps {
  projectTitle?: string;
  /** 当前画布（WorkflowProject id）：团队名单只算这张画布上的奶蛙。 */
  projectId?: string;
  language?: 'en' | 'zho';
  /** children 自带顶栏（IrisAgentPanel）时为 true：Logo 菜单会放进它的顶栏，而不是再叠一行。 */
  chatHasHeader?: boolean;
  /** 内置助手对话区；始终保持挂载，切到其它页面不会中断正在生成的回复。 */
  children: ReactNode;
}

export function AgentDrawerSections({ projectId, language = 'zho', chatHasHeader = false, children }: AgentDrawerSectionsProps) {
  const [section, setSection] = useState<AgentDrawerSection>('chat');
  const [memberId, setMemberId] = useState<string | null>(null);
  const zh = language === 'zho';
  const live = useCanvasAgentStore(state => state.live);
  const mainRun = useCanvasAgentStore(state => state.mainRun);
  const subRuns = useCanvasAgentStore(state => state.subRuns);
  const externalRuns = useSyncExternalStore(byoaExternalRunsStore.subscribe, byoaExternalRunsStore.getSnapshot);
  // 画布上的会话卡（含空闲的）：用户新增的成员还没聊过也要在名单里。
  const projectNodes = useWorkflowStore(state => (projectId ? state.projects.find(project => project.id === projectId)?.nodes : undefined));
  const cards = useMemo(() => (projectNodes || []).filter(node => isAgentSessionNode(node)).map(node => ({
    id: node.id,
    title: node.title,
    // 菜单新增、还没有任何一轮记录的可以移除（打开时已绑了一个空会话也算没聊过；会话本身留在历史里）。
    removable: isNaiwaFamilyCardId(node.id) && !node.metadata.agentSession?.lastTurn,
  })), [projectNodes]);
  const roster = useMemo(
    () => naiwaTeamRoster({ main: mainRun, live, subs: subRuns, projectId, language, external: externalRuns, ...(projectNodes ? { cards } : {}) }),
    [mainRun, live, subRuns, projectId, language, externalRuns, projectNodes, cards],
  );
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const leaderBusy = Boolean(mainRun && (!projectId || !mainRun.projectId || mainRun.projectId === projectId));
  const pick = (member: NaiwaRosterMember) => {
    if (member.kind === 'sub' || member.kind === 'external') {
      setMemberId(member.id);
      setSection('member');
      return;
    }
    setMemberId(member.kind === 'card' ? member.id : null);
    setSection('chat');
    if (member.kind === 'card' && projectId) {
      // 同一张卡已经有一个「打开」在排队就不再重复塞（避免面板空闲后连开两次）。
      const pending = useCanvasAgentStore.getState().requests.some(item => item.kind === 'open' && item.cardNodeId === member.id);
      if (!pending) pushCanvasAgentOpen({ projectId, cardNodeId: member.id });
    }
  };
  // 「+ 新增奶家人」：建一张会话卡（编号与名单同一份）并让面板切到它的会话，在下面的输入框里直接和它说话。
  const addMember = async () => {
    if (!projectId || adding) return;
    setAdding(true);
    setNotice(null);
    try {
      const requestId = naiwaFamilyRequestId();
      const nodeId = agentSessionNodeId(requestId);
      const ids = roster.filter(item => item.kind === 'card' || item.kind === 'sub').map(item => item.id);
      const name = naiwaCanvasMembers([...ids, nodeId], language, naiwaNumbersFor(projectId)).get(nodeId)!.name;
      const created = await createNaiwaFamilyCard({ projectId, title: name, requestId });
      if (created.ok === false) { setNotice(created.error); return; }
      setMemberId(created.nodeId);
      setSection('chat');
      pushCanvasAgentOpen({ projectId, cardNodeId: created.nodeId });
    } finally {
      setAdding(false);
    }
  };
  const removeMember = async (member: NaiwaRosterMember) => {
    if (!projectId) return;
    const removed = await removeNaiwaFamilyCard({ projectId, nodeId: member.id });
    if (removed.ok === false) { setNotice(removed.error); return; }
    if (memberId === member.id) setMemberId(null);
  };
  const leading = (
    <AgentLogoMenu
      section={section}
      memberId={memberId}
      roster={roster}
      leaderBusy={leaderBusy}
      canOpenCards={Boolean(projectId)}
      onPick={pick}
      onLog={() => { setMemberId(null); setSection('log'); }}
      onAdd={projectId ? () => void addMember() : undefined}
      onRemove={projectId ? member => void removeMember(member) : undefined}
      adding={adding}
      zh={zh}
    />
  );
  const leadingInChat = section === 'chat' && chatHasHeader;
  const member = memberId ? roster.find(item => item.id === memberId && (item.kind === 'sub' || item.kind === 'external')) : undefined;
  // 正在和某只奶蛙（会话卡）对话；它被删掉后名单里找不到，就回到领队。
  const chatMember = memberId && section === 'chat' ? roster.find(item => item.id === memberId && item.kind === 'card') : undefined;
  const title = section === 'log' ? (zh ? LOG_LABEL.zho : LOG_LABEL.en) : section === 'member' ? (member?.name || (zh ? '奶蛙' : 'Naiwa')) : chatMember ? chatMember.name : (zh ? '对话' : 'Chat');
  const back = () => { setMemberId(null); setSection('chat'); };
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="agent-drawer-sections">
      {!leadingInChat && (
        <header className="agent-drawer-header">
          {leading}
          <strong className="agent-drawer-header__title">{title}</strong>
          <DrawerChromeTabs />
          <DrawerChromeGrip />
          <DrawerChromeMode />
          <DrawerChromeCollapse />
        </header>
      )}
      {notice && <p className="agent-team-notice" role="status" data-testid="agent-team-notice">{notice}</p>}
      <div className="min-h-0 flex-1 overflow-hidden">
        <AgentHeaderLeadingContext.Provider value={leadingInChat ? leading : null}>
          <div className="h-full min-h-0" style={{ display: section === 'chat' ? undefined : 'none' }}>{children}</div>
        </AgentHeaderLeadingContext.Provider>
        {section !== 'chat' && (
          <div className="h-full min-h-0 overflow-y-auto p-3">
            {section === 'member' && <SubAgentPage member={member} zh={zh} onBack={back} />}
            {section === 'log' && <AgentActivityPanel language={language} view="log" />}
          </div>
        )}
      </div>
    </div>
  );
}
