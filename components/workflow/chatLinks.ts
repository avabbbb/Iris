// Hark 复刻 v2 · 第 3 轮：助手回复里的链接在气泡下面叠成一摞卡片（Hark 录屏 t=42s「AWS Quick」两张斜叠的卡）。
// 这里只做纯函数：从 Markdown 正文里取出 http(s) 链接（[文字](url) 与裸 url），按 url 去重，最多 3 张。
export interface ChatLink {
  href: string;
  /** 卡片标题：Markdown 链接文字；裸 url 用域名。 */
  title: string;
  /** 卡片副标题：域名（去掉 www.）。 */
  host: string;
}

const MD_LINK = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;
const BARE_URL = /(?<![(\w])https?:\/\/[A-Za-z0-9\-._~:/?#@!$&'*+,;=%]+/g;

function hostOf(href: string): string | null {
  try {
    return new URL(href).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** 去掉代码块 / 行内代码里的 url（那是代码，不是链接）。 */
function withoutCode(text: string): string {
  return text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');
}

export function extractChatLinks(text: string, max = 3): ChatLink[] {
  const source = withoutCode(text || '');
  const found: Array<{ at: number; href: string; title?: string }> = [];
  for (const m of source.matchAll(MD_LINK)) found.push({ at: m.index ?? 0, href: m[2], title: m[1].replace(/[*_`]/g, '').trim() });
  const stripped = source.replace(MD_LINK, match => ' '.repeat(match.length));
  for (const m of stripped.matchAll(BARE_URL)) found.push({ at: m.index ?? 0, href: m[0].replace(/[.,;:!?。，；：！？]+$/, '') });
  found.sort((a, b) => a.at - b.at);
  const seen = new Set<string>();
  const out: ChatLink[] = [];
  for (const item of found) {
    const host = hostOf(item.href);
    if (!host || seen.has(item.href)) continue;
    seen.add(item.href);
    out.push({ href: item.href, title: item.title || host, host });
    if (out.length >= max) break;
  }
  return out;
}
