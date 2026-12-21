// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { validateSpec } from '../tools/iris/pipeline/spec.js';

const DIR = '.agents/skills/launch-video';

describe('launch-video skill package', () => {
  it('passes skill.validate', async () => {
    const { runSkillCommand } = await import('../tools/iris/skill-commands.js');
    const result = await runSkillCommand('skill.validate', { fromDir: DIR });
    expect(result).toMatchObject({ ok: true, manifest: { id: 'community.launch-video' }, warnings: [] });
  });

  it('ships a 15 s MVP spec that validates and follows wide → action → close-up', async () => {
    const spec = JSON.parse(await readFile(`${DIR}/examples/pipeline-spec.json`, 'utf8'));
    expect(validateSpec(spec)).toEqual([]);
    expect(spec.output.durationMs).toBe(15000);
    const visual = spec.tracks.visual as Array<{ id: string; kind: string; startMs: number; durationMs: number }>;
    expect(visual.map(clip => clip.id)).toEqual(['hook-result', 'ui-wide', 'ui-action', 'result-close', 'end-card']);
    visual.slice(1).forEach((clip, index) => expect(clip.startMs).toBe(visual[index].startMs + visual[index].durationMs));
    expect(spec.tracks.audio.find((clip: { role: string }) => clip.role === 'voice')).toBeTruthy();
  });

  it('declares the gates and evals the SKILL.md rounds rely on', async () => {
    const skill = await readFile(`${DIR}/SKILL.md`, 'utf8');
    for (const gate of ['approve-script', 'review-mvp', 'review-cut']) expect(skill).toContain(gate);
    for (const command of ['capture.ui', 'audio.transcribe', 'timeline.align', 'composition.patch', 'media.frames', 'review.submit', 'run.archive']) {
      expect(skill).toContain(command);
    }
    const evals = JSON.parse(await readFile(`${DIR}/evals/cases.json`, 'utf8'));
    expect(evals.cases.map((item: { id: string }) => item.id)).toEqual(['mvp-15s-real-ui', 'reference-one-dimension', 'scoped-fix-keeps-locks']);
  });
});
