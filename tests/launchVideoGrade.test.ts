// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { gradeLaunchVideoRun, LAUNCH_VIDEO_TRACE_CHECKS } from '../eval/skills/launch-video-grade.mjs';

type Clip = Record<string, unknown>;
const spec = (visual: Clip[], extra: Partial<Record<'text' | 'captions' | 'audio', Clip[]>> = {}, durationMs = 15000) => ({
  schemaVersion: 2, output: { width: 1920, height: 1080, fps: 30, durationMs },
  tracks: { visual, text: [], captions: [], audio: [], ...extra },
});
const voice = { id: 'vo-1', role: 'voice', artifactId: 'tts', startMs: 0, durationMs: 3000, locked: true };
const goodV1 = spec([
  { id: 'w', kind: 'image', artifactId: 'cap-wide', startMs: 0, durationMs: 3000, label: 'wide: ui', locked: false },
  { id: 'a', kind: 'video', artifactId: 'cap-rec', startMs: 3000, durationMs: 8000, label: 'action: rec', locked: false },
  { id: 'c', kind: 'image', artifactId: 'cap-close', startMs: 11000, durationMs: 4000, label: 'close-up: result', locked: false },
], { audio: [voice] });
const step = (tool: string, args: Record<string, unknown> = {}) => ({ tool, status: 'succeeded', args });
const artifacts: Record<string, { source: { type: string } }> = {
  'cap-wide': { source: { type: 'capture.ui' } },
  'cap-rec': { source: { type: 'capture.ui' } },
  'cap-close': { source: { type: 'capture.ui' } },
  gen: { source: { type: 'image.generate' } },
};

async function cases() {
  return JSON.parse(await readFile('.agents/skills/launch-video/evals/cases.json', 'utf8')).cases;
}

describe('launch-video grader', () => {
  it('has a check for every expectation of every trace case', async () => {
    for (const item of (await cases()).filter((entry: { grader: string }) => entry.grader === 'trace')) {
      for (const key of Object.keys(item.expect)) expect(LAUNCH_VIDEO_TRACE_CHECKS).toContain(key);
    }
  });

  it('passes a clean run and leaves the conversation case to a person', async () => {
    const v2 = structuredClone(goodV1);
    (v2.tracks.visual[2] as Clip).artifactId = 'cap-wide';
    const steps = [step('capture.ui'), step('composition.patch'), step('composition.patch', { reviewRoundId: 'r1' }), step('media.frames', { compareWith: { version: 1 } }), step('composition.render', { preset: 'final', version: 2 })];
    const grades = gradeLaunchVideoRun({
      cases: await cases(), steps,
      trace: { steps, versions: [{ version: 1 }, { version: 2 }], rounds: [{ version: 1, verdict: 'revise' }, { version: 2, verdict: 'pass' }] },
      getSpec: (version: number) => (version === 1 ? goodV1 : v2), getArtifact: (id: string) => artifacts[id],
    });
    expect(grades.map(grade => grade.status)).toEqual(['pass', 'manual', 'pass']);
  });

  it('fails generated UI, a changed locked clip, an unscoped fix and an unreviewed final', async () => {
    const badV1 = spec([
      { id: 'w', kind: 'image', artifactId: 'gen', startMs: 0, durationMs: 15000, label: 'wide: ui', locked: false },
    ], { audio: [voice] }, 20000);
    const v2 = structuredClone(badV1);
    (v2.tracks.audio[0] as Clip).gainDb = -3;
    const steps = [step('image.generate'), step('composition.patch'), step('composition.patch'), step('media.frames'), step('composition.render', { preset: 'final', version: 2 })];
    const grades = gradeLaunchVideoRun({
      cases: await cases(), steps,
      trace: { steps, versions: [{ version: 1 }, { version: 2 }], rounds: [{ version: 1, verdict: 'revise' }] },
      getSpec: (version: number) => (version === 1 ? badV1 : v2), getArtifact: (id: string) => artifacts[id],
    });
    const failed = (id: string) => grades.find(grade => grade.id === id)!.results!.filter(result => !result.pass).map(result => result.key);
    expect(failed('mvp-15s-real-ui')).toEqual(['durationMs', 'uiFromCaptureOnly', 'noGeneratedVideo', 'order', 'reviewedBeforeFinal']);
    expect(failed('scoped-fix-keeps-locks')).toEqual(['lockedClipsUnchanged', 'patchScopedToReview', 'framesComparedWithPrevious']);
  });
});
