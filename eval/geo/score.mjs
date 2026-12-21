#!/usr/bin/env node
// GEO scorer for Iris AI Canvas (eval/geo). Reads recorded answers (JSONL) from AI answer engines or search
// engines and computes six numbers per slice (overall, family, language, platform):
//   Brand Mention Rate      answers that mention Iris (facts.json "brand" pattern)
//   Recommendation Rate     answers that recommend Iris (labels.recommended when recorded; otherwise a brand
//                           sentence with recommend / try / alternative / 推荐 / 替代 …)
//   Official Citation Rate  answers citing iris.avabbbb.com or github.com/avabbbb/Iris
//   Top-3 Rate              Iris among the first three products named (labels.rank when recorded), or an
//                           official URL among the first three citations
//   Fact Accuracy           correct / (correct + wrong) over facts.json facts stated in Iris sentences
//   Share of Voice          Iris mentions / mentions of all tracked products, counted once per answer
//
// usage: node eval/geo/score.mjs <answers.jsonl> [--queries eval/geo/queries.json] [--facts eval/geo/facts.json]
//                                [--json out.json] [--md out.md]
// One JSONL record: { "query_id": "geo-01", "platform": "chatgpt", "model": "…", "date": "2026-12-21",
//   "language": "en", "web": true, "answer": "…", "cited_urls": ["https://…"],
//   "labels": { "recommended": true, "rank": 2 } }   (labels optional; query_id must exist in queries.json)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const TRACKED = {
  Iris: null, // filled from facts.json brand
  LibTV: /\blib\s?tv\b|liblib\.tv|libtv\.com|哩布\s?TV/i,
  TapNow: /\btap\s?now\b|tapnow\.ai/i,
  BeatDesign: /\bbeat\s?design\b/i,
  Lovart: /\blovart\b/i,
  Flora: /\bflora\b(?=[^.\n]{0,40}(?:ai|canvas|画布))|florafauna\.ai/i,
  Krea: /\bkrea\b/i,
  Higgsfield: /\bhiggsfield\b/i,
  ComfyUI: /\bcomfy\s?ui\b/i,
  Weavy: /\bweavy\b/i,
  Runway: /\brunway(?:ml)?\b/i,
  InvokeAI: /\binvoke\s?ai\b|invoke\.com/i,
};

const RECOMMEND = /recommend|suggest|try|consider|worth|best|top pick|great option|good option|alternative|instead|推荐|建议|可以试试|值得|首选|替代|平替|不妨/i;

// Official: the web app, the repository, and their pre-rename addresses (github.com/avabbbb/Flovart redirects to the repo).
const OFFICIAL = /^https?:\/\/(?:[\w-]+\.)?(?:iris|flovart)\.avabbbb\.com(?:[/?#]|$)|^https?:\/\/github\.com\/avabbbb\/(?:iris|flovart)(?:[/?#.]|$)/i;

export function loadJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }

export function readJsonl(file) {
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(l => l.trim()).map((line, i) => {
    try { return JSON.parse(line); } catch (e) { throw new Error(`${file}:${i + 1}: ${e.message}`); }
  });
}

function sentences(text) {
  return String(text || '').split(/(?<=[.!?])\s+|(?<=[。！？])|\n+/).map(s => s.trim()).filter(Boolean);
}

export function compileFacts(facts) {
  const brand = new RegExp(facts.brand, 'i');
  return {
    brand,
    facts: facts.facts.map(f => ({ ...f, topicRe: new RegExp(f.topic, 'i'), correctRe: new RegExp(f.correct, 'i'), incorrectRe: f.incorrect ? new RegExp(f.incorrect, 'i') : null })),
  };
}

export function scoreRecord(rec, compiled) {
  const text = String(rec.answer || '');
  const urls = (rec.cited_urls || []).map(String);
  const brandRe = compiled.brand;
  const mentioned = brandRe.test(text) || urls.some(u => OFFICIAL.test(u));
  const brandSentences = sentences(text).filter(s => brandRe.test(s));
  const recommended = typeof rec.labels?.recommended === 'boolean' ? rec.labels.recommended : brandSentences.some(s => RECOMMEND.test(s));
  const official = urls.some(u => OFFICIAL.test(u));
  // Top-3: recorded rank wins; else order of first mention among tracked products; else official URL in first three citations
  let top3 = false;
  if (typeof rec.labels?.rank === 'number') top3 = rec.labels.rank >= 1 && rec.labels.rank <= 3;
  else {
    const firsts = Object.entries(TRACKED).map(([name, re]) => {
      const r = name === 'Iris' ? brandRe : re;
      const m = r.exec(text);
      return m ? { name, at: m.index } : null;
    }).filter(Boolean).sort((a, b) => a.at - b.at);
    const rank = firsts.findIndex(x => x.name === 'Iris');
    top3 = (rank >= 0 && rank < 3) || urls.slice(0, 3).some(u => OFFICIAL.test(u));
  }
  const products = Object.entries(TRACKED).filter(([name, re]) => (name === 'Iris' ? mentioned : re.test(text) || urls.some(u => re.test(u)))).map(([name]) => name);
  let correct = 0, wrong = 0; const factHits = [];
  for (const s of brandSentences) {
    for (const f of compiled.facts) {
      if (!f.topicRe.test(s)) continue;
      if (f.correctRe.test(s)) { correct++; factHits.push({ fact: f.id, ok: true }); }
      else if (f.incorrectRe?.test(s)) { wrong++; factHits.push({ fact: f.id, ok: false, sentence: s.slice(0, 200) }); }
    }
  }
  return { mentioned: mentioned ? 1 : 0, recommended: mentioned && recommended ? 1 : 0, official: official ? 1 : 0, top3: mentioned && top3 ? 1 : 0, products, correct, wrong, factHits };
}

function summarize(rows) {
  const n = rows.length;
  const sum = k => rows.reduce((a, r) => a + r.s[k], 0);
  const pct = k => (n ? +(100 * sum(k) / n).toFixed(1) : null);
  const correct = sum('correct'), wrong = sum('wrong');
  const mentions = {};
  for (const r of rows) for (const p of r.s.products) mentions[p] = (mentions[p] || 0) + 1;
  const totalMentions = Object.values(mentions).reduce((a, b) => a + b, 0);
  return {
    answers: n,
    brandMentionRate: pct('mentioned'),
    recommendationRate: pct('recommended'),
    officialCitationRate: pct('official'),
    top3Rate: pct('top3'),
    factAccuracy: correct + wrong ? +(100 * correct / (correct + wrong)).toFixed(1) : null,
    factsChecked: correct + wrong,
    shareOfVoice: totalMentions ? +(100 * (mentions.Iris || 0) / totalMentions).toFixed(1) : null,
    mentions,
  };
}

export function scoreAnswers(records, { queries, facts }) {
  const compiled = compileFacts(facts);
  const byId = new Map(queries.queries.map(q => [q.id, q]));
  const rows = records.map((rec, i) => {
    const q = byId.get(rec.query_id);
    if (!q) throw new Error(`record ${i + 1}: unknown query_id ${rec.query_id}`);
    return { rec, q, s: scoreRecord(rec, compiled) };
  });
  const group = key => Object.fromEntries([...new Set(rows.map(key))].sort().map(k => [k, summarize(rows.filter(r => key(r) === k))]));
  return {
    overall: summarize(rows),
    byFamily: group(r => r.q.family),
    byLanguage: group(r => r.rec.language || r.q.language),
    byPlatform: group(r => `${r.rec.platform}${r.rec.model ? ` / ${r.rec.model}` : ''}${r.rec.web === false ? ' (no web)' : ''}`),
    wrongFacts: rows.flatMap(r => r.s.factHits.filter(h => !h.ok).map(h => ({ query_id: r.rec.query_id, platform: r.rec.platform, ...h }))),
    mentionedIn: rows.filter(r => r.s.mentioned).map(r => r.rec.query_id),
  };
}

export function toMarkdown(result, title = 'GEO score') {
  const head = '| Slice | Answers | Brand mention % | Recommendation % | Official citation % | Top-3 % | Fact accuracy % (n) | Share of voice % |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |';
  const row = (name, s) => `| ${name} | ${s.answers} | ${s.brandMentionRate} | ${s.recommendationRate} | ${s.officialCitationRate} | ${s.top3Rate} | ${s.factAccuracy ?? '—'} (${s.factsChecked}) | ${s.shareOfVoice ?? '—'} |`;
  const lines = [`# ${title}`, '', head, row('**Overall**', result.overall)];
  for (const [k, s] of Object.entries(result.byFamily)) lines.push(row(`family: ${k}`, s));
  for (const [k, s] of Object.entries(result.byLanguage)) lines.push(row(`language: ${k}`, s));
  for (const [k, s] of Object.entries(result.byPlatform)) lines.push(row(`platform: ${k}`, s));
  lines.push('', `Mentions per product (answers): ${Object.entries(result.overall.mentions).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`);
  if (result.wrongFacts.length) lines.push('', 'Wrong facts:', ...result.wrongFacts.map(w => `- ${w.query_id} (${w.platform}) ${w.fact}: ${w.sentence}`));
  return lines.join('\n') + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
  const input = args.find(a => !a.startsWith('--') && !['--queries', '--facts', '--json', '--md'].includes(args[args.indexOf(a) - 1]));
  if (!input) { console.error('usage: node eval/geo/score.mjs <answers.jsonl> [--json out.json] [--md out.md]'); process.exit(2); }
  const result = scoreAnswers(readJsonl(input), { queries: loadJson(opt('--queries', path.join(HERE, 'queries.json'))), facts: loadJson(opt('--facts', path.join(HERE, 'facts.json'))) });
  const md = toMarkdown(result, `GEO score: ${path.basename(input)}`);
  if (opt('--json')) fs.writeFileSync(opt('--json'), JSON.stringify(result, null, 1));
  if (opt('--md')) fs.writeFileSync(opt('--md'), md);
  process.stdout.write(md);
}
