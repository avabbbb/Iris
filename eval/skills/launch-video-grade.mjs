// launch-video Skill 的判分器：读一条 pipeline run 的真实 trace，按 .agents/skills/launch-video/evals/cases.json
// 里 grader: "trace" 的用例逐项判 pass / fail，并写出证据。grader: "conversation" 的用例（比如参考视频借了哪一维）
// 只看 trace 判不了，原样标成 manual，不猜。
//
// 输入：{ trace }（pipeline.run.get 的结果）、steps（store.listSteps(runId)，带调用参数；run.get 的公开 trace 不带参数）、
// getSpec(version)、getArtifact(id)。
import { lockedClipsUnchanged } from '../../tools/iris/pipeline/spec.js';

const GENERATE_TOOLS = /^(image|video)\.|generate/;
const ORDER = ['wide', 'action', 'close-up'];

function succeeded(steps, tool) {
  return steps.filter(step => step.tool === tool && step.status === 'succeeded');
}

function roleOf(clip) {
  const label = String(clip.label || '').toLowerCase();
  return ORDER.find(role => label.startsWith(role)) || null;
}

const checks = {
  durationMs(expected, { getSpec }) {
    const actual = getSpec(1)?.output?.durationMs;
    return { pass: actual === expected, evidence: `v1 output.durationMs = ${actual}` };
  },
  uiFromCaptureOnly(expected, { getSpec, getArtifact }) {
    const ui = getSpec(1).tracks.visual.filter(clip => clip.kind !== 'color');
    const notCaptured = ui.filter(clip => getArtifact(clip.artifactId)?.source?.type !== 'capture.ui').map(clip => clip.id);
    return { pass: (notCaptured.length === 0) === expected, evidence: notCaptured.length ? `非录屏来源：${notCaptured.join(', ')}` : `${ui.length} 个画面片段都来自 capture.ui` };
  },
  noGeneratedVideo(expected, { trace }) {
    const generated = trace.steps.filter(step => GENERATE_TOOLS.test(step.tool)).map(step => step.tool);
    return { pass: (generated.length === 0) === expected, evidence: generated.length ? `出现生成步骤：${generated.join(', ')}` : 'trace 里没有图像 / 视频生成步骤' };
  },
  order(expected, { getSpec }) {
    const roles = getSpec(1).tracks.visual.slice().sort((a, b) => a.startMs - b.startMs).map(roleOf).filter(Boolean);
    const firstOf = role => roles.indexOf(role);
    const pass = expected.every(role => firstOf(role) >= 0) && expected.every((role, index) => index === 0 || firstOf(role) > firstOf(expected[index - 1]));
    return { pass, evidence: `v1 画面顺序：${roles.join(' → ') || '（没有标注）'}` };
  },
  voiceTrack(expected, { getSpec }) {
    const voice = getSpec(1).tracks.audio.filter(clip => clip.role === 'voice').length;
    return { pass: (voice > 0) === expected, evidence: `v1 配音片段 ${voice} 个` };
  },
  reviewedBeforeFinal(expected, { trace, steps }) {
    const finals = succeeded(steps, 'composition.render').filter(step => step.args?.preset === 'final');
    const pass = finals.length > 0 && finals.every(step => trace.rounds.some(round => round.version === step.args.version && round.verdict === 'pass'));
    return { pass: pass === expected, evidence: `final 渲染 ${finals.length} 次，均有该版 pass 评审：${pass}` };
  },
  lockedClipsUnchanged(expected, { trace, getSpec }) {
    const versions = trace.versions.map(version => version.version).filter(version => version > 0).sort((a, b) => a - b);
    const broken = [];
    for (let index = 1; index < versions.length; index += 1) {
      const violations = lockedClipsUnchanged(getSpec(versions[index - 1]), getSpec(versions[index]));
      if (violations.length) broken.push(`v${versions[index - 1]}→v${versions[index]}: ${violations.join(', ')}`);
    }
    return { pass: (broken.length === 0) === expected, evidence: broken.length ? broken.join('; ') : `${versions.length} 个版本之间锁定片段逐字节一致` };
  },
  patchScopedToReview(expected, { steps }) {
    const scoped = succeeded(steps, 'composition.patch').filter(step => step.args?.reviewRoundId);
    return { pass: (scoped.length > 0) === expected, evidence: `带 reviewRoundId 的修补 ${scoped.length} 次` };
  },
  framesComparedWithPrevious(expected, { steps }) {
    const compared = succeeded(steps, 'media.frames').filter(step => step.args?.compareWith);
    return { pass: (compared.length > 0) === expected, evidence: `带 compareWith 的抽帧 ${compared.length} 次` };
  },
};

export function gradeLaunchVideoRun({ cases, trace, steps = trace.steps, getSpec, getArtifact }) {
  return cases.map(item => {
    if (item.grader !== 'trace') return { id: item.id, status: 'manual', reason: '对话层面的要求，trace 判不了，需要人看' };
    const results = Object.entries(item.expect).map(([key, expected]) => {
      const check = checks[key];
      if (!check) return { key, pass: false, evidence: `判分器没有 ${key} 这项检查` };
      return { key, ...check(expected, { trace, steps, getSpec, getArtifact }) };
    });
    return { id: item.id, status: results.every(result => result.pass) ? 'pass' : 'fail', results };
  });
}

export const LAUNCH_VIDEO_TRACE_CHECKS = Object.freeze(Object.keys(checks));
