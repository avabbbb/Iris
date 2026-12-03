// #/naiwa：奶蛙动画系统的预览页（像 storybook，不在产品导航里）。展示奶家人角色表（大头 Q 版像素）、每个状态 × 四档尺寸（可切家人）、
// 20 / 32px 小尺寸可读性、身份（家人 + 身份色小饰物，没有外环）、自动循环的状态过渡、真实的对话工作胶囊，以及迷你画布上五个并发家人的在场（飞行 / 落地 / 蛇形描边 / 分组角标）。
// 全部用产品里同一套组件（NaiwaAgent / NaiwaPixel / AgentWorkingOrb / NaiwaPresenceLayer / useNaiwaPresenceStore），不另画一份。
import { Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useNaiwaPresenceStore } from '../../stores/useNaiwaPresenceStore';
import { AgentWorkingOrb } from '../agent/AgentWorkingOrb';
import { NaiwaAgent, useNaiwaState } from './NaiwaAgent';
import { NaiwaPresenceLayer, type NaiwaPresenceNode } from './NaiwaPresenceLayer';
import { NAIWA_MOTION, NAIWA_SIZE_PIXEL, NAIWA_SIZE_PX, NAIWA_STATES, NAIWA_TINTS, naiwaLabel, type NaiwaSize, type NaiwaState, type NaiwaTint } from './naiwaAgentModel';
import { NaiwaPixel } from './NaiwaPixel';
import { NaiwaTeam, type NaiwaTeamMember } from './NaiwaTeam';
import { NAIWA_CHARACTER_NAME, NAIWA_CHARACTERS, NAIWA_PALETTE, NAIWA_STRIPS, NAIWA_TINT_CHARACTER, type NaiwaCharacter } from './naiwaPixelArt';
import '../../styles/naiwaGallery.css';

const SIZES: NaiwaSize[] = ['avatar', 'composer', 'body', 'guide'];
const SIZE_NAME: Record<NaiwaSize, string> = { avatar: '侧栏头像', composer: '对话胶囊', body: '画布身体', guide: '教程气泡' };
const KIND_NAME = { loop: '循环', once: '一次', still: '静止' } as const;

/** 过渡演示的脚本：每一步停留 ms。 */
export const NAIWA_DEMO_SCRIPT: Array<{ state: NaiwaState; ms: number; progress?: number }> = [
  { state: 'idle', ms: 1600 },
  { state: 'listening', ms: 1800 },
  { state: 'thinking', ms: 2400 },
  { state: 'working', ms: 1800 },
  { state: 'working', ms: 900, progress: 0.35 },
  { state: 'working', ms: 900, progress: 0.8 },
  { state: 'placing', ms: 900 },
  { state: 'asking', ms: 1600 },
  { state: 'approval', ms: 1600 },
  { state: 'working', ms: 1400 },
  { state: 'done', ms: 1800 },
  { state: 'error', ms: 1600 },
  { state: 'stopped', ms: 1600 },
];

const TINT_OF: Record<NaiwaCharacter, NaiwaTint> = Object.fromEntries(Object.entries(NAIWA_TINT_CHARACTER).map(([tint, character]) => [character, tint])) as Record<NaiwaCharacter, NaiwaTint>;

/** 角色表：每个家人一张卡——×6 大图（看清每一格）、教程 64 / 身体 48 / 胶囊 32 / 头像 20 四档、名字与身份色。 */
function CharacterSheet() {
  return (
    <div className={'naiwa-gallery__sheet'} data-testid={'naiwa-sheet'}>
      {NAIWA_CHARACTERS.map(character => {
        const tint = TINT_OF[character];
        const name = NAIWA_CHARACTER_NAME[character];
        return (
          <figure key={character} className={'naiwa-gallery__char'} data-character={character}>
            <div className={'naiwa-gallery__char-big'} style={{ '--naiwa-tint': `var(--naiwa-tint-${tint})` } as CSSProperties}>
              <NaiwaPixel character={character} state={'idle'} lod={'full'} scale={6} />
            </div>
            <div className={'naiwa-gallery__char-sizes'}>
              {(['guide', 'body', 'composer', 'avatar'] as NaiwaSize[]).map(size => <NaiwaAgent key={size} state={'idle'} tint={tint} size={size} />)}
            </div>
            <figcaption>
              <strong>{name.zho}</strong> <span>{name.en}</span>
              <em>{name.note} · 身份色 <code>{tint}</code></em>
            </figcaption>
          </figure>
        );
      })}
      <div className={'naiwa-gallery__palette'} aria-label={'调色板'}>
        {Object.entries(NAIWA_PALETTE).map(([ink, hex]) => <span key={ink} title={hex}><i style={{ background: hex }} /><code>{ink === 'i' ? '身份色' : ink === 'd' ? '阴影' : hex}</code></span>)}
      </div>
    </div>
  );
}

/** 小尺寸可读性：20px（10 格头像档 ×2）与 32px（16 格 ×2）下几个最需要一眼认出的状态。 */
const LEGIBLE: NaiwaState[] = ['idle', 'thinking', 'working', 'asking', 'approval', 'done', 'error', 'queued', 'stopped'];
function Legibility({ character }: { character: NaiwaCharacter }) {
  const tint = TINT_OF[character];
  return (
    <div className={'naiwa-gallery__legible'} data-testid={'naiwa-legible'}>
      {(['avatar', 'composer'] as NaiwaSize[]).map(size => (
        <div key={size} className={'naiwa-gallery__legible-row'} data-size={size}>
          <span className={'naiwa-gallery__legible-label'}>{NAIWA_SIZE_PX[size]}px</span>
          {LEGIBLE.map(state => (
            <span key={state} className={'naiwa-gallery__legible-cell'}>
              <NaiwaAgent state={state} tint={tint} character={character} size={size} />
              <em>{naiwaLabel(state)}</em>
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

function TransitionDemo() {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => setIndex(current => (current + 1) % NAIWA_DEMO_SCRIPT.length), NAIWA_DEMO_SCRIPT[index].ms);
    return () => window.clearTimeout(timer);
  }, [index, playing]);
  const step = NAIWA_DEMO_SCRIPT[index];
  const shown = useNaiwaState(step.state);
  return (
    <div className={'naiwa-gallery__demo'} data-testid={'naiwa-demo'}>
      <div className={'naiwa-gallery__demo-stage'}>
        <NaiwaAgent state={shown} size={'guide'} progress={step.progress} label={naiwaLabel(shown)} />
      </div>
      <div className={'naiwa-gallery__demo-side'}>
        <strong className={'naiwa-gallery__demo-state'} data-testid={'naiwa-demo-state'}>{shown}</strong>
        <span>{naiwaLabel(shown)}{step.progress !== undefined ? ` · ${Math.round(step.progress * 100)}%` : ''}</span>
        <ol className={'naiwa-gallery__demo-steps'} aria-label={'过渡顺序'}>
          {NAIWA_DEMO_SCRIPT.map((item, i) => <li key={i} data-active={i === index ? '' : undefined}>{item.state}{item.progress !== undefined ? ` ${Math.round(item.progress * 100)}%` : ''}</li>)}
        </ol>
        <button type={'button'} className={'naiwa-gallery__btn'} onClick={() => setPlaying(value => !value)} aria-pressed={!playing}>
          {playing ? <Pause size={13} /> : <Play size={13} />}{playing ? '暂停' : '播放'}
        </button>
      </div>
    </div>
  );
}

// 迷你画布：三张节点 + 一个分组框（世界坐标），三个并发 Agent。
const MINI_NODES: NaiwaPresenceNode[] = [
  { id: 'n-script', type: 'text', metadata: { content: '设定 · 第一场' }, position: { x: 20, y: 90 }, width: 170, height: 150 },
  { id: 'group', type: 'subgraph', position: { x: 225, y: 50 }, width: 560, height: 230 },
  { id: 'n-a', type: 'image', metadata: { href: 'sample' }, position: { x: 245, y: 110 }, width: 120, height: 150 },
  { id: 'n-b', type: 'image', metadata: { href: 'sample' }, position: { x: 435, y: 110 }, width: 120, height: 150 },
  { id: 'n-c', type: 'image', metadata: { href: 'sample' }, position: { x: 645, y: 110 }, width: 120, height: 150 },
  // 空白视频节点：进度画成内部微光骨架，不画边框。
  { id: 'n-video', type: 'video', metadata: {}, position: { x: 830, y: 90 }, width: 190, height: 150 },
  { id: 'n-music', type: 'audio', metadata: { content: '配乐' }, position: { x: 1065, y: 130 }, width: 150, height: 110 },
];
const MINI_LABEL: Record<string, string> = { 'n-script': '② 剧本', 'n-a': '角色 · 阿蓁', 'n-b': '角色 · 老周', 'n-c': '角色 · 团子', 'n-video': '③ 开场镜头', 'n-music': '④ 配乐' };

/** 五个家人的脚本：返回下一步的等待时间。奶蛙是戴王冠的领队，先想、再把活一件件交给家人（白色点线交接），
 *  家人各自停在自己的节点上；奶兔后来也去「团子」那张卡帮忙，和奶猫排在同一条上沿（防重叠：往左排队、只有先到的出字）。 */
const CONCURRENT_SCRIPT: Array<(store: ReturnType<typeof useNaiwaPresenceStore.getState>) => number> = [
  store => {
    store.clear();
    store.upsert({ id: 'a', name: '奶蛙', tint: 'mint', leader: true, state: 'thinking', target: { nodeId: 'n-script' }, thought: ['先读剧本', '角色要三个', '分给家人'] });
    store.upsert({ id: 'b', name: '奶蛋', tint: 'sky', state: 'idle', target: { nodeId: 'group' }, bracket: true });
    store.upsert({ id: 'd', name: '奶猫', tint: 'peach', state: 'idle', target: { nodeId: 'n-c' } });
    store.upsert({ id: 'e', name: '奶鼠', tint: 'leaf', state: 'queued', target: { nodeId: 'n-music' } });
    store.upsert({ id: 'c', name: '奶兔', tint: 'violet', state: 'queued', target: { nodeId: 'n-video' } });
    return 2600;
  },
  store => { store.handoff('a', 'b'); store.patch('b', { state: 'working', caption: '奶蛋正在画角色…' }); return 1200; },
  store => { store.handoff('a', 'd'); store.patch('d', { state: 'working' }); return 1200; },
  store => { store.handoff('a', 'e'); store.patch('e', { state: 'listening' }); store.patch('a', { state: 'working', thought: undefined }); return 1400; },
  store => { store.moveTo('a', { nodeId: 'n-a' }, 'working'); store.handoff('a', 'c'); store.patch('c', { state: 'working' }); return 1600; },
  store => { store.patch('a', { state: 'placing' }); store.patch('d', { state: 'approval' }); return 1200; },
  store => { store.moveTo('c', { nodeId: 'n-c' }, 'working'); store.patch('b', { state: 'asking', caption: undefined }); store.patch('e', { state: 'thinking' }); return 1800; },
  store => { store.patch('b', { state: 'working', caption: '奶蛋正在画角色…' }); store.patch('d', { state: 'working' }); return 1400; },
  store => { store.patch('a', { state: 'done' }); store.patch('c', { state: 'error' }); store.patch('e', { state: 'working' }); return 1800; },
  store => { store.patch('b', { state: 'done', bracket: false }); store.patch('c', { state: 'stopped' }); store.patch('d', { state: 'done' }); store.moveTo('e', { nodeId: 'n-video' }, 'working'); return 2200; },
];

function ConcurrentCanvas() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const wait = CONCURRENT_SCRIPT[step](useNaiwaPresenceStore.getState());
    const timer = window.setTimeout(() => setStep(current => (current + 1) % CONCURRENT_SCRIPT.length), wait);
    return () => window.clearTimeout(timer);
  }, [step]);
  useEffect(() => () => useNaiwaPresenceStore.getState().clear(), []);
  const nodes = useMemo(() => MINI_NODES, []);
  return (
    <div className={'naiwa-gallery__canvas'} data-testid={'naiwa-canvas'}>
      <div className={'naiwa-gallery__world'}>
        {MINI_NODES.map(node => node.id === 'group'
          ? <div key={node.id} className={'naiwa-gallery__group'} style={{ left: node.position.x, top: node.position.y, width: node.width, height: node.height }}><span>① 角色设定</span></div>
          : <div key={node.id} className={'naiwa-gallery__node'} style={{ left: node.position.x, top: node.position.y, width: node.width, height: node.height }}><span>{MINI_LABEL[node.id]}</span></div>)}
        <NaiwaPresenceLayer nodes={nodes} zoom={1} />
      </div>
    </div>
  );
}


const TEAM_LEADER: NaiwaTeamMember = { id: 'lead', name: '奶蛙', tint: 'mint', character: 'naiwa', state: 'thinking', role: '领队 · 拆任务' };
const TEAM_MEMBERS: NaiwaTeamMember[] = [
  { id: 'dan', name: '奶蛋', tint: 'sky', state: 'working', role: '画角色', feeds: ['shu'] },
  { id: 'mao', name: '奶猫', tint: 'peach', state: 'approval', role: '写剧本', feeds: ['shu'] },
  { id: 'tu', name: '奶兔', tint: 'violet', state: 'working', role: '找配乐' },
];
const TEAM_NEXT: NaiwaTeamMember[] = [{ id: 'shu', name: '奶鼠', tint: 'leaf', state: 'queued', role: '剪开场' }];

function TeamSection() {
  return (
    <div className={'naiwa-gallery__team'} data-testid={'naiwa-team-demo'}>
      <div className={'naiwa-gallery__team-full'}>
        <NaiwaTeam leader={TEAM_LEADER} members={TEAM_MEMBERS} next={TEAM_NEXT} task={'开场 30 秒：角色 · 剧本 · 配乐'} />
      </div>
      <div className={'naiwa-gallery__team-side'}>
        <p className={'naiwa-gallery__note'}>侧栏会话组里的紧凑版（列表头像带 TapNow 侧栏记号：等你 = 虚线环 + ?，在做 = 实线弧，做完 / 排队 = 灰）</p>
        <div className={'naiwa-gallery__team-compact'}>
          <NaiwaTeam variant={'compact'} leader={{ ...TEAM_LEADER, state: 'working' }} members={TEAM_MEMBERS} next={TEAM_NEXT} />
        </div>
        <p className={'naiwa-gallery__note'}>空白画布上的待命小队（TapNow：几只一起浮在空画布中间，光着，没有环、没有投影）</p>
        <div className={'naiwa-gallery__team-idle'}>
          <NaiwaAgent state={'idle'} tint={'mint'} size={'composer'} leader />
          <NaiwaAgent state={'idle'} tint={'sky'} size={'composer'} />
          <NaiwaAgent state={'idle'} tint={'peach'} size={'composer'} />
          <NaiwaAgent state={'idle'} tint={'violet'} size={'composer'} />
        </div>
      </div>
    </div>
  );
}

function FamilyPicker({ value, onChange }: { value: NaiwaCharacter; onChange: (character: NaiwaCharacter) => void }) {
  return (
    <div className={'naiwa-gallery__picker'} role={'radiogroup'} aria-label={'选家人'}>
      {NAIWA_CHARACTERS.map(character => (
        <button key={character} type={'button'} role={'radio'} aria-checked={value === character} className={'naiwa-gallery__btn'} data-active={value === character ? '' : undefined} onClick={() => onChange(character)}>
          <NaiwaPixel character={character} state={'idle'} lod={'micro'} scale={2} />{NAIWA_CHARACTER_NAME[character].zho}
        </button>
      ))}
    </div>
  );
}

export function NaiwaGallery() {
  const [character, setCharacter] = useState<NaiwaCharacter>(() => {
    const hinted = new URLSearchParams(window.location.hash.split('?')[1] || '').get('character');
    return (NAIWA_CHARACTERS as readonly string[]).includes(hinted || '') ? (hinted as NaiwaCharacter) : 'naiwa';
  });
  return (
    <div className={'naiwa-gallery'} data-testid={'naiwa-gallery'}>
      <header className={'naiwa-gallery__head'}>
        <NaiwaAgent state={'idle'} size={'composer'} />
        <div>
          <h1>奶蛙动画系统 · 奶家人</h1>
          <p>大头 Q 版像素奶家人（Iris 原创手画）：六个角色、十二种状态、四档整数倍尺寸。没有外环：身份 = 家人 + 身上一小块身份色；状态 = 逐帧动作与姿势 + 旁边的小像素字形（… ? ! ✓ zZ）+ 文字。</p>
        </div>
      </header>

      <section className={'naiwa-gallery__section'} aria-labelledby={'naiwa-family'}>
        <h2 id={'naiwa-family'}>奶家人 · 角色表</h2>
        <CharacterSheet />
      </section>

      <section className={'naiwa-gallery__section'} aria-labelledby={'naiwa-states'}>
        <h2 id={'naiwa-states'}>状态 × 尺寸</h2>
        <FamilyPicker value={character} onChange={setCharacter} />
        <div className={'naiwa-gallery__table'} role={'table'}>
          <div className={'naiwa-gallery__row is-head'} role={'row'}>
            <span role={'columnheader'}>状态</span>
            {SIZES.map(size => <span key={size} role={'columnheader'}>{SIZE_NAME[size]} · {NAIWA_SIZE_PX[size]}px</span>)}
            <span role={'columnheader'}>动效</span>
          </div>
          {NAIWA_STATES.map(state => {
            const motion = NAIWA_MOTION[state];
            return (
              <div key={state} className={'naiwa-gallery__row'} role={'row'} data-testid={`naiwa-row-${state}`}>
                <span role={'cell'} className={'naiwa-gallery__name'}><strong>{state}</strong><em>{naiwaLabel(state)}</em></span>
                {SIZES.map(size => <span key={size} role={'cell'} className={'naiwa-gallery__cell'}><NaiwaAgent state={state} size={size} tint={TINT_OF[character]} character={character} progress={state === 'working' && size === 'guide' ? 0.62 : undefined} /></span>)}
                <span role={'cell'} className={'naiwa-gallery__meta'}>{KIND_NAME[motion.kind]} · {motion.durationMs}ms{motion.cue ? ` · 字形 ${motion.cue}` : ''} · {NAIWA_STRIPS[state].frames.length} 帧 × {NAIWA_STRIPS[state].frameMs}ms</span>
              </div>
            );
          })}
        </div>
      </section>

      <section className={'naiwa-gallery__section'} aria-labelledby={'naiwa-legible-h'}>
        <h2 id={'naiwa-legible-h'}>小尺寸可读性 · 20 / 32px</h2>
        <Legibility character={character} />
      </section>

      <section className={'naiwa-gallery__section'} aria-labelledby={'naiwa-team-h'}>
        <h2 id={'naiwa-team-h'}>团队 · 领队奶蛙 + 家人（多 Agent）</h2>
        <TeamSection />
      </section>

      <section className={'naiwa-gallery__section'} aria-labelledby={'naiwa-tints'}>
        <h2 id={'naiwa-tints'}>身份 = 家人 + 身份色小饰物（并行 Agent）</h2>
        <div className={'naiwa-gallery__tints'}>
          {NAIWA_TINTS.map(tint => (
            <span key={tint} className={'naiwa-gallery__tint'}>
              <NaiwaAgent state={'working'} tint={tint} size={'body'} />
              <code>{tint} · {NAIWA_CHARACTER_NAME[NAIWA_TINT_CHARACTER[tint]].zho}</code>
            </span>
          ))}
        </div>
      </section>

      <section className={'naiwa-gallery__section is-split'}>
        <div>
          <h2>状态过渡（自动循环）</h2>
          <TransitionDemo />
        </div>
        <div>
          <h2>对话里的工作胶囊</h2>
          <div className={'naiwa-gallery__pills'}>
            <AgentWorkingOrb state={'breathing'} label={'正在思考'} meta={'4s'} />
            <AgentWorkingOrb state={'searching'} label={'正在读取画布'} meta={'2 步 · 9s'} />
            <AgentWorkingOrb state={'listening'} naiwa={'asking'} label={'等你回答'} />
            <AgentWorkingOrb state={'listening'} naiwa={'approval'} label={'等你确认'} />
            <AgentWorkingOrb state={'breathing'} naiwa={'stopped'} label={'正在停止'} />
            <AgentWorkingOrb state={'working'} tint={'sky'} label={'奶蛙 B · 正在提交生成'} />
          </div>
        </div>
      </section>

      <section className={'naiwa-gallery__section'} aria-labelledby={'naiwa-canvas'}>
        <h2 id={'naiwa-canvas'}>画布在场 · 五个并发家人</h2>
        <p className={'naiwa-gallery__note'}>身体停在节点右上角、瞳孔看着它正在处理的节点；头顶一句思考（每 3s 换）、caption 处理中扫光；有内容的节点画蛇形描边，空白节点画内部微光；分组框四角角标；飞行 520ms 弹簧（蓄力 → 冲过头 → 回稳，瞳孔看目标、拉长 + 速度线）并留虚线轨迹，落地压扁一下；排队 = 睡着（zZ）。</p>
        <ConcurrentCanvas />
      </section>
    </div>
  );
}

export default NaiwaGallery;
