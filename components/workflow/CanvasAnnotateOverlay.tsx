// TapNow 风格画布圈画（对标 tapnow p03 圈画 + 「这里要改成什么？」）：
// 1. 进入圈画模式后，在画布任意位置画一圈或点一下；松手在笔触左上角打上白底编号 ①②③…（每一笔一个编号，可以画很多处）；
// 2. 圈在节点上 → 笔触旁「这里要改成什么？」输入框，删除 / 确认；
//    圈在空白画布上 → 不直接执行，弹出多选澄清卡「这里要做什么？」（新建图片 / 写段文字 / 放段视频 / 其他），选了才算一处标注；
// 3. 纯函数计算命中的节点与归一化区域 { x, y, w, h }（空白处只带世界坐标）；
// 4. 底部「说几句，或者直接发送」+「发送给 Agent」把全部已确认的标注（编号 + 节点 + 区域 + 指令）一次交给 Agent（canvasAnnotationPrompt）。

import { ArrowUp, Brush, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { WorkflowNode, WorkflowPoint, WorkflowReferenceRegion, WorkflowViewport } from './types';

/** 一处已确认的圈画标注（编号从 1 开始，按画的先后）。 */
export interface CanvasAnnotationMark {
  index: number;
  instruction: string;
  worldPoint: WorkflowPoint;
  hitNode: WorkflowNode | null;
  region?: WorkflowReferenceRegion;
}

/** 发送给 Agent 的一批标注 + 底部那句补充（可空）。 */
export interface CanvasAnnotationSubmitPayload {
  marks: CanvasAnnotationMark[];
  note: string;
}

const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳'];
/** 编号字形：①…⑳，之后写 (21)。 */
export const circledNumber = (n: number) => CIRCLED[n - 1] || `(${n})`;

/** 空白画布澄清卡的选项（TapNow：圈在空白处不直接执行，先问要做什么）。 */
export const BLANK_CANVAS_CHOICES: ReadonlyArray<{ id: 'image' | 'text' | 'video'; zho: string; en: string }> = [
  { id: 'image', zho: '在这里新建一张图片', en: 'Make a new image here' },
  { id: 'text', zho: '在这里写一段文字', en: 'Write some text here' },
  { id: 'video', zho: '在这里放一段视频', en: 'Put a video here' },
];

/** 全部标注 → 发给 Agent 的一段话：每处一行「① 「节点」区域 (x%,y% w%×h%)：指令」，空白处写画布坐标；最后是补充。 */
export function canvasAnnotationPrompt(marks: readonly CanvasAnnotationMark[], note = '', language: 'en' | 'zho' = 'zho'): string {
  const en = language === 'en';
  const pct = (value: number) => `${Math.round(value * 100)}%`;
  const lines = marks.map(mark => {
    const where = mark.hitNode
      ? `「${mark.hitNode.title || (en ? 'Untitled' : '未命名节点')}」${mark.region ? (en ? ' region ' : ' 区域 ') + `(${pct(mark.region.x)},${pct(mark.region.y)} ${pct(mark.region.w)}×${pct(mark.region.h)})` : ''}`
      : (en ? 'blank canvas ' : '空白画布 ') + `(${Math.round(mark.worldPoint.x)}, ${Math.round(mark.worldPoint.y)})`;
    return `${circledNumber(mark.index)} ${where}${en ? ': ' : '：'}${mark.instruction}`;
  });
  const extra = note.trim();
  return [en ? '[Canvas marks]' : '[圈画标注]', ...lines, ...(extra ? [(en ? 'Also: ' : '补充：') + extra] : [])].join('\n');
}

interface ScreenPoint {
  x: number;
  y: number;
}

/** 纯函数：将屏幕笔触包围盒映射回画布世界坐标，并检测命中的顶层可见节点与归一化局部区域。 */
export function resolveCanvasAnnotationHit(input: {
  points: readonly ScreenPoint[];
  viewport: WorkflowViewport;
  nodes: readonly WorkflowNode[];
}): {
  screenBox: { left: number; top: number; width: number; height: number };
  worldPoint: WorkflowPoint;
  hitNode: WorkflowNode | null;
  region?: WorkflowReferenceRegion;
} {
  const xs = input.points.map(p => p.x);
  const ys = input.points.map(p => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const screenBox = {
    left: minX,
    top: minY,
    width: Math.max(24, maxX - minX),
    height: Math.max(24, maxY - minY),
  };

  const k = input.viewport.k || 1;
  const worldLeft = (minX - input.viewport.x) / k;
  const worldRight = (Math.max(maxX, minX + 12) - input.viewport.x) / k;
  const worldTop = (minY - input.viewport.y) / k;
  const worldBottom = (Math.max(maxY, minY + 12) - input.viewport.y) / k;
  const worldPoint = { x: (worldLeft + worldRight) / 2, y: (worldTop + worldBottom) / 2 };

  // 倒序查找最上层命中的非分组可见节点
  let hitNode: WorkflowNode | null = null;
  for (let i = input.nodes.length - 1; i >= 0; i -= 1) {
    const node = input.nodes[i];
    if (node.isVisible === false || node.type === 'subgraph') continue;
    const nRight = node.position.x + node.width;
    const nBottom = node.position.y + node.height;
    const overlaps = worldLeft <= nRight && worldRight >= node.position.x && worldTop <= nBottom && worldBottom >= node.position.y;
    if (overlaps) {
      hitNode = node;
      break;
    }
  }

  if (!hitNode || hitNode.width <= 0 || hitNode.height <= 0) {
    return { screenBox, worldPoint, hitNode: null };
  }

  const rx0 = Math.max(0, Math.min(1, (worldLeft - hitNode.position.x) / hitNode.width));
  const ry0 = Math.max(0, Math.min(1, (worldTop - hitNode.position.y) / hitNode.height));
  const rx1 = Math.max(0, Math.min(1, (worldRight - hitNode.position.x) / hitNode.width));
  const ry1 = Math.max(0, Math.min(1, (worldBottom - hitNode.position.y) / hitNode.height));
  const region: WorkflowReferenceRegion = {
    x: Number(rx0.toFixed(4)),
    y: Number(ry0.toFixed(4)),
    w: Number(Math.max(0.05, rx1 - rx0).toFixed(4)),
    h: Number(Math.max(0.05, ry1 - ry0).toFixed(4)),
  };

  return { screenBox, worldPoint, hitNode, region };
}

export interface CanvasAnnotateOverlayProps {
  active: boolean;
  viewport: WorkflowViewport;
  nodes: readonly WorkflowNode[];
  language?: 'en' | 'zho';
  onClose: () => void;
  onSubmit: (payload: CanvasAnnotationSubmitPayload) => void;
}

type HitResult = ReturnType<typeof resolveCanvasAnnotationHit>;
interface DraftMark { index: number; points: ScreenPoint[]; hit: HitResult | null; instruction: string; choice?: string }
interface PlacedMark extends DraftMark { hit: HitResult }

const strokePath = (points: readonly ScreenPoint[]) => points.length > 1
  ? `M ${points.map(p => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L ')}`
  : points.length === 1
    ? `M ${points[0].x - 18} ${points[0].y} a 18 18 0 1 0 36 0 a 18 18 0 1 0 -36 0`
    : '';

export function CanvasAnnotateOverlay({
  active,
  viewport,
  nodes,
  language = 'zho',
  onClose,
  onSubmit,
}: CanvasAnnotateOverlayProps) {
  const en = language === 'en';
  const layerRef = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState(false);
  const [marks, setMarks] = useState<PlacedMark[]>([]);
  const [draft, setDraft] = useState<DraftMark | null>(null);
  const [note, setNote] = useState('');
  const draftOpen = useRef(false);
  draftOpen.current = Boolean(draft);

  useEffect(() => {
    if (!active) {
      setDrawing(false);
      setMarks([]);
      setDraft(null);
      setNote('');
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      // 先收掉正在写的那一处，再退出圈画。
      if (draftOpen.current) setDraft(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active, onClose]);

  const draftHit = useMemo(() => {
    if (!draft || !draft.points.length || drawing) return null;
    return resolveCanvasAnnotationHit({ points: draft.points, viewport, nodes });
  }, [draft, drawing, nodes, viewport]);

  if (!active) return null;

  const toLocal = (event: React.PointerEvent<HTMLDivElement>): ScreenPoint => {
    const rect = layerRef.current?.getBoundingClientRect();
    return { x: event.clientX - (rect?.left || 0), y: event.clientY - (rect?.top || 0) };
  };

  const rootW = layerRef.current?.clientWidth || 1000;
  const rootH = layerRef.current?.clientHeight || 700;
  // 卡片不压住底部的圈画提示条（bottom 70 + 高约 36）：按卡片的大致高度往上夹（空白处的澄清卡更高）。
  const bubbleAt = (hit: HitResult) => ({
    left: Math.max(12, Math.min(hit.screenBox.left + 30, rootW - 316)),
    top: Math.max(12, Math.min(hit.screenBox.top - 10, rootH - 116 - (hit.hitNode ? 140 : 236))),
  });

  const confirmDraft = () => {
    if (!draft || !draftHit) return;
    const blank = !draftHit.hitNode;
    const choice = blank ? BLANK_CANVAS_CHOICES.find(item => item.id === draft.choice) : undefined;
    const instruction = blank
      ? (draft.choice === 'other' ? draft.instruction.trim() : choice ? (en ? choice.en : choice.zho) : '')
      : draft.instruction.trim();
    if (!instruction) return;
    setMarks(current => [...current, { ...draft, hit: draftHit, instruction }]);
    setDraft(null);
  };

  const editMark = (index: number) => {
    const mark = marks.find(item => item.index === index);
    if (!mark) return;
    setMarks(current => current.filter(item => item.index !== index));
    setDraft({ index: mark.index, points: mark.points, hit: null, instruction: mark.instruction, choice: mark.hit.hitNode ? undefined : (BLANK_CANVAS_CHOICES.find(item => (en ? item.en : item.zho) === mark.instruction)?.id || 'other') });
  };

  const send = () => {
    if (!marks.length) return;
    const ordered = [...marks].sort((a, b) => a.index - b.index);
    onSubmit({
      marks: ordered.map(mark => ({ index: mark.index, instruction: mark.instruction, worldPoint: mark.hit.worldPoint, hitNode: mark.hit.hitNode, region: mark.hit.region })),
      note: note.trim(),
    });
    setMarks([]);
    setDraft(null);
    setNote('');
    onClose();
  };

  const nextIndex = () => Math.max(0, ...marks.map(mark => mark.index), ...(draft ? [draft.index] : [])) + 1;
  const blankDraft = Boolean(draftHit && !draftHit.hitNode);
  const draftReady = draftHit
    ? (blankDraft ? (draft?.choice === 'other' ? Boolean(draft.instruction.trim()) : Boolean(draft?.choice)) : Boolean(draft?.instruction.trim()))
    : false;
  const pinAt = (hit: HitResult) => ({ left: Math.max(4, hit.screenBox.left - 12), top: Math.max(4, hit.screenBox.top - 12) });

  return (
    <div
      ref={layerRef}
      className="tn-annotate-overlay"
      data-workflow-overlay
      data-testid="canvas-annotate-overlay"
      role="region"
      aria-label={en ? 'Canvas annotation mode' : '画布圈画标注模式'}
      onPointerDown={event => {
        if ((event.target as HTMLElement).closest('[data-annotate-ui]')) return;
        event.stopPropagation();
        event.preventDefault();
        (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
        const pt = toLocal(event);
        setDrawing(true);
        // 没写完的那一处直接换成新的一笔（编号沿用）。
        setDraft(current => ({ index: current ? current.index : nextIndex(), points: [pt], hit: null, instruction: '' }));
      }}
      onPointerMove={event => {
        if (!drawing) return;
        event.stopPropagation();
        const pt = toLocal(event);
        setDraft(current => {
          if (!current) return current;
          const last = current.points[current.points.length - 1];
          if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 3) return current;
          return { ...current, points: [...current.points, pt] };
        });
      }}
      onPointerUp={event => {
        if (!drawing) return;
        event.stopPropagation();
        setDrawing(false);
      }}
    >
      <svg className="tn-annotate-overlay__svg" aria-hidden="true">
        {marks.map(mark => <path key={mark.index} className="tn-annotate-overlay__stroke" data-placed="" d={strokePath(mark.points)} />)}
        {draft && draft.points.length > 0 && <path className="tn-annotate-overlay__stroke" d={strokePath(draft.points)} />}
      </svg>

      {marks.map(mark => (
        <button
          key={mark.index}
          type="button"
          className="tn-annotate-pin"
          data-annotate-ui
          data-testid={`canvas-annotate-pin-${mark.index}`}
          aria-label={(en ? `Mark ${mark.index}: ` : `标注 ${mark.index}：`) + mark.instruction}
          title={mark.instruction}
          style={pinAt(mark.hit)}
          onPointerDown={event => event.stopPropagation()}
          onClick={() => editMark(mark.index)}
        >
          {mark.index}
        </button>
      ))}

      {draft && draftHit && (
        <>
          <div className="tn-annotate-pin" data-draft="" data-testid={`canvas-annotate-pin-${draft.index}`} style={pinAt(draftHit)} aria-hidden="true">{draft.index}</div>
          <div
            className="tn-annotate-bubble"
            data-annotate-ui
            data-testid={blankDraft ? 'canvas-annotate-clarify' : 'canvas-annotate-bubble'}
            role="group"
            aria-label={blankDraft ? (en ? 'What should go here?' : '这里要做什么？') : (en ? 'What should change here?' : '这里要改成什么？')}
            style={bubbleAt(draftHit)}
            onPointerDown={event => event.stopPropagation()}
          >
            <div className="tn-annotate-bubble__target">
              <b>{circledNumber(draft.index)}</b>
              <span>{blankDraft
                ? (en ? 'Blank canvas — what should go here?' : '圈在了空白处 · 这里要做什么？')
                : (en ? `What should change in “${draftHit.hitNode!.title}”?` : `「${draftHit.hitNode!.title}」这里要改成什么？`)}</span>
            </div>
            {blankDraft ? (
              <div className="tn-annotate-choices" role="radiogroup" aria-label={en ? 'What should go here?' : '这里要做什么？'}>
                {BLANK_CANVAS_CHOICES.map((choice, i) => (
                  <button key={choice.id} type="button" role="radio" aria-checked={draft.choice === choice.id} className="tn-annotate-choice" onClick={() => setDraft(current => current && { ...current, choice: choice.id })}>
                    <span className="tn-annotate-choice__n">{i + 1}</span>{en ? choice.en : choice.zho}
                  </button>
                ))}
                <label className="tn-annotate-choice tn-annotate-choice--other" data-checked={draft.choice === 'other' ? '' : undefined}>
                  <span className="tn-annotate-choice__n">{BLANK_CANVAS_CHOICES.length + 1}</span>
                  <input
                    value={draft.choice === 'other' ? draft.instruction : ''}
                    placeholder={en ? 'Other: write your idea' : '其他：直接写你的想法'}
                    aria-label={en ? 'Other idea' : '其他想法'}
                    onFocus={() => setDraft(current => current && { ...current, choice: 'other' })}
                    onChange={event => { const value = event.target.value; setDraft(current => current && { ...current, choice: 'other', instruction: value }); }}
                    onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); confirmDraft(); } }}
                  />
                </label>
              </div>
            ) : (
              <input
                className="tn-annotate-bubble__input"
                autoFocus
                value={draft.instruction}
                placeholder={en ? 'Type what to change…' : '输入想改什么…'}
                aria-label={en ? 'Annotation instruction' : '圈画修改指令'}
                onChange={event => { const value = event.target.value; setDraft(current => current && { ...current, instruction: value }); }}
                onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); confirmDraft(); } }}
              />
            )}
            <div className="tn-annotate-bubble__actions">
              <button type="button" onClick={() => setDraft(null)} data-action="delete">{blankDraft ? (en ? 'Skip' : '跳过') : (en ? 'Delete' : '删除')}</button>
              <button type="button" className="is-primary" disabled={!draftReady} onClick={confirmDraft} data-action="confirm">{en ? 'Confirm' : '确认'}</button>
            </div>
          </div>
        </>
      )}

      <div className="tn-annotate-banner" data-annotate-ui onPointerDown={event => event.stopPropagation()}>
        <button type="button" data-testid="canvas-annotate-close" onClick={onClose}>
          <X size={13} />
          {en ? 'Close' : '关闭'}
        </button>
        <Brush size={13} aria-hidden="true" />
        <span>{en ? 'Click, circle an area, or draw an arrow (Esc to exit)' : '点一下、圈一圈，或拖个箭头（Esc 退出）'}</span>
      </div>

      {/* 正在写某一处时先收起发送条（卡片在前，不叠在一起）；确认后再出现。 */}
      {marks.length > 0 && !draft && (
        <form
          className="tn-annotate-send"
          data-annotate-ui
          data-testid="canvas-annotate-send"
          onPointerDown={event => event.stopPropagation()}
          onSubmit={event => { event.preventDefault(); send(); }}
        >
          <span className="tn-annotate-send__count" aria-live="polite">{marks.length === 1 ? circledNumber(marks[0].index) : `${circledNumber(Math.min(...marks.map(m => m.index)))}–${circledNumber(Math.max(...marks.map(m => m.index)))}`}</span>
          <input
            value={note}
            placeholder={en ? 'Add a few words, or just send' : '说几句，或者直接发送'}
            aria-label={en ? 'Note for the Agent' : '给 Agent 的补充'}
            onChange={event => setNote(event.target.value)}
            onKeyDown={event => event.stopPropagation()}
          />
          <button type="submit" aria-label={en ? 'Send to Agent' : '发送给 Agent'}>
            <ArrowUp size={14} aria-hidden="true" />
            <span>{en ? 'Send to Agent' : '发送给 Agent'}</span>
          </button>
        </form>
      )}
    </div>
  );
}
