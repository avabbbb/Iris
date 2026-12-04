// Hark 复刻 v2 · 第 3 轮：助手回复里的链接在气泡下面叠成一摞卡片（Hark t=42s：两张深炭卡斜着叠，标题 + 「域名 · 网页」）。
// 静止时斜叠；指针移上去 / 键盘聚焦的那张摆正、抬起、置顶。每张卡都是普通 <a>，Tab 可达；减少动效时只换层级不做位移动画。
import type { CSSProperties } from 'react';
import { extractChatLinks } from './chatLinks';
import '../../styles/chatLinkStack.css';

export function ChatLinkStack({ text, language = 'zho' }: { text: string; language?: 'en' | 'zho' }) {
  const links = extractChatLinks(text);
  if (!links.length) return null;
  const en = language === 'en';
  return (
    <ul className="chat-link-stack" data-count={links.length} aria-label={en ? 'Links in this reply' : '这条回复里的链接'} style={{ '--n': links.length } as CSSProperties}>
      {links.map((link, i) => (
        <li key={link.href} className="chat-link-stack__item" style={{ '--i': i } as CSSProperties}>
          <a className="chat-link-card" href={link.href} target="_blank" rel="noreferrer noopener">
            <span className="chat-link-card__preview" aria-hidden="true" />
            <strong className="chat-link-card__title">{link.title}</strong>
            <span className="chat-link-card__host">{link.host} · {en ? 'Web' : '网页'}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
