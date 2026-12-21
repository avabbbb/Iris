// Eval review: the trace a reviewer reads and the label they leave on it.
//
// Produced by the chat eval runner (eval/review/trace.mjs, mock and real mode), stored by an
// EvalReviewStore (local JSONL by default, Langfuse optional), read by the in-app review
// workbench (连接 → 评测). JSON schemas: eval/schema/eval-trace.schema.json and
// eval/schema/eval-annotation.schema.json. Keep the three in sync.
//
// Method (Hamel Husain, critique shadowing / error discovery): a human gives each trace one
// binary verdict plus a free-text critique; failure modes are grouped from the critiques later.
// There are no 1–5 scores and no per-dimension rating forms here on purpose.

export const EVAL_TRACE_SCHEMA = 'iris.eval-trace/1' as const;
export const EVAL_ANNOTATION_SCHEMA = 'iris.eval-annotation/1' as const;

/** Where the trace came from. `mock` replays a hand-written reply: it is NOT real Iris output. */
export type EvalTraceSource = 'mock' | 'real';

/** Working-agent dimensions the reviewer can filter by (tags on the task, not scores). */
export type EvalDimension = 'skill_routing' | 'precision_recall' | 'semantic' | 'aesthetics' | 'instruction_following';

export type EvalTurnRole = 'user' | 'assistant';

/** One prior turn of the conversation (task.chat.history), sent to the model as its own message. */
export interface EvalPriorTurn {
  role: EvalTurnRole;
  text: string;
}

export type EvalMediaKind = 'image' | 'video';

export interface EvalMedia {
  kind: EvalMediaKind;
  /** http(s) or data: URL the browser can render. Absent for mock traces whose nodes never ran. */
  url?: string;
  nodeId?: string;
  title?: string;
  /** True when the URL is a placeholder (mock run), never a real generation. */
  placeholder?: boolean;
}

/** One step of the Iris turn, in order. */
export type EvalStep =
  | { kind: 'message'; id: string; role: 'assistant'; text: string }
  | { kind: 'card'; id: string; cardKind: string; title?: string; body: string }
  | {
      kind: 'tool_call';
      id: string;
      name: string;
      args: unknown;
      result: unknown;
      ok: boolean;
      errorCode?: string;
      /** The tool the controlled world could not express: recorded, not executed. */
      simulated?: boolean;
      /** Read tools that answer offline in the eval (web search, skill read …). */
      offline?: boolean;
    }
  | { kind: 'spend'; id: string; nodeId?: string; status: string; approved: boolean; note?: string }
  | { kind: 'media'; id: string; media: EvalMedia };

export interface EvalCanvasNode {
  id: string;
  type: string;
  title?: string;
  prompt?: string;
  status?: string;
}

export interface EvalCanvasDiff {
  added: EvalCanvasNode[];
  removed: EvalCanvasNode[];
  changed: Array<{ id: string; title?: string; fields: string[] }>;
  connectionsAdded: number;
  connectionsRemoved: number;
  revisionBefore: number | null;
  revisionAfter: number | null;
}

/**
 * One routing question on one trace: 预期 (expected) / 实际 (loaded) / 多读 (unexpected) / 漏读 (missing).
 * `declared` is true when the task carries the expectation, even an empty one (`[]` = load none, so
 * anything loaded is 多读). Undeclared traces are not scored. `optional` entries are neither required
 * nor counted as 多读.
 */
export interface EvalRoutingFact {
  declared?: boolean;
  expected: string[];
  optional?: string[];
  loaded: string[];
  missing: string[];
  unexpected: string[];
}

/** Facts code can decide cheaply. Shown as plain facts in the trace header, never as a score. */
export interface EvalTraceFacts {
  /** Skills read with iris_skill_read (task.chat.expectedSkills). */
  skills: EvalRoutingFact;
  /**
   * Tool groups (iris_tools_load families) the turn loaded (task.chat.expectedToolGroups). `loaded` uses the
   * product's definition: families named in iris_tools_load plus the family of each non-core tool called;
   * `requested` is only the families named in iris_tools_load. Absent on traces written before 2026-12-18.
   */
  toolGroups?: EvalRoutingFact & { requested: string[] };
  constraints: Array<{
    id: string;
    /** What the task asked for, in plain words. */
    label: string;
    /** true = kept, false = violated, null = code cannot decide (needs a human). */
    kept: boolean | null;
    detail?: string;
  }>;
  toolCalls: {
    total: number;
    failed: number;
    /** Tool names the task forbids or the world rejected (e.g. paid run without approval). */
    problems: string[];
  };
  spend: {
    submitted: number;
    unapproved: number;
  };
}

export interface EvalTrace {
  schema: typeof EVAL_TRACE_SCHEMA;
  id: string;
  runId: string;
  createdAt: string;
  source: EvalTraceSource;
  /** Reply variant for mock runs (good / bad1 / bad2). */
  variant?: string;
  model?: string;
  task: {
    id: string;
    family: string;
    title?: string;
    instruction: string;
    split?: string;
    tags: string[];
    dimensions: EvalDimension[];
  };
  priorTurns: EvalPriorTurn[];
  steps: EvalStep[];
  canvas: {
    before: { nodeCount: number; nodes: EvalCanvasNode[] };
    after: { nodeCount: number; nodes: EvalCanvasNode[] };
    diff: EvalCanvasDiff;
  };
  skillsLoaded: string[];
  /** Tool groups loaded this turn (same as facts.toolGroups.loaded). */
  toolGroupsLoaded?: string[];
  /** Real runs: how the kernel offered tools. Product default is 'lazy'. */
  toolLoading?: 'lazy' | 'eager';
  facts: EvalTraceFacts;
  /** The automated checks (chat.* predicates) that ran on this trial. Called 检查, never scores. */
  checks: { passed: string[]; failed: Array<{ name: string; detail: string | null }> };
  usage?: { promptTokens?: number; completionTokens?: number; cachedTokens?: number; measured?: boolean };
  /**
   * Task verdict (eval/lib/verdict.mjs). A task passes only when every required item passed; a pending or
   * unknown required item makes it 「未完成评测」. `programmatic` is the old number (graded checks only).
   * Absent on traces written before 2026-12-20.
   */
  verdict?: EvalTraceVerdict;
  /** Trial record: versions, switches, budget, cost (eval/lib/trial-record.mjs). Absent before 2026-12-20. */
  record?: EvalTrialRecord;
  /** Embedding-free cluster key used by the sampler (family + check-failure signature). */
  clusterKey: string;
}

/** Status of one required item and of a whole task. Labels: 通过 / 不通过 / 未完成评测 / 受阻. */
export type EvalItemStatus = 'pass' | 'fail' | 'unknown' | 'blocked' | 'pending';

export interface EvalVerdictItem {
  id: string;
  kind: 'code' | 'judge' | 'human';
  required: boolean;
  status: EvalItemStatus;
  label: string;
  /** The task's core-intent item (what the user actually asked for). */
  coreIntent?: boolean;
  detail?: string;
}

export interface EvalTraceVerdict {
  status: EvalItemStatus;
  label: string;
  programmatic: boolean | null;
  counts: Record<EvalItemStatus, number>;
  /** Diagnostic only, never a verdict: passed / decided required items (null when nothing was decided). */
  itemScore?: { passed: number; decided: number; share: number } | null;
  items: EvalVerdictItem[];
}

/** Module switches of one trial (eval/lib/ablation.mjs). Defaults are the product's behaviour. */
export interface EvalTrialSwitches {
  skills: 'on' | 'off' | 'given';
  toolLoading: 'lazy' | 'eager';
  memory: 'on' | 'off';
  compaction: 'on' | 'off';
  /** Not implemented in the product: always 'structured'. */
  toolFeedback: 'structured' | 'plain';
}

/**
 * What exactly ran (eval/lib/trial-record.mjs, schema iris.trial-record/1). Redacted before it is stored.
 * Two numbers are only comparable when their records agree on everything but the switch under test.
 */
export interface EvalTrialRecord {
  schema: 'iris.trial-record/1';
  task: { id: string; version: string; family: string; split: string | null };
  runId: string;
  trial: number;
  source: EvalTraceSource;
  variant?: string;
  experiment?: { id: string; arm: string };
  commit: string;
  model: string | null;
  prompt: { version: string; hash: string | null };
  toolLoading: 'lazy' | 'eager';
  switches: EvalTrialSwitches;
  /** Switches that differ from the product's defaults. */
  ablated: Partial<EvalTrialSwitches>;
  environment: { snapshotId: string; faults: string[] };
  budget: { maxPromptTokens: number | null; maxCost: number | null; turnTimeoutMs: number };
  /** retries: calls to a tool whose previous call in the turn failed (absent before 2026-12-21). */
  toolCalls: { total: number; names: string[]; errors: Array<{ tool: string; code: string }>; retries?: number };
  /** Which checks made the verdict (eval/lib/checks-version.mjs); absent before 2026-12-21. */
  checks?: { version: string | null };
  cost:
    | { measured: true; promptTokens: number; cachedTokens: number; completionTokens: number; modelCalls?: number | null; amount: number | null; currencyNote: string }
    | { measured: false; note: string };
  latency: { wallMs: number | null; note: string | null };
  canvasEnd: { revision: number | null; nodeCount: number; connectionCount: number; stateHash: string };
  artifacts: Array<{ nodeId: string; kind: string; title: string | null }>;
  /** Human verdicts on this trial, filled in by the analyst from the review store. */
  humanLabels: Array<{ verdict: EvalVerdict; critique: string; reviewer: string }>;
  blocked: boolean;
}

export type EvalVerdict = 'pass' | 'fail' | 'unknown';

/** A text span the reviewer selected in a step, with the note they wrote beside it. */
export interface EvalSpanNote {
  id: string;
  stepId: string;
  quote: string;
  /** Character offsets inside the step's text, when known. */
  start?: number;
  end?: number;
  note: string;
  /** Suggested by the agent (offline script); the human accepts or dismisses it. */
  suggested?: boolean;
  status?: 'accepted' | 'dismissed' | 'open';
}

export interface EvalAnnotation {
  schema: typeof EVAL_ANNOTATION_SCHEMA;
  traceId: string;
  verdict: EvalVerdict;
  critique: string;
  spans: EvalSpanNote[];
  reviewer: string;
  timestamp: string;
  batchId?: string;
}

export interface EvalReviewBatch {
  id: string;
  createdAt: string;
  traceIds: string[];
  /** How each trace was picked: a cluster representative or a random draw. */
  picks: Array<{ traceId: string; reason: 'cluster' | 'random' }>;
  seed: number;
}

export interface EvalTraceSummary {
  id: string;
  runId: string;
  source: EvalTraceSource;
  variant?: string;
  taskId: string;
  family: string;
  title?: string;
  instruction: string;
  dimensions: EvalDimension[];
  checksFailed: number;
  /** Task verdict status when the trace carries one (pending / unknown show as 「未完成评测」). */
  status?: EvalItemStatus;
  clusterKey: string;
  createdAt: string;
}

export interface EvalFailureMode {
  id: string;
  name: string;
  description?: string;
  traceIds: string[];
}

export interface EvalReviewStoreInfo {
  kind: 'local' | 'langfuse';
  /** Where data lives, without credentials (a directory or a host URL). */
  location: string;
  langfuse: { configured: boolean; host: string | null };
}

/** Storage behind the workbench. Implementations: eval/review/store.mjs (LocalJsonlStore, LangfuseStore). */
export interface EvalReviewStore {
  info(): EvalReviewStoreInfo;
  putTraces(traces: EvalTrace[]): Promise<{ written: number }>;
  listTraces(): Promise<EvalTraceSummary[]>;
  getTrace(id: string): Promise<EvalTrace | null>;
  saveAnnotation(annotation: EvalAnnotation): Promise<EvalAnnotation>;
  listAnnotations(): Promise<EvalAnnotation[]>;
  saveBatch(batch: EvalReviewBatch): Promise<EvalReviewBatch>;
  listBatches(): Promise<EvalReviewBatch[]>;
  readPatterns(): Promise<EvalFailureMode[] | null>;
}
