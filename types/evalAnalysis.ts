// What the eval workbench's 「分析」 and 「实验」 tabs read (2026-12-20, eval phase 1). All of it is written offline
// by zero-model-call scripts into eval/review-data/ (gitignored) and served by the dev API (GET /__iris_eval/analysis):
//   coverage.json            npm run eval:coverage     (how much of the set has really been checked)
//   mutation.json            npm run eval:mutation     (does the evaluator see each injected fault shape)
//   failures.json            npm run eval:analyze      (failure records, evidence first)
//   experiment-plan.json     npm run eval:experiment -- plan    (token estimate per arm, nothing sent)
//   experiment-report.json   npm run eval:experiment -- report  (per-arm results; mock until real runs exist)

export interface EvalCoverage {
  tasks: number;
  trials: number;
  executedTrials: number;
  programmaticPass: number;
  verifiedPass: number;
  tasksWithPending: number;
  pendingItems: number;
  unknownItems: number;
  notFullyEvaluated: number;
  realRuns: number;
  coreIntent?: { code: number; judgeOrHuman: number };
  statusCounts?: Partial<Record<'pass' | 'fail' | 'pending' | 'unknown' | 'blocked', number>>;
  set?: string;
  replies?: string;
  checkedAt?: string;
}

export interface EvalMutantCounts { caught: number; pending: number; missed: number }

export interface EvalMutationRow {
  type: string;
  name: string;
  applicable: number;
  expectedLayer: Record<string, number>;
  before: EvalMutantCounts;
  stage1?: EvalMutantCounts;
  current: EvalMutantCounts;
  caughtByChecks?: Record<string, number>;
  example?: { taskId: string; note: string; evidence: Array<{ name: string; detail: string | null }> } | null;
}

export interface EvalFailureEvidence {
  traceId?: string;
  taskId?: string;
  stepId?: string;
  check?: string;
  mutant?: string;
  quote: string;
}

export type EvalFailureLayer = 'agent' | 'skill' | 'tools' | 'runtime' | 'context' | 'memory' | 'generation' | 'evaluator';

export interface EvalFailureRecord {
  id: string;
  failure_mode: string;
  layer: EvalFailureLayer;
  severity: 'high' | 'medium' | 'low';
  observed: string[];
  evidence: EvalFailureEvidence[];
  root_cause_hypothesis: string;
  suggested_fix: string;
  regression_case: { taskId?: string | null; traceId?: string; mutant?: string; keep: string };
  confidence: 'high' | 'medium' | 'low';
  confidenceNote?: string | null;
  count: number;
  traceIds: string[];
  sources: string[];
}

export interface EvalExperimentArmMetrics {
  trials: number;
  executed: number;
  blocked: number;
  passAt1: number | null;
  programmaticPassAt1?: number | null;
  notFullyEvaluated?: number | null;
  passPowK: number | null;
  passPowKCoverage?: string;
  falseSuccessRate: number | null;
  askRate: number | null;
  interventionRate: number | null;
  assigned?: number | null;
  acceptedPerAssigned?: number | null;
  costMeasured: boolean;
  /** Cost of every trial that ran (failed / pending / blocked included) / accepted trials. */
  costPerAccepted?: number | null;
  /** Old name of costPerAccepted (same number). */
  costPerSuccess: number | null;
  tokensPerSuccess?: number | null;
  latencyMsP50: number | null;
  latencyNote?: string;
}

/** Attention minutes of one arm (eval/lib/attention.mjs): text the user reads and writes, converted at fixed rates. */
export interface EvalExperimentAttention {
  minutes: number | null;
  readMinutes: number | null;
  writeMinutes: number | null;
  switchMinutes: number | null;
  minutesPerTrial: number | null;
  acceptedPerAttentionHour: number | null;
  askRate: number | null;
  missingFacts: number;
  params: { readTokensPerMin: number; writeTokensPerMin: number; switchSeconds: number; tokenizer: string };
}

export type EvalGateVerdict = 'baseline' | 'valid' | 'quality-cost' | 'cost-quality' | 'inconclusive' | 'not-optimization' | 'no-margin' | 'margin-changed' | 'no-resource';

/** Non-inferiority quality gate per arm against the baseline (eval/lib/quality-gate.mjs). */
export interface EvalExperimentGate {
  baseline: string;
  epsilon: number | null;
  metric: string;
  lockedEpsilon: number | null;
  lockedAt: string | null;
  bootstrap: { resamples: number; seed: number; confidence: number; paired: string };
  resourceNote?: string;
  note?: string;
  arms: Array<{
    arm: string;
    label: string;
    q: number | null;
    accepted: number;
    assigned: number;
    notRun: number;
    resource: { source: 'cost' | 'tokens' | 'estimate' | null; perAssigned: number | null; unit: string | null };
    deltaQ?: number | null;
    ci?: [number | null, number | null];
    qualityClass?: string | null;
    resourceDelta?: number | null;
    resourceRelative?: number | null;
    verdict: EvalGateVerdict;
    verdictLabel: string;
    verdictNote: string;
  }>;
}

export interface EvalExperimentReport {
  experiment: string;
  title?: string;
  model: string;
  k: number;
  tasks: number;
  source: string;
  status?: string;
  note?: string;
  arms: Array<{ id: string; label: string; switches: string; source: string; variant?: string; metrics: EvalExperimentArmMetrics; attention?: EvalExperimentAttention }>;
  gate?: EvalExperimentGate;
  comparisons: Array<{
    a: string;
    b: string;
    diff: Record<string, number | null>;
    flipped: number;
    examples: Array<{ taskId: string; before: { arm: string; status: string; reply: string; failed: string[] }; after: { arm: string; status: string; reply: string; failed: string[] } }>;
  }>;
  generatedAt?: string;
}

export interface EvalExperimentPlan {
  experiment: string;
  model: string;
  k: number;
  tasks: number;
  arms: Array<{ arm: string; switches: string; trials: number; modelCalls: number; promptTokens: number; cachedPromptTokens: number; uncachedPromptTokens: number; completionTokens: number; totalTokens: number; cost: number | null }>;
  total: { trials: number; promptTokens: number; completionTokens: number; totalTokens: number };
  note?: string;
}

export interface EvalAnalysisData {
  coverage: { coverage: EvalCoverage } | null;
  mutation: { matrix: EvalMutationRow[]; mutants?: number; tasks?: number; note?: string; generatedAt?: string } | null;
  failures: { records: EvalFailureRecord[]; rejected: Array<{ id: string; reason: string; failure_mode: string }>; inputs?: Record<string, unknown>; note?: string; generatedAt?: string } | null;
  experimentPlan: EvalExperimentPlan | null;
  experimentReport: EvalExperimentReport | null;
}
