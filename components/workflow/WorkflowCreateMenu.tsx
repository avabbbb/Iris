import { ArrowUp, Code2, FileText, Image, Music2, Sparkles, Type, Upload, Video, X } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { handleMenuKeyDown } from '../../hooks/useListboxKeyboard';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { WorkflowNodeType, WorkflowPoint } from './types';

export interface WorkflowCreateMenuState {
  world: WorkflowPoint;
  anchor: WorkflowPoint;
  sourceId?: string;
  targetId?: string;
}

export type WorkflowCreateMenuChoice = WorkflowNodeType | 'upload';

/**
 * TapNow 「添加」面板：五行主选项（文本 T / 图片 I / 视频 V / 音频 A / 上传 U），按字母键直达；
 * 其后两行是 Iris 自己的节点（脚本 S / 代码动画 C）。问 Agent 是面板顶上的一行输入（↑ 进入）。
 */
export const WORKFLOW_CREATE_OPTIONS: ReadonlyArray<{ id: WorkflowCreateMenuChoice; key: string; title: string; titleEn: string; hint: string; hintEn: string; icon: typeof Type; secondary?: boolean }> = [
  { id: 'text', key: 'T', title: '文本', titleEn: 'Text', hint: '脚本、备注和说明，不参与生成', hintEn: 'Scripts, notes and briefs', icon: Type },
  { id: 'image', key: 'I', title: '图片', titleEn: 'Image', hint: '图片生成节点', hintEn: 'Image generation node', icon: Image },
  { id: 'video', key: 'V', title: '视频', titleEn: 'Video', hint: '视频生成节点', hintEn: 'Video generation node', icon: Video },
  { id: 'audio', key: 'A', title: '音频', titleEn: 'Audio', hint: '音频参考输入', hintEn: 'Audio reference input', icon: Music2 },
  { id: 'upload', key: 'U', title: '上传', titleEn: 'Upload', hint: '从本机选择图片 / 视频 / 音频', hintEn: 'Pick images, videos or audio', icon: Upload },
  { id: 'script', key: 'S', title: '脚本', titleEn: 'Script', hint: '剧本拆解、分镜编排和批量生成', hintEn: 'Break down scripts, plan shots', icon: FileText, secondary: true },
  { id: 'plugin:code-project', key: 'C', title: '代码动画', titleEn: 'Code Motion', hint: '沙箱 HTML/JS 动效，可逐帧预览', hintEn: 'Sandboxed HTML/JS motion', icon: Code2, secondary: true },
];


const MENU_WIDTH = 216;
const MENU_EDGE = 8;

export function WorkflowCreateMenu({ state, onCreate, onUpload, onClose, onAskAgent, language = 'zho' }: {
  state: WorkflowCreateMenuState;
  onCreate: (type: WorkflowNodeType) => void;
  /** 「上传 U」：打开文件选择，选中的文件落在双击位置。没接线时这一行不出现。 */
  onUpload?: () => void;
  onClose: () => void;
  /** 「问 Agent」：面板顶上一行输入；回车 = 在双击位置建会话卡并发送。 */
  onAskAgent?: (text: string) => void;
  language?: 'en' | 'zho';
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const askRef = useRef<HTMLTextAreaElement>(null);
  const en = language === 'en';
  const reduceMotion = useReducedMotion();
  const [askText, setAskText] = useState('');
  const [box, setBox] = useState<{ left: number; top: number }>({ left: state.anchor.x, top: state.anchor.y });
  const fromNode = Boolean(state.sourceId || state.targetId);
  const options = WORKFLOW_CREATE_OPTIONS.filter(option => (option.id === 'upload' ? Boolean(onUpload) && !fromNode : true));

  // 面板贴着双击点出现，碰到画布边缘就往里收，永远不出屏。
  useLayoutEffect(() => {
    const el = rootRef.current;
    const parent = el?.offsetParent as HTMLElement | null;
    if (!el || !parent) return;
    const place = () => setBox({
      left: Math.max(MENU_EDGE, Math.min(state.anchor.x, parent.clientWidth - el.offsetWidth - MENU_EDGE)),
      top: Math.max(MENU_EDGE, Math.min(state.anchor.y, parent.clientHeight - el.offsetHeight - MENU_EDGE)),
    });
    place();
    const observer = new ResizeObserver(place);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [state.anchor.x, state.anchor.y]);

  // 打开时焦点在第一行，字母键直接生效（TapNow：双击 → T 就是一个文本节点）。
  useEffect(() => {
    listRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, []);

  const choose = (id: WorkflowCreateMenuChoice) => {
    if (id === 'upload') { onUpload?.(); return; }
    onCreate(id);
  };

  const handleAskKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') { event.preventDefault(); onClose(); return; }
    if (event.key === 'ArrowDown' && !askText.includes('\n')) {
      event.preventDefault();
      listRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (askText.trim()) onAskAgent?.(askText.trim());
    }
  };

  const typeahead = useRef({ text: '', at: 0 });
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.target instanceof HTMLTextAreaElement) return;
    const items = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') || []);
    const focusedIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowUp' && focusedIndex === 0 && askRef.current) { event.preventDefault(); askRef.current.focus(); return; }
    if (!event.metaKey && !event.ctrlKey && !event.altKey && event.key.length === 1) {
      const hit = options.find(option => option.key === event.key.toUpperCase());
      if (hit) { event.preventDefault(); event.stopPropagation(); choose(hit.id); return; }
    }
    if (rootRef.current && handleMenuKeyDown(rootRef.current, event, { onClose, typeahead: typeahead.current })) return;
    if ((event.key === 'Enter' || event.key === ' ') && focusedIndex >= 0 && !event.nativeEvent.isComposing) {
      event.preventDefault();
      items[focusedIndex].click();
    }
  };

  const rowMotion = (index: number) => ({
    initial: { opacity: 0, y: reduceMotion ? 0 : 3 },
    animate: { opacity: 1, y: 0 },
    transition: reduceMotion ? { duration: 0 } : { duration: 0.18, ease: [0.22, 1, 0.36, 1] as const, delay: 0.015 * index },
  });

  return (
    <motion.div
      ref={rootRef}
      role="menu"
      aria-label={en ? 'Add' : '添加'}
      data-workflow-overlay
      data-workflow-create-menu
      data-testid="workflow-create-menu"
      className="workflow-create-menu workflow-create-menu--tn"
      style={{ position: 'absolute', left: box.left, top: box.top, width: MENU_WIDTH }}
      initial={{ opacity: 0, y: reduceMotion ? 0 : -4, scale: reduceMotion ? 1 : 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: reduceMotion ? 0 : -4 }}
      transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      onPointerDown={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onKeyDown={handleKeyDown}
    >
      {onAskAgent && (
        <div className="workflow-create-menu__ask" data-testid="workflow-create-menu-ask">
          <Sparkles size={14} aria-hidden="true" />
          <textarea
            ref={askRef}
            rows={1}
            className="workflow-create-menu__ask-input"
            aria-label={en ? 'Ask Agent' : '问 Agent'}
            placeholder={en ? 'Ask Agent…' : '问 Agent…'}
            value={askText}
            onChange={event => setAskText(event.target.value)}
            onKeyDown={handleAskKeyDown}
          />
          <button type="button" className="workflow-create-menu__ask-send" aria-label={en ? 'Send to Agent' : '发送给 Agent'} disabled={!askText.trim()} onClick={() => { if (askText.trim()) onAskAgent(askText.trim()); }}><ArrowUp size={13} /></button>
        </div>
      )}
      <div className="workflow-create-menu__heading">
        <span aria-hidden="true">{fromNode ? (state.sourceId ? (en ? 'Generate from this node' : '引用该节点生成') : (en ? 'Create upstream' : '创建上游')) : (en ? 'Add' : '添加')}</span>
        <button type="button" className="workflow-create-menu__close" aria-label={en ? 'Close add panel' : '关闭添加面板'} onClick={onClose}><X size={12} /></button>
      </div>
      <div ref={listRef} className="workflow-create-menu__list">
        {options.map((option, index) => {
          const Icon = option.icon;
          const divider = option.secondary && !options[index - 1]?.secondary;
          return (
            <div key={option.id} className="workflow-create-menu__row-wrap">
              {divider && <div className="workflow-create-menu__divider" role="separator" />}
              <motion.button
                type="button"
                role="menuitem"
                className={'workflow-create-menu__item' + (option.secondary ? ' is-secondary' : '')}
                data-type={option.id}
                aria-keyshortcuts={option.key}
                title={en ? option.hintEn : option.hint}
                onClick={() => choose(option.id)}
                onPointerEnter={event => event.currentTarget.focus({ preventScroll: true })}
                {...rowMotion(index)}
              >
                <span className="workflow-create-menu__glyph" aria-hidden="true"><Icon size={15} /></span>
                <span className="workflow-create-menu__item-title">{en ? option.titleEn : option.title}</span>
                <kbd className="workflow-create-menu__key">{option.key}</kbd>
              </motion.button>
            </div>
          );
        })}
      </div>
    </motion.div>
  );
}
