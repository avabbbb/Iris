import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight, Columns2, LocateFixed, MoveHorizontal, Play, Star, X } from 'lucide-react';
import { useWorkflowMediaUrl } from './media';
import type { WorkflowNode } from './types';

/**
 * 画廊模式（多结果对比，DESIGN 01 §13.3）：大图 + 底部缩略条，←/→ 切换，显示 n / N，视频带原生控件。
 * 不传 gallery 时就是原来的单节点预览，行为不变。
 */
export interface MediaPreviewGallery {
  items: WorkflowNode[];
  index: number;
  onIndexChange: (index: number) => void;
  /** 当前首图（节点本身那份媒体）的 ID；它不显示“设为首图”。 */
  primaryId?: string;
  onPromote?: (item: WorkflowNode) => void;
}

function GalleryThumb({ item, active, label, onSelect }: { item: WorkflowNode; active: boolean; label: string; onSelect: () => void }) {
  const video = item.type === 'video';
  const source = useWorkflowMediaUrl(
    video ? item.metadata.posterStorageKey : item.metadata.storageKey,
    video ? item.metadata.poster : item.metadata.href,
  );
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (active) ref.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); }, [active]);
  return (
    <button ref={ref} type="button" className={'workflow-preview-modal__thumb' + (active ? ' is-active' : '')} aria-label={label} aria-current={active ? 'true' : undefined} onClick={onSelect}>
      {source.url ? <img src={source.url} alt="" draggable={false} /> : <span className="workflow-preview-modal__thumb-empty" aria-hidden="true">{video ? <Play size={12} /> : null}</span>}
      {video && <span className="workflow-preview-modal__thumb-video" aria-hidden="true"><Play size={8} fill="currentColor" /></span>}
    </button>
  );
}

/**
 * onLocate（2026-12-08，超级 Agent 差距报告 B4 · P4，照 Hark 灯箱）：「在画布上定位」——关掉预览、把视口移到这张图所在的节点并选中。
 * 只有节点还在画布上时调用方才传；不传就不显示按钮。
 */
export function MediaPreviewModal({ node: singleNode, onClose, language = 'zho', gallery, compareNode = null, onLocate }: { node: WorkflowNode | null; onClose: () => void; language?: 'en' | 'zho'; gallery?: MediaPreviewGallery | null; compareNode?: WorkflowNode | null; onLocate?: () => void }) {
  const galleryItems = gallery && gallery.items.length ? gallery.items : null;
  const galleryIndex = galleryItems ? Math.max(0, Math.min(galleryItems.length - 1, gallery!.index)) : 0;
  const node = galleryItems ? galleryItems[galleryIndex] : singleNode;
  const storageKey = node?.metadata.storageKey;
  const fallbackHref = node?.metadata.href;
  const media = useWorkflowMediaUrl(storageKey, fallbackHref);
  const validCompare = node?.type === 'image' && compareNode?.type === 'image' && compareNode.id !== node.id ? compareNode : null;
  const compareMedia = useWorkflowMediaUrl(validCompare?.metadata.storageKey, validCompare?.metadata.href);
  const canCompare = Boolean(validCompare && media.url && compareMedia.url);
  const [compareOn, setCompareOn] = useState(false);
  const [splitPct, setSplitPct] = useState(50);
  const compareStageRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const galleryRef = useRef<{ count: number; index: number; onIndexChange: (index: number) => void } | null>(null);
  galleryRef.current = galleryItems ? { count: galleryItems.length, index: galleryIndex, onIndexChange: gallery!.onIndexChange } : null;
  // 画廊里切换条目不重置焦点；单节点预览仍按节点 ID（原行为）。
  const sessionKey = galleryItems ? 'gallery' : node?.id;
  useEffect(() => {
    setCompareOn(false);
    setSplitPct(50);
  }, [node?.id, validCompare?.id]);
  const updateSplitFromClientX = (clientX: number) => {
    const rect = compareStageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.max(2, Math.min(98, pct)));
  };
  useEffect(() => {
    if (!node) return;
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      const nav = galleryRef.current;
      if (nav && nav.count > 1 && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        // 焦点在视频 / 音频控件上时，方向键留给它们拖进度。
        if (event.target instanceof Element && event.target.closest('video,audio,input')) return;
        event.preventDefault();
        const step = event.key === 'ArrowLeft' ? -1 : 1;
        nav.onIndexChange((nav.index + step + nav.count) % nav.count);
        return;
      }
      if (event.key !== 'Tab') return;
      const items = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]),video[controls],audio[controls],[tabindex]:not([tabindex="-1"])') || []);
      if (!items.length) { event.preventDefault(); dialogRef.current?.focus(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (restoreFocusRef.current?.isConnected) restoreFocusRef.current.focus();
      restoreFocusRef.current = null;
    };
  }, [sessionKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const en = language === 'en';
  const copy = en
    ? { title: `Media preview: ${node?.title || 'Untitled media'}`, close: 'Close media preview', loading: 'Loading media…', locate: 'Show on canvas', prev: 'Previous result', next: 'Next result', promote: 'Make primary', primary: 'Primary', strip: 'Results', compareOn: 'Exit before/after', compareOff: 'Compare with original', before: 'Before', after: 'After', slider: 'Before and after comparison position' }
    : { title: `素材预览：${node?.title || '未命名素材'}`, close: '关闭素材预览', loading: '正在加载', locate: '在画布上定位', prev: '上一个结果', next: '下一个结果', promote: '设为首图', primary: '首图', strip: '全部结果', compareOn: '退出对比', compareOff: '对比原图', before: '原图', after: '当前结果', slider: '拖动对比前后差异' };
  const isPrimary = Boolean(galleryItems && node && gallery!.primaryId === node.id);
  const go = (index: number) => gallery?.onIndexChange(index);
  return (
    <AnimatePresence>
      {node && (
        <motion.div
          ref={dialogRef}
          className={'workflow-preview-modal' + (galleryItems ? ' workflow-preview-modal--gallery' : '')}
          role="dialog"
          aria-modal="true"
          aria-label={copy.title}
          tabIndex={-1}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
        >
          <div className="workflow-preview-modal__media" onClick={event => event.stopPropagation()}>
            {canCompare && (
              <button
                type="button"
                className={'workflow-preview-modal__compare-toggle' + (compareOn ? ' is-active' : '')}
                data-testid="preview-compare-toggle"
                onClick={() => setCompareOn(v => !v)}
              >
                <Columns2 size={15} aria-hidden="true" />
                <span>{compareOn ? copy.compareOn : copy.compareOff}</span>
              </button>
            )}
            {onLocate && (
              <button type="button" className="workflow-preview-modal__locate" data-testid="preview-locate" onClick={onLocate}>
                <LocateFixed size={15} aria-hidden="true" />
                <span>{copy.locate}</span>
              </button>
            )}
            <button ref={closeRef} type="button" className="workflow-preview-modal__close" aria-label={copy.close} onClick={onClose}><X size={18} /></button>
            {node.type === 'image' && media.url && compareOn && compareMedia.url ? (
              <div
                ref={compareStageRef}
                className="workflow-preview-compare"
                data-testid="preview-before-after"
                onPointerDown={ev => {
                  ev.currentTarget.setPointerCapture?.(ev.pointerId);
                  updateSplitFromClientX(ev.clientX);
                }}
                onPointerMove={ev => {
                  if (ev.buttons === 1) updateSplitFromClientX(ev.clientX);
                }}
              >
                <img className="workflow-preview-compare__img" src={media.url} alt={node.title} draggable={false} />
                <img
                  className="workflow-preview-compare__img workflow-preview-compare__before"
                  src={compareMedia.url}
                  alt={validCompare?.title || copy.before}
                  draggable={false}
                  style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
                />
                <span className="workflow-preview-compare__tag is-left">{copy.before}{validCompare?.title ? ` · ${validCompare.title}` : ''}</span>
                <span className="workflow-preview-compare__tag is-right">{copy.after}</span>
                <div
                  className="workflow-preview-compare__divider"
                  style={{ left: `${splitPct}%` }}
                  role="slider"
                  tabIndex={0}
                  aria-label={copy.slider}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(splitPct)}
                  onKeyDown={ev => {
                    if (ev.key === 'ArrowLeft') { ev.preventDefault(); setSplitPct(p => Math.max(2, p - 4)); }
                    else if (ev.key === 'ArrowRight') { ev.preventDefault(); setSplitPct(p => Math.min(98, p + 4)); }
                  }}
                >
                  <span className="workflow-preview-compare__knob" aria-hidden="true"><MoveHorizontal size={15} /></span>
                </div>
              </div>
            ) : (
              node.type === 'image' && media.url && <img key={node.id} src={media.url} alt={node.title} />
            )}
            {node.type === 'video' && media.url && <video key={node.id} src={media.url} controls autoPlay />}
            {node.type === 'audio' && media.url && <audio key={node.id} src={media.url} controls autoPlay />}
            {!media.url && <span className="workflow-preview-modal__empty">{media.error || copy.loading}</span>}
          </div>
          {galleryItems && (
            <div className="workflow-preview-modal__gallery" onClick={event => event.stopPropagation()}>
              <div className="workflow-preview-modal__bar">
                <button type="button" className="workflow-preview-modal__nav" aria-label={copy.prev} title={`${copy.prev}（←）`} disabled={galleryItems.length < 2} onClick={() => go((galleryIndex - 1 + galleryItems.length) % galleryItems.length)}><ChevronLeft size={16} /></button>
                <span className="workflow-preview-modal__counter" aria-live="polite">{galleryIndex + 1} / {galleryItems.length}</span>
                <button type="button" className="workflow-preview-modal__nav" aria-label={copy.next} title={`${copy.next}（→）`} disabled={galleryItems.length < 2} onClick={() => go((galleryIndex + 1) % galleryItems.length)}><ChevronRight size={16} /></button>
                <span className="workflow-preview-modal__name" title={node.title}>{node.title}</span>
                {isPrimary
                  ? <span className="workflow-preview-modal__primary"><Star size={12} />{copy.primary}</span>
                  : gallery!.onPromote && <button type="button" className="workflow-preview-modal__promote" onClick={() => gallery!.onPromote!(node)}><Star size={12} />{copy.promote}</button>}
              </div>
              <div className="workflow-preview-modal__strip isl-scrollbar" role="group" aria-label={copy.strip}>
                {galleryItems.map((item, index) => (
                  <GalleryThumb key={item.id} item={item} active={index === galleryIndex} label={`${index + 1} / ${galleryItems.length} ${item.title}`} onSelect={() => go(index)} />
                ))}
              </div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
