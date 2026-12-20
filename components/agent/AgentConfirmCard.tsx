import { ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { WorkflowNode } from '../workflow/types';
import type { AgentConfirmRequest } from '../../services/agentSpendMandate';
import { translations } from '../../utils/translations';
import { GenerationPlanCard } from '../GenerationPlanCard';
import { AgentCardFoot, AgentCardHead } from './AgentCardShell';
import { localApprovalBroker, localApprovalTarget } from '../../services/localApprovalBroker';
import { confirmGrantKey, confirmPlanSteps, confirmPrimaryCostLabel, confirmScopeLabel, confirmScopesFor, describeAgentConfirmation, type AgentConfirmScope } from './agentConfirmCopy';
import '../../styles/agentConfirmExtras.css';

interface AgentConfirmCardProps {
  summary: string;
  request?: AgentConfirmRequest;
  offerMandate?: boolean;
  blocked?: boolean;
  nodes: readonly WorkflowNode[];
  language: 'en' | 'zho';
  /** 生成计划里关于授权上限的说明（超出上限时为什么又来问）。 */
  planMandateNote?: string;
  mandateTasks: number;
  onMandateTasksChange: (value: number) => void;
  onDecide: (approved: boolean, scope: AgentConfirmScope) => void;
  /** 排在后面、尚未展示的确认数（并行工具调用）。 */
  queued?: number;
  /** 「全部拒绝」：这一轮里等确认的全部拒绝（当前 + 排队，含子 Agent 的）；有排队时才显示。 */
  onDenyAll?: () => void;
  /** 提供「这个项目里不再询问」（只对本来就能给会话授权的同一类询问；本机动作、付费、删除永远没有）。 */
  offerProjectScope?: boolean;
  /** 卡片下面的小字：直接打字 = 拒绝并告诉它怎么改。 */
  steerHint?: boolean;
}

type OptionKey = 'once' | 'session' | 'project' | 'deny';

/** 本地动作（写文件 / 本机执行 / 委派）在卡上逐字展示要做什么，用户批准的就是这一份参数。 */
export function describeLocalAction(request: AgentConfirmRequest | undefined, zh: boolean): string | undefined {
  const target = localApprovalTarget(request);
  if (!target) return undefined;
  const a = target.args;
  const where = (zh ? '授权文件夹 ' : 'granted folder ') + String(a.grantId || '?');
  if (target.tool === 'local.exec') {
    const argv = [String(a.runtime || ''), ...(Array.isArray(a.args) ? a.args.map(String) : [])].join(' ');
    const network = a.allowNetwork === true ? `\n${zh ? '需要联网（这条命令不在断网沙箱里跑）' : 'Needs network access (not run offline)'}` : '';
    return `${argv}\n${where}${a.outputSubdir ? ` · ${zh ? '产物' : 'output'} ${String(a.outputSubdir)}` : ''}${network}`;
  }
  if (target.tool === 'local.fs.write') {
    const size = String(a.content ?? '').length;
    return `${zh ? '写入' : 'write'} ${String(a.path || '')}（${size} ${zh ? '字符' : 'chars'}${a.overwrite === true ? (zh ? '，覆盖已有文件' : ', overwrite') : ''}）\n${where}`;
  }
  return `${String(a.agent || '')}: ${String(a.prompt || '').slice(0, 400)}\n${where}`;
}

interface ConfirmOption {
  key: OptionKey;
  label: string;
  className: string;
  disabled?: boolean;
}

/**
 * Agent 请求确认（工具审批）。外壳同计划 / 提问卡。
 * 2026-12-13 结构参照 Claude Code 权限提示与 Codex 审批卡（taste/claude-code、taste/codex）：
 * 头写「需要你确认 · 工具」；标题 = 做什么（动作 + 对象）；灰字 = 为什么（Agent 给的理由）；内嵌框 = 具体改动 / 参数；
 * 下面是带编号的选项行：1 本次允许（生成时写费用）· 2 本会话不再询问「工具」（有范围才出现）· N 拒绝。
 * 键盘：↑↓ 或数字键移动高亮（只移动，不提交）；高亮行带 ⏎，回车 = 原生按钮点击；Esc 任何时候都是拒绝。
 * 卡片出现时拿焦点但不聚焦任何选项：卡片本身上的回车不批准，输入框里误按的回车也不会批准。
 * 点一行 = 直接做这个决定（同终端里选中即生效），不再另设「提交」按钮，免得两个主按钮。
 * 不做「N 秒后自动批准」倒计时。
 */
export function AgentConfirmCard({
  summary, request, offerMandate, blocked, nodes, language, planMandateNote, mandateTasks, onMandateTasksChange, onDecide, queued = 0,
  onDenyAll, offerProjectScope = false, steerHint = false,
}: AgentConfirmCardProps) {
  const t = translations[language].agentConfirm;
  const zh = language !== 'en';
  const copy = describeAgentConfirmation(request, nodes, language, summary);
  const scopes = confirmScopesFor(request, { offerMandate });
  // 头部写范围；标题已经就是这个范围（按 tier 兜底的「修改画布」）时不再重复。
  const scopeLabel = confirmScopeLabel(request, language);
  // 为什么（Agent 的理由）是灰字；具体改动 / 参数进内嵌框。按 tier 兜底的文案会把理由塞进 detail，那时只显示一次。
  const reason = request?.reason?.trim() || undefined;
  const localAction = describeLocalAction(request, zh);
  const target = localAction ?? (copy.detail && copy.detail !== reason ? copy.detail : undefined);
  const root = useRef<HTMLElement>(null);
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const gates = request?.gates || [];
  const canGrantSession = scopes.includes('session');
  // 付费授权（Spend Mandate）是有上限的会话授权；普通工具写明范围：「本会话不再询问「修改画布」」（同一工具、同一 tier）。
  const sessionLabel = offerMandate ? t.sessionMandate : scopeLabel ? t.sessionScoped(scopeLabel) : t.sessionTool;
  const costLabel = confirmPrimaryCostLabel(request, language);
  // 总管的计划卡：列出每一步，第一项写「开始」（用户点了才派发）。
  const planSteps = confirmPlanSteps(request);
  const primaryLabel = costLabel ?? (planSteps ? (zh ? '开始' : 'Start') : t.allowOnce);
  // 「只在这个项目」（2026-12-20）：和会话授权同一类（按 tier 询问、可授予的工具），付费授权、本机动作不给。
  const canGrantProject = offerProjectScope && canGrantSession && !offerMandate && !localAction && Boolean(confirmGrantKey(request));
  const projectLabel = zh ? `这个项目里不再询问「${scopeLabel || (request?.tool || request?.command || '此工具')}」` : `Don't ask again in this project for: ${scopeLabel || request?.tool || request?.command || 'this tool'}`;
  const pendingTotal = queued + 1;

  // 一个决定只做一次：被点的那一行原地变成「处理中…」，其余行停用。
  const [working, setWorking] = useState<OptionKey | null>(null);
  const options: ConfirmOption[] = [
    { key: 'once', label: primaryLabel, className: 'agent-confirm__allow', disabled: blocked },
    ...(canGrantSession ? [{ key: 'session' as const, label: sessionLabel, className: 'agent-confirm__allow--session', disabled: blocked }] : []),
    ...(canGrantProject ? [{ key: 'project' as const, label: projectLabel, className: 'agent-confirm__allow--project', disabled: blocked }] : []),
    { key: 'deny', label: t.deny, className: 'agent-confirm__deny' },
  ];
  const firstEnabled = Math.max(0, options.findIndex(option => !option.disabled));
  const [active, setActive] = useState(firstEnabled);
  const activeIndex = options[active] && !options[active].disabled ? active : firstEnabled;

  useEffect(() => { root.current?.focus({ preventScroll: true }); }, []);

  const decide = (key: OptionKey) => {
    if (key === 'deny') { onDecide(false, 'once'); return; }
    // 本地访问 P0：本地动作在用户点「允许」的这一刻向本机 Runtime 申请一次性批准凭证（绑定 工具 + 参数 + grantId，60 秒）。
    localApprovalBroker.issueForConfirm(request);
    setWorking(key);
    onDecide(true, key === 'session' ? 'session' : key === 'project' ? 'project' : 'once');
  };

  const moveTo = (index: number) => {
    if (!options[index] || options[index].disabled) return;
    setActive(index);
    rowRefs.current[index]?.focus({ preventScroll: true });
  };

  const step = (delta: 1 | -1) => {
    for (let hop = 1; hop <= options.length; hop += 1) {
      const next = (activeIndex + delta * hop + options.length * hop) % options.length;
      if (!options[next].disabled) { moveTo(next); return; }
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onDecide(false, 'once');
      return;
    }
    // 上限输入框里的数字、方向键归输入框。
    const target = event.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      step(event.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (/^[1-9]$/.test(event.key)) {
      const index = Number(event.key) - 1;
      if (index < options.length) { event.preventDefault(); moveTo(index); }
    }
    // Enter 不在这里处理：只有聚焦的选项行（原生 <button>）会响应回车。
  };

  const optionCount = options.length;
  const keysHint = zh
    ? `↑↓ 或 1–${optionCount} 选择 · ⏎ 确认 · Esc 拒绝`
    : `↑↓ or 1–${optionCount} to choose · ⏎ to confirm · Esc to deny`;

  return (
    <>
    <section
      ref={root}
      className="flv-card agent-confirm agent-card-on-shell"
      role="alertdialog"
      aria-label={t.aria}
      tabIndex={-1}
      data-testid="agent-confirm"
      onKeyDown={onKeyDown}
    >
      <AgentCardHead
        icon={<ShieldCheck />}
        accent={blocked ? 'blocked' : 'approve'}
        label={scopeLabel && scopeLabel !== copy.title ? `${t.label} · ${scopeLabel}` : t.label}
        aside={queued > 0 ? <span className="agent-confirm__queue flv-machine">{t.queued(queued)}</span> : undefined}
      />
      <p className="flv-card__heading agent-confirm__title">{copy.title}</p>
      {reason && <p className="flv-card__summary agent-confirm__reason">{reason}</p>}
      {target && <p className="agent-confirm__target" data-testid="agent-confirm-target" style={localAction ? { whiteSpace: 'pre-wrap' } : undefined}>{target}</p>}
      {planSteps && (
        <ol className="agent-confirm__plan" data-testid="agent-confirm-plan" aria-label={zh ? '计划步骤' : 'Plan steps'}>
          {planSteps.map(line => <li key={line}>{line}</li>)}
        </ol>
      )}
      {blocked && <p className="agent-confirm__blocked">{t.blocked}</p>}
      {gates.length > 0 && (
        <details className="agent-confirm__more" open={blocked || undefined}>
          <summary>{t.details}</summary>
          <GenerationPlanCard plan={{ items: [...gates], mandate: planMandateNote }} />
        </details>
      )}
      <ol className="agent-confirm__options" aria-label={zh ? '选择一项' : 'Choose one'}>
        {options.map((option, index) => {
          const isActive = index === activeIndex;
          const isWorking = working === option.key;
          return (
            <li key={option.key} className="agent-confirm__option-item">
              <button
                ref={element => { rowRefs.current[index] = element; }}
                type="button"
                className={`agent-confirm__option ${option.className}`}
                tabIndex={isActive ? 0 : -1}
                data-active={isActive ? '' : undefined}
                data-phase={option.key === 'once' ? (working === 'once' ? 'working' : 'idle') : undefined}
                data-cost={option.key === 'once' && costLabel ? '' : undefined}
                disabled={option.disabled || (working !== null && option.key !== 'deny')}
                onMouseEnter={() => { if (!option.disabled) setActive(index); }}
                onFocus={() => setActive(index)}
                onClick={() => decide(option.key)}
              >
                <span className="agent-confirm__num" aria-hidden="true">{index + 1}.</span>
                <span className="agent-confirm__label">{isWorking ? (zh ? '处理中…' : 'Working…') : option.label}</span>
                {option.key === 'deny' && !isActive && <span className="agent-confirm__key" aria-hidden="true">Esc</span>}
                {isActive && working === null && <kbd className="flv-card__enter" aria-hidden="true">⏎</kbd>}
              </button>
              {option.key === 'session' && offerMandate && (
                <label className="agent-confirm__cap">
                  {t.capBefore}
                  <input
                    type="number"
                    min={1}
                    value={mandateTasks}
                    onChange={event => onMandateTasksChange(Math.max(1, Math.floor(Number(event.target.value) || 1)))}
                    aria-label={t.capAria}
                  />
                  {t.capAfter}
                </label>
              )}
            </li>
          );
        })}
      </ol>
      <AgentCardFoot start={<span className="agent-confirm__keys" aria-hidden="true">{keysHint}</span>}>
        {onDenyAll && queued > 0 && (
          <button type="button" className="agent-confirm__deny-all" data-testid="agent-confirm-deny-all" disabled={working !== null}
            data-tip={zh ? `拒绝这一轮里等你确认的全部 ${pendingTotal} 项（包括子 Agent 的）` : `Deny all ${pendingTotal} pending approvals in this turn (including sub-agents')`}
            onClick={onDenyAll}>
            {zh ? `全部拒绝（${pendingTotal}）` : `Deny all (${pendingTotal})`}
          </button>
        )}
      </AgentCardFoot>
    </section>
    {steerHint && <p className="agent-confirm-steer-hint" data-testid="agent-confirm-steer-hint">{zh ? '直接打字 = 拒绝并告诉它怎么改' : 'Just type = deny and tell it what to do instead'}</p>}
    </>
  );
}
