// 生成失败分类：决定节点上给「重试」还是引导「换模型 / 改内容」。
// 原则：只有确定重试必然再失败的错误才判为不可重试；拿不准一律保留重试。

export type GenerationErrorKind = 'retryable' | 'switch-model' | 'edit-content';

/** 上游明确表示模型已不可用（停服、合规下线、不存在）。 */
const SWITCH_MODEL_CODES = new Set(['1026', '40310']);
/**
 * 注意：RunningHub 1519 官方定义是「内容处理异常」，不等于版权 / 审核拒绝（2026-12-09 按官方错误码文档更正）。
 * 所以不再单凭业务码判为「改内容」：只有响应正文明确是审核 / 版权拒绝时才停下让用户改内容，其余保留重试。
 */
const EDIT_CONTENT_CODES = new Set<string>();

const SWITCH_MODEL_PATTERNS: RegExp[] = [
  /已停止服务|已下线|合规下线|已下架|模型不存在|模型不可用/,
  /\bdiscontinued\b|\bmodel (?:is )?(?:not found|unavailable|deprecated)\b/i,
];
const EDIT_CONTENT_PATTERNS: RegExp[] = [
  /版权限制|涉及版权|内容安全|敏感内容|违规内容|审核未通过/,
  /\bcopyright\b|\bcontent (?:policy|moderation|safety)\b|\bsafety (?:system|filter)\b/i,
];

/** 从错误文本里取出括号业务码，如 "RunningHub task failed (1519): ..." → "1519"。 */
function errorCodes(message: string): string[] {
  return Array.from(message.matchAll(/\((\d{3,6})\)/g), match => match[1]);
}

export function classifyGenerationError(message: string | undefined | null): GenerationErrorKind {
  const text = String(message || '');
  if (!text) return 'retryable';
  const codes = errorCodes(text);
  if (codes.some(code => SWITCH_MODEL_CODES.has(code)) || SWITCH_MODEL_PATTERNS.some(re => re.test(text))) return 'switch-model';
  if (codes.some(code => EDIT_CONTENT_CODES.has(code)) || EDIT_CONTENT_PATTERNS.some(re => re.test(text))) return 'edit-content';
  return 'retryable';
}

export function isRetryableGenerationError(message: string | undefined | null): boolean {
  return classifyGenerationError(message) === 'retryable';
}
