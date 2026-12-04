// 生成节点的「提示词」背面（TapNow：显示提示词 ⇄ 回到图片，卡片原地翻面，不在旁边浮一个大输入框压住邻居）。
// 正面 = 作品；背面 = 这张作品的提示词（可直接改，失焦 / ⌘↵ 写回 metadata.prompt，Esc 翻回）+ 复制。
// 翻面是 320ms 的 rotateY（前半程转到 90° 时换面，后半程转回 0°；craft --craft-d-3），减弱动效直接换面。
// 只给有媒体且有提示词的图片 / 视频节点（workflowNodeHasPromptFace）；数据只有 metadata.prompt 一份，不另存。
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Check, Copy, FileText, Image as ImageIcon, Video } from 'lucide-react';
import type { WorkflowNode as WorkflowNodeData } from './types';
import '../../styles/workflowNodePromptFace.css';

/** 翻面一半的时长（前半程转出、后半程转入），合起来 = craft --craft-d-3 320ms。 */
export const PROMPT_FLIP_HALF_MS = 160;

/** 工具条「提示词」按钮 → 节点翻面（detail = nodeId）。 */
export const WORKFLOW_FLIP_PROMPT_EVENT = 'iris:workflow-flip-prompt';

export function workflowNodeHasPromptFace(node: Pick<WorkflowNodeData, 'type' | 'metadata'>, hasMedia: boolean): boolean {
  return (node.type === 'image' || node.type === 'video') && hasMedia && Boolean(node.metadata.prompt?.trim());
}

const prefersReducedMotion = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 正反面状态 + 翻面阶段：flip(true) 先转出（data-flip="out"），到 90° 换面再转入（"in"）。 */
export function usePromptFlip(enabled: boolean) {
  const [face, setFace] = useState<'media' | 'prompt'>('media');
  const [phase, setPhase] = useState<'out' | 'in' | null>(null);
  const timers = useRef<number[]>([]);
  useEffect(() => () => { timers.current.forEach(id => window.clearTimeout(id)); }, []);
  useEffect(() => { if (!enabled) { setFace('media'); setPhase(null); } }, [enabled]);
  const flip = (next: 'media' | 'prompt') => {
    if (next === face && !phase) return;
    timers.current.forEach(id => window.clearTimeout(id));
    timers.current = [];
    if (prefersReducedMotion()) { setFace(next); setPhase(null); return; }
    setPhase('out');
    timers.current.push(window.setTimeout(() => { setFace(next); setPhase('in'); }, PROMPT_FLIP_HALF_MS));
    timers.current.push(window.setTimeout(() => setPhase(null), PROMPT_FLIP_HALF_MS * 2));
  };
  return { face: enabled ? face : 'media' as const, phase: enabled ? phase : null, flip };
}

/** 正面左下角的「提示词」小按钮（悬停 / 选中时出现；背面时变成「回到图片」在背面里）。 */
export function WorkflowNodePromptFlipButton({ language, onFlip }: { language: 'en' | 'zho'; onFlip: () => void }) {
  const en = language === 'en';
  return (
    <button
      type="button"
      className="workflow-node__flip"
      data-workflow-overlay
      data-testid="workflow-node-flip-prompt"
      aria-label={en ? 'Show prompt' : '显示提示词'}
      title={en ? 'Show prompt' : '显示提示词'}
      onPointerDown={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onClick={event => { event.stopPropagation(); onFlip(); }}
    >
      <FileText size={12} aria-hidden="true" />
      <span>{en ? 'Prompt' : '提示词'}</span>
    </button>
  );
}

export function WorkflowNodePromptFace({ node, language, onBack, onChangePrompt }: {
  node: Pick<WorkflowNodeData, 'id' | 'type' | 'metadata'>;
  language: 'en' | 'zho';
  onBack: () => void;
  onChangePrompt: (prompt: string) => void;
}) {
  const en = language === 'en';
  const saved = node.metadata.prompt || '';
  const [draft, setDraft] = useState(saved);
  const [copied, setCopied] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { setDraft(saved); }, [saved]);
  useEffect(() => { area.current?.focus({ preventScroll: true }); }, []);
  const commit = () => { if (draft.trim() && draft !== saved) onChangePrompt(draft); };
  const copy = () => {
    void navigator.clipboard?.writeText(draft).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1400); }, () => undefined);
  };
  const BackIcon = node.type === 'video' ? Video : ImageIcon;
  return (
    <div
      className="workflow-node__prompt-face"
      data-workflow-overlay
      data-testid="workflow-node-prompt-face"
      role="group"
      aria-label={en ? 'Prompt' : '提示词'}
      onPointerDown={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onWheel={event => event.stopPropagation()}
    >
      <div className="workflow-node__prompt-face-head">
        <span>{en ? 'Prompt' : '提示词'}</span>
        <button type="button" onClick={event => { event.stopPropagation(); copy(); }} data-testid="workflow-node-prompt-copy">
          {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
          {copied ? (en ? 'Copied' : '已复制') : (en ? 'Copy prompt' : '复制提示词')}
        </button>
      </div>
      <textarea
        ref={area}
        className="workflow-node__prompt-face-text"
        value={draft}
        aria-label={en ? 'Prompt' : '提示词'}
        spellCheck={false}
        onChange={event => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
          event.stopPropagation();
          if (event.key === 'Escape') { event.preventDefault(); commit(); onBack(); }
          else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); commit(); onBack(); }
        }}
      />
      <div className="workflow-node__prompt-face-foot">
        <button type="button" className="workflow-node__prompt-face-back" data-testid="workflow-node-flip-back" onClick={event => { event.stopPropagation(); commit(); onBack(); }}>
          <BackIcon size={12} aria-hidden="true" />
          {node.type === 'video' ? (en ? 'Back to video' : '回到视频') : (en ? 'Back to image' : '回到图片')}
        </button>
      </div>
    </div>
  );
}
