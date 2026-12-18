// Turn Iris Chat's Markdown reply into the reply record the chat graders read.
//
// Iris Chat answers in one Markdown message. The graders look at it the way the
// user sees it in the chat panel:
//   - fenced code blocks      -> `prompt` cards (copyable prompt / list / script);
//                                a fence tagged `text` / `txt` / `list` / `concat` / `sh`
//                                whose heading names a file becomes a `file` card
//   - Markdown tables         -> `table` cards (header + rows kept as written)
//   - everything else         -> bubbles, one per paragraph (blank-line separated)
// The line right before a block (a heading or a short label ending in ':' / '：')
// becomes the card title. Pure function, no I/O.

const FILE_HINT = /(\.txt|\.sh|\.csv|\.json|清单|列表|list|concat)/i;

function cleanTitle(line) {
  return String(line ?? '')
    .replace(/^#+\s*/, '')
    .replace(/^\*\*(.*)\*\*$/, '$1')
    .replace(/[:：]\s*$/, '')
    .trim();
}

function isTitleLine(line) {
  const text = String(line ?? '').trim();
  if (!text) return false;
  if (/^#{1,6}\s/.test(text)) return true;
  return [...text].length <= 40 && /[:：]$/.test(text);
}

export function parseReply(markdown) {
  const lines = String(markdown ?? '').replace(/\r\n/g, '\n').split('\n');
  const bubbles = [];
  const cards = [];
  let paragraph = [];
  let pendingTitle = '';

  // The label may sit in the same paragraph as the block or be its own
  // paragraph just above it (a heading, or a short line ending in ':' / '：').
  const takeTitle = () => {
    if (paragraph.length && isTitleLine(paragraph.at(-1))) pendingTitle = cleanTitle(paragraph.pop());
    else if (!paragraph.length && bubbles.length && !bubbles.at(-1).includes('\n') && isTitleLine(bubbles.at(-1)) && lastWasText) pendingTitle = cleanTitle(bubbles.pop());
  };
  let lastWasText = false;
  const flush = () => {
    const text = paragraph.join('\n').trim();
    paragraph = [];
    if (!text) return;
    bubbles.push(text);
    lastWasText = true;
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const fence = line.match(/^\s*```\s*([A-Za-z0-9_-]*)\s*$/);
    if (fence) {
      // A label right before the block is the card's title, not a bubble.
      takeTitle();
      flush();
      const body = [];
      index += 1;
      while (index < lines.length && !/^\s*```\s*$/.test(lines[index])) { body.push(lines[index]); index += 1; }
      const lang = fence[1].toLowerCase();
      const kind = ['text', 'txt', 'list', 'concat', 'sh', 'bash', 'csv'].includes(lang) && FILE_HINT.test(pendingTitle) ? 'file' : 'prompt';
      cards.push({ kind, title: pendingTitle || (lang || 'prompt'), body: body.join('\n') });
      pendingTitle = '';
      lastWasText = false;
      continue;
    }
    if (/^\s*\|/.test(line)) {
      takeTitle();
      flush();
      const body = [];
      while (index < lines.length && /^\s*\|/.test(lines[index])) { body.push(lines[index].trim()); index += 1; }
      index -= 1;
      cards.push({ kind: 'table', title: pendingTitle || 'table', body: body.join('\n') });
      pendingTitle = '';
      lastWasText = false;
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    if (/^#{1,6}\s/.test(line.trim()) && paragraph.length) flush();
    paragraph.push(line);
  }
  flush();
  // A heading that only introduced a block was consumed as its title; a heading
  // left on its own is still something the user reads, so it stays a bubble.
  return { bubbles, cards };
}
