// SEO / GEO guard (2026-12-21): the document shell and the static product pages stay crawlable.
// The same checks run on the real build in CI (`npm run site:check` after `npm run build`).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildSite, loadPages, renderMarkdown, outputFileFor, renderRobots, SEARCH_BOTS, TRAINING_BOTS } from '../scripts/site/build-site.mjs';
import { checkIndexHtml, checkSiteDir, checkRobots, parseRobots, robotsGroupFor } from '../scripts/site/check-site.mjs';

type Page = { path: string; lang: string; kind: string; title: string; description: string; body: string; alternate?: string; updated: string };
type SiteFile = { fileName: string; source: string };

const REQUIRED_PATHS = [
  '/about', '/zh/about',
  '/guides/claude-code-ai-canvas', '/guides/codex-image-video', '/guides/byok-ai-canvas',
  '/compare/libtv-alternative', '/compare/tapnow-alternative', '/compare/beatdesign',
];

const allPages = () => loadPages() as unknown as Page[];

function buildInto(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-site-'));
  for (const file of buildSite() as SiteFile[]) {
    const target = path.join(dir, file.fileName);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.source);
  }
  fs.copyFileSync('index.html', path.join(dir, 'index.html'));
  for (const name of fs.readdirSync('public')) {
    const src = path.join('public', name);
    if (fs.statSync(src).isFile()) fs.copyFileSync(src, path.join(dir, name));
  }
  return dir;
}

describe('site SEO / GEO guard', () => {
  it('index.html carries title, description, JSON-LD and the static summary inside #root (React replaces it)', () => {
    expect(checkIndexHtml(fs.readFileSync('index.html', 'utf8'))).toEqual([]);
  });

  it('the generated site passes the same guard CI runs on dist/', () => {
    expect(checkSiteDir(buildInto())).toEqual([]);
  });

  it('has every required public page, with matching zh / en alternates', () => {
    const pages = allPages();
    const paths = pages.map(p => p.path);
    for (const p of REQUIRED_PATHS) expect(paths, p).toContain(p);
    const about = pages.find(p => p.path === '/about')!;
    const zh = pages.find(p => p.path === '/zh/about')!;
    expect(about.alternate).toBe('/zh/about');
    expect(zh.alternate).toBe('/about');
    expect(zh.lang).toBe('zh-CN');
    expect(outputFileFor('/guides/x')).toBe('guides/x.html');
  });

  it('comparison pages cite their sources with a checked date and never invent benchmarks', () => {
    for (const page of (allPages()).filter(p => p.kind === 'compare')) {
      expect(page.body, page.path).toMatch(/## Sources \(checked \d{4}-\d{2}-\d{2}\)/);
      expect(page.body, page.path).toMatch(/data pending/);
      expect(page.body, page.path).toMatch(/\]\(https:\/\/(?!github\.com\/avabbbb)/); // at least one competitor source link
    }
  });

  it('pages name the brand and category, and the author only as the handle', () => {
    for (const page of allPages()) {
      expect(page.title + page.body, page.path).toMatch(/Iris AI Canvas|Iris AI 画布/);
      expect(page.description.length, page.path).toBeGreaterThan(60);
      expect(page.description.length, page.path).toBeLessThan(300);
    }
    const llms = (buildSite() as SiteFile[]).find(f => f.fileName === 'llms.txt')!.source;
    expect(llms).toMatch(/formerly Flovart/);
    expect(llms).toMatch(/Author handle: avabbbb\./);
  });

  it('commands quoted on the pages are real iris CLI commands', () => {
    const real = new Set(['login', 'link', 'ensure', 'status', 'start', 'workflow.inspect', 'workflow.selection.get', 'workflow.apply', 'workflow.cost.estimate', 'workflow.node.run', 'workflow.media.import', 'workflow.export', 'command.schema']);
    const handoff = fs.readFileSync('components/agent/agentHandoffPrompt.ts', 'utf8');
    for (const page of allPages()) {
      for (const [, cmd] of page.body.matchAll(/npm run iris:cli -- ([a-z.]+)/g)) {
        expect(real.has(cmd), `${page.path}: ${cmd}`).toBe(true);
        if (cmd !== 'start') expect(handoff, cmd).toContain(cmd === 'login' ? 'login web' : cmd);
      }
    }
  });

  it('robots.txt allows search / answer bots and keeps the AI-training opt-out (2026-12-22)', () => {
    const robots = renderRobots() as string;
    expect(checkRobots(robots)).toEqual([]);
    expect(robots).toMatch(/^User-agent: \*\nContent-Signal: search=yes, ai-train=no, use=reference\nAllow: \/\nDisallow: \/api\/$/m);
    expect(robots).toContain('Sitemap: https://iris.avabbbb.com/sitemap.xml');
    const groups = parseRobots(robots);
    const rules = (bot: string) => robotsGroupFor(groups, bot)!.rules.map((r: { field: string; value: string }) => `${r.field}:${r.value}`);
    for (const bot of ['Googlebot', 'Bingbot', 'Baiduspider', 'OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Perplexity-User',
      'Claude-SearchBot', 'Claude-User', 'KimiBot', 'PetalBot', 'Applebot', 'DuckDuckBot', 'YandexBot', 'Sogou web spider', '360Spider']) {
      expect(SEARCH_BOTS, bot).toContain(bot);
      expect(rules(bot), bot).toContain('allow:/');
      expect(rules(bot), bot).not.toContain('disallow:/');
      expect(robotsGroupFor(groups, bot)!.agents, bot).toEqual([bot.toLowerCase()]);
    }
    for (const bot of ['GPTBot', 'ClaudeBot', 'anthropic-ai', 'Google-Extended', 'Applebot-Extended', 'CCBot', 'Bytespider',
      'meta-externalagent', 'cohere-ai', 'Diffbot', 'MistralAI-Training', 'Amazonbot', 'GoogleOther', 'Google-CloudVertexBot']) {
      expect(TRAINING_BOTS, bot).toContain(bot);
      expect(rules(bot), bot).toEqual(['disallow:/']);
    }
    for (const bot of SEARCH_BOTS as string[]) expect(TRAINING_BOTS, bot).not.toContain(bot);
  });

  it('the robots guard catches a training bot let back in or a search bot blocked', () => {
    const base = renderRobots() as string;
    expect(checkRobots(base.replace('User-agent: GPTBot\nDisallow: /\n', ''))).toContain('robots.txt: training crawler GPTBot must be disallowed');
    expect(checkRobots(base.replace('User-agent: KimiBot\nAllow: /', 'User-agent: KimiBot\nDisallow: /'))).toContain('robots.txt: search / answer bot KimiBot must be allowed');
    expect(checkRobots(base.replace(/Content-Signal:.*\n/, '')).join('\n')).toMatch(/Content-Signal/);
    // a Cloudflare-style managed block that disallows a search bot is caught too
    expect(checkRobots('User-agent: Baiduspider\nDisallow: /\n\n' + base)).toContain('robots.txt: search / answer bot Baiduspider must be allowed');
  });

  it('the guard catches the SPA fallback answering for robots.txt / sitemap.xml', () => {
    const dir = buildInto();
    const shell = fs.readFileSync('index.html', 'utf8');
    fs.writeFileSync(path.join(dir, 'robots.txt'), shell);
    fs.rmSync(path.join(dir, 'guides/byok-ai-canvas.html'));
    const problems = checkSiteDir(dir).join('\n');
    expect(problems).toMatch(/robots\.txt is HTML/);
    expect(problems).toMatch(/has no built file guides\/byok-ai-canvas\.html/);
  });

  it('the markdown renderer escapes HTML and keeps ordered-list numbering across code blocks', () => {
    const { html } = renderMarkdown('1. a\n\n```\n<x>\n```\n\n2. b\n\nplain <b> & [l](/about)');
    expect(html).toContain('<pre><code>&lt;x&gt;</code></pre>');
    expect(html).toContain('<ol start="2"><li>b</li></ol>');
    expect(html).toContain('plain &lt;b&gt; &amp; <a href="/about">l</a>');
  });
});
