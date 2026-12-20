import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { placeTooltip } from '../ui/tooltipLayer';

/**
 * 输入框旁的上下文用量（2026-12-18）：点一下先弹一张小确认卡（用量 + 「压缩」/「取消」+「不再提醒」），
 * 不再一点就压缩。勾了「不再提醒」并确认后记在本机，之后点用量直接压缩。会话菜单里的「压缩上下文」已去掉，
 * 入口只剩这里和 /compact。卡片贴着用量按钮出现在上方（放不下翻到下方），Esc / 点外面关闭。
 */

export const COMPACT_CONFIRM_SKIP_KEY = 'iris.agent.compactConfirmSkip.v1';

export function readCompactConfirmSkip(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): boolean {
  try { return storage?.getItem(COMPACT_CONFIRM_SKIP_KEY) === '1'; } catch { return false; }
}

export function writeCompactConfirmSkip(skip: boolean, storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined = safeStorage()) {
  try {
    if (skip) storage?.setItem(COMPACT_CONFIRM_SKIP_KEY, '1');
    else storage?.removeItem(COMPACT_CONFIRM_SKIP_KEY);
  } catch { /* 隐私模式等写不进去：下次照常确认 */ }
}

function safeStorage(): Storage | undefined {
  try { return typeof window === 'undefined' ? undefined : window.localStorage; } catch { return undefined; }
}

export interface ContextUsage { usedTokens: number; maxTokens: number; ratio: number }

export interface AgentContextMeterCopy {
  title: string;
  usage: (used: string, max: string, percent: number) => string;
  hint: string;
  notNeeded: string;
  compact: string;
  cancel: string;
  skip: string;
  meterTip: (used: string, max: string, percent: number) => string;
}

export function AgentContextMeter({ usage, disabled, tooShort, copy, onCompact }: {
  usage: ContextUsage;
  disabled?: boolean;
  /** 对话还很短（压了也不会变）：卡片里直接说「无需压缩」，「压缩」不可点。 */
  tooShort?: boolean;
  copy: AgentContextMeterCopy;
  onCompact: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [skip, setSkip] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number; placement: 'top' | 'bottom' } | null>(null);
  const meterRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const percent = Math.round(usage.ratio * 100);
  const used = usage.usedTokens.toLocaleString();
  const max = usage.maxTokens.toLocaleString();

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    setPosition(null);
    if (restoreFocus) meterRef.current?.focus();
  }, []);

  const onMeterClick = () => {
    if (open) { close(false); return; }
    if (readCompactConfirmSkip()) { onCompact(); return; }
    setSkip(false);
    setOpen(true);
  };

  const confirm = () => {
    if (tooShort) return;
    if (skip) writeCompactConfirmSkip(true);
    close();
    onCompact();
  };

  // 定位：贴着用量按钮，默认在上方。
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const anchor = meterRef.current?.getBoundingClientRect();
      const card = cardRef.current?.getBoundingClientRect();
      if (!anchor || !card) return;
      setPosition(placeTooltip(anchor, { width: card.width, height: card.height }, { width: window.innerWidth, height: window.innerHeight }, 'top'));
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);

  // 定位完成（卡片可见）后焦点落在主按钮（太短时落在「取消」）。
  const positioned = position !== null;
  useEffect(() => {
    if (!open || !positioned) return;
    cardRef.current?.querySelector<HTMLElement>(tooShort ? '[data-role="cancel"]' : '[data-role="compact"]')?.focus();
  }, [open, positioned, tooShort]);

  // Esc / 点外面关闭。
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (cardRef.current?.contains(target) || meterRef.current?.contains(target))) return;
      close(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.stopPropagation(); close(); }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, close]);

  // 运行中（disabled）时收起，避免确认后撞上「Agent 正在运行」。
  useEffect(() => { if (disabled && open) close(false); }, [disabled, open, close]);

  // 卡片内 Tab 循环。
  const onCardKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;
    const items = [...(cardRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)') || [])];
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = event.shiftKey ? (index <= 0 ? items.length - 1 : index - 1) : (index === items.length - 1 ? 0 : index + 1);
    event.preventDefault();
    items[next].focus();
  };

  return (
    <>
      <button
        ref={meterRef}
        type="button"
        className={`agent-context-meter${usage.ratio >= 0.75 ? ' is-warm' : ''}${open ? ' is-open' : ''}`}
        data-testid="agent-context-meter"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-tip={open ? undefined : copy.meterTip(used, max, percent)}
        onClick={onMeterClick}
      >
        {percent}% · {(usage.usedTokens / 1000).toFixed(1)}k
      </button>
      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={cardRef}
          className="agent-compact-confirm"
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          data-testid="agent-compact-confirm"
          data-placement={position?.placement || 'top'}
          style={{ left: position?.left ?? -9999, top: position?.top ?? -9999, visibility: position ? 'visible' : 'hidden' }}
          onKeyDown={onCardKeyDown}
        >
          <p className="agent-compact-confirm__title" id={titleId}>{copy.title}</p>
          <p className="agent-compact-confirm__usage" data-testid="agent-compact-confirm-usage">{copy.usage(used, max, percent)}</p>
          <p className="agent-compact-confirm__hint">{tooShort ? copy.notNeeded : copy.hint}</p>
          <label className="agent-compact-confirm__skip">
            <input type="checkbox" checked={skip} disabled={tooShort} onChange={event => setSkip(event.target.checked)} data-testid="agent-compact-confirm-skip" />
            <span>{copy.skip}</span>
          </label>
          <div className="agent-compact-confirm__actions">
            <button type="button" className="agent-compact-confirm__btn" data-role="cancel" onClick={() => close()}>{copy.cancel}</button>
            <button type="button" className="agent-compact-confirm__btn is-primary" data-role="compact" data-testid="agent-compact-confirm-go" disabled={tooShort} onClick={confirm}>{copy.compact}</button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
