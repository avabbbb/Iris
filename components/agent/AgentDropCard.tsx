// 拖文件到对话上时的立体拖放卡（参考 Inspora「file-upload-card」，登记见 docs/design/references.md）：
// 一个分层文件夹插画（后片 / 探出的两张素材 / 前片微微后仰）+ 薄荷描边高光，说明松手后会发生什么。
// 纯展示：松手仍走面板现有的 dropComposerFiles（图片放到画布并引用，视频作为本轮附件）。减弱动效时不倾斜、不浮动。
import { useReducedMotion } from 'motion/react';
import '../../styles/chatComposerPlus.css';

type Lang = 'en' | 'zho';

export function AgentDropCard({ language = 'zho', count }: { language?: Lang; count?: number }) {
  const reduce = useReducedMotion();
  const en = language === 'en';
  return (
    <div className="agent-drop-card" data-testid="agent-drop-card" data-static={reduce ? '' : undefined} aria-hidden="true">
      <div className="agent-drop-card__panel">
        <svg className="agent-drop-card__folder" viewBox="0 0 120 92" focusable="false">
          <path className="agent-drop-card__back" d="M8 14a6 6 0 0 1 6-6h28l8 8h56a6 6 0 0 1 6 6v58a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6z" />
          <g className="agent-drop-card__sheet is-b">
            <rect x="30" y="14" width="46" height="40" rx="4" />
            <path d="M36 46l9-10 7 7 5-5 10 8" />
          </g>
          <g className="agent-drop-card__sheet is-a">
            <rect x="46" y="10" width="46" height="40" rx="4" />
            <circle cx="57" cy="22" r="3.5" />
            <path d="M52 42l10-11 8 8 6-6 10 9" />
          </g>
          <path className="agent-drop-card__front" d="M8 34a6 6 0 0 1 6-6h92a6 6 0 0 1 6 6v46a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6z" />
          <path className="agent-drop-card__lip" d="M14 34h92" />
        </svg>
        <strong className="agent-drop-card__title">
          {count && count > 1 ? (en ? `Release to add ${count} files` : `松手加入 ${count} 个文件`) : (en ? 'Release to add to this turn' : '松手加入本轮对话')}
        </strong>
        <small className="agent-drop-card__hint">
          {en ? 'Images land on the canvas and are referenced; videos attach to this turn.' : '图片放到画布并引用，视频作为本轮附件'}
        </small>
      </div>
    </div>
  );
}
