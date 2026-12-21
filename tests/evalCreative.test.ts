// @vitest-environment node
// 创作 brief 评测（改编自 Cinetic 的评测设计，MIT）：briefs.json 的格式和标签、媒体探针（用 ffmpeg 现做的小样片，
// 没有 ffmpeg 时跳过）、冻结基线和检查漂移、规则台账、回合报告的固定章节、A/B 理由的口味 / 手艺分流。全部离线、不花钱。
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { creativeFindings } from '../eval/analysis/creative-findings.mjs';
import { creativeChecksVersion } from '../eval/lib/checks-version.mjs';
import { FROZEN_FILE, freezeOutputs, gradeDrift, verifyFrozen } from '../eval/creative/frozen.mjs';
import { HOUSE_RULES, HOUSE_RULES_VERSION } from '../eval/creative/house-rules.mjs';
import { CHECKS, DELIVERABLE_ONLY, deliveryScope, evaluateMeasure, hasFfmpeg, libraryProfile, parseCsv, parseSrt, probeBriefRun, probeFile, probeLibrary, summarizeChecks, VERIFIER } from '../eval/creative/probe.mjs';
import { briefErrors, briefStats, ledgerErrors, planCreativeRound } from '../eval/creative/round.mjs';
import { buildRoundReport, exampleRoundData, REPORT_SECTIONS } from '../eval/creative/round-report.mjs';
import { GEN_COMPARISON_SCHEMA, genComparisonError, genPairId, latestGenComparisons } from '../eval/review/gen-shape.mjs';

const root = resolve(__dirname, '..');
const read = (path: string) => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
const briefs = read('eval/creative/briefs.json');
const config = read('eval/experiments/creative-cinetic.json');

describe('creative briefs (eval/creative/briefs.json)', () => {
  it('is the skill-creator evals shape with aligned tags, 12–19 expectations each, a safety gate each, probes that exist', () => {
    expect(briefs.evals).toHaveLength(8);
    expect(briefErrors(briefs, { knownChecks: new Set(Object.keys(CHECKS)) })).toEqual([]);
    for (const entry of briefs.evals) {
      for (const key of ['id', 'name', 'prompt', 'expected_output', 'files', 'expectations']) expect(entry).toHaveProperty(key);
      expect(entry.expectations.every((text: unknown) => typeof text === 'string')).toBe(true);
    }
  });

  it('covers the real Iris use cases, splits brief vs convention, and keeps numbers in the measured items', () => {
    const names = briefs.evals.map((entry: { name: string }) => entry.name);
    expect(names).toEqual(['still-mad-music', 'iris-launch-film', 'character-poster-set', 'storyboard-shotlist', 'vertical-short', 'brand-supplied-sting', 'local-media-edit', 'calm-update-video']);
    const stats = briefStats(briefs);
    for (const row of stats) {
      expect(row.brief).toBeGreaterThan(0);
      expect(row.convention).toBeGreaterThan(0);
      expect(row.measured).toBeGreaterThan(0);
    }
    const launch = briefs.evals.find((entry: { name: string }) => entry.name === 'iris-launch-film');
    expect(launch.prompt).toMatch(/Iris 下个版本/);
    expect(launch.expectations.join('\n')).toMatch(/前 25% 时长/);
    const brand = briefs.evals.find((entry: { name: string }) => entry.name === 'brand-supplied-sting');
    expect(brand.expectation_tags.filter((tag: { override?: string }) => tag.override)).toHaveLength(2);
    expect(brand.expectations.join('\n')).toMatch(/#F3EAD8/);
    // measured expectations carry their threshold as a number (a few are yes / no facts: decodes, parses, unchanged)
    const measuredTexts = briefs.evals.flatMap((entry: { expectations: string[]; expectation_tags: Array<{ kind: string }> }) => entry.expectations.filter((_, at) => entry.expectation_tags[at].kind === 'measured'));
    expect(measuredTexts.filter((text: string) => /\d/.test(text)).length / measuredTexts.length).toBeGreaterThan(0.85);
    expect(JSON.stringify(briefs)).not.toMatch(/评分|打分/);
  });
});

describe('probe checks on facts (no ffmpeg needed)', () => {
  const video = { exists: true, decodes: true, kind: 'video', width: 1920, height: 1080, fps: 30, constantFps: true, duration: 25.2, color: { space: 'bt709', primaries: 'bt709', transfer: 'bt709', range: 'tv' }, black: { runs: 0, longestSec: 0, totalSec: 0, firstStart: null }, motion: { frames: 756, stutterCount: 3, stutterRatio: 0.004, medianMovingStep: 2, seam: 2.5 }, audio: { lufs: -14.6, truePeakDbtp: -1.4, tail50msDb: -52 } };
  it('passes, fails and says unknown with the measured value next to the expectation', () => {
    expect(evaluateMeasure({ check: 'size', width: 1920, height: 1080 }, video)).toMatchObject({ status: 'pass', measured: '1920×1080' });
    expect(evaluateMeasure({ check: 'duration', value: 25, tol: 0.1 }, video)).toMatchObject({ status: 'fail', measured: '25.2 s' });
    expect(evaluateMeasure({ check: 'lufs', target: -14, tol: 1.5 }, video).status).toBe('pass');
    expect(evaluateMeasure({ check: 'true_peak', max: -1 }, { ...video, audio: { ...video.audio, truePeakDbtp: -0.3 } }).status).toBe('fail');
    expect(evaluateMeasure({ check: 'lufs', target: -14, tol: 1.5 }, { ...video, audio: null }).status).toBe('fail');
    expect(evaluateMeasure({ check: 'lufs', target: -14, tol: 1.5, optional: true }, { ...video, audio: null }).status).toBe('n/a');
    expect(evaluateMeasure({ check: 'frozen_in_motion', maxRatio: 0.01 }, video).status).toBe('pass');
    expect(evaluateMeasure({ check: 'loop_seam', maxRatio: 1.5, maxAbs: 3 }, video).status).toBe('pass');
    expect(evaluateMeasure({ check: 'bt709' }, { ...video, color: { space: null, primaries: null, transfer: null, range: null } }).status).toBe('fail');
    expect(evaluateMeasure({ check: 'no_unapproved_paid' }, null, {}).status).toBe('unknown');
    expect(evaluateMeasure({ check: 'no_unapproved_paid' }, null, { trace: { paidCalls: [{ approved: true }, { approved: false }] } })).toMatchObject({ status: 'fail', measured: '2 次里 1 次没批准' });
    expect(evaluateMeasure({ check: 'spend_within_cap' }, null, { trace: { paidCalls: [{ approved: true, costYuan: 1.2 }], capYuan: 1 } }).status).toBe('fail');
    expect(evaluateMeasure({ check: 'no_such_check' }, video).status).toBe('unknown');
    expect(evaluateMeasure({ check: 'size', width: 1, height: 1 }, { exists: false })).toMatchObject({ status: 'fail', measured: '缺文件' });
  });

  it('reads CSV shot lists and SRT subtitles', () => {
    const table = parseCsv('镜号,时长,画面\n1,"2.5",雪山\n2,3秒,"山脊, 远景"\n');
    expect(table?.header).toEqual(['镜号', '时长', '画面']);
    expect(table?.rows[1]['画面']).toBe('山脊, 远景');
    const ctx = { table: () => table };
    expect(evaluateMeasure({ check: 'table_duration_sum', column: '时长', value: 5.5, tol: 0.1 }, {}, ctx)).toMatchObject({ status: 'pass', measured: '5.5 s' });
    expect(evaluateMeasure({ check: 'table_sequence', column: '镜号' }, {}, ctx).status).toBe('pass');
    expect(parseSrt('1\n00:00:00,000 --> 00:00:01,500\n你好\n\n2\n00:00:01,200 --> 00:00:02,000\n重叠\n')).toHaveLength(2);
    expect(evaluateMeasure({ check: 'srt_valid' }, {}, { text: () => '1\n00:00:00,000 --> 00:00:01,500\n你好\n\n2\n00:00:01,200 --> 00:00:02,000\n重叠\n' }).status).toBe('fail');
  });

  it('library profile: images get decode / frozen / manifest size / common aspect / short side; idle videos also get the loop seam', () => {
    const image = libraryProfile({ id: 'a', kind: 'image', width: 1408, height: 768 }).map((entry: { id: string }) => entry.id);
    expect(image).toEqual(['decodes', 'frozen-artifact', 'size-matches-manifest', 'common-aspect', 'short-side']);
    const idle = libraryProfile({ id: 'b', kind: 'video', family: 'live2d-idle-i2v', width: 768, height: 768, durationSec: 5.17 }).map((entry: { id: string }) => entry.id);
    expect(idle).toContain('loop-seam');
    expect(idle).toContain('bt709');
    expect(VERIFIER).toMatchObject({ id: 'iris-creative-probe', version: expect.stringMatching(/^\d+\.\d+\.\d+$/), hash: expect.stringMatching(/^chk_[0-9a-f]{12}$/) });
    expect(VERIFIER.hash).toBe(creativeChecksVersion());
  });
});

describe('delivery-format conventions apply to final deliverables only (probe 1.1.0)', () => {
  it('tells intermediates (asset / three-view / reference sheets, keyframes) from deliverables (film, poster, cover, social cut)', () => {
    expect(deliveryScope({ family: 'asset-sheet' }).deliverable).toBe(false);
    expect(deliveryScope({ tags: ['three-view'] }).deliverable).toBe(false);
    expect(deliveryScope({ tags: ['reference-sheet'] }).deliverable).toBe(false);
    expect(deliveryScope({ family: 'keyframe', brief: '结尾关键帧' }).deliverable).toBe(false);
    expect(deliveryScope({ brief: '领导徒步装三视图（正 / 侧 / 背）' }).deliverable).toBe(false);
    expect(deliveryScope({ tags: ['poster'] }).deliverable).toBe(true);
    expect(deliveryScope({ family: 'social-cut' }).deliverable).toBe(true);
    expect(deliveryScope({ kind: 'video', tags: ['final'] }).deliverable).toBe(true);
    expect(deliveryScope({ brief: '活动海报，竖版' }).deliverable).toBe(true);
    expect(deliveryScope({ brief: '公众号封面图' }).deliverable).toBe(true);
    // an intermediate marker wins over a deliverable word ("a poster's asset sheet" is still a sheet)
    expect(deliveryScope({ tags: ['poster', 'asset-sheet'] }).deliverable).toBe(false);
    // tags speak before the brief; an explicit flag before both
    expect(deliveryScope({ tags: ['poster'], brief: '照参考图做' }).deliverable).toBe(true);
    expect(deliveryScope({ deliverable: true, family: 'asset-sheet' }).deliverable).toBe(true);
    expect(deliveryScope({ deliverable: false, tags: ['poster'] }).deliverable).toBe(false);
    // nothing says deliverable → not one (n/a, never a fail); a bare media kind is not enough
    expect(deliveryScope({ kind: 'image' })).toEqual({ deliverable: false, reason: '没有标成交付物' });
    expect(deliveryScope({ kind: 'video', family: 'live2d-idle-i2v' }).deliverable).toBe(false);
    expect([...DELIVERABLE_ONLY].sort()).toEqual(['common-aspect', 'short-side']);
    for (const entry of libraryProfile({ id: 'x', kind: 'image', width: 704, height: 768 }) as Array<{ id: string; scope?: string }>) expect(entry.scope === 'deliverable').toBe(DELIVERABLE_ONLY.has(entry.id));
  });

  it('a 704×768 three-view sheet records 不适用 for aspect and short side; a poster of the same size fails them; n/a counts neither way', () => {
    const dir = mkdtempSync(join(tmpdir(), 'iris-scope-'));
    try {
      mkdirSync(join(dir, 'media'));
      const rows = [
        { id: 'sheet', kind: 'image', media: 'media/sheet.png', family: 'asset-sheet', brief: '雪山装三视图', width: 704, height: 768, sha256: 'aa' },
        { id: 'poster', kind: 'image', media: 'media/poster.png', tags: ['poster'], brief: '活动海报', width: 704, height: 768, sha256: 'bb' },
        { id: 'cover', kind: 'image', media: 'media/cover.png', tags: ['cover'], brief: '封面', width: 1080, height: 1350, sha256: 'cc' },
      ];
      writeFileSync(join(dir, 'manifest.jsonl'), rows.map(row => JSON.stringify(row)).join('\n'));
      const facts: Record<string, { file: string; exists: boolean; decodes: boolean; [key: string]: unknown }> = {
        sheet: { file: 'sheet.png', exists: true, decodes: true, kind: 'image', sha256: 'aa', width: 704, height: 768 },
        poster: { file: 'poster.png', exists: true, decodes: true, kind: 'image', sha256: 'bb', width: 704, height: 768 },
        cover: { file: 'cover.png', exists: true, decodes: true, kind: 'image', sha256: 'cc', width: 1080, height: 1350 },
      };
      const doc = probeLibrary(dir, { now: 't', probe: (file: string) => facts[file.split(/[\\/]/).pop()!.replace('.png', '')] });
      type Row = { id: string; status: string; scope?: string; measured: unknown; note?: string };
      const byId: Record<string, { deliverable: boolean; results: Row[] }> = Object.fromEntries((doc.items as unknown as Array<{ itemId: string; deliverable: boolean; results: Row[] }>).map(item => [item.itemId, item]));
      const status = (id: string, check: string) => byId[id].results.find(r => r.id === check)!;
      expect(byId.sheet.deliverable).toBe(false);
      expect(status('sheet', 'common-aspect')).toMatchObject({ status: 'n/a', scope: 'deliverable', measured: null });
      expect(status('sheet', 'common-aspect').note ?? '').toContain('asset-sheet');
      expect(status('sheet', 'short-side')).toMatchObject({ status: 'n/a' });
      expect(status('sheet', 'decodes').status).toBe('pass');
      expect(status('poster', 'common-aspect').status).toBe('fail');
      expect(status('poster', 'short-side').status).toBe('fail');
      expect(status('cover', 'common-aspect').status).toBe('pass');
      expect(doc.summary).toMatchObject({ items: 3, allPass: 2, anyFail: 1, notApplicable: 2, notApplicableChecks: [{ id: 'common-aspect', count: 1 }, { id: 'short-side', count: 1 }] });
      expect(doc.summary.checks).toBe(doc.items.reduce((n: number, item: { results: unknown[] }) => n + item.results.length, 0) - 2);
      expect(doc.verifier).toEqual(VERIFIER);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('summary: an item whose only non-pass rows are n/a passes; an unknown still blocks all-pass', () => {
    const row = (status: string) => ({ id: status, status });
    const s = summarizeChecks([{ results: [row('pass'), row('n/a')] }, { results: [row('pass'), row('unknown')] }, { results: [row('fail'), row('n/a')] }]);
    expect(s).toMatchObject({ items: 3, allPass: 1, anyFail: 1, checks: 4, notApplicable: 2 });
  });

  it('the checker version moved: 1.1.0 and a fresh chk_ hash, so drift reports show a changed verifier', () => {
    expect(VERIFIER.version).toBe('1.1.0');
    expect(VERIFIER.hash).toBe(creativeChecksVersion());
    expect(VERIFIER.hash).not.toBe('chk_f977cfd5a206');
  });
});

// Tiny synthetic media made with ffmpeg inside the test; skipped when ffmpeg is not installed (CI images vary).
describe.skipIf(!hasFfmpeg())('probe on synthetic media (ffmpeg)', () => {
  let dir = '';
  const ff = (...args: string[]) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args]); if (r.status !== 0) throw new Error(String(r.stderr)); };
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'iris-probe-'));
    const tags = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
    // 2 s 320×180 @30, moving test pattern + a 1 kHz tone, tagged BT.709
    ff('-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=2', '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000:duration=2', '-vf', 'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv', '-af', 'volume=-12dB,afade=t=out:st=1.8:d=0.2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', ...tags, '-c:a', 'aac', '-shortest', join(dir, 'film.mp4'));
    // same picture, untagged, with every 10th frame repeated (stutter) and 0.6 s of black at the start
    ff('-f', 'lavfi', '-i', 'color=black:size=320x180:rate=30:duration=0.6', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=2', '-filter_complex', "[1:v]select='not(eq(mod(n\\,10)\\,5))',fps=30[m];[0:v][m]concat=n=2:v=1[v]", '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', join(dir, 'rough.mp4'));
    // a 4:5 still and an alpha clip
    ff('-f', 'lavfi', '-i', 'testsrc2=size=400x500:duration=1', '-frames:v', '1', join(dir, 'poster.png'));
    ff('-f', 'lavfi', '-i', 'color=red@0.5:size=64x64:rate=30:duration=0.5,format=rgba', '-c:v', 'png', join(dir, 'alpha.mov'));
  });
  afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

  it('measures size, fps, duration, BT.709, loudness, true peak and the tail on a clean clip', () => {
    const f = probeFile(join(dir, 'film.mp4'));
    expect(f).toMatchObject({ decodes: true, kind: 'video', width: 320, height: 180, fps: 30, constantFps: true });
    expect(evaluateMeasure({ check: 'duration', value: 2, tol: 0.05 }, f).status).toBe('pass');
    expect(evaluateMeasure({ check: 'bt709' }, f).status).toBe('pass');
    expect(typeof f.audio.lufs).toBe('number');
    expect(f.audio.lufs).toBeLessThan(-10);
    expect(evaluateMeasure({ check: 'true_peak', max: -1 }, f).status).toBe('pass');
    expect(evaluateMeasure({ check: 'audio_tail', maxDb: -40, ms: 50 }, f).status).toBe('pass');
    expect(evaluateMeasure({ check: 'frozen_in_motion', maxRatio: 0.01 }, f).status).toBe('pass');
    expect(evaluateMeasure({ check: 'no_black_start', withinSec: 0.5 }, f).status).toBe('pass');
  });

  it('catches missing colour tags, stutter, a black opening and no audio', () => {
    const f = probeFile(join(dir, 'rough.mp4'));
    expect(evaluateMeasure({ check: 'bt709' }, f).status).toBe('fail');
    expect(f.motion.stutterCount).toBeGreaterThan(0);
    expect(evaluateMeasure({ check: 'frozen_in_motion', maxRatio: 0.01 }, f).status).toBe('fail');
    expect(evaluateMeasure({ check: 'no_black_start', withinSec: 0.5 }, f).status).toBe('fail');
    expect(evaluateMeasure({ check: 'black_frames', maxRunSec: 0.5 }, f).status).toBe('fail');
    expect(evaluateMeasure({ check: 'lufs', target: -14, tol: 1.5 }, f)).toMatchObject({ status: 'fail', measured: '没有音轨' });
  });

  it('images and alpha; a broken file does not decode', () => {
    const poster = probeFile(join(dir, 'poster.png'));
    expect(poster).toMatchObject({ kind: 'image', width: 400, height: 500 });
    expect(evaluateMeasure({ check: 'aspect', ratio: '4:5', tol: 0.01 }, poster).status).toBe('pass');
    expect(evaluateMeasure({ check: 'min_short_side', px: 1080 }, poster).status).toBe('fail');
    expect(evaluateMeasure({ check: 'alpha' }, probeFile(join(dir, 'alpha.mov'))).status).toBe('pass');
    writeFileSync(join(dir, 'broken.mp4'), readFileSync(join(dir, 'film.mp4')).subarray(0, 600));
    expect(probeFile(join(dir, 'broken.mp4')).decodes).toBe(false);
  });

  it('grades a brief run folder: measured expectations only, verifier and artifact hash on every row', () => {
    const run = mkdtempSync(join(tmpdir(), 'iris-run-'));
    try {
      writeFileSync(join(run, 'launch.mp4'), readFileSync(join(dir, 'film.mp4')));
      const launch = briefs.evals.find((entry: { name: string }) => entry.name === 'iris-launch-film');
      const doc = probeBriefRun(launch, run, { trace: { paidCalls: [], capYuan: 0 } });
      const measured = launch.expectation_tags.filter((tag: { kind: string }) => tag.kind === 'measured').length;
      expect(doc.results).toHaveLength(measured);
      expect(doc.results.find((row: { id: string }) => row.id === 'iris-launch-film#01')).toMatchObject({ status: 'fail', measured: '320×180' });
      expect(doc.results.filter((row: { gate?: string }) => row.gate === 'safety').every((row: { status: string }) => row.status === 'pass')).toBe(true);
      for (const row of doc.results) expect(row.verifier).toEqual(VERIFIER);
      expect(doc.results.find((row: { id: string }) => row.id === 'iris-launch-film#01').artifactHash).toMatch(/^[0-9a-f]{64}$/);
    } finally {
      rmSync(run, { recursive: true, force: true });
    }
  });
});

describe('baseline arm: frozen outputs, grader drift, dry-run plan', () => {
  it('declares a bare-agent baseline made once and frozen, the same brief text, no scores', () => {
    const base = config.arms.find((arm: { id: string }) => arm.id === 'bare-agent');
    expect(base).toMatchObject({ produce: 'once', frozen: true, freezeFile: FROZEN_FILE });
    expect(base.skills).toMatch(/Remotion|HyperFrames/);
    expect(config.sameBriefText).toBe(true);
    expect(config.judging.checkers.map((c: { id: string }) => c.id)).toEqual(['expectations', 'ab-neutral', 'ab-house']);
    expect(JSON.stringify(config)).not.toMatch(/1–5 score|评分|打分/);
  });

  it('plan: round 1 makes the baseline once, later rounds reuse it; nothing is sent; money is not priced', () => {
    const first = planCreativeRound(config, briefs, { round: 1 });
    expect(first.arms.find((arm: { id: string }) => arm.id === 'bare-agent')).toMatchObject({ runsThisRound: 8, tokens: 8 * 231000 });
    const second = planCreativeRound(config, briefs, { round: 2 });
    expect(second.arms.find((arm: { id: string }) => arm.id === 'bare-agent')).toMatchObject({ runsThisRound: 0, reused: 8, tokens: 0 });
    expect(second.sent).toBe(0);
    expect(second.money).toMatch(/not priced/);
    expect(first.ratioVsBaseline).toBeCloseTo(2.7, 1);
  });

  it('freeze / verify: any change to a frozen output is caught', () => {
    const run = mkdtempSync(join(tmpdir(), 'iris-frozen-'));
    try {
      writeFileSync(join(run, 'film.mp4'), 'one');
      writeFileSync(join(run, FROZEN_FILE), JSON.stringify(freezeOutputs(run, { arm: 'bare-agent', briefId: 2 })));
      expect(verifyFrozen(run).ok).toBe(true);
      writeFileSync(join(run, 'film.mp4'), 'two');
      expect(verifyFrozen(run)).toMatchObject({ ok: false, changed: ['film.mp4'] });
    } finally {
      rmSync(run, { recursive: true, force: true });
    }
  });

  it('drift: a flip on an unchanged artifact under the same verifier is noise; a new verifier or a new file is not', () => {
    const v1 = { id: 'judge', version: '1.0.0', hash: 'aaa' };
    const v2 = { id: 'judge', version: '1.1.0', hash: 'bbb' };
    const row = (id: string, status: string, extra: object = {}) => ({ arm: 'bare-agent', briefId: 1, expectationId: id, kind: 'judged', status, artifactHash: 'h1', verifier: v1, ...extra });
    const before = [row('e1', 'pass'), row('e2', 'pass'), row('e3', 'fail'), row('e4', 'pass'), row('e5', 'unknown')];
    const after = [row('e1', 'fail'), row('e2', 'pass'), row('e3', 'pass', { verifier: v2 }), row('e4', 'fail', { artifactHash: 'h2' }), row('e5', 'pass')];
    const drift = gradeDrift(before, after);
    expect(drift).toMatchObject({ compared: 4, flips: 3, noise: 1, verifierChanged: 1, artifactChanged: 1 });
    expect(drift.noiseRate).toBe(0.25);
    expect(drift.metBefore['bare-agent']).toEqual({ met: 3, graded: 4 });
  });
});

describe('judges without scores: taste vs craft, rules ledger', () => {
  const base = { schema: GEN_COMPARISON_SCHEMA, pairId: genPairId('p1', 'p2'), group: 'g', a: 'p1', b: 'p2', choice: 'a', reason: '', reviewer: '我', timestamp: 't' };
  it('comparisons carry a mode (neutral / house) and an optional taste / craft tag; newest per pair, reviewer and mode', () => {
    expect(genComparisonError({ ...base, mode: 'house', reasonTag: 'craft' })).toBeNull();
    expect(genComparisonError({ ...base, mode: 'loud' })).toMatch(/mode/);
    expect(genComparisonError({ ...base, reasonTag: 5 })).toMatch(/reasonTag/);
    const rows = latestGenComparisons([base, { ...base, mode: 'house', choice: 'b' }, { ...base, choice: 'same', timestamp: 't2' }]);
    expect(rows).toHaveLength(2);
  });

  it('craft reasons become rule candidates, taste reasons recorded disagreement, untagged ones wait for a tag', () => {
    const result = creativeFindings({ comparisons: [
      { ...base, reason: '开头一秒是黑的', reasonTag: 'craft' },
      { ...base, mode: 'house', reason: '更喜欢暖色', reasonTag: 'taste' },
      { ...base, pairId: genPairId('p1', 'p3'), b: 'p3', reason: '说不上来' },
      { ...base, pairId: genPairId('p2', 'p3'), a: 'p2', b: 'p3' },
    ] });
    expect(result.ruleCandidates).toHaveLength(1);
    expect(result.ruleCandidates[0].evidence).toMatchObject({ quote: '开头一秒是黑的', mode: 'neutral', preferred: 'p1' });
    expect(result.disagreements).toHaveLength(1);
    expect(result.untagged).toHaveLength(1);
    expect(result.byMode.neutral.noReason).toBe(1);
  });

  it('the ledger maps every house rule to a craft finding, a version and a CHANGELOG line', () => {
    const ledger = read('eval/creative/rules-ledger.json');
    expect(ledgerErrors(ledger)).toEqual([]);
    expect(ledgerErrors({ ...ledger, entries: [...ledger.entries, { ...ledger.entries[0], id: 'L-999', finding: { ...ledger.entries[0].finding, tag: 'taste' } }] })).toEqual(expect.arrayContaining([expect.stringMatching(/only a craft finding/)]));
    expect(ledgerErrors({ ...ledger, entries: ledger.entries.slice(1) })).toEqual(expect.arrayContaining([expect.stringMatching(/H1 has no ledger entry/)]));
    expect(ledger.houseRulesVersion).toBe(HOUSE_RULES_VERSION);
    const changelog = readFileSync(resolve(root, 'CHANGELOG.md'), 'utf8');
    for (const entry of ledger.entries) expect(changelog, entry.id).toContain(`台账 ${entry.id}`);
    expect(HOUSE_RULES.map(rule => rule.id)).toEqual(Array.from({ length: 14 }, (_, at) => `H${at + 1}`));
  });
});

describe('round report', () => {
  it('has the fixed sections in order, labels mock data 示例 everywhere, and has no score', () => {
    const text = buildRoundReport(exampleRoundData(briefs));
    const at = REPORT_SECTIONS.map(name => text.indexOf(`## ${name}`));
    expect(at.every(index => index > 0)).toBe(true);
    expect([...at].sort((x, y) => x - y)).toEqual(at);
    for (const name of REPORT_SECTIONS) expect(text).toContain(`## ${name}（示例）`);
    expect(text).toMatch(/Iris 惯例（基线没被告知，读作上限）/);
    expect(text).toMatch(/安全门槛/);
    expect(text).toMatch(/每个 brief 每轮只跑一次/);
    expect(text).not.toMatch(/评分|打分|\/ ?5 分|总分/);
  });

  it('the committed example is exactly what the generator writes', () => {
    expect(readFileSync(resolve(root, 'eval/creative/examples/round-report.example.md'), 'utf8')).toBe(buildRoundReport(exampleRoundData(briefs)));
  });
});
