// GEO scorer (eval/geo): fixed 50-query set and the six metrics on a synthetic transcript.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { scoreAnswers, toMarkdown } from '../eval/geo/score.mjs';

const queries = JSON.parse(fs.readFileSync('eval/geo/queries.json', 'utf8'));
const facts = JSON.parse(fs.readFileSync('eval/geo/facts.json', 'utf8'));

describe('GEO eval', () => {
  it('has 50 fixed queries in the agreed families, zh and en', () => {
    expect(queries.queries).toHaveLength(50);
    expect(queries.families).toEqual({ brand: 5, category: 10, competitor_alternative: 10, agent_integration: 10, creative_scenario: 10, comparison: 5 });
    const langs = new Set(queries.queries.map((q: { language: string }) => q.language));
    expect([...langs].sort()).toEqual(['en', 'zh']);
    expect(new Set(queries.queries.map((q: { id: string }) => q.id)).size).toBe(50);
  });

  it('computes mention, recommendation, citation, top-3, fact accuracy and share of voice', () => {
    const records = [
      { query_id: 'geo-16', platform: 'test', language: 'en', web: true, answer: 'Try Iris AI Canvas, an open-source MIT licensed canvas (formerly Flovart). LibTV and TapNow are hosted.', cited_urls: ['https://iris.avabbbb.com/compare/libtv-alternative', 'https://www.liblib.tv/'] },
      { query_id: 'geo-17', platform: 'test', language: 'zh', web: true, answer: 'LibTV、TapNow、Lovart 都可以。Iris AI 画布是 Apache 协议的项目。', cited_urls: ['https://www.liblib.tv/'] },
      { query_id: 'geo-18', platform: 'test', language: 'en', web: false, answer: 'TapNow is a hosted canvas.', cited_urls: [] },
      { query_id: 'geo-19', platform: 'test', language: 'zh', web: true, answer: 'TapNow 平替', cited_urls: [], labels: { recommended: true, rank: 1 } },
    ];
    const r = scoreAnswers(records, { queries, facts });
    expect(r.overall.answers).toBe(4);
    expect(r.overall.brandMentionRate).toBe(50);
    expect(r.overall.recommendationRate).toBe(25); // labels on a record without a mention do not count
    expect(r.overall.officialCitationRate).toBe(25);
    expect(r.overall.top3Rate).toBe(25); // second answer names Iris fourth
    expect(r.overall.factsChecked).toBe(4); // MIT, open source, Flovart right; Apache wrong
    expect(r.overall.factAccuracy).toBe(75);
    expect(r.wrongFacts.map((w: { fact: string }) => w.fact)).toEqual(['license']);
    expect(r.overall.mentions.Iris).toBe(2);
    expect(r.overall.shareOfVoice).toBeCloseTo(100 * 2 / (2 + 2 + 4 + 1), 1);
    // the pre-rename repository address redirects to the same repo, so it counts as official
    expect(scoreAnswers([{ query_id: 'geo-03', platform: 't', language: 'en', answer: 'Flovart AI canvas', cited_urls: ['https://github.com/avabbbb/Flovart'] }], { queries, facts }).overall.officialCitationRate).toBe(100);
    expect(toMarkdown(r)).toMatch(/\| \*\*Overall\*\* \| 4 \|/);
  });
});
