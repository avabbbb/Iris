// Deterministic Video Shot Breakdown & Representative Keyframe Planner (H1).
// Unifies Iris's previously UI-locked `videoSceneSplit.ts` and `gridComposer.ts` so both
// Built-in Agent, CLI, and UI produce structured shot manifests, smart representative keyframe
// timestamps (avoiding black/transition frames), and standardized naming conventions.

import {
  buildEvenSplitSegments,
  detectSceneSegmentsFromDeltas,
  type SampledFrameDelta,
  type SceneDetectionOptions,
  type SceneSplitSegment,
} from './videoSceneSplit';

export interface ShotKeyframeCandidate {
  timeSec: number;
  /** Mean luminance [0..1] for avoiding black/fade-in frames. */
  meanLuma: number;
  /** Visual edge/detail energy [0..1] for selecting the clearest/most complete state of a shot. */
  detailScore: number;
  /** Frame-to-frame motion delta right before this frame (lower = steadier, less motion blur). */
  motionDelta: number;
}

export interface ShotBreakdownEntry {
  shotNumber: number;
  id: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  startFrame: number;
  endFrameInclusive: number;
  cutConfidence: number;
  representativeTimeSec: number;
  representativeFrame: number;
  keyframeFileName: string;
  label: string;
}

export interface VideoShotBreakdownManifest {
  schemaVersion: 'iris.shot-breakdown/1';
  sourceName: string;
  fps: number;
  durationSec: number;
  totalFrames: number;
  hardCutTimesSec: number[];
  maxNonCutDelta: number;
  namingPattern: 'shot_{NN}_{SS}s{hh}.png';
  shots: ShotBreakdownEntry[];
}

export function formatShotKeyframeFileName(shotNumber: number, timeSec: number): string {
  const nn = String(shotNumber).padStart(2, '0');
  const clamped = Math.max(0, Number.isFinite(timeSec) ? timeSec : 0);
  const whole = Math.floor(clamped);
  const centi = Math.min(99, Math.round((clamped - whole) * 100));
  return `shot_${nn}_${String(whole).padStart(2, '0')}s${String(centi).padStart(2, '0')}.png`;
}

export function formatTimecode(timeSec: number, fps = 30): string {
  const clamped = Math.max(0, timeSec);
  const totalFrames = Math.round(clamped * fps);
  const ff = totalFrames % fps;
  const totalSec = Math.floor(totalFrames / fps);
  const ss = totalSec % 60;
  const mm = Math.floor(totalSec / 60) % 60;
  const hh = Math.floor(totalSec / 3600);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}:${String(ff).padStart(2, '0')}`;
}

/**
 * Pick the most complete, crisp, non-black representative timestamp within `[startSec, endSec]`
 * instead of blindly taking the midpoint (e.g., catches end-of-typing UI animations cleanly).
 */
export function selectRepresentativeTimeForShot(
  segment: SceneSplitSegment,
  candidates: readonly ShotKeyframeCandidate[] = [],
): number {
  const margin = Math.min(0.18, segment.durationSec * 0.08);
  const inside = candidates.filter(
    c => c.timeSec >= segment.startSec + margin && c.timeSec <= segment.endSec - margin,
  );
  if (inside.length === 0) {
    return Math.round(((segment.startSec + segment.endSec) / 2) * 100) / 100;
  }

  let best = inside[0];
  let bestScore = -Infinity;
  for (const c of inside) {
    // Penalize near-black frames; reward visual detail, steady frames, and slight bias toward settled late-mid state
    const lumaPenalty = c.meanLuma < 0.05 ? -1.5 : 0;
    const relPos = (c.timeSec - segment.startSec) / Math.max(0.01, segment.durationSec);
    const settledBias = 1 - Math.abs(relPos - 0.65); // prefers ~65% settled state (post intro-animation)
    const score = c.detailScore * 1.6 - c.motionDelta * 0.7 + settledBias * 0.35 + lumaPenalty;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return Math.round(best.timeSec * 100) / 100;
}

/**
 * Pure shot-breakdown planner over sampled frame deltas & optional frame quality candidates.
 * Works identically with browser `videoSceneSplit` deltas or native FFmpeg `scdet` scores.
 */
export function buildVideoShotBreakdownManifest(input: {
  sourceName: string;
  durationSec: number;
  fps?: number;
  deltas: readonly SampledFrameDelta[];
  candidates?: readonly ShotKeyframeCandidate[];
  detectionOptions?: SceneDetectionOptions;
  fallbackEvenParts?: number;
}): VideoShotBreakdownManifest {
  const fps = Math.max(1, Math.round(input.fps ?? 30));
  const durationSec = Math.max(0, Number.isFinite(input.durationSec) ? input.durationSec : 0);
  const totalFrames = Math.round(durationSec * fps);

  let segments = detectSceneSegmentsFromDeltas(input.deltas, durationSec, input.detectionOptions);
  if (segments.length <= 1 && input.fallbackEvenParts && input.fallbackEvenParts >= 2) {
    segments = buildEvenSplitSegments(durationSec, input.fallbackEvenParts);
  }
  if (segments.length === 0 && durationSec > 0) {
    segments = [{ index: 1, startSec: 0, endSec: Math.round(durationSec * 100) / 100, durationSec: Math.round(durationSec * 100) / 100, confidence: 1 }];
  }

  const hardCutTimesSec = segments.slice(1).map(s => s.startSec);
  const cutSet = new Set(hardCutTimesSec.map(t => Math.round(t * 10)));
  let maxNonCutDelta = 0;
  for (const d of input.deltas) {
    const key = Math.round(d.timeSec * 10);
    if (cutSet.has(key) || cutSet.has(key - 1) || cutSet.has(key + 1)) continue;
    if (d.delta > maxNonCutDelta) maxNonCutDelta = d.delta;
  }

  const shots: ShotBreakdownEntry[] = segments.map((seg, idx) => {
    const shotNumber = idx + 1;
    const startFrame = Math.round(seg.startSec * fps);
    const endFrameExclusive = idx === segments.length - 1 ? totalFrames : Math.round(seg.endSec * fps);
    const repTime = selectRepresentativeTimeForShot(seg, input.candidates);
    const repFrame = Math.min(Math.max(startFrame, Math.round(repTime * fps)), Math.max(startFrame, endFrameExclusive - 1));
    return {
      shotNumber,
      id: `shot_${String(shotNumber).padStart(2, '0')}`,
      startSec: seg.startSec,
      endSec: seg.endSec,
      durationSec: seg.durationSec,
      startFrame,
      endFrameInclusive: Math.max(startFrame, endFrameExclusive - 1),
      cutConfidence: seg.confidence,
      representativeTimeSec: repTime,
      representativeFrame: repFrame,
      keyframeFileName: formatShotKeyframeFileName(shotNumber, repTime),
      label: `SHOT_${String(shotNumber).padStart(2, '0')} · ${formatTimecode(seg.startSec, fps)}–${formatTimecode(seg.endSec, fps)}`,
    };
  });

  return {
    schemaVersion: 'iris.shot-breakdown/1',
    sourceName: input.sourceName,
    fps,
    durationSec: Math.round(durationSec * 1000) / 1000,
    totalFrames,
    hardCutTimesSec,
    maxNonCutDelta: Math.round(maxNonCutDelta * 10000) / 10000,
    namingPattern: 'shot_{NN}_{SS}s{hh}.png',
    shots,
  };
}
