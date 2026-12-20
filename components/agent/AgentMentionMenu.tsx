import { ChevronRight, CornerDownLeft, Search } from 'lucide-react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';

import '../../styles/agentMentionMenu.css';

// 输入框 @ 菜单（统一入口）：左列一级分类（上传文件 / 画布素材 / 技能 / 保存资产 / 本地文件），
// 有列表的分类在右侧弹出二级面板（搜索框 + 列表，当前行带 ↵ 提示）。版式参照 TeleAgent 的 @ 菜单截图，
// 外观沿用 Agent 抽屉现有的 .agent-reference-picker 磨砂浮层与 --card-r 圆角。
// 这里只管展示；选中后「加进上下文 + 在光标处写入 @token」由 IrisAgentPanel 的同一个 pickMention 处理。

export interface MentionMenuItem {
  key: string;
  label: string;
  description?: string;
  icon: ReactNode;
}

export interface MentionMenuCategory {
  id: string;
  label: string;
  icon: ReactNode;
  /** 没有 items 的是动作分类（如 上传文件）：选中即执行。 */
  items?: MentionMenuItem[];
  searchPlaceholder?: string;
  /** 列表为空时显示（可带按钮，例如「关联本地文件夹」）。 */
  empty?: ReactNode;
}

export type MentionMenuFocus = 'root' | 'sub';

export function AgentMentionMenu({
  id,
  ariaLabel,
  categories,
  activeId,
  focus,
  highlight,
  query,
  header,
  preview,
  optionId,
  onQueryChange,
  onSearchKeyDown,
  onHoverCategory,
  onActivateCategory,
  onHoverItem,
  onPickItem,
}: {
  id: string;
  ariaLabel: string;
  categories: MentionMenuCategory[];
  activeId: string;
  focus: MentionMenuFocus;
  highlight: number;
  query: string;
  /** 替换模式等提示，显示在搜索框上方。 */
  header?: ReactNode;
  preview?: ReactNode;
  optionId: (categoryId: string, key: string) => string;
  onQueryChange: (value: string) => void;
  onSearchKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
  onHoverCategory: (id: string) => void;
  onActivateCategory: (id: string) => void;
  onHoverItem: (index: number) => void;
  onPickItem: (categoryId: string, index: number) => void;
}) {
  const active = categories.find(category => category.id === activeId);
  // 不抢输入框焦点：鼠标按下时阻止默认聚焦，点击照常生效。
  const keepFocus = (event: React.MouseEvent) => event.preventDefault();
  return (
    <div className="agent-reference-picker agent-mention-menu flv-frost" data-testid="agent-mention-menu">
      <div className="agent-mention-menu__cats" role="menu" aria-label={ariaLabel}>
        {categories.map(category => {
          const isActive = category.id === activeId;
          return (
            <button
              key={category.id}
              type="button"
              role="menuitem"
              data-category={category.id}
              aria-haspopup={category.items ? 'listbox' : undefined}
              aria-expanded={category.items ? isActive : undefined}
              className={isActive ? (focus === 'root' ? 'is-active is-focused' : 'is-active') : undefined}
              onMouseDown={keepFocus}
              // mousemove 而不是 mouseenter：菜单弹出时恰好压在静止的鼠标下，不应抢走键盘高亮。
              onMouseMove={() => { if (!isActive || focus !== 'root') onHoverCategory(category.id); }}
              onClick={() => onActivateCategory(category.id)}
            >
              {category.icon}
              <span>{category.label}</span>
              {category.items && <ChevronRight size={13} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      {active?.items && <div className="agent-mention-menu__flyout">
        {header}
        <label className="agent-mention-menu__search">
          <Search size={13} aria-hidden="true" />
          <input
            value={query}
            placeholder={active.searchPlaceholder}
            aria-label={active.searchPlaceholder || active.label}
            aria-controls={id}
            onChange={event => onQueryChange(event.target.value)}
            onKeyDown={onSearchKeyDown}
          />
        </label>
        <div className="agent-mention-menu__list" id={id} role="listbox" aria-label={active.label}>
          {active.items.length ? active.items.map((item, index) => {
            const isHighlighted = focus === 'sub' && index === highlight;
            return (
              <button
                key={item.key}
                type="button"
                role="option"
                id={optionId(active.id, item.key)}
                aria-selected={isHighlighted}
                className={isHighlighted ? 'is-highlighted' : undefined}
                onMouseDown={keepFocus}
                onMouseMove={() => { if (!isHighlighted) onHoverItem(index); }}
                onClick={() => onPickItem(active.id, index)}
                ref={isHighlighted ? element => element?.scrollIntoView?.({ block: 'nearest' }) : undefined}
              >
                <span className="agent-mention-menu__icon">{item.icon}</span>
                <span className="agent-mention-menu__name">{item.label}</span>
                {item.description && <small>{item.description}</small>}
                {isHighlighted && <CornerDownLeft className="agent-mention-menu__enter" size={12} aria-hidden="true" />}
              </button>
            );
          }) : <div className="agent-reference-picker__empty" role="status">{active.empty}</div>}
        </div>
      </div>}
      {preview}
    </div>
  );
}

/** 输入框里「@名称」显示成高亮胶囊：textarea 本身画不了胶囊，在它下面垫一层同排版的镜像，token 处加底色。 */
export function MentionPillLayer({ segments, style, innerRef }: {
  segments: Array<{ type: 'text'; text: string } | { type: 'mention'; label: string }>;
  style?: React.CSSProperties;
  innerRef?: React.Ref<HTMLDivElement>;
}) {
  return (
    <div className="agent-composer__pills" aria-hidden="true" style={style} ref={innerRef} data-testid="agent-composer-pills">
      {segments.map((segment, index) => segment.type === 'mention'
        ? <mark key={index} className="agent-composer__pill">@{segment.label}</mark>
        : <span key={index}>{segment.text}</span>)}
      {/* 末尾换行时补一个字符，镜像高度与 textarea 一致。 */}
      {'\u200b'}
    </div>
  );
}
