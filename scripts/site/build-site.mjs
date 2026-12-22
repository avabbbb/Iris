// Static product pages for iris.avabbbb.com (SEO / GEO), generated at build time from docs/site/**/*.md.
//
// Why: the web app is a client-rendered SPA (HashRouter), so crawlers and AI readers that do not run
// JavaScript see only the boot loader. These pages are plain, semantic HTML that the Workers asset layer
// serves before the SPA fallback (an existing file always wins over not_found_handling; with the default
// html_handling "auto-trailing-slash", /about is served from about.html).
//
// Output (all relative to dist/): one .html per page at its `path` (e.g. /guides/x → guides/x.html),
// plus robots.txt, sitemap.xml, llms.txt and llms-full.txt. No framework: a tiny Markdown subset
// renderer below (headings, paragraphs, lists, tables, code, quotes, links, bold, inline code).
//
// Used by vite.config.ts (iris-static-site plugin, emitted into the bundle) and by
// `node scripts/site/build-site.mjs --out <dir>` for local checks.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SITE_URL = 'https://iris.avabbbb.com';
export const REPO_URL = 'https://github.com/avabbbb/Iris';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// ---------- front matter + markdown ----------

export function parseFrontMatter(source) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { meta: {}, body: source };
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!kv) continue;
    let value = kv[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    meta[kv[1]] = value;
  }
  return { meta, body: source.slice(match[0].length) };
}

export function escapeHtml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function inline(text) {
  const codes = [];
  let out = text.replace(/`([^`]+)`/g, (_, code) => {
    codes.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  out = escapeHtml(out);
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
    const external = /^https?:\/\//.test(href) && !href.startsWith(SITE_URL);
    return `<a href="${href}"${external ? ' rel="noopener"' : ''}>${label}</a>`;
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[Number(i)]);
}

function slugify(text) {
  return text.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

export function renderMarkdown(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const html = [];
  const headings = [];
  let i = 0;
  const isBlockStart = (line) => /^(#{1,4}\s|```|>\s?|\s*[-*]\s|\s*\d+\.\s|\|)/.test(line);
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (line.startsWith('```')) {
      const lang = line.slice(3).trim();
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) buf.push(lines[i++]);
      i++;
      html.push(`<pre><code${lang ? ` data-lang="${escapeHtml(lang)}"` : ''}>${escapeHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      const level = h[1].length;
      const text = inline(h[2].trim());
      const id = slugify(h[2]);
      if (level === 2) headings.push({ id, text: h[2].trim() });
      html.push(`<h${level}${level > 1 ? ` id="${id}"` : ''}>${text}</h${level}>`);
      i++;
      continue;
    }
    if (/^>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
      html.push(`<blockquote><p>${inline(buf.join(' '))}</p></blockquote>`);
      continue;
    }
    if (/^\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = (row) => row.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const head = cells(rows[0]);
      const body = rows.slice(/^\|\s*:?-{2,}/.test(rows[1] || '') ? 2 : 1).map(cells);
      html.push(`<div class="table"><table><thead><tr>${head.map(c => `<th scope="col">${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    const list = line.match(/^\s*([-*]|\d+\.)\s+/);
    if (list) {
      const ordered = /\d/.test(list[1]);
      const start = ordered ? Number.parseInt(list[1], 10) : 1;
      const items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        let item = lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, '');
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*]|\d+\.)\s+/.test(lines[i])) item += ' ' + lines[i++].trim();
        items.push(`<li>${inline(item)}</li>`);
      }
      html.push(`<${ordered ? `ol${start > 1 ? ` start="${start}"` : ''}` : 'ul'}>${items.join('')}</${ordered ? 'ol' : 'ul'}>`);
      continue;
    }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) buf.push(lines[i++].trim());
    if (buf.length) html.push(`<p>${inline(buf.join(' '))}</p>`);
    else i++;
  }
  return { html: html.join('\n'), headings };
}

// ---------- pages ----------

export function loadPages(root = ROOT) {
  const dir = path.join(root, 'docs/site');
  const files = [];
  const walk = (d) => {
    for (const name of fs.readdirSync(d).sort()) {
      const full = path.join(d, name);
      if (fs.statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.md') && name !== 'README.md') files.push(full);
    }
  };
  walk(dir);
  return files.map((file) => {
    const { meta, body } = parseFrontMatter(fs.readFileSync(file, 'utf8'));
    for (const key of ['path', 'title', 'description', 'lang', 'updated']) {
      if (!meta[key]) throw new Error(`docs/site: ${path.relative(root, file)} is missing front matter "${key}"`);
    }
    if (!/^\/[a-z0-9/-]+$/.test(meta.path)) throw new Error(`docs/site: bad path ${meta.path}`);
    return { ...meta, source: path.relative(root, file).replace(/\\/g, '/'), body };
  });
}

export function outputFileFor(pagePath) {
  return `${pagePath.replace(/^\//, '')}.html`;
}

const NAV = {
  en: [['/about', 'About'], ['/guides/claude-code-ai-canvas', 'Claude Code'], ['/guides/codex-image-video', 'Codex'], ['/guides/byok-ai-canvas', 'BYOK'], ['/compare/beatdesign', 'Compare'], [REPO_URL, 'GitHub']],
  'zh-CN': [['/zh/about', '介绍'], ['/guides/claude-code-ai-canvas', 'Claude Code'], ['/guides/codex-image-video', 'Codex'], ['/compare/libtv-alternative', '对比'], [REPO_URL, 'GitHub']],
};

const STYLE = `
:root{color-scheme:dark;--bg:#0a0a0b;--text:#f2f3f5;--text-2:#d4d7dd;--muted:#a8adb8;--subtle:#737884;--line:rgba(255,255,255,.09);--fill:rgba(255,255,255,.04)}
*{box-sizing:border-box}
html{background:var(--bg);-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text-2);font:16px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",sans-serif}
a{color:var(--text);text-decoration:underline;text-decoration-color:rgba(255,255,255,.3);text-underline-offset:3px}
a:hover{text-decoration-color:var(--text)}
a:focus-visible{outline:2px solid var(--text);outline-offset:2px;border-radius:2px}
.wrap{max-width:760px;margin:0 auto;padding:0 20px}
header.site{border-bottom:1px solid var(--line)}
header.site .wrap{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:56px;flex-wrap:wrap}
.brand{display:flex;align-items:center;gap:10px;color:var(--text);text-decoration:none;font-weight:600;letter-spacing:-.01em}
.brand img{width:24px;height:24px;border-radius:6px}
nav.site{display:flex;gap:16px;flex-wrap:wrap;font-size:14px}
nav.site a{color:var(--muted);text-decoration:none}
nav.site a:hover,nav.site a[aria-current]{color:var(--text)}
main{padding:40px 0 56px}
h1{color:var(--text);font-size:32px;line-height:1.2;letter-spacing:-.02em;margin:0 0 12px}
.lede{color:var(--muted);font-size:18px;margin:0 0 28px}
h2{color:var(--text);font-size:21px;line-height:1.3;margin:40px 0 12px;letter-spacing:-.01em}
h3{color:var(--text);font-size:17px;margin:28px 0 8px}
p,ul,ol{margin:0 0 16px}
li{margin:4px 0}
strong{color:var(--text);font-weight:600}
code{font:13.5px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:var(--fill);border:1px solid var(--line);border-radius:5px;padding:1px 5px;color:var(--text)}
pre{background:var(--fill);border:1px solid var(--line);border-radius:10px;padding:14px 16px;overflow:auto;margin:0 0 18px}
pre code{background:none;border:0;padding:0;white-space:pre}
blockquote{margin:0 0 18px;padding:2px 16px;border:1px solid var(--line);border-radius:10px;color:var(--muted)}
blockquote p{margin:10px 0}
.table{overflow-x:auto;margin:0 0 18px;border:1px solid var(--line);border-radius:10px}
table{border-collapse:collapse;width:100%;font-size:14.5px}
th,td{text-align:left;vertical-align:top;padding:9px 12px;border-bottom:1px solid var(--line)}
th{color:var(--text);font-weight:600}
tr:last-child td{border-bottom:0}
.meta{color:var(--subtle);font-size:13px;margin:0 0 28px}
footer.site{border-top:1px solid var(--line);color:var(--subtle);font-size:13px;padding:24px 0 40px}
footer.site p{margin:0 0 6px}
footer.site a{color:var(--muted)}
@media (max-width:560px){h1{font-size:26px}.lede{font-size:16.5px}main{padding:28px 0 40px}}
`.replace(/\n/g, '');

function absolute(p) { return `${SITE_URL}${p}`; }

function jsonLd(page, pages) {
  const graph = [
    {
      '@type': 'WebPage',
      '@id': `${absolute(page.path)}#page`,
      url: absolute(page.path),
      name: page.title,
      description: page.description,
      inLanguage: page.lang,
      dateModified: page.updated,
      isPartOf: { '@id': `${SITE_URL}/#website` },
      about: { '@id': `${SITE_URL}/#software` },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Iris AI Canvas', item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: page.title, item: absolute(page.path) },
      ],
    },
  ];
  if (page.kind === 'guide') {
    graph[0]['@type'] = ['WebPage', 'TechArticle'];
    graph[0].headline = page.title;
    graph[0].author = { '@type': 'Person', name: 'avabbbb', url: 'https://github.com/avabbbb' };
  }
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph });
}

function placeToc(html, toc) {
  if (!toc) return html;
  // after the title and its first paragraph (the lede), before the first section
  const h1 = html.indexOf('</h1>');
  const firstP = h1 >= 0 ? html.indexOf('</p>', h1) : -1;
  const at = firstP >= 0 ? firstP + 4 : (h1 >= 0 ? h1 + 5 : 0);
  return `${html.slice(0, at)}\n${toc}${html.slice(at)}`;
}

export function renderPage(page, pages) {
  const { html, headings } = renderMarkdown(page.body);
  const zh = page.lang.startsWith('zh');
  const nav = (NAV[page.lang] || NAV.en)
    .map(([href, label]) => `<a href="${href}"${href === page.path ? ' aria-current="page"' : ''}>${escapeHtml(label)}</a>`)
    .join('');
  const alternate = page.alternate ? pages.find(p => p.path === page.alternate) : null;
  const hreflang = alternate
    ? [page, alternate].map(p => `<link rel="alternate" hreflang="${p.lang}" href="${absolute(p.path)}">`).join('') +
      `<link rel="alternate" hreflang="x-default" href="${absolute((page.lang === 'en' ? page : alternate).path)}">`
    : '';
  const toc = headings.length >= 4
    ? `<nav aria-label="${zh ? '本页目录' : 'On this page'}" class="meta">${zh ? '本页：' : 'On this page: '}${headings.map(h => `<a href="#${h.id}">${escapeHtml(h.text)}</a>`).join(' · ')}</nav>`
    : '';
  const switchLink = alternate ? ` · <a href="${alternate.path}" hreflang="${alternate.lang}">${alternate.lang.startsWith('zh') ? '简体中文' : 'English'}</a>` : '';
  return `<!DOCTYPE html>
<html lang="${page.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(page.title)}</title>
<meta name="description" content="${escapeHtml(page.description)}">
<link rel="canonical" href="${absolute(page.path)}">
${hreflang}
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#0a0a0b">
<meta property="og:type" content="${page.kind === 'guide' ? 'article' : 'website'}">
<meta property="og:site_name" content="Iris AI Canvas">
<meta property="og:title" content="${escapeHtml(page.title)}">
<meta property="og:description" content="${escapeHtml(page.description)}">
<meta property="og:url" content="${absolute(page.path)}">
<meta property="og:image" content="${SITE_URL}/apple-touch-icon.png">
<meta property="og:locale" content="${zh ? 'zh_CN' : 'en_US'}">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${escapeHtml(page.title)}">
<meta name="twitter:description" content="${escapeHtml(page.description)}">
<link rel="icon" type="image/png" href="/favicon.png">
<script type="application/ld+json">${jsonLd(page, pages)}</script>
<style>${STYLE}</style>
</head>
<body>
<header class="site"><div class="wrap"><a class="brand" href="/"><img src="/logo-64.png" alt="" width="24" height="24">Iris AI Canvas</a><nav class="site" aria-label="${zh ? '站点' : 'Site'}">${nav}</nav></div></header>
<main><article class="wrap">
${placeToc(html, toc)}
</article></main>
<footer class="site"><div class="wrap">
<p>${zh ? 'Iris AI Canvas：开源、本地优先的 AI 无限画布，Coding Agent 的可视化工作区。原名 Flovart。' : 'Iris AI Canvas: an open-source, local-first AI infinite canvas and the visual workspace for coding agents. Formerly Flovart.'}</p>
<p><a href="/">${zh ? '打开 Iris' : 'Open Iris'}</a> · <a href="${REPO_URL}">github.com/avabbbb/Iris</a> · MIT${switchLink}</p>
<p>${zh ? '更新于' : 'Updated'} ${escapeHtml(page.updated)} · ${zh ? '来源' : 'Source'}: <a href="${REPO_URL}/blob/main/${page.source}">${page.source}</a></p>
</div></footer>
</body>
</html>
`;
}

// ---------- robots / sitemap / llms ----------

// Training-only crawlers: opted out of AI training (Disallow: /). Answer / search crawlers stay allowed.
export const TRAINING_BOTS = [
  'GPTBot', 'ClaudeBot', 'anthropic-ai', 'Google-Extended', 'Applebot-Extended', 'CCBot', 'Bytespider',
  'meta-externalagent', 'cohere-ai', 'Diffbot', 'MistralAI-Training', 'Amazonbot', 'GoogleOther', 'Google-CloudVertexBot',
];
// Search engines and AI search / answer bots (well-known user agents only): explicitly allowed.
export const SEARCH_BOTS = [
  'Googlebot', 'Bingbot', 'Baiduspider', 'OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Perplexity-User',
  'Claude-SearchBot', 'Claude-User', 'KimiBot', 'PetalBot', 'Applebot', 'DuckDuckBot', 'YandexBot', 'Sogou web spider', '360Spider',
];
export const CONTENT_SIGNAL = 'search=yes, ai-train=no, use=reference';

export function renderRobots() {
  const allow = SEARCH_BOTS.map(bot => `User-agent: ${bot}\nAllow: /\nDisallow: /api/\n`).join('\n');
  const deny = TRAINING_BOTS.map(bot => `User-agent: ${bot}\nDisallow: /\n`).join('\n');
  return `# Origin robots.txt for iris.avabbbb.com (generated by scripts/site/build-site.mjs).
# Search engines and AI search / answer engines may read every public page and cite it.
# Content is not offered for AI model training: training-only crawlers are disallowed below,
# and the Content-Signal line says the same to crawlers that read it (https://contentsignals.org/).
User-agent: *
Content-Signal: ${CONTENT_SIGNAL}
Allow: /
Disallow: /api/

# Search and answer bots: allowed.
${allow}
# Training-only crawlers: disallowed.
${deny}
Sitemap: ${SITE_URL}/sitemap.xml
`;
}

export function sitemapUrls(pages) {
  return [{ loc: `${SITE_URL}/`, lastmod: latest(pages) }, ...pages.map(p => ({ loc: absolute(p.path), lastmod: p.updated, page: p }))];
}

function latest(pages) { return pages.map(p => p.updated).sort().at(-1); }

export function renderSitemap(pages) {
  const urls = sitemapUrls(pages).map(({ loc, lastmod, page }) => {
    const alt = page?.alternate ? pages.find(p => p.path === page.alternate) : null;
    const links = alt
      ? [page, alt].map(p => `\n    <xhtml:link rel="alternate" hreflang="${p.lang}" href="${absolute(p.path)}"/>`).join('')
      : '';
    return `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>${links}\n  </url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`;
}

export function renderLlms(pages) {
  const list = (kind) => pages.filter(p => p.kind === kind).map(p => `- [${p.title}](${absolute(p.path)}): ${p.description}`).join('\n');
  return `# Iris AI Canvas

> Iris AI Canvas (formerly Flovart) is an open-source (MIT), local-first AI infinite canvas for image and video generation, and the visual workspace for coding agents such as Codex and Claude Code. Bring your own model keys (BYOK). 开源、本地优先的 AI 无限画布。

- Web app: ${SITE_URL}/
- Source code: ${REPO_URL}
- License: MIT. Version 0.1.1 (closed beta). Author handle: avabbbb.
- Projects, assets and keys stay in the user's browser (or the desktop app); there is no Iris account and no Iris credits.
- Coding agents connect through the Iris CLI + Agent Skill (Codex CLI: Beta; Claude Code, OpenCode, WorkBuddy, stdio MCP: Experimental).
- Status labels follow ${REPO_URL}/blob/main/SUPPORT_MATRIX.md. Do not describe Experimental or Planned items as stable.

## Product facts

${list('about')}

## Guides

${list('guide')}

## Comparisons

${list('compare')}

## Optional

- [Full text of these pages](${SITE_URL}/llms-full.txt)
- [README](${REPO_URL}#readme)
- [Support matrix](${REPO_URL}/blob/main/SUPPORT_MATRIX.md)
- [Changelog](${REPO_URL}/blob/main/CHANGELOG.md)
`;
}

export function renderLlmsFull(pages) {
  const parts = pages.map(p => `\n\n---\n\nURL: ${absolute(p.path)}\nLanguage: ${p.lang}\nUpdated: ${p.updated}\n\n${p.body.trim()}`);
  return `# Iris AI Canvas: full text of the public pages\n\nSource: ${REPO_URL} (docs/site). Generated at build time.${parts.join('')}\n`;
}

/** Every generated file: [{ fileName, source }]. */
export function buildSite(root = ROOT) {
  const pages = loadPages(root);
  const seen = new Set();
  for (const p of pages) {
    if (seen.has(p.path)) throw new Error(`docs/site: duplicate path ${p.path}`);
    seen.add(p.path);
    if (p.alternate && !pages.some(q => q.path === p.alternate)) throw new Error(`docs/site: ${p.path} alternate ${p.alternate} not found`);
  }
  return [
    ...pages.map(p => ({ fileName: outputFileFor(p.path), source: renderPage(p, pages) })),
    { fileName: 'robots.txt', source: renderRobots() },
    { fileName: 'sitemap.xml', source: renderSitemap(pages) },
    { fileName: 'llms.txt', source: renderLlms(pages) },
    { fileName: 'llms-full.txt', source: renderLlmsFull(pages) },
  ];
}

/**
 * Vite plugin: emits the static site into the production bundle (dist/).
 * @returns {{ name: string, apply: 'build', generateBundle(this: { emitFile(file: { type: 'asset', fileName: string, source: string }): string }): void }}
 */
export function staticSitePlugin() {
  return {
    name: 'iris-static-site',
    apply: 'build',
    generateBundle() {
      for (const file of buildSite()) this.emitFile({ type: 'asset', fileName: file.fileName, source: file.source });
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outIndex = process.argv.indexOf('--out');
  const out = path.resolve(outIndex > 0 ? process.argv[outIndex + 1] : path.join(ROOT, 'dist'));
  for (const file of buildSite()) {
    const target = path.join(out, file.fileName);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.source);
    console.log('wrote', path.relative(ROOT, target));
  }
}
