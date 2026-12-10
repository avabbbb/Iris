import { afterEach, describe, expect, it, vi } from 'vitest';
import { __resetRunningHubUploadCacheForTests, rhPollIntervalMs, rhRunTask, rhTaskPhase, rhUploadFile } from '../services/runningHubService';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const taskBody = (status: string) => ({ taskId: 'task-1', status, errorCode: '', errorMessage: '', results: null });
const isCancel = (input: unknown) => String(input).includes('/task/openapi/cancel');

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('rhTaskPhase', () => {
  it('把状态字符串映射为显式阶段，未知状态视为进行中', () => {
    expect(rhTaskPhase('SUCCESS')).toBe('succeeded');
    expect(rhTaskPhase('FAILED')).toBe('failed');
    expect(rhTaskPhase('CANCELLED')).toBe('cancelled');
    expect(rhTaskPhase('canceled')).toBe('cancelled');
    expect(rhTaskPhase('QUEUED')).toBe('pending');
    expect(rhTaskPhase('RUNNING')).toBe('pending');
    expect(rhTaskPhase('SOMETHING_NEW')).toBe('pending');
    expect(rhTaskPhase(undefined)).toBe('pending');
  });
});

describe('rhRunTask', () => {
  it('本地等待预算耗尽：不取消上游，抛出带任务 ID 的「状态未知」，供重试续查', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => isCancel(input) ? json({ code: 0 }) : json(taskBody('RUNNING')));
    vi.stubGlobal('fetch', fetchMock);

    const run = rhRunTask('key', 'endpoint', {} as never, { resumeTaskId: 'task-1' });
    const assertion = expect(run).rejects.toMatchObject({ name: 'ProviderTaskStatusUnknownError', providerTaskId: 'task-1' });
    await vi.advanceTimersByTimeAsync(5000 * 120 + 1000);
    await assertion;

    // 停止本地轮询 ≠ 上游已取消：已计费的任务不能被我们主动取消。
    expect(fetchMock.mock.calls.filter(([input]) => isCancel(input))).toHaveLength(0);
  });

  it('上游返回取消状态时立即结束轮询，不再发起取消', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => isCancel(input) ? json({ code: 0 }) : json(taskBody('CANCELLED')));
    vi.stubGlobal('fetch', fetchMock);

    const assertion = expect(rhRunTask('key', 'endpoint', {} as never, { resumeTaskId: 'task-1' }))
      .rejects.toThrow('RunningHub task cancelled: Unknown error');
    await vi.advanceTimersByTimeAsync(5000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls.some(([input]) => isCancel(input))).toBe(false);
  });

  it('查询遇到网络错误或 5xx 继续轮询，不把仍在运行的任务判为失败', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let queries = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (isCancel(input)) return json({ code: 0 });
      queries += 1;
      if (queries === 1) throw new TypeError('Failed to fetch');
      if (queries === 2) return json('bad gateway', 502);
      return json({ ...taskBody('SUCCESS'), results: [{ url: 'https://cdn.test/a.mp4' }] });
    });
    vi.stubGlobal('fetch', fetchMock);

    const run = rhRunTask('key', 'endpoint', {} as never, { resumeTaskId: 'task-1' });
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(run).resolves.toMatchObject({ status: 'SUCCESS' });
    expect(fetchMock.mock.calls.some(([input]) => isCancel(input))).toBe(false);
  });

  it('连续多次瞬时错误：查询失败 ≠ 生成失败，不取消上游，抛出带任务 ID 的「状态未知」', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => isCancel(input) ? json({ code: 0 }) : json('down', 503));
    vi.stubGlobal('fetch', fetchMock);

    const assertion = expect(rhRunTask('key', 'endpoint', {} as never, { resumeTaskId: 'task-1' }))
      .rejects.toMatchObject({ code: 'PROVIDER_TASK_STATUS_UNKNOWN', providerTaskId: 'task-1' });
    await vi.advanceTimersByTimeAsync(30_000);
    await assertion;
    expect(fetchMock.mock.calls.filter(([input]) => isCancel(input))).toHaveLength(0);
  });

  it('提交时断网或 5xx：结果未知，禁止当作「没提交」', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(rhRunTask('key', 'endpoint', {} as never)).rejects.toMatchObject({ code: 'PROVIDER_SUBMISSION_UNKNOWN' });
    vi.stubGlobal('fetch', vi.fn(async () => json('bad gateway', 502)));
    await expect(rhRunTask('key', 'endpoint', {} as never)).rejects.toMatchObject({ code: 'PROVIDER_SUBMISSION_UNKNOWN' });
  });

  it('提交返回成功却没有 taskId：结果未知', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ status: 'QUEUED' })));
    await expect(rhRunTask('key', 'endpoint', {} as never)).rejects.toMatchObject({ code: 'PROVIDER_SUBMISSION_UNKNOWN' });
  });

  it('提交被 4xx 明确拒绝：普通错误，可以改了再提', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json('bad request', 400)));
    const error = await rhRunTask('key', 'endpoint', {} as never).catch(err => err);
    expect(error.code).toBeUndefined();
    expect(String(error.message)).toContain('400');
  });

  it('业务失败带上错误码，便于界面区分不可重试', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(async () => json({ ...taskBody('FAILED'), errorCode: '1519', errorMessage: 'copyright' })));
    const assertion = expect(rhRunTask('key', 'endpoint', {} as never, { resumeTaskId: 'task-1' })).rejects.toThrow('(1519): copyright');
    await vi.advanceTimersByTimeAsync(2_000);
    await assertion;
  });

  it('自适应轮询：起步快、之后放缓', () => {
    expect(rhPollIntervalMs(0)).toBe(1_500);
    expect(rhPollIntervalMs(30_000)).toBe(3_000);
    expect(rhPollIntervalMs(120_000)).toBe(5_000);
  });
});

describe('rhUploadFile 去重', () => {
  it('同一内容只上传一次，失败不缓存', async () => {
    __resetRunningHubUploadCacheForTests();
    let uploads = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      uploads += 1;
      return json({ code: 0, data: { download_url: 'https://cdn.test/u' + uploads + '.png' } });
    }));
    const a = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    const b = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    const [first, second] = await Promise.all([rhUploadFile('key', a, 'a.png'), rhUploadFile('key', b, 'b.png')]);
    expect(first).toBe(second);
    expect(uploads).toBe(1);
    const other = await rhUploadFile('key', new Blob([new Uint8Array([9])], { type: 'image/png' }), 'c.png');
    expect(other).not.toBe(first);
    expect(uploads).toBe(2);
    __resetRunningHubUploadCacheForTests();
  });
});

