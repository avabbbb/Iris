// 奶家人团队图（2026-12-03，照 TapNow Super Agent 的多 Agent 组织图）：戴王冠的奶蛙是领队（主 Agent），
// 实线弯弧连到一条「任务条」，再分给下面一排家人（各自的家人特征 + 身上的身份色）；某个家人还要把结果交给下一位时用虚线连下去。
// 两种用法：full = 多 Agent 的空状态 / 团队总览；compact = 侧栏会话组里的一行（领队 + 家人小头像，头像带列表记号：等你虚线环 + ?、在做实线弧、做完灰）。
// 精灵全部走 NaiwaAgent（同一套像素），这里只画排布和连线；不计时、不编造状态。
import type { CSSProperties } from 'react';
import { NaiwaAgent } from './NaiwaAgent';
import { naiwaLabel, naiwaTintVar, type NaiwaCharacter, type NaiwaState, type NaiwaTint } from './naiwaAgentModel';
import '../../styles/naiwaTeam.css';

export interface NaiwaTeamMember {
  id: string;
  name: string;
  tint: NaiwaTint;
  character?: NaiwaCharacter;
  state: NaiwaState;
  /** 在团队里做什么（「画角色」「写剧本」）。 */
  role?: string;
  /** 这一位做完交给下一排的谁（id）：虚线。 */
  feeds?: string[];
}

export interface NaiwaTeamProps {
  leader: NaiwaTeamMember;
  members: NaiwaTeamMember[];
  /** 第二排：接上一排结果的家人。 */
  next?: NaiwaTeamMember[];
  /** 任务条上的一句话（领队把什么拆给了大家）。 */
  task?: string;
  variant?: 'full' | 'compact';
  language?: 'en' | 'zho';
  className?: string;
}

const W = 440;
const ROW = { leader: 64, task: 144, members: 228, next: 332 };

function summary(all: NaiwaTeamMember[], zh: boolean): string {
  const working = all.filter(m => m.state === 'working' || m.state === 'thinking' || m.state === 'moving' || m.state === 'placing').length;
  const waiting = all.filter(m => m.state === 'asking' || m.state === 'approval').length;
  const parts = [] as string[];
  if (working) parts.push(zh ? `${working} 在做` : `${working} working`);
  if (waiting) parts.push(zh ? `${waiting} 等你` : `${waiting} waiting`);
  return parts.join(' · ');
}

export function NaiwaTeam({ leader, members, next = [], task, variant = 'full', language = 'zho', className = '' }: NaiwaTeamProps) {
  const zh = language !== 'en';
  if (variant === 'compact') {
    const all = [...members, ...next];
    return (
      <div className={`naiwa-team naiwa-team--compact ${className}`.trim()} data-testid={'naiwa-team'} data-variant={'compact'} role={'group'} aria-label={zh ? `${leader.name}和 ${all.length} 位家人` : `${leader.name} and ${all.length} helpers`}>
        <NaiwaAgent state={leader.state} tint={leader.tint} character={leader.character ?? 'naiwa'} size={'avatar'} leader listMark />
        <i className={'naiwa-team__stem'} aria-hidden={'true'} />
        <span className={'naiwa-team__crew'}>
          {all.map(member => (
            <span key={member.id} className={'naiwa-team__crew-item'} title={`${member.name} · ${naiwaLabel(member.state, language)}`} data-member={member.id}>
              <NaiwaAgent state={member.state} tint={member.tint} character={member.character} size={'avatar'} listMark />
            </span>
          ))}
        </span>
        <span className={'naiwa-team__summary'}>{summary(all, zh)}</span>
      </div>
    );
  }
  const xOf = (index: number, count: number) => Math.round(((index + 0.5) * W) / Math.max(1, count));
  const memberX = new Map(members.map((member, index) => [member.id, xOf(index, members.length)]));
  const nextX = new Map(next.map((member, index) => {
    const feeders = members.filter(m => m.feeds?.includes(member.id)).map(m => memberX.get(m.id) as number);
    return [member.id, feeders.length ? Math.round(feeders.reduce((a, b) => a + b, 0) / feeders.length) : xOf(index, next.length)];
  }));
  const cx = W / 2;
  const curve = (x1: number, y1: number, x2: number, y2: number) => `M ${x1} ${y1} C ${x1} ${(y1 + y2) / 2}, ${x2} ${(y1 + y2) / 2}, ${x2} ${y2}`;
  const height = next.length ? ROW.next + 64 : ROW.members + 64;
  const tile = (member: NaiwaTeamMember, x: number, y: number, isLeader = false) => (
    <figure key={member.id} className={'naiwa-team__member'} data-member={member.id} data-leader={isLeader ? '' : undefined} style={{ left: x, top: y, '--naiwa-tint': naiwaTintVar(member.tint) } as CSSProperties}>
      <NaiwaAgent state={member.state} tint={member.tint} character={member.character ?? (isLeader ? 'naiwa' : undefined)} size={isLeader ? 'guide' : 'composer'} leader={isLeader} label={`${member.name}${member.role ? ' · ' + member.role : ''}`} language={language} />
      <figcaption><strong>{member.name}</strong>{member.role ? <em>{member.role}</em> : null}</figcaption>
    </figure>
  );
  return (
    <div className={`naiwa-team ${className}`.trim()} data-testid={'naiwa-team'} data-variant={'full'} style={{ width: W, height }}>
      <svg className={'naiwa-team__lines'} width={W} height={height} viewBox={`0 0 ${W} ${height}`} aria-hidden={'true'}>
        <path className={'naiwa-team__line'} d={curve(cx, ROW.leader + 40, cx, ROW.task - 14)} />
        {members.map(member => <path key={member.id} className={'naiwa-team__line'} data-to={member.id} d={curve(cx, ROW.task + 14, memberX.get(member.id) as number, ROW.members - 22)} />)}
        {members.flatMap(member => (member.feeds ?? []).filter(id => nextX.has(id)).map(id => (
          <path key={`${member.id}-${id}`} className={'naiwa-team__line is-dashed'} data-from={member.id} data-to={id} d={curve(memberX.get(member.id) as number, ROW.members + 44, nextX.get(id) as number, ROW.next - 22)} />
        )))}
      </svg>
      {tile(leader, cx, ROW.leader, true)}
      <div className={'naiwa-team__task'} style={{ left: cx, top: ROW.task }}>{task ?? (zh ? `${leader.name}把活分给家人` : `${leader.name} splits the work`)}<span>{summary([...members, ...next], zh)}</span></div>
      {members.map(member => tile(member, memberX.get(member.id) as number, ROW.members))}
      {next.map(member => tile(member, nextX.get(member.id) as number, ROW.next))}
    </div>
  );
}
