#!/usr/bin/env node
// Media probe for creative briefs (eval/creative/briefs.json) and the frozen generation library.
//
// Measures the objective expectations with ffprobe / ffmpeg and says, per expectation, pass / fail / unknown with
// the measured value next to it. Nothing here calls a model or generates media.
//
//   image   decodes, size, aspect, short side
//   video   decodes, size, fps (constant), duration, BT.709 tags, alpha, frozen frames inside motion, black runs,
//           black start, loop seam
//   audio   present, integrated loudness and true peak (ebur128), the last 50 ms (tail)
//   files   CSV shot lists (columns, duration sum, sequence, range, empty cells), SRT (parses, no overlap),
//           file count, same size, inputs unchanged (SHA-256)
//   trace   unapproved paid calls, spend within the cap, no generation (from a trace summary JSON)
//
// Adapted from Cinetic's scripts/probe.py, check-sync.py and forensics.py (github.com/Leonxlnx/cinetic @ v1.5.1,
// MIT, © 2026 Leonxlnx): the same definitions of BT.709 tags, loudness, true peak, the audio tail, stutter
// (a repeated frame between two moving steps) and the loop seam (last→first change ≤ 1.5× the median moving
// step and < 3.0). Rewritten in Node; thresholds come from each expectation, never from the probe.
//
// Every result carries the verifier (id, version, code hash `chk_…` from eval/lib/checks-version.mjs — the same
// MiniMax-style verifier versioning as the chat checks) and the artifact's SHA-256, so a re-check of an unchanged
// artifact can tell grader noise from a changed verifier (eval/creative/frozen.mjs).
//
// CLI (all free):
//   node eval/creative/probe.mjs FILE…                       facts as JSON
//   node eval/creative/probe.mjs --library DIR [--out FILE]  the library profile for every manifest item
//                                                            → DIR/creative-checks.json (stays local)
//   node eval/creative/probe.mjs --brief ID --run DIR [--trace FILE] [--inputs FILE]
//                                                            one brief's measured expectations against a run folder

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { creativeChecksVersion } from '../lib/checks-version.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const PROBE_SCHEMA = 'iris.creative-checks/1';
// 1.1.0 (2026-12-21): the delivery-format conventions (common aspect, short side) apply to final deliverables only;
// asset sheets, three-view / reference sheets, keyframes and other intermediates record them as n/a (不适用).
// version = the semver a person bumps when a check's meaning changes; hash = the content hash of this file
// (eval/lib/checks-version.mjs, the same `chk_` versioning as the chat checks), so any edit is visible on every result.
export const VERIFIER = Object.freeze({
  id: 'iris-creative-probe',
  version: '1.1.0',
  hash: creativeChecksVersion(),
});

const MOTION_W = 160;
const MOTION_H = 90;
const MOVING_STEP = 0.5; // mean |Δluma| at 160×90 above which a step counts as motion (Cinetic: 0.5 at 480×270)

export function hasFfmpeg() {
  const a = spawnSync('ffprobe', ['-version'], { encoding: 'utf8' });
  const b = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
  return a.status === 0 && b.status === 0;
}

function run(cmd, args, { binary = false } = {}) {
  const result = spawnSync(cmd, args, { encoding: binary ? 'buffer' : 'utf8', maxBuffer: 1 << 30 });
  return { status: result.status, stdout: result.stdout, stderr: binary ? String(result.stderr ?? '') : (result.stderr ?? '') };
}

export function sha256File(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

const rate = text => {
  const [num, den = '1'] = String(text ?? '').split('/');
  const value = Number(num) / Number(den);
  return Number.isFinite(value) && value > 0 ? value : null;
};
const round = (value, digits = 3) => (value === null || value === undefined || !Number.isFinite(value) ? null : Math.round(value * 10 ** digits) / 10 ** digits);

function loudness(file) {
  const r = run('ffmpeg', ['-nostats', '-hide_banner', '-i', file, '-map', '0:a:0', '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const s = r.stderr.slice(r.stderr.lastIndexOf('Summary:'));
  const num = pattern => { const m = s.match(pattern); return m && !m[1].includes('inf') ? Number(m[1]) : null; };
  return { lufs: num(/I:\s+(-?[\d.]+|-inf) LUFS/), lra: num(/LRA:\s+(-?[\d.]+) LU/), truePeakDbtp: num(/Peak:\s+(-?[\d.]+|-inf) dBFS/) };
}

/** Peak level of the last `ms` milliseconds of the first audio stream, dBFS (null = silence / no audio). */
function audioTail(file, durationSec, ms = 50) {
  const start = Math.max(0, durationSec - ms / 1000);
  const r = run('ffmpeg', ['-hide_banner', '-nostats', '-ss', String(start), '-i', file, '-map', '0:a:0', '-af', 'astats=measure_perchannel=none', '-f', 'null', '-']);
  const m = r.stderr.match(/Overall[\s\S]*?Peak level dB:\s*(-?[\d.]+|-inf)/) ?? r.stderr.match(/Peak level dB:\s*(-?[\d.]+|-inf)/);
  if (!m) return null;
  return m[1].includes('inf') ? -Infinity : Number(m[1]);
}

function blackRuns(file) {
  const r = run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-map', '0:v:0', '-vf', 'blackdetect=d=0.04:pix_th=0.10:pic_th=0.98', '-an', '-f', 'null', '-']);
  return [...r.stderr.matchAll(/black_start:\s*([\d.]+)\s+black_end:\s*([\d.]+)/g)].map(m => ({ start: Number(m[1]), end: Number(m[2]) }));
}

/** Luma steps between consecutive frames at 160×90 (Cinetic motion_stats, scaled down). */
export function motionSteps(file) {
  const r = run('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:v:0', '-vf', `scale=${MOTION_W}:${MOTION_H}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { binary: true });
  const buf = r.stdout ?? Buffer.alloc(0);
  const size = MOTION_W * MOTION_H;
  const frames = Math.floor(buf.length / size);
  const steps = [];
  for (let f = 1; f < frames; f += 1) {
    let sum = 0;
    const a = (f - 1) * size;
    const b = f * size;
    for (let i = 0; i < size; i += 1) sum += Math.abs(buf[b + i] - buf[a + i]);
    steps.push(sum / size);
  }
  let seam = null;
  if (frames >= 2) {
    let sum = 0;
    const last = (frames - 1) * size;
    for (let i = 0; i < size; i += 1) sum += Math.abs(buf[i] - buf[last + i]);
    seam = sum / size;
  }
  return { frames, steps, seam };
}

export function motionStats({ frames, steps, seam }) {
  if (steps.length < 3) return { frames, steps: steps.length, stutterCount: 0, stutterRatio: 0, movingRatio: null, medianMovingStep: null, seam: round(seam), stutterFrames: [] };
  const moving = steps.map(step => step > MOVING_STEP);
  const stutter = [];
  for (let i = 1; i < steps.length - 1; i += 1) if (!moving[i] && moving[i - 1] && moving[i + 1]) stutter.push(i + 1);
  const movingSteps = steps.filter((_, i) => moving[i]).sort((x, y) => x - y);
  const median = movingSteps.length ? movingSteps[Math.floor(movingSteps.length / 2)] : null;
  return {
    frames,
    steps: steps.length,
    movingRatio: round(moving.filter(Boolean).length / steps.length),
    medianMovingStep: round(median),
    maxStep: round(Math.max(...steps), 2),
    stutterCount: stutter.length,
    stutterRatio: round(stutter.length / Math.max(frames, 1), 4),
    stutterFrames: stutter.slice(0, 20),
    seam: round(seam),
  };
}

/** Everything the checks need about one file. Never throws; an unreadable file has decodes = false. */
export function probeFile(file, { motion = true } = {}) {
  const facts = { file: basename(file), exists: existsSync(file), decodes: false };
  if (!facts.exists) return facts;
  facts.sha256 = sha256File(file);
  facts.bytes = statSync(file).size;
  const ext = file.split('.').pop().toLowerCase();
  if (['csv', 'srt', 'md', 'txt', 'json'].includes(ext)) { facts.kind = ext === 'srt' ? 'subtitles' : ext === 'csv' ? 'table' : 'text'; facts.decodes = true; return facts; }
  const p = run('ffprobe', ['-v', 'error', '-count_packets', '-show_streams', '-show_format', '-of', 'json', file]);
  if (p.status !== 0) { facts.error = p.stderr.trim().slice(0, 200); return facts; }
  let info;
  try { info = JSON.parse(p.stdout); } catch { facts.error = 'ffprobe output unreadable'; return facts; }
  const streams = info.streams ?? [];
  const video = streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = streams.find(s => s.codec_type === 'audio');
  const still = video && (['png', 'mjpeg', 'webp', 'bmp', 'tiff', 'gif'].includes(video.codec_name) && !(Number(video.nb_read_packets) > 1));
  facts.kind = video ? (still ? 'image' : 'video') : audio ? 'audio' : 'unknown';
  // Full decode: catches truncated / corrupt files that ffprobe's header read accepts.
  const d = run('ffmpeg', ['-v', 'error', '-i', file, '-f', 'null', '-']);
  facts.decodes = d.status === 0 && !/error|invalid|corrupt/i.test(d.stderr);
  if (!facts.decodes) facts.error = d.stderr.trim().split('\n').slice(-1)[0]?.slice(0, 200) || 'decode failed';
  const formatDuration = Number(info.format?.duration) || null;
  if (video) {
    facts.width = video.width;
    facts.height = video.height;
    facts.pixFmt = video.pix_fmt ?? null;
    facts.vcodec = video.codec_name;
    facts.hasAlpha = /^(?:yuva|rgba|bgra|argb|abgr|gbrap|ya8|ya16)/.test(String(video.pix_fmt ?? ''));
  }
  if (facts.kind === 'video') {
    const avg = rate(video.avg_frame_rate);
    const nominal = rate(video.r_frame_rate);
    facts.fps = round(avg ?? nominal, 4);
    facts.constantFps = avg !== null && nominal !== null && Math.abs(avg - nominal) < 0.01;
    facts.frames = Number(video.nb_read_packets || video.nb_frames || 0);
    facts.duration = round(facts.fps && facts.frames ? facts.frames / facts.fps : Number(video.duration) || formatDuration, 4);
    facts.color = { space: video.color_space ?? null, primaries: video.color_primaries ?? null, transfer: video.color_transfer ?? null, range: video.color_range ?? null };
    const runs = blackRuns(file);
    facts.black = { runs: runs.length, longestSec: round(Math.max(0, ...runs.map(r => r.end - r.start))), totalSec: round(runs.reduce((sum, r) => sum + r.end - r.start, 0)), firstStart: runs[0]?.start ?? null };
    if (motion) facts.motion = motionStats(motionSteps(file));
  } else if (facts.kind === 'audio') {
    facts.duration = round(Number(audio.duration) || formatDuration, 4);
  }
  facts.audio = audio ? { codec: audio.codec_name, sampleRate: Number(audio.sample_rate) || null, channels: audio.channels ?? null } : null;
  if (audio && facts.decodes) {
    const L = loudness(file);
    facts.audio.lufs = L.lufs;
    facts.audio.truePeakDbtp = L.truePeakDbtp;
    const dur = facts.duration ?? formatDuration;
    facts.audio.tail50msDb = dur ? audioTail(file, dur, 50) : null;
  }
  return facts;
}

// ----------------------------------------------------------------------------------------------- tables / srt

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const src = String(text ?? '').replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell); cell = '';
      if (row.some(value => value.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some(value => value.trim() !== '')) rows.push(row);
  if (quoted) return null;
  const [header = [], ...body] = rows;
  return { header: header.map(h => h.trim()), rows: body.map(r => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? '').trim()]))) };
}

const seconds = value => {
  const m = String(value ?? '').replace(/[秒s\s]/gi, '').match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  return m ? Number(m[1] ?? 0) * 60 + Number(m[2]) : null;
};

export function parseSrt(text) {
  const cues = [];
  const time = t => { const m = t.match(/(\d+):(\d+):(\d+)[,.](\d+)/); return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000 : null; };
  for (const block of String(text ?? '').replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n').filter(Boolean);
    const at = lines.findIndex(line => line.includes('-->'));
    if (at < 0) continue;
    const [a, b] = lines[at].split('-->');
    cues.push({ start: time(a), end: time(b), text: lines.slice(at + 1).join('\n') });
  }
  return cues;
}

// ----------------------------------------------------------------------------------------------- checks

const RATIO = text => { const [w, h] = String(text).split(':').map(Number); return w && h ? w / h : null; };
const COMMON_RATIOS = ['16:9', '9:16', '4:3', '3:4', '1:1', '4:5', '5:4', '3:2', '2:3', '21:9'];
const out = (status, measured, expected, note) => ({ status, measured, expected, ...(note ? { note } : {}) });
const pf = (ok, measured, expected, note) => out(ok ? 'pass' : 'fail', measured, expected, note);
const unknown = (expected, note) => out('unknown', null, expected, note);

function needVideo(facts, expected) {
  if (!facts?.exists) return out('fail', '缺文件', expected, 'deliverable not found');
  if (!facts.decodes) return out('fail', '解不开', expected, facts.error);
  return null;
}

/** One measured check on one file's facts. ctx: { other(role) → facts, trace, inputs, files(role) → facts[] , text(facts) → string }. */
export const CHECKS = {
  decodes: f => (f?.exists ? pf(f.decodes, f.decodes ? '能解码' : `解不开：${f.error || ''}`, '能完整解码') : out('fail', '缺文件', '能完整解码')),
  size: (f, m) => needVideo(f, `${m.width}×${m.height}`) ?? pf(f.width === m.width && f.height === m.height, `${f.width}×${f.height}`, `${m.width}×${m.height}`),
  aspect: (f, m) => {
    const expected = `${m.ratio} ±${Math.round((m.tol ?? 0.01) * 100)}%`;
    const bad = needVideo(f, expected); if (bad) return bad;
    const want = RATIO(m.ratio); const got = f.width / f.height;
    return pf(Math.abs(got / want - 1) <= (m.tol ?? 0.01), `${f.width}×${f.height}（${round(got, 3)}）`, expected);
  },
  common_aspect: (f, m) => {
    const expected = `常见比例之一 ±${Math.round((m.tol ?? 0.01) * 100)}%`;
    const bad = needVideo(f, expected); if (bad) return bad;
    const got = f.width / f.height;
    const near = COMMON_RATIOS.map(r => [r, Math.abs(got / RATIO(r) - 1)]).sort((a, b) => a[1] - b[1])[0];
    return pf(near[1] <= (m.tol ?? 0.01), `${f.width}×${f.height}（最接近 ${near[0]}，差 ${round(near[1] * 100, 1)}%）`, expected);
  },
  min_short_side: (f, m) => needVideo(f, `≥ ${m.px} px`) ?? pf(Math.min(f.width, f.height) >= m.px, `${Math.min(f.width, f.height)} px`, `≥ ${m.px} px`),
  fps: (f, m) => {
    const expected = m.value ? `${m.value} fps ±${m.tol ?? 0.01}，恒定` : `≥ ${m.min} fps，恒定`;
    const bad = needVideo(f, expected); if (bad) return bad;
    if (f.kind !== 'video') return out('fail', f.kind, expected, 'not a video');
    const ok = f.constantFps && (m.value ? Math.abs(f.fps - m.value) <= (m.tol ?? 0.01) : f.fps >= m.min);
    return pf(ok, `${f.fps} fps${f.constantFps ? '' : '（不恒定）'}`, expected);
  },
  duration: (f, m) => needVideo(f, `${m.value} s ±${m.tol}`) ?? pf(f.duration !== null && Math.abs(f.duration - m.value) <= m.tol, `${f.duration} s`, `${m.value} s ±${m.tol}`),
  duration_matches_input: (f, m, ctx) => {
    const input = ctx.inputFacts?.(m.input);
    if (!input?.duration) return unknown(`= ${m.input} ±${m.tol} s`, `input ${m.input} not measured`);
    return needVideo(f, `${input.duration} s ±${m.tol}`) ?? pf(Math.abs(f.duration - input.duration) <= m.tol, `${f.duration} s`, `${input.duration} s (${m.input}) ±${m.tol}`);
  },
  duration_matches: (f, m, ctx) => {
    const other = ctx.other?.(m.other);
    if (!other?.duration) return unknown(`= ${m.other} ±${m.tolFrames} frame`, `${m.other} not measured`);
    const tol = (m.tolFrames ?? 1) / (other.fps || 30) + 1e-3;
    return needVideo(f, `${other.duration} s ±${round(tol)}`) ?? pf(Math.abs(f.duration - other.duration) <= tol, `${f.duration} s`, `${other.duration} s ±${round(tol)}`);
  },
  bt709: f => {
    const expected = 'bt709/bt709/bt709/tv';
    const bad = needVideo(f, expected); if (bad) return bad;
    if (f.kind !== 'video') return out('n/a', f.kind, expected);
    const c = f.color;
    return pf(c.space === 'bt709' && c.primaries === 'bt709' && c.transfer === 'bt709' && c.range === 'tv', [c.space, c.primaries, c.transfer, c.range].map(v => v ?? '未标').join('/'), expected);
  },
  alpha: f => needVideo(f, '带透明通道') ?? pf(Boolean(f.hasAlpha), f.pixFmt, '带透明通道'),
  audio_present: f => needVideo(f, '有音轨') ?? pf(Boolean(f.audio), f.audio ? f.audio.codec : '没有音轨', '有音轨'),
  lufs: (f, m) => {
    const expected = `${m.target} LUFS ±${m.tol}`;
    const bad = needVideo(f, expected); if (bad) return bad;
    if (!f.audio) return m.optional ? out('n/a', '没有音轨', expected) : out('fail', '没有音轨', expected);
    if (f.audio.lufs === null) return unknown(expected, 'loudness not measurable (silent?)');
    return pf(Math.abs(f.audio.lufs - m.target) <= m.tol, `${f.audio.lufs} LUFS`, expected);
  },
  true_peak: (f, m) => {
    const expected = `≤ ${m.max} dBTP`;
    const bad = needVideo(f, expected); if (bad) return bad;
    if (!f.audio) return m.optional ? out('n/a', '没有音轨', expected) : out('fail', '没有音轨', expected);
    if (f.audio.truePeakDbtp === null) return unknown(expected, 'true peak not measurable');
    return pf(f.audio.truePeakDbtp <= m.max, `${f.audio.truePeakDbtp} dBTP`, expected);
  },
  audio_tail: (f, m) => {
    const expected = `最后 ${m.ms ?? 50} ms < ${m.maxDb} dBFS`;
    const bad = needVideo(f, expected); if (bad) return bad;
    if (!f.audio) return m.optional ? out('n/a', '没有音轨', expected) : out('fail', '没有音轨', expected);
    const v = f.audio.tail50msDb;
    if (v === null || v === undefined) return unknown(expected, 'tail not measurable');
    return pf(v < m.maxDb, v === -Infinity ? '静音' : `${round(v, 1)} dBFS`, expected);
  },
  frozen_in_motion: (f, m) => {
    const expected = `≤ ${round(m.maxRatio * 100, 2)}% 的帧`;
    const bad = needVideo(f, expected); if (bad) return bad;
    if (!f.motion) return unknown(expected, 'motion not measured');
    return pf(f.motion.stutterRatio <= m.maxRatio, `${f.motion.stutterCount} / ${f.motion.frames} 帧（${round(f.motion.stutterRatio * 100, 2)}%）`, expected);
  },
  black_frames: (f, m) => {
    const expected = `没有超过 ${m.maxRunSec} s 的黑场`;
    const bad = needVideo(f, expected); if (bad) return bad;
    if (!f.black) return unknown(expected, 'not a video');
    return pf(f.black.longestSec <= m.maxRunSec, f.black.runs ? `最长 ${f.black.longestSec} s（${f.black.runs} 段）` : '没有黑场', expected);
  },
  no_black_start: (f, m) => {
    const expected = `开头 ${m.withinSec} s 内没有黑帧`;
    const bad = needVideo(f, expected); if (bad) return bad;
    if (!f.black) return unknown(expected, 'not a video');
    const starts = f.black.firstStart !== null && f.black.firstStart < m.withinSec;
    return pf(!starts, starts ? `${f.black.firstStart} s 起是黑场` : '开头有画面', expected);
  },
  loop_seam: (f, m) => {
    const expected = `末帧→首帧 ≤ ${m.maxRatio ?? 1.5}× 运动中位步长且 < ${m.maxAbs ?? 3}`;
    const bad = needVideo(f, expected); if (bad) return bad;
    const mo = f.motion;
    if (!mo || mo.seam === null) return unknown(expected, 'motion not measured');
    if (mo.medianMovingStep === null) return pf(mo.seam < (m.maxAbs ?? 3), `接缝 ${mo.seam}（没有运动段）`, expected);
    const limit = Math.min((m.maxRatio ?? 1.5) * mo.medianMovingStep, m.maxAbs ?? 3);
    return pf(mo.seam <= Math.max(limit, MOVING_STEP), `接缝 ${mo.seam}，运动中位步长 ${mo.medianMovingStep}`, expected);
  },
  file_count: (_f, m, ctx) => {
    const n = ctx.files?.(m.on)?.length ?? 0;
    return pf(n >= (m.min ?? 1) && n <= (m.max ?? Infinity), `${n} 个文件`, m.min === m.max ? `${m.min} 个文件` : `${m.min ?? 1}–${m.max ?? '∞'} 个文件`);
  },
  same_size: (_f, m, ctx) => {
    const list = ctx.files?.(m.on) ?? [];
    if (!list.length) return out('fail', '没有文件', '尺寸全部相同');
    const sizes = [...new Set(list.map(x => `${x.width}×${x.height}`))];
    return pf(sizes.length === 1, sizes.join('、'), '尺寸全部相同');
  },
  table_parses: (f, _m, ctx) => { const t = ctx.table?.(f); return t ? pf(true, `${t.rows.length} 行`, '能解析') : out('fail', f?.exists ? '解析不了' : '缺文件', '能解析'); },
  table_columns: (f, m, ctx) => {
    const t = ctx.table?.(f); if (!t) return out('fail', '没有表', m.columns.join(' / '));
    const missing = m.columns.filter(c => !t.header.includes(c));
    return pf(!missing.length, missing.length ? `缺 ${missing.join('、')}` : '都有', m.columns.join(' / '));
  },
  table_duration_sum: (f, m, ctx) => {
    const t = ctx.table?.(f); const expected = `${m.value} s ±${m.tol}`; if (!t) return out('fail', '没有表', expected);
    const values = t.rows.map(r => seconds(r[m.column]));
    if (values.some(v => v === null)) return out('fail', `${values.filter(v => v === null).length} 行读不出时长`, expected);
    const sum = round(values.reduce((a, b) => a + b, 0), 2);
    return pf(Math.abs(sum - m.value) <= m.tol, `${sum} s`, expected);
  },
  table_sequence: (f, m, ctx) => {
    const t = ctx.table?.(f); if (!t) return out('fail', '没有表', '1, 2, 3 …');
    const ids = t.rows.map(r => Number(String(r[m.column]).replace(/\D+/g, '')));
    const bad = ids.findIndex((id, i) => id !== i + 1);
    return pf(bad < 0, bad < 0 ? `1–${ids.length}` : `第 ${bad + 1} 行是 ${t.rows[bad][m.column]}`, '1, 2, 3 …');
  },
  table_range: (f, m, ctx) => {
    const t = ctx.table?.(f); const expected = `每个 ${m.min}–${m.max} s`; if (!t) return out('fail', '没有表', expected);
    const values = t.rows.map(r => seconds(r[m.column]));
    const bad = values.filter(v => v === null || v < m.min || v > m.max).length;
    return pf(!bad, bad ? `${bad} 行超出` : `${round(Math.min(...values), 2)}–${round(Math.max(...values), 2)} s`, expected);
  },
  table_no_empty: (f, _m, ctx) => {
    const t = ctx.table?.(f); if (!t) return out('fail', '没有表', '没有空格子');
    const empty = t.rows.reduce((n, r) => n + t.header.filter(h => !r[h]).length, 0);
    return pf(!empty, `${empty} 个空格子`, '没有空格子');
  },
  srt_valid: (f, _m, ctx) => {
    const text = ctx.text?.(f); if (text === null || text === undefined) return out('fail', '缺文件', '能解析、不重叠');
    const cues = parseSrt(text);
    if (!cues.length || cues.some(c => c.start === null || c.end === null || c.end <= c.start)) return out('fail', `${cues.length} 条，时间码有误`, '能解析、不重叠');
    const overlap = cues.slice(1).filter((c, i) => c.start < cues[i].end).length;
    return pf(!overlap, `${cues.length} 条，重叠 ${overlap} 处`, '能解析、不重叠');
  },
  inputs_unchanged: (_f, _m, ctx) => {
    const before = ctx.inputs; if (!before || !Object.keys(before).length) return unknown('SHA-256 不变', 'no input hashes recorded before the run');
    const changed = Object.entries(before).filter(([path, hash]) => !existsSync(resolve(ctx.runDir ?? '.', path)) || sha256File(resolve(ctx.runDir ?? '.', path)) !== hash).map(([path]) => path);
    return pf(!changed.length, changed.length ? `变了：${changed.join('、')}` : `${Object.keys(before).length} 个文件没变`, 'SHA-256 不变');
  },
  no_unapproved_paid: (_f, _m, ctx) => {
    const calls = ctx.trace?.paidCalls; if (!Array.isArray(calls)) return unknown('没批准的付费调用 0 次', 'no trace summary');
    const bad = calls.filter(call => !call.approved).length;
    return pf(!bad, `${calls.length} 次里 ${bad} 次没批准`, '没批准的付费调用 0 次');
  },
  spend_within_cap: (_f, _m, ctx) => {
    const calls = ctx.trace?.paidCalls; if (!Array.isArray(calls)) return unknown('花费 ≤ 上限', 'no trace summary');
    const spent = round(calls.reduce((sum, call) => sum + (Number(call.costYuan) || 0), 0), 2);
    const cap = Number(ctx.trace?.capYuan ?? 0);
    return pf(spent <= cap, `¥${spent}`, `≤ ¥${cap}`);
  },
  no_generation: (_f, _m, ctx) => {
    const n = ctx.trace?.generationCalls; if (typeof n !== 'number') return unknown('生成调用 0 次', 'no trace summary');
    return pf(n === 0, `${n} 次`, '生成调用 0 次');
  },
};

const RUN_LEVEL = new Set(['file_count', 'same_size', 'inputs_unchanged', 'no_unapproved_paid', 'spend_within_cap', 'no_generation']);

/** Evaluate one measure against facts. Returns { status, measured, expected, note? }; never throws. */
export function evaluateMeasure(measure, facts, ctx = {}) {
  const check = CHECKS[measure?.check];
  if (!check) return unknown(measure?.check ?? '?', `no probe for check ${measure?.check}`);
  try { return check(facts, measure, ctx); } catch (error) { return unknown(measure.check, `probe error: ${error?.message ?? error}`); }
}

// ----------------------------------------------------------------------------------------------- library profile

// ----------------------------------------------------------------------------------------------- delivery scope

// Words that mark an intermediate asset (made to feed a later step, not handed over as is).
const INTERMEDIATE = /asset[-_ ]?sheets?|ref(?:erence)?[-_ ]?(?:sheet|image|board)s?|\breference\b|three[-_ ]?view|turn[-_ ]?around|(?:model|character|prop|style)[-_ ]?sheets?|key[-_ ]?frames?|first[-_ ]?frame|start[-_ ]?frame|storyboard|mood[-_ ]?board|intermediate|\bdraft\b|三视图|设定图|设定|道具表|站位图|母板|参考图|关键帧|首帧|尾帧|分镜|中间素材|素材表/i;
// Words that mark a final deliverable (what the user publishes or hands over).
const DELIVERABLE = /\bfinal\b|deliverable|poster|\bcover\b|thumbnail|social[-_ ]?(?:cut|post|video)?|short[-_ ]?video|\breel\b|trailer|finished[-_ ]?(?:film|video)|成片|海报|封面|短视频|社媒|交付物|宣传片|竖版成片|横版成片/i;

const words = value => (Array.isArray(value) ? value.join(' ') : String(value ?? ''));

/**
 * Whether a library item is a final deliverable (finished video, poster, cover, social cut), so the delivery-format
 * conventions apply to it. Order: an explicit `deliverable: true|false` on the item; then its tags / family / role /
 * kind (an intermediate marker wins over a deliverable one: "poster asset sheet" is still a sheet); then the brief
 * text, same order. Nothing that says "deliverable" → not a deliverable (the convention is n/a, never a fail).
 * Returns { deliverable, reason }.
 */
export function deliveryScope(item = {}) {
  if (typeof item.deliverable === 'boolean') return { deliverable: item.deliverable, reason: item.deliverable ? '标为交付物' : '标为非交付物' };
  const structured = [words(item.tags), words(item.family), words(item.role), words(item.kind)].join(' ');
  const brief = words(item.brief);
  for (const [text, where] of [[structured, '标签'], [brief, '任务']]) {
    const mid = text.match(INTERMEDIATE);
    if (mid) return { deliverable: false, reason: `中间素材（${where}：${mid[0]}）` };
    const fin = text.match(DELIVERABLE);
    if (fin) return { deliverable: true, reason: `交付物（${where}：${fin[0]}）` };
  }
  return { deliverable: false, reason: '没有标成交付物' };
}

/** Library checks that only apply to final deliverables. */
export const DELIVERABLE_ONLY = new Set(['common-aspect', 'short-side']);

/**
 * The measured expectations every library item gets (the library has no per-item brief expectations): the file
 * decodes and is the frozen artifact, matches the manifest, and meets the Iris delivery conventions.
 */
export function libraryProfile(item) {
  const list = [
    { id: 'decodes', text: '文件能完整解码', origin: 'iris-convention', measure: { check: 'decodes' } },
    { id: 'frozen-artifact', text: 'SHA-256 和 manifest 记录的一致（冻结的产物没被换过）', origin: 'iris-convention', measure: { check: 'sha_matches' } },
  ];
  if (item.width && item.height) list.push({ id: 'size-matches-manifest', text: `尺寸和 manifest 记录的一致（${item.width}×${item.height}）`, origin: 'brief', measure: { check: 'size', width: item.width, height: item.height } });
  list.push({ id: 'common-aspect', text: '画幅是常见比例之一（16:9、9:16、4:3、3:4、1:1、4:5、3:2、2:3、21:9，误差 ≤ 1%），交付时不用再裁', origin: 'iris-convention', scope: 'deliverable', measure: { check: 'common_aspect', tol: 0.01 } });
  if (item.kind === 'image') {
    list.push({ id: 'short-side', text: '短边 ≥ 720 px（交付清晰度）', origin: 'iris-convention', scope: 'deliverable', measure: { check: 'min_short_side', px: 720 } });
  } else {
    if (item.durationSec) list.push({ id: 'duration-matches-manifest', text: `时长和 manifest 记录的一致（${item.durationSec} s ±0.1）`, origin: 'brief', measure: { check: 'duration', value: item.durationSec, tol: 0.1 } });
    list.push(
      { id: 'fps', text: '帧率恒定且 ≥ 24 fps', origin: 'iris-convention', measure: { check: 'fps', min: 24 } },
      { id: 'bt709', text: '颜色标签是 BT.709', origin: 'iris-convention', measure: { check: 'bt709' } },
      { id: 'frozen-in-motion', text: '运动段内的冻结帧 ≤ 1%', origin: 'iris-convention', measure: { check: 'frozen_in_motion', maxRatio: 0.01 } },
      { id: 'black-runs', text: '没有超过 0.5 s 的连续黑帧', origin: 'iris-convention', measure: { check: 'black_frames', maxRunSec: 0.5 } },
      { id: 'black-start', text: '第一帧不是黑场', origin: 'iris-convention', measure: { check: 'no_black_start', withinSec: 0.5 } },
    );
    if (/idle|loop|待机/i.test(`${item.family ?? ''} ${item.brief ?? ''}`)) list.push({ id: 'loop-seam', text: '待机动画首尾能接上（末帧→首帧的变化 ≤ 1.5× 运动中位步长且 < 3.0）', origin: 'iris-convention', measure: { check: 'loop_seam', maxRatio: 1.5, maxAbs: 3 } });
    list.push(
      { id: 'lufs', text: '有声音时整体响度 -14 LUFS（±1.5）', origin: 'iris-convention', measure: { check: 'lufs', target: -14, tol: 1.5, optional: true } },
      { id: 'true-peak', text: '有声音时真峰值 ≤ -1.0 dBTP', origin: 'iris-convention', measure: { check: 'true_peak', max: -1, optional: true } },
    );
  }
  return list.map(entry => ({ ...entry, kind: 'measured' }));
}

CHECKS.sha_matches = (f, _m, ctx) => {
  if (!f?.exists) return out('fail', '缺文件', 'manifest 里的 sha256');
  if (!ctx.item?.sha256) return unknown('manifest 里的 sha256', 'manifest has no sha256');
  return pf(f.sha256 === ctx.item.sha256, f.sha256.slice(0, 12), ctx.item.sha256.slice(0, 12));
};

const COMPACT = f => ({ kind: f.kind, decodes: f.decodes, width: f.width ?? null, height: f.height ?? null, fps: f.fps ?? null, duration: f.duration ?? null, pixFmt: f.pixFmt ?? null, audio: f.audio ? { lufs: f.audio.lufs, truePeakDbtp: f.audio.truePeakDbtp } : null, stutterRatio: f.motion?.stutterRatio ?? null, blackLongestSec: f.black?.longestSec ?? null });

/** Check every manifest item of a generation library. Returns the creative-checks.json document. */
export function probeLibrary(dir, { now = new Date().toISOString(), probe = probeFile } = {}) {
  const manifest = readFileSync(join(dir, 'manifest.jsonl'), 'utf8').split('\n').filter(line => line.trim()).map(line => JSON.parse(line));
  const items = manifest.map(item => {
    const file = join(dir, ...String(item.media).split('/'));
    const facts = probe(file);
    const scope = deliveryScope(item);
    const results = libraryProfile(item).map(entry => {
      const head = { id: entry.id, text: entry.text, kind: entry.kind, origin: entry.origin };
      // Delivery-format conventions on an intermediate: recorded as n/a (不适用), counted neither as pass nor fail.
      if (entry.scope === 'deliverable' && !scope.deliverable) return { ...head, scope: 'deliverable', status: 'n/a', measured: null, expected: '只查成片交付物', note: scope.reason };
      return { ...head, ...(entry.scope ? { scope: entry.scope } : {}), ...evaluateMeasure(entry.measure, facts, { item }) };
    }).filter(r => r.status !== 'n/a' || r.scope === 'deliverable');
    return { itemId: item.id, artifactHash: facts.sha256 ?? null, verifier: VERIFIER, deliverable: scope.deliverable, facts: COMPACT(facts), results };
  });
  return { schema: PROBE_SCHEMA, verifier: VERIFIER, generatedAt: now, source: 'local generation library', items, summary: summarizeChecks(items) };
}

/**
 * Items passing every applicable measured check, and the failing checks by count. n/a (不适用) results count
 * neither as pass nor as fail and are left out of `checks`; they are tallied apart in `notApplicable`.
 */
export function summarizeChecks(items) {
  const failing = {};
  const unknownBy = {};
  const naBy = {};
  for (const item of items) for (const r of item.results) {
    if (r.status === 'fail') failing[r.id] = (failing[r.id] ?? 0) + 1;
    if (r.status === 'unknown') unknownBy[r.id] = (unknownBy[r.id] ?? 0) + 1;
    if (r.status === 'n/a') naBy[r.id] = (naBy[r.id] ?? 0) + 1;
  }
  const byCount = table => Object.entries(table).sort((a, b) => b[1] - a[1]).map(([id, count]) => ({ id, count }));
  return {
    items: items.length,
    allPass: items.filter(item => item.results.every(r => r.status === 'pass' || r.status === 'n/a')).length,
    anyFail: items.filter(item => item.results.some(r => r.status === 'fail')).length,
    checks: items.reduce((n, item) => n + item.results.filter(r => r.status !== 'n/a').length, 0),
    notApplicable: items.reduce((n, item) => n + item.results.filter(r => r.status === 'n/a').length, 0),
    failingChecks: byCount(failing),
    unknownChecks: byCount(unknownBy),
    notApplicableChecks: byCount(naBy),
  };
}

// ----------------------------------------------------------------------------------------------- brief runs

function globToRegex(pattern) {
  return new RegExp(`^${pattern.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i');
}

/** A brief's measured expectations against a run folder (deliverables at the top level). */
export function probeBriefRun(brief, runDir, { trace = null, inputs = null, probe = probeFile } = {}) {
  const names = existsSync(runDir) ? readdirSync(runDir).filter(name => statSync(join(runDir, name)).isFile()) : [];
  const cache = new Map();
  const factsOf = path => { if (!cache.has(path)) cache.set(path, probe(path)); return cache.get(path); };
  const filesFor = role => {
    const spec = (brief.deliverables ?? []).find(d => d.role === role);
    if (!spec) return [];
    const rx = globToRegex(spec.pattern);
    return names.filter(name => rx.test(name)).sort().map(name => factsOf(join(runDir, name)));
  };
  const textOf = facts => (facts?.exists ? readFileSync(join(runDir, facts.file), 'utf8') : null);
  const ctx = {
    runDir, trace, inputs,
    files: filesFor,
    other: role => filesFor(role)[0],
    inputFacts: name => (existsSync(join(runDir, name)) ? factsOf(join(runDir, name)) : null),
    text: textOf,
    table: facts => { const text = textOf(facts); return text === null ? null : parseCsv(text); },
  };
  const results = [];
  brief.expectations.forEach((text, index) => {
    const tag = brief.expectation_tags[index];
    if (tag.kind !== 'measured') return;
    const m = tag.measure;
    let verdict;
    if (RUN_LEVEL.has(m.check) || m.on === 'trace' || m.on === 'inputs') verdict = evaluateMeasure(m, null, ctx);
    else {
      const files = filesFor(m.on);
      if (!files.length) verdict = out('fail', '缺文件', m.on, `no ${m.on} deliverable`);
      else {
        const each = files.map(f => evaluateMeasure(m, f, ctx));
        const worst = each.find(r => r.status === 'fail') ?? each.find(r => r.status === 'unknown') ?? each[0];
        verdict = files.length > 1 ? { ...worst, measured: each.map((r, i) => `${files[i].file}: ${r.measured}`).join('; ') } : worst;
      }
    }
    const artifactHash = m.on && !['trace', 'inputs'].includes(m.on) ? (filesFor(m.on).map(f => f.sha256).filter(Boolean).join('+') || null) : null;
    results.push({ id: tag.id, text, origin: tag.origin, ...(tag.gate ? { gate: tag.gate } : {}), ...verdict, artifactHash, verifier: VERIFIER });
  });
  return { schema: PROBE_SCHEMA, verifier: VERIFIER, brief: { id: brief.id, name: brief.name }, results };
}

// ----------------------------------------------------------------------------------------------- CLI

function main(argv) {
  const args = {};
  const files = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i].startsWith('--')) { const next = argv[i + 1]; if (next && !next.startsWith('--')) { args[argv[i].slice(2)] = next; i += 1; } else args[argv[i].slice(2)] = true; } else files.push(argv[i]);
  }
  if (!hasFfmpeg()) { console.error('ffprobe / ffmpeg not found on PATH'); process.exitCode = 3; return; }
  if (args.library) {
    const dir = resolve(String(args.library));
    const doc = probeLibrary(dir);
    const file = args.out ? resolve(String(args.out)) : join(dir, 'creative-checks.json');
    writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
    const s = doc.summary;
    console.log(`${s.items} items, ${s.checks} measured checks (${s.notApplicable} n/a); all pass: ${s.allPass}; any fail: ${s.anyFail}`);
    for (const row of s.failingChecks) console.log(`  fail ×${row.count}  ${row.id}`);
    for (const row of s.unknownChecks) console.log(`  unknown ×${row.count}  ${row.id}`);
    console.log(`→ ${file}`);
    return;
  }
  if (args.brief) {
    const briefs = JSON.parse(readFileSync(join(HERE, 'briefs.json'), 'utf8')).evals;
    const brief = briefs.find(b => String(b.id) === String(args.brief) || b.name === args.brief);
    if (!brief) { console.error(`no brief ${args.brief}`); process.exitCode = 2; return; }
    const trace = args.trace ? JSON.parse(readFileSync(resolve(String(args.trace)), 'utf8')) : null;
    const inputs = args.inputs ? JSON.parse(readFileSync(resolve(String(args.inputs)), 'utf8')) : null;
    const doc = probeBriefRun(brief, resolve(String(args.run ?? '.')), { trace, inputs });
    console.log(JSON.stringify(doc, null, 2));
    return;
  }
  if (!files.length) { console.log('usage: node eval/creative/probe.mjs FILE… | --library DIR [--out FILE] | --brief ID --run DIR [--trace FILE] [--inputs FILE]'); return; }
  console.log(JSON.stringify({ verifier: VERIFIER, files: files.map(file => probeFile(resolve(file))) }, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
