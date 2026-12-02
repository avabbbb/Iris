// #/naiwa：奶蛙动画系统的预览页（像 storybook，不在产品导航里）。展示每个状态 × 四档尺寸、六个身份色、
// 自动循环的状态过渡、真实的对话工作胶囊，以及迷你画布上三个并发 Agent 的在场（身体 / caption / 蛇形描边 / 分组角标）。
// 全部用产品里同一套组件（NaiwaAgent / AgentWorkingOrb / NaiwaPresenceLayer / useNaiwaPresenceStore），不另画一份。
import { Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNaiwaPresenceStore } from '../../stores/useNaiwaPresenceStore';
import { AgentWorkingOrb } from '../agent/AgentWorkingOrb';
import { NaiwaAgent, useNaiwaState } from './NaiwaAgent';
import { NaiwaPresenceLayer, type NaiwaPresenceNode } from './NaiwaPresenceLayer';
import { NAIWA_MOTION, NAIWA_SIZE_PX, NAIWA_STATES, NAIWA_TINTS, naiwaLabel, type NaiwaSize, type NaiwaState } from './naiwaAgentModel';
import '../../styles/naiwaGallery.css';

const SIZES: NaiwaSize[] = ['avatar', 'composer', 'body', 'guide'];
const SIZE_NAME: Record<NaiwaSize, string> = { avatar: '侧栏头像', composer: '对话胶囊', body: '画布身体', guide: '教程气泡' };
const RING_NAME: Record<string, string> = { faint: '细环', dim: '暗环（睡着）', ripple: '涟漪', orbit: '慢转短弧', dash: 'dash 绕环跑', held: 'dash 停住', flash: '整圈闪一下', close: '收拢成整圈', broken: '断成虚线', ghost: '灰虚线' };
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
  { id: 'n-script', type: 'text', metadata: { content: '设定 · 第一场' }, position: { x: 40, y: 90 }, width: 220, height: 150 },
  { id: 'group', type: 'subgraph', position: { x: 320, y: 50 }, width: 440, height: 230 },
  { id: 'n-a', type: 'image', metadata: { href: 'sample' }, position: { x: 350, y: 110 }, width: 120, height: 150 },
  { id: 'n-b', type: 'image', metadata: { href: 'sample' }, position: { x: 490, y: 110 }, width: 120, height: 150 },
  { id: 'n-c', type: 'image', metadata: { href: 'sample' }, position: { x: 630, y: 110 }, width: 120, height: 150 },
  // 空白视频节点：进度画成内部微光骨架，不画边框。
  { id: 'n-video', type: 'video', metadata: {}, position: { x: 820, y: 90 }, width: 260, height: 150 },
];
const MINI_LABEL: Record<string, string> = { 'n-script': '② 剧本', 'n-a': '角色 · 阿蓁', 'n-b': '角色 · 老周', 'n-c': '角色 · 团子', 'n-video': '③ 开场镜头' };

/** 三个 Agent 的脚本：返回下一步的等待时间。 */
const CONCURRENT_SCRIPT: Array<(store: ReturnType<typeof useNaiwaPresenceStore.getState>) => number> = [
  store => {
    store.clear();
    store.upsert({ id: 'a', name: '奶蛙', tint: 'mint', state: 'thinking', target: { nodeId: 'n-script' }, thought: ['先读剧本', '角色要三个', '阿蓁穿黄雨衣'] });
    store.upsert({ id: 'b', name: '奶蛙 B', tint: 'sky', state: 'working', target: { nodeId: 'group' }, bracket: true, caption: '奶蛙 B 正在画角色…' });
    store.upsert({ id: 'c', name: '奶蛙 C', tint: 'violet', state: 'queued', target: { nodeId: 'n-video' } });
    return 3400;
  },
  store => { store.patch('a', { state: 'working' }); store.patch('c', { state: 'working' }); return 1800; },
  store => { store.moveTo('a', { nodeId: 'n-a' }, 'working'); return 2000; },
  store => { store.patch('a', { state: 'placing' }); return 900; },
  store => { store.moveTo('a', { nodeId: 'n-b' }, 'working'); store.patch('c', { state: 'approval', caption: undefined }); return 1600; },
  store => { store.patch('b', { state: 'asking', caption: undefined }); return 1600; },
  store => { store.patch('b', { state: 'working', caption: '奶蛙 B 正在画角色…' }); store.patch('c', { state: 'working' }); return 1400; },
  store => { store.patch('a', { state: 'done' }); store.patch('c', { state: 'error' }); return 1800; },
  store => { store.patch('b', { state: 'done', bracket: false }); store.patch('c', { state: 'stopped' }); return 1800; },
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

export function NaiwaGallery() {
  return (
    <div className={'naiwa-gallery'} data-testid={'naiwa-gallery'}>
      <header className={'naiwa-gallery__head'}>
        <img src={import.meta.env.BASE_URL + 'favicon.png'} alt={''} width={28} height={28} />
        <div>
          <h1>奶蛙动画系统</h1>
          <p>一只奶蛙、十二种状态、四档尺寸、六个身份色环。身份 = 环的颜色；状态 = 环 + 脸 + 徽标 + 文字。</p>
        </div>
      </header>

      <section className={'naiwa-gallery__section'} aria-labelledby={'naiwa-states'}>
        <h2 id={'naiwa-states'}>状态 × 尺寸</h2>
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
                {SIZES.map(size => <span key={size} role={'cell'} className={'naiwa-gallery__cell'}><NaiwaAgent state={state} size={size} progress={state === 'working' && size === 'guide' ? 0.62 : undefined} /></span>)}
                <span role={'cell'} className={'naiwa-gallery__meta'}>{KIND_NAME[motion.kind]} · {motion.durationMs}ms · {RING_NAME[motion.ring]}{motion.badge ? ` · 徽标 ${motion.badge}` : ''}</span>
              </div>
            );
          })}
        </div>
      </section>

      <section className={'naiwa-gallery__section'} aria-labelledby={'naiwa-tints'}>
        <h2 id={'naiwa-tints'}>身份色环（并行 Agent）</h2>
        <div className={'naiwa-gallery__tints'}>
          {NAIWA_TINTS.map(tint => (
            <span key={tint} className={'naiwa-gallery__tint'}>
              <NaiwaAgent state={'working'} tint={tint} size={'body'} />
              <code>{tint}</code>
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
        <h2 id={'naiwa-canvas'}>画布在场 · 三个并发 Agent</h2>
        <p className={'naiwa-gallery__note'}>身体停在节点右上角、头顶一句思考（每 3s 换）、caption 处理中扫光；有内容的节点画蛇形描边（从奶蛙所在角跑向对角），空白节点画内部微光；分组框四角角标；飞行 640ms 缓入缓出并留虚线轨迹；排队 = 睡着。</p>
        <ConcurrentCanvas />
      </section>
    </div>
  );
}

export default NaiwaGallery;
