import { describe, expect, it } from 'vitest';
import { classifyGenerationError, isRetryableGenerationError } from '../services/generationErrorKind';

describe('classifyGenerationError', () => {
  it('停服 / 合规下线判为需换模型', () => {
    expect(classifyGenerationError('RunningHub submit failed (1026): 该模型官方已停止服务，请更换其他模型')).toBe('switch-model');
    expect(classifyGenerationError('RunningHub submit failed (40310): 合规下线')).toBe('switch-model');
    expect(classifyGenerationError('This model has been officially discontinued.')).toBe('switch-model');
  });

  it('版权 / 内容安全判为需改内容', () => {
    expect(classifyGenerationError('RunningHub task failed (1519): 输出视频可能涉及版权限制')).toBe('edit-content');
    expect(classifyGenerationError('输出视频可能涉及版权限制')).toBe('edit-content');
  });

  it('1519 官方定义是「内容处理异常」：正文不是审核 / 版权拒绝时保留重试，不硬判为版权', () => {
    expect(classifyGenerationError('RunningHub task failed (1519): Content processing exception')).toBe('retryable');
  });

  it('网络、限流、未知错误保留重试', () => {
    expect(isRetryableGenerationError('供应商返回 429')).toBe(true);
    expect(isRetryableGenerationError('RunningHub query failed (502): bad gateway')).toBe(true);
    expect(isRetryableGenerationError('RunningHub task failed (1000): Unknown error')).toBe(true);
    expect(isRetryableGenerationError(undefined)).toBe(true);
    expect(isRetryableGenerationError('')).toBe(true);
  });
});
