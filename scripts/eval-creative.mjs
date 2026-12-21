#!/usr/bin/env node
// Creative brief rounds (Cinetic-style evaluation adapted to Iris). Everything here is free: no model call, no
// generation. Real rounds need the user's OK, a token cap and a generation cap.
//
//   npm run eval:creative-round -- briefs                      validate eval/creative/briefs.json, counts per brief
//   npm run eval:creative-round -- probe --library DIR         measured checks for every library item → DIR/creative-checks.json
//   npm run eval:creative-round -- plan [--round N]            dry-run: runs, tokens and minutes per arm (nothing sent)
//   npm run eval:creative-round -- freeze --dir DIR --arm bare-agent --brief ID   hash a finished output folder → DIR/FROZEN.json
//   npm run eval:creative-round -- verify --dir DIR            is the frozen folder unchanged?
//   npm run eval:creative-round -- drift --before FILE --after FILE   flips on unchanged artifacts (grader noise)
//   npm run eval:creative-round -- findings [--library DIR]    A/B reasons → craft rule candidates / taste disagreements
//   npm run eval:creative-round -- ledger                      rules ledger ↔ house rules
//   npm run eval:creative-round -- report --example [--out FILE]   the round report from mock data (示例)
//   npm run eval:creative-round -- report --data FILE [--out FILE] the round report from a round's data file
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { creativeFindings } from '../eval/analysis/creative-findings.mjs';
import { FROZEN_FILE, freezeOutputs, gradeDrift, verifyFrozen } from '../eval/creative/frozen.mjs';
import { briefErrors, briefStats, ledgerErrors, planCreativeRound } from '../eval/creative/round.mjs';
import { buildRoundReport, exampleRoundData } from '../eval/creative/round-report.mjs';
import { latestGenComparisons } from '../eval/review/gen-shape.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [command, ...rest] = process.argv.slice(2);
const args = {};
for (let i = 0; i < rest.length; i += 1) {
  if (!rest[i].startsWith('--')) continue;
  const next = rest[i + 1];
  if (next && !next.startsWith('--')) { args[rest[i].slice(2)] = next; i += 1; } else args[rest[i].slice(2)] = 'true';
}
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));
const briefsFile = path.join(root, 'eval', 'creative', 'briefs.json');
const dataDir = path.join(root, 'eval', 'review-data');
const write = (file, text) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, text); console.log(`→ ${path.relative(root, file)}`); };

async function knownChecks() {
  const { CHECKS } = await import('../eval/creative/probe.mjs');
  return new Set(Object.keys(CHECKS));
}

const commands = {
  async briefs() {
    const briefs = readJson(briefsFile);
    const errors = briefErrors(briefs, { knownChecks: await knownChecks() });
    for (const row of briefStats(briefs)) console.log(`${String(row.id).padStart(2)} ${row.name.padEnd(22)} ${String(row.expectations).padStart(2)} 条（测量 ${row.measured} / 判断 ${row.judged} / 人 ${row.human}；brief ${row.brief} / 惯例 ${row.convention}；门槛 ${row.gates}）`);
    if (errors.length) { for (const error of errors) console.error(`  ✗ ${error}`); process.exitCode = 1; } else console.log('briefs ok');
  },
  async probe() {
    const { hasFfmpeg, probeLibrary } = await import('../eval/creative/probe.mjs');
    if (!hasFfmpeg()) { console.error('ffprobe / ffmpeg not found on PATH'); process.exitCode = 3; return; }
    const dir = path.resolve(String(args.library ?? process.env.IRIS_GEN_LIBRARY ?? path.join(dataDir, 'gen-library')));
    if (!existsSync(path.join(dir, 'manifest.jsonl'))) { console.error(`no manifest.jsonl in ${dir}`); process.exitCode = 3; return; }
    const doc = probeLibrary(dir);
    write(args.out ? path.resolve(String(args.out)) : path.join(dir, 'creative-checks.json'), JSON.stringify(doc, null, 2) + '\n');
    console.log(`${doc.summary.items} items; all measured checks pass: ${doc.summary.allPass}; failing checks: ${doc.summary.failingChecks.map(r => `${r.id} ×${r.count}`).join(', ') || 'none'}`);
  },
  async plan() {
    const config = readJson(path.resolve(String(args.config ?? path.join(root, 'eval', 'experiments', 'creative-cinetic.json'))));
    const plan = planCreativeRound(config, readJson(briefsFile), { round: Number(args.round ?? 1) });
    for (const arm of plan.arms) console.log(`${arm.id.padEnd(11)} runs ${arm.runsThisRound}${arm.reused ? ` (+${arm.reused} frozen, reused)` : ''}  tokens ${arm.tokens ?? '—'}  minutes ${arm.minutes ?? '—'}`);
    console.log(`judging: ${plan.judging.outputsGraded} outputs, ${plan.judging.comparisons} comparisons, ~${plan.judging.tokens} tokens (${plan.judging.note})`);
    console.log(`total ~${plan.totalTokens} tokens; Iris per run ≈ ${plan.ratioVsBaseline}× baseline; ${plan.money}; requests sent: ${plan.sent}`);
    write(path.join(dataDir, 'creative-plan.json'), JSON.stringify(plan, null, 2) + '\n');
  },
  async freeze() {
    const dir = path.resolve(String(args.dir));
    const doc = freezeOutputs(dir, { arm: String(args.arm ?? 'bare-agent'), briefId: args.brief ? Number(args.brief) : null, producedBy: args.by ?? null });
    write(path.join(dir, FROZEN_FILE), JSON.stringify(doc, null, 2) + '\n');
    console.log(`${doc.files.length} files frozen, hash ${doc.hash.slice(0, 12)}`);
  },
  async verify() {
    const result = verifyFrozen(path.resolve(String(args.dir)));
    console.log(result.ok ? 'frozen outputs unchanged' : `changed: ${result.changed.join(', ') || '—'}; missing: ${result.missing.join(', ') || '—'}; added: ${result.added.join(', ') || '—'}`);
    if (!result.ok) process.exitCode = 1;
  },
  async drift() {
    const load = file => { const text = readFileSync(path.resolve(String(file)), 'utf8'); return text.trim().startsWith('[') ? JSON.parse(text) : text.split('\n').filter(Boolean).map(line => JSON.parse(line)); };
    const result = gradeDrift(load(args.before), load(args.after), args.arm ? { arms: [String(args.arm)] } : {});
    console.log(`compared ${result.compared}; flips ${result.flips} (noise ${result.noise}, verifier changed ${result.verifierChanged}, artifact changed ${result.artifactChanged}); noise rate ${result.noiseRate}`);
    if (args.out) write(path.resolve(String(args.out)), JSON.stringify(result, null, 2) + '\n');
  },
  async findings() {
    const dir = path.resolve(String(args.library ?? process.env.IRIS_GEN_LIBRARY ?? path.join(dataDir, 'gen-library')));
    const rows = existsSync(path.join(dir, 'comparisons.jsonl')) ? readFileSync(path.join(dir, 'comparisons.jsonl'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
    const result = creativeFindings({ comparisons: latestGenComparisons(rows) });
    console.log(`comparisons ${result.inputs.comparisons}: craft (rule candidates) ${result.ruleCandidates.length}, taste (recorded disagreement) ${result.disagreements.length}, untagged ${result.untagged.length}`);
    if (args.out) write(path.resolve(String(args.out)), JSON.stringify(result, null, 2) + '\n');
  },
  async ledger() {
    const errors = ledgerErrors(readJson(path.join(root, 'eval', 'creative', 'rules-ledger.json')));
    if (errors.length) { for (const error of errors) console.error(`  ✗ ${error}`); process.exitCode = 1; } else console.log('rules ledger ok');
  },
  async report() {
    const data = args.example ? exampleRoundData(readJson(briefsFile)) : readJson(path.resolve(String(args.data)));
    const text = buildRoundReport(data);
    if (args.out) write(path.resolve(String(args.out)), text); else console.log(text);
  },
};

if (!commands[command]) {
  console.log('usage: node scripts/eval-creative.mjs briefs | probe --library DIR | plan [--round N] | freeze --dir DIR --arm ID --brief ID | verify --dir DIR | drift --before FILE --after FILE | findings [--library DIR] | ledger | report --example|--data FILE [--out FILE]');
  process.exitCode = command ? 2 : 0;
} else await commands[command]();
