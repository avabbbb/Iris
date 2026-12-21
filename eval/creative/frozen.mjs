// Frozen baseline outputs and grader drift (creative rounds).
//
// The baseline arm (a bare agent without Iris skills or tools, using the strongest real alternative) produces its
// outputs ONCE. They are frozen with content hashes (FROZEN.json next to the files) and re-graded every round. Since
// the files never change, every expectation that flips between rounds on an unchanged artifact under the same
// verifier is grader noise — Cinetic saw the same unchanged baseline films meet 42, 39 and 41 of 56 expectations in
// three rounds (github.com/Leonxlnx/cinetic, MIT, docs/evaluation.md).
//
// Each grade row carries the verifier that produced it ({ id, version, hash }: for the probe the hash is its `chk_…`
// content version from eval/lib/checks-version.mjs; for a judge, its prompt version and prompt hash) and the
// artifact's hash, so a flip is classified, never guessed (the media counterpart of `npm run eval:rejudge`):
//   noise            same artifact, same verifier → the grader disagreed with itself
//   verifier-changed same artifact, different verifier version / hash → re-validate the verifier, not drift
//   artifact-changed the file changed → not drift; on a frozen baseline it means the freeze is broken
//
// Pure functions except freezeOutputs / verifyFrozen, which read the folder.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

export const FROZEN_SCHEMA = 'iris.creative-frozen/1';
export const GRADE_SCHEMA = 'iris.creative-grade/1';
export const FROZEN_FILE = 'FROZEN.json';

const sha = buffer => createHash('sha256').update(buffer).digest('hex');

function walk(dir) {
  const out = [];
  const visit = current => {
    for (const name of readdirSync(current).sort()) {
      const full = join(current, name);
      if (statSync(full).isDirectory()) visit(full);
      else if (relative(dir, full) !== FROZEN_FILE) out.push(full);
    }
  };
  visit(dir);
  return out;
}

/**
 * The FROZEN.json document for a finished output folder (the caller writes it).
 * @param {string} dir
 * @param {{ arm?: string, briefId?: number | null, frozenAt?: string, producedBy?: string | null }} [options]
 */
export function freezeOutputs(dir, { arm, briefId, frozenAt = new Date().toISOString(), producedBy = null } = {}) {
  const files = walk(dir).map(full => ({ path: relative(dir, full).split('\\').join('/'), sha256: sha(readFileSync(full)), bytes: statSync(full).size }));
  return { schema: FROZEN_SCHEMA, arm, briefId, frozenAt, producedBy, files, hash: sha(JSON.stringify(files.map(f => [f.path, f.sha256]))) };
}

/** Does the folder still hold exactly the frozen files? */
export function verifyFrozen(dir, frozen = JSON.parse(readFileSync(join(dir, FROZEN_FILE), 'utf8'))) {
  const now = new Map(walk(dir).map(full => [relative(dir, full).split('\\').join('/'), full]));
  const changed = [];
  const missing = [];
  for (const file of frozen.files) {
    const full = now.get(file.path);
    if (!full || !existsSync(full)) missing.push(file.path);
    else if (sha(readFileSync(full)) !== file.sha256) changed.push(file.path);
    now.delete(file.path);
  }
  const added = [...now.keys()];
  return { ok: !changed.length && !missing.length && !added.length, changed, missing, added };
}

const key = row => `${row.arm}\u0000${row.briefId}\u0000${row.expectationId}`;
const sameVerifier = (a, b) => a?.id === b?.id && a?.version === b?.version && a?.hash === b?.hash;

/**
 * Compare two rounds of grade rows ({ arm, briefId, expectationId, kind, status, artifactHash, verifier }).
 * Only rows present in both rounds with a definite status (pass / fail) count. Returns the flip table and,
 * per arm, how many expectations were met in each round (Cinetic's 42 / 39 / 41 view).
 */
export function gradeDrift(previous, current, { arms = null } = {}) {
  const before = new Map(previous.map(row => [key(row), row]));
  const rows = [];
  const counts = { compared: 0, flips: 0, noise: 0, verifierChanged: 0, artifactChanged: 0 };
  const byKind = {};
  for (const row of current) {
    if (arms && !arms.includes(row.arm)) continue;
    const old = before.get(key(row));
    if (!old || !['pass', 'fail'].includes(old.status) || !['pass', 'fail'].includes(row.status)) continue;
    counts.compared += 1;
    if (old.status === row.status) continue;
    counts.flips += 1;
    const cause = old.artifactHash !== row.artifactHash ? 'artifact-changed' : sameVerifier(old.verifier, row.verifier) ? 'noise' : 'verifier-changed';
    if (cause === 'noise') counts.noise += 1;
    else if (cause === 'verifier-changed') counts.verifierChanged += 1;
    else counts.artifactChanged += 1;
    const kind = row.kind ?? 'unknown';
    byKind[kind] = byKind[kind] ?? { flips: 0, noise: 0 };
    byKind[kind].flips += 1;
    if (cause === 'noise') byKind[kind].noise += 1;
    rows.push({ arm: row.arm, briefId: row.briefId, expectationId: row.expectationId, kind, from: old.status, to: row.status, cause, verifier: { before: old.verifier ?? null, after: row.verifier ?? null } });
  }
  const met = rowsOf => {
    const out = {};
    for (const row of rowsOf) {
      if (arms && !arms.includes(row.arm)) continue;
      out[row.arm] = out[row.arm] ?? { met: 0, graded: 0 };
      if (['pass', 'fail'].includes(row.status)) { out[row.arm].graded += 1; if (row.status === 'pass') out[row.arm].met += 1; }
    }
    return out;
  };
  return { ...counts, noiseRate: counts.compared ? Math.round((counts.noise / counts.compared) * 1000) / 1000 : null, byKind, metBefore: met(previous), metAfter: met(current), rows };
}

/** One grade row from a probe result (eval/creative/probe.mjs probeBriefRun) or a judge's verdict. */
export function gradeRow({ round, arm, briefId, expectationId, kind, origin, gate = null, status, artifactHash, verifier, reason = null }) {
  return { schema: GRADE_SCHEMA, round, arm, briefId, expectationId, kind, origin, ...(gate ? { gate } : {}), status, artifactHash: artifactHash ?? null, verifier: verifier ?? null, ...(reason ? { reason } : {}) };
}
