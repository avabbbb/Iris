// Version of the checks that decide a chat trial's verdict (2026-12-21). Adapted from the frozen-verifier rule in
// "MiniMax Code" (arXiv 2612.13801, §6.1 and Appendix B.1): a verdict is only comparable with another verdict made
// by the same checks, and a changed check is validated by re-judging archived trials, never by overwriting the
// verdicts they already had.
//
// The version is a content hash of the files whose code turns a captured world into item verdicts. Change one of
// them and every new trial record carries a new `checks.version`; `npm run eval:rejudge` re-judges archived worlds
// with the current checks and lists the verdicts that changed.
//
// Pure apart from reading the listed files.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const evalRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Files whose code decides a chat verdict (graders, derived checks, core intent, the verdict rule). */
export const CHECK_FILES = ['graders/chat.mjs', 'graders/predicates.mjs', 'lib/derived-checks.mjs', 'lib/core-intent.mjs', 'lib/verdict.mjs'];

/**
 * Files whose code decides a creative brief's measured expectations (eval/creative/probe.mjs, 2026-12-21). Same rule:
 * a measured expectation is only comparable with one measured by the same probe, and the frozen baseline's re-grades
 * (eval/creative/frozen.mjs) tell grader noise from a changed probe by this version.
 */
export const CREATIVE_CHECK_FILES = ['creative/probe.mjs'];

/** `chk_` + 12 hex chars of sha256 over the creative check files. */
export function creativeChecksVersion(root = evalRoot) {
  return versionOf(CREATIVE_CHECK_FILES, root);
}

/** `chk_` + 12 hex chars of sha256 over the check files (line endings normalised, so Windows and POSIX agree). */
export function checksVersion(root = evalRoot) {
  return versionOf(CHECK_FILES, root);
}

function versionOf(files, root) {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(`${file}\n`);
    hash.update(readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n'));
  }
  return `chk_${hash.digest('hex').slice(0, 12)}`;
}
