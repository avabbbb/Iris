/**
 * 供应商任务的「结果未知」类错误。单独成文件，供 runningHubService 等底层服务直接抛出，
 * 不必反向依赖 aiGateway（aiGateway 原样再导出，旧的 import 路径不变）。
 *
 * 系统不变量（Safety）：这两类错误都意味着「上游可能已经创建并计费」，
 * 任何调用方都不得据此自动重提、切换线路或取消上游任务。
 */

/** 提交请求已发出但结果未知（无响应、响应无法解析或缺 task_id）。禁止自动重试或切换线路。 */
export class ProviderSubmissionUnknownError extends Error {
  readonly code = 'PROVIDER_SUBMISSION_UNKNOWN';
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'ProviderSubmissionUnknownError';
  }
}

/**
 * 已拿到供应商任务 ID，但本地查不到它的最终状态（连续网络错误、5xx、轮询预算耗尽）。
 * 查询失败 ≠ 生成失败：上游多半仍在跑。保留任务 ID，重试只续上轮询，绝不重新提交，也不主动取消。
 */
export class ProviderTaskStatusUnknownError extends Error {
  readonly code = 'PROVIDER_TASK_STATUS_UNKNOWN';
  readonly providerTaskId: string;
  constructor(message: string, providerTaskId: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'ProviderTaskStatusUnknownError';
    this.providerTaskId = providerTaskId;
  }
}
