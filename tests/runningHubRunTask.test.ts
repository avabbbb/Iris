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
  it('轮询耗尽后取消上游任务，并保留原超时错误', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => isCancel(input) ? json({ code: 0 }) : json(taskBody('RUNNING')));
    vi.stubGlobal('fetch', fetchMock);

    const assertion = expect(rhRunTask('key', 'endpoint', {} as never, { resumeTaskId: 'task-1' }))
      .rejects.toThrow('RunningHub task timed out after polling');
    await vi.advanceTimersByTimeAsync(5000 * 120 + 1000);
    await assertion;

    const cancelCalls = fetchMock.mock.calls.filter(([input]) => isCancel(input));
    expect(cancelCalls).toHaveLength(1);
    expect(JSON.parse(String(cancelCalls[0][1]?.body))).toMatchObject({ taskId: 'task-1' });
  });

  it('超时后取消失败只告警，不掩盖超时错误', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => isCancel(input) ? json('bad', 502) : json(taskBody('QUEUED'))));

    const assertion = expect(rhRunTask('key', 'endpoint', {} as never, { resumeTaskId: 'task-1' }))
      .rejects.toThrow('RunningHub task timed out after polling');
    await vi.advanceTimersByTimeAsync(5000 * 120 + 1000);
    await assertion;
    expect(warn).toHaveBeenCalledWith('[RunningHub] cancel request failed', expect.objectContaining({ taskId: 'task-1' }));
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

  it('连续多次瞬时错误后判失败并取消上游任务', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => isCancel(input) ? json({ code: 0 }) : json('down', 503));
    vi.stubGlobal('fetch', fetchMock);

    const assertion = expect(rhRunTask('key', 'endpoint', {} as never, { resumeTaskId: 'task-1' })).rejects.toThrow('503');
    await vi.advanceTimersByTimeAsync(30_000);
    await assertion;
    expect(fetchMock.mock.calls.filter(([input]) => isCancel(input))).toHaveLength(1);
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

