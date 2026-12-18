import { ArrowUp, Image, MousePointer2, Music2, Type, Video } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { useEffect, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { WorkflowNodeType } from './types';

/**
 * 空画布（2026-12-18，参考 LibTV 的空画布结构，文案 / 图标都是 Iris 自己的）：
 * 没有面板框，居中三层——一行淡字「双击画布 ↖ 创建节点」；四张玻璃卡直接建节点（文本 / 图片 / 视频 / 音频，
 * 都是添加面板里已有的节点类型）；一个细长输入框，写一句话交给右侧 Iris Agent（同一个面板、同一条发送路径）。
 * 外层不吃指针：卡片和输入框以外的地方双击照常是画布的双击。
 */

export const EMPTY_CANVAS_CARDS: ReadonlyArray<{ type: WorkflowNodeType; zho: string; en: string; icon: typeof Type }> = [
  { type: 'text', zho: '写文本', en: 'Write text', icon: Type },
  { type: 'image', zho: '生成图片', en: 'Generate image', icon: Image },
  { type: 'video', zho: '生成视频', en: 'Generate video', icon: Video },
  { type: 'audio', zho: '添加音频', en: 'Add audio', icon: Music2 },
];

/** 输入框占位里轮换的例子（获得焦点或开始输入就停）。 */
export const EMPTY_CANVAS_EXAMPLES = {
  zho: ['给奶蛙做一个扁平 LOGO', '做一张雨夜霓虹街景海报', '把一段旁白拆成 6 个分镜'],
  en: ['a flat logo for Naiwa the frog', 'a rainy neon street poster', 'six storyboard shots from a voiceover'],
} as const;
export const EMPTY_CANVAS_EXAMPLE_INTERVAL_MS = 3600;

/** 指针位置写进 --mx / --my，卡片上的光斑跟着走（减弱动效时 CSS 不画光斑）。 */
function trackSheen(event: ReactPointerEvent<HTMLElement>) {
  const card = event.currentTarget;
  const rect = card.getBoundingClientRect();
  card.style.setProperty('--mx', `${event.clientX - rect.left}px`);
  card.style.setProperty('--my', `${event.clientY - rect.top}px`);
}

export function WorkflowCanvasEmpty({ language, onAddNode, onAsk, onOpenSample }: {
  language: 'en' | 'zho';
  onAddNode: (type: WorkflowNodeType) => void;
  /** 把这句话交给 Iris Agent 面板（打开面板，走面板自己的发送）。 */
  onAsk: (text: string) => void;
  onOpenSample: () => void;
}) {
  const zh = language === 'zho';
  const reduceMotion = useReducedMotion();
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const [exampleIndex, setExampleIndex] = useState(0);
  const examples = zh ? EMPTY_CANVAS_EXAMPLES.zho : EMPTY_CANVAS_EXAMPLES.en;
  const rotating = !reduceMotion && !focused && !value;

  useEffect(() => {
    if (!rotating) return;
    const timer = setInterval(() => setExampleIndex(index => (index + 1) % examples.length), EMPTY_CANVAS_EXAMPLE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [rotating, examples.length]);

  const submit = () => {
    const text = value.trim();
    if (!text) return;
    onAsk(text);
    setValue('');
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };
  const example = examples[exampleIndex % examples.length];
  const lead = zh ? '描述你想做的，例如：' : 'Describe what to make, e.g. ';
  const askLabel = zh ? '描述你想做的，交给 Iris Agent' : 'Describe what to make for the Iris Agent';
  const sendLabel = zh ? '发给 Agent' : 'Send to Agent';

  return (
    <div className="workflow-canvas-empty" data-testid="workflow-canvas-empty">
      <p className="workflow-canvas-empty__lead">
        {zh ? '双击画布' : 'Double-click the canvas'}
        <MousePointer2 size={13} aria-hidden="true" className="workflow-canvas-empty__pointer" />
        {zh ? '创建节点，或把图片、视频拖进来' : 'to add a node, or drop images and videos here'}
      </p>
      <div className="workflow-canvas-empty__cards" data-workflow-overlay onPointerDown={event => event.stopPropagation()}>
        {EMPTY_CANVAS_CARDS.map(card => {
          const Icon = card.icon;
          return (
            <button
              key={card.type}
              type="button"
              className="workflow-canvas-empty__card"
              data-testid={`workflow-empty-card-${card.type}`}
              onPointerMove={trackSheen}
              onPointerEnter={trackSheen}
              onClick={() => onAddNode(card.type)}
            >
              <Icon size={20} strokeWidth={1.6} aria-hidden="true" />
              <span>{zh ? card.zho : card.en}</span>
            </button>
          );
        })}
      </div>
      <form
        className="workflow-canvas-empty__ask"
        data-workflow-overlay
        data-testid="workflow-empty-ask"
        onPointerDown={event => event.stopPropagation()}
        onSubmit={event => { event.preventDefault(); submit(); }}
      >
        <img className="workflow-canvas-empty__logo" src={`${import.meta.env.BASE_URL}favicon.png`} alt="" aria-hidden="true" draggable={false} />
        <span className="workflow-canvas-empty__field">
          <input
            type="text"
            value={value}
            aria-label={askLabel}
            data-testid="workflow-empty-ask-input"
            onChange={event => setValue(event.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={onKeyDown}
          />
          {!value && (
            <span className="workflow-canvas-empty__placeholder" aria-hidden="true" data-testid="workflow-empty-ask-placeholder">
              <span className="workflow-canvas-empty__placeholder-lead">{lead}</span><span key={example} className={`workflow-canvas-empty__placeholder-example${rotating ? ' is-rotating' : ''}`}>{example}</span>
            </span>
          )}
        </span>
        <button type="submit" className="workflow-canvas-empty__send" aria-label={sendLabel} data-tip={sendLabel} disabled={!value.trim()}>
          <ArrowUp size={14} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </form>
      <button type="button" className="workflow-canvas-empty__sample" data-workflow-overlay data-testid="workflow-open-sample" onPointerDown={event => event.stopPropagation()} onClick={onOpenSample}>
        {zh ? '或打开示例画布，无需 Key' : 'Or open the sample canvas — no key needed'}
      </button>
    </div>
  );
}
