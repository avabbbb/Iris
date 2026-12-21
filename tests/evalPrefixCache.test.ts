// @vitest-environment node
// Prefix-cache check (2026-12-21): replays the real kernel offline (fake model server, no model call) and keeps the
// documented contract — memory and turn context ride in the user message, so the system prompt + tool list stay
// byte-identical across turns. Scenarios that change the prefix today (skill installed, user skill bound, tool
// expansion) are findings: reported, not enforced here, because changing them is a product decision.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');

describe('npm run eval:prefix-cache', () => {
  it('keeps system + tools byte-identical when only memory or turn context changes, and reports where the prefix moves', () => {
    const out = join(mkdtempSync(join(tmpdir(), 'iris-prefix-')), 'prefix-cache.json');
    const result = spawnSync(process.execPath, ['scripts/eval-prefix-cache.mjs', '--json', out], { cwd: ROOT, encoding: 'utf8', timeout: 90_000 });
    expect(result.status, result.stderr || result.stdout).toBe(0);
    const report = JSON.parse(readFileSync(out, 'utf8'));
    expect(report.broken).toEqual([]);
    const by = Object.fromEntries(report.scenarios.map((scenario: Record<string, any>) => [scenario.id, scenario]));
    for (const id of ['no-change', 'memory-written', 'turn-context-changed']) {
      expect(by[id], id).toMatchObject({ mustHold: true, holds: true, acrossTurns: { systemIdentical: true, toolsIdentical: true, historyStable: true, uncachedFromChange: 0 } });
    }
    expect(by['memory-written'].changeInTrailingUserMessage).toBe(true);
    for (const id of ['skill-installed', 'user-skill-bound', 'tools-expanded']) {
      expect(by[id], id).toMatchObject({ mustHold: false });
      expect(typeof by[id].acrossTurns.prefixStable).toBe('boolean');
    }
    // Tool expansion happens inside turn 1 (request 1 → 2); after that the expanded list stays put.
    expect(by['tools-expanded'].requests.turn1).toBe(2);
    expect(by['tools-expanded'].withinTurn1).toMatchObject({ systemIdentical: true, toolsIdentical: false, firstDiff: 'tools' });
  }, 120_000);
});
