// TapNow 风格画布直接圈画 ① + 笔触旁就地浮层输入（对标 tapnow-29 / tapnow-30）
// 交互闭环：
// 1. 进入圈画模式后，在画布任意位置（图片/视频/文本节点上或空白画布上）画一圈或点一下；
// 2. 松手瞬间在笔触左上角打上白色编号圆点「1」，并在笔触旁就地弹出输入框；
// 3. 纯函数计算命中的节点与归一化区域 { x, y, w, h }（若圈在空白处则诚实标为「空白画布坐标」，类似 tapnow-16）；
// 4. 按 Enter 或点发送，把标注上下文与指令直接交给现有 Agent 会话卡 / pushAgentGroup 管线。

import { ArrowUp, Brush, RotateCcw, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { WorkflowNode, WorkflowPoint, WorkflowReferenceRegion, WorkflowViewport } from './types';

export interface CanvasAnnotationSubmitPayload {
  instruction: string;
  worldPoint: WorkflowPoint;
  hitNode: WorkflowNode | null;
  region?: WorkflowReferenceRegion;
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
  const [points, setPoints] = useState<ScreenPoint[]>([]);
  const [instruction, setInstruction] = useState('');

  useEffect(() => {
    if (!active) {
      setDrawing(false);
      setPoints([]);
      setInstruction('');
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active, onClose]);

  const hit = useMemo(() => {
    if (!points.length || drawing) return null;
    return resolveCanvasAnnotationHit({ points, viewport, nodes });
  }, [drawing, nodes, points, viewport]);

  if (!active) return null;

  const toLocal = (event: React.PointerEvent<HTMLDivElement>): ScreenPoint => {
    const rect = layerRef.current?.getBoundingClientRect();
    return {
      x: event.clientX - (rect?.left || 0),
      y: event.clientY - (rect?.top || 0),
    };
  };

  const pathD = points.length > 1
    ? `M ${points.map(p => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L ')}`
    : points.length === 1
      ? `M ${points[0].x - 18} ${points[0].y} a 18 18 0 1 0 36 0 a 18 18 0 1 0 -36 0`
      : '';

  const rootW = layerRef.current?.clientWidth || 1000;
  const rootH = layerRef.current?.clientHeight || 700;
  const bubbleLeft = hit ? Math.max(12, Math.min(hit.screenBox.left + 30, rootW - 316)) : 12;
  const bubbleTop = hit ? Math.max(12, Math.min(hit.screenBox.top - 10, rootH - 130)) : 12;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!hit) return;
    const trimmed = instruction.trim();
    if (!trimmed) return;
    onSubmit({
      instruction: trimmed,
      worldPoint: hit.worldPoint,
      hitNode: hit.hitNode,
      region: hit.region,
    });
    setPoints([]);
    setInstruction('');
    onClose();
  };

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
        setPoints([pt]);
        setInstruction('');
      }}
      onPointerMove={event => {
        if (!drawing) return;
        event.stopPropagation();
        const pt = toLocal(event);
        setPoints(prev => {
          const last = prev[prev.length - 1];
          if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 3) return prev;
          return [...prev, pt];
        });
      }}
      onPointerUp={event => {
        if (!drawing) return;
        event.stopPropagation();
        setDrawing(false);
      }}
    >
      <svg className="tn-annotate-overlay__svg" aria-hidden="true">
        {pathD && <path className="tn-annotate-overlay__stroke" d={pathD} />}
      </svg>

      {hit && (
        <>
          <div
            className="tn-annotate-pin"
            data-testid="canvas-annotate-pin-1"
            style={{ left: Math.max(4, hit.screenBox.left - 10), top: Math.max(4, hit.screenBox.top - 10) }}
          >
            1
          </div>
          <div
            className="tn-annotate-bubble"
            data-annotate-ui
            data-testid="canvas-annotate-bubble"
            style={{ left: bubbleLeft, top: bubbleTop }}
            onPointerDown={event => event.stopPropagation()}
          >
            <div className="tn-annotate-bubble__target">
              <span>
                {hit.hitNode
                  ? (en ? `Target: ${hit.hitNode.title}` : `已圈中：${hit.hitNode.title}`)
                  : (en ? 'Blank canvas spot (new idea / node)' : '空白画布区域（可指示放什么）')}
              </span>
              <button
                type="button"
                aria-label={en ? 'Redraw stroke' : '重画'}
                title={en ? 'Redraw' : '重画'}
                style={{ border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                onClick={() => { setPoints([]); setInstruction(''); }}
              >
                <RotateCcw size={12} />
                {en ? 'Redraw' : '重画'}
              </button>
            </div>
            <form className="tn-annotate-bubble__form" onSubmit={handleSubmit}>
              <input
                autoFocus
                value={instruction}
                placeholder={en ? 'Describe the change, press Enter…' : '输入想改什么，按 Enter 发给 Agent…'}
                aria-label={en ? 'Annotation instruction' : '圈画修改指令'}
                onChange={event => setInstruction(event.target.value)}
                onKeyDown={event => event.stopPropagation()}
              />
              <button type="submit" disabled={!instruction.trim()} aria-label={en ? 'Send to Agent' : '发给 Agent'}>
                <ArrowUp size={14} />
              </button>
            </form>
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
    </div>
  );
}
