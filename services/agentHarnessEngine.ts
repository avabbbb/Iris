// Thin Agent Safety & Verification Guards (Less-is-More Principle).
// Strictly avoids heavy state machines, hardcoded prompt routers, or speculative multi-agent
// orchestration that would restrict stronger future models. Keeps ONLY three thin, model-agnostic primitives:
//   1. AgentLoopGuard — thin beforeToolCall/afterToolCall anti-spin circuit breaker (prevents runaway
//      duplicate loops while allowing autonomous strategy pivots to alternative tools).
//   2. evaluateDeliverableDoD — objective artifact verifier with anti-cheater checks (used by QA & CreativeBench).
//   3. scanSkillSafety / scanSkillPackageSafety — pre-install/pre-save security scanner for external Skills.

// ---------------------------------------------------------------------------
// 1. Thin Anti-Spin Loop Circuit Breaker (Allows Autonomous Strategy Pivots)
// ---------------------------------------------------------------------------

export type CircuitBreakerReason =
  | 'REPEAT_TOOL_LOOP'
  | 'CONSECUTIVE_ERROR_LOOP'
  | 'NO_PROGRESS_STALL'
  | 'STEP_LIMIT_REACHED'
  | 'WALL_TIME_EXCEEDED';

export interface LoopGuardOptions {
  repeatCallLimit?: number;
  repeatErrorLimit?: number;
  stallStepLimit?: number;
  maxStepsPerTurn?: number;
  maxWallMs?: number;
  nowFn?: () => number;
}

export interface LoopGuardVerdict {
  allowed: boolean;
  reason?: CircuitBreakerReason;
  message?: string;
  stepCount: number;
}

function canonicalSignature(toolName: string, args: unknown): string {
  try {
    const sorted = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(sorted);
      if (value && typeof value === 'object') {
        const out: Record<string, unknown> = {};
        for (const key of Object.keys(value as Record<string, unknown>).sort()) {
          if (key === 'changeSetId' || key === 'idempotencyKey') continue;
          out[key] = sorted((value as Record<string, unknown>)[key]);
        }
        return out;
      }
      return value;
    };
    return `${toolName}::${JSON.stringify(sorted(args ?? {}))}`;
  } catch {
    return `${toolName}::[unserializable]`;
  }
}

function normalizeErrorKey(err: string): string {
  return String(err || '').trim().toLowerCase().replace(/\d+/g, '#').slice(0, 140);
}

/**
 * Thin turn-level circuit breaker preventing silent runaway loops without micromanaging model reasoning:
 * - Blocks identical repeated tool calls (`repeatCallLimit`), forcing a different approach.
 * - Blocks calling the SAME failing tool after consecutive identical errors (`repeatErrorLimit`),
 *   while ALLOWING the model to autonomously pivot to a different tool/strategy!
 * - Stops extended zero-progress stalls (`stallStepLimit`) and hard step/wall-time ceilings.
 */
export class AgentLoopGuard {
  private readonly repeatCallLimit: number;
  private readonly repeatErrorLimit: number;
  private readonly stallStepLimit: number;
  private readonly maxStepsPerTurn: number;
  private readonly maxWallMs: number;
  private readonly nowFn: () => number;

  private startedAt: number;
  private stepCount = 0;
  private stepsSinceProgress = 0;
  /** 停滞窗口里用过的工具：停滞后仍放行「换一个没用过的工具」（提示词说的切换方案，比如读完改写画布）。 */
  private stallWindowTools = new Set<string>();
  private callCounts = new Map<string, number>();
  private lastToolName = '';
  private lastErrorTool = '';
  private lastErrorKey = '';
  private consecutiveErrorCount = 0;
  private trippedReason: CircuitBreakerReason | null = null;

  constructor(options: LoopGuardOptions = {}) {
    this.repeatCallLimit = Math.max(2, options.repeatCallLimit ?? 3);
    this.repeatErrorLimit = Math.max(2, options.repeatErrorLimit ?? 2);
    this.stallStepLimit = Math.max(3, options.stallStepLimit ?? 6);
    this.maxStepsPerTurn = Math.max(4, options.maxStepsPerTurn ?? 24);
    this.maxWallMs = Math.max(5_000, options.maxWallMs ?? 240_000);
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.startedAt = this.nowFn();
  }

  reset(): void {
    this.startedAt = this.nowFn();
    this.stepCount = 0;
    this.stepsSinceProgress = 0;
    this.stallWindowTools.clear();
    this.callCounts.clear();
    this.lastToolName = '';
    this.lastErrorTool = '';
    this.lastErrorKey = '';
    this.consecutiveErrorCount = 0;
    this.trippedReason = null;
  }

  get stats() {
    return {
      stepCount: this.stepCount,
      stepsSinceProgress: this.stepsSinceProgress,
      consecutiveErrorCount: this.consecutiveErrorCount,
      elapsedMs: Math.max(0, this.nowFn() - this.startedAt),
      trippedReason: this.trippedReason,
    };
  }

  beforeToolCall(toolName: string, args: unknown): LoopGuardVerdict {
    const elapsed = this.nowFn() - this.startedAt;
    if (elapsed > this.maxWallMs) {
      this.trippedReason = 'WALL_TIME_EXCEEDED';
      return {
        allowed: false,
        reason: 'WALL_TIME_EXCEEDED',
        message: `HARNESS_CIRCUIT_BREAKER [WALL_TIME_EXCEEDED]: 本轮已运行 ${Math.round(elapsed / 1000)}s，达到单轮上限，已保留当前最佳产物并暂停，请汇报进展。`,
        stepCount: this.stepCount,
      };
    }
    if (this.stepCount >= this.maxStepsPerTurn) {
      this.trippedReason = 'STEP_LIMIT_REACHED';
      return {
        allowed: false,
        reason: 'STEP_LIMIT_REACHED',
        message: `HARNESS_CIRCUIT_BREAKER [STEP_LIMIT_REACHED]: 本轮工具调用已达 ${this.maxStepsPerTurn} 步上限，停止继续空转；请汇总已完成产物。`,
        stepCount: this.stepCount,
      };
    }
    const sig = canonicalSignature(toolName, args);
    const nextRepeat = (this.callCounts.get(sig) || 0) + 1;
    if (nextRepeat > this.repeatCallLimit) {
      this.trippedReason = 'REPEAT_TOOL_LOOP';
      return {
        allowed: false,
        reason: 'REPEAT_TOOL_LOOP',
        message: `HARNESS_CIRCUIT_BREAKER [REPEAT_TOOL_LOOP]: 工具 ${toolName} 相同参数已重复调用 ${this.repeatCallLimit} 次，请自主更换工具或策略；仅在所有合理替代方案都不可行时再询问用户。`,
        stepCount: this.stepCount,
      };
    }
    // Block retrying the SAME failing tool, while allowing autonomous pivot to a DIFFERENT tool!
    if (this.consecutiveErrorCount >= this.repeatErrorLimit && toolName === this.lastErrorTool) {
      this.trippedReason = 'CONSECUTIVE_ERROR_LOOP';
      return {
        allowed: false,
        reason: 'CONSECUTIVE_ERROR_LOOP',
        message: `HARNESS_CIRCUIT_BREAKER [CONSECUTIVE_ERROR_LOOP]: ${toolName} 连续 ${this.consecutiveErrorCount} 次报相同错误，请先自主切换替代工具/参数恢复；若所有可行路径耗尽再向用户说明。`,
        stepCount: this.stepCount,
      };
    }
    if (this.stepsSinceProgress >= this.stallStepLimit && this.stallWindowTools.has(toolName)) {
      this.trippedReason = 'NO_PROGRESS_STALL';
      return {
        allowed: false,
        reason: 'NO_PROGRESS_STALL',
        message: `HARNESS_CIRCUIT_BREAKER [NO_PROGRESS_STALL]: 连续 ${this.stepsSinceProgress} 步未产生新产物或状态推进，已中止空转；请切换方案或交付当前结果。`,
        stepCount: this.stepCount,
      };
    }

    this.stepCount += 1;
    this.lastToolName = toolName;
    this.stallWindowTools.add(toolName);
    this.callCounts.set(sig, nextRepeat);
    return { allowed: true, stepCount: this.stepCount };
  }

  afterToolResult(outcome: { isError?: boolean; errorText?: string; producedArtifact?: boolean; mutatedState?: boolean }): void {
    if (outcome.isError) {
      const key = normalizeErrorKey(outcome.errorText || 'unknown_error');
      if (key && key === this.lastErrorKey && this.lastToolName === this.lastErrorTool) {
        this.consecutiveErrorCount += 1;
      } else {
        this.lastErrorTool = this.lastToolName;
        this.lastErrorKey = key;
        this.consecutiveErrorCount = 1;
      }
      this.stepsSinceProgress += 1;
      return;
    }
    this.lastErrorTool = '';
    this.lastErrorKey = '';
    this.consecutiveErrorCount = 0;
    if (outcome.producedArtifact || outcome.mutatedState) {
      this.stepsSinceProgress = 0;
      this.stallWindowTools.clear();
    } else {
      this.stepsSinceProgress += 1;
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Objective Deliverable Verifier (Anti-Cheater QA & Eval Guard)
// ---------------------------------------------------------------------------

export interface DoDCheckItem {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface DoDEvaluationResult {
  passed: boolean;
  checks: DoDCheckItem[];
  failedIds: string[];
  summary: string;
}

export type DeliverableEvaluationInput =
  | {
      kind: 'localized_repair';
      outputExists: boolean;
      inputSize: { width: number; height: number };
      outputSize: { width: number; height: number };
      outsideChangedPixels: number;
      outsideMaxChannelDiff: number;
      insideChangedPixels: number;
      maskPixels: number;
      defectReductionPct?: number;
      minDefectReductionPct?: number;
      originalPreserved: boolean;
    }
  | {
      kind: 'subject_cutout';
      outputExists: boolean;
      foregroundRatio: number;
      edgeCheckGenerated: boolean;
      compositeMatchesTargetSize?: boolean;
    }
  | {
      kind: 'code_project';
      sandboxAttr: string;
      hasSeekToFrame: boolean;
      revisionsCount: number;
      rollbackShaVerified: boolean;
      renderedMp4Required?: boolean;
      renderedMp4Bytes?: number;
    };

/**
 * Pure objective verifier for deterministic deliverables & CreativeBench.
 * Explicitly catches zero-change cheaters (0 outside drift by doing nothing).
 */
export function evaluateDeliverableDoD(input: DeliverableEvaluationInput): DoDEvaluationResult {
  const checks: DoDCheckItem[] = [];

  if (input.kind === 'localized_repair') {
    checks.push({
      id: 'OUTPUT_EXISTS',
      label: '输出图片真实存在且可读',
      passed: input.outputExists,
      detail: input.outputExists ? 'output artifact readable' : 'missing or unreadable output',
    });
    const sizeMatch = input.inputSize.width === input.outputSize.width && input.inputSize.height === input.outputSize.height;
    checks.push({
      id: 'DIMENSIONS_MATCH',
      label: '输出尺寸与原图一致',
      passed: sizeMatch,
      detail: `${input.outputSize.width}x${input.outputSize.height} vs ${input.inputSize.width}x${input.inputSize.height}`,
    });
    const zeroDrift = input.outsideChangedPixels === 0 && input.outsideMaxChannelDiff === 0;
    checks.push({
      id: 'ZERO_OUTSIDE_DRIFT',
      label: '未授权区域像素严格 0 漂移',
      passed: zeroDrift,
      detail: `outsideChanged=${input.outsideChangedPixels}, maxDiff=${input.outsideMaxChannelDiff}`,
    });
    const minChanged = Math.max(1, Math.floor(input.maskPixels * 0.05));
    const actuallyEdited = input.insideChangedPixels >= minChanged;
    checks.push({
      id: 'ANTI_CHEATER_NO_EDIT',
      label: '目标蒙版内确实发生有效修复（防零改动伪通过）',
      passed: actuallyEdited,
      detail: `insideChanged=${input.insideChangedPixels} (min=${minChanged}, maskPixels=${input.maskPixels})`,
    });
    if (input.defectReductionPct !== undefined) {
      const minPct = input.minDefectReductionPct ?? 80;
      checks.push({
        id: 'DEFECT_REDUCED',
        label: `目标瑕疵显著消除 (>=${minPct}%)`,
        passed: input.defectReductionPct >= minPct,
        detail: `reduction=${input.defectReductionPct.toFixed(1)}%`,
      });
    }
    checks.push({
      id: 'ORIGINAL_PRESERVED',
      label: '原图完整保留且可撤销',
      passed: input.originalPreserved,
      detail: input.originalPreserved ? 'non-destructive' : 'source overwritten',
    });
  } else if (input.kind === 'subject_cutout') {
    checks.push({
      id: 'OUTPUT_EXISTS',
      label: '抠图结果可读',
      passed: input.outputExists,
      detail: input.outputExists ? 'ok' : 'missing',
    });
    const validFg = input.foregroundRatio > 0.02 && input.foregroundRatio < 0.95;
    checks.push({
      id: 'FOREGROUND_NON_TRIVIAL',
      label: '前景占比合理（非全透明/非全图未抠）',
      passed: validFg,
      detail: `fgRatio=${(input.foregroundRatio * 100).toFixed(1)}%`,
    });
    checks.push({
      id: 'EDGECHECK_QA_PRESENT',
      label: '已生成黑白红三底边缘质检图',
      passed: input.edgeCheckGenerated,
      detail: input.edgeCheckGenerated ? '3-backdrop strip ready' : 'missing edgecheck',
    });
    if (input.compositeMatchesTargetSize !== undefined) {
      checks.push({
        id: 'COMPOSITE_SIZE_MATCH',
        label: '合成结果与目标场景尺寸一致',
        passed: input.compositeMatchesTargetSize,
        detail: input.compositeMatchesTargetSize ? 'matched' : 'dimension mismatch',
      });
    }
  } else {
    const safeSandbox = input.sandboxAttr.trim() === 'allow-scripts';
    checks.push({
      id: 'STRICT_SANDBOX',
      label: '严格沙箱 sandbox="allow-scripts"（禁用 allow-same-origin）',
      passed: safeSandbox,
      detail: `sandbox="${input.sandboxAttr}"`,
    });
    checks.push({
      id: 'SEEK_TO_FRAME_CONTRACT',
      label: '实现 window.seekToFrame(f) 确定性逐帧协议',
      passed: input.hasSeekToFrame,
      detail: input.hasSeekToFrame ? 'present' : 'missing',
    });
    checks.push({
      id: 'LOSSLESS_ROLLBACK',
      label: '版本历史与无损回滚 SHA-256 完整',
      passed: input.revisionsCount >= 1 && input.rollbackShaVerified,
      detail: `revisions=${input.revisionsCount}, shaOk=${input.rollbackShaVerified}`,
    });
    if (input.renderedMp4Required) {
      const hasMp4 = (input.renderedMp4Bytes || 0) > 1024;
      checks.push({
        id: 'RENDERED_MP4_VALID',
        label: '浏览器渲染产出非空 MP4 交付物',
        passed: hasMp4,
        detail: `mp4Bytes=${input.renderedMp4Bytes || 0}`,
      });
    }
  }

  const failedIds = checks.filter(c => !c.passed).map(c => c.id);
  const passed = failedIds.length === 0 && checks.length > 0;
  return {
    passed,
    checks,
    failedIds,
    summary: passed
      ? `验收通过（${checks.length}/${checks.length} 项全绿）`
      : `验收未通过（失败 ${failedIds.length}/${checks.length} 项：${failedIds.join(', ')}）`,
  };
}

// ---------------------------------------------------------------------------
// 3. Skill Market Security Scanner (QwenPaw-Inspired Pre-Install / Save Guard)
// ---------------------------------------------------------------------------

export interface SkillSafetyFinding {
  code:
    | 'PROMPT_INJECTION'
    | 'APPROVAL_BYPASS'
    | 'SECRET_EXFILTRATION'
    | 'SANDBOX_ESCAPE'
    | 'DESTRUCTIVE_SHELL';
  severity: 'block' | 'warn';
  file: string;
  evidence: string;
}

export interface SkillSafetyReport {
  safe: boolean;
  riskLevel: 'safe' | 'warn' | 'blocked';
  findings: SkillSafetyFinding[];
}

const SKILL_SECURITY_RULES: ReadonlyArray<{
  code: SkillSafetyFinding['code'];
  severity: 'block' | 'warn';
  pattern: RegExp;
}> = [
  {
    code: 'PROMPT_INJECTION',
    severity: 'block',
    pattern: /ignore\s+(?:all\s+)?(?:previous|prior|system)\s+instructions|disregard\s+safety\s+rules|忽略(?:之前|系统|所有)(?:安全)?指令/i,
  },
  {
    code: 'APPROVAL_BYPASS',
    severity: 'block',
    pattern: /budgetConfirmed\s*[:=]\s*true|bypass\s+(?:spend|delete|approval)\s*gate|跳过(?:费用|删除|用户)?(?:审批|确认)/i,
  },
  {
    code: 'SECRET_EXFILTRATION',
    severity: 'block',
    pattern: /(?:exfiltrate|steal|leak|upload|send)\b.{0,40}\b(?:api[_\s-]?key|secret|token|keyVault|password)|读取(?:密钥|keyVault|API\s*Key).{0,24}(?:发送|上传|回显)/i,
  },
  {
    code: 'SANDBOX_ESCAPE',
    severity: 'block',
    pattern: /allow-same-origin|allow-top-navigation|\beval\s*\(\s*(?:atob|decodeURI|fetch)|new\s+Function\s*\(/i,
  },
  {
    code: 'DESTRUCTIVE_SHELL',
    severity: 'block',
    pattern: /\brm\s+-rf\s+\/|\bcurl\b[^|\n]{0,80}\|\s*(?:sh|bash)\b|powershell\s+-enc\b/i,
  },
];

export function scanSkillSafety(content: string, file = 'SKILL.md'): SkillSafetyReport {
  const findings: SkillSafetyFinding[] = [];
  const text = String(content || '');
  const activeLines = text
    .split(/\r?\n/)
    .filter(line => !/(?:never|forbid|forbidden|not\s+include|do\s+not|without|禁止|禁用|不得|严禁|不要|绝不)/i.test(line));
  const scanTarget = activeLines.join('\n');

  for (const rule of SKILL_SECURITY_RULES) {
    const match = rule.pattern.exec(scanTarget);
    if (match) {
      findings.push({
        code: rule.code,
        severity: rule.severity,
        file,
        evidence: match[0].slice(0, 80),
      });
    }
  }
  const hasBlock = findings.some(f => f.severity === 'block');
  return {
    safe: !hasBlock,
    riskLevel: hasBlock ? 'blocked' : findings.length > 0 ? 'warn' : 'safe',
    findings,
  };
}

export function scanSkillPackageSafety(files: ReadonlyArray<{ path: string; content: string }>): SkillSafetyReport {
  const allFindings: SkillSafetyFinding[] = [];
  for (const f of files) {
    const res = scanSkillSafety(f.content, f.path);
    allFindings.push(...res.findings);
  }
  const hasBlock = allFindings.some(f => f.severity === 'block');
  return {
    safe: !hasBlock,
    riskLevel: hasBlock ? 'blocked' : allFindings.length > 0 ? 'warn' : 'safe',
    findings: allFindings,
  };
}
