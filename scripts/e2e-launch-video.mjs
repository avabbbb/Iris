// launch-video Skill 的端到端演练：按 SKILL.md 的六轮，用真实工具调用跑完一条 run，再用判分器判 evals/cases.json。
//   ① capture.ui 录真实界面（截图：全局 / 结果特写；录屏：操作）
//   ③ fake TTS + fixture 转写 + 对齐  ④ 15 秒 v1 → 小样 → probe + 看帧 → 评审 revise
//   ⑤ 定向修补 v2（锁定的配音 / 字幕不变）→ 与 v1 左右对比 → pass → final
//   ⑥ 扩成 30 秒 v3 → 看帧 → pass → final → 归档
// 「产品」是 eval/skills/fixtures/launch-demo-product.html 这个演示页。费用为 0；需要本机 ffmpeg 和一个 Chromium
//（IRIS_CAPTURE_BROWSER 或 Playwright 自带）。第 ② 轮（参考与三栏脚本审批）在对话里发生，这里用固定脚本代替。
//
// 用法：node scripts/e2e-launch-video.mjs [--out .tmp/launch-video-e2e]
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function ok(response, label) {
  if (response?.ok !== true) throw new Error(`${label} 失败：${JSON.stringify(response?.error)}`);
  return response.result;
}

export async function runLaunchVideoScenario({ outDir = join(ROOT, '.tmp', 'launch-video-e2e'), log = console.log } = {}) {
  rmSync(outDir, { recursive: true, force: true });
  const home = join(outDir, 'runtime');
  const authorized = join(outDir, 'authorized-folder');
  mkdirSync(authorized, { recursive: true });
  process.env.IRIS_PIPELINE_HOME = home;
  process.env.IRIS_PIPELINE_ALLOWED_ROOTS = authorized;
  const page = join(authorized, 'product.html');
  copyFileSync(join(ROOT, 'eval/skills/fixtures/launch-demo-product.html'), page);

  const { Pipeline } = await import(pathToFileURL(join(ROOT, 'tools/iris/pipeline/index.js')).href);
  const { gradeLaunchVideoRun } = await import(pathToFileURL(join(ROOT, 'eval/skills/launch-video-grade.mjs')).href);
  const pipeline = new Pipeline({ home });
  const agent = { caller: 'codex' };
  const call = (command, args, mutationId) => pipeline.execute(command, args, { ...agent, mutationId });
  // 用户在 Iris 里批准后同参数重发（模型填的 confirmed 不算数）。
  const approved = async (command, args, mutationId) => {
    const first = await call(command, args, mutationId);
    if (first.error?.code !== 'CONFIRMATION_REQUIRED') return first;
    pipeline.grantApproval(first.error.details.approval.approvalId);
    return call(command, args, mutationId);
  };
  const url = pathToFileURL(page).href;
  // 1280×720 × 1.5 = 1920×1080：演示页 880px 宽，在 1920 视口里会显得很小（第一次演练的评审结论）。
  const viewport = { width: 1280, height: 720, deviceScaleFactor: 1.5 };

  log('① 读产品、录真实界面');
  const brief = { audience: '想给自己项目做发布视频的独立开发者', keyLine: '一句话出片', aspect: '16:9', language: 'zh-CN', durationSec: 15 };
  const runId = ok(await approved('pipeline.run.start', { projectId: 'launch-demo', brief, budget: { maxTasks: 8, maxRounds: 4 }, budgetConfirmed: true }, 'start'), 'run.start').runId;
  const shots = ok(await approved('capture.ui', {
    runId, url, viewport, confirmed: true,
    steps: [
      { action: 'screenshot', name: 'wide' },
      { action: 'click', selector: '#go' },
      { action: 'waitFor', selector: '#result.on' },
      { action: 'screenshot', name: 'close-up', selector: 'main' },
      { action: 'screenshot', name: 'result-card', selector: '#result' },
    ],
  }, 'capture-shots'), 'capture shots').artifacts;
  const recording = ok(await approved('capture.ui', {
    runId, url, viewport, mode: 'video', confirmed: true,
    steps: [{ action: 'wait', ms: 1200 }, { action: 'click', selector: '#go' }, { action: 'waitFor', selector: '#result.on' }, { action: 'wait', ms: 2500 }],
  }, 'capture-action'), 'capture action').artifacts.find(item => item.captureKind === 'recording');
  const wide = shots.find(item => item.label === 'wide');
  const close = shots.find(item => item.label === 'close-up');
  const card = shots.find(item => item.label === 'result-card');
  if (!wide || !close || !card || !recording) throw new Error(`采集产物不全：${JSON.stringify({ shots, recording })}`);

  log('③ 配音 / 转写 / 对齐');
  const script = [
    { id: 'L1', speechText: '做完一个项目，最难的是让别人看懂它', displayText: '做完项目，难在让人看懂', actions: ['看懂'] },
    { id: 'L2', speechText: '写一句需求，点生成', displayText: '写一句，点生成', actions: ['生成'] },
    { id: 'L3', speechText: '配音字幕和节奏都已经对好', displayText: '配音、字幕、节奏都对好' },
  ];
  const tts = ok(await call('audio.tts', { runId, lines: script.map(({ id, speechText, displayText }) => ({ id, speechText, displayText })), voice: { route: 'fake', voiceId: 'calm' } }, 'tts'), 'tts');
  const evidence = [];
  for (const line of tts.lines) evidence.push(ok(await call('audio.transcribe', { runId, artifactId: line.artifactId, engine: 'fixture', language: 'zh' }, `asr-${line.lineId}`), 'asr').evidenceArtifactId);
  const alignment = ok(await call('timeline.align', { runId, lines: script.map(({ id, speechText, actions }) => ({ id, speechText, actions })), evidenceArtifactIds: evidence, startMs: 2500, gapMs: 300 }, 'align'), 'align');
  const L = Object.fromEntries(alignment.lines.map(line => [line.id, line]));

  log('④ 15 秒小样 v1');
  const visual = [
    { id: 'hook-result', kind: 'image', artifactId: close.artifactId, startMs: 0, durationMs: 2500, fit: 'contain', label: 'hook: the result first' },
    { id: 'ui-wide', kind: 'image', artifactId: wide.artifactId, startMs: 2500, durationMs: 2500, fit: 'contain', motion: { type: 'push', amount: 0.04 }, label: 'wide: whole UI' },
    { id: 'ui-action', kind: 'video', artifactId: recording.artifactId, startMs: 5000, durationMs: 6500, fit: 'contain', label: 'action: real recording' },
    { id: 'result-close', kind: 'image', artifactId: close.artifactId, startMs: 11500, durationMs: 2000, fit: 'contain', label: 'close-up: result' },
    { id: 'end-card', kind: 'color', color: '0x0B0B0C', startMs: 13500, durationMs: 1500, label: 'end card' },
  ];
  const v1 = ok(await call('composition.patch', {
    runId, baseVersion: 0,
    ops: [
      { op: 'set_output', output: { width: 1920, height: 1080, fps: 30, durationMs: 15000 } },
      ...visual.map(clip => ({ op: 'add', track: 'visual', clip })),
      { op: 'add', track: 'text', clip: { id: 't-end', text: brief.keyLine, startMs: 13500, durationMs: 1500, position: 'center', size: 72 } },
      ...script.map(line => ({ op: 'add', track: 'captions', clip: { id: `cap-${line.id}`, lineId: line.id, displayText: line.displayText, startMs: L[line.id].startMs, durationMs: L[line.id].endMs - L[line.id].startMs } })),
      ...tts.lines.map(line => ({ op: 'add', track: 'audio', clip: { id: `vo-${line.lineId}`, role: 'voice', artifactId: line.artifactId, startMs: L[line.lineId].voiceStartMs, durationMs: line.durationMs } })),
    ],
    // 用户在小样里认可的：配音和字幕。
    locks: [...script.map(line => `cap-${line.id}`), ...tts.lines.map(line => `vo-${line.lineId}`)],
  }, 'patch-v1'), 'patch v1');
  const draft1 = ok(await call('composition.render', { runId, version: 1, preset: 'draft' }, 'draft-v1'), 'draft v1');
  const probe1 = ok(await call('media.probe', { runId, artifactId: draft1.artifactId }, 'probe-v1'), 'probe v1');
  const frames1 = ok(await call('media.frames', { runId, version: 1, times: [1, 3.5, 8, 12.5] }, 'frames-v1'), 'frames v1');
  const round1 = ok(await call('review.submit', {
    runId, version: 1, verdict: 'revise',
    findings: [{ atSec: 12.5, clipId: 'result-close', layer: 'visual', severity: 'major', issue: '第 12.5 秒结果特写还是整个应用，结果卡片太小看不清', fix: '换成只截结果卡片的那张图，其他片段不动' }],
  }, 'review-1'), 'review 1');

  log('⑤ 只改评审点到的片段 → v2');
  ok(await call('composition.patch', { runId, baseVersion: 1, reviewRoundId: round1.roundId, ops: [{ op: 'update', id: 'result-close', set: { artifactId: card.artifactId } }], note: '按第 1 轮评审把结果特写换成结果卡片截图' }, 'patch-v2'), 'patch v2');
  const draft2 = ok(await call('composition.render', { runId, version: 2, preset: 'draft' }, 'draft-v2'), 'draft v2');
  ok(await call('media.probe', { runId, artifactId: draft2.artifactId }, 'probe-v2'), 'probe v2');
  const frames2 = ok(await call('media.frames', { runId, version: 2, times: [12.5, 13.2], compareWith: { version: 1 } }, 'frames-v2'), 'frames v2');
  ok(await call('review.submit', { runId, version: 2, verdict: 'pass', findings: [{ range: [11.5, 13.5], clipId: 'result-close', layer: 'visual', severity: 'minor', issue: '换成结果卡片截图后清楚可读' }] }, 'review-2'), 'review 2');
  const final15 = ok(await call('composition.render', { runId, version: 2, preset: 'final' }, 'final-v2'), 'final v2');

  log('⑥ 扩成 30 秒 v3');
  ok(await call('composition.patch', {
    runId, baseVersion: 2,
    ops: [
      { op: 'set_output', output: { durationMs: 30000 } },
      { op: 'add', track: 'visual', clip: { id: 'ui-wide-2', kind: 'image', artifactId: wide.artifactId, startMs: 13500, durationMs: 6500, fit: 'contain', motion: { type: 'push', amount: 0.06 }, label: 'wide: second beat' } },
      { op: 'add', track: 'visual', clip: { id: 'ui-action-2', kind: 'video', artifactId: recording.artifactId, startMs: 20000, durationMs: 6500, fit: 'contain', label: 'action: second beat' } },
      { op: 'add', track: 'visual', clip: { id: 'result-close-2', kind: 'image', artifactId: card.artifactId, startMs: 26500, durationMs: 2000, fit: 'contain', label: 'close-up: second beat' } },
      { op: 'update', id: 'end-card', set: { startMs: 28500 } },
      { op: 'update', id: 't-end', set: { startMs: 28500 } },
    ],
    note: '扩成 30 秒完整版，沿用小样的样子',
  }, 'patch-v3'), 'patch v3');
  const draft3 = ok(await call('composition.render', { runId, version: 3, preset: 'draft' }, 'draft-v3'), 'draft v3');
  ok(await call('media.probe', { runId, artifactId: draft3.artifactId }, 'probe-v3'), 'probe v3');
  const frames3 = ok(await call('media.frames', { runId, version: 3, times: [2, 8, 16, 22, 27, 29] }, 'frames-v3'), 'frames v3');
  ok(await call('review.submit', { runId, version: 3, verdict: 'pass', findings: [{ range: [13.5, 28.5], clipId: 'ui-wide-2', layer: 'visual', severity: 'minor', issue: '第二段节奏与小样一致' }] }, 'review-3'), 'review 3');
  const final30 = ok(await call('composition.render', { runId, version: 3, preset: 'final' }, 'final-v3'), 'final v3');
  const archive = ok(await approved('run.archive', { runId, outputDir: join(outDir, 'archive'), confirmed: true }, 'archive'), 'archive');

  log('判分');
  const trace = ok(await call('pipeline.run.get', { runId }), 'trace');
  const cases = JSON.parse(readFileSync(join(ROOT, '.agents/skills/launch-video/evals/cases.json'), 'utf8')).cases;
  const grades = gradeLaunchVideoRun({ cases, trace, steps: pipeline.store.listSteps(runId), getSpec: version => pipeline.store.getVersion(runId, version).spec, getArtifact: id => pipeline.store.getArtifact(id) });
  const summary = {
    runId,
    steps: trace.steps.map(step => `${String(step.seq).padStart(2, '0')} ${step.tool.padEnd(19)} ${step.status}${step.error ? ` · ${step.error.code}` : ''}`),
    probe: { draftV1Ms: probe1.durationMs, issues: probe1.issues },
    renders: { final15: final15.path, final30: final30.path },
    frames: { v1: frames1.frames.map(frame => frame.path), compare: frames2.frames.map(frame => frame.comparePath), v3: frames3.frames.map(frame => frame.path) },
    archive: archive.directory,
    grades,
  };
  writeFileSync(join(outDir, 'trace.json'), JSON.stringify(trace, null, 2));
  writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
  pipeline.close();
  return summary;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outIndex = process.argv.indexOf('--out');
  runLaunchVideoScenario({ outDir: outIndex > 0 ? resolve(process.argv[outIndex + 1]) : undefined }).then(summary => {
    for (const line of summary.steps) console.log(`  ${line}`);
    for (const grade of summary.grades) console.log(`${grade.status.toUpperCase().padEnd(6)} ${grade.id}${grade.results ? '\n' + grade.results.map(r => `   ${r.pass ? '✓' : '✗'} ${r.key}: ${r.evidence}`).join('\n') : ' · ' + grade.reason}`);
    if (summary.grades.some(grade => grade.status === 'fail')) process.exitCode = 1;
  }).catch(error => { console.error(error.stack || error.message); process.exitCode = 1; });
}
