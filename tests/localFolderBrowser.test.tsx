import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_FOLDER_EXPANDED_KEY_PREFIX, LocalFolderBrowser } from '../components/workflow/LocalFolderBrowser';
import { STUDIO_MEDIA_BATCH_DRAG_TYPE } from '../components/studio/StudioMediaBrowser';
import { forgetLocalFolderSource, listLocalFolderSources, type LocalFolderEntry } from '../services/localFolderSource';
import { fakeDirectoryHandle, fakeFileHandle } from './fixtures/fakeFolderHandle';

// 缩略图在 jsdom 里无法真正解码；本文件只验证面板行为，文件读取由 localFolderSource.test.ts 覆盖。
vi.mock('../components/workflow/media', async importOriginal => ({
  ...(await importOriginal<typeof import('../components/workflow/media')>()),
  createWorkflowImageThumbnail: vi.fn(async () => null),
  createWorkflowVideoPoster: vi.fn(async () => null),
}));

beforeEach(() => {
  // 视口永不发布相交事件：缩略图保持惰性，只有真实可见的卡片才会触发加载。
  vi.stubGlobal('IntersectionObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});

afterEach(async () => {
  const sources = await listLocalFolderSources();
  await Promise.all(sources.map(source => forgetLocalFolderSource(source.id)));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubPicker(handle: ReturnType<typeof fakeDirectoryHandle> | null) {
  vi.stubGlobal('showDirectoryPicker', handle ? vi.fn(async () => handle) : undefined);
}

const sampleRoot = () => fakeDirectoryHandle('产品素材', [
  ['hero.png', fakeFileHandle({ name: 'hero.png', type: 'image/png' })],
  ['take-01.mp4', fakeFileHandle({ name: 'take-01.mp4', type: 'video/mp4' })],
  ['notes.psd', fakeFileHandle({ name: 'notes.psd', type: 'image/vnd.adobe.photoshop' })],
]);

/** 渲染并把挂载时的异步数据加载刷完，避免 act 警告。 */
async function renderPanel(onInsert: (entries: LocalFolderEntry[]) => void) {
  await act(async () => {
    render(<LocalFolderBrowser language="zho" onInsert={onInsert} />);
  });
}

/** 冲刷扫描结束后的收尾状态更新（例如 setScanning(false)）。 */
const settle = () => act(async () => { await Promise.resolve(); });

describe('LocalFolderBrowser', () => {
  it('explains the environment limit instead of faking folder access', async () => {
    stubPicker(null);
    await renderPanel(vi.fn());
    expect(screen.getByTestId('local-folder-unsupported')).toBeInTheDocument();
    expect(screen.queryByTestId('local-folder-pick')).toBeNull();
  });

  it('scans the granted folder and lists only media entries', async () => {
    stubPicker(sampleRoot());
    await renderPanel(vi.fn());

    fireEvent.click(screen.getByTestId('local-folder-pick'));

    expect(await screen.findByTestId('local-folder-card-hero.png')).toBeInTheDocument();
    expect(screen.getByTestId('local-folder-card-take-01.mp4')).toBeInTheDocument();
    expect(screen.queryByTestId('local-folder-card-notes.psd')).toBeNull();
    await settle();
  });

  it('adds only the selected entries to the canvas, even after filtering', async () => {
    stubPicker(sampleRoot());
    const onInsert = vi.fn();
    await renderPanel(onInsert);

    fireEvent.click(screen.getByTestId('local-folder-pick'));
    const heroCard = await screen.findByTestId('local-folder-card-hero.png');
    fireEvent.click(heroCard);
    expect(heroCard.getAttribute('aria-pressed')).toBe('true');

    // 筛选只影响展示，不应改变已选集合，也不应把未选中的素材带进画布。
    fireEvent.click(screen.getByTestId('local-folder-filter-video'));
    expect(screen.queryByTestId('local-folder-card-hero.png')).toBeNull();

    fireEvent.click(screen.getByTestId('local-folder-insert'));
    await waitFor(() => expect(onInsert).toHaveBeenCalledTimes(1));
    const inserted = onInsert.mock.calls[0][0] as LocalFolderEntry[];
    expect(inserted.map(entry => entry.relativePath)).toEqual(['hero.png']);
    expect(inserted[0].kind).toBe('image');
  });

  it('preserves nested folders and supports shift-range selection', async () => {
    stubPicker(fakeDirectoryHandle('嵌套素材', [
      ['cover.png', fakeFileHandle({ name: 'cover.png', type: 'image/png' })],
      ['场景', fakeDirectoryHandle('场景', [
        ['a.png', fakeFileHandle({ name: 'a.png', type: 'image/png' })],
        ['b.png', fakeFileHandle({ name: 'b.png', type: 'image/png' })],
        ['夜晚', fakeDirectoryHandle('夜晚', [
          ['c.png', fakeFileHandle({ name: 'c.png', type: 'image/png' })],
        ])],
      ])],
    ]));
    const onInsert = vi.fn();
    await renderPanel(onInsert);

    fireEvent.click(screen.getByTestId('local-folder-pick'));
    expect(await screen.findByTestId('local-folder-group-场景')).toBeInTheDocument();
    // 子目录默认收起：先展开两级
    fireEvent.click(screen.getByTestId('local-folder-pile-场景'));
    fireEvent.click(screen.getByTestId('local-folder-pile-场景/夜晚'));
    expect(screen.getByTestId('local-folder-group-场景/夜晚')).toBeInTheDocument();
    expect(screen.getByTestId('local-folder-card-场景/夜晚/c.png')).toBeInTheDocument();

    // 顺序是每层先子目录后散文件：场景/夜晚/c.png → 场景/a.png → 场景/b.png → cover.png
    fireEvent.click(screen.getByTestId('local-folder-card-场景/a.png'));
    fireEvent.click(screen.getByTestId('local-folder-card-cover.png'), { shiftKey: true });
    expect(Object.fromEntries(['cover.png', '场景/a.png', '场景/b.png'].map(path => [path, screen.getByTestId('local-folder-card-' + path).getAttribute('aria-pressed')]))).toEqual({ 'cover.png': 'true', '场景/a.png': 'true', '场景/b.png': 'true' });
    expect(screen.getByTestId('local-folder-card-场景/夜晚/c.png').getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByTestId('local-folder-select-all'));
    expect(screen.getByTestId('local-folder-card-场景/夜晚/c.png').getAttribute('aria-pressed')).toBe('true');
    await settle();
  });

  it('batches every manually selected entry, not only select-all', async () => {
    stubPicker(sampleRoot());
    await renderPanel(vi.fn());
    fireEvent.click(screen.getByTestId('local-folder-pick'));
    fireEvent.click(await screen.findByTestId('local-folder-card-hero.png'));
    fireEvent.click(screen.getByTestId('local-folder-card-take-01.mp4'));

    const data = new Map<string, string>();
    fireEvent.dragStart(screen.getByTestId('local-folder-card-take-01.mp4'), {
      dataTransfer: { setData: (type: string, value: string) => data.set(type, value), effectAllowed: '' },
    });
    const batch = JSON.parse(data.get(STUDIO_MEDIA_BATCH_DRAG_TYPE) || '[]') as Array<{ href: string }>;
    expect(batch.map(item => item.href)).toEqual([
      expect.stringContaining('hero.png'),
      expect.stringContaining('take-01.mp4'),
    ]);
    await settle();
  });

  it('toggles select-all and collapses the source and nested folders', async () => {
    stubPicker(fakeDirectoryHandle('可折叠素材', [
      ['cover.png', fakeFileHandle({ name: 'cover.png', type: 'image/png' })],
      ['场景', fakeDirectoryHandle('场景', [
        ['a.png', fakeFileHandle({ name: 'a.png', type: 'image/png' })],
      ])],
    ]));
    await renderPanel(vi.fn());
    fireEvent.click(screen.getByTestId('local-folder-pick'));
    await screen.findByTestId('local-folder-group-场景');

    fireEvent.click(screen.getByTestId('local-folder-collapse'));
    expect(screen.queryByTestId('local-folder-grid')).toBeNull();
    fireEvent.click(screen.getByTestId('local-folder-collapse'));
    expect(await screen.findByTestId('local-folder-grid')).toBeInTheDocument();

    // 默认收起：只有一叠，点开才看到里面的卡；再点头部收回一叠
    expect(screen.queryByTestId('local-folder-card-场景/a.png')).toBeNull();
    fireEvent.click(screen.getByTestId('local-folder-pile-场景'));
    expect(screen.getByTestId('local-folder-card-场景/a.png')).toBeInTheDocument();
    const header = screen.getByTestId('local-folder-group-场景').querySelector('button')!;
    expect(header.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(header);
    expect(screen.queryByTestId('local-folder-card-场景/a.png')).toBeNull();
    fireEvent.click(screen.getByTestId('local-folder-pile-场景'));
    expect(screen.getByTestId('local-folder-card-场景/a.png')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('local-folder-select-all'));
    expect(screen.getByTestId('local-folder-card-cover.png').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('local-folder-select-all').textContent).toContain('取消全选');
    fireEvent.click(screen.getByTestId('local-folder-select-all'));
    expect(screen.getByTestId('local-folder-card-cover.png').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('local-folder-card-场景/a.png').getAttribute('aria-pressed')).toBe('false');
    await settle();
  });

  it('collapses subfolders into a pile by default, lists them before loose files, and remembers expansion per source', async () => {
    stubPicker(fakeDirectoryHandle('分层素材', [
      ['z-loose.png', fakeFileHandle({ name: 'z-loose.png', type: 'image/png' })],
      ['镜头', fakeDirectoryHandle('镜头', [
        ['1.png', fakeFileHandle({ name: '1.png', type: 'image/png' })],
        ['2.png', fakeFileHandle({ name: '2.png', type: 'image/png' })],
        ['3.png', fakeFileHandle({ name: '3.png', type: 'image/png' })],
        ['4.png', fakeFileHandle({ name: '4.png', type: 'image/png' })],
      ])],
    ]));
    const view = render(<LocalFolderBrowser language="zho" onInsert={vi.fn()} />);
    fireEvent.click(screen.getByTestId('local-folder-pick'));
    const pile = await screen.findByTestId('local-folder-pile-镜头');
    await settle();
    expect(pile.getAttribute('aria-expanded')).toBe('false');
    expect(pile.textContent).toContain('镜头');
    expect(pile.textContent).toContain('4');
    // 一叠最多 3 张缩略图
    expect(pile.querySelectorAll('.local-folder-pile__layer')).toHaveLength(3);
    expect(screen.queryByTestId('local-folder-card-镜头/1.png')).toBeNull();
    // 子目录在散文件前面
    const grid = screen.getByTestId('local-folder-grid');
    const order = [...grid.querySelectorAll('[data-testid^="local-folder-pile-"],[data-testid^="local-folder-card-"]')].map(node => node.getAttribute('data-testid'));
    expect(order).toEqual(['local-folder-pile-镜头', 'local-folder-card-z-loose.png']);
    // 全选可见：只选看得见的（收起目录里的不算）
    fireEvent.click(screen.getByTestId('local-folder-select-all'));
    expect(screen.getByText(/已选 1 \/ 5/)).toBeInTheDocument();

    // 筛选时匹配项自动出现
    fireEvent.change(screen.getByLabelText('筛选文件名'), { target: { value: '3.png' } });
    expect(screen.getByTestId('local-folder-card-镜头/3.png')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('筛选文件名'), { target: { value: '' } });
    expect(screen.queryByTestId('local-folder-card-镜头/3.png')).toBeNull();

    // 展开后记住（按文件夹源）：重新挂载仍是展开的
    fireEvent.click(screen.getByTestId('local-folder-pile-镜头'));
    expect(screen.getByTestId('local-folder-card-镜头/1.png')).toBeInTheDocument();
    const [source] = await listLocalFolderSources();
    expect(JSON.parse(localStorage.getItem(LOCAL_FOLDER_EXPANDED_KEY_PREFIX + source.id) || '[]')).toEqual(['镜头']);
    view.unmount();
    await renderPanel(vi.fn());
    expect(await screen.findByTestId('local-folder-card-镜头/1.png')).toBeInTheDocument();
    localStorage.removeItem(LOCAL_FOLDER_EXPANDED_KEY_PREFIX + source.id);
    await settle();
  });

  it('asks for a fresh grant instead of pretending the folder is readable', async () => {
    stubPicker(fakeDirectoryHandle('受限素材', [
      ['hero.png', fakeFileHandle({ name: 'hero.png', type: 'image/png' })],
    ], 'prompt'));
    await renderPanel(vi.fn());

    fireEvent.click(screen.getByTestId('local-folder-pick'));
    expect(await screen.findByText(/再次确认该文件夹的读取权限/)).toBeInTheDocument();
    expect(screen.queryByTestId('local-folder-grid')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /重新连接/ }));
    expect(await screen.findByTestId('local-folder-card-hero.png')).toBeInTheDocument();
  });

  it('does not silently copy files dropped instead of a folder', async () => {
    stubPicker(sampleRoot());
    const onInsert = vi.fn();
    await renderPanel(onInsert);

    fireEvent.drop(screen.getByTestId('local-folder-browser'), { dataTransfer: { items: [{ kind: 'file' }] } });

    expect(await screen.findByText(/不支持从拖放中保留文件夹引用/)).toBeInTheDocument();
    expect(onInsert).not.toHaveBeenCalled();
  });

  it('discloses reference semantics and which assets reach cloud providers', async () => {
    stubPicker(sampleRoot());
    await renderPanel(vi.fn());
    expect(screen.getByText(/只引用原文件，不复制副本/)).toBeInTheDocument();
    expect(screen.getByText(/会随本次生成发送给对应供应商/)).toBeInTheDocument();
  });
});
