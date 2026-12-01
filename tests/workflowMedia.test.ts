import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  discardWorkflowMediaRecord,
  fitWorkflowMediaSize,
  ingestWorkflowMedia,
  inspectWorkflowMedia,
  loadWorkflowMediaBlob,
  pruneWorkflowMedia,
  registerWorkflowMediaTransientReferences,
  setWorkflowMediaCanonicalProjects,
  unregisterWorkflowMediaTransientReferences,
  useWorkflowMediaUrl,
  isGeneratedWorkflowMedia,
  workflowBlobToDataUrl,
  workflowDataUrlToBlob,
  workflowMediaType,
} from '../components/workflow/media';
import { workflowMediaStorage } from '../components/workflow/storage';
import { putImage, toIdbRef } from '../utils/imageDB';

describe('workflow media', () => {
  beforeEach(async () => {
    await workflowMediaStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    ['image/png', 'image'],
    ['video/mp4', 'video'],
    ['audio/mpeg', 'audio'],
  ] as const)('accepts %s as %s', (mimeType, type) => {
    expect(workflowMediaType(new File(['media'], `asset.${type}`, { type: mimeType }))).toBe(type);
  });

  it.each([
    ['local.PNG', 'image'],
    ['local.mp4', 'video'],
    ['local.MP3', 'audio'],
  ] as const)('falls back to the %s extension when the browser omits MIME', (name, type) => {
    expect(workflowMediaType(new File(['media'], name))).toBe(type);
  });

  it('rejects unsupported files with a Chinese error', () => {
    expect(() => workflowMediaType(new File(['document'], 'notes.pdf', { type: 'application/pdf' })))
      .toThrow('仅支持图片、视频或音频文件');
  });

  it('inspects image natural dimensions and revokes its temporary URL', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    class TestImage {
      naturalWidth = 1600;
      naturalHeight = 900;
      onload: null | (() => void) = null;
      onerror: null | (() => void) = null;
      set src(_value: string) { queueMicrotask(() => this.onload?.()); }
    }
    vi.stubGlobal('Image', TestImage);

    await expect(inspectWorkflowMedia(new File(['image'], 'wide.png', { type: 'image/png' })))
      .resolves.toEqual({ naturalWidth: 1600, naturalHeight: 900 });
    expect(revoke).toHaveBeenCalledOnce();
  });

  it('inspects video dimensions and duration', async () => {
    const video = document.createElement('video');
    Object.defineProperties(video, {
      videoWidth: { value: 1920 },
      videoHeight: { value: 1080 },
      duration: { value: 12.5 },
    });
    vi.spyOn(document, 'createElement').mockReturnValue(video);
    vi.spyOn(video, 'load').mockImplementation(() => queueMicrotask(() => video.dispatchEvent(new Event('loadedmetadata'))));

    await expect(inspectWorkflowMedia(new File(['video'], 'clip.mp4', { type: 'video/mp4' })))
      .resolves.toEqual({ naturalWidth: 1920, naturalHeight: 1080, durationMs: 12500 });
  });

  it('fits image and video nodes to their original ratio and fixes audio height', () => {
    expect(fitWorkflowMediaSize('image', 1600, 900)).toEqual({ width: 420, height: 236 });
    expect(fitWorkflowMediaSize('video', 1080, 1920)).toEqual({ width: 180, height: 320 });
    expect(fitWorkflowMediaSize('audio')).toEqual({ width: 340, height: 120 });
  });

  it('decodes data URLs without relying on a CSP-blocked data fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const blob = await workflowDataUrlToBlob('data:image/png;base64,SGVsbG8=');

    expect(blob.type).toBe('image/png');
    expect(await workflowBlobToDataUrl(blob)).toBe('data:image/png;base64,SGVsbG8=');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('persists the Blob under a durable storage key without embedding its contents', async () => {
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      const element = document.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLMediaElement;
      if (tag === 'audio') {
        Object.defineProperty(element, 'duration', { value: 3 });
        vi.spyOn(element, 'load').mockImplementation(() => queueMicrotask(() => element.dispatchEvent(new Event('loadedmetadata'))));
      }
      return element;
    }) as typeof document.createElement);
    const file = new File(['sound'], 'voice.mp3', { type: 'audio/mpeg' });

    const record = await ingestWorkflowMedia(file);

    expect(record).toMatchObject({ type: 'audio', name: 'voice.mp3', mimeType: 'audio/mpeg', bytes: 5, durationMs: 3000 });
    expect(record.storageKey).toMatch(/^workflow-media-/);
    // fake-indexeddb clones jsdom Blob values as plain objects; presence still
    // verifies that the body was persisted outside the project record.
    expect(await workflowMediaStorage.get(record.storageKey)).not.toBeNull();
    expect(JSON.stringify(record)).not.toContain('blob:');
    expect(JSON.stringify(record)).not.toContain('data:');
  });

  it('persists a generated video poster beside the video and discards both together', async () => {
    const video = document.createElement('video');
    Object.defineProperties(video, {
      videoWidth: { value: 1920 },
      videoHeight: { value: 1080 },
      duration: { value: 4 },
    });
    vi.spyOn(document, 'createElement').mockReturnValue(video);
    vi.spyOn(video, 'load').mockImplementation(() => queueMicrotask(() => video.dispatchEvent(new Event('loadedmetadata'))));
    const record = await ingestWorkflowMedia(
      new File(['video'], 'shot.mp4', { type: 'video/mp4' }),
      async () => new Blob(['poster'], { type: 'image/jpeg' }),
    );

    expect(record.posterStorageKey).toBe(`${record.storageKey}-poster`);
    expect(await workflowMediaStorage.get(record.storageKey)).not.toBeNull();
    expect(await workflowMediaStorage.get(record.posterStorageKey!)).not.toBeNull();
    expect(JSON.stringify(record)).not.toContain('data:image');

    await discardWorkflowMediaRecord(record.storageKey);
    expect(await workflowMediaStorage.get(record.storageKey)).toBeNull();
    expect(await workflowMediaStorage.get(record.posterStorageKey!)).toBeNull();
  });

  it('keeps the source video when poster generation fails', async () => {
    const video = document.createElement('video');
    Object.defineProperties(video, {
      videoWidth: { value: 1920 },
      videoHeight: { value: 1080 },
      duration: { value: 4 },
    });
    vi.spyOn(document, 'createElement').mockReturnValue(video);
    vi.spyOn(video, 'load').mockImplementation(() => queueMicrotask(() => video.dispatchEvent(new Event('loadedmetadata'))));

    const record = await ingestWorkflowMedia(
      new File(['video'], 'shot.mp4', { type: 'video/mp4' }),
      async () => { throw new Error('poster failed'); },
    );

    expect(record.posterStorageKey).toBeUndefined();
    expect(await workflowMediaStorage.get(record.storageKey)).not.toBeNull();
    expect(await workflowMediaStorage.get(`${record.storageKey}-poster`)).toBeNull();
  });

  it('creates and revokes a render URL and resolves the same storage key after remount', async () => {
    const key = 'workflow-media-reload';
    await workflowMediaStorage.set(key, new Blob(['persisted'], { type: 'image/png' }));
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const first = renderHook(() => useWorkflowMediaUrl(key));
    await waitFor(() => expect(first.result.current.url).toMatch(/^blob:/));
    const firstUrl = first.result.current.url;
    first.unmount();
    expect(revoke).toHaveBeenCalledWith(firstUrl);

    const second = renderHook(() => useWorkflowMediaUrl(key));
    await waitFor(() => expect(second.result.current.url).toMatch(/^blob:/));
    expect(second.result.current.url).not.toBe(firstUrl);
    act(() => second.unmount());
  });

  it('reports a missing durable media file instead of using a fallback href', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline in test'));
    try {
      const { result } = renderHook(() => useWorkflowMediaUrl('missing-key', 'https://example.com/fallback.png'));
      await waitFor(() => expect(result.current.error).toBe('媒体文件不存在，请重新选择文件'));
      expect(result.current.url).toBeNull();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  // 2026-11-16 内置 Agent 实测 P1-3：生成结果被清理时不应让用户「重新选择文件」。
  it('tells the user to regenerate when a generated result file is gone', async () => {
    const { result } = renderHook(() => useWorkflowMediaUrl('missing-generated', undefined, undefined, { generated: true }));
    await waitFor(() => expect(result.current.error).toBe('生成结果文件已被清理，请重新生成'));
    expect(isGeneratedWorkflowMedia({ generationHistoryId: 'h1' })).toBe(true);
    expect(isGeneratedWorkflowMedia({})).toBe(false);
  });

  it('resolves canvas IndexedDB image refs before workflow renders or imports them', async () => {
    await putImage('board:workflow-idb-image', 'data:image/png;base64,aW1hZ2U=');

    const blob = await loadWorkflowMediaBlob(undefined, toIdbRef('board:workflow-idb-image'));
    expect(blob.type).toBe('image/png');

    const hook = renderHook(() => useWorkflowMediaUrl(undefined, toIdbRef('board:workflow-idb-image')));
    expect(hook.result.current.url).toBeNull();
    await waitFor(() => expect(hook.result.current.url).toMatch(/^blob:/));
    act(() => hook.unmount());
  });

  it('falls back to the original href when the local copy of a stored media is gone', async () => {
    await putImage('board:workflow-fallback-image', 'data:image/png;base64,iVBORw0KGgo=');
    const blob = await loadWorkflowMediaBlob('pruned-key', toIdbRef('board:workflow-fallback-image'));
    expect(blob.type).toBe('image/png');
    await expect(loadWorkflowMediaBlob('pruned-key')).rejects.toThrow('不存在');
    await expect(loadWorkflowMediaBlob('pruned-key', 'blob:stale')).rejects.toThrow('不存在');
  });

  it('returns an empty loading URL immediately when the durable key changes', async () => {
    await workflowMediaStorage.set('media-one', new Blob(['one'], { type: 'image/png' }));
    await workflowMediaStorage.set('media-two', new Blob(['two'], { type: 'image/png' }));
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const hook = renderHook(({ storageKey }) => useWorkflowMediaUrl(storageKey), { initialProps: { storageKey: 'media-one' } });
    await waitFor(() => expect(hook.result.current.url).toMatch(/^blob:/));
    const oldUrl = hook.result.current.url;

    hook.rerender({ storageKey: 'media-two' });
    expect(hook.result.current.url).toBeNull();
    await waitFor(() => expect(hook.result.current.url).toMatch(/^blob:/));
    expect(revoke).toHaveBeenCalledWith(oldUrl);
  });

  it('keeps history-reachable media and prunes it after the transient history is dropped', async () => {
    const node = (id: string, storageKey: string, posterStorageKey?: string) => ({
      id,
      type: 'image' as const,
      title: '图片',
      position: { x: 0, y: 0 },
      width: 100,
      height: 100,
      metadata: { storageKey, posterStorageKey },
    });
    await workflowMediaStorage.set('current-key', new Blob(['current']));
    await workflowMediaStorage.set('current-key-poster', new Blob(['current-poster']));
    await workflowMediaStorage.set('history-key', new Blob(['history']));
    await workflowMediaStorage.set('history-key-poster', new Blob(['history-poster']));
    await workflowMediaStorage.set('orphan-key', new Blob(['orphan']));
    setWorkflowMediaCanonicalProjects([{ nodes: [node('current', 'current-key', 'current-key-poster')] }]);
    registerWorkflowMediaTransientReferences('history-test', [[node('history', 'history-key', 'history-key-poster')]]);

    await pruneWorkflowMedia();
    expect(await workflowMediaStorage.keys()).toEqual(expect.arrayContaining(['current-key', 'current-key-poster', 'history-key', 'history-key-poster']));
    expect(await workflowMediaStorage.get('orphan-key')).toBeNull();

    unregisterWorkflowMediaTransientReferences('history-test');
    await pruneWorkflowMedia();
    expect(await workflowMediaStorage.get('history-key')).toBeNull();
    expect(await workflowMediaStorage.get('history-key-poster')).toBeNull();
    expect(await workflowMediaStorage.get('current-key')).not.toBeNull();
    expect(await workflowMediaStorage.get('current-key-poster')).not.toBeNull();
  });
  it('keeps media of batch alternates reachable during prune', async () => {
    await workflowMediaStorage.set('head-key', new Blob(['head']));
    await workflowMediaStorage.set('alt-1', new Blob(['a1']));
    await workflowMediaStorage.set('alt-2', new Blob(['a2']));
    await workflowMediaStorage.set('alt-2-poster', new Blob(['a2p']));
    await workflowMediaStorage.set('orphan-key', new Blob(['orphan']));
    setWorkflowMediaCanonicalProjects([{
      nodes: [{
        id: 'head',
        type: 'image' as const,
        title: '图片',
        position: { x: 0, y: 0 },
        width: 100,
        height: 100,
        metadata: {
          storageKey: 'head-key',
          alternates: [
            { id: 'alt-a', type: 'image' as const, metadata: { storageKey: 'alt-1', status: 'success' as const } },
            { id: 'alt-b', type: 'video' as const, metadata: { storageKey: 'alt-2', posterStorageKey: 'alt-2-poster', status: 'success' as const } },
          ],
        },
      }],
    }]);
    await pruneWorkflowMedia();
    expect(await workflowMediaStorage.keys()).toEqual(expect.arrayContaining(['head-key', 'alt-1', 'alt-2', 'alt-2-poster']));
    expect(await workflowMediaStorage.get('orphan-key')).toBeNull();
  });
});
