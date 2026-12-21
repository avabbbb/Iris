// Frozen generation library for the eval workbench's 生成 queue (连接 → 评测 → 评测工作台 → 生成).
// One manifest row per existing generated image / video: what was asked (brief / prompt / references), what made it,
// and a group key that ties variants of the same brief together (pairwise, best-of-N, repair attempts later).
// The library and its media live only on the reviewer's machine (eval/review-data/gen-library/ or IRIS_GEN_LIBRARY),
// never in the repository. Schema: eval/schema/gen-item.schema.json; helpers: eval/review/gen-shape.mjs.
import type { EvalVerdict } from './evalTrace';

export type GenMediaKind = 'image' | 'video';

export interface GenReference {
  /** Path relative to the library directory, or null when the reference was not kept (note says what it was). */
  path: string | null;
  /** What the reference was for: subject, style, first_frame, composition, … */
  role?: string;
  note?: string;
}

export interface GenItem {
  schema: 'iris.gen-item/1';
  id: string;
  /** Same brief / same shot → same group. Variants and repair attempts share it. */
  group: string;
  kind: GenMediaKind;
  /** Path relative to the library directory. */
  media: string;
  /** The task as the person asked for it. null when it was never recorded (then only artifacts can be judged). */
  brief: string | null;
  /** The prompt sent to the model, when known. */
  prompt?: string | null;
  /** Where the prompt came from / how far to trust it. */
  promptNote?: string | null;
  references?: GenReference[];
  model?: string | null;
  provider?: string | null;
  params?: Record<string, unknown> | null;
  /** Where the output came from (a project export, an Iris canvas run, a user upload, a mock fixture …). */
  source: string;
  /** Kind of task, for filtering (keyframe, logo-img2img, live2d-idle-i2v …). */
  family?: string | null;
  /** Multi-shot work: which project / shot this output belongs to (consistency checks later). */
  sequence?: { project: string; shot: string | null } | null;
  /** 1 = first try; 2+ = a later attempt at the same group (e.g. after feedback). */
  attempt?: number;
  /** The attempt this one revised, when known. */
  parentId?: string | null;
  width?: number | null;
  height?: number | null;
  durationSec?: number | null;
  costYuan?: number | null;
  createdAt?: string | null;
  sha256?: string | null;
  /** What happened to this output in the original project. Kept for analysis, never shown while labeling. */
  history?: string | null;
  /** Mock fixture with no real media: the workbench draws a placeholder. */
  placeholder?: boolean;
}

export interface GenAnnotation {
  schema: 'iris.gen-annotation/1';
  itemId: string;
  group: string;
  verdict: EvalVerdict;
  critique: string;
  reviewer: string;
  timestamp: string;
}

/** Flat export row (annotations.export.jsonl in the library directory), joined to the manifest by item_id. */
export interface GenAnnotationExportRow {
  item_id: string;
  group: string;
  kind: GenMediaKind | null;
  source: string | null;
  model: string | null;
  attempt: number | null;
  verdict: EvalVerdict;
  critique: string;
  reviewer: string;
  timestamp: string;
}

export interface GenLibraryInfo {
  /** Shown on the page: never an absolute path. */
  location: string;
  items: number;
  configured: boolean;
}

/** Anonymous A/B choice between two outputs of the same group (A 更好 / B 更好 / 差不多 / 都不能用). */
export type GenComparisonChoice = 'a' | 'b' | 'same' | 'neither';
export type GenComparisonMode = 'neutral' | 'house';
export type GenReasonTag = 'taste' | 'craft';

export interface GenComparison {
  schema: 'iris.gen-comparison/1';
  /** Unordered pair id: the two item ids sorted and joined with 「~」. */
  pairId: string;
  group: string;
  /** The item shown as A and the item shown as B (sides were randomised). */
  a: string;
  b: string;
  choice: GenComparisonChoice;
  /** Optional free-text reason. */
  reason: string;
  /** neutral = only the brief was shown; house = the brief plus the Iris house rules. Missing = neutral. */
  mode?: GenComparisonMode;
  /** taste = a preference people may disagree on (recorded disagreement); craft = a fault anyone can point at (rule candidate). */
  reasonTag?: GenReasonTag | null;
  reviewer: string;
  timestamp: string;
}

/** One measured expectation on one library item (eval/creative/probe.mjs). */
export interface GenCheckResult {
  id: string;
  text: string;
  kind: 'measured' | 'judged' | 'human';
  origin: 'brief' | 'iris-convention';
  /** n/a = 不适用: a delivery-format convention on an item that is not a final deliverable; neither pass nor fail. */
  status: 'pass' | 'fail' | 'unknown' | 'n/a';
  measured: string | null;
  expected: string;
  note?: string;
  /** 'deliverable' = the check applies to final deliverables only (eval/creative/probe.mjs deliveryScope). */
  scope?: 'deliverable';
}

export interface GenItemChecks {
  itemId: string;
  artifactHash: string | null;
  verifier: { id: string; version: string; hash: string };
  /** Whether the probe treated the item as a final deliverable (probe 1.1.0+). */
  deliverable?: boolean;
  results: GenCheckResult[];
}

/** creative-checks.json in the library (local only, never committed). */
export interface GenChecksDocument {
  schema: 'iris.creative-checks/1';
  verifier: { id: string; version: string; hash: string };
  generatedAt: string;
  items: GenItemChecks[];
}
