// SEO / GEO guard for the built web app (dist/). Run after `vite build`:
//   node scripts/site/check-site.mjs [distDir]      (npm run site:check)
// Fails when the crawlable document shell or the static pages regress:
//   - dist/index.html keeps its title, description, canonical, JSON-LD and the static summary inside #root
//     (after the boot loader, so React replaces it on mount);
//   - robots.txt, sitemap.xml, llms.txt and llms-full.txt exist and are not the SPA HTML;
//   - robots.txt allows search / answer bots, disallows training-only crawlers, and carries the Content-Signal line;
//   - every sitemap URL maps to a built file, and every page links only to pages that exist.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_URL, REPO_URL, TRAINING_BOTS, SEARCH_BOTS, CONTENT_SIGNAL } from './build-site.mjs';

export const INDEX_TITLE = 'Iris AI Canvas — open-source AI infinite canvas for coding agents';
export const SUMMARY_MARKERS = [
  'Iris AI Canvas</strong> is an open-source, local-first AI infinite canvas',
  '开源、本地优先的 AI 无限画布',
];

const isHtml = (text) => /^\s*<!doctype html|<html[\s>]/i.test(text);

function jsonLdBlocks(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
}

function graphNodes(blocks) {
  return blocks.flatMap(b => (b['@graph'] ? b['@graph'] : [b]));
}

export function checkIndexHtml(html) {
  const problems = [];
  const need = (ok, msg) => { if (!ok) problems.push(`index.html: ${msg}`); };
  need(html.includes(`<title>${INDEX_TITLE}</title>`), 'title missing or changed');
  need(/<meta name="description" content="[^"]{80,}"/.test(html), 'meta description missing or too short');
  need(html.includes('<link rel="canonical" href="https://iris.avabbbb.com/"'), 'canonical missing');
  need(/<meta property="og:title"/.test(html) && /<meta name="twitter:card"/.test(html), 'Open Graph / Twitter tags missing');
  let nodes = [];
  try { nodes = graphNodes(jsonLdBlocks(html)); } catch (e) { problems.push(`index.html: JSON-LD does not parse (${e.message})`); }
  const app = nodes.find(n => [].concat(n['@type']).includes('SoftwareApplication'));
  const code = nodes.find(n => [].concat(n['@type']).includes('SoftwareSourceCode'));
  need(!!app, 'JSON-LD SoftwareApplication missing');
  need(!!code && code.codeRepository === REPO_URL, 'JSON-LD SoftwareSourceCode.codeRepository must be the GitHub repo');
  need(!!app && [].concat(app.alternateName).includes('Flovart'), 'JSON-LD alternateName must include Flovart');
  need(!!app && /MIT/.test(app.license || ''), 'JSON-LD license must be MIT');
  for (const n of [app, code].filter(Boolean)) need(n.author?.name === 'avabbbb', 'JSON-LD author must be the handle avabbbb');
  const root = html.indexOf('<div id="root">');
  const boot = html.indexOf('class="iris-boot"', root);
  need(root >= 0 && boot > root, 'boot loader must stay the first child of #root');
  for (const marker of SUMMARY_MARKERS) {
    need(boot > 0 && html.indexOf(marker, boot) > boot, `static summary text missing inside #root: "${marker.slice(0, 40)}…"`);
  }
  need(/<noscript><style>#root > \.iris-boot \{ display: none; \}/.test(html), 'noscript rule that shows the summary without JavaScript is missing');
  return problems;
}

// Parse robots.txt into groups: { agents: [lowercased], rules: [{ field, value }] } (RFC 9309 grouping).
export function parseRobots(text) {
  const groups = [];
  let cur = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const field = line.slice(0, i).trim().toLowerCase();
    const value = line.slice(i + 1).trim();
    if (field === 'user-agent') {
      if (!lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (cur && field !== 'sitemap') cur.rules.push({ field, value });
    }
  }
  return groups;
}

// The group that governs a bot: its own named group, else the * group.
export function robotsGroupFor(groups, bot) {
  const name = bot.toLowerCase();
  return groups.find(g => g.agents.includes(name)) || groups.find(g => g.agents.includes('*')) || null;
}

const has = (group, field, value) => !!group && group.rules.some(r => r.field === field && r.value === value);

export function checkRobots(robots) {
  const problems = [];
  const groups = parseRobots(robots);
  const star = groups.find(g => g.agents.includes('*'));
  if (!has(star, 'allow', '/')) problems.push('robots.txt: User-agent: * must Allow: /');
  if (!has(star, 'disallow', '/api/')) problems.push('robots.txt: User-agent: * must Disallow: /api/');
  if (!has(star, 'content-signal', CONTENT_SIGNAL)) problems.push(`robots.txt: User-agent: * must carry Content-Signal: ${CONTENT_SIGNAL}`);
  for (const bot of SEARCH_BOTS) {
    const g = robotsGroupFor(groups, bot);
    if (!has(g, 'allow', '/') || has(g, 'disallow', '/')) problems.push(`robots.txt: search / answer bot ${bot} must be allowed`);
  }
  for (const bot of TRAINING_BOTS) {
    const g = robotsGroupFor(groups, bot);
    if (!g || g.agents.includes('*') || !has(g, 'disallow', '/') || has(g, 'allow', '/')) problems.push(`robots.txt: training crawler ${bot} must be disallowed`);
  }
  if (!robots.includes(`Sitemap: ${SITE_URL}/sitemap.xml`)) problems.push('robots.txt Sitemap line missing');
  return problems;
}

export function checkSiteDir(dir) {
  const problems = [];
  const read = (rel) => { const f = path.join(dir, rel); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null; };
  const index = read('index.html');
  if (index == null) problems.push('index.html missing'); else problems.push(...checkIndexHtml(index));
  for (const rel of ['robots.txt', 'sitemap.xml', 'llms.txt', 'llms-full.txt']) {
    const text = read(rel);
    if (text == null) { problems.push(`${rel} missing`); continue; }
    if (isHtml(text)) problems.push(`${rel} is HTML (SPA fallback?)`);
  }
  problems.push(...checkRobots(read('robots.txt') || ''));
  if (!(read('llms.txt') || '').startsWith('# Iris AI Canvas')) problems.push('llms.txt must start with "# Iris AI Canvas"');
  const sitemap = read('sitemap.xml') || '';
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  if (locs.length < 9) problems.push(`sitemap.xml lists ${locs.length} URLs, expected at least 9`);
  const known = new Set();
  for (const loc of locs) {
    if (!loc.startsWith(`${SITE_URL}/`)) { problems.push(`sitemap URL off-site: ${loc}`); continue; }
    const p = loc.slice(SITE_URL.length);
    const file = p === '/' ? 'index.html' : `${p.slice(1)}.html`;
    known.add(p);
    const html = read(file);
    if (html == null) { problems.push(`sitemap URL ${loc} has no built file ${file}`); continue; }
    if (p === '/') continue;
    const need = (ok, msg) => { if (!ok) problems.push(`${file}: ${msg}`); };
    need(new RegExp(`<link rel="canonical" href="${loc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}">`).test(html), 'canonical must equal its sitemap URL');
    need(/<title>[^<]{20,}<\/title>/.test(html), 'title missing');
    need(/<meta name="description" content="[^"]{60,}">/.test(html), 'description missing or short');
    need(/<h1>/.test(html), 'h1 missing');
    try { jsonLdBlocks(html); } catch { problems.push(`${file}: JSON-LD does not parse`); }
    need(!/<script(?![^>]*application\/ld\+json)/.test(html), 'static pages must not load scripts');
  }
  // internal links on static pages must resolve
  for (const loc of locs) {
    const p = loc.slice(SITE_URL.length);
    if (p === '/') continue;
    const html = read(`${p.slice(1)}.html`) || '';
    for (const [, href] of html.matchAll(/href="(\/[^"#]*)/g)) {
      if (href === '/' || known.has(href) || fs.existsSync(path.join(dir, href.slice(1)))) continue;
      problems.push(`${p}: broken internal link ${href}`);
    }
  }
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.resolve(process.argv[2] || 'dist');
  const problems = checkSiteDir(dir);
  if (problems.length) {
    console.error(`Site SEO guard: ${problems.length} problem(s)\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }
  console.log(`Site SEO guard: ${dir} OK`);
}
