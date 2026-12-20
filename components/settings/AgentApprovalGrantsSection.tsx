// 设置 › 安全 ›「Agent 已保存的允许」（2026-12-20，Raycast taste 余项）。
// 列出现在生效的「不用再问」：这段对话的会话授权 / 付费授权（只在内存里），以及存本机、所有项目都生效的按工具策略。
// 每行写清范围（这段对话 / 这个项目 / 所有项目），可以撤销。撤销会话授权由面板执行（它内存里那份才是权威）；
// 撤销工具策略只经 services/agentToolPolicy.ts 的 readUserToolPolicy / writeUserToolPolicy。
// 2026-12-20：加上「只在这个项目」的项目授权（存本机，可撤销），以及这段对话放宽过的权限模式（自动 / 完全访问，可改回询问）。
import { useEffect, useState } from 'react';
import { PROJECT_GRANTS_EVENT, readProjectGrants, readUserToolPolicy, revokeProjectGrant, type ProjectGrant, type ToolPolicy } from '../../services/agentToolPolicy';
import { useAgentApprovalGrantsStore } from '../../stores/useAgentApprovalGrantsStore';
import { useWorkflowStore } from '../workflow/store';
import { approvalScopeNote, revokeToolPolicy, savedToolPolicyRows, sessionModeLabel, TOOL_POLICY_EVENT, toolPolicyValueLabel } from '../agent/agentApprovalGrants';
import '../../styles/agentApprovalGrants.css';

export function AgentApprovalGrantsSection({ language = 'zho' }: { language?: 'en' | 'zho' }) {
  const zh = language === 'zho';
  const [policy, setPolicy] = useState<Record<string, ToolPolicy>>(() => readUserToolPolicy());
  useEffect(() => {
    const reload = () => setPolicy(readUserToolPolicy());
    window.addEventListener(TOOL_POLICY_EVENT, reload);
    window.addEventListener('storage', reload);
    return () => { window.removeEventListener(TOOL_POLICY_EVENT, reload); window.removeEventListener('storage', reload); };
  }, []);
  const sessionGrants = useAgentApprovalGrantsStore(state => state.sessionGrants);
  const mandate = useAgentApprovalGrantsStore(state => state.mandate);
  const sessionTitle = useAgentApprovalGrantsStore(state => state.sessionTitle);
  const sessionMode = useAgentApprovalGrantsStore(state => state.sessionMode);
  const [projectGrants, setProjectGrants] = useState<ProjectGrant[]>(() => readProjectGrants());
  useEffect(() => {
    const reload = () => setProjectGrants(readProjectGrants());
    window.addEventListener(PROJECT_GRANTS_EVENT, reload);
    window.addEventListener('storage', reload);
    return () => { window.removeEventListener(PROJECT_GRANTS_EVENT, reload); window.removeEventListener('storage', reload); };
  }, []);
  const projects = useWorkflowStore(state => state.projects);
  const projectTitle = (id: string) => projects.find(item => item.id === id)?.title || '';
  const rows = savedToolPolicyRows(policy, language);
  const loosenedMode = sessionMode && sessionMode !== 'always-ask' ? sessionMode : null;
  const empty = !sessionGrants.length && !mandate && !rows.length && !projectGrants.length && !loosenedMode;
  const revokeLabel = zh ? '撤销' : 'Revoke';
  return (
    <div className="conn-page__group settings-group agent-grants" data-testid="agent-approval-grants">
      <h4 className="settings-group__title">{zh ? 'Agent 已保存的允许' : 'Saved agent approvals'}</h4>
      <div className="conn-well">
        {empty && (
          <div className="conn-row" data-status="off">
            <div className="conn-row__main">
              <div className="conn-row__text"><span className="conn-row__state conn-row__state--wrap">{zh ? '现在没有「始终允许」。在确认卡上选「本会话不再询问」「这个项目里不再询问」，或在输入框的权限菜单里按工具设置，就会出现在这里。' : 'No saved approvals. Choose "don\'t ask again this session" on a confirm card, or set a per-tool policy in the composer\'s approval menu.'}</span></div>
            </div>
          </div>
        )}
        {loosenedMode && (
          <div className="conn-row agent-grants__row" data-status="on" data-scope="session" data-testid="agent-grant-row" data-kind="mode">
            <div className="conn-row__main">
              <span className="conn-row__dot" aria-hidden="true" />
              <div className="conn-row__text">
                <span className="conn-row__name">{zh ? `权限模式 · ${sessionModeLabel(loosenedMode, language)}` : `Permission mode · ${sessionModeLabel(loosenedMode, language)}`}</span>
                <span className="agent-grants__scope" data-scope="session">{zh ? `只在这段对话${sessionTitle ? `「${sessionTitle}」` : ''} · 换对话各管各的` : `This conversation only${sessionTitle ? ` ("${sessionTitle}")` : ''}`}</span>
              </div>
              <button type="button" className="conn-row__action" aria-label={zh ? '改回询问' : 'Back to Ask'} onClick={() => useAgentApprovalGrantsStore.getState().resetSessionMode()}>{zh ? '改回询问' : 'Back to Ask'}</button>
            </div>
          </div>
        )}
        {sessionGrants.map(grant => (
          <div key={grant.key} className="conn-row agent-grants__row" data-status="on" data-scope="session" data-testid="agent-grant-row">
            <div className="conn-row__main">
              <span className="conn-row__dot" aria-hidden="true" />
              <div className="conn-row__text">
                <span className="conn-row__name">{grant.label} · {zh ? '始终允许' : 'Always allow'}</span>
                <span className="agent-grants__scope" data-scope="session">{approvalScopeNote('session', language, sessionTitle)}</span>
              </div>
              <button type="button" className="conn-row__action" aria-label={`${revokeLabel}：${grant.label}`} onClick={() => useAgentApprovalGrantsStore.getState().revokeSessionGrant(grant.key)}>{revokeLabel}</button>
            </div>
          </div>
        ))}
        {mandate && (
          <div className="conn-row agent-grants__row" data-status="on" data-scope="session" data-testid="agent-grant-row">
            <div className="conn-row__main">
              <span className="conn-row__dot" aria-hidden="true" />
              <div className="conn-row__text">
                <span className="conn-row__name">{zh ? `付费生成 · 最多 ${mandate.maxTasks} 个任务（已用 ${mandate.usedTasks}）` : `Paid generation · up to ${mandate.maxTasks} tasks (${mandate.usedTasks} used)`}</span>
                <span className="agent-grants__scope" data-scope="session">{approvalScopeNote('session', language, sessionTitle)}</span>
              </div>
              <button type="button" className="conn-row__action" aria-label={`${revokeLabel}：${zh ? '付费生成' : 'paid generation'}`} onClick={() => useAgentApprovalGrantsStore.getState().revokeMandate()}>{revokeLabel}</button>
            </div>
          </div>
        )}
        {projectGrants.map(grant => (
          <div key={`${grant.projectId}:${grant.key}`} className="conn-row agent-grants__row" data-status="on" data-scope="project" data-testid="agent-grant-row">
            <div className="conn-row__main">
              <span className="conn-row__dot" aria-hidden="true" />
              <div className="conn-row__text">
                <span className="conn-row__name">{grant.label} · {zh ? '始终允许' : 'Always allow'}</span>
                <span className="agent-grants__scope" data-scope="project">{approvalScopeNote('project', language, projectTitle(grant.projectId))}</span>
              </div>
              <button type="button" className="conn-row__action" aria-label={`${revokeLabel}：${grant.label}（${zh ? '项目' : 'project'}）`} onClick={() => { revokeProjectGrant(grant.projectId, grant.key); setProjectGrants(readProjectGrants()); }}>{revokeLabel}</button>
            </div>
          </div>
        ))}
        {rows.map(row => (
          <div key={row.tool} className="conn-row agent-grants__row" data-status={row.policy === 'allow' ? 'on' : 'off'} data-scope="everywhere" data-testid="agent-grant-row">
            <div className="conn-row__main">
              <span className="conn-row__dot" aria-hidden="true" />
              <div className="conn-row__text">
                <span className="conn-row__name">{row.label} · {toolPolicyValueLabel(row.policy, language)}</span>
                <span className="agent-grants__scope" data-scope="everywhere">{approvalScopeNote('everywhere', language)}</span>
              </div>
              <button type="button" className="conn-row__action" aria-label={`${revokeLabel}：${row.label}`} onClick={() => setPolicy(revokeToolPolicy(row.tool))}>{revokeLabel}</button>
            </div>
          </div>
        ))}
      </div>
      <p className="agent-grants__foot">{zh ? '删除内容、可能花钱的操作、本机写文件 / 执行命令永远逐次确认，完全访问和这里的允许都不影响。' : 'Deleting, possibly paid actions and local file writes / commands are always confirmed one by one, whatever the mode or saved approvals.'}</p>
    </div>
  );
}
