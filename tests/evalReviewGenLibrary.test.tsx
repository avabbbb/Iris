// 评测工作台 → 生成：冻结的生成库（已经生成好的图片 / 视频）逐个检查，通过 / 不通过 / 无法判断 + 一句理由。
// 这里的图片都是测试里现写的 1×1 PNG 和几个字节的假视频；仓库里不放任何真实媒体。
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createServer, type Server } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EvalReviewWorkbench } from '../components/evalReview/EvalReviewWorkbench';
import { createBrowserClient } from '../components/evalReview/evalReviewApi';
import { createGenBrowserClient, createGenDevClient, type GenLibraryClient } from '../components/evalReview/genLibraryApi';
import { genAnnotationExportRow, genLibrarySummary, parseGenManifest, safeLibraryPath } from '../eval/review/gen-shape.mjs';
import { GenLibraryStore } from '../eval/review/gen-store.mjs';
import { createGenLibraryMiddleware } from '../server/genLibraryMiddleware';
import type { GenAnnotation, GenItem } from '../types/evalGen';

const root = resolve(__dirname, '..');
// a valid 1×1 PNG, written by the test; never a real output
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const FAKE_MP4 = Buffer.from('00000018667479706d703432', 'hex');

function item(id: string, extra: Partial<GenItem> = {}): GenItem {
  return {
    schema: 'iris.gen-item/1', id, group: id, kind: 'image', media: `media/${id}.png`, brief: `任务 ${id}：白底黑色圆脸，不出字`,
    prompt: `提示词 ${id}`, references: [], model: '示例模型', provider: 'fixture', source: 'mock', attempt: 1, ...extra,
  } as GenItem;
}

const ITEMS: GenItem[] = [
  item('poster-a', { group: 'poster', references: [{ path: 'refs/sketch.png', role: 'style', note: '草图' }] }),
  item('poster-b', { group: 'poster', attempt: 2, parentId: 'poster-a', history: '原项目里用户说太暗，重出了一版' }),
  item('idle', { kind: 'video', media: 'media/idle.mp4', brief: '待机动画，首帧等于原图' }),
  item('loose', { brief: null, prompt: null, promptNote: '没有记录任务' }),
];
const manifest = (rows: GenItem[]) => rows.map(row => JSON.stringify(row)).join('\n') + '\n';

function writeLibrary(dir: string, rows: GenItem[] = ITEMS) {
  mkdirSync(join(dir, 'media'), { recursive: true });
  mkdirSync(join(dir, 'refs'), { recursive: true });
  writeFileSync(join(dir, 'manifest.jsonl'), manifest(rows));
  for (const row of rows) writeFileSync(join(dir, row.media), row.kind === 'video' ? FAKE_MP4 : PNG);
  writeFileSync(join(dir, 'refs', 'sketch.png'), PNG);
}

function pickedFiles(rows: GenItem[] = ITEMS): File[] {
  const file = (path: string, body: BlobPart, type = '') => {
    const entry = new File([body], path.split('/').pop()!, { type });
    Object.defineProperty(entry, 'webkitRelativePath', { value: `my-library/${path}` });
    return entry;
  };
  return [
    file('manifest.jsonl', manifest(rows), 'application/x-ndjson'),
    ...rows.map(row => file(row.media, new Uint8Array(row.kind === 'video' ? FAKE_MP4 : PNG))),
    file('refs/sketch.png', new Uint8Array(PNG)),
  ];
}

async function browserClient(rows: GenItem[] = ITEMS): Promise<GenLibraryClient> {
  const client = createGenBrowserClient(file => `blob:test/${file.name}`);
  await client.importFiles!(pickedFiles(rows));
  return client;
}

describe('generation library · manifest rules', () => {
  it('accepts only paths inside the library', () => {
    expect(safeLibraryPath('media/a.png')).toBe('media/a.png');
    expect(safeLibraryPath('./media//a.png')).toBe('media/a.png');
    for (const bad of ['../secret.png', 'media/../../x.png', '/etc/passwd', 'C:\\x.png', 'https://cdn.example/x.png', 'file:///x.png', '']) expect(safeLibraryPath(bad)).toBeNull();
  });

  it('reports bad rows instead of throwing, keeps the first of a duplicate id, counts variants per group', () => {
    const text = [
      ...ITEMS.map(row => JSON.stringify(row)),
      JSON.stringify(item('poster-a')),
      JSON.stringify({ ...item('escape'), media: '../../outside.png' }),
      JSON.stringify({ ...item('gif'), kind: 'gif' }),
      'not json',
    ].join('\n');
    const { items, problems } = parseGenManifest(text);
    expect(items.map(row => row.id)).toEqual(['poster-a', 'poster-b', 'idle', 'loose']);
    expect(problems.map(problem => problem.error)).toEqual(['duplicate id', 'media must be a path inside the library', 'kind must be image | video', 'not JSON']);
    expect(genLibrarySummary(items)).toMatchObject({ items: 4, byKind: { image: 3, video: 1 }, groups: 3, groupsWithVariants: 1, withoutBrief: 1 });
  });

  it('the export row carries what later steps join on: item, group, kind, source, model, attempt', () => {
    const label: GenAnnotation = { schema: 'iris.gen-annotation/1', itemId: 'poster-b', group: 'poster', verdict: 'fail', critique: '脸是糊的', reviewer: '我', timestamp: 't' };
    expect(genAnnotationExportRow(label, ITEMS[1])).toEqual({ item_id: 'poster-b', group: 'poster', kind: 'image', source: 'mock', model: '示例模型', attempt: 2, verdict: 'fail', critique: '脸是糊的', reviewer: '我', timestamp: 't' });
  });

  it('the committed fixture is mock-only and ships no media', () => {
    const dir = resolve(root, 'eval/review/fixtures/gen-library');
    const { items, problems } = parseGenManifest(readFileSync(join(dir, 'manifest.jsonl'), 'utf8'));
    expect(problems).toEqual([]);
    expect(items.length).toBeGreaterThanOrEqual(5);
    expect(new Set(items.map(row => row.source))).toEqual(new Set(['mock']));
    expect(genLibrarySummary(items).groupsWithVariants).toBeGreaterThanOrEqual(1);
    expect(readdirSync(dir).sort()).toEqual(['README.md', 'manifest.jsonl']);
    // real libraries live under the gitignored store, never in the repo
    expect(readFileSync(resolve(root, '.gitignore'), 'utf8')).toMatch(/^eval\/review-data\/$/m);
  });
});

describe('generation library · on disk', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'iris-genlib-'));
    writeLibrary(dir);
  });

  it('serves only media inside the library and refuses links that leave it', () => {
    const store = new GenLibraryStore({ dir });
    expect(store.mediaFile('media/poster-a.png')?.type).toBe('image/png');
    expect(store.mediaFile('media/idle.mp4')?.type).toBe('video/mp4');
    expect(store.mediaFile('../x.png')).toBeNull();
    expect(store.mediaFile('manifest.jsonl')).toBeNull();
    const outside = mkdtempSync(join(tmpdir(), 'iris-genlib-out-'));
    writeFileSync(join(outside, 'secret.png'), PNG);
    symlinkSync(join(outside, 'secret.png'), join(dir, 'media', 'link.png'));
    expect(store.mediaFile('media/link.png')).toBeNull();
    rmSync(outside, { recursive: true, force: true });
  });

  it('appends labels, newest per item and reviewer wins, rejects unknown items and scores, writes the export', async () => {
    const store = new GenLibraryStore({ dir });
    await store.saveAnnotation({ schema: 'iris.gen-annotation/1', itemId: 'idle', group: 'idle', verdict: 'unknown', critique: '先看一眼', reviewer: '我', timestamp: 't1' });
    await store.saveAnnotation({ schema: 'iris.gen-annotation/1', itemId: 'idle', group: 'idle', verdict: 'fail', critique: '第 3 秒脸变了', reviewer: '我', timestamp: 't2' });
    await expect(store.saveAnnotation({ schema: 'iris.gen-annotation/1', itemId: 'nope', group: 'x', verdict: 'pass', critique: '', reviewer: '我', timestamp: 't' })).rejects.toThrow(/unknown item/);
    await expect(store.saveAnnotation({ itemId: 'idle', group: 'idle', verdict: 4, critique: '', reviewer: '我' } as never)).rejects.toThrow(/verdict/);
    expect(await store.listAnnotations()).toEqual([expect.objectContaining({ itemId: 'idle', verdict: 'fail' })]);
    const text = await store.exportAnnotations({ write: true });
    expect(JSON.parse(text.trim())).toMatchObject({ item_id: 'idle', group: 'idle', kind: 'video', verdict: 'fail', critique: '第 3 秒脸变了' });
    expect(readFileSync(join(dir, 'annotations.export.jsonl'), 'utf8')).toBe(text);
  });
});

describe('generation library · dev API', () => {
  let server: Server;
  let base = '';
  let projectRoot = '';
  beforeAll(async () => {
    projectRoot = mkdtempSync(join(tmpdir(), 'iris-genlib-root-'));
    const dir = join(projectRoot, 'eval', 'review-data', 'gen-library');
    writeLibrary(dir);
    const store = new GenLibraryStore({ dir });
    const middleware = createGenLibraryMiddleware(() => store as never, projectRoot);
    server = createServer((req, res) => middleware(req as never, res, () => { res.statusCode = 404; res.end('next'); }));
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(async () => {
    await new Promise(done => server.close(done));
    rmSync(projectRoot, { recursive: true, force: true });
  });

  it('lists items, streams media, stores labels, exports, and never shows an absolute path', async () => {
    const client = createGenDevClient((input, init) => fetch(`${base}${String(input)}`, init));
    expect(await client.info()).toEqual({ location: 'eval/review-data/gen-library', items: 4, configured: true });
    expect((await client.listItems()).map(row => row.id)).toEqual(['poster-a', 'poster-b', 'idle', 'loose']);
    const media = await fetch(`${base}${client.mediaUrl('media/poster-a.png')}`);
    expect(media.status).toBe(200);
    expect(media.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await media.arrayBuffer())).toEqual(PNG);
    const part = await fetch(`${base}${client.mediaUrl('media/idle.mp4')}`, { headers: { range: 'bytes=2-5' } });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 2-5/${FAKE_MP4.length}`);
    expect(Buffer.from(await part.arrayBuffer())).toEqual(FAKE_MP4.subarray(2, 6));
    expect((await fetch(`${base}${client.mediaUrl('media/idle.mp4')}`, { headers: { range: 'bytes=99-' } })).status).toBe(416);
    expect((await fetch(`${base}/__iris_eval/gen/media/..%2F..%2Fmanifest.jsonl`)).status).toBe(404);
    expect((await fetch(`${base}/__iris_eval/gen/media/manifest.jsonl`)).status).toBe(404);
    await client.saveAnnotation({ schema: 'iris.gen-annotation/1', itemId: 'poster-a', group: 'poster', verdict: 'pass', critique: '构图对', reviewer: 'r', timestamp: 't' });
    await expect(client.saveAnnotation({ itemId: 'poster-a', verdict: 'meh' } as never)).rejects.toThrow();
    expect(JSON.parse((await client.exportAnnotations()).trim())).toMatchObject({ item_id: 'poster-a', group: 'poster', verdict: 'pass' });
    const cross = await fetch(`${base}/__iris_eval/gen/annotations`, { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' });
    expect(cross.status).toBe(403);
    expect((await fetch(`${base}/__iris_eval/traces`)).status).toBe(404); // not ours: handed to the next middleware
    expect(existsSync(join(projectRoot, 'eval', 'review-data', 'gen-library', 'labels.jsonl'))).toBe(true);
  });

  it('is mounted by the dev-only eval plugin, before the trace API', () => {
    const source = readFileSync(resolve(root, 'server/viteEvalReviewPlugin.ts'), 'utf8');
    expect(source).toMatch(/apply: 'serve'/);
    expect(source.indexOf('use(createGenLibraryMiddleware(getLibrary')).toBeGreaterThan(0);
    expect(source.indexOf('use(createGenLibraryMiddleware(getLibrary')).toBeLessThan(source.indexOf('use(createEvalReviewMiddleware(getStore'));
  });
});

describe('评测工作台 · 生成 queue', () => {
  beforeEach(() => localStorage.clear());

  it('reaches the 生成 tab even with no traces, and asks for a library folder when there is none', async () => {
    render(<EvalReviewWorkbench initialClient={createBrowserClient()} initialGenClient={createGenBrowserClient(() => 'blob:x')} />);
    await screen.findByTestId('evr-empty');
    fireEvent.click(screen.getByTestId('evr-tab-gen'));
    const empty = await screen.findByTestId('evr-gen-empty');
    expect(empty).toHaveTextContent('manifest.jsonl');
    expect(empty).toHaveTextContent('不进仓库');
    expect(screen.getByTestId('evr-gen-import')).toHaveTextContent('导入生成库文件夹');
    expect(screen.getByTestId('evr-gen-import-input')).toHaveAttribute('webkitdirectory');
  });

  it('queue → item → verdict + critique with P/F/U, save-and-next, back to the list, export', async () => {
    const genClient = await browserClient();
    render(<EvalReviewWorkbench initialClient={createBrowserClient()} initialGenClient={genClient} initialView="gen" />);
    const queue = await screen.findByTestId('evr-gen-queue');
    expect(screen.getAllByTestId('evr-gen-item')).toHaveLength(4);
    expect(screen.getByTestId('evr-gen-count')).toHaveTextContent('已检查 0 / 4');
    expect(screen.getByTestId('evr-gen-summary')).toHaveTextContent('图片 3 个、视频 1 个；1 组有多个版本；1 个没有记录任务');
    expect(within(queue).getAllByText('同组 2 个')).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/评分|打分/);
    expect(screen.queryByTestId('evr-mock-banner')).toBeNull();

    fireEvent.click(screen.getAllByTestId('evr-gen-item')[0]);
    await screen.findByTestId('evr-gen-review');
    expect(screen.getByTestId('evr-gen-media')).toHaveAttribute('src', 'blob:test/poster-a.png');
    expect(screen.getByTestId('evr-gen-brief')).toHaveTextContent('任务 poster-a');
    expect(screen.getByTestId('evr-gen-refs')).toHaveTextContent('style · 草图');
    expect(screen.getByTestId('evr-gen-siblings')).toHaveTextContent('poster-b · 第 2 版');
    // what happened in the original project never shows while labeling (it would bias the label)
    expect(document.body.textContent).not.toContain('重出了一版');
    // binary verdict only, same bar as the trace review
    expect(screen.getAllByRole('radio').map(choice => choice.textContent?.replace(/[PFU]$/, ''))).toEqual(['通过', '不通过', '无法判断']);
    fireEvent.keyDown(window, { key: 'f' });
    expect(screen.getByTestId('evr-verdict-fail')).toHaveAttribute('aria-checked', 'true');
    const critique = screen.getByTestId('evr-critique');
    fireEvent.change(critique, { target: { value: '圆脸边缘发虚，和草图不一致' } });
    fireEvent.keyDown(critique, { key: 'p' });
    expect(screen.getByTestId('evr-verdict-fail')).toHaveAttribute('aria-checked', 'true');
    await act(async () => { fireEvent.click(screen.getByTestId('evr-save-next')); });
    await waitFor(() => expect(screen.getByTestId('evr-gen-brief')).toHaveTextContent('任务 poster-b'));
    expect(screen.getByTestId('evr-critique')).toHaveValue('');
    expect(screen.getByTestId('evr-gen-facts')).toHaveTextContent('第 2 版');

    // the video item: shown as a playable video; the unbriefed one says so
    fireEvent.keyDown(window, { key: 'j' });
    await waitFor(() => expect(screen.getByTestId('evr-gen-media').tagName).toBe('VIDEO'));
    fireEvent.keyDown(window, { key: 'j' });
    await waitFor(() => expect(screen.getByTestId('evr-gen-brief')).toHaveTextContent('没有记录当时的任务'));

    fireEvent.keyDown(window, { key: 'Escape' });
    await screen.findByTestId('evr-gen-queue');
    expect(screen.getByTestId('evr-gen-count')).toHaveTextContent('已检查 1 / 4');
    expect(screen.getAllByTestId('evr-gen-item')[0]).toHaveAttribute('data-verdict', 'fail');

    const exported = (await genClient.exportAnnotations()).trim().split('\n').map(line => JSON.parse(line));
    expect(exported).toEqual([expect.objectContaining({ item_id: 'poster-a', group: 'poster', kind: 'image', verdict: 'fail', critique: '圆脸边缘发虚，和草图不一致', reviewer: '我' })]);
  });

  it('keeps an unsaved draft per item when stepping away and back', async () => {
    render(<EvalReviewWorkbench initialClient={createBrowserClient()} initialGenClient={await browserClient()} initialView="gen" />);
    fireEvent.click((await screen.findAllByTestId('evr-gen-item'))[0]);
    await screen.findByTestId('evr-gen-review');
    fireEvent.keyDown(window, { key: 'u' });
    fireEvent.change(screen.getByTestId('evr-critique'), { target: { value: '只属于 poster-a' } });
    fireEvent.keyDown(window, { key: 'j' });
    await waitFor(() => expect(screen.getByTestId('evr-gen-brief')).toHaveTextContent('任务 poster-b'));
    expect(screen.getByTestId('evr-critique')).toHaveValue('');
    fireEvent.keyDown(window, { key: 'k' });
    await waitFor(() => expect(screen.getByTestId('evr-gen-brief')).toHaveTextContent('任务 poster-a'));
    expect(screen.getByTestId('evr-critique')).toHaveValue('只属于 poster-a');
    expect(screen.getByTestId('evr-verdict-unknown')).toHaveAttribute('aria-checked', 'true');
  });

  it('a file missing from the picked folder shows a placeholder, not a broken image', async () => {
    const client = createGenBrowserClient(file => `blob:test/${file.name}`);
    const files = pickedFiles().filter(file => file.name !== 'poster-b.png');
    const result = await client.importFiles!(files);
    expect(result.missing).toEqual(['poster-b']);
    render(<EvalReviewWorkbench initialClient={createBrowserClient()} initialGenClient={client} initialView="gen" />);
    fireEvent.click((await screen.findAllByTestId('evr-gen-item'))[1]);
    expect(await screen.findByTestId('evr-gen-placeholder')).toHaveTextContent('找不到这个文件：media/poster-b.png');
  });
});
